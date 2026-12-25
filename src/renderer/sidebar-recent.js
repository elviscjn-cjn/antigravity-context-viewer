(function (rootScope) {
  'use strict';

  const SIDEBAR_RECENT_I18N = {
    'zh-CN': {
      sectionTitle: '最近会话',
      sectionAria: '最近会话滑窗列表',
      collapseAria: '折叠或展开最近会话',
      configBtnAria: '配置最近会话',
      configBtnTitle: '配置最近会话',
      menuEntryLabel: '最近会话',
      menuSummaryOff: '关',
      menuSummaryCount: '{n} 条',
      toggleShowLabel: '显示最近会话',
      limitSectionLabel: '显示数量',
      limitUnit: '条',
      limitDecreaseAria: '减少显示数量',
      limitIncreaseAria: '增加显示数量',
      sortSectionLabel: '排序方式',
      sortLastActive: '最近活跃',
      sortCreatedAt: '最新创建',
      sortStatusPriority: '状态优先',
      sortStatusPriorityHint: '阻塞 > 待审 > 进行中',
      scopeSectionLabel: '会话范围',
      scopeAll: '全部项目',
      scopeCurrentProject: '仅当前项目',
      syncFilterLabel: '状态筛选同步前 {n} 条',
      autoPinConflictHint: '原生自动置顶已开启；使用最近会话后可关闭自动置顶，避免置顶区持续膨胀',
      emptyHint: '暂无匹配会话',
      scopeFallbackBadge: '已自动回退全部项目',
      statusBadgeTitle: '会话状态：{label}',
      relNow: '刚刚',
      relSec: '{n}s',
      relMin: '{n}m',
      relHour: '{n}h',
      relDay: '{n}d',
      relWeek: '{n}w'
    },
    'zh-TW': {
      sectionTitle: '最近工作階段',
      sectionAria: '最近工作階段滑窗清單',
      collapseAria: '摺疊或展開最近工作階段',
      configBtnAria: '設定最近工作階段',
      configBtnTitle: '設定最近工作階段',
      menuEntryLabel: '最近工作階段',
      menuSummaryOff: '關',
      menuSummaryCount: '{n} 條',
      toggleShowLabel: '顯示最近工作階段',
      limitSectionLabel: '顯示數量',
      limitUnit: '條',
      limitDecreaseAria: '減少顯示數量',
      limitIncreaseAria: '增加顯示數量',
      sortSectionLabel: '排序方式',
      sortLastActive: '最近活躍',
      sortCreatedAt: '最新建立',
      sortStatusPriority: '狀態優先',
      sortStatusPriorityHint: '阻塞 > 待審 > 進行中',
      scopeSectionLabel: '工作階段範圍',
      scopeAll: '全部專案',
      scopeCurrentProject: '僅目前專案',
      syncFilterLabel: '狀態篩選同步前 {n} 條',
      autoPinConflictHint: '原生自動置頂已開啟；使用最近工作階段後可關閉自動置頂，避免置頂區持續膨脹',
      emptyHint: '暫無符合的工作階段',
      scopeFallbackBadge: '已自動回退全部專案',
      statusBadgeTitle: '工作階段狀態：{label}',
      relNow: '剛剛',
      relSec: '{n}s',
      relMin: '{n}m',
      relHour: '{n}h',
      relDay: '{n}d',
      relWeek: '{n}w'
    },
    en: {
      sectionTitle: 'Recent sessions',
      sectionAria: 'Recent sessions sliding window list',
      collapseAria: 'Collapse or expand recent sessions',
      configBtnAria: 'Configure recent sessions',
      configBtnTitle: 'Configure recent sessions',
      menuEntryLabel: 'Recent sessions',
      menuSummaryOff: 'Off',
      menuSummaryCount: '{n}',
      toggleShowLabel: 'Show recent sessions',
      limitSectionLabel: 'Max sessions',
      limitUnit: 'items',
      limitDecreaseAria: 'Decrease max sessions',
      limitIncreaseAria: 'Increase max sessions',
      sortSectionLabel: 'Sort by',
      sortLastActive: 'Last active',
      sortCreatedAt: 'Newest created',
      sortStatusPriority: 'Status priority',
      sortStatusPriorityHint: 'Blocked > In review > In progress',
      scopeSectionLabel: 'Scope',
      scopeAll: 'All projects',
      scopeCurrentProject: 'Current project',
      syncFilterLabel: 'Sync top {n} with status filter',
      autoPinConflictHint: 'Native Auto pin is on; consider turning it off to prevent the Pinned section from growing indefinitely',
      emptyHint: 'No matching sessions',
      scopeFallbackBadge: 'Showing all projects',
      statusBadgeTitle: 'Session status: {label}',
      relNow: 'now',
      relSec: '{n}s',
      relMin: '{n}m',
      relHour: '{n}h',
      relDay: '{n}d',
      relWeek: '{n}w'
    }
  };

  const STYLE_ID = 'ag-sidebar-recent-styles';
  const SECTION_TESTID = 'ag-sidebar-recent-section';
  const SUBMENU_TESTID = 'ag-sidebar-recent-submenu';
  const CONFIG_TRIGGER_TESTID = 'ag-sidebar-recent-config-trigger';
  const MENU_ENTRY_ATTR = 'data-ag-recent-menu-entry';
  const RECENT_ATTR = 'data-ag-sidebar-recent';
  const RECENT_ROW_ATTR = 'data-ag-recent-row';
  const NATIVE_ROW_SELECTOR = '[data-testid="conversation-row-sidebar"]';
  const SIDEBAR_LIST_SELECTOR = '[data-testid="conversation-list-sidebar"]';
  const FILTER_BAR_SELECTOR = '[data-testid="ag-sidebar-status-filter-bar"]';
  const FILTER_RESULTS_SELECTOR = '[data-testid="ag-sidebar-status-filter-results"]';
  const LIMIT_PRESETS = Object.freeze([3, 5, 8, 10, 15]);
  const VALID_SORT_BY = new Set(['last_active', 'created_at', 'status_priority']);
  const VALID_SCOPE = new Set(['all', 'current_project']);
  const STATUS_PRIORITY_WEIGHT = Object.freeze({
    blocked: 3,
    in_review: 2,
    in_progress: 1
  });
  const UUID_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const NATIVE_CUSTOMIZER_GROUP_SORT_RE = /(?:分组依据|分組依據|分组方式|分組方式|group\s+by|排序方式|sort\s+by|グループ|정렬|gruppieren|trier\s+par|agrupar\s+por)/i;
  const NATIVE_CUSTOMIZER_FILTER_RE = /(?:最近活动|最近活動|last\s+activity|仅已归档|僅已封存|archived\s+only|不限时间|不限時間|全部时间|全部時間|all\s+time|筛选器|篩選器|过滤|過濾|filters?)/i;
  const NATIVE_CUSTOMIZER_ADVANCED_RE = /(?:自动置顶|自動置頂|auto[\s-]*pin|全部标为已读|全部標為已讀|全部标记为已读|全部標記為已讀|mark\s+all\s+as\s+read|副标题|副標題|subtitles?|装饰标识|裝飾標識|decorations?|高级|進階|advanced)/i;
  const NATIVE_CUSTOMIZER_STRONG_RE = /(?:分组依据|分組依據|分组方式|分組方式|group\s+by|排序方式|sort\s+by|最近活动|最近活動|last\s+activity|仅已归档|僅已封存|archived\s+only|自动置顶|自動置頂|auto[\s-]*pin|全部标为已读|全部標為已讀|全部标记为已读|全部標記為已讀|mark\s+all\s+as\s+read|副标题|副標題|subtitles?|装饰标识|裝飾標識|decorations?)/i;
  const NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE = /(?:仅已归档|僅已封存|archived\s+only)/i;
  const NATIVE_CUSTOMIZER_ADV_HEADER_RE = /^(?:[›▸▾▶▼>‹^v]\s*)?(?:高级|進階|advanced)(?:\s*(?:选项|選項|设置|設定|options|settings))?(?:\s*[›▸▾▶▼>‹^v])?$/i;
  const NATIVE_CUSTOMIZER_AUTOPIN_RE = /(?:自动置顶|自動置頂|auto[\s-]*pin)/i;
  const NATIVE_CUSTOMIZER_MARK_READ_RE = /(?:全部标为已读|全部標為已讀|全部标记为已读|全部標記為已讀|mark\s+all\s+as\s+read)/i;
  const PINNED_GROUP_LABEL_RE = /^(?:pinned(?:\s+conversations?)?|已置顶|已置頂|已釘選|置顶对话|置顶会话|置頂對話|置頂工作階段)$/i;
  const REDUX_SYNC_THROTTLE_MS = 120;
  const REDUX_INPLACE_LARGE_LIMIT = 600;
  const SINGLE_ROW_KEBAB_RE = /(?:重命名|重新命名|rename)/i;
  const SINGLE_ROW_DELETE_RE = /(?:删除|刪除|delete)/i;
  const DOC_ARCHIVE_ACTION_RE = /归档|歸檔|archive|删除|刪除|delete/i;

  const ICONS_SVG = Object.freeze({
    clock: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
    chevronDown: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
    chevronRight: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>',
    sliders: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2"/></svg>',
    settings: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    check: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
    archive: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1.5"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>',
    moreVert: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.65"/><circle cx="12" cy="12" r="1.65"/><circle cx="12" cy="19" r="1.65"/></svg>'
  });

  const HOST_NATIVE_MSG_IDS = Object.freeze({
    rename: '5413680289115518301',
    pinConvScoped: '7261943040321788870',
    unpinConvScoped: '879001041821314776',
    pinConvPlain: '7295136966766393703',
    unpinConvPlain: '3233101313077357303',
    pinProject: '518190502343508708',
    unpinProject: '4283223603639162917',
    markUnread: '7800389793151279406',
    markRead: '7949886799802610071',
    copy: '8774833218821766752',
    copyConvName: '4260752139683814012',
    copyConvId: '8750355875859416369',
    copyProjectName: '3342871551479417765',
    copyWorkspaceName: '3356752967645410456',
    fork: '8734561767833613398',
    split: '6218991452281835927',
    splitRight: '4310755135467480294',
    splitDown: '6127044699142925130',
    splitReplaceNew: '2685282577157755040',
    splitRemove: '3161263152087972996',
    archive: '3631461129376231284',
    deleteConv: '2131184850713411865',
    moreOptions: '1600730870208986553'
  });

  const HOST_NATIVE_FALLBACK_MAP = Object.freeze({
    '5413680289115518301': Object.freeze({ 'zh-CN': '\u91cd\u547d\u540d', 'zh-TW': '\u91cd\u65b0\u547d\u540d', en: 'Rename' }),
    '7261943040321788870': Object.freeze({ 'zh-CN': '\u4ec5\u56fa\u5b9a\u6b64\u5bf9\u8bdd', 'zh-TW': '\u50c5\u91d8\u9078\u6b64\u5c0d\u8a71', en: 'Pin This Conversation' }),
    '879001041821314776': Object.freeze({ 'zh-CN': '\u4ec5\u53d6\u6d88\u56fa\u5b9a\u6b64\u5bf9\u8bdd', 'zh-TW': '\u50c5\u53d6\u6d88\u91d8\u9078\u6b64\u5c0d\u8a71', en: 'Unpin This Conversation' }),
    '7295136966766393703': Object.freeze({ 'zh-CN': '\u56fa\u5b9a', 'zh-TW': '\u91d8\u9078', en: 'Pin' }),
    '3233101313077357303': Object.freeze({ 'zh-CN': '\u53d6\u6d88\u56fa\u5b9a', 'zh-TW': '\u53d6\u6d88\u91d8\u9078', en: 'Unpin' }),
    '518190502343508708': Object.freeze({ 'zh-CN': '\u56fa\u5b9a\u6574\u4e2a\u9879\u76ee', 'zh-TW': '\u91d8\u9078\u6574\u500b\u5c08\u6848', en: 'Pin Entire Project' }),
    '4283223603639162917': Object.freeze({ 'zh-CN': '\u53d6\u6d88\u56fa\u5b9a\u9879\u76ee', 'zh-TW': '\u53d6\u6d88\u91d8\u9078\u5c08\u6848', en: 'Unpin Project' }),
    '7800389793151279406': Object.freeze({ 'zh-CN': '\u6807\u8bb0\u4e3a\u672a\u8bfb', 'zh-TW': '\u6a19\u793a\u70ba\u672a\u8b80', en: 'Mark Unread' }),
    '7949886799802610071': Object.freeze({ 'zh-CN': '\u6807\u8bb0\u4e3a\u5df2\u8bfb', 'zh-TW': '\u6a19\u793a\u70ba\u5df2\u8b80', en: 'Mark Read' }),
    '8774833218821766752': Object.freeze({ 'zh-CN': '\u590d\u5236', 'zh-TW': '\u8907\u88fd', en: 'Copy' }),
    '4260752139683814012': Object.freeze({ 'zh-CN': '\u5bf9\u8bdd\u540d\u79f0', 'zh-TW': '\u5c0d\u8a71\u540d\u7a31', en: 'Conversation Name' }),
    '8750355875859416369': Object.freeze({ 'zh-CN': '\u5bf9\u8bdd ID', 'zh-TW': '\u5c0d\u8a71 ID', en: 'Conversation ID' }),
    '3342871551479417765': Object.freeze({ 'zh-CN': '\u9879\u76ee\u540d\u79f0', 'zh-TW': '\u5c08\u6848\u540d\u7a31', en: 'Project Name' }),
    '3356752967645410456': Object.freeze({ 'zh-CN': '\u5de5\u4f5c\u533a\u540d\u79f0', 'zh-TW': '\u5de5\u4f5c\u5340\u540d\u7a31', en: 'Workspace Name' }),
    '8734561767833613398': Object.freeze({ 'zh-CN': '\u5206\u652f\u4f1a\u8bdd', 'zh-TW': '\u5206\u652f\u6703\u8a71', en: 'Fork' }),
    '6218991452281835927': Object.freeze({ 'zh-CN': '\u5206\u5c4f', 'zh-TW': '\u5206\u5272\u756b\u9762', en: 'Split' }),
    '4310755135467480294': Object.freeze({ 'zh-CN': '\u5411\u53f3\u62c6\u5206', 'zh-TW': '\u5411\u53f3\u5206\u5272', en: 'Split Right' }),
    '6127044699142925130': Object.freeze({ 'zh-CN': '\u5411\u4e0b\u62c6\u5206', 'zh-TW': '\u5411\u4e0b\u5206\u5272', en: 'Split Down' }),
    '2685282577157755040': Object.freeze({ 'zh-CN': '\u66ff\u6362\u4e3a\u65b0\u5bf9\u8bdd', 'zh-TW': '\u53d6\u4ee3\u70ba\u65b0\u5c0d\u8a71', en: 'Replace with New' }),
    '3161263152087972996': Object.freeze({ 'zh-CN': '\u4ece\u62c6\u5206\u89c6\u56fe\u4e2d\u79fb\u9664', 'zh-TW': '\u5f9e\u5206\u5272\u6aa2\u8996\u4e2d\u79fb\u9664', en: 'Remove from Split' }),
    '3631461129376231284': Object.freeze({ 'zh-CN': '\u5f52\u6863', 'zh-TW': '\u5c01\u5b58', en: 'Archive' }),
    '2131184850713411865': Object.freeze({ 'zh-CN': '\u5220\u9664', 'zh-TW': '\u522a\u9664', en: 'Delete' }),
    '1600730870208986553': Object.freeze({ 'zh-CN': '\u66f4\u591a\u9009\u9879', 'zh-TW': '\u66f4\u591a\u9078\u9805', en: 'More options' })
  });

  function resolveLocaleBucketKey(rawLocale) {
    const clean = String(rawLocale || 'zh-CN').trim().toLowerCase();
    if (!clean) return 'zh-CN';
    if (clean.startsWith('zh-tw') || clean.startsWith('zh-hk') || clean.startsWith('zh-hant')) return 'zh-TW';
    if (clean.startsWith('zh')) return 'zh-CN';
    return 'en';
  }

  function resolveHostNativeI18n(winObj, msgId, rawLocale) {
    const idStr = String(msgId || '').trim();
    const bucketKey = resolveLocaleBucketKey(rawLocale);
    const entry = HOST_NATIVE_FALLBACK_MAP[idStr] || null;
    try {
      const chromeMsg = winObj?.chrome?.i18n?.getMessage?.(idStr);
      if (typeof chromeMsg === 'string' && chromeMsg.trim()) {
        const trimmed = chromeMsg.trim();
        if (idStr === HOST_NATIVE_MSG_IDS.fork && trimmed.toLowerCase() === 'fork' && bucketKey.startsWith('zh')) {
          return entry ? (entry[bucketKey] || entry['zh-CN']) : trimmed;
        }
        return trimmed;
      }
    } catch { }
    if (!entry) return idStr;
    return entry[bucketKey] || entry.en || idStr;
  }

  const activeRecentControllersByDoc = new WeakMap();
  const docOptimisticStateMap = new WeakMap();
  const activeRenameBridgesByDoc = new WeakMap();

  function getDocOptimisticState(doc) {
    if (!doc || typeof doc !== 'object') {
      return { titles: new Map(), pinned: new Map(), unread: new Map(), projectPinned: new Map(), archived: new Set() };
    }
    let st = docOptimisticStateMap.get(doc);
    if (!st) {
      st = { titles: new Map(), pinned: new Map(), unread: new Map(), projectPinned: new Map(), archived: new Set() };
      docOptimisticStateMap.set(doc, st);
    }
    return st;
  }

  function getRecentControllerForDocument(doc) {
    if (!doc || typeof doc !== 'object') return null;
    return activeRecentControllersByDoc.get(doc) || null;
  }

  function extractNativeRowCascadeId(row) {
    if (!row || typeof row.getAttribute !== 'function') return '';
    const direct = String(row.getAttribute('data-cascade-id') || '').trim();
    if (direct && direct.toLowerCase() !== '_new') return direct;
    if (typeof row.querySelector === 'function') {
      const link = row.querySelector('a[href*="/c/"]');
      const href = String(link?.getAttribute?.('href') || '');
      const m = href.match(/\/c\/([^/?#+]+)/i);
      if (m && m[1]) {
        try {
          const dec = decodeURIComponent(m[1]).trim();
          if (dec && dec.toLowerCase() !== '_new') return dec;
        } catch {
          return m[1].trim();
        }
      }
    }
    return '';
  }

  function findMountedNativeSidebarRow(doc, sessionId, excludeRow = null) {
    const targetLower = String(sessionId || '').trim().toLowerCase();
    if (!doc || !targetLower || typeof doc.querySelectorAll !== 'function') return null;
    const rows = Array.from(doc.querySelectorAll(NATIVE_ROW_SELECTOR) || []);
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      if (!r || r === excludeRow || r.isConnected === false) continue;
      if (r.getAttribute?.(RECENT_ROW_ATTR) === 'true') continue;
      if (r.getAttribute?.('data-ag-sb-result-row') === 'true') continue;
      const cid = extractNativeRowCascadeId(r);
      if (cid && cid.trim().toLowerCase() === targetLower) {
        return r;
      }
    }
    return null;
  }

  function isNativeRowVisibleInViewport(nativeRow, doc, winObj) {
    if (!nativeRow || nativeRow.isConnected === false || nativeRow.hidden === true) return false;
    if (nativeRow.getAttribute?.('data-out-of-viewport') === 'true') return false;
    if (nativeRow.getAttribute?.('data-ag-sb-covered') === 'true') return false;
    if (nativeRow.getAttribute?.('data-ag-sb-filtered-out') === 'true') return false;
    if (nativeRow.style && (nativeRow.style.display === 'none' || nativeRow.style.visibility === 'hidden')) return false;
    let anc = nativeRow.parentElement;
    for (let d = 0; d < 12 && anc; d += 1, anc = anc.parentElement) {
      if (anc.hidden === true) return false;
      if (anc.getAttribute?.('data-ag-sb-covered') === 'true') return false;
      if (anc.style && (anc.style.display === 'none' || anc.style.visibility === 'hidden')) return false;
    }
    if (typeof nativeRow.getBoundingClientRect === 'function') {
      try {
        const rect = nativeRow.getBoundingClientRect();
        if (!rect || Number(rect.height) <= 0 || Number(rect.width) <= 0) return false;
        const vh = Number(winObj?.innerHeight || 820);
        if (Number.isFinite(vh) && vh > 0 && (Number(rect.bottom) <= 0 || Number(rect.top) >= vh)) {
          return false;
        }
        const scroller = (typeof nativeRow.closest === 'function'
          ? nativeRow.closest('[data-sidebar-scroll-container="true"], [data-testid="conversation-list-sidebar"]')
          : null) || doc?.querySelector?.(SIDEBAR_LIST_SELECTOR);
        if (scroller && scroller !== nativeRow && typeof scroller.getBoundingClientRect === 'function') {
          const sRect = scroller.getBoundingClientRect();
          if (sRect && Number(sRect.height) > 0) {
            if (Number(rect.bottom) <= Number(sRect.top) + 2 || Number(rect.top) >= Number(sRect.bottom) - 2) {
              return false;
            }
          }
        }
      } catch { }
    }
    return true;
  }

  function looksLikeAgentService(cand) {
    if (!cand || typeof cand !== 'object') return false;
    return typeof cand.updateConversationAnnotations === 'function'
      || typeof cand.forkConversation === 'function'
      || typeof cand.archiveConversation === 'function'
      || typeof cand.deleteConversation === 'function'
      || typeof cand.deleteCascadeTrajectory === 'function'
      || typeof cand.markConversationUnread === 'function'
      || typeof cand.markConversationRead === 'function';
  }

  function looksLikeProjectManagementService(cand) {
    if (!cand || typeof cand !== 'object') return false;
    return typeof cand.pinProject === 'function'
      || typeof cand.unpinProject === 'function'
      || typeof cand.setProjectPinned === 'function'
      || typeof cand.toggleProjectPinned === 'function'
      || typeof cand.pinWorkspace === 'function'
      || typeof cand.unpinWorkspace === 'function';
  }

  function looksLikeStorageService(cand) {
    if (!cand || typeof cand !== 'object') return false;
    return typeof cand.updateItems === 'function'
      || typeof cand.setPinnedProjects === 'function'
      || typeof cand.setConversationUnread === 'function'
      || (typeof cand.getItem === 'function' && typeof cand.setItem === 'function');
  }

  function looksLikeSplitPaneController(cand) {
    if (typeof cand === 'function') return true;
    if (!cand || typeof cand !== 'object') return false;
    return typeof cand.splitRight === 'function'
      || typeof cand.splitDown === 'function'
      || typeof cand.splitPane === 'function'
      || typeof cand.openInSplit === 'function'
      || typeof cand.replaceWithNew === 'function'
      || typeof cand.removeFromSplit === 'function';
  }

  function resolveRecentHostServices(doc, winObj, extraOpts = null, hintRow = null) {
    const recentCtrl = getRecentControllerForDocument(doc);
    const ctrlOpts = recentCtrl?.getControllerOptions?.() || {};
    const mergedOpts = { ...ctrlOpts, ...(extraOpts || {}) };
    const hostActions = (typeof mergedOpts.getHostActions === 'function' ? mergedOpts.getHostActions() : null)
      || mergedOpts.hostActions
      || null;
    const injectedCtx = (typeof mergedOpts.getHostContext === 'function' ? mergedOpts.getHostContext() : null)
      || mergedOpts.hostContext
      || null;

    const statusCtx = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractHostSidebarContext === 'function')
      ? AGSidebarStatus.extractHostSidebarContext(doc)
      : null;

    let agentService = injectedCtx?.agentService || mergedOpts.agentService || null;
    let reduxStore = injectedCtx?.reduxStore || injectedCtx?.store || mergedOpts.reduxStore || statusCtx?.reduxStore || null;
    let router = injectedCtx?.router || mergedOpts.router || statusCtx?.router
      || (winObj?.__TSR_ROUTER__ && typeof winObj.__TSR_ROUTER__.navigate === 'function' ? winObj.__TSR_ROUTER__ : null);
    let projectManagementService = injectedCtx?.projectManagementService || mergedOpts.projectManagementService || null;
    let storageService = injectedCtx?.storageService || mergedOpts.storageService || null;
    let splitPane = injectedCtx?.splitPane || mergedOpts.splitPane || null;

    const absorbCandidateValue = (val) => {
      if (!val || (typeof val !== 'object' && typeof val !== 'function')) return;
      if (!agentService) {
        if (looksLikeAgentService(val)) agentService = val;
        else if (looksLikeAgentService(val.agentService)) agentService = val.agentService;
      }
      if (!reduxStore) {
        const stCand = val.reduxStore || val.store || (typeof val.getState === 'function' ? val : null);
        if (stCand && typeof stCand.getState === 'function') reduxStore = stCand;
      }
      if (!router) {
        const rtCand = val.router || (typeof val.navigate === 'function' ? val : null);
        if (rtCand && typeof rtCand.navigate === 'function') router = rtCand;
      }
      if (!projectManagementService) {
        if (looksLikeProjectManagementService(val.projectManagementService)) {
          projectManagementService = val.projectManagementService;
        } else if (looksLikeProjectManagementService(val) && !looksLikeAgentService(val)) {
          projectManagementService = val;
        }
      }
      if (!storageService) {
        if (looksLikeStorageService(val.storageService)) {
          storageService = val.storageService;
        }
      }
      if (!splitPane) {
        if (val.splitPane && looksLikeSplitPaneController(val.splitPane)) {
          splitPane = val.splitPane;
        } else if (
          typeof val === 'object'
          && (typeof val.splitRight === 'function' || typeof val.splitDown === 'function')
        ) {
          splitPane = val;
        }
      }
    };

    const getFiberFromDom = (el) => {
      if (!el || typeof el !== 'object') return null;
      try {
        const keys = Object.keys(el);
        for (let i = 0; i < keys.length; i += 1) {
          const k = keys[i];
          if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
            return el[k] || null;
          }
        }
      } catch { }
      return null;
    };

    const needScan = () => !(agentService && reduxStore && router && projectManagementService && storageService && splitPane);

    if (doc && needScan()) {
      const seedNodes = [
        hintRow,
        doc.querySelector?.(SIDEBAR_LIST_SELECTOR),
        doc.querySelector?.(NATIVE_ROW_SELECTOR),
        doc.querySelector?.('[data-testid="conversation-view"]'),
        doc.getElementById?.('root')?.firstElementChild,
        doc.body?.firstElementChild
      ].filter(Boolean);

      const visitedFibers = new Set();
      for (let s = 0; s < seedNodes.length && needScan(); s += 1) {
        let f = getFiberFromDom(seedNodes[s]);
        for (let depth = 0; depth < 360 && f && needScan(); depth += 1, f = f.return) {
          if (visitedFibers.has(f)) break;
          visitedFibers.add(f);
          const props = f.memoizedProps || f.pendingProps;
          if (props && typeof props === 'object') {
            if (props.value !== undefined) absorbCandidateValue(props.value);
            absorbCandidateValue(props);
          }
        }
      }

      if (needScan()) {
        const rootHost = doc.getElementById?.('root') || doc.body;
        if (rootHost && typeof rootHost === 'object') {
          try {
            const cKey = Object.keys(rootHost).find((k) => k.startsWith('__reactContainer'));
            const rootFiber = cKey ? rootHost[cKey] : null;
            if (rootFiber) {
              const queue = [rootFiber];
              let count = 0;
              while (queue.length > 0 && count < 220 && needScan()) {
                const node = queue.shift();
                count += 1;
                if (!node) continue;
                const props = node.memoizedProps || node.pendingProps;
                if (props && typeof props === 'object') {
                  if (props.value !== undefined) absorbCandidateValue(props.value);
                  absorbCandidateValue(props);
                }
                if (node.child) queue.push(node.child);
                if (node.sibling) queue.push(node.sibling);
              }
            }
          } catch { }
        }
      }
    }

    if (!storageService && winObj?.nativeStorage && looksLikeStorageService(winObj.nativeStorage)) {
      storageService = winObj.nativeStorage;
    }

    return {
      hostActions,
      statusCtx,
      agentService,
      reduxStore,
      router,
      projectManagementService,
      storageService,
      splitPane
    };
  }

  function parseRoutePanesSnapshot(winObj, router = null) {
    let pathname = '';
    let search = '';
    try {
      const routers = [];
      if (router && typeof router === 'object') routers.push(router);
      if (winObj?.__TSR_ROUTER__ && typeof winObj.__TSR_ROUTER__ === 'object' && winObj.__TSR_ROUTER__ !== router) {
        routers.push(winObj.__TSR_ROUTER__);
      }
      for (const r of routers) {
        const st = r.state && typeof r.state === 'object' ? r.state : null;
        const loc = r.pendingBuiltLocation || st?.pendingBuiltLocation || st?.pendingLocation || st?.location || st?.resolvedLocation;
        if (loc && typeof loc.pathname === 'string' && loc.pathname) {
          pathname = loc.pathname;
          if (typeof loc.searchStr === 'string') search = loc.searchStr;
          else if (loc.search && typeof loc.search === 'object') {
            const sp = new URLSearchParams();
            for (const [k, v] of Object.entries(loc.search)) {
              if (v !== undefined && v !== null) sp.set(k, String(v));
            }
            const qs = sp.toString();
            search = qs ? `?${qs}` : '';
          }
          break;
        }
      }
    } catch { }
    if (!pathname) pathname = String(winObj?.location?.pathname || '');
    if (!search) search = String(winObj?.location?.search || '');
    const m = pathname.match(/\/c\/([^/?#]+)/i);
    let panes = [];
    if (m && m[1]) {
      const rawSeg = m[1];
      if (rawSeg.includes('+')) {
        panes = rawSeg.split('+').map((p) => {
          try { return decodeURIComponent(p).trim(); } catch { return p.trim(); }
        }).filter(Boolean);
      } else {
        let dec = rawSeg;
        try { dec = decodeURIComponent(rawSeg); } catch { }
        panes = dec.includes('+')
          ? dec.split('+').map((p) => p.trim()).filter(Boolean)
          : [dec.trim()].filter(Boolean);
      }
    }
    let focused = '';
    if (search) {
      try {
        const sp = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
        focused = String(sp.get('focused') || '').trim();
        if (focused.startsWith('"') && focused.endsWith('"')) {
          focused = JSON.parse(focused);
        }
      } catch { }
    }
    return { pathname, search, panes, focused };
  }

  function resolveRecentSessionFullMeta(sessionId, row, doc, winObj, services = null) {
    const cleanId = String(sessionId || '').trim();
    const normId = normalizeSessionIdKey(cleanId);
    const svc = services || resolveRecentHostServices(doc, winObj, null, row);
    const optState = getDocOptimisticState(doc);
    const recentCtrl = getRecentControllerForDocument(doc);
    const cachedItem = recentCtrl?.getRenderedItemMeta?.(cleanId) || null;
    const statusMeta = svc.statusCtx?.metaById?.get?.(normId) || null;

    let summaryRec = null;
    let storeState = null;
    if (svc.reduxStore && typeof svc.reduxStore.getState === 'function') {
      try {
        storeState = svc.reduxStore.getState();
        const summaries = storeState?.trajectorySummaries?.summaries;
        if (summaries && typeof summaries === 'object') {
          summaryRec = summaries[cleanId] || summaries[normId] || null;
          if (!summaryRec) {
            for (const [k, v] of Object.entries(summaries)) {
              if (normalizeSessionIdKey(k) === normId) {
                summaryRec = v;
                break;
              }
            }
          }
        }
      } catch { }
    }

    const rowTitleEl = row?.querySelector?.('[data-testid="conversation-title"], span.truncate, .truncate');
    const domTitle = String(rowTitleEl?.textContent || '').trim();
    const title = optState.titles.get(normId)
      || domTitle
      || String(summaryRec?.annotations?.title || summaryRec?.summary || '').trim()
      || cachedItem?.title
      || statusMeta?.title
      || svc.statusCtx?.titleById?.get?.(normId)
      || cleanId.slice(0, 8);

    let pinned;
    if (optState.pinned.has(normId)) {
      pinned = Boolean(optState.pinned.get(normId));
    } else if (summaryRec && (typeof summaryRec.annotations?.pinned === 'boolean' || typeof summaryRec.pinned === 'boolean')) {
      pinned = Boolean(summaryRec.annotations?.pinned ?? summaryRec.pinned);
    } else if (row?.getAttribute?.('data-pinned') === 'true' || row?.getAttribute?.('data-pinned') === 'false') {
      pinned = row.getAttribute('data-pinned') === 'true';
    } else {
      pinned = Boolean(cachedItem?.pinned ?? statusMeta?.pinned);
    }

    const rowGroupEl = row?.querySelector?.('[data-testid="ag-sidebar-recent-group"]');
    const domGroup = String(rowGroupEl?.textContent || '').trim();
    const wsList = extractWorkspaceUrisListSafe([
      cachedItem?.workspaceUris,
      cachedItem?.workspaceUri,
      statusMeta?.workspaceUris,
      statusMeta?.workspaceUri,
      summaryRec?.workspaces,
      summaryRec?.workspaceUris,
      summaryRec?.workspace_uris,
      summaryRec?.workspaceUri,
      summaryRec?.workspacePath
    ]);
    const workspaceUri = wsList[0] || '';
    const workspaceName = extractDisplayProjectNameFromUri(workspaceUri);
    const projectId = String(
      cachedItem?.groupId
      || statusMeta?.groupId
      || summaryRec?.projectId
      || summaryRec?.annotations?.projectId
      || ''
    ).trim();
    const projectName = resolveEffectiveGroupLabel(
      domGroup
        || cachedItem?.groupLabel
        || statusMeta?.groupLabel
        || svc.statusCtx?.groupLabelById?.get?.(normId)
        || summaryRec?.projectName
        || summaryRec?.annotations?.projectName
        || '',
      workspaceUri
    );
    const hasProject = Boolean(projectName || workspaceUri || projectId);
    const projectKey = normalizeWorkspaceKey(workspaceUri) || projectId.toLowerCase() || projectName.toLowerCase();

    let projectPinned = false;
    if (projectKey && optState.projectPinned.has(projectKey)) {
      projectPinned = Boolean(optState.projectPinned.get(projectKey));
    } else if (svc.projectManagementService && typeof svc.projectManagementService.isProjectPinned === 'function') {
      try {
        projectPinned = Boolean(svc.projectManagementService.isProjectPinned(projectId || workspaceUri || projectName));
      } catch { }
    } else if (storeState) {
      const pinnedProjList = storeState.workspace?.pinnedProjects
        || storeState.workspace?.pinnedWorkspaceUris
        || storeState.projects?.pinnedIds
        || null;
      if (Array.isArray(pinnedProjList) && projectKey) {
        projectPinned = pinnedProjList.some((x) => {
          const s = String(x || '').trim();
          return s && (normalizeWorkspaceKey(s) === projectKey || s.toLowerCase() === projectKey);
        });
      }
    }

    let unread = false;
    if (optState.unread.has(normId)) {
      unread = Boolean(optState.unread.get(normId));
    } else if (row?.getAttribute?.('data-unread') === 'true' || row?.getAttribute?.('data-unread') === 'false') {
      unread = row.getAttribute('data-unread') === 'true';
    } else if (summaryRec) {
      if (typeof summaryRec.annotations?.unread === 'boolean') unread = summaryRec.annotations.unread;
      else if (typeof summaryRec.annotations?.isUnread === 'boolean') unread = summaryRec.annotations.isUnread;
      else if (typeof summaryRec.unread === 'boolean') unread = summaryRec.unread;
      else if (typeof summaryRec.isUnread === 'boolean') unread = summaryRec.isUnread;
    }

    const routeSnap = parseRoutePanesSnapshot(winObj, svc.router);
    const inSplitView = routeSnap.panes.length > 1;
    const targetInSplit = inSplitView && routeSnap.panes.some((p) => normalizeSessionIdKey(p) === normId);

    return {
      cascadeId: cleanId,
      normId,
      title,
      pinned,
      hasProject,
      projectId,
      projectName,
      projectKey,
      workspaceUri,
      workspaceName,
      projectPinned,
      unread,
      routeSnap,
      inSplitView,
      targetInSplit
    };
  }

  function applyOptimisticReduxAnnotation(reduxStore, cascadeId, patch) {
    if (!reduxStore || !cascadeId || !patch || typeof patch !== 'object') return;
    const normId = normalizeSessionIdKey(cascadeId);
    try {
      if (typeof reduxStore.getState === 'function') {
        const st = reduxStore.getState();
        const summaries = st?.trajectorySummaries?.summaries;
        if (summaries && typeof summaries === 'object') {
          let targetKey = Object.prototype.hasOwnProperty.call(summaries, cascadeId) ? cascadeId : '';
          if (!targetKey) {
            for (const k of Object.keys(summaries)) {
              if (normalizeSessionIdKey(k) === normId) {
                targetKey = k;
                break;
              }
            }
          }
          const rec = targetKey ? summaries[targetKey] : null;
          if (rec && typeof rec === 'object' && !Object.isFrozen(rec)) {
            if (typeof patch.title === 'string' && !rec.annotations) {
              rec.summary = patch.title;
            }
            const baseAnn = (rec.annotations && typeof rec.annotations === 'object') ? rec.annotations : {};
            if (!Object.isFrozen(baseAnn) && rec.annotations) {
              Object.assign(baseAnn, patch);
            } else {
              rec.annotations = { ...baseAnn, ...patch };
            }
          }
        }
      }
    } catch { }
    if (typeof reduxStore.dispatch === 'function') {
      try {
        reduxStore.dispatch({
          type: 'trajectorySummaries/updateAnnotations',
          payload: { cascadeId, annotations: { ...patch } }
        });
      } catch { }
    }
  }

  function syncValueToNativeRenameInput(nativeInput, nextTitle, commit = true) {
    if (!nativeInput || typeof nativeInput !== 'object') return false;
    try {
      const view = nativeInput.ownerDocument?.defaultView || null;
      const proto = view?.HTMLInputElement?.prototype || (typeof HTMLInputElement !== 'undefined' ? HTMLInputElement.prototype : null);
      const desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
      if (desc && typeof desc.set === 'function') {
        desc.set.call(nativeInput, nextTitle);
      } else {
        nativeInput.value = nextTitle;
      }
    } catch {
      try { nativeInput.value = nextTitle; } catch { }
    }
    const fireEvt = (type, extra = {}) => {
      try {
        const view = nativeInput.ownerDocument?.defaultView || null;
        if (type === 'keydown') {
          const KeyCtor = view?.KeyboardEvent || (typeof KeyboardEvent === 'function' ? KeyboardEvent : null);
          const ev = KeyCtor ? new KeyCtor('keydown', { bubbles: true, cancelable: true, ...extra }) : { type: 'keydown', bubbles: true, cancelable: true, ...extra };
          nativeInput.dispatchEvent?.(ev);
        } else {
          const EvCtor = view?.Event || (typeof Event === 'function' ? Event : null);
          const ev = EvCtor ? new EvCtor(type, { bubbles: true, cancelable: true }) : { type, bubbles: true, cancelable: true };
          nativeInput.dispatchEvent?.(ev);
        }
      } catch { }
    };
    if (commit) {
      fireEvt('input');
      fireEvt('change');
      fireEvt('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
      try { nativeInput.blur?.(); } catch { }
    } else {
      fireEvt('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
      try { nativeInput.blur?.(); } catch { }
    }
    return true;
  }

  function startInlineRenameForRecentRow(recentRow, sessionId, opts = {}) {
    if (!recentRow || recentRow.isConnected === false) return null;
    const existingInput = recentRow.querySelector?.('input[data-testid="ag-sbr-rename-input"]');
    if (existingInput) {
      try { existingInput.focus?.(); existingInput.select?.(); } catch { }
      return existingInput;
    }
    const doc = opts.document || recentRow.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return null;
    const winObj = opts.window || doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const services = opts.services || resolveRecentHostServices(doc, winObj, opts, recentRow);
    const meta = resolveRecentSessionFullMeta(sessionId, recentRow, doc, winObj, services);
    const originalTitle = String(opts.initialTitle ?? meta.title ?? '').trim();

    const titleNode = recentRow.querySelector?.('[data-testid="conversation-title"]')
      || recentRow.querySelector?.('.ag-sbr-title');
    const hostParent = titleNode?.parentElement || recentRow.querySelector?.('.ag-sbr-row-left') || recentRow;

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'ag-sbr-rename-input';
    input.setAttribute('data-testid', 'ag-sbr-rename-input');
    input.setAttribute('data-cascade-id', meta.cascadeId);
    input.value = originalTitle;
    if (input.style) {
      input.style.outline = 'none';
      input.style.boxShadow = 'none';
    }
    markPluginOwned(input);

    recentRow.setAttribute('data-renaming', 'true');
    if (titleNode) {
      titleNode.hidden = true;
      if (titleNode.style) titleNode.style.display = 'none';
      hostParent.insertBefore(input, titleNode);
    } else {
      hostParent.appendChild(input);
    }

    let settled = false;
    const cleanup = () => {
      recentRow.removeAttribute?.('data-renaming');
      if (titleNode) {
        titleNode.hidden = false;
        if (titleNode.style) titleNode.style.display = '';
      }
      try { input.remove(); } catch { }
    };

    const finishRename = (shouldCommit) => {
      if (settled) return;
      settled = true;
      const nextTitle = String(input.value || '').trim();
      const liveNativeRow = opts.nativeRow || findMountedNativeSidebarRow(doc, meta.cascadeId, recentRow);
      const liveNativeInput = opts.nativeInput || liveNativeRow?.querySelector?.('input') || null;
      cleanup();

      if (!shouldCommit || !nextTitle || nextTitle === originalTitle) {
        if (liveNativeInput) {
          syncValueToNativeRenameInput(liveNativeInput, originalTitle, false);
        }
        const recentCtrl = getRecentControllerForDocument(doc);
        recentCtrl?.notifyInlineRenameFinished?.();
        return;
      }

      const optState = getDocOptimisticState(doc);
      optState.titles.set(meta.normId, nextTitle);
      if (titleNode) titleNode.textContent = nextTitle;
      recentRow.title = meta.projectName ? `${nextTitle} \u00b7 ${meta.projectName}` : nextTitle;

      if (liveNativeInput) {
        syncValueToNativeRenameInput(liveNativeInput, nextTitle, true);
      }
      if (liveNativeRow) {
        const nativeTitleEl = liveNativeRow.querySelector?.('[data-testid="conversation-title"], span.truncate, .truncate');
        if (nativeTitleEl && nativeTitleEl !== liveNativeInput) {
          nativeTitleEl.textContent = nextTitle;
        }
      }

      if (typeof services.hostActions?.rename === 'function') {
        try {
          void services.hostActions.rename({ cascadeId: meta.cascadeId, title: nextTitle, previousTitle: originalTitle });
        } catch { }
      }
      if (typeof services.agentService?.updateConversationAnnotations === 'function') {
        try {
          void services.agentService.updateConversationAnnotations({
            cascadeId: meta.cascadeId,
            annotations: { title: nextTitle }
          });
        } catch { }
      }
      applyOptimisticReduxAnnotation(services.reduxStore, meta.cascadeId, { title: nextTitle });
      if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.invalidateHostSidebarContextCache === 'function') {
        AGSidebarStatus.invalidateHostSidebarContextCache(doc);
      }
      const recentCtrl = getRecentControllerForDocument(doc);
      recentCtrl?.notifyInlineRenameFinished?.();
    };

    const stopBubble = (ev) => { ev?.stopPropagation?.(); };
    input.addEventListener('click', stopBubble);
    input.addEventListener('mousedown', stopBubble);
    input.addEventListener('pointerdown', stopBubble);
    input.addEventListener('contextmenu', stopBubble);
    input.addEventListener('keydown', (ev) => {
      if (!ev || ev.isComposing || ev.keyCode === 229) return;
      ev.stopPropagation?.();
      if (ev.key === 'Enter') {
        ev.preventDefault?.();
        finishRename(true);
      } else if (ev.key === 'Escape') {
        ev.preventDefault?.();
        finishRename(false);
      }
    });
    input.addEventListener('blur', () => {
      finishRename(true);
    });

    try {
      input.focus?.({ preventScroll: true });
    } catch {
      try { input.focus?.(); } catch { }
    }
    try { input.select?.(); } catch { }
    return input;
  }

  function disarmNativeRenameBridge(doc) {
    if (!doc || typeof doc !== 'object') return;
    const prev = activeRenameBridgesByDoc.get(doc);
    if (prev && typeof prev.cleanup === 'function') {
      activeRenameBridgesByDoc.delete(doc);
      try { prev.cleanup(); } catch { }
    }
  }

  function armNativeRenameBridge(recentRow, nativeRow, sessionId, opts = {}) {
    const doc = opts.document || recentRow?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || !recentRow || !nativeRow) return null;
    const winObj = opts.window || doc.defaultView || (typeof window !== 'undefined' ? window : null);
    disarmNativeRenameBridge(doc);

    let bridged = false;
    let timerId = null;
    let observer = null;

    const triggerBridgeIfNeeded = (detectedInput = null) => {
      if (bridged) return true;
      const nativeInput = detectedInput || nativeRow.querySelector?.('input') || null;
      if (!nativeInput) return false;
      if (isNativeRowVisibleInViewport(nativeRow, doc, winObj)) {
        disarmNativeRenameBridge(doc);
        return false;
      }
      bridged = true;
      disarmNativeRenameBridge(doc);
      startInlineRenameForRecentRow(recentRow, sessionId, {
        ...opts,
        document: doc,
        window: winObj,
        nativeRow,
        nativeInput
      });
      return true;
    };

    const onFocusIn = (ev) => {
      const tgt = ev?.target;
      if (tgt && tgt.tagName === 'INPUT' && nativeRow.contains?.(tgt)) {
        triggerBridgeIfNeeded(tgt);
      }
    };

    const MO = winObj?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
    if (MO) {
      try {
        observer = new MO(() => {
          triggerBridgeIfNeeded();
        });
        observer.observe(nativeRow, { childList: true, subtree: true });
      } catch {
        observer = null;
      }
    }
    try { doc.addEventListener?.('focusin', onFocusIn, true); } catch { }

    const setT = winObj?.setTimeout ? winObj.setTimeout.bind(winObj) : setTimeout;
    const clearT = winObj?.clearTimeout ? winObj.clearTimeout.bind(winObj) : clearTimeout;
    timerId = setT(() => {
      disarmNativeRenameBridge(doc);
    }, 15000);
    timerId?.unref?.();

    const cleanup = () => {
      if (observer) {
        try { observer.disconnect(); } catch { }
        observer = null;
      }
      try { doc.removeEventListener?.('focusin', onFocusIn, true); } catch { }
      if (timerId !== null) {
        try { clearT(timerId); } catch { }
        timerId = null;
      }
    };

    const handle = { cleanup, checkNow: () => triggerBridgeIfNeeded() };
    activeRenameBridgesByDoc.set(doc, handle);
    return handle;
  }

  async function copyPlainTextSafe(text, doc, winObj, services = null) {
    const val = String(text ?? '');
    if (typeof services?.hostActions?.copyText === 'function') {
      try {
        await services.hostActions.copyText(val);
        return true;
      } catch { }
    }
    try {
      if (winObj?.navigator?.clipboard && typeof winObj.navigator.clipboard.writeText === 'function') {
        await winObj.navigator.clipboard.writeText(val);
        return true;
      }
    } catch { }
    if (doc && typeof doc.createElement === 'function') {
      try {
        const ta = doc.createElement('textarea');
        ta.value = val;
        if (ta.style) {
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
        }
        (doc.body || doc.documentElement)?.appendChild?.(ta);
        ta.select?.();
        const ok = doc.execCommand?.('copy');
        ta.remove?.();
        if (ok) return true;
      } catch { }
    }
    return false;
  }

  function navigateHostRoute(winObj, router, pathname, focusedId = '') {
    const cleanPath = String(pathname || '/');
    const segMatch = cleanPath.match(/^\/c\/([^/?#]+)$/i);
    const cascadeParam = segMatch ? decodeURIComponent(segMatch[1]) : '';
    const fullUrl = focusedId
      ? `${cleanPath}?focused=${encodeURIComponent(focusedId)}`
      : cleanPath;

    const applyHistoryFallback = () => {
      try {
        if (winObj?.history && typeof winObj.history.pushState === 'function') {
          winObj.history.pushState({}, '', fullUrl);
          if (winObj.location && typeof winObj.location === 'object') {
            try {
              if (winObj.location.pathname !== cleanPath) winObj.location.pathname = cleanPath;
              const nextSearch = focusedId ? `?focused=${encodeURIComponent(focusedId)}` : '';
              if (winObj.location.search !== nextSearch) winObj.location.search = nextSearch;
            } catch { }
          }
          if (typeof winObj.dispatchEvent === 'function') {
            const EvCtor = winObj.PopStateEvent || (typeof PopStateEvent === 'function' ? PopStateEvent : (winObj.Event || (typeof Event === 'function' ? Event : null)));
            if (EvCtor) winObj.dispatchEvent(new EvCtor('popstate'));
          }
          return true;
        }
      } catch { }
      return false;
    };

    if (router && typeof router.navigate === 'function' && cascadeParam) {
      try {
        const navOpts = focusedId
          ? {
            to: '/c/$cascadeId',
            params: { cascadeId: cascadeParam },
            search: (prev) => {
              const next = (prev && typeof prev === 'object') ? { ...prev } : {};
              next.focused = focusedId;
              return next;
            }
          }
          : {
            to: '/c/$cascadeId',
            params: { cascadeId: cascadeParam },
            search: (prev) => {
              if (!prev || typeof prev !== 'object') return {};
              const next = { ...prev };
              delete next.focused;
              return next;
            }
          };
        const ret = router.navigate(navOpts);
        if (ret && typeof ret.then === 'function') {
          ret.catch(() => { applyHistoryFallback(); });
        }
        return true;
      } catch { }
    }
    return applyHistoryFallback();
  }

  async function executeRecentHostNativeAction(actionKey, targetInfo = {}, opts = {}) {
    const doc = opts.document || targetInfo.row?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const winObj = opts.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const row = targetInfo.row || null;
    const services = opts.services || resolveRecentHostServices(doc, winObj, opts, row);
    const meta = resolveRecentSessionFullMeta(targetInfo.sessionId, row, doc, winObj, services);
    const cascadeId = meta.cascadeId;
    if (!cascadeId) return { ok: false, reason: 'missing_session_id' };

    const optState = getDocOptimisticState(doc);
    const recentCtrl = getRecentControllerForDocument(doc);
    const nativeRow = findMountedNativeSidebarRow(doc, cascadeId, row);

    if (actionKey === 'rename' || actionKey === 'ag_recent_rename') {
      const input = startInlineRenameForRecentRow(row, cascadeId, {
        ...opts,
        document: doc,
        window: winObj,
        services,
        initialTitle: meta.title
      });
      return { ok: Boolean(input), action: 'rename' };
    }

    if (actionKey === 'pin-conv' || actionKey === 'ag_recent_pin_conv') {
      const nextPinned = !meta.pinned;
      optState.pinned.set(meta.normId, nextPinned);
      if (row) row.setAttribute?.('data-pinned', nextPinned ? 'true' : 'false');
      if (nativeRow) nativeRow.setAttribute?.('data-pinned', nextPinned ? 'true' : 'false');
      let invoked = false;
      if (typeof services.hostActions?.pinConversation === 'function') {
        await services.hostActions.pinConversation({ cascadeId, pinned: nextPinned });
        invoked = true;
      } else if (typeof services.hostActions?.togglePin === 'function') {
        await services.hostActions.togglePin({ cascadeId, pinned: nextPinned });
        invoked = true;
      }
      if (typeof services.agentService?.updateConversationAnnotations === 'function') {
        await services.agentService.updateConversationAnnotations({
          cascadeId,
          annotations: { pinned: nextPinned }
        });
        invoked = true;
      } else if (!invoked && nativeRow && typeof AGSidebarQuickPin !== 'undefined' && typeof AGSidebarQuickPin.invokeNativePinAction === 'function') {
        AGSidebarQuickPin.invokeNativePinAction(nativeRow, doc);
        invoked = true;
      }
      applyOptimisticReduxAnnotation(services.reduxStore, cascadeId, { pinned: nextPinned });
      if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.invalidateHostSidebarContextCache === 'function') {
        AGSidebarStatus.invalidateHostSidebarContextCache(doc);
      }
      recentCtrl?.refresh?.();
      return { ok: true, action: 'pin-conv', pinned: nextPinned, invoked };
    }

    if (actionKey === 'pin-project' || actionKey === 'ag_recent_pin_project') {
      const nextProjectPinned = !meta.projectPinned;
      if (meta.projectKey) {
        optState.projectPinned.set(meta.projectKey, nextProjectPinned);
      }
      const payload = {
        cascadeId,
        projectId: meta.projectId,
        workspaceUri: meta.workspaceUri,
        projectName: meta.projectName,
        pinned: nextProjectPinned
      };
      if (typeof services.hostActions?.pinProject === 'function') {
        await services.hostActions.pinProject(payload);
      }
      const pms = services.projectManagementService;
      if (pms) {
        if (nextProjectPinned && typeof pms.pinProject === 'function') {
          await pms.pinProject(meta.projectId || meta.workspaceUri || payload);
        } else if (!nextProjectPinned && typeof pms.unpinProject === 'function') {
          await pms.unpinProject(meta.projectId || meta.workspaceUri || payload);
        } else if (typeof pms.setProjectPinned === 'function') {
          await pms.setProjectPinned(payload);
        } else if (typeof pms.toggleProjectPinned === 'function') {
          await pms.toggleProjectPinned(meta.projectId || meta.workspaceUri || payload);
        } else if (nextProjectPinned && typeof pms.pinWorkspace === 'function') {
          await pms.pinWorkspace(meta.workspaceUri || meta.projectId);
        } else if (!nextProjectPinned && typeof pms.unpinWorkspace === 'function') {
          await pms.unpinWorkspace(meta.workspaceUri || meta.projectId);
        }
      }
      if (services.storageService) {
        if (typeof services.storageService.setProjectPinned === 'function') {
          try { await services.storageService.setProjectPinned(payload); } catch { }
        } else if (typeof services.storageService.updateItems === 'function' && meta.projectKey) {
          try { await services.storageService.updateItems({ [`pinnedProject:${meta.projectKey}`]: nextProjectPinned }); } catch { }
        }
      }
      if (services.reduxStore && typeof services.reduxStore.dispatch === 'function') {
        try {
          services.reduxStore.dispatch({
            type: nextProjectPinned ? 'workspace/pinProject' : 'workspace/unpinProject',
            payload
          });
        } catch { }
      }
      return { ok: true, action: 'pin-project', pinned: nextProjectPinned };
    }

    if (actionKey === 'toggle-unread' || actionKey === 'ag_recent_toggle_unread') {
      const nextUnread = !meta.unread;
      optState.unread.set(meta.normId, nextUnread);
      if (row) row.setAttribute?.('data-unread', nextUnread ? 'true' : 'false');
      if (nativeRow) nativeRow.setAttribute?.('data-unread', nextUnread ? 'true' : 'false');
      if (typeof services.hostActions?.markUnread === 'function') {
        await services.hostActions.markUnread({ cascadeId, unread: nextUnread });
      } else if (typeof services.hostActions?.toggleUnread === 'function') {
        await services.hostActions.toggleUnread({ cascadeId, unread: nextUnread });
      }
      if (nextUnread && typeof services.agentService?.markConversationUnread === 'function') {
        await services.agentService.markConversationUnread({ cascadeId });
      } else if (!nextUnread && typeof services.agentService?.markConversationRead === 'function') {
        await services.agentService.markConversationRead({ cascadeId });
      } else if (typeof services.agentService?.updateConversationAnnotations === 'function') {
        await services.agentService.updateConversationAnnotations({
          cascadeId,
          annotations: { unread: nextUnread }
        });
      }
      if (services.storageService && typeof services.storageService.setConversationUnread === 'function') {
        try { await services.storageService.setConversationUnread(cascadeId, nextUnread); } catch { }
      }
      applyOptimisticReduxAnnotation(services.reduxStore, cascadeId, { unread: nextUnread });
      recentCtrl?.refresh?.();
      return { ok: true, action: 'toggle-unread', unread: nextUnread };
    }

    if (actionKey === 'copy-name' || actionKey === 'ag_recent_copy_name') {
      const copied = await copyPlainTextSafe(meta.title, doc, winObj, services);
      return { ok: copied, action: 'copy-name', text: meta.title };
    }

    if (actionKey === 'copy-id' || actionKey === 'ag_recent_copy_id') {
      const copied = await copyPlainTextSafe(cascadeId, doc, winObj, services);
      return { ok: copied, action: 'copy-id', text: cascadeId };
    }

    if (actionKey === 'copy-project' || actionKey === 'ag_recent_copy_project') {
      const text = meta.projectName || meta.workspaceName || '';
      if (!text) return { ok: false, action: 'copy-project', text: '' };
      const copied = await copyPlainTextSafe(text, doc, winObj, services);
      return { ok: copied, action: 'copy-project', text };
    }

    if (actionKey === 'copy-workspace' || actionKey === 'ag_recent_copy_workspace') {
      const text = meta.workspaceName || meta.projectName || '';
      if (!text) return { ok: false, action: 'copy-workspace', text: '' };
      const copied = await copyPlainTextSafe(text, doc, winObj, services);
      return { ok: copied, action: 'copy-workspace', text };
    }

    if (actionKey === 'fork' || actionKey === 'ag_recent_fork') {
      let forkRes = null;
      if (typeof services.hostActions?.forkConversation === 'function') {
        forkRes = await services.hostActions.forkConversation({ sourceCascadeId: cascadeId, cascadeId });
      } else if (typeof services.hostActions?.fork === 'function') {
        forkRes = await services.hostActions.fork({ sourceCascadeId: cascadeId, cascadeId });
      }
      if (!forkRes && typeof services.agentService?.forkConversation === 'function') {
        const reqPayload = {
          sourceCascadeId: cascadeId,
          targetForkWorkspace: 1
        };
        if (typeof services.agentService.getCascadeTrajectory === 'function') {
          try {
            const traj = await services.agentService.getCascadeTrajectory({ cascadeId });
            const steps = traj?.trajectory?.steps;
            if (Array.isArray(steps) && steps.length > 0) {
              const lastStep = steps[steps.length - 1];
              const rawIdx = lastStep?.metadata?.sourceTrajectoryStepInfo?.stepIndex
                ?? lastStep?.metadata?.index
                ?? lastStep?.stepIndex
                ?? (steps.length - 1);
              if (Number.isInteger(Number(rawIdx)) && Number(rawIdx) >= 0) {
                reqPayload.forkAtStepIndex = Number(rawIdx);
              }
            }
          } catch { }
        }
        forkRes = await services.agentService.forkConversation(reqPayload);
      }
      const newCascadeId = String(forkRes?.newCascadeId || forkRes?.cascadeId || '').trim();
      if (newCascadeId) {
        navigateHostRoute(winObj, services.router, `/c/${encodeURIComponent(newCascadeId)}`);
      }
      return { ok: Boolean(forkRes || newCascadeId), action: 'fork', newCascadeId };
    }

    if (
      actionKey === 'split-right' || actionKey === 'ag_recent_split_right'
      || actionKey === 'split-down' || actionKey === 'ag_recent_split_down'
    ) {
      const isDown = actionKey === 'split-down' || actionKey === 'ag_recent_split_down';
      const direction = isDown ? 'vertical' : 'horizontal';
      const dirAlias = isDown ? 'down' : 'right';

      if (isDown && typeof services.hostActions?.splitDown === 'function') {
        await services.hostActions.splitDown({ cascadeId, direction });
      } else if (!isDown && typeof services.hostActions?.splitRight === 'function') {
        await services.hostActions.splitRight({ cascadeId, direction });
      } else if (typeof services.hostActions?.splitPane === 'function') {
        await services.hostActions.splitPane({ cascadeId, direction, splitDirection: dirAlias });
      }

      let handledByHostSplit = false;
      if (services.splitPane) {
        try {
          if (isDown && typeof services.splitPane.splitDown === 'function') {
            await services.splitPane.splitDown(cascadeId);
            handledByHostSplit = true;
          } else if (!isDown && typeof services.splitPane.splitRight === 'function') {
            await services.splitPane.splitRight(cascadeId);
            handledByHostSplit = true;
          } else if (typeof services.splitPane.splitPane === 'function') {
            await services.splitPane.splitPane(cascadeId, dirAlias);
            handledByHostSplit = true;
          } else if (typeof services.splitPane.openInSplit === 'function') {
            await services.splitPane.openInSplit(cascadeId, { direction, split: dirAlias });
            handledByHostSplit = true;
          } else if (typeof services.splitPane === 'function') {
            await services.splitPane(cascadeId, dirAlias);
            handledByHostSplit = true;
          }
        } catch { }
      }

      if (!handledByHostSplit) {
        const routeSnap = meta.routeSnap;
        let activeBaseId = '';
        if (routeSnap.panes.length > 0) {
          const focusedMatch = routeSnap.focused
            ? routeSnap.panes.find((p) => normalizeSessionIdKey(p) === normalizeSessionIdKey(routeSnap.focused))
            : '';
          const candidateBase = focusedMatch || routeSnap.panes[0];
          if (normalizeSessionIdKey(candidateBase) !== meta.normId) {
            activeBaseId = candidateBase;
          } else if (routeSnap.panes.length > 1) {
            activeBaseId = routeSnap.panes.find((p) => normalizeSessionIdKey(p) !== meta.normId) || candidateBase;
          } else {
            activeBaseId = candidateBase;
          }
        } else if (services.reduxStore && typeof services.reduxStore.getState === 'function') {
          try {
            const st = services.reduxStore.getState();
            activeBaseId = String(
              st?.activeCascadeId
              || st?.currentCascadeId
              || st?.activeConversationId
              || st?.cascade?.activeCascadeId
              || ''
            ).trim();
          } catch { }
        }
        const firstPane = activeBaseId && normalizeSessionIdKey(activeBaseId) !== meta.normId
          ? activeBaseId
          : '_new';
        const nextPanes = [firstPane, cascadeId];
        if (services.reduxStore && typeof services.reduxStore.dispatch === 'function') {
          try {
            services.reduxStore.dispatch({
              type: 'multiConvoLayout/setLayout',
              payload: {
                direction,
                orientation: direction,
                splitDirection: dirAlias,
                panes: nextPanes,
                focusedCascadeId: cascadeId
              }
            });
          } catch { }
        }
        const compositePath = `/c/${encodeURIComponent(nextPanes[0])}+${encodeURIComponent(nextPanes[1])}`;
        navigateHostRoute(winObj, services.router, compositePath, cascadeId);
      }
      return { ok: true, action: isDown ? 'split-down' : 'split-right', direction };
    }

    if (actionKey === 'split-replace-new' || actionKey === 'ag_recent_split_replace_new') {
      if (typeof services.hostActions?.replaceWithNew === 'function') {
        await services.hostActions.replaceWithNew({ cascadeId });
      }
      let handled = false;
      if (services.splitPane && typeof services.splitPane.replaceWithNew === 'function') {
        try {
          await services.splitPane.replaceWithNew(cascadeId);
          handled = true;
        } catch { }
      }
      if (!handled) {
        const panes = meta.routeSnap.panes;
        if (panes.length > 1 && panes.some((p) => normalizeSessionIdKey(p) === meta.normId)) {
          const nextPanes = panes.map((p) => (normalizeSessionIdKey(p) === meta.normId ? '_new' : p));
          if (services.reduxStore && typeof services.reduxStore.dispatch === 'function') {
            try {
              services.reduxStore.dispatch({
                type: 'multiConvoLayout/setLayout',
                payload: { panes: nextPanes, focusedCascadeId: '_new' }
              });
            } catch { }
          }
          const compositePath = `/c/${nextPanes.map((p) => encodeURIComponent(p)).join('+')}`;
          navigateHostRoute(winObj, services.router, compositePath, '_new');
        } else {
          navigateHostRoute(winObj, services.router, '/c/_new');
        }
      }
      return { ok: true, action: 'split-replace-new' };
    }

    if (actionKey === 'split-remove' || actionKey === 'ag_recent_split_remove') {
      if (typeof services.hostActions?.removeFromSplit === 'function') {
        await services.hostActions.removeFromSplit({ cascadeId });
      }
      let handled = false;
      if (services.splitPane && typeof services.splitPane.removeFromSplit === 'function') {
        try {
          await services.splitPane.removeFromSplit(cascadeId);
          handled = true;
        } catch { }
      }
      if (!handled) {
        const panes = meta.routeSnap.panes;
        const remaining = panes.filter((p) => normalizeSessionIdKey(p) !== meta.normId);
        if (remaining.length >= 1) {
          if (services.reduxStore && typeof services.reduxStore.dispatch === 'function') {
            try {
              services.reduxStore.dispatch({
                type: 'multiConvoLayout/setLayout',
                payload: { panes: remaining, focusedCascadeId: remaining[0] }
              });
            } catch { }
          }
          if (remaining.length === 1) {
            navigateHostRoute(winObj, services.router, `/c/${encodeURIComponent(remaining[0])}`);
          } else {
            const compositePath = `/c/${remaining.map((p) => encodeURIComponent(p)).join('+')}`;
            navigateHostRoute(winObj, services.router, compositePath, remaining[0]);
          }
        }
      }
      return { ok: true, action: 'split-remove' };
    }

    if (actionKey === 'archive' || actionKey === 'ag_recent_archive') {
      optState.archived.add(meta.normId);
      let invoked = false;
      if (typeof services.hostActions?.archive === 'function') {
        await services.hostActions.archive({ cascadeId });
        invoked = true;
      }
      if (typeof services.agentService?.archiveConversation === 'function') {
        await services.agentService.archiveConversation({ cascadeId });
        invoked = true;
      } else if (typeof services.agentService?.updateConversationAnnotations === 'function') {
        await services.agentService.updateConversationAnnotations({
          cascadeId,
          annotations: { archived: true }
        });
        invoked = true;
      }
      if (!invoked && nativeRow) {
        const nativeArchBtn = nativeRow.querySelector?.('button[data-testid="conversation-archive-button"]');
        if (nativeArchBtn && typeof nativeArchBtn.click === 'function') {
          nativeArchBtn.click();
          invoked = true;
        }
      }
      applyOptimisticReduxAnnotation(services.reduxStore, cascadeId, { archived: true });
      if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.invalidateHostSidebarContextCache === 'function') {
        AGSidebarStatus.invalidateHostSidebarContextCache(doc);
      }
      recentCtrl?.markSessionArchivedOrDeleted?.(cascadeId);
      return { ok: true, action: 'archive', invoked };
    }

    if (actionKey === 'delete' || actionKey === 'ag_recent_delete') {
      optState.archived.add(meta.normId);
      let invoked = false;
      if (typeof services.hostActions?.delete === 'function') {
        await services.hostActions.delete({ cascadeId });
        invoked = true;
      } else if (typeof services.hostActions?.deleteConversation === 'function') {
        await services.hostActions.deleteConversation({ cascadeId });
        invoked = true;
      }
      if (typeof services.agentService?.deleteCascadeTrajectory === 'function') {
        await services.agentService.deleteCascadeTrajectory({ cascadeId });
        invoked = true;
      } else if (typeof services.agentService?.deleteConversation === 'function') {
        await services.agentService.deleteConversation({ cascadeId });
        invoked = true;
      } else if (typeof services.agentService?.removeConversation === 'function') {
        await services.agentService.removeConversation({ cascadeId });
        invoked = true;
      }
      if (services.reduxStore && typeof services.reduxStore.dispatch === 'function') {
        try {
          services.reduxStore.dispatch({
            type: 'trajectorySummaries/removeSummary',
            payload: { cascadeId }
          });
        } catch { }
      }
      if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.invalidateHostSidebarContextCache === 'function') {
        AGSidebarStatus.invalidateHostSidebarContextCache(doc);
      }
      recentCtrl?.markSessionArchivedOrDeleted?.(cascadeId);
      return { ok: true, action: 'delete', invoked };
    }

    return { ok: false, reason: 'unknown_action' };
  }

  function buildRecentNativeMenuSpec(sessionId, row, doc, winObj, rawLocale, opts = {}) {
    const services = opts.services || resolveRecentHostServices(doc, winObj, opts, row);
    const meta = resolveRecentSessionFullMeta(sessionId, row, doc, winObj, services);
    const msg = (id) => resolveHostNativeI18n(winObj, id, rawLocale);

    const pinConvLabel = meta.hasProject
      ? msg(meta.pinned ? HOST_NATIVE_MSG_IDS.unpinConvScoped : HOST_NATIVE_MSG_IDS.pinConvScoped)
      : msg(meta.pinned ? HOST_NATIVE_MSG_IDS.unpinConvPlain : HOST_NATIVE_MSG_IDS.pinConvPlain);

    const pinProjectLabel = msg(meta.projectPinned ? HOST_NATIVE_MSG_IDS.unpinProject : HOST_NATIVE_MSG_IDS.pinProject);
    const pinProjectDisabled = !meta.hasProject && typeof services.hostActions?.pinProject !== 'function' && !services.projectManagementService;

    const unreadLabel = msg(meta.unread ? HOST_NATIVE_MSG_IDS.markRead : HOST_NATIVE_MSG_IDS.markUnread);

    const copySubitems = [
      {
        id: 'ag_recent_copy_name',
        actionKey: 'copy-name',
        testId: 'ag-cm-recent-copy-name',
        label: msg(HOST_NATIVE_MSG_IDS.copyConvName),
        disabled: false
      },
      {
        id: 'ag_recent_copy_id',
        actionKey: 'copy-id',
        testId: 'ag-cm-recent-copy-id',
        label: msg(HOST_NATIVE_MSG_IDS.copyConvId),
        disabled: false
      },
      {
        id: 'ag_recent_copy_project',
        actionKey: 'copy-project',
        testId: 'ag-cm-recent-copy-project',
        label: msg(HOST_NATIVE_MSG_IDS.copyProjectName),
        disabled: !meta.projectName && !meta.workspaceName
      }
    ];
    if (meta.workspaceName && meta.projectName && meta.workspaceName !== meta.projectName) {
      copySubitems.push({
        id: 'ag_recent_copy_workspace',
        actionKey: 'copy-workspace',
        testId: 'ag-cm-recent-copy-workspace',
        label: msg(HOST_NATIVE_MSG_IDS.copyWorkspaceName),
        disabled: false
      });
    }

    const canRemoveSplit = meta.targetInSplit
      || meta.inSplitView
      || typeof services.hostActions?.removeFromSplit === 'function'
      || typeof services.splitPane?.removeFromSplit === 'function';

    const splitSubitems = [
      {
        id: 'ag_recent_split_right',
        actionKey: 'split-right',
        testId: 'ag-cm-recent-split-right',
        label: msg(HOST_NATIVE_MSG_IDS.splitRight),
        disabled: false
      },
      {
        id: 'ag_recent_split_down',
        actionKey: 'split-down',
        testId: 'ag-cm-recent-split-down',
        label: msg(HOST_NATIVE_MSG_IDS.splitDown),
        disabled: false
      },
      { type: 'separator' },
      {
        id: 'ag_recent_split_replace_new',
        actionKey: 'split-replace-new',
        testId: 'ag-cm-recent-split-replace-new',
        label: msg(HOST_NATIVE_MSG_IDS.splitReplaceNew),
        disabled: false
      },
      {
        id: 'ag_recent_split_remove',
        actionKey: 'split-remove',
        testId: 'ag-cm-recent-split-remove',
        label: msg(HOST_NATIVE_MSG_IDS.splitRemove),
        disabled: !canRemoveSplit
      }
    ];

    const hostItems = [
      {
        id: 'ag_recent_rename',
        actionKey: 'rename',
        testId: 'ag-cm-recent-rename',
        label: msg(HOST_NATIVE_MSG_IDS.rename),
        disabled: false
      },
      {
        id: 'ag_recent_pin_conv',
        actionKey: 'pin-conv',
        testId: 'ag-cm-recent-pin-conv',
        label: pinConvLabel,
        disabled: false
      },
      {
        id: 'ag_recent_pin_project',
        actionKey: 'pin-project',
        testId: 'ag-cm-recent-pin-project',
        label: pinProjectLabel,
        disabled: pinProjectDisabled
      },
      {
        id: 'ag_recent_toggle_unread',
        actionKey: 'toggle-unread',
        testId: 'ag-cm-recent-toggle-unread',
        label: unreadLabel,
        disabled: false
      },
      { type: 'separator' },
      {
        id: 'ag_recent_copy_menu',
        type: 'submenu',
        testId: 'ag-cm-recent-copy-trigger',
        submenuTestId: 'ag-cm-recent-copy-submenu',
        label: msg(HOST_NATIVE_MSG_IDS.copy),
        submenu: copySubitems
      },
      {
        id: 'ag_recent_fork',
        actionKey: 'fork',
        testId: 'ag-cm-recent-fork',
        label: msg(HOST_NATIVE_MSG_IDS.fork),
        disabled: false
      },
      {
        id: 'ag_recent_split_menu',
        type: 'submenu',
        testId: 'ag-cm-recent-split-trigger',
        submenuTestId: 'ag-cm-recent-split-submenu',
        label: msg(HOST_NATIVE_MSG_IDS.split),
        submenu: splitSubitems
      },
      { type: 'separator' },
      {
        id: 'ag_recent_archive',
        actionKey: 'archive',
        testId: 'ag-cm-recent-archive',
        label: msg(HOST_NATIVE_MSG_IDS.archive),
        disabled: false
      },
      {
        id: 'ag_recent_delete',
        actionKey: 'delete',
        testId: 'ag-cm-recent-delete',
        label: msg(HOST_NATIVE_MSG_IDS.deleteConv),
        danger: true,
        disabled: false
      }
    ];

    return { meta, services, hostItems };
  }

  function clampRecentLimit(raw) {
    if (raw === null || raw === undefined || raw === '') return 5;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 5;
    return Math.max(1, Math.min(30, Math.round(n)));
  }

  function normalizeRecentSortBy(raw) {
    const s = String(raw || '').trim().toLowerCase();
    return VALID_SORT_BY.has(s) ? s : 'last_active';
  }

  function normalizeRecentScope(raw) {
    const s = String(raw || '').trim().toLowerCase();
    return VALID_SCOPE.has(s) ? s : 'all';
  }

  function normalizeSessionIdKey(rawId) {
    const sid = String(rawId || '').trim();
    if (!sid || sid.length > 160) return '';
    return UUID_KEY_RE.test(sid) ? sid.toLowerCase() : sid;
  }

  function normalizeWorkspaceKey(raw) {
    if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.normalizeWorkspaceKey === 'function') {
      return AGSidebarStatus.normalizeWorkspaceKey(raw);
    }
    const s = String(raw || '').trim();
    if (!s) return '';
    let decoded = s;
    try { decoded = decodeURIComponent(s); } catch { }
    return decoded
      .replace(/^file:\/\//i, '')
      .replace(/^\/([a-zA-Z]:)/, '$1')
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .toLowerCase();
  }

  function extractWorkspaceBaseName(raw) {
    const norm = normalizeWorkspaceKey(raw);
    if (!norm) return '';
    const parts = norm.split('/').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : norm;
  }

  function extractDisplayProjectNameFromUri(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    let decoded = s;
    try { decoded = decodeURIComponent(s); } catch { }
    const cleaned = decoded
      .replace(/[?#].*$/, '')
      .replace(/^file:\/\//i, '')
      .replace(/^\/([a-zA-Z]:)/, '$1')
      .replace(/\\/g, '/')
      .replace(/\/+$/, '');
    const parts = cleaned.split('/').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : cleaned;
  }

  function resolveEffectiveGroupLabel(rawLabel, fallbackWsUri) {
    const clean = String(rawLabel || '').trim();
    const isPinnedLabel = Boolean(clean && PINNED_GROUP_LABEL_RE.test(clean));
    if (clean && !isPinnedLabel) return clean;
    const wsName = extractDisplayProjectNameFromUri(fallbackWsUri);
    if (wsName) return wsName;
    return isPinnedLabel ? '' : clean;
  }

  function extractWorkspaceUrisListSafe(raw) {
    if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractWorkspaceUrisList === 'function') {
      return AGSidebarStatus.extractWorkspaceUrisList(raw);
    }
    const out = [];
    const seen = new Set();
    const pushOne = (val) => {
      if (!val) return;
      if (Array.isArray(val)) {
        for (const item of val) pushOne(item);
        return;
      }
      if (typeof val === 'object') {
        pushOne(val.workspaceFolderAbsoluteUri || val.uri || val.path || val.workspaceUri || val.workspacePath || '');
        return;
      }
      const s = String(val).trim();
      if (!s) return;
      if (s.startsWith('[') && s.endsWith(']')) {
        try {
          const parsed = JSON.parse(s);
          if (Array.isArray(parsed)) {
            for (const item of parsed) pushOne(item);
            return;
          }
        } catch { }
      }
      const norm = normalizeWorkspaceKey(s);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        out.push(s);
      }
    };
    pushOne(raw);
    return out;
  }

  function parseTimestampMsSafe(raw) {
    if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.parseTimestampMs === 'function') {
      return AGSidebarStatus.parseTimestampMs(raw);
    }
    if (raw === null || raw === undefined || raw === '') return 0;
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw) || raw <= 0) return 0;
      return raw < 1e11 ? Math.round(raw * 1000) : Math.round(raw);
    }
    if (typeof raw === 'object') {
      const sec = Number(raw.seconds ?? raw.secs);
      if (Number.isFinite(sec) && sec > 0) {
        const nanos = Number(raw.nanos ?? raw.nanoseconds ?? 0);
        return Math.round(sec * 1000 + (Number.isFinite(nanos) ? nanos / 1e6 : 0));
      }
      return 0;
    }
    const str = String(raw).trim();
    if (!str) return 0;
    if (/^\d+(?:\.\d+)?$/.test(str)) {
      const n = Number(str);
      if (!Number.isFinite(n) || n <= 0) return 0;
      return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
    }
    const parsed = Date.parse(str);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
  }

  function getSidebarRecentCopy(lang) {
    const norm = String(lang || 'zh-CN');
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, SIDEBAR_RECENT_I18N, 'sidebarRecent');
    }
    return SIDEBAR_RECENT_I18N[norm] || SIDEBAR_RECENT_I18N.en;
  }

  function formatStr(tpl, vars) {
    let out = String(tpl || '');
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        out = out.split(`{${k}}`).join(String(v ?? ''));
      }
    }
    return out;
  }

  function formatRelativeTimeCompact(tsMs, nowMs, copy) {
    const ts = Number(tsMs || 0);
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const diffMs = Math.max(0, Number(nowMs || Date.now()) - ts);
    const sec = Math.floor(diffMs / 1000);
    if (sec < 45) return copy.relNow || 'now';
    if (sec < 60) return formatStr(copy.relSec || '{n}s', { n: sec });
    const min = Math.floor(sec / 60);
    if (min < 60) return formatStr(copy.relMin || '{n}m', { n: min });
    const hr = Math.floor(min / 60);
    if (hr < 24) return formatStr(copy.relHour || '{n}h', { n: hr });
    const day = Math.floor(hr / 24);
    if (day < 14) return formatStr(copy.relDay || '{n}d', { n: day });
    const wk = Math.floor(day / 7);
    return formatStr(copy.relWeek || '{n}w', { n: wk });
  }

  function markPluginOwned(node) {
    if (!node) return;
    if (typeof markPluginOwnedNode === 'function') {
      try { markPluginOwnedNode(node); } catch { }
    } else if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') {
      try { globalThis.__AG_MARK_PLUGIN_NODE__(node); } catch { }
    } else {
      try { node.setAttribute?.('data-ag-plugin-i18n', 'true'); } catch { }
      try { node.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
    }
    try { node.setAttribute?.('data-ag-ws-owned', 'true'); } catch { }
  }

  function setAttrIfChanged(el, attrName, value) {
    if (!el) return false;
    const nextVal = String(value ?? '');
    if (typeof el.getAttribute === 'function' && el.getAttribute(attrName) === nextVal) {
      return false;
    }
    try { el.setAttribute?.(attrName, nextVal); } catch { }
    return true;
  }

  function getExplicitStatusSafe(statusMap, sid) {
    if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.getExplicitStatusFromMap === 'function') {
      return AGSidebarStatus.getExplicitStatusFromMap(statusMap, sid);
    }
    if (!statusMap || typeof statusMap !== 'object') return null;
    const norm = normalizeSessionIdKey(sid);
    const rec = statusMap[norm] || statusMap[sid] || null;
    if (!rec) return null;
    return typeof rec === 'string' ? rec : (rec.status || null);
  }

  function getStatusLabelSafe(status, lang) {
    if (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.getStatusLabel === 'function') {
      return AGStatusPill.getStatusLabel(status, lang);
    }
    return String(status || '');
  }

  function buildStatusSvgSafe(size) {
    if (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.buildFaceSvgInner === 'function') {
      return AGStatusPill.buildFaceSvgInner(size);
    }
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>`;
  }

  function getStatusPriorityWeight(status) {
    if (!status) return 0;
    return STATUS_PRIORITY_WEIGHT[status] || 0;
  }

  function matchesWorkspace(item, activeWs) {
    if (!activeWs) return false;
    const targetUri = normalizeWorkspaceKey(activeWs.uri || activeWs.path || '');
    const targetLabel = String(activeWs.label || '').trim().toLowerCase();
    const targetGroupId = String(activeWs.groupId || '').trim().toLowerCase();
    const targetBase = targetUri ? extractWorkspaceBaseName(targetUri) : targetLabel;

    const itemUris = extractWorkspaceUrisListSafe([item.workspaceUris, item.workspaceUri]);
    const itemLabel = String(item.groupLabel || '').trim().toLowerCase();
    const itemGroupId = String(item.groupId || '').trim().toLowerCase();

    for (const rawItemUri of itemUris) {
      const normItemUri = normalizeWorkspaceKey(rawItemUri);
      if (targetUri && normItemUri && normItemUri === targetUri) return true;
      const base = extractWorkspaceBaseName(normItemUri);
      if (targetBase && base && base === targetBase) return true;
    }
    if (targetGroupId && itemGroupId && itemGroupId === targetGroupId) return true;
    if (targetLabel && itemLabel && itemLabel === targetLabel) return true;
    if (targetBase && itemLabel && itemLabel === targetBase) return true;
    return false;
  }

  function selectRecentSessions(candidates, statusMap, config = {}) {
    const limit = clampRecentLimit(config.limit);
    const sortBy = normalizeRecentSortBy(config.sortBy);
    const scope = normalizeRecentScope(config.scope);
    const archivedSet = config.archivedSet instanceof Set ? config.archivedSet : new Set();
    const activeWorkspace = config.activeWorkspace || null;

    const cleanCandidates = [];
    const seen = new Set();
    const rawList = Array.isArray(candidates) ? candidates : [];
    for (let i = 0; i < rawList.length; i += 1) {
      const c = rawList[i];
      if (!c) continue;
      const rawId = String(c.id || c.cascadeId || '').trim();
      const normId = normalizeSessionIdKey(rawId);
      if (!normId || seen.has(normId) || archivedSet.has(normId) || c.archived === true || c.deleted === true) {
        continue;
      }
      seen.add(normId);
      const status = c.status !== undefined ? c.status : getExplicitStatusSafe(statusMap, rawId);
      const lastActiveMs = parseTimestampMsSafe(c.lastActiveMs ?? c.lastModifiedTime ?? c.updatedAt);
      const createdAtMs = parseTimestampMsSafe(c.createdAtMs ?? c.createdTime ?? c.createdAt) || lastActiveMs;
      const wsList = extractWorkspaceUrisListSafe([c.workspaceUris, c.workspaceUri]);
      cleanCandidates.push({
        id: rawId,
        normId,
        title: String(c.title || rawId.slice(0, 8)).trim() || rawId.slice(0, 8),
        groupLabel: String(c.groupLabel || '').trim(),
        groupId: String(c.groupId || '').trim(),
        workspaceUri: wsList[0] || String(c.workspaceUri || '').trim(),
        workspaceUris: wsList,
        pinned: Boolean(c.pinned),
        status: status || null,
        lastActiveMs,
        createdAtMs,
        orderIndex: Number.isFinite(Number(c.orderIndex)) ? Number(c.orderIndex) : i
      });
    }

    let pool = cleanCandidates;
    let scopeFallback = false;
    if (scope === 'current_project') {
      const hasActiveWs = Boolean(
        activeWorkspace
        && (String(activeWorkspace.uri || activeWorkspace.path || '').trim()
          || String(activeWorkspace.label || '').trim()
          || String(activeWorkspace.groupId || '').trim())
      );
      const anyItemHasWorkspaceMeta = cleanCandidates.some((it) => Boolean(it.workspaceUri || (it.workspaceUris && it.workspaceUris.length > 0) || it.groupLabel || it.groupId));
      if (!hasActiveWs || !anyItemHasWorkspaceMeta) {
        scopeFallback = true;
      } else {
        pool = cleanCandidates.filter((it) => matchesWorkspace(it, activeWorkspace));
      }
    }

    const sorted = pool.slice().sort((a, b) => {
      if (sortBy === 'status_priority') {
        const pDiff = getStatusPriorityWeight(b.status) - getStatusPriorityWeight(a.status);
        if (pDiff !== 0) return pDiff;
        const aDiff = b.lastActiveMs - a.lastActiveMs;
        if (aDiff !== 0) return aDiff;
        const cDiff = b.createdAtMs - a.createdAtMs;
        if (cDiff !== 0) return cDiff;
      } else if (sortBy === 'created_at') {
        const cDiff = b.createdAtMs - a.createdAtMs;
        if (cDiff !== 0) return cDiff;
        const aDiff = b.lastActiveMs - a.lastActiveMs;
        if (aDiff !== 0) return aDiff;
      } else {
        const aDiff = b.lastActiveMs - a.lastActiveMs;
        if (aDiff !== 0) return aDiff;
        const cDiff = b.createdAtMs - a.createdAtMs;
        if (cDiff !== 0) return cDiff;
      }
      if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
      return a.normId.localeCompare(b.normId);
    });

    return {
      items: sorted.slice(0, limit),
      totalEligible: sorted.length,
      limit,
      sortBy,
      scope,
      scopeFallback
    };
  }

  function isElementHiddenOrClosed(el) {
    if (!el || el.nodeType !== 1 || el.isConnected === false) return true;
    if (el.hidden === true) return true;
    if (el.getAttribute?.('data-state') === 'closed') return true;
    if (el.getAttribute?.('aria-hidden') === 'true') return true;
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return true;
    return false;
  }

  const NATIVE_MENU_CANDIDATE_SELECTOR = [
    '[role="menu"]',
    '[role="dialog"]',
    '[data-radix-menu-content]',
    '[data-radix-popover-content]',
    '[data-slot="popover-content"]',
    '[data-slot="dropdown-menu-content"]',
    '[data-radix-popper-content-wrapper] > *'
  ].join(', ');

  const CHAT_STREAM_TESTIDS = new Set(['conversation-view', 'chat-pane', 'message-list']);
  const CHAT_STREAM_TAGS = new Set(['PRE', 'CODE']);
  const CHAT_STREAM_MRU_MAX = 8;
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;

  function isWindowMinimizedOffscreen(winObj) {
    if (!winObj) return false;
    try {
      const sx = winObj.screenX;
      if (sx !== undefined && sx !== null && sx !== '') {
        const nx = Number(sx);
        if (Number.isFinite(nx) && nx <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
      const sy = winObj.screenY;
      if (sy !== undefined && sy !== null && sy !== '') {
        const ny = Number(sy);
        if (Number.isFinite(ny) && ny <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
    } catch { }
    return false;
  }

  function isChatStreamContainerNode(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
    if (tag && CHAT_STREAM_TAGS.has(tag)) return true;
    const tid = typeof el.getAttribute === 'function' ? el.getAttribute('data-testid') : '';
    if (tid && CHAT_STREAM_TESTIDS.has(tid)) return true;
    if (el.classList && typeof el.classList.contains === 'function') {
      if (el.classList.contains('markdown-body') || el.classList.contains('prose')) return true;
    } else {
      const cls = typeof el.className === 'string' ? el.className : '';
      if (cls && /(?:^|\s)(?:markdown-body|prose)(?:\s|$)/.test(cls)) return true;
    }
    return false;
  }

  function isNativePortalOrMenuNode(el) {
    if (!el || el.nodeType !== 1) return false;
    if (typeof el.getAttribute === 'function') {
      const role = el.getAttribute('role');
      if (role === 'menu' || role === 'dialog') return true;
      const slot = el.getAttribute('data-slot');
      if (slot === 'popover-content' || slot === 'dropdown-menu-content') return true;
    }
    if (typeof el.hasAttribute === 'function') {
      if (
        el.hasAttribute('data-radix-menu-content')
        || el.hasAttribute('data-radix-popover-content')
        || el.hasAttribute('data-radix-popper-content-wrapper')
      ) {
        return true;
      }
    }
    return false;
  }

  function hasChildElements(node) {
    if (!node) return false;
    if (typeof node.childElementCount === 'number') {
      return node.childElementCount > 0;
    }
    if (node.children && typeof node.children.length === 'number') {
      return node.children.length > 0;
    }
    return true;
  }

  function createChatStreamSubtreeDetector(ownerDoc) {
    const cache = new WeakMap();
    const mruList = [];
    const mruSet = new Set();

    function rememberContainer(container) {
      if (!container || container.isConnected === false) return;
      if (mruSet.has(container)) {
        const idx = mruList.indexOf(container);
        if (idx > 0) {
          mruList.splice(idx, 1);
          mruList.unshift(container);
        }
        return;
      }
      for (let i = mruList.length - 1; i >= 0; i -= 1) {
        if (mruList[i].isConnected === false) {
          mruSet.delete(mruList[i]);
          mruList.splice(i, 1);
        }
      }
      mruList.unshift(container);
      mruSet.add(container);
      while (mruList.length > CHAT_STREAM_MRU_MAX) {
        const evicted = mruList.pop();
        mruSet.delete(evicted);
      }
    }

    function isInsideChatStreamSubtree(node) {
      if (!node || typeof node !== 'object') return false;
      const el = node.nodeType === 1 ? node : (node.parentElement || node.parentNode || null);
      if (!el || el.nodeType !== 1) return false;
      const docRef = ownerDoc || el.ownerDocument || null;
      if (el === docRef?.body || el === docRef?.documentElement) return false;
      const topTag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
      if (topTag === 'BODY' || topTag === 'HTML') return false;

      const parentRef = el.parentElement || el.parentNode || null;
      const cached = cache.get(el);
      if (cached && cached.parent === parentRef) {
        if (cached.inside) {
          if (cached.container && cached.container.isConnected !== false) {
            return true;
          }
        } else if (!isChatStreamContainerNode(el)) {
          return false;
        }
      }

      let cur = el;
      let guard = 0;
      let matchedContainer = null;
      const trail = [];
      while (cur && cur.nodeType === 1 && guard < 48) {
        if (cur === docRef?.body || cur === docRef?.documentElement) break;
        const curTag = typeof cur.tagName === 'string' ? cur.tagName.toUpperCase() : '';
        if (curTag === 'BODY' || curTag === 'HTML') break;
        if (isNativePortalOrMenuNode(cur)) {
          matchedContainer = null;
          break;
        }
        if (mruSet.has(cur)) {
          if (cur.isConnected !== false) {
            matchedContainer = cur;
            break;
          }
          mruSet.delete(cur);
          const idx = mruList.indexOf(cur);
          if (idx >= 0) mruList.splice(idx, 1);
        }
        if (cur !== el) {
          const curParent = cur.parentElement || cur.parentNode || null;
          const curHit = cache.get(cur);
          if (curHit && curHit.parent === curParent) {
            if (curHit.inside && curHit.container && curHit.container.isConnected !== false) {
              matchedContainer = curHit.container;
              break;
            }
            if (!curHit.inside && !isChatStreamContainerNode(cur)) {
              matchedContainer = null;
              break;
            }
          }
        }
        if (isChatStreamContainerNode(cur)) {
          matchedContainer = cur;
          rememberContainer(cur);
          break;
        }
        trail.push(cur);
        cur = cur.parentElement || cur.parentNode || null;
        guard += 1;
      }

      const inside = Boolean(matchedContainer);
      if (inside && matchedContainer) {
        const mcParent = matchedContainer.parentElement || matchedContainer.parentNode || null;
        cache.set(matchedContainer, { parent: mcParent, inside: true, container: matchedContainer });
      }
      for (let i = 0; i < trail.length; i += 1) {
        const t = trail[i];
        cache.set(t, {
          parent: t.parentElement || t.parentNode || null,
          inside,
          container: matchedContainer
        });
      }
      return inside;
    }

    function clear() {
      mruList.length = 0;
      mruSet.clear();
    }

    return { isInsideChatStreamSubtree, clear };
  }

  const defaultChatStreamDetector = createChatStreamSubtreeDetector(null);

  function isInsideChatStreamSubtree(node) {
    return defaultChatStreamDetector.isInsideChatStreamSubtree(node);
  }

  function detectNativeSidebarCustomizerMenu(node, win) {
    if (!node || node.nodeType !== 1 || isElementHiddenOrClosed(node)) return false;
    if (node.getAttribute?.('data-ag-ws-owned') === 'true') return false;
    if (node.getAttribute?.('data-testid') === SUBMENU_TESTID) return false;
    if (typeof node.closest === 'function' && node.closest('#ag-context-meter, [data-ag-ws-owned="true"]')) return false;

    const role = String(node.getAttribute?.('role') || '').toLowerCase();
    const dataSlot = String(node.getAttribute?.('data-slot') || '').toLowerCase();
    const parentIsPopperWrapper = Boolean(node.parentElement && node.parentElement.hasAttribute?.('data-radix-popper-content-wrapper'));
    const isMenuLike = role === 'menu'
      || role === 'dialog'
      || node.hasAttribute?.('data-radix-menu-content')
      || node.hasAttribute?.('data-radix-popover-content')
      || dataSlot === 'popover-content'
      || dataSlot === 'dropdown-menu-content'
      || parentIsPopperWrapper
      || String(node.getAttribute?.('data-testid') || '').toLowerCase().includes('sidebar-customize');
    if (!isMenuLike) return false;

    if (typeof node.querySelector === 'function') {
      if (node.querySelector('[data-testid="conversation-pin-menu-item"], [data-testid="conversation-archive-menu-item"], [data-testid="conversation-delete-menu-item"], [data-testid="conversation-rename-menu-item"]')) {
        return false;
      }
    }

    const fullText = String(node.textContent || '').replace(/\s+/g, ' ').trim();
    if (!fullText || fullText.length > 2400) return false;

    let fingerprintHits = 0;
    if (NATIVE_CUSTOMIZER_GROUP_SORT_RE.test(fullText)) fingerprintHits += 1;
    if (NATIVE_CUSTOMIZER_FILTER_RE.test(fullText)) fingerprintHits += 1;
    if (NATIVE_CUSTOMIZER_ADVANCED_RE.test(fullText)) fingerprintHits += 1;
    if (fingerprintHits < 2 || !NATIVE_CUSTOMIZER_STRONG_RE.test(fullText)) return false;

    if (SINGLE_ROW_KEBAB_RE.test(fullText) && SINGLE_ROW_DELETE_RE.test(fullText) && !NATIVE_CUSTOMIZER_GROUP_SORT_RE.test(fullText)) {
      return false;
    }

    if (typeof node.getBoundingClientRect === 'function') {
      try {
        const rect = node.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0) {
          const vw = Number(win?.innerWidth || 1280);
          if (rect.width > 460) return false;
          if (rect.left > Math.max(480, vw * 0.52)) return false;
        }
      } catch { }
    }
    return true;
  }

  function detectNativeAutoPinEnabled(menuEl) {
    if (!menuEl || typeof menuEl.querySelectorAll !== 'function') return false;
    const isSwitchChecked = (sw) => Boolean(
      sw
      && (sw.checked === true
        || sw.getAttribute?.('aria-checked') === 'true'
        || sw.getAttribute?.('data-state') === 'checked')
    );
    const switchSel = '[role="switch"], [role="checkbox"], input[type="checkbox"]';
    const items = Array.from(menuEl.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], [role="switch"], label, div, button') || []);
    let bestRow = null;
    let bestLen = Infinity;
    for (const el of items) {
      if (!el || el.getAttribute?.('data-ag-ws-owned') === 'true') continue;
      const txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 96 || !NATIVE_CUSTOMIZER_AUTOPIN_RE.test(txt)) continue;
      const isSelfSwitch = el.getAttribute?.('role') === 'switch'
        || el.getAttribute?.('role') === 'menuitemcheckbox'
        || el.getAttribute?.('aria-checked') !== null;
      const childSwitches = typeof el.querySelectorAll === 'function'
        ? Array.from(el.querySelectorAll(switchSel) || [])
        : [];
      if (!isSelfSwitch && childSwitches.length !== 1) continue;
      if (txt.length < bestLen) {
        bestLen = txt.length;
        bestRow = { el, isSelfSwitch, sw: childSwitches[0] || null };
      }
    }
    if (!bestRow) return false;
    if (bestRow.isSelfSwitch && isSwitchChecked(bestRow.el)) return true;
    return isSwitchChecked(bestRow.sw);
  }

  function findNativeMenuInsertionPoint(menuEl) {
    if (!menuEl) return null;

    let container = menuEl;
    for (let depth = 0; depth < 4; depth += 1) {
      const kids = Array.from(container.children || []).filter(
        (ch) => ch && ch.nodeType === 1 && ch.getAttribute?.(MENU_ENTRY_ATTR) !== 'true'
      );
      if (kids.length === 1 && kids[0].children && kids[0].children.length > 1) {
        container = kids[0];
        continue;
      }
      break;
    }

    const directChildren = Array.from(container.children || []).filter(
      (ch) => ch && ch.nodeType === 1 && ch.getAttribute?.(MENU_ENTRY_ATTR) !== 'true'
    );
    if (directChildren.length === 0) return { parent: container, beforeNode: null };

    const isSepLike = (node) => {
      if (!node || node.nodeType !== 1) return false;
      if (node.getAttribute?.('role') === 'separator' || node.tagName === 'HR') return true;
      const cls = String(node.className || '');
      if (/\bh-px\b/.test(cls) || cls.includes('separator')) return true;
      const txt = String(node.textContent || '').trim();
      if (!txt) {
        const tag = String(node.tagName || '').toUpperCase();
        const role = String(node.getAttribute?.('role') || '').toLowerCase();
        if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || role === 'menuitem' || role === 'menuitemcheckbox' || role === 'switch' || role === 'button') {
          return false;
        }
        if (typeof node.querySelector === 'function' && node.querySelector('button, [role="menuitem"], [role="switch"], input, a')) {
          return false;
        }
        return true;
      }
      return false;
    };

    const liftToContainerBlock = (leaf, forbidReList) => {
      if (!leaf || !leaf.parentElement) return null;
      let top = leaf;
      while (top.parentElement && top.parentElement !== container) {
        top = top.parentElement;
      }
      if (top.parentElement === container) {
        const topTxt = String(top.textContent || '').replace(/\s+/g, ' ').trim();
        const blocked = forbidReList.some((re) => re.test(topTxt));
        if (!blocked) {
          const idx = directChildren.indexOf(top);
          const prev = idx > 0 ? directChildren[idx - 1] : null;
          return { parent: container, beforeNode: isSepLike(prev) ? prev : top };
        }
      }
      const prev = leaf.previousElementSibling || null;
      return { parent: leaf.parentElement, beforeNode: isSepLike(prev) ? prev : leaf };
    };

    for (let i = 0; i < directChildren.length; i += 1) {
      const ch = directChildren[i];
      const txt = String(ch.textContent || '').replace(/\s+/g, ' ').trim();
      if (NATIVE_CUSTOMIZER_ADV_HEADER_RE.test(txt)) {
        const prev = i > 0 ? directChildren[i - 1] : null;
        return { parent: container, beforeNode: isSepLike(prev) ? prev : ch };
      }
      if (txt.length <= 80 && NATIVE_CUSTOMIZER_AUTOPIN_RE.test(txt) && !NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE.test(txt) && !NATIVE_CUSTOMIZER_GROUP_SORT_RE.test(txt)) {
        const prev = i > 0 ? directChildren[i - 1] : null;
        return { parent: container, beforeNode: isSepLike(prev) ? prev : ch };
      }
    }

    for (let i = 0; i < directChildren.length; i += 1) {
      const ch = directChildren[i];
      const txt = String(ch.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt.length <= 80 && NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE.test(txt)) {
        return { parent: container, beforeNode: directChildren[i + 1] || null };
      }
    }

    if (typeof container.querySelectorAll === 'function') {
      const allItems = Array.from(container.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], [role="group"], label, div, button') || []);
      let archivedLeaf = null;
      for (const item of allItems) {
        if (!item || item.getAttribute?.(MENU_ENTRY_ATTR) === 'true' || !item.parentElement) continue;
        const txt = String(item.textContent || '').replace(/\s+/g, ' ').trim();
        if (NATIVE_CUSTOMIZER_ADV_HEADER_RE.test(txt)) {
          return liftToContainerBlock(item, [NATIVE_CUSTOMIZER_GROUP_SORT_RE, NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE]);
        }
        if (txt.length > 0 && txt.length <= 48 && NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE.test(txt)) {
          if (!archivedLeaf || txt.length <= String(archivedLeaf.textContent || '').trim().length) {
            archivedLeaf = item;
          }
        }
      }
      if (archivedLeaf && archivedLeaf.parentElement) {
        return { parent: archivedLeaf.parentElement, beforeNode: archivedLeaf.nextElementSibling || null };
      }
    }

    for (let i = 0; i < directChildren.length; i += 1) {
      const ch = directChildren[i];
      const txt = String(ch.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt.length <= 80 && NATIVE_CUSTOMIZER_MARK_READ_RE.test(txt)) {
        const prev = i > 0 ? directChildren[i - 1] : null;
        return { parent: container, beforeNode: isSepLike(prev) ? prev : ch };
      }
    }

    if (typeof container.querySelectorAll === 'function') {
      const allItems = Array.from(container.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], button, div') || []);
      let markReadLeaf = null;
      for (const item of allItems) {
        if (!item || item.getAttribute?.(MENU_ENTRY_ATTR) === 'true' || !item.parentElement) continue;
        const txt = String(item.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt.length > 0 && txt.length <= 64 && NATIVE_CUSTOMIZER_MARK_READ_RE.test(txt)) {
          if (!markReadLeaf || txt.length <= String(markReadLeaf.textContent || '').trim().length) {
            markReadLeaf = item;
          }
        }
      }
      if (markReadLeaf && markReadLeaf.parentElement) {
        return liftToContainerBlock(markReadLeaf, [NATIVE_CUSTOMIZER_GROUP_SORT_RE, NATIVE_CUSTOMIZER_FILTER_RE, NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE]);
      }
    }

    return { parent: container, beforeNode: null };
  }

  function buildSidebarRecentCss() {
    const tokenCss = (typeof AGStatusPill !== 'undefined' && AGStatusPill.SHARED_STATUS_TOKEN_CSS)
      ? AGStatusPill.SHARED_STATUS_TOKEN_CSS
      : '';
    const animCss = (typeof AGStatusPill !== 'undefined' && AGStatusPill.SHARED_STATUS_ANIMATION_CSS)
      ? AGStatusPill.SHARED_STATUS_ANIMATION_CSS
      : '';
    return `
      ${tokenCss}
      ${animCss}
      /* 共享外层弹性布局（不触碰虚拟滚动列表内部） */
      [data-ag-sb-host-wrap="true"] {
        display: flex !important;
        flex-direction: column !important;
        position: relative !important;
      }
      [data-ag-sb-host-scroll="true"] {
        flex: 1 1 0% !important;
        height: auto !important;
        min-height: 0 !important;
      }

      /* Recent Sessions container: keep Issue #500 zero backdrop-filter, stay below native sticky headers (z-10), and cap height to preserve native Pinned controls */
      .ag-sbr-section {
        display: flex;
        flex-direction: column;
        flex-shrink: 0;
        min-height: 0;
        max-height: max(76px, calc(100% - 176px));
        overflow: hidden;
        padding: 2px 8px 4px;
        position: relative;
        z-index: 1;
        background: transparent;
        user-select: none;
        contain: layout style;
      }
      .ag-sbr-section[hidden] {
        display: none !important;
      }
      .ag-sbr-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
        height: 26px;
        padding: 0 4px 0 6px;
        min-width: 0;
      }
      .ag-sbr-toggle {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
        flex: 1 1 auto;
        height: 24px;
        padding: 0;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.9));
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 500;
        line-height: 1;
        text-align: left;
        cursor: pointer;
        white-space: nowrap;
        overflow: hidden;
        transition: color 130ms ease;
      }
      .ag-sbr-toggle:hover {
        color: var(--foreground, #f4f4f5);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-toggle {
        color: var(--muted-foreground, #71717a);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-toggle:hover {
        color: var(--foreground, #18181b);
      }
      .ag-sbr-toggle:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: 1px;
      }
      .ag-sbr-header-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbr-header-count {
        font-size: 10.5px;
        font-variant-numeric: tabular-nums;
        opacity: 0.72;
        flex-shrink: 0;
      }
      .ag-sbr-chevron {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 13px;
        height: 13px;
        flex-shrink: 0;
        opacity: 0.75;
        transition: transform 140ms ease;
      }
      .ag-sbr-section[data-collapsed="true"] .ag-sbr-chevron {
        transform: rotate(-90deg);
      }
      .ag-sbr-cfg-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 3px;
        height: 20px;
        padding: 0 5px;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.85));
        font-family: inherit;
        font-size: 10.5px;
        font-variant-numeric: tabular-nums;
        line-height: 1;
        cursor: pointer;
        flex-shrink: 0;
        white-space: nowrap;
        transition: background-color 130ms ease, color 130ms ease;
      }
      .ag-sbr-cfg-btn:hover,
      .ag-sbr-cfg-btn[aria-expanded="true"] {
        background: var(--sidebar-muted, rgba(255, 255, 255, 0.08));
        color: var(--foreground, #f4f4f5);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-cfg-btn {
        color: var(--muted-foreground, #71717a);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-cfg-btn:hover,
      .ag-sbr-section[data-theme="light"] .ag-sbr-cfg-btn[aria-expanded="true"] {
        background: var(--sidebar-muted, rgba(15, 23, 42, 0.06));
        color: var(--foreground, #18181b);
      }
      .ag-sbr-cfg-btn:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: 1px;
      }

      /* 列表容器与单行会话项（严格适配 256px 窄侧栏，单行不折行） */
      .ag-sbr-list {
        display: flex;
        flex-direction: column;
        flex: 0 1 auto;
        min-height: 0;
        gap: 1px;
        max-height: min(42vh, 360px);
        overflow-y: auto;
        overflow-x: hidden;
        padding-bottom: 4px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.07);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-list {
        border-bottom-color: rgba(15, 23, 42, 0.08);
      }
      .ag-sbr-list[hidden] {
        display: none !important;
      }
      .ag-sbr-list::-webkit-scrollbar {
        width: 4px;
      }
      .ag-sbr-list::-webkit-scrollbar-track {
        background: transparent;
      }
      .ag-sbr-list::-webkit-scrollbar-thumb {
        background: rgba(255, 255, 255, 0.22);
        border-radius: 999px;
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-list::-webkit-scrollbar-thumb {
        background: rgba(15, 23, 42, 0.2);
      }

      .ag-sbr-row {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        height: 30px;
        min-height: 30px;
        padding: 0 8px;
        border-radius: 7px;
        background: transparent;
        color: var(--foreground, #e4e4e7);
        font-family: inherit;
        font-size: 13px;
        line-height: 1.3;
        cursor: pointer;
        user-select: none;
        outline: none;
        box-sizing: border-box;
        transition: background-color 130ms ease, color 130ms ease, box-shadow 130ms ease;
      }
      .ag-sbr-row[data-has-group="true"] {
        height: auto;
        min-height: 40px;
        padding: 4px 8px;
      }
      .ag-sbr-row:hover {
        background: var(--sidebar-muted, rgba(255, 255, 255, 0.07));
      }
      .ag-sbr-row[data-selected="true"] {
        background: var(--sidebar-secondary, rgba(255, 255, 255, 0.11));
      }
      .ag-sbr-row[data-ag-batch-selected="true"] {
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 14%, transparent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 34%, transparent);
      }
      .ag-sbr-row:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: -2px;
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-row {
        color: var(--foreground, #18181b);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-row:hover {
        background: var(--sidebar-muted, rgba(15, 23, 42, 0.05));
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-row[data-selected="true"] {
        background: var(--sidebar-secondary, rgba(15, 23, 42, 0.09));
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-row[data-ag-batch-selected="true"] {
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 12%, transparent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 30%, transparent);
      }
      .ag-sbr-row-left {
        display: flex;
        align-items: center;
        min-width: 0;
        flex: 1 1 auto;
        overflow: hidden;
      }
      .ag-sbr-row-main {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
        flex: 1 1 auto;
        overflow: hidden;
      }
      .ag-sbr-title {
        display: block;
        min-width: 0;
        flex: 1 1 auto;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbr-row-main .ag-sbr-title {
        flex: 0 0 auto;
        line-height: 1.28;
      }
      .ag-sbr-group {
        display: block;
        min-width: 0;
        font-size: 10.5px;
        line-height: 1.2;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.78));
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-group {
        color: var(--muted-foreground, rgba(82, 82, 91, 0.76));
      }
      .ag-sbr-row-right {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-shrink: 0;
        margin-left: 6px;
        min-width: 24px;
        min-height: 24px;
      }
      .ag-sbr-section[data-ag-batch-mode="true"] .ag-sbr-row-right {
        min-width: 0;
      }
      .ag-sbr-time {
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.78));
        white-space: nowrap;
        flex-shrink: 0;
        transition: opacity 120ms ease;
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-time {
        color: var(--muted-foreground, rgba(82, 82, 91, 0.78));
      }
      .ag-sbr-actions {
        position: absolute;
        top: 0;
        bottom: 0;
        right: 0;
        display: inline-flex;
        align-items: center;
        gap: 2px;
        opacity: 0;
        pointer-events: none;
        transition: opacity 120ms ease;
      }
      .ag-sbr-action-btn {
        display: none;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: #83868a;
        cursor: pointer;
        flex-shrink: 0;
        transition: color 130ms ease, background-color 130ms ease, transform 130ms ease;
      }
      .ag-sbr-row:hover .ag-sbr-action-btn,
      .ag-sbr-row:focus-within .ag-sbr-action-btn,
      .ag-sbr-row[data-menu-open="true"] .ag-sbr-action-btn {
        display: inline-flex;
      }
      .ag-sbr-action-btn:hover,
      .ag-sbr-action-btn:focus-visible,
      .ag-sbr-action-btn[aria-expanded="true"] {
        color: var(--foreground, #f4f4f5);
        background-color: rgba(128, 128, 128, 0.14);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-action-btn:hover,
      .ag-sbr-section[data-theme="light"] .ag-sbr-action-btn:focus-visible,
      .ag-sbr-section[data-theme="light"] .ag-sbr-action-btn[aria-expanded="true"] {
        color: var(--foreground, #18181b);
        background-color: rgba(128, 128, 128, 0.14);
      }
      .ag-sbr-action-btn:active {
        transform: scale(0.9);
      }
      .ag-sbr-action-btn:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: 1px;
      }
      .ag-sbr-row:hover .ag-sbr-actions:not(:empty),
      .ag-sbr-row:focus-within .ag-sbr-actions:not(:empty),
      .ag-sbr-row[data-menu-open="true"] .ag-sbr-actions:not(:empty) {
        position: static;
        opacity: 1;
        pointer-events: auto;
      }
      .ag-sbr-row:hover .ag-sbr-actions:not(:empty) + .ag-sbr-time,
      .ag-sbr-row:focus-within .ag-sbr-actions:not(:empty) + .ag-sbr-time,
      .ag-sbr-row[data-menu-open="true"] .ag-sbr-actions:not(:empty) + .ag-sbr-time {
        display: none;
        opacity: 0;
      }
      .ag-sbr-rename-input {
        width: 100%;
        min-width: 0;
        height: 22px;
        padding: 1px 6px;
        margin: 0;
        border-radius: 5px;
        border: 1px solid var(--border, rgba(255, 255, 255, 0.22));
        background: var(--background, rgba(0, 0, 0, 0.24));
        color: inherit;
        font-family: inherit;
        font-size: 13px;
        line-height: 1.25;
        outline: none !important;
        box-shadow: none !important;
        box-sizing: border-box;
      }
      .ag-sbr-rename-input:focus,
      .ag-sbr-rename-input:focus-visible {
        outline: none !important;
        box-shadow: none !important;
        border-color: var(--border, rgba(255, 255, 255, 0.34));
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-rename-input {
        border-color: var(--border, rgba(15, 23, 42, 0.2));
        background: var(--background, rgba(255, 255, 255, 0.94));
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-rename-input:focus,
      .ag-sbr-section[data-theme="light"] .ag-sbr-rename-input:focus-visible {
        outline: none !important;
        box-shadow: none !important;
        border-color: var(--border, rgba(15, 23, 42, 0.34));
      }
      .ag-sbr-row[data-renaming="true"] .ag-sbr-row-right {
        display: none !important;
      }
      .ag-sbr-section[data-ag-batch-mode="true"] .ag-sbr-actions {
        display: none !important;
      }
      .ag-sbr-section[data-ag-batch-mode="true"] .ag-sbr-row:hover .ag-sbr-time {
        display: inline !important;
        opacity: 1 !important;
      }
      .ag-sbr-empty {
        padding: 6px 8px;
        font-size: 11.5px;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.78));
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ag-sbr-row .ag-sb-status-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        margin-right: 6px;
        flex-shrink: 0;
        pointer-events: none;
      }
      .ag-sbr-row .ag-sb-status-icon .ag-status-pill-svg {
        width: 14px;
        height: 14px;
        display: block;
      }
      .ag-sbr-row .ag-sb-status-spacer {
        display: inline-block;
        width: 14px;
        height: 14px;
        margin-right: 6px;
        flex-shrink: 0;
        pointer-events: none;
      }

      /* Issue #500 动态背景激活期禁止冗余 GPU 合成层提升 */
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-section,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-row,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-row .ag-sb-status-icon,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-row .ag-sb-status-icon .ag-status-pill-svg {
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        transform: none;
        isolation: auto;
        backface-visibility: visible;
      }

      /* 注入至原生自定义菜单中的顶层入口项（复刻原生菜单项尺寸与悬停态） */
      .ag-sbr-menu-entry {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        width: 100%;
        min-height: 28px;
        padding: 5px 8px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        font-family: inherit;
        font-size: 13px;
        line-height: 1.3;
        text-align: left;
        cursor: pointer;
        user-select: none;
        outline: none;
        box-sizing: border-box;
      }
      .ag-sbr-menu-entry:hover,
      .ag-sbr-menu-entry[aria-expanded="true"],
      .ag-sbr-menu-entry:focus-visible {
        background: var(--accent, rgba(255, 255, 255, 0.08));
      }
      .ag-sbr-menu-entry[data-theme="light"]:hover,
      .ag-sbr-menu-entry[data-theme="light"][aria-expanded="true"],
      .ag-sbr-menu-entry[data-theme="light"]:focus-visible {
        background: var(--accent, rgba(15, 23, 42, 0.06));
      }
      .ag-sbr-menu-entry-left {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .ag-sbr-menu-entry-ico {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        opacity: 0.82;
        flex-shrink: 0;
      }
      .ag-sbr-menu-entry-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbr-menu-entry-right {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.88));
        font-size: 12px;
      }

      /* 原生风配置子菜单浮层 */
      .ag-sbr-submenu {
        position: fixed;
        z-index: 2147483646;
        width: 244px;
        max-width: calc(100vw - 16px);
        max-height: calc(100vh - 16px);
        overflow-y: auto;
        padding: 6px;
        border-radius: 10px;
        border: 1px solid var(--border, rgba(255, 255, 255, 0.12));
        background: var(--popover, #1e1f22);
        color: var(--popover-foreground, #f4f4f5);
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.42), 0 1px 2px rgba(0, 0, 0, 0.24);
        font-family: inherit;
        font-size: 12.5px;
        line-height: 1.35;
        user-select: none;
        box-sizing: border-box;
      }
      .ag-sbr-submenu[data-theme="light"] {
        border-color: var(--border, rgba(15, 23, 42, 0.12));
        background: var(--popover, #ffffff);
        color: var(--popover-foreground, #18181b);
        box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14), 0 1px 2px rgba(15, 23, 42, 0.08);
      }
      .ag-sbr-submenu[hidden] {
        display: none !important;
      }
      .ag-sbr-sub-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 30px;
        padding: 4px 7px;
        border-radius: 6px;
        cursor: pointer;
      }
      .ag-sbr-sub-row:hover {
        background: var(--accent, rgba(255, 255, 255, 0.07));
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-sub-row:hover {
        background: var(--accent, rgba(15, 23, 42, 0.05));
      }
      .ag-sbr-sub-row-label {
        font-size: 12.5px;
        font-weight: 450;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbr-sub-switch {
        position: relative;
        width: 30px;
        height: 17px;
        padding: 0;
        border: 0;
        border-radius: 999px;
        background: rgba(161, 161, 170, 0.34);
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 140ms ease;
      }
      .ag-sbr-sub-switch::after {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 13px;
        height: 13px;
        border-radius: 50%;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
        transition: transform 140ms ease;
      }
      .ag-sbr-sub-switch[aria-checked="true"] {
        background: var(--primary, #3274f6);
      }
      .ag-sbr-sub-switch[aria-checked="true"]::after {
        transform: translateX(13px);
      }
      .ag-sbr-sub-sep {
        height: 1px;
        margin: 5px 4px;
        background: rgba(255, 255, 255, 0.09);
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-sub-sep {
        background: rgba(15, 23, 42, 0.08);
      }
      .ag-sbr-sub-group-title {
        padding: 3px 7px 2px;
        font-size: 11px;
        font-weight: 500;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.85));
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-sub-group-title {
        color: var(--muted-foreground, #71717a);
      }
      .ag-sbr-limit-bar {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 4px 7px 5px;
      }
      .ag-sbr-presets {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .ag-sbr-preset-btn {
        flex: 1 1 0%;
        height: 24px;
        padding: 0 4px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.04);
        color: inherit;
        font-family: inherit;
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
        transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-preset-btn {
        border-color: rgba(15, 23, 42, 0.12);
        background: rgba(15, 23, 42, 0.03);
      }
      .ag-sbr-preset-btn:hover {
        background: rgba(255, 255, 255, 0.1);
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-preset-btn:hover {
        background: rgba(15, 23, 42, 0.08);
      }
      .ag-sbr-preset-btn[aria-pressed="true"] {
        border-color: var(--primary, #3274f6);
        background: color-mix(in srgb, var(--primary, #3274f6) 20%, transparent);
        color: var(--foreground, #ffffff);
        font-weight: 500;
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-preset-btn[aria-pressed="true"] {
        color: var(--primary, #2563eb);
      }
      .ag-sbr-stepper {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        height: 26px;
        padding: 2px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(255, 255, 255, 0.03);
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-stepper {
        border-color: rgba(15, 23, 42, 0.12);
        background: rgba(15, 23, 42, 0.02);
      }
      .ag-sbr-step-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 20px;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: inherit;
        font-size: 14px;
        line-height: 1;
        cursor: pointer;
      }
      .ag-sbr-step-btn:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.1);
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-step-btn:hover:not(:disabled) {
        background: rgba(15, 23, 42, 0.07);
      }
      .ag-sbr-step-btn:disabled {
        opacity: 0.35;
        cursor: not-allowed;
      }
      .ag-sbr-step-val {
        font-size: 12px;
        font-variant-numeric: tabular-nums;
        font-weight: 500;
        white-space: nowrap;
      }
      .ag-sbr-radio-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        width: 100%;
        min-height: 28px;
        padding: 4px 7px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        font-family: inherit;
        font-size: 12.5px;
        text-align: left;
        cursor: pointer;
      }
      .ag-sbr-radio-item:hover {
        background: var(--accent, rgba(255, 255, 255, 0.07));
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-radio-item:hover {
        background: var(--accent, rgba(15, 23, 42, 0.05));
      }
      .ag-sbr-radio-main {
        display: flex;
        flex-direction: column;
        min-width: 0;
        flex: 1 1 auto;
      }
      .ag-sbr-radio-hint {
        font-size: 10.5px;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.76));
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-radio-hint {
        color: var(--muted-foreground, #71717a);
      }
      .ag-sbr-radio-check {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        flex-shrink: 0;
        color: var(--primary, #3274f6);
        opacity: 0;
      }
      .ag-sbr-radio-item[aria-checked="true"] .ag-sbr-radio-check {
        opacity: 1;
      }
      .ag-sbr-hint-box {
        margin: 5px 4px 2px;
        padding: 6px 8px;
        border-radius: 7px;
        border: 1px solid rgba(245, 158, 11, 0.28);
        background: rgba(245, 158, 11, 0.1);
        color: #fcd34d;
        font-size: 11px;
        line-height: 1.4;
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-hint-box {
        border-color: rgba(217, 119, 6, 0.26);
        background: rgba(254, 243, 199, 0.72);
        color: #92400e;
      }

      html.ag-theme-switching .ag-sbr-section,
      html.ag-theme-switching .ag-sbr-section *,
      html.ag-theme-switching .ag-sbr-submenu,
      html.ag-theme-switching .ag-sbr-submenu * {
        transition: none !important;
      }
      @media (prefers-reduced-motion: reduce) {
        .ag-sbr-toggle,
        .ag-sbr-chevron,
        .ag-sbr-cfg-btn,
        .ag-sbr-row,
        .ag-sbr-time,
        .ag-sbr-actions,
        .ag-sbr-sub-switch,
        .ag-sbr-sub-switch::after {
          transition: none !important;
          animation: none !important;
        }
      }
    `;
  }

  function ensureStyles(doc) {
    if (!doc || !doc.head) return;
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = buildSidebarRecentCss();
    doc.head.appendChild(style);
  }

  function removeStyles(doc) {
    try { doc?.getElementById?.(STYLE_ID)?.remove?.(); } catch { }
  }

  function isSidebarListOwnScrollContainer(sidebarList, win) {
    if (!sidebarList) return false;
    if (sidebarList.getAttribute?.('data-sidebar-scroll-container') === 'true') return true;
    const parentEl = sidebarList.parentElement;
    if (parentEl && typeof parentEl.closest === 'function') {
      const outerScroller = parentEl.closest('[data-sidebar-scroll-container="true"]');
      if (outerScroller && outerScroller !== sidebarList) return false;
    }
    try {
      const cs = win?.getComputedStyle?.(sidebarList);
      if (cs) {
        const oy = String(cs.overflowY || cs.overflow || '').toLowerCase();
        if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return true;
      }
    } catch { }
    return true;
  }

  function findRecentSectionAnchor(doc, win) {
    if (!doc) return null;
    const sidebarList = doc.querySelector?.(SIDEBAR_LIST_SELECTOR) || null;
    if (sidebarList) {
      if (sidebarList.parentElement && sidebarList.parentElement !== doc.body && sidebarList.parentElement !== doc.documentElement) {
        const ownScroll = isSidebarListOwnScrollContainer(sidebarList, win);
        if (!ownScroll) {
          const boundsWrap = sidebarList.parentElement;
          const grandParent = boundsWrap.parentElement;
          const hasPluginBarInBounds = Array.from(boundsWrap.children || []).some((ch) => (
            ch && ch.nodeType === 1 && (
              ch.getAttribute?.('data-testid') === 'ag-sidebar-status-filter-bar'
              || ch.getAttribute?.('data-testid') === 'ag-sidebar-status-filter-results'
              || ch.classList?.contains?.('ag-sbm-header-bar')
            )
          ));
          if (!hasPluginBarInBounds && grandParent && grandParent !== doc.body && grandParent !== doc.documentElement) {
            return { parent: grandParent, beforeNode: boundsWrap, sidebarList, externalToScroll: false, ownScroll: false };
          }
          return { parent: boundsWrap, beforeNode: sidebarList, sidebarList, externalToScroll: false, ownScroll: false };
        }
        return { parent: sidebarList.parentElement, beforeNode: sidebarList, sidebarList, externalToScroll: true, ownScroll: true };
      }
      const firstReal = Array.from(sidebarList.children || []).find((ch) => {
        if (!ch || ch.nodeType !== 1) return false;
        if (ch.getAttribute?.('data-ag-sidebar-filter') === 'bar') return false;
        if (ch.getAttribute?.(RECENT_ATTR) === 'section') return false;
        return true;
      }) || null;
      return { parent: sidebarList, beforeNode: firstReal, sidebarList, externalToScroll: false, ownScroll: true };
    }
    const pinnedHeader = doc.querySelector?.('[data-testid="pinned-section-header"], [data-testid="sidebar-pinned-section"], [data-testid="pinned-conversations-section"]');
    if (pinnedHeader && pinnedHeader.parentElement) {
      return { parent: pinnedHeader.parentElement, beforeNode: pinnedHeader, sidebarList: null, externalToScroll: false };
    }
    const firstRow = doc.querySelector?.(NATIVE_ROW_SELECTOR);
    if (firstRow && firstRow.parentElement) {
      return { parent: firstRow.parentElement, beforeNode: firstRow, sidebarList: null, externalToScroll: false };
    }
    return null;
  }

  function createSidebarRecentController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);

    let enabled = options.enabled === true;
    let limit = clampRecentLimit(options.limit);
    let sortBy = normalizeRecentSortBy(options.sortBy);
    let scope = normalizeRecentScope(options.scope);
    let syncFilterLimit = options.syncFilterLimit === true;
    let collapsed = options.collapsed === true;
    let statusIconEnabled = options.statusIconEnabled === true;
    let statusReserveSpace = options.statusReserveSpace === true;
    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';
    let started = false;
    let disposed = false;

    let sectionEl = null;
    let submenuEl = null;
    let submenuAnchorEl = null;
    let submenuReturnFocusEl = null;
    let submenuNativeMenuEl = null;
    let submenuSource = '';
    let submenuCloseTimer = null;
    let submenuOpenTimer = null;
    let detachedWatchdogTimer = null;
    let detachedEnteredAt = 0;
    let lastSubmenuInteractAt = 0;
    let submenuPointerActive = false;
    const detachedIdleMs = Number.isFinite(Number(options.detachedSubmenuIdleMs))
      ? Math.max(40, Number(options.detachedSubmenuIdleMs))
      : 8000;
    const detachedMaxMs = Number.isFinite(Number(options.detachedSubmenuMaxMs))
      ? Math.max(detachedIdleMs, Number(options.detachedSubmenuMaxMs))
      : 20000;
    let nativeAutoPinDetected = false;
    let statusFilterYieldActive = false;
    let lastRenderSig = '';
    let lastRenderedIds = [];
    let unsubscribeQuickPin = null;
    let boundReduxStore = null;
    let unsubscribeRedux = null;
    let lastReduxSnap = null;
    let lastInPlaceProbeAt = 0;
    let reduxSyncTimerId = null;
    let lastReduxSyncAt = 0;
    let domObserver = null;
    let observerSuspended = false;
    let syncRafId = null;
    let syncTimerId = null;
    let relTimeIntervalId = null;
    let pendingHiddenSync = false;
    const chatStreamDetector = createChatStreamSubtreeDetector(doc);
    const actionTimers = new Set();
    const locallyRemovedIds = new Set();
    const renderedItemsById = new Map();
    let fallbackMenuHub = null;

    function resolveContextMenuHubApi() {
      if (typeof AGContextMenuHub !== 'undefined' && AGContextMenuHub) return AGContextMenuHub;
      if (rootScope && rootScope.AGContextMenuHub) return rootScope.AGContextMenuHub;
      if (win && win.AGContextMenuHub) return win.AGContextMenuHub;
      if (typeof require === 'function') {
        try { return require('./context-menu-hub.js'); } catch { }
      }
      return null;
    }

    function resolveMenuHubInstance() {
      const hubMod = resolveContextMenuHubApi();
      if (!hubMod) return null;
      if (typeof hubMod.getContextMenuHubForDocument === 'function') {
        const activeHub = hubMod.getContextMenuHubForDocument(doc);
        if (activeHub) return activeHub;
      }
      if (!fallbackMenuHub && typeof hubMod.createContextMenuHub === 'function') {
        fallbackMenuHub = hubMod.createContextMenuHub({
          document: doc,
          window: win,
          lang: currentLang,
          theme: currentTheme,
          getLang: () => currentLang,
          getTheme: () => currentTheme,
          hostActions: options.hostActions,
          getHostActions: options.getHostActions,
          hostContext: options.hostContext,
          getHostContext: options.getHostContext,
          getSessionStatus: (sid) => {
            if (typeof options.getSessionStatus === 'function') return options.getSessionStatus(sid);
            return getExplicitStatusSafe(getStatusMap(), sid);
          },
          onSetSessionStatus: (sid, stKey) => {
            if (typeof options.onSetSessionStatus === 'function') {
              options.onSetSessionStatus(sid, stKey);
              return;
            }
            if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.writeStatusMapToStorage === 'function') {
              const cur = { ...getStatusMap() };
              const norm = normalizeSessionIdKey(sid);
              if (norm) {
                cur[norm] = { status: stKey, updatedAt: Date.now(), source: 'manual' };
                AGSidebarStatus.writeStatusMapToStorage(cur, storage);
              }
            }
            lastRenderSig = '';
            syncAll();
          },
          onClearSessionStatus: (sid) => {
            if (typeof options.onClearSessionStatus === 'function') {
              options.onClearSessionStatus(sid);
              return;
            }
            if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.writeStatusMapToStorage === 'function') {
              const cur = { ...getStatusMap() };
              const norm = normalizeSessionIdKey(sid);
              delete cur[norm];
              delete cur[sid];
              AGSidebarStatus.writeStatusMapToStorage(cur, storage);
            }
            lastRenderSig = '';
            syncAll();
          },
          onExportSession: options.onExportSession
        });
      }
      return fallbackMenuHub;
    }

    const setTimeoutFn = (cb, ms) => (win?.setTimeout || setTimeout)(cb, ms);
    const clearTimeoutFn = (id) => (win?.clearTimeout || clearTimeout)(id);
    const setIntervalFn = (cb, ms) => (win?.setInterval || setInterval)(cb, ms);
    const clearIntervalFn = (id) => (win?.clearInterval || clearInterval)(id);
    const requestRafFn = () => win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
    const cancelRafFn = (id) => (win?.cancelAnimationFrame || cancelAnimationFrame)(id);

    function stopRelTimeTimer() {
      if (relTimeIntervalId !== null) {
        try { clearIntervalFn(relTimeIntervalId); } catch { }
        relTimeIntervalId = null;
      }
    }

    function ensureRelTimeTimer() {
      const shouldRun = started && !disposed && enabled && !collapsed && !isPageHiddenNow();
      if (!shouldRun) {
        stopRelTimeTimer();
        return;
      }
      if (relTimeIntervalId !== null) return;
      relTimeIntervalId = setIntervalFn(() => {
        if (disposed || !started || !enabled || collapsed || isPageHiddenNow()) {
          stopRelTimeTimer();
          return;
        }
        scheduleSync();
      }, 60000);
      if (relTimeIntervalId && typeof relTimeIntervalId.unref === 'function') {
        try { relTimeIntervalId.unref(); } catch { }
      }
    }

    function isPageHiddenNow() {
      try {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        if (isWindowMinimizedOffscreen(win || doc?.defaultView)) return true;
      } catch { }
      return false;
    }

    function isReducedMotionNow() {
      try { return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches); } catch { return false; }
    }

    function cancelPendingSync() {
      if (syncRafId !== null) {
        try { cancelRafFn(syncRafId); } catch { }
        syncRafId = null;
      }
      if (syncTimerId !== null) {
        try { clearTimeoutFn(syncTimerId); } catch { }
        syncTimerId = null;
      }
      clearReduxSyncTimer();
    }

    function clearReduxSyncTimer() {
      if (reduxSyncTimerId !== null) {
        try { clearTimeoutFn(reduxSyncTimerId); } catch { }
        reduxSyncTimerId = null;
      }
    }

    function hashTimestampFieldLite(raw) {
      if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
      if (raw && typeof raw === 'object') {
        const sec = Number(raw.seconds ?? raw.secs ?? 0);
        const nanos = Number(raw.nanos ?? raw.nanoseconds ?? 0);
        return (Number.isFinite(sec) ? sec * 1000 : 0) + (Number.isFinite(nanos) ? Math.floor(nanos / 1e6) : 0);
      }
      if (typeof raw === 'string' && raw.length > 0) {
        let h = raw.length;
        const start = Math.max(0, raw.length - 16);
        for (let i = start; i < raw.length; i += 1) {
          h = ((h * 31) + raw.charCodeAt(i)) | 0;
        }
        return h;
      }
      return 0;
    }

    function computeSummariesInPlaceDigest(summaries) {
      if (!summaries || typeof summaries !== 'object') return '';
      let count = 0;
      let lmAcc = 0;
      let crAcc = 0;
      let flags = 0;
      let titleAcc = 0;
      for (const k in summaries) {
        if (!Object.prototype.hasOwnProperty.call(summaries, k)) continue;
        count += 1;
        if (count > REDUX_INPLACE_LARGE_LIMIT) {
          return `large:${count}`;
        }
        const v = summaries[k];
        if (!v || typeof v !== 'object') continue;
        lmAcc += hashTimestampFieldLite(
          v.lastModifiedTime ?? v.lastActivityTime ?? v.updatedAt ?? v.lastActiveAt ?? v.annotations?.lastModifiedTime ?? v.annotations?.updatedAt
        );
        crAcc += hashTimestampFieldLite(
          v.createdTime ?? v.creationTime ?? v.createdAt ?? v.startTime ?? v.annotations?.createdTime ?? v.annotations?.createdAt
        );
        if (v.annotations?.archived === true || v.archived === true || v.isArchived === true) flags += 1;
        if (v.annotations?.pinned === true || v.pinned === true) flags += 10000;
        const t = v.annotations?.title || v.summary;
        if (typeof t === 'string' && t.length > 0) {
          titleAcc = ((titleAcc * 31) + t.length + t.charCodeAt(0) + t.charCodeAt(t.length - 1)) | 0;
        }
      }
      return `${count}:${lmAcc}:${crAcc}:${flags}:${titleAcc}`;
    }

    function computeTrackedSummariesSig(summaries) {
      if (!summaries || typeof summaries !== 'object') return '';
      const activeCid = resolveCurrentActiveRouteId();
      const ids = activeCid && !lastRenderedIds.includes(activeCid)
        ? [...lastRenderedIds, activeCid]
        : lastRenderedIds;
      if (ids.length === 0) return '';
      let out = '';
      for (let i = 0; i < ids.length; i += 1) {
        const id = ids[i];
        const v = summaries[id];
        if (!v || typeof v !== 'object') {
          out += `|${id}:-`;
          continue;
        }
        const lm = hashTimestampFieldLite(v.lastModifiedTime ?? v.lastActivityTime ?? v.updatedAt ?? v.lastActiveAt);
        const ar = (v.annotations?.archived === true || v.archived === true || v.isArchived === true) ? 1 : 0;
        const pn = (v.annotations?.pinned === true || v.pinned === true) ? 1 : 0;
        const tt = String(v.annotations?.title || v.summary || '');
        out += `|${id}:${lm}:${ar}:${pn}:${tt.length}`;
      }
      return out;
    }

    function readReduxTrackSnapshot(store, opts = {}) {
      if (!store || typeof store.getState !== 'function') return null;
      try {
        const st = store.getState();
        if (!st || typeof st !== 'object') return null;
        const ts = st.trajectorySummaries || null;
        const summaries = ts?.summaries || null;
        const ws = st.workspace || null;
        const wss = st.workspaces || null;
        const activeWs = st.activeWorkspace || null;
        const activeWsKey = `${ws?.activeWorkspaceUri || ws?.currentWorkspaceUri || wss?.activeWorkspaceUri || activeWs?.uri || activeWs?.path || ''}|${ws?.activeWorkspaceName || activeWs?.name || activeWs?.label || ''}`;
        const routePath = `${String(win?.location?.pathname || '')}${String(win?.location?.search || '')}|${resolveCurrentActiveRouteId()}`;
        const activeCid = String(
          st.activeCascadeId
          || st.currentCascadeId
          || st.activeConversationId
          || st.cascade?.activeCascadeId
          || st.navigation?.activeCascadeId
          || ''
        );
        const trackedSig = computeTrackedSummariesSig(summaries);
        const includeDigest = opts.includeDigest !== false;
        const inPlaceDigest = includeDigest ? computeSummariesInPlaceDigest(summaries) : null;
        return { ts, summaries, ws, wss, activeWs, activeWsKey, routePath, activeCid, trackedSig, inPlaceDigest };
      } catch {
        return null;
      }
    }

    function unbindReduxStore() {
      clearReduxSyncTimer();
      if (typeof unsubscribeRedux === 'function') {
        try { unsubscribeRedux(); } catch { }
      }
      unsubscribeRedux = null;
      boundReduxStore = null;
      lastReduxSnap = null;
      lastInPlaceProbeAt = 0;
    }

    function scheduleReduxSync() {
      if (disposed || !started || !enabled) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        suspendObserverForHidden();
        return;
      }
      const now = Date.now();
      const elapsed = now - lastReduxSyncAt;
      if (elapsed < 0 || elapsed >= REDUX_SYNC_THROTTLE_MS) {
        clearReduxSyncTimer();
        lastReduxSyncAt = now;
        scheduleSync();
        return;
      }
      if (reduxSyncTimerId !== null) return;
      reduxSyncTimerId = setTimeoutFn(() => {
        reduxSyncTimerId = null;
        if (disposed || !started || !enabled) return;
        if (isPageHiddenNow()) {
          pendingHiddenSync = true;
          return;
        }
        lastReduxSyncAt = Date.now();
        scheduleSync();
      }, Math.max(16, REDUX_SYNC_THROTTLE_MS - elapsed));
    }

    function bindReduxStore(nextStore) {
      if (!nextStore || typeof nextStore.subscribe !== 'function' || typeof nextStore.getState !== 'function') {
        return;
      }
      if (boundReduxStore === nextStore && typeof unsubscribeRedux === 'function') {
        lastReduxSnap = readReduxTrackSnapshot(nextStore, { includeDigest: true });
        return;
      }
      unbindReduxStore();
      boundReduxStore = nextStore;
      lastReduxSnap = readReduxTrackSnapshot(nextStore, { includeDigest: true });
      lastInPlaceProbeAt = Date.now();
      try {
        const unsub = nextStore.subscribe(() => {
          if (disposed || !started || !enabled) return;
          if (isPageHiddenNow()) {
            pendingHiddenSync = true;
            return;
          }
          const now = Date.now();
          const shouldProbeInPlace = !lastReduxSnap
            || !lastReduxSnap.inPlaceDigest
            || !lastReduxSnap.inPlaceDigest.startsWith('large:')
            || (now - lastInPlaceProbeAt) >= REDUX_SYNC_THROTTLE_MS
            || (now - lastInPlaceProbeAt) < 0;
          const nextSnap = readReduxTrackSnapshot(boundReduxStore, { includeDigest: shouldProbeInPlace });
          if (shouldProbeInPlace) lastInPlaceProbeAt = now;
          if (
            nextSnap
            && lastReduxSnap
            && nextSnap.ts === lastReduxSnap.ts
            && nextSnap.summaries === lastReduxSnap.summaries
            && nextSnap.ws === lastReduxSnap.ws
            && nextSnap.wss === lastReduxSnap.wss
            && nextSnap.activeWs === lastReduxSnap.activeWs
            && nextSnap.activeWsKey === lastReduxSnap.activeWsKey
            && nextSnap.routePath === lastReduxSnap.routePath
            && nextSnap.activeCid === lastReduxSnap.activeCid
            && nextSnap.trackedSig === lastReduxSnap.trackedSig
            && (!shouldProbeInPlace || nextSnap.inPlaceDigest === lastReduxSnap.inPlaceDigest)
          ) {
            return;
          }
          if (nextSnap && nextSnap.inPlaceDigest === null && lastReduxSnap) {
            nextSnap.inPlaceDigest = lastReduxSnap.inPlaceDigest;
          }
          lastReduxSnap = nextSnap;
          if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.invalidateHostSidebarContextCache === 'function') {
            AGSidebarStatus.invalidateHostSidebarContextCache(doc);
          }
          scheduleReduxSync();
        });
        unsubscribeRedux = typeof unsub === 'function' ? unsub : null;
      } catch {
        boundReduxStore = null;
        unsubscribeRedux = null;
        lastReduxSnap = null;
      }
    }

    function clearDetachedWatchdogTimer() {
      if (detachedWatchdogTimer !== null) {
        try { clearTimeoutFn(detachedWatchdogTimer); } catch { }
        detachedWatchdogTimer = null;
      }
    }

    function checkDetachedWatchdog() {
      if (disposed || !started || !submenuEl || submenuEl.isConnected === false || submenuSource !== 'detached-native') {
        clearDetachedWatchdogTimer();
        return;
      }
      const now = Date.now();
      const maxRemaining = (detachedEnteredAt + detachedMaxMs) - now;
      if (maxRemaining <= 0) {
        closeSubmenu();
        return;
      }
      if (submenuPointerActive) {
        scheduleDetachedWatchdog();
        return;
      }
      const idleBase = Math.max(lastSubmenuInteractAt, detachedEnteredAt);
      const idleRemaining = (idleBase + detachedIdleMs) - now;
      if (idleRemaining <= 0) {
        closeSubmenu();
        return;
      }
      scheduleDetachedWatchdog();
    }

    function scheduleDetachedWatchdog() {
      clearDetachedWatchdogTimer();
      if (disposed || !started || !submenuEl || submenuEl.isConnected === false || submenuSource !== 'detached-native') {
        return;
      }
      const now = Date.now();
      const maxRemaining = (detachedEnteredAt + detachedMaxMs) - now;
      if (maxRemaining <= 0) {
        closeSubmenu();
        return;
      }
      let delay;
      if (submenuPointerActive) {
        delay = Math.min(maxRemaining, Math.max(20, Math.min(detachedIdleMs, 250)));
      } else {
        const idleBase = Math.max(lastSubmenuInteractAt, detachedEnteredAt);
        const idleRemaining = (idleBase + detachedIdleMs) - now;
        if (idleRemaining <= 0) {
          closeSubmenu();
          return;
        }
        delay = Math.min(maxRemaining, idleRemaining);
      }
      detachedWatchdogTimer = setTimeoutFn(() => {
        detachedWatchdogTimer = null;
        checkDetachedWatchdog();
      }, Math.max(10, Math.round(delay)));
      if (detachedWatchdogTimer && typeof detachedWatchdogTimer.unref === 'function') {
        try { detachedWatchdogTimer.unref(); } catch { }
      }
    }

    function clearSubmenuTimers() {
      if (submenuCloseTimer !== null) {
        try { clearTimeoutFn(submenuCloseTimer); } catch { }
        submenuCloseTimer = null;
      }
      if (submenuOpenTimer !== null) {
        try { clearTimeoutFn(submenuOpenTimer); } catch { }
        submenuOpenTimer = null;
      }
      clearDetachedWatchdogTimer();
    }

    function clearActionTimers() {
      for (const tid of Array.from(actionTimers)) {
        try { clearTimeoutFn(tid); } catch { }
      }
      actionTimers.clear();
    }

    function getStatusMap() {
      if (typeof options.readStatusMap === 'function') {
        try { return options.readStatusMap() || {}; } catch { }
      }
      if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.readStatusMapFromStorage === 'function') {
        return AGSidebarStatus.readStatusMapFromStorage(storage);
      }
      return {};
    }

    function isPlaceholderSessionToken(rawId) {
      const token = String(rawId || '').trim().toLowerCase();
      return !token || token === '_new';
    }

    function findFocusedPaneIndexFromDom(panes) {
      const domDoc = doc || win?.document || null;
      if (!domDoc || !Array.isArray(panes) || panes.length <= 1) return -1;
      let views = [];
      try {
        if (typeof domDoc.querySelectorAll === 'function') {
          views = Array.from(domDoc.querySelectorAll('[data-testid="conversation-view"]') || []);
        } else if (typeof domDoc.querySelector === 'function') {
          const one = domDoc.querySelector('[data-testid="conversation-view"]');
          if (one) views = [one];
        }
      } catch {
        return -1;
      }
      if (views.length === 0) return -1;
      const connectedViews = views.filter((v) => v && v.isConnected !== false);
      const list = connectedViews.length > 0 ? connectedViews : views;
      for (let i = 0; i < list.length; i += 1) {
        const view = list[i];
        const focusedAttr = String(view?.getAttribute?.('data-focused') ?? view?.dataset?.focused ?? '').toLowerCase();
        if (focusedAttr !== 'true') continue;
        const viewSid = String(
          view.getAttribute?.('data-cascade-id')
          || view.getAttribute?.('data-conversation-id')
          || view.dataset?.cascadeId
          || ''
        ).trim();
        if (viewSid && !isPlaceholderSessionToken(viewSid)) {
          const normViewSid = normalizeSessionIdKey(viewSid);
          const matchedIdx = panes.findIndex((p) => !isPlaceholderSessionToken(p) && normalizeSessionIdKey(p) === normViewSid);
          if (matchedIdx >= 0) return matchedIdx;
        }
        if (i < panes.length) return i;
      }
      return -1;
    }

    function parseRecentRoutePanes(pathname) {
      const segMatch = String(pathname || '').match(/\/c\/([^/?#]+)/i);
      if (!segMatch || !segMatch[1]) return [];
      const rawSeg = segMatch[1];
      if (rawSeg.includes('+')) {
        return rawSeg.split('+').map((part) => {
          try { return decodeURIComponent(part).trim(); } catch { return String(part || '').trim(); }
        }).filter(Boolean);
      }
      let decoded = rawSeg;
      try { decoded = decodeURIComponent(rawSeg); } catch { }
      return decoded.includes('+')
        ? decoded.split('+').map((part) => part.trim()).filter(Boolean)
        : [decoded.trim()].filter(Boolean);
    }

    function resolveCurrentActiveRouteId() {
      const statusMod = (typeof AGSidebarStatus !== 'undefined' && AGSidebarStatus)
        || win?.AGSidebarStatus
        || null;
      if (statusMod && typeof statusMod.resolveActiveRouteSessionId === 'function') {
        return statusMod.resolveActiveRouteSessionId(win, doc);
      }
      try {
        let routerLoc = null;
        const tsr = win?.__TSR_ROUTER__;
        if (tsr && typeof tsr === 'object') {
          const st = (tsr.state && typeof tsr.state === 'object') ? tsr.state : null;
          const candidates = [tsr.pendingBuiltLocation, st?.pendingBuiltLocation, st?.pendingLocation, st?.location, st?.resolvedLocation];
          for (const loc of candidates) {
            if (loc && typeof loc === 'object') {
              routerLoc = loc;
              break;
            }
          }
        }
        const unwrapParam = (raw) => {
          if (raw == null || typeof raw !== 'string') return '';
          let val = raw.trim();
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
        };
        const readFocused = (src) => {
          if (src == null) return '';
          if (typeof src === 'string') {
            const qIdx = src.indexOf('?');
            const rawQs = qIdx >= 0 ? src.slice(qIdx + 1) : src;
            const hIdx = rawQs.indexOf('#');
            const cleanQs = hIdx >= 0 ? rawQs.slice(0, hIdx) : rawQs;
            if (!cleanQs) return '';
            try { return unwrapParam(new URLSearchParams(cleanQs).get('focused')); } catch { return ''; }
          }
          if (typeof src === 'object') return unwrapParam(src.focused);
          return '';
        };
        let focused = readFocused(routerLoc?.search)
          || readFocused(routerLoc?.searchStr)
          || readFocused(routerLoc?.href)
          || readFocused(win?.location?.search)
          || readFocused(win?.location?.href);
        if (focused) {
          try { focused = decodeURIComponent(focused); } catch { }
          if (isPlaceholderSessionToken(focused)) return '';
          return normalizeSessionIdKey(focused);
        }
        const pathname = String(
          (routerLoc && typeof routerLoc.pathname === 'string' && routerLoc.pathname)
            ? routerLoc.pathname
            : (win?.location?.pathname || '')
        );
        const panes = parseRecentRoutePanes(pathname);
        if (panes.length === 0) return '';
        if (panes.length === 1) {
          return isPlaceholderSessionToken(panes[0]) ? '' : normalizeSessionIdKey(panes[0]);
        }
        const focusedPaneIdx = findFocusedPaneIndexFromDom(panes);
        if (focusedPaneIdx >= 0 && focusedPaneIdx < panes.length) {
          const focusedPaneId = panes[focusedPaneIdx];
          return isPlaceholderSessionToken(focusedPaneId) ? '' : normalizeSessionIdKey(focusedPaneId);
        }
        const validPanes = panes.filter((p) => !isPlaceholderSessionToken(p));
        if (validPanes.length === 0) return '';
        return normalizeSessionIdKey(validPanes[0]);
      } catch {
        return '';
      }
    }

    function isStatusFilterCurrentlyActive() {
      if (statusFilterYieldActive) return true;
      if (typeof options.isStatusFilterActive === 'function') {
        try {
          return options.isStatusFilterActive() === true;
        } catch { }
      }
      if (!doc) return false;
      const resultsEl = doc.querySelector?.(FILTER_RESULTS_SELECTOR);
      if (resultsEl && resultsEl.isConnected !== false && resultsEl.hidden !== true && resultsEl.style?.display !== 'none') {
        return true;
      }
      const bannerEl = doc.querySelector?.('[data-testid="ag-sb-filter-banner"]');
      if (bannerEl && bannerEl.isConnected !== false && bannerEl.hidden !== true && bannerEl.style?.display !== 'none') {
        return true;
      }
      return false;
    }

    function emitConfigChange(patch) {
      if (typeof options.onConfigChange === 'function') {
        try { options.onConfigChange({ ...patch }); } catch { }
      }
    }

    function notifyRecentRendered(detail = {}) {
      if (typeof options.onRecentRendered === 'function') {
        try { options.onRecentRendered(detail); } catch { }
      }
      try {
        const target = win || doc;
        if (target && typeof target.dispatchEvent === 'function') {
          const EvtCtor = (win && typeof win.CustomEvent === 'function')
            ? win.CustomEvent
            : (typeof CustomEvent === 'function' ? CustomEvent : null);
          const evt = EvtCtor
            ? new EvtCtor('ag-sidebar-recent-rendered', { detail })
            : { type: 'ag-sidebar-recent-rendered', detail };
          target.dispatchEvent(evt);
        }
      } catch { }
    }

    function hasVisibleStatusFilterUi(parentEl) {
      if (!parentEl || typeof parentEl.querySelector !== 'function') return false;
      const bar = parentEl.querySelector(FILTER_BAR_SELECTOR);
      if (bar && bar.isConnected !== false && bar.hidden !== true) return true;
      const res = parentEl.querySelector(FILTER_RESULTS_SELECTOR);
      if (res && res.isConnected !== false && res.hidden !== true) return true;
      return false;
    }

    function releaseHostLayoutMarksIfUnused() {
      if (!doc) return;
      for (const wrap of Array.from(doc.querySelectorAll?.('[data-ag-sb-host-wrap="true"]') || [])) {
        if (hasVisibleStatusFilterUi(wrap)) continue;
        wrap?.removeAttribute?.('data-ag-sb-host-wrap');
        for (const sc of Array.from(wrap?.querySelectorAll?.('[data-ag-sb-host-scroll="true"]') || [])) {
          sc?.removeAttribute?.('data-ag-sb-host-scroll');
        }
      }
    }

    function collectCandidateSessions(hostCtx) {
      const archivedSet = new Set();
      const docOptState = getDocOptimisticState(doc);
      for (const id of docOptState.archived) {
        const norm = normalizeSessionIdKey(id);
        if (norm) archivedSet.add(norm);
      }
      for (const id of locallyRemovedIds) {
        const norm = normalizeSessionIdKey(id);
        if (norm) archivedSet.add(norm);
      }
      const extArchived = typeof options.getArchivedSessionIds === 'function' ? options.getArchivedSessionIds() : null;
      if (Array.isArray(extArchived)) {
        for (const id of extArchived) {
          const norm = normalizeSessionIdKey(id);
          if (norm) archivedSet.add(norm);
        }
      }
      if (Array.isArray(hostCtx?.archivedIds)) {
        for (const id of hostCtx.archivedIds) {
          const norm = normalizeSessionIdKey(id);
          if (norm) archivedSet.add(norm);
        }
      }

      const collectorMetaRaw = typeof options.getCollectorSessionMeta === 'function'
        ? options.getCollectorSessionMeta()
        : null;
      const getColMeta = (normId) => {
        if (!collectorMetaRaw || !normId) return null;
        if (collectorMetaRaw instanceof Map) return collectorMetaRaw.get(normId) || null;
        if (typeof collectorMetaRaw === 'object') return collectorMetaRaw[normId] || null;
        return null;
      };

      const candidateMap = new Map();
      let seq = 0;
      const mergeCandidate = (rawId, fields = {}) => {
        const clean = String(rawId || '').trim();
        const norm = normalizeSessionIdKey(clean);
        if (!norm || archivedSet.has(norm)) return;
        let rec = candidateMap.get(norm);
        if (!rec) {
          rec = {
            id: clean,
            normId: norm,
            title: '',
            groupLabel: '',
            groupId: '',
            workspaceUri: '',
            workspaceUris: [],
            pinned: false,
            lastActiveMs: 0,
            createdAtMs: 0,
            orderIndex: Number.isFinite(Number(fields.orderIndex)) ? Number(fields.orderIndex) : seq++
          };
          candidateMap.set(norm, rec);
        }
        if (fields.title && !rec.title) rec.title = String(fields.title).trim();
        if (fields.groupLabel && !rec.groupLabel) rec.groupLabel = String(fields.groupLabel).trim();
        if (fields.groupId && !rec.groupId) rec.groupId = String(fields.groupId).trim();
        const mergedWsUris = extractWorkspaceUrisListSafe([rec.workspaceUris, rec.workspaceUri, fields.workspaceUris, fields.workspaceUri]);
        if (mergedWsUris.length > 0) {
          rec.workspaceUris = mergedWsUris;
          if (!rec.workspaceUri) rec.workspaceUri = mergedWsUris[0];
        }
        if (fields.pinned === true) rec.pinned = true;
        const la = parseTimestampMsSafe(fields.lastActiveMs);
        if (la > rec.lastActiveMs) rec.lastActiveMs = la;
        const cr = parseTimestampMsSafe(fields.createdAtMs);
        if (cr > 0 && (rec.createdAtMs === 0 || cr < rec.createdAtMs)) rec.createdAtMs = cr;
      };

      const mergeCollectorFields = (col) => ({
        title: col?.title || '',
        groupLabel: col?.projectName || col?.project || col?.workspaceTag || '',
        groupId: col?.projectId || '',
        workspaceUris: extractWorkspaceUrisListSafe([col?.workspaceUris, col?.workspacePath, col?.workspaceUri]),
        lastActiveMs: parseTimestampMsSafe(col?.updatedAt ?? col?.lastActiveMs),
        createdAtMs: parseTimestampMsSafe(col?.createdAt || col?.firstTimestamp || col?.startedAt || 0)
      });

      if (Array.isArray(hostCtx?.unarchivedIds) && hostCtx.unarchivedIds.length > 0) {
        for (let i = 0; i < hostCtx.unarchivedIds.length; i += 1) {
          const cid = hostCtx.unarchivedIds[i];
          const norm = normalizeSessionIdKey(cid);
          if (!norm || archivedSet.has(norm)) continue;
          const m = hostCtx.metaById?.get?.(norm) || null;
          const col = getColMeta(norm);
          if (col?.archived === true) {
            archivedSet.add(norm);
            continue;
          }
          const colF = mergeCollectorFields(col);
          const wsUriBest = m?.workspaceUri || colF.workspaceUris[0] || '';
          mergeCandidate(m?.id || cid, {
            title: m?.title || hostCtx.titleById?.get?.(norm) || colF.title,
            groupLabel: resolveEffectiveGroupLabel(m?.groupLabel || hostCtx.groupLabelById?.get?.(norm) || colF.groupLabel, wsUriBest),
            groupId: m?.groupId || colF.groupId,
            workspaceUri: wsUriBest,
            workspaceUris: [...(m?.workspaceUris || []), ...colF.workspaceUris],
            pinned: Boolean(m?.pinned),
            lastActiveMs: Math.max(Number(m?.lastActiveMs || 0), colF.lastActiveMs),
            createdAtMs: parseTimestampMsSafe(m?.createdAtMs || colF.createdAtMs || 0),
            orderIndex: Number.isFinite(Number(m?.orderIndex)) ? Number(m.orderIndex) : i
          });
        }
      } else if (hostCtx?.metaById instanceof Map && hostCtx.metaById.size > 0) {
        for (const [normId, m] of hostCtx.metaById.entries()) {
          if (archivedSet.has(normId) || m?.isSubagent === true) continue;
          const col = getColMeta(normId);
          if (col?.archived === true) {
            archivedSet.add(normId);
            continue;
          }
          const colF = mergeCollectorFields(col);
          const wsUriBest = m.workspaceUri || colF.workspaceUris[0] || '';
          mergeCandidate(m.id || normId, {
            title: m.title || hostCtx.titleById?.get?.(normId) || colF.title,
            groupLabel: resolveEffectiveGroupLabel(m.groupLabel || hostCtx.groupLabelById?.get?.(normId) || colF.groupLabel, wsUriBest),
            groupId: m.groupId || colF.groupId,
            workspaceUri: wsUriBest,
            workspaceUris: [...(m.workspaceUris || []), ...colF.workspaceUris],
            pinned: Boolean(m.pinned),
            lastActiveMs: Math.max(Number(m.lastActiveMs || 0), colF.lastActiveMs),
            createdAtMs: parseTimestampMsSafe(m.createdAtMs || colF.createdAtMs || 0),
            orderIndex: m.orderIndex
          });
        }
      }

      const domRows = Array.from(doc?.querySelectorAll?.(NATIVE_ROW_SELECTOR) || []);
      const nowMs = Date.now();
      for (let i = 0; i < domRows.length; i += 1) {
        const row = domRows[i];
        const cid = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractRowSessionId === 'function')
          ? AGSidebarStatus.extractRowSessionId(row)
          : String(row.getAttribute?.('data-cascade-id') || '').trim();
        const norm = normalizeSessionIdKey(cid);
        if (!norm) continue;
        if (row.getAttribute?.('data-ag-batch-deleted') === 'true') {
          archivedSet.add(norm);
          candidateMap.delete(norm);
          continue;
        }
        if (archivedSet.has(norm)) continue;
        const titleEl = row.querySelector?.('[data-testid="conversation-title"], span.truncate, .truncate');
        const domTitle = String(titleEl?.textContent || '').replace(/\s+/g, ' ').trim();
        const rawDomPinned = row.getAttribute?.('data-pinned');
        const hasDomPinnedAttr = rawDomPinned === 'true' || rawDomPinned === 'false';
        const domPinned = rawDomPinned === 'true';
        const timeEl = row.querySelector?.('[data-ag-row-time="true"], .agy-row-status, time');
        const domRelTs = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.parseRelativeTimeToMs === 'function')
          ? AGSidebarStatus.parseRelativeTimeToMs(timeEl?.textContent || '', nowMs)
          : 0;
        const col = getColMeta(norm);
        const colF = mergeCollectorFields(col);
        const existing = candidateMap.get(norm);
        if (existing) {
          if (hasDomPinnedAttr) existing.pinned = domPinned;
          if (!existing.title && domTitle) existing.title = domTitle;
          if (!existing.lastActiveMs && domRelTs > 0) existing.lastActiveMs = domRelTs;
        } else {
          mergeCandidate(cid, {
            title: domTitle || colF.title,
            groupLabel: resolveEffectiveGroupLabel(colF.groupLabel, colF.workspaceUris[0] || ''),
            groupId: colF.groupId,
            workspaceUri: colF.workspaceUris[0] || '',
            workspaceUris: colF.workspaceUris,
            pinned: domPinned,
            lastActiveMs: Math.max(domRelTs, colF.lastActiveMs),
            createdAtMs: colF.createdAtMs,
            orderIndex: seq + i
          });
        }
      }

      if (candidateMap.size === 0 && typeof options.getFallbackCandidates === 'function') {
        try {
          const fb = options.getFallbackCandidates();
          if (Array.isArray(fb)) {
            for (let i = 0; i < fb.length; i += 1) {
              const item = fb[i];
              if (!item) continue;
              const fbWsList = extractWorkspaceUrisListSafe([item.workspaceUris, item.workspaceUri]);
              mergeCandidate(item.id || item.cascadeId, {
                ...item,
                groupLabel: resolveEffectiveGroupLabel(item.groupLabel, fbWsList[0] || item.workspaceUri || ''),
                workspaceUri: fbWsList[0] || item.workspaceUri || '',
                workspaceUris: fbWsList,
                orderIndex: i
              });
            }
          }
        } catch { }
      }

      let activeWorkspace = null;
      if (typeof options.getActiveWorkspace === 'function') {
        try {
          const extWs = options.getActiveWorkspace();
          if (typeof extWs === 'string' && extWs.trim()) {
            activeWorkspace = { uri: extWs.trim(), label: extractWorkspaceBaseName(extWs), groupId: '' };
          } else if (extWs && typeof extWs === 'object' && (extWs.uri || extWs.path || extWs.label || extWs.groupId)) {
            activeWorkspace = {
              uri: String(extWs.uri || extWs.path || '').trim(),
              label: String(extWs.label || '').trim(),
              groupId: String(extWs.groupId || '').trim()
            };
          }
        } catch { }
      }
      const activeRouteNorm = resolveCurrentActiveRouteId();
      if (!activeWorkspace && activeRouteNorm && candidateMap.has(activeRouteNorm)) {
        const curRec = candidateMap.get(activeRouteNorm);
        if (curRec.workspaceUri || curRec.groupLabel || curRec.groupId) {
          activeWorkspace = {
            uri: curRec.workspaceUri,
            label: curRec.groupLabel,
            groupId: curRec.groupId
          };
        }
      }
      if (!activeWorkspace && hostCtx?.activeWorkspace) {
        activeWorkspace = hostCtx.activeWorkspace;
      }

      for (const [normId, rec] of candidateMap.entries()) {
        if (docOptState.titles.has(normId)) {
          rec.title = docOptState.titles.get(normId);
        }
        if (docOptState.pinned.has(normId)) {
          rec.pinned = Boolean(docOptState.pinned.get(normId));
        }
        if (docOptState.unread.has(normId)) {
          rec.unread = Boolean(docOptState.unread.get(normId));
        }
      }

      return {
        candidates: Array.from(candidateMap.values()),
        archivedSet,
        activeWorkspace,
        activeRouteNorm
      };
    }

    function resolveRecentSplitPaneNavTarget(sid, extraRouter = null) {
      const statusMod = (typeof AGSidebarStatus !== 'undefined' && AGSidebarStatus)
        || win?.AGSidebarStatus
        || null;
      if (statusMod && typeof statusMod.resolveSplitPaneNavigationTarget === 'function') {
        return statusMod.resolveSplitPaneNavigationTarget(win, sid, extraRouter, doc);
      }
      const singlePath = `/c/${encodeURIComponent(sid)}`;
      const fallbackSingle = {
        inSplit: false,
        cascadeParam: sid,
        focused: '',
        pathname: singlePath,
        search: '',
        url: singlePath
      };
      if (!sid || isPlaceholderSessionToken(sid)) return fallbackSingle;
      try {
        let routerLoc = null;
        const routers = [];
        if (extraRouter && typeof extraRouter === 'object') routers.push(extraRouter);
        if (win?.__TSR_ROUTER__ && typeof win.__TSR_ROUTER__ === 'object' && win.__TSR_ROUTER__ !== extraRouter) {
          routers.push(win.__TSR_ROUTER__);
        }
        for (const r of routers) {
          const st = (r.state && typeof r.state === 'object') ? r.state : null;
          const candidates = [r.pendingBuiltLocation, st?.pendingBuiltLocation, st?.pendingLocation, st?.location, st?.resolvedLocation];
          for (const loc of candidates) {
            if (loc && typeof loc === 'object') {
              routerLoc = loc;
              break;
            }
          }
          if (routerLoc) break;
        }
        const pathname = String(
          (routerLoc && typeof routerLoc.pathname === 'string' && routerLoc.pathname)
            ? routerLoc.pathname
            : (win?.location?.pathname || '')
        );
        const panes = parseRecentRoutePanes(pathname);
        if (panes.length <= 1) return fallbackSingle;

        const unwrapParam = (raw) => {
          if (raw == null || typeof raw !== 'string') return '';
          let val = raw.trim();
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
        };
        const readFocused = (src) => {
          if (src == null) return '';
          if (typeof src === 'string') {
            const qIdx = src.indexOf('?');
            const rawQs = qIdx >= 0 ? src.slice(qIdx + 1) : src;
            const hIdx = rawQs.indexOf('#');
            const cleanQs = hIdx >= 0 ? rawQs.slice(0, hIdx) : rawQs;
            if (!cleanQs) return '';
            try { return unwrapParam(new URLSearchParams(cleanQs).get('focused')); } catch { return ''; }
          }
          if (typeof src === 'object') return unwrapParam(src.focused);
          return '';
        };
        let decodedFocused = readFocused(routerLoc?.search)
          || readFocused(routerLoc?.searchStr)
          || readFocused(routerLoc?.href)
          || readFocused(win?.location?.search)
          || readFocused(win?.location?.href);
        if (decodedFocused) {
          try { decodedFocused = decodeURIComponent(decodedFocused); } catch { }
        }
        const normSid = normalizeSessionIdKey(sid);
        const isFocusedPlaceholder = Boolean(decodedFocused) && isPlaceholderSessionToken(decodedFocused);
        const focusedNorm = (!decodedFocused || isFocusedPlaceholder)
          ? ''
          : normalizeSessionIdKey(decodedFocused);
        const existingIdx = panes.findIndex((p) => !isPlaceholderSessionToken(p) && normalizeSessionIdKey(p) === normSid);
        let nextPanes;
        let nextFocused;
        if (existingIdx >= 0) {
          nextPanes = panes.slice();
          nextFocused = panes[existingIdx] || sid;
        } else {
          let replaceIdx = -1;
          if (isFocusedPlaceholder) {
            replaceIdx = panes.findIndex((p) => isPlaceholderSessionToken(p));
          } else if (focusedNorm) {
            replaceIdx = panes.findIndex((p) => !isPlaceholderSessionToken(p) && normalizeSessionIdKey(p) === focusedNorm);
          } else {
            replaceIdx = findFocusedPaneIndexFromDom(panes);
            if (replaceIdx < 0) {
              const placeholderIdx = panes.findIndex((p) => isPlaceholderSessionToken(p));
              if (placeholderIdx >= 0) replaceIdx = placeholderIdx;
            }
          }
          if (replaceIdx < 0 || replaceIdx >= panes.length) replaceIdx = 0;
          nextPanes = panes.map((p, idx) => (idx === replaceIdx ? sid : p));
          nextFocused = sid;
        }
        const cascadeParam = nextPanes.join('+');
        const nextPathname = `/c/${nextPanes.map((p) => encodeURIComponent(p)).join('+')}`;
        let rawSearch = '';
        if (routerLoc && typeof routerLoc.searchStr === 'string' && routerLoc.searchStr) {
          rawSearch = routerLoc.searchStr;
        } else if (routerLoc && routerLoc.search && typeof routerLoc.search === 'object') {
          const tmp = new URLSearchParams();
          for (const [k, v] of Object.entries(routerLoc.search)) {
            if (v !== undefined && v !== null) tmp.set(k, typeof v === 'string' ? unwrapParam(v) : String(v));
          }
          rawSearch = tmp.toString();
        } else if (typeof win?.location?.search === 'string') {
          rawSearch = win.location.search;
        }
        const params = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch);
        params.set('focused', nextFocused);
        const nextSearch = `?${params.toString()}`;
        return {
          inSplit: true,
          cascadeParam,
          focused: nextFocused,
          pathname: nextPathname,
          search: nextSearch,
          url: `${nextPathname}${nextSearch}`
        };
      } catch {
        return fallbackSingle;
      }
    }

    function navigateToSession(sessionId, hostCtx) {
      if (typeof options.onNavigateSession === 'function') {
        try {
          const handled = options.onNavigateSession(sessionId, hostCtx);
          if (handled === true) return true;
        } catch { }
      }
      const statusMod = (typeof AGSidebarStatus !== 'undefined' && AGSidebarStatus)
        || win?.AGSidebarStatus
        || null;
      if (statusMod && typeof statusMod.navigateToConversation === 'function') {
        return statusMod.navigateToConversation(doc, win, sessionId, hostCtx);
      }
      const sid = String(sessionId || '').trim();
      const normSid = normalizeSessionIdKey(sid);
      if (!sid || isPlaceholderSessionToken(sid)) return false;
      const router = hostCtx?.router
        || (win?.__TSR_ROUTER__ && typeof win.__TSR_ROUTER__.navigate === 'function' ? win.__TSR_ROUTER__ : null);
      const navTarget = resolveRecentSplitPaneNavTarget(sid, router);
      if (!navTarget.inSplit) {
        try {
          const sidebarList = doc?.querySelector?.(SIDEBAR_LIST_SELECTOR);
          if (sidebarList && typeof sidebarList.querySelectorAll === 'function') {
            const domRows = Array.from(sidebarList.querySelectorAll(NATIVE_ROW_SELECTOR) || []);
            const matchedRow = domRows.find((r) => {
              const direct = String(r?.getAttribute?.('data-cascade-id') || '').trim();
              if (direct && !isPlaceholderSessionToken(direct)) return normalizeSessionIdKey(direct) === normSid;
              const link = r?.querySelector?.('a[href*="/c/"]');
              const href = String(link?.getAttribute?.('href') || '');
              const m = href.match(/\/c\/([^/?#+]+)/i);
              return (m && !isPlaceholderSessionToken(decodeURIComponent(m[1])))
                ? normalizeSessionIdKey(decodeURIComponent(m[1])) === normSid
                : false;
            });
            const linkEl = matchedRow?.querySelector?.('a[href]');
            if (linkEl && typeof linkEl.click === 'function') {
              linkEl.click();
              return true;
            }
          }
        } catch { }
      }
      const fallbackHistoryPush = () => {
        try {
          if (win?.history && typeof win.history.pushState === 'function') {
            const curFull = `${String(win.location?.pathname || '')}${String(win.location?.search || '')}`;
            if (curFull !== navTarget.url) {
              win.history.pushState({}, '', navTarget.url);
              if (typeof win.dispatchEvent === 'function') {
                const evt = typeof PopStateEvent === 'function'
                  ? new PopStateEvent('popstate')
                  : (typeof Event === 'function' ? new Event('popstate') : null);
                if (evt) win.dispatchEvent(evt);
              }
            }
            return true;
          }
        } catch { }
        return false;
      };
      try {
        if (router && typeof router.navigate === 'function') {
          const navOptions = navTarget.inSplit
            ? {
              to: '/c/$cascadeId',
              params: { cascadeId: navTarget.cascadeParam },
              search: (prev) => {
                const next = (prev && typeof prev === 'object') ? { ...prev } : {};
                next.focused = navTarget.focused;
                return next;
              }
            }
            : { to: '/c/$cascadeId', params: { cascadeId: sid } };
          const navRet = router.navigate(navOptions);
          if (navRet && typeof navRet.then === 'function') {
            navRet.catch(() => { fallbackHistoryPush(); });
          }
          return true;
        }
      } catch { }
      return fallbackHistoryPush();
    }

    const SUBMENU_FOCUSABLE_SELECTOR = 'button, [role="switch"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]';

    function getSubmenuFocusableItems(panel) {
      if (!panel || typeof panel.querySelectorAll !== 'function') return [];
      return Array.from(panel.querySelectorAll(SUBMENU_FOCUSABLE_SELECTOR) || []).filter((el) => {
        if (!el || el.disabled === true || el.hidden === true) return false;
        if (el.getAttribute?.('aria-disabled') === 'true') return false;
        return true;
      });
    }

    function focusElementSafely(el) {
      if (!el || typeof el.focus !== 'function') return false;
      try {
        el.focus({ preventScroll: true });
        return true;
      } catch {
        try {
          el.focus();
          return true;
        } catch {
          return false;
        }
      }
    }

    function focusFirstSubmenuItem(panel) {
      if (!panel) return false;
      const items = getSubmenuFocusableItems(panel);
      if (items.length > 0) {
        return focusElementSafely(items[0]);
      }
      return focusElementSafely(panel);
    }

    function handleSubmenuKeyDown(ev) {
      if (disposed || !started || !submenuEl || submenuEl.isConnected === false || !ev) return false;
      if (ev.__agSbrKeyHandled) return false;
      const key = String(ev.key || '');
      if (key === 'Escape') {
        ev.__agSbrKeyHandled = true;
        ev.preventDefault?.();
        ev.stopPropagation?.();
        ev.stopImmediatePropagation?.();
        closeSubmenu({ restoreFocus: true });
        return true;
      }
      if (key === 'ArrowLeft' && submenuSource === 'native-menu') {
        const tgt = ev.target;
        const activeEl = doc?.activeElement || null;
        const inside = Boolean(
          (tgt && (tgt === submenuEl || submenuEl.contains?.(tgt)))
          || (activeEl && (activeEl === submenuEl || submenuEl.contains?.(activeEl)))
        );
        if (inside) {
          ev.__agSbrKeyHandled = true;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          ev.stopImmediatePropagation?.();
          closeSubmenu({ restoreFocus: true });
          return true;
        }
      }
      if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') {
        return false;
      }
      const tgt = ev.target;
      const activeEl = doc?.activeElement || null;
      const inside = Boolean(
        (tgt && (tgt === submenuEl || submenuEl.contains?.(tgt)))
        || (activeEl && (activeEl === submenuEl || submenuEl.contains?.(activeEl)))
      );
      if (!inside) return false;
      const items = getSubmenuFocusableItems(submenuEl);
      if (items.length === 0) return false;
      ev.__agSbrKeyHandled = true;
      ev.preventDefault?.();
      ev.stopPropagation?.();
      ev.stopImmediatePropagation?.();
      lastSubmenuInteractAt = Date.now();
      if (submenuSource === 'detached-native') {
        scheduleDetachedWatchdog();
      }
      if (key === 'Home') {
        focusElementSafely(items[0]);
        return true;
      }
      if (key === 'End') {
        focusElementSafely(items[items.length - 1]);
        return true;
      }
      const currentEl = (activeEl && items.includes(activeEl))
        ? activeEl
        : ((tgt && items.includes(tgt)) ? tgt : null);
      const curIdx = currentEl ? items.indexOf(currentEl) : -1;
      let nextIdx;
      if (key === 'ArrowDown') {
        nextIdx = curIdx === -1 ? 0 : (curIdx + 1) % items.length;
      } else {
        nextIdx = curIdx === -1 ? (items.length - 1) : (curIdx - 1 + items.length) % items.length;
      }
      focusElementSafely(items[nextIdx]);
      return true;
    }

    function closeSubmenu(opts = null) {
      const shouldRestoreFocus = Boolean(opts && opts.restoreFocus === true);
      const returnTarget = (submenuAnchorEl && submenuAnchorEl.isConnected !== false)
        ? submenuAnchorEl
        : (submenuReturnFocusEl && submenuReturnFocusEl.isConnected !== false
          ? submenuReturnFocusEl
          : (sectionEl?.querySelector?.(`[data-testid="${CONFIG_TRIGGER_TESTID}"]`) || null));
      clearSubmenuTimers();
      submenuPointerActive = false;
      detachedEnteredAt = 0;
      if (submenuAnchorEl && typeof submenuAnchorEl.setAttribute === 'function') {
        try { submenuAnchorEl.setAttribute('aria-expanded', 'false'); } catch { }
      }
      if (submenuEl) {
        try { submenuEl.remove(); } catch { }
        submenuEl = null;
      }
      submenuAnchorEl = null;
      submenuReturnFocusEl = null;
      submenuNativeMenuEl = null;
      submenuSource = '';
      if (shouldRestoreFocus && returnTarget && returnTarget.isConnected !== false) {
        focusElementSafely(returnTarget);
      }
    }

    function resolveSidebarRightEdge(anchorEl) {
      let bestRight = 0;
      const candidates = [
        sectionEl,
        anchorEl?.closest?.(`[data-testid="${SECTION_TESTID}"]`),
        doc?.querySelector?.(SIDEBAR_LIST_SELECTOR),
        anchorEl?.closest?.('[role="navigation"], aside, [data-testid="left-sidebar"]'),
        anchorEl
      ];
      for (const cand of candidates) {
        if (!cand || cand.isConnected === false || typeof cand.getBoundingClientRect !== 'function') continue;
        try {
          const r = cand.getBoundingClientRect();
          if (r && r.width > 0 && r.width <= 640 && r.right > bestRight) {
            bestRight = r.right;
          }
        } catch { }
      }
      return bestRight;
    }

    function positionSubmenu(panel, anchorEl, sourceKind) {
      if (!panel || !anchorEl) return;
      const vw = Number(win?.innerWidth || 1280);
      const vh = Number(win?.innerHeight || 820);
      const panelW = Number(panel.offsetWidth || 244);
      const panelH = Number(panel.offsetHeight || 310);
      let left = 240;
      let top = 80;
      if (typeof anchorEl.getBoundingClientRect === 'function') {
        try {
          const rect = anchorEl.getBoundingClientRect();
          if (rect && (rect.width > 0 || rect.height > 0 || rect.left > 0 || rect.top > 0)) {
            if (sourceKind === 'native-menu') {
              const rightSide = rect.right + 6;
              if (rightSide + panelW <= vw - 8) {
                left = rightSide;
              } else {
                left = Math.max(8, rect.left - panelW - 6);
              }
              top = rect.top - 4;
            } else {
              const sidebarRight = resolveSidebarRightEdge(anchorEl);
              const outsideRight = Math.max(rect.right, sidebarRight) + 6;
              if (outsideRight + panelW <= vw - 8) {
                left = outsideRight;
                top = rect.top - 4;
              } else if (rect.left - panelW - 6 >= 8) {
                left = rect.left - panelW - 6;
                top = rect.top - 4;
              } else {
                left = Math.max(8, vw - panelW - 8);
                top = rect.bottom + 4;
              }
            }
          }
        } catch { }
      }
      top = Math.max(8, Math.min(top, Math.max(8, vh - panelH - 8)));
      left = Math.max(8, Math.min(left, Math.max(8, vw - panelW - 8)));
      if (panel.style) {
        panel.style.left = `${Math.round(left)}px`;
        panel.style.top = `${Math.round(top)}px`;
      }
    }

    function applyUserSettingPatch(patch) {
      let changed = false;
      const emitted = {};
      if (typeof patch.enabled === 'boolean' && patch.enabled !== enabled) {
        enabled = patch.enabled;
        emitted.sidebarRecentEnabled = enabled;
        changed = true;
      }
      if (patch.limit !== undefined) {
        const nextLimit = clampRecentLimit(patch.limit);
        if (nextLimit !== limit) {
          limit = nextLimit;
          emitted.sidebarRecentLimit = limit;
          changed = true;
        }
      }
      if (typeof patch.sortBy === 'string') {
        const nextSort = normalizeRecentSortBy(patch.sortBy);
        if (nextSort !== sortBy) {
          sortBy = nextSort;
          emitted.sidebarRecentSortBy = sortBy;
          changed = true;
        }
      }
      if (typeof patch.scope === 'string') {
        const nextScope = normalizeRecentScope(patch.scope);
        if (nextScope !== scope) {
          scope = nextScope;
          emitted.sidebarRecentScope = scope;
          changed = true;
        }
      }
      if (typeof patch.syncFilterLimit === 'boolean' && patch.syncFilterLimit !== syncFilterLimit) {
        syncFilterLimit = patch.syncFilterLimit;
        emitted.sidebarRecentSyncFilterLimit = syncFilterLimit;
        changed = true;
      }
      if (typeof patch.collapsed === 'boolean' && patch.collapsed !== collapsed) {
        collapsed = patch.collapsed;
        emitted.sidebarRecentCollapsed = collapsed;
        changed = true;
      }
      if (changed) {
        lastRenderSig = '';
        emitConfigChange(emitted);
        updateInjectedMenuEntrySummaries();
        if (submenuEl && submenuEl.isConnected !== false) {
          renderSubmenuContent(submenuEl);
        }
        syncAll();
      }
      return changed;
    }

    function renderSubmenuContent(panel) {
      if (!panel || !doc) return;
      const prevScrollTop = Number(panel.scrollTop || 0);
      const activeBefore = doc.activeElement || null;
      const focusedTestId = (activeBefore && panel.contains?.(activeBefore))
        ? String(activeBefore.getAttribute?.('data-testid') || '')
        : '';
      const copy = getSidebarRecentCopy(currentLang);
      setAttrIfChanged(panel, 'data-theme', currentTheme);

      const children = [];

      const toggleRow = doc.createElement('div');
      toggleRow.className = 'ag-sbr-sub-row';
      toggleRow.setAttribute('data-testid', 'ag-sbr-sub-toggle-row');
      const toggleLbl = doc.createElement('span');
      toggleLbl.className = 'ag-sbr-sub-row-label';
      toggleLbl.textContent = copy.toggleShowLabel;
      const toggleSw = doc.createElement('button');
      toggleSw.type = 'button';
      toggleSw.className = 'ag-sbr-sub-switch';
      toggleSw.setAttribute('role', 'switch');
      toggleSw.setAttribute('aria-checked', enabled ? 'true' : 'false');
      toggleSw.setAttribute('aria-label', copy.toggleShowLabel);
      toggleSw.setAttribute('data-testid', 'ag-sbr-sub-enabled-switch');
      const doToggleEnabled = (ev) => {
        ev?.stopPropagation?.();
        applyUserSettingPatch({ enabled: !enabled });
      };
      toggleSw.addEventListener('click', doToggleEnabled);
      toggleRow.addEventListener('click', doToggleEnabled);
      toggleRow.appendChild(toggleLbl);
      toggleRow.appendChild(toggleSw);
      children.push(toggleRow);

      const sep1 = doc.createElement('div');
      sep1.className = 'ag-sbr-sub-sep';
      children.push(sep1);

      const limitTitle = doc.createElement('div');
      limitTitle.className = 'ag-sbr-sub-group-title';
      limitTitle.textContent = copy.limitSectionLabel;
      children.push(limitTitle);

      const limitBar = doc.createElement('div');
      limitBar.className = 'ag-sbr-limit-bar';

      const presetsWrap = doc.createElement('div');
      presetsWrap.className = 'ag-sbr-presets';
      for (const presetN of LIMIT_PRESETS) {
        const pBtn = doc.createElement('button');
        pBtn.type = 'button';
        pBtn.className = 'ag-sbr-preset-btn';
        pBtn.setAttribute('data-testid', `ag-sbr-sub-limit-${presetN}`);
        pBtn.setAttribute('aria-pressed', limit === presetN ? 'true' : 'false');
        pBtn.textContent = String(presetN);
        pBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applyUserSettingPatch({ limit: presetN, ...(enabled ? {} : { enabled: true }) });
        });
        presetsWrap.appendChild(pBtn);
      }

      const stepper = doc.createElement('div');
      stepper.className = 'ag-sbr-stepper';
      const decBtn = doc.createElement('button');
      decBtn.type = 'button';
      decBtn.className = 'ag-sbr-step-btn';
      decBtn.setAttribute('data-testid', 'ag-sbr-sub-limit-dec');
      decBtn.setAttribute('aria-label', copy.limitDecreaseAria);
      decBtn.textContent = '−';
      decBtn.disabled = limit <= 1;
      decBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        applyUserSettingPatch({ limit: limit - 1, ...(enabled ? {} : { enabled: true }) });
      });

      const valEl = doc.createElement('span');
      valEl.className = 'ag-sbr-step-val';
      valEl.setAttribute('data-testid', 'ag-sbr-sub-limit-value');
      valEl.textContent = `${limit} ${copy.limitUnit}`;

      const incBtn = doc.createElement('button');
      incBtn.type = 'button';
      incBtn.className = 'ag-sbr-step-btn';
      incBtn.setAttribute('data-testid', 'ag-sbr-sub-limit-inc');
      incBtn.setAttribute('aria-label', copy.limitIncreaseAria);
      incBtn.textContent = '+';
      incBtn.disabled = limit >= 30;
      incBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        applyUserSettingPatch({ limit: limit + 1, ...(enabled ? {} : { enabled: true }) });
      });

      stepper.appendChild(decBtn);
      stepper.appendChild(valEl);
      stepper.appendChild(incBtn);
      limitBar.appendChild(presetsWrap);
      limitBar.appendChild(stepper);
      children.push(limitBar);

      const sep2 = doc.createElement('div');
      sep2.className = 'ag-sbr-sub-sep';
      children.push(sep2);

      const sortTitle = doc.createElement('div');
      sortTitle.className = 'ag-sbr-sub-group-title';
      sortTitle.textContent = copy.sortSectionLabel;
      children.push(sortTitle);

      const sortOptions = [
        { val: 'last_active', label: copy.sortLastActive, hint: '' },
        { val: 'created_at', label: copy.sortCreatedAt, hint: '' },
        { val: 'status_priority', label: copy.sortStatusPriority, hint: copy.sortStatusPriorityHint }
      ];
      for (const opt of sortOptions) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ag-sbr-radio-item';
        btn.setAttribute('role', 'menuitemradio');
        btn.setAttribute('aria-checked', sortBy === opt.val ? 'true' : 'false');
        btn.setAttribute('data-testid', `ag-sbr-sub-sort-${opt.val}`);
        const mainSpan = doc.createElement('span');
        mainSpan.className = 'ag-sbr-radio-main';
        const lblSpan = doc.createElement('span');
        lblSpan.textContent = opt.label;
        mainSpan.appendChild(lblSpan);
        if (opt.hint) {
          const hintSpan = doc.createElement('span');
          hintSpan.className = 'ag-sbr-radio-hint';
          hintSpan.textContent = opt.hint;
          mainSpan.appendChild(hintSpan);
        }
        const chk = doc.createElement('span');
        chk.className = 'ag-sbr-radio-check';
        chk.innerHTML = ICONS_SVG.check;
        btn.appendChild(mainSpan);
        btn.appendChild(chk);
        btn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applyUserSettingPatch({ sortBy: opt.val });
        });
        children.push(btn);
      }

      const sep3 = doc.createElement('div');
      sep3.className = 'ag-sbr-sub-sep';
      children.push(sep3);

      const scopeTitle = doc.createElement('div');
      scopeTitle.className = 'ag-sbr-sub-group-title';
      scopeTitle.textContent = copy.scopeSectionLabel;
      children.push(scopeTitle);

      const scopeOptions = [
        { val: 'all', label: copy.scopeAll },
        { val: 'current_project', label: copy.scopeCurrentProject }
      ];
      for (const opt of scopeOptions) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ag-sbr-radio-item';
        btn.setAttribute('role', 'menuitemradio');
        btn.setAttribute('aria-checked', scope === opt.val ? 'true' : 'false');
        btn.setAttribute('data-testid', `ag-sbr-sub-scope-${opt.val}`);
        const lblSpan = doc.createElement('span');
        lblSpan.textContent = opt.label;
        const chk = doc.createElement('span');
        chk.className = 'ag-sbr-radio-check';
        chk.innerHTML = ICONS_SVG.check;
        btn.appendChild(lblSpan);
        btn.appendChild(chk);
        btn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applyUserSettingPatch({ scope: opt.val });
        });
        children.push(btn);
      }

      const sep4 = doc.createElement('div');
      sep4.className = 'ag-sbr-sub-sep';
      children.push(sep4);

      const syncRow = doc.createElement('div');
      syncRow.className = 'ag-sbr-sub-row';
      syncRow.setAttribute('data-testid', 'ag-sbr-sub-sync-filter-row');
      const syncLbl = doc.createElement('span');
      syncLbl.className = 'ag-sbr-sub-row-label';
      const syncText = formatStr(copy.syncFilterLabel, { n: limit });
      syncLbl.textContent = syncText;
      syncLbl.title = syncText;
      const syncSw = doc.createElement('button');
      syncSw.type = 'button';
      syncSw.className = 'ag-sbr-sub-switch';
      syncSw.setAttribute('role', 'switch');
      syncSw.setAttribute('aria-checked', syncFilterLimit ? 'true' : 'false');
      syncSw.setAttribute('aria-label', syncText);
      syncSw.setAttribute('data-testid', 'ag-sbr-sub-sync-filter-switch');
      const doToggleSync = (ev) => {
        ev?.stopPropagation?.();
        applyUserSettingPatch({ syncFilterLimit: !syncFilterLimit });
      };
      syncSw.addEventListener('click', doToggleSync);
      syncRow.addEventListener('click', doToggleSync);
      syncRow.appendChild(syncLbl);
      syncRow.appendChild(syncSw);
      children.push(syncRow);

      if (nativeAutoPinDetected && enabled) {
        const hintBox = doc.createElement('div');
        hintBox.className = 'ag-sbr-hint-box';
        hintBox.setAttribute('data-testid', 'ag-sbr-autopin-hint');
        hintBox.textContent = copy.autoPinConflictHint;
        children.push(hintBox);
      }

      if (typeof panel.replaceChildren === 'function') {
        panel.replaceChildren(...children);
      } else {
        panel.innerHTML = '';
        for (const ch of children) panel.appendChild(ch);
      }
      if (prevScrollTop > 0) {
        try { panel.scrollTop = prevScrollTop; } catch { }
      }
      if (focusedTestId) {
        const restored = panel.querySelector?.(`[data-testid="${focusedTestId}"]`);
        if (restored && !restored.disabled && restored.getAttribute?.('aria-disabled') !== 'true') {
          focusElementSafely(restored);
        } else {
          focusFirstSubmenuItem(panel);
        }
      }
    }

    function openSubmenuForAnchor(anchorEl, sourceKind, nativeMenuEl = null, openOpts = null) {
      if (!doc || !doc.body || !anchorEl) return;
      ensureStyles(doc);
      clearSubmenuTimers();
      if (nativeMenuEl) {
        nativeAutoPinDetected = detectNativeAutoPinEnabled(nativeMenuEl);
      }
      if (submenuAnchorEl && submenuAnchorEl !== anchorEl) {
        try { submenuAnchorEl.setAttribute?.('aria-expanded', 'false'); } catch { }
      }
      submenuAnchorEl = anchorEl;
      submenuReturnFocusEl = anchorEl;
      submenuNativeMenuEl = nativeMenuEl;
      submenuSource = sourceKind;
      detachedEnteredAt = 0;
      anchorEl.setAttribute?.('aria-expanded', 'true');

      const copy = getSidebarRecentCopy(currentLang);
      if (!submenuEl || submenuEl.isConnected === false) {
        submenuEl = doc.createElement('div');
        submenuEl.className = 'ag-sbr-submenu';
        submenuEl.tabIndex = -1;
        submenuEl.setAttribute('data-testid', SUBMENU_TESTID);
        submenuEl.setAttribute('role', 'menu');
        submenuEl.setAttribute('aria-label', copy.menuEntryLabel);
        submenuEl.setAttribute(RECENT_ATTR, 'submenu');
        markPluginOwned(submenuEl);
        const touchDetachedActivity = () => {
          lastSubmenuInteractAt = Date.now();
          if (submenuSource === 'detached-native') {
            scheduleDetachedWatchdog();
          }
        };
        const shouldPreventSubmenuFocusLoss = (ev) => {
          const rawTarget = ev?.target;
          if (!rawTarget || rawTarget === submenuEl) return false;
          const target = rawTarget.nodeType === 3 ? rawTarget.parentElement : rawTarget;
          if (!target || target === submenuEl || typeof target.closest !== 'function') return false;
          const interactive = target.closest(
            'button, [role="switch"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], .ag-sbr-sub-row'
          );
          return Boolean(interactive && submenuEl.contains?.(interactive));
        };
        submenuEl.addEventListener('pointerdown', (ev) => {
          submenuPointerActive = true;
          touchDetachedActivity();
          if (shouldPreventSubmenuFocusLoss(ev)) {
            ev?.preventDefault?.();
          }
        }, true);
        submenuEl.addEventListener('pointerdown', (ev) => {
          submenuPointerActive = true;
          touchDetachedActivity();
          ev?.stopPropagation?.();
          if (shouldPreventSubmenuFocusLoss(ev)) {
            ev?.preventDefault?.();
          }
        });
        submenuEl.addEventListener('mousedown', (ev) => {
          touchDetachedActivity();
          ev?.stopPropagation?.();
          if (shouldPreventSubmenuFocusLoss(ev)) {
            ev?.preventDefault?.();
          }
        });
        submenuEl.addEventListener('scroll', () => {
          touchDetachedActivity();
        });
        submenuEl.addEventListener('wheel', () => {
          touchDetachedActivity();
        }, { passive: true });
        submenuEl.addEventListener('focusin', (ev) => {
          touchDetachedActivity();
          ev?.stopPropagation?.();
        });
        submenuEl.addEventListener('click', (ev) => {
          touchDetachedActivity();
          ev?.stopPropagation?.();
        });
        submenuEl.addEventListener('keydown', (ev) => {
          handleSubmenuKeyDown(ev);
        });
        submenuEl.addEventListener('mouseenter', () => {
          if (submenuSource === 'detached-native') {
            touchDetachedActivity();
          } else {
            clearSubmenuTimers();
          }
        });
        submenuEl.addEventListener('mouseleave', () => {
          if (submenuSource === 'native-menu' && submenuNativeMenuEl && submenuNativeMenuEl.isConnected !== false) {
            scheduleCloseSubmenu(220);
          }
        });
        doc.body.appendChild(submenuEl);
      } else {
        setAttrIfChanged(submenuEl, 'aria-label', copy.menuEntryLabel);
      }
      renderSubmenuContent(submenuEl);
      positionSubmenu(submenuEl, anchorEl, sourceKind);
      if (!openOpts || openOpts.autoFocus !== false) {
        focusFirstSubmenuItem(submenuEl);
      }
    }

    function scheduleCloseSubmenu(delayMs = 160) {
      clearSubmenuTimers();
      submenuCloseTimer = setTimeoutFn(() => {
        submenuCloseTimer = null;
        if (!disposed) closeSubmenu();
      }, delayMs);
    }

    function formatEntrySummaryText(copy) {
      return enabled ? formatStr(copy.menuSummaryCount, { n: limit }) : copy.menuSummaryOff;
    }

    function updateInjectedMenuEntrySummaries() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      const copy = getSidebarRecentCopy(currentLang);
      const summaryText = formatEntrySummaryText(copy);
      for (const entry of Array.from(doc.querySelectorAll(`[${MENU_ENTRY_ATTR}="true"]`) || [])) {
        setAttrIfChanged(entry, 'data-theme', currentTheme);
        const lbl = entry.querySelector?.('.ag-sbr-menu-entry-label');
        if (lbl) lbl.textContent = copy.menuEntryLabel;
        const val = entry.querySelector?.('[data-testid="ag-sbr-menu-entry-summary"]');
        if (val) val.textContent = summaryText;
      }
    }

    function injectIntoNativeCustomizerMenu(menuEl) {
      if (!doc || !menuEl || menuEl.isConnected === false) return null;
      ensureStyles(doc);
      const copy = getSidebarRecentCopy(currentLang);
      nativeAutoPinDetected = detectNativeAutoPinEnabled(menuEl);

      let entry = typeof menuEl.querySelector === 'function'
        ? menuEl.querySelector(`[${MENU_ENTRY_ATTR}="true"]`)
        : null;
      if (entry && entry.isConnected !== false) {
        updateInjectedMenuEntrySummaries();
        return entry;
      }

      const insertion = findNativeMenuInsertionPoint(menuEl);
      if (!insertion || !insertion.parent) return null;

      entry = doc.createElement('button');
      entry.type = 'button';
      entry.className = 'ag-sbr-menu-entry';
      entry.setAttribute(MENU_ENTRY_ATTR, 'true');
      entry.setAttribute('data-testid', 'ag-sidebar-recent-menu-entry');
      entry.setAttribute('role', 'menuitem');
      entry.setAttribute('aria-haspopup', 'menu');
      entry.setAttribute('aria-expanded', 'false');
      entry.setAttribute('data-theme', currentTheme);
      markPluginOwned(entry);

      const leftSpan = doc.createElement('span');
      leftSpan.className = 'ag-sbr-menu-entry-left';
      const icoSpan = doc.createElement('span');
      icoSpan.className = 'ag-sbr-menu-entry-ico';
      icoSpan.innerHTML = ICONS_SVG.clock;
      const lblSpan = doc.createElement('span');
      lblSpan.className = 'ag-sbr-menu-entry-label';
      lblSpan.textContent = copy.menuEntryLabel;
      leftSpan.appendChild(icoSpan);
      leftSpan.appendChild(lblSpan);

      const rightSpan = doc.createElement('span');
      rightSpan.className = 'ag-sbr-menu-entry-right';
      const sumSpan = doc.createElement('span');
      sumSpan.setAttribute('data-testid', 'ag-sbr-menu-entry-summary');
      sumSpan.textContent = formatEntrySummaryText(copy);
      const chevSpan = doc.createElement('span');
      chevSpan.innerHTML = ICONS_SVG.chevronRight;
      rightSpan.appendChild(sumSpan);
      rightSpan.appendChild(chevSpan);

      entry.appendChild(leftSpan);
      entry.appendChild(rightSpan);

      entry.addEventListener('pointerdown', (ev) => { ev?.stopPropagation?.(); });
      entry.addEventListener('mousedown', (ev) => { ev?.stopPropagation?.(); });
      entry.addEventListener('mouseenter', () => {
        clearSubmenuTimers();
        submenuOpenTimer = setTimeoutFn(() => {
          submenuOpenTimer = null;
          if (!disposed && entry.isConnected !== false) {
            openSubmenuForAnchor(entry, 'native-menu', menuEl, { autoFocus: false });
          }
        }, 90);
      });
      entry.addEventListener('mouseleave', () => {
        if (submenuOpenTimer !== null) {
          clearTimeoutFn(submenuOpenTimer);
          submenuOpenTimer = null;
        }
        if (submenuSource === 'native-menu' && submenuAnchorEl === entry) {
          scheduleCloseSubmenu(220);
        }
      });
      entry.addEventListener('keydown', (ev) => {
        if (!ev) return;
        if (ev.key === 'ArrowRight' || ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          openSubmenuForAnchor(entry, 'native-menu', menuEl, { autoFocus: true });
        }
      });
      entry.addEventListener('click', (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        if (submenuEl && submenuEl.isConnected !== false && submenuAnchorEl === entry) {
          closeSubmenu({ restoreFocus: true });
        } else {
          openSubmenuForAnchor(entry, 'native-menu', menuEl, { autoFocus: true });
        }
      });

      if (insertion.beforeNode && insertion.beforeNode.parentElement === insertion.parent) {
        insertion.parent.insertBefore(entry, insertion.beforeNode);
      } else {
        insertion.parent.appendChild(entry);
      }
      return entry;
    }

    function handleNativeMenuClosed() {
      if (submenuSource !== 'native-menu' || !submenuEl) return;

      if (submenuPointerActive || (Date.now() - lastSubmenuInteractAt) < 400) {
        submenuNativeMenuEl = null;
        submenuAnchorEl = null;
        submenuSource = 'detached-native';
        detachedEnteredAt = Date.now();
        clearSubmenuTimers();
        scheduleDetachedWatchdog();
        return;
      }
      closeSubmenu();
    }

    function scanNativeCustomizerMenus() {
      if (disposed || !started || !doc || typeof doc.querySelectorAll !== 'function') return 0;
      const rawCandidates = Array.from(doc.querySelectorAll(NATIVE_MENU_CANDIDATE_SELECTOR) || []);
      const seen = new Set();
      const matched = [];
      for (const el of rawCandidates) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        if (detectNativeSidebarCustomizerMenu(el, win)) matched.push(el);
      }
      const leafMenus = matched.filter((el) => !matched.some((other) => other !== el && typeof el.contains === 'function' && el.contains(other)));
      let injectedCount = 0;
      let activeNativeMenuStillOpen = false;
      for (const el of leafMenus) {
        if (el === submenuNativeMenuEl) activeNativeMenuStillOpen = true;
        if (injectIntoNativeCustomizerMenu(el)) injectedCount += 1;
      }
      if (submenuSource === 'native-menu' && submenuEl && !activeNativeMenuStillOpen) {
        if (!submenuNativeMenuEl || submenuNativeMenuEl.isConnected === false || isElementHiddenOrClosed(submenuNativeMenuEl)) {
          handleNativeMenuClosed();
        }
      }
      return injectedCount;
    }

    function removeSectionDom() {
      if (sectionEl) {
        try { sectionEl.remove(); } catch { }
        sectionEl = null;
      }
      lastRenderSig = '';
      lastRenderedIds = [];
      releaseHostLayoutMarksIfUnused();
    }

    function syncAll() {
      if (disposed || !started || !doc) return { enabled, count: 0, ids: [] };
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        suspendObserverForHidden();
        return { enabled, count: lastRenderedIds.length, ids: lastRenderedIds.slice(), deferredHidden: true };
      }
      resumeObserverFromHidden();
      pendingHiddenSync = false;

      scanNativeCustomizerMenus();

      if (!enabled) {
        stopRelTimeTimer();
        unbindReduxStore();
        const hadSection = Boolean(sectionEl && sectionEl.isConnected !== false);
        removeSectionDom();
        if (submenuSource === 'section-trigger') closeSubmenu();
        if (hadSection) {
          notifyRecentRendered({ enabled: false, collapsed, count: 0, limit, ids: [] });
        }
        return { enabled: false, count: 0, ids: [] };
      }
      ensureRelTimeTimer();

      const anchor = findRecentSectionAnchor(doc, win);
      if (!anchor || !anchor.parent) {
        return { enabled: true, count: 0, ids: [] };
      }

      ensureStyles(doc);

      if (anchor.sidebarList && anchor.externalToScroll && anchor.ownScroll !== false) {
        setAttrIfChanged(anchor.parent, 'data-ag-sb-host-wrap', 'true');
        setAttrIfChanged(anchor.sidebarList, 'data-ag-sb-host-scroll', 'true');
      }

      const resultsEl = doc.querySelector?.(FILTER_RESULTS_SELECTOR);
      const targetBefore = (resultsEl && resultsEl.parentElement === anchor.parent)
        ? resultsEl
        : anchor.beforeNode;
      if (!sectionEl || sectionEl.isConnected === false) {
        sectionEl = doc.createElement('section');
        sectionEl.className = 'ag-sbr-section';
        sectionEl.setAttribute('data-testid', SECTION_TESTID);
        sectionEl.setAttribute(RECENT_ATTR, 'section');
        markPluginOwned(sectionEl);
        if (targetBefore && targetBefore.parentElement === anchor.parent) {
          anchor.parent.insertBefore(sectionEl, targetBefore);
        } else {
          anchor.parent.appendChild(sectionEl);
        }
        lastRenderSig = '';
      } else if (sectionEl.parentElement !== anchor.parent) {
        if (targetBefore && targetBefore.parentElement === anchor.parent && targetBefore !== sectionEl) {
          anchor.parent.insertBefore(sectionEl, targetBefore);
        } else {
          anchor.parent.appendChild(sectionEl);
        }
      } else if (targetBefore && targetBefore.parentElement === anchor.parent && targetBefore !== sectionEl) {
        const kids = Array.from(anchor.parent.children || []);
        const idxSec = kids.indexOf(sectionEl);
        const idxTarget = kids.indexOf(targetBefore);
        if (idxSec > idxTarget) {
          anchor.parent.insertBefore(sectionEl, targetBefore);
        }
      }

      const yieldedByFilter = isStatusFilterCurrentlyActive();
      if (yieldedByFilter) {
        const wasVisible = sectionEl.hidden !== true;
        sectionEl.hidden = true;
        setAttrIfChanged(sectionEl, 'data-yielded-by-filter', 'true');
        if (submenuSource === 'section-trigger') closeSubmenu();
        if (wasVisible) {
          notifyRecentRendered({ enabled: true, yieldedByFilter: true, collapsed, count: 0, limit, ids: [] });
        }
        return { enabled: true, yieldedByFilter: true, count: 0, ids: [] };
      }
      sectionEl.hidden = false;
      sectionEl.removeAttribute?.('data-yielded-by-filter');
      setAttrIfChanged(sectionEl, 'data-theme', currentTheme);
      setAttrIfChanged(sectionEl, 'data-collapsed', collapsed ? 'true' : 'false');

      const activeRenamingInput = sectionEl.querySelector?.('input[data-testid="ag-sbr-rename-input"]');
      if (activeRenamingInput && activeRenamingInput.isConnected !== false) {
        return {
          enabled: true,
          collapsed,
          count: lastRenderedIds.length,
          limit,
          ids: lastRenderedIds.slice(),
          deferredRenaming: true
        };
      }

      const hostCtx = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractHostSidebarContext === 'function')
        ? AGSidebarStatus.extractHostSidebarContext(doc)
        : null;
      if (hostCtx?.reduxStore) {
        bindReduxStore(hostCtx.reduxStore);
      }
      const statusMap = getStatusMap();
      const { candidates, archivedSet, activeWorkspace, activeRouteNorm } = collectCandidateSessions(hostCtx);
      const selected = selectRecentSessions(candidates, statusMap, {
        limit,
        sortBy,
        scope,
        archivedSet,
        activeWorkspace
      });

      const showProjectSubLabel = scope === 'all' || selected.scopeFallback === true;
      const motionAllowed = !isReducedMotionNow();
      const copy = getSidebarRecentCopy(currentLang);
      const nowMs = Date.now();
      const docOpt = getDocOptimisticState(doc);
      const itemsSig = selected.items.map((it) => {
        const rel = formatRelativeTimeCompact(sortBy === 'created_at' ? it.createdAtMs : it.lastActiveMs, nowMs, copy);
        const grpSig = showProjectSubLabel ? (it.groupLabel || '') : '';
        const unreadFlag = docOpt.unread.get(it.normId) ? 1 : 0;
        return `${it.normId}:${it.title}:${grpSig}:${it.status || '_'}:${it.pinned ? 1 : 0}:${unreadFlag}:${rel}`;
      }).join('|');
      const renderSig = [
        `en:1`,
        `col:${collapsed ? 1 : 0}`,
        `lim:${limit}`,
        `sb:${sortBy}`,
        `sc:${scope}:${selected.scopeFallback ? 1 : 0}`,
        `st:${statusIconEnabled ? 1 : 0}:${statusReserveSpace ? 1 : 0}`,
        `th:${currentTheme}`,
        `lg:${currentLang}`,
        `mt:${motionAllowed ? 1 : 0}`,
        `rt:${activeRouteNorm}`,
        `it:${itemsSig}`
      ].join('#');

      if (renderSig === lastRenderSig && sectionEl.children && sectionEl.children.length > 0) {
        return {
          enabled: true,
          collapsed,
          count: selected.items.length,
          totalEligible: selected.totalEligible,
          limit,
          scopeFallback: selected.scopeFallback,
          ids: selected.items.map((it) => it.id),
          skipped: true
        };
      }
      lastRenderSig = renderSig;
      lastRenderedIds = selected.items.map((it) => it.id);
      if (boundReduxStore) {
        lastReduxSnap = readReduxTrackSnapshot(boundReduxStore, { includeDigest: true });
      }

      const header = doc.createElement('div');
      header.className = 'ag-sbr-header';
      header.setAttribute('data-testid', 'ag-sidebar-recent-header');

      const toggleBtn = doc.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'ag-sbr-toggle';
      toggleBtn.setAttribute('data-testid', 'ag-sidebar-recent-toggle');
      toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      toggleBtn.setAttribute('aria-label', copy.collapseAria);

      const titleSpan = doc.createElement('span');
      titleSpan.className = 'ag-sbr-header-title';
      titleSpan.textContent = copy.sectionTitle;

      const countSpan = doc.createElement('span');
      countSpan.className = 'ag-sbr-header-count';
      countSpan.setAttribute('data-testid', 'ag-sidebar-recent-count');
      countSpan.textContent = `${selected.items.length}/${limit}`;

      const chevSpan = doc.createElement('span');
      chevSpan.className = 'ag-sbr-chevron';
      chevSpan.innerHTML = ICONS_SVG.chevronDown;

      toggleBtn.appendChild(titleSpan);
      toggleBtn.appendChild(countSpan);
      toggleBtn.appendChild(chevSpan);
      toggleBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        applyUserSettingPatch({ collapsed: !collapsed });
      });

      const cfgBtn = doc.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.className = 'ag-sbr-cfg-btn';
      cfgBtn.setAttribute('data-testid', CONFIG_TRIGGER_TESTID);
      cfgBtn.setAttribute('aria-haspopup', 'menu');
      cfgBtn.setAttribute('aria-expanded', (submenuSource === 'section-trigger' && submenuEl && submenuEl.isConnected !== false) ? 'true' : 'false');
      cfgBtn.setAttribute('aria-label', copy.configBtnAria);
      cfgBtn.title = selected.scopeFallback ? `${copy.configBtnTitle} · ${copy.scopeFallbackBadge}` : copy.configBtnTitle;
      cfgBtn.innerHTML = ICONS_SVG.settings;
      cfgBtn.addEventListener('click', (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        if (submenuEl && submenuEl.isConnected !== false && submenuSource === 'section-trigger') {
          closeSubmenu({ restoreFocus: true });
        } else {
          openSubmenuForAnchor(cfgBtn, 'section-trigger', null, { autoFocus: true });
        }
      });

      header.appendChild(toggleBtn);
      header.appendChild(cfgBtn);

      const listEl = doc.createElement('div');
      listEl.className = 'ag-sbr-list';
      listEl.setAttribute('role', 'list');
      listEl.setAttribute('aria-label', copy.sectionAria);
      listEl.setAttribute('data-testid', 'ag-sidebar-recent-list');
      listEl.hidden = collapsed;

      renderedItemsById.clear();
      if (selected.items.length === 0) {
        const emptyEl = doc.createElement('div');
        emptyEl.className = 'ag-sbr-empty';
        emptyEl.setAttribute('data-testid', 'ag-sidebar-recent-empty');
        emptyEl.textContent = copy.emptyHint;
        listEl.appendChild(emptyEl);
      } else {
        const archiveActionLabel = resolveHostNativeI18n(win, HOST_NATIVE_MSG_IDS.archive, currentLang);
        const moreActionLabel = resolveHostNativeI18n(win, HOST_NATIVE_MSG_IDS.moreOptions, currentLang);
        for (const it of selected.items) {
          renderedItemsById.set(it.normId, it);
          const row = doc.createElement('div');
          row.className = 'ag-sbr-row';
          row.setAttribute('role', 'listitem');
          row.setAttribute('tabindex', '0');
          row.setAttribute(RECENT_ROW_ATTR, 'true');
          row.setAttribute('data-cascade-id', it.id);
          row.setAttribute('data-pinned', it.pinned ? 'true' : 'false');
          if (docOpt.unread.has(it.normId)) {
            row.setAttribute('data-unread', docOpt.unread.get(it.normId) ? 'true' : 'false');
          }
          row.setAttribute('data-status', it.status || '');
          row.setAttribute('data-selected', activeRouteNorm && it.normId === activeRouteNorm ? 'true' : 'false');
          row.title = it.groupLabel ? `${it.title} · ${it.groupLabel}` : it.title;

          const leftWrap = doc.createElement('div');
          leftWrap.className = 'ag-sbr-row-left min-w-0';

          if (statusIconEnabled) {
            if (it.status) {
              const ico = doc.createElement('span');
              ico.className = 'ag-sb-status-icon ag-status-pill-scope';
              ico.setAttribute('data-ag-sidebar-status', 'icon');
              ico.setAttribute('data-testid', 'ag-sidebar-recent-status-icon');
              ico.setAttribute('data-status', it.status);
              ico.setAttribute('data-theme', currentTheme);
              ico.setAttribute('data-animated', motionAllowed ? 'true' : 'false');
              ico.setAttribute('data-page-hidden', 'false');
              const stLabel = getStatusLabelSafe(it.status, currentLang);
              const badgeTitle = formatStr(copy.statusBadgeTitle, { label: stLabel });
              ico.setAttribute('title', badgeTitle);
              ico.setAttribute('aria-label', badgeTitle);
              ico.innerHTML = buildStatusSvgSafe(14);
              try {
                const spinOffsetSec = ((Date.now() % 3400) / 1000).toFixed(3);
                ico.style?.setProperty?.('--ag-sb-spin-offset', `-${spinOffsetSec}s`);
              } catch { }
              leftWrap.appendChild(ico);
            } else if (statusReserveSpace) {
              const spacer = doc.createElement('span');
              spacer.className = 'ag-sb-status-spacer';
              spacer.setAttribute('data-ag-sidebar-status', 'spacer');
              spacer.setAttribute('aria-hidden', 'true');
              leftWrap.appendChild(spacer);
            }
          }

          const hasProjectSubLabel = Boolean(showProjectSubLabel && it.groupLabel);
          if (hasProjectSubLabel) {
            row.setAttribute('data-has-group', 'true');
          }

          const titleNode = doc.createElement('span');
          titleNode.className = 'ag-sbr-title truncate';
          titleNode.setAttribute('data-testid', 'conversation-title');
          titleNode.textContent = it.title;
          if (hasProjectSubLabel) {
            const mainWrap = doc.createElement('div');
            mainWrap.className = 'ag-sbr-row-main min-w-0';
            mainWrap.appendChild(titleNode);
            const groupNode = doc.createElement('span');
            groupNode.className = 'ag-sbr-group';
            groupNode.setAttribute('data-testid', 'ag-sidebar-recent-group');
            groupNode.textContent = it.groupLabel;
            mainWrap.appendChild(groupNode);
            leftWrap.appendChild(mainWrap);
          } else {
            leftWrap.appendChild(titleNode);
          }

          const rightWrap = doc.createElement('div');
          rightWrap.className = 'ag-sbr-row-right';

          const actionsWrap = doc.createElement('div');
          actionsWrap.className = 'agy-row-actions ag-sbr-actions';

          const archiveBtn = doc.createElement('button');
          archiveBtn.type = 'button';
          archiveBtn.className = 'ag-sbr-action-btn';
          archiveBtn.setAttribute('data-testid', 'ag-sbr-archive-btn');
          archiveBtn.setAttribute('data-cascade-id', it.id);
          archiveBtn.setAttribute('aria-label', archiveActionLabel);
          archiveBtn.title = archiveActionLabel;
          archiveBtn.innerHTML = ICONS_SVG.archive;
          archiveBtn.addEventListener('pointerdown', (ev) => { ev?.stopPropagation?.(); });
          archiveBtn.addEventListener('mousedown', (ev) => { ev?.stopPropagation?.(); });
          archiveBtn.addEventListener('click', (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            void executeRecentHostNativeAction('archive', { sessionId: it.id, sessionTitle: it.title, row }, {
              ...options,
              document: doc,
              window: win
            });
          });

          const kebabBtn = doc.createElement('button');
          kebabBtn.type = 'button';
          kebabBtn.className = 'ag-sbr-action-btn';
          kebabBtn.setAttribute('data-testid', 'ag-sbr-kebab-btn');
          kebabBtn.setAttribute('data-cascade-id', it.id);
          kebabBtn.setAttribute('aria-haspopup', 'menu');
          kebabBtn.setAttribute('aria-expanded', 'false');
          kebabBtn.setAttribute('aria-label', moreActionLabel);
          kebabBtn.title = moreActionLabel;
          kebabBtn.innerHTML = ICONS_SVG.moreVert;
          kebabBtn.addEventListener('pointerdown', (ev) => { ev?.stopPropagation?.(); });
          kebabBtn.addEventListener('mousedown', (ev) => { ev?.stopPropagation?.(); });
          kebabBtn.addEventListener('click', (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            const hub = resolveMenuHubInstance();
            if (hub && typeof hub.toggleRecentSessionMenu === 'function') {
              hub.toggleRecentSessionMenu({
                anchorEl: kebabBtn,
                row,
                sessionId: it.id,
                sessionTitle: it.title
              });
            }
          });
          kebabBtn.addEventListener('keydown', (ev) => {
            if (!ev) return;
            if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar' || ev.key === 'ArrowDown') {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              const hub = resolveMenuHubInstance();
              if (hub && typeof hub.toggleRecentSessionMenu === 'function') {
                hub.toggleRecentSessionMenu({
                  anchorEl: kebabBtn,
                  row,
                  sessionId: it.id,
                  sessionTitle: it.title,
                  focusFirst: true
                });
              }
            }
          });

          actionsWrap.appendChild(archiveBtn);
          actionsWrap.appendChild(kebabBtn);
          rightWrap.appendChild(actionsWrap);

          const relText = formatRelativeTimeCompact(sortBy === 'created_at' ? it.createdAtMs : it.lastActiveMs, nowMs, copy);
          const timeNode = doc.createElement('span');
          timeNode.className = 'ag-sbr-time agy-row-status';
          timeNode.setAttribute('data-ag-row-time', 'true');
          timeNode.textContent = relText;
          rightWrap.appendChild(timeNode);

          row.appendChild(leftWrap);
          row.appendChild(rightWrap);

          const triggerActivate = (ev) => {
            if (doc?.querySelector?.('[data-ag-batch-mode="true"]')) {
              return;
            }
            if (row.getAttribute?.('data-renaming') === 'true') {
              return;
            }
            const tgt = ev?.target;
            if (tgt && typeof tgt.closest === 'function' && tgt.closest('.agy-row-actions, [data-ag-batch-checkbox="true"], input')) {
              return;
            }
            ev?.stopPropagation?.();
            navigateToSession(it.id, hostCtx);
            const tid = setTimeoutFn(() => {
              actionTimers.delete(tid);
              if (!disposed && started) syncAll();
            }, 60);
            actionTimers.add(tid);
          };

          row.addEventListener('click', triggerActivate);
          row.addEventListener('keydown', (ev) => {
            if (!ev) return;
            if (ev.target && ev.target !== row && typeof ev.target.closest === 'function'
              && ev.target.closest('button, [role="checkbox"], [role="button"], a, input')) {
              return;
            }
            if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
              if (doc?.querySelector?.('[data-ag-batch-mode="true"]')) {
                ev.preventDefault?.();
                row.click?.();
                return;
              }
              ev.preventDefault?.();
              triggerActivate(ev);
            }
          });

          listEl.appendChild(row);
        }
      }

      if (typeof sectionEl.replaceChildren === 'function') {
        sectionEl.replaceChildren(header, listEl);
      } else {
        sectionEl.innerHTML = '';
        sectionEl.appendChild(header);
        sectionEl.appendChild(listEl);
      }

      if (submenuSource === 'section-trigger' && submenuEl && submenuEl.isConnected !== false) {
        submenuAnchorEl = cfgBtn;
        submenuReturnFocusEl = cfgBtn;
        positionSubmenu(submenuEl, cfgBtn, 'section-trigger');
      }

      notifyRecentRendered({
        enabled: true,
        collapsed,
        count: selected.items.length,
        totalEligible: selected.totalEligible,
        limit,
        sortBy,
        scope,
        scopeFallback: selected.scopeFallback,
        ids: lastRenderedIds.slice()
      });

      return {
        enabled: true,
        collapsed,
        count: selected.items.length,
        totalEligible: selected.totalEligible,
        limit,
        scopeFallback: selected.scopeFallback,
        ids: lastRenderedIds.slice()
      };
    }

    function scheduleSync() {
      if (disposed || !started) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        suspendObserverForHidden();
        return;
      }
      if (syncRafId !== null || syncTimerId !== null) return;
      const rafFn = requestRafFn();
      if (typeof rafFn === 'function') {
        syncRafId = rafFn(() => {
          syncRafId = null;
          if (!disposed && started) syncAll();
        });
        return;
      }
      syncTimerId = setTimeoutFn(() => {
        syncTimerId = null;
        if (!disposed && started) syncAll();
      }, 16);
    }

    function suspendObserverForHidden() {
      cancelPendingSync();
      stopRelTimeTimer();
      if (domObserver && !observerSuspended) {
        try { domObserver.disconnect(); } catch { }
        observerSuspended = true;
      }
    }

    function resumeObserverFromHidden() {
      if (observerSuspended && domObserver && doc?.body) {
        try { domObserver.observe(doc.body, { childList: true, subtree: true }); } catch { }
        observerSuspended = false;
      }
      ensureRelTimeTimer();
    }

    function onVisibilityChange() {
      if (disposed || !started) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        if (submenuSource === 'detached-native') {
          closeSubmenu();
        }
        suspendObserverForHidden();
        return;
      }
      resumeObserverFromHidden();
      if (pendingHiddenSync) {
        pendingHiddenSync = false;
        scheduleSync();
      }
    }

    function onWinPointerDownCapture(ev) {
      if (disposed || !started || !submenuEl) return;
      const target = ev?.target;
      const targetEl = target?.nodeType === 3 ? target.parentElement : target;
      if (targetEl && typeof targetEl.closest === 'function' && targetEl.closest(`[data-testid="${SUBMENU_TESTID}"]`)) {
        submenuPointerActive = true;
        lastSubmenuInteractAt = Date.now();
        if (submenuSource === 'detached-native') {
          scheduleDetachedWatchdog();
        }
      }
    }

    function onWinPointerEndCapture() {
      if (!submenuPointerActive) return;
      submenuPointerActive = false;
      lastSubmenuInteractAt = Date.now();
      if (submenuSource === 'detached-native') {
        scheduleDetachedWatchdog();
      }
    }

    function onDocPointerDown(ev) {
      if (disposed || !started || !submenuEl) return;
      const rawTarget = ev?.target;
      const target = rawTarget?.nodeType === 3 ? rawTarget.parentElement : rawTarget;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest(`[data-testid="${SUBMENU_TESTID}"]`)) {
        lastSubmenuInteractAt = Date.now();
        if (submenuSource === 'detached-native') {
          scheduleDetachedWatchdog();
        }
        return;
      }
      if (submenuAnchorEl && (target === submenuAnchorEl || submenuAnchorEl.contains?.(target))) return;
      if (submenuNativeMenuEl && (target === submenuNativeMenuEl || submenuNativeMenuEl.contains?.(target))) return;
      closeSubmenu();
    }

    function onDocKeyDown(ev) {
      if (disposed || !started || !submenuEl) return;
      handleSubmenuKeyDown(ev);
    }

    function onDocArchiveClick(ev) {
      if (disposed || !started) return;
      const target = ev?.target;
      if (!target || typeof target.closest !== 'function') return;
      const btn = target.closest('button, [role="menuitem"], [role="option"]');
      if (!btn || btn.closest?.(`[data-testid="${SUBMENU_TESTID}"]`)) return;
      const tidAttr = String(btn.getAttribute?.('data-testid') || '').trim();
      const isDirectArchiveTestId = tidAttr === 'conversation-archive-button'
        || tidAttr === 'conversation-archive-menu-item'
        || tidAttr === 'conversation-delete-menu-item';
      const txt = `${btn.textContent || ''} ${btn.getAttribute?.('aria-label') || ''} ${btn.getAttribute?.('title') || ''}`;
      if (isDirectArchiveTestId || DOC_ARCHIVE_ACTION_RE.test(txt)) {
        const hostRow = btn.closest?.(NATIVE_ROW_SELECTOR);
        const rowCid = hostRow ? normalizeSessionIdKey(hostRow.getAttribute?.('data-cascade-id') || '') : '';
        if (rowCid) {
          locallyRemovedIds.add(rowCid);
          lastRenderSig = '';
          scheduleSync();
        }
        const tid = setTimeoutFn(() => {
          actionTimers.delete(tid);
          if (!disposed && started) {
            lastRenderSig = '';
            syncAll();
          }
        }, 320);
        actionTimers.add(tid);
      }
    }

    function onStatusChanged() {
      if (!disposed && started) {
        lastRenderSig = '';
        scheduleSync();
      }
    }

    function onFilterRendered(ev) {
      if (disposed || !started) return;
      const detail = ev?.detail;
      if (detail && typeof detail.active === 'boolean') {
        statusFilterYieldActive = detail.active;
      } else {
        statusFilterYieldActive = false;
      }
      lastRenderSig = '';
      syncAll();
    }

    function onBatchMutated(ev) {
      if (disposed || !started) return;
      const detail = ev?.detail || {};
      const act = String(detail.action || '').trim().toLowerCase();
      if ((act === 'set_archived' && detail.archived !== false) || act === 'delete') {
        for (const sid of (Array.isArray(detail.sessionIds) ? detail.sessionIds : [])) {
          const norm = normalizeSessionIdKey(sid);
          if (norm) locallyRemovedIds.add(norm);
        }
      } else if (act === 'set_archived' && detail.archived === false) {
        for (const sid of (Array.isArray(detail.sessionIds) ? detail.sessionIds : [])) {
          const norm = normalizeSessionIdKey(sid);
          if (norm) locallyRemovedIds.delete(norm);
        }
      } else if (act === 'undo') {
        for (const sid of (Array.isArray(detail.restoredIds) ? detail.restoredIds : [])) {
          const norm = normalizeSessionIdKey(sid);
          if (norm) locallyRemovedIds.delete(norm);
        }
      }
      lastRenderSig = '';
      syncAll();
    }

    function onStorageEvent(ev) {
      const storageKey = (typeof AGStatusPill !== 'undefined' && AGStatusPill.STATUS_STORAGE_KEY)
        ? AGStatusPill.STATUS_STORAGE_KEY
        : 'ag_session_status_map_v1';
      if (!ev || ev.key === storageKey) {
        if (!disposed && started) {
          lastRenderSig = '';
          scheduleSync();
        }
      }
    }

    function onRouteOrFocus() {
      if (!disposed && started) {
        scheduleSync();
      }
    }

    function onWindowBlur() {
      if (disposed || !started) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        if (submenuSource === 'detached-native') {
          closeSubmenu();
        }
        suspendObserverForHidden();
      }
    }

    function onWindowFocus() {
      if (disposed || !started) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        if (submenuSource === 'detached-native') {
          closeSubmenu();
        }
        suspendObserverForHidden();
        return;
      }
      resumeObserverFromHidden();
      if (pendingHiddenSync) {
        pendingHiddenSync = false;
        scheduleSync();
      }
    }

    function onWinResize() {
      if (disposed || !started || !submenuEl || submenuEl.isConnected === false) return;
      if (submenuAnchorEl && submenuAnchorEl.isConnected !== false) {
        positionSubmenu(submenuEl, submenuAnchorEl, submenuSource || 'section-trigger');
      } else if (submenuSource === 'detached-native') {
        const vw = Number(win?.innerWidth || 1280);
        const panelW = Number(submenuEl.offsetWidth || 244);
        const sidebarRight = resolveSidebarRightEdge(sectionEl);
        if (sidebarRight > 0 && sidebarRight + 6 + panelW <= vw - 8 && submenuEl.style) {
          const curLeft = parseFloat(submenuEl.style.left || '0') || 0;
          if (curLeft < sidebarRight + 6) {
            submenuEl.style.left = `${Math.round(sidebarRight + 6)}px`;
          }
        }
      }
    }

    function attachObservers() {
      const quickPinCtrl = typeof options.getQuickPinController === 'function'
        ? options.getQuickPinController()
        : options.quickPinController;
      if (quickPinCtrl && typeof quickPinCtrl.addMutationListener === 'function') {
        unsubscribeQuickPin = quickPinCtrl.addMutationListener(() => {
          if (disposed || !started) return;
          if (isPageHiddenNow()) {
            pendingHiddenSync = true;
            return;
          }
          scheduleSync();
        });
      }

      const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (MO && doc?.body) {
        domObserver = new MO((mutations) => {
          if (disposed || !started) return;
          if (isPageHiddenNow()) {
            pendingHiddenSync = true;
            suspendObserverForHidden();
            return;
          }
          let needMenuScan = false;
          let needSectionSync = false;
          for (let mi = 0; mi < mutations.length; mi += 1) {
            const m = mutations[mi];
            if (!m || m.type !== 'childList') continue;
            const target = m.target;
            if (chatStreamDetector.isInsideChatStreamSubtree(target)) {
              continue;
            }
            if (target === sectionEl || target === submenuEl || (target !== doc.body && target?.closest?.(`[data-testid="${SECTION_TESTID}"], [data-testid="${SUBMENU_TESTID}"]`))) {
              continue;
            }
            const added = m.addedNodes;
            const removed = m.removedNodes;
            const addedLen = added ? added.length : 0;
            const removedLen = removed ? removed.length : 0;
            if (addedLen === 0 && removedLen === 0) continue;
            let onlyOwn = true;
            for (let ai = 0; ai < addedLen; ai += 1) {
              const an = added[ai];
              if (!(an?.getAttribute?.(MENU_ENTRY_ATTR) === 'true' || an?.getAttribute?.(RECENT_ATTR))) {
                onlyOwn = false;
                break;
              }
            }
            if (onlyOwn) {
              for (let ri = 0; ri < removedLen; ri += 1) {
                const rn = removed[ri];
                if (!(rn?.getAttribute?.(MENU_ENTRY_ATTR) === 'true' || rn?.getAttribute?.(RECENT_ATTR))) {
                  onlyOwn = false;
                  break;
                }
              }
            }
            if (onlyOwn) continue;

            for (let ai = 0; ai < addedLen; ai += 1) {
              const n = added[ai];
              if (!n || n.nodeType !== 1) continue;
              if (isChatStreamContainerNode(n) && !isNativePortalOrMenuNode(n)) continue;
              const canQueryDesc = hasChildElements(n);
              if (!needMenuScan && (
                isNativePortalOrMenuNode(n)
                || (canQueryDesc && n.querySelector?.(NATIVE_MENU_CANDIDATE_SELECTOR))
              )) {
                needMenuScan = true;
              }
              if (enabled && !needSectionSync && (
                n.getAttribute?.('data-testid') === 'conversation-row-sidebar'
                || n.getAttribute?.('data-testid') === 'conversation-list-sidebar'
                || (canQueryDesc && n.querySelector?.(`${NATIVE_ROW_SELECTOR}, ${SIDEBAR_LIST_SELECTOR}`))
              )) {
                needSectionSync = true;
              }
            }
            for (let ri = 0; ri < removedLen; ri += 1) {
              const n = removed[ri];
              if (!n || n.nodeType !== 1) continue;
              if (submenuNativeMenuEl && (n === submenuNativeMenuEl || n.contains?.(submenuNativeMenuEl))) {
                handleNativeMenuClosed();
              }
              if (isChatStreamContainerNode(n) && !isNativePortalOrMenuNode(n)) continue;
              if (enabled && !needSectionSync) {
                const canQueryDesc = hasChildElements(n);
                if (
                  n.getAttribute?.('data-testid') === 'conversation-row-sidebar'
                  || n.getAttribute?.('data-testid') === 'conversation-list-sidebar'
                  || (canQueryDesc && n.querySelector?.(`${NATIVE_ROW_SELECTOR}, ${SIDEBAR_LIST_SELECTOR}`))
                ) {
                  needSectionSync = true;
                }
              }
            }
          }
          if (needMenuScan) scanNativeCustomizerMenus();
          if (needSectionSync) scheduleSync();
        });
        if (!isPageHiddenNow()) {
          try { domObserver.observe(doc.body, { childList: true, subtree: true }); } catch { }
          observerSuspended = false;
        } else {
          observerSuspended = true;
        }
      }
    }

    function start() {
      if (started || !doc) return;
      disposed = false;
      started = true;
      activeRecentControllersByDoc.set(doc, controllerApi);
      attachObservers();
      try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { win?.addEventListener?.('pointerdown', onWinPointerDownCapture, true); } catch { }
      try { win?.addEventListener?.('pointerup', onWinPointerEndCapture, true); } catch { }
      try { win?.addEventListener?.('pointercancel', onWinPointerEndCapture, true); } catch { }
      try { doc.addEventListener?.('pointerdown', onDocPointerDown, true); } catch { }
      try { doc.addEventListener?.('keydown', onDocKeyDown, true); } catch { }
      try { doc.addEventListener?.('click', onDocArchiveClick, true); } catch { }
      try { win?.addEventListener?.('ag-session-status-changed', onStatusChanged); } catch { }
      try { win?.addEventListener?.('ag-sidebar-filter-rendered', onFilterRendered); } catch { }
      try { win?.addEventListener?.('ag-sidebar-batch-mutated', onBatchMutated); } catch { }
      try { win?.addEventListener?.('storage', onStorageEvent); } catch { }
      try { win?.addEventListener?.('popstate', onRouteOrFocus); } catch { }
      try { win?.addEventListener?.('blur', onWindowBlur); } catch { }
      try { win?.addEventListener?.('focus', onWindowFocus); } catch { }
      try { win?.addEventListener?.('resize', onWinResize); } catch { }
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        suspendObserverForHidden();
        return;
      }
      syncAll();
    }

    function setConfig(patch = {}) {
      let changed = false;
      if (typeof patch.enabled === 'boolean' && patch.enabled !== enabled) {
        enabled = patch.enabled;
        changed = true;
      }
      if (patch.limit !== undefined) {
        const nextLimit = clampRecentLimit(patch.limit);
        if (nextLimit !== limit) {
          limit = nextLimit;
          changed = true;
        }
      }
      if (typeof patch.sortBy === 'string') {
        const nextSort = normalizeRecentSortBy(patch.sortBy);
        if (nextSort !== sortBy) {
          sortBy = nextSort;
          changed = true;
        }
      }
      if (typeof patch.scope === 'string') {
        const nextScope = normalizeRecentScope(patch.scope);
        if (nextScope !== scope) {
          scope = nextScope;
          changed = true;
        }
      }
      if (typeof patch.syncFilterLimit === 'boolean' && patch.syncFilterLimit !== syncFilterLimit) {
        syncFilterLimit = patch.syncFilterLimit;
        changed = true;
      }
      if (typeof patch.collapsed === 'boolean' && patch.collapsed !== collapsed) {
        collapsed = patch.collapsed;
        changed = true;
      }
      if (typeof patch.statusIconEnabled === 'boolean' && patch.statusIconEnabled !== statusIconEnabled) {
        statusIconEnabled = patch.statusIconEnabled;
        changed = true;
      }
      if (typeof patch.statusReserveSpace === 'boolean' && patch.statusReserveSpace !== statusReserveSpace) {
        statusReserveSpace = patch.statusReserveSpace;
        changed = true;
      }
      if (changed && started && !disposed) {
        lastRenderSig = '';
        updateInjectedMenuEntrySummaries();
        if (submenuEl && submenuEl.isConnected !== false) {
          renderSubmenuContent(submenuEl);
        }
        syncAll();
      }
    }

    function setLang(nextLang) {
      if (!nextLang || nextLang === currentLang) return;
      currentLang = String(nextLang);
      try { fallbackMenuHub?.setLang?.(currentLang); } catch { }
      if (started && !disposed) {
        lastRenderSig = '';
        updateInjectedMenuEntrySummaries();
        if (submenuEl && submenuEl.isConnected !== false) {
          renderSubmenuContent(submenuEl);
        }
        syncAll();
      }
    }

    function setTheme(nextTheme) {
      if (nextTheme !== 'light' && nextTheme !== 'dark') return;
      if (nextTheme === currentTheme) return;
      currentTheme = nextTheme;
      try { fallbackMenuHub?.setTheme?.(currentTheme); } catch { }
      if (!started || disposed) return;
      try {
        if (sectionEl && sectionEl.isConnected !== false) {
          setAttrIfChanged(sectionEl, 'data-theme', currentTheme);
          for (const ico of Array.from(sectionEl.querySelectorAll?.('[data-ag-sidebar-status="icon"]') || [])) {
            setAttrIfChanged(ico, 'data-theme', currentTheme);
          }
        }
        if (submenuEl && submenuEl.isConnected !== false) {
          setAttrIfChanged(submenuEl, 'data-theme', currentTheme);
        }
        updateInjectedMenuEntrySummaries();
      } catch { }
    }

    function markSessionArchivedOrDeleted(sessionIds) {
      const list = Array.isArray(sessionIds) ? sessionIds : [sessionIds];
      let touched = false;
      for (const sid of list) {
        const norm = normalizeSessionIdKey(sid);
        if (norm && !locallyRemovedIds.has(norm)) {
          locallyRemovedIds.add(norm);
          touched = true;
        }
      }
      if (touched && started && !disposed) {
        lastRenderSig = '';
        syncAll();
      }
    }

    function restoreRemovedSessions(sessionIds) {
      const list = Array.isArray(sessionIds) ? sessionIds : [sessionIds];
      const docOpt = getDocOptimisticState(doc);
      let touched = false;
      for (const sid of list) {
        const norm = normalizeSessionIdKey(sid);
        if (norm) {
          if (locallyRemovedIds.delete(norm)) touched = true;
          if (docOpt.archived.delete(norm)) touched = true;
        }
      }
      if (touched && started && !disposed) {
        lastRenderSig = '';
        syncAll();
      }
    }

    function dispose() {
      if (disposed && !started) return;
      disposed = true;
      started = false;
      if (doc && activeRecentControllersByDoc.get(doc) === controllerApi) {
        activeRecentControllersByDoc.delete(doc);
      }
      disarmNativeRenameBridge(doc);
      if (fallbackMenuHub) {
        try { fallbackMenuHub.dispose(); } catch { }
        fallbackMenuHub = null;
      }
      renderedItemsById.clear();
      chatStreamDetector.clear();
      pendingHiddenSync = false;
      observerSuspended = false;
      statusFilterYieldActive = false;
      cancelPendingSync();
      stopRelTimeTimer();
      unbindReduxStore();
      clearSubmenuTimers();
      clearActionTimers();
      closeSubmenu();
      if (typeof unsubscribeQuickPin === 'function') {
        try { unsubscribeQuickPin(); } catch { }
        unsubscribeQuickPin = null;
      }
      if (domObserver) {
        try { domObserver.disconnect(); } catch { }
        domObserver = null;
      }
      try { doc?.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { win?.removeEventListener?.('pointerdown', onWinPointerDownCapture, true); } catch { }
      try { win?.removeEventListener?.('pointerup', onWinPointerEndCapture, true); } catch { }
      try { win?.removeEventListener?.('pointercancel', onWinPointerEndCapture, true); } catch { }
      try { doc?.removeEventListener?.('pointerdown', onDocPointerDown, true); } catch { }
      try { doc?.removeEventListener?.('keydown', onDocKeyDown, true); } catch { }
      try { doc?.removeEventListener?.('click', onDocArchiveClick, true); } catch { }
      try { win?.removeEventListener?.('ag-session-status-changed', onStatusChanged); } catch { }
      try { win?.removeEventListener?.('ag-sidebar-filter-rendered', onFilterRendered); } catch { }
      try { win?.removeEventListener?.('ag-sidebar-batch-mutated', onBatchMutated); } catch { }
      try { win?.removeEventListener?.('storage', onStorageEvent); } catch { }
      try { win?.removeEventListener?.('popstate', onRouteOrFocus); } catch { }
      try { win?.removeEventListener?.('blur', onWindowBlur); } catch { }
      try { win?.removeEventListener?.('focus', onWindowFocus); } catch { }
      try { win?.removeEventListener?.('resize', onWinResize); } catch { }

      if (doc && typeof doc.querySelectorAll === 'function') {
        for (const entry of Array.from(doc.querySelectorAll(`[${MENU_ENTRY_ATTR}="true"]`) || [])) {
          try { entry?.remove?.(); } catch { }
        }
      }
      removeSectionDom();
      removeStyles(doc);
    }

    const controllerApi = {
      start,
      syncAll,
      refresh: () => {
        lastRenderSig = '';
        return syncAll();
      },
      scanNativeCustomizerMenus,
      setConfig,
      setLang,
      setTheme,
      markSessionArchivedOrDeleted,
      restoreRemovedSessions,
      getControllerOptions: () => options,
      getRenderedItemMeta: (sid) => renderedItemsById.get(normalizeSessionIdKey(sid)) || null,
      notifyInlineRenameFinished: () => {
        if (!disposed && started) {
          lastRenderSig = '';
          syncAll();
        }
      },
      startInlineRename: (sid) => {
        const norm = normalizeSessionIdKey(sid);
        const rows = Array.from(sectionEl?.querySelectorAll?.(`[${RECENT_ROW_ATTR}="true"]`) || []);
        const targetRow = rows.find((r) => normalizeSessionIdKey(r.getAttribute?.('data-cascade-id') || '') === norm) || null;
        return targetRow ? startInlineRenameForRecentRow(targetRow, sid, { ...options, document: doc, window: win }) : null;
      },
      executeRowAction: (actionKey, sid) => {
        const norm = normalizeSessionIdKey(sid);
        const rows = Array.from(sectionEl?.querySelectorAll?.(`[${RECENT_ROW_ATTR}="true"]`) || []);
        const targetRow = rows.find((r) => normalizeSessionIdKey(r.getAttribute?.('data-cascade-id') || '') === norm) || null;
        return executeRecentHostNativeAction(actionKey, { sessionId: sid, row: targetRow }, { ...options, document: doc, window: win });
      },
      getSectionEl: () => sectionEl,
      getSubmenuEl: () => submenuEl,
      getState: () => ({
        enabled,
        limit,
        sortBy,
        scope,
        syncFilterLimit,
        collapsed,
        statusIconEnabled,
        statusReserveSpace,
        renderedIds: lastRenderedIds.slice(),
        yieldedByFilter: Boolean(sectionEl && sectionEl.getAttribute?.('data-yielded-by-filter') === 'true'),
        observerSuspended,
        relTimeTimerActive: relTimeIntervalId !== null,
        pendingHiddenSync
      }),
      dispose
    };

    return controllerApi;
  }

  const exported = {
    SIDEBAR_RECENT_I18N,
    HOST_NATIVE_MSG_IDS,
    HOST_NATIVE_FALLBACK_MAP,
    STYLE_ID,
    SECTION_TESTID,
    SUBMENU_TESTID,
    CONFIG_TRIGGER_TESTID,
    MENU_ENTRY_ATTR,
    RECENT_ROW_ATTR,
    LIMIT_PRESETS,
    STATUS_PRIORITY_WEIGHT,
    clampRecentLimit,
    normalizeRecentSortBy,
    normalizeRecentScope,
    getSidebarRecentCopy,
    resolveHostNativeI18n,
    formatRelativeTimeCompact,
    selectRecentSessions,
    detectNativeSidebarCustomizerMenu,
    detectNativeAutoPinEnabled,
    findNativeMenuInsertionPoint,
    findMountedNativeSidebarRow,
    isNativeRowVisibleInViewport,
    resolveRecentHostServices,
    resolveRecentSessionFullMeta,
    buildRecentNativeMenuSpec,
    executeRecentHostNativeAction,
    startInlineRenameForRecentRow,
    armNativeRenameBridge,
    disarmNativeRenameBridge,
    getRecentControllerForDocument,
    isInsideChatStreamSubtree,
    isWindowMinimizedOffscreen,
    buildSidebarRecentCss,
    createSidebarRecentController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGSidebarRecent = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
