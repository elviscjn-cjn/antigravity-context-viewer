/**
 * 真实打字预测字引擎与无损 Tab 采纳模块 (typing-predictor.js)
 *
 * 第三方开源参考声明 (MIT License):
 * 上下文摘要剥离噪声算法 (buildMinimalContextSummary) 与预测文本清洗规则
 * (parsePredictedIntent) 参考自 agy-powertools/lib/intent-predictor.mjs
 * Copyright (c) 2026 WhiteBr1ck and contributors — MIT License
 *
 * 核心职责：
 * 1. 双层实时半句续写（<5ms 本地会话术语与常用开发短语前缀兜底 + AI 轻量上下文续写）。
 * 2. 空框下一句追问预测（助手完成一轮回复或聚焦空输入框时展示追问建议，按 Tab 填入不发送）。
 * 3. 前缀消解（用户继续敲下匹配字符时直接前端截断前缀保留剩余幽灵字，避免闪烁和重复请求）。
 * 4. Lexical 官方无污染：显示阶段不写入编辑器 DOM 节点树，统一交由 typing-prediction-fx 覆盖层渲染；
 *    按 Tab 采纳时单次原子写入编辑器，保证一次 Ctrl+Z 整句干净撤回。
 * 5. 额度与性能保护：LRU 内存缓存、60s 异常冷却退避、AbortController 在途取消、
 *    隐藏/失焦/流式回复/中文 IME 组词/原生补全菜单避免发请求与劫持按键。
 * 6. 暴露幂等 start() / mount() / dispose() 生命周期入口，供插件启停门禁统一托管。
 */
