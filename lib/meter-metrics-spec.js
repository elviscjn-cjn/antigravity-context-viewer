'use strict';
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

  function normalizeLang(lang) {
    const raw = String(lang || 'zh-CN').trim().toLowerCase();
    if (raw === 'en' || raw.startsWith('en-')) return 'en';
    if (raw.includes('tw') || raw.includes('hk') || raw.includes('hant')) return 'zh-TW';
    return 'zh-CN';
  }

  function toFiniteNonNeg(v) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function firstFiniteNonNeg(...values) {
    for (const v of values) {
      const n = toFiniteNonNeg(v);
      if (n !== null) return n;
    }
    return null;
  }

  function toPositive(v) {
    const n = toFiniteNonNeg(v);
    return n !== null && n > 0 ? n : null;
  }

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

  function formatCompactCount(val) {
    const n = toFiniteNonNeg(val);
    if (n === null) return '—';
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.00$/, '')}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '')}K`;
    return String(Math.round(n));
  }

  function resolveSessionContextTokens(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const latest = src.latest && typeof src.latest === 'object' ? src.latest : null;
    const dbContext = src.dbContext && typeof src.dbContext === 'object' ? src.dbContext : null;
    const dbContextView = src.dbContextView && typeof src.dbContextView === 'object' ? src.dbContextView : null;
    const rpDetail = src.rpDetail && typeof src.rpDetail === 'object' ? src.rpDetail : null;
    const hostUsage = src.hostContextWindowUsage && typeof src.hostContextWindowUsage === 'object' ? src.hostContextWindowUsage : null;
    const tokenUsage = src.tokenUsage && typeof src.tokenUsage === 'object' ? src.tokenUsage : null;
    const breakdown = src.breakdown && typeof src.breakdown === 'object' ? src.breakdown : null;

    const postCompactEst = toFiniteNonNeg(latest?.postCompactEstimate);
    const isPostCompact = Boolean(
      src.isPostCompactEstimate === true
      || rpDetail?.isPostCompactEstimate === true
      || (latest?.compacted === true && postCompactEst !== null)
    );

    const rawDbUsed = toFiniteNonNeg(dbContextView?.used ?? dbContext?.usedTokens ?? dbContext?.used);
    const rawDbGroups = Array.isArray(dbContextView?.groups)
      ? dbContextView.groups
      : (Array.isArray(dbContext?.groups) ? dbContext.groups : []);
    const dbGroupSum = rawDbGroups.length
      ? rawDbGroups.reduce((s, g) => s + (toFiniteNonNeg(g?.tokens) ?? 0), 0)
      : null;
    const dbReportedTotal = rawDbUsed ?? dbGroupSum;
    const rawDbMax = toPositive(dbContextView?.max ?? dbContext?.maxTokens ?? dbContext?.max);

    let usedTokens = null;
    let usedSource = 'unavailable';

    if (isPostCompact && postCompactEst !== null) {
      usedTokens = postCompactEst;
      usedSource = 'post_compact_estimate';
    } else if (isPostCompact && toFiniteNonNeg(rpDetail?.usedTokens) !== null) {
      usedTokens = toFiniteNonNeg(rpDetail.usedTokens);
      usedSource = 'post_compact_estimate';
    } else if (toFiniteNonNeg(latest?.actual) !== null) {
      usedTokens = toFiniteNonNeg(latest.actual);
      usedSource = 'reported';
    } else if (toFiniteNonNeg(rpDetail?.usedTokens) !== null) {
      usedTokens = toFiniteNonNeg(rpDetail.usedTokens);
      usedSource = rpDetail.usedSource || 'reported';
    } else if (rawDbUsed !== null) {
      usedTokens = rawDbUsed;
      usedSource = 'db';
    } else if (toFiniteNonNeg(hostUsage?.used) !== null) {
      usedTokens = toFiniteNonNeg(hostUsage.used);
      usedSource = 'host';
    } else if (postCompactEst !== null) {
      usedTokens = postCompactEst;
      usedSource = 'post_compact_estimate';
    } else if (toFiniteNonNeg(latest?.estimate) !== null) {
      usedTokens = toFiniteNonNeg(latest.estimate);
      usedSource = 'estimated';
    } else if (toFiniteNonNeg(tokenUsage?.used) !== null) {
      usedTokens = toFiniteNonNeg(tokenUsage.used);
      usedSource = 'reported';
    } else if (toFiniteNonNeg(src.contextUsed) !== null) {
      usedTokens = toFiniteNonNeg(src.contextUsed);
      usedSource = 'fallback';
    } else if (toFiniteNonNeg(breakdown?.actualTotal) !== null) {
      usedTokens = toFiniteNonNeg(breakdown.actualTotal);
      usedSource = 'breakdown';
    } else if (toFiniteNonNeg(src.estimatedSum) !== null) {
      usedTokens = toFiniteNonNeg(src.estimatedSum);
      usedSource = 'estimated';
    }

    const dbContextIsStalePreCompact = Boolean(
      isPostCompact
      && usedTokens !== null
      && dbReportedTotal !== null
      && dbReportedTotal > Math.max(usedTokens * 1.2, usedTokens + 15000)
    );

    const limitTokens = toPositive(
      latest?.budget
      ?? latest?.serviceLimit
      ?? rpDetail?.limitTokens
      ?? (dbContextIsStalePreCompact ? null : rawDbMax)
      ?? hostUsage?.limit
      ?? tokenUsage?.limit
      ?? src.contextBudget
      ?? src.windowTokens
      ?? rawDbMax
    );

    return {
      usedTokens,
      budgetTokens: limitTokens,
      limitTokens,
      usedSource,
      isPostCompact,
      dbContextIsStalePreCompact
    };
  }

  function computeContextUsedPercent(usedTokens, limitTokens, opts = {}) {
    const used = toFiniteNonNeg(usedTokens);
    const limit = toPositive(limitTokens);
    if (used === null || limit === null) return null;
    const raw = (used / limit) * 100;
    const bounded = opts.allowOverflow === true ? Math.max(0, raw) : Math.max(0, Math.min(100, raw));
    return Math.round(bounded * 10) / 10;
  }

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

  function formatContextUsedPercent(usedTokens, limitTokens, opts = {}) {
    const used = toFiniteNonNeg(usedTokens);
    const limit = toPositive(limitTokens);
    if (used === null || limit === null) {
      return formatPercentValue(null, opts);
    }
    const rawPct = (used / limit) * 100;
    return formatPercentValue(rawPct, opts);
  }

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
    const rawFresh = firstFiniteNonNeg(
      rec.freshInputTokens,
      rec.inputTokens,
      rec.input_tokens,
      rec.input,
      rec.inputIncludesCache === false ? rec.prompt_tokens : null,
      rec.inputIncludesCache === false ? rec.promptTokens : null,
      rec.inputIncludesCache === false ? rec.promptTokenCount : null,
      rec.inputIncludesCache === false ? rec.prompt_token_count : null
    );
    const rawWrite = firstFiniteNonNeg(
      rec.cacheWriteTokens,
      rec.cacheCreationInputTokens,
      rec.cache_creation_input_tokens,
      rec.cache_creation_tokens,
      rec.cacheWriteInputTokens,
      rec.cacheCreationTokens,
      rec.cache_write_tokens,
      rec.cacheWrite,
      rec.cacheCreation,
      rec.prompt_tokens_details?.cache_creation_input_tokens,
      rec.prompt_tokens_details?.cache_creation_tokens,
      rec.prompt_tokens_details?.cache_write_tokens,
      rec.input_tokens_details?.cache_creation_input_tokens,
      rec.input_tokens_details?.cache_creation_tokens,
      rec.input_tokens_details?.cache_write_tokens
    );
    const rawRead = firstFiniteNonNeg(
      rec.cacheReadTokens,
      rec.cacheReadInputTokens,
      rec.cache_read_input_tokens,
      rec.cache_read_tokens,
      rec.cachedContentTokenCount,
      rec.cached_content_token_count,
      rec.cached_tokens,
      rec.cachedTokens,
      rec.prompt_tokens_details?.cached_tokens,
      rec.promptTokensDetails?.cachedTokens,
      rec.input_tokens_details?.cached_tokens,
      rec.inputTokensDetails?.cachedTokens,
      rec.prompt_cache_hit_tokens,
      rec.cacheTokens,
      rec.cached,
      rec.cache
    );
    const rawTotalInput = firstFiniteNonNeg(
      rec.totalInputTokens,
      rec.totalInput,
      rec.inputIncludesCache !== false ? rec.prompt_tokens : null,
      rec.inputIncludesCache !== false ? rec.promptTokens : null,
      rec.inputIncludesCache !== false ? rec.promptTokenCount : null,
      rec.inputIncludesCache !== false ? rec.prompt_token_count : null
    );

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
      totalInput = Math.max(baseTot, cacheRead + cacheWrite);
      uncachedInput = Math.max(0, totalInput - cacheRead);
      freshInput = Math.max(0, uncachedInput - cacheWrite);
    } else if (rawFresh === null && rawTotalInput !== null) {
      totalInput = Math.max(rawTotalInput, cacheRead + cacheWrite);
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

  function isFallbackAccountIdentityCompatible(lastValidView, effectiveAccountScopeKey, effectiveAccountEmail, context = {}) {
    const ctx = context && typeof context === 'object' ? context : {};
    if (
      ctx.accountSwitched === true
      || ctx.accountIdentityMismatch === true
      || ctx.identityVerified === false
    ) {
      return false;
    }
    const wantScope = String(effectiveAccountScopeKey || '').trim().toLowerCase();
    const wantEmail = String(effectiveAccountEmail || '').trim().toLowerCase();
    const expectedScope = String(ctx.expectedAccountScopeKey || '').trim().toLowerCase();
    const expectedEmail = String(ctx.expectedAccountEmail || '').trim().toLowerCase();
    const prevScope = String(ctx.prevAccountScopeKey || '').trim().toLowerCase();
    const prevEmail = String(ctx.prevAccountEmail || '').trim().toLowerCase();

    if (expectedScope && wantScope && expectedScope !== wantScope) return false;
    if (expectedEmail && wantEmail && expectedEmail !== wantEmail) return false;

    const targetScope = wantScope || expectedScope;
    const targetEmail = wantEmail || expectedEmail;

    if (prevScope && targetScope && prevScope !== targetScope) return false;
    if (prevEmail && targetEmail && prevEmail !== targetEmail) return false;

    if (!targetScope && !targetEmail) {
      return false;
    }
    const fbScope = String(lastValidView?.accountScopeKey || '').trim().toLowerCase();
    const fbEmail = String(lastValidView?.accountEmail || lastValidView?.email || '').trim().toLowerCase();
    if (targetScope && fbScope && targetScope !== fbScope) return false;
    if (targetEmail && fbEmail && targetEmail !== fbEmail) return false;
    const matchedScope = Boolean(targetScope && (fbScope === targetScope || fbEmail === targetScope));
    const matchedEmail = Boolean(targetEmail && (fbEmail === targetEmail || fbScope === targetEmail));
    return matchedScope || matchedEmail;
  }

  function resolveQuotaSnapshotWithFallback(opts = {}) {
    const currentView = opts.currentView || null;
    const lastValidView = opts.lastValidView || null;
    const accountScopeKey = String(opts.accountScopeKey || '').trim();
    const accountEmail = String(opts.accountEmail || '').trim();
    const expectedAccountScopeKey = String(opts.expectedAccountScopeKey || '').trim();
    const expectedAccountEmail = String(opts.expectedAccountEmail || '').trim();
    const prevAccountScopeKey = String(opts.prevAccountScopeKey || '').trim();
    const prevAccountEmail = String(opts.prevAccountEmail || '').trim();

    const curSyncState = String(currentView?.syncState || '').trim().toLowerCase();
    const curErrorKind = String(currentView?.errorKind || '').trim().toLowerCase();
    const curFreshness = String(currentView?.dataFreshness || '').trim().toLowerCase();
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

    const curViewScopeRaw = String(currentView?.accountScopeKey || '').trim();
    const curViewEmailRaw = String(currentView?.accountEmail || currentView?.email || '').trim();
    const curViewScope = curViewScopeRaw.toLowerCase();
    const curViewEmail = curViewEmailRaw.toLowerCase();
    const wantScope = accountScopeKey.toLowerCase();
    const wantEmail = accountEmail.toLowerCase();
    const expScope = expectedAccountScopeKey.toLowerCase();
    const expEmail = expectedAccountEmail.toLowerCase();
    const explicitAccountMismatch = Boolean(
      opts.accountIdentityMismatch === true
      || currentView?.accountIdentityMismatch === true
      || curFreshness === 'account_mismatch'
    );
    const currentAccountMismatch = Boolean(
      explicitAccountMismatch
      || (wantScope && curViewScope && wantScope !== curViewScope)
      || (wantEmail && curViewEmail && wantEmail !== curViewEmail)
      || (expScope && curViewScope && expScope !== curViewScope)
      || (expEmail && curViewEmail && expEmail !== curViewEmail)
      || (wantScope && expScope && wantScope !== expScope)
      || (wantEmail && expEmail && wantEmail !== expEmail)
    );
    if (currentAccountMismatch) {
      return { view: currentView, usedFallbackSnapshot: false, reason: 'account_mismatch' };
    }

    const effectiveAccountScopeKey = accountScopeKey || expectedAccountScopeKey || curViewScopeRaw;
    const effectiveAccountEmail = accountEmail || expectedAccountEmail || curViewEmailRaw;

    const identityVerified = !(
      opts.identityVerified === false
      || currentView?.identityVerified === false
      || curFreshness === 'unverified_identity'
    );
    const accountSwitched = Boolean(
      opts.accountSwitched === true
      || currentView?.accountSwitched === true
    );

    const currentUsable = identityVerified && isQuotaSnapshotUsable(currentView, {
      accountScopeKey: effectiveAccountScopeKey,
      accountEmail: effectiveAccountEmail
    });
    if (currentUsable) {
      return { view: currentView, usedFallbackSnapshot: false, reason: 'current_valid' };
    }

    const fallbackContext = {
      accountSwitched,
      accountIdentityMismatch: explicitAccountMismatch,
      identityVerified,
      prevAccountScopeKey,
      prevAccountEmail,
      expectedAccountScopeKey,
      expectedAccountEmail
    };
    const fallbackUsable = isQuotaSnapshotUsable(lastValidView, {
      accountScopeKey: effectiveAccountScopeKey,
      accountEmail: effectiveAccountEmail
    }) && isFallbackAccountIdentityCompatible(
      lastValidView,
      effectiveAccountScopeKey,
      effectiveAccountEmail,
      fallbackContext
    );
    if (fallbackUsable) {
      const mergedView = {
        ...lastValidView,
        syncState: (curSyncState === 'error' || Boolean(currentView?.lastError))
          ? 'stale'
          : (lastValidView.syncState || 'ok'),
        _fallbackFromLastValid: true
      };
      return { view: mergedView, usedFallbackSnapshot: true, reason: 'fallback_last_valid' };
    }

    return { view: currentView, usedFallbackSnapshot: false, reason: 'no_valid_snapshot' };
  }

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

  function computeDailyDeltaPercent(todayTotal, yesterdayBaseline) {
    const today = toFiniteNonNeg(todayTotal);
    const yest = toPositive(yesterdayBaseline);
    if (today === null || yest === null) return null;
    return Math.round(((today - yest) / yest) * 1000) / 10;
  }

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

  function computeEstimatedCostUsd(usage = {}, pricing = null) {
    if (!pricing || typeof pricing !== 'object') return null;
    const pIn = toFiniteNonNeg(pricing.input);
    const pOut = toFiniteNonNeg(pricing.output);
    if (pIn === null || pOut === null) return null;
    const pCache = toFiniteNonNeg(pricing.cache) ?? pIn;
    const pWrite = toFiniteNonNeg(pricing.write) ?? pIn;

    const norm = normalizeCacheTokenRecord(usage);
    const out = firstFiniteNonNeg(
      usage.outputTokens,
      usage.output_tokens,
      usage.output,
      usage.completion_tokens,
      usage.completionTokens,
      usage.candidatesTokenCount,
      usage.candidates_token_count
    ) ?? 0;
    const freshIn = norm.freshInputTokens ?? 0;
    const cacheRead = norm.cacheReadTokens ?? 0;
    const cacheWrite = norm.cacheWriteTokens ?? 0;

    const usd = (freshIn * pIn + cacheRead * pCache + cacheWrite * pWrite + out * pOut) / 1e6;
    return Number.isFinite(usd) ? Number(usd.toFixed(6)) : null;
  }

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
    resolveSessionContextTokens,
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
    isFallbackAccountIdentityCompatible,
    resolveQuotaSnapshotWithFallback,
    computeDistanceToCompaction,
    computeDailyDeltaPercent,
    computeGenerationSpeed,
    computeEstimatedCostUsd
  };
});
