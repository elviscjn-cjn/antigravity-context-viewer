(function (rootScope) {
  'use strict';

  const STYLE_ID = 'ag-session-batch-manager-styles';
  const ROW_SELECTOR = '[data-testid="conversation-row-sidebar"]';
  const FILTER_RESULTS_SELECTOR = '[data-testid="ag-sidebar-status-filter-results"]';
  const FILTER_RESULT_ROW_SELECTOR = '[data-ag-sb-result-row="true"]';
  const RECENT_SECTION_SELECTOR = '[data-testid="ag-sidebar-recent-section"]';
  const RECENT_ROW_SELECTOR = '[data-ag-recent-row="true"]';
  const SWEEP_ROW_SELECTOR = `${ROW_SELECTOR}, ${FILTER_RESULT_ROW_SELECTOR}, ${RECENT_ROW_SELECTOR}`;
  const SIDEBAR_LIST_SELECTOR = '[data-testid="conversation-list-sidebar"]';
  const SIDEBAR_SWEEP_ZONE_SELECTOR = '[data-testid="conversation-list-sidebar"], [data-testid="ag-sidebar-status-filter-results"], [data-testid="ag-sidebar-recent-section"], [data-testid="left-sidebar"]';
  const NON_SIDEBAR_CONTENT_SELECTOR = '[data-testid="conversation-view"], [data-testid="chat-composer"], [data-testid="chat-messages"], [data-testid="conversation-messages"], [data-testid="agent-input-box"], .monaco-editor, .surface-composer, main, [data-pane-id]';
  const SIDEBAR_BOUNDS_CACHE_TTL_MS = 500;
  const SIDEBAR_SWEEP_X_MARGIN_PX = 24;
  const OFF_SCREEN_MINIMIZED_COORD = -30000;
  const CHECKBOX_ATTR = 'data-ag-batch-checkbox';
  const ROW_BOUND_ATTR = 'data-ag-batch-row-bound';
  const PLUGIN_OWNED_ATTR = 'data-ag-ws-owned';
  const SWEEPING_ATTR = 'data-ag-batch-sweeping';
  const CTRL_SWEEP_MOVE_THRESHOLD_PX = 2;
  const SWEEP_CLICK_SUPPRESS_MS = 400;
  const DEFAULT_UNDO_QUICK_SECONDS = 15;
  const MAX_ROW_CLICK_HANDLERS = 1500;
  const MUTATION_SYNC_DEBOUNCE_MS = 100;
  const DOCK_RESIZE_DEBOUNCE_MS = 100;
  const DEFAULT_STATUS_ORDER = Object.freeze([
    'draft',
    'todo',
    'in_progress',
    'in_review',
    'completed',
    'shipped',
    'canceled',
    'paused',
    'blocked'
  ]);
  const FALLBACK_STATUS_LABELS = Object.freeze({
    draft: 'Draft',
    todo: 'To do',
    in_progress: 'In progress',
    in_review: 'In review',
    completed: 'Completed',
    shipped: 'Shipped',
    canceled: 'Canceled',
    paused: 'Paused',
    blocked: 'Blocked'
  });

  const SESSION_BATCH_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      toggleTitle: '多选批量管理会话',
      toggleActiveTitle: '退出多选管理',
      toggleLabel: '批量管理',
      selectAll: '全选当前',
      deselectAll: '取消全选',
      invertSelect: '反选',
      exitBatch: '完成',
      selectedCount: '已选 {count} 项',
      dockAria: '会话批量操作动作坞',
      actPin: '置顶',
      actUnpin: '取消置顶',
      actStatus: '状态',
      actArchive: '归档',
      actTags: '标签',
      actExport: '导出',
      actHandoff: '交接简报',
      actMigrate: '跨项目迁移...',
      actDelete: '删除',
      statusPanelTitle: '批量设置状态',
      clearStatus: '清除状态',
      tagInputPlaceholder: '输入 #tag（多个用空格分隔）',
      tagApplyAdd: '添加标签',
      tagApplyRemove: '移除标签',
      exportTitle: '选择批量导出格式',
      exportMd: 'Markdown (.md)',
      exportHtml: '单文件网页 (.html)',
      exportJson: '结构化数据 (.json)',
      confirmMigrateTitle: '跨项目批量迁移会话',
      confirmDeleteTitle: '批量安全删除会话（自动备份可撤销）',
      confirmTargetLabel: '目标项目路径或 Workspace URI',
      confirmTargetPlaceholder: '例如 D:/Projects/NewRepo 或 file:///D:/Projects/NewRepo',
      confirmImpactSessions: '受影响会话',
      confirmImpactSize: '预计数据总大小',
      confirmImpactBackup: '自动原子备份路径承诺',
      confirmSafetyPromise: '执行前自动生成完整快照并逐文件校验 SHA-256 哈希，任何异常立即自动回滚，执行后可随时一键无损撤销。',
      confirmCancel: '取消',
      confirmSubmitMigrate: '确认迁移并自动备份',
      confirmSubmitDelete: '确认移入备份并删除',
      confirmBusy: '正在校验与备份...',
      confirmTargetRequired: '请输入有效的目标项目路径或 Workspace URI',
      undoBannerTitle: '已自动备份 · 一键撤销',
      undoBtnQuick: '一键撤销 ({sec}s)',
      undoBtnNormal: '一键撤销',
      undoBusy: '正在还原并核验 SHA-256...',
      undoDoneMsg: '已无损撤销并恢复 {count} 个会话（SHA-256 校验通过）',
      historyBtn: '历史备份 ({count})',
      historyTitle: '历史自动备份与撤销记录',
      historyEmpty: '暂无批量操作备份记录',
      historyRestoreBtn: '撤销恢复',
      historyUndoneTag: '已撤销',
      rowCheckboxAria: '勾选会话 {title}',
      feedbackPinOk: '已批量更新 {count} 个会话的置顶状态',
      feedbackStatusOk: '已批量将 {count} 个会话状态设为「{status}」',
      feedbackStatusClearedOk: '已批量清除 {count} 个会话的状态',
      feedbackArchiveOk: '已批量归档 {count} 个会话',
      feedbackTagsOk: '已批量更新 {count} 个会话的 #tag 标签',
      feedbackExportOk: '已批量导出 {count} 个会话 ({format})',
      feedbackHandoffOk: '已复制 {count} 个会话的交接简报到剪贴板',
      feedbackMigrateOk: '已将 {count} 个会话安全迁移至 {project}',
      feedbackDeleteOk: '已安全备份并移除 {count} 个会话',
      feedbackError: '批量操作未完成：{error}',
      noTransportError: '未配置会话批量操作后端通信桥'
    }),
    'zh-TW': Object.freeze({
      toggleTitle: '多選批次管理工作階段',
      toggleActiveTitle: '結束多選管理',
      toggleLabel: '批次管理',
      selectAll: '全選目前',
      deselectAll: '取消全選',
      invertSelect: '反選',
      exitBatch: '完成',
      selectedCount: '已選 {count} 項',
      dockAria: '工作階段批次操作塢',
      actPin: '置頂',
      actUnpin: '取消置頂',
      actStatus: '狀態',
      actArchive: '封存',
      actTags: '標籤',
      actExport: '匯出',
      actHandoff: '交接簡報',
      actMigrate: '跨專案遷移...',
      actDelete: '刪除',
      statusPanelTitle: '批次設定狀態',
      clearStatus: '清除狀態',
      tagInputPlaceholder: '輸入 #tag（多個以空格分隔）',
      tagApplyAdd: '新增標籤',
      tagApplyRemove: '移除標籤',
      exportTitle: '選擇批次匯出格式',
      exportMd: 'Markdown (.md)',
      exportHtml: '單檔案網頁 (.html)',
      exportJson: '結構化資料 (.json)',
      confirmMigrateTitle: '跨專案批次遷移工作階段',
      confirmDeleteTitle: '批次安全刪除工作階段（自動備份可復原）',
      confirmTargetLabel: '目標專案路徑或 Workspace URI',
      confirmTargetPlaceholder: '例如 D:/Projects/NewRepo 或 file:///D:/Projects/NewRepo',
      confirmImpactSessions: '受影響工作階段',
      confirmImpactSize: '預估資料總大小',
      confirmImpactBackup: '自動原子備份路徑承諾',
      confirmSafetyPromise: '執行前自動建立完整快照並逐檔校驗 SHA-256 雜湊，任何異常立即自動回滾，執行後可隨時一鍵無損復原。',
      confirmCancel: '取消',
      confirmSubmitMigrate: '確認遷移並自動備份',
      confirmSubmitDelete: '確認移入備份並刪除',
      confirmBusy: '正在校驗與備份...',
      confirmTargetRequired: '請輸入有效的目標專案路徑或 Workspace URI',
      undoBannerTitle: '已自動備份 · 一鍵復原',
      undoBtnQuick: '一鍵復原 ({sec}s)',
      undoBtnNormal: '一鍵復原',
      undoBusy: '正在還原並核驗 SHA-256...',
      undoDoneMsg: '已無損復原 {count} 個工作階段（SHA-256 校驗通過）',
      historyBtn: '歷史備份 ({count})',
      historyTitle: '歷史自動備份與復原紀錄',
      historyEmpty: '暫無批次操作備份紀錄',
      historyRestoreBtn: '復原',
      historyUndoneTag: '已復原',
      rowCheckboxAria: '勾選工作階段 {title}',
      feedbackPinOk: '已批次更新 {count} 個工作階段的置頂狀態',
      feedbackStatusOk: '已批次將 {count} 個工作階段狀態設為「{status}」',
      feedbackStatusClearedOk: '已批次清除 {count} 個工作階段的狀態',
      feedbackArchiveOk: '已批次封存 {count} 個工作階段',
      feedbackTagsOk: '已批次更新 {count} 個工作階段的 #tag 標籤',
      feedbackExportOk: '已批次匯出 {count} 個工作階段 ({format})',
      feedbackHandoffOk: '已複製 {count} 個工作階段的交接簡報到剪貼簿',
      feedbackMigrateOk: '已將 {count} 個工作階段安全遷移至 {project}',
      feedbackDeleteOk: '已安全備份並移除 {count} 個工作階段',
      feedbackError: '批次操作未完成：{error}',
      noTransportError: '未設定工作階段批次操作後端通訊橋'
    }),
    en: Object.freeze({
      toggleTitle: 'Batch manage conversations',
      toggleActiveTitle: 'Exit batch selection',
      toggleLabel: 'Select',
      selectAll: 'Select visible',
      deselectAll: 'Clear all',
      invertSelect: 'Invert',
      exitBatch: 'Done',
      selectedCount: '{count} selected',
      dockAria: 'Batch actions dock',
      actPin: 'Pin',
      actUnpin: 'Unpin',
      actStatus: 'Status',
      actArchive: 'Archive',
      actTags: 'Tag',
      actExport: 'Export',
      actHandoff: 'Handoff brief',
      actMigrate: 'Migrate project...',
      actDelete: 'Delete',
      statusPanelTitle: 'Set status',
      clearStatus: 'Clear status',
      tagInputPlaceholder: 'Enter #tag (space separated)',
      tagApplyAdd: 'Add tags',
      tagApplyRemove: 'Remove',
      exportTitle: 'Choose batch export format',
      exportMd: 'Markdown (.md)',
      exportHtml: 'Standalone HTML (.html)',
      exportJson: 'Structured JSON (.json)',
      confirmMigrateTitle: 'Migrate Conversations Across Projects',
      confirmDeleteTitle: 'Safe Batch Delete (Backed Up & Undoable)',
      confirmTargetLabel: 'Target project path or Workspace URI',
      confirmTargetPlaceholder: 'e.g. D:/Projects/NewRepo or file:///D:/Projects/NewRepo',
      confirmImpactSessions: 'Affected sessions',
      confirmImpactSize: 'Total data size',
      confirmImpactBackup: 'Automatic backup path',
      confirmSafetyPromise: 'A full atomic snapshot with per-file SHA-256 verification is created prior to changes, with instant rollback on error and 1-click lossless undo.',
      confirmCancel: 'Cancel',
      confirmSubmitMigrate: 'Confirm Migrate & Backup',
      confirmSubmitDelete: 'Backup & Delete',
      confirmBusy: 'Verifying & backing up...',
      confirmTargetRequired: 'Please enter a valid target project path or Workspace URI',
      undoBannerTitle: 'Auto-backed up · 1-Click Undo',
      undoBtnQuick: 'Undo ({sec}s)',
      undoBtnNormal: 'Undo',
      undoBusy: 'Restoring & verifying SHA-256...',
      undoDoneMsg: 'Restored {count} conversations (100% SHA-256 verified)',
      historyBtn: 'Backups ({count})',
      historyTitle: 'Automatic Backup & Undo History',
      historyEmpty: 'No batch backup transactions yet',
      historyRestoreBtn: 'Undo',
      historyUndoneTag: 'Undone',
      rowCheckboxAria: 'Select conversation {title}',
      feedbackPinOk: 'Updated pin state for {count} conversations',
      feedbackStatusOk: 'Updated status of {count} conversations to {status}',
      feedbackStatusClearedOk: 'Cleared status for {count} conversations',
      feedbackArchiveOk: 'Archived {count} conversations',
      feedbackTagsOk: 'Updated #tag labels for {count} conversations',
      feedbackExportOk: 'Exported {count} conversations ({format})',
      feedbackHandoffOk: 'Copied handoff brief for {count} conversations to clipboard',
      feedbackMigrateOk: 'Migrated {count} conversations to {project}',
      feedbackDeleteOk: 'Safely backed up and removed {count} conversations',
      feedbackError: 'Batch action failed: {error}',
      noTransportError: 'Batch session transport bridge is not configured'
    })
  });

  const BATCH_ICONS_SVG = Object.freeze({
    multiSelect: '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="6" height="6" rx="1.5"/><path d="m4.6 7 1.1 1.1 2-2.1"/><line x1="13" y1="7" x2="21" y2="7"/><rect x="3" y="14" width="6" height="6" rx="1.5"/><line x1="13" y1="17" x2="21" y2="17"/></svg>',
    check: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
    pin: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="rotate(45 12 12)"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></g></svg>',
    status: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.8 12.2 2.2 2.2 4.4-4.6"/></svg>',
    clearStatus: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="8.5" y1="8.5" x2="15.5" y2="15.5"/></svg>',
    archive: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1.5"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>',
    tag: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>',
    exportDoc: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/><polyline points="16 7 12 3 8 7"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    handoff: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6"/><path d="m13 9 3 3-3 3"/></svg>',
    migrate: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2"/><path d="M21 15H9"/><polyline points="13 11 9 15 13 19"/><path d="M3 11v7a2 2 0 0 0 2 2h2"/></svg>',
    trash: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 16 4v2"/><path d="M19 6v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>',
    shieldCheck: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>',
    undo: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>',
    history: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>',
    close: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
  });

  function resolveBatchCopy(lang) {
    const raw = String(lang || 'zh-CN').trim() || 'zh-CN';
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      try {
        return __AG_LOCALIZE_DICT__(raw, SESSION_BATCH_I18N, 'sessionBatch');
      } catch { }
    }
    const low = raw.toLowerCase();
    const fallbackKey = (low.startsWith('zh-tw') || low.startsWith('zh-hk'))
      ? 'zh-TW'
      : (low.startsWith('zh') ? 'zh-CN' : 'en');
    return SESSION_BATCH_I18N[fallbackKey] || SESSION_BATCH_I18N.en;
  }

  function resolveSweepHintPhrase(zhCn, zhTw, en, lang) {
    const raw = String(lang || 'zh-CN').trim() || 'zh-CN';
    const low = raw.toLowerCase();
    if (low.startsWith('zh-tw') || low.startsWith('zh-hk')) {
      return zhTw;
    }
    if (low.startsWith('zh')) {
      return zhCn;
    }
    if (rootScope && typeof rootScope.__AG_TR__ === 'function') {
      try {
        const hit = rootScope.__AG_TR__(zhCn);
        if (typeof hit === 'string' && hit && hit !== zhCn) return hit;
      } catch { }
    }
    return en;
  }

  function detectMacSweepPlatform(winRef, optionsRef) {
    if (optionsRef && typeof optionsRef.isMac === 'boolean') {
      return optionsRef.isMac;
    }
    let nav = (optionsRef && optionsRef.navigator) || null;
    const hasOwnWinNav = Boolean(
      winRef
      && typeof winRef === 'object'
      && Object.prototype.hasOwnProperty.call(winRef, 'navigator')
    );
    if (!nav && winRef && typeof winRef === 'object') {
      nav = hasOwnWinNav ? (winRef.navigator || null) : (winRef.navigator || null);
    }
    if (!nav && !hasOwnWinNav) {
      nav = (rootScope && rootScope.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
    }
    const rawPlatform = String(
      (optionsRef && optionsRef.platform)
      || (nav && nav.userAgentData && nav.userAgentData.platform)
      || (nav && nav.platform)
      || ''
    );
    const rawUa = String((nav && nav.userAgent) || '');
    if (/mac/i.test(rawPlatform)) return true;
    if (/macintosh|mac\s*os\s*x/i.test(rawUa) && !/iphone|ipad|ipod/i.test(rawUa)) return true;
    return false;
  }

  function resolveSweepHintCopy(lang, isMac = false) {
    const __AG_TR__ = (zhCn, zhTw, en) => resolveSweepHintPhrase(zhCn, zhTw, en, lang);
    const keycapText = isMac ? '\u2318 Cmd' : 'Ctrl';
    const baseTitle = __AG_TR__('按住 Ctrl 扫过会话即可多选', '按住 Ctrl 掃過工作階段即可多選', 'Hold Ctrl and sweep across rows to multi-select');
    return {
      ctrlKey: keycapText,
      sweepLabel: __AG_TR__('扫过即选', '掃過即選', 'Sweep'),
      sweepTitle: isMac ? String(baseTitle || '').replace(/\bCtrl\b/g, keycapText) : baseTitle
    };
  }

  function resolveHandoffClipboardFailedMessage(lang, count) {
    const __AG_TR__ = (zhCn, zhTw, en) => resolveSweepHintPhrase(zhCn, zhTw, en, lang);
    const tpl = __AG_TR__('已生成 {count} 个会话的交接简报，但未写入剪贴板，请手动复制', '已產生 {count} 個工作階段的交接簡報，但未寫入剪貼簿，請手動複製', 'Generated handoff brief for {count} conversations, but clipboard write failed. Please copy manually');
    return formatCopy(tpl, { count });
  }

  function formatCopy(template, vars = {}) {
    let out = String(template || '');
    for (const [k, v] of Object.entries(vars)) {
      out = out.split(`{${k}}`).join(String(v ?? ''));
    }
    return out;
  }

  function normalizeInlineTagsInput(rawInput) {
    const parts = String(rawInput || '').split(/[\s,，;；]+/).filter(Boolean);
    const seen = new Set();
    const out = [];
    for (const part of parts) {
      const clean = part.replace(/[\x00-\x1f\x7f]+/g, '').trim().replace(/^#+/, '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
    }
    return out;
  }

  function normalizeBatchRowSessionId(raw) {
    const value = String(raw || '').trim();
    if (!value || value === '_new' || value.startsWith('title:')) return '';
    return value;
  }

  function isImeComposingEvent(ev) {
    return Boolean(ev && (ev.isComposing === true || ev.keyCode === 229 || ev.which === 229));
  }

  function extractRowSessionId(row) {
    if (!row || typeof row.getAttribute !== 'function') return '';
    const direct = normalizeBatchRowSessionId(
      row.getAttribute('data-cascade-id')
      || row.getAttribute('data-session-id')
      || row.getAttribute('data-conversation-id')
      || ''
    );
    if (direct) return direct;
    if (typeof row.querySelector === 'function') {
      const link = row.querySelector('a[href*="/c/"]');
      const href = String(link?.getAttribute?.('href') || '');
      const m = href.match(/\/c\/([a-zA-Z0-9_-]+)/);
      const fromHref = normalizeBatchRowSessionId(m ? m[1] : '');
      if (fromHref) return fromHref;
    }
    try {
      const keys = Object.keys(row);
      const fiberKey = keys.find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      if (fiberKey) {
        let cur = row[fiberKey];
        for (let d = 0; d < 12 && cur; d += 1, cur = cur.return) {
          const p = cur.memoizedProps || cur.pendingProps;
          const cand = p?.conversationId || p?.cascadeId || p?.sessionId || p?.conversation?.id || p?.item?.id || (typeof cur.key === 'string' && /^[0-9a-f-]{20,}$/i.test(cur.key) ? cur.key : '');
          const fromFiber = normalizeBatchRowSessionId(typeof cand === 'string' ? cand : '');
          if (fromFiber) return fromFiber;
        }
      }
    } catch { }
    return '';
  }

  function extractRowTitleText(row, fallbackId = '') {
    if (!row) return fallbackId;
    if (typeof row.querySelector === 'function') {
      const titleEl = row.querySelector('[data-testid="conversation-title"], span.truncate, .truncate');
      const txt = String(titleEl?.textContent || '').trim();
      if (txt) return txt;
    }
    const raw = String(row.textContent || '').trim();
    return raw || fallbackId;
  }

  function getStatusPillApi() {
    if (typeof AGStatusPill !== 'undefined' && AGStatusPill) return AGStatusPill;
    if (rootScope && rootScope.AGStatusPill) return rootScope.AGStatusPill;
    if (typeof globalThis !== 'undefined' && globalThis.AGStatusPill) return globalThis.AGStatusPill;
    return null;
  }

  function getStatusOrderSafe() {
    const api = getStatusPillApi();
    return (api && Array.isArray(api.STATUS_ORDER) && api.STATUS_ORDER.length > 0)
      ? api.STATUS_ORDER
      : DEFAULT_STATUS_ORDER;
  }

  function getStatusLabelSafe(statusKey, lang) {
    const api = getStatusPillApi();
    if (api && typeof api.getStatusLabel === 'function') {
      try {
        const lbl = api.getStatusLabel(statusKey, lang);
        if (lbl) return lbl;
      } catch { }
    }
    return FALLBACK_STATUS_LABELS[statusKey] || String(statusKey || '');
  }

  function buildStatusFaceSvgSafe(size = 14) {
    const api = getStatusPillApi();
    if (api && typeof api.buildFaceSvgInner === 'function') {
      try {
        const svg = api.buildFaceSvgInner(size);
        if (svg) return svg;
      } catch { }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>`;
  }

  function isRowVisibleInCurrentFilter(row) {
    if (!row) return false;
    if (row.hidden === true) return false;
    if (typeof row.getAttribute === 'function') {
      if (row.getAttribute('data-ag-sb-filtered-out') === 'true') return false;
      if (row.getAttribute('data-ag-filtered-out') === 'true') return false;
      if (row.getAttribute('aria-hidden') === 'true') return false;
      if (row.getAttribute('data-ag-sb-covered') === 'true') return false;
      if (row.getAttribute('data-ag-sb-covered-child') === 'true') return false;
      if (row.getAttribute('data-ag-sb-group-empty') === 'true') return false;
    }
    if (row.style && row.style.display === 'none') return false;
    let cur = row.parentElement || row.parentNode;
    let depth = 0;
    while (cur && depth < 16) {
      if (cur.hidden === true) return false;
      if (cur.style && cur.style.display === 'none') return false;
      if (typeof cur.getAttribute === 'function') {
        if (cur.getAttribute('data-ag-sb-covered') === 'true') return false;
        if (cur.getAttribute('data-ag-sb-covered-child') === 'true') return false;
        if (cur.getAttribute('data-ag-sb-group-empty') === 'true') return false;
        if (cur.getAttribute('aria-hidden') === 'true') return false;
      }
      cur = cur.parentElement || cur.parentNode;
      depth += 1;
    }
    return true;
  }

  function buildSessionBatchCss() {
    return `
      .ag-sbm-header-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 5px 6px;
        padding: 4px 8px;
        min-width: 0;
        max-width: 100%;
        box-sizing: border-box;
        font-size: 12px;
        color: var(--foreground, #e4e4e7);
      }
      .ag-sbm-header-bar[data-theme="light"] {
        color: var(--foreground, #18181b);
      }
      .ag-sbm-header-lead {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex-wrap: nowrap;
      }
      .ag-sbm-ctrl-hint {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 18px;
        max-height: 20px;
        line-height: 1;
        font-size: 10px;
        color: var(--muted-foreground, #8e8e98);
        white-space: nowrap;
        flex-shrink: 0;
        user-select: none;
        pointer-events: none;
        opacity: 0;
        transform: translate3d(-4px, 0, 0) scale(0.98);
        transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      }
      .ag-sbm-ctrl-hint[data-open="true"] {
        opacity: 0.84;
        transform: translate3d(0, 0, 0) scale(1);
      }
      .ag-sbm-ctrl-hint[hidden] {
        display: none !important;
      }
      .ag-sbm-header-bar[data-theme="light"] .ag-sbm-ctrl-hint {
        color: var(--muted-foreground, #64748b);
      }
      .ag-sbm-header-bar:hover .ag-sbm-ctrl-hint[data-open="true"],
      .ag-sbm-header-bar[data-ctrl-pressed="true"] .ag-sbm-ctrl-hint[data-open="true"] {
        opacity: 0.96;
      }
      .ag-sbm-ctrl-keycap {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 16px;
        min-width: 24px;
        padding: 0 4px;
        border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        border-bottom-width: 2px;
        background: linear-gradient(180deg, rgba(255, 255, 255, 0.11) 0%, rgba(255, 255, 255, 0.04) 100%);
        box-shadow: 0 1px 0 rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.09);
        color: var(--foreground, #d4d4d8);
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Segoe UI", monospace;
        font-size: 9.5px;
        font-weight: 500;
        line-height: 1;
        letter-spacing: 0.01em;
        box-sizing: border-box;
        transform: translate3d(0, 0, 0);
      }
      .ag-sbm-ctrl-hint[data-open="true"] .ag-sbm-ctrl-keycap {
        animation-name: agSbmCtrlKeycapPress;
        animation-duration: 1.35s;
        animation-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
        animation-delay: 0.16s;
        animation-iteration-count: 2;
        animation-fill-mode: both;
      }
      .ag-sbm-header-bar[data-theme="light"] .ag-sbm-ctrl-keycap {
        border-color: rgba(15, 23, 42, 0.20);
        background: linear-gradient(180deg, #ffffff 0%, #f1f5f9 100%);
        box-shadow: 0 1px 0 rgba(15, 23, 42, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.92);
        color: #27272a;
      }
      .ag-sbm-header-bar[data-ctrl-pressed="true"] .ag-sbm-ctrl-keycap,
      .ag-sbm-header-bar[data-ctrl-pressed="true"] .ag-sbm-ctrl-hint[data-open="true"] .ag-sbm-ctrl-keycap {
        animation: none;
        transform: translate3d(0, 1.5px, 0);
        border-bottom-width: 1px;
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 65%, transparent);
        color: var(--ag-host-accent, var(--primary, #3274f6));
        box-shadow: none;
      }
      .ag-sbm-ctrl-hint-text {
        font-size: 10px;
        line-height: 1;
        letter-spacing: 0.01em;
      }
      @keyframes agSbmCtrlKeycapPress {
        0%, 24%, 76%, 100% {
          transform: translate3d(0, 0, 0);
        }
        42%, 58% {
          transform: translate3d(0, 1.5px, 0);
        }
      }
      [${SWEEPING_ATTR}="true"],
      [${SWEEPING_ATTR}="true"] * {
        user-select: none !important;
        -webkit-user-select: none !important;
      }
      .ag-sbm-toggle-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        height: 23px;
        padding: 0 7px;
        border-radius: 6px;
        border: 1px solid var(--border, rgba(128, 128, 128, 0.22));
        background: transparent;
        color: var(--muted-foreground, #a1a1aa);
        font-family: inherit;
        font-size: 11px;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        user-select: none;
        transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      }
      .ag-sbm-header-bar[data-theme="light"] .ag-sbm-toggle-btn {
        color: var(--muted-foreground, #52525b);
        border-color: var(--border, rgba(24, 24, 27, 0.16));
      }
      .ag-sbm-toggle-btn:hover {
        color: var(--foreground, #f4f4f5);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 12%, transparent);
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 36%, transparent);
      }
      .ag-sbm-header-bar[data-theme="light"] .ag-sbm-toggle-btn:hover {
        color: var(--foreground, #18181b);
      }
      .ag-sbm-toggle-btn:focus-visible {
        outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
        outline-offset: 2px;
      }
      .ag-sbm-toggle-btn:active {
        transform: scale(0.97);
      }
      .ag-sbm-toggle-btn[aria-pressed="true"] {
        color: var(--ag-host-accent, var(--primary, #3274f6));
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 52%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 14%, transparent);
      }

      .ag-sbm-select-tools {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
        min-width: 0;
        max-width: 100%;
        opacity: 0;
        transform: translate3d(0, -4px, 0) scale(0.98);
        pointer-events: none;
        transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      }
      .ag-sbm-select-tools[data-open="true"] {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
        pointer-events: auto;
      }
      .ag-sbm-select-tools[hidden] {
        display: none !important;
      }
      .ag-sbm-mini-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 22px;
        padding: 0 6px;
        border-radius: 5px;
        border: 1px solid var(--border, rgba(128, 128, 128, 0.22));
        background: rgba(128, 128, 128, 0.08);
        color: inherit;
        font-family: inherit;
        font-size: 11px;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), opacity 130ms ease;
      }
      .ag-sbm-mini-btn:hover {
        opacity: 0.92;
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 45%, transparent);
      }
      .ag-sbm-mini-btn:focus-visible {
        outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
        outline-offset: 2px;
      }
      .ag-sbm-mini-btn:active {
        transform: scale(0.97);
      }
      .ag-sbm-count-pill {
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        color: var(--ag-host-accent, var(--primary, #3274f6));
        font-weight: 500;
        white-space: nowrap;
        flex-shrink: 0;
        padding: 0 4px;
      }

      /* 会话行左侧原生圆角复选框 */
      .ag-sbm-row-checkbox {
        appearance: none;
        position: relative;
        z-index: 3;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 16px;
        height: 16px;
        margin-right: 6px;
        padding: 0;
        border-radius: 5px;
        border: 1.5px solid var(--muted-foreground, rgba(161, 161, 170, 0.65));
        background: transparent;
        color: #ffffff;
        cursor: pointer;
        flex-shrink: 0;
        opacity: 0;
        transform: scale(0.82);
        pointer-events: none;
        transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      }
      [data-ag-batch-mode="true"] .ag-sbm-row-checkbox,
      .ag-sbm-row-checkbox[data-visible="true"] {
        opacity: 1;
        transform: scale(1);
        pointer-events: auto;
      }
      .ag-sbm-row-checkbox[hidden] {
        display: none !important;
      }
      .ag-sbm-row-checkbox svg {
        opacity: 0;
        transform: scale(0.6);
        transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease;
      }
      .ag-sbm-row-checkbox[aria-checked="true"] {
        background: var(--ag-host-accent, var(--primary, #3274f6));
        border-color: var(--ag-host-accent, var(--primary, #3274f6));
      }
      .ag-sbm-row-checkbox[aria-checked="true"] svg {
        opacity: 1;
        transform: scale(1);
      }
      .ag-sbm-row-checkbox:hover {
        border-color: var(--ag-host-accent, var(--primary, #3274f6));
      }
      .ag-sbm-row-checkbox:focus-visible {
        outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
        outline-offset: 2px;
      }
      .ag-sbm-row-checkbox:active {
        transform: scale(0.97);
      }
      ${ROW_SELECTOR}[data-ag-batch-selected="true"],
      ${FILTER_RESULT_ROW_SELECTOR}[data-ag-batch-selected="true"],
      ${RECENT_ROW_SELECTOR}[data-ag-batch-selected="true"] {
        background-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 11%, transparent) !important;
      }
      ${FILTER_RESULT_ROW_SELECTOR} .ag-sbm-row-checkbox {
        margin-right: 0;
      }
      ${RECENT_ROW_SELECTOR} .ag-sbm-row-checkbox {
        margin-right: 6px;
      }

      /* 对话主区居中、聊天输入框上方防碰撞单行批量操作动作坞（纯 transform + opacity GPU 动画） */
      .ag-sbm-dock {
        position: fixed;
        left: 50%;
        bottom: 138px;
        z-index: 2147483640;
        display: flex;
        flex-direction: column;
        gap: 7px;
        min-width: min(280px, calc(100vw - 24px));
        max-width: min(760px, calc(100vw - 24px));
        padding: 8px 11px;
        border-radius: 12px;
        border: 1px solid var(--border, rgba(255, 255, 255, 0.14));
        background: var(--background, rgba(24, 24, 28, 0.97));
        color: var(--foreground, #f4f4f5);
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.42);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        opacity: 0;
        transform: translate3d(-50%, 14px, 0) scale(0.97);
        pointer-events: none;
        transition: transform 190ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;
      }
      .ag-sbm-dock[data-theme="light"] {
        border-color: var(--border, rgba(15, 23, 42, 0.12));
        background: var(--background, rgba(255, 255, 255, 0.97));
        color: var(--foreground, #18181b);
        box-shadow: 0 12px 30px rgba(15, 23, 42, 0.14);
      }
      .ag-sbm-dock[data-open="true"] {
        opacity: 1;
        transform: translate3d(-50%, 0, 0) scale(1);
        pointer-events: auto;
      }
      .ag-sbm-dock-actions {
        display: flex;
        align-items: center;
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
        gap: 5px;
      }
      .ag-sbm-dock-actions::-webkit-scrollbar {
        display: none;
      }
      .ag-sbm-action-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 27px;
        padding: 0 8px;
        border-radius: 7px;
        border: 1px solid var(--border, rgba(128, 128, 128, 0.22));
        background: rgba(128, 128, 128, 0.10);
        color: inherit;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 500;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      }
      .ag-sbm-action-btn:hover:not(:disabled) {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 46%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 14%, transparent);
      }
      .ag-sbm-action-btn:focus-visible {
        outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
        outline-offset: 2px;
      }
      .ag-sbm-action-btn:active:not(:disabled) {
        transform: scale(0.97);
      }
      .ag-sbm-action-btn:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      .ag-sbm-action-btn.is-danger {
        color: #ef4444;
        border-color: rgba(239, 68, 68, 0.32);
        background: rgba(239, 68, 68, 0.10);
      }
      .ag-sbm-dock[data-theme="light"] .ag-sbm-action-btn.is-danger {
        color: #dc2626;
      }

      /* 动作坞内联二级面板（打 #tag / 导出格式选择） */
      .ag-sbm-subpanel {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        padding-top: 6px;
        border-top: 1px solid var(--border, rgba(128, 128, 128, 0.18));
        opacity: 1;
        transform: translate3d(0, 0, 0);
        transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      }
      .ag-sbm-subpanel[hidden] {
        display: none !important;
      }
      .ag-sbm-status-panel {
        gap: 5px;
      }
      .ag-sbm-status-title {
        font-size: 11px;
        color: var(--muted-foreground, #a1a1aa);
        margin-right: 2px;
        white-space: nowrap;
      }
      .ag-sbm-dock[data-theme="light"] .ag-sbm-status-title {
        color: var(--muted-foreground, #52525b);
      }
      .ag-sbm-status-chip {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 24px;
        padding: 0 8px 0 6px;
        border-radius: 999px;
        border: 1px solid var(--ag-status-pill-border, var(--border, rgba(128, 128, 128, 0.24)));
        background: var(--ag-status-pill-bg, rgba(128, 128, 128, 0.10));
        color: var(--ag-status-pill-text, inherit);
        font-family: inherit;
        font-size: 11px;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      }
      .ag-sbm-status-chip:hover {
        opacity: 0.94;
        transform: translate3d(0, -1px, 0);
      }
      .ag-sbm-status-chip:active {
        transform: scale(0.95);
      }
      .ag-sbm-status-chip:focus-visible,
      .ag-sbm-status-clear-btn:focus-visible {
        outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
        outline-offset: 2px;
      }
      .ag-sbm-status-ico {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        flex-shrink: 0;
      }
      .ag-sbm-status-ico .ag-status-pill-svg {
        width: 14px;
        height: 14px;
        display: block;
      }
      .ag-sbm-status-chip.ag-status-pill-scope {
        --ag-status-pill-bg: rgba(128, 128, 128, 0.12);
        --ag-status-pill-text: var(--foreground, #ececef);
        --ag-status-pill-accent: #8a8a94;
        --ag-status-pill-border: rgba(255, 255, 255, 0.14);
        --ag-status-pill-track: rgba(255, 255, 255, 0.18);
        --ag-status-pill-inverse: #ffffff;
      }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="todo"] {
        --ag-status-pill-bg: rgba(167, 139, 250, 0.14);
        --ag-status-pill-accent: rgb(167, 139, 250);
        --ag-status-pill-border: rgba(167, 139, 250, 0.30);
      }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="in_progress"] {
        --ag-status-pill-bg: rgba(251, 146, 60, 0.14);
        --ag-status-pill-accent: #fb923c;
        --ag-status-pill-border: rgba(251, 146, 60, 0.30);
        --ag-status-pill-track: rgba(251, 146, 60, 0.24);
      }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="in_review"] {
        --ag-status-pill-bg: rgba(96, 165, 250, 0.14);
        --ag-status-pill-accent: #60a5fa;
        --ag-status-pill-border: rgba(96, 165, 250, 0.30);
        --ag-status-pill-track: rgba(96, 165, 250, 0.24);
      }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="completed"] {
        --ag-status-pill-bg: rgba(34, 197, 94, 0.14);
        --ag-status-pill-accent: #16a34a;
        --ag-status-pill-border: rgba(34, 197, 94, 0.30);
      }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="shipped"] {
        --ag-status-pill-bg: rgba(236, 72, 153, 0.14);
        --ag-status-pill-accent: #db2777;
        --ag-status-pill-border: rgba(236, 72, 153, 0.30);
      }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="paused"] {
        --ag-status-pill-bg: rgba(245, 158, 11, 0.14);
        --ag-status-pill-accent: #f59e0b;
        --ag-status-pill-border: rgba(245, 158, 11, 0.30);
      }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="blocked"] {
        --ag-status-pill-bg: rgba(239, 68, 68, 0.14);
        --ag-status-pill-accent: #ef4444;
        --ag-status-pill-border: rgba(239, 68, 68, 0.30);
      }
      .ag-sbm-status-chip.ag-status-pill-scope[data-theme="light"] {
        --ag-status-pill-text: var(--foreground, #18181b);
        --ag-status-pill-border: rgba(15, 23, 42, 0.16);
      }
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-ring,
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-progress-group,
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-face { opacity: 0; }
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-ring-fill { fill: var(--ag-status-pill-accent); stroke: none; }
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-ring-dashed,
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-ring-solid { fill: none; stroke: var(--ag-status-pill-accent); }
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-ring-track { opacity: 1; fill: none; stroke: var(--ag-status-pill-track); }
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-ring-arc { opacity: 1; fill: none; stroke: var(--ag-status-pill-accent); stroke-dasharray: 56.55; stroke-dashoffset: 27; transform: rotate(-90deg); transform-origin: 12px 12px; }
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-stroke { fill: none; stroke: var(--ag-status-pill-accent); }
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-dot { fill: var(--ag-status-pill-accent); }
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-inverse-stroke { fill: none; stroke: var(--ag-status-pill-inverse); }
      .ag-sbm-status-chip.ag-status-pill-scope .ag-status-pill-inverse-fill { fill: var(--ag-status-pill-inverse); }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="draft"] .ag-status-pill-ring-dashed { opacity: 1; }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="todo"] .ag-status-pill-ring-solid,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="canceled"] .ag-status-pill-ring-solid,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="paused"] .ag-status-pill-ring-solid,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="blocked"] .ag-status-pill-ring-solid { opacity: 1; }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="in_progress"] .ag-status-pill-progress-group,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="in_review"] .ag-status-pill-progress-group { opacity: 1; }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="in_review"] .ag-status-pill-ring-arc { stroke-dashoffset: 14; }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="completed"] .ag-status-pill-ring-fill,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="shipped"] .ag-status-pill-ring-fill { opacity: 1; }
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="draft"] .ag-status-pill-face-draft,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="todo"] .ag-status-pill-face-todo,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="in_progress"] .ag-status-pill-face-in-progress,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="in_review"] .ag-status-pill-face-in-review,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="completed"] .ag-status-pill-face-completed,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="shipped"] .ag-status-pill-face-shipped,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="canceled"] .ag-status-pill-face-canceled,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="paused"] .ag-status-pill-face-paused,
      .ag-sbm-status-chip.ag-status-pill-scope[data-status="blocked"] .ag-status-pill-face-blocked { opacity: 1; }
      .ag-sbm-status-clear-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 24px;
        padding: 0 8px;
        border-radius: 999px;
        border: 1px solid rgba(239, 68, 68, 0.30);
        background: rgba(239, 68, 68, 0.08);
        color: #ef4444;
        font-family: inherit;
        font-size: 11px;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      }
      .ag-sbm-dock[data-theme="light"] .ag-sbm-status-clear-btn {
        color: #dc2626;
      }
      .ag-sbm-status-clear-btn:hover {
        opacity: 0.92;
      }
      .ag-sbm-status-clear-btn:active {
        transform: scale(0.95);
      }
      .ag-sbm-input {
        flex: 1 1 160px;
        min-width: 140px;
        height: 28px;
        padding: 0 9px;
        border-radius: 7px;
        border: 1px solid var(--border, rgba(128, 128, 128, 0.28));
        background: rgba(128, 128, 128, 0.08);
        color: inherit;
        font-family: inherit;
        font-size: 12px;
        outline: none;
      }
      .ag-sbm-input:focus,
      .ag-sbm-input:focus-visible {
        outline: none;
        box-shadow: none;
        border-color: rgba(128, 128, 128, 0.35);
      }

      /* 二次确认安全对话框（跨项目迁移 / 批量删除） */
      .ag-sbm-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 2147483645;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(0, 0, 0, 0.52);
        opacity: 0;
        pointer-events: none;
        will-change: opacity;
        transition: opacity 160ms ease;
      }
      .ag-sbm-modal-backdrop[data-open="true"] {
        opacity: 1;
        pointer-events: auto;
      }
      .ag-sbm-modal-backdrop[hidden] {
        display: none !important;
      }
      .ag-sbm-modal-card {
        width: 100%;
        max-width: 460px;
        padding: 18px;
        border-radius: 14px;
        border: 1px solid var(--border, rgba(255, 255, 255, 0.14));
        background: var(--background, #18181c);
        color: var(--foreground, #f4f4f5);
        box-shadow: 0 22px 54px rgba(0, 0, 0, 0.46);
        transform: translate3d(0, 10px, 0) scale(0.97);
        opacity: 0;
        transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;
      }
      .ag-sbm-modal-backdrop[data-theme="light"] .ag-sbm-modal-card {
        border-color: var(--border, rgba(15, 23, 42, 0.14));
        background: var(--background, #ffffff);
        color: var(--foreground, #18181b);
        box-shadow: 0 20px 48px rgba(15, 23, 42, 0.18);
      }
      .ag-sbm-modal-backdrop[data-open="true"] .ag-sbm-modal-card {
        transform: translate3d(0, 0, 0) scale(1);
        opacity: 1;
      }
      .ag-sbm-modal-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 12px;
        min-width: 0;
      }
      .ag-sbm-modal-title {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        margin: 0;
        min-width: 0;
        flex: 1 1 auto;
        font-size: 14px;
        font-weight: 500;
      }
      .ag-sbm-modal-title > span {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbm-impact-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 7px;
        margin: 10px 0;
        padding: 10px 12px;
        border-radius: 9px;
        border: 1px solid var(--border, rgba(128, 128, 128, 0.2));
        background: rgba(128, 128, 128, 0.07);
        font-size: 12px;
      }
      .ag-sbm-impact-row {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        justify-content: space-between;
        gap: 4px 10px;
        min-width: 0;
      }
      .ag-sbm-impact-val {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 11.5px;
        word-break: break-all;
        text-align: right;
      }
      .ag-sbm-promise-note {
        margin: 8px 0 12px;
        font-size: 11.5px;
        line-height: 1.45;
        color: var(--muted-foreground, #a1a1aa);
      }
      .ag-sbm-modal-backdrop[data-theme="light"] .ag-sbm-promise-note {
        color: var(--muted-foreground, #52525b);
      }
      .ag-sbm-field-group {
        display: flex;
        flex-direction: column;
        gap: 5px;
        margin-bottom: 10px;
      }
      .ag-sbm-field-label {
        font-size: 12px;
        font-weight: 500;
      }
      .ag-sbm-err-msg {
        margin: 4px 0 8px;
        font-size: 11.5px;
        color: #ef4444;
      }
      .ag-sbm-err-msg[hidden] {
        display: none !important;
      }
      .ag-sbm-modal-foot {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 12px;
      }
      .ag-sbm-primary-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 30px;
        padding: 0 13px;
        border-radius: 8px;
        border: 0;
        background: var(--ag-host-accent, var(--primary, #3274f6));
        color: #ffffff;
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      }
      .ag-sbm-primary-btn:hover:not(:disabled) {
        opacity: 0.9;
      }
      .ag-sbm-primary-btn:focus-visible {
        outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
        outline-offset: 2px;
      }
      .ag-sbm-primary-btn.is-danger {
        background: #dc2626;
      }
      .ag-sbm-primary-btn:active:not(:disabled) {
        transform: scale(0.97);
      }
      .ag-sbm-primary-btn[disabled] {
        opacity: 0.55;
        cursor: not-allowed;
      }

      /* 「已自动备份 · 一键撤销」安全横条与历史备份列表 */
      .ag-sbm-undo-banner {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 2147483642;
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-width: min(300px, calc(100vw - 24px));
        max-width: min(460px, calc(100vw - 24px));
        padding: 10px 12px;
        border-radius: 12px;
        border: 1px solid color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 40%, rgba(128, 128, 128, 0.25));
        background: var(--background, rgba(24, 24, 28, 0.97));
        color: var(--foreground, #f4f4f5);
        box-shadow: 0 14px 34px rgba(0, 0, 0, 0.36);
        opacity: 0;
        transform: translate3d(0, 14px, 0) scale(0.98);
        pointer-events: none;
        transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease;
      }
      .ag-sbm-undo-banner[data-theme="light"] {
        background: var(--background, rgba(255, 255, 255, 0.98));
        color: var(--foreground, #18181b);
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.14);
      }
      .ag-sbm-undo-banner[data-open="true"] {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
        pointer-events: auto;
      }
      .ag-sbm-undo-top {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-width: 0;
      }
      .ag-sbm-undo-info {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
      }
      .ag-sbm-undo-text-wrap {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .ag-sbm-undo-headline {
        font-size: 12px;
        font-weight: 500;
      }
      .ag-sbm-undo-sub {
        font-size: 11px;
        color: var(--muted-foreground, #a1a1aa);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbm-undo-actions {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
      .ag-sbm-history-drawer {
        display: flex;
        flex-direction: column;
        gap: 5px;
        max-height: 180px;
        overflow-y: auto;
        padding-top: 6px;
        border-top: 1px solid var(--border, rgba(128, 128, 128, 0.2));
      }
      .ag-sbm-history-drawer[hidden] {
        display: none !important;
      }
      .ag-sbm-history-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-width: 0;
        padding: 5px 7px;
        border-radius: 7px;
        background: rgba(128, 128, 128, 0.08);
        font-size: 11.5px;
      }
      .ag-sbm-history-item > span:first-child {
        flex: 1 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      @media (prefers-reduced-motion: reduce) {
        .ag-sbm-toggle-btn,
        .ag-sbm-ctrl-hint,
        .ag-sbm-ctrl-keycap,
        .ag-sbm-select-tools,
        .ag-sbm-mini-btn,
        .ag-sbm-row-checkbox,
        .ag-sbm-row-checkbox svg,
        .ag-sbm-dock,
        .ag-sbm-action-btn,
        .ag-sbm-status-chip,
        .ag-sbm-status-clear-btn,
        .ag-sbm-subpanel,
        .ag-sbm-modal-backdrop,
        .ag-sbm-modal-card,
        .ag-sbm-primary-btn,
        .ag-sbm-undo-banner {
          transition: none !important;
        }
        .ag-sbm-ctrl-hint,
        .ag-sbm-ctrl-hint[data-open="true"] {
          transform: none !important;
        }
        .ag-sbm-ctrl-keycap,
        .ag-sbm-ctrl-hint[data-open="true"] .ag-sbm-ctrl-keycap {
          animation: none !important;
          transform: none !important;
        }
        .ag-sbm-toggle-btn:active,
        .ag-sbm-mini-btn:active,
        .ag-sbm-row-checkbox:active,
        .ag-sbm-action-btn:active,
        .ag-sbm-status-chip:active,
        .ag-sbm-status-clear-btn:active,
        .ag-sbm-primary-btn:active {
          transform: none !important;
        }
      }
    `;
  }

  function markPluginOwned(el) {
    if (!el || typeof el.setAttribute !== 'function') return;
    try { el.setAttribute(PLUGIN_OWNED_ATTR, 'true'); } catch { }
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') {
      try { globalThis.__AG_MARK_PLUGIN_NODE__(el); } catch { }
    }
  }

  function createDefaultBatchTransport(options = {}) {
    return async function invokeDefaultRoute(payload) {
      if (typeof options.invokeBatchAction === 'function') {
        return await options.invokeBatchAction(payload);
      }
      if (typeof options.invokeBackend === 'function') {
        return await options.invokeBackend(payload);
      }
      if (typeof options.transport === 'function') {
        return await options.transport(payload);
      }
      const g = typeof globalThis !== 'undefined' ? globalThis : null;
      const hostTransport = g && g.__AGContextMeterHostTransport;
      if (hostTransport && typeof hostTransport.invoke === 'function') {
        return await hostTransport.invoke('/session-batch-action', {
          method: 'POST',
          body: payload
        });
      }
      const fetchFn = options.fetch || (g && typeof g.fetch === 'function' ? g.fetch.bind(g) : null);
      if (!fetchFn) {
        return { ok: false, code: 'NO_BATCH_TRANSPORT', error: resolveBatchCopy(options.lang).noTransportError };
      }
      const base = String(options.apiBaseUrl || '').replace(/\/+$/, '');
      const resp = await fetchFn(`${base}/session-batch-action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload || {})
      });
      return await resp.json();
    };
  }

  function isRightSideAuxPanelAside(candidate, doc) {
    if (!candidate || candidate.nodeType !== 1) return true;
    if (typeof candidate.hasAttribute === 'function' && candidate.hasAttribute('data-side-panel-open')) {
      return true;
    }
    if (typeof candidate.getAttribute === 'function') {
      if (candidate.getAttribute('data-side-panel-open') != null) return true;
      if (candidate.getAttribute('data-aux-pane-open') != null) return true;
      if (candidate.getAttribute('data-side-panel-focus-scope') != null) return true;
      if (candidate.getAttribute('data-aux-pane-focus-scope') != null) return true;
      if (candidate.getAttribute('data-side-panel-body') != null) return true;
    }
    if (typeof candidate.closest === 'function' && candidate.closest('[data-side-panel-open], [data-aux-pane-open], [data-side-panel-focus-scope], [data-aux-pane-focus-scope], [data-side-panel-body]')) {
      return true;
    }
    if (typeof candidate.querySelector === 'function' && candidate.querySelector('[data-side-panel-focus-scope], [data-aux-pane-focus-scope], [data-side-panel-body]')) {
      return true;
    }
    if (typeof candidate.getBoundingClientRect === 'function') {
      const rect = candidate.getBoundingClientRect();
      const winObj = (doc && doc.defaultView) || (typeof window !== 'undefined' ? window : null);
      const viewportWidth = Number(
        (winObj && winObj.innerWidth)
        || (doc && doc.documentElement && doc.documentElement.clientWidth)
        || 0
      );
      if (rect && Number.isFinite(rect.left) && viewportWidth > 0) {
        const centerX = Number.isFinite(rect.width) && rect.width > 0
          ? (rect.left + (rect.width / 2))
          : rect.left;
        if (rect.left >= viewportWidth * 0.5 || centerX >= viewportWidth * 0.5) {
          return true;
        }
      }
    }
    return false;
  }

  function findSidebarBatchHeaderAnchor(doc, customContainer = null) {
    if (customContainer && typeof customContainer.appendChild === 'function') {
      return { mode: 'append', parent: customContainer, beforeNode: null };
    }
    if (!doc || typeof doc.querySelector !== 'function') return null;

    const explicitHeader = doc.querySelector(
      '[data-testid="conversation-list-header"], [data-testid="sidebar-conversations-header"], [data-ag-sidebar-header="true"]'
    );
    if (explicitHeader) {
      return { mode: 'append', parent: explicitHeader, beforeNode: null };
    }

    const sidebarList = doc.querySelector(SIDEBAR_LIST_SELECTOR);
    if (sidebarList && sidebarList.parentElement && sidebarList.parentElement !== doc.body) {
      const parent = sidebarList.parentElement;
      const topPluginChild = Array.from(parent.children || []).find((ch) => (
        ch
        && ch.nodeType === 1
        && (
          ch.getAttribute?.('data-ag-sidebar-filter') === 'bar'
          || ch.getAttribute?.('data-testid') === 'ag-sidebar-status-filter-bar'
          || ch.getAttribute?.('data-testid') === 'ag-sidebar-recent-section'
          || ch.getAttribute?.('data-testid') === 'ag-sidebar-status-filter-results'
        )
      ));
      return { mode: 'before', parent, beforeNode: topPluginChild || sidebarList };
    }

    const firstRow = doc.querySelector(ROW_SELECTOR);
    if (firstRow && firstRow.parentElement) {
      return { mode: 'before', parent: firstRow.parentElement, beforeNode: firstRow };
    }

    const explicitLeftSidebar = doc.querySelector('[data-testid="left-sidebar"]');
    if (explicitLeftSidebar && !isRightSideAuxPanelAside(explicitLeftSidebar, doc)) {
      return { mode: 'prepend', parent: explicitLeftSidebar, beforeNode: explicitLeftSidebar.firstChild || null };
    }

    if (typeof doc.querySelectorAll === 'function') {
      const asideCandidates = Array.from(doc.querySelectorAll('aside'));
      for (const candidate of asideCandidates) {
        if (!candidate || isRightSideAuxPanelAside(candidate, doc)) continue;
        return { mode: 'prepend', parent: candidate, beforeNode: candidate.firstChild || null };
      }
    } else {
      const fallbackAside = doc.querySelector('aside');
      if (fallbackAside && !isRightSideAuxPanelAside(fallbackAside, doc)) {
        return { mode: 'prepend', parent: fallbackAside, beforeNode: fallbackAside.firstChild || null };
      }
    }
    return null;
  }

  function resolveRowCheckboxInsertion(row) {
    if (!row) return null;
    if (typeof row.getAttribute === 'function' && row.getAttribute('data-ag-sb-result-row') === 'true') {
      return { parent: row, beforeNode: row.firstChild || null };
    }
    if (typeof row.getAttribute === 'function' && row.getAttribute('data-ag-recent-row') === 'true') {
      const leftWrap = typeof row.querySelector === 'function' ? row.querySelector('.ag-sbr-row-left') : null;
      if (leftWrap) return { parent: leftWrap, beforeNode: leftWrap.firstChild || null };
      return { parent: row, beforeNode: row.firstChild || null };
    }
    if (typeof row.querySelector === 'function') {
      const titleEl = row.querySelector('[data-testid="conversation-title"], span.truncate, .truncate');
      if (titleEl && titleEl.parentElement) {
        return { parent: titleEl.parentElement, beforeNode: titleEl };
      }
    }
    return { parent: row, beforeNode: row.firstChild || null };
  }

  function triggerBrowserDownloadFallback(win, doc, content, filename, format) {
    try {
      const BlobCtor = win?.Blob || (typeof Blob !== 'undefined' ? Blob : null);
      const UrlObj = win?.URL || (typeof URL !== 'undefined' ? URL : null);
      if (!BlobCtor || !UrlObj || typeof UrlObj.createObjectURL !== 'function' || !doc?.createElement) {
        return false;
      }
      const mime = format === 'html'
        ? 'text/html;charset=utf-8'
        : (format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8');
      const blob = new BlobCtor([content], { type: mime });
      const url = UrlObj.createObjectURL(blob);
      const link = doc.createElement('a');
      link.href = url;
      link.download = filename || `batch-export.${format}`;
      link.style.display = 'none';
      (doc.body || doc.documentElement)?.appendChild?.(link);
      link.click?.();
      try { link.remove?.(); } catch { }
      try { UrlObj.revokeObjectURL?.(url); } catch { }
      return true;
    } catch {
      return false;
    }
  }

  function createSessionBatchController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    let mountTarget = options.container || options.mountTarget || null;
    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';

    const invokeAction = createDefaultBatchTransport(options);
    const selectedIds = new Set();
    let entryVisible = options.entryVisible !== false;
    let selectionMode = false;
    let started = false;
    let disposed = false;
    let lastClickedSessionId = '';
    let lastClickedSection = '';
    let activeSubpanel = '';
    let activeConfirmSpec = null;
    let latestUndoTx = null;
    let historyTransactions = [];
    let historyOpen = false;
    let undoCountdownTimer = null;
    let observer = null;
    let filterRenderedHandler = null;
    let recentRenderedHandler = null;
    let mutationSyncTimer = null;
    let mutationSyncRaf = null;
    let dockPositionRaf = null;
    let dockResizeTimer = null;
    let dockResizeHandler = null;
    let batchActionBusy = false;
    let confirmSubmitting = false;
    let undoInFlight = false;
    let confirmPreviewSeq = 0;
    let historyRequestSeq = 0;
    let confirmReturnFocusEl = null;

    let headerBarEl = null;
    let headerLeadEl = null;
    let toggleBtnEl = null;
    let ctrlHintEl = null;
    let ctrlKeycapEl = null;
    let ctrlHintTextEl = null;
    let selectToolsEl = null;
    let selectAllBtnEl = null;
    let invertBtnEl = null;
    let countPillEl = null;
    let exitBtnEl = null;

    let dockEl = null;
    let pinBtnEl = null;
    let statusBtnEl = null;
    let archiveBtnEl = null;
    let tagsBtnEl = null;
    let exportBtnEl = null;
    let handoffBtnEl = null;
    let migrateBtnEl = null;
    let deleteBtnEl = null;
    let statusPanelEl = null;
    let statusPanelRenderSig = '';
    let tagPanelEl = null;
    let tagInputEl = null;
    let exportPanelEl = null;
    let lastHandoffBrief = null;

    let modalBackdropEl = null;
    let modalCardEl = null;
    let modalTitleEl = null;
    let modalTargetGroupEl = null;
    let modalTargetInputEl = null;
    let modalImpactSessionsEl = null;
    let modalImpactSizeEl = null;
    let modalImpactBackupEl = null;
    let modalErrEl = null;
    let modalSubmitBtnEl = null;

    let undoBannerEl = null;
    let undoSubTextEl = null;
    let undoQuickBtnEl = null;
    let historyToggleBtnEl = null;
    let historyDrawerEl = null;

    const boundRows = new WeakSet();
    const rowClickHandlers = new Map();
    const sweepState = {
      active: false,
      mode: '',
      selectValue: true,
      visitedIds: new Set(),
      lastRowId: '',
      originRowId: '',
      hasSwipedMultiple: false,
      ctrlPressed: false,
      ctrlComboUsed: false,
      ctrlLastX: null,
      ctrlLastY: null,
      ctrlAnchorRow: null,
      ctrlAnchorRowId: '',
      suppressClickUntil: 0,
      suppressClickIds: new Set()
    };
    let sweepKeyupHandler = null;
    let sweepPointerDownHandler = null;
    let sweepPointerMoveHandler = null;
    let sweepPointerOverHandler = null;
    let sweepPointerUpHandler = null;
    let sweepWinPointerUpHandler = null;
    let sweepPointerCancelHandler = null;
    let sweepClickSuppressHandler = null;
    let sweepBlurHandler = null;
    let tagInputComposing = false;
    let modalTargetInputComposing = false;
    let cachedSidebarBounds = null;
    let ctrlHoverSweepRaf = null;
    let pendingCtrlHoverSweepEvent = null;
    let deferredMutationSyncOnWake = false;
    let visibilityWakeHandler = null;
    let windowFocusWakeHandler = null;

    function isMacSweepPlatform() {
      return detectMacSweepPlatform(win, options);
    }

    function getActiveLang() {
      return typeof options.getLang === 'function' ? (options.getLang() || currentLang) : currentLang;
    }

    function getCopy() {
      return resolveBatchCopy(getActiveLang());
    }

    function resolveTheme() {
      if (typeof options.getTheme === 'function') {
        try { return options.getTheme() === 'light' ? 'light' : 'dark'; } catch { }
      }
      return currentTheme;
    }

    function ensureStyles() {
      if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
      if (typeof doc.getElementById === 'function' && doc.getElementById(STYLE_ID)) return;
      const style = doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = buildSessionBatchCss();
      doc.head.appendChild(style);
    }

    function getActiveFilterResultsPanel() {
      if (!doc || typeof doc.querySelector !== 'function') return null;
      const panel = doc.querySelector(FILTER_RESULTS_SELECTOR);
      if (!panel || panel.isConnected === false || panel.hidden === true) return null;
      if (panel.style && panel.style.display === 'none') return null;
      return panel;
    }

    function getActiveRecentSection() {
      if (!doc || typeof doc.querySelector !== 'function') return null;
      const sec = doc.querySelector(RECENT_SECTION_SELECTOR);
      if (!sec || sec.isConnected === false || sec.hidden === true) return null;
      if (sec.style && sec.style.display === 'none') return null;
      return sec;
    }

    function queryFilterResultRows() {
      const panel = getActiveFilterResultsPanel();
      if (!panel || typeof panel.querySelectorAll !== 'function') return [];
      return Array.from(panel.querySelectorAll(FILTER_RESULT_ROW_SELECTOR) || []);
    }

    function queryRecentRows() {
      const sec = getActiveRecentSection();
      if (!sec || typeof sec.querySelectorAll !== 'function') return [];
      return Array.from(sec.querySelectorAll(RECENT_ROW_SELECTOR) || []);
    }

    function queryNativeRows() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return [];
      return Array.from(doc.querySelectorAll(ROW_SELECTOR) || []);
    }

    function queryAllRows() {
      const filterRows = queryFilterResultRows();
      const recentRows = queryRecentRows();
      const nativeRows = queryNativeRows();
      if (filterRows.length === 0 && recentRows.length === 0) return nativeRows;
      return [...filterRows, ...recentRows, ...nativeRows];
    }

    function queryVisibleRows() {
      const panel = getActiveFilterResultsPanel();
      if (panel) {
        return queryFilterResultRows().filter(isRowVisibleInCurrentFilter);
      }
      const recentRows = queryRecentRows().filter(isRowVisibleInCurrentFilter);
      const nativeRows = queryNativeRows().filter(isRowVisibleInCurrentFilter);
      if (recentRows.length === 0) return nativeRows;
      return [...recentRows, ...nativeRows];
    }

    function getRowSectionKind(row) {
      if (!row || typeof row.getAttribute !== 'function') return 'native';
      if (row.getAttribute('data-ag-sb-result-row') === 'true') return 'filter';
      if (row.getAttribute('data-ag-recent-row') === 'true') return 'recent';
      return 'native';
    }

    function getVisibleRowEntriesForSection(sectionKind) {
      let rows;
      if (sectionKind === 'filter') rows = queryFilterResultRows().filter(isRowVisibleInCurrentFilter);
      else if (sectionKind === 'recent') rows = queryRecentRows().filter(isRowVisibleInCurrentFilter);
      else if (sectionKind === 'native') rows = queryNativeRows().filter(isRowVisibleInCurrentFilter);
      else rows = queryVisibleRows();
      const entries = [];
      for (const row of rows) {
        const sid = extractRowSessionId(row);
        if (sid) entries.push({ row, sessionId: sid });
      }
      return entries;
    }

    function getVisibleRowEntries() {
      const entries = [];
      for (const row of queryVisibleRows()) {
        const sid = extractRowSessionId(row);
        if (sid) entries.push({ row, sessionId: sid });
      }
      return entries;
    }

    function dispatchBatchMutated(detail = {}) {
      try {
        const target = (win && typeof win.dispatchEvent === 'function')
          ? win
          : (doc && typeof doc.dispatchEvent === 'function' ? doc : null);
        if (!target) return;
        const EvtCtor = (win && typeof win.CustomEvent === 'function')
          ? win.CustomEvent
          : (typeof CustomEvent === 'function' ? CustomEvent : null);
        const evt = EvtCtor
          ? new EvtCtor('ag-sidebar-batch-mutated', { detail })
          : { type: 'ag-sidebar-batch-mutated', detail };
        target.dispatchEvent(evt);
      } catch { }
    }

    function clearUndoCountdownTimer() {
      if (undoCountdownTimer !== null) {
        try { (win?.clearInterval || clearInterval)(undoCountdownTimer); } catch { }
        undoCountdownTimer = null;
      }
    }

    function notifyFeedback(message, tone = 'ok', detail = null) {
      if (typeof options.onToast === 'function') {
        try { options.onToast(message, tone, detail); } catch { }
      }
      if (typeof options.onFeedback === 'function') {
        try { options.onFeedback({ message, tone, detail }); } catch { }
      }
    }

    function handleRowSelectionToggle(sessionId, event = null, sectionKind = '') {
      if (disposed) return;
      const cleanId = String(sessionId || '').trim();
      if (!cleanId) return;
      if (!selectionMode) {
        selectionMode = true;
      }

      const activeSection = sectionKind || (getActiveFilterResultsPanel() ? 'filter' : 'native');
      const canShiftRange = Boolean(
        event
        && event.shiftKey
        && lastClickedSessionId
        && lastClickedSessionId !== cleanId
        && (!lastClickedSection || lastClickedSection === activeSection)
      );

      if (canShiftRange) {
        const scopedEntries = getVisibleRowEntriesForSection(activeSection);
        const idxA = scopedEntries.findIndex((e) => e.sessionId === lastClickedSessionId);
        const idxB = scopedEntries.findIndex((e) => e.sessionId === cleanId);
        if (idxA >= 0 && idxB >= 0) {
          const startIdx = Math.min(idxA, idxB);
          const endIdx = Math.max(idxA, idxB);
          const shouldSelect = !selectedIds.has(cleanId) || selectedIds.has(lastClickedSessionId);
          for (let i = startIdx; i <= endIdx; i += 1) {
            const targetSid = scopedEntries[i].sessionId;
            if (shouldSelect) selectedIds.add(targetSid);
            else selectedIds.delete(targetSid);
          }
          lastClickedSessionId = cleanId;
          lastClickedSection = activeSection;
          syncUI();
          return;
        }
      }

      if (selectedIds.has(cleanId)) {
        selectedIds.delete(cleanId);
      } else {
        selectedIds.add(cleanId);
      }
      lastClickedSessionId = cleanId;
      lastClickedSection = activeSection;
      syncUI();
    }

    function ensureRowCheckbox(row) {
      if (!doc || !row) return;
      const sid = extractRowSessionId(row);
      if (!sid) return;
      const rowSection = getRowSectionKind(row);

      let cb = typeof row.querySelector === 'function'
        ? row.querySelector(`[${CHECKBOX_ATTR}="true"]`)
        : null;

      if (!cb) {
        const isButtonHost = String(row.tagName || '').toUpperCase() === 'BUTTON';
        cb = doc.createElement(isButtonHost ? 'span' : 'button');
        if (!isButtonHost) cb.type = 'button';
        else cb.setAttribute('tabindex', '-1');
        cb.className = 'ag-sbm-row-checkbox';
        cb.setAttribute(CHECKBOX_ATTR, 'true');
        cb.setAttribute('data-testid', 'ag-batch-row-checkbox');
        cb.setAttribute('data-session-id', sid);
        cb.setAttribute('role', 'checkbox');
        markPluginOwned(cb);
        cb.innerHTML = BATCH_ICONS_SVG.check;
        cb.addEventListener('click', (ev) => {
          ev?.preventDefault?.();
          ev?.stopPropagation?.();
          ev?.stopImmediatePropagation?.();
          handleRowSelectionToggle(extractRowSessionId(row) || sid, ev, rowSection);
        });

        const ins = resolveRowCheckboxInsertion(row);
        if (ins && ins.parent) {
          ins.parent.insertBefore(cb, ins.beforeNode);
        }
      }

      if (!boundRows.has(row)) {
        const onRowClick = (ev) => {
          if (!selectionMode) return;
          const target = ev?.target;
          if (target && typeof target.closest === 'function') {
            if (target.closest(`[${CHECKBOX_ATTR}="true"]`) || target.closest('.agy-row-actions')) {
              return;
            }
          }
          ev?.preventDefault?.();
          ev?.stopPropagation?.();
          ev?.stopImmediatePropagation?.();
          handleRowSelectionToggle(extractRowSessionId(row) || sid, ev, rowSection);
        };
        row.addEventListener?.('click', onRowClick, true);
        row.setAttribute?.(ROW_BOUND_ATTR, 'true');
        boundRows.add(row);
        rowClickHandlers.set(row, onRowClick);
      }

      const copy = getCopy();
      const checked = selectedIds.has(sid);
      const title = extractRowTitleText(row, sid);
      cb.setAttribute('data-session-id', sid);
      cb.setAttribute('aria-checked', checked ? 'true' : 'false');
      cb.setAttribute('aria-label', formatCopy(copy.rowCheckboxAria, { title }));
      cb.setAttribute('data-visible', selectionMode ? 'true' : 'false');
      cb.hidden = !selectionMode;

      if (selectionMode && checked) {
        row.setAttribute?.('data-ag-batch-selected', 'true');
      } else {
        row.removeAttribute?.('data-ag-batch-selected');
      }
    }

    function ensureHeaderBar() {
      if (!doc) return;
      const anchor = findSidebarBatchHeaderAnchor(doc, mountTarget);
      if (!anchor || !anchor.parent) return;
      const copy = getCopy();
      const theme = resolveTheme();

      if (!headerBarEl || headerBarEl.isConnected === false) {
        headerBarEl = doc.createElement('div');
        headerBarEl.className = 'ag-sbm-header-bar';
        headerBarEl.setAttribute('data-testid', 'ag-batch-header-bar');
        markPluginOwned(headerBarEl);

        headerLeadEl = doc.createElement('div');
        headerLeadEl.className = 'ag-sbm-header-lead';

        toggleBtnEl = doc.createElement('button');
        toggleBtnEl.type = 'button';
        toggleBtnEl.className = 'ag-sbm-toggle-btn';
        toggleBtnEl.setAttribute('data-testid', 'ag-batch-toggle-btn');
        toggleBtnEl.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          toggleSelectionMode();
        });

        ctrlHintEl = doc.createElement('span');
        ctrlHintEl.className = 'ag-sbm-ctrl-hint';
        ctrlHintEl.setAttribute('data-testid', 'ag-batch-ctrl-hint');

        ctrlKeycapEl = doc.createElement('kbd');
        ctrlKeycapEl.className = 'ag-sbm-ctrl-keycap';
        ctrlKeycapEl.setAttribute('data-testid', 'ag-batch-ctrl-keycap');

        ctrlHintTextEl = doc.createElement('span');
        ctrlHintTextEl.className = 'ag-sbm-ctrl-hint-text';
        ctrlHintTextEl.setAttribute('data-testid', 'ag-batch-ctrl-hint-text');

        ctrlHintEl.appendChild(ctrlKeycapEl);
        ctrlHintEl.appendChild(ctrlHintTextEl);
        headerLeadEl.appendChild(toggleBtnEl);
        headerLeadEl.appendChild(ctrlHintEl);

        selectToolsEl = doc.createElement('div');
        selectToolsEl.className = 'ag-sbm-select-tools';
        selectToolsEl.setAttribute('data-testid', 'ag-batch-select-tools');

        selectAllBtnEl = doc.createElement('button');
        selectAllBtnEl.type = 'button';
        selectAllBtnEl.className = 'ag-sbm-mini-btn';
        selectAllBtnEl.setAttribute('data-testid', 'ag-batch-select-all');
        selectAllBtnEl.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          const visible = getVisibleRowEntries();
          const allSelected = visible.length > 0 && visible.every((e) => selectedIds.has(e.sessionId));
          if (allSelected) clearSelection();
          else selectAllVisible();
        });

        invertBtnEl = doc.createElement('button');
        invertBtnEl.type = 'button';
        invertBtnEl.className = 'ag-sbm-mini-btn';
        invertBtnEl.setAttribute('data-testid', 'ag-batch-invert-select');
        invertBtnEl.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          invertSelection();
        });

        countPillEl = doc.createElement('span');
        countPillEl.className = 'ag-sbm-count-pill';
        countPillEl.setAttribute('data-testid', 'ag-batch-selected-count');

        exitBtnEl = doc.createElement('button');
        exitBtnEl.type = 'button';
        exitBtnEl.className = 'ag-sbm-mini-btn';
        exitBtnEl.setAttribute('data-testid', 'ag-batch-exit-btn');
        exitBtnEl.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          exitSelectionMode();
        });

        selectToolsEl.appendChild(selectAllBtnEl);
        selectToolsEl.appendChild(invertBtnEl);
        selectToolsEl.appendChild(countPillEl);
        selectToolsEl.appendChild(exitBtnEl);

        headerBarEl.appendChild(headerLeadEl);
        headerBarEl.appendChild(selectToolsEl);

        if (anchor.mode === 'before' && anchor.beforeNode) {
          anchor.parent.insertBefore(headerBarEl, anchor.beforeNode);
        } else if (anchor.mode === 'prepend' && anchor.beforeNode) {
          anchor.parent.insertBefore(headerBarEl, anchor.beforeNode);
        } else {
          anchor.parent.appendChild(headerBarEl);
        }
      }

      const sweepCopy = resolveSweepHintCopy(getActiveLang(), isMacSweepPlatform());
      headerBarEl.setAttribute('data-theme', theme);
      if (sweepState.ctrlPressed) headerBarEl.setAttribute('data-ctrl-pressed', 'true');
      else headerBarEl.removeAttribute('data-ctrl-pressed');
      toggleBtnEl.setAttribute('aria-pressed', selectionMode ? 'true' : 'false');
      toggleBtnEl.setAttribute('title', selectionMode ? copy.toggleActiveTitle : copy.toggleTitle);
      toggleBtnEl.setAttribute('aria-label', selectionMode ? copy.toggleActiveTitle : copy.toggleTitle);
      toggleBtnEl.innerHTML = `${BATCH_ICONS_SVG.multiSelect}<span>${copy.toggleLabel}</span>`;
      if (ctrlHintEl) {
        ctrlHintEl.setAttribute('title', sweepCopy.sweepTitle);
        ctrlHintEl.setAttribute('aria-label', sweepCopy.sweepTitle);
        ctrlHintEl.hidden = !selectionMode;
        ctrlHintEl.setAttribute('data-open', selectionMode ? 'true' : 'false');
        ctrlHintEl.setAttribute('aria-hidden', selectionMode ? 'false' : 'true');
      }
      if (ctrlKeycapEl && ctrlKeycapEl.textContent !== sweepCopy.ctrlKey) {
        ctrlKeycapEl.textContent = sweepCopy.ctrlKey;
      }
      if (ctrlHintTextEl && ctrlHintTextEl.textContent !== sweepCopy.sweepLabel) {
        ctrlHintTextEl.textContent = sweepCopy.sweepLabel;
      }

      const visible = getVisibleRowEntries();
      const allVisibleSelected = visible.length > 0 && visible.every((e) => selectedIds.has(e.sessionId));
      selectAllBtnEl.textContent = allVisibleSelected ? copy.deselectAll : copy.selectAll;
      invertBtnEl.textContent = copy.invertSelect;
      countPillEl.textContent = formatCopy(copy.selectedCount, { count: selectedIds.size });
      exitBtnEl.textContent = copy.exitBatch;

      selectToolsEl.hidden = !selectionMode;
      selectToolsEl.setAttribute('data-open', selectionMode ? 'true' : 'false');
    }

    function renderStatusSubpanel() {
      if (!statusPanelEl || !doc) return;
      const copy = getCopy();
      const theme = resolveTheme();
      const lang = getActiveLang();
      const order = getStatusOrderSafe();
      const sig = `${theme}|${lang}|${order.join(',')}`;
      if (sig === statusPanelRenderSig && statusPanelEl.children && statusPanelEl.children.length > 0) {
        return;
      }
      statusPanelRenderSig = sig;
      statusPanelEl.innerHTML = '';

      const titleEl = doc.createElement('span');
      titleEl.className = 'ag-sbm-status-title';
      titleEl.textContent = copy.statusPanelTitle;
      statusPanelEl.appendChild(titleEl);

      for (const stKey of order) {
        const chip = doc.createElement('button');
        chip.type = 'button';
        chip.className = 'ag-sbm-status-chip ag-status-pill-scope';
        chip.setAttribute('data-batch-status', stKey);
        chip.setAttribute('data-status', stKey);
        chip.setAttribute('data-theme', theme);
        chip.setAttribute('data-animated', 'false');
        chip.setAttribute('data-testid', `ag-batch-status-${stKey}`);

        const ico = doc.createElement('span');
        ico.className = 'ag-sbm-status-ico';
        ico.innerHTML = buildStatusFaceSvgSafe(14);

        const lbl = doc.createElement('span');
        lbl.textContent = getStatusLabelSafe(stKey, lang);

        chip.appendChild(ico);
        chip.appendChild(lbl);
        chip.addEventListener('click', () => { void executeStatusUpdateBatch(stKey); });
        statusPanelEl.appendChild(chip);
      }

      const clearBtn = doc.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'ag-sbm-status-clear-btn';
      clearBtn.setAttribute('data-batch-status', 'none');
      clearBtn.setAttribute('data-testid', 'ag-batch-status-clear');
      clearBtn.innerHTML = `${BATCH_ICONS_SVG.clearStatus}<span>${copy.clearStatus}</span>`;
      clearBtn.addEventListener('click', () => { void executeStatusUpdateBatch(null); });
      statusPanelEl.appendChild(clearBtn);
    }

    function ensureActionDock() {
      if (!doc || !doc.body) return;
      if (!selectionMode && selectedIds.size === 0 && (!dockEl || dockEl.isConnected === false)) {
        return;
      }
      const copy = getCopy();
      const theme = resolveTheme();

      if (!dockEl || dockEl.isConnected === false) {
        dockEl = doc.createElement('div');
        dockEl.className = 'ag-sbm-dock';
        dockEl.setAttribute('data-testid', 'ag-batch-action-dock');
        dockEl.setAttribute('role', 'toolbar');
        markPluginOwned(dockEl);

        const actionsRow = doc.createElement('div');
        actionsRow.className = 'ag-sbm-dock-actions';

        const makeDockBtn = (actionKey, iconSvg, labelText, extraCls = '') => {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = `ag-sbm-action-btn${extraCls ? ` ${extraCls}` : ''}`;
          btn.setAttribute('data-batch-action', actionKey);
          btn.setAttribute('data-testid', `ag-batch-act-${actionKey}`);
          btn.innerHTML = `${iconSvg}<span data-role="label">${labelText}</span>`;
          return btn;
        };

        pinBtnEl = makeDockBtn('pin', BATCH_ICONS_SVG.pin, copy.actPin);
        pinBtnEl.addEventListener('click', () => { void executeQuickPinBatch(); });

        statusBtnEl = makeDockBtn('status', BATCH_ICONS_SVG.status, copy.actStatus);
        statusBtnEl.addEventListener('click', () => {
          activeSubpanel = activeSubpanel === 'status' ? '' : 'status';
          syncUI();
        });

        archiveBtnEl = makeDockBtn('archive', BATCH_ICONS_SVG.archive, copy.actArchive);
        archiveBtnEl.addEventListener('click', () => { void executeQuickArchiveBatch(); });

        tagsBtnEl = makeDockBtn('tags', BATCH_ICONS_SVG.tag, copy.actTags);
        tagsBtnEl.addEventListener('click', () => {
          activeSubpanel = activeSubpanel === 'tags' ? '' : 'tags';
          syncUI();
          if (activeSubpanel === 'tags') tagInputEl?.focus?.();
        });

        exportBtnEl = makeDockBtn('export', BATCH_ICONS_SVG.exportDoc, copy.actExport);
        exportBtnEl.addEventListener('click', () => {
          activeSubpanel = activeSubpanel === 'export' ? '' : 'export';
          syncUI();
        });

        handoffBtnEl = makeDockBtn('handoff', BATCH_ICONS_SVG.handoff, copy.actHandoff);
        handoffBtnEl.addEventListener('click', () => { void executeHandoffBriefBatch(); });

        migrateBtnEl = makeDockBtn('migrate', BATCH_ICONS_SVG.migrate, copy.actMigrate);
        migrateBtnEl.addEventListener('click', () => { void openConfirmDialog('migrate'); });

        deleteBtnEl = makeDockBtn('delete', BATCH_ICONS_SVG.trash, copy.actDelete, 'is-danger');
        deleteBtnEl.addEventListener('click', () => { void openConfirmDialog('delete'); });

        actionsRow.appendChild(pinBtnEl);
        actionsRow.appendChild(statusBtnEl);
        actionsRow.appendChild(archiveBtnEl);
        actionsRow.appendChild(tagsBtnEl);
        actionsRow.appendChild(exportBtnEl);
        actionsRow.appendChild(handoffBtnEl);
        actionsRow.appendChild(migrateBtnEl);
        actionsRow.appendChild(deleteBtnEl);

        statusPanelEl = doc.createElement('div');
        statusPanelEl.className = 'ag-sbm-subpanel ag-sbm-status-panel';
        statusPanelEl.setAttribute('data-testid', 'ag-batch-status-panel');
        statusPanelEl.hidden = true;
        statusPanelRenderSig = '';

        tagPanelEl = doc.createElement('div');
        tagPanelEl.className = 'ag-sbm-subpanel';
        tagPanelEl.setAttribute('data-testid', 'ag-batch-tags-panel');
        tagPanelEl.hidden = true;

        tagInputEl = doc.createElement('input');
        tagInputEl.type = 'text';
        tagInputEl.className = 'ag-sbm-input';
        tagInputEl.setAttribute('data-testid', 'ag-batch-tag-input');
        tagInputEl.placeholder = copy.tagInputPlaceholder;
        tagInputEl.addEventListener('compositionstart', () => {
          tagInputComposing = true;
        });
        tagInputEl.addEventListener('compositionend', () => {
          tagInputComposing = false;
        });
        tagInputEl.addEventListener('blur', () => {
          tagInputComposing = false;
        });
        tagInputEl.addEventListener('keydown', (ev) => {
          if (!ev || isImeComposingEvent(ev) || tagInputComposing) return;
          if (ev.key === 'Enter') {
            ev.preventDefault?.();
            ev.stopPropagation?.();
            void executeTagUpdateBatch('add');
            return;
          }
          if (ev.key === 'Escape') {
            ev.preventDefault?.();
            ev.stopPropagation?.();
            activeSubpanel = '';
            tagInputComposing = false;
            syncUI();
            restoreFocusSafely(tagsBtnEl, toggleBtnEl);
          }
        });

        const addTagBtn = doc.createElement('button');
        addTagBtn.type = 'button';
        addTagBtn.className = 'ag-sbm-mini-btn';
        addTagBtn.setAttribute('data-testid', 'ag-batch-tag-add-btn');
        addTagBtn.textContent = copy.tagApplyAdd;
        addTagBtn.addEventListener('click', () => { void executeTagUpdateBatch('add'); });

        const removeTagBtn = doc.createElement('button');
        removeTagBtn.type = 'button';
        removeTagBtn.className = 'ag-sbm-mini-btn';
        removeTagBtn.setAttribute('data-testid', 'ag-batch-tag-remove-btn');
        removeTagBtn.textContent = copy.tagApplyRemove;
        removeTagBtn.addEventListener('click', () => { void executeTagUpdateBatch('remove'); });

        tagPanelEl.appendChild(tagInputEl);
        tagPanelEl.appendChild(addTagBtn);
        tagPanelEl.appendChild(removeTagBtn);

        exportPanelEl = doc.createElement('div');
        exportPanelEl.className = 'ag-sbm-subpanel';
        exportPanelEl.setAttribute('data-testid', 'ag-batch-export-panel');
        exportPanelEl.hidden = true;

        for (const fmt of [
          { key: 'md', label: copy.exportMd },
          { key: 'html', label: copy.exportHtml },
          { key: 'json', label: copy.exportJson }
        ]) {
          const fmtBtn = doc.createElement('button');
          fmtBtn.type = 'button';
          fmtBtn.className = 'ag-sbm-mini-btn';
          fmtBtn.setAttribute('data-export-format', fmt.key);
          fmtBtn.setAttribute('data-testid', `ag-batch-export-${fmt.key}`);
          fmtBtn.textContent = fmt.label;
          fmtBtn.addEventListener('click', () => { void executeExportBatch(fmt.key); });
          exportPanelEl.appendChild(fmtBtn);
        }

        dockEl.appendChild(actionsRow);
        dockEl.appendChild(statusPanelEl);
        dockEl.appendChild(tagPanelEl);
        dockEl.appendChild(exportPanelEl);
        doc.body.appendChild(dockEl);
      }

      dockEl.setAttribute('data-theme', theme);
      dockEl.setAttribute('aria-label', copy.dockAria);

      const shouldShowDock = selectionMode && selectedIds.size >= 1;
      dockEl.setAttribute('data-open', shouldShowDock ? 'true' : 'false');
      if (shouldShowDock) {
        ensureDockResizeListener();
        scheduleDockSafePositionSync();
      } else {
        cancelPendingDockPositionSync();
        detachDockResizeListener();
        activeSubpanel = '';
      }

      const allRows = queryAllRows();
      const selectedRows = allRows.filter((r) => selectedIds.has(extractRowSessionId(r)));
      const allPinned = selectedRows.length > 0 && selectedRows.every(
        (r) => String(r.getAttribute?.('data-pinned') || '').toLowerCase() === 'true'
      );
      const pinLbl = pinBtnEl?.querySelector?.('[data-role="label"]');
      if (pinLbl) pinLbl.textContent = allPinned ? copy.actUnpin : copy.actPin;
      pinBtnEl?.setAttribute?.('data-next-pinned', allPinned ? 'false' : 'true');

      for (const [btnRef, labelVal] of [
        [statusBtnEl, copy.actStatus],
        [archiveBtnEl, copy.actArchive],
        [tagsBtnEl, copy.actTags],
        [exportBtnEl, copy.actExport],
        [handoffBtnEl, copy.actHandoff],
        [migrateBtnEl, copy.actMigrate],
        [deleteBtnEl, copy.actDelete]
      ]) {
        const lblNode = btnRef?.querySelector?.('[data-role="label"]');
        if (lblNode) lblNode.textContent = labelVal;
      }
      const writeLocked = isBatchWriteLocked();
      for (const btnRef of [pinBtnEl, statusBtnEl, archiveBtnEl, tagsBtnEl, exportBtnEl, handoffBtnEl, migrateBtnEl, deleteBtnEl]) {
        if (btnRef) btnRef.disabled = writeLocked;
      }
      if (dockEl) dockEl.setAttribute('aria-busy', writeLocked ? 'true' : 'false');

      if (statusPanelEl) {
        statusPanelEl.hidden = activeSubpanel !== 'status';
        if (activeSubpanel === 'status') renderStatusSubpanel();
        for (const subBtn of Array.from(statusPanelEl.querySelectorAll?.('button') || [])) {
          subBtn.disabled = writeLocked;
        }
      }
      if (tagPanelEl) {
        tagPanelEl.hidden = activeSubpanel !== 'tags';
        for (const subBtn of Array.from(tagPanelEl.querySelectorAll?.('button') || [])) {
          subBtn.disabled = writeLocked;
        }
      }
      if (exportPanelEl) {
        exportPanelEl.hidden = activeSubpanel !== 'export';
        for (const subBtn of Array.from(exportPanelEl.querySelectorAll?.('button') || [])) {
          subBtn.disabled = writeLocked;
        }
      }
    }

    function ensureConfirmModal() {
      if (!doc || !doc.body) return;
      if (modalBackdropEl && modalBackdropEl.isConnected !== false) return;

      const copy = getCopy();
      modalBackdropEl = doc.createElement('div');
      modalBackdropEl.className = 'ag-sbm-modal-backdrop';
      modalBackdropEl.setAttribute('data-testid', 'ag-batch-confirm-dialog');
      modalBackdropEl.setAttribute('role', 'dialog');
      modalBackdropEl.setAttribute('aria-modal', 'true');
      modalBackdropEl.hidden = true;
      markPluginOwned(modalBackdropEl);
      modalBackdropEl.addEventListener('click', (ev) => {
        if (ev?.target === modalBackdropEl && !confirmSubmitting) {
          closeConfirmDialog({ restoreFocus: true });
        }
      });

      const card = doc.createElement('div');
      card.className = 'ag-sbm-modal-card';
      card.setAttribute('tabindex', '-1');
      modalCardEl = card;

      const head = doc.createElement('div');
      head.className = 'ag-sbm-modal-head';

      modalTitleEl = doc.createElement('h3');
      modalTitleEl.className = 'ag-sbm-modal-title';

      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ag-sbm-mini-btn';
      closeBtn.setAttribute('data-testid', 'ag-batch-confirm-close');
      closeBtn.innerHTML = BATCH_ICONS_SVG.close;
      closeBtn.addEventListener('click', () => {
        if (!confirmSubmitting) closeConfirmDialog({ restoreFocus: true });
      });

      head.appendChild(modalTitleEl);
      head.appendChild(closeBtn);

      modalTargetGroupEl = doc.createElement('div');
      modalTargetGroupEl.className = 'ag-sbm-field-group';
      const targetLbl = doc.createElement('label');
      targetLbl.className = 'ag-sbm-field-label';
      targetLbl.textContent = copy.confirmTargetLabel;
      modalTargetInputEl = doc.createElement('input');
      modalTargetInputEl.type = 'text';
      modalTargetInputEl.className = 'ag-sbm-input';
      modalTargetInputEl.setAttribute('data-testid', 'ag-batch-migrate-target-input');
      modalTargetInputEl.placeholder = copy.confirmTargetPlaceholder;
      modalTargetInputEl.addEventListener('compositionstart', () => {
        modalTargetInputComposing = true;
      });
      modalTargetInputEl.addEventListener('compositionend', () => {
        modalTargetInputComposing = false;
      });
      modalTargetInputEl.addEventListener('blur', () => {
        modalTargetInputComposing = false;
      });
      modalTargetInputEl.addEventListener('keydown', (ev) => {
        if (!ev || isImeComposingEvent(ev) || modalTargetInputComposing) return;
        if (ev.key === 'Enter' && !confirmSubmitting) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          void submitConfirmedAction();
        }
      });
      modalTargetInputEl.addEventListener('change', () => {
        if (activeConfirmSpec && activeConfirmSpec.action === 'migrate') {
          void refreshConfirmPreview(modalTargetInputEl.value);
        }
      });
      modalTargetGroupEl.appendChild(targetLbl);
      modalTargetGroupEl.appendChild(modalTargetInputEl);

      const impactGrid = doc.createElement('div');
      impactGrid.className = 'ag-sbm-impact-grid';

      const makeImpactRow = (labelText, testId) => {
        const row = doc.createElement('div');
        row.className = 'ag-sbm-impact-row';
        const k = doc.createElement('span');
        k.textContent = labelText;
        const v = doc.createElement('span');
        v.className = 'ag-sbm-impact-val';
        v.setAttribute('data-testid', testId);
        row.appendChild(k);
        row.appendChild(v);
        impactGrid.appendChild(row);
        return v;
      };

      modalImpactSessionsEl = makeImpactRow(copy.confirmImpactSessions, 'ag-batch-impact-sessions');
      modalImpactSizeEl = makeImpactRow(copy.confirmImpactSize, 'ag-batch-impact-size');
      modalImpactBackupEl = makeImpactRow(copy.confirmImpactBackup, 'ag-batch-impact-backup');

      const promiseNote = doc.createElement('p');
      promiseNote.className = 'ag-sbm-promise-note';
      promiseNote.setAttribute('data-testid', 'ag-batch-safety-promise');
      promiseNote.textContent = copy.confirmSafetyPromise;

      modalErrEl = doc.createElement('div');
      modalErrEl.className = 'ag-sbm-err-msg';
      modalErrEl.setAttribute('data-testid', 'ag-batch-confirm-error');
      modalErrEl.hidden = true;

      const foot = doc.createElement('div');
      foot.className = 'ag-sbm-modal-foot';

      const cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'ag-sbm-mini-btn';
      cancelBtn.setAttribute('data-testid', 'ag-batch-confirm-cancel');
      cancelBtn.textContent = copy.confirmCancel;
      cancelBtn.addEventListener('click', () => {
        if (!confirmSubmitting) closeConfirmDialog({ restoreFocus: true });
      });

      modalSubmitBtnEl = doc.createElement('button');
      modalSubmitBtnEl.type = 'button';
      modalSubmitBtnEl.className = 'ag-sbm-primary-btn';
      modalSubmitBtnEl.setAttribute('data-testid', 'ag-batch-confirm-submit');
      modalSubmitBtnEl.addEventListener('click', () => { void submitConfirmedAction(); });

      foot.appendChild(cancelBtn);
      foot.appendChild(modalSubmitBtnEl);

      card.appendChild(head);
      card.appendChild(modalTargetGroupEl);
      card.appendChild(impactGrid);
      card.appendChild(promiseNote);
      card.appendChild(modalErrEl);
      card.appendChild(foot);
      modalBackdropEl.appendChild(card);
      doc.body.appendChild(modalBackdropEl);
    }

    function ensureUndoBanner() {
      if (!doc || !doc.body) return;
      const copy = getCopy();
      const theme = resolveTheme();

      if (!undoBannerEl || undoBannerEl.isConnected === false) {
        undoBannerEl = doc.createElement('div');
        undoBannerEl.className = 'ag-sbm-undo-banner';
        undoBannerEl.setAttribute('data-testid', 'ag-batch-undo-banner');
        undoBannerEl.setAttribute('role', 'status');
        markPluginOwned(undoBannerEl);

        const topRow = doc.createElement('div');
        topRow.className = 'ag-sbm-undo-top';

        const infoWrap = doc.createElement('div');
        infoWrap.className = 'ag-sbm-undo-info';
        const shieldSpan = doc.createElement('span');
        shieldSpan.innerHTML = BATCH_ICONS_SVG.shieldCheck;
        const textWrap = doc.createElement('div');
        textWrap.className = 'ag-sbm-undo-text-wrap';
        const headline = doc.createElement('div');
        headline.className = 'ag-sbm-undo-headline';
        headline.textContent = copy.undoBannerTitle;
        undoSubTextEl = doc.createElement('div');
        undoSubTextEl.className = 'ag-sbm-undo-sub';
        undoSubTextEl.setAttribute('data-testid', 'ag-batch-undo-summary');
        textWrap.appendChild(headline);
        textWrap.appendChild(undoSubTextEl);
        infoWrap.appendChild(shieldSpan);
        infoWrap.appendChild(textWrap);

        const actWrap = doc.createElement('div');
        actWrap.className = 'ag-sbm-undo-actions';

        undoQuickBtnEl = doc.createElement('button');
        undoQuickBtnEl.type = 'button';
        undoQuickBtnEl.className = 'ag-sbm-primary-btn';
        undoQuickBtnEl.setAttribute('data-testid', 'ag-batch-undo-btn');
        undoQuickBtnEl.addEventListener('click', () => {
          void triggerUndo(latestUndoTx ? latestUndoTx.txId : '');
        });

        historyToggleBtnEl = doc.createElement('button');
        historyToggleBtnEl.type = 'button';
        historyToggleBtnEl.className = 'ag-sbm-mini-btn';
        historyToggleBtnEl.setAttribute('data-testid', 'ag-batch-history-btn');
        historyToggleBtnEl.addEventListener('click', () => {
          historyOpen = !historyOpen;
          void refreshHistoryList();
        });

        const dismissBtn = doc.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'ag-sbm-mini-btn';
        dismissBtn.setAttribute('data-testid', 'ag-batch-undo-dismiss');
        dismissBtn.innerHTML = BATCH_ICONS_SVG.close;
        dismissBtn.addEventListener('click', () => {
          clearUndoCountdownTimer();
          latestUndoTx = null;
          historyOpen = false;
          syncUndoBannerUI();
        });

        actWrap.appendChild(undoQuickBtnEl);
        actWrap.appendChild(historyToggleBtnEl);
        actWrap.appendChild(dismissBtn);

        topRow.appendChild(infoWrap);
        topRow.appendChild(actWrap);

        historyDrawerEl = doc.createElement('div');
        historyDrawerEl.className = 'ag-sbm-history-drawer';
        historyDrawerEl.setAttribute('data-testid', 'ag-batch-history-list');
        historyDrawerEl.hidden = true;

        undoBannerEl.appendChild(topRow);
        undoBannerEl.appendChild(historyDrawerEl);
        doc.body.appendChild(undoBannerEl);
      }

      undoBannerEl.setAttribute('data-theme', theme);
      syncUndoBannerUI();
    }

    function renderHistoryDrawerItems() {
      if (!historyDrawerEl || !doc) return;
      const copy = getCopy();
      historyDrawerEl.innerHTML = '';
      if (!Array.isArray(historyTransactions) || historyTransactions.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'ag-sbm-history-item';
        empty.textContent = copy.historyEmpty;
        historyDrawerEl.appendChild(empty);
        return;
      }
      for (const tx of historyTransactions.slice(0, 12)) {
        const row = doc.createElement('div');
        row.className = 'ag-sbm-history-item';
        row.setAttribute('data-tx-id', tx.txId || '');

        const lbl = doc.createElement('span');
        lbl.textContent = tx.summary || `${tx.action} (${tx.sessionCount || 0})`;
        row.appendChild(lbl);

        if (tx.undoneAt) {
          const tag = doc.createElement('span');
          tag.textContent = copy.historyUndoneTag;
          row.appendChild(tag);
        } else {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'ag-sbm-mini-btn';
          btn.setAttribute('data-testid', `ag-batch-restore-${tx.txId}`);
          btn.disabled = isBatchWriteLocked();
          btn.innerHTML = `${BATCH_ICONS_SVG.undo}<span>${copy.historyRestoreBtn}</span>`;
          btn.addEventListener('click', () => {
            if (disposed || isBatchWriteLocked()) return;
            void triggerUndo(tx.txId);
          });
          row.appendChild(btn);
        }
        historyDrawerEl.appendChild(row);
      }
    }

    function syncUndoBannerUI() {
      if (!undoBannerEl) return;
      const copy = getCopy();
      const isOpen = Boolean(latestUndoTx || historyOpen);
      const writeLocked = isBatchWriteLocked();
      undoBannerEl.setAttribute('data-open', isOpen ? 'true' : 'false');
      undoBannerEl.setAttribute('aria-busy', undoInFlight ? 'true' : 'false');

      if (undoSubTextEl) {
        undoSubTextEl.textContent = latestUndoTx
          ? `${latestUndoTx.summary} · ${latestUndoTx.backupDir || latestUndoTx.txId}`
          : copy.historyTitle;
      }
      if (undoQuickBtnEl) {
        if (undoInFlight) {
          undoQuickBtnEl.disabled = true;
          undoQuickBtnEl.textContent = copy.undoBusy;
        } else {
          const label = (latestUndoTx && latestUndoTx.countdownSec > 0)
            ? formatCopy(copy.undoBtnQuick, { sec: latestUndoTx.countdownSec })
            : copy.undoBtnNormal;
          undoQuickBtnEl.innerHTML = `${BATCH_ICONS_SVG.undo}<span>${label}</span>`;
          undoQuickBtnEl.disabled = writeLocked;
        }
        undoQuickBtnEl.hidden = !latestUndoTx;
      }
      if (historyToggleBtnEl) {
        const undoableCount = historyTransactions.filter((t) => t && !t.undoneAt).length;
        historyToggleBtnEl.innerHTML = `${BATCH_ICONS_SVG.history}<span>${formatCopy(copy.historyBtn, { count: undoableCount })}</span>`;
      }
      if (historyDrawerEl) {
        historyDrawerEl.hidden = !historyOpen;
        if (historyOpen) renderHistoryDrawerItems();
      }
    }

    async function refreshHistoryList() {
      if (disposed) return;
      const mySeq = ++historyRequestSeq;
      try {
        const res = await invokeAction({ action: 'transactions' });
        if (disposed || mySeq !== historyRequestSeq) return;
        if (res && res.ok && Array.isArray(res.transactions)) {
          historyTransactions = res.transactions;
        }
      } catch { }
      if (!disposed) syncUndoBannerUI();
    }

    function restoreFocusSafely(el, fallbackEl = null) {
      for (const node of [el, fallbackEl]) {
        if (!node || typeof node.focus !== 'function' || node.isConnected === false || node.hidden) continue;
        try {
          node.focus();
          return true;
        } catch { }
      }
      return false;
    }

    function isBatchWriteLocked() {
      return Boolean(batchActionBusy || confirmSubmitting || undoInFlight);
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

    function syncDockBusyVisuals() {
      const writeLocked = isBatchWriteLocked();
      for (const btnRef of [pinBtnEl, statusBtnEl, archiveBtnEl, tagsBtnEl, exportBtnEl, handoffBtnEl, migrateBtnEl, deleteBtnEl]) {
        if (btnRef) btnRef.disabled = writeLocked;
      }
      for (const panel of [statusPanelEl, tagPanelEl, exportPanelEl]) {
        if (!panel) continue;
        for (const subBtn of Array.from(panel.querySelectorAll?.('button') || [])) {
          subBtn.disabled = writeLocked;
        }
      }
      if (dockEl) dockEl.setAttribute('aria-busy', writeLocked ? 'true' : 'false');
      if (modalSubmitBtnEl && !confirmSubmitting) {
        modalSubmitBtnEl.disabled = writeLocked;
      }
      if (undoBannerEl) {
        syncUndoBannerUI();
      }
    }

    function showUndoSafetyBanner(txSpec) {
      if (disposed) return;
      clearUndoCountdownTimer();
      const quickSec = Number.isFinite(Number(options.undoQuickSeconds))
        ? Math.max(0, Number(options.undoQuickSeconds))
        : DEFAULT_UNDO_QUICK_SECONDS;

      latestUndoTx = {
        txId: txSpec.txId,
        summary: txSpec.summary || '',
        backupDir: txSpec.backupDir || '',
        countdownSec: quickSec
      };
      ensureUndoBanner();
      void refreshHistoryList();

      if (quickSec > 0) {
        const setInt = win?.setInterval ? win.setInterval.bind(win) : setInterval;
        undoCountdownTimer = setInt(() => {
          if (disposed || !latestUndoTx) {
            clearUndoCountdownTimer();
            return;
          }
          latestUndoTx.countdownSec = Math.max(0, latestUndoTx.countdownSec - 1);
          syncUndoBannerUI();
          if (latestUndoTx.countdownSec <= 0) {
            clearUndoCountdownTimer();
          }
        }, 1000);
        if (undoCountdownTimer && typeof undoCountdownTimer.unref === 'function') {
          undoCountdownTimer.unref();
        }
      }
    }

    async function executeQuickPinBatch() {
      if (disposed || isBatchWriteLocked()) return null;
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return null;
      const copy = getCopy();
      const nextPinned = pinBtnEl?.getAttribute?.('data-next-pinned') !== 'false';
      batchActionBusy = true;
      syncDockBusyVisuals();
      try {
        const res = await invokeAction({
          action: 'set_pinned',
          sessionIds: ids,
          pinned: nextPinned
        });
        if (disposed) return null;
        if (res && res.ok) {
          for (const row of queryAllRows()) {
            const sid = extractRowSessionId(row);
            if (selectedIds.has(sid)) {
              row.setAttribute?.('data-pinned', nextPinned ? 'true' : 'false');
            }
          }
          const msg = formatCopy(copy.feedbackPinOk, { count: ids.length });
          showUndoSafetyBanner({ txId: res.txId, summary: msg, backupDir: res.backupDir });
          notifyFeedback(msg, 'ok', res);
          dispatchBatchMutated({ action: 'set_pinned', sessionIds: ids, pinned: nextPinned });
          syncUI();
        } else {
          notifyFeedback(formatCopy(copy.feedbackError, { error: res?.error || 'Pin failed' }), 'err', res);
        }
        return res;
      } finally {
        batchActionBusy = false;
        if (!disposed) syncDockBusyVisuals();
      }
    }

    async function executeStatusUpdateBatch(nextStatus) {
      if (disposed || isBatchWriteLocked()) return null;
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return null;
      batchActionBusy = true;
      syncDockBusyVisuals();
      const copy = getCopy();
      const lang = getActiveLang();
      const isClear = nextStatus === null || nextStatus === undefined || nextStatus === '' || String(nextStatus).trim().toLowerCase() === 'none';
      const cleanStatus = isClear ? null : String(nextStatus).trim().toLowerCase();

      const prevStatuses = {};
      if (typeof options.getSessionStatus === 'function') {
        for (const sid of ids) {
          try {
            const cur = options.getSessionStatus(sid);
            if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
              const st = String(cur.status || '').trim().toLowerCase();
              if (st && st !== 'none') {
                const entry = { status: st };
                if (
                  cur.updatedAt !== null
                  && cur.updatedAt !== undefined
                  && cur.updatedAt !== ''
                  && Number.isFinite(Number(cur.updatedAt))
                  && Number(cur.updatedAt) > 0
                ) {
                  entry.updatedAt = Math.round(Number(cur.updatedAt));
                }
                if (cur.source === 'auto' || cur.source === 'manual') {
                  entry.source = cur.source;
                }
                if (cur.source === 'auto' && typeof cur.reason === 'string' && cur.reason.trim()) {
                  entry.reason = cur.reason.trim().toLowerCase().slice(0, 64);
                }
                prevStatuses[sid] = entry;
              } else {
                prevStatuses[sid] = null;
              }
            } else {
              prevStatuses[sid] = (cur && cur !== 'none') ? String(cur).trim().toLowerCase() : null;
            }
          } catch { }
        }
      }

      const wasInFilterPanel = Boolean(getActiveFilterResultsPanel());
      try {
        const res = await invokeAction({
          action: 'set_status',
          sessionIds: ids,
          status: cleanStatus,
          ...(Object.keys(prevStatuses).length > 0 ? { prevStatuses } : {})
        });
        if (disposed) return null;
        if (res && res.ok) {
          activeSubpanel = '';
          const statusBySession = (res.statusBySession && typeof res.statusBySession === 'object')
            ? res.statusBySession
            : Object.fromEntries(ids.map((sid) => [sid, cleanStatus]));
          const statusEntriesBySession = (res.statusEntriesBySession && typeof res.statusEntriesBySession === 'object')
            ? res.statusEntriesBySession
            : null;
          if (typeof options.onBatchStatusApplied === 'function') {
            try {
              options.onBatchStatusApplied({
                statusBySession,
                ...(statusEntriesBySession ? { statusEntriesBySession } : {}),
                status: cleanStatus,
                action: 'set_status',
                txId: res.txId,
                res
              });
            } catch { }
          }

          const filterPanelAfter = getActiveFilterResultsPanel();
          if (filterPanelAfter) {
            const visibleSet = new Set(getVisibleRowEntries().map((e) => e.sessionId));
            for (const sid of Array.from(selectedIds)) {
              if (!visibleSet.has(sid)) {
                selectedIds.delete(sid);
              }
            }
          } else if (wasInFilterPanel) {
            for (const sid of ids) {
              selectedIds.delete(sid);
            }
          } else {
            for (const row of queryNativeRows()) {
              const sid = extractRowSessionId(row);
              if (sid && selectedIds.has(sid) && row.getAttribute?.('data-ag-sb-filtered-out') === 'true') {
                selectedIds.delete(sid);
              }
            }
          }

          const msg = cleanStatus
            ? formatCopy(copy.feedbackStatusOk, { count: ids.length, status: getStatusLabelSafe(cleanStatus, lang) })
            : formatCopy(copy.feedbackStatusClearedOk, { count: ids.length });
          showUndoSafetyBanner({ txId: res.txId, summary: msg, backupDir: res.backupDir });
          notifyFeedback(msg, 'ok', res);
          syncUI();
        } else {
          notifyFeedback(formatCopy(copy.feedbackError, { error: res?.error || 'Status update failed' }), 'err', res);
        }
        return res;
      } finally {
        batchActionBusy = false;
        if (!disposed) syncDockBusyVisuals();
      }
    }

    async function executeQuickArchiveBatch() {
      if (disposed || isBatchWriteLocked()) return null;
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return null;
      const copy = getCopy();
      batchActionBusy = true;
      syncDockBusyVisuals();
      try {
        const res = await invokeAction({
          action: 'set_archived',
          sessionIds: ids,
          archived: true
        });
        if (disposed) return null;
        if (res && res.ok) {
          const msg = formatCopy(copy.feedbackArchiveOk, { count: ids.length });
          showUndoSafetyBanner({ txId: res.txId, summary: msg, backupDir: res.backupDir });
          notifyFeedback(msg, 'ok', res);
          dispatchBatchMutated({ action: 'set_archived', sessionIds: ids, archived: true });
          selectedIds.clear();
          syncUI();
        } else {
          notifyFeedback(formatCopy(copy.feedbackError, { error: res?.error || 'Archive failed' }), 'err', res);
        }
        return res;
      } finally {
        batchActionBusy = false;
        if (!disposed) syncDockBusyVisuals();
      }
    }

    async function executeTagUpdateBatch(mode = 'add', explicitTags = null) {
      if (disposed || isBatchWriteLocked()) return null;
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return null;
      const copy = getCopy();
      const tags = explicitTags !== null
        ? normalizeInlineTagsInput(Array.isArray(explicitTags) ? explicitTags.join(' ') : explicitTags)
        : normalizeInlineTagsInput(tagInputEl ? tagInputEl.value : '');
      if (tags.length === 0) return { ok: false, code: 'EMPTY_TAG_PATCH', error: 'Empty tags' };

      batchActionBusy = true;
      syncDockBusyVisuals();
      try {
        const res = await invokeAction({
          action: 'update_tags',
          sessionIds: ids,
          mode,
          tags
        });
        if (disposed) return null;
        if (res && res.ok) {
          if (tagInputEl) tagInputEl.value = '';
          activeSubpanel = '';
          const msg = formatCopy(copy.feedbackTagsOk, { count: ids.length });
          showUndoSafetyBanner({ txId: res.txId, summary: msg, backupDir: res.backupDir });
          notifyFeedback(msg, 'ok', res);
          syncUI();
        } else {
          notifyFeedback(formatCopy(copy.feedbackError, { error: res?.error || 'Tag update failed' }), 'err', res);
        }
        return res;
      } finally {
        batchActionBusy = false;
        if (!disposed) syncDockBusyVisuals();
      }
    }

    async function writeTextToClipboard(text) {
      const content = String(text ?? '');
      if (typeof options.writeClipboard === 'function') {
        const customRes = await options.writeClipboard(content);
        return customRes !== false;
      }
      const navClip = win?.navigator?.clipboard || (typeof navigator !== 'undefined' ? navigator.clipboard : null);
      if (navClip && typeof navClip.writeText === 'function') {
        await navClip.writeText(content);
        return true;
      }
      if (doc && typeof doc.createElement === 'function' && typeof doc.execCommand === 'function') {
        const ta = doc.createElement('textarea');
        ta.value = content;
        ta.setAttribute('readonly', 'readonly');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.pointerEvents = 'none';
        (doc.body || doc.documentElement)?.appendChild?.(ta);
        ta.select?.();
        let copied = false;
        try {
          copied = Boolean(doc.execCommand('copy'));
        } finally {
          try { ta.remove?.(); } catch { }
        }
        if (copied) return true;
      }
      return false;
    }

    async function executeHandoffBriefBatch(extraPayload = {}) {
      if (disposed || isBatchWriteLocked()) return null;
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return null;
      const copy = getCopy();
      batchActionBusy = true;
      syncDockBusyVisuals();
      try {
        const res = await invokeAction({
          action: 'handoff_brief',
          sessionIds: ids,
          ...extraPayload
        });
        if (disposed) return null;
        if (res && res.ok && typeof res.markdown === 'string') {
          lastHandoffBrief = res;
          let clipboardOk = false;
          try {
            clipboardOk = await writeTextToClipboard(res.markdown);
          } catch {
            clipboardOk = false;
          }
          if (disposed) return null;
          activeSubpanel = '';
          const sessionCount = res.sessionCount || ids.length;
          if (clipboardOk) {
            const msg = formatCopy(copy.feedbackHandoffOk, { count: sessionCount });
            notifyFeedback(msg, 'ok', { ...res, clipboardOk: true });
            syncUI();
            return { ...res, clipboardOk: true };
          }
          const warnMsg = resolveHandoffClipboardFailedMessage(getActiveLang(), sessionCount);
          notifyFeedback(warnMsg, 'warn', { ...res, clipboardOk: false, manualCopyRequired: true });
          syncUI();
          return { ...res, clipboardOk: false, manualCopyRequired: true };
        }
        notifyFeedback(formatCopy(copy.feedbackError, { error: res?.error || 'Handoff brief failed' }), 'err', res);
        return res;
      } finally {
        batchActionBusy = false;
        if (!disposed) syncDockBusyVisuals();
      }
    }

    async function executeExportBatch(format = 'md', extraPayload = {}) {
      if (disposed || isBatchWriteLocked()) return null;
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return null;
      const copy = getCopy();
      batchActionBusy = true;
      syncDockBusyVisuals();
      try {
        const res = await invokeAction({
          action: 'export',
          sessionIds: ids,
          format,
          ...extraPayload
        });
        if (disposed) return null;
        if (res && res.ok) {
          if (!res.bundlePath && typeof res.content === 'string') {
            triggerBrowserDownloadFallback(win, doc, res.content, res.suggestedFilename, format);
          }
          activeSubpanel = '';
          const msg = formatCopy(copy.feedbackExportOk, { count: res.exportedCount || ids.length, format: format.toUpperCase() });
          notifyFeedback(msg, 'ok', res);
          syncUI();
        } else {
          notifyFeedback(formatCopy(copy.feedbackError, { error: res?.error || 'Export failed' }), 'err', res);
        }
        return res;
      } finally {
        batchActionBusy = false;
        if (!disposed) syncDockBusyVisuals();
      }
    }

    async function refreshConfirmPreview(targetProjectValue = '') {
      if (disposed || !activeConfirmSpec) return null;
      const mySeq = ++confirmPreviewSeq;
      const specRef = activeConfirmSpec;
      const ids = Array.from(selectedIds);
      const backendAction = specRef.action === 'migrate' ? 'migrate_project' : 'delete';
      const cleanTarget = String(targetProjectValue || '').trim();
      const res = await invokeAction({
        action: 'preview',
        targetAction: backendAction,
        sessionIds: ids,
        ...(specRef.action === 'migrate' ? { targetProject: cleanTarget } : {})
      });
      if (disposed || mySeq !== confirmPreviewSeq || activeConfirmSpec !== specRef) {
        return { ok: false, stale: true };
      }
      if (res && res.ok) {
        activeConfirmSpec.preview = res;
        activeConfirmSpec.confirmToken = res.confirmToken;
        activeConfirmSpec.targetProject = cleanTarget;
        if (modalImpactSessionsEl) modalImpactSessionsEl.textContent = `${res.sessionCount} (${res.totalFiles || 0} files)`;
        if (modalImpactSizeEl) modalImpactSizeEl.textContent = res.humanSize || '0 B';
        if (modalImpactBackupEl) modalImpactBackupEl.textContent = res.backupPathPromise || res.backupsRoot || '';
      }
      return res;
    }

    async function openConfirmDialog(actionType, initialTargetProject = '') {
      if (disposed) return { ok: false, code: 'DISPOSED' };
      if (isBatchWriteLocked()) return { ok: false, code: 'BUSY' };
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return { ok: false, code: 'EMPTY_SESSION_IDS' };
      ensureStyles();
      ensureActiveWatchers();
      ensureConfirmModal();
      const copy = getCopy();
      const theme = resolveTheme();
      const isMigrate = actionType === 'migrate';

      if (!activeConfirmSpec) {
        const activeEl = doc?.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
        confirmReturnFocusEl = activeEl || (isMigrate ? migrateBtnEl : deleteBtnEl) || toggleBtnEl || null;
      }

      activeConfirmSpec = {
        action: isMigrate ? 'migrate' : 'delete',
        preview: null,
        confirmToken: '',
        targetProject: String(initialTargetProject || '').trim()
      };

      modalBackdropEl.setAttribute('data-theme', theme);
      modalBackdropEl.setAttribute('data-confirm-action', activeConfirmSpec.action);
      modalBackdropEl.hidden = false;
      modalBackdropEl.setAttribute('data-open', 'true');

      modalTitleEl.innerHTML = `${isMigrate ? BATCH_ICONS_SVG.migrate : BATCH_ICONS_SVG.shieldCheck}<span>${isMigrate ? copy.confirmMigrateTitle : copy.confirmDeleteTitle}</span>`;
      modalTargetGroupEl.hidden = !isMigrate;
      if (modalTargetInputEl) {
        modalTargetInputEl.value = activeConfirmSpec.targetProject;
      }
      modalErrEl.hidden = true;
      modalErrEl.textContent = '';

      modalSubmitBtnEl.textContent = isMigrate ? copy.confirmSubmitMigrate : copy.confirmSubmitDelete;
      if (isMigrate) {
        modalSubmitBtnEl.className = 'ag-sbm-primary-btn';
      } else {
        modalSubmitBtnEl.className = 'ag-sbm-primary-btn is-danger';
      }
      modalSubmitBtnEl.disabled = false;

      if (isMigrate && modalTargetInputEl) {
        try { modalTargetInputEl.focus(); } catch { }
      } else {
        try { modalBackdropEl.querySelector?.('[data-testid="ag-batch-confirm-cancel"]')?.focus?.(); } catch { }
      }

      await refreshConfirmPreview(activeConfirmSpec.targetProject);
      if (disposed || !activeConfirmSpec) return { ok: false, code: 'DISPOSED' };
      return { ok: true, confirmToken: activeConfirmSpec.confirmToken, preview: activeConfirmSpec.preview };
    }

    function closeConfirmDialog(closeOpts = {}) {
      const wasOpen = Boolean(activeConfirmSpec);
      const prevAction = activeConfirmSpec?.action || '';
      confirmPreviewSeq += 1;
      activeConfirmSpec = null;
      modalTargetInputComposing = false;
      if (modalBackdropEl) {
        modalBackdropEl.setAttribute('data-open', 'false');
        modalBackdropEl.hidden = true;
      }
      const focusTarget = confirmReturnFocusEl;
      confirmReturnFocusEl = null;
      if (wasOpen && !disposed && closeOpts?.restoreFocus !== false) {
        const fallbackBtn = prevAction === 'migrate' ? migrateBtnEl : deleteBtnEl;
        restoreFocusSafely(focusTarget, fallbackBtn || toggleBtnEl);
      }
    }

    async function submitConfirmedAction() {
      if (disposed || !activeConfirmSpec || isBatchWriteLocked()) return null;
      const copy = getCopy();
      const specRef = activeConfirmSpec;
      const isMigrate = specRef.action === 'migrate';
      const ids = Array.from(selectedIds);

      if (isMigrate) {
        const targetVal = String(modalTargetInputEl ? modalTargetInputEl.value : specRef.targetProject).trim();
        if (!targetVal) {
          modalErrEl.textContent = copy.confirmTargetRequired;
          modalErrEl.hidden = false;
          return { ok: false, code: 'INVALID_TARGET_PROJECT', error: copy.confirmTargetRequired };
        }
        if (targetVal !== specRef.targetProject || !specRef.confirmToken) {
          await refreshConfirmPreview(targetVal);
          if (disposed || activeConfirmSpec !== specRef) return null;
        }
      } else if (!specRef.confirmToken) {
        await refreshConfirmPreview('');
        if (disposed || activeConfirmSpec !== specRef) return null;
      }

      confirmSubmitting = true;
      modalSubmitBtnEl.disabled = true;
      const prevBtnText = modalSubmitBtnEl.textContent;
      modalSubmitBtnEl.textContent = copy.confirmBusy;
      modalErrEl.hidden = true;
      syncDockBusyVisuals();

      try {
        const reqPayload = isMigrate
          ? {
              action: 'migrate_project',
              sessionIds: ids,
              targetProject: specRef.targetProject,
              confirmed: true,
              confirmToken: specRef.confirmToken
            }
          : {
              action: 'delete',
              sessionIds: ids,
              confirmed: true,
              confirmToken: specRef.confirmToken
            };

        const res = await invokeAction(reqPayload);
        if (disposed) return null;
        if (!res || res.ok === false) {
          modalErrEl.textContent = res?.error || 'Action failed';
          modalErrEl.hidden = false;
          modalSubmitBtnEl.disabled = false;
          modalSubmitBtnEl.textContent = prevBtnText;
          return res;
        }

        if (!isMigrate) {
          for (const row of queryAllRows()) {
            const sid = extractRowSessionId(row);
            if (selectedIds.has(sid)) {
              row.setAttribute?.('data-ag-batch-deleted', 'true');
              row.hidden = true;
            }
          }
        }

        const msg = isMigrate
          ? formatCopy(copy.feedbackMigrateOk, {
              count: res.count || ids.length,
              project: res.targetProject?.projectName || specRef.targetProject
            })
          : formatCopy(copy.feedbackDeleteOk, { count: res.count || ids.length });

        selectedIds.clear();
        closeConfirmDialog({ restoreFocus: true });
        showUndoSafetyBanner({
          txId: res.txId,
          summary: msg,
          backupDir: res.backupDir
        });
        notifyFeedback(msg, 'ok', res);
        if (!isMigrate) {
          try {
            if (win && typeof win.dispatchEvent === 'function') {
              const bmDetail = {
                ...(Array.isArray(res.bookmarks) ? { bookmarks: res.bookmarks } : {}),
                reason: 'batch-delete'
              };
              const ev = typeof win.CustomEvent === 'function'
                ? new win.CustomEvent('ag:session-bookmarks-changed', { detail: bmDetail })
                : (typeof CustomEvent === 'function'
                  ? new CustomEvent('ag:session-bookmarks-changed', { detail: bmDetail })
                  : { type: 'ag:session-bookmarks-changed', detail: bmDetail });
              win.dispatchEvent(ev);
            }
          } catch { }
        }
        dispatchBatchMutated({
          action: isMigrate ? 'migrate' : 'delete',
          sessionIds: ids,
          targetProject: isMigrate ? (res.targetProject?.projectName || specRef.targetProject) : undefined
        });
        syncUI();
        return res;
      } catch (err) {
        if (disposed) return null;
        modalErrEl.textContent = err?.message || String(err);
        modalErrEl.hidden = false;
        modalSubmitBtnEl.disabled = false;
        modalSubmitBtnEl.textContent = prevBtnText;
        return { ok: false, error: err?.message || String(err) };
      } finally {
        confirmSubmitting = false;
        if (!disposed) syncDockBusyVisuals();
      }
    }

    async function triggerUndo(txId = '') {
      if (disposed || isBatchWriteLocked()) return null;
      const copy = getCopy();
      undoInFlight = true;
      syncDockBusyVisuals();
      if (undoQuickBtnEl) {
        undoQuickBtnEl.disabled = true;
        undoQuickBtnEl.textContent = copy.undoBusy;
      }
      try {
        const res = await invokeAction({
          action: 'undo',
          txId: String(txId || (latestUndoTx ? latestUndoTx.txId : '') || '').trim()
        });
        if (disposed) return null;
        if (res && res.ok) {
          const restoredSet = new Set(res.restoredIds || []);
          for (const row of queryAllRows()) {
            const sid = extractRowSessionId(row);
            if (restoredSet.has(sid) && row.getAttribute?.('data-ag-batch-deleted') === 'true') {
              row.removeAttribute?.('data-ag-batch-deleted');
              row.hidden = false;
            }
          }
          if (
            res.action === 'set_status'
            && ((res.restoredStatuses && typeof res.restoredStatuses === 'object') || (res.restoredStatusEntries && typeof res.restoredStatusEntries === 'object'))
            && typeof options.onBatchStatusApplied === 'function'
          ) {
            try {
              options.onBatchStatusApplied({
                statusBySession: res.restoredStatuses || {},
                ...(res.restoredStatusEntries && typeof res.restoredStatusEntries === 'object' ? { statusEntriesBySession: res.restoredStatusEntries } : {}),
                action: 'undo_status',
                txId: res.txId,
                res
              });
            } catch { }
          }
          clearUndoCountdownTimer();
          if (latestUndoTx && (!txId || latestUndoTx.txId === res.txId)) {
            latestUndoTx = null;
          }
          await refreshHistoryList();
          if (disposed) return null;
          const msg = formatCopy(copy.undoDoneMsg, { count: res.count || restoredSet.size });
          notifyFeedback(msg, 'ok', res);
          if (res.action === 'delete' || Array.isArray(res.restoredBookmarks)) {
            try {
              if (win && typeof win.dispatchEvent === 'function') {
                const bmDetail = {
                  ...(Array.isArray(res.restoredBookmarks) ? { bookmarks: res.restoredBookmarks } : {}),
                  reason: 'batch-undo'
                };
                const ev = typeof win.CustomEvent === 'function'
                  ? new win.CustomEvent('ag:session-bookmarks-changed', { detail: bmDetail })
                  : (typeof CustomEvent === 'function'
                    ? new CustomEvent('ag:session-bookmarks-changed', { detail: bmDetail })
                    : { type: 'ag:session-bookmarks-changed', detail: bmDetail });
                win.dispatchEvent(ev);
              }
            } catch { }
          }
          if (typeof options.onUndoRestored === 'function') {
            try { options.onUndoRestored(res); } catch { }
          }
          dispatchBatchMutated({
            action: 'undo',
            txId: res.txId,
            undoneAction: res.action,
            restoredIds: Array.from(restoredSet)
          });
          syncUI();
        } else {
          notifyFeedback(formatCopy(copy.feedbackError, { error: res?.error || 'Undo failed' }), 'err', res);
        }
        return res;
      } finally {
        undoInFlight = false;
        if (!disposed) {
          if (undoQuickBtnEl) {
            undoQuickBtnEl.disabled = false;
          }
          syncDockBusyVisuals();
          syncUndoBannerUI();
        }
      }
    }

    function pruneDisconnectedRowHandlers() {
      for (const [row, handler] of Array.from(rowClickHandlers.entries())) {
        if (!row || row.isConnected === false) {
          try { row?.removeEventListener?.('click', handler, true); } catch { }
          rowClickHandlers.delete(row);
        }
      }
      while (rowClickHandlers.size > MAX_ROW_CLICK_HANDLERS) {
        const oldest = rowClickHandlers.entries().next().value;
        if (!oldest) break;
        const [oldRow, oldHandler] = oldest;
        try { oldRow?.removeEventListener?.('click', oldHandler, true); } catch { }
        rowClickHandlers.delete(oldRow);
      }
    }

    function isBatchWindowHiddenOrMinimized() {
      try {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        if (win) {
          const sx = Number(win.screenX);
          const sy = Number(win.screenY);
          if ((Number.isFinite(sx) && sx <= OFF_SCREEN_MINIMIZED_COORD) || (Number.isFinite(sy) && sy <= OFF_SCREEN_MINIMIZED_COORD)) {
            return true;
          }
          const sl = Number(win.screenLeft);
          const st = Number(win.screenTop);
          if ((Number.isFinite(sl) && sl <= OFF_SCREEN_MINIMIZED_COORD) || (Number.isFinite(st) && st <= OFF_SCREEN_MINIMIZED_COORD)) {
            return true;
          }
        }
        return false;
      } catch {
        return false;
      }
    }

    function cancelPendingBatchMutationSync() {
      if (mutationSyncTimer !== null) {
        try { (win?.clearTimeout || clearTimeout)(mutationSyncTimer); } catch { }
        mutationSyncTimer = null;
      }
      if (mutationSyncRaf !== null) {
        try {
          if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(mutationSyncRaf);
          else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(mutationSyncRaf);
        } catch { }
        mutationSyncRaf = null;
      }
    }

    function scheduleBatchMutationSync() {
      if (disposed || !started) return;
      if (isBatchWindowHiddenOrMinimized()) {
        deferredMutationSyncOnWake = true;
        cancelPendingBatchMutationSync();
        return;
      }
      if (mutationSyncTimer !== null || mutationSyncRaf !== null) return;
      const setT = (win && typeof win.setTimeout === 'function') ? win.setTimeout.bind(win) : setTimeout;
      mutationSyncTimer = setT(() => {
        mutationSyncTimer = null;
        if (disposed || !started) return;
        if (isBatchWindowHiddenOrMinimized()) {
          deferredMutationSyncOnWake = true;
          return;
        }
        const raf = (win && typeof win.requestAnimationFrame === 'function')
          ? win.requestAnimationFrame.bind(win)
          : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
        if (raf) {
          mutationSyncRaf = raf(() => {
            mutationSyncRaf = null;
            if (disposed || !started) return;
            if (isBatchWindowHiddenOrMinimized()) {
              deferredMutationSyncOnWake = true;
              return;
            }
            syncUI();
          });
        } else {
          syncUI();
        }
      }, MUTATION_SYNC_DEBOUNCE_MS);
      mutationSyncTimer?.unref?.();
    }

    function flushDeferredBatchSyncOnWake() {
      if (disposed || !started) return;
      if (isBatchWindowHiddenOrMinimized()) return;
      invalidateSidebarBoundsCache();
      const headerDisconnected = Boolean((entryVisible || selectionMode) && (!headerBarEl || headerBarEl.isConnected === false));
      if (!deferredMutationSyncOnWake && !headerDisconnected) return;
      deferredMutationSyncOnWake = false;
      cancelPendingBatchMutationSync();
      const raf = (win && typeof win.requestAnimationFrame === 'function')
        ? win.requestAnimationFrame.bind(win)
        : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (raf) {
        mutationSyncRaf = raf(() => {
          mutationSyncRaf = null;
          if (disposed || !started) return;
          if (isBatchWindowHiddenOrMinimized()) {
            deferredMutationSyncOnWake = true;
            return;
          }
          syncUI();
        });
      } else {
        syncUI();
      }
    }

    let isSyncingBatchDom = false;
    function unbindRowListenersAndCheckboxes() {
      for (const [row, handler] of rowClickHandlers.entries()) {
        try { row.removeEventListener?.('click', handler, true); } catch { }
        try { row.removeAttribute?.(ROW_BOUND_ATTR); } catch { }
        try { row.removeAttribute?.('data-ag-batch-selected'); } catch { }
        try { row.querySelector?.(`[${CHECKBOX_ATTR}="true"]`)?.remove?.(); } catch { }
        try { boundRows.delete(row); } catch { }
      }
      rowClickHandlers.clear();
      const rootContainer = doc?.querySelector?.(SIDEBAR_LIST_SELECTOR) || doc?.body;
      if (rootContainer && typeof rootContainer.removeAttribute === 'function') {
        try { rootContainer.removeAttribute('data-ag-batch-mode'); } catch { }
      }
      if (doc?.body && rootContainer !== doc.body && typeof doc.body.removeAttribute === 'function') {
        try { doc.body.removeAttribute('data-ag-batch-mode'); } catch { }
      }
      try { doc?.querySelector?.(FILTER_RESULTS_SELECTOR)?.removeAttribute?.('data-ag-batch-mode'); } catch { }
      try { doc?.querySelector?.(RECENT_SECTION_SELECTOR)?.removeAttribute?.('data-ag-batch-mode'); } catch { }
    }

    function removeHeaderBarOnly() {
      try { headerBarEl?.remove?.(); } catch { }
      headerBarEl = null;
      headerLeadEl = null;
      toggleBtnEl = null;
      ctrlHintEl = null;
      ctrlKeycapEl = null;
      ctrlHintTextEl = null;
      selectToolsEl = null;
      selectAllBtnEl = null;
      invertBtnEl = null;
      countPillEl = null;
      exitBtnEl = null;
    }

    function isEditableTarget(el) {
      if (!el) return false;
      const tag = String(el.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.isContentEditable === true) return true;
      if (typeof el.getAttribute === 'function' && el.getAttribute('contenteditable') === 'true') return true;
      return false;
    }

    function isExcludedRowTarget(target) {
      if (!target) return false;
      if (typeof target.closest === 'function' && target.closest('.agy-row-actions')) return true;
      return false;
    }

    function isPureSweepModifier(ev) {
      if (!ev || ev.altKey || ev.shiftKey) return false;
      if (isMacSweepPlatform()) {
        return Boolean((ev.metaKey && !ev.ctrlKey) || (ev.ctrlKey && !ev.metaKey));
      }
      return Boolean(ev.ctrlKey && !ev.metaKey);
    }

    function isSweepModifierKeyName(key) {
      if (key === 'Control') return true;
      if (isMacSweepPlatform() && (key === 'Meta' || key === 'OS')) return true;
      return false;
    }

    function hasActiveSweepModifier(ev) {
      if (!ev) return false;
      if (isMacSweepPlatform()) return Boolean(ev.ctrlKey || ev.metaKey);
      return Boolean(ev.ctrlKey);
    }

    function isDragSweepInProgress() {
      return Boolean(sweepState.active && (sweepState.mode === 'ctrl-drag' || sweepState.mode === 'selection-drag'));
    }

    function isNoModifier(ev) {
      return Boolean(ev && !ev.ctrlKey && !ev.altKey && !ev.shiftKey && !ev.metaKey);
    }

    function isSweepRowElement(el) {
      if (!el || typeof el.getAttribute !== 'function') return false;
      return el.getAttribute('data-testid') === 'conversation-row-sidebar'
        || el.getAttribute('data-ag-sb-result-row') === 'true'
        || el.getAttribute('data-ag-recent-row') === 'true';
    }

    function findSweepRowFromNode(node) {
      if (!node) return null;
      let row = null;
      if (typeof node.closest === 'function') {
        row = node.closest(SWEEP_ROW_SELECTOR);
      }
      if (!row && isSweepRowElement(node)) {
        row = node;
      }
      if (!row || !isRowVisibleInCurrentFilter(row)) return null;
      const sessionId = extractRowSessionId(row);
      if (!sessionId) return null;
      return { row, sessionId };
    }

    function invalidateSidebarBoundsCache() {
      cachedSidebarBounds = null;
    }

    function cancelPendingCtrlHoverSweepRaf() {
      pendingCtrlHoverSweepEvent = null;
      if (ctrlHoverSweepRaf !== null) {
        try {
          if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(ctrlHoverSweepRaf);
          else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(ctrlHoverSweepRaf);
        } catch { }
        ctrlHoverSweepRaf = null;
      }
    }

    function isLeftSidebarAsideFast(asideEl) {
      if (!asideEl || typeof asideEl.getAttribute !== 'function') return false;
      const id = String(asideEl.id || asideEl.getAttribute('id') || '').toLowerCase();
      if (id === 'ag-right-pane-root' || id.includes('right-pane')) return false;
      const tid = String(asideEl.getAttribute('data-testid') || '').toLowerCase();
      if (tid === 'left-sidebar') return true;
      if (tid.includes('right') || tid.includes('aux') || tid.includes('overview') || tid.includes('inspector')) {
        return false;
      }
      if (typeof asideEl.querySelector === 'function') {
        if (asideEl.querySelector(`${SIDEBAR_LIST_SELECTOR}, ${ROW_SELECTOR}, ${FILTER_RESULTS_SELECTOR}, ${RECENT_SECTION_SELECTOR}`)) {
          return true;
        }
      }
      return false;
    }

    function isNodeInSidebarSweepZone(node) {
      if (!node) return false;
      if (isSweepRowElement(node)) return true;
      if (typeof node.closest === 'function') {
        if (node.closest(SWEEP_ROW_SELECTOR)) return true;
        if (node.closest(SIDEBAR_SWEEP_ZONE_SELECTOR)) return true;
        const nearestAside = node.closest('aside');
        if (nearestAside && isLeftSidebarAsideFast(nearestAside)) return true;
      }
      if (headerBarEl && typeof headerBarEl.contains === 'function' && headerBarEl.contains(node)) {
        return true;
      }
      if (mountTarget && mountTarget !== doc?.body && typeof mountTarget.contains === 'function' && mountTarget.contains(node)) {
        return true;
      }
      return false;
    }

    function isNodeInNonSidebarContentZone(node) {
      if (!node || node === doc?.body || node === doc?.documentElement) return false;
      if (typeof node.closest === 'function' && node.closest(NON_SIDEBAR_CONTENT_SELECTOR)) {
        return true;
      }
      return false;
    }

    function collectSidebarSweepContainers() {
      const containers = [];
      const addUnique = (el) => {
        if (!el || el === doc?.body || el === doc?.documentElement) return;
        if (el.isConnected === false || el.hidden === true) return;
        if (el.style && el.style.display === 'none') return;
        if (!containers.includes(el)) containers.push(el);
      };
      if (doc && typeof doc.querySelector === 'function') {
        addUnique(doc.querySelector(SIDEBAR_LIST_SELECTOR));
        addUnique(doc.querySelector(FILTER_RESULTS_SELECTOR));
        addUnique(doc.querySelector(RECENT_SECTION_SELECTOR));
        addUnique(doc.querySelector('[data-testid="left-sidebar"]'));
      }
      addUnique(mountTarget);
      if (headerBarEl && headerBarEl.parentElement && headerBarEl.parentElement !== doc?.body) {
        addUnique(headerBarEl.parentElement);
      }
      return containers;
    }

    function getCachedSidebarBounds(nowMs) {
      if (cachedSidebarBounds) {
        if ((nowMs - cachedSidebarBounds.updatedAt) < SIDEBAR_BOUNDS_CACHE_TTL_MS) {
          return cachedSidebarBounds;
        }
        if (sweepState.active && !cachedSidebarBounds.empty) {
          return cachedSidebarBounds;
        }
      }
      const winW = Number(win?.innerWidth || doc?.documentElement?.clientWidth || 0) || 0;
      const maxSidebarWidth = winW > 400 ? winW * 0.85 : Infinity;
      const allRects = [];
      const narrowRects = [];
      for (const el of collectSidebarSweepContainers()) {
        if (typeof el.getBoundingClientRect !== 'function') continue;
        let rect = null;
        try { rect = el.getBoundingClientRect(); } catch { rect = null; }
        if (!rect || !Number.isFinite(rect.left) || !Number.isFinite(rect.top) || !Number.isFinite(rect.right) || !Number.isFinite(rect.bottom)) {
          continue;
        }
        const width = rect.right - rect.left;
        const height = rect.bottom - rect.top;
        if (width <= 0 || height <= 0) continue;
        allRects.push(rect);
        if (width < maxSidebarWidth) narrowRects.push(rect);
      }
      const targetRects = narrowRects.length > 0 ? narrowRects : allRects;
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const rect of targetRects) {
        if (rect.left < left) left = rect.left;
        if (rect.top < top) top = rect.top;
        if (rect.right > right) right = rect.right;
        if (rect.bottom > bottom) bottom = rect.bottom;
      }
      cachedSidebarBounds = targetRects.length > 0
        ? { empty: false, left, top, right, bottom, updatedAt: nowMs }
        : { empty: true, left: 0, top: 0, right: 0, bottom: 0, updatedAt: nowMs };
      return cachedSidebarBounds;
    }

    function isClientXOutsideSidebarFast(ev) {
      if (!ev || typeof ev.clientX !== 'number' || !Number.isFinite(ev.clientX)) return false;
      const bounds = getCachedSidebarBounds(Date.now());
      if (!bounds || bounds.empty) return false;
      return ev.clientX > (bounds.right + SIDEBAR_SWEEP_X_MARGIN_PX)
        || ev.clientX < (bounds.left - SIDEBAR_SWEEP_X_MARGIN_PX);
    }

    function isPointInsideBounds(x, y, bounds) {
      if (!bounds || bounds.empty) return false;
      return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
    }

    function isEventInsideSidebarSweepBounds(ev) {
      if (!ev) return false;
      if (isSweepRowElement(ev.target)) return true;
      if (!isDragSweepInProgress() && isClientXOutsideSidebarFast(ev)) return false;
      if (isNodeInSidebarSweepZone(ev.target)) return true;
      if (isNodeInNonSidebarContentZone(ev.target)) return false;
      if (Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY)) {
        const bounds = getCachedSidebarBounds(Date.now());
        return isPointInsideBounds(ev.clientX, ev.clientY, bounds);
      }
      return false;
    }

    function findSweepRowAtEvent(ev) {
      if (!ev) return null;
      if (!isSweepRowElement(ev.target) && isClientXOutsideSidebarFast(ev)) return null;
      if (!isEventInsideSidebarSweepBounds(ev)) return null;
      if (
        doc
        && typeof doc.elementFromPoint === 'function'
        && Number.isFinite(ev.clientX)
        && Number.isFinite(ev.clientY)
      ) {
        try {
          const hitEl = doc.elementFromPoint(ev.clientX, ev.clientY);
          const fromPoint = findSweepRowFromNode(hitEl);
          if (fromPoint) return fromPoint;
        } catch { }
      }
      return findSweepRowFromNode(ev.target);
    }

    function setSweepUserSelectDisabled(active) {
      const targets = [
        doc?.body,
        doc?.querySelector?.(SIDEBAR_LIST_SELECTOR),
        doc?.querySelector?.(FILTER_RESULTS_SELECTOR),
        doc?.querySelector?.(RECENT_SECTION_SELECTOR)
      ];
      for (const el of targets) {
        if (!el) continue;
        try {
          if (active) el.setAttribute?.(SWEEPING_ATTR, 'true');
          else el.removeAttribute?.(SWEEPING_ATTR);
        } catch { }
      }
    }

    function syncCtrlPressedVisual() {
      if (!headerBarEl) return;
      if (sweepState.ctrlPressed) headerBarEl.setAttribute('data-ctrl-pressed', 'true');
      else headerBarEl.removeAttribute('data-ctrl-pressed');
    }

    function canAcceptSweepInteraction() {
      if (disposed || !started) return false;
      if (!entryVisible && !selectionMode) return false;
      if (isBatchWriteLocked()) return false;
      if (activeConfirmSpec && modalBackdropEl && !modalBackdropEl.hidden) return false;
      return true;
    }

    function startSweepSession(mode, row, sessionId) {
      if (disposed || !sessionId) return;
      if (!selectionMode) {
        selectionMode = true;
      }
      const nextValue = !selectedIds.has(sessionId);
      sweepState.active = true;
      sweepState.mode = mode;
      sweepState.selectValue = nextValue;
      sweepState.visitedIds.clear();
      sweepState.visitedIds.add(sessionId);
      sweepState.originRowId = sessionId;
      sweepState.lastRowId = sessionId;
      sweepState.hasSwipedMultiple = false;
      if (nextValue) selectedIds.add(sessionId);
      else selectedIds.delete(sessionId);
      lastClickedSessionId = sessionId;
      setSweepUserSelectDisabled(true);
      syncUI();
    }

    function applySweepToRow(row, sessionId) {
      if (!sweepState.active || !sessionId) return;
      if (sweepState.visitedIds.has(sessionId)) return;
      sweepState.visitedIds.add(sessionId);
      sweepState.lastRowId = sessionId;
      if (sessionId !== sweepState.originRowId) {
        sweepState.hasSwipedMultiple = true;
      }
      if (sweepState.selectValue) selectedIds.add(sessionId);
      else selectedIds.delete(sessionId);
      lastClickedSessionId = sessionId;
      syncUI();
    }

    function endSweepSession(endOpts = {}) {
      const suppressNextClick = Boolean(endOpts && endOpts.suppressNextClick);
      if (suppressNextClick && sweepState.visitedIds.size > 0) {
        sweepState.suppressClickUntil = Date.now() + SWEEP_CLICK_SUPPRESS_MS;
        sweepState.suppressClickIds = new Set(sweepState.visitedIds);
      }
      sweepState.active = false;
      sweepState.mode = '';
      sweepState.visitedIds.clear();
      sweepState.lastRowId = '';
      sweepState.originRowId = '';
      sweepState.hasSwipedMultiple = false;
      setSweepUserSelectDisabled(false);
    }

    function resetAllSweepState() {
      cancelPendingCtrlHoverSweepRaf();
      invalidateSidebarBoundsCache();
      endSweepSession({ suppressNextClick: false });
      sweepState.ctrlPressed = false;
      sweepState.ctrlComboUsed = false;
      sweepState.ctrlLastX = null;
      sweepState.ctrlLastY = null;
      sweepState.ctrlAnchorRow = null;
      sweepState.ctrlAnchorRowId = '';
      sweepState.suppressClickUntil = 0;
      sweepState.suppressClickIds.clear();
      syncCtrlPressedVisual();
    }

    function applyCtrlHoverSweepHit(hit, coords) {
      const hasCoords = Boolean(coords && Number.isFinite(coords.clientX) && Number.isFinite(coords.clientY));
      const prevX = sweepState.ctrlLastX;
      const prevY = sweepState.ctrlLastY;
      const movedDistance = (hasCoords && prevX !== null && prevY !== null)
        ? Math.hypot(coords.clientX - prevX, coords.clientY - prevY)
        : 0;

      if (hasCoords) {
        sweepState.ctrlLastX = coords.clientX;
        sweepState.ctrlLastY = coords.clientY;
      }

      if (!hit) return;

      if (sweepState.active && sweepState.mode === 'ctrl-hover') {
        applySweepToRow(hit.row, hit.sessionId);
        return;
      }

      const crossedRow = Boolean(sweepState.ctrlAnchorRowId && sweepState.ctrlAnchorRowId !== hit.sessionId);
      const movedEnough = movedDistance >= CTRL_SWEEP_MOVE_THRESHOLD_PX;
      if (movedEnough || crossedRow) {
        if (crossedRow && sweepState.ctrlAnchorRow && isRowVisibleInCurrentFilter(sweepState.ctrlAnchorRow)) {
          startSweepSession('ctrl-hover', sweepState.ctrlAnchorRow, sweepState.ctrlAnchorRowId);
          applySweepToRow(hit.row, hit.sessionId);
        } else {
          startSweepSession('ctrl-hover', hit.row, hit.sessionId);
        }
        sweepState.ctrlAnchorRow = null;
        sweepState.ctrlAnchorRowId = '';
        return;
      }

      if (!sweepState.ctrlAnchorRowId) {
        sweepState.ctrlAnchorRow = hit.row;
        sweepState.ctrlAnchorRowId = hit.sessionId;
      }
    }

    function flushPendingCtrlHoverSweep() {
      ctrlHoverSweepRaf = null;
      const payload = pendingCtrlHoverSweepEvent;
      pendingCtrlHoverSweepEvent = null;
      if (!payload || disposed || !started) return;
      if (!canAcceptSweepInteraction()) return;
      if (sweepState.ctrlComboUsed) return;
      if (!isPureSweepModifier(payload)) return;
      if (typeof payload.buttons === 'number' && payload.buttons !== 0) return;
      if (isClientXOutsideSidebarFast(payload)) return;
      if (isEditableTarget(doc?.activeElement) || isEditableTarget(payload.target)) return;
      if (!isEventInsideSidebarSweepBounds(payload)) return;

      let hit = null;
      if (
        doc
        && typeof doc.elementFromPoint === 'function'
        && Number.isFinite(payload.clientX)
        && Number.isFinite(payload.clientY)
      ) {
        try {
          const hitEl = doc.elementFromPoint(payload.clientX, payload.clientY);
          hit = findSweepRowFromNode(hitEl);
        } catch { }
      }
      if (!hit) {
        hit = findSweepRowFromNode(payload.target);
      }
      applyCtrlHoverSweepHit(hit, payload);
    }

    function scheduleCtrlHoverSweepRaf(ev) {
      pendingCtrlHoverSweepEvent = {
        clientX: ev.clientX,
        clientY: ev.clientY,
        target: ev.target,
        ctrlKey: Boolean(ev.ctrlKey),
        altKey: Boolean(ev.altKey),
        shiftKey: Boolean(ev.shiftKey),
        metaKey: Boolean(ev.metaKey),
        buttons: ev.buttons
      };
      if (ctrlHoverSweepRaf !== null) return;
      const raf = (win && typeof win.requestAnimationFrame === 'function')
        ? win.requestAnimationFrame.bind(win)
        : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (raf) {
        ctrlHoverSweepRaf = raf(flushPendingCtrlHoverSweep);
        return;
      }
      flushPendingCtrlHoverSweep();
    }

    function handleCtrlHoverSweepEvent(ev) {
      if (!canAcceptSweepInteraction()) {
        cancelPendingCtrlHoverSweepRaf();
        return;
      }
      if (!isPureSweepModifier(ev)) {
        cancelPendingCtrlHoverSweepRaf();
        if (sweepState.active && sweepState.mode === 'ctrl-hover') {
          endSweepSession({ suppressNextClick: false });
        }
        return;
      }
      if (sweepState.ctrlComboUsed) {
        cancelPendingCtrlHoverSweepRaf();
        return;
      }
      if (typeof ev.buttons === 'number' && ev.buttons !== 0) {
        cancelPendingCtrlHoverSweepRaf();
        return;
      }
      if (isClientXOutsideSidebarFast(ev)) {
        cancelPendingCtrlHoverSweepRaf();
        return;
      }
      if (isEditableTarget(doc?.activeElement) || isEditableTarget(ev?.target)) {
        cancelPendingCtrlHoverSweepRaf();
        if (sweepState.active && sweepState.mode === 'ctrl-hover') {
          endSweepSession({ suppressNextClick: false });
        }
        return;
      }
      if (!isEventInsideSidebarSweepBounds(ev)) {
        cancelPendingCtrlHoverSweepRaf();
        return;
      }

      const directHit = findSweepRowFromNode(ev.target);
      if (directHit) {
        cancelPendingCtrlHoverSweepRaf();
        applyCtrlHoverSweepHit(directHit, ev);
        return;
      }

      if (
        doc
        && typeof doc.elementFromPoint === 'function'
        && Number.isFinite(ev.clientX)
        && Number.isFinite(ev.clientY)
      ) {
        scheduleCtrlHoverSweepRaf(ev);
      }
    }

    function handleDragSweepMoveEvent(ev) {
      if (!sweepState.active) return;
      if (sweepState.mode !== 'ctrl-drag' && sweepState.mode !== 'selection-drag') return;
      if (typeof ev.buttons === 'number' && (ev.buttons & 1) === 0) {
        endSweepSession({ suppressNextClick: false });
        return;
      }
      const hit = findSweepRowAtEvent(ev);
      if (!hit) return;
      applySweepToRow(hit.row, hit.sessionId);
    }

    function detachActiveWatchers() {
      cancelPendingBatchMutationSync();
      cancelPendingDockPositionSync();
      detachDockResizeListener();
      resetAllSweepState();
      if (doc && typeof doc.removeEventListener === 'function') {
        if (batchKeydownHandler) {
          try { doc.removeEventListener('keydown', batchKeydownHandler, true); } catch { }
        }
        if (sweepKeyupHandler) {
          try { doc.removeEventListener('keyup', sweepKeyupHandler, true); } catch { }
        }
        if (sweepPointerDownHandler) {
          try { doc.removeEventListener('pointerdown', sweepPointerDownHandler, true); } catch { }
        }
        if (sweepPointerMoveHandler) {
          try { doc.removeEventListener('pointermove', sweepPointerMoveHandler, true); } catch { }
        }
        if (sweepPointerOverHandler) {
          try { doc.removeEventListener('pointerover', sweepPointerOverHandler, true); } catch { }
        }
        if (sweepPointerUpHandler) {
          try { doc.removeEventListener('pointerup', sweepPointerUpHandler, true); } catch { }
        }
        if (sweepPointerCancelHandler) {
          try { doc.removeEventListener('pointercancel', sweepPointerCancelHandler, true); } catch { }
        }
        if (sweepClickSuppressHandler) {
          try { doc.removeEventListener('click', sweepClickSuppressHandler, true); } catch { }
        }
        if (visibilityWakeHandler) {
          try { doc.removeEventListener('visibilitychange', visibilityWakeHandler); } catch { }
        }
      }
      if (win && typeof win.removeEventListener === 'function') {
        if (sweepBlurHandler) {
          try { win.removeEventListener('blur', sweepBlurHandler); } catch { }
        }
        if (sweepWinPointerUpHandler) {
          try { win.removeEventListener('pointerup', sweepWinPointerUpHandler); } catch { }
        }
        if (windowFocusWakeHandler) {
          try { win.removeEventListener('focus', windowFocusWakeHandler); } catch { }
        }
      }
      batchKeydownHandler = null;
      sweepKeyupHandler = null;
      sweepPointerDownHandler = null;
      sweepPointerMoveHandler = null;
      sweepPointerOverHandler = null;
      sweepPointerUpHandler = null;
      sweepWinPointerUpHandler = null;
      sweepPointerCancelHandler = null;
      sweepClickSuppressHandler = null;
      sweepBlurHandler = null;
      visibilityWakeHandler = null;
      windowFocusWakeHandler = null;
      if (observer) {
        try { observer.disconnect(); } catch { }
        observer = null;
      }
      if (filterRenderedHandler) {
        const evtTarget = (win && typeof win.removeEventListener === 'function')
          ? win
          : (doc && typeof doc.removeEventListener === 'function' ? doc : null);
        try { evtTarget?.removeEventListener?.('ag-sidebar-filter-rendered', filterRenderedHandler); } catch { }
      }
      filterRenderedHandler = null;
      if (recentRenderedHandler) {
        const evtTarget = (win && typeof win.removeEventListener === 'function')
          ? win
          : (doc && typeof doc.removeEventListener === 'function' ? doc : null);
        try { evtTarget?.removeEventListener?.('ag-sidebar-recent-rendered', recentRenderedHandler); } catch { }
      }
      recentRenderedHandler = null;
    }

    function ensureActiveWatchers() {
      if (disposed || !started || !doc) return;
      if (!batchKeydownHandler && typeof doc.addEventListener === 'function') {
        batchKeydownHandler = (ev) => {
          if (disposed || !ev || isImeComposingEvent(ev)) return;
          if (
            (tagInputComposing && (ev.target === tagInputEl || doc.activeElement === tagInputEl))
            || (modalTargetInputComposing && (ev.target === modalTargetInputEl || doc.activeElement === modalTargetInputEl))
          ) {
            return;
          }
          if (isSweepModifierKeyName(ev.key)) {
            if (!ev.altKey && !ev.shiftKey && !(ev.ctrlKey && ev.metaKey) && !isEditableTarget(doc?.activeElement)) {
              if (!sweepState.ctrlPressed) {
                sweepState.ctrlPressed = true;
                sweepState.ctrlComboUsed = false;
                sweepState.ctrlLastX = null;
                sweepState.ctrlLastY = null;
                sweepState.ctrlAnchorRow = null;
                sweepState.ctrlAnchorRowId = '';
                syncCtrlPressedVisual();
              }
            }
          } else if (hasActiveSweepModifier(ev)) {
            cancelPendingCtrlHoverSweepRaf();
            sweepState.ctrlComboUsed = true;
            sweepState.ctrlAnchorRow = null;
            sweepState.ctrlAnchorRowId = '';
            if (sweepState.active && sweepState.mode === 'ctrl-hover') {
              endSweepSession({ suppressNextClick: false });
            }
          }
          if (ev.key === 'Tab' && activeConfirmSpec && modalBackdropEl && !modalBackdropEl.hidden) {
            const container = modalCardEl || modalBackdropEl;
            const focusables = collectModalFocusableElements(container);
            if (focusables.length === 0) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              try { container.focus?.(); } catch { }
              return;
            }
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            const active = doc.activeElement;
            const inContainer = Boolean(active && typeof container.contains === 'function' && container.contains(active));
            if (ev.shiftKey) {
              if (!inContainer || active === first || active === container) {
                ev.preventDefault?.();
                ev.stopPropagation?.();
                try { last.focus?.(); } catch { }
              }
            } else if (!inContainer || active === last) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              try { first.focus?.(); } catch { }
            }
            return;
          }
          if (ev.key === 'Escape') {
            if (sweepState.active) {
              endSweepSession({ suppressNextClick: false });
            }
            if (activeConfirmSpec) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              if (!confirmSubmitting) closeConfirmDialog({ restoreFocus: true });
              return;
            }
            if (historyOpen) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              historyOpen = false;
              syncUndoBannerUI();
              restoreFocusSafely(historyToggleBtnEl);
              return;
            }
            if (!selectionMode) return;
            if (activeSubpanel) {
              const prevSubpanel = activeSubpanel;
              activeSubpanel = '';
              syncUI();
              ev.preventDefault?.();
              ev.stopPropagation?.();
              const focusBack = prevSubpanel === 'status'
                ? statusBtnEl
                : (prevSubpanel === 'tags' ? tagsBtnEl : exportBtnEl);
              restoreFocusSafely(focusBack, toggleBtnEl);
              return;
            }
            const tgt = ev.target;
            const tag = String(tgt?.tagName || '').toUpperCase();
            const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || Boolean(tgt?.isContentEditable);
            if (!isEditable) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              exitSelectionMode();
              restoreFocusSafely(toggleBtnEl);
            }
            return;
          }
          if (!selectionMode) return;
          const tgt = ev.target;
          const tag = String(tgt?.tagName || '').toUpperCase();
          const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || Boolean(tgt?.isContentEditable);
          if (!isEditable && (ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && String(ev.key || '').toLowerCase() === 'a') {
            selectAllVisible();
            ev.preventDefault?.();
            ev.stopPropagation?.();
          }
        };
        doc.addEventListener('keydown', batchKeydownHandler, true);
      }

      if (!sweepKeyupHandler && typeof doc.addEventListener === 'function') {
        sweepKeyupHandler = (ev) => {
          if (disposed || !ev) return;
          if (!hasActiveSweepModifier(ev) || isSweepModifierKeyName(ev.key)) {
            if (hasActiveSweepModifier(ev)) return;
            cancelPendingCtrlHoverSweepRaf();
            sweepState.ctrlPressed = false;
            sweepState.ctrlComboUsed = false;
            sweepState.ctrlLastX = null;
            sweepState.ctrlLastY = null;
            sweepState.ctrlAnchorRow = null;
            sweepState.ctrlAnchorRowId = '';
            syncCtrlPressedVisual();
            if (sweepState.active && sweepState.mode === 'ctrl-hover') {
              endSweepSession({ suppressNextClick: false });
            }
          }
        };
        doc.addEventListener('keyup', sweepKeyupHandler, true);
      }

      if (!sweepPointerDownHandler && typeof doc.addEventListener === 'function') {
        sweepPointerDownHandler = (ev) => {
          if (!ev) return;
          sweepState.suppressClickUntil = 0;
          sweepState.suppressClickIds.clear();
          if (!canAcceptSweepInteraction()) return;
          if (typeof ev.button === 'number' && ev.button !== 0) return;
          if (isExcludedRowTarget(ev.target)) return;
          const hit = findSweepRowFromNode(ev.target);
          if (!hit) return;

          if (isPureSweepModifier(ev) && !isEditableTarget(ev.target)) {
            sweepState.ctrlPressed = true;
            sweepState.ctrlComboUsed = false;
            sweepState.ctrlAnchorRow = null;
            sweepState.ctrlAnchorRowId = '';
            syncCtrlPressedVisual();
            ev.preventDefault?.();
            startSweepSession('ctrl-drag', hit.row, hit.sessionId);
            return;
          }

          if (selectionMode && isNoModifier(ev)) {
            ev.preventDefault?.();
            startSweepSession('selection-drag', hit.row, hit.sessionId);
          }
        };
        doc.addEventListener('pointerdown', sweepPointerDownHandler, true);
      }

      if (!sweepPointerMoveHandler && typeof doc.addEventListener === 'function') {
        sweepPointerMoveHandler = (ev) => {
          if (disposed || !ev) return;
          if (isDragSweepInProgress()) {
            handleDragSweepMoveEvent(ev);
            return;
          }
          const hasPureMod = isPureSweepModifier(ev);
          if (!hasPureMod) {
            if (sweepState.active && sweepState.mode === 'ctrl-hover') {
              endSweepSession({ suppressNextClick: false });
            }
            if (sweepState.ctrlPressed && !hasActiveSweepModifier(ev)) {
              sweepState.ctrlPressed = false;
              syncCtrlPressedVisual();
            }
            if (ctrlHoverSweepRaf !== null) cancelPendingCtrlHoverSweepRaf();
            return;
          }
          if (!sweepState.ctrlPressed) {
            sweepState.ctrlPressed = true;
            syncCtrlPressedVisual();
          }
          if (isClientXOutsideSidebarFast(ev)) {
            if (ctrlHoverSweepRaf !== null) cancelPendingCtrlHoverSweepRaf();
            return;
          }
          if (
            !sweepState.active
            && canAcceptSweepInteraction()
            && !isEditableTarget(doc?.activeElement)
            && typeof ev.buttons === 'number'
            && (ev.buttons & 1) !== 0
          ) {
            const hit = findSweepRowAtEvent(ev);
            if (hit && !isExcludedRowTarget(ev.target)) {
              startSweepSession('ctrl-drag', hit.row, hit.sessionId);
              return;
            }
          }
          handleCtrlHoverSweepEvent(ev);
        };
        doc.addEventListener('pointermove', sweepPointerMoveHandler, true);
      }

      if (!sweepPointerOverHandler && typeof doc.addEventListener === 'function') {
        sweepPointerOverHandler = (ev) => {
          if (disposed || !ev) return;
          if (isDragSweepInProgress()) {
            handleDragSweepMoveEvent(ev);
            return;
          }
          if (!isPureSweepModifier(ev) || (typeof ev.buttons === 'number' && ev.buttons !== 0)) {
            return;
          }
          if (isClientXOutsideSidebarFast(ev)) {
            if (ctrlHoverSweepRaf !== null) cancelPendingCtrlHoverSweepRaf();
            return;
          }
          handleCtrlHoverSweepEvent(ev);
        };
        doc.addEventListener('pointerover', sweepPointerOverHandler, true);
      }

      if (!sweepPointerUpHandler && typeof doc.addEventListener === 'function') {
        sweepPointerUpHandler = () => {
          if (disposed) return;
          if (sweepState.active && (sweepState.mode === 'ctrl-drag' || sweepState.mode === 'selection-drag')) {
            endSweepSession({ suppressNextClick: true });
          }
        };
        doc.addEventListener('pointerup', sweepPointerUpHandler, true);
      }

      if (!sweepPointerCancelHandler && typeof doc.addEventListener === 'function') {
        sweepPointerCancelHandler = () => {
          if (disposed) return;
          if (sweepState.active) {
            endSweepSession({ suppressNextClick: false });
          }
        };
        doc.addEventListener('pointercancel', sweepPointerCancelHandler, true);
      }

      if (!sweepClickSuppressHandler && typeof doc.addEventListener === 'function') {
        sweepClickSuppressHandler = (ev) => {
          if (disposed || !ev) return;
          if (sweepState.suppressClickUntil <= 0) return;
          if (Date.now() > sweepState.suppressClickUntil) {
            sweepState.suppressClickUntil = 0;
            sweepState.suppressClickIds.clear();
            return;
          }
          const target = ev.target;
          if (isExcludedRowTarget(target)) return;
          const hit = findSweepRowFromNode(target);
          const isCheckbox = Boolean(
            target
            && typeof target.closest === 'function'
            && target.closest(`[${CHECKBOX_ATTR}="true"]`)
          );
          if ((hit && sweepState.suppressClickIds.has(hit.sessionId)) || (isCheckbox && sweepState.suppressClickIds.size > 0)) {
            sweepState.suppressClickUntil = 0;
            sweepState.suppressClickIds.clear();
            ev.preventDefault?.();
            ev.stopPropagation?.();
            ev.stopImmediatePropagation?.();
          }
        };
        doc.addEventListener('click', sweepClickSuppressHandler, true);
      }

      if (win && typeof win.addEventListener === 'function') {
        if (!sweepBlurHandler) {
          sweepBlurHandler = () => {
            if (disposed) return;
            resetAllSweepState();
          };
          win.addEventListener('blur', sweepBlurHandler);
        }
        if (!sweepWinPointerUpHandler) {
          sweepWinPointerUpHandler = () => {
            if (disposed) return;
            if (sweepState.active && (sweepState.mode === 'ctrl-drag' || sweepState.mode === 'selection-drag')) {
              endSweepSession({ suppressNextClick: true });
            }
          };
          win.addEventListener('pointerup', sweepWinPointerUpHandler);
        }
        if (!windowFocusWakeHandler) {
          windowFocusWakeHandler = () => {
            flushDeferredBatchSyncOnWake();
          };
          win.addEventListener('focus', windowFocusWakeHandler);
        }
      }

      if (!visibilityWakeHandler && typeof doc.addEventListener === 'function') {
        visibilityWakeHandler = () => {
          if (isBatchWindowHiddenOrMinimized()) {
            cancelPendingBatchMutationSync();
            return;
          }
          flushDeferredBatchSyncOnWake();
        };
        doc.addEventListener('visibilitychange', visibilityWakeHandler);
      }

      if (!filterRenderedHandler) {
        const evtTarget = (win && typeof win.addEventListener === 'function')
          ? win
          : (doc && typeof doc.addEventListener === 'function' ? doc : null);
        if (evtTarget) {
          filterRenderedHandler = () => {
            if (disposed || !started) return;
            if (isBatchWindowHiddenOrMinimized()) {
              deferredMutationSyncOnWake = true;
              cancelPendingBatchMutationSync();
              return;
            }
            syncUI();
          };
          evtTarget.addEventListener('ag-sidebar-filter-rendered', filterRenderedHandler);
        }
      }

      if (!recentRenderedHandler) {
        const evtTarget = (win && typeof win.addEventListener === 'function')
          ? win
          : (doc && typeof doc.addEventListener === 'function' ? doc : null);
        if (evtTarget) {
          recentRenderedHandler = () => {
            if (disposed || !started) return;
            if (isBatchWindowHiddenOrMinimized()) {
              deferredMutationSyncOnWake = true;
              cancelPendingBatchMutationSync();
              return;
            }
            syncUI();
          };
          evtTarget.addEventListener('ag-sidebar-recent-rendered', recentRenderedHandler);
        }
      }

      const isFilterResultsRelevantNode = (n) => {
        if (!n || n.nodeType !== 1) return false;
        if (n.getAttribute?.(CHECKBOX_ATTR) !== null) return false;
        if (n.getAttribute?.('data-testid') === 'ag-sidebar-status-filter-results') return true;
        if (n.getAttribute?.('data-ag-sb-result-row') === 'true') return true;
        if (n.getAttribute?.('data-testid') === 'ag-sidebar-recent-section') return true;
        if (n.getAttribute?.('data-ag-recent-row') === 'true') return true;
        return false;
      };
      const isBatchPluginOwnedNode = (n) => {
        if (!n) return true;
        if (n.nodeType !== 1 && typeof n.getAttribute !== 'function') return true;
        if (n.id === STYLE_ID) return true;
        if (n.getAttribute?.(CHECKBOX_ATTR) !== null) return true;
        if (isFilterResultsRelevantNode(n)) return false;
        if (n.getAttribute?.(PLUGIN_OWNED_ATTR) === 'true') return true;
        if (n.getAttribute?.('data-ag-session-storage-badge') === 'true') return true;
        if (typeof n.closest === 'function' && n.closest('[data-ag-ws-owned="true"], [data-ag-batch-checkbox], [data-ag-session-storage-badge="true"], #ag-topbar-storage-wrap, #ag-storage-cleanup-modal, #ag-cmdk-nav-root, #ag-context-meter, #ag-community-lounge-page, #ag-context-insights-page')) {
          return true;
        }
        return false;
      };
      const isChatMessageAreaNode = (n) => {
        if (!n || n.nodeType !== 1) return false;
        const tid = typeof n.getAttribute === 'function' ? String(n.getAttribute('data-testid') || '') : '';
        if (tid === 'conversation-view' || tid === 'chat-messages' || tid === 'conversation-messages' || tid === 'agent-response' || tid === 'user-message' || tid === 'cascade-system-message-toolbar') {
          return true;
        }
        if (typeof n.closest === 'function' && n.closest('[data-testid="conversation-view"], [data-testid="chat-messages"], [data-testid="conversation-messages"], [data-testid="agent-response"], [data-testid="user-message"]')) {
          return true;
        }
        return false;
      };
      const isSidebarRelatedNode = (n) => {
        if (!n || n.nodeType !== 1) return false;
        if (isFilterResultsRelevantNode(n)) return true;
        const tid = typeof n.getAttribute === 'function' ? String(n.getAttribute('data-testid') || '') : '';
        if (tid === 'conversation-row-sidebar' || tid === 'conversation-list-sidebar' || tid === 'left-sidebar' || tid === 'conversation-list-header' || tid === 'sidebar-conversations-header') {
          return true;
        }
        if (n.tagName === 'ASIDE') return !isRightSideAuxPanelAside(n, doc);
        if (typeof n.closest === 'function') {
          if (n.closest('[data-testid="conversation-list-sidebar"], [data-testid="conversation-row-sidebar"], [data-testid="ag-sidebar-status-filter-results"], [data-testid="left-sidebar"]')) {
            return true;
          }
          const nearestAside = n.closest('aside');
          if (nearestAside && !isRightSideAuxPanelAside(nearestAside, doc)) {
            return true;
          }
        }
        return false;
      };
      const MutationObs = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (MutationObs && doc?.body && !observer) {
        observer = new MutationObs((mutations) => {
          if (disposed || !started || isSyncingBatchDom) return;
          if (isBatchWindowHiddenOrMinimized()) {
            if (mutations && mutations.length > 0) {
              deferredMutationSyncOnWake = true;
            }
            cancelPendingBatchMutationSync();
            return;
          }
          let shouldSync = false;
          for (let i = 0; i < mutations.length; i += 1) {
            const m = mutations[i];
            const t = m?.target;
            if (!t || isBatchPluginOwnedNode(t)) continue;
            if (isChatMessageAreaNode(t)) continue;
            if (isSidebarRelatedNode(t)) {
              shouldSync = true;
              break;
            }
            const added = m?.addedNodes || [];
            for (let j = 0; j < added.length; j += 1) {
              const an = added[j];
              if (!an || isBatchPluginOwnedNode(an) || isChatMessageAreaNode(an)) continue;
              if (isSidebarRelatedNode(an)) {
                shouldSync = true;
                break;
              }
            }
            if (shouldSync) break;
            if (!headerBarEl || headerBarEl.isConnected === false) {
              shouldSync = true;
              break;
            }
          }
          if (shouldSync) scheduleBatchMutationSync();
        });
        try {
          observer.observe(doc.body, { childList: true, subtree: true });
        } catch { }
      }
    }

    function syncUI() {
      if (disposed || !doc) return;
      const prevSyncing = isSyncingBatchDom;
      isSyncingBatchDom = true;
      try {
      const shouldRenderSidebarUi = entryVisible || selectionMode;
      if (!shouldRenderSidebarUi) {
        unbindRowListenersAndCheckboxes();
        removeHeaderBarOnly();
        ensureActionDock();
        if (undoBannerEl) syncUndoBannerUI();
        detachActiveWatchers();
        return;
      }
      ensureStyles();
      ensureActiveWatchers();
      pruneDisconnectedRowHandlers();
      const rootContainer = doc.querySelector?.(SIDEBAR_LIST_SELECTOR) || doc.body;
      if (rootContainer && typeof rootContainer.setAttribute === 'function') {
        if (selectionMode) rootContainer.setAttribute('data-ag-batch-mode', 'true');
        else rootContainer.removeAttribute?.('data-ag-batch-mode');
      }
      if (doc.body && rootContainer !== doc.body && typeof doc.body.removeAttribute === 'function') {
        doc.body.removeAttribute('data-ag-batch-mode');
      }
      const filterPanel = doc.querySelector?.(FILTER_RESULTS_SELECTOR);
      if (filterPanel && typeof filterPanel.setAttribute === 'function') {
        if (selectionMode) filterPanel.setAttribute('data-ag-batch-mode', 'true');
        else filterPanel.removeAttribute?.('data-ag-batch-mode');
      }
      const recentSection = doc.querySelector?.(RECENT_SECTION_SELECTOR);
      if (recentSection && typeof recentSection.setAttribute === 'function') {
        if (selectionMode) recentSection.setAttribute('data-ag-batch-mode', 'true');
        else recentSection.removeAttribute?.('data-ag-batch-mode');
      }

      const rows = queryAllRows();
      for (const row of rows) {
        ensureRowCheckbox(row);
      }
      ensureHeaderBar();
      ensureActionDock();
      if (undoBannerEl) syncUndoBannerUI();
      deferredMutationSyncOnWake = false;
      } finally {
        isSyncingBatchDom = prevSyncing;
      }
    }

    function enterSelectionMode() {
      if (disposed) return;
      if (!started) started = true;
      selectionMode = true;
      syncUI();
    }

    function exitSelectionMode() {
      if (disposed) return;
      cancelPendingCtrlHoverSweepRaf();
      tagInputComposing = false;
      endSweepSession({ suppressNextClick: false });
      selectionMode = false;
      selectedIds.clear();
      lastClickedSessionId = '';
      lastClickedSection = '';
      activeSubpanel = '';
      syncUI();
    }

    function toggleSelectionMode() {
      if (disposed) return false;
      if (selectionMode) exitSelectionMode();
      else enterSelectionMode();
      return selectionMode;
    }

    function selectAllVisible() {
      if (disposed) return [];
      if (!selectionMode) selectionMode = true;
      for (const entry of getVisibleRowEntries()) {
        selectedIds.add(entry.sessionId);
      }
      syncUI();
      return Array.from(selectedIds);
    }

    function clearSelection() {
      if (disposed) return [];
      selectedIds.clear();
      lastClickedSessionId = '';
      lastClickedSection = '';
      syncUI();
      return [];
    }

    function invertSelection() {
      if (disposed) return [];
      if (!selectionMode) selectionMode = true;
      const uniqueVisibleIds = new Set();
      for (const entry of getVisibleRowEntries()) {
        uniqueVisibleIds.add(entry.sessionId);
      }
      for (const sid of uniqueVisibleIds) {
        if (selectedIds.has(sid)) selectedIds.delete(sid);
        else selectedIds.add(sid);
      }
      syncUI();
      return Array.from(selectedIds);
    }

    function cancelPendingDockPositionSync() {
      if (dockPositionRaf !== null) {
        try {
          if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(dockPositionRaf);
          else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(dockPositionRaf);
        } catch { }
        dockPositionRaf = null;
      }
      if (dockResizeTimer !== null) {
        try { (win?.clearTimeout || clearTimeout)(dockResizeTimer); } catch { }
        dockResizeTimer = null;
      }
    }

    function scheduleDockSafePositionSync() {
      if (disposed || !dockEl || dockEl.getAttribute?.('data-open') !== 'true') return;
      if (dockPositionRaf !== null) return;
      const raf = (win && typeof win.requestAnimationFrame === 'function')
        ? win.requestAnimationFrame.bind(win)
        : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (raf) {
        dockPositionRaf = raf(() => {
          dockPositionRaf = null;
          if (disposed || !dockEl || dockEl.getAttribute?.('data-open') !== 'true') return;
          syncDockSafePosition();
        });
        return;
      }
      syncDockSafePosition();
    }

    function detachDockResizeListener() {
      if (dockResizeTimer !== null) {
        try { (win?.clearTimeout || clearTimeout)(dockResizeTimer); } catch { }
        dockResizeTimer = null;
      }
      if (dockResizeHandler && win && typeof win.removeEventListener === 'function') {
        try { win.removeEventListener('resize', dockResizeHandler); } catch { }
      }
      dockResizeHandler = null;
    }

    function ensureDockResizeListener() {
      if (disposed || dockResizeHandler || !win || typeof win.addEventListener !== 'function') return;
      dockResizeHandler = () => {
        invalidateSidebarBoundsCache();
        if (disposed || !dockEl || dockEl.getAttribute?.('data-open') !== 'true') return;
        if (dockResizeTimer !== null) {
          try { (win?.clearTimeout || clearTimeout)(dockResizeTimer); } catch { }
          dockResizeTimer = null;
        }
        const setT = (win && typeof win.setTimeout === 'function') ? win.setTimeout.bind(win) : setTimeout;
        dockResizeTimer = setT(() => {
          dockResizeTimer = null;
          if (disposed || !dockEl || dockEl.getAttribute?.('data-open') !== 'true') return;
          scheduleDockSafePositionSync();
        }, DOCK_RESIZE_DEBOUNCE_MS);
        dockResizeTimer?.unref?.();
      };
      win.addEventListener('resize', dockResizeHandler);
    }

    let batchKeydownHandler = null;
    function isDockLayoutElementVisible(el) {
      if (!el || el.hidden === true) return false;
      if (typeof el.getAttribute === 'function' && el.getAttribute('aria-hidden') === 'true') return false;
      if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
      let cur = el.parentElement || el.parentNode;
      let depth = 0;
      while (cur && depth < 12) {
        if (cur.hidden === true) return false;
        if (typeof cur.getAttribute === 'function' && cur.getAttribute('aria-hidden') === 'true') return false;
        if (cur.style && (cur.style.display === 'none' || cur.style.visibility === 'hidden')) return false;
        cur = cur.parentElement || cur.parentNode;
        depth += 1;
      }
      return true;
    }

    function syncDockSafePosition() {
      if (disposed || !dockEl || !doc || typeof doc.querySelector !== 'function') return null;
      const winH = Number(win?.innerHeight || doc?.documentElement?.clientHeight || 0) || 0;
      const winW = Number(win?.innerWidth || doc?.documentElement?.clientWidth || 0) || 0;
      const convCandidates = typeof doc.querySelectorAll === 'function'
        ? Array.from(doc.querySelectorAll('[data-testid="conversation-view"]'))
        : [doc.querySelector('[data-testid="conversation-view"]')].filter(Boolean);

      let minConvLeft = Infinity;
      let maxConvRight = -Infinity;
      let hasVisibleConv = false;
      for (const el of convCandidates) {
        if (!isDockLayoutElementVisible(el) || typeof el.getBoundingClientRect !== 'function') continue;
        const r = el.getBoundingClientRect();
        if (!r || !Number.isFinite(r.left) || !Number.isFinite(r.right)) continue;
        const w = Number.isFinite(r.width) ? r.width : (r.right - r.left);
        const h = Number.isFinite(r.height) ? r.height : (r.bottom - r.top);
        if (w > 160 && h > 80) {
          if (r.left < minConvLeft) minConvLeft = r.left;
          if (r.right > maxConvRight) maxConvRight = r.right;
          hasVisibleConv = true;
        }
      }
      if (!hasVisibleConv && convCandidates[0] && isDockLayoutElementVisible(convCandidates[0]) && typeof convCandidates[0].getBoundingClientRect === 'function') {
        const fallbackRect = convCandidates[0].getBoundingClientRect();
        const fw = fallbackRect ? (Number.isFinite(fallbackRect.width) ? fallbackRect.width : (fallbackRect.right - fallbackRect.left)) : 0;
        if (fallbackRect && fw > 160 && Number.isFinite(fallbackRect.left) && Number.isFinite(fallbackRect.right)) {
          minConvLeft = fallbackRect.left;
          maxConvRight = fallbackRect.right;
          hasVisibleConv = true;
        }
      }

      let centerX = winW > 0 ? Math.round(winW / 2) : null;
      let bottomPx = 138;

      if (hasVisibleConv && maxConvRight > minConvLeft) {
        let effRight = maxConvRight;
        const ovList = typeof doc.querySelectorAll === 'function'
          ? Array.from(doc.querySelectorAll('[data-testid="overview-panel"], [data-testid="overview-panel-host"]'))
          : [];
        for (const ovEl of ovList) {
          if (!isDockLayoutElementVisible(ovEl) || typeof ovEl.getBoundingClientRect !== 'function') continue;
          const ovR = ovEl.getBoundingClientRect();
          const ovW = ovR ? (Number.isFinite(ovR.width) ? ovR.width : (ovR.right - ovR.left)) : 0;
          const ovH = ovR ? (Number.isFinite(ovR.height) ? ovR.height : (ovR.bottom - ovR.top)) : 0;
          if (ovR && ovW > 60 && ovH > 60 && ovR.left > minConvLeft + 160 && ovR.left < effRight) {
            effRight = ovR.left;
          }
        }
        centerX = Math.round((minConvLeft + effRight) / 2);
      }

      if (winH > 0) {
        const composerBoxes = [];
        const addComposerBox = (box) => {
          if (!box || !isDockLayoutElementVisible(box) || typeof box.getBoundingClientRect !== 'function') return;
          if (dockEl && typeof dockEl.contains === 'function' && dockEl.contains(box)) return;
          if (modalBackdropEl && typeof modalBackdropEl.contains === 'function' && modalBackdropEl.contains(box)) return;
          if (headerBarEl && typeof headerBarEl.contains === 'function' && headerBarEl.contains(box)) return;
          if (!composerBoxes.includes(box)) composerBoxes.push(box);
        };

        const resolveComposerShell = (el) => {
          if (!el) return null;
          if (typeof el.closest === 'function') {
            const surfaceShell = el.closest('.surface-composer');
            if (surfaceShell) return surfaceShell;
            const genericShell = el.closest('[data-testid="chat-composer"], [data-testid="agent-input-box"], [data-testid*="composer" i], form, [class*="rounded-2xl"], [class*="rounded-xl"]');
            if (genericShell) return genericShell;
          }
          return el;
        };

        const explicitComposers = typeof doc.querySelectorAll === 'function'
          ? Array.from(doc.querySelectorAll('.surface-composer, [data-testid="chat-composer"], [data-testid="agent-input-box"], [data-testid*="composer" i], [class*="composer" i]'))
          : [doc.querySelector('.surface-composer, [data-testid="chat-composer"], [data-testid="agent-input-box"], [data-testid*="composer" i], [class*="composer" i]')].filter(Boolean);
        for (const compEl of explicitComposers) {
          addComposerBox(resolveComposerShell(compEl));
        }

        const rawEditors = typeof doc.querySelectorAll === 'function'
          ? Array.from(doc.querySelectorAll('textarea, [contenteditable="true"]'))
          : [];
        for (const edEl of rawEditors) {
          const cls = String(edEl?.className || '');
          if (cls.includes('ag-sbm-input') || cls.includes('ag-cp-input') || cls.includes('ag-scc-search-input')) {
            continue;
          }
          addComposerBox(resolveComposerShell(edEl));
        }

        let maxRequiredBottomPx = 0;
        const maxAllowedBottomPx = Math.max(122, Math.min(Math.round(winH * 0.75), Math.max(138, winH - 72)));
        for (const box of composerBoxes) {
          const br = box.getBoundingClientRect();
          if (!br || !Number.isFinite(br.top) || !Number.isFinite(br.bottom)) continue;
          const bw = Number.isFinite(br.width) ? br.width : (br.right - br.left);
          const bh = Number.isFinite(br.height) ? br.height : (br.bottom - br.top);
          if (bw <= 80 || bh <= 24) continue;
          if (br.bottom <= winH * 0.45 || br.top >= winH || br.top <= 24) continue;
          if (hasVisibleConv && Number.isFinite(br.right) && Number.isFinite(br.left)) {
            if (br.right <= minConvLeft + 8 || br.left >= maxConvRight - 8) continue;
          }
          const occupiedFromBottom = Math.round(winH - br.top + 14);
          if (occupiedFromBottom > maxRequiredBottomPx) {
            maxRequiredBottomPx = occupiedFromBottom;
          }
        }

        if (maxRequiredBottomPx > 0) {
          bottomPx = Math.max(122, Math.min(maxAllowedBottomPx, maxRequiredBottomPx));
        }
      }

      if (dockEl.style) {
        if (centerX !== null && winW > 0) {
          const halfSafe = Math.min(220, Math.max(120, Math.floor(winW / 2) - 12));
          const minX = Math.min(winW / 2, halfSafe);
          const maxX = Math.max(winW / 2, winW - halfSafe);
          const clampedX = Math.round(Math.max(minX, Math.min(maxX, centerX)));
          dockEl.style.left = `${clampedX}px`;
        }
        dockEl.style.bottom = `${bottomPx}px`;
      }
      return { leftPx: centerX, bottomPx };
    }

    function start(customTarget = null) {
      if (disposed) return api;
      if (customTarget && typeof customTarget.appendChild === 'function') {
        mountTarget = customTarget;
      }
      if (started) {
        syncUI();
        if (!cachedSidebarBounds && !isBatchWindowHiddenOrMinimized()) {
          getCachedSidebarBounds(Date.now());
        }
        return api;
      }
      started = true;
      syncUI();
      if (!cachedSidebarBounds && !isBatchWindowHiddenOrMinimized()) {
        getCachedSidebarBounds(Date.now());
      }
      return api;
    }

    function setEntryVisible(visible) {
      if (disposed) return false;
      const next = visible !== false;
      entryVisible = next;
      if (!doc) return next;
      if (!next) {
        if (selectionMode) {
          exitSelectionMode();
        } else {
          syncUI();
        }
        return false;
      }
      invalidateSidebarBoundsCache();
      if (!started) {
        start();
      } else {
        syncUI();
        if (!cachedSidebarBounds && !isBatchWindowHiddenOrMinimized()) {
          getCachedSidebarBounds(Date.now());
        }
      }
      return true;
    }

    function mount(targetOrOpts = null) {
      if (disposed) return api;
      if (targetOrOpts && typeof targetOrOpts === 'object') {
        if (typeof targetOrOpts.appendChild === 'function') {
          return start(targetOrOpts);
        }
        if (targetOrOpts.container && typeof targetOrOpts.container.appendChild === 'function') {
          return start(targetOrOpts.container);
        }
      }
      return start();
    }

    function setTheme(nextTheme) {
      if (disposed) return;
      if (nextTheme === 'light' || nextTheme === 'dark') {
        currentTheme = nextTheme;
        if (started) syncUI();
      }
    }

    function setLang(nextLang) {
      if (disposed) return;
      if (nextLang) {
        currentLang = String(nextLang);
        if (started) syncUI();
      }
    }

    function dispose() {
      started = false;
      disposed = true;
      selectionMode = false;
      batchActionBusy = false;
      confirmSubmitting = false;
      undoInFlight = false;
      tagInputComposing = false;
      modalTargetInputComposing = false;
      deferredMutationSyncOnWake = false;
      cancelPendingCtrlHoverSweepRaf();
      invalidateSidebarBoundsCache();
      confirmPreviewSeq += 1;
      historyRequestSeq += 1;
      confirmReturnFocusEl = null;
      selectedIds.clear();
      clearUndoCountdownTimer();
      closeConfirmDialog({ restoreFocus: false });

      detachActiveWatchers();
      unbindRowListenersAndCheckboxes();
      removeHeaderBarOnly();
      try { dockEl?.remove?.(); } catch { }
      try { modalBackdropEl?.remove?.(); } catch { }
      try { undoBannerEl?.remove?.(); } catch { }
      try { doc?.getElementById?.(STYLE_ID)?.remove?.(); } catch { }

      dockEl = null;
      statusPanelEl = null;
      statusPanelRenderSig = '';
      modalBackdropEl = null;
      modalCardEl = null;
      undoBannerEl = null;
    }

    const unmount = dispose;

    const api = {
      start,
      mount,
      dispose,
      unmount,
      sync: syncUI,
      syncDockSafePosition,
      setTheme,
      setLang,
      setEntryVisible,
      isEntryVisible: () => entryVisible,
      enterSelectionMode,
      exitSelectionMode,
      toggleSelectionMode,
      isSelectionMode: () => selectionMode,
      getSelectedIds: () => Array.from(selectedIds),
      getStats: () => ({
        started,
        disposed,
        observerActive: Boolean(observer),
        rowHandlerCount: rowClickHandlers.size,
        selectedCount: selectedIds.size,
        selectionMode,
        sweepActive: sweepState.active,
        sweepMode: sweepState.mode,
        hasPendingSync: Boolean(mutationSyncTimer !== null || mutationSyncRaf !== null),
        hasPendingDockPosition: Boolean(dockPositionRaf !== null),
        hasPendingCtrlHoverSweep: Boolean(ctrlHoverSweepRaf !== null),
        dockResizeListening: Boolean(dockResizeHandler),
        isWindowSleeping: isBatchWindowHiddenOrMinimized(),
        deferredMutationSyncOnWake,
        isMacPlatform: isMacSweepPlatform()
      }),
      selectSession: (sid, ev = null) => handleRowSelectionToggle(sid, ev),
      selectAllVisible,
      clearSelection,
      invertSelection,
      executeQuickPinBatch,
      executeStatusUpdateBatch,
      executeQuickArchiveBatch,
      executeTagUpdateBatch,
      executeExportBatch,
      executeHandoffBriefBatch,
      getLastHandoffBrief: () => lastHandoffBrief,
      openConfirmDialog,
      closeConfirmDialog,
      submitConfirmedAction,
      triggerUndo,
      refreshHistoryList
    };

    return api;
  }

  let defaultControllerInstance = null;

  function startDefaultController(options = {}) {
    if (!defaultControllerInstance) {
      defaultControllerInstance = createSessionBatchController(options);
    }
    defaultControllerInstance.start(options?.container || null);
    return defaultControllerInstance;
  }

  function mountDefaultController(options = {}) {
    if (!defaultControllerInstance) {
      defaultControllerInstance = createSessionBatchController(options);
    }
    defaultControllerInstance.mount(options);
    return defaultControllerInstance;
  }

  function disposeDefaultController() {
    if (defaultControllerInstance) {
      defaultControllerInstance.dispose();
      defaultControllerInstance = null;
    }
  }

  const exported = {
    SESSION_BATCH_I18N,
    BATCH_ICONS_SVG,
    buildSessionBatchCss,
    resolveBatchCopy,
    resolveSweepHintCopy,
    detectMacSweepPlatform,
    normalizeInlineTagsInput,
    extractRowSessionId,
    isRowVisibleInCurrentFilter,
    isRightSideAuxPanelAside,
    findSidebarBatchHeaderAnchor,
    createSessionBatchController,
    start: startDefaultController,
    mount: mountDefaultController,
    dispose: disposeDefaultController,
    unmount: disposeDefaultController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.__AGSessionBatchManager = exported;
    rootScope.AGSessionBatchManager = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
