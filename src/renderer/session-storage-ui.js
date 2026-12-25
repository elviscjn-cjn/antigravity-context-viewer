(function (rootScope) {
  'use strict';

  const STYLE_ID = 'ag-session-storage-ui-styles';
  const SIDEBAR_ROW_SELECTOR = '[data-testid="conversation-row-sidebar"]';
  const SIDEBAR_BADGE_ATTR = 'data-ag-session-storage-badge';
  const SIDEBAR_BADGE_THEME_ATTR = 'data-ag-storage-theme';
  const SIDEBAR_ROW_MOUNT_ATTR = 'data-ag-has-storage-badge';
  const TOPBAR_WRAP_ID = 'ag-topbar-storage-wrap';
  const TOPBAR_PILL_ID = 'ag-topbar-storage-pill';
  const TOPBAR_POPOVER_ID = 'ag-topbar-storage-popover';
  const CLEANUP_MODAL_ID = 'ag-storage-cleanup-modal';
  const DRAFTS_CHANGED_EVENT = 'ag:composer-drafts-changed';
  const DRAFTS_WILL_RECLAIM_EVENT = 'ag:composer-drafts-will-reclaim';
  const COMPOSER_DRAFTS_LOCAL_CACHE_KEY = 'ag_composer_drafts_cache_v1';

  const KB_BYTES = 1024;
  const MB_BYTES = 1024 * 1024;
  const GB_BYTES = 1024 * 1024 * 1024;
  const LARGE_SESSION_WARN_BYTES = 50 * MB_BYTES;
  const HEAVY_MEDIA_RATIO_THRESHOLD = 0.60;
  const HEAVY_MEDIA_MIN_BYTES = 10 * MB_BYTES;
  const MODERATE_TOTAL_BYTES = 150 * MB_BYTES;
  const BLOATED_TOTAL_BYTES = 500 * MB_BYTES;
  const MODERATE_RECLAIM_BYTES = 15 * MB_BYTES;
  const BLOATED_RECLAIM_BYTES = 80 * MB_BYTES;
  const MAX_KNOWN_TITLES = 1000;
  const MUTATION_SYNC_DEBOUNCE_MS = 120;
  const PASSIVE_REFRESH_COOLDOWN_MS = 30000;

  const VALID_SORT_KEYS = new Set(['total', 'media', 'reclaimable']);
  const VALID_CATEGORY_FILTERS = Object.freeze({
    transcript: 'transcriptBytes',
    media: 'mediaBytes',
    temp: 'tempSystemBytes',
    artifact: 'artifactOtherBytes'
  });

  const SVG_ICONS = Object.freeze({
    drive: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="22" y1="12" x2="2" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" y1="16" x2="6.01" y2="16"/><line x1="10" y1="16" x2="10.01" y2="16"/></svg>',
    lock: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    cleanup: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    undo: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
    pulse: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 20 9 4 6 12 2 12"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    filter: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>',
    draft: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>'
  });

  function formatTemplate(str, vars) {
    if (!vars || typeof vars !== 'object') return String(str || '');
    return String(str || '').replace(/\{(\w+)\}/g, (_, key) => (
      vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : `{${key}}`
    ));
  }

  function resolvePhrase(zhText, enText, localeHint, externalTr) {
    if (typeof externalTr === 'function') {
      try {
        const hit = externalTr(zhText);
        if (typeof hit === 'string' && hit && hit !== zhText) return hit;
      } catch { }
    }
    if (rootScope && typeof rootScope.__AG_TR__ === 'function') {
      try {
        const hit = rootScope.__AG_TR__(zhText);
        if (typeof hit === 'string' && hit) return hit;
      } catch { }
    }
    const normTag = String(localeHint || 'zh-CN').trim().toLowerCase();
    return normTag.startsWith('zh') ? zhText : enText;
  }

  function buildStorageUiCopy(localeHint, externalTr) {
    const __AG_TR__ = (zh, en) => resolvePhrase(zh, en, localeHint, externalTr);
    return {
      pillAria: __AG_TR__('当前会话本地磁盘占用 {size}', 'Current session local storage {size}'),
      popoverTitle: __AG_TR__('当前会话磁盘占用明细', 'Session Disk Usage Breakdown'),
      filesCount: __AG_TR__('{count} 个文件', '{count} files'),
      catTranscript: __AG_TR__('对话记录', 'Transcripts'),
      catMedia: __AG_TR__('附件图片视频', 'Media & Attachments'),
      catTemp: __AG_TR__('系统临时日志', 'System Temp Logs'),
      catArtifact: __AG_TR__('产物与其他', 'Artifacts & Others'),
      protectedTag: __AG_TR__('受保护', 'Protected'),
      reclaimableTag: __AG_TR__('可回收 {size}', 'Reclaimable {size}'),
      openCenterBtn: __AG_TR__('打开存储清理中心', 'Open Storage Cleanup Center'),
      modalTitle: __AG_TR__('存储清理中心', 'Storage Cleanup Center'),
      modalSubtitle: __AG_TR__('按四分类统计全部本地会话磁盘空间，仅回收过期临时日志与草稿，保留全部核心对话记录与产物', 'Inspect local disk usage across all sessions and safely reclaim expired temp logs & scratch files while keeping all transcripts and artifacts'),
      closeAria: __AG_TR__('关闭存储清理中心', 'Close Storage Cleanup Center'),
      overviewTotalLabel: __AG_TR__('本地全部会话总占用', 'Total Session Storage'),
      overviewSessionCount: __AG_TR__('共 {count} 个会话 · {files} 个文件', '{count} sessions · {files} files'),
      overviewReclaimLabel: __AG_TR__('可安全无损回收的临时空间', 'Safely Reclaimable Temp Space'),
      overviewReclaimHint: __AG_TR__('过期截断命令输出与 scratch 草稿', 'Expired command spill logs & scratch files'),
      overviewProtectedLabel: __AG_TR__('核心对话与产物保护空间', 'Protected Core & Artifacts'),
      overviewProtectedHint: __AG_TR__('对话账本、媒体附件与产物文档均受保护', 'Transcripts, media attachments, and artifacts stay untouched'),
      rankHeading: __AG_TR__('会话存储排行榜', 'Session Storage Leaderboard'),
      sortByTotal: __AG_TR__('按总占用', 'Total Size'),
      sortByMedia: __AG_TR__('按附件大小', 'Media Size'),
      sortByReclaimable: __AG_TR__('按可回收大小', 'Reclaimable'),
      searchPlaceholder: __AG_TR__('搜索会话标题或 ID...', 'Filter by session title or ID...'),
      selectAllReclaimable: __AG_TR__('全选可回收会话', 'Select all reclaimable'),
      deselectAll: __AG_TR__('取消全选', 'Clear selection'),
      rowMediaMeta: __AG_TR__('附件 {size}', 'Media {size}'),
      rowReclaimMeta: __AG_TR__('可回收 {size}', 'Reclaimable {size}'),
      rowCleanMeta: __AG_TR__('无临时缓存可清理', 'No temp cache to clean'),
      emptySessions: __AG_TR__('暂无匹配的本地会话存储记录', 'No matching local session storage records'),
      selectedSummary: __AG_TR__('已勾选 {count} 个会话 · 预计可安全释放 {size}', '{count} selected · Estimated {size} reclaimable'),
      reclaimActionBtn: __AG_TR__('安全回收选中会话的临时缓存（保留全部对话与产物，自动备份可撤销）', 'Safely Reclaim Temp Cache of Selected Sessions (Keeps Transcripts & Artifacts, Undoable Backup)'),
      reclaimingBusy: __AG_TR__('正在备份至回收保险箱并释放临时缓存...', 'Backing up to vault and reclaiming temp cache...'),
      reclaimDoneMsg: __AG_TR__('已安全释放 {size}（{files} 个临时文件），核心对话与产物完整保留', 'Safely reclaimed {size} ({files} temp files); all transcripts and artifacts preserved'),
      reclaimZeroMsg: __AG_TR__('所选会话当前没有符合过期条件的临时缓存文件', 'No expired temp cache files matched in selected sessions'),
      reclaimErrorMsg: __AG_TR__('清理未完成：{reason}', 'Cleanup did not finish: {reason}'),
      undoRestoreBtn: __AG_TR__('撤销并还原备份', 'Undo & Restore Backup'),
      restoringBusy: __AG_TR__('正在校验哈希并原位还原备份文件...', 'Verifying SHA-256 and restoring backup files...'),
      restoreDoneMsg: __AG_TR__('已从备份保险箱原位还原 {size}（{files} 个文件）', 'Restored {size} ({files} files) from backup vault'),
      restoreErrorMsg: __AG_TR__('还原未完成：{reason}', 'Restore did not finish: {reason}'),
      largeWarnTip: __AG_TR__('该会话磁盘占用超过 50 MB（{size}）', 'Session storage exceeds 50 MB ({size})'),
      healthBarLabel: __AG_TR__('空间健康快诊', 'Storage Health Quick-Advisor'),
      healthGradeHealthy: __AG_TR__('清爽健康', 'Healthy'),
      healthGradeModerate: __AG_TR__('轻度膨胀', 'Moderate'),
      healthGradeBloated: __AG_TR__('空间膨胀', 'Bloated'),
      healthDiagMetrics: __AG_TR__('巨型 {huge} 个 · 重度附件 {media} 个 · 可回收 {reclaim}', '{huge} huge · {media} media-heavy · {reclaim} reclaimable'),
      healthTopPrefix: __AG_TR__('前排大户: {items}', 'Top sessions: {items}'),
      filterHugeChip: __AG_TR__('仅看巨型会话 (>50MB)', 'Huge Only (>50MB)'),
      filterHugeChipWithCount: __AG_TR__('仅看巨型会话 (>50MB) · {count}', 'Huge Only (>50MB) · {count}'),
      copyHealthBtn: __AG_TR__('复制体检摘要', 'Copy Health Summary'),
      copiedHealthBtn: __AG_TR__('已复制体检摘要', 'Copied Summary'),
      copiedHealthFeedback: __AG_TR__('已复制 Markdown 空间体检摘要（{count} 个会话，总占用 {size}）', 'Copied Markdown storage health summary ({count} sessions, {size} total)'),
      heavyMediaTag: __AG_TR__('重度附件 {pct}%', 'Heavy Media {pct}%'),
      emptyHugeSessions: __AG_TR__('当前没有超过 50 MB 的巨型会话', 'No huge sessions over 50 MB found'),
      mdTitle: __AG_TR__('# 会话存储与空间膨胀体检摘要', '# Session Storage & Bloat Health Summary'),
      mdGradeLine: __AG_TR__('- 健康分级: {grade} ({score}/100)', '- Health Grade: {grade} ({score}/100)'),
      mdTotalLine: __AG_TR__('- 本地会话总占用: {size}（{count} 个会话，{files} 个文件）', '- Total Disk Usage: {size} ({count} sessions, {files} files)'),
      mdReclaimLine: __AG_TR__('- 可无损回收临时日志: {size}（{sessions} 个会话）', '- Safely Reclaimable Temp Space: {size} ({sessions} sessions)'),
      mdHugeLine: __AG_TR__('- 巨型会话 (>50MB): {count} 个（合计 {size}）', '- Huge Sessions (>50MB): {count} ({size} total)'),
      mdHeavyMediaLine: __AG_TR__('- 重度附件会话 (>=60% & >=10MB): {count} 个（附件合计 {size}）', '- Media-Heavy Sessions (>=60% & >=10MB): {count} ({size} media)'),
      mdTopHeading: __AG_TR__('## Top 3 空间占用会话', '## Top 3 Largest Sessions'),
      mdTopItem: __AG_TR__('- #{rank} {title}: {total}（附件 {media}，可回收 {reclaim}）', '- #{rank} {title}: {total} (Media {media}, Reclaimable {reclaim})'),
      copySessionSummaryTip: __AG_TR__('复制当前会话磁盘占用摘要', 'Copy current session storage summary'),
      copiedSessionSummaryTip: __AG_TR__('已复制当前会话占用摘要', 'Copied session storage summary'),
      popoverDraftRow: __AG_TR__('输入框草稿备份', 'Composer Draft Backup'),
      popoverDraftVal: __AG_TR__('{size}', '{size}'),
      popoverDraftValWithFiles: __AG_TR__('{files} 附件 · {size}', '{files} files · {size}'),
      popoverClearDraftBtn: __AG_TR__('清理备份', 'Clear Draft'),
      popoverClearingDraftBtn: __AG_TR__('清理中...', 'Clearing...'),
      pluginDraftsLabel: __AG_TR__('输入框备份', 'Composer Drafts'),
      pluginDraftsSummaryWithOrphans: __AG_TR__('{count} 条（{size}，含 {files} 个附件；失效孤儿 {orphans} 条 {orphanSize}）', '{count} drafts ({size}, {files} files; {orphans} orphans {orphanSize})'),
      pluginDraftsSummaryWithOrphansNoFiles: __AG_TR__('{count} 条（{size}；失效孤儿 {orphans} 条 {orphanSize}）', '{count} drafts ({size}; {orphans} orphans {orphanSize})'),
      pluginDraftsSummaryClean: __AG_TR__('{count} 条（{size}，含 {files} 个附件）', '{count} drafts ({size}, {files} files)'),
      pluginDraftsSummaryTextOnly: __AG_TR__('{count} 条（{size}）', '{count} drafts ({size})'),
      pluginDraftsSummaryEmpty: __AG_TR__('暂无输入框备份', 'No backed-up drafts'),
      pluginDraftsUnavailable: __AG_TR__('自选草稿目录当前不可用', 'Custom draft folder unavailable'),
      pluginDraftsCustomTag: __AG_TR__('自选目录', 'Custom folder'),
      clearCurrentDraftBtn: __AG_TR__('清理当前会话草稿 ({size})', 'Clear Current Draft ({size})'),
      clearCurrentDraftEmptyBtn: __AG_TR__('当前会话无草稿', 'No Current Draft'),
      pruneOrphanDraftsBtn: __AG_TR__('清理孤儿草稿 ({count})', 'Prune Orphan Drafts ({count})'),
      pruneOrphanDraftsEmptyBtn: __AG_TR__('无孤儿草稿', 'No Orphan Drafts'),
      clearAllDraftsBtn: __AG_TR__('清空全部草稿', 'Clear All Drafts'),
      clearAllDraftsConfirmBtn: __AG_TR__('再次点击确认清空', 'Click Again to Clear'),
      reclaimDraftsBusy: __AG_TR__('正在清理输入框备份并释放磁盘空间...', 'Cleaning composer draft backups and freeing disk space...'),
      reclaimCurrentDraftDoneMsg: __AG_TR__('已释放当前会话输入框备份（{size}），已自动备份可一键还原', 'Reclaimed current session draft backup ({size}); undoable backup saved'),
      reclaimCurrentDraftDirectDoneMsg: __AG_TR__('已直接释放当前会话输入框备份（{size}，含大体积内容已跳过保险箱）', 'Directly freed current session draft backup ({size}; large backup skipped vault)'),
      reclaimSessionDraftDoneMsg: __AG_TR__('已释放该会话输入框备份（{size}），已自动备份可一键还原', 'Reclaimed session draft backup ({size}); undoable backup saved'),
      reclaimSessionDraftDirectDoneMsg: __AG_TR__('已直接释放该会话输入框备份（{size}，含大体积内容已跳过保险箱）', 'Directly freed session draft backup ({size}; large backup skipped vault)'),
      reclaimOrphanDraftsDoneMsg: __AG_TR__('已清理 {count} 条失效孤儿草稿（释放 {size}），已自动备份可一键还原', 'Pruned {count} orphan drafts ({size} reclaimed); undoable backup saved'),
      reclaimOrphanDraftsDirectDoneMsg: __AG_TR__('已直接清理 {count} 条失效孤儿草稿（释放 {size}）', 'Directly pruned {count} orphan drafts ({size} reclaimed)'),
      reclaimAllDraftsDoneMsg: __AG_TR__('已清空全部 {count} 条输入框草稿（释放 {size}），已自动备份可一键还原', 'Cleared all {count} composer drafts ({size} reclaimed); undoable backup saved'),
      reclaimAllDraftsDirectDoneMsg: __AG_TR__('已直接清空全部 {count} 条输入框草稿（释放 {size}）', 'Directly cleared all {count} composer drafts ({size} reclaimed)'),
      reclaimDraftsZeroMsg: __AG_TR__('当前没有需要清理的输入框备份', 'No composer draft backups needed cleanup'),
      restoreDraftsDoneMsg: __AG_TR__('已从备份保险箱还原 {count} 条输入框草稿（{size}）', 'Restored {count} composer drafts ({size}) from backup vault'),
      rowDraftPill: __AG_TR__('草稿 {size}', 'Draft {size}'),
      rowDraftPillWithFiles: __AG_TR__('草稿 {size} · {files} 附件', 'Draft {size} · {files} files'),
      rowClearDraftBtn: __AG_TR__('清草稿', 'Clear Draft'),
      sessionSwitchedAbortMsg: __AG_TR__('检测到活跃会话已切换，已取消本次清理并刷新为当前会话', 'Active session switched; cleanup cancelled and refreshed to current session'),
      currentDraftTargetTitle: __AG_TR__('仅清理当前会话（{target}）的输入框草稿备份', 'Clear backed-up composer draft for current session ({target}) only'),
      newChatTargetLabel: __AG_TR__('新建对话', 'New Chat')
    };
  }

  function trimTrailingZero(numStr) {
    return String(numStr).replace(/\.0$/, '');
  }

  function formatCompactBytes(bytes, options = {}) {
    const fullUnit = Boolean(options && options.fullUnit === true);
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) {
      return fullUnit ? '0 B' : '0B';
    }
    if (n < KB_BYTES) {
      const b = Math.round(n);
      return fullUnit ? `${b} B` : `${b}B`;
    }
    if (n < MB_BYTES) {
      const kb = n / KB_BYTES;
      if (fullUnit) {
        const val = kb < 100 ? trimTrailingZero(kb.toFixed(1)) : String(Math.round(kb));
        return `${val} KB`;
      }
      const val = kb < 10 ? trimTrailingZero(kb.toFixed(1)) : String(Math.round(kb));
      return `${val}K`;
    }
    if (n < GB_BYTES) {
      const mb = n / MB_BYTES;
      if (fullUnit) {
        return `${mb.toFixed(1)} MB`;
      }
      const val = mb < 100 ? trimTrailingZero(mb.toFixed(1)) : String(Math.round(mb));
      return `${val}M`;
    }
    const gb = n / GB_BYTES;
    if (fullUnit) {
      return `${gb.toFixed(2)} GB`;
    }
    return `${trimTrailingZero(gb.toFixed(1))}G`;
  }

  function formatFullBytes(bytes) {
    return formatCompactBytes(bytes, { fullUnit: true });
  }

  function computeCategoryPercentages(stats = {}) {
    const transcript = Math.max(0, Number(stats.transcriptBytes) || 0);
    const media = Math.max(0, Number(stats.mediaBytes) || 0);
    const temp = Math.max(0, Number(stats.tempSystemBytes) || 0);
    const artifact = Math.max(0, Number(stats.artifactOtherBytes) || 0);
    const sum = transcript + media + temp + artifact;
    if (sum <= 0) {
      return { transcriptPct: 0, mediaPct: 0, tempPct: 0, artifactPct: 0 };
    }
    return {
      transcriptPct: Number(((transcript / sum) * 100).toFixed(1)),
      mediaPct: Number(((media / sum) * 100).toFixed(1)),
      tempPct: Number(((temp / sum) * 100).toFixed(1)),
      artifactPct: Number(((artifact / sum) * 100).toFixed(1))
    };
  }

  function sortCleanupSessions(sessions, sortBy = 'total', query = '', filterOptions = {}) {
    const key = VALID_SORT_KEYS.has(sortBy) ? sortBy : 'total';
    const q = String(query || '').trim().toLowerCase();
    const onlyHuge = Boolean(filterOptions && filterOptions.onlyHuge === true);
    const catField = VALID_CATEGORY_FILTERS[String(filterOptions?.categoryFilter || '')] || '';
    const hugeThreshold = Number.isFinite(Number(filterOptions?.hugeThresholdBytes)) && Number(filterOptions.hugeThresholdBytes) > 0
      ? Number(filterOptions.hugeThresholdBytes)
      : LARGE_SESSION_WARN_BYTES;

    let filtered = Array.isArray(sessions) ? sessions.slice() : [];
    if (onlyHuge) {
      filtered = filtered.filter((s) => (Number(s?.totalBytes) || 0) >= hugeThreshold);
    }
    if (catField) {
      filtered = filtered.filter((s) => (Number(s?.[catField]) || 0) > 0);
    }
    if (q) {
      filtered = filtered.filter((s) => {
        const cid = String(s?.conversationId || '').toLowerCase();
        const title = String(s?.title || '').toLowerCase();
        return cid.includes(q) || title.includes(q);
      });
    }

    filtered.sort((a, b) => {
      if (key === 'media') {
        const diff = (Number(b.mediaBytes) || 0) - (Number(a.mediaBytes) || 0);
        if (diff !== 0) return diff;
      } else if (key === 'reclaimable') {
        const diff = (Number(b.reclaimableBytes) || 0) - (Number(a.reclaimableBytes) || 0);
        if (diff !== 0) return diff;
      }
      const totalDiff = (Number(b.totalBytes) || 0) - (Number(a.totalBytes) || 0);
      if (totalDiff !== 0) return totalDiff;
      return String(a.conversationId || '').localeCompare(String(b.conversationId || ''));
    });

    return filtered;
  }

  function isHeavyMediaSession(sess) {
    const total = Math.max(0, Number(sess?.totalBytes) || 0);
    const media = Math.max(0, Number(sess?.mediaBytes) || 0);
    if (total <= 0 || media < HEAVY_MEDIA_MIN_BYTES) return false;
    return (media / total) >= HEAVY_MEDIA_RATIO_THRESHOLD;
  }

  function buildFrontendHealthReport(snapshot = {}, options = {}) {
    const copy = options.copy || buildStorageUiCopy(options.lang || 'zh-CN', options.tr);
    const sessions = Array.isArray(snapshot?.sessions) ? snapshot.sessions : [];
    const hugeThreshold = Number.isFinite(Number(options.hugeSessionThresholdBytes)) && Number(options.hugeSessionThresholdBytes) > 0
      ? Number(options.hugeSessionThresholdBytes)
      : LARGE_SESSION_WARN_BYTES;

    let sumTotal = 0;
    let sumReclaim = 0;
    let sumFiles = 0;
    for (const s of sessions) {
      sumTotal += Math.max(0, Number(s?.totalBytes) || 0);
      sumReclaim += Math.max(0, Number(s?.reclaimableBytes) || 0);
      sumFiles += Math.max(0, Number(s?.fileCount) || 0);
    }
    const incomingTotals = snapshot?.totals && typeof snapshot.totals === 'object' ? snapshot.totals : null;
    const totalBytes = incomingTotals && Number.isFinite(Number(incomingTotals.totalBytes))
      ? Math.max(0, Number(incomingTotals.totalBytes))
      : sumTotal;
    const reclaimableBytes = incomingTotals && Number.isFinite(Number(incomingTotals.reclaimableBytes))
      ? Math.max(0, Number(incomingTotals.reclaimableBytes))
      : sumReclaim;
    const fileCount = incomingTotals && Number.isFinite(Number(incomingTotals.fileCount))
      ? Math.max(0, Number(incomingTotals.fileCount))
      : sumFiles;

    const byTotal = sessions
      .slice()
      .sort((a, b) => ((Number(b?.totalBytes) || 0) - (Number(a?.totalBytes) || 0)) || String(a?.conversationId || '').localeCompare(String(b?.conversationId || '')));

    const topSessions = byTotal.filter((s) => (Number(s?.totalBytes) || 0) > 0).slice(0, 3);
    const hugeSessions = byTotal.filter((s) => (Number(s?.totalBytes) || 0) >= hugeThreshold);
    const topHugeSessions = hugeSessions.slice(0, 3);
    const hugeSessionsTotalBytes = hugeSessions.reduce((acc, s) => acc + (Number(s?.totalBytes) || 0), 0);

    const heavyMediaSessions = sessions
      .filter((s) => isHeavyMediaSession(s))
      .sort((a, b) => ((Number(b?.mediaBytes) || 0) - (Number(a?.mediaBytes) || 0)));
    const heavyMediaTotalBytes = heavyMediaSessions.reduce((acc, s) => acc + (Number(s?.mediaBytes) || 0), 0);
    const reclaimableSessions = sessions.filter((s) => (Number(s?.reclaimableBytes) || 0) > 0);

    const maxSingle = Number(byTotal[0]?.totalBytes) || 0;
    let grade = 'healthy';
    if (
      totalBytes >= BLOATED_TOTAL_BYTES
      || reclaimableBytes >= BLOATED_RECLAIM_BYTES
      || hugeSessions.length >= 3
      || maxSingle >= hugeThreshold * 4
      || (hugeSessions.length >= 1 && reclaimableBytes >= MODERATE_RECLAIM_BYTES && totalBytes >= MODERATE_TOTAL_BYTES)
    ) {
      grade = 'bloated';
    } else if (
      totalBytes >= MODERATE_TOTAL_BYTES
      || reclaimableBytes >= MODERATE_RECLAIM_BYTES
      || hugeSessions.length >= 1
      || heavyMediaSessions.length >= 1
    ) {
      grade = 'moderate';
    }

    let penalty = 0;
    if (totalBytes > 0) penalty += Math.min(30, Math.round((totalBytes / BLOATED_TOTAL_BYTES) * 28));
    if (reclaimableBytes > 0) penalty += Math.min(28, Math.round((reclaimableBytes / BLOATED_RECLAIM_BYTES) * 26));
    penalty += Math.min(24, hugeSessions.length * 8);
    penalty += Math.min(18, heavyMediaSessions.length * 6);
    let score = Math.max(10, Math.min(100, 100 - penalty));
    if (grade === 'healthy' && score < 82) score = 85;
    if (grade === 'moderate' && (score >= 85 || score < 50)) score = Math.max(55, Math.min(82, score));
    if (grade === 'bloated' && score >= 55) score = Math.min(52, score);

    const gradeLabel = grade === 'bloated'
      ? copy.healthGradeBloated
      : (grade === 'moderate' ? copy.healthGradeModerate : copy.healthGradeHealthy);

    const mdLines = [
      copy.mdTitle,
      '',
      formatTemplate(copy.mdGradeLine, { grade: `${gradeLabel} (${grade})`, score }),
      formatTemplate(copy.mdTotalLine, { size: formatFullBytes(totalBytes), count: sessions.length, files: fileCount }),
      formatTemplate(copy.mdReclaimLine, { size: formatFullBytes(reclaimableBytes), sessions: reclaimableSessions.length }),
      formatTemplate(copy.mdHugeLine, { count: hugeSessions.length, size: formatFullBytes(hugeSessionsTotalBytes) }),
      formatTemplate(copy.mdHeavyMediaLine, { count: heavyMediaSessions.length, size: formatFullBytes(heavyMediaTotalBytes) })
    ];
    if (topSessions.length > 0) {
      mdLines.push('');
      mdLines.push(copy.mdTopHeading);
      topSessions.forEach((s, idx) => {
        const title = String(s.title || s.conversationId || '');
        mdLines.push(formatTemplate(copy.mdTopItem, {
          rank: idx + 1,
          title,
          total: formatFullBytes(s.totalBytes),
          media: formatFullBytes(s.mediaBytes),
          reclaim: formatFullBytes(s.reclaimableBytes)
        }));
      });
    }

    return {
      grade,
      gradeLabel,
      score,
      totalBytes,
      reclaimableBytes,
      reclaimableSessionCount: reclaimableSessions.length,
      hugeSessions,
      topHugeSessions,
      hugeSessionCount: hugeSessions.length,
      hugeSessionsTotalBytes,
      heavyMediaSessions,
      heavyMediaSessionCount: heavyMediaSessions.length,
      heavyMediaTotalBytes,
      topSessions,
      markdownSummary: mdLines.join('\n')
    };
  }

  function buildSessionStorageCss() {
    return `
      /* === 1. 左侧会话列表极简轻量存储微标 === */
      span[${SIDEBAR_BADGE_ATTR}="true"] {
        --ag-sb-storage-fg: rgba(161, 161, 170, 0.72);
        --ag-sb-storage-warn-fg: #fbbf24;
        --ag-sb-storage-warn-bg: rgba(245, 158, 11, 0.13);
        --ag-sb-storage-warn-border: rgba(245, 158, 11, 0.26);
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        flex-shrink: 0;
        margin-inline-start: 6px;
        padding: 1px 4px;
        border-radius: 4px;
        border: 1px solid transparent;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 10px;
        font-weight: 400;
        line-height: 1.35;
        letter-spacing: -0.01em;
        font-variant-numeric: tabular-nums;
        color: var(--ag-sb-storage-fg);
        background: transparent;
        white-space: nowrap;
        pointer-events: none;
        user-select: none;
        opacity: 1;
        transform: translate3d(0, 0, 0);
        will-change: transform, opacity;
        transition:
          opacity 130ms ease,
          transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      html.light span[${SIDEBAR_BADGE_ATTR}="true"],
      html[data-theme="light"] span[${SIDEBAR_BADGE_ATTR}="true"],
      span[${SIDEBAR_BADGE_ATTR}="true"][${SIDEBAR_BADGE_THEME_ATTR}="light"] {
        --ag-sb-storage-fg: rgba(100, 116, 139, 0.78);
        --ag-sb-storage-warn-fg: #b45309;
        --ag-sb-storage-warn-bg: rgba(217, 119, 6, 0.10);
        --ag-sb-storage-warn-border: rgba(217, 119, 6, 0.24);
      }
      span[${SIDEBAR_BADGE_ATTR}="true"][data-storage-warn="amber"] {
        color: var(--ag-sb-storage-warn-fg);
        background: var(--ag-sb-storage-warn-bg);
        border-color: var(--ag-sb-storage-warn-border);
      }
      /* 悬停或键盘聚焦会话行时平滑退让给行内归档/置顶/菜单按钮，不挤压长标题 */
      ${SIDEBAR_ROW_SELECTOR}:hover span[${SIDEBAR_BADGE_ATTR}="true"],
      ${SIDEBAR_ROW_SELECTOR}:focus-within span[${SIDEBAR_BADGE_ATTR}="true"] {
        opacity: 0;
        transform: translate3d(6px, 0, 0);
        width: 0;
        padding-inline: 0;
        margin-inline: 0;
        border-width: 0;
        overflow: hidden;
      }

      /* === 2. 顶栏完整磁盘占用胶囊 + 脱离顶栏裁剪的视口自适应悬浮四分类明细卡 === */
      #${TOPBAR_WRAP_ID},
      #${TOPBAR_POPOVER_ID} {
        --ag-st-bg: rgba(24, 25, 30, 0.97);
        --ag-st-pill-bg: rgba(255, 255, 255, 0.045);
        --ag-st-pill-hover: rgba(255, 255, 255, 0.09);
        --ag-st-border: rgba(255, 255, 255, 0.12);
        --ag-st-fg: #f4f4f6;
        --ag-st-muted: #a1a1aa;
        --ag-st-shadow: 0 18px 44px rgba(0, 0, 0, 0.50);
        --ag-st-accent: var(--ag-host-accent, #3b82f6);
        --ag-st-cat-transcript: #3b82f6;
        --ag-st-cat-media: #0ea5e9;
        --ag-st-cat-temp: #f59e0b;
        --ag-st-cat-artifact: #10b981;
        --ag-st-warn-fg: #fbbf24;
        --ag-st-warn-bg: rgba(245, 158, 11, 0.13);
        --ag-st-warn-border: rgba(245, 158, 11, 0.30);
      }
      #${TOPBAR_WRAP_ID}[data-theme="light"],
      #${TOPBAR_POPOVER_ID}[data-theme="light"] {
        --ag-st-bg: rgba(255, 255, 255, 0.98);
        --ag-st-pill-bg: rgba(15, 23, 42, 0.04);
        --ag-st-pill-hover: rgba(15, 23, 42, 0.08);
        --ag-st-border: rgba(15, 23, 42, 0.11);
        --ag-st-fg: #18181b;
        --ag-st-muted: #64748b;
        --ag-st-shadow: 0 16px 38px rgba(15, 23, 42, 0.15);
        --ag-st-warn-fg: #b45309;
        --ag-st-warn-bg: rgba(217, 119, 6, 0.10);
        --ag-st-warn-border: rgba(217, 119, 6, 0.26);
      }
      #${TOPBAR_WRAP_ID} {
        position: relative;
        display: inline-flex;
        align-items: center;
        flex-shrink: 0;
        margin: 0 6px 0 4px;
        -webkit-app-region: no-drag !important;
      }
      #${TOPBAR_PILL_ID} {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 24px;
        padding: 0 8px;
        border-radius: 999px;
        border: 1px solid var(--ag-st-border);
        background: var(--ag-st-pill-bg);
        color: var(--ag-st-muted);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 450;
        font-variant-numeric: tabular-nums;
        line-height: 1;
        white-space: nowrap;
        cursor: pointer;
        outline: none;
        transition:
          background-color 140ms ease,
          color 140ms ease,
          border-color 140ms ease,
          transform 120ms ease;
      }
      #${TOPBAR_PILL_ID}:hover,
      #${TOPBAR_PILL_ID}:focus-visible {
        background: var(--ag-st-pill-hover);
        color: var(--ag-st-fg);
      }
      #${TOPBAR_PILL_ID}:focus-visible {
        outline: 2px solid var(--ag-st-accent);
        outline-offset: 2px;
      }
      #${TOPBAR_PILL_ID}:active {
        transform: scale(0.97);
      }
      #${TOPBAR_PILL_ID}[data-storage-warn="amber"] {
        color: var(--ag-st-warn-fg);
        background: var(--ag-st-warn-bg);
        border-color: var(--ag-st-warn-border);
      }
      #${TOPBAR_POPOVER_ID} {
        position: fixed;
        top: 42px;
        right: 148px;
        z-index: 2147483636;
        width: min(300px, calc(100vw - 24px));
        padding: 12px 13px;
        border-radius: 12px;
        border: 1px solid var(--ag-st-border);
        background: var(--ag-st-bg);
        color: var(--ag-st-fg);
        box-shadow: var(--ag-st-shadow);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        font-family: var(--ag-host-font-family, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
        opacity: 0;
        pointer-events: none;
        transform: translate3d(0, -6px, 0) scale(0.98);
        transform-origin: top right;
        will-change: transform, opacity;
        -webkit-app-region: no-drag !important;
        transition:
          opacity 140ms ease,
          transform 160ms cubic-bezier(0.2, 0.9, 0.25, 1);
      }
      #${TOPBAR_POPOVER_ID}[data-open="true"] {
        opacity: 1;
        pointer-events: auto;
        transform: translate3d(0, 0, 0) scale(1);
      }
      .ag-st-pop-head-right {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .ag-st-pop-copy-btn {
        appearance: none;
        width: 22px;
        height: 22px;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 6px;
        border: 1px solid var(--ag-st-border);
        background: transparent;
        color: var(--ag-st-muted);
        cursor: pointer;
        transition: opacity 120ms ease, transform 120ms ease;
      }
      .ag-st-pop-copy-btn:hover {
        color: var(--ag-st-fg);
        background: var(--ag-st-pill-hover);
      }
      .ag-st-pop-copy-btn:focus-visible {
        outline: 2px solid var(--ag-st-accent);
        outline-offset: 2px;
      }
      .ag-st-pop-copy-btn:active {
        transform: scale(0.97);
      }
      .ag-st-pop-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 9px;
        min-width: 0;
      }
      .ag-st-pop-title {
        font-size: 12px;
        font-weight: 500;
        color: var(--ag-st-fg);
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-st-pop-total {
        font-size: 12px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        color: var(--ag-st-fg);
      }
      .ag-st-seg-bar {
        display: flex;
        width: 100%;
        height: 7px;
        border-radius: 999px;
        overflow: hidden;
        background: rgba(128, 128, 128, 0.16);
        gap: 1.5px;
        margin-bottom: 10px;
      }
      .ag-st-seg-part {
        height: 100%;
        min-width: 3px;
        transition: width 180ms ease;
      }
      .ag-st-seg-part[data-cat="transcript"] { background: var(--ag-st-cat-transcript); }
      .ag-st-seg-part[data-cat="media"] { background: var(--ag-st-cat-media); }
      .ag-st-seg-part[data-cat="temp"] { background: var(--ag-st-cat-temp); }
      .ag-st-seg-part[data-cat="artifact"] { background: var(--ag-st-cat-artifact); }
      .ag-st-cat-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-bottom: 11px;
      }
      .ag-st-cat-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 11.5px;
        line-height: 1.35;
      }
      .ag-st-cat-left {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        color: var(--ag-st-muted);
      }
      .ag-st-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        flex-shrink: 0;
      }
      .ag-st-dot[data-cat="transcript"] { background: var(--ag-st-cat-transcript); }
      .ag-st-dot[data-cat="media"] { background: var(--ag-st-cat-media); }
      .ag-st-dot[data-cat="temp"] { background: var(--ag-st-cat-temp); }
      .ag-st-dot[data-cat="artifact"] { background: var(--ag-st-cat-artifact); }
      .ag-st-mini-tag {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 1px 5px;
        border-radius: 4px;
        font-size: 10px;
        background: rgba(128, 128, 128, 0.14);
        color: var(--ag-st-muted);
      }
      .ag-st-mini-tag[data-tone="amber"] {
        color: var(--ag-st-warn-fg);
        background: var(--ag-st-warn-bg);
      }
      .ag-st-cat-val {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        color: var(--ag-st-fg);
        flex-shrink: 0;
      }
      .ag-st-plugin-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding-top: 7px;
        margin-bottom: 10px;
        border-top: 1px dashed var(--ag-st-border);
        font-size: 11px;
        line-height: 1.35;
        color: var(--ag-st-muted);
      }
      .ag-st-plugin-row-left {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
      }
      .ag-st-plugin-row-right {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .ag-st-inline-clear-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 20px;
        padding: 0 7px;
        border-radius: 6px;
        border: 1px solid var(--ag-st-border);
        background: var(--ag-st-pill-bg);
        color: var(--ag-st-fg);
        font-family: inherit;
        font-size: 10.5px;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
        transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
      }
      .ag-st-inline-clear-btn:hover:not(:disabled),
      .ag-st-inline-clear-btn:focus-visible {
        background: var(--ag-st-warn-bg);
        border-color: var(--ag-st-warn-fg);
        color: var(--ag-st-warn-fg);
      }
      .ag-st-inline-clear-btn:focus-visible {
        outline: 2px solid var(--ag-st-accent);
        outline-offset: 1px;
      }
      .ag-st-inline-clear-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .ag-st-open-center-btn {
        appearance: none;
        width: 100%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 30px;
        padding: 0 10px;
        border-radius: 8px;
        border: 1px solid var(--ag-st-border);
        background: var(--ag-st-pill-bg);
        color: var(--ag-st-fg);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
      }
      .ag-st-open-center-btn:hover,
      .ag-st-open-center-btn:focus-visible {
        background: var(--ag-st-pill-hover);
        border-color: var(--ag-st-accent);
      }
      .ag-st-open-center-btn:focus-visible {
        outline: 2px solid var(--ag-st-accent);
        outline-offset: 2px;
      }
      .ag-st-open-center-btn:active {
        transform: scale(0.97);
      }

      /* === 3. 存储清理中心模态抽屉 (Storage Cleanup Center) === */
      #${CLEANUP_MODAL_ID} {
        --ag-scc-bg: #18191e;
        --ag-scc-surface: #202229;
        --ag-scc-surface-hover: #272a33;
        --ag-scc-border: rgba(255, 255, 255, 0.10);
        --ag-scc-fg: #f4f4f6;
        --ag-scc-muted: #a1a1aa;
        --ag-scc-accent: var(--ag-host-accent, #3b82f6);
        --ag-scc-accent-fg: #ffffff;
        --ag-scc-amber-fg: #fbbf24;
        --ag-scc-amber-bg: rgba(245, 158, 11, 0.13);
        --ag-scc-ok-fg: #34d399;
        --ag-scc-ok-bg: rgba(16, 185, 129, 0.13);
        --ag-scc-cat-transcript: #3b82f6;
        --ag-scc-cat-media: #0ea5e9;
        --ag-scc-cat-temp: #f59e0b;
        --ag-scc-cat-artifact: #10b981;
        position: fixed;
        inset: 0;
        z-index: 2147483645;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 18px;
        background: rgba(0, 0, 0, 0.52);
        backdrop-filter: blur(4px);
        -webkit-backdrop-filter: blur(4px);
        -webkit-app-region: no-drag;
        font-family: var(--ag-host-font-family, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
      }
      #${CLEANUP_MODAL_ID}[data-theme="light"] {
        --ag-scc-bg: #ffffff;
        --ag-scc-surface: #f8fafc;
        --ag-scc-surface-hover: #f1f5f9;
        --ag-scc-border: rgba(15, 23, 42, 0.11);
        --ag-scc-fg: #18181b;
        --ag-scc-muted: #64748b;
        --ag-scc-amber-fg: #b45309;
        --ag-scc-amber-bg: rgba(217, 119, 6, 0.10);
        --ag-scc-ok-fg: #047857;
        --ag-scc-ok-bg: rgba(16, 185, 129, 0.10);
      }
      #${CLEANUP_MODAL_ID} * {
        box-sizing: border-box;
      }
      .ag-scc-drawer {
        width: min(708px, 100%);
        max-height: min(86vh, 760px);
        display: flex;
        flex-direction: column;
        border-radius: 16px;
        border: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-bg);
        color: var(--ag-scc-fg);
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
        overflow: hidden;
        transform: translate3d(0, 0, 0);
      }
      .ag-scc-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        padding: 16px 18px 13px;
        border-bottom: 1px solid var(--ag-scc-border);
        min-width: 0;
      }
      .ag-scc-title-wrap {
        min-width: 0;
        flex: 1 1 auto;
      }
      .ag-scc-title-row {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 15px;
        font-weight: 500;
        color: var(--ag-scc-fg);
        min-width: 0;
      }
      .ag-scc-title-row > span {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-scc-subtitle {
        margin-top: 4px;
        font-size: 12px;
        line-height: 1.45;
        color: var(--ag-scc-muted);
        word-break: break-word;
      }
      .ag-scc-close-btn {
        appearance: none;
        width: 28px;
        height: 28px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 7px;
        border: 0;
        background: transparent;
        color: var(--ag-scc-muted);
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 120ms ease, color 120ms ease, transform 120ms ease;
      }
      .ag-scc-close-btn:hover {
        background: var(--ag-scc-surface-hover);
        color: var(--ag-scc-fg);
      }
      .ag-scc-close-btn:focus-visible {
        outline: 2px solid var(--ag-scc-accent);
        outline-offset: 2px;
      }
      .ag-scc-close-btn:active {
        transform: scale(0.97);
      }
      .ag-scc-overview {
        padding: 14px 18px;
        border-bottom: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-surface);
      }
      .ag-scc-kpi-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px;
        margin-bottom: 12px;
      }
      .ag-scc-kpi-card {
        min-width: 0;
        padding: 10px 10px;
        border-radius: 10px;
        border: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-bg);
      }
      .ag-scc-kpi-label {
        font-size: 11px;
        color: var(--ag-scc-muted);
        margin-bottom: 4px;
      }
      .ag-scc-kpi-val {
        font-size: 17px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        color: var(--ag-scc-fg);
      }
      .ag-scc-kpi-val[data-tone="amber"] {
        color: var(--ag-scc-amber-fg);
      }
      .ag-scc-kpi-sub {
        margin-top: 3px;
        font-size: 10.5px;
        line-height: 1.4;
        text-wrap: pretty;
        color: var(--ag-scc-muted);
      }
      .ag-scc-legend {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        margin-top: 8px;
        font-size: 11px;
        color: var(--ag-scc-muted);
      }
      .ag-scc-legend-item {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 2px 7px;
        border-radius: 999px;
        border: 1px solid transparent;
        background: transparent;
        color: inherit;
        font: inherit;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
        transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 120ms ease;
      }
      .ag-scc-legend-item:hover {
        background: var(--ag-scc-surface-hover);
        color: var(--ag-scc-fg);
      }
      .ag-scc-legend-item[aria-pressed="true"] {
        background: var(--ag-scc-surface-hover);
        border-color: var(--ag-scc-accent);
        color: var(--ag-scc-fg);
      }
      .ag-scc-legend-item:focus-visible {
        outline: 2px solid var(--ag-scc-accent);
        outline-offset: 2px;
      }
      .ag-scc-legend-item:active {
        transform: scale(0.97);
      }
      .ag-scc-toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 11px 18px;
        border-bottom: 1px solid var(--ag-scc-border);
        min-width: 0;
      }
      .ag-scc-toolbar-right {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 1 1 200px;
        justify-content: flex-end;
      }
      .ag-scc-sort-group {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
        padding: 2px;
        border-radius: 8px;
        background: var(--ag-scc-surface);
        border: 1px solid var(--ag-scc-border);
        max-width: 100%;
      }
      .ag-scc-sort-btn {
        appearance: none;
        padding: 4px 9px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--ag-scc-muted);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 450;
        cursor: pointer;
        transition: background-color 120ms ease, color 120ms ease, transform 120ms ease;
      }
      .ag-scc-sort-btn:hover {
        color: var(--ag-scc-fg);
        background: var(--ag-scc-surface-hover);
      }
      .ag-scc-sort-btn:focus-visible {
        outline: 2px solid var(--ag-scc-accent);
        outline-offset: 2px;
      }
      .ag-scc-sort-btn:active {
        transform: scale(0.97);
      }
      .ag-scc-sort-btn[data-active="true"] {
        background: var(--ag-scc-bg);
        color: var(--ag-scc-fg);
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.14);
      }
      .ag-scc-search-box {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 28px;
        padding: 0 9px;
        border-radius: 8px;
        border: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-surface);
        color: var(--ag-scc-muted);
        min-width: 0;
        flex: 1 1 150px;
        max-width: 100%;
      }
      .ag-scc-search-box:focus-within {
        outline: none;
        box-shadow: none;
        border-color: var(--ag-scc-border);
      }
      .ag-scc-search-input {
        border: 0;
        outline: none;
        box-shadow: none;
        background: transparent;
        color: var(--ag-scc-fg);
        font-family: inherit;
        font-size: 11.5px;
        width: 100%;
      }
      .ag-scc-search-input:focus,
      .ag-scc-search-input:focus-visible {
        border: 0;
        outline: none;
        box-shadow: none;
      }
      .ag-scc-health-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
        padding: 9px 18px;
        border-bottom: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-bg);
      }
      .ag-scc-health-left {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 7px;
        min-width: 0;
        flex: 1 1 280px;
      }
      .ag-scc-health-title {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        font-weight: 500;
        color: var(--ag-scc-fg);
        white-space: nowrap;
      }
      .ag-scc-health-badge {
        display: inline-flex;
        align-items: center;
        padding: 1.5px 7px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        color: var(--ag-scc-ok-fg);
        background: var(--ag-scc-ok-bg);
      }
      .ag-scc-health-badge[data-grade="moderate"] {
        color: var(--ag-scc-amber-fg);
        background: var(--ag-scc-amber-bg);
      }
      .ag-scc-health-badge[data-grade="bloated"] {
        color: #f87171;
        background: rgba(239, 68, 68, 0.14);
      }
      #${CLEANUP_MODAL_ID}[data-theme="light"] .ag-scc-health-badge[data-grade="bloated"] {
        color: #b91c1c;
        background: rgba(220, 38, 38, 0.11);
      }
      .ag-scc-health-meta {
        font-size: 11px;
        font-weight: 400;
        font-variant-numeric: tabular-nums;
        color: var(--ag-scc-muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 100%;
      }
      .ag-scc-health-actions {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .ag-scc-chip-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 25px;
        padding: 0 9px;
        border-radius: 999px;
        border: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-surface);
        color: var(--ag-scc-muted);
        font-family: inherit;
        font-size: 11px;
        font-weight: 450;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        cursor: pointer;
        outline: none;
        transform: translate3d(0, 0, 0);
        transition: transform 120ms ease, opacity 120ms ease;
      }
      .ag-scc-chip-btn:hover {
        color: var(--ag-scc-fg);
        background: var(--ag-scc-surface-hover);
      }
      .ag-scc-chip-btn:focus-visible {
        outline: 2px solid var(--ag-scc-accent);
        outline-offset: 2px;
      }
      .ag-scc-chip-btn:active {
        transform: translate3d(0, 0, 0) scale(0.97);
      }
      .ag-scc-chip-btn[data-active="true"] {
        color: var(--ag-scc-amber-fg);
        background: var(--ag-scc-amber-bg);
        border-color: rgba(245, 158, 11, 0.34);
      }
      .ag-scc-chip-btn[data-copied="true"] {
        color: var(--ag-scc-ok-fg);
        background: var(--ag-scc-ok-bg);
      }
      .ag-scc-chip-btn[data-tone="danger"]:hover:not(:disabled) {
        color: #f87171;
        border-color: rgba(239, 68, 68, 0.36);
        background: rgba(239, 68, 68, 0.11);
      }
      #${CLEANUP_MODAL_ID}[data-theme="light"] .ag-scc-chip-btn[data-tone="danger"]:hover:not(:disabled) {
        color: #b91c1c;
        border-color: rgba(220, 38, 38, 0.32);
        background: rgba(220, 38, 38, 0.08);
      }
      .ag-scc-chip-btn[data-armed="true"] {
        color: #f87171;
        background: rgba(239, 68, 68, 0.16);
        border-color: rgba(239, 68, 68, 0.55);
        font-weight: 500;
      }
      #${CLEANUP_MODAL_ID}[data-theme="light"] .ag-scc-chip-btn[data-armed="true"] {
        color: #b91c1c;
        background: rgba(220, 38, 38, 0.12);
        border-color: rgba(220, 38, 38, 0.45);
      }
      .ag-scc-chip-btn:disabled {
        opacity: 0.48;
        cursor: not-allowed;
        transform: none;
      }
      .ag-scc-plugin-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
        padding: 8px 18px;
        border-bottom: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-surface);
      }
      .ag-scc-plugin-left {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 7px;
        min-width: 0;
        flex: 1 1 260px;
      }
      .ag-scc-plugin-title {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        font-weight: 500;
        color: var(--ag-scc-fg);
        white-space: nowrap;
      }
      .ag-scc-plugin-meta {
        font-size: 11px;
        font-weight: 400;
        font-variant-numeric: tabular-nums;
        color: var(--ag-scc-muted);
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 100%;
      }
      .ag-scc-plugin-actions {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .ag-scc-heavy-media-pill {
        display: inline-flex;
        align-items: center;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 450;
        font-variant-numeric: tabular-nums;
        color: var(--ag-scc-cat-media);
        background: rgba(14, 165, 233, 0.13);
        margin-inline-start: 6px;
      }
      .ag-scc-draft-pill {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 450;
        font-variant-numeric: tabular-nums;
        color: var(--ag-scc-accent);
        background: rgba(56, 189, 248, 0.14);
        margin-inline-start: 6px;
      }
      .ag-scc-row-right-meta {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .ag-scc-row-draft-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 20px;
        padding: 0 7px;
        border-radius: 6px;
        border: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-surface);
        color: var(--ag-scc-fg);
        font-family: inherit;
        font-size: 10.5px;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
        transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
      }
      .ag-scc-row-draft-btn:hover:not(:disabled),
      .ag-scc-row-draft-btn:focus-visible {
        border-color: var(--ag-scc-warn-fg);
        color: var(--ag-scc-warn-fg);
        background: var(--ag-scc-warn-bg);
      }
      .ag-scc-row-draft-btn:disabled {
        opacity: 0.48;
        cursor: not-allowed;
      }
      .ag-scc-select-btn {
        appearance: none;
        height: 28px;
        padding: 0 9px;
        border-radius: 7px;
        border: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-surface);
        color: var(--ag-scc-fg);
        font-family: inherit;
        font-size: 11.5px;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        transition: background-color 120ms ease, border-color 120ms ease, transform 120ms ease;
      }
      .ag-scc-select-btn:hover {
        background: var(--ag-scc-surface-hover);
        border-color: var(--ag-scc-accent);
      }
      .ag-scc-select-btn:focus-visible {
        outline: 2px solid var(--ag-scc-accent);
        outline-offset: 2px;
      }
      .ag-scc-select-btn:active {
        transform: scale(0.97);
      }
      .ag-scc-list {
        flex: 1 1 auto;
        overflow-y: auto;
        padding: 8px 18px;
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-height: 160px;
      }
      .ag-scc-row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 9px 11px;
        border-radius: 10px;
        border: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-surface);
        transition: background-color 120ms ease;
      }
      .ag-scc-row:hover {
        background: var(--ag-scc-surface-hover);
      }
      .ag-scc-row-checkbox {
        appearance: none;
        -webkit-appearance: none;
        width: 16px;
        height: 16px;
        margin: 0;
        padding: 0;
        border-radius: 5px;
        border: 1.5px solid rgba(161, 161, 170, 0.58);
        background: transparent;
        flex-shrink: 0;
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition:
          background-color 140ms ease,
          border-color 140ms ease,
          transform 130ms cubic-bezier(0.22, 1, 0.36, 1),
          opacity 140ms ease;
      }
      #${CLEANUP_MODAL_ID}[data-theme="light"] .ag-scc-row-checkbox {
        border-color: rgba(100, 116, 139, 0.52);
        background: #ffffff;
      }
      .ag-scc-row-checkbox::after {
        content: "";
        position: absolute;
        left: 50%;
        top: 45%;
        width: 4.5px;
        height: 8.5px;
        border-right: 2px solid var(--ag-scc-accent-fg, #ffffff);
        border-bottom: 2px solid var(--ag-scc-accent-fg, #ffffff);
        opacity: 0;
        transform: translate(-50%, -50%) rotate(42deg) scale(0.55);
        transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease;
      }
      .ag-scc-row-checkbox:hover:not(:disabled) {
        border-color: var(--ag-scc-accent);
        background: color-mix(in srgb, var(--ag-scc-accent) 10%, transparent);
      }
      #${CLEANUP_MODAL_ID}[data-theme="light"] .ag-scc-row-checkbox:hover:not(:disabled) {
        border-color: var(--ag-scc-accent);
        background: color-mix(in srgb, var(--ag-scc-accent) 9%, #ffffff);
      }
      .ag-scc-row-checkbox:active:not(:disabled) {
        transform: scale(0.95);
      }
      .ag-scc-row-checkbox:checked,
      #${CLEANUP_MODAL_ID}[data-theme="light"] .ag-scc-row-checkbox:checked {
        background: var(--ag-scc-accent);
        border-color: var(--ag-scc-accent);
      }
      .ag-scc-row-checkbox:checked:hover:not(:disabled),
      #${CLEANUP_MODAL_ID}[data-theme="light"] .ag-scc-row-checkbox:checked:hover:not(:disabled) {
        background: var(--ag-scc-accent);
        border-color: var(--ag-scc-accent);
        opacity: 0.92;
      }
      .ag-scc-row-checkbox:checked::after {
        opacity: 1;
        transform: translate(-50%, -50%) rotate(42deg) scale(1);
      }
      .ag-scc-row-checkbox:focus-visible {
        outline: 2px solid var(--ag-scc-accent);
        outline-offset: 2px;
      }
      .ag-scc-row-checkbox:disabled {
        opacity: 0.38;
        cursor: not-allowed;
        border-color: rgba(161, 161, 170, 0.36);
        background: rgba(128, 128, 128, 0.08);
      }
      #${CLEANUP_MODAL_ID}[data-theme="light"] .ag-scc-row-checkbox:disabled {
        border-color: rgba(100, 116, 139, 0.32);
        background: rgba(15, 23, 42, 0.05);
      }
      .ag-scc-row-main {
        flex: 1 1 auto;
        min-width: 0;
      }
      .ag-scc-row-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 5px;
        min-width: 0;
      }
      .ag-scc-row-title {
        flex: 1 1 auto;
        min-width: 0;
        font-size: 12.5px;
        font-weight: 500;
        color: var(--ag-scc-fg);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-scc-row-size {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
        color: var(--ag-scc-fg);
        flex-shrink: 0;
      }
      .ag-scc-row-size[data-storage-warn="amber"] {
        color: var(--ag-scc-amber-fg);
      }
      .ag-scc-row-meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 4px 8px;
        margin-top: 5px;
        font-size: 11px;
        color: var(--ag-scc-muted);
        min-width: 0;
      }
      .ag-scc-row-meta > span:first-child {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ag-scc-reclaim-pill {
        display: inline-flex;
        align-items: center;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10.5px;
        font-variant-numeric: tabular-nums;
        color: var(--ag-scc-amber-fg);
        background: var(--ag-scc-amber-bg);
      }
      .ag-scc-empty {
        padding: 28px 12px;
        text-align: center;
        font-size: 12px;
        color: var(--ag-scc-muted);
      }
      .ag-scc-feedback {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 18px;
        font-size: 11.5px;
        border-top: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-ok-bg);
        color: var(--ag-scc-ok-fg);
      }
      .ag-scc-feedback[hidden] {
        display: none !important;
      }
      .ag-scc-undo-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 26px;
        padding: 0 9px;
        border-radius: 6px;
        border: 1px solid currentColor;
        background: transparent;
        color: inherit;
        font-family: inherit;
        font-size: 11px;
        font-weight: 500;
        cursor: pointer;
        flex-shrink: 0;
        transition: opacity 120ms ease, transform 120ms ease;
      }
      .ag-scc-undo-btn:hover {
        opacity: 0.85;
      }
      .ag-scc-undo-btn:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
      }
      .ag-scc-undo-btn:active {
        transform: scale(0.97);
      }
      .ag-scc-footer {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px 18px 15px;
        border-top: 1px solid var(--ag-scc-border);
        background: var(--ag-scc-bg);
      }
      .ag-scc-selected-info {
        font-size: 11.5px;
        color: var(--ag-scc-muted);
        font-variant-numeric: tabular-nums;
      }
      .ag-scc-primary-btn {
        appearance: none;
        width: 100%;
        min-height: 36px;
        padding: 7px 14px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        border-radius: 9px;
        border: 0;
        background: var(--ag-scc-accent);
        color: var(--ag-scc-accent-fg);
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        transition: opacity 120ms ease, transform 120ms ease;
      }
      .ag-scc-primary-btn:hover:not(:disabled) {
        opacity: 0.92;
      }
      .ag-scc-primary-btn:focus-visible {
        outline: 2px solid var(--ag-scc-accent);
        outline-offset: 2px;
      }
      .ag-scc-primary-btn:active:not(:disabled) {
        transform: scale(0.97);
      }
      .ag-scc-primary-btn:disabled {
        opacity: 0.48;
        cursor: not-allowed;
      }
      @media (max-width: 560px) {
        .ag-scc-kpi-grid {
          grid-template-columns: 1fr;
        }
        .ag-scc-toolbar-right {
          width: 100%;
          justify-content: stretch;
        }
        .ag-scc-feedback {
          flex-wrap: wrap;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        span[${SIDEBAR_BADGE_ATTR}="true"],
        #${TOPBAR_PILL_ID},
        #${TOPBAR_POPOVER_ID},
        .ag-st-seg-part,
        .ag-st-pop-copy-btn,
        .ag-st-open-center-btn,
        .ag-scc-close-btn,
        .ag-scc-legend-item,
        .ag-scc-sort-btn,
        .ag-scc-chip-btn,
        .ag-scc-select-btn,
        .ag-scc-row-checkbox,
        .ag-scc-row-checkbox::after,
        .ag-scc-undo-btn,
        .ag-scc-primary-btn {
          transition: none !important;
        }
        #${TOPBAR_PILL_ID}:active,
        .ag-st-pop-copy-btn:active,
        .ag-st-open-center-btn:active,
        .ag-scc-close-btn:active,
        .ag-scc-legend-item:active,
        .ag-scc-sort-btn:active,
        .ag-scc-chip-btn:active,
        .ag-scc-select-btn:active,
        .ag-scc-row-checkbox:active:not(:disabled),
        .ag-scc-undo-btn:active,
        .ag-scc-primary-btn:active {
          transform: none !important;
        }
      }
    `;
  }

  function extractRowConversationId(row) {
    if (!row || typeof row.getAttribute !== 'function') return '';
    const directAttrs = ['data-cascade-id', 'data-conversation-id', 'data-session-id', 'data-id'];
    for (const attr of directAttrs) {
      const val = String(row.getAttribute(attr) || '').trim();
      if (val) return val;
    }
    if (typeof row.querySelector === 'function') {
      const childWithId = row.querySelector('[data-cascade-id], [data-conversation-id], [data-session-id]');
      if (childWithId) {
        for (const attr of directAttrs) {
          const val = String(childWithId.getAttribute?.(attr) || '').trim();
          if (val) return val;
        }
      }
      const link = row.querySelector('a[href*="/c/"]');
      const href = String(link?.getAttribute?.('href') || '');
      const m = href.match(/\/c\/([a-zA-Z0-9_-]+)/);
      if (m) return m[1];
    }
    try {
      const keys = Object.keys(row);
      const fiberKey = keys.find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      if (fiberKey) {
        let cur = row[fiberKey];
        for (let d = 0; d < 12 && cur; d += 1, cur = cur.return) {
          const p = cur.memoizedProps || cur.pendingProps;
          const cand = p?.conversationId || p?.cascadeId || p?.sessionId || p?.conversation?.id || p?.item?.id || (typeof cur.key === 'string' && /^[0-9a-f-]{20,}$/i.test(cur.key) ? cur.key : '');
          if (typeof cand === 'string' && cand.trim()) return cand.trim();
        }
      }
    } catch { }
    return '';
  }

  function extractRowTitle(row, fallbackId = '') {
    if (!row) return fallbackId;
    if (typeof row.querySelector === 'function') {
      const titleEl = row.querySelector('span.truncate, [data-testid="conversation-title"], .conv-title');
      const txt = String(titleEl?.textContent || '').trim();
      if (txt) return txt;
    }
    const aria = String(row.getAttribute?.('aria-label') || '').trim();
    if (aria) return aria;
    return fallbackId;
  }

  function renderSegmentedBarParts(doc, container, stats) {
    if (!doc || !container) return;
    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }
    const pcts = computeCategoryPercentages(stats);
    const items = [
      ['transcript', pcts.transcriptPct, Number(stats?.transcriptBytes) || 0],
      ['media', pcts.mediaPct, Number(stats?.mediaBytes) || 0],
      ['temp', pcts.tempPct, Number(stats?.tempSystemBytes) || 0],
      ['artifact', pcts.artifactPct, Number(stats?.artifactOtherBytes) || 0]
    ];
    for (const [cat, pct, rawBytes] of items) {
      if (rawBytes <= 0) continue;
      const seg = doc.createElement('span');
      seg.className = 'ag-st-seg-part';
      seg.setAttribute('data-cat', cat);
      seg.style.width = `${Math.max(2, pct)}%`;
      container.appendChild(seg);
    }
  }

  function createSessionStorageUiController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);

    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';
    let activeConversationId = String(options.activeConversationId || '').trim();
    let showTopbarPill = options.showTopbarPill !== false;
    let showSidebarBadges = options.showSidebarBadges !== false;
    let hasFetchedStatsOnce = Boolean(options.initialSnapshot);
    let started = false;
    let disposed = false;

    let storageSnapshot = {
      totals: {
        totalBytes: 0,
        transcriptBytes: 0,
        mediaBytes: 0,
        tempSystemBytes: 0,
        artifactOtherBytes: 0,
        reclaimableBytes: 0,
        reclaimableFileCount: 0,
        fileCount: 0,
        sessionCount: 0
      },
      sessions: [],
      sessionById: {}
    };

    const knownTitlesById = new Map();
    function rememberKnownTitle(cid, title) {
      const k = String(cid || '').trim();
      const v = String(title || '').trim();
      if (!k || !v) return;
      if (knownTitlesById.has(k)) knownTitlesById.delete(k);
      knownTitlesById.set(k, v);
      while (knownTitlesById.size > MAX_KNOWN_TITLES) {
        const oldest = knownTitlesById.keys().next().value;
        if (oldest === undefined) break;
        knownTitlesById.delete(oldest);
      }
    }
    if (options.titlesById && typeof options.titlesById === 'object') {
      for (const [k, v] of Object.entries(options.titlesById)) {
        if (k && v) rememberKnownTitle(k, v);
      }
    }

    let topbarWrap = null;
    let topbarPill = null;
    let topbarPopover = null;
    let modalRoot = null;
    let modalRefs = null;
    let searchComposing = false;
    let keydownHandler = null;
    let popoverKeydownHandler = null;
    let docClickHandler = null;
    let visibilityChangeHandler = null;
    let routeChangeHandler = null;
    let externalDraftsSyncHandler = null;
    let lastRenderedTopbarSessionId = '';
    let observer = null;
    let mutationSyncTimer = null;
    let mutationSyncRaf = null;
    let pendingSidebarSync = false;
    let pendingTopbarSync = false;
    let dirtyWhileHidden = false;
    let dirtyHiddenSidebar = false;
    let dirtyHiddenTopbar = false;
    let refreshInFlightPromise = null;
    let statsRequestSeq = 0;
    let lastRefreshAtMs = 0;
    let cleanupReturnFocusEl = null;
    let popoverReturnFocusEl = null;

    const modalState = {
      sortBy: 'reclaimable',
      searchQuery: '',
      onlyHugeSessions: false,
      categoryFilter: '',
      copiedRecently: false,
      lastCopiedHealthMarkdown: '',
      selectedIds: new Set(),
      pendingAutoSelectOnFirstFetch: false,
      busy: false,
      popoverDraftBusy: false,
      clearDraftsArmed: false,
      renderedCurrentDraftSig: '',
      renderedCurrentDraftKind: '',
      lastTxId: '',
      feedbackText: '',
      feedbackTone: 'ok'
    };
    let copiedResetTimer = null;
    let clearDraftsArmTimer = null;

    function resetClearDraftsArm() {
      modalState.clearDraftsArmed = false;
      if (clearDraftsArmTimer) {
        clearTimeout(clearDraftsArmTimer);
        clearDraftsArmTimer = null;
      }
    }

    function purgeLocalComposerDraftCacheKeys(mode, scopeKeys = []) {
      try {
        const ls = win?.localStorage;
        if (!ls || typeof ls.getItem !== 'function') return;
        if (mode === 'all') {
          ls.removeItem?.(COMPOSER_DRAFTS_LOCAL_CACHE_KEY);
          return;
        }
        if (!Array.isArray(scopeKeys) || scopeKeys.length === 0) return;
        const raw = ls.getItem(COMPOSER_DRAFTS_LOCAL_CACHE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        const targetLower = new Set(scopeKeys.map((k) => String(k || '').trim().toLowerCase()).filter(Boolean));
        if (targetLower.size === 0) return;
        let mutated = false;
        const next = Object.create(null);
        for (const [k, v] of Object.entries(parsed)) {
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
          if (targetLower.has(k.toLowerCase())) {
            mutated = true;
            continue;
          }
          next[k] = v;
        }
        if (mutated) {
          if (Object.keys(next).length === 0) ls.removeItem?.(COMPOSER_DRAFTS_LOCAL_CACHE_KEY);
          else ls.setItem?.(COMPOSER_DRAFTS_LOCAL_CACHE_KEY, JSON.stringify(next));
        }
      } catch { }
    }

    function emitDraftsChanged(detailPayload = {}) {
      try {
        if (!win || typeof win.dispatchEvent !== 'function') return;
        const detail = { ...(detailPayload && typeof detailPayload === 'object' ? detailPayload : {}) };
        if (typeof win.CustomEvent === 'function') {
          win.dispatchEvent(new win.CustomEvent(DRAFTS_CHANGED_EVENT, { detail }));
        } else if (typeof CustomEvent === 'function') {
          win.dispatchEvent(new CustomEvent(DRAFTS_CHANGED_EVENT, { detail }));
        } else {
          win.dispatchEvent({ type: DRAFTS_CHANGED_EVENT, detail });
        }
      } catch { }
    }

    async function emitDraftsWillReclaimAndDrainAsync(detailPayload = {}) {
      const waiters = [];
      try {
        if (win && typeof win.dispatchEvent === 'function') {
          const detail = {
            ...(detailPayload && typeof detailPayload === 'object' ? detailPayload : {}),
            waiters
          };
          if (typeof win.CustomEvent === 'function') {
            win.dispatchEvent(new win.CustomEvent(DRAFTS_WILL_RECLAIM_EVENT, { detail }));
          } else if (typeof CustomEvent === 'function') {
            win.dispatchEvent(new CustomEvent(DRAFTS_WILL_RECLAIM_EVENT, { detail }));
          } else {
            win.dispatchEvent({ type: DRAFTS_WILL_RECLAIM_EVENT, detail });
          }
        }
      } catch { }
      if (waiters.length > 0) {
        let timerId = null;
        try {
          await Promise.race([
            Promise.allSettled(waiters),
            new Promise((resolve) => {
              timerId = setTimeout(resolve, 1200);
              timerId?.unref?.();
            })
          ]);
        } catch { } finally {
          if (timerId !== null) clearTimeout(timerId);
        }
      }
    }

    function resolveThemeNow() {
      if (typeof options.getTheme === 'function') {
        try { return options.getTheme() === 'light' ? 'light' : 'dark'; } catch { }
      }
      if (doc?.documentElement?.classList?.contains?.('light') || doc?.documentElement?.getAttribute?.('data-theme') === 'light') {
        return 'light';
      }
      return currentTheme;
    }

    function resolveLangNow() {
      if (typeof options.getLang === 'function') {
        try { return options.getLang() || currentLang; } catch { }
      }
      return currentLang;
    }

    function unwrapRouteParamValue(raw) {
      if (raw == null) return '';
      let val = String(raw).trim();
      for (let i = 0; i < 2; i += 1) {
        if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
          try {
            const parsed = JSON.parse(val);
            if (typeof parsed === 'string') {
              val = parsed.trim();
              continue;
            }
          } catch {
            break;
          }
        }
        break;
      }
      return val;
    }

    function extractFocusedParamFromSearch(searchSource) {
      if (searchSource == null) return '';
      if (typeof searchSource === 'string') {
        const str = searchSource.trim();
        if (!str) return '';
        try {
          const queryPart = str.startsWith('?') ? str.slice(1) : str;
          const params = new URLSearchParams(queryPart);
          return unwrapRouteParamValue(params.get('focused'));
        } catch {
          return '';
        }
      }
      if (typeof searchSource === 'object') {
        return unwrapRouteParamValue(searchSource.focused);
      }
      return '';
    }

    function extractQuerySegment(rawUrl) {
      const text = String(rawUrl || '');
      const qIdx = text.indexOf('?');
      if (qIdx < 0) return '';
      const hashIdx = text.indexOf('#', qIdx);
      return hashIdx >= 0 ? text.slice(qIdx, hashIdx) : text.slice(qIdx);
    }

    function getLiveRouterLocation(targetWin) {
      try {
        const router = targetWin?.__TSR_ROUTER__;
        if (!router || typeof router !== 'object') return null;
        const st = (router.state && typeof router.state === 'object') ? router.state : null;
        const candidates = [
          router.pendingBuiltLocation,
          st?.pendingBuiltLocation,
          st?.pendingLocation,
          st?.location,
          st?.resolvedLocation
        ];
        for (const loc of candidates) {
          if (loc && typeof loc === 'object') return loc;
        }
        return null;
      } catch {
        return null;
      }
    }

    function safeDecodeRouteSegment(raw) {
      const text = unwrapRouteParamValue(raw);
      if (!text) return '';
      try {
        return decodeURIComponent(text).trim();
      } catch {
        return text;
      }
    }

    function parseSplitSlotsFromPathname(pathname) {
      const p = String(pathname || '').trim();
      if (!p) return { explicitBlank: false, slots: [], isSplit: false };
      if (/^\/(?:c\/_new|new)(?:\/|$|\?|#)/i.test(p)) {
        return { explicitBlank: true, slots: ['_new'], isSplit: false };
      }
      const match = p.match(/\/(?:c|conversations?)\/([^/?#]+)/i);
      if (!match || !match[1]) return { explicitBlank: false, slots: [], isSplit: false };
      const rawSeg = safeDecodeRouteSegment(match[1]);
      if (!rawSeg) return { explicitBlank: false, slots: [], isSplit: false };
      const parts = rawSeg.includes('+')
        ? rawSeg.split('+').map((s) => safeDecodeRouteSegment(s)).filter(Boolean)
        : [rawSeg];
      if (parts.length === 0) return { explicitBlank: false, slots: [], isSplit: false };
      const isSplit = parts.length >= 2;
      if (!isSplit && parts[0] === '_new') {
        return { explicitBlank: true, slots: ['_new'], isSplit: false };
      }
      return { explicitBlank: false, slots: parts, isSplit };
    }

    function extractConversationRouteState(targetWin) {
      const routerLoc = getLiveRouterLocation(targetWin);
      const pathSources = [
        routerLoc?.pathname,
        targetWin?.location?.pathname,
        typeof targetWin?.location?.hash === 'string' ? targetWin.location.hash.replace(/^#/, '') : ''
      ];
      let parsedPath = { explicitBlank: false, slots: [], isSplit: false };
      for (const p of pathSources) {
        const res = parseSplitSlotsFromPathname(p);
        if (res.explicitBlank || res.slots.length > 0) {
          parsedPath = res;
          break;
        }
      }

      const searchSources = [
        routerLoc?.search,
        routerLoc?.searchStr,
        extractQuerySegment(routerLoc?.href),
        targetWin?.location?.search,
        extractQuerySegment(targetWin?.location?.hash)
      ];
      let focusedRaw = '';
      for (const src of searchSources) {
        const raw = extractFocusedParamFromSearch(src);
        if (!raw) continue;
        const decoded = safeDecodeRouteSegment(raw);
        if (decoded) {
          focusedRaw = decoded;
          break;
        }
      }

      const slots = parsedPath.slots;
      const isSplit = parsedPath.isSplit;
      if (focusedRaw) {
        const targetSlotIndex = slots.indexOf(focusedRaw);
        if (focusedRaw === '_new') {
          return {
            explicitBlank: true,
            conversationId: '',
            focusedId: '_new',
            hasExplicitFocus: true,
            slots,
            isSplit,
            targetSlotIndex
          };
        }
        return {
          explicitBlank: false,
          conversationId: focusedRaw,
          focusedId: focusedRaw,
          hasExplicitFocus: true,
          slots,
          isSplit,
          targetSlotIndex
        };
      }

      const firstRealSlot = slots.find((s) => s && s !== '_new') || '';
      const targetSlotIndex = firstRealSlot ? slots.indexOf(firstRealSlot) : (slots.length > 0 ? 0 : -1);
      return {
        explicitBlank: parsedPath.explicitBlank || (slots.length > 0 && !firstRealSlot),
        conversationId: firstRealSlot,
        focusedId: '',
        hasExplicitFocus: false,
        slots,
        isSplit,
        targetSlotIndex
      };
    }

    function readElementConversationId(el, validSlots = null) {
      if (!el || typeof el.getAttribute !== 'function') return '';
      for (const attr of ['data-cascade-id', 'data-conversation-id', 'data-session-id']) {
        const val = String(el.getAttribute(attr) || '').trim();
        if (val) return val;
      }
      const paneId = String(el.getAttribute('data-pane-id') || '').trim();
      if (paneId) {
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(paneId)) {
          return paneId;
        }
        if (Array.isArray(validSlots) && validSlots.includes(paneId)) {
          return paneId;
        }
      }
      return '';
    }

    function readPaneSessionId(pane, validSlots = null) {
      if (!pane) return '';
      const direct = readElementConversationId(pane, validSlots);
      if (direct) return direct;
      if (typeof pane.querySelector === 'function') {
        const tagged = pane.querySelector('[data-cascade-id], [data-conversation-id], [data-session-id]');
        const nested = readElementConversationId(tagged, validSlots);
        if (nested) return nested;
      }
      return '';
    }

    function findSessionStatsById(cid) {
      const clean = String(cid || '').trim();
      if (!clean) return null;
      if (Object.prototype.hasOwnProperty.call(storageSnapshot.sessionById, clean)) {
        return storageSnapshot.sessionById[clean];
      }
      const lower = clean.toLowerCase();
      for (const [k, v] of Object.entries(storageSnapshot.sessionById)) {
        if (k.toLowerCase() === lower) return v;
      }
      return null;
    }

    const PSEUDO_CONVERSATION_IDS = new Set(['default', '_new', 'new', 'home', 'null', 'undefined', '.', '..']);
    const PANE_SLOT_ID_RE = /^(?:main[-_:]?pane|pane[-_:]?\d+|split[-_:]?pane[-_:]?\d*)$/i;

    function normalizeCleanSessionId(raw) {
      const val = String(raw == null ? '' : raw).trim();
      if (!val) return '';
      const lower = val.toLowerCase();
      if (PSEUDO_CONVERSATION_IDS.has(lower) || PANE_SLOT_ID_RE.test(val)) return '';
      if (val.includes('+') || val.includes('..') || /[/?#\\\s]/.test(val)) return '';
      return val.length <= 160 ? val : '';
    }

    function resolveActiveConversationIdNow() {
      // Live route & focused split pane MUST take precedence over potentially stale/locked callbacks
      // so switching from session A -> B can never attribute B's cleanup to A.
      const routeState = extractConversationRouteState(win);
      if (routeState.hasExplicitFocus) {
        if (routeState.explicitBlank) return '';
        const focusedNorm = normalizeCleanSessionId(routeState.conversationId);
        if (focusedNorm) return focusedNorm;
      }
      if (routeState.isSplit && doc && typeof doc.querySelector === 'function') {
        const focusedPane = doc.querySelector('[data-pane-id][data-focused="true"], [data-testid="conversation-view"][data-focused="true"]');
        if (focusedPane) {
          const paneCid = readPaneSessionId(focusedPane, routeState.slots);
          if (paneCid === '_new') return '';
          const normPane = normalizeCleanSessionId(paneCid);
          if (normPane) return normPane;
          // Focused split pane exists but carries no valid session ID (e.g. blank _new pane):
          // fail closed instead of falling through to slots[0] (sibling Session A).
          return '';
        }
      }
      if (routeState.explicitBlank) return '';
      const routeNorm = normalizeCleanSessionId(routeState.conversationId);
      if (routeNorm) return routeNorm;

      if (typeof options.getActiveConversationId === 'function') {
        let cbResolved = false;
        let rawId = '';
        try {
          rawId = String(options.getActiveConversationId() || '').trim();
          cbResolved = true;
        } catch {
          cbResolved = false;
        }
        if (cbResolved) {
          if (!rawId || rawId === '_new') return '';
          const normId = normalizeCleanSessionId(rawId);
          return normId || '';
        }
      }
      const normActive = normalizeCleanSessionId(activeConversationId);
      if (normActive) return normActive;
      if (doc && typeof doc.querySelector === 'function') {
        const focusedPane = doc.querySelector('[data-pane-id][data-focused="true"], [data-testid="conversation-view"][data-focused="true"]');
        if (focusedPane) {
          const paneCid = readPaneSessionId(focusedPane, routeState.slots);
          if (paneCid === '_new') return '';
          const normPane = normalizeCleanSessionId(paneCid);
          if (normPane) return normPane;
        }
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        const rows = Array.from(doc.querySelectorAll(SIDEBAR_ROW_SELECTOR));
        const activeRow = rows.find((r) => (
          r.getAttribute?.('aria-selected') === 'true'
          || r.getAttribute?.('aria-current') === 'page'
          || r.getAttribute?.('data-active') === 'true'
        ));
        if (activeRow) {
          const cid = normalizeCleanSessionId(extractRowConversationId(activeRow));
          if (cid) return cid;
        }
      }
      return '';
    }

    function isDocumentHidden() {
      return Boolean(doc && (doc.hidden === true || doc.visibilityState === 'hidden'));
    }

    async function writeTextToClipboard(text) {
      if (typeof options.writeClipboard === 'function') {
        const res = await options.writeClipboard(text);
        return res !== false;
      }
      const clipboard = win?.navigator?.clipboard;
      if (!clipboard || typeof clipboard.writeText !== 'function') {
        return false;
      }
      await clipboard.writeText(text);
      return true;
    }

    function getCopy() {
      return buildStorageUiCopy(resolveLangNow(), options.tr || options.translatePhrase);
    }

    function ensureStyles() {
      if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
      if (doc.getElementById?.(STYLE_ID)) return;
      const st = doc.createElement('style');
      st.id = STYLE_ID;
      st.setAttribute('data-ag-ws-owned', 'true');
      st.textContent = buildSessionStorageCss();
      doc.head.appendChild(st);
    }

    function removeStyles() {
      try { doc?.getElementById?.(STYLE_ID)?.remove?.(); } catch { }
    }

    function normalizeIncomingSnapshot(raw) {
      if (!raw || typeof raw !== 'object') return;
      const sessions = Array.isArray(raw.sessions) ? raw.sessions.map((s) => ({ ...s })) : [];
      const sessionById = {};
      const computedTotals = {
        totalBytes: 0,
        transcriptBytes: 0,
        mediaBytes: 0,
        tempSystemBytes: 0,
        artifactOtherBytes: 0,
        reclaimableBytes: 0,
        reclaimableFileCount: 0,
        fileCount: 0,
        sessionCount: 0
      };

      for (const s of sessions) {
        if (!s || !s.conversationId) continue;
        const cid = String(s.conversationId).trim();
        if (s.title) rememberKnownTitle(cid, s.title);
        else if (knownTitlesById.has(cid)) s.title = knownTitlesById.get(cid);
        sessionById[cid] = s;
        computedTotals.totalBytes += Number(s.totalBytes) || 0;
        computedTotals.transcriptBytes += Number(s.transcriptBytes) || 0;
        computedTotals.mediaBytes += Number(s.mediaBytes) || 0;
        computedTotals.tempSystemBytes += Number(s.tempSystemBytes) || 0;
        computedTotals.artifactOtherBytes += Number(s.artifactOtherBytes) || 0;
        computedTotals.reclaimableBytes += Number(s.reclaimableBytes) || 0;
        computedTotals.reclaimableFileCount += Number(s.reclaimableFileCount) || 0;
        computedTotals.fileCount += Number(s.fileCount) || 0;
      }

      if (raw.sessionById && typeof raw.sessionById === 'object') {
        for (const [cid, s] of Object.entries(raw.sessionById)) {
          if (!sessionById[cid] && s && typeof s === 'object') {
            const copyItem = { ...s, conversationId: cid };
            if (copyItem.title) rememberKnownTitle(cid, copyItem.title);
            else if (knownTitlesById.has(cid)) copyItem.title = knownTitlesById.get(cid);
            sessionById[cid] = copyItem;
            sessions.push(copyItem);
            computedTotals.totalBytes += Number(copyItem.totalBytes) || 0;
            computedTotals.transcriptBytes += Number(copyItem.transcriptBytes) || 0;
            computedTotals.mediaBytes += Number(copyItem.mediaBytes) || 0;
            computedTotals.tempSystemBytes += Number(copyItem.tempSystemBytes) || 0;
            computedTotals.artifactOtherBytes += Number(copyItem.artifactOtherBytes) || 0;
            computedTotals.reclaimableBytes += Number(copyItem.reclaimableBytes) || 0;
            computedTotals.reclaimableFileCount += Number(copyItem.reclaimableFileCount) || 0;
            computedTotals.fileCount += Number(copyItem.fileCount) || 0;
          }
        }
      }

      computedTotals.sessionCount = sessions.length;
      const incomingTotals = raw.totals && typeof raw.totals === 'object' ? raw.totals : null;
      const incomingPluginStorage = raw.pluginStorage && typeof raw.pluginStorage === 'object'
        ? {
            ...raw.pluginStorage,
            drafts: raw.pluginStorage.drafts && typeof raw.pluginStorage.drafts === 'object'
              ? {
                  ...raw.pluginStorage.drafts,
                  bySession: raw.pluginStorage.drafts.bySession && typeof raw.pluginStorage.drafts.bySession === 'object'
                    ? { ...raw.pluginStorage.drafts.bySession }
                    : {},
                  byScope: raw.pluginStorage.drafts.byScope && typeof raw.pluginStorage.drafts.byScope === 'object'
                    ? { ...raw.pluginStorage.drafts.byScope }
                    : {},
                  orphanScopeKeys: Array.isArray(raw.pluginStorage.drafts.orphanScopeKeys)
                    ? raw.pluginStorage.drafts.orphanScopeKeys.slice()
                    : [],
                  newChatScopeKeys: Array.isArray(raw.pluginStorage.drafts.newChatScopeKeys)
                    ? raw.pluginStorage.drafts.newChatScopeKeys.slice()
                    : []
                }
              : null,
            files: Array.isArray(raw.pluginStorage.files) ? raw.pluginStorage.files.map((f) => ({ ...f })) : []
          }
        : (storageSnapshot.pluginStorage || null);
      storageSnapshot = {
        totals: incomingTotals
          ? { ...computedTotals, ...incomingTotals, sessionCount: incomingTotals.sessionCount ?? sessions.length }
          : computedTotals,
        sessions,
        sessionById,
        pluginStorage: incomingPluginStorage
      };
    }

    let isSyncingStorageDom = false;
    function syncSidebarBadges() {
      if (!doc || typeof doc.querySelectorAll !== 'function' || disposed) return 0;
      if (!showSidebarBadges) {
        removeAllSidebarBadges();
        return 0;
      }
      const prevSyncing = isSyncingStorageDom;
      isSyncingStorageDom = true;
      try {
      const rows = Array.from(doc.querySelectorAll(SIDEBAR_ROW_SELECTOR));
      const copy = getCopy();
      const theme = resolveThemeNow();
      let mountedCount = 0;

      for (const row of rows) {
        const rowTitle = extractRowTitle(row, '');
        let cid = extractRowConversationId(row);
        if (!cid && rowTitle && Array.isArray(storageSnapshot.sessions) && storageSnapshot.sessions.length > 0) {
          const byTitle = storageSnapshot.sessions.find((s) => s && String(s.title || '').trim() === rowTitle);
          if (byTitle && byTitle.conversationId) cid = String(byTitle.conversationId).trim();
        }
        if (!cid) continue;
        if (rowTitle) {
          rememberKnownTitle(cid, rowTitle);
          if (storageSnapshot.sessionById[cid] && !storageSnapshot.sessionById[cid].title) {
            storageSnapshot.sessionById[cid].title = rowTitle;
          }
        }

        const sessStats = storageSnapshot.sessionById[cid];
        let badge = typeof row.querySelector === 'function'
          ? row.querySelector(`span[${SIDEBAR_BADGE_ATTR}="true"]`)
          : null;

        if (!sessStats) {
          if (badge) {
            try { badge.remove(); } catch { }
          }
          try { row.removeAttribute?.(SIDEBAR_ROW_MOUNT_ATTR); } catch { }
          continue;
        }

        const totalBytes = Math.max(0, Number(sessStats.totalBytes) || 0);
        const compactLabel = formatCompactBytes(totalBytes);
        const isLarge = totalBytes >= LARGE_SESSION_WARN_BYTES;

        const sbrStatusEl = typeof row.querySelector === 'function'
          ? row.querySelector('.ag-sbr-row-status')
          : null;
        if (!badge) {
          badge = doc.createElement('span');
          badge.className = 'ag-sb-storage-badge';
          badge.setAttribute(SIDEBAR_BADGE_ATTR, 'true');
          if (sbrStatusEl) {
            sbrStatusEl.appendChild(badge);
          } else {
            const actionsEl = typeof row.querySelector === 'function'
              ? row.querySelector('.agy-row-actions')
              : null;
            if (actionsEl && actionsEl.parentElement === row) {
              row.insertBefore(badge, actionsEl);
            } else {
              row.appendChild(badge);
            }
          }
        } else if (sbrStatusEl && badge.parentElement !== sbrStatusEl) {
          sbrStatusEl.appendChild(badge);
        }

        row.setAttribute(SIDEBAR_ROW_MOUNT_ATTR, 'true');
        badge.setAttribute(SIDEBAR_BADGE_THEME_ATTR, theme);
        badge.setAttribute('data-session-id', cid);
        if (badge.textContent !== compactLabel) {
          badge.textContent = compactLabel;
        }
        if (isLarge) {
          badge.setAttribute('data-storage-warn', 'amber');
          badge.setAttribute('title', formatTemplate(copy.largeWarnTip, { size: formatFullBytes(totalBytes) }));
        } else {
          badge.removeAttribute('data-storage-warn');
          badge.setAttribute('title', formatFullBytes(totalBytes));
        }
        mountedCount += 1;
      }

      return mountedCount;
      } finally {
        isSyncingStorageDom = prevSyncing;
      }
    }

    function removeAllSidebarBadges() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      for (const badge of Array.from(doc.querySelectorAll(`span[${SIDEBAR_BADGE_ATTR}="true"]`))) {
        try { badge.remove(); } catch { }
      }
      for (const row of Array.from(doc.querySelectorAll(`${SIDEBAR_ROW_SELECTOR}[${SIDEBAR_ROW_MOUNT_ATTR}]`))) {
        try { row.removeAttribute(SIDEBAR_ROW_MOUNT_ATTR); } catch { }
      }
    }

    function isPluginOwnedHeaderCandidate(el) {
      if (!el) return true;
      if (el.isConnected === false || el.hidden === true) return true;
      if (el.style && el.style.display === 'none') return true;
      if (el.getAttribute?.('data-ag-ws-owned') === 'true') return true;
      if (typeof el.closest === 'function' && el.closest('#ag-context-meter, #ag-storage-cleanup-modal, #ag-topbar-storage-popover, #ag-cmdk-nav-root, #ag-community-lounge-page, #ag-context-insights-page, [data-ag-ws-owned="true"]')) {
        return true;
      }
      return false;
    }

    function nodeContainsSafe(parent, child) {
      if (!parent || !child) return false;
      if (parent === child) return true;
      if (typeof parent.contains === 'function') {
        try { return parent.contains(child); } catch { }
      }
      let cur = child.parentElement || child.parentNode || null;
      while (cur) {
        if (cur === parent) return true;
        cur = cur.parentElement || cur.parentNode || null;
      }
      return false;
    }

    function findHeaderInsideScope(scope) {
      if (!scope || typeof scope.querySelector !== 'function') return null;
      const direct = scope.querySelector('[class*="@container/titlebar"], [data-testid="conversation-header"], .conv-header');
      if (direct && !isPluginOwnedHeaderCandidate(direct)) return direct;
      const toolbar = scope.querySelector('[data-testid="pane-titlebar-toolbar"]');
      if (toolbar && !isPluginOwnedHeaderCandidate(toolbar)) {
        const host = toolbar.parentElement || toolbar;
        if (host && !isPluginOwnedHeaderCandidate(host)) return host;
      }
      const crumb = scope.querySelector('[data-testid="breadcrumb-segment"]');
      if (crumb && typeof crumb.closest === 'function') {
        const host = crumb.closest('header, div.flex');
        if (host && !isPluginOwnedHeaderCandidate(host)) return host;
      }
      return null;
    }

    function isNodeOrAncestorFocused(node, pane) {
      const checkEl = (el) => Boolean(
        el
        && typeof el.getAttribute === 'function'
        && el.getAttribute('data-focused') === 'true'
      );
      if (checkEl(node) || checkEl(pane)) return true;
      if (node && typeof node.closest === 'function') {
        const focusedHost = node.closest('[data-focused="true"]');
        if (focusedHost && !isPluginOwnedHeaderCandidate(focusedHost)) return true;
      }
      return false;
    }

    function resolveCandidateSessionId(header, pane, validSlots) {
      const fromHeader = readElementConversationId(header, validSlots);
      if (fromHeader) return fromHeader;
      if (header && typeof header.closest === 'function') {
        const anc = header.closest('[data-cascade-id], [data-conversation-id], [data-session-id], [data-pane-id]');
        const fromAnc = readElementConversationId(anc, validSlots);
        if (fromAnc) return fromAnc;
      }
      if (pane) {
        const fromPane = readPaneSessionId(pane, validSlots);
        if (fromPane) return fromPane;
      }
      return '';
    }

    function collectTopbarHeaderCandidates(validSlots) {
      if (!doc) return [];
      const results = [];
      const addCandidate = (header, pane = null) => {
        if (!header || isPluginOwnedHeaderCandidate(header)) return;
        for (const existing of results) {
          if (existing.header === header) {
            if (!existing.pane && pane) existing.pane = pane;
            return;
          }
          if (nodeContainsSafe(existing.header, header) || nodeContainsSafe(header, existing.header)) {
            return;
          }
        }
        const resolvedPane = pane || (typeof header.closest === 'function'
          ? header.closest('[data-pane-id], [data-testid="conversation-view"]')
          : null);
        const toolbar = header.getAttribute?.('data-testid') === 'pane-titlebar-toolbar'
          ? header
          : (typeof header.querySelector === 'function' ? header.querySelector('[data-testid="pane-titlebar-toolbar"]') : null);
        const sessionId = resolveCandidateSessionId(header, resolvedPane, validSlots);
        const focused = isNodeOrAncestorFocused(header, resolvedPane);
        const activeEl = doc.activeElement || null;
        const containsActiveElement = Boolean(
          activeEl
          && activeEl !== doc.body
          && activeEl !== doc.documentElement
          && ((resolvedPane && nodeContainsSafe(resolvedPane, activeEl)) || nodeContainsSafe(header, activeEl))
        );
        results.push({
          header,
          pane: resolvedPane,
          toolbar,
          sessionId,
          focused,
          containsActiveElement,
          domIndex: results.length
        });
      };

      if (typeof doc.querySelectorAll === 'function') {
        const rawPanes = Array.from(doc.querySelectorAll('[data-pane-id], [data-testid="conversation-view"]') || [])
          .filter((el) => el && !isPluginOwnedHeaderCandidate(el));
        const topPanes = rawPanes.filter((pane) => !rawPanes.some((other) => other !== pane && nodeContainsSafe(other, pane)));
        for (const pane of topPanes) {
          const paneHeader = findHeaderInsideScope(pane);
          if (paneHeader) addCandidate(paneHeader, pane);
        }

        const directHeaders = Array.from(doc.querySelectorAll('[class*="@container/titlebar"], [data-testid="conversation-header"], .conv-header') || []);
        for (const h of directHeaders) {
          addCandidate(h, null);
        }

        const toolbars = Array.from(doc.querySelectorAll('[data-testid="pane-titlebar-toolbar"]') || []);
        for (const tb of toolbars) {
          if (!tb || isPluginOwnedHeaderCandidate(tb)) continue;
          addCandidate(tb.parentElement || tb, null);
        }

        const crumbs = Array.from(doc.querySelectorAll('[data-testid="breadcrumb-segment"]') || []);
        for (const crumb of crumbs) {
          if (!crumb || typeof crumb.closest !== 'function') continue;
          const host = crumb.closest('header, div.flex');
          if (host) addCandidate(host, null);
        }
      } else {
        const fallback = doc.querySelector?.('[class*="@container/titlebar"], [data-testid="conversation-header"], .conv-header')
          || doc.querySelector?.('[data-testid="pane-titlebar-toolbar"]')?.parentElement
          || doc.querySelector?.('[data-testid="breadcrumb-segment"]')?.closest?.('header, div.flex')
          || null;
        if (fallback) addCandidate(fallback, null);
      }

      return results;
    }

    function findTopbarHeaderHost(targetSessionId = '', routeStateOverride = null) {
      if (!doc) return null;
      if (typeof options.getHeaderElement === 'function') {
        try {
          const custom = options.getHeaderElement();
          if (custom && custom.isConnected !== false) return custom;
        } catch { }
      }
      const routeState = routeStateOverride || extractConversationRouteState(win);
      const candidates = collectTopbarHeaderCandidates(routeState.slots);
      if (candidates.length === 0) return null;
      if (candidates.length === 1) return candidates[0].header;

      const wantedId = String(targetSessionId || routeState.focusedId || routeState.conversationId || '').trim();
      const targetSlotIndex = Number.isInteger(routeState.targetSlotIndex)
        ? routeState.targetSlotIndex
        : (wantedId && Array.isArray(routeState.slots) ? routeState.slots.indexOf(wantedId) : -1);

      if (wantedId && wantedId !== '_new') {
        const exactFocused = candidates.find((c) => c.sessionId === wantedId && c.focused);
        if (exactFocused) return exactFocused.header;

        const exactMatches = candidates.filter((c) => c.sessionId === wantedId);
        if (exactMatches.length === 1) return exactMatches[0].header;
        if (exactMatches.length > 1) {
          if (targetSlotIndex >= 0) {
            const slotExact = exactMatches.find((c) => c.domIndex === targetSlotIndex);
            if (slotExact) return slotExact.header;
          }
          return exactMatches[0].header;
        }
      }

      const focusedCandidate = candidates.find((c) => c.focused);
      if (focusedCandidate) return focusedCandidate.header;

      if (targetSlotIndex >= 0 && targetSlotIndex < candidates.length) {
        return candidates[targetSlotIndex].header;
      }

      const activeElemCandidate = candidates.find((c) => c.containsActiveElement);
      if (activeElemCandidate) return activeElemCandidate.header;

      if (wantedId && storageSnapshot.sessionById[wantedId]?.title) {
        const wantedTitle = String(storageSnapshot.sessionById[wantedId].title).trim();
        if (wantedTitle) {
          const titleMatch = candidates.find((c) => {
            const txt = String(c.header.querySelector?.('[data-testid="breadcrumb-segment"], [data-testid*="title" i], .conv-title, h1, h2')?.textContent || '').trim();
            return txt === wantedTitle;
          });
          if (titleMatch) return titleMatch.header;
        }
      }

      return candidates[0].header;
    }

    function normalizePluginStorageSnapshot(rawPluginStorage) {
      if (!rawPluginStorage || typeof rawPluginStorage !== 'object') return null;
      return {
        ...rawPluginStorage,
        drafts: rawPluginStorage.drafts && typeof rawPluginStorage.drafts === 'object'
          ? {
              ...rawPluginStorage.drafts,
              bySession: rawPluginStorage.drafts.bySession && typeof rawPluginStorage.drafts.bySession === 'object'
                ? { ...rawPluginStorage.drafts.bySession }
                : {},
              byScope: rawPluginStorage.drafts.byScope && typeof rawPluginStorage.drafts.byScope === 'object'
                ? { ...rawPluginStorage.drafts.byScope }
                : {},
              orphanScopeKeys: Array.isArray(rawPluginStorage.drafts.orphanScopeKeys)
                ? rawPluginStorage.drafts.orphanScopeKeys.slice()
                : [],
              newChatScopeKeys: Array.isArray(rawPluginStorage.drafts.newChatScopeKeys)
                ? rawPluginStorage.drafts.newChatScopeKeys.slice()
                : []
            }
          : null,
        files: Array.isArray(rawPluginStorage.files) ? rawPluginStorage.files.map((f) => ({ ...f })) : []
      };
    }

    function applyPluginStorageToSnapshot(nextPluginStorage) {
      const normalized = normalizePluginStorageSnapshot(nextPluginStorage);
      if (!normalized) return false;
      const draftsBySession = normalized.drafts?.bySession || {};
      const draftsByLower = new Map();
      for (const [k, v] of Object.entries(draftsBySession)) {
        draftsByLower.set(k.toLowerCase(), v);
      }
      const nextSessions = storageSnapshot.sessions.map((s) => {
        if (!s || !s.conversationId) return s;
        const cid = String(s.conversationId);
        const lower = cid.toLowerCase();
        const drEntry = draftsBySession[cid] || draftsByLower.get(lower) || null;
        return {
          ...s,
          ...(normalized.drafts ? {
            draftCount: Number(drEntry?.count) || 0,
            draftBytes: Number(drEntry?.bytes) || 0,
            draftTextBytes: Number(drEntry?.textBytes) || 0,
            draftAttachmentCount: Number(drEntry?.attachmentCount) || 0,
            draftAttachmentBytes: Number(drEntry?.attachmentBytes) || 0,
            draftScopeKeys: Array.isArray(drEntry?.scopeKeys) ? drEntry.scopeKeys.slice() : [],
            draftUpdatedAt: Number(drEntry?.updatedAt) || 0
          } : {})
        };
      });
      const nextSessionById = {};
      for (const s of nextSessions) {
        if (s && s.conversationId) nextSessionById[s.conversationId] = s;
      }
      storageSnapshot = {
        ...storageSnapshot,
        sessions: nextSessions,
        sessionById: nextSessionById,
        pluginStorage: normalized
      };
      return true;
    }

    function buildPopoverContent(popoverEl, sessStats, copy, popoverOpts = {}) {
      while (popoverEl.firstChild) {
        popoverEl.removeChild(popoverEl.firstChild);
      }

      const head = doc.createElement('div');
      head.className = 'ag-st-pop-head';
      const titleEl = doc.createElement('span');
      titleEl.className = 'ag-st-pop-title';
      titleEl.textContent = copy.popoverTitle;
      const headRight = doc.createElement('span');
      headRight.className = 'ag-st-pop-head-right';
      const totalEl = doc.createElement('span');
      totalEl.className = 'ag-st-pop-total';
      totalEl.textContent = `${formatFullBytes(sessStats.totalBytes)} · ${formatTemplate(copy.filesCount, { count: Number(sessStats.fileCount) || 0 })}`;
      const copyQuickBtn = doc.createElement('button');
      copyQuickBtn.type = 'button';
      copyQuickBtn.id = 'ag-topbar-copy-session-storage-btn';
      copyQuickBtn.className = 'ag-st-pop-copy-btn';
      copyQuickBtn.setAttribute('title', copy.copySessionSummaryTip);
      copyQuickBtn.setAttribute('aria-label', copy.copySessionSummaryTip);
      copyQuickBtn.innerHTML = SVG_ICONS.copy;
      copyQuickBtn.addEventListener('click', async (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        const pctLocal = computeCategoryPercentages(sessStats);
        const summaryMd = [
          `**${copy.popoverTitle}** (${formatFullBytes(sessStats.totalBytes)} · ${formatTemplate(copy.filesCount, { count: Number(sessStats.fileCount) || 0 })})`,
          `- ${copy.catTranscript}: ${formatFullBytes(sessStats.transcriptBytes)} (${pctLocal.transcriptPct}%)`,
          `- ${copy.catMedia}: ${formatFullBytes(sessStats.mediaBytes)} (${pctLocal.mediaPct}%)`,
          `- ${copy.catTemp}: ${formatFullBytes(sessStats.tempSystemBytes)} (${pctLocal.tempPct}%)`,
          `- ${copy.catArtifact}: ${formatFullBytes(sessStats.artifactOtherBytes)} (${pctLocal.artifactPct}%)`
        ].join('\n');
        let copiedOk = false;
        try {
          copiedOk = await writeTextToClipboard(summaryMd);
        } catch {
          copiedOk = false;
        }
        if (disposed || !copiedOk) return;
        modalState.lastCopiedSessionMarkdown = summaryMd;
        copyQuickBtn.setAttribute('data-copied', 'true');
        copyQuickBtn.innerHTML = SVG_ICONS.check;
        copyQuickBtn.setAttribute('title', copy.copiedSessionSummaryTip);
      });
      headRight.appendChild(totalEl);
      headRight.appendChild(copyQuickBtn);
      head.appendChild(titleEl);
      head.appendChild(headRight);
      popoverEl.appendChild(head);

      const segBar = doc.createElement('div');
      segBar.className = 'ag-st-seg-bar';
      segBar.setAttribute('data-testid', 'ag-topbar-storage-seg-bar');
      renderSegmentedBarParts(doc, segBar, sessStats);
      popoverEl.appendChild(segBar);

      const list = doc.createElement('div');
      list.className = 'ag-st-cat-list';
      const pcts = computeCategoryPercentages(sessStats);
      const rowsSpec = [
        {
          cat: 'transcript',
          label: copy.catTranscript,
          bytes: Number(sessStats.transcriptBytes) || 0,
          pct: pcts.transcriptPct,
          tagHtml: `${SVG_ICONS.lock}<span>${copy.protectedTag}</span>`,
          tagTone: 'neutral'
        },
        {
          cat: 'media',
          label: copy.catMedia,
          bytes: Number(sessStats.mediaBytes) || 0,
          pct: pcts.mediaPct,
          tagHtml: '',
          tagTone: ''
        },
        {
          cat: 'temp',
          label: copy.catTemp,
          bytes: Number(sessStats.tempSystemBytes) || 0,
          pct: pcts.tempPct,
          tagHtml: (Number(sessStats.reclaimableBytes) || 0) > 0
            ? `<span>${formatTemplate(copy.reclaimableTag, { size: formatFullBytes(sessStats.reclaimableBytes) })}</span>`
            : '',
          tagTone: 'amber'
        },
        {
          cat: 'artifact',
          label: copy.catArtifact,
          bytes: Number(sessStats.artifactOtherBytes) || 0,
          pct: pcts.artifactPct,
          tagHtml: '',
          tagTone: ''
        }
      ];

      for (const spec of rowsSpec) {
        const row = doc.createElement('div');
        row.className = 'ag-st-cat-row';
        row.setAttribute('data-storage-cat', spec.cat);

        const left = doc.createElement('span');
        left.className = 'ag-st-cat-left';
        const dot = doc.createElement('span');
        dot.className = 'ag-st-dot';
        dot.setAttribute('data-cat', spec.cat);
        const nameSpan = doc.createElement('span');
        nameSpan.textContent = spec.label;
        left.appendChild(dot);
        left.appendChild(nameSpan);

        if (spec.tagHtml) {
          const miniTag = doc.createElement('span');
          miniTag.className = 'ag-st-mini-tag';
          if (spec.tagTone) miniTag.setAttribute('data-tone', spec.tagTone);
          miniTag.innerHTML = spec.tagHtml;
          left.appendChild(miniTag);
        }

        const val = doc.createElement('span');
        val.className = 'ag-st-cat-val';
        val.textContent = `${formatFullBytes(spec.bytes)} (${spec.pct}%)`;

        row.appendChild(left);
        row.appendChild(val);
        list.appendChild(row);
      }
      popoverEl.appendChild(list);

      const sessDraftCount = Math.max(0, Number(sessStats.draftCount) || 0);
      const sessDraftBytes = Math.max(0, Number(sessStats.draftBytes) || 0);
      const sessDraftFiles = Math.max(0, Number(sessStats.draftAttachmentCount) || 0);
      if (sessDraftCount > 0 || sessDraftBytes > 0) {
        const draftRow = doc.createElement('div');
        draftRow.className = 'ag-st-plugin-row';
        draftRow.setAttribute('data-testid', 'ag-topbar-storage-draft-row');
        const draftLeft = doc.createElement('span');
        draftLeft.className = 'ag-st-plugin-row-left';
        draftLeft.innerHTML = `${SVG_ICONS.draft}<span></span>`;
        const draftLeftLabel = draftLeft.querySelector('span');
        if (draftLeftLabel) draftLeftLabel.textContent = copy.popoverDraftRow;
        const draftRight = doc.createElement('span');
        draftRight.className = 'ag-st-plugin-row-right';
        const draftVal = doc.createElement('span');
        draftVal.className = 'ag-st-cat-val';
        draftVal.textContent = sessDraftFiles > 0
          ? formatTemplate(copy.popoverDraftValWithFiles, { files: sessDraftFiles, size: formatFullBytes(sessDraftBytes) })
          : formatTemplate(copy.popoverDraftVal, { size: formatFullBytes(sessDraftBytes) });
        draftRight.appendChild(draftVal);
        if (typeof options.onReclaimStorage === 'function' && popoverOpts.allowDraftQuickClear !== false && sessStats.conversationId) {
          const expectedCid = String(sessStats.conversationId).trim();
          const expectedLower = expectedCid.toLowerCase();
          const ownedScopeKeys = (Array.isArray(sessStats.draftScopeKeys) ? sessStats.draftScopeKeys : [])
            .map((k) => String(k || '').trim())
            .filter((k) => k && k.toLowerCase() === expectedLower);
          const clearDraftBtn = doc.createElement('button');
          clearDraftBtn.type = 'button';
          clearDraftBtn.id = 'ag-topbar-clear-current-draft-btn';
          clearDraftBtn.className = 'ag-st-inline-clear-btn';
          clearDraftBtn.setAttribute('data-testid', 'ag-topbar-clear-current-draft-btn');
          clearDraftBtn.setAttribute('data-ag-expected-session-id', expectedCid);
          clearDraftBtn.disabled = modalState.busy || modalState.popoverDraftBusy;
          clearDraftBtn.textContent = modalState.popoverDraftBusy ? copy.popoverClearingDraftBtn : copy.popoverClearDraftBtn;
          clearDraftBtn.addEventListener('click', (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            // Double-lock verification at click time: ensure active session has NOT switched away since render.
            const liveCid = resolveActiveConversationIdNow();
            if (!liveCid || liveCid.toLowerCase() !== expectedLower) {
              closeTopbarPopover({ restoreFocus: false });
              syncTopbarPill();
              try { options.onToast?.(getCopy().sessionSwitchedAbortMsg, 'warn'); } catch { }
              return;
            }
            handleReclaimDrafts('sessions', {
              conversationIds: [expectedCid],
              scopeKeys: ownedScopeKeys.length ? ownedScopeKeys : [expectedCid],
              expectedSessionId: expectedCid,
              isCurrentSession: true,
              fromTopbar: true
            });
          });
          draftRight.appendChild(clearDraftBtn);
        }
        draftRow.appendChild(draftLeft);
        draftRow.appendChild(draftRight);
        popoverEl.appendChild(draftRow);
      }

      const openBtn = doc.createElement('button');
      openBtn.type = 'button';
      openBtn.id = 'ag-topbar-open-cleanup-btn';
      openBtn.className = 'ag-st-open-center-btn';
      openBtn.innerHTML = `${SVG_ICONS.cleanup}<span></span>`;
      const btnLabel = openBtn.querySelector('span');
      if (btnLabel) btnLabel.textContent = copy.openCenterBtn;
      openBtn.addEventListener('click', (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        closeTopbarPopover({ restoreFocus: false });
        openCleanupCenter({ triggerEl: topbarPill || openBtn });
      });
      popoverEl.appendChild(openBtn);
    }

    let popoverHoverCloseTimer = null;
    function clearPopoverHoverTimer() {
      if (popoverHoverCloseTimer) {
        clearTimeout(popoverHoverCloseTimer);
        popoverHoverCloseTimer = null;
      }
    }

    function positionTopbarPopover() {
      if (!topbarPill || !topbarPopover || typeof topbarPill.getBoundingClientRect !== 'function') return null;
      const rect = topbarPill.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) return null;
      const winW = Number(win?.innerWidth || doc?.documentElement?.clientWidth || 1280) || 1280;
      const popW = Math.min(300, Math.max(220, winW - 24));
      const topPx = Math.max(34, Math.round(rect.bottom + 8));
      const idealLeft = Math.round(rect.right - popW);
      const leftPx = Math.max(12, Math.min(Math.max(12, winW - popW - 12), idealLeft));
      if (topbarPopover.style) {
        topbarPopover.style.top = `${topPx}px`;
        topbarPopover.style.left = `${leftPx}px`;
        topbarPopover.style.right = 'auto';
      }
      return { top: topPx, left: leftPx, width: popW };
    }

    function restoreFocusSafely(el, fallbackEl = null) {
      const candidates = [el, fallbackEl];
      for (const node of candidates) {
        if (!node || typeof node.focus !== 'function' || node.isConnected === false) continue;
        if (topbarPopover && topbarPopover.contains?.(node) && topbarPopover.getAttribute?.('data-open') !== 'true') {
          continue;
        }
        try {
          node.focus();
          return true;
        } catch { }
      }
      return false;
    }

    function collectModalFocusableElements(container) {
      if (!container || typeof container.querySelectorAll !== 'function') return [];
      const candidates = Array.from(container.querySelectorAll('button, a, input, select, textarea, [tabindex]') || []);
      const result = [];
      for (const el of candidates) {
        if (!el || el.disabled === true) continue;
        if (el.getAttribute?.('aria-disabled') === 'true') continue;
        const tabIdx = el.getAttribute?.('tabindex');
        if (tabIdx === '-1') continue;
        if (String(el.tagName || '').toUpperCase() === 'A' && !el.getAttribute?.('href') && tabIdx === null) continue;
        let hiddenInTree = false;
        let cur = el;
        while (cur) {
          if (cur.hidden === true || cur.style?.display === 'none' || cur.style?.visibility === 'hidden') {
            hiddenInTree = true;
            break;
          }
          if (cur === container) break;
          cur = cur.parentElement;
        }
        if (hiddenInTree) continue;
        result.push(el);
      }
      return result;
    }

    function openTopbarPopover() {
      if (!topbarPopover || disposed) return null;
      clearPopoverHoverTimer();
      if (topbarPopover.getAttribute('data-open') !== 'true') {
        popoverReturnFocusEl = (doc?.activeElement && doc.activeElement !== doc.body) ? doc.activeElement : topbarPill;
      }
      const coords = positionTopbarPopover();
      topbarPopover.setAttribute('data-open', 'true');
      topbarPill?.setAttribute?.('aria-expanded', 'true');
      return coords;
    }

    function closeTopbarPopover(closeOpts = {}) {
      clearPopoverHoverTimer();
      const wasOpen = topbarPopover?.getAttribute?.('data-open') === 'true';
      topbarPopover?.removeAttribute?.('data-open');
      topbarPill?.setAttribute?.('aria-expanded', 'false');
      const targetFocus = popoverReturnFocusEl;
      popoverReturnFocusEl = null;
      if (wasOpen && closeOpts?.restoreFocus === true) {
        restoreFocusSafely(targetFocus, topbarPill);
      }
    }

    function isStandaloneFullpageOpenNow() {
      if (!doc || typeof doc.getElementById !== 'function') return false;
      for (const pageId of ['ag-community-lounge-page', 'ag-context-insights-page', 'ag-profile-home-page']) {
        const el = doc.getElementById(pageId);
        if (!el || el.hidden === true) continue;
        if (el.style && el.style.display === 'none') continue;
        if (typeof el.getBoundingClientRect === 'function') {
          const r = el.getBoundingClientRect();
          if (r && r.width > 80 && r.height > 80) return true;
        } else if (el.style && el.style.display && el.style.display !== 'none') {
          return true;
        }
      }
      return false;
    }

    function syncTopbarPill() {
      if (!doc || disposed) return null;
      if (!showTopbarPill) {
        removeTopbarPill();
        return null;
      }
      const prevSyncing = isSyncingStorageDom;
      isSyncingStorageDom = true;
      try {
      if (isStandaloneFullpageOpenNow()) {
        removeTopbarPill();
        return null;
      }
      const routeState = extractConversationRouteState(win);
      const cid = resolveActiveConversationIdNow();
      const header = findTopbarHeaderHost(cid, routeState);
      let sessStats = cid ? findSessionStatsById(cid) : null;
      let matchedByTitleFallback = false;
      // Never fuzzy-match by header title when a concrete cid is already known (prevents cross-session bleed
      // if session B is not yet in storageSnapshot while stale DOM header still displays session A's title).
      if (!cid && !sessStats && !routeState.explicitBlank && header && Array.isArray(storageSnapshot.sessions) && storageSnapshot.sessions.length > 0) {
        const hdrTitle = String(header.querySelector?.('[data-testid="breadcrumb-segment"], [data-testid*="title" i], .conv-title, h1, h2')?.textContent || '').trim();
        if (hdrTitle) {
          sessStats = storageSnapshot.sessions.find((s) => s && String(s.title || '').trim() === hdrTitle) || null;
          if (sessStats) matchedByTitleFallback = true;
        }
      }

      if (!header || !sessStats) {
        if (lastRenderedTopbarSessionId) {
          lastRenderedTopbarSessionId = '';
          resetClearDraftsArm();
        }
        removeTopbarPill();
        return null;
      }

      const copy = getCopy();
      const theme = resolveThemeNow();
      const totalBytes = Math.max(0, Number(sessStats.totalBytes) || 0);
      const sizeText = formatFullBytes(totalBytes);
      const isLarge = totalBytes >= LARGE_SESSION_WARN_BYTES;
      const effectiveCid = cid || sessStats.conversationId || '';
      const sessionChanged = Boolean(
        lastRenderedTopbarSessionId
        && effectiveCid.toLowerCase() !== lastRenderedTopbarSessionId.toLowerCase()
      );
      if (sessionChanged) {
        if (topbarPopover && topbarPopover.getAttribute?.('data-open') === 'true') {
          closeTopbarPopover({ restoreFocus: false });
        }
        resetClearDraftsArm();
      }
      lastRenderedTopbarSessionId = effectiveCid;
      const allowDraftQuickClear = Boolean(
        !matchedByTitleFallback
        && cid
        && sessStats.conversationId
        && cid.toLowerCase() === String(sessStats.conversationId).toLowerCase()
      );
      const paneToolbar = header.getAttribute?.('data-testid') === 'pane-titlebar-toolbar'
        ? header
        : (typeof header.querySelector === 'function' ? header.querySelector('[data-testid="pane-titlebar-toolbar"]') : null);
      const alreadyInTargetHost = Boolean(
        topbarWrap
        && topbarWrap.isConnected !== false
        && (paneToolbar ? topbarWrap.parentElement === paneToolbar : (topbarWrap.parentElement === header || nodeContainsSafe(header, topbarWrap)))
      );
      const pillSig = `${effectiveCid}|${theme}|${currentLang}|${totalBytes}|${Number(sessStats.fileCount) || 0}|${Number(sessStats.transcriptBytes) || 0}|${Number(sessStats.mediaBytes) || 0}|${Number(sessStats.tempSystemBytes) || 0}|${Number(sessStats.artifactOtherBytes) || 0}|${Number(sessStats.reclaimableBytes) || 0}|${Number(sessStats.draftCount) || 0}|${Number(sessStats.draftBytes) || 0}|${Number(sessStats.draftAttachmentCount) || 0}|${allowDraftQuickClear ? 1 : 0}|${modalState.popoverDraftBusy ? 1 : 0}|${modalState.busy ? 1 : 0}`;
      if (alreadyInTargetHost && topbarPopover && topbarPopover.isConnected !== false && topbarWrap._lastPillSig === pillSig) {
        if (topbarPopover.getAttribute('data-open') === 'true') positionTopbarPopover();
        return topbarWrap;
      }

      if (!topbarWrap || topbarWrap.isConnected === false || !topbarPopover || topbarPopover.isConnected === false) {
        if (topbarWrap) { try { topbarWrap.remove(); } catch { } }
        if (topbarPopover) { try { topbarPopover.remove(); } catch { } }

        topbarWrap = doc.createElement('div');
        topbarWrap.id = TOPBAR_WRAP_ID;
        topbarWrap.setAttribute('data-ag-ws-owned', 'true');

        topbarPill = doc.createElement('button');
        topbarPill.type = 'button';
        topbarPill.id = TOPBAR_PILL_ID;
        topbarPill.setAttribute('data-ag-ws-owned', 'true');
        topbarPill.setAttribute('aria-haspopup', 'true');
        topbarPill.setAttribute('aria-controls', TOPBAR_POPOVER_ID);
        topbarPill.setAttribute('aria-expanded', 'false');
        topbarPill.innerHTML = `${SVG_ICONS.drive}<span class="ag-topbar-storage-text"></span>`;

        topbarPopover = doc.createElement('div');
        topbarPopover.id = TOPBAR_POPOVER_ID;
        topbarPopover.setAttribute('role', 'region');
        topbarPopover.setAttribute('data-ag-ws-owned', 'true');

        topbarPill.addEventListener('click', (ev) => {
          ev?.preventDefault?.();
          ev?.stopPropagation?.();
          const isOpen = topbarPopover.getAttribute('data-open') === 'true';
          if (isOpen) closeTopbarPopover();
          else openTopbarPopover();
        });

        const scheduleHoverClose = () => {
          clearPopoverHoverTimer();
          popoverHoverCloseTimer = setTimeout(() => {
            closeTopbarPopover({ restoreFocus: false });
          }, 160);
        };

        topbarWrap.addEventListener('mouseenter', () => openTopbarPopover());
        topbarWrap.addEventListener('mouseleave', scheduleHoverClose);
        topbarPopover.addEventListener('mouseenter', () => clearPopoverHoverTimer());
        topbarPopover.addEventListener('mouseleave', scheduleHoverClose);

        topbarWrap.appendChild(topbarPill);
        (doc.body || header).appendChild(topbarPopover);
      }

      const needsMountMigration = paneToolbar
        ? topbarWrap.parentElement !== paneToolbar
        : (topbarWrap.parentElement !== header && !nodeContainsSafe(header, topbarWrap));
      if (needsMountMigration) {
        if (topbarPopover && topbarPopover.getAttribute?.('data-open') === 'true') {
          closeTopbarPopover({ restoreFocus: false });
        }
        const titleEl = header.querySelector?.('[data-testid="breadcrumb-segment"], [data-testid="conversation-title"], .conv-title, h1, h2');
        const moreBtn = header.querySelector?.('[data-testid="titlebar-more-actions"]');
        const winControls = header.querySelector?.('[data-testid="custom-window-controls"]');
        if (paneToolbar && typeof paneToolbar.insertBefore === 'function') {
          paneToolbar.insertBefore(topbarWrap, paneToolbar.firstChild || null);
        } else if (titleEl && titleEl.parentElement && typeof titleEl.parentElement.insertBefore === 'function') {
          titleEl.parentElement.insertBefore(topbarWrap, titleEl.nextElementSibling || null);
        } else if (moreBtn && moreBtn.parentElement && typeof moreBtn.parentElement.insertBefore === 'function') {
          moreBtn.parentElement.insertBefore(topbarWrap, moreBtn);
        } else if (winControls && winControls.parentElement && typeof winControls.parentElement.insertBefore === 'function') {
          winControls.parentElement.insertBefore(topbarWrap, winControls);
        } else {
          header.appendChild(topbarWrap);
        }
      }

      topbarWrap.setAttribute('data-theme', theme);
      topbarPopover.setAttribute('data-theme', theme);
      topbarWrap.setAttribute('data-session-id', effectiveCid);
      topbarPill.setAttribute('aria-label', formatTemplate(copy.pillAria, { size: sizeText }));
      topbarPill.setAttribute('aria-expanded', topbarPopover.getAttribute('data-open') === 'true' ? 'true' : 'false');
      if (isLarge) {
        topbarPill.setAttribute('data-storage-warn', 'amber');
      } else {
        topbarPill.removeAttribute('data-storage-warn');
      }
      const textSpan = topbarPill.querySelector('.ag-topbar-storage-text');
      if (textSpan && textSpan.textContent !== sizeText) textSpan.textContent = sizeText;

      buildPopoverContent(topbarPopover, sessStats, copy, { allowDraftQuickClear });
      positionTopbarPopover();
      topbarWrap._lastPillSig = pillSig;
      if (sessionChanged && modalRoot && modalRoot.isConnected !== false) {
        renderCleanupModalContents();
      }
      return topbarWrap;
      } finally {
        isSyncingStorageDom = prevSyncing;
      }
    }

    function removeTopbarPill() {
      clearPopoverHoverTimer();
      if (topbarWrap) {
        try { topbarWrap.remove(); } catch { }
      }
      if (topbarPopover) {
        try { topbarPopover.remove(); } catch { }
      }
      topbarWrap = null;
      topbarPill = null;
      topbarPopover = null;
      try { doc?.getElementById?.(TOPBAR_WRAP_ID)?.remove?.(); } catch { }
      try { doc?.getElementById?.(TOPBAR_POPOVER_ID)?.remove?.(); } catch { }
    }

    function computeSelectedReclaimSummary() {
      let selectedCount = 0;
      let estimatedBytes = 0;
      for (const cid of modalState.selectedIds) {
        const item = storageSnapshot.sessionById[cid];
        if (!item) continue;
        selectedCount += 1;
        estimatedBytes += Math.max(0, Number(item.reclaimableBytes) || 0);
      }
      return { selectedCount, estimatedBytes };
    }

    function buildCleanupModalShell() {
      if (!modalRoot || !doc) return null;
      while (modalRoot.firstChild) {
        modalRoot.removeChild(modalRoot.firstChild);
      }

      const drawer = doc.createElement('div');
      drawer.className = 'ag-scc-drawer';
      drawer.setAttribute('role', 'dialog');
      drawer.setAttribute('aria-modal', 'true');
      drawer.setAttribute('tabindex', '-1');
      drawer.addEventListener('click', (ev) => ev?.stopPropagation?.());

      const header = doc.createElement('div');
      header.className = 'ag-scc-header';
      const titleBox = doc.createElement('div');
      titleBox.className = 'ag-scc-title-wrap';
      const titleRow = doc.createElement('div');
      titleRow.className = 'ag-scc-title-row';
      titleRow.innerHTML = `${SVG_ICONS.drive}<span></span>`;
      const titleSpan = titleRow.querySelector('span');
      const subRow = doc.createElement('div');
      subRow.className = 'ag-scc-subtitle';
      titleBox.appendChild(titleRow);
      titleBox.appendChild(subRow);

      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.id = 'ag-scc-close-btn';
      closeBtn.className = 'ag-scc-close-btn';
      closeBtn.innerHTML = SVG_ICONS.close;
      closeBtn.addEventListener('click', () => {
        if (!modalState.busy) closeCleanupCenter();
      });
      header.appendChild(titleBox);
      header.appendChild(closeBtn);
      drawer.appendChild(header);

      const overview = doc.createElement('div');
      overview.className = 'ag-scc-overview';
      const kpiGrid = doc.createElement('div');
      kpiGrid.className = 'ag-scc-kpi-grid';

      const makeKpi = (id, tone = '') => {
        const card = doc.createElement('div');
        card.className = 'ag-scc-kpi-card';
        const lb = doc.createElement('div');
        lb.className = 'ag-scc-kpi-label';
        const vl = doc.createElement('div');
        vl.id = id;
        vl.className = 'ag-scc-kpi-val';
        if (tone) vl.setAttribute('data-tone', tone);
        const sb = doc.createElement('div');
        sb.className = 'ag-scc-kpi-sub';
        card.appendChild(lb);
        card.appendChild(vl);
        card.appendChild(sb);
        return { card, lb, vl, sb };
      };

      const totalKpi = makeKpi('ag-scc-total-bytes');
      const reclaimKpi = makeKpi('ag-scc-reclaimable-bytes', 'amber');
      const protectedKpi = makeKpi('ag-scc-protected-bytes');
      kpiGrid.appendChild(totalKpi.card);
      kpiGrid.appendChild(reclaimKpi.card);
      kpiGrid.appendChild(protectedKpi.card);
      overview.appendChild(kpiGrid);

      const globalSegBar = doc.createElement('div');
      globalSegBar.id = 'ag-scc-global-seg-bar';
      globalSegBar.className = 'ag-st-seg-bar';
      overview.appendChild(globalSegBar);

      const legend = doc.createElement('div');
      legend.className = 'ag-scc-legend';
      overview.appendChild(legend);
      drawer.appendChild(overview);

      const healthBar = doc.createElement('div');
      healthBar.id = 'ag-scc-health-advisor-bar';
      healthBar.className = 'ag-scc-health-bar';

      const healthLeft = doc.createElement('div');
      healthLeft.className = 'ag-scc-health-left';

      const healthTitle = doc.createElement('span');
      healthTitle.className = 'ag-scc-health-title';
      healthTitle.innerHTML = `${SVG_ICONS.pulse}<span></span>`;
      const healthTitleSpan = healthTitle.querySelector('span');

      const gradeBadge = doc.createElement('span');
      gradeBadge.id = 'ag-scc-health-grade-badge';
      gradeBadge.className = 'ag-scc-health-badge';

      const healthMeta = doc.createElement('span');
      healthMeta.id = 'ag-scc-health-summary-text';
      healthMeta.className = 'ag-scc-health-meta';

      healthLeft.appendChild(healthTitle);
      healthLeft.appendChild(gradeBadge);
      healthLeft.appendChild(healthMeta);
      healthBar.appendChild(healthLeft);

      const healthActions = doc.createElement('div');
      healthActions.className = 'ag-scc-health-actions';

      const hugeChipBtn = doc.createElement('button');
      hugeChipBtn.type = 'button';
      hugeChipBtn.id = 'ag-scc-filter-huge-chip';
      hugeChipBtn.className = 'ag-scc-chip-btn';
      hugeChipBtn.innerHTML = `${SVG_ICONS.filter}<span></span>`;
      hugeChipBtn.addEventListener('click', () => {
        modalState.onlyHugeSessions = !modalState.onlyHugeSessions;
        if (modalState.onlyHugeSessions && modalState.sortBy !== 'total') {
          modalState.sortBy = 'total';
        }
        renderCleanupModalContents();
      });
      healthActions.appendChild(hugeChipBtn);

      const copyHealthBtn = doc.createElement('button');
      copyHealthBtn.type = 'button';
      copyHealthBtn.id = 'ag-scc-copy-health-btn';
      copyHealthBtn.className = 'ag-scc-chip-btn';
      copyHealthBtn.innerHTML = `${SVG_ICONS.copy}<span></span>`;
      copyHealthBtn.addEventListener('click', async () => {
        const copyNow = getCopy();
        const freshReport = buildFrontendHealthReport(storageSnapshot, { copy: copyNow });
        const mdText = freshReport.markdownSummary;
        const feedbackMsg = formatTemplate(copyNow.copiedHealthFeedback, {
          count: storageSnapshot.sessions.length,
          size: formatFullBytes(freshReport.totalBytes)
        });

        const applyCopiedState = () => {
          modalState.lastCopiedHealthMarkdown = mdText;
          modalState.copiedRecently = true;
          modalState.feedbackText = feedbackMsg;
          if (copiedResetTimer) clearTimeout(copiedResetTimer);
          copiedResetTimer = setTimeout(() => {
            copiedResetTimer = null;
            modalState.copiedRecently = false;
            if (!disposed && modalRoot && modalRoot.isConnected !== false) {
              renderCleanupModalContents();
            }
          }, 1800);
          copiedResetTimer?.unref?.();
          if (!disposed && modalRoot && modalRoot.isConnected !== false) {
            renderCleanupModalContents();
          }
        };

        const revertCopiedState = () => {
          if (copiedResetTimer) {
            clearTimeout(copiedResetTimer);
            copiedResetTimer = null;
          }
          modalState.copiedRecently = false;
          if (modalState.feedbackText === feedbackMsg) {
            modalState.feedbackText = '';
          }
          if (!disposed && modalRoot && modalRoot.isConnected !== false) {
            renderCleanupModalContents();
          }
        };

        if (typeof options.onCopyHealthReport === 'function' && typeof options.writeClipboard !== 'function') {
          let syncCallbackOk = false;
          let callbackResult = null;
          try {
            callbackResult = options.onCopyHealthReport(mdText, freshReport);
            syncCallbackOk = callbackResult !== false;
          } catch {
            syncCallbackOk = false;
          }
          const clipPromise = writeTextToClipboard(mdText).catch(() => false);
          if (syncCallbackOk && !(callbackResult && typeof callbackResult.then === 'function')) {
            applyCopiedState();
            const clipOk = await clipPromise;
            if (!disposed && !clipOk) {
              revertCopiedState();
            }
            return;
          }
          let asyncCallbackOk = syncCallbackOk;
          if (callbackResult && typeof callbackResult.then === 'function') {
            try {
              asyncCallbackOk = (await callbackResult) !== false;
            } catch {
              asyncCallbackOk = false;
            }
          }
          const clipOk = await clipPromise;
          if (disposed || !asyncCallbackOk || !clipOk) return;
          applyCopiedState();
          return;
        }

        let copiedOk = false;
        try {
          copiedOk = await writeTextToClipboard(mdText);
        } catch {
          copiedOk = false;
        }
        if (disposed || !copiedOk) return;
        try {
          if (typeof options.onCopyHealthReport === 'function') {
            options.onCopyHealthReport(mdText, freshReport);
          }
        } catch { }
        applyCopiedState();
      });
      healthActions.appendChild(copyHealthBtn);

      healthBar.appendChild(healthActions);
      drawer.appendChild(healthBar);

      const draftsBar = doc.createElement('div');
      draftsBar.id = 'ag-scc-plugin-drafts-bar';
      draftsBar.className = 'ag-scc-plugin-bar ag-scc-plugin-drafts-bar';

      const draftsLeft = doc.createElement('div');
      draftsLeft.className = 'ag-scc-plugin-left';
      const draftsTitle = doc.createElement('span');
      draftsTitle.className = 'ag-scc-plugin-title';
      draftsTitle.innerHTML = `${SVG_ICONS.draft}<span></span>`;
      const draftsTitleSpan = draftsTitle.querySelector('span');
      const draftsMeta = doc.createElement('span');
      draftsMeta.id = 'ag-scc-plugin-drafts-summary';
      draftsMeta.className = 'ag-scc-plugin-meta';
      draftsLeft.appendChild(draftsTitle);
      draftsLeft.appendChild(draftsMeta);
      draftsBar.appendChild(draftsLeft);

      const draftsActions = doc.createElement('div');
      draftsActions.className = 'ag-scc-plugin-actions';

      const clearCurrentDraftBtn = doc.createElement('button');
      clearCurrentDraftBtn.type = 'button';
      clearCurrentDraftBtn.id = 'ag-scc-clear-current-draft-btn';
      clearCurrentDraftBtn.className = 'ag-scc-chip-btn';
      clearCurrentDraftBtn.addEventListener('click', () => {
        resetClearDraftsArm();
        const target = resolveActiveDraftTarget();
        if (!target) {
          if (modalState.renderedCurrentDraftSig) {
            modalState.feedbackText = getCopy().sessionSwitchedAbortMsg;
            renderCleanupModalContents();
          }
          return;
        }
        if (modalState.renderedCurrentDraftSig && target.targetKeySig !== modalState.renderedCurrentDraftSig) {
          modalState.feedbackText = getCopy().sessionSwitchedAbortMsg;
          renderCleanupModalContents();
          return;
        }
        handleReclaimDrafts(target.kind === 'scope' ? 'scopes' : 'sessions', {
          conversationIds: target.kind === 'session' && target.conversationId ? [target.conversationId] : [],
          scopeKeys: target.scopeKeys,
          expectedSessionId: target.kind === 'session' ? target.conversationId : '',
          expectedScopeKeys: target.scopeKeys,
          isCurrentSession: true
        });
      });
      draftsActions.appendChild(clearCurrentDraftBtn);

      const pruneOrphanDraftsBtn = doc.createElement('button');
      pruneOrphanDraftsBtn.type = 'button';
      pruneOrphanDraftsBtn.id = 'ag-scc-prune-orphan-drafts-btn';
      pruneOrphanDraftsBtn.className = 'ag-scc-chip-btn';
      pruneOrphanDraftsBtn.addEventListener('click', () => {
        resetClearDraftsArm();
        handleReclaimDrafts('orphans');
      });
      draftsActions.appendChild(pruneOrphanDraftsBtn);

      const clearAllDraftsBtn = doc.createElement('button');
      clearAllDraftsBtn.type = 'button';
      clearAllDraftsBtn.id = 'ag-scc-clear-all-drafts-btn';
      clearAllDraftsBtn.className = 'ag-scc-chip-btn';
      clearAllDraftsBtn.setAttribute('data-tone', 'danger');
      clearAllDraftsBtn.addEventListener('click', () => {
        if (modalState.busy) return;
        if (!modalState.clearDraftsArmed) {
          modalState.clearDraftsArmed = true;
          if (clearDraftsArmTimer) clearTimeout(clearDraftsArmTimer);
          clearDraftsArmTimer = setTimeout(() => {
            clearDraftsArmTimer = null;
            modalState.clearDraftsArmed = false;
            if (!disposed && modalRoot && modalRoot.isConnected !== false) {
              renderCleanupModalContents();
            }
          }, 5000);
          clearDraftsArmTimer?.unref?.();
          renderCleanupModalContents();
          return;
        }
        resetClearDraftsArm();
        handleReclaimDrafts('all');
      });
      draftsActions.appendChild(clearAllDraftsBtn);

      draftsBar.appendChild(draftsActions);
      drawer.appendChild(draftsBar);

      const toolbar = doc.createElement('div');
      toolbar.className = 'ag-scc-toolbar';

      const sortGroup = doc.createElement('div');
      sortGroup.className = 'ag-scc-sort-group';
      const sortButtons = new Map();
      for (const sortKey of ['total', 'media', 'reclaimable']) {
        const sBtn = doc.createElement('button');
        sBtn.type = 'button';
        sBtn.className = 'ag-scc-sort-btn';
        sBtn.setAttribute('data-ag-scc-sort', sortKey);
        sBtn.setAttribute('aria-pressed', modalState.sortBy === sortKey ? 'true' : 'false');
        sBtn.addEventListener('click', () => {
          modalState.sortBy = (sortKey !== 'total' && modalState.sortBy === sortKey) ? 'total' : sortKey;
          renderCleanupModalContents();
        });
        sortGroup.appendChild(sBtn);
        sortButtons.set(sortKey, sBtn);
      }
      toolbar.appendChild(sortGroup);

      const rightControls = doc.createElement('div');
      rightControls.className = 'ag-scc-toolbar-right';

      const searchBox = doc.createElement('div');
      searchBox.className = 'ag-scc-search-box';
      searchBox.innerHTML = SVG_ICONS.search;
      const searchInput = doc.createElement('input');
      searchInput.type = 'search';
      searchInput.id = 'ag-scc-search-input';
      searchInput.className = 'ag-scc-search-input';
      searchInput.value = modalState.searchQuery;
      searchInput.addEventListener('compositionstart', () => {
        searchComposing = true;
      });
      searchInput.addEventListener('compositionend', () => {
        searchComposing = false;
        modalState.searchQuery = String(searchInput.value || '');
        if (modalRefs) {
          renderSessionListAndFooter(modalRefs.listContainer, modalRefs.selectedInfoEl, modalRefs.reclaimBtn);
        }
      });
      searchInput.addEventListener('blur', () => {
        searchComposing = false;
      });
      searchInput.addEventListener('input', () => {
        modalState.searchQuery = String(searchInput.value || '');
        if (modalRefs) {
          renderSessionListAndFooter(modalRefs.listContainer, modalRefs.selectedInfoEl, modalRefs.reclaimBtn);
        }
      });
      searchBox.appendChild(searchInput);
      rightControls.appendChild(searchBox);

      const selectAllBtn = doc.createElement('button');
      selectAllBtn.type = 'button';
      selectAllBtn.id = 'ag-scc-select-all-btn';
      selectAllBtn.className = 'ag-scc-select-btn';
      selectAllBtn.addEventListener('click', () => {
        const reclaimableIds = storageSnapshot.sessions
          .filter((s) => (Number(s.reclaimableBytes) || 0) > 0)
          .map((s) => s.conversationId);
        const allReclaimableSelected = reclaimableIds.length > 0
          && reclaimableIds.every((id) => modalState.selectedIds.has(id));
        if (allReclaimableSelected) {
          modalState.selectedIds.clear();
        } else {
          for (const id of reclaimableIds) modalState.selectedIds.add(id);
        }
        renderCleanupModalContents();
      });
      rightControls.appendChild(selectAllBtn);

      toolbar.appendChild(rightControls);
      drawer.appendChild(toolbar);

      const listContainer = doc.createElement('div');
      listContainer.id = 'ag-scc-session-list';
      listContainer.className = 'ag-scc-list';
      drawer.appendChild(listContainer);

      const feedbackBar = doc.createElement('div');
      feedbackBar.id = 'ag-scc-feedback-bar';
      feedbackBar.className = 'ag-scc-feedback';
      const fbMsg = doc.createElement('span');
      fbMsg.id = 'ag-scc-feedback-msg';
      feedbackBar.appendChild(fbMsg);
      drawer.appendChild(feedbackBar);

      const footer = doc.createElement('div');
      footer.className = 'ag-scc-footer';
      const selectedInfoEl = doc.createElement('div');
      selectedInfoEl.id = 'ag-scc-selected-info';
      selectedInfoEl.className = 'ag-scc-selected-info';

      const reclaimBtn = doc.createElement('button');
      reclaimBtn.type = 'button';
      reclaimBtn.id = 'ag-scc-reclaim-btn';
      reclaimBtn.className = 'ag-scc-primary-btn';
      reclaimBtn.innerHTML = `${SVG_ICONS.cleanup}<span></span>`;
      reclaimBtn.addEventListener('click', () => {
        handleExecuteReclaim();
      });

      footer.appendChild(selectedInfoEl);
      footer.appendChild(reclaimBtn);
      drawer.appendChild(footer);

      modalRoot.appendChild(drawer);
      modalRefs = {
        drawer,
        titleSpan,
        subRow,
        closeBtn,
        totalKpi,
        reclaimKpi,
        protectedKpi,
        globalSegBar,
        legend,
        healthBar,
        healthTitleSpan,
        gradeBadge,
        healthMeta,
        hugeChipBtn,
        copyHealthBtn,
        draftsBar,
        draftsTitleSpan,
        draftsMeta,
        clearCurrentDraftBtn,
        pruneOrphanDraftsBtn,
        clearAllDraftsBtn,
        sortButtons,
        searchInput,
        selectAllBtn,
        listContainer,
        feedbackBar,
        fbMsg,
        undoBtn: null,
        selectedInfoEl,
        reclaimBtn
      };
      return modalRefs;
    }

    function renderCleanupModalContents() {
      if (!modalRoot || !doc) return;
      const copy = getCopy();
      const theme = resolveThemeNow();
      modalRoot.setAttribute('data-theme', theme);

      const hasMountedShell = Boolean(
        modalRefs
        && modalRefs.drawer
        && modalRefs.drawer.isConnected !== false
        && modalRefs.searchInput
        && modalRefs.searchInput.isConnected !== false
        && (typeof modalRoot.contains !== 'function' || modalRoot.contains(modalRefs.searchInput))
      );
      if (!hasMountedShell) {
        buildCleanupModalShell();
      }
      if (!modalRefs) return;

      if (modalRefs.titleSpan) modalRefs.titleSpan.textContent = copy.modalTitle;
      modalRefs.subRow.textContent = copy.modalSubtitle;
      modalRefs.closeBtn.setAttribute('aria-label', copy.closeAria);

      const totals = storageSnapshot.totals;
      const protectedAndArtifactBytes = (Number(totals.transcriptBytes) || 0)
        + (Number(totals.mediaBytes) || 0)
        + (Number(totals.artifactOtherBytes) || 0);

      modalRefs.totalKpi.lb.textContent = copy.overviewTotalLabel;
      modalRefs.totalKpi.vl.textContent = formatFullBytes(totals.totalBytes);
      modalRefs.totalKpi.sb.textContent = formatTemplate(copy.overviewSessionCount, {
        count: Number(totals.sessionCount) || storageSnapshot.sessions.length,
        files: Number(totals.fileCount) || 0
      });

      modalRefs.reclaimKpi.lb.textContent = copy.overviewReclaimLabel;
      modalRefs.reclaimKpi.vl.textContent = formatFullBytes(totals.reclaimableBytes);
      modalRefs.reclaimKpi.sb.textContent = copy.overviewReclaimHint;

      modalRefs.protectedKpi.lb.textContent = copy.overviewProtectedLabel;
      modalRefs.protectedKpi.vl.textContent = formatFullBytes(protectedAndArtifactBytes);
      modalRefs.protectedKpi.sb.textContent = copy.overviewProtectedHint;

      renderSegmentedBarParts(doc, modalRefs.globalSegBar, totals);

      while (modalRefs.legend.firstChild) {
        modalRefs.legend.removeChild(modalRefs.legend.firstChild);
      }
      const globalPcts = computeCategoryPercentages(totals);
      const legendItems = [
        ['transcript', copy.catTranscript, totals.transcriptBytes, globalPcts.transcriptPct],
        ['media', copy.catMedia, totals.mediaBytes, globalPcts.mediaPct],
        ['temp', copy.catTemp, totals.tempSystemBytes, globalPcts.tempPct],
        ['artifact', copy.catArtifact, totals.artifactOtherBytes, globalPcts.artifactPct]
      ];
      for (const [cat, lb, bytes, pct] of legendItems) {
        const isPressed = modalState.categoryFilter === cat;
        const item = doc.createElement('button');
        item.type = 'button';
        item.className = 'ag-scc-legend-item';
        item.setAttribute('data-ag-scc-legend-cat', cat);
        item.setAttribute('data-active', isPressed ? 'true' : 'false');
        item.setAttribute('aria-pressed', isPressed ? 'true' : 'false');
        const dot = doc.createElement('span');
        dot.className = 'ag-st-dot';
        dot.setAttribute('data-cat', cat);
        const text = doc.createElement('span');
        text.textContent = `${lb}: ${formatFullBytes(bytes)} (${pct}%)`;
        item.appendChild(dot);
        item.appendChild(text);
        item.addEventListener('click', () => {
          modalState.categoryFilter = modalState.categoryFilter === cat ? '' : cat;
          renderCleanupModalContents();
        });
        modalRefs.legend.appendChild(item);
      }

      const healthReport = buildFrontendHealthReport(storageSnapshot, { copy });
      modalRefs.healthBar.setAttribute('data-health-grade', healthReport.grade);
      if (modalRefs.healthTitleSpan) modalRefs.healthTitleSpan.textContent = copy.healthBarLabel;
      modalRefs.gradeBadge.setAttribute('data-grade', healthReport.grade);
      modalRefs.gradeBadge.textContent = healthReport.gradeLabel;

      const diagBase = formatTemplate(copy.healthDiagMetrics, {
        huge: healthReport.hugeSessionCount,
        media: healthReport.heavyMediaSessionCount,
        reclaim: formatFullBytes(healthReport.reclaimableBytes)
      });
      if (healthReport.topHugeSessions.length > 0) {
        const topSummary = healthReport.topHugeSessions
          .slice(0, 2)
          .map((s) => `${s.title || knownTitlesById.get(s.conversationId) || s.conversationId} (${formatCompactBytes(s.totalBytes)})`)
          .join(' / ');
        modalRefs.healthMeta.textContent = `${diagBase} · ${formatTemplate(copy.healthTopPrefix, { items: topSummary })}`;
      } else {
        modalRefs.healthMeta.textContent = diagBase;
      }

      modalRefs.hugeChipBtn.setAttribute('data-active', modalState.onlyHugeSessions ? 'true' : 'false');
      modalRefs.hugeChipBtn.setAttribute('aria-pressed', modalState.onlyHugeSessions ? 'true' : 'false');
      const hugeChipLabel = modalRefs.hugeChipBtn.querySelector('span');
      if (hugeChipLabel) {
        hugeChipLabel.textContent = healthReport.hugeSessionCount > 0
          ? formatTemplate(copy.filterHugeChipWithCount, { count: healthReport.hugeSessionCount })
          : copy.filterHugeChip;
      }

      if (modalState.copiedRecently) modalRefs.copyHealthBtn.setAttribute('data-copied', 'true');
      else modalRefs.copyHealthBtn.removeAttribute('data-copied');
      modalRefs.copyHealthBtn.innerHTML = `${modalState.copiedRecently ? SVG_ICONS.check : SVG_ICONS.copy}<span></span>`;
      const copyBtnLabel = modalRefs.copyHealthBtn.querySelector('span');
      if (copyBtnLabel) {
        copyBtnLabel.textContent = modalState.copiedRecently ? copy.copiedHealthBtn : copy.copyHealthBtn;
      }

      if (modalRefs.draftsBar) {
        const ps = storageSnapshot.pluginStorage || null;
        const drInfo = ps && ps.drafts ? ps.drafts : null;
        const drCount = Math.max(0, Number(drInfo?.totalCount) || 0);
        const drBytes = Math.max(0, Number(drInfo?.bytes) || 0);
        const drFiles = Math.max(0, Number(drInfo?.attachmentCount) || 0);
        const drOrphanCount = Math.max(0, Number(drInfo?.orphanCount) || 0);
        const drOrphanBytes = Math.max(0, Number(drInfo?.orphanBytes) || 0);
        const drUnrefBytes = Math.max(0, Number(drInfo?.unreferencedBytes) || 0);
        const drUnavailable = Boolean(drInfo?.unavailable);
        const drIsCustom = Boolean(drInfo?.isCustom);
        const canReclaimBackend = typeof options.onReclaimStorage === 'function';
        const activeDraftTarget = resolveActiveDraftTarget();

        if (modalRefs.draftsTitleSpan) modalRefs.draftsTitleSpan.textContent = copy.pluginDraftsLabel;
        if (modalRefs.draftsMeta) {
          let summaryText = '';
          if (drUnavailable) {
            summaryText = copy.pluginDraftsUnavailable;
          } else if (drOrphanCount > 0) {
            summaryText = drFiles > 0
              ? formatTemplate(copy.pluginDraftsSummaryWithOrphans, {
                  count: drCount,
                  size: formatFullBytes(drBytes),
                  files: drFiles,
                  orphans: drOrphanCount,
                  orphanSize: formatFullBytes(drOrphanBytes)
                })
              : formatTemplate(copy.pluginDraftsSummaryWithOrphansNoFiles, {
                  count: drCount,
                  size: formatFullBytes(drBytes),
                  orphans: drOrphanCount,
                  orphanSize: formatFullBytes(drOrphanBytes)
                });
          } else if (drCount > 0) {
            summaryText = drFiles > 0
              ? formatTemplate(copy.pluginDraftsSummaryClean, {
                  count: drCount,
                  size: formatFullBytes(drBytes),
                  files: drFiles
                })
              : formatTemplate(copy.pluginDraftsSummaryTextOnly, {
                  count: drCount,
                  size: formatFullBytes(drBytes)
                });
          } else if (drUnrefBytes > 0) {
            summaryText = formatTemplate(copy.pluginDraftsSummaryTextOnly, {
              count: 0,
              size: formatFullBytes(drBytes)
            });
          } else {
            summaryText = copy.pluginDraftsSummaryEmpty;
          }
          if (drIsCustom && !drUnavailable) {
            summaryText += ` · ${copy.pluginDraftsCustomTag}`;
          }
          modalRefs.draftsMeta.textContent = summaryText;
          modalRefs.draftsMeta.setAttribute('title', summaryText);
        }
        if (modalRefs.clearCurrentDraftBtn) {
          const hasCurrentDraft = Boolean(activeDraftTarget && !drUnavailable);
          modalState.renderedCurrentDraftSig = hasCurrentDraft ? String(activeDraftTarget.targetKeySig || '') : '';
          modalState.renderedCurrentDraftKind = hasCurrentDraft ? String(activeDraftTarget.kind || '') : '';
          modalRefs.clearCurrentDraftBtn.disabled = modalState.busy || !canReclaimBackend || !hasCurrentDraft;
          modalRefs.clearCurrentDraftBtn.textContent = hasCurrentDraft
            ? formatTemplate(copy.clearCurrentDraftBtn, { size: formatFullBytes(activeDraftTarget.bytes) })
            : copy.clearCurrentDraftEmptyBtn;
          if (hasCurrentDraft) {
            const targetDisplay = activeDraftTarget.targetLabel
              || (activeDraftTarget.kind === 'scope' ? copy.newChatTargetLabel : activeDraftTarget.conversationId);
            modalRefs.clearCurrentDraftBtn.setAttribute('data-active', 'true');
            modalRefs.clearCurrentDraftBtn.setAttribute('data-ag-target-scope-sig', modalState.renderedCurrentDraftSig);
            modalRefs.clearCurrentDraftBtn.setAttribute('title', formatTemplate(copy.currentDraftTargetTitle, { target: targetDisplay }));
          } else {
            modalRefs.clearCurrentDraftBtn.removeAttribute('data-active');
            modalRefs.clearCurrentDraftBtn.removeAttribute('data-ag-target-scope-sig');
            modalRefs.clearCurrentDraftBtn.removeAttribute('title');
          }
        }
        if (modalRefs.pruneOrphanDraftsBtn) {
          const orphanUnavailable = Boolean(drInfo?.orphanDetectionUnavailable);
          const hasOrphanWork = !drUnavailable && !orphanUnavailable && (drOrphanCount > 0 || drUnrefBytes > 0);
          modalRefs.pruneOrphanDraftsBtn.disabled = modalState.busy || !canReclaimBackend || !hasOrphanWork;
          modalRefs.pruneOrphanDraftsBtn.textContent = drOrphanCount > 0
            ? formatTemplate(copy.pruneOrphanDraftsBtn, { count: drOrphanCount })
            : (drUnrefBytes > 0
              ? formatTemplate(copy.pruneOrphanDraftsBtn, { count: formatFullBytes(drUnrefBytes) })
              : copy.pruneOrphanDraftsEmptyBtn);
          if (hasOrphanWork) modalRefs.pruneOrphanDraftsBtn.setAttribute('data-active', 'true');
          else modalRefs.pruneOrphanDraftsBtn.removeAttribute('data-active');
        }
        if (modalRefs.clearAllDraftsBtn) {
          const hasAnyDrafts = drCount > 0 || Math.max(0, Number(drInfo?.dataDirBytes) || 0) > 0 || drUnavailable;
          if (!hasAnyDrafts && modalState.clearDraftsArmed) {
            resetClearDraftsArm();
          }
          modalRefs.clearAllDraftsBtn.disabled = modalState.busy || !canReclaimBackend || !hasAnyDrafts;
          modalRefs.clearAllDraftsBtn.textContent = modalState.clearDraftsArmed
            ? copy.clearAllDraftsConfirmBtn
            : copy.clearAllDraftsBtn;
          if (modalState.clearDraftsArmed) {
            modalRefs.clearAllDraftsBtn.setAttribute('data-armed', 'true');
          } else {
            modalRefs.clearAllDraftsBtn.removeAttribute('data-armed');
          }
        }
      }

      const sortLabels = {
        total: copy.sortByTotal,
        media: copy.sortByMedia,
        reclaimable: copy.sortByReclaimable
      };
      for (const [sortKey, sBtn] of modalRefs.sortButtons.entries()) {
        const isActive = modalState.sortBy === sortKey;
        sBtn.setAttribute('data-active', isActive ? 'true' : 'false');
        sBtn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        sBtn.textContent = sortLabels[sortKey];
      }

      modalRefs.searchInput.placeholder = copy.searchPlaceholder;
      if (doc.activeElement === modalRefs.searchInput || searchComposing) {
        modalState.searchQuery = String(modalRefs.searchInput.value || '');
      } else if (modalRefs.searchInput.value !== modalState.searchQuery) {
        modalRefs.searchInput.value = modalState.searchQuery;
      }

      const reclaimableIds = storageSnapshot.sessions
        .filter((s) => (Number(s.reclaimableBytes) || 0) > 0)
        .map((s) => s.conversationId);
      const allReclaimableSelected = reclaimableIds.length > 0
        && reclaimableIds.every((id) => modalState.selectedIds.has(id));
      modalRefs.selectAllBtn.textContent = allReclaimableSelected ? copy.deselectAll : copy.selectAllReclaimable;

      modalRefs.feedbackBar.hidden = !modalState.feedbackText;
      modalRefs.fbMsg.textContent = modalState.feedbackText;

      if (modalState.lastTxId) {
        if (!modalRefs.undoBtn || modalRefs.undoBtn.isConnected === false) {
          const undoBtn = doc.createElement('button');
          undoBtn.type = 'button';
          undoBtn.id = 'ag-scc-undo-restore-btn';
          undoBtn.className = 'ag-scc-undo-btn';
          undoBtn.innerHTML = `${SVG_ICONS.undo}<span></span>`;
          undoBtn.addEventListener('click', () => {
            if (modalState.lastTxId) {
              handleRestoreTransaction(modalState.lastTxId);
            }
          });
          modalRefs.feedbackBar.appendChild(undoBtn);
          modalRefs.undoBtn = undoBtn;
        }
        modalRefs.undoBtn.disabled = modalState.busy;
        const undoLabel = modalRefs.undoBtn.querySelector('span');
        if (undoLabel) undoLabel.textContent = copy.undoRestoreBtn;
      } else if (modalRefs.undoBtn) {
        try { modalRefs.undoBtn.remove(); } catch { }
        modalRefs.undoBtn = null;
      }

      renderSessionListAndFooter(modalRefs.listContainer, modalRefs.selectedInfoEl, modalRefs.reclaimBtn);
    }

    function renderSessionListAndFooter(listContainer, selectedInfoEl, reclaimBtn) {
      if (!listContainer || !doc) return;
      const copy = getCopy();
      while (listContainer.firstChild) {
        listContainer.removeChild(listContainer.firstChild);
      }

      const sorted = sortCleanupSessions(
        storageSnapshot.sessions,
        modalState.sortBy,
        modalState.searchQuery,
        {
          onlyHuge: modalState.onlyHugeSessions,
          categoryFilter: modalState.categoryFilter,
          hugeThresholdBytes: LARGE_SESSION_WARN_BYTES
        }
      );

      if (sorted.length === 0) {
        const emptyEl = doc.createElement('div');
        emptyEl.className = 'ag-scc-empty';
        emptyEl.textContent = modalState.onlyHugeSessions && !modalState.searchQuery
          ? copy.emptyHugeSessions
          : copy.emptySessions;
        listContainer.appendChild(emptyEl);
      } else {
        for (const sess of sorted) {
          const cid = sess.conversationId;
          const reclaimBytes = Math.max(0, Number(sess.reclaimableBytes) || 0);
          const totalBytes = Math.max(0, Number(sess.totalBytes) || 0);
          const isLarge = totalBytes >= LARGE_SESSION_WARN_BYTES;
          const displayTitle = sess.title || knownTitlesById.get(cid) || cid;

          const row = doc.createElement('label');
          row.className = 'ag-scc-row';
          row.setAttribute('data-session-row-id', cid);

          const checkbox = doc.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.className = 'ag-scc-row-checkbox';
          checkbox.setAttribute('data-session-id', cid);
          checkbox.checked = modalState.selectedIds.has(cid);
          checkbox.disabled = modalState.busy || reclaimBytes <= 0;
          checkbox.addEventListener('change', () => {
            if (checkbox.checked) modalState.selectedIds.add(cid);
            else modalState.selectedIds.delete(cid);
            updateFooterControls(selectedInfoEl, reclaimBtn);
          });
          row.appendChild(checkbox);

          const main = doc.createElement('div');
          main.className = 'ag-scc-row-main';

          const top = doc.createElement('div');
          top.className = 'ag-scc-row-top';
          const titleSpan = doc.createElement('span');
          titleSpan.className = 'ag-scc-row-title';
          titleSpan.textContent = displayTitle;
          const sizeSpan = doc.createElement('span');
          sizeSpan.className = 'ag-scc-row-size';
          if (isLarge) sizeSpan.setAttribute('data-storage-warn', 'amber');
          sizeSpan.textContent = formatFullBytes(totalBytes);
          top.appendChild(titleSpan);
          top.appendChild(sizeSpan);
          main.appendChild(top);

          const miniBar = doc.createElement('div');
          miniBar.className = 'ag-st-seg-bar';
          miniBar.style.height = '5px';
          miniBar.style.marginBottom = '4px';
          renderSegmentedBarParts(doc, miniBar, sess);
          main.appendChild(miniBar);

          const meta = doc.createElement('div');
          meta.className = 'ag-scc-row-meta';
          const leftMetaWrap = doc.createElement('span');
          const mediaSpan = doc.createElement('span');
          mediaSpan.textContent = `${copy.catTranscript}: ${formatFullBytes(sess.transcriptBytes)} · ${formatTemplate(copy.rowMediaMeta, { size: formatFullBytes(sess.mediaBytes) })}`;
          leftMetaWrap.appendChild(mediaSpan);
          if (isHeavyMediaSession(sess)) {
            const mediaPct = Math.round(((Number(sess.mediaBytes) || 0) / Math.max(1, totalBytes)) * 100);
            const heavyPill = doc.createElement('span');
            heavyPill.className = 'ag-scc-heavy-media-pill';
            heavyPill.setAttribute('data-ag-heavy-media', 'true');
            heavyPill.textContent = formatTemplate(copy.heavyMediaTag, { pct: mediaPct });
            leftMetaWrap.appendChild(heavyPill);
          }
          const rowDraftCount = Math.max(0, Number(sess.draftCount) || 0);
          const rowDraftBytes = Math.max(0, Number(sess.draftBytes) || 0);
          const rowDraftFiles = Math.max(0, Number(sess.draftAttachmentCount) || 0);
          if (rowDraftCount > 0 || rowDraftBytes > 0) {
            const draftPill = doc.createElement('span');
            draftPill.className = 'ag-scc-draft-pill';
            draftPill.setAttribute('data-ag-session-draft-pill', 'true');
            draftPill.textContent = rowDraftFiles > 0
              ? formatTemplate(copy.rowDraftPillWithFiles, { size: formatFullBytes(rowDraftBytes), files: rowDraftFiles })
              : formatTemplate(copy.rowDraftPill, { size: formatFullBytes(rowDraftBytes) });
            leftMetaWrap.appendChild(draftPill);
          }
          meta.appendChild(leftMetaWrap);

          const rightMetaWrap = doc.createElement('span');
          rightMetaWrap.className = 'ag-scc-row-right-meta';
          if ((rowDraftCount > 0 || rowDraftBytes > 0) && typeof options.onReclaimStorage === 'function') {
            const clearRowDraftBtn = doc.createElement('button');
            clearRowDraftBtn.type = 'button';
            clearRowDraftBtn.className = 'ag-scc-row-draft-btn';
            clearRowDraftBtn.setAttribute('data-ag-clear-session-draft-id', cid);
            clearRowDraftBtn.disabled = modalState.busy;
            clearRowDraftBtn.textContent = copy.rowClearDraftBtn;
            clearRowDraftBtn.addEventListener('click', (ev) => {
              ev?.preventDefault?.();
              ev?.stopPropagation?.();
              resetClearDraftsArm();
              const activeCidNow = resolveActiveConversationIdNow();
              const ownedRowScopes = (Array.isArray(sess.draftScopeKeys) ? sess.draftScopeKeys : [])
                .map((k) => String(k || '').trim())
                .filter((k) => k && k.toLowerCase() === cid.toLowerCase());
              handleReclaimDrafts('sessions', {
                conversationIds: [cid],
                scopeKeys: ownedRowScopes.length ? ownedRowScopes : [cid],
                isCurrentSession: Boolean(activeCidNow && activeCidNow.toLowerCase() === cid.toLowerCase())
              });
            });
            rightMetaWrap.appendChild(clearRowDraftBtn);
          }
          if (reclaimBytes > 0) {
            const recPill = doc.createElement('span');
            recPill.className = 'ag-scc-reclaim-pill';
            recPill.textContent = formatTemplate(copy.rowReclaimMeta, { size: formatFullBytes(reclaimBytes) });
            rightMetaWrap.appendChild(recPill);
          } else {
            const cleanSpan = doc.createElement('span');
            cleanSpan.textContent = copy.rowCleanMeta;
            rightMetaWrap.appendChild(cleanSpan);
          }
          meta.appendChild(rightMetaWrap);
          main.appendChild(meta);

          row.appendChild(main);
          listContainer.appendChild(row);
        }
      }

      updateFooterControls(selectedInfoEl, reclaimBtn);
    }

    function updateFooterControls(selectedInfoEl, reclaimBtn) {
      const copy = getCopy();
      const { selectedCount, estimatedBytes } = computeSelectedReclaimSummary();
      if (selectedInfoEl) {
        selectedInfoEl.textContent = formatTemplate(copy.selectedSummary, {
          count: selectedCount,
          size: formatFullBytes(estimatedBytes)
        });
      }
      if (reclaimBtn) {
        reclaimBtn.disabled = modalState.busy || selectedCount === 0 || estimatedBytes <= 0;
        const labelEl = reclaimBtn.querySelector('span');
        if (labelEl) {
          labelEl.textContent = modalState.busy ? copy.reclaimingBusy : copy.reclaimActionBtn;
        }
      }
    }

    async function refreshStatsFromProvider(refreshOpts = {}) {
      if (disposed || typeof options.fetchStorageStats !== 'function') return null;
      if (refreshInFlightPromise && refreshOpts?.force !== true) return refreshInFlightPromise;
      const nowMs = Date.now();
      if (
        refreshOpts && refreshOpts.passive === true && refreshOpts.force !== true
        && lastRefreshAtMs > 0
        && (nowMs - lastRefreshAtMs) < PASSIVE_REFRESH_COOLDOWN_MS
      ) {
        return storageSnapshot;
      }
      const mySeq = ++statsRequestSeq;
      const task = (async () => {
        try {
          const fresh = await Promise.resolve(options.fetchStorageStats());
          if (disposed || mySeq !== statsRequestSeq) return null;
          lastRefreshAtMs = Date.now();
          hasFetchedStatsOnce = true;
          if (fresh && typeof fresh === 'object') {
            normalizeIncomingSnapshot(fresh);
            if (modalState.pendingAutoSelectOnFirstFetch) {
              modalState.pendingAutoSelectOnFirstFetch = false;
              if (modalState.selectedIds.size === 0 && modalRoot && modalRoot.isConnected !== false) {
                for (const sess of storageSnapshot.sessions) {
                  if ((Number(sess.reclaimableBytes) || 0) > 0) {
                    modalState.selectedIds.add(sess.conversationId);
                  }
                }
              }
            }
            syncAllUi();
          }
          return fresh;
        } finally {
          if (refreshInFlightPromise === task) refreshInFlightPromise = null;
        }
      })();
      refreshInFlightPromise = task;
      return task;
    }

    function resolveActiveDraftTarget() {
      const drInfo = storageSnapshot.pluginStorage?.drafts || null;
      const routeState = extractConversationRouteState(win);
      const cid = resolveActiveConversationIdNow();
      if (cid) {
        const lowerCid = cid.toLowerCase();
        const filterOwnedScopes = (rawList) => {
          const list = Array.isArray(rawList)
            ? rawList.map((k) => String(k || '').trim()).filter((k) => k && k.toLowerCase() === lowerCid)
            : [];
          return list.length ? list : [cid];
        };
        const sess = findSessionStatsById(cid);
        const canonicalCid = sess?.conversationId || cid;
        const targetLabel = String(sess?.title || knownTitlesById.get(canonicalCid) || canonicalCid).trim();
        const sessBytes = Math.max(0, Number(sess?.draftBytes) || 0);
        const sessCount = Math.max(0, Number(sess?.draftCount) || 0);
        if (sessCount > 0 || sessBytes > 0) {
          const scopeKeys = filterOwnedScopes(sess.draftScopeKeys);
          return {
            kind: 'session',
            conversationId: canonicalCid,
            scopeKeys,
            targetKeySig: scopeKeys.map((k) => k.toLowerCase()).sort().join('|'),
            targetLabel,
            bytes: sessBytes,
            attachmentCount: Math.max(0, Number(sess?.draftAttachmentCount) || 0),
            count: Math.max(1, sessCount)
          };
        }
        const bySessionObj = drInfo?.bySession || null;
        let bySess = null;
        if (bySessionObj) {
          bySess = bySessionObj[canonicalCid] || bySessionObj[cid] || null;
          if (!bySess) {
            const matchedSessKey = Object.keys(bySessionObj).find((k) => k.toLowerCase() === lowerCid);
            if (matchedSessKey) bySess = bySessionObj[matchedSessKey];
          }
        }
        if (bySess && ((Number(bySess.count) || 0) > 0 || (Number(bySess.bytes) || 0) > 0)) {
          const scopeKeys = filterOwnedScopes(bySess.scopeKeys);
          return {
            kind: 'session',
            conversationId: canonicalCid,
            scopeKeys,
            targetKeySig: scopeKeys.map((k) => k.toLowerCase()).sort().join('|'),
            targetLabel,
            bytes: Math.max(0, Number(bySess.bytes) || 0),
            attachmentCount: Math.max(0, Number(bySess.attachmentCount) || 0),
            count: Math.max(1, Number(bySess.count) || 1)
          };
        }
        const byScope = drInfo?.byScope || null;
        if (byScope) {
          const matchedKey = Object.keys(byScope).find((k) => k.toLowerCase() === lowerCid);
          if (matchedKey) {
            const item = byScope[matchedKey];
            return {
              kind: 'session',
              conversationId: canonicalCid,
              scopeKeys: [matchedKey],
              targetKeySig: matchedKey.toLowerCase(),
              targetLabel,
              bytes: Math.max(0, Number(item?.bytes) || 0),
              attachmentCount: Math.max(0, Number(item?.attachmentCount) || 0),
              count: 1
            };
          }
        }
        // CRITICAL ANTI-BLEED GUARD: When an active session cid is known and has NO draft,
        // NEVER fall through to getActiveDraftScopeKey(), which may still hold the previous session A!
        return null;
      }

      // Only allow blank/new-chat draft lookup when genuinely NOT in a concrete conversation route.
      if (routeState.conversationId && routeState.conversationId !== '_new') {
        return null;
      }

      if (typeof options.getActiveDraftScopeKey === 'function') {
        try {
          const rawScope = String(options.getActiveDraftScopeKey() || '').trim();
          // Strict guard: on blank/new-chat screen, ONLY accept genuine new-chat draft scopes (`draft:new:...`).
          // Never accept a stale previous-session UUID from a lagged draft controller!
          if (!rawScope || !rawScope.startsWith('draft:new:')) {
            return null;
          }
          const byScope = drInfo?.byScope || null;
          if (byScope) {
            const matchedKey = byScope[rawScope]
              ? rawScope
              : Object.keys(byScope).find((k) => k.toLowerCase() === rawScope.toLowerCase());
            if (matchedKey && matchedKey.startsWith('draft:new:') && byScope[matchedKey]) {
              const item = byScope[matchedKey];
              return {
                kind: 'scope',
                conversationId: '',
                scopeKeys: [matchedKey],
                targetKeySig: matchedKey.toLowerCase(),
                targetLabel: '',
                bytes: Math.max(0, Number(item.bytes) || 0),
                attachmentCount: Math.max(0, Number(item.attachmentCount) || 0),
                count: 1
              };
            }
          }
        } catch { }
      }
      return null;
    }

    async function handleReclaimDrafts(mode = 'sessions', extra = {}) {
      if (disposed || modalState.busy || modalState.popoverDraftBusy || typeof options.onReclaimStorage !== 'function') {
        return { ok: false, errorCode: 'BUSY_OR_UNAVAILABLE' };
      }
      const copy = getCopy();
      const fromTopbar = Boolean(extra && extra.fromTopbar === true);
      const isCurrentSession = Boolean(extra && extra.isCurrentSession === true);

      const expectedSessionId = String(extra?.expectedSessionId || '').trim();
      const expectedScopeKeys = Array.isArray(extra?.expectedScopeKeys)
        ? extra.expectedScopeKeys.map((x) => String(x || '').trim()).filter(Boolean)
        : [];

      const isCurrentDraftTargetStillActive = () => {
        if (!isCurrentSession || (mode !== 'sessions' && mode !== 'scopes')) return true;
        if (mode === 'sessions' && expectedSessionId) {
          const liveCid = resolveActiveConversationIdNow();
          return Boolean(liveCid && liveCid.toLowerCase() === expectedSessionId.toLowerCase());
        }
        if (mode === 'scopes' && expectedScopeKeys.length > 0) {
          // If the user switched into a concrete conversation, a blank/new-chat scope target is no longer active.
          if (resolveActiveConversationIdNow()) return false;
          if (typeof options.getActiveDraftScopeKey === 'function') {
            try {
              const liveScope = String(options.getActiveDraftScopeKey() || '').trim();
              if (!liveScope) return false;
              const liveLower = liveScope.toLowerCase();
              return expectedScopeKeys.some((k) => k.toLowerCase() === liveLower);
            } catch {
              return false;
            }
          }
        }
        return true;
      };

      const abortForSessionSwitch = () => {
        modalState.busy = false;
        modalState.popoverDraftBusy = false;
        if (fromTopbar) {
          closeTopbarPopover({ restoreFocus: false });
          try { options.onToast?.(copy.sessionSwitchedAbortMsg, 'warn'); } catch { }
        } else {
          modalState.feedbackText = copy.sessionSwitchedAbortMsg;
        }
        syncTopbarPill();
        if (modalRoot && modalRoot.isConnected !== false) renderCleanupModalContents();
        return { ok: false, errorCode: 'SESSION_SWITCHED', error: copy.sessionSwitchedAbortMsg };
      };

      // Pre-flight anti-bleed check for current-session / current-scope cleanup
      if (!isCurrentDraftTargetStillActive()) {
        return abortForSessionSwitch();
      }

      const targetConvIds = Array.isArray(extra?.conversationIds)
        ? extra.conversationIds.map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      const targetScopeKeys = Array.isArray(extra?.scopeKeys)
        ? extra.scopeKeys.map((x) => String(x || '').trim()).filter(Boolean)
        : [];

      if (fromTopbar) {
        modalState.popoverDraftBusy = true;
        syncTopbarPill();
      } else {
        modalState.busy = true;
        modalState.feedbackText = copy.reclaimDraftsBusy;
        renderCleanupModalContents();
      }

      let resultOut = null;
      try {
        // Freeze & drain in-flight composer draft saves/uploads for target scopes BEFORE backend deletion
        // so stale queued writes can never resurrect deleted drafts.
        const protectedScopeKeys = [];
        if (mode === 'orphans') {
          const liveCid = resolveActiveConversationIdNow();
          if (liveCid) protectedScopeKeys.push(liveCid);
          const liveRouteForOrphans = extractConversationRouteState(win);
          if (Array.isArray(liveRouteForOrphans?.slots)) {
            for (const slot of liveRouteForOrphans.slots) {
              const normSlot = normalizeCleanSessionId(slot);
              if (normSlot) protectedScopeKeys.push(normSlot);
            }
          }
          if (typeof options.getActiveDraftScopeKey === 'function') {
            try {
              const liveScope = String(options.getActiveDraftScopeKey() || '').trim();
              if (liveScope) protectedScopeKeys.push(liveScope);
            } catch { }
          }
        }
        const protectedLowerSet = new Set(protectedScopeKeys.map((k) => k.toLowerCase()));
        let drainScopes = [];
        if (mode === 'orphans') {
          const knownOrphans = Array.isArray(storageSnapshot.pluginStorage?.drafts?.orphanScopeKeys)
            ? storageSnapshot.pluginStorage.drafts.orphanScopeKeys
            : [];
          drainScopes = knownOrphans
            .map((k) => String(k || '').trim())
            .filter((k) => k && !protectedLowerSet.has(k.toLowerCase()));
        } else if (mode !== 'all') {
          drainScopes = targetScopeKeys.length ? targetScopeKeys : targetConvIds;
        }
        if (mode === 'all' || drainScopes.length > 0) {
          await emitDraftsWillReclaimAndDrainAsync({
            mode,
            scopeKeys: drainScopes,
            clearedAll: mode === 'all'
          });
          if (disposed) return { ok: false, errorCode: 'DISPOSED' };
        }

        // Post-drain TOCTOU guard: re-verify the active session/scope did NOT switch during the async drain!
        if (!isCurrentDraftTargetStillActive()) {
          return abortForSessionSwitch();
        }

        const reqPayload = {
          action: 'reclaimComposerDrafts',
          mode,
          confirmed: true,
          ...(targetConvIds.length ? { conversationIds: targetConvIds } : {}),
          ...(targetScopeKeys.length ? { scopeKeys: targetScopeKeys } : {}),
          ...(protectedScopeKeys.length ? { protectedScopeKeys } : {}),
          ...(extra?.skipVault === true ? { skipVault: true } : {})
        };
        const res = await Promise.resolve(options.onReclaimStorage(reqPayload));
        resultOut = res;
        if (disposed) return res;
        modalState.busy = false;
        modalState.popoverDraftBusy = false;

        if (res && res.ok) {
          const removedCount = Math.max(0, Number(res.removedCount) || 0);
          const reclaimedBytes = Math.max(0, Number(res.reclaimedBytes) || 0);
          const removedScopeKeys = Array.isArray(res.removedScopeKeys) ? res.removedScopeKeys : [];
          const hasVaultBackup = Boolean(res.txId && res.vaultBackedUp !== false);
          if (!fromTopbar) {
            modalState.lastTxId = hasVaultBackup ? String(res.txId) : '';
          }
          const appliedInPlace = Boolean(
            res.pluginStorage
            && typeof res.pluginStorage === 'object'
            && applyPluginStorageToSnapshot(res.pluginStorage)
          );
          let msgText = copy.reclaimDraftsZeroMsg;
          if (removedCount > 0 || reclaimedBytes > 0 || res.resetToDefault === true) {
            if (mode === 'all') {
              msgText = formatTemplate(
                hasVaultBackup ? copy.reclaimAllDraftsDoneMsg : copy.reclaimAllDraftsDirectDoneMsg,
                { count: removedCount, size: formatFullBytes(reclaimedBytes) }
              );
            } else if (mode === 'orphans') {
              msgText = formatTemplate(
                hasVaultBackup ? copy.reclaimOrphanDraftsDoneMsg : copy.reclaimOrphanDraftsDirectDoneMsg,
                { count: removedCount, size: formatFullBytes(reclaimedBytes) }
              );
            } else if (isCurrentSession) {
              msgText = formatTemplate(
                hasVaultBackup ? copy.reclaimCurrentDraftDoneMsg : copy.reclaimCurrentDraftDirectDoneMsg,
                { size: formatFullBytes(reclaimedBytes) }
              );
            } else {
              msgText = formatTemplate(
                hasVaultBackup ? copy.reclaimSessionDraftDoneMsg : copy.reclaimSessionDraftDirectDoneMsg,
                { size: formatFullBytes(reclaimedBytes) }
              );
            }
            purgeLocalComposerDraftCacheKeys(mode, removedScopeKeys);
            emitDraftsChanged({
              mode,
              scopeKeys: removedScopeKeys,
              clearedAll: mode === 'all',
              restored: false,
              removedCount,
              reclaimedBytes,
              reason: fromTopbar ? 'topbar-clear-current-draft' : `storage-reclaim-drafts-${mode}`
            });
          }
          if (fromTopbar) {
            try { options.onToast?.(msgText, 'ok'); } catch { }
          } else {
            modalState.feedbackText = msgText;
          }
          // Avoid redundant full-disk session rescans when backend already returned updated pluginStorage
          // and we have an active session list (draft cleanup never mutates 4-category session bytes).
          if (!appliedInPlace || storageSnapshot.sessions.length === 0) {
            await refreshStatsFromProvider({ force: true });
            if (disposed) return res;
          }
        } else {
          const errMsg = formatTemplate(copy.reclaimErrorMsg, {
            reason: String(res?.error || res?.errorCode || 'unknown')
          });
          if (fromTopbar) {
            try { options.onToast?.(errMsg, 'err'); } catch { }
          } else {
            modalState.lastTxId = '';
            modalState.feedbackText = errMsg;
          }
        }
      } catch (err) {
        if (disposed) return { ok: false, error: String(err?.message || err) };
        modalState.busy = false;
        modalState.popoverDraftBusy = false;
        const errMsg = formatTemplate(copy.reclaimErrorMsg, {
          reason: String(err?.message || err)
        });
        if (fromTopbar) {
          try { options.onToast?.(errMsg, 'err'); } catch { }
        } else {
          modalState.lastTxId = '';
          modalState.feedbackText = errMsg;
        }
        resultOut = { ok: false, error: String(err?.message || err) };
      }

      if (!disposed) {
        syncTopbarPill();
        if (modalRoot && modalRoot.isConnected !== false) {
          renderCleanupModalContents();
        }
      }
      return resultOut;
    }

    async function clearCurrentSessionDraft() {
      const target = resolveActiveDraftTarget();
      if (!target) return { ok: true, removedCount: 0, reclaimedBytes: 0, draftsChanged: false };
      return handleReclaimDrafts(target.kind === 'scope' ? 'scopes' : 'sessions', {
        conversationIds: target.kind === 'session' && target.conversationId ? [target.conversationId] : [],
        scopeKeys: target.scopeKeys,
        expectedSessionId: target.kind === 'session' ? target.conversationId : '',
        expectedScopeKeys: target.scopeKeys,
        isCurrentSession: true,
        fromTopbar: !(modalRoot && modalRoot.isConnected !== false)
      });
    }

    async function handleExecuteReclaim() {
      if (disposed || modalState.busy || typeof options.onReclaimStorage !== 'function') return;
      const ids = Array.from(modalState.selectedIds);
      if (ids.length === 0) return;

      const copy = getCopy();
      modalState.busy = true;
      renderCleanupModalContents();

      try {
        const res = await Promise.resolve(options.onReclaimStorage({
          confirmed: true,
          conversationIds: ids
        }));
        if (disposed) return;
        modalState.busy = false;
        if (res && res.ok) {
          const reclaimedBytes = Number(res.reclaimedBytes) || 0;
          const deletedFiles = Number(res.deletedFileCount) || 0;
          modalState.lastTxId = String(res.txId || '');
          modalState.selectedIds.clear();
          modalState.feedbackText = reclaimedBytes > 0
            ? formatTemplate(copy.reclaimDoneMsg, {
                size: formatFullBytes(reclaimedBytes),
                files: deletedFiles
              })
            : copy.reclaimZeroMsg;
          await refreshStatsFromProvider({ force: true });
          if (disposed) return;
        } else {
          modalState.lastTxId = '';
          modalState.feedbackText = formatTemplate(copy.reclaimErrorMsg, {
            reason: String(res?.error || res?.errorCode || 'unknown')
          });
        }
      } catch (err) {
        if (disposed) return;
        modalState.busy = false;
        modalState.lastTxId = '';
        modalState.feedbackText = formatTemplate(copy.reclaimErrorMsg, {
          reason: String(err?.message || err)
        });
      }

      if (!disposed && modalRoot && modalRoot.isConnected !== false) {
        renderCleanupModalContents();
      }
    }

    async function handleRestoreTransaction(txId) {
      if (disposed || !txId || modalState.busy || typeof options.onRestoreStorage !== 'function') return;
      const copy = getCopy();
      modalState.busy = true;
      modalState.feedbackText = copy.restoringBusy;
      renderCleanupModalContents();

      try {
        const res = await Promise.resolve(options.onRestoreStorage(txId));
        if (disposed) return;
        modalState.busy = false;
        if (res && res.ok) {
          modalState.lastTxId = '';
          const restoredDraftScopeKeys = Array.isArray(res.restoredDraftScopeKeys) ? res.restoredDraftScopeKeys : null;
          const restoredSessionsCount = Array.isArray(res.restoredSessions) ? res.restoredSessions.length : 0;
          if (restoredDraftScopeKeys && restoredSessionsCount === 0) {
            modalState.feedbackText = formatTemplate(copy.restoreDraftsDoneMsg, {
              count: Number(res.restoredDraftCount) || restoredDraftScopeKeys.length,
              size: formatFullBytes(res.restoredBytes || 0)
            });
          } else {
            modalState.feedbackText = formatTemplate(copy.restoreDoneMsg, {
              size: formatFullBytes(res.restoredBytes || 0),
              files: Number(res.restoredFileCount) || 0
            });
          }
          if (restoredDraftScopeKeys) {
            emitDraftsChanged({
              mode: 'restore',
              scopeKeys: restoredDraftScopeKeys,
              clearedAll: false,
              restored: true,
              restoredCount: Number(res.restoredDraftCount) || restoredDraftScopeKeys.length,
              reason: 'storage-restore'
            });
          }
          const appliedPluginInPlace = Boolean(
            restoredSessionsCount === 0
            && res.pluginStorage
            && typeof res.pluginStorage === 'object'
            && applyPluginStorageToSnapshot(res.pluginStorage)
          );
          if (!appliedPluginInPlace || storageSnapshot.sessions.length === 0) {
            await refreshStatsFromProvider({ force: true });
            if (disposed) return;
          } else {
            syncTopbarPill();
          }
        } else {
          modalState.feedbackText = formatTemplate(copy.restoreErrorMsg, {
            reason: String(res?.error || res?.errorCode || 'unknown')
          });
        }
      } catch (err) {
        if (disposed) return;
        modalState.busy = false;
        modalState.feedbackText = formatTemplate(copy.restoreErrorMsg, {
          reason: String(err?.message || err)
        });
      }

      if (!disposed && modalRoot && modalRoot.isConnected !== false) {
        renderCleanupModalContents();
      }
    }

    function openCleanupCenter(openOpts = {}) {
      if (!doc || !doc.body || disposed) return null;
      ensureStyles();

      const alreadyOpen = Boolean(modalRoot && modalRoot.isConnected !== false);
      if (!alreadyOpen) {
        const explicitTrigger = openOpts?.triggerEl || null;
        const activeEl = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
        cleanupReturnFocusEl = explicitTrigger || activeEl || topbarPill || null;
      }

      if (openOpts && VALID_SORT_KEYS.has(openOpts.sortBy)) {
        modalState.sortBy = openOpts.sortBy;
      }
      modalState.pendingAutoSelectOnFirstFetch = false;
      if (modalState.selectedIds.size === 0 && openOpts?.autoSelectReclaimable !== false) {
        for (const sess of storageSnapshot.sessions) {
          if ((Number(sess.reclaimableBytes) || 0) > 0) {
            modalState.selectedIds.add(sess.conversationId);
          }
        }
        if (storageSnapshot.sessions.length === 0 && openOpts?.refreshOnOpen !== false && typeof options.fetchStorageStats === 'function') {
          modalState.pendingAutoSelectOnFirstFetch = true;
        }
      }

      if (!modalRoot || modalRoot.isConnected === false) {
        modalRoot = doc.createElement('div');
        modalRoot.id = CLEANUP_MODAL_ID;
        modalRoot.setAttribute('data-ag-ws-owned', 'true');
        modalRoot.addEventListener('click', () => {
          if (!modalState.busy) closeCleanupCenter();
        });
        doc.body.appendChild(modalRoot);
      }

      if (!keydownHandler && typeof doc.addEventListener === 'function') {
        keydownHandler = (ev) => {
          if (!ev || ev.isComposing === true || ev.keyCode === 229 || ev.which === 229) return;
          if (!modalRoot || modalRoot.isConnected === false) return;
          if (ev.key === 'Escape') {
            if (searchComposing && modalRefs?.searchInput && (ev.target === modalRefs.searchInput || doc.activeElement === modalRefs.searchInput)) {
              return;
            }
            ev.preventDefault?.();
            ev.stopPropagation?.();
            if (!modalState.busy) closeCleanupCenter();
            return;
          }
          if (ev.key === 'Tab') {
            const drawer = modalRefs?.drawer || modalRoot.querySelector?.('.ag-scc-drawer') || modalRoot;
            const focusables = collectModalFocusableElements(drawer);
            if (focusables.length === 0) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              try { drawer.focus?.(); } catch { }
              return;
            }
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            const active = doc.activeElement;
            const inDrawer = Boolean(active && typeof drawer.contains === 'function' && drawer.contains(active));
            if (ev.shiftKey) {
              if (!inDrawer || active === first || active === drawer) {
                ev.preventDefault?.();
                ev.stopPropagation?.();
                try { last.focus?.(); } catch { }
              }
            } else if (!inDrawer || active === last) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              try { first.focus?.(); } catch { }
            }
          }
        };
        doc.addEventListener('keydown', keydownHandler, true);
      }

      ensureSharedModalWatchers();
      renderCleanupModalContents();
      if (!alreadyOpen) {
        try { modalRoot.querySelector?.('#ag-scc-close-btn')?.focus?.(); } catch { }
      }

      if (openOpts?.refreshOnOpen !== false && typeof options.fetchStorageStats === 'function') {
        refreshStatsFromProvider().catch(() => {});
      }
      return modalRoot;
    }

    function closeCleanupCenter(closeOpts = {}) {
      modalState.pendingAutoSelectOnFirstFetch = false;
      resetClearDraftsArm();
      if (keydownHandler && doc && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('keydown', keydownHandler, true); } catch { }
      }
      keydownHandler = null;
      const wasOpen = Boolean(modalRoot && modalRoot.isConnected !== false);
      if (modalRoot) {
        try { modalRoot.remove(); } catch { }
      }
      modalRoot = null;
      modalRefs = null;
      searchComposing = false;
      try { doc?.getElementById?.(CLEANUP_MODAL_ID)?.remove?.(); } catch { }
      if (!showTopbarPill && !showSidebarBadges) {
        detachSharedModalWatchers();
      }
      const returnFocusTarget = cleanupReturnFocusEl;
      cleanupReturnFocusEl = null;
      if (wasOpen && !disposed && closeOpts?.restoreFocus !== false) {
        restoreFocusSafely(returnFocusTarget, topbarPill);
      }
    }

    function syncAllUi() {
      if (!started || disposed) return;
      if (showTopbarPill || showSidebarBadges || (modalRoot && modalRoot.isConnected !== false)) {
        ensureStyles();
      }
      syncSidebarBadges();
      syncTopbarPill();
      if (modalRoot && modalRoot.isConnected !== false) {
        renderCleanupModalContents();
      }
    }

    function updateStorageSnapshot(nextSnapshot) {
      normalizeIncomingSnapshot(nextSnapshot);
      syncAllUi();
    }

    function setActiveConversationId(nextId) {
      const normalizedNext = normalizeCleanSessionId(nextId);
      const changed = normalizedNext.toLowerCase() !== activeConversationId.toLowerCase();
      activeConversationId = normalizedNext;
      if (changed) {
        closeTopbarPopover({ restoreFocus: false });
        resetClearDraftsArm();
      }
      syncTopbarPill();
      if (changed && modalRoot && modalRoot.isConnected !== false) {
        renderCleanupModalContents();
      }
    }

    function setTheme(nextTheme) {
      if (nextTheme === 'light' || nextTheme === 'dark') {
        currentTheme = nextTheme;
        syncAllUi();
      }
    }

    function setLang(nextLang) {
      if (nextLang) {
        currentLang = String(nextLang);
        syncAllUi();
      }
    }

    function cancelPendingMutationSync() {
      if (mutationSyncTimer !== null) {
        try {
          if (win && typeof win.clearTimeout === 'function') win.clearTimeout(mutationSyncTimer);
          else clearTimeout(mutationSyncTimer);
        } catch { }
        mutationSyncTimer = null;
      }
      if (mutationSyncRaf !== null) {
        try {
          if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(mutationSyncRaf);
          else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(mutationSyncRaf);
        } catch { }
        mutationSyncRaf = null;
      }
      pendingSidebarSync = false;
      pendingTopbarSync = false;
    }

    function flushScheduledMutationSync() {
      mutationSyncTimer = null;
      mutationSyncRaf = null;
      if (!started || disposed) {
        pendingSidebarSync = false;
        pendingTopbarSync = false;
        return;
      }
      if (isDocumentHidden()) {
        dirtyWhileHidden = true;
        if (pendingSidebarSync) dirtyHiddenSidebar = true;
        if (pendingTopbarSync) dirtyHiddenTopbar = true;
        return;
      }
      const doSidebar = pendingSidebarSync;
      const doTopbar = pendingTopbarSync;
      pendingSidebarSync = false;
      pendingTopbarSync = false;
      if (doSidebar) syncSidebarBadges();
      if (doTopbar) syncTopbarPill();
    }

    function scheduleMutationSync({ sidebar = false, topbar = false } = {}) {
      if (!started || disposed) return;
      if (sidebar) pendingSidebarSync = true;
      if (topbar) pendingTopbarSync = true;
      if (!pendingSidebarSync && !pendingTopbarSync) return;
      if (isDocumentHidden()) {
        dirtyWhileHidden = true;
        if (pendingSidebarSync) dirtyHiddenSidebar = true;
        if (pendingTopbarSync) dirtyHiddenTopbar = true;
        return;
      }
      if (mutationSyncTimer !== null || mutationSyncRaf !== null) return;
      const setT = (win && typeof win.setTimeout === 'function') ? win.setTimeout.bind(win) : setTimeout;
      mutationSyncTimer = setT(() => {
        mutationSyncTimer = null;
        if (!started || disposed) return;
        const raf = (win && typeof win.requestAnimationFrame === 'function')
          ? win.requestAnimationFrame.bind(win)
          : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
        if (raf) {
          mutationSyncRaf = raf(flushScheduledMutationSync);
        } else {
          flushScheduledMutationSync();
        }
      }, MUTATION_SYNC_DEBOUNCE_MS);
      mutationSyncTimer?.unref?.();
    }

    function detachSharedModalWatchers() {
      if (routeChangeHandler && win && typeof win.removeEventListener === 'function') {
        try { win.removeEventListener('popstate', routeChangeHandler); } catch { }
        try { win.removeEventListener('hashchange', routeChangeHandler); } catch { }
      }
      routeChangeHandler = null;
      if (externalDraftsSyncHandler && win && typeof win.removeEventListener === 'function') {
        try { win.removeEventListener(DRAFTS_CHANGED_EVENT, externalDraftsSyncHandler); } catch { }
      }
      externalDraftsSyncHandler = null;
    }

    function ensureSharedModalWatchers() {
      if (disposed || !win || typeof win.addEventListener !== 'function') return;
      if (!routeChangeHandler) {
        routeChangeHandler = () => {
          if (disposed) return;
          closeTopbarPopover({ restoreFocus: false });
          resetClearDraftsArm();
          if (started && showTopbarPill) syncTopbarPill();
          if (modalRoot && modalRoot.isConnected !== false) {
            renderCleanupModalContents();
          }
        };
        try { win.addEventListener('popstate', routeChangeHandler); } catch { }
        try { win.addEventListener('hashchange', routeChangeHandler); } catch { }
      }
      if (!externalDraftsSyncHandler) {
        externalDraftsSyncHandler = (ev) => {
          if (disposed) return;
          const detail = ev && typeof ev === 'object' ? (ev.detail || ev) : null;
          if (!detail || detail.source !== 'composer-drafts') return;
          if (detail.clearedAll === true || detail.mode === 'all') {
            if (storageSnapshot.pluginStorage?.drafts) {
              applyPluginStorageToSnapshot({
                ...storageSnapshot.pluginStorage,
                drafts: {
                  ...storageSnapshot.pluginStorage.drafts,
                  totalCount: 0,
                  attachmentCount: 0,
                  attachmentBytes: 0,
                  activeCount: 0,
                  activeBytes: 0,
                  newChatCount: 0,
                  newChatBytes: 0,
                  newChatAttachmentCount: 0,
                  newChatScopeKeys: [],
                  orphanCount: 0,
                  orphanBytes: 0,
                  orphanAttachmentCount: 0,
                  orphanScopeKeys: [],
                  unreferencedBytes: 0,
                  reclaimableBytes: 0,
                  dataDirBytes: 0,
                  bySession: {},
                  byScope: {}
                }
              });
              if (started) syncAllUi();
              else if (modalRoot && modalRoot.isConnected !== false) renderCleanupModalContents();
            }
          }
        };
        try { win.addEventListener(DRAFTS_CHANGED_EVENT, externalDraftsSyncHandler); } catch { }
      }
    }

    function detachLiveWatchers() {
      cancelPendingMutationSync();
      dirtyWhileHidden = false;
      dirtyHiddenSidebar = false;
      dirtyHiddenTopbar = false;
      if (observer) {
        try { observer.disconnect(); } catch { }
        observer = null;
      }
      if (docClickHandler && doc && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('click', docClickHandler, true); } catch { }
      }
      docClickHandler = null;
      if (popoverKeydownHandler && doc && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('keydown', popoverKeydownHandler, true); } catch { }
      }
      popoverKeydownHandler = null;
      if (visibilityChangeHandler && doc && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('visibilitychange', visibilityChangeHandler); } catch { }
      }
      visibilityChangeHandler = null;
      if (disposed || !modalRoot || modalRoot.isConnected === false) {
        detachSharedModalWatchers();
      }
    }

    function ensureLiveWatchers() {
      if (disposed || !started || !doc) return;
      if (!showTopbarPill && !showSidebarBadges) {
        detachLiveWatchers();
        if (modalRoot && modalRoot.isConnected !== false) ensureSharedModalWatchers();
        return;
      }
      ensureSharedModalWatchers();
      if (!visibilityChangeHandler && typeof doc.addEventListener === 'function') {
        visibilityChangeHandler = () => {
          if (disposed || !started || isDocumentHidden()) return;
          if (!dirtyWhileHidden && !pendingSidebarSync && !pendingTopbarSync) return;
          const needSidebar = (dirtyHiddenSidebar || pendingSidebarSync) && showSidebarBadges;
          const needTopbar = (dirtyHiddenTopbar || pendingTopbarSync) && showTopbarPill;
          dirtyWhileHidden = false;
          dirtyHiddenSidebar = false;
          dirtyHiddenTopbar = false;
          pendingSidebarSync = false;
          pendingTopbarSync = false;
          if (needSidebar) syncSidebarBadges();
          if (needTopbar) syncTopbarPill();
          if (modalRoot && modalRoot.isConnected !== false) {
            renderCleanupModalContents();
          }
        };
        doc.addEventListener('visibilitychange', visibilityChangeHandler);
      }
      if (showTopbarPill) {
        if (!docClickHandler && typeof doc.addEventListener === 'function') {
          docClickHandler = (ev) => {
            if (!topbarPopover || !topbarWrap) return;
            if (topbarPopover.getAttribute('data-open') === 'true') {
              const target = ev?.target;
              const inWrap = target && typeof topbarWrap.contains === 'function' && topbarWrap.contains(target);
              const inPop = target && typeof topbarPopover.contains === 'function' && topbarPopover.contains(target);
              if (target && !inWrap && !inPop) {
                closeTopbarPopover();
              }
            }
          };
          doc.addEventListener('click', docClickHandler, true);
        }
        if (!popoverKeydownHandler && typeof doc.addEventListener === 'function') {
          popoverKeydownHandler = (ev) => {
            if (disposed || !ev || ev.key !== 'Escape' || ev.isComposing === true || ev.keyCode === 229 || ev.which === 229) return;
            if (modalRoot && modalRoot.isConnected !== false) return;
            if (topbarPopover && topbarPopover.getAttribute('data-open') === 'true') {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              closeTopbarPopover({ restoreFocus: true });
            }
          };
          doc.addEventListener('keydown', popoverKeydownHandler, true);
        }
      } else {
        if (docClickHandler && typeof doc.removeEventListener === 'function') {
          try { doc.removeEventListener('click', docClickHandler, true); } catch { }
          docClickHandler = null;
        }
        if (popoverKeydownHandler && typeof doc.removeEventListener === 'function') {
          try { doc.removeEventListener('keydown', popoverKeydownHandler, true); } catch { }
          popoverKeydownHandler = null;
        }
      }

      const isPluginOwnedMutationNode = (n) => {
        if (!n) return true;
        if (n.nodeType !== 1 && typeof n.getAttribute !== 'function') return true;
        if (n.id === TOPBAR_WRAP_ID || n.id === TOPBAR_POPOVER_ID || n.id === CLEANUP_MODAL_ID || n.id === STYLE_ID) return true;
        if (n.getAttribute?.('data-ag-ws-owned') === 'true') return true;
        if (n.getAttribute?.(SIDEBAR_BADGE_ATTR) === 'true') return true;
        if (n.getAttribute?.('data-ag-batch-checkbox') !== null) return true;
        if (typeof n.closest === 'function' && n.closest('#ag-topbar-storage-wrap, #ag-topbar-storage-popover, #ag-storage-cleanup-modal, #ag-context-meter, #ag-cmdk-nav-root, #ag-community-lounge-page, #ag-context-insights-page, [data-ag-ws-owned="true"], [data-ag-session-storage-badge="true"]')) {
          return true;
        }
        return false;
      };
      const isChatMessageAreaMutationTarget = (n) => {
        if (!n || n.nodeType !== 1) return false;
        const tid = typeof n.getAttribute === 'function' ? String(n.getAttribute('data-testid') || '') : '';
        if (tid === 'conversation-view' || tid === 'chat-messages' || tid === 'conversation-messages' || tid === 'agent-response' || tid === 'user-message' || tid === 'cascade-system-message-toolbar') {
          return true;
        }
        if (typeof n.closest === 'function') {
          if (n.closest('[data-testid="conversation-header"], [data-testid="pane-titlebar-toolbar"], [data-testid="conversation-list-sidebar"], [data-testid="conversation-row-sidebar"], [class*="@container/titlebar"]')) {
            return false;
          }
          if (n.closest('[data-testid="conversation-view"], [data-testid="chat-messages"], [data-testid="conversation-messages"], [data-testid="agent-response"], [data-testid="user-message"]')) {
            return true;
          }
        }
        return false;
      };
      const isSidebarOrHeaderNode = (n) => {
        if (!n || n.nodeType !== 1) return false;
        const tid = typeof n.getAttribute === 'function' ? String(n.getAttribute('data-testid') || '') : '';
        if (tid === 'conversation-row-sidebar' || tid === 'conversation-list-sidebar' || tid === 'left-sidebar') return 'sidebar';
        if (tid === 'conversation-header' || tid === 'pane-titlebar-toolbar' || tid === 'breadcrumb-segment') return 'topbar';
        const cls = typeof n.className === 'string' ? n.className : '';
        if (cls.includes('@container/titlebar') || cls.includes('conv-header')) return 'topbar';
        if (typeof n.closest === 'function') {
          if (n.closest('[data-testid="conversation-list-sidebar"], [data-testid="conversation-row-sidebar"], [data-testid="left-sidebar"]')) return 'sidebar';
          if (n.closest('[class*="@container/titlebar"], [data-testid="conversation-header"], [data-testid="pane-titlebar-toolbar"], .conv-header')) return 'topbar';
        }
        return '';
      };
      const MutationObs = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (!observer && MutationObs && doc?.body && options.observeMutations !== false) {
        observer = new MutationObs((mutations) => {
          if (!started || disposed || isSyncingStorageDom) return;
          if (!showTopbarPill && !showSidebarBadges) return;
          if (isDocumentHidden()) {
            dirtyWhileHidden = true;
            if (showSidebarBadges) dirtyHiddenSidebar = true;
            if (showTopbarPill) dirtyHiddenTopbar = true;
            return;
          }
          let needSidebar = false;
          let needTopbar = false;
          for (let i = 0; i < mutations.length; i += 1) {
            const m = mutations[i];
            const t = m?.target;
            if (!t || isPluginOwnedMutationNode(t)) continue;
            if (m?.type === 'attributes') {
              if (showTopbarPill && (m.attributeName === 'data-focused' || m.attributeName === 'data-active' || m.attributeName === 'data-cascade-id')) {
                needTopbar = true;
              }
              continue;
            }
            if (isChatMessageAreaMutationTarget(t)) continue;
            const zone = isSidebarOrHeaderNode(t);
            if (zone === 'sidebar') {
              if (showSidebarBadges) needSidebar = true;
            } else if (zone === 'topbar') {
              if (showTopbarPill) needTopbar = true;
            } else {
              const added = m?.addedNodes || [];
              for (let j = 0; j < added.length; j += 1) {
                const an = added[j];
                if (!an || isPluginOwnedMutationNode(an) || isChatMessageAreaMutationTarget(an)) continue;
                const az = isSidebarOrHeaderNode(an);
                if (az === 'sidebar' && showSidebarBadges) needSidebar = true;
                else if (az === 'topbar' && showTopbarPill) needTopbar = true;
              }
              if (showTopbarPill && (!topbarWrap || topbarWrap.isConnected === false)) needTopbar = true;
            }
            if ((needSidebar || !showSidebarBadges) && (needTopbar || !showTopbarPill)) break;
          }
          if (needSidebar || needTopbar) {
            scheduleMutationSync({ sidebar: needSidebar, topbar: needTopbar });
          }
        });
        try {
          observer.observe(doc.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-focused', 'data-active', 'data-cascade-id']
          });
        } catch { }
      }
    }

    function setDisplayOptions(nextOpts = {}) {
      const wasAnyVisible = showTopbarPill || showSidebarBadges;
      if (nextOpts && typeof nextOpts.showTopbarPill === 'boolean') {
        showTopbarPill = nextOpts.showTopbarPill;
      }
      if (nextOpts && typeof nextOpts.showSidebarBadges === 'boolean') {
        showSidebarBadges = nextOpts.showSidebarBadges;
      }
      if (disposed) return { showTopbarPill, showSidebarBadges };
      if (!showTopbarPill) removeTopbarPill();
      if (!showSidebarBadges) removeAllSidebarBadges();
      const isAnyVisible = showTopbarPill || showSidebarBadges;
      if (!isAnyVisible) {
        detachLiveWatchers();
        return { showTopbarPill, showSidebarBadges };
      }
      if (started) {
        ensureStyles();
        ensureLiveWatchers();
        syncAllUi();
        if (!wasAnyVisible && !hasFetchedStatsOnce && !refreshInFlightPromise && storageSnapshot.sessions.length === 0 && typeof options.fetchStorageStats === 'function') {
          refreshStatsFromProvider().catch(() => {});
        }
      }
      return { showTopbarPill, showSidebarBadges };
    }

    function start() {
      if (disposed) return;
      if (options.initialSnapshot && storageSnapshot.sessions.length === 0) {
        normalizeIncomingSnapshot(options.initialSnapshot);
      }
      if (started) {
        if (!showTopbarPill && !showSidebarBadges) {
          removeTopbarPill();
          removeAllSidebarBadges();
          detachLiveWatchers();
          return;
        }
        ensureStyles();
        ensureLiveWatchers();
        syncAllUi();
        return;
      }
      started = true;
      if (!showTopbarPill && !showSidebarBadges) {
        removeTopbarPill();
        removeAllSidebarBadges();
        detachLiveWatchers();
        return;
      }
      ensureStyles();
      ensureLiveWatchers();
      syncAllUi();
      if (typeof options.fetchStorageStats === 'function') {
        refreshStatsFromProvider().catch(() => {});
      }
    }

    function dispose() {
      disposed = true;
      started = false;
      statsRequestSeq += 1;
      cleanupReturnFocusEl = null;
      popoverReturnFocusEl = null;
      if (copiedResetTimer) {
        clearTimeout(copiedResetTimer);
        copiedResetTimer = null;
      }
      resetClearDraftsArm();
      closeCleanupCenter({ restoreFocus: false });
      removeTopbarPill();
      removeAllSidebarBadges();
      removeStyles();
      detachLiveWatchers();
      knownTitlesById.clear();
    }

    return {
      start,
      mount: start,
      dispose,
      syncAllUi,
      syncSidebarBadges,
      syncTopbarPill,
      setDisplayOptions,
      getDisplayOptions: () => ({ showTopbarPill, showSidebarBadges }),
      hasStatsSnapshot: () => hasFetchedStatsOnce || storageSnapshot.sessions.length > 0,
      updateStorageSnapshot,
      refreshStatsFromProvider,
      setActiveConversationId,
      setTheme,
      setLang,
      openCleanupCenter,
      closeCleanupCenter,
      openTopbarPopover,
      closeTopbarPopover,
      positionTopbarPopover,
      clearCurrentSessionDraft,
      isCleanupCenterOpen: () => Boolean(modalRoot && modalRoot.isConnected !== false),
      getSnapshot: () => storageSnapshot,
      getHealthReport: () => buildFrontendHealthReport(storageSnapshot, { copy: getCopy() }),
      getLastCopiedHealthMarkdown: () => modalState.lastCopiedHealthMarkdown,
      getLastCopiedSessionMarkdown: () => modalState.lastCopiedSessionMarkdown || '',
      getStats: () => ({
        started,
        disposed,
        observerActive: Boolean(observer),
        visibilityListenerActive: Boolean(visibilityChangeHandler),
        dirtyWhileHidden,
        knownTitlesCount: knownTitlesById.size,
        hasPendingSync: Boolean(mutationSyncTimer !== null || mutationSyncRaf !== null)
      }),
      setOnlyHugeFilter: (flag) => {
        modalState.onlyHugeSessions = Boolean(flag);
        if (modalRoot && modalRoot.isConnected !== false) renderCleanupModalContents();
      }
    };
  }

  const exportedApi = {
    STYLE_ID,
    LARGE_SESSION_WARN_BYTES,
    HEAVY_MEDIA_RATIO_THRESHOLD,
    HEAVY_MEDIA_MIN_BYTES,
    SVG_ICONS,
    formatCompactBytes,
    formatFullBytes,
    computeCategoryPercentages,
    sortCleanupSessions,
    isHeavyMediaSession,
    buildStorageHealthReport: buildFrontendHealthReport,
    buildSessionStorageCss,
    createSessionStorageUiController
  };

  if (rootScope && typeof rootScope === 'object') {
    rootScope.__AGSessionStorageUi = exportedApi;
  }
  if (typeof globalThis !== 'undefined' && globalThis && typeof globalThis === 'object') {
    globalThis.__AGSessionStorageUi = exportedApi;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
