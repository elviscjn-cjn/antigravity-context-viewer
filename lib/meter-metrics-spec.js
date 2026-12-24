'use strict';
/**
 * 全插件统一指标归一化与计算公式源 (lib/meter-metrics-spec.js)
 *
 * 设计目标：
 * 1. 前后端 / UMD 双端零依赖复用：自动挂载 globalThis.__AGMetricsSpec 并支持 Node module.exports.
 * 2. 彻底消除同屏指标口径打架：
 *    - 显式区分「本轮单次请求缓存命中率」与「当前会话累计加权缓存命中率」，提供统一双口径计算与文案格式化.
 *    - 统一上下文占用百分比精度：< 100% 且非整数时保留 1 位小数（如 13.6%），严禁一处 13.6% 一处四舍五入成 14%.
 *    - 配额快照回退防假「待同步」：仅在同一账号、未登出、有权限且存在未损坏有效快照时保活展示最近有效 5H/7D 百分比.
 * 3. 全函数严格遵守 0 除保护、非法值免疫（拒绝 ''/boolean/NaN/Infinity/负数）与缺值不伪造 0 原则.
 */
(function (rootFactory) {
  const api = rootFactory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.__AGMetricsSpec = api;
  }
})(function () {
  'use strict';

  const SPEC_VERSION = '1.0.0';

  const UNKNOWN_TEXT_BY_LANG = Object.freeze({
    'zh-CN': '未知',
    'zh-TW': '未知',
    en: 'Unknown'
  });

  const CACHE_COPY_BY_LANG = Object.freeze({
    'zh-CN': Object.freeze({
      turnLabel: '本轮缓存',
      sessionLabel: '累计缓存',
      turnTipTitle: '最近单轮请求缓存命中率',
      sessionTipTitle: '当前会话累计缓存命中率',
      formulaTurn: '单轮公式: cacheRead / (input + cacheWrite + cacheRead)',
      formulaSession: '累计公式: sum(cacheRead) / sum(input + cacheWrite + cacheRead)'
    }),
    'zh-TW': Object.freeze({
      turnLabel: '本輪快取',
      sessionLabel: '累計快取',
      turnTipTitle: '最近單輪請求快取命中率',
      sessionTipTitle: '目前工作階段累計快取命中率',
      formulaTurn: '單輪公式: cacheRead / (input + cacheWrite + cacheRead)',
      formulaSession: '累計公式: sum(cacheRead) / sum(input + cacheWrite + cacheRead)'
    }),
    en: Object.freeze({
      turnLabel: 'Turn cache',
      sessionLabel: 'Session cache',
      turnTipTitle: 'Latest turn prompt cache hit rate',
      sessionTipTitle: 'Session cumulative weighted cache hit rate',
      formulaTurn: 'Turn formula: cacheRead / (input + cacheWrite + cacheRead)',
      formulaSession: 'Session formula: sum(cacheRead) / sum(input + cacheWrite + cacheRead)'
    })
  });

  /**
   * 规范化语言标识至 zh-CN / zh-TW / en.
   */
  function normalizeLang(lang) {
    const raw = String(lang || 'zh-CN').trim().toLowerCase();
    if (raw === 'en' || raw.startsWith('en-')) return 'en';
    if (raw.includes('tw') || raw.includes('hk') || raw.includes('hant')) return 'zh-TW';
    return 'zh-CN';
  }

  /**
   * 严格解析非负有限数值，拒绝 null / undefined / '' / boolean / NaN / Infinity / 负数.
   */
  function toFiniteNonNeg(v) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  /**
   * 严格解析正数（> 0），用于分母、窗口上限与时长保护.
   */
  function toPositive(v) {
    const n = toFiniteNonNeg(v);
    return n !== null && n > 0 ? n : null;
  }

  /**
   * 解析毫秒级时间戳（兼容 10 位秒级时间戳与 ISO 日期字符串）.
   */
  function toEpochMs(v) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    if (typeof v === 'number') {
      if (!Number.isFinite(v) || v <= 0) return null;
      return (v > 1e9 && v < 1e11) ? Math.round(v * 1000) : Math.round(v);
    }
    const raw = String(v).trim();
    if (!raw) return null;
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) {
      return (asNum > 1e9 && asNum < 1e11) ? Math.round(asNum * 1000) : Math.round(asNum);
    }
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
  }

  /**
   * 格式化紧凑 Token 数量（供 Tooltip 分子/分母可读展示）.
   */
  function formatCompactCount(val) {
    const n = toFiniteNonNeg(val);
    if (n === null) return '—';
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.00$/, '')}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '')}K`;
    return String(Math.round(n));
  }

  // =========================================================================
  // 1. 上下文占用百分比：统一计算与精度格式化
  // =========================================================================

  /**
   * 计算上下文占用百分比数值：
   * 公式：usedTokens / limitTokens * 100
   * - limitTokens <= 0 或任一参数缺失时返回 null（0 除保护）
   * - 默认钳位到 [0, 100]（可传 allowOverflow: true 保留超限比例）
   * - 返回高精度 1 位小数结果（四舍五入至 0.1%）
   */
  function computeContextUsedPercent(usedTokens, limitTokens, opts = {}) {
    const used = toFiniteNonNeg(usedTokens);
    const limit = toPositive(limitTokens);
    if (used === null || limit === null) return null;
    const raw = (used / limit) * 100;
    const bounded = opts.allowOverflow === true ? Math.max(0, raw) : Math.max(0, Math.min(100, raw));
    return Math.round(bounded * 10) / 10;
  }

  /**
   * 格式化百分比数值：
   * - 缺失值返回 '—'（dashWhenMissing: true）或对应语言「未知 / Unknown」
   * - 0 返回 '0%'（zeroWithDecimal: true 时返回 '0.0%'）
   * - >= 100 且默认非溢出：整数返回 '100%'（避免 '100.0%' 冗余）
   * - < 100 且非整数时统一保留 1 位小数（如 13.6% -> '13.6%'），严禁粗暴 Math.round 成 '14%'
   * - 整数如 14.0：默认去除尾部 .0 返回 '14%'；若显式传入 keepTrailingZero: true 则保留 '14.0%'
   */
  function formatPercentValue(pct, opts = {}) {
    const n = toFiniteNonNeg(pct);
    if (n === null) {
      if (opts.fallback !== undefined) return String(opts.fallback);
      if (opts.dashWhenMissing) return '—';
      const lang = normalizeLang(opts.lang);
      return UNKNOWN_TEXT_BY_LANG[lang] || '未知';
    }
    const clamped = opts.allowOverflow === true ? n : Math.min(100, n);
    if (clamped === 0) return opts.zeroWithDecimal ? '0.0%' : '0%';
    if (opts.decimals === 0) return `${Math.round(clamped)}%`;
    const rounded1 = Math.round(clamped * 10) / 10;
    if (rounded1 === 0) {
      // 极小正数（如 0.04%）避免误报 0%
      return clamped > 0 ? '<0.1%' : (opts.zeroWithDecimal ? '0.0%' : '0%');
    }
    if (rounded1 >= 100 && opts.allowOverflow !== true) {
      return '100%';
    }
    if (Number.isInteger(rounded1) && opts.keepTrailingZero !== true) {
      return `${rounded1}%`;
    }
    return `${rounded1.toFixed(1)}%`;
  }

  /**
   * 统一上下文占用百分比格式化入口：
   * formatContextUsedPercent(usedTokens, limitTokens, opts)
   * - < 100% 且非整数时统一保留 1 位小数（如 13600 / 100000 -> '13.6%'）
   * - 整数占比去掉冗余 .0（如 0 -> '0%'，100000 / 100000 -> '100%'）
   * - 分母 <= 0 或缺值安全兜底，绝不产出 NaN% / Infinity%
   */
  function formatContextUsedPercent(usedTokens, limitTokens, opts = {}) {
    const used = toFiniteNonNeg(usedTokens);
    const limit = toPositive(limitTokens);
    if (used === null || limit === null) {
      return formatPercentValue(null, opts);
    }
    const rawPct = (used / limit) * 100;
    return formatPercentValue(rawPct, opts);
  }

  // =========================================================================
  // 2. 缓存命中率：单轮 vs 会话累计双口径统一计算
  // =========================================================================

  /**
   * 归一化单条调用/轮次记录的输入与缓存字段，完全对齐 lib/meter-core.js 口径：
   * - 支持 uncachedInput / inputTokens / input_tokens / input / freshInputTokens
   * - 支持 cacheWriteTokens / cacheCreationInputTokens / cache_creation_input_tokens / cacheWrite
   * - 支持 cacheReadTokens / cacheTokens / cache_read_tokens / cached / cache
   * - 当所有输入与缓存字段均缺失时，hasFields = false，不伪造 0%
   */
  function normalizeCacheTokenRecord(rec) {
    if (!rec || typeof rec !== 'object') {
      return {
        hasFields: false,
        freshInputTokens: null,
        cacheWriteTokens: null,
        uncachedInputTokens: null,
        cacheReadTokens: null,
        totalInputTokens: null
      };
    }
    if (rec.hasInputCacheFields === false) {
      return {
        hasFields: false,
        freshInputTokens: null,
        cacheWriteTokens: null,
        uncachedInputTokens: null,
        cacheReadTokens: null,
        totalInputTokens: null
      };
    }

    const explicitUncached = toFiniteNonNeg(rec.uncachedInput);
    const rawFresh = toFiniteNonNeg(
      rec.freshInputTokens
      ?? rec.inputTokens
      ?? rec.input_tokens
      ?? rec.input
    );
    const rawWrite = toFiniteNonNeg(
      rec.cacheWriteTokens
      ?? rec.cacheCreationInputTokens
      ?? rec.cache_creation_input_tokens
      ?? rec.cache_creation_tokens
      ?? rec.cacheWriteInputTokens
      ?? rec.cacheCreationTokens
      ?? rec.cacheWrite
      ?? rec.cacheCreation
    );
    const rawRead = toFiniteNonNeg(
      rec.cacheReadTokens
      ?? rec.cacheTokens
      ?? rec.cache_read_tokens
      ?? rec.cached
      ?? rec.cache
    );
    const rawTotalInput = toFiniteNonNeg(rec.totalInputTokens ?? rec.totalInput);

    const hasAnyInputField = explicitUncached !== null || rawFresh !== null || rawWrite !== null || rawTotalInput !== null;
    const hasReadField = rawRead !== null;

    if (!hasAnyInputField && !hasReadField) {
      return {
        hasFields: false,
        freshInputTokens: null,
        cacheWriteTokens: null,
        uncachedInputTokens: null,
        cacheReadTokens: null,
        totalInputTokens: null
      };
    }

    const cacheRead = rawRead ?? 0;
    const cacheWrite = rawWrite ?? 0;
    let freshInput = rawFresh ?? 0;
    let uncachedInput = 0;
    let totalInput = 0;

    if (explicitUncached !== null) {
      uncachedInput = explicitUncached;
      freshInput = Math.max(0, explicitUncached - cacheWrite);
      totalInput = uncachedInput + cacheRead;
    } else if (rec.inputIncludesCache === true && (rawFresh !== null || rawTotalInput !== null)) {
      const baseTot = rawTotalInput !== null ? rawTotalInput : rawFresh;
      totalInput = Math.max(baseTot, cacheRead);
      uncachedInput = Math.max(0, totalInput - cacheRead);
      freshInput = Math.max(0, uncachedInput - cacheWrite);
    } else if (rawFresh === null && rawWrite === null && rawTotalInput !== null) {
      totalInput = Math.max(rawTotalInput, cacheRead);
      uncachedInput = Math.max(0, totalInput - cacheRead);
      freshInput = Math.max(0, uncachedInput - cacheWrite);
    } else {
      uncachedInput = freshInput + cacheWrite;
      totalInput = uncachedInput + cacheRead;
    }

    return {
      hasFields: true,
      freshInputTokens: freshInput,
      cacheWriteTokens: cacheWrite,
      uncachedInputTokens: uncachedInput,
      cacheReadTokens: cacheRead,
      totalInputTokens: totalInput
    };
  }

  /**
   * 计算最近单轮请求缓存命中率：
   * 公式：cacheReadTokens / (uncachedInputTokens + cacheReadTokens) * 100
   * （其中 uncachedInputTokens = inputTokens + cacheWriteTokens；无写缓存时等价于 inputTokens + cacheReadTokens）
   */
  function computeTurnCacheHitRate(rec, opts = {}) {
    const norm = normalizeCacheTokenRecord(rec);
    if (!norm.hasFields) {
      return {
        scope: 'turn',
        hasData: false,
        status: 'missing',
        ratio: null,
        hitPct: null,
        roundedPct: null,
        formattedPct: formatPercentValue(null, { dashWhenMissing: true, lang: opts.lang }),
        freshInputTokens: null,
        cacheWriteTokens: null,
        uncachedInputTokens: null,
        cacheReadTokens: null,
        totalInputTokens: null
      };
    }
    if (!(norm.totalInputTokens > 0)) {
      return {
        scope: 'turn',
        hasData: false,
        status: 'zero_input',
        ratio: null,
        hitPct: null,
        roundedPct: null,
        formattedPct: formatPercentValue(null, { dashWhenMissing: true, lang: opts.lang }),
        freshInputTokens: norm.freshInputTokens,
        cacheWriteTokens: norm.cacheWriteTokens,
        uncachedInputTokens: norm.uncachedInputTokens,
        cacheReadTokens: norm.cacheReadTokens,
        totalInputTokens: 0
      };
    }
    const ratio = Math.max(0, Math.min(1, norm.cacheReadTokens / norm.totalInputTokens));
    const hitPct = Math.round(ratio * 1000) / 10;
    const roundedPct = Math.round(ratio * 100);
    return {
      scope: 'turn',
      hasData: true,
      status: norm.cacheReadTokens > 0 ? 'hit' : 'zero_cache',
      ratio,
      hitPct,
      roundedPct,
      formattedPct: formatPercentValue(hitPct, { lang: opts.lang, dashWhenMissing: true }),
      freshInputTokens: norm.freshInputTokens,
      cacheWriteTokens: norm.cacheWriteTokens,
      uncachedInputTokens: norm.uncachedInputTokens,
      cacheReadTokens: norm.cacheReadTokens,
      totalInputTokens: norm.totalInputTokens
    };
  }

  /**
   * 计算当前会话累计缓存命中率（严格分子分母分别求和后相除，严禁对单轮百分比求简单均值）：
   * 公式：sum(cacheReadTokens) / sum(uncachedInputTokens + cacheReadTokens) * 100
   */
  function computeSessionCacheHitRate(records, opts = {}) {
    const list = Array.isArray(records) ? records : (records && typeof records === 'object' ? [records] : []);
    const includeEstimated = opts.includeEstimated === true;
    let totalFreshInput = 0;
    let totalCacheWrite = 0;
    let totalUncachedInput = 0;
    let totalCacheRead = 0;
    let totalInput = 0;
    let evaluatedCount = 0;
    let hitRequestCount = 0;
    let missingCount = 0;

    for (const r of list) {
      if (!r || typeof r !== 'object') continue;
      if (!includeEstimated && r.isEstimated === true && r.hasInputCacheFields !== true) continue;
      const norm = normalizeCacheTokenRecord(r);
      if (!norm.hasFields) {
        missingCount += 1;
        continue;
      }
      if (!(norm.totalInputTokens > 0)) continue;
      evaluatedCount += 1;
      totalFreshInput += norm.freshInputTokens;
      totalCacheWrite += norm.cacheWriteTokens;
      totalUncachedInput += norm.uncachedInputTokens;
      totalCacheRead += norm.cacheReadTokens;
      totalInput += norm.totalInputTokens;
      if (norm.cacheReadTokens > 0) hitRequestCount += 1;
    }

    if (!(totalInput > 0)) {
      return {
        scope: 'session',
        hasData: false,
        status: evaluatedCount === 0 && missingCount > 0 ? 'missing' : 'zero_input',
        ratio: null,
        hitPct: null,
        roundedPct: null,
        formattedPct: formatPercentValue(null, { dashWhenMissing: true, lang: opts.lang }),
        evaluatedCount,
        hitRequestCount,
        missingCount,
        freshInputTokens: totalFreshInput,
        cacheWriteTokens: totalCacheWrite,
        uncachedInputTokens: totalUncachedInput,
        cacheReadTokens: totalCacheRead,
        totalInputTokens: 0
      };
    }

    const ratio = Math.max(0, Math.min(1, totalCacheRead / totalInput));
    const hitPct = Math.round(ratio * 1000) / 10;
    const roundedPct = Math.round(ratio * 100);
    return {
      scope: 'session',
      hasData: true,
      status: totalCacheRead > 0 ? 'hit' : 'zero_cache',
      ratio,
      hitPct,
      roundedPct,
      formattedPct: formatPercentValue(hitPct, { lang: opts.lang, dashWhenMissing: true }),
      evaluatedCount,
      hitRequestCount,
      missingCount,
      freshInputTokens: totalFreshInput,
      cacheWriteTokens: totalCacheWrite,
      uncachedInputTokens: totalUncachedInput,
      cacheReadTokens: totalCacheRead,
      totalInputTokens: totalInput
    };
  }

  /**
   * 格式化双口径缓存摘要文本与 Tooltip，确保同屏绝不裸写互相矛盾的「缓存 0%」和「缓存 41%」.
   */
  function formatDualCacheSummary(dual, opts = {}) {
    const lang = normalizeLang(opts.lang || dual?.lang);
    const copy = CACHE_COPY_BY_LANG[lang] || CACHE_COPY_BY_LANG['zh-CN'];
    const turn = dual?.turn || null;
    const session = dual?.session || null;
    const hasTurn = Boolean(turn?.hasData && turn.hitPct !== null);
    const hasSession = Boolean(session?.hasData && session.hitPct !== null);
    const turnFmt = hasTurn ? formatPercentValue(turn.hitPct, { lang }) : '—';
    const sessFmt = hasSession ? formatPercentValue(session.hitPct, { lang }) : '—';

    let shortText = '';
    let displayScope = 'none';
    if (hasTurn && hasSession) {
      const turnZeroSessionPositive = turn.hitPct === 0 && session.hitPct > 0;
      const gapLarge = Math.abs(turn.hitPct - session.hitPct) >= 10;
      const multiCallDiverged = (session.evaluatedCount || 0) > 1 && Math.abs(turn.hitPct - session.hitPct) >= 0.5;
      if (turnZeroSessionPositive || gapLarge || multiCallDiverged || opts.alwaysShowBoth === true) {
        shortText = `${copy.turnLabel} ${turnFmt} · ${copy.sessionLabel} ${sessFmt}`;
        displayScope = 'both';
      } else {
        shortText = `${copy.turnLabel} ${turnFmt}`;
        displayScope = 'turn';
      }
    } else if (hasTurn) {
      shortText = `${copy.turnLabel} ${turnFmt}`;
      displayScope = 'turn';
    } else if (hasSession) {
      shortText = `${copy.sessionLabel} ${sessFmt}`;
      displayScope = 'session';
    }

    const tipLines = [];
    if (hasTurn) {
      const detail = turn.totalInputTokens > 0
        ? ` (${formatCompactCount(turn.cacheReadTokens)} / ${formatCompactCount(turn.totalInputTokens)})`
        : '';
      tipLines.push(`${copy.turnTipTitle}: ${turnFmt}${detail}`);
    }
    if (hasSession) {
      const detail = session.totalInputTokens > 0
        ? ` (${formatCompactCount(session.cacheReadTokens)} / ${formatCompactCount(session.totalInputTokens)})`
        : '';
      tipLines.push(`${copy.sessionTipTitle}: ${sessFmt}${detail}`);
    }
    if (hasTurn && hasSession) {
      tipLines.push(copy.formulaTurn);
      tipLines.push(copy.formulaSession);
    } else if (hasTurn) {
      tipLines.push(copy.formulaTurn);
    } else if (hasSession) {
      tipLines.push(copy.formulaSession);
    }

    return {
      lang,
      displayScope,
      shortText,
      turnText: hasTurn ? `${copy.turnLabel} ${turnFmt}` : '',
      sessionText: hasSession ? `${copy.sessionLabel} ${sessFmt}` : '',
      tooltip: tipLines.join('\n')
    };
  }

  /**
   * 从会话 calls / latestCall / latest / sessionTimeline 一次性推导双口径缓存指标.
   */
  function computeDualCacheMetrics(input = {}) {
    const lang = normalizeLang(input.lang);
    const rawCalls = Array.isArray(input.calls) && input.calls.length > 0
      ? input.calls.filter(Boolean)
      : (Array.isArray(input.sessionTimeline?.calls) ? input.sessionTimeline.calls.filter(Boolean) : []);

    let latestCall = input.latestCall || null;
    if (!latestCall && rawCalls.length > 0) {
      for (let i = rawCalls.length - 1; i >= 0; i--) {
        if (!rawCalls[i].isStreaming) {
          latestCall = rawCalls[i];
          break;
        }
      }
      if (!latestCall) latestCall = rawCalls[rawCalls.length - 1];
    }

    let turn = computeTurnCacheHitRate(latestCall || input.latest || null, { lang });
    if (!turn.hasData && input.latest && latestCall) {
      turn = computeTurnCacheHitRate(input.latest, { lang });
    }
    if (!turn.hasData) {
      const explicitTurnPct = toFiniteNonNeg(input.turnCacheHitPct ?? input.latest?.cacheHitRate ?? input.latest?.cacheHitPct);
      if (explicitTurnPct !== null) {
        const clamped = Math.round(Math.min(100, explicitTurnPct) * 10) / 10;
        turn = {
          scope: 'turn',
          hasData: true,
          status: clamped > 0 ? 'hit' : 'zero_cache',
          ratio: clamped / 100,
          hitPct: clamped,
          roundedPct: Math.round(clamped),
          formattedPct: formatPercentValue(clamped, { lang }),
          freshInputTokens: null,
          cacheWriteTokens: null,
          uncachedInputTokens: null,
          cacheReadTokens: null,
          totalInputTokens: null
        };
      }
    }

    let session = computeSessionCacheHitRate(rawCalls, { lang, includeEstimated: input.includeEstimated === true });
    if (!session.hasData) {
      const tlCs = input.sessionTimeline?.cacheSummary || input.cacheSummary || null;
      if (tlCs && typeof tlCs === 'object') {
        const totIn = toPositive(tlCs.totalInput ?? tlCs.totalInputTokens);
        const totRead = toFiniteNonNeg(tlCs.totalCacheRead ?? tlCs.cacheRead ?? tlCs.cacheReadTokens);
        const pctFromSummary = toFiniteNonNeg(tlCs.cacheReadPct ?? tlCs.hitPct ?? tlCs.cacheHitPct ?? tlCs.hitRatePct);
        if (totIn !== null && totRead !== null) {
          const ratio = Math.max(0, Math.min(1, totRead / totIn));
          const hitPct = Math.round(ratio * 1000) / 10;
          session = {
            scope: 'session',
            hasData: true,
            status: totRead > 0 ? 'hit' : 'zero_cache',
            ratio,
            hitPct,
            roundedPct: Math.round(hitPct),
            formattedPct: formatPercentValue(hitPct, { lang }),
            evaluatedCount: Math.max(1, Number(tlCs.evaluatedRequestCount || tlCs.validCount || 1)),
            hitRequestCount: Number(tlCs.cacheHitRequestCount || (totRead > 0 ? 1 : 0)),
            missingCount: 0,
            freshInputTokens: Math.max(0, totIn - totRead),
            cacheWriteTokens: 0,
            uncachedInputTokens: Math.max(0, totIn - totRead),
            cacheReadTokens: totRead,
            totalInputTokens: totIn
          };
        } else if (pctFromSummary !== null && tlCs.cacheStatus !== 'missing' && tlCs.cacheStatus !== 'zero_input') {
          const clamped = Math.round(Math.min(100, pctFromSummary) * 10) / 10;
          session = {
            scope: 'session',
            hasData: true,
            status: clamped > 0 ? 'hit' : 'zero_cache',
            ratio: clamped / 100,
            hitPct: clamped,
            roundedPct: Math.round(clamped),
            formattedPct: formatPercentValue(clamped, { lang }),
            evaluatedCount: Math.max(1, Number(tlCs.evaluatedRequestCount || tlCs.validCount || 1)),
            hitRequestCount: Number(tlCs.cacheHitRequestCount || (clamped > 0 ? 1 : 0)),
            missingCount: 0,
            freshInputTokens: null,
            cacheWriteTokens: null,
            uncachedInputTokens: null,
            cacheReadTokens: null,
            totalInputTokens: null
          };
        }
      }
    }
    if (!session.hasData) {
      const explicitSessionPct = toFiniteNonNeg(input.sessionCacheHitPct);
      if (explicitSessionPct !== null) {
        const clamped = Math.round(Math.min(100, explicitSessionPct) * 10) / 10;
        session = {
          scope: 'session',
          hasData: true,
          status: clamped > 0 ? 'hit' : 'zero_cache',
          ratio: clamped / 100,
          hitPct: clamped,
          roundedPct: Math.round(clamped),
          formattedPct: formatPercentValue(clamped, { lang }),
          evaluatedCount: Math.max(1, rawCalls.length),
          hitRequestCount: clamped > 0 ? 1 : 0,
          missingCount: 0,
          freshInputTokens: null,
          cacheWriteTokens: null,
          uncachedInputTokens: null,
          cacheReadTokens: null,
          totalInputTokens: null
        };
      }
    }

    const diverged = Boolean(
      turn.hasData
      && session.hasData
      && (
        (turn.hitPct === 0 && session.hitPct > 0)
        || Math.abs(turn.hitPct - session.hitPct) >= 10
      )
    );

    const summary = formatDualCacheSummary({ lang, turn, session }, { lang, alwaysShowBoth: input.alwaysShowBoth === true });
    return {
      lang,
      turn,
      session,
      diverged,
      displayScope: summary.displayScope,
      shortText: summary.shortText,
      turnText: summary.turnText,
      sessionText: summary.sessionText,
      tooltip: summary.tooltip
    };
  }

  // =========================================================================
  // 3. 配额有效快照判定与防假「待同步」回退
  // =========================================================================

  /**
   * 从单个配额窗口对象中提取有效剩余百分比（0..100），若损坏或缺失返回 null.
   * 兼容主字段 remainingFraction/remainingPct 与最近有效回退字段 lastValidRemainingFraction/lastValidRemainingPct.
   */
  function extractValidQuotaPercent(bucket) {
    if (!bucket || typeof bucket !== 'object') return null;
    const status = String(bucket.status || '').trim().toLowerCase();
    if (status === 'no_permission' || bucket.noPermission === true) return null;

    const frac = toFiniteNonNeg(bucket.remainingFraction);
    if (frac !== null && frac <= 1.0001) {
      return { pct: Math.min(100, Math.max(0, frac * 100)), fromCachedField: false };
    }
    const pctDirect = toFiniteNonNeg(bucket.remainingPct);
    if (pctDirect !== null && pctDirect <= 100.0001) {
      return { pct: Math.min(100, Math.max(0, pctDirect)), fromCachedField: false };
    }

    // 当主字段处于 pending_sync / syncing / 临时缺值时，优先复用 bucket 内附带的最近有效快照字段
    const cachedFrac = toFiniteNonNeg(bucket.lastValidRemainingFraction ?? bucket.cachedRemainingFraction);
    if (cachedFrac !== null && cachedFrac <= 1.0001) {
      return { pct: Math.min(100, Math.max(0, cachedFrac * 100)), fromCachedField: true };
    }
    const cachedPct = toFiniteNonNeg(bucket.lastValidRemainingPct ?? bucket.cachedRemainingPct);
    if (cachedPct !== null && cachedPct <= 100.0001) {
      return { pct: Math.min(100, Math.max(0, cachedPct)), fromCachedField: true };
    }
    return null;
  }

  /**
   * 校验配额视图是否至少包含一个未损坏的有效额度池窗口，且归属账号未错配.
   */
  function isQuotaSnapshotUsable(view, opts = {}) {
    if (!view || typeof view !== 'object') return false;
    const syncState = String(view.syncState || '').trim().toLowerCase();
    const errorKind = String(view.errorKind || '').trim().toLowerCase();
    if (syncState === 'unauthenticated' || errorKind === 'unauthenticated' || errorKind === 'auth' || errorKind === 'not_logged_in') {
      return false;
    }

    const wantScope = String(opts.accountScopeKey || '').trim().toLowerCase();
    const wantEmail = String(opts.accountEmail || '').trim().toLowerCase();
    const viewScope = String(view.accountScopeKey || '').trim().toLowerCase();
    const viewEmail = String(view.accountEmail || view.email || '').trim().toLowerCase();
    if (wantScope && viewScope && wantScope !== viewScope) return false;
    if (wantEmail && viewEmail && wantEmail !== viewEmail) return false;

    const pools = [];
    if (Array.isArray(view.pools)) pools.push(...view.pools);
    if (view.activePool && !pools.includes(view.activePool)) pools.push(view.activePool);
    for (const p of pools) {
      if (!p || p.noPermission === true || String(p.status || '').trim().toLowerCase() === 'no_permission') continue;
      if (p.isEnterpriseShared) return true;
      const buckets = Array.isArray(p.buckets) ? p.buckets : [];
      for (const b of buckets) {
        if (extractValidQuotaPercent(b) !== null) return true;
      }
    }
    return false;
  }

  /**
   * 配额快照防假「待同步」解析器：
   * - 若当前视图有效且含至少一个可用窗口，直接采用当前视图.
   * - 若当前视图处于同步中 / pending_sync / 暂态空数据（但不是未登录或已切号），
   *   且存在同一账号的最近有效快照 lastValidView，则优先展示最新有效快照（避免长时间挂在待同步 / 未知）.
   */
  function resolveQuotaSnapshotWithFallback(opts = {}) {
    const currentView = opts.currentView || null;
    const lastValidView = opts.lastValidView || null;
    const accountScopeKey = String(opts.accountScopeKey || '').trim();
    const accountEmail = String(opts.accountEmail || '').trim();

    const curSyncState = String(currentView?.syncState || '').trim().toLowerCase();
    const curErrorKind = String(currentView?.errorKind || '').trim().toLowerCase();
    const isUnauth = Boolean(
      opts.unauthenticated === true
      || curSyncState === 'unauthenticated'
      || curErrorKind === 'unauthenticated'
      || curErrorKind === 'auth'
      || curErrorKind === 'not_logged_in'
    );
    if (isUnauth) {
      return { view: currentView, usedFallbackSnapshot: false, reason: 'unauthenticated' };
    }

    // 显式切号错配时严禁回退旧账号数据
    const curViewScope = String(currentView?.accountScopeKey || '').trim().toLowerCase();
    const curViewEmail = String(currentView?.accountEmail || currentView?.email || '').trim().toLowerCase();
    const wantScope = accountScopeKey.toLowerCase();
    const wantEmail = accountEmail.toLowerCase();
    const currentAccountMismatch = Boolean(
      (wantScope && curViewScope && wantScope !== curViewScope)
      || (wantEmail && curViewEmail && wantEmail !== curViewEmail)
    );
    if (currentAccountMismatch) {
      return { view: currentView, usedFallbackSnapshot: false, reason: 'account_mismatch' };
    }

    const currentUsable = isQuotaSnapshotUsable(currentView, { accountScopeKey, accountEmail });
    if (currentUsable) {
      return { view: currentView, usedFallbackSnapshot: false, reason: 'current_valid' };
    }

    const fallbackUsable = isQuotaSnapshotUsable(lastValidView, { accountScopeKey, accountEmail });
    if (fallbackUsable) {
      const mergedView = {
        ...lastValidView,
        // 保留当前同步状态语义以便角标提示“数据陈旧/刷新中”，但绝不丢弃有效 5H/7D 百分比
        syncState: (curSyncState === 'error' || Boolean(currentView?.lastError))
          ? 'stale'
          : (lastValidView.syncState || 'ok'),
        _fallbackFromLastValid: true
      };
      return { view: mergedView, usedFallbackSnapshot: true, reason: 'fallback_last_valid' };
    }

    return { view: currentView, usedFallbackSnapshot: false, reason: 'no_valid_snapshot' };
  }

  // =========================================================================
  // 4. 其余核心指标统一公式（压缩距离 / 今日涨跌比 / 速度 / 费用）
  // =========================================================================

  /**
   * 计算距离自动压缩与窗口剩余空间（严格区分两者，不混用）.
   */
  function computeDistanceToCompaction(usedTokens, limitTokens, compactionLineTokens) {
    const used = toFiniteNonNeg(usedTokens);
    const limit = toPositive(limitTokens);
    const line = toPositive(compactionLineTokens);
    const windowRemainingTokens = (used !== null && limit !== null) ? Math.max(0, Math.round(limit - used)) : null;
    const windowRemainingPct = (windowRemainingTokens !== null && limit !== null)
      ? Math.round((windowRemainingTokens / limit) * 1000) / 10
      : null;
    const distanceTokens = (used !== null && line !== null) ? Math.max(0, Math.round(line - used)) : null;
    const distancePctOfWindow = (distanceTokens !== null && limit !== null)
      ? Math.round((distanceTokens / limit) * 1000) / 10
      : null;
    return {
      windowRemainingTokens,
      windowRemainingPct,
      distanceTokens,
      distancePctOfWindow
    };
  }

  /**
   * 计算今日总 Token 相对昨日基线的涨跌比：
   * 公式：((todayTotal - yesterdayBaseline) / yesterdayBaseline) * 100
   * 昨日基线 <= 0 或缺失时返回 null（0 除保护）.
   */
  function computeDailyDeltaPercent(todayTotal, yesterdayBaseline) {
    const today = toFiniteNonNeg(todayTotal);
    const yest = toPositive(yesterdayBaseline);
    if (today === null || yest === null) return null;
    return Math.round(((today - yest) / yest) * 1000) / 10;
  }

  /**
   * 计算生成速度（tok/s）：
   * - 流式速度 streamingTps = outputTokens / streamingSec（仅当 streamingSec >= minSettledSec 时稳态有效）
   * - 端到端速度 e2eTps = outputTokens / totalDurationSec
   * - 分母 <= 0 时返回 null（0 除保护）
   */
  function computeGenerationSpeed(opts = {}) {
    const output = toFiniteNonNeg(opts.outputTokens);
    const streamSec = toPositive(opts.streamingSec);
    const totalSec = toPositive(opts.totalDurationSec ?? opts.durationSec);
    const minSettledSec = toPositive(opts.minSettledSec) ?? 0.35;

    const streamingTps = (output !== null && streamSec !== null)
      ? Math.round((output / streamSec) * 10) / 10
      : null;
    const e2eTps = (output !== null && totalSec !== null)
      ? Math.round((output / totalSec) * 10) / 10
      : null;
    const isSettled = Boolean(output !== null && output > 0 && streamSec !== null && streamSec >= minSettledSec);
    const displayTps = isSettled ? streamingTps : e2eTps;
    return {
      streamingTps,
      e2eTps,
      displayTps,
      isSettled
    };
  }

  /**
   * 计算估算费用（USD）：
   * 公式：costUSD = (input*pIn + cacheRead*pCache + cacheWrite*pWrite + output*pOut) / 1e6
   */
  function computeEstimatedCostUsd(usage = {}, pricing = null) {
    if (!pricing || typeof pricing !== 'object') return null;
    const pIn = toFiniteNonNeg(pricing.input);
    const pOut = toFiniteNonNeg(pricing.output);
    if (pIn === null || pOut === null) return null;
    const pCache = toFiniteNonNeg(pricing.cache) ?? pIn;
    const pWrite = toFiniteNonNeg(pricing.write) ?? pIn;

    const norm = normalizeCacheTokenRecord(usage);
    const out = toFiniteNonNeg(usage.outputTokens ?? usage.output_tokens ?? usage.output) ?? 0;
    const freshIn = norm.freshInputTokens ?? 0;
    const cacheRead = norm.cacheReadTokens ?? 0;
    const cacheWrite = norm.cacheWriteTokens ?? 0;

    const usd = (freshIn * pIn + cacheRead * pCache + cacheWrite * pWrite + out * pOut) / 1e6;
    return Number.isFinite(usd) ? Number(usd.toFixed(6)) : null;
  }

  // 全插件 13 项核心指标口径元数据表（供文档核对、调试与自动化断言）
  const METRICS_SPEC_CATALOG = Object.freeze([
    Object.freeze({ id: 'context_used_tokens', formula: 'actual ?? postCompactEstimate ?? estimate', rounding: 'integer', fallback: '未知 / Unknown' }),
    Object.freeze({ id: 'context_window_limit', formula: 'budget ?? serviceLimit ?? maxTokens ?? windowTokens', rounding: 'integer', fallback: '未知 / Unknown' }),
    Object.freeze({ id: 'context_used_percent', formula: 'clamp((usedTokens / limitTokens) * 100, 0, 100)', rounding: '1dp_if_non_int_lt_100', fallback: '— / 未知' }),
    Object.freeze({ id: 'distance_to_compaction', formula: 'max(0, compactionLineTokens - usedTokens)', rounding: 'integer_tokens_1dp_pct', fallback: '—' }),
    Object.freeze({ id: 'turn_cache_hit_rate', formula: 'cacheReadTokens / (inputTokens + cacheWriteTokens + cacheReadTokens) * 100', rounding: '1dp_strip_zero', fallback: '—' }),
    Object.freeze({ id: 'session_cache_hit_rate', formula: 'sum(cacheReadTokens) / sum(inputTokens + cacheWriteTokens + cacheReadTokens) * 100', rounding: '1dp_strip_zero', fallback: '—' }),
    Object.freeze({ id: 'daily_total_tokens_and_delta', formula: 'today = input + cacheRead + output; deltaPct = (today - yesterday) / yesterday * 100', rounding: '1dp_delta', fallback: '—' }),
    Object.freeze({ id: 'quota_5h_remaining_and_pace', formula: 'remainingPct = remainingFraction * 100; projectedEndUsed = usedPct / elapsedRatio', rounding: 'integer_pct_2dp_pace', fallback: '保留最近有效快照 / 未知' }),
    Object.freeze({ id: 'quota_7d_remaining', formula: 'remainingPct = remainingFraction * 100; paceMultiplier = usedPct / idealUsedPct', rounding: 'integer_pct_1dp_pace', fallback: '保留最近有效快照 / 未知' }),
    Object.freeze({ id: 'generation_speed_tps', formula: 'streamingTps = outputTokens / streamingSec; e2eTps = outputTokens / durationSec', rounding: '1dp_or_int_ge_100', fallback: '--' }),
    Object.freeze({ id: 'estimated_cost_usd', formula: '(input*pIn + cacheRead*pCache + cacheWrite*pWrite + output*pOut) / 1e6', rounding: '2dp_or_4dp_small', fallback: '—' }),
    Object.freeze({ id: 'tool_call_count', formula: 'count(turn.toolCalls) / count(trace.tool_or_command_nodes)', rounding: 'integer', fallback: '0' }),
    Object.freeze({ id: 'turns_and_steps_count', formula: 'turns = count(user_assistant_cycles); steps = max(stepIndex) or count(steps)', rounding: 'integer', fallback: '0' })
  ]);

  return {
    SPEC_VERSION,
    METRICS_SPEC_CATALOG,
    normalizeLang,
    toFiniteNonNeg,
    toPositive,
    toEpochMs,
    formatCompactCount,
    computeContextUsedPercent,
    formatPercentValue,
    formatContextUsedPercent,
    normalizeCacheTokenRecord,
    computeTurnCacheHitRate,
    computeSessionCacheHitRate,
    computeDualCacheMetrics,
    formatDualCacheSummary,
    extractValidQuotaPercent,
    isQuotaSnapshotUsable,
    resolveQuotaSnapshotWithFallback,
    computeDistanceToCompaction,
    computeDailyDeltaPercent,
    computeGenerationSpeed,
    computeEstimatedCostUsd
  };
});
