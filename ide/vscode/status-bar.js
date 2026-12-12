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
  const threshold = Number.isFinite(Number(config?.lowQuotaThresholdPct))
    ? Number(config.lowQuotaThresholdPct)
    : 20;

  if (!summary || !summary.connected) {
    return {
      text: `$(pulse) AGY: ${t(lang, 'status.disconnected')}`,
      tooltip: t(lang, 'status.disconnectedTooltip'),
      isWarning: false
    };
  }

  const usedTokens = toFiniteNumberOrNull(summary.usedTokens);
  const limitTokens = toFiniteNumberOrNull(summary.limitTokens);
  const usagePct = toFiniteNumberOrNull(summary.usagePct);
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

  const lowQuota = Boolean(
    summary.lowQuotaWarning
    || (lowestQuotaPct !== null && lowestQuotaPct <= threshold)
  );
  const highContext = Boolean(usagePct !== null && usagePct >= 85);
  const isWarning = lowQuota || highContext;

  const icon = isWarning ? '$(warning)' : '$(pulse)';
  const text = `${icon} AGY: ${ctxText} · ${quotaText}`;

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
    planTierName ? `${t(lang, 'status.plan')}: ${planTierName}` : null
  ].filter(Boolean);

  if (Array.isArray(summary.pools) && summary.pools.length > 0) {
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

module.exports = {
  formatCompactTokens,
  formatStatusBarState
};
