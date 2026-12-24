(function (root) {
  'use strict';
  const number = value => value !== undefined && value !== null && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
  function parseDurationSec(value) {
    if (value === undefined || value === null) return null;
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
    const match = String(value).trim().match(/^([\d.]+)\s*s?$/i);
    if (!match) return null;
    const num = parseFloat(match[1]);
    return Number.isFinite(num) && num >= 0 ? num : null;
  }

  const MODEL_USAGE_ID_FALLBACK_LABELS = {
    'gemini-flash-worker-agy': 'Gemini 4 Hydrogen (Orchestrator)',
    'model_placeholder_m669': 'Gemini 4 Hydrogen (Orchestrator)',
    'placeholder-m669': 'Gemini 4 Hydrogen (Orchestrator)',
    'm669': 'Gemini 4 Hydrogen (Orchestrator)',
    'model_placeholder_m667': 'Orchestrator (Carbon)',
    'placeholder-m667': 'Orchestrator (Carbon)',
    'm667': 'Orchestrator (Carbon)',
    'model_placeholder_m681': 'Orchestrator (Argon)',
    'placeholder-m681': 'Orchestrator (Argon)',
    'm681': 'Orchestrator (Argon)',
    'model_placeholder_m668': 'Orchestrator (Argon)',
    'placeholder-m668': 'Orchestrator (Argon)',
    'm668': 'Orchestrator (Argon)',
    'model_placeholder_m670': 'Gemini 4 Carbon',
    'placeholder-m670': 'Gemini 4 Carbon',
    'm670': 'Gemini 4 Carbon',
    'gemini-4-hydrogen-sonar': 'Gemini 4 Hydrogen',
    'model_placeholder_m578': 'Gemini 4 Hydrogen',
    'm578': 'Gemini 4 Hydrogen',
    'gemini-4-hydrogen-tiered-high': 'Gemini 4 Hydrogen (High)',
    'model_placeholder_m530': 'Gemini 4 Hydrogen (High)',
    'm530': 'Gemini 4 Hydrogen (High)',
    'gemini-4-hydrogen-tiered-xhigh': 'Gemini 4 Hydrogen (XHigh)',
    'model_placeholder_m531': 'Gemini 4 Hydrogen (XHigh)',
    'm531': 'Gemini 4 Hydrogen (XHigh)',
    'model_placeholder_m525': 'Gemini 4 Hydrogen (High)',
    'm525': 'Gemini 4 Hydrogen (High)',
    'model_placeholder_m526': 'Gemini 4 Hydrogen (Medium)',
    'm526': 'Gemini 4 Hydrogen (Medium)',
    'model_placeholder_m527': 'Gemini 4 Hydrogen (Low)',
    'm527': 'Gemini 4 Hydrogen (Low)',
    'model_placeholder_m528': 'Gemini 4 Hydrogen (XHigh)',
    'm528': 'Gemini 4 Hydrogen (XHigh)',
    'model_placeholder_m532': 'Gemini 4 Neon (High)',
    'placeholder-m532': 'Gemini 4 Neon (High)',
    'm532': 'Gemini 4 Neon (High)',
    'model_placeholder_m533': 'Gemini 4 Neon (Medium)',
    'placeholder-m533': 'Gemini 4 Neon (Medium)',
    'm533': 'Gemini 4 Neon (Medium)',
    'model_placeholder_m534': 'Gemini 4 Neon (Low)',
    'placeholder-m534': 'Gemini 4 Neon (Low)',
    'm534': 'Gemini 4 Neon (Low)',
    'model_placeholder_m535': 'Gemini 4 Neon (XHigh)',
    'placeholder-m535': 'Gemini 4 Neon (XHigh)',
    'm535': 'Gemini 4 Neon (XHigh)',
    'model_placeholder_m537': 'Orchestrator (Neon)',
    'placeholder-m537': 'Orchestrator (Neon)',
    'm537': 'Orchestrator (Neon)',
    'model_placeholder_m556': 'Gemini Helium (High)',
    'placeholder-m556': 'Gemini Helium (High)',
    'm556': 'Gemini Helium (High)',
    'model_placeholder_m557': 'Gemini Helium (Medium)',
    'placeholder-m557': 'Gemini Helium (Medium)',
    'm557': 'Gemini Helium (Medium)',
    'model_placeholder_m558': 'Gemini Helium (Low)',
    'placeholder-m558': 'Gemini Helium (Low)',
    'm558': 'Gemini Helium (Low)',
    'model_placeholder_m559': 'Gemini Helium (XHigh)',
    'placeholder-m559': 'Gemini Helium (XHigh)',
    'm559': 'Gemini Helium (XHigh)',
    'model_placeholder_m417': 'Gemini 4 Argon (High)',
    'm417': 'Gemini 4 Argon (High)',
    'model_placeholder_m418': 'Gemini 4 Argon (Medium)',
    'm418': 'Gemini 4 Argon (Medium)',
    'model_placeholder_m419': 'Gemini 4 Argon (Low)',
    'm419': 'Gemini 4 Argon (Low)',
    'model_placeholder_m427': 'Gemini 4 Carbon (High)',
    'm427': 'Gemini 4 Carbon (High)',
    'model_placeholder_m437': 'Gemini 4 Carbon (Medium)',
    'm437': 'Gemini 4 Carbon (Medium)',
    'model_placeholder_m438': 'Gemini 4 Carbon (Low)',
    'm438': 'Gemini 4 Carbon (Low)',
    'gemini-3.8-flash-tiered': 'Gemini 3.8 Flash',
    'model_placeholder_m322': 'Gemini 3.8 Flash',
    'm322': 'Gemini 3.8 Flash',
    'model_placeholder_m318': 'Gemini 3.8 Flash (High)',
    'm318': 'Gemini 3.8 Flash (High)',
    'model_placeholder_m319': 'Gemini 3.8 Flash (Medium)',
    'm319': 'Gemini 3.8 Flash (Medium)',
    'model_placeholder_m320': 'Gemini 3.8 Flash (Low)',
    'm320': 'Gemini 3.8 Flash (Low)',
    'model_placeholder_m400': 'Claude Opus 5.5 (Low)',
    'm400': 'Claude Opus 5.5 (Low)',
    'model_placeholder_m401': 'Claude Opus 5.5 (Medium)',
    'm401': 'Claude Opus 5.5 (Medium)',
    'model_placeholder_m402': 'Claude Opus 5.5 (High)',
    'm402': 'Claude Opus 5.5 (High)',
    'model_placeholder_m403': 'Claude Sonnet 5.5 (Low)',
    'm403': 'Claude Sonnet 5.5 (Low)',
    'model_placeholder_m404': 'Claude Sonnet 5.5 (Medium)',
    'm404': 'Claude Sonnet 5.5 (Medium)',
    'model_placeholder_m405': 'Claude Sonnet 5.5 (High)',
    'm405': 'Claude Sonnet 5.5 (High)',
    'model_placeholder_m198': 'Gemini 3.5 Flash-Lite',
    'm198': 'Gemini 3.5 Flash-Lite',
    'gemini-3.1-flash-lite': 'Gemini 3.1 Flash-Lite',
    'model_placeholder_m50': 'Gemini 3.1 Flash-Lite',
    'm50': 'Gemini 3.1 Flash-Lite',
    'gemini-3-flash': 'Gemini 3 Flash',
    'model_placeholder_m18': 'Gemini 3 Flash',
    'm18': 'Gemini 3 Flash'
  };

  function buildLookupKeysForModel(val) {
    const clean = String(val || '').trim().toLowerCase();
    if (!clean) return [];
    const stripped = clean.replace(/^model_/, '');
    const keys = [clean, stripped];
    const mPh = stripped.match(/placeholder[_-]?(m\d+)$/);
    if (mPh) keys.push(`model_placeholder_${mPh[1]}`, `placeholder-${mPh[1]}`, mPh[1]);
    return Array.from(new Set(keys));
  }

  function getModelPoolKey(raw, extraHint = '') {
    if (!raw && !extraHint) return 'unknown';
    const rawParts = (raw && typeof raw === 'object')
      ? [
        raw.modelExactId, raw.model_exact_id,
        raw.modelId, raw.model_id,
        raw.model, raw.label,
        raw.modelDisplayName, raw.model_display_name,
        raw.displayName, raw.display_name,
        raw.modelLabel, raw.model_label,
        raw.responseModel, raw.response_model,
        raw.modelOrAlias?.model, raw.model_or_alias?.model,
        raw.poolKey, raw.pool_key,
        extraHint
      ]
      : [raw, extraHint];
    const tokens = rawParts.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim());
    if (!tokens.length) return 'unknown';
    const expanded = [...tokens];
    for (const tok of tokens) {
      for (const lk of buildLookupKeysForModel(tok)) {
        const mapped = MODEL_USAGE_ID_FALLBACK_LABELS[lk];
        if (mapped) {
          expanded.push(mapped);
          break;
        }
      }
    }
    const s = expanded.join(' ').toLowerCase().trim();
    if (!s) return 'unknown';
    if (s.includes('deepseek')) return 'deepseek';
    if (/\b(?:qwen|qwq)\b/.test(s)) return 'qwen';
    if (/\bgrok\b/.test(s)) return 'grok';
    if (/\b(?:kimi|moonshot)\b/.test(s)) return 'kimi';
    if (/\bminimax\b/.test(s)) return 'minimax';
    if (/\b(?:glm|chatglm|zhipu)\b/.test(s)) return 'zhipu';
    if (/\b(?:mistral|mixtral|codestral|devstral)\b/.test(s)) return 'mistral';
    if (s.includes('carbon') || s.includes('gemini-4-carbon') || s.includes('m670')) {
      return 'gemini-4-carbon';
    }
    // 优先匹配 Argon / Orchestrator (Argon)，允许裸 gemini-pro-orchestrator 与已知变体但不吞并未知后缀
    if (s.includes('argon') || s.includes('gemini-4-argon') || s.includes('m668') || /\bgemini-pro-orchestrator(?:-(?:argon|g1(?:-pro)?))?(?![a-z0-9-])/.test(s)) {
      return 'gemini-4-argon';
    }
    if (s.includes('neon') || s.includes('gemini-4-neon')) {
      return 'gemini-4-neon';
    }
    if (s.includes('helium') || s.includes('gemini-helium')) {
      return 'gemini-helium';
    }
    if (s.includes('hydrogen') || s.includes('gemini-4-hydrogen')) {
      return 'gemini-4-hydrogen';
    }
    if (s.includes('flash') || s.includes('gemini-3.8-flash') || s.includes('gemini-3-flash') || s.includes('gemini-2.5-flash')) {
      return 'gemini-3.8-flash';
    }
    if (s.includes('pro') && (s.includes('gemini-3') || s.includes('gemini-4') || s.includes('high') || s.includes('low'))) {
      return 'gemini-4-hydrogen';
    }
    if (s.includes('opus') || s.includes('claude-opus')) return 'claude-opus-5-5';
    if (s.includes('sonnet') || s.includes('claude-sonnet')) return 'claude-sonnet-5-5';
    if (s.includes('claude')) return 'claude-sonnet-5-5';
    if (s.includes('gpt-oss') || s.includes('gpt')) return 'gpt-oss-120b';
    return s.replace(/[^a-z0-9_-]/g, '') || 'unknown';
  }

  function getSharedQuotaGroupKey(raw, extraHint = '') {
    const pk = getModelPoolKey(raw, extraHint);
    if (pk === 'gemini-4-neon' || pk === 'gemini-helium' || pk === 'gemini-4-hydrogen' || pk === 'gemini-3.8-flash') return 'shared_gemini_main';
    if (pk === 'claude-opus-5-5' || pk === 'claude-sonnet-5-5' || pk === 'gpt-oss-120b') return 'shared_3p_pool';
    if (pk === 'gemini-4-argon') return 'shared_gemini_argon';
    if (pk === 'gemini-4-carbon') return 'shared_gemini_carbon';
    return pk && pk !== 'unknown' ? `shared_${pk}` : 'unknown';
  }

  function formatLocalDateStr(dt, tzOffsetMinutes = null) {
    const d = dt instanceof Date ? dt : new Date(dt);
    if (Number.isNaN(d.getTime())) return '';
    if (
      tzOffsetMinutes !== null
      && tzOffsetMinutes !== undefined
      && typeof tzOffsetMinutes !== 'boolean'
      && !(typeof tzOffsetMinutes === 'string' && !tzOffsetMinutes.trim())
      && Number.isFinite(Number(tzOffsetMinutes))
    ) {
      // tzOffsetMinutes 为相对 UTC 的分钟偏移（如北京 +480、纽约冬令时 -300、UTC+14 +840）
      const shifted = new Date(d.getTime() + Number(tzOffsetMinutes) * 60000);
      return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
    }
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatResetTimeZh(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return String(isoStr);
      const m = d.getMonth() + 1;
      const day = d.getDate();
      const h = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${m}月${day}日 ${h}:${min}`;
    } catch {
      return String(isoStr);
    }
  }

  function parseQuotaFraction(rawQuota, options = {}) {
    if (!rawQuota || typeof rawQuota !== 'object') {
      return { fraction: null, hasValue: false, isExhausted: false, source: 'missing' };
    }
    const candidates = [
      rawQuota.remainingFraction,
      rawQuota.remaining_fraction,
      rawQuota.fraction
    ];
    for (const c of candidates) {
      const numC = typeof c === 'number'
        ? c
        : (typeof c === 'string' && /^-?\d+(\.\d+)?$/.test(c.trim()) ? Number(c.trim()) : NaN);
      if (Number.isFinite(numC)) {
        const clamped = Math.max(0, Math.min(1, numC));
        return {
          fraction: clamped,
          hasValue: true,
          isExhausted: clamped === 0,
          source: 'fraction'
        };
      }
    }
    const pctCandidates = [
      rawQuota.remainingPercentage,
      rawQuota.remaining_percentage,
      rawQuota.percentRemaining,
      rawQuota.percent_remaining
    ];
    for (const rawPct of pctCandidates) {
      const pctNum = typeof rawPct === 'number'
        ? rawPct
        : (typeof rawPct === 'string' && /^-?\d+(\.\d+)?$/.test(rawPct.trim()) ? Number(rawPct.trim()) : NaN);
      if (Number.isFinite(pctNum)) {
        const clamped = Math.max(0, Math.min(1, pctNum / 100));
        return {
          fraction: clamped,
          hasValue: true,
          isExhausted: clamped === 0,
          source: 'percentage'
        };
      }
    }
    const usedFracCandidates = [rawQuota.usedFraction, rawQuota.used_fraction];
    for (const rawUsedF of usedFracCandidates) {
      const uf = typeof rawUsedF === 'number'
        ? rawUsedF
        : (typeof rawUsedF === 'string' && /^-?\d+(\.\d+)?$/.test(rawUsedF.trim()) ? Number(rawUsedF.trim()) : NaN);
      if (Number.isFinite(uf)) {
        const clamped = Math.max(0, Math.min(1, 1 - uf));
        return {
          fraction: clamped,
          hasValue: true,
          isExhausted: clamped === 0,
          source: 'used_fraction'
        };
      }
    }
    const amtCandidates = [
      rawQuota.remainingAmount,
      rawQuota.remaining_amount,
      rawQuota.remaining,
      rawQuota.availableCredits,
      rawQuota.available_credits,
      rawQuota.remainingCredits,
      rawQuota.remaining_credits
    ];
    const resolveTotalLimit = () => {
      const rawTotal = rawQuota.limit
        ?? rawQuota.quota_limit
        ?? rawQuota.totalAmount
        ?? rawQuota.total_amount
        ?? rawQuota.total
        ?? rawQuota.totalCredits
        ?? rawQuota.total_credits
        ?? rawQuota.monthlyCredits
        ?? rawQuota.monthly_credits
        ?? rawQuota.creditLimit
        ?? rawQuota.credit_limit
        ?? null;
      return (rawTotal === null || rawTotal === undefined || rawTotal === '') ? NaN : Number(rawTotal);
    };
    for (const rawAmt of amtCandidates) {
      if (rawAmt === undefined || rawAmt === null || rawAmt === '') continue;
      // Protobuf int64 在 protojson 中常序列化为十进制数字字符串
      const amt = typeof rawAmt === 'number'
        ? rawAmt
        : (typeof rawAmt === 'string' && /^-?\d+(\.\d+)?$/.test(rawAmt.trim()) ? Number(rawAmt.trim()) : NaN);
      if (Number.isFinite(amt)) {
        if (amt <= 0) {
          return { fraction: 0, hasValue: true, isExhausted: true, source: 'amount_zero' };
        }
        const total = resolveTotalLimit();
        if (Number.isFinite(total) && total > 0) {
          const clamped = Math.max(0, Math.min(1, amt / total));
          return { fraction: clamped, hasValue: true, isExhausted: clamped === 0, source: 'amount_ratio' };
        }
        // 正余量但缺少可靠的额度总量依据时，返回未知比例而非强行换算或落入零额度耗尽
        return { fraction: null, hasValue: false, isExhausted: false, source: 'amount_without_total' };
      }
    }
    const usedAmtCandidates = [rawQuota.usedAmount, rawQuota.used_amount, rawQuota.consumed, rawQuota.usedCredits, rawQuota.used_credits];
    for (const rawUsedAmt of usedAmtCandidates) {
      if (rawUsedAmt === undefined || rawUsedAmt === null || rawUsedAmt === '') continue;
      const usedAmt = typeof rawUsedAmt === 'number'
        ? rawUsedAmt
        : (typeof rawUsedAmt === 'string' && /^-?\d+(\.\d+)?$/.test(rawUsedAmt.trim()) ? Number(rawUsedAmt.trim()) : NaN);
      if (Number.isFinite(usedAmt) && usedAmt >= 0) {
        const total = resolveTotalLimit();
        if (Number.isFinite(total) && total > 0) {
          const clamped = Math.max(0, Math.min(1, (total - usedAmt) / total));
          return { fraction: clamped, hasValue: true, isExhausted: clamped === 0, source: 'used_amount_ratio' };
        }
      }
    }
    // 仅在有明确协议依据的消息（exa.codeium_common_pb.QuotaInfo，普通 proto3 float + json omitempty）中，
    // 若非不可用/已禁用且存在有效 resetTime、同时无其它冲突字段时，才将省略的 remainingFraction 按 0 耗尽处理；
    // 对于 QuotaSummaryBucket（oneof remaining）或未指明契约的任意缺字段响应，证据不足均视为未知。
    const canInferProto3ScalarZero = options.schemaKind === 'codeium_quota_info' || options.allowProto3ZeroDefault === true;
    const isExplicitlyDisabled = Boolean(options.unavailable || rawQuota.disabled === true);
    const hasResetStr = typeof (rawQuota.resetTime || rawQuota.reset_time) === 'string'
      && String(rawQuota.resetTime || rawQuota.reset_time).trim().length > 0
      && !isNaN(Date.parse(rawQuota.resetTime || rawQuota.reset_time));
    if (canInferProto3ScalarZero && !isExplicitlyDisabled && hasResetStr) {
      return { fraction: 0, hasValue: true, isExhausted: true, source: 'proto3_zero_with_reset' };
    }
    return { fraction: null, hasValue: false, isExhausted: false, source: 'missing' };
  }

  function formatQuotaPercentText(fraction) {
    if (fraction === null || fraction === undefined || !Number.isFinite(Number(fraction))) return '未知';
    const f = Math.max(0, Math.min(1, Number(fraction)));
    if (f === 0) return '0%';
    const pct = f * 100;
    if (pct < 0.1) return '<0.1%';
    if (pct < 1) return `${pct.toFixed(1)}%`;
    if (pct > 10 && pct < 10.5) {
      const oneDec = pct.toFixed(1);
      if (oneDec !== '10.0') return `${oneDec}%`;
      return `${Number(pct.toFixed(2))}%`;
    }
    return `${Math.round(pct)}%`;
  }

  /**
   * 全插件可见周期缩写统一映射为 5H / 7D / 24H，保持内部 windowKey / windowShort 协议不变
   */
  function formatQuotaWindowDisplayTag(raw) {
    if (raw && typeof raw === 'object') {
      return formatQuotaWindowDisplayTag(raw.windowDisplay || raw.windowShort || raw.windowKey || raw.window || '');
    }
    const clean = String(raw || '').trim();
    if (!clean) return '';
    const low = clean.toLowerCase();
    if (low === '5h') return '5H';
    if (low === '7d' || low === 'weekly') return '7D';
    if (low === '24h' || low === 'daily') return '24H';
    if (/^\d+[hdw]$/i.test(clean)) return clean.toUpperCase();
    return clean;
  }

  function formatQuotaResetMeta(resetTimeIso, nowMs = Date.now()) {
    if (!resetTimeIso || typeof resetTimeIso !== 'string') {
      return {
        hasResetTime: false,
        resetTimeIso: null,
        resetAtMs: null,
        resetTimeText: null,
        countdownText: null,
        countdownMs: null,
        isResetPassed: false
      };
    }
    const parsedMs = Date.parse(resetTimeIso);
    if (!Number.isFinite(parsedMs)) {
      return {
        hasResetTime: false,
        resetTimeIso: null,
        resetAtMs: null,
        resetTimeText: null,
        countdownText: null,
        countdownMs: null,
        isResetPassed: false
      };
    }
    const d = new Date(parsedMs);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    const resetTimeText = `${mm}-${dd} ${hh}:${mi}`;
    const diffMs = parsedMs - nowMs;
    if (diffMs <= 0) {
      return {
        hasResetTime: true,
        resetTimeIso,
        resetAtMs: parsedMs,
        resetTimeText,
        countdownText: '已到重置时间 · 待确认',
        countdownMs: 0,
        isResetPassed: true
      };
    }
    // 与 Antigravity 官方客户端倒计时口径一致：>= 60s 时按分钟向下取整，避免边界差 1 分钟
    let countdownText;
    if (diffMs >= 60000) {
      const totalMins = Math.floor(diffMs / 60000);
      const days = Math.floor(totalMins / 1440);
      const hours = Math.floor((totalMins % 1440) / 60);
      const mins = totalMins % 60;
      if (days > 0) countdownText = `${days}天${hours}小时`;
      else if (hours > 0) countdownText = `${hours}小时${mins}分`;
      else countdownText = `${mins}分`;
    } else {
      const secs = Math.max(1, Math.ceil(diffMs / 1000));
      countdownText = `${secs}秒`;
    }
    return {
      hasResetTime: true,
      resetTimeIso,
      resetAtMs: parsedMs,
      resetTimeText,
      countdownText,
      countdownMs: diffMs,
      isResetPassed: false
    };
  }

  const DECORATIVE_BADGE_TAG_RE = /^(new|beta|preview|alpha|experimental|recommended|updated|hot|popular|最新|新建|预览|預覽|推荐|推薦)$/i;

  /**
   * 判断模型角标文本是否仅为装饰性标签，不能作为不可用或故障原因
   */
  function isDecorativeBadgeTagTitle(tagTitle) {
    return typeof tagTitle === 'string' && DECORATIVE_BADGE_TAG_RE.test(tagTitle.trim());
  }

  /**
   * 规范化模型装饰标签文案：将「新建」与 New 统一为 NEW，其余装饰标签保留去空白原文
   */
  function normalizeDecorativeBadgeTagTitle(tagTitle) {
    if (!isDecorativeBadgeTagTitle(tagTitle)) return null;
    const trimmed = String(tagTitle).trim();
    if (/^(?:new|新建)$/i.test(trimmed)) return 'NEW';
    return trimmed;
  }

  /**
   * 识别企业、Workspace 团队或按量计费订阅档位（Team Standard / Team Premium / Gemini Enterprise / Pay-As-You-Go）
   */
  function classifyEnterpriseOrTeamPlan(planStatus, quotaSummaryRes = null) {
    const ps = (planStatus && typeof planStatus === 'object') ? planStatus : {};
    const specKey = String(ps.tierSpecKey || '').trim().toLowerCase();
    const tierKey = String(ps.tierKey || '').trim().toLowerCase();
    const tierCode = String(ps.tierCode || '').trim().toLowerCase();
    const joined = [
      ps.tierSpecKey,
      ps.tierKey,
      ps.tierCode,
      ps.tierId,
      ps.teamsTier,
      ps.tierName,
      ps.planName,
      ps.planTierSpecKey,
      ps.planTierKey,
      ps.planTierCode,
      ps.planTierId,
      ps.planTeamsTier,
      ps.planTierName
    ].filter(Boolean).join(' ').toLowerCase();

    const groups = Array.isArray(quotaSummaryRes?.groups)
      ? quotaSummaryRes.groups
      : (Array.isArray(quotaSummaryRes?.response?.groups) ? quotaSummaryRes.response.groups : []);
    const groupText = groups
      .map(g => `${g?.groupId || g?.group_id || ''} ${g?.displayName || g?.display_name || g?.name || ''} ${g?.description || ''}`)
      .join(' ')
      .toLowerCase();

    if (
      specKey === 'payg'
      || tierKey === 'payg'
      || tierCode === 'payg'
      || /pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b|workspace\s+ai\s+credits|gemini\s+platform\s+api/.test(joined)
      || (!specKey && /workspace\s+ai\s+credits/.test(groupText))
    ) {
      return { isEnterpriseOrTeam: true, isPayg: true, kind: 'payg', specKey: 'payg' };
    }
    if (
      specKey === 'team_premium'
      || tierCode === 'team_premium'
      || /team[\s_-]*premium|teams_tier_premium|gemini\s+for\s+business\s+premium/.test(joined)
    ) {
      return { isEnterpriseOrTeam: true, isPayg: false, kind: 'team_premium', specKey: 'team_premium' };
    }
    if (
      specKey === 'team_standard'
      || tierCode === 'team_standard'
      || /team[\s_-]*standard|teams_tier_standard|teams_tier_business|gemini\s+teams\b|gemini\s+for\s+business\b|code[\s_-]*assist[\s_-]*standard|cloudaicompanion[\s_-]*standard|(?:^|\s)(?:g1[\s_-]*)?standard[\s_-]*tier(?:\s|$)/.test(joined)
      || ((!specKey || specKey === 'unknown' || specKey === 'custom') && /gemini\s+teams\s+quota/.test(groupText))
    ) {
      return { isEnterpriseOrTeam: true, isPayg: false, kind: 'team_standard', specKey: 'team_standard' };
    }
    if (
      specKey === 'enterprise'
      || tierKey === 'enterprise'
      || tierCode === 'enterprise'
      || /\benterprise\b|enterprise[\s_-]*tier|teams_tier_enterprise|cloudaicompanion[\s_-]*enterprise|code[\s_-]*assist[\s_-]*enterprise/.test(joined)
      || ((!specKey || specKey === 'unknown' || specKey === 'custom') && /gemini\s+enterprise/.test(groupText))
    ) {
      return { isEnterpriseOrTeam: true, isPayg: false, kind: 'enterprise', specKey: 'enterprise' };
    }
    if (tierKey === 'team' || tierCode === 'team') {
      const m = Number(ps.multiplier);
      const sk = m >= 5 ? 'team_premium' : 'team_standard';
      return { isEnterpriseOrTeam: true, isPayg: false, kind: sk, specKey: sk };
    }
    return { isEnterpriseOrTeam: false, isPayg: false, kind: null, specKey: null };
  }

  /**
   * 将账号套餐字段规范化为精确允许匹配的套餐标识集合，阻止宽泛子串误放行受限账号
   */
  function buildAllowedTierMatchSet(planStatus) {
    if (!planStatus || typeof planStatus !== 'object') return null;
    const rawTierKey = typeof planStatus.tierKey === 'string' ? planStatus.tierKey.trim().toLowerCase() : '';
    const rawTierSpecKey = typeof planStatus.tierSpecKey === 'string' ? planStatus.tierSpecKey.trim().toLowerCase() : '';
    const rawTierId = typeof planStatus.tierId === 'string' ? planStatus.tierId.trim().toLowerCase() : '';
    const rawTeamsTier = typeof planStatus.teamsTier === 'string' ? planStatus.teamsTier.trim().toLowerCase() : '';

    // 套餐尚未识别且无任何具体层级标识时，不执行 allowedTiers 猜测拦截
    if (planStatus.status === 'unidentified' || ((!rawTierKey || rawTierKey === 'unknown') && !rawTierSpecKey && !rawTierId && !rawTeamsTier)) {
      return null;
    }

    const tokens = new Set();
    if (rawTierId) tokens.add(rawTierId);
    if (rawTeamsTier) tokens.add(rawTeamsTier);
    if (rawTierSpecKey && rawTierSpecKey !== 'unknown' && rawTierSpecKey !== 'custom') tokens.add(rawTierSpecKey);
    if (rawTierKey && rawTierKey !== 'unknown' && rawTierKey !== 'custom') tokens.add(rawTierKey);

    const entInfo = classifyEnterpriseOrTeamPlan(planStatus);
    const isEnterpriseTier = entInfo.kind === 'enterprise';
    const isTeamPremiumTier = entInfo.kind === 'team_premium';
    const isTeamStandardTier = entInfo.kind === 'team_standard';
    const isPaygTier = entInfo.kind === 'payg';

    const isUltraTier = !entInfo.isEnterpriseOrTeam && (
      rawTierKey === 'ultra' ||
      rawTierId === 'g1-ultra-tier' ||
      rawTeamsTier === 'teams_tier_pro_ultimate' ||
      rawTeamsTier === 'teams_tier_ultra'
    );
    const isProTier = !entInfo.isEnterpriseOrTeam && !isUltraTier && (
      rawTierKey === 'pro' ||
      rawTierId === 'g1-pro-tier' ||
      rawTeamsTier === 'teams_tier_pro'
    );
    const isPlusTier = !entInfo.isEnterpriseOrTeam && (
      rawTierKey === 'plus' ||
      rawTierId === 'g1-plus-tier' ||
      rawTeamsTier === 'teams_tier_plus'
    );
    const isFreeTier = !entInfo.isEnterpriseOrTeam && (
      rawTierKey === 'free' ||
      rawTierId === 'free-tier' ||
      rawTeamsTier === 'teams_tier_free'
    );

    if (isEnterpriseTier) {
      for (const tk of ['enterprise', 'enterprise-tier', 'enterprise_tier', 'teams_tier_enterprise', 'cloudaicompanion-enterprise', 'standard-tier', 'standard_tier', 'teams_tier_premium', 'teams_tier_standard', 'teams_tier_pro_ultimate', 'teams_tier_ultra', 'g1-ultra-tier', 'ultra', 'teams_tier_pro', 'g1-pro-tier', 'pro']) {
        tokens.add(tk);
      }
    } else if (isTeamPremiumTier) {
      for (const tk of ['team', 'team_premium', 'team-premium', 'teams_tier_premium', 'standard-tier', 'standard_tier', 'teams_tier_standard', 'teams_tier_pro_ultimate', 'teams_tier_ultra', 'g1-ultra-tier', 'ultra', 'teams_tier_pro', 'g1-pro-tier', 'pro']) {
        tokens.add(tk);
      }
    } else if (isTeamStandardTier) {
      for (const tk of ['team', 'team_standard', 'team-standard', 'teams_tier_standard', 'standard-tier', 'standard_tier', 'teams_tier_pro', 'g1-pro-tier', 'pro']) {
        tokens.add(tk);
      }
    } else if (isPaygTier) {
      for (const tk of ['payg', 'pay-as-you-go', 'pay_as_you_go', 'standard-tier', 'standard_tier', 'teams_tier_pro', 'g1-pro-tier', 'pro']) {
        tokens.add(tk);
      }
    } else if (isUltraTier) {
      // Ultra 账号向上覆盖 Ultimate，并兼容上游可能回传或缺失 TEAMS_TIER_PRO 的情况；不放行未声明的企业专享档位
      tokens.add('ultra');
      tokens.add('g1-ultra-tier');
      tokens.add('teams_tier_pro_ultimate');
      tokens.add('teams_tier_ultra');
      tokens.add('ultimate');
      tokens.add('teams_tier_pro');
      tokens.add('g1-pro-tier');
      tokens.add('pro');
    } else if (isProTier) {
      tokens.add('pro');
      tokens.add('g1-pro-tier');
      tokens.add('teams_tier_pro');
    } else if (isPlusTier) {
      tokens.add('plus');
      tokens.add('g1-plus-tier');
      tokens.add('teams_tier_plus');
    } else if (isFreeTier) {
      tokens.add('free');
      tokens.add('free-tier');
      tokens.add('teams_tier_free');
    }

    return tokens.size > 0 ? tokens : null;
  }

  function classifyModelQuotaAvailability(config, planStatus = null) {
    if (!config || typeof config !== 'object') {
      return { noPermission: false, unavailable: false, reason: null, noticeTitle: null, noticeText: null, decorativeBadgeTag: null };
    }
    const rawTagTitle = config.tagTitle ?? config.tag_title;
    const rawTagDesc = config.tagDescription ?? config.tag_description;
    const tagTitle = typeof rawTagTitle === 'string' ? rawTagTitle.trim() : '';
    const tagDesc = typeof rawTagDesc === 'string' ? rawTagDesc.trim() : '';
    const isTagUnavailable = /^(unavailable|disabled|不可用|无权限|無權限)$/i.test(tagTitle) || /unavailable|disabled|不可用|无权限|無權限/i.test(tagTitle);
    const isDecorativeBadgeTag = isDecorativeBadgeTagTitle(tagTitle);
    const decorativeBadgeTag = isDecorativeBadgeTag ? normalizeDecorativeBadgeTagTitle(tagTitle) : null;
    const isExplicitNoticeTag = /^notice$/i.test(tagTitle);
    // 装饰标签（如 New / 新建）附带的模型介绍文案不作为 Notice 告警；真实下线、Notice 与无权限各自保留
    const isTagNotice = !isTagUnavailable && !isDecorativeBadgeTag && (Boolean(tagDesc) || isExplicitNoticeTag || Boolean(tagTitle));

    let tierBlocked = false;
    let tierReason = null;
    const allowedTiersList = Array.isArray(config.allowedTiers)
      ? config.allowedTiers
      : (Array.isArray(config.allowed_tiers) ? config.allowed_tiers : []);
    if (allowedTiersList.length > 0) {
      const allowedTokens = buildAllowedTierMatchSet(planStatus);
      if (allowedTokens) {
        const hit = allowedTiersList.some((v) => {
          const norm = String(v || '').trim().toLowerCase();
          if (!norm) return false;
          return allowedTokens.has(norm)
            || allowedTokens.has(norm.replace(/-/g, '_'))
            || allowedTokens.has(norm.replace(/_/g, '-'));
        });
        if (!hit) {
          tierBlocked = true;
          tierReason = `仅限 ${allowedTiersList.join(' / ')} 套餐可用`;
        }
      }
    }

    const explicitlyDisabled = Boolean(
      config.disabled === true ||
      config.enabled === false ||
      config.unavailable === true ||
      config.isUnavailable === true ||
      config.is_unavailable === true ||
      config.status === 'unavailable' ||
      isTagUnavailable ||
      tierBlocked
    );

    const hasConfigNotice = typeof config.notice === 'string' && config.notice.trim() && !explicitlyDisabled;
    const noticeText = isTagNotice
      ? (tagDesc || (!isDecorativeBadgeTag ? tagTitle : null))
      : (hasConfigNotice ? config.notice.trim() : null);

    // 清洗服务端或上游缓存中可能被装饰角标污染的 reason，确保真实故障原因不被 New 等角标覆盖
    const rawReasonField = config.unavailabilityReason ?? config.unavailability_reason;
    const rawConfigReason = typeof rawReasonField === 'string' ? rawReasonField.trim() : '';
    const cleanConfigReason = (rawConfigReason && !isDecorativeBadgeTagTitle(rawConfigReason)) ? rawConfigReason : '';
    const nonDecorativeTagTitle = (!isDecorativeBadgeTag && tagTitle) ? tagTitle : null;

    const unavailabilityReason = tierBlocked
      ? (cleanConfigReason || tierReason || tagDesc || nonDecorativeTagTitle || '当前套餐无权访问该模型')
      : (cleanConfigReason || tagDesc || nonDecorativeTagTitle || tierReason || '当前套餐无权访问该模型');

    return {
      noPermission: explicitlyDisabled,
      unavailable: explicitlyDisabled,
      reason: explicitlyDisabled ? unavailabilityReason : null,
      noticeTitle: (noticeText && (isTagNotice || hasConfigNotice)) ? (tagTitle || 'Notice') : null,
      noticeText: noticeText || null,
      decorativeBadgeTag
    };
  }

  function resolveModelQuota(modelIdOrName, cascadeModelConfigs, options = {}) {
    if (!Array.isArray(cascadeModelConfigs) || !cascadeModelConfigs.length || !modelIdOrName) {
      return null;
    }
    const rawStr = typeof modelIdOrName === 'object'
      ? String(modelIdOrName.modelId || modelIdOrName.model_id || modelIdOrName.modelOrAlias?.model || modelIdOrName.model_or_alias?.model || modelIdOrName.label || modelIdOrName.modelDisplayName || modelIdOrName.model_display_name || modelIdOrName.model || '')
      : String(modelIdOrName);
    const poolKey = getModelPoolKey(rawStr);
    const targetLower = rawStr.trim().toLowerCase();
    const targetStripped = targetLower.replace(/^model_/, '');

    // 1. 优先按条件匹配 modelId / modelOrAlias.model / model / label（兼容 MODEL_ 前缀）
    let matched = cascadeModelConfigs.find(c => {
      if (!c || typeof c !== 'object') return false;
      const cands = [c.modelId, c.modelOrAlias?.model, c.model, c.label]
        .filter(v => typeof v === 'string' && v.trim())
        .map(v => v.trim().toLowerCase());
      return cands.some(v => v === targetLower || v.replace(/^model_/, '') === targetStripped);
    });

    // 2. 匹配同一产品组 / 配额池
    if (!matched && poolKey !== 'unknown') {
      matched = cascadeModelConfigs.find(c => {
        const cPool = getModelPoolKey(c);
        return cPool === poolKey;
      });
    }

    if (!matched) return null;

    const avail = classifyModelQuotaAvailability(matched, options?.planStatus || null);
    const qi = matched.quotaInfo || {};
    const parsed = parseQuotaFraction(qi, { unavailable: avail.noPermission, schemaKind: 'codeium_quota_info' });
    const poolNames = {
      'gemini-4-argon': 'Gemini 4 Argon 配额池（周限额）',
      'gemini-4-neon': 'Gemini 4 Neon / Hydrogen / 3.8 Flash 共享池',
      'gemini-4-hydrogen': 'Gemini 4 Hydrogen / 3.8 Flash 共享池',
      'gemini-3.8-flash': 'Gemini 3.8 Flash / Hydrogen 共享池',
      'gemini-4-carbon': 'Gemini 4 Carbon 配额池',
      'claude-opus-5-5': 'Claude / GPT-OSS 第三方共享池',
      'claude-sonnet-5-5': 'Claude / GPT-OSS 第三方共享池',
      'gpt-oss-120b': 'Claude / GPT-OSS 第三方共享池'
    };

    return {
      modelId: matched.modelId || matched.modelOrAlias?.model || '',
      label: matched.label || rawStr,
      poolKey,
      sharedGroupKey: getSharedQuotaGroupKey(matched),
      poolName: poolNames[poolKey] || (matched.label ? `${matched.label} 配额池` : '专属模型配额池'),
      remainingFraction: parsed.fraction,
      resetTime: qi.resetTime || null,
      isExhausted: parsed.isExhausted,
      noPermission: avail.noPermission,
      unavailabilityReason: avail.reason,
      noticeText: avail.noticeText
    };
  }

  function classifyRequestError(input, options = {}) {
    const error = typeof input === 'string' ? input : String(input?.error || input?.message || '');
    const currentModel = options.currentModel || '';
    const cascadeConfigs = options.cascadeModelConfigs || [];
    const modelQuota = resolveModelQuota(currentModel, cascadeConfigs);

    if (!error) {
      return {
        kind: 'none',
        title: '正常',
        badgeText: '正常',
        detail: '',
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: modelQuota?.poolName || currentModel || null,
        diagnostic: ''
      };
    }

    // 脱敏清洗诊断摘要（去除非必要的完整 URL 和堆栈冗余）
    let diagnostic = error.replace(/https?:\/\/[^\s"']+/g, '<API>').trim();
    if (diagnostic.length > 120) diagnostic = diagnostic.slice(0, 117) + '...';

    // 1. 上下文容量超限 (Context Overflow)
    // 明确排除 Go context.DeadlineExceeded 网络超时
    const isDeadlineTimeout = /context deadline exceeded|deadline exceeded|stream idle timeout/i.test(error);
    const overflowMatch = !isDeadlineTimeout && error.match(/input token count exceeds|context\s*(?:window|length|tokens?|limit|size|capacity)?.{0,35}(?:exceed|too long)|maximum context length|prompt exceeds maximum context length|max_tokens exceeded/i);
    if (overflowMatch) {
      const serviceLimit = number(error.match(/(?:allowed|limit(?:\s+of)?|length(?:\s+is|\s+of)?)\s*[:=]?\s*([\d,]+)/i)?.[1]?.replaceAll(',', ''));
      return {
        kind: 'context_overflow',
        title: '超限告警',
        badgeText: '超限',
        detail: `输入超出模型容量上限${serviceLimit ? `（${serviceLimit} tokens）` : ''}，请精简上下文或新建会话`,
        serviceLimit,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 取消只证明请求已中断，不证明由谁取消；普通 Go context 取消也属于此类。
    const canceledMatch = /(?:\bcontext cancel(?:l)?ed\b|\buser cancel(?:l)?ed\b|request was aborted|AbortError)/i.test(error);

    // 2. 模型或额度池耗尽 (Quota Exhausted)，兼容 2.39.0 的 5 小时滚动限额新提示
    const rolling5hMatch = /(?:rolling\s*5[- ]?hour(?:\s+usage)?\s*limit|5[- ]?hour\s*(?:rolling|usage)?\s*limit|5\s*小时.*(?:滚动)?限额)/i.test(error);
    const explicitQuotaMatch = rolling5hMatch || /(?:quota\s*(?:exceeded|reached|limit|exhausted)|out\s+of\s+quota|exhausted.*(?:capacity|quota)|resource_exhausted.*(?:quota|capacity|billing)|free\s+tier\s+quota|daily\s+quota|weekly\s+quota)/i.test(error);
    const quotaZeroEvidence = !canceledMatch && Boolean(modelQuota && typeof modelQuota.remainingFraction === 'number' && modelQuota.remainingFraction <= 0.0001);

    if (explicitQuotaMatch || quotaZeroEvidence) {
      const resetTimeZh = modelQuota?.resetTime ? formatResetTimeZh(modelQuota.resetTime) : null;
      const poolName = modelQuota?.poolName || (currentModel ? `${currentModel} 专属配额` : '模型配额');
      return {
        kind: 'quota_exhausted',
        title: rolling5hMatch ? '5 小时限额已达上限' : '额度耗尽',
        badgeText: rolling5hMatch ? '5H 限额' : '额度耗尽',
        detail: rolling5hMatch
          ? `${poolName}已达 5 小时滚动限额${resetTimeZh ? `，预计 ${resetTimeZh} 重置` : ''}，可等待重置或切换模型`
          : `${poolName}额度已用尽${resetTimeZh ? `，预计 ${resetTimeZh} 重置` : ''}。可手动切换其他可用模型`,
        quotaWindow: rolling5hMatch ? '5h' : (modelQuota?.windowKey || null),
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: modelQuota?.resetTime || null,
        resetTimeZh,
        modelOrPool: poolName,
        diagnostic
      };
    }

    // 3. 请求频率限制 (Rate Limited)
    const rateLimitMatch = /(?:rate\s*limit|too\s*many\s*requests|\b429\b|RateLimitError|RESOURCE_EXHAUSTED.*rate)/i.test(error);
    if (rateLimitMatch) {
      const retryMatch = error.match(/(?:retry\s+in|retry-after|wait)\s*[:=]?\s*([\d.]+)\s*(?:s|sec|seconds)?/i);
      const retryAfterSec = retryMatch ? parseFloat(retryMatch[1]) : null;
      return {
        kind: 'rate_limited',
        title: '请求限流',
        badgeText: '限流',
        detail: `请求过于频繁，触发服务端频率限制（429）${retryAfterSec ? `，建议等待 ${retryAfterSec} 秒后重试` : '，请稍候重试'}`,
        serviceLimit: null,
        retryAfterSec,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 4. 请求取消或中断 (Canceled)，不推断取消发起方或当前轮次状态。
    if (canceledMatch) {
      return {
        kind: 'canceled',
        title: '请求中断',
        badgeText: '已中断',
        detail: '最近一次生成请求已中断，无法仅凭此记录确定取消来源或当前请求状态',
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 5. 身份认证与权限错误 (Auth / Permission)
    const authMatch = /(?:UNAUTHENTICATED|PERMISSION_DENIED|\b401\b|\b403\b|invalid api key|credentials expired|permission denied)/i.test(error);
    if (authMatch) {
      return {
        kind: 'auth_error',
        title: '认证异常',
        badgeText: '认证',
        detail: '身份认证失败或缺少访问权限，请检查账号登录状态或订阅权限',
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 6. 服务暂不可用 (Service Unavailable)
    const unavailMatch = /(?:UNAVAILABLE|\b503\b|\b502\b|\b504\b|server overloaded|high demand|Bad Gateway|Service Unavailable)/i.test(error);
    if (unavailMatch) {
      return {
        kind: 'service_unavailable',
        title: '服务受限',
        badgeText: '服务异常',
        detail: '模型服务暂时过载或不可用，请稍后重试',
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 7. 明确网络连接失败或超时 (Network Error)
    const netMatch = /(?:\bEOF\b|idle timeout|deadline exceeded|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|socket hang up|fetch failed|Failed to fetch|NetworkError)/i.test(error);
    if (netMatch) {
      let cleanNet = '连接失败或超时';
      if (/deadline exceeded|timeout/i.test(error)) cleanNet = '连接或读取超时';
      else if (/ECONNRESET|socket hang up/i.test(error)) cleanNet = '连接被对端重置';
      else if (/ECONNREFUSED/i.test(error)) cleanNet = '连接被拒绝';
      else if (/ENOTFOUND/i.test(error)) cleanNet = 'DNS 域名解析失败';
      else if (/\bEOF\b/i.test(error)) cleanNet = '服务端过早关闭连接 (EOF)';

      return {
        kind: 'network_error',
        title: '网络故障',
        badgeText: '网络',
        detail: `网络连接异常（${cleanNet}），请检查网络代理及本地连接`,
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 8. 兜底：原因待确认 (Unknown)
    return {
      kind: 'unknown',
      title: '原因待确认',
      badgeText: '待确认',
      detail: `请求失败，当前无法确认具体原因（${diagnostic}）`,
      serviceLimit: null,
      retryAfterSec: null,
      resetTime: null,
      modelOrPool: currentModel || null,
      diagnostic
    };
  }

  /**
   * 双轨主轨填充口径：同一请求的实报输入占用（输入 + 写缓存 + 读缓存，不含输出）÷ 宿主上报的可用窗口。
   * - 只有「实报」且窗口有效时才有比例；估算或缺失置为 known=false，不画成 0%（真 0 与未知分开）。
   * - fillPct 封顶 100 供图形使用；ratioPct 保留实值（可超过 100）供文字使用。
   * - 配置预算、累计 Token、可见估算是另外的口径，不参与此比例。
   */
  function computeMainTrackFill(latest) {
    const d = latest && typeof latest === 'object' ? latest : {};
    const windowTokens = Number(d.budget) > 0 ? Number(d.budget) : (Number(d.serviceLimit) > 0 ? Number(d.serviceLimit) : null);
    const inputTokens = d.input != null && Number.isFinite(Number(d.input)) ? Math.max(0, Number(d.input)) : null;
    const reported = d.actual != null && !d.estimated;
    if (!reported || inputTokens === null || windowTokens === null) {
      return { known: false, fillPct: null, ratioPct: null, inputTokens, windowTokens, overflow: false, reason: !reported ? 'not_reported' : (windowTokens === null ? 'no_window' : 'no_input') };
    }
    const raw = (inputTokens / windowTokens) * 100;
    return {
      known: true,
      fillPct: Math.min(100, Math.max(0, raw)),
      ratioPct: Number(raw.toFixed(1)),
      inputTokens,
      windowTokens,
      overflow: raw > 100,
      reason: null
    };
  }

  /**
   * Compute Prompt Cache Hit Rate from uncached input tokens and cache read tokens.
   * Formula: cacheReadTokens / (uncachedInput + cacheReadTokens) * 100.
   * Returns hitRate === null when total prompt tokens <= 0.
   */
  function calculateCacheHitStats(uncachedInput, cacheReadTokens) {
    const fresh = Number(uncachedInput);
    const cached = Number(cacheReadTokens);
    const safeFresh = Number.isFinite(fresh) && fresh > 0 ? fresh : 0;
    const safeCached = Number.isFinite(cached) && cached > 0 ? cached : 0;
    const totalPrompt = safeFresh + safeCached;
    if (totalPrompt <= 0) {
      return {
        uncachedInput: 0,
        cacheReadTokens: 0,
        totalPromptTokens: 0,
        hitRate: null
      };
    }
    return {
      uncachedInput: safeFresh,
      cacheReadTokens: safeCached,
      totalPromptTokens: totalPrompt,
      hitRate: (safeCached / totalPrompt) * 100
    };
  }

  /**
   * Aggregate Prompt Cache Hit Rate across call/daily records whose
   * input/inputTokens represent uncached prompt tokens and cache/cacheTokens/cacheReadTokens
   * represent cache-read tokens.
   */
  function summarizeCacheHitRecords(records) {
    if (!Array.isArray(records) || !records.length) {
      return calculateCacheHitStats(0, 0);
    }
    let fresh = 0;
    let cached = 0;
    for (const r of records) {
      if (!r || typeof r !== 'object') continue;
      const hasUncached = r.uncachedInput != null;
      const inp = Number(r.uncachedInput ?? r.inputTokens ?? r.input ?? 0);
      const cacheCreate = hasUncached
        ? 0
        : Number(
          r.cacheWriteTokens
          ?? r.cacheCreationInputTokens
          ?? r.cache_creation_input_tokens
          ?? r.cache_creation_tokens
          ?? r.cacheWriteInputTokens
          ?? r.cacheCreationTokens
          ?? r.cacheWrite
          ?? 0
        );
      const cap = Number(r.cacheReadTokens ?? r.cacheTokens ?? r.cached ?? r.cache ?? 0);
      if (Number.isFinite(inp) && inp > 0) fresh += inp;
      if (Number.isFinite(cacheCreate) && cacheCreate > 0) fresh += cacheCreate;
      if (Number.isFinite(cap) && cap > 0) cached += cap;
    }
    return calculateCacheHitStats(fresh, cached);
  }

  function readNonNegativeCount(value) {
    if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }

  // Context occupancy includes cache creation and uses only the last attempt.
  // The pricing ledger below keeps its own input/cache/output counters.
  function readModelContextUsage(model, row = null) {
    const lastRetry = Array.isArray(model.retryInfos) ? model.retryInfos.at(-1) : null;
    const usage = lastRetry ? lastRetry.usage : (model.usage ?? row);
    const input = readNonNegativeCount(usage?.inputTokens ?? usage?.input_tokens);
    const cacheWrite = readNonNegativeCount(
      usage?.cacheCreationInputTokens
      ?? usage?.cache_creation_input_tokens
      ?? usage?.cache_creation_tokens
      ?? usage?.cacheWriteTokens
      ?? usage?.cacheWriteInputTokens
      ?? usage?.cacheCreationTokens
    );
    const cached = readNonNegativeCount(usage?.cacheReadTokens ?? usage?.cacheTokens ?? usage?.cache_read_tokens);
    const output = readNonNegativeCount(usage?.outputTokens ?? usage?.output_tokens);
    const inputTotal = (input || 0) + (cacheWrite || 0) + (cached || 0);
    const actual = inputTotal > 0 ? inputTotal + (output || 0) : null;
    return { lastRetry, usage, input, cacheWrite, cached, output, inputTotal, actual };
  }

  function summarize(metadata, options = {}) {
    const m = metadata?.chatModel;
    if (!m) return null;
    const { lastRetry, usage, input, cacheWrite, cached, output, inputTotal, actual: measured } = readModelContextUsage(m);
    const error = String(lastRetry?.error || m.error || '');
    const model = m.modelDisplayName || m.responseModel || m.model || options.currentModel || '';
    const modelRaw = String(m.model || m.modelOrAlias?.model || m.responseModel || m.modelDisplayName || options.currentModel || '').trim();
    const modelId = resolveStableModelId(m, options.cascadeModelConfigs || []) || resolveStableModelId(options.currentModel, options.cascadeModelConfigs || []) || null;

    // 执行结构化错误分类
    const classification = error ? classifyRequestError(error, {
      currentModel: model,
      cascadeModelConfigs: options.cascadeModelConfigs || [],
      userStatus: options.userStatus || null
    }) : { kind: 'none' };

    const exceeded = classification.kind === 'context_overflow';
    const network = classification.kind === 'network_error';
    const serviceLimit = classification.serviceLimit || null;

    const thinking = number(usage?.thinkingOutputTokens), responseTokens = number(usage?.responseOutputTokens);
    const hasInput = inputTotal > 0;

    // 解耦维度：错误发生时不强制归零已有上下文用量
    const prevContext = options.previousValidContext || null;
    let actual = error ? null : measured;
    if (actual === null && prevContext && prevContext.actual != null && !exceeded) {
      actual = prevContext.actual;
    }

    const context = m.chatStartMetadata?.contextWindowMetadata;
    const estimate = number(context?.estimatedTokensUsed) || prevContext?.estimate || null;
    const budget = number(context?.maxContextTokens) || prevContext?.budget || null;

    // 计算生成耗时与输出速度 (Tokens Per Second)，区分早期 warming 与已稳态 streamingTps
    const ttft = parseDurationSec(m.timeToFirstToken);
    const streamingSec = parseDurationSec(m.streamingDuration);
    const duration = (ttft !== null && streamingSec !== null) ? (ttft + streamingSec) : (ttft ?? streamingSec ?? null);
    let tps = null;
    if (output && duration && duration > 0) {
      tps = Number((output / duration).toFixed(1));
    }
    let streamingTps = null;
    if (output && streamingSec && streamingSec > 0) {
      streamingTps = Number((output / streamingSec).toFixed(1));
    }
    const isSettledStream = Boolean(output && streamingSec !== null && streamingSec >= MIN_SETTLED_STREAM_SEC);
    const isWarming = Boolean(output && output > 0 && !isSettledStream && (
      streamingSec === null || streamingSec < MIN_SETTLED_STREAM_SEC
    ));
    const speedPhase = isWarming ? 'warming' : (isSettledStream || tps !== null ? 'settled' : 'idle');
    const unifiedSpeed = computeUnifiedDisplaySpeed({
      outputTokens: output,
      ttftSec: ttft,
      streamingSec,
      durationSec: duration,
      tps,
      streamingTps,
      isSettledStream,
      isWarmingStream: isWarming,
      callId: m.responseId || null
    }, { mode: 'streaming', source: 'summarize', logAnomaly: false });
    const speedInputTokens = hasInput ? inputTotal : null;
    const safeStreamForScore = (isSettledStream && streamingTps != null && streamingTps <= MAX_REASONABLE_TPS) ? streamingTps : null;
    const speedExp = (!error && output != null && ttft != null && duration != null && safeStreamForScore != null)
      ? calculateExperienceScore({
        outputTokens: output,
        totalInputTokens: speedInputTokens,
        ttftSec: ttft,
        streamingSec,
        totalDurationSec: duration,
        streamSpeed: safeStreamForScore
      })
      : { available: false, score: null, grade: null, ruleVersion: ELV91_SCORE_RULE_VERSION };
    const speed = (tps !== null || duration !== null || output !== null || ttft !== null) ? {
      tps,
      streamingTps,
      streamSpeed: streamingTps,
      phase: speedPhase,
      isSettledStream,
      isWarmingStream: isWarming,
      displayTps: speedPhase === 'warming' ? null : (unifiedSpeed.valid ? unifiedSpeed.tps : null),
      displayKind: unifiedSpeed.actualKind,
      degradedToE2e: unifiedSpeed.degradedToE2e,
      isSpeedAnomaly: unifiedSpeed.isAnomaly,
      speedAnomalyHint: unifiedSpeed.hoverHint || null,
      duration: duration !== null ? Number(duration.toFixed(2)) : null,
      ttft: ttft !== null ? Number(ttft.toFixed(2)) : null,
      streamingSec: streamingSec !== null ? Number(streamingSec.toFixed(2)) : null,
      ttftRatio: (ttft !== null && duration !== null && duration > 0) ? Number(Math.min(100, Math.max(0, (ttft / duration) * 100)).toFixed(1)) : null,
      outputTokens: output ?? 0,
      thinkingTokens: thinking ?? 0,
      responseTokens: responseTokens ?? (output ?? 0),
      totalInputTokens: speedInputTokens,
      eScore: speedExp.score,
      eGrade: speedExp.grade,
      scoreRuleVersion: ELV91_SCORE_RULE_VERSION
    } : null;

    let status = 'pending';
    if (exceeded) status = 'exceeded';
    else if (network) status = 'network';
    else if (classification.kind === 'quota_exhausted') status = 'quota_exhausted';
    else if (classification.kind === 'rate_limited') status = 'rate_limited';
    else if (classification.kind === 'auth_error') status = 'auth_error';
    else if (classification.kind === 'service_unavailable') status = 'service_unavailable';
    else if (classification.kind === 'canceled') status = 'canceled';
    else if (error) status = 'failed';
    else if (actual !== null) status = 'reported';
    else if (estimate > 0) status = 'estimated';

    const usedVal = actual ?? (estimate > 0 ? estimate : null);
    const percentVal = actual !== null && budget > 0 && !exceeded ? (actual / budget * 100) : null;
    const effectiveInputTotal = hasInput ? inputTotal : (prevContext?.input || null);
    const effectiveCached = hasInput ? (cached || 0) : (prevContext?.cached || 0);
    const effectiveUncached = hasInput
      ? (input || 0) + (cacheWrite || 0)
      : (prevContext?.uncachedInput ?? (effectiveInputTotal != null ? Math.max(0, effectiveInputTotal - effectiveCached) : null));
    const cacheHit = computeCacheReadStats({ inputTokens: effectiveUncached, cacheReadTokens: effectiveCached });

    return {
      used: usedVal,
      actual,
      estimate: estimate > 0 ? estimate : null,
      budget: budget > 0 ? budget : null,
      serviceLimit,
      exceeded,
      network,
      error,
      errorClassification: classification,
      estimated: actual === null,
      input: effectiveInputTotal,
      uncachedInput: effectiveUncached,
      cacheWrite: cacheWrite || 0,
      cached: effectiveCached,
      cacheHitRate: cacheHit.cacheReadPct,
      output: output ?? (prevContext?.output ?? null),
      percent: percentVal,
      model,
      modelId,
      modelRaw,
      status,
      speed
    };
  }
  function measure(text, outAcc = null) {
    text = String(text || '');
    const len = text.length;
    let chars = 0, bytes = 0, cjk = 0;
    for (let i = 0; i < len; i++) {
      const c = text.charCodeAt(i);
      if (c <= 127) {
        chars++;
        bytes++;
      } else if (c <= 2047) {
        chars++;
        bytes += 2;
      } else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < len) {
        const c2 = text.charCodeAt(i + 1);
        if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
          i++;
          chars++;
          bytes += 4;
          continue;
        }
        chars++;
        bytes += 3;
      } else {
        chars++;
        bytes += 3;
        if ((c >= 0x2e80 && c <= 0x9fff) || (c >= 0xf900 && c <= 0xfaff)) cjk++;
      }
    }
    if (outAcc) {
      outAcc.chars += chars;
      outAcc.bytes += bytes;
      outAcc.cjk += cjk;
      return outAcc;
    }
    const middle = (chars - cjk) / 4 + cjk * 1.2;
    return { chars, bytes, low: Math.ceil(middle * .7), high: Math.ceil(Math.max(middle * 1.6, bytes / 2)) };
  }
  /**
   * 对上下文组成预览文本执行脱敏与安全截断，屏蔽本地用户目录前缀与敏感凭据
   */
  function sanitizeCompositionPreview(rawText, maxLen = 120) {
    let clean = sanitizeCommandPreview(String(rawText || ''), maxLen * 2);
    if (!clean) return '';
    clean = clean
      .replace(/[A-Za-z]:\\Users\\[^\\\s"'<>]+\\/gi, '~\\')
      .replace(/\/(?:Users|home)\/[^/\s"'<>]+\//gi, '~/');
    if (maxLen > 8 && clean.length > maxLen) {
      return clean.slice(0, maxLen - 1) + '…';
    }
    return clean;
  }

  function add(a, b) { for (const k of ['chars', 'bytes', 'low', 'high']) a[k] += b[k] || 0; return a; }
  const empty = () => ({ chars: 0, bytes: 0, low: 0, high: 0 });
  function analyzeSteps(steps) {
    const groups = { user: empty(), assistant: empty(), thinking: empty(), tools: empty(), summaries: empty() };
    const compositionSubgroups = {
      injections: empty(),
      skills: empty(),
      injectionCount: 0,
      skillCount: 0,
      userCount: 0,
      assistantCount: 0,
      thinkingCount: 0,
      toolCount: 0,
      summaryCount: 0
    };
    const stepCompositionItems = {
      injections: [],
      skills: [],
      summaries: [],
      user: [],
      assistant: [],
      thinking: [],
      tools: []
    };
    const sequentialSlices = [];
    const MAX_COMP_ENTRIES = 200;
    const MAX_SLICE_ENTRIES = 400;
    const MAX_DETAIL_STEPS = 1500;
    const startDetailIdx = steps.length > MAX_DETAIL_STEPS ? steps.length - MAX_DETAIL_STEPS : 0;
    const estPairMid = (m) => {
      if (!m) return 0;
      const l = Number(m.low || 0);
      const h = Number(m.high || 0);
      return (l <= 0 && h <= 0) ? 0 : Math.round((l + h) / 2);
    };
    const countTextLines = (raw) => {
      const s = String(raw || '');
      if (!s) return 0;
      let lines = 1;
      for (let idx = 0; idx < s.length; idx++) {
        if (s.charCodeAt(idx) === 10) lines++;
      }
      return lines;
    };
    const resolveStepStatus = (stepObj) => {
      const stUpper = String(stepObj?.status || stepObj?.metadata?.status || '').trim().toUpperCase();
      if (stepObj?.error || stepObj?.errorMessage || /(?:^|_)(?:ERROR|FAILED|CANCELED|CANCELLED|ABORTED)$/.test(stUpper)) return 'error';
      if (/(?:^|_)(?:RUNNING|PENDING|GENERATING|IN_PROGRESS|STREAMING|QUEUED)$/.test(stUpper)) return 'running';
      return 'ok';
    };
    const resolveSourceTag = (cat, label, rawObj) => {
      if (cat === 'user') return 'user';
      if (cat === 'skills') return 'skill';
      if (cat === 'injections' || cat === 'summaries') return 'host';
      const lbl = String(label || '');
      if (/^mcp[_\-:]/i.test(lbl) || rawObj?.mcp || rawObj?.mcpTool) return 'mcp';
      if (/skill\.md/i.test(String(rawObj?.viewFile?.absolutePathUri || ''))) return 'skill';
      if (cat === 'tools') return 'builtin';
      return 'host';
    };
    const pushCompEntry = (cat, stepIndex, label, measured, previewRaw, extra = {}) => {
      const list = stepCompositionItems[cat];
      if (!list) return;
      const tok = estPairMid(measured);
      if (tok <= 0 && !(measured?.chars > 0)) return;
      const cleanStr = typeof previewRaw === 'string'
        ? previewRaw
        : (previewRaw && typeof previewRaw === 'object' ? JSON.stringify(previewRaw) : String(previewRaw || ''));
      const seqOrder = sequentialSlices.length + 1;
      const entryId = `${cat}-${stepIndex ?? 'na'}-${list.length + 1}`;
      const subKind = extra.subKind || cat;
      const sourceTag = extra.sourceTag || resolveSourceTag(cat, label, extra.rawObj);
      const status = extra.status || 'ok';
      const lineCount = Number.isFinite(Number(extra.lineCount)) ? Number(extra.lineCount) : countTextLines(cleanStr);
      const preview = sanitizeCompositionPreview(cleanStr, 140);
      const fullSnippet = sanitizeCompositionPreview(cleanStr, 2400);
      if (list.length < MAX_COMP_ENTRIES) {
        list.push({
          id: entryId,
          seqOrder,
          stepIndex,
          category: cat,
          subKind,
          sourceTag,
          status,
          lineCount,
          label: String(label || cat),
          tokens: tok,
          chars: Number(measured?.chars || 0),
          preview,
          fullSnippet
        });
      }
      if (sequentialSlices.length < MAX_SLICE_ENTRIES && cat !== 'injections' && cat !== 'skills') {
        sequentialSlices.push({
          id: `slice-${seqOrder}`,
          seqOrder,
          stepIndex,
          category: cat,
          subKind,
          sourceTag,
          status,
          lineCount,
          label: String(label || cat),
          tokens: tok,
          chars: Number(measured?.chars || 0),
          preview,
          fullSnippet
        });
      }
    };
    const media = new Map();
    let userMessages = 0, assistantMessages = 0, latestStepError = null, lastUserAt = -1, lastAssistantAt = -1;
    let checkpointCount = 0, lastCheckpointIndex = -1, lastCheckpointFailed = false, inProgressCheckpointIndex = -1, lastModelStepAt = -1;
    let postCheckpointText = empty();
    let postCheckpointMediaRefs = new Map();
    const skip = new Set(['metadata', 'userConfig', 'lastUserConfig', 'userAgentSpec', 'activeUserState', 'thinkingSignature', 'thumbnail', 'inlineData', 'media', 'modelUsage', 'tokenUsage', 'mendelExperimentIds']);
    // 直接按与原 content+measure 等价的逻辑流式累计 chars/bytes/cjk，避免分配巨型中间拼接字符串
    const toolAcc = { chars: 0, bytes: 0, cjk: 0 };
    function recordPostCheckpointMedia(uriKey) {
      if (lastCheckpointIndex >= 0 && uriKey) {
        postCheckpointMediaRefs.set(uriKey, (postCheckpointMediaRefs.get(uriKey) || 0) + 1);
      }
    }
    function accumulateContent(value, acc) {
      if (typeof value === 'string') { measure(value, acc); return; }
      if (typeof value === 'number' || typeof value === 'boolean') { measure(String(value), acc); return; }
      if (!value) return;
      if (Array.isArray(value)) {
        for (let idx = 0; idx < value.length; idx++) {
          if (idx > 0) { acc.chars += 1; acc.bytes += 1; }
          accumulateContent(value[idx], acc);
        }
        return;
      }
      const keys = Object.keys(value);
      let wrote = false;
      for (let idx = 0; idx < keys.length; idx++) {
        const key = keys[idx];
        if (skip.has(key)) continue;
        if (wrote) { acc.chars += 1; acc.bytes += 1; }
        wrote = true;
        measure(key, acc);
        acc.chars += 2; // ': '
        acc.bytes += 2;
        accumulateContent(value[key], acc);
      }
    }
    function attachments(value, source, withinStep = new Set()) {
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value)) { for (const v of value) attachments(v, source, withinStep); return; }
      if (value.uri && (value.mimeType || value.inlineData !== undefined)) {
        const key = String(value.uri);
        if (!withinStep.has(key)) {
          withinStep.add(key);
          const prior = media.get(key);
          if (prior) prior.references++;
          else media.set(key, { uri: key, name: String(value.description || key.split(/[\\/]/).pop()), mime: String(value.mimeType || ''), references: 1, source });
          recordPostCheckpointMedia(key);
        }
      } else if (value.inlineData && !value.uri) {
        const key = `inline-${media.size}`;
        const rawData = typeof value.inlineData === 'string' ? value.inlineData : (value.inlineData.data || '');
        const mime = String(value.mimeType || value.inlineData.mimeType || '');
        if (!withinStep.has(key)) {
          withinStep.add(key);
          const inlineUri = `inline:${key}`;
          media.set(key, {
            uri: inlineUri,
            inlineData: rawData,
            name: String(value.description || (mime.startsWith('image/') ? '内嵌图像' : '内嵌附件')),
            mime,
            references: 1,
            source
          });
          recordPostCheckpointMedia(inlineUri);
        }
      }
      for (const [key, v] of Object.entries(value)) if (!skip.has(key) || key === 'media') attachments(v, source, withinStep);
    }
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const stepIdx = Number.isInteger(Number(s?.stepIndex ?? s?.idx)) ? Number(s.stepIndex ?? s.idx) : i;
      const allowDetail = i >= startDetailIdx;
      const stepStatus = resolveStepStatus(s);
      if (s.userInput) {
        userMessages++; lastUserAt = i;
        compositionSubgroups.userCount++;
        const u = s.userInput;
        const uText = u.userResponse || (u.items || []).map(item => item.text || '').join('\n');
        const uMeasured = measure(uText);
        add(groups.user, uMeasured);
        if (allowDetail) {
          pushCompEntry('user', stepIdx, `U#${compositionSubgroups.userCount}`, uMeasured, uText, { subKind: 'user', sourceTag: 'user', status: stepStatus });
        }
        if (uText.includes('<SYSTEM_MESSAGE>') || uText.includes('[POST-COMPACT REHYDRATION') || uText.includes('<RULE[') || uText.includes('<CONTEXT_SUMMARY>') || uText.includes('<EXT_CONTEXT_INJECT>') || uText.includes('AGENTS.md')) {
          add(compositionSubgroups.injections, uMeasured);
          compositionSubgroups.injectionCount++;
          if (allowDetail) {
            pushCompEntry('injections', stepIdx, `Inject@${stepIdx}`, uMeasured, uText, { subKind: 'injection', sourceTag: 'host', status: stepStatus });
          }
        }
        if (uText.includes('<skills>') || /SKILL\.md/i.test(uText)) {
          const skillTagMatch = uText.match(/<skills>[\s\S]*?<\/skills>/i);
          const skillMeasured = skillTagMatch ? measure(skillTagMatch[0]) : uMeasured;
          add(compositionSubgroups.skills, skillMeasured);
          compositionSubgroups.skillCount++;
          if (allowDetail) {
            pushCompEntry('skills', stepIdx, `Skill@${stepIdx}`, skillMeasured, skillTagMatch ? skillTagMatch[0] : uText, { subKind: 'skill', sourceTag: 'skill', status: stepStatus });
          }
        }
        if (lastCheckpointIndex >= 0) add(postCheckpointText, uMeasured);
        // Canonical media and item inline previews represent the same upload.
        attachments(u.media?.length ? u.media : u.items, 'user');
      } else if (s.plannerResponse) {
        assistantMessages++; lastAssistantAt = i; lastModelStepAt = i;
        compositionSubgroups.assistantCount++;
        const aRaw = s.plannerResponse.modifiedResponse || s.plannerResponse.response || '';
        const tRaw = s.plannerResponse.thinking || '';
        const aMeasured = measure(aRaw);
        const tMeasured = measure(tRaw);
        add(groups.assistant, aMeasured);
        add(groups.thinking, tMeasured);
        if (tMeasured.chars > 0) {
          compositionSubgroups.thinkingCount++;
          if (allowDetail) {
            pushCompEntry('thinking', stepIdx, `Think#${compositionSubgroups.thinkingCount}`, tMeasured, tRaw, { subKind: 'thinking', sourceTag: 'host', status: stepStatus });
          }
        }
        if (aMeasured.chars > 0 && allowDetail) {
          pushCompEntry('assistant', stepIdx, `A#${compositionSubgroups.assistantCount}`, aMeasured, aRaw, { subKind: 'text', sourceTag: 'host', status: stepStatus });
        }
        if (lastCheckpointIndex >= 0) {
          add(postCheckpointText, aMeasured);
          add(postCheckpointText, tMeasured);
        }
        attachments(s.plannerResponse, 'assistant');
      } else if (s.errorMessage) {
        const e = s.errorMessage.error || {};
        latestStepError = { index: i, text: e.modelErrorMessage || e.shortError || e.fullError || '', id: e.errorId || '' };
      } else if (s.checkpoint) {
        const cp = s.checkpoint;
        const rawStepStatus = String(s.status || s.metadata?.status || '').trim().toUpperCase();
        const isCpInProgress = Boolean(rawStepStatus && /(?:^|_)(?:RUNNING|PENDING|GENERATING|IN_PROGRESS|STREAMING|QUEUED)$/.test(rawStepStatus));
        const isCpStepFailed = Boolean(rawStepStatus && /(?:^|_)(?:ERROR|FAILED|CANCELED|CANCELLED|ABORTED)$/.test(rawStepStatus));
        const cpText = [cp.sessionSummary, cp.codeChangeSummary, cp.userIntent, cp.memorySummary]
          .filter(v => typeof v === 'string' && v.length > 0)
          .join('\n');
        const cpMeasured = measure(cpText);
        add(groups.summaries, cpMeasured);
        if (cpMeasured.chars > 0) {
          compositionSubgroups.summaryCount++;
          if (allowDetail) {
            pushCompEntry('summaries', stepIdx, `Checkpoint@${stepIdx}`, cpMeasured, cpText, { subKind: 'summary', sourceTag: 'host', status: stepStatus });
          }
        }
        if (isCpInProgress) {
          inProgressCheckpointIndex = i;
        } else if (cp.modelSummarizationFailed === true || isCpStepFailed) {
          lastCheckpointFailed = true;
          inProgressCheckpointIndex = -1;
        } else {
          checkpointCount++;
          lastCheckpointIndex = i;
          lastCheckpointFailed = false;
          inProgressCheckpointIndex = -1;
          postCheckpointText = { ...cpMeasured };
          postCheckpointMediaRefs = new Map();
        }
      } else {
        toolAcc.chars = 0; toolAcc.bytes = 0; toolAcc.cjk = 0;
        const stepKeys = Object.keys(s);
        let wroteStep = false;
        const withinToolStep = new Set();
        for (let kIdx = 0; kIdx < stepKeys.length; kIdx++) {
          const k = stepKeys[kIdx];
          if (k === 'type' || k === 'status' || k === 'metadata' || k === 'error') continue;
          if (!skip.has(k)) {
            if (wroteStep) { toolAcc.chars += 1; toolAcc.bytes += 1; }
            wroteStep = true;
            measure(k, toolAcc);
            toolAcc.chars += 2;
            toolAcc.bytes += 2;
            accumulateContent(s[k], toolAcc);
          }
          if (!skip.has(k) || k === 'media') {
            attachments(s[k], 'assistant', withinToolStep);
          }
        }
        if (toolAcc.chars > 0 || toolAcc.bytes > 0) {
          lastModelStepAt = i;
          const middle = (toolAcc.chars - toolAcc.cjk) / 4 + toolAcc.cjk * 1.2;
          const toolMeasured = {
            chars: toolAcc.chars,
            bytes: toolAcc.bytes,
            low: Math.ceil(middle * .7),
            high: Math.ceil(Math.max(middle * 1.6, toolAcc.bytes / 2))
          };
          add(groups.tools, toolMeasured);
          compositionSubgroups.toolCount++;
          const toolNameHint = (Array.isArray(s.tool_calls) && s.tool_calls[0]?.name)
            || (s.runCommand ? 'run_command' : (s.viewFile ? 'read_file' : (s.writeToFile ? 'write_file' : stepKeys.find(k => !['type', 'status', 'metadata', 'error', 'stepIndex', 'idx', 'createdAt', 'timestamp'].includes(k)) || 'tool')));
          let toolRawPreview = '';
          if (Array.isArray(s.tool_calls) && s.tool_calls.length) {
            toolRawPreview = s.tool_calls.map(tc => `${tc.name || toolNameHint}: ${JSON.stringify(tc.args || {})}${tc.output ? `\n-> ${String(tc.output)}` : ''}`).join('\n');
          } else if (typeof s.content === 'string' && s.content.trim()) {
            toolRawPreview = s.content;
          } else if (s.runCommand) {
            toolRawPreview = `run_command: ${s.runCommand.commandLine || s.runCommand.command || ''}${s.runCommand.output ? `\n${s.runCommand.output}` : ''}`;
          } else if (s.viewFile) {
            toolRawPreview = `read_file: ${s.viewFile.absolutePathUri || s.viewFile.path || ''}${s.viewFile.content ? `\n${s.viewFile.content}` : ''}`;
          } else if (s.writeToFile) {
            toolRawPreview = `write_file: ${s.writeToFile.targetFileUri || s.writeToFile.path || ''}`;
          } else {
            toolRawPreview = `${toolNameHint} ${toolAcc.chars} chars`;
          }
          if (allowDetail) {
            pushCompEntry('tools', stepIdx, `${toolNameHint}@${stepIdx}`, toolMeasured, toolRawPreview, {
              subKind: (typeof s.content === 'string' && s.type === 'TOOL_RESULT') ? 'tool_result' : 'tool_call',
              rawObj: s,
              status: stepStatus
            });
          }
          if (lastCheckpointIndex >= 0) add(postCheckpointText, toolMeasured);
          const stepTypeUpper = String(s.type || '').toUpperCase();
          const isExplicitInjection = Boolean(
            s.systemMessage || s.injectSteps || s.injectedSteps || s.contextInject || s.ruleInject || stepTypeUpper === 'SYSTEM_MESSAGE'
          );
          if (isExplicitInjection) {
            add(compositionSubgroups.injections, toolMeasured);
            compositionSubgroups.injectionCount++;
            if (allowDetail) {
              pushCompEntry('injections', stepIdx, `System@${stepIdx}`, toolMeasured, s.systemMessage?.content || s.systemMessage || toolRawPreview || toolNameHint, {
                subKind: 'injection',
                sourceTag: 'host',
                status: stepStatus
              });
            }
          }
          // 识别技能读取/注入工具步骤（如读取 SKILL.md）
          let isSkillStep = false;
          try {
            const rawToolCalls = Array.isArray(s.tool_calls) ? s.tool_calls : [];
            if (rawToolCalls.some(tc => /skill\.md/i.test(String(tc?.args?.Path || tc?.args?.AbsolutePath || tc?.args?.file_path || '')))) {
              isSkillStep = true;
            } else if (s.viewFile?.absolutePathUri && /skill\.md/i.test(String(s.viewFile.absolutePathUri))) {
              isSkillStep = true;
            }
          } catch { }
          if (isSkillStep) {
            add(compositionSubgroups.skills, toolMeasured);
            compositionSubgroups.skillCount++;
            if (allowDetail) {
              pushCompEntry('skills', stepIdx, `SKILL.md@${stepIdx}`, toolMeasured, s.viewFile?.absolutePathUri || toolRawPreview || toolNameHint, {
                subKind: 'skill',
                sourceTag: 'skill',
                status: stepStatus
              });
            }
          }
        }
      }
    }
    const total = Object.values(groups).reduce(add, empty());
    const currentError = latestStepError && latestStepError.index > Math.max(lastUserAt, lastAssistantAt, lastCheckpointIndex)
      ? latestStepError
      : null;
    const postCheckpoint = lastCheckpointIndex >= 0 ? {
      checkpointIndex: lastCheckpointIndex,
      textTotal: postCheckpointText,
      mediaRefs: Object.fromEntries(postCheckpointMediaRefs)
    } : null;
    return {
      groups,
      compositionSubgroups,
      stepCompositionItems,
      sequentialSlices,
      total,
      media: [...media.values()],
      steps: steps.length,
      userMessages,
      assistantMessages,
      lastUserAt,
      lastAssistantAt,
      lastModelStepAt,
      checkpointCount,
      lastCheckpointIndex,
      lastCheckpointFailed,
      inProgressCheckpointIndex,
      postCheckpoint,
      currentError
    };
  }

  /**
   * 汇总会话上下文 9 维组成明细（支持宿主实报与可见内容估算分离、逐步前缀还原、顺序切片、残差标注与脱敏条目列表）
   */
  function buildSessionCompositionBreakdown(session, latestSummary = null, options = {}) {
    const groups = session?.groups || {};
    const sub = session?.compositionSubgroups || {};
    const compEntries = session?.stepCompositionItems || {};
    const estMid = (g) => {
      if (!g) return 0;
      const l = Number(g.low || 0);
      const h = Number(g.high || 0);
      if (l <= 0 && h <= 0) return 0;
      return Math.round((l + h) / 2);
    };
    const parseIntOpt = (v) => (v !== null && v !== undefined && v !== '' && Number.isInteger(Number(v))) ? Number(v) : null;
    const targetStep = parseIntOpt(options.targetStepIndex);
    const compareStep = parseIntOpt(options.compareStepIndex);
    const hasStepItems = Boolean(
      compEntries && Object.values(compEntries).some(arr => Array.isArray(arr) && arr.length > 0)
    );
    const sumEntriesUpTo = (cat, limitStep) => {
      const list = Array.isArray(compEntries?.[cat]) ? compEntries[cat] : [];
      if (limitStep === null) return null;
      const matched = list.filter(e => Number(e.stepIndex) <= limitStep);
      return {
        tokens: matched.reduce((s, e) => s + Number(e.tokens || 0), 0),
        chars: matched.reduce((s, e) => s + Number(e.chars || 0), 0),
        count: matched.length,
        entries: matched
      };
    };

    const definitionsCount = Number(session?.definitionsCount || (groups.definitions?.chars > 0 ? 1 : 0));
    const systemCount = Number(session?.systemCount || (groups.system?.chars > 0 ? 1 : 0));

    const rawDefs = [
      { key: 'system', data: groups.system || empty(), count: systemCount, source: 'host_prompt_sections', overlapped: false },
      { key: 'definitions', data: groups.definitions || empty(), count: definitionsCount, source: 'host_tools_schema', overlapped: false },
      { key: 'injections', data: sub.injections || empty(), count: Number(sub.injectionCount || 0), source: 'transcript_steps', overlapped: true },
      { key: 'skills', data: sub.skills || empty(), count: Number(sub.skillCount || 0), source: 'transcript_steps', overlapped: true },
      { key: 'summaries', data: groups.summaries || empty(), count: Number(sub.summaryCount ?? session?.checkpointCount ?? (groups.summaries?.chars > 0 ? 1 : 0)), source: 'transcript_steps', overlapped: false },
      { key: 'user', data: groups.user || empty(), count: Number(sub.userCount ?? session?.userMessages ?? 0), source: 'transcript_steps', overlapped: false },
      { key: 'assistant', data: groups.assistant || empty(), count: Number(sub.assistantCount ?? session?.assistantMessages ?? 0), source: 'transcript_steps', overlapped: false },
      { key: 'thinking', data: groups.thinking || empty(), count: Number(sub.thinkingCount ?? (groups.thinking?.chars > 0 ? (session?.assistantMessages || 1) : 0)), source: 'transcript_steps', overlapped: false },
      { key: 'tools', data: groups.tools || empty(), count: Number(sub.toolCount ?? (groups.tools?.chars > 0 ? 1 : 0)), source: 'transcript_steps', overlapped: false }
    ];

    const actualTokens = (latestSummary && latestSummary.actual != null && Number.isFinite(Number(latestSummary.actual)))
      ? Number(latestSummary.actual)
      : null;
    const budgetTokens = (latestSummary && latestSummary.budget != null && Number.isFinite(Number(latestSummary.budget)) && Number(latestSummary.budget) > 0)
      ? Number(latestSummary.budget)
      : (Number.isFinite(Number(options.budgetTokens)) && Number(options.budgetTokens) > 0 ? Number(options.budgetTokens) : null);

    let stepBounded = false;
    const items = rawDefs.map(item => {
      const fullMedian = estMid(item.data);
      const allEntries = Array.isArray(compEntries?.[item.key]) ? compEntries[item.key] : [];
      let effectiveMedian = fullMedian;
      let effectiveCount = item.count;
      let effectiveChars = Number(item.data?.chars || 0);
      let effectiveEntries = allEntries;
      let deltaTokens = null;
      let deltaCount = null;
      let deltaItems = null;
      if (targetStep !== null && hasStepItems && item.key !== 'system' && item.key !== 'definitions') {
        const snap = sumEntriesUpTo(item.key, targetStep);
        if (snap) {
          stepBounded = true;
          effectiveMedian = snap.tokens;
          effectiveCount = snap.count;
          effectiveChars = snap.chars;
          effectiveEntries = snap.entries;
          if (compareStep !== null) {
            const baseSnap = sumEntriesUpTo(item.key, compareStep);
            if (baseSnap) {
              deltaTokens = snap.tokens - baseSnap.tokens;
              deltaCount = snap.count - baseSnap.count;
              deltaItems = snap.count - baseSnap.count;
            }
          }
        }
      } else if (compareStep !== null && hasStepItems && item.key !== 'system' && item.key !== 'definitions') {
        const baseSnap = sumEntriesUpTo(item.key, compareStep);
        if (baseSnap) {
          deltaTokens = fullMedian - baseSnap.tokens;
          deltaCount = item.count - baseSnap.count;
          deltaItems = item.count - baseSnap.count;
        }
      }
      return {
        ...item,
        count: effectiveCount,
        median: effectiveMedian,
        low: targetStep !== null && stepBounded && item.key !== 'system' && item.key !== 'definitions'
          ? Math.round(effectiveMedian * 0.7)
          : Number(item.data?.low || 0),
        high: targetStep !== null && stepBounded && item.key !== 'system' && item.key !== 'definitions'
          ? Math.round(effectiveMedian * 1.4)
          : Number(item.data?.high || 0),
        chars: effectiveChars,
        deltaTokens,
        deltaCount,
        deltaItems,
        entries: effectiveEntries
      };
    });

    const estimatedTotalMedian = items
      .filter(it => !it.overlapped)
      .reduce((acc, it) => acc + it.median, 0);
    const estimateExceedsActual = actualTokens !== null && actualTokens > 0 && estimatedTotalMedian > actualTokens;
    // 估算总量超出实报窗口时，估算分类占比严格以估算自身总量为分母，杜绝 1144.1% 跨口径百分比
    const denomForUsed = (actualTokens !== null && actualTokens > 0 && !estimateExceedsActual)
      ? actualTokens
      : estimatedTotalMedian;
    const pctDenomSource = (actualTokens !== null && actualTokens > 0 && !estimateExceedsActual)
      ? 'actual'
      : (estimatedTotalMedian > 0 ? 'estimate' : 'none');
    for (const it of items) {
      it.pct = estimatedTotalMedian > 0 ? Math.round((it.median / estimatedTotalMedian) * 1000) / 10 : 0;
      it.pctOfUsed = denomForUsed > 0 ? Math.round((it.median / denomForUsed) * 1000) / 10 : 0;
      it.pctOfBudget = budgetTokens > 0 ? Math.round((it.median / budgetTokens) * 1000) / 10 : null;
    }
    const unaccountedTokens = (actualTokens !== null && actualTokens > estimatedTotalMedian)
      ? Math.max(0, actualTokens - estimatedTotalMedian)
      : 0;
    const coverageScope = (actualTokens !== null && estimatedTotalMedian === 0)
      ? 'host_only'
      : (estimateExceedsActual
        ? 'estimate_exceeds_actual'
        : ((targetStep !== null && !stepBounded && estimatedTotalMedian > 0)
          ? 'session_approx'
          : (unaccountedTokens > 0 ? 'partial_estimate' : (estimatedTotalMedian > 0 ? 'estimated_visible' : 'unavailable'))));

    const rawSlices = Array.isArray(session?.sequentialSlices) ? session.sequentialSlices : [];
    let sequentialSlices = rawSlices;
    if (targetStep !== null && rawSlices.length) {
      sequentialSlices = rawSlices.filter(sl => sl.stepIndex == null || Number(sl.stepIndex) <= targetStep);
    }
    if (!sequentialSlices.length && items.some(it => Array.isArray(it.entries) && it.entries.length > 0)) {
      const rebuilt = [];
      for (const it of items) {
        if (it.key === 'injections' || it.key === 'skills') continue;
        for (const ent of (it.entries || [])) {
          rebuilt.push({
            id: ent.id || `${it.key}-${rebuilt.length + 1}`,
            seqOrder: ent.seqOrder || (rebuilt.length + 1),
            stepIndex: ent.stepIndex ?? null,
            category: it.key,
            subKind: ent.subKind || it.key,
            sourceTag: ent.sourceTag || 'host',
            status: ent.status || 'ok',
            lineCount: ent.lineCount || 0,
            label: ent.label || it.key,
            tokens: Number(ent.tokens || 0),
            chars: Number(ent.chars || 0),
            preview: ent.preview || '',
            fullSnippet: ent.fullSnippet || ent.preview || ''
          });
        }
      }
      rebuilt.sort((a, b) => (a.seqOrder - b.seqOrder) || ((a.stepIndex ?? 0) - (b.stepIndex ?? 0)));
      sequentialSlices = rebuilt.slice(0, 400);
    }

    return {
      items,
      sequentialSlices,
      estimatedTotalMedian,
      actualTokens,
      budgetTokens,
      unaccountedTokens,
      estimateExceedsActual,
      pctDenomSource,
      usedDenom: denomForUsed,
      diffTokens: (actualTokens !== null && estimatedTotalMedian > 0) ? (actualTokens - estimatedTotalMedian) : null,
      coverageScope,
      stepScope: targetStep !== null ? (stepBounded ? 'step_bounded' : 'session_approx') : 'session_full',
      targetStepIndex: targetStep,
      compareStepIndex: compareStep
    };
  }

  /**
   * 命令行敏感凭据脱敏与单行摘要提取（用于文件/命令活动审计，不暴露明文密钥或 Token）
   */
  function sanitizeCommandPreview(cmdText, maxLen = 160) {
    let clean = String(cmdText || '').replace(/\r?\n+/g, ' ; ').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    clean = clean
      .replace(/((?:--?(?:token|api[-_]?key|secret|password|passwd|auth|bearer|cookie|session|credential|pat)[=\s]+))("[^"]*"|'[^']*'|[^\s;&|]+)/gi, '$1***')
      .replace(/\b([A-Z0-9_]*(?:TOKEN|KEY|SECRET|PASSWORD|PASSWD|COOKIE|AUTH|GCLI_ACCESS_TOKEN|AGY_ACCOUNT)[A-Z0-9_]*)=("[^"]*"|'[^']*'|[^\s;&|]+)/gi, '$1=***')
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 ***')
      .replace(/([?&](?:token|key|secret|password|access_token|auth)=)[^&\s"']+/gi, '$1***')
      .replace(/\b(?:sk|ghp|gho|github_pat|AIza|ya29\.[A-Za-z0-9_-]{8,})[A-Za-z0-9._-]{8,}\b/g, '***');
    if (maxLen > 8 && clean.length > maxLen) {
      return clean.slice(0, maxLen - 1) + '…';
    }
    return clean;
  }

  /**
   * 提取命令行实际主程序名（跳过 cd 前缀、环境变量赋值与常见外壳包装器）
   */
  function extractCommandProgram(cmdText) {
    let s = String(cmdText || '').trim();
    if (!s) return 'unknown';
    s = s.replace(/^\s*(?:cd|Set-Location)\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/i, '');
    s = s.replace(/^\s*(?:set|export)\s+[A-Za-z_][A-Za-z0-9_]*=[^;&|\s]+\s*(?:&&|;)?\s*/i, '');
    s = s.replace(/^\s*(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S+)\s+)+/, '');
    s = s.replace(/^\s*&\s*/, '').trim();
    const firstMatch = s.match(/^(?:"([^"]+)"|'([^']+)'|([^\s;&|()]+))/);
    let token = (firstMatch && (firstMatch[1] || firstMatch[2] || firstMatch[3])) || '';
    if (!token) return 'unknown';
    token = token.split(/[\\/]/).pop() || token;
    token = token.replace(/\.(?:exe|cmd|bat|ps1)$/i, '');
    const lower = token.toLowerCase();
    if (['env', 'sudo', 'command', 'exec', 'nohup', 'time'].includes(lower)) {
      const rest = s.slice(firstMatch[0].length).trim();
      if (rest) return extractCommandProgram(rest);
    }
    return token || 'unknown';
  }

  /**
   * 提取单条 CortexStepGeneratorMetadata 关联的最大步序号；缺失时返回 -1
   */
  function extractGeneratorMaxStep(metadata) {
    if (!metadata || typeof metadata !== 'object') return -1;
    let maxStep = -1;
    if (Array.isArray(metadata.stepIndices)) {
      for (const raw of metadata.stepIndices) {
        const n = Number(raw);
        if (Number.isInteger(n) && n >= 0 && n > maxStep) maxStep = n;
      }
    }
    for (const cand of [metadata.stepIndex, metadata.step_index, metadata.chatModel?.chatStartMetadata?.startStepIndex]) {
      if (cand !== undefined && cand !== null && cand !== '') {
        const n = Number(cand);
        if (Number.isInteger(n) && n >= 0 && n > maxStep) maxStep = n;
      }
    }
    return maxStep;
  }

  /**
   * 判定会话最新成功的压缩检查点是否晚于（或恰好对应）最近一次模型调用，
   * 即当前是否处于“已完成压缩、尚未产生压缩后新对话实测账单”状态。
   */
  function isCheckpointNewerThanGenerator(session, latestGeneratorMeta = null, summarizedLatest = null) {
    const cpIdx = Number.isInteger(session?.lastCheckpointIndex) ? session.lastCheckpointIndex : -1;
    if (cpIdx < 0) return false;
    if (!latestGeneratorMeta) return true;
    const genMaxStep = extractGeneratorMaxStep(latestGeneratorMeta);
    if (genMaxStep >= 0) {
      if (genMaxStep <= cpIdx) return true;
      // 步序已越过检查点，但新推理尚在流式首包前（无实测 actual 且无错误）时暂保压缩态防闪烁
      const hasPostCompactOutcome = Boolean(
        summarizedLatest && (summarizedLatest.actual !== null || Boolean(summarizedLatest.error))
      );
      return !hasPostCompactOutcome;
    }
    // 元数据未携带 stepIndices 时，回退核对轨迹中检查点之后是否出现过任何模型响应或工具步骤
    const lastModelStep = Number.isInteger(session?.lastModelStepAt)
      ? session.lastModelStepAt
      : (Number.isInteger(session?.lastAssistantAt) ? session.lastAssistantAt : -1);
    return lastModelStep <= cpIdx;
  }

  /**
   * 构建压缩后（Post-Compact）上下文窗口状态快照：
   * - 优先采信宿主当前步序对应的 ContextWindowUsage.estimatedTokensUsed；
   * - 本地兜底采用 [system + definitions + 最新 checkpoint 摘要 + 检查点后步骤与附件] 的区间中位值；
   * - actual 严格保持 null（不冒充服务端返回账单），同时提供 postCompactEstimate 与 percent 驱动圆环回落。
   */
  function buildPostCompactSummary(options = {}) {
    const session = options.session || null;
    const prev = options.previousLatest || null;
    const hCwu = options.hostContextWindowUsage || null;
    const cpIdx = Number.isInteger(session?.lastCheckpointIndex) ? session.lastCheckpointIndex : -1;

    let activeRange = null;
    if (session?.postCompactActiveTotal) {
      activeRange = { ...session.postCompactActiveTotal };
    } else if (session?.postCheckpoint?.textTotal) {
      activeRange = add(
        add(
          add({ ...session.postCheckpoint.textTotal }, options.postCheckpointAttachmentTotal || empty()),
          options.system || session?.groups?.system || empty()
        ),
        options.definitions || session?.groups?.definitions || empty()
      );
    }

    let localMidpoint = null;
    if (activeRange) {
      const low = Number(activeRange.low) || 0;
      const high = Number(activeRange.high) || 0;
      const mid = Math.round((low + high) / 2);
      if (Number.isFinite(mid) && mid > 0) localMidpoint = mid;
    }

    const prevBaselineTokens = (() => {
      const cands = [options.beforeTokens, prev?.actual, (!prev?.compacted ? prev?.used : null)];
      for (const c of cands) {
        const n = number(c);
        if (n !== null && n > 0) return n;
      }
      return null;
    })();

    const rawHostUsed = number(hCwu?.estimatedTokensUsed ?? hCwu?.estimated_tokens_used);
    const hostUsed = rawHostUsed === null ? null : Math.round(rawHostUsed);
    const hostStep = Number.isInteger(Number(hCwu?.lastStepIndex ?? hCwu?.last_step_index))
      ? Number(hCwu.lastStepIndex ?? hCwu.last_step_index)
      : -1;
    const hostAfterCompact = Boolean(hCwu?.estimatedAfterCompaction ?? hCwu?.estimated_after_compaction);
    const hostUsedImplausible = Boolean(
      hostUsed !== null
      && prevBaselineTokens !== null
      && hostUsed >= prevBaselineTokens
    );
    const canUseHostUsage = hostUsed !== null && hostUsed > 0 && !hostUsedImplausible && (
      hostAfterCompact || (cpIdx >= 0 && hostStep >= cpIdx)
    );

    const estimatedUsed = canUseHostUsage ? hostUsed : localMidpoint;
    const estimateSource = canUseHostUsage
      ? 'host_context_window_usage'
      : (localMidpoint !== null ? 'local_post_checkpoint_midpoint' : 'unknown');

    const hostBudget = number(hCwu?.maxContextTokens ?? hCwu?.max_context_tokens);
    const budget = (hostBudget && hostBudget > 0)
      ? hostBudget
      : ((prev?.budget && prev.budget > 0)
        ? prev.budget
        : (number(options.defaultBudgetFallback) > 0 ? number(options.defaultBudgetFallback) : null));

    const percentVal = (estimatedUsed !== null && budget && budget > 0)
      ? (estimatedUsed / budget * 100)
      : null;

    const effectiveCpIdx = Math.max(cpIdx, hostAfterCompact ? hostStep : -1);
    const resolvedCpIndex = effectiveCpIdx >= 0 ? effectiveCpIdx : null;
    const resolvedCpCount = Number(session?.checkpointCount) > 0
      ? Number(session.checkpointCount) + (cpIdx >= 0 && hostAfterCompact && hostStep > cpIdx ? 1 : 0)
      : (hostAfterCompact || resolvedCpIndex !== null ? 1 : 0);

    return {
      used: estimatedUsed,
      actual: null,
      estimate: estimatedUsed,
      postCompactEstimate: estimatedUsed,
      postCompactRange: activeRange,
      postCompactSource: estimateSource,
      hostEstimateRejected: hostUsedImplausible,
      compacted: true,
      checkpointIndex: resolvedCpIndex,
      checkpointCount: resolvedCpCount,
      budget: budget && budget > 0 ? budget : null,
      serviceLimit: null,
      exceeded: false,
      network: false,
      error: '',
      errorClassification: { kind: 'none' },
      estimated: true,
      input: null,
      cached: 0,
      output: null,
      percent: percentVal,
      model: prev?.model || '',
      modelId: prev?.modelId || null,
      modelRaw: prev?.modelRaw || '',
      status: 'compacted',
      speed: prev?.speed || null
    };
  }

  /**
   * 从会话步骤与模型调用记录中识别五类上下文变化事件及变化前后 Token：
   * - compaction: 上下文压缩（成功 checkpoint）
   * - prune: 裁剪上下文（显式 prune 步骤或无检查点时的上下文显著缩水）
   * - inject: 上下文注入（systemMessage / injectSteps / Post-Compact 恢复 / 大块文件附件）
   * - model: 主会话模型切换
   * - mode: 规划/执行模式或思考档位切换
   */
  function detectContextChangeEvents(steps = [], calls = [], options = {}) {
    const safeSteps = Array.isArray(steps) ? steps : [];
    const validStepInt = (v) => (v !== null && v !== undefined && v !== '' && Number.isInteger(Number(v))) ? Number(v) : null;
    const safeCalls = (Array.isArray(calls) ? calls : [])
      .filter(c => c && typeof c === 'object' && c.agentRole !== 'subagent')
      .slice()
      .sort((a, b) => {
        const sa = validStepInt(a.stepIndex) ?? Number.MAX_SAFE_INTEGER;
        const sb = validStepInt(b.stepIndex) ?? Number.MAX_SAFE_INTEGER;
        if (sa !== sb) return sa - sb;
        return (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0);
      });

    const getCallContextTokens = (call) => {
      if (!call || typeof call !== 'object') return null;
      if (call.error || readFailureOutcome(call) || hasStreamingMarker(call)) return null;
      const actual = readNonNegativeCount(call.contextActualTokens);
      if (actual !== null && actual > 0) return actual;
      const explicitTotalIn = number(call.totalInputTokens);
      if (explicitTotalIn !== null && explicitTotalIn > 0) return Math.round(explicitTotalIn);
      const fresh = readNonNegativeCount(call.inputTokens ?? call.input_tokens) || 0;
      const cacheWrite = readNonNegativeCount(
        call.cacheCreationInputTokens
        ?? call.cache_creation_input_tokens
        ?? call.cache_creation_tokens
        ?? call.cacheWriteTokens
        ?? call.cacheWriteInputTokens
        ?? call.cacheCreationTokens
      ) || 0;
      const cacheRead = readNonNegativeCount(call.cacheReadTokens ?? call.cacheTokens ?? call.cache_read_tokens) || 0;
      const out = readNonNegativeCount(call.outputTokens ?? call.output_tokens) || 0;
      const inputSum = fresh + cacheWrite + cacheRead;
      if (inputSum > 0) return inputSum + out;
      const tot = number(call.totalTokens);
      if (tot !== null && tot > 0) return Math.round(tot);
      return out > 0 ? out : null;
    };

    const midpointTokens = (m) => {
      if (!m || !m.chars) return 0;
      const low = Number(m.low) || 0;
      const high = Number(m.high) || 0;
      const mid = Math.round((low + high) / 2);
      return mid > 0 ? mid : 1;
    };

    const findNextCallAtOrAfter = (stepIdx, tsMs = null) => {
      for (const c of safeCalls) {
        if (getCallContextTokens(c) === null) continue;
        const cs = validStepInt(c.stepIndex);
        if (cs !== null && stepIdx >= 0 && cs > stepIdx) return c;
        if (cs === null && tsMs && Number(c.timestamp) > tsMs) return c;
      }
      return null;
    };

    const findLastCallBefore = (stepIdx, tsMs = null) => {
      let last = null;
      for (const c of safeCalls) {
        if (getCallContextTokens(c) === null) continue;
        const cs = validStepInt(c.stepIndex);
        if (cs !== null && stepIdx >= 0 && cs < stepIdx) {
          last = c;
        } else if (cs === null && tsMs && Number(c.timestamp) < tsMs) {
          last = c;
        }
      }
      return last;
    };

    const events = [];
    let runningEstTokens = 0;
    let lastKnownTokens = null;
    let cpOrdinal = 0;
    const recordedSteps = new Set();

    for (let i = 0; i < safeSteps.length; i++) {
      const s = safeSteps[i];
      if (!s || typeof s !== 'object') continue;
      const stepIdx = Number.isInteger(Number(s.stepIndex ?? s.idx)) ? Number(s.stepIndex ?? s.idx) : i;
      const stepTs = parseTimestampMs(s.timestamp || s.createdAt || s.metadata?.createdAt) || null;
      const callBefore = findLastCallBefore(stepIdx, stepTs);
      const callBeforeTok = getCallContextTokens(callBefore);
      const baselineTok = callBeforeTok !== null ? callBeforeTok : (lastKnownTokens !== null ? lastKnownTokens : (runningEstTokens > 0 ? runningEstTokens : null));

      if (s.checkpoint) {
        const cp = s.checkpoint;
        const rawSt = String(s.status || s.metadata?.status || '').trim().toUpperCase();
        const isRunning = Boolean(rawSt && /(?:^|_)(?:RUNNING|PENDING|GENERATING|IN_PROGRESS|STREAMING|QUEUED)$/.test(rawSt));
        const isFailed = Boolean(rawSt && /(?:^|_)(?:ERROR|FAILED|CANCELED|CANCELLED|ABORTED)$/.test(rawSt));
        const cpText = [cp.sessionSummary, cp.codeChangeSummary, cp.userIntent, cp.memorySummary]
          .filter(v => typeof v === 'string' && v.length > 0)
          .join('\n');
        const cpMid = midpointTokens(measure(cpText));
        if (!isRunning && !isFailed && cp.modelSummarizationFailed !== true) {
          cpOrdinal++;
          const nextCall = findNextCallAtOrAfter(stepIdx, stepTs);
          const nextTok = getCallContextTokens(nextCall);
          const afterTok = nextTok !== null ? nextTok : cpMid;
          const beforeTok = baselineTok !== null ? baselineTok : (runningEstTokens > 0 ? runningEstTokens : null);
          events.push({
            id: `ev-compaction-${stepIdx}`,
            type: 'compaction',
            source: 'step_checkpoint',
            callId: nextCall?.callId || callBefore?.callId || null,
            stepIndex: stepIdx,
            timestamp: stepTs,
            beforeTokens: beforeTok,
            afterTokens: afterTok,
            deltaTokens: beforeTok !== null && afterTok !== null ? afterTok - beforeTok : null,
            checkpointIndex: stepIdx,
            checkpointCount: cpOrdinal,
            detail: `#${stepIdx}`
          });
          runningEstTokens = afterTok;
          lastKnownTokens = afterTok;
          recordedSteps.add(`compaction:${stepIdx}`);
        }
        continue;
      }

      if (s.prune || s.contextPrune || s.pruneContext || s.contextPruned) {
        const pruneObj = s.prune || s.contextPrune || s.pruneContext || s.contextPruned || {};
        const bTok = number(pruneObj.beforeTokens) ?? baselineTok;
        const aTok = number(pruneObj.afterTokens) ?? (findNextCallAtOrAfter(stepIdx, stepTs) ? getCallContextTokens(findNextCallAtOrAfter(stepIdx, stepTs)) : null);
        events.push({
          id: `ev-prune-${stepIdx}`,
          type: 'prune',
          source: 'step_prune',
          callId: callBefore?.callId || null,
          stepIndex: stepIdx,
          timestamp: stepTs,
          beforeTokens: bTok,
          afterTokens: aTok,
          deltaTokens: bTok !== null && aTok !== null ? aTok - bTok : null,
          detail: pruneObj.reason || ''
        });
        if (aTok !== null) {
          runningEstTokens = aTok;
          lastKnownTokens = aTok;
        }
        recordedSteps.add(`prune:${stepIdx}`);
        continue;
      }

      const injectSource = s.systemMessage || s.injectSteps || s.injectedSteps || s.contextInject || s.ruleInject;
      if (injectSource) {
        const injectText = typeof injectSource === 'string'
          ? injectSource
          : JSON.stringify(injectSource);
        const injTok = midpointTokens(measure(injectText));
        const bTok = baselineTok !== null ? baselineTok : 0;
        const aTok = bTok + injTok;
        events.push({
          id: `ev-inject-${stepIdx}`,
          type: 'inject',
          source: 'step_inject',
          callId: findNextCallAtOrAfter(stepIdx, stepTs)?.callId || callBefore?.callId || null,
          stepIndex: stepIdx,
          timestamp: stepTs,
          beforeTokens: bTok,
          afterTokens: aTok,
          deltaTokens: injTok,
          detail: injectText.includes('POST-COMPACT REHYDRATION')
            ? 'post-compact-rehydrate'
            : (injectText.includes('[进度轻推]') || injectText.includes('[ANTI-SILENCE NUDGE]') ? 'silent-turn-nudge' : '')
        });
        runningEstTokens = aTok;
        lastKnownTokens = aTok;
        recordedSteps.add(`inject:${stepIdx}`);
        continue;
      }

      if (s.userInput) {
        const u = s.userInput;
        const rawText = String(u.userResponse || (u.items || []).map(it => it.text || '').join('\n') || '');
        const uTok = midpointTokens(measure(rawText));
        const mediaList = Array.isArray(u.media) ? u.media : [];
        const hasRehydrateTag = rawText.includes('[POST-COMPACT REHYDRATION') || rawText.includes('<EXT_CONTEXT_INJECT>');
        if (hasRehydrateTag || mediaList.length > 0) {
          const mediaBytes = mediaList.reduce((acc, m) => acc + (Number(m?.bytes || m?.sizeBytes || 0) || (typeof m?.inlineData === 'string' ? m.inlineData.length : 0)), 0);
          const mediaTok = hasRehydrateTag ? uTok : Math.max(mediaList.length * 250, Math.round(mediaBytes / 4));
          const bTok = baselineTok !== null ? baselineTok : 0;
          const aTok = bTok + mediaTok;
          events.push({
            id: `ev-inject-${stepIdx}`,
            type: 'inject',
            source: 'step_user_media',
            callId: findNextCallAtOrAfter(stepIdx, stepTs)?.callId || callBefore?.callId || null,
            stepIndex: stepIdx,
            timestamp: stepTs,
            beforeTokens: bTok,
            afterTokens: aTok,
            deltaTokens: mediaTok,
            detail: hasRehydrateTag ? 'rehydrate' : (mediaList[0]?.description || mediaList[0]?.uri || `${mediaList.length} file(s)`)
          });
          recordedSteps.add(`inject:${stepIdx}`);
        }
        runningEstTokens += uTok;
        if (lastKnownTokens !== null) lastKnownTokens += uTok;
      } else if (s.plannerResponse) {
        const pTok = midpointTokens(measure((s.plannerResponse.modifiedResponse || s.plannerResponse.response || '') + (s.plannerResponse.thinking || '')));
        runningEstTokens += pTok;
        if (lastKnownTokens !== null) lastKnownTokens += pTok;
      } else if (s.modeChange || s.agentModeChange || s.planningModeChange) {
        const mc = s.modeChange || s.agentModeChange || s.planningModeChange || {};
        events.push({
          id: `ev-mode-${stepIdx}`,
          type: 'mode',
          source: 'step_mode',
          callId: findNextCallAtOrAfter(stepIdx, stepTs)?.callId || callBefore?.callId || null,
          stepIndex: stepIdx,
          timestamp: stepTs,
          beforeTokens: baselineTok,
          afterTokens: baselineTok,
          deltaTokens: 0,
          modeFrom: String(mc.from || mc.previousMode || ''),
          modeTo: String(mc.to || mc.nextMode || mc.mode || ''),
          detail: `${mc.from || '?'} -> ${mc.to || mc.mode || '?'}`
        });
        recordedSteps.add(`mode:${stepIdx}`);
      } else if (s.modelChange) {
        const modc = s.modelChange || {};
        events.push({
          id: `ev-model-${stepIdx}`,
          type: 'model',
          source: 'step_model',
          callId: findNextCallAtOrAfter(stepIdx, stepTs)?.callId || callBefore?.callId || null,
          stepIndex: stepIdx,
          timestamp: stepTs,
          beforeTokens: baselineTok,
          afterTokens: baselineTok,
          deltaTokens: 0,
          modelFrom: String(modc.from || modc.previousModel || ''),
          modelTo: String(modc.to || modc.nextModel || modc.model || ''),
          detail: `${modc.from || '?'} -> ${modc.to || modc.model || '?'}`
        });
        recordedSteps.add(`model:${stepIdx}`);
      } else if (s.errorMessage || s.error || /(?:^|_)(?:ERROR|FAILED|CANCELED|CANCELLED|ABORTED)$/.test(String(s.status || s.metadata?.status || '').trim().toUpperCase())) {
        const eObj = s.errorMessage?.error || s.error || {};
        const errText = typeof eObj === 'string' ? eObj : (eObj.modelErrorMessage || eObj.shortError || eObj.fullError || s.status || 'aborted');
        events.push({
          id: `ev-error-${stepIdx}`,
          type: 'error',
          source: 'step_error',
          callId: callBefore?.callId || null,
          stepIndex: stepIdx,
          timestamp: stepTs,
          beforeTokens: baselineTok,
          afterTokens: baselineTok,
          deltaTokens: 0,
          detail: sanitizeCompositionPreview(errText, 90)
        });
        recordedSteps.add(`error:${stepIdx}`);
      } else {
        const sTok = midpointTokens(measure(JSON.stringify(s)));
        runningEstTokens += sTok;
      }
    }

    // 遍历主调用流检测：model 切换、mode（如 effort/模式）切换、异常中断；无压缩或剪枝证据时的显著降幅记为 unknown_drop 避免误判
    const checkpointSteps = new Set(events.filter(e => e.type === 'compaction').map(e => e.stepIndex));
    const explicitPruneSteps = new Set(events.filter(e => e.type === 'prune').map(e => e.stepIndex));
    let prevCall = null;
    for (const c of safeCalls) {
      const cStep = Number.isInteger(Number(c.stepIndex)) ? Number(c.stepIndex) : -1;
      const cTs = Number(c.timestamp) || null;
      const cModelKey = String(c.modelExactId || c.modelRaw || c.modelLabel || '').trim();
      const cModelLabel = String(c.modelLabel || c.modelExactId || c.modelRaw || '').trim();
      const cEffortOrMode = String(c.agentMode || c.mode || c.effort || '').trim();
      const cTok = getCallContextTokens(c);

      if (c.error || c.outcomeStatus === 'failed') {
        const evKey = `error:${cStep >= 0 ? cStep : c.callId}`;
        if (!recordedSteps.has(evKey)) {
          recordedSteps.add(evKey);
          events.push({
            id: `ev-error-${cStep >= 0 ? cStep : c.callId}`,
            type: 'error',
            source: 'call_sequence',
            callId: c.callId || null,
            stepIndex: cStep,
            timestamp: cTs,
            beforeTokens: cTok,
            afterTokens: cTok,
            deltaTokens: 0,
            detail: sanitizeCompositionPreview(c.error || 'failed', 90)
          });
        }
      }

      if (prevCall) {
        const prevStep = Number.isInteger(Number(prevCall.stepIndex)) ? Number(prevCall.stepIndex) : -1;
        const prevTok = getCallContextTokens(prevCall);
        const crossedCp = Array.from(checkpointSteps).some(cpS => cpS >= prevStep && (cStep < 0 || cpS <= cStep));
        const crossedPrune = Array.from(explicitPruneSteps).some(pS => pS >= prevStep && (cStep < 0 || pS <= cStep));

        const prevModelKey = String(prevCall.modelExactId || prevCall.modelRaw || prevCall.modelLabel || '').trim();
        const prevModelLabel = String(prevCall.modelLabel || prevCall.modelExactId || prevCall.modelRaw || '').trim();
        if (cModelKey && prevModelKey && cModelKey.toLowerCase() !== prevModelKey.toLowerCase()) {
          const evKey = `model:${cStep >= 0 ? cStep : c.callId}`;
          if (!recordedSteps.has(evKey)) {
            recordedSteps.add(evKey);
            events.push({
              id: `ev-model-${cStep >= 0 ? cStep : c.callId}`,
              type: 'model',
              source: 'call_sequence',
              callId: c.callId || null,
              stepIndex: cStep,
              timestamp: cTs,
              beforeTokens: prevTok,
              afterTokens: cTok,
              deltaTokens: (prevTok !== null && cTok !== null) ? cTok - prevTok : null,
              modelFrom: prevModelLabel || prevModelKey,
              modelTo: cModelLabel || cModelKey,
              detail: `${prevModelLabel || prevModelKey} → ${cModelLabel || cModelKey}`
            });
          }
        }

        const prevMode = String(prevCall.agentMode || prevCall.mode || prevCall.effort || '').trim();
        if (cEffortOrMode && prevMode && cEffortOrMode.toLowerCase() !== prevMode.toLowerCase()) {
          const evKey = `mode:${cStep >= 0 ? cStep : c.callId}`;
          if (!recordedSteps.has(evKey)) {
            recordedSteps.add(evKey);
            events.push({
              id: `ev-mode-${cStep >= 0 ? cStep : c.callId}`,
              type: 'mode',
              source: 'call_sequence',
              callId: c.callId || null,
              stepIndex: cStep,
              timestamp: cTs,
              beforeTokens: prevTok,
              afterTokens: cTok,
              deltaTokens: (prevTok !== null && cTok !== null) ? cTok - prevTok : null,
              modeFrom: prevMode,
              modeTo: cEffortOrMode,
              detail: `${prevMode} → ${cEffortOrMode}`
            });
          }
        }

        if (!crossedCp && !crossedPrune && prevTok !== null && cTok !== null && prevTok >= 8000 && cTok < prevTok * 0.72) {
          const evKey = `unknown-drop:${cStep >= 0 ? cStep : c.callId}`;
          if (!recordedSteps.has(evKey)) {
            recordedSteps.add(evKey);
            events.push({
              id: `ev-unknown-drop-${cStep >= 0 ? cStep : c.callId}`,
              type: 'unknown_drop',
              source: 'call_sequence',
              callId: c.callId || null,
              stepIndex: cStep,
              timestamp: cTs,
              beforeTokens: prevTok,
              afterTokens: cTok,
              deltaTokens: cTok - prevTok,
              detail: 'context_drop_unknown'
            });
          }
        }
      }
      prevCall = c;
    }

    const optTurns = Array.isArray(options.turns) ? options.turns : [];
    const resolveTurnNum = (stepIdx, tsMs) => {
      let matched = null;
      for (const t of optTurns) {
        if (!t) continue;
        if (stepIdx >= 0 && t.stepIndex != null && Number(t.stepIndex) <= stepIdx) {
          matched = t.turnIndex;
        } else if (tsMs && t.timestamp && Number(t.timestamp) <= tsMs + 2000) {
          matched = t.turnIndex;
        }
      }
      return matched;
    };
    for (const ev of events) {
      if (ev.turnIndex == null) {
        ev.turnIndex = resolveTurnNum(Number(ev.stepIndex ?? -1), ev.timestamp);
      }
    }

    events.sort((a, b) => {
      const sa = Number.isInteger(a.stepIndex) && a.stepIndex >= 0 ? a.stepIndex : Number.MAX_SAFE_INTEGER;
      const sb = Number.isInteger(b.stepIndex) && b.stepIndex >= 0 ? b.stepIndex : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return (a.timestamp || 0) - (b.timestamp || 0);
    });
    return events.length > 400 ? events.slice(-400) : events;
  }

  /**
   * 构建全链路会话执行轨迹与多轨横向甘特时间轴数据（严格基于本地真实步骤与调用，设步骤 <= 1500 防膨胀）
   */
  function buildExecutionTrace(steps = [], calls = [], options = {}) {
    const safeSteps = Array.isArray(steps) ? steps.slice(-1500) : [];
    const safeCalls = Array.isArray(calls) ? calls.slice() : [];
    const turns = Array.isArray(options.turns) ? options.turns : [];
    const toolEntries = Array.isArray(options.toolEntries) ? options.toolEntries : [];

    const resolveTurn = (stepIdx, tsMs) => {
      let matched = null;
      for (const t of turns) {
        if (!t) continue;
        if (stepIdx != null && t.stepIndex != null && Number(t.stepIndex) <= stepIdx) {
          matched = t.turnIndex;
        } else if (tsMs && t.timestamp && Number(t.timestamp) <= tsMs + 2000) {
          matched = t.turnIndex;
        }
      }
      return matched;
    };

    const callByStep = new Map();
    for (const c of safeCalls) {
      if (!c || c.stepIndex == null) continue;
      const sk = Number(c.stepIndex);
      if (!callByStep.has(sk)) callByStep.set(sk, []);
      callByStep.get(sk).push(c);
    }

    const nodes = [];
    const stepQuickSummaries = [];
    let currentUserIntent = '';

    for (let i = 0; i < safeSteps.length; i++) {
      const s = safeSteps[i];
      if (!s || typeof s !== 'object') continue;
      const stepIdx = Number.isInteger(Number(s.stepIndex ?? s.idx)) ? Number(s.stepIndex ?? s.idx) : i;
      const endMs = parseTimestampMs(s.timestamp || s.createdAt || s.metadata?.createdAt) || null;
      const stepCalls = callByStep.get(stepIdx) || [];
      const firstCall = stepCalls[0] || null;
      const turnIndex = resolveTurn(stepIdx, endMs || firstCall?.timestamp || null);
      const rawStatus = String(s.status || s.metadata?.status || '').trim().toUpperCase();
      const isErr = Boolean(s.error || s.errorMessage || /(?:^|_)(?:ERROR|FAILED|CANCELED|CANCELLED|ABORTED)$/.test(rawStatus));
      const isRun = /(?:^|_)(?:RUNNING|PENDING|GENERATING|IN_PROGRESS|STREAMING|QUEUED)$/.test(rawStatus);
      const status = isErr ? 'error' : (isRun ? 'running' : 'ok');

      if (s.userInput) {
        const uText = String(s.userInput.userResponse || (s.userInput.items || []).map(it => it?.text || '').join('\n') || '');
        const cleanIntent = sanitizeCompositionPreview(uText, 96);
        currentUserIntent = cleanIntent;
        const hasInject = uText.includes('<SYSTEM_MESSAGE>') || uText.includes('[POST-COMPACT REHYDRATION') || uText.includes('<RULE[') || uText.includes('<CONTEXT_SUMMARY>');
        const estTok = Math.round(measure(uText).low * 1.2);
        nodes.push({
          id: `trace-u-${stepIdx}-${nodes.length}`,
          stepIndex: stepIdx,
          turnIndex,
          category: hasInject ? 'injection' : 'user',
          subKind: hasInject ? 'injection' : 'user',
          label: hasInject ? '上下文注入' : '用户输入',
          summary: cleanIntent || '用户消息',
          detail: sanitizeCompositionPreview(uText, 2200),
          argsSummary: '',
          outputSummary: '',
          status,
          startMs: endMs,
          endMs,
          durationSec: 0,
          tokens: estTok,
          modelLabel: '',
          agentRole: 'main'
        });
        stepQuickSummaries.push({
          stepIndex: stepIdx,
          turnIndex,
          intent: cleanIntent || '发起对话轮次',
          loaded: hasInject ? '系统规则 / 上下文恢复注入' : (Array.isArray(s.userInput.media) && s.userInput.media.length ? `附件 ${s.userInput.media.length} 项` : '用户提示词'),
          action: '提交上下文至模型'
        });
      } else if (s.plannerResponse) {
        const aText = String(s.plannerResponse.modifiedResponse || s.plannerResponse.response || '');
        const tText = String(s.plannerResponse.thinking || '');
        const durSec = firstCall?.durationSec ?? ((firstCall?.ttftSec || 0) + (firstCall?.streamingSec || 0)) ?? null;
        const totalTok = firstCall?.totalTokens ?? (aText.length + tText.length > 0 ? Math.round(measure(aText + tText).low * 1.2) : 0);
        const callEndMs = firstCall?.timestamp || endMs || null;
        const callStartMs = (callEndMs && durSec && durSec > 0) ? Math.max(0, callEndMs - Math.round(durSec * 1000)) : callEndMs;
        if (tText) {
          nodes.push({
            id: `trace-think-${stepIdx}-${nodes.length}`,
            stepIndex: stepIdx,
            turnIndex,
            category: 'thinking',
            subKind: 'thinking',
            label: '模型思考',
            summary: sanitizeCompositionPreview(tText, 96),
            detail: sanitizeCompositionPreview(tText, 2200),
            argsSummary: '',
            outputSummary: '',
            status,
            startMs: callStartMs,
            endMs: firstCall?.ttftSec && callStartMs ? callStartMs + Math.round(firstCall.ttftSec * 1000) : callStartMs,
            durationSec: firstCall?.ttftSec != null ? Number(firstCall.ttftSec) : 0,
            tokens: Number(firstCall?.thinkingTokens || measure(tText).low || 0),
            modelLabel: firstCall?.modelLabel || firstCall?.model || '',
            agentRole: firstCall?.agentRole || 'main'
          });
        }
        nodes.push({
          id: `trace-asst-${stepIdx}-${nodes.length}`,
          stepIndex: stepIdx,
          turnIndex,
          category: 'assistant',
          subKind: 'assistant',
          label: '助手输出',
          summary: sanitizeCompositionPreview(aText, 96) || (firstCall ? `${firstCall.modelLabel || firstCall.model || 'Model'} 响应` : '模型响应'),
          detail: sanitizeCompositionPreview(aText, 2200),
          argsSummary: '',
          outputSummary: '',
          status,
          startMs: callStartMs,
          endMs: callEndMs,
          durationSec: durSec != null ? Number(Number(durSec).toFixed(2)) : 0,
          tokens: totalTok,
          modelLabel: firstCall?.modelLabel || firstCall?.model || '',
          agentRole: firstCall?.agentRole || 'main'
        });
        stepQuickSummaries.push({
          stepIndex: stepIdx,
          turnIndex,
          intent: currentUserIntent || '推理生成',
          loaded: tText ? `思考 ${Math.round(measure(tText).low * 1.2)} tok` : '无外显思考',
          action: sanitizeCompositionPreview(aText, 84) || '生成模型回复'
        });
      } else if (s.checkpoint) {
        const cp = s.checkpoint;
        const cpTxt = [cp.userIntent, cp.sessionSummary, cp.codeChangeSummary].filter(Boolean).join(' · ');
        nodes.push({
          id: `trace-cp-${stepIdx}-${nodes.length}`,
          stepIndex: stepIdx,
          turnIndex,
          category: 'system',
          subKind: 'compaction',
          label: '压缩检查点',
          summary: sanitizeCompositionPreview(cpTxt, 96) || `压缩检查点 S${stepIdx}`,
          detail: sanitizeCompositionPreview(cpTxt, 2200),
          argsSummary: '',
          outputSummary: '',
          status,
          startMs: endMs,
          endMs,
          durationSec: 0,
          tokens: Math.round(measure(cpTxt).low * 1.2),
          modelLabel: '',
          agentRole: 'main'
        });
      } else if (Array.isArray(s.tool_calls) && s.tool_calls.length > 0) {
        const loadedNames = [];
        for (const tc of s.tool_calls) {
          if (!tc || !tc.name) continue;
          loadedNames.push(tc.name);
          const argsStr = sanitizeCompositionPreview(JSON.stringify(tc.args || {}), 1800);
          const outStr = sanitizeCompositionPreview(tc.output || s.content || '', 1800);
          const tDur = Number(tc.durationSec ?? tc.duration_sec ?? firstCall?.durationSec ?? 0) || 0;
          nodes.push({
            id: `trace-tool-${stepIdx}-${nodes.length}`,
            stepIndex: stepIdx,
            turnIndex,
            category: 'tool',
            subKind: tc.name,
            label: tc.name,
            summary: sanitizeCompositionPreview(`${tc.name} ${argsStr}`, 96),
            detail: outStr || argsStr,
            argsSummary: argsStr,
            outputSummary: outStr,
            status: (tc.error || status === 'error') ? 'error' : status,
            startMs: (endMs && tDur > 0) ? Math.max(0, endMs - Math.round(tDur * 1000)) : endMs,
            endMs,
            durationSec: Number(tDur.toFixed(2)),
            tokens: Number(firstCall?.totalTokens || Math.round(measure(argsStr + outStr).low * 1.2)),
            modelLabel: firstCall?.modelLabel || firstCall?.model || '',
            agentRole: firstCall?.agentRole || 'main'
          });
        }
        stepQuickSummaries.push({
          stepIndex: stepIdx,
          turnIndex,
          intent: currentUserIntent || '执行工具链路',
          loaded: loadedNames.join(' · ') || '工具返回',
          action: `调用 ${loadedNames.length} 个工具`
        });
      } else if (s.runCommand || s.viewFile || s.writeToFile || s.systemMessage || s.injectSteps || s.injectedSteps) {
        const isInj = Boolean(s.systemMessage || s.injectSteps || s.injectedSteps);
        const label = isInj ? '上下文注入' : (s.runCommand ? 'run_command' : (s.viewFile ? 'read_file' : 'write_file'));
        const rawTxt = isInj
          ? (typeof (s.systemMessage?.content || s.systemMessage) === 'string' ? (s.systemMessage?.content || s.systemMessage) : JSON.stringify(s.systemMessage || s.injectSteps || s.injectedSteps))
          : JSON.stringify(s.runCommand || s.viewFile || s.writeToFile || {});
        nodes.push({
          id: `trace-step-${stepIdx}-${nodes.length}`,
          stepIndex: stepIdx,
          turnIndex,
          category: isInj ? 'injection' : 'tool',
          subKind: label,
          label,
          summary: sanitizeCompositionPreview(rawTxt, 96),
          detail: sanitizeCompositionPreview(rawTxt, 2000),
          argsSummary: isInj ? '' : sanitizeCompositionPreview(rawTxt, 1200),
          outputSummary: '',
          status,
          startMs: endMs,
          endMs,
          durationSec: 0,
          tokens: Math.round(measure(rawTxt).low * 1.2),
          modelLabel: '',
          agentRole: 'main'
        });
      }
    }

    // 补充 transcript 中有但 rawSteps 未覆盖的子代理/模型调用节点，保持时间线完整
    const existingStepCats = new Set(nodes.map(n => `${n.agentRole}:${n.stepIndex}:${n.category}`));
    for (const c of safeCalls) {
      if (!c) continue;
      const role = c.agentRole === 'subagent' ? 'subagent' : 'main';
      const sIdx = c.stepIndex ?? null;
      const key = `${role}:${sIdx}:assistant`;
      if (role === 'main' && sIdx != null && existingStepCats.has(key)) continue;
      const dur = c.durationSec ?? ((Number(c.ttftSec) || 0) + (Number(c.streamingSec) || 0));
      const endMs = Number(c.timestamp) || null;
      const startMs = (endMs && dur > 0) ? Math.max(0, endMs - Math.round(dur * 1000)) : endMs;
      nodes.push({
        id: `trace-call-${c.callId || nodes.length}`,
        stepIndex: sIdx,
        turnIndex: resolveTurn(sIdx, endMs),
        category: role === 'subagent' ? 'subagent' : 'assistant',
        subKind: role === 'subagent' ? (c.subagentType || 'subagent') : 'model_call',
        label: role === 'subagent' ? `子代理 ${c.subagentType || c.subagentRole || ''}`.trim() : (c.attributedModelLabel || c.modelLabel || c.model || '模型调用'),
        summary: sanitizeCompositionPreview(`${c.attributedModelLabel || c.modelLabel || c.model || ''} · ${Number(c.totalTokens || 0)} tok`, 96),
        detail: `模型 ${c.attributedModelLabel || c.modelLabel || c.model || '未知'} · 输入 ${Number(c.inputTokens || 0)} · 缓存 ${Number(c.cacheReadTokens || 0)} · 输出 ${Number(c.outputTokens || 0)}`,
        argsSummary: '',
        outputSummary: c.error ? String(c.error) : '',
        status: c.error || c.outcomeStatus === 'failed' ? 'error' : (c.status === 'streaming' ? 'running' : 'ok'),
        startMs,
        endMs,
        durationSec: Number(Number(dur || 0).toFixed(2)),
        tokens: Number(c.totalTokens || 0),
        modelLabel: c.attributedModelLabel || c.modelLabel || c.model || '',
        agentRole: role
      });
    }

    // 补充 toolEntries 中尚未出现的操作（如来自 liveSteps 的工具条目）
    const existingToolNodes = new Set(nodes.filter(n => n.category === 'tool').map(n => `${n.stepIndex}:${n.label}`));
    for (const te of toolEntries) {
      if (!te || !te.name) continue;
      const k = `${te.stepIndex ?? 'na'}:${te.name}`;
      if (existingToolNodes.has(k)) continue;
      existingToolNodes.add(k);
      const tDur = Number(te.durationSec || 0) || 0;
      const endMs = Number(te.timestamp) || null;
      nodes.push({
        id: `trace-te-${te.stepIndex ?? 'na'}-${nodes.length}`,
        stepIndex: te.stepIndex ?? null,
        turnIndex: resolveTurn(te.stepIndex ?? null, endMs),
        category: 'tool',
        subKind: te.name,
        label: te.name,
        summary: sanitizeCompositionPreview(`${te.name} ${JSON.stringify(te.args || {})}`, 96),
        detail: sanitizeCompositionPreview(JSON.stringify(te.args || {}), 1800),
        argsSummary: sanitizeCompositionPreview(JSON.stringify(te.args || {}), 1400),
        outputSummary: sanitizeCompositionPreview(te.output || '', 1200),
        status: te.error ? 'error' : 'ok',
        startMs: (endMs && tDur > 0) ? Math.max(0, endMs - Math.round(tDur * 1000)) : endMs,
        endMs,
        durationSec: Number(tDur.toFixed(2)),
        tokens: 0,
        modelLabel: '',
        agentRole: 'main'
      });
    }

    nodes.sort((a, b) => {
      const sa = Number.isInteger(a.stepIndex) ? a.stepIndex : Number.MAX_SAFE_INTEGER;
      const sb = Number.isInteger(b.stepIndex) ? b.stepIndex : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return (Number(a.startMs || a.endMs || 0)) - (Number(b.startMs || b.endMs || 0));
    });

    const boundedNodes = nodes.slice(-1500);
    let validTsCount = 0;
    let minTs = Infinity;
    let maxTs = -Infinity;
    for (let i = 0; i < boundedNodes.length; i++) {
      const sMs = boundedNodes[i].startMs;
      const eMs = boundedNodes[i].endMs;
      if (Number.isFinite(sMs) && sMs > 0) {
        validTsCount++;
        if (sMs < minTs) minTs = sMs;
        if (sMs > maxTs) maxTs = sMs;
      }
      if (Number.isFinite(eMs) && eMs > 0) {
        validTsCount++;
        if (eMs < minTs) minTs = eMs;
        if (eMs > maxTs) maxTs = eMs;
      }
    }
    const hasExactTimestamps = validTsCount >= 2;
    if (!hasExactTimestamps) {
      minTs = 0;
      maxTs = 0;
    }
    const totalSpanSec = hasExactTimestamps && maxTs > minTs
      ? Math.max(0.5, Number(((maxTs - minTs) / 1000).toFixed(2)))
      : Math.max(1, boundedNodes.length);

    const ganttTracks = {
      user: [],
      thinking: [],
      tool: [],
      assistant: [],
      subagent: []
    };
    for (let i = 0; i < boundedNodes.length; i++) {
      const n = boundedNodes[i];
      const trackKey = n.agentRole === 'subagent'
        ? 'subagent'
        : (n.category === 'thinking' ? 'thinking'
          : (n.category === 'tool' ? 'tool'
            : (n.category === 'assistant' ? 'assistant' : 'user')));
      const startOffsetSec = hasExactTimestamps && n.startMs
        ? Math.max(0, Number(((n.startMs - minTs) / 1000).toFixed(2)))
        : i;
      const durSec = n.durationSec > 0 ? n.durationSec : (hasExactTimestamps ? 0.25 : 0.85);
      ganttTracks[trackKey].push({
        id: `g-${n.id}`,
        nodeId: n.id,
        stepIndex: n.stepIndex,
        turnIndex: n.turnIndex,
        startOffsetSec,
        durationSec: durSec,
        label: n.label,
        summary: n.summary,
        status: n.status,
        category: n.category
      });
    }

    return {
      nodes: boundedNodes,
      ganttTracks,
      hasExactTimestamps,
      totalSpanSec,
      stepQuickSummaries: stepQuickSummaries.slice(-400)
    };
  }

  // 官方 Developer API Standard 公开费率表 (USD / 百万 Token)
  // 官方 Developer API Standard 公开费率表 (USD / 百万 Token)
  // 来源: https://ai.google.dev/gemini-api/docs/pricing , https://aistudio.google.com/docs/pricing
  //       https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/
  //       https://platform.claude.com/docs/en/about-claude/pricing
  // 核对日期: 2026-11-16 (校验 Gemini 4 Argon / Carbon / Hydrogen 与 Claude 5.5 官方公开费率)
  const GEMINI_PRICING_TABLE = {
    'gemini-3.8-flash': [
      {
        effectiveTo: '2026-12-31',
        inputPerMillion: 0.75,
        outputPerMillion: 3.75,
        cacheReadPerMillion: 0.075
      },
      {
        effectiveFrom: '2027-01-01',
        inputPerMillion: 1.50,
        outputPerMillion: 7.50,
        cacheReadPerMillion: 0.15
      }
    ],
    'gemini-4-hydrogen': [
      {
        inputPerMillion: 1.50,
        outputPerMillion: 7.50,
        cacheReadPerMillion: 0.075
      }
    ],
    // Gemini 4 Neon 参考定价（来源：Google Gemini API 官方定价表，2026-11-18 生效：$3.00 / $15.00 / $0.15 per 1M tokens；保持内置表优先级高于单点动态价格）
    'gemini-4-neon': [
      {
        inputPerMillion: 3.00,
        outputPerMillion: 15.00,
        cacheReadPerMillion: 0.15
      }
    ],
    'gemini-4-carbon': [
      {
        effectiveTo: '2026-11-30',
        inputPerMillion: 2.00,
        outputPerMillion: 10.00,
        cacheReadPerMillion: 0.10
      },
      {
        effectiveFrom: '2026-12-01',
        inputPerMillion: 4.00,
        outputPerMillion: 20.00,
        cacheReadPerMillion: 0.20
      }
    ],
    'gemini-4-argon': [
      {
        effectiveTo: '2026-11-30',
        inputPerMillion: 2.00,
        outputPerMillion: 10.00,
        cacheReadPerMillion: 0.10
      },
      {
        effectiveFrom: '2026-12-01',
        inputPerMillion: 4.00,
        outputPerMillion: 20.00,
        cacheReadPerMillion: 0.20
      }
    ],
    'gemini-3.1-pro-preview': [
      {
        maxPromptTokens: 200000,
        inputPerMillion: 2.00,
        outputPerMillion: 12.00,
        cacheReadPerMillion: 0.20
      },
      {
        minPromptTokens: 200001,
        inputPerMillion: 4.00,
        outputPerMillion: 18.00,
        cacheReadPerMillion: 0.40
      }
    ],
    'gemini-3.5-flash-lite': [
      {
        inputPerMillion: 0.30,
        outputPerMillion: 2.50,
        cacheReadPerMillion: 0.03
      }
    ],
    'gemini-2.5-pro': [
      {
        maxPromptTokens: 200000,
        inputPerMillion: 1.25,
        outputPerMillion: 10.00,
        cacheReadPerMillion: 0.125
      },
      {
        minPromptTokens: 200001,
        inputPerMillion: 2.50,
        outputPerMillion: 15.00,
        cacheReadPerMillion: 0.25
      }
    ],
    'claude-opus-5-5': [
      {
        inputPerMillion: 4.00,
        cacheWritePerMillion: 5.00,
        outputPerMillion: 20.00,
        cacheReadPerMillion: 0.20
      }
    ],
    'claude-sonnet-5-5': [
      {
        inputPerMillion: 2.00,
        cacheWritePerMillion: 2.50,
        outputPerMillion: 10.00,
        cacheReadPerMillion: 0.10
      }
    ]
  };

  // 运行时动态价格目录（由 models.dev / LiteLLM 自动同步填充）与用户自定义覆写表
  let DYNAMIC_PRICING_TABLE = Object.create(null);
  let CUSTOM_PRICING_TABLE = Object.create(null);
  let DYNAMIC_PRICING_META = {
    updatedAt: null,
    fetchedAtMs: 0,
    sources: [],
    modelCount: 0,
    customCount: 0
  };

  function roundPricingNum(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return null;
    return Number(n.toFixed(6));
  }

  function normalizePricingRuleList(rawRules) {
    const list = Array.isArray(rawRules) ? rawRules : (rawRules && typeof rawRules === 'object' ? [rawRules] : []);
    const out = [];
    for (const r of list) {
      if (!r || typeof r !== 'object') continue;
      const inp = roundPricingNum(r.inputPerMillion ?? r.input);
      const outp = roundPricingNum(r.outputPerMillion ?? r.output);
      if (inp === null || outp === null) continue;
      const rawCache = r.cacheReadPerMillion ?? r.cacheRead ?? r.cache_read;
      const cacheRead = rawCache != null ? roundPricingNum(rawCache) : 0;
      const rawCacheWrite = r.cacheWritePerMillion ?? r.cacheWrite ?? r.cache_write ?? r.cacheCreationPerMillion ?? r.cache_creation_per_million;
      const cacheWrite = rawCacheWrite != null ? roundPricingNum(rawCacheWrite) : null;
      const rule = {
        inputPerMillion: inp,
        outputPerMillion: outp,
        cacheReadPerMillion: cacheRead !== null ? cacheRead : 0
      };
      if (cacheWrite !== null) {
        rule.cacheWritePerMillion = cacheWrite;
      }
      if (rawCache == null) rule._cacheMissing = true;
      if (Number.isFinite(Number(r.minPromptTokens)) && Number(r.minPromptTokens) > 0) {
        rule.minPromptTokens = Number(r.minPromptTokens);
      }
      if (Number.isFinite(Number(r.maxPromptTokens)) && Number(r.maxPromptTokens) > 0) {
        rule.maxPromptTokens = Number(r.maxPromptTokens);
      }
      if (typeof r.effectiveFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.effectiveFrom)) {
        rule.effectiveFrom = r.effectiveFrom;
      }
      if (typeof r.effectiveTo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.effectiveTo)) {
        rule.effectiveTo = r.effectiveTo;
      }
      out.push(rule);
    }
    return out;
  }

  function sanitizeDynamicCatalogKey(rawKey) {
    if (!rawKey || typeof rawKey !== 'string') return '';
    let s = rawKey.trim().toLowerCase();
    // 剥离尾部括号档位/思考标记，例如 "Gemini 4 Neon (XHigh)" -> "gemini 4 neon"
    s = s.replace(/\s*\((?:low|medium|high|xhigh|minimal|thinking|extended|preview)\)\s*$/i, '').trim();
    // 剥离常见厂商/路由前缀
    s = s.replace(/^(?:models|google|gemini|vertex_ai|vertex|google-vertex|anthropic|openai|xai|deepseek|mistral|alibaba|qwen|zhipu|moonshotai)\//i, '');
    s = s.replace(/^model_/, '');
    s = s.replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (!s || s.length > 120 || s.startsWith('placeholder-') || s.includes(':')) return '';
    return s;
  }

  function parseModelsDevPricingCatalog(rawJson) {
    const models = Object.create(null);
    if (!rawJson || typeof rawJson !== 'object') return models;
    const providerOrder = ['google', 'anthropic', 'openai', 'xai', 'deepseek', 'mistral', 'qwen', 'alibaba', 'moonshotai', 'zhipu', 'google-vertex'];
    for (const provKey of providerOrder) {
      const prov = rawJson[provKey];
      const provModels = prov && typeof prov === 'object' ? prov.models : null;
      if (!provModels || typeof provModels !== 'object') continue;
      for (const [mId, item] of Object.entries(provModels)) {
        if (!item || typeof item !== 'object' || !item.cost || typeof item.cost !== 'object') continue;
        const key = sanitizeDynamicCatalogKey(item.id || mId);
        if (!key) continue;
        const baseIn = roundPricingNum(item.cost.input);
        const baseOut = roundPricingNum(item.cost.output);
        if (baseIn === null || baseOut === null) continue;
        const hasCache = item.cost.cache_read != null && roundPricingNum(item.cost.cache_read) !== null;
        const baseCache = hasCache ? roundPricingNum(item.cost.cache_read) : 0;
        const rawBaseCw = item.cost.cache_write ?? item.cost.cache_creation;
        const baseCacheWrite = rawBaseCw != null ? roundPricingNum(rawBaseCw) : null;
        const rules = [];
        const over200 = item.cost.context_over_200k;
        if (over200 && typeof over200 === 'object' && roundPricingNum(over200.input) !== null && roundPricingNum(over200.output) !== null) {
          rules.push({
            maxPromptTokens: 200000,
            inputPerMillion: baseIn,
            outputPerMillion: baseOut,
            cacheReadPerMillion: baseCache,
            ...(baseCacheWrite !== null ? { cacheWritePerMillion: baseCacheWrite } : {}),
            ...(hasCache ? {} : { _cacheMissing: true })
          });
          const hiCache = over200.cache_read != null ? roundPricingNum(over200.cache_read) : baseCache;
          const rawHiCw = over200.cache_write ?? over200.cache_creation;
          const hiCacheWrite = rawHiCw != null ? roundPricingNum(rawHiCw) : baseCacheWrite;
          rules.push({
            minPromptTokens: 200001,
            inputPerMillion: roundPricingNum(over200.input),
            outputPerMillion: roundPricingNum(over200.output),
            cacheReadPerMillion: hiCache !== null ? hiCache : 0,
            ...(hiCacheWrite !== null ? { cacheWritePerMillion: hiCacheWrite } : {})
          });
        } else {
          rules.push({
            inputPerMillion: baseIn,
            outputPerMillion: baseOut,
            cacheReadPerMillion: baseCache,
            ...(baseCacheWrite !== null ? { cacheWritePerMillion: baseCacheWrite } : {}),
            ...(hasCache ? {} : { _cacheMissing: true })
          });
        }
        if (!models[key]) {
          models[key] = rules;
        } else if (models[key][0]?._cacheMissing && hasCache) {
          models[key] = rules;
        } else if (models[key][0]?.cacheWritePerMillion == null && baseCacheWrite !== null) {
          models[key] = models[key].map((r, idx) => {
            const nr = rules[idx] || rules[0];
            return (r.cacheWritePerMillion == null && nr?.cacheWritePerMillion != null)
              ? { ...r, cacheWritePerMillion: nr.cacheWritePerMillion }
              : r;
          });
        }
      }
    }
    return models;
  }

  function parseLiteLlmPricingCatalog(rawJson) {
    const models = Object.create(null);
    if (!rawJson || typeof rawJson !== 'object') return models;
    const providerRank = (prov, rawKey) => {
      const p = String(prov || '').toLowerCase();
      if (p === 'gemini' || rawKey.startsWith('gemini/')) return 1;
      if (p === 'anthropic' || rawKey.startsWith('anthropic/')) return 2;
      if (p === 'openai' || rawKey.startsWith('openai/')) return 3;
      if (p === 'xai' || p === 'deepseek' || p === 'mistral') return 4;
      if (p === 'vertex_ai-language-models' || p === 'vertex_ai' || rawKey.startsWith('vertex_ai/')) return 5;
      return 99;
    };
    const chosenRank = Object.create(null);
    for (const [rawKey, item] of Object.entries(rawJson)) {
      if (!item || typeof item !== 'object' || rawKey === 'sample_spec') continue;
      if (item.mode && item.mode !== 'chat' && item.mode !== 'completion' && item.mode !== 'responses') continue;
      if (/(?:^ft:|:batch|:flex|:priority|\/batch$|\/flex$)/i.test(rawKey)) continue;
      const rank = providerRank(item.litellm_provider, rawKey);
      if (rank >= 99) continue;
      const key = sanitizeDynamicCatalogKey(rawKey);
      if (!key) continue;
      const inpTok = Number(item.input_cost_per_token);
      const outTok = Number(item.output_cost_per_token);
      if (!Number.isFinite(inpTok) || inpTok < 0 || !Number.isFinite(outTok) || outTok < 0) continue;
      const inpM = roundPricingNum(inpTok * 1e6);
      const outM = roundPricingNum(outTok * 1e6);
      const rawCacheTok = item.cache_read_input_token_cost;
      const hasCache = rawCacheTok != null && Number.isFinite(Number(rawCacheTok)) && Number(rawCacheTok) >= 0;
      const cacheM = hasCache ? roundPricingNum(Number(rawCacheTok) * 1e6) : 0;
      const rawCwTok = item.cache_creation_input_token_cost;
      const hasCw = rawCwTok != null && Number.isFinite(Number(rawCwTok)) && Number(rawCwTok) >= 0;
      const cwM = hasCw ? roundPricingNum(Number(rawCwTok) * 1e6) : null;

      const hiInTok = Number(item.input_cost_per_token_above_200k_tokens);
      const hiOutTok = Number(item.output_cost_per_token_above_200k_tokens);
      const hasOver200 = Number.isFinite(hiInTok) && hiInTok >= 0 && Number.isFinite(hiOutTok) && hiOutTok >= 0;
      const rules = [];
      if (hasOver200) {
        const hiCacheTok = Number(item.cache_read_input_token_cost_above_200k_tokens);
        const hiCacheM = (Number.isFinite(hiCacheTok) && hiCacheTok >= 0) ? roundPricingNum(hiCacheTok * 1e6) : cacheM;
        const hiCwTok = Number(item.cache_creation_input_token_cost_above_200k_tokens);
        const hiCwM = (Number.isFinite(hiCwTok) && hiCwTok >= 0) ? roundPricingNum(hiCwTok * 1e6) : cwM;
        rules.push({
          maxPromptTokens: 200000,
          inputPerMillion: inpM,
          outputPerMillion: outM,
          cacheReadPerMillion: cacheM,
          ...(cwM !== null ? { cacheWritePerMillion: cwM } : {}),
          ...(hasCache ? {} : { _cacheMissing: true })
        });
        rules.push({
          minPromptTokens: 200001,
          inputPerMillion: roundPricingNum(hiInTok * 1e6),
          outputPerMillion: roundPricingNum(hiOutTok * 1e6),
          cacheReadPerMillion: hiCacheM,
          ...(hiCwM !== null ? { cacheWritePerMillion: hiCwM } : {})
        });
      } else {
        rules.push({
          inputPerMillion: inpM,
          outputPerMillion: outM,
          cacheReadPerMillion: cacheM,
          ...(cwM !== null ? { cacheWritePerMillion: cwM } : {}),
          ...(hasCache ? {} : { _cacheMissing: true })
        });
      }
      const prevRank = chosenRank[key];
      const shouldReplace = prevRank === undefined
        || rank < prevRank
        || (rank === prevRank && models[key]?.[0]?._cacheMissing && hasCache)
        || (rank === prevRank && models[key]?.[0]?.cacheWritePerMillion == null && cwM !== null)
        || (rank === prevRank && rules.length > (models[key]?.length || 0));
      if (shouldReplace) {
        chosenRank[key] = rank;
        models[key] = rules;
      }
    }
    return models;
  }

  function parseTimestampMs(val) {
    if (val === undefined || val === null || val === '') return null;
    if (typeof val === 'number') return Number.isFinite(val) && val > 0 ? val : null;
    const ms = Date.parse(String(val));
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  }

  function mergeTimeIntervals(intervals) {
    if (!Array.isArray(intervals) || !intervals.length) return 0;
    const valid = [];
    for (const item of intervals) {
      if (!Array.isArray(item) || item.length < 2) continue;
      const s = Number(item[0]);
      const e = Number(item[1]);
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) valid.push([s, e]);
    }
    if (!valid.length) return 0;
    valid.sort((a, b) => a[0] - b[0]);
    let mergedMs = 0;
    let curStart = valid[0][0];
    let curEnd = valid[0][1];
    for (let i = 1; i < valid.length; i++) {
      const [s, e] = valid[i];
      if (s <= curEnd) {
        if (e > curEnd) curEnd = e;
      } else {
        mergedMs += curEnd - curStart;
        curStart = s;
        curEnd = e;
      }
    }
    mergedMs += curEnd - curStart;
    return mergedMs / 1000;
  }

  function formatCompactDurationSec(sec, options = {}) {
    if (sec === undefined || sec === null || !Number.isFinite(Number(sec)) || Number(sec) < 0) return '—';
    const val = Number(sec);
    const live = options.live === true;
    if (val < 60) {
      if (live) return `${Math.max(0, Math.floor(val))}s`;
      return `${Number(val.toFixed(2))}s`;
    }
    const totalSec = live ? Math.floor(val) : Math.round(val);
    if (totalSec < 3600) {
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      return `${m}m ${String(s).padStart(2, '0')}s`;
    }
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return s > 0 ? `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s` : `${h}h ${String(m).padStart(2, '0')}m`;
  }

  /**
   * 汇总最新一轮用户交互 (基于最新 userInput stepIndex 边界) 的真实端到端墙钟耗时与去向拆解：
   * wallDurationSec = ttftSec (各步首字等待合计) + streamingSec (各步流式生成合计) + toolWallSec (工具并发去重墙钟) + scheduleGapSec (钩子/等待/间隙)
   */
  function summarizeTurnTiming(options = {}) {
    const steps = Array.isArray(options.steps) ? options.steps : [];
    const baseStepOffset = Number.isInteger(Number(options.stepOffset)) && Number(options.stepOffset) >= 0
      ? Number(options.stepOffset)
      : 0;
    const explicitMinStepIdx = options.minStepIndex !== undefined && options.minStepIndex !== null && Number.isInteger(Number(options.minStepIndex)) && Number(options.minStepIndex) >= 0
      ? Number(options.minStepIndex)
      : null;
    const explicitExecId = typeof options.turnExecutionId === 'string' && options.turnExecutionId.trim()
      ? options.turnExecutionId.trim()
      : null;
    const generatorMetadata = Array.isArray(options.generatorMetadata) ? options.generatorMetadata : [];
    const cascadeStatus = typeof options.cascadeStatus === 'string' && options.cascadeStatus.trim()
      ? options.cascadeStatus.trim()
      : null;
    const fallbackTurnStartMs = parseTimestampMs(options.fallbackTurnStartMs);
    const parseNowMsStrict = (v) => {
      if (v === null || v === undefined || typeof v === 'boolean') return null;
      if (typeof v === 'string' && !v.trim()) return null;
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
      return parseTimestampMs(v);
    };
    const nowMs = parseNowMsStrict(options.nowMs) ?? Date.now();

    const getStepGlobalIndex = (s, localIdx) => {
      const rawIdx = s?.metadata?.sourceTrajectoryStepInfo?.stepIndex;
      if (rawIdx !== undefined && rawIdx !== null && rawIdx !== '' && Number.isInteger(Number(rawIdx)) && Number(rawIdx) >= 0) {
        return Number(rawIdx);
      }
      return baseStepOffset + localIdx;
    };

    const getGmStepIndices = (g) => {
      if (!g || typeof g !== 'object') return [];
      if (Array.isArray(g.stepIndices) && g.stepIndices.length > 0) {
        return g.stepIndices.map(Number).filter(n => Number.isFinite(n) && n >= 0);
      }
      const single = g.stepIndex ?? g.step_index;
      if (single !== undefined && single !== null && single !== '' && Number.isFinite(Number(single)) && Number(single) >= 0) {
        return [Number(single)];
      }
      return [];
    };

    let lastUserIdx = -1;
    let lastUserGlobalIdx = null;
    let latestStepExecId = null;
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (!s || typeof s !== 'object') continue;
      if (s.userInput) {
        lastUserIdx = i;
        lastUserGlobalIdx = getStepGlobalIndex(s, i);
      }
      const eid = s.metadata?.executionId ? String(s.metadata.executionId).trim() : '';
      if (eid) latestStepExecId = eid;
    }

    let turnExecutionId = explicitExecId;
    if (lastUserIdx >= 0 && steps[lastUserIdx]?.metadata?.executionId) {
      turnExecutionId = String(steps[lastUserIdx].metadata.executionId).trim();
    }
    if (latestStepExecId) {
      turnExecutionId = latestStepExecId;
    }
    if (!turnExecutionId) {
      for (let i = generatorMetadata.length - 1; i >= 0; i--) {
        const eid = generatorMetadata[i]?.executionId ? String(generatorMetadata[i].executionId).trim() : '';
        if (eid) {
          turnExecutionId = eid;
          break;
        }
      }
    }

    let turnStartStepIndex = explicitMinStepIdx;
    let turnSteps = [];
    let turnStepGlobalIndices = [];
    if (steps.length > 0) {
      if (lastUserIdx >= 0) {
        turnStartStepIndex = explicitMinStepIdx !== null && lastUserGlobalIdx !== null
          ? Math.max(explicitMinStepIdx, lastUserGlobalIdx)
          : lastUserGlobalIdx;
        for (let i = lastUserIdx; i < steps.length; i++) {
          const gIdx = getStepGlobalIndex(steps[i], i);
          if (turnStartStepIndex !== null && gIdx < turnStartStepIndex) continue;
          if (steps[i]) {
            turnSteps.push(steps[i]);
            turnStepGlobalIndices.push(gIdx);
          }
        }
      } else if (explicitMinStepIdx !== null) {
        for (let i = 0; i < steps.length; i++) {
          const gIdx = getStepGlobalIndex(steps[i], i);
          if (gIdx >= explicitMinStepIdx && steps[i]) {
            turnSteps.push(steps[i]);
            turnStepGlobalIndices.push(gIdx);
          }
        }
      } else if (turnExecutionId) {
        for (let i = 0; i < steps.length; i++) {
          if (steps[i] && String(steps[i].metadata?.executionId || '').trim() === turnExecutionId) {
            turnSteps.push(steps[i]);
            turnStepGlobalIndices.push(getStepGlobalIndex(steps[i], i));
          }
        }
      }
    }

    let turnStartMs = null;
    let lastActivityMs = null;
    let hasInFlightStep = false;
    for (const s of turnSteps) {
      const m = s?.metadata || {};
      const cMs = parseTimestampMs(m.createdAt);
      if (s.userInput && cMs !== null && (turnStartMs === null || cMs < turnStartMs)) {
        turnStartMs = cMs;
      }
      const candidates = [m.createdAt, m.viewableAt, m.finishedGeneratingAt, m.startedAt, m.completedAt];
      const transitions = Array.isArray(m.internalMetadata?.statusTransitions) ? m.internalMetadata.statusTransitions : [];
      for (const tr of transitions) {
        if (tr?.timestamp) candidates.push(tr.timestamp);
      }
      for (const rawTs of candidates) {
        const ts = parseTimestampMs(rawTs);
        if (ts !== null) {
          if (turnStartMs === null || ts < turnStartMs) turnStartMs = ts;
          if (lastActivityMs === null || ts > lastActivityMs) lastActivityMs = ts;
        }
      }
      const lastTrStatus = transitions.length ? String(transitions[transitions.length - 1]?.updatedStatus || '') : String(s.status || '');
      if (
        !s.userInput &&
        !m.completedAt &&
        /RUNNING|GENERATING|PENDING/i.test(lastTrStatus) &&
        !/DONE|COMPLETED|ERROR|CANCELED|FAILED/i.test(lastTrStatus)
      ) {
        hasInFlightStep = true;
      }
    }

    const isFreshLocalDispatch = Boolean(
      fallbackTurnStartMs !== null &&
      (lastActivityMs === null || fallbackTurnStartMs > lastActivityMs + 200)
    );
    if (isFreshLocalDispatch) {
      turnStartMs = fallbackTurnStartMs;
      turnExecutionId = null;
      turnStartStepIndex = null;
      turnSteps = [];
      turnStepGlobalIndices = [];
      lastActivityMs = null;
    } else if (turnStartMs === null && fallbackTurnStartMs !== null) {
      turnStartMs = fallbackTurnStartMs;
    }

    const tailGm = generatorMetadata.length ? generatorMetadata[generatorMetadata.length - 1] : null;
    const tailGmStreaming = Boolean(
      !isFreshLocalDispatch &&
      tailGm &&
      (tailGm.isStreaming === true || tailGm.status === 'streaming')
    );

    let isRunning = false;
    if (cascadeStatus === 'CASCADE_RUN_STATUS_RUNNING') {
      isRunning = true;
    } else if (cascadeStatus !== null) {
      isRunning = isFreshLocalDispatch;
    } else {
      isRunning = Boolean(isFreshLocalDispatch || hasInFlightStep || tailGmStreaming);
    }

    let turnGms = [];
    if (!isFreshLocalDispatch) {
      if (turnStartStepIndex !== null) {
        turnGms = generatorMetadata.filter(g => {
          if (!g) return false;
          const idxs = getGmStepIndices(g);
          if (idxs.length > 0) {
            return idxs.some(idx => idx >= turnStartStepIndex);
          }
          return Boolean(turnExecutionId && String(g.executionId || '').trim() === turnExecutionId);
        });
      } else if (turnExecutionId) {
        turnGms = generatorMetadata.filter(g => g && String(g.executionId || '').trim() === turnExecutionId);
      } else if (steps.length === 0 && tailGm) {
        turnGms = [tailGm];
      }
    }

    let ttftSec = 0;
    let latestTtftSec = null;
    let streamingSec = 0;
    let llmDurationSec = 0;
    let outputTokens = 0;
    let thinkingTokens = 0;
    let responseTokens = 0;
    let maxSettledGmStepIdx = -1;
    const settledGmStepSet = new Set();
    for (const g of turnGms) {
      const cm = g?.chatModel || {};
      const lastRetry = (cm.retryInfos || []).at(-1);
      const usage = lastRetry ? lastRetry.usage : cm.usage;
      const tSec = parseDurationSec(cm.timeToFirstToken);
      const sSec = parseDurationSec(cm.streamingDuration);
      if (tSec !== null) {
        ttftSec += tSec;
        latestTtftSec = tSec;
        for (const idx of getGmStepIndices(g)) {
          settledGmStepSet.add(idx);
          if (idx > maxSettledGmStepIdx) maxSettledGmStepIdx = idx;
        }
      }
      if (sSec !== null) streamingSec += sSec;
      if (tSec !== null || sSec !== null) llmDurationSec += (tSec || 0) + (sSec || 0);
      const out = number(usage?.outputTokens) || 0;
      const think = number(usage?.thinkingOutputTokens) || 0;
      const resp = number(usage?.responseOutputTokens);
      outputTokens += out;
      thinkingTokens += think;
      responseTokens += resp !== null ? resp : Math.max(0, out - think);
    }

    const toolIntervals = [];
    const completedToolIntervals = [];
    let activeToolStartMs = null;
    let toolCallCount = 0;
    for (const s of turnSteps) {
      const m = s?.metadata || {};
      const transitions = Array.isArray(m.internalMetadata?.statusTransitions) ? m.internalMetadata.statusTransitions : [];
      const lastTrStatus = transitions.length ? String(transitions[transitions.length - 1]?.updatedStatus || '') : String(s.status || '');
      const runningTr = transitions.find(tr => /RUNNING/i.test(String(tr?.updatedStatus || '')) && tr?.timestamp);
      const doneTr = [...transitions].reverse().find(tr => /DONE|COMPLETED|ERROR|CANCELED|FAILED/i.test(String(tr?.updatedStatus || '')) && tr?.timestamp);
      const isToolStep = Boolean(m.toolCall) || (!s.userInput && !s.plannerResponse && !s.checkpoint && !s.errorMessage && (m.startedAt || runningTr || m.toolSource));
      if (!isToolStep) continue;
      toolCallCount++;
      const isTerminal = Boolean(m.completedAt || doneTr) || /DONE|COMPLETED|ERROR|CANCELED|FAILED/i.test(lastTrStatus);
      const isQueuedOnly = !isTerminal && !m.startedAt && !runningTr && /GENERATING|PENDING/i.test(lastTrStatus);
      const stMs = isQueuedOnly
        ? null
        : (
          parseTimestampMs(m.startedAt) ??
          parseTimestampMs(runningTr?.timestamp) ??
          (isTerminal ? parseTimestampMs(m.finishedGeneratingAt ?? m.viewableAt ?? m.createdAt) : null)
        );
      const completedMs = parseTimestampMs(m.completedAt) ?? parseTimestampMs(doneTr?.timestamp);
      if (stMs !== null) {
        if (completedMs !== null && completedMs > stMs) {
          completedToolIntervals.push([stMs, completedMs]);
          toolIntervals.push([stMs, completedMs]);
        } else if (completedMs === null && isRunning && !isTerminal) {
          activeToolStartMs = activeToolStartMs === null ? stMs : Math.min(activeToolStartMs, stMs);
          if (nowMs > stMs) {
            toolIntervals.push([stMs, nowMs]);
          }
        }
      }
    }
    const completedToolWallSec = mergeTimeIntervals(completedToolIntervals);
    const rawToolWallSec = mergeTimeIntervals(toolIntervals);

    let inFlightTtftAnchorMs = null;
    if (isRunning && activeToolStartMs === null && !tailGmStreaming) {
      if (turnSteps.length === 0) {
        inFlightTtftAnchorMs = turnStartMs;
      } else {
        const lastIdx = turnSteps.length - 1;
        const lastStep = turnSteps[lastIdx];
        const lastGlobalIdx = turnStepGlobalIndices[lastIdx];
        const lm = lastStep?.metadata || {};
        if (lastStep?.plannerResponse) {
          if (!lm.viewableAt && !lm.finishedGeneratingAt && !lm.completedAt && !settledGmStepSet.has(lastGlobalIdx)) {
            inFlightTtftAnchorMs = parseTimestampMs(lm.createdAt) ?? lastActivityMs ?? turnStartMs;
          }
        } else if (lastStep?.userInput) {
          if (turnGms.length === 0) {
            inFlightTtftAnchorMs = parseTimestampMs(lm.createdAt) ?? turnStartMs;
          }
        } else if (lm.completedAt && maxSettledGmStepIdx >= 0 && lastGlobalIdx > maxSettledGmStepIdx) {
          inFlightTtftAnchorMs = parseTimestampMs(lm.completedAt) ?? lastActivityMs;
        }
      }
    }
    const inFlightTtftSec = (inFlightTtftAnchorMs !== null && nowMs >= inFlightTtftAnchorMs)
      ? Number(((nowMs - inFlightTtftAnchorMs) / 1000).toFixed(2))
      : null;

    const minPhysicalWallSec = llmDurationSec + rawToolWallSec;
    let wallDurationSec = null;
    let hasAuthoritativeWallClock = false;
    if (turnStartMs !== null) {
      if (isRunning) {
        wallDurationSec = Math.max(minPhysicalWallSec, Math.max(0, (nowMs - turnStartMs) / 1000));
        hasAuthoritativeWallClock = true;
      } else if (lastActivityMs !== null && lastActivityMs >= turnStartMs) {
        wallDurationSec = Math.max(minPhysicalWallSec, (lastActivityMs - turnStartMs) / 1000);
        hasAuthoritativeWallClock = true;
      }
    }
    if (wallDurationSec === null && minPhysicalWallSec > 0) {
      wallDurationSec = minPhysicalWallSec;
    }

    const nonLlmSec = wallDurationSec !== null ? Math.max(0, wallDurationSec - llmDurationSec) : 0;
    const toolWallSec = Math.min(rawToolWallSec, nonLlmSec > 0 ? nonLlmSec : rawToolWallSec);
    const scheduleGapSec = Math.max(0, nonLlmSec - toolWallSec);
    const endToEndTps = (outputTokens > 0 && wallDurationSec && wallDurationSec > 0)
      ? Number((outputTokens / wallDurationSec).toFixed(1))
      : null;

    return {
      executionId: turnExecutionId || null,
      turnStartStepIndex,
      isRunning,
      hasAuthoritativeWallClock,
      turnStartMs,
      lastActivityMs,
      activeToolStartMs,
      completedToolWallSec: Number(completedToolWallSec.toFixed(2)),
      inFlightTtftAnchorMs,
      inFlightTtftSec,
      llmCalls: turnGms.length,
      toolCalls: toolCallCount,
      wallDurationSec: wallDurationSec !== null ? Number(wallDurationSec.toFixed(2)) : null,
      llmDurationSec: Number(llmDurationSec.toFixed(2)),
      ttftSec: Number(ttftSec.toFixed(2)),
      latestTtftSec: latestTtftSec !== null ? Number(latestTtftSec.toFixed(2)) : null,
      streamingSec: Number(streamingSec.toFixed(2)),
      toolWallSec: Number(toolWallSec.toFixed(2)),
      nonLlmSec: Number(nonLlmSec.toFixed(2)),
      scheduleGapSec: Number(scheduleGapSec.toFixed(2)),
      outputTokens,
      thinkingTokens,
      responseTokens,
      endToEndTps
    };
  }

  function mergePricingCatalogs(...catalogs) {
    const merged = Object.create(null);
    for (const cat of catalogs) {
      if (!cat || typeof cat !== 'object') continue;
      const map = (cat.models && typeof cat.models === 'object') ? cat.models : cat;
      for (const [rawKey, rawRules] of Object.entries(map)) {
        const key = sanitizeDynamicCatalogKey(rawKey);
        if (!key) continue;
        const rules = normalizePricingRuleList(rawRules);
        if (!rules.length) continue;
        if (!merged[key]) {
          merged[key] = rules;
        } else {
          // 若主源缺 cache_read / cache_write 或缺 200K 阶梯而备源更完整，则定向补齐
          const existing = merged[key];
          if (existing.length === 1 && rules.length > 1 && existing[0].inputPerMillion === rules[0].inputPerMillion) {
            merged[key] = rules.map((nr, idx) => {
              const er = existing[idx] || existing[0];
              if (nr.cacheWritePerMillion == null && er?.cacheWritePerMillion != null) {
                return { ...nr, cacheWritePerMillion: er.cacheWritePerMillion };
              }
              return nr;
            });
          } else {
            merged[key] = existing.map((er, idx) => {
              const fb = rules[idx] || rules[0];
              if (!fb) return er;
              let copy = er;
              if (er._cacheMissing && !fb._cacheMissing) {
                copy = { ...copy, cacheReadPerMillion: fb.cacheReadPerMillion };
                delete copy._cacheMissing;
              }
              if (copy.cacheWritePerMillion == null && fb.cacheWritePerMillion != null) {
                copy = { ...copy, cacheWritePerMillion: fb.cacheWritePerMillion };
              }
              return copy;
            });
          }
        }
      }
    }
    // 清理内部临时标记
    const clean = Object.create(null);
    for (const [k, list] of Object.entries(merged)) {
      clean[k] = list.map((r) => {
        const { _cacheMissing, ...rest } = r;
        return rest;
      });
    }
    return clean;
  }

  function setDynamicPricingCatalog(catalog) {
    const next = Object.create(null);
    let count = 0;
    const rawModels = catalog && typeof catalog === 'object'
      ? (catalog.models && typeof catalog.models === 'object' ? catalog.models : (!Array.isArray(catalog) && !catalog.updatedAt && !catalog.sources ? catalog : {}))
      : {};
    for (const [rawKey, rawRules] of Object.entries(rawModels)) {
      const key = sanitizeDynamicCatalogKey(rawKey);
      if (!key) continue;
      const rules = normalizePricingRuleList(rawRules).map(({ _cacheMissing, ...rest }) => rest);
      if (!rules.length) continue;
      next[key] = rules;
      count++;
    }
    DYNAMIC_PRICING_TABLE = next;
    DYNAMIC_PRICING_META = {
      updatedAt: catalog?.updatedAt || null,
      fetchedAtMs: Number(catalog?.fetchedAtMs) || 0,
      sources: Array.isArray(catalog?.sources) ? catalog.sources.filter(Boolean).map(String) : [],
      modelCount: count,
      customCount: Object.keys(CUSTOM_PRICING_TABLE).length
    };
    if (typeof clearDailyCostCache === 'function') clearDailyCostCache();
    return { ...DYNAMIC_PRICING_META };
  }

  function setCustomPricingCatalog(customMap) {
    const next = Object.create(null);
    let count = 0;
    const rawModels = customMap && typeof customMap === 'object'
      ? (customMap.models && typeof customMap.models === 'object' ? customMap.models : customMap)
      : {};
    for (const [rawKey, rawRules] of Object.entries(rawModels)) {
      const key = sanitizeDynamicCatalogKey(rawKey);
      if (!key) continue;
      const rules = normalizePricingRuleList(rawRules).map(({ _cacheMissing, ...rest }) => rest);
      if (!rules.length) continue;
      next[key] = rules;
      count++;
    }
    CUSTOM_PRICING_TABLE = next;
    DYNAMIC_PRICING_META.customCount = count;
    if (typeof clearDailyCostCache === 'function') clearDailyCostCache();
    return count;
  }

  function getDynamicPricingCatalog() {
    const models = {};
    for (const [k, v] of Object.entries(DYNAMIC_PRICING_TABLE)) {
      models[k] = v.map(r => ({ ...r }));
    }
    const customModels = {};
    for (const [k, v] of Object.entries(CUSTOM_PRICING_TABLE)) {
      customModels[k] = v.map(r => ({ ...r }));
    }
    return {
      ...DYNAMIC_PRICING_META,
      models,
      customModels
    };
  }

  function lookupDynamicModelKey(raw) {
    const hasCustom = Object.keys(CUSTOM_PRICING_TABLE).length > 0;
    const hasDynamic = Object.keys(DYNAMIC_PRICING_TABLE).length > 0;
    if (!hasCustom && !hasDynamic) return null;
    const base = sanitizeDynamicCatalogKey(raw);
    if (!base) return null;
    const candidates = [base];
    const pushUnique = (v) => { if (v && !candidates.includes(v)) candidates.push(v); };
    // 尝试点号与连字符互换（如 claude-sonnet-4.6 <-> claude-sonnet-4-6）
    if (base.includes('.')) pushUnique(base.replace(/\./g, '-'));
    if (/(?:^|-)(\d+)-(\d+)(?=-|$)/.test(base)) pushUnique(base.replace(/(\d+)-(\d+)/g, '$1.$2'));
    // 尝试剥离尾部档位词或 8 位日期后缀 / -latest / -preview（不剥离独立补丁版本号如 -5-5-1）
    for (const c of [...candidates]) {
      pushUnique(c.replace(/-(?:low|medium|high|xhigh|minimal|thinking)$/i, ''));
      pushUnique(c.replace(/-\d{8}$/, ''));
      pushUnique(c.replace(/-(?:latest|preview)$/i, ''));
    }
    for (const cand of candidates) {
      if (CUSTOM_PRICING_TABLE[cand]) return cand;
    }
    for (const cand of candidates) {
      if (DYNAMIC_PRICING_TABLE[cand]) return cand;
    }
    return null;
  }

  function getEffectivePricingRules(modelKey) {
    if (!modelKey) return null;
    return CUSTOM_PRICING_TABLE[modelKey] || GEMINI_PRICING_TABLE[modelKey] || DYNAMIC_PRICING_TABLE[modelKey] || null;
  }


  function extractModelString(req) {
    if (!req) return '';
    if (typeof req === 'string') return req;
    const cm = req.chatModel;
    const lbl = cm?.modelDisplayName || req.modelLabel || req.modelDisplayName || '';
    const exactId = req.modelExactId || cm?.modelId || req.modelId || '';
    const mRaw = cm?.responseModel || cm?.model || req.responseModel || req.model || req.chatModel || '';
    if (typeof lbl === 'string' && lbl.trim() && !/^model_placeholder_/i.test(lbl.trim()) && !/^placeholder[-_]/i.test(lbl.trim())) {
      return lbl.trim();
    }
    if (
      typeof mRaw === 'string' &&
      mRaw.trim().toLowerCase() === 'gemini-pro-orchestrator' &&
      typeof exactId === 'string' &&
      exactId.trim()
    ) {
      return exactId.trim();
    }
    return mRaw || exactId || '';
  }

  function normalizeModelId(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const str = raw.trim().toLowerCase();
    // 优先命中自定义覆写表中的精确模型名
    const customHit = Object.keys(CUSTOM_PRICING_TABLE).length > 0 ? (() => {
      const cleaned = sanitizeDynamicCatalogKey(raw);
      return cleaned && CUSTOM_PRICING_TABLE[cleaned] ? cleaned : null;
    })() : null;
    if (customHit) return customHit;
    if (str.includes('3.8-flash') || str.includes('3.8 flash') || str.includes('flash-n') || /(?:^|[^a-z0-9])(?:(?:model_)?placeholder[_-]?)?m(?:318|319|320|322)(?=$|[^a-z0-9])/.test(str)) return 'gemini-3.8-flash';
    if (str.includes('4-hydrogen') || str.includes('4 hydrogen') || str.includes('hydrogen') || str.includes('worker-agy') || /(?:^|[^a-z0-9])(?:(?:model_)?placeholder[_-]?)?m(?:525|526|527|528|530|531|578|669)(?=$|[^a-z0-9])/.test(str)) return 'gemini-4-hydrogen';
    if (str.includes('4-neon') || str.includes('4 neon') || /\bneon\b/.test(str) || /(?:^|[^a-z0-9])(?:(?:model_)?placeholder[_-]?)?m(?:532|533|534|535|537)(?=$|[^a-z0-9])/.test(str)) return 'gemini-4-neon';
    // 注：2.32.1 客户端已将裸 gemini-pro-orchestrator 明确归为 Orchestrator (Argon)，而 M667/M670/carbon 归为 gemini-4-carbon；未知 orchestrator 后缀保持未计价
    if (str.includes('4-carbon') || str.includes('4 carbon') || str.includes('carbon') || /(?:^|[^a-z0-9])(?:(?:model_)?placeholder[_-]?)?m(?:427|437|438|667|670)(?=$|[^a-z0-9])/.test(str)) return 'gemini-4-carbon';
    if (str.includes('4-argon') || str.includes('4 argon') || str.includes('argon') || /\bgemini-pro-orchestrator(?:-(?:argon|g1(?:-pro)?))?$/.test(str) || /(?:^|[^a-z0-9])(?:(?:model_)?placeholder[_-]?)?m(?:417|418|419|668|681)(?=$|[^a-z0-9])/.test(str)) return 'gemini-4-argon';
    if (str.includes('3.1-pro') || str.includes('3.1 pro')) return 'gemini-3.1-pro-preview';
    if (str.includes('3.5-flash-lite') || str.includes('3.5 flash-lite') || str.includes('flash-lite')) return 'gemini-3.5-flash-lite';
    if (str.includes('2.5-pro') || str.includes('2.5 pro')) return 'gemini-2.5-pro';
    if (/(?:opus[-_ ]5[._-]5(?![0-9]|\.[0-9]|[-_](?!20\d{6}(?![0-9]))[0-9])|5[._-]5(?![0-9]|\.[0-9]|[-_](?!20\d{6}(?![0-9]))[0-9])[-_ ]opus)/.test(str) || /(?:^|[^a-z0-9])(?:(?:model_)?placeholder[_-]?)?m(?:400|401|402)(?=$|[^a-z0-9])/.test(str)) return 'claude-opus-5-5';
    if (/(?:sonnet[-_ ]5[._-]5(?![0-9]|\.[0-9]|[-_](?!20\d{6}(?![0-9]))[0-9])|5[._-]5(?![0-9]|\.[0-9]|[-_](?!20\d{6}(?![0-9]))[0-9])[-_ ]sonnet)/.test(str) || /(?:^|[^a-z0-9])(?:(?:model_)?placeholder[_-]?)?m(?:403|404|405)(?=$|[^a-z0-9])/.test(str)) return 'claude-sonnet-5-5';
    return lookupDynamicModelKey(raw);
  }

  /**
   * 解析准确模型标识用于按模型保存上下文偏好（不做计费家族归一化）
   * 优先级：精确 ID 字段 -> cascadeModelConfigs 精确 ID 匹配 -> 仅在无准确 ID 时按唯一 label 反查 -> 规范化原始标识
   */
  function resolveStableModelId(input, cascadeModelConfigs = []) {
    let idCandidates = [];
    let labelCandidates = [];

    if (typeof input === 'string') {
      const s = input.trim();
      if (!s) return null;
      idCandidates = [s];
      labelCandidates = [s];
    } else if (input && typeof input === 'object') {
      const cm = input.chatModel || input;
      const displaySet = new Set(
        [cm.modelDisplayName, cm.label]
          .filter(v => typeof v === 'string' && v.trim())
          .map(v => v.trim())
      );
      const rawIds = [
        cm.modelId,
        cm.modelOrAlias?.model,
        cm.modelRaw,
        cm.chatStartMetadata?.model,
        cm.responseModel,
        cm.model
      ];
      const seenId = new Set();
      for (const val of rawIds) {
        if (typeof val !== 'string') continue;
        const t = val.trim();
        if (!t || seenId.has(t)) continue;
        // summarize 结果里的 model 可能是纯显示名（与 modelDisplayName 相同），此时不应挤占准确 ID
        if (val === cm.model && displaySet.has(t) && (cm.modelId || cm.modelRaw || cm.modelOrAlias?.model)) {
          continue;
        }
        seenId.add(t);
        idCandidates.push(t);
      }
      labelCandidates = Array.from(displaySet);
    }

    if (!idCandidates.length && !labelCandidates.length) return null;

    const pickConfigCanonicalId = (cfg) => {
      const alias = String(cfg?.modelOrAlias?.model || '').trim();
      const mId = String(cfg?.modelId || '').trim();
      if (alias && mId) {
        // 若同一 alias 被多个不同 modelId（如 low/high 档位）共用，则以具体 modelId 区分档位；否则优先 alias
        const sameAliasCount = cascadeModelConfigs.filter(
          x => String(x?.modelOrAlias?.model || '').trim().toLowerCase() === alias.toLowerCase()
        ).length;
        return (sameAliasCount > 1 ? mId : alias).toLowerCase();
      }
      const chosen = alias || mId || String(cfg?.label || '').trim();
      return chosen ? chosen.toLowerCase() : null;
    };

    const stripModelPrefix = (v) => String(v || '').trim().toLowerCase().replace(/^model_/, '');

    if (Array.isArray(cascadeModelConfigs) && cascadeModelConfigs.length) {
      // 1. 优先按准确 ID 精确匹配（兼容 Protobuf MODEL_ 前缀，不受 label 文本影响）
      for (const cand of idCandidates) {
        const candLower = cand.toLowerCase();
        const candStripped = stripModelPrefix(cand);
        const matched = cascadeModelConfigs.find((c) => {
          const mId = String(c?.modelId || '').trim().toLowerCase();
          const aliasId = String(c?.modelOrAlias?.model || '').trim().toLowerCase();
          return (
            (mId && (mId === candLower || stripModelPrefix(mId) === candStripped)) ||
            (aliasId && (aliasId === candLower || stripModelPrefix(aliasId) === candStripped))
          );
        });
        if (matched) {
          return pickConfigCanonicalId(matched);
        }
      }

      // 2. 仅当没有任何可独立识别的准确 ID 时，才允许按唯一 label 反查
      const hasDistinctId = idCandidates.some(id => !labelCandidates.includes(id));
      if (!hasDistinctId) {
        for (const lblCand of labelCandidates) {
          const lblLower = lblCand.toLowerCase();
          const labelMatches = cascadeModelConfigs.filter(
            c => String(c?.label || '').trim().toLowerCase() === lblLower
          );
          if (labelMatches.length === 1) {
            return pickConfigCanonicalId(labelMatches[0]);
          }
        }
      }
    }

    const chosen = (idCandidates[0] || labelCandidates[0] || '').trim().toLowerCase();
    return chosen || null;
  }

  // 力度档位白名单（按长度降序排列，防止 Extra High / XHigh 被部分匹配为 High/Extra）
  const EFFORT_WHITELIST = ['Extra High', 'XHigh', 'Low', 'Medium', 'High', 'Extra', 'Minimal', 'Max'];
  // 中文推理深度到标准英文档位的反向映射，兼容客户端模型选择器汉化后的 DOM 文本
  const EFFORT_ZH_TO_EN = {
    '极低': 'Minimal',
    '極低': 'Minimal',
    '低思考': 'Low',
    '低': 'Low',
    '中等': 'Medium',
    '中': 'Medium',
    '高思考': 'High',
    '高': 'High',
    '超高': 'Extra High',
    '最高': 'Max'
  };
  const EFFORT_ZH_PARTS = Object.keys(EFFORT_ZH_TO_EN).sort((a, b) => b.length - a.length).join('|');
  // 预编译档位解析正则，避免 groupModelProduct 高频调用时重复编译 RegExp
  const EFFORT_REGEX_PARTS = EFFORT_WHITELIST.map(e => e.replace(/\s+/g, '\\s+')).join('|');
  const EFFORT_PAREN_RE = new RegExp(`^(.+?)\\s*[\\(（](${EFFORT_REGEX_PARTS}|${EFFORT_ZH_PARTS})[\\)）]\\s*$`, 'i');
  const EFFORT_SUFFIX_RE = new RegExp(`^(.+?)(?:\\s+(${EFFORT_REGEX_PARTS})|\\s*(${EFFORT_ZH_PARTS}))\\s*$`, 'i');
  const EFFORT_LABEL_ZH = {
    Minimal: '极低',
    Low: '低思考',
    Medium: '中等',
    High: '高思考',
    XHigh: '超高',
    Extra: '超高',
    'Extra High': '超高',
    Max: '最高'
  };
  const EFFORT_LABEL_TW = {
    Minimal: '極低',
    Low: '低思考',
    Medium: '中等',
    High: '高思考',
    XHigh: '超高',
    Extra: '超高',
    'Extra High': '超高',
    Max: '最高'
  };

  function normalizeEffortValue(raw) {
    if (typeof raw !== 'string') return null;
    const s = raw.trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').toLowerCase();
    if (!s) return null;
    if (Object.prototype.hasOwnProperty.call(EFFORT_ZH_TO_EN, s)) return EFFORT_ZH_TO_EN[s];
    if (s === 'x high' || s === 'xhigh') return 'XHigh';
    for (const item of EFFORT_WHITELIST) {
      if (item.toLowerCase() === s) return item;
    }
    return null;
  }

  /**
   * 拆分模型展示名与尾部重复档位括号，确保产品名与思考档位分离且不重复拼接。
   * 例如 "Gemini 4 Hydrogen (High) (High)" -> { baseLabel: "Gemini 4 Hydrogen", effort: "High" }
   */
  function splitModelDisplayAndEffort(displayText, explicitEffort = null) {
    let baseLabel = String(displayText || '').trim();
    let extractedEffort = normalizeEffortValue(explicitEffort || '');
    for (let i = 0; i < 4 && baseLabel; i++) {
      const mParen = baseLabel.match(EFFORT_PAREN_RE);
      if (mParen) {
        baseLabel = mParen[1].trim();
        if (!extractedEffort) extractedEffort = normalizeEffortValue(mParen[2]);
        continue;
      }
      const mSuffix = baseLabel.match(EFFORT_SUFFIX_RE);
      if (mSuffix) {
        baseLabel = mSuffix[1].trim();
        if (!extractedEffort) extractedEffort = normalizeEffortValue(mSuffix[2] || mSuffix[3]);
        continue;
      }
      break;
    }
    return {
      baseLabel,
      effort: extractedEffort || null
    };
  }

  /**
   * 核对 MODEL_PLACEHOLDER_* 原始 ID 与客户端配置/可用模型表的可靠映射关系：
   * 分别输出 rawPlaceholderId、stableModelId、displayName 与 effort；
   * 不要把未映射的原始占位 ID 直接冒充为已验证的实际路由模型。
   */
  function resolvePlaceholderModelInfo(rawInput, cascadeModelConfigs = [], availableModels = null) {
    const rawStr = typeof rawInput === 'string'
      ? rawInput.trim()
      : String(rawInput?.modelId || rawInput?.modelOrAlias?.model || rawInput?.modelRaw || rawInput?.model || rawInput?.modelExactId || '').trim();
    const isPlaceholder = /^model_placeholder_/i.test(rawStr);
    const configs = Array.isArray(cascadeModelConfigs) ? cascadeModelConfigs : [];
    const stripPrefix = s => String(s || '').trim().toLowerCase().replace(/^model_/, '');

    let matchedCfg = null;
    if (rawStr && configs.length) {
      const low = rawStr.toLowerCase();
      const stripped = stripPrefix(rawStr);
      matchedCfg = configs.find(c => {
        const mId = String(c?.modelId || '').trim().toLowerCase();
        const alias = String(c?.modelOrAlias?.model || '').trim().toLowerCase();
        return (mId && (mId === low || stripPrefix(mId) === stripped))
          || (alias && (alias === low || stripPrefix(alias) === stripped));
      }) || null;
    }

    let matchedAvailKey = null;
    let matchedAvailObj = null;
    if (!matchedCfg && rawStr && availableModels && typeof availableModels === 'object') {
      const low = rawStr.toLowerCase();
      const stripped = stripPrefix(rawStr);
      for (const [k, v] of Object.entries(availableModels)) {
        const vk = String(v?.model || '').trim().toLowerCase();
        if (k.toLowerCase() === low || (vk && (vk === low || stripPrefix(vk) === stripped))) {
          matchedAvailKey = k;
          matchedAvailObj = v;
          break;
        }
      }
    }

    const explicitDisplay = (rawInput && typeof rawInput === 'object')
      ? String(rawInput.modelDisplayName || rawInput.modelLabel || '').trim()
      : '';
    const rawRespModel = (rawInput && typeof rawInput === 'object')
      ? String(rawInput.responseModel || rawInput.chatStartMetadata?.model || '').trim()
      : '';

    const rawDisplay = matchedCfg?.label
      || matchedAvailObj?.displayName
      || (explicitDisplay && !/^model_placeholder_/i.test(explicitDisplay) ? explicitDisplay : '')
      || '';
    const split = splitModelDisplayAndEffort(rawDisplay, (rawInput && typeof rawInput === 'object') ? rawInput.effort : null);

    const stableFromCfg = matchedCfg?.modelId
      ? String(matchedCfg.modelId).trim().toLowerCase()
      : (matchedAvailKey ? String(matchedAvailKey).trim().toLowerCase() : null);
    const nonPlaceholderCfgId = (stableFromCfg && !/^model_placeholder_/i.test(stableFromCfg)) ? stableFromCfg : null;
    const rawStrSlug = (!isPlaceholder && rawStr && /\s/.test(rawStr) && matchedCfg?.modelId && !/^model_placeholder_/i.test(matchedCfg.modelId))
      ? matchedCfg.modelId.toLowerCase()
      : null;
    const derivedSlug = split.baseLabel
      ? `${split.baseLabel}${split.effort ? `-${split.effort}` : ''}`.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '')
      : null;
    const cleanNonPlaceholderRaw = (!isPlaceholder && rawStr && !/\s/.test(rawStr)) ? rawStr.toLowerCase() : null;
    const hasReliableMapping = Boolean(
      (matchedCfg && (matchedCfg.label || (matchedCfg.modelId && !/^model_placeholder_/i.test(matchedCfg.modelId))))
      || (matchedAvailObj && matchedAvailObj.displayName)
      || (rawDisplay && !/^model_placeholder_/i.test(rawDisplay))
      || (rawRespModel && !/^model_placeholder_/i.test(rawRespModel))
    );

    const mappingSource = matchedCfg
      ? 'cascadeModelConfigs'
      : (matchedAvailObj ? 'availableModels' : ((rawDisplay || rawRespModel) ? 'explicit_response' : (isPlaceholder ? 'unmapped_placeholder' : 'direct_id')));

    return {
      rawPlaceholderId: isPlaceholder ? rawStr : null,
      rawId: rawStr || null,
      stableModelId: nonPlaceholderCfgId || rawStrSlug || cleanNonPlaceholderRaw || (hasReliableMapping ? derivedSlug : null),
      displayName: split.baseLabel || null,
      effort: split.effort || null,
      isPlaceholder,
      isMapped: hasReliableMapping,
      isRoutedModelVerified: Boolean((rawRespModel && !/^model_placeholder_/i.test(rawRespModel)) || hasReliableMapping),
      mappingSource
    };
  }

  /**
   * 统一解析请求模型标识：支持字符串或对象入参、解析 MODEL_PLACEHOLDER_* 占位符并保留原始值以供回退对比
   */
  function resolveRequestedModelDisplay(rawRequested, cascadeModelConfigs = [], availableModels = null) {
    let rawStr = '';
    if (typeof rawRequested === 'string') {
      rawStr = rawRequested.trim();
    } else if (rawRequested && typeof rawRequested === 'object') {
      rawStr = String(
        rawRequested.model
        || rawRequested.alias
        || rawRequested.modelOrAlias?.model
        || rawRequested.modelOrAlias?.alias
        || rawRequested.choice?.value
        || rawRequested.modelId
        || ''
      ).trim();
    }
    if (!rawStr || /^unknown$/i.test(rawStr) || rawStr === 'unattributed') {
      return { text: null, rawId: null, stableId: null, effort: null, isPlaceholder: false, isResolved: false };
    }
    const phInfo = resolvePlaceholderModelInfo(rawStr, cascadeModelConfigs, availableModels);
    const low = rawStr.toLowerCase();
    const strippedLow = low.replace(/^model_/, '');
    const fbLabel = MODEL_USAGE_ID_FALLBACK_LABELS[low] || MODEL_USAGE_ID_FALLBACK_LABELS[strippedLow] || null;
    const effortText = phInfo.effort ? formatEffortLabel(phInfo.effort, 'en') : '';
    const baseDisplay = phInfo.displayName || '';
    let resolvedLabel = '';
    if (baseDisplay) {
      resolvedLabel = effortText && !baseDisplay.toLowerCase().includes(effortText.toLowerCase())
        ? `${baseDisplay} ${effortText}`
        : baseDisplay;
    } else if (fbLabel) {
      resolvedLabel = fbLabel.replace(/\s*\((High|Medium|Low|XHigh|Max|Extra High|Minimal)\)$/i, ' $1');
    } else if (phInfo.isPlaceholder && phInfo.stableModelId && !/^model_placeholder_/i.test(phInfo.stableModelId)) {
      resolvedLabel = phInfo.stableModelId;
    } else if (!phInfo.isPlaceholder && /^MODEL_/i.test(rawStr)) {
      resolvedLabel = normalizeModelId(rawStr) || rawStr;
    } else {
      resolvedLabel = rawStr;
    }
    const stableId = (phInfo.stableModelId && !/^model_placeholder_/i.test(phInfo.stableModelId))
      ? phInfo.stableModelId
      : (normalizeModelId(resolvedLabel) || normalizeModelId(rawStr) || null);
    const isResolved = Boolean(!phInfo.isPlaceholder || phInfo.isMapped || fbLabel);
    return {
      text: resolvedLabel || rawStr,
      rawId: rawStr,
      stableId,
      effort: phInfo.effort || null,
      isPlaceholder: phInfo.isPlaceholder,
      isResolved
    };
  }

  /**
   * 档位展示映射：默认/英文返回标准英文名（如 Extra High），中文面板按繁简返回对照标签
   * @param {string} effort 原始力度值
   * @param {string} [lang='en'] 语言代码（'en' | 'zh-CN' | 'zh-TW'）
   */
  function formatEffortLabel(effort, lang = 'en') {
    if (!effort) return '';
    const norm = normalizeEffortValue(effort);
    if (!norm) return String(effort);
    const l = typeof lang === 'string' ? lang.trim().toLowerCase() : 'en';
    if (l === 'zh-cn' || l === 'zh-hans' || l === 'zh') {
      return EFFORT_LABEL_ZH[norm] || norm;
    }
    if (l === 'zh-tw' || l === 'zh-hant' || l === 'tw') {
      return EFFORT_LABEL_TW[norm] || norm;
    }
    return norm;
  }

  /**
   * 按名称或准确 ID 前缀识别厂商（不使用模糊子串匹配）
   */
  function detectModelVendor(productLabel, modelId) {
    const candidates = [productLabel, modelId]
      .filter(v => typeof v === 'string' && v.trim())
      .map(v => v.trim().toLowerCase());
    for (const c of candidates) {
      if (c.startsWith('product:google:')) return 'Google';
      if (c.startsWith('product:anthropic:')) return 'Anthropic';
      if (c.startsWith('product:openai:')) return 'OpenAI';
      if (c.startsWith('product:deepseek:')) return 'DeepSeek';
      if (/^(?:models\/)?(?:gemini|google|gemma|imagen|veo)\b/.test(c)) return 'Google';
      if (/^(?:models\/)?(?:claude|anthropic)\b/.test(c)) return 'Anthropic';
      if (/^(?:models\/)?(?:gpt|openai|o1|o3|o4|chatgpt|codex)\b/.test(c)) return 'OpenAI';
      if (/^(?:models\/)?deepseek\b/.test(c)) return 'DeepSeek';
    }
    return '其他';
  }

  /**
   * 模型产品分组纯函数：
   * 将同一产品的不同力度档位归为同一个 productKey；
   * Carbon/Argon 等产品后缀、版本号与代际保持独立，不进行模糊合并。
   */
  function groupModelProduct(config) {
    const obj = (config && typeof config === 'object') ? config : { label: typeof config === 'string' ? config : '' };
    const cm = obj.chatModel || obj;
    const rawId = String(cm.modelId || cm.model_id || cm.modelOrAlias?.model || cm.model_or_alias?.model || cm.modelRaw || (typeof config === 'string' ? config : '') || '').trim();
    const rawLabel = String(cm.label || cm.modelDisplayName || cm.model_display_name || cm.displayName || cm.display_name || cm.model || '').trim();
    const explicitEffort = normalizeEffortValue(cm.effort || cm.thinkingEffort || cm.thinking_effort || cm.reasoningEffort || cm.reasoning_effort || obj.effort || '');

    let effort = explicitEffort;
    let productLabel = rawLabel;

    // 仅当末尾括号（半角或全角）或后缀属于白名单档位词时才拆分为 effort（复用模块级预编译正则）
    const parenRe = EFFORT_PAREN_RE;
    const suffixRe = EFFORT_SUFFIX_RE;

    if (productLabel) {
      const mParen = productLabel.match(parenRe);
      if (mParen) {
        productLabel = mParen[1].trim();
        if (!effort) effort = normalizeEffortValue(mParen[2]);
      } else {
        const mSuffix = productLabel.match(suffixRe);
        if (mSuffix) {
          productLabel = mSuffix[1].trim();
          if (!effort) effort = normalizeEffortValue(mSuffix[2]);
        }
      }
    }

    if (!productLabel && rawId) {
      const idEffortRe = /^(.+?)[-_](extra[-_]?high|x[-_]?high|low|medium|high|extra|minimal|max)$/i;
      const mId = rawId.match(idEffortRe);
      if (mId) {
        productLabel = mId[1].trim();
        if (!effort) effort = normalizeEffortValue(mId[2]);
      } else {
        productLabel = rawId;
      }
    }

    if (!productLabel) productLabel = 'Unknown';
    const vendor = detectModelVendor(productLabel, rawId);
    const vendorSlugMap = { Google: 'google', Anthropic: 'anthropic', OpenAI: 'openai', DeepSeek: 'deepseek', 其他: 'other' };
    let slug = productLabel
      .toLowerCase()
      .replace(/[^a-z0-9.\u4e00-\u9fa5]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const pkMatch = rawId.toLowerCase().match(/^product:(google|anthropic|openai|deepseek|other):(.+)$/);
    if (pkMatch && productLabel.toLowerCase() === rawId.toLowerCase()) {
      slug = pkMatch[2];
    }
    const productKey = `product:${vendorSlugMap[vendor] || 'other'}:${slug || rawId.toLowerCase() || 'unknown'}`;

    return {
      productKey,
      productLabel,
      vendor,
      effort: effort || null
    };
  }

  /**
   * 1000 进制 K 换算格式化，全项目统一口径（如 512000 -> 512K, 786432 -> 786.4K）
   */
  function formatTokensK(v) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const num = Number(v);
    if (num >= 1e6) return `${parseFloat((num / 1e6).toFixed(2))}M`;
    if (num >= 1000) return `${parseFloat((num / 1000).toFixed(1))}K`;
    return Math.round(num).toLocaleString('en-US');
  }

  /**
   * 判定单条记录是否为有效的实测速度样本
   */
  // =========================================================================
  // 统一速度计算函数、短流式自动降级端到端与异常上限防护
  // =========================================================================
  const MIN_SETTLED_STREAM_SEC = 0.45;
  const MAX_REASONABLE_TPS = 1500;
  const SPEED_ANOMALY_HOVER_HINT = '耗时过短，速度不可靠';
  const speedAnomalyLogs = [];
  const speedAnomalyLoggedKeys = new Set();

  function getSpeedAnomalyHoverHint(lang = 'zh-CN') {
    if (lang !== 'zh-CN' && lang !== 'zh-TW') return 'Duration too short, speed unreliable';
    if (lang === 'zh-TW') return '耗時過短，速度不可靠';
    return SPEED_ANOMALY_HOVER_HINT;
  }

  function recordSpeedAnomalyLog(entry) {
    if (!entry || typeof entry !== 'object') return;
    const dedupKey = [
      entry.callId || '',
      entry.outputTokens ?? '',
      entry.ttftSec ?? '',
      entry.streamingSec ?? '',
      entry.durationSec ?? '',
      entry.mode || ''
    ].join('|');
    if (speedAnomalyLoggedKeys.has(dedupKey)) return;
    speedAnomalyLoggedKeys.add(dedupKey);
    if (speedAnomalyLoggedKeys.size > 400) {
      const firstKey = speedAnomalyLoggedKeys.values().next().value;
      if (firstKey !== undefined) speedAnomalyLoggedKeys.delete(firstKey);
    }
    speedAnomalyLogs.push(entry);
    if (speedAnomalyLogs.length > 200) {
      speedAnomalyLogs.splice(0, speedAnomalyLogs.length - 200);
    }
    if (entry.emitConsole !== false && typeof console !== 'undefined' && typeof console.warn === 'function') {
      try {
        console.warn(
          `[ContextMeter][SpeedAnomaly] 速度超合理上限 (> ${MAX_REASONABLE_TPS} tok/s)，已判异常并显示 — | ` +
          `outputTokens=${entry.outputTokens} ttftSec=${entry.ttftSec} streamingSec=${entry.streamingSec} durationSec=${entry.durationSec} computedTps=${entry.computedTps} source=${entry.source}`
        );
      } catch { }
    }
  }

  function getSpeedAnomalyLogs() {
    return speedAnomalyLogs.slice();
  }

  function resetSpeedAnomalyLogsForTest() {
    speedAnomalyLogs.length = 0;
    speedAnomalyLoggedKeys.clear();
  }

  function parseOptionalNonNegNum(val) {
    if (val === undefined || val === null || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function parseOptionalPosNum(val) {
    if (val === undefined || val === null || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  /**
   * 统一速度计算函数：
   * 1) 流式口径下若 streamingSec < 0.45 或 isSettledStream === false，自动改用端到端速度 output / (ttft + streaming) 并标注「端到端」；
   * 2) 端到端速度也算不出来时返回 displayText: '—'；
   * 3) 任何算出的速度 > 1500 tok/s 判为异常，返回 tps: null, displayText: '—', hoverHint: '耗时过短，速度不可靠'，并记一条带原始四值的日志。
   */
  function computeUnifiedDisplaySpeed(sample, options = {}) {
    const lang = options.lang || 'zh-CN';
    const isEn = lang !== 'zh-CN' && lang !== 'zh-TW';
    const isTw = lang === 'zh-TW';
    const requestedMode = normalizeSpeedDisplayMode(options.mode || 'streaming');
    const decimals = Number.isInteger(options.decimals) ? Math.max(0, Math.min(2, options.decimals)) : 1;
    const source = String(options.source || 'display');
    const shouldLog = options.logAnomaly !== false;

    const e2eTag = isEn ? 'End-to-End' : (isTw ? '端到端' : '端到端');
    const streamTag = isEn ? 'Streaming' : (isTw ? '累計串流' : '累计流式');
    const anomalyHint = getSpeedAnomalyHoverHint(lang);

    if (!sample || typeof sample !== 'object') {
      return {
        valid: false,
        tps: null,
        rawTps: null,
        displayText: '—',
        compactText: '',
        actualKind: requestedMode === 'e2e' ? 'e2e' : 'streaming',
        kindLabel: requestedMode === 'e2e' ? e2eTag : streamTag,
        degradedToE2e: false,
        isAnomaly: false,
        hoverHint: '',
        reason: 'missing_sample',
        raw: { outputTokens: null, ttftSec: null, streamingSec: null, durationSec: null }
      };
    }

    const outputTokens = parseOptionalNonNegNum(sample.outputTokens ?? sample.output);
    const ttftSec = parseOptionalNonNegNum(sample.ttftSec ?? sample.ttft);
    const streamingSec = parseOptionalNonNegNum(sample.streamingSec);
    const rawDurationSec = parseOptionalPosNum(sample.durationSec ?? sample.totalDurationSec ?? sample.duration);
    const summedDurationSec = (ttftSec !== null && streamingSec !== null && (ttftSec + streamingSec) > 0)
      ? (ttftSec + streamingSec)
      : null;
    const durationSec = summedDurationSec ?? rawDurationSec ?? (streamingSec !== null && streamingSec > 0 ? streamingSec : null);

    const raw = {
      outputTokens,
      ttftSec,
      streamingSec,
      durationSec
    };

    const providedStreamTps = parseOptionalPosNum(sample.streamingTps ?? sample.streamSpeed);
    const providedE2eTps = parseOptionalPosNum(sample.tps ?? sample.overallTps);

    const computedStreamTps = (outputTokens !== null && outputTokens > 0 && streamingSec !== null && streamingSec > 0)
      ? (outputTokens / streamingSec)
      : providedStreamTps;
    const computedE2eTps = (outputTokens !== null && outputTokens > 0 && durationSec !== null && durationSec > 0)
      ? (outputTokens / durationSec)
      : providedE2eTps;

    const explicitUnsettled = sample.isSettledStream === false || sample.isWarmingStream === true || sample.phase === 'warming';
    const hasShortStreamSec = streamingSec !== null && streamingSec < MIN_SETTLED_STREAM_SEC;
    const isSettledStream = !explicitUnsettled && !hasShortStreamSec && (
      streamingSec !== null ? streamingSec >= MIN_SETTLED_STREAM_SEC : (computedStreamTps !== null)
    );

    const formatTpsNum = (val) => Number(val.toFixed(decimals));
    const buildAnomaly = (computedTps, actualKind, degradedToE2e) => {
      if (shouldLog) {
        recordSpeedAnomalyLog({
          atMs: Date.now(),
          atIso: new Date().toISOString(),
          callId: sample.callId || null,
          source,
          mode: requestedMode,
          actualKind,
          outputTokens,
          ttftSec,
          streamingSec,
          durationSec,
          computedTps: Number(computedTps.toFixed(1)),
          emitConsole: options.emitConsole !== false
        });
      }
      return {
        valid: false,
        tps: null,
        rawTps: computedTps,
        displayText: '—',
        compactText: '—',
        actualKind,
        kindLabel: actualKind === 'e2e' ? e2eTag : streamTag,
        degradedToE2e: Boolean(degradedToE2e),
        isAnomaly: true,
        hoverHint: anomalyHint,
        reason: 'exceeds_max_reasonable_tps',
        raw
      };
    };

    const buildUnavailable = (actualKind, degradedToE2e) => ({
      valid: false,
      tps: null,
      rawTps: null,
      displayText: '—',
      compactText: '',
      actualKind,
      kindLabel: actualKind === 'e2e' ? e2eTag : streamTag,
      degradedToE2e: Boolean(degradedToE2e),
      isAnomaly: false,
      hoverHint: '',
      reason: 'uncalculable',
      raw
    });

    const buildValid = (rawVal, actualKind, degradedToE2e) => {
      const rounded = formatTpsNum(rawVal);
      const txt = `${decimals === 0 ? Math.round(rawVal) : rounded} tok/s`;
      return {
        valid: true,
        tps: rounded,
        rawTps: rawVal,
        displayText: txt,
        compactText: txt,
        actualKind,
        kindLabel: actualKind === 'e2e' ? e2eTag : streamTag,
        degradedToE2e: Boolean(degradedToE2e),
        isAnomaly: false,
        hoverHint: '',
        reason: degradedToE2e ? 'degraded_short_stream_to_e2e' : 'ok',
        raw
      };
    };

    // 模式 1：用户明确选择端到端口径
    if (requestedMode === 'e2e') {
      if (computedE2eTps === null) return buildUnavailable('e2e', false);
      if (computedE2eTps > MAX_REASONABLE_TPS) return buildAnomaly(computedE2eTps, 'e2e', false);
      return buildValid(computedE2eTps, 'e2e', false);
    }

    // 模式 2：默认流式口径
    // 2a) streamingSec < 0.45 或 isSettledStream === false：不使用流式速度，自动改用端到端速度并标注「端到端」
    const isExplicitShortOrUnsettled = Boolean(explicitUnsettled || hasShortStreamSec);
    if (!isSettledStream || computedStreamTps === null) {
      if (computedE2eTps === null) {
        return buildUnavailable('e2e', isExplicitShortOrUnsettled);
      }
      if (computedE2eTps > MAX_REASONABLE_TPS) {
        return buildAnomaly(computedE2eTps, 'e2e', isExplicitShortOrUnsettled);
      }
      return buildValid(computedE2eTps, 'e2e', isExplicitShortOrUnsettled);
    }

    // 2c) 合理上限校验：超过 1500 tok/s 判为异常，显示「—」并悬停提示「耗时过短，速度不可靠」
    if (computedStreamTps > MAX_REASONABLE_TPS) {
      return buildAnomaly(computedStreamTps, 'streaming', false);
    }
    return buildValid(computedStreamTps, 'streaming', false);
  }

  function isValidSpeedSample(call) {
    if (!call || typeof call !== 'object') return false;
    if (call.status !== 'final') return false;
    if (call.isEstimated === true || call.isSynthetic === true) return false;
    const out = Number(call.outputTokens);
    const dur = Number(call.durationSec);
    if (!Number.isFinite(out) || out <= 0) return false;
    if (!Number.isFinite(dur) || dur <= 0) return false;
    // 排除端到端速度超过 1500 tok/s 的异常样本，避免拉高历史平均速度与速度对比页
    const e2eTps = out / dur;
    if (!Number.isFinite(e2eTps) || e2eTps > MAX_REASONABLE_TPS) return false;
    if (call.tps != null && Number.isFinite(Number(call.tps)) && Number(call.tps) > MAX_REASONABLE_TPS) return false;
    return true;
  }

  /**
   * 实时请求逐条表速度口径与详情流式拆解：
   * - 默认速度列与排序严格采用「端到端速度」= 输出 Token ÷ 实际派发至结束的未舍入总秒数（含首字等待），不拿流式峰值兜底
   * - 流式速度单独放入 streamingDetail 供单条请求详情展示，极短窗口 (<0.2s) 标「短样本」及原始时长
   * - 批量到达、缺起止事件、粗粒度计时或段不匹配按可信度标 observed / unavailable
   */
  function resolveRequestTableSpeed(rec) {
    if (!rec || typeof rec !== 'object') {
      return {
        calculable: false,
        speed: null,
        rawSpeed: null,
        sortValue: null,
        source: 'unavailable',
        reasonCode: 'missing_record',
        rawDurationSec: null,
        durationSource: 'missing',
        outputTokens: 0,
        streamingDetail: {
          calculable: false,
          speed: null,
          rawSpeed: null,
          reliability: 'unavailable',
          isShortStream: false,
          rawStreamingSec: null,
          outputCountSource: 'missing',
          streamingDurationSource: 'missing',
          reasonCode: 'missing_record'
        }
      };
    }

    const outp = Math.max(0, Number(rec.outputTokens ?? 0) || 0);
    const isStreaming = rec.status === 'streaming' || String(rec.outcomeStatus || '').toLowerCase() === 'streaming';
    const dispatchedAtMs = Number.isFinite(Number(rec.dispatchedAtMs)) && Number(rec.dispatchedAtMs) > 0 ? Number(rec.dispatchedAtMs) : null;
    const completedAtMs = Number.isFinite(Number(rec.completedAtMs)) && Number(rec.completedAtMs) > 0 ? Number(rec.completedAtMs) : null;
    const firstTokenAtMs = Number.isFinite(Number(rec.firstTokenAtMs)) && Number(rec.firstTokenAtMs) > 0 ? Number(rec.firstTokenAtMs) : null;
    const ttftRaw = rec.ttftSec != null && Number.isFinite(Number(rec.ttftSec)) && Number(rec.ttftSec) >= 0 ? Number(rec.ttftSec) : null;
    const sSecRaw = rec.streamingSec != null && Number.isFinite(Number(rec.streamingSec)) && Number(rec.streamingSec) >= 0 ? Number(rec.streamingSec) : null;
    const explicitRawDur = rec.rawDurationSec != null && Number.isFinite(Number(rec.rawDurationSec)) && Number(rec.rawDurationSec) > 0
      ? Number(rec.rawDurationSec)
      : null;
    const durField = rec.durationSec != null && Number.isFinite(Number(rec.durationSec)) && Number(rec.durationSec) > 0
      ? Number(rec.durationSec)
      : null;

    // 优先使用未舍入的派发至完成原始时长，其次使用 ttftSec + streamingSec，再次使用原始 durationSec
    let rawDurationSec = null;
    let durationSource = 'missing';
    if (rec.untrustedTiming === true || rec.timingUnlinked === true) {
      rawDurationSec = null;
      durationSource = 'unlinked';
    } else if (dispatchedAtMs !== null && completedAtMs !== null && completedAtMs > dispatchedAtMs) {
      rawDurationSec = (completedAtMs - dispatchedAtMs) / 1000;
      durationSource = 'dispatch_to_complete_timestamps';
    } else if (explicitRawDur !== null) {
      rawDurationSec = explicitRawDur;
      durationSource = 'raw_duration_field';
    } else if (ttftRaw !== null && sSecRaw !== null && (ttftRaw + sSecRaw) > 0) {
      rawDurationSec = ttftRaw + sSecRaw;
      durationSource = 'ttft_plus_streaming';
    } else if (durField !== null) {
      rawDurationSec = durField;
      durationSource = 'duration_field';
    }

    const outputCountSource = rec.outputCountSource || (rec.isEstimated ? 'estimated_output' : (outp > 0 ? 'host_usage_output_tokens' : 'missing'));
    const rawStreamSecFromTs = (firstTokenAtMs !== null && completedAtMs !== null && completedAtMs > firstTokenAtMs)
      ? (completedAtMs - firstTokenAtMs) / 1000
      : null;
    const effectiveStreamSec = rawStreamSecFromTs !== null ? rawStreamSecFromTs : sSecRaw;
    const streamingDurationSource = rec.streamingDurationSource
      || (rawStreamSecFromTs !== null ? 'first_to_last_token_timestamps' : (sSecRaw !== null ? 'host_streaming_duration' : 'missing'));

    const timingGranularityMs = Number.isFinite(Number(rec.timingGranularityMs)) ? Number(rec.timingGranularityMs) : null;
    const isCoarseTiming = timingGranularityMs !== null && timingGranularityMs >= 500;
    const segmentMismatch = rec.segmentMismatch === true || rec.outputDurationMismatch === true;
    const isBatchArrival = Boolean(
      rec.batchArrival === true
      || (effectiveStreamSec !== null && effectiveStreamSec <= 0)
      || (effectiveStreamSec === null && ttftRaw !== null && rawDurationSec !== null && rawDurationSec <= ttftRaw)
    );

    let streamingDetail;
    if (isStreaming) {
      streamingDetail = {
        calculable: false,
        speed: null,
        rawSpeed: null,
        reliability: 'in_progress',
        isShortStream: false,
        rawStreamingSec: effectiveStreamSec,
        outputCountSource,
        streamingDurationSource,
        reasonCode: 'in_progress'
      };
    } else if (outp <= 0) {
      streamingDetail = {
        calculable: false,
        speed: null,
        rawSpeed: null,
        reliability: 'unavailable',
        isShortStream: false,
        rawStreamingSec: effectiveStreamSec,
        outputCountSource,
        streamingDurationSource,
        reasonCode: 'no_output_tokens'
      };
    } else if (rec.untrustedTiming === true || rec.timingUnlinked === true || segmentMismatch) {
      streamingDetail = {
        calculable: false,
        speed: null,
        rawSpeed: null,
        reliability: 'unavailable',
        isShortStream: false,
        rawStreamingSec: effectiveStreamSec,
        outputCountSource,
        streamingDurationSource,
        reasonCode: segmentMismatch ? 'segment_mismatch' : 'unlinked_timing'
      };
    } else if (isBatchArrival) {
      streamingDetail = {
        calculable: false,
        speed: null,
        rawSpeed: null,
        reliability: 'unavailable',
        isShortStream: false,
        rawStreamingSec: effectiveStreamSec,
        outputCountSource,
        streamingDurationSource,
        reasonCode: 'batch_arrival_non_streaming'
      };
    } else if (effectiveStreamSec === null || effectiveStreamSec <= 0) {
      streamingDetail = {
        calculable: false,
        speed: null,
        rawSpeed: null,
        reliability: 'unavailable',
        isShortStream: false,
        rawStreamingSec: null,
        outputCountSource,
        streamingDurationSource,
        reasonCode: 'missing_streaming_duration'
      };
    } else {
      const rawStreamSpeed = outp / effectiveStreamSec;
      const isShortStream = effectiveStreamSec < 0.2;
      let reliability = 'measured';
      let detailReason = null;
      if (isShortStream) {
        reliability = 'short_sample';
        detailReason = 'short_streaming_window';
      } else if (isCoarseTiming || rec.isObservedOnly === true) {
        reliability = 'observed';
        detailReason = isCoarseTiming ? 'coarse_timing_granularity' : 'observed_only';
      }
      streamingDetail = {
        calculable: true,
        speed: Number(rawStreamSpeed.toFixed(1)),
        rawSpeed: rawStreamSpeed,
        reliability,
        isShortStream,
        rawStreamingSec: effectiveStreamSec,
        outputCountSource,
        streamingDurationSource,
        reasonCode: detailReason
      };
    }

    if (isStreaming) {
      return {
        calculable: false,
        hasValidE2e: false,
        speed: null,
        endToEndTps: null,
        rawSpeed: null,
        sortValue: null,
        e2eSortValue: null,
        source: 'streaming_live',
        status: 'in_progress',
        reasonCode: outp > 0 ? 'in_progress' : 'awaiting_first_token',
        rawDurationSec,
        durationSource,
        outputTokens: outp,
        streamingDetail
      };
    }

    if (outp <= 0) {
      return {
        calculable: false,
        hasValidE2e: false,
        speed: null,
        endToEndTps: null,
        rawSpeed: null,
        sortValue: null,
        e2eSortValue: null,
        source: 'unavailable',
        status: 'unavailable',
        reasonCode: 'no_output_tokens',
        rawDurationSec,
        durationSource,
        outputTokens: 0,
        streamingDetail
      };
    }

    if (rawDurationSec === null || rawDurationSec <= 0 || segmentMismatch) {
      return {
        calculable: false,
        hasValidE2e: false,
        speed: null,
        endToEndTps: null,
        rawSpeed: null,
        sortValue: null,
        e2eSortValue: null,
        source: 'unavailable',
        status: 'unavailable',
        reasonCode: segmentMismatch ? 'segment_mismatch' : (durationSource === 'unlinked' ? 'unlinked_timing' : 'missing_trusted_duration'),
        rawDurationSec,
        durationSource,
        outputTokens: outp,
        streamingDetail
      };
    }

    const rawE2e = outp / rawDurationSec;
    const roundedE2e = Number(rawE2e.toFixed(1));
    return {
      calculable: true,
      hasValidE2e: true,
      speed: roundedE2e,
      endToEndTps: roundedE2e,
      rawSpeed: rawE2e,
      sortValue: rawE2e,
      e2eSortValue: rawE2e,
      source: 'e2e',
      status: isCoarseTiming ? 'observed' : 'measured',
      reasonCode: isCoarseTiming ? 'coarse_timing_granularity' : null,
      rawDurationSec,
      durationSource,
      outputTokens: outp,
      streamingDetail
    };
  }

  /**
   * 实时请求表「端到端速度」排序比较器：
   * - 进行中置顶
   * - 有效端到端样本按未舍入 rawSpeed 降序，与表格默认速度列共用同一未舍入值
   * - 无有效输出或缺少可信起止时长的记录统一排在所有有效样本之后
   */
  function compareRequestRowsByE2eSpeed(a, b) {
    const aLive = (a?.status === 'streaming' || String(a?.outcomeStatus || '').toLowerCase() === 'streaming') ? 1 : 0;
    const bLive = (b?.status === 'streaming' || String(b?.outcomeStatus || '').toLowerCase() === 'streaming') ? 1 : 0;
    if (bLive !== aLive) return bLive - aLive;
    const sa = resolveRequestTableSpeed(a);
    const sb = resolveRequestTableSpeed(b);
    if (sb.calculable !== sa.calculable) return sb.calculable ? 1 : -1;
    if (sa.calculable && sb.calculable) {
      const diff = sb.sortValue - sa.sortValue;
      if (Math.abs(diff) > 1e-12) return diff > 0 ? 1 : -1;
    }
    const tb = Number(b?.timestamp) || 0;
    const ta = Number(a?.timestamp) || 0;
    if (tb !== ta) return tb - ta;
    return String(b?.callId || '').localeCompare(String(a?.callId || ''));
  }

  /**
   * 逐条请求速率统一口径：默认保留向后兼容流式优先口径，传 { mode: 'e2e' } 返回实时请求表端到端速度；同时附带 e2e 与 streamingDetail
   */
  function resolveRequestRowSpeed(rec, opts = {}) {
    if (opts && opts.mode === 'e2e') {
      return resolveRequestTableSpeed(rec);
    }
    const tableInfo = resolveRequestTableSpeed(rec);
    const attachE2eMeta = (obj) => ({
      ...obj,
      hasValidE2e: Boolean(tableInfo.hasValidE2e),
      endToEndTps: tableInfo.endToEndTps ?? null,
      e2eSortValue: tableInfo.e2eSortValue ?? null,
      e2e: tableInfo,
      streamingDetail: tableInfo.streamingDetail
    });
    if (!rec || typeof rec !== 'object') {
      return attachE2eMeta({ calculable: false, speed: null, rawSpeed: null, source: 'unavailable', reasonCode: 'missing_record', isShortStream: false });
    }
    const outp = Math.max(0, Number(rec.outputTokens ?? 0) || 0);
    const isStreaming = rec.status === 'streaming' || String(rec.outcomeStatus || '').toLowerCase() === 'streaming';
    const sSecRaw = rec.streamingSec != null && Number.isFinite(Number(rec.streamingSec)) ? Number(rec.streamingSec) : null;
    const durRaw = rec.durationSec != null && Number.isFinite(Number(rec.durationSec)) && Number(rec.durationSec) > 0 ? Number(rec.durationSec) : null;
    const ttftRaw = rec.ttftSec != null && Number.isFinite(Number(rec.ttftSec)) && Number(rec.ttftSec) >= 0 ? Number(rec.ttftSec) : null;
    const sTpsRaw = rec.streamingTps != null && Number.isFinite(Number(rec.streamingTps)) && Number(rec.streamingTps) > 0 ? Number(rec.streamingTps) : null;
    const tpsRaw = rec.tps != null && Number.isFinite(Number(rec.tps)) && Number(rec.tps) > 0 ? Number(rec.tps) : null;

    if (outp <= 0) {
      return attachE2eMeta({
        calculable: false,
        speed: null,
        rawSpeed: null,
        source: isStreaming ? 'waiting' : 'unavailable',
        reasonCode: isStreaming ? 'awaiting_first_token' : 'no_output_tokens',
        isShortStream: false,
        streamingSec: sSecRaw,
        durationSec: durRaw
      });
    }

    if (sTpsRaw !== null && !(sSecRaw !== null && sSecRaw <= 0)) {
      const exactRaw = (sSecRaw !== null && sSecRaw > 0) ? (outp / sSecRaw) : sTpsRaw;
      const calcVal = (sSecRaw !== null && sSecRaw > 0) ? exactRaw : sTpsRaw;
      return attachE2eMeta({
        calculable: true,
        speed: Number(calcVal.toFixed(1)),
        rawSpeed: calcVal,
        source: 'streaming',
        reasonCode: null,
        isShortStream: sSecRaw !== null && sSecRaw < 0.2,
        streamingSec: sSecRaw,
        durationSec: durRaw
      });
    }

    if (sSecRaw !== null && sSecRaw > 0) {
      const calcRaw = outp / sSecRaw;
      return attachE2eMeta({
        calculable: true,
        speed: Number(calcRaw.toFixed(1)),
        rawSpeed: calcRaw,
        source: 'streaming',
        reasonCode: null,
        isShortStream: sSecRaw < 0.2,
        streamingSec: sSecRaw,
        durationSec: durRaw
      });
    }

    if ((sSecRaw !== null && sSecRaw <= 0) || (sSecRaw === null && ttftRaw !== null && durRaw !== null && durRaw <= ttftRaw)) {
      return attachE2eMeta({
        calculable: false,
        speed: null,
        rawSpeed: null,
        source: 'unavailable',
        reasonCode: 'non_streaming_final',
        isShortStream: false,
        streamingSec: sSecRaw,
        durationSec: durRaw
      });
    }

    if (durRaw === null || durRaw <= 0) {
      return attachE2eMeta({
        calculable: false,
        speed: null,
        rawSpeed: null,
        source: 'unavailable',
        reasonCode: 'missing_duration',
        isShortStream: false,
        streamingSec: sSecRaw,
        durationSec: durRaw
      });
    }

    if (!isStreaming && sSecRaw === null && tpsRaw !== null && outp >= 20) {
      const calcOverall = durRaw > 0 ? (outp / durRaw) : tpsRaw;
      return attachE2eMeta({
        calculable: true,
        speed: Number(calcOverall.toFixed(1)),
        rawSpeed: calcOverall,
        source: 'overall',
        reasonCode: null,
        isShortStream: false,
        streamingSec: null,
        durationSec: durRaw
      });
    }

    return attachE2eMeta({
      calculable: false,
      speed: null,
      rawSpeed: null,
      source: 'unavailable',
      reasonCode: 'missing_streaming_duration',
      isShortStream: false,
      streamingSec: sSecRaw,
      durationSec: durRaw
    });
  }

  /**
   * 汇总当前会话的平均/峰值/最近生成速度（与纯流式口径对齐，同时保留端到端全套指标供口径切换）
   */
  function summarizeSessionSpeed(sessionCalls, fallbackSpeed = null) {
    let count = 0;
    let totalOutputTokens = 0;
    let totalDurationSec = 0;
    let singleOverallTps = null;
    let peakOverallTps = null;
    let recentOverallTps = null;
    let recentOverallAtMs = null;

    let streamCount = 0;
    let totalStreamTokens = 0;
    let totalStreamingSec = 0;
    let singleStreamTps = null;
    let peakStreamTps = null;
    let recentStreamTps = null;
    let recentStreamAtMs = null;

    const list = Array.isArray(sessionCalls) ? sessionCalls : [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!isValidSpeedSample(c)) continue;
      const out = Number(c.outputTokens);
      const dur = Number(c.durationSec);
      const ts = Number.isFinite(Number(c.timestamp)) && Number(c.timestamp) > 0 ? Number(c.timestamp) : null;
      const sampleOverall = out / dur;
      count += 1;
      totalOutputTokens += out;
      totalDurationSec += dur;
      if (count === 1) singleOverallTps = c.tps;
      if (peakOverallTps === null || sampleOverall > peakOverallTps) peakOverallTps = sampleOverall;
      if (recentOverallAtMs === null || ts === null || ts >= recentOverallAtMs) {
        recentOverallTps = sampleOverall;
        recentOverallAtMs = ts ?? recentOverallAtMs;
      }

      let sSec = Number(c.streamingSec);
      const sTps = Number(c.streamingTps ?? c.streamSpeed);
      if ((!Number.isFinite(sSec) || sSec < MIN_SETTLED_STREAM_SEC) && Number.isFinite(sTps) && sTps > 0 && sTps <= MAX_REASONABLE_TPS && (c.streamingSec === undefined || c.streamingSec === null)) {
        sSec = out / sTps;
      }
      const isSampleStreamSettled = c.isSettledStream !== false && Number.isFinite(sSec) && sSec >= MIN_SETTLED_STREAM_SEC;
      if (isSampleStreamSettled) {
        const sampleStream = (Number.isFinite(sTps) && sTps > 0 && !(Number.isFinite(Number(c.streamingSec)) && Number(c.streamingSec) >= MIN_SETTLED_STREAM_SEC))
          ? sTps
          : (out / sSec);
        // 排除 > 1500 tok/s 异常流式样本，防止拉高会话历史均值
        if (Number.isFinite(sampleStream) && sampleStream > 0 && sampleStream <= MAX_REASONABLE_TPS) {
          streamCount += 1;
          totalStreamTokens += out;
          totalStreamingSec += sSec;
          if (streamCount === 1) singleStreamTps = (Number.isFinite(sTps) && sTps > 0 && sTps <= MAX_REASONABLE_TPS) ? sTps : null;
          if (peakStreamTps === null || sampleStream > peakStreamTps) peakStreamTps = sampleStream;
          if (recentStreamAtMs === null || ts === null || ts >= recentStreamAtMs) {
            recentStreamTps = sampleStream;
            recentStreamAtMs = ts ?? recentStreamAtMs;
          }
        }
      }
    }

    if (count > 0 && totalDurationSec > 0 && totalOutputTokens > 0) {
      const avgOverallTps = (count === 1 && Number.isFinite(Number(singleOverallTps)) && Number(singleOverallTps) > 0)
        ? Number(Number(singleOverallTps).toFixed(1))
        : Number((totalOutputTokens / totalDurationSec).toFixed(1));
      let avgStreamTps = null;
      if (streamCount > 0 && totalStreamingSec >= 0.05 && totalStreamTokens > 0) {
        avgStreamTps = (streamCount === 1 && Number.isFinite(Number(singleStreamTps)) && Number(singleStreamTps) > 0)
          ? Number(Number(singleStreamTps).toFixed(1))
          : Number((totalStreamTokens / totalStreamingSec).toFixed(1));
      }
      return {
        avgTps: avgStreamTps ?? avgOverallTps,
        avgStreamTps,
        avgOverallTps,
        peakStreamTps: peakStreamTps !== null ? Number(peakStreamTps.toFixed(1)) : null,
        peakOverallTps: peakOverallTps !== null ? Number(peakOverallTps.toFixed(1)) : null,
        recentStreamTps: recentStreamTps !== null ? Number(recentStreamTps.toFixed(1)) : null,
        recentOverallTps: recentOverallTps !== null ? Number(recentOverallTps.toFixed(1)) : null,
        recentSampleAtMs: recentStreamAtMs ?? recentOverallAtMs ?? null,
        count,
        streamCount,
        totalOutputTokens,
        totalStreamTokens: streamCount > 0 ? totalStreamTokens : 0,
        totalDurationSec: Number(totalDurationSec.toFixed(2)),
        totalStreamingSec: totalStreamingSec >= 0.05 ? Number(totalStreamingSec.toFixed(2)) : null,
        isFallback: false
      };
    }

    if (fallbackSpeed && !fallbackSpeed.isSampleSparse) {
      const fbUnifiedStream = computeUnifiedDisplaySpeed(fallbackSpeed, { mode: 'streaming', source: 'session_avg_fallback', logAnomaly: false });
      const fbUnifiedE2e = computeUnifiedDisplaySpeed(fallbackSpeed, { mode: 'e2e', source: 'session_avg_fallback', logAnomaly: false });
      const cleanStream = (fbUnifiedStream.valid && fbUnifiedStream.actualKind === 'streaming') ? fbUnifiedStream.tps : null;
      const cleanOverall = fbUnifiedE2e.valid ? fbUnifiedE2e.tps : null;
      const fbHeadline = cleanStream ?? cleanOverall;
      if (fbHeadline !== null) {
        const fbOut = Number(fallbackSpeed.outputTokens);
        const fbDur = Number(fallbackSpeed.totalDurationSec ?? fallbackSpeed.durationSec ?? fallbackSpeed.duration);
        const fbStreamSec = Number(fallbackSpeed.streamingSec);
        return {
          avgTps: fbHeadline,
          avgStreamTps: cleanStream,
          avgOverallTps: cleanOverall,
          peakStreamTps: cleanStream,
          peakOverallTps: cleanOverall,
          recentStreamTps: cleanStream,
          recentOverallTps: cleanOverall,
          recentSampleAtMs: (fallbackSpeed.timestamp !== null && fallbackSpeed.timestamp !== undefined && fallbackSpeed.timestamp !== '' && typeof fallbackSpeed.timestamp !== 'boolean' && Number.isFinite(Number(fallbackSpeed.timestamp)) && Number(fallbackSpeed.timestamp) > 0)
          ? Number(fallbackSpeed.timestamp)
          : null,
          count: 1,
          streamCount: cleanStream !== null ? 1 : 0,
          totalOutputTokens: Number.isFinite(fbOut) && fbOut > 0 ? fbOut : 0,
          totalStreamTokens: (cleanStream !== null && Number.isFinite(fbOut) && fbOut > 0) ? fbOut : 0,
          totalDurationSec: Number.isFinite(fbDur) && fbDur > 0 ? Number(fbDur.toFixed(2)) : null,
          totalStreamingSec: Number.isFinite(fbStreamSec) && fbStreamSec >= MIN_SETTLED_STREAM_SEC ? Number(fbStreamSec.toFixed(2)) : null,
          isFallback: true
        };
      }
    }

    return null;
  }

  function normalizeSpeedDisplayMode(mode) {
    const raw = typeof mode === 'string' ? mode.trim().toLowerCase() : '';
    return raw === 'e2e' ? 'e2e' : 'stream';
  }

  /**
   * 根据速度显示口径（stream/streaming 纯流式 / e2e 端到端）解析会话均速与单步主/辅对照指标
   */
  function resolveSpeedDisplayMetrics(avgSp, evalRes, mode = 'stream') {
    const normalizedMode = normalizeSpeedDisplayMode(mode);
    const isOkTps = (v) => v != null && Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= MAX_REASONABLE_TPS;
    const hasAvgStream = isOkTps(avgSp?.avgStreamTps);
    const hasAvgOverall = isOkTps(avgSp?.avgOverallTps);
    const fallbackAvg = isOkTps(avgSp?.avgTps) ? Number(avgSp.avgTps) : null;

    let sessionPrimaryTps = null;
    let sessionSecondaryTps = null;
    let sessionPrimaryKind = normalizedMode;
    if (normalizedMode === 'e2e') {
      if (hasAvgOverall) {
        sessionPrimaryTps = Number(avgSp.avgOverallTps);
        sessionSecondaryTps = hasAvgStream ? Number(avgSp.avgStreamTps) : null;
        sessionPrimaryKind = 'e2e';
      } else if (hasAvgStream) {
        sessionPrimaryTps = Number(avgSp.avgStreamTps);
        sessionSecondaryTps = null;
        sessionPrimaryKind = 'stream';
      } else if (fallbackAvg !== null) {
        sessionPrimaryTps = fallbackAvg;
        sessionPrimaryKind = 'e2e';
      }
    } else if (hasAvgStream) {
      sessionPrimaryTps = Number(avgSp.avgStreamTps);
      sessionSecondaryTps = hasAvgOverall ? Number(avgSp.avgOverallTps) : null;
      sessionPrimaryKind = 'stream';
    } else if (hasAvgOverall) {
      sessionPrimaryTps = Number(avgSp.avgOverallTps);
      sessionSecondaryTps = null;
      sessionPrimaryKind = 'e2e';
    } else if (fallbackAvg !== null) {
      sessionPrimaryTps = fallbackAvg;
      sessionPrimaryKind = 'stream';
    }

    const hasStepStream = isOkTps(evalRes?.streamSpeed);
    const hasStepOverall = isOkTps(evalRes?.overallTps);
    let stepPrimaryTps = null;
    let stepSecondaryTps = null;
    let stepPrimaryKind = normalizedMode;
    if (normalizedMode === 'e2e') {
      if (hasStepOverall) {
        stepPrimaryTps = Number(evalRes.overallTps);
        stepSecondaryTps = hasStepStream ? Number(evalRes.streamSpeed) : null;
        stepPrimaryKind = 'e2e';
      } else if (hasStepStream) {
        stepPrimaryTps = Number(evalRes.streamSpeed);
        stepSecondaryTps = null;
        stepPrimaryKind = 'stream';
      }
    } else if (hasStepStream) {
      stepPrimaryTps = Number(evalRes.streamSpeed);
      stepSecondaryTps = hasStepOverall ? Number(evalRes.overallTps) : null;
      stepPrimaryKind = 'stream';
    } else if (hasStepOverall) {
      stepPrimaryTps = Number(evalRes.overallTps);
      stepSecondaryTps = null;
      stepPrimaryKind = 'e2e';
    }

    return {
      mode: normalizedMode,
      sessionPrimaryTps,
      sessionSecondaryTps,
      sessionPrimaryKind,
      stepPrimaryTps,
      stepSecondaryTps,
      stepPrimaryKind
    };
  }

  /**
   * 按口径提取单次调用展示速率（统一经由 computeUnifiedDisplaySpeed，短流式降级端到端、超 1500 判异常返回 null）
   */
  function pickCallDisplayTps(call, mode = 'stream') {
    if (!call || typeof call !== 'object') return null;
    const res = computeUnifiedDisplaySpeed(call, { mode, source: 'pickCallDisplayTps', logAnomaly: false });
    return res.valid ? res.tps : null;
  }

  /**
   * 按同一速度口径 ('streaming' | 'e2e') 提取平均 / 峰值 / 最近三项指标，不要混用口径
   */
  function resolveSessionSpeedByMode(summary, mode = 'streaming') {
    const useE2e = mode === 'e2e';
    if (!summary || typeof summary !== 'object') {
      return { mode: useE2e ? 'e2e' : 'streaming', avg: null, peak: null, recent: null, sampleCount: 0, recentSampleAtMs: null };
    }
    if (useE2e) {
      return {
        mode: 'e2e',
        avg: summary.avgOverallTps ?? null,
        peak: summary.peakOverallTps ?? null,
        recent: summary.recentOverallTps ?? null,
        sampleCount: Number(summary.count || 0),
        recentSampleAtMs: summary.recentSampleAtMs ?? null
      };
    }
    return {
      mode: 'streaming',
      avg: summary.avgStreamTps ?? null,
      peak: summary.peakStreamTps ?? null,
      recent: summary.recentStreamTps ?? null,
      sampleCount: Number(summary.streamCount || 0),
      recentSampleAtMs: summary.recentSampleAtMs ?? null
    };
  }

  function computeMedian(values) {
    const clean = (Array.isArray(values) ? values : [])
      .map(Number)
      .filter(v => Number.isFinite(v))
      .sort((a, b) => a - b);
    if (!clean.length) return null;
    const mid = Math.floor(clean.length / 2);
    return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
  }

  const MAX_SPEED_SAMPLES_PER_MODEL = 200;

  function parseSpeedDateRange(raw) {
    const parse = value => {
      const hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
      if (!hit) return null;
      const [, y, m, d] = hit.map(Number);
      const date = new Date(y, m - 1, d);
      return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
    };
    const first = parse(raw?.start);
    const last = parse(raw?.end);
    if (!first || !last || +first > +last) return null;
    return { startMs: +first, endMs: +new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1) };
  }

  /**
   * 按准确模型 ID（含档位）汇总速度对比统计（中位数、样本数、时间范围与折线序列）
   */
  function summarizeSpeedByModel(calls, options = {}) {
    const days = options.days;
    const originFilter = options.origin || 'all';
    const metric = options.metric || 'tps';
    const rawNowMs = (options.nowMs !== null && options.nowMs !== undefined && typeof options.nowMs !== 'boolean' && !(typeof options.nowMs === 'string' && !options.nowMs.trim()))
      ? Number(options.nowMs)
      : NaN;
    const nowMs = (Number.isFinite(rawNowMs) && rawNowMs > 0)
      ? (rawNowMs < 1e11 ? Math.round(rawNowMs * 1000) : Math.round(rawNowMs))
      : Date.now();
    const rangeDays = Number(days);
    let cutoffMs = Number.isFinite(options.startMs) ? options.startMs : null;
    const endMs = Number.isFinite(options.endMs) ? options.endMs : null;
    if (cutoffMs === null && [1, 3, 5, 7, 30].includes(rangeDays)) {
      if (options.calendarDays) {
        const now = new Date(nowMs);
        cutoffMs = new Date(now.getFullYear(), now.getMonth(), now.getDate() - rangeDays + 1).getTime();
      } else cutoffMs = nowMs - rangeDays * 86400000;
    }
    const cascadeConfigs = Array.isArray(options.cascadeModelConfigs) ? options.cascadeModelConfigs : [];

    const groups = new Map();
    for (const c of (Array.isArray(calls) ? calls : [])) {
      if (!isValidSpeedSample(c)) continue;
      if (originFilter !== 'all') {
        const recOrigin = c.origin === 'speed-test' ? 'speed-test' : 'chat';
        if (recOrigin !== originFilter) continue;
      }
      const rawTsNum = Number(c.timestampMs ?? c.tsMs ?? c.recordedAtMs ?? c.timestamp);
      const tsNumMs = (Number.isFinite(rawTsNum) && rawTsNum > 0) ? (rawTsNum > 1e11 ? rawTsNum : rawTsNum * 1000) : 0;
      const rawCreatedStr = c.created_at || c.createdAt || c.recordedAt || '';
      const ts = tsNumMs || (rawCreatedStr ? Date.parse(rawCreatedStr) : 0) || (c.date ? Date.parse(c.date) : 0) || 0;
      if (cutoffMs !== null && (!ts || ts < cutoffMs)) continue;
      if (endMs !== null && (!ts || ts >= endMs)) continue;

      const exactId = String(c.modelExactId || resolveStableModelId(c, cascadeConfigs) || c.model || '').trim().toLowerCase();
      if (!exactId) continue;

      const rawLabel = String(c.modelLabel || c.model || exactId).trim();
      const prod = groupModelProduct({ modelId: exactId, label: rawLabel, effort: c.effort });
      const outputTokens = Number(c.outputTokens);
      const durationSec = Number(c.durationSec);
      const tpsVal = Number.isFinite(Number(c.tps)) && Number(c.tps) > 0
        ? Number(c.tps)
        : Number((outputTokens / durationSec).toFixed(1));
      const ttftVal = (c.ttftSec !== undefined && c.ttftSec !== null && Number.isFinite(Number(c.ttftSec)) && Number(c.ttftSec) >= 0)
        ? Number(c.ttftSec)
        : null;
      const streamingVal = (c.streamingSec !== undefined && c.streamingSec !== null && Number.isFinite(Number(c.streamingSec)) && Number(c.streamingSec) >= 0)
        ? Number(c.streamingSec)
        : null;
      const rawCw = c.cacheCreationInputTokens
        ?? c.cache_creation_input_tokens
        ?? c.cache_creation_tokens
        ?? c.cacheWriteTokens
        ?? c.cacheCreationTokens
        ?? c.cacheWrite;
      const cwVal = (rawCw != null && Number.isFinite(Number(rawCw)) && Number(rawCw) > 0) ? Number(rawCw) : 0;
      const inpFresh = (c.inputTokens != null && Number(c.inputTokens) > 0) ? Number(c.inputTokens) : 0;
      const capVal = Number(c.cacheReadTokens ?? c.cacheTokens) > 0 ? Number(c.cacheReadTokens ?? c.cacheTokens) : 0;
      const inVal = (c.inputTokens != null || rawCw != null || c.cacheReadTokens != null || c.cacheTokens != null)
        ? (inpFresh + cwVal + capVal)
        : null;

      if (!groups.has(exactId)) {
        groups.set(exactId, {
          modelExactId: exactId,
          modelLabel: rawLabel,
          productKey: prod.productKey,
          productLabel: prod.productLabel,
          vendor: prod.vendor,
          effort: c.effort || prod.effort || null,
          records: []
        });
      }
      const g = groups.get(exactId);
      g.records.push({
        callId: c.callId || null,
        ts,
        tps: tpsVal,
        ttftSec: ttftVal,
        streamingSec: streamingVal,
        durationSec,
        outputTokens,
        inputTokens: inVal,
        // 纯流式速率与缓存命中基础字段（uncachedInputTokens 含 fresh + cacheWrite，确保缓存命中率分母准确）
        streamingTps: (c.streamingTps != null && Number.isFinite(Number(c.streamingTps)) && Number(c.streamingTps) > 0)
          ? Number(c.streamingTps)
          : (streamingVal != null && streamingVal > 0 && outputTokens > 0 ? Number((outputTokens / streamingVal).toFixed(1)) : null),
        uncachedInputTokens: inpFresh + cwVal,
        cacheCreationTokens: cwVal,
        cacheHitTokens: capVal,
        origin: c.origin === 'speed-test' ? 'speed-test' : 'chat'
      });
    }

    const result = [];
    for (const g of groups.values()) {
      // 按时间降序截断保留最近 200 条
      g.records.sort((a, b) => b.ts - a.ts);
      const recent = options.fullHistory === true ? g.records : g.records.slice(0, MAX_SPEED_SAMPLES_PER_MODEL);
      if (!recent.length) continue;

      const medTps = computeMedian(recent.map(r => r.tps));
      const ttftList = recent.map(r => r.ttftSec).filter(v => v !== null);
      const medTtft = ttftList.length ? computeMedian(ttftList) : null;
      const medDur = computeMedian(recent.map(r => r.durationSec));
      const medOut = computeMedian(recent.map(r => r.outputTokens));
      const inList = recent.map(r => r.inputTokens).filter(v => v !== null && v > 0);
      const medIn = inList.length ? computeMedian(inList) : null;

      const settledStreamVals = recent
        .filter(r => r.streamingTps != null
          && r.streamingTps <= MAX_REASONABLE_TPS
          && (r.streamingSec != null ? r.streamingSec >= MIN_SETTLED_STREAM_SEC : r.outputTokens >= 12))
        .map(r => r.streamingTps);
      const streamVals = settledStreamVals.length
        ? settledStreamVals
        : recent.map(r => r.streamingTps).filter(v => v != null && v <= MAX_REASONABLE_TPS);
      const medStreamingTps = streamVals.length ? computeMedian(streamVals) : null;
      const speedCacheHit = calculateCacheHitStats(
        recent.reduce((acc, r) => acc + (r.uncachedInputTokens || 0), 0),
        recent.reduce((acc, r) => acc + (r.cacheHitTokens || 0), 0)
      );

      let minTs = null;
      let maxTs = null;
      for (let i = 0; i < recent.length; i++) {
        const t = recent[i].ts;
        if (t > 0) {
          if (minTs === null || t < minTs) minTs = t;
          if (maxTs === null || t > maxTs) maxTs = t;
        }
      }

      // 折线图使用时间升序排列
      const samples = recent.slice().sort((a, b) => a.ts - b.ts);

      result.push({
        modelExactId: g.modelExactId,
        modelLabel: g.modelLabel,
        productKey: g.productKey,
        productLabel: g.productLabel,
        vendor: g.vendor,
        effort: g.effort,
        count: recent.length,
        lowSample: recent.length < 3,
        medianTps: medTps !== null ? Number(medTps.toFixed(1)) : null,
        medianStreamingTps: medStreamingTps !== null ? Number(medStreamingTps.toFixed(1)) : null,
        cacheHitRate: speedCacheHit.hitRate,
        medianTtft: medTtft !== null ? Number(medTtft.toFixed(2)) : null,
        medianDuration: medDur !== null ? Number(medDur.toFixed(2)) : null,
        medianOutputTokens: medOut !== null ? Math.round(medOut) : null,
        medianInputTokens: medIn !== null ? Math.round(medIn) : null,
        minTs,
        maxTs,
        samples
      });
    }

    result.sort((a, b) => {
      if (metric === 'ttft') {
        if (a.medianTtft == null && b.medianTtft == null) return 0;
        if (a.medianTtft == null) return 1;
        if (b.medianTtft == null) return -1;
        return a.medianTtft - b.medianTtft;
      }
      if (metric === 'duration') {
        if (a.medianDuration == null && b.medianDuration == null) return 0;
        if (a.medianDuration == null) return 1;
        if (b.medianDuration == null) return -1;
        return a.medianDuration - b.medianDuration;
      }
      if (a.medianTps == null && b.medianTps == null) return 0;
      if (a.medianTps == null) return 1;
      if (b.medianTps == null) return -1;
      return b.medianTps - a.medianTps;
    });

    return result;
  }

  function calculateRequestApiCost(req) {
    if(req?.externalModel===true){
      const inputTokens=Number(req.inputTokens||0),cacheTokens=Number(req.cacheReadTokens??req.cacheTokens??0),outputTokens=Number(req.outputTokens||0);
      return {isPriced:req.isPriced===true&&Number.isFinite(req.costUSD),costUSD:req.costUSD,modelKey:'external:'+req.billingLabel,
        inputTokens,cacheTokens,outputTokens,totalTokens:inputTokens+cacheTokens+outputTokens};
    }
    if (!req) return { costUSD: null, isPriced: false, reason: '缺失请求数据' };
    const rawModel = extractModelString(req);
    const modelKey = normalizeModelId(rawModel);
    const tierRules = getEffectivePricingRules(modelKey);
    if (!modelKey || !tierRules || !tierRules.length) {
      return { costUSD: null, isPriced: false, modelKey: null, rawModel, reason: !rawModel ? '缺模型名称' : '未知模型或无官方公开费率' };
    }
    const hasExplicitInput = req.inputTokens != null || req.input_tokens != null || req.input != null;
    const input = Math.max(0, Number(req.inputTokens ?? req.input_tokens ?? req.input ?? req.uncachedInput ?? 0) || 0);
    const rawCacheWrite = Math.max(
      0,
      Number(
        req.cacheCreationInputTokens
        ?? req.cache_creation_input_tokens
        ?? req.cache_creation_tokens
        ?? req.cacheWriteTokens
        ?? req.cacheWriteInputTokens
        ?? req.cacheCreationTokens
        ?? req.cacheWrite
        ?? 0
      ) || 0
    );
    // 若仅通过已包含 cacheWrite 的 uncachedInput 提供输入（未给分离的 inputTokens），则避免重复计费；
    // 若显式给了 inputTokens 与 cache_creation_tokens，则按官方写缓存费率独立精确核算。
    const cacheWrite = (!hasExplicitInput && req.uncachedInput != null)
      ? 0
      : rawCacheWrite;
    const cache = Math.max(0, Number(req.cacheTokens ?? req.cacheReadTokens ?? req.cache_read_tokens ?? req.cached ?? 0) || 0);
    const output = Math.max(0, Number(req.outputTokens ?? req.output_tokens ?? req.output ?? 0) || 0);
    const thinking = Math.max(0, Number(req.thinkingTokens ?? req.thinking_output_tokens ?? req.thinking ?? 0) || 0);
    const totalPrompt = input + cacheWrite + cache;

    const reqDate = (() => {
      let d = '2026-11-08';
      const hasExplicitDate = req.date && /^\d{4}-\d{2}-\d{2}/.test(String(req.date));
      const isProv = req.dateIsProvisional === true || req.dateSource === 'provisional';
      const rawCreatedStr = req.created_at || req.createdAt || req.recordedAt || '';
      const rawTsNum = Number(req.timestampMs ?? req.tsMs ?? req.recordedAtMs ?? req.timestamp);
      const tsNumMs = (Number.isFinite(rawTsNum) && rawTsNum > 0) ? (rawTsNum > 1e11 ? rawTsNum : rawTsNum * 1000) : 0;

      if (!isProv && rawCreatedStr && (!hasExplicitDate || !req.dateSource || req.dateSource === 'created_at')) {
        const dt = new Date(rawCreatedStr);
        if (!Number.isNaN(dt.getTime())) {
          d = formatLocalDateStr(dt);
        } else if (hasExplicitDate) {
          d = String(req.date).slice(0, 10);
        }
      } else if (!isProv && tsNumMs > 0 && (!hasExplicitDate || !req.dateSource || req.dateSource === 'created_at')) {
        d = formatLocalDateStr(new Date(tsNumMs));
      } else if (hasExplicitDate) {
        d = String(req.date).slice(0, 10);
      } else if (tsNumMs > 0) {
        d = formatLocalDateStr(new Date(tsNumMs));
      } else if (rawCreatedStr) {
        const dt = new Date(rawCreatedStr);
        d = !Number.isNaN(dt.getTime()) ? formatLocalDateStr(dt) : String(rawCreatedStr).slice(0, 10);
      }
      return d;
    })();
    let matchedTier = null;

    for (const rule of tierRules) {
      if (rule.effectiveTo && reqDate > rule.effectiveTo) continue;
      if (rule.effectiveFrom && reqDate < rule.effectiveFrom) continue;
      if (rule.maxPromptTokens && totalPrompt > rule.maxPromptTokens) continue;
      if (rule.minPromptTokens && totalPrompt < rule.minPromptTokens) continue;
      matchedTier = rule;
      break;
    }

    if (!matchedTier) {
      matchedTier = tierRules[0];
    }

    const cacheWriteRate = matchedTier.cacheWritePerMillion ?? matchedTier.inputPerMillion;
    const costInput = (input * matchedTier.inputPerMillion) / 1000000;
    const costCacheWrite = (cacheWrite * cacheWriteRate) / 1000000;
    const costCache = (cache * matchedTier.cacheReadPerMillion) / 1000000;
    const costOutput = (output * matchedTier.outputPerMillion) / 1000000;
    const totalCost = costInput + costCacheWrite + costCache + costOutput;
    const cacheSavings = Math.max(0, (cache * (matchedTier.inputPerMillion - matchedTier.cacheReadPerMillion)) / 1000000);

    return {
      costUSD: Number(totalCost.toFixed(6)),
      isPriced: true,
      modelKey,
      matchedTier,
      inputTokens: input,
      cacheWriteTokens: cacheWrite,
      cacheCreationTokens: cacheWrite,
      cacheTokens: cache,
      cacheReadTokens: cache,
      outputTokens: output,
      thinkingTokens: thinking,
      totalTokens: totalPrompt + output,
      inputCostUSD: Number(costInput.toFixed(6)),
      cacheWriteCostUSD: Number(costCacheWrite.toFixed(6)),
      cacheReadCostUSD: Number(costCache.toFixed(6)),
      outputCostUSD: Number(costOutput.toFixed(6)),
      cacheSavingsUSD: Number(cacheSavings.toFixed(6))
    };
  }

  function summarizeSessionRequestCosts(calls) {
    let costUSD = 0;
    let savingsUSD = 0;
    let unpriced = 0;
    const rows = [];
    for (const call of calls || []) {
      if (!call || call.error || (call.status && call.status !== 'final')) continue;
      const calc = calculateRequestApiCost(call);
      const input = Number(call.inputTokens ?? call.input_tokens ?? 0);
      const cacheWrite = Math.max(
        0,
        Number(
          call.cacheCreationInputTokens
          ?? call.cache_creation_input_tokens
          ?? call.cache_creation_tokens
          ?? call.cacheWriteTokens
          ?? call.cacheWriteInputTokens
          ?? call.cacheCreationTokens
          ?? call.cacheWrite
          ?? 0
        ) || 0
      );
      const cache = Number(call.cacheTokens ?? call.cacheReadTokens ?? call.cache_read_tokens ?? 0);
      const output = Number(call.outputTokens ?? call.output_tokens ?? 0);
      if (!(input + cacheWrite + cache + output > 0)) continue;
      const saved = calc.isPriced ? Math.max(0, cache * (calc.matchedTier.inputPerMillion - calc.matchedTier.cacheReadPerMillion) / 1e6) : null;
      if (calc.isPriced) {
        costUSD += calc.costUSD;
        savingsUSD += saved;
      } else unpriced++;
      rows.push({ call, input, cacheWrite, cache, output, costUSD: calc.costUSD, savingsUSD: saved });
    }
    return { rows, costUSD, savingsUSD, unpriced, savingsRatio: costUSD + savingsUSD > 0 ? savingsUSD / (costUSD + savingsUSD) : 0 };
  }

  function summarizeSessionHybridCost(calls = []) {
    let knownCostUSD = 0;
    const residual = { inputTokens: 0, cacheCreationInputTokens: 0, cacheTokens: 0, outputTokens: 0 };
    let latestEstimateUSD = null;
    const latest = calls[calls.length - 1];
    for (const call of calls) {
      if (!call) continue;
      if (call.isPriced && Number.isFinite(call.costUSD) && call.costUSD >= 0) {
        knownCostUSD += call.costUSD;
        continue;
      }
      const usage = {
        inputTokens: Math.max(0, Number(call.inputTokens ?? call.input_tokens ?? call.input ?? 0) || 0),
        cacheCreationInputTokens: Math.max(
          0,
          Number(
            call.cacheCreationInputTokens
            ?? call.cache_creation_input_tokens
            ?? call.cache_creation_tokens
            ?? call.cacheWriteTokens
            ?? call.cacheWriteInputTokens
            ?? call.cacheWrite
            ?? 0
          ) || 0
        ),
        cacheTokens: Math.max(0, Number(call.cacheTokens ?? call.cacheReadTokens ?? call.cache_read_tokens ?? call.cached ?? 0) || 0),
        outputTokens: Math.max(0, Number(call.outputTokens ?? call.output_tokens ?? call.output ?? 0) || 0)
      };
      residual.inputTokens += usage.inputTokens;
      residual.cacheCreationInputTokens += usage.cacheCreationInputTokens;
      residual.cacheTokens += usage.cacheTokens;
      residual.outputTokens += usage.outputTokens;
      if (call === latest && usage.inputTokens + usage.cacheCreationInputTokens + usage.cacheTokens + usage.outputTokens > 0) {
        latestEstimateUSD = calculateReferenceModelCost(usage, 'gemini-3.8-flash', { pricingDate: '2026-11-09' }).totalCostUSD;
      }
    }
    const estimate = calculateReferenceModelCost(residual, 'gemini-3.8-flash', {
      pricingDate: '2026-11-09', knownUsage: { costUSD: knownCostUSD }
    }).hybrid;
    return { ...estimate, latestEstimateUSD };
  }

  function summarizeApiCost(requests = [], extraUnpricedCount = 0, extraUnpricedReasons = {}, extraUnpricedTokens = 0) {
    let pricedCostUSD = 0;
    let pricedInputCostUSD = 0;
    let pricedCacheCreationCostUSD = 0;
    let pricedCacheReadCostUSD = 0;
    let pricedOutputCostUSD = 0;
    let pricedCacheSavingsUSD = 0;
    let pricedTokens = 0;
    let pricedInputTokens = 0;
    let pricedCacheCreationTokens = 0;
    let pricedCacheTokens = 0;
    let pricedOutputTokens = 0;
    let pricedThinkingTokens = 0;
    let unpricedTokens = Number(extraUnpricedTokens) || 0;
    let pricedRequestsCount = 0;
    let unpricedRequestsCount = Number(extraUnpricedCount) || 0;
    const unpricedReasons = {
      missingModel: Number(extraUnpricedReasons.missingModel || 0),
      unsupportedModel: Number(extraUnpricedReasons.unsupportedModel || 0),
      missingUsage: Number(extraUnpricedReasons.missingUsage || 0)
    };
    const byModel = {};

    for (const req of requests) {
      const calc = calculateRequestApiCost(req);
      if (calc.isPriced) {
        pricedCostUSD += calc.costUSD;
        pricedInputCostUSD += (calc.inputCostUSD || 0);
        pricedCacheCreationCostUSD += (calc.cacheWriteCostUSD || 0);
        pricedCacheReadCostUSD += (calc.cacheReadCostUSD || 0);
        pricedOutputCostUSD += (calc.outputCostUSD || 0);
        pricedCacheSavingsUSD += (calc.cacheSavingsUSD || 0);
        pricedTokens += calc.totalTokens;
        pricedInputTokens += (calc.inputTokens || 0);
        pricedCacheCreationTokens += (calc.cacheWriteTokens || 0);
        pricedCacheTokens += (calc.cacheTokens || 0);
        pricedOutputTokens += (calc.outputTokens || 0);
        pricedThinkingTokens += (calc.thinkingTokens || 0);
        pricedRequestsCount += 1;
        if (!byModel[calc.modelKey]) {
          byModel[calc.modelKey] = { requests: 0, costUSD: 0, tokens: 0, cacheSavingsUSD: 0 };
        }
        byModel[calc.modelKey].requests += 1;
        byModel[calc.modelKey].costUSD = Number((byModel[calc.modelKey].costUSD + calc.costUSD).toFixed(6));
        byModel[calc.modelKey].tokens += calc.totalTokens;
        byModel[calc.modelKey].cacheSavingsUSD = Number((byModel[calc.modelKey].cacheSavingsUSD + (calc.cacheSavingsUSD || 0)).toFixed(6));
      } else {
        unpricedRequestsCount += 1;
        const safeNonNeg = (v) => {
          const n = Number(v);
          return Number.isFinite(n) && n > 0 ? n : 0;
        };
        const inp = safeNonNeg(req?.inputTokens ?? req?.input_tokens ?? req?.input ?? 0);
        const cw = safeNonNeg(
          req?.cacheCreationInputTokens
          ?? req?.cache_creation_input_tokens
          ?? req?.cache_creation_tokens
          ?? req?.cacheWriteTokens
          ?? req?.cacheCreationTokens
          ?? req?.cacheWrite
          ?? 0
        );
        const cap = safeNonNeg(req?.cacheTokens ?? req?.cacheReadTokens ?? req?.cache_read_tokens ?? req?.cached ?? 0);
        const outp = safeNonNeg(req?.outputTokens ?? req?.output_tokens ?? req?.output ?? 0);
        const tot = inp + cw + cap + outp;
        unpricedTokens += tot;
        const rawM = extractModelString(req);
        if (!rawM) unpricedReasons.missingModel += 1;
        else if (tot === 0) unpricedReasons.missingUsage += 1;
        else unpricedReasons.unsupportedModel += 1;
      }
    }

    const totalRequests = pricedRequestsCount + unpricedRequestsCount;
    const totalTok = pricedTokens + unpricedTokens;
    let coveragePercent = null;
    let tokenCoveragePercent = null;
    let requestCoveragePercent = null;
    let isPartialCoverage = false;

    if (totalRequests > 0 || unpricedTokens > 0) {
      if (totalRequests > 0) {
        requestCoveragePercent = Number(((pricedRequestsCount / totalRequests) * 100).toFixed(1));
      }
      if (totalTok > 0) {
        tokenCoveragePercent = Number(((pricedTokens / totalTok) * 100).toFixed(1));
      }
      if (pricedRequestsCount === 0) {
        coveragePercent = 0;
      } else if (unpricedRequestsCount > 0 || unpricedTokens > 0) {
        isPartialCoverage = true;
        // 当存在未计价历史记录或未知 token 未计时，不能虚假呈现 100% 覆盖
        if (unpricedTokens === 0) {
          coveragePercent = requestCoveragePercent;
        } else {
          const baseReqCov = requestCoveragePercent ?? 100;
          coveragePercent = Math.min(tokenCoveragePercent ?? baseReqCov, baseReqCov);
        }
        if (coveragePercent >= 100) coveragePercent = 99.9;
      } else {
        coveragePercent = 100;
      }
    }

    return {
      pricedCostUSD: Number((Math.round((pricedCostUSD + Number.EPSILON) * 10000) / 10000).toFixed(4)),
      cacheSavingsUSD: Number((Math.round((pricedCacheSavingsUSD + Number.EPSILON) * 10000) / 10000).toFixed(4)),
      costBreakdown: {
        inputUSD: Number(pricedInputCostUSD.toFixed(4)),
        cacheCreationUSD: Number(pricedCacheCreationCostUSD.toFixed(4)),
        cacheReadUSD: Number(pricedCacheReadCostUSD.toFixed(4)),
        outputUSD: Number(pricedOutputCostUSD.toFixed(4))
      },
      pricedRequestsCount,
      unpricedRequestsCount,
      pricedTokens,
      unpricedTokens,
      byCategory: {
        inputTokens: pricedInputTokens,
        cacheCreationTokens: pricedCacheCreationTokens,
        cacheTokens: pricedCacheTokens,
        outputTokens: pricedOutputTokens,
        thinkingTokens: pricedThinkingTokens
      },
      coveragePercent,
      tokenCoveragePercent,
      requestCoveragePercent,
      isPartialCoverage,
      unpricedReasons,
      byModel
    };
  }

  /**
   * 核算单会话（或任意调用集合）的 API 等值美元价值（API Value / Equivalent API Spend）：
   * 严格按真实 input_tokens / cache_read_tokens / cache_creation_tokens / output_tokens 与官方定价表汇总。
   */
  function summarizeSessionApiValue(calls = [], options = {}) {
    const includeFailed = options.includeFailed === true;
    const list = Array.isArray(calls) ? calls : [];
    const effectiveCalls = [];
    for (const call of list) {
      if (!call || typeof call !== 'object') continue;
      if (!includeFailed && (call.error || (call.status && call.status !== 'final'))) continue;
      effectiveCalls.push(call);
    }

    let equivalentApiSpendUsd = 0;
    let inputUsd = 0;
    let cacheCreationUsd = 0;
    let cacheReadUsd = 0;
    let outputUsd = 0;
    let cacheSavingsUsd = 0;
    let inputTokens = 0;
    let cacheCreationTokens = 0;
    let cacheReadTokens = 0;
    let outputTokens = 0;
    let thinkingTokens = 0;
    let pricedCalls = 0;
    let unpricedCalls = 0;
    let pricedTokens = 0;
    let unpricedTokens = 0;
    const byModelMap = Object.create(null);

    for (const call of effectiveCalls) {
      const calc = calculateRequestApiCost(call);
      const explicitUsd = Number(call.costUsd ?? call.costUSD);
      const hasExplicitUsd = Number.isFinite(explicitUsd) && explicitUsd > 0;

      if (calc.isPriced) {
        const useUsd = hasExplicitUsd && calc.costUSD === 0 ? explicitUsd : calc.costUSD;
        equivalentApiSpendUsd += useUsd;
        inputUsd += calc.inputCostUSD || 0;
        cacheCreationUsd += calc.cacheWriteCostUSD || 0;
        cacheReadUsd += calc.cacheReadCostUSD || 0;
        outputUsd += calc.outputCostUSD || 0;
        cacheSavingsUsd += calc.cacheSavingsUSD || 0;
        inputTokens += calc.inputTokens || 0;
        cacheCreationTokens += calc.cacheWriteTokens || 0;
        cacheReadTokens += calc.cacheReadTokens || 0;
        outputTokens += calc.outputTokens || 0;
        thinkingTokens += calc.thinkingTokens || 0;
        pricedTokens += calc.totalTokens || 0;
        pricedCalls += 1;
        if (!byModelMap[calc.modelKey]) {
          byModelMap[calc.modelKey] = {
            modelKey: calc.modelKey,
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
        const m = byModelMap[calc.modelKey];
        m.calls += 1;
        m.costUsd += useUsd;
        m.cacheSavingsUsd += calc.cacheSavingsUSD || 0;
        m.inputTokens += calc.inputTokens || 0;
        m.cacheCreationTokens += calc.cacheWriteTokens || 0;
        m.cacheReadTokens += calc.cacheReadTokens || 0;
        m.outputTokens += calc.outputTokens || 0;
        m.totalTokens += calc.totalTokens || 0;
      } else if (hasExplicitUsd) {
        const inp = Math.max(0, Number(call.inputTokens ?? call.input_tokens ?? call.input ?? 0) || 0);
        const cw = Math.max(0, Number(
          call.cacheCreationInputTokens
          ?? call.cache_creation_input_tokens
          ?? call.cache_creation_tokens
          ?? call.cacheWriteTokens
          ?? call.cacheCreationTokens
          ?? call.cacheWrite
          ?? 0
        ) || 0);
        const cap = Math.max(0, Number(call.cacheTokens ?? call.cacheReadTokens ?? call.cache_read_tokens ?? call.cached ?? 0) || 0);
        const outp = Math.max(0, Number(call.outputTokens ?? call.output_tokens ?? call.output ?? 0) || 0);
        const think = Math.max(0, Number(call.thinkingTokens ?? call.thinking_output_tokens ?? call.thinking ?? 0) || 0);
        const tot = inp + cw + cap + outp;
        equivalentApiSpendUsd += explicitUsd;
        inputTokens += inp;
        cacheCreationTokens += cw;
        cacheReadTokens += cap;
        outputTokens += outp;
        thinkingTokens += think;
        pricedTokens += tot;
        pricedCalls += 1;
        const mKey = String(extractModelString(call) || 'unknown').trim() || 'unknown';
        if (!byModelMap[mKey]) {
          byModelMap[mKey] = {
            modelKey: mKey,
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
        const m = byModelMap[mKey];
        m.calls += 1;
        m.costUsd += explicitUsd;
        m.inputTokens += inp;
        m.cacheCreationTokens += cw;
        m.cacheReadTokens += cap;
        m.outputTokens += outp;
        m.totalTokens += tot;
      } else {
        const inp = Math.max(0, Number(call.inputTokens ?? call.input_tokens ?? call.input ?? 0) || 0);
        const cw = Math.max(0, Number(
          call.cacheCreationInputTokens
          ?? call.cache_creation_input_tokens
          ?? call.cache_creation_tokens
          ?? call.cacheWriteTokens
          ?? call.cacheCreationTokens
          ?? call.cacheWrite
          ?? 0
        ) || 0);
        const cap = Math.max(0, Number(call.cacheTokens ?? call.cacheReadTokens ?? call.cache_read_tokens ?? call.cached ?? 0) || 0);
        const outp = Math.max(0, Number(call.outputTokens ?? call.output_tokens ?? call.output ?? 0) || 0);
        const tot = inp + cw + cap + outp;
        inputTokens += inp;
        cacheCreationTokens += cw;
        cacheReadTokens += cap;
        outputTokens += outp;
        unpricedTokens += tot;
        unpricedCalls += 1;
      }
    }

    const totalCalls = pricedCalls + unpricedCalls;
    const totalTokens = pricedTokens + unpricedTokens;
    let coveragePercent = null;
    if (totalCalls > 0) {
      if (pricedCalls === 0) coveragePercent = 0;
      else if (unpricedCalls === 0 && unpricedTokens === 0) coveragePercent = 100;
      else {
        const reqCov = (pricedCalls / totalCalls) * 100;
        const tokCov = totalTokens > 0 ? (pricedTokens / totalTokens) * 100 : reqCov;
        coveragePercent = Number(Math.min(99.9, Math.min(reqCov, tokCov)).toFixed(1));
      }
    }

    const byModel = {};
    for (const [mk, mv] of Object.entries(byModelMap)) {
      byModel[mk] = {
        ...mv,
        costUsd: Number(mv.costUsd.toFixed(4)),
        cacheSavingsUsd: Number(mv.cacheSavingsUsd.toFixed(4))
      };
    }

    const roundedSpend = Number(equivalentApiSpendUsd.toFixed(4));
    const roundedSavings = Number(cacheSavingsUsd.toFixed(4));
    return {
      equivalentApiSpendUsd: roundedSpend,
      pricedCostUsd: roundedSpend,
      cacheSavingsUsd: roundedSavings,
      grossWithoutCacheUsd: Number((equivalentApiSpendUsd + cacheSavingsUsd).toFixed(4)),
      pricedCalls,
      unpricedCalls,
      totalCalls,
      coveragePercent,
      isPartialCoverage: Boolean(pricedCalls > 0 && (unpricedCalls > 0 || unpricedTokens > 0)),
      tokenBreakdown: {
        inputTokens: Math.round(inputTokens),
        cacheCreationTokens: Math.round(cacheCreationTokens),
        cacheReadTokens: Math.round(cacheReadTokens),
        outputTokens: Math.round(outputTokens),
        thinkingTokens: Math.round(thinkingTokens),
        totalTokens: Math.round(totalTokens)
      },
      costBreakdown: {
        inputUsd: Number(inputUsd.toFixed(4)),
        cacheCreationUsd: Number(cacheCreationUsd.toFixed(4)),
        cacheReadUsd: Number(cacheReadUsd.toFixed(4)),
        outputUsd: Number(outputUsd.toFixed(4))
      },
      byModel
    };
  }

  function extractCallId(row, cascadeId = null, fallbackStepIndex = null) {
    if (!row || typeof row !== 'object') return '';
    const u = row.chatModel?.usage || row.usage || {};
    const explicit =
      u.responseId ||
      u.response_id ||
      row.response_id ||
      row.responseId ||
      u.messageId ||
      u.message_id ||
      row.message_id ||
      row.messageId ||
      row.callId ||
      row.call_id ||
      '';
    if (explicit) return String(explicit);
    const stepIdx = row.stepIndices?.[0] ?? row.stepIndex ?? row.step_index ?? fallbackStepIndex;
    if (cascadeId && stepIdx !== null && stepIdx !== undefined) {
      return `${cascadeId}#${stepIdx}`;
    }
    return '';
  }

  // Some hosts report the outcome without error text. Only the last retry
  // describes the current attempt. Streaming still takes precedence over usage.
  function hasStreamingMarker(info) {
    return info && (info.isStreaming || info.done === false || info.status === 'streaming' || info.outcomeStatus === 'streaming');
  }

  function readFailureOutcome(info) {
    if (!info) return null;
    for (const value of [info.outcomeStatus, info.status]) {
      if (!value) continue;
      const outcome = String(value).toLowerCase();
      if (/^(?:failed|error|aborted)$/.test(outcome)) return 'failed';
      if (/^(?:cancell?ed|exceeded|rate_limited|quota_exhausted|network|service_unavailable|auth_error)$/.test(outcome)) return outcome;
    }
    return null;
  }

  function parseGeneratorCall(row, cascadeId = null, source = 'desktop', options = {}) {
    if (!row || typeof row !== 'object') return null;
    const cm = row.chatModel || {};
    const u = cm.usage || {};
    const hasExplicitInput = u.inputTokens !== undefined || row.inputTokens !== undefined || row.input_tokens !== undefined;
    const hasExplicitCacheWrite = u.cacheCreationInputTokens !== undefined || u.cacheWriteTokens !== undefined || u.cacheWriteInputTokens !== undefined
      || row.cacheCreationInputTokens !== undefined || row.cacheWriteTokens !== undefined || row.cacheWriteInputTokens !== undefined;
    const hasExplicitCache = u.cacheReadTokens !== undefined || row.cacheTokens !== undefined || row.cacheReadTokens !== undefined || row.cache_read_tokens !== undefined;
    const hasExplicitOutput = u.outputTokens !== undefined || row.outputTokens !== undefined || row.output_tokens !== undefined;
    const hasInputCacheFields = Boolean(hasExplicitInput || hasExplicitCacheWrite || hasExplicitCache);
    const model = cm.modelDisplayName || cm.responseModel || cm.model || row.model || row.modelId || '';
    const modelKey = normalizeModelId(model);
    const cascadeConfigs = Array.isArray(options.cascadeModelConfigs) ? options.cascadeModelConfigs : [];
    const availableModels = options.availableModels || options.userStatus?.availableModels || null;
    const rawRequestedCandidate = row.requestedModel
      ?? row.requested_model
      ?? row.metadata?.requestedModel
      ?? cm.requestedModel
      ?? cm.chatStartMetadata?.requestedModel
      ?? row.chatStartMetadata?.requestedModel
      ?? cm.modelOrAlias
      ?? ((row.chatModel && cm.model && (cm.responseModel || /^model_placeholder_/i.test(String(cm.model)))) ? cm.model : null);
    const reqModelMeta = resolveRequestedModelDisplay(rawRequestedCandidate, cascadeConfigs, availableModels);
    const modelExactId = resolveStableModelId(row, cascadeConfigs) || resolveStableModelId(model, cascadeConfigs) || null;
    const modelLabelRaw = String(cm.modelDisplayName || row.modelLabel || model || modelExactId || '').trim();
    const productMeta = groupModelProduct({
      modelId: modelExactId || cm.modelId || cm.model || row.modelId,
      label: modelLabelRaw,
      effort: cm.effort || row.effort
    });

    const input = hasExplicitInput ? (Number(u.inputTokens ?? row.inputTokens ?? row.input_tokens) || 0) : 0;
    const cacheWrite = hasExplicitCacheWrite
      ? (Number(u.cacheCreationInputTokens ?? u.cacheWriteTokens ?? u.cacheWriteInputTokens ?? row.cacheCreationInputTokens ?? row.cacheWriteTokens ?? row.cacheWriteInputTokens) || 0)
      : 0;
    const cached = hasExplicitCache ? (Number(u.cacheReadTokens ?? row.cacheTokens ?? row.cacheReadTokens ?? row.cache_read_tokens) || 0) : 0;
    const output = hasExplicitOutput ? (Number(u.outputTokens ?? row.outputTokens ?? row.output_tokens) || 0) : 0;
    const thinking = Number(u.thinkingOutputTokens ?? row.thinkingTokens ?? row.thinking_output_tokens ?? 0);
    const responseTokens = Number(u.responseOutputTokens ?? row.responseTokens ?? (output - thinking > 0 ? output - thinking : output));
    const totalTokens = input + cacheWrite + cached + output;

    const { lastRetry, cacheWrite: contextCacheWrite, output: contextOutput, actual: measured } = readModelContextUsage(cm, row);
    const rawError = String(lastRetry?.error || cm.error || row.error || '').trim();
    const errorClassification = rawError
      ? classifyRequestError(rawError, {
        currentModel: modelLabelRaw || model,
        cascadeModelConfigs: cascadeConfigs,
        userStatus: options.userStatus || null
      })
      : null;

    const stepIndex = readNonNegativeCount(row.stepIndices?.[0] ?? row.stepIndex ?? row.step_index);

    const callId = extractCallId(row, cascadeId, stepIndex ?? 0);
    if (!callId) return null;

    // 完成状态管理：依据完成标记或耗时证据判定 final，流式中或只有部分文本时判定 streaming
    const markers = [row, cm, lastRetry];
    const hasExplicitFinish = markers.some(info => info && (
      info.status === 'final' || info.status === 'completed' || info.finishReason || info.done === true
    )) || (cm.streamingDuration != null && cm.timeToFirstToken != null);
    const hasUsage = totalTokens > 0;
    const explicitlyStreaming = markers.some(hasStreamingMarker);
    const failureOutcome = readFailureOutcome(lastRetry) || readFailureOutcome(cm) || readFailureOutcome(row);
    const hasCompletedUsage = measured > 0 && contextOutput > 0;
    const status = !explicitlyStreaming && (failureOutcome || hasExplicitFinish || hasUsage || hasCompletedUsage) ? 'final' : 'streaming';
    // A partial input-only usage report cannot settle a compaction. An explicit
    // zero output on a completed request is valid and distinct from missing usage.
    const validOutcome = !rawError && !failureOutcome && markers.every(info => !info?.outcomeStatus || info.outcomeStatus === 'success');
    const contextActualTokens = status === 'final' && validOutcome && contextOutput !== null
      && (contextOutput > 0 || hasExplicitFinish) ? measured : null;
    const isEstimated = !hasUsage || output === 0;

    // 日期与时间戳：优先按真实创建时间转为本地日历日；RPC 缺失时间时显式标记 provisional 以便后续被权威时间校准覆盖
    let callDate = null;
    let callTimestamp = null;
    let dateSource = null;
    let dateIsProvisional = false;
    const rawCreatedAt = row.created_at || row.createdAt || row.timestamp;
    if (rawCreatedAt) {
      const dt = new Date(rawCreatedAt);
      if (!Number.isNaN(dt.getTime())) {
        callDate = formatLocalDateStr(dt);
        callTimestamp = dt.getTime();
        dateSource = 'created_at';
      }
    } else if (row.date && /^\d{4}-\d{2}-\d{2}/.test(String(row.date))) {
      callDate = String(row.date).slice(0, 10);
      callTimestamp = new Date(callDate).getTime();
      dateIsProvisional = Boolean(row.dateIsProvisional || row.dateSource === 'provisional');
      dateSource = dateIsProvisional ? 'provisional' : (row.dateSource || 'explicit_date');
    } else if (source === 'desktop' && typeof window !== 'undefined') {
      callTimestamp = Date.now();
      callDate = formatLocalDateStr(new Date(callTimestamp));
      dateSource = 'provisional';
      dateIsProvisional = true;
    } else {
      dateIsProvisional = true;
    }

    let sourceRevision = null;
    const rawRev = row.sourceRevision ?? row.revision ?? row.metadataRevision;
    if (rawRev !== undefined && rawRev !== null && rawRev !== '') {
      const revNum = Number(rawRev);
      if (Number.isFinite(revNum)) sourceRevision = revNum;
    } else {
      const rawUpdated = row.updated_at ?? row.sourceUpdatedAt;
      if (rawUpdated !== undefined && rawUpdated !== null && rawUpdated !== '') {
        const updTs = typeof rawUpdated === 'number' ? rawUpdated : Date.parse(String(rawUpdated));
        if (Number.isFinite(updTs)) sourceRevision = updTs;
      }
    }

    const reqObj = {
      model,
      inputTokens: input,
      cacheTokens: cached,
      cacheReadTokens: cached,
      ...(contextCacheWrite > 0 ? { cacheCreationInputTokens: contextCacheWrite } : {}),
      outputTokens: output,
      thinkingTokens: thinking,
      date: callDate,
      ...(dateSource ? { dateSource } : {}),
      dateIsProvisional
    };
    const costCalc = calculateRequestApiCost(reqObj);

    // 解析实测速度字段（不补零或估算缺失速度）
    const ttftSecRaw = parseDurationSec(cm.timeToFirstToken) ?? (row.ttftSec !== undefined && row.ttftSec !== null && Number.isFinite(Number(row.ttftSec)) && Number(row.ttftSec) >= 0 ? Number(row.ttftSec) : null);
    const streamingSecRaw = parseDurationSec(cm.streamingDuration) ?? (row.streamingSec !== undefined && row.streamingSec !== null && Number.isFinite(Number(row.streamingSec)) && Number(row.streamingSec) >= 0 ? Number(row.streamingSec) : null);
    let durationSecRaw = null;
    if (ttftSecRaw !== null && streamingSecRaw !== null) {
      durationSecRaw = ttftSecRaw + streamingSecRaw;
    } else if (ttftSecRaw !== null || streamingSecRaw !== null) {
      durationSecRaw = ttftSecRaw ?? streamingSecRaw;
    } else if (row.durationSec !== undefined && row.durationSec !== null && Number.isFinite(Number(row.durationSec)) && Number(row.durationSec) > 0) {
      durationSecRaw = Number(row.durationSec);
    }

    const speedFields = {};
    if (status === 'final' && !isEstimated && output > 0 && durationSecRaw !== null && durationSecRaw > 0) {
      if (ttftSecRaw !== null) speedFields.ttftSec = Number(ttftSecRaw.toFixed(4));
      if (streamingSecRaw !== null) speedFields.streamingSec = Number(streamingSecRaw.toFixed(4));
      speedFields.durationSec = Number(durationSecRaw.toFixed(4));
      speedFields.tps = (row.tps !== undefined && row.tps !== null && Number.isFinite(Number(row.tps)) && Number(row.tps) > 0)
        ? Number(Number(row.tps).toFixed(1))
        : Number((output / durationSecRaw).toFixed(1));
      if (streamingSecRaw !== null && streamingSecRaw > 0) {
        speedFields.streamingTps = Number((output / streamingSecRaw).toFixed(1));
      }
      speedFields.origin = row.origin === 'speed-test' ? 'speed-test' : 'chat';
    } else {
      if (ttftSecRaw !== null && ttftSecRaw >= 0) speedFields.ttftSec = Number(ttftSecRaw.toFixed(4));
      if (streamingSecRaw !== null && streamingSecRaw >= 0) speedFields.streamingSec = Number(streamingSecRaw.toFixed(4));
      if (durationSecRaw !== null && durationSecRaw > 0) speedFields.durationSec = Number(durationSecRaw.toFixed(4));
    }

    let outcomeStatus = status === 'streaming' ? 'streaming' : (failureOutcome || 'success');
    if (rawError) {
      outcomeStatus = (errorClassification && errorClassification.kind && errorClassification.kind !== 'none')
        ? errorClassification.kind
        : 'failed';
      if (outcomeStatus === 'context_overflow') outcomeStatus = 'exceeded';
      else if (outcomeStatus === 'network_error') outcomeStatus = 'network';
      else if (outcomeStatus === 'unknown') outcomeStatus = 'failed';
    }

    // Persist only a normalized billing category. Never copy request
    // metadata, endpoints or authorization details to the usage ledger.
    const billingSource = ledgerBillingSource(row);
    // Retain only the numeric part of the provider's cache breakdown so
    // mixed Claude calls can be replayed without storing the usage payload.
    const billedUsage = lastRetry?.usage || u;
    const hourWrites = billedUsage.cache_creation?.ephemeral_1h_input_tokens
      ?? billedUsage.cacheCreation?.ephemeral1hInputTokens ?? row.cache_creation?.ephemeral_1h_input_tokens
      ?? row.cacheWriteOneHourTokens
      ?? ((billedUsage.cacheWriteTtl ?? row.cacheWriteTtl) === '1h' ? contextCacheWrite : null);
    const callRecord = {
      callId,
      source,
      cascadeId,
      ...(billingSource !== 'unknown' ? { billingSource } : {}),
      ...(row.externalModel || row.external_model || row.isExternal || row.is_external || row.externalProvider
        || row.isCustom || row.is_custom || cm.externalModel || cm.isExternal || cm.externalProvider ? { externalModel: true } : {}),
      ...(row.agentRole === 'subagent' || row.parentCascadeId || row.parent_cascade_id || row.isSubagent || row.subagentId
        || row.subagentType ? { agentRole: 'subagent' } : {}),
      // 保留 executionId 供同轮费用与耗时聚合
      ...(row.executionId || cm.executionId ? { executionId: String(row.executionId || cm.executionId) } : {}),
      stepIndex,
      ...(reqModelMeta.text ? { requestedModel: reqModelMeta.text } : {}),
      ...(reqModelMeta.rawId && reqModelMeta.rawId !== reqModelMeta.text ? { requestedModelRaw: reqModelMeta.rawId } : {}),
      model,
      modelKey,
      modelExactId: modelExactId || undefined,
      modelLabel: (modelLabelRaw && modelLabelRaw !== model) ? modelLabelRaw : undefined,
      effort: productMeta.effort || undefined,
      inputTokens: input,
      cacheTokens: cached,
      cacheReadTokens: cached,
      ...(contextCacheWrite > 0 ? { cacheCreationInputTokens: contextCacheWrite } : {}),
      ...(hourWrites != null && contextCacheWrite > 0 ? {
        // An invalid split invalidates pricing, but not measured tokens.
        cacheWriteOneHourTokens: (typeof hourWrites === 'number' || (typeof hourWrites === 'string' && /^\d+$/.test(hourWrites)))
          && Number.isSafeInteger(Number(hourWrites))
          && Number(hourWrites) >= 0 && Number(hourWrites) <= contextCacheWrite ? Number(hourWrites) : -1
      } : {}),
      outputTokens: output,
      thinkingTokens: thinking,
      responseTokens,
      totalTokens,
      contextActualTokens,
      hasInputCacheFields,
      status,
      outcomeStatus,
      ...(rawError ? { error: rawError, errorClassification } : {}),
      isEstimated,
      isPriced: costCalc.isPriced,
      costUSD: costCalc.costUSD ?? 0,
      date: callDate,
      ...(dateSource ? { dateSource } : {}),
      dateIsProvisional,
      created_at: rawCreatedAt ? String(rawCreatedAt) : null,
      timestamp: callTimestamp,
      ...(options.isQuotaAutoStartProbe === true || isQuotaAutoStartProbeCall(row) ? { isQuotaAutoStartProbe: true } : {}),
      ...(sourceRevision !== null ? { sourceRevision } : {}),
      ...speedFields
    };
    return callRecord;
  }

  function parseUserPlanStatus(raw) {
    if (!raw || typeof raw !== 'object') {
      return {
        status: 'unidentified',
        tierKey: 'unknown',
        tierSpecKey: 'unknown',
        tierName: '未知',
        tierId: null,
        teamsTier: null,
        planName: '未知',
        email: null,
        region: '未知',
        currency: 'USD',
        billingCycle: '未知',
        officialPriceMonthly: null,
        priceRangeNote: '未知',
        actualPricePaid: null,
        isPriceEstimated: true,
        promptCredits: null,
        flowCredits: null,
        pricingTableVerifiedDate: '2026-11',
        updatedAt: null
      };
    }
    const us = raw.userStatus || raw.user_status || raw;
    const userTier = us.userTier || us.user_tier || {};
    const planStatus = us.planStatus || us.plan_status || {};
    const planInfo = planStatus.planInfo || planStatus.plan_info || {};
    const email = us.email || null;
    const rawPlanName = String(planInfo.planName || planInfo.plan_name || '').trim();
    const rawPlanTierName = String(planInfo.tierName || planInfo.tier_name || '').trim();
    const rawUserTierName = String(userTier.name || userTier.displayName || userTier.display_name || '').trim();
    const rawTierName = String(rawUserTierName || rawPlanName || rawPlanTierName || '').trim();
    const rawTeamsTier = typeof (planInfo.teamsTier ?? planInfo.teams_tier) === 'string'
      ? String(planInfo.teamsTier ?? planInfo.teams_tier).trim()
      : '';
    const availablePromptCredits = planStatus.availablePromptCredits ?? planStatus.available_prompt_credits;
    const monthlyPromptCredits = planInfo.monthlyPromptCredits ?? planInfo.monthly_prompt_credits;
    const availableFlowCredits = planStatus.availableFlowCredits ?? planStatus.available_flow_credits;
    const monthlyFlowCredits = planInfo.monthlyFlowCredits ?? planInfo.monthly_flow_credits;
    const upgradeSubscriptionUri = planInfo.upgradeSubscriptionUri || planInfo.upgrade_subscription_uri || '';

    // 只有具备明确权益证据时才识别套餐，避免空对象或缺省状态被当成 Free
    const hasTierEvidence = Boolean(
      rawTierName ||
      userTier.id ||
      rawTeamsTier ||
      availablePromptCredits !== undefined ||
      monthlyPromptCredits !== undefined
    );

    if (!hasTierEvidence) {
      return {
        status: 'unidentified',
        tierKey: 'unknown',
        tierSpecKey: 'unknown',
        tierName: '未知',
        tierId: null,
        teamsTier: null,
        planName: '未知',
        email,
        region: '未知',
        currency: 'USD',
        billingCycle: '未知',
        officialPriceMonthly: null,
        priceRangeNote: '未知',
        actualPricePaid: null,
        isPriceEstimated: true,
        promptCredits: null,
        flowCredits: null,
        pricingTableVerifiedDate: '2026-11',
        updatedAt: null
      };
    }

    let tierKey = 'unknown';
    let tierSpecKey = 'unknown';
    let tierDisplayName = '未知';
    let officialPrice = null;
    let priceRange = null;

    let multiplier = null;
    const multCandidates = [
      userTier.multiplier,
      userTier.quotaMultiplier,
      userTier.quota_multiplier,
      userTier.tierMultiplier,
      userTier.tier_multiplier,
      planInfo.multiplier,
      planInfo.quotaMultiplier,
      planInfo.quota_multiplier,
      planInfo.tierMultiplier,
      planInfo.tier_multiplier,
      planStatus.quotaMultiplier,
      planStatus.quota_multiplier
    ];
    for (const cand of multCandidates) {
      const n = Number(cand);
      if (Number.isFinite(n) && n > 0) {
        multiplier = n;
        break;
      }
    }

    const combinedEnterpriseSignal = [
      rawTierName,
      userTier.id || '',
      userTier.description || '',
      rawPlanName,
      rawPlanTierName,
      rawTeamsTier
    ].filter(Boolean).join(' ');

    if (/pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b|workspace\s+ai\s+credits|gemini\s+platform\s+api/i.test(combinedEnterpriseSignal)) {
      tierKey = 'payg';
      tierSpecKey = 'payg';
      tierDisplayName = 'Workspace Pay-As-You-Go';
      officialPrice = 0;
      priceRange = '$0 席位费 · 按 Token API 费率计费';
    } else if (/team[\s_-]*premium|teams_tier_premium|gemini\s+for\s+business\s+premium/i.test(combinedEnterpriseSignal)) {
      tierKey = 'team';
      tierSpecKey = 'team_premium';
      tierDisplayName = 'Team Premium';
      if (!multiplier) multiplier = 5;
      officialPrice = 100;
      priceRange = '$100/席/月 · 公开参考';
    } else if (
      /team[\s_-]*standard|teams_tier_standard|gemini\s+teams\b|gemini\s+for\s+business\b|code[\s_-]*assist[\s_-]*standard|cloudaicompanion[\s_-]*standard/i.test(combinedEnterpriseSignal)
      || /^(?:g1[\s_-]*)?standard[\s_-]*tier$/i.test(String(userTier.id || '').trim())
      || /^(?:g1[\s_-]*)?standard[\s_-]*tier$/i.test(rawTeamsTier)
    ) {
      tierKey = 'team';
      tierSpecKey = 'team_standard';
      tierDisplayName = 'Team Standard';
      if (!multiplier) multiplier = 1;
      officialPrice = 20;
      priceRange = '$20/席/月 · 公开参考';
    } else if (/\benterprise\b|teams_tier_enterprise|cloudaicompanion[\s_-]*enterprise|code[\s_-]*assist[\s_-]*enterprise/i.test(combinedEnterpriseSignal)) {
      tierKey = 'enterprise';
      tierSpecKey = 'enterprise';
      tierDisplayName = 'Gemini Enterprise';
      if (!multiplier) multiplier = 5;
      officialPrice = 45;
      priceRange = '$45/席/月 · 公开参考';
    } else if (/ultra/i.test(rawTierName) || /ultra/i.test(userTier.id || '') || /pro_ultimate|teams_tier_ultra/i.test(rawTeamsTier)) {
      tierKey = 'ultra';
      let detectedMultiplierStr = null;
      const combinedMeta = [
        rawTierName,
        userTier.id || '',
        userTier.description || '',
        rawPlanName,
        rawPlanTierName,
        upgradeSubscriptionUri,
        rawTeamsTier
      ].filter(Boolean).join(' ');
      // 仅提取合法的 Ultra 5x/20x 档位倍率，避免描述文案中的 "2x faster" / "10x speed" 触发误判
      const multStrMatch = combinedMeta.match(/(?:^|[^0-9a-z])(20|5)\s*(?:[x×](?:[^a-z0-9]|$)|倍)/i)
        || combinedMeta.match(/\bultra[_\-\s]*(20|5)(?:[x×]|[^0-9]|$)/i);
      if (multStrMatch) {
        const parsedM = parseInt(multStrMatch[1], 10);
        if (parsedM === 5 || parsedM === 20) {
          detectedMultiplierStr = `${parsedM}x`;
          if (!multiplier || (multiplier !== 5 && multiplier !== 20)) multiplier = parsedM;
        }
      } else if (multiplier === 5 || multiplier === 20) {
        detectedMultiplierStr = `${multiplier}x`;
      } else {
        // 若服务端未直接下发 multiplier 字段，尝试结合月度 Prompt/Flow 积分额度量级精确推断 20x / 5x
        const mp = Number(monthlyPromptCredits);
        const mf = Number(monthlyFlowCredits);
        if ((Number.isFinite(mp) && mp >= 500000) || (Number.isFinite(mf) && mf >= 2000000)) {
          multiplier = 20;
          detectedMultiplierStr = '20x';
        } else if ((Number.isFinite(mp) && mp >= 200000) || (Number.isFinite(mf) && mf >= 500000)) {
          multiplier = 5;
          detectedMultiplierStr = '5x';
        }
      }

      const subTierMatch = rawTierName.match(/ultra\s*([0-9a-zA-Z\-_]+)/i);
      if (detectedMultiplierStr) {
        tierDisplayName = `Google AI Ultra ${detectedMultiplierStr}`;
        tierSpecKey = multiplier === 5 ? 'ultra_5x' : (multiplier === 20 ? 'ultra_20x' : 'ultra');
        officialPrice = multiplier === 5 ? 99.99 : (multiplier === 20 ? 199.99 : null);
        priceRange = officialPrice !== null ? `$${officialPrice}/月 · 公开参考` : `Google AI Ultra ${detectedMultiplierStr}`;
      } else if (subTierMatch && !['plan', 'tier'].includes(subTierMatch[1].toLowerCase())) {
        tierDisplayName = `Google AI Ultra ${subTierMatch[1]}`;
        tierSpecKey = 'ultra';
        officialPrice = null;
        priceRange = '$99.99–$199.99/月 · 待选择档位';
      } else {
        tierDisplayName = 'Google AI Ultra';
        tierSpecKey = 'ultra';
        officialPrice = null;
        priceRange = '$99.99–$199.99/月 · 待选择档位';
      }
    } else if (/pro/i.test(rawTierName) || /pro/i.test(userTier.id || '') || /^teams_tier_pro$/i.test(rawTeamsTier)) {
      tierKey = 'pro';
      tierSpecKey = 'pro';
      tierDisplayName = 'Google AI Pro';
      officialPrice = 19.99;
      priceRange = '$19.99/月 · 公开参考';
    } else if (/plus/i.test(rawTierName) || /plus/i.test(userTier.id || '') || /^teams_tier_plus$/i.test(rawTeamsTier)) {
      tierKey = 'plus';
      tierSpecKey = 'plus';
      tierDisplayName = 'Google AI Plus';
      officialPrice = 4.99;
      priceRange = '$4.99/月 · 公开参考';
    } else if (/free/i.test(rawTierName) || /free/i.test(userTier.id || '') || /^teams_tier_free$/i.test(rawTeamsTier)) {
      tierKey = 'free';
      tierSpecKey = 'free';
      tierDisplayName = 'Free';
      officialPrice = 0;
      priceRange = '$0/月 · 公开参考';
    } else {
      tierKey = 'custom';
      tierSpecKey = 'custom';
      tierDisplayName = rawTierName || rawTeamsTier || '未知套餐';
      officialPrice = null;
      priceRange = '费率未知';
    }

    return {
      status: 'identified',
      tierKey,
      tierSpecKey,
      tierName: tierDisplayName,
      multiplier,
      tierId: userTier.id || null,
      teamsTier: rawTeamsTier || null,
      planName: rawPlanName || tierDisplayName,
      email,
      region: '未知',
      currency: 'USD',
      billingCycle: officialPrice !== null ? '月付 · 公开参考' : '未知',
      officialPriceMonthly: officialPrice,
      priceRangeNote: priceRange,
      actualPricePaid: null,
      isPriceEstimated: true,
      promptCredits: {
        available: availablePromptCredits ?? null,
        monthly: monthlyPromptCredits ?? null
      },
      flowCredits: {
        available: availableFlowCredits ?? null,
        monthly: monthlyFlowCredits ?? null
      },
      pricingTableVerifiedDate: '2026-11',
      updatedAt: new Date().toISOString()
    };
  }

  function calculateReferenceModelCost(tokenTotals = {}, modelKey = 'gemini-3.8-flash', options = {}) {
    if (!tokenTotals || typeof tokenTotals !== 'object') {
      tokenTotals = {};
    }
    const input = Math.max(0, Number(tokenTotals.inputTokens ?? tokenTotals.input_tokens ?? tokenTotals.input ?? tokenTotals.totalInputTokens ?? 0) || 0);
    const cacheWrite = Math.max(
      0,
      Number(
        tokenTotals.cacheCreationInputTokens
        ?? tokenTotals.cache_creation_input_tokens
        ?? tokenTotals.cache_creation_tokens
        ?? tokenTotals.cacheWriteTokens
        ?? tokenTotals.cacheCreationTokens
        ?? tokenTotals.cacheWrite
        ?? tokenTotals.totalCacheCreationTokens
        ?? 0
      ) || 0
    );
    const cache = Math.max(0, Number(tokenTotals.cacheTokens ?? tokenTotals.cacheReadTokens ?? tokenTotals.cache_read_tokens ?? tokenTotals.cache ?? tokenTotals.totalCacheTokens ?? 0) || 0);
    const output = Math.max(0, Number(tokenTotals.outputTokens ?? tokenTotals.output_tokens ?? tokenTotals.output ?? tokenTotals.totalOutputTokens ?? 0) || 0);
    const total = Math.max(0, Number(tokenTotals.totalTokens ?? tokenTotals.total ?? tokenTotals.grandTotalTokens ?? (input + cacheWrite + cache + output)) || 0);
    const hasBreakdown = (input + cacheWrite + cache + output) > 0;

    const normKey = normalizeModelId(modelKey) || 'gemini-3.8-flash';
    const tierRules = getEffectivePricingRules(normKey) || GEMINI_PRICING_TABLE['gemini-3.8-flash'];
    const reqDate = options.pricingDate ? String(options.pricingDate).slice(0, 10) : '2026-11-08';
    let matchedTier = tierRules[0];
    for (const rule of tierRules) {
      if (rule.effectiveTo && reqDate > rule.effectiveTo) continue;
      if (rule.effectiveFrom && reqDate < rule.effectiveFrom) continue;
      matchedTier = rule;
      break;
    }

    const cacheWriteRate = matchedTier.cacheWritePerMillion ?? matchedTier.inputPerMillion;
    let inputCost = 0;
    let cacheWriteCost = 0;
    let cacheCost = 0;
    let outputCost = 0;
    let totalCost = 0;
    let unpricedTokens = 0;

    if (hasBreakdown) {
      inputCost = (input * matchedTier.inputPerMillion) / 1000000;
      cacheWriteCost = (cacheWrite * cacheWriteRate) / 1000000;
      cacheCost = (cache * matchedTier.cacheReadPerMillion) / 1000000;
      outputCost = (output * matchedTier.outputPerMillion) / 1000000;
      totalCost = inputCost + cacheWriteCost + cacheCost + outputCost;
    } else if (total > 0) {
      if (options.simulationSplit && typeof options.simulationSplit === 'object') {
        const inRatio = Number(options.simulationSplit.inputRatio || 0.8);
        const outRatio = Number(options.simulationSplit.outputRatio || 0.2);
        const simIn = total * inRatio;
        const simOut = total * outRatio;
        inputCost = (simIn * matchedTier.inputPerMillion) / 1000000;
        outputCost = (simOut * matchedTier.outputPerMillion) / 1000000;
        totalCost = inputCost + outputCost;
      } else {
        unpricedTokens = total;
      }
    }

    // 混合模式：已识别按实际模型，仅未知部分按参考模型折算（精确按分类扣除残差，完整涵盖写缓存）
    let hybrid = null;
    if (options.mode === 'unpriced_only' || options.knownUsage) {
      const ku = options.knownUsage || {};
      const knownIn = Number(ku.inputTokens ?? ku.byCategory?.inputTokens ?? ku.input ?? 0);
      const knownCacheWrite = Number(ku.cacheCreationTokens ?? ku.cacheCreationInputTokens ?? ku.cacheWriteTokens ?? ku.byCategory?.cacheCreationTokens ?? ku.cacheWrite ?? 0);
      const knownCache = Number(ku.cacheTokens ?? ku.cacheReadTokens ?? ku.byCategory?.cacheTokens ?? ku.cache ?? 0);
      const knownOut = Number(ku.outputTokens ?? ku.byCategory?.outputTokens ?? ku.output ?? 0);
      const knownCost = Number(ku.costUSD ?? ku.pricedCostUSD ?? 0);

      const residualIn = Math.max(0, input - knownIn);
      const residualCacheWrite = Math.max(0, cacheWrite - knownCacheWrite);
      const residualCache = Math.max(0, cache - knownCache);
      const residualOut = Math.max(0, output - knownOut);

      const resInCost = (residualIn * matchedTier.inputPerMillion) / 1000000;
      const resCacheWriteCost = (residualCacheWrite * cacheWriteRate) / 1000000;
      const resCacheCost = (residualCache * matchedTier.cacheReadPerMillion) / 1000000;
      const resOutCost = (residualOut * matchedTier.outputPerMillion) / 1000000;
      const resTotalCost = resInCost + resCacheWriteCost + resCacheCost + resOutCost;

      const combined = resTotalCost === 0 ? knownCost : Number((knownCost + resTotalCost).toFixed(4));
      hybrid = {
        knownCostUSD: knownCost,
        unpricedResidualTokens: residualIn + residualCacheWrite + residualCache + residualOut,
        unpricedResidualCostUSD: Number(resTotalCost.toFixed(4)),
        combinedTotalUSD: combined,
        residualTokensBreakdown: {
          input: residualIn,
          cacheWrite: residualCacheWrite,
          cache: residualCache,
          output: residualOut,
          inputCostUSD: Number(resInCost.toFixed(4)),
          cacheWriteCostUSD: Number(resCacheWriteCost.toFixed(4)),
          cacheCostUSD: Number(resCacheCost.toFixed(4)),
          outputCostUSD: Number(resOutCost.toFixed(4))
        }
      };
    }

    const modelNameMap = {
      'gemini-3.8-flash': 'Gemini 3.8 Flash Standard',
      'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
      'gemini-4-carbon': 'Gemini 4 Carbon',
      'gemini-4-argon': 'Gemini 4 Argon',
      'gemini-3.1-pro-preview': 'Gemini 3.1 Pro Preview',
      'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
      'gemini-2.5-pro': 'Gemini 2.5 Pro',
      'claude-opus-5-5': 'Claude Opus 5.5',
      'claude-sonnet-5-5': 'Claude Sonnet 5.5'
    };

    return {
      modelKey: normKey,
      modelDisplayName: modelNameMap[normKey] || normKey,
      pricingDate: reqDate,
      matchedTier,
      hasBreakdown,
      inputTokens: input,
      cacheWriteTokens: cacheWrite,
      cacheCreationTokens: cacheWrite,
      cacheTokens: cache,
      cacheReadTokens: cache,
      outputTokens: output,
      totalTokens: total,
      inputCostUSD: Number(inputCost.toFixed(4)),
      cacheWriteCostUSD: Number(cacheWriteCost.toFixed(4)),
      cacheCostUSD: Number(cacheCost.toFixed(4)),
      outputCostUSD: Number(outputCost.toFixed(4)),
      totalCostUSD: Number(totalCost.toFixed(4)),
      formattedTotalUSD: Number(totalCost.toFixed(2)),
      categoryBreakdown: {
        input: {
          tokens: input,
          ratePerMillion: matchedTier.inputPerMillion,
          costUSD: Number(inputCost.toFixed(4))
        },
        cacheWrite: {
          tokens: cacheWrite,
          ratePerMillion: cacheWriteRate,
          costUSD: Number(cacheWriteCost.toFixed(4))
        },
        cache: {
          tokens: cache,
          ratePerMillion: matchedTier.cacheReadPerMillion,
          costUSD: Number(cacheCost.toFixed(4))
        },
        output: {
          tokens: output,
          ratePerMillion: matchedTier.outputPerMillion,
          costUSD: Number(outputCost.toFixed(4))
        }
      },
      isSimulation: !hasBreakdown && total > 0 && !!options.simulationSplit,
      unpricedTokens,
      hybrid,
      exclusionsNote: '估值未包含项目：缓存存储费用、超大上下文单请求分档溢价、向量检索与搜索接地费用。',
      pricingNote: '缓存读取按官方 10% 优惠费率折算，不作普通输入计价；输出已含 thinking token，不重复计算。'
    };
  }

  // 官方依据订阅获取方式预设表 · 2026-11 口径
  const SUBSCRIPTION_ACQUISITION_PRESETS = [
    {
      id: 'normal_paid',
      name: '正常付费订阅',
      category: 'paid',
      status: 'active',
      verifiedDate: '2026-11',
      sourceUrl: 'https://one.google.com/about/plans',
      defaultPaid: 19.99,
      note: '按月或按年常规全额付费订阅'
    },
    {
      id: 'student_offer',
      name: '学生认证优惠 · Google One AI Student',
      category: 'discount',
      status: 'active',
      verifiedDate: '2026-11',
      sourceUrl: 'https://support.google.com/googleone/thread/460703251/updates-to-google-one-ai-student-offers-for-2026',
      defaultPaid: 0,
      note: '学生资格验证试用或专享折扣 · 按地区提供 Plus 与 Pro'
    },
    {
      id: 'pixel_bundle',
      name: 'Google Pixel 设备赠送',
      category: 'bundle_free',
      status: 'active',
      verifiedDate: '2026-11',
      sourceUrl: 'https://support.google.com/pixelphone/answer/13529884',
      defaultPaid: 0,
      note: '购买指定 Pixel 机型附赠权益 · 如 Pixel 11 Pro 系列赠送 6 个月'
    },
    {
      id: 'chromebook_bundle',
      name: 'Chromebook Plus 设备赠送',
      category: 'bundle_free',
      status: 'active',
      verifiedDate: '2026-11',
      sourceUrl: 'https://www.google.com/chromebook/chromebookplus/',
      defaultPaid: 0,
      note: '符合资格的 Chromebook Plus 设备赠送 Google AI Pro 权益'
    },
    {
      id: 'samsung_galaxy',
      name: 'Samsung Galaxy 设备指定活动',
      category: 'bundle_free',
      status: 'active',
      verifiedDate: '2026-11',
      sourceUrl: 'https://www.samsung.com/hk_en/offer/content-services-offer/tnc/',
      defaultPaid: 0,
      note: '指定 Galaxy 机型区域专享 Google AI Pro 活动 · 需在有效领取期内'
    },
    {
      id: 'jio_offer',
      name: 'Jio 运营商套餐权益',
      category: 'partner',
      status: 'expired_claim_active_use',
      verifiedDate: '2026-11',
      sourceUrl: 'https://www.jio.com/help/faq/mobile/offers/google-gemini-offer/',
      defaultPaid: 0,
      note: '历史活动 · 新领取已截止 · 已兑换者享有最长 18 个月权益'
    },
    {
      id: 'partner_carrier',
      name: '其他运营商 / 合作伙伴权益',
      category: 'partner',
      status: 'active',
      verifiedDate: '2026-11',
      sourceUrl: '',
      defaultPaid: 0,
      note: '宽带、通信套餐或第三方平台绑定的 AI 订阅权益'
    },
    {
      id: 'family_sharing',
      name: '家庭组共享 / 他人赠送',
      category: 'sharing',
      status: 'active',
      verifiedDate: '2026-11',
      sourceUrl: '',
      defaultPaid: 0,
      note: '加入家庭组成员车位或受赠权益 · 非公开促销'
    },
    {
      id: 'official_promo',
      name: 'Google 官方限时试用 / 促销活动',
      category: 'promo',
      status: 'active',
      verifiedDate: '2026-11',
      sourceUrl: '',
      defaultPaid: 0,
      note: '新用户首月免费或其他官方优惠码兑换'
    },
    {
      id: 'custom_source',
      name: '其他 / 自由自定义来源',
      category: 'custom',
      status: 'active',
      verifiedDate: '2026-11',
      sourceUrl: '',
      defaultPaid: null,
      note: '用户自定义填写的特定渠道或活动'
    }
  ];

  // 2026-11 各档位规格、倍率、云存储、Prompt/Flow 额度池基准及 Cloud Credits 参考
  const SUBSCRIPTION_TIER_SPECS = {
    free: {
      key: 'free',
      tierKey: 'free',
      name: 'Free',
      nameZh: '免费版',
      nameTw: '免費版',
      nameEn: 'Free',
      officialPriceUSD: 0,
      multiplier: null,
      windowDescZh: '每周基础刷新',
      windowDescTw: '每週基礎重新整理',
      windowDescEn: 'Weekly baseline refresh',
      storage: '15 GB',
      promptMonthly: null,
      flowPoolMonthly: null,
      flowOfficialZh: 'Flow 50/天',
      flowOfficialTw: 'Flow 50/天',
      flowOfficialEn: 'Flow 50/day',
      cloudCreditsZh: null,
      cloudCreditsTw: null,
      cloudCreditsEn: null
    },
    plus: {
      key: 'plus',
      tierKey: 'plus',
      name: 'Google AI Plus',
      nameZh: 'Google AI Plus',
      nameTw: 'Google AI Plus',
      nameEn: 'Google AI Plus',
      officialPriceUSD: 4.99,
      multiplier: null,
      windowDescZh: '基础提升窗口',
      windowDescTw: '基礎提升視窗',
      windowDescEn: 'Enhanced tier window',
      storage: '400 GB / 2 TB',
      promptMonthly: null,
      flowPoolMonthly: null,
      flowOfficialZh: 'Flow 50/天 + 200/月',
      flowOfficialTw: 'Flow 50/天 + 200/月',
      flowOfficialEn: 'Flow 50/day + 200/mo',
      cloudCreditsZh: null,
      cloudCreditsTw: null,
      cloudCreditsEn: null
    },
    pro: {
      key: 'pro',
      tierKey: 'pro',
      name: 'Google AI Pro',
      nameZh: 'Google AI Pro',
      nameTw: 'Google AI Pro',
      nameEn: 'Google AI Pro',
      officialPriceUSD: 19.99,
      multiplier: 1,
      windowDescZh: '1x · 5h+7d 窗口',
      windowDescTw: '1x · 5h+7d 視窗',
      windowDescEn: '1x · 5h+7d window',
      storage: '5 TB',
      promptMonthly: 50000,
      flowPoolMonthly: 150000,
      flowOfficialZh: '官方 +1,000/月',
      flowOfficialTw: '官方 +1,000/月',
      flowOfficialEn: 'Official +1,000/mo',
      cloudCreditsZh: '$10/月 Cloud Credits',
      cloudCreditsTw: '$10/月 Cloud Credits',
      cloudCreditsEn: '$10/mo Cloud Credits'
    },
    ultra_5x: {
      key: 'ultra_5x',
      tierKey: 'ultra',
      name: 'Google AI Ultra 5x',
      nameZh: 'Google AI Ultra 5x',
      nameTw: 'Google AI Ultra 5x',
      nameEn: 'Google AI Ultra 5x',
      officialPriceUSD: 99.99,
      multiplier: 5,
      windowDescZh: '5x Pro 窗口',
      windowDescTw: '5x Pro 視窗',
      windowDescEn: '5x Pro window',
      storage: '20 TB',
      promptMonthly: 250000,
      flowPoolMonthly: 750000,
      flowOfficialZh: '官方 +10,000/月',
      flowOfficialTw: '官方 +10,000/月',
      flowOfficialEn: 'Official +10,000/mo',
      cloudCreditsZh: '$40/月 Cloud Credits',
      cloudCreditsTw: '$40/月 Cloud Credits',
      cloudCreditsEn: '$40/mo Cloud Credits'
    },
    ultra_20x: {
      key: 'ultra_20x',
      tierKey: 'ultra',
      name: 'Google AI Ultra 20x',
      nameZh: 'Google AI Ultra 20x',
      nameTw: 'Google AI Ultra 20x',
      nameEn: 'Google AI Ultra 20x',
      officialPriceUSD: 199.99,
      multiplier: 20,
      windowDescZh: '20x Pro 窗口',
      windowDescTw: '20x Pro 視窗',
      windowDescEn: '20x Pro window',
      storage: '30 TB',
      promptMonthly: 1000000,
      flowPoolMonthly: 3000000,
      flowOfficialZh: '官方 +25,000/月',
      flowOfficialTw: '官方 +25,000/月',
      flowOfficialEn: 'Official +25,000/mo',
      cloudCreditsZh: '$100/月 Cloud Credits',
      cloudCreditsTw: '$100/月 Cloud Credits',
      cloudCreditsEn: '$100/mo Cloud Credits'
    },
    ultra: {
      key: 'ultra',
      tierKey: 'ultra',
      name: 'Google AI Ultra',
      nameZh: 'Google AI Ultra',
      nameTw: 'Google AI Ultra',
      nameEn: 'Google AI Ultra',
      officialPriceUSD: null,
      priceRangeUSD: [99.99, 199.99],
      priceRangeTextZh: '$99.99–$199.99/月',
      priceRangeTextTw: '$99.99–$199.99/月',
      priceRangeTextEn: '$99.99–$199.99/mo',
      multiplier: null,
      windowDescZh: '5x–20x Pro 窗口',
      windowDescTw: '5x–20x Pro 視窗',
      windowDescEn: '5x–20x Pro window',
      storage: '20–30 TB',
      promptMonthly: null,
      flowPoolMonthly: null,
      flowOfficialZh: '官方 +10,000–25,000/月',
      flowOfficialTw: '官方 +10,000–25,000/月',
      flowOfficialEn: 'Official +10,000–25,000/mo',
      cloudCreditsZh: '$40–$100/月 Cloud Credits',
      cloudCreditsTw: '$40–$100/月 Cloud Credits',
      cloudCreditsEn: '$40–$100/mo Cloud Credits'
    },
    team_standard: {
      key: 'team_standard',
      tierKey: 'team',
      name: 'Team Standard',
      nameZh: 'Team Standard',
      nameTw: 'Team Standard',
      nameEn: 'Team Standard',
      officialPriceUSD: 20,
      multiplier: 1,
      windowDescZh: '1x · 团队席位共享池',
      windowDescTw: '1x · 團隊席位共享池',
      windowDescEn: '1x · Team seat shared pool',
      storage: null,
      promptMonthly: 50000,
      flowPoolMonthly: 150000,
      flowOfficialZh: '团队席位共享 · 可选 PAYG 扩展',
      flowOfficialTw: '團隊席位共享 · 可選 PAYG 擴展',
      flowOfficialEn: 'Shared seat quota · optional PAYG',
      cloudCreditsZh: null,
      cloudCreditsTw: null,
      cloudCreditsEn: null
    },
    team_premium: {
      key: 'team_premium',
      tierKey: 'team',
      name: 'Team Premium',
      nameZh: 'Team Premium',
      nameTw: 'Team Premium',
      nameEn: 'Team Premium',
      officialPriceUSD: 100,
      multiplier: 5,
      windowDescZh: '5x · 团队高阶共享池',
      windowDescTw: '5x · 團隊高階共享池',
      windowDescEn: '5x · High-capacity team pool',
      storage: null,
      promptMonthly: 250000,
      flowPoolMonthly: 750000,
      flowOfficialZh: '5x 席位共享 · 可选 PAYG 扩展',
      flowOfficialTw: '5x 席位共享 · 可選 PAYG 擴展',
      flowOfficialEn: '5x seat quota · optional PAYG',
      cloudCreditsZh: null,
      cloudCreditsTw: null,
      cloudCreditsEn: null
    },
    enterprise: {
      key: 'enterprise',
      tierKey: 'enterprise',
      name: 'Gemini Enterprise',
      nameZh: 'Gemini Enterprise',
      nameTw: 'Gemini Enterprise',
      nameEn: 'Gemini Enterprise',
      officialPriceUSD: 45,
      multiplier: 5,
      windowDescZh: '企业组织级 7D 共享池',
      windowDescTw: '企業組織級 7D 共享池',
      windowDescEn: 'Enterprise pooled 7D quota',
      storage: null,
      promptMonthly: 250000,
      flowPoolMonthly: 750000,
      flowOfficialZh: '组织席位池化共享 · Cloud 治理',
      flowOfficialTw: '組織席位池化共享 · Cloud 治理',
      flowOfficialEn: 'Pooled org seats · Cloud governance',
      cloudCreditsZh: null,
      cloudCreditsTw: null,
      cloudCreditsEn: null
    },
    payg: {
      key: 'payg',
      tierKey: 'payg',
      name: 'Workspace Pay-As-You-Go',
      nameZh: 'Workspace / Cloud 按量计费',
      nameTw: 'Workspace / Cloud 按量計費',
      nameEn: 'Workspace / Cloud PAYG',
      officialPriceUSD: 0,
      multiplier: null,
      windowDescZh: '按 Token API 费率实时计费',
      windowDescTw: '按 Token API 費率即時計算',
      windowDescEn: 'Billed per token at API pricing',
      storage: null,
      promptMonthly: null,
      flowPoolMonthly: null,
      flowOfficialZh: '预付 AI Credits / Cloud 账单结算',
      flowOfficialTw: '預付 AI Credits / Cloud 帳單結算',
      flowOfficialEn: 'Prepaid AI Credits / Cloud Billing',
      cloudCreditsZh: null,
      cloudCreditsTw: null,
      cloudCreditsEn: null
    }
  };

  // 分套餐 × 分地区官方月付参考价二维矩阵 · 2026-11 校准
  const SUBSCRIPTION_TIER_REGION_PRICES = {
    US: { currency: 'USD', symbol: '$', plus: 4.99, pro: 19.99, ultra_5x: 99.99, ultra_20x: 199.99 },
    JP: { currency: 'JPY', symbol: '¥', plus: 750, pro: 2900, ultra_5x: 14500, ultra_20x: 32000 },
    KR: { currency: 'KRW', symbol: '₩', plus: 7000, pro: 29000, ultra_5x: 119000, ultra_20x: 300000 },
    TW: { currency: 'TWD', symbol: 'NT$', plus: 160, pro: 650, ultra_5x: 3250, ultra_20x: 6500 },
    HK: { currency: 'HKD', symbol: 'HK$', plus: 38, pro: 158, ultra_5x: 799, ultra_20x: 1588 },
    EU: { currency: 'EUR', symbol: '€', plus: 5.49, pro: 21.99, ultra_5x: 99.99, ultra_20x: 219.99 },
    GB: { currency: 'GBP', symbol: '£', plus: 4.99, pro: 18.99, ultra_5x: 94.99, ultra_20x: 189.99 },
    AU: { currency: 'AUD', symbol: 'AU$', plus: 7.99, pro: 32.99, ultra_5x: 164.99, ultra_20x: 329.99 },
    SG: { currency: 'SGD', symbol: 'S$', plus: 6.99, pro: 28.99, ultra_5x: 139.99, ultra_20x: 279.99 },
    CA: { currency: 'CAD', symbol: 'CA$', plus: 6.99, pro: 26.99, ultra_5x: 139.99, ultra_20x: 279.99 },
    IN: { currency: 'INR', symbol: '₹', plus: 499, pro: 1950, ultra_5x: 6500, ultra_20x: 19500 },
    TR: { currency: 'TRY', symbol: '₺', plus: 199.99, pro: 869.99, ultra_5x: 4749.99, ultra_20x: 8999.99 },
    BR: { currency: 'BRL', symbol: 'R$', plus: 24.90, pro: 96.90, ultra_5x: 499.90, ultra_20x: 999.90 },
    EG: { currency: 'EGP', symbol: 'EGP ', plus: 239.99, pro: 939.99, ultra_5x: 4399.99, ultra_20x: 8799.99 }
  };

  const CURRENCY_SYMBOLS = {
    USD: '$',
    CNY: '¥',
    JPY: '¥',
    HKD: 'HK$',
    EUR: '€',
    GBP: '£',
    SGD: 'S$',
    TRY: '₺',
    NGN: '₦',
    TWD: 'NT$',
    PHP: '₱',
    INR: '₹',
    BRL: 'R$',
    CAD: 'CA$',
    AUD: 'AU$',
    MYR: 'RM ',
    KRW: '₩',
    NZD: 'NZ$',
    THB: '฿',
    VND: '₫',
    IDR: 'Rp ',
    PKR: '₨ ',
    MXN: '$',
    ARS: '$',
    CLP: '$',
    COP: '$',
    PEN: 'S/ ',
    CHF: 'CHF ',
    UAH: '₴',
    PLN: 'zł ',
    SEK: 'kr ',
    NOK: 'kr ',
    DKK: 'kr ',
    CZK: 'Kč ',
    HUF: 'Ft ',
    RON: 'lei ',
    ZAR: 'R ',
    EGP: 'EGP ',
    KES: 'KSh ',
    AED: 'AED ',
    SAR: 'SAR ',
    ILS: '₪ '
  };

  // 订阅地区参考价与静态汇率，供本地估算使用 · 基准货币 CNY · 2026-11
  const SUBSCRIPTION_REGIONS_PRESET = [
    // 亚太与大洋洲
    { id: 'TW', name: '中国台湾', nameTw: '中國台灣', nameEn: 'Taiwan', flag: '', currency: 'TWD', symbol: 'NT$', monthlyPrice: 650, rateToCNY: 0.21, aliases: ['tw', 'ntd', 'twd', 'taiwan', '台湾', '台灣', '中国台湾', '中國台灣', '台区', '台區'] },
    { id: 'HK', name: '中国香港', nameTw: '中國香港', nameEn: 'Hong Kong', flag: '', currency: 'HKD', symbol: 'HK$', monthlyPrice: 158.00, rateToCNY: 0.857, aliases: ['hk', 'hong kong', '香港', '中国香港', '中國香港', '港区', '港區'] },
    { id: 'JP', name: '日本', nameTw: '日本', nameEn: 'Japan', flag: '', currency: 'JPY', symbol: '¥', monthlyPrice: 2900, rateToCNY: 0.0425, aliases: ['jp', 'japan', '日本', '日区', '日區'] },
    { id: 'KR', name: '韩国', nameTw: '韓國', nameEn: 'South Korea', flag: '', currency: 'KRW', symbol: '₩', monthlyPrice: 29000, rateToCNY: 0.0051, aliases: ['kr', 'korea', 'south korea', '韩国', '韓國', '韩区', '韓區'] },
    { id: 'AU', name: '澳大利亚', nameTw: '澳洲', nameEn: 'Australia', flag: '', currency: 'AUD', symbol: 'AU$', monthlyPrice: 32.99, rateToCNY: 4.45, aliases: ['au', 'aud', 'australia', '澳大利亚', '澳洲', '澳大利亞', '澳区', '澳區', '澳大利亚 (澳区)', '澳洲 (澳區)'] },
    { id: 'NZ', name: '新西兰', nameTw: '紐西蘭', nameEn: 'New Zealand', flag: '', currency: 'NZD', symbol: 'NZ$', monthlyPrice: 34.99, rateToCNY: 4.05, aliases: ['nz', 'nzd', 'new zealand', '新西兰', '紐西蘭'] },
    { id: 'SG', name: '新加坡', nameTw: '新加坡', nameEn: 'Singapore', flag: '', currency: 'SGD', symbol: 'S$', monthlyPrice: 28.99, rateToCNY: 5.12, aliases: ['sg', 'singapore', '新加坡', '星洲'] },
    { id: 'MY', name: '马来西亚', nameTw: '馬來西亞', nameEn: 'Malaysia', flag: '', currency: 'MYR', symbol: 'RM ', monthlyPrice: 97.99, rateToCNY: 1.55, aliases: ['my', 'myr', 'malaysia', '马来西亚', '馬來西亞', '大马', '大馬'] },
    { id: 'TH', name: '泰国', nameTw: '泰國', nameEn: 'Thailand', flag: '', currency: 'THB', symbol: '฿', monthlyPrice: 750, rateToCNY: 0.20, aliases: ['th', 'thb', 'thailand', '泰国', '泰國'] },
    { id: 'VN', name: '越南', nameTw: '越南', nameEn: 'Vietnam', flag: '', currency: 'VND', symbol: '₫', monthlyPrice: 489000, rateToCNY: 0.00028, aliases: ['vn', 'vnd', 'vietnam', '越南'] },
    { id: 'ID', name: '印度尼西亚', nameTw: '印度尼西亞', nameEn: 'Indonesia', flag: '', currency: 'IDR', symbol: 'Rp ', monthlyPrice: 309000, rateToCNY: 0.00044, aliases: ['id', 'idr', 'indonesia', '印度尼西亚', '印度尼西亞', '印尼'] },
    { id: 'PH', name: '菲律宾', nameTw: '菲律賓', nameEn: 'Philippines', flag: '', currency: 'PHP', symbol: '₱', monthlyPrice: 1100, rateToCNY: 0.117, aliases: ['ph', 'php', 'philippines', '菲律宾', '菲律賓'] },
    { id: 'IN', name: '印度', nameTw: '印度', nameEn: 'India', flag: '', currency: 'INR', symbol: '₹', monthlyPrice: 1950, rateToCNY: 0.076, aliases: ['in', 'inr', 'india', '印度', '印区', '印區'] },
    { id: 'PK', name: '巴基斯坦', nameTw: '巴基斯坦', nameEn: 'Pakistan', flag: '', currency: 'PKR', symbol: '₨ ', monthlyPrice: 5600, rateToCNY: 0.024, aliases: ['pk', 'pkr', 'pakistan', '巴基斯坦'] },

    // 北美与拉美
    { id: 'US', name: '美国', nameTw: '美國', nameEn: 'United States', flag: '', currency: 'USD', symbol: '$', monthlyPrice: 19.99, rateToCNY: 6.72, aliases: ['us', 'usa', 'united states', '美国', '美國', '美区', '美區'] },
    { id: 'CA', name: '加拿大', nameTw: '加拿大', nameEn: 'Canada', flag: '', currency: 'CAD', symbol: 'CA$', monthlyPrice: 26.99, rateToCNY: 4.88, aliases: ['ca', 'cad', 'canada', '加拿大'] },
    { id: 'MX', name: '墨西哥', nameTw: '墨西哥', nameEn: 'Mexico', flag: '', currency: 'MXN', symbol: '$', monthlyPrice: 395, rateToCNY: 0.36, aliases: ['mx', 'mxn', 'mexico', '墨西哥'] },
    { id: 'BR', name: '巴西', nameTw: '巴西', nameEn: 'Brazil', flag: '', currency: 'BRL', symbol: 'R$', monthlyPrice: 96.90, rateToCNY: 1.18, aliases: ['br', 'brl', 'brazil', '巴西'] },
    { id: 'TR', name: '土耳其', nameTw: '土耳其', nameEn: 'Turkey', flag: '', currency: 'TRY', symbol: '₺', monthlyPrice: 869.99, rateToCNY: 0.133, aliases: ['tr', 'try', 'turkey', '土耳其', '土区', '土區'] },
    { id: 'AR', name: '阿根廷', nameTw: '阿根廷', nameEn: 'Argentina', flag: '', currency: 'ARS', symbol: '$', monthlyPrice: 19999, rateToCNY: 0.0065, aliases: ['ar', 'ars', 'argentina', '阿根廷'] },
    { id: 'CL', name: '智利', nameTw: '智利', nameEn: 'Chile', flag: '', currency: 'CLP', symbol: '$', monthlyPrice: 18990, rateToCNY: 0.0072, aliases: ['cl', 'clp', 'chile', '智利'] },
    { id: 'CO', name: '哥伦比亚', nameTw: '哥倫比亞', nameEn: 'Colombia', flag: '', currency: 'COP', symbol: '$', monthlyPrice: 84900, rateToCNY: 0.0016, aliases: ['co', 'cop', 'colombia', '哥伦比亚', '哥倫比亞'] },
    { id: 'PE', name: '秘鲁', nameTw: '秘魯', nameEn: 'Peru', flag: '', currency: 'PEN', symbol: 'S/ ', monthlyPrice: 76.90, rateToCNY: 1.82, aliases: ['pe', 'pen', 'peru', '秘鲁', '秘魯'] },

    // 欧洲与欧亚
    { id: 'GB', name: '英国', nameTw: '英國', nameEn: 'United Kingdom', flag: '', currency: 'GBP', symbol: '£', monthlyPrice: 18.99, rateToCNY: 8.75, aliases: ['gb', 'uk', 'gbp', 'united kingdom', '英国', '英國', '英区', '英區'] },
    { id: 'EU', name: '欧洲', nameTw: '歐洲', nameEn: 'Europe', flag: '', currency: 'EUR', symbol: '€', monthlyPrice: 21.99, rateToCNY: 7.52, aliases: ['eu', 'eur', 'euro', 'europe', 'europe / eu', '欧洲', '歐洲', '欧盟', '歐盟', '欧洲/欧盟', '德國', '德国', '法国', '法國', '意大利', '義大利', '西班牙', '荷兰', '荷蘭', '欧洲/欧盟 (德法意西荷等)', '歐洲/歐盟 (德法義西荷等)'] },
    { id: 'CH', name: '瑞士', nameTw: '瑞士', nameEn: 'Switzerland', flag: '', currency: 'CHF', symbol: 'CHF ', monthlyPrice: 17.00, rateToCNY: 7.85, aliases: ['ch', 'chf', 'switzerland', '瑞士'] },
    { id: 'UA', name: '乌克兰', nameTw: '烏克蘭', nameEn: 'Ukraine', flag: '', currency: 'UAH', symbol: '₴', monthlyPrice: 900, rateToCNY: 0.162, aliases: ['ua', 'uah', 'ukraine', '乌克兰', '烏克蘭'] },
    { id: 'PL', name: '波兰', nameTw: '波蘭', nameEn: 'Poland', flag: '', currency: 'PLN', symbol: 'zł ', monthlyPrice: 97.99, rateToCNY: 1.72, aliases: ['pl', 'pln', 'poland', '波兰', '波蘭'] },
    { id: 'SE', name: '瑞典', nameTw: '瑞典', nameEn: 'Sweden', flag: '', currency: 'SEK', symbol: 'kr ', monthlyPrice: 239, rateToCNY: 0.65, aliases: ['se', 'sek', 'sweden', '瑞典'] },
    { id: 'NO', name: '挪威', nameTw: '挪威', nameEn: 'Norway', flag: '', currency: 'NOK', symbol: 'kr ', monthlyPrice: 239, rateToCNY: 0.63, aliases: ['no', 'nok', 'norway', '挪威'] },
    { id: 'DK', name: '丹麦', nameTw: '丹麥', nameEn: 'Denmark', flag: '', currency: 'DKK', symbol: 'kr ', monthlyPrice: 169, rateToCNY: 1.01, aliases: ['dk', 'dkk', 'denmark', '丹麦', '丹麥'] },
    { id: 'CZ', name: '捷克', nameTw: '捷克', nameEn: 'Czechia', flag: '', currency: 'CZK', symbol: 'Kč ', monthlyPrice: 529, rateToCNY: 0.30, aliases: ['cz', 'czk', 'czech', 'czechia', '捷克'] },
    { id: 'HU', name: '匈牙利', nameTw: '匈牙利', nameEn: 'Hungary', flag: '', currency: 'HUF', symbol: 'Ft ', monthlyPrice: 8990, rateToCNY: 0.0185, aliases: ['hu', 'huf', 'hungary', '匈牙利'] },
    { id: 'RO', name: '罗马尼亚', nameTw: '羅馬尼亞', nameEn: 'Romania', flag: '', currency: 'RON', symbol: 'lei ', monthlyPrice: 109.99, rateToCNY: 1.51, aliases: ['ro', 'ron', 'romania', '罗马尼亚', '羅馬尼亞'] },

    // 中东与非洲
    { id: 'NG', name: '尼日利亚', nameTw: '奈及利亞', nameEn: 'Nigeria', flag: '', currency: 'NGN', symbol: '₦', monthlyPrice: 28500, rateToCNY: 0.0042, aliases: ['ng', 'ngn', 'nigeria', '尼日利亚', '奈及利亞', '尼区', '尼區'] },
    { id: 'ZA', name: '南非', nameTw: '南非', nameEn: 'South Africa', flag: '', currency: 'ZAR', symbol: 'R ', monthlyPrice: 429.99, rateToCNY: 0.38, aliases: ['za', 'zar', 'south africa', '南非'] },
    { id: 'EG', name: '埃及', nameTw: '埃及', nameEn: 'Egypt', flag: '', currency: 'EGP', symbol: 'EGP ', monthlyPrice: 939.99, rateToCNY: 0.136, aliases: ['eg', 'egp', 'egypt', '埃及'] },
    { id: 'KE', name: '肯尼亚', nameTw: '肯亞', nameEn: 'Kenya', flag: '', currency: 'KES', symbol: 'KSh ', monthlyPrice: 2800, rateToCNY: 0.052, aliases: ['ke', 'kes', 'kenya', '肯尼亚', '肯亞'] },
    { id: 'AE', name: '阿联酋', nameTw: '阿聯酋', nameEn: 'United Arab Emirates', flag: '', currency: 'AED', symbol: 'AED ', monthlyPrice: 76.99, rateToCNY: 1.83, aliases: ['ae', 'aed', 'uae', 'emirates', 'united arab emirates', '阿联酋', '阿聯酋', '迪拜', '杜拜'] },
    { id: 'SA', name: '沙特阿拉伯', nameTw: '沙烏地阿拉伯', nameEn: 'Saudi Arabia', flag: '', currency: 'SAR', symbol: 'SAR ', monthlyPrice: 85.99, rateToCNY: 1.79, aliases: ['sa', 'sar', 'saudi', 'saudi arabia', '沙特', '沙特阿拉伯', '沙烏地阿拉伯'] },
    { id: 'IL', name: '以色列', nameTw: '以色列', nameEn: 'Israel', flag: '', currency: 'ILS', symbol: '₪ ', monthlyPrice: 79.90, rateToCNY: 1.85, aliases: ['il', 'ils', 'israel', '以色列'] },

    // 大中华区/人民币与自定义
    { id: 'CN', name: '中国大陆', nameTw: '中國大陸', nameEn: 'China Mainland', flag: '', currency: 'CNY', symbol: '¥', monthlyPrice: 140.00, rateToCNY: 1.0, aliases: ['cn', 'cny', 'china', 'china mainland', '中国', '中國', '中国大陆', '中國大陸', '中国大陆 (CNY)', '中國大陸 (CNY)', '人民币', '人民幣', '国内', '國內'] }
  ];

  function resolvePlanSpecKey(tierKey = null, multiplier = null, override = null) {
    const ov = typeof override === 'string' ? override.trim().toLowerCase() : '';
    if (ov === 'payg' || /pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b|workspace\s+ai\s+credits/.test(ov)) return 'payg';
    if (ov === 'team_premium' || ov === 'team-premium' || ov === 'team premium' || ov === 'teams_tier_premium') return 'team_premium';
    if (ov === 'team_standard' || ov === 'team-standard' || ov === 'team standard' || ov === 'teams_tier_standard' || ov === 'standard-tier' || ov === 'standard_tier') return 'team_standard';
    if (ov === 'enterprise' || ov === 'gemini enterprise' || ov === 'enterprise-tier' || ov === 'enterprise_tier' || ov === 'teams_tier_enterprise' || /\benterprise\b/.test(ov)) return 'enterprise';
    if (ov === 'free' || ov === 'teams_tier_free') return 'free';
    if (ov === 'plus' || ov === 'teams_tier_plus') return 'plus';
    if (ov === 'pro' || ov === 'teams_tier_pro') return 'pro';
    if (ov === 'ultra_5x' || ov === 'ultra 5x' || ov === 'ultra-5x' || ov === '5x') return 'ultra_5x';
    if (ov === 'ultra_20x' || ov === 'ultra 20x' || ov === 'ultra-20x' || ov === '20x') return 'ultra_20x';
    if (ov === 'ultra' || ov === 'google ai ultra') return 'ultra';
    const tk = typeof tierKey === 'string' ? tierKey.trim().toLowerCase() : '';
    const mult = Number(multiplier);
    if (tk === 'payg') return 'payg';
    if (tk === 'team_premium') return 'team_premium';
    if (tk === 'team_standard') return 'team_standard';
    if (tk === 'team') return mult >= 5 ? 'team_premium' : 'team_standard';
    if (tk === 'enterprise') return 'enterprise';
    if (tk === 'free') return 'free';
    if (tk === 'plus') return 'plus';
    if (tk === 'pro') return 'pro';
    if (tk === 'ultra_5x' || tk === 'ultra 5x' || tk === 'ultra-5x') return 'ultra_5x';
    if (tk === 'ultra_20x' || tk === 'ultra 20x' || tk === 'ultra-20x') return 'ultra_20x';
    if (tk === 'ultra') {
      if (mult === 5) return 'ultra_5x';
      if (mult === 20) return 'ultra_20x';
      return 'ultra';
    }
    return 'unknown';
  }

  function getPlanTierSpec(specKey) {
    return SUBSCRIPTION_TIER_SPECS[specKey] || null;
  }

  /**
   * 查询指定地区 + 指定套餐的官方参考月价（2026-11 二维矩阵优先，其余地区按 USD 参考价换算）
   */
  function getRegionPlanReferencePrice(regionOrPreset, specKey = 'pro') {
    const preset = (typeof regionOrPreset === 'string')
      ? findRegionPreset(regionOrPreset)
      : (regionOrPreset && typeof regionOrPreset === 'object' ? regionOrPreset : null);
    const sk = (specKey && SUBSCRIPTION_TIER_SPECS[specKey]) ? specKey : 'pro';
    if (sk === 'free' || sk === 'payg') {
      return {
        available: true,
        isRange: false,
        monthlyPrice: 0,
        currency: preset?.currency || 'USD',
        symbol: preset?.symbol || '$',
        source: 'preset_region'
      };
    }
    if (sk === 'ultra') {
      return {
        available: false,
        isRange: true,
        monthlyPrice: null,
        minUsd: 99.99,
        maxUsd: 199.99,
        currency: preset?.currency || 'USD',
        symbol: preset?.symbol || '$',
        source: 'unknown'
      };
    }
    if (!preset) {
      const spec = SUBSCRIPTION_TIER_SPECS[sk];
      return {
        available: spec && spec.officialPriceUSD !== null && spec.officialPriceUSD !== undefined,
        isRange: false,
        monthlyPrice: spec?.officialPriceUSD ?? null,
        currency: 'USD',
        symbol: '$',
        source: 'official_reference'
      };
    }
    const matrixRow = SUBSCRIPTION_TIER_REGION_PRICES[preset.id];
    if (matrixRow && matrixRow[sk] !== undefined) {
      return {
        available: true,
        isRange: false,
        monthlyPrice: Number(matrixRow[sk]),
        currency: matrixRow.currency,
        symbol: matrixRow.symbol || preset.symbol || (CURRENCY_SYMBOLS[matrixRow.currency] || '$'),
        source: 'preset_region'
      };
    }
    if (sk === 'pro' && Number.isFinite(Number(preset.monthlyPrice))) {
      return {
        available: true,
        isRange: false,
        monthlyPrice: Number(preset.monthlyPrice),
        currency: preset.currency,
        symbol: preset.symbol || (CURRENCY_SYMBOLS[preset.currency] || '$'),
        source: 'preset_region'
      };
    }
    const spec = SUBSCRIPTION_TIER_SPECS[sk];
    if (spec && Number.isFinite(Number(spec.officialPriceUSD))) {
      const usdRef = Number(spec.officialPriceUSD);
      const converted = preset.currency === 'USD'
        ? usdRef
        : convertCurrency(usdRef, 'USD', preset.currency, preset.id);
      if (converted !== null && Number.isFinite(converted)) {
        const rounded = (preset.currency === 'JPY' || preset.currency === 'KRW' || preset.currency === 'VND' || preset.currency === 'IDR' || preset.currency === 'CLP' || preset.currency === 'COP' || preset.currency === 'HUF' || preset.currency === 'TWD' || preset.currency === 'INR' || preset.currency === 'NGN')
          ? Math.round(converted)
          : Number(converted.toFixed(2));
        return {
          available: true,
          isRange: false,
          monthlyPrice: rounded,
          currency: preset.currency,
          symbol: preset.symbol || (CURRENCY_SYMBOLS[preset.currency] || '$'),
          source: 'preset_converted'
        };
      }
    }
    return {
      available: false,
      isRange: false,
      monthlyPrice: null,
      currency: preset.currency || 'USD',
      symbol: preset.symbol || '$',
      source: 'unknown'
    };
  }

  function findRegionPreset(regionQuery) {
    if (!regionQuery || typeof regionQuery !== 'string') return null;
    const raw = regionQuery.trim();
    if (!raw) return null;
    const q = raw.toLowerCase();
    const stripped = raw.replace(/\s*\([A-Za-z]{2,4}\)\s*$/i, '').trim().toLowerCase();
    return SUBSCRIPTION_REGIONS_PRESET.find(r =>
      r.id.toLowerCase() === q ||
      r.name.toLowerCase() === q ||
      (r.nameTw && r.nameTw.toLowerCase() === q) ||
      (r.nameEn && r.nameEn.toLowerCase() === q) ||
      (stripped && (
        r.name.toLowerCase() === stripped ||
        (r.nameTw && r.nameTw.toLowerCase() === stripped) ||
        (r.nameEn && r.nameEn.toLowerCase() === stripped)
      )) ||
      r.aliases.some(a => a.toLowerCase() === q || q.includes(a.toLowerCase()))
    ) || null;
  }

  function resolveCurrencyRateToCNY(currency, regionQuery = null) {
    let cur = String(currency || '').toUpperCase();
    if (cur === 'NTD') cur = 'TWD';
    if (cur === 'CNY') return 1.0;
    let preset = findRegionPreset(regionQuery);
    if (!preset || (cur && preset.currency !== cur)) {
      preset = SUBSCRIPTION_REGIONS_PRESET.find(r => r.currency === cur);
    }
    if (preset && preset.rateToCNY) return preset.rateToCNY;
    if (cur === 'USD') return 6.72;
    if (cur === 'HKD') return 0.857;
    if (cur === 'TWD') return 0.21;
    if (cur === 'JPY') return 0.0425;
    if (cur === 'EUR') return 7.52;
    if (cur === 'GBP') return 8.75;
    return null;
  }

  function convertToCNY(amount, currency, regionQuery = null) {
    if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return null;
    const num = Number(amount);
    if (num === 0) return 0;
    const rate = resolveCurrencyRateToCNY(currency, regionQuery);
    if (!rate) return null;
    return Number((num * rate).toFixed(2));
  }

  /**
   * 跨币种通用换算（依托 CNY 基准静态汇率，支持 USD / HKD / TWD / CNY 及全部预设地区币种）。
   */
  function convertCurrency(amount, fromCurrency, toCurrency, regionQuery = null) {
    if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return null;
    const num = Number(amount);
    if (num === 0) return 0;
    let from = String(fromCurrency || 'USD').trim().toUpperCase();
    let to = String(toCurrency || 'USD').trim().toUpperCase();
    if (from === 'NTD') from = 'TWD';
    if (to === 'NTD') to = 'TWD';
    if (from === to) return Number(num.toFixed(2));
    const fromRate = resolveCurrencyRateToCNY(from, regionQuery);
    const toRate = resolveCurrencyRateToCNY(to, null);
    if (!fromRate || !toRate) return null;
    return Number(((num * fromRate) / toRate).toFixed(2));
  }

  function resolveEffectivePlanStatus(livePlanStatus, customSettings, options = {}) {
    const rawLive = livePlanStatus && typeof livePlanStatus === 'object' ? livePlanStatus : null;
    const rawCustom = customSettings && typeof customSettings === 'object' ? customSettings : null;
    const cachedLive = options.cachedLivePlan && typeof options.cachedLivePlan === 'object' ? options.cachedLivePlan : null;

    // 当前账号标识
    const currentEmail = rawLive?.email || options.currentEmail || cachedLive?.email || null;
    const customAccount = rawCustom?.email || rawCustom?.account || null;

    // 账号隔离验证：若自定义设置声明了具体账号（非 default），且与当前账号（非 default）不匹配，则不得套用
    const normCustomAcc = customAccount ? String(customAccount).trim().toLowerCase() : '';
    const normCurrentEmail = currentEmail ? String(currentEmail).trim().toLowerCase() : '';
    const isCustomAccountMatched = !normCustomAcc || normCustomAcc === 'default' || !normCurrentEmail || normCurrentEmail === 'default' || normCustomAcc === normCurrentEmail;
    const effectiveCustom = isCustomAccountMatched ? rawCustom : null;

    // 1. 套餐名称与识别状态
    let status = 'unidentified';
    let tierKey = 'unknown';
    let tierName = '未知';
    let tierId = null;
    let teamsTier = null;
    let planName = '未知';
    let tierSource = 'unknown';
    let multiplier = rawLive?.multiplier || cachedLive?.multiplier || null;

    const rawTierOverride = effectiveCustom?.planTierOverride || effectiveCustom?.tierOverride || effectiveCustom?.planTier || null;
    const normTierOverride = (typeof rawTierOverride === 'string' && rawTierOverride.trim() && rawTierOverride.trim().toLowerCase() !== 'auto')
      ? rawTierOverride.trim()
      : null;

    const sanitizeTierDisplayName = (rawName) => String(rawName || '')
      .replace(/\s*[（(]([^）)]+)[）)]/g, (_, inner) => (/^\s*\d+x\s*$/i.test(inner) ? ` ${inner.trim().toLowerCase()}` : ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (normTierOverride) {
      status = (rawLive && rawLive.status === 'identified') ? 'identified' : 'custom';
      tierSource = 'custom';
      tierId = rawLive?.tierId || cachedLive?.tierId || null;
      teamsTier = rawLive?.teamsTier || cachedLive?.teamsTier || null;
      const lowerOverride = normTierOverride.toLowerCase();

      if (lowerOverride === 'free' || lowerOverride === 'teams_tier_free') {
        tierKey = 'free';
        tierName = 'Free';
        planName = 'Free';
        multiplier = null;
      } else if (lowerOverride === 'payg' || /pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b|workspace\s+ai\s+credits/.test(lowerOverride)) {
        tierKey = 'payg';
        tierName = 'Workspace Pay-As-You-Go';
        planName = 'Workspace Pay-As-You-Go';
        multiplier = null;
      } else if (lowerOverride === 'team_standard' || lowerOverride === 'team-standard' || lowerOverride === 'team standard' || lowerOverride === 'teams_tier_standard' || lowerOverride === 'standard-tier') {
        tierKey = 'team';
        tierName = 'Team Standard';
        planName = 'Team Standard';
        multiplier = 1;
      } else if (lowerOverride === 'team_premium' || lowerOverride === 'team-premium' || lowerOverride === 'team premium' || lowerOverride === 'teams_tier_premium') {
        tierKey = 'team';
        tierName = 'Team Premium';
        planName = 'Team Premium';
        multiplier = 5;
      } else if (lowerOverride === 'enterprise' || lowerOverride === 'gemini enterprise' || lowerOverride === 'enterprise-tier' || lowerOverride === 'teams_tier_enterprise') {
        tierKey = 'enterprise';
        tierName = 'Gemini Enterprise';
        planName = 'Gemini Enterprise';
        multiplier = 5;
      } else if (lowerOverride === 'pro' || lowerOverride === 'teams_tier_pro') {
        tierKey = 'pro';
        tierName = 'Google AI Pro';
        planName = 'Google AI Pro';
        multiplier = 1;
      } else if (lowerOverride === 'plus' || lowerOverride === 'teams_tier_plus') {
        tierKey = 'plus';
        tierName = 'Google AI Plus';
        planName = 'Google AI Plus';
        multiplier = null;
      } else if (lowerOverride === 'ultra_5x' || lowerOverride === 'ultra 5x' || lowerOverride === 'ultra-5x' || lowerOverride === '5x') {
        tierKey = 'ultra';
        tierName = 'Google AI Ultra 5x';
        planName = 'Google AI Ultra 5x';
        multiplier = 5;
      } else if (lowerOverride === 'ultra_20x' || lowerOverride === 'ultra 20x' || lowerOverride === 'ultra-20x' || lowerOverride === '20x') {
        tierKey = 'ultra';
        tierName = 'Google AI Ultra 20x';
        planName = 'Google AI Ultra 20x';
        multiplier = 20;
      } else if (lowerOverride === 'ultra' || lowerOverride === 'google ai ultra') {
        tierKey = 'ultra';
        tierName = 'Google AI Ultra';
        planName = 'Google AI Ultra';
        multiplier = null;
      } else {
        const multMatch = normTierOverride.match(/(\d+x)/i);
        if (/ultra/i.test(normTierOverride)) {
          tierKey = 'ultra';
          if (multMatch) {
            multiplier = parseInt(multMatch[1], 10);
            tierName = `Google AI Ultra ${multMatch[1].toLowerCase()}`;
          } else {
            tierName = sanitizeTierDisplayName(normTierOverride);
          }
        } else {
          tierKey = 'custom';
          tierName = normTierOverride;
        }
        planName = tierName;
      }
    } else if (rawLive && rawLive.status === 'identified' && rawLive.tierKey !== 'unknown') {
      status = 'identified';
      tierKey = rawLive.tierKey;
      tierName = sanitizeTierDisplayName(rawLive.tierName) || rawLive.tierName;
      tierId = rawLive.tierId;
      teamsTier = rawLive.teamsTier || null;
      planName = rawLive.planName || tierName;
      tierSource = 'live';
      multiplier = rawLive.multiplier || multiplier;
    } else if (effectiveCustom && effectiveCustom.tierName) {
      status = 'custom';
      tierKey = effectiveCustom.tierKey || 'custom';
      tierName = sanitizeTierDisplayName(effectiveCustom.tierName);
      tierId = effectiveCustom.tierId || rawLive?.tierId || cachedLive?.tierId || null;
      teamsTier = effectiveCustom.teamsTier || rawLive?.teamsTier || cachedLive?.teamsTier || null;
      planName = tierName;
      tierSource = 'custom';
    } else if (cachedLive && cachedLive.status === 'identified' && cachedLive.tierKey !== 'unknown') {
      status = 'identified';
      tierKey = cachedLive.tierKey;
      tierName = sanitizeTierDisplayName(cachedLive.tierName) || cachedLive.tierName;
      tierId = cachedLive.tierId;
      teamsTier = cachedLive.teamsTier || null;
      planName = cachedLive.planName || tierName;
      tierSource = 'cached_live';
      multiplier = cachedLive.multiplier || multiplier;
    }
    const tierSpecKey = resolvePlanSpecKey(tierKey, multiplier, normTierOverride || tierName);
    const tierSpec = getPlanTierSpec(tierSpecKey);
    const liveTierSpecKey = (rawLive && rawLive.status === 'identified' && rawLive.tierKey !== 'unknown')
      ? resolvePlanSpecKey(rawLive.tierKey, rawLive.multiplier, rawLive.tierName)
      : ((cachedLive && cachedLive.status === 'identified' && cachedLive.tierKey !== 'unknown')
        ? resolvePlanSpecKey(cachedLive.tierKey, cachedLive.multiplier, cachedLive.tierName)
        : 'unknown');

    // 2A. 账号所在地区 (accountRegion / country) 独立取值：用户显式选定的 accountRegion 优先于宿主探测值
    let country = '未知';
    let countrySource = 'unknown';
    const customAccVal = effectiveCustom?.accountRegion || effectiveCustom?.country;
    const isCustomAccValid = Boolean(customAccVal && typeof customAccVal === 'string' && customAccVal.trim() && !customAccVal.includes('未知'));
    const hasExplicitCustomAcc = Boolean(
      isCustomAccValid
      && typeof effectiveCustom?.accountRegion === 'string'
      && effectiveCustom.accountRegion.trim()
      && !effectiveCustom.accountRegion.includes('未知')
    );
    const isLiveCountryValid = rawLive?.country && rawLive.countrySource !== 'custom' && !String(rawLive.country).includes('未知');
    const isCachedCountryValid = cachedLive?.country && !String(cachedLive.country).includes('未知');
    if (hasExplicitCustomAcc) {
      country = customAccVal.trim();
      countrySource = 'custom';
    } else if (isLiveCountryValid) {
      country = String(rawLive.country).trim();
      countrySource = 'live';
    } else if (isCustomAccValid) {
      country = customAccVal.trim();
      countrySource = 'custom';
    } else if (isCachedCountryValid) {
      country = String(cachedLive.country).trim();
      countrySource = 'cached_live';
    }

    // 2B. 订阅国家 (subscriptionCountry / subscriptionRegion / region) 独立取值：用户通过选择器显式选定的订阅国家优先于宿主探测值
    let region = '未知';
    let regionSource = 'unknown';
    const liveRegVal = rawLive?.subscriptionCountry || rawLive?.subscriptionRegion || rawLive?.region;
    const customRegVal = effectiveCustom?.subscriptionCountry || effectiveCustom?.subscriptionRegion || effectiveCustom?.region;
    const cachedRegVal = cachedLive?.subscriptionCountry || cachedLive?.subscriptionRegion || cachedLive?.region;
    const isCustomRegValid = Boolean(customRegVal && typeof customRegVal === 'string' && customRegVal.trim() && !customRegVal.includes('未知'));
    const hasExplicitCustomReg = Boolean(
      isCustomRegValid
      && (
        (typeof effectiveCustom?.subscriptionCountry === 'string' && effectiveCustom.subscriptionCountry.trim() && !effectiveCustom.subscriptionCountry.includes('未知'))
        || (typeof effectiveCustom?.subscriptionRegion === 'string' && effectiveCustom.subscriptionRegion.trim() && !effectiveCustom.subscriptionRegion.includes('未知'))
        || effectiveCustom?.priceMode === 'preset'
        || effectiveCustom?.priceMode === 'custom'
      )
    );
    const isLiveRegionValid = liveRegVal && rawLive?.regionSource !== 'custom' && rawLive?.regionSource !== 'preset_region' && !String(liveRegVal).includes('未知');
    const isCachedRegionValid = cachedRegVal && !String(cachedRegVal).includes('未知');

    if (hasExplicitCustomReg) {
      region = customRegVal.trim();
      regionSource = 'custom';
    } else if (isLiveRegionValid) {
      region = String(liveRegVal).trim();
      regionSource = 'live';
    } else if (isCustomRegValid) {
      region = customRegVal.trim();
      regionSource = 'custom';
    } else if (isCachedRegionValid) {
      region = String(cachedRegVal).trim();
      regionSource = 'cached_live';
    }
    const subscriptionRegion = region;
    const subscriptionCountry = region;

    // 3. 订阅获取方式与活动有效期
    const customAcqId = effectiveCustom?.acquisitionSource || 'normal_paid';
    const presetAcq = SUBSCRIPTION_ACQUISITION_PRESETS.find(p => p.id === customAcqId) || null;
    const acquisitionSource = customAcqId;
    const acquisitionSourceName = effectiveCustom?.acquisitionSourceName || presetAcq?.name || '正常付费订阅';
    const acquisitionCategory = effectiveCustom?.acquisitionCategory || presetAcq?.category || 'paid';
    const validStartDate = effectiveCustom?.validStartDate || null;
    const validEndDate = effectiveCustom?.validEndDate || null;

    let isExpired = false;
    if (validEndDate && /^\d{4}-\d{2}-\d{2}$/.test(String(validEndDate))) {
      const rawNowOpt = options?.nowMs;
      const nowNum = (rawNowOpt !== null && rawNowOpt !== undefined && typeof rawNowOpt !== 'boolean' && !(typeof rawNowOpt === 'string' && !rawNowOpt.trim()))
        ? Number(rawNowOpt)
        : NaN;
      const refNow = (Number.isFinite(nowNum) && nowNum > 0)
        ? new Date(nowNum < 1e11 ? Math.round(nowNum * 1000) : Math.round(nowNum))
        : new Date();
      const today = formatLocalDateStr(refNow, options?.tzOffsetMinutes);
      if (today && String(validEndDate) < today) {
        isExpired = true;
      }
    }

    // 4. 订阅币种 (subscriptionCurrency / currency)、价格模式与实付价格解析
    // 明确区分两种价格模式：
    // 'preset': 跟随订阅国家参考价 (按所选国家实时派生参考定价与币种，不固定用户实付)
    // 'custom': 自定义实付金额 (尊重用户手动填写的金额，含 0 元，切换国家不覆盖)
    let priceMode = effectiveCustom?.priceMode;
    if (priceMode !== 'preset' && priceMode !== 'custom') {
      const hasCustomPaid = Boolean(effectiveCustom && (effectiveCustom.isZeroExtraCost || (effectiveCustom.actualPricePaid !== null && effectiveCustom.actualPricePaid !== undefined && effectiveCustom.actualPricePaid !== '')));
      if (effectiveCustom?.priceSource === 'preset_region') {
        priceMode = 'preset';
      } else if (hasCustomPaid && (effectiveCustom?.priceSource === 'custom' || !findRegionPreset(region) || effectiveCustom?.actualPricePaid !== findRegionPreset(region)?.monthlyPrice)) {
        priceMode = 'custom';
      } else {
        priceMode = 'preset';
      }
    }

    let actualPricePaid = null;
    // 生效档位（可能来自自定义覆盖）与实时识别档位不一致时，不能回退到实时档位的价格：
    // 例如覆盖为 Ultra（参考价为区间、无单一美元价）而实时为 Pro 时，旧写法会把 Pro 的 $19.99 当成 Ultra 的官方价。
    const liveTierMatchesEffective = tierSpecKey === 'unknown' || liveTierSpecKey === 'unknown' || liveTierSpecKey === tierSpecKey;
    let officialPriceMonthly = tierSpec?.officialPriceUSD
      ?? (liveTierMatchesEffective ? (rawLive?.officialPriceMonthly ?? cachedLive?.officialPriceMonthly ?? null) : null);
    const matchedRegionPreset = findRegionPreset(region);
    let rawCur = (effectiveCustom?.subscriptionCurrency || effectiveCustom?.currency) ? String(effectiveCustom.subscriptionCurrency || effectiveCustom.currency).trim().toUpperCase() : '';
    if (rawCur === 'NTD') rawCur = 'TWD';
    const isValidCustomCurrency = Boolean(rawCur && (CURRENCY_SYMBOLS[rawCur] || SUBSCRIPTION_REGIONS_PRESET.some(p => p.currency === rawCur)));
    // 显式锁定币种：明确声明为 custom 来源，或自定义模式下指定了币种，或币种与当前地区预设不一致且明确传入
    const isManualCurrency = isValidCustomCurrency && (
      effectiveCustom?.currencySource === 'custom' ||
      priceMode === 'custom' ||
      (matchedRegionPreset && rawCur !== matchedRegionPreset.currency && effectiveCustom?.currencySource !== 'preset_region')
    );

    let currency = 'USD';
    let currencySource = 'default';
    if (isManualCurrency) {
      currency = rawCur;
      currencySource = 'custom';
    } else if (matchedRegionPreset) {
      currency = matchedRegionPreset.currency;
      currencySource = 'preset_region';
    } else if (rawLive?.currency) {
      currency = rawLive.currency;
      currencySource = 'live';
    } else if (isValidCustomCurrency) {
      currency = rawCur;
      currencySource = 'custom';
    } else {
      currency = 'USD';
      currencySource = 'default';
    }
    if (currency === 'NTD') currency = 'TWD';
    if (!CURRENCY_SYMBOLS[currency]) currency = matchedRegionPreset?.currency || 'USD';

    const matchedCurrencyPreset = SUBSCRIPTION_REGIONS_PRESET.find(p => p.currency === currency);
    const curSymbol = CURRENCY_SYMBOLS[currency]
      || (matchedRegionPreset && matchedRegionPreset.currency === currency ? matchedRegionPreset.symbol : null)
      || (matchedCurrencyPreset ? matchedCurrencyPreset.symbol : null)
      || (currency + ' ');
    let billingCycle = '未知';
    let priceRangeNote = '未知';
    let isPriceEstimated = true;
    let priceSource = 'unknown';

    const isLivePaidValid = rawLive && rawLive.priceSource !== 'custom' && rawLive.priceSource !== 'preset_region' && rawLive.actualPricePaid !== null && rawLive.actualPricePaid !== undefined && Number.isFinite(Number(rawLive.actualPricePaid)) && Number(rawLive.actualPricePaid) >= 0;

    if (isLivePaidValid && !normTierOverride) {
      priceMode = 'live';
      actualPricePaid = Number(rawLive.actualPricePaid);
      isPriceEstimated = false;
      priceSource = 'live';
      billingCycle = rawLive.billingCycle || '月付';
      priceRangeNote = `${acquisitionSourceName} · 实际结算 ${curSymbol}${actualPricePaid} · ${billingCycle}`;
    } else if (priceMode === 'custom') {
      const isCustomZeroConfirmed = Boolean(effectiveCustom && (effectiveCustom.isZeroExtraCost || effectiveCustom.actualPricePaid === 0 || effectiveCustom.actualPricePaid === '0'));
      const isCustomPaidValid = Boolean(effectiveCustom && effectiveCustom.actualPricePaid !== null && effectiveCustom.actualPricePaid !== undefined && effectiveCustom.actualPricePaid !== '' && Number.isFinite(Number(effectiveCustom.actualPricePaid)) && Number(effectiveCustom.actualPricePaid) >= 0);

      if (isCustomZeroConfirmed) {
        actualPricePaid = 0;
        isPriceEstimated = false;
        priceSource = 'custom';
        billingCycle = effectiveCustom?.billingCycle || '随套餐赠送/免费';
        priceRangeNote = isExpired
          ? `${acquisitionSourceName} · 权益已到期`
          : `${acquisitionSourceName} · 订阅额外实付 ${curSymbol}0 · 用户确认`;
      } else if (isCustomPaidValid) {
        actualPricePaid = Number(effectiveCustom.actualPricePaid);
        isPriceEstimated = false;
        priceSource = 'custom';
        billingCycle = effectiveCustom.billingCycle || '月付';
        priceRangeNote = isExpired
          ? `${acquisitionSourceName} · 权益已到期`
          : `${acquisitionSourceName} · 用户实付 ${curSymbol}${actualPricePaid} · ${billingCycle}`;
      } else {
        actualPricePaid = null;
        isPriceEstimated = false;
        priceSource = 'custom';
        billingCycle = effectiveCustom?.billingCycle || '月付';
        priceRangeNote = `${acquisitionSourceName} · 待设置实付金额`;
      }
    } else {
      // priceMode === 'preset' 跟随订阅国家参考价，严格按二维矩阵派生；未指定子档的 Ultra 保持范围而不回退 Pro $19.99
      priceMode = 'preset';
      const effLookupSpecKey = (tierSpecKey === 'unknown' || tierSpecKey === 'custom') ? 'pro' : tierSpecKey;
      const isUnsplitUltra = effLookupSpecKey === 'ultra';
      if (effLookupSpecKey === 'free') {
        actualPricePaid = 0;
        officialPriceMonthly = 0;
        isPriceEstimated = false;
        priceSource = matchedRegionPreset ? 'preset_region' : 'official_reference';
        billingCycle = effectiveCustom?.billingCycle || '免费版';
        priceRangeNote = `${acquisitionSourceName} · ${curSymbol}0 · ${billingCycle}`;
      } else if (effLookupSpecKey === 'payg') {
        actualPricePaid = 0;
        officialPriceMonthly = 0;
        isPriceEstimated = false;
        priceSource = 'official_reference';
        billingCycle = effectiveCustom?.billingCycle || '按量计费 · API 费率';
        priceRangeNote = `${acquisitionSourceName} · ${curSymbol}0 席位费 · 按 Token API 费率计费`;
      } else if (isUnsplitUltra) {
        actualPricePaid = null;
        officialPriceMonthly = null;
        isPriceEstimated = false;
        priceSource = 'unknown';
        billingCycle = effectiveCustom?.billingCycle || '月付';
        priceRangeNote = `${acquisitionSourceName} · $99.99–$199.99/月 · 待选择档位`;
      } else if (matchedRegionPreset && effLookupSpecKey !== 'unknown') {
        const refObj = getRegionPlanReferencePrice(matchedRegionPreset, effLookupSpecKey);
        if (refObj.available && refObj.monthlyPrice !== null) {
          const refBaseCurrency = String(refObj.currency || matchedRegionPreset.currency || 'USD').toUpperCase();
          if (isManualCurrency && currency && refBaseCurrency && currency !== refBaseCurrency) {
            const convertedAmt = convertCurrency(Number(refObj.monthlyPrice), refBaseCurrency, currency, matchedRegionPreset.id);
            const zeroDec = /^(JPY|KRW|VND|IDR|CLP|COP|HUF|TWD|INR|NGN|PKR|ARS|KES)$/.test(currency);
            actualPricePaid = (convertedAmt !== null && Number.isFinite(Number(convertedAmt)))
              ? (zeroDec ? (Number(convertedAmt) >= 1000 ? Math.round(Number(convertedAmt) / 10) * 10 : Math.round(Number(convertedAmt))) : Number(Number(convertedAmt).toFixed(2)))
              : Number(refObj.monthlyPrice);
            isPriceEstimated = true;
            priceSource = 'preset_converted';
            billingCycle = effectiveCustom?.billingCycle || '月付';
            priceRangeNote = `${acquisitionSourceName} · 独立币种折算 ${curSymbol}${actualPricePaid} · ${billingCycle}`;
          } else {
            actualPricePaid = Number(refObj.monthlyPrice);
            isPriceEstimated = true;
            priceSource = 'preset_region';
            billingCycle = effectiveCustom?.billingCycle || '月付';
            priceRangeNote = `${acquisitionSourceName} · 地区参考价 ${curSymbol}${actualPricePaid} · ${billingCycle}`;
          }
        } else {
          actualPricePaid = null;
          isPriceEstimated = false;
          priceSource = 'unknown';
          billingCycle = effectiveCustom?.billingCycle || '月付';
          priceRangeNote = `${acquisitionSourceName} · 待设置订阅国家与价格`;
        }
      } else if (officialPriceMonthly !== null) {
        actualPricePaid = null;
        isPriceEstimated = true;
        priceSource = 'official_reference';
        billingCycle = '月付';
        priceRangeNote = `${acquisitionSourceName} · 官方参考价 $${officialPriceMonthly}/月`;
      } else {
        actualPricePaid = null;
        isPriceEstimated = false;
        priceSource = 'unknown';
        billingCycle = '未知';
        priceRangeNote = `${acquisitionSourceName} · 待设置订阅国家与价格`;
      }
    }

    // 5. 用户自定义备注（仅展示，不参与计算）
    const customNote = effectiveCustom?.customNote ? String(effectiveCustom.customNote).trim() : null;

    // 6. 额度池（自动识别/同档展示宿主实报；手动切换为其他套餐时切换至估算/基准并保留宿主实报副注）
    const promptCredits = rawLive?.promptCredits || cachedLive?.promptCredits || null;
    const flowCredits = rawLive?.flowCredits || cachedLive?.flowCredits || null;
    const hasHostLiveCredits = Boolean(
      (promptCredits && (promptCredits.available != null || promptCredits.monthly != null)) ||
      (flowCredits && (flowCredits.available != null || flowCredits.monthly != null))
    );
    const isManualTierOverride = Boolean(normTierOverride);
    const isDifferentFromHostTier = Boolean(
      isManualTierOverride && (!liveTierSpecKey || liveTierSpecKey === 'unknown' || liveTierSpecKey !== tierSpecKey)
    );
    const creditDisplayBasis = (isDifferentFromHostTier || (!hasHostLiveCredits && tierSpec))
      ? (tierSpecKey === 'pro' ? 'official_baseline' : 'plan_estimate')
      : 'host_live';
    const effectivePromptCredits = creditDisplayBasis === 'host_live'
      ? {
        available: promptCredits?.available ?? null,
        monthly: promptCredits?.monthly ?? tierSpec?.promptMonthly ?? null,
        basis: 'host_live',
        hostLive: promptCredits
      }
      : {
        available: null,
        monthly: tierSpec?.promptMonthly ?? null,
        basis: creditDisplayBasis,
        hostLive: hasHostLiveCredits ? promptCredits : null
      };
    const effectiveFlowCredits = creditDisplayBasis === 'host_live'
      ? {
        available: flowCredits?.available ?? null,
        monthly: flowCredits?.monthly ?? tierSpec?.flowPoolMonthly ?? null,
        officialText: tierSpec?.flowOfficialZh || null,
        basis: 'host_live',
        hostLive: flowCredits
      }
      : {
        available: null,
        monthly: tierSpec?.flowPoolMonthly ?? null,
        officialText: tierSpec?.flowOfficialZh || null,
        basis: creditDisplayBasis,
        hostLive: hasHostLiveCredits ? flowCredits : null
      };

    // 根据地区与币种自动折合人民币 CNY
    const rateRegion = (matchedRegionPreset && matchedRegionPreset.currency === currency) ? region : null;
    const effectiveRate = (matchedRegionPreset && matchedRegionPreset.currency === currency)
      ? matchedRegionPreset.rateToCNY
      : (matchedCurrencyPreset ? matchedCurrencyPreset.rateToCNY : (currency === 'USD' ? 6.72 : (currency === 'HKD' ? 0.857 : (currency === 'JPY' ? 0.0425 : (currency === 'CNY' ? 1.0 : null)))));
    const actualPricePaidCNY = actualPricePaid !== null ? convertToCNY(actualPricePaid, currency, rateRegion) : null;
    const actualPricePaidUSD = actualPricePaid !== null ? convertCurrency(actualPricePaid, currency, 'USD', rateRegion) : null;
    const cnyFormatted = actualPricePaidCNY !== null ? (currency === 'CNY' ? ('¥' + actualPricePaidCNY) : ('折合 ≈ ¥' + actualPricePaidCNY.toFixed(1) + ' CNY')) : null;

    if (actualPricePaidCNY !== null && actualPricePaid > 0 && currency !== 'CNY') {
      priceRangeNote += ' · ' + cnyFormatted;
    }

    return {
      status,
      tierKey,
      tierSpecKey,
      tierName,
      tierId,
      teamsTier,
      planName,
      planTierOverride: normTierOverride || 'auto',
      multiplier: multiplier || tierSpec?.multiplier || null,
      planSpec: tierSpec || null,
      email: currentEmail,
      accountRegion: country,
      country,
      countrySource,
      subscriptionCountry: region,
      subscriptionRegion,
      region,
      regionSource,
      regionPreset: matchedRegionPreset,
      subscriptionCurrency: currency,
      currency,
      currencySource,
      currencySymbol: curSymbol,
      actualPricePaidUSD,
      actualPricePaidCNY,
      cnyFormatted,
      exchangeRateToCNY: effectiveRate,
      billingCycle,
      acquisitionSource,
      acquisitionSourceName,
      acquisitionCategory,
      isZeroExtraCost: actualPricePaid === 0,
      validStartDate,
      validEndDate,
      isExpired,
      officialPriceMonthly,
      priceRangeNote,
      priceMode,
      actualPricePaid,
      isPriceEstimated,
      priceSource,
      customNote,
      promptCredits,
      flowCredits,
      creditDisplayBasis,
      effectivePromptCredits,
      effectiveFlowCredits,
      sources: {
        tier: tierSource,
        country: countrySource,
        region: regionSource,
        currency: currencySource,
        price: priceSource,
        acquisition: effectiveCustom?.acquisitionSource ? 'custom' : 'default'
      },
      hasCustomSettings: Boolean(effectiveCustom && (normTierOverride || effectiveCustom.country || effectiveCustom.region || effectiveCustom.subscriptionRegion || effectiveCustom.currency || effectiveCustom.actualPricePaid !== undefined || effectiveCustom.customNote || effectiveCustom.acquisitionSource)),
      planUiPrefs: {
        priceAnim: ['slot', 'focus', 'count'].includes(effectiveCustom?.priceAnim) ? effectiveCustom.priceAnim : 'slot',
        platinumPreset: ['warm18k', 'pt950', 'champagnePt'].includes(effectiveCustom?.platinumPreset) ? effectiveCustom.platinumPreset : 'warm18k',
        goldPreset: ['rose', 'champagne', 'neon'].includes(effectiveCustom?.goldPreset) ? effectiveCustom.goldPreset : 'rose',
        showDelta: effectiveCustom?.showDelta !== false
      },
      pricingTableVerifiedDate: '2026-11',
      updatedAt: effectiveCustom?.updatedAt || rawLive?.updatedAt || new Date().toISOString()
    };
  }

  function normalizeTokenHistoryPayload(payload, options = {}) {
    if (!payload || typeof payload !== 'object') return null;
    const source = options.source || 'all';
    const pricingDate = options.pricingDate || '2026-11-09';
    const modelId = options.modelId || 'gemini-3.8-flash';

    const dailyMapBySource = payload.dailyMapBySource && typeof payload.dailyMapBySource === 'object'
      ? payload.dailyMapBySource
      : { all: payload.dailyMap || {}, desktop: {}, cli: {} };

    const targetMap = dailyMapBySource[source] || dailyMapBySource.all || payload.dailyMap || {};
    const normalizedMap = {};
    for (const [k, rec] of Object.entries(targetMap)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !rec) continue;
      normalizedMap[k] = {
        total: Number(rec.total) || 0,
        input: Number(rec.input) || 0,
        output: Number(rec.output) || 0,
        cache: Number(rec.cache) || 0,
        steps: Number(rec.steps) || 0
      };
    }

    const nowDate = options.nowMs !== undefined && Number.isFinite(Number(options.nowMs))
      ? new Date(Number(options.nowMs))
      : new Date();
    const todayStr = options.todayStr || formatLocalDateStr(nowDate, options.tzOffsetMinutes ?? null);
    const currentMonthPrefix = todayStr.slice(0, 7);
    const currentYearPrefix = todayStr.slice(0, 4);

    let grandTotalTokens = 0;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCacheTokens = 0;
    let todayTokens = 0;
    let todayInputTokens = 0;
    let todayCacheTokens = 0;
    let yearInputTokens = 0;
    let yearCacheTokens = 0;
    let monthTokens = 0;
    let yearTokens = 0;
    let currentMonthInput = 0;
    let currentMonthOutput = 0;
    let currentMonthCache = 0;
    let activeDaysCount = 0;

    for (const [k, rec] of Object.entries(normalizedMap)) {
      if (rec.total > 0) activeDaysCount++;
      grandTotalTokens += rec.total;
      totalInputTokens += rec.input;
      totalOutputTokens += rec.output;
      totalCacheTokens += rec.cache;

      if (k === todayStr) {
        todayTokens += rec.total;
        todayInputTokens += rec.input;
        todayCacheTokens += rec.cache;
      }
      if (k.startsWith(currentMonthPrefix)) {
        monthTokens += rec.total;
        currentMonthInput += rec.input;
        currentMonthOutput += rec.output;
        currentMonthCache += rec.cache;
      }
      if (k.startsWith(currentYearPrefix)) {
        yearTokens += rec.total;
        yearInputTokens += rec.input;
        yearCacheTokens += rec.cache;
      }
    }

    const rawSum = payload.summary || {};
    const isScopedAccountView = Boolean(options.scopedAccountView || payload.scopedAccountView);
    if (source === 'all' && !isScopedAccountView) {
      if (Number(rawSum.totalInputTokens) > totalInputTokens) totalInputTokens = Number(rawSum.totalInputTokens);
      if (Number(rawSum.totalOutputTokens) > totalOutputTokens) totalOutputTokens = Number(rawSum.totalOutputTokens);
      if (Number(rawSum.totalCacheTokens) > totalCacheTokens) totalCacheTokens = Number(rawSum.totalCacheTokens);
      if (Number(rawSum.grandTotalTokens) > grandTotalTokens) grandTotalTokens = Number(rawSum.grandTotalTokens);
      if (Number(rawSum.todayInputTokens) > todayInputTokens) todayInputTokens = Number(rawSum.todayInputTokens);
      if (Number(rawSum.todayCacheTokens) > todayCacheTokens) todayCacheTokens = Number(rawSum.todayCacheTokens);
      if (Number(rawSum.yearInputTokens) > yearInputTokens) yearInputTokens = Number(rawSum.yearInputTokens);
      if (Number(rawSum.yearCacheTokens) > yearCacheTokens) yearCacheTokens = Number(rawSum.yearCacheTokens);
      if (Number(rawSum.currentMonthInput) > currentMonthInput) currentMonthInput = Number(rawSum.currentMonthInput);
      if (Number(rawSum.currentMonthOutput) > currentMonthOutput) currentMonthOutput = Number(rawSum.currentMonthOutput);
      if (Number(rawSum.currentMonthCache) > currentMonthCache) currentMonthCache = Number(rawSum.currentMonthCache);
      if (Number(rawSum.monthTokens) > monthTokens) monthTokens = Number(rawSum.monthTokens);
    }

    const refMonth = payload.referenceCost?.currentMonth;
    const refAll = payload.referenceCost?.all;
    if (refMonth && !isScopedAccountView) {
      if (refMonth.inputTokens && !currentMonthInput) currentMonthInput = Number(refMonth.inputTokens);
      if (refMonth.cacheTokens && !currentMonthCache) currentMonthCache = Number(refMonth.cacheTokens);
      if (refMonth.outputTokens && !currentMonthOutput) currentMonthOutput = Number(refMonth.outputTokens);
      if (refMonth.totalTokens && !monthTokens) monthTokens = Number(refMonth.totalTokens);
      else if (!monthTokens && (currentMonthInput || currentMonthOutput || currentMonthCache)) {
        monthTokens = currentMonthInput + currentMonthOutput + currentMonthCache;
      }
    }
    if (refAll && !isScopedAccountView) {
      if (refAll.inputTokens && !totalInputTokens) totalInputTokens = Number(refAll.inputTokens);
      if (refAll.cacheTokens && !totalCacheTokens) totalCacheTokens = Number(refAll.cacheTokens);
      if (refAll.outputTokens && !totalOutputTokens) totalOutputTokens = Number(refAll.outputTokens);
      if (refAll.totalTokens && !grandTotalTokens) grandTotalTokens = Number(refAll.totalTokens);
      else if (!grandTotalTokens && (totalInputTokens || totalOutputTokens || totalCacheTokens)) {
        grandTotalTokens = totalInputTokens + totalOutputTokens + totalCacheTokens;
      }
    }

    const allCacheStats = summarizeDailyMapCacheStats(normalizedMap);
    const monthCacheStats = summarizeDailyMapCacheStats(normalizedMap, currentMonthPrefix);
    const cacheReadStatsBySource = (payload.cacheReadStatsBySource && typeof payload.cacheReadStatsBySource === 'object')
      ? payload.cacheReadStatsBySource
      : {
        all: summarizeDailyMapCacheStats(dailyMapBySource.all || normalizedMap),
        desktop: summarizeDailyMapCacheStats(dailyMapBySource.desktop || {}),
        cli: summarizeDailyMapCacheStats(dailyMapBySource.cli || {})
      };

    const rawConvs = Object.prototype.hasOwnProperty.call(rawSum, 'totalConversations')
      ? Number(rawSum.totalConversations)
      : null;
    const activeKeysSorted = Object.keys(normalizedMap)
      .filter(k => normalizedMap[k] && normalizedMap[k].total > 0)
      .sort();
    const computedFirstUseDate = activeKeysSorted.length > 0 ? activeKeysSorted[0] : null;
    const declaredFirstUseDate = Object.prototype.hasOwnProperty.call(payload, 'firstUseDate')
      ? (payload.firstUseDate || null)
      : (rawSum.firstUseDate || null);
    // 切换账号或切换数据来源时，首次记录日期必须严格收敛到当前筛选范围的真实有效日期
    const effectiveFirstUseDate = (isScopedAccountView || source !== 'all')
      ? computedFirstUseDate
      : (declaredFirstUseDate && computedFirstUseDate
        ? (computedFirstUseDate < declaredFirstUseDate ? computedFirstUseDate : declaredFirstUseDate)
        : (declaredFirstUseDate || computedFirstUseDate || null));
    const effectiveConversations = (source !== 'all' && grandTotalTokens === 0 && activeDaysCount === 0)
      ? 0
      : ((rawConvs !== null && Number.isFinite(rawConvs)) ? rawConvs : activeDaysCount);
    const summary = {
      grandTotalTokens,
      totalInputTokens,
      totalOutputTokens,
      totalCacheTokens,
      todayTokens,
      todayInputTokens,
      todayCacheTokens,
      yearInputTokens,
      yearCacheTokens,
      monthTokens,
      yearTokens,
      currentMonthInput,
      currentMonthOutput,
      currentMonthCache,
      activeDaysCount,
      totalConversations: effectiveConversations,
      firstUseDate: effectiveFirstUseDate,
      cacheReadStats: allCacheStats,
      currentMonthCacheReadStats: monthCacheStats
    };

    let referenceCost = payload.referenceCost;
    if (!referenceCost || !referenceCost.all || !referenceCost.currentMonth) {
      const calcRefAll = calculateReferenceModelCost({
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        cacheTokens: totalCacheTokens,
        totalTokens: grandTotalTokens
      }, modelId, { pricingDate, mode: 'all' });

      const calcRefMonth = calculateReferenceModelCost({
        inputTokens: currentMonthInput,
        outputTokens: currentMonthOutput,
        cacheTokens: currentMonthCache,
        totalTokens: monthTokens
      }, modelId, { pricingDate, mode: 'all' });

      referenceCost = {
        all: calcRefAll,
        currentMonth: calcRefMonth,
        hybrid: referenceCost?.hybrid || calcRefAll,
        currentMonthHybrid: referenceCost?.currentMonthHybrid || calcRefMonth
      };
    }

    const dailyModelMapBySource = payload.dailyModelMapBySource && typeof payload.dailyModelMapBySource === 'object'
      ? payload.dailyModelMapBySource
      : null;
    const dailyModelMap = dailyModelMapBySource
      ? (dailyModelMapBySource[source] || dailyModelMapBySource.all || {})
      : (payload.dailyModelMap || {});

    return {
      schemaVersion: payload.schemaVersion || '0.8.8',
      version: payload.version || '0.8.8',
      updatedAt: payload.updatedAt || '',
      firstUseDate: summary.firstUseDate,
      currentPeriod: payload.currentPeriod || {
        key: currentMonthPrefix,
        periodType: 'calendar_month',
        label: currentMonthPrefix,
        isCurrentMonth: true
      },
      planStatus: payload.planStatus || null,
      rawPlanStatus: payload.rawPlanStatus || payload.planStatus || null,
      customPlanSettings: payload.customPlanSettings || null,
      costEstimate: payload.costEstimate || null,
      costEstimateCurrentMonth: payload.costEstimateCurrentMonth || null,
      costEstimateBySource: payload.costEstimateBySource || null,
      referenceCost,
      summary,
      cacheReadStatsBySource,
      dailyMap: normalizedMap,
      dailyMapBySource,
      dailyModelMap,
      dailyModelMapBySource,
      modelMetaByKey: payload.modelMetaByKey || null
    };
  }

  /**
   * 按周期统计级别映射热力图 5 档色阶 (0..4)
   * @param {number} value - 当前 Token 用量
   * @param {'day'|'week'|'month'} [kind='day'] - 统计周期
   * @param {number} [maxInWindow=0] - 本窗口最大值 (week/month 模式下用于相对分位计算)
   * @returns {number} 0..4 对应的档位索引
   *
   * 分位策略说明：
   * - day: 采用每日绝对阈值 (0, <3M, <15M, <60M, >=60M)，保障单日细粒度用量感知。
   * - week / month: 采用相对本窗口最大值分位 (0: 0, <=25%: 1, <=50%: 2, <=75%: 3, >75%: 4)，
   *   自适应对比不同周期用量，避免月/周用量套用日阈值造成全部打满峰值色阶。
   */
  function getLvlForRange(value, kind = 'day', maxInWindow = 0) {
    const v = Number(value) || 0;
    if (v <= 0) return 0;
    if (kind === 'day') {
      if (v < 3e6) return 1;
      if (v < 15e6) return 2;
      if (v < 60e6) return 3;
      return 4;
    }
    const max = Number(maxInWindow) || 0;
    if (max <= 0) return 1;
    const ratio = v / max;
    if (ratio <= 0.25) return 1;
    if (ratio <= 0.50) return 2;
    if (ratio <= 0.75) return 3;
    return 4;
  }

  /**
   * 计算混合非线性响应 f(V, V_anchor) ∈ [0, 1]
   * 公式: f(V) = 0.35 * ((log10(max(c, 10)) - 1) / (log10(Va) - 1)) + 0.65 * (c / Va)^0.42
   * 其中 c = min(V, Va)
   */
  function computeMixedScaleResponse(value, anchor = 100e6) {
    const v = Number(value);
    const va = Number(anchor);
    if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(va) || va <= 10) return 0;
    const c = Math.min(v, va);
    const denom = Math.log10(va) - 1;
    if (denom <= 0) return 0;
    const logTerm = Math.max(0, (Math.log10(Math.max(c, 10)) - 1) / denom);
    const powTerm = Math.pow(c / va, 0.42);
    const f = 0.35 * logTerm + 0.65 * powTerm;
    if (!Number.isFinite(f)) return 0;
    return Math.max(0, Math.min(1, f));
  }

  const YEARLY_BUBBLE_ANCHORS = [
    { anchor: 100e3, sizePx: 24 },
    { anchor: 1e6, sizePx: 32 },
    { anchor: 10e6, sizePx: 40 },
    { anchor: 100e6, sizePx: 49 },
    { anchor: 1e9, sizePx: 58 }
  ];

  const DAILY_BAR_ANCHORS = [
    { anchor: 100e3, ratio: 0.38 },
    { anchor: 1e6, ratio: 0.52 },
    { anchor: 10e6, ratio: 0.68 },
    { anchor: 100e6, ratio: 0.84 },
    { anchor: 500e6, ratio: 1.0 }
  ];

  const WEEKLY_BAR_ANCHORS = [
    { anchor: 400e3, ratio: 0.38 },
    { anchor: 4e6, ratio: 0.52 },
    { anchor: 40e6, ratio: 0.68 },
    { anchor: 400e6, ratio: 0.84 },
    { anchor: 2e9, ratio: 1.0 }
  ];

  /**
   * 跨档单调分锚点连续插值核心：
   * 保留 35% 对数 + 65% 幂律 (0.42 指数) 混合形态；每段均从上一个锚点尺寸平滑接起，
   * 不因窗口跨入更高包络而缩小自身或其它同值数据点，达到物理上限后封顶并标记 overflow。
   */
  function computePiecewiseAnchorScale(value, anchors, minPx, zeroPx = 0) {
    const v = Number(value);
    if (!Number.isFinite(v) || v <= 0) {
      return { size: zeroPx, response: 0, overflow: false };
    }
    const list = Array.isArray(anchors) && anchors.length ? anchors : [{ anchor: 1e9, size: 58 }];
    const topItem = list[list.length - 1];
    const topAnchor = topItem.anchor;
    const topSize = topItem.size;
    const overflow = v > topAnchor;
    const clamped = Math.min(v, topAnchor);

    let outSize = topSize;
    for (let i = 0; i < list.length; i++) {
      const curr = list[i];
      if (clamped <= curr.anchor) {
        const prevA = i === 0 ? 0 : list[i - 1].anchor;
        const prevY = i === 0 ? minPx : list[i - 1].size;
        let t = 0;
        if (i === 0) {
          const denom = Math.log10(curr.anchor) - 1;
          const lt = (clamped <= 10 || denom <= 0)
            ? 0
            : Math.max(0, (Math.log10(clamped) - 1) / denom);
          const pt = Math.pow(clamped / curr.anchor, 0.42);
          t = 0.35 * lt + 0.65 * pt;
        } else {
          const lt = (Math.log10(clamped) - Math.log10(prevA)) / (Math.log10(curr.anchor) - Math.log10(prevA));
          const pPrev = Math.pow(prevA, 0.42);
          const pCurr = Math.pow(curr.anchor, 0.42);
          const pt = (Math.pow(clamped, 0.42) - pPrev) / (pCurr - pPrev);
          t = 0.35 * lt + 0.65 * pt;
        }
        t = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
        outSize = prevY + (curr.size - prevY) * t;
        break;
      }
    }
    const span = Math.max(1e-6, topSize - minPx);
    return {
      size: outSize,
      response: Math.max(0, Math.min(1, (outSize - minPx) / span)),
      overflow
    };
  }

  /**
   * 固定色彩插值响应 f ∈ [0, 1]（不随当前窗口最大包络变化而褪色或降档）
   */
  function computeColorScaleResponse(value, mode = 'heat') {
    const v = Number(value) || 0;
    if (v <= 0) return 0;
    if (mode === 'yearly') {
      const anchors = YEARLY_BUBBLE_ANCHORS.map((x) => ({ anchor: x.anchor, size: x.sizePx }));
      return computePiecewiseAnchorScale(v, anchors, 8.0, 5.0).response;
    }
    if (mode === 'weekly') {
      const anchors = WEEKLY_BAR_ANCHORS.map((x) => ({ anchor: x.anchor, size: x.ratio * 96 }));
      return computePiecewiseAnchorScale(v, anchors, 3.0, 0).response;
    }
    return computeMixedScaleResponse(v, 100e6);
  }

  /**
   * 按当前窗口最大值返回量级包络参数：
   * 包络决定参考圆、右侧刻度线与超量标识；图形尺寸与刻度线坐标均调用同一套连续分锚点映射。
   * mode: 'yearly' | 'dailyBar' | 'weekly' | 'heat'
   */
  function resolveScaleEnvelope(windowMax, mode = 'yearly') {
    const maxVal = Math.max(0, Number(windowMax) || 0);
    if (mode === 'heat') {
      return {
        mode: 'heat',
        tier: 'heat-100M',
        label: '100M',
        anchor: 100e6,
        dCap: 58,
        hCap: 1.0,
        overflow: maxVal > 100e6,
        overflowThreshold: 100e6,
        refTicks: [100e3, 1e6, 10e6, 100e6]
      };
    }

    if (mode === 'weekly') {
      if (maxVal <= 400e3) {
        return { mode: 'weekly', tier: '400K', label: '400K', anchor: 400e3, hCap: 0.38, overflow: false, overflowThreshold: 2e9, refTicks: [40e3, 400e3] };
      }
      if (maxVal <= 4e6) {
        return { mode: 'weekly', tier: '4M', label: '4M', anchor: 4e6, hCap: 0.52, overflow: false, overflowThreshold: 2e9, refTicks: [400e3, 4e6] };
      }
      if (maxVal <= 40e6) {
        return { mode: 'weekly', tier: '40M', label: '40M', anchor: 40e6, hCap: 0.68, overflow: false, overflowThreshold: 2e9, refTicks: [4e6, 40e6] };
      }
      if (maxVal <= 400e6) {
        return { mode: 'weekly', tier: '400M', label: '400M', anchor: 400e6, hCap: 0.84, overflow: false, overflowThreshold: 2e9, refTicks: [4e6, 40e6, 400e6] };
      }
      if (maxVal <= 2e9) {
        return { mode: 'weekly', tier: '2B', label: '2B', anchor: 2e9, hCap: 1.0, overflow: false, overflowThreshold: 2e9, refTicks: [4e6, 40e6, 400e6, 2e9] };
      }
      return { mode: 'weekly', tier: '2B+', label: '2B+', anchor: 2e9, hCap: 1.0, overflow: true, overflowThreshold: 2e9, refTicks: [4e6, 40e6, 400e6, 2e9] };
    }

    if (mode === 'dailyBar') {
      if (maxVal <= 100e3) {
        return { mode: 'dailyBar', tier: '100K', label: '100K', anchor: 100e3, hCap: 0.38, overflow: false, overflowThreshold: 500e6, refTicks: [10e3, 100e3] };
      }
      if (maxVal <= 1e6) {
        return { mode: 'dailyBar', tier: '1M', label: '1M', anchor: 1e6, hCap: 0.52, overflow: false, overflowThreshold: 500e6, refTicks: [10e3, 100e3, 1e6] };
      }
      if (maxVal <= 10e6) {
        return { mode: 'dailyBar', tier: '10M', label: '10M', anchor: 10e6, hCap: 0.68, overflow: false, overflowThreshold: 500e6, refTicks: [100e3, 1e6, 10e6] };
      }
      if (maxVal <= 100e6) {
        return { mode: 'dailyBar', tier: '100M', label: '100M', anchor: 100e6, hCap: 0.84, overflow: false, overflowThreshold: 500e6, refTicks: [1e6, 10e6, 100e6] };
      }
      if (maxVal <= 500e6) {
        return { mode: 'dailyBar', tier: '500M', label: '500M', anchor: 500e6, hCap: 1.0, overflow: false, overflowThreshold: 500e6, refTicks: [1e6, 10e6, 100e6, 500e6] };
      }
      return { mode: 'dailyBar', tier: '500M+', label: '500M+', anchor: 500e6, hCap: 1.0, overflow: true, overflowThreshold: 500e6, refTicks: [1e6, 10e6, 100e6, 500e6] };
    }

    // 默认 'yearly'
    if (maxVal <= 100e3) {
      return { mode: 'yearly', tier: '100K', label: '100K', anchor: 100e3, dCap: 24, hCap: 0.38, overflow: false, overflowThreshold: 1e9, refRings: [100e3] };
    }
    if (maxVal <= 1e6) {
      return { mode: 'yearly', tier: '1M', label: '1M', anchor: 1e6, dCap: 32, hCap: 0.52, overflow: false, overflowThreshold: 1e9, refRings: [100e3, 1e6] };
    }
    if (maxVal <= 10e6) {
      return { mode: 'yearly', tier: '10M', label: '10M', anchor: 10e6, dCap: 40, hCap: 0.68, overflow: false, overflowThreshold: 1e9, refRings: [1e6, 10e6] };
    }
    if (maxVal <= 100e6) {
      return { mode: 'yearly', tier: '100M', label: '100M', anchor: 100e6, dCap: 49, hCap: 0.84, overflow: false, overflowThreshold: 1e9, refRings: [1e6, 10e6, 100e6] };
    }
    if (maxVal <= 1e9) {
      return { mode: 'yearly', tier: '1B', label: '1B', anchor: 1e9, dCap: 58, hCap: 1.0, overflow: false, overflowThreshold: 1e9, refRings: [1e6, 10e6, 100e6, 1e9] };
    }
    return { mode: 'yearly', tier: '1B+', label: '1B+', anchor: 1e9, dCap: 58, hCap: 1.0, overflow: true, overflowThreshold: 1e9, refRings: [1e6, 10e6, 100e6, 1e9] };
  }

  /**
   * 映射今年月度气泡直径 (保留浮点精度，共用连续分锚点映射，跨包络不缩小)
   * V <= 0 返回 D = 5.0px (R = 2.5px)；V > 1B 封顶 D = 58.0px 并标记 overflow
   */
  function mapBubbleDiameter(value, _envelope) {
    const v = Number(value) || 0;
    if (v <= 0) {
      return { diameter: 5.0, radius: 2.5, response: 0, overflow: false };
    }
    const anchors = YEARLY_BUBBLE_ANCHORS.map((x) => ({ anchor: x.anchor, size: x.sizePx }));
    const res = computePiecewiseAnchorScale(v, anchors, 8.0, 5.0);
    return {
      diameter: res.size,
      radius: res.size / 2,
      response: res.response,
      overflow: res.overflow
    };
  }

  /**
   * 映射每日/每周柱状图总像素高度 (保留浮点精度，共用连续分锚点映射，跨包络不缩小)
   * linear 模式: V > 0 -> minPx + (chartHeightPx - minPx) * clamp(V / linearMax, 0, 1)
   */
  function mapBarHeightPx(value, envelope, chartHeightPx = 140, options = {}) {
    const v = Number(value) || 0;
    const heightPx = Math.max(1, Number(chartHeightPx) || 140);
    const minPx = Number.isFinite(Number(options.minPx)) ? Number(options.minPx) : 4.0;
    const mode = options.mode === 'linear' ? 'linear' : 'mixed';
    if (v <= 0) {
      return { height: 0, response: 0, overflow: false };
    }
    if (mode === 'linear') {
      const linearMax = Math.max(1, Number(options.linearMax) || (envelope && envelope.anchor) || v);
      const response = Math.max(0, Math.min(1, v / linearMax));
      return {
        height: minPx + (heightPx - minPx) * response,
        response,
        overflow: false
      };
    }
    const isWeekly = options.scaleKind === 'weekly'
      || (envelope && envelope.mode === 'weekly')
      || (envelope && /^(400K|4M|40M|400M|2B\+?)$/.test(String(envelope.tier || '')));
    const rawAnchors = isWeekly ? WEEKLY_BAR_ANCHORS : DAILY_BAR_ANCHORS;
    const anchors = rawAnchors.map((x) => ({
      anchor: x.anchor,
      size: Math.max(minPx, x.ratio * heightPx)
    }));
    const res = computePiecewiseAnchorScale(v, anchors, minPx, 0);
    return {
      height: res.size,
      response: res.response,
      overflow: res.overflow
    };
  }

  /**
   * 计算堆叠柱内部各非零分段高度：
   * 非零最小保底 minSegPx (默认 1.5px)，且严格保证 sum(heightPx) === totalHeightPx，
   * 原始占比 rawRatio 始终按真实数值 value / sum 计算。
   */
  function allocateStackedSegmentHeights(segments, totalHeightPx, minSegPx = 1.5) {
    const list = Array.isArray(segments) ? segments : [];
    const targetH = Math.max(0, Number(totalHeightPx) || 0);
    const rawSum = list.reduce((acc, item) => acc + Math.max(0, Number(item && item.value) || 0), 0);
    if (rawSum <= 0 || targetH <= 0) {
      return list.map((item) => ({ ...item, heightPx: 0, rawRatio: 0, floored: false }));
    }

    const activeIdx = [];
    for (let i = 0; i < list.length; i++) {
      if ((Number(list[i] && list[i].value) || 0) > 0) activeIdx.push(i);
    }
    const n = activeIdx.length;
    const heights = new Array(list.length).fill(0);
    const flooredFlags = new Array(list.length).fill(false);

    if (n === 1) {
      heights[activeIdx[0]] = targetH;
    } else if (n > 1) {
      const effFloor = Math.min(Math.max(0, Number(minSegPx) || 0), targetH / n);
      const locked = new Set();
      let remPx = targetH;
      let remValSum = rawSum;
      let changed = true;

      while (changed) {
        changed = false;
        if (remValSum <= 0) break;
        for (const idx of activeIdx) {
          if (locked.has(idx)) continue;
          const v = Math.max(0, Number(list[idx].value) || 0);
          const est = (v / remValSum) * remPx;
          if (est < effFloor) {
            locked.add(idx);
            heights[idx] = effFloor;
            flooredFlags[idx] = true;
            remPx -= effFloor;
            remValSum -= v;
            changed = true;
          }
        }
      }

      if (remValSum > 0 && remPx > 0) {
        for (const idx of activeIdx) {
          if (locked.has(idx)) continue;
          const v = Math.max(0, Number(list[idx].value) || 0);
          heights[idx] = (v / remValSum) * remPx;
        }
      } else {
        const unlocked = activeIdx.filter((idx) => !locked.has(idx));
        if (unlocked.length > 0) {
          const share = Math.max(0, remPx) / unlocked.length;
          for (const idx of unlocked) heights[idx] = share;
        }
      }

      // 将浮点舍入误差微调回最高柱段，确保 sum === targetH
      const sumH = heights.reduce((a, b) => a + b, 0);
      const diff = targetH - sumH;
      if (Math.abs(diff) > 1e-12) {
        let maxIdx = activeIdx[0];
        for (const idx of activeIdx) {
          if (heights[idx] > heights[maxIdx]) maxIdx = idx;
        }
        heights[maxIdx] = Math.max(0, heights[maxIdx] + diff);
      }
    }

    return list.map((item, idx) => {
      const v = Math.max(0, Number(item && item.value) || 0);
      return {
        ...item,
        heightPx: heights[idx],
        rawRatio: v > 0 ? v / rawSum : 0,
        floored: flooredFlags[idx]
      };
    });
  }

  function _hexToRgbNorm(hex) {
    const clean = String(hex || '').trim().replace(/^#/, '');
    let full = clean;
    if (clean.length === 3) {
      full = clean.split('').map((c) => c + c).join('');
    }
    if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
    const n = parseInt(full, 16);
    return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
  }

  function _rgbNormToHsl({ r, g, b }) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = 0;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return { h: h * 60, s, l };
  }

  function _hslToHex({ h, s, l }) {
    const hh = (((Number(h) || 0) % 360) + 360) % 360;
    const ss = Math.max(0, Math.min(1, Number(s) || 0));
    const ll = Math.max(0, Math.min(1, Number(l) || 0));
    const c = (1 - Math.abs(2 * ll - 1)) * ss;
    const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
    const m = ll - c / 2;
    let r1 = 0, g1 = 0, b1 = 0;
    if (hh < 60) { r1 = c; g1 = x; }
    else if (hh < 120) { r1 = x; g1 = c; }
    else if (hh < 180) { g1 = c; b1 = x; }
    else if (hh < 240) { g1 = x; b1 = c; }
    else if (hh < 300) { r1 = x; b1 = c; }
    else { r1 = c; b1 = x; }
    const toByte = (v) => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2, '0');
    return `#${toByte(r1)}${toByte(g1)}${toByte(b1)}`;
  }

  /**
   * HSL 色彩空间两点短弧插值
   */
  function interpolateHslHex(hexA, hexB, t) {
    const rgbA = _hexToRgbNorm(hexA);
    const rgbB = _hexToRgbNorm(hexB);
    if (!rgbA) return String(hexB || '#9333ea');
    if (!rgbB) return String(hexA || '#2e1a47');
    const ratio = Math.max(0, Math.min(1, Number(t) || 0));
    const hslA = _rgbNormToHsl(rgbA);
    const hslB = _rgbNormToHsl(rgbB);
    let hA = hslA.h;
    let hB = hslB.h;
    if (hslA.s < 0.01) hA = hB;
    else if (hslB.s < 0.01) hB = hA;
    let dh = hB - hA;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
    return _hslToHex({
      h: hA + dh * ratio,
      s: hslA.s + (hslB.s - hslA.s) * ratio,
      l: hslA.l + (hslB.l - hslA.l) * ratio
    });
  }

  /**
   * 依据归一化响应 f ∈ [0, 1] 与连续色停靠点列表做连续 HSL 颜色映射
   */
  function interpolateScaleColorHsl(response, nonZeroStops) {
    const stops = Array.isArray(nonZeroStops) ? nonZeroStops.filter(Boolean) : [];
    if (stops.length === 0) return '#9333ea';
    if (stops.length === 1) return stops[0];
    const r = Math.max(0, Math.min(1, Number(response) || 0));
    const maxIdx = stops.length - 1;
    const pos = r * maxIdx;
    const idx = Math.min(maxIdx - 1, Math.floor(pos));
    const localT = pos - idx;
    return interpolateHslHex(stops[idx], stops[idx + 1], localT);
  }

  /**
   * 年图「峰值」高亮圈双门槛判定 (PDF 第 14、29 页):
   * 仅当当年至少有 2 个非零非未来月份，且最大非未来月用量 >= 10M 时才显示 Peak 圈
   */
  function shouldShowYearlyPeakBadge(nonFutureMonthTokens) {
    const arr = Array.isArray(nonFutureMonthTokens) ? nonFutureMonthTokens : [];
    let nonZeroCount = 0;
    let maxVal = 0;
    for (const raw of arr) {
      const v = Number(raw) || 0;
      if (v > 0) {
        nonZeroCount += 1;
        if (v > maxVal) maxVal = v;
      }
    }
    return nonZeroCount >= 2 && maxVal >= 10e6;
  }

  /**
   * 跨账号对数量级尺位置计算 ([10M, 100B])
   * status: 'zero' | 'below_min' | 'in_range' | 'above_max'
   */
  function computeLogRulerPosition(totalTokens) {
    const v = Math.max(0, Number(totalTokens) || 0);
    const ticks = [
      { value: 10e6, label: '10M', pct: 0 },
      { value: 100e6, label: '100M', pct: 25 },
      { value: 1e9, label: '1B', pct: 50 },
      { value: 10e9, label: '10B', pct: 75 },
      { value: 100e9, label: '100B', pct: 100 }
    ];
    if (v <= 0) {
      return { status: 'zero', pct: 0, value: 0, ticks };
    }
    if (v < 10e6) {
      return { status: 'below_min', pct: 0, value: v, ticks };
    }
    if (v > 100e9) {
      return { status: 'above_max', pct: 100, value: v, ticks };
    }
    const pct = Math.max(0, Math.min(100, ((Math.log10(v) - 7) / 4) * 100));
    return { status: 'in_range', pct, value: v, ticks };
  }

  function _parseYmdUtcMs(ymd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return NaN;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function _formatUtcMsYmd(ms) {
    const d = new Date(ms);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /**
   * 计算「累计总量」A+C 视图完整汇总：
   * - 精确区间天数、活跃天数、0 用量天数、每日占比与截止累计
   * - 超过 90 天按起点每 7 天分周组，详情含展开的日列表
   * - 前 3 名峰值与相邻高峰合并
   * - 至少 50% 用量的最短连续日期区间（并列取最早，不足 7 天或总量为 0 省略）
   */
  function computeCumulativeStripSummary(dailyMap, startYmd, endYmd) {
    const map = dailyMap || {};
    const startMs = _parseYmdUtcMs(startYmd);
    const endMs = _parseYmdUtcMs(endYmd);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
      return {
        startDate: startYmd || '',
        endDate: endYmd || '',
        totalDays: 0,
        activeDays: 0,
        zeroDays: 0,
        intervalTotal: 0,
        grouping: 'daily',
        dailyEntries: [],
        segments: [],
        topPeaks: [],
        mergedPeakSpans: [],
        peakDay: null,
        peakWeek: null,
        concentration: null,
        concentrationOmittedReason: 'empty',
        ruler: computeLogRulerPosition(0)
      };
    }

    const totalDays = Math.floor((endMs - startMs) / 86400000) + 1;
    const dailyEntries = [];
    let intervalTotal = 0;
    let activeDays = 0;

    for (let i = 0; i < totalDays; i++) {
      const dateStr = _formatUtcMsYmd(startMs + i * 86400000);
      const rec = map[dateStr];
      const tokens = Math.max(0, Number(rec && rec.total) || 0);
      const input = Math.max(0, Number(rec && rec.input) || 0);
      const cache = Math.max(0, Number(rec && rec.cache) || 0);
      const output = Math.max(0, Number(rec && rec.output) || 0);
      intervalTotal += tokens;
      if (tokens > 0) activeDays += 1;
      dailyEntries.push({
        idx: i,
        key: dateStr,
        date: dateStr,
        dayNumber: i + 1,
        tokens,
        input,
        cache,
        output,
        isZero: tokens === 0,
        cumulativeTokens: intervalTotal,
        sharePct: 0
      });
    }

    let peakDay = null;
    dailyEntries.forEach((d) => {
      d.sharePct = intervalTotal > 0 ? (d.tokens / intervalTotal) * 100 : 0;
      if (d.tokens > 0 && (!peakDay || d.tokens > peakDay.tokens)) {
        peakDay = { date: d.date, tokens: d.tokens, sharePct: d.sharePct, dayNumber: d.dayNumber };
      }
    });

    const zeroDays = totalDays - activeDays;
    const grouping = totalDays > 90 ? 'weekly' : 'daily';

    const rawItems = [];
    if (grouping === 'daily') {
      dailyEntries.forEach((d, idx) => {
        rawItems.push({
          idx,
          key: d.date,
          startDate: d.date,
          endDate: d.date,
          daysCount: 1,
          dayNumber: d.dayNumber,
          tokens: d.tokens,
          cumulativeTokens: d.cumulativeTokens,
          sharePct: d.sharePct,
          isZero: d.isZero,
          weekIdx: Math.floor(idx / 7),
          days: [d]
        });
      });
    } else {
      const weekCount = Math.ceil(totalDays / 7);
      for (let w = 0; w < weekCount; w++) {
        const slice = dailyEntries.slice(w * 7, Math.min((w + 1) * 7, totalDays));
        const weekTokens = slice.reduce((sum, x) => sum + x.tokens, 0);
        const lastDay = slice[slice.length - 1];
        const sharePct = intervalTotal > 0 ? (weekTokens / intervalTotal) * 100 : 0;
        rawItems.push({
          idx: w,
          key: slice[0].date,
          startDate: slice[0].date,
          endDate: lastDay.date,
          daysCount: slice.length,
          dayNumber: w + 1,
          tokens: weekTokens,
          cumulativeTokens: lastDay.cumulativeTokens,
          sharePct,
          isZero: weekTokens === 0,
          weekIdx: w,
          days: slice
        });
      }
    }

    let peakWeek = null;
    if (grouping === 'weekly') {
      rawItems.forEach((wItem) => {
        if (wItem.tokens > 0 && (!peakWeek || wItem.tokens > peakWeek.tokens)) {
          peakWeek = {
            startDate: wItem.startDate,
            endDate: wItem.endDate,
            tokens: wItem.tokens,
            sharePct: wItem.sharePct
          };
        }
      });
    }

    // 分配比例横带起止百分比 & 等距轴位置百分比
    const itemCount = rawItems.length;
    let accPct = 0;
    const segments = rawItems.map((item, idx) => {
      const equidistantPct = itemCount <= 1 ? 50 : ((idx + 0.5) / itemCount) * 100;
      const widthPct = intervalTotal > 0 && item.tokens > 0 ? (item.tokens / intervalTotal) * 100 : 0;
      const startPct = accPct;
      accPct += widthPct;
      const endPct = accPct;
      const centerPct = widthPct > 0 ? startPct + widthPct / 2 : equidistantPct;
      return {
        ...item,
        equidistantPct,
        stripWidthPct: widthPct,
        stripStartPct: startPct,
        stripEndPct: endPct,
        stripCenterPct: centerPct,
        isPeak: false,
        peakRank: 0
      };
    });

    // 选出前 3 名峰值并标记，按时间序合并相邻高峰
    const activeSorted = segments
      .filter((s) => s.tokens > 0)
      .slice()
      .sort((a, b) => (b.tokens - a.tokens) || (a.idx - b.idx));
    const topPeaks = activeSorted.slice(0, 3);
    topPeaks.forEach((p, rankIdx) => {
      segments[p.idx].isPeak = true;
      segments[p.idx].peakRank = rankIdx + 1;
    });

    const topChronological = topPeaks.slice().sort((a, b) => a.idx - b.idx);
    const mergedPeakSpans = [];
    for (const seg of topChronological) {
      const last = mergedPeakSpans[mergedPeakSpans.length - 1];
      if (last && seg.idx === last._lastIdx + 1) {
        last.endDate = seg.endDate;
        last.tokens += seg.tokens;
        last.sharePct = intervalTotal > 0 ? (last.tokens / intervalTotal) * 100 : 0;
        last.count += 1;
        last.isMerged = true;
        last.itemKeys.push(seg.key);
        last._lastIdx = seg.idx;
      } else {
        mergedPeakSpans.push({
          startDate: seg.startDate,
          endDate: seg.endDate,
          tokens: seg.tokens,
          sharePct: seg.sharePct,
          count: 1,
          isMerged: false,
          itemKeys: [seg.key],
          _lastIdx: seg.idx
        });
      }
    }
    mergedPeakSpans.forEach((sp) => delete sp._lastIdx);

    // 计算达到 >= 50% 区间总量的最短连续日期区间（并列取最早，不足 7 天省略）
    let concentration = null;
    let concentrationOmittedReason = null;
    if (intervalTotal <= 0) {
      concentrationOmittedReason = 'empty';
    } else if (totalDays < 7) {
      concentrationOmittedReason = 'insufficient_days';
    } else {
      const target = intervalTotal * 0.5;
      const eps = Math.max(1e-6, intervalTotal * 1e-12);
      let bestL = -1;
      let bestR = -1;
      let bestLen = Infinity;
      let bestSum = 0;
      let left = 0;
      let curSum = 0;

      for (let right = 0; right < dailyEntries.length; right++) {
        curSum += dailyEntries[right].tokens;
        while (left <= right && curSum + eps >= target) {
          const len = right - left + 1;
          if (len < bestLen) {
            bestLen = len;
            bestL = left;
            bestR = right;
            bestSum = curSum;
          }
          if (curSum - dailyEntries[left].tokens + eps >= target) {
            curSum -= dailyEntries[left].tokens;
            left += 1;
          } else {
            break;
          }
        }
      }

      if (bestL >= 0) {
        concentration = {
          startDate: dailyEntries[bestL].date,
          endDate: dailyEntries[bestR].date,
          daysCount: bestLen,
          tokens: bestSum,
          sharePct: (bestSum / intervalTotal) * 100
        };
      }
    }

    return {
      startDate: _formatUtcMsYmd(startMs),
      endDate: _formatUtcMsYmd(endMs),
      totalDays,
      activeDays,
      zeroDays,
      intervalTotal,
      grouping,
      dailyEntries,
      segments,
      topPeaks: topPeaks.map((p) => ({
        key: p.key,
        startDate: p.startDate,
        endDate: p.endDate,
        tokens: p.tokens,
        sharePct: p.sharePct,
        rank: p.peakRank
      })),
      mergedPeakSpans,
      peakDay,
      peakWeek,
      concentration,
      concentrationOmittedReason,
      ruler: computeLogRulerPosition(intervalTotal)
    };
  }

  const _dailyCostCache = new Map();
  const MAX_DAILY_COST_CACHE_ENTRIES = 2000;

  function clearDailyCostCache() {
    _dailyCostCache.clear();
  }

  function getDailyCostCacheSizeForTest() {
    return _dailyCostCache.size;
  }

  function getDailyModelCost(dayRecord, dateKey, modelKey = 'gemini-3.8-flash', options = {}) {
    const cw = Math.max(0, Number(dayRecord?.cacheWrite ?? dayRecord?.cacheCreation ?? dayRecord?.cacheCreationTokens ?? 0) || 0);
    if (!dayRecord || (!dayRecord.total && !dayRecord.input && !cw && !dayRecord.output && !dayRecord.cache)) {
      return { costUSD: 0, inputCost: 0, cacheWriteCost: 0, cacheCost: 0, outputCost: 0 };
    }
    const mode = options.mode || 'ref';
    const pricingDate = options.pricingDate ? String(options.pricingDate).slice(0, 10) : '2026-11-08';
    const cacheKey = `${dateKey}:${modelKey}:${mode}:${pricingDate}:${dayRecord.input || 0}:${cw}:${dayRecord.cache || 0}:${dayRecord.output || 0}:${dayRecord.total || 0}`;
    if (_dailyCostCache.has(cacheKey)) {
      const hit = _dailyCostCache.get(cacheKey);
      _dailyCostCache.delete(cacheKey);
      _dailyCostCache.set(cacheKey, hit);
      return hit;
    }

    const calc = calculateReferenceModelCost({
      inputTokens: dayRecord.input || 0,
      cacheCreationTokens: cw,
      cacheTokens: dayRecord.cache || 0,
      outputTokens: dayRecord.output || 0,
      totalTokens: dayRecord.total || 0
    }, modelKey, {
      pricingDate,
      mode: mode === 'hybrid' ? 'unpriced_only' : undefined
    });

    const res = {
      costUSD: calc.totalCostUSD || 0,
      inputCost: calc.inputCostUSD ?? calc.breakdownCostUSD?.input ?? 0,
      cacheWriteCost: calc.cacheWriteCostUSD ?? 0,
      cacheCost: calc.cacheCostUSD ?? calc.breakdownCostUSD?.cache ?? 0,
      outputCost: calc.outputCostUSD ?? calc.breakdownCostUSD?.output ?? 0
    };
    if (_dailyCostCache.has(cacheKey)) _dailyCostCache.delete(cacheKey);
    _dailyCostCache.set(cacheKey, res);
    while (_dailyCostCache.size > MAX_DAILY_COST_CACHE_ENTRIES) {
      const oldestKey = _dailyCostCache.keys().next().value;
      if (oldestKey === undefined) break;
      _dailyCostCache.delete(oldestKey);
    }
    return res;
  }

  /**
   * 计算指定日期集合的聚合费用与指标（统一单一权威口径：
   * 优先直接累加逐请求精确模型+长上下文分档 costUSD，仅对缺失逐请求精确值的历史残余日回退参考模型估算）
   * @param {Object} dailyMap - 每日记录映射
   * @param {string[]} dateKeys - 参与统计的日期键列表 (YYYY-MM-DD)
   * @param {string} [modelKey='gemini-3.8-flash'] - 参考模型标识（仅残余日回退使用）
   * @param {Object} [options={}] - 配置参数 (mode, pricingDate, todayStr, dailyInsights, forceReferenceModel)
   */
  function calculateIntervalCost(dailyMap = {}, dateKeys = [], modelKey = 'gemini-3.8-flash', options = {}, dailyInsightsArg = null) {
    const opts = (options && typeof options === 'object') ? options : {};
    const rawNowOpt = opts.nowMs;
    const nowNum = (rawNowOpt !== null && rawNowOpt !== undefined && typeof rawNowOpt !== 'boolean' && !(typeof rawNowOpt === 'string' && !rawNowOpt.trim()))
      ? Number(rawNowOpt)
      : NaN;
    const refNow = (Number.isFinite(nowNum) && nowNum > 0)
      ? new Date(nowNum < 1e11 ? Math.round(nowNum * 1000) : Math.round(nowNum))
      : new Date();
    const todayStr = opts.todayStr || formatLocalDateStr(refNow, opts.tzOffsetMinutes);
    const dailyInsights = (opts.dailyInsights && typeof opts.dailyInsights === 'object')
      ? opts.dailyInsights
      : ((dailyInsightsArg && typeof dailyInsightsArg === 'object') ? dailyInsightsArg : null);
    const forceReferenceModel = opts.forceReferenceModel === true;
    let totalTokens = 0;
    let inputTokens = 0;
    let cacheWriteTokens = 0;
    let cacheTokens = 0;
    let outputTokens = 0;
    let totalCostUSD = 0;
    let pastDays = 0;
    let activeDays = 0;
    let exactCostDays = 0;
    let fallbackCostDays = 0;

    for (const key of dateKeys) {
      const isFuture = key > todayStr;
      if (!isFuture) {
        pastDays++;
      }
      const rec = dailyMap[key];
      const insightRec = dailyInsights ? dailyInsights[key] : null;
      const dayTotal = Number(rec?.total ?? insightRec?.tokens ?? 0);
      if ((rec && rec.total > 0) || dayTotal > 0) {
        activeDays++;
        const dayCw = Math.max(0, Number(rec?.cacheWrite ?? rec?.cacheCreation ?? insightRec?.cacheWrite ?? insightRec?.cacheCreation ?? 0) || 0);
        totalTokens += dayTotal;
        inputTokens += Number(rec?.input ?? insightRec?.input ?? 0);
        cacheWriteTokens += dayCw;
        cacheTokens += Number(rec?.cache ?? insightRec?.cache ?? 0);
        outputTokens += Number(rec?.output ?? insightRec?.output ?? 0);

        const parsePositiveCost = (v) => {
          if (v === null || v === undefined || typeof v === 'boolean') return null;
          if (typeof v === 'string' && !v.trim()) return null;
          const n = Number(v);
          return Number.isFinite(n) && n > 0 ? n : null;
        };
        const insightCostRaw = insightRec ? parsePositiveCost(insightRec.costUSD) : null;
        const recCostRaw = rec ? parsePositiveCost(rec.costUSD) : null;
        const exactDayCost = !forceReferenceModel ? (insightCostRaw ?? recCostRaw) : null;

        if (exactDayCost !== null) {
          totalCostUSD += exactDayCost;
          exactCostDays++;
        } else {
          const fallbackRec = rec
            ? (dayCw > 0 && !(Number(rec.cacheWrite) > 0) ? { ...rec, cacheWrite: dayCw } : rec)
            : {
              input: Number(insightRec?.input || 0),
              ...(dayCw > 0 ? { cacheWrite: dayCw } : {}),
              cache: Number(insightRec?.cache || 0),
              output: Number(insightRec?.output || 0),
              total: dayTotal
            };
          const cost = getDailyModelCost(fallbackRec, key, modelKey, opts);
          totalCostUSD += cost.costUSD;
          fallbackCostDays++;
        }
      }
    }

    const safePastDays = Math.max(1, pastDays);
    const dailyAverageUSD = Number((totalCostUSD / safePastDays).toFixed(4));
    const activeDailyAverageUSD = activeDays > 0 ? Number((totalCostUSD / activeDays).toFixed(4)) : 0;
    const costSource = exactCostDays > 0
      ? (fallbackCostDays > 0 ? 'hybrid_exact' : 'per_request_exact')
      : 'reference_fallback';

    return {
      totalTokens,
      inputTokens,
      cacheWriteTokens,
      cacheTokens,
      outputTokens,
      totalCostUSD: Number(totalCostUSD.toFixed(4)),
      pastDays,
      activeDays,
      dailyAverageUSD,
      activeDailyAverageUSD,
      exactCostDays,
      fallbackCostDays,
      costSource
    };
  }

  /**
   * 全插件统一区间估价入口：确保详细上下文、跨会话洞察与个人主页对同一账本区间输出同一美元金额。
   */
  function calculateUnifiedIntervalCost(dailyMap = {}, dateKeys = [], options = {}) {
    const keys = Array.isArray(dateKeys) && dateKeys.length
      ? dateKeys
      : Object.keys(dailyMap || {}).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
    const modelKey = options.modelKey || 'gemini-3.8-flash';
    return calculateIntervalCost(dailyMap, keys, modelKey, options);
  }

  /**
   * 解析标准 SemVer (vMAJOR.MINOR.PATCH[-prerelease]) 版本号
   * 支持合法 0.x 历史版本与 1.x 及以上正式版/预发布版；拒绝非标准前缀或缺失段。
   */
  function parseSemver(tag) {
    if (!tag || typeof tag !== 'string') return null;
    const m = tag.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/);
    if (!m) return null;
    const parsed = {
      major: parseInt(m[1], 10),
      minor: parseInt(m[2], 10),
      patch: parseInt(m[3], 10)
    };
    if (m[4]) parsed.prerelease = m[4];
    return parsed;
  }

  /**
   * 发布端版本递增约定（99 进位）：
   * 1.0.0 -> 1.0.1 -> ... -> 1.0.9 -> 1.0.10 -> ... -> 1.0.99 -> 1.1.0
   * 仅作用于发布端生成下一个版本号，不限制客户端解析历史或标准 SemVer 版本。
   */
  function getNextReleaseVersion(currentVersion) {
    const parsed = parseSemver(currentVersion);
    if (!parsed) return null;
    if (parsed.patch >= 99) {
      return `${parsed.major}.${parsed.minor + 1}.0`;
    }
    return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
  }

  /**
   * 对比 SemVer 预发布标识符序列
   */
  function comparePrereleaseIdentifiers(preA, preB) {
    if (!preA && !preB) return 0;
    if (!preA && preB) return 1;
    if (preA && !preB) return -1;
    const partsA = String(preA).split('.');
    const partsB = String(preB).split('.');
    const len = Math.max(partsA.length, partsB.length);
    for (let i = 0; i < len; i += 1) {
      if (i >= partsA.length) return -1;
      if (i >= partsB.length) return 1;
      const a = partsA[i];
      const b = partsB[i];
      if (a === b) continue;
      const aNum = /^\d+$/.test(a);
      const bNum = /^\d+$/.test(b);
      if (aNum && bNum) {
        const diff = parseInt(a, 10) - parseInt(b, 10);
        if (diff !== 0) return diff > 0 ? 1 : -1;
      } else if (aNum !== bNum) {
        return aNum ? -1 : 1;
      } else {
        return a > b ? 1 : -1;
      }
    }
    return 0;
  }

  /**
   * 语义化版本对比（支持完整 major.minor.patch 与预发布后缀：0.9.9 < 1.0.0-beta.1 < 1.0.0 < 1.0.9 < 1.0.10 < 1.0.99 < 1.1.0）
   * @returns {number} 1 (vA > vB), -1 (vA < vB), 0 (相等或无法对比)
   */
  function compareVersions(vA, vB) {
    const a = parseSemver(vA);
    const b = parseSemver(vB);
    if (!a && !b) return 0;
    if (!a) return -1;
    if (!b) return 1;
    if (a.major !== b.major) return a.major > b.major ? 1 : -1;
    if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
    if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
    return comparePrereleaseIdentifiers(a.prerelease, b.prerelease);
  }

  /**
   * 过滤并筛选可用更新 Release
   * - 正式版用户默认（allowBetaUpdates !== true）不推送预发布版本
   * - 预发布用户（如 1.0.0-beta.1）可识别并升级到后续 beta 或正式版（如 1.0.0）
   */
  function filterReleases(releasesList, currentVersion = '0.8.8', options = {}) {
    if (!Array.isArray(releasesList)) return [];
    const allowBetaUpdates = options?.allowBetaUpdates === true;
    const includeCurrentVersion = options?.includeCurrentVersion === true;
    const currentParsed = parseSemver(currentVersion);
    const isCurrentBeta = Boolean(currentParsed && currentParsed.prerelease);
    const acceptPrerelease = allowBetaUpdates || isCurrentBeta;
    const valid = [];
    for (const rel of releasesList) {
      if (!rel || rel.draft) continue;
      const parsed = parseSemver(rel.tag_name);
      if (!parsed) continue;
      const isRelPrerelease = Boolean(rel.prerelease || parsed.prerelease);
      if (isRelPrerelease && !acceptPrerelease) continue;
      const verStr = parsed.prerelease
        ? `${parsed.major}.${parsed.minor}.${parsed.patch}-${parsed.prerelease}`
        : `${parsed.major}.${parsed.minor}.${parsed.patch}`;
      const cmp = compareVersions(verStr, currentVersion);
      if (includeCurrentVersion ? cmp >= 0 : cmp > 0) {
        valid.push({
          tagName: rel.tag_name,
          version: verStr,
          prerelease: isRelPrerelease,
          htmlUrl: rel.html_url,
          body: rel.body || '',
          publishedAt: rel.published_at || '',
          assets: Array.isArray(rel.assets) ? rel.assets : []
        });
      }
    }
    valid.sort((a, b) => compareVersions(b.version, a.version));
    return valid;
  }

  /**
   * 在 Release 资产中按当前平台与架构寻找对应 ZIP 及校验文件
   */
  function findReleaseAsset(assets, platform, arch) {
    if (!Array.isArray(assets)) return { packageAsset: null, checksumAsset: null, targetOs: 'windows', targetArch: 'amd64' };
    const p = String(platform || '').toLowerCase();
    const a = String(arch || '').toLowerCase();
    const targetOs = (p === 'win32' || p === 'windows') ? 'windows' : ((p === 'darwin' || p === 'macos') ? 'darwin' : 'linux');
    const targetArch = (a === 'x64' || a === 'amd64') ? 'amd64' : 'arm64';

    let checksumAsset = null;
    let packageAsset = null;

    for (const item of assets) {
      const name = item.name || '';
      if (name === 'checksums.txt') {
        checksumAsset = item;
      } else if (name.endsWith('.zip') && name.includes(`_${targetOs}_${targetArch}`)) {
        packageAsset = item;
      }
    }

    return { packageAsset, checksumAsset, targetOs, targetArch };
  }

  function normalizeModelLookupName(raw) {
    return String(raw || '')
      .toLowerCase()
      .replace(/[\(（]\s*(?:extra\s*high|xhigh|low|medium|high|extra|minimal|max|thinking)\s*[\)）]/gi, ' ')
      .replace(/\b(low|medium|high|xhigh|extra\s*high)\b/gi, ' ')
      .replace(/[^a-z0-9.\u4e00-\u9fa5]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractModelsFromGroupDescription(desc) {
    if (!desc || typeof desc !== 'string') return [];
    const m = desc.match(/models\s+within\s+this\s+group\s*:\s*([^\n\r]+)/i);
    if (!m) return [];
    return m[1]
      .split(/[,，、;；]+/)
      .map(s => s.trim())
      .filter(Boolean);
  }

  function inferGroupBucketLabel(windowStr, bucketId = '') {
    const w = String(windowStr || bucketId || '').toLowerCase();
    if (w.includes('5h') || w.includes('hour')) return { key: '5h', short: '5h', label: '5小时限额' };
    if (w.includes('weekly') || w.includes('7d') || w.includes('week')) return { key: 'weekly', short: '7d', label: '每周限额' };
    if (w.includes('daily') || w.includes('24h') || w.includes('day')) return { key: 'daily', short: '24h', label: '每日限额' };
    return { key: w || 'quota', short: '', label: '周期限额' };
  }

  const QUOTA_WINDOW_TIE_ORDER = {
    '5h': 0,
    '24h': 1,
    daily: 1,
    '7d': 2,
    weekly: 2
  };

  function resolveQuotaBucketWindowRank(bucket) {
    if (!bucket || typeof bucket !== 'object') return 99;
    const short = String(bucket.windowShort || '').trim().toLowerCase();
    const key = String(bucket.windowKey || '').trim().toLowerCase();
    const id = String(bucket.bucketId || '').trim().toLowerCase();
    for (const candidate of [short, key]) {
      if (candidate in QUOTA_WINDOW_TIE_ORDER) return QUOTA_WINDOW_TIE_ORDER[candidate];
    }
    if (id.includes('5h') || id.includes('5_hour')) return 0;
    if (id.includes('24h') || id.includes('day') || id.includes('daily')) return 1;
    if (id.includes('7d') || id.includes('week') || id.includes('weekly')) return 2;
    return 10;
  }

  function resolveQuotaWindowBucketPair(buckets = []) {
    const list = Array.isArray(buckets) ? buckets.filter(Boolean) : [];
    const findWindow = (targetKey, targetShort) => {
      const candidates = list.filter(b => {
        const wk = String(b.windowKey || '').trim().toLowerCase();
        const ws = String(b.windowShort || '').trim().toLowerCase();
        return wk === targetKey || ws === targetShort;
      });
      if (!candidates.length) return null;
      const priced = candidates.filter(b => b.remainingFraction !== null && b.remainingFraction !== undefined && Number.isFinite(Number(b.remainingFraction)));
      if (priced.length) {
        return priced.slice().sort((a, b) => Number(a.remainingFraction) - Number(b.remainingFraction))[0];
      }
      return candidates[0];
    };
    return {
      bucket5h: findWindow('5h', '5h'),
      bucket7d: findWindow('weekly', '7d')
    };
  }

  /**
   * 统一选择主限额窗口（被 buildModelQuotaSnapshot 与顶栏徽章渲染共用）：
   * 1) 支持 preferredMode: 'auto' (最紧缩优先) | '5h' | 'weekly' | 'both'；
   * 2) 相同剩余量按 5h -> 24h/daily -> 7d/weekly -> 其他 确定性排序；
   * 3) 返回 { primaryBucket, selectionReason } 供悬浮详情解释选择依据。
   */
  function selectPrimaryQuotaBucket(buckets = [], preferredMode = 'auto') {
    const list = Array.isArray(buckets) ? buckets.filter(Boolean) : [];
    if (!list.length) return { primaryBucket: null, selectionReason: 'none' };
    const mode = String(preferredMode || 'auto').trim().toLowerCase();
    if (mode === '5h' || mode === 'weekly') {
      const pair = resolveQuotaWindowBucketPair(list);
      const picked = mode === '5h' ? pair.bucket5h : pair.bucket7d;
      if (picked && picked.remainingFraction !== null && picked.remainingFraction !== undefined && Number.isFinite(Number(picked.remainingFraction))) {
        return {
          primaryBucket: picked,
          selectionReason: list.length === 1 ? 'single_window' : (mode === '5h' ? 'user_5h' : 'user_weekly')
        };
      }
    }
    const priced = list.filter(b => b.remainingFraction !== null && b.remainingFraction !== undefined && Number.isFinite(Number(b.remainingFraction)));
    if (!priced.length) {
      return { primaryBucket: list[0], selectionReason: list.length === 1 ? 'single_window' : 'unpriced_fallback' };
    }
    const sorted = priced.slice().sort((a, b) => {
      const diff = Number(a.remainingFraction) - Number(b.remainingFraction);
      if (Math.abs(diff) > 1e-6) return diff;
      const rankDiff = resolveQuotaBucketWindowRank(a) - resolveQuotaBucketWindowRank(b);
      if (rankDiff !== 0) return rankDiff;
      return String(a.bucketId || '').localeCompare(String(b.bucketId || ''));
    });
    const best = sorted[0];
    if (priced.length === 1) return { primaryBucket: best, selectionReason: 'single_window' };
    const second = sorted[1];
    const isTie = Math.abs(Number(best.remainingFraction) - Number(second.remainingFraction)) <= 1e-6;
    return {
      primaryBucket: best,
      selectionReason: isTie ? 'tie_window' : 'tighter_window'
    };
  }

  /**
   * 聚合账号下各共享额度池、产品档位与当前会话模型额度状态（纯函数）
   * 严格区分：available / low / exhausted / no_permission / stale / error / unknown
   * 不把网络错误判为耗尽，不把 Notice 标记判为权限不足，不伪造重置倒计时或强行推算剩余 Token。
   */
  /**
   * 构造规范化的企业共享池单桶描述对象，确保所有视图入口字段口径一致。
   */
  function createEnterpriseSharedBucket(quotaModel = 'enterprise_shared') {
    const isPayg = quotaModel === 'payg_usage';
    const qModel = isPayg ? 'payg_usage' : 'enterprise_shared';
    return {
      bucketId: isPayg ? 'enterprise-payg' : 'enterprise-shared',
      windowKey: isPayg ? 'payg' : 'shared',
      windowShort: isPayg ? 'PAYG' : 'TEAM',
      windowLabel: isPayg ? '按量计费（API 费率）' : '企业席位共享配额池',
      isIncompleteSource: false,
      isEnterpriseShared: true,
      quotaModel: qModel,
      remainingFraction: null,
      percentText: isPayg ? 'PAYG' : '共享池',
      isExhausted: false,
      fractionSource: isPayg ? 'enterprise_payg' : 'enterprise_shared',
      hasResetTime: false,
      resetTime: null,
      resetTimeIso: null,
      resetAtMs: null,
      resetTimeText: null,
      countdownText: null,
      isResetPassed: false
    };
  }

  /**
   * 归一化企业/团队账号的共享配额池：
   * - 剔除企业服务端常下发的合成 1%（含浮点舍入至 1% / <1%，即 0 < frac < 0.015）或无未来重置时间的伪周哨兵桶；
   * - 保留真实耗尽 (0%)、独立 5H 窗口、组织积分池以及带真实个人用量计量的桶；
   * - 无有效个人桶时统一折叠为干净的企业共享池 / PAYG 池对象，彻底杜绝假 1% / 空条红警。
   */
  function normalizeEnterprisePool(pool, enterprise, nowMs) {
    if (!pool || typeof pool !== 'object') return pool;
    const isEnterpriseCtx = Boolean(enterprise || pool.isEnterpriseShared);
    if (!isEnterpriseCtx || pool.noPermission || pool.isEnterpriseCredits) return pool;
    const safeNowMs = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const rawBuckets = Array.isArray(pool.buckets) ? pool.buckets.filter(Boolean) : [];
    const poolQModel = pool.quotaModel || rawBuckets.find(b => b?.quotaModel)?.quotaModel || 'enterprise_shared';
    const isAlreadyCleanShared = Boolean(
      pool.isEnterpriseShared
      && pool.remainingFraction == null
      && rawBuckets.length > 0
      && rawBuckets.every(b =>
        b.isEnterpriseShared
        && b.remainingFraction == null
        && String(b.windowKey || '').toLowerCase() !== 'weekly'
        && String(b.windowShort || '').toLowerCase() !== '7d'
      )
    );
    if (isAlreadyCleanShared) return pool;

    if (!rawBuckets.length) {
      // 无任何桶但残留旧 1% 哨兵值或无 resetTime 时，也归一化为干净共享池
      const poolFrac = pool.remainingFraction === null || pool.remainingFraction === undefined || pool.remainingFraction === '' || typeof pool.remainingFraction === 'boolean'
        ? null
        : Number(pool.remainingFraction);
      const poolReset = Number(pool.resetAtMs) || Date.parse(pool.resetTimeIso || pool.resetTime || '');
      const hasValidPoolPersonal = Number.isFinite(poolReset) && poolReset > safeNowMs && poolFrac !== null && Number.isFinite(poolFrac) && (poolFrac === 0 || poolFrac >= 0.015);
      if (hasValidPoolPersonal) return pool;
      if (!pool.isEnterpriseShared && poolFrac === null) return pool;
      const bucket = createEnterpriseSharedBucket(poolQModel);
      const isPayg = bucket.quotaModel === 'payg_usage';
      return {
        ...pool,
        buckets: [bucket],
        primaryBucket: bucket,
        status: 'available',
        statusLabel: isPayg ? '按量计费' : '企业共享池',
        percentText: isPayg ? 'PAYG' : '共享池',
        isEnterpriseShared: true,
        quotaModel: bucket.quotaModel,
        remainingFraction: null,
        isExhausted: false,
        resetTime: null,
        resetTimeIso: null,
        resetAtMs: null,
        resetTimeText: null,
        hasResetTime: false,
        countdownText: null,
        isResetPassed: false
      };
    }

    const personal = rawBuckets.filter(b => {
      if (b.isEnterpriseCredits) return true;
      const rawFrac = b.remainingFraction;
      if (rawFrac === null || rawFrac === undefined || rawFrac === '' || typeof rawFrac === 'boolean') return false;
      const frac = Number(rawFrac);
      if (!Number.isFinite(frac)) return false;
      const reset = Number(b.resetAtMs) || Date.parse(b.resetTimeIso || b.resetTime || '');
      if (!(Number.isFinite(reset) && reset > safeNowMs)) return false;
      const wk = String(b.windowKey || '').toLowerCase();
      const ws = String(b.windowShort || '').toLowerCase();
      const is5h = wk === '5h' || ws === '5h';
      const hasPersonalUsage = Boolean(
        b.hasPersonalUsage
        || Number(b.usedAmount) > 0
        || Number(b.consumedTokens) > 0
        || (Number(b.limit) > 0 && b.remaining != null)
      );
      // 过滤企业服务端下发的 1% / <1%（含 0.010x~0.0149 浮点舍入为 1%）合成周哨兵桶
      const isSyntheticLowSentinel = !is5h && !hasPersonalUsage && frac > 0 && frac < 0.015;
      if (isSyntheticLowSentinel) return false;
      return is5h || frac === 0 || frac >= 0.015 || hasPersonalUsage;
    });

    if (personal.length === rawBuckets.length) return pool;
    if (personal.length) {
      const sel = selectPrimaryQuotaBucket(personal);
      const pb = sel.primaryBucket || personal[0];
      return {
        ...pool,
        buckets: personal,
        primaryBucket: pb,
        remainingFraction: pb.remainingFraction,
        percentText: pb.percentText ?? formatQuotaPercentText(pb.remainingFraction),
        isExhausted: Boolean(pb.isExhausted || pb.remainingFraction === 0),
        isEnterpriseShared: false,
        hasResetTime: Boolean(pb.hasResetTime),
        resetTime: pb.resetTimeIso || pb.resetTime || null,
        resetTimeIso: pb.resetTimeIso || null,
        resetAtMs: pb.resetAtMs ?? null,
        resetTimeText: pb.resetTimeText ?? null,
        countdownText: pb.countdownText ?? null,
        isResetPassed: Boolean(pb.isResetPassed)
      };
    }
    const bucket = createEnterpriseSharedBucket(poolQModel);
    const isPayg = bucket.quotaModel === 'payg_usage';
    return {
      ...pool,
      buckets: [bucket],
      primaryBucket: bucket,
      status: 'available',
      statusLabel: isPayg ? '按量计费' : '企业共享池',
      percentText: isPayg ? 'PAYG' : '共享池',
      isEnterpriseShared: true,
      quotaModel: bucket.quotaModel,
      remainingFraction: null,
      isExhausted: false,
      resetTime: null,
      resetTimeIso: null,
      resetAtMs: null,
      resetTimeText: null,
      hasResetTime: false,
      countdownText: null,
      isResetPassed: false
    };
  }

  /**
   * 综合套餐信息与快照自身信号（含同快照内已标记 isEnterpriseShared 的池），统一归一化整个配额快照。
   */
  function normalizeEnterpriseQuotaSnapshot(snapshot, planStatus = null, nowMs = Date.now()) {
    if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.pools) || !snapshot.pools.length) {
      return snapshot;
    }
    const safeNowMs = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const ps = (planStatus && typeof planStatus === 'object') ? planStatus : {};
    const mergedPlan = {
      ...ps,
      planTierName: ps.planTierName || snapshot.planTierName || snapshot.planStatus?.tierName || null,
      planTierKey: ps.planTierKey || snapshot.planTierKey || snapshot.planStatus?.tierKey || null,
      planTierId: ps.planTierId || snapshot.planTierId || snapshot.planStatus?.tierId || null,
      planTeamsTier: ps.planTeamsTier || snapshot.planTeamsTier || snapshot.planStatus?.teamsTier || null
    };
    const entMeta = classifyEnterpriseOrTeamPlan(mergedPlan);
    const hasSharedPoolSignal = snapshot.pools.some(p => Boolean(p && p.isEnterpriseShared && !p.noPermission));
    const isEnterprise = Boolean(entMeta.isEnterpriseOrTeam || hasSharedPoolSignal);
    if (!isEnterprise) return snapshot;

    let changed = false;
    const nextPools = snapshot.pools.map(p => {
      if (!p || typeof p !== 'object') return p;
      const norm = normalizeEnterprisePool(p, true, safeNowMs);
      if (norm !== p) changed = true;
      if (norm && norm.isEnterpriseShared) {
        const shouldBePayg = Boolean(
          entMeta.isPayg
          || norm.quotaModel === 'payg_usage'
          || (norm.poolKey === 'shared_3p_pool' && (entMeta.kind === 'team_standard' || entMeta.kind === 'team_premium'))
        );
        if (shouldBePayg && norm.quotaModel !== 'payg_usage') {
          changed = true;
          const paygBucket = createEnterpriseSharedBucket('payg_usage');
          return {
            ...norm,
            quotaModel: 'payg_usage',
            statusLabel: '按量计费',
            percentText: 'PAYG',
            buckets: [paygBucket],
            primaryBucket: paygBucket
          };
        }
      }
      return norm;
    });
    if (!changed) return snapshot;

    const activePools = nextPools.filter(p => p && !p.noPermission);
    const allEntShared = activePools.length > 0 && activePools.every(p => p.isEnterpriseShared || p.isEnterpriseCredits);
    const curPoolKey = snapshot.currentModel?.poolKey || snapshot.activePool?.poolKey || null;
    const matchedCurPool = (curPoolKey ? nextPools.find(p => p && p.poolKey === curPoolKey) : null) || nextPools[0] || null;
    let nextBadge = snapshot.badge;
    let nextActiveStatus = snapshot.activeStatus;
    let nextActiveStatusLabel = snapshot.activeStatusLabel;
    if (matchedCurPool && matchedCurPool.isEnterpriseShared && !matchedCurPool.noPermission && matchedCurPool.remainingFraction == null) {
      const isPayg = matchedCurPool.quotaModel === 'payg_usage';
      const isStale = snapshot.syncState === 'stale';
      nextActiveStatus = isStale ? 'stale' : 'available';
      nextActiveStatusLabel = isStale ? '数据过期' : (isPayg ? '按量计费' : '企业共享池');
      nextBadge = {
        ...(snapshot.badge || {}),
        text: isStale ? '过期' : (isPayg ? 'PAYG' : '共享池'),
        tag: isStale ? '过期' : (matchedCurPool.primaryBucket?.windowShort || ''),
        fraction: null,
        status: nextActiveStatus,
        statusLabel: nextActiveStatusLabel
      };
    }
    return {
      ...snapshot,
      syncState: (snapshot.syncState === 'incomplete' && allEntShared) ? 'fresh' : snapshot.syncState,
      activeStatus: nextActiveStatus,
      activeStatusLabel: nextActiveStatusLabel,
      badge: nextBadge,
      activePool: matchedCurPool || snapshot.activePool || null,
      pools: nextPools
    };
  }

  // The display accepts loose or partial quota records. Accounting and
  // automatic actions must reject contradictory aliases and timestamps.
  function consistentQuotaBucket(group, bucket, fraction) {
    if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) return false;
    if ([bucket.remainingFraction, bucket.remaining_fraction, bucket.fraction]
      .some(value => value != null && value !== fraction)) return false;
    if (fraction > 0 && (group.isExhausted || group.is_exhausted || bucket.isExhausted || bucket.is_exhausted)) return false;
    const reset = bucket.resetTime ?? bucket.reset_time;
    if (bucket.reset_time != null && bucket.reset_time !== reset) return false;
    const present = reset != null && reset !== '';
    if ([bucket.hasResetTime, bucket.has_reset_time].some(flag => flag != null && flag !== present)) return false;
    const stamps = [bucket.resetAtMs, bucket.reset_at_ms].filter(value => value != null);
    if (!present) return !stamps.length;
    // Date.parse accepts short numbers ("0") and rolls invalid dates into
    // the next month. Neither is a valid protobuf Timestamp.
    if (typeof reset !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(reset)) return false;
    const day = reset.slice(0, 10);
    const ts = Date.parse(reset);
    return Number.isFinite(ts) && ts > 0 && new Date(day).toISOString().startsWith(day)
      && stamps.every(value => value === ts);
  }

  function buildModelQuotaSnapshot(input = {}) {
    const nowMs = Number.isFinite(Number(input.nowMs)) ? Number(input.nowMs) : Date.now();
    const userStatusRoot = input.userStatusRes?.userStatus || input.userStatusRes?.user_status || input.userStatusRes || null;
    const cascadeCfgData = userStatusRoot?.cascadeModelConfigData || userStatusRoot?.cascade_model_config_data || null;
    const rawClientConfigs = cascadeCfgData?.clientModelConfigs || cascadeCfgData?.client_model_configs;
    const rawConfigs = (Array.isArray(input.cascadeModelConfigs) && input.cascadeModelConfigs.length > 0)
      ? input.cascadeModelConfigs
      : (Array.isArray(rawClientConfigs) ? rawClientConfigs : []);
    const planStatus = input.planStatus || (userStatusRoot ? parseUserPlanStatus(input.userStatusRes) : null);

    const quotaSummaryRoot = input.quotaSummaryRes?.response || input.quotaSummaryRes || null;
    const rawGroups = Array.isArray(quotaSummaryRoot?.groups) ? quotaSummaryRoot.groups : [];

    const fetchMeta = input.fetchMeta && typeof input.fetchMeta === 'object' ? input.fetchMeta : {};
    const toPositiveFiniteOrNull = (val) => {
      if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
      const n = Number(val);
      return (Number.isFinite(n) && n > 0) ? n : null;
    };
    const fetchedAtMs = toPositiveFiniteOrNull(fetchMeta.fetchedAtMs);
    const nextRefreshAtMs = toPositiveFiniteOrNull(fetchMeta.nextRefreshAtMs);
    const staleThresholdMs = toPositiveFiniteOrNull(fetchMeta.staleThresholdMs) ?? 180000;
    const lastError = fetchMeta.error ? String(fetchMeta.error) : null;
    const errorKind = fetchMeta.errorKind || (lastError ? 'network' : null);

    // 1. 解析 RetrieveUserQuotaSummary 中的权威共享池组
    const disabledMirrors = new WeakSet();
    const parsedGroups = rawGroups.map((g, idx) => {
      const desc = typeof g.description === 'string' ? g.description.trim() : '';
      const rawGroupModelIds = Array.isArray(g.modelIds) ? g.modelIds : (Array.isArray(g.model_ids) ? g.model_ids : []);
      const explicitModelNames = rawGroupModelIds.length
        ? rawGroupModelIds.map(String)
        : extractModelsFromGroupDescription(desc);
      const bucketList = Array.isArray(g.buckets) ? g.buckets : [];
      const buckets = bucketList.map((b, bIdx) => {
        const parsedFrac = parseQuotaFraction(b, { unavailable: Boolean(b && b.disabled), schemaKind: 'quota_summary_bucket' });
        const resetMeta = formatQuotaResetMeta(b.resetTime || b.reset_time || null, nowMs);
        const bid = b.bucketId || b.bucket_id || b.id || `bucket-${bIdx}`;
        const wMeta = inferGroupBucketLabel(b.window || '', bid);
        // Display helpers tolerate loose labels and clamped fractions.
        // Accounting and opt-in triggers require an explicit, valid window.
        const rawFraction = b.remainingFraction ?? b.remaining_fraction ?? b.fraction;
        const window = String(b.window || bid).trim().toLowerCase().replace(/[_ -]+/g, '-');
        const knownWindow = wMeta.key === 'weekly'
          ? /(?:^|-)(?:weekly|week|7-?d(?:ays?)?)$/.test(window)
          : wMeta.key === '5h' && /(?:^|-)(?:5-?h(?:ours?)?|five-hours?)$/.test(window);
        const disabled = g.disabled || g.noPermission || g.no_permission || b.disabled || b.noPermission || b.no_permission;
        const trusted = !disabled && knownWindow && consistentQuotaBucket(g, b, rawFraction);
        const bucket = {
          bucketId: bid,
          windowKey: wMeta.key,
          windowShort: wMeta.short,
          windowLabel: wMeta.label,
          ...(b.usedAmount > 0 || b.consumedTokens > 0 || (b.limit > 0 && b.remaining != null) ? { hasPersonalUsage: true } : {}),
          remainingFraction: parsedFrac.fraction,
          percentText: formatQuotaPercentText(parsedFrac.fraction),
          isExhausted: parsedFrac.isExhausted,
          fractionSource: parsedFrac.source,
          ...(trusted ? {} : { unavailableForAccounting: true }),
          hasResetTime: resetMeta.hasResetTime,
          resetTime: resetMeta.resetTimeIso,
          resetTimeIso: resetMeta.resetTimeIso,
          resetAtMs: resetMeta.resetAtMs,
          resetTimeText: resetMeta.resetTimeText,
          countdownText: resetMeta.countdownText,
          isResetPassed: resetMeta.isResetPassed
        };
        if (disabled === true) disabledMirrors.add(bucket);
        return bucket;
      });

      const groupIdVal = g.groupId || g.group_id || `group-${idx}`;
      const title = String(g.displayName || g.display_name || g.name || groupIdVal || `配额组 ${idx + 1}`).trim();
      let sharedKey = null;
      const titleLower = title.toLowerCase();
      const bucketHints = buckets.map(b => `${b.bucketId || ''} ${b.windowLabel || ''}`).join(' ').toLowerCase();
      const joinedHints = [groupIdVal, title, desc, bucketHints, ...explicitModelNames].filter(Boolean).join(' ').toLowerCase();
      const isDedicatedArgonTitle = (titleLower.includes('argon') || bucketHints.includes('argon'))
        && !titleLower.includes('hydrogen')
        && !titleLower.includes('neon')
        && !titleLower.includes('flash')
        && !explicitModelNames.some(n => /hydrogen|neon|flash/i.test(n));
      const isDedicatedCarbonTitle = (titleLower.includes('carbon') || bucketHints.includes('carbon'))
        && !titleLower.includes('hydrogen')
        && !titleLower.includes('neon')
        && !titleLower.includes('flash')
        && !explicitModelNames.some(n => /hydrogen|neon|flash/i.test(n));
      if (isDedicatedArgonTitle) {
        sharedKey = 'shared_gemini_argon';
      } else if (isDedicatedCarbonTitle) {
        sharedKey = 'shared_gemini_carbon';
      } else if (joinedHints.includes('3p') || joinedHints.includes('claude') || joinedHints.includes('gpt-oss') || joinedHints.includes('gpt')) {
        sharedKey = 'shared_3p_pool';
      } else if (joinedHints.includes('hydrogen') || joinedHints.includes('neon') || joinedHints.includes('flash') || titleLower.includes('gemini') || bucketHints.includes('gemini')) {
        sharedKey = 'shared_gemini_main';
      } else if (joinedHints.includes('argon')) {
        sharedKey = 'shared_gemini_argon';
      } else if (joinedHints.includes('carbon')) {
        sharedKey = 'shared_gemini_carbon';
      } else {
        sharedKey = `group_${groupIdVal || normalizeModelLookupName(title) || idx}`;
      }

      return {
        groupId: groupIdVal,
        sharedKey,
        // Explicit pool restrictions can also arrive on an empty mirror.
        unavailableForAccounting: !!(g.disabled || g.noPermission || g.no_permission || g.isExhausted || g.is_exhausted),
        title,
        description: desc,
        explicitModelNames,
        normalizedExplicitNames: explicitModelNames.map(normalizeModelLookupName).filter(Boolean),
        buckets
      };
    });

    // An ambiguous duplicate must not be silently overwritten by a later
    // entry, including when the same pool appears in multiple groups.
    const uniqueWindows = new Map();
    for (const group of parsedGroups) {
      for (const bucket of group.buckets) {
        // A read-only ledger can ignore an explicitly disabled mirror.
        // Other consumers must still reject every ambiguous window.
        if (input.ignoreDisabledQuotaMirrors === true && disabledMirrors.has(bucket)) continue;
        const key = group.sharedKey + '/' + bucket.windowKey;
        const prior = uniqueWindows.get(key);
        if (prior) {
          prior.unavailableForAccounting = true;
          bucket.unavailableForAccounting = true;
        } else uniqueWindows.set(key, bucket);
      }
    }

    // 2. 将 clientModelConfigs 按产品折叠多挡位（如 Low/Medium/High/XHigh）
    const productMap = new Map();
    const fallbackGroupNames = {
      shared_gemini_main: 'Gemini 4 Neon / Hydrogen / Gemini 3.8 Flash',
      shared_3p_pool: 'Claude Opus/Sonnet 5.5 / GPT-OSS 120B (第三方共享池)',
      shared_gemini_argon: 'Gemini 4 Argon / Orchestrator',
      shared_gemini_carbon: 'Gemini 4 Carbon'
    };
    const CORE_SHARED_POOLS = new Set(Object.keys(fallbackGroupNames));

    for (const cfg of rawConfigs) {
      if (!cfg || typeof cfg !== 'object') continue;
      if (cfg.isHistorical === true || cfg.is_historical === true) continue;
      if (cfg.isInternal === true || cfg.is_internal === true) continue;
      const rawMId = String(cfg.modelId || cfg.model_id || cfg.model || '').trim().toLowerCase();
      const rawMAlias = String(cfg.modelOrAlias?.model || cfg.model_or_alias?.model || '').trim().toLowerCase();
      if ((rawMId.startsWith('chat_') && /^chat_\d+$/.test(rawMId)) || (rawMAlias.startsWith('chat_') && /^chat_\d+$/.test(rawMAlias))) continue;
      if (rawMId.startsWith('tab_') || rawMAlias.startsWith('tab_')) continue;
      const isLegacyRetiredCfg = /^gemini-2\.5-/i.test(rawMId)
        || /^gemini-2\.5-/i.test(rawMAlias)
        || /^gemini\s*2\.5\b/i.test(String(cfg.label || ''));
      if (isLegacyRetiredCfg) continue;
      const gInfo = groupModelProduct(cfg);
      const avail = classifyModelQuotaAvailability(cfg, planStatus);
      const qi = cfg.quotaInfo || cfg.quota_info || {};
      const parsedFrac = parseQuotaFraction(qi, { unavailable: avail.noPermission, schemaKind: 'codeium_quota_info' });
      const resetMeta = formatQuotaResetMeta(qi.resetTime || qi.reset_time || null, nowMs);
      const poolKey = getModelPoolKey(cfg);
      const defaultSharedKey = getSharedQuotaGroupKey(cfg);

      // 查找匹配的 quotaSummary group
      const cfgNorm = normalizeModelLookupName(gInfo.productLabel || cfg.label || cfg.modelId || cfg.model_id);
      const matchedSummaryGroup = parsedGroups.find(pg => {
        if (pg.normalizedExplicitNames.some(en => en && (cfgNorm === en || cfgNorm.includes(en) || en.includes(cfgNorm)))) {
          return true;
        }
        return pg.sharedKey === defaultSharedKey;
      }) || null;

      const resolvedSharedKey = matchedSummaryGroup ? matchedSummaryGroup.sharedKey : defaultSharedKey;
      const allowDynamicCfg = !isLegacyRetiredCfg && resolvedSharedKey !== 'unknown' && (parsedFrac.hasValue || resetMeta.hasResetTime);
      if (!CORE_SHARED_POOLS.has(resolvedSharedKey) && !matchedSummaryGroup && !allowDynamicCfg) continue;

      const pKey = `${resolvedSharedKey}::${gInfo.productKey}`;

      let prod = productMap.get(pKey);
      if (!prod) {
        prod = {
          productKey: gInfo.productKey,
          productLabel: gInfo.productLabel,
          vendor: gInfo.vendor,
          poolKey,
          sharedGroupKey: resolvedSharedKey,
          efforts: [],
          modelIds: [],
          aliases: [],
          rawConfigs: [],
          remainingFraction: null,
          isExhausted: false,
          noPermission: false,
          unavailabilityReason: null,
          noticeTitle: null,
          noticeText: null,
          decorativeBadgeTag: null,
          hasResetTime: false,
          resetTime: null,
          resetTimeIso: null,
          resetAtMs: null,
          resetTimeText: null,
          countdownText: null,
          isResetPassed: false
        };
        productMap.set(pKey, prod);
      }

      if (gInfo.effort && !prod.efforts.includes(gInfo.effort)) prod.efforts.push(gInfo.effort);
      const mId = String(cfg.modelId || cfg.model_id || cfg.model || '').trim();
      const aliasId = String(cfg.modelOrAlias?.model || cfg.model_or_alias?.model || '').trim();
      if (mId && !prod.modelIds.includes(mId)) prod.modelIds.push(mId);
      if (aliasId && !prod.aliases.includes(aliasId)) prod.aliases.push(aliasId);
      prod.rawConfigs.push(cfg);

      // 产品级权限状态：如果任意非推荐挡位没权限且全组都无可用挡位才算无权限；若新增可用挡位则解锁
      if (!avail.noPermission) {
        prod._hasAvailableMember = true;
      } else if (!prod.unavailabilityReason && avail.reason) {
        prod.unavailabilityReason = avail.reason;
      }
      if (avail.noticeText && !prod.noticeText) {
        prod.noticeTitle = avail.noticeTitle;
        prod.noticeText = avail.noticeText;
      }
      if (avail.decorativeBadgeTag && !prod.decorativeBadgeTag) {
        prod.decorativeBadgeTag = avail.decorativeBadgeTag;
      }

      // 合并 config.quotaInfo
      if (parsedFrac.hasValue) {
        if (prod.remainingFraction === null || parsedFrac.fraction < prod.remainingFraction) {
          prod.remainingFraction = parsedFrac.fraction;
          prod.isExhausted = parsedFrac.isExhausted;
        }
      }
      if (resetMeta.hasResetTime) {
        if (!prod.hasResetTime || (prod.resetAtMs !== null && resetMeta.resetAtMs !== null && resetMeta.resetAtMs < prod.resetAtMs)) {
          prod.hasResetTime = true;
          prod.resetTimeIso = resetMeta.resetTimeIso;
          prod.resetAtMs = resetMeta.resetAtMs;
          prod.resetTimeText = resetMeta.resetTimeText;
          prod.countdownText = resetMeta.countdownText;
          prod.isResetPassed = resetMeta.isResetPassed;
        }
      }
    }

    for (const prod of productMap.values()) {
      prod.noPermission = !prod._hasAvailableMember;
      delete prod._hasAvailableMember;
      if (prod.noPermission) {
        // 无权限模型不将其缺失的 quota 标为耗尽
        prod.remainingFraction = null;
        prod.isExhausted = false;
      }
      prod.percentText = prod.noPermission ? '无权限' : formatQuotaPercentText(prod.remainingFraction);
    }

    // 3. 构建最终共享池卡片列表
    const poolMap = new Map();
    const ensurePool = (sKey, titleHint, summaryGroup = null) => {
      let pool = poolMap.get(sKey);
      if (!pool) {
        pool = {
          poolKey: sKey,
          title: summaryGroup?.title || fallbackGroupNames[sKey] || titleHint || sKey,
          description: summaryGroup?.description || '',
          sourceType: summaryGroup ? 'quota_summary_and_configs' : 'model_configs_only',
          buckets: summaryGroup ? summaryGroup.buckets.map(b => ({ ...b })) : [],
          models: [],
          status: 'unknown',
          statusLabel: '未知',
          primaryBucket: null,
          remainingFraction: null,
          percentText: '未知',
          isExhausted: false,
          noPermission: false,
          unavailabilityReason: null,
          hasResetTime: false,
          resetTime: null,
          resetTimeIso: null,
          resetAtMs: null,
          resetTimeText: null,
          countdownText: null,
          isResetPassed: false
        };
        poolMap.set(sKey, pool);
      }
      return pool;
    };

    for (const pg of parsedGroups) {
      if (CORE_SHARED_POOLS.has(pg.sharedKey) || (Array.isArray(pg.buckets) && pg.buckets.length > 0)) {
        const prior = poolMap.get(pg.sharedKey);
        const pool = ensurePool(pg.sharedKey, pg.title, pg);
        // The display uses the first group. Automatic probes must inspect
        // every reported window, including vetoes in later groups.
        if (input.includeAllQuotaWindows === true) {
          if (pg.unavailableForAccounting) pool.unavailableForAccounting = true;
          if (prior) for (const bucket of pg.buckets) pool.buckets.push({ ...bucket });
        }
      }
    }

    for (const prod of productMap.values()) {
      const sKey = prod.sharedGroupKey;
      if (!sKey || sKey === 'unknown') continue;
      const summaryGroup = parsedGroups.find(pg => pg.sharedKey === sKey) || null;
      const pool = ensurePool(sKey, prod.productLabel, summaryGroup);
      pool.models.push({
        productKey: prod.productKey,
        productLabel: prod.productLabel,
        vendor: prod.vendor,
        efforts: prod.efforts,
        modelIds: prod.modelIds,
        aliases: prod.aliases,
        noPermission: prod.noPermission,
        unavailabilityReason: prod.unavailabilityReason,
        noticeTitle: prod.noticeTitle,
        noticeText: prod.noticeText,
        decorativeBadgeTag: prod.decorativeBadgeTag || null,
        remainingFraction: prod.remainingFraction,
        percentText: prod.percentText,
        isExhausted: prod.isExhausted
      });
    }

    // 若 summary group 有 explicitModelNames 但还没对应 config 落入，补充可读模型名占位以便展示
    for (const pg of parsedGroups) {
      const pool = poolMap.get(pg.sharedKey);
      if (pool && pool.models.length === 0 && pg.explicitModelNames.length > 0) {
        for (const name of pg.explicitModelNames) {
          pool.models.push({
            productKey: `summary:${normalizeModelLookupName(name)}`,
            productLabel: name,
            vendor: detectModelVendor(name, name),
            efforts: [],
            modelIds: [],
            aliases: [],
            noPermission: false,
            unavailabilityReason: null,
            noticeTitle: null,
            noticeText: null,
            remainingFraction: null,
            percentText: '—',
            isExhausted: false
          });
        }
      }
    }

    const entPlanMeta = classifyEnterpriseOrTeamPlan(planStatus, quotaSummaryRoot);
    const availPromptNum = Number(planStatus?.promptCredits?.available);
    const monthlyPromptNum = Number(planStatus?.promptCredits?.monthly);
    const hasEnterpriseCreditRatio = entPlanMeta.isEnterpriseOrTeam
      && Number.isFinite(availPromptNum)
      && availPromptNum >= 0
      && Number.isFinite(monthlyPromptNum)
      && monthlyPromptNum > 0;

    // 为无 buckets 的 pool 从组内可用模型 config.quotaInfo 合成主窗口；并为有 buckets 的计算主限制
    for (const pool of poolMap.values()) {
      const allNoPerm = pool.models.length > 0 && pool.models.every(m => m.noPermission);
      if (allNoPerm) {
        pool.noPermission = true;
        pool.unavailabilityReason = pool.models.find(m => m.unavailabilityReason)?.unavailabilityReason || '当前账号套餐不支持该模型';
        pool.status = 'no_permission';
        pool.statusLabel = '权限不足';
        pool.percentText = '无权限';
        continue;
      }

      if (pool.buckets.length === 0) {
        // 仅由 clientModelConfigs 合成主导窗口
        const validFracs = [];
        let earliestReset = null;
        for (const prod of productMap.values()) {
          if (prod.sharedGroupKey !== pool.poolKey || prod.noPermission) continue;
          if (prod.remainingFraction !== null) validFracs.push(prod.remainingFraction);
          if (prod.hasResetTime && (!earliestReset || (prod.resetAtMs !== null && prod.resetAtMs < earliestReset.resetAtMs))) {
            earliestReset = prod;
          }
        }
        if (validFracs.length > 0 || earliestReset) {
          let minFrac = null;
          for (let i = 0; i < validFracs.length; i++) {
            if (minFrac === null || validFracs[i] < minFrac) minFrac = validFracs[i];
          }
          const isDedicatedWeeklyFallback = pool.poolKey === 'shared_gemini_argon' || pool.poolKey === 'shared_gemini_carbon';
          pool.buckets.push({
            bucketId: 'config-primary',
            windowKey: isDedicatedWeeklyFallback ? 'weekly' : 'quota',
            windowShort: isDedicatedWeeklyFallback ? '7d' : '',
            windowLabel: isDedicatedWeeklyFallback ? '每周限额' : '额度（来源不完整）',
            isIncompleteSource: !isDedicatedWeeklyFallback,
            remainingFraction: minFrac,
            percentText: formatQuotaPercentText(minFrac),
            isExhausted: minFrac === 0,
            fractionSource: validFracs.length > 0 ? 'client_config' : 'missing',
            hasResetTime: Boolean(earliestReset?.hasResetTime),
            resetTime: earliestReset?.resetTimeIso || null,
            resetTimeIso: earliestReset?.resetTimeIso || null,
            resetAtMs: earliestReset?.resetAtMs || null,
            resetTimeText: earliestReset?.resetTimeText || null,
            countdownText: earliestReset?.countdownText || null,
            isResetPassed: Boolean(earliestReset?.isResetPassed)
          });
        } else if (entPlanMeta.isEnterpriseOrTeam && pool.models.length > 0) {
          if (hasEnterpriseCreditRatio && pool.poolKey === 'shared_gemini_main') {
            const creditFrac = Math.max(0, Math.min(1, availPromptNum / monthlyPromptNum));
            pool.isEnterpriseCredits = true;
            pool.buckets.push({
              bucketId: 'enterprise-credits',
              windowKey: 'weekly',
              windowShort: '7d',
              windowLabel: '组织积分池限额',
              isIncompleteSource: false,
              isEnterpriseCredits: true,
              remainingAmount: availPromptNum,
              totalAmount: monthlyPromptNum,
              remainingFraction: creditFrac,
              percentText: formatQuotaPercentText(creditFrac),
              isExhausted: creditFrac === 0,
              fractionSource: 'enterprise_credits',
              hasResetTime: false,
              resetTime: null,
              resetTimeIso: null,
              resetAtMs: null,
              resetTimeText: null,
              countdownText: null,
              isResetPassed: false
            });
          } else {
            const isPaygPool = entPlanMeta.isPayg || pool.poolKey === 'shared_3p_pool' && (entPlanMeta.kind === 'team_standard' || entPlanMeta.kind === 'team_premium');
            const qModel = isPaygPool ? 'payg_usage' : 'enterprise_shared';
            pool.isEnterpriseShared = true;
            pool.quotaModel = qModel;
            pool.buckets.push({
              bucketId: isPaygPool ? 'enterprise-payg' : 'enterprise-shared',
              windowKey: isPaygPool ? 'payg' : 'shared',
              windowShort: isPaygPool ? 'PAYG' : 'TEAM',
              windowLabel: isPaygPool ? '按量计费（API 费率）' : '企业席位共享配额池',
              isIncompleteSource: false,
              isEnterpriseShared: true,
              quotaModel: qModel,
              remainingFraction: null,
              percentText: isPaygPool ? 'PAYG' : '共享池',
              isExhausted: false,
              fractionSource: isPaygPool ? 'enterprise_payg' : 'enterprise_shared',
              hasResetTime: false,
              resetTime: null,
              resetTimeIso: null,
              resetAtMs: null,
              resetTimeText: null,
              countdownText: null,
              isResetPassed: false
            });
          }
        }
      } else if (
        entPlanMeta.isEnterpriseOrTeam
        && pool.buckets.every(b => b.remainingFraction === null || b.remainingFraction === undefined)
      ) {
        // 企业订阅返回了信息性摘要桶（如 Gemini Teams Quota / Workspace AI Credits）但无个人 remainingFraction
        const isPaygPool = entPlanMeta.isPayg || (pool.poolKey === 'shared_3p_pool' && (entPlanMeta.kind === 'team_standard' || entPlanMeta.kind === 'team_premium'));
        const qModel = isPaygPool ? 'payg_usage' : 'enterprise_shared';
        pool.isEnterpriseShared = true;
        pool.quotaModel = qModel;
        for (const b of pool.buckets) {
          b.isEnterpriseShared = true;
          b.quotaModel = qModel;
          if (!b.windowShort) b.windowShort = isPaygPool ? 'PAYG' : 'TEAM';
          b.percentText = isPaygPool ? 'PAYG' : '共享池';
        }
      }

      const normalizedPool = normalizeEnterprisePool(pool, entPlanMeta.isEnterpriseOrTeam, nowMs);
      if (normalizedPool !== pool) {
        Object.assign(pool, normalizedPool);
        const shouldBePaygPool = Boolean(
          entPlanMeta.isPayg
          || (pool.poolKey === 'shared_3p_pool' && (entPlanMeta.kind === 'team_standard' || entPlanMeta.kind === 'team_premium'))
        );
        if (pool.isEnterpriseShared && shouldBePaygPool) {
          const paygBucket = createEnterpriseSharedBucket('payg_usage');
          pool.quotaModel = 'payg_usage';
          pool.buckets = [paygBucket];
          pool.primaryBucket = paygBucket;
          pool.percentText = 'PAYG';
          pool.statusLabel = '按量计费';
        }
      }
      // 从 buckets 中统一选出主窗口（更紧缩优先 + 5h/7d 确定性平局规则）
      const { primaryBucket: pb, selectionReason } = selectPrimaryQuotaBucket(pool.buckets);
      pool.selectionReason = selectionReason;
      if (pb && pb.remainingFraction !== null && pb.remainingFraction !== undefined) {
        pool.primaryBucket = pb;
        pool.remainingFraction = pb.remainingFraction;
        pool.percentText = pb.percentText;
        pool.isExhausted = pb.isExhausted;
        pool.hasResetTime = pb.hasResetTime;
        pool.resetTime = pb.resetTimeIso || pb.resetTime || null;
        pool.resetTimeIso = pb.resetTimeIso;
        pool.resetAtMs = pb.resetAtMs;
        pool.resetTimeText = pb.resetTimeText;
        pool.countdownText = pb.countdownText;
        pool.isResetPassed = pb.isResetPassed;
        if (pb.isExhausted || pb.remainingFraction === 0) {
          pool.status = 'exhausted';
          pool.statusLabel = '额度耗尽';
        } else if (pb.remainingFraction <= 0.2) {
          pool.status = 'low';
          pool.statusLabel = '余量较低';
        } else {
          pool.status = 'available';
          pool.statusLabel = '正常可用';
        }
      } else if (pb && (pb.isEnterpriseShared || pool.isEnterpriseShared)) {
        const isPaygMode = (pb.quotaModel || pool.quotaModel) === 'payg_usage';
        pool.primaryBucket = pb;
        pool.isEnterpriseShared = true;
        pool.quotaModel = pb.quotaModel || pool.quotaModel || 'enterprise_shared';
        pool.hasResetTime = false;
        pool.resetTime = null;
        pool.resetTimeIso = null;
        pool.resetAtMs = null;
        pool.resetTimeText = null;
        pool.countdownText = null;
        pool.isResetPassed = false;
        pool.status = 'available';
        pool.statusLabel = isPaygMode ? '按量计费' : '企业共享池';
        pool.percentText = isPaygMode ? 'PAYG' : '共享池';
      } else if (pb) {
        pool.primaryBucket = pb;
        pool.hasResetTime = pb.hasResetTime;
        pool.resetTime = pb.resetTimeIso || pb.resetTime || null;
        pool.resetTimeIso = pb.resetTimeIso;
        pool.resetAtMs = pb.resetAtMs;
        pool.resetTimeText = pb.resetTimeText;
        pool.countdownText = pb.countdownText;
        pool.isResetPassed = pb.isResetPassed;
        pool.status = 'unknown';
        pool.statusLabel = '未知';
        pool.percentText = '未知';
      }

      // 优化池标题：若池内模型名比 group description 更清晰则补充
      if (!summaryTitleLooksDescriptive(pool.title) && pool.models.length > 0) {
        pool.title = pool.models.map(m => m.productLabel).slice(0, 3).join(' / ');
      }
    }

    function summaryTitleLooksDescriptive(titleStr) {
      return typeof titleStr === 'string' && titleStr.trim().length > 0 && !titleStr.startsWith('group_') && !titleStr.startsWith('shared_');
    }

    const pools = Array.from(poolMap.values());

    // 4. 匹配当前会话模型与浏览查看池（浏览不修改 currentModel）
    const findMatchedForTarget = (targetInput) => {
      if (!targetInput || targetInput.isUnknownModel) return { pool: null, model: null };
      const targetCandidates = typeof targetInput === 'object'
        ? [targetInput.modelId, targetInput.modelOrAlias?.model, targetInput.label, targetInput.model]
          .filter(v => typeof v === 'string' && v.trim())
        : [String(targetInput)].filter(v => v.trim());
      const targetProductKey = typeof targetInput === 'object' && targetInput.productKey
        ? String(targetInput.productKey).trim()
        : '';
      if (targetCandidates.length === 0 && !targetProductKey) return { pool: null, model: null };
      const targetLowers = targetCandidates.map(v => v.trim().toLowerCase());
      const targetStripped = targetLowers.map(v => v.replace(/^model_/, ''));
      const targetNorms = [...new Set(targetCandidates.map(normalizeModelLookupName).filter(Boolean))];

      // 1. 最高优先级：精确 modelId / aliases（避免跨池名称模糊匹配抢占 M667/M668/M537 等独立实体）
      for (const pool of pools) {
        for (const m of pool.models) {
          const allIds = [...m.modelIds, ...m.aliases].map(x => x.toLowerCase());
          if (allIds.some(id => targetLowers.includes(id) || targetStripped.includes(id.replace(/^model_/, '')))) {
            return { pool, model: m };
          }
        }
      }
      // 2. 次优先级：精确 productKey
      if (targetProductKey) {
        for (const pool of pools) {
          for (const m of pool.models) {
            if (m.productKey && m.productKey === targetProductKey) {
              return { pool, model: m };
            }
          }
        }
      }
      // 3. 展示名与归一化产品名匹配
      for (const pool of pools) {
        for (const m of pool.models) {
          if (m.productLabel && targetLowers.includes(m.productLabel.toLowerCase())) {
            return { pool, model: m };
          }
          const mNorm = normalizeModelLookupName(m.productLabel);
          if (mNorm && targetNorms.includes(mNorm)) {
            return { pool, model: m };
          }
        }
      }
      const fallbackGroup = getSharedQuotaGroupKey(targetInput);
      const byGroup = pools.find(p => p.poolKey === fallbackGroup);
      if (byGroup) {
        return { pool: byGroup, model: byGroup.models[0] || null };
      }
      return { pool: null, model: null };
    };

    const currentMatch = findMatchedForTarget(input.currentModel);
    const browsePool = input.browsePoolKey
      ? (pools.find(p => p.poolKey === input.browsePoolKey) || currentMatch.pool || pools[0] || null)
      : (currentMatch.pool || pools[0] || null);

    // 5. 数据新鲜度与刷新状态机
    const hasAnyPoolData = pools.length > 0 && pools.some(p => p.remainingFraction !== null || p.noPermission || p.isEnterpriseShared);
    const anyResetPassed = pools.some(p => p.isResetPassed && p.remainingFraction === 0);
    const ageMs = fetchedAtMs !== null ? Math.max(0, nowMs - fetchedAtMs) : null;
    const isAgeExpired = ageMs !== null && ageMs > staleThresholdMs;
    const isPoolIncompleteSource = (p) => Boolean(p && !p.noPermission && !p.isEnterpriseShared && !p.isEnterpriseCredits && (
      p.sourceType === 'model_configs_only'
      || (Array.isArray(p.buckets) && p.buckets.length > 0 && p.buckets.every(b =>
        String(b?.windowKey || '').toLowerCase() === 'quota'
        || b?.fractionSource === 'client_config'
        || Boolean(b?.isIncompleteSource)
      ))
    ));
    const activeDataPools = pools.filter(p => p && !p.noPermission && (p.remainingFraction !== null || p.isEnterpriseShared || (Array.isArray(p.buckets) && p.buckets.length > 0)));
    const geminiMainPool = activeDataPools.find(p => p.poolKey === 'shared_gemini_main') || null;
    const allActiveEnterpriseShared = activeDataPools.length > 0 && activeDataPools.every(p => p.isEnterpriseShared || p.isEnterpriseCredits);
    const hasIncompleteQuotaPool = hasAnyPoolData && !allActiveEnterpriseShared && (
      Boolean(fetchMeta.summaryMissing)
      || (geminiMainPool ? isPoolIncompleteSource(geminiMainPool) : (activeDataPools.length > 0 && activeDataPools.every(isPoolIncompleteSource)))
    );
    const reqPoolKey = typeof fetchMeta.requiredPoolKey === 'string' ? fetchMeta.requiredPoolKey.trim() : '';
    const reqWindowKey = typeof fetchMeta.requiredWindowKey === 'string' ? fetchMeta.requiredWindowKey.trim().toLowerCase() : '';
    const missingRequiredWindow = Boolean(reqPoolKey && reqWindowKey && (() => {
      const tp = pools.find(p => p && p.poolKey === reqPoolKey && !p.noPermission);
      if (!tp) return true;
      if (tp.isEnterpriseShared) return false;
      const bkts = Array.isArray(tp.buckets) ? tp.buckets.filter(Boolean) : [];
      return !bkts.some(b =>
        String(b?.windowShort || '').toLowerCase() === reqWindowKey
        || String(b?.windowKey || '').toLowerCase() === reqWindowKey
        || (reqWindowKey === '7d' && b?.windowKey === 'weekly')
      );
    })());

    let syncState = 'unknown';
    if (!hasAnyPoolData && lastError) {
      syncState = 'error';
    } else if (hasAnyPoolData && (lastError || isAgeExpired || anyResetPassed)) {
      syncState = 'stale';
    } else if (hasAnyPoolData && (fetchedAtMs === null || hasIncompleteQuotaPool || missingRequiredWindow)) {
      syncState = 'incomplete';
    } else if (hasAnyPoolData) {
      syncState = 'fresh';
    } else {
      syncState = 'unknown';
    }

    for (const pool of pools) {
      const paceStatus = pool.noPermission
        ? 'no_permission'
        : (syncState === 'error' || syncState === 'stale' ? syncState : pool.status);
      for (const b of (pool.buckets || [])) {
        b.pace = evaluateQuotaPace(b, nowMs, { status: paceStatus });
      }
      if (pool.primaryBucket && !pool.primaryBucket.pace) {
        pool.primaryBucket.pace = evaluateQuotaPace(pool.primaryBucket, nowMs, { status: paceStatus });
      }
    }

    // 6. 顶栏与概览裁决（不要仅凭网络错误显示耗尽；不只是颜色表达）
    let activeStatus = 'unknown';
    let activeStatusLabel = '未知';
    let badgeText = '未知';
    let badgeTag = '';
    let activeFraction = null;
    let activeResetMeta = formatQuotaResetMeta(null, nowMs);

    if (syncState === 'error') {
      activeStatus = 'error';
      activeStatusLabel = '刷新失败';
      badgeText = '失败';
      badgeTag = '重试';
    } else if (currentMatch.model?.noPermission || currentMatch.pool?.noPermission) {
      activeStatus = 'no_permission';
      activeStatusLabel = '权限不足';
      badgeText = '无权限';
      badgeTag = '';
    } else if (currentMatch.pool) {
      const p = currentMatch.pool;
      activeFraction = p.remainingFraction;
      activeResetMeta = {
        hasResetTime: p.hasResetTime,
        resetTimeIso: p.resetTimeIso,
        resetAtMs: p.resetAtMs,
        resetTimeText: p.resetTimeText,
        countdownText: p.countdownText,
        isResetPassed: p.isResetPassed
      };
      if (p.remainingFraction === null && p.isEnterpriseShared) {
        const isPaygMode = p.quotaModel === 'payg_usage';
        activeStatus = syncState === 'stale' ? 'stale' : 'available';
        activeStatusLabel = syncState === 'stale' ? '数据过期' : (isPaygMode ? '按量计费' : '企业共享池');
        badgeText = syncState === 'stale' ? '过期' : (isPaygMode ? 'PAYG' : '共享池');
        badgeTag = syncState === 'stale' ? '过期' : (p.primaryBucket?.windowShort || '');
      } else if (p.remainingFraction === null) {
        activeStatus = syncState === 'stale' ? 'stale' : 'unknown';
        activeStatusLabel = syncState === 'stale' ? '数据过期' : '未知';
        badgeText = syncState === 'stale' ? '过期' : '未知';
      } else if (p.isExhausted || p.remainingFraction === 0) {
        activeStatus = syncState === 'stale' ? 'stale' : 'exhausted';
        activeStatusLabel = syncState === 'stale' ? '数据过期（上次已耗尽）' : '额度耗尽';
        badgeText = '已耗尽';
        badgeTag = p.primaryBucket?.windowShort || '';
      } else {
        activeStatus = syncState === 'stale' ? 'stale' : (p.remainingFraction <= 0.2 ? 'low' : 'available');
        activeStatusLabel = syncState === 'stale' ? '数据过期' : (p.remainingFraction <= 0.2 ? '余量较低' : '正常可用');
        badgeText = p.percentText;
        badgeTag = syncState === 'stale' ? '过期' : (p.primaryBucket?.windowShort || '');
      }
    } else if (!input.currentModel?.isUnknownModel && syncState === 'stale') {
      activeStatus = 'stale';
      activeStatusLabel = '数据过期';
      badgeText = '过期';
    } else if (hasAnyPoolData && !input.currentModel) {
      // 未确定当前模型但已获取池数据：取所有可用池中最紧缩的一个或明确标注未识别当前模型
      activeStatus = 'unknown';
      activeStatusLabel = '未匹配当前模型';
      badgeText = '未知';
    }

    const rawSorts = input.clientModelSorts || userStatusRoot?.cascadeModelConfigData?.clientModelSorts || [];
    const clientModelSorts = sanitizeClientModelSorts(rawSorts);
    const defaultOverrideModelConfig = input.defaultOverrideModelConfig
      || userStatusRoot?.cascadeModelConfigData?.defaultOverrideModelConfig
      || null;
    const groupedModels = buildGroupedModelMenu({
      cascadeModelConfigs: rawConfigs,
      clientModelSorts,
      defaultOverrideModelConfig,
      planStatus,
      pools,
      nowMs
    });

    return {
      schemaVersion: 1,
      syncState,
      fetchedAtMs,
      nextRefreshAtMs,
      staleThresholdMs,
      lastError,
      errorKind,
      currentModel: currentMatch.model
        ? {
          productKey: currentMatch.model.productKey,
          productLabel: currentMatch.model.productLabel,
          poolKey: currentMatch.pool.poolKey,
          poolTitle: currentMatch.pool.title,
          noPermission: currentMatch.model.noPermission,
          unavailabilityReason: currentMatch.model.unavailabilityReason,
          noticeText: currentMatch.model.noticeText
        }
        : (input.currentModel ? { productLabel: String(input.currentModel?.label || input.currentModel), poolKey: null, poolTitle: null } : null),
      activeStatus,
      activeStatusLabel,
      badge: {
        text: badgeText,
        tag: badgeTag,
        fraction: activeFraction,
        status: activeStatus,
        statusLabel: activeStatusLabel
      },
      activeReset: activeResetMeta,
      browsePoolKey: browsePool?.poolKey || null,
      planTierName: planStatus?.tierName || planStatus?.planName || null,
      planTierKey: planStatus?.tierKey || null,
      planTierId: planStatus?.tierId || null,
      planTeamsTier: planStatus?.teamsTier || null,
      pools,
      clientModelSorts,
      groupedModels,
      basisNote: '仅依据宿主接口返回的剩余比例与重置时间展示，不凭空换算剩余 Token 数量。'
    };
  }

  const MENU_EFFORT_ORDER = ['Minimal', 'Low', 'Medium', 'High', 'Extra', 'XHigh', 'Extra High', 'Max'];

  function sortEffortsCanonical(list = []) {
    const uniq = [];
    const seen = new Set();
    for (const raw of list) {
      const norm = normalizeEffortValue(raw);
      if (!norm) continue;
      const key = norm.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      uniq.push(norm);
    }
    uniq.sort((a, b) => {
      const ia = MENU_EFFORT_ORDER.findIndex(x => x.toLowerCase() === a.toLowerCase());
      const ib = MENU_EFFORT_ORDER.findIndex(x => x.toLowerCase() === b.toLowerCase());
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b);
    });
    return uniq;
  }

  /**
   * 规范化宿主下发的 clientModelSorts 结构
   */
  function sanitizeClientModelSorts(rawSorts) {
    if (!Array.isArray(rawSorts)) return [];
    const out = [];
    for (const s of rawSorts) {
      if (!s || typeof s !== 'object') continue;
      const groups = Array.isArray(s.groups)
        ? s.groups.map(g => ({
          modelIds: Array.isArray(g?.modelIds) ? g.modelIds.map(x => String(x || '').trim()).filter(Boolean) : []
        })).filter(g => g.modelIds.length > 0)
        : [];
      out.push({
        name: typeof s.name === 'string' ? s.name.trim() : '',
        displayName: typeof s.displayName === 'string' ? s.displayName.trim() : '',
        groups
      });
    }
    return out;
  }

  /**
   * 判断配置项是否属于 Orchestrator 路由预设或角色配置
   */
  function isOrchestratorConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return false;
    const label = String(cfg.label || cfg.modelDisplayName || '').trim();
    const id = String(cfg.modelId || cfg.model || cfg.modelOrAlias?.model || '').trim();
    if (/^orchestrator\b/i.test(label) || /\borchestrator\b/i.test(id)) return true;
    if (cfg.orchestratorRole || cfg.plannerModel || cfg.executorModel) return true;
    return false;
  }

  /**
   * 将宿主 clientModelConfigs 与 clientModelSorts 去重聚合为「模型 × 独立思考档位 + 单一 Orchestrator 入口」菜单模型
   */
  function buildGroupedModelMenu(input = {}) {
    const rawConfigs = Array.isArray(input.cascadeModelConfigs) ? input.cascadeModelConfigs : [];
    const cleanSorts = sanitizeClientModelSorts(input.clientModelSorts);
    const planStatus = input.planStatus || null;
    const pools = Array.isArray(input.pools) ? input.pools : [];

    // 根据 clientModelSorts 建立宿主原始顺序权重映射（同一模型取最早出现的索引）
    const sortRankByIdOrLabel = new Map();
    let rankCounter = 0;
    for (const s of cleanSorts) {
      for (const grp of (s.groups || [])) {
        for (const mId of (grp.modelIds || [])) {
          const k = String(mId || '').trim().toLowerCase();
          if (k && !sortRankByIdOrLabel.has(k)) {
            sortRankByIdOrLabel.set(k, rankCounter++);
          }
        }
      }
    }

    const baseProductMap = new Map();
    const orchestratorConfigs = [];
    const plannerItems = [];
    const executorItems = [];
    const seenPlannerIds = new Set();
    const seenExecutorIds = new Set();

    let seqIdx = 0;
    for (const cfg of rawConfigs) {
      if (!cfg || typeof cfg !== 'object') continue;
      if (cfg.isHistorical === true || cfg.isInternal === true) continue;
      const rawMId = String(cfg.modelId || cfg.model || '').trim();
      const rawAlias = String(cfg.modelOrAlias?.model || '').trim();
      const lowMId = rawMId.toLowerCase();
      const lowAlias = rawAlias.toLowerCase();
      if ((lowMId.startsWith('chat_') && /^chat_\d+$/.test(lowMId)) || (lowAlias.startsWith('chat_') && /^chat_\d+$/.test(lowAlias))) continue;
      if (lowMId.startsWith('tab_') || lowAlias.startsWith('tab_')) continue;
      if (/^gemini-2\.5-/i.test(lowMId) || /^gemini-2\.5-/i.test(lowAlias) || /^gemini\s*2\.5\b/i.test(String(cfg.label || ''))) continue;

      const avail = classifyModelQuotaAvailability(cfg, planStatus);
      const qi = cfg.quotaInfo || {};
      const parsedFrac = parseQuotaFraction(qi, { unavailable: avail.noPermission, schemaKind: 'codeium_quota_info' });
      const label = String(cfg.label || cfg.modelDisplayName || rawMId || rawAlias || '').trim();
      const modelId = rawMId || rawAlias || label;

      if (isOrchestratorConfig(cfg)) {
        const subMatch = label.match(/^orchestrator\s*[（(]([^()（）]+)[)）]/i);
        const targetName = subMatch ? subMatch[1].trim() : label;
        const poolHit = pools.find(p => p.poolKey === getSharedQuotaGroupKey(cfg)) || null;
        const variantObj = {
          modelId,
          alias: rawAlias || null,
          label: label || modelId,
          targetLabel: targetName || label,
          unavailable: avail.unavailable,
          unavailabilityReason: avail.reason || null,
          noticeText: avail.noticeText || null,
          isRecommended: cfg.isRecommended === true,
          remainingFraction: avail.noPermission ? null : (parsedFrac.hasValue ? parsedFrac.fraction : (poolHit?.remainingFraction ?? null)),
          percentText: avail.noPermission ? '无权限' : (parsedFrac.hasValue ? formatQuotaPercentText(parsedFrac.fraction) : (poolHit?.percentText || '—')),
          plannerModel: cfg.plannerModel || null,
          executorModel: cfg.executorModel || null
        };
        orchestratorConfigs.push(variantObj);

        if (cfg.orchestratorRole === 'planner' && !seenPlannerIds.has(modelId.toLowerCase())) {
          seenPlannerIds.add(modelId.toLowerCase());
          plannerItems.push(variantObj);
        } else if (cfg.orchestratorRole === 'executor' && !seenExecutorIds.has(modelId.toLowerCase())) {
          seenExecutorIds.add(modelId.toLowerCase());
          executorItems.push(variantObj);
        }
        continue;
      }

      const gInfo = groupModelProduct(cfg);
      const pKey = gInfo.productKey;
      const sortRank = Math.min(
        sortRankByIdOrLabel.get(lowMId) ?? Infinity,
        sortRankByIdOrLabel.get(lowAlias) ?? Infinity,
        sortRankByIdOrLabel.get(label.toLowerCase()) ?? Infinity,
        sortRankByIdOrLabel.get(gInfo.productLabel.toLowerCase()) ?? Infinity
      );

      let entry = baseProductMap.get(pKey);
      if (!entry) {
        entry = {
          productKey: pKey,
          productLabel: gInfo.productLabel,
          vendor: gInfo.vendor,
          poolKey: getSharedQuotaGroupKey(cfg),
          variants: [],
          _seqIdx: seqIdx++,
          _sortRank: sortRank
        };
        baseProductMap.set(pKey, entry);
      } else if (sortRank < entry._sortRank) {
        entry._sortRank = sortRank;
      }

      const poolHit = pools.find(p => p.poolKey === entry.poolKey) || null;
      entry.variants.push({
        modelId,
        alias: rawAlias || null,
        label: label || gInfo.productLabel,
        effort: gInfo.effort || null,
        isRecommended: cfg.isRecommended === true,
        unavailable: avail.unavailable,
        unavailabilityReason: avail.reason || null,
        noticeText: avail.noticeText || null,
        supportsImages: typeof cfg.supportsImages === 'boolean' ? cfg.supportsImages : undefined,
        remainingFraction: avail.noPermission ? null : (parsedFrac.hasValue ? parsedFrac.fraction : (poolHit?.remainingFraction ?? null)),
        percentText: avail.noPermission ? '无权限' : (parsedFrac.hasValue ? formatQuotaPercentText(parsedFrac.fraction) : (poolHit?.percentText || '—'))
      });
    }

    const baseModels = Array.from(baseProductMap.values())
      .sort((a, b) => {
        const ra = Number.isFinite(a._sortRank) ? a._sortRank : Infinity;
        const rb = Number.isFinite(b._sortRank) ? b._sortRank : Infinity;
        if (ra !== rb) return ra - rb;
        return a._seqIdx - b._seqIdx;
      })
      .map(entry => {
        const availableVariants = entry.variants.filter(v => !v.unavailable);
        const allEffortsRaw = (availableVariants.length > 0 ? availableVariants : entry.variants)
          .map(v => v.effort)
          .filter(Boolean);
        const supportedEfforts = sortEffortsCanonical(allEffortsRaw);
        const isFixedEffort = supportedEfforts.length <= 1;
        const fixedEffortLabel = supportedEfforts.length === 1 ? supportedEfforts[0] : null;
        const defRes = resolveTargetVariantFromVariants(
          entry.variants,
          null,
          input.defaultOverrideModelConfig
        );
        const firstNotice = entry.variants.find(v => v.noticeText)?.noticeText || null;
        const firstUnavail = entry.variants.find(v => v.unavailabilityReason)?.unavailabilityReason || null;
        const anyFrac = availableVariants.find(v => typeof v.remainingFraction === 'number') || entry.variants[0] || null;
        return {
          productKey: entry.productKey,
          productLabel: entry.productLabel,
          vendor: entry.vendor,
          poolKey: entry.poolKey,
          supportedEfforts,
          isFixedEffort,
          fixedEffortLabel,
          defaultEffort: defRes?.effort || fixedEffortLabel || null,
          defaultModelId: defRes?.modelId || entry.variants[0]?.modelId || null,
          variants: entry.variants,
          unavailable: availableVariants.length === 0,
          unavailabilityReason: availableVariants.length === 0 ? (firstUnavail || '当前套餐无权访问该模型') : null,
          noticeText: firstNotice,
          remainingFraction: anyFrac?.remainingFraction ?? null,
          percentText: anyFrac?.percentText || (availableVariants.length === 0 ? '无权限' : '—')
        };
      });

    // 判断宿主是否支持独立 Planner / Executor 选择；默认只列出真实预设组合，不虚构支持独立调整档位
    const hasExplicitRoleSplit = (
      plannerItems.length > 0 && executorItems.length > 0
    ) || Boolean(input.orchestratorRolesSupported === true);

    const orchestrator = {
      hasOrchestrator: orchestratorConfigs.length > 0 || hasExplicitRoleSplit,
      supportsIndependentRoles: hasExplicitRoleSplit,
      supportsEffortSelection: false,
      planners: plannerItems,
      executors: executorItems,
      presets: orchestratorConfigs,
      allUnavailable: orchestratorConfigs.length > 0 && orchestratorConfigs.every(p => p.unavailable)
    };

    return {
      schemaVersion: 1,
      baseModels,
      orchestrator,
      clientModelSorts: cleanSorts,
      allConfigsCount: rawConfigs.length
    };
  }

  function resolveTargetVariantFromVariants(variants = [], desiredEffort = null, defaultOverrideModelConfig = null) {
    const avail = (variants || []).filter(v => v && !v.unavailable);
    if (!avail.length) return null;

    const normDesired = desiredEffort ? normalizeEffortValue(desiredEffort) : null;
    if (normDesired) {
      const exact = avail.find(v => v.effort && v.effort.toLowerCase() === normDesired.toLowerCase());
      if (exact) return exact;
      // 兼容 XHigh 与 Extra High 在跨系列间的平滑沿用
      if (normDesired === 'XHigh' || normDesired === 'Extra High') {
        const alt = avail.find(v => v.effort === 'Extra High' || v.effort === 'XHigh');
        if (alt) return alt;
      }
    }

    // 未能精确沿用：按宿主推荐/默认规则选取目标模型可用档位
    const overrideId = String(defaultOverrideModelConfig?.modelOrAlias?.model || defaultOverrideModelConfig?.modelId || '').trim().toLowerCase();
    if (overrideId) {
      const byOverride = avail.find(v =>
        String(v.modelId || '').toLowerCase() === overrideId
        || String(v.alias || '').toLowerCase() === overrideId
      );
      if (byOverride) return byOverride;
    }
    const recommended = avail.find(v => v.isRecommended === true);
    if (recommended) return recommended;

    const hostFallbackOrder = ['Medium', 'High', 'Low', 'Extra High', 'XHigh', 'Extra', 'Minimal', 'Max'];
    for (const candEffort of hostFallbackOrder) {
      const hit = avail.find(v => v.effort && v.effort.toLowerCase() === candEffort.toLowerCase());
      if (hit) return hit;
    }
    return avail[0];
  }

  /**
   * 依据宿主规则为目标基础模型解析最佳思考档位与真实变体，返回是否沿用/回退以及是否落入高耗能档位
   */
  function resolveTargetModelAndEffort(groupedMenu, targetProductKey, desiredEffort = null, opts = {}) {
    if (!groupedMenu || typeof groupedMenu !== 'object') {
      return { ok: false, reason: 'missing_menu' };
    }
    const baseModels = Array.isArray(groupedMenu.baseModels) ? groupedMenu.baseModels : [];
    const targetModel = baseModels.find(m => m.productKey === targetProductKey || m.productLabel === targetProductKey) || null;
    if (!targetModel) {
      // 检查是否匹配 Orchestrator 预设
      const orchPresets = groupedMenu.orchestrator?.presets || [];
      const orchHit = orchPresets.find(p => p.modelId === targetProductKey || p.label === targetProductKey || p.targetLabel === targetProductKey);
      if (orchHit) {
        if (orchHit.unavailable) {
          return { ok: false, reason: orchHit.unavailabilityReason || 'unavailable', unavailable: true };
        }
        return {
          ok: true,
          isOrchestrator: true,
          productKey: 'orchestrator',
          productLabel: orchHit.label,
          variant: orchHit,
          modelId: orchHit.modelId,
          effort: null,
          isFixedEffort: true,
          fallbackApplied: false,
          highFallbackWarning: false
        };
      }
      return { ok: false, reason: 'model_not_found' };
    }

    if (targetModel.unavailable) {
      return {
        ok: false,
        reason: targetModel.unavailabilityReason || '当前套餐无权访问该模型',
        unavailable: true,
        targetModel
      };
    }

    const normDesired = desiredEffort ? normalizeEffortValue(desiredEffort) : null;
    const chosen = resolveTargetVariantFromVariants(
      targetModel.variants,
      normDesired,
      opts.defaultOverrideModelConfig || null
    );
    if (!chosen) {
      return { ok: false, reason: 'no_available_variant', unavailable: true, targetModel };
    }

    const actualEffort = chosen.effort || null;
    const reusedCompat = Boolean(
      normDesired &&
      actualEffort &&
      (actualEffort.toLowerCase() === normDesired.toLowerCase()
        || ((normDesired === 'XHigh' || normDesired === 'Extra High') && (actualEffort === 'XHigh' || actualEffort === 'Extra High')))
    );
    const fallbackApplied = Boolean(normDesired && !reusedCompat);
    const highFallbackWarning = Boolean(
      fallbackApplied && actualEffort && /^(High|Extra High|XHigh|Extra|Max)$/i.test(actualEffort)
    );

    return {
      ok: true,
      isOrchestrator: false,
      productKey: targetModel.productKey,
      productLabel: targetModel.productLabel,
      variant: chosen,
      modelId: chosen.modelId,
      effort: actualEffort,
      supportedEfforts: targetModel.supportedEfforts || [],
      isFixedEffort: Boolean(targetModel.isFixedEffort),
      fallbackApplied,
      fallbackFrom: fallbackApplied ? normDesired : null,
      fallbackTo: fallbackApplied ? actualEffort : null,
      highFallbackWarning
    };
  }

  /**
   * 将简化选择器目标变体与宿主原生下拉行文本精确对齐，防止基础模型与 Orchestrator 混串
   */
  function matchHostMenuOptionText(candidateText, targetVariant, targetProductLabel = '') {
    const cleanCand = String(candidateText || '').replace(/\s+/g, ' ').trim();
    if (!cleanCand || !targetVariant) return false;
    const targetLabel = String(targetVariant.label || '').replace(/\s+/g, ' ').trim();
    const targetProd = String(targetProductLabel || '').replace(/\s+/g, ' ').trim();
    const targetEff = targetVariant.effort ? normalizeEffortValue(targetVariant.effort) : null;
    const isTargetOrch = /^orchestrator\b/i.test(targetLabel);
    const isCandOrch = /^orchestrator\b/i.test(cleanCand);
    if (isTargetOrch !== isCandOrch) return false;

    const stripDecor = (s) => s
      .replace(/\s+(?:new|beta|preview|recommended|unavailable)\b.*$/i, '')
      .replace(/[()（）]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

    const candCore = stripDecor(cleanCand);
    const lblCore = stripDecor(targetLabel);
    if (lblCore && candCore === lblCore) return true;
    if (targetProd && targetEff) {
      const joinedCore = stripDecor(`${targetProd} ${targetEff}`);
      if (candCore === joinedCore) return true;
      if (targetEff === 'Extra High' && candCore === stripDecor(`${targetProd} XHigh`)) return true;
      if (targetEff === 'XHigh' && candCore === stripDecor(`${targetProd} Extra High`)) return true;
    } else if (targetProd && candCore === stripDecor(targetProd)) {
      return true;
    }
    return false;
  }

  /**
   * 严格校验外部链接是否属于官方白名单（官方仓库或作者署名主页）
   */
  function formatApproxTokensShort(n) {
    const num = Number(n);
    if (!Number.isFinite(num) || num < 0) return null;
    if (num >= 1000000000) return `${(num / 1000000000).toFixed(2)}B`;
    if (num >= 1000000) return `${(num / 1000000).toFixed(num >= 10000000 ? 1 : 2)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(num >= 100000 ? 0 : 1)}K`;
    return String(Math.round(num));
  }

  function inferQuotaWindowDurationMs(windowKey, bucketId = '') {
    const k = String(windowKey || bucketId || '').toLowerCase();
    if (!k) return null;
    if (k === '5h' || k.includes('5hour') || k.includes('5_hour') || k.includes('five_hour') || k.includes('five-hour') || k.includes('fivehour')) return 5 * 3600000;
    if (k === 'weekly' || k === '7d' || k.includes('week')) return 7 * 86400000;
    if (k === 'daily' || k === '24h' || k === '1d' || k.includes('daily') || k.includes('24h') || k.includes('day')) return 24 * 3600000;
    return null;
  }

  const QUOTA_PACE_TIERS = {
    1: { tier: 1, tierKey: 'surplus', colorGroup: 'green', colorDark: '#22C55E', colorLight: '#16A34A' },
    2: { tier: 2, tierKey: 'balanced', colorGroup: 'green', colorDark: '#34D399', colorLight: '#10B981' },
    3: { tier: 3, tierKey: 'fast', colorGroup: 'amber', colorDark: '#F59E0B', colorLight: '#D97706' },
    4: { tier: 4, tierKey: 'overburn', colorGroup: 'red', colorDark: '#EF4444', colorLight: '#DC2626' }
  };

  /**
   * 评估单个限额窗口（5h / weekly）的消耗节奏与 20 格分段显示参数
   */
  function evaluateQuotaPace(bucket, nowMs = Date.now(), options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    if (!bucket || typeof bucket !== 'object') {
      return { available: false, reason: 'invalid_bucket' };
    }
    const status = String(opts.status ?? bucket.status ?? '').trim().toLowerCase();
    if (status === 'no_permission' || status === 'error' || status === 'unknown' || status === 'stale') {
      return { available: false, reason: status };
    }

    const rawFrac = bucket.remainingFraction;
    if (rawFrac === null || rawFrac === undefined || !Number.isFinite(Number(rawFrac))) {
      return { available: false, reason: 'missing_fraction' };
    }

    const windowKey = String(bucket.windowKey || '').trim().toLowerCase();
    const windowShort = String(bucket.windowShort || '').trim().toLowerCase();
    const bucketId = String(bucket.bucketId || '').trim().toLowerCase();
    const paceKey = windowKey || windowShort || bucketId;
    let windowDurationMs = null;
    if (
      paceKey === '5h'
      || paceKey.includes('5hour')
      || paceKey.includes('5_hour')
      || paceKey.includes('five_hour')
      || paceKey.includes('five-hour')
      || paceKey.includes('fivehour')
      || windowShort === '5h'
    ) {
      windowDurationMs = 5 * 3600 * 1000;
    } else if (
      paceKey === 'weekly'
      || paceKey === '7d'
      || paceKey === '7day'
      || paceKey.includes('week')
      || windowShort === '7d'
    ) {
      windowDurationMs = 7 * 24 * 3600 * 1000;
    }
    if (!windowDurationMs) {
      return { available: false, reason: 'unknown_window' };
    }

    const curNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    let resetAtMs = null;
    if (bucket.resetAtMs !== null && bucket.resetAtMs !== undefined && Number.isFinite(Number(bucket.resetAtMs))) {
      const rawReset = Number(bucket.resetAtMs);
      // 兼容 10 位 Unix 秒级重置时间戳，避免误判为已过期
      resetAtMs = (rawReset > 1e9 && rawReset < 1e11) ? (rawReset * 1000) : rawReset;
    } else if (typeof (bucket.resetTimeIso || bucket.resetTime || bucket.reset_time) === 'string') {
      const parsed = Date.parse(String(bucket.resetTimeIso || bucket.resetTime || bucket.reset_time));
      if (Number.isFinite(parsed)) resetAtMs = parsed;
    }

    if (!resetAtMs || bucket.hasResetTime === false) {
      return { available: false, reason: 'missing_reset_time' };
    }
    if (bucket.isResetPassed === true || resetAtMs <= curNow) {
      return { available: false, reason: 'reset_passed' };
    }

    const PACE_EPS = 1e-9;
    const quotaRemaining = Math.max(0, Math.min(1, Number(rawFrac)));
    const remainingTimeMs = Math.max(0, resetAtMs - curNow);
    const timeRemaining = Math.max(0, Math.min(1, remainingTimeMs / windowDurationMs));
    const delta = Math.max(-1, Math.min(1, quotaRemaining - timeRemaining));

    const totalBlocks = 20;
    const rawUnits = quotaRemaining * totalBlocks;
    const fullBlocks = Math.min(totalBlocks, Math.floor(rawUnits + PACE_EPS));
    const partialRaw = fullBlocks >= totalBlocks ? 0 : Math.max(0, rawUnits - fullBlocks);
    const partialBlockFrac = partialRaw < PACE_EPS ? 0 : Number(partialRaw.toFixed(6));
    const hasMinVisibleBlock = quotaRemaining > 0 && fullBlocks === 0 && partialBlockFrac > 0;
    const partialVisualOpacity = hasMinVisibleBlock && partialBlockFrac < 0.25 ? 0.25 : partialBlockFrac;

    const isExhausted = quotaRemaining === 0 || bucket.isExhausted === true;
    let tier = 1;
    if (isExhausted || delta < -0.40 - PACE_EPS || (quotaRemaining < 0.25 - PACE_EPS && delta < -0.20 - PACE_EPS)) {
      tier = 4;
    } else if (delta < -0.05 - PACE_EPS) {
      tier = 3;
    } else if (delta < 0.10 - PACE_EPS) {
      tier = 2;
    } else {
      tier = 1;
    }
    const tierMeta = QUOTA_PACE_TIERS[tier];

    const quotaPct = Number((quotaRemaining * 100).toFixed(1));
    const timePct = Math.round(timeRemaining * 100);
    const rawDeltaPct = delta * 100;
    const deltaPct = Math.abs(rawDeltaPct) < 0.05 ? 0 : Math.round(rawDeltaPct);
    const hasGap = delta < -1e-4;
    const gapLeftPct = Number((quotaRemaining * 100).toFixed(2));
    const gapWidthPct = hasGap ? Number(((timeRemaining - quotaRemaining) * 100).toFixed(2)) : 0;

    const elapsedFrac = 1 - timeRemaining;
    const usedFrac = 1 - quotaRemaining;
    let estRunoutMs = null;
    const hasEnoughObservation = elapsedFrac >= 0.05 || (usedFrac >= 0.15 && elapsedFrac >= 0.005);
    if (!isExhausted && hasEnoughObservation && usedFrac > 0 && quotaRemaining > 0) {
      const projected = Math.round((quotaRemaining / usedFrac) * elapsedFrac * windowDurationMs);
      if (Number.isFinite(projected) && projected > 0 && projected < remainingTimeMs) {
        estRunoutMs = projected;
      }
    }

    return {
      available: true,
      windowDurationMs,
      remainingTimeMs,
      quotaRemaining,
      timeRemaining,
      delta,
      quotaPct,
      timePct,
      deltaPct,
      totalBlocks,
      fullBlocks,
      partialBlockFrac,
      hasMinVisibleBlock,
      partialVisualOpacity,
      tier: tierMeta.tier,
      tierKey: tierMeta.tierKey,
      colorGroup: tierMeta.colorGroup,
      colorDark: tierMeta.colorDark,
      colorLight: tierMeta.colorLight,
      hasGap,
      gapLeftPct,
      gapWidthPct,
      isExhausted,
      estRunoutMs
    };
  }

  const QUOTA_CAL_TTL_MS = {
    '5h': 7 * 86400000,
    weekly: 21 * 86400000,
    daily: 14 * 86400000,
    default: 14 * 86400000
  };

  function computeBucketTokenEstimate(pool, bucket, options = {}) {
    const rawNowMs = (options.nowMs !== null && options.nowMs !== undefined && typeof options.nowMs !== 'boolean' && !(typeof options.nowMs === 'string' && !options.nowMs.trim()))
      ? Number(options.nowMs)
      : NaN;
    const nowMs = (Number.isFinite(rawNowMs) && rawNowMs > 0)
      ? (rawNowMs < 1e11 ? Math.round(rawNowMs * 1000) : Math.round(rawNowMs))
      : Date.now();
    const prev = options.calibrationEntry && typeof options.calibrationEntry === 'object'
      ? { ...options.calibrationEntry }
      : null;
    const events = Array.isArray(options.usageEvents) ? options.usageEvents : [];
    const rawCoverageStart = options.historyCoverageStartMs;
    const historyCoverageStartMs = (rawCoverageStart !== null && rawCoverageStart !== undefined && Number.isFinite(Number(rawCoverageStart)) && Number(rawCoverageStart) > 0)
      ? Number(rawCoverageStart)
      : null;
    const frac = (bucket && typeof bucket.remainingFraction === 'number' && Number.isFinite(bucket.remainingFraction))
      ? Math.max(0, Math.min(1, bucket.remainingFraction))
      : null;

    if (pool?.noPermission) {
      return {
        estRemainingTokens: null,
        estRemainingShort: null,
        estTotalTokens: null,
        estTotalShort: null,
        estSource: 'unavailable',
        estBasis: 'no_permission',
        isReliable: false,
        isStaleCalibration: false,
        invalidationReason: 'no_permission',
        hasFullCycleCoverage: false,
        mixedPoolModels: false,
        poolModelsUsed: [],
        tokenAccountingBasis: 'raw_input_cache_output',
        cycleInputTokens: 0,
        cycleCacheWriteTokens: 0,
        cycleCacheTokens: 0,
        cycleOutputTokens: 0,
        sampleCount: Number(prev?.sampleCount) || 0,
        cycleTokensUsed: 0,
        externalDivergence: false,
        nextCalibrationEntry: prev
      };
    }

    const accountScopeKey = options.accountScopeKey ? String(options.accountScopeKey).trim() : null;
    const poolModelKeys = new Set();
    const poolExactIds = new Set();
    if (Array.isArray(pool?.models)) {
      for (const m of pool.models) {
        const rawIds = [...(m.modelIds || []), ...(m.aliases || [])];
        for (const rawId of rawIds) {
          const clean = String(rawId || '').trim().toLowerCase();
          if (clean) {
            poolExactIds.add(clean);
            poolExactIds.add(clean.replace(/^model_/, ''));
          }
        }
        // Orchestrator (Argon/Carbon) 在新版服务端中划入 Gemini Models 共享池时，仅用精确 modelIds/aliases 匹配，避免反吞独立 Argon/Carbon 池用量
        const isCrossPoolDedicated = (
          (m.productKey === 'product:google:orchestrator-argon' && pool.poolKey !== 'shared_gemini_argon')
          || (m.productKey === 'product:google:orchestrator-carbon' && pool.poolKey !== 'shared_gemini_carbon')
        );
        if (!isCrossPoolDedicated) {
          for (const rawId of [...rawIds, m.productLabel]) {
            const pk = getModelPoolKey(rawId);
            if (pk && pk !== 'unknown') poolModelKeys.add(pk);
          }
        }
      }
    }
    const poolSharedKey = pool?.poolKey || null;
    const isEnterpriseSharedBucket = Boolean(bucket?.isEnterpriseShared || pool?.isEnterpriseShared);
    const normCalWinKey = normalizeQuotaCalibrationWindowKey(bucket?.windowKey, bucket?.bucketId);
    const rawWindowMs = inferQuotaWindowDurationMs(bucket?.windowKey, bucket?.bucketId);
    const windowMs = (rawWindowMs === null && isEnterpriseSharedBucket) ? (7 * 86400000) : rawWindowMs;
    const maxCalAgeMs = QUOTA_CAL_TTL_MS[normCalWinKey] || QUOTA_CAL_TTL_MS.default;
    let resetAtMs = null;
    if (bucket?.hasResetTime !== false) {
      if (bucket?.resetAtMs !== null && bucket?.resetAtMs !== undefined && Number.isFinite(Number(bucket.resetAtMs))) {
        const rawReset = Number(bucket.resetAtMs);
        resetAtMs = (rawReset > 1e9 && rawReset < 1e11) ? (rawReset * 1000) : rawReset;
      } else if (typeof (bucket?.resetTimeIso || bucket?.resetTime || bucket?.reset_time) === 'string') {
        const parsed = Date.parse(String(bucket.resetTimeIso || bucket.resetTime || bucket.reset_time));
        if (Number.isFinite(parsed) && parsed > 0) resetAtMs = parsed;
      }
    }
    const RESET_JITTER_TOLERANCE_MS = 60000;
    const isSameCycleReset = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= RESET_JITTER_TOLERANCE_MS;
    const prevResetMs = prev?.lastResetAtMs != null && Number.isFinite(Number(prev.lastResetAtMs))
      ? Number(prev.lastResetAtMs)
      : (prev?.lastResetTimeIso ? new Date(prev.lastResetTimeIso).getTime() : NaN);

    const resetShiftedForward = resetAtMs !== null && Number.isFinite(prevResetMs) && (resetAtMs - prevResetMs) > 600000;
    const jumpedUp = Boolean(prev && typeof prev.lastFraction === 'number' && frac !== null && (frac - prev.lastFraction) >= 0.04);
    const isNewCycle = Boolean(resetShiftedForward || jumpedUp);
    let resetObservedAt = Number(prev?.lastResetObservedAt) || 0;
    if (isNewCycle) {
      resetObservedAt = nowMs;
    }

    // 仅在存在重置时间且处于当前合理窗口内时推算理论周期起点；注意它本身不能证明本地覆盖全周期
    let cycleStartMs = null;
    if (resetAtMs !== null && windowMs !== null && !bucket?.isResetPassed && (resetAtMs - nowMs) <= windowMs + 300000) {
      cycleStartMs = resetAtMs - windowMs;
    }

    // 周期起点覆盖证明：要么本周期在本机监控期间发生过重置/满额基线观察，要么采集器明确给出了不晚于周期起点的历史记录时间
    const prevObservedFullSameCycle = Boolean(
      !isNewCycle &&
      prev?.observedCycleFromStart === true &&
      (resetAtMs === null || isSameCycleReset(Number(prev?.fullStartCycleResetMs), resetAtMs))
    );
    const currentObservedFull = Boolean(
      cycleStartMs !== null &&
      frac !== null &&
      ((isNewCycle && resetAtMs !== null) || (!prev && frac >= 0.98) || (prevObservedFullSameCycle))
    );
    const observedCycleFromStart = prevObservedFullSameCycle || currentObservedFull;
    const fullStartCycleResetMs = observedCycleFromStart ? (resetAtMs ?? prev?.fullStartCycleResetMs ?? null) : null;
    const withinHistoryRetention = cycleStartMs !== null && (nowMs - cycleStartMs) <= (8 * 86400000 + 300000);
    const hasCollectorCoverage = Boolean(
      cycleStartMs !== null &&
      withinHistoryRetention &&
      historyCoverageStartMs !== null &&
      historyCoverageStartMs <= cycleStartMs + 300000
    );
    const hasFullCycleCoverage = Boolean(cycleStartMs !== null && (observedCycleFromStart || hasCollectorCoverage));

    const effectiveStartMs = cycleStartMs !== null
      ? Math.max(cycleStartMs, resetObservedAt ? resetObservedAt - 60000 : 0)
      : (resetObservedAt ? resetObservedAt - 60000 : (windowMs !== null ? nowMs - windowMs : null));

    let cycleTokensUsed = 0;
    let cycleInputTokens = 0;
    let cycleCacheWriteTokens = 0;
    let cycleCacheTokens = 0;
    let cycleOutputTokens = 0;
    const poolModelsSet = new Set();
    const normAccountScopeKey = accountScopeKey ? accountScopeKey.toLowerCase() : null;
    if (effectiveStartMs !== null) {
      for (const ev of events) {
        if (!ev || typeof ev !== 'object') continue;
        if (ev.accountScopeKey && normAccountScopeKey && normAccountScopeKey !== 'anonymous' && String(ev.accountScopeKey).trim().toLowerCase() !== normAccountScopeKey) {
          continue;
        }
        const evExactId = String(ev.modelExactId || ev.modelId || '').trim().toLowerCase();
        const evExactStripped = evExactId.replace(/^model_/, '');
        const matchesExact = Boolean(evExactId && (poolExactIds.has(evExactId) || poolExactIds.has(evExactStripped)));
        const evShared = ev.sharedGroupKey || (ev.poolKey ? getSharedQuotaGroupKey(ev.poolKey) : null);
        const matchesPool = matchesExact || (poolSharedKey && (evShared === poolSharedKey || ev.poolKey === poolSharedKey)) || (ev.poolKey && poolModelKeys.has(ev.poolKey));
        if (!matchesPool) continue;
        const rawTsNum = Number(ev.ts ?? ev.timestampMs ?? ev.tsMs ?? ev.recordedAtMs ?? ev.timestamp);
        let ts = (Number.isFinite(rawTsNum) && rawTsNum > 0) ? (rawTsNum > 1e11 ? rawTsNum : rawTsNum * 1000) : NaN;
        if (!Number.isFinite(ts)) {
          const rawTsStr = ev.created_at || ev.createdAt || ev.recordedAt || '';
          if (rawTsStr) {
            const parsedTs = Date.parse(rawTsStr);
            if (Number.isFinite(parsedTs) && parsedTs > 0) ts = parsedTs;
          }
        }
        const inp = Math.max(0, Number(ev.inputTokens ?? ev.input_tokens ?? 0) || 0);
        const cacheWrite = Math.max(
          0,
          Number(
            ev.cacheCreationInputTokens
            ?? ev.cache_creation_input_tokens
            ?? ev.cache_creation_tokens
            ?? ev.cacheWriteTokens
            ?? ev.cacheCreationTokens
            ?? ev.cacheWrite
            ?? 0
          ) || 0
        );
        const cache = Math.max(0, Number(ev.cacheTokens ?? ev.cacheReadTokens ?? ev.cache_read_tokens ?? 0) || 0);
        const outp = Math.max(0, Number(ev.outputTokens ?? ev.output_tokens ?? 0) || 0);
        const sumParts = inp + cacheWrite + cache + outp;
        const rawTok = Number(ev.totalTokens ?? ev.tok);
        const tok = (Number.isFinite(rawTok) && rawTok > 0) ? Math.max(rawTok, sumParts) : sumParts;
        if (!Number.isFinite(ts) || !Number.isFinite(tok) || tok <= 0) continue;
        if (ts >= effectiveStartMs && ts <= nowMs + 60000) {
          cycleTokensUsed += tok;
          cycleInputTokens += inp;
          cycleCacheWriteTokens += cacheWrite;
          cycleCacheTokens += cache;
          cycleOutputTokens += outp;
          if (ev.poolKey && ev.poolKey !== 'unknown') poolModelsSet.add(String(ev.poolKey));
        }
      }
    }
    const mixedPoolModels = poolModelsSet.size > 1;
    const poolModelsUsed = Array.from(poolModelsSet);

    // 校验历史校准合法性与有效期（缺失 calibratedAt 视作旧版未知时效缓存并过期失效）
    const rawPriorTotal = (prev && Number.isFinite(Number(prev.calibratedTotalTokens)) && Number(prev.calibratedTotalTokens) >= 15000 && Number(prev.calibratedTotalTokens) <= 1e11)
      ? Number(prev.calibratedTotalTokens)
      : null;
    const rawCalAt = (prev && Number.isFinite(Number(prev.calibratedAt)) && Number(prev.calibratedAt) > 0)
      ? Number(prev.calibratedAt)
      : (prev && Number.isFinite(Number(prev.updatedAt)) && rawPriorTotal !== null && prev.schemaVersion >= 2 ? Number(prev.updatedAt) : null);
    const isCalibrationExpired = rawPriorTotal !== null && (rawCalAt === null || (nowMs - rawCalAt) > maxCalAgeMs);

    let calibratedTotal = (!isCalibrationExpired && rawPriorTotal !== null) ? rawPriorTotal : null;
    let calibratedAt = calibratedTotal !== null ? rawCalAt : null;
    let calibratedResetAtMs = calibratedTotal !== null ? (prev?.calibratedResetAtMs ?? null) : null;
    let sampleCount = calibratedTotal !== null ? (Number(prev?.sampleCount) || 0) : 0;
    let calSource = calibratedTotal !== null ? (prev?.source || null) : null;

    // 独立的先验历史基线：仅当先验校准是在另一个周期或通过增量/完整历史建立且未过期、未被污染时，才可用于异常降级参考
    const priorIndependentTotal = (calibratedTotal !== null && !prev?.externalDivergenceInCycle && calSource !== 'cycle')
      ? calibratedTotal
      : null;

    let externalDivergence = false;
    let divergenceInCycle = isNewCycle ? false : Boolean(prev?.externalDivergenceInCycle);
    let invalidationReason = isNewCycle ? null : (prev?.cycleInvalidationReason || null);
    let calibratedThisStep = false;

    if (frac === null) {
      if (isEnterpriseSharedBucket) {
        const isPaygMode = (bucket?.quotaModel || pool?.quotaModel) === 'payg_usage';
        const refModel = poolSharedKey === 'shared_3p_pool' ? 'claude-sonnet-5-5' : (poolSharedKey === 'shared_gemini_carbon' ? 'gemini-4-carbon' : 'gemini-4-hydrogen');
        const costEst = cycleTokensUsed > 0
          ? calculateReferenceModelCost({
            inputTokens: cycleInputTokens,
            cacheWriteTokens: cycleCacheWriteTokens,
            cacheTokens: cycleCacheTokens,
            outputTokens: cycleOutputTokens,
            totalTokens: cycleTokensUsed
          }, refModel)
          : null;
        return {
          estRemainingTokens: null,
          estRemainingShort: null,
          estTotalTokens: null,
          estTotalShort: null,
          estSource: isPaygMode ? 'enterprise_payg' : 'enterprise_shared',
          estBasis: 'enterprise_ledger',
          isReliable: true,
          isStaleCalibration: false,
          invalidationReason: null,
          hasFullCycleCoverage: true,
          mixedPoolModels,
          poolModelsUsed,
          tokenAccountingBasis: 'raw_input_cache_output',
          cycleInputTokens: Math.round(cycleInputTokens),
          cycleCacheWriteTokens: Math.round(cycleCacheWriteTokens),
          cycleCacheTokens: Math.round(cycleCacheTokens),
          cycleOutputTokens: Math.round(cycleOutputTokens),
          cycleCostUsd: costEst ? costEst.totalCostUSD : 0,
          sampleCount: cycleTokensUsed > 0 ? 1 : 0,
          cycleTokensUsed: Math.round(cycleTokensUsed),
          externalDivergence: false,
          nextCalibrationEntry: prev
        };
      }
      return {
        estRemainingTokens: null,
        estRemainingShort: null,
        estTotalTokens: calibratedTotal ? Math.round(calibratedTotal) : null,
        estTotalShort: calibratedTotal ? formatApproxTokensShort(calibratedTotal) : null,
        estSource: 'unknown',
        estBasis: 'fraction_missing',
        isReliable: false,
        isStaleCalibration: Boolean(calibratedTotal),
        invalidationReason: 'fraction_missing',
        hasFullCycleCoverage,
        mixedPoolModels,
        poolModelsUsed,
        tokenAccountingBasis: 'raw_input_cache_output',
        cycleInputTokens: Math.round(cycleInputTokens),
        cycleCacheWriteTokens: Math.round(cycleCacheWriteTokens),
        cycleCacheTokens: Math.round(cycleCacheTokens),
        cycleOutputTokens: Math.round(cycleOutputTokens),
        sampleCount,
        cycleTokensUsed: Math.round(cycleTokensUsed),
        externalDivergence: divergenceInCycle,
        nextCalibrationEntry: prev
      };
    }

    const historyLoaded = options.historyLoaded !== false;
    const prevAnchorTokensNum = (prev && typeof prev.anchorCycleTokens === 'number') ? prev.anchorCycleTokens : null;
    const isLegacyAccountingReset = Boolean(
      !isNewCycle &&
      historyLoaded &&
      prev &&
      prev.usageAccountingRev !== 2 &&
      (prev.externalDivergenceInCycle === true || (prevAnchorTokensNum !== null && prevAnchorTokensNum > 0 && cycleTokensUsed < prevAnchorTokensNum))
    );
    if (isLegacyAccountingReset) {
      divergenceInCycle = false;
      invalidationReason = null;
      if (calSource === 'cycle' || (prevAnchorTokensNum !== null && prevAnchorTokensNum > 0 && cycleTokensUsed < prevAnchorTokensNum)) {
        calibratedTotal = null;
        calibratedAt = null;
        calibratedResetAtMs = null;
        sampleCount = 0;
        calSource = null;
      }
    }

    let anchorFraction = (prev && typeof prev.anchorFraction === 'number' && !isNewCycle && !isLegacyAccountingReset)
      ? prev.anchorFraction
      : frac;
    let anchorCycleTokens = (prev && typeof prev.anchorCycleTokens === 'number' && !isNewCycle && !isLegacyAccountingReset)
      ? prev.anchorCycleTokens
      : cycleTokensUsed;

    // 同一周期内若余量微幅上浮（小于重置阈值），刷新高水位锚点
    if (frac > anchorFraction && (frac - anchorFraction) < 0.04 && !resetShiftedForward) {
      anchorFraction = frac;
      anchorCycleTokens = cycleTokensUsed;
    }

    // 当先前因轮询竞态（配额先降、本地历史滞后未到）误判 external_divergence 时，
    // 若未发生新一轮额外降幅且随后本地增量追平并吻合，自动自愈解除本周期锁定
    if (
      !isNewCycle &&
      historyLoaded &&
      divergenceInCycle &&
      invalidationReason === 'external_divergence' &&
      prev &&
      typeof prev.lastFraction === 'number' &&
      frac >= prev.lastFraction - 0.005 &&
      (anchorFraction - frac) >= 0.02 &&
      (cycleTokensUsed - anchorCycleTokens) >= 2000
    ) {
      const recoverTotal = (cycleTokensUsed - anchorCycleTokens) / (anchorFraction - frac);
      if (Number.isFinite(recoverTotal) && recoverTotal >= 15000 && recoverTotal <= 1e11 && (calibratedTotal === null || recoverTotal >= calibratedTotal * 0.25)) {
        divergenceInCycle = false;
        invalidationReason = null;
      }
    }

    const deltaF = anchorFraction - frac;
    const deltaTok = cycleTokensUsed - anchorCycleTokens;

    if (!divergenceInCycle) {
      // 方法 A（优先）：同周期相邻有效采样差值校准。要求余量降幅 >= 2% 且本机增耗 >= 2,000 Tokens
      if (deltaF >= 0.02 && deltaTok >= 2000) {
        const sampleTotal = deltaTok / deltaF;
        const outOfBounds = !Number.isFinite(sampleTotal) || sampleTotal < 15000 || sampleTotal > 1e11;
        const tooLowVsPrior = calibratedTotal !== null && sampleTotal < calibratedTotal * 0.25;
        const extremeHighNoise = calibratedTotal !== null && sampleTotal > calibratedTotal * 12;
        if (!outOfBounds && !tooLowVsPrior && !extremeHighNoise) {
          if (calibratedTotal !== null && sampleCount >= 1) {
            const clamped = Math.max(calibratedTotal * 0.35, Math.min(calibratedTotal * 3, sampleTotal));
            calibratedTotal = sampleCount >= 2 ? (calibratedTotal * 0.6 + clamped * 0.4) : (calibratedTotal * 0.4 + clamped * 0.6);
          } else {
            calibratedTotal = sampleTotal;
          }
          sampleCount += 1;
          calSource = 'delta';
          calibratedAt = nowMs;
          calibratedResetAtMs = resetAtMs;
          calibratedThisStep = true;
          invalidationReason = null;
          anchorFraction = frac;
          anchorCycleTokens = cycleTokensUsed;
        } else if (extremeHighNoise) {
          // 缓存命中率或轻权重模型导致的单次高倍率波动，仅跳过本次样本更新并推进锚点，不误判为他端漏采
          anchorFraction = frac;
          anchorCycleTokens = cycleTokensUsed;
        } else {
          externalDivergence = true;
          divergenceInCycle = true;
          invalidationReason = tooLowVsPrior ? 'external_divergence' : 'delta_out_of_bounds';
        }
      } else if ((deltaF >= 0.03 && deltaTok < 500) || (deltaF >= 0.15 && deltaTok < 2000)) {
        // 同周期可观测窗口内额度明显下降 (>=3% 且几乎零本地消耗，或 >=15% 且增量不足 2,000) -> 外部/他端消耗或漏采
        externalDivergence = true;
        divergenceInCycle = true;
        invalidationReason = 'external_divergence';
      }

      // 方法 B（次选）：必须同时具备周期起点覆盖证明 + 本机足量消耗 (>=3,000) + 无异常偏移，不单凭 resetAt - windowMs 强行反推
      const usedFrac = 1 - frac;
      if (usedFrac >= 0.03 && !externalDivergence && !divergenceInCycle) {
        if (hasFullCycleCoverage) {
          if (cycleTokensUsed >= 3000) {
            const cycleTotal = cycleTokensUsed / usedFrac;
            const outOfBounds = !Number.isFinite(cycleTotal) || cycleTotal < 15000 || cycleTotal > 1e11 || (usedFrac >= 0.1 && cycleTotal < 15000);
            const tooLowCycleVsPrior = calibratedTotal !== null && cycleTotal < calibratedTotal * 0.25;
            if (!outOfBounds && !tooLowCycleVsPrior) {
              if (calibratedTotal === null || calSource !== 'delta') {
                calibratedTotal = cycleTotal;
                calSource = 'cycle';
                calibratedAt = nowMs;
                calibratedResetAtMs = resetAtMs;
                calibratedThisStep = true;
                sampleCount = Math.max(sampleCount, 1);
              }
              invalidationReason = null;
            } else {
              externalDivergence = true;
              divergenceInCycle = true;
              invalidationReason = tooLowCycleVsPrior ? 'external_divergence' : 'cycle_out_of_bounds';
            }
          } else if ((usedFrac >= 0.05 && cycleTokensUsed < 500) || (usedFrac >= 0.15 && cycleTokensUsed < 2000)) {
            externalDivergence = true;
            divergenceInCycle = true;
            invalidationReason = 'external_divergence';
          }
        } else if (usedFrac >= 0.15 && cycleTokensUsed < 500) {
          // 首次或缺失周期起点覆盖时若周期已消耗 >= 15% 但本地几乎零消耗：本轮标识为缺样本/他端消耗拦截，
          // 但仅在已存在前置对比且确认同区段发生外耗时才锁死后续增量法 A（防止首次半周期接入后永久阻塞增量校准）
          externalDivergence = true;
          invalidationReason = 'external_divergence';
        }
      }
    } else {
      externalDivergence = true;
    }

    // 状态判定严格互斥：耗尽 -> 外部消耗/异常降级 -> 校准过期 -> 正常本周期/历史参考 -> 等待或覆盖不足
    const isCurrentCycleCalibrated = Boolean(
      calibratedTotal !== null &&
      !divergenceInCycle &&
      (calibratedThisStep || (calibratedResetAtMs !== null && resetAtMs !== null && isSameCycleReset(Number(calibratedResetAtMs), resetAtMs)))
    );
    const hasAnyInvalidation = Boolean(externalDivergence || divergenceInCycle);

    let estRemainingTokens = null;
    let estTotalTokensOut = calibratedTotal !== null ? Math.round(calibratedTotal) : null;
    let estSource = 'uncalibrated';
    let estBasis = 'waiting_samples';
    let isReliable = false;
    let isStaleCalibration = false;
    let finalReason = invalidationReason;

    if (frac === 0) {
      estRemainingTokens = 0;
      estSource = 'exhausted';
      estBasis = 'exhausted';
      isReliable = true;
      finalReason = null;
    } else if (hasAnyInvalidation) {
      // 检测到外部消耗或异常失真：不按正常有效校准展示；无独立有效历史基线时强制置空，存在时降级标为不可靠参考
      if (priorIndependentTotal !== null && !isCalibrationExpired) {
        estRemainingTokens = Math.max(0, Math.round(priorIndependentTotal * frac));
        estTotalTokensOut = Math.round(priorIndependentTotal);
        estSource = 'unreliable_cached';
        estBasis = 'stale_with_divergence';
        isReliable = false;
        isStaleCalibration = true;
        finalReason = finalReason || 'external_divergence';
      } else {
        estRemainingTokens = null;
        estTotalTokensOut = null;
        estSource = 'incomplete';
        estBasis = 'incomplete_samples';
        isReliable = false;
        isStaleCalibration = false;
        finalReason = finalReason || 'external_divergence';
      }
    } else if (isCalibrationExpired && calibratedTotal === null) {
      estRemainingTokens = null;
      estTotalTokensOut = null;
      estSource = 'expired';
      estBasis = 'calibration_expired';
      isReliable = false;
      isStaleCalibration = true;
      finalReason = 'calibration_expired';
    } else if (calibratedTotal !== null) {
      estRemainingTokens = Math.max(0, Math.round(calibratedTotal * frac));
      if (isCurrentCycleCalibrated && calSource === 'delta') {
        estSource = 'delta';
        estBasis = 'delta_calibrated';
        isReliable = true;
        finalReason = null;
        invalidationReason = null;
      } else if (isCurrentCycleCalibrated && calSource === 'cycle' && hasFullCycleCoverage) {
        estSource = 'cycle';
        estBasis = 'cycle_estimated';
        isReliable = true;
        finalReason = null;
        invalidationReason = null;
      } else {
        // 跨周期沿用未过期的历史校准且当期暂无新样本：保留数值但标记为非实时可靠的历史参考
        estSource = 'cached';
        estBasis = 'cached_calibration';
        isReliable = false;
        isStaleCalibration = true;
        finalReason = 'cross_cycle_unverified';
      }
    } else {
      estRemainingTokens = null;
      estSource = 'uncalibrated';
      estBasis = (!hasFullCycleCoverage && (1 - frac) >= 0.03) ? 'coverage_incomplete' : 'waiting_samples';
      isReliable = false;
    }

    const nextCalibrationEntry = {
      schemaVersion: 2,
      usageAccountingRev: 2,
      calibratedTotalTokens: calibratedTotal !== null ? Math.round(calibratedTotal) : null,
      calibratedAt: calibratedAt ?? null,
      calibratedResetAtMs: calibratedResetAtMs ?? null,
      sampleCount,
      source: calSource,
      lastFraction: frac,
      lastResetAtMs: resetAtMs,
      lastResetTimeIso: bucket?.resetTimeIso || null,
      lastResetObservedAt: resetObservedAt || null,
      observedCycleFromStart,
      fullStartCycleResetMs,
      externalDivergenceInCycle: divergenceInCycle,
      cycleInvalidationReason: invalidationReason,
      anchorFraction,
      anchorCycleTokens: Math.round(anchorCycleTokens),
      updatedAt: nowMs
    };

    return {
      estRemainingTokens,
      estRemainingShort: estRemainingTokens !== null ? formatApproxTokensShort(estRemainingTokens) : null,
      estTotalTokens: estTotalTokensOut,
      estTotalShort: estTotalTokensOut !== null ? formatApproxTokensShort(estTotalTokensOut) : null,
      estSource,
      estBasis,
      isReliable,
      isStaleCalibration,
      invalidationReason: finalReason || null,
      hasFullCycleCoverage,
      mixedPoolModels,
      poolModelsUsed,
      tokenAccountingBasis: 'raw_input_cache_output',
      cycleInputTokens: Math.round(cycleInputTokens),
      cycleCacheWriteTokens: Math.round(cycleCacheWriteTokens),
      cycleCacheTokens: Math.round(cycleCacheTokens),
      cycleOutputTokens: Math.round(cycleOutputTokens),
      sampleCount,
      cycleTokensUsed: Math.round(cycleTokensUsed),
      externalDivergence: hasAnyInvalidation,
      nextCalibrationEntry
    };
  }

  function normalizeQuotaCalibrationWindowKey(windowKey, bucketId = '') {
    const raw = String(windowKey || bucketId || 'primary').trim().toLowerCase();
    if (raw === '5h' || raw === 'five_hour' || raw === 'five-hour' || raw === '5hour' || raw === '5_hour' || raw.includes('5h') || raw.includes('five')) {
      return '5h';
    }
    if (raw === 'weekly' || raw === '7d' || raw.includes('week') || raw.includes('7d')) {
      return 'weekly';
    }
    if (raw === 'daily' || raw === '24h' || raw.includes('day')) {
      return 'daily';
    }
    return raw || 'primary';
  }

  function applyQuotaTokenEstimates(snapshot, options = {}) {
    if (!snapshot || !Array.isArray(snapshot.pools)) {
      return { snapshot, nextCalibrationMap: { ...(options.calibrationMap || {}) } };
    }
    const scopeKey = options.accountScopeKey || snapshot.accountScopeKey || 'anonymous';
    const prevMap = (options.calibrationMap && typeof options.calibrationMap === 'object') ? options.calibrationMap : {};
    const nextCalibrationMap = { ...prevMap };
    const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : (snapshot.fetchedAtMs || Date.now());
    const usageEvents = Array.isArray(options.usageEvents) ? options.usageEvents : [];
    const historyCoverageStartMs = options.historyCoverageStartMs ?? null;

    const nextPools = snapshot.pools.map(pool => {
      if (!pool || !Array.isArray(pool.buckets)) return pool;
      const nextBuckets = pool.buckets.map(bucket => {
        const rawWinKey = bucket.windowKey || bucket.bucketId || 'primary';
        const normWinKey = normalizeQuotaCalibrationWindowKey(bucket.windowKey, bucket.bucketId);
        const entryKey = `${scopeKey}::${pool.poolKey}::${normWinKey}`;
        let priorEntry = prevMap[entryKey] || null;
        if (!priorEntry) {
          const aliasList = normWinKey === '5h'
            ? [rawWinKey, 'five_hour', 'five-hour', '5hour', '5_hour']
            : (normWinKey === 'weekly' ? [rawWinKey, '7d', 'weekly'] : [rawWinKey]);
          for (const ak of aliasList) {
            if (!ak || ak === normWinKey) continue;
            const cand = prevMap[`${scopeKey}::${pool.poolKey}::${ak}`];
            if (cand && typeof cand === 'object') {
              priorEntry = cand;
              break;
            }
          }
        }
        const est = computeBucketTokenEstimate(pool, bucket, {
          nowMs,
          accountScopeKey: scopeKey,
          usageEvents,
          historyCoverageStartMs,
          historyLoaded: options.historyLoaded,
          calibrationEntry: priorEntry
        });
        if (est.nextCalibrationEntry) {
          nextCalibrationMap[entryKey] = est.nextCalibrationEntry;
        }
        return {
          ...bucket,
          tokenEstimate: {
            estRemainingTokens: est.estRemainingTokens,
            estRemainingShort: est.estRemainingShort,
            estTotalTokens: est.estTotalTokens,
            estTotalShort: est.estTotalShort,
            estSource: est.estSource,
            estBasis: est.estBasis,
            isReliable: est.isReliable,
            isStaleCalibration: est.isStaleCalibration,
            invalidationReason: est.invalidationReason,
            hasFullCycleCoverage: est.hasFullCycleCoverage,
            mixedPoolModels: est.mixedPoolModels,
            poolModelsUsed: est.poolModelsUsed,
            tokenAccountingBasis: est.tokenAccountingBasis,
            cycleInputTokens: est.cycleInputTokens,
            cycleCacheWriteTokens: est.cycleCacheWriteTokens || 0,
            cycleCacheTokens: est.cycleCacheTokens,
            cycleOutputTokens: est.cycleOutputTokens,
            cycleCostUsd: est.cycleCostUsd ?? null,
            sampleCount: est.sampleCount,
            cycleTokensUsed: est.cycleTokensUsed,
            externalDivergence: est.externalDivergence
          }
        };
      });
      const nextPrimaryBucket = pool.primaryBucket
        ? (nextBuckets.find(b => b.bucketId === pool.primaryBucket.bucketId) || nextBuckets[0] || pool.primaryBucket)
        : (nextBuckets[0] || null);
      return {
        ...pool,
        buckets: nextBuckets,
        primaryBucket: nextPrimaryBucket,
        tokenEstimate: nextPrimaryBucket?.tokenEstimate || null
      };
    });

    return {
      snapshot: {
        ...snapshot,
        pools: nextPools
      },
      nextCalibrationMap
    };
  }

  /**
   * 基于单账号真实本地历史消耗斜率（delta_tokens / delta_consumed_fraction）倒推满池容量与剩余可用 Token / API 价值。
   * - 严格单账号隔离，绝不读取 planTierOverride / tierCode / multiplier，彻底杜绝因手选参考档位把 5x 账号误算成 20x；
   * - 多区间样本（>=3 组）采用中位数比值离群过滤 + 按消费降幅加权斜率估计，抵御跨设备并发与采样滞后尖峰；
   * - 优先采用高精度浮点 remainingFraction（而非四舍五入后的整数百分比），消除小降幅区间的舍入放大误差。
   */
  function estimateQuotaCapacityFromLedgerSamples(options = {}) {
    const scopeKey = String(options.accountScopeKey || '').trim().toLowerCase();
    const poolKey = String(options.poolKey || '').trim();
    const normalizeSampleWindowKey = (rawVal) => {
      const k = String(rawVal || 'primary').trim().toLowerCase();
      if (k === '5h' || k === 'five_hour' || k === 'five-hour' || k === '5hour' || k === '5_hour' || k.endsWith(':5h')) return '5h';
      if (k === 'weekly' || k === '7d' || k.endsWith(':7d') || k.endsWith(':weekly')) return 'weekly';
      return 'primary';
    };
    const normWin = normalizeSampleWindowKey(options.windowKey || 'primary');

    const rawFrac = options.remainingFraction;
    const rawPct = options.remainingPct;
    let frac = null;
    if (rawFrac !== null && rawFrac !== undefined && Number.isFinite(Number(rawFrac))) {
      frac = Math.max(0, Math.min(1, Number(rawFrac)));
    } else if (rawPct !== null && rawPct !== undefined && Number.isFinite(Number(rawPct))) {
      frac = Math.max(0, Math.min(1, Number(rawPct) / 100));
    }

    const avgUsdPerM = Number(options.avgUsdPerMillionTokens);
    const hasAvgPrice = Number.isFinite(avgUsdPerM) && avgUsdPerM > 0;
    const assumedReset = Boolean(options.assumedReset);

    const makeEmpty = (source, reason = null) => ({
      estTotalTokens: null,
      estRemainingTokens: source === 'exhausted' ? 0 : null,
      estTotalApiUsd: null,
      estRemainingApiUsd: source === 'exhausted' ? 0 : null,
      slopeTokensPerPct: null,
      sampleCount: 0,
      outlierCount: 0,
      confidence: source === 'exhausted' ? 'high' : 'none',
      source,
      reason
    });

    if (frac === null) {
      const entCheck = classifyEnterpriseOrTeamPlan({
        tierSpecKey: options.tierSpecKey,
        tierKey: options.tierKey,
        tierName: options.tierName
      });
      const isEntMode = Boolean(options.isEnterpriseShared || options.quotaModel === 'enterprise_shared' || options.quotaModel === 'payg_usage' || entCheck.isEnterpriseOrTeam);
      if (isEntMode) {
        const isPaygMode = options.quotaModel === 'payg_usage' || entCheck.isPayg;
        const poolWin = (options.poolWindowUsage && typeof options.poolWindowUsage === 'object') ? options.poolWindowUsage : null;
        const usedTok = Number.isFinite(Number(poolWin?.windowLedgerTokens)) ? Math.max(0, Math.round(Number(poolWin.windowLedgerTokens))) : 0;
        const usedUsd = Number.isFinite(Number(poolWin?.windowCostUsd))
          ? Math.max(0, Number(Number(poolWin.windowCostUsd).toFixed(2)))
          : (hasAvgPrice && usedTok > 0 ? Number(((usedTok / 1e6) * avgUsdPerM).toFixed(2)) : 0);
        return {
          estTotalTokens: null,
          estRemainingTokens: null,
          estTotalApiUsd: null,
          estRemainingApiUsd: null,
          usedWindowTokens: usedTok,
          usedWindowApiUsd: usedUsd,
          slopeTokensPerPct: null,
          sampleCount: usedTok > 0 ? 1 : 0,
          outlierCount: 0,
          confidence: usedTok > 0 ? 'high' : 'none',
          source: isPaygMode ? 'enterprise_payg' : 'enterprise_shared',
          quotaModel: isPaygMode ? 'payg_usage' : 'enterprise_shared',
          reason: isPaygMode ? 'enterprise_payg_ledger' : 'enterprise_shared_pool'
        };
      }
      return makeEmpty('unavailable', 'missing_fraction');
    }
    const isExhaustedFrac = frac <= 0 && !assumedReset;

    const finalize = (totalTokens, source, sampleCount, outlierCount, explicitTotUsd = null) => {
      const safeTot = Math.round(totalTokens);
      const safeRem = isExhaustedFrac ? 0 : Math.max(0, Math.round(safeTot * frac));
      const totUsd = (explicitTotUsd !== null && Number.isFinite(Number(explicitTotUsd)) && Number(explicitTotUsd) > 0)
        ? Number(explicitTotUsd)
        : (hasAvgPrice ? (safeTot / 1e6) * avgUsdPerM : null);
      const remUsd = isExhaustedFrac ? 0 : (totUsd !== null ? totUsd * frac : null);
      const confidence = isExhaustedFrac
        ? 'high'
        : (sampleCount >= 3 ? 'high' : (sampleCount >= 2 ? 'medium' : 'low'));
      return {
        estTotalTokens: safeTot,
        estRemainingTokens: safeRem,
        estTotalApiUsd: totUsd !== null ? Number(totUsd.toFixed(2)) : null,
        estRemainingApiUsd: remUsd !== null ? Number(remUsd.toFixed(2)) : null,
        slopeTokensPerPct: Number((safeTot / 100).toFixed(1)),
        sampleCount,
        outlierCount,
        confidence,
        source: isExhaustedFrac ? 'exhausted' : source,
        ...(isExhaustedFrac ? { capacitySource: source } : {}),
        reason: isExhaustedFrac ? 'quota_exhausted' : null
      };
    };

    // 1. 优先复用本桶已验证的实测校准结果（严禁 unreliable_cached 与 tier_ref）
    const bEst = options.bucketTokenEstimate;
    if (!assumedReset && bEst && typeof bEst === 'object'
      && Number.isFinite(Number(bEst.estTotalTokens))
      && Number(bEst.estTotalTokens) >= 15000 && Number(bEst.estTotalTokens) <= 1e11
      && bEst.estSource !== 'unreliable_cached' && bEst.estSource !== 'tier_ref') {
      return finalize(Number(bEst.estTotalTokens), bEst.estSource || 'calibrated', Number(bEst.sampleCount) || 1, 0, null);
    }

    // 2. 从本账号连续无断点历史对照区间（quotaIntervals，含 bucketDeltas 子窗口）做抗离群稳健斜率回归
    const rawIntervals = Array.isArray(options.quotaIntervals) ? options.quotaIntervals : [];
    const slopeSamples = [];
    for (const iv of rawIntervals) {
      if (!iv || typeof iv !== 'object') continue;
      if (iv.isReliableContinuous === false || iv.hasSamplingGap === true || iv.splitReason) continue;
      const ivScope = String(iv.accountScopeKey || iv.email || '').trim().toLowerCase();
      if (scopeKey && ivScope && ivScope !== scopeKey) continue;
      if (poolKey && iv.poolKey && String(iv.poolKey).trim() !== poolKey) continue;
      const ivTokens = Number(iv.totalTokens);
      if (!Number.isFinite(ivTokens) || ivTokens < 2000) continue;

      let dropFrac = null;
      let matchedBd = null;
      if (iv.bucketDeltas && typeof iv.bucketDeltas === 'object') {
        if (iv.bucketDeltas[normWin] && typeof iv.bucketDeltas[normWin] === 'object') {
          matchedBd = iv.bucketDeltas[normWin];
        } else if (normWin === '5h' || normWin === 'weekly') {
          for (const [bkKey, bdVal] of Object.entries(iv.bucketDeltas)) {
            if (bdVal && typeof bdVal === 'object' && normalizeSampleWindowKey(bkKey) === normWin) {
              matchedBd = bdVal;
              break;
            }
          }
        }
      }
      if (matchedBd) {
        if (matchedBd.resetDetected) continue;
        const isValidFrac = (v) => v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
        if (isValidFrac(matchedBd.startRemainingFraction) && isValidFrac(matchedBd.endRemainingFraction)) {
          dropFrac = Number(matchedBd.startRemainingFraction) - Number(matchedBd.endRemainingFraction);
        } else if (isValidFrac(matchedBd.deltaPp)) {
          dropFrac = -Number(matchedBd.deltaPp) / 100;
        }
      } else {
        const ivWin = normalizeSampleWindowKey(iv.windowKey || iv.windowShort || 'primary');
        if (ivWin !== normWin && !(normWin === 'primary' && (ivWin === '5h' || ivWin === 'weekly'))) continue;
        const dropPp = -Number(iv.deltaPp);
        if (Number.isFinite(dropPp)) dropFrac = dropPp / 100;
      }

      if (!Number.isFinite(dropFrac) || dropFrac < 0.02 || dropFrac > 1.0) continue;
      const impliedTotal = ivTokens / dropFrac;
      if (!Number.isFinite(impliedTotal) || impliedTotal < 15000 || impliedTotal > 1e11) continue;
      const safeCostUsd = Number.isFinite(Number(iv.costUsd)) && Number(iv.costUsd) > 0 ? Number(iv.costUsd) : 0;
      slopeSamples.push({ tokens: ivTokens, dropFrac, impliedTotal, costUsd: safeCostUsd });
    }

    if (slopeSamples.length > 0) {
      let inliers = slopeSamples;
      let outlierCount = 0;
      if (slopeSamples.length >= 3) {
        const sortedImplied = slopeSamples.map(s => s.impliedTotal).sort((a, b) => a - b);
        const mid = Math.floor(sortedImplied.length / 2);
        const med = sortedImplied.length % 2 === 1
          ? sortedImplied[mid]
          : (sortedImplied[mid - 1] + sortedImplied[mid]) / 2;
        const filtered = slopeSamples.filter(s => s.impliedTotal >= med / 3.5 && s.impliedTotal <= med * 3.5);
        if (filtered.length > 0) {
          outlierCount = slopeSamples.length - filtered.length;
          inliers = filtered;
        }
      }
      let sumTok = 0;
      let sumDrop = 0;
      let sumCost = 0;
      let sumCostDrop = 0;
      for (const s of inliers) {
        sumTok += s.tokens;
        sumDrop += s.dropFrac;
        if (s.costUsd > 0) {
          sumCost += s.costUsd;
          sumCostDrop += s.dropFrac;
        }
      }
      if (sumDrop >= 0.02 && sumTok >= 2000) {
        const estTotal = sumTok / sumDrop;
        // 仅用实际记录了 costUsd 的区间降幅作为分母，避免历史无价老区间稀释分母导致满池 API 美元价值被成倍低估
        const estTotUsd = (sumCost > 0 && sumCostDrop >= 0.02) ? (sumCost / sumCostDrop) : null;
        return finalize(estTotal, 'history_interval', inliers.length, outlierCount, estTotUsd);
      }
    }

    // 3. 回退到本周期真实账本窗口直算（需真实消耗 >= 2% 且本机消耗 >= 5,000 Token；含已耗尽 0% 临界态）
    const usedFrac = 1 - frac;
    const poolWin = options.poolWindowUsage && typeof options.poolWindowUsage === 'object' ? options.poolWindowUsage : null;
    if (!assumedReset && frac >= 0 && usedFrac >= 0.02 && poolWin) {
      const winTok = Number(poolWin.windowLedgerTokens);
      const winUsd = Number(poolWin.windowCostUsd);
      if (Number.isFinite(winTok) && winTok >= 5000) {
        const estTotWin = winTok / usedFrac;
        if (Number.isFinite(estTotWin) && estTotWin >= 15000 && estTotWin <= 1e11) {
          const estTotUsdWin = (Number.isFinite(winUsd) && winUsd > 0) ? (winUsd / usedFrac) : null;
          return finalize(estTotWin, 'window_ledger', 1, 0, estTotUsdWin);
        }
      }
    }

    if (isExhaustedFrac) return makeEmpty('exhausted', 'quota_exhausted');
    return makeEmpty('uncalibrated', 'awaiting_local_usage');
  }

  function isValidExternalUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== 'https:') return false;
      if (u.hostname === 'github.com') {
        const pathname = u.pathname.replace(/\/+$/, '');
        const allowedRepoPrefixes = [
          '/elvisc06/antigravity-context-viewer',
          '/elviscjn-cjn/antigravity-context-viewer'
        ];
        return (
          allowedRepoPrefixes.some(repoPrefix => pathname === repoPrefix || pathname.startsWith(repoPrefix + '/'))
          || pathname === '/login/device'
        );
      }
      if (u.hostname === 'x.com') {
        const pathname = u.pathname.replace(/\/+$/, '');
        if (pathname === '/nan_elvis' || pathname.startsWith('/nan_elvis/')) {
          return true;
        }
        if (pathname === '/intent/tweet') {
          const textParam = String(u.searchParams.get('text') || '');
          return /@nan_elvis\b/i.test(textParam);
        }
        return false;
      }
      if (u.hostname === 'linux.do') {
        const pathname = u.pathname.replace(/\/+$/, '');
        return (
          pathname === '/t/topic/3117832' ||
          pathname === '/t/3117832' ||
          pathname.startsWith('/t/topic/3117832/') ||
          pathname === '/u/23375/summary' ||
          pathname === '/u/23375'
        );
      }
      if (u.hostname === 'agy-harness-hook-tricks.pages.dev' || u.hostname === 'agy-rehydrate.pages.dev') {
        const pathname = u.pathname.replace(/\/+$/, '');
        return pathname === '';
      }
      if (u.hostname === 'antigravity.google') {
        const pathname = u.pathname.replace(/\/+$/, '');
        return pathname === '/support' || pathname.startsWith('/support/');
      }
      return false;
    } catch {
      return false;
    }
  }

  const UNATTRIBUTED_MODEL_KEY = '__unattributed__';
  const MODEL_PRODUCT_DISPLAY_NAMES = {
    'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
    'gemini-4-argon': 'Gemini 4 Argon',
    'gemini-4-carbon': 'Gemini 4 Carbon',
    'orchestrator': 'Orchestrator',
    'gemini-3.8-flash': 'Gemini 3.8 Flash',
    'gemini-3.1-pro-preview': 'Gemini 3.1 Pro',
    'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
    'gemini-2.5-pro': 'Gemini 2.5 Pro',
    'claude-opus-5-5': 'Claude Opus 5.5',
    'claude-sonnet-5-5': 'Claude Sonnet 5.5',
    'gpt-oss-120b': 'GPT-OSS 120B'
  };
  const MODEL_FIXED_COLORS_DARK = {
    'gemini-4-hydrogen': '#a78bfa',
    'gemini-4-argon': '#6366f1',
    'gemini-3.8-flash': '#38bdf8',
    'gemini-4-carbon': '#e879f9',
    'orchestrator': '#f472b6',
    'claude-opus-5-5': '#f59e0b',
    'claude-sonnet-5-5': '#fbbf24',
    'gpt-oss-120b': '#10b981',
    'gemini-3.1-pro-preview': '#818cf8',
    'gemini-3.5-flash-lite': '#2dd4bf',
    'gemini-2.5-pro': '#8b5cf6',
    [UNATTRIBUTED_MODEL_KEY]: 'rgba(161, 161, 170, 0.28)'
  };
  const MODEL_FIXED_COLORS_LIGHT = {
    'gemini-4-hydrogen': '#7c3aed',
    'gemini-4-argon': '#4f46e5',
    'gemini-3.8-flash': '#0284c7',
    'gemini-4-carbon': '#c026d3',
    'orchestrator': '#db2777',
    'claude-opus-5-5': '#d97706',
    'claude-sonnet-5-5': '#b45309',
    'gpt-oss-120b': '#059669',
    'gemini-3.1-pro-preview': '#4338ca',
    'gemini-3.5-flash-lite': '#0d9488',
    'gemini-2.5-pro': '#6d28d9',
    [UNATTRIBUTED_MODEL_KEY]: 'rgba(113, 113, 122, 0.24)'
  };
  const MODEL_FALLBACK_PALETTE_DARK = ['#a78bfa', '#38bdf8', '#6366f1', '#2dd4bf', '#f59e0b', '#e879f9', '#10b981', '#f472b6'];
  const MODEL_FALLBACK_PALETTE_LIGHT = ['#7c3aed', '#0284c7', '#4f46e5', '#0d9488', '#d97706', '#c026d3', '#059669', '#db2777'];
  function isOpaqueModelToken(raw) {
    const s = String(raw || '').trim();
    if (!s) return true;
    if (/^(?:model_placeholder_|placeholder[-_]|model_)/i.test(s)) return true;
    return !/[A-Z\s()]/.test(s);
  }

  function lookupModelDisplayLabel(call, cascadeModelConfigs = [], availableModelDetails = null) {
    const rawCandidates = [
      call?.modelExactId,
      call?.modelOrAlias?.model,
      call?.modelId,
      call?.chatModel?.modelId,
      call?.modelRaw,
      call?.model
    ].filter(v => typeof v === 'string' && v.trim());

    const candKeySet = new Set();
    for (const rc of rawCandidates) {
      for (const k of buildLookupKeysForModel(rc)) candKeySet.add(k);
    }
    if (candKeySet.size === 0) return '';

    if (Array.isArray(cascadeModelConfigs)) {
      for (const cfg of cascadeModelConfigs) {
        if (!cfg || typeof cfg !== 'object') continue;
        const lbl = String(cfg.label || cfg.displayName || '').trim();
        if (!lbl || isOpaqueModelToken(lbl)) continue;
        const cfgKeys = [
          ...buildLookupKeysForModel(cfg.modelId),
          ...buildLookupKeysForModel(cfg.modelOrAlias?.model),
          ...buildLookupKeysForModel(cfg.model)
        ];
        if (cfgKeys.some(k => candKeySet.has(k))) return lbl;
      }
    }

    if (availableModelDetails && typeof availableModelDetails === 'object') {
      for (const ck of candKeySet) {
        const direct = availableModelDetails[ck];
        const directName = String(direct?.displayName || direct?.label || '').trim();
        if (directName && !isOpaqueModelToken(directName)) return directName;
      }
      for (const [aKey, detail] of Object.entries(availableModelDetails)) {
        if (!detail || typeof detail !== 'object') continue;
        const dName = String(detail.displayName || detail.label || '').trim();
        if (!dName || isOpaqueModelToken(dName)) continue;
        const dKeys = [
          ...buildLookupKeysForModel(aKey),
          ...buildLookupKeysForModel(detail.modelId),
          ...buildLookupKeysForModel(detail.normalizedId)
        ];
        if (dKeys.some(k => candKeySet.has(k))) return dName;
      }
    }

    for (const ck of candKeySet) {
      if (MODEL_USAGE_ID_FALLBACK_LABELS[ck]) return MODEL_USAGE_ID_FALLBACK_LABELS[ck];
    }
    return '';
  }

  const UNKNOWN_MODEL_SENTINEL_RE = /^(?:unknown|未知|未知模型|none|null|undefined|unattributed|__unattributed__)$/i;
  const RAW_MODEL_BUCKET_PREFIX = 'raw_id__';
  const RAW_PLACEHOLDER_ID_RE = /^(?:model_placeholder_|placeholder[-_])[a-z0-9_.-]+$/i;

  function extractRawUnknownModelId(key, meta = null) {
    const fromMeta = String(meta?.rawPlaceholderId || '').trim();
    if (fromMeta) return fromMeta;
    const k = String(key || '').trim();
    if (k.startsWith(RAW_MODEL_BUCKET_PREFIX)) return k.slice(RAW_MODEL_BUCKET_PREFIX.length);
    return '';
  }

  function resolveModelUsageBucket(call, cascadeModelConfigs = [], availableModelDetails = null) {
    if (!call || typeof call !== 'object') {
      return { modelKey: UNATTRIBUTED_MODEL_KEY, modelLabel: null, variantKey: UNATTRIBUTED_MODEL_KEY, variantLabel: null, isAttributed: false };
    }
    const rawPlaceholderField = String(call.rawPlaceholderId || '').trim();
    let rawStr = String(call.model || call.modelLabel || call.modelExactId || call.modelId || '').trim();
    if ((!rawStr || UNKNOWN_MODEL_SENTINEL_RE.test(rawStr)) && rawPlaceholderField && !UNKNOWN_MODEL_SENTINEL_RE.test(rawPlaceholderField)) {
      rawStr = rawPlaceholderField;
    }
    if (!rawStr || UNKNOWN_MODEL_SENTINEL_RE.test(rawStr)) {
      return { modelKey: UNATTRIBUTED_MODEL_KEY, modelLabel: null, variantKey: UNATTRIBUTED_MODEL_KEY, variantLabel: null, isAttributed: false };
    }
    const resolvedStable = resolveStableModelId(call, cascadeModelConfigs);
    const dynamicOrFallbackLabel = lookupModelDisplayLabel(
      { ...call, modelExactId: call.modelExactId || resolvedStable },
      cascadeModelConfigs,
      availableModelDetails
    );
    const explicitHumanLabel = (call.modelLabel && !isOpaqueModelToken(call.modelLabel) && !UNKNOWN_MODEL_SENTINEL_RE.test(call.modelLabel))
      ? String(call.modelLabel).trim()
      : (call.chatModel?.modelDisplayName && !isOpaqueModelToken(call.chatModel.modelDisplayName) && !UNKNOWN_MODEL_SENTINEL_RE.test(call.chatModel.modelDisplayName))
        ? String(call.chatModel.modelDisplayName).trim()
        : '';
    const effectiveLabel = dynamicOrFallbackLabel || explicitHumanLabel || (!isOpaqueModelToken(rawStr) ? rawStr : '');
    const probeText = `${effectiveLabel} ${rawStr} ${resolvedStable || ''}`.trim();
    const probeLower = probeText.toLowerCase();

    // Orchestrator 与 Worker 子模型专用归属：
    // - gemini-flash-worker-agy / M669 / Gemini 4 Hydrogen (Orchestrator) 归入 Gemini 4 Hydrogen，档位标为 (Orchestrator)
    // - Orchestrator (Carbon / Argon / Neon) 归入独立 Orchestrator 模型家族，按档位展开 Carbon / Argon / Neon
    if (
      probeLower.includes('worker-agy') ||
      /\bm669\b/.test(probeLower) ||
      (probeLower.includes('hydrogen') && probeLower.includes('orchestrator'))
    ) {
      return {
        modelKey: 'gemini-4-hydrogen',
        modelLabel: 'Gemini 4 Hydrogen',
        variantKey: 'gemini-4-hydrogen:orchestrator',
        variantLabel: 'Gemini 4 Hydrogen (Orchestrator)',
        isAttributed: true
      };
    }

    if (
      probeLower.includes('orchestrator') ||
      /\b(?:model_placeholder_|placeholder[-_])?m(?:667|668|681|537)\b/.test(probeLower)
    ) {
      let tier = null;
      let tierLabel = null;
      const lblLower = effectiveLabel.toLowerCase();
      if (lblLower.includes('carbon') || probeLower.includes('carbon') || /\b(?:model_placeholder_|placeholder[-_])?m(?:667|670)\b/.test(probeLower)) {
        tier = 'carbon';
        tierLabel = 'Orchestrator (Carbon)';
      } else if (lblLower.includes('argon') || probeLower.includes('argon') || /\b(?:model_placeholder_|placeholder[-_])?m(?:668|681)\b/.test(probeLower)) {
        tier = 'argon';
        tierLabel = 'Orchestrator (Argon)';
      } else if (lblLower.includes('neon') || probeLower.includes('neon') || /\b(?:model_placeholder_|placeholder[-_])?m537\b/.test(probeLower)) {
        tier = 'neon';
        tierLabel = 'Orchestrator (Neon)';
      }
      return {
        modelKey: 'orchestrator',
        modelLabel: 'Orchestrator',
        variantKey: tier ? `orchestrator:${tier}` : 'orchestrator',
        variantLabel: tierLabel || 'Orchestrator',
        isAttributed: true
      };
    }

    let modelKey = (effectiveLabel ? normalizeModelId(effectiveLabel) : null) || normalizeModelId(rawStr) || normalizeModelId(probeText);
    if (!modelKey && probeLower.includes('gpt-oss')) {
      modelKey = 'gpt-oss-120b';
    }
    const rawPlaceholderCandidate = [rawPlaceholderField, rawStr, call.modelExactId, call.modelId, resolvedStable]
      .map(v => String(v || '').trim())
      .find(v => RAW_PLACEHOLDER_ID_RE.test(v)) || '';
    const isUnmappedPlaceholderRaw = Boolean(rawPlaceholderCandidate) && !effectiveLabel && !modelKey;
    if (isUnmappedPlaceholderRaw) {
      const bucketKey = `${RAW_MODEL_BUCKET_PREFIX}${rawPlaceholderCandidate.toUpperCase()}`;
      const displayLabel = `未知模型 (${rawPlaceholderCandidate})`;
      return {
        modelKey: bucketKey,
        modelLabel: displayLabel,
        variantKey: bucketKey,
        variantLabel: displayLabel,
        isAttributed: true,
        isUnknownRawId: true,
        rawPlaceholderId: rawPlaceholderCandidate
      };
    }
    const prod = groupModelProduct({
      modelId: resolvedStable || call.modelExactId || call.modelId || rawStr,
      label: effectiveLabel,
      effort: call.effort
    });
    if (!modelKey) {
      const slug = String(prod.productLabel || effectiveLabel || resolvedStable || rawStr)
        .toLowerCase()
        .replace(/^model_/, '')
        .replace(/[^a-z0-9.\u4e00-\u9fa5]+/g, '-')
        .replace(/^-+|-+$/g, '');
      modelKey = slug || UNATTRIBUTED_MODEL_KEY;
    }
    if (modelKey === UNATTRIBUTED_MODEL_KEY) {
      return { modelKey: UNATTRIBUTED_MODEL_KEY, modelLabel: null, variantKey: UNATTRIBUTED_MODEL_KEY, variantLabel: null, isAttributed: false };
    }
    const modelLabel = MODEL_PRODUCT_DISPLAY_NAMES[modelKey] || prod.productLabel || modelKey;
    let effort = prod.effort || null;
    if (!effort) {
      const effProbe = `${effectiveLabel} ${rawStr} ${resolvedStable || ''}`;
      const mEff = effProbe.match(/[:\-_\s(（](x[-_]?high|extra[-_]?high|low|medium|high|minimal|max)[)）]?(?=$|\s)/i);
      if (mEff) effort = formatEffortLabel(mEff[1]);
    }
    const variantKey = effort ? `${modelKey}:${effort.toLowerCase().replace(/\s+/g, '')}` : modelKey;
    const variantLabel = effort ? `${modelLabel} (${effort})` : modelLabel;
    return {
      modelKey,
      modelLabel,
      variantKey,
      variantLabel,
      isAttributed: true
    };
  }

  function shiftIsoDateDays(dateStr, deltaDays) {
    const parts = String(dateStr || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return '';
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function parseHexRgb(hexStr) {
    const clean = String(hexStr || '').trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    const n = parseInt(clean, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function shiftHexShade(hexStr, amount) {
    const rgb = parseHexRgb(hexStr);
    if (!rgb) return hexStr;
    const amt = Math.max(-0.6, Math.min(0.6, Number(amount) || 0));
    const mix = (ch) => amt >= 0
      ? Math.round(ch + (255 - ch) * amt)
      : Math.round(ch * (1 + amt));
    const to2 = v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0');
    return `#${to2(mix(rgb.r))}${to2(mix(rgb.g))}${to2(mix(rgb.b))}`;
  }

  function resolveBaseModelColor(baseKey, rankIdx = 0, options = {}) {
    const isLight = options.theme === 'light';
    const fixedTable = isLight ? MODEL_FIXED_COLORS_LIGHT : MODEL_FIXED_COLORS_DARK;
    const palette = isLight ? MODEL_FALLBACK_PALETTE_LIGHT : MODEL_FALLBACK_PALETTE_DARK;
    const accentHex = parseHexRgb(options.accentColor) ? String(options.accentColor).trim() : null;

    if (baseKey === 'gemini-4-hydrogen' && accentHex) {
      return accentHex;
    }
    if (fixedTable[baseKey]) return fixedTable[baseKey];
    if (baseKey.startsWith('claude-')) {
      return baseKey.includes('sonnet') ? fixedTable['claude-sonnet-5-5'] : fixedTable['claude-opus-5-5'];
    }
    if (baseKey.includes('gpt')) return fixedTable['gpt-oss-120b'];
    if (baseKey.includes('flash')) return fixedTable['gemini-3.8-flash'];
    if (baseKey.includes('argon')) return fixedTable['gemini-4-argon'];
    if (baseKey.includes('carbon')) return fixedTable['gemini-4-carbon'];
    if (baseKey.includes('orchestrator')) return fixedTable['orchestrator'];
    if (baseKey.includes('hydrogen')) return accentHex || fixedTable['gemini-4-hydrogen'];
    let hash = 0;
    for (let i = 0; i < baseKey.length; i++) {
      hash = (hash * 31 + baseKey.charCodeAt(i)) >>> 0;
    }
    return palette[(rankIdx + hash) % palette.length];
  }

  function getModelChartColor(key, rankIdx = 0, options = {}) {
    const isLight = options.theme === 'light';
    const fixedTable = isLight ? MODEL_FIXED_COLORS_LIGHT : MODEL_FIXED_COLORS_DARK;
    if (key === UNATTRIBUTED_MODEL_KEY) return fixedTable[UNATTRIBUTED_MODEL_KEY];

    const parts = String(key || '').split(':');
    const baseKey = parts[0] || String(key || '');
    const effortPart = (parts[1] || '').toLowerCase();
    const baseColor = resolveBaseModelColor(baseKey, rankIdx, options);

    if (!effortPart) return baseColor;
    // 同模型家族内按档位或特殊角色（如 Orchestrator）做同色系明度阶梯区分
    const shadeOffsetByEffort = isLight
      ? { xhigh: -0.24, extrahigh: -0.24, max: -0.24, orchestrator: -0.14, carbon: -0.14, high: -0.05, medium: 0.16, argon: 0.16, low: 0.34, minimal: 0.42 }
      : { xhigh: -0.22, extrahigh: -0.22, max: -0.22, orchestrator: -0.12, carbon: -0.14, high: -0.04, medium: 0.18, argon: 0.16, low: 0.34, minimal: 0.42 };
    const offset = shadeOffsetByEffort[effortPart];
    return offset !== undefined ? shiftHexShade(baseColor, offset) : baseColor;
  }

  /**
   * 按指定天窗 (7d/30d) 与分组粒度汇总按日按模型 Token 分布与图例占比
   */
  function summarizeModelUsageWindow(dailyModelMap = {}, options = {}) {
    const periodDays = Number(options.periodDays) === 30 ? 30 : 7;
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(options.endDate || ''))
      ? String(options.endDate)
      : formatLocalDateKeyCompat(new Date());
    const startDate = shiftIsoDateDays(endDate, -(periodDays - 1));
    const groupBy = options.groupBy === 'variant' ? 'variant' : 'model';
    const metric = options.metric === 'noCache' ? 'noCache' : 'total';
    const hideUnattributed = Boolean(options.hideUnattributed);
    const metaMap = (options.modelMetaByKey && typeof options.modelMetaByKey === 'object') ? options.modelMetaByKey : {};

    const resolveMetricVal = (rec) => {
      if (!rec) return 0;
      const inp = Number(rec.input) || 0;
      const out = Number(rec.output) || 0;
      const cac = Number(rec.cache) || 0;
      const tot = Number(rec.total) || (inp + out + cac);
      return metric === 'noCache' ? Math.max(0, inp + out) : Math.max(0, tot);
    };

    const windowTotalsByGroup = new Map();
    const dayBucketsList = [];
    let unattributedTokens = 0;
    let windowTotalTokens = 0;
    let windowTotalSteps = 0;

    for (let i = 0; i < periodDays; i++) {
      const dStr = shiftIsoDateDays(startDate, i);
      const dayRaw = (dailyModelMap && dailyModelMap[dStr] && typeof dailyModelMap[dStr] === 'object') ? dailyModelMap[dStr] : {};
      const dayGrouped = new Map();
      let dayTotal = 0;

      for (const [rawKey, rec] of Object.entries(dayRaw)) {
        if (!rec || typeof rec !== 'object') continue;
        const val = resolveMetricVal(rec);
        const inp = Number(rec.input) || 0;
        const out = Number(rec.output) || 0;
        const cac = Number(rec.cache) || 0;
        const steps = Number(rec.steps) || 0;
        if (val <= 0 && steps <= 0) continue;

        const isUnattr = rawKey === UNATTRIBUTED_MODEL_KEY;
        if (isUnattr) unattributedTokens += val;
        if (isUnattr && hideUnattributed) continue;

        const meta = metaMap[rawKey] || null;
        const rawUnknownId = extractRawUnknownModelId(rawKey, meta);
        let gKey = rawKey;
        let gLabel = rawKey;
        if (isUnattr) {
          gKey = UNATTRIBUTED_MODEL_KEY;
          gLabel = options.unattributedLabel || '未标明模型';
        } else if (rawUnknownId) {
          gKey = rawKey.startsWith(RAW_MODEL_BUCKET_PREFIX) ? rawKey : `${RAW_MODEL_BUCKET_PREFIX}${rawUnknownId.toUpperCase()}`;
          gLabel = typeof options.formatUnknownModelLabel === 'function'
            ? options.formatUnknownModelLabel(rawUnknownId)
            : (meta?.modelLabel || `未知模型 (${rawUnknownId})`);
        } else if (groupBy === 'model') {
          gKey = meta?.modelKey || rawKey.split(':')[0] || rawKey;
          gLabel = meta?.modelLabel || MODEL_PRODUCT_DISPLAY_NAMES[gKey] || gKey;
        } else {
          gKey = rawKey;
          gLabel = meta?.variantLabel || meta?.modelLabel || rawKey;
        }

        const prevDay = dayGrouped.get(gKey) || { key: gKey, label: gLabel, tokens: 0, input: 0, output: 0, cache: 0, steps: 0, ...(rawUnknownId ? { isUnknownRawId: true, rawPlaceholderId: rawUnknownId } : {}) };
        prevDay.tokens += val;
        prevDay.input += inp;
        prevDay.output += out;
        prevDay.cache += cac;
        prevDay.steps += steps;
        dayGrouped.set(gKey, prevDay);
        dayTotal += val;

        const prevWin = windowTotalsByGroup.get(gKey) || { key: gKey, label: gLabel, tokens: 0, input: 0, output: 0, cache: 0, steps: 0, ...(rawUnknownId ? { isUnknownRawId: true, rawPlaceholderId: rawUnknownId } : {}) };
        prevWin.tokens += val;
        prevWin.input += inp;
        prevWin.output += out;
        prevWin.cache += cac;
        prevWin.steps += steps;
        windowTotalsByGroup.set(gKey, prevWin);
        windowTotalTokens += val;
        windowTotalSteps += steps;
      }

      dayBucketsList.push({ date: dStr, total: dayTotal, grouped: dayGrouped });
    }

    // 排序：已标明模型按窗口总用量降序，未标明模型固定置底
    const sortedWin = Array.from(windowTotalsByGroup.values()).sort((a, b) => {
      if (a.key === UNATTRIBUTED_MODEL_KEY && b.key !== UNATTRIBUTED_MODEL_KEY) return 1;
      if (b.key === UNATTRIBUTED_MODEL_KEY && a.key !== UNATTRIBUTED_MODEL_KEY) return -1;
      return b.tokens - a.tokens || a.label.localeCompare(b.label);
    });

    const colorByKey = new Map();
    const orderByKey = new Map();
    const usedColors = new Set();
    const themeOpt = options.theme === 'light' ? 'light' : 'dark';
    const fallbackPalette = themeOpt === 'light' ? MODEL_FALLBACK_PALETTE_LIGHT : MODEL_FALLBACK_PALETTE_DARK;
    const colorOpts = { theme: themeOpt, accentColor: options.accentColor || null };
    sortedWin.forEach((item, idx) => {
      orderByKey.set(item.key, idx);
      let color = getModelChartColor(item.key, idx, colorOpts);
      if (item.key !== UNATTRIBUTED_MODEL_KEY && usedColors.has(color)) {
        const isVariant = item.key.includes(':');
        if (isVariant) {
          color = shiftHexShade(color, themeOpt === 'light' ? 0.12 : -0.12);
        }
        if (usedColors.has(color)) {
          const alt = fallbackPalette.find(c => !usedColors.has(c));
          if (alt) color = alt;
        }
      }
      usedColors.add(color);
      colorByKey.set(item.key, color);
    });

    const formatPctLabel = (pct) => {
      if (pct <= 0) return '0%';
      if (pct < 0.1) return '<0.1%';
      const rounded = Math.round(pct * 10) / 10;
      return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
    };

    const legend = sortedWin.map(item => {
      const pct = windowTotalTokens > 0 ? (item.tokens / windowTotalTokens) * 100 : 0;
      const cacheStats = computeCacheReadStats({
        inputTokens: item.input,
        cacheReadTokens: item.cache,
        outputTokens: item.output,
        hasInputCacheFields: (item.input > 0 || item.cache > 0 || item.output > 0)
      });
      return {
        ...item,
        color: colorByKey.get(item.key) || '#71717a',
        pct,
        pctLabel: formatPctLabel(pct),
        cacheReadPct: cacheStats.cacheReadPct,
        cacheStatus: cacheStats.cacheStatus
      };
    });

    let maxDayTotal = 0;
    const days = dayBucketsList.map(d => {
      if (d.total > maxDayTotal) maxDayTotal = d.total;
      const segs = Array.from(d.grouped.values())
        .filter(s => s.tokens > 0)
        .sort((a, b) => (orderByKey.get(a.key) ?? 999) - (orderByKey.get(b.key) ?? 999))
        .map(s => {
          const segCache = computeCacheReadStats({
            inputTokens: s.input,
            cacheReadTokens: s.cache,
            outputTokens: s.output,
            hasInputCacheFields: (s.input > 0 || s.cache > 0 || s.output > 0)
          });
          return {
            ...s,
            color: colorByKey.get(s.key) || '#71717a',
            pct: d.total > 0 ? (s.tokens / d.total) * 100 : 0,
            cacheReadPct: segCache.cacheReadPct
          };
        });
      return {
        date: d.date,
        total: d.total,
        segments: segs
      };
    });

    return {
      periodDays,
      startDate,
      endDate,
      groupBy,
      metric,
      hideUnattributed,
      days,
      legend,
      maxDayTotal,
      windowTotalTokens,
      windowTotalSteps,
      hasUnattributed: unattributedTokens > 0,
      unattributedTokens
    };
  }

  function formatLocalDateKeyCompat(d) {
    const dt = d instanceof Date ? d : new Date(d);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  /**
   * 规范化单次调用或汇总对象的输入、缓存读取与输出 Token。
   * 已通过本地 transcript.jsonl、chatModel.usage 与 pricing_ledger 实测验证：
   * Antigravity 默认将 inputTokens/input_tokens 记为非缓存新增输入，cacheReadTokens/cache_read_tokens 记为缓存读取，
   * 二者为互斥分项，规范总输入 = uncachedInput + cacheRead。
   * 仅当显式标记 inputIncludesCache === true 时才从中扣除 cacheRead，避免重复计数。
   */
  function normalizeCallInputCacheTokens(rec) {
    if (!rec || typeof rec !== 'object') {
      return {
        hasInputCacheFields: false,
        uncachedInput: null,
        cacheRead: null,
        totalInput: null,
        output: null,
        totalTokens: null
      };
    }

    const rawInp = rec.inputTokens ?? rec.input_tokens ?? rec.input;
    const rawCacheWrite = rec.cacheWrite
      ?? rec.cacheWriteTokens
      ?? rec.cacheCreationInputTokens
      ?? rec.cache_creation_input_tokens
      ?? rec.cache_creation_tokens
      ?? rec.cacheWriteInputTokens
      ?? rec.cacheCreationTokens
      ?? rec.cacheCreation;
    const rawCap = rec.cacheReadTokens ?? rec.cacheTokens ?? rec.cache_read_tokens ?? rec.cached ?? rec.cache;
    const rawOut = rec.outputTokens ?? rec.output_tokens ?? rec.output;
    const explicitMissing = rec.hasInputCacheFields === false;

    const hasCacheWrite = !explicitMissing && rec.uncachedInput == null && rawCacheWrite !== undefined && rawCacheWrite !== null && Number.isFinite(Number(rawCacheWrite)) && Number(rawCacheWrite) > 0;
    const hasInp = !explicitMissing && ((rawInp !== undefined && rawInp !== null && Number.isFinite(Number(rawInp))) || hasCacheWrite);
    const hasCap = !explicitMissing && rawCap !== undefined && rawCap !== null && Number.isFinite(Number(rawCap));
    const hasOut = rawOut !== undefined && rawOut !== null && Number.isFinite(Number(rawOut));

    // 当记录完全没有任何输入或缓存字段时，不将缺失伪造为 0
    if (!hasInp && !hasCap) {
      const rawTot = rec.totalTokens ?? rec.total;
      const totVal = rawTot !== undefined && rawTot !== null && Number.isFinite(Number(rawTot)) ? Math.max(0, Number(rawTot)) : null;
      return {
        hasInputCacheFields: false,
        uncachedInput: null,
        cacheRead: null,
        totalInput: null,
        output: hasOut ? Math.max(0, Number(rawOut)) : null,
        totalTokens: totVal
      };
    }

    // Proto3 JSON 序列化会省略 0 值字段：当至少一个输入/缓存字段存在时，另一被省略字段按 0 处理
    const rawInpNum = (rawInp !== undefined && rawInp !== null && Number.isFinite(Number(rawInp))) ? Math.max(0, Number(rawInp)) : 0;
    const cacheWriteVal = hasCacheWrite ? Math.max(0, Number(rawCacheWrite)) : 0;
    const inpVal = rawInpNum + cacheWriteVal;
    const capVal = hasCap ? Math.max(0, Number(rawCap)) : 0;
    const outVal = hasOut ? Math.max(0, Number(rawOut)) : 0;

    let uncachedInput;
    let totalInput;
    if (rec.inputIncludesCache === true) {
      totalInput = Math.max(inpVal, capVal);
      uncachedInput = Math.max(0, totalInput - capVal);
    } else {
      uncachedInput = inpVal;
      totalInput = inpVal + capVal;
    }

    const rawTot = rec.totalTokens ?? rec.total;
    const computedTot = totalInput + outVal;
    const totalTokens = rawTot !== undefined && rawTot !== null && Number.isFinite(Number(rawTot)) && Number(rawTot) > 0
      ? Math.max(Number(rawTot), computedTot)
      : computedTot;

    return {
      hasInputCacheFields: true,
      uncachedInput,
      cacheRead: capVal,
      totalInput,
      output: hasOut ? outVal : null,
      totalTokens
    };
  }

  /**
   * 计算单条调用或桶记录的缓存读取占比。
   * 缺失字段与分母为 0 时 cacheReadRatio / cacheReadPct 均返回 null，不伪造 0%。
   */
  function computeCacheReadStats(rec) {
    const norm = normalizeCallInputCacheTokens(rec);
    if (!norm.hasInputCacheFields || norm.totalInput === null || norm.cacheRead === null) {
      return {
        ...norm,
        cacheReadRatio: null,
        cacheReadPct: null,
        cacheStatus: 'missing'
      };
    }
    if (norm.totalInput <= 0) {
      return {
        ...norm,
        cacheReadRatio: null,
        cacheReadPct: null,
        cacheStatus: 'zero_input'
      };
    }
    const ratio = Math.max(0, Math.min(1, norm.cacheRead / norm.totalInput));
    const pct = Number((ratio * 100).toFixed(1));
    return {
      ...norm,
      cacheReadRatio: ratio,
      cacheReadPct: pct,
      cacheStatus: norm.cacheRead > 0 ? 'hit' : 'zero_cache'
    };
  }

  /**
   * 按可靠分母总量加权汇总缓存读取占比与请求缓存命中占比。
   * - cacheReadPct：sum(cacheRead) / sum(totalInput)，不直接平均每条百分比。
   * - requestHitPct：命中缓存请求数 / 可评估请求数（仅当分母 > 0 时有效）。
   */
  function summarizeCacheReadStats(records = []) {
    const list = Array.isArray(records) ? records : [];
    let totalUncachedInput = 0;
    let totalCacheRead = 0;
    let totalInput = 0;
    let totalOutput = 0;
    let evaluatedRequestCount = 0;
    let cacheHitRequestCount = 0;
    let missingCount = 0;
    let zeroInputCount = 0;

    for (const r of list) {
      const st = computeCacheReadStats(r);
      if (st.output !== null) totalOutput += st.output;
      if (st.cacheStatus === 'missing') {
        missingCount++;
        continue;
      }
      if (st.cacheStatus === 'zero_input') {
        zeroInputCount++;
        continue;
      }
      evaluatedRequestCount++;
      totalUncachedInput += st.uncachedInput;
      totalCacheRead += st.cacheRead;
      totalInput += st.totalInput;
      if (st.cacheStatus === 'hit') {
        cacheHitRequestCount++;
      }
    }

    const cacheReadRatio = totalInput > 0 ? Math.max(0, Math.min(1, totalCacheRead / totalInput)) : null;
    const cacheReadPct = cacheReadRatio !== null ? Number((cacheReadRatio * 100).toFixed(1)) : null;
    const requestHitRatio = evaluatedRequestCount > 0 ? cacheHitRequestCount / evaluatedRequestCount : null;
    const requestHitPct = requestHitRatio !== null ? Number((requestHitRatio * 100).toFixed(1)) : null;
    const cacheStatus = totalInput > 0
      ? (totalCacheRead > 0 ? 'hit' : 'zero_cache')
      : (missingCount > 0 && zeroInputCount === 0 ? 'missing' : (zeroInputCount > 0 ? 'zero_input' : 'missing'));

    return {
      totalUncachedInput,
      totalCacheRead,
      totalInput,
      totalOutput,
      cacheReadRatio,
      cacheReadPct,
      cacheStatus,
      evaluatedRequestCount,
      cacheHitRequestCount,
      requestHitRatio,
      requestHitPct,
      missingCount,
      zeroInputCount
    };
  }

  /**
   * 按日汇总 Map 计算缓存读取占比（复用同一加权口径，历史无细分记录不计入分母）
   * @param {Object} dailyMap
   * @param {string} [datePrefix=''] - 日期前缀过滤（如 '2026-11'）
   */
  function summarizeDailyMapCacheStats(dailyMap = {}, datePrefix = '') {
    if (!dailyMap || typeof dailyMap !== 'object') {
      return summarizeCacheReadStats([]);
    }
    const items = [];
    for (const [k, rec] of Object.entries(dailyMap)) {
      if (datePrefix && !String(k).startsWith(datePrefix)) continue;
      if (!rec || typeof rec !== 'object') continue;
      const inp = Number(rec.input || 0);
      const cw = Math.max(0, Number(rec.cacheWrite ?? rec.cacheCreation ?? rec.cacheCreationTokens ?? 0) || 0);
      const cap = Number(rec.cache || 0);
      const out = Number(rec.output || 0);
      const tot = Number(rec.total || 0);
      const hasSplit = inp > 0 || cw > 0 || cap > 0 || (tot > 0 && inp + cw + cap + out === tot);
      items.push(hasSplit
        ? { inputTokens: inp, cacheCreationInputTokens: cw, cacheReadTokens: cap, outputTokens: out, totalTokens: tot, hasInputCacheFields: true }
        : { totalTokens: tot, hasInputCacheFields: false }
      );
    }
    return summarizeCacheReadStats(items);
  }

  /**
   * 统一计算单次请求、单轮汇总或整段会话的缓存命中率（分母不含输出）.
   * 若记录为纯估算且缺少可靠输入字段，或总输入分母 <= 0，返回 hitPct: null 与 hitText: '—'.
   * @param {Object|Array<Object>} records
   * @param {Object} [options]
   */
  function computeCacheHitSummary(records, options = {}) {
    const list = Array.isArray(records) ? records : (records && typeof records === 'object' ? [records] : []);
    const includeEstimated = options && options.includeEstimated === true;
    let uncachedInput = 0;
    let cacheRead = 0;
    let totalInput = 0;
    let output = 0;
    let validCount = 0;

    for (const r of list) {
      if (!r || typeof r !== 'object') continue;
      if (!includeEstimated && r.isEstimated === true && r.hasInputCacheFields !== true) continue;
      let recForNorm = r;
      if (
        r.inputTokens == null && r.input_tokens == null && r.input == null &&
        r.totalInputTokens != null && Number.isFinite(Number(r.totalInputTokens))
      ) {
        recForNorm = { ...r, inputTokens: Number(r.totalInputTokens), inputIncludesCache: true };
      }
      const norm = normalizeCallInputCacheTokens(recForNorm);
      if (norm.output !== null) output += norm.output;
      if (!norm.hasInputCacheFields || norm.totalInput === null || norm.cacheRead === null) continue;
      validCount++;
      uncachedInput += norm.uncachedInput;
      cacheRead += norm.cacheRead;
      totalInput += norm.totalInput;
    }

    const hasConfirmedUsage = validCount > 0 && totalInput > 0;
    const hitRatio = hasConfirmedUsage ? Math.max(0, Math.min(1, cacheRead / totalInput)) : null;
    const hitPct = hitRatio !== null ? Math.round(hitRatio * 100) : null;
    const hitText = hitPct !== null ? `${hitPct}%` : '—';
    const grandTotal = totalInput + output;

    return {
      hasConfirmedUsage,
      hasRealUsageData: hasConfirmedUsage || output > 0,
      validCount,
      uncachedInput,
      cacheRead,
      totalInput,
      output,
      grandTotal,
      hitRatio,
      hitPct,
      cacheHitPct: hitPct,
      hitText
    };
  }

  /**
   * 规范化单条会话调用记录（供最新调用卡片、轮次时间线与缓存统计统一复用）。
   */
  function normalizeSessionCallRecord(raw, options = {}) {
    if (!raw || typeof raw !== 'object') return null;
    const cascadeConfigs = Array.isArray(options.cascadeModelConfigs) ? options.cascadeModelConfigs : [];
    const callId = String(raw.callId || extractCallId(raw, raw.cascadeId || options.cascadeId || null, raw.stepIndex ?? null) || '').trim();
    if (!callId) return null;

    const availableModels = options.availableModels || options.userStatus?.availableModels || null;
    const phInfo = resolvePlaceholderModelInfo(raw, cascadeConfigs, availableModels);
    const reqModelMeta = resolveRequestedModelDisplay(raw.requestedModel || raw.requestedModelRaw || raw.chatModel?.requestedModel || null, cascadeConfigs, availableModels);
    const bucket = resolveModelUsageBucket(raw, cascadeConfigs);
    const modelExactId = raw.modelExactId || resolveStableModelId(raw, cascadeConfigs) || null;
    const rawCandidateLabel = raw.modelLabel
      || phInfo.displayName
      || bucket.modelLabel
      || (raw.model && !/^model_/i.test(String(raw.model)) ? String(raw.model) : null)
      || (phInfo.isPlaceholder && !phInfo.isMapped ? null : modelExactId);
    const effortCandidate = raw.effort || phInfo.effort || (bucket.variantKey && bucket.variantKey.includes(':') ? bucket.variantKey.split(':')[1] : null);
    const splitDisp = splitModelDisplayAndEffort(rawCandidateLabel, effortCandidate);
    const modelLabel = (phInfo.isPlaceholder && !phInfo.isMapped)
      ? null
      : (splitDisp.baseLabel || bucket.modelLabel || modelExactId || null);
    const effort = splitDisp.effort ? formatEffortLabel(splitDisp.effort) : null;
    const cacheStats = computeCacheReadStats(raw);
    // Older final records have no context bill field. Preserve that distinction
    // from a known incomplete call, even when the UI defaults its status to final.
    const streaming = hasStreamingMarker(raw);
    const failureOutcome = readFailureOutcome(raw);
    const contextActualTokens = raw.status === 'final' && !streaming && !failureOutcome && !raw.error
      && (!raw.outcomeStatus || raw.outcomeStatus === 'success')
      ? raw.contextActualTokens
      : null;

    const rawError = String(raw.error || '').trim();
    const errorClassification = raw.errorClassification || (rawError
      ? classifyRequestError(rawError, {
        currentModel: modelLabel || raw.model || '',
        cascadeModelConfigs: cascadeConfigs,
        userStatus: options.userStatus || null
      })
      : null);

    let outcomeStatus = streaming ? 'streaming' : (failureOutcome || raw.outcomeStatus || 'success');
    if (rawError && (!raw.outcomeStatus || raw.outcomeStatus === 'success')) {
      const k = errorClassification?.kind || 'failed';
      outcomeStatus = k === 'context_overflow' ? 'exceeded' : (k === 'network_error' ? 'network' : (k === 'unknown' || k === 'none' ? 'failed' : k));
    }

    const ttftSec = raw.ttftSec !== undefined && raw.ttftSec !== null && Number.isFinite(Number(raw.ttftSec))
      ? Number(Number(raw.ttftSec).toFixed(4))
      : null;
    const streamingSec = raw.streamingSec !== undefined && raw.streamingSec !== null && Number.isFinite(Number(raw.streamingSec))
      ? Number(Number(raw.streamingSec).toFixed(4))
      : null;
    let durationSec = raw.durationSec !== undefined && raw.durationSec !== null && Number.isFinite(Number(raw.durationSec))
      ? Number(Number(raw.durationSec).toFixed(4))
      : null;
    if (durationSec === null && (ttftSec !== null || streamingSec !== null)) {
      durationSec = Number(((ttftSec || 0) + (streamingSec || 0)).toFixed(4));
    }
    const outNum = cacheStats.output ?? 0;
    let tps = raw.tps !== undefined && raw.tps !== null && Number.isFinite(Number(raw.tps)) && Number(raw.tps) > 0
      ? Number(Number(raw.tps).toFixed(1))
      : null;
    if (tps === null && outNum > 0 && durationSec !== null && durationSec > 0) {
      tps = Number((outNum / durationSec).toFixed(1));
    }
    let streamingTps = raw.streamingTps !== undefined && raw.streamingTps !== null && Number.isFinite(Number(raw.streamingTps)) && Number(raw.streamingTps) > 0
      ? Number(Number(raw.streamingTps).toFixed(1))
      : null;
    if (streamingTps === null && outNum > 0 && streamingSec !== null && streamingSec > 0) {
      streamingTps = Number((outNum / streamingSec).toFixed(1));
    }

    let ts = Number(raw.timestamp ?? raw.timestampMs ?? raw.tsMs ?? raw.recordedAtMs);
    if (Number.isFinite(ts) && ts > 0 && ts < 1e11) {
      ts = ts * 1000;
    }
    if (!Number.isFinite(ts) || ts <= 0) {
      const rawDateStr = raw.created_at || raw.createdAt || raw.recordedAt;
      ts = rawDateStr ? Date.parse(rawDateStr) : NaN;
    }
    if (!Number.isFinite(ts) || ts <= 0) ts = null;

    const rawCacheWrite = Math.max(
      0,
      Number(
        raw.cacheCreationInputTokens
        ?? raw.cache_creation_input_tokens
        ?? raw.cache_creation_tokens
        ?? raw.cacheWriteTokens
        ?? raw.cacheCreationTokens
        ?? raw.cacheCreationTokensIncluded
        ?? 0
      ) || 0
    );

    const stepIndex = readNonNegativeCount(raw.stepIndex ?? raw.step_index);

    const thinkingTokens = raw.thinkingTokens !== undefined && raw.thinkingTokens !== null && Number.isFinite(Number(raw.thinkingTokens))
      ? Math.max(0, Number(raw.thinkingTokens))
      : null;

    const agentRole = raw.agentRole === 'subagent' || Boolean(raw.parentCascadeId)
      ? 'subagent'
      : (raw.agentRole === 'unknown' ? 'unknown' : 'main');
    const hasSessionEvidence = Boolean(raw.cascadeId || options.cascadeId || raw.parentCascadeId);
    const attributionConfidence = raw.attributionConfidence || (
      agentRole === 'subagent'
        ? (raw.parentStepIndex != null ? 'verified_tool_output' : (raw.parentCascadeId ? 'verified_db_meta' : 'unidentified'))
        : ((agentRole === 'unknown' || !hasSessionEvidence) ? 'unidentified' : 'main')
    );

    const streamingTpsRounded = streamingTps;
    const expScore = streaming
      ? { available: false, score: null, grade: null, ruleVersion: ELV91_SCORE_RULE_VERSION }
      : calculateExperienceScore({
        outputTokens: cacheStats.output,
        totalInputTokens: cacheStats.totalInput,
        inputTokens: cacheStats.uncachedInput,
        ttftSec,
        streamingSec,
        totalDurationSec: durationSec,
        streamSpeed: streamingTpsRounded
      });
    const stabInfo = computeStreamStability({
      chunkCount: raw.chunkCount != null ? Number(raw.chunkCount) : (Array.isArray(raw.chunkTimestamps) ? raw.chunkTimestamps.length : null),
      chunkIntervalsMs: Array.isArray(raw.chunkIntervalsMs) ? raw.chunkIntervalsMs : null,
      intervalCv: raw.intervalCv,
      streamingSec
    });
    const ttftRatioPct = (ttftSec !== null && durationSec !== null && durationSec > 0)
      ? Number(Math.min(100, Math.max(0, (ttftSec / durationSec) * 100)).toFixed(1))
      : null;

    return {
      callId,
      cascadeId: raw.cascadeId || options.cascadeId || null,
      parentCascadeId: raw.parentCascadeId || null,
      rootCascadeId: raw.rootCascadeId || null,
      parentStepIndex: raw.parentStepIndex !== undefined && raw.parentStepIndex !== null ? Number(raw.parentStepIndex) : null,
      agentRole,
      subagentType: raw.subagentType || null,
      subagentRole: raw.subagentRole || null,
      attributionConfidence,
      source: raw.source || 'desktop',
      stepIndex,
      ...(reqModelMeta.text ? { requestedModel: reqModelMeta.text } : {}),
      ...((reqModelMeta.rawId || raw.requestedModelRaw) ? { requestedModelRaw: reqModelMeta.rawId || raw.requestedModelRaw } : {}),
      model: raw.model || modelLabel || phInfo.rawPlaceholderId || modelExactId || '',
      modelKey: raw.modelKey || (bucket.isAttributed ? bucket.modelKey : null),
      rawModelId: raw.rawModelId || phInfo.rawId || null,
      rawPlaceholderId: raw.rawPlaceholderId || phInfo.rawPlaceholderId || null,
      stableModelId: raw.stableModelId || phInfo.stableModelId || null,
      isPlaceholderOnly: Boolean(raw.isPlaceholderOnly ?? (phInfo.isPlaceholder && !phInfo.isMapped)),
      isRoutedModelVerified: Boolean(raw.isRoutedModelVerified ?? phInfo.isRoutedModelVerified),
      modelMappingSource: raw.modelMappingSource || phInfo.mappingSource,
      modelExactId,
      modelLabel,
      effort,
      inputTokens: cacheStats.uncachedInput,
      ...(rawCacheWrite > 0 ? { cacheCreationTokensIncluded: rawCacheWrite } : {}),
      cacheReadTokens: cacheStats.cacheRead,
      totalInputTokens: cacheStats.totalInput,
      outputTokens: cacheStats.output,
      thinkingTokens,
      totalTokens: cacheStats.totalTokens,
      ...(contextActualTokens !== undefined ? { contextActualTokens } : {}),
      hasInputCacheFields: cacheStats.hasInputCacheFields,
      cacheReadRatio: cacheStats.cacheReadRatio,
      cacheReadPct: cacheStats.cacheReadPct,
      cacheStatus: cacheStats.cacheStatus,
      ttftSec,
      streamingSec,
      durationSec,
      ttftRatioPct,
      tps,
      streamingTps,
      streamSpeed: streamingTps,
      chunkCount: stabInfo.chunks,
      chunkIntervalsMs: Array.isArray(raw.chunkIntervalsMs) ? raw.chunkIntervalsMs : null,
      intervalCv: stabInfo.intervalCv,
      isStableStream: stabInfo.isStable,
      scoreRuleVersion: expScore.ruleVersion || ELV91_SCORE_RULE_VERSION,
      eScore: raw.eScore !== undefined ? raw.eScore : expScore.score,
      eGrade: raw.eGrade !== undefined ? raw.eGrade : expScore.grade,
      status: streaming ? 'streaming' : 'final',
      outcomeStatus,
      ...(rawError ? { error: rawError, errorClassification } : {}),
      isEstimated: Boolean(raw.isEstimated),
      ...(options.isQuotaAutoStartProbe === true || isQuotaAutoStartProbeCall(raw) ? { isQuotaAutoStartProbe: true } : {}),
      date: raw.date || (ts ? formatLocalDateKeyCompat(new Date(ts)) : null),
      dateIsProvisional: Boolean(raw.dateIsProvisional),
      created_at: raw.created_at || null,
      timestamp: ts
    };
  }

  /**
   * 清洗对话轮次标题预览中的 XML/系统包装标签（如 <USER_REQUEST>、<ADDITIONAL_METADATA>），
   * 仅作用于前端展示预览，不改动任何底层原始记录。
   */
  function sanitizeTurnPreviewText(rawText, maxLen = 120) {
    if (rawText == null) return '';
    const rawStr = String(rawText);
    const limit = Number.isFinite(Number(maxLen)) && Number(maxLen) > 0 ? Math.floor(Number(maxLen)) : 120;
    if (!rawStr) return '';
    // 快速路径：不含系统标签尖括号/转义前缀时，仅对前段窗口做空白折叠，避免在 MB 级文本上执行全量正则与大字符串拷贝
    const hasTagMarker = rawStr.indexOf('<') !== -1 || rawStr.indexOf('&lt;') !== -1;
    if (!hasTagMarker) {
      const sliceWindow = Math.max(limit * 8, 1024);
      const head = rawStr.length > sliceWindow ? rawStr.slice(0, sliceWindow) : rawStr;
      return head.replace(/\s+/g, ' ').trim().slice(0, limit);
    }
    // 包含系统元信息标签时，仍限制超大文本扫描上限（保留首段 64KB 足够完整剥离前缀元信息块，防止 MB 级文本回溯卡顿）
    let text = rawStr.length > 65536 ? rawStr.slice(0, 65536) : rawStr;
    // 兼容 HTML 转义形式并移除成对及截断残留的系统元信息块
    text = text.replace(/&lt;\s*(\/?)\s*(USER_REQUEST|ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|EPHEMERAL_MESSAGE|SYSTEM_INSTRUCTION)\b[^&]*&gt;/gi, '<$1$2>');
    text = text.replace(/<\s*(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|EPHEMERAL_MESSAGE|SYSTEM_INSTRUCTION)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ');
    text = text.replace(/<\s*(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|EPHEMERAL_MESSAGE|SYSTEM_INSTRUCTION)\b[^>]*>[\s\S]*$/gi, ' ');
    text = text.replace(/<\s*\/?\s*(USER_REQUEST|ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|EPHEMERAL_MESSAGE|SYSTEM_INSTRUCTION)\b[^>]*>/gi, ' ');
    text = text.replace(/\s+/g, ' ').trim();
    return text.slice(0, limit);
  }

  /**
   * 对齐 agy CLI 报告总量（input + output），与包含缓存读取的处理总量分开展示
   */
  function summarizeCliReportedUsage(calls, cascadeId) {
    const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, totalTokens: 0 };
    let hasUsage = false;
    for (const call of (Array.isArray(calls) ? calls : [])) {
      if (!call || call.cascadeId !== cascadeId || call.source !== 'cli') continue;
      if (call.inputTokens == null && (call.totalTokens || 0) > (call.outputTokens || 0)) return null;
      if (call.inputTokens == null && call.outputTokens == null) continue;
      hasUsage = true;
      usage.inputTokens += call.inputTokens || 0;
      usage.outputTokens += call.outputTokens || 0;
      usage.cacheReadTokens += call.cacheReadTokens || 0;
    }
    usage.totalTokens = usage.inputTokens + usage.outputTokens;
    return hasUsage ? usage : null;
  }

  /**
   * 按用户轮次（Turn）将当前会话主代理调用与可验证的子代理调用分组汇总。
   * 不凭时间接近猜测父子归属：未关联到父步骤的子代理调用放入独立 unlinkedSubagentCalls 列表。
   */
  function groupSessionCallsByTurns(turnMarkers = [], calls = [], options = {}) {
    const cascadeId = options.cascadeId || null;
    const cascadeConfigs = Array.isArray(options.cascadeModelConfigs) ? options.cascadeModelConfigs : [];
    const availableModels = options.availableModels || options.userStatus?.availableModels || null;

    const isFallbackOrTranscriptId = (id) => {
      const s = String(id || '').trim();
      return !s || s.startsWith('bot-') || /#\d+(?:@\d+)?$/.test(s);
    };
    const isMultiOccId = (id) => /#\d+@\d+$/.test(String(id || '').trim());
    const getModelSpecRank = (c) => {
      if (!c) return 0;
      const m = String(c.model || '').trim();
      const lbl = String(c.modelLabel || '').trim();
      const ex = String(c.modelExactId || '').trim();
      if ((!m || UNKNOWN_MODEL_SENTINEL_RE.test(m)) && !lbl && !ex) return 0;
      let rank = 1;
      if (lbl && !isOpaqueModelToken(lbl) && !UNKNOWN_MODEL_SENTINEL_RE.test(lbl)) rank += 4;
      if (m && !/^model_/i.test(m) && !/^gemini-pro-orchestrator$/i.test(m) && !UNKNOWN_MODEL_SENTINEL_RE.test(m)) rank += 2;
      if (ex && !/^gemini-pro-orchestrator$/i.test(ex) && !/^model_placeholder_/i.test(ex)) rank += 1;
      if (c.isRoutedModelVerified) rank += 2;
      if (c.effort) rank += 1;
      return rank;
    };
    const hasSameTokenTriplet = (a, b) => {
      const aHas = (a.totalTokens ?? 0) > 0 || (a.inputTokens ?? 0) > 0 || (a.cacheReadTokens ?? 0) > 0 || (a.outputTokens ?? 0) > 0;
      const bHas = (b.totalTokens ?? 0) > 0 || (b.inputTokens ?? 0) > 0 || (b.cacheReadTokens ?? 0) > 0 || (b.outputTokens ?? 0) > 0;
      if (!aHas || !bHas) return false;
      if (a.hasInputCacheFields && b.hasInputCacheFields) {
        return (a.inputTokens || 0) === (b.inputTokens || 0)
          && (a.cacheReadTokens || 0) === (b.cacheReadTokens || 0)
          && (a.outputTokens || 0) === (b.outputTokens || 0);
      }
      return (a.totalTokens || 0) === (b.totalTokens || 0) && (a.outputTokens || 0) === (b.outputTokens || 0);
    };
    const areSessionModelsRoughlyCompat = (a, b) => {
      const ba = resolveModelUsageBucket(a, cascadeConfigs, availableModels);
      const bb = resolveModelUsageBucket(b, cascadeConfigs, availableModels);
      if (!ba.isAttributed || !bb.isAttributed) return true;
      if (ba.modelKey === bb.modelKey) return true;
      const aOrch = ba.modelKey === 'orchestrator' || String(a.modelExactId || a.model || '').toLowerCase().includes('orchestrator');
      const bOrch = bb.modelKey === 'orchestrator' || String(b.modelExactId || b.model || '').toLowerCase().includes('orchestrator');
      return aOrch && bOrch;
    };
    const mergeSessionCallsLossless = (prev, next, forceCanonicalCallId = null) => {
      const prevTot = prev.totalTokens ?? -1;
      const nextTot = next.totalTokens ?? -1;
      const useNextUsage = (prev.status === 'streaming' && next.status === 'final')
        || nextTot > prevTot
        || (nextTot === prevTot && !prev.hasInputCacheFields && Boolean(next.hasInputCacheFields));
      const usageSrc = useNextUsage ? next : prev;
      const prevModelRank = getModelSpecRank(prev);
      const nextModelRank = getModelSpecRank(next);
      const modelSrc = nextModelRank > prevModelRank ? next : prev;
      const altModelSrc = modelSrc === next ? prev : next;

      // 时间戳保护：非 provisional 的真实 transcript/created_at 优先，不被 provisional 浏览时间戳覆盖
      let timeSrc = prev;
      if (!prev.timestamp && next.timestamp) timeSrc = next;
      else if (prev.dateIsProvisional && !next.dateIsProvisional && next.timestamp) timeSrc = next;
      else if (prev.dateIsProvisional === next.dateIsProvisional && next.timestamp && !prev.timestamp) timeSrc = next;

      // callId 选择：优先保留真实 RPC ID，次选非 @occ 的稳定 ID
      let chosenCallId = forceCanonicalCallId;
      if (!chosenCallId) {
        const prevFb = isFallbackOrTranscriptId(prev.callId);
        const nextFb = isFallbackOrTranscriptId(next.callId);
        if (!nextFb && prevFb) chosenCallId = next.callId;
        else if (!prevFb && nextFb) chosenCallId = prev.callId;
        else chosenCallId = prev.callId;
      }

      const ttftSec = next.ttftSec ?? prev.ttftSec ?? null;
      const streamingSec = next.streamingSec ?? prev.streamingSec ?? null;
      const durationSec = next.durationSec ?? prev.durationSec
        ?? ((ttftSec !== null || streamingSec !== null) ? Number(((ttftSec || 0) + (streamingSec || 0)).toFixed(2)) : null);
      const outNum = usageSrc.outputTokens ?? 0;
      const tps = next.tps ?? prev.tps ?? (outNum > 0 && durationSec > 0 ? Number((outNum / durationSec).toFixed(1)) : null);
      const streamingTps = next.streamingTps ?? prev.streamingTps
        ?? (outNum > 0 && streamingSec !== null && streamingSec > 0.05 ? Number((outNum / streamingSec).toFixed(1)) : null);

      const mergedConf = (next.parentStepIndex != null && next.attributionConfidence && next.attributionConfidence !== 'unidentified')
        ? next.attributionConfidence
        : (prev.parentStepIndex != null && prev.attributionConfidence && prev.attributionConfidence !== 'unidentified')
          ? prev.attributionConfidence
          : (next.attributionConfidence !== 'unidentified' ? next.attributionConfidence : prev.attributionConfidence);

      const otherSrc = usageSrc === next ? prev : next;
      // 流式→终态合并保底：若终态未重传 cacheCreationTokensIncluded 但流式/对端记录携带了写缓存，则无损继承写缓存且严防双计
      const usageCw = Math.max(0, Number(usageSrc.cacheCreationTokensIncluded || 0) || 0);
      const otherCw = Math.max(0, Number(otherSrc.cacheCreationTokensIncluded || 0) || 0);
      const preservedCw = Math.max(usageCw, otherCw);
      let mergedUsageFields = null;
      if (usageCw === 0 && otherCw > 0) {
        const usageInp = Number(usageSrc.inputTokens || 0);
        const otherInp = Number(otherSrc.inputTokens || 0);
        const needAddCwToInp = usageInp + otherCw <= otherInp + 1;
        const nextInp = needAddCwToInp ? (usageInp + otherCw) : usageInp;
        const nextCap = Number(usageSrc.cacheReadTokens || 0);
        const nextTotIn = nextInp + nextCap;
        const nextOut = Number(usageSrc.outputTokens || 0);
        const nextTot = Math.max(Number(usageSrc.totalTokens || 0), nextTotIn + nextOut);
        mergedUsageFields = {
          inputTokens: nextInp,
          cacheCreationTokensIncluded: otherCw,
          totalInputTokens: nextTotIn,
          totalTokens: nextTot,
          ...(nextTotIn > 0 ? { cacheReadPct: Number(((nextCap / nextTotIn) * 100).toFixed(1)) } : {})
        };
      }
      const sameTripletForCtx = hasSameTokenTriplet(prev, next);
      const mergedContextActual = usageSrc.contextActualTokens !== undefined
        ? (usageSrc.contextActualTokens ?? (otherSrc.status === 'final' && sameTripletForCtx && otherSrc.contextActualTokens != null ? otherSrc.contextActualTokens : null))
        : (otherSrc.status === 'final' && sameTripletForCtx && otherSrc.contextActualTokens !== undefined
          ? otherSrc.contextActualTokens
          : undefined);
      const { contextActualTokens: _prevCtxActual, ...prevWithoutCtxActual } = prev;
      return {
        ...prevWithoutCtxActual,
        ...usageSrc,
        ...(mergedUsageFields || (preservedCw > 0 ? { cacheCreationTokensIncluded: preservedCw } : {})),
        // A matching transcript may have the same pricing counters but lack
        // the more precise context bill received through the RPC, whereas a
        // stale streaming live row must never overwrite a completed transcript
        // call with a null pending marker.
        ...(mergedContextActual !== undefined
          ? { contextActualTokens: mergedContextActual }
          : {}),
        callId: chosenCallId,
        cascadeId: prev.cascadeId || next.cascadeId || cascadeId || null,
        stepIndex: prev.stepIndex ?? next.stepIndex ?? null,
        source: (!prev.source || prev.source === 'desktop') ? (next.source || prev.source || 'desktop') : prev.source,
        agentRole: (prev.agentRole === 'subagent' || next.agentRole === 'subagent') ? 'subagent' : (prev.agentRole || next.agentRole || 'main'),
        model: modelSrc.model || altModelSrc.model || '',
        modelKey: modelSrc.modelKey || altModelSrc.modelKey || null,
        rawModelId: modelSrc.rawModelId || altModelSrc.rawModelId || null,
        rawPlaceholderId: modelSrc.rawPlaceholderId || altModelSrc.rawPlaceholderId || null,
        stableModelId: modelSrc.stableModelId || altModelSrc.stableModelId || null,
        isPlaceholderOnly: Boolean(modelSrc.modelLabel ? false : (modelSrc.isPlaceholderOnly && altModelSrc.isPlaceholderOnly)),
        isRoutedModelVerified: Boolean(modelSrc.isRoutedModelVerified || altModelSrc.isRoutedModelVerified),
        modelMappingSource: modelSrc.modelMappingSource || altModelSrc.modelMappingSource || null,
        modelExactId: modelSrc.modelExactId || altModelSrc.modelExactId || null,
        modelLabel: modelSrc.modelLabel || altModelSrc.modelLabel || null,
        effort: modelSrc.effort || altModelSrc.effort || null,
        ttftSec,
        streamingSec,
        durationSec,
        tps,
        streamingTps,
        streamSpeed: streamingTps,
        date: timeSrc.date || prev.date || next.date || null,
        dateIsProvisional: Boolean(timeSrc.dateIsProvisional),
        created_at: timeSrc.created_at || prev.created_at || next.created_at || null,
        timestamp: timeSrc.timestamp ?? prev.timestamp ?? next.timestamp ?? null,
        parentCascadeId: next.parentCascadeId || prev.parentCascadeId || null,
        parentStepIndex: next.parentStepIndex ?? prev.parentStepIndex ?? null,
        subagentType: next.subagentType || prev.subagentType || null,
        subagentRole: next.subagentRole || prev.subagentRole || null,
        attributionConfidence: mergedConf || 'main',
        status: (prev.status === 'final' || next.status === 'final') ? 'final' : (next.status || prev.status || 'final')
      };
    };

    // 1. 归一化全部调用并用两级无损去重器消除跨源重复（同时不吞并同 step 的不同真实重试调用）
    const dedupMap = new Map();
    const dupSeqMap = new Map();
    for (const raw of (Array.isArray(calls) ? calls : [])) {
      const norm = normalizeSessionCallRecord(raw, { cascadeId, cascadeModelConfigs: cascadeConfigs, userStatus: options.userStatus, availableModels });
      if (!norm) continue;
      const scopeBaseKey = `${String(norm.cascadeId || cascadeId || '').toLowerCase()}|${norm.agentRole || 'main'}|${norm.callId}`;
      const prev = dedupMap.get(scopeBaseKey);
      if (!prev) {
        dedupMap.set(scopeBaseKey, norm);
      } else {
        const sameTriplet = hasSameTokenTriplet(prev, norm);
        const canMergeSameId = sameTriplet
          || prev.status === 'streaming'
          || norm.status === 'streaming'
          || (prev.totalTokens ?? 0) === 0
          || (norm.totalTokens ?? 0) === 0
          || prev.stepIndex === norm.stepIndex
          || prev.stepIndex == null
          || norm.stepIndex == null;
        if (canMergeSameId) {
          dedupMap.set(scopeBaseKey, mergeSessionCallsLossless(prev, norm, norm.callId));
        } else {
          const seq = (dupSeqMap.get(scopeBaseKey) || 1) + 1;
          dupSeqMap.set(scopeBaseKey, seq);
          const uniqueCallId = `${norm.callId}#dup${seq}`;
          dedupMap.set(`${scopeBaseKey}#dup${seq}`, { ...norm, callId: uniqueCallId });
        }
      }
    }

    // 第 2 级：按 (cascadeId, agentRole, stepIndex) 消除同次调用在不同 ID 格式 (RPC ID vs bot-* vs cid#step) 间的重复
    const level1Calls = Array.from(dedupMap.values());
    const byStepBucket = new Map();
    const noStepCalls = [];
    for (const c of level1Calls) {
      if (c.stepIndex === null || c.stepIndex === undefined) {
        noStepCalls.push(c);
        continue;
      }
      const bKey = `${String(c.cascadeId || cascadeId || '').toLowerCase()}|${c.agentRole || 'main'}|${c.stepIndex}`;
      let list = byStepBucket.get(bKey);
      if (!list) { list = []; byStepBucket.set(bKey, list); }
      list.push(c);
    }

    const isCrossIdTimestampCompatible = (a, b) => {
      if (a.dateIsProvisional || b.dateIsProvisional || !a.timestamp || !b.timestamp) return true;
      const maxDurMs = Math.max(180000, ((Math.max(a.durationSec || 0, b.durationSec || 0)) + 60) * 1000);
      return Math.abs(a.timestamp - b.timestamp) <= maxDurMs;
    };

    const allCalls = [...noStepCalls];
    for (const bucketCalls of byStepBucket.values()) {
      if (bucketCalls.length === 1) {
        allCalls.push(bucketCalls[0]);
        continue;
      }
      // 优先让真实 RPC ID 作为主宿主接收 fallback / bot-* 记录的属性
      bucketCalls.sort((a, b) => {
        const fa = isFallbackOrTranscriptId(a.callId) ? 1 : 0;
        const fb = isFallbackOrTranscriptId(b.callId) ? 1 : 0;
        if (fa !== fb) return fa - fb;
        return (a.dateIsProvisional ? 1 : 0) - (b.dateIsProvisional ? 1 : 0);
      });
      const active = [...bucketCalls];
      const removed = new Array(active.length).fill(false);

      // Pass 2A: 同 (cascadeId, role, stepIndex) + 非零 Token 三元组精确相等 + 时间不冲突 -> 同次调用 1-to-1 无损合并
      for (let i = 0; i < active.length; i++) {
        if (removed[i]) continue;
        for (let j = i + 1; j < active.length; j++) {
          if (removed[j]) continue;
          const a = active[i];
          const b = active[j];
          if (!hasSameTokenTriplet(a, b)) continue;
          if (!isCrossIdTimestampCompatible(a, b)) continue;
          const hasFallbackOrProvisional = isFallbackOrTranscriptId(a.callId)
            || isFallbackOrTranscriptId(b.callId)
            || a.dateIsProvisional
            || b.dateIsProvisional
            || (a.timestamp && b.timestamp && Math.abs(a.timestamp - b.timestamp) <= 5000);
          if (!hasFallbackOrProvisional) continue;
          active[i] = mergeSessionCallsLossless(a, b);
          removed[j] = true;
        }
      }

      // Pass 2B: 单条 transcript fallback 快照 -> 单条真实 RPC 更新（如 Step 7.2 中同 step 仅有一对流式->完成升级）
      const remIndices = [];
      for (let i = 0; i < active.length; i++) {
        if (!removed[i]) remIndices.push(i);
      }
      if (remIndices.length === 2) {
        const idxA = remIndices[0];
        const idxB = remIndices[1];
        const reals = remIndices.filter(idx => !isFallbackOrTranscriptId(active[idx].callId));
        const fallbacks = remIndices.filter(idx => isFallbackOrTranscriptId(active[idx].callId) && !isMultiOccId(active[idx].callId));
        if (reals.length === 1 && fallbacks.length === 1) {
          const rObj = active[reals[0]];
          const fObj = active[fallbacks[0]];
          const tsClose = !rObj.timestamp || !fObj.timestamp || Math.abs(rObj.timestamp - fObj.timestamp) <= 15000;
          const notLargerFallback = (fObj.totalTokens || 0) <= (rObj.totalTokens || 0);
          if (tsClose && notLargerFallback && areSessionModelsRoughlyCompat(fObj, rObj)) {
            active[reals[0]] = mergeSessionCallsLossless(fObj, rObj, rObj.callId);
            removed[fallbacks[0]] = true;
          }
        }
      }

      for (let i = 0; i < active.length; i++) {
        if (!removed[i]) allCalls.push(active[i]);
      }
    }

    allCalls.sort((a, b) => {
      const tsA = a.timestamp || 0;
      const tsB = b.timestamp || 0;
      if (tsA !== tsB) return tsA - tsB;
      const sa = a.stepIndex ?? Number.MAX_SAFE_INTEGER;
      const sb = b.stepIndex ?? Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return String(a.callId || '').localeCompare(String(b.callId || ''));
    });

    // 1.2 为每条去重后的请求确定权威模型归属，确保 Orchestrator、Worker 与未知模型清晰分桶且与总量 100% 恒等
    const modelAccMap = new Map();
    let totalCallsAll = 0;
    let totalMainAll = 0;
    let totalSubAll = 0;
    let totalInpAll = 0;
    let totalCapAll = 0;
    let totalOutAll = 0;
    let totalTokAll = 0;
    const mainOnlyTotals = { callCount: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, totalTokens: 0 };
    const subOnlyTotals = { callCount: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, totalTokens: 0 };

    for (const c of allCalls) {
      const mBucket = resolveModelUsageBucket(c, cascadeConfigs, availableModels);
      const rawPidCand = String(c.rawPlaceholderId || '').trim();
      const rawModelCand = String(c.modelExactId || c.model || '').trim();
      const isPlaceholderUnmapped = Boolean(
        mBucket.isUnknownRawId ||
        (!mBucket.isAttributed && (mBucket.rawPlaceholderId || rawPidCand || /^(?:model_placeholder_|placeholder[-_])/i.test(rawModelCand)))
      );
      const isUnknown = !mBucket.isAttributed || Boolean(mBucket.isUnknownRawId) || mBucket.modelKey === UNATTRIBUTED_MODEL_KEY;

      let attrKey = mBucket.modelKey || UNATTRIBUTED_MODEL_KEY;
      let attrLabel = mBucket.modelLabel || null;
      let attrVarKey = mBucket.variantKey || attrKey;
      let attrVarLabel = mBucket.variantLabel || attrLabel;
      let isOrchestrator = false;
      let rawUnknownId = null;

      if (isPlaceholderUnmapped) {
        rawUnknownId = mBucket.rawPlaceholderId || rawPidCand || rawModelCand;
        const pidSlug = rawUnknownId.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'placeholder';
        attrKey = `unknown:${pidSlug}`;
        attrLabel = `未知模型 (${rawUnknownId})`;
        attrVarKey = attrKey;
        attrVarLabel = attrLabel;
      } else if (isUnknown) {
        attrKey = UNATTRIBUTED_MODEL_KEY;
        attrLabel = '未知模型';
        attrVarKey = UNATTRIBUTED_MODEL_KEY;
        attrVarLabel = '未知模型';
      } else if (mBucket.modelKey === 'orchestrator') {
        isOrchestrator = true;
        attrKey = mBucket.variantKey || 'orchestrator';
        attrLabel = mBucket.variantLabel || 'Orchestrator';
        attrVarKey = attrKey;
        attrVarLabel = attrLabel;
      } else {
        isOrchestrator = Boolean(mBucket.variantKey && mBucket.variantKey.endsWith(':orchestrator'));
        attrLabel = mBucket.modelLabel || c.modelLabel || mBucket.modelKey;
        attrVarLabel = mBucket.variantLabel || attrLabel;
      }

      c.attributedModelKey = attrKey;
      c.attributedModelLabel = attrLabel;
      c.attributedVariantKey = attrVarKey;
      c.attributedVariantLabel = attrVarLabel;
      c.isModelUnknown = isUnknown;
      c.isOrchestrator = isOrchestrator;
      if (!c.modelKey && mBucket.isAttributed) {
        c.modelKey = mBucket.modelKey;
      }

      const inp = Number(c.inputTokens || 0);
      const cap = Number(c.cacheReadTokens || 0);
      const outp = Number(c.outputTokens || 0);
      const tot = Number(c.totalTokens ?? (inp + cap + outp));
      const isSub = c.agentRole === 'subagent';

      totalCallsAll++;
      totalInpAll += inp;
      totalCapAll += cap;
      totalOutAll += outp;
      totalTokAll += tot;
      if (isSub) {
        totalSubAll++;
        subOnlyTotals.callCount++;
        subOnlyTotals.inputTokens += inp;
        subOnlyTotals.cacheReadTokens += cap;
        subOnlyTotals.outputTokens += outp;
        subOnlyTotals.totalTokens += tot;
      } else {
        totalMainAll++;
        mainOnlyTotals.callCount++;
        mainOnlyTotals.inputTokens += inp;
        mainOnlyTotals.cacheReadTokens += cap;
        mainOnlyTotals.outputTokens += outp;
        mainOnlyTotals.totalTokens += tot;
      }

      let acc = modelAccMap.get(attrKey);
      if (!acc) {
        acc = {
          modelKey: attrKey,
          modelLabel: attrLabel,
          isOrchestrator,
          isUnknown,
          rawModelId: rawUnknownId,
          callCount: 0,
          mainCallCount: 0,
          subagentCallCount: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          variantsMap: new Map()
        };
        modelAccMap.set(attrKey, acc);
      }
      acc.callCount++;
      if (isSub) acc.subagentCallCount++;
      else acc.mainCallCount++;
      acc.inputTokens += inp;
      acc.cacheReadTokens += cap;
      acc.outputTokens += outp;
      acc.totalTokens += tot;

      let vAcc = acc.variantsMap.get(attrVarKey);
      if (!vAcc) {
        vAcc = {
          variantKey: attrVarKey,
          variantLabel: attrVarLabel,
          callCount: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          totalTokens: 0
        };
        acc.variantsMap.set(attrVarKey, vAcc);
      }
      vAcc.callCount++;
      vAcc.inputTokens += inp;
      vAcc.cacheReadTokens += cap;
      vAcc.outputTokens += outp;
      vAcc.totalTokens += tot;
    }

    const modelBreakdown = Array.from(modelAccMap.values())
      .map(m => ({
        modelKey: m.modelKey,
        modelLabel: m.modelLabel,
        isOrchestrator: m.isOrchestrator,
        isUnknown: m.isUnknown,
        ...(m.rawModelId ? { rawModelId: m.rawModelId } : {}),
        callCount: m.callCount,
        mainCallCount: m.mainCallCount,
        subagentCallCount: m.subagentCallCount,
        inputTokens: m.inputTokens,
        cacheReadTokens: m.cacheReadTokens,
        outputTokens: m.outputTokens,
        totalTokens: m.totalTokens,
        pct: totalTokAll > 0 ? Number(((m.totalTokens / totalTokAll) * 100).toFixed(1)) : 0,
        variants: Array.from(m.variantsMap.values()).sort((a, b) => (b.totalTokens - a.totalTokens) || (b.callCount - a.callCount))
      }))
      .sort((a, b) => {
        if (a.isUnknown !== b.isUnknown) return a.isUnknown ? 1 : -1;
        if (b.totalTokens !== a.totalTokens) return b.totalTokens - a.totalTokens;
        if (b.callCount !== a.callCount) return b.callCount - a.callCount;
        return String(a.modelKey).localeCompare(String(b.modelKey));
      });

    // 1.5. 按主会话步序计算逐步上下文增量 (deltaFromPrevStep) 与最大单步跃升
    let prevMainCtxTok = null;
    let initialContextTokens = null;
    let latestContextTokens = null;
    let maxJumpCall = null;
    let maxJumpDeltaTokens = null;
    for (const c of allCalls) {
      if (c.agentRole === 'subagent') {
        c.contextWindowTokens = c.hasInputCacheFields ? ((c.inputTokens || 0) + (c.cacheReadTokens || 0)) : null;
        c.deltaFromPrevStep = null;
        continue;
      }
      const ctxTok = c.hasInputCacheFields ? ((c.inputTokens || 0) + (c.cacheReadTokens || 0)) : null;
      c.contextWindowTokens = ctxTok;
      if (ctxTok !== null) {
        if (initialContextTokens === null) initialContextTokens = ctxTok;
        latestContextTokens = ctxTok;
        if (prevMainCtxTok !== null) {
          const delta = ctxTok - prevMainCtxTok;
          c.deltaFromPrevStep = delta;
          if (delta > 0 && (maxJumpDeltaTokens === null || delta > maxJumpDeltaTokens)) {
            maxJumpDeltaTokens = delta;
            maxJumpCall = c;
          }
        } else {
          c.deltaFromPrevStep = null;
        }
        prevMainCtxTok = ctxTok;
      } else {
        c.deltaFromPrevStep = null;
      }
    }
    if (maxJumpCall) maxJumpCall.isMaxContextJump = true;

    // 2. 构建规范化用户轮次边界（按 stepIndex 升序）
    const sortedTurns = (Array.isArray(turnMarkers) ? turnMarkers : [])
      .filter(t => t && (Number.isInteger(Number(t.stepIndex)) || t.timestamp || t.created_at))
      .map((t, idx) => {
        const stepIdx = Number.isInteger(Number(t.stepIndex)) ? Number(t.stepIndex) : null;
        const ts = Number(t.timestamp) || (t.created_at ? Date.parse(t.created_at) : NaN);
        return {
          turnIndex: idx + 1,
          stepIndex: stepIdx,
          timestamp: Number.isFinite(ts) && ts > 0 ? ts : null,
          created_at: t.created_at || null,
          source: t.source || 'USER_EXPLICIT',
          preview: t.preview ? sanitizeTurnPreviewText(t.preview, 120) : ''
        };
      })
      .sort((a, b) => {
        if (a.stepIndex !== null && b.stepIndex !== null && a.stepIndex !== b.stepIndex) {
          return a.stepIndex - b.stepIndex;
        }
        return (a.timestamp || 0) - (b.timestamp || 0);
      })
      .map((t, idx) => ({ ...t, turnIndex: idx + 1 }));

    const buckets = sortedTurns.map(t => ({
      ...t,
      calls: [],
      isImplicitInitial: false
    }));
    const preTurnCalls = [];
    const unlinkedSubagentCalls = [];

    const findTurnByStep = (stepIdx) => {
      if (stepIdx === null || stepIdx === undefined || !buckets.length) return -1;
      let matchedIdx = -1;
      for (let i = 0; i < buckets.length; i++) {
        if (buckets[i].stepIndex !== null && buckets[i].stepIndex <= stepIdx) {
          matchedIdx = i;
        }
      }
      return matchedIdx;
    };

    const findTurnByTimestamp = (ts) => {
      if (!ts || !buckets.length) return -1;
      let matchedIdx = -1;
      for (let i = 0; i < buckets.length; i++) {
        if (buckets[i].timestamp && buckets[i].timestamp <= ts + 2000) {
          matchedIdx = i;
        }
      }
      return matchedIdx;
    };

    for (const c of allCalls) {
      if (c.agentRole === 'subagent') {
        if (c.parentStepIndex !== null && c.parentStepIndex !== undefined) {
          const tIdx = findTurnByStep(c.parentStepIndex);
          if (tIdx >= 0) {
            buckets[tIdx].calls.push(c);
            continue;
          }
        }
        unlinkedSubagentCalls.push(c);
        continue;
      }

      // 主代理调用：严格优先按 stepIndex 定位轮次
      let targetIdx = -1;
      if (c.stepIndex !== null && (!cascadeId || !c.cascadeId || String(c.cascadeId).toLowerCase() === String(cascadeId).toLowerCase())) {
        targetIdx = findTurnByStep(c.stepIndex);
      } else if (c.timestamp && !c.dateIsProvisional) {
        targetIdx = findTurnByTimestamp(c.timestamp);
      }
      if (targetIdx >= 0) {
        buckets[targetIdx].calls.push(c);
      } else {
        preTurnCalls.push(c);
      }
    }

    const finalizeTurnBucket = (b) => {
      const cacheSummary = summarizeCacheReadStats(b.calls);
      let mainCallCount = 0;
      let subagentCallCount = 0;
      let errorCount = 0;
      let totalTokens = 0;
      let hasTotalTokens = false;
      let latestTimestamp = b.timestamp || null;
      let lastContextTokens = null;
      let peakContextTokens = null;
      for (const c of b.calls) {
        if (c.agentRole === 'subagent') subagentCallCount++;
        else {
          mainCallCount++;
          if (c.contextWindowTokens !== null && c.contextWindowTokens !== undefined) {
            lastContextTokens = c.contextWindowTokens;
            if (peakContextTokens === null || c.contextWindowTokens > peakContextTokens) {
              peakContextTokens = c.contextWindowTokens;
            }
          }
        }
        if (c.outcomeStatus && c.outcomeStatus !== 'success' && c.outcomeStatus !== 'streaming') {
          errorCount++;
        }
        if (c.totalTokens !== null && c.totalTokens !== undefined) {
          totalTokens += c.totalTokens;
          hasTotalTokens = true;
        }
        if (c.timestamp && (!latestTimestamp || c.timestamp > latestTimestamp)) {
          latestTimestamp = c.timestamp;
        }
      }
      return {
        turnIndex: b.turnIndex,
        stepIndex: b.stepIndex,
        timestamp: b.timestamp,
        created_at: b.created_at,
        latestTimestamp,
        preview: b.preview || '',
        isImplicitInitial: Boolean(b.isImplicitInitial),
        callCount: b.calls.length,
        mainCallCount,
        subagentCallCount,
        errorCount,
        inputTokens: cacheSummary.evaluatedRequestCount > 0 ? cacheSummary.totalUncachedInput : null,
        cacheReadTokens: cacheSummary.evaluatedRequestCount > 0 ? cacheSummary.totalCacheRead : null,
        totalInputTokens: cacheSummary.evaluatedRequestCount > 0 ? cacheSummary.totalInput : null,
        outputTokens: b.calls.some(c => c.outputTokens !== null) ? cacheSummary.totalOutput : null,
        totalTokens: hasTotalTokens ? totalTokens : null,
        lastContextTokens,
        peakContextTokens,
        deltaFromPrevTurn: null,
        cacheReadRatio: cacheSummary.cacheReadRatio,
        cacheReadPct: cacheSummary.cacheReadPct,
        cacheStatus: cacheSummary.cacheStatus,
        calls: b.calls
      };
    };

    const resultTurns = [];
    if (preTurnCalls.length > 0) {
      resultTurns.push(finalizeTurnBucket({
        turnIndex: 0,
        stepIndex: 0,
        timestamp: preTurnCalls[0]?.timestamp || null,
        created_at: preTurnCalls[0]?.created_at || null,
        preview: '',
        isImplicitInitial: true,
        calls: preTurnCalls
      }));
    }
    for (const b of buckets) {
      resultTurns.push(finalizeTurnBucket(b));
    }

    // 计算逐轮上下文净变化 deltaFromPrevTurn
    let prevTurnCtxTok = null;
    for (const t of resultTurns) {
      if (t.lastContextTokens !== null && t.lastContextTokens !== undefined) {
        if (prevTurnCtxTok !== null) {
          t.deltaFromPrevTurn = t.lastContextTokens - prevTurnCtxTok;
        }
        prevTurnCtxTok = t.lastContextTokens;
      }
    }

    const contextDeltaSummary = {
      initialContextTokens,
      latestContextTokens,
      netDeltaTokens: (initialContextTokens !== null && latestContextTokens !== null)
        ? (latestContextTokens - initialContextTokens)
        : null,
      maxJumpCallId: maxJumpCall ? maxJumpCall.callId : null,
      maxJumpStepIndex: maxJumpCall ? (maxJumpCall.stepIndex ?? null) : null,
      maxJumpDeltaTokens: maxJumpDeltaTokens !== null ? maxJumpDeltaTokens : null
    };

    // 汇总会话耗时各阶段 (TTFT 等待 / 流式输出 / 工具执行估算)
    let totalTtftSec = 0;
    let ttftCount = 0;
    let totalStreamingSec = 0;
    let streamingCount = 0;
    let totalCallDurationSec = 0;
    let durationCount = 0;
    for (const c of allCalls) {
      if (c.ttftSec !== null && c.ttftSec !== undefined && Number.isFinite(Number(c.ttftSec)) && Number(c.ttftSec) >= 0) {
        totalTtftSec += Number(c.ttftSec);
        ttftCount++;
      }
      if (c.streamingSec !== null && c.streamingSec !== undefined && Number.isFinite(Number(c.streamingSec)) && Number(c.streamingSec) >= 0) {
        totalStreamingSec += Number(c.streamingSec);
        streamingCount++;
      }
      if (c.durationSec !== null && c.durationSec !== undefined && Number.isFinite(Number(c.durationSec)) && Number(c.durationSec) >= 0) {
        totalCallDurationSec += Number(c.durationSec);
        durationCount++;
      }
    }
    let totalToolExecSec = 0;
    let toolExecCount = 0;
    let toolExecEstimated = false;
    const explicitToolEvents = Array.isArray(options.toolExecEvents) ? options.toolExecEvents : [];
    for (const te of explicitToolEvents) {
      toolExecCount++;
      if (te && te.durationSec != null && Number.isFinite(Number(te.durationSec)) && Number(te.durationSec) > 0) {
        totalToolExecSec += Number(te.durationSec);
      }
    }
    if (totalToolExecSec <= 0) {
      // 无显式工具耗时时，仅在同一轮连续主会话调用间隙估算 (0.05s ~ 180s)
      for (const t of resultTurns) {
        const turnMainCalls = (t.calls || []).filter(c => c.agentRole !== 'subagent' && c.timestamp);
        for (let ci = 1; ci < turnMainCalls.length; ci++) {
          const prevC = turnMainCalls[ci - 1];
          const curC = turnMainCalls[ci];
          const wallGapSec = (curC.timestamp - prevC.timestamp) / 1000;
          const curCallDur = curC.durationSec ?? ((curC.ttftSec || 0) + (curC.streamingSec || 0));
          const toolGap = wallGapSec - curCallDur;
          if (toolGap >= 0.05 && toolGap <= 180) {
            totalToolExecSec += toolGap;
            toolExecEstimated = true;
          }
        }
      }
    }
    const activeWallSec = Number((totalTtftSec + totalStreamingSec + totalToolExecSec).toFixed(2));
    const callIntervals = [];
    let missingDurationCount = 0;
    for (const c of allCalls) {
      const ts = Number(c.timestamp);
      const dur = Number(c.durationSec ?? ((Number(c.ttftSec) || 0) + (Number(c.streamingSec) || 0)));
      if (!Number.isFinite(dur) || dur <= 0) {
        missingDurationCount++;
      } else if (Number.isFinite(ts) && ts > 0) {
        const endMs = ts;
        const startMs = Math.max(0, ts - Math.round(dur * 1000));
        if (endMs > startMs) callIntervals.push([startMs, endMs]);
      }
    }
    const mergedCallWallSec = callIntervals.length ? Number(mergeTimeIntervals(callIntervals).toFixed(2)) : 0;
    const wallClockActiveSec = mergedCallWallSec > 0
      ? Number(Math.max(mergedCallWallSec, activeWallSec > totalCallDurationSec ? (mergedCallWallSec + totalToolExecSec) : mergedCallWallSec).toFixed(2))
      : activeWallSec;
    const cumulativeTaskSec = Number((totalCallDurationSec > 0 ? (totalCallDurationSec + totalToolExecSec) : activeWallSec).toFixed(2));
    const timingSummary = {
      totalTtftSec: Number(totalTtftSec.toFixed(2)),
      ttftCount,
      totalStreamingSec: Number(totalStreamingSec.toFixed(2)),
      streamingCount,
      totalCallDurationSec: Number(totalCallDurationSec.toFixed(2)),
      durationCount,
      totalToolExecSec: Number(totalToolExecSec.toFixed(2)),
      toolExecCount,
      toolExecEstimated,
      activeWallSec,
      wallClockActiveSec,
      cumulativeTaskSec,
      concurrencySavedSec: Number(Math.max(0, cumulativeTaskSec - wallClockActiveSec).toFixed(2)),
      hasConcurrentCalls: cumulativeTaskSec > wallClockActiveSec + 0.05 && subagentsListCountHint(allCalls),
      hasIndependentThinkingTimestamps: false,
      sampleCount: allCalls.length,
      isShortSample: allCalls.length < 3,
      missingDurationCount,
      ttftPct: activeWallSec > 0 ? Math.round((totalTtftSec / activeWallSec) * 1000) / 10 : 0,
      streamingPct: activeWallSec > 0 ? Math.round((totalStreamingSec / activeWallSec) * 1000) / 10 : 0,
      toolExecPct: activeWallSec > 0 ? Math.round((totalToolExecSec / activeWallSec) * 1000) / 10 : 0
    };
    function subagentsListCountHint(list) {
      return Array.isArray(list) && list.some(x => x && x.agentRole === 'subagent');
    }

    // 汇总主子 Agent 家族 · 按去重后的 allCalls 计算，主代理与子代理严格分离、不重复计入
    // 子智能体使用自身最近可信记录及自身模型真实容量分母，不要借用主窗口 sessionBudgetHint
    const sessionBudgetHint = Number(options.budgetTokens) > 0 ? Number(options.budgetTokens) : null;
    const fleetCascadeConfigs = Array.isArray(options.cascadeModelConfigs) ? options.cascadeModelConfigs : [];
    const fleetAvailableModels = options.availableModels && typeof options.availableModels === 'object' ? options.availableModels : null;
    const lookupModelMaxTokens = (modelCandidates = []) => {
      const cleanCands = modelCandidates
        .filter(v => typeof v === 'string' && v.trim())
        .map(v => v.trim().toLowerCase());
      if (!cleanCands.length) return null;
      const strippedCands = cleanCands.map(v => v.replace(/^model_/, ''));
      for (const cfg of fleetCascadeConfigs) {
        if (!cfg || typeof cfg !== 'object') continue;
        const cap = Number(cfg.maxTokens ?? cfg.max_tokens ?? cfg.contextWindowTokens ?? cfg.serviceLimit);
        if (!Number.isFinite(cap) || cap <= 0) continue;
        const cfgKeys = [cfg.modelId, cfg.model, cfg.modelOrAlias?.model, cfg.modelOrAlias?.alias, cfg.label, cfg.modelDisplayName]
          .filter(v => typeof v === 'string' && v.trim())
          .map(v => v.trim().toLowerCase());
        if (cfgKeys.some(k => cleanCands.includes(k) || strippedCands.includes(k.replace(/^model_/, '')))) {
          return cap;
        }
      }
      if (fleetAvailableModels) {
        for (const [k, v] of Object.entries(fleetAvailableModels)) {
          const cap = Number(v?.maxTokens ?? v?.max_tokens ?? v?.contextWindowTokens);
          if (!Number.isFinite(cap) || cap <= 0) continue;
          const kLow = String(k || '').trim().toLowerCase();
          const dLow = String(v?.displayName || v?.label || '').trim().toLowerCase();
          if (cleanCands.includes(kLow) || strippedCands.includes(kLow.replace(/^model_/, '')) || (dLow && cleanCands.includes(dLow))) {
            return cap;
          }
        }
      }
      return null;
    };

    const initAgentStats = (meta = {}) => ({
      ...meta,
      callCount: 0,
      stepIndices: new Set(),
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      streamingSec: 0,
      totalDurationSec: 0,
      costUSD: 0,
      latestContextTokens: 0,
      latestTimestamp: 0,
      latestCallBudgetTokens: null,
      latestModelCandidates: [],
      validSpeedCalls: [],
      hasError: false,
      hasRunning: false,
      modelsSet: new Set(),
      modelStatsMap: new Map()
    });
    const finalizeAgentStats = (acc) => {
      const inp = Number(acc.inputTokens || 0);
      const cap = Number(acc.cacheReadTokens || 0);
      const outp = Number(acc.outputTokens || 0);
      const tok = Math.max(1, inp + cap + outp);
      const totalInput = inp + cap;
      const cacheHitPct = totalInput > 0 ? Number(((cap / totalInput) * 100).toFixed(1)) : null;
      const ctxUsed = Number(acc.latestContextTokens || 0);
      const isMainAgent = acc.role === 'main';
      let ownBudgetTokens = null;
      let contextBudgetSource = 'unknown';
      if (Number.isFinite(Number(acc.latestCallBudgetTokens)) && Number(acc.latestCallBudgetTokens) > 0) {
        ownBudgetTokens = Number(acc.latestCallBudgetTokens);
        contextBudgetSource = 'call_record';
      } else {
        const fromConfig = lookupModelMaxTokens(acc.latestModelCandidates);
        if (fromConfig !== null && fromConfig > 0) {
          ownBudgetTokens = fromConfig;
          contextBudgetSource = 'model_capability';
        } else if (isMainAgent && sessionBudgetHint !== null) {
          ownBudgetTokens = sessionBudgetHint;
          contextBudgetSource = 'session_budget_hint';
        }
      }
      const ctxPct = (ownBudgetTokens && ownBudgetTokens > 0 && ctxUsed > 0)
        ? Math.min(100, Number(((ctxUsed / ownBudgetTokens) * 100).toFixed(1)))
        : null;
      const spdSummary = summarizeSessionSpeed(acc.validSpeedCalls);
      return {
        ...acc,
        modelLabel: Array.from(acc.modelsSet)[0] || '',
        models: Array.from(acc.modelsSet),
        modelBreakdown: Array.from(acc.modelStatsMap.values()).map(m => ({
          ...m,
          streamingSec: Number(m.streamingSec.toFixed(2))
        })),
        streamingSec: Number(acc.streamingSec.toFixed(2)),
        durationSec: Number(acc.totalDurationSec.toFixed(2)),
        costUSD: Number(acc.costUSD.toFixed(4)),
        stepCount: acc.stepIndices.size || acc.callCount,
        cacheHitPct,
        avgStreamTps: spdSummary?.avgStreamTps ?? null,
        avgOverallTps: spdSummary?.avgOverallTps ?? null,
        speedSampleCount: spdSummary?.count ?? 0,
        contextUsedTokens: ctxUsed,
        contextBudgetTokens: ownBudgetTokens,
        contextBudgetSource,
        contextPct: ctxPct,
        status: acc.hasRunning ? 'running' : (acc.hasError ? 'failed' : 'completed'),
        compositionRatios: {
          inputPct: Math.round((inp / tok) * 1000) / 10,
          cachePct: Math.round((cap / tok) * 1000) / 10,
          outputPct: Math.round((outp / tok) * 1000) / 10
        },
        stepIndices: undefined,
        modelsSet: undefined,
        modelStatsMap: undefined,
        latestCallBudgetTokens: undefined,
        latestModelCandidates: undefined,
        validSpeedCalls: undefined
      };
    };
    const mainAcc = initAgentStats({ role: 'main', agentId: cascadeId || 'main' });
    const subAccMap = new Map();
    let unlinkedTotalTokens = 0;
    const unlinkedSet = new Set(unlinkedSubagentCalls);
    for (const c of allCalls) {
      const mName = c.attributedModelLabel || c.modelLabel || c.modelExactId || c.modelRaw || (c.isModelUnknown ? '未知模型' : '');
      const addInto = (acc) => {
        acc.callCount++;
        if (c.stepIndex != null) acc.stepIndices.add(Number(c.stepIndex));
        acc.inputTokens += Number(c.inputTokens || 0);
        acc.cacheReadTokens += Number(c.cacheReadTokens || 0);
        acc.outputTokens += Number(c.outputTokens || 0);
        acc.totalTokens += Number(c.totalTokens || 0);
        acc.streamingSec += Number(c.streamingSec || 0);
        const dur = Number(c.durationSec ?? ((Number(c.ttftSec) || 0) + (Number(c.streamingSec) || 0)));
        if (Number.isFinite(dur) && dur > 0) acc.totalDurationSec += dur;
        if (isValidSpeedSample(c)) acc.validSpeedCalls.push(c);
        if (Number.isFinite(Number(c.costUSD))) {
          acc.costUSD += Number(c.costUSD);
        } else {
          const calcCost = calculateRequestApiCost(c);
          if (calcCost?.isPriced && Number.isFinite(Number(calcCost.costUSD))) acc.costUSD += Number(calcCost.costUSD);
        }
        const tsNum = Number(c.timestamp || 0);
        const ctxTok = Number(c.contextWindowTokens ?? ((Number(c.inputTokens) || 0) + (Number(c.cacheReadTokens) || 0)));
        const callBudgetCand = Number(c.contextBudgetTokens ?? c.serviceLimit ?? c.modelMaxTokens ?? c.maxTokens);
        const callModelCands = [c.modelExactId, c.stableModelId, c.rawModelId, c.model, c.modelLabel, c.attributedModelLabel].filter(Boolean);
        if (ctxTok > 0 && tsNum >= acc.latestTimestamp) {
          acc.latestTimestamp = tsNum;
          acc.latestContextTokens = ctxTok;
          if (Number.isFinite(callBudgetCand) && callBudgetCand > 0) acc.latestCallBudgetTokens = callBudgetCand;
          if (callModelCands.length) acc.latestModelCandidates = callModelCands;
        } else if (ctxTok > 0 && acc.latestContextTokens === 0) {
          acc.latestContextTokens = ctxTok;
          if (Number.isFinite(callBudgetCand) && callBudgetCand > 0) acc.latestCallBudgetTokens = callBudgetCand;
          if (callModelCands.length) acc.latestModelCandidates = callModelCands;
        } else if (acc.latestModelCandidates.length === 0 && callModelCands.length) {
          acc.latestModelCandidates = callModelCands;
          if (Number.isFinite(callBudgetCand) && callBudgetCand > 0 && !acc.latestCallBudgetTokens) acc.latestCallBudgetTokens = callBudgetCand;
        }
        if (c.status === 'streaming') acc.hasRunning = true;
        if (c.error || c.outcomeStatus === 'failed') acc.hasError = true;
        if (mName) {
          acc.modelsSet.add(mName);
          let ms = acc.modelStatsMap.get(mName);
          if (!ms) {
            ms = { modelLabel: mName, callCount: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, totalTokens: 0, streamingSec: 0 };
            acc.modelStatsMap.set(mName, ms);
          }
          ms.callCount++;
          ms.inputTokens += Number(c.inputTokens || 0);
          ms.cacheReadTokens += Number(c.cacheReadTokens || 0);
          ms.outputTokens += Number(c.outputTokens || 0);
          ms.totalTokens += Number(c.totalTokens || 0);
          ms.streamingSec += Number(c.streamingSec || 0);
        }
      };
      if (c.agentRole !== 'subagent') {
        addInto(mainAcc);
      } else if (unlinkedSet.has(c)) {
        unlinkedTotalTokens += Number(c.totalTokens || 0);
      } else {
        const subKey = String(c.cascadeId || `${c.subagentType || 'sub'}:${c.subagentRole || ''}:${c.parentStepIndex ?? 'na'}`);
        let sAcc = subAccMap.get(subKey);
        if (!sAcc) {
          sAcc = initAgentStats({
            childCid: c.cascadeId || subKey,
            role: c.subagentRole || '',
            type: c.subagentType || '',
            parentStepIndex: c.parentStepIndex ?? null,
            confidence: c.attributionConfidence || 'unknown'
          });
          subAccMap.set(subKey, sAcc);
        }
        addInto(sAcc);
      }
    }
    const subagentsList = Array.from(subAccMap.values()).map(finalizeAgentStats);
    const mainAgentFinal = finalizeAgentStats(mainAcc);
    const fleetCombinedTotalTokens = allCalls.reduce((sum, c) => sum + Number(c.totalTokens || 0), 0);
    const subagentsSum = subagentsList.reduce((sum, s) => sum + s.totalTokens, 0);

    // 按步骤与时间合并主子协作时间线，直观还原代理派生与交接节点
    const rawTaskEvents = Array.isArray(options.taskEvents) ? options.taskEvents : [];
    const collabEvents = [];
    const interactionReceipts = [];
    const rawReceipts = Array.isArray(options.subagentReceipts) ? options.subagentReceipts : [];
    for (const c of allCalls) {
      const isSub = c.agentRole === 'subagent';
      const subName = isSub ? (c.subagentRole || c.subagentType || 'subagent') : 'main';
      collabEvents.push({
        stepIndex: c.stepIndex ?? null,
        timestamp: c.timestamp ?? null,
        kind: isSub ? 'subagent_call' : 'main_call',
        role: subName,
        agentId: isSub ? (c.cascadeId || subName) : (cascadeId || 'main'),
        modelLabel: c.modelLabel || c.modelExactId || c.modelRaw || '',
        subagentType: c.subagentType || '',
        parentStepIndex: c.parentStepIndex ?? null,
        callId: c.callId || null,
        totalTokens: Number(c.totalTokens || 0),
        durationSec: c.durationSec ?? null,
        status: c.status === 'streaming' ? 'running' : ((c.error || c.outcomeStatus === 'failed') ? 'failed' : 'completed'),
        detail: isSub
          ? `子代理${c.subagentType ? ` ${c.subagentType}` : ''} 响应 · ${Number(c.totalTokens || 0)} tok`
          : `主代理调用 · ${Number(c.totalTokens || 0)} tok`
      });
    }
    for (const te of rawTaskEvents) {
      if (!te || typeof te !== 'object') continue;
      collabEvents.push({
        stepIndex: te.stepIndex ?? null,
        timestamp: te.timestamp ?? null,
        kind: 'task_event',
        role: te.role || te.toolName || 'task',
        agentId: te.role || te.subagentType || 'task',
        modelLabel: '',
        subagentType: te.subagentType || '',
        parentStepIndex: null,
        callId: null,
        totalTokens: 0,
        durationSec: te.durationSec ?? null,
        status: te.status || 'completed',
        detail: te.summary || `${te.toolName || 'task'}${te.action ? ` · ${te.action}` : ''}`
      });
      interactionReceipts.push({
        id: te.id || `rcpt-task-${interactionReceipts.length}`,
        stepIndex: te.stepIndex ?? null,
        timestamp: te.timestamp ?? null,
        fromAgent: 'main',
        toAgent: te.role || te.subagentType || te.toolName || 'subagent',
        kind: te.toolName || 'task',
        status: te.status || 'completed',
        summary: te.summary || `${te.toolName || 'task'} ${te.action || ''}`.trim(),
        detail: te.promptDetail || te.summary || ''
      });
    }
    for (const rr of rawReceipts) {
      if (!rr || typeof rr !== 'object') continue;
      interactionReceipts.push({
        id: rr.id || `rcpt-${interactionReceipts.length}`,
        stepIndex: rr.stepIndex ?? null,
        timestamp: rr.timestamp ?? null,
        fromAgent: rr.fromAgent || 'subagent',
        toAgent: rr.toAgent || 'main',
        kind: rr.kind || 'receipt',
        status: rr.status || 'completed',
        summary: rr.summary || '',
        detail: rr.detail || rr.summary || ''
      });
    }
    collabEvents.sort((a, b) => {
      const sa = Number.isInteger(a.stepIndex) ? a.stepIndex : Number.MAX_SAFE_INTEGER;
      const sb = Number.isInteger(b.stepIndex) ? b.stepIndex : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return Number(a.timestamp || 0) - Number(b.timestamp || 0);
    });
    interactionReceipts.sort((a, b) => {
      const sa = Number.isInteger(a.stepIndex) ? a.stepIndex : Number.MAX_SAFE_INTEGER;
      const sb = Number.isInteger(b.stepIndex) ? b.stepIndex : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return Number(a.timestamp || 0) - Number(b.timestamp || 0);
    });

    const delegatedTasks = rawTaskEvents.map(te => ({
      id: te.id || `dt-${te.stepIndex ?? 'na'}`,
      role: te.role || '',
      type: te.subagentType || te.toolName || 'task',
      summary: te.summary || '',
      status: te.status === 'failed' ? 'failed' : (te.status === 'running' ? 'in_progress' : 'completed'),
      stepIndex: te.stepIndex ?? null,
      turnNumber: te.turnNumber ?? null,
      durationSec: te.durationSec ?? null
    }));
    for (const sub of subagentsList) {
      const alreadyHas = delegatedTasks.some(d => d.stepIndex != null && sub.parentStepIndex != null && Math.abs(d.stepIndex - sub.parentStepIndex) <= 1);
      if (!alreadyHas) {
        delegatedTasks.push({
          id: `dt-sub-${sub.childCid || delegatedTasks.length}`,
          role: sub.role || sub.type || 'subagent',
          type: sub.type || 'subagent',
          summary: `${sub.role || sub.type || '子代理'} · ${sub.callCount} 次调用 · ${sub.totalTokens} tok`,
          status: sub.status === 'running' ? 'in_progress' : (sub.status === 'failed' ? 'failed' : 'completed'),
          stepIndex: sub.parentStepIndex ?? null,
          turnNumber: null,
          durationSec: sub.durationSec ?? null,
          childCid: sub.childCid || null
        });
      }
    }

    const agentFleetSummary = {
      mainAgent: mainAgentFinal,
      subagents: subagentsList,
      unlinkedCount: unlinkedSubagentCalls.length,
      unlinkedTotalTokens,
      mainOnlyTotalTokens: mainAgentFinal.totalTokens,
      fleetCombinedTotalTokens,
      dedupVerified: (mainAgentFinal.totalTokens + subagentsSum + unlinkedTotalTokens) === fleetCombinedTotalTokens,
      collaborationTimeline: collabEvents.slice(0, 120),
      taskEvents: rawTaskEvents.slice(0, 80),
      delegatedTasks: delegatedTasks.slice(0, 100),
      interactionReceipts: interactionReceipts.slice(0, 150),
      hasTaskDependencyDag: false
    };

    let modelBreakdownSumTokens = 0;
    let modelBreakdownSumCalls = 0;
    let modelBreakdownSumInput = 0;
    let modelBreakdownSumCache = 0;
    let modelBreakdownSumOutput = 0;
    for (const m of modelBreakdown) {
      modelBreakdownSumTokens += m.totalTokens;
      modelBreakdownSumCalls += m.callCount;
      modelBreakdownSumInput += m.inputTokens;
      modelBreakdownSumCache += m.cacheReadTokens;
      modelBreakdownSumOutput += m.outputTokens;
    }
    const placedCalls = [
      ...resultTurns.flatMap(t => t.calls || []),
      ...unlinkedSubagentCalls
    ];
    let placedCallsSumTokens = 0;
    for (const c of placedCalls) {
      placedCallsSumTokens += Number(c.totalTokens ?? ((c.inputTokens || 0) + (c.cacheReadTokens || 0) + (c.outputTokens || 0)));
    }
    let totalThinkingAll = 0;
    for (const c of allCalls) {
      totalThinkingAll += Math.max(0, Number(c.thinkingTokens || 0));
    }
    const regularOutputAll = Math.max(0, totalOutAll - totalThinkingAll);
    const reqCostRollup = summarizeSessionRequestCosts(allCalls);
    const sessionCostSummary = {
      totalCostUSD: reqCostRollup.costUSD,
      cacheSavingsUSD: reqCostRollup.savingsUSD,
      savingsRatio: reqCostRollup.savingsRatio,
      pricedCount: reqCostRollup.rows.length - reqCostRollup.unpriced,
      unpricedCount: reqCostRollup.unpriced,
      totalCount: allCalls.length,
      hasAnyPriced: (reqCostRollup.rows.length - reqCostRollup.unpriced) > 0
    };
    const sessionTokenTotals = {
      callCount: totalCallsAll,
      mainCallCount: totalMainAll,
      subagentCallCount: totalSubAll,
      inputTokens: totalInpAll,
      cacheReadTokens: totalCapAll,
      outputTokens: totalOutAll,
      thinkingTokens: totalThinkingAll,
      regularOutputTokens: regularOutputAll,
      totalTokens: totalTokAll,
      mainOnly: mainOnlyTotals,
      subagentsOnly: subOnlyTotals,
      modelBreakdownSumTokens,
      modelBreakdownSumCalls,
      placedCallsCount: placedCalls.length,
      placedCallsSumTokens,
      isConsistent: (
        modelBreakdownSumTokens === totalTokAll &&
        modelBreakdownSumCalls === totalCallsAll &&
        modelBreakdownSumInput === totalInpAll &&
        modelBreakdownSumCache === totalCapAll &&
        modelBreakdownSumOutput === totalOutAll &&
        placedCalls.length === totalCallsAll &&
        placedCallsSumTokens === totalTokAll
      )
    };

    const overallCacheSummary = summarizeCacheReadStats(allCalls);
    // agy reports input + output; processed totals include cache reads.
    const cliReportedUsage = options.sessionSource === 'cli' ? summarizeCliReportedUsage(allCalls, cascadeId) : null;
    return {
      cascadeId,
      turns: resultTurns,
      unlinkedSubagentCalls,
      totalCalls: allCalls.length,
      mainCallsCount: totalMainAll,
      subagentCallsCount: totalSubAll,
      modelBreakdown,
      sessionTokenTotals,
      sessionCostSummary,
      ...(cliReportedUsage ? { cliReportedUsage } : {}),
      cacheSummary: overallCacheSummary,
      contextDeltaSummary,
      timingSummary,
      agentFleetSummary,
      latestCall: allCalls.length ? allCalls[allCalls.length - 1] : null
    };
  }

  /**
   * 基于规范化会话时间线构建上下文总量 / 增量 Δ 趋势序列，明确区分服务端真实用量与本地估算口径
   */
  function buildContextTrendSeries(timeline, options = {}) {
    const mode = options.mode === 'delta' ? 'delta' : 'total';
    const granularity = options.granularity === 'turn' ? 'turn' : 'step';
    const compressAll = Boolean(options.compressAll);
    const contextEvents = Array.isArray(options.contextChangeEvents) ? options.contextChangeEvents : [];
    const rawMax = Number(options.maxPoints);
    const maxPoints = Number.isFinite(rawMax) && rawMax > 0 ? Math.max(4, Math.min(200, Math.round(rawMax))) : 48;
    const turns = Array.isArray(timeline)
      ? timeline
      : (Array.isArray(timeline?.turns) ? timeline.turns : []);

    const rawPoints = [];
    if (granularity === 'turn') {
      let prevCtx = null;
      for (const t of turns) {
        if (!t || typeof t !== 'object') continue;
        const calls = Array.isArray(t.calls) ? t.calls : [];
        const validCalls = calls.filter(c => {
          if (!c || typeof c !== 'object') return false;
          if (c.contextWindowTokens != null) return true;
          const inp = Number(c.inputTokens) || 0;
          const cap = Number(c.cacheReadTokens) || 0;
          return c.hasInputCacheFields !== false && (c.inputTokens != null || c.cacheReadTokens != null || inp > 0 || cap > 0);
        });
        const lastCall = validCalls.length ? validCalls[validCalls.length - 1] : null;
        if (!lastCall && t.lastContextTokens == null) continue;
        const freshInput = lastCall ? Math.max(0, Number(lastCall.inputTokens) || 0) : Math.max(0, Number(t.lastContextTokens) || 0);
        const cacheRead = lastCall ? Math.max(0, Number(lastCall.cacheReadTokens) || 0) : 0;
        const totalCtx = t.lastContextTokens != null
          ? Math.max(0, Number(t.lastContextTokens) || 0)
          : (lastCall.contextWindowTokens != null ? Math.max(0, Number(lastCall.contextWindowTokens) || 0) : (freshInput + cacheRead));
        const hasTurnDelta = t.deltaFromPrevTurn !== undefined && t.deltaFromPrevTurn !== null && Number.isFinite(Number(t.deltaFromPrevTurn));
        const delta = hasTurnDelta ? Number(t.deltaFromPrevTurn) : (prevCtx !== null ? totalCtx - prevCtx : null);
        prevCtx = totalCtx;
        const isEst = Boolean(!lastCall || lastCall.usageEstimated === true || lastCall.hasInputCacheFields === false);
        const durSum = validCalls.reduce((s, c) => s + (Number(c.durationSec ?? ((Number(c.ttftSec) || 0) + (Number(c.streamingSec) || 0))) || 0), 0);
        rawPoints.push({
          origIndex: rawPoints.length,
          turnIndex: t.turnIndex ?? null,
          stepIndex: lastCall?.stepIndex ?? t.stepIndex ?? null,
          callId: lastCall?.callId ? String(lastCall.callId) : '',
          label: t.turnIndex != null ? `T${t.turnIndex}` : `#${rawPoints.length + 1}`,
          modelLabel: (lastCall?.attributedModelLabel || lastCall?.modelLabel || lastCall?.modelExactId || '') || '',
          agentRole: lastCall?.agentRole || 'main',
          timestamp: lastCall?.timestamp ?? t.timestamp ?? null,
          freshInputTokens: freshInput,
          cacheReadTokens: cacheRead,
          outputTokens: Number(t.outputTokens) || 0,
          totalContextTokens: totalCtx,
          deltaTokens: delta,
          durationSec: durSum > 0 ? Number(durSum.toFixed(2)) : (lastCall?.durationSec ?? null),
          ttftSec: lastCall?.ttftSec ?? null,
          streamingSec: lastCall?.streamingSec ?? null,
          eventFlags: [],
          callCount: calls.length,
          isMaxJump: false,
          isEstimated: isEst,
          sourceBasis: isEst ? 'local_estimate' : 'server_usage'
        });
      }
    } else {
      let prevCtx = null;
      for (const t of turns) {
        if (!t || typeof t !== 'object') continue;
        const calls = Array.isArray(t.calls) ? t.calls : [];
        for (const c of calls) {
          if (!c || typeof c !== 'object') continue;
          const freshInput = Math.max(0, Number(c.inputTokens) || 0);
          const cacheRead = Math.max(0, Number(c.cacheReadTokens) || 0);
          const hasIC = c.hasInputCacheFields !== false && (c.inputTokens != null || c.cacheReadTokens != null || c.contextWindowTokens != null);
          if (c.contextWindowTokens == null && !hasIC && freshInput === 0 && cacheRead === 0) continue;
          const totalCtx = c.contextWindowTokens != null
            ? Math.max(0, Number(c.contextWindowTokens) || 0)
            : (freshInput + cacheRead);
          const hasStepDelta = c.deltaFromPrevStep !== undefined && c.deltaFromPrevStep !== null && Number.isFinite(Number(c.deltaFromPrevStep));
          const delta = hasStepDelta ? Number(c.deltaFromPrevStep) : (prevCtx !== null ? totalCtx - prevCtx : null);
          prevCtx = totalCtx;
          const isEst = Boolean(c.usageEstimated === true || c.hasInputCacheFields === false);
          const cDur = c.durationSec ?? ((c.ttftSec != null || c.streamingSec != null) ? Number(((Number(c.ttftSec) || 0) + (Number(c.streamingSec) || 0)).toFixed(2)) : null);
          rawPoints.push({
            origIndex: rawPoints.length,
            turnIndex: t.turnIndex ?? null,
            stepIndex: c.stepIndex ?? null,
            callId: c.callId ? String(c.callId) : '',
            label: c.stepIndex != null ? `S${c.stepIndex}` : `#${rawPoints.length + 1}`,
            modelLabel: (c.attributedModelLabel || c.modelLabel || c.modelExactId || '') || '',
            agentRole: c.agentRole || 'main',
            timestamp: c.timestamp ?? null,
            freshInputTokens: freshInput,
            cacheReadTokens: cacheRead,
            outputTokens: Number(c.outputTokens) || 0,
            totalContextTokens: totalCtx,
            deltaTokens: delta,
            durationSec: cDur,
            ttftSec: c.ttftSec ?? null,
            streamingSec: c.streamingSec ?? null,
            eventFlags: [],
            callCount: 1,
            isMaxJump: Boolean(c.isMaxContextJump),
            isEstimated: isEst,
            sourceBasis: isEst ? 'local_estimate' : 'server_usage'
          });
        }
      }
    }

    if (contextEvents.length && rawPoints.length) {
      for (const ev of contextEvents) {
        if (!ev || !ev.type) continue;
        let targetPt = null;
        if (ev.callId) targetPt = rawPoints.find(p => p.callId && p.callId === ev.callId);
        if (!targetPt && ev.stepIndex != null && Number(ev.stepIndex) >= 0) {
          targetPt = rawPoints.find(p => p.stepIndex === Number(ev.stepIndex))
            || rawPoints.find(p => p.stepIndex != null && p.stepIndex >= Number(ev.stepIndex))
            || rawPoints[rawPoints.length - 1];
        }
        if (!targetPt && ev.turnIndex != null) {
          targetPt = rawPoints.find(p => p.turnIndex === Number(ev.turnIndex));
        }
        if (targetPt && !targetPt.eventFlags.includes(ev.type)) {
          targetPt.eventFlags.push(ev.type);
        }
      }
    }

    const fallbackEst = Number(options.fallbackEstimateTokens);
    if (rawPoints.length === 0 && Number.isFinite(fallbackEst) && fallbackEst > 0) {
      const estRounded = Math.round(fallbackEst);
      rawPoints.push({
        origIndex: 0,
        turnIndex: null,
        stepIndex: null,
        callId: '',
        label: 'Est',
        modelLabel: options.fallbackModelLabel ? String(options.fallbackModelLabel) : '',
        agentRole: 'main',
        timestamp: null,
        freshInputTokens: estRounded,
        cacheReadTokens: 0,
        outputTokens: 0,
        totalContextTokens: estRounded,
        deltaTokens: null,
        durationSec: null,
        ttftSec: null,
        streamingSec: null,
        eventFlags: [],
        callCount: 0,
        isMaxJump: false,
        isEstimated: true,
        sourceBasis: 'local_estimate'
      });
    }

    const totalPoints = rawPoints.length;
    let sliced = rawPoints;
    let truncatedCount = 0;
    if (totalPoints > maxPoints) {
      if (compressAll) {
        // 全会话全景压缩带：均匀保留首点、末点、事件标旗点及各桶极值点，呈现完整脉络与压缩谷底
        const keptIdx = new Set([0, totalPoints - 1]);
        const bucketCount = Math.max(4, maxPoints - 2);
        const step = (totalPoints - 2) / bucketCount;
        for (let b = 0; b < bucketCount; b++) {
          const bStart = 1 + Math.floor(b * step);
          const bEnd = Math.min(totalPoints - 2, Math.floor((b + 1) * step));
          if (bStart > bEnd) continue;
          let bestIdx = bStart;
          for (let i = bStart; i <= bEnd; i++) {
            const p = rawPoints[i];
            if ((p.eventFlags && p.eventFlags.length) || p.isMaxJump || p.totalContextTokens > rawPoints[bestIdx].totalContextTokens) {
              bestIdx = i;
              if (p.eventFlags && p.eventFlags.length) break;
            }
          }
          keptIdx.add(bestIdx);
        }
        sliced = Array.from(keptIdx).sort((a, b) => a - b).map(i => rawPoints[i]);
        truncatedCount = 0;
      } else {
        truncatedCount = totalPoints - maxPoints;
        sliced = rawPoints.slice(totalPoints - maxPoints);
      }
    }
    const points = sliced.map((p, idx) => ({ ...p, index: idx }));

    let maxTotalTokens = 0;
    let maxAbsDeltaTokens = 0;
    let maxJumpIdx = -1;
    let maxJumpVal = 0;
    let serverCount = 0;
    let estCount = 0;
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      if (pt.totalContextTokens > maxTotalTokens) maxTotalTokens = pt.totalContextTokens;
      if (pt.deltaTokens != null && Number.isFinite(pt.deltaTokens)) {
        const absD = Math.abs(pt.deltaTokens);
        if (absD > maxAbsDeltaTokens) maxAbsDeltaTokens = absD;
        if (pt.deltaTokens > maxJumpVal) {
          maxJumpVal = pt.deltaTokens;
          maxJumpIdx = i;
        }
      }
      if (pt.isEstimated) estCount++;
      else serverCount++;
    }
    const existingJumpIdx = points.findIndex(p => p.isMaxJump);
    const finalJumpIdx = existingJumpIdx >= 0 ? existingJumpIdx : maxJumpIdx;
    for (let i = 0; i < points.length; i++) {
      points[i].isMaxJump = (i === finalJumpIdx && points[i].deltaTokens != null && points[i].deltaTokens > 0);
    }

    let basis = 'empty';
    if (points.length > 0) {
      basis = (serverCount > 0 && estCount > 0) ? 'mixed' : (estCount > 0 ? 'local_estimate' : 'server_usage');
    }
    const latestContextTokens = points.length ? points[points.length - 1].totalContextTokens : null;
    const netDeltaTokens = points.length >= 2
      ? (points[points.length - 1].totalContextTokens - points[0].totalContextTokens)
      : (timeline?.contextDeltaSummary?.netDeltaTokens ?? null);

    return {
      ok: true,
      mode,
      granularity,
      basis,
      basisReason: points.length === 0 ? 'no_data' : basis,
      points,
      totalPoints,
      truncatedCount,
      maxTotalTokens,
      maxAbsDeltaTokens,
      maxJumpIndex: finalJumpIdx,
      latestContextTokens,
      netDeltaTokens
    };
  }

  /**
   * 评估桌面会话实时 4 态运行状态 (idle / running / slow / error) 与等待原因
   */
  function evaluateSessionRuntimeStatus(input = {}) {
    const isOffline = Boolean(input.isOffline);
    const isUserCanceled = Boolean(input.isUserCanceled);
    const lastError = input.lastError ? String(input.lastError).trim() : '';
    const disconnectedSec = Math.max(0, Number(input.disconnectedSec || 0) || 0);
    const isGenerating = Boolean(input.isGenerating);
    const waitSec = Math.max(0, Number(input.waitSec || 0) || 0);
    const isCompacting = Boolean(input.isCompacting);
    const compactCrossModel = Boolean(input.compactCrossModel);
    const retryAttempt = Math.max(0, Number(input.retryAttempt || 0) || 0);
    const retryCountdownSec = Math.max(0, Number(input.retryCountdownSec || 0) || 0);

    if (isOffline) {
      return {
        state: 'error',
        reasonCode: 'offline',
        label: '网络离线',
        detail: '当前网络离线，请求无法触达模型服务端.'
      };
    }
    if (lastError && !isUserCanceled) {
      return {
        state: 'error',
        reasonCode: 'request_error',
        label: '请求异常',
        detail: lastError
      };
    }
    if (disconnectedSec >= 12) {
      return {
        state: 'error',
        reasonCode: 'disconnected',
        label: '连接断开',
        detail: `与宿主连接已中断 ${Math.round(disconnectedSec)}s，等待恢复.`
      };
    }
    if (isCompacting && compactCrossModel) {
      return {
        state: 'slow',
        reasonCode: 'compact_kv_recompute',
        label: '跨模型压缩重算缓存',
        detail: '正在使用不同模型家族执行上下文压缩，将触发 KV 缓存重算，首轮等待可能偏长.'
      };
    }
    if (retryCountdownSec > 0 || retryAttempt > 0) {
      const retryNote = retryCountdownSec > 0
        ? `第 ${Math.max(1, retryAttempt)} 次重试，约 ${Math.round(retryCountdownSec)}s 后重发.`
        : `正在执行第 ${retryAttempt} 次自动重试.`;
      return {
        state: 'slow',
        reasonCode: 'retrying',
        label: '自动重试中',
        detail: retryNote
      };
    }
    if (disconnectedSec >= 3) {
      return {
        state: 'slow',
        reasonCode: 'reconnecting',
        label: '连接抖动',
        detail: `宿主通信已等待 ${Math.round(disconnectedSec)}s，正在重试连接.`
      };
    }
    if (isGenerating && waitSec >= 60) {
      return {
        state: 'slow',
        reasonCode: 'slow_wait',
        label: '等待较慢',
        detail: `本次请求已等待 ${Math.round(waitSec)}s，尚未收到流式增量或服务端正在排队.`
      };
    }
    if (isCompacting) {
      return {
        state: 'running',
        reasonCode: 'compacting',
        label: '压缩上下文中',
        detail: '正在整理并压缩历史对话上下文.'
      };
    }
    if (isGenerating) {
      return {
        state: 'running',
        reasonCode: 'generating',
        label: '生成中',
        detail: waitSec > 0 ? `正在生成模型响应（已耗时 ${Math.round(waitSec)}s）.` : '正在生成模型响应.'
      };
    }
    return {
      state: 'idle',
      reasonCode: 'ready',
      label: '就绪',
      detail: '当前会话就绪，等待下一次请求.'
    };
  }

  /**
   * 拆分当前上下文 4 段构成（新增未命中 / 写缓存 / 读缓存 / 剩余）及 75% / 90% 阈值级别
   * @param {Object} usage 用量对象 { inputTokens, freshInputTokens, cacheCreationInputTokens, cacheReadTokens, cacheTokens, outputTokens, actual }
   * @param {number} limitTokens 预算上限
   */
  /**
   * 副轨「缓存结构」：只拆输入侧（新增输入 / 写缓存 / 读缓存），分母 = 同请求实报输入占用，各段合计 100.0%。
   * - 输出 token 不计入输入侧缓存结构，分母为同请求实报输入占用。
   * - 写缓存字段缺失时 hasCacheWrite=false，不假装为 0；读写缓存各算各的，不重复计入。
   * - 用最大余数法取整，保证 1 位小数的占比之和恰为 100.0。
   */
  function computeCacheStructure(usage = {}) {
    const num = (v) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : null);
    const fresh = num(usage?.freshInputTokens ?? usage?.inputTokens ?? usage?.input_tokens) || 0;
    const rawWrite = num(usage?.cacheCreationInputTokens ?? usage?.cache_creation_input_tokens ?? usage?.cacheWriteTokens);
    const write = rawWrite || 0;
    const read = num(usage?.cacheReadTokens ?? usage?.cacheTokens ?? usage?.cache_read_tokens) || 0;
    const total = fresh + write + read;
    const base = { freshInputTokens: fresh, cacheWriteTokens: write, cacheReadTokens: read, hasCacheWrite: rawWrite !== null, inputTotalTokens: total, denominator: 'reported_input_total' };
    if (total <= 0) return { ...base, known: false, freshPct: 0, cacheWritePct: 0, cacheReadPct: 0 };
    const parts = [['fresh', fresh], ['write', write], ['read', read]];
    const raw = parts.map(([k, v]) => ({ k, exact: (v / total) * 1000 }));
    const floors = raw.map((r) => ({ ...r, base: Math.floor(r.exact), frac: r.exact - Math.floor(r.exact) }));
    let left = 1000 - floors.reduce((acc, r) => acc + r.base, 0);
    floors.slice().sort((x, y) => y.frac - x.frac).forEach((r) => { if (left > 0 && parts.find(([k]) => k === r.k)[1] > 0) { r.base += 1; left -= 1; } });
    const pct = Object.fromEntries(floors.map((r) => [r.k, r.base / 10]));
    return { ...base, known: true, freshPct: pct.fresh, cacheWritePct: pct.write, cacheReadPct: pct.read };
  }

  function computeContextSegments(usage = {}, limitTokens = 0) {
    const cap = Number.isFinite(Number(limitTokens)) && Number(limitTokens) > 0 ? Number(limitTokens) : 0;
    const rawCacheWrite = usage?.cacheCreationInputTokens ?? usage?.cache_creation_input_tokens ?? null;
    const hasCacheWrite = rawCacheWrite !== null && rawCacheWrite !== undefined && Number.isFinite(Number(rawCacheWrite));
    const cacheWriteTokens = hasCacheWrite ? Math.max(0, Number(rawCacheWrite)) : 0;
    const cacheReadTokens = Math.max(0, Number(usage?.cacheReadTokens ?? usage?.cacheTokens ?? usage?.cache_read_tokens ?? 0) || 0);
    const freshInputTokens = Math.max(0, Number(usage?.freshInputTokens ?? usage?.inputTokens ?? usage?.input_tokens ?? 0) || 0);
    const outputTokens = Math.max(0, Number(usage?.outputTokens ?? usage?.output_tokens ?? 0) || 0);

    const sumFromSplit = freshInputTokens + cacheWriteTokens + cacheReadTokens + outputTokens;
    const explicitUsed = Number(usage?.actual ?? usage?.usedTokens ?? 0);
    const usedTokens = sumFromSplit > 0 ? sumFromSplit : (Number.isFinite(explicitUsed) && explicitUsed > 0 ? explicitUsed : 0);
    // 当缺少 split 字段仅有 total actual 时，把 actual 归入新增段以便分段条可用，同时标 hasSplit=false
    const hasSplit = sumFromSplit > 0;
    const effectiveFresh = hasSplit ? (freshInputTokens + outputTokens) : usedTokens;
    const remainingTokens = cap > 0 ? Math.max(0, cap - usedTokens) : 0;
    const denom = cap > 0 ? cap : (usedTokens > 0 ? usedTokens : 0);
    const toPct = (v) => denom > 0 ? Math.min(100, Math.max(0, Number(((v / denom) * 100).toFixed(1)))) : 0;
    const usedPct = cap > 0 ? Math.min(999, Number(((usedTokens / cap) * 100).toFixed(1))) : 0;
    const thresholdLevel = usedPct >= 90 ? 'critical' : (usedPct >= 75 ? 'warning' : 'normal');

    return {
      freshInputTokens: effectiveFresh,
      rawInputTokens: freshInputTokens,
      cacheWriteTokens,
      cacheReadTokens,
      outputTokens,
      hasSplit,
      hasCacheWrite,
      usedTokens,
      limitTokens: cap,
      remainingTokens,
      freshPct: toPct(effectiveFresh),
      cacheWritePct: toPct(cacheWriteTokens),
      cacheReadPct: toPct(cacheReadTokens),
      remainingPct: cap > 0 ? Math.max(0, Number((100 - Math.min(100, usedPct)).toFixed(1))) : 0,
      usedPct,
      thresholdLevel
    };
  }

  // =========================================================================
  // 生成体验面板（纯流式速度 7 档 / TTFT 7 档 / 总耗时 7 档 / E 指数 6 档 / 三阶段）
  // 区间判定统一采用左闭右开
  // =========================================================================

  const ELV91_SCORE_RULE_VERSION = 'elv91-v1';

  /**
   * 格式化人性化耗时（<60s 用秒；>=60s 进位分秒；>=3600s 进位时分）
   * 示例：138.65s -> 2 分 19 秒；4200s -> 1 小时 10 分；3599.6s -> 1 小时 0 分。
   */
  function formatHumanDuration(sec, lang = 'zh-CN') {
    if (sec === null || sec === undefined || sec === '') return '—';
    const n = Number(sec);
    if (!Number.isFinite(n) || n < 0) return '—';
    const isEn = lang !== 'zh-CN' && lang !== 'zh-TW';
    const isTw = lang === 'zh-TW';
    if (n >= 3600) {
      const totalMin = Math.round(n / 60);
      const hrs = Math.floor(totalMin / 60);
      const mins = totalMin % 60;
      return isEn ? `${hrs}h ${mins}m` : (isTw ? `${hrs} 小時 ${mins} 分` : `${hrs} 小时 ${mins} 分`);
    }
    if (n >= 59.95) {
      const roundedSec = Math.round(n);
      if (roundedSec >= 3600) {
        const totalMin = Math.round(roundedSec / 60);
        const hrs = Math.floor(totalMin / 60);
        const mins = totalMin % 60;
        return isEn ? `${hrs}h ${mins}m` : (isTw ? `${hrs} 小時 ${mins} 分` : `${hrs} 小时 ${mins} 分`);
      }
      const mins = Math.floor(roundedSec / 60);
      const remSec = roundedSec % 60;
      return isEn ? `${mins}m ${remSec}s` : `${mins} 分 ${remSec} 秒`;
    }
    const fixedStr = n >= 10 ? n.toFixed(1) : n.toFixed(2);
    const trimmed = fixedStr.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
    return `${trimmed}s`;
  }

  function pickI18nText(obj, lang) {
    if (!obj || typeof obj !== 'object') return String(obj || '');
    if (lang !== 'zh-CN' && lang !== 'zh-TW') return obj.en ?? obj['zh-CN'] ?? '';
    if (lang === 'zh-TW') return obj['zh-TW'] ?? obj['zh-CN'] ?? '';
    return obj['zh-CN'] ?? '';
  }

  const ELV91_STREAM_SPEED_TIERS = [
    {
      id: 'stalled',
      maxExclusive: 1,
      color: '#DC2626',
      severity: 'critical',
      glyph: '✕',
      title: { 'zh-CN': '基本停滞', 'zh-TW': '基本停滯', en: 'Stalled' },
      comment: {
        'zh-CN': '按帧播放. 每秒连 1 个字都憋不出来. 别耽误干活了. 这边建议先去隔壁开个 Claude、Codex 或豆包救救急吧.',
        'zh-TW': '逐幀播放. 每秒連 1 個字都憋不出來. 別耽誤工作了. 這邊建議先去隔壁開個 Claude、Codex 或豆包應急吧.',
        en: 'Frame-by-frame crawl (< 1 tok/s). Consider switching to Claude, Codex, or Doubao if urgent.'
      }
    },
    {
      id: 'crawling',
      maxExclusive: 10,
      color: '#EF4444',
      severity: 'danger',
      glyph: '!',
      title: { 'zh-CN': '濒临卡死', 'zh-TW': '瀕臨卡死', en: 'Near-Stall' },
      comment: {
        'zh-CN': '慢得批爆. 基本处于不可用状态. 一个字往外蹦看得人血压飙升.',
        'zh-TW': '慢得要命. 基本處於不可用狀態. 一個字往外蹦看得人血壓飆升.',
        en: 'Painfully slow trickle; virtually unusable for interactive reading.'
      }
    },
    {
      id: 'slow',
      maxExclusive: 30,
      color: '#F59E0B',
      severity: 'warn',
      glyph: '',
      title: { 'zh-CN': '慢于阅读', 'zh-TW': '慢於閱讀', en: 'Below Reading Pace' },
      comment: {
        'zh-CN': '挤牙膏中. 勉强能看但确实磨叽. 急性子可能有点难熬.',
        'zh-TW': '擠牙膏中. 勉強能看但確實磨蹭. 急性子可能有點難熬.',
        en: 'Squeezing out tokens slower than reading pace; long answers will test patience.'
      }
    },
    {
      id: 'smooth',
      maxExclusive: 80,
      color: '#10B981',
      severity: 'good',
      glyph: '',
      title: { 'zh-CN': '流畅跟读', 'zh-TW': '流暢跟讀', en: 'Smooth Pace' },
      comment: {
        'zh-CN': '丝滑够用. 刚好跑赢你的眼睛. 属于比较舒服的节奏.',
        'zh-TW': '絲滑夠用. 剛好跑贏你的眼睛. 屬於比較舒服的節奏.',
        en: 'Silky and comfortable; easily keeps ahead of reading speed.'
      }
    },
    {
      id: 'fast',
      maxExclusive: 180,
      color: '#3B82F6',
      severity: 'fast',
      glyph: '',
      title: { 'zh-CN': '高速输出', 'zh-TW': '高速輸出', en: 'High Throughput' },
      comment: {
        'zh-CN': '火力全开. 字数蹭蹭往上涨. 几乎不用干等.',
        'zh-TW': '火力全開. 字數飛快往上漲. 幾乎不用乾等.',
        en: 'Full throttle; output flies in with minimal waiting.'
      }
    },
    {
      id: 'rapid',
      maxExclusive: 300,
      color: '#06B6D4',
      severity: 'rapid',
      glyph: '',
      title: { 'zh-CN': '疾速刷屏', 'zh-TW': '疾速刷屏', en: 'Blazing Stream' },
      comment: {
        'zh-CN': '手速冒烟. 屏幕直接刷出残影. 眼睛快跟不上了.',
        'zh-TW': '手速冒煙. 螢幕直接刷出殘影. 眼睛快跟不上了.',
        en: 'Screen-blurring token speed; faster than visual tracking.'
      }
    },
    {
      id: 'burst',
      maxExclusive: Infinity,
      color: '#8B5CF6',
      severity: 'epic',
      glyph: '',
      title: { 'zh-CN': '瞬时爆发', 'zh-TW': '瞬時爆發', en: 'Instant Burst' },
      comment: {
        'zh-CN': '光速交卷. 刚回车就写完了. 甚至没看清过程.',
        'zh-TW': '光速交卷. 剛按完 Enter 就寫完了. 甚至沒看清過程.',
        en: 'Burst throughput (>= 300 tok/s); streaming finishes almost instantaneously.'
      }
    }
  ];

  const ELV91_TTFT_TIERS = [
    {
      id: 'instant',
      maxExclusive: 1,
      color: '#10B981',
      severity: 'good',
      glyph: '',
      title: { 'zh-CN': '秒回响应', 'zh-TW': '秒回回應', en: 'Instant First Token' },
      comment: {
        'zh-CN': '几乎无延迟. 回车刚按下去就开始往外蹦字了.',
        'zh-TW': '幾乎無延遲. 剛送出就開始往外蹦字了.',
        en: 'Minimal startup latency; tokens begin immediately.'
      }
    },
    {
      id: 'normal',
      maxExclusive: 10,
      color: '#10B981',
      severity: 'good',
      glyph: '',
      title: { 'zh-CN': '正常等待', 'zh-TW': '正常等待', en: 'Normal Wait' },
      comment: {
        'zh-CN': '属于常规反应时间. 稍微喘口气就来了.',
        'zh-TW': '屬於常規反應時間. 稍微喘口氣就來了.',
        en: 'Standard startup latency; brief breath before output begins.'
      }
    },
    {
      id: 'thinking',
      maxExclusive: 30,
      color: '#F59E0B',
      severity: 'warn',
      glyph: '',
      title: { 'zh-CN': '思考较久', 'zh-TW': '思考較久', en: 'Extended Thinking' },
      comment: {
        'zh-CN': '正在酝酿情绪. 遇到长上下文或深度思考时挺常见的.',
        'zh-TW': '正在醞釀情緒. 遇到長上下文或深度思考時挺常見的.',
        en: 'Warming up; common with long context prefill or deep reasoning.'
      }
    },
    {
      id: 'sluggish',
      maxExclusive: 60,
      color: '#F59E0B',
      severity: 'warn',
      glyph: '!',
      title: { 'zh-CN': '明显迟缓', 'zh-TW': '明顯遲緩', en: 'Noticeably Slow' },
      comment: {
        'zh-CN': '半分钟过去了还没动静. 手指已经开始忍不住想点取消了.',
        'zh-TW': '半分鐘過去了還沒動靜. 手指已經開始忍不住想點取消了.',
        en: 'Over 30 seconds without output; finger hovering over Cancel.'
      }
    },
    {
      id: 'agonizing',
      maxExclusive: 300,
      color: '#EF4444',
      severity: 'danger',
      glyph: '!',
      title: { 'zh-CN': '漫长煎熬', 'zh-TW': '漫長煎熬', en: 'Minute-Scale Wait' },
      comment: {
        'zh-CN': '等待时间正式跨入分钟级. 等得花都谢了. 别干盯着屏幕看了.',
        'zh-TW': '等待時間正式跨入分鐘級. 等得花都謝了. 別乾盯著螢幕看了.',
        en: 'Waiting has crossed into minutes; stop staring at the cursor.'
      }
    },
    {
      id: 'extreme',
      maxExclusive: 600,
      color: '#DC2626',
      severity: 'critical',
      glyph: '✕',
      title: { 'zh-CN': '极度漫长', 'zh-TW': '極度漫長', en: 'Extreme Wait' },
      comment: {
        'zh-CN': '已经等了 {elapsed}. 进度条仿佛静止. 活还得干. 这边建议先去隔壁开个 Claude、Codex 或豆包救救急吧.',
        'zh-TW': '已經等了 {elapsed}. 進度條彷彿靜止. 工作還得進行. 這邊建議先去隔壁開個 Claude、Codex 或豆包應急吧.',
        en: 'Waited {elapsed} with a frozen progress bar; consider switching to Claude, Codex, or Doubao if work cannot wait.'
      }
    },
    {
      id: 'century',
      maxExclusive: Infinity,
      color: '#DC2626',
      severity: 'critical',
      glyph: '✕',
      title: { 'zh-CN': '世纪等待', 'zh-TW': '世紀等待', en: 'Over 10 Minutes' },
      comment: {
        'zh-CN': '突破十分钟大关. 已经分不清是在推理还是在挂机. 别耽误干活了. 赶紧去用 Claude、Codex 或豆包吧.',
        'zh-TW': '突破十分鐘大關. 已經分不清是在推理還是在掛機. 別耽誤工作了. 趕緊去用 Claude、Codex 或豆包吧.',
        en: 'Over 10 minutes without a first token; unclear if reasoning or idling. Consider using Claude, Codex, or Doubao.'
      }
    }
  ];

  const ELV91_DURATION_TIERS = [
    {
      id: 'flash',
      maxExclusive: 5,
      color: '#10B981',
      severity: 'good',
      title: { 'zh-CN': '瞬时完成', 'zh-TW': '瞬時完成', en: 'Instant Finish' },
      comment: {
        'zh-CN': '刚眨眼就搞定了. 适合轻量化问答或小片段补全.',
        'zh-TW': '剛眨眼就搞定了. 適合輕量化問答或小片段補全.',
        en: 'Finished in a blink; well-suited for quick Q&A or short edits.'
      }
    },
    {
      id: 'routine',
      maxExclusive: 30,
      color: '#10B981',
      severity: 'good',
      title: { 'zh-CN': '常规耗时', 'zh-TW': '常規耗時', en: 'Routine Turn' },
      comment: {
        'zh-CN': '喝口水的功夫. 日常写段代码或改个 Bug 的正常节奏.',
        'zh-TW': '喝口水的工夫. 日常寫段程式碼或修個 Bug 的正常節奏.',
        en: 'Time for a sip of water; normal cadence for daily coding or bug fixes.'
      }
    },
    {
      id: 'deep',
      maxExclusive: 120,
      color: '#3B82F6',
      severity: 'fast',
      title: { 'zh-CN': '深度处理', 'zh-TW': '深度處理', en: 'Deep Work' },
      comment: {
        'zh-CN': '开始动真格了. 通常是在做长文输出或复杂逻辑推理.',
        'zh-TW': '開始動真格了. 通常是在做長文輸出或複雜邏輯推理.',
        en: 'Substantial turn duration; typical of long outputs or multi-step reasoning.'
      }
    },
    {
      id: 'long_run',
      maxExclusive: 600,
      color: '#F59E0B',
      severity: 'warn',
      title: { 'zh-CN': '长程运行', 'zh-TW': '長程運行', en: 'Long Run' },
      comment: {
        'zh-CN': '进入长线作战. 如果是大体量任务还算合理. 要是简单输出就有点磨叽了.',
        'zh-TW': '進入長線作戰. 如果是大體量任務還算合理. 要是簡單輸出就有點磨蹭了.',
        en: 'Multi-minute turn; reasonable for heavy tasks, sluggish if output was tiny.'
      }
    },
    {
      id: 'heavy',
      maxExclusive: 1800,
      color: '#F59E0B',
      severity: 'warn',
      title: { 'zh-CN': '重度攻坚', 'zh-TW': '重度攻堅', en: 'Heavy Grind' },
      comment: {
        'zh-CN': '跑了十几分钟大工程. 希望最终产出对得起这度电和耐心.',
        'zh-TW': '跑了十幾分鐘大工程. 希望最終產出對得起這度電和耐心.',
        en: '10–30 minute marathon; hopefully the result justifies the patience.'
      }
    },
    {
      id: 'marathon',
      maxExclusive: 3600,
      color: '#EF4444',
      severity: 'danger',
      title: { 'zh-CN': '超长耐久', 'zh-TW': '超長耐久', en: 'Ultra-Long' },
      comment: {
        'zh-CN': '半小时起步的持久战. 这已经不是在聊天. 是在跑批处理任务了.',
        'zh-TW': '半小時起步的持久戰. 這已經不是在聊天. 是在跑批次處理任務了.',
        en: 'Over 30 minutes; feels more like a batch pipeline than chat.'
      }
    },
    {
      id: 'overtime',
      maxExclusive: Infinity,
      color: '#DC2626',
      severity: 'critical',
      title: { 'zh-CN': '跨时鏖战', 'zh-TW': '跨時鏖戰', en: 'Over an Hour' },
      comment: {
        'zh-CN': '干了一个多小时. 建议结合真实进度与产出检查是否出现无意义空转.',
        'zh-TW': '跑了一個多小時. 建議結合真實進度與產出檢查是否出現無意義空轉.',
        en: 'Exceeded 60 minutes; worth checking actual progress vs idle stalls.'
      }
    }
  ];

  const ELV91_EFFICIENCY_GRADES = [
    {
      grade: 'S',
      glyph: '★',
      minInclusive: 90,
      color: '#8B5CF6',
      severity: 'epic',
      title: { 'zh-CN': 'S 级 · 帕累托最优', 'zh-TW': 'S 級 · 柏拉圖最優', en: 'Grade S · Optimal' },
      comment: {
        'zh-CN': '响应、吞吐、体量全线拉满. 几乎零摩擦的高效生产力状态.',
        'zh-TW': '回應、吞吐、體量全線拉滿. 幾乎零摩擦的高效生產力狀態.',
        en: 'Top response speed, throughput, and scale efficiency with minimal friction.'
      }
    },
    {
      grade: 'A',
      glyph: '',
      minInclusive: 75,
      color: '#3B82F6',
      severity: 'fast',
      title: { 'zh-CN': 'A 级 · 高效稳健', 'zh-TW': 'A 級 · 高效穩健', en: 'Grade A · High Efficiency' },
      comment: {
        'zh-CN': '发挥非常扎实. 时间和算力都花在了刀刃上. 干活很顺手.',
        'zh-TW': '發揮非常紮實. 時間和算力都花在了刀刃上. 做事很順手.',
        en: 'Solid responsiveness and throughput; compute well spent.'
      }
    },
    {
      grade: 'B',
      glyph: '●',
      minInclusive: 60,
      color: '#10B981',
      severity: 'good',
      title: { 'zh-CN': 'B 级 · 均衡达标', 'zh-TW': 'B 級 · 均衡達標', en: 'Grade B · Balanced' },
      comment: {
        'zh-CN': '整体表现中规中矩. 如果任务本身很重. 这个耗时完全在情理之中.',
        'zh-TW': '整體表現中規中矩. 如果任務本身很重. 這個耗時完全在情理之中.',
        en: 'Balanced overall; reasonable turnaround given task size.'
      }
    },
    {
      grade: 'C',
      glyph: '▲',
      minInclusive: 40,
      color: '#F59E0B',
      severity: 'warn',
      title: { 'zh-CN': 'C 级 · 边际递减', 'zh-TW': 'C 級 · 邊際遞減', en: 'Grade C · Mediocre' },
      comment: {
        'zh-CN': '效率开始打折了. 要么是任务确实吃重. 要么是前期思考等待磨蹭了半天.',
        'zh-TW': '效率開始打折了. 要麼是任務確實吃重. 要麼是前期思考等待磨蹭了半天.',
        en: 'Noticeable friction from either heavy workload or long initial waiting.'
      }
    },
    {
      grade: 'D',
      glyph: '!',
      minInclusive: 20,
      color: '#EF4444',
      severity: 'danger',
      title: { 'zh-CN': 'D 级 · 低效失衡', 'zh-TW': 'D 級 · 低效失衡', en: 'Grade D · Inefficient' },
      comment: {
        'zh-CN': '投入产出比偏低. 明显感觉在空转等进度. 体感已经开始烦躁了.',
        'zh-TW': '投入產出比偏低. 明顯感覺在空轉等進度. 體感已經開始煩躁了.',
        en: 'Low efficiency relative to wait time; frustrating idle ratio.'
      }
    },
    {
      grade: 'F',
      glyph: '✕',
      minInclusive: 0,
      color: '#DC2626',
      severity: 'critical',
      title: { 'zh-CN': 'F 级 · 效能崩盘', 'zh-TW': 'F 級 · 效能崩盤', en: 'Grade F · Collapsed' },
      comment: {
        'zh-CN': '极其抽象的表现——活没干多少. 时间全耗在干等上了. 这边建议直接打开 Claude、Codex 或豆包救救急吧.',
        'zh-TW': '極其抽象的表現——事沒幹多少. 時間全耗在乾等上了. 這邊建議直接打開 Claude、Codex 或豆包應急吧.',
        en: 'Severe wait-to-output imbalance; consider using Claude, Codex, or Doubao if stalled.'
      }
    }
  ];

  function pickLeftClosedTier(tiers, value, lang = 'zh-CN') {
    const v = Number(value);
    if (!Number.isFinite(v) || v < 0) return null;
    for (const tier of tiers) {
      if (v < tier.maxExclusive) {
        return {
          id: tier.id,
          color: tier.color,
          severity: tier.severity,
          glyph: typeof tier.glyph === 'string' ? tier.glyph : '',
          title: pickI18nText(tier.title, lang),
          comment: pickI18nText(tier.comment, lang)
        };
      }
    }
    const last = tiers[tiers.length - 1];
    return {
      id: last.id,
      color: last.color,
      severity: last.severity,
      glyph: typeof last.glyph === 'string' ? last.glyph : '',
      title: pickI18nText(last.title, lang),
      comment: pickI18nText(last.comment, lang)
    };
  }

  function classifyStreamSpeedTier(streamSpeed, lang = 'zh-CN') {
    return pickLeftClosedTier(ELV91_STREAM_SPEED_TIERS, streamSpeed, lang);
  }

  function classifyTtftTier(ttftSec, lang = 'zh-CN') {
    return pickLeftClosedTier(ELV91_TTFT_TIERS, ttftSec, lang);
  }

  function classifyDurationTier(durationSec, lang = 'zh-CN') {
    return pickLeftClosedTier(ELV91_DURATION_TIERS, durationSec, lang);
  }

  function classifyEfficiencyGrade(score, lang = 'zh-CN') {
    const s = Number(score);
    if (!Number.isFinite(s) || s < 0) return null;
    for (const g of ELV91_EFFICIENCY_GRADES) {
      if (s >= g.minInclusive) {
        return {
          grade: g.grade,
          color: g.color,
          severity: g.severity,
          glyph: typeof g.glyph === 'string' ? g.glyph : '',
          title: pickI18nText(g.title, lang),
          comment: pickI18nText(g.comment, lang)
        };
      }
    }
    const last = ELV91_EFFICIENCY_GRADES[ELV91_EFFICIENCY_GRADES.length - 1];
    return {
      grade: last.grade,
      color: last.color,
      severity: last.severity,
      glyph: last.glyph || '✕',
      title: pickI18nText(last.title, lang),
      comment: pickI18nText(last.comment, lang)
    };
  }

  /**
   * 评估流式输出稳定性（必须同时满足采样点数 >= 15、纯流式耗时 > 2.0s 且真实间隔 CV <= 0.65）。
   * 若缺少实际间隔波动数据，不要凭直觉或流式均速给出平稳勾选。
   */
  function computeStreamStability(input = {}) {
    if (input && (input.isSyntheticPoll === true || input.sampleSource === 'poll' || input.sampleSource === 'synthetic')) {
      const streamingSec = Number(input.streamingSec);
      return {
        isStable: false,
        chunks: 0,
        streamingSec: Number.isFinite(streamingSec) ? streamingSec : null,
        intervalCv: null,
        reason: 'synthetic_poll_unsupported'
      };
    }
    const chunks = Number(input.chunkCount ?? input.chunks ?? 0);
    const streamingSec = Number(input.streamingSec);
    let intervalCv = (input.intervalCv !== undefined && input.intervalCv !== null && Number.isFinite(Number(input.intervalCv)) && Number(input.intervalCv) >= 0)
      ? Number(input.intervalCv)
      : null;

    if (intervalCv === null && Array.isArray(input.chunkIntervalsMs)) {
      const valid = input.chunkIntervalsMs.map(Number).filter(v => Number.isFinite(v) && v >= 0);
      if (valid.length >= 14) {
        const mean = valid.reduce((s, v) => s + v, 0) / valid.length;
        if (mean > 0) {
          const variance = valid.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / valid.length;
          intervalCv = Math.sqrt(variance) / mean;
        } else {
          intervalCv = 0;
        }
      }
    }

    if (!Number.isFinite(streamingSec) || streamingSec <= 2.0) {
      return {
        isStable: false,
        chunks: Number.isFinite(chunks) ? chunks : 0,
        streamingSec: Number.isFinite(streamingSec) ? streamingSec : null,
        intervalCv: intervalCv !== null ? Number(intervalCv.toFixed(3)) : null,
        reason: 'short_stream'
      };
    }
    if (!Number.isFinite(chunks) || chunks < 15) {
      return {
        isStable: false,
        chunks: Number.isFinite(chunks) ? chunks : 0,
        streamingSec,
        intervalCv: intervalCv !== null ? Number(intervalCv.toFixed(3)) : null,
        reason: 'insufficient_chunks'
      };
    }
    if (intervalCv === null) {
      return {
        isStable: false,
        chunks,
        streamingSec,
        intervalCv: null,
        reason: 'missing_interval_evidence'
      };
    }
    const isStable = intervalCv <= 0.65;
    return {
      isStable,
      chunks,
      streamingSec,
      intervalCv: Number(intervalCv.toFixed(3)),
      reason: isStable ? 'stable' : 'high_variance'
    };
  }

  /**
   * 计算综合体验指数 E ∈ [0, 100]（Weber-Fechner + Hill Log-Logistic + Cobb-Douglas）。
   * 若缺少必需指标或满足极端小样本门槛（outputTokens < 15 && totalDurationSec < 2），不强行补造分数。
   */
  function calculateExperienceScore(input = {}, lang = 'zh-CN') {
    const outRaw = input.outputTokens;
    const outputTokens = (outRaw !== undefined && outRaw !== null && Number.isFinite(Number(outRaw))) ? Number(outRaw) : null;
    const inRaw = input.totalInputTokens ?? input.inputTokens;
    const inputTokens = (inRaw !== undefined && inRaw !== null && Number.isFinite(Number(inRaw)) && Number(inRaw) > 0) ? Number(inRaw) : null;
    const ttftRaw = input.ttftSec ?? input.ttft;
    const ttftSec = (ttftRaw !== undefined && ttftRaw !== null && Number.isFinite(Number(ttftRaw)) && Number(ttftRaw) >= 0) ? Number(ttftRaw) : null;
    const durRaw = input.totalDurationSec ?? input.durationSec ?? input.duration;
    const totalDurationSec = (durRaw !== undefined && durRaw !== null && Number.isFinite(Number(durRaw)) && Number(durRaw) > 0) ? Number(durRaw) : null;

    let streamSpeed = (input.streamSpeed !== undefined && input.streamSpeed !== null && Number.isFinite(Number(input.streamSpeed)) && Number(input.streamSpeed) > 0)
      ? Number(input.streamSpeed)
      : ((input.streamingTps !== undefined && input.streamingTps !== null && Number.isFinite(Number(input.streamingTps)) && Number(input.streamingTps) > 0)
        ? Number(input.streamingTps)
        : null);

    const streamSecRaw = input.streamingSec;
    let streamingSec = (streamSecRaw !== undefined && streamSecRaw !== null && Number.isFinite(Number(streamSecRaw)) && Number(streamSecRaw) > 0)
      ? Number(streamSecRaw)
      : ((totalDurationSec !== null && ttftSec !== null && totalDurationSec > ttftSec + 0.01) ? Number((totalDurationSec - ttftSec).toFixed(4)) : null);

    if (streamSpeed === null && outputTokens !== null && outputTokens > 0 && streamingSec !== null && streamingSec >= 0.05) {
      streamSpeed = outputTokens / streamingSec;
    }

    if ((outputTokens !== null && outputTokens < 15) || (streamingSec !== null && streamingSec < 0.5)) {
      return {
        available: false,
        skippedReason: 'insufficient_sample',
        score: null,
        grade: null,
        tier: null,
        ruleVersion: ELV91_SCORE_RULE_VERSION
      };
    }

    if (outputTokens === null || ttftSec === null || totalDurationSec === null || streamSpeed === null || !Number.isFinite(streamSpeed) || streamSpeed <= 0) {
      return {
        available: false,
        skippedReason: 'missing_metrics',
        score: null,
        grade: null,
        tier: null,
        ruleVersion: ELV91_SCORE_RULE_VERSION
      };
    }

    const N_work = inputTokens !== null
      ? Math.max(1, outputTokens + 0.15 * inputTokens)
      : Math.max(1, outputTokens);
    const C = Math.log10(1 + N_work);
    const gamma = 1 + 0.50 * Math.max(0, C - 2.3);
    const S_resp = 1 / (1 + Math.pow(ttftSec / (8 * gamma), 1.5));
    const S_speed = 1 / (1 + Math.pow(35 / Math.max(streamSpeed, 0.1), 1.4));
    const T_base = 5.0 + N_work / 25.0;
    const S_dur = 1 / (1 + Math.pow(totalDurationSec / (T_base * gamma), 1.2));
    const w1 = Math.min(0.40, Math.max(0.15, 0.40 - 0.10 * Math.max(0, C - 2.3)));
    const w2 = 0.35;
    const w3 = 1 - w1 - w2;
    const score = Math.round(100 * Math.pow(S_resp, w1) * Math.pow(S_speed, w2) * Math.pow(S_dur, w3) * 10) / 10;
    const clampedScore = Math.max(0, Math.min(100, score));
    const tier = classifyEfficiencyGrade(clampedScore, lang);

    return {
      available: true,
      skippedReason: null,
      score: clampedScore,
      grade: tier.grade,
      tier,
      ruleVersion: ELV91_SCORE_RULE_VERSION,
      basis: {
        N_work: Number(N_work.toFixed(1)),
        usedInputWeight: inputTokens !== null,
        C: Number(C.toFixed(4)),
        gamma: Number(gamma.toFixed(4)),
        S_resp: Number(S_resp.toFixed(4)),
        S_speed: Number(S_speed.toFixed(4)),
        T_base: Number(T_base.toFixed(2)),
        S_dur: Number(S_dur.toFixed(4)),
        w1: Number(w1.toFixed(4)),
        w2,
        w3: Number(w3.toFixed(4))
      }
    };
  }

  /**
   * 三阶段生成体验综合判定器。
   * 覆盖：等待首字(waiting) / 流式生成中(streaming) / 已完成(final) / 异常(canceled, failed, exceeded, network, idle)。
   * 严格执行：左闭右开区间、TTFT > 30s 木桶优先警示、样本不足与缺失兜底、真实间隔方差平稳判定、防错因/重连承诺。
   */
  function evaluateGenerationExperience(rawInput = {}, lang = 'zh-CN') {
    const isEn = lang !== 'zh-CN' && lang !== 'zh-TW';
    const isTw = lang === 'zh-TW';
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const outcome = String(input.outcomeStatus || input.status || '').toLowerCase();

    const rawElapsed = input.elapsedSec ?? input.waitingSec;
    const elapsedSec = (rawElapsed !== undefined && rawElapsed !== null && Number.isFinite(Number(rawElapsed)) && Number(rawElapsed) >= 0) ? Number(rawElapsed) : null;
    const rawTtft = input.ttftSec ?? input.ttft;
    const ttftSec = (rawTtft !== undefined && rawTtft !== null && Number.isFinite(Number(rawTtft)) && Number(rawTtft) >= 0) ? Number(rawTtft) : null;
    const rawDur = input.totalDurationSec ?? input.durationSec ?? input.duration;
    const totalDurationSec = (rawDur !== undefined && rawDur !== null && Number.isFinite(Number(rawDur)) && Number(rawDur) > 0) ? Number(rawDur) : null;
    const rawOut = input.outputTokens;
    const outputTokens = (rawOut !== undefined && rawOut !== null && Number.isFinite(Number(rawOut)) && Number(rawOut) >= 0) ? Number(rawOut) : null;

    let streamingSec = (input.streamingSec !== undefined && input.streamingSec !== null && Number.isFinite(Number(input.streamingSec)) && Number(input.streamingSec) >= 0)
      ? Number(input.streamingSec)
      : ((totalDurationSec !== null && ttftSec !== null && totalDurationSec > ttftSec) ? Number((totalDurationSec - ttftSec).toFixed(4)) : null);

    let streamSpeed = (input.streamSpeed !== undefined && input.streamSpeed !== null && Number.isFinite(Number(input.streamSpeed)) && Number(input.streamSpeed) > 0)
      ? Number(Number(input.streamSpeed).toFixed(1))
      : ((input.streamingTps !== undefined && input.streamingTps !== null && Number.isFinite(Number(input.streamingTps)) && Number(input.streamingTps) > 0)
        ? Number(Number(input.streamingTps).toFixed(1))
        : null);
    if (streamSpeed === null && outputTokens !== null && outputTokens > 0 && streamingSec !== null && streamingSec > 0) {
      streamSpeed = Number((outputTokens / streamingSec).toFixed(1));
    }

    const rawStreamSpeedUnclamped = streamSpeed;
    const rawOverallTpsUnclamped = (input.overallTps !== undefined && input.overallTps !== null && Number.isFinite(Number(input.overallTps)) && Number(input.overallTps) > 0)
      ? Number(Number(input.overallTps).toFixed(1))
      : ((outputTokens !== null && outputTokens > 0 && totalDurationSec !== null && totalDurationSec > 0) ? Number((outputTokens / totalDurationSec).toFixed(1)) : null);

    // 统一速度计算函数防护，过滤 > 1500 tok/s 异常速度
    const unifiedStreamCheck = computeUnifiedDisplaySpeed({
      outputTokens,
      ttftSec,
      streamingSec,
      durationSec: totalDurationSec,
      streamingTps: rawStreamSpeedUnclamped,
      tps: rawOverallTpsUnclamped,
      isSettledStream: input.isSettledStream,
      callId: input.callId || null
    }, { mode: 'streaming', lang, source: 'evaluateGenerationExperience', logAnomaly: false });
    const unifiedE2eCheck = computeUnifiedDisplaySpeed({
      outputTokens,
      ttftSec,
      streamingSec,
      durationSec: totalDurationSec,
      tps: rawOverallTpsUnclamped,
      callId: input.callId || null
    }, { mode: 'e2e', lang, source: 'evaluateGenerationExperience', logAnomaly: false });

    streamSpeed = (rawStreamSpeedUnclamped !== null && rawStreamSpeedUnclamped <= MAX_REASONABLE_TPS)
      ? rawStreamSpeedUnclamped
      : null;
    const overallTps = unifiedE2eCheck.valid ? unifiedE2eCheck.tps : null;
    const isSpeedAnomaly = Boolean(unifiedStreamCheck.isAnomaly || unifiedE2eCheck.isAnomaly);
    const speedAnomalyHint = isSpeedAnomaly ? getSpeedAnomalyHoverHint(lang) : '';

    const ttftRatioPct = (ttftSec !== null && totalDurationSec !== null && totalDurationSec > 0)
      ? Number((Math.min(100, Math.max(0, (ttftSec / totalDurationSec) * 100))).toFixed(1))
      : null;

    const ttftFormatted = ttftSec !== null ? formatHumanDuration(ttftSec, lang) : '—';
    const durationFormatted = totalDurationSec !== null ? formatHumanDuration(totalDurationSec, lang) : '—';
    const elapsedFormatted = elapsedSec !== null ? formatHumanDuration(elapsedSec, lang) : '—';

    let phase = input.phase || '';
    if (!phase) {
      if (outcome === 'remote_unavailable' || (input.isRemote === true && ttftSec === null && totalDurationSec === null && streamSpeed === null && !(outputTokens > 0))) phase = 'remote_unavailable';
      else if (outcome === 'queued') phase = 'queued';
      else if (outcome === 'canceled') phase = 'canceled';
      else if (['failed', 'exceeded', 'network', 'quota_exhausted', 'rate_limited', 'auth_error', 'service_unavailable'].includes(outcome) || input.error) phase = 'failed';
      else if (outcome === 'waiting' || (elapsedSec !== null && ttftSec === null && !outputTokens)) phase = 'waiting';
      else if (outcome === 'streaming') phase = 'streaming';
      else if (ttftSec !== null || totalDurationSec !== null || streamSpeed !== null || (outputTokens !== null && outputTokens > 0)) phase = 'final';
      else phase = 'idle';
    }

    // 队列等待态：前序生成尚未结束，不计入 TTFT 首字等待时钟
    if (phase === 'queued') {
      return {
        phase: 'queued',
        scoreRuleVersion: ELV91_SCORE_RULE_VERSION,
        badge: {
          text: isEn ? 'Queued' : (isTw ? '排隊中' : '排队中'),
          color: '#9CA3AF',
          severity: 'neutral',
          glyph: ''
        },
        shortTitle: isEn ? 'Queued' : (isTw ? '排隊中' : '排队中'),
        comment: isEn
          ? 'Message queued behind active turn; TTFT clock will start only after dispatch.'
          : (isTw ? '訊息排隊等待前序生成結束，尚未計入首字延遲.' : '消息排队等待前序生成结束，尚未计入首字延迟.'),
        subLabel: isEn ? 'Queued before dispatch' : (isTw ? '排隊等待調度' : '排队等待调度'),
        elapsedFormatted: '—',
        ttftFormatted: '—',
        durationFormatted: '—',
        ttftRatioPct: null,
        streamSpeed: null,
        overallTps: null,
        ttftTier: null,
        speedTier: null,
        durationTier: null,
        stability: computeStreamStability({}),
        efficiency: { available: false, skippedReason: 'queued', score: null, grade: null, tier: null, ruleVersion: ELV91_SCORE_RULE_VERSION }
      };
    }

    // 远程/云端对话且本地无轨迹数据
    if (phase === 'remote_unavailable') {
      return {
        phase: 'remote_unavailable',
        scoreRuleVersion: ELV91_SCORE_RULE_VERSION,
        badge: {
          text: isEn ? 'Remote' : (isTw ? '遠端對話' : '远程对话'),
          color: '#9CA3AF',
          severity: 'neutral',
          glyph: ''
        },
        shortTitle: isEn ? 'Remote Session' : (isTw ? '遠端對話無法測速' : '远程对话无法测速'),
        comment: isEn
          ? 'Remote/cloud conversation; no local trace is written, so latency and throughput cannot be measured.'
          : (isTw ? '目前為遠端/雲端對話，本機無寫入紀錄，無法取得耗時與輸出速度資料.' : '当前为远程/云端对话，本地无写入记录，无法获取耗时与输出速度数据.'),
        subLabel: isEn ? 'No local metrics available' : (isTw ? '本機無計量依據' : '本地无计量依据'),
        elapsedFormatted: '—',
        ttftFormatted: '—',
        durationFormatted: '—',
        ttftRatioPct: null,
        streamSpeed: null,
        overallTps: null,
        ttftTier: null,
        speedTier: null,
        durationTier: null,
        stability: computeStreamStability({}),
        efficiency: { available: false, skippedReason: 'remote_unavailable', score: null, grade: null, tier: null, ruleVersion: ELV91_SCORE_RULE_VERSION }
      };
    }

    // 异常 / 取消 / 空闲状态处理（不制造评分或速率）
    if (phase === 'idle') {
      return {
        phase: 'idle',
        scoreRuleVersion: ELV91_SCORE_RULE_VERSION,
        badge: {
          text: isEn ? 'Standby' : (isTw ? '待生成' : '待生成'),
          color: '#9CA3AF',
          severity: 'neutral',
          glyph: ''
        },
        shortTitle: isEn ? 'Standby' : '待生成',
        comment: isEn
          ? 'Waiting for model output to evaluate first-token wait and streaming throughput.'
          : (isTw ? '等待首次模型輸出產生首字延遲與純流式速度評估.' : '等待首次模型输出产生首字延迟与纯流式速度评估.'),
        subLabel: isEn ? 'No data yet' : (isTw ? '暫無即時生成資料' : '暂无本次生成数据'),
        elapsedFormatted: '—',
        ttftFormatted: '—',
        durationFormatted: '—',
        ttftRatioPct: null,
        streamSpeed: null,
        overallTps: null,
        ttftTier: null,
        speedTier: null,
        durationTier: null,
        stability: computeStreamStability({}),
        efficiency: { available: false, skippedReason: 'idle', score: null, grade: null, tier: null, ruleVersion: ELV91_SCORE_RULE_VERSION }
      };
    }

    if (phase === 'canceled' || phase === 'failed') {
      const isCanc = phase === 'canceled';
      const baseColor = isCanc ? '#9CA3AF' : '#EF4444';
      const titleTxt = isCanc
        ? (isEn ? 'Interrupted' : (isTw ? '已中斷' : '已中断'))
        : (isEn ? 'Request Failed' : (isTw ? '請求失敗' : '请求失败'));
      const reasonTxt = input.error ? String(input.error).slice(0, 120) : '';
      return {
        phase,
        scoreRuleVersion: ELV91_SCORE_RULE_VERSION,
        badge: { text: titleTxt, color: baseColor, severity: isCanc ? 'neutral' : 'danger', glyph: isCanc ? '⏸' : '✕' },
        shortTitle: titleTxt,
        comment: isCanc
          ? (isEn ? 'The request was canceled before normal completion; efficiency score is omitted.' : (isTw ? '本次請求未正常完成即中斷. 略過綜合評分.' : '本次请求未正常完成即中断. 跳过综合效率评分.'))
          : (reasonTxt || (isEn ? 'Request failed; throughput and efficiency score are omitted.' : (isTw ? '本次請求異常結束. 略過速度與綜合評分.' : '本次请求异常结束. 跳过速度与综合评分.'))),
        subLabel: ttftSec !== null
          ? (isEn ? `TTFT ${ttftFormatted} · Score omitted` : (isTw ? `首字 ${ttftFormatted} · 略過評分` : `首字 ${ttftFormatted} · 跳过综合评分`))
          : (isEn ? 'Score omitted' : (isTw ? '略過綜合評分' : '跳过综合评分')),
        elapsedFormatted,
        ttftFormatted,
        durationFormatted,
        ttftRatioPct,
        streamSpeed,
        overallTps,
        ttftTier: ttftSec !== null ? classifyTtftTier(ttftSec, lang) : null,
        speedTier: null,
        durationTier: totalDurationSec !== null ? classifyDurationTier(totalDurationSec, lang) : null,
        stability: computeStreamStability({}),
        efficiency: { available: false, skippedReason: phase, score: null, grade: null, tier: null, ruleVersion: ELV91_SCORE_RULE_VERSION }
      };
    }

    // 阶段 1：仍在等待首字 (waiting)
    if (phase === 'waiting') {
      const waitSec = elapsedSec ?? 0;
      const waitFmt = formatHumanDuration(waitSec, lang);
      const tTier = classifyTtftTier(waitSec, lang);
      let color = '#9CA3AF';
      let severity = 'neutral';
      let glyph = '';
      let shortTitle = isEn ? 'Awaiting First Token' : '等待首字';
      let comment = isEn
        ? `Waiting for response (${waitSec.toFixed(1)}s elapsed); rate evaluation paused.`
        : (isTw ? `正在等待回應. 已等待 ${waitSec.toFixed(1)}s. 尚未收到首個字元. 暫不評估速率.` : `正在等待响应. 已等待 ${waitSec.toFixed(1)}s. 尚未收到首个字符. 暂不评估速率.`);
      if (waitSec >= 10 && tTier) {
        color = tTier.color;
        severity = tTier.severity;
        glyph = tTier.glyph;
        shortTitle = tTier.title;
        const tplComment = tTier.comment.replace('{elapsed}', waitFmt);
        const suffix = isEn ? ` (${waitFmt} elapsed).` : (isTw ? ` 已累計等待 ${waitFmt}.` : ` 已累计等待 ${waitFmt}.`);
        comment = `${tplComment}${suffix}`;
      }
      return {
        phase: 'waiting',
        scoreRuleVersion: ELV91_SCORE_RULE_VERSION,
        badge: { text: shortTitle, color, severity, glyph },
        shortTitle,
        comment,
        subLabel: isEn ? 'First token pending · Timing' : (isTw ? '首字未達 · 計時中' : '首字未达 · 计时中'),
        elapsedFormatted: waitFmt,
        ttftFormatted: waitFmt,
        durationFormatted: '—',
        ttftRatioPct: null,
        streamSpeed: null,
        overallTps: null,
        ttftTier: tTier,
        speedTier: null,
        durationTier: null,
        stability: computeStreamStability({}),
        efficiency: { available: false, skippedReason: 'waiting', score: null, grade: null, tier: null, ruleVersion: ELV91_SCORE_RULE_VERSION }
      };
    }

    // 已拿到首字之后（streaming 或 final）先算核心组件
    const ttftTier = ttftSec !== null ? classifyTtftTier(ttftSec, lang) : null;
    const speedTier = streamSpeed !== null ? classifyStreamSpeedTier(streamSpeed, lang) : null;
    const durationTier = totalDurationSec !== null ? classifyDurationTier(totalDurationSec, lang) : null;
    const stability = computeStreamStability({
      chunkCount: input.chunkCount ?? input.chunks,
      chunkIntervalsMs: input.chunkIntervalsMs,
      intervalCv: input.intervalCv,
      streamingSec,
      sampleSource: input.sampleSource,
      isSyntheticPoll: input.isSyntheticPoll
    });
    const efficiency = phase === 'final'
      ? calculateExperienceScore({
        outputTokens,
        inputTokens: input.totalInputTokens ?? input.inputTokens,
        ttftSec,
        streamingSec,
        totalDurationSec,
        streamSpeed
      }, lang)
      : { available: false, skippedReason: 'streaming', score: null, grade: null, tier: null, ruleVersion: ELV91_SCORE_RULE_VERSION };

    // 按规则 2 / 3 / 4 判断实时速度与首字等待展示评价
    const isLongTtft = ttftSec !== null && ttftSec > 30;
    const lowStreamTokens = outputTokens !== null && outputTokens < 15;
    const shortStreamTime = streamingSec !== null && streamingSec < 0.5;
    const hasMissingSpeed = streamSpeed === null;
    const isShortStreamOnly = !lowStreamTokens && shortStreamTime;
    const isSampleSparse = lowStreamTokens || shortStreamTime;
    const isReliableSpeed = !(isSampleSparse || hasMissingSpeed);
    const shortWindowEstimateSpeed = (isSampleSparse && streamSpeed !== null && streamSpeed <= MAX_REASONABLE_TPS) ? streamSpeed : null;

    let evalColor = '#9CA3AF';
    let evalSeverity = 'neutral';
    let evalGlyph = '';
    let evalTitle = '';
    let evalComment = '';
    let subLabel = '';

    const ratioSuffix = ttftRatioPct !== null
      ? (isEn ? ` (${ttftRatioPct}% of turn)` : (isTw ? `佔總耗時 ${ttftRatioPct}%` : `占用了 ${ttftRatioPct}% 的时间`))
      : '';
    const stableSuffix = stability.isStable
      ? (isEn ? ' · Steady output' : (isTw ? ' · 輸出平穩' : ' · 输出平稳'))
      : '';

    if (isLongTtft) {
      // 规则 2：首字 > 30s 木桶优先警示规则（若流式样本过短或无有效速率，不把短窗口突发换算当作后续极快）
      evalColor = ttftTier.color;
      evalSeverity = ttftTier.severity;
      evalGlyph = ttftTier.glyph;
      const baseWaitComment = ttftTier.comment.replace('{elapsed}', ttftFormatted);
      if (hasMissingSpeed || isSampleSparse) {
        evalTitle = ttftTier.title;
        if (isShortStreamOnly && shortWindowEstimateSpeed !== null) {
          evalComment = isEn
            ? `${baseWaitComment} First token took ${ttftFormatted}${ratioSuffix ? ` (${ratioSuffix})` : ''}; streaming window too short (${streamingSec.toFixed(2)}s across ${outputTokens} tokens), short-window speed omitted.`
            : (isTw ? `${baseWaitComment} 首字苦等 ${ttftFormatted}${ratioSuffix ? `（${ratioSuffix}）` : ''}. 流式持續時間過短（僅 ${streamingSec.toFixed(2)}s，共輸出 ${outputTokens} tokens），不作高速評級.` : `${baseWaitComment} 首字苦等 ${ttftFormatted}${ratioSuffix ? `（${ratioSuffix}）` : ''}. 流式持续时间过短（仅 ${streamingSec.toFixed(2)}s，共输出 ${outputTokens} tokens），不作高速评级.`);
          subLabel = isEn
            ? `TTFT ${ttftFormatted} · Short stream (${streamingSec.toFixed(2)}s)`
            : (isTw ? `首字 ${ttftFormatted} · 短時窗樣本 (${streamingSec.toFixed(2)}s)` : `首字 ${ttftFormatted} · 短窗口样本 (${streamingSec.toFixed(2)}s)`);
        } else {
          evalComment = isEn
            ? `${baseWaitComment} First token took ${ttftFormatted}${ratioSuffix ? ` (${ratioSuffix})` : ''}; streaming throughput unavailable.`
            : (isTw ? `${baseWaitComment} 首字苦等 ${ttftFormatted}${ratioSuffix ? `（${ratioSuffix}）` : ''}. 暫無有效後續流速資料.` : `${baseWaitComment} 首字苦等 ${ttftFormatted}${ratioSuffix ? `（${ratioSuffix}）` : ''}. 暂无有效后续流速数据.`);
          subLabel = isEn
            ? `TTFT ${ttftFormatted} · Rate unavailable`
            : (isTw ? `首字 ${ttftFormatted} · 暫無有效流速` : `首字 ${ttftFormatted} · 暂无有效流速`);
        }
      } else if (streamSpeed >= 30) {
        const fastPhrase = streamSpeed >= 80
          ? (isEn ? 'Fast Stream' : (isTw ? '後續極快' : '后续极快'))
          : (isEn ? 'Steady Stream' : (isTw ? '後續流暢' : '后续流畅'));
        evalTitle = `${ttftTier.title} · ${fastPhrase}`;
        evalComment = isEn
          ? `${baseWaitComment} Though streaming reached ${streamSpeed} tok/s, waiting ${ttftFormatted} took ${ttftRatioPct != null ? ttftRatioPct + '%' : 'most'} of total time.`
          : (isTw ? `${baseWaitComment} 雖然開始吐字後速率達 ${streamSpeed} tok/s. 但首字苦等 ${ttftFormatted}${ratioSuffix ? ` ${ratioSuffix}` : ''}.` : `${baseWaitComment} 虽然开始吐字后速率达 ${streamSpeed} tok/s. 但首字苦等 ${ttftFormatted}${ratioSuffix ? ` ${ratioSuffix}` : ''}.`);
        subLabel = (isEn ? `TTFT ${ttftFormatted} · Stream ${streamSpeed} tok/s` : `首字 ${ttftFormatted} · 流式 ${streamSpeed} tok/s`) + stableSuffix;
      } else {
        const worseTitle = streamSpeed < 1 && speedTier ? speedTier.title : `${ttftTier.title} · ${isEn ? 'Slow Stream' : (isTw ? '後續也慢' : '后续也慢')}`;
        evalTitle = worseTitle;
        evalComment = isEn
          ? `${baseWaitComment} Subsequent streaming also crawled at ${streamSpeed} tok/s.`
          : (isTw ? `${baseWaitComment} 開始吐字後速率也僅有 ${streamSpeed} tok/s.` : `${baseWaitComment} 开始吐字后速率也仅有 ${streamSpeed} tok/s.`);
        subLabel = (isEn ? `TTFT ${ttftFormatted} · Stream ${streamSpeed} tok/s` : `首字 ${ttftFormatted} · 流式 ${streamSpeed} tok/s`) + stableSuffix;
      }
    } else if (isSampleSparse || hasMissingSpeed) {
      // 规则 3：样本/数据不足兜底（严格区分“仅输出字少”与“流式持续时间过短”）
      evalColor = '#9CA3AF';
      evalSeverity = 'neutral';
      evalGlyph = '⏳';
      evalTitle = isShortStreamOnly
        ? (isEn ? 'Short Stream Sample' : (isTw ? '流式時長過短' : '流式时长过短'))
        : (isEn ? 'Insufficient Sample' : (isTw ? '樣本過少' : '样本过少'));
      if (hasMissingSpeed) {
        evalComment = isEn
          ? `TTFT was ${ttftFormatted}; missing effective streaming window or token count to compute throughput.`
          : (isTw ? `本次首字耗時 ${ttftFormatted}. 缺少有效流式階段耗時或輸出量. 暫不計算流式速率.` : `本次首字耗时 ${ttftFormatted}. 缺少有效流式阶段耗时或输出量. 暂不计算流式速率.`);
      } else if (isShortStreamOnly) {
        evalComment = isEn
          ? `Streaming duration too short (${streamingSec.toFixed(2)}s across ${outputTokens} tokens); short-window speed is omitted from main display.`
          : (isTw ? `流式持續時間過短（僅 ${streamingSec.toFixed(2)}s，共輸出 ${outputTokens} tokens），短視窗速率易偏高，不作為主指標展示.` : `流式持续时间过短（仅 ${streamingSec.toFixed(2)}s，共输出 ${outputTokens} tokens），短窗口速率易偏高，不作为主指标展示.`);
      } else if (lowStreamTokens && !shortStreamTime) {
        evalComment = isEn
          ? `Too few output tokens (only ${outputTokens} tokens); speed metric is not representative.`
          : (isTw ? `字太少測不準. 本次僅輸出 ${outputTokens} tokens. 速率指標不具備參考價值.` : `字太少测不出. 本次仅输出 ${outputTokens} tokens. 速率指标不具备参考价值.`);
      } else {
        evalComment = isEn
          ? `Insufficient sample (only ${outputTokens} tokens & short ${streamingSec.toFixed(2)}s window); speed metric is not representative.`
          : (isTw ? `樣本過少測不準. 本次僅輸出 ${outputTokens} tokens 且流式耗時極短 (${streamingSec.toFixed(2)}s). 速率指標不具備參考價值.` : `样本不足测不出. 本次仅输出 ${outputTokens} tokens 且流式耗时极短 (${streamingSec.toFixed(2)}s). 速率指标不具备参考价值.`);
      }
      subLabel = ttftSec !== null
        ? (isEn ? `TTFT ${ttftFormatted} · Stability skipped` : (isTw ? `首字 ${ttftFormatted} · 略過穩定性評估` : `首字 ${ttftFormatted} · 跳过稳定性评估`))
        : (isEn ? 'Stability skipped' : (isTw ? '略過穩定性評估' : '跳过稳定性评估'));
    } else {
      // 规则 4：常规组合（TTFT <= 30s 且样本充足）
      evalColor = speedTier.color;
      evalSeverity = speedTier.severity;
      evalGlyph = speedTier.glyph;
      evalTitle = speedTier.title;
      const ttftExtra = (ttftSec !== null && ttftSec >= 10)
        ? (isEn ? ` (First token waited ${ttftFormatted}.)` : (isTw ? ` (首字等待了 ${ttftFormatted}.)` : ` (首字等待了 ${ttftFormatted}.)`))
        : '';
      evalComment = `${speedTier.comment}${ttftExtra}`;
      const ttftPart = ttftSec !== null ? `${isEn ? 'TTFT' : '首字'} ${ttftFormatted} · ` : '';
      subLabel = `${ttftPart}${isEn ? 'Stream' : '流式'} ${streamSpeed} tok/s${stableSuffix}`;
    }

    // 阶段 3 完成态主徽章：若 E 有效显示 E 分与等级；样本过少或缺失时显式兜底；流式进行中显示实时流速主档位
    let mainBadgeText = evalTitle;
    let mainBadgeColor = evalColor;
    let mainBadgeSeverity = evalSeverity;
    let mainBadgeGlyph = evalGlyph;
    let finalHeadline = evalTitle;
    let finalComment = evalComment;

    if (phase === 'final') {
      if (efficiency.available && efficiency.tier) {
        mainBadgeText = `${efficiency.score} ${isEn ? 'pts' : '分'} · ${efficiency.grade}`;
        mainBadgeColor = efficiency.tier.color;
        mainBadgeSeverity = efficiency.tier.severity;
        mainBadgeGlyph = efficiency.tier.glyph;
        finalHeadline = `${efficiency.score} ${isEn ? 'pts' : '分'} · ${efficiency.tier.title}`;
        finalComment = isLongTtft ? evalComment : efficiency.tier.comment;
      } else if (efficiency.skippedReason === 'insufficient_sample') {
        mainBadgeText = isShortStreamOnly
          ? (isEn ? 'Short Stream · No Score' : (isTw ? '時長過短 · 略過評分' : '流式过短 · 跳过综合评分'))
          : (isEn ? 'Sparse · No Score' : (isTw ? '樣本過少 · 略過評分' : '样本过少 · 跳过综合评分'));
        mainBadgeColor = isLongTtft ? evalColor : '#9CA3AF';
        mainBadgeSeverity = isLongTtft ? evalSeverity : 'neutral';
        mainBadgeGlyph = isLongTtft ? evalGlyph : '⏳';
        finalHeadline = mainBadgeText;
      } else {
        mainBadgeText = evalTitle;
      }
    }

    return {
      phase,
      scoreRuleVersion: ELV91_SCORE_RULE_VERSION,
      isSpeedAnomaly,
      speedAnomalyHint,
      unifiedSpeed: unifiedStreamCheck,
      badge: {
        text: mainBadgeText,
        color: mainBadgeColor,
        severity: mainBadgeSeverity,
        glyph: mainBadgeGlyph
      },
      shortTitle: finalHeadline,
      speedShortTitle: evalTitle,
      speedColor: evalColor,
      comment: finalComment,
      speedComment: evalComment,
      subLabel,
      elapsedFormatted,
      ttftFormatted,
      durationFormatted,
      ttftRatioPct,
      streamSpeed,
      overallTps,
      outputTokens,
      isSampleSparse,
      lowStreamTokens,
      shortStreamTime,
      isReliableSpeed,
      shortWindowEstimateSpeed,
      ttftTier,
      speedTier,
      durationTier,
      stability,
      efficiency
    };
  }

  /**
   * 规范化语义版本号用于严格相等判定
   * @param {string|null|undefined} rawVer
   * @returns {string}
   */
  function normalizeStrictVersion(rawVer) {
    return String(rawVer || '').trim().replace(/^v/i, '').toLowerCase();
  }

  /**
   * 计算更新流程的严格阶段状态，确保仅在已下载、待重启与新版已生效三态间精确流转
   * @param {Object} input
   * @returns {Object}
   */
  function computeStrictUpdateState(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const hasBridge = src.hasBridge !== false;
    const rendererVersion = String(src.rendererVersion || '').trim();
    const observedBackendVersion = String(src.backendVersion || src.liveHostVersion || src.ipcBackendVersion || '').trim();
    const normRenderer = normalizeStrictVersion(rendererVersion);
    const normBackend = normalizeStrictVersion(observedBackendVersion);
    const applyRes = src.applyResult && typeof src.applyResult === 'object' ? src.applyResult : null;
    const checkRes = src.checkResult && typeof src.checkResult === 'object' ? src.checkResult : null;
    const targetRaw = src.targetVersion || applyRes?.targetVersion || applyRes?.version || applyRes?.stagedVersion || checkRes?.latestVersion || null;
    const targetVersion = targetRaw ? String(targetRaw).trim() : null;
    const normTarget = normalizeStrictVersion(targetVersion);
    const actionPhase = String(src.actionPhase || 'idle').trim();
    const backendMismatch = Boolean(
      src.backendVersionMismatch ||
      (normRenderer && normBackend && normRenderer !== normBackend)
    );
    const pendingRestart = Boolean(src.pendingUpdateRestart);
    const lastError = src.lastError || (applyRes?.ok === false ? applyRes.error : null) || (checkRes?.ok === false ? checkRes.error : null) || null;
    const isDeferredAsarRestart = Boolean(
      (applyRes && applyRes.ok === true && (applyRes.deferredOnExit === true || applyRes.stagedForRestart === true)) ||
      (checkRes && checkRes.ok === true && (checkRes.deferredPendingRestart === true || checkRes.stagedForRestart === true))
    );
    const isNativePluginUpdate = Boolean(
      (applyRes && applyRes.ok === true && (applyRes.nativePluginUpdated === true || applyRes.replugRequired === true || applyRes.mode === 'native-plugin')) ||
      (checkRes && checkRes.ok === true && (checkRes.nativePluginUpdated === true || checkRes.replugRequired === true))
    );

    let stage = 'idle';
    if (!hasBridge) {
      stage = 'unavailable';
    } else if (actionPhase === 'checking') {
      stage = 'checking';
    } else if (actionPhase === 'downloading' || actionPhase === 'applying') {
      stage = 'downloading';
    } else if (actionPhase === 'error' || (applyRes && applyRes.ok === false) || (checkRes && checkRes.ok === false)) {
      stage = 'error';
    } else if (applyRes && applyRes.ok === true) {
      const isLiveStagedOnly = Boolean(
        !isDeferredAsarRestart &&
        !isNativePluginUpdate &&
        (applyRes.liveStaged === true || applyRes.diskInstalled === false || applyRes.mode === 'live') &&
        !applyRes.liveInjected
      );
      if (isLiveStagedOnly) {
        stage = 'downloaded';
      } else {
        const appliedTarget = normTarget || normalizeStrictVersion(applyRes.version || applyRes.installedVersion);
        const rendererAligned = Boolean(appliedTarget && normRenderer && normRenderer === appliedTarget);
        const backendAligned = Boolean(
          (appliedTarget && normBackend && normBackend === appliedTarget && !backendMismatch) ||
          (applyRes.liveInjected && applyRes.backendHotReloaded && rendererAligned && !backendMismatch)
        );
        const nativeHotReloadConfirmed = Boolean(isNativePluginUpdate && rendererAligned && backendAligned);
        stage = (!isDeferredAsarRestart && rendererAligned && backendAligned && (!pendingRestart || nativeHotReloadConfirmed))
          ? 'active'
          : 'pending_restart';
      }
    } else if (normTarget && src.updateActivatedTarget) {
      const targetAligned = Boolean(normRenderer === normTarget && normBackend === normTarget && !backendMismatch && !pendingRestart);
      if (checkRes?.livePendingReload && !targetAligned) {
        stage = 'downloaded';
      } else {
        stage = targetAligned ? 'active' : 'pending_restart';
      }
    } else if (checkRes && checkRes.ok === true) {
      if (checkRes.hasUpdate && checkRes.latestVersion) {
        stage = 'available';
      } else if (checkRes.livePendingReload) {
        stage = 'downloaded';
      } else if (checkRes.nativePluginUpdated || checkRes.replugRequired) {
        const nativeTarget = normTarget || normalizeStrictVersion(checkRes.installedVersion || checkRes.latestVersion);
        const alignedNow = Boolean(nativeTarget && normRenderer === nativeTarget && normBackend === nativeTarget && !backendMismatch);
        stage = alignedNow ? 'active' : 'pending_restart';
      } else if (checkRes.diskPendingRestart || checkRes.deferredPendingRestart || pendingRestart) {
        stage = 'pending_restart';
      } else {
        stage = 'latest';
      }
    } else if (pendingRestart) {
      stage = 'pending_restart';
    }

    return {
      stage,
      hasBridge,
      rendererVersion: rendererVersion || null,
      backendVersion: observedBackendVersion || null,
      backendSource: src.backendSource || null,
      backendMismatch,
      pendingRestart,
      deferredOnExit: isDeferredAsarRestart,
      nativePluginUpdated: isNativePluginUpdate,
      targetVersion,
      downloaded: stage === 'downloaded' || Boolean(applyRes?.ok && (applyRes.downloaded || applyRes.liveStaged || applyRes.diskInstalled || applyRes.nativePluginUpdated || applyRes.deferredOnExit || applyRes.stagedForRestart)),
      activeConfirmed: stage === 'active',
      error: lastError ? String(lastError) : null
    };
  }

  // Keep precision at the two endpoints. The footer can then distinguish a
  // small positive change from zero and a small remainder from full release.
  function compactionReleasePercent(before, after) {
    if (!(before > 0 && after > 0)) return null;
    const percent = Math.max(0, before - after) / before * 100;
    const rounded = Number(percent.toFixed(1));
    return rounded === 100 || rounded === 0 ? percent : rounded;
  }

  /**
   * 压缩终态单调保护：已确认的 completed 不被迟到 cancelled / failed / working 覆写；
   * 仅在明确 isNewTask 且 taskKey 变化时开启新代次；允许晚到可信完成证据纠正非用户主动取消的 cancelled / waiting_checkpoint。
   */
  function reconcileCompactionTerminalState(prevRecord, incomingPatch = {}, nowMs = Date.now()) {
    const workingPhases = new Set(['accepted', 'compacting', 'waiting_checkpoint', 'rehydrating']);
    const terminalPhases = new Set(['completed', 'cancelled', 'failed']);
    const prev = (prevRecord && typeof prevRecord === 'object') ? { ...prevRecord } : null;
    const patch = (incomingPatch && typeof incomingPatch === 'object') ? { ...incomingPatch } : {};
    const isNewTask = patch.isNewTask === true && (!prev || (patch.taskKey && patch.taskKey !== prev.taskKey));
    const nextPhase = patch.phase !== undefined ? patch.phase : (isNewTask ? 'idle' : prev?.phase || 'idle');

    if (prev && !isNewTask) {
      if (patch.taskKey && prev.taskKey && patch.taskKey !== prev.taskKey) {
        return { record: prev, ignored: true, reason: 'different_task' };
      }
      if (prev.phase === 'completed') {
        if (nextPhase !== 'completed') return { record: prev, ignored: true, reason: 'completed_terminal_protected' };
        if (patch.allowMetricsEnrich !== true) return { record: prev, ignored: true, reason: 'already_completed' };
        if (patch.afterTokens === prev.afterTokens && patch.afterTokensSource === prev.afterTokensSource) {
          return { record: prev, ignored: true, reason: 'metrics_unchanged' };
        }
        if (prev.afterTokensSource === 'actual') {
          return { record: prev, ignored: true, reason: 'actual_metrics_already_locked' };
        }
        if (patch.afterTokensSource !== 'actual' || !(readNonNegativeCount(patch.afterTokens) > 0)) {
          return { record: prev, ignored: true, reason: 'missing_actual_metrics' };
        }
      }
      if (terminalPhases.has(prev.phase) && workingPhases.has(nextPhase)) {
        return { record: prev, ignored: true, reason: 'settled_task_ignores_working' };
      }
      if (prev.phase === 'cancelled' && prev.terminalConfirmedBy === 'user_cancel' && nextPhase === 'completed' && patch.allowCorrection !== true) {
        return { record: prev, ignored: true, reason: 'user_cancel_preserved' };
      }
    }

    const isCompletedEnrich = Boolean(prev && !isNewTask && prev.phase === 'completed' && patch.allowMetricsEnrich === true);
    const cleanPatch = { ...patch };
    delete cleanPatch.isNewTask;
    delete cleanPatch.allowCorrection;
    delete cleanPatch.allowMetricsEnrich;

    const merged = {
      ...(isNewTask ? {
        cascadeId: prev?.cascadeId, startedAtMs: nowMs,
        completedAtMs: null, settledTaskKey: null, settledCheckpointIndex: null,
        checkpointIndexBefore: null, checkpointIndexAfter: null, baselineGeneratorCount: null,
        beforeTokens: null, afterTokens: null, afterTokensSource: null
      } : prev),
      ...cleanPatch,
      phase: nextPhase,
      updatedAtMs: nowMs
    };
    if (isCompletedEnrich && Number(prev.completedAtMs) > 0) {
      merged.completedAtMs = prev.completedAtMs;
    }
    const before = readNonNegativeCount(merged.beforeTokens), after = readNonNegativeCount(merged.afterTokens);
    if (before > 0 && after > 0) {
      const rel = Math.max(0, before - after);
      merged.releasedTokens = rel;
      merged.releasedPct = compactionReleasePercent(before, after);
    } else {
      merged.releasedTokens = null;
      merged.releasedPct = null;
    }
    if (terminalPhases.has(nextPhase)) {
      if (!(Number(merged.completedAtMs) > 0)) merged.completedAtMs = nowMs;
      merged.settledTaskKey = (isCompletedEnrich && prev.settledTaskKey) || merged.taskKey || null;
    } else if (isNewTask) {
      merged.completedAtMs = null;
      merged.settledTaskKey = null;
      merged.terminalConfirmedBy = null;
    }
    return { record: merged, ignored: false, reason: null };
  }

  /**
   * 汇总会话已确认压缩完成次数：
   * - 按 taskKey / checkpointIndexAfter 去重，严格排除 cancelled / failed / working
   * - 区分完整历史 (full) 与局部裁剪历史 (partial)，检查点数不自动等同成功压缩次数
   */
  function summarizeSessionCompactions({ records = [], checkpoints = [], hasFullHistory = false } = {}) {
    const seenKeys = new Set();
    const completedItems = [];
    let cancelledCount = 0;
    let failedCount = 0;

    for (const r of (Array.isArray(records) ? records : [])) {
      if (!r || typeof r !== 'object') continue;
      if (r.phase === 'cancelled') { cancelledCount += 1; continue; }
      if (r.phase === 'failed') { failedCount += 1; continue; }
      if (r.phase !== 'completed') continue;
      const dedupeKey = r.checkpointIndexAfter != null && Number.isInteger(Number(r.checkpointIndexAfter))
        ? `cp:${Number(r.checkpointIndexAfter)}`
        : (r.taskKey ? `task:${String(r.taskKey)}` : null);
      if (dedupeKey && seenKeys.has(dedupeKey)) continue;
      if (dedupeKey) seenKeys.add(dedupeKey);
      completedItems.push(r);
    }

    for (const cp of (Array.isArray(checkpoints) ? checkpoints : [])) {
      if (!cp || typeof cp !== 'object') continue;
      if (cp.completed !== true && cp.confirmed !== true) continue;
      const cpIdx = Number.isInteger(Number(cp.checkpointIndex ?? cp.index)) ? Number(cp.checkpointIndex ?? cp.index) : null;
      const dedupeKey = cpIdx !== null ? `cp:${cpIdx}` : (cp.eventId ? `ev:${cp.eventId}` : null);
      if (!dedupeKey || seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      completedItems.push({
        taskKey: cp.eventId || dedupeKey,
        phase: 'completed',
        checkpointIndexAfter: cpIdx,
        beforeTokens: cp.beforeTokens ?? null,
        afterTokens: cp.afterTokens ?? null,
        completedAtMs: cp.completedAtMs ?? cp.timestamp ?? null
      });
    }

    return {
      completedCount: completedItems.length,
      cancelledCount,
      failedCount,
      isCompleteHistory: Boolean(hasFullHistory),
      coverage: hasFullHistory ? 'full' : 'partial',
      items: completedItems
    };
  }

  /**
   * 回复尾标模型归属解析 (含 Neon Medium M533 映射、加权防末尾辅助子调用挤掉主模型、真实回退与多模型保留)
   */
  function resolveTurnFooterModelAttribution(calls = [], options = {}) {
    const list = Array.isArray(calls) ? calls.filter(Boolean) : [];
    const isTurnAggregate = options.isTurnAggregate !== false && list.length > 1;
    const cascadeConfigs = Array.isArray(options.cascadeModelConfigs) ? options.cascadeModelConfigs : [];
    const availableModels = options.availableModels || null;

    const resolveSingle = (c) => {
      if (!c || typeof c !== 'object') return { label: '', rawId: '', source: 'missing' };
      const direct = String(c.attributedModelLabel || c.modelLabel || '').trim();
      if (direct && !/^(未知|未知模型|unknown|unknown model)$/i.test(direct) && !/^model_placeholder_/i.test(direct)) {
        return { label: direct, rawId: String(c.modelExactId || c.model || ''), source: 'direct_label' };
      }
      const ph = resolvePlaceholderModelInfo(c, cascadeConfigs, availableModels);
      if (ph?.displayName && !/^(未知|未知模型|unknown|unknown model)$/i.test(ph.displayName)) {
        return { label: ph.displayName, rawId: ph.rawId || ph.rawPlaceholderId || '', source: ph.mappingSource || 'placeholder_map' };
      }
      const candidates = [c.modelExactId, c.stableModelId, c.rawModelId, c.modelRaw, c.model, c.chatModel?.modelDisplayName, c.chatModel?.responseModel, c.chatModel?.model]
        .filter(v => typeof v === 'string' && v.trim());
      for (const cand of candidates) {
        const clean = cand.trim();
        if (/^(未知|未知模型|unknown|unknown model)$/i.test(clean)) continue;
        for (const lk of buildLookupKeysForModel(clean)) {
          if (MODEL_USAGE_ID_FALLBACK_LABELS[lk]) {
            return { label: MODEL_USAGE_ID_FALLBACK_LABELS[lk], rawId: clean, source: 'fallback_label_map' };
          }
        }
        const bucket = resolveModelUsageBucket({ model: clean }, cascadeConfigs, availableModels);
        if (bucket?.isAttributed && bucket.variantLabel) {
          return { label: bucket.variantLabel, rawId: clean, source: 'usage_bucket' };
        }
        if (!/^model_placeholder_/i.test(clean) && !/^m\d+$/i.test(clean)) {
          return { label: clean, rawId: clean, source: 'raw_model_id' };
        }
      }
      return { label: '', rawId: candidates[0] || '', source: 'unresolved' };
    };

    if (!list.length) {
      return { label: '未知模型', models: [], isMixed: false, hasFallback: false, unknownReason: '本轮无可用请求记录', source: 'empty' };
    }

    if (!isTurnAggregate) {
      const target = list[list.length - 1];
      const one = resolveSingle(target);
      const reqText = String(target.requestedModel || '').trim();
      const hasFallback = Boolean(reqText && one.label && reqText.toLowerCase() !== one.label.toLowerCase());
      if (one.label) {
        return { label: one.label, models: [one.label], isMixed: false, hasFallback, unknownReason: '', source: one.source };
      }
      return {
        label: '未知模型',
        models: [],
        isMixed: false,
        hasFallback: false,
        unknownReason: one.rawId ? `未识别模型 ID · ${one.rawId}` : '该请求未返回可靠模型标识',
        source: 'unresolved'
      };
    }

    const weightByModel = new Map();
    let missingCount = 0;
    let hasFallback = false;
    for (const c of list) {
      const res = resolveSingle(c);
      if (!res.label) {
        missingCount += 1;
        continue;
      }
      const reqText = String(c.requestedModel || '').trim();
      if (reqText && reqText.toLowerCase() !== res.label.toLowerCase()) hasFallback = true;
      const weight = Math.max(1, Number(c.outputTokens || 0) * 4 + Number(c.totalTokens || 0));
      weightByModel.set(res.label, (weightByModel.get(res.label) || 0) + weight);
    }
    const sortedModels = Array.from(weightByModel.entries()).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    if (sortedModels.length === 1) {
      return {
        label: sortedModels[0],
        models: sortedModels,
        isMixed: false,
        hasFallback,
        unknownReason: missingCount > 0 ? `另有 ${missingCount} 条辅助子调用缺模型字段` : '',
        source: 'weighted_single'
      };
    }
    if (sortedModels.length > 1) {
      const lastCallModel = resolveSingle(list[list.length - 1]).label || sortedModels[0];
      return {
        label: `多模型 · ${sortedModels[0]} · ${sortedModels.length}模型`,
        models: sortedModels,
        lastCallModel,
        isMixed: true,
        hasFallback,
        unknownReason: '',
        source: 'weighted_multi'
      };
    }
    return {
      label: '未知模型',
      models: [],
      isMixed: false,
      hasFallback: false,
      unknownReason: '本轮全部请求均缺少可核验模型标识',
      source: 'unresolved'
    };
  }

  /**
   * 稳定对齐 DOM 回复工具栏与会话轮次列表。
   * 当 M > T（例如新回复 B 的工具栏已渲染，但时间线仍滞后在上一轮 A）时，
   * 不将 turns[0] 尾移错挂到最新工具栏；仅保留已有稳定归属或从头部顺序连续匹配的轮次，
   * 尾部未回填的工具栏返回 null，待迟到回填到达后再准确填充对应回复。
   */
  function alignTurnFootersWithTurns(toolbarMetaList = [], turnsList = [], options = {}) {
    const metas = Array.isArray(toolbarMetaList) ? toolbarMetaList : [];
    const turns = Array.isArray(turnsList) ? turnsList : [];
    const M = metas.length;
    const T = turns.length;
    const result = new Array(M).fill(null);
    if (M === 0 || T === 0) return result;

    const boundTurnKeys = new Set();
    if (M <= T) {
      // DOM 仅挂载末尾 M 条已生成回复时，从时间线尾部一对一精确对齐
      const offset = T - M;
      for (let i = 0; i < M; i++) {
        const tr = turns[offset + i];
        const k = tr?.turnKey ? String(tr.turnKey) : '';
        if (!tr || (k && boundTurnKeys.has(k))) continue;
        if (k) boundTurnKeys.add(k);
        result[i] = tr;
      }
      return result;
    }

    // M > T：优先保持同一会话内已有稳定 DOM 绑定，避免时间线滞后时清空已归属回复或错挂到新回复
    const targetSid = String(options.sessionId || '').trim();
    const turnsByKey = new Map();
    for (const tr of turns) {
      const k = tr?.turnKey ? String(tr.turnKey) : '';
      if (k && !turnsByKey.has(k)) turnsByKey.set(k, tr);
    }

    let preservedCount = 0;
    for (let i = 0; i < M; i++) {
      const meta = metas[i];
      if (!meta || typeof meta !== 'object') continue;
      const existingKey = String(meta.existingTurnKey || '').trim();
      const existingSid = String(meta.existingSessionId || '').trim();
      if (!existingKey) continue;
      if (targetSid && existingSid && existingSid !== targetSid) continue;
      const matched = turnsByKey.get(existingKey);
      if (!matched || boundTurnKeys.has(existingKey)) continue;
      boundTurnKeys.add(existingKey);
      result[i] = matched;
      preservedCount += 1;
    }

    // 兼容无权威时间线的纯 fallback 兜底（且无既有稳定绑定、无未入时间线的后续调用）：尾部单点对齐且不污染前置回复
    if (options.turnsSource === 'fallback' && preservedCount === 0 && !options.hasUnmappedLaterCalls) {
      const startIdx = M - T;
      for (let i = startIdx; i < M; i++) {
        const tr = turns[i - startIdx];
        const k = tr?.turnKey ? String(tr.turnKey) : '';
        if (!tr || (k && boundTurnKeys.has(k))) continue;
        if (k) boundTurnKeys.add(k);
        result[i] = tr;
      }
      return result;
    }

    // 剩余未绑定轮次仅在头部起始连续（turnIndex 从 1/0 开始或尚未出现矛盾绑定）时从前向后对齐，
    // 尾部新到达的工具栏（i >= T）保持 null，不复用上一轮模型与 Token。
    const firstTurnIdx = Number(turns[0]?.turnIndex);
    const startsFromHead = !Number.isFinite(firstTurnIdx) || firstTurnIdx <= 1;
    if (startsFromHead) {
      let nextTurnCursor = 0;
      for (let i = 0; i < M && nextTurnCursor < T; i++) {
        if (result[i]) {
          const boundIdx = turns.indexOf(result[i]);
          if (boundIdx >= nextTurnCursor) nextTurnCursor = boundIdx + 1;
          continue;
        }
        while (nextTurnCursor < T) {
          const cand = turns[nextTurnCursor];
          const k = cand?.turnKey ? String(cand.turnKey) : '';
          nextTurnCursor += 1;
          if (!cand || (k && boundTurnKeys.has(k))) continue;
          if (k) boundTurnKeys.add(k);
          result[i] = cand;
          break;
        }
      }
    } else if (preservedCount === 0) {
      // 既无已有稳定绑定又无法确认起始轮次时，全部留空待权威时间线回填，不猜测尾移
      return result;
    }

    return result;
  }

  /**
   * 图三「本机已记录用量」与模型时间线统一口径聚合：
   * - 同一日期范围、账号与来源筛选贯穿请求卡、Token 卡、费用卡与模型时间线
   * - 费用均值分母仅计实际纳入估价请求数；模型成功率分母仅计确定成功或错误结局请求，无样本为 null 中性态
   */
  function buildUsageOverviewReconciliation(calls = [], filters = {}) {
    const startDate = typeof filters.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(filters.startDate) ? filters.startDate : null;
    const endDate = typeof filters.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(filters.endDate) ? filters.endDate : null;
    const accountScopeKey = filters.accountScopeKey || 'all';
    const accountScopeKeyLower = String(accountScopeKey).trim().toLowerCase();
    const sourceFilter = String(filters.source || 'all').trim().toLowerCase();
    const tzOffsetMinutes = (
      filters.tzOffsetMinutes !== null
      && filters.tzOffsetMinutes !== undefined
      && typeof filters.tzOffsetMinutes !== 'boolean'
      && !(typeof filters.tzOffsetMinutes === 'string' && !filters.tzOffsetMinutes.trim())
      && Number.isFinite(Number(filters.tzOffsetMinutes))
    )
      ? Number(filters.tzOffsetMinutes)
      : undefined;

    const resolveCallDateKey = (c) => {
      if (typeof c.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(c.date)) return c.date.slice(0, 10);
      const rawNum = Number(c.timestampMs ?? c.tsMs ?? c.recordedAtMs ?? c.timestamp ?? c.updatedAt);
      if (Number.isFinite(rawNum) && rawNum > 0) {
        const ms = rawNum > 1e11 ? rawNum : rawNum * 1000;
        return formatLocalDateStr(new Date(ms), tzOffsetMinutes);
      }
      const rawStr = c.created_at || c.createdAt || c.recordedAt;
      if (typeof rawStr === 'string' && rawStr.trim()) {
        const parsedMs = Date.parse(rawStr);
        if (Number.isFinite(parsedMs) && parsedMs > 0) {
          return formatLocalDateStr(new Date(parsedMs), tzOffsetMinutes);
        }
      }
      return null;
    };

    const matched = [];
    const seenIds = new Set();
    for (const c of (Array.isArray(calls) ? calls : [])) {
      if (!c || typeof c !== 'object') continue;
      if (!filters.includeQuotaAutoStartProbes && isQuotaAutoStartProbeCall(c)) continue;
      const cid = c.callId
        ? `call:${String(c.callId).trim()}`
        : (c.responseId ? `resp:${String(c.responseId).trim()}` : null);
      if (cid && seenIds.has(cid)) continue;
      if (cid) seenIds.add(cid);

      const dKey = resolveCallDateKey(c);
      if (startDate && (!dKey || dKey < startDate)) continue;
      if (endDate && (!dKey || dKey > endDate)) continue;

      const cSrc = String(c.source || '').trim().toLowerCase() === 'cli' ? 'cli' : 'desktop';
      if (sourceFilter !== 'all' && cSrc !== sourceFilter) continue;

      const cAcct = (typeof c.accountScopeKey === 'string' && c.accountScopeKey.trim() && c.accountAttributionConfidence !== 'unattributed')
        ? c.accountScopeKey.trim().toLowerCase()
        : null;
      if (accountScopeKeyLower === 'unattributed') {
        if (cAcct !== null) continue;
      } else if (accountScopeKeyLower !== 'all') {
        if (cAcct !== accountScopeKeyLower) continue;
      }
      matched.push({ ...c, _resolvedDate: dKey || 'unknown' });
    }

    const reqCard = { total: 0, success: 0, error: 0, canceled: 0, streaming: 0, unknown: 0 };
    const tokCard = { grandTotal: 0, uncachedInput: 0, cacheWrite: 0, cacheRead: 0, totalInput: 0, output: 0, inputIncludesCache: true, cacheHitPct: null };
    const costCard = { totalCostUSD: 0, pricedCount: 0, unpricedCount: 0, avgCostUSD: null };
    const dailyBuckets = {};
    const modelTimeline = {};

    for (const c of matched) {
      reqCard.total += 1;
      const rawOut = String(c.outcomeStatus || '').toLowerCase();
      let bucketOutcome = 'unknown';
      if (c.status === 'streaming' || rawOut === 'streaming') bucketOutcome = 'streaming';
      else if (rawOut === 'canceled' || rawOut === 'cancelled') bucketOutcome = 'canceled';
      else if (c.error || ['failed', 'error', 'exceeded', 'rate_limited', 'quota_exhausted', 'network', 'service_unavailable', 'auth_error'].includes(rawOut)) bucketOutcome = 'error';
      else if (rawOut === 'success' || rawOut === 'final' || (!rawOut && c.status === 'final')) bucketOutcome = 'success';
      reqCard[bucketOutcome] += 1;

      const inp = Math.max(0, Number(c.inputTokens ?? c.input_tokens ?? 0) || 0);
      const cw = Math.max(0, Number(
        c.cacheCreationInputTokens
        ?? c.cache_creation_input_tokens
        ?? c.cache_creation_tokens
        ?? c.cacheWriteTokens
        ?? c.cacheCreationTokens
        ?? c.cacheWrite
        ?? 0
      ) || 0);
      const cr = Math.max(0, Number(c.cacheReadTokens ?? c.cacheTokens ?? c.cache_read_tokens ?? 0) || 0);
      const outp = Math.max(0, Number(c.outputTokens ?? c.output_tokens ?? 0) || 0);
      const tot = inp + cw + cr + outp;
      tokCard.uncachedInput += inp;
      tokCard.cacheWrite += cw;
      tokCard.cacheRead += cr;
      tokCard.totalInput += (inp + cw + cr);
      tokCard.output += outp;
      tokCard.grandTotal += tot;

      const rawCostValid = c.costUSD !== null
        && c.costUSD !== undefined
        && typeof c.costUSD !== 'boolean'
        && !(typeof c.costUSD === 'string' && !c.costUSD.trim())
        && Number.isFinite(Number(c.costUSD));
      let priced = Boolean(c.isPriced && rawCostValid);
      let costVal = priced ? Math.max(0, Number(c.costUSD)) : 0;
      if (!priced && c.isPriced !== false && tot > 0 && (c.model || c.modelExactId || c.modelLabel)) {
        const calc = calculateRequestApiCost(c.model ? c : { ...c, model: c.modelExactId || c.modelLabel });
        if (calc?.isPriced && Number.isFinite(Number(calc.costUSD))) {
          priced = true;
          costVal = Number(calc.costUSD);
        }
      }
      if (priced) {
        costCard.pricedCount += 1;
        costCard.totalCostUSD += costVal;
      } else {
        costCard.unpricedCount += 1;
      }

      const dKey = c._resolvedDate;
      if (!dailyBuckets[dKey]) {
        dailyBuckets[dKey] = { date: dKey, requests: 0, tokens: 0, costUSD: 0, pricedCount: 0 };
      }
      dailyBuckets[dKey].requests += 1;
      dailyBuckets[dKey].tokens += tot;
      if (priced) {
        dailyBuckets[dKey].costUSD += costVal;
        dailyBuckets[dKey].pricedCount += 1;
      }

      const mKey = String(c.modelLabel || c.attributedModelLabel || c.modelExactId || c.model || '未知模型').trim();
      if (!modelTimeline[mKey]) modelTimeline[mKey] = { model: mKey, total: 0, success: 0, error: 0, canceled: 0, streaming: 0, unknown: 0, decidedCount: 0, successRatePct: null, byDate: {} };
      const mt = modelTimeline[mKey];
      mt.total += 1;
      mt[bucketOutcome] += 1;
      if (!mt.byDate[dKey]) mt.byDate[dKey] = { date: dKey, total: 0, success: 0, error: 0, canceled: 0, streaming: 0, unknown: 0, decidedCount: 0, successRatePct: null };
      mt.byDate[dKey].total += 1;
      mt.byDate[dKey][bucketOutcome] += 1;
    }

    tokCard.cacheHitPct = tokCard.totalInput > 0 ? Number(((tokCard.cacheRead / tokCard.totalInput) * 100).toFixed(1)) : null;
    costCard.totalCostUSD = Number(costCard.totalCostUSD.toFixed(6));
    costCard.avgCostUSD = costCard.pricedCount > 0 ? Number((costCard.totalCostUSD / costCard.pricedCount).toFixed(6)) : null;

    for (const d of Object.values(dailyBuckets)) {
      d.costUSD = Number(d.costUSD.toFixed(6));
    }
    for (const mt of Object.values(modelTimeline)) {
      mt.decidedCount = mt.success + mt.error;
      mt.successRatePct = mt.decidedCount > 0 ? Number(((mt.success / mt.decidedCount) * 100).toFixed(1)) : null;
      for (const bd of Object.values(mt.byDate)) {
        bd.decidedCount = bd.success + bd.error;
        bd.successRatePct = bd.decidedCount > 0 ? Number(((bd.success / bd.decidedCount) * 100).toFixed(1)) : null;
      }
    }

    return {
      filters: { startDate, endDate, accountScopeKey, source: sourceFilter },
      isLocalRequestRecordOnly: true,
      requests: reqCard,
      tokens: tokCard,
      cost: costCard,
      dailyBuckets,
      modelTimeline
    };
  }

  /**
   * Orchestrator 角色与交接事件严格提取器：
   * - 配置只说明计划模型，不凭 Hydrogen、模型名、先后时间或下拉选项推断历史分工
   * - 仅当 sessionCalls / trajectoryEvents 存在可核验的显式角色或交接字段时才输出运行分工、交接与各角色统计
   * - 否则返回 configured_only / unrecorded，UI 展示已配置模型及「运行分工未记录」
   */
  function extractOrchestratorTelemetry({ cascadeModelConfigs = [], sessionCalls = [], trajectoryEvents = [] } = {}) {
    const cfgs = Array.isArray(cascadeModelConfigs) ? cascadeModelConfigs : [];
    const orchConfigs = cfgs.filter(c => c && (
      /orchestrator/i.test(String(c.label || c.modelId || c.model || ''))
      || c.orchestratorRole
      || c.plannerModel
      || c.executorModel
    ));
    let configuredPlannerModel = null;
    let configuredExecutorModel = null;
    for (const c of orchConfigs) {
      if (!configuredPlannerModel && c.plannerModel) configuredPlannerModel = String(c.plannerModel);
      if (!configuredExecutorModel && c.executorModel) configuredExecutorModel = String(c.executorModel);
    }

    const calls = Array.isArray(sessionCalls) ? sessionCalls : [];
    const events = Array.isArray(trajectoryEvents) ? trajectoryEvents : [];
    const seenCallIds = new Set();
    const roleStats = {
      planner: { role: 'planner', configuredModel: configuredPlannerModel, runtimeRecorded: false, callCount: 0, totalTokens: 0, durationSec: 0, costUSD: 0, activeIntervals: [], models: [] },
      executor: { role: 'executor', configuredModel: configuredExecutorModel, runtimeRecorded: false, callCount: 0, totalTokens: 0, durationSec: 0, costUSD: 0, activeIntervals: [], models: [] }
    };
    const roleModelSets = { planner: new Set(), executor: new Set() };
    const handoffs = [];
    const unattributedCalls = [];

    for (const c of calls) {
      if (!c || typeof c !== 'object') continue;
      const cid = String(c.callId || c.responseId || '').trim();
      if (cid && seenCallIds.has(cid)) continue;
      if (cid) seenCallIds.add(cid);

      const rawRole = String(c.orchestratorRole || c.verifiedOrchestratorRole || '').trim().toLowerCase();
      if (rawRole !== 'planner' && rawRole !== 'executor') {
        unattributedCalls.push(cid || null);
        continue;
      }
      const bucket = roleStats[rawRole];
      bucket.runtimeRecorded = true;
      bucket.callCount += 1;
      bucket.totalTokens += Number(c.totalTokens || ((Number(c.inputTokens || 0) + Number(c.cacheReadTokens || 0) + Number(c.outputTokens || 0))));
      const dur = Number(c.durationSec || 0);
      if (Number.isFinite(dur) && dur > 0) bucket.durationSec += dur;
      if (Number.isFinite(Number(c.costUSD))) bucket.costUSD += Number(c.costUSD);
      const mLbl = String(c.modelLabel || c.modelExactId || c.model || '').trim();
      if (mLbl) roleModelSets[rawRole].add(mLbl);
      const stMs = Number(c.startedAtMs ?? c.timestamp);
      const enMs = Number(c.completedAtMs ?? (Number.isFinite(stMs) && dur > 0 ? stMs + dur * 1000 : NaN));
      if (Number.isFinite(stMs) && Number.isFinite(enMs) && enMs >= stMs) {
        bucket.activeIntervals.push([stMs, enMs]);
      }
    }

    const seenHandoffIds = new Set();
    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue;
      const fromR = String(ev.fromRole || '').trim().toLowerCase();
      const toR = String(ev.toRole || '').trim().toLowerCase();
      if (!((fromR === 'planner' && toR === 'executor') || (fromR === 'executor' && toR === 'planner'))) continue;
      const evId = String(ev.eventId || `${fromR}->${toR}:${ev.stepIndex ?? ''}:${ev.timestamp ?? ''}`);
      if (seenHandoffIds.has(evId)) continue;
      seenHandoffIds.add(evId);
      handoffs.push({
        eventId: evId,
        fromRole: fromR,
        toRole: toR,
        actionLabel: String(ev.actionLabel || ev.summary || '').trim(),
        stepIndex: ev.stepIndex ?? null,
        timestamp: Number.isFinite(Number(ev.timestamp)) ? Number(ev.timestamp) : null
      });
    }
    handoffs.sort((a, b) => (Number(a.timestamp || 0) - Number(b.timestamp || 0)) || (Number(a.stepIndex || 0) - Number(b.stepIndex || 0)));

    let hasRoleOverlap = false;
    for (const [pStart, pEnd] of roleStats.planner.activeIntervals) {
      for (const [eStart, eEnd] of roleStats.executor.activeIntervals) {
        if (pStart < eEnd && eStart < pEnd) { hasRoleOverlap = true; break; }
      }
      if (hasRoleOverlap) break;
    }

    for (const rKey of ['planner', 'executor']) {
      roleStats[rKey].models = Array.from(roleModelSets[rKey]);
      roleStats[rKey].durationSec = Number(roleStats[rKey].durationSec.toFixed(2));
      roleStats[rKey].costUSD = Number(roleStats[rKey].costUSD.toFixed(6));
    }

    const normalizedEvents = handoffs.map(h => ({
      eventId: h.eventId,
      traceEventId: h.eventId,
      role: h.fromRole,
      type: 'handoff',
      from: h.fromRole,
      to: h.toRole,
      summary: h.actionLabel,
      stepIndex: h.stepIndex,
      timestamp: h.timestamp
    }));
    const plannerBusy = calls.some(c => c && String(c.orchestratorRole || c.verifiedOrchestratorRole || '').toLowerCase() === 'planner' && c.status === 'streaming');
    const executorBusy = calls.some(c => c && String(c.orchestratorRole || c.verifiedOrchestratorRole || '').toLowerCase() === 'executor' && c.status === 'streaming');

    const runtimeRecorded = roleStats.planner.runtimeRecorded || roleStats.executor.runtimeRecorded || handoffs.length > 0;
    const hasConfig = orchConfigs.length > 0 || Boolean(configuredPlannerModel || configuredExecutorModel);
    const status = runtimeRecorded ? 'recorded' : (hasConfig ? 'configured_only' : 'unrecorded');

    return {
      status,
      runtimeRecorded,
      hasConfig,
      hasRoleOverlap,
      plannerBusy,
      executorBusy,
      configuredPresets: orchConfigs.map(c => ({ modelId: c.modelId || c.model || null, label: c.label || null })),
      roles: roleStats,
      handoffs,
      events: normalizedEvents,
      unattributedCallCount: unattributedCalls.length
    };
  }

  // =========================================================================
  // 自动查询额度限速与冷却策略
  // 全局统一自动查额度开关、每轮实时统计（60s 最小间隔）、默认阻止插件直查 Google 内部接口
  // =========================================================================
  const VALID_AUTO_QUOTA_INTERVAL_MINUTES = Object.freeze([15, 30, 60]);
  const DEFAULT_AUTO_QUOTA_ENABLED = false;
  const DEFAULT_AUTO_QUOTA_INTERVAL_MIN = 15;
  const MIN_AUTO_QUOTA_BG_INTERVAL_MIN = 30;
  const DEFAULT_PER_TURN_QUOTA_STATS_ENABLED = false;
  const DEFAULT_DIRECT_BACKUP_QUOTA_QUERY_ENABLED = false;
  const PER_TURN_QUOTA_MIN_INTERVAL_MS = 60 * 1000;
  const PER_TURN_BASELINE_MAX_AGE_MS = 120 * 1000;
  const PER_TURN_AUTO_QUOTA_SOURCES = Object.freeze([
    'pre_turn',
    'pre_turn_composer_input',
    'pre_turn_submit',
    'pre_turn_composer_focus',
    'turn_end',
    'post_turn'
  ]);
  const PER_TURN_AUTO_QUOTA_SOURCE_SET = new Set(PER_TURN_AUTO_QUOTA_SOURCES);
  const CACHE_ONLY_AUTO_QUOTA_SOURCES = Object.freeze([
    'topbar_badge_cycle'
  ]);
  const CACHE_ONLY_AUTO_QUOTA_SOURCE_SET = new Set(CACHE_ONLY_AUTO_QUOTA_SOURCES);

  /**
   * 规范化自动查询额度设置，阻止任何低于 15 分钟的空闲间隔。
   */
  function normalizeAutoQuotaSettings(raw = {}) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const enabled = src.autoQuotaRefreshEnabled !== undefined
      ? Boolean(src.autoQuotaRefreshEnabled)
      : (src.enabled !== undefined ? Boolean(src.enabled) : DEFAULT_AUTO_QUOTA_ENABLED);
    const rawMin = Number(src.autoQuotaRefreshIntervalMin ?? src.intervalMin ?? DEFAULT_AUTO_QUOTA_INTERVAL_MIN);
    const intervalMin = VALID_AUTO_QUOTA_INTERVAL_MINUTES.includes(rawMin)
      ? rawMin
      : DEFAULT_AUTO_QUOTA_INTERVAL_MIN;
    const perTurnQuotaStatsEnabled = src.perTurnQuotaStatsEnabled !== undefined
      ? Boolean(src.perTurnQuotaStatsEnabled)
      : DEFAULT_PER_TURN_QUOTA_STATS_ENABLED;
    const directBackupAccountQuotaQueryEnabled = src.directBackupAccountQuotaQueryEnabled !== undefined
      ? Boolean(src.directBackupAccountQuotaQueryEnabled)
      : DEFAULT_DIRECT_BACKUP_QUOTA_QUERY_ENABLED;
    return {
      enabled,
      intervalMin,
      autoQuotaRefreshEnabled: enabled,
      autoQuotaRefreshIntervalMin: intervalMin,
      perTurnQuotaStatsEnabled,
      directBackupAccountQuotaQueryEnabled
    };
  }

  /**
   * 计算统一关卡生效的最短间隔：前台 >= 设定值（默认 15 分钟），后台 >= max(30 分钟, 设定值)。
   */
  function resolveAutoQuotaMinIntervalMs(intervalMin = DEFAULT_AUTO_QUOTA_INTERVAL_MIN, isBackground = false) {
    const norm = normalizeAutoQuotaSettings({ intervalMin }).intervalMin;
    const effectiveMin = isBackground ? Math.max(MIN_AUTO_QUOTA_BG_INTERVAL_MIN, norm) : Math.max(DEFAULT_AUTO_QUOTA_INTERVAL_MIN, norm);
    return effectiveMin * 60 * 1000;
  }

  function isPerTurnAutoQuotaSource(source) {
    const s = String(source || '').trim().toLowerCase();
    if (!s) return false;
    return PER_TURN_AUTO_QUOTA_SOURCE_SET.has(s) || s.startsWith('pre_turn_') || s.startsWith('post_turn');
  }

  function isCacheOnlyAutoQuotaSource(source) {
    const s = String(source || '').trim().toLowerCase();
    if (!s) return false;
    return CACHE_ONLY_AUTO_QUOTA_SOURCE_SET.has(s);
  }

  /**
   * 创建全局唯一自动查询额度关卡：所有非手动额度查询均须经由此处判定。
   * - 空闲自动轮询：受 15/30/60 分钟（后台 >=30 分钟）统一限速；
   * - 对话前后（pre_turn / post_turn / turn_end）：受「自动查询额度」总开关 +「每轮额度统计」双开关控制，
   *   开启时不受 15 分钟限制，但两次刷新之间至少间隔 60 秒（走官方 language_server）；关闭时改走本地估算。
   */
  function createAutoQuotaGate(initialSettings = {}) {
    let settings = normalizeAutoQuotaSettings(initialSettings);
    let lastAutoQueryAtMs = 0;
    let lastTurnQueryAtMs = 0;
    let lastManualQueryAtMs = 0;
    const consumedResetKeys = new Set();
    const requestLog = [];
    const MAX_LOG = 240;

    const pushLog = (entry) => {
      requestLog.push(entry);
      if (requestLog.length > MAX_LOG) {
        requestLog.splice(0, requestLog.length - MAX_LOG);
      }
    };

    const evaluate = (req = {}, consume = false) => {
      const evalRawNow = (req.nowMs !== null && req.nowMs !== undefined && typeof req.nowMs !== 'boolean' && !(typeof req.nowMs === 'string' && !req.nowMs.trim()))
        ? Number(req.nowMs)
        : NaN;
      const nowMs = (Number.isFinite(evalRawNow) && evalRawNow > 0)
        ? (evalRawNow < 1e11 ? Math.round(evalRawNow * 1000) : Math.round(evalRawNow))
        : Date.now();
      const manual = req.manual === true;
      const source = String(req.source || (manual ? 'manual_refresh' : 'auto_poll')).trim() || 'auto_poll';
      const isBackground = Boolean(req.isBackground);
      const resetKey = req.resetKey ? String(req.resetKey).trim() : '';
      const channel = String(req.channel || 'language_server').trim() || 'language_server';
      const directGoogleApi = Boolean(req.directGoogleApi);
      const eff = normalizeAutoQuotaSettings({
        enabled: req.enabled !== undefined ? req.enabled : settings.enabled,
        intervalMin: req.intervalMin !== undefined ? req.intervalMin : settings.intervalMin,
        perTurnQuotaStatsEnabled: req.perTurnQuotaStatsEnabled !== undefined
          ? req.perTurnQuotaStatsEnabled
          : settings.perTurnQuotaStatsEnabled,
        directBackupAccountQuotaQueryEnabled: req.directBackupAccountQuotaQueryEnabled !== undefined
          ? req.directBackupAccountQuotaQueryEnabled
          : settings.directBackupAccountQuotaQueryEnabled
      });

      if (manual) {
        if (consume) {
          lastManualQueryAtMs = nowMs;
          pushLog({
            atMs: nowMs,
            atIso: new Date(nowMs).toISOString(),
            source,
            manual: true,
            isBackground,
            channel,
            directGoogleApi,
            allowed: true,
            reason: 'manual'
          });
        }
        return {
          allowed: true,
          manual: true,
          source,
          channel,
          directGoogleApi,
          reason: 'manual',
          enabled: eff.enabled,
          perTurnQuotaStatsEnabled: eff.perTurnQuotaStatsEnabled,
          intervalMin: eff.intervalMin,
          minIntervalMs: 0,
          retryAfterMs: 0,
          nextAllowedAtMs: nowMs,
          useCacheOnly: false
        };
      }

      if (!eff.enabled) {
        const res = {
          allowed: false,
          manual: false,
          source,
          channel,
          directGoogleApi,
          reason: 'auto_quota_disabled',
          enabled: false,
          perTurnQuotaStatsEnabled: eff.perTurnQuotaStatsEnabled,
          intervalMin: eff.intervalMin,
          minIntervalMs: resolveAutoQuotaMinIntervalMs(eff.intervalMin, isBackground),
          retryAfterMs: Infinity,
          nextAllowedAtMs: null,
          useCacheOnly: true
        };
        if (consume) {
          pushLog({
            atMs: nowMs,
            atIso: new Date(nowMs).toISOString(),
            source,
            manual: false,
            isBackground,
            channel,
            directGoogleApi,
            allowed: false,
            reason: res.reason
          });
        }
        return res;
      }

      if (isPerTurnAutoQuotaSource(source)) {
        if (!eff.perTurnQuotaStatsEnabled) {
          const res = {
            allowed: false,
            manual: false,
            source,
            channel,
            directGoogleApi,
            reason: 'per_turn_stats_disabled',
            enabled: true,
            perTurnQuotaStatsEnabled: false,
            intervalMin: eff.intervalMin,
            minIntervalMs: PER_TURN_QUOTA_MIN_INTERVAL_MS,
            retryAfterMs: 0,
            nextAllowedAtMs: null,
            useCacheOnly: true
          };
          if (consume) {
            pushLog({
              atMs: nowMs,
              atIso: new Date(nowMs).toISOString(),
              source,
              manual: false,
              isBackground,
              channel,
              directGoogleApi,
              allowed: false,
              reason: res.reason
            });
          }
          return res;
        }
        const lastAnyRefreshAtMs = Math.max(lastTurnQueryAtMs, lastAutoQueryAtMs, lastManualQueryAtMs);
        if (lastAnyRefreshAtMs > 0 && (nowMs - lastAnyRefreshAtMs) < PER_TURN_QUOTA_MIN_INTERVAL_MS) {
          const retryAfterMs = Math.max(0, PER_TURN_QUOTA_MIN_INTERVAL_MS - (nowMs - lastAnyRefreshAtMs));
          const res = {
            allowed: false,
            manual: false,
            source,
            channel,
            directGoogleApi,
            reason: 'per_turn_rate_limited',
            enabled: true,
            perTurnQuotaStatsEnabled: true,
            intervalMin: eff.intervalMin,
            minIntervalMs: PER_TURN_QUOTA_MIN_INTERVAL_MS,
            retryAfterMs,
            nextAllowedAtMs: lastAnyRefreshAtMs + PER_TURN_QUOTA_MIN_INTERVAL_MS,
            useCacheOnly: true
          };
          if (consume) {
            pushLog({
              atMs: nowMs,
              atIso: new Date(nowMs).toISOString(),
              source,
              manual: false,
              isBackground,
              channel,
              directGoogleApi,
              allowed: false,
              reason: res.reason,
              retryAfterMs
            });
          }
          return res;
        }
        if (consume) {
          lastTurnQueryAtMs = nowMs;
          pushLog({
            atMs: nowMs,
            atIso: new Date(nowMs).toISOString(),
            source,
            manual: false,
            isBackground,
            channel,
            directGoogleApi,
            allowed: true,
            reason: 'per_turn_allowed',
            minIntervalMs: PER_TURN_QUOTA_MIN_INTERVAL_MS
          });
        }
        return {
          allowed: true,
          manual: false,
          source,
          channel,
          directGoogleApi,
          reason: 'per_turn_allowed',
          enabled: true,
          perTurnQuotaStatsEnabled: true,
          intervalMin: eff.intervalMin,
          minIntervalMs: PER_TURN_QUOTA_MIN_INTERVAL_MS,
          retryAfterMs: 0,
          nextAllowedAtMs: nowMs + PER_TURN_QUOTA_MIN_INTERVAL_MS,
          useCacheOnly: false
        };
      }

      if (isCacheOnlyAutoQuotaSource(source)) {
        const res = {
          allowed: false,
          manual: false,
          source,
          channel,
          directGoogleApi,
          reason: 'source_cache_only',
          enabled: true,
          perTurnQuotaStatsEnabled: eff.perTurnQuotaStatsEnabled,
          intervalMin: eff.intervalMin,
          minIntervalMs: resolveAutoQuotaMinIntervalMs(eff.intervalMin, isBackground),
          retryAfterMs: 0,
          nextAllowedAtMs: lastAutoQueryAtMs > 0 ? (lastAutoQueryAtMs + resolveAutoQuotaMinIntervalMs(eff.intervalMin, isBackground)) : nowMs,
          useCacheOnly: true
        };
        if (consume) {
          pushLog({
            atMs: nowMs,
            atIso: new Date(nowMs).toISOString(),
            source,
            manual: false,
            isBackground,
            channel,
            directGoogleApi,
            allowed: false,
            reason: res.reason
          });
        }
        return res;
      }

      if (source === 'reset_timer' && resetKey && consumedResetKeys.has(resetKey)) {
        const res = {
          allowed: false,
          manual: false,
          source,
          channel,
          directGoogleApi,
          reason: 'reset_requery_exhausted',
          enabled: true,
          perTurnQuotaStatsEnabled: eff.perTurnQuotaStatsEnabled,
          intervalMin: eff.intervalMin,
          minIntervalMs: resolveAutoQuotaMinIntervalMs(eff.intervalMin, isBackground),
          retryAfterMs: 0,
          nextAllowedAtMs: null,
          useCacheOnly: true
        };
        if (consume) {
          pushLog({
            atMs: nowMs,
            atIso: new Date(nowMs).toISOString(),
            source,
            manual: false,
            isBackground,
            channel,
            directGoogleApi,
            allowed: false,
            reason: res.reason
          });
        }
        return res;
      }

      const minIntervalMs = resolveAutoQuotaMinIntervalMs(eff.intervalMin, isBackground);
      if (lastAutoQueryAtMs > 0 && (nowMs - lastAutoQueryAtMs) < minIntervalMs) {
        const retryAfterMs = Math.max(0, minIntervalMs - (nowMs - lastAutoQueryAtMs));
        const res = {
          allowed: false,
          manual: false,
          source,
          channel,
          directGoogleApi,
          reason: 'rate_limited',
          enabled: true,
          perTurnQuotaStatsEnabled: eff.perTurnQuotaStatsEnabled,
          intervalMin: eff.intervalMin,
          minIntervalMs,
          retryAfterMs,
          nextAllowedAtMs: lastAutoQueryAtMs + minIntervalMs,
          useCacheOnly: true
        };
        if (consume) {
          pushLog({
            atMs: nowMs,
            atIso: new Date(nowMs).toISOString(),
            source,
            manual: false,
            isBackground,
            channel,
            directGoogleApi,
            allowed: false,
            reason: res.reason,
            retryAfterMs
          });
        }
        return res;
      }

      if (consume) {
        lastAutoQueryAtMs = nowMs;
        if (source === 'reset_timer' && resetKey) {
          consumedResetKeys.add(resetKey);
          if (consumedResetKeys.size > 64) {
            const firstKey = consumedResetKeys.values().next().value;
            if (firstKey !== undefined) consumedResetKeys.delete(firstKey);
          }
        }
        pushLog({
          atMs: nowMs,
          atIso: new Date(nowMs).toISOString(),
          source,
          manual: false,
          isBackground,
          channel,
          directGoogleApi,
          allowed: true,
          reason: 'auto_allowed',
          minIntervalMs
        });
      }
      return {
        allowed: true,
        manual: false,
        source,
        channel,
        directGoogleApi,
        reason: 'auto_allowed',
        enabled: true,
        perTurnQuotaStatsEnabled: eff.perTurnQuotaStatsEnabled,
        intervalMin: eff.intervalMin,
        minIntervalMs,
        retryAfterMs: 0,
        nextAllowedAtMs: nowMs + minIntervalMs,
        useCacheOnly: false
      };
    };

    return {
      updateSettings(patch = {}) {
        settings = normalizeAutoQuotaSettings({
          enabled: patch.autoQuotaRefreshEnabled !== undefined
            ? patch.autoQuotaRefreshEnabled
            : (patch.enabled !== undefined ? patch.enabled : settings.enabled),
          intervalMin: patch.autoQuotaRefreshIntervalMin !== undefined
            ? patch.autoQuotaRefreshIntervalMin
            : (patch.intervalMin !== undefined ? patch.intervalMin : settings.intervalMin),
          perTurnQuotaStatsEnabled: patch.perTurnQuotaStatsEnabled !== undefined
            ? patch.perTurnQuotaStatsEnabled
            : settings.perTurnQuotaStatsEnabled,
          directBackupAccountQuotaQueryEnabled: patch.directBackupAccountQuotaQueryEnabled !== undefined
            ? patch.directBackupAccountQuotaQueryEnabled
            : settings.directBackupAccountQuotaQueryEnabled
        });
        return { ...settings };
      },
      getSettings() {
        return { ...settings };
      },
      peek(req = {}) {
        return evaluate(req, false);
      },
      checkAndConsume(req = {}) {
        return evaluate(req, true);
      },
      recordAutoSuccess(nowMs = Date.now()) {
        if (nowMs === null || nowMs === undefined || typeof nowMs === 'boolean' || (typeof nowMs === 'string' && !nowMs.trim())) return;
        const n = Number(nowMs);
        if (Number.isFinite(n) && n > 0) {
          const ms = n < 1e11 ? Math.round(n * 1000) : Math.round(n);
          if (ms > lastAutoQueryAtMs) lastAutoQueryAtMs = ms;
        }
      },
      getState() {
        return {
          ...settings,
          lastAutoQueryAtMs,
          lastTurnQueryAtMs,
          lastManualQueryAtMs,
          consumedResetCount: consumedResetKeys.size,
          logCount: requestLog.length
        };
      },
      getLog() {
        return requestLog.slice();
      },
      reset(nextSettings) {
        if (nextSettings && typeof nextSettings === 'object') {
          settings = normalizeAutoQuotaSettings(nextSettings);
        }
        lastAutoQueryAtMs = 0;
        lastTurnQueryAtMs = 0;
        lastManualQueryAtMs = 0;
        consumedResetKeys.clear();
        requestLog.length = 0;
      }
    };
  }

  /**
   * 将额度采样时间格式化为相对数据时间（如「刚刚」「15 分钟前」「2 小时前」）。
   */
  function formatQuotaDataAgeText(fetchedAtMs, nowMs = Date.now(), lang = 'zh-CN') {
    const parseMs = (v) => {
      if (v === null || v === undefined || typeof v === 'boolean') return NaN;
      if (typeof v === 'string' && !v.trim()) return NaN;
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) return NaN;
      return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
    };
    const ts = parseMs(fetchedAtMs);
    const nowParsed = parseMs(nowMs);
    const now = Number.isFinite(nowParsed) ? nowParsed : Date.now();
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const diffMs = Math.max(0, now - ts);
    const isEn = lang !== 'zh-CN' && lang !== 'zh-TW';
    const isTw = lang === 'zh-TW';
    if (diffMs < 60000) {
      return isEn ? 'Just now' : (isTw ? '剛剛' : '刚刚');
    }
    const mins = Math.floor(diffMs / 60000);
    if (mins < 60) {
      return isEn ? `${mins} min ago` : (isTw ? `${mins} 分鐘前` : `${mins} 分钟前`);
    }
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) {
      return isEn ? `${hrs} hr ago` : (isTw ? `${hrs} 小時前` : `${hrs} 小时前`);
    }
    const days = Math.floor(hrs / 24);
    return isEn ? `${days} d ago` : `${days} 天前`;
  }

  const QUOTA_AUTOSTART_POOLS = Object.freeze(['shared_gemini_main', 'shared_3p_pool', 'shared_gemini_carbon']);
  const QUOTA_AUTOSTART_TAG = 'acv-quota-autostart';
  const QUOTA_AUTOSTART_TITLE = '[Auto-Start Quota Probe]';

  function isQuotaAutoStartProbeConversation(meta) {
    if (!meta || typeof meta !== 'object') return false;
    if (meta.isQuotaAutoStartProbe === true || meta.isAutoStartProbe === true || meta.quotaAutoStartProbe === true) {
      return true;
    }
    const titles = [
      meta.title, meta.sessionTitle, meta.explicitTitle, meta.sidebarTitle, meta.displayTitle, meta.summary,
      meta.annotations?.title, meta.metadata?.title, meta.metadata?.summary,
      meta.conversation?.title, meta.conversation?.annotations?.title
    ]
      .filter(t => typeof t === 'string' && t.trim())
      .map(t => t.trim());
    // When a user renames/adopts a probe conversation to a non-probe title, do not
    // classify it as a probe from a leftover tag alone.
    if (titles.some(t => t !== QUOTA_AUTOSTART_TITLE)) {
      return false;
    }
    if (titles.some(t => t === QUOTA_AUTOSTART_TITLE)) {
      return true;
    }
    const tagLists = [
      meta.tags, meta.annotations?.tags, meta.metadata?.tags,
      meta.conversation?.tags, meta.conversation?.annotations?.tags, meta.conversation?.metadata?.tags
    ];
    return tagLists.some(tags => Array.isArray(tags) && tags.includes(QUOTA_AUTOSTART_TAG));
  }

  function isQuotaAutoStartProbeCall(call, knownProbeIds = null) {
    if (!call || typeof call !== 'object') return false;
    if (call.origin === 'quota-autostart-probe' || call.requestKind === 'quota_autostart_probe') return true;
    if (isQuotaAutoStartProbeConversation(call)) return true;
    if (knownProbeIds) {
      const cid = String(call.cascadeId || call.sessionId || call.conversationId || '').trim().toLowerCase();
      if (cid) {
        if (knownProbeIds instanceof Set ? knownProbeIds.has(cid) : (Array.isArray(knownProbeIds) && knownProbeIds.includes(cid))) {
          return true;
        }
      }
    }
    return false;
  }

  // Compare the raw quota reading before the UI clamps or rounds it for display.
  function isQuotaAutoStartTrusted(item) {
    return Boolean(item && !item.noPermission && !item.no_permission && !item.disabled
      && !item.unavailableForAccounting && !item.isExhausted
      && (!item.source || item.source === 'host_quota_summary'));
  }

  function isQuotaAutoStartWindowUnstarted(bucket, nowMs) {
    return isQuotaAutoStartTrusted(bucket) && Number.isFinite(bucket.remainingFraction)
      && bucket.remainingFraction >= .9999 && bucket.remainingFraction <= 1
      && (bucket.hasResetTime === true
        ? Number.isFinite(bucket.resetAtMs) && bucket.resetAtMs > 0 && bucket.resetAtMs <= nowMs
        : bucket.resetAtMs == null);
  }

  function isQuotaAutoStartWindowActive(bucket, nowMs) {
    return isQuotaAutoStartTrusted(bucket) && bucket.hasResetTime === true
      && Number.isFinite(bucket.resetAtMs) && bucket.resetAtMs > nowMs;
  }

  // Eligibility depends on both windows. A reported but invalid or exhausted
  // sibling vetoes the pool, and a new week always precedes a 5h refresh.
  function selectQuotaAutoStartWindow(weekly, five, nowMs) {
    if ([weekly, five].some(b => b != null && (
      !isQuotaAutoStartTrusted(b) || !Number.isFinite(b.remainingFraction)
      || b.remainingFraction <= 0 || b.remainingFraction > 1
      || (b.hasResetTime ? !Number.isFinite(b.resetAtMs) || b.resetAtMs <= 0 : b.resetAtMs != null)
    ))) return null;
    if (isQuotaAutoStartWindowUnstarted(weekly, nowMs)) return 'weekly';
    if (isQuotaAutoStartWindowActive(weekly, nowMs) && isQuotaAutoStartWindowUnstarted(five, nowMs)) return '5h';
    return null;
  }

  function isQuotaAutoStartDisplayTarget(pool, bucket, nowMs) {
    if (!isQuotaAutoStartTrusted(pool) || !bucket || !Array.isArray(pool.buckets)) return false;
    const windows = {};
    for (const b of pool.buckets) {
      const tag = b?.windowKey || b?.windowShort;
      const key = /^(weekly|7d)$/i.test(tag) ? 'weekly' : /^(5h|5hour)$/i.test(tag) ? '5h' : '';
      if (!key) continue;
      if (windows[key] || (!b.hasResetTime && (b.resetTimeIso || b.resetTime || b.reset_time))) return false;
      windows[key] = b;
    }
    const selected = selectQuotaAutoStartWindow(windows.weekly, windows['5h'], nowMs);
    return Boolean(selected && windows[selected] === bucket);
  }

  function summarizeQuotaAutoStartStatus(input = {}, options = {}) {
    const src = (input && typeof input === 'object') ? input : {};
    const statusObj = (src.status && typeof src.status === 'object') ? src.status : src;
    const rawCfg = (src.config && typeof src.config === 'object')
      ? src.config
      : ((statusObj.config && typeof statusObj.config === 'object') ? statusObj.config : src);
    const weeklyEnabled = rawCfg?.weeklyEnabled === true;
    const fiveHourEnabled = weeklyEnabled && rawCfg?.fiveHourEnabled === true;
    const enabledPools = Array.isArray(rawCfg?.enabledPools)
      ? QUOTA_AUTOSTART_POOLS.filter(k => rawCfg.enabledPools.includes(k))
      : [];
    const channel = rawCfg?.channel === 'get_model_response' ? 'get_model_response' : 'conversation_ls';
    const nowRaw = options?.nowMs ?? src.nowMs;
    const nowMs = Number.isFinite(Number(nowRaw)) ? Number(nowRaw) : Date.now();
    const rawAccountMask = typeof (options?.account ?? src.account) === 'string'
      ? String(options?.account ?? src.account).trim()
      : '';
    const rawScope = typeof (options?.accountScopeKey ?? src.accountScopeKey) === 'string'
      ? String(options?.accountScopeKey ?? src.accountScopeKey).trim()
      : '';
    const targetMask = rawAccountMask || (/^acct_[0-9a-f]{16}$/i.test(rawScope) ? ('…' + rawScope.toLowerCase().slice(-4)) : '');
    const matchAccount = (acctVal) => !targetMask || !acctVal || String(acctVal).trim().toLowerCase() === targetMask.toLowerCase();

    const cooldownList = Array.isArray(statusObj.cooldowns) ? statusObj.cooldowns : [];
    const auditList = Array.isArray(statusObj.audit) ? statusObj.audit : [];
    const pendingCleanup = Number.isInteger(Number(statusObj.pendingCleanup)) && Number(statusObj.pendingCleanup) > 0
      ? Number(statusObj.pendingCleanup)
      : 0;

    let accountBlocked = false;
    let accountBlockedReason = '';
    let accountBlockedUntilMs = null;
    for (const c of cooldownList) {
      if (!c || typeof c !== 'object' || c.poolKey || !matchAccount(c.account)) continue;
      const untilMs = Number(c.untilMs);
      if (!Number.isFinite(untilMs) || untilMs <= nowMs) continue;
      if (!accountBlocked || untilMs > accountBlockedUntilMs) {
        accountBlocked = true;
        accountBlockedReason = String(c.reason || 'account_blocked');
        accountBlockedUntilMs = untilMs;
      }
    }

    let blockReason = '';
    if (!weeklyEnabled) blockReason = 'weekly_disabled';
    else if (!enabledPools.length) blockReason = 'no_pools_selected';
    else if (channel !== 'conversation_ls') blockReason = 'channel_unverified';
    else if (accountBlocked) blockReason = accountBlockedReason || 'account_blocked';
    const enabled = weeklyEnabled && enabledPools.length > 0 && channel === 'conversation_ls';

    const stateRank = (st) => (st === 'paused' ? 4 : st === 'in_flight' ? 3 : st === 'cooldown' ? 2 : st === 'armed' ? 1 : 0);
    const classifyWindowCooldown = (entries) => {
      let best = null;
      for (const c of entries) {
        const untilMs = Number(c.untilMs);
        if (!Number.isFinite(untilMs) || untilMs <= nowMs) continue;
        const r = String(c.reason || 'cooldown');
        const leaseUntil = Number(c.leaseUntilMs);
        const isInFlight = r === 'in_flight' || (r === 'pending' && !(Number.isFinite(leaseUntil) && leaseUntil <= nowMs));
        const isPaused = r === 'reset_time_not_advanced_after_retries' || r === 'circuit_open' || r === 'account_blocked' || /^http_(401|403|429)$/.test(r);
        const st = isPaused ? 'paused' : (isInFlight ? 'in_flight' : 'cooldown');
        if (!best || stateRank(st) > stateRank(best.state) || (st === best.state && untilMs > best.untilMs)) {
          best = { state: st, reason: r, untilMs };
        }
      }
      return best;
    };

    const pools = {};
    for (const poolKey of QUOTA_AUTOSTART_POOLS) {
      const selected = enabledPools.includes(poolKey);
      const activePool = enabled && selected;
      const watchWindows = activePool ? (fiveHourEnabled ? ['weekly', '5h'] : ['weekly']) : [];

      const buildWindowState = (windowKey) => {
        const winEnabled = activePool && (windowKey === 'weekly' || fiveHourEnabled);
        if (!winEnabled) {
          return { enabled: false, state: 'off', reason: '', untilMs: null };
        }
        if (accountBlocked) {
          return { enabled: true, state: 'paused', reason: accountBlockedReason, untilMs: accountBlockedUntilMs };
        }
        const matched = cooldownList.filter(c => c && typeof c === 'object' && c.poolKey === poolKey && c.windowKey === windowKey && matchAccount(c.account));
        const best = classifyWindowCooldown(matched);
        if (best) {
          return { enabled: true, state: best.state, reason: best.reason, untilMs: best.untilMs };
        }
        if (windowKey === '5h') {
          const weeklyMatched = cooldownList.filter(c => c && typeof c === 'object' && c.poolKey === poolKey && c.windowKey === 'weekly' && matchAccount(c.account));
          const weeklyBest = classifyWindowCooldown(weeklyMatched);
          if (weeklyBest && (weeklyBest.state === 'in_flight' || weeklyBest.state === 'cooldown')) {
            return { enabled: true, state: weeklyBest.state, reason: weeklyBest.reason, untilMs: weeklyBest.untilMs };
          }
        }
        return { enabled: true, state: 'armed', reason: '', untilMs: null };
      };

      const weeklyWin = buildWindowState('weekly');
      const fiveWin = buildWindowState('5h');
      let poolState = 'off';
      let poolReason = '';
      let poolUntilMs = null;
      if (activePool) {
        const candidates = fiveHourEnabled ? [weeklyWin, fiveWin] : [weeklyWin];
        let winner = candidates[0];
        for (const cand of candidates) {
          if (stateRank(cand.state) > stateRank(winner.state)
              || (cand.state === winner.state && (cand.untilMs || 0) > (winner.untilMs || 0))) {
            winner = cand;
          }
        }
        poolState = winner.state;
        poolReason = winner.reason;
        poolUntilMs = winner.untilMs;
      }

      let lastAttempt = null;
      for (const a of auditList) {
        if (!a || typeof a !== 'object' || a.poolKey !== poolKey || !matchAccount(a.account)) continue;
        if (!Number.isFinite(Number(a.atMs))) continue;
        lastAttempt = {
          atMs: Number(a.atMs),
          windowKey: a.windowKey === '5h' ? '5h' : 'weekly',
          modelId: typeof a.modelId === 'string' && a.modelId ? a.modelId : null,
          result: String(a.result || ''),
          verified: a.verified === true,
          durationMs: Number.isFinite(Number(a.durationMs)) ? Math.max(0, Number(a.durationMs)) : 0
        };
        break;
      }

      pools[poolKey] = {
        poolKey,
        selected,
        armed: activePool && poolState === 'armed',
        watchWindows,
        state: poolState,
        reason: poolReason,
        untilMs: poolUntilMs,
        windows: { weekly: weeklyWin, '5h': fiveWin },
        lastAttempt
      };
    }

    return {
      enabled,
      weeklyEnabled,
      fiveHourEnabled,
      channel,
      blockReason,
      accountBlocked,
      accountBlockedReason,
      accountBlockedUntilMs,
      pendingCleanup,
      enabledPools,
      pools
    };
  }

    /**
   * 识别单次请求的计费/认证来源：仅在具备明确证据时返回 personal_api_key 或 account_quota，
   * 分辨不出时返回 unknown，避免把个人 Gemini API 密钥请求误计入账号额度或触发自动切号。
   */
  // v1.0.61+ records may carry both a subscription identity and a more
  // specific billing source for this request. The latter takes precedence.
  function ledgerBillingSource(record) {
    let source = 'unknown';
    const model = record?.chatModel;
    for (const r of [record, record?.metadata, model, model?.metadata, record?.modelInfo, record?.model_info,
      record?.quotaInfo, record?.quota_info, model?.modelInfo, model?.model_info, model?.quotaInfo, model?.quota_info]) {
      if (!r || typeof r !== 'object') continue;
      const tags = [r.billingSource, r.billing_source, r.quotaModel, r.quota_model, r.requestSource, r.request_source,
        r.authSource, r.auth_source, r.authMode, r.auth_mode, r.credentialType, r.credential_type, r.source];
      if (r.isPayg || r.is_payg || r.isOverage || r.is_overage || tags.some(t => typeof t === 'string'
        && /payg|pay.as.you.go|overage|credits|external/i.test(t))) return 'overage';
      // Inspect each hint independently. An explicit subscription label or
      // a Cloud Code URL must not mask a second, developer-paid endpoint.
      const detected = detectRequestBillingSource(r);
      if (detected === 'personal_api_key' || r.personalApiKeyUsed || r.usingPersonalApiKey || r.isPersonalApiKey
          || r.personal_api_key_used || r.using_personal_api_key || r.is_personal_api_key
          || [r.endpoint, r.apiEndpoint, r.apiServerUrl, r.api_endpoint, r.api_server_url]
            .some(v => typeof v === 'string' && /generativelanguage\.googleapis\.com/i.test(v))
          || tags.some(t => typeof t === 'string' && /byok|api.?key|gemini_developer_api/i.test(t))) return 'personal_api_key';
      if (detected !== 'unknown') source = detected;
    }
    return source;
  }

  function detectRequestBillingSource(record) {
    if (!record || typeof record !== 'object') return 'unknown';
    const explicit = String(
      record.billingSource
      || record.billing_source
      || record.requestSource
      || record.authSource
      || record.metadata?.billingSource
      || ''
    ).trim().toLowerCase();
    if (explicit === 'personal_api_key' || explicit === 'api_key' || explicit === 'gemini_api_key' || explicit === 'byok') {
      return 'personal_api_key';
    }
    if (explicit === 'account_quota' || explicit === 'oauth' || explicit === 'cloudcode' || explicit === 'subscription') {
      return 'account_quota';
    }

    const authMode = String(
      record.authMode
      || record.auth_mode
      || record.credentialType
      || record.metadata?.authMode
      || record.chatModel?.authMode
      || ''
    ).trim().toLowerCase();
    if (authMode === 'api_key' || authMode === 'apikey' || authMode === 'personal_api_key' || authMode === 'gemini_developer_api') {
      return 'personal_api_key';
    }
    if (authMode === 'oauth' || authMode === 'google_account' || authMode === 'cloudcode') {
      return 'account_quota';
    }

    if (
      record.personalApiKeyUsed === true
      || record.usingPersonalApiKey === true
      || record.isPersonalApiKey === true
      || record.metadata?.personalApiKeyUsed === true
      || record.chatModel?.personalApiKeyUsed === true
    ) {
      return 'personal_api_key';
    }

    const endpoint = String(
      record.endpoint
      || record.apiEndpoint
      || record.apiServerUrl
      || record.metadata?.endpoint
      || record.chatModel?.endpoint
      || ''
    ).trim().toLowerCase();
    if (endpoint.includes('generativelanguage.googleapis.com')) {
      return 'personal_api_key';
    }
    if (endpoint.includes('cloudcode-pa.googleapis.com') || endpoint.includes('daily-cloudcode-pa.googleapis.com')) {
      return 'account_quota';
    }

    return 'unknown';
  }

  const FULL_PANEL_CARD_IDS = Object.freeze([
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

  const FULL_PANEL_CONTEXT_CATEGORIES = Object.freeze([
    { key: 'system', color: '#6b7385', resident: true },
    { key: 'tools', color: '#8d8d97', resident: true },
    { key: 'rules', color: '#b79cf0', resident: true },
    { key: 'skills', color: '#d6c6fb', resident: true },
    { key: 'dialogue', color: '#5b93f8', resident: false },
    { key: 'toolResults', color: '#e0a83c', resident: false },
    { key: 'files', color: '#34a58f', resident: false },
    { key: 'thinking', color: '#8f7ad6', resident: false }
  ]);

  function normalizeFullPanelCommandStatus(cmd) {
    if (!cmd || typeof cmd !== 'object') return 'unknown';
    const rawStatus = String(cmd.status || '').trim().toLowerCase();
    const hasExit = cmd.exitCode !== null && cmd.exitCode !== undefined && Number.isFinite(Number(cmd.exitCode));
    const exitNum = hasExit ? Number(cmd.exitCode) : null;
    if (rawStatus === 'running' || rawStatus === 'in_progress') return 'running';
    if (cmd.isBackground === true || rawStatus === 'background') return 'background';
    if (rawStatus === 'failed' || rawStatus === 'error' || (exitNum !== null && exitNum !== 0)) return 'failed';
    if (exitNum === 0) return 'completed';
    return 'unknown';
  }

  function mapDbContextToEightCategories(dbContext) {
    const rawGroups = Array.isArray(dbContext?.groups) ? dbContext.groups : [];
    if (!rawGroups.length) return null;
    const buckets = {
      system: 0,
      tools: 0,
      rules: 0,
      skills: 0,
      dialogue: 0,
      toolResults: 0,
      files: 0,
      thinking: 0
    };
    const injectedItems = [];
    for (const g of rawGroups) {
      if (!g || typeof g !== 'object') continue;
      const lbl = String(g.label || g.key || '').trim().toLowerCase();
      const tokens = Math.max(0, Math.round(Number(g.tokens || 0)));
      const children = Array.isArray(g.children) ? g.children : [];
      if (lbl.includes('system')) {
        buckets.system += tokens;
        for (const ch of children) {
          const ct = Math.max(0, Math.round(Number(ch?.tokens || 0)));
          if (ct > 0) injectedItems.push({ kind: 'system', name: String(ch.label || '').trim() || 'system', tokens: ct, category: 'system', stepIndex: 1, isEstimated: false });
        }
      } else if (lbl.includes('mcp') || lbl.includes('tool')) {
        buckets.tools += tokens;
        for (const ch of children) {
          const ct = Math.max(0, Math.round(Number(ch?.tokens || 0)));
          if (ct > 0) injectedItems.push({ kind: lbl.includes('mcp') ? 'MCP' : 'tool', name: String(ch.label || '').trim() || 'tool', tokens: ct, category: 'tools', stepIndex: 1, isEstimated: false });
        }
        if (!children.length && tokens > 0) {
          injectedItems.push({ kind: lbl.includes('mcp') ? 'MCP' : 'tool', name: String(g.label || 'Tools'), tokens, category: 'tools', stepIndex: 1, isEstimated: false });
        }
      } else if (lbl.includes('skill')) {
        buckets.skills += tokens;
        for (const ch of children) {
          const ct = Math.max(0, Math.round(Number(ch?.tokens || 0)));
          if (ct > 0) injectedItems.push({ kind: 'Skill', name: String(ch.label || '').trim() || 'skill', tokens: ct, category: 'skills', stepIndex: 1, isEstimated: false });
        }
        if (!children.length && tokens > 0) {
          injectedItems.push({ kind: 'Skill', name: String(g.label || 'Skills'), tokens, category: 'skills', stepIndex: 1, isEstimated: false });
        }
      } else if (lbl.includes('rule') || lbl.includes('plugin') || lbl.includes('subagent')) {
        buckets.rules += tokens;
        for (const ch of children) {
          const ct = Math.max(0, Math.round(Number(ch?.tokens || 0)));
          if (ct > 0) injectedItems.push({ kind: 'rule', name: String(ch.label || '').trim() || 'rule', tokens: ct, category: 'rules', stepIndex: 1, isEstimated: false });
        }
        if (!children.length && tokens > 0) {
          injectedItems.push({ kind: 'rule', name: String(g.label || 'Rules'), tokens, category: 'rules', stepIndex: 1, isEstimated: false });
        }
      } else if (lbl.includes('chat') || lbl.includes('message')) {
        if (children.length) {
          let sumCh = 0;
          for (const ch of children) {
            const ct = Math.max(0, Math.round(Number(ch?.tokens || 0)));
            const cl = String(ch?.label || '').toLowerCase();
            sumCh += ct;
            if (cl.includes('think')) buckets.thinking += ct;
            else if (cl.includes('file') || cl.includes('read_file') || cl.includes('view_file')) buckets.files += ct;
            else if (cl.includes('tool') || cl.includes('error') || cl.includes('command')) buckets.toolResults += ct;
            else buckets.dialogue += ct;
          }
          const rem = tokens - sumCh;
          if (rem > 0) buckets.dialogue += rem;
        } else {
          buckets.dialogue += tokens;
        }
      } else if (lbl.includes('think')) {
        buckets.thinking += tokens;
      } else if (lbl.includes('file')) {
        buckets.files += tokens;
      } else {
        buckets.toolResults += tokens;
      }
    }
    const total = Object.values(buckets).reduce((a, b) => a + b, 0);
    const usedTokens = Math.max(0, Math.round(Number(dbContext.usedTokens || 0))) || total;
    const maxTokens = Math.max(0, Math.round(Number(dbContext.maxTokens || 0))) || null;
    const items = FULL_PANEL_CONTEXT_CATEGORIES.map((meta) => {
      const val = buckets[meta.key] || 0;
      return {
        ...meta,
        tokens: val,
        pct: usedTokens > 0 ? Number(((val / usedTokens) * 100).toFixed(1)) : 0
      };
    });
    injectedItems.sort((a, b) => b.tokens - a.tokens);
    return {
      source: 'host_db',
      isEstimated: false,
      usedTokens,
      maxTokens,
      residentTokens: buckets.system + buckets.tools + buckets.rules + buckets.skills,
      dynamicTokens: buckets.dialogue + buckets.toolResults + buckets.files + buckets.thinking,
      items,
      injectedItems
    };
  }

  function mapEstimatedBreakdownToEightCategories(breakdown, usedTokens, maxTokens, scanGroups = null) {
    const rawItems = Array.isArray(breakdown?.items) ? breakdown.items : [];
    const buckets = {
      system: 0,
      tools: 0,
      rules: 0,
      skills: 0,
      dialogue: 0,
      toolResults: 0,
      files: 0,
      thinking: 0
    };
    const injectedItems = [];
    const hasNonZeroRaw = rawItems.some((it) => it && !it.overlapped && Number(it.median ?? it.tokens ?? 0) > 0);
    if (hasNonZeroRaw) {
      for (const it of rawItems) {
        if (!it || it.overlapped) continue;
        const val = Math.max(0, Math.round(Number(it.median ?? it.tokens ?? 0)));
        const k = String(it.key || '');
        if (k === 'system') {
          buckets.system += val;
          if (val > 0) injectedItems.push({ kind: 'system', category: 'system', name: String(it.label || 'System Prompt'), stepIndex: 1, tokens: val, isEstimated: true });
        } else if (k === 'definitions' || k === 'tools') {
          buckets.tools += val;
          if (val > 0) injectedItems.push({ kind: 'tool', category: 'tools', name: String(it.label || 'Tool Definitions'), stepIndex: 1, tokens: val, isEstimated: true });
        } else if (k === 'injections' || k === 'rules' || k === 'summaries') {
          buckets.rules += val;
          if (val > 0) injectedItems.push({ kind: 'rule', category: 'rules', name: String(it.label || 'Rules'), stepIndex: 1, tokens: val, isEstimated: true });
        } else if (k === 'skills') {
          buckets.skills += val;
          if (val > 0) injectedItems.push({ kind: 'Skill', category: 'skills', name: String(it.label || 'Skills'), stepIndex: 1, tokens: val, isEstimated: true });
        } else if (k === 'user' || k === 'assistant') buckets.dialogue += val;
        else if (k === 'thinking') buckets.thinking += val;
        else if (k === 'attachments' || k === 'files') buckets.files += val;
        else buckets.toolResults += val;
      }
    } else if (scanGroups && typeof scanGroups === 'object') {
      const midVal = (g) => {
        if (!g || typeof g !== 'object') return 0;
        const lo = Number(g.low ?? g.tokens ?? 0);
        const hi = Number(g.high ?? lo);
        return Math.max(0, Math.round((lo + hi) / 2));
      };
      buckets.system = midVal(scanGroups.system);
      buckets.tools = midVal(scanGroups.definitions || scanGroups.tools);
      buckets.rules = midVal(scanGroups.rules || scanGroups.injections);
      buckets.skills = midVal(scanGroups.skills);
      buckets.dialogue = midVal(scanGroups.user) + midVal(scanGroups.assistant);
      buckets.toolResults = midVal(scanGroups.tools && scanGroups.definitions ? scanGroups.tools : scanGroups.toolResults);
      buckets.files = midVal(scanGroups.files || scanGroups.attachments);
      buckets.thinking = midVal(scanGroups.thinking);
      if (buckets.system > 0) injectedItems.push({ kind: 'system', category: 'system', name: 'System Prompt', stepIndex: 1, tokens: buckets.system, isEstimated: true });
      if (buckets.tools > 0) injectedItems.push({ kind: 'tool', category: 'tools', name: 'Tool Definitions', stepIndex: 1, tokens: buckets.tools, isEstimated: true });
    }
    injectedItems.sort((a, b) => b.tokens - a.tokens);
    const estSum = Object.values(buckets).reduce((a, b) => a + b, 0);
    const effectiveUsed = Math.max(0, Math.round(Number(usedTokens || 0))) || estSum;
    const denom = Math.max(1, estSum || effectiveUsed);
    const items = FULL_PANEL_CONTEXT_CATEGORIES.map((meta) => {
      const val = buckets[meta.key] || 0;
      return {
        ...meta,
        tokens: val,
        pct: estSum > 0 ? Number(((val / denom) * 100).toFixed(1)) : 0
      };
    });
    return {
      source: estSum > 0 ? 'local_estimate' : 'none',
      isEstimated: true,
      usedTokens: effectiveUsed,
      maxTokens: maxTokens || null,
      residentTokens: buckets.system + buckets.tools + buckets.rules + buckets.skills,
      dynamicTokens: buckets.dialogue + buckets.toolResults + buckets.files + buckets.thinking,
      items,
      injectedItems
    };
  }

  function computeCommandProgramStats(commandList) {
    const list = Array.isArray(commandList) ? commandList : [];
    const byProg = new Map();
    for (const c of list) {
      if (!c || typeof c !== 'object') continue;
      const prog = String(c.program || String(c.command || '').trim().split(/\s+/)[0] || 'cmd').trim() || 'cmd';
      let entry = byProg.get(prog);
      if (!entry) {
        entry = {
          program: prog,
          count: 0,
          failCount: 0,
          unknownCount: 0,
          runningCount: 0,
          completedCount: 0,
          totalDurationSec: 0,
          maxDurationSec: 0,
          successRatePct: null
        };
        byProg.set(prog, entry);
      }
      entry.count += 1;
      if (c.status === 'failed') entry.failCount += 1;
      else if (c.status === 'unknown') entry.unknownCount += 1;
      else if (c.status === 'running' || c.status === 'background') entry.runningCount += 1;
      else if (c.status === 'completed') entry.completedCount += 1;
      if (Number.isFinite(c.durationSec) && c.durationSec >= 0) {
        entry.totalDurationSec += c.durationSec;
        if (c.durationSec > entry.maxDurationSec) entry.maxDurationSec = c.durationSec;
      }
    }
    return Array.from(byProg.values()).map((entry) => {
      const knownCount = entry.completedCount + entry.failCount;
      return {
        ...entry,
        totalDurationSec: Number(entry.totalDurationSec.toFixed(2)),
        maxDurationSec: Number(entry.maxDurationSec.toFixed(2)),
        successRatePct: knownCount > 0 ? Math.round((entry.completedCount / knownCount) * 100) : null
      };
    }).sort((a, b) => b.count - a.count || b.totalDurationSec - a.totalDurationSec);
  }

  const RESIDENT_BALLAST_CATEGORIES = new Set([
    'system', 'rules', 'skills', 'tools',
    'systemTools', 'mcpTools', 'mcpInstructions', 'memoryFiles', 'injection'
  ]);

  /**
   * V22-P1-1: 开场固定底座税占比与绝对体量防噪判定 (Harness Ballast Ratio)
   */
  function computeHarnessBallastRatio(opts = {}) {
    const items = Array.isArray(opts?.items) ? opts.items : [];
    const injectedItems = Array.isArray(opts?.injectedItems) ? opts.injectedItems : [];
    let residentVal = opts?.residentTokens ?? opts?.ballastTokens;
    if (residentVal === undefined || residentVal === null) {
      residentVal = items.reduce((sum, it) => {
        if (!it || typeof it !== 'object') return sum;
        const catKey = String(it.category || it.key || '').trim();
        if (it.resident === true || RESIDENT_BALLAST_CATEGORIES.has(catKey)) {
          return sum + Math.max(0, Math.round(Number(it.tokens || 0) || 0));
        }
        return sum;
      }, 0);
    }
    const ballastTokens = Math.max(0, Math.round(Number(residentVal || 0) || 0));
    const rawUsed = Math.max(0, Math.round(Number(opts?.usedTokens ?? opts?.contextUsed ?? 0) || 0));
    const effectiveUsed = Math.max(ballastTokens, rawUsed);
    const sessionNetTokens = Math.max(0, effectiveUsed - ballastTokens);
    const shareOfUsedPct = effectiveUsed > 0
      ? Number(((ballastTokens / effectiveUsed) * 100).toFixed(1))
      : 0;
    const limitNum = Number(opts?.limitTokens ?? opts?.contextLimit ?? opts?.maxTokens ?? 0);
    const shareOfWindowPct = (Number.isFinite(limitNum) && limitNum > 0)
      ? Number(((ballastTokens / limitNum) * 100).toFixed(1))
      : null;

    const heavyWarn = Boolean(
      ballastTokens >= 30000
      && (
        (shareOfWindowPct !== null && shareOfWindowPct >= 18)
        || (effectiveUsed >= 45000 && shareOfUsedPct >= 40)
      )
    );

    const injCandidates = [];
    for (const x of injectedItems) {
      if (!x || typeof x !== 'object') continue;
      const cat = String(x.category || '').trim();
      const tok = Math.max(0, Math.round(Number(x.tokens || 0) || 0));
      const nm = String(x.name || x.label || '').trim();
      if (!nm || !(tok > 0) || !RESIDENT_BALLAST_CATEGORIES.has(cat)) continue;
      injCandidates.push({ name: nm, category: cat, tokens: tok });
    }
    injCandidates.sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));

    const topBallastItems = injCandidates.slice(0, 3);
    if (topBallastItems.length < 3) {
      const coveredCats = new Set(topBallastItems.map((it) => it.category));
      const coveredNames = new Set(topBallastItems.map((it) => it.name.toLowerCase()));
      const catFallbacks = [];
      for (const it of items) {
        if (!it || typeof it !== 'object') continue;
        const cat = String(it.category || it.key || '').trim();
        const tok = Math.max(0, Math.round(Number(it.tokens || 0) || 0));
        if (!(tok > 0) || !(it.resident === true || RESIDENT_BALLAST_CATEGORIES.has(cat))) continue;
        const nm = String(it.label || it.name || cat).trim();
        if (!nm || coveredNames.has(nm.toLowerCase())) continue;
        if (topBallastItems.length > 0 && coveredCats.has(cat)) continue;
        catFallbacks.push({ name: nm, category: cat || 'system', tokens: tok });
      }
      catFallbacks.sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
      for (const fb of catFallbacks) {
        if (topBallastItems.length >= 3) break;
        topBallastItems.push(fb);
      }
      topBallastItems.sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
    }

    return {
      active: Boolean(ballastTokens > 0 && effectiveUsed > 0),
      heavyWarn,
      ballastTokens,
      sessionNetTokens,
      effectiveUsed,
      shareOfUsedPct,
      shareOfWindowPct,
      topBallastItems
    };
  }

  function decomposeRequestInputTokens(r) {
    const cw = Math.max(0, Math.round(Number(r?.cacheWriteTokens ?? r?.cacheCreationInputTokens ?? 0) || 0));
    const cr = Math.max(0, Math.round(Number(r?.cacheReadTokens ?? r?.cacheTokens ?? 0) || 0));
    const out = Math.max(0, Math.round(Number(r?.outputTokens ?? 0) || 0));
    const rawFresh = Math.max(0, Math.round(Number(r?.freshInputTokens ?? r?.inputTokens ?? 0) || 0));
    let pureFresh = rawFresh;
    let includesWriteInFresh = false;
    if (r?.uncachedFreshTokens != null && Number.isFinite(Number(r.uncachedFreshTokens))) {
      pureFresh = Math.max(0, Math.round(Number(r.uncachedFreshTokens)));
      includesWriteInFresh = Boolean(r.freshInputIncludesCacheWrite || (cw > 0 && Math.abs(rawFresh - (pureFresh + cw)) <= 1));
    } else if (r?.freshInputIncludesCacheWrite === true) {
      pureFresh = Math.max(0, rawFresh - cw);
      includesWriteInFresh = true;
    } else if (cw > 0 && rawFresh >= cw) {
      const tot = Number(r?.totalTokens || 0);
      const ctx = Number(r?.contextTokens || 0);
      const totMatchesCombined = tot > 0 && Math.abs((rawFresh + cr + out) - tot) <= 1 && Math.abs((rawFresh + cw + cr + out) - tot) > 1;
      const ctxMatchesCombined = tot <= 0 && ctx > 0 && Math.abs((rawFresh + cr) - ctx) <= 1 && Math.abs((rawFresh + cw + cr) - ctx) > 1;
      if (totMatchesCombined || ctxMatchesCombined) {
        pureFresh = Math.max(0, rawFresh - cw);
        includesWriteInFresh = true;
      }
    }
    const cwCost = Number.isFinite(r?.cacheWriteCostUSD) ? r.cacheWriteCostUSD : 0;
    let pureFreshCost = 0;
    if (Number.isFinite(r?.uncachedFreshCostUSD)) {
      pureFreshCost = r.uncachedFreshCostUSD;
    } else if (Number.isFinite(r?.freshInputCostUSD)) {
      pureFreshCost = (includesWriteInFresh && cwCost > 0 && r.freshInputCostUSD >= cwCost - 1e-6)
        ? Math.max(0, r.freshInputCostUSD - cwCost)
        : r.freshInputCostUSD;
    }
    return {
      pureFresh,
      cacheWrite: cw,
      cacheRead: cr,
      output: out,
      pureFreshCost,
      cacheWriteCost: cwCost,
      includesWriteInFresh
    };
  }

  /**
   * V22-P0-1: 识别同代理非首轮隐性写缓存重算及全会话写缓存倍增告警
   */
  function computeMidSessionCacheRewriteAlert(ledgerOrInput = {}) {
    let ordered = [];
    if (Array.isArray(ledgerOrInput)) {
      ordered = [...ledgerOrInput].sort((a, b) => (a?.n ?? a?.stepIndex ?? 0) - (b?.n ?? b?.stepIndex ?? 0));
    } else if (Array.isArray(ledgerOrInput?.asc) && ledgerOrInput.asc.length > 0) {
      ordered = ledgerOrInput.asc;
    } else if (Array.isArray(ledgerOrInput?.requests) && ledgerOrInput.requests.length > 0) {
      ordered = [...ledgerOrInput.requests].sort((a, b) => (a?.n ?? a?.stepIndex ?? 0) - (b?.n ?? b?.stepIndex ?? 0));
    }
    const seenAgent = new Set();
    const rewriteReqNums = [];
    let totalCacheWriteTokens = 0;
    let maxReqCtx = 0;

    for (let i = 0; i < ordered.length; i++) {
      const r = ordered[i];
      if (!r || typeof r !== 'object') continue;
      const dec = decomposeRequestInputTokens(r);
      totalCacheWriteTokens += dec.cacheWrite;
      const rCtx = Math.max(0, Math.round(Number(r.contextTokens || (dec.pureFresh + dec.cacheWrite + dec.cacheRead) || 0)));
      if (rCtx > maxReqCtx) maxReqCtx = rCtx;

      const agentRole = r.agentRole === 'subagent' ? 'subagent' : 'main';
      const agentName = agentRole === 'subagent'
        ? String(r.agentName || r.subagentRole || r.subagentType || 'subagent').trim()
        : 'main';
      const agentKey = `${agentRole}:${agentName}`;
      const isFirstForAgent = !seenAgent.has(agentKey);
      seenAgent.add(agentKey);

      const isSpike = Boolean(
        !isFirstForAgent
        && !r.cacheBreak
        && !(Number(r.compactedFrom) > 0)
        && dec.cacheWrite >= 18000
        && dec.cacheWrite > Math.max(dec.pureFresh * 2, 18000)
      );
      r.cacheRewriteSpike = isSpike;
      if (isSpike) {
        rewriteReqNums.push(Number.isInteger(r.n) ? r.n : (i + 1));
      }
    }

    const inputCtxUsed = (!Array.isArray(ledgerOrInput) && ledgerOrInput)
      ? Math.max(0, Math.round(Number(ledgerOrInput.contextUsed || 0)))
      : 0;
    const peakContextTokens = Math.max(maxReqCtx, inputCtxUsed);
    const rewriteMultiplier = peakContextTokens > 0
      ? Number((totalCacheWriteTokens / peakContextTokens).toFixed(1))
      : 0;
    const warn = Boolean(
      (peakContextTokens >= 25000 && totalCacheWriteTokens >= 60000 && rewriteMultiplier >= 2.2)
      || rewriteReqNums.length >= 2
    );

    return {
      active: totalCacheWriteTokens > 0,
      warn,
      rewriteMultiplier,
      totalCacheWriteTokens,
      peakContextTokens,
      rewriteReqCount: rewriteReqNums.length,
      rewriteReqNums
    };
  }

  function computeFullSessionScopedStats(ledger, reqNumSet = null, stepIdSet = null) {
    const allReqs = Array.isArray(ledger?.requests) ? ledger.requests : [];
    const allSteps = Array.isArray(ledger?.steps) ? ledger.steps : [];
    const allCmds = Array.isArray(ledger?.commands) ? ledger.commands : [];
    const matchedReqs = reqNumSet ? allReqs.filter((r) => reqNumSet.has(r.n)) : allReqs;
    const matchedSteps = stepIdSet ? allSteps.filter((s) => stepIdSet.has(s.stepId)) : allSteps;
    const matchedCmds = stepIdSet
      ? allCmds.filter((c) => c.stepId != null && stepIdSet.has(c.stepId))
      : (reqNumSet ? allCmds.filter((c) => c.reqNum != null && reqNumSet.has(c.reqNum)) : allCmds);

    let freshInputTokens = 0;
    let cacheWriteTokens = 0;
    let cacheReadTokens = 0;
    let outputTokens = 0;
    let thinkingTokens = 0;
    let totalCostUSD = 0;
    let freshInputCostUSD = 0;
    let cacheWriteCostUSD = 0;
    let cacheReadCostUSD = 0;
    let regularOutputCostUSD = 0;
    let thinkingCostUSD = 0;
    let pricedFreshTokens = 0;
    let pricedCacheWriteTokens = 0;
    let pricedCacheTokens = 0;
    let pricedOutputTokens = 0;
    let cacheSavingsUSD = 0;
    let pricedCount = 0;
    let unpricedCount = 0;
    let durationSec = 0;
    let tpsSum = 0;
    let tpsCount = 0;
    let retryCount = 0;
    let cacheBreakCount = 0;
    let failReqCount = 0;
    let compactionCount = 0;
    const ttfts = [];
    const byModelMap = new Map();

    for (const r of matchedReqs) {
      const dec = decomposeRequestInputTokens(r);
      const rThink = Math.min(dec.output, Math.max(0, Math.round(Number(r.thinkingTokens || 0))));
      const rTot = dec.pureFresh + dec.cacheWrite + dec.cacheRead + dec.output;
      freshInputTokens += dec.pureFresh;
      cacheWriteTokens += dec.cacheWrite;
      cacheReadTokens += dec.cacheRead;
      outputTokens += dec.output;
      thinkingTokens += rThink;
      if (r.isPriced && Number.isFinite(r.costUSD)) {
        totalCostUSD += r.costUSD;
        freshInputCostUSD += dec.pureFreshCost;
        cacheWriteCostUSD += dec.cacheWriteCost;
        cacheReadCostUSD += Number.isFinite(r.cacheReadCostUSD) ? r.cacheReadCostUSD : 0;
        regularOutputCostUSD += Number.isFinite(r.regularOutputCostUSD) ? r.regularOutputCostUSD : 0;
        thinkingCostUSD += Number.isFinite(r.thinkingCostUSD) ? r.thinkingCostUSD : 0;
        pricedFreshTokens += dec.pureFresh;
        pricedCacheWriteTokens += dec.cacheWrite;
        pricedCacheTokens += dec.cacheRead;
        pricedOutputTokens += dec.output;
        cacheSavingsUSD += Number.isFinite(r.cacheSavingsUSD) ? r.cacheSavingsUSD : 0;
        pricedCount += 1;
      } else if (rTot > 0 || (r.totalTokens || 0) > 0) {
        unpricedCount += 1;
      }
      if (Number.isFinite(r.totalDurationSec) && r.totalDurationSec > 0) {
        durationSec += r.totalDurationSec;
      }
      if (Number.isFinite(r.tps) && r.tps > 0) {
        tpsSum += r.tps;
        tpsCount += 1;
      }
      if (Number.isFinite(r.ttftSec) && r.ttftSec >= 0) {
        ttfts.push(r.ttftSec);
      }
      if (r.retryCount > 0) retryCount += r.retryCount;
      if (r.cacheBreak) cacheBreakCount += 1;
      if (r.isFailed) failReqCount += 1;
      if (r.compactedFrom > 0) compactionCount += 1;

      const mk = r.model || 'Unknown';
      let mEntry = byModelMap.get(mk);
      if (!mEntry) {
        mEntry = { model: mk, modelShort: r.modelShort || mk, reqCount: 0, freshInputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0, costUSD: 0, pricedCount: 0, unpricedCount: 0 };
        byModelMap.set(mk, mEntry);
      }
      mEntry.reqCount += 1;
      mEntry.freshInputTokens += dec.pureFresh;
      mEntry.cacheWriteTokens += dec.cacheWrite;
      mEntry.cacheReadTokens += dec.cacheRead;
      mEntry.outputTokens += dec.output;
      mEntry.thinkingTokens += rThink;
      mEntry.totalTokens += rTot;
      if (r.isPriced && Number.isFinite(r.costUSD)) {
        mEntry.costUSD += r.costUSD;
        mEntry.pricedCount += 1;
      } else if (rTot > 0 || (r.totalTokens || 0) > 0) {
        mEntry.unpricedCount += 1;
      }
    }

    const regularOutputTokens = Math.max(0, outputTokens - thinkingTokens);
    const totalTokens = freshInputTokens + cacheWriteTokens + cacheReadTokens + outputTokens;
    const totalInputDenom = freshInputTokens + cacheWriteTokens + cacheReadTokens;
    const cacheHitPct = totalInputDenom > 0 ? Number(((cacheReadTokens / totalInputDenom) * 100).toFixed(1)) : null;
    const thinkingSharePct = outputTokens > 0 ? Number(((thinkingTokens / outputTokens) * 100).toFixed(1)) : 0;

    ttfts.sort((a, b) => a - b);
    const ttftP50 = ttfts.length ? ttfts[Math.floor(ttfts.length * 0.5)] : null;
    const ttftP95 = ttfts.length ? ttfts[Math.min(ttfts.length - 1, Math.floor(ttfts.length * 0.95))] : null;
    const ttftMax = ttfts.length ? ttfts[ttfts.length - 1] : null;
    const latestTtft = matchedReqs.length ? matchedReqs[0].ttftSec : null;

    let failCmdCount = 0;
    let unknownExitCmdCount = 0;
    for (const c of matchedCmds) {
      if (c.status === 'failed') failCmdCount += 1;
      else if (c.status === 'unknown') unknownExitCmdCount += 1;
    }

    const byModel = Array.from(byModelMap.values()).map((m) => {
      const mInDenom = m.freshInputTokens + m.cacheWriteTokens + m.cacheReadTokens;
      return {
        ...m,
        cacheHitPct: mInDenom > 0 ? Number(((m.cacheReadTokens / mInDenom) * 100).toFixed(1)) : null,
        sharePct: totalTokens > 0 ? Number(((m.totalTokens / totalTokens) * 100).toFixed(1)) : 0,
        costUSD: m.pricedCount > 0 ? Number(m.costUSD.toFixed(6)) : null
      };
    }).sort((a, b) => b.totalTokens - a.totalTokens);

    const fileSet = new Set();
    for (const st of matchedSteps) {
      if (st.fileRef) fileSet.add(st.fileRef);
    }

    const effRateFresh = pricedFreshTokens > 0 ? Number(((freshInputCostUSD / pricedFreshTokens) * 1e6).toFixed(3)) : null;
    const effRateCacheWrite = pricedCacheWriteTokens > 0 ? Number(((cacheWriteCostUSD / pricedCacheWriteTokens) * 1e6).toFixed(3)) : null;
    const effRateCache = pricedCacheTokens > 0 ? Number(((cacheReadCostUSD / pricedCacheTokens) * 1e6).toFixed(3)) : null;
    const effRateOut = pricedOutputTokens > 0 ? Number((((regularOutputCostUSD + thinkingCostUSD) / pricedOutputTokens) * 1e6).toFixed(3)) : null;

    return {
      reqCount: matchedReqs.length,
      stepCount: matchedSteps.length,
      fileCount: fileSet.size,
      freshInputTokens,
      cacheWriteTokens,
      cacheReadTokens,
      outputTokens,
      regularOutputTokens,
      thinkingTokens,
      totalTokens,
      thinkingSharePct,
      cacheHitPct,
      totalCostUSD: pricedCount > 0 ? Number(totalCostUSD.toFixed(6)) : null,
      freshInputCostUSD: pricedCount > 0 ? Number(freshInputCostUSD.toFixed(6)) : null,
      cacheWriteCostUSD: pricedCount > 0 ? Number(cacheWriteCostUSD.toFixed(6)) : null,
      cacheReadCostUSD: pricedCount > 0 ? Number(cacheReadCostUSD.toFixed(6)) : null,
      regularOutputCostUSD: pricedCount > 0 ? Number(regularOutputCostUSD.toFixed(6)) : null,
      thinkingCostUSD: pricedCount > 0 ? Number(thinkingCostUSD.toFixed(6)) : null,
      effRateFresh,
      effRateCacheWrite,
      effRateCache,
      effRateOut,
      cacheSavingsUSD: pricedCount > 0 ? Number(cacheSavingsUSD.toFixed(6)) : null,
      pricedCount,
      unpricedCount,
      hasAnyPriced: pricedCount > 0,
      durationSec: Number(durationSec.toFixed(2)),
      avgTps: tpsCount > 0 ? Number((tpsSum / tpsCount).toFixed(1)) : null,
      ttftP50: ttftP50 != null ? Number(ttftP50.toFixed(2)) : null,
      ttftP95: ttftP95 != null ? Number(ttftP95.toFixed(2)) : null,
      ttftMax: ttftMax != null ? Number(ttftMax.toFixed(2)) : null,
      latestTtft: latestTtft != null ? Number(latestTtft.toFixed(2)) : null,
      failCmdCount,
      failReqCount,
      retryCount,
      cacheBreakCount,
      anomalyCount: failCmdCount + failReqCount + retryCount + cacheBreakCount,
      compactionCount,
      unknownExitCmdCount,
      byModel,
      programStats: computeCommandProgramStats(matchedCmds)
    };
  }

  /**
   * 将上下文变更原始事件类型归一化到完整面板标准 8 类枚举，避免裸英文内部键漏出到 UI
   */
  function normalizeFullPanelEventType(rawType, rawSummary = '') {
    const matchText = (text) => {
      if (!text) return null;
      if (/compact/.test(text)) return 'compaction';
      if (/inject|skill|rule|mcp/.test(text)) return 'injection';
      if (/cache|prefix_break/.test(text)) return 'cache_break';
      if (/retry|backoff/.test(text)) return 'retry';
      if (/trim|drop|prune|truncat|shrink/.test(text)) return 'trim';
      if (/err|fail|abort|interrupt|fatal/.test(text)) return 'error';
      if (/switch|model|agent|route|mode|handoff/.test(text)) return 'switch';
      return null;
    };
    const rt = String(rawType || '').trim().toLowerCase();
    const rs = String(rawSummary || '').trim().toLowerCase();
    return matchText(rt) || matchText(rs) || 'other';
  }

  function buildFullSessionLedger(input = {}) {
    const nowMs = Number.isFinite(Number(input.nowMs)) ? Number(input.nowMs) : Date.now();
    const tl = input.timeline && typeof input.timeline === 'object' ? input.timeline : null;
    const latest = input.latest && typeof input.latest === 'object' ? input.latest : null;
    const scan = input.scan && typeof input.scan === 'object' ? input.scan : null;
    const rawCalls = Array.isArray(input.calls) && input.calls.length
      ? input.calls
      : (Array.isArray(tl?.turns) ? tl.turns.flatMap((t) => Array.isArray(t?.calls) ? t.calls : []) : []);
    const unlinked = Array.isArray(tl?.unlinkedSubagentCalls) ? tl.unlinkedSubagentCalls : [];
    const seenCallKeys = new Set();
    const mergedRawCalls = [];
    for (const c of [...rawCalls, ...unlinked]) {
      if (!c || typeof c !== 'object') continue;
      const ck = String(c.callId || c.responseId || `${c.stepIndex ?? 'na'}:${c.timestamp ?? c.startedAtMs ?? mergedRawCalls.length}`);
      if (seenCallKeys.has(ck)) continue;
      seenCallKeys.add(ck);
      mergedRawCalls.push(c);
    }
    mergedRawCalls.sort((a, b) => {
      const ta = Number(a.timestamp || a.startedAtMs || a.endedAtMs || 0);
      const tb = Number(b.timestamp || b.startedAtMs || b.endedAtMs || 0);
      if (ta && tb && ta !== tb) return ta - tb;
      const sa = Number.isInteger(a.stepIndex) ? a.stepIndex : Number.MAX_SAFE_INTEGER;
      const sb = Number.isInteger(b.stepIndex) ? b.stepIndex : Number.MAX_SAFE_INTEGER;
      return sa - sb;
    });

    const rawCmds = Array.isArray(tl?.commandExecutions) ? tl.commandExecutions : [];
    const rawFiles = Array.isArray(tl?.fileActivities) ? tl.fileActivities : [];
    const rawEvents = Array.isArray(tl?.contextChangeEvents) ? tl.contextChangeEvents : [];
    const rawTraceNodes = Array.isArray(tl?.executionTrace?.nodes) ? tl.executionTrace.nodes : [];
    const timingSummary = tl?.timingSummary || null;
    const toolExecEstimated = Boolean(timingSummary?.toolExecEstimated);

    const asc = [];
    const stepToReqNum = new Map();
    const turnToReqRange = new Map();
    const prevCtxByAgent = new Map();
    const rawCoverage = {
      promptTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      ttftSec: 0
    };

    for (let i = 0; i < mergedRawCalls.length; i++) {
      const c = mergedRawCalls[i];
      const n = i + 1;
      const freshIn = Math.max(0, Math.round(Number(c.inputTokens ?? c.input_tokens ?? 0)));
      const cacheWrite = Math.max(0, Math.round(Number(c.cacheCreationInputTokens ?? c.cacheWriteTokens ?? c.cacheWriteInputTokens ?? 0)));
      const cacheRead = Math.max(0, Math.round(Number(c.cacheReadTokens ?? c.cacheTokens ?? c.cache_read_tokens ?? 0)));
      const nonCachedIn = freshIn + cacheWrite;
      const promptTokens = nonCachedIn + cacheRead;
      const output = Math.max(0, Math.round(Number(c.outputTokens ?? c.output_tokens ?? 0)));
      const thinking = Math.min(output, Math.max(0, Math.round(Number(c.thinkingTokens ?? c.thoughtsTokenCount ?? 0))));
      const regularOutput = Math.max(0, output - thinking);
      const totalTokens = promptTokens + output;
      const fallbackCtxTokens = Math.max(0, Math.round(Number(c.contextTokens ?? 0)));
      const contextTokens = Math.max(0, Math.round(Number(c.contextWindowTokens ?? (promptTokens > 0 ? promptTokens : fallbackCtxTokens) ?? 0)));
      const cacheHitPct = promptTokens > 0 ? Number(((cacheRead / promptTokens) * 100).toFixed(1)) : null;

      if (promptTokens > 0 || contextTokens > 0) rawCoverage.promptTokens += 1;
      if (c.cacheReadTokens != null || c.cacheTokens != null || c.cache_read_tokens != null || cacheRead > 0) rawCoverage.cacheReadTokens += 1;
      if (output > 0 || c.outputTokens != null || c.output_tokens != null) rawCoverage.outputTokens += 1;
      if (c.thinkingTokens != null || c.thoughtsTokenCount != null || thinking > 0) rawCoverage.thinkingTokens += 1;

      const calc = calculateRequestApiCost(c);
      const isPriced = Boolean(calc.isPriced);
      const costUSD = isPriced && Number.isFinite(calc.costUSD) ? calc.costUSD : null;
      const cacheWriteRate = calc.matchedTier ? (calc.matchedTier.cacheWritePerMillion ?? calc.matchedTier.inputPerMillion) : 0;
      const uncachedFreshCostUSD = isPriced && calc.matchedTier
        ? Number(((freshIn * calc.matchedTier.inputPerMillion) / 1e6).toFixed(6))
        : null;
      const cacheWriteCostUSD = isPriced && calc.matchedTier
        ? Number(((cacheWrite * cacheWriteRate) / 1e6).toFixed(6))
        : null;
      const freshInputCostUSD = isPriced && calc.matchedTier
        ? Number((((freshIn * calc.matchedTier.inputPerMillion) + (cacheWrite * cacheWriteRate)) / 1e6).toFixed(6))
        : null;
      const cacheReadCostUSD = isPriced && calc.matchedTier ? Number(((cacheRead * calc.matchedTier.cacheReadPerMillion) / 1e6).toFixed(6)) : null;
      const regularOutputCostUSD = isPriced && calc.matchedTier ? Number(((regularOutput * calc.matchedTier.outputPerMillion) / 1e6).toFixed(6)) : null;
      const thinkingCostUSD = isPriced && calc.matchedTier ? Number(((thinking * calc.matchedTier.outputPerMillion) / 1e6).toFixed(6)) : null;
      const cacheSavingsUSD = isPriced && calc.matchedTier
        ? Math.max(0, (cacheRead * (calc.matchedTier.inputPerMillion - calc.matchedTier.cacheReadPerMillion)) / 1e6)
        : null;

      const statusRaw = String(c.status || c.outcomeStatus || '').toLowerCase();
      const isStreaming = statusRaw === 'streaming' || statusRaw === 'running' || statusRaw === 'in_progress';
      const isFailed = statusRaw === 'error' || statusRaw === 'failed' || Boolean(c.error || c.errorMessage);
      const isInterrupted = statusRaw === 'interrupted' || statusRaw === 'aborted' || statusRaw === 'cancelled';
      const retryInfos = Array.isArray(c.retryInfos) ? c.retryInfos : [];
      const retryCount = Math.max(Number(c.retryCount || 0) || 0, retryInfos.length);
      const retryReason = String(retryInfos.at(-1)?.reason || retryInfos.at(-1)?.message || c.retryReason || '').trim();

      const agentRole = c.agentRole === 'subagent' ? 'subagent' : 'main';
      const agentName = agentRole === 'subagent'
        ? String(c.subagentRole || c.subagentType || c.agentName || 'subagent').trim()
        : 'main';
      const agentKey = `${agentRole}:${agentName}`;
      const prevAgentCtx = prevCtxByAgent.get(agentKey) || 0;
      const compactedFrom = (prevAgentCtx > 16000 && contextTokens > 0 && contextTokens < prevAgentCtx * 0.55) ? prevAgentCtx : 0;
      const cacheBreak = Boolean(
        !compactedFrom && prevAgentCtx > 16000 && contextTokens > 16000 && cacheHitPct !== null && cacheHitPct < 45
      );
      if (contextTokens > 0) prevCtxByAgent.set(agentKey, contextTokens);

      const rawStartMs = Number(c.startedAtMs || 0) || 0;
      const rawEndMs = Number(c.endedAtMs || 0) || 0;
      const rawTsMs = Number(c.timestamp || 0) || 0;
      const hasRealTs = rawStartMs > 0 || rawEndMs > 0 || rawTsMs > 0;
      const tsMs = (rawEndMs || rawTsMs || rawStartMs) || (nowMs - (mergedRawCalls.length - i) * 5000);
      const ttftSec = (c.ttftSec != null && Number.isFinite(Number(c.ttftSec)) && Number(c.ttftSec) >= 0) ? Number(c.ttftSec) : null;
      if (ttftSec != null) rawCoverage.ttftSec += 1;
      const streamingSec = (c.streamingSec != null && Number.isFinite(Number(c.streamingSec)) && Number(c.streamingSec) >= 0) ? Number(c.streamingSec) : null;
      const modelDurationSec = (c.durationSec != null && Number.isFinite(Number(c.durationSec)) && Number(c.durationSec) >= 0)
        ? Number(c.durationSec)
        : ((c.modelDurationSec != null && Number.isFinite(Number(c.modelDurationSec)) && Number(c.modelDurationSec) >= 0)
          ? Number(c.modelDurationSec)
          : ((c.modelDurationMs != null && Number.isFinite(Number(c.modelDurationMs)) && Number(c.modelDurationMs) >= 0)
            ? Number((Number(c.modelDurationMs) / 1000).toFixed(3))
            : ((ttftSec != null && streamingSec != null) ? Number((ttftSec + streamingSec).toFixed(3)) : null)));
      const callToolDurSec = (c.toolDurationSec != null && Number.isFinite(Number(c.toolDurationSec)) && Number(c.toolDurationSec) >= 0)
        ? Number(c.toolDurationSec)
        : ((c.toolDurationMs != null && Number.isFinite(Number(c.toolDurationMs)) && Number(c.toolDurationMs) >= 0)
          ? Number((Number(c.toolDurationMs) / 1000).toFixed(3))
          : 0);
      const durMs = modelDurationSec != null ? Math.round(modelDurationSec * 1000) : 0;
      const reqStartMs = rawStartMs > 0 ? rawStartMs : (rawEndMs > 0 && durMs > 0 ? Math.max(1, rawEndMs - durMs) : rawTsMs);
      const reqEndMs = rawEndMs > 0 ? rawEndMs : (rawTsMs > 0 ? rawTsMs : (rawStartMs > 0 ? rawStartMs + durMs : 0));
      const tps = (c.streamingTps != null && Number.isFinite(Number(c.streamingTps)) && Number(c.streamingTps) > 0 && Number(c.streamingTps) <= 1500)
        ? Number(c.streamingTps)
        : ((c.tps != null && Number.isFinite(Number(c.tps)) && Number(c.tps) > 0 && Number(c.tps) <= 1500) ? Number(c.tps) : null);

      const modelFull = String(c.modelLabel || c.actualModel || c.model || '').trim() || 'Unknown';
      const modelShort = modelFull.replace(/^Gemini\s+/i, 'G').replace(/^Claude\s+/i, 'C');
      const stepIndex = Number.isInteger(c.stepIndex) ? c.stepIndex : n;
      const turnIndex = Number.isInteger(c.turnIndex) ? c.turnIndex : (Number.isInteger(c.turnNumber) ? c.turnNumber : 1);

      const flags = [];
      if (isFailed) flags.push('failed');
      if (isInterrupted) flags.push('interrupted');
      if (retryCount > 0) flags.push('retry');
      if (cacheBreak) flags.push('cache_break');
      if (compactedFrom > 0) flags.push('compacted');
      if (ttftSec != null && ttftSec > 6) flags.push('slow_ttft');
      if (cacheHitPct != null && cacheHitPct < 90 && promptTokens >= 4000) flags.push('low_cache');
      if (isFailed || isInterrupted || retryCount > 0 || cacheBreak) flags.push('anomaly');

      const rec = {
        n,
        callId: String(c.callId || `req-${n}`),
        stepIndex,
        turnIndex,
        timestampMs: tsMs,
        hasRealTs,
        reqStartMs,
        reqEndMs,
        relSec: Number(((tsMs - nowMs) / 1000).toFixed(2)),
        agentRole,
        agentName,
        model: modelFull,
        modelShort,
        contextTokens,
        uncachedFreshTokens: freshIn,
        freshInputIncludesCacheWrite: true,
        freshInputTokens: nonCachedIn,
        cacheWriteTokens: cacheWrite,
        cacheReadTokens: cacheRead,
        outputTokens: output,
        thinkingTokens: thinking,
        regularOutputTokens: regularOutput,
        totalTokens,
        cacheHitPct,
        ttftSec,
        streamingSec,
        modelDurationSec,
        toolDurationSec: callToolDurSec,
        totalDurationSec: Number(((modelDurationSec || 0) + callToolDurSec).toFixed(3)),
        tps,
        toolDurEstimated: false,
        isPriced,
        costUSD,
        uncachedFreshCostUSD,
        cacheWriteCostUSD,
        freshInputCostUSD,
        cacheReadCostUSD,
        regularOutputCostUSD,
        thinkingCostUSD,
        cacheSavingsUSD,
        status: isStreaming ? 'streaming' : (isFailed ? 'failed' : (isInterrupted ? 'interrupted' : 'completed')),
        isStreaming,
        isFailed,
        isInterrupted,
        retryCount,
        retryReason,
        cacheBreak,
        cacheBreakReason: null,
        cacheBreakIdleSec: null,
        cacheBreakPrevModel: null,
        cacheRewriteSpike: false,
        compactedFrom,
        errorMessage: String(c.errorMessage || c.error || '').trim(),
        flags
      };
      asc.push(rec);
      stepToReqNum.set(stepIndex, n);
      const tr = turnToReqRange.get(turnIndex) || { min: n, max: n, firstStep: stepIndex, freshSum: 0 };
      tr.min = Math.min(tr.min, n);
      tr.max = Math.max(tr.max, n);
      tr.freshSum += nonCachedIn;
      turnToReqRange.set(turnIndex, tr);
    }

    // 为每次请求预计算同代理真实上下文净增量与三类断缓存根因，供 steps 审计表、growthSources 与 FSP 诊断抽屉共用
    const prevReqByAgent = new Map();
    for (let i = 0; i < asc.length; i++) {
      const r = asc[i];
      const agentKey = `${r.agentRole}:${r.agentName}`;
      const prevSameAgentReq = prevReqByAgent.get(agentKey) || null;
      if (r.cacheBreak) {
        const idleGapMs = (
          prevSameAgentReq
          && r.hasRealTs
          && prevSameAgentReq.hasRealTs
          && r.reqStartMs > 0
          && prevSameAgentReq.reqEndMs > 0
        )
          ? (r.reqStartMs - prevSameAgentReq.reqEndMs)
          : -1;
        if (prevSameAgentReq && r.model !== prevSameAgentReq.model) {
          r.cacheBreakReason = 'model_switch';
          r.cacheBreakIdleSec = null;
          r.cacheBreakPrevModel = prevSameAgentReq.model;
        } else if (idleGapMs >= 300000) {
          r.cacheBreakReason = 'idle_ttl';
          r.cacheBreakIdleSec = Math.round(idleGapMs / 1000);
          r.cacheBreakPrevModel = null;
        } else {
          r.cacheBreakReason = 'prefix_mutated';
          r.cacheBreakIdleSec = null;
          r.cacheBreakPrevModel = null;
        }
      } else {
        r.cacheBreakReason = null;
        r.cacheBreakIdleSec = null;
        r.cacheBreakPrevModel = null;
      }
      const isCacheReread = Boolean(
        r.cacheBreak
        || (r.cacheReadTokens === 0 && prevSameAgentReq && prevSameAgentReq.contextTokens > 16000 && !(r.compactedFrom > 0))
      );
      let netAdded = r.freshInputTokens;
      if (isCacheReread) {
        netAdded = (prevSameAgentReq && r.contextTokens > prevSameAgentReq.contextTokens)
          ? (r.contextTokens - prevSameAgentReq.contextTokens)
          : Math.min(r.freshInputTokens, Math.max(0, r.regularOutputTokens));
      } else if (prevSameAgentReq && prevSameAgentReq.contextTokens > 0 && !(r.compactedFrom > 0)) {
        const ctxDiff = r.contextTokens - prevSameAgentReq.contextTokens;
        if (r.freshInputTokens > 50000 && r.freshInputTokens >= r.contextTokens * 0.85) {
          netAdded = ctxDiff > 0 ? ctxDiff : Math.max(0, r.regularOutputTokens);
        }
      }
      r.isCacheReread = isCacheReread;
      r.netAddedTokens = Math.max(0, Math.round(netAdded));
      prevReqByAgent.set(agentKey, r);
    }

    const reqByNumMap = new Map(asc.map((r) => [r.n, r]));
    const resolveReqForStep = (stIdx) => {
      if (stIdx == null) return asc.length ? asc[asc.length - 1].n : null;
      if (stepToReqNum.has(stIdx)) return stepToReqNum.get(stIdx);
      let best = null;
      for (const r of asc) {
        if (r.stepIndex <= stIdx) best = r.n;
        else break;
      }
      return best || (asc[0]?.n ?? null);
    };

    // 历史步骤缺时间戳时，优先锚定关联请求的时间区间按序号微偏移插值，绝不以墙上 nowMs 污染历史坐标
    const stepToReqTimeMs = (stIdx, offsetSeq = 0) => {
      const reqNum = resolveReqForStep(stIdx);
      const req = reqNum != null ? reqByNumMap.get(reqNum) : null;
      if (req && req.timestampMs > 0) {
        const durMs = Math.max(400, Math.round((req.modelDurationSec || 0.5) * 1000));
        const baseStart = req.timestampMs - durMs;
        const jitterMs = Math.min(Math.max(0, durMs - 80), Math.max(0, Number(offsetSeq) || 0) * 120);
        return Math.max(1, baseStart + jitterMs);
      }
      const fallbackReq = asc.length ? asc[asc.length - 1] : null;
      if (fallbackReq && fallbackReq.timestampMs > 0) {
        return Math.max(1, fallbackReq.timestampMs - Math.max(0, Number(offsetSeq) || 0) * 120);
      }
      return nowMs;
    };

    const commands = rawCmds.map((c, idx) => {
      const stIdx = Number.isInteger(c?.stepIndex) ? c.stepIndex : null;
      const status = normalizeFullPanelCommandStatus(c);
      const hasExit = c?.exitCode !== null && c?.exitCode !== undefined && Number.isFinite(Number(c.exitCode));
      const dur = (c?.durationSec != null && Number.isFinite(Number(c.durationSec)) && Number(c.durationSec) >= 0)
        ? Number(c.durationSec)
        : ((c?.durationMs != null && Number.isFinite(Number(c.durationMs)) && Number(c.durationMs) >= 0)
          ? Number((Number(c.durationMs) / 1000).toFixed(2))
          : null);
      const rawTs = Number(c?.timestamp || c?.startMs || 0);
      const tsMs = (Number.isFinite(rawTs) && rawTs > 0) ? rawTs : stepToReqTimeMs(stIdx, idx);
      const endMs = dur != null ? tsMs + Math.round(dur * 1000) : tsMs;
      return {
        id: String(c?.id || `cmd-${idx}`),
        stepId: stIdx != null ? stIdx : -(idx + 1),
        stepIndex: stIdx,
        reqNum: resolveReqForStep(stIdx),
        program: String(c?.program || '').trim() || 'cmd',
        command: String(c?.command || '').trim(),
        exitCode: hasExit ? Number(c.exitCode) : null,
        status,
        durationSec: dur,
        isSlow: Boolean(c?.isSlow || (dur != null && dur >= 5)),
        isBackground: status === 'background' || Boolean(c?.isBackground),
        timestampMs: tsMs,
        endMs,
        relSec: 0,
        outputPreview: String(c?.outputPreview || '').trim()
      };
    }).sort((a, b) => (b.stepIndex ?? -1) - (a.stepIndex ?? -1) || b.timestampMs - a.timestampMs);

    // 四源无条件去重融合构建完整 6 轨 steps（rawTraceNodes + asc 模型/子代理 + commands + rawFiles 文件/检索）
    const steps = [];
    const seenStepKeys = new Set();
    const seenStepLane = new Set();
    const seenReqModelCall = new Set();
    const seenStepLaneFile = new Set();
    let syntheticStepSeq = 1;
    const addStep = (item, isModelCallStep = false) => {
      if (isModelCallStep && item.reqNum != null && (item.lane === 'model' || item.lane === 'subagent')) {
        const rk = `${item.reqNum}:${item.lane}`;
        if (seenReqModelCall.has(rk)) return false;
        seenReqModelCall.add(rk);
      }
      const key = `${item.stepId}:${item.lane}:${item.summary.slice(0, 48)}`;
      if (seenStepKeys.has(key)) return false;
      seenStepKeys.add(key);
      seenStepLane.add(`${item.stepId}:${item.lane}`);
      if (item.fileRef) {
        seenStepLaneFile.add(`${item.stepId}:${item.lane}:${String(item.fileRef).toLowerCase()}`);
      }
      steps.push(item);
      return true;
    };

    // 来源 1：执行轨迹原始节点
    for (let ni = 0; ni < rawTraceNodes.length; ni++) {
      const node = rawTraceNodes[ni];
      if (!node || typeof node !== 'object') continue;
      const stIdx = Number.isInteger(node.stepIndex) ? node.stepIndex : syntheticStepSeq++;
      const cat = String(node.category || '').toLowerCase();
      const lbl = String(node.label || '').toLowerCase();
      let lane = 'model';
      if (node.agentRole === 'subagent' || cat === 'subagent') lane = 'subagent';
      else if (cat === 'tool') {
        if (/command|terminal|shell|run_command/.test(lbl)) lane = 'command';
        else if (/search|grep|find/.test(lbl)) lane = 'search';
        else lane = 'file';
      } else if (cat === 'command') lane = 'command';
      else if (cat === 'file') lane = 'file';
      else if (cat === 'search') lane = 'search';
      else if (cat === 'background') lane = 'background';
      const dur = (node.durationSec != null && Number.isFinite(Number(node.durationSec)) && Number(node.durationSec) >= 0)
        ? Number(node.durationSec)
        : null;
      const rawStart = Number(node.startMs || node.timestamp || 0);
      const startMs = (Number.isFinite(rawStart) && rawStart > 0) ? rawStart : stepToReqTimeMs(stIdx, ni);
      const rawEnd = Number(node.endMs || 0);
      const endMs = (Number.isFinite(rawEnd) && rawEnd > 0)
        ? Math.max(startMs, rawEnd)
        : (dur != null ? startMs + Math.round(dur * 1000) : startMs);
      const hasExit = node.exitCode !== null && node.exitCode !== undefined && Number.isFinite(Number(node.exitCode));
      const stStatus = lane === 'command'
        ? normalizeFullPanelCommandStatus({ status: node.status, exitCode: node.exitCode, isBackground: node.isBackground })
        : (String(node.status || '').toLowerCase() === 'error' || String(node.status || '').toLowerCase() === 'failed'
          ? 'failed'
          : (String(node.status || '').toLowerCase() === 'running' ? 'running' : 'completed'));
      const linkedReqNum = resolveReqForStep(stIdx);
      const linkedReq = linkedReqNum != null ? reqByNumMap.get(linkedReqNum) : null;
      const rawNodeTok = Math.max(0, Math.round(Number(node.tokens || 0)));
      const isModelCallNode = (lane === 'model' || lane === 'subagent')
        && (cat === 'assistant' || cat === 'model' || cat === 'subagent' || !cat);
      let stepTokens = rawNodeTok;
      if (lane === 'model' || lane === 'subagent') {
        if (cat === 'thinking') {
          stepTokens = rawNodeTok > 50000
            ? (linkedReq ? linkedReq.thinkingTokens : 0)
            : rawNodeTok;
        } else if (isModelCallNode) {
          // 模型调用节点在 buildExecutionTrace 中 node.tokens 存的是整轮总上下文，步骤审计表必须统一用同代理单步真实净增
          stepTokens = linkedReq
            ? linkedReq.netAddedTokens
            : (rawNodeTok > 50000 ? 0 : rawNodeTok);
        } else if (rawNodeTok > 50000) {
          stepTokens = linkedReq ? linkedReq.netAddedTokens : 0;
        }
      }
      addStep({
        stepId: stIdx,
        lane,
        opName: String(node.label || node.toolName || lane),
        summary: String(node.summary || node.detail || node.label || lane).trim(),
        reqNum: linkedReqNum,
        durationSec: dur,
        isEstimated: Boolean(node.isEstimated || (lane !== 'model' && toolExecEstimated && dur != null)),
        startMs,
        endMs,
        relSec: 0,
        endRelSec: 0,
        status: stStatus,
        exitCode: hasExit ? Number(node.exitCode) : null,
        isFailed: stStatus === 'failed',
        isRunning: stStatus === 'running',
        fileRef: node.filePath ? String(node.filePath).split(/[\\/]/).pop() : null,
        tokens: stepTokens
      }, isModelCallNode);
    }

    // 来源 2：全部模型与子代理请求无条件补入（同时按 reqNum + lane 去重防止 rawTraceNodes 与 asc 差 1 重复行）
    for (const r of asc) {
      const lane = r.agentRole === 'subagent' ? 'subagent' : 'model';
      if (seenStepLane.has(`${r.stepIndex}:${lane}`) || seenReqModelCall.has(`${r.n}:${lane}`)) continue;
      const durMs = Math.round((r.modelDurationSec || 0.4) * 1000);
      const startMs = Math.max(1, r.timestampMs - durMs);
      const endMs = Math.max(startMs, r.timestampMs);
      addStep({
        stepId: r.stepIndex,
        lane,
        opName: lane === 'subagent' ? 'subagent' : 'model',
        summary: r.agentRole === 'subagent' ? `${r.modelShort} (${r.agentName})` : r.modelShort,
        reqNum: r.n,
        durationSec: r.modelDurationSec,
        isEstimated: false,
        startMs,
        endMs,
        relSec: 0,
        endRelSec: 0,
        status: r.status,
        exitCode: null,
        isFailed: r.isFailed,
        isRunning: r.isStreaming,
        fileRef: null,
        tokens: r.netAddedTokens
      }, true);
    }

    // 来源 3：全部命令与后台任务无条件去重补入
    for (const c of commands) {
      addStep({
        stepId: c.stepId,
        lane: c.isBackground ? 'background' : 'command',
        opName: 'run_command',
        summary: c.command,
        reqNum: c.reqNum,
        durationSec: c.durationSec,
        isEstimated: false,
        startMs: c.timestampMs,
        endMs: c.endMs,
        relSec: 0,
        endRelSec: 0,
        status: c.status,
        exitCode: c.exitCode,
        isFailed: c.status === 'failed',
        isRunning: c.status === 'running',
        fileRef: null,
        tokens: 0
      });
    }

    // 来源 4：文件读写与检索活动无条件去重补入 file / search 泳道，确保多文件会话轨道饱满可见
    let fileSynthSeq = 0;
    for (const f of rawFiles) {
      if (!f || typeof f !== 'object') continue;
      const baseName = String(f.basename || (f.path ? String(f.path).split(/[\\/]/).pop() : '')).trim();
      if (!baseName) continue;
      const ops = Array.isArray(f.operations) && f.operations.length ? f.operations : null;
      if (ops) {
        for (let oi = 0; oi < ops.length; oi++) {
          const op = ops[oi];
          if (!op || typeof op !== 'object') continue;
          const okind = String(op.kind || f.primaryKind || 'read').toLowerCase();
          const lane = okind === 'search' ? 'search' : 'file';
          const stIdx = Number.isInteger(op.stepIndex) ? op.stepIndex : (Number.isInteger(f.lastStepIndex) ? f.lastStepIndex : null);
          const stepId = stIdx != null ? stIdx : -(10000 + (++fileSynthSeq));
          if (seenStepLaneFile.has(`${stepId}:${lane}:${baseName.toLowerCase()}`)) continue;
          const rawTs = Number(op.timestamp || op.startMs || 0);
          const startMs = (Number.isFinite(rawTs) && rawTs > 0) ? rawTs : stepToReqTimeMs(stIdx, oi + 1);
          const hasDur = op.durationSec != null && Number.isFinite(Number(op.durationSec)) && Number(op.durationSec) >= 0;
          const estDur = okind === 'write' ? 0.45 : (okind === 'search' ? 0.35 : 0.22);
          const dur = hasDur ? Number(op.durationSec) : estDur;
          const endMs = startMs + Math.round(dur * 1000);
          const opName = okind === 'write' ? 'edit_file' : (okind === 'search' ? 'search_files' : 'read_file');
          const summary = op.range ? `${baseName} (${op.range})` : baseName;
          addStep({
            stepId,
            lane,
            opName,
            summary,
            reqNum: resolveReqForStep(stIdx),
            durationSec: dur,
            isEstimated: !hasDur,
            startMs,
            endMs,
            relSec: 0,
            endRelSec: 0,
            status: 'completed',
            exitCode: null,
            isFailed: false,
            isRunning: false,
            fileRef: baseName,
            tokens: Math.max(0, Math.round(Number(op.tokens || 0)))
          });
        }
      } else {
        const stIdx = Number.isInteger(f.lastStepIndex) ? f.lastStepIndex : null;
        if ((f.writeCount || 0) > 0 || (f.readCount || 0) > 0) {
          const isWrite = (f.writeCount || 0) > 0;
          const stepId = stIdx != null ? stIdx : -(10000 + (++fileSynthSeq));
          if (!seenStepLaneFile.has(`${stepId}:file:${baseName.toLowerCase()}`)) {
            const startMs = stepToReqTimeMs(stIdx, 1);
            const dur = isWrite ? 0.45 : 0.22;
            addStep({
              stepId,
              lane: 'file',
              opName: isWrite ? 'edit_file' : 'read_file',
              summary: baseName,
              reqNum: resolveReqForStep(stIdx),
              durationSec: dur,
              isEstimated: true,
              startMs,
              endMs: startMs + Math.round(dur * 1000),
              relSec: 0,
              endRelSec: 0,
              status: 'completed',
              exitCode: null,
              isFailed: false,
              isRunning: false,
              fileRef: baseName,
              tokens: 0
            });
          }
        }
        if ((f.searchCount || 0) > 0) {
          const stepId = stIdx != null ? stIdx : -(10000 + (++fileSynthSeq));
          if (!seenStepLaneFile.has(`${stepId}:search:${baseName.toLowerCase()}`)) {
            const startMs = stepToReqTimeMs(stIdx, 2);
            const dur = 0.35;
            addStep({
              stepId,
              lane: 'search',
              opName: 'search_files',
              summary: baseName,
              reqNum: resolveReqForStep(stIdx),
              durationSec: dur,
              isEstimated: true,
              startMs,
              endMs: startMs + Math.round(dur * 1000),
              relSec: 0,
              endRelSec: 0,
              status: 'completed',
              exitCode: null,
              isFailed: false,
              isRunning: false,
              fileRef: baseName,
              tokens: 0
            });
          }
        }
      }
    }

    // 把关联到请求的工具耗时累加到请求对象上，仅在无真实工具耗时时保持 0
    const toolDurByReq = new Map();
    for (const st of steps) {
      if (st.lane !== 'model' && st.lane !== 'subagent' && st.reqNum != null && Number.isFinite(st.durationSec) && st.durationSec > 0) {
        toolDurByReq.set(st.reqNum, (toolDurByReq.get(st.reqNum) || 0) + st.durationSec);
      }
    }
    for (const r of asc) {
      const stepToolDur = toolDurByReq.get(r.n) || 0;
      const td = stepToolDur > 0 ? stepToolDur : (r.toolDurationSec || 0);
      r.toolDurationSec = Number(td.toFixed(2));
      r.totalDurationSec = Number(((r.modelDurationSec || 0) + r.toolDurationSec).toFixed(2));
      r.toolDurEstimated = stepToolDur > 0 ? toolExecEstimated : false;
    }

    steps.sort((a, b) => b.stepId - a.stepId || b.startMs - a.startMs);

    // 统一计算会话真实活动起止时刻与时间轴锚点：流式/运行中锚定墙上时钟，历史静置会话锚定末次活动时刻
    let firstActivityMs = Infinity;
    let lastActivityMs = 0;
    const recordRange = (sMs, eMs) => {
      if (Number.isFinite(sMs) && sMs > 0) {
        if (sMs < firstActivityMs) firstActivityMs = sMs;
        if (sMs > lastActivityMs) lastActivityMs = sMs;
      }
      if (Number.isFinite(eMs) && eMs > 0) {
        if (eMs < firstActivityMs) firstActivityMs = eMs;
        if (eMs > lastActivityMs) lastActivityMs = eMs;
      }
    };
    for (const r of asc) {
      const rStart = r.timestampMs - Math.round((r.totalDurationSec || r.modelDurationSec || 0) * 1000);
      recordRange(rStart, r.timestampMs);
    }
    for (const c of commands) {
      recordRange(c.timestampMs, c.endMs);
    }
    for (const s of steps) {
      recordRange(s.startMs, s.endMs);
    }
    if (!Number.isFinite(firstActivityMs)) firstActivityMs = 0;

    const latestAscReq = asc.length ? asc[asc.length - 1] : null;
    const isLiveStreaming = Boolean(latestAscReq?.isStreaming || steps.some((s) => s.isRunning));
    const runningCount = (isLiveStreaming ? 1 : 0) + commands.filter((c) => c.status === 'running' || c.status === 'background').length;
    const isTimelineLiveAnchored = Boolean(isLiveStreaming || runningCount > 0 || !lastActivityMs);
    const timelineAnchorMs = isTimelineLiveAnchored ? nowMs : lastActivityMs;
    const sessionSpanSec = (firstActivityMs > 0 && lastActivityMs >= firstActivityMs)
      ? Math.max(10, Math.ceil((lastActivityMs - firstActivityMs) / 1000))
      : 0;

    // 所有相对秒坐标一律相对于 timelineAnchorMs 计算，彻底消灭历史静置会话坐标飞出可视窗的问题
    for (const r of asc) {
      r.relSec = Number(((r.timestampMs - timelineAnchorMs) / 1000).toFixed(2));
    }
    for (const c of commands) {
      c.relSec = Number(((c.timestampMs - timelineAnchorMs) / 1000).toFixed(2));
    }
    for (const s of steps) {
      s.relSec = Number(((s.startMs - timelineAnchorMs) / 1000).toFixed(2));
      s.endRelSec = Number((((s.endMs || s.startMs) - timelineAnchorMs) / 1000).toFixed(2));
    }

    const files = rawFiles.map((f) => {
      const baseName = String(f?.basename || (f?.path ? String(f.path).split(/[\\/]/).pop() : '')).trim();
      const ops = Array.isArray(f?.operations) ? f.operations : [];
      let lastWriteStep = -1;
      for (const op of ops) {
        if (op?.kind === 'write' && Number.isInteger(op?.stepIndex)) {
          lastWriteStep = Math.max(lastWriteStep, op.stepIndex);
        }
      }
      if (lastWriteStep < 0 && f?.writeCount > 0 && Number.isInteger(f?.lastStepIndex)) {
        lastWriteStep = f.lastStepIndex;
      }
      let testStatus = 'read_only';
      if (lastWriteStep >= 0) {
        const afterTests = commands.filter((c) => (c.stepIndex ?? -1) > lastWriteStep && /\b(test|vitest|jest|pytest|verify|check)\b/i.test(c.command));
        if (!afterTests.length) testStatus = 'untested';
        else if (afterTests.some((c) => c.status === 'failed')) testStatus = 'tested_fail';
        else if (afterTests.some((c) => c.status === 'completed')) testStatus = 'tested_ok';
        else testStatus = 'unknown';
      }
      return {
        path: String(f?.path || baseName),
        basename: baseName,
        primaryKind: f?.primaryKind || (f?.writeCount > 0 ? 'write' : 'read'),
        readCount: Number(f?.readCount || 0),
        writeCount: Number(f?.writeCount || 0),
        searchCount: Number(f?.searchCount || 0),
        imageCount: Number(f?.imageCount || 0),
        totalCount: Number(f?.totalCount || 0),
        addedLines: Number(f?.addedLines || 0),
        removedLines: Number(f?.removedLines || 0),
        lastStepIndex: Number.isInteger(f?.lastStepIndex) ? f.lastStepIndex : null,
        testStatus,
        operations: ops
      };
    });

    const events = rawEvents.map((ev, idx) => {
      const stIdx = Number.isInteger(ev?.stepIndex) ? ev.stepIndex : null;
      const rawType = String(ev?.type || 'other').trim().toLowerCase();
      const rawSummary = String(ev?.summary || ev?.label || ev?.detail || '').trim();
      const normType = normalizeFullPanelEventType(rawType, rawSummary);
      const delta = ev?.tokensSaved > 0 ? -Math.abs(Number(ev.tokensSaved)) : (ev?.deltaTokens != null ? Number(ev.deltaTokens) : 0);
      const rawSumLow = rawSummary.toLowerCase();
      const summaryNeedsLocale = !rawSummary
        || rawSumLow === rawType
        || /^[a-z0-9]+(?:_[a-z0-9]+)+$/i.test(rawSummary)
        || /^(?:unknown_drop|model|model_switch|cache_break|compaction|prune|inject|injection|retry|error|trim|switch|other|handoff|mode|context_jump)$/i.test(rawSumLow);
      return {
        id: `ev-${idx}-${stIdx ?? 'na'}`,
        stepIndex: stIdx,
        reqNum: resolveReqForStep(stIdx),
        type: normType,
        rawType,
        summary: rawSummary || normType,
        summaryNeedsLocale,
        fromModel: ev?.fromModel ? String(ev.fromModel).trim() : null,
        toModel: ev?.toModel ? String(ev.toModel).trim() : null,
        deltaTokens: Number.isFinite(delta) ? Math.round(delta) : 0,
        tokensSaved: ev?.tokensSaved > 0
          ? Math.max(0, Math.round(Number(ev.tokensSaved)))
          : ((normType === 'compaction' || normType === 'prune') && Number.isFinite(delta) && delta < 0
            ? Math.abs(Math.round(delta))
            : 0)
      };
    }).sort((a, b) => (b.stepIndex ?? -1) - (a.stepIndex ?? -1));

    const requests = [...asc].reverse();
    const dbCtx = input.contextFromDb || tl?.contextFromDb || null;
    const latestCtxUsed = Number(
      dbCtx?.usedTokens
      ?? input.contextUsed
      ?? latest?.actual
      ?? requests[0]?.contextTokens
      ?? 0
    ) || 0;
    const contextLimit = Number(
      dbCtx?.maxTokens
      ?? input.contextBudget
      ?? latest?.budget
      ?? latest?.serviceLimit
      ?? input.hostContextWindowUsage?.limit
      ?? 0
    ) || 512000;
    const contextStructure = mapDbContextToEightCategories(dbCtx)
      || mapEstimatedBreakdownToEightCategories(input.breakdown || tl?.breakdown, latestCtxUsed, contextLimit, scan?.groups);

    // 补充可核实的规则/Skill/MCP 注入条目并关联本机扫描的受控 itemId（保留同名多来源独立条目且不暴露明文绝对路径）
    const existingInjKeys = new Set((contextStructure.injectedItems || []).map((x) => `${x.category}:${String(x.name || '').toLowerCase()}`));
    const existingInjItemIds = new Set();
    const envInv = input.contextInventory || tl?.contextEnvInventory || null;

    const addInjectedItem = (item) => {
      if (!item || !item.name) return;
      const itemId = typeof item.itemId === 'string' && item.itemId.trim() ? item.itemId.trim() : '';
      if (itemId) {
        if (existingInjItemIds.has(itemId)) return;
        existingInjItemIds.add(itemId);
        contextStructure.injectedItems.push({
          kind: item.kind,
          category: item.category,
          name: item.name,
          itemId,
          scope: String(item.scope || '').trim(),
          server: String(item.server || '').trim(),
          stepIndex: Number.isInteger(item.stepIndex) ? item.stepIndex : null,
          tokens: Math.max(0, Math.round(Number(item.tokens || 0))),
          isEstimated: Boolean(item.isEstimated)
        });
        existingInjKeys.add(`${item.category}:${String(item.name).toLowerCase()}`);
        return;
      }
      const key = `${item.category}:${String(item.name).toLowerCase()}`;
      if (existingInjKeys.has(key)) return;
      existingInjKeys.add(key);
      contextStructure.injectedItems.push({
        kind: item.kind,
        category: item.category,
        name: item.name,
        stepIndex: Number.isInteger(item.stepIndex) ? item.stepIndex : null,
        tokens: Math.max(0, Math.round(Number(item.tokens || 0))),
        isEstimated: Boolean(item.isEstimated)
      });
    };

    if (envInv && typeof envInv === 'object') {
      const envEntries = [];
      for (const mf of (Array.isArray(envInv.memoryFiles) ? envInv.memoryFiles : [])) {
        if (!mf?.itemId || !mf?.name) continue;
        envEntries.push({
          kind: 'rule',
          category: 'rules',
          name: String(mf.name).trim(),
          itemId: String(mf.itemId).trim(),
          scope: String(mf.scope || '').trim(),
          server: '',
          tokens: Math.max(0, Math.round(Number(mf.estimatedTokens || mf.tokens || 0))),
          isEstimated: true
        });
      }
      for (const sk of (Array.isArray(envInv.skills) ? envInv.skills : [])) {
        if (!sk?.itemId || !sk?.name) continue;
        envEntries.push({
          kind: 'Skill',
          category: 'skills',
          name: String(sk.name).trim(),
          itemId: String(sk.itemId).trim(),
          scope: String(sk.scope || '').trim(),
          server: '',
          tokens: Math.max(0, Math.round(Number(sk.estimatedTokens || sk.tokens || 0))),
          isEstimated: true
        });
      }
      for (const ins of (Array.isArray(envInv.mcpInstructions) ? envInv.mcpInstructions : [])) {
        if (!ins?.itemId) continue;
        const label = String(ins.name || (ins.server ? `${ins.server}/instructions.md` : 'instructions.md')).trim();
        envEntries.push({
          kind: 'MCP',
          category: 'tools',
          name: label,
          itemId: String(ins.itemId).trim(),
          scope: String(ins.server || 'mcp').trim(),
          server: String(ins.server || '').trim(),
          tokens: Math.max(0, Math.round(Number(ins.estimatedTokens || ins.tokens || 0))),
          isEstimated: true
        });
      }
      for (const mt of (Array.isArray(envInv.mcpTools) ? envInv.mcpTools : [])) {
        if (!mt?.itemId) continue;
        const label = String(mt.fullName || mt.tool || mt.name || '').trim();
        if (!label) continue;
        envEntries.push({
          kind: 'MCP',
          category: 'tools',
          name: label,
          itemId: String(mt.itemId).trim(),
          scope: String(mt.server || 'mcp').trim(),
          server: String(mt.server || '').trim(),
          tokens: Math.max(0, Math.round(Number(mt.estimatedTokens || mt.tokens || 0))),
          isEstimated: true
        });
      }

      // 将既有 dbCtx 条目在唯一匹配时直接补挂 itemId/scope；多来源同名或尚未出现的条目独立追加
      const envByCatName = new Map();
      for (const ee of envEntries) {
        const k = `${ee.category}:${ee.name.toLowerCase()}`;
        if (!envByCatName.has(k)) envByCatName.set(k, []);
        envByCatName.get(k).push(ee);
      }
      for (const cur of contextStructure.injectedItems) {
        if (cur.itemId) {
          existingInjItemIds.add(cur.itemId);
          continue;
        }
        const k = `${cur.category}:${String(cur.name || '').toLowerCase()}`;
        const matches = envByCatName.get(k);
        if (matches && matches.length === 1 && !existingInjItemIds.has(matches[0].itemId)) {
          cur.itemId = matches[0].itemId;
          cur.scope = matches[0].scope;
          cur.server = matches[0].server;
          existingInjItemIds.add(matches[0].itemId);
        }
      }
      for (const ee of envEntries) {
        addInjectedItem(ee);
      }
    }
    for (const ev of events) {
      if (/inject|skill|rule/.test(ev.type)) {
        const isSkill = /skill/i.test(ev.type) || /skill/i.test(ev.summary);
        addInjectedItem({
          kind: isSkill ? 'Skill' : 'rule',
          category: isSkill ? 'skills' : 'rules',
          name: ev.summary,
          stepIndex: ev.stepIndex,
          tokens: Math.abs(ev.deltaTokens || 0),
          isEstimated: true
        });
      }
    }
    for (const st of steps) {
      const ref = String(st.fileRef || st.summary || '');
      if (/SKILL\.md$/i.test(ref)) {
        addInjectedItem({ kind: 'Skill', category: 'skills', name: st.fileRef || ref, stepIndex: st.stepId, tokens: st.tokens || 0, isEstimated: st.tokens <= 0 });
      } else if (/(?:AGENTS|CLAUDE|GEMINI)\.md$/i.test(ref)) {
        addInjectedItem({ kind: 'rule', category: 'rules', name: st.fileRef || ref, stepIndex: st.stepId, tokens: st.tokens || 0, isEstimated: st.tokens <= 0 });
      }
    }
    contextStructure.injectedItems.sort((a, b) => b.tokens - a.tokens || (a.stepIndex ?? 999999) - (b.stepIndex ?? 999999));
    contextStructure.ballastSummary = computeHarnessBallastRatio({
      residentTokens: contextStructure.residentTokens,
      usedTokens: latestCtxUsed,
      limitTokens: contextLimit,
      items: contextStructure.items,
      injectedItems: contextStructure.injectedItems
    });

    // 从真实步骤与请求派生上下文增长来源排行
    const classifyStepContextCat = (st) => {
      const txt = `${st.opName || ''} ${st.summary || ''} ${st.fileRef || ''}`.toLowerCase();
      if (/skill\.md|\bskill\b/.test(txt)) return 'skills';
      if (/agents\.md|claude\.md|\brule\b/.test(txt)) return 'rules';
      if (st.lane === 'file' || /read_file|view_file|edit_file|write_file/.test(txt)) return 'files';
      if (st.lane === 'command' || st.lane === 'background' || st.lane === 'search') return 'toolResults';
      if (st.lane === 'model' || st.lane === 'subagent') return 'dialogue';
      return 'toolResults';
    };
    const stepsByReq = new Map();
    for (const st of steps) {
      if (st.reqNum == null) continue;
      if (!stepsByReq.has(st.reqNum)) stepsByReq.set(st.reqNum, []);
      stepsByReq.get(st.reqNum).push(st);
    }
    const growthSources = [];
    const seenGrowth = new Set();
    for (let i = 0; i < asc.length; i++) {
      const r = asc[i];
      // 严格仅与同一 agentName 的相邻请求比较上下文净增，同时剔除缓存失效重读导致的虚高 freshInput
      let prevSameAgentReq = null;
      for (let j = i - 1; j >= 0; j--) {
        if (asc[j].agentName === r.agentName) {
          prevSameAgentReq = asc[j];
          break;
        }
      }
      let nextSameAgentReq = null;
      for (let j = i + 1; j < asc.length; j++) {
        if (asc[j].agentName === r.agentName) {
          nextSameAgentReq = asc[j];
          break;
        }
      }
      const isCacheReread = Boolean(r.isCacheReread);
      const effectiveFresh = r.netAddedTokens != null ? r.netAddedTokens : r.freshInputTokens;
      const selfGrowth = (effectiveFresh + r.regularOutputTokens) > 0
        ? (effectiveFresh + r.regularOutputTokens)
        : effectiveFresh;
      let reqDelta = selfGrowth;
      if (nextSameAgentReq && !(nextSameAgentReq.compactedFrom > 0) && nextSameAgentReq.contextTokens > r.contextTokens) {
        const sameDiff = nextSameAgentReq.contextTokens - r.contextTokens;
        const poolCap = Math.max(effectiveFresh + r.outputTokens, sameDiff);
        reqDelta = Math.min(sameDiff, poolCap);
      }
      const relSteps = (stepsByReq.get(r.n) || []).filter((s) => s.lane !== 'model' && s.lane !== 'subagent');
      if (relSteps.length > 0) {
        const exactSum = relSteps.reduce((acc, s) => acc + (s.tokens > 0 ? s.tokens : 0), 0);
        const needEst = relSteps.filter((s) => s.tokens <= 0);
        const remPool = Math.max(0, reqDelta - exactSum);
        const weightSum = needEst.reduce((acc, s) => acc + Math.max(12, String(s.summary || '').length), 0) || 1;
        for (const st of relSteps) {
          const isEst = st.tokens <= 0;
          const weight = Math.max(12, String(st.summary || '').length) / weightSum;
          const added = isEst ? Math.round(remPool * weight) : st.tokens;
          if (added <= 0) continue;
          const gk = `${st.stepId}:${st.opName}:${st.summary.slice(0, 32)}`;
          if (seenGrowth.has(gk)) continue;
          seenGrowth.add(gk);
          growthSources.push({
            stepIndex: st.stepId,
            reqNum: r.n,
            opName: st.opName,
            label: st.fileRef ? `${st.opName} ${st.fileRef}` : st.summary,
            category: classifyStepContextCat(st),
            addedTokens: added,
            isEstimated: isEst
          });
        }
      } else if (effectiveFresh > 0) {
        const gk = `req:${r.n}:${r.stepIndex}`;
        if (!seenGrowth.has(gk)) {
          seenGrowth.add(gk);
          growthSources.push({
            stepIndex: r.stepIndex,
            reqNum: r.n,
            opName: 'model',
            label: r.agentRole === 'subagent' ? `${r.modelShort} (${r.agentName})` : r.modelShort,
            category: 'dialogue',
            addedTokens: effectiveFresh,
            isEstimated: isCacheReread
          });
        }
      }
    }
    growthSources.sort((a, b) => b.addedTokens - a.addedTokens || (b.stepIndex ?? 0) - (a.stepIndex ?? 0));
    contextStructure.growthSources = growthSources.slice(0, 80);

    // 读取与检索流水（合并文件读操作与检索类步骤）
    const readSearchLogs = [];
    const seenReadKeys = new Set();
    const stepByIdMap = new Map(steps.map((s) => [s.stepId, s]));
    for (const f of files) {
      for (const op of (f.operations || [])) {
        if (!op || typeof op !== 'object') continue;
        const okind = String(op.kind || '').toLowerCase();
        if (okind !== 'read' && okind !== 'search') continue;
        const stIdx = Number.isInteger(op.stepIndex) ? op.stepIndex : f.lastStepIndex;
        const stObj = stIdx != null ? stepByIdMap.get(stIdx) : null;
        const rangeTxt = op.range
          ? String(op.range)
          : ((op.startLine != null && op.endLine != null) ? `L${op.startLine}–${op.endLine}` : String(op.detail || op.query || '').trim());
        const key = `${okind}:${stIdx ?? 'na'}:${f.basename}:${rangeTxt}`;
        if (seenReadKeys.has(key)) continue;
        seenReadKeys.add(key);
        readSearchLogs.push({
          kind: okind === 'search' ? 'search' : 'read',
          target: f.basename,
          rangeOrDetail: rangeTxt || '—',
          stepIndex: stIdx,
          reqNum: stObj ? stObj.reqNum : resolveReqForStep(stIdx),
          tokens: Math.max(0, Math.round(Number(op.tokens || stObj?.tokens || 0))),
          timestampMs: Number(op.timestamp || stObj?.startMs || stepToReqTimeMs(stIdx) || nowMs)
        });
      }
    }
    for (const st of steps) {
      const opLow = String(st.opName || '').toLowerCase();
      const isSearch = st.lane === 'search' || /grep|search|find/.test(opLow);
      const isRead = !isSearch && st.lane === 'file' && !/edit|write|replace|delete|create/.test(opLow);
      if (!isSearch && !isRead) continue;
      const target = isRead ? (st.fileRef || st.summary) : st.summary;
      const kind = isSearch ? 'search' : 'read';
      const key = `${kind}:${st.stepId}:${target}`;
      if (seenReadKeys.has(key)) continue;
      seenReadKeys.add(key);
      readSearchLogs.push({
        kind,
        target,
        rangeOrDetail: st.opName || (isSearch ? 'search' : 'read'),
        stepIndex: st.stepId,
        reqNum: st.reqNum,
        tokens: st.tokens || 0,
        timestampMs: st.startMs
      });
    }
    readSearchLogs.sort((a, b) => (b.stepIndex ?? -1) - (a.stepIndex ?? -1) || b.timestampMs - a.timestampMs);

    // 按程序聚合命令统计
    const programStats = computeCommandProgramStats(commands);

    // 基于真实请求时间与速率生成 4 点立体脉冲包络采样序列（相对 timelineAnchorMs 计算）
    const flowSamples = [];
    for (const r of asc) {
      const totalDur = Math.max(0.4, r.totalDurationSec || r.modelDurationSec || 1);
      const ttft = Math.max(0.2, r.ttftSec != null ? Math.min(r.ttftSec, totalDur * 0.85) : Math.min(totalDur * 0.4, 1.0));
      const endMs = r.timestampMs;
      const startMs = endMs - Math.round(totalDur * 1000);
      const ttftEndMs = Math.min(endMs - 60, startMs + Math.round(ttft * 1000));
      const ttftPeakMs = startMs + Math.round(ttft * 500);
      const streamPeakMs = Math.min(endMs - 20, ttftEndMs + Math.max(100, Math.round((endMs - ttftEndMs) * 0.45)));
      const readRate = Math.round((r.freshInputTokens + r.cacheReadTokens) / Math.max(0.2, ttft));
      const outRate = r.tps != null
        ? r.tps
        : (r.outputTokens > 0 ? Number((r.outputTokens / Math.max(0.2, (r.streamingSec || (totalDur - ttft) || 0.5))).toFixed(1)) : 0);
      const costRate = r.isPriced && Number.isFinite(r.costUSD)
        ? Number(((r.costUSD / Math.max(0.5, totalDur)) * 60).toFixed(4))
        : 0;
      const pushSample = (ts, rd, out, cost, streaming) => {
        flowSamples.push({
          relSec: Number(((ts - timelineAnchorMs) / 1000).toFixed(2)),
          timestampMs: ts,
          readRateTokSec: Math.max(0, Math.round(rd)),
          outRateTokSec: Math.max(0, Number(out.toFixed(1))),
          costRateUsdMin: Math.max(0, Number(cost.toFixed(4))),
          reqNum: r.n,
          isStreaming: Boolean(streaming)
        });
      };
      // 1) 请求发起前沿 2) TTFT 提示词与缓存高速吞吐峰值 3) Streaming 生成峰值 4) 生成收尾采样
      pushSample(startMs, readRate * 0.65, 0, costRate * 0.7, false);
      pushSample(ttftPeakMs, readRate, 0, costRate, false);
      pushSample(streamPeakMs, readRate * 0.12, outRate, costRate, Boolean(r.isStreaming));
      pushSample(endMs, readRate * 0.05, outRate * 0.82, costRate * 0.85, Boolean(r.isStreaming));
    }
    flowSamples.sort((a, b) => a.timestampMs - b.timestampMs);

    // 真实 API 字段覆盖率审计
    const reqTotal = asc.length;
    const mkCoverage = (key, fieldName, covered, precision) => ({
      key,
      fieldName,
      coveredCount: covered,
      totalCount: reqTotal,
      coveragePct: reqTotal > 0 ? Number(((covered / reqTotal) * 100).toFixed(1)) : 0,
      precision: reqTotal === 0 ? 'missing' : (covered > 0 ? precision : 'missing')
    });
    const fieldCoverage = [
      mkCoverage('promptTokens', 'promptTokenCount', rawCoverage.promptTokens, 'exact'),
      mkCoverage('cacheReadTokens', 'cachedContentTokens', rawCoverage.cacheReadTokens, 'exact'),
      mkCoverage('outputTokens', 'candidatesTokens', rawCoverage.outputTokens, 'exact'),
      mkCoverage('thinkingTokens', 'thoughtsTokenCount', rawCoverage.thinkingTokens, 'exact'),
      mkCoverage('ttftSec', 'firstTokenLatencyMs', rawCoverage.ttftSec, 'exact'),
      {
        key: 'contextStructure',
        fieldName: 'contextCategoryMap',
        coveredCount: contextStructure.source === 'host_db' ? 1 : (contextStructure.source === 'local_estimate' ? 1 : 0),
        totalCount: 1,
        coveragePct: contextStructure.source === 'host_db' ? 100 : (contextStructure.source === 'local_estimate' ? 100 : 0),
        precision: contextStructure.source === 'host_db' ? 'exact' : (contextStructure.source === 'local_estimate' ? 'estimated' : 'missing')
      }
    ];

    const rawTurns = Array.isArray(tl?.turns) ? tl.turns : [];
    const prompts = [];
    for (let ti = 0; ti < rawTurns.length; ti++) {
      const tr = rawTurns[ti];
      const turnIdx = Number.isInteger(tr?.turnIndex) ? tr.turnIndex : (ti + 1);
      const range = turnToReqRange.get(turnIdx);
      const preview = String(tr?.userSummary || tr?.preview || '').trim();
      if (!preview && !range) continue;
      prompts.push({
        id: `P${turnIdx}`,
        turnIndex: turnIdx,
        reqStart: range ? range.min : null,
        reqEnd: range ? range.max : null,
        firstStep: range ? range.firstStep : (Number.isInteger(tr?.stepIndex) ? tr.stepIndex : null),
        title: preview || `#${turnIdx}`,
        freshTokens: range ? range.freshSum : Math.max(0, Number(tr?.inputTokens || 0))
      });
    }
    prompts.reverse();

    const agentNames = Array.from(new Set(['main', ...asc.map((r) => r.agentName)]));
    const subagentsFromTl = Array.isArray(tl?.agentFleetSummary?.subagents) ? tl.agentFleetSummary.subagents : [];
    const hasSubagentActivity = agentNames.some((nm) => nm !== 'main') || subagentsFromTl.length > 0;
    const agents = agentNames.map((nm) => {
      const subReqs = asc.filter((r) => r.agentName === nm);
      let aIn = 0;
      let aCw = 0;
      let aCa = 0;
      let aOut = 0;
      let aCost = 0;
      let aPriced = 0;
      let aDur = 0;
      for (const r of subReqs) {
        const dec = decomposeRequestInputTokens(r);
        aIn += dec.pureFresh;
        aCw += dec.cacheWrite;
        aCa += dec.cacheRead;
        aOut += dec.output;
        if (r.isPriced && Number.isFinite(r.costUSD)) { aCost += r.costUSD; aPriced++; }
        aDur += r.totalDurationSec;
      }
      const aTot = aIn + aCw + aCa + aOut;
      const aInDenom = aIn + aCw + aCa;
      return {
        name: nm,
        isMain: nm === 'main',
        reqCount: subReqs.length,
        freshInputTokens: aIn,
        cacheWriteTokens: aCw,
        cacheReadTokens: aCa,
        outputTokens: aOut,
        totalTokens: aTot,
        cacheHitPct: aInDenom > 0 ? Number(((aCa / aInDenom) * 100).toFixed(1)) : null,
        durationSec: Number(aDur.toFixed(2)),
        costUSD: aPriced > 0 ? Number(aCost.toFixed(6)) : null,
        modelShort: subReqs.at(-1)?.modelShort || '—',
        status: subReqs.some((r) => r.isStreaming) ? 'running' : 'idle'
      };
    });

    // 仅当会话存在真实任务清单时才构建 taskProgress，否则保持 null
    const rawTasks = Array.isArray(input.taskList) && input.taskList.length
      ? input.taskList
      : (Array.isArray(tl?.taskList) && tl.taskList.length
        ? tl.taskList
        : (Array.isArray(tl?.agentFleetSummary?.delegatedTasks) && tl.agentFleetSummary.delegatedTasks.length
          ? tl.agentFleetSummary.delegatedTasks
          : []));
    let taskProgress = null;
    if (rawTasks.length > 0) {
      let done = 0;
      let currentLabel = '';
      const items = rawTasks.map((tk) => {
        const st = String(tk?.status || '').toLowerCase();
        const isDone = st === 'completed' || st === 'done' || st === 'shipped';
        const isCur = st === 'in_progress' || st === 'running';
        if (isDone) done++;
        if (isCur && !currentLabel) currentLabel = String(tk?.title || tk?.summary || '').trim();
        return {
          title: String(tk?.title || tk?.summary || '').trim(),
          status: isDone ? 'completed' : (isCur ? 'in_progress' : 'todo')
        };
      });
      taskProgress = { done, total: items.length, currentLabel, items };
    }

    const attachments = Array.isArray(tl?.attachmentsDetail)
      ? tl.attachmentsDetail
      : (Array.isArray(scan?.session?.attachments) ? scan.session.attachments : []);
    const unreadableAttachments = attachments.filter((a) => a && (a.status === 'unreadable' || a.status === 'unknown' || a.error)).length;

    const idleSec = lastActivityMs > 0
      ? (isLiveStreaming || runningCount > 0 ? 0 : Math.max(0, Math.floor((nowMs - lastActivityMs) / 1000)))
      : null;

    const contextUsedSource = (dbCtx?.usedTokens != null || latest?.actual != null || requests[0]?.contextTokens != null)
      ? 'reported'
      : (latestCtxUsed > 0 ? 'estimated' : 'unknown');
    const ledger = {
      nowMs,
      firstActivityMs,
      lastActivityMs,
      timelineAnchorMs,
      isTimelineLiveAnchored,
      sessionSpanSec,
      route: String(input.route || tl?.cascadeId || '').trim(),
      sessionTitle: String(input.sessionTitle || tl?.sessionTitle || scan?.session?.title || '').trim(),
      requests,
      asc,
      steps,
      commands,
      files,
      events,
      prompts,
      agents,
      hasSubagentActivity,
      contextUsed: latestCtxUsed,
      contextLimit,
      contextUsedSource,
      compactThreshold: Math.round(contextLimit * 0.97),
      contextStructure,
      readSearchLogs,
      programStats,
      flowSamples,
      fieldCoverage,
      taskProgress,
      attachments,
      unreadableAttachments,
      timingSummary,
      toolExecEstimated,
      isLiveStreaming,
      idleSec,
      runningCount,
      cacheRewriteAlert: computeMidSessionCacheRewriteAlert({ asc, contextUsed: latestCtxUsed })
    };
    ledger.totals = computeFullSessionScopedStats(ledger, null, null);
    return ledger;
  }

  /**
   * V21-P1-1: 周限额线性配速比与提前耗尽预测 (Burn-Rate Pacing Forecast)
   */
  function computeWeeklyQuotaPacing(opts = {}) {
    const parseFiniteNum = (v) => {
      if (v === null || v === undefined || typeof v === 'boolean') return null;
      if (typeof v === 'string' && !v.trim()) return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const parseEpochMs = (v) => {
      if (v === null || v === undefined || typeof v === 'boolean') return null;
      if (typeof v === 'number') {
        if (!Number.isFinite(v) || v <= 0) return null;
        return v < 1e11 ? Math.round(v * 1000) : Math.round(v);
      }
      if (typeof v === 'string') {
        const s = v.trim();
        if (!s) return null;
        const num = Number(s);
        if (Number.isFinite(num) && num > 0) return num < 1e11 ? Math.round(num * 1000) : Math.round(num);
        const p = Date.parse(s);
        return Number.isFinite(p) && p > 0 ? p : null;
      }
      return null;
    };
    const remNum = parseFiniteNum(opts?.remainingPct);
    const resetNum = parseEpochMs(opts?.resetAtMs) ?? parseEpochMs(opts?.resetTimeIso ?? opts?.resetTime ?? opts?.reset_time);
    const nowNum = parseEpochMs(opts?.nowMs) ?? Date.now();
    const rawCycle = parseFiniteNum(opts?.cycleHours);
    const cycleHours = (rawCycle !== null && rawCycle > 0) ? rawCycle : 168;
    if (remNum === null || resetNum === null) {
      return { active: false, warnEarlyExhaust: false };
    }
    const remainingPct = Math.max(0, Math.min(100, remNum));
    const remHours = (resetNum - nowNum) / 3600000;
    const elapsedHours = cycleHours - remHours;
    const usedPct = 100 - remainingPct;
    if (
      !(remHours > 0 && remHours < cycleHours)
      || elapsedHours < 6
      || usedPct < 15
      || remainingPct <= 0
    ) {
      return { active: false, warnEarlyExhaust: false };
    }
    const idealUsedPct = (elapsedHours / cycleHours) * 100;
    if (!(idealUsedPct > 0)) {
      return { active: false, warnEarlyExhaust: false };
    }
    const paceMultiplier = Number((usedPct / idealUsedPct).toFixed(2));
    const burnPctPerHour = usedPct / elapsedHours;
    const hoursToExhaust = burnPctPerHour > 0 ? (remainingPct / burnPctPerHour) : Infinity;
    const shortfallHours = remHours - hoursToExhaust;
    const warnEarlyExhaust = Boolean(paceMultiplier >= 1.25 && shortfallHours >= 3);
    return {
      active: true,
      warnEarlyExhaust,
      paceMultiplier,
      paceLabel: paceMultiplier.toFixed(1),
      usedPct: Number(usedPct.toFixed(2)),
      idealUsedPct: Number(idealUsedPct.toFixed(2)),
      remHours: Number(remHours.toFixed(2)),
      elapsedHours: Number(elapsedHours.toFixed(2)),
      burnPctPerHour: Number(burnPctPerHour.toFixed(4)),
      hoursToExhaust: Number(hoursToExhaust.toFixed(2)),
      shortfallHours: Number(Math.max(0, shortfallHours).toFixed(2)),
      shortfallHoursRounded: shortfallHours > 0 ? Math.max(1, Math.round(shortfallHours)) : 0
    };
  }

  /**
   * V21-P1-1: Prompt Cache 5m 保温余量计算与三档冷热状态判定
   */
  function computePromptCacheWarmth(opts = {}) {
    const parseFiniteNum = (v) => {
      if (v === null || v === undefined || typeof v === 'boolean') return null;
      if (typeof v === 'string' && !v.trim()) return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const parseEpochMs = (v) => {
      const n = parseFiniteNum(v);
      if (n === null || n <= 0) return null;
      return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
    };
    const isStreaming = Boolean(opts?.isStreaming);
    const contextTokens = parseFiniteNum(opts?.contextTokens) ?? 0;
    const rawRead = parseFiniteNum(opts?.cacheReadTokens) ?? 0;
    const rawWrite = parseFiniteNum(opts?.cacheWriteTokens) ?? 0;
    const cacheReadTokens = Math.max(0, rawRead);
    const cacheWriteTokens = Math.max(0, rawWrite);
    const lastCompletedAtMs = parseEpochMs(opts?.lastCompletedAtMs) ?? 0;
    const nowMs = parseEpochMs(opts?.nowMs) ?? Date.now();
    const rawTtl = parseFiniteNum(opts?.ttlMs);
    const ttlMs = (rawTtl !== null && rawTtl > 0) ? rawTtl : 300000;
    if (
      isStreaming
      || !(contextTokens >= 30000)
      || !((cacheReadTokens + cacheWriteTokens) > 0)
      || !(lastCompletedAtMs > 0)
    ) {
      return {
        active: false,
        state: 'inactive',
        remainingSec: 0,
        elapsedMs: 0,
        ttlMs,
        mmss: '0:00',
        warnRewarmPenalty: false,
        contextTokens: Number.isFinite(contextTokens) ? Math.round(contextTokens) : 0
      };
    }
    const elapsedMs = Math.max(0, nowMs - lastCompletedAtMs);
    const remainingSec = Math.max(0, Math.ceil((ttlMs - elapsedMs) / 1000));
    const state = remainingSec > 60
      ? 'warm'
      : (remainingSec > 0 ? 'expiring' : 'cold');
    const mins = Math.floor(remainingSec / 60);
    const secs = remainingSec % 60;
    return {
      active: true,
      state,
      remainingSec,
      elapsedMs,
      ttlMs,
      mmss: `${mins}:${String(secs).padStart(2, '0')}`,
      warnRewarmPenalty: state === 'cold' && contextTokens >= 60000,
      contextTokens: Math.round(contextTokens)
    };
  }

  const SESSION_HANDOFF_TEMPLATES = Object.freeze({
    'zh-CN': {
      header: '# 新会话交接摘要',
      session: '会话',
      untitled: '未命名会话',
      context: '上下文水位',
      progress: '{turns} 轮 / {reqs} 次请求',
      goalSection: '## 最近目标',
      filesSection: '## 核心读写文件',
      tasksSection: '## 任务进度与下一步待办',
      donePrefix: '已完成 ({n})',
      inProgressTag: '进行中',
      pendingTag: '待办',
      moreSuffix: '+{n} 项',
      errorSection: '## 最近未解报错',
      footer: '请基于以上交接现场直接推进下一步待办，无需重复已完成工作.'
    },
    'zh-TW': {
      header: '# 新工作階段交接摘要',
      session: '工作階段',
      untitled: '未命名工作階段',
      context: '上下文水位',
      progress: '{turns} 輪 / {reqs} 次請求',
      goalSection: '## 最近目標',
      filesSection: '## 核心讀寫檔案',
      tasksSection: '## 任務進度與下一步待辦',
      donePrefix: '已完成 ({n})',
      inProgressTag: '進行中',
      pendingTag: '待辦',
      moreSuffix: '+{n} 項',
      errorSection: '## 最近未解報錯',
      footer: '請基於以上交接現場直接推進下一步待辦，無需重複已完成工作.'
    },
    en: {
      header: '# Session Handoff Brief',
      session: 'Session',
      untitled: 'Untitled Session',
      context: 'Context',
      progress: '{turns} turns / {reqs} requests',
      goalSection: '## Latest Goal',
      filesSection: '## Top Active Files',
      tasksSection: '## Task Checklist & Next Steps',
      donePrefix: 'Completed ({n})',
      inProgressTag: 'IN PROGRESS',
      pendingTag: 'NEXT',
      moreSuffix: '+{n} more',
      errorSection: '## Latest Unresolved Error',
      footer: 'Continue directly with the pending tasks from this handoff state without repeating completed work.'
    },
    ja: {
      header: '# 新規セッション引き継ぎ要約',
      session: 'セッション',
      untitled: '無題のセッション',
      context: 'コンテキスト使用量',
      progress: '{turns} ターン / {reqs} リクエスト',
      goalSection: '## 直近の目標',
      filesSection: '## 主要アクティブファイル',
      tasksSection: '## タスク進捗と次のステップ',
      donePrefix: '完了 ({n})',
      inProgressTag: '進行中',
      pendingTag: '未着手',
      moreSuffix: '他 +{n} 件',
      errorSection: '## 直近の未解決エラー',
      footer: '完了済み作業は繰り返さず、上記の引き継ぎ状態から次の未完了タスクを直接進めてください。'
    },
    ko: {
      header: '# 새 세션 인계 요약',
      session: '세션',
      untitled: '제목 없는 세션',
      context: '컨텍스트 수위',
      progress: '{turns}턴 / {reqs}회 요청',
      goalSection: '## 최근 목표',
      filesSection: '## 핵심 활성 파일',
      tasksSection: '## 작업 현황 및 다음 할 일',
      donePrefix: '완료 ({n})',
      inProgressTag: '진행 중',
      pendingTag: '대기',
      moreSuffix: '+{n}개 더',
      errorSection: '## 최근 미해결 오류',
      footer: '완료된 작업을 반복하지 말고 위 인계 상태를 바탕으로 다음 할 일을 바로 진행해 주세요.'
    },
    es: {
      header: '# Resumen de traspaso de sesión',
      session: 'Sesión',
      untitled: 'Sesión sin título',
      context: 'Contexto',
      progress: '{turns} turnos / {reqs} solicitudes',
      goalSection: '## Último objetivo',
      filesSection: '## Archivos clave activos',
      tasksSection: '## Lista de tareas y siguientes pasos',
      donePrefix: 'Completadas ({n})',
      inProgressTag: 'EN CURSO',
      pendingTag: 'SIGUIENTE',
      moreSuffix: '+{n} más',
      errorSection: '## Último error sin resolver',
      footer: 'Continúa directamente con las tareas pendientes desde este estado sin repetir el trabajo completado.'
    },
    fr: {
      header: '# Synthèse de passation de session',
      session: 'Session',
      untitled: 'Session sans titre',
      context: 'Contexte',
      progress: '{turns} tours / {reqs} requêtes',
      goalSection: '## Dernier objectif',
      filesSection: '## Fichiers clés actifs',
      tasksSection: '## Tâches et prochaines étapes',
      donePrefix: 'Terminées ({n})',
      inProgressTag: 'EN COURS',
      pendingTag: 'À SUIVRE',
      moreSuffix: '+{n} de plus',
      errorSection: '## Dernière erreur non résolue',
      footer: 'Poursuivez directement les tâches restantes à partir de cet état sans répéter le travail terminé.'
    },
    de: {
      header: '# Sitzungs-Übergabezusammenfassung',
      session: 'Sitzung',
      untitled: 'Unbenannte Sitzung',
      context: 'Kontext',
      progress: '{turns} Runden / {reqs} Anfragen',
      goalSection: '## Letztes Ziel',
      filesSection: '## Wichtigste aktive Dateien',
      tasksSection: '## Aufgabenstatus & nächste Schritte',
      donePrefix: 'Erledigt ({n})',
      inProgressTag: 'IN ARBEIT',
      pendingTag: 'OFFEN',
      moreSuffix: '+{n} weitere',
      errorSection: '## Letzter ungelöster Fehler',
      footer: 'Fahren Sie direkt mit den offenen Aufgaben auf Basis dieser Übergabe fort, ohne erledigte Arbeit zu wiederholen.'
    },
    'pt-BR': {
      header: '# Resumo de transferência de sessão',
      session: 'Sessão',
      untitled: 'Sessão sem título',
      context: 'Contexto',
      progress: '{turns} turnos / {reqs} requisições',
      goalSection: '## Último objetivo',
      filesSection: '## Principais arquivos ativos',
      tasksSection: '## Tarefas e próximos passos',
      donePrefix: 'Concluídas ({n})',
      inProgressTag: 'EM ANDAMENTO',
      pendingTag: 'PRÓXIMO',
      moreSuffix: '+{n} mais',
      errorSection: '## Último erro não resolvido',
      footer: 'Continue diretamente com as tarefas pendentes a partir deste estado sem repetir o trabalho concluído.'
    },
    it: {
      header: '# Riepilogo passaggio di sessione',
      session: 'Sessione',
      untitled: 'Sessione senza titolo',
      context: 'Contesto',
      progress: '{turns} turni / {reqs} richieste',
      goalSection: '## Ultimo obiettivo',
      filesSection: '## File principali attivi',
      tasksSection: '## Stato attività e prossimi passi',
      donePrefix: 'Completate ({n})',
      inProgressTag: 'IN CORSO',
      pendingTag: 'PROSSIMO',
      moreSuffix: '+{n} altri',
      errorSection: '## Ultimo errore irrisolto',
      footer: 'Prosegui direttamente con le attività in sospeso da questo stato senza ripetere il lavoro completato.'
    },
    ru: {
      header: '# Сводка передачи сессии',
      session: 'Сессия',
      untitled: 'Сессия без названия',
      context: 'Контекст',
      progress: '{turns} ходов / {reqs} запросов',
      goalSection: '## Последняя цель',
      filesSection: '## Ключевые файлы',
      tasksSection: '## Задачи и следующие шаги',
      donePrefix: 'Выполнено ({n})',
      inProgressTag: 'В РАБОТЕ',
      pendingTag: 'ДАЛЕЕ',
      moreSuffix: 'ещё +{n}',
      errorSection: '## Последняя нерешённая ошибка',
      footer: 'Продолжайте выполнение оставшихся задач с этого состояния без повторения завершённой работы.'
    },
    uk: {
      header: '# Зведення передачі сесії',
      session: 'Сесія',
      untitled: 'Сесія без назви',
      context: 'Контекст',
      progress: '{turns} кроків / {reqs} запитів',
      goalSection: '## Остання ціль',
      filesSection: '## Ключові файли',
      tasksSection: '## Завдання та наступні кроки',
      donePrefix: 'Виконано ({n})',
      inProgressTag: 'У РОБОТІ',
      pendingTag: 'ДАЛІ',
      moreSuffix: 'ще +{n}',
      errorSection: '## Остання невирішена помилка',
      footer: 'Продовжуйте виконання наступних завдань із цього стану без повторення вже виконаної роботи.'
    },
    ar: {
      header: '# ملخص تسليم الجلسة الجديدة',
      session: 'الجلسة',
      untitled: 'جلسة بدون عنوان',
      context: 'السياق',
      progress: '{turns} جولات / {reqs} طلبات',
      goalSection: '## الهدف الأخير',
      filesSection: '## الملفات النشطة الرئيسية',
      tasksSection: '## قائمة المهام والخطوات التالية',
      donePrefix: 'مكتمل ({n})',
      inProgressTag: 'قيد التنفيذ',
      pendingTag: 'التالي',
      moreSuffix: '+{n} أخرى',
      errorSection: '## آخر خطأ غير محلول',
      footer: 'تابع مباشرة تنفيذ المهام المتبقية بناءً على حالة التسليم هذه دون تكرار العمل المكتمل.'
    },
    hi: {
      header: '# नया सत्र हैंडऑफ़ सारांश',
      session: 'सत्र',
      untitled: 'शीर्षकहीन सत्र',
      context: 'संदर्भ उपयोग',
      progress: '{turns} टर्न / {reqs} अनुरोध',
      goalSection: '## नवीनतम लक्ष्य',
      filesSection: '## प्रमुख सक्रिय फ़ाइलें',
      tasksSection: '## कार्य सूची और अगले कदम',
      donePrefix: 'पूर्ण ({n})',
      inProgressTag: 'प्रगति पर',
      pendingTag: 'अगला',
      moreSuffix: '+{n} और',
      errorSection: '## नवीनतम अनसुलझी त्रुटि',
      footer: 'पूर्ण किए गए कार्य को दोहराए बिना इस हैंडऑफ़ स्थिति से सीधे शेष कार्यों को आगे बढ़ाएं।'
    },
    id: {
      header: '# Ringkasan Serah Terima Sesi',
      session: 'Sesi',
      untitled: 'Sesi Tanpa Judul',
      context: 'Konteks',
      progress: '{turns} giliran / {reqs} permintaan',
      goalSection: '## Tujuan Terakhir',
      filesSection: '## File Aktif Utama',
      tasksSection: '## Daftar Tugas & Langkah Berikutnya',
      donePrefix: 'Selesai ({n})',
      inProgressTag: 'BERJALAN',
      pendingTag: 'BERIKUTNYA',
      moreSuffix: '+{n} lainnya',
      errorSection: '## Error Belum Terselesaikan Terakhir',
      footer: 'Lanjutkan langsung tugas berikutnya dari status serah terima ini tanpa mengulangi pekerjaan yang selesai.'
    },
    vi: {
      header: '# Tóm tắt bàn giao phiên mới',
      session: 'Phiên',
      untitled: 'Phiên chưa đặt tên',
      context: 'Ngữ cảnh',
      progress: '{turns} lượt / {reqs} yêu cầu',
      goalSection: '## Mục tiêu gần nhất',
      filesSection: '## Tệp hoạt động chính',
      tasksSection: '## Danh sách tác vụ & bước tiếp theo',
      donePrefix: 'Đã xong ({n})',
      inProgressTag: 'ĐANG LÀM',
      pendingTag: 'TIẾP THEO',
      moreSuffix: '+{n} mục nữa',
      errorSection: '## Lỗi chưa xử lý gần nhất',
      footer: 'Tiếp tục trực tiếp các công việc còn lại từ trạng thái bàn giao này mà không lặp lại phần đã hoàn tất.'
    },
    th: {
      header: '# สรุปการส่งต่อเซสชันใหม่',
      session: 'เซสชัน',
      untitled: 'เซสชันไม่มีชื่อ',
      context: 'บริบท',
      progress: '{turns} รอบ / {reqs} คำขอ',
      goalSection: '## เป้าหมายล่าสุด',
      filesSection: '## ไฟล์หลักที่ใช้งาน',
      tasksSection: '## รายการงานและขั้นตอนถัดไป',
      donePrefix: 'เสร็จแล้ว ({n})',
      inProgressTag: 'กำลังทำ',
      pendingTag: 'ถัดไป',
      moreSuffix: 'อีก +{n}',
      errorSection: '## ข้อผิดพลาดล่าสุดที่ยังไม่แก้ไข',
      footer: 'ดำเนินการงานที่ค้างอยู่ต่อจากสถานะส่งต่อนี้ได้ทันทีโดยไม่ต้องทำซ้ำงานที่เสร็จแล้ว'
    },
    tr: {
      header: '# Yeni Oturum Devir Özeti',
      session: 'Oturum',
      untitled: 'Başlıksız Oturum',
      context: 'Bağlam',
      progress: '{turns} tur / {reqs} istek',
      goalSection: '## Son Hedef',
      filesSection: '## Öne Çıkan Aktif Dosyalar',
      tasksSection: '## Görev Listesi ve Sonraki Adımlar',
      donePrefix: 'Tamamlanan ({n})',
      inProgressTag: 'DEVAM EDİYOR',
      pendingTag: 'SIRADAKİ',
      moreSuffix: '+{n} daha',
      errorSection: '## Son Çözülmemiş Hata',
      footer: 'Tamamlanan işleri tekrarlamadan bu devir durumundan doğrudan kalan görevlerle devam edin.'
    },
    nl: {
      header: '# Sessie-overdrachtssamenvatting',
      session: 'Sessie',
      untitled: 'Naamloze sessie',
      context: 'Context',
      progress: '{turns} beurten / {reqs} verzoeken',
      goalSection: '## Laatste doel',
      filesSection: '## Belangrijkste actieve bestanden',
      tasksSection: '## Takenlijst & volgende stappen',
      donePrefix: 'Voltooid ({n})',
      inProgressTag: 'BEZIG',
      pendingTag: 'VOLGENDE',
      moreSuffix: '+{n} meer',
      errorSection: '## Laatste onopgeloste fout',
      footer: 'Ga direct verder met de openstaande taken vanuit deze overdracht zonder afgerond werk te herhalen.'
    },
    pl: {
      header: '# Podsumowanie przekazania sesji',
      session: 'Sesja',
      untitled: 'Sesja bez tytułu',
      context: 'Kontekst',
      progress: '{turns} tur / {reqs} żądań',
      goalSection: '## Ostatni cel',
      filesSection: '## Kluczowe aktywne pliki',
      tasksSection: '## Lista zadań i kolejne kroki',
      donePrefix: 'Ukończone ({n})',
      inProgressTag: 'W TOKU',
      pendingTag: 'NASTĘPNE',
      moreSuffix: '+{n} więcej',
      errorSection: '## Ostatni nierozwiązany błąd',
      footer: 'Kontynuuj bezpośrednio pozostałe zadania na podstawie tego stanu bez powtarzania ukończonej pracy.'
    },
    'nb-NO': {
      header: '# Overleveringsnotat for ny økt',
      session: 'Økt',
      untitled: 'Økt uten tittel',
      context: 'Kontekst',
      progress: '{turns} runder / {reqs} forespørsler',
      goalSection: '## Siste mål',
      filesSection: '## Viktigste aktive filer',
      tasksSection: '## Oppgaveliste og neste steg',
      donePrefix: 'Fullført ({n})',
      inProgressTag: 'PÅGÅR',
      pendingTag: 'NESTE',
      moreSuffix: '+{n} til',
      errorSection: '## Siste uløste feil',
      footer: 'Fortsett direkte med gjenstående oppgaver basert på denne overleveringen uten å gjenta fullført arbeid.'
    }
  });

  function normalizeHandoffLanguage(rawLang) {
    const raw = String(rawLang || '').trim();
    if (!raw) return 'zh-CN';
    if (SESSION_HANDOFF_TEMPLATES[raw]) return raw;
    const low = raw.toLowerCase().replace(/_/g, '-');
    if (low === 'nb' || low === 'no' || low.startsWith('nb-') || low.startsWith('no-')) return 'nb-NO';
    if (low === 'zh-tw' || low === 'zh-hk' || low === 'zh-mo' || low.includes('hant')) return 'zh-TW';
    if (low === 'zh' || low.startsWith('zh-')) return 'zh-CN';
    if (low === 'pt' || low.startsWith('pt-')) return 'pt-BR';
    const base = low.split('-')[0];
    if (SESSION_HANDOFF_TEMPLATES[base]) return base;
    return 'en';
  }

  function sanitizeHandoffText(rawText, maxLen = 200) {
    if (rawText === null || rawText === undefined) return '';
    let s = String(rawText);
    const urMatch = s.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
    if (urMatch && urMatch[1]) {
      s = urMatch[1];
    }
    s = s
      .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, ' ')
      .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, ' ')
      .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, ' ')
      .replace(/\b(?:Bearer\s+)?(?:ya29\.[A-Za-z0-9._-]+|sk-[A-Za-z0-9._-]{16,}|ghp_[A-Za-z0-9]{20,}|1\/\/[A-Za-z0-9._-]{20,})\b/g, '[REDACTED]')
      .replace(/\s+/g, ' ')
      .trim();
    if (!s) return '';
    if (maxLen > 4 && s.length > maxLen) {
      return s.slice(0, maxLen - 3).trimEnd() + '...';
    }
    return s;
  }

  function formatHandoffFilePath(rawPath, maxLen = 72) {
    let p = String(rawPath || '').trim();
    if (!p) return '';
    p = p
      .replace(/^[A-Za-z]:[\\/]Users[\\/][^\\/]+[\\/]/i, '~/')
      .replace(/^\/Users\/[^/]+\//, '~/')
      .replace(/^\/home\/[^/]+\//, '~/')
      .replace(/\\/g, '/');
    if (p.length <= maxLen) return p;
    const parts = p.split('/').filter(Boolean);
    if (parts.length >= 3) {
      const tail = `.../${parts.slice(-3).join('/')}`;
      if (tail.length <= maxLen) return tail;
    }
    if (parts.length >= 2) {
      const tail2 = `.../${parts.slice(-2).join('/')}`;
      if (tail2.length <= maxLen) return tail2;
    }
    return '...' + p.slice(-(Math.max(12, maxLen - 3)));
  }

  function formatHandoffCompactTokens(val) {
    const n = Math.max(0, Math.round(Number(val) || 0));
    if (n >= 1000000) return `${(n / 1000000).toFixed(2).replace(/\.?0+$/, '')}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return String(n);
  }

  /**
   * V21-P1-2: 本地确定性组装「新会话交接词 (Session Handoff Prompt)」
   * 不发起任何模型请求，输入已构建的 FullSessionLedger，输出高信噪比 Markdown (<= 1,800 字符)。
   */
  function buildSessionHandoffPrompt(inputLedger, options = {}) {
    let ld = inputLedger && typeof inputLedger === 'object' ? inputLedger : {};
    if (
      !Array.isArray(ld.requests)
      && !Array.isArray(ld.files)
      && !Array.isArray(ld.fileActivities)
      && (Array.isArray(ld.calls) || (ld.timeline && typeof ld.timeline === 'object'))
    ) {
      try { ld = buildFullSessionLedger(ld); } catch { }
    }

    const lang = normalizeHandoffLanguage(options?.lang);
    const tpl = SESSION_HANDOFF_TEMPLATES[lang] || SESSION_HANDOFF_TEMPLATES.en;
    const rawMaxChars = Number(options?.maxChars);
    const maxChars = Number.isFinite(rawMaxChars) && rawMaxChars >= 160
      ? Math.min(1800, Math.floor(rawMaxChars))
      : 1800;

    const requests = Array.isArray(ld.requests) ? ld.requests : [];
    const prompts = Array.isArray(ld.prompts) ? ld.prompts : [];
    const rawFiles = Array.isArray(ld.files)
      ? ld.files
      : (Array.isArray(ld.fileActivities) ? ld.fileActivities : []);
    const commands = Array.isArray(ld.commands)
      ? ld.commands
      : (Array.isArray(ld.commandExecutions) ? ld.commandExecutions : []);

    // 1. 提取最近一轮用户目标摘要
    let latestGoalRaw = '';
    if (prompts.length > 0) {
      const sortedPrompts = [...prompts].sort((a, b) => (Number(b?.turnIndex) || 0) - (Number(a?.turnIndex) || 0));
      for (const p of sortedPrompts) {
        const cand = sanitizeHandoffText(p?.title || p?.userSummary || p?.preview || '', 400);
        if (cand && !/^#\d+$/.test(cand)) {
          latestGoalRaw = cand;
          break;
        }
      }
    }
    if (!latestGoalRaw && typeof ld.lastUserPrompt === 'string') {
      latestGoalRaw = sanitizeHandoffText(ld.lastUserPrompt, 400);
    }

    // 2. 会话标题与上下文水位
    const rawTitle = sanitizeHandoffText(ld.sessionTitle || ld.title || '', 84)
      || sanitizeHandoffText(latestGoalRaw, 64)
      || sanitizeHandoffText(ld.route || '', 64)
      || tpl.untitled;
    const ctxUsed = Math.max(0, Math.round(Number(ld.contextUsed ?? requests[0]?.contextTokens ?? 0) || 0));
    const ctxLimit = Math.max(0, Math.round(Number(ld.contextLimit ?? ld.contextBudget ?? 0) || 0));
    const ctxPct = ctxLimit > 0 ? `${((ctxUsed / ctxLimit) * 100).toFixed(1)}%` : null;
    const reqCount = requests.length || Math.max(0, Math.round(Number(ld.totals?.reqCount || 0)));
    let turnCount = prompts.length;
    if (!turnCount && requests.length > 0) {
      const turnSet = new Set();
      for (const r of requests) {
        if (Number.isInteger(r?.turnIndex) && r.turnIndex > 0) turnSet.add(r.turnIndex);
      }
      turnCount = turnSet.size || (reqCount > 0 ? 1 : 0);
    }
    const latestModel = sanitizeHandoffText(requests[0]?.modelShort || requests[0]?.model || '', 36);

    // 3. 核心读写文件按 writeCount * 3 + readCount 排序取 Top 8
    const normalizedFiles = [];
    const seenPaths = new Set();
    for (const f of rawFiles) {
      if (!f || typeof f !== 'object') continue;
      const rawPath = String(f.path || f.basename || '').trim();
      if (!rawPath) continue;
      const dedupeKey = rawPath.replace(/\\/g, '/').toLowerCase();
      if (seenPaths.has(dedupeKey)) continue;
      seenPaths.add(dedupeKey);
      const readCount = Math.max(0, Math.round(Number(f.readCount || 0)));
      const writeCount = Math.max(0, Math.round(Number(f.writeCount || 0)));
      const addedLines = Math.max(0, Math.round(Number(f.addedLines || 0)));
      const removedLines = Math.max(0, Math.round(Number(f.removedLines || 0)));
      const isModified = writeCount > 0 || f.primaryKind === 'write' || addedLines > 0 || removedLines > 0;
      const score = (writeCount * 3) + readCount + (isModified && writeCount === 0 ? 3 : 0);
      normalizedFiles.push({
        shortPath: formatHandoffFilePath(rawPath, 72),
        readCount,
        writeCount,
        addedLines,
        removedLines,
        isModified,
        score,
        lastStepIndex: Number.isInteger(f.lastStepIndex) ? f.lastStepIndex : -1
      });
    }
    normalizedFiles.sort((a, b) => (
      (b.score - a.score)
      || (b.writeCount - a.writeCount)
      || ((b.addedLines + b.removedLines) - (a.addedLines + a.removedLines))
      || (b.lastStepIndex - a.lastStepIndex)
      || a.shortPath.localeCompare(b.shortPath)
    ));

    // 4. 任务清单分类（已完成合并简列，in_progress 与 pending 单列为下一步待办）
    const rawTaskItems = Array.isArray(ld.taskProgress?.items) && ld.taskProgress.items.length
      ? ld.taskProgress.items
      : (Array.isArray(ld.taskList) ? ld.taskList : []);
    const doneTasks = [];
    const inProgressTasks = [];
    const pendingTasks = [];
    for (const tk of rawTaskItems) {
      if (!tk || typeof tk !== 'object') continue;
      const title = sanitizeHandoffText(tk.title || tk.summary || '', 96);
      if (!title) continue;
      const st = String(tk.status || '').toLowerCase();
      if (st === 'skipped') continue;
      if (st === 'completed' || st === 'done' || st === 'shipped') {
        doneTasks.push(title);
      } else if (st === 'in_progress' || st === 'running') {
        inProgressTasks.push(title);
      } else {
        pendingTasks.push(title);
      }
    }

    // 5. 最近一次失败/未解报错摘要
    let unresolvedCmd = null;
    if (commands.length > 0) {
      const orderedCmds = [...commands].sort((a, b) => (
        ((b?.stepIndex ?? -1) - (a?.stepIndex ?? -1))
        || ((Number(b?.timestampMs || b?.timestamp || 0)) - (Number(a?.timestampMs || a?.timestamp || 0)))
      ));
      const succeededLaterCmds = new Set();
      for (const c of orderedCmds) {
        const st = normalizeFullPanelCommandStatus(c);
        const cmdKey = String(c?.command || '').trim();
        if (!cmdKey) continue;
        if (st === 'completed') {
          succeededLaterCmds.add(cmdKey);
        } else if (st === 'failed' && !succeededLaterCmds.has(cmdKey)) {
          unresolvedCmd = c;
          break;
        }
      }
    }

    let unresolvedReq = null;
    if (requests.length > 0) {
      const orderedReqs = [...requests].sort((a, b) => (Number(b?.n) || 0) - (Number(a?.n) || 0));
      const agentSucceededLater = new Set();
      for (const r of orderedReqs) {
        const ag = `${r?.agentRole || 'main'}:${r?.agentName || 'main'}`;
        const failed = Boolean(r?.isFailed || String(r?.status || '').toLowerCase() === 'failed');
        if (!failed && String(r?.status || '').toLowerCase() === 'completed') {
          agentSucceededLater.add(ag);
        } else if (failed && !agentSucceededLater.has(ag)) {
          unresolvedReq = r;
          break;
        }
      }
    }

    const fmtVars = (template, vars) => String(template || '').replace(/\{(\w+)\}/g, (_, k) => (
      vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''
    ));

    const budgetTiers = [
      { fileCap: 8, goalCap: 220, cmdCap: 96, outCap: 130, inProgCap: 5, pendCap: 6, doneCap: 4, taskTitleCap: 84 },
      { fileCap: 6, goalCap: 150, cmdCap: 72, outCap: 84, inProgCap: 4, pendCap: 4, doneCap: 3, taskTitleCap: 64 },
      { fileCap: 4, goalCap: 100, cmdCap: 56, outCap: 56, inProgCap: 2, pendCap: 3, doneCap: 2, taskTitleCap: 48 },
      { fileCap: 2, goalCap: 72, cmdCap: 44, outCap: 0, inProgCap: 1, pendCap: 2, doneCap: 1, taskTitleCap: 36 }
    ];

    const assembleWithTier = (tier) => {
      const lines = [];
      lines.push(tpl.header);
      lines.push(`- ${tpl.session}: ${sanitizeHandoffText(rawTitle, 76)}`);
      const ctxPart = ctxLimit > 0
        ? `${formatHandoffCompactTokens(ctxUsed)} / ${formatHandoffCompactTokens(ctxLimit)} (${ctxPct})`
        : formatHandoffCompactTokens(ctxUsed);
      const progPart = fmtVars(tpl.progress, { turns: turnCount, reqs: reqCount });
      lines.push(`- ${tpl.context}: ${ctxPart} · ${progPart}${latestModel ? ` · ${latestModel}` : ''}`);

      if (latestGoalRaw && tier.goalCap > 0) {
        lines.push('');
        lines.push(tpl.goalSection);
        lines.push(`- ${sanitizeHandoffText(latestGoalRaw, tier.goalCap)}`);
      }

      if (normalizedFiles.length > 0 && tier.fileCap > 0) {
        lines.push('');
        lines.push(tpl.filesSection);
        const topFiles = normalizedFiles.slice(0, tier.fileCap);
        for (const f of topFiles) {
          const statusLabel = f.isModified
            ? `modified (+${f.addedLines}/-${f.removedLines})`
            : 'read-only';
          lines.push(`- \`${f.shortPath}\` — ${statusLabel}`);
        }
      }

      if (doneTasks.length > 0 || inProgressTasks.length > 0 || pendingTasks.length > 0) {
        lines.push('');
        lines.push(tpl.tasksSection);
        if (doneTasks.length > 0 && tier.doneCap > 0) {
          const shownDone = doneTasks.slice(0, tier.doneCap).map((s) => sanitizeHandoffText(s, 36));
          const extraDone = doneTasks.length - shownDone.length;
          const doneTail = extraDone > 0 ? ` (${fmtVars(tpl.moreSuffix, { n: extraDone })})` : '';
          lines.push(`- [x] ${fmtVars(tpl.donePrefix, { n: doneTasks.length })}: ${shownDone.join(' · ')}${doneTail}`);
        }
        const shownInProg = inProgressTasks.slice(0, tier.inProgCap);
        for (const tTitle of shownInProg) {
          lines.push(`- [>] [${tpl.inProgressTag}] ${sanitizeHandoffText(tTitle, tier.taskTitleCap)}`);
        }
        const extraInProg = inProgressTasks.length - shownInProg.length;
        if (extraInProg > 0) {
          lines.push(`- [>] ... (${fmtVars(tpl.moreSuffix, { n: extraInProg })})`);
        }
        const shownPend = pendingTasks.slice(0, tier.pendCap);
        for (const tTitle of shownPend) {
          lines.push(`- [ ] [${tpl.pendingTag}] ${sanitizeHandoffText(tTitle, tier.taskTitleCap)}`);
        }
        const extraPend = pendingTasks.length - shownPend.length;
        if (extraPend > 0) {
          lines.push(`- [ ] ... (${fmtVars(tpl.moreSuffix, { n: extraPend })})`);
        }
      }

      if (unresolvedCmd || unresolvedReq) {
        lines.push('');
        lines.push(tpl.errorSection);
        if (unresolvedCmd) {
          const cmdStr = sanitizeHandoffText(unresolvedCmd.command || unresolvedCmd.program || 'cmd', tier.cmdCap).replace(/`/g, "'");
          const codeLabel = (unresolvedCmd.exitCode !== null && unresolvedCmd.exitCode !== undefined)
            ? `exit ${unresolvedCmd.exitCode}`
            : 'failed';
          const outPrev = tier.outCap > 0
            ? sanitizeHandoffText(unresolvedCmd.outputPreview || unresolvedCmd.error || '', tier.outCap)
            : '';
          lines.push(`- cmd (${codeLabel}): \`${cmdStr}\`${outPrev ? ` — ${outPrev}` : ''}`);
        }
        if (unresolvedReq) {
          const rModel = sanitizeHandoffText(unresolvedReq.modelShort || unresolvedReq.model || 'model', 32);
          const rErr = sanitizeHandoffText(unresolvedReq.error || unresolvedReq.errorMessage || 'request failed', 90);
          lines.push(`- req #${unresolvedReq.n || '?'} (${rModel}): ${rErr}`);
        }
      }

      lines.push('');
      lines.push(tpl.footer);
      return lines.join('\n');
    };

    let assembled = '';
    for (const tier of budgetTiers) {
      assembled = assembleWithTier(tier);
      if (assembled.length <= maxChars) return assembled;
    }
    if (assembled.length > maxChars) {
      return assembled.slice(0, Math.max(0, maxChars - 4)).trimEnd() + '\n...';
    }
    return assembled;
  }

  const api = {
    FULL_PANEL_CARD_IDS,
    computeWeeklyQuotaPacing,
    computePromptCacheWarmth,
    buildSessionHandoffPrompt,
    computeMidSessionCacheRewriteAlert,
    computeHarnessBallastRatio,
    FULL_PANEL_CONTEXT_CATEGORIES,
    normalizeFullPanelCommandStatus,
    normalizeFullPanelEventType,
    computeCommandProgramStats,
    buildFullSessionLedger,
    computeFullSessionScopedStats,
    detectRequestBillingSource,
    ledgerBillingSource,
    QUOTA_AUTOSTART_POOLS,
    QUOTA_AUTOSTART_TAG,
    QUOTA_AUTOSTART_TITLE,
    isQuotaAutoStartProbeConversation,
    isQuotaAutoStartProbeCall,
    isQuotaAutoStartTrusted, isQuotaAutoStartWindowUnstarted, isQuotaAutoStartWindowActive,
    selectQuotaAutoStartWindow, isQuotaAutoStartDisplayTarget,
    summarizeQuotaAutoStartStatus,
    MIN_SETTLED_STREAM_SEC,
    MAX_REASONABLE_TPS,
    SPEED_ANOMALY_HOVER_HINT,
    getSpeedAnomalyHoverHint,
    computeUnifiedDisplaySpeed,
    getSpeedAnomalyLogs,
    resetSpeedAnomalyLogsForTest,
    VALID_AUTO_QUOTA_INTERVAL_MINUTES,
    DEFAULT_AUTO_QUOTA_ENABLED,
    DEFAULT_AUTO_QUOTA_INTERVAL_MIN,
    MIN_AUTO_QUOTA_BG_INTERVAL_MIN,
    DEFAULT_PER_TURN_QUOTA_STATS_ENABLED,
    DEFAULT_DIRECT_BACKUP_QUOTA_QUERY_ENABLED,
    PER_TURN_QUOTA_MIN_INTERVAL_MS,
    PER_TURN_BASELINE_MAX_AGE_MS,
    PER_TURN_AUTO_QUOTA_SOURCES,
    CACHE_ONLY_AUTO_QUOTA_SOURCES,
    normalizeAutoQuotaSettings,
    resolveAutoQuotaMinIntervalMs,
    isPerTurnAutoQuotaSource,
    isCacheOnlyAutoQuotaSource,
    createAutoQuotaGate,
    formatQuotaDataAgeText,
    formatQuotaWindowDisplayTag,
    resolveRequestTableSpeed,
    compareRequestRowsByE2eSpeed,
    resolveSessionSpeedByMode,
    reconcileCompactionTerminalState,
    compactionReleasePercent,
    summarizeSessionCompactions,
    resolveTurnFooterModelAttribution,
    alignTurnFootersWithTurns,
    summarizeCliReportedUsage,
    buildUsageOverviewReconciliation,
    extractOrchestratorTelemetry,
    summarize,
    classifyRequestError,
    resolveModelQuota,
    getModelPoolKey,
    getSharedQuotaGroupKey,
    normalizeModelLookupName,
    parseQuotaFraction,
    formatQuotaPercentText,
    formatQuotaResetMeta,
    classifyModelQuotaAvailability,
    isDecorativeBadgeTagTitle,
    normalizeDecorativeBadgeTagTitle,
    selectPrimaryQuotaBucket,
    resolveQuotaWindowBucketPair,
    buildModelQuotaSnapshot,
    sanitizeClientModelSorts,
    isOrchestratorConfig,
    buildGroupedModelMenu,
    resolveTargetModelAndEffort,
    matchHostMenuOptionText,
    splitModelDisplayAndEffort,
    resolvePlaceholderModelInfo,
    formatApproxTokensShort,
    inferQuotaWindowDurationMs,
    QUOTA_PACE_TIERS,
    evaluateQuotaPace,
    QUOTA_CAL_TTL_MS,
    computeBucketTokenEstimate,
    applyQuotaTokenEstimates,
    estimateQuotaCapacityFromLedgerSamples,
    formatResetTimeZh,
    measure,
    add,
    empty,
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
    parseDurationSec,
    parseTimestampMs,
    mergeTimeIntervals,
    formatCompactDurationSec,
    summarizeTurnTiming,
    calculateCacheHitStats,
    summarizeCacheHitRecords,
    GEMINI_PRICING_TABLE,
    setDynamicPricingCatalog,
    setCustomPricingCatalog,
    getDynamicPricingCatalog,
    parseModelsDevPricingCatalog,
    parseLiteLlmPricingCatalog,
    mergePricingCatalogs,
    getEffectivePricingRules,

    SUBSCRIPTION_ACQUISITION_PRESETS,
    SUBSCRIPTION_TIER_SPECS,
    SUBSCRIPTION_TIER_REGION_PRICES,
    SUBSCRIPTION_REGIONS_PRESET,
    classifyEnterpriseOrTeamPlan,
    normalizeEnterprisePool,
    normalizeEnterpriseQuotaSnapshot,
    resolvePlanSpecKey,
    getPlanTierSpec,
    getRegionPlanReferencePrice,
    findRegionPreset,
    convertToCNY,
    convertCurrency,
    CURRENCY_SYMBOLS,
    normalizeModelId,
    resolveStableModelId,
    resolveRequestedModelDisplay,
    UNATTRIBUTED_MODEL_KEY,
    RAW_MODEL_BUCKET_PREFIX,
    extractRawUnknownModelId,
    lookupModelDisplayLabel,
    resolveModelUsageBucket,
    getModelChartColor,
    summarizeModelUsageWindow,
    normalizeCallInputCacheTokens,
    computeMainTrackFill,
    computeCacheStructure,
    computeCacheReadStats,
    summarizeCacheReadStats,
    summarizeDailyMapCacheStats,
    computeCacheHitSummary,
    normalizeSessionCallRecord,
    sanitizeTurnPreviewText,
    groupSessionCallsByTurns,
    buildContextTrendSeries,
    evaluateSessionRuntimeStatus,
    computeContextSegments,
    ELV91_SCORE_RULE_VERSION,
    formatHumanDuration,
    classifyStreamSpeedTier,
    classifyTtftTier,
    classifyDurationTier,
    classifyEfficiencyGrade,
    computeStreamStability,
    calculateExperienceScore,
    evaluateGenerationExperience,
    EFFORT_WHITELIST,
    MENU_EFFORT_ORDER,
    sortEffortsCanonical,
    formatEffortLabel,
    detectModelVendor,
    groupModelProduct,
    formatTokensK,
    isValidSpeedSample,
    resolveRequestRowSpeed,
    summarizeSessionSpeed,
    normalizeSpeedDisplayMode,
    resolveSpeedDisplayMetrics,
    pickCallDisplayTps,
    computeMedian,
    summarizeSpeedByModel,
    parseSpeedDateRange,
    MAX_SPEED_SAMPLES_PER_MODEL,
    calculateRequestApiCost,
    summarizeSessionRequestCosts,
    summarizeSessionHybridCost,
    summarizeApiCost,
    summarizeSessionApiValue,
    calculateReferenceModelCost,
    resolveEffectivePlanStatus,
    parseUserPlanStatus,
    extractCallId,
    parseGeneratorCall,
    readFailureOutcome,
    extractModelString,
    formatLocalDateStr,
    normalizeTokenHistoryPayload,
    getLvlForRange,
    computeMixedScaleResponse,
    computePiecewiseAnchorScale,
    computeColorScaleResponse,
    resolveScaleEnvelope,
    mapBubbleDiameter,
    mapBarHeightPx,
    allocateStackedSegmentHeights,
    interpolateHslHex,
    interpolateScaleColorHsl,
    shouldShowYearlyPeakBadge,
    computeLogRulerPosition,
    computeCumulativeStripSummary,
    getDailyModelCost,
    calculateIntervalCost,
    calculateUnifiedIntervalCost,
    clearDailyCostCache,
    getDailyCostCacheSizeForTest,
    parseSemver,
    getNextReleaseVersion,
    compareVersions,
    filterReleases,
    findReleaseAsset,
    isValidExternalUrl,
    normalizeStrictVersion,
    computeStrictUpdateState
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.__AGContextMeterCore = api;
})(globalThis);
