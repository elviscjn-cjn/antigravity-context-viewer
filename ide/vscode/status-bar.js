'use strict';

const { t, resolveVscodeLang } = require('./i18n');

function formatCompactTokens(value) {
  if (value === null || value === undefined || value === '') return '--';
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return '--';
  if (n >= 1000000) {
    const m = n / 1000000;
    return `${m >= 10 ? m.toFixed(0) : m.toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (n >= 1000) {
    const k = n / 1000;
    return `${k >= 100 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(Math.round(n));
}

function toFiniteNumberOrNull(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function formatStatusBarState(summary, config = {}) {
  const lang = resolveVscodeLang(config?.lang || 'en');
  const rawThreshold = toFiniteNumberOrNull(config?.lowQuotaThresholdPct);
  const threshold = rawThreshold !== null ? rawThreshold : 20;

  if (!summary || !summary.connected) {
    return {
      text: `$(pulse) AGY: ${t(lang, 'status.disconnected')}`,
      tooltip: t(lang, 'status.disconnectedTooltip'),
      isWarning: false
    };
  }

  const usedTokens = toFiniteNumberOrNull(summary.usedTokens);
  const limitTokens = toFiniteNumberOrNull(summary.limitTokens);
  const rawUsagePct = toFiniteNumberOrNull(summary.usagePct);
  const usagePct = rawUsagePct !== null ? Math.round(rawUsagePct) : null;
  const lowestQuotaPct = toFiniteNumberOrNull(summary.lowestQuotaPct);

  const usedText = usedTokens !== null ? formatCompactTokens(usedTokens) : '--';
  let ctxText;
  if (usagePct !== null) {
    ctxText = `${usedText} (${usagePct}%)`;
  } else if (usedTokens !== null) {
    ctxText = usedText;
  } else if (summary.noWorkspaceFolder) {
    ctxText = t(lang, 'status.noFolder');
  } else if (summary.workspaceUnmatched) {
    ctxText = t(lang, 'status.noWorkspaceSession');
  } else {
    ctxText = '--';
  }

  const rawQuota = typeof summary.quotaSummary === 'string' ? summary.quotaSummary.trim() : '';
  const quotaText = (rawQuota && rawQuota !== '未知' && rawQuota.toLowerCase() !== 'unknown')
    ? rawQuota
    : t(lang, 'status.unknown');

  const syncState = typeof summary.syncState === 'string' ? summary.syncState.trim().toLowerCase() : '';
  const dataFreshness = typeof summary.dataFreshness === 'string' ? summary.dataFreshness.trim().toLowerCase() : '';

  let freshnessKind = null;
  if (
    syncState === 'mismatch'
    || syncState === 'account_mismatch'
    || dataFreshness === 'account_mismatch'
    || dataFreshness === 'unverified_identity'
  ) {
    freshnessKind = 'mismatch';
  } else if (
    syncState === 'stale'
    || dataFreshness === 'stale_discarded'
    || dataFreshness === 'error_fallback'
  ) {
    freshnessKind = 'stale';
  } else if (
    syncState === 'cached'
    || dataFreshness === 'backoff_cached'
    || dataFreshness === 'collector_ttl_cache'
    || dataFreshness === 'auto_quota_gated_cache'
    || dataFreshness === 'host_cache_fallback'
  ) {
    freshnessKind = 'cached';
  } else if (syncState === 'error') {
    freshnessKind = 'error';
  }

  let quotaDisplay = quotaText;
  let freshnessTooltipLine = null;
  if (freshnessKind === 'mismatch') {
    quotaDisplay = t(lang, 'status.quotaMismatchTag');
    freshnessTooltipLine = t(lang, 'status.quotaFreshnessMismatch');
  } else if (freshnessKind === 'stale') {
    quotaDisplay = `${quotaText} [${t(lang, 'status.quotaStaleTag')}]`;
    freshnessTooltipLine = t(lang, 'status.quotaFreshnessStale');
  } else if (freshnessKind === 'cached') {
    quotaDisplay = `${quotaText} [${t(lang, 'status.quotaCachedTag')}]`;
    freshnessTooltipLine = dataFreshness === 'backoff_cached'
      ? t(lang, 'status.quotaFreshnessBackoffCached')
      : t(lang, 'status.quotaFreshnessCached');
  } else if (freshnessKind === 'error') {
    quotaDisplay = `${quotaText} [${t(lang, 'status.quotaErrorTag')}]`;
    freshnessTooltipLine = t(lang, 'status.quotaFreshnessError');
  }

  const lowQuota = Boolean(
    freshnessKind !== 'mismatch'
    && (
      summary.lowQuotaWarning
      || (threshold > 0 && lowestQuotaPct !== null && lowestQuotaPct <= threshold)
    )
  );
  const highContext = Boolean(usagePct !== null && usagePct >= 85);
  const isWarning = lowQuota || highContext || Boolean(freshnessKind);

  const icon = isWarning ? '$(warning)' : '$(pulse)';
  const text = `${icon} AGY: ${ctxText} · ${quotaDisplay}`;

  const appName = t(lang, 'app.name');
  const verSuffix = summary.backendVersion ? ` (${summary.backendVersion})` : '';
  const planTierName = typeof summary.planTierSummary === 'string'
    ? summary.planTierSummary.trim()
    : (summary.planTierSummary?.tierName || '');
  const lines = [
    `${appName}${verSuffix}`,
    summary.sessionTitle
      ? `${t(lang, 'status.session')}: ${summary.sessionTitle}`
      : (summary.noWorkspaceFolder
          ? `${t(lang, 'status.session')}: ${t(lang, 'status.noFolder')}`
          : (summary.workspaceUnmatched
              ? `${t(lang, 'status.session')}: ${t(lang, 'status.noWorkspaceSession')}`
              : null)),
    summary.modelLabel || summary.model
      ? `${t(lang, 'status.model')}: ${summary.modelLabel || summary.model}`
      : null,
    limitTokens !== null
      ? `${t(lang, 'status.context')}: ${formatCompactTokens(usedTokens)} / ${formatCompactTokens(limitTokens)} (${usagePct ?? '--'}%)`
      : `${t(lang, 'status.context')}: ${usedText} (${t(lang, 'status.limitUnknown')})`,
    planTierName ? `${t(lang, 'status.plan')}: ${planTierName}` : null,
    freshnessTooltipLine
  ].filter(Boolean);

  if (freshnessKind !== 'mismatch' && Array.isArray(summary.pools) && summary.pools.length > 0) {
    lines.push(t(lang, 'status.poolsHeader'));
    for (const pool of summary.pools) {
      const title = pool.title || pool.poolKey || 'Pool';
      const buckets = Array.isArray(pool.buckets) ? pool.buckets.filter(Boolean) : [];
      if (buckets.length > 0) {
        const bucketParts = buckets.map(b => {
          const win = b.windowShort || b.windowKey || '';
          const pct = (b.percentText && b.percentText !== '未知')
            ? b.percentText
            : (b.remainingFraction != null && Number.isFinite(Number(b.remainingFraction))
                ? `${Math.round(Number(b.remainingFraction) * 100)}%`
                : '--');
          const cd = b.countdownText ? ` · ${t(lang, 'status.reset')} ${b.countdownText}` : '';
          return `${win ? `${win} ` : ''}${pct}${cd}`;
        });
        lines.push(`  - ${title}: ${bucketParts.join(' | ')}`);
      } else {
        const cd = pool.countdownText ? ` · ${t(lang, 'status.reset')} ${pool.countdownText}` : '';
        const win = pool.windowShort ? ` [${pool.windowShort}]` : '';
        lines.push(`  - ${title}: ${pool.percentText || '--'}${win}${cd}`);
      }
    }
  }

  lines.push(t(lang, 'status.clickOpen'));

  return {
    text,
    tooltip: lines.join('\n'),
    isWarning
  };
}

const statusBarCommitCache = new WeakMap();

function normalizeThemeColorId(value) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && typeof value.id === 'string') return value.id;
  return String(value);
}

function normalizeTooltipValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && typeof value.value === 'string') return value.value;
  return String(value);
}

