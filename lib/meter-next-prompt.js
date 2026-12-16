'use strict';

/**
 * 基于上下文的下一句预测模块 (meter-next-prompt.js)
 * 设计原则：
 * 1. 每轮符合条件最多请求 1 次，仅输出单句或空字符串（不要生成子进程 agy.exe，禁用工具 tools:[] / mode:NONE）；
 * 2. 主链路直连 CloudCode v1internal:generateContent，仅在明确允许且本地配置可用时受控回退 GetModelResponse；
 * 3. 输入严格脱敏、区分真实用户输入/转发/后台通知、保留末尾验证证据与未完成 task.md 待办，严谨弃权防乱编。
 */

const fs = require('node:fs');
const path = require('node:path');

const {
  CLOUDCODE_DAILY_URL,
  CLOUDCODE_PROD_URL,
  fetchJsonWithProxy,
  getSharedAccountsManager,
  normalizeEmail,
  refreshOAuthAccessToken
} = require('./meter-accounts');

const DEFAULT_MAX_USER_CHARS = 800;
const DEFAULT_MAX_ASSISTANT_CHARS = 1500;
const DEFAULT_ASSISTANT_TAIL_CHARS = 500;
const DEFAULT_MAX_HISTORY_TURNS = 6;
// 单次 CloudCode 请求超时：旧值 12s × daily/prod 两个端点串行，最坏 24s 才落到回退通道（实测出现 20s 超时）
const DEFAULT_TIMEOUT_MS = 6000;
// CloudCode generateContent 对部分账号持续 429（RESOURCE_EXHAUSTED，与额度余量无关）：命中后冷却一段时间直接走受控回退通道
const CLOUDCODE_COOLDOWN_MS = 15 * 60 * 1000;
let cloudCodeCooldownUntil = 0;
const DEFAULT_PREDICTION_MODEL = 'gemini-3-flash';