(function (rootScope) {
  'use strict';

  const DEFAULT_DEBOUNCE_MS = 350;
  const DEFAULT_COOLDOWN_MS = 60 * 1000;
  const DEFAULT_CACHE_LIMIT = 64;
  const DEFAULT_MAX_CONTEXT_CHARS = 1800;
  const DEFAULT_DIAG_LIMIT = 40;
  const IME_GRACE_MS = 80;
  const LOCAL_PREDICT_TAIL_WINDOW_CHARS = 768;
  const LOCAL_PREFIX_CACHE_LIMIT = 128;
  const SESSION_TOKEN_TURN_SCAN_CHARS = 4096;
  const MODAL_OVERLAY_CACHE_TTL_MS = 80;
  const SCOPE_TURNS_CACHE_TTL_MS = 1500;

  function sliceBoundedTailWindow(raw, maxChars = LOCAL_PREDICT_TAIL_WINDOW_CHARS) {
    const s = String(raw || '');
    const limit = Math.max(64, Math.floor(Number(maxChars) || LOCAL_PREDICT_TAIL_WINDOW_CHARS));
    return s.length > limit ? s.slice(-limit) : s;
  }

  function extractBoundedActiveTailLine(raw, maxChars = LOCAL_PREDICT_TAIL_WINDOW_CHARS) {
    const s = String(raw || '');
    if (!s) return '';
    const tail = sliceBoundedTailWindow(s, maxChars);
    const nlIdx = tail.lastIndexOf('\n');
    return nlIdx >= 0 ? tail.slice(nlIdx + 1) : tail;
  }

  function isBlankTextFast(raw) {
    const s = String(raw || '');
    const len = s.length;
    if (len === 0) return true;
    const first = s.charCodeAt(0);
    if (first > 32 && first !== 160 && first !== 8203) return false;
    const last = s.charCodeAt(len - 1);
    if (last > 32 && last !== 160 && last !== 8203) return false;
    return s.trim().length === 0;
  }

  const FENCED_BLOCK_RE = /(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[ \t]*(?=\n|$)|$)/g;
  const TOOL_XML_BLOCK_RE = /<(?:tool_call|tool_use|tool_result|tool_output|function_call|function_response|antml:invoke|antml:function_calls)[^>]*>[\s\S]*?<\/(?:tool_call|tool_use|tool_result|tool_output|function_call|function_response|antml:invoke|antml:function_calls)>/gi;
  const TOOL_LOG_LINE_RE = /^[ \t]*(?:\[(?:tool|stdout|stderr|command|exec|debug|trace)[^\]]*\]|Command exited with code \d+|Command output:|Exit code:\s*\d+|\$\s+\S+.*|at\s+\S+\s+\([^)]+:\d+:\d+\))[^\n]*$/gim;

  const REASONING_BLOCK_RE = /<(think|thought)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi;
  const UNCLOSED_LEADING_REASONING_RE = /^\s*<(?:think|thought)(?:\s[^>]*)?>[\s\S]*$/i;
  const PREFIX_LABEL_RE = /^(?:(?:next|suggested|recommended|predicted|possible|likely|inline|continuation)\s+(?:user\s+)?(?:prompt|message|question|follow[- ]?up|step|suffix|text)|follow[- ]?up|suggestion|continuation|suffix|prompt|user|next|下一步(?:建议|提问|指令)?|建议(?:提问|输入|续写)?|推荐(?:提问|回复)?|续写(?:结果|建议)?|追问|用户)\s*[:：-]\s*/i;
  const HEADER_ONLY_RE = /^(?:(?:next|suggested|recommended|predicted|inline)\s+(?:user\s+)?(?:prompt|message|question|follow[- ]?up|step|continuation)|follow[- ]?up|suggestion|continuation|prompt|下一步(?:建议|提问)?|建议|推荐提问|续写|追问)\s*[:：]?\s*$/i;
  const BULLET_PREFIX_RE = /^(?:[-*+>\u2022]|\d+[.)、])\s+/;
  const META_OR_REFUSAL_RE = /^(?:i\s+(?:cannot|can't|am\s+unable|don't\s+have)|as\s+an\s+ai|sorry,?\s+i\b|here\s+(?:is|are)\s+(?:a|the|one|some)\b|no_suggestion|no\s+(?:suggestion|follow[- ]?up|continuation)|none|n\/a|null|undefined|抱歉|对不起|作为\s*AI|无法(?:预测|生成|提供|续写)|没有(?:建议|合适)|暂无建议|以下是|无建议|留空)/i;
  const ASSISTANT_PERSONA_LEAK_RE = /^(?:其实你在|其实当时|其实这(?:是|个)|我已经(?:帮你|为你|把|将)|我已(?:帮你|为你|把|将|完成|修复|处理|更新)|不用担心|别担心|放心吧|抱歉[，,\s]*我|对不起[，,\s]*我|作为\s*(?:AI|助手|语言模型)|根据你(?:提供|刚才)的|I(?:'ve| have) already\b|Here(?:'s| is) (?:why|what|how) I\b|Don't worry,\s*I\b|Sorry,\s*I\b|As an AI\b)/i;
  const PURE_PUNCT_RE = /^[\s.,;:!?'"`~@#$%^&*()_+\-=[\]{}|\\/<>，。；：！？、“”‘’「」『』（）【】《》—…·]+$/;

  const QUOTE_PAIRS = Object.freeze([
    ['"', '"'],
    ["'", "'"],
    ['`', '`'],
    ['\u201c', '\u201d'],
    ['\u2018', '\u2019'],
    ['\u300c', '\u300d'],
    ['\u300e', '\u300f']
  ]);

  const BUILTIN_DEV_PHRASES_ZH = Object.freeze([
    '请帮我检查当前改动并运行单元测试验证',
    '请帮我排查这个报错的根因并给出修复方案',
    '请帮我重构这段逻辑并保持现有测试通过',
    '请帮我分析一下性能瓶颈并优化',
    '帮我跑一下单元测试看看有没有失败',
    '帮我检查一下 git diff 并确认没有多余改动',
    '帮我补齐对应的边界条件和回归测试',
    '帮我查看一下报错日志并定位具体文件行号',
    '检查一下构建结果和门禁脚本是否全部通过',
    '运行单元测试并验证修复效果',
    '继续执行下一步并输出验证结果',
    '请直接修改代码并运行相关测试验证',
    '请解释一下这段代码的实现原理与边界条件',
    '把上面的修改整理成清晰的提交说明',
    '确认一下深浅主题下的对比度和样式对齐',
    '把报错信息和复现步骤完整列出来',
    '先不要提交，帮我核对一遍改动清单',
    '验证一下禁用开关后是否完整清理 DOM 和监听器'
  ]);

  const BUILTIN_DEV_PHRASES_EN = Object.freeze([
    'Please check the current changes and run unit tests to verify',
    'Please investigate the root cause of this error and fix it',
    'Please refactor this module while keeping all existing tests green',
    'Please add unit tests covering edge cases and regressions',
    'Run the test suite and verify there are no regressions',
    'Check git diff and make sure no unrelated files were modified',
    'Explain how this function works and where it is called',
    'Continue with the next step and report verification evidence',
    'Verify the build output and lint checks pass cleanly',
    'Check light and dark theme contrast and layout alignment'
  ]);

  function stripCodeAndToolNoise(raw) {
    if (typeof raw !== 'string') return '';
    let text = raw.replace(/\r\n/g, '\n');
    text = text.replace(FENCED_BLOCK_RE, '$1[code block]');
    text = text.replace(TOOL_XML_BLOCK_RE, ' ');
    text = text.replace(TOOL_LOG_LINE_RE, ' ');
    text = text.replace(/(?:\[code block\]\s*){2,}/g, '[code block]\n');
    text = text.replace(/[ \t]{2,}/g, ' ');
    text = text.replace(/\n{3,}/g, '\n\n');
    return text.trim();
  }

  function normalizeTurnsForSummary(turns) {
    if (!Array.isArray(turns) || !turns.length) return [];
    const looksPaired = turns.some(
      (t) => t && typeof t === 'object'
        && ('user' in t || 'assistant' in t || 'prompt' in t || 'response' in t || 'userText' in t || 'assistantText' in t)
    );
    if (looksPaired) {
      const pairs = [];
      for (const item of turns) {
        if (!item || typeof item !== 'object') continue;
        const user = stripCodeAndToolNoise(item.user ?? item.prompt ?? item.userText ?? '');
        const assistant = stripCodeAndToolNoise(item.assistant ?? item.response ?? item.assistantText ?? '');
        if (user || assistant) pairs.push({ user, assistant });
      }
      return pairs.slice(-2);
    }

    const pairs = [];
    let current = null;
    for (const msg of turns) {
      if (!msg || typeof msg !== 'object') continue;
      const role = String(msg.role || '').trim().toLowerCase();
      if (role !== 'user' && role !== 'assistant') continue;
      const text = stripCodeAndToolNoise(msg.content ?? msg.text ?? '');
      if (!text) continue;
      if (role === 'user') {
        if (current && (current.user || current.assistant)) pairs.push(current);
        current = { user: text, assistant: '' };
      } else {
        if (!current) current = { user: '', assistant: text };
        else current.assistant = current.assistant ? `${current.assistant}\n${text}` : text;
      }
    }
    if (current && (current.user || current.assistant)) pairs.push(current);
    return pairs.slice(-2);
  }

  function takeHead(text, limit) {
    if (limit <= 0 || !text) return '';
    if (text.length <= limit) return text;
    if (limit <= 3) return text.slice(0, limit);
    return `${text.slice(0, limit - 3).trimEnd()}...`;
  }

  function takeTail(text, limit) {
    if (limit <= 0 || !text) return '';
    if (text.length <= limit) return text;
    if (limit <= 3) return text.slice(-limit);
    return `...${text.slice(-(limit - 3)).trimStart()}`;
  }

  function takeHeadAndTail(text, limit) {
    if (limit <= 0 || !text) return '';
    if (text.length <= limit) return text;
    if (limit < 400) return takeTail(text, limit);
    const sep = '\n...\n';
    const available = limit - sep.length;
    const headBudget = Math.min(260, Math.floor(available * 0.28));
    const tailBudget = Math.max(0, available - headBudget);
    return `${text.slice(0, headBudget).trimEnd()}${sep}${text.slice(-tailBudget).trimStart()}`;
  }

  function formatTurnPair(pair, userBudget, assistantBudget) {
    const lines = [];
    if (pair.user && userBudget > 0) lines.push(`User: ${takeHead(pair.user, userBudget)}`);
    if (pair.assistant && assistantBudget > 0) lines.push(`Assistant: ${takeHeadAndTail(pair.assistant, assistantBudget)}`);
    return lines.join('\n');
  }

  function buildMinimalContextSummary(opts = {}) {
    const turns = Array.isArray(opts.turns) ? opts.turns : [];
    const budget = Math.max(0, Math.floor(Number(opts.maxChars ?? DEFAULT_MAX_CONTEXT_CHARS) || 0));
    if (budget === 0) return '';
    const recent = normalizeTurnsForSummary(turns);
    if (!recent.length) return '';

    const fullBlocks = [];
    for (const pair of recent) {
      const lines = [];
      if (pair.user) lines.push(`User: ${pair.user}`);
      if (pair.assistant) lines.push(`Assistant: ${pair.assistant}`);
      if (lines.length) fullBlocks.push(lines.join('\n'));
    }
    const full = fullBlocks.join('\n\n');
    if (full.length <= budget) return full;

    if (recent.length === 2 && budget >= 240) {
      const olderBudget = Math.floor(budget * 0.35);
      const latestBudget = budget - olderBudget - 2;
      const olderBlock = formatTurnPair(
        recent[0],
        Math.max(0, Math.floor(olderBudget * 0.45) - 6),
        Math.max(0, Math.floor(olderBudget * 0.55) - 12)
      );
      const latestBlock = formatTurnPair(
        recent[1],
        Math.max(0, Math.floor(latestBudget * 0.38) - 6),
        Math.max(0, Math.floor(latestBudget * 0.62) - 12)
      );
      const combined = [olderBlock, latestBlock].filter(Boolean).join('\n\n');
      return combined.length <= budget ? combined : takeTail(combined, budget);
    }

    const last = recent[recent.length - 1];
    const overhead = (last.user ? 6 : 0) + (last.assistant ? 12 : 0) + (last.user && last.assistant ? 1 : 0);
    const contentBudget = Math.max(0, budget - overhead);
    if (contentBudget === 0) return takeTail(full, budget);
    const userBudget = last.user
      ? (last.assistant ? Math.min(last.user.length, Math.max(40, Math.floor(contentBudget * 0.38))) : contentBudget)
      : 0;
    const assistantBudget = last.assistant ? Math.max(0, contentBudget - userBudget) : 0;
    const formatted = formatTurnPair(last, userBudget, assistantBudget);
    return formatted.length <= budget ? formatted : formatted.slice(0, budget);
  }

  function stripSurroundingQuotes(text) {
    let out = String(text || '').trim();
    let changed = true;
    while (changed && out.length >= 2) {
      changed = false;
      for (const [open, close] of QUOTE_PAIRS) {
        if (out.startsWith(open) && out.endsWith(close)) {
          out = out.slice(open.length, out.length - close.length).trim();
          changed = true;
          break;
        }
      }
    }
    return out;
  }

  function clampSentenceLength(text, maxLen = 84) {
    if (!text || text.length <= maxLen) return text;
    const slice = text.slice(0, maxLen);
    const spaceIdx = slice.lastIndexOf(' ');
    const punctIdx = Math.max(
      slice.lastIndexOf('，'),
      slice.lastIndexOf('。'),
      slice.lastIndexOf('；'),
      slice.lastIndexOf(',')
    );
    const cut = Math.max(spaceIdx, punctIdx);
    if (cut >= Math.floor(maxLen * 0.55)) {
      return slice.slice(0, cut).replace(/[,:;，：；\s]+$/, '').trim();
    }
    return slice.replace(/[,:;，：；\s]+$/, '').trim();
  }

  function parsePredictedIntent(rawText, maxLen = 84) {
    if (typeof rawText !== 'string') return '';
    const stripped = rawText
      .replace(/\r\n/g, '\n')
      .replace(REASONING_BLOCK_RE, '')
      .replace(UNCLOSED_LEADING_REASONING_RE, '');
    const lines = stripped
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return '';

    let candidate = '';
    for (const line of lines) {
      if (HEADER_ONLY_RE.test(line)) continue;
      candidate = line;
      break;
    }
    if (!candidate) return '';

    let cleaned = candidate;
    for (let pass = 0; pass < 3; pass++) {
      cleaned = cleaned.replace(BULLET_PREFIX_RE, '').trim();
      cleaned = cleaned.replace(/^\*\*(.+)\*\*$/, '$1').replace(/^__(.+)__$/, '$1').trim();
      cleaned = stripSurroundingQuotes(cleaned);
      cleaned = cleaned.replace(PREFIX_LABEL_RE, '').trim();
      cleaned = stripSurroundingQuotes(cleaned);
    }

    cleaned = cleaned.replace(/\s+/g, ' ').trim();
    if (cleaned.length >= 10 && cleaned.length % 2 === 0) {
      const half = cleaned.length / 2;
      if (cleaned.slice(0, half) === cleaned.slice(half)) {
        cleaned = cleaned.slice(0, half).trim();
      }
    }
    if (!cleaned || PURE_PUNCT_RE.test(cleaned)) return '';
    if (META_OR_REFUSAL_RE.test(cleaned) || ASSISTANT_PERSONA_LEAK_RE.test(cleaned)) return '';

    const clamped = clampSentenceLength(cleaned, maxLen);
    if (!clamped || PURE_PUNCT_RE.test(clamped)) return '';
    return clamped;
  }

  function stripPrefixOverlap(draftPrefix, rawContinuation) {
    const fullPrefix = String(draftPrefix || '');
    let suffix = String(rawContinuation || '');
    if (!suffix) return '';
    if (!fullPrefix) return suffix;

    const windowCap = Math.max(suffix.length + 64, 512);
    const prefix = fullPrefix.length > windowCap ? fullPrefix.slice(-windowCap) : fullPrefix;
    const pLower = prefix.toLowerCase();
    const sLower = suffix.toLowerCase();

    if (sLower.startsWith(pLower)) {
      suffix = suffix.slice(prefix.length);
    } else {
      const trimP = prefix.trimEnd();
      const trimPLower = trimP.toLowerCase();
      if (trimP.length >= 2 && sLower.startsWith(trimPLower)) {
        suffix = suffix.slice(trimP.length);
      } else {
        const maxOverlap = Math.min(prefix.length, suffix.length, 48);
        for (let len = maxOverlap; len >= 2; len--) {
          if (pLower.endsWith(sLower.slice(0, len))) {
            suffix = suffix.slice(len);
            break;
          }
        }
      }
    }

    if (prefix.endsWith(' ') && suffix.startsWith(' ')) {
      suffix = suffix.replace(/^ +/, '');
    }
    return suffix;
  }

  function isPredominantlyCjk(text) {
    const raw = String(text || '');
    if (!raw) return false;
    const s = raw.length > 512 ? raw.slice(-512) : raw;
    let cjk = 0;
    let latin = 0;
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code >= 0x4e00 && code <= 0x9fff) cjk += 1;
      else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) latin += 1;
    }
    return cjk > 0 && cjk >= latin * 0.35;
  }

  function parseInlineContinuation(rawText, draftPrefix) {
    if (typeof rawText !== 'string') return '';
    const stripped = rawText
      .replace(/\r\n/g, '\n')
      .replace(REASONING_BLOCK_RE, '')
      .replace(UNCLOSED_LEADING_REASONING_RE, '');

    const rawLines = stripped.split('\n').filter((l) => l.trim().length > 0);
    if (!rawLines.length) return '';

    let line = '';
    for (const candidate of rawLines) {
      if (HEADER_ONLY_RE.test(candidate.trim())) continue;
      line = candidate;
      break;
    }
    if (!line) return '';

    const hadLeadingSpace = /^\s+/.test(line);
    let cleaned = line.trim();
    for (let pass = 0; pass < 3; pass++) {
      cleaned = cleaned.replace(BULLET_PREFIX_RE, '').trim();
      cleaned = cleaned.replace(/^\*\*(.+)\*\*$/, '$1').replace(/^__(.+)__$/, '$1').trim();
      cleaned = stripSurroundingQuotes(cleaned);
      cleaned = cleaned.replace(PREFIX_LABEL_RE, '').trim();
      cleaned = stripSurroundingQuotes(cleaned);
    }
    cleaned = cleaned.replace(/[ \t]+/g, ' ').trim();
    if (!cleaned || PURE_PUNCT_RE.test(cleaned) || META_OR_REFUSAL_RE.test(cleaned)) return '';

    let suffix = stripPrefixOverlap(draftPrefix, cleaned);
    if (!suffix || !suffix.trim() || PURE_PUNCT_RE.test(suffix)) return '';

    const prefixStr = String(draftPrefix || '');
    if (
      hadLeadingSpace
      && !suffix.startsWith(' ')
      && /[A-Za-z0-9]$/.test(prefixStr)
      && /^[A-Za-z0-9]/.test(suffix)
    ) {
      suffix = ' ' + suffix;
    }

    const isZh = isPredominantlyCjk(prefixStr + suffix);
    if (isZh) {
      if (suffix.length > 36) {
        suffix = clampSentenceLength(suffix, 36);
      }
    } else {
      const words = suffix.trim().split(/\s+/);
      if (words.length > 15) {
        const leading = suffix.startsWith(' ') ? ' ' : '';
        suffix = leading + words.slice(0, 15).join(' ');
      }
      if (suffix.length > 84) {
        const leading = suffix.startsWith(' ') ? ' ' : '';
        suffix = leading + clampSentenceLength(suffix.trim(), 82);
      }
    }

    const trimmed = suffix.trim();
    if (!trimmed || PURE_PUNCT_RE.test(trimmed)) return '';
    return suffix;
  }

  let lastSessionTokensKey = '';
  let lastSessionTokensList = null;
  let turnsWindowFpByRef = typeof WeakMap === 'function' ? new WeakMap() : null;
  let sessionTokensByTurnsRef = typeof WeakMap === 'function' ? new WeakMap() : null;
  let localPrefixCache = null;
  const localPrefixCacheStats = { hits: 0, misses: 0 };

  function ensureLocalPrefixCache() {
    if (!localPrefixCache) {
      localPrefixCache = createLruCache(LOCAL_PREFIX_CACHE_LIMIT);
    }
    return localPrefixCache;
  }

  function getLocalPrefixCacheStats() {
    return {
      hits: localPrefixCacheStats.hits,
      misses: localPrefixCacheStats.misses,
      size: localPrefixCache ? localPrefixCache.size() : 0,
      limit: LOCAL_PREFIX_CACHE_LIMIT
    };
  }

  function clearLocalPrefixCache() {
    if (localPrefixCache) localPrefixCache.clear();
    localPrefixCacheStats.hits = 0;
    localPrefixCacheStats.misses = 0;
    lastSessionTokensKey = '';
    lastSessionTokensList = null;
    if (typeof WeakMap === 'function') {
      turnsWindowFpByRef = new WeakMap();
      sessionTokensByTurnsRef = new WeakMap();
    }
  }

  function buildTurnsFingerprint(recent) {
    if (!recent.length) return '0';
    let key = String(recent.length);
    for (let i = 0; i < recent.length; i++) {
      const txt = String(recent[i]?.text || recent[i]?.content || recent[i]?.assistant || recent[i]?.user || '');
      key += `|${txt.length}:${txt.slice(0, 24)}:${txt.slice(-24)}`;
    }
    return key;
  }

  function getTurnsRecentWindowAndFingerprint(turns) {
    if (!Array.isArray(turns) || turns.length === 0) {
      return { recent: [], fp: '0' };
    }
    if (turnsWindowFpByRef) {
      const cached = turnsWindowFpByRef.get(turns);
      if (cached && cached.sourceLen === turns.length) {
        return cached;
      }
    }
    const recent = turns.length <= 6 ? turns : turns.slice(-6);
    const fp = buildTurnsFingerprint(recent);
    const entry = { sourceLen: turns.length, recent, fp };
    if (turnsWindowFpByRef) {
      turnsWindowFpByRef.set(turns, entry);
    }
    return entry;
  }

  function extractSessionTokensFromTurns(turns = []) {
    const { recent, fp } = getTurnsRecentWindowAndFingerprint(turns);
    if (Array.isArray(turns) && sessionTokensByTurnsRef) {
      const refHit = sessionTokensByTurnsRef.get(turns);
      if (refHit && refHit.fp === fp) {
        return refHit.tokens;
      }
    }
    if (lastSessionTokensList && fp === lastSessionTokensKey) {
      if (Array.isArray(turns) && sessionTokensByTurnsRef) {
        sessionTokensByTurnsRef.set(turns, { fp, tokens: lastSessionTokensList });
      }
      return lastSessionTokensList;
    }

    const out = [];
    const seen = new Set();
    const pushToken = (tok) => {
      const clean = String(tok || '').trim();
      if (!clean || clean.length < 4 || clean.length > 72) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(clean);
    };

    for (let i = recent.length - 1; i >= 0; i--) {
      const fullTxt = String(recent[i]?.text || recent[i]?.content || recent[i]?.assistant || recent[i]?.user || '');
      if (!fullTxt) continue;
      const txt = fullTxt.length > SESSION_TOKEN_TURN_SCAN_CHARS
        ? `${fullTxt.slice(0, 1024)}\n${fullTxt.slice(-(SESSION_TOKEN_TURN_SCAN_CHARS - 1024))}`
        : fullTxt;

      const pathMatches = txt.match(/(?:src|scripts|lib|test|tests|locales)\/[A-Za-z0-9_./-]{2,60}|[A-Za-z0-9_-]{3,40}\.(?:js|mjs|ts|tsx|jsx|json|css|html|md|py)/g) || [];
      for (const m of pathMatches) pushToken(m);

      const cmdMatches = txt.match(/\b(?:npm\s+(?:test|run\s+[a-z0-9:_-]+)|node\s+(?:--test\s+)?[A-Za-z0-9_./-]+\.(?:js|mjs)|git\s+(?:status|diff|log|commit|checkout)[ A-Za-z0-9_./-]{0,36})/g) || [];
      for (const m of cmdMatches) pushToken(m);

      const symMatches = txt.match(/\b[a-zA-Z_][a-zA-Z0-9_]{5,44}\b/g) || [];
      for (const m of symMatches) {
        if (/[A-Z]/.test(m.slice(1)) || m.includes('_')) pushToken(m);
      }
      if (out.length >= 60) break;
    }
    lastSessionTokensKey = fp;
    lastSessionTokensList = out;
    if (Array.isArray(turns) && sessionTokensByTurnsRef) {
      sessionTokensByTurnsRef.set(turns, { fp, tokens: out });
    }
    return out;
  }

  function predictLocalPrefixCompletion(draftPrefix, turns = []) {
    const activeTail = extractBoundedActiveTailLine(draftPrefix, LOCAL_PREDICT_TAIL_WINDOW_CHARS);
    if (!activeTail) return null;
    const trimmedStart = activeTail.trimStart();
    if (!trimmedStart) return null;

    const { recent, fp: turnsFp } = getTurnsRecentWindowAndFingerprint(turns);
    const lruKey = `${turnsFp}|${activeTail}`;
    const lru = ensureLocalPrefixCache();
    if (lru.has(lruKey)) {
      localPrefixCacheStats.hits += 1;
      const hit = lru.get(lruKey);
      return hit ? { suggestion: hit.suggestion, layer: hit.layer } : null;
    }
    localPrefixCacheStats.misses += 1;

    let result = null;

    const tokenSlice = activeTail.length > 64 ? activeTail.slice(-64) : activeTail;
    const tailMatch = tokenSlice.match(/([A-Za-z0-9_./-]{3,56})$/);
    if (tailMatch) {
      const tail = tailMatch[1];
      const tailLower = tail.toLowerCase();
      const sessionTokens = extractSessionTokensFromTurns(Array.isArray(turns) ? turns : recent);
      for (const tok of sessionTokens) {
        if (tok.length > tail.length && tok.toLowerCase().startsWith(tailLower)) {
          const suffix = tok.slice(tail.length);
          if (suffix.length >= 2) {
            result = { suggestion: suffix, layer: 'local-session-token' };
            break;
          }
        }
      }
    }

    if (!result) {
      const cmdSlice = activeTail.length > 72 ? activeTail.slice(-72) : activeTail;
      const cmdTailMatch = cmdSlice.match(/((?:npm|node|git)\s+[A-Za-z0-9_./ :-]{2,48})$/i);
      if (cmdTailMatch) {
        const tail = cmdTailMatch[1];
        const tailLower = tail.toLowerCase();
        const sessionTokens = extractSessionTokensFromTurns(Array.isArray(turns) ? turns : recent);
        for (const tok of sessionTokens) {
          if (tok.length > tail.length && tok.toLowerCase().startsWith(tailLower)) {
            const suffix = tok.slice(tail.length);
            if (suffix.length >= 2) {
              result = { suggestion: suffix, layer: 'local-session-cmd' };
              break;
            }
          }
        }
      }
    }

    if (!result && trimmedStart.length <= 96) {
      const isZh = isPredominantlyCjk(trimmedStart);
      const minLen = isZh ? 2 : 4;
      if (trimmedStart.length >= minLen) {
        const lower = trimmedStart.toLowerCase();
        const pool = isZh ? BUILTIN_DEV_PHRASES_ZH : BUILTIN_DEV_PHRASES_EN;
        for (const phrase of pool) {
          if (phrase.length > trimmedStart.length + 1 && phrase.toLowerCase().startsWith(lower)) {
            const suffix = phrase.slice(trimmedStart.length);
            if (suffix.trim().length >= 2) {
              result = { suggestion: suffix, layer: 'local-phrase' };
              break;
            }
          }
        }
      }
    }

    lru.set(lruKey, result ? { suggestion: result.suggestion, layer: result.layer } : null);
    return result;
  }

  function consumeMatchingPrefix(currentDraft, baseDraft, currentSuggestion) {
    const cur = String(currentDraft || '');
    const base = String(baseDraft || '');
    const sug = String(currentSuggestion || '');
    if (!sug) return { matched: false, remaining: '', completed: false };
    const deltaLen = cur.length - base.length;
    if (deltaLen < 0 || deltaLen > sug.length) {
      return { matched: false, remaining: '', completed: false };
    }
    if (base.length > 0) {
      const checkTailLen = Math.min(base.length, 64);
      if (cur.slice(base.length - checkTailLen, base.length) !== base.slice(base.length - checkTailLen)) {
        return { matched: false, remaining: '', completed: false };
      }
      if (base.length <= 2048) {
        if (!cur.startsWith(base)) return { matched: false, remaining: '', completed: false };
      } else {
        const mid = base.length >> 1;
        if (
          cur.slice(0, 64) !== base.slice(0, 64)
          || cur.slice(mid, mid + 32) !== base.slice(mid, mid + 32)
        ) {
          return { matched: false, remaining: '', completed: false };
        }
      }
    }
    const typed = cur.slice(base.length);
    if (!typed) {
      return { matched: true, remaining: sug, completed: false, consumedLen: 0 };
    }
    if (sug.startsWith(typed)) {
      const remaining = sug.slice(typed.length);
      return {
        matched: true,
        remaining,
        completed: remaining.length === 0,
        consumedLen: typed.length
      };
    }
    if (!isPredominantlyCjk(typed) && sug.toLowerCase().startsWith(typed.toLowerCase())) {
      const remaining = sug.slice(typed.length);
      return {
        matched: true,
        remaining,
        completed: remaining.length === 0,
        consumedLen: typed.length
      };
    }
    return { matched: false, remaining: '', completed: false };
  }

  function createLruCache(maxSize = DEFAULT_CACHE_LIMIT) {
    const limit = Math.max(1, Math.floor(Number(maxSize) || DEFAULT_CACHE_LIMIT));
    const map = new Map();
    return {
      get(key) {
        if (!map.has(key)) return undefined;
        const val = map.get(key);
        map.delete(key);
        map.set(key, val);
        return val;
      },
      set(key, val) {
        map.delete(key);
        map.set(key, val);
        while (map.size > limit) {
          const oldest = map.keys().next().value;
          if (oldest === undefined) break;
          map.delete(oldest);
        }
      },
      has(key) { return map.has(key); },
      clear() { map.clear(); },
      size() { return map.size; }
    };
  }

  function hashStringFast(str) {
    const s = String(str || '');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function isTextArea(el) {
    return Boolean(el && String(el.tagName || '').toUpperCase() === 'TEXTAREA');
  }

  const EDITOR_BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'BLOCKQUOTE', 'PRE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

  function isPredictionNode(node) {
    return node.nodeType === 1 && node.getAttributeNames?.().some(name => name.startsWith('data-ag-'));
  }

  function readInlineTokensWithBr(node, out) {
    if (!node) return;
    if (node.nodeType === 3) {
      const s = String(node.nodeValue || '').replace(/\u200B/g, '');
      if (s.length > 0) out.push(s);
      return;
    }
    if (node.nodeType !== 1 || isPredictionNode(node)) return;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'BR') {
      out.push('\n');
      return;
    }
    const kids = node.childNodes || node.children || [];
    for (let i = 0; i < kids.length; i++) {
      readInlineTokensWithBr(kids[i], out);
    }
  }

  function formatInlineTokens(tokens) {
    if (!tokens.length) return '';
    if (tokens.length === 1 && tokens[0] === '\n') return '';
    let trailingBrCount = 0;
    for (let i = tokens.length - 1; i >= 0; i--) {
      if (tokens[i] === '\n') trailingBrCount += 1;
      else break;
    }
    const endIdx = trailingBrCount >= 2 ? (tokens.length - 1) : tokens.length;
    return tokens.slice(0, endIdx).join('');
  }

  function readEditorText(editorEl) {
    if (!editorEl) return '';
    if (isTextArea(editorEl)) return String(editorEl.value || '');
    const kids = editorEl.childNodes || editorEl.children || [];
    if (!kids.length) {
      return String(editorEl.textContent || '').replace(/\u200B/g, '');
    }
    const hasBlockChild = Array.from(kids).some(
      (k) => k && k.nodeType === 1 && EDITOR_BLOCK_TAGS.has(String(k.tagName || '').toUpperCase())
    );
    if (!hasBlockChild) {
      const tokens = [];
      for (let i = 0; i < kids.length; i++) {
        readInlineTokensWithBr(kids[i], tokens);
      }
      return formatInlineTokens(tokens);
    }
    const blocks = [];
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      if (!child || isPredictionNode(child)) continue;
      if (child.nodeType === 1 && EDITOR_BLOCK_TAGS.has(String(child.tagName || '').toUpperCase())) {
        const tokens = [];
        readInlineTokensWithBr(child, tokens);
        blocks.push(formatInlineTokens(tokens));
      } else {
        const tokens = [];
        readInlineTokensWithBr(child, tokens);
        const txt = formatInlineTokens(tokens);
        if (txt) blocks.push(txt);
      }
    }
    return blocks.join('\n');
  }

  function findCaretTailNode(editorEl) {
    if (!editorEl) return editorEl;
    try {
      if (typeof editorEl.querySelectorAll === 'function') {
        const ps = editorEl.querySelectorAll('p');
        if (ps && ps.length > 0) return ps[ps.length - 1];
      }
    } catch { }
    return editorEl;
  }

  function placeCaretAtEnd(editorEl, doc, win) {
    try {
      if (isTextArea(editorEl) && typeof editorEl.setSelectionRange === 'function') {
        const len = String(editorEl.value || '').length;
        editorEl.setSelectionRange(len, len);
        return;
      }
      if (doc && typeof doc.createRange === 'function' && win && typeof win.getSelection === 'function') {
        const targetNode = findCaretTailNode(editorEl);
        const range = doc.createRange();
        range.selectNodeContents(targetNode);
        range.collapse(false);
        const sel = win.getSelection();
        sel?.removeAllRanges?.();
        sel?.addRange?.(range);
      }
    } catch { }
  }

  function isOtherEditableInputEl(node, targetEl) {
    if (!node || node.nodeType !== 1) return false;
    if (targetEl && (node === targetEl || targetEl.contains?.(node))) return false;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    const ce = node.getAttribute?.('contenteditable');
    if (ce === 'true' || ce === '' || ce === 'plaintext-only') return true;
    const editableAncestor = node.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]');
    if (!editableAncestor) return false;
    if (targetEl && (editableAncestor === targetEl || targetEl.contains?.(editableAncestor))) return false;
    return true;
  }

  const TP_TOOL_CARD_TESTID_RE = /(?:ask|question|elicitation|approval|permission|tool-call)/i;
  const TP_TOOL_CARD_ACTION_BTN_RE = /^(?:\u8df3\u8fc7|\u7ee7\u7eed|\u63d0\u4ea4|\u53d6\u6d88|Skip|Continue|Submit|Dismiss|Cancel|Next|Back|Previous)(?:\s*[↵↩⏎→←])?$/i;
  const TP_MAIN_COMPOSER_CHROME_RE = /\b(?:Orchestrator|Gemini|Claude|GPT|Planning|Fast|Auto)\b/i;

  function hasMainComposerToolbarChrome(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return false;
    try {
      const btns = Array.from(container.querySelectorAll('button') || []);
      let modelHits = 0;
      for (const b of btns) {
        const tid = String(b.getAttribute?.('data-testid') || '').trim().toLowerCase();
        const aria = String(b.getAttribute?.('aria-label') || '').trim();
        if (
          tid === 'send-button'
          || tid.includes('model')
          || tid.includes('mode-selector')
          || /send|\u53d1\u9001|\u767c\u9001/i.test(aria)
        ) {
          return true;
        }
        const txt = String(b.textContent || '').trim();
        if (txt && TP_MAIN_COMPOSER_CHROME_RE.test(txt)) {
          modelHits += 1;
          if (modelHits >= 2) return true;
        }
      }
    } catch { }
    return false;
  }

  function isInlineConversationToolCardInput(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      const ownerDoc = node.ownerDocument || (typeof document !== 'undefined' ? document : null);
      let scan = node;
      let depth = 0;
      while (scan && scan.nodeType === 1 && depth < 14) {
        const tid = String(scan.getAttribute?.('data-testid') || '').trim().toLowerCase();
        if (tid === 'conversation-view' || scan === ownerDoc?.body || scan === ownerDoc?.documentElement) break;
        if (
          tid === 'agent-response'
          || tid === 'assistant-message'
          || tid === 'user-message'
          || tid === 'user-input-step'
          || (tid && tid !== 'side-question-tab-conversation' && TP_TOOL_CARD_TESTID_RE.test(tid))
          || scan.getAttribute?.('data-turn-index') !== null
          || scan.getAttribute?.('data-message-id') !== null
          || scan.getAttribute?.('data-bubble-side') !== null
          || scan.getAttribute?.('data-message-author-role') !== null
        ) {
          return true;
        }
        scan = scan.parentElement;
        depth += 1;
      }

      let cur = node;
      let hops = 0;
      while (cur && cur.nodeType === 1 && hops < 8) {
        if (cur === ownerDoc?.body || cur === ownerDoc?.documentElement) break;
        const curTid = String(cur.getAttribute?.('data-testid') || '').trim().toLowerCase();
        if (curTid === 'conversation-view' || curTid === 'autoscroll-viewport' || curTid === 'side-question-tab-conversation') break;
        if (!hasMainComposerToolbarChrome(cur) && typeof cur.querySelectorAll === 'function') {
          const choiceInputs = cur.querySelectorAll('[role="radio"], [role="checkbox"], input[type="radio"], input[type="checkbox"]');
          if (choiceInputs && choiceInputs.length >= 2) return true;
          const btns = Array.from(cur.querySelectorAll('button') || []);
          const hasQaActionBtn = btns.some(b => TP_TOOL_CARD_ACTION_BTN_RE.test(String(b.textContent || '').replace(/\s+/g, ' ').trim()));
          if (hasQaActionBtn) {
            if (choiceInputs && choiceInputs.length >= 1) return true;
            if (cur.querySelector?.('[role="radiogroup"], [role="option"], [data-option-index]')) return true;
            const badgeEls = Array.from(cur.querySelectorAll('span, div, button') || []);
            const numberedBadges = new Set();
            for (const el of badgeEls) {
              if (el.children && el.children.length > 0) continue;
              const txt = String(el.textContent || '').trim();
              if (/^[1-9]$/.test(txt)) numberedBadges.add(txt);
            }
            if (numberedBadges.size >= 2) return true;
          }
        }
        cur = cur.parentElement;
        hops += 1;
      }
    } catch { }
    return false;
  }

  const TP_BLOCKING_DOC_ATTRS = Object.freeze([
    'data-om-fullpage-active',
    'data-ag-community-fullpage',
    'data-ag-standalone-page',
    'data-ag-cm-host-open'
  ]);

  const TP_BLOCKING_MODAL_OVERLAY_SELECTOR = [
    '[role="dialog"][aria-modal="true"]',
    '[role="alertdialog"]',
    'dialog[open]',
    '.settings-modal-container',
    '.ag-cp-overlay',
    '#ag-direct-api-guard-modal',
    '#ag-storage-cleanup-modal',
    '#ag-ac-add-blocked-modal',
    '#ag-ns-panel-rescue-dialog',
    '#ag-dual-mode-showcase-overlay',
    '[data-ag-media-lightbox]',
    '#ag-profile-home-page',
    '[data-ag-profile-home-page="true"]',
    '[data-om-profile-home="true"]',
    '#ag-context-insights-page',
    '[data-ag-insights-page="true"]',
    '[data-om-context-insights="true"]',
    '#ag-community-lounge-page',
    '[data-ag-community-fullpage="true"]',
    '[data-ag-community-page="true"]',
    '[data-ag-standalone-page="true"]',
    '#ag-context-meter[data-dock="page"]',
    '#ag-context-meter[data-studio-stage-overlay="true"]',
    '#ag-context-meter[data-settings-modal-open="true"]',
    '#ag-om-session-views-stage',
    '[data-om-session-views-stage="true"]',
    '#ag-om-session-view-trace',
    '#ag-om-session-view-collab',
    '[data-om-session-view="trace"]',
    '[data-om-session-view="collab"]',
    '[data-om-session-view="studio"]',
    '[data-om-session-view="full"]',
    '[data-om-session-view="panel"]',
    '[data-om-session-view="swarm"]',
    '[data-om-session-view-body="trace"]',
    '[data-om-session-view-body="collab"]',
    '[data-om-session-view-body="context"]',
    '#ag-cm-host-settings-page',
    '#ag-cm-host-accounts-page',
    '#ag-cm-host-models-page',
    '#ag-cm-host-compact-progress-page',
    '#ag-cm-host-composer-glow-page',
    '#ag-cm-host-usage-billing-page',
    '[data-ag-cm-host-open="true"]',
    '[data-ag-hs-page]',
    '[id^="ag-cm-host-"][id$="-page"]'
  ].join(', ');

  const TP_BLOCKING_OVERLAY_ANCESTOR_SELECTOR = [
    '[role="dialog"]',
    '[role="alertdialog"]',
    'dialog[open]',
    '.settings-modal-container',
    '.ag-cp-overlay',
    '#ag-context-meter',
    '#ag-profile-home-page',
    '[data-ag-profile-home-page="true"]',
    '[data-om-profile-home="true"]',
    '#ag-context-insights-page',
    '[data-ag-insights-page="true"]',
    '[data-om-context-insights="true"]',
    '#ag-community-lounge-page',
    '[data-ag-community-fullpage="true"]',
    '[data-ag-community-page="true"]',
    '[data-ag-standalone-page="true"]',
    '#ag-om-session-views-stage',
    '[data-om-session-views-stage="true"]',
    '[data-om-session-view]',
    '[data-om-session-view-body]',
    '#ag-cm-host-settings-page',
    '#ag-cm-host-accounts-page',
    '#ag-cm-host-models-page',
    '#ag-cm-host-compact-progress-page',
    '#ag-cm-host-composer-glow-page',
    '#ag-cm-host-usage-billing-page',
    '[data-ag-hs-page]',
    '#ag-direct-api-guard-modal',
    '#ag-storage-cleanup-modal',
    '#ag-ac-add-blocked-modal',
    '#ag-ns-panel-rescue-dialog',
    '#ag-dual-mode-showcase-overlay',
    '[data-ag-media-lightbox]',
    '[id^="ag-cm-host-"][id$="-page"]'
  ].join(', ');

  function isWindowHiddenOrMinimized(doc, win) {
    try {
      if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
      const w = win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
      if (w) {
        if (w.screenX != null && w.screenX !== '') {
          const sx = Number(w.screenX);
          if (Number.isFinite(sx) && sx <= -30000) return true;
        }
        if (w.screenY != null && w.screenY !== '') {
          const sy = Number(w.screenY);
          if (Number.isFinite(sy) && sy <= -30000) return true;
        }
      }
    } catch { }
    return false;
  }

  function isElementVisiblyShown(el, win) {
    if (!el || el.nodeType !== 1 || el.isConnected === false) return false;
    if (el.hidden === true || el.getAttribute?.('aria-hidden') === 'true') return false;
    try {
      const w = win || el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
      let cur = el;
      let hops = 0;
      while (cur && cur.nodeType === 1 && hops < 8) {
        if (cur.hidden === true || cur.getAttribute?.('aria-hidden') === 'true') return false;
        const inlineDisp = String(cur.style?.display || '').trim().toLowerCase();
        const inlineVis = String(cur.style?.visibility || '').trim().toLowerCase();
        const inlineOp = String(cur.style?.opacity || '').trim();
        if (inlineDisp === 'none' || inlineVis === 'hidden' || inlineOp === '0') return false;
        if (w && typeof w.getComputedStyle === 'function') {
          const cs = w.getComputedStyle(cur);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) return false;
        }
        const ownerDoc = cur.ownerDocument;
        if (ownerDoc && (cur === ownerDoc.body || cur === ownerDoc.documentElement)) break;
        cur = cur.parentElement;
        hops += 1;
      }
      if (typeof el.getBoundingClientRect === 'function') {
        const r = el.getBoundingClientRect();
        if (!r || r.width <= 4 || r.height <= 4) return false;
      }
    } catch { }
    return true;
  }

  const modalOverlayCacheByDoc = typeof WeakMap === 'function' ? new WeakMap() : null;

  function readModalCandidateInlineState(el) {
    if (!el || el.nodeType !== 1) return '0';
    const st = el.style;
    return [
      el.isConnected === false ? '0' : '1',
      el.hidden === true ? '1' : '0',
      el.getAttribute?.('aria-hidden') || '',
      el.getAttribute?.('open') || '',
      el.getAttribute?.('data-dock') || '',
      el.getAttribute?.('data-state') || '',
      el.getAttribute?.('data-studio-stage-overlay') || '',
      el.getAttribute?.('data-settings-modal-open') || '',
      el.className || '',
      st?.display || '',
      st?.visibility || '',
      st?.opacity || ''
    ].join('|');
  }

  function snapshotBodyDirectChildren(bodyEl) {
    if (!bodyEl) return null;
    const raw = bodyEl.childNodes || bodyEl.children;
    if (!raw || typeof raw.length !== 'number') return null;
    const len = raw.length;
    if (len <= 48) {
      const copy = new Array(len);
      for (let i = 0; i < len; i += 1) copy[i] = raw[i];
      return { len, full: copy, head: null, tail: null };
    }
    const head = new Array(8);
    const tail = new Array(16);
    for (let i = 0; i < 8; i += 1) head[i] = raw[i];
    for (let i = 0; i < 16; i += 1) tail[i] = raw[len - 16 + i];
    return { len, full: null, head, tail };
  }

  function isSameBodyDirectChildren(bodyEl, snap) {
    if (!bodyEl || !snap) return !bodyEl && !snap;
    const raw = bodyEl.childNodes || bodyEl.children;
    if (!raw || raw.length !== snap.len) return false;
    if (snap.full) {
      for (let i = 0; i < snap.len; i += 1) {
        if (raw[i] !== snap.full[i]) return false;
      }
      return true;
    }
    for (let i = 0; i < 8; i += 1) {
      if (raw[i] !== snap.head[i]) return false;
    }
    for (let i = 0; i < 16; i += 1) {
      if (raw[snap.len - 16 + i] !== snap.tail[i]) return false;
    }
    return true;
  }

  function findDirectChildById(bodyEl, targetId) {
    if (!bodyEl) return null;
    const raw = bodyEl.childNodes || bodyEl.children;
    if (!raw || typeof raw.length !== 'number') return null;
    for (let i = 0; i < raw.length; i += 1) {
      const node = raw[i];
      if (node && node.nodeType === 1 && node.id === targetId) return node;
    }
    return null;
  }

  function hasVisibleBlockingModalOverlay(doc, win, nowOverride) {
    try {
      if (!doc) return false;
      const docEl = doc.documentElement;
      const bodyEl = doc.body;
      for (let i = 0; i < TP_BLOCKING_DOC_ATTRS.length; i += 1) {
        const attr = TP_BLOCKING_DOC_ATTRS[i];
        if (docEl?.getAttribute?.(attr) === 'true' || bodyEl?.getAttribute?.(attr) === 'true') {
          return true;
        }
      }
      if (typeof doc.querySelectorAll !== 'function') return false;

      const now = (typeof nowOverride === 'number' && Number.isFinite(nowOverride))
        ? nowOverride
        : (typeof win?.performance?.now === 'function' ? win.performance.now() : Date.now());
      const docAttrState = `${docEl?.className || ''}|${bodyEl?.className || ''}`;

      const cached = modalOverlayCacheByDoc ? modalOverlayCacheByDoc.get(doc) : null;
      if (
        cached
        && (now - cached.at) >= 0
        && (now - cached.at) <= MODAL_OVERLAY_CACHE_TTL_MS
        && cached.activeEl === doc.activeElement
        && cached.docAttrState === docAttrState
        && isSameBodyDirectChildren(bodyEl, cached.bodySnap)
        && (!cached.meterEl || readModalCandidateInlineState(cached.meterEl) === cached.meterState)
        && (!cached.stageEl || readModalCandidateInlineState(cached.stageEl) === cached.stageState)
      ) {
        let candidatesUnchanged = true;
        const cands = cached.candidates;
        for (let i = 0; i < cands.length; i += 1) {
          if (readModalCandidateInlineState(cands[i].el) !== cands[i].state) {
            candidatesUnchanged = false;
            break;
          }
        }
        if (candidatesUnchanged) {
          return cached.result;
        }
      }

      const modals = Array.from(doc.querySelectorAll(TP_BLOCKING_MODAL_OVERLAY_SELECTOR) || []);
      const candidates = [];
      let blocked = false;
      for (let i = 0; i < modals.length; i += 1) {
        const m = modals[i];
        if (!m || m === docEl || m === bodyEl || m.getAttribute?.('data-lexical-editor') === 'true') continue;
        candidates.push({ el: m, state: readModalCandidateInlineState(m) });
        if (!blocked && isElementVisiblyShown(m, win)) {
          blocked = true;
          break;
        }
      }

      if (modalOverlayCacheByDoc) {
        const meterEl = findDirectChildById(bodyEl, 'ag-context-meter');
        const stageEl = findDirectChildById(bodyEl, 'ag-om-session-views-stage');
        modalOverlayCacheByDoc.set(doc, {
          at: now,
          activeEl: doc.activeElement,
          docAttrState,
          bodySnap: snapshotBodyDirectChildren(bodyEl),
          meterEl,
          meterState: meterEl ? readModalCandidateInlineState(meterEl) : '',
          stageEl,
          stageState: stageEl ? readModalCandidateInlineState(stageEl) : '',
          candidates,
          result: blocked
        });
      }
      return blocked;
    } catch { }
    return false;
  }

  function isInsideBlockingOverlayEl(node) {
    if (!node || node.nodeType !== 1) return false;
    return Boolean(node.closest?.(TP_BLOCKING_OVERLAY_ANCESTOR_SELECTOR));
  }

  const TP_INTERACTIVE_TAGS = new Set([
    'BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION',
    'SUMMARY', 'DETAILS', 'AREA', 'AUDIO', 'VIDEO', 'IFRAME'
  ]);
  const TP_NON_INTERACTIVE_ROLES = new Set(['presentation', 'none']);

  function getDeepActiveElement(doc) {
    let cur = doc?.activeElement || null;
    let depth = 0;
    while (cur && cur.shadowRoot && cur.shadowRoot.activeElement && depth < 10) {
      const next = cur.shadowRoot.activeElement;
      if (!next || next === cur) break;
      cur = next;
      depth += 1;
    }
    return cur && cur.nodeType === 1 ? cur : null;
  }

  function getDeepEventTarget(e) {
    try {
      if (typeof e?.composedPath === 'function') {
        const path = e.composedPath();
        if (Array.isArray(path)) {
          for (let i = 0; i < path.length; i += 1) {
            if (path[i] && path[i].nodeType === 1) return path[i];
          }
        }
      }
    } catch { }
    const t = e?.target;
    if (!t) return null;
    if (t.nodeType === 1) return t;
    return t.parentElement && t.parentElement.nodeType === 1 ? t.parentElement : null;
  }

  function isInsideDifferentShadowRoot(node, targetEl) {
    if (!node) return false;
    try {
      const nodeRoot = typeof node.getRootNode === 'function' ? node.getRootNode() : null;
      if (!nodeRoot || !nodeRoot.host) return false;
      const targetRoot = typeof targetEl?.getRootNode === 'function' ? targetEl.getRootNode() : null;
      return !targetRoot || nodeRoot !== targetRoot;
    } catch {
      return false;
    }
  }

  function isInteractiveControlOutsideEditor(node, targetEl, doc) {
    if (!node || node.nodeType !== 1) return false;
    if (targetEl && (node === targetEl || targetEl.contains?.(node))) return false;
    if (doc && (node === doc.body || node === doc.documentElement)) return false;
    if (isOtherEditableInputEl(node, targetEl)) return true;
    if (isInsideBlockingOverlayEl(node)) return true;
    if (isInsideDifferentShadowRoot(node, targetEl)) return true;
    const composerShell = targetEl?.closest?.('.surface-composer, [data-testid="agent-input-box"]') || null;
    let cur = node;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 16) {
      if (doc && (cur === doc.body || cur === doc.documentElement)) break;
      if (targetEl && (cur === targetEl || cur.contains?.(targetEl))) {
        if (composerShell && cur === composerShell) break;
        if (cur.contains?.(targetEl)) break;
      }
      const tag = String(cur.tagName || '').toUpperCase();
      if (TP_INTERACTIVE_TAGS.has(tag)) return true;
      if (tag === 'ASIDE' || tag === 'NAV' || tag === 'HEADER' || tag === 'PRE' || tag === 'CODE') return true;
      const ce = cur.getAttribute?.('contenteditable');
      if (ce === 'true' || ce === '' || ce === 'plaintext-only') return true;
      const role = String(cur.getAttribute?.('role') || '').trim().toLowerCase();
      if (role && !TP_NON_INTERACTIVE_ROLES.has(role)) return true;
      const tabAttr = cur.getAttribute?.('tabindex');
      if (tabAttr !== null && tabAttr !== undefined && String(tabAttr).trim() !== '') return true;
      const tid = String(cur.getAttribute?.('data-testid') || '').toLowerCase();
      if (tid && /(?:sidebar|conversation-item|session-item|menu|popover|dropdown|toolbar|code-block|tab-)/.test(tid)) {
        return true;
      }
      cur = cur.parentElement;
      depth += 1;
    }
    return false;
  }

  function canSafelyInterceptGlobalKey(e, targetEl, doc, win = null, opts = {}) {
    if (!targetEl) return false;
    if (isWindowHiddenOrMinimized(doc, win)) return false;
    if (e && (e.isComposing || e.keyCode === 229 || e.which === 229 || e.key === 'Process')) return false;
    const evTarget = getDeepEventTarget(e);
    const rawActiveEl = doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null;
    const deepActiveEl = getDeepActiveElement(doc);
    if (rawActiveEl && deepActiveEl && deepActiveEl !== rawActiveEl) {
      if (deepActiveEl !== targetEl && !targetEl.contains?.(deepActiveEl)) return false;
    }
    if (isInteractiveControlOutsideEditor(evTarget, targetEl, doc)) return false;
    if (isInteractiveControlOutsideEditor(rawActiveEl, targetEl, doc)) return false;
    if (isInteractiveControlOutsideEditor(deepActiveEl, targetEl, doc)) return false;
    if (hasVisibleBlockingModalOverlay(doc, win, opts.now)) return false;
    if (isNativeCompletionMenuOpen(targetEl, doc, win)) return false;
    if (opts.mode !== 'followup' && readEditorText(targetEl).trim() !== '') {
      const composerShell = targetEl.closest?.('.surface-composer, [data-testid="agent-input-box"]') || null;
      const focusNode = deepActiveEl || rawActiveEl || evTarget;
      const insideEditorOrShell = Boolean(
        focusNode
        && (
          focusNode === targetEl
          || targetEl.contains?.(focusNode)
          || (composerShell && (focusNode === composerShell || composerShell.contains?.(focusNode)))
        )
      );
      if (!insideEditorOrShell) return false;
    }
    return true;
  }

  function isCaretAtEnd(editorEl, doc, win) {
    if (!editorEl) return false;
    if (isTextArea(editorEl)) {
      const len = String(editorEl.value || '').length;
      const s = Number.isFinite(editorEl.selectionStart) ? editorEl.selectionStart : len;
      const e = Number.isFinite(editorEl.selectionEnd) ? editorEl.selectionEnd : len;
      return s === len && e === len;
    }
    const sel = win && typeof win.getSelection === 'function' ? win.getSelection() : null;
    if (!sel || !sel.rangeCount) return true;
    try {
      const r = sel.getRangeAt(0);
      if (!r || !r.collapsed) return false;
      const anchorInside = r.startContainer === editorEl || Boolean(editorEl.contains?.(r.startContainer));
      if (!anchorInside) return false;
      const fullText = readEditorText(editorEl);
      if (!fullText.length) return true;
      if (doc && typeof doc.createRange === 'function') {
        const tailRange = doc.createRange();
        tailRange.selectNodeContents(editorEl);
        tailRange.setStart(r.endContainer, r.endOffset);
        const after = String(tailRange.toString() || '').replace(/[\u200B\r\n]/g, '');
        return after.length === 0;
      }
    } catch { }
    return true;
  }

  function insertTextAtomically(editorEl, text, opts = {}) {
    const insertStr = String(text || '');
    if (!editorEl || !insertStr) return { ok: false, channel: 'none' };
    const doc = opts.document || editorEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const win = opts.window || (typeof window !== 'undefined' ? window : null);

    try { editorEl.focus?.({ preventScroll: true }); } catch { }

    if (isTextArea(editorEl)) {
      placeCaretAtEnd(editorEl, doc, win);
      let applied = false;
      if (doc && typeof doc.execCommand === 'function') {
        try {
          applied = Boolean(doc.execCommand('insertText', false, insertStr));
        } catch { applied = false; }
      }
      if (applied) {
        return { ok: true, channel: 'textarea-execCommand' };
      }
      const curVal = String(editorEl.value || '');
      const start = Number.isFinite(editorEl.selectionStart) ? editorEl.selectionStart : curVal.length;
      const end = Number.isFinite(editorEl.selectionEnd) ? editorEl.selectionEnd : curVal.length;
      if (typeof editorEl.setRangeText === 'function') {
        editorEl.setRangeText(insertStr, start, end, 'end');
      } else {
        const nextVal = curVal.slice(0, start) + insertStr + curVal.slice(end);
        const proto = Object.getPrototypeOf(editorEl);
        const desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
        if (desc && typeof desc.set === 'function') desc.set.call(editorEl, nextVal);
        else editorEl.value = nextVal;
        placeCaretAtEnd(editorEl, doc, win);
      }
      try {
        const InputEv = win?.InputEvent || (typeof InputEvent === 'function' ? InputEvent : null);
        editorEl.dispatchEvent?.(InputEv
          ? new InputEv('input', { bubbles: true, data: insertStr, inputType: 'insertText' })
          : { type: 'input', target: editorEl });
      } catch { }
      return { ok: true, channel: 'textarea-setRangeText' };
    }

    const lexEditor = editorEl.__lexicalEditor;
    if (lexEditor && typeof lexEditor.update === 'function' && typeof lexEditor.__agInsertText === 'function') {
      try {
        let inserted = false;
        lexEditor.update(() => {
          inserted = Boolean(lexEditor.__agInsertText(insertStr));
        });
        if (inserted) {
          return { ok: true, channel: 'lexical-update' };
        }
      } catch { }
    }

    if (
      !isCaretAtEnd(editorEl, doc, win)
      || (doc?.activeElement && doc.activeElement !== editorEl && !editorEl.contains?.(doc.activeElement))
    ) {
      placeCaretAtEnd(editorEl, doc, win);
    }

    const beforeDraft = readEditorText(editorEl);
    const didTextLand = () => {
      const cur = readEditorText(editorEl);
      if (cur === beforeDraft) return false;
      return cur.includes(insertStr) || cur.endsWith(insertStr);
    };

    const ensureCollapsedEndAfterWrite = () => {
      try {
        const sel = win && typeof win.getSelection === 'function' ? win.getSelection() : null;
        if (sel && (!sel.isCollapsed || (sel.anchorNode && sel.anchorNode !== editorEl && !editorEl.contains?.(sel.anchorNode)))) {
          placeCaretAtEnd(editorEl, doc, win);
        }
      } catch { }
    };

    const dispatchSyntheticPaste = () => {
      try {
        const ClipEv = win?.ClipboardEvent || (typeof ClipboardEvent === 'function' ? ClipboardEvent : null);
        const DT = win?.DataTransfer || (typeof DataTransfer === 'function' ? DataTransfer : null);
        if (ClipEv && DT && typeof editorEl.dispatchEvent === 'function') {
          const dt = new DT();
          dt.setData('text/plain', insertStr);
          const pasteEv = new ClipEv('paste', { bubbles: true, cancelable: true, clipboardData: dt });
          editorEl.dispatchEvent(pasteEv);
          return Boolean(pasteEv.defaultPrevented);
        }
      } catch { }
      return false;
    };

    try {
      const guardRoot = win || (typeof globalThis !== 'undefined' ? globalThis : null);
      const nowTs = Date.now();
      const prevAccept = guardRoot?.__agLastTabPredictAccept;
      if (
        prevAccept
        && prevAccept.editor === editorEl
        && prevAccept.text === insertStr
        && (nowTs - Number(prevAccept.at || 0)) < 260
      ) {
        return { ok: true, channel: 'dedup-guarded' };
      }
      if (guardRoot) {
        guardRoot.__agLastTabPredictAccept = { editor: editorEl, text: insertStr, at: nowTs };
      }
    } catch { }

    const deduplicateAccidentalDoubleWrite = () => {
      try {
        if (!editorEl || editorEl.isConnected === false || insertStr.length < 2) return false;
        const expectedSingle = beforeDraft + insertStr;
        const expectedDouble = beforeDraft + insertStr + insertStr;
        const curNow = readEditorText(editorEl);
        if (curNow !== expectedDouble) return false;
        let removedByRange = false;
        if (doc && typeof doc.createRange === 'function' && win && typeof win.getSelection === 'function') {
          const tailNode = findCaretTailNode(editorEl);
          const leaf = tailNode?.lastChild && tailNode.lastChild.nodeType === 3 ? tailNode.lastChild : (tailNode?.nodeType === 3 ? tailNode : null);
          if (leaf && typeof leaf.nodeValue === 'string' && leaf.nodeValue.endsWith(insertStr + insertStr)) {
            const totalLen = leaf.nodeValue.length;
            const r = doc.createRange();
            r.setStart(leaf, totalLen - insertStr.length);
            r.setEnd(leaf, totalLen);
            const sel = win.getSelection();
            sel?.removeAllRanges?.();
            sel?.addRange?.(r);
            if (typeof doc.execCommand === 'function') {
              try { doc.execCommand('delete', false); } catch { }
            }
            if (readEditorText(editorEl) === expectedSingle) {
              removedByRange = true;
            }
          }
        }
        if (!removedByRange && readEditorText(editorEl) === expectedDouble) {
          const tailNode = findCaretTailNode(editorEl);
          if (tailNode && tailNode !== editorEl && tailNode.childNodes?.length === 1 && tailNode.firstChild?.nodeType === 3) {
            tailNode.firstChild.nodeValue = String(tailNode.firstChild.nodeValue || '').slice(0, -insertStr.length);
          } else {
            editorEl.textContent = expectedSingle;
          }
        }
        placeCaretAtEnd(editorEl, doc, win);
        return true;
      } catch {
        return false;
      }
    };

    const schedulePostFrameVerification = (verifyOpts = {}) => {
      const waitFrames = Math.max(1, Number(verifyOpts.waitFrames) || 1);
      const allowFallbackRetry = verifyOpts.allowFallbackRetry !== false;
      let userClearedOrSent = false;
      const markUserMutated = (ev) => {
        const it = String(ev?.inputType || '');
        if (it.startsWith('delete') || ev?.key === 'Enter' || ev?.key === 'Backspace' || ev?.key === 'Delete') {
          userClearedOrSent = true;
        }
      };
      try {
        editorEl.addEventListener?.('beforeinput', markUserMutated, true);
        editorEl.addEventListener?.('keydown', markUserMutated, true);
      } catch { }
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(() => {
          if (!userClearedOrSent) deduplicateAccidentalDoubleWrite();
        });
      }
      const timerFn = (win && typeof win.setTimeout === 'function') ? win.setTimeout.bind(win) : setTimeout;
      timerFn(() => {
        if (!userClearedOrSent) deduplicateAccidentalDoubleWrite();
      }, 64);
      const verifyFn = () => {
        try {
          editorEl.removeEventListener?.('beforeinput', markUserMutated, true);
          editorEl.removeEventListener?.('keydown', markUserMutated, true);
          if (editorEl.isConnected === false || userClearedOrSent) return;
          if (deduplicateAccidentalDoubleWrite()) return;
          const curNow = readEditorText(editorEl);
          const stillUnchanged = curNow === beforeDraft || (beforeDraft.trim() === '' && curNow.trim() === '');
          if (allowFallbackRetry && stillUnchanged && !curNow.includes(insertStr)) {
            editorEl.focus?.({ preventScroll: true });
            placeCaretAtEnd(editorEl, doc, win);
            const pasted = dispatchSyntheticPaste();
            if (!pasted && readEditorText(editorEl) === beforeDraft) {
              editorEl.textContent = beforeDraft + insertStr;
              try {
                const InputEv = win?.InputEvent || (typeof InputEvent === 'function' ? InputEvent : null);
                editorEl.dispatchEvent?.(InputEv
                  ? new InputEv('input', { bubbles: true, data: insertStr, inputType: 'insertText' })
                  : { type: 'input', target: editorEl });
              } catch { }
            }
            placeCaretAtEnd(editorEl, doc, win);
          } else {
            ensureCollapsedEndAfterWrite();
          }
        } catch { }
      };
      const rafFn = (win && typeof win.requestAnimationFrame === 'function')
        ? win.requestAnimationFrame.bind(win)
        : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (rafFn) {
        let remaining = waitFrames;
        const step = () => {
          if (!userClearedOrSent) deduplicateAccidentalDoubleWrite();
          remaining -= 1;
          if (remaining <= 0) verifyFn();
          else rafFn(step);
        };
        rafFn(step);
      }
    };

    const isLexicalHost = editorEl.getAttribute?.('data-lexical-editor') === 'true';
    if (isLexicalHost) {
      const pasteClaimedFirst = dispatchSyntheticPaste();
      if (pasteClaimedFirst || didTextLand()) {
        const landedSync = didTextLand();
        if (landedSync) deduplicateAccidentalDoubleWrite();
        ensureCollapsedEndAfterWrite();
        schedulePostFrameVerification({ waitFrames: landedSync ? 1 : 3, allowFallbackRetry: false });
        return { ok: true, channel: 'clipboard-paste' };
      }
    }

    if (doc && typeof doc.execCommand === 'function') {
      let beforeInputClaimedByFramework = false;
      const onProbeBeforeInput = (ev) => {
        if (ev && ev.defaultPrevented) {
          beforeInputClaimedByFramework = true;
        }
      };
      try {
        editorEl.addEventListener?.('beforeinput', onProbeBeforeInput, false);
        const ok = Boolean(doc.execCommand('insertText', false, insertStr));
        editorEl.removeEventListener?.('beforeinput', onProbeBeforeInput, false);
        if (ok && didTextLand()) {
          deduplicateAccidentalDoubleWrite();
          ensureCollapsedEndAfterWrite();
          schedulePostFrameVerification({ waitFrames: 1, allowFallbackRetry: false });
          return { ok: true, channel: 'execCommand-insertText' };
        }
        if (beforeInputClaimedByFramework) {
          ensureCollapsedEndAfterWrite();
          schedulePostFrameVerification({ waitFrames: 3, allowFallbackRetry: false });
          return { ok: true, channel: 'execCommand-insertText' };
        }
      } catch {
        try { editorEl.removeEventListener?.('beforeinput', onProbeBeforeInput, false); } catch { }
      }
    }

    if (!isLexicalHost) {
      const pasteClaimed = dispatchSyntheticPaste();
      if (pasteClaimed || didTextLand()) {
        const landedSync = didTextLand();
        if (landedSync) deduplicateAccidentalDoubleWrite();
        ensureCollapsedEndAfterWrite();
        schedulePostFrameVerification({ waitFrames: landedSync ? 1 : 3, allowFallbackRetry: false });
        return { ok: true, channel: 'clipboard-paste' };
      }
    }

    try {
      const InputEv = win?.InputEvent || (typeof InputEvent === 'function' ? InputEvent : null);
      if (InputEv && typeof editorEl.dispatchEvent === 'function') {
        const bi = new InputEv('beforeinput', {
          bubbles: true,
          cancelable: true,
          data: insertStr,
          inputType: 'insertText'
        });
        editorEl.dispatchEvent(bi);
        if (bi.defaultPrevented || didTextLand()) {
          const landedSync = didTextLand();
          if (landedSync) deduplicateAccidentalDoubleWrite();
          ensureCollapsedEndAfterWrite();
          schedulePostFrameVerification({ waitFrames: landedSync ? 1 : 2, allowFallbackRetry: !landedSync });
          return { ok: true, channel: 'beforeinput' };
        }
      }
    } catch { }

    const prev = readEditorText(editorEl);
    editorEl.textContent = prev + insertStr;
    placeCaretAtEnd(editorEl, doc, win);
    try {
      const InputEv = win?.InputEvent || (typeof InputEvent === 'function' ? InputEvent : null);
      editorEl.dispatchEvent?.(InputEv
        ? new InputEv('input', { bubbles: true, data: insertStr, inputType: 'insertText' })
        : { type: 'input', target: editorEl });
    } catch { }
    schedulePostFrameVerification({ waitFrames: 1, allowFallbackRetry: false });
    return { ok: true, channel: 'dom-fallback' };
  }

  function readTextBeforeCaret(editorEl, doc, win) {
    try {
      if (isTextArea(editorEl)) {
        const end = Number.isFinite(editorEl.selectionStart) ? editorEl.selectionStart : String(editorEl.value || '').length;
        return String(editorEl.value || '').slice(0, end);
      }
      const sel = win && typeof win.getSelection === 'function' ? win.getSelection() : null;
      if (sel && sel.rangeCount > 0 && doc && typeof doc.createRange === 'function') {
        const r = sel.getRangeAt(0);
        if (r && (r.startContainer === editorEl || editorEl.contains?.(r.startContainer))) {
          const headRange = doc.createRange();
          headRange.selectNodeContents(editorEl);
          headRange.setEnd(r.startContainer, r.startOffset);
          return String(headRange.toString() || '').replace(/\u200B/g, '');
        }
      }
    } catch { }
    return readEditorText(editorEl);
  }

  function isNativeCompletionMenuOpen(editorEl, doc, win = null) {
    try {
      if (!editorEl) return false;
      const items = typeof doc?.querySelectorAll === 'function'
        ? Array.from(doc.querySelectorAll('[role="option"][id^="typeahead-item-"]') || [])
        : [];
      for (const item of items) {
        if (item && !item.closest?.('#ag-context-meter') && isElementVisiblyShown(item, win)) {
          return true;
        }
      }
    } catch { }
    return false;
  }

  function isManagedChatEditor(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.disabled || el.readOnly) return false;
    if (isInsideBlockingOverlayEl(el)) {
      return false;
    }
    if (isInlineConversationToolCardInput(el)) return false;
    if (el.getAttribute?.('data-lexical-editor') === 'true' && el.getAttribute?.('contenteditable') === 'true') return true;
    if (el.getAttribute?.('contenteditable') === 'true' && (el.getAttribute?.('role') === 'combobox' || el.closest?.('.surface-composer, [data-testid="agent-input-box"]'))) return true;
    if (isTextArea(el) && el.closest?.('.surface-composer, [data-testid="agent-input-box"]')) return true;
    return false;
  }

  const VOICE_BUTTON = 'button, [role="button"]';
  const VOICE_ATTRS = ['aria-label', 'title', 'data-testid'];
  const voiceComposer = el => el?.closest?.('.surface-composer') || el?.closest?.('[data-testid="agent-input-box"]');

  function isVoiceButton(button) {
    return VOICE_ATTRS.some(attr => /voice|dictat|mic|record|\u8BED\u97F3|\u9EA6\u514B\u98CE|\u5F55\u97F3|\u542C\u5199/i.test(button?.getAttribute?.(attr) || ''));
  }

  function createVoiceGuard() {
    const sessions = new WeakSet();
    let hasRecordedSession = false;
    return {
      press(target) {
        const button = target?.closest?.(VOICE_BUTTON);
        const composer = isVoiceButton(button) && voiceComposer(button);
        if (composer) {
          sessions.add(composer);
          hasRecordedSession = true;
        }
        return composer;
      },
      resume(target) {
        if (!hasRecordedSession) return;
        const comp = voiceComposer(target);
        if (comp) sessions.delete(comp);
      },
      hasSession() {
        return hasRecordedSession;
      },
      active(editor) {
        const composer = voiceComposer(editor);
        if (!composer) return false;
        if (sessions.has(composer)) return true;
        for (const button of composer.querySelectorAll?.(VOICE_BUTTON) || []) {
          if (!isVoiceButton(button)) continue;
          if (button.getAttribute('aria-pressed') === 'true'
            || /^(recording|active|listening)$/i.test(button.getAttribute('data-state'))
            || VOICE_ATTRS.some(attr => /stop.*(?:record|dictat|listening|voice)|\u505C\u6B62.*(?:\u8BED\u97F3|\u5F55\u97F3|\u542C\u5199)/i.test(button.getAttribute(attr)))) return true;
        }
        return false;
      },
      observe(observer, editor) {
        const composer = voiceComposer(editor);
        if (composer && composer !== editor) {
          const compTid = composer.getAttribute?.('data-testid');
          const ownerDoc = composer.ownerDocument;
          if (
            composer === ownerDoc?.body
            || composer === ownerDoc?.documentElement
            || compTid === 'conversation-view'
            || compTid === 'message-list'
            || composer.querySelector?.('[data-testid="conversation-view"], [data-testid="message-list"]')
          ) {
            return;
          }
          observer.observe(composer, {
            subtree: true, childList: true, attributes: true,
            attributeFilter: ['aria-pressed', 'data-state', ...VOICE_ATTRS]
          });
        }
      }
    };
  }

  function createTypingPredictorController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const debounceMs = Math.max(40, Math.min(2000, Number(options.debounceMs ?? DEFAULT_DEBOUNCE_MS) || DEFAULT_DEBOUNCE_MS));
    const cooldownMs = Math.max(1000, Number(options.cooldownMs ?? DEFAULT_COOLDOWN_MS) || DEFAULT_COOLDOWN_MS);
    const cache = createLruCache(options.cacheLimit ?? DEFAULT_CACHE_LIMIT);
    const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
    const setTimeoutFn = typeof options.setTimeout === 'function'
      ? options.setTimeout
      : (fn, ms) => (win?.setTimeout ? win.setTimeout(fn, ms) : setTimeout(fn, ms));
    const clearTimeoutFn = typeof options.clearTimeout === 'function'
      ? options.clearTimeout
      : (id) => (win?.clearTimeout ? win.clearTimeout(id) : clearTimeout(id));

    const getRouteId = typeof options.getRouteId === 'function' ? options.getRouteId : () => null;
    const getProjectKey = typeof options.getProjectKey === 'function' ? options.getProjectKey : () => '';
    const getRecentTurns = typeof options.getRecentTurns === 'function' ? options.getRecentTurns : () => [];
    const getTurnEpoch = typeof options.getTurnEpoch === 'function'
      ? options.getTurnEpoch
      : (typeof options.getTurnCount === 'function' ? options.getTurnCount : null);
    const scopeTurnsCacheTtlMs = Math.max(
      100,
      Math.min(10000, Number(options.scopeTurnsCacheTtlMs ?? SCOPE_TURNS_CACHE_TTL_MS) || SCOPE_TURNS_CACHE_TTL_MS)
    );
    const getModelAlias = typeof options.getModelAlias === 'function' ? options.getModelAlias : () => undefined;
    const isHostBusy = typeof options.isHostBusy === 'function' ? options.isHostBusy : () => false;
    const getFxController = typeof options.getFxController === 'function' ? options.getFxController : () => null;
    const getPredictBackend = typeof options.getPredictBackend === 'function' ? options.getPredictBackend : null;
    let predictBackendOverride = typeof options.predictBackend === 'string' && options.predictBackend.trim()
      ? options.predictBackend.trim()
      : null;
    const resolvePredictBackend = () => {
      const raw = predictBackendOverride || (getPredictBackend ? getPredictBackend() : '') || 'host_account';
      return String(raw || 'host_account').trim() || 'host_account';
    };
    const requestPrediction = typeof options.requestPrediction === 'function' ? options.requestPrediction : null;
    const onPredictionChange = typeof options.onPredictionChange === 'function' ? options.onPredictionChange : null;
    const onDiagnosticsChange = typeof options.onDiagnosticsChange === 'function' ? options.onDiagnosticsChange : null;

    let editorUidSeq = 1;
    const editorInstanceIds = typeof WeakMap === 'function' ? new WeakMap() : null;
    function getEditorInstanceId(ed) {
      if (!ed || !editorInstanceIds) return 'ed-0';
      let id = editorInstanceIds.get(ed);
      if (!id) {
        id = `ed-${editorUidSeq++}`;
        editorInstanceIds.set(ed, id);
      }
      return id;
    }

    function isValidSingleSplitRouteId(raw) {
      const value = String(raw == null ? '' : raw).trim();
      if (!value) return false;
      const lower = value.toLowerCase();
      if (lower === 'default' || lower === '_new' || lower === '.' || lower === '..' || lower.startsWith('new:')) return false;
      if (value.includes('+') || value.includes('/') || value.includes('?') || value.includes('#') || value.includes('..')) {
        return false;
      }
      return true;
    }

    function decodeRouteTokenSafe(raw) {
      try { return decodeURIComponent(String(raw == null ? '' : raw)).trim(); } catch { return String(raw == null ? '' : raw).trim(); }
    }

    function readActiveLocation() {
      try {
        if (win && win.location) return win.location;
      } catch { }
      try {
        if (doc && doc.defaultView && doc.defaultView.location) return doc.defaultView.location;
      } catch { }
      try {
        if (typeof globalThis !== 'undefined' && globalThis.location) return globalThis.location;
      } catch { }
      return null;
    }

    function parseSplitPaneRouteInfo() {
      const loc = readActiveLocation();
      let pathname = '';
      let search = '';
      if (loc) {
        pathname = typeof loc.pathname === 'string' ? loc.pathname : '';
        search = typeof loc.search === 'string' ? loc.search : '';
        if ((!pathname || !search) && typeof loc.href === 'string' && loc.href) {
          const href = loc.href;
          const qIdx = href.indexOf('?');
          const hIdx = href.indexOf('#');
          if (!search && qIdx >= 0) {
            const endIdx = hIdx >= 0 && hIdx > qIdx ? hIdx : href.length;
            search = href.slice(qIdx, endIdx);
          }
          if (!pathname) {
            const pathPart = qIdx >= 0 ? href.slice(0, qIdx) : (hIdx >= 0 ? href.slice(0, hIdx) : href);
            const schemeIdx = pathPart.indexOf('://');
            if (schemeIdx >= 0) {
              const slashIdx = pathPart.indexOf('/', schemeIdx + 3);
              pathname = slashIdx >= 0 ? pathPart.slice(slashIdx) : '';
            } else {
              pathname = pathPart;
            }
          }
        }
      }
      let rawSlots = [];
      let hasPlusInPath = false;
      const match = pathname.match(/\/c\/([^/?#]+)/);
      if (match && match[1]) {
        const decodedSeg = decodeRouteTokenSafe(match[1]);
        if (decodedSeg.includes('+')) {
          hasPlusInPath = true;
          rawSlots = decodedSeg.split('+').map((part) => part.trim());
        } else if (decodedSeg) {
          rawSlots = [decodedSeg];
        }
      }
      const slotIds = rawSlots.map((s) => (isValidSingleSplitRouteId(s) ? s : ''));
      let rawFocused = '';
      if (search) {
        const focusMatch = search.match(/[?&]focused=([^&#]*)/i);
        if (focusMatch && focusMatch[1] !== undefined) {
          rawFocused = decodeRouteTokenSafe(focusMatch[1]);
        }
      }
      const focusedId = isValidSingleSplitRouteId(rawFocused) ? rawFocused : '';
      let focusedSlotIndex = -1;
      if (rawFocused && rawSlots.length > 0) {
        const targetLower = rawFocused.toLowerCase();
        focusedSlotIndex = rawSlots.findIndex((s) => s && s.toLowerCase() === targetLower);
      }
      if (focusedSlotIndex < 0 && focusedId && slotIds.length > 0) {
        const targetLower = focusedId.toLowerCase();
        focusedSlotIndex = slotIds.findIndex((s) => s && s.toLowerCase() === targetLower);
      }
      if (focusedSlotIndex < 0 && rawSlots.length === 1 && !hasPlusInPath) {
        focusedSlotIndex = 0;
      }
      const isSplit = hasPlusInPath || rawSlots.length > 1;
      return { isSplit, rawSlots, slotIds, rawFocused, focusedId, focusedSlotIndex };
    }

    function normalizeSingleRoute(raw, routeInfoOpt = null) {
      const value = String(raw == null ? '' : raw).trim();
      if (!value) return '';
      if (isValidSingleSplitRouteId(value)) return value;
      if (value.includes('+')) {
        const routeInfo = routeInfoOpt || parseSplitPaneRouteInfo();
        if (routeInfo.rawFocused && !routeInfo.focusedId) return '';
        const parts = value.split('+').map((p) => p.trim()).filter(isValidSingleSplitRouteId);
        if (routeInfo.focusedId && parts.some((p) => p.toLowerCase() === routeInfo.focusedId.toLowerCase())) {
          return routeInfo.focusedId;
        }
        if (routeInfo.focusedId) return routeInfo.focusedId;
        return parts[0] || '';
      }
      return '';
    }

    function isExcludedConvView(view) {
      if (!view || view.isConnected === false || view.hidden === true) return true;
      try {
        if (
          isInsideBlockingOverlayEl(view)
          || view.closest?.('[data-testid="side-question-tab-conversation"]')
          || view.closest?.('[data-subagent-id]')
          || view.closest?.('[data-testid*="subagent"]')
        ) {
          return true;
        }
      } catch { }
      return false;
    }

    function listPrimaryConversationViews() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return [];
      const raw = Array.from(doc.querySelectorAll('[data-testid="conversation-view"]') || []);
      return raw.filter((v) => !isExcludedConvView(v));
    }

    function resolveEditorScope(editorEl) {
      let domRoute = '';
      let domProject = '';
      let isSubagent = false;
      let convView = null;
      try {
        const subRoot = editorEl?.closest?.('[data-testid="side-question-tab-conversation"], [data-subagent-id], [data-testid*="subagent"]');
        isSubagent = Boolean(subRoot);
        convView = !isSubagent ? (editorEl?.closest?.('[data-testid="conversation-view"]') || null) : null;
        const idHost = editorEl?.closest?.('[data-cascade-id], [data-session-id], [data-conversation-id], [data-subagent-id]');
        if (idHost && typeof idHost.getAttribute === 'function') {
          const rawDom = String(
            idHost.getAttribute('data-cascade-id')
            || idHost.getAttribute('data-session-id')
            || idHost.getAttribute('data-conversation-id')
            || idHost.getAttribute('data-subagent-id')
            || ''
          ).trim();
          if (isValidSingleSplitRouteId(rawDom)) domRoute = rawDom;
        }
        const projHost = editorEl?.closest?.('[data-workspace-path], [data-project-path], [data-workspace-uri], [data-project-id]');
        if (projHost && typeof projHost.getAttribute === 'function') {
          domProject = String(
            projHost.getAttribute('data-workspace-path')
            || projHost.getAttribute('data-project-path')
            || projHost.getAttribute('data-workspace-uri')
            || projHost.getAttribute('data-project-id')
            || ''
          ).trim();
        }
      } catch { }
      const routeInfo = parseSplitPaneRouteInfo();
      const views = !isSubagent ? listPrimaryConversationViews() : [];
      const slotIndex = convView ? views.indexOf(convView) : -1;
      let slotRoute = '';
      let hasExplicitBlankSlot = false;
      if (!isSubagent && !domRoute) {
        if (slotIndex >= 0 && slotIndex < routeInfo.rawSlots.length) {
          const validSlot = routeInfo.slotIds[slotIndex] || '';
          if (validSlot) slotRoute = validSlot;
          else if (routeInfo.rawSlots[slotIndex]) hasExplicitBlankSlot = true;
        } else if (views.length === 1 && convView === views[0]) {
          slotRoute = routeInfo.focusedId || (routeInfo.slotIds.length === 1 ? (routeInfo.slotIds[0] || '') : '');
        }
      }
      const isSplitPane = routeInfo.isSplit || views.length > 1;
      let cleanRoute = '';
      if (domRoute) {
        cleanRoute = domRoute;
      } else if (isSubagent) {
        cleanRoute = '';
      } else if (slotRoute) {
        cleanRoute = slotRoute;
      } else if (hasExplicitBlankSlot) {
        cleanRoute = '';
      } else if (!isSplitPane) {
        cleanRoute = normalizeSingleRoute(getRouteId(editorEl), routeInfo) || routeInfo.focusedId || routeInfo.slotIds[0] || '';
      }
      const rawProj = domProject || String(getProjectKey(editorEl) || '').trim();
      const projNorm = rawProj.replace(/[\\/]+$/, '').toLowerCase();
      const edKey = getEditorInstanceId(editorEl);
      const scopeKey = cleanRoute
        ? `session|${projNorm}|${cleanRoute.toLowerCase()}`
        : `new|${projNorm}|${isSubagent ? 'sub' : 'main'}|${edKey}`;
      return {
        routeId: cleanRoute || null,
        projectKey: projNorm,
        scopeKey,
        isSubagent,
        isNewSession: !cleanRoute,
        domRoute,
        slotRoute,
        slotIndex,
        hasExplicitBlankSlot,
        isSplitPane
      };
    }

    let enabled = options.enabled !== false;
    let started = false;
    let disposed = false;
    let isComposing = false;
    let lastCompositionEndAt = 0;
    let cooldownUntil = 0;
    let reqSeq = 0;
    let debounceTimer = null;
    let inFlightController = null;
    let inFlightKey = '';
    let activeCacheKey = '';
    let activeEditorEl = null;
    const lastObservedDrafts = new WeakMap();
    let pendingBeforeInputTimer = null;
    let editorObserver = null;
    let observedEditorEl = null;
    const cachedConvViews = new Set();
    let cachedConvViewsScanAt = 0;
    const PREDICTOR_CONV_ANCESTOR_MAX_DEPTH = 32;
    const LAST_TURN_HINT_LIMIT = 256;
    const voiceGuard = createVoiceGuard();
    const keyboardEdits = new WeakMap();
    const lastTurnHintByRoute = new Map();
    let turnScopeEpoch = 0;
    let lastHostBusySeen = false;
    let editorScopeCache = typeof WeakMap === 'function' ? new WeakMap() : null;
    const recentTurnsCache = new Map();

    function invalidateScopeAndTurnsCache() {
      turnScopeEpoch += 1;
      if (typeof WeakMap === 'function') {
        editorScopeCache = new WeakMap();
      }
      recentTurnsCache.clear();
    }

    function readLocationCacheToken() {
      const loc = readActiveLocation();
      if (!loc) return '';
      const pathname = typeof loc.pathname === 'string' ? loc.pathname : '';
      const search = typeof loc.search === 'string' ? loc.search : '';
      const href = (!pathname && !search && typeof loc.href === 'string') ? loc.href : '';
      return `${pathname}|${search}|${href}`;
    }

    function peekLastTurnHint(routeKey) {
      const k = String(routeKey || '').trim().toLowerCase();
      if (!k || !lastTurnHintByRoute.has(k)) return '';
      return lastTurnHintByRoute.get(k) || '';
    }

    function resolveTurnEpochToken(routeId) {
      const ext = getTurnEpoch ? String(getTurnEpoch(routeId) ?? '') : '';
      const hint = routeId ? peekLastTurnHint(routeId) : '';
      return `${turnScopeEpoch}:${ext}:${hint}`;
    }

    function getCachedEditorScope(editorEl) {
      if (!editorEl || !editorScopeCache) return resolveEditorScope(editorEl);
      const busyNow = Boolean(isHostBusy());
      if (lastHostBusySeen && !busyNow) {
        invalidateScopeAndTurnsCache();
      }
      lastHostBusySeen = busyNow;
      const now = nowFn();
      const locTok = readLocationCacheToken();
      const hit = editorScopeCache.get(editorEl);
      if (
        hit
        && hit.epoch === turnScopeEpoch
        && hit.locTok === locTok
        && (now - hit.at) >= 0
        && (now - hit.at) < scopeTurnsCacheTtlMs
      ) {
        return hit.scope;
      }
      const scope = resolveEditorScope(editorEl);
      editorScopeCache.set(editorEl, {
        epoch: turnScopeEpoch,
        locTok,
        at: now,
        scope
      });
      return scope;
    }

    function getCachedRecentTurns(editorEl, scopeOpt = null) {
      const scope = scopeOpt || getCachedEditorScope(editorEl);
      const now = nowFn();
      const edId = getEditorInstanceId(editorEl);
      const routeKey = String(scope?.routeId || scope?.scopeKey || '');
      const epochTok = resolveTurnEpochToken(scope?.routeId || null);
      const cacheKey = `${edId}|${routeKey}|${epochTok}`;
      const hit = recentTurnsCache.get(cacheKey);
      if (
        hit
        && hit.editorEl === editorEl
        && (now - hit.at) >= 0
        && (now - hit.at) < scopeTurnsCacheTtlMs
      ) {
        return hit.turns;
      }
      const rawTurns = getRecentTurns(editorEl);
      const turns = Array.isArray(rawTurns) ? rawTurns : [];
      if (recentTurnsCache.size >= 16) {
        const oldestKey = recentTurnsCache.keys().next().value;
        if (oldestKey !== undefined) recentTurnsCache.delete(oldestKey);
      }
      recentTurnsCache.set(cacheKey, {
        at: now,
        editorEl,
        routeKey,
        epochTok,
        turns
      });
      return turns;
    }

    function setLastTurnHint(routeKey, hint) {
      const k = String(routeKey || '').trim().toLowerCase();
      if (!k) return;
      if (lastTurnHintByRoute.has(k)) lastTurnHintByRoute.delete(k);
      lastTurnHintByRoute.set(k, String(hint));
      while (lastTurnHintByRoute.size > LAST_TURN_HINT_LIMIT) {
        const oldest = lastTurnHintByRoute.keys().next().value;
        if (oldest === undefined) break;
        lastTurnHintByRoute.delete(oldest);
      }
    }

    function getLastTurnHint(routeKey) {
      const k = String(routeKey || '').trim().toLowerCase();
      if (!k || !lastTurnHintByRoute.has(k)) return '';
      const val = lastTurnHintByRoute.get(k);
      lastTurnHintByRoute.delete(k);
      lastTurnHintByRoute.set(k, val);
      return val || '';
    }

    function isValidSessionRouteId(id) {
      return isValidSingleSplitRouteId(id);
    }

    function isVoiceDictationActive(editorEl) {
      return voiceGuard.active(editorEl);
    }

    let activeState = {
      editorEl: null,
      mode: '',
      baseDraft: '',
      suggestion: '',
      source: '',
      model: '',
      routeId: null,
      shownAt: 0
    };

    const diagLog = [];
    let lastFailureReason = '';
    let lastFailureAt = 0;
    const metrics = {
      aiRequestCount: 0,
      aiSuccessCount: 0,
      aiErrorCount: 0,
      cacheHitCount: 0,
      localHitCount: 0,
      prefixConsumeCount: 0,
      acceptCount: 0,
      abortCount: 0,
      followupShownCount: 0,
      inlineShownCount: 0,
      cooldownSkipCount: 0
    };

    function buildDiagnosticsSnapshot() {
      return {
        metrics: { ...metrics },
        cacheSize: cache.size(),
        inCooldown: nowFn() < cooldownUntil,
        cooldownRemainingMs: Math.max(0, cooldownUntil - nowFn()),
        lastFailureReason,
        lastFailureAt,
        recentLogs: diagLog.slice()
      };
    }

    function emitDiagnosticsChange() {
      if (!onDiagnosticsChange) return;
      try {
        onDiagnosticsChange(buildDiagnosticsSnapshot());
      } catch { }
    }

    function pushDiag(entry) {
      diagLog.push({
        at: new Date(nowFn()).toISOString(),
        mode: entry.mode || '',
        source: entry.source || '',
        stage: entry.stage || '',
        reason: entry.reason ? String(entry.reason).slice(0, 120) : '',
        cached: Boolean(entry.cached),
        latencyMs: Number.isFinite(entry.latencyMs) ? Math.round(entry.latencyMs) : null,
        suggestionChars: Number(entry.suggestionChars) || 0,
        model: entry.model || ''
      });
      if (diagLog.length > DEFAULT_DIAG_LIMIT) {
        diagLog.splice(0, diagLog.length - DEFAULT_DIAG_LIMIT);
      }
    }

    function cancelDebounce() {
      if (debounceTimer !== null) {
        clearTimeoutFn(debounceTimer);
        debounceTimer = null;
      }
    }

    function abortInFlight(reason = 'aborted') {
      if (inFlightController) {
        try { inFlightController.abort(reason); } catch { }
        inFlightController = null;
        inFlightKey = '';
        metrics.abortCount += 1;
      }
    }

    function syncToFxOverlay(editorEl, suggestion, mode, source) {
      const fx = getFxController();
      if (fx && typeof fx.setInlinePrediction === 'function') {
        fx.setInlinePrediction(editorEl, suggestion ? { text: suggestion, mode, source } : null);
      }
      if (onPredictionChange) {
        try {
          onPredictionChange({
            editorEl: editorEl || null,
            suggestion: suggestion || '',
            mode: mode || '',
            source: source || ''
          });
        } catch { }
      }
    }

    function clearActiveSuggestion(opts = {}) {
      if (opts.cancelTimer !== false) cancelDebounce();
      if (opts.abort !== false) {
        reqSeq += 1;
        abortInFlight(opts.reason || 'cleared');
      }
      const prevEditor = activeState.editorEl;
      const hadSug = Boolean(activeState.suggestion);
      activeCacheKey = '';
      activeState = {
        editorEl: null,
        mode: '',
        baseDraft: '',
        suggestion: '',
        source: '',
        model: '',
        routeId: null,
        shownAt: 0
      };
      if (hadSug || prevEditor) {
        syncToFxOverlay(prevEditor, '', '', '');
      }
      if (!inFlightController) {
        detachEditorObserver();
      }
    }

    function showSuggestion(editorEl, { mode, baseDraft, suggestion, source, model, routeId }) {
      if (!editorEl || !suggestion) return false;
      ensureEditorObserver(editorEl);
      try {
        const guardRoot = win || (typeof globalThis !== 'undefined' ? globalThis : null);
        if (guardRoot && guardRoot.__agLastTabPredictAccept) {
          guardRoot.__agLastTabPredictAccept = null;
        }
      } catch { }
      activeState = {
        editorEl,
        mode,
        baseDraft: String(baseDraft || ''),
        suggestion: String(suggestion),
        source: String(source || ''),
        model: String(model || ''),
        routeId: routeId || null,
        shownAt: nowFn()
      };
      if (mode === 'followup') metrics.followupShownCount += 1;
      else metrics.inlineShownCount += 1;
      syncToFxOverlay(editorEl, activeState.suggestion, mode, source);
      return true;
    }

    function cancelPendingBeforeInputTimer() {
      if (pendingBeforeInputTimer !== null) {
        clearTimeoutFn(pendingBeforeInputTimer);
        pendingBeforeInputTimer = null;
      }
    }

    function canRunAiRequest(editorEl, gateOpts = {}) {
      if (disposed || !started || !enabled) return { ok: false, reason: 'disabled' };
      if (isWindowHiddenOrMinimized(doc, win)) return { ok: false, reason: 'document_hidden' };
      if (isComposing) return { ok: false, reason: 'ime_composing' };
      if (isHostBusy()) return { ok: false, reason: 'host_busy' };
      if (!editorEl || !editorEl.isConnected) return { ok: false, reason: 'no_editor' };
      if (isVoiceDictationActive(editorEl)) return { ok: false, reason: 'voice_active' };
      const activeEl = getDeepActiveElement(doc) || (doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null);
      if (gateOpts && gateOpts.allowUnfocusedEmptyFollowup === true) {
        if (isOtherEditableInputEl(activeEl, editorEl) && !isInsideBlockingOverlayEl(activeEl)) {
          return { ok: false, reason: 'editor_not_focused' };
        }
        if (isInsideBlockingOverlayEl(activeEl) || hasVisibleBlockingModalOverlay(doc, win, nowFn())) {
          return { ok: false, reason: 'blocking_overlay' };
        }
      } else {
        if (isInsideBlockingOverlayEl(activeEl) || hasVisibleBlockingModalOverlay(doc, win, nowFn())) {
          return { ok: false, reason: 'blocking_overlay' };
        }
        if (doc?.activeElement && doc.activeElement !== editorEl && !editorEl.contains?.(doc.activeElement)) {
          return { ok: false, reason: 'editor_not_focused' };
        }
        if (!isCaretAtEnd(editorEl, doc, win)) return { ok: false, reason: 'caret_not_at_end' };
      }
      if (isNativeCompletionMenuOpen(editorEl, doc, win)) return { ok: false, reason: 'native_completion_open' };
      if (!requestPrediction) return { ok: false, reason: 'no_transport' };
      return { ok: true, reason: '' };
    }

    function resolveEditorFromEvent(e) {
      let target = e?.target;
      if (!target) return null;
      if (target.nodeType === 3) target = target.parentElement;
      if (!target || target.nodeType !== 1) return null;
      if (isManagedChatEditor(target)) return target;
      const closest = target.closest?.('div[data-lexical-editor="true"][contenteditable="true"], [contenteditable="true"][role="combobox"], .surface-composer textarea');
      return isManagedChatEditor(closest) ? closest : null;
    }

    function detachEditorObserver() {
      if (editorObserver) {
        try { editorObserver.disconnect(); } catch { }
        editorObserver = null;
      }
      observedEditorEl = null;
    }

    const PREDICTOR_CHAT_FLOW_TESTIDS = new Set([
      'conversation-view',
      'message-list',
      'agent-response',
      'user-message',
      'user-input-step',
      'cascade-message',
      'assistant-message',
      'autoscroll-viewport'
    ]);

    function pruneDisconnectedConvViews() {
      let pruned = false;
      for (const view of cachedConvViews) {
        if (!view || view.isConnected === false) {
          cachedConvViews.delete(view);
          pruned = true;
        }
      }
      return pruned;
    }

    function refreshCachedConvViews(force = false) {
      const pruned = pruneDisconnectedConvViews();
      const now = nowFn();
      const shouldScan = force || pruned || cachedConvViews.size === 0 || (now - cachedConvViewsScanAt) >= 400;
      if (shouldScan && doc) {
        cachedConvViewsScanAt = now;
        try {
          if (typeof doc.querySelectorAll === 'function') {
            const list = doc.querySelectorAll('[data-testid="conversation-view"]') || [];
            for (const view of list) {
              if (view && view.isConnected !== false) cachedConvViews.add(view);
            }
          } else if (typeof doc.querySelector === 'function') {
            const one = doc.querySelector('[data-testid="conversation-view"]');
            if (one && one.isConnected !== false) cachedConvViews.add(one);
          }
        } catch { }
      }
      return cachedConvViews;
    }

    function isChatMessageSubtreeOutsideComposerFast(target, composerRoot, editorEl) {
      if (!target) return false;
      const el = target.nodeType === 1 ? target : (target.parentElement || target.parentNode);
      if (!el || el.nodeType !== 1) return false;
      if (el === editorEl || editorEl?.contains?.(el)) return false;
      if (composerRoot && (el === composerRoot || composerRoot.contains?.(el))) return false;
      const directTid = el.getAttribute?.('data-testid');
      if (directTid && PREDICTOR_CHAT_FLOW_TESTIDS.has(directTid)) {
        if (directTid === 'conversation-view' && el.isConnected !== false) cachedConvViews.add(el);
        return true;
      }
      for (const view of cachedConvViews) {
        if (!view || view.isConnected === false) {
          cachedConvViews.delete(view);
          continue;
        }
        if (el === view || view.contains?.(el)) return true;
      }
      let cur = el.parentElement;
      for (let step = 0; step < PREDICTOR_CONV_ANCESTOR_MAX_DEPTH && cur && cur.nodeType === 1; step += 1) {
        if (cur === doc?.body || cur === doc?.documentElement) return false;
        if (composerRoot && cur === composerRoot) return false;
        const tid = cur.getAttribute?.('data-testid');
        if (tid === 'conversation-view') {
          if (cur.isConnected !== false) cachedConvViews.add(cur);
          return true;
        }
        if (tid && PREDICTOR_CHAT_FLOW_TESTIDS.has(tid)) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    function ensureEditorObserver(ed) {
      if (!ed || !enabled || disposed) {
        detachEditorObserver();
        return;
      }
      if (observedEditorEl === ed) return;
      if (observedEditorEl && observedEditorEl !== ed) {
        isComposing = false;
      }
      detachEditorObserver();
      observedEditorEl = ed;
      lastObservedDrafts.set(ed, readEditorText(ed));
      const Observer = win?.MutationObserver || globalThis.MutationObserver;
      if (!Observer) return;
      const composerRoot = voiceComposer(ed) || null;
      editorObserver = new Observer(records => {
        if (disposed || !enabled || observedEditorEl !== ed) return;
        if (ed.isConnected === false) {
          isComposing = false;
          detachEditorObserver();
          return;
        }
        if (!records || records.length === 0) return;
        refreshCachedConvViews();
        let changedDraft = false;
        let changedControl = false;
        let inspectedAdded = 0;
        for (let i = 0; i < records.length; i += 1) {
          const r = records[i];
          const tgt = r?.target;
          if (!tgt) continue;
          if (tgt === ed || ed.contains?.(tgt)) {
            if (r.type !== 'attributes') changedDraft = true;
            continue;
          }
          if (isChatMessageSubtreeOutsideComposerFast(tgt, composerRoot, ed)) continue;
          if (composerRoot && !(tgt === composerRoot || composerRoot.contains?.(tgt))) continue;

          if (!changedControl) {
            if (r.type === 'attributes') {
              if (tgt.nodeType === 1 && (tgt.tagName === 'BUTTON' || tgt.getAttribute?.('role') === 'button')) {
                changedControl = true;
              }
            } else if (r.type === 'childList') {
              const added = r.addedNodes;
              const addedLen = added ? added.length : 0;
              for (let j = 0; j < addedLen && inspectedAdded < 24; j += 1) {
                const node = added[j];
                if (!node || node.nodeType !== 1) continue;
                const nTid = node.getAttribute?.('data-testid');
                if (nTid && PREDICTOR_CHAT_FLOW_TESTIDS.has(nTid)) continue;
                inspectedAdded += 1;
                if (
                  node.tagName === 'BUTTON'
                  || node.getAttribute?.('role') === 'button'
                  || (node.childElementCount > 0 && node.querySelector?.(VOICE_BUTTON))
                ) {
                  changedControl = true;
                  break;
                }
              }
            }
          }
        }
        if (changedControl && isVoiceDictationActive(ed)) {
          pauseForVoice();
          return;
        }
        if (!changedDraft || isComposing) return;
        const draft = readEditorText(ed);
        if (draft === lastObservedDrafts.get(ed)) return;
        if (nowFn() - keyboardEdits.get(ed) <= 180) return;
        lastObservedDrafts.set(ed, draft);
        if (activeState.suggestion || inFlightController || debounceTimer !== null || pendingBeforeInputTimer !== null) {
          pauseForVoice();
        }
      });
      editorObserver.observe(ed, { childList: true, subtree: true });
      voiceGuard.observe(editorObserver, ed);
    }

    function pauseForVoice() {
      if (pendingBeforeInputTimer !== null) {
        clearTimeoutFn(pendingBeforeInputTimer);
        pendingBeforeInputTimer = null;
      }
      clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'voice_or_external_dom_write' });
    }

    function findFocusedOrVisibleChatEditor(preferredRouteId = null) {
      if (!doc) return null;
      const act = doc.activeElement;
      if (act) {
        if (isManagedChatEditor(act)) return act;
        const activeClosest = act.closest?.('div[data-lexical-editor="true"][contenteditable="true"], [contenteditable="true"][role="combobox"], .surface-composer textarea');
        if (activeClosest && isManagedChatEditor(activeClosest)) return activeClosest;
      }
      const allEditors = Array.from(doc.querySelectorAll?.('div[data-lexical-editor="true"][contenteditable="true"], .surface-composer [contenteditable="true"], .surface-composer textarea') || [])
        .filter((el) => el && el.isConnected !== false && isManagedChatEditor(el));
      if (allEditors.length === 1) return allEditors[0];
      if (allEditors.length > 1) {
        const routeInfo = parseSplitPaneRouteInfo();
        const views = listPrimaryConversationViews();
        const matchEditorInView = (view) => {
          if (!view) return null;
          const matches = allEditors.filter((ed) => view.contains?.(ed) || ed.closest?.('[data-testid="conversation-view"]') === view);
          return matches.length === 1 ? matches[0] : null;
        };

        const desiredRoute = normalizeSingleRoute(preferredRouteId, routeInfo)
          || routeInfo.focusedId
          || (!routeInfo.isSplit ? normalizeSingleRoute(getRouteId(null), routeInfo) : '');
        if (desiredRoute) {
          const desiredLower = desiredRoute.toLowerCase();
          const scopedMatches = allEditors.filter((ed) => {
            const sc = resolveEditorScope(ed);
            return sc.routeId && sc.routeId.toLowerCase() === desiredLower;
          });
          if (scopedMatches.length === 1) return scopedMatches[0];
          const slotIdx = routeInfo.slotIds.findIndex((id) => id && id.toLowerCase() === desiredLower);
          if (slotIdx >= 0) {
            if (slotIdx < views.length) {
              const viewEd = matchEditorInView(views[slotIdx]);
              if (viewEd) return viewEd;
            }
            if (views.length === 0 && allEditors.length === routeInfo.rawSlots.length && allEditors[slotIdx]) {
              return allEditors[slotIdx];
            }
          }
        }
        if (routeInfo.focusedSlotIndex >= 0) {
          if (routeInfo.focusedSlotIndex < views.length) {
            const focusedViewEd = matchEditorInView(views[routeInfo.focusedSlotIndex]);
            if (focusedViewEd) return focusedViewEd;
          }
          if (views.length === 0 && allEditors.length === routeInfo.rawSlots.length && allEditors[routeInfo.focusedSlotIndex]) {
            return allEditors[routeInfo.focusedSlotIndex];
          }
        }
        if (views.length > 1) {
          const markedView = views.find((v) => (
            v.getAttribute?.('data-focused') === 'true'
            || v.getAttribute?.('data-active') === 'true'
            || v.getAttribute?.('aria-current') === 'true'
          ));
          if (markedView) {
            const markedEd = matchEditorInView(markedView);
            if (markedEd) return markedEd;
          }
        }
        const visibleEditors = allEditors.filter((ed) => isElementVisiblyShown(ed, win));
        if (visibleEditors.length === 1) return visibleEditors[0];
      }
      return null;
    }

    async function runPredictionRequest(editorEl, mode, draftPrefix, triggerSource = 'typing', reqMeta = {}) {
      if (resolvePredictBackend() === 'local_only') {
        pushDiag({ mode, source: triggerSource, stage: 'skipped', reason: 'local_only_mode' });
        return { ok: true, skipped: true, reason: 'local_only_mode' };
      }
      const allowUnfocusedEmptyFollowup = Boolean(
        mode === 'followup' && reqMeta && reqMeta.allowUnfocusedEmptyFollowup === true
      );
      const gate = canRunAiRequest(editorEl, { allowUnfocusedEmptyFollowup });
      if (!gate.ok) {
        pushDiag({ mode, source: triggerSource, stage: 'skipped', reason: gate.reason });
        return { ok: false, skipped: true, reason: gate.reason };
      }
      if (mode === 'followup' && readEditorText(editorEl).trim()) {
        return { ok: false, skipped: true, reason: 'draft_non_empty' };
      }

      const scope = getCachedEditorScope(editorEl);
      const normReqRoute = normalizeSingleRoute(reqMeta?.routeId);
      const fallbackRoute = (!scope.routeId && !scope.isSubagent && !scope.hasExplicitBlankSlot && !scope.isSplitPane && isValidSessionRouteId(normReqRoute))
        ? normReqRoute
        : '';
      const routeId = scope.routeId || fallbackRoute || null;
      const scopeKey = (!scope.routeId && fallbackRoute)
        ? `session|${scope.projectKey}|${fallbackRoute.toLowerCase()}`
        : scope.scopeKey;
      if (isValidSessionRouteId(routeId) && reqMeta?.turnHint) {
        setLastTurnHint(routeId, reqMeta.turnHint);
      }
      const turns = getCachedRecentTurns(editorEl, scope);
      const contextSummary = buildMinimalContextSummary({ turns, maxChars: DEFAULT_MAX_CONTEXT_CHARS });
      const validBackendRoute = isValidSessionRouteId(routeId);
      const canUseBackendTimelineForFollowup = Boolean(
        mode === 'followup'
        && !contextSummary
        && validBackendRoute
        && (
          reqMeta?.hasCompletedSessionActivity === true
          || triggerSource === 'poll-final'
          || triggerSource === 'scan-done'
          || triggerSource === 'focus-empty'
        )
      );
      if (mode === 'followup' && !contextSummary && !canUseBackendTimelineForFollowup) {
        pushDiag({ mode, source: triggerSource, stage: 'skipped', reason: 'no_context_for_followup' });
        return { ok: false, skipped: true, reason: 'no_context_for_followup' };
      }

      const normPrefix = String(draftPrefix || '');
      const boundedPrefix = sliceBoundedTailWindow(normPrefix, LOCAL_PREDICT_TAIL_WINDOW_CHARS);

      ensureEditorObserver(editorEl);
      lastObservedDrafts.set(editorEl, readEditorText(editorEl));
      const effectiveTurnHint = String(
        reqMeta?.turnHint
        || (validBackendRoute ? getLastTurnHint(routeId) : '')
      ).trim();
      const ctxSigInput = contextSummary
        ? contextSummary.slice(-420)
        : `timeline:${String(routeId || '').toLowerCase()}:${effectiveTurnHint}`;
      const ctxSig = hashStringFast(ctxSigInput);
      const prefixCacheToken = normPrefix.length > LOCAL_PREDICT_TAIL_WINDOW_CHARS
        ? `len:${normPrefix.length}:${hashStringFast(boundedPrefix)}:${boundedPrefix.slice(-96)}`
        : normPrefix;
      const cacheKey = `${mode}|${scopeKey}|${ctxSig}|${prefixCacheToken}`;
      if (inFlightController && inFlightKey === cacheKey) {
        return { ok: true, skipped: true, reason: 'already_in_flight' };
      }
      if (activeState.editorEl === editorEl && activeState.suggestion && activeCacheKey === cacheKey) {
        return { ok: true, skipped: true, reason: 'already_shown' };
      }
      const cached = cache.get(cacheKey);
      if (cached !== undefined) {
        metrics.cacheHitCount += 1;
        pushDiag({
          mode,
          source: 'cache',
          stage: cached ? 'shown' : 'abstained',
          cached: true,
          latencyMs: 0,
          suggestionChars: cached.length
        });
        if (cached) {
          showSuggestion(editorEl, {
            mode,
            baseDraft: normPrefix,
            suggestion: cached,
            source: 'cache',
            model: 'cache',
            routeId
          });
        }
        return { ok: true, cached: true, suggestion: cached };
      }

      const now = nowFn();
      if (now < cooldownUntil) {
        metrics.cooldownSkipCount += 1;
        pushDiag({
          mode,
          source: triggerSource,
          stage: 'cooldown',
          reason: `cooldown_${Math.ceil((cooldownUntil - now) / 1000)}s`
        });
        return { ok: false, skipped: true, reason: 'cooldown_active' };
      }

      abortInFlight('superseded');
      const seq = ++reqSeq;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      inFlightController = controller;
      inFlightKey = cacheKey;
      const startedAt = nowFn();
      const model = getModelAlias();
      metrics.aiRequestCount += 1;

      try {
        const res = await requestPrediction({
          mode,
          source: 'typing-predictor',
          ...(routeId ? { cascadeId: routeId } : {}),
          ...(scope.projectKey ? { projectKey: scope.projectKey } : {}),
          draftPrefix: boundedPrefix,
          contextSummary,
          turns,
          model
        }, { signal: controller?.signal });

        if (inFlightController === controller) {
          inFlightController = null;
          inFlightKey = '';
        }
        const latencyMs = nowFn() - startedAt;

        if (disposed || !started || !enabled || seq !== reqSeq || controller?.signal?.aborted) {
          pushDiag({ mode, source: 'ai', stage: 'stale', reason: 'superseded_or_aborted', latencyMs });
          return { ok: false, stale: true, reason: 'superseded_or_aborted' };
        }
        if (isWindowHiddenOrMinimized(doc, win) || isComposing || isHostBusy() || isVoiceDictationActive(editorEl)) {
          clearActiveSuggestion({ abort: false, cancelTimer: false });
          pushDiag({ mode, source: 'ai', stage: 'stale', reason: 'busy_or_hidden', latencyMs });
          return { ok: false, stale: true, reason: 'busy_or_hidden' };
        }
        const isFollowupEmptyCheck = mode === 'followup' && readEditorText(editorEl).trim() === '';
        const postActiveEl = getDeepActiveElement(doc) || (doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null);
        const focusElsewhereBlocked = Boolean(
          postActiveEl
          && postActiveEl !== editorEl
          && !editorEl.contains?.(postActiveEl)
          && (
            !isFollowupEmptyCheck
            || (postActiveEl !== doc.body && (isOtherEditableInputEl(postActiveEl, editorEl) || isInsideBlockingOverlayEl(postActiveEl)))
          )
        );
        if (!editorEl.isConnected || focusElsewhereBlocked || hasVisibleBlockingModalOverlay(doc, win, nowFn())) {
          clearActiveSuggestion({ abort: false, cancelTimer: false });
          pushDiag({ mode, source: 'ai', stage: 'stale', reason: 'editor_changed', latencyMs });
          return { ok: false, stale: true, reason: 'editor_changed' };
        }
        const postScope = resolveEditorScope(editorEl);
        const postScopeKey = (!postScope.routeId && !postScope.isSubagent && !postScope.hasExplicitBlankSlot && !postScope.isSplitPane && fallbackRoute)
          ? `session|${postScope.projectKey}|${fallbackRoute.toLowerCase()}`
          : postScope.scopeKey;
        if (postScopeKey !== scopeKey || (!isFollowupEmptyCheck && !isCaretAtEnd(editorEl, doc, win))) {
          pushDiag({ mode, source: 'ai', stage: 'stale', reason: 'route_or_caret_changed', latencyMs });
          return { ok: false, stale: true, reason: 'route_or_caret_changed' };
        }
        if (routeId && res?.cascadeId && String(res.cascadeId).trim().toLowerCase() !== routeId.toLowerCase()) {
          pushDiag({ mode, source: 'ai', stage: 'stale', reason: 'response_route_mismatch', latencyMs });
          return { ok: false, stale: true, reason: 'response_route_mismatch' };
        }
        const currentDraft = readEditorText(editorEl);
        if (mode === 'followup' && currentDraft.trim()) {
          return { ok: false, stale: true, reason: 'draft_diverged' };
        }

        if (!res || !res.ok) {
          const errReason = String(res?.error || res?.reason || 'request_failed').slice(0, 160);
          metrics.aiErrorCount += 1;
          cooldownUntil = nowFn() + cooldownMs;
          lastFailureReason = errReason;
          lastFailureAt = nowFn();
          pushDiag({
            mode,
            source: 'ai',
            stage: 'failed',
            reason: errReason,
            latencyMs,
            model: res?.model || model || ''
          });
          emitDiagnosticsChange();
          return { ok: false, error: errReason };
        }

        metrics.aiSuccessCount += 1;
        if (lastFailureReason || lastFailureAt) {
          lastFailureReason = '';
          lastFailureAt = 0;
          emitDiagnosticsChange();
        }
        const rawSuggestion = res?.abstained === true ? '' : String(res.suggestion || res.rawText || '');
        const cleaned = rawSuggestion
          ? (mode === 'inline'
            ? parseInlineContinuation(rawSuggestion, boundedPrefix)
            : parsePredictedIntent(rawSuggestion, 84))
          : '';

        cache.set(cacheKey, cleaned);

        if (!cleaned) {
          pushDiag({ mode, source: 'ai', stage: 'abstained', reason: res.reason || 'empty', latencyMs, model: res.model || model || '' });
          return { ok: true, abstained: true, suggestion: '', latencyMs };
        }

        if (currentDraft !== normPrefix) {
          const consumed = consumeMatchingPrefix(currentDraft, normPrefix, cleaned);
          if (!consumed.matched || !consumed.remaining) {
            pushDiag({ mode, source: 'ai', stage: 'stale', reason: 'draft_diverged', latencyMs });
            return { ok: false, stale: true, reason: 'draft_diverged' };
          }
          metrics.prefixConsumeCount += 1;
          showSuggestion(editorEl, {
            mode,
            baseDraft: currentDraft,
            suggestion: consumed.remaining,
            source: 'ai',
            model: res.model || model || '',
            routeId
          });
          pushDiag({
            mode,
            source: 'ai',
            stage: 'shown',
            reason: 'prefix_consumed_inflight',
            latencyMs,
            suggestionChars: consumed.remaining.length,
            model: res.model || model || ''
          });
          return { ok: true, suggestion: consumed.remaining, latencyMs, model: res.model || model || '' };
        }

        activeCacheKey = cacheKey;
        showSuggestion(editorEl, {
          mode,
          baseDraft: normPrefix,
          suggestion: cleaned,
          source: 'ai',
          model: res.model || model || '',
          routeId
        });
        pushDiag({
          mode,
          source: 'ai',
          stage: 'shown',
          latencyMs,
          suggestionChars: cleaned.length,
          model: res.model || model || ''
        });
        return { ok: true, suggestion: cleaned, latencyMs, model: res.model || model || '' };
      } catch (err) {
        if (inFlightController === controller) {
          inFlightController = null;
          inFlightKey = '';
        }
        const latencyMs = nowFn() - startedAt;
        if (err?.name === 'AbortError' || controller?.signal?.aborted) {
          pushDiag({ mode, source: 'ai', stage: 'aborted', reason: 'abort_error', latencyMs });
          return { ok: false, aborted: true, reason: 'aborted' };
        }
        const errReason = String(err?.message || 'exception').slice(0, 160);
        metrics.aiErrorCount += 1;
        cooldownUntil = nowFn() + cooldownMs;
        lastFailureReason = errReason;
        lastFailureAt = nowFn();
        pushDiag({ mode, source: 'ai', stage: 'failed', reason: errReason, latencyMs });
        emitDiagnosticsChange();
        return { ok: false, error: errReason };
      }
    }

    function scheduleInlinePrediction(editorEl, triggerSource = 'typing') {
      cancelDebounce();
      if (disposed || !started || !enabled) return;
      const hostBusyNow = Boolean(isHostBusy());
      if (lastHostBusySeen && !hostBusyNow) {
        invalidateScopeAndTurnsCache();
      }
      lastHostBusySeen = hostBusyNow;
      if (
        isWindowHiddenOrMinimized(doc, win)
        || isComposing
        || hostBusyNow
        || isVoiceDictationActive(editorEl)
        || hasVisibleBlockingModalOverlay(doc, win, nowFn())
        || isInsideBlockingOverlayEl(getDeepActiveElement(doc))
      ) {
        cancelPendingBeforeInputTimer();
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'blocked_state' });
        return;
      }
      const draft = readEditorText(editorEl);

      if (isBlankTextFast(draft)) {
        if (isNativeCompletionMenuOpen(editorEl, doc, win)) {
          clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'caret_or_menu' });
          return;
        }
        clearActiveSuggestion({ abort: true, cancelTimer: false, reason: 'empty_draft' });
        if (resolvePredictBackend() === 'local_only') {
          return;
        }
        debounceTimer = setTimeoutFn(() => {
          debounceTimer = null;
          if (disposed || !started || !enabled || isWindowHiddenOrMinimized(doc, win) || hasVisibleBlockingModalOverlay(doc, win, nowFn())) {
            clearActiveSuggestion({ abort: true, cancelTimer: false, reason: 'blocked_state' });
            return;
          }
          if (!isBlankTextFast(readEditorText(editorEl))) return;
          void runPredictionRequest(editorEl, 'followup', '', triggerSource, { allowUnfocusedEmptyFollowup: true });
        }, debounceMs);
        return;
      }

      if (!isCaretAtEnd(editorEl, doc, win) || isNativeCompletionMenuOpen(editorEl, doc, win)) {
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'caret_or_menu' });
        return;
      }

      if (activeState.editorEl === editorEl && activeState.suggestion) {
        const consumed = consumeMatchingPrefix(draft, activeState.baseDraft, activeState.suggestion);
        if (consumed.matched) {
          metrics.prefixConsumeCount += 1;
          if (consumed.completed) {
            clearActiveSuggestion({ abort: false, cancelTimer: true, reason: 'fully_typed' });
          } else {
            activeState.baseDraft = draft;
            activeState.mode = 'inline';
            activeState.suggestion = consumed.remaining;
            syncToFxOverlay(editorEl, activeState.suggestion, activeState.mode, activeState.source);
            pushDiag({
              mode: activeState.mode,
              source: 'prefix-consume',
              stage: 'consumed',
              latencyMs: 0,
              suggestionChars: consumed.remaining.length
            });
          }
          return;
        }
      }

      clearActiveSuggestion({ abort: true, cancelTimer: false, reason: 'draft_changed' });

      const lastLine = extractBoundedActiveTailLine(draft, LOCAL_PREDICT_TAIL_WINDOW_CHARS);
      if (lastLine.trim().length < 2) return;

      const tLocalStart = nowFn();
      const scope = getCachedEditorScope(editorEl);
      const turns = getCachedRecentTurns(editorEl, scope);
      const localHit = predictLocalPrefixCompletion(lastLine, turns);
      if (localHit && localHit.suggestion) {
        metrics.localHitCount += 1;
        const routeId = scope.routeId;
        showSuggestion(editorEl, {
          mode: 'inline',
          baseDraft: draft,
          suggestion: localHit.suggestion,
          source: localHit.layer,
          model: 'local',
          routeId
        });
        pushDiag({
          mode: 'inline',
          source: localHit.layer,
          stage: 'shown',
          latencyMs: Math.max(0, nowFn() - tLocalStart),
          suggestionChars: localHit.suggestion.length
        });
      }

      if (resolvePredictBackend() === 'local_only') {
        return;
      }

      const snapshotDraft = draft;
      debounceTimer = setTimeoutFn(() => {
        debounceTimer = null;
        if (disposed || !started || !enabled || isWindowHiddenOrMinimized(doc, win) || hasVisibleBlockingModalOverlay(doc, win, nowFn())) {
          clearActiveSuggestion({ abort: true, cancelTimer: false, reason: 'blocked_state' });
          return;
        }
        if (readEditorText(editorEl) !== snapshotDraft) return;
        void runPredictionRequest(editorEl, 'inline', snapshotDraft, triggerSource);
      }, debounceMs);
    }

    function isActiveEmptyFollowup() {
      return Boolean(
        activeState.suggestion
        && activeState.editorEl
        && activeState.editorEl.isConnected !== false
        && activeState.mode === 'followup'
        && readEditorText(activeState.editorEl).trim() === ''
      );
    }

    function acceptActiveSuggestion(editorEl = null, acceptOpts = {}) {
      let targetEl = editorEl || activeState.editorEl;
      const text = activeState.suggestion;
      if (!text) {
        return { ok: false, reason: 'no_active_suggestion' };
      }
      if (!targetEl || targetEl.isConnected === false) {
        const liveEd = findFocusedOrVisibleChatEditor(activeState.routeId || null);
        if (liveEd) {
          targetEl = liveEd;
          activeState.editorEl = liveEd;
        }
      }
      if (!targetEl || targetEl.isConnected === false || activeState.editorEl !== targetEl) {
        return { ok: false, reason: 'no_active_suggestion' };
      }
      if (isWindowHiddenOrMinimized(doc, win)) {
        cancelPendingBeforeInputTimer();
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'visibility_hidden' });
        return { ok: false, reason: 'document_hidden' };
      }
      if (hasVisibleBlockingModalOverlay(doc, win, nowFn()) || isInsideBlockingOverlayEl(getDeepActiveElement(doc))) {
        cancelPendingBeforeInputTimer();
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'blocking_overlay' });
        return { ok: false, reason: 'blocking_overlay' };
      }
      if (isComposing || (nowFn() - lastCompositionEndAt < IME_GRACE_MS)) {
        return { ok: false, reason: 'ime_guard' };
      }
      const isEmptyDraft = readEditorText(targetEl).trim() === '';
      const isFollowupOrEmpty = activeState.mode === 'followup' || isEmptyDraft;
      if (isFollowupOrEmpty || acceptOpts.fromGlobalTab === true) {
        try {
          targetEl.focus?.({ preventScroll: true });
          placeCaretAtEnd(targetEl, doc, win);
        } catch { }
      }
      if (!isFollowupOrEmpty && !isCaretAtEnd(targetEl, doc, win)) {
        return { ok: false, reason: 'caret_not_at_end' };
      }
      if (isNativeCompletionMenuOpen(targetEl, doc, win)) {
        return { ok: false, reason: 'native_completion_open' };
      }

      const fx = getFxController();
      const beforeCaret = fx?.getCaretSnapshot?.(targetEl) || null;
      const acceptedMode = activeState.mode;

      clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'accepted' });
      const writeRes = insertTextAtomically(targetEl, text, { document: doc, window: win });
      if (!writeRes.ok) {
        return { ok: false, reason: 'write_failed' };
      }
      placeCaretAtEnd(targetEl, doc, win);
      lastObservedDrafts.set(targetEl, readEditorText(targetEl));

      metrics.acceptCount += 1;
      pushDiag({
        mode: acceptedMode,
        source: writeRes.channel,
        stage: 'accepted',
        suggestionChars: text.length
      });

      if (fx && typeof fx.triggerAcceptSweep === 'function') {
        try {
          const afterCaret = fx.getCaretSnapshot?.(targetEl) || null;
          fx.triggerAcceptSweep(targetEl, beforeCaret, afterCaret, text);
        } catch { }
      }
      return { ok: true, text, channel: writeRes.channel, mode: acceptedMode };
    }

    const onCompositionStart = (e) => {
      const ed = resolveEditorFromEvent(e);
      if (!ed) return;
      activeEditorEl = ed;
      isComposing = true;
      clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'compositionstart' });
    };

    const onCompositionEnd = (e) => {
      const ed = resolveEditorFromEvent(e);
      if (!ed) return;
      isComposing = false;
      lastCompositionEndAt = nowFn();
      activeEditorEl = ed;
      lastObservedDrafts.set(ed, readEditorText(ed));
      scheduleInlinePrediction(ed, 'compositionend');
    };

    const onInput = (e) => {
      if (disposed || !started || !enabled) return;
      if (!activeState.suggestion && isHostBusy()) {
        lastHostBusySeen = true;
        if (voiceGuard.hasSession()) voiceGuard.resume(e?.target);
        if (observedEditorEl) keyboardEdits.delete(observedEditorEl);
        if (inFlightController || debounceTimer !== null || pendingBeforeInputTimer !== null) {
          cancelPendingBeforeInputTimer();
          clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'host_busy' });
        }
        return;
      }
      const ed = resolveEditorFromEvent(e);
      if (!ed) return;
      activeEditorEl = ed;
      if (pendingBeforeInputTimer !== null) {
        clearTimeoutFn(pendingBeforeInputTimer);
        pendingBeforeInputTimer = null;
      }
      if (isComposing) return;
      keyboardEdits.delete(ed);
      lastObservedDrafts.set(ed, readEditorText(ed));
      scheduleInlinePrediction(ed, 'input');
    };

    const onBeforeInput = (e) => {
      if (disposed || !started || !enabled) return;
      if (!activeState.suggestion && isHostBusy()) {
        lastHostBusySeen = true;
        if (voiceGuard.hasSession()) voiceGuard.resume(e?.target);
        if (observedEditorEl) keyboardEdits.set(observedEditorEl, nowFn());
        if (inFlightController || debounceTimer !== null || pendingBeforeInputTimer !== null) {
          cancelPendingBeforeInputTimer();
          clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'host_busy' });
        }
        return;
      }
      if (isWindowHiddenOrMinimized(doc, win) || hasVisibleBlockingModalOverlay(doc, win, nowFn())) {
        cancelPendingBeforeInputTimer();
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'blocked_state' });
        return;
      }
      const ed = resolveEditorFromEvent(e);
      if (!ed || isComposing) return;
      activeEditorEl = ed;
      voiceGuard.resume(ed);
      keyboardEdits.set(ed, nowFn());
      if (pendingBeforeInputTimer !== null) {
        clearTimeoutFn(pendingBeforeInputTimer);
      }
      pendingBeforeInputTimer = setTimeoutFn(() => {
        pendingBeforeInputTimer = null;
        if (disposed || !started || !enabled || isComposing) return;
        if (!activeState.suggestion && isHostBusy()) {
          lastHostBusySeen = true;
          clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'host_busy' });
          return;
        }
        if (isWindowHiddenOrMinimized(doc, win) || hasVisibleBlockingModalOverlay(doc, win, nowFn())) {
          clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'blocked_state' });
          return;
        }
        const curDraft = readEditorText(ed);
        keyboardEdits.delete(ed);
        const prevDraft = lastObservedDrafts.get(ed);
        if (curDraft !== prevDraft) {
          lastObservedDrafts.set(ed, curDraft);
          scheduleInlinePrediction(ed, 'beforeinput');
        }
      }, 120);
    };

    const onFocusIn = (e) => {
      if (isWindowHiddenOrMinimized(doc, win) || hasVisibleBlockingModalOverlay(doc, win, nowFn())) {
        cancelPendingBeforeInputTimer();
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'focus_other_input_or_overlay' });
        return;
      }
      const ed = resolveEditorFromEvent(e);
      if (!ed) {
        if (isComposing) isComposing = false;
        if (activeState.suggestion || inFlightController || debounceTimer !== null) {
          const tNode = getDeepEventTarget(e);
          if (isOtherEditableInputEl(tNode, activeState.editorEl) || isInsideBlockingOverlayEl(tNode)) {
            cancelPendingBeforeInputTimer();
            clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'focus_other_input_or_overlay' });
          }
        }
        return;
      }
      if (isComposing && (!activeEditorEl || activeEditorEl !== ed || activeEditorEl.isConnected === false)) {
        isComposing = false;
      }
      activeEditorEl = ed;
      if (!enabled || disposed || !started) return;
      if (readEditorText(ed).trim() === '' && !activeState.suggestion) {
        scheduleInlinePrediction(ed, 'focus-empty');
      }
    };

    const onFocusOut = (e) => {
      const next = e?.relatedTarget;
      const curEd = activeState.editorEl || activeEditorEl;
      if (isComposing && (!next || !curEd || (next !== curEd && !curEd.contains?.(next)))) {
        isComposing = false;
      }
      if (!activeState.editorEl && !inFlightController && debounceTimer === null) return;
      if (next && curEd && (next === curEd || curEd.contains?.(next))) return;
      if (activeState.suggestion) {
        if (!next || next === doc?.body || next === doc?.documentElement) return;
        if (!isOtherEditableInputEl(next, activeState.editorEl) && !isInsideBlockingOverlayEl(next)) {
          return;
        }
      }
      clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'focusout' });
    };

    const onSelectionChange = () => {
      if (!activeState.editorEl || !activeState.suggestion) return;
      if (isComposing) return;
      if (isActiveEmptyFollowup()) return;
      const activeEl = doc?.activeElement;
      if (activeEl && activeEl !== activeState.editorEl && !activeState.editorEl.contains?.(activeEl)) {
        if (!isOtherEditableInputEl(activeEl, activeState.editorEl) && !isInsideBlockingOverlayEl(activeEl)) {
          return;
        }
      }
      if (!isCaretAtEnd(activeState.editorEl, doc, win)) {
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'caret_moved_away' });
      }
    };

    const onVisibilityChange = () => {
      if (isWindowHiddenOrMinimized(doc, win)) {
        cancelPendingBeforeInputTimer();
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'visibility_hidden' });
      }
    };

    const onKeyDown = (e) => {
      if (disposed || !started || !enabled) return;
      if (!activeState.suggestion && isHostBusy()) {
        lastHostBusySeen = true;
        if (voiceGuard.hasSession()) voiceGuard.resume(e?.target);
        if (observedEditorEl && !e?.ctrlKey && !e?.altKey && !e?.metaKey && (e?.key?.length === 1 || e?.key === 'Backspace' || e?.key === 'Delete')) {
          keyboardEdits.set(observedEditorEl, nowFn());
        }
        if (inFlightController || debounceTimer !== null || pendingBeforeInputTimer !== null) {
          cancelPendingBeforeInputTimer();
          clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'host_busy' });
        }
        return;
      }
      if (isWindowHiddenOrMinimized(doc, win)) {
        if (activeState.suggestion || inFlightController || debounceTimer !== null || pendingBeforeInputTimer !== null) {
          cancelPendingBeforeInputTimer();
          clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'visibility_hidden' });
        }
        return;
      }
      const evTarget = getDeepEventTarget(e);
      const rawActiveEl = doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null;
      const deepActiveEl = getDeepActiveElement(doc);
      if (
        hasVisibleBlockingModalOverlay(doc, win, nowFn())
        || isInsideBlockingOverlayEl(evTarget)
        || isInsideBlockingOverlayEl(rawActiveEl)
        || isInsideBlockingOverlayEl(deepActiveEl)
      ) {
        if (activeState.suggestion || inFlightController || debounceTimer !== null || pendingBeforeInputTimer !== null) {
          cancelPendingBeforeInputTimer();
          clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'blocking_overlay' });
        }
        return;
      }
      const ed = resolveEditorFromEvent(e);
      if (ed) {
        voiceGuard.resume(ed);
        if (!e.ctrlKey && !e.altKey && !e.metaKey && (e.key?.length === 1 || e.key === 'Backspace' || e.key === 'Delete')) {
          keyboardEdits.set(ed, nowFn());
        }
      }
      if (activeEditorEl && activeEditorEl.isConnected === false) {
        isComposing = false;
        activeEditorEl = null;
      }
      if (ed && activeEditorEl && activeEditorEl !== ed) {
        isComposing = false;
      }
      const inIme = Boolean(
        e.isComposing
        || e.keyCode === 229
        || e.which === 229
        || e.key === 'Process'
        || isComposing
        || (nowFn() - lastCompositionEndAt < IME_GRACE_MS)
      );
      if (inIme) return;

      const resolveLiveTargetEditor = () => {
        let targetEl = activeState.editorEl;
        if (!targetEl || targetEl.isConnected === false) {
          const liveEd = findFocusedOrVisibleChatEditor(activeState.routeId || null);
          if (liveEd) {
            targetEl = liveEd;
            activeState.editorEl = liveEd;
          }
        }
        return (targetEl && targetEl.isConnected !== false) ? targetEl : null;
      };

      if (!ed) {
        if (!activeState.suggestion) return;
        const targetEl = resolveLiveTargetEditor();
        if (!targetEl) return;
        const modeNow = (activeState.mode === 'followup' || readEditorText(targetEl).trim() === '') ? 'followup' : 'inline';
        if (e.key === 'Escape') {
          if (!canSafelyInterceptGlobalKey(e, targetEl, doc, win, { mode: modeNow, now: nowFn() })) return;
          e.preventDefault?.();
          e.stopPropagation?.();
          clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'escape' });
          return;
        }
        if (
          e.key === 'Tab'
          && !e.repeat
          && !e.shiftKey
          && !e.ctrlKey
          && !e.altKey
          && !e.metaKey
          && canSafelyInterceptGlobalKey(e, targetEl, doc, win, { mode: modeNow, now: nowFn() })
        ) {
          e.preventDefault?.();
          e.stopPropagation?.();
          e.stopImmediatePropagation?.();
          try {
            targetEl.focus?.({ preventScroll: true });
            placeCaretAtEnd(targetEl, doc, win);
          } catch { }
          acceptActiveSuggestion(targetEl, { fromGlobalTab: true });
        }
        return;
      }

      if (e.key === 'Escape' && activeState.editorEl === ed && activeState.suggestion) {
        if (isNativeCompletionMenuOpen(ed, doc, win)) {
          clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'native_completion_open' });
          return;
        }
        e.preventDefault?.();
        e.stopPropagation?.();
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'escape' });
        return;
      }

      if (e.key === 'Enter') {
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: e.shiftKey ? 'newline_enter' : 'send_enter' });
        return;
      }

      const isEmptyTarget = activeState.mode === 'followup' || readEditorText(ed).trim() === '';
      if (
        e.key === 'Tab'
        && !e.repeat
        && !e.shiftKey
        && !e.ctrlKey
        && !e.altKey
        && !e.metaKey
        && activeState.suggestion
        && (activeState.editorEl === ed || activeState.editorEl?.isConnected === false)
        && (isEmptyTarget || isCaretAtEnd(ed, doc, win))
        && !isNativeCompletionMenuOpen(ed, doc, win)
        && !hasVisibleBlockingModalOverlay(doc, win, nowFn())
        && !isInteractiveControlOutsideEditor(deepActiveEl, ed, doc)
      ) {
        if (activeState.editorEl !== ed) activeState.editorEl = ed;
        e.preventDefault?.();
        e.stopPropagation?.();
        e.stopImmediatePropagation?.();
        acceptActiveSuggestion(ed, { fromGlobalTab: isEmptyTarget });
      }
    };

    const onVoicePress = (e) => {
      if (!enabled || disposed) return;
      const composer = voiceGuard.press(e.target);
      if (composer && composer === voiceComposer(activeState.editorEl || observedEditorEl)) pauseForVoice();
    };
    const onClick = (e) => {
      if (e?.target?.closest?.('button[data-testid="send-button"]')) {
        voiceGuard.resume(e.target);
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'send_click' });
      } else {
        onVoicePress(e);
      }
    };

    let boundKeyTarget = null;
    let boundWinVisibilityTarget = null;
    function bindListeners() {
      if (!doc || typeof doc.addEventListener !== 'function') return;
      doc.addEventListener('compositionstart', onCompositionStart, true);
      doc.addEventListener('compositionend', onCompositionEnd, true);
      doc.addEventListener('beforeinput', onBeforeInput, true);
      doc.addEventListener('input', onInput, true);
      doc.addEventListener('focusin', onFocusIn, true);
      doc.addEventListener('focusout', onFocusOut, true);
      boundKeyTarget = (win && typeof win.addEventListener === 'function') ? win : doc;
      boundKeyTarget.addEventListener('keydown', onKeyDown, true);
      doc.addEventListener('click', onClick, true);
      doc.addEventListener('pointerdown', onVoicePress, true);
      doc.addEventListener('selectionchange', onSelectionChange);
      doc.addEventListener('visibilitychange', onVisibilityChange);
      if (win && typeof win.addEventListener === 'function') {
        boundWinVisibilityTarget = win;
        win.addEventListener('pagehide', onVisibilityChange);
        win.addEventListener('resize', onVisibilityChange);
        win.addEventListener('blur', onVisibilityChange);
      }
    }

    function unbindListeners() {
      if (!doc || typeof doc.removeEventListener !== 'function') return;
      try { doc.removeEventListener('compositionstart', onCompositionStart, true); } catch { }
      try { doc.removeEventListener('compositionend', onCompositionEnd, true); } catch { }
      try { doc.removeEventListener('beforeinput', onBeforeInput, true); } catch { }
      try { doc.removeEventListener('input', onInput, true); } catch { }
      try { doc.removeEventListener('focusin', onFocusIn, true); } catch { }
      try { doc.removeEventListener('focusout', onFocusOut, true); } catch { }
      try { (boundKeyTarget || doc).removeEventListener('keydown', onKeyDown, true); } catch { }
      boundKeyTarget = null;
      try { doc.removeEventListener('click', onClick, true); } catch { }
      try { doc.removeEventListener('pointerdown', onVoicePress, true); } catch { }
      try { doc.removeEventListener('selectionchange', onSelectionChange); } catch { }
      try { doc.removeEventListener('visibilitychange', onVisibilityChange); } catch { }
      if (boundWinVisibilityTarget && typeof boundWinVisibilityTarget.removeEventListener === 'function') {
        try { boundWinVisibilityTarget.removeEventListener('pagehide', onVisibilityChange); } catch { }
        try { boundWinVisibilityTarget.removeEventListener('resize', onVisibilityChange); } catch { }
        try { boundWinVisibilityTarget.removeEventListener('blur', onVisibilityChange); } catch { }
      }
      boundWinVisibilityTarget = null;
    }

    function start() {
      if (started && !disposed) return;
      disposed = false;
      started = true;
      bindListeners();
    }

    function mount() {
      start();
    }

    function dispose() {
      if (disposed && !started) return;
      if (pendingBeforeInputTimer !== null) {
        clearTimeoutFn(pendingBeforeInputTimer);
        pendingBeforeInputTimer = null;
      }
      detachEditorObserver();
      clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'disposed' });
      unbindListeners();
      started = false;
      disposed = true;
      isComposing = false;
      activeEditorEl = null;
      cachedConvViews.clear();
      cachedConvViewsScanAt = 0;
      lastTurnHintByRoute.clear();
      invalidateScopeAndTurnsCache();
    }

    function setEnabled(nextEnabled) {
      const val = Boolean(nextEnabled);
      if (val === enabled) return enabled;
      enabled = val;
      if (!enabled) {
        isComposing = false;
        detachEditorObserver();
        invalidateScopeAndTurnsCache();
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'toggled_off' });
        if (lastFailureReason || lastFailureAt) {
          lastFailureReason = '';
          lastFailureAt = 0;
          emitDiagnosticsChange();
        }
      }
      return enabled;
    }

    function resetPredictionCache() {
      cache.clear();
      invalidateScopeAndTurnsCache();
      cooldownUntil = 0;
      lastFailureReason = '';
      lastFailureAt = 0;
      clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'generation_settings_changed' });
    }

    function setPredictBackend(nextBackend) {
      const norm = typeof nextBackend === 'string' && nextBackend.trim() ? nextBackend.trim() : null;
      const prev = resolvePredictBackend();
      predictBackendOverride = norm;
      const cur = resolvePredictBackend();
      if (cur !== prev) {
        cache.clear();
        invalidateScopeAndTurnsCache();
        cooldownUntil = 0;
        if (lastFailureReason || lastFailureAt) {
          lastFailureReason = '';
          lastFailureAt = 0;
          emitDiagnosticsChange();
        }
        if (cur === 'local_only') {
          cancelDebounce();
          abortInFlight('local_only_mode');
          if (activeState.mode === 'followup' || activeState.source === 'ai' || activeState.source === 'cache') {
            clearActiveSuggestion({ abort: false, cancelTimer: false, reason: 'local_only_mode' });
          }
        }
      }
      return cur;
    }

    function notifyTurnCompleted(opts = {}) {
      invalidateScopeAndTurnsCache();
      lastHostBusySeen = false;
      if (disposed || !started || !enabled) return Promise.resolve({ skipped: true, reason: 'disabled' });
      if (resolvePredictBackend() === 'local_only') return Promise.resolve({ ok: true, skipped: true, reason: 'local_only_mode' });
      if (isWindowHiddenOrMinimized(doc, win)) {
        cancelPendingBeforeInputTimer();
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'visibility_hidden' });
        return Promise.resolve({ skipped: true, reason: 'busy_or_hidden' });
      }
      if (hasVisibleBlockingModalOverlay(doc, win, nowFn()) || isInsideBlockingOverlayEl(getDeepActiveElement(doc))) {
        cancelPendingBeforeInputTimer();
        clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'blocking_overlay' });
        return Promise.resolve({ skipped: true, reason: 'blocking_overlay' });
      }
      if (activeEditorEl && activeEditorEl.isConnected === false) {
        isComposing = false;
        activeEditorEl = null;
      }
      const preferredRoute = normalizeSingleRoute(opts.routeId || null) || null;
      const ed = opts.editorEl || findFocusedOrVisibleChatEditor(preferredRoute);
      if (ed && activeEditorEl && activeEditorEl !== ed) {
        isComposing = false;
      }
      if (isComposing || isHostBusy()) return Promise.resolve({ skipped: true, reason: 'busy_or_hidden' });
      if (!ed) return Promise.resolve({ skipped: true, reason: 'no_editor' });
      if (readEditorText(ed).trim() !== '') return Promise.resolve({ skipped: true, reason: 'draft_non_empty' });
      const allowUnfocused = opts.requireFocus === false || opts.forceShowWhenUnfocused === true;
      if (opts.requireFocus !== false && doc?.activeElement && doc.activeElement !== ed && !ed.contains?.(doc.activeElement)) {
        if (opts.forceShowWhenUnfocused !== true) {
          return Promise.resolve({ skipped: true, reason: 'editor_not_focused' });
        }
      }
      ensureEditorObserver(ed);
      const isFocusedNow = !doc?.activeElement || doc.activeElement === ed || Boolean(ed.contains?.(doc.activeElement));
      return runPredictionRequest(ed, 'followup', '', opts.source || 'turn-completed', {
        allowUnfocusedEmptyFollowup: allowUnfocused || isFocusedNow || opts.source === 'focus-empty',
        routeId: preferredRoute,
        hasCompletedSessionActivity: Boolean(opts.hasCompletedSessionActivity),
        turnHint: opts.turnHint != null ? String(opts.turnHint) : ''
      });
    }

    function notifyHostStreamingStart() {
      invalidateScopeAndTurnsCache();
      lastHostBusySeen = true;
      clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'host_streaming' });
    }

    function notifyRouteChanged() {
      isComposing = false;
      activeEditorEl = null;
      invalidateScopeAndTurnsCache();
      clearActiveSuggestion({ abort: true, cancelTimer: true, reason: 'route_changed' });
      if (observedEditorEl && observedEditorEl.isConnected === false) {
        detachEditorObserver();
      }
    }

    return {
      start,
      mount,
      dispose,
      setEnabled,
      resetPredictionCache,
      setPredictBackend,
      getPredictBackend: resolvePredictBackend,
      isEnabled: () => enabled && started && !disposed,
      notifyTurnCompleted,
      notifyHostStreamingStart,
      notifyRouteChanged,
      triggerInlineForEditor(editorEl, source = 'manual') {
        const ed = editorEl || findFocusedOrVisibleChatEditor();
        if (!ed) return;
        activeEditorEl = ed;
        scheduleInlinePrediction(ed, source);
      },
      requestImmediateForTest(editorEl, mode = 'inline', source = 'test') {
        const ed = editorEl || findFocusedOrVisibleChatEditor();
        if (!ed) return Promise.resolve({ ok: false, reason: 'no_editor' });
        const draft = readEditorText(ed);
        return runPredictionRequest(ed, mode, draft, source);
      },
      acceptActiveSuggestion,
      dismiss: (reason = 'manual') => clearActiveSuggestion({ abort: true, cancelTimer: true, reason }),
      getActiveSuggestion: (editorEl = null) => {
        if (!activeState.suggestion) return '';
        if (editorEl && activeState.editorEl !== editorEl) return '';
        return activeState.suggestion;
      },
      getState: () => ({
        enabled,
        started,
        disposed,
        isComposing,
        inCooldown: nowFn() < cooldownUntil,
        cooldownRemainingMs: Math.max(0, cooldownUntil - nowFn()),
        cacheSize: cache.size(),
        active: {
          hasSuggestion: Boolean(activeState.suggestion),
          mode: activeState.mode,
          baseDraft: activeState.baseDraft,
          suggestion: activeState.suggestion,
          source: activeState.source,
          model: activeState.model,
          routeId: activeState.routeId
        }
      }),
      getDiagnostics: () => buildDiagnosticsSnapshot(),
      resetCooldownForTest() {
        cooldownUntil = 0;
        if (lastFailureReason || lastFailureAt) {
          lastFailureReason = '';
          lastFailureAt = 0;
          emitDiagnosticsChange();
        }
      },
      clearCache() {
        cache.clear();
        clearLocalPrefixCache();
        lastTurnHintByRoute.clear();
        invalidateScopeAndTurnsCache();
      }
    };
  }

  const exportedApi = Object.freeze({
    DEFAULT_DEBOUNCE_MS,
    DEFAULT_COOLDOWN_MS,
    DEFAULT_CACHE_LIMIT,
    LOCAL_PREDICT_TAIL_WINDOW_CHARS,
    LOCAL_PREFIX_CACHE_LIMIT,
    MODAL_OVERLAY_CACHE_TTL_MS,
    SCOPE_TURNS_CACHE_TTL_MS,
    ASSISTANT_PERSONA_LEAK_RE,
    BUILTIN_DEV_PHRASES_ZH,
    BUILTIN_DEV_PHRASES_EN,
    sliceBoundedTailWindow,
    extractBoundedActiveTailLine,
    stripCodeAndToolNoise,
    buildMinimalContextSummary,
    parsePredictedIntent,
    stripPrefixOverlap,
    parseInlineContinuation,
    extractSessionTokensFromTurns,
    predictLocalPrefixCompletion,
    getLocalPrefixCacheStats,
    clearLocalPrefixCache,
    consumeMatchingPrefix,
    createLruCache,
    readEditorText,
    isWindowHiddenOrMinimized,
    hasVisibleBlockingModalOverlay,
    isInsideBlockingOverlayEl,
    createVoiceGuard,
    insertTextAtomically,
    createTypingPredictorController
  });

  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGTypingPredictor = exportedApi;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