function computeStatusBarSignature(payload) {
  const text = String(payload?.text ?? '');
  const tooltip = normalizeTooltipValue(payload?.tooltip);
  const color = normalizeThemeColorId(payload?.color);
  const backgroundColor = normalizeThemeColorId(payload?.backgroundColor);
  return `${text}\u0000${tooltip}\u0000${color}\u0000${backgroundColor}`;
}

function applyStatusBarState(statusBarItem, state, options = {}) {
  if (!statusBarItem || typeof statusBarItem !== 'object') {
    return { updated: false, visibilityChanged: false, visible: false, signature: null };
  }
  const prev = statusBarCommitCache.get(statusBarItem) || null;
  const visible = options.visible !== false;

  if (!visible) {
    if (prev && prev.visible === false) {
      return { updated: false, visibilityChanged: false, visible: false, signature: prev.signature };
    }
    if (typeof statusBarItem.hide === 'function') {
      statusBarItem.hide();
    }
    statusBarCommitCache.set(statusBarItem, {
      signature: prev ? prev.signature : null,
      text: prev ? prev.text : undefined,
      tooltipKey: prev ? prev.tooltipKey : undefined,
      colorKey: prev ? prev.colorKey : '',
      bgKey: prev ? prev.bgKey : '',
      visible: false
    });
    return { updated: false, visibilityChanged: true, visible: false, signature: prev ? prev.signature : null };
  }

  const ThemeColorCtor = options.ThemeColor || null;
  const nextText = String(state?.text ?? '');
  const nextTooltip = state?.tooltip ?? '';
  const nextTooltipKey = normalizeTooltipValue(nextTooltip);

  const hasExplicitColor = Boolean(state && Object.prototype.hasOwnProperty.call(state, 'color'));
  const nextColor = hasExplicitColor ? state.color : undefined;
  const nextColorKey = normalizeThemeColorId(nextColor);

  const hasExplicitBg = Boolean(state && Object.prototype.hasOwnProperty.call(state, 'backgroundColor'));
  let nextBgValue = undefined;
  let nextBgKey = '';
  if (hasExplicitBg) {
    nextBgValue = state.backgroundColor;
    nextBgKey = normalizeThemeColorId(nextBgValue);
  } else if (state?.isWarning && ThemeColorCtor) {
    nextBgKey = 'statusBarItem.warningBackground';
    nextBgValue = new ThemeColorCtor(nextBgKey);
  } else {
    nextBgKey = '';
    nextBgValue = undefined;
  }

  const nextSignature = `${nextText}\u0000${nextTooltipKey}\u0000${nextColorKey}\u0000${nextBgKey}`;

  if (prev && prev.signature === nextSignature) {
    if (!hasExplicitBg && !state?.isWarning && statusBarItem.backgroundColor !== undefined) {
      statusBarItem.backgroundColor = undefined;
    }
    let visibilityChanged = false;
    if (prev.visible !== true) {
      if (typeof statusBarItem.show === 'function') {
        statusBarItem.show();
      }
      prev.visible = true;
      visibilityChanged = true;
    }
    return { updated: false, visibilityChanged, visible: true, signature: nextSignature };
  }

  if (!prev || prev.text !== nextText) {
    statusBarItem.text = nextText;
  }
  if (!prev || prev.tooltipKey !== nextTooltipKey) {
    statusBarItem.tooltip = nextTooltip;
  }
  if ((hasExplicitColor && (!prev || prev.colorKey !== nextColorKey)) || (prev && prev.colorKey !== nextColorKey)) {
    statusBarItem.color = nextColor;
  }
  if (!hasExplicitBg && !state?.isWarning) {
    statusBarItem.backgroundColor = undefined;
  } else if (hasExplicitBg || ThemeColorCtor) {
    if (!prev || prev.bgKey !== nextBgKey) {
      statusBarItem.backgroundColor = nextBgValue;
    }
  }

  let visibilityChanged = false;
  if (!prev || prev.visible !== true) {
    if (typeof statusBarItem.show === 'function') {
      statusBarItem.show();
    }
    visibilityChanged = true;
  }

  statusBarCommitCache.set(statusBarItem, {
    signature: nextSignature,
    text: nextText,
    tooltipKey: nextTooltipKey,
    colorKey: nextColorKey,
    bgKey: nextBgKey,
    visible: true
  });

  return { updated: true, visibilityChanged, visible: true, signature: nextSignature };
}

function resetStatusBarCommitCache(statusBarItem) {
  if (statusBarItem && typeof statusBarItem === 'object') {
    statusBarCommitCache.delete(statusBarItem);
  }
}

module.exports = {
  formatCompactTokens,
  formatStatusBarState,
  normalizeThemeColorId,
  computeStatusBarSignature,
  applyStatusBarState,
  resetStatusBarCommitCache
};