const ABSTENTION_RE = /^(?:no_suggestion|none|n\/a|null|empty|skip|\(none\)|无建议|留空)$/i;
const GENERIC_FILLER_RE = /^(?:继续|继续吧|请继续|好的|好|行|收到|谢谢|感谢|明白|ok|okay|continue|go ahead|proceed|thanks|thank you|looks good|sounds good|yes|no|done)\s*[。.!！?？]*$/i;
const INLINE_REASONING_RE = /<(think|thought)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi;
const INLINE_UNCLOSED_REASONING_RE = /^\s*<(?:think|thought)(?:\s[^>]*)?>[\s\S]*$/i;
const INLINE_META_PREFIX_RE = /^(?:(?:inline\s+)?continuation|suffix|completion|suggestion|next|续写(?:结果|建议)?|补全)\s*[:：-]\s*/i;
const INLINE_REFUSAL_RE = /^(?:i\s+(?:cannot|can't|am\s+unable)|as\s+an\s+ai|sorry,?\s+i\b|no_suggestion|none|n\/a|null|抱歉|对不起|无法(?:预测|续写|生成)|无建议|留空)/i;
// 助手口吻角色越界拦截：防止预测模型以 AI 助手身份解释、安慰、道歉或回答用户问题
const ASSISTANT_PERSONA_LEAK_RE = /^(?:其实你在|其实当时|其实这(?:是|个)|我已经(?:帮你|为你|把|将)|我已(?:帮你|为你|把|将|完成|修复|处理|更新)|不用担心|别担心|放心吧|抱歉[，,\s]*我|对不起[，,\s]*我|作为\s*(?:AI|助手|语言模型)|根据你(?:提供|刚才)的|I(?:'ve| have) already\b|Here(?:'s| is) (?:why|what|how) I\b|Don't worry,\s*I\b|Sorry,\s*I\b|As an AI\b)/i;

/**
 * 脱敏文本：屏蔽常见 API Key、Bearer Token、OAuth 凭据、Cookie 与邮箱，避免预测请求外传敏感信息
 */
function redactPredictionText(rawText) {
  if (typeof rawText !== 'string' || !rawText) return '';
  return rawText
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:ya29\.[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{12,}|1\/\/[A-Za-z0-9_-]{16,})\b/g, '[REDACTED_SECRET]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
    .replace(/\r\n/g, '\n')
    .trim();
}

/**
 * 头部+尾部截断：保留开头主干及末尾最关键的验证/问题尾部
 */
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

/**
 * 解析会话 task.md 勾选状态，严格区分已完成 [x] 与待办 [ ] / [/]
 */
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

/**
 * 从会话目录只读加载 task.md（支持 brain/<cascadeId>/task.md）
 */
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

/**
 * 从会话轨迹 rawSteps 中提取标准用户/助手轮次，供后端与渲染端统一复用
 */
function extractTurnsFromRawSteps(rawSteps, maxTurns = 8) {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) return [];
  const extracted = [];
  let pendingToolSummary = [];
  for (const step of rawSteps) {
    if (!step || typeof step !== 'object') continue;
    const userText = typeof step.userInput?.userResponse === 'string'
      ? step.userInput.userResponse.trim()
      : (typeof step.userResponse === 'string' ? step.userResponse.trim() : '');
    if (userText) {
      pendingToolSummary = [];
      extracted.push({
        role: 'user',
        sourceType: step.source === 'BACKGROUND_NOTIFICATION' ? 'background_notification' : 'user',
        text: userText,
        status: 'completed'
      });
      continue;
    }
    if (step.type === 'TOOL_RESULT' || step.toolName || step.toolCall) {
      const toolLabel = String(step.toolName || step.toolCall?.name || 'tool').trim();
      const snippet = typeof step.content === 'string' ? step.content.slice(0, 120) : '';
      if (toolLabel || snippet) {
        pendingToolSummary.push(snippet ? `${toolLabel}: ${snippet}` : toolLabel);
      }
      continue;
    }
    const assistantText = typeof step.plannerResponse?.modifiedResponse === 'string' && step.plannerResponse.modifiedResponse.trim()
      ? step.plannerResponse.modifiedResponse.trim()
      : (typeof step.plannerResponse?.response === 'string' && step.plannerResponse.response.trim()
        ? step.plannerResponse.response.trim()
        : (typeof step.response === 'string' && step.response.trim()
          ? step.response.trim()
          : ((step.role === 'assistant' || step.type === 'ASSISTANT' || step.type === 'PLANNER_RESPONSE') && typeof step.content === 'string'
            ? step.content.trim()
            : '')));
    if (assistantText) {
      const status = step.status === 'RUNNING'
        ? 'streaming'
        : (step.error ? 'error' : 'completed');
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

/**
 * 抽取与规范化预测上下文：明确标注来源角色、最近目标/偏好、最后回复尾部、工具摘要及待办清单
 */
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

/**
 * 前置保护性弃权：非真实对话轮次完成（如后台通知、中断/报错、空上下文）时不触发额外模型请求
 */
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

/**
 * 构建用于评测与生产的双模式 Prompt：
 * - baseline：仅看上一轮一问一答（作为离线对照基线）
 * - enhanced：引入最近目标、偏好、task.md 已/未完成项、验证证据与严格 3 档优先级/留空规则
 */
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

/**
 * 清洗、校验并拦截空话与已完成重复项
 */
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

  // 剥离外层引号、列表标记、前缀标签或 Markdown 代码包裹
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

  // 检查是否与 task.md 中已经勾掉 [x] 的条目完全重合
  const normSug = text.toLowerCase().replace(/[\s，。,.!！?？]/g, '');
  for (const doneItem of (ctx?.taskChecklist?.completed || [])) {
    const normDone = String(doneItem || '').toLowerCase().replace(/[\s，。,.!！?？]/g, '');
    if (normDone && normDone.length >= 6 && (normSug === normDone || normSug.includes(normDone) || normDone.includes(normSug))) {
      return '';
    }
  }

  return text;
}

/**
 * 判断当前是否允许插件直接调用 Google 内部 CloudCode / OAuth 接口（默认关闭）
 */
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

/**
 * 直连 CloudCode v1internal:generateContent 发起严格无工具的单句文本预测
 */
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

  let accessToken = options.accessToken || null;
  let refreshToken = '';
  let projectId = options.projectId || '';
  let didPreRefresh = false;
  let sharedMgr = null;
  let activeEmailForSave = '';
  if (!accessToken) {
    sharedMgr = getSharedAccountsManager(options.managerOpts || {});
    const ov = sharedMgr.getOverviewState?.() || {};
    const store = sharedMgr.loadStore?.() || { accounts: {} };
    activeEmailForSave = normalizeEmail(ov.activeAccountEmail || store.activeAccountEmail || '');
    const rec = activeEmailForSave ? store.accounts?.[activeEmailForSave] : null;
    // 优先走账号管理器的统一续期（过期或即将过期时刷新并落盘），拿不到再用存量令牌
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
    const expiresAt = Number(rec?.credential?.expiresAt || 0);
    const isExpired = expiresAt > 0 && Date.now() >= (expiresAt - 60000);
    if ((!accessToken || isExpired) && refreshToken && typeof refreshOAuthAccessToken === 'function') {
      try {
        const refreshed = await refreshOAuthAccessToken(refreshToken, customFetch, null, options.proxyConfigOptions || {});
        if (refreshed?.accessToken) {
          accessToken = refreshed.accessToken;
          didPreRefresh = true;
          try {
            if (activeEmailForSave && store.accounts?.[activeEmailForSave]?.credential && typeof sharedMgr.saveStore === 'function') {
              store.accounts[activeEmailForSave].credential.accessToken = refreshed.accessToken;
              if (refreshed.expiresAt) store.accounts[activeEmailForSave].credential.expiresAt = refreshed.expiresAt;
              sharedMgr.saveStore(store);
            }
          } catch { }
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

      if (res.status === 401 && !didRefreshAfter401 && refreshToken && typeof refreshOAuthAccessToken === 'function') {
        didRefreshAfter401 = true;
        try {
          const refreshed = await refreshOAuthAccessToken(refreshToken, customFetch, null, options.proxyConfigOptions || {});
          if (refreshed?.accessToken) {
            accessToken = refreshed.accessToken;
            try {
              if (sharedMgr && activeEmailForSave && typeof sharedMgr.loadStore === 'function' && typeof sharedMgr.saveStore === 'function') {
                const stNow = sharedMgr.loadStore() || { accounts: {} };
                if (stNow.accounts?.[activeEmailForSave]?.credential) {
                  stNow.accounts[activeEmailForSave].credential.accessToken = refreshed.accessToken;
                  if (refreshed.expiresAt) stNow.accounts[activeEmailForSave].credential.expiresAt = refreshed.expiresAt;
                  sharedMgr.saveStore(stNow);
                }
              }
            } catch { }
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
      // 超时 / 网络中断不再串行试下一个端点，交给回退通道，避免总等待叠加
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

/**
 * 受控回退通道：仅在策略显式开启时通过 local-api 调用 GetModelResponse，同样禁工具不写主会话
 */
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

/**
 * 清洗实时半句续写输出（mode === 'inline'）：
 * 剥离 <think> 思考块、引号、编号、解释前缀、换行与重复前缀重叠部分，保留单句自然续写后缀。
 */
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

/**
 * 构建实时半句续写 Prompt（mode === 'inline'）：仅输出紧接 draftPrefix 之后的自然单句续写后缀
 */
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

/**
 * 主入口：根据上下文与设置预测下一句（每个符合条件的轮次最多调用一次；超时不自动重试；不启动子进程）
 */
async function predictNextPromptAsync(input = {}, options = {}) {
  const requestedMode = options.mode || input.mode || 'enhanced';
  const ctx = buildPredictionContext(input);

  // 实时半句续写模式（inline）：只要有非空草稿前缀即可触发，不强求必须存在历史回复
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
    let genRes;
    if (typeof options.generateFn === 'function') {
      genRes = await options.generateFn(inlinePrompts, ctx, { ...options, mode: 'inline' });
    } else {
      const fallbackAllowed = options.allowGetModelResponseFallback === true;
      const inCooldown = fallbackAllowed && Date.now() < cloudCodeCooldownUntil && options.ignoreCooldown !== true;
      genRes = inCooldown
        ? { ok: false, error: 'cloudcode_cooldown', transport: 'cloudcode_generate_content' }
        : await callCloudCodeGenerateContent(inlinePrompts, { ...options, maxOutputTokens: 64 });
      if (!genRes.ok && genRes.httpStatus === 429) cloudCodeCooldownUntil = Date.now() + CLOUDCODE_COOLDOWN_MS;
      if (!genRes.ok && fallbackAllowed) {
        const cloudErr = genRes.error;
        genRes = await callControlledGetModelResponseFallback(inlinePrompts, options);
        if (genRes && cloudErr) genRes.cloudCodeError = cloudErr;
      }
    }
    if (!genRes || !genRes.ok) {
      return {
        ok: false,
        abstained: true,
        suggestion: '',
        reason: genRes?.error || 'prediction_unavailable',
        cascadeId: ctx.cascadeId,
        turnId: ctx.turnId,
        mode: 'inline',
        model: genRes?.model || options.model || DEFAULT_PREDICTION_MODEL,
        transport: genRes?.transport || 'cloudcode_generate_content',
        requestCount: 1,
        latencyMs: genRes?.latencyMs || 0
      };
    }
    const cleaned = sanitizeInlineContinuation(genRes.rawText, rawPrefix);
    return {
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
      authRefreshed: Boolean(genRes.authRefreshed),
      requestCount: 1,
      latencyMs: genRes.latencyMs || 0,
      usage: genRes.usage || null
    };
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
  const prompts = buildPredictionPrompts(ctx, mode);

  let genRes;
  if (typeof options.generateFn === 'function') {
    genRes = await options.generateFn(prompts, ctx, options);
  } else {
    const fallbackAllowed = options.allowGetModelResponseFallback === true;
    const inCooldown = fallbackAllowed && Date.now() < cloudCodeCooldownUntil && options.ignoreCooldown !== true;
    genRes = inCooldown
      ? { ok: false, error: 'cloudcode_cooldown', transport: 'cloudcode_generate_content' }
      : await callCloudCodeGenerateContent(prompts, options);
    if (!genRes.ok && genRes.httpStatus === 429) cloudCodeCooldownUntil = Date.now() + CLOUDCODE_COOLDOWN_MS;
    if (!genRes.ok && fallbackAllowed) {
      const cloudErr = genRes.error;
      genRes = await callControlledGetModelResponseFallback(prompts, options);
      if (genRes && cloudErr) genRes.cloudCodeError = cloudErr;
    }
  }

  if (!genRes || !genRes.ok) {
    return {
      ok: false,
      abstained: true,
      suggestion: '',
      reason: genRes?.error || 'prediction_unavailable',
      cascadeId: ctx.cascadeId,
      turnId: ctx.turnId,
      model: genRes?.model || options.model || DEFAULT_PREDICTION_MODEL,
      transport: genRes?.transport || 'cloudcode_generate_content',
      requestCount: 1,
      latencyMs: genRes?.latencyMs || 0
    };
  }

  const cleaned = sanitizeAndValidateSuggestion(genRes.rawText, ctx);
  return {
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
    authRefreshed: Boolean(genRes.authRefreshed),
    assistantChars: ctx.lastAssistantText ? ctx.lastAssistantText.length : 0,
    requestCount: 1,
    latencyMs: genRes.latencyMs || 0,
    usage: genRes.usage || null
  };
}

function resetCloudCodeCooldownForTest() { cloudCodeCooldownUntil = 0; }

module.exports = {
  DEFAULT_PREDICTION_MODEL,
  DEFAULT_TIMEOUT_MS,
  CLOUDCODE_COOLDOWN_MS,
  ASSISTANT_PERSONA_LEAK_RE,
  resetCloudCodeCooldownForTest,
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
  callCloudCodeGenerateContent,
  callControlledGetModelResponseFallback,
  predictNextPromptAsync
};
