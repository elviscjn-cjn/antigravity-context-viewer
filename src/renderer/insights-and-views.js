'use strict';
(function (rootScope) {
  const INSIGHTS_STYLE_ID = 'ag-insights-views-orch-style';
  const SIDEBAR_INSIGHTS_STYLE_ID = 'ag-sidebar-insights-host-style';
  const SIDEBAR_INSIGHTS_BTN_ID = 'ag-sidebar-insights-btn';
  const INSIGHTS_FULLPAGE_ID = 'ag-context-insights-page';
  const PROFILE_HOME_PAGE_ID = 'ag-profile-home-page';
  const COMMUNITY_FULLPAGE_ID = 'ag-community-lounge-page';
  const STANDALONE_TITLEBAR_MASK_ID = 'ag-standalone-titlebar-mask';
  const FULLPAGE_Z_INDEX = 45;
  const SESSION_VIEW_KEYS = Object.freeze(['chat', 'trace', 'squad']);
  const SESSION_TOPBAR_TAB_ORDER = Object.freeze(['chat', 'trace', 'studio', 'collab']);
  const HEATMAP_METRIC_KEYS = Object.freeze(['tokens', 'sessions', 'requests', 'cost']);
  const PROFILE_HEATMAP_MODES = Object.freeze(['daily', 'weekly', 'cumulative']);
  const AG_IV_REFRESH_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72"/><path d="M13.5 2.8v2.7h-2.7"/></svg>';

  function getPrimaryLeftSidebarToggleFinder() {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_FIND_LEFT_SIDEBAR_TOGGLE__ === 'function') {
      return globalThis.__AG_FIND_LEFT_SIDEBAR_TOGGLE__;
    }
    if (typeof require === 'function') {
      try {
        const saMod = require('./sidebar-account.js');
        if (typeof saMod?.findPrimaryLeftSidebarToggle === 'function') {
          return saMod.findPrimaryLeftSidebarToggle;
        }
      } catch { }
    }
    return null;
  }

  function findPrimaryLeftSidebarToggleInHost(doc, options = {}) {
    const finder = getPrimaryLeftSidebarToggleFinder();
    return typeof finder === 'function' ? finder(doc, options) : null;
  }

  function resolveLeftFloatHostForToggle(toggleBtn, doc) {
    let cur = toggleBtn;
    while (cur) {
      if (
        cur.classList?.contains?.('absolute')
        && cur.classList?.contains?.('left-0')
        && cur.classList?.contains?.('top-0')
        && cur.parentElement?.classList?.contains?.('agy-inset-shell')
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return doc?.querySelector?.('.agy-inset-shell > div.absolute.left-0.top-0')
      || toggleBtn?.closest?.('div.absolute')
      || toggleBtn?.parentElement
      || null;
  }

  const INSIGHTS_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      sidebarNavLabel: '上下文汇总',
      pageTitle: '上下文汇总',
      pageSubtitle: '桌面与 CLI 本地合并账本 · 会话上下文、Token 消耗与模型横向比较',
      backToChat: '返回对话',
      refreshData: '刷新数据',
      openSettings: '插件设置',
      openProfileHome: '个人用量主页',
      dateRangeAll: '全部时间',
      dateRange7d: '近 7 天',
      dateRange30d: '近 30 天',
      dateRangeCustom: '自定义',
      dateRangeApply: '应用',
      dateRangeClear: '清除',
      chartCustomTitle: '自定义范围用量',
      sourceAll: '全部来源',
      sourceDesktop: '桌面端',
      sourceCli: 'CLI',
      allAccounts: '全部账号',
      unattributedAccount: '无法归属的历史',
      includeArchived: '含已归档',
      searchPlaceholder: '搜索会话标题、项目或编号',
      kpiSessions: '全部会话',
      kpiArchivedSub: '已归档',
      kpiTokens: 'Token 消耗',
      kpiTurnsSub: '轮',
      kpiApiCost: '预估费用',
      kpiPricedSub: '已计价会话',
      kpiCacheHit: '缓存命中率',
      kpiComputedSub: '参与计算',
      kpiToolCalls: '工具调用',
      kpiActiveTime: '活跃时长',
      kpiModelCallsSub: '次模型调用',
      chart7dTitle: '近 7 天用量',
      chart30dTitle: '近 30 天用量',
      chartAllTitle: '每日用量趋势',
      chart7dEmpty: '暂无近 7 天消耗记录',
      chart7dTokensLegend: 'Token 用量',
      chart7dCostLegend: '估算费用',
      heatmapTitle: '活跃度',
      heatmapModeSessions: '会话',
      heatmapModeTokens: 'Token 消耗',
      heatmapClearDay: '取消日期筛选',
      heatmapDayDetail: '当日详情',
      heatmapLegendLess: '少',
      heatmapLegendMore: '多',
      tokenStatsTitle: 'Token 统计',
      timingStatsTitle: '耗时统计',
      timingWaitLabel: '首字等待',
      timingGenLabel: '模型生成',
      timingToolLabel: '工具执行',
      timingEmpty: '暂无可采集耗时记录',
      distTitle: 'Token 构成与耗时分布',
      distInput: '新增输入',
      distCache: '缓存读取',
      distOutput: '模型输出',
      distAvgTtft: '平均首字延迟',
      distAvgTps: '平均输出速度',
      distAvgDur: '平均请求耗时',
      distMaxDur: '最长请求耗时',
      rankProjectsTitle: '项目分布',
      rankSkillsTitle: '技能加载',
      rankToolsTitle: '工具调用',
      rankCommandsTitle: '命令执行',
      rankEmpty: '暂无相关记录',
      unitProjects: '项目',
      unitSkills: '技能',
      unitTools: '工具',
      unitCommands: '程序',
      unitTimes: '次',
      unitSessions: '会话',
      currentSessionTag: '当前',
      lastPreviewLabel: '最近',
      untitledSession: '旧会话',
      ungroupedProject: '未分组',
      showLegacySessions: '显示旧会话',
      hideLegacySessions: '隐藏旧会话',
      sessionsTitle: '会话列表',
      filterAllProjects: '全部',
      archiveAll: '全部会话',
      archiveActive: '仅会话',
      archiveOnly: '仅已归档',
      sortRecent: '最近更新',
      sortTokens: 'Token 总用量',
      sortContext: '当前上下文',
      pagePrev: '上一页',
      pageNext: '下一页',
      emptySessions: '当前筛选条件下暂无本地会话记录',
      sessionCacheTag: '缓存命中',
      sessionCallsTag: '次调用',
      heatmapMetrics: Object.freeze({
        tokens: 'Token',
        sessions: '会话',
        requests: '请求',
        cost: '参考费用'
      }),
      profileTitle: '个人用量主页',
      profileGuest: '当前账号',
      profileUnbound: '本地账本聚合视图',
      profileStatTotal: '累计 Token 数',
      profileStatPeak: 'Token 使用峰值',
      profileStatLongestTask: '最长任务用时',
      profileStatLongestStreak: '最长连续使用天数',
      profileStatCurrentStreak: '当前连续使用天数',
      profileStreakUnit: '天',
      profileHeatmapTitle: 'Token 活动热力图',
      profileHeatmapModes: Object.freeze({
        daily: '每天',
        weekly: '每周',
        monthly: '每月',
        yearly: '今年',
        cumulative: '累计总量'
      }),
      profileSubtabs: Object.freeze({
        tokens: 'Token 统计',
        models: '按模型',
        cost: 'API 参考金额',
        requests: '实时请求',
        cache: '缓存记录',
        plan: '套餐设置'
      }),
      profilePeriodAll: '累计处理',
      profilePeriodToday: '今日使用',
      profilePeriodMonth: '本月使用',
      profilePeriodYear: '年度使用',
      profileDailyAvg: '日均',
      profilePlanCompareTitle: '套餐档位参考对比',
      profilePlanCompareToggle: '展开档位明细',
      profilePlanCompareCollapse: '收起档位明细',
      profilePlanPriceTitle: '套餐价格',
      profilePlanPriceUnset: '待设置订阅国家与价格',
      profilePlanPriceFree: '免费',
      profilePlanPricePaid: '用户实付',
      profilePlanPricePreset: '官方定价',
      profilePlanPricePublic: '官方参考价',
      profilePlanPriceTierRange: '待选择 Ultra 具体档位',
      profilePlanPriceModePreset: '跟随参考价',
      profilePlanPriceModeCustom: '自定义实付',
      profilePlanPriceRegion: '订阅国家',
      profilePlanPriceCurrency: '订阅币种',
      profilePlanPriceCycle: '计费周期',
      profilePlanPriceBasis: '价格口径',
      profilePlanPriceUnknown: '未知',
      profilePlanPriceMatrix: '地区档位参考价',
      profilePlanPriceMatrixNote: '内置官方月付参考价矩阵. 数据基准',
      profilePlanPriceSpecs: '套餐权益',
      profilePlanPriceMultiplier: '额度倍率',
      profilePlanPriceStorage: '云端存储',
      profilePlanPricePrompt: 'Prompt 月积分',
      profilePlanPriceFlow: 'Flow 月积分',
      profilePlanPriceToggle: '展开参考价与权益',
      profilePlanPriceCollapse: '收起参考价与权益',
      profilePlanPricePerMonth: '月',
      sessionCtxTitle: '当前会话上下文',
      sessionCtxSubtitle: '当前会话上下文用量',
      sessionReqTitle: '请求明细',
      sessionReqNoSeg: '该请求未记录分段构成',
      sessionCtxNoUsage: '用量待确认',
      sessionCtxEmpty: '当前会话暂无可解析的上下文条目',
      sessionCtxItemsUnit: '项',
      sessionCtxBasisHost: '分类组成来自宿主会话实报与本地引导步骤解析',
      sessionCtxBasisEstimate: '宿主未提供分类明细，这里按真实会话内容字符量估算，仅作量级参考',
      sessionCtxEvents: '上下文事件',
      sessionCtxEventInject: '注入',
      sessionCtxEventWrite: '写入',
      sessionCtxEventCompact: '压缩',
      sessionCtxEventRefresh: '刷新',
      sessionCtxRecent: '最近上下文条目',
      sessionCtxNoPreview: '无内容摘要',
      sessionCtxCatSystem: '系统提示词',
      sessionCtxCatTools: '工具定义',
      sessionCtxCatUser: '用户消息',
      sessionCtxCatInjection: '注入内容',
      sessionCtxCatSkills: '技能注入',
      sessionCtxCatAssistant: '助手消息',
      sessionCtxCatToolResults: '工具结果',
      profileCacheTotalInput: '总输入含缓存',
      profileCacheOutput: '模型输出',
      profileCacheWriteShare: '缓存写入与新增输入占比',
      profileCacheNote: '口径统一自本机真实账本，含桌面端与 CLI 合并统计',
      profilePaletteTitle: '热力图色阶与面板外观自定义',
      profilePaletteReset: '恢复默认色阶',
      profileCsiTitle: '跨会话全局洞察大盘',
      profile7dTitle: '近 7 天用量与估算费用',
      profileReqEmpty: '暂无近期请求记录',
      profileModelEmpty: '暂无按模型消耗记录',
      profileHeatmapStart: '起点',
      profileHeatmapToday: '今日',
      profileCacheTitle: '全量缓存总览',
      profileCacheGlobalHit: '全局缓存命中率',
      profileCacheSessionHit: '当前会话命中率',
      profileCacheReadTokens: '累计缓存读取',
      profileCacheWriteInput: '新增非缓存输入',
      profileCacheSavedEst: '预估节省参考费用',
      profileCacheByModel: '按模型缓存命中表现',
      profileCacheNoModel: '暂无按模型缓存明细',
      profileInsightsTitle: '洞察',
      profileInsightTopModel: '常用模型占比',
      profileInsightEffort: '推理强度占比',
      profileInsightCachePerf: '缓存命中表现',
      profileInsightSkillsExplored: '已探索技能数',
      profileInsightSkillsTotal: '使用技能总数',
      profileInsightToolsTotal: '工具调用总数',
      profileInsightSourceSplit: '桌面端与 CLI 占比',
      profileInsightActiveDays: '活跃天数与会话数',
      profileUnrecorded: '未记录',
      views: Object.freeze({
        chat: '对话',
        trace: '时间线',
        context: '上下文',
        squad: 'swarm'
      }),
      viewSwitcherAria: '会话视角切换',
      emptySquad: '当前会话无子智能体记录',
      orchPlanner: '规划',
      orchExecutor: '执行',
      orchConfiguredOnly: '已配置',
      orchNotRecorded: '运行分工未记录',
      orchIdle: '等待任务事件',
      orchDualBusy: '规划与执行并行处理中',
      orchToExecutor: '交接给执行',
      orchBackToPlanner: '交回规划审查',
      orchTimelineTitle: '编排交接时间线',
      orchLocateTrace: '在轨迹中定位',
      orchRoleCalls: '对应调用',
      orchModelUnrecorded: '未记录',
      billingAllModels: '全部模型',
      billingBuiltinModels: '内置模型',
      billingExternalModels: '外部模型',
      billingUnpriced: '未定价',
      billingPeak: '高峰',
      billingOffPeak: '低峰',
      billingLongContext: '长上下文'
    }),
    'zh-TW': Object.freeze({
      sidebarNavLabel: '上下文彙總',
      pageTitle: '上下文彙總',
      pageSubtitle: '桌面與 CLI 本機合併帳本 · 工作階段上下文、Token 消耗與模型橫向比較',
      backToChat: '返回對話',
      refreshData: '重新整理',
      openSettings: '外掛設定',
      openProfileHome: '個人用量主頁',
      dateRangeAll: '全部時間',
      dateRange7d: '近 7 天',
      dateRange30d: '近 30 天',
      dateRangeCustom: '自訂',
      dateRangeApply: '套用',
      dateRangeClear: '清除',
      chartCustomTitle: '自訂範圍用量',
      sourceAll: '全部來源',
      sourceDesktop: '桌面端',
      sourceCli: 'CLI',
      allAccounts: '全部帳號',
      unattributedAccount: '無法歸屬的歷史',
      includeArchived: '含已封存',
      searchPlaceholder: '搜尋工作階段標題、專案或編號',
      kpiSessions: '全部工作階段',
      kpiArchivedSub: '已封存',
      kpiTokens: 'Token 消耗',
      kpiTurnsSub: '輪',
      kpiApiCost: '預估費用',
      kpiPricedSub: '已計價工作階段',
      kpiCacheHit: '快取命中率',
      kpiComputedSub: '參與計算',
      kpiToolCalls: '工具呼叫',
      kpiActiveTime: '活躍時長',
      kpiModelCallsSub: '次模型呼叫',
      chart7dTitle: '近 7 天用量',
      chart30dTitle: '近 30 天用量',
      chartAllTitle: '每日用量趨勢',
      chart7dEmpty: '暫無近 7 天消耗記錄',
      chart7dTokensLegend: 'Token 用量',
      chart7dCostLegend: '估算費用',
      heatmapTitle: '活躍度',
      heatmapModeSessions: '工作階段',
      heatmapModeTokens: 'Token 消耗',
      heatmapClearDay: '取消日期篩選',
      heatmapDayDetail: '當日詳情',
      heatmapLegendLess: '少',
      heatmapLegendMore: '多',
      tokenStatsTitle: 'Token 統計',
      timingStatsTitle: '耗時統計',
      timingWaitLabel: '首字等待',
      timingGenLabel: '模型生成',
      timingToolLabel: '工具執行',
      timingEmpty: '暫無可採集耗時記錄',
      distTitle: 'Token 構成與耗時分布',
      distInput: '新增輸入',
      distCache: '快取讀取',
      distOutput: '模型輸出',
      distAvgTtft: '平均首字延遲',
      distAvgTps: '平均輸出速度',
      distAvgDur: '平均請求耗時',
      distMaxDur: '最長請求耗時',
      rankProjectsTitle: '專案分布',
      rankSkillsTitle: '技能載入',
      rankToolsTitle: '工具呼叫',
      rankCommandsTitle: '命令執行',
      rankEmpty: '暫無相關記錄',
      unitProjects: '專案',
      unitSkills: '技能',
      unitTools: '工具',
      unitCommands: '程式',
      unitTimes: '次',
      unitSessions: '工作階段',
      currentSessionTag: '目前',
      lastPreviewLabel: '最近',
      untitledSession: '舊工作階段',
      ungroupedProject: '未分組',
      showLegacySessions: '顯示舊工作階段',
      hideLegacySessions: '隱藏舊工作階段',
      sessionsTitle: '工作階段清單',
      filterAllProjects: '全部',
      archiveAll: '全部工作階段',
      archiveActive: '僅工作階段',
      archiveOnly: '僅已封存',
      sortRecent: '最近更新',
      sortTokens: 'Token 總用量',
      sortContext: '目前上下文',
      pagePrev: '上一頁',
      pageNext: '下一頁',
      emptySessions: '目前篩選條件下暫無本機工作階段記錄',
      sessionCacheTag: '快取命中',
      sessionCallsTag: '次呼叫',
      heatmapMetrics: Object.freeze({
        tokens: 'Token',
        sessions: '工作階段',
        requests: '請求',
        cost: '參考費用'
      }),
      profileTitle: '個人用量主頁',
      profileGuest: '目前帳號',
      profileUnbound: '本機帳本聚合檢視',
      profileStatTotal: '累計 Token 數',
      profileStatPeak: 'Token 使用峰值',
      profileStatLongestTask: '最長任務用時',
      profileStatLongestStreak: '最長連續使用天數',
      profileStatCurrentStreak: '當前連續使用天數',
      profileStreakUnit: '天',
      profileHeatmapTitle: 'Token 活動熱力圖',
      profileHeatmapModes: Object.freeze({
        daily: '每天',
        weekly: '每週',
        monthly: '每月',
        yearly: '今年',
        cumulative: '累計總量'
      }),
      profileSubtabs: Object.freeze({
        tokens: 'Token 統計',
        models: '依模型',
        cost: 'API 參考金額',
        requests: '即時請求',
        cache: '快取紀錄',
        plan: '套餐設定'
      }),
      profilePeriodAll: '累計處理',
      profilePeriodToday: '今日使用',
      profilePeriodMonth: '本月使用',
      profilePeriodYear: '年度使用',
      profileDailyAvg: '日均',
      profilePlanCompareTitle: '方案檔位參考對比',
      profilePlanCompareToggle: '展開檔位明細',
      profilePlanCompareCollapse: '收起檔位明細',
      profilePlanPriceTitle: '方案價格',
      profilePlanPriceUnset: '待設定訂閱國家與價格',
      profilePlanPriceFree: '免費',
      profilePlanPricePaid: '使用者實付',
      profilePlanPricePreset: '官方定價',
      profilePlanPricePublic: '官方參考價',
      profilePlanPriceTierRange: '待選擇 Ultra 具體檔位',
      profilePlanPriceModePreset: '跟隨參考價',
      profilePlanPriceModeCustom: '自訂實付',
      profilePlanPriceRegion: '訂閱國家',
      profilePlanPriceCurrency: '訂閱幣別',
      profilePlanPriceCycle: '計費週期',
      profilePlanPriceBasis: '價格口徑',
      profilePlanPriceUnknown: '未知',
      profilePlanPriceMatrix: '地區檔位參考價',
      profilePlanPriceMatrixNote: '內建官方月付參考價矩陣. 資料基準',
      profilePlanPriceSpecs: '方案權益',
      profilePlanPriceMultiplier: '額度倍率',
      profilePlanPriceStorage: '雲端儲存',
      profilePlanPricePrompt: 'Prompt 月積分',
      profilePlanPriceFlow: 'Flow 月積分',
      profilePlanPriceToggle: '展開參考價與權益',
      profilePlanPriceCollapse: '收起參考價與權益',
      profilePlanPricePerMonth: '月',
      sessionCtxTitle: '目前工作階段上下文',
      sessionCtxSubtitle: '目前工作階段上下文用量',
      sessionReqTitle: '請求明細',
      sessionReqNoSeg: '此請求未記錄分段構成',
      sessionCtxNoUsage: '用量待確認',
      sessionCtxEmpty: '目前工作階段暫無可解析的上下文條目',
      sessionCtxItemsUnit: '項',
      sessionCtxBasisHost: '分類組成來自宿主工作階段實報與本機引導步驟解析',
      sessionCtxBasisEstimate: '宿主未提供分類明細，這裡依真實工作階段內容字元量估算，僅作量級參考',
      sessionCtxEvents: '上下文事件',
      sessionCtxEventInject: '注入',
      sessionCtxEventWrite: '寫入',
      sessionCtxEventCompact: '壓縮',
      sessionCtxEventRefresh: '重新整理',
      sessionCtxRecent: '最近上下文條目',
      sessionCtxNoPreview: '無內容摘要',
      sessionCtxCatSystem: '系統提示詞',
      sessionCtxCatTools: '工具定義',
      sessionCtxCatUser: '使用者訊息',
      sessionCtxCatInjection: '注入內容',
      sessionCtxCatSkills: '技能注入',
      sessionCtxCatAssistant: '助理訊息',
      sessionCtxCatToolResults: '工具結果',
      profileCacheTotalInput: '總輸入含快取',
      profileCacheOutput: '模型輸出',
      profileCacheWriteShare: '快取寫入與新增輸入占比',
      profileCacheNote: '口徑統一自本機真實帳本，含桌面端與 CLI 合併統計',
      profilePaletteTitle: '熱力圖色階與面板外觀自訂',
      profilePaletteReset: '恢復預設色階',
      profileCsiTitle: '跨工作階段全域洞察大盤',
      profile7dTitle: '近 7 天用量與估算費用',
      profileReqEmpty: '暫無近期請求記錄',
      profileModelEmpty: '暫無依模型消耗記錄',
      profileHeatmapStart: '起點',
      profileHeatmapToday: '今日',
      profileCacheTitle: '全量快取總覽',
      profileCacheGlobalHit: '全域快取命中率',
      profileCacheSessionHit: '目前工作階段命中率',
      profileCacheReadTokens: '累計快取讀取',
      profileCacheWriteInput: '新增非快取輸入',
      profileCacheSavedEst: '預估節省參考費用',
      profileCacheByModel: '依模型快取命中表現',
      profileCacheNoModel: '暫無依模型快取明細',
      profileInsightsTitle: '洞察',
      profileInsightTopModel: '常用模型占比',
      profileInsightEffort: '推理強度占比',
      profileInsightCachePerf: '快取命中表現',
      profileInsightSkillsExplored: '已探索技能數',
      profileInsightSkillsTotal: '使用技能總數',
      profileInsightToolsTotal: '工具呼叫總數',
      profileInsightSourceSplit: '桌面端與 CLI 占比',
      profileInsightActiveDays: '活躍天數與工作階段數',
      profileUnrecorded: '未記錄',
      views: Object.freeze({
        chat: '對話',
        trace: '軌跡',
        context: '上下文',
        squad: 'swarm'
      }),
      viewSwitcherAria: '工作階段視角切換',
      emptySquad: '目前工作階段無子智能體記錄',
      orchPlanner: '規劃',
      orchExecutor: '執行',
      orchConfiguredOnly: '已設定',
      orchNotRecorded: '執行分工未記錄',
      orchIdle: '等待任務事件',
      orchDualBusy: '規劃與執行並行處理中',
      orchToExecutor: '交接給執行',
      orchBackToPlanner: '交回規劃審查',
      orchTimelineTitle: '編排交接時間線',
      orchLocateTrace: '在軌跡中定位',
      orchRoleCalls: '對應呼叫',
      orchModelUnrecorded: '未記錄',
      billingAllModels: '全部模型',
      billingBuiltinModels: '內建模型',
      billingExternalModels: '外部模型',
      billingUnpriced: '未定價',
      billingPeak: '尖峰',
      billingOffPeak: '離峰',
      billingLongContext: '長上下文'
    }),
    en: Object.freeze({
      sidebarNavLabel: 'Context Summary',
      pageTitle: 'Context Summary',
      pageSubtitle: 'Merged desktop and CLI ledger · Session context, token usage, and model comparison',
      backToChat: 'Back to Chat',
      refreshData: 'Refresh',
      openSettings: 'Settings',
      openProfileHome: 'Usage Profile',
      dateRangeAll: 'All Time',
      dateRange7d: 'Last 7 Days',
      dateRange30d: 'Last 30 Days',
      dateRangeCustom: 'Custom',
      dateRangeApply: 'Apply',
      dateRangeClear: 'Clear',
      chartCustomTitle: 'Custom range usage',
      sourceAll: 'All Sources',
      sourceDesktop: 'Desktop',
      sourceCli: 'CLI',
      allAccounts: 'All Accounts',
      unattributedAccount: 'Unattributed history',
      includeArchived: 'Include archived',
      searchPlaceholder: 'Filter sessions by title, project, or id',
      kpiSessions: 'All Sessions',
      kpiArchivedSub: 'archived',
      kpiTokens: 'Token Usage',
      kpiTurnsSub: 'turns',
      kpiApiCost: 'Est. Cost',
      kpiPricedSub: 'priced sessions',
      kpiCacheHit: 'Cache Hit Rate',
      kpiComputedSub: 'measured',
      kpiToolCalls: 'Tool Calls',
      kpiActiveTime: 'Active Time',
      kpiModelCallsSub: 'model calls',
      chart7dTitle: 'Last 7 Days Usage',
      chart30dTitle: 'Last 30 Days Usage',
      chartAllTitle: 'Daily Usage Trend',
      chart7dEmpty: 'No usage recorded in the last 7 days',
      chart7dTokensLegend: 'Tokens',
      chart7dCostLegend: 'Est. Cost',
      heatmapTitle: 'Activity',
      heatmapModeSessions: 'Sessions',
      heatmapModeTokens: 'Tokens',
      heatmapClearDay: 'Clear day filter',
      heatmapDayDetail: 'Day Details',
      heatmapLegendLess: 'Less',
      heatmapLegendMore: 'More',
      tokenStatsTitle: 'Token Stats',
      timingStatsTitle: 'Latency Stats',
      timingWaitLabel: 'TTFT Wait',
      timingGenLabel: 'Generation',
      timingToolLabel: 'Tool Exec',
      timingEmpty: 'No latency records yet',
      distTitle: 'Token Mix and Latency',
      distInput: 'Uncached Input',
      distCache: 'Cache Read',
      distOutput: 'Output',
      distAvgTtft: 'Avg TTFT',
      distAvgTps: 'Avg Output Speed',
      distAvgDur: 'Avg Request Time',
      distMaxDur: 'Max Request Time',
      rankProjectsTitle: 'Projects',
      rankSkillsTitle: 'Skills',
      rankToolsTitle: 'Tools',
      rankCommandsTitle: 'Commands',
      rankEmpty: 'No records yet',
      unitProjects: 'projects',
      unitSkills: 'skills',
      unitTools: 'tools',
      unitCommands: 'programs',
      unitTimes: 'runs',
      unitSessions: 'sessions',
      currentSessionTag: 'Current',
      lastPreviewLabel: 'Last',
      untitledSession: 'Legacy session',
      ungroupedProject: 'Ungrouped',
      showLegacySessions: 'Show legacy sessions',
      hideLegacySessions: 'Hide legacy sessions',
      sessionsTitle: 'Sessions',
      filterAllProjects: 'All',
      archiveAll: 'All sessions',
      archiveActive: 'Sessions only',
      archiveOnly: 'Archived only',
      sortRecent: 'Recent',
      sortTokens: 'Total Tokens',
      sortContext: 'Context',
      pagePrev: 'Prev',
      pageNext: 'Next',
      emptySessions: 'No local sessions match current filters',
      sessionCacheTag: 'Cache',
      sessionCallsTag: 'calls',
      heatmapMetrics: Object.freeze({
        tokens: 'Tokens',
        sessions: 'Sessions',
        requests: 'Requests',
        cost: 'Ref Cost'
      }),
      profileTitle: 'Token Usage Profile',
      profileGuest: 'Active Account',
      profileUnbound: 'Local Ledger Overview',
      profileStatTotal: 'Total Tokens',
      profileStatPeak: 'Peak Usage',
      profileStatLongestTask: 'Longest Task',
      profileStatLongestStreak: 'Longest Streak',
      profileStatCurrentStreak: 'Current Streak',
      profileStreakUnit: 'd',
      profileHeatmapTitle: 'Token Activity Heatmap',
      profileHeatmapModes: Object.freeze({
        daily: 'Daily',
        weekly: 'Weekly',
        monthly: 'Monthly',
        yearly: 'This Year',
        cumulative: 'Cumulative'
      }),
      profileSubtabs: Object.freeze({
        tokens: 'Token Stats',
        models: 'By Model',
        cost: 'API Ref Cost',
        requests: 'Live Requests',
        cache: 'Cache Records',
        plan: 'Plan Settings'
      }),
      profilePeriodAll: 'All Time',
      profilePeriodToday: 'Today',
      profilePeriodMonth: 'This Month',
      profilePeriodYear: 'This Year',
      profileDailyAvg: 'Avg/day',
      profilePlanCompareTitle: 'Plan Tier Comparison',
      profilePlanCompareToggle: 'Show tier details',
      profilePlanCompareCollapse: 'Hide tier details',
      profilePlanPriceTitle: 'Plan price',
      profilePlanPriceUnset: 'Set subscription country and price',
      profilePlanPriceFree: 'Free',
      profilePlanPricePaid: 'Paid',
      profilePlanPricePreset: 'Official price',
      profilePlanPricePublic: 'Public reference',
      profilePlanPriceTierRange: 'Choose Ultra tier',
      profilePlanPriceModePreset: 'Follow reference',
      profilePlanPriceModeCustom: 'Custom paid',
      profilePlanPriceRegion: 'Country',
      profilePlanPriceCurrency: 'Currency',
      profilePlanPriceCycle: 'Billing cycle',
      profilePlanPriceBasis: 'Price basis',
      profilePlanPriceUnknown: 'Unknown',
      profilePlanPriceMatrix: 'Regional reference prices',
      profilePlanPriceMatrixNote: 'Built-in official monthly matrix. Basis',
      profilePlanPriceSpecs: 'Plan benefits',
      profilePlanPriceMultiplier: 'Multiplier',
      profilePlanPriceStorage: 'Cloud storage',
      profilePlanPricePrompt: 'Prompt credits / mo',
      profilePlanPriceFlow: 'Flow credits / mo',
      profilePlanPriceToggle: 'Show prices and benefits',
      profilePlanPriceCollapse: 'Hide prices and benefits',
      profilePlanPricePerMonth: 'mo',
      sessionCtxTitle: 'Current session context',
      sessionCtxSubtitle: 'Current session context usage',
      sessionReqTitle: 'Request detail',
      sessionReqNoSeg: 'No segment breakdown recorded for this request',
      sessionCtxNoUsage: 'Usage pending',
      sessionCtxEmpty: 'No parsable context entries in this session yet',
      sessionCtxItemsUnit: 'items',
      sessionCtxBasisHost: 'Composition comes from host-reported session data and local step parsing',
      sessionCtxBasisEstimate: 'Host exposed no composition detail, so this is estimated from real session text volume',
      sessionCtxEvents: 'Context events',
      sessionCtxEventInject: 'Inject',
      sessionCtxEventWrite: 'Write',
      sessionCtxEventCompact: 'Compact',
      sessionCtxEventRefresh: 'Refresh',
      sessionCtxRecent: 'Recent context entries',
      sessionCtxNoPreview: 'No preview',
      sessionCtxCatSystem: 'System prompt',
      sessionCtxCatTools: 'Tool definitions',
      sessionCtxCatUser: 'User messages',
      sessionCtxCatInjection: 'Injected content',
      sessionCtxCatSkills: 'Skill injection',
      sessionCtxCatAssistant: 'Assistant messages',
      sessionCtxCatToolResults: 'Tool results',
      profileCacheTotalInput: 'Total Input incl. Cache',
      profileCacheOutput: 'Model Output',
      profileCacheWriteShare: 'Cache Write and Uncached Share',
      profileCacheNote: 'Unified from local ledger combining desktop and CLI usage',
      profilePaletteTitle: 'Heatmap Palette and Appearance',
      profilePaletteReset: 'Reset Palette',
      profileCsiTitle: 'Cross-Session Insights Overview',
      profile7dTitle: 'Last 7 Days Usage and Est. Cost',
      profileReqEmpty: 'No recent request logs yet',
      profileModelEmpty: 'No per-model usage records yet',
      profileHeatmapStart: 'Start',
      profileHeatmapToday: 'Today',
      profileCacheTitle: 'Unified Cache Overview',
      profileCacheGlobalHit: 'Global Cache Hit',
      profileCacheSessionHit: 'Active Session Hit',
      profileCacheReadTokens: 'Total Cache Read',
      profileCacheWriteInput: 'Uncached Input',
      profileCacheSavedEst: 'Est. Cost Saved',
      profileCacheByModel: 'Cache Hit by Model',
      profileCacheNoModel: 'No per-model cache breakdown yet',
      profileInsightsTitle: 'Insights',
      profileInsightTopModel: 'Top Model',
      profileInsightEffort: 'Reasoning Effort Mix',
      profileInsightCachePerf: 'Cache Performance',
      profileInsightSkillsExplored: 'Skills Explored',
      profileInsightSkillsTotal: 'Total Skill Uses',
      profileInsightToolsTotal: 'Total Tool Calls',
      profileInsightSourceSplit: 'Desktop vs CLI Share',
      profileInsightActiveDays: 'Active Days and Sessions',
      profileUnrecorded: 'Unrecorded',
      views: Object.freeze({
        chat: 'Chat',
        trace: 'Trace',
        context: 'Context',
        squad: 'swarm'
      }),
      viewSwitcherAria: 'Session view switcher',
      emptySquad: 'No verified subagents in this session',
      orchPlanner: 'Planner',
      orchExecutor: 'Executor',
      orchConfiguredOnly: 'Configured',
      orchNotRecorded: 'Runtime split not recorded',
      orchIdle: 'Waiting for events',
      orchDualBusy: 'Planner and Executor active in parallel',
      orchToExecutor: 'Handed off to Executor',
      orchBackToPlanner: 'Returned to Planner for review',
      orchTimelineTitle: 'Orchestration Handoff Timeline',
      orchLocateTrace: 'Locate in Trace',
      orchRoleCalls: 'Calls',
      orchModelUnrecorded: 'Unrecorded',
      billingAllModels: 'All models',
      billingBuiltinModels: 'Built-in',
      billingExternalModels: 'External models',
      billingUnpriced: 'Unpriced',
      billingPeak: 'Peak',
      billingOffPeak: 'Off-peak',
      billingLongContext: 'Long context'
    })
  });

  const INSIGHTS_LANG_LOOKUP = Object.freeze((() => {
    const codes = [
      'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de',
      'pt-BR', 'it', 'ru', 'uk', 'ar', 'hi', 'id', 'vi',
      'th', 'tr', 'nl', 'pl', 'nb-NO', 'es-419', 'bn', 'cs',
      'fi', 'fil', 'kk', 'ms', 'ro', 'si', 'sv', 'uz'
    ];
    const map = Object.create(null);
    for (const c of codes) {
      const lo = c.toLowerCase();
      map[lo] = c;
      map[lo.replace(/-/g, '_')] = c;
      const base = lo.split('-')[0];
      if (!map[base] && base !== 'zh') map[base] = c;
    }
    map['zh'] = 'zh-CN';
    map['zh-hans'] = 'zh-CN';
    map['zh_hans'] = 'zh-CN';
    map['zh-sg'] = 'zh-CN';
    map['zh-hk'] = 'zh-TW';
    map['zh_hk'] = 'zh-TW';
    map['zh-mo'] = 'zh-TW';
    map['zh-hant'] = 'zh-TW';
    map['zh_hant'] = 'zh-TW';
    map['pt'] = 'pt-BR';
    map['nb'] = 'nb-NO';
    map['no'] = 'nb-NO';
    map['tl'] = 'fil';
    return map;
  })());

  function resolveLang(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang);
    }
    const raw = String(lang || '').trim().toLowerCase().replace(/_/g, '-');
    if (!raw) return 'zh-CN';
    if (INSIGHTS_LANG_LOOKUP[raw]) return INSIGHTS_LANG_LOOKUP[raw];
    const base = raw.split('-')[0];
    if (base === 'zh') {
      return /(?:tw|hk|mo|hant)/.test(raw) ? 'zh-TW' : 'zh-CN';
    }
    if (base === 'es' && /419|mx|ar|co|cl|pe/.test(raw)) return 'es-419';
    return INSIGHTS_LANG_LOOKUP[base] || 'zh-CN';
  }

  function getInsightsCopy(lang) {
    const norm = resolveLang(lang);
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(norm, INSIGHTS_I18N, 'insights');
    }
    return INSIGHTS_I18N[norm] || INSIGHTS_I18N.en || INSIGHTS_I18N['zh-CN'];
  }

  const IV_MAX_PHYSICAL_TPS = 5000;
  const IV_SLEEP_TTFT_RATIO = 1.05;
  const IV_SLEEP_TTFT_GRACE_MS = 500;

  function ivHasExplicitInvalidNum(rawVal, allowZero = true) {
    if (rawVal === undefined || rawVal === null || rawVal === '') return false;
    if (typeof rawVal === 'boolean') return true;
    const n = Number(rawVal);
    if (!Number.isFinite(n)) return true;
    return allowZero ? n < 0 : n <= 0;
  }

  function sanitizeInsightsSpeedRecord(rec) {
    if (!rec || typeof rec !== 'object') {
      return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs: 0 };
    }
    const arch = rec.speedArchive && typeof rec.speedArchive === 'object' ? rec.speedArchive : null;
    const rawToolMs = Number(rec.toolDurationMs ?? 0);
    const toolDurationMs = Number.isFinite(rawToolMs) && rawToolMs > 0 ? rawToolMs : 0;

    if ((rec.status && String(rec.status).toLowerCase() !== 'final') || rec.isEstimated === true || rec.isSynthetic === true) {
      return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs };
    }

    const hasOutField = rec.outputTokens !== undefined || rec.output !== undefined || (arch !== null && arch.outputTokens !== undefined);
    const rawOut = rec.outputTokens ?? rec.output ?? arch?.outputTokens;
    if (hasOutField) {
      const outNum = Number(rawOut);
      if (!Number.isFinite(outNum) || outNum <= 0) {
        return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs };
      }
    }

    const rawDurTop = rec.durationMs ?? rec.elapsedMs ?? rec.genDurationMs ?? (rec.durationSec !== undefined ? rec.durationSec : undefined);
    const rawDurArch = arch ? (arch.durationMs ?? arch.durationSec) : undefined;
    const rawTtftTop = rec.ttftMs ?? (rec.ttftSec !== undefined ? rec.ttftSec : undefined);
    const rawTtftArch = arch ? (arch.ttftMs ?? arch.ttftSec) : undefined;
    const rawTpsTop = rec.streamingTps ?? rec.streamTps ?? rec.tps ?? rec.tokensPerSec ?? rec.e2eTps;
    const rawTpsArch = arch ? (arch.streamingTps ?? arch.tps ?? arch.tokensPerSec) : undefined;

    if (
      ivHasExplicitInvalidNum(rawDurTop, false)
      || ivHasExplicitInvalidNum(rawDurArch, false)
      || ivHasExplicitInvalidNum(rec.streamingSec, true)
      || ivHasExplicitInvalidNum(arch?.streamingSec, true)
      || ivHasExplicitInvalidNum(rawTtftTop, true)
      || ivHasExplicitInvalidNum(rawTtftArch, true)
      || ivHasExplicitInvalidNum(rawTpsTop, true)
      || ivHasExplicitInvalidNum(rawTpsArch, true)
    ) {
      return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs };
    }

    const readFin = (obj, k) => {
      const v = obj?.[k];
      if (v === undefined || v === null || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const dMsDirect = readFin(rec, 'durationMs') ?? readFin(rec, 'elapsedMs') ?? readFin(rec, 'genDurationMs') ?? readFin(arch, 'durationMs');
    const dSec = readFin(rec, 'durationSec') ?? readFin(arch, 'durationSec');
    const durationMs = dMsDirect !== null ? dMsDirect : (dSec !== null ? dSec * 1000 : null);
    if (durationMs !== null && durationMs <= 0) {
      return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs };
    }

    const streamSec = readFin(rec, 'streamingSec') ?? readFin(arch, 'streamingSec');
    if (streamSec !== null && streamSec < 0) {
      return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs };
    }

    const tMsDirect = readFin(rec, 'ttftMs') ?? readFin(arch, 'ttftMs');
    const tSec = readFin(rec, 'ttftSec') ?? readFin(arch, 'ttftSec');
    const ttftMs = tMsDirect !== null ? tMsDirect : (tSec !== null ? tSec * 1000 : null);
    if (ttftMs !== null && ttftMs < 0) {
      return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs };
    }

    const outVal = hasOutField ? Number(rawOut) : (readFin(rec, 'outputTokens') ?? readFin(rec, 'output') ?? 0);
    if (outVal > 0 && streamSec !== null && streamSec > 0 && (outVal / streamSec) > IV_MAX_PHYSICAL_TPS) {
      return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs };
    }
    const e2eVal = readFin(rec, 'tps') ?? readFin(rec, 'tokensPerSec') ?? readFin(rec, 'e2eTps') ?? readFin(arch, 'tps') ?? readFin(arch, 'tokensPerSec');
    if ((e2eVal !== null && e2eVal > 1500) || (outVal > 0 && durationMs !== null && durationMs > 0 && (outVal / (durationMs / 1000)) > 1500)) {
      return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs };
    }
    let tps = readFin(rec, 'streamingTps')
      ?? readFin(rec, 'streamTps')
      ?? readFin(arch, 'streamingTps')
      ?? e2eVal;
    if (tps === null && outVal > 0 && durationMs !== null && durationMs > 0) {
      tps = outVal / (durationMs / 1000);
    }
    if (tps !== null && tps > IV_MAX_PHYSICAL_TPS) {
      return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs };
    }

    const impliedDurMs = durationMs !== null
      ? durationMs
      : ((outVal > 0 && tps !== null && tps > 0) ? ((outVal / tps) * 1000) : null);
    if (ttftMs !== null && impliedDurMs !== null && impliedDurMs > 0 && ttftMs > impliedDurMs * IV_SLEEP_TTFT_RATIO + IV_SLEEP_TTFT_GRACE_MS) {
      return { disqualified: true, durationMs: null, ttftMs: null, tps: null, toolDurationMs };
    }

    return {
      disqualified: false,
      durationMs: durationMs !== null && durationMs > 0 ? durationMs : null,
      ttftMs: ttftMs !== null && ttftMs > 0 ? ttftMs : null,
      tps: tps !== null && tps > 0 && tps <= IV_MAX_PHYSICAL_TPS ? tps : null,
      toolDurationMs
    };
  }

  function ivFnvMixStr(pair, str) {
    const s = String(str ?? '');
    let h1 = pair[0] >>> 0;
    let h2 = pair[1] >>> 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (c + i) & 0xffff;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    h1 ^= 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= 0xa5;
    h2 = Math.imul(h2, 0xc2b2ae35) >>> 0;
    pair[0] = h1;
    pair[1] = h2;
  }

  function ivFnvMixNum(pair, val) {
    let tag = 0;
    let lo = 0;
    let hi = 0;
    if (val === undefined) {
      tag = 1;
    } else if (val === null || val === '') {
      tag = 2;
    } else if (typeof val === 'boolean') {
      tag = val ? 4 : 3;
    } else {
      const n = Number(val);
      if (Number.isNaN(n)) {
        tag = 5;
      } else if (!Number.isFinite(n)) {
        tag = n > 0 ? 6 : 7;
      } else {
        tag = 8;
        const scaled = Math.round(n * 1000);
        lo = scaled | 0;
        hi = Math.trunc(scaled / 4294967296) | 0;
      }
    }
    let h1 = pair[0] >>> 0;
    let h2 = pair[1] >>> 0;
    h1 ^= tag;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h1 ^= lo >>> 0;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (tag << 4) ^ (hi >>> 0);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    h2 ^= lo >>> 0;
    h2 = Math.imul(h2, 0xc2b2ae35) >>> 0;
    pair[0] = h1;
    pair[1] = h2;
  }

  function ivFormatFnvHex(pair) {
    return `${(pair[0] >>> 0).toString(16).padStart(8, '0')}${(pair[1] >>> 0).toString(16).padStart(8, '0')}`;
  }

  function ivMixOneSpeedItem(pair, r) {
    if (!r || typeof r !== 'object') {
      ivFnvMixNum(pair, null);
      return;
    }
    ivFnvMixStr(pair, r.callId || r.responseId || r.model || r.modelKey || '');
    ivFnvMixStr(pair, r.source || '');
    ivFnvMixStr(pair, r.accountScopeKey || '');
    ivFnvMixStr(pair, r.date || '');
    ivFnvMixNum(pair, r.timestamp);
    ivFnvMixNum(pair, r.outputTokens ?? r.output);
    ivFnvMixNum(pair, r.inputTokens ?? r.input);
    ivFnvMixNum(pair, r.durationSec ?? r.durationMs ?? r.elapsedMs);
    ivFnvMixNum(pair, r.ttftSec ?? r.ttftMs);
    ivFnvMixNum(pair, r.streamingTps ?? r.streamTps ?? r.tps ?? r.tokensPerSec);
    ivFnvMixNum(pair, r.costUSD);
  }

  function ivMixSpeedArray(pair, list) {
    const arr = Array.isArray(list) ? list : [];
    const len = arr.length;
    ivFnvMixNum(pair, len);
    if (!len) return;
    if (len <= 64) {
      for (let i = 0; i < len; i++) ivMixOneSpeedItem(pair, arr[i]);
      return;
    }
    for (let i = 0; i < 12; i++) ivMixOneSpeedItem(pair, arr[i]);
    const tailStart = Math.max(12, len - 20);
    const span = tailStart - 12;
    if (span > 0) {
      const step = Math.max(1, Math.floor(span / 24));
      for (let idx = 12; idx < tailStart; idx += step) ivMixOneSpeedItem(pair, arr[idx]);
    }
    for (let i = tailStart; i < len; i++) ivMixOneSpeedItem(pair, arr[i]);
  }

  function ivMixOneSessionItem(pair, s) {
    if (!s || typeof s !== 'object') {
      ivFnvMixNum(pair, null);
      return;
    }
    ivFnvMixStr(pair, s.sessionId || s.cascadeId || '');
    ivFnvMixStr(pair, s.sidebarTitle || s.displayTitle || s.realTitle || s.title || s.firstUserMessage || '');
    ivFnvMixStr(pair, s.workspaceTag || s.project || s.projectId || '');
    ivFnvMixStr(pair, s.source || '');
    ivFnvMixStr(pair, s.accountScopeKey || '');
    ivFnvMixStr(pair, s.date || '');
    ivFnvMixNum(pair, s.updatedAt);
    ivFnvMixNum(pair, Boolean(s.archived || s.isArchived));
    ivFnvMixNum(pair, s.totalTokens);
    ivFnvMixNum(pair, s.inputTokens);
    ivFnvMixNum(pair, s.cacheReadTokens);
    ivFnvMixNum(pair, s.outputTokens);
    ivFnvMixNum(pair, s.costUSD);
    ivFnvMixNum(pair, s.callCount ?? s.turnCount ?? s.turns);
    ivFnvMixNum(pair, s.toolCount);
    ivFnvMixNum(pair, s.durationMs);
    ivFnvMixNum(pair, s.ttftMs);
    ivFnvMixNum(pair, s.streamingTps ?? s.tps);
    ivFnvMixNum(pair, s.contextUsed ?? s.currentContextTokens ?? s.lastContextTokens);
  }

  function ivMixSessionsArray(pair, list) {
    const arr = Array.isArray(list) ? list : [];
    const len = arr.length;
    ivFnvMixNum(pair, len);
    if (!len) return;
    if (len <= 64) {
      for (let i = 0; i < len; i++) ivMixOneSessionItem(pair, arr[i]);
      return;
    }
    for (let i = 0; i < 16; i++) ivMixOneSessionItem(pair, arr[i]);
    const tailStart = Math.max(16, len - 16);
    const span = tailStart - 16;
    if (span > 0) {
      const step = Math.max(1, Math.floor(span / 24));
      for (let idx = 16; idx < tailStart; idx += step) ivMixOneSessionItem(pair, arr[idx]);
    }
    for (let i = tailStart; i < len; i++) ivMixOneSessionItem(pair, arr[i]);
  }

  function ivMixDailyMap(pair, dailyMap) {
    if (!dailyMap || typeof dailyMap !== 'object') {
      ivFnvMixNum(pair, 0);
      return;
    }
    const keys = Object.keys(dailyMap);
    const len = keys.length;
    ivFnvMixNum(pair, len);
    if (!len) return;
    const mixDay = (k) => {
      const d = dailyMap[k];
      ivFnvMixStr(pair, k);
      ivFnvMixNum(pair, d?.total ?? d?.tokens ?? 0);
      ivFnvMixNum(pair, d?.input ?? 0);
      ivFnvMixNum(pair, d?.cache ?? 0);
      ivFnvMixNum(pair, d?.output ?? 0);
      ivFnvMixNum(pair, d?.costUSD ?? 0);
      ivFnvMixNum(pair, d?.sessions ?? 0);
      ivFnvMixNum(pair, d?.calls ?? d?.steps ?? 0);
    };
    if (len <= 64) {
      for (let i = 0; i < len; i++) mixDay(keys[i]);
      return;
    }
    for (let i = 0; i < 12; i++) mixDay(keys[i]);
    const tailStart = Math.max(12, len - 20);
    const step = Math.max(1, Math.floor((tailStart - 12) / 24));
    for (let idx = 12; idx < tailStart; idx += step) mixDay(keys[idx]);
    for (let i = tailStart; i < len; i++) mixDay(keys[i]);
  }

  function ivMixRankedList(pair, list) {
    const arr = Array.isArray(list) ? list : [];
    ivFnvMixNum(pair, arr.length);
    const lim = Math.min(arr.length, 32);
    for (let i = 0; i < lim; i++) {
      const it = arr[i];
      ivFnvMixStr(pair, it?.name || '');
      ivFnvMixNum(pair, it?.count ?? 0);
      ivFnvMixNum(pair, it?.tokens ?? 0);
    }
  }

  const SESSION_TOPBAR_OVERFLOW_STYLE_ID = 'ag-session-topbar-overflow-guard-style';
  const SESSION_TOPBAR_OVERFLOW_CSS = `
    [data-om-session-tabs="true"][data-theme="light"]:not([data-panel-tone="dark"]),
    [data-om-session-tabs="true"][data-panel-tone="light"],
    html.light [data-om-session-tabs="true"]:not([data-panel-tone="dark"]),
    html[data-theme="light"] [data-om-session-tabs="true"]:not([data-panel-tone="dark"]) {
      --om-st-bg: rgba(244, 244, 247, 0.98) !important;
    }
    .om-st-tablist {
      background: var(--om-st-bg) !important;
    }
    .om-st-tablist:not([data-om-overflow="true"]),
    .om-st-tablist[data-om-overflow="false"] {
      overflow-x: hidden !important;
    }
    .om-st-tablist[data-om-overflow="true"] {
      overflow-x: auto !important;
    }
    .om-st-tablist > .ag-seg-hover-pill[data-hover-active="false"] {
      width: 0px !important;
      transition: opacity 135ms cubic-bezier(0.22, 1, 0.36, 1) !important;
    }
  `;

  function ensureSessionTopbarPillbarOverflowStyle(doc) {
    if (!doc || !doc.head || typeof doc.createElement !== 'function' || typeof doc.head.appendChild !== 'function') {
      return null;
    }
    try {
      const existing = typeof doc.getElementById === 'function'
        ? doc.getElementById(SESSION_TOPBAR_OVERFLOW_STYLE_ID)
        : doc.querySelector?.(`#${SESSION_TOPBAR_OVERFLOW_STYLE_ID}`);
      if (existing) return existing;
      const styleEl = doc.createElement('style');
      styleEl.id = SESSION_TOPBAR_OVERFLOW_STYLE_ID;
      styleEl.setAttribute?.('data-ag-ws-owned', 'true');
      styleEl.textContent = SESSION_TOPBAR_OVERFLOW_CSS;
      doc.head.appendChild(styleEl);
      return styleEl;
    } catch {
      return null;
    }
  }

  const SIDEBAR_INSIGHTS_HOST_CSS = `
    ${SESSION_TOPBAR_OVERFLOW_CSS}
    #${SIDEBAR_INSIGHTS_BTN_ID} {
      position: relative !important;
      display: flex !important;
      align-items: center !important;
      justify-content: flex-start !important;
      width: 100% !important;
      min-width: 0 !important;
      box-sizing: border-box !important;
      border: none !important;
      text-align: left !important;
      cursor: pointer !important;
      outline: none !important;
      background: transparent !important;
      color: var(--ag-si-resolved-inactive-color, var(--secondary-foreground, var(--foreground, #3f3f46))) !important;
      opacity: 1 !important;
      transition: background-color 120ms ease, color 120ms ease !important;
      user-select: none !important;
    }
    #${SIDEBAR_INSIGHTS_BTN_ID}[data-ag-si-theme="light"] {
      --ag-si-fallback-inactive-color: #3f3f46;
      --ag-si-fallback-active-color: #0a0a0c;
      --ag-si-fallback-active-bg: rgba(10, 10, 12, 0.08);
      --ag-si-fallback-hover-bg: rgba(10, 10, 12, 0.045);
    }
    #${SIDEBAR_INSIGHTS_BTN_ID}[data-ag-si-theme="dark"] {
      --ag-si-fallback-inactive-color: #a1a1aa;
      --ag-si-fallback-active-color: #f4f4f5;
      --ag-si-fallback-active-bg: rgba(255, 255, 255, 0.09);
      --ag-si-fallback-hover-bg: rgba(255, 255, 255, 0.055);
    }
    #${SIDEBAR_INSIGHTS_BTN_ID}:hover {
      background: var(--ag-si-resolved-hover-bg, var(--sidebar-muted, var(--ag-si-fallback-hover-bg, rgba(128, 128, 128, 0.12)))) !important;
      color: var(--ag-si-resolved-active-color, var(--foreground, var(--ag-si-fallback-active-color, inherit))) !important;
    }
    #${SIDEBAR_INSIGHTS_BTN_ID}:focus-visible {
      outline: 2px solid var(--primary, var(--ag-host-accent, #3274f6)) !important;
      outline-offset: -1px !important;
    }
    #${SIDEBAR_INSIGHTS_BTN_ID}[data-active="true"],
    #${SIDEBAR_INSIGHTS_BTN_ID}[aria-current="page"] {
      background: var(--ag-si-resolved-active-bg, var(--sidebar-secondary, var(--secondary, var(--ag-si-fallback-active-bg, rgba(128, 128, 128, 0.16))))) !important;
      color: var(--ag-si-resolved-active-color, var(--foreground, var(--ag-si-fallback-active-color, inherit))) !important;
      opacity: 1 !important;
    }
    #${SIDEBAR_INSIGHTS_BTN_ID} .ag-sidebar-insights-icon-wrap {
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex: 0 0 auto !important;
      pointer-events: none !important;
    }
    #${SIDEBAR_INSIGHTS_BTN_ID} .ag-sidebar-insights-icon {
      display: block !important;
      flex: 0 0 auto !important;
      pointer-events: none !important;
    }
    #${SIDEBAR_INSIGHTS_BTN_ID} .ag-sidebar-insights-label {
      flex: 1 1 auto !important;
      min-width: 0 !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      white-space: nowrap !important;
      pointer-events: none !important;
      font: inherit !important;
      line-height: inherit !important;
      letter-spacing: inherit !important;
      color: inherit !important;
    }
    [data-ag-insights-active="true"] [data-ag-si-muted="true"] {
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
    }
    #${INSIGHTS_FULLPAGE_ID},
    #${PROFILE_HOME_PAGE_ID} {
      position: absolute !important;
      inset: 0 !important;
      z-index: ${FULLPAGE_Z_INDEX} !important;
      display: flex !important;
      flex-direction: column !important;
      box-sizing: border-box !important;
      width: 100% !important;
      max-width: 100% !important;
      height: 100% !important;
      overflow-y: auto !important;
      overflow-x: hidden !important;
      overflow-anchor: none !important;
      container-type: inline-size !important;
      container-name: ag-ci-page !important;
      scroll-behavior: auto !important;
      background-color: var(--ag-custom-panel-bg, var(--ag-host-bg, var(--ag-host-theme-bg, var(--ag-si-page-bg, var(--background, #151518))))) !important;
      background: var(--ag-custom-panel-bg, var(--ag-host-bg, var(--ag-host-theme-bg, var(--ag-si-page-bg, var(--background, #151518))))) !important;
      opacity: 1 !important;
      color: var(--ag-host-fg, var(--foreground, #ececef)) !important;
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif) !important;
      text-rendering: optimizeLegibility;
      font-feature-settings: "cv02", "cv03", "cv04", "cv11", "ss01";
      -webkit-app-region: no-drag !important;
      app-region: no-drag !important;
    }
    #${INSIGHTS_FULLPAGE_ID}:not([hidden]) *,
    #${PROFILE_HOME_PAGE_ID}:not([hidden]) *,
    #ag-themed-select-menu,
    #ag-themed-select-menu *,
    #ag-ci-archive-menu,
    #ag-ci-archive-menu *,
    [data-ag-no-drag-surface="true"]:not([hidden]),
    [data-ag-no-drag-surface="true"]:not([hidden]) * {
      -webkit-app-region: no-drag !important;
      app-region: no-drag !important;
    }
    #${INSIGHTS_FULLPAGE_ID}[hidden],
    #${PROFILE_HOME_PAGE_ID}[hidden] {
      display: none !important;
    }
    html.ag-theme-switching #${INSIGHTS_FULLPAGE_ID},
    html.ag-theme-switching #${INSIGHTS_FULLPAGE_ID} *,
    html.ag-theme-switching #${PROFILE_HOME_PAGE_ID},
    html.ag-theme-switching #${PROFILE_HOME_PAGE_ID} *,
    html.ag-theme-switching #${SIDEBAR_INSIGHTS_BTN_ID},
    html.ag-theme-switching #${SIDEBAR_INSIGHTS_BTN_ID} * {
      transition: none !important;
    }

    #${PROFILE_HOME_PAGE_ID}[dir="rtl"],
    #${INSIGHTS_FULLPAGE_ID}[dir="rtl"] {
      direction: rtl !important;
      text-align: right !important;
    }

    #${PROFILE_HOME_PAGE_ID}[dir="rtl"] svg,
    #${PROFILE_HOME_PAGE_ID}[dir="rtl"] canvas,
    #${PROFILE_HOME_PAGE_ID}[dir="rtl"] code,
    #${PROFILE_HOME_PAGE_ID}[dir="rtl"] .ag-ph-stat-val,
    #${PROFILE_HOME_PAGE_ID}[dir="rtl"] .ag-ph-period-val,
    #${PROFILE_HOME_PAGE_ID}[dir="rtl"] .ag-ph-plan-price-val,
    #${PROFILE_HOME_PAGE_ID}[dir="rtl"] .ag-ph-plan-price-cny,
    #${PROFILE_HOME_PAGE_ID}[dir="rtl"] .om-hm-sum-val,
    #${INSIGHTS_FULLPAGE_ID}[dir="rtl"] svg,
    #${INSIGHTS_FULLPAGE_ID}[dir="rtl"] code {
      direction: ltr !important;
      unicode-bidi: isolate !important;
    }

    #${PROFILE_HOME_PAGE_ID} .ag-ph-stat-lbl,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-card-title,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-btn,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-seg-btn {
      overflow-wrap: anywhere !important;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="dark"],
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="dark"] {
      --ag-ci-bg: var(--ag-custom-panel-bg, var(--ag-host-bg, #151518));
      --ag-ci-surface: var(--ag-host-card, var(--ag-host-surface, var(--ag-panel-card, #1f1f24)));
      --ag-ci-surface-2: var(--ag-host-surface, var(--ag-host-card, var(--ag-panel-surface, #25252b)));
      --ag-ci-elevated: var(--ag-panel-elevated, var(--ag-host-surface-elevated, #2a2a31));
      --ag-ci-inset: var(--ag-panel-inset, var(--ag-host-surface-inset, #18181c));
      --ag-ci-hover: var(--ag-panel-row-bg, var(--ag-panel-surface, var(--ag-host-surface, #2b2b32)));
      --ag-ci-line: var(--ag-host-border, rgba(255, 255, 255, 0.12));
      --ag-ci-line-strong: var(--ag-host-control-border, rgba(255, 255, 255, 0.2));
      --ag-ci-text: var(--ag-host-fg, #f2f2f4);
      --ag-ci-muted: var(--ag-host-fg-secondary, #a1a1aa);
      --ag-ci-faint: var(--ag-host-fg-muted, #8e8e9c);
      --ag-ci-accent: var(--ag-host-accent, #4f8cff);
      --ag-ci-accent-text: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, #93c5fd));
      --background: var(--ag-ci-bg);
      --foreground: var(--ag-ci-text);
      --card: var(--ag-ci-surface);
      --card-foreground: var(--ag-ci-text);
      --popover: var(--ag-panel-popover-bg, var(--ag-ci-elevated));
      --popover-foreground: var(--ag-ci-text);
      --secondary: var(--ag-ci-surface-2);
      --muted: var(--ag-ci-hover);
      --muted-foreground: var(--ag-ci-muted);
      --border: var(--ag-ci-line);
      --input: var(--ag-ci-inset);
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"],
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] {
      --ag-ci-bg: var(--ag-custom-panel-bg, var(--ag-host-bg, #ffffff));
      --ag-ci-surface: var(--ag-host-card, var(--ag-host-surface, var(--ag-panel-card, #ffffff)));
      --ag-ci-surface-2: var(--ag-host-surface, var(--ag-host-card, var(--ag-panel-surface, #f4f5f7)));
      --ag-ci-elevated: var(--ag-panel-elevated, var(--ag-host-surface-elevated, #ffffff));
      --ag-ci-inset: var(--ag-panel-inset, var(--ag-host-surface-inset, #f1f2f5));
      --ag-ci-hover: var(--ag-panel-row-bg, var(--ag-panel-surface, var(--ag-host-surface, #eceef2)));
      --ag-ci-line: var(--ag-host-border, rgba(15, 23, 42, 0.12));
      --ag-ci-line-strong: var(--ag-host-control-border, rgba(15, 23, 42, 0.22));
      --ag-ci-text: var(--ag-host-fg, #18181b);
      --ag-ci-muted: var(--ag-host-fg-secondary, #52525b);
      --ag-ci-faint: var(--ag-host-fg-muted, #64748b);
      --ag-ci-accent: var(--ag-host-accent, #2563eb);
      --ag-ci-accent-text: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, #1d4ed8));
      --background: var(--ag-ci-bg);
      --foreground: var(--ag-ci-text);
      --card: var(--ag-ci-surface);
      --card-foreground: var(--ag-ci-text);
      --popover: var(--ag-panel-popover-bg, var(--ag-ci-elevated));
      --popover-foreground: var(--ag-ci-text);
      --secondary: var(--ag-ci-surface-2);
      --muted: var(--ag-ci-hover);
      --muted-foreground: var(--ag-ci-muted);
      --border: var(--ag-ci-line);
      --input: var(--ag-ci-inset);
      --ag-si-page-bg: var(--ag-custom-panel-bg, var(--ag-host-bg, var(--ag-host-theme-bg, var(--ag-ci-bg, #ffffff))));
      color: var(--ag-ci-text) !important;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-heat-cell:not([data-level]),
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-heat-dot:not([data-level]),
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-heat-dot:not([data-level]) {
      background: rgba(0, 0, 0, 0.07) !important;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-stack-bar,
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-stack-bar,
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-rank-track {
      background: rgba(0, 0, 0, 0.08) !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-shell {
      width: 100%;
      max-width: 1360px;
      min-width: 0;
      margin: 0 auto;
      padding: calc(28px + max(var(--ag-si-float-inset-top, 0px), var(--ag-si-win-controls-inset-top, 0px))) 24px 48px;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-title {
      margin: 0;
      font-size: 20px;
      font-weight: 450;
      line-height: 1.3;
      color: var(--ag-ci-text, var(--ag-host-fg, #f4f4f6));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-subtitle {
      margin: 4px 0 0;
      font-size: 12.5px;
      color: var(--ag-ci-muted, var(--ag-host-fg-secondary, #9a9aa6));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-btn {
      height: 30px;
      padding: 0 12px;
      border-radius: 999px;
      border: 1px solid var(--ag-ci-line, var(--ag-host-border, rgba(128, 128, 128, 0.28)));
      background: var(--ag-ci-surface-2, var(--ag-panel-surface, var(--ag-host-surface, #25252b)));
      color: var(--ag-ci-text, var(--ag-host-fg, #ececef));
      font-family: inherit;
      font-size: 12px;
      font-weight: 400;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-btn:hover {
      background: var(--ag-ci-hover, var(--ag-panel-row-bg, var(--ag-host-surface, #2b2b32)));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-btn:active:not(:disabled) { transform: scale(0.97); }
    @keyframes agRefreshSpin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-refresh-btn {
      transition: transform 150ms cubic-bezier(0.23, 1, 0.32, 1), background-color 150ms ease, opacity 140ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-refresh-btn:active:not(:disabled) { transform: scale(0.96); }
    #${INSIGHTS_FULLPAGE_ID} .ag-refresh-btn svg {
      flex: none;
      transform-origin: 50% 50%;
      transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-refresh-btn:hover:not(:disabled) svg { transform: rotate(35deg); }
    #${INSIGHTS_FULLPAGE_ID} .ag-refresh-btn.is-spinning svg,
    #${INSIGHTS_FULLPAGE_ID} .ag-refresh-btn[data-spinning="true"] svg {
      animation: agRefreshSpin 760ms linear infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-btn,
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-seg-btn,
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-group-chip,
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-filter-chip,
      #${INSIGHTS_FULLPAGE_ID} .ag-refresh-btn,
      #${INSIGHTS_FULLPAGE_ID} .ag-refresh-btn svg {
        transition: none !important;
        animation: none !important;
      }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-btn:active:not(:disabled),
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-seg-btn:active:not(:disabled),
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-group-chip:active:not(:disabled),
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-filter-chip:active:not(:disabled),
      #${INSIGHTS_FULLPAGE_ID} .ag-refresh-btn:active:not(:disabled),
      #${INSIGHTS_FULLPAGE_ID} .ag-refresh-btn:hover:not(:disabled) svg {
        transform: none !important;
      }
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-filters {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 10px 14px;
      border-radius: 12px;
      border: 1px solid var(--ag-ci-line, var(--ag-host-border, rgba(128, 128, 128, 0.22)));
      background: var(--ag-ci-surface, var(--ag-panel-card, var(--ag-host-card, #1f1f24)));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-seg {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 999px;
      border: 1px solid var(--ag-ci-line, var(--ag-host-border, rgba(128, 128, 128, 0.22)));
      background: var(--ag-ci-surface-2, var(--ag-panel-surface, var(--ag-host-surface, #25252b)));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-seg-btn {
      position: relative;
      z-index: 2;
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid transparent !important;
      border-radius: 999px;
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
      color: var(--ag-ci-muted, var(--ag-seg-inactive-fg, rgba(228, 228, 235, 0.78))) !important;
      font-family: inherit;
      font-size: 12px;
      font-weight: 400;
      padding: 5px 11px;
      cursor: pointer;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-seg-btn[aria-pressed="true"] {
      background: var(--ag-ci-elevated, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #2a2a31))) !important;
      background-color: var(--ag-ci-elevated, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #2a2a31))) !important;
      border-color: var(--ag-ci-line-strong, rgba(255, 255, 255, 0.14)) !important;
      color: var(--ag-ci-text, var(--ag-host-fg, #ffffff)) !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16) !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-search {
      height: 30px;
      min-width: 180px;
      flex: 1 1 200px;
      max-width: 300px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--ag-ci-line, var(--ag-host-control-border, rgba(128, 128, 128, 0.26)));
      background: var(--ag-ci-inset, var(--ag-panel-inset, var(--ag-host-surface-inset, #18181c)));
      color: var(--ag-ci-text, var(--ag-host-fg, #ececef));
      font-family: inherit;
      font-size: 12.5px;
      outline: none;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-card {
      padding: 12px 14px;
      border-radius: 12px;
      border: 1px solid var(--ag-ci-line, var(--ag-host-border, rgba(128, 128, 128, 0.22)));
      background: var(--ag-ci-surface, var(--ag-panel-card, var(--ag-host-card, #1f1f24)));
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-label {
      font-size: 11.5px;
      color: var(--ag-ci-muted, var(--ag-host-fg-secondary, #9a9aa6));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-val {
      font-size: 20px;
      font-weight: 450;
      font-variant-numeric: tabular-nums;
      color: var(--ag-ci-text, var(--ag-host-fg, #f4f4f6));
      line-height: 1.25;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-card {
      padding: 14px 16px;
      border-radius: 12px;
      border: 1px solid var(--ag-ci-line, var(--ag-host-border, rgba(128, 128, 128, 0.22)));
      background: var(--ag-ci-surface, var(--ag-panel-card, var(--ag-host-card, #1f1f24)));
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
      max-width: 100%;
      box-sizing: border-box;
      overflow: hidden;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-card-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-card-title {
      font-size: 13.5px;
      font-weight: 450;
      color: var(--ag-ci-text, var(--ag-host-fg, #f4f4f6));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heatmap-grid {
      display: grid;
      grid-template-columns: repeat(14, minmax(10px, 1fr));
      gap: 4px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell {
      aspect-ratio: 1 / 1;
      border-radius: 4px;
      background: rgba(128, 128, 128, 0.14);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell[data-level="1"] { background: color-mix(in srgb, var(--primary, #3274f6) 28%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell[data-level="2"] { background: color-mix(in srgb, var(--primary, #3274f6) 52%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell[data-level="3"] { background: color-mix(in srgb, var(--primary, #3274f6) 76%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell[data-level="4"] { background: var(--primary, #3274f6); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 9px 12px;
      border-radius: 9px;
      border: 1px solid var(--ag-ci-line, var(--ag-host-border, rgba(128, 128, 128, 0.16)));
      background: transparent;
      color: inherit;
      cursor: pointer;
      text-align: left;
      width: 100%;
      font-family: inherit;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-row:hover {
      background: var(--ag-ci-hover, var(--ag-panel-row-bg, var(--ag-host-surface, rgba(128, 128, 128, 0.10))));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-title {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 13px;
      font-weight: 400;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-meta {
      flex: 0 0 auto;
      font-size: 12px;
      color: var(--muted-foreground, #9a9aa6);
      font-variant-numeric: tabular-nums;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-sub {
      font-size: 11px;
      color: var(--muted-foreground, #9a9aa6);
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 14px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-grid-3 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-7d-bars {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 10px;
      align-items: end;
      height: 126px;
      padding-top: 8px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-7d-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      height: 100%;
      justify-content: flex-end;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-7d-pair {
      display: flex;
      align-items: flex-end;
      gap: 4px;
      height: 86px;
      width: 100%;
      justify-content: center;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-7d-bar-tok {
      width: 12px;
      border-radius: 4px 4px 2px 2px;
      background: var(--ag-heat-lvl-4, var(--primary, var(--ag-host-accent, #3274f6)));
      min-height: 3px;
      transition: height 180ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-7d-bar-cost {
      width: 10px;
      border-radius: 4px 4px 2px 2px;
      background: color-mix(in srgb, var(--primary, #3274f6) 46%, #10b981);
      min-height: 3px;
      transition: height 180ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-7d-lbl {
      font-size: 10.5px;
      color: var(--muted-foreground, #9a9aa6);
      font-variant-numeric: tabular-nums;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-stack-bar,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-stack-bar {
      width: 100%;
      height: 8px;
      border-radius: 999px;
      background: rgba(128, 128, 128, 0.16);
      overflow: hidden;
      display: flex;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-rank-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-rank-name {
      flex: 1 1 72px;
      min-width: 56px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-rank-track {
      display: block;
      width: 56px;
      height: 5px;
      border-radius: 999px;
      background: rgba(128, 128, 128, 0.16);
      overflow: hidden;
      flex: 0 0 56px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-rank-fill {
      display: block !important;
      height: 100% !important;
      min-height: 5px;
      border-radius: 999px;
      background: var(--ag-host-accent, var(--primary, #3274f6));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-grid-4 {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
      min-width: 0;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-row1-overview {
      display: grid;
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr) minmax(0, 1fr);
      gap: 12px;
      align-items: stretch;
      min-width: 0;
    }
    @container ag-ci-page (max-width: 1020px) {
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-row1-overview {
        grid-template-columns: 1fr;
      }
    }
    @container ag-ci-page (max-width: 960px) {
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-grid-4 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @container ag-ci-page (max-width: 720px) {
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-grid-2 {
        grid-template-columns: 1fr;
      }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-rank-track {
        width: 44px;
        flex: 0 0 44px;
      }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-shell {
        padding: calc(24px + max(var(--ag-si-float-inset-top, 0px), var(--ag-si-win-controls-inset-top, 0px))) 14px 36px;
      }
    }
    @container ag-ci-page (max-width: 520px) {
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-grid-4 {
        grid-template-columns: 1fr;
      }
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-grid-2x3 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      min-width: 0;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-sub {
      font-size: 11px;
      color: var(--muted-foreground, #8e8e9c);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-day-heat-wrap {
      display: flex;
      align-items: stretch;
      gap: 3px;
      overflow-x: auto;
      padding: 4px 0 6px;
      min-height: 96px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-day-col {
      flex: 1 0 12px;
      min-width: 12px;
      max-width: 28px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-day-btn {
      appearance: none;
      border: 1px solid transparent;
      padding: 0;
      margin: 0;
      width: 100%;
      flex: 1 1 auto;
      min-height: 58px;
      border-radius: 4px;
      background: rgba(128, 128, 128, 0.14);
      cursor: pointer;
      display: block;
      transition: transform 120ms ease, border-color 120ms ease, box-shadow 120ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-day-btn:hover {
      border-color: var(--ag-host-accent, var(--primary, #3274f6));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-day-btn[data-level="1"] { background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 26%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-day-btn[data-level="2"] { background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 50%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-day-btn[data-level="3"] { background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 74%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-day-btn[data-level="4"] { background: var(--ag-host-accent, var(--primary, #3274f6)); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-day-btn[data-selected="true"] {
      border-color: #ffffff;
      box-shadow: 0 0 0 2px var(--ag-host-accent, var(--primary, #3274f6));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-day-lbl {
      font-size: 9.5px;
      color: var(--muted-foreground, #8e8e9c);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-detail-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 40%, transparent);
      background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 10%, transparent);
      font-size: 11.5px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-breakdown{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);align-items:center;gap:6%;min-height:128px}
    .ag-ci-spectrum{display:grid;gap:12px;min-width:0;padding:14px 0;text-align:start;direction:ltr}
    .ag-ci-spectrum strong{font-weight: 450; font-size: 21px; line-height: 1.1; font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);letter-spacing:-.035em;font-variant-numeric:tabular-nums}
    .ag-ci-spectrum.is-mini{width:58px;gap:6px}
    .ag-ci-spectrum.is-mini strong{font-size:12px}
    .ag-ci-tracks{display:flex;background:color-mix(in srgb,currentColor 6%,transparent);border-radius:3px}
    .ag-ci-spectrum.is-waterfall .ag-ci-tracks{flex-direction:column;gap:4px;background:repeating-linear-gradient(to right,transparent 0 calc(25% - 1px),color-mix(in srgb,currentColor 9%,transparent) calc(25% - 1px) 25%)}
    .ag-ci-tracks .ag-ci-slice{display:block;height:14px;outline:none!important;box-shadow:inset -1px 0 #0003;transition:filter 120ms ease}
    .is-waterfall .ag-ci-slice,.is-mini .ag-ci-slice{height:8px;border-radius:2px}
    .ag-ci-slice:is(:hover,:focus-visible){filter:brightness(1.25);box-shadow:0 0 0 2px currentColor}
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-values{display:grid;min-width:0;gap:3px}
    #${INSIGHTS_FULLPAGE_ID} [data-om-ci-row="2"]>div{container-type:inline-size}
    @container (max-width:340px){#${INSIGHTS_FULLPAGE_ID} .ag-ci-breakdown{grid-template-columns:1fr;gap:0}}
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-legend-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 12px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-legend-dot {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 999px;
      flex: 0 0 8px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-proj-pills {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-select {
      height: 30px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--ag-ci-line, var(--ag-host-border, rgba(128, 128, 128, 0.26)));
      background: var(--ag-ci-surface-2, var(--ag-panel-surface, var(--ag-host-surface, #25252b)));
      color: var(--ag-ci-text, var(--ag-host-fg, #ececef));
      font-family: inherit;
      font-size: 12px;
      outline: none;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 10px;
    }
    @media (min-width: 1260px) {
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-grid {
        grid-template-columns: repeat(auto-fill, minmax(205px, 1fr));
      }
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-card {
      appearance: none;
      display: flex;
      flex-direction: column;
      align-items: stretch;
      justify-content: flex-start;
      gap: 8px;
      padding: 12px;
      border-radius: 10px;
      border: 1px solid var(--ag-ci-line, var(--ag-host-border, rgba(128, 128, 128, 0.2)));
      background: var(--ag-ci-surface, var(--ag-panel-card, var(--ag-host-card, #1f1f24)));
      color: inherit;
      text-align: left;
      cursor: pointer;
      width: 100%;
      box-sizing: border-box;
      font-family: inherit;
      transition: border-color 140ms ease, background-color 140ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-card:hover {
      border-color: var(--ag-host-accent, var(--primary, #3274f6));
      background: var(--ag-ci-hover, var(--ag-panel-row-bg, var(--ag-host-surface, #2b2b32)));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-title {
      font-size: 13px;
      font-weight: 450;
      line-height: 1.35;
      color: var(--foreground, #f4f4f6);
      overflow: hidden;
      text-overflow: ellipsis;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      flex: 1 1 auto;
      min-width: 0;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-time {
      font-size: 11px;
      color: var(--muted-foreground, #8e8e9c);
      white-space: nowrap;
      flex: 0 0 auto;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-tag {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 10.5px;
      background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 14%, transparent);
      color: var(--foreground, #ececef);
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      align-self: flex-start;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-body {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-ring-box {
      position: relative;
      width: 44px;
      height: 44px;
      flex: 0 0 44px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-ring-txt {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 9px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      color: var(--foreground, #f4f4f6);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-metrics {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 11px;
      color: var(--muted-foreground, #9a9aa6);
      font-variant-numeric: tabular-nums;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-snippet {
      font-size: 11px;
      color: var(--muted-foreground, #8e8e9c);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-pagination {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding-top: 6px;
      font-size: 12px;
      color: var(--muted-foreground, #9a9aa6);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-rank-val {
      font-size: 11.5px;
      font-variant-numeric: tabular-nums;
      color: var(--muted-foreground, #9a9aa6);
      min-width: 34px;
      text-align: right;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-scroll,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-scroll {
      overflow-x: auto;
      padding-bottom: 4px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cols,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-cols {
      display: inline-flex;
      flex-direction: row;
      gap: 4px;
      min-width: 100%;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-week,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-week {
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex: 0 0 auto;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-dot,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-dot {
      width: 11px;
      height: 11px;
      border-radius: 3.5px;
      background: rgba(128, 128, 128, 0.14);
      display: block;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-dot[data-future="true"],
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-dot[data-future="true"] {
      opacity: 0.35;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-dot[data-level="1"],
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-dot[data-level="1"] {
      background: var(--ag-heat-lvl-1, color-mix(in srgb, var(--primary, var(--ag-host-accent, #3274f6)) 26%, transparent));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-dot[data-level="2"],
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-dot[data-level="2"] {
      background: var(--ag-heat-lvl-2, color-mix(in srgb, var(--primary, var(--ag-host-accent, #3274f6)) 50%, transparent));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-dot[data-level="3"],
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-dot[data-level="3"] {
      background: var(--ag-heat-lvl-3, color-mix(in srgb, var(--primary, var(--ag-host-accent, #3274f6)) 76%, transparent));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-dot[data-level="4"],
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-dot[data-level="4"] {
      background: var(--ag-heat-lvl-4, var(--primary, var(--ag-host-accent, #3274f6)));
    }

    #${PROFILE_HOME_PAGE_ID} [hidden] {
      display: none !important;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-shell {
      width: 100%;
      max-width: 960px;
      min-width: 0;
      margin: 0 auto;
      padding: calc(28px + max(var(--ag-si-float-inset-top, 0px), var(--ag-si-win-controls-inset-top, 0px))) 22px 48px;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    #${PROFILE_HOME_PAGE_ID}[data-om-profile-subtab="cache"] .ag-ph-shell {
      max-width: 1240px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-card--cache-records {
      overflow: visible;
      min-width: 0;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-ctrl-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 12px;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(255, 255, 255, 0.10));
      background: var(--ag-panel-card, var(--card, rgba(24, 26, 32, 0.96)));
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-ctrl-bar {
      border-color: var(--border, rgba(15, 23, 42, 0.10));
      background: var(--ag-panel-card, var(--card, rgba(244, 245, 248, 0.96)));
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-ctrl-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-subview-stage {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-subpane {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-billing {
      display: block;
      width: 100%;
      min-width: 0;
    }
    @keyframes agPhSlideInRight {
      from { opacity: 0.7; transform: translate3d(8px, 0, 0); }
      to { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    @keyframes agPhSlideInLeft {
      from { opacity: 0.7; transform: translate3d(-8px, 0, 0); }
      to { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-subpane:not([hidden])[data-slide-dir="right"] {
      animation: agPhSlideInRight 140ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-subpane:not([hidden])[data-slide-dir="left"] {
      animation: agPhSlideInLeft 140ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-select-trigger,
    #${INSIGHTS_FULLPAGE_ID} .ag-ph-select-trigger {
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      height: 28px;
      min-width: 120px;
      max-width: 248px;
      padding: 0 9px 0 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(255, 255, 255, 0.14)) !important;
      background: var(--secondary, rgba(255, 255, 255, 0.05)) !important;
      background-color: var(--secondary, rgba(255, 255, 255, 0.05)) !important;
      color: var(--foreground, #ececef) !important;
      font-family: inherit;
      font-size: 12px;
      font-weight: 450;
      line-height: 1;
      cursor: pointer;
      outline: none;
      box-sizing: border-box;
      transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease, color 140ms ease;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-select-trigger:hover,
    #${INSIGHTS_FULLPAGE_ID} .ag-ph-select-trigger:hover {
      background: color-mix(in srgb, var(--foreground, #ffffff) 9%, transparent) !important;
      border-color: color-mix(in srgb, var(--foreground, #ffffff) 22%, transparent) !important;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-select-trigger:focus-visible,
    #${INSIGHTS_FULLPAGE_ID} .ag-ph-select-trigger:focus-visible,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-select-trigger[aria-expanded="true"],
    #${INSIGHTS_FULLPAGE_ID} .ag-ph-select-trigger[aria-expanded="true"] {
      outline: none;
      border-color: color-mix(in srgb, var(--foreground, #ffffff) 32%, transparent) !important;
      background: color-mix(in srgb, var(--foreground, #ffffff) 10%, transparent) !important;
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--foreground, #ffffff) 10%, transparent);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-select-trigger,
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ph-select-trigger {
      background: rgba(255, 255, 255, 0.88) !important;
      background-color: rgba(255, 255, 255, 0.88) !important;
      border-color: rgba(9, 9, 11, 0.16) !important;
      color: #18181b !important;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-select-trigger:hover,
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ph-select-trigger:hover {
      background: #ffffff !important;
      background-color: #ffffff !important;
      border-color: rgba(9, 9, 11, 0.24) !important;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-select-trigger:focus-visible,
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ph-select-trigger:focus-visible,
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-select-trigger[aria-expanded="true"],
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ph-select-trigger[aria-expanded="true"] {
      outline: none;
      background: #ffffff !important;
      background-color: #ffffff !important;
      border-color: rgba(9, 9, 11, 0.32) !important;
      box-shadow: 0 0 0 2px rgba(9, 9, 11, 0.08);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-select-trigger:disabled,
    #${INSIGHTS_FULLPAGE_ID} .ag-ph-select-trigger:disabled {
      opacity: 0.55;
      cursor: default;
      pointer-events: none;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-select-label,
    #${INSIGHTS_FULLPAGE_ID} .ag-ph-select-label {
      min-width: 0;
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      text-align: left;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-select-caret,
    #${INSIGHTS_FULLPAGE_ID} .ag-ph-select-caret {
      width: 13px;
      height: 13px;
      flex: 0 0 13px;
      color: var(--muted-foreground, #9a9aa6);
      transition: transform 180ms cubic-bezier(0.22, 1.12, 0.36, 1), color 140ms ease;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-select-trigger[aria-expanded="true"] .ag-ph-select-caret,
    #${INSIGHTS_FULLPAGE_ID} .ag-ph-select-trigger[aria-expanded="true"] .ag-ph-select-caret {
      transform: rotate(180deg);
      color: var(--foreground, #ececef);
    }
    @keyframes agTsPopIn {
      0% { opacity: 0; transform: translate3d(0, -4px, 0); }
      100% { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    @keyframes agTsCheckDraw {
      0% { stroke-dasharray: 1; stroke-dashoffset: 1; opacity: 0.3; }
      100% { stroke-dasharray: 1; stroke-dashoffset: 0; opacity: 1; }
    }
    #ag-themed-select-menu {
      position: fixed;
      z-index: 2147483610;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      min-width: 168px;
      max-width: min(320px, calc(100vw - 16px));
      max-height: min(320px, calc(100vh - 24px));
      overflow-y: auto;
      overflow-x: hidden;
      padding: 4px;
      box-sizing: border-box;
      border-radius: 10px;
      border: 1px solid var(--ag-host-control-border, var(--ag-host-border, rgba(255, 255, 255, 0.2)));
      background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #1d1e23));
      color: var(--ag-host-fg, #f4f4f6);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 12px;
      will-change: transform, opacity;
      animation: agTsPopIn 140ms cubic-bezier(0.23, 1, 0.32, 1) both;
    }
    #ag-themed-select-menu[data-theme="light"] {
      border-color: var(--ag-host-control-border, var(--ag-host-border, rgba(9, 9, 11, 0.2)));
      background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #ffffff));
      color: var(--ag-host-fg, #18181b);
      box-shadow: 0 12px 30px rgba(15, 23, 42, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.9);
    }
    #ag-themed-select-menu .ag-ts-list {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow: hidden;
    }
    #ag-themed-select-menu .ag-ts-pill {
      position: absolute;
      left: 0;
      right: 0;
      top: 0;
      border-radius: 7px;
      background: rgba(255, 255, 255, 0.11);
      pointer-events: none;
      opacity: 0;
      will-change: transform;
      transition: transform 130ms cubic-bezier(0.2, 0, 0, 1), opacity 110ms ease;
    }
    #ag-themed-select-menu[data-theme="light"] .ag-ts-pill {
      background: rgba(9, 9, 11, 0.075);
    }
    #ag-themed-select-menu .ag-ts-opt {
      position: relative;
      z-index: 1;
      width: 100%;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      min-height: 30px;
      padding: 6px 9px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: var(--ag-host-fg-secondary, #e4e4e7);
      font: inherit;
      font-weight: 450;
      text-align: left;
      cursor: pointer;
      outline: none;
      transition: color 120ms ease;
    }
    #ag-themed-select-menu[data-theme="light"] .ag-ts-opt {
      color: var(--ag-host-fg-secondary, #27272a);
    }
    #ag-themed-select-menu .ag-ts-opt.is-highlighted,
    #ag-themed-select-menu .ag-ts-opt:hover {
      color: var(--ag-host-fg, #ffffff);
    }
    #ag-themed-select-menu[data-theme="light"] .ag-ts-opt.is-highlighted,
    #ag-themed-select-menu[data-theme="light"] .ag-ts-opt:hover {
      color: var(--ag-host-fg, #09090b);
    }
    #ag-themed-select-menu .ag-ts-opt[aria-selected="true"] {
      color: var(--ag-host-accent-on-soft, var(--ag-host-fg, #ffffff));
      background: var(--ag-host-accent-soft-bg, transparent);
      font-weight: 500;
    }
    #ag-themed-select-menu[data-theme="light"] .ag-ts-opt[aria-selected="true"] {
      color: var(--ag-host-accent-on-soft, var(--ag-host-fg, #09090b));
      background: var(--ag-host-accent-soft-bg, transparent);
      font-weight: 500;
    }
    #ag-themed-select-menu .ag-ts-opt-text {
      min-width: 0;
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #ag-themed-select-menu .ag-ts-check {
      width: 14px;
      height: 14px;
      flex: 0 0 14px;
      opacity: 0;
      color: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, var(--primary, #4f8cff)));
    }
    #ag-themed-select-menu .ag-ts-opt[aria-selected="true"] .ag-ts-check {
      opacity: 1;
    }
    #ag-themed-select-menu .ag-ts-opt[aria-selected="true"] .ag-ts-check path {
      stroke-dasharray: 1;
      stroke-dashoffset: 0;
      animation: agTsCheckDraw 280ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    @media (prefers-reduced-motion: reduce) {
      #ag-themed-select-menu,
      #ag-themed-select-menu .ag-ts-pill,
      #ag-themed-select-menu .ag-ts-check path,
      #${PROFILE_HOME_PAGE_ID} .ag-ph-select-caret,
      #${INSIGHTS_FULLPAGE_ID} .ag-ph-select-caret {
        animation: none !important;
        transition: none !important;
      }
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-period-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
    }
    @container ag-ci-page (max-width: 760px) {
      #${PROFILE_HOME_PAGE_ID} .ag-ph-period-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      #${PROFILE_HOME_PAGE_ID} .ag-ph-shell {
        padding: calc(24px + max(var(--ag-si-float-inset-top, 0px), var(--ag-si-win-controls-inset-top, 0px))) 14px 40px;
      }
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-period-card {
      padding: 11px 13px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(128, 128, 128, 0.2));
      background: var(--card, rgba(128, 128, 128, 0.05));
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-period-lbl {
      font-size: 11px;
      color: var(--muted-foreground, #9a9aa6);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-period-val {
      font-size: 18px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      color: var(--foreground, #f4f4f6);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-period-sub {
      font-size: 11px;
      color: var(--muted-foreground, #9a9aa6);
      font-variant-numeric: tabular-nums;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-palette-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-swatch-inp {
      width: 26px;
      height: 22px;
      padding: 0;
      border: 1px solid var(--border, rgba(128, 128, 128, 0.3));
      border-radius: 5px;
      background: transparent;
      cursor: pointer;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-7d-bars {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 8px;
      align-items: end;
      height: 116px;
      padding-top: 6px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-7d-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-end;
      gap: 4px;
      height: 100%;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-7d-pair {
      display: flex;
      align-items: flex-end;
      justify-content: center;
      gap: 3px;
      height: 82px;
      width: 100%;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-7d-tok {
      width: 11px;
      border-radius: 4px 4px 2px 2px;
      background: var(--ag-host-accent, var(--primary, #3274f6));
      min-height: 3px;
      transition: filter 120ms ease, opacity 120ms ease;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-7d-cost {
      width: 9px;
      border-radius: 4px 4px 2px 2px;
      background: #10b981;
      min-height: 3px;
      transition: filter 120ms ease, opacity 120ms ease;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-table th,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-table td {
      padding: 6px 8px;
      border-bottom: 1px solid var(--border, rgba(128, 128, 128, 0.14));
      text-align: left;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-table th {
      color: var(--muted-foreground, #9a9aa6);
      font-weight: 400;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-topbar {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding-top: 4px;
      padding-right: 4px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-btn {
      height: 30px;
      padding: 0 12px;
      border-radius: 999px;
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid var(--border, rgba(255, 255, 255, 0.18)) !important;
      background: transparent !important;
      background-color: transparent !important;
      color: var(--foreground, #ececef) !important;
      font-family: inherit;
      font-size: 12px;
      font-weight: 400;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-btn {
      border-color: var(--border, rgba(15, 23, 42, 0.16)) !important;
      background: rgba(255, 255, 255, 0.72) !important;
      background-color: rgba(255, 255, 255, 0.72) !important;
      color: var(--foreground, #18181b) !important;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-btn:hover {
      background: var(--secondary, rgba(255, 255, 255, 0.09)) !important;
      background-color: var(--secondary, rgba(255, 255, 255, 0.09)) !important;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-btn:hover {
      background: rgba(15, 23, 42, 0.06) !important;
      background-color: rgba(15, 23, 42, 0.06) !important;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-btn:active:not(:disabled) { transform: scale(0.97); }
    #${PROFILE_HOME_PAGE_ID} .ag-refresh-btn {
      transition: transform 150ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease, opacity 140ms ease;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-refresh-btn:active:not(:disabled) { transform: scale(0.96); }
    #${PROFILE_HOME_PAGE_ID} .ag-refresh-btn svg {
      flex: none;
      transform-origin: 50% 50%;
      transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-refresh-btn:hover:not(:disabled) svg { transform: rotate(35deg); }
    #${PROFILE_HOME_PAGE_ID} .ag-refresh-btn.is-spinning svg,
    #${PROFILE_HOME_PAGE_ID} .ag-refresh-btn[data-spinning="true"] svg {
      animation: agRefreshSpin 760ms linear infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      #${PROFILE_HOME_PAGE_ID} .ag-ph-btn,
      #${PROFILE_HOME_PAGE_ID} .ag-ph-seg-btn,
      #${PROFILE_HOME_PAGE_ID} .ag-refresh-btn,
      #${PROFILE_HOME_PAGE_ID} .ag-refresh-btn svg,
      #${PROFILE_HOME_PAGE_ID} .ag-ph-subpane:not([hidden])[data-slide-dir="right"],
      #${PROFILE_HOME_PAGE_ID} .ag-ph-subpane:not([hidden])[data-slide-dir="left"] {
        transition: none !important;
        animation: none !important;
      }
      #${PROFILE_HOME_PAGE_ID} .ag-ph-btn:active:not(:disabled),
      #${PROFILE_HOME_PAGE_ID} .ag-ph-seg-btn:active:not(:disabled),
      #${PROFILE_HOME_PAGE_ID} .ag-refresh-btn:active:not(:disabled),
      #${PROFILE_HOME_PAGE_ID} .ag-refresh-btn:hover:not(:disabled) svg,
      #${PROFILE_HOME_PAGE_ID} .ag-ph-subpane:not([hidden])[data-slide-dir="right"],
      #${PROFILE_HOME_PAGE_ID} .ag-ph-subpane:not([hidden])[data-slide-dir="left"] {
        transform: none !important;
      }
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-hero {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 8px;
      padding-top: 10px;
      overflow: visible;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-avatar-ring {
      overflow: visible;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 999px;
      padding: 0;
      position: relative;
      flex-shrink: 0;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-avatar-ring.is-paid-ring {
      padding: 3px;
      background: conic-gradient(
        from 0deg,
        #6995ff 0deg,
        #a4a6ff 16deg,
        #a9a8ff 34deg,
        #a9a8ff 48deg,
        #9aa4ff 62deg,
        #5f92ff 76deg,
        #3186ff 90deg,
        #3186ff 344deg,
        #6995ff 360deg
      );
      box-shadow: none;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-avatar-ring.is-paid-ring {
      background: conic-gradient(
        from 0deg,
        #6995ff 0deg,
        #a4a6ff 16deg,
        #a9a8ff 34deg,
        #a9a8ff 48deg,
        #9aa4ff 62deg,
        #5f92ff 76deg,
        #3186ff 90deg,
        #3186ff 344deg,
        #6995ff 360deg
      );
      box-shadow: none;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-avatar-ring-gap {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 999px;
      padding: 0;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-avatar-ring.is-paid-ring .ag-ph-avatar-ring-gap {
      padding: 2.5px;
      background: var(--ag-ph-bg, var(--ag-custom-panel-bg, var(--ag-host-bg, var(--background, #0d0d10))));
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-avatar-ring.is-paid-ring .ag-ph-avatar-ring-gap {
      background: var(--ag-ph-bg, var(--ag-custom-panel-bg, var(--ag-host-bg, var(--background, #fafafa))));
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-avatar {
      width: 68px;
      height: 68px;
      border-radius: 999px;
      overflow: hidden;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 26px;
      font-weight: 500;
      color: #ffffff;
      border: 1px solid var(--border, rgba(128, 128, 128, 0.24));
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-avatar-ring.is-paid-ring .ag-ph-avatar {
      border-color: transparent;
      box-shadow: none;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-avatar img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-active-avatar-hat {
      position: absolute;
      width: 148.5714%;
      height: 148.5714%;
      left: -24.2857%;
      top: -24.2857%;
      pointer-events: none;
      user-select: none;
      z-index: 3;
      display: block;
      filter: drop-shadow(0 1.4px 2.2px rgba(0, 0, 0, 0.28));
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-active-avatar-hat {
      filter: drop-shadow(0 1.2px 2px rgba(15, 23, 42, 0.16));
    }
    #${PROFILE_HOME_PAGE_ID} .ag-active-avatar-hat[hidden] {
      display: none !important;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-active-avatar-hat-svg {
      width: 100%;
      height: 100%;
      display: block;
      overflow: visible;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-name {
      margin: 2px 0 0;
      font-size: 21px;
      font-weight: 450;
      letter-spacing: -0.01em;
      color: var(--foreground, #f4f4f6);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-handle {
      margin: 0;
      font-size: 12.5px;
      color: var(--muted-foreground, #9a9aa6);
      display: inline-flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      justify-content: center;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-pill {
      font-size: 10.5px;
      font-weight: 450;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(128, 128, 128, 0.24));
      background: var(--secondary, rgba(128, 128, 128, 0.12));
      color: var(--foreground, #ececef);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-pill.ag-plan-tier-badge {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      font-weight: 500;
      letter-spacing: 0.04em;
      padding: 2.5px 10px;
      line-height: 1.3;
      border-radius: 999px;
      border: 1px solid var(--t-badge-bd, transparent);
      background: var(--t-badge-bg);
      color: var(--t-badge-fg);
      box-shadow: var(--t-inset), 0 2px 10px var(--t-glow);
      overflow: hidden;
      white-space: nowrap;
      flex-shrink: 0;
    }
    #${PROFILE_HOME_PAGE_ID} button.ag-ph-plan-pill.ag-plan-tier-badge {
      appearance: none;
      cursor: pointer;
      transition: transform 140ms ease, filter 140ms ease;
    }
    #${PROFILE_HOME_PAGE_ID} button.ag-ph-plan-pill.ag-plan-tier-badge:hover {
      filter: brightness(1.05);
      transform: translateY(-0.5px);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="free"] {
      --t-glow: rgba(148, 163, 184, 0.14);
      --t-badge-bg: linear-gradient(135deg, #3b404c 0%, #525866 100%);
      --t-badge-fg: #ffffff;
      --t-badge-bd: rgba(148, 163, 184, 0.28);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.14);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-plan-tier-badge[data-tier="free"] {
      --t-glow: rgba(100, 107, 122, 0.10);
      --t-badge-bg: linear-gradient(135deg, #e2e6ef 0%, #cbd2e0 100%);
      --t-badge-fg: #141418;
      --t-badge-bd: rgba(100, 107, 122, 0.28);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.94);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="pro"] {
      --t-glow: rgba(99, 102, 241, 0.30);
      --t-badge-bg: linear-gradient(135deg, #2563eb 0%, #4f46e5 48%, #7c3aed 100%);
      --t-badge-fg: #ffffff;
      --t-badge-bd: rgba(196, 181, 253, 0.34);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.32);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-plan-tier-badge[data-tier="pro"] {
      --t-glow: rgba(79, 70, 229, 0.16);
      --t-badge-bg: linear-gradient(135deg, #dbeafe 0%, #c7d2fe 48%, #ddd6fe 100%);
      --t-badge-fg: #141418;
      --t-badge-bd: rgba(99, 102, 241, 0.34);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.90);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="ultra5"],
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="ultra5"][data-platinum-preset="warm18k"] {
      --t-glow: rgba(210, 195, 165, 0.28);
      --t-badge-bg: linear-gradient(125deg, #8c7d66 0%, #6d604e 48%, #4d4336 100%);
      --t-badge-fg: #ffffff;
      --t-badge-bd: rgba(243, 237, 226, 0.36);
      --t-inset: inset 0 1px 0 rgba(255, 252, 244, 0.36), inset 0 -1px 0 rgba(40, 34, 26, 0.36);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-plan-tier-badge[data-tier="ultra5"],
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-plan-tier-badge[data-tier="ultra5"][data-platinum-preset="warm18k"] {
      --t-glow: rgba(182, 168, 146, 0.22);
      --t-badge-bg: linear-gradient(125deg, #ede4d3 0%, #fffdf7 34%, #cfc2ab 68%, #f3ede2 100%);
      --t-badge-fg: #141418;
      --t-badge-bd: rgba(154, 138, 112, 0.48);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96), inset 0 -1px 0 rgba(154, 138, 112, 0.24);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="ultra5"][data-platinum-preset="pt950"] {
      --t-glow: rgba(210, 206, 198, 0.24);
      --t-badge-bg: linear-gradient(125deg, #7d7770 0%, #5e5953 48%, #43403c 100%);
      --t-badge-fg: #ffffff;
      --t-badge-bd: rgba(235, 231, 223, 0.36);
      --t-inset: inset 0 1px 0 rgba(255, 253, 251, 0.36), inset 0 -1px 0 rgba(36, 33, 30, 0.36);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-plan-tier-badge[data-tier="ultra5"][data-platinum-preset="pt950"] {
      --t-glow: rgba(168, 161, 150, 0.18);
      --t-badge-bg: linear-gradient(125deg, #ebe7df 0%, #fffdfb 35%, #cfc9be 70%, #f5f2ec 100%);
      --t-badge-fg: #141418;
      --t-badge-bd: rgba(140, 134, 124, 0.44);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.98), inset 0 -1px 0 rgba(140, 134, 124, 0.22);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="ultra5"][data-platinum-preset="champagnePt"] {
      --t-glow: rgba(211, 190, 155, 0.28);
      --t-badge-bg: linear-gradient(125deg, #967c52 0%, #765f3b 48%, #544228 100%);
      --t-badge-fg: #ffffff;
      --t-badge-bd: rgba(255, 249, 235, 0.34);
      --t-inset: inset 0 1px 0 rgba(255, 249, 235, 0.36), inset 0 -1px 0 rgba(48, 36, 20, 0.38);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-plan-tier-badge[data-tier="ultra5"][data-platinum-preset="champagnePt"] {
      --t-glow: rgba(186, 162, 120, 0.22);
      --t-badge-bg: linear-gradient(125deg, #ede0c8 0%, #fff9eb 35%, #d3be9b 70%, #f6ebd4 100%);
      --t-badge-fg: #141418;
      --t-badge-bd: rgba(166, 142, 102, 0.48);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96), inset 0 -1px 0 rgba(166, 142, 102, 0.26);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="ultra20"],
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="ultra20"][data-gold-preset="rose"] {
      --t-glow: rgba(196, 181, 253, 0.32);
      --t-badge-bg: linear-gradient(125deg, #be3e6c 0%, #c67b2e 34%, #7c3aed 68%, #0f8678 100%);
      --t-badge-fg: #ffffff;
      --t-badge-bd: rgba(253, 230, 138, 0.38);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.36);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-plan-tier-badge[data-tier="ultra20"],
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-plan-tier-badge[data-tier="ultra20"][data-gold-preset="rose"] {
      --t-glow: rgba(190, 62, 108, 0.16);
      --t-badge-bg: linear-gradient(125deg, #f9a8d4 0%, #fde68a 30%, #c4b5fd 68%, #99f6e4 100%);
      --t-badge-fg: #141418;
      --t-badge-bd: rgba(190, 62, 108, 0.28);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.82);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="ultra20"][data-gold-preset="champagne"] {
      --t-glow: rgba(248, 187, 208, 0.30);
      --t-badge-bg: linear-gradient(125deg, #b87624 0%, #c84b82 34%, #4f46e5 68%, #0e7490 100%);
      --t-badge-fg: #ffffff;
      --t-badge-bd: rgba(255, 228, 181, 0.36);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.36);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-plan-tier-badge[data-tier="ultra20"][data-gold-preset="champagne"] {
      --t-glow: rgba(180, 116, 36, 0.16);
      --t-badge-bg: linear-gradient(125deg, #ffe4b5 0%, #f8bbd0 34%, #c5cae9 68%, #b2ebf2 100%);
      --t-badge-fg: #141418;
      --t-badge-bd: rgba(180, 116, 36, 0.28);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.84);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="ultra20"][data-gold-preset="neon"] {
      --t-glow: rgba(56, 189, 248, 0.30);
      --t-badge-bg: linear-gradient(125deg, #be185d 0%, #b45309 34%, #0284c7 68%, #6d28d9 100%);
      --t-badge-fg: #ffffff;
      --t-badge-bd: rgba(251, 191, 36, 0.36);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.36);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-plan-tier-badge[data-tier="ultra20"][data-gold-preset="neon"] {
      --t-glow: rgba(190, 24, 93, 0.16);
      --t-badge-bg: linear-gradient(125deg, #f472b6 0%, #fbbf24 34%, #38bdf8 68%, #a78bfa 100%);
      --t-badge-fg: #141418;
      --t-badge-bd: rgba(190, 24, 93, 0.28);
      --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.82);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="ultra5"]::before,
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge[data-tier="ultra20"]::before {
      content: "";
      position: absolute;
      inset: 0;
      background: repeating-linear-gradient(118deg, rgba(255, 250, 240, 0.24) 0 1px, transparent 1px 3px);
      pointer-events: none;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge::after {
      content: "";
      position: absolute;
      top: -40%;
      left: -65%;
      width: 48%;
      height: 180%;
      background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.82), transparent);
      transform: skewX(-24deg);
      opacity: 0;
      pointer-events: none;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge:hover::after {
      animation: ag-ph-metal-glint 740ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    @keyframes ag-ph-metal-glint {
      0% { left: -65%; opacity: 0; }
      24% { opacity: 0.96; }
      100% { left: 138%; opacity: 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      #${PROFILE_HOME_PAGE_ID} .ag-plan-tier-badge:hover::after {
        animation: none !important;
      }
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-price-row {
      display: flex;
      align-items: baseline;
      gap: 8px;
      flex-wrap: wrap;
      margin: 8px 0 2px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-price-val {
      font-size: 26px;
      font-weight: 500;
      letter-spacing: -0.4px;
      line-height: 1.05;
      font-variant-numeric: tabular-nums;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-price-cycle {
      font-size: 12px;
      color: var(--muted-foreground, #9898a6);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-price-cny {
      font-size: 12px;
      color: var(--muted-foreground, #9898a6);
      font-variant-numeric: tabular-nums;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-price-tag {
      font-size: 10.5px;
      font-weight: 450;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(128, 128, 128, 0.24));
      background: rgba(50, 116, 246, 0.14);
      color: var(--ag-host-accent, var(--primary, #3274f6));
      white-space: nowrap;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-price-tag[data-tone="muted"] {
      background: var(--secondary, rgba(128, 128, 128, 0.12));
      color: var(--muted-foreground, #9898a6);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 14px;
      font-size: 11.5px;
      color: var(--muted-foreground, #9898a6);
      margin: 4px 0 10px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-meta b {
      color: var(--foreground, #ececef);
      font-weight: 450;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-mode {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(128, 128, 128, 0.22));
      background: var(--secondary, rgba(128, 128, 128, 0.08));
      margin-bottom: 10px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-mode-btn {
      position: relative;
      z-index: 2;
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid transparent !important;
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
      color: var(--ag-seg-inactive-fg, rgba(228, 228, 235, 0.78)) !important;
      font-size: 11.5px;
      font-weight: 450;
      padding: 4px 10px;
      border-radius: 7px;
      cursor: pointer;
      font-family: inherit;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-plan-mode-btn {
      color: var(--ag-seg-inactive-fg-light, rgba(24, 24, 27, 0.74)) !important;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-mode-btn[data-active="true"] {
      background: rgba(255, 255, 255, 0.14) !important;
      background-color: rgba(255, 255, 255, 0.14) !important;
      border-color: rgba(255, 255, 255, 0.14) !important;
      color: var(--ag-seg-active-fg, #ffffff) !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22) !important;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-plan-mode-btn[data-active="true"] {
      background: #ffffff !important;
      background-color: #ffffff !important;
      border-color: rgba(15, 23, 42, 0.12) !important;
      color: var(--ag-seg-active-fg-light, #111827) !important;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08) !important;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-matrix {
      width: 100%;
      border-collapse: collapse;
      font-size: 11.5px;
      margin-top: 6px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-matrix th,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-matrix td {
      padding: 4px 8px;
      text-align: right;
      border-bottom: 1px solid var(--border, rgba(128, 128, 128, 0.14));
      font-variant-numeric: tabular-nums;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-matrix th:first-child,
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-matrix td:first-child {
      text-align: left;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-plan-matrix tr[data-current="true"] td {
      color: var(--foreground, #ececef);
      font-weight: 450;
      background: rgba(50, 116, 246, 0.1);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-sub {
      font-size: 11.5px;
      color: var(--muted-foreground, #9898a6);
      margin-top: 2px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 520px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-pill {
      font-size: 11.5px;
      font-weight: 450;
      padding: 3px 9px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(128, 128, 128, 0.24));
      background: var(--secondary, rgba(128, 128, 128, 0.1));
      color: var(--foreground, #ececef);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-empty {
      font-size: 12.5px;
      color: var(--muted-foreground, #9898a6);
      padding: 10px 0 2px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-bar {
      display: flex;
      width: 100%;
      height: 10px;
      border-radius: 999px;
      overflow: hidden;
      background: rgba(128, 128, 128, 0.14);
      margin: 10px 0 10px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-legend {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(215px, 1fr));
      gap: 4px 18px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-cat {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 12px;
      min-width: 0;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-dot {
      width: 8px;
      height: 8px;
      border-radius: 3px;
      flex: 0 0 auto;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-cat-label {
      color: var(--foreground, #ececef);
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-cat-count,
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-cat-tokens {
      color: var(--muted-foreground, #9898a6);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      font-size: 11.5px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-note {
      font-size: 11px;
      color: var(--muted-foreground, #9898a6);
      margin-top: 8px;
      opacity: 0.9;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-events,
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-recent {
      margin-top: 12px;
      border-top: 1px solid var(--border, rgba(128, 128, 128, 0.16));
      padding-top: 10px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-events-title {
      font-size: 11.5px;
      font-weight: 450;
      color: var(--muted-foreground, #9898a6);
      margin-bottom: 6px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-chip {
      font-size: 11.5px;
      padding: 2px 9px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(128, 128, 128, 0.22));
      background: var(--secondary, rgba(128, 128, 128, 0.08));
      color: var(--foreground, #ececef);
      font-variant-numeric: tabular-nums;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-recent-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 3px 0;
      font-size: 12px;
      min-width: 0;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-recent-badge {
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 6px;
      border: 1px solid transparent;
      color: var(--muted-foreground, #9898a6);
      flex: 0 0 auto;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-recent-text {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--foreground, #ececef);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-recent-meta {
      flex: 0 0 auto;
      color: var(--muted-foreground, #9898a6);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }
    #${INSIGHTS_FULLPAGE_ID} {
      --ag-ci-bg: var(--ag-custom-panel-bg, var(--ag-host-bg, var(--ag-host-theme-bg, var(--ag-si-page-bg, #151518))));
      --ag-ci-surface: var(--ag-host-card, var(--ag-host-surface, var(--ag-panel-card, #1a1a1d)));
      --ag-ci-surface-2: var(--ag-host-surface, var(--ag-host-card, var(--ag-panel-surface, #202024)));
      --ag-ci-elevated: var(--ag-panel-elevated, var(--ag-host-surface-elevated, #2a2a31));
      --ag-ci-inset: var(--ag-panel-inset, var(--ag-host-surface-inset, #18181c));
      --ag-ci-hover: var(--ag-panel-row-bg, var(--ag-panel-surface, var(--ag-host-surface, #28282e)));
      --ag-ci-line: var(--ag-host-border, rgba(255, 255, 255, 0.075));
      --ag-ci-line-strong: var(--ag-host-control-border, rgba(255, 255, 255, 0.13));
      --ag-ci-text: var(--ag-host-fg, #f2f2f4);
      --ag-ci-muted: var(--ag-host-fg-secondary, #9b9ba6);
      --ag-ci-faint: var(--ag-host-fg-muted, #777783);
      --ag-ci-accent: var(--ag-host-accent, #4f8cff);
      --ag-ci-accent-text: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, #93c5fd));
      font-size: 12px;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] {
      --ag-ci-bg: var(--ag-custom-panel-bg, var(--ag-host-bg, var(--ag-host-theme-bg, var(--ag-si-page-bg, #ffffff))));
      --ag-ci-surface: var(--ag-host-card, var(--ag-host-surface, var(--ag-panel-card, #ffffff)));
      --ag-ci-surface-2: var(--ag-host-surface, var(--ag-host-card, var(--ag-panel-surface, #f4f5f7)));
      --ag-ci-elevated: var(--ag-panel-elevated, var(--ag-host-surface-elevated, #ffffff));
      --ag-ci-inset: var(--ag-panel-inset, var(--ag-host-surface-inset, #f1f2f5));
      --ag-ci-hover: var(--ag-panel-row-bg, var(--ag-panel-surface, var(--ag-host-surface, #eceef2)));
      --ag-ci-line: var(--ag-host-border, rgba(15, 23, 42, 0.12));
      --ag-ci-line-strong: var(--ag-host-control-border, rgba(15, 23, 42, 0.22));
      --ag-ci-text: var(--ag-host-fg, #18181b);
      --ag-ci-muted: var(--ag-host-fg-secondary, #52525b);
      --ag-ci-faint: var(--ag-host-fg-muted, #64748b);
      --ag-ci-accent: var(--ag-host-accent, #2563eb);
      --ag-ci-accent-text: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, #1d4ed8));
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-body-slot {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
      width: 100%;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-shell {
      width: 100%;
      max-width: 1540px;
      margin: 0 auto;
      padding: calc(28px + max(var(--ag-si-float-inset-top, 0px), var(--ag-si-win-controls-inset-top, 0px))) 24px 48px;
      gap: 12px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-header {
      align-items: flex-end;
      gap: 12px 18px;
      margin-bottom: 4px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-head-main { min-width: 240px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sidebar-reopen {
      display: none;
      width: 28px;
      height: 28px;
      flex: 0 0 28px;
      align-items: center;
      justify-content: center;
      padding: 0;
      margin-top: 2px;
      border-radius: 7px;
      border: 1px solid var(--ag-ci-line, rgba(255,255,255,.10));
      background: var(--ag-ci-surface-2, #202024);
      color: var(--ag-ci-text, #f2f2f4);
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sidebar-reopen:hover { border-color: var(--ag-ci-line-strong, rgba(255,255,255,.2)); }
    #${INSIGHTS_FULLPAGE_ID}[data-sidebar-collapsed="true"]:not([data-native-sidebar-toggle="true"]) .ag-ci-sidebar-reopen { display: inline-flex; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-title {
      font-size: 23px;
      font-weight: 450;
      line-height: 1.2;
      letter-spacing: -0.015em;
      color: var(--ag-ci-text, #f2f2f4);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-subtitle {
      margin: 4px 0 0;
      font-size: 11.5px;
      line-height: 1.5;
      color: var(--ag-ci-muted, #9b9ba6);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-head-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 6px;
      flex-wrap: wrap;
      flex: 1 1 auto;
      padding-top: 4px;
      padding-right: 4px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-head-buttons {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-top-tabs {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px;
      border-radius: 9px;
      border: 1px solid var(--ag-ci-line, rgba(255, 255, 255, 0.09));
      background: var(--ag-ci-surface-2, #202024);
      align-self: flex-start;
      margin-bottom: 2px;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-top-tab {
      position: relative;
      z-index: 2;
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid transparent !important;
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
      color: var(--ag-seg-inactive-fg, rgba(228, 228, 235, 0.78)) !important;
      font-size: 12px;
      font-weight: 450;
      padding: 5px 12px;
      border-radius: 7px;
      cursor: pointer;
      font-family: inherit;
      transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-top-tab {
      color: var(--ag-seg-inactive-fg-light, rgba(24, 24, 27, 0.74)) !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-top-tab:hover {
      color: var(--ag-ci-text, #ffffff) !important;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-top-tab:hover {
      color: #111827 !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-top-tab[aria-selected="true"] {
      background: var(--ag-ci-elevated, var(--ag-ci-surface, #2a2a31)) !important;
      background-color: var(--ag-ci-elevated, var(--ag-ci-surface, #2a2a31)) !important;
      border-color: var(--ag-ci-line-strong, rgba(255, 255, 255, 0.14)) !important;
      color: var(--ag-ci-text, var(--ag-seg-active-fg, #ffffff)) !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12) !important;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-top-tab[aria-selected="true"] {
      background: var(--ag-ci-elevated, var(--ag-ci-surface, #ffffff)) !important;
      background-color: var(--ag-ci-elevated, var(--ag-ci-surface, #ffffff)) !important;
      border-color: var(--ag-ci-line-strong, rgba(15, 23, 42, 0.14)) !important;
      color: var(--ag-ci-text, var(--ag-seg-active-fg-light, #111827)) !important;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08) !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-compare-host {
      width: 100%;
      min-width: 0;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-btn {
      height: 28px;
      padding: 0 9px;
      border-radius: 7px;
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid var(--ag-ci-line, rgba(255, 255, 255, 0.14)) !important;
      background: var(--ag-ci-surface-2, #202024) !important;
      background-color: var(--ag-ci-surface-2, #202024) !important;
      color: var(--ag-ci-text, #f2f2f4) !important;
      font-family: inherit;
      font-size: 11px;
      font-weight: 400;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-btn {
      border-color: var(--ag-ci-line-strong, rgba(15, 23, 42, 0.16)) !important;
      background: var(--ag-ci-surface-2, #f4f5f7) !important;
      background-color: var(--ag-ci-surface-2, #f4f5f7) !important;
      color: var(--ag-ci-text, #18181b) !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-btn:hover {
      border-color: var(--ag-ci-line-strong, rgba(255, 255, 255, 0.2)) !important;
      background: var(--ag-ci-hover, var(--ag-ci-surface-2, #28282e)) !important;
      background-color: var(--ag-ci-hover, var(--ag-ci-surface-2, #28282e)) !important;
      color: var(--ag-ci-text, #f2f2f4) !important;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-btn:hover {
      border-color: var(--ag-ci-line-strong, rgba(15, 23, 42, 0.24)) !important;
      background: var(--ag-ci-hover, var(--ag-ci-surface-2, #eceef2)) !important;
      background-color: var(--ag-ci-hover, var(--ag-ci-surface-2, #eceef2)) !important;
      color: var(--ag-ci-text, #111827) !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-btn-quiet {
      background: var(--ag-ci-surface, #1a1a1d) !important;
      background-color: var(--ag-ci-surface, #1a1a1d) !important;
      color: var(--ag-ci-text, #f2f2f4) !important;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-btn-quiet {
      background: var(--ag-ci-surface, #ffffff) !important;
      background-color: var(--ag-ci-surface, #ffffff) !important;
      color: var(--ag-ci-text, #18181b) !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-seg {
      gap: 1px;
      padding: 2px;
      border-radius: 8px;
      border: 1px solid var(--ag-ci-line, rgba(255,255,255,.08));
      background: var(--ag-ci-surface-2, #202024);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-seg-btn {
      position: relative;
      z-index: 2;
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid transparent !important;
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
      border-radius: 6px;
      font-size: 10.5px;
      font-weight: 400;
      padding: 4px 9px;
      color: var(--ag-seg-inactive-fg, rgba(228, 228, 235, 0.78)) !important;
      transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease, color 140ms ease, opacity 130ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-seg-btn {
      color: var(--ag-seg-inactive-fg-light, rgba(24, 24, 27, 0.74)) !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-seg-btn:hover { color: var(--ag-ci-text, #ffffff) !important; }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-seg-btn:hover { color: #111827 !important; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-seg-btn:active:not(:disabled) { transform: scale(0.97); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-seg-btn[aria-pressed="true"] {
      background: var(--ag-ci-elevated, var(--ag-ci-surface, #2a2a31)) !important;
      background-color: var(--ag-ci-elevated, var(--ag-ci-surface, #2a2a31)) !important;
      border-color: var(--ag-ci-line-strong, rgba(255, 255, 255, 0.14)) !important;
      color: var(--ag-ci-text, var(--ag-seg-active-fg, #ffffff)) !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.14) !important;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-seg-btn[aria-pressed="true"] {
      background: var(--ag-ci-elevated, var(--ag-ci-surface, #ffffff)) !important;
      background-color: var(--ag-ci-elevated, var(--ag-ci-surface, #ffffff)) !important;
      border-color: var(--ag-ci-line-strong, rgba(15, 23, 42, 0.12)) !important;
      color: var(--ag-ci-text, var(--ag-seg-active-fg-light, #111827)) !important;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.10) !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-date-wrap { position: relative; display: inline-flex; align-items: center; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-date-chip { height: 28px; padding: 0 10px; font-variant-numeric: tabular-nums; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-date-popover {
      position: absolute;
      top: calc(100% + 6px);
      right: 0;
      z-index: 40;
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 7px;
      border-radius: 9px;
      border: 1px solid var(--ag-ci-line-strong, rgba(255,255,255,.14));
      background: var(--ag-ci-surface-2, #202024);
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.38);
      white-space: nowrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-date-popover[hidden] { display: none !important; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-date-popover .ag-ci-range-input {
      width: 118px;
      height: 26px;
      padding: 0 6px;
      border: 1px solid var(--ag-ci-line, rgba(255,255,255,.08));
      background: var(--ag-ci-surface, #1a1a1d);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-date-seg { gap: 2px; padding: 2px 4px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-range-input {
      width: 112px;
      height: 26px;
      padding: 0 5px;
      border: 0;
      border-radius: 5px;
      background: transparent;
      color: var(--ag-ci-text, #f2f2f4);
      font-family: inherit;
      font-size: 10.5px;
      color-scheme: dark;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-range-input { color-scheme: light; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-apply-btn,
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-clear-btn { padding: 4px 7px; font-size: 10px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-first {
      display: grid;
      grid-template-columns: minmax(360px, 1.08fr) minmax(0, 1fr) minmax(300px, 0.9fr);
      gap: 10px;
      align-items: stretch;
      min-width: 0;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-grid-2x3 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      grid-template-rows: repeat(3, minmax(0, 1fr));
      gap: 8px;
      min-width: 0;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-card {
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--ag-ci-line, rgba(255,255,255,.08));
      background: var(--ag-ci-surface, #1a1a1d);
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      min-height: 82px;
      min-width: 0;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-label {
      font-size: 10.5px;
      line-height: 1.35;
      color: var(--ag-ci-muted, #9b9ba6);
      white-space: normal;
      overflow-wrap: anywhere;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-val {
      font-size: 20px;
      font-weight: 450;
      line-height: 1.2;
      letter-spacing: -0.01em;
      color: var(--ag-ci-text, #f2f2f4);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-sub {
      font-size: 9.5px;
      line-height: 1.3;
      color: var(--ag-ci-faint, #777783);
      white-space: normal;
      overflow-wrap: anywhere;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-card {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--ag-ci-line, rgba(255,255,255,.08));
      background: var(--ag-ci-surface, #1a1a1d);
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
      max-width: 100%;
      box-sizing: border-box;
      overflow: hidden;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-card-hdr {
      align-items: center;
      gap: 8px;
      flex-wrap: nowrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-card-title {
      font-size: 12px;
      font-weight: 450;
      line-height: 1.4;
      color: var(--ag-ci-text, #f2f2f4);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-subtitle {
      font-size: 10px;
      color: var(--ag-ci-muted, #9b9ba6);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-chart-legend {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      margin-left: auto;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-key-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 9.5px;
      white-space: nowrap;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-swatch {
      width: 7px;
      height: 7px;
      border-radius: 2px;
      display: inline-block;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-tokens { background: #3b82f6; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-cost { background: #22c55e; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-card { min-height: 254px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-plot {
      flex: 1 1 auto;
      min-height: 182px;
      display: grid;
      grid-template-columns: 34px minmax(0, 1fr) 42px;
      grid-template-rows: minmax(130px, 1fr) 15px;
      gap: 4px 5px;
      min-width: 0;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-rail { position: relative; font-size: 9px; line-height: 1; color: var(--ag-ci-faint, #777783); font-variant-numeric: tabular-nums; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-rail-l { grid-area: 1 / 1; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-rail-r { grid-area: 1 / 3; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-tick { position: absolute; transform: translateY(-50%); white-space: nowrap; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-rail-l .ag-ci-usage-tick { right: 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-rail-r .ag-ci-usage-tick { left: 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-canvas { grid-area: 1 / 2; position: relative; min-width: 0; box-sizing: border-box; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-line {
      position: absolute;
      left: 0;
      right: 0;
      height: 1px;
      background: color-mix(in srgb, var(--ag-ci-line, rgba(255,255,255,.08)) 72%, transparent);
      pointer-events: none;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-line-base { background: var(--ag-ci-line-strong, rgba(255,255,255,.14)); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-cols {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      box-sizing: border-box;
      display: flex;
      align-items: flex-end;
      gap: 8px;
      padding: 0 4px;
      margin: 0;
      overflow: visible;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-col {
      flex: 1 1 0;
      min-width: 0;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      align-items: center;
      gap: 0;
      padding: 0;
      margin: 0;
      box-sizing: border-box;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-bars {
      display: flex;
      align-items: flex-end;
      justify-content: center;
      gap: 3px;
      width: 100%;
      height: 100%;
      padding: 0;
      margin: 0;
      box-sizing: border-box;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-bar {
      width: 10px;
      min-height: 1px;
      border-radius: 3px 3px 0 0;
      transition: filter 120ms ease, opacity 120ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-bar:hover { filter: brightness(1.25); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-days { grid-area: 2 / 2; display: flex; gap: 8px; padding: 0 4px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-usage-day { flex: 1 1 0; text-align: center; font-size: 9px; color: var(--ag-ci-faint, #777783); white-space: nowrap; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-card { min-height: 254px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-body { flex: 1 1 auto; display: flex; align-items: flex-start; justify-content: center; gap: 7px; min-height: 0; padding-top: 3px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-weekdays { display: flex; flex-direction: column; gap: 4px; padding-top: 14px; flex: none; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-weekday { height: 16px; width: 12px; font-size: 9px; line-height: 16px; text-align: center; color: var(--ag-ci-faint, #777783); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cols { display: flex; gap: 4px; min-width: 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-col { position: relative; display: flex; flex-direction: column; gap: 4px; padding-top: 14px; flex: none; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-month { position: absolute; top: 0; left: 0; font-size: 8.5px; line-height: 12px; color: var(--ag-ci-faint, #777783); white-space: nowrap; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell {
      width: 16px;
      height: 16px;
      min-width: 16px;
      flex: none;
      aspect-ratio: auto;
      border: 0;
      border-radius: 3px;
      padding: 0;
      background: rgba(255, 255, 255, 0.055);
      cursor: pointer;
      box-sizing: border-box;
      transition: transform 100ms ease, box-shadow 100ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-heat-cell { background: rgba(15, 23, 42, 0.08); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell[data-level="1"] { background: color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 28%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell[data-level="2"] { background: color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 50%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell[data-level="3"] { background: color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 72%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell[data-level="4"] { background: var(--ag-ci-accent, #4f8cff); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell[data-future="true"] { background: transparent; cursor: default; opacity: 0.25; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell:hover { transform: scale(1.12); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell[data-selected="true"] { box-shadow: 0 0 0 2px var(--ag-ci-text, #fff); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-legend { display: flex; align-items: center; justify-content: flex-end; gap: 3px; font-size: 8.5px; color: var(--ag-ci-faint, #777783); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-legend .ag-ci-heat-cell { width: 9px; height: 9px; min-width: 9px; border-radius: 2px; cursor: default; transform: none; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-detail-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 6px; border-top: 1px solid var(--ag-ci-line, rgba(255,255,255,.08)); font-size: 9.5px; color: var(--ag-ci-muted, #9b9ba6); }
    [data-ag-chart-hover] {
      --ag-chart-outline: var(--ag-host-accent-text, var(--ag-ci-accent, var(--ag-host-accent, #4f8cff)));
      border-radius: 5px;
    }
    [data-ag-chart-hover]:is(:hover, :focus-visible):not(circle):not(path):not(.ag-ci-usage-bar):not(.ag-ph-7d-tok):not(.ag-ph-7d-cost) {
      outline: 1px solid var(--ag-chart-outline);
      outline-offset: -1px;
      background-color: color-mix(in srgb, var(--ag-chart-outline) 9%, transparent);
    }
    .ag-ci-usage-bar[data-ag-chart-hover]:is(:hover, :focus-visible),
    .ag-ph-7d-tok[data-ag-chart-hover]:is(:hover, :focus-visible),
    .ag-ph-7d-cost[data-ag-chart-hover]:is(:hover, :focus-visible) {
      filter: brightness(1.22);
      outline: 1.5px solid var(--ag-chart-outline);
      outline-offset: 1px;
    }
    circle[data-ag-chart-hover],
    circle[data-ag-chart-hover]:focus,
    circle[data-ag-chart-hover]:focus-visible {
      outline: none !important;
    }
    circle[data-ag-chart-hover]:is(:hover, :focus-visible) { stroke-width: 12; }
    #ag-ci-hover-tip {
      position: fixed;
      top: 0;
      left: 0;
      z-index: 2147483600;
      display: none;
      max-width: min(280px, calc(100vw - 20px));
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--ag-host-control-border, rgba(255, 255, 255, 0.14));
      background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, var(--ag-host-card, #202024)));
      color: var(--ag-host-fg, #f2f2f4);
      box-shadow: 0 8px 26px rgba(0, 0, 0, 0.42);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 10.5px;
      line-height: 1.55;
      white-space: pre-line;
      pointer-events: none;
      opacity: 0;
      will-change: auto;
      transition: opacity 110ms ease;
    }
    #ag-ci-hover-tip.is-visible,
    #ag-ci-hover-tip[data-visible="true"] {
      opacity: 1;
      will-change: transform, opacity;
    }
    #ag-ci-hover-tip[hidden],
    #ag-ci-hover-tip[aria-hidden="true"] {
      display: none !important;
      opacity: 0;
    }
    @media (prefers-reduced-motion: reduce) {
      #ag-ci-hover-tip,
      #ag-ci-archive-menu {
        animation: none !important;
        transition: none !important;
      }
    }
    #ag-ci-hover-tip[data-theme="light"] {
      border-color: var(--ag-host-control-border, rgba(15, 23, 42, 0.15));
      background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, var(--ag-host-card, #ffffff)));
      color: var(--ag-host-fg, #16181d);
      box-shadow: 0 8px 26px rgba(15, 23, 42, 0.16);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-grid-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-legend-item { transition: opacity 150ms ease; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-legend-item { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 3px 0; font-size: 10.5px; color: var(--ag-ci-muted, #9b9ba6); border-bottom: 1px dashed color-mix(in srgb, var(--ag-ci-line, rgba(255,255,255,.08)) 75%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-legend-item:last-child { border-bottom: 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-legend-item strong { color: var(--ag-ci-text, #f2f2f4); font-size: 10.5px; font-weight: 450; font-variant-numeric: tabular-nums; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-legend-hit { display: inline-flex; align-items: center; flex: 0 0 auto; max-width: 100%; padding: 1px 4px; margin: -1px -4px; border-radius: 5px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-legend-label { gap: 6px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-legend-dot { width: 7px; height: 7px; border-radius: 999px; flex: none; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-grid-4 { grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 10px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-card { height: auto; min-height: 0; padding: 10px 12px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-head { flex: none; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-note { margin-left: auto; text-align: right; white-space: nowrap; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 1px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-empty { padding-top: 10px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-row {
      position: relative;
      display: flex;
      align-items: center;
      gap: 7px;
      width: 100%;
      min-width: 0;
      padding: 2px 6px 5px;
      border: 0;
      border-radius: 5px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      flex: none;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-row:nth-child(odd) { background: rgba(255, 255, 255, 0.022); }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-tally-row:nth-child(odd) { background: rgba(15, 23, 42, 0.025); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-row:hover { background: rgba(255, 255, 255, 0.065); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-row:focus-visible,
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-card:focus-visible,
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-group-chip:focus-visible,
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-cell:focus-visible { outline: 1px solid var(--ag-ci-accent, #4f8cff); outline-offset: 1px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-row[data-selected="true"] { background: color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 14%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 45%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-rank-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-rank-name {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 10.5px;
      line-height: 1.55;
      color: var(--ag-ci-text, #f2f2f4);
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-rank-val { flex: none; font-size: 10px; line-height: 1.55; font-variant-numeric: tabular-nums; color: var(--ag-ci-text, #f2f2f4); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-rank-fill { position: absolute !important; left: 6px; bottom: 1px; height: 2px !important; min-height: 0 !important; min-width: 2px; max-width: calc(100% - 12px); border-radius: 1px; opacity: 0.55; pointer-events: none; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sessions-card { padding: 12px 14px 14px; gap: 8px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; min-width: 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-head-left,
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-head-right { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sessions-title { font-size: 13px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-count { padding: 1px 7px; border-radius: 8px; background: var(--ag-ci-surface-2, #202024); color: var(--ag-ci-muted, #9b9ba6); font-size: 10px; font-variant-numeric: tabular-nums; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-active-filters { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-filter-chip { appearance: none !important; -webkit-appearance: none !important; border: 1px solid color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 45%, transparent) !important; background: color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 12%, transparent) !important; background-color: color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 12%, transparent) !important; color: color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 72%, #ffffff) !important; border-radius: 999px; padding: 1px 8px; font: inherit; font-size: 9.5px; line-height: 1.6; max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-filter-chip { color: color-mix(in srgb, var(--ag-ci-accent, #1d4ed8) 86%, #000000) !important; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-search { height: 28px; min-width: 180px; flex: 1 1 210px; max-width: 320px; padding: 0 9px; border-radius: 7px; border: 1px solid var(--ag-host-control-border, var(--ag-ci-line, rgba(255,255,255,.16))); background: var(--ag-panel-row-bg, var(--ag-ci-surface-2, #202024)); color: var(--ag-host-fg, var(--ag-ci-text, #f2f2f4)); font-family: inherit; font-size: 11px; outline: none; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-search::placeholder { color: var(--ag-host-placeholder, var(--ag-host-fg-muted, #9b9ba6)); opacity: 1; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-search:focus-visible { outline: none; box-shadow: none; border-color: var(--ag-host-control-border, var(--ag-ci-line, rgba(255,255,255,.24))); }
    html[data-om-fullpage-active="true"] #ag-om-main-capsule-host { display: none !important; }
    html[data-om-fullpage-active="true"] #ag-context-meter-radial-host,
    html[data-om-fullpage-active="true"] #ag-context-meter-csb-float-host,
    html[data-om-fullpage-active="true"] #ctx-radial-orb,
    html[data-om-fullpage-active="true"] [data-ag-radial-top-layer],
    html[data-om-fullpage-active="true"] [data-ag-csb-float-top-layer],
    html[data-om-fullpage-active="true"] #ag-context-meter:not([data-settings-modal-open="true"]),
    html[data-om-fullpage-active="true"] #composer-status-bar,
    html[data-om-fullpage-active="true"] .ag-csb-pane-clone,
    html[data-om-fullpage-active="true"] #ag-composer-status-bar,
    html[data-om-fullpage-active="true"] #ag-composer-status-bar-host,
    html[data-om-fullpage-active="true"] [data-ag-composer-status-bar],
    html[data-om-fullpage-active="true"] #ag-classic-topbar-strip-host,
    html[data-om-fullpage-active="true"] #ag-compact-topbar-strip-host,
    html[data-om-fullpage-active="true"] #ag-om-main-capsule-host,
    html[data-om-fullpage-active="true"] #ag-session-status-pill-host,
    html[data-om-fullpage-active="true"] #ag-topbar-ws-controls,
    html[data-om-fullpage-active="true"] #ag-om-session-tabs,
    html[data-om-fullpage-active="true"] #ag-om-session-tabs-host,
    html[data-om-fullpage-active="true"] #ag-om-session-tabs-root,
    html[data-om-fullpage-active="true"] [data-om-session-views-stage],
    html[data-om-fullpage-active="true"] #ag-overview-mode-toggle-btn,
    html[data-om-fullpage-active="true"] #ag-compact-right-pane-root,
    html[data-om-fullpage-active="true"] [data-testid="aux-pane-floating-composer-host"],
    html[data-om-fullpage-active="true"] .agy-floating-composer-host,
    html[data-om-fullpage-active="true"] [data-testid="aux-pane-floating-composer"] {
      display: none !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }
    html[data-om-fullpage-active="true"] [class*="@container/titlebar"],
    html[data-om-fullpage-active="true"] [data-testid="pane-titlebar-toolbar"] {
      visibility: hidden !important;
      pointer-events: none !important;
    }
    html[data-om-fullpage-active="true"] [data-testid="toggle-aux-sidebar"],
    html[data-om-fullpage-active="true"] [data-testid="toggle-overview-panel"],
    html[data-om-fullpage-active="true"] [data-testid="open-editor-empty"],
    html[data-om-fullpage-active="true"] [data-testid="titlebar-more-actions"] {
      display: none !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }
    #${STANDALONE_TITLEBAR_MASK_ID} {
      position: fixed !important;
      top: 0 !important;
      z-index: ${FULLPAGE_Z_INDEX + 1} !important;
      box-sizing: border-box !important;
      margin: 0 !important;
      padding: 0 !important;
      pointer-events: auto !important;
      -webkit-app-region: drag !important;
      app-region: drag !important;
      user-select: none !important;
    }
    #${STANDALONE_TITLEBAR_MASK_ID}[hidden] {
      display: none !important;
      width: 0 !important;
      height: 0 !important;
      background: transparent !important;
      border: 0 !important;
      box-shadow: none !important;
      pointer-events: none !important;
    }
    .agy-inset-shell > div.absolute.left-0.top-0 {
      background: transparent !important;
      background-color: transparent !important;
      border-color: transparent !important;
      box-shadow: none !important;
    }
    .agy-inset-shell > div.absolute.left-0.top-0:focus,
    .agy-inset-shell > div.absolute.left-0.top-0:focus-visible {
      outline: none !important;
      box-shadow: none !important;
    }
    html[data-om-fullpage-active="true"] aside [data-session-id],
    html[data-om-fullpage-active="true"] aside [data-cascade-id],
    html[data-om-fullpage-active="true"] aside [data-testid*="conversation"],
    html[data-om-fullpage-active="true"] aside a[href*="/c/"],
    html[data-om-fullpage-active="true"] [data-testid="left-sidebar"] [data-session-id],
    html[data-om-fullpage-active="true"] [data-testid="left-sidebar"] [data-cascade-id],
    html[data-om-fullpage-active="true"] [data-testid="left-sidebar"] [data-testid*="conversation"],
    html[data-om-fullpage-active="true"] [data-testid="left-sidebar"] a[href*="/c/"],
    html[data-om-fullpage-active="true"] .bg-sidebar [data-session-id],
    html[data-om-fullpage-active="true"] .bg-sidebar [data-cascade-id],
    html[data-om-fullpage-active="true"] .bg-sidebar [data-testid*="conversation"],
    html[data-om-fullpage-active="true"] .bg-sidebar a[href*="/c/"] {
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-select { height: 28px; padding: 0 7px; border-radius: 7px; border: 1px solid var(--ag-ci-line, rgba(255,255,255,.08)); background: var(--ag-ci-surface-2, #202024); color: var(--ag-ci-text, #f2f2f4); font-family: inherit; font-size: 10.5px; outline: none; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-select-wrap { position: relative; display: inline-flex; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-select-trigger {
      height: 28px;
      min-width: 112px;
      padding: 0 8px;
      border-radius: 7px;
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid var(--ag-ci-line, rgba(255, 255, 255, 0.14)) !important;
      background: var(--ag-ci-surface-2, #202024) !important;
      background-color: var(--ag-ci-surface-2, #202024) !important;
      color: var(--ag-ci-text, #f2f2f4) !important;
      font-family: inherit;
      font-size: 10.5px;
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
    }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-select-trigger {
      border-color: var(--ag-ci-line-strong, rgba(15, 23, 42, 0.16)) !important;
      background: var(--ag-host-card, var(--ag-host-surface, #ffffff)) !important;
      background-color: var(--ag-host-card, var(--ag-host-surface, #ffffff)) !important;
      color: var(--ag-host-fg, #16181d) !important;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-select-trigger:hover { border-color: var(--ag-ci-line-strong, rgba(255,255,255,.16)); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-select-trigger[aria-expanded="true"] { border-color: color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 62%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-select-caret { color: var(--ag-ci-muted, #9b9ba6); font-size: 10px; line-height: 1; transition: transform 120ms ease; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-select-trigger[aria-expanded="true"] .ag-ci-select-caret { transform: rotate(180deg); }
    #ag-ci-archive-menu {
      position: fixed;
      z-index: 2147483600;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      min-width: 168px;
      padding: 4px;
      box-sizing: border-box;
      border-radius: 10px;
      border: 1px solid var(--ag-host-control-border, var(--ag-host-border, rgba(255, 255, 255, 0.2)));
      background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #202024));
      color: var(--ag-host-fg, #f2f2f4);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 12px;
      will-change: transform, opacity;
      animation: agTsPopIn 140ms cubic-bezier(0.23, 1, 0.32, 1) both;
    }
    #ag-ci-archive-menu[data-theme="light"] {
      border-color: var(--ag-host-control-border, var(--ag-host-border, rgba(15, 23, 42, 0.2)));
      background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #ffffff));
      color: var(--ag-host-fg, #16181d);
      box-shadow: 0 12px 30px rgba(15, 23, 42, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.9);
    }
    #ag-ci-archive-menu .ag-ci-menu-option {
      width: 100%;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 30px;
      padding: 6px 9px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: var(--ag-host-fg, inherit);
      font: inherit;
      font-weight: 450;
      text-align: left;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }
    #ag-ci-archive-menu .ag-ci-menu-option:hover { background: var(--ag-panel-row-bg, rgba(255, 255, 255, 0.07)); }
    #ag-ci-archive-menu[data-theme="light"] .ag-ci-menu-option:hover { background: var(--ag-panel-row-bg, rgba(15, 23, 42, 0.055)); }
    #ag-ci-archive-menu .ag-ci-menu-option[aria-selected="true"] { color: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, #6ea8ff)); background: var(--ag-host-accent-soft-bg, rgba(79, 140, 255, 0.12)); font-weight: 500; }
    #ag-ci-archive-menu[data-theme="light"] .ag-ci-menu-option[aria-selected="true"] { color: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, #2563eb)); background: var(--ag-host-accent-soft-bg, rgba(37, 99, 235, 0.08)); font-weight: 500; }
    #ag-ci-archive-menu .ag-ci-menu-check { font-size: 11px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-groups { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin: 1px 0 2px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-group-chip { appearance: none !important; -webkit-appearance: none !important; display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--ag-host-control-border, var(--ag-ci-line, rgba(255,255,255,.16))) !important; background: transparent !important; background-color: transparent !important; color: var(--ag-seg-inactive-fg, rgba(228, 228, 235, 0.78)) !important; border-radius: 999px; font: inherit; font-size: 9.5px; line-height: 1.5; padding: 2px 9px; cursor: pointer; max-width: 220px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), border-color 140ms ease, background-color 140ms ease, color 140ms ease; }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-group-chip { color: var(--ag-seg-inactive-fg-light, rgba(24, 24, 27, 0.76)) !important; border-color: rgba(15, 23, 42, 0.16) !important; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-group-chip:hover { border-color: var(--ag-host-accent-border, var(--ag-ci-line-strong, rgba(255,255,255,.24))) !important; color: var(--ag-host-fg, var(--ag-ci-text, #f2f2f4)) !important; }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-group-chip:hover { color: #111827 !important; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-group-chip:active:not(:disabled) { transform: scale(0.97); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-group-chip[aria-pressed="true"] { background: var(--ag-host-accent-soft-bg, color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 16%, transparent)) !important; background-color: var(--ag-host-accent-soft-bg, color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 16%, transparent)) !important; border-color: var(--ag-host-accent-border, rgba(79, 140, 255, 0.36)) !important; color: var(--ag-host-accent-on-soft, var(--ag-host-fg, #ffffff)) !important; }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-group-chip[aria-pressed="true"] { color: var(--ag-host-accent-on-soft, var(--ag-host-fg, #18181b)) !important; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-group-count { font-size: 9.5px; color: var(--ag-host-fg-muted, currentColor); font-variant-numeric: tabular-nums; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 9px; min-width: 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-card {
      display: flex;
      flex-direction: column;
      gap: 5px;
      min-height: 172px;
      padding: 9px 11px;
      border-radius: 9px;
      border: 1px solid var(--ag-ci-line, rgba(255,255,255,.08));
      background: var(--ag-host-card, var(--ag-host-surface, var(--ag-ci-surface-2, #202024)));
      color: var(--ag-ci-text, #f2f2f4);
      font-family: inherit;
      text-align: left;
      cursor: pointer;
      min-width: 0;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-card:hover { border-color: var(--ag-ci-line-strong, rgba(255,255,255,.16)); background: var(--ag-ci-hover, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #242429))); }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-session-card { background: var(--ag-ci-surface, #ffffff); }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-session-card:hover { background: var(--ag-ci-hover, var(--ag-panel-row-bg, #f8fafc)); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-card[data-current="true"] { border-color: color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 62%, transparent); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-top { display: flex; align-items: flex-start; gap: 5px; min-width: 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-title { flex: 1 1 auto; min-width: 0; font-size: 12px; font-weight: 450; line-height: 1.4; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-times { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 1px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-time { font-size: 9.5px; color: var(--ag-ci-muted, #9b9ba6); white-space: nowrap; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-created { font-size: 8.5px; color: var(--ag-ci-faint, #777783); white-space: nowrap; font-variant-numeric: tabular-nums; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-current,
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-archived { flex: none; font-size: 8.5px; line-height: 1.5; padding: 0 4px; border-radius: 3px; border: 1px solid color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 45%, transparent); color: color-mix(in srgb, var(--ag-ci-accent, #4f8cff) 80%, #ffffff); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-archived { border-color: var(--ag-ci-line-strong, rgba(255,255,255,.14)); color: var(--ag-ci-muted, #9b9ba6); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-crumb { display: flex; align-items: center; gap: 5px; min-width: 0; min-height: 14px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-project { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 8.5px; line-height: 1.5; padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--ag-ci-muted, #9b9ba6) 15%, transparent); color: var(--ag-ci-text, #f2f2f4); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-body { display: flex; align-items: center; gap: 11px; min-width: 0; flex: 1 1 auto; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-metrics { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-metric-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 9.5px; line-height: 1.5; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-metric-label { flex: none; color: var(--ag-ci-muted, #9b9ba6); white-space: nowrap; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-metric-value { flex: none; color: var(--ag-ci-text, #f2f2f4); font-variant-numeric: tabular-nums; font-weight: 450; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-snippet { display: flex; align-items: baseline; gap: 5px; padding-top: 4px; border-top: 1px solid color-mix(in srgb, var(--ag-ci-line, rgba(255,255,255,.08)) 65%, transparent); min-width: 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-snippet-label { flex: none; font-size: 8.5px; color: var(--ag-ci-faint, #777783); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sc-snippet-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 9.5px; color: var(--ag-ci-muted, #9b9ba6); }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-empty { grid-column: 1 / -1; padding: 12px 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-pagination { display: flex; align-items: center; justify-content: center; gap: 8px; padding-top: 4px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-pager-btn { width: 25px; height: 22px; display: inline-flex; align-items: center; justify-content: center; appearance: none !important; -webkit-appearance: none !important; border: 1px solid var(--ag-ci-line, rgba(255,255,255,.14)) !important; background: transparent !important; background-color: transparent !important; color: var(--ag-ci-text, #f2f2f4) !important; border-radius: 5px; font: inherit; font-size: 15px; line-height: 1; cursor: pointer; }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-pager-btn { border-color: var(--ag-ci-line-strong, rgba(15, 23, 42, 0.16)) !important; color: #16181d !important; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-pager-btn:hover:enabled { background: var(--ag-ci-surface-2, #202024) !important; background-color: var(--ag-ci-surface-2, #202024) !important; border-color: var(--ag-ci-line-strong, rgba(255,255,255,.2)) !important; }
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] .ag-ci-pager-btn:hover:enabled { background: var(--ag-ci-surface-2, #f1f5f9) !important; background-color: var(--ag-ci-surface-2, #f1f5f9) !important; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-pager-btn:disabled { opacity: 0.35; cursor: default; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-pager-info { font-size: 10px; color: var(--ag-ci-muted, #9b9ba6); font-variant-numeric: tabular-nums; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-bar { height: 8px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-legend { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 2px 16px; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-cat { border: 0; padding: 2px 0; }
    #${INSIGHTS_FULLPAGE_ID} .ag-ci-sess-ctx-note { font-size: 10px; }
    @media (max-width: 1240px) {
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-first { grid-template-columns: minmax(340px, 1.05fr) minmax(0, 1fr); }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-card { grid-column: 1 / -1; min-height: 190px; }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-grid-2x3 { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(3, minmax(0, 1fr)); }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-card { min-height: 72px; }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-card { height: auto; min-height: 0; }
    }
    @media (max-width: 980px) {
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-first { grid-template-columns: minmax(0, 1fr); }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-heat-card { grid-column: auto; }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-grid-2 { grid-template-columns: minmax(0, 1fr); }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-tally-card { height: auto; min-height: 0; }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-head-actions { justify-content: flex-start; }
    }
    @media (max-width: 700px) {
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-shell { padding: calc(24px + max(var(--ag-si-float-inset-top, 0px), var(--ag-si-win-controls-inset-top, 0px))) 14px 36px; }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-title { font-size: 20px; }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-grid-2x3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-grid-4 { grid-template-columns: minmax(0, 1fr); }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-session-grid { grid-template-columns: minmax(0, 1fr); }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-range-input { width: 102px; }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-head-actions { gap: 5px; }
    }
    @media (max-width: 480px) {
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-kpi-grid-2x3 { grid-template-columns: minmax(0, 1fr); }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-title { font-size: 19px; }
      #${INSIGHTS_FULLPAGE_ID} .ag-ci-range-input { width: 96px; }
    }

    #${PROFILE_HOME_PAGE_ID} .ag-ph-capsule-strip {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      border-radius: 14px;
      border: 1px solid var(--border, rgba(255, 255, 255, 0.10));
      background: var(--ag-host-card, var(--ag-panel-card, var(--ag-host-surface, var(--card, rgba(24, 26, 32, 0.96)))));
      overflow: hidden;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-capsule-strip {
      border-color: var(--border, rgba(15, 23, 42, 0.10));
      background: var(--ag-host-card, var(--ag-panel-card, var(--ag-host-surface, var(--card, rgba(244, 245, 248, 0.96)))));
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-stat-cell {
      padding: 12px 10px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      border-right: 1px solid var(--border, rgba(128, 128, 128, 0.16));
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-stat-cell:last-child {
      border-right: none;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-stat-val {
      font-size: 16.5px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      color: var(--foreground, #f4f4f6);
      line-height: 1.25;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-stat-lbl {
      font-size: 11px;
      color: var(--muted-foreground, #9a9aa6);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-card {
      padding: 15px 16px;
      border-radius: 14px;
      border: 1px solid var(--border, rgba(255, 255, 255, 0.10));
      background: var(--ag-host-card, var(--ag-panel-card, var(--ag-host-surface, var(--card, rgba(24, 26, 32, 0.96)))));
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-card {
      border-color: var(--border, rgba(15, 23, 42, 0.10));
      background: var(--ag-host-card, var(--ag-panel-card, var(--ag-host-surface, var(--card, rgba(244, 245, 248, 0.96)))));
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-card-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-card-title {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 13.5px;
      font-weight: 450;
      color: var(--foreground, #f4f4f6);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-seg {
      position: relative;
      isolation: isolate;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 999px;
      border: 1px solid var(--ag-ci-line, var(--ag-host-border, rgba(128, 128, 128, 0.22)));
      background: var(--ag-ci-surface-2, var(--ag-panel-surface, var(--ag-host-surface, #25252b)));
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-seg-btn {
      position: relative;
      z-index: 2;
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid transparent !important;
      border-radius: 999px;
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
      color: var(--ag-ci-muted, var(--ag-seg-inactive-fg, rgba(228, 228, 235, 0.78))) !important;
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 400;
      padding: 4px 10px;
      cursor: pointer;
      transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease, color 140ms ease, opacity 130ms ease;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-seg-btn {
      color: var(--ag-ci-muted, var(--ag-seg-inactive-fg-light, rgba(24, 24, 27, 0.74))) !important;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-seg-btn:hover:not(:disabled) {
      color: var(--ag-ci-text, var(--foreground, #f4f4f6)) !important;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-seg-btn:hover:not(:disabled) {
      color: var(--ag-ci-text, #111827) !important;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-seg-btn:active:not(:disabled) { transform: scale(0.965); }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-seg-btn[aria-pressed="true"] {
      background: var(--ag-ci-elevated, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #2a2a31))) !important;
      background-color: var(--ag-ci-elevated, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #2a2a31))) !important;
      border-color: var(--ag-ci-line-strong, rgba(255, 255, 255, 0.14)) !important;
      color: var(--ag-ci-text, var(--ag-seg-active-fg, #ffffff)) !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16) !important;
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] .ag-ph-seg-btn[aria-pressed="true"] {
      background: var(--ag-ci-elevated, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #ffffff))) !important;
      background-color: var(--ag-ci-elevated, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #ffffff))) !important;
      border-color: var(--ag-ci-line-strong, rgba(15, 23, 42, 0.12)) !important;
      color: var(--ag-ci-text, var(--ag-seg-active-fg-light, #111827)) !important;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08) !important;
    }
    #${PROFILE_HOME_PAGE_ID} [data-ag-magnetic-seg="true"] > .ag-seg-hover-pill,
    #${INSIGHTS_FULLPAGE_ID} [data-ag-magnetic-seg="true"] > .ag-seg-hover-pill,
    #${PROFILE_HOME_PAGE_ID} [data-ag-magnetic-active="true"] > .ag-seg-active-pill,
    #${INSIGHTS_FULLPAGE_ID} [data-ag-magnetic-active="true"] > .ag-seg-active-pill {
      position: absolute;
      top: 0;
      left: 0;
      width: 0;
      height: 0;
      border-radius: inherit;
      pointer-events: none;
      box-sizing: border-box;
      opacity: 0;
      transform: translate3d(0, 0, 0);
      will-change: transform, opacity;
    }
    #${PROFILE_HOME_PAGE_ID} [data-ag-magnetic-seg="true"] > .ag-seg-hover-pill,
    #${INSIGHTS_FULLPAGE_ID} [data-ag-magnetic-seg="true"] > .ag-seg-hover-pill {
      z-index: 0;
      background: rgba(255, 255, 255, 0.08);
      transition: transform 135ms cubic-bezier(0.22, 1, 0.36, 1), opacity 135ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] [data-ag-magnetic-seg="true"] > .ag-seg-hover-pill,
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] [data-ag-magnetic-seg="true"] > .ag-seg-hover-pill {
      background: rgba(15, 23, 42, 0.06);
    }
    #${PROFILE_HOME_PAGE_ID} [data-ag-magnetic-active="true"] > .ag-seg-active-pill,
    #${INSIGHTS_FULLPAGE_ID} [data-ag-magnetic-active="true"] > .ag-seg-active-pill {
      z-index: 1;
      background: var(--ag-seg-active-bg, var(--ag-ci-elevated, rgba(255, 255, 255, 0.14))) !important;
      border: 1px solid var(--ag-seg-active-border, var(--ag-ci-line-strong, rgba(255, 255, 255, 0.14))) !important;
      box-shadow: var(--ag-seg-active-shadow, 0 1px 3px rgba(0, 0, 0, 0.28)) !important;
      transition: transform 185ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] [data-ag-magnetic-active="true"] > .ag-seg-active-pill,
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] [data-ag-magnetic-active="true"] > .ag-seg-active-pill {
      background: var(--ag-seg-active-bg-light, var(--ag-ci-elevated, #ffffff)) !important;
      border-color: var(--ag-seg-active-border-light, var(--ag-ci-line-strong, rgba(15, 23, 42, 0.12))) !important;
      box-shadow: var(--ag-seg-active-shadow-light, 0 1px 3px rgba(15, 23, 42, 0.08)) !important;
    }
    #${PROFILE_HOME_PAGE_ID} [data-ag-magnetic-active="true"][data-glider-ready="true"] > button[aria-pressed="true"],
    #${PROFILE_HOME_PAGE_ID} [data-ag-magnetic-active="true"][data-glider-ready="true"] > button[aria-selected="true"],
    #${PROFILE_HOME_PAGE_ID} [data-ag-magnetic-active="true"][data-glider-ready="true"] > button[data-active="true"],
    #${PROFILE_HOME_PAGE_ID} [data-ag-magnetic-active="true"][data-glider-ready="true"] > button.is-active,
    #${INSIGHTS_FULLPAGE_ID} [data-ag-magnetic-active="true"][data-glider-ready="true"] > button[aria-pressed="true"],
    #${INSIGHTS_FULLPAGE_ID} [data-ag-magnetic-active="true"][data-glider-ready="true"] > button[aria-selected="true"],
    #${INSIGHTS_FULLPAGE_ID} [data-ag-magnetic-active="true"][data-glider-ready="true"] > button[data-active="true"],
    #${INSIGHTS_FULLPAGE_ID} [data-ag-magnetic-active="true"][data-glider-ready="true"] > button.is-active,
    #${INSIGHTS_FULLPAGE_ID} [data-ag-magnetic-active="true"][data-glider-ready="true"] > [role="tab"][aria-selected="true"],
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] [data-ag-magnetic-active="true"][data-glider-ready="true"] > button[aria-pressed="true"],
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] [data-ag-magnetic-active="true"][data-glider-ready="true"] > button[data-active="true"],
    #${PROFILE_HOME_PAGE_ID}[data-ag-page-theme="light"] [data-ag-magnetic-active="true"][data-glider-ready="true"] > button.is-active,
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] [data-ag-magnetic-active="true"][data-glider-ready="true"] > button[aria-pressed="true"],
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] [data-ag-magnetic-active="true"][data-glider-ready="true"] > button[aria-selected="true"],
    #${INSIGHTS_FULLPAGE_ID}[data-ag-page-theme="light"] [data-ag-magnetic-active="true"][data-glider-ready="true"] > [role="tab"][aria-selected="true"] {
      background: transparent !important;
      background-color: transparent !important;
      background-image: none !important;
      border-color: transparent !important;
      box-shadow: none !important;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      color: var(--muted-foreground, #9a9aa6);
      gap: 8px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-heat-legend {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-bar-strip {
      display: flex;
      align-items: flex-end;
      gap: 4px;
      height: 84px;
      width: 100%;
      padding-top: 6px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-bar-item {
      flex: 1 1 0;
      min-width: 6px;
      max-width: 24px;
      border-radius: 4px 4px 2px 2px;
      background: var(--ag-heat-lvl-4, var(--primary, var(--ag-host-accent, #3274f6)));
      min-height: 3px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-cache-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 10px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-cache-metric {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-cache-val {
      font-size: 16px;
      font-weight: 450;
      font-variant-numeric: tabular-nums;
      color: var(--foreground, #f4f4f6);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-cache-lbl {
      font-size: 11px;
      color: var(--muted-foreground, #9a9aa6);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-kv-list {
      display: flex;
      flex-direction: column;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-kv-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 10px 2px;
      border-bottom: 1px solid var(--border, rgba(128, 128, 128, 0.14));
      font-size: 12.5px;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-kv-row:last-child {
      border-bottom: none;
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-kv-key {
      color: var(--muted-foreground, #9a9aa6);
    }
    #${PROFILE_HOME_PAGE_ID} .ag-ph-kv-val {
      color: var(--foreground, #f4f4f6);
      font-weight: 400;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    @media (max-width: 620px) {
      #${PROFILE_HOME_PAGE_ID} .ag-ph-capsule-strip {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      #${PROFILE_HOME_PAGE_ID} .ag-ph-stat-cell {
        border-bottom: 1px solid var(--border, rgba(128, 128, 128, 0.14));
      }
    }
  `;

  const INSIGHTS_VIEWS_CSS = `
    .ag-ci-sess-req {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px dashed rgba(148, 163, 184, 0.25);
    }
    .ag-ci-range-input {
      appearance: none;
      border: 1px solid transparent;
      background: transparent;
      color: inherit;
      font-size: 11px;
      padding: 2px 4px;
      border-radius: 5px;
      min-width: 108px;
    }
    .ag-ci-range-input:hover {
      border-color: rgba(148, 163, 184, 0.4);
    }
    .ag-ci-range-input:focus,
    .ag-ci-range-input:focus-visible {
      outline: none;
      box-shadow: none;
    }
    .ag-ci-sess-req-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-height: 168px;
      overflow-y: auto;
    }
    .ag-ci-sess-req-item {
      appearance: none;
      display: flex;
      justify-content: space-between;
      gap: 10px;
      padding: 3px 6px;
      border-radius: 5px;
      border: 1px solid transparent;
      background: transparent;
      color: inherit;
      font-size: 11px;
      cursor: pointer;
      text-align: left;
    }
    .ag-ci-sess-req-item[aria-pressed="true"] {
      border-color: rgba(148, 163, 184, 0.35);
      background: rgba(148, 163, 184, 0.1);
    }
    .ag-ci-sess-req-item span:first-child {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ag-ci-sess-req-item span:last-child {
      white-space: nowrap;
      color: var(--muted-foreground, #94a3b8);
    }
    .ag-ci-sess-req-detail {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .ag-ci-sess-req-seg {
      height: 100%;
    }
    .ag-ci-sess-req-row {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      font-size: 11px;
    }
    .ag-ci-sess-req-row span:first-child {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--muted-foreground, #94a3b8);
    }
    .ag-session-views-bar {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 8px;
      background: var(--ag-btn-bg, rgba(128, 128, 128, 0.10));
      border: 1px solid var(--ag-border-subtle, rgba(128, 128, 128, 0.20));
      font-family: inherit;
    }
    .ag-session-view-tab {
      height: 24px;
      padding: 0 10px;
      border: 1px solid transparent;
      border-radius: 6px;
      background: transparent;
      color: var(--ag-text-secondary, #c8c8d0);
      font-family: inherit;
      font-size: 12px;
      font-weight: 400;
      cursor: pointer;
      outline: none;
      transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease, border-color 140ms ease, color 140ms ease, opacity 130ms ease;
    }
    .ag-session-view-tab:hover {
      background: var(--ag-btn-hover, rgba(255, 255, 255, 0.08));
      color: var(--ag-text-primary, #ffffff);
    }
    .ag-session-view-tab:active:not(:disabled) {
      background: var(--ag-btn-active, rgba(255, 255, 255, 0.14));
      transform: scale(0.97);
    }
    .ag-session-view-tab[aria-selected="true"] {
      background: var(--ag-aux-qs-active-bg, rgba(255, 255, 255, 0.14));
      border-color: var(--ag-border-card, rgba(255, 255, 255, 0.16));
      color: var(--ag-text-primary, #ffffff);
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-session-view-tab {
        transition: none !important;
      }
      .ag-session-view-tab:active:not(:disabled) {
        transform: none !important;
      }
    }

    .ag-orch-card {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 12px;
      border-radius: 12px;
      border: 1px solid var(--ag-border-card, rgba(255, 255, 255, 0.10));
      background: var(--ag-bg-card, #18181b);
      color: var(--ag-text-primary, #ececef);
      font-family: inherit;
    }
    .ag-orch-stage {
      display: grid;
      grid-template-columns: minmax(112px, 1fr) minmax(120px, 1.3fr) minmax(112px, 1fr);
      align-items: center;
      gap: 10px;
    }
    .ag-orch-card[data-stacked="true"] .ag-orch-stage {
      grid-template-columns: 1fr;
      justify-items: center;
    }
    .ag-orch-bot-btn {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 5px;
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid var(--ag-border-subtle, rgba(255, 255, 255, 0.08));
      background: transparent;
      color: inherit;
      cursor: pointer;
      outline: none;
      transform: none !important;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .ag-orch-bot-btn:hover {
      background: var(--ag-btn-hover, rgba(255, 255, 255, 0.06));
    }
    .ag-orch-bot-btn:active {
      background: var(--ag-btn-active, rgba(255, 255, 255, 0.12));
      transform: none !important;
    }
    .ag-orch-bot-btn[data-active="true"] {
      border-color: var(--ag-host-accent, var(--primary, #3274f6));
      background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 12%, transparent);
    }
    .ag-orch-bot-svg {
      width: 44px;
      height: 44px;
      display: block;
    }
    .ag-orch-bot-role {
      font-size: 12.5px;
      font-weight: 450;
      line-height: 1.2;
    }
    .ag-orch-bot-model {
      font-size: 11px;
      color: var(--ag-text-muted, #8a8a94);
      text-align: center;
      max-width: 150px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ag-orch-bridge {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .ag-orch-handoff-btn {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid var(--ag-border-subtle, rgba(255, 255, 255, 0.10));
      background: transparent;
      color: inherit;
      cursor: pointer;
      max-width: 100%;
      transform: none !important;
      transition: background-color 120ms ease;
    }
    .ag-orch-handoff-btn:hover {
      background: var(--ag-btn-hover, rgba(255, 255, 255, 0.06));
    }
    .ag-orch-handoff-btn:active {
      background: var(--ag-btn-active, rgba(255, 255, 255, 0.12));
      transform: none !important;
    }
    .ag-orch-track {
      position: relative;
      width: 100%;
      min-width: 96px;
      height: 18px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .ag-orch-task-chip {
      position: absolute;
      width: 14px;
      height: 10px;
      border-radius: 3px;
      background: var(--ag-token-accent-default, #3274f6);
      opacity: 0;
      pointer-events: none;
    }
    .ag-orch-card[data-reduced-motion="false"] .ag-orch-task-chip.is-sliding-right {
      animation: ag-orch-slide-right 420ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    .ag-orch-card[data-reduced-motion="false"] .ag-orch-task-chip.is-sliding-left {
      animation: ag-orch-slide-left 420ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    @keyframes ag-orch-slide-right {
      0% { transform: translateX(-34px); opacity: 0.2; }
      40% { opacity: 1; }
      100% { transform: translateX(34px); opacity: 0; }
    }
    @keyframes ag-orch-slide-left {
      0% { transform: translateX(34px); opacity: 0.2; }
      40% { opacity: 1; }
      100% { transform: translateX(-34px); opacity: 0; }
    }
    .ag-orch-action-text {
      font-size: 11.5px;
      font-weight: 400;
      color: var(--ag-text-primary, #ececef);
      text-align: center;
    }
    .ag-orch-direction-text {
      font-size: 10.5px;
      color: var(--ag-text-muted, #8a8a94);
    }
    .ag-orch-detail-drawer {
      border-top: 1px solid var(--ag-border-subtle, rgba(255, 255, 255, 0.08));
      padding-top: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ag-orch-detail-drawer[hidden] {
      display: none !important;
    }
    .ag-orch-event-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11.5px;
      padding: 4px 6px;
      border-radius: 6px;
      background: rgba(128, 128, 128, 0.08);
    }
    .ag-orch-locate-btn {
      border: 1px solid var(--ag-border-subtle, rgba(255, 255, 255, 0.14));
      border-radius: 5px;
      background: transparent;
      color: inherit;
      font-size: 11px;
      padding: 2px 7px;
      cursor: pointer;
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-orch-task-chip {
        animation: none !important;
      }
    }
  `;

  function isSidebarBtnSelected(node) {
    if (!node) return false;
    if (node.getAttribute?.('aria-current') === 'page' || node.getAttribute?.('aria-selected') === 'true' || node.getAttribute?.('data-active') === 'true') {
      return true;
    }
    const cls = String(node.className || '');
    return /\b(bg-sidebar-secondary|bg-sidebar-accent|bg-accent|is-active|active|selected)\b/.test(cls);
  }

  function sanitizeSidebarBtnClass(refBtn) {
    return String(refBtn?.className || '')
      .replace(/\b(bg-sidebar-secondary|bg-sidebar-accent|bg-accent|bg-card|bg-background|border|border-border|text-foreground|text-secondary-foreground|text-muted-foreground|text-white|text-black|is-active|active|selected|font-semibold|font-bold|absolute|fixed|inset-0|top-0|left-0|right-0|bottom-0|justify-center)\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function resolveSidebarContainer(anchorNode, rootEl) {
    let cur = anchorNode?.parentElement || null;
    let best = cur;
    let navFallback = null;
    let firstSidebar = null;
    let outerSidebar = null;
    let depth = 0;
    const hasSessionList = (node) => Boolean(
      node && typeof node.querySelector === 'function'
      && node.querySelector('[data-sidebar-section-drop-id], [data-session-id], [data-cascade-id], .left-nav-item[data-session-id]')
    );
    while (cur && cur !== rootEl && cur !== rootEl?.body && depth < 12) {
      const tag = String(cur.tagName || '').toUpperCase();
      const curRect = typeof cur.getBoundingClientRect === 'function' ? cur.getBoundingClientRect() : null;
      if (curRect && curRect.width > 480) break;
      if (cur.querySelector?.('main, [data-testid="conversation-view"], [contenteditable="true"]')) break;
      const testId = String(cur.getAttribute?.('data-testid') || '').toLowerCase();
      const cls = String(cur.className || '');
      const isOuterSidebarCandidate = tag === 'ASIDE'
        || testId === 'left-sidebar'
        || /\bbg-sidebar\b/.test(cls);
      const isSidebarLike = isOuterSidebarCandidate || testId.includes('sidebar');
      if (isSidebarLike) {
        if (!firstSidebar) firstSidebar = cur;
        if (isOuterSidebarCandidate || hasSessionList(cur)) {
          outerSidebar = cur;
          if (tag === 'ASIDE') break;
        }
      }
      if (tag === 'NAV' && !navFallback) {
        navFallback = cur;
      }
      best = cur;
      cur = cur.parentElement;
      depth += 1;
    }
    return outerSidebar || firstSidebar || navFallback || best || anchorNode?.parentElement || null;
  }

  function findSidebarInsightsAnchor(sidebarRoot) {
    if (!sidebarRoot || typeof sidebarRoot.querySelectorAll !== 'function') return null;
    const explicitPlugins = typeof sidebarRoot.querySelector === 'function'
      ? sidebarRoot.querySelector('[data-testid="plugins-button"]')
      : null;
    const explicitAutomations = typeof sidebarRoot.querySelector === 'function'
      ? sidebarRoot.querySelector('[data-testid="automations-button"]')
      : null;
    const explicitNewChat = typeof sidebarRoot.querySelector === 'function'
      ? sidebarRoot.querySelector('[data-testid="new-conversation-button"]')
      : null;

    const isExcludedNonNavNode = (n) => {
      if (!n) return true;
      if (
        n.id === SIDEBAR_INSIGHTS_BTN_ID
        || n.getAttribute?.('data-ag-sidebar-insights') === 'true'
        || n.id === 'ag-sidebar-community-btn'
        || n.getAttribute?.('data-ag-sidebar-community') === 'true'
        || n.getAttribute?.('data-ag-ws-owned') === 'true'
      ) return true;
      const tid = String(n.getAttribute?.('data-testid') || '').toLowerCase();
      if (tid === 'customize-sidebar-button' || tid === 'conversation-row-sidebar') return true;
      const href = String(n.getAttribute?.('href') || '');
      if (/^\/c\//.test(href)) return true;
      if (typeof n.closest === 'function' && n.closest('#ag-cmdk-nav-root, #ag-topbar-storage-wrap, #ag-storage-cleanup-modal, #ag-context-meter, #ag-community-lounge-page, #ag-context-insights-page, .ag-sbm-dock, [data-ag-ws-owned="true"], [data-testid="conversation-row-sidebar"], [data-cascade-id], [data-session-id], [data-sidebar-section-drop-id], [data-sidebar-row-id]')) {
        return true;
      }
      return false;
    };

    const items = Array.from(sidebarRoot.querySelectorAll('button, a, [role="button"], [role="listitem"]') || [])
      .filter((n) => !isExcludedNonNavNode(n));

    let customizationsNode = explicitPlugins || null;
    let automationsNode = explicitAutomations || null;
    let newChatNode = explicitNewChat || null;
    let projectsNode = null;

    for (const node of items) {
      const txt = String(node.textContent || node.getAttribute?.('aria-label') || '').trim().toLowerCase();
      if (!customizationsNode && /^(customizations?|自定义扩展|自定义|自訂擴展|自訂)$/i.test(txt)) customizationsNode = node;
      if (!automationsNode && /^(automations?|自动化|自動化)$/.test(txt)) automationsNode = node;
      if (!newChatNode && /^(new conversation|new chat|新建会话|新對話)$/.test(txt)) newChatNode = node;
      if (!projectsNode && /^(projects?|项目|项目列表|專案|專案列表)$/i.test(txt)) projectsNode = node;
    }

    const officialNavBtns = [customizationsNode, automationsNode, newChatNode].filter(Boolean);
    const unselectedOfficial = officialNavBtns.find((b) => !isSidebarBtnSelected(b)) || customizationsNode || automationsNode || newChatNode || null;
    const activeOfficial = officialNavBtns.find((b) => isSidebarBtnSelected(b)) || null;

    const resolveInsertion = (targetNode, kind) => {
      if (!targetNode || !targetNode.parentElement) return null;
      const directParent = targetNode.parentElement;
      const grandParent = directParent.parentElement;
      let useRowWrapper = false;
      let parent = directParent;
      let referenceRow = targetNode;
      let insertBefore = kind === 'before-projects' ? targetNode : (targetNode.nextSibling || null);

      if (grandParent && officialNavBtns.length >= 2) {
        const directMatches = officialNavBtns.filter((b) => b.parentElement === directParent).length;
        const grandContainsAll = officialNavBtns.every((b) => (
          typeof grandParent.contains === 'function' ? grandParent.contains(b) : b.parentElement?.parentElement === grandParent
        ));
        if (directMatches === 1 && grandContainsAll) {
          useRowWrapper = true;
          parent = grandParent;
          referenceRow = directParent;
          insertBefore = kind === 'before-projects' ? directParent : (directParent.nextSibling || null);
        }
      }

      if (kind === 'before-projects' && !useRowWrapper && grandParent && directParent !== sidebarRoot) {
        const directTag = String(directParent.tagName || '').toUpperCase();
        const directMatches = officialNavBtns.filter((b) => b.parentElement === directParent).length;
        const docRef = targetNode.ownerDocument || sidebarRoot;
        if (
          directMatches === 0
          && directTag !== 'ASIDE'
          && directTag !== 'NAV'
          && grandParent !== docRef?.body
          && grandParent !== docRef?.documentElement
        ) {
          parent = grandParent;
          referenceRow = directParent;
          insertBefore = directParent;
        }
      }

      return {
        parent,
        insertBefore,
        anchorKind: kind,
        referenceBtn: unselectedOfficial || targetNode,
        activeReferenceBtn: activeOfficial,
        referenceRow,
        useRowWrapper,
        sidebarContainer: resolveSidebarContainer(targetNode, sidebarRoot),
        officialNavBtns
      };
    };

    if (customizationsNode) return resolveInsertion(customizationsNode, 'after-customizations');
    if (projectsNode) return resolveInsertion(projectsNode, 'before-projects');
    if (automationsNode) return resolveInsertion(automationsNode, 'after-automations');
    return null;
  }

  function createSidebarInsightsIconSvg(doc, iconSize = 16) {
    const NS = 'http://www.w3.org/2000/svg';
    const sz = Math.max(14, Math.min(18, Math.round(Number(iconSize) || 16)));
    const svg = typeof doc.createElementNS === 'function'
      ? doc.createElementNS(NS, 'svg')
      : doc.createElement('svg');
    svg.setAttribute('class', 'ag-sidebar-insights-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(sz));
    svg.setAttribute('height', String(sz));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.75');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const add = (tag, attrs) => {
      const el = typeof doc.createElementNS === 'function' ? doc.createElementNS(NS, tag) : doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      svg.appendChild(el);
    };
    add('rect', { x: 3, y: 3, width: 18, height: 18, rx: 4 });
    add('path', { d: 'M7 15l3.2-3.5 2.8 2.4L17 9' });
    add('circle', { cx: 17, cy: 9, r: 1.2, fill: 'currentColor', stroke: 'none' });
    return svg;
  }

  function ensureSidebarInsightsHostStyle(doc) {
    if (!doc || !doc.head) return;
    const existing = doc.getElementById?.(SIDEBAR_INSIGHTS_STYLE_ID);
    if (existing) {
      if (existing.textContent !== SIDEBAR_INSIGHTS_HOST_CSS) existing.textContent = SIDEBAR_INSIGHTS_HOST_CSS;
      return;
    }
    const st = doc.createElement('style');
    st.id = SIDEBAR_INSIGHTS_STYLE_ID;
    st.textContent = SIDEBAR_INSIGHTS_HOST_CSS;
    doc.head.appendChild(st);
  }

  const SIDEBAR_NAV_STYLE_CACHE = typeof WeakMap === 'function' ? new WeakMap() : null;
  const SIDEBAR_NAV_STYLE_TTL_MS = 2000;

  function buildSidebarNavSampleSig(btn, refBtn, activeRefBtn) {
    const ownerDoc = refBtn?.ownerDocument || btn?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const de = ownerDoc?.documentElement || null;
    const body = ownerDoc?.body || null;
    const meter = ownerDoc?.getElementById?.('ag-context-meter') || null;
    const rectRef = refBtn?._rect && typeof refBtn._rect === 'object'
      ? `${refBtn._rect.width || 0}x${refBtn._rect.height || 0}`
      : '';
    return [
      de?.getAttribute?.('data-theme') || '',
      de?.className || '',
      de?.style?.getPropertyValue?.('--ag-custom-panel-bg') || '',
      body?.getAttribute?.('data-theme') || '',
      body?.className || '',
      meter?.getAttribute?.('data-theme') || '',
      meter?.getAttribute?.('data-panel-tone') || '',
      btn?.getAttribute?.('data-ag-si-theme') || '',
      refBtn?.className || '',
      refBtn?.getAttribute?.('style') || '',
      refBtn?.getAttribute?.('data-size') || '',
      String(refBtn?.__agNavSizeEpoch || 0),
      rectRef,
      activeRefBtn?.className || '',
      activeRefBtn?.getAttribute?.('style') || ''
    ].join('|');
  }

  function applySidebarInsightsButtonSnapshot(btn, snapshot) {
    if (!btn || !btn.style || !snapshot) return null;
    const { metrics, activeBg, activeColor } = snapshot;
    if (btn.__agAppliedNavStyleSnapshot !== snapshot) {
      const setBoth = (camel, kebab, val, important = false) => {
        if (!val) return;
        try { btn.style[camel] = String(val); } catch { }
        if (important && typeof btn.style.setProperty === 'function') {
          try { btn.style.setProperty(kebab, String(val), 'important'); } catch { }
        }
      };

      setBoth('fontFamily', 'font-family', metrics.fontFamily, true);
      setBoth('fontSize', 'font-size', metrics.fontSize, true);
      setBoth('fontWeight', 'font-weight', metrics.fontWeight, true);
      setBoth('lineHeight', 'line-height', metrics.lineHeight, true);
      setBoth('letterSpacing', 'letter-spacing', metrics.letterSpacing, true);
      setBoth('paddingTop', 'padding-top', metrics.paddingTop, true);
      setBoth('paddingRight', 'padding-right', metrics.paddingRight, true);
      setBoth('paddingBottom', 'padding-bottom', metrics.paddingBottom, true);
      setBoth('paddingLeft', 'padding-left', metrics.paddingLeft, true);
      setBoth('borderRadius', 'border-radius', metrics.borderRadius, true);
      setBoth('gap', 'gap', metrics.gap || '8px', true);
      if (metrics.height && metrics.height !== 'auto' && Number.parseFloat(metrics.height) >= 24) {
        setBoth('minHeight', 'min-height', metrics.height, true);
      } else if (metrics.minHeight && metrics.minHeight !== '0px') {
        setBoth('minHeight', 'min-height', metrics.minHeight, true);
      }

      if (typeof btn.style.setProperty === 'function') {
        try {
          if (metrics.color) btn.style.setProperty('--ag-si-inactive-color', metrics.color);
          if (metrics.opacity) btn.style.setProperty('--ag-si-inactive-opacity', metrics.opacity);
          if (activeBg) {
            btn.style.setProperty('--ag-si-active-bg', activeBg);
          } else {
            btn.style.removeProperty?.('--ag-si-active-bg');
          }
          if (activeColor) {
            btn.style.setProperty('--ag-si-active-color', activeColor);
          } else {
            btn.style.removeProperty?.('--ag-si-active-color');
          }
        } catch { }
      }

      const svgEl = btn.querySelector?.('.ag-sidebar-insights-icon');
      if (svgEl) {
        const sz = Math.max(14, Math.min(18, Math.round(metrics.iconSize || 16)));
        svgEl.setAttribute('width', String(sz));
        svgEl.setAttribute('height', String(sz));
      }
      btn.__agAppliedNavStyleSnapshot = snapshot;
    }
    return { ...metrics };
  }

  function syncSidebarInsightsButtonStyle(btn, refBtn, win = (typeof window !== 'undefined' ? window : null), activeRefBtn = null) {
    if (!btn || !refBtn || !btn.style) return null;
    const now = Date.now();
    const sampleSig = buildSidebarNavSampleSig(btn, refBtn, activeRefBtn);
    const cached = SIDEBAR_NAV_STYLE_CACHE ? SIDEBAR_NAV_STYLE_CACHE.get(refBtn) : null;
    if (
      cached
      && cached.win === win
      && cached.activeRefBtn === (activeRefBtn || null)
      && cached.sig === sampleSig
      && (now - cached.sampledAt) < SIDEBAR_NAV_STYLE_TTL_MS
    ) {
      return applySidebarInsightsButtonSnapshot(btn, cached);
    }

    const getCS = typeof win?.getComputedStyle === 'function' ? (el) => {
      try { return win.getComputedStyle(el); } catch { return null; }
    } : () => null;

    const cs = getCS(refBtn);
    const refLabel = refBtn.querySelector?.('span.truncate, span:last-of-type') || null;
    const refLabelCs = refLabel ? getCS(refLabel) : null;
    const refSvg = refBtn.querySelector?.('svg') || null;
    const refSvgCs = refSvg ? getCS(refSvg) : null;

    const pick = (k) => (refLabelCs && refLabelCs[k]) || (cs && cs[k]) || refBtn.style?.[k] || '';
    const pickBox = (k) => (cs && cs[k]) || refBtn.style?.[k] || '';

    const metrics = {
      fontFamily: pick('fontFamily'),
      fontSize: pick('fontSize'),
      fontWeight: pick('fontWeight'),
      lineHeight: pick('lineHeight'),
      letterSpacing: pick('letterSpacing'),
      color: pick('color'),
      opacity: pickBox('opacity'),
      paddingTop: pickBox('paddingTop'),
      paddingRight: pickBox('paddingRight'),
      paddingBottom: pickBox('paddingBottom'),
      paddingLeft: pickBox('paddingLeft'),
      height: pickBox('height'),
      minHeight: pickBox('minHeight'),
      borderRadius: pickBox('borderRadius'),
      gap: pickBox('gap'),
      iconSize: Number.parseFloat(refSvgCs?.width || refSvg?.getAttribute?.('width') || '16') || 16
    };

    const activeCs = activeRefBtn ? getCS(activeRefBtn) : null;
    const activeBg = (activeCs?.backgroundColor && activeCs.backgroundColor !== 'rgba(0, 0, 0, 0)' && activeCs.backgroundColor !== 'transparent')
      ? activeCs.backgroundColor
      : '';
    const activeLabel = activeRefBtn?.querySelector?.('span.truncate, span:last-of-type') || activeRefBtn;
    const activeLabelCs = activeLabel ? getCS(activeLabel) : null;
    const activeColor = activeLabelCs?.color || '';

    const snapshot = {
      win,
      activeRefBtn: activeRefBtn || null,
      sig: sampleSig,
      sampledAt: now,
      metrics,
      activeBg,
      activeColor
    };
    if (SIDEBAR_NAV_STYLE_CACHE) {
      try { SIDEBAR_NAV_STYLE_CACHE.set(refBtn, snapshot); } catch { }
    }
    return applySidebarInsightsButtonSnapshot(btn, snapshot);
  }

  function createContextInsightsPageController(deps = {}) {
    let lang = resolveLang(deps.lang);
    let active = false;
    let activeTab = deps.initialTab === 'compare' ? 'compare' : 'overview';
    let dateRange = String(deps.initialDateRange || '7d');
    let accountScope = String(deps.initialAccountScope || 'all');
    let projectFilter = String(deps.initialProjectFilter || 'all');
    let includeArchived = Boolean(deps.includeArchived);
    let searchQuery = '';
    let heatmapMetric = 'tokens';
    let savedConversationSnapshot = null;
    let networkRequestCountOnOpen = 0;

    function openPage(conversationContext = null) {
      if (!active) {
        savedConversationSnapshot = conversationContext ? { ...conversationContext } : null;
        activeTab = conversationContext?.tab === 'compare' ? 'compare' : 'overview';
      } else if (conversationContext?.tab === 'overview' || conversationContext?.tab === 'compare') {
        activeTab = conversationContext.tab;
      }
      active = true;
      networkRequestCountOnOpen = 0;
      deps.onRouteChange?.({ route: 'insights', active: true, activeTab, preservedConversation: savedConversationSnapshot });
      return { active, activeTab, networkRequestCountOnOpen };
    }

    function closePage(closeOpts = {}) {
      if (!active) return { active: false, restoredConversation: null };
      active = false;
      const restored = savedConversationSnapshot;
      deps.onRouteChange?.({
        route: 'conversation',
        active: false,
        restoredConversation: restored,
        viaNativeNav: Boolean(closeOpts?.viaNativeNav),
        viaSwitch: Boolean(closeOpts?.viaSwitch)
      });
      return { active: false, restoredConversation: restored };
    }

    function setFilters(patch = {}) {
      if (patch.dateRange) dateRange = String(patch.dateRange);
      if (patch.accountScope !== undefined) accountScope = String(patch.accountScope || 'all');
      if (patch.projectFilter !== undefined) projectFilter = String(patch.projectFilter || 'all');
      if (typeof patch.includeArchived === 'boolean') includeArchived = patch.includeArchived;
      if (patch.searchQuery !== undefined) searchQuery = String(patch.searchQuery || '');
      if (patch.heatmapMetric && HEATMAP_METRIC_KEYS.includes(patch.heatmapMetric)) {
        heatmapMetric = patch.heatmapMetric;
      }
      if (patch.activeTab === 'overview' || patch.activeTab === 'compare') {
        activeTab = patch.activeTab;
      }
      if (patch.lang) lang = resolveLang(patch.lang);
      deps.onFiltersChanged?.(getState());
      return getState();
    }

    const sessionSearchCache = typeof WeakMap === 'function' ? new WeakMap() : null;
    let filterMemo = {
      sessionsRef: null,
      sessionsLen: -1,
      boundaryKey: '',
      filterKey: '',
      result: [],
      hits: 0
    };

    function filterSessions(sessions = []) {
      const list = Array.isArray(sessions) ? sessions : [];
      const q = searchQuery.trim().toLowerCase();
      const normScope = String(accountScope || 'all').trim().toLowerCase();
      const len = list.length;
      const first = len > 0 ? list[0] : null;
      const last = len > 0 ? list[len - 1] : null;
      const boundaryKey = len > 0
        ? `${first?.sessionId || first?.cascadeId || ''}:${first?.updatedAt || ''}:${Boolean(first?.archived)}|${last?.sessionId || last?.cascadeId || ''}:${last?.updatedAt || ''}:${Boolean(last?.archived)}`
        : 'empty';
      const filterKey = `${includeArchived ? 1 : 0}|${normScope}|${projectFilter}|${q}`;
      if (
        filterMemo.sessionsRef === list
        && filterMemo.sessionsLen === len
        && filterMemo.boundaryKey === boundaryKey
        && filterMemo.filterKey === filterKey
      ) {
        filterMemo.hits += 1;
        return filterMemo.result;
      }
      const filtered = list.filter((s) => {
        if (!s) return false;
        if (!includeArchived && s.archived) return false;
        let cachedMeta = sessionSearchCache ? sessionSearchCache.get(s) : null;
        const rawTitle = String(s.title || s.sessionId || '');
        const rawProj = String(s.project || '');
        if (!cachedMeta || cachedMeta.rawTitle !== rawTitle || cachedMeta.rawProj !== rawProj) {
          const scopeKeysLow = Array.isArray(s.accountScopeKeys) && s.accountScopeKeys.length
            ? s.accountScopeKeys.map((k) => String(k || '').trim().toLowerCase())
            : (s.accountScopeKey ? [String(s.accountScopeKey).trim().toLowerCase()] : []);
          cachedMeta = {
            rawTitle,
            rawProj,
            hayLower: `${rawTitle} ${rawProj} ${s.sessionId || ''}`.toLowerCase(),
            titleOrIdLower: rawTitle.toLowerCase(),
            scopeKeysLow
          };
          if (sessionSearchCache && typeof s === 'object') {
            try { sessionSearchCache.set(s, cachedMeta); } catch { }
          }
        }
        if (normScope !== 'all') {
          if (!cachedMeta.scopeKeysLow.includes(normScope)) return false;
        }
        if (projectFilter !== 'all' && rawProj !== projectFilter) return false;
        if (q && !cachedMeta.titleOrIdLower.includes(q) && !cachedMeta.hayLower.includes(q)) return false;
        return true;
      });
      filterMemo = {
        sessionsRef: list,
        sessionsLen: len,
        boundaryKey,
        filterKey,
        result: filtered,
        hits: filterMemo.hits
      };
      return filtered;
    }

    function getState() {
      return {
        active,
        activeTab,
        lang,
        dateRange,
        accountScope,
        projectFilter,
        includeArchived,
        searchQuery,
        heatmapMetric,
        networkRequestCountOnOpen,
        copy: getInsightsCopy(lang)
      };
    }

    return { openPage, closePage, setFilters, filterSessions, getState };
  }

  function ivFiniteNumOrNull(val) {
    if (val === null || val === undefined || typeof val === 'boolean') return null;
    if (typeof val === 'string' && !val.trim()) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function ivExtractCacheWrite(rec) {
    const raw = rec?.cacheWrite
      ?? rec?.cacheCreation
      ?? rec?.cacheCreationTokens
      ?? rec?.cacheCreationInputTokens
      ?? rec?.cache_creation_input_tokens
      ?? rec?.cache_creation_tokens
      ?? rec?.cacheWriteTokens
      ?? null;
    const n = ivFiniteNumOrNull(raw);
    return n !== null ? Math.max(0, n) : 0;
  }

  function formatCompactCount(val) {
    const n = Number(val || 0);
    if (!Number.isFinite(n) || n <= 0) return '0';
    if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
    return String(Math.round(n));
  }

  function formatDurationCompact(ms) {
    const n = Number(ms || 0);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n < 1000) return `${Math.round(n)}ms`;
    const sec = n / 1000;
    if (sec < 60) return `${sec.toFixed(1)}s`;
    const totalSec = Math.round(sec);
    const mins = Math.floor(totalSec / 60);
    const remSec = totalSec % 60;
    if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remMin = mins % 60;
    return remMin > 0 ? `${hrs}h ${remMin}m` : `${hrs}h`;
  }

  function isoRtlText(text, targetLang) {
    if (typeof text !== 'string' || !text) return text;
    const effLang = targetLang || (typeof globalThis !== 'undefined' ? globalThis.__AG_PANEL_LANG__ : '') || 'en';
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_ISOLATE_RTL_TOKENS__ === 'function') {
      return globalThis.__AG_ISOLATE_RTL_TOKENS__(text, effLang);
    }
    return text;
  }

  function formatUsdShort(usd) {
    const n = Number(usd || 0);
    let out = '$0.00';
    if (Number.isFinite(n) && n > 0) {
      out = n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;
    }
    return isoRtlText(out);
  }

  function formatLocalYmdSafe(d) {
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return '';
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function parseYmdLocal(ymd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
    if (!m) return null;
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  function addDaysLocal(dt, delta) {
    const out = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + delta);
    return out;
  }

  function startOfWeekMonday(dt) {
    const dow = dt.getDay();
    const diff = dow === 0 ? -6 : 1 - dow;
    return addDaysLocal(dt, diff);
  }

  function safeReadClosureTokenData() {
    try {
      if (typeof ANTIGRAVITY_TOKEN_DATA !== 'undefined' && ANTIGRAVITY_TOKEN_DATA && typeof ANTIGRAVITY_TOKEN_DATA === 'object') {
        return ANTIGRAVITY_TOKEN_DATA;
      }
    } catch { }
    try {
      if (typeof window !== 'undefined') {
        if (window.__AGContextMeterTokenData && typeof window.__AGContextMeterTokenData === 'object') return window.__AGContextMeterTokenData;
        if (window.__AGContextMeterHistory && typeof window.__AGContextMeterHistory === 'object') return window.__AGContextMeterHistory;
      }
    } catch { }
    return null;
  }

  function safeReadClosureState() {
    try {
      if (typeof state !== 'undefined' && state && typeof state === 'object') return state;
    } catch { }
    return null;
  }

  function safeReadClosureAccounts() {
    try {
      if (typeof accountsUiState !== 'undefined' && accountsUiState?.overview) {
        const list = Array.isArray(accountsUiState.overview.accounts) ? accountsUiState.overview.accounts : [];
        return { accounts: list, activeAccount: list.find((a) => a && a.isActive) || list[0] || null };
      }
    } catch { }
    try {
      if (typeof window !== 'undefined' && window.__AGContextMeterAccounts) {
        const raw = window.__AGContextMeterAccounts;
        const list = Array.isArray(raw.accounts) ? raw.accounts : (Array.isArray(raw) ? raw : []);
        return { accounts: list, activeAccount: raw.activeAccount || list.find((a) => a && a.isActive) || list[0] || null };
      }
    } catch { }
    return { accounts: [], activeAccount: null };
  }

  function resolveClassicHeatScaleFns(winRef = null, depsRef = null) {
    const pick = (name) => {
      if (depsRef && typeof depsRef[name] === 'function') return depsRef[name];
      try {
        if (name === 'omHmBuildClassicScaleSpec' && typeof omHmBuildClassicScaleSpec === 'function') return omHmBuildClassicScaleSpec;
        if (name === 'omHmLoadHeatThresholdConfig' && typeof omHmLoadHeatThresholdConfig === 'function') return omHmLoadHeatThresholdConfig;
        if (name === 'omHmValidThresholdConfig' && typeof omHmValidThresholdConfig === 'function') return omHmValidThresholdConfig;
      } catch { }
      if (winRef && typeof winRef[name] === 'function') return winRef[name];
      if (rootScope && typeof rootScope[name] === 'function') return rootScope[name];
      if (typeof globalThis !== 'undefined' && typeof globalThis[name] === 'function') return globalThis[name];
      return null;
    };
    return {
      buildScaleSpec: pick('omHmBuildClassicScaleSpec'),
      loadThresholdConfig: pick('omHmLoadHeatThresholdConfig'),
      validThresholdConfig: pick('omHmValidThresholdConfig')
    };
  }

  function normalizeThresholdEventConfig(raw, validFn = null) {
    if (typeof validFn === 'function') return validFn(raw);
    if (!raw || typeof raw !== 'object') return null;
    if (raw.mode !== 'absolute' && raw.mode !== 'quantile') return null;
    const vals = raw.thresholdsM;
    if (!Array.isArray(vals) || vals.length !== 3) return null;
    const nums = vals.map(Number);
    if (!nums.every((m) => Number.isFinite(m) && m > 0)) return null;
    return (nums[0] < nums[1] && nums[1] < nums[2]) ? { mode: raw.mode, thresholdsM: nums } : null;
  }

  function buildUnifiedTokenHeatScaleSpec(dailyMap, todayKey, options = {}) {
    const { winRef = null, depsRef = null, explicitConfig = null } = options || {};
    const { buildScaleSpec, loadThresholdConfig, validThresholdConfig } = resolveClassicHeatScaleFns(winRef, depsRef);
    if (typeof buildScaleSpec !== 'function') return null;
    const positiveVals = [];
    for (const [dk, rec] of Object.entries(dailyMap || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dk) || (todayKey && dk > todayKey)) continue;
      const tok = Number(rec?.total ?? rec?.tokens ?? 0);
      if (Number.isFinite(tok) && tok > 0) positiveVals.push(tok);
    }
    let cfg = null;
    if (explicitConfig && typeof explicitConfig === 'object') {
      cfg = normalizeThresholdEventConfig(explicitConfig, validThresholdConfig);
    }
    if (!cfg && typeof loadThresholdConfig === 'function') {
      try { cfg = loadThresholdConfig(); } catch { }
    }
    try {
      return buildScaleSpec(positiveVals, cfg);
    } catch {
      return null;
    }
  }

  function buildLeftToRightHeatmapModel(dailyMap = {}, opts = {}) {
    const metric = HEATMAP_METRIC_KEYS.includes(opts.metric) ? opts.metric : 'tokens';
    const maxWeeks = Math.max(4, Math.min(52, Number(opts.maxWeeks) || 52));
    const minWeeks = Math.max(4, Math.min(maxWeeks, Number(opts.minWeeks) || 14));
    const todayDt = parseYmdLocal(opts.todayStr) || new Date();
    const todayNorm = new Date(todayDt.getFullYear(), todayDt.getMonth(), todayDt.getDate());
    const todayKey = formatLocalYmdSafe(todayNorm);

    const extractVal = (rec) => {
      if (!rec || typeof rec !== 'object') return 0;
      if (metric === 'sessions') return Number(rec.sessions || 0);
      if (metric === 'requests') return Number(rec.calls ?? rec.steps ?? 0);
      if (metric === 'cost') return Number(rec.costUSD || 0);
      return Number(rec.total ?? rec.tokens ?? 0);
    };

    const validEntries = [];
    for (const [dk, rec] of Object.entries(dailyMap || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dk) || !rec) continue;
      if (metric === 'tokens' && dk > todayKey) continue;
      const val = extractVal(rec);
      validEntries.push({ date: dk, value: val, rec });
    }
    validEntries.sort((a, b) => a.date.localeCompare(b.date));

    const positiveEntries = validEntries.filter((e) => e.value > 0);
    const firstActiveKey = positiveEntries.length ? positiveEntries[0].date : '';
    const firstUse = String(opts.firstUseDate || '');
    const firstUseClean = /^\d{4}-\d{2}-\d{2}$/.test(firstUse)
      && (metric !== 'tokens' || firstUse <= todayKey) ? firstUse : '';
    let earliestKey = firstActiveKey || firstUseClean || todayKey;
    if (firstUseClean && firstActiveKey && firstUseClean < firstActiveKey) {
      const diffDays = Math.round((parseYmdLocal(firstActiveKey) - parseYmdLocal(firstUseClean)) / 86400000);
      if (diffDays >= 0 && diffDays <= 14) earliestKey = firstUseClean;
    }

    const earliestDt = parseYmdLocal(earliestKey) || todayNorm;
    const anchorMonday = startOfWeekMonday(earliestDt);
    const todayMonday = startOfWeekMonday(todayNorm);
    const spanWeeksRaw = Math.floor((todayMonday.getTime() - anchorMonday.getTime()) / (7 * 86400000)) + 1;
    const clampedSpanWeeks = Math.max(1, spanWeeksRaw);

    let windowStartMonday = anchorMonday;
    let colCount = clampedSpanWeeks;
    if (clampedSpanWeeks > maxWeeks) {
      windowStartMonday = addDaysLocal(todayMonday, -(maxWeeks - 1) * 7);
      colCount = maxWeeks;
    } else if (clampedSpanWeeks < minWeeks) {
      colCount = minWeeks;
    }

    const positiveVals = positiveEntries.map((e) => e.value).sort((a, b) => a - b);
    const p95 = positiveVals.length
      ? positiveVals[Math.min(positiveVals.length - 1, Math.floor(positiveVals.length * 0.95))]
      : 0;
    const maxVal = positiveVals.length ? positiveVals[positiveVals.length - 1] : 0;
    const scaleTop = p95 > 0 ? p95 : maxVal;

    const unifiedTokenScaleSpec = (metric === 'tokens' && opts && opts.heatThresholdConfig)
      ? buildUnifiedTokenHeatScaleSpec(dailyMap, todayKey, {
        explicitConfig: opts.heatThresholdConfig,
        depsRef: opts
      })
      : null;

    const toLevel = (v) => {
      if (unifiedTokenScaleSpec) return unifiedTokenScaleSpec.resolveLevel(v);
      if (!(v > 0) || !(scaleTop > 0)) return 0;
      const r = v / scaleTop;
      if (r >= 0.78) return 4;
      if (r >= 0.48) return 3;
      if (r >= 0.22) return 2;
      return 1;
    };

    const columns = [];
    const weeklyBars = [];
    const activeDaySeries = [];
    let runningCum = 0;

    for (let c = 0; c < colCount; c++) {
      const colStartDt = addDaysLocal(windowStartMonday, c * 7);
      const days = [];
      let weekTotal = 0;
      let weekHasPastOrToday = false;
      for (let r = 0; r < 7; r++) {
        const dt = addDaysLocal(colStartDt, r);
        const key = formatLocalYmdSafe(dt);
        const isFuture = dt.getTime() > todayNorm.getTime();
        if (!isFuture) weekHasPastOrToday = true;
        const rec = dailyMap?.[key] || null;
        const value = isFuture ? 0 : extractVal(rec);
        const level = isFuture ? 0 : toLevel(value);
        weekTotal += value;
        if (!isFuture && key >= earliestKey && key <= todayKey) {
          runningCum += value;
          activeDaySeries.push({
            date: key,
            dailyValue: value,
            cumulativeTotal: runningCum
          });
        }
        days.push({
          date: key,
          value,
          level,
          isFuture,
          isToday: key === todayKey,
          isEarliest: key === earliestKey
        });
      }
      columns.push({
        weekIndex: c,
        startDate: days[0].date,
        endDate: days[6].date,
        total: weekTotal,
        isFutureWeek: !weekHasPastOrToday,
        days
      });
      if (weekHasPastOrToday) {
        weeklyBars.push({
          weekIndex: c,
          startDate: days[0].date,
          endDate: days[6].date,
          total: weekTotal
        });
      }
    }

    const maxWeekTotal = Math.max(1, ...weeklyBars.map((w) => w.total));
    for (const wb of weeklyBars) {
      wb.ratio = wb.total > 0 ? Math.max(0.06, wb.total / maxWeekTotal) : 0;
      wb.level = wb.total <= 0 ? 0 : (wb.ratio >= 0.78 ? 4 : (wb.ratio >= 0.48 ? 3 : (wb.ratio >= 0.22 ? 2 : 1)));
    }

    let cumulativePoints = activeDaySeries;
    if (cumulativePoints.length > 42) {
      const sampled = [];
      const step = (cumulativePoints.length - 1) / 41;
      for (let i = 0; i < 42; i++) {
        sampled.push(cumulativePoints[Math.round(i * step)]);
      }
      cumulativePoints = sampled;
    }
    const maxCum = Math.max(1, cumulativePoints.length ? cumulativePoints[cumulativePoints.length - 1].cumulativeTotal : 0);
    cumulativePoints = cumulativePoints.map((pt) => ({
      ...pt,
      ratio: pt.cumulativeTotal > 0 ? Math.max(0.04, pt.cumulativeTotal / maxCum) : 0
    }));

    return {
      direction: 'ltr',
      metric,
      earliestDate: earliestKey,
      windowStartDate: columns[0]?.startDate || earliestKey,
      todayDate: todayKey,
      colCount,
      columns,
      weeklyBars,
      cumulativePoints,
      maxValue: maxVal,
      scaleSpec: unifiedTokenScaleSpec
    };
  }

  function resolveUnifiedLedgerSnapshot(deps = {}, filterState = {}) {
    const nonEmptyObj = (o) => (o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length > 0 ? o : null);
    const nonEmptyArr = (a) => (Array.isArray(a) && a.length > 0 ? a : null);
    const extRaw = (filterState && filterState._preloadedExtRaw && typeof filterState._preloadedExtRaw === 'object')
      ? filterState._preloadedExtRaw
      : ((typeof deps.getInsightsData === 'function' ? deps.getInsightsData(filterState) : null) || {});
    const depsTokenData = deps.tokenData && typeof deps.tokenData === 'object' && Object.keys(deps.tokenData).length ? deps.tokenData : null;
    const closureTokenData = depsTokenData || safeReadClosureTokenData() || {};
    const rawPayload = nonEmptyObj(closureTokenData.rawPayload) || nonEmptyObj(extRaw.rawPayload) || nonEmptyObj(closureTokenData) || {};
    const liveState = deps.liveState || safeReadClosureState() || {};
    const accountInfo = deps.accountState || safeReadClosureAccounts();

    const dateRange = String(filterState.dateRange || 'all');
    const sourceFilter = String(filterState.source || 'all');
    const accountScope = String(filterState.accountScope || 'all');

    const bySource = nonEmptyObj(rawPayload.dailyMapBySource) || nonEmptyObj(closureTokenData.dailyMapBySource) || null;
    const baseDailyMap = (sourceFilter !== 'all' && bySource && nonEmptyObj(bySource[sourceFilter]))
      ? bySource[sourceFilter]
      : (nonEmptyObj(extRaw.dailyMap) || nonEmptyObj(closureTokenData.dailyMap) || nonEmptyObj(rawPayload.dailyMap) || nonEmptyObj(bySource?.all) || {});

    const rawCsi = nonEmptyObj(extRaw.crossSessionInsights)
      || nonEmptyObj(closureTokenData.crossSessionInsights)
      || nonEmptyObj(rawPayload.crossSessionInsights)
      || {};
    const rawDailyInsightsBySource = (rawCsi && rawCsi.dailyInsightsBySource && typeof rawCsi.dailyInsightsBySource === 'object') ? rawCsi.dailyInsightsBySource : null;
    const rawDailyInsights = (sourceFilter !== 'all' && rawDailyInsightsBySource?.[sourceFilter] && typeof rawDailyInsightsBySource[sourceFilter] === 'object')
      ? rawDailyInsightsBySource[sourceFilter]
      : ((rawCsi && rawCsi.dailyInsights && typeof rawCsi.dailyInsights === 'object') ? rawCsi.dailyInsights : {});

    const acctAggAll = (rawCsi && rawCsi.dailyByAccount && typeof rawCsi.dailyByAccount === 'object') ? rawCsi.dailyByAccount : null;
    const acctAggBySource = (rawCsi && rawCsi.dailyByAccountBySource && typeof rawCsi.dailyByAccountBySource === 'object') ? rawCsi.dailyByAccountBySource : null;
    const usageByAccountMap = nonEmptyObj(rawPayload.usageByAccount)
      || nonEmptyObj(closureTokenData.usageByAccount)
      || nonEmptyObj(rawCsi.usageByAccount)
      || null;
    const resolveScopedAccountEntry = (mapObj) => {
      if (!mapObj || typeof mapObj !== 'object' || accountScope === 'all') return null;
      if (Object.prototype.hasOwnProperty.call(mapObj, accountScope)) return mapObj[accountScope];
      const normScope = accountScope.trim().toLowerCase();
      const matchedLowKeys = new Set([normScope]);
      for (const ac of (Array.isArray(accountInfo.accounts) ? accountInfo.accounts : [])) {
        if (!ac || typeof ac !== 'object') continue;
        const emailLow = String(ac.email || '').trim().toLowerCase();
        const sk = String(ac.accountScopeKey || ac.accountId || '').trim();
        if ((emailLow && emailLow === normScope) || (sk && sk.toLowerCase() === normScope)) {
          if (sk && Object.prototype.hasOwnProperty.call(mapObj, sk)) return mapObj[sk];
          if (emailLow && Object.prototype.hasOwnProperty.call(mapObj, emailLow)) return mapObj[emailLow];
          if (sk) matchedLowKeys.add(sk.toLowerCase());
          if (emailLow) matchedLowKeys.add(emailLow);
        }
      }
      for (const k of Object.keys(mapObj)) {
        if (matchedLowKeys.has(String(k || '').trim().toLowerCase())) {
          return mapObj[k];
        }
      }
      return null;
    };
    const scopedUsageEntry = resolveScopedAccountEntry(usageByAccountMap);
    const accountAggSource = (sourceFilter !== 'all' && acctAggBySource && acctAggBySource[sourceFilter]) ? acctAggBySource[sourceFilter] : acctAggAll;
    const accountScopedDailyFromCsi = (accountScope !== 'all' && accountAggSource)
      ? nonEmptyObj(resolveScopedAccountEntry(accountAggSource))
      : null;
    const accountScopedDailyFromUsage = (accountScope !== 'all' && scopedUsageEntry?.dailyMapBySource)
      ? nonEmptyObj(sourceFilter !== 'all' ? scopedUsageEntry.dailyMapBySource[sourceFilter] : scopedUsageEntry.dailyMapBySource.all)
      : null;
    const accountScopedDaily = accountScope !== 'all'
      ? (accountScopedDailyFromCsi || accountScopedDailyFromUsage || ((accountAggSource || usageByAccountMap) ? {} : null))
      : null;
    const accountScopeKeys = (() => {
      const seenLow = new Set();
      const out = [];
      for (const rawK of [
        ...(acctAggAll ? Object.keys(acctAggAll) : []),
        ...(usageByAccountMap ? Object.keys(usageByAccountMap) : [])
      ]) {
        const low = String(rawK || '').trim().toLowerCase();
        if (!low || seenLow.has(low)) continue;
        seenLow.add(low);
        out.push(rawK);
      }
      return out;
    })();
    const globalModelBySource = nonEmptyObj(rawPayload.dailyModelMapBySource)
      || nonEmptyObj(closureTokenData.dailyModelMapBySource)
      || null;
    const effectiveDailyModelMap = (() => {
      if (accountScope !== 'all') {
        if (scopedUsageEntry && scopedUsageEntry.dailyModelMapBySource && typeof scopedUsageEntry.dailyModelMapBySource === 'object') {
          if (sourceFilter !== 'all') return scopedUsageEntry.dailyModelMapBySource[sourceFilter] || {};
          return scopedUsageEntry.dailyModelMapBySource.all || {};
        }
        if (accountScopedDaily || usageByAccountMap) return {};
      }
      if (sourceFilter !== 'all' && globalModelBySource && globalModelBySource[sourceFilter] && typeof globalModelBySource[sourceFilter] === 'object') {
        return globalModelBySource[sourceFilter];
      }
      return nonEmptyObj(rawPayload.dailyModelMapBySource?.all)
        || nonEmptyObj(rawPayload.dailyModelMap)
        || nonEmptyObj(closureTokenData.dailyModelMapBySource?.all)
        || nonEmptyObj(closureTokenData.dailyModelMap)
        || {};
    })();
    const effectiveBaseDaily = accountScopedDaily || baseDailyMap;
    const effectiveInsightDaily = accountScopedDaily || rawDailyInsights;
    const mergedDaily = {};
    const allDateKeys = new Set([
      ...Object.keys(effectiveBaseDaily || {}),
      ...Object.keys(effectiveInsightDaily || {})
    ]);
    for (const dk of allDateKeys) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dk)) continue;
      const dRec = effectiveBaseDaily?.[dk] || null;
      const iRec = effectiveInsightDaily?.[dk] || null;
      const input = Number(dRec?.input ?? iRec?.input ?? 0);
      const cacheWrite = Math.max(ivExtractCacheWrite(dRec), ivExtractCacheWrite(iRec));
      const cache = Number(dRec?.cache ?? iRec?.cache ?? 0);
      const output = Number(dRec?.output ?? iRec?.output ?? 0);
      const total = Math.max(Number(dRec?.total ?? iRec?.tokens ?? 0), input + cacheWrite + cache + output);
      const exactDayCost = Number(iRec?.costUSD ?? dRec?.costUSD ?? 0);
      mergedDaily[dk] = {
        total,
        tokens: total,
        input,
        cacheWrite,
        cache,
        output,
        steps: Number(dRec?.steps ?? iRec?.calls ?? 0),
        calls: Number(iRec?.calls ?? dRec?.steps ?? 0),
        sessions: Number(iRec?.sessions ?? dRec?.sessions ?? 0),
        costUSD: Number.isFinite(exactDayCost) ? exactDayCost : 0
      };
    }

    const todayStr = String(filterState.todayStr || formatLocalYmdSafe(new Date()));
    const todayDt = parseYmdLocal(todayStr) || new Date();
    let customStart = /^\d{4}-\d{2}-\d{2}$/.test(String(filterState.customStart || '')) ? String(filterState.customStart) : '';
    let customEnd = /^\d{4}-\d{2}-\d{2}$/.test(String(filterState.customEnd || '')) ? String(filterState.customEnd) : '';
    if (customStart && customEnd && customStart > customEnd) {
      const swap = customStart;
      customStart = customEnd;
      customEnd = swap;
    }
    const lastWeekBounds = (() => {
      const dowMon0 = (todayDt.getDay() + 6) % 7;
      return {
        start: formatLocalYmdSafe(addDaysLocal(todayDt, -dowMon0 - 7)),
        end: formatLocalYmdSafe(addDaysLocal(todayDt, -dowMon0 - 1))
      };
    })();
    const cutoffStr = dateRange === 'custom'
      ? customStart
      : (dateRange === 'today'
        ? todayStr
        : (dateRange === '7d'
          ? formatLocalYmdSafe(addDaysLocal(todayDt, -6))
          : (dateRange === 'lastWeek'
            ? lastWeekBounds.start
            : (dateRange === '14d'
              ? formatLocalYmdSafe(addDaysLocal(todayDt, -13))
              : (dateRange === '30d' ? formatLocalYmdSafe(addDaysLocal(todayDt, -29)) : '')))));
    const untilStr = dateRange === 'custom'
      ? customEnd
      : (dateRange === 'today'
        ? todayStr
        : (dateRange === 'lastWeek' ? lastWeekBounds.end : ''));

    const filteredDaily = {};
    let totalTokens = 0;
    let totalInput = 0;
    let totalCacheWrite = 0;
    let totalCache = 0;
    let totalOutput = 0;
    let totalCalls = 0;
    let totalCostFromDaily = 0;
    let dailySessionSum = 0;
    let activeDaysCount = 0;

    for (const [dk, rec] of Object.entries(mergedDaily)) {
      if (cutoffStr && dk < cutoffStr) continue;
      if (untilStr && dk > untilStr) continue;
      filteredDaily[dk] = rec;
      if (rec.total > 0) activeDaysCount += 1;
      totalTokens += rec.total;
      totalInput += rec.input;
      totalCacheWrite += rec.cacheWrite || 0;
      totalCache += rec.cache;
      totalOutput += rec.output;
      totalCalls += rec.calls || rec.steps || 0;
      totalCostFromDaily += rec.costUSD || 0;
      dailySessionSum += rec.sessions || 0;
    }

    const recentLogs = Array.isArray(extRaw.recentRequestLogs) && extRaw.recentRequestLogs.length
      ? extRaw.recentRequestLogs
      : (Array.isArray(closureTokenData.recentRequestLogs) && closureTokenData.recentRequestLogs.length
        ? closureTokenData.recentRequestLogs
        : (Array.isArray(rawPayload.recentRequestLogs) ? rawPayload.recentRequestLogs : []));

    let sessions = Array.isArray(extRaw.sessions) && extRaw.sessions.length
      ? extRaw.sessions.slice()
      : (Array.isArray(rawCsi.sessionArchives) ? rawCsi.sessionArchives.slice() : []);

    if (!sessions.length && recentLogs.length) {
      const byCid = new Map();
      for (const log of recentLogs) {
        if (!log) continue;
        const cid = String(log.cascadeId || log.sessionId || 'session');
        const dk = String(log.date || (log.timestamp ? formatLocalYmdSafe(new Date(log.timestamp)) : todayStr));
        let cur = byCid.get(cid);
        if (!cur) {
          cur = {
            cascadeId: cid,
            sessionId: cid,
            title: String(log.title || log.sessionTitle || cid.slice(0, 12)),
            date: dk,
            updatedAt: Number(log.timestamp || 0),
            workspaceTag: String(log.workspaceTag || log.project || ''),
            modelLabel: String(log.modelLabel || log.model || ''),
            totalTokens: 0,
            inputTokens: 0,
            cacheWriteTokens: 0,
            cacheReadTokens: 0,
            outputTokens: 0,
            costUSD: 0,
            callCount: 0,
            source: String(log.source || '').trim().toLowerCase() === 'cli' ? 'cli' : 'desktop'
          };
          byCid.set(cid, cur);
        }
        const inp = Number(log.inputTokens ?? log.input ?? 0);
        const cw = ivExtractCacheWrite(log);
        const cap = Number(log.cacheReadTokens ?? log.cache ?? 0);
        const out = Number(log.outputTokens ?? log.output ?? 0);
        cur.totalTokens += Math.max(Number(log.totalTokens ?? log.total ?? 0), inp + cw + cap + out);
        cur.inputTokens += inp;
        cur.cacheWriteTokens += cw;
        cur.cacheReadTokens += cap;
        cur.outputTokens += out;
        cur.costUSD += Number(log.costUSD || 0);
        cur.callCount += 1;
        if (Number(log.timestamp || 0) >= cur.updatedAt) {
          cur.updatedAt = Number(log.timestamp || 0);
          cur.date = dk;
        }
      }
      sessions = Array.from(byCid.values()).map((s) => {
        const inpTot = s.inputTokens + s.cacheWriteTokens + s.cacheReadTokens;
        return {
          ...s,
          cacheReadPct: inpTot > 0 ? Number(((s.cacheReadTokens / inpTot) * 100).toFixed(1)) : 0
        };
      });
    }

    const normSourceFilter = String(sourceFilter || 'all').trim().toLowerCase();
    const normAccountScope = String(accountScope || 'all').trim().toLowerCase();
    sessions = sessions.map((s) => ({
      ...s,
      sessionId: s.sessionId || s.cascadeId || '',
      cascadeId: s.cascadeId || s.sessionId || '',
      project: s.project || s.workspaceTag || '',
      toolNames: Array.isArray(s.toolNames) ? s.toolNames : [],
      skillNames: Array.isArray(s.skillNames) ? s.skillNames : [],
      commandPrograms: Array.isArray(s.commandPrograms) ? s.commandPrograms : [],
      dayKeys: Array.isArray(s.dayKeys) ? s.dayKeys : []
    })).filter((s) => {
      if (cutoffStr && s.date && s.date < cutoffStr) return false;
      if (untilStr && s.date && s.date > untilStr) return false;
      if (normSourceFilter !== 'all' && s.source && String(s.source).trim().toLowerCase() !== normSourceFilter) return false;
      if (normAccountScope !== 'all') {
        const keys = Array.isArray(s.accountScopeKeys) && s.accountScopeKeys.length
          ? s.accountScopeKeys.map((k) => String(k || '').trim().toLowerCase())
          : (s.accountScopeKey ? [String(s.accountScopeKey).trim().toLowerCase()] : null);
        if (keys && !keys.includes(normAccountScope)) return false;
      }
      return true;
    });

    const rawSum = (extRaw.summary && Object.keys(extRaw.summary).length ? extRaw.summary : null)
      || closureTokenData.summary
      || rawPayload.summary
      || {};
    if (!accountScopedDaily && totalTokens === 0 && Number(rawSum.grandTotalTokens || rawSum.totalTokens || 0) > 0 && dateRange === 'all') {
      totalTokens = Number(rawSum.grandTotalTokens || rawSum.totalTokens || 0);
      totalInput = Number(rawSum.totalInputTokens || 0);
      totalCacheWrite = Number(rawSum.totalCacheCreationTokens ?? rawSum.totalCacheWriteTokens ?? 0);
      totalCache = Number(rawSum.totalCacheTokens || 0);
      totalOutput = Number(rawSum.totalOutputTokens || 0);
    }

    const isSingleAccountView = accountScope !== 'all' && Boolean(accountScopedDaily || usageByAccountMap);
    const costEst = isSingleAccountView
      ? null
      : (closureTokenData.costEstimateBySource?.[sourceFilter]
        || closureTokenData.costEstimate
        || rawPayload.costEstimate
        || null);
    const refCost = isSingleAccountView
      ? null
      : (closureTokenData.referenceCost?.all || rawPayload.referenceCost?.all || null);
    let apiCostUSD = totalCostFromDaily;
    if (!(apiCostUSD > 0) && dateRange === 'all' && !isSingleAccountView) {
      apiCostUSD = Number(costEst?.pricedCostUSD || refCost?.totalCostUSD || rawSum.apiCostUSD || 0);
    } else if (!(apiCostUSD > 0) && sessions.length) {
      apiCostUSD = sessions.reduce((acc, s) => acc + Number(s.costUSD || 0), 0);
    }

    const totalInPlusCache = totalInput + totalCacheWrite + totalCache;
    const cacheHitPct = totalInPlusCache > 0
      ? Number(((totalCache / totalInPlusCache) * 100).toFixed(1))
      : (rawSum.cacheReadStats?.cacheReadPct ?? null);

    const filterRankedByDate = (arr) => (Array.isArray(arr) ? arr : []).map((it) => {
      if (!it) return null;
      let cnt = Number(it.count || 0);
      let sessionCount = Number(it.sessionCount || 0);
      if (cutoffStr && it.byDate && typeof it.byDate === 'object') {
        cnt = Object.entries(it.byDate).reduce((s, [d, v]) => s + ((d >= cutoffStr && (!untilStr || d <= untilStr)) ? Number(v || 0) : 0), 0);
        if (it.sessionCount !== undefined) {
          sessionCount = Number(it.sessionCount || 0);
        }
      }
      return {
        name: String(it.name || it.program || it.command || '--'),
        count: cnt,
        sessionCount,
        pct: Number(it.pct || 0),
        byDate: it.byDate && typeof it.byDate === 'object' ? it.byDate : null
      };
    }).filter((x) => x && x.count > 0).sort((a, b) => b.count - a.count);

    const topTools = filterRankedByDate(rawCsi.topTools || extRaw.topTools);
    const topSkills = filterRankedByDate(rawCsi.topSkills || extRaw.topSkills);
    let topCommands = filterRankedByDate(rawCsi.topCommands || extRaw.topCommands);
    const rawTallyTotals = rawCsi.tallyTotals && typeof rawCsi.tallyTotals === 'object' ? rawCsi.tallyTotals : null;
    const toolCallsTotal = Number(rawTallyTotals?.toolCalls || 0) || topTools.reduce((s, x) => s + x.count, 0) || Number(rawSum.toolCalls || 0);
    const tallyTotals = {
      projects: Number(rawTallyTotals?.projects || 0) || (Array.isArray(rawCsi.topProjects) ? rawCsi.topProjects.length : 0),
      tools: Number(rawTallyTotals?.tools || 0) || topTools.length,
      toolCalls: toolCallsTotal,
      skills: Number(rawTallyTotals?.skills || 0) || topSkills.length,
      skillLoads: Number(rawTallyTotals?.skillLoads || 0) || topSkills.reduce((s, x) => s + x.count, 0),
      commands: Number(rawTallyTotals?.commands || 0) || topCommands.length,
      commandRuns: Number(rawTallyTotals?.commandRuns || 0) || topCommands.reduce((s, x) => s + x.count, 0)
    };

    const extractProjectName = (s) => {
      const direct = String(s?.workspaceTag || s?.project || '').trim();
      if (direct) return direct;
      const rawPath = String(s?.workspacePath || s?.cwd || s?.repoRoot || '').trim();
      if (rawPath) {
        const segs = rawPath.replace(/\\/g, '/').replace(/\/+$/, '').split('/').filter(Boolean);
        if (segs.length) return segs[segs.length - 1];
      }
      return '';
    };
    const projectMap = new Map();
    for (const s of sessions) {
      const pName = extractProjectName(s);
      if (!pName) continue;
      const prev = projectMap.get(pName) || { name: pName, count: 0, tokens: 0 };
      prev.count += 1;
      prev.tokens += Number(s.totalTokens || 0);
      projectMap.set(pName, prev);
    }
    let topProjects = Array.from(projectMap.values())
      .sort((a, b) => (b.tokens - a.tokens) || (b.count - a.count))
      .slice(0, 8);
    if (!topProjects.length) {
      const fallbackProjects = filterRankedByDate(rawCsi.topProjects || extRaw.topProjects);
      topProjects = fallbackProjects.map((it) => ({ ...it, tokens: Number(it.tokens || 0) })).slice(0, 8);
    }
    if (!topCommands.length) {
      const cmdCounts = new Map();
      for (const s of sessions) {
        for (const c of (Array.isArray(s?.commands) ? s.commands : (Array.isArray(s?.commandExecutions) ? s.commandExecutions : []))) {
          const prog = String(c?.program || c?.name || String(c?.command || '').trim().split(/\s+/)[0] || '').trim();
          if (prog) cmdCounts.set(prog, (cmdCounts.get(prog) || 0) + Number(c?.count || 1));
        }
      }
      topCommands = Array.from(cmdCounts.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 8);
    }

    const speedRecords = Array.isArray(extRaw.speedRecords) && extRaw.speedRecords.length
      ? extRaw.speedRecords
      : (Array.isArray(closureTokenData.speedRecords) && closureTokenData.speedRecords.length
        ? closureTokenData.speedRecords
        : (Array.isArray(rawPayload.speedRecords) ? rawPayload.speedRecords : []));
    const speedAggregateBuckets = Array.isArray(extRaw.speedAggregateBuckets) && extRaw.speedAggregateBuckets.length
      ? extRaw.speedAggregateBuckets
      : (Array.isArray(closureTokenData.speedAggregateBuckets) && closureTokenData.speedAggregateBuckets.length
        ? closureTokenData.speedAggregateBuckets
        : (Array.isArray(rawPayload.speedAggregateBuckets) ? rawPayload.speedAggregateBuckets : []));
    const speedMissingCallBuckets = Array.isArray(extRaw.speedMissingCallBuckets) && extRaw.speedMissingCallBuckets.length
      ? extRaw.speedMissingCallBuckets
      : (Array.isArray(closureTokenData.speedMissingCallBuckets) && closureTokenData.speedMissingCallBuckets.length
        ? closureTokenData.speedMissingCallBuckets
        : (Array.isArray(rawPayload.speedMissingCallBuckets) ? rawPayload.speedMissingCallBuckets : []));
    const rawSpeedCalls = Array.isArray(extRaw.samples) && extRaw.samples.length
      ? extRaw.samples
      : (Array.isArray(extRaw.sessionCalls) && extRaw.sessionCalls.length
        ? extRaw.sessionCalls
        : (Array.isArray(closureTokenData.samples) && closureTokenData.samples.length
          ? closureTokenData.samples
          : (Array.isArray(closureTokenData.sessionCalls) && closureTokenData.sessionCalls.length
            ? closureTokenData.sessionCalls
            : (Array.isArray(rawPayload.samples) && rawPayload.samples.length
              ? rawPayload.samples
              : (Array.isArray(rawPayload.sessionCalls) && rawPayload.sessionCalls.length
                ? rawPayload.sessionCalls
                : (Array.isArray(rawPayload.calls) ? rawPayload.calls : []))))));
    let activeTimeMs = 0;
    let durationCount = 0;
    let totalTtftMs = 0;
    let ttftCount = 0;
    let maxLatencyMs = 0;
    let tpsSum = 0;
    let tpsCount = 0;
    let toolExecMsTotal = 0;
    const primarySpeedPool = speedRecords.length ? speedRecords : rawSpeedCalls;
    for (const sr of primarySpeedPool) {
      if (!sr) continue;
      const clean = sanitizeInsightsSpeedRecord(sr);
      if (!clean.disqualified) {
        if (clean.durationMs !== null) {
          activeTimeMs += clean.durationMs;
          durationCount += 1;
          if (clean.durationMs > maxLatencyMs) maxLatencyMs = clean.durationMs;
        }
        if (clean.ttftMs !== null) {
          totalTtftMs += clean.ttftMs;
          ttftCount += 1;
        }
        if (clean.tps !== null) {
          tpsSum += clean.tps;
          tpsCount += 1;
        }
      }
      if (clean.toolDurationMs > 0) toolExecMsTotal += clean.toolDurationMs;
    }
    for (const ab of speedAggregateBuckets) {
      if (!ab || !(ab.count > 0)) continue;
      const abOut = Number(ab.outputTokens);
      if (ab.outputTokens !== undefined && (!Number.isFinite(abOut) || abOut <= 0)) continue;
      const abDurMs = Number(ab.durationSecSum || 0) * 1000;
      const abDurCnt = Number(ab.durationCount || 0);
      const validAbDur = Number.isFinite(abDurMs) && abDurMs > 0 && Number.isFinite(abDurCnt) && abDurCnt > 0;
      if (validAbDur) {
        activeTimeMs += abDurMs;
        durationCount += abDurCnt;
      }
      const abMaxMs = Number(ab.maxDurationSec || 0) * 1000;
      if (Number.isFinite(abMaxMs) && abMaxMs > 0 && abMaxMs > maxLatencyMs) maxLatencyMs = abMaxMs;
      const abTtftMs = Number(ab.ttftSecSum || 0) * 1000;
      const abTtftCnt = Number(ab.ttftCount || 0);
      if (Number.isFinite(abTtftMs) && abTtftMs > 0 && Number.isFinite(abTtftCnt) && abTtftCnt > 0) {
        const avgAbDur = validAbDur ? (abDurMs / abDurCnt) : null;
        const avgAbTtft = abTtftMs / abTtftCnt;
        if (!(avgAbDur !== null && avgAbTtft > avgAbDur * IV_SLEEP_TTFT_RATIO + IV_SLEEP_TTFT_GRACE_MS)) {
          totalTtftMs += abTtftMs;
          ttftCount += abTtftCnt;
        }
      }
      const abTpsSum = Number(ab.tpsSum || 0);
      const abTpsCnt = Number(ab.tpsCount || 0);
      if (Number.isFinite(abTpsSum) && abTpsSum > 0 && Number.isFinite(abTpsCnt) && abTpsCnt > 0 && (abTpsSum / abTpsCnt) <= IV_MAX_PHYSICAL_TPS) {
        tpsSum += abTpsSum;
        tpsCount += abTpsCnt;
      }
    }
    const hasPrimarySpeed = primarySpeedPool.length > 0 || speedAggregateBuckets.length > 0;
    for (const lg of recentLogs) {
      if (!lg) continue;
      const cleanLg = sanitizeInsightsSpeedRecord(lg);
      if (!hasPrimarySpeed && !cleanLg.disqualified) {
        if (cleanLg.durationMs !== null) {
          activeTimeMs += cleanLg.durationMs;
          durationCount += 1;
          if (cleanLg.durationMs > maxLatencyMs) maxLatencyMs = cleanLg.durationMs;
        }
        if (cleanLg.ttftMs !== null) {
          totalTtftMs += cleanLg.ttftMs;
          ttftCount += 1;
        }
        if (cleanLg.tps !== null) {
          tpsSum += cleanLg.tps;
          tpsCount += 1;
        }
      }
      if (cleanLg.toolDurationMs > 0) toolExecMsTotal += cleanLg.toolDurationMs;
    }
    const avgLatencyMs = durationCount > 0 ? activeTimeMs / durationCount : 0;
    const avgTtftMs = ttftCount > 0 ? totalTtftMs / ttftCount : 0;
    const avgTps = tpsCount > 0 ? tpsSum / tpsCount : 0;

    const buildContinuousDays = (startDt, endDt) => {
      const out = [];
      const sNorm = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate());
      const eNorm = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate());
      if (sNorm.getTime() > eNorm.getTime()) return [formatLocalYmdSafe(eNorm)];
      const cur = new Date(sNorm.getTime());
      while (cur.getTime() <= eNorm.getTime()) {
        out.push(formatLocalYmdSafe(cur));
        cur.setDate(cur.getDate() + 1);
      }
      return out;
    };
    const last7Dates = buildContinuousDays(addDaysLocal(todayDt, -6), todayDt);
    const dailySeries7d = last7Dates.map((dk) => ({
      date: dk,
      tokens: Number(mergedDaily[dk]?.total || 0),
      costUSD: Number(mergedDaily[dk]?.costUSD || 0),
      sessions: Number(mergedDaily[dk]?.sessions || 0)
    }));

    const rangeDates = (() => {
      if (dateRange === 'today') return [todayStr];
      if (dateRange === '7d') return last7Dates;
      if (dateRange === 'lastWeek') {
        const sDt = parseYmdLocal(lastWeekBounds.start);
        const eDt = parseYmdLocal(lastWeekBounds.end);
        if (sDt && eDt) return buildContinuousDays(sDt, eDt);
      }
      if (dateRange === '14d') return buildContinuousDays(addDaysLocal(todayDt, -13), todayDt);
      if (dateRange === '30d') return buildContinuousDays(addDaysLocal(todayDt, -29), todayDt);
      if (dateRange === 'custom' && cutoffStr && untilStr) {
        let startDt = parseYmdLocal(cutoffStr);
        let endDt = parseYmdLocal(untilStr);
        if (startDt && endDt) {
          if (startDt.getTime() > endDt.getTime()) {
            const swap = startDt;
            startDt = endDt;
            endDt = swap;
          }
          const days = buildContinuousDays(startDt, endDt);
          return days.length > 366 ? days.slice(-366) : days;
        }
      }
      const allKeysSorted = Object.keys(mergedDaily).filter((dk) => /^\d{4}-\d{2}-\d{2}$/.test(dk) && dk <= todayStr).sort();
      const firstCand = allKeysSorted[0] || String(rawPayload.firstUseDate || closureTokenData.firstUseDate || rawSum.firstUseDate || '');
      let startDt = parseYmdLocal(firstCand) || addDaysLocal(todayDt, -6);
      const min7Start = addDaysLocal(todayDt, -6);
      if (startDt.getTime() > min7Start.getTime()) startDt = min7Start;
      const maxSpanStart = addDaysLocal(todayDt, -89);
      if (startDt.getTime() < maxSpanStart.getTime()) startDt = maxSpanStart;
      return buildContinuousDays(startDt, todayDt);
    })();
    const dailySeriesRange = rangeDates.map((dk) => ({
      date: dk,
      tokens: Number(mergedDaily[dk]?.total || 0),
      costUSD: Number(mergedDaily[dk]?.costUSD || 0),
      sessions: Number(mergedDaily[dk]?.sessions || 0),
      calls: Number(mergedDaily[dk]?.calls || mergedDaily[dk]?.steps || 0)
    }));

    const sessionCount = sessions.length
      || (dateRange === 'all' ? Number(rawSum.totalConversations || 0) : 0)
      || dailySessionSum
      || Number(rawSum.sessionCount || 0);
    const archivedSessionCount = sessions.filter((s) => Boolean(s?.archived || s?.isArchived)).length;
    const pricedSessionCount = sessions.filter((s) => Number(s?.costUSD || 0) > 0 || s?.isPriced).length;
    const cacheMeasuredCount = sessions.filter((s) => Number(s?.cacheReadTokens || 0) > 0 || Number(s?.inputTokens || 0) > 0).length;
    const totalTurnsCount = sessions.reduce((acc, s) => acc + Number(s?.turnCount ?? s?.turns ?? s?.callCount ?? 0), 0) || totalCalls;

    const activeTimeLabel = activeTimeMs > 0
      ? formatDurationCompact(activeTimeMs)
      : (rawSum.activeTimeLabel || (activeDaysCount > 0 ? `${activeDaysCount}d` : '--'));

    const scopedSourceMap = isSingleAccountView
      ? (scopedUsageEntry?.dailyMapBySource || {
        desktop: acctAggBySource?.desktop ? (resolveScopedAccountEntry(acctAggBySource.desktop) || {}) : {},
        cli: acctAggBySource?.cli ? (resolveScopedAccountEntry(acctAggBySource.cli) || {}) : {}
      })
      : bySource;
    const desktopDaily = scopedSourceMap?.desktop || {};
    const cliDaily = scopedSourceMap?.cli || {};
    const desktopTokens = Object.values(desktopDaily).reduce((s, r) => s + Number(r?.total || 0), 0);
    const cliTokens = Object.values(cliDaily).reduce((s, r) => s + Number(r?.total || 0), 0);

    return {
      todayStr,
      dateRange,
      firstUseDate: rawPayload.firstUseDate || closureTokenData.firstUseDate || rawSum.firstUseDate || null,
      allDailyMap: mergedDaily,
      filteredDailyMap: filteredDaily,
      dailyModelMap: effectiveDailyModelMap,
      modelMetaByKey: closureTokenData.modelMetaByKey || rawPayload.modelMetaByKey || {},
      costEstimate: costEst,
      referenceCost: refCost,
      liveLatest: liveState.latest || null,
      account: ((accountScope && accountScope !== 'all' && Array.isArray(accountInfo.accounts))
        ? (accountInfo.accounts.find((a) => a && (
            String(a.accountScopeKey || '').trim().toLowerCase() === normAccountScope
            || String(a.accountId || '').trim().toLowerCase() === normAccountScope
            || String(a.email || '').trim().toLowerCase() === normAccountScope
          )) || accountInfo.activeAccount || null)
        : (accountInfo.activeAccount || null)),
      accounts: accountInfo.accounts || [],
      accountScopeKeys,
      accountScopeApplied: accountScopedDaily ? accountScope : 'all',
      recentRequestLogs: recentLogs,
      billingRows: rawPayload.billingRows || closureTokenData.billingRows || extRaw.billingRows,
      billingRevision:rawPayload.revision||closureTokenData.revision||'',

      speedRecords,
      speedAggregateBuckets,
      speedMissingCallBuckets,
      rawSpeedCalls,
      sessions,
      topTools,
      topSkills,
      topCommands,
      topProjects,
      tallyTotals,
      dailySeries7d,
      dailySeriesRange,
      sourceSplit: { desktopTokens, cliTokens },
      summary: {
        sessionCount,
        archivedSessionCount,
        pricedSessionCount,
        cacheMeasuredCount,
        totalTurnsCount,
        totalTokens,
        inputTokens: totalInput,
        cacheWriteTokens: totalCacheWrite,
        cacheReadTokens: totalCache,
        outputTokens: totalOutput,
        totalCalls,
        activeDaysCount,
        apiCostUSD,
        apiCostLabel: rawSum.apiCostLabel && !(apiCostUSD > 0) ? rawSum.apiCostLabel : formatUsdShort(apiCostUSD),
        cacheHitPct,
        cacheHitLabel: cacheHitPct !== null ? `${cacheHitPct}%` : (rawSum.cacheHitLabel || '--'),
        toolCalls: toolCallsTotal,
        toolExecMsTotal,
        totalTtftMs,
        activeTimeMs,
        activeTimeLabel,
        avgTtftMs,
        avgTps,
        avgLatencyMs,
        maxLatencyMs
      }
    };
  }

  function isUnattributedModelSentinel(raw) {
    const s = String(raw || '').trim().toLowerCase();
    return s === '__unattributed__' || s === 'unattributed';
  }

  function translateModelsUsageText(lang, key, fallbackEn) {
    const norm = resolveLang(lang);
    const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    if (g && typeof g.__AG_T_FOR_LANG__ === 'function') {
      const hit = g.__AG_T_FOR_LANG__(norm, key);
      if (hit && hit !== key) return hit;
    }
    return fallbackEn;
  }

  function resolveProfileModelDisplayLabel(modelKey, modelMetaByKey, lang) {
    const k = String(modelKey || '').trim();
    const meta = modelMetaByKey?.[k];
    const rawId = String(meta?.rawPlaceholderId || (k.startsWith('raw_id__') ? k.slice('raw_id__'.length) : '')).trim();
    if (rawId) {
      const tmpl = translateModelsUsageText(lang, 'modelsUsage.unknownRawId', 'Unknown model ({id})');
      return {
        label: tmpl.replace(/\{id\}/g, rawId),
        isUnattributed: false,
        isUnknownRawId: true,
        rawPlaceholderId: rawId
      };
    }
    const candidate = String(meta?.displayName || meta?.modelLabel || meta?.label || k).trim();
    if (isUnattributedModelSentinel(k) || isUnattributedModelSentinel(candidate)) {
      return {
        label: translateModelsUsageText(lang, 'modelsUsage.unattributed', 'Unattributed'),
        isUnattributed: true
      };
    }
    return { label: candidate || k, isUnattributed: false };
  }

  function getUnattributedModelNoteText(lang) {
    return translateModelsUsageText(
      lang,
      'modelsUsage.unattributedNote',
      '"Unattributed" means local records contain no model metadata and does not prove requests were routed to another model.'
    );
  }

  function computeCacheOverviewMetrics(ledger, opts = {}) {
    const sum = ledger?.summary || {};
    const totalCacheRead = Math.max(0, ivFiniteNumOrNull(sum.cacheReadTokens) ?? 0);
    const totalCacheWrite = Math.max(0, ivFiniteNumOrNull(sum.cacheWriteTokens) ?? 0);
    const totalUncachedInput = Math.max(0, ivFiniteNumOrNull(sum.inputTokens) ?? 0);
    const totalNonCacheReadInput = totalUncachedInput + totalCacheWrite;
    const totalInput = totalCacheRead + totalNonCacheReadInput;
    const globalHitPct = totalInput > 0 ? Number(((totalCacheRead / totalInput) * 100).toFixed(1)) : sum.cacheHitPct;

    let sessionHitPct = null;
    const liveHitNum = ivFiniteNumOrNull(ledger?.liveLatest?.cacheHitPct);
    const firstSessHitNum = Array.isArray(ledger?.sessions) && ledger.sessions.length
      ? ivFiniteNumOrNull(ledger.sessions[0]?.cacheReadPct)
      : null;
    if (liveHitNum !== null) {
      sessionHitPct = Number(liveHitNum.toFixed(1));
    } else if (firstSessHitNum !== null) {
      sessionHitPct = Number(firstSessHitNum.toFixed(1));
    }

    const exactSavedUsd = ivFiniteNumOrNull(ledger?.costEstimate?.cacheSavingsUSD);
    const tier = ledger?.referenceCost?.matchedTier || null;
    const rawInPerM = ivFiniteNumOrNull(tier?.inputPerMillion);
    const inPerM = (rawInPerM !== null && rawInPerM > 0) ? rawInPerM : 1.25;
    const rawCachePerM = ivFiniteNumOrNull(tier?.cacheReadPerMillion);
    const cachePerM = (rawCachePerM !== null && rawCachePerM >= 0) ? rawCachePerM : inPerM * 0.1;
    const savedUsd = (exactSavedUsd !== null && exactSavedUsd > 0)
      ? exactSavedUsd
      : (totalCacheRead > 0 ? Math.max(0, (totalCacheRead / 1e6) * Math.max(0, inPerM - cachePerM)) : 0);

    const byModelMap = new Map();
    const ingestModelRec = (modelKey, inp, cw, cap, out) => {
      const k = String(modelKey || '').trim();
      if (!k) return;
      const resolved = resolveProfileModelDisplayLabel(k, ledger?.modelMetaByKey, opts?.lang);
      const label = resolved.label;
      const cur = byModelMap.get(label) || { model: label, isUnattributed: resolved.isUnattributed, input: 0, cacheWrite: 0, cache: 0, output: 0, total: 0 };
      if (resolved.isUnattributed) cur.isUnattributed = true;
      const nIn = Math.max(0, ivFiniteNumOrNull(inp) ?? 0);
      const nCw = Math.max(0, ivFiniteNumOrNull(cw) ?? 0);
      const nCap = Math.max(0, ivFiniteNumOrNull(cap) ?? 0);
      const nOut = Math.max(0, ivFiniteNumOrNull(out) ?? 0);
      cur.input += nIn;
      cur.cacheWrite += nCw;
      cur.cache += nCap;
      cur.output += nOut;
      cur.total += nIn + nCw + nCap + nOut;
      byModelMap.set(label, cur);
    };

    for (const dayModels of Object.values(ledger?.dailyModelMap || {})) {
      if (!dayModels || typeof dayModels !== 'object') continue;
      for (const [mk, rec] of Object.entries(dayModels)) {
        if (!rec || typeof rec !== 'object') continue;
        ingestModelRec(mk, rec.input, ivExtractCacheWrite(rec), rec.cache, rec.output);
      }
    }
    if (byModelMap.size === 0 && Array.isArray(ledger?.sessions)) {
      for (const s of ledger.sessions) {
        if (!s?.modelLabel) continue;
        ingestModelRec(s.modelLabel, s.inputTokens, ivExtractCacheWrite(s), s.cacheReadTokens, s.outputTokens);
      }
    }

    const byModel = Array.from(byModelMap.values())
      .map((m) => {
        const denom = m.input + m.cacheWrite + m.cache;
        return {
          ...m,
          hitPct: denom > 0 ? Number(((m.cache / denom) * 100).toFixed(1)) : null
        };
      })
      .filter((m) => (m.input + m.cacheWrite + m.cache) > 0)
      .sort((a, b) => (b.cache - a.cache) || (b.total - a.total))
      .slice(0, 6);

    return {
      globalHitPct,
      sessionHitPct,
      totalCacheRead,
      totalCacheWrite,
      totalUncachedInput,
      totalInput,
      cacheSharePct: totalInput > 0 ? Number(((totalCacheRead / totalInput) * 100).toFixed(1)) : 0,
      uncachedSharePct: totalInput > 0 ? Number(((totalNonCacheReadInput / totalInput) * 100).toFixed(1)) : 0,
      savedUsd,
      savedUsdLabel: formatUsdShort(savedUsd),
      byModel
    };
  }

  function computeProfileHomeMetrics(ledger, opts = {}) {
    const allDaily = ledger?.allDailyMap || {};
    const todayStr = String(opts.todayStr || ledger?.todayStr || formatLocalYmdSafe(new Date()));
    const todayDt = parseYmdLocal(todayStr) || new Date();

    const activeDates = Object.entries(allDaily)
      .filter(([dk, r]) => /^\d{4}-\d{2}-\d{2}$/.test(dk) && Number(r?.total || 0) > 0)
      .sort((a, b) => a[0].localeCompare(b[0]));

    let peakTokens = 0;
    let peakDate = '';
    for (const [dk, r] of activeDates) {
      const t = Number(r.total || 0);
      if (t > peakTokens) {
        peakTokens = t;
        peakDate = dk;
      }
    }
    if (peakTokens === 0 && Array.isArray(ledger?.sessions)) {
      for (const s of ledger.sessions) {
        if (Number(s.totalTokens || 0) > peakTokens) {
          peakTokens = Number(s.totalTokens || 0);
          peakDate = s.date || '';
        }
      }
    }

    let longestStreak = 0;
    let runningStreak = 0;
    let prevDt = null;
    for (const [dk] of activeDates) {
      const dt = parseYmdLocal(dk);
      if (!dt) continue;
      if (prevDt) {
        const diff = Math.round((dt.getTime() - prevDt.getTime()) / 86400000);
        runningStreak = diff === 1 ? runningStreak + 1 : 1;
      } else {
        runningStreak = 1;
      }
      if (runningStreak > longestStreak) longestStreak = runningStreak;
      prevDt = dt;
    }

    let currentStreak = 0;
    const activeSet = new Set(activeDates.map(([dk]) => dk));
    const yesterdayStr = formatLocalYmdSafe(addDaysLocal(todayDt, -1));
    let cursorDt = activeSet.has(todayStr) ? todayDt : (activeSet.has(yesterdayStr) ? addDaysLocal(todayDt, -1) : null);
    while (cursorDt) {
      const k = formatLocalYmdSafe(cursorDt);
      if (!activeSet.has(k)) break;
      currentStreak += 1;
      cursorDt = addDaysLocal(cursorDt, -1);
    }

    const longestTaskMs = Number(ledger?.summary?.maxLatencyMs || 0);
    const longestTaskLabel = longestTaskMs > 0 ? formatDurationCompact(longestTaskMs) : '--';

    const modelTotals = new Map();
    for (const dayModels of Object.values(ledger?.dailyModelMap || {})) {
      if (!dayModels || typeof dayModels !== 'object') continue;
      for (const [mk, rec] of Object.entries(dayModels)) {
        const resolved = resolveProfileModelDisplayLabel(mk, ledger?.modelMetaByKey, opts?.lang);
        const label = resolved.label;
        const val = Number(rec?.total || 0) || (Number(rec?.input || 0) + ivExtractCacheWrite(rec) + Number(rec?.cache || 0) + Number(rec?.output || 0));
        if (val > 0) modelTotals.set(label, (modelTotals.get(label) || 0) + val);
      }
    }
    if (modelTotals.size === 0 && Array.isArray(ledger?.sessions)) {
      for (const s of ledger.sessions) {
        if (s?.modelLabel && Number(s.totalTokens || 0) > 0) {
          const resolved = resolveProfileModelDisplayLabel(s.modelLabel, ledger?.modelMetaByKey, opts?.lang);
          modelTotals.set(resolved.label, (modelTotals.get(resolved.label) || 0) + Number(s.totalTokens || 0));
        }
      }
    }
    const sortedModels = Array.from(modelTotals.entries()).sort((a, b) => b[1] - a[1]);
    const grandModelTok = sortedModels.reduce((s, [, v]) => s + v, 0);
    const topModel = sortedModels.length
      ? {
        name: sortedModels[0][0],
        tokens: sortedModels[0][1],
        sharePct: grandModelTok > 0 ? Number(((sortedModels[0][1] / grandModelTok) * 100).toFixed(1)) : 0
      }
      : null;

    const effortCounts = new Map();
    for (const lg of (ledger?.recentRequestLogs || [])) {
      const eff = String(lg?.reasoningEffort || lg?.thinkingEffort || lg?.effort || '').trim();
      if (eff) effortCounts.set(eff, (effortCounts.get(eff) || 0) + 1);
    }
    const totalEffort = Array.from(effortCounts.values()).reduce((s, v) => s + v, 0);
    const effortMix = Array.from(effortCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, v]) => `${k} ${Math.round((v / totalEffort) * 100)}%`)
      .join(' · ');

    const skills = Array.isArray(ledger?.topSkills) ? ledger.topSkills : [];
    const exploredSkillsCount = skills.length;
    const totalSkillUses = skills.reduce((s, x) => s + Number(x.count || 0), 0);
    const totalToolCalls = Number(ledger?.summary?.toolCalls || 0);

    const cacheOverview = computeCacheOverviewMetrics(ledger, opts);
    const dTok = Number(ledger?.sourceSplit?.desktopTokens || 0);
    const cTok = Number(ledger?.sourceSplit?.cliTokens || 0);
    const srcTot = dTok + cTok;

    return {
      totalTokens: Number(ledger?.summary?.totalTokens || 0),
      peakTokens,
      peakDate,
      longestTaskMs,
      longestTaskLabel,
      longestStreakDays: longestStreak,
      currentStreakDays: currentStreak,
      activeDaysCount: activeDates.length,
      sessionCount: Number(ledger?.summary?.sessionCount || 0),
      topModel,
      effortMix,
      exploredSkillsCount,
      totalSkillUses,
      totalToolCalls,
      desktopSharePct: srcTot > 0 ? Number(((dTok / srcTot) * 100).toFixed(1)) : null,
      cliSharePct: srcTot > 0 ? Number(((cTok / srcTot) * 100).toFixed(1)) : null,
      cacheOverview
    };
  }

  function findMainContentHost(doc, sidebarContainer) {
    if (!doc) return null;
    const isExcluded = (node) => !node || node === sidebarContainer || node.contains?.(sidebarContainer) || sidebarContainer?.contains?.(node) || node.id === INSIGHTS_FULLPAGE_ID || node.id === PROFILE_HOME_PAGE_ID;
    const containsAuxSidebar = (node) => Boolean(node && typeof node.querySelector === 'function' && node.querySelector('[data-side-panel-open], [data-side-panel-focus-scope]'));
    if (typeof doc.querySelector === 'function') {
      const convView = doc.querySelector('[data-testid="conversation-view"]');
      if (convView && !isExcluded(convView)) {
        let col = convView.parentElement;
        while (col && col !== doc.body && containsAuxSidebar(col)) {
          col = null;
          break;
        }
        if (col && col !== doc.body && !isExcluded(col) && !containsAuxSidebar(col)) {
          return col;
        }
      }
      const explicitSlot = doc.querySelector('.left-session-slot, #left-session-slot');
      if (explicitSlot && !isExcluded(explicitSlot) && !containsAuxSidebar(explicitSlot)) {
        return explicitSlot;
      }
    }
    const isLikelyMainHost = (ch) => {
      if (!ch || isExcluded(ch)) return false;
      const tag = String(ch.tagName || '').toUpperCase();
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'ASIDE' || tag === 'NAV' || tag === 'HEADER') return false;
      const tid = String(ch.getAttribute?.('data-testid') || '').toLowerCase();
      const cls = String(ch.className || '');
      if (tid.includes('title-menu-bar') || tid.includes('sidebar') || /\bbg-sidebar\b/.test(cls)) return false;
      if (ch.getAttribute?.('data-side-panel-open') != null || ch.getAttribute?.('data-side-panel-focus-scope') != null) return false;
      const rect = typeof ch.getBoundingClientRect === 'function' ? ch.getBoundingClientRect() : null;
      if (rect && ((rect.width > 0 && rect.width < 260) || (rect.width === 0 && rect.height > 100))) return false;
      return tag === 'MAIN'
        || tid.includes('main')
        || tid.includes('conversation')
        || /\bflex-1\b|\bflex-grow\b/.test(cls)
        || Boolean(ch.querySelector?.('main, [data-testid="main-content"], [data-testid="conversation-view"], .surface-composer, [contenteditable="true"]'));
    };
    const refineMainHostExcludingAux = (cand) => {
      if (!cand || !containsAuxSidebar(cand)) return cand;
      for (const child of Array.from(cand.children || [])) {
        if (!child || isExcluded(child) || containsAuxSidebar(child)) continue;
        if (child.getAttribute?.('data-side-panel-open') != null || child.getAttribute?.('data-side-panel-focus-scope') != null) continue;
        if (child.querySelector?.('[data-testid="conversation-view"], .surface-composer, [contenteditable="true"]') || /\bleft-session-slot\b/.test(String(child.className || ''))) {
          return child;
        }
      }
      return cand;
    };
    if (sidebarContainer) {
      let cur = sidebarContainer;
      let hop = 0;
      while (cur && cur.parentElement && cur.parentElement !== doc.body && hop < 8) {
        const siblings = Array.from(cur.parentElement.children || []).filter((ch) => (
          ch && ch !== cur && !isExcluded(ch) && ch.tagName !== 'SCRIPT' && ch.tagName !== 'STYLE'
        ));
        const mainCandidate = siblings.find(isLikelyMainHost) || null;
        if (mainCandidate) return refineMainHostExcludingAux(mainCandidate);
        cur = cur.parentElement;
        hop += 1;
      }
      if (doc.body && cur && cur.parentElement === doc.body) {
        const bodySiblings = Array.from(doc.body.children || []).filter((ch) => ch && ch !== cur && !isExcluded(ch));
        const bodyMain = bodySiblings.find(isLikelyMainHost) || null;
        if (bodyMain) return refineMainHostExcludingAux(bodyMain);
      }
    }
    if (typeof doc.querySelector === 'function') {
      const explicit = doc.querySelector('main, [data-testid="main-content"], [data-testid="conversation-view"]');
      if (explicit && !isExcluded(explicit)) return refineMainHostExcludingAux(explicit);
    }
    return doc.body || null;
  }

  function computeMainContentRect(doc, win, sidebarContainer) {
    const safeRect = (el) => {
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      try {
        const r = el.getBoundingClientRect();
        if (!r || !Number.isFinite(r.left) || !Number.isFinite(r.top)) return null;
        return r;
      } catch {
        return null;
      }
    };

    const vw = Math.max(0, Math.round(Number(win?.innerWidth || doc?.documentElement?.clientWidth || 0) || 0));
    const vh = Math.max(0, Math.round(Number(win?.innerHeight || doc?.documentElement?.clientHeight || 0) || 0));

    let titleBarBottom = 0;
    let titleBarEl = null;
    if (doc && typeof doc.querySelector === 'function') {
      const titleCandidates = [];
      const menuBar = doc.querySelector('[data-testid="title-menu-bar"]');
      if (menuBar) {
        titleCandidates.push(menuBar);
        const topRow = menuBar.closest?.('.agy-shell > div') || menuBar.parentElement;
        if (topRow && topRow !== doc.body && topRow !== doc.documentElement) {
          titleCandidates.push(topRow);
        }
      }
      const shellFirstRow = doc.querySelector('.agy-shell > div.shrink-0');
      if (shellFirstRow) titleCandidates.push(shellFirstRow);
      const customWinCtrls = doc.querySelector('[data-testid="window-controls"], [data-testid*="window-control"], [class*="window-controls"]');
      if (customWinCtrls) titleCandidates.push(customWinCtrls);

      for (const cand of titleCandidates) {
        const r = safeRect(cand);
        if (!r || r.width < 60 || r.height < 18 || r.height > 72) continue;
        if (r.top <= 4 && r.bottom > titleBarBottom) {
          titleBarBottom = Math.round(r.bottom);
          titleBarEl = cand;
        }
      }
    }

    let contentHost = null;
    let source = 'fallback';
    if (doc && typeof doc.querySelector === 'function') {
      const sheet = doc.querySelector('.agy-sheet');
      const sheetRect = safeRect(sheet);
      if (sheet && sheetRect && sheetRect.width >= 160 && sheetRect.height >= 120) {
        contentHost = sheet;
        source = 'agy-sheet';
      }
      if (!contentHost) {
        const auxSplit = doc.querySelector('[data-testid="aux-pane-split"]');
        const auxRect = safeRect(auxSplit);
        if (auxSplit && auxRect && auxRect.width >= 160 && auxRect.height >= 120) {
          contentHost = auxSplit;
          source = 'aux-pane-split';
        }
      }
      if (!contentHost) {
        const sbSplit = doc.querySelector('[data-testid="sidebar-split"]');
        if (sbSplit && sbSplit.children && sbSplit.children.length >= 2) {
          for (let i = sbSplit.children.length - 1; i >= 0; i -= 1) {
            const ch = sbSplit.children[i];
            if (!ch || ch === sidebarContainer || ch.contains?.(sidebarContainer)) continue;
            const r = safeRect(ch);
            if (r && r.width >= 160 && r.height >= 120) {
              contentHost = ch;
              source = 'sidebar-split-pane';
              break;
            }
          }
        }
      }
      if (!contentHost) {
        const wsRow = doc.querySelector('.workspace-row');
        const wsRect = safeRect(wsRow);
        if (wsRow && wsRect && wsRect.width >= 160 && wsRect.height >= 120) {
          contentHost = wsRow;
          source = 'workspace-row';
        }
      }
    }

    let left = 0;
    let top = titleBarBottom;
    let right = vw;
    let bottom = vh;
    let sidebarCollapsed = false;

    if (contentHost) {
      const cr = safeRect(contentHost);
      left = Math.max(0, Math.round(cr.left));
      top = Math.max(titleBarBottom, Math.round(cr.top));
      right = vw > 0 ? vw : Math.round(cr.right);
      bottom = vh > 0 ? vh : Math.round(cr.bottom);
      sidebarCollapsed = left < 80;
    } else {
      const sbNode = sidebarContainer || doc?.querySelector?.('aside, [data-testid="left-sidebar"], .bg-sidebar') || null;
      const sbRect = safeRect(sbNode);
      const rawLeft = Math.max(0, Math.round(Number(sbRect?.right) || 0));
      sidebarCollapsed = rawLeft < 80 || (vw > 0 && rawLeft >= vw - 160);
      left = sidebarCollapsed ? 0 : rawLeft;
      const fallbackHost = findMainContentHost(doc, sidebarContainer);
      const fbRect = (fallbackHost && fallbackHost !== doc?.body && fallbackHost !== doc?.documentElement)
        ? safeRect(fallbackHost)
        : null;
      top = Math.max(titleBarBottom, fbRect && fbRect.top > 0 && fbRect.top <= 80 ? Math.round(fbRect.top) : 0);
      right = vw > 0 ? vw : Math.max(left, Math.round(Number(fbRect?.right) || 0));
      bottom = vh > 0 ? vh : Math.max(top, Math.round(Number(fbRect?.bottom) || 0));
      contentHost = fallbackHost || doc?.body || null;
    }

    const width = Math.max(0, right - left);
    const height = Math.max(0, bottom - top);

    let hasNativeSidebarToggle = false;
    let floatInsetTop = 0;
    let floatInsetLeft = 0;
    if (sidebarCollapsed && doc && typeof doc.querySelector === 'function') {
      const toggleBtn = findPrimaryLeftSidebarToggleInHost(doc);
      const floatHost = resolveLeftFloatHostForToggle(toggleBtn, doc);
      const lfRect = safeRect(floatHost);
      if (lfRect && lfRect.width > 16 && lfRect.height > 16 && lfRect.right > left && lfRect.top >= top - 4 && lfRect.top < top + 64) {
        hasNativeSidebarToggle = Boolean(toggleBtn || floatHost);
        floatInsetTop = Math.max(0, Math.min(56, Math.round(lfRect.bottom - top)));
        floatInsetLeft = Math.max(0, Math.round(lfRect.right - left));
      }
    }

    let windowControlsInsetTop = 0;
    if (doc && typeof doc.querySelectorAll === 'function') {
      try {
        const winCtrlNodes = Array.from(doc.querySelectorAll('[data-testid="custom-window-controls"], [data-testid="window-controls-reserve"], [data-testid*="window-control"], [class*="window-controls"], button[aria-label="Close"], button[aria-label="关闭"]') || []);
        for (const wc of winCtrlNodes) {
          if (!wc || wc.hidden || wc.style?.display === 'none') continue;
          if (wc.closest?.(`#${INSIGHTS_FULLPAGE_ID}, #${PROFILE_HOME_PAGE_ID}, #${COMMUNITY_FULLPAGE_ID}`)) continue;
          const r = safeRect(wc);
          if (!r || r.width <= 0 || r.height <= 0 || r.height > 72) continue;
          if (vw > 0 && r.right < vw - 220) continue;
          if (r.top <= top + 12 && r.bottom > top) {
            windowControlsInsetTop = Math.max(windowControlsInsetTop, Math.min(64, Math.round(r.bottom - top)));
          }
        }
      } catch { }
    }

    return {
      left,
      top,
      right,
      bottom,
      width,
      height,
      titleBarBottom,
      titleBarEl,
      sidebarCollapsed,
      hasNativeSidebarToggle,
      floatInsetTop,
      floatInsetLeft,
      windowControlsInsetTop,
      hostEl: contentHost,
      source
    };
  }

  function syncStandaloneTitlebarMask(doc, win, opts = {}) {
    if (!doc) return { active: false, visible: false, maskEl: null };
    const safeRect = (el) => {
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      try {
        const r = el.getBoundingClientRect();
        if (!r || !Number.isFinite(r.left) || !Number.isFinite(r.top)) return null;
        return r;
      } catch {
        return null;
      }
    };
    const isNodeVisibleById = (id) => {
      const n = doc.getElementById?.(id);
      return Boolean(n && n.isConnected !== false && !n.hidden && n.style?.display !== 'none');
    };
    const active = typeof opts.active === 'boolean'
      ? opts.active
      : Boolean(
        isNodeVisibleById(INSIGHTS_FULLPAGE_ID)
        || isNodeVisibleById(PROFILE_HOME_PAGE_ID)
        || isNodeVisibleById(COMMUNITY_FULLPAGE_ID)
      );

    const hideMaskEl = (elNode) => {
      if (!elNode) return;
      elNode.hidden = true;
      if (elNode.style) {
        elNode.style.setProperty('display', 'none', 'important');
        elNode.style.setProperty('width', '0px', 'important');
        elNode.style.setProperty('height', '0px', 'important');
        elNode.style.setProperty('background', 'transparent', 'important');
        elNode.style.setProperty('background-color', 'transparent', 'important');
        elNode.style.setProperty('border-bottom', 'none', 'important');
        elNode.style.setProperty('box-shadow', 'none', 'important');
        elNode.style.setProperty('pointer-events', 'none', 'important');
      }
    };

    const existing = doc.getElementById?.(STANDALONE_TITLEBAR_MASK_ID) || null;
    if (!active) {
      hideMaskEl(existing);
      return { active: false, visible: false, maskEl: existing };
    }

    ensureSidebarInsightsHostStyle(doc);
    const sidebarContainer = opts.sidebarContainer
      || doc.querySelector?.('aside, [data-testid="left-sidebar"], .bg-sidebar')
      || null;
    const rect = computeMainContentRect(doc, win, sidebarContainer);
    const titleBarBottom = Math.max(0, Math.round(Number(rect?.titleBarBottom || 0)));
    if (!(titleBarBottom > 0)) {
      hideMaskEl(existing);
      return { active: true, visible: false, titleBarBottom: 0, maskEl: existing };
    }

    const navRef = win?.navigator || (typeof navigator !== 'undefined' ? navigator : null);
    const isMacPlatform = /Mac|Darwin/i.test(String(navRef?.platform || navRef?.userAgent || ''));
    const vw = Math.max(0, Math.round(Number(win?.innerWidth || doc?.documentElement?.clientWidth || 0) || 0));
    const sbRect = safeRect(sidebarContainer);
    const sidebarRight = (sbRect && sbRect.width >= 80 && sbRect.right > 0 && (vw === 0 || sbRect.right < vw - 160))
      ? Math.round(sbRect.right)
      : Math.max(0, Math.round(Number(rect?.left || 0)));

    let maxLeftToolRight = 0;
    const isExpandedSidebar = sidebarRight >= 120;
    const leftClusterLimitX = vw > 0
      ? Math.min(Math.round(vw * 0.45), isExpandedSidebar ? sidebarRight + 64 : 320)
      : (isExpandedSidebar ? sidebarRight + 64 : 320);
    const isExcludedFromLeftTools = (node) => {
      if (!node || typeof node.closest !== 'function') return false;
      if (node.id === STANDALONE_TITLEBAR_MASK_ID) return true;
      return Boolean(node.closest(
        '[class*="@container/titlebar"], [data-testid="pane-titlebar-toolbar"], '
        + '[data-testid="toggle-aux-sidebar"], [data-testid="toggle-overview-panel"], '
        + '[data-testid="open-editor-empty"], [data-testid="titlebar-more-actions"], '
        + '[data-testid="custom-window-controls"], [data-testid="window-controls-reserve"], '
        + '[data-testid*="window-control"], [class*="window-controls"], '
        + '#ag-om-main-capsule-host, #ag-classic-topbar-strip-host, #ag-topbar-ws-controls, #ag-om-session-tabs'
      ));
    };
    const isExplicitGlobalLeftTool = (node) => {
      if (!node) return false;
      if (node.id === 'ag-theme-tri-switch-host') return true;
      if (
        node.classList?.contains?.('absolute')
        && node.classList?.contains?.('left-0')
        && node.classList?.contains?.('top-0')
        && node.parentElement?.classList?.contains?.('agy-inset-shell')
      ) {
        return true;
      }
      if (typeof node.closest === 'function' && node.closest('.agy-inset-shell > div.absolute.left-0.top-0')) {
        return true;
      }
      const tid = String(node.getAttribute?.('data-testid') || '').toLowerCase();
      if (
        tid === 'sidebar-toggle'
        || tid === 'title-menu-bar-item'
        || /nav-back|nav-forward|history-back|history-forward|global-search|command-palette|menu-button|app-menu/.test(tid)
      ) {
        return true;
      }
      const aria = String(node.getAttribute?.('aria-label') || node.getAttribute?.('title') || '').trim();
      return /^(back|forward|search|menu|toggle sidebar|后退|前进|返回|搜索|全局搜索|菜单|切换侧边栏|切换侧面板)/i.test(aria);
    };
    const leftToolSelectors = [
      '#ag-theme-tri-switch-host',
      '.agy-inset-shell > div.absolute.left-0.top-0',
      '.agy-inset-shell > div.absolute.left-0.top-0 button',
      '.agy-inset-shell > div.absolute.left-0.top-0 [role="button"]',
      '[data-testid="title-menu-bar"] button',
      '[data-testid="title-menu-bar"] [role="button"]',
      '[data-testid="title-menu-bar"] [data-testid="title-menu-bar-item"]',
      '[data-testid="sidebar-toggle"]',
      '[data-testid*="nav-back"]',
      '[data-testid*="nav-forward"]',
      '[data-testid*="history-back"]',
      '[data-testid*="history-forward"]',
      '[data-testid*="global-search"]',
      '[data-testid*="command-palette"]',
      '[data-testid*="menu-button"]',
      '[data-testid*="app-menu"]',
      'button[aria-label*="Back" i]',
      'button[aria-label*="Forward" i]',
      'button[aria-label*="后退"]',
      'button[aria-label*="前进"]',
      'button[aria-label*="返回"]',
      'button[aria-label*="Search" i]',
      'button[aria-label*="搜索"]'
    ];
    let leftCandidates = [];
    try {
      if (typeof doc.querySelectorAll === 'function') {
        leftCandidates = Array.from(doc.querySelectorAll(leftToolSelectors.join(',')) || []);
      }
    } catch {
      leftCandidates = [];
    }
    for (const cand of leftCandidates) {
      if (!cand || cand.hidden || cand.style?.display === 'none' || cand.style?.visibility === 'hidden') continue;
      if (isExcludedFromLeftTools(cand)) continue;
      const r = safeRect(cand);
      if (!r || r.width <= 0 || r.height <= 0) continue;
      if (r.top < -2 || r.top > titleBarBottom || r.bottom > titleBarBottom + 8) continue;
      const isTriSwitch = cand.id === 'ag-theme-tri-switch-host';
      if (!isTriSwitch && r.width > 240) continue;
      if (vw > 0 && r.right >= vw - 140) continue;
      if (!isTriSwitch) {
        const genericLimitX = isExpandedSidebar ? sidebarRight + 24 : 280;
        if (!isExplicitGlobalLeftTool(cand) && r.left >= genericLimitX) continue;
        if (r.left > leftClusterLimitX) continue;
      } else if (vw > 0 && r.left > Math.round(vw * 0.55)) {
        continue;
      }
      maxLeftToolRight = Math.max(maxLeftToolRight, Math.round(r.right) + 8);
    }
    const floatInsetRight = Math.max(0, Math.round(Number(rect?.floatInsetLeft || 0)));
    const macTrafficLightFloor = isMacPlatform ? 78 : 0;
    const maskLeft = Math.max(sidebarRight, maxLeftToolRight, floatInsetRight > 0 ? floatInsetRight + 8 : 0, macTrafficLightFloor);

    let winControlsReserveRight = 0;
    let minWinCtrlLeft = Number.POSITIVE_INFINITY;
    const winCtrlSelectors = [
      '[data-testid="custom-window-controls"]',
      '[data-testid="window-controls-reserve"]',
      '[data-testid*="window-control"]',
      '[class*="window-controls"]'
    ];
    let winCtrlNodes = [];
    try {
      if (typeof doc.querySelectorAll === 'function') {
        winCtrlNodes = Array.from(doc.querySelectorAll(winCtrlSelectors.join(',')) || []);
      }
    } catch {
      winCtrlNodes = [];
    }
    for (const node of winCtrlNodes) {
      if (!node || node.hidden || node.style?.display === 'none') continue;
      const r = safeRect(node);
      if (!r || r.width <= 0 || r.height <= 0) continue;
      if (r.top > 12 || r.bottom > titleBarBottom + 8) continue;
      if (vw > 0) {
        if (r.right < vw - 180) continue;
        if (r.left < minWinCtrlLeft) minWinCtrlLeft = r.left;
      } else {
        winControlsReserveRight = Math.max(winControlsReserveRight, Math.round(r.width));
      }
    }
    if (!Number.isFinite(minWinCtrlLeft) && vw > 0 && typeof doc.querySelectorAll === 'function') {
      try {
        const topBtns = Array.from(doc.querySelectorAll('button, [role="button"]') || []);
        for (const btn of topBtns) {
          if (!btn || btn.hidden || btn.style?.display === 'none') continue;
          if (btn.closest?.('[data-testid="pane-titlebar-toolbar"], [class*="@container/titlebar"], [data-testid="toggle-aux-sidebar"], [data-testid="toggle-overview-panel"], [data-testid="open-editor-empty"], [data-testid="titlebar-more-actions"]')) continue;
          try {
            if (typeof win?.getComputedStyle === 'function' && win.getComputedStyle(btn)?.display === 'none') continue;
          } catch { }
          const r = safeRect(btn);
          if (!r || r.width <= 0 || r.height <= 0) continue;
          if (r.top > 12 || r.bottom > titleBarBottom + 8) continue;
          if (r.right >= vw - 180 && r.left >= vw - 220) {
            if (r.left < minWinCtrlLeft) minWinCtrlLeft = r.left;
          }
        }
      } catch { }
    }
    if (vw > 0 && Number.isFinite(minWinCtrlLeft)) {
      winControlsReserveRight = Math.max(0, Math.round(vw - minWinCtrlLeft));
    }
    if (!(winControlsReserveRight > 0)) {
      winControlsReserveRight = isMacPlatform ? 0 : 140;
    }

    if (vw > 0 && maskLeft + winControlsReserveRight >= vw) {
      hideMaskEl(existing);
      return {
        active: true,
        visible: false,
        left: maskLeft,
        right: winControlsReserveRight,
        height: titleBarBottom,
        maskEl: existing
      };
    }

    const isTransparentColor = (raw) => {
      const s = String(raw || '').trim().toLowerCase();
      if (!s || s === 'transparent') return true;
      const rgbaMatch = s.match(/^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([0-9.]+)\s*\)$/);
      return Boolean(rgbaMatch && Number(rgbaMatch[1]) <= 0.01);
    };
    const isLightNow = (() => {
      const meter = doc.getElementById?.('ag-context-meter');
      const tone = meter?.getAttribute?.('data-panel-tone') || meter?.getAttribute?.('data-theme') || '';
      if (tone === 'light' || tone === 'dark') return tone === 'light';
      const attr = String(doc.documentElement?.getAttribute?.('data-theme') || doc.body?.getAttribute?.('data-theme') || '').toLowerCase();
      if (attr === 'light' || attr === 'dark') return attr === 'light';
      const cls = `${doc.documentElement?.className || ''} ${doc.body?.className || ''}`.toLowerCase();
      if (/(^|\s)(light|theme-light|vscode-light)(\s|$)/.test(cls)) return true;
      if (/(^|\s)(dark|theme-dark|vscode-dark)(\s|$)/.test(cls)) return false;
      return false;
    })();
    let maskBg = isLightNow ? '#ffffff' : '#18181b';
    let borderBottomCss = '';
    try {
      const meterForSig = doc.getElementById?.('ag-context-meter');
      const titlebarThemeSig = [
        isLightNow ? '1' : '0',
        meterForSig?.getAttribute?.('data-panel-tone') || '',
        meterForSig?.getAttribute?.('data-theme') || '',
        meterForSig?.style?.getPropertyValue?.('--ag-host-bg') || '',
        doc.documentElement?.getAttribute?.('data-theme') || '',
        doc.documentElement?.className || '',
        doc.documentElement?.style?.getPropertyValue?.('--ag-host-bg') || '',
        doc.body?.getAttribute?.('data-theme') || '',
        doc.body?.className || ''
      ].join('|');
      const nowSampleTs = Date.now();
      const cachedMaskStyle = doc.__agTitlebarMaskStyleCache;
      if (
        cachedMaskStyle
        && cachedMaskStyle.sig === titlebarThemeSig
        && (nowSampleTs - cachedMaskStyle.ts) < SIDEBAR_NAV_STYLE_TTL_MS
      ) {
        maskBg = cachedMaskStyle.maskBg;
        borderBottomCss = cachedMaskStyle.borderBottomCss;
      } else {
        const bgProbe = [
          rect?.titleBarEl,
          doc.querySelector?.('[data-testid="title-menu-bar"]'),
          doc.querySelector?.('.agy-shell > div.shrink-0'),
          doc.querySelector?.('.agy-shell'),
          doc.body,
          doc.documentElement
        ].filter(Boolean);
        if (typeof win?.getComputedStyle === 'function') {
          for (const node of bgProbe) {
            const cs = win.getComputedStyle(node);
            if (!borderBottomCss && cs?.borderBottomWidth && cs.borderBottomWidth !== '0px' && cs.borderBottomStyle && cs.borderBottomStyle !== 'none' && !isTransparentColor(cs.borderBottomColor)) {
              borderBottomCss = `${cs.borderBottomWidth} ${cs.borderBottomStyle} ${cs.borderBottomColor}`;
            }
            if (cs?.backgroundColor && !isTransparentColor(cs.backgroundColor)) {
              maskBg = cs.backgroundColor;
              break;
            }
          }
        }
        try {
          doc.__agTitlebarMaskStyleCache = { sig: titlebarThemeSig, ts: nowSampleTs, maskBg, borderBottomCss };
        } catch { }
      }
    } catch { }

    if (doc.documentElement?.classList?.contains?.('ag-dynbg-active')) {
      maskBg = 'transparent';
      borderBottomCss = '';
    }

    let maskEl = existing;
    const mountHost = doc.body || doc.documentElement;
    if (!maskEl && mountHost && typeof doc.createElement === 'function') {
      maskEl = doc.createElement('div');
      maskEl.id = STANDALONE_TITLEBAR_MASK_ID;
      maskEl.setAttribute('data-ag-standalone-titlebar-mask', 'true');
      maskEl.setAttribute('data-ag-plugin-i18n', 'true');
      maskEl.setAttribute('aria-hidden', 'true');
      maskEl.hidden = true;
      maskEl.classList?.add?.('ag-i18n-skip-editor-instance');
      mountHost.appendChild(maskEl);
    } else if (maskEl && mountHost && maskEl.parentElement !== mountHost) {
      mountHost.appendChild(maskEl);
    }
    if (!maskEl) {
      return { active: true, visible: false, left: maskLeft, right: winControlsReserveRight, height: titleBarBottom, maskEl: null };
    }
    try {
      if (typeof doc.querySelectorAll === 'function') {
        for (const dup of Array.from(doc.querySelectorAll(`#${STANDALONE_TITLEBAR_MASK_ID}`) || [])) {
          if (dup && dup !== maskEl) dup.remove?.();
        }
      }
    } catch { }

    maskEl.hidden = false;
    maskEl.setAttribute('data-mask-left', String(maskLeft));
    maskEl.setAttribute('data-mask-right', String(winControlsReserveRight));
    maskEl.setAttribute('data-mask-height', String(titleBarBottom));
    maskEl.setAttribute('data-mask-theme', isLightNow ? 'light' : 'dark');
    if (maskEl.style) {
      maskEl.style.removeProperty?.('width');
      maskEl.style.removeProperty?.('box-shadow');
      maskEl.style.setProperty('position', 'fixed', 'important');
      maskEl.style.setProperty('display', 'block', 'important');
      maskEl.style.setProperty('top', '0px', 'important');
      maskEl.style.setProperty('left', `${maskLeft}px`, 'important');
      maskEl.style.setProperty('right', `${winControlsReserveRight}px`, 'important');
      maskEl.style.setProperty('height', `${titleBarBottom}px`, 'important');
      maskEl.style.setProperty('z-index', '41', 'important');
      maskEl.style.setProperty('background', maskBg, 'important');
      maskEl.style.setProperty('background-color', maskBg, 'important');
      maskEl.style.setProperty('border-bottom', borderBottomCss || 'none', 'important');
      maskEl.style.setProperty('pointer-events', 'auto', 'important');
      maskEl.style.setProperty('-webkit-app-region', 'drag', 'important');
      maskEl.style.setProperty('app-region', 'drag', 'important');
    }

    return {
      active: true,
      visible: true,
      left: maskLeft,
      right: winControlsReserveRight,
      height: titleBarBottom,
      background: maskBg,
      maskEl
    };
  }

  function profileQuotaKey({ scope, active }) {
    const key = String((scope === 'all' ? active : scope) || '').trim().toLowerCase();
    return /^acct_[0-9a-f]{16}$/.test(key) ? key : '';
  }

  async function loadProfileQuotaLedger({ scope, active, source, get }) {
    const activeOnly = scope === 'all';
    const key = profileQuotaKey({ scope, active });
    if (!key || typeof get !== 'function') return null;
    try {
      const query = {
        accountScopeKey: key, windowKey: 'weekly',
        tokenSource: source === 'cli' || source === 'desktop' ? source : 'all'
      };
      const valid = result => result?.ok && result.accountScopeKey === key;
      const result = await get({ ...query, startDayYmd: '2000-01-01', profileOverview: true });
      if (!valid(result)) return null;
      return { ...result, activeOnly, async loadDay(day) {
        const row = await get({ ...query, startDayYmd: day, endDayYmd: day });
        return valid(row) ? row : null;
      } };
    } catch { return null; }
  }

  function createProfileQuotaSync({ query, activeScope, getRevision, current, apply, now = Date.now }) {
    let latest;
    return () => {
      if (!current()) return;
      const active = query.scope === 'all' ? activeScope() : query.active;
      if (active !== query.active) {
        query.active = active;
        latest = null;
        apply(null);
      }
      if (!profileQuotaKey(query) || typeof query.get !== 'function') return;
      const revision = getRevision?.() ?? 0;
      if (latest?.revision === revision && now() < latest.retryAt) return;
      const request = { revision, retryAt: Infinity };
      latest = request;
      return loadProfileQuotaLedger(query).then(result => {
        if (latest !== request || !current()) return;
        if (query.scope === 'all' && active !== activeScope()) {
          latest = null;
          return;
        }
        if (result) apply(result);
        else request.retryAt = now() + 15000;
      }).catch(() => { request.retryAt = now() + 15000; });
    };
  }

  function createSidebarInsightsHostController(deps = {}) {

    const activeQuotaScope = ledger => typeof deps.getActiveQuotaScope === 'function'
      ? deps.getActiveQuotaScope() : ledger?.account?.accountScopeKey;
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const win = deps.window || (typeof window !== 'undefined' ? window : null);
    let disposed = false;
    let lang = resolveLang(deps.lang);
    let sourceFilter = 'all';
    let insightsAccountScope = 'all';
    let selectedHeatmapDate = '';
  let customDateStart = '';
  let customDateEnd = '';
    let selectedProjectFilter = 'all';
    let selectedSkillFilter = '';
    let selectedToolFilter = '';
    let selectedCommandFilter = '';
    let showUntitledSessions = false;
    let archiveFilter = 'all';
    let sessionSortBy = 'recent';
    let sessionPage = 1;
    let pendingSearchFocus = false;
    let topbarTabOrderGuard = doc ? installSessionTopbarTabOrderObserver(doc, win) : null;
    let pendingSearchCaret = 0;
    let pageScrollMemory = 0;
    let pendingFullPageResetScroll = false;
    let fullPageShellState = null;
    let lastFullPageRenderSig = '';
    const scrollRestoreRafIds = new Map();

    function cancelAllScrollRestoreRafs() {
      scrollRestoreRafIds.forEach((rafId) => {
        try { if (rafId) win?.cancelAnimationFrame?.(rafId); } catch { }
      });
      scrollRestoreRafIds.clear();
    }

    function resolveScrollChildKey(node, surfaceEl, idxCounters) {
      if (!node || node === surfaceEl) return '';
      if (node.id) return `id:${node.id}`;
      const rankKind = node.getAttribute?.('data-rank-kind');
      if (rankKind) return `rank:${rankKind}`;
      const parentRank = node.parentElement?.getAttribute?.('data-rank-kind');
      if (parentRank && node.classList?.contains?.('ag-ci-tally-body')) return `rank-body:${parentRank}`;
      if (node.getAttribute?.('data-om-session-grid') === 'true') return 'attr:om-session-grid';
      const paneKey = node.getAttribute?.('data-ag-ph-pane');
      if (paneKey) return `ph-pane:${paneKey}`;
      const subviewKey = node.getAttribute?.('data-om-ph-subview');
      if (subviewKey) return `ph-subview:${subviewKey}`;
      const cls = String(node.className || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
      const base = cls ? `cls:${cls}` : `tag:${String(node.tagName || 'div').toLowerCase()}`;
      const seq = idxCounters.get(base) || 0;
      idxCounters.set(base, seq + 1);
      return `${base}#${seq}`;
    }

    function locateScrollChildByKey(surfaceEl, key) {
      if (!surfaceEl || !key) return null;
      if (key.startsWith('id:')) return surfaceEl.querySelector?.(`#${key.slice(3)}`) || null;
      if (key.startsWith('rank:')) return surfaceEl.querySelector?.(`[data-rank-kind="${key.slice(5)}"]`) || null;
      if (key.startsWith('rank-body:')) return surfaceEl.querySelector?.(`[data-rank-kind="${key.slice(10)}"] .ag-ci-tally-body`) || null;
      if (key === 'attr:om-session-grid') return surfaceEl.querySelector?.('[data-om-session-grid="true"]') || null;
      if (key.startsWith('ph-pane:')) return surfaceEl.querySelector?.(`[data-ag-ph-pane="${key.slice(8)}"]`) || null;
      if (key.startsWith('ph-subview:')) return surfaceEl.querySelector?.(`[data-om-ph-subview="${key.slice(11)}"]`) || null;
      const hashIdx = key.lastIndexOf('#');
      const base = hashIdx >= 0 ? key.slice(0, hashIdx) : key;
      const idx = hashIdx >= 0 ? Number(key.slice(hashIdx + 1)) : 0;
      if (base.startsWith('cls:')) {
        const sel = '.' + base.slice(4).split('.').join('.');
        const list = surfaceEl.querySelectorAll ? Array.from(surfaceEl.querySelectorAll(sel)) : [];
        return list[idx] || null;
      }
      if (base.startsWith('tag:')) {
        const list = surfaceEl.querySelectorAll ? Array.from(surfaceEl.querySelectorAll(base.slice(4))) : [];
        return list[idx] || null;
      }
      return null;
    }

    function captureSurfaceScrollSnapshot(surfaceEl) {
      if (!surfaceEl) return null;
      const readBox = (el) => {
        const st = Math.max(0, Number(el?.scrollTop) || 0);
        const sl = Math.max(0, Number(el?.scrollLeft) || 0);
        const sh = Number(el?.scrollHeight || 0);
        const ch = Number(el?.clientHeight || 0);
        const sw = Number(el?.scrollWidth || 0);
        const cw = Number(el?.clientWidth || 0);
        const prevMaxTop = sh > ch ? Math.max(0, sh - ch) : 0;
        const prevMaxLeft = sw > cw ? Math.max(0, sw - cw) : 0;
        return {
          scrollTop: st,
          scrollLeft: sl,
          prevMaxTop,
          prevMaxLeft,
          atBottom: prevMaxTop > 0 && st > 0 && (prevMaxTop - st) <= 4
        };
      };
      const rootState = readBox(surfaceEl);
      const children = [];
      const idxCounters = new Map();
      const walk = (node, depth) => {
        if (!node || depth > 14) return;
        const list = node.children || [];
        for (let i = 0; i < list.length; i++) {
          const ch = list[i];
          if (!ch || ch.nodeType !== 1) continue;
          const st = Math.max(0, Number(ch.scrollTop) || 0);
          const sl = Math.max(0, Number(ch.scrollLeft) || 0);
          if (st > 0 || sl > 0) {
            const key = resolveScrollChildKey(ch, surfaceEl, idxCounters);
            if (key) children.push({ key, ...readBox(ch) });
          }
          walk(ch, depth + 1);
        }
      };
      walk(surfaceEl, 0);
      return { surfaceEl, rootState, children };
    }

    function applyScrollBoxRestore(el, box, onlyIfResetToZero = false) {
      if (!el || !box) return;
      if (box.scrollTop > 0 || box.atBottom) {
        const sh = Number(el.scrollHeight || 0);
        const ch = Number(el.clientHeight || 0);
        const curMaxTop = sh > ch ? Math.max(0, sh - ch) : -1;
        let targetTop = box.scrollTop;
        if (curMaxTop > 0) {
          targetTop = (box.atBottom && curMaxTop >= box.prevMaxTop)
            ? curMaxTop
            : Math.min(box.scrollTop, curMaxTop);
        }
        if (targetTop > 0) {
          const curTop = Number(el.scrollTop || 0);
          if (!onlyIfResetToZero || curTop === 0) {
            if (curTop !== targetTop) {
              try { el.scrollTop = targetTop; } catch { }
            }
          }
        }
      }
      if (box.scrollLeft > 0) {
        const sw = Number(el.scrollWidth || 0);
        const cw = Number(el.clientWidth || 0);
        const curMaxLeft = sw > cw ? Math.max(0, sw - cw) : -1;
        const targetLeft = curMaxLeft > 0 ? Math.min(box.scrollLeft, curMaxLeft) : box.scrollLeft;
        if (targetLeft > 0) {
          const curLeft = Number(el.scrollLeft || 0);
          if (!onlyIfResetToZero || curLeft === 0) {
            if (curLeft !== targetLeft) {
              try { el.scrollLeft = targetLeft; } catch { }
            }
          }
        }
      }
    }

    function restoreSurfaceScrollSnapshot(surfaceEl, snap) {
      if (!surfaceEl || !snap) return;
      const hasAny = snap.rootState.scrollTop > 0
        || snap.rootState.scrollLeft > 0
        || snap.rootState.atBottom
        || snap.children.length > 0;
      if (!hasAny) return;
      const applyPass = (onlyIfResetToZero) => {
        applyScrollBoxRestore(surfaceEl, snap.rootState, onlyIfResetToZero);
        for (const item of snap.children) {
          const targetEl = locateScrollChildByKey(surfaceEl, item.key);
          if (targetEl) applyScrollBoxRestore(targetEl, item, onlyIfResetToZero);
        }
      };
      applyPass(false);
      if (typeof win?.requestAnimationFrame === 'function') {
        const prevRaf = scrollRestoreRafIds.get(surfaceEl);
        if (prevRaf) {
          try { win.cancelAnimationFrame?.(prevRaf); } catch { }
        }
        const nextRaf = win.requestAnimationFrame(() => {
          scrollRestoreRafIds.delete(surfaceEl);
          if (disposed || !surfaceEl || surfaceEl.hidden) return;
          applyPass(true);
        });
        scrollRestoreRafIds.set(surfaceEl, nextRaf);
      }
    }
    let profileEnabled = true;
    let profileActive = false;
    let profileSubtab = 'tokens';
    let billingMount = null;
    const billingCenter = deps.usageBillingCenter || (typeof usageBillingCenter !== 'undefined' ? usageBillingCenter : null);
    const billingTitle = () => globalThis.__AG_T_FOR_LANG__?.(lang, 'usageBilling.title') || 'usageBilling.title';
    let profileSourceFilter = 'all';
    let profileAccountScope = 'all';
    let profilePlanExpanded = false;
    let profileHeatmapMode = 'daily';
    let profileHeatmapRange = 'day';
    let profileHeatmapSelectedDate = null;
    let profileHeatmapNavState = { pageOffset: 0, monthOffset: 0, yearOffset: 0 };
    let lastProfileRenderSig = '';
    let lastProfileFastPollSig = '';
    let lastFullPageFastPollSig = '';
    let fullPagePollShortCircuitHits = 0;
    let profilePollShortCircuitHits = 0;
    const surfaceMeasuredPositiveSet = typeof WeakSet === 'function' ? new WeakSet() : null;
    let surfaceVisibilityAttrObserver = null;
    let surfaceBoxResizeObserver = null;
    let observedPageSurfaceEl = null;
    let observedProfileSurfaceEl = null;
    let profileHeatmapCtrl = null;
    let syncProfileQuota = null;
    let profileCacheRecordsCtrl = null;
    let profilePlanEditorCtrl = null;
    let profileShellState = null;
    let profilePaneSigs = Object.create(null);
    let profileDataMemo = null;
    let profileMountedHeatmapRange = null;
    let profileBillingMountedScope = null;
    const resetProfileKeepAliveState = () => {
      try { profileShellState?.subTabsGlider?.destroy?.(); } catch { }
      try { profileShellState?.srcSegGlider?.destroy?.(); } catch { }
      profileShellState = null;
      profilePaneSigs = Object.create(null);
      profileDataMemo = null;
      profileMountedHeatmapRange = null;
      profileBillingMountedScope = null;
      lastProfileFastPollSig = '';
    };
    const resolveMagneticGlider = () => {
      if (typeof attachMagneticSegmentedGlider === 'function') return attachMagneticSegmentedGlider;
      if (win && typeof win.attachMagneticSegmentedGlider === 'function') return win.attachMagneticSegmentedGlider;
      if (typeof globalThis !== 'undefined' && typeof globalThis.attachMagneticSegmentedGlider === 'function') {
        return globalThis.attachMagneticSegmentedGlider;
      }
      if (typeof require === 'function') {
        try {
          const fb = require('./ui-feedback');
          if (fb && typeof fb.attachMagneticSegmentedGlider === 'function') return fb.attachMagneticSegmentedGlider;
        } catch { }
      }
      return null;
    };
    let modelSpeedCompareCtrl = null;
    let modelSpeedCompareHostEl = null;
    const destroyModelSpeedCompare = () => {
      try { modelSpeedCompareCtrl?.destroy?.(); } catch { }
      modelSpeedCompareCtrl = null;
      try { modelSpeedCompareHostEl?.remove?.(); } catch { }
      modelSpeedCompareHostEl = null;
    };
    const resolveModelSpeedCompareMod = () => {
      if (win && win.AGModelSpeedCompare && typeof win.AGModelSpeedCompare.mount === 'function') {
        return win.AGModelSpeedCompare;
      }
      if (typeof globalThis !== 'undefined' && globalThis.AGModelSpeedCompare && typeof globalThis.AGModelSpeedCompare.mount === 'function') {
        return globalThis.AGModelSpeedCompare;
      }
      if (typeof require === 'function') {
        try {
          const m = require('./model-speed-compare');
          if (m && typeof m.mount === 'function') return m;
        } catch { }
      }
      return null;
    };
    const getTopTabLabels = (curLang) => {
      const mod = resolveModelSpeedCompareMod();
      if (mod && typeof mod.getSpeedCompareCopy === 'function') {
        const sc = mod.getSpeedCompareCopy(curLang);
        return { overview: sc.tabOverview, compare: sc.tabCompare };
      }
      const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
      if (g && typeof g.__AG_T_FOR_LANG__ === 'function') {
        const ov = g.__AG_T_FOR_LANG__(curLang, 'insightsDyn.tabOverview');
        const cmp = g.__AG_T_FOR_LANG__(curLang, 'insightsDyn.tabCompare');
        if (ov && ov !== 'insightsDyn.tabOverview' && cmp && cmp !== 'insightsDyn.tabCompare') return { overview: ov, compare: cmp };
      }
      return { overview: 'Usage Overview', compare: 'Model Comparison' };
    };
    const destroyProfilePlanEditor = () => {
      try { profilePlanEditorCtrl?.destroy?.(); } catch { }
      profilePlanEditorCtrl = null;
    };
    const destroyProfileCacheRecords = () => {
      try { profileCacheRecordsCtrl?.destroy?.(); } catch { }
      profileCacheRecordsCtrl = null;
    };
    let sidebarBtnEl = null;
    let sidebarRowEl = null;
    let boundSidebarContainer = null;
    let sidebarResizeObserver = null;
    let observedSidebarEl = null;
    let observedContentEl = null;
    let observedTitleBarEl = null;
    let sidebarRepositionTimer = null;
    let sidebarHostMutationObserver = null;
    let observedSidebarHostEl = null;
    let sidebarBootOrDetachObserver = null;
    let observedBootBodyEl = null;
    let sidebarParentDetachObserver = null;
    let observedDetachParentEl = null;
    let sidebarHostMutationRafId = 0;
    let sidebarHostMutationFallbackTimer = null;
    let syncMountExecCount = 0;
    let isInternalSidebarSync = false;
    let activeInsightsSingletonToken = null;
    const isSupersededInsightsInstance = () => Boolean(
      activeInsightsSingletonToken
      && doc
      && doc.__agSidebarInsightsActiveCtrl
      && doc.__agSidebarInsightsActiveCtrl !== activeInsightsSingletonToken
    );
    const controllerInstanceId = `si-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let adoptedExistingBtn = false;
    let boundClickBtnEl = null;
    const handledClickEvents = typeof WeakSet === 'function' ? new WeakSet() : null;
    let sidebarToggleTimers = [];
    let pendingHiddenSync = false;
    let pendingHiddenTasks = { mount: false, layout: false, theme: false, fullPage: false, profile: false };
    let hiddenResumeRafId = 0;
    let searchInputRafId = 0;
    let pendingSearchInputValue = null;
    let layoutResizeEpoch = 0;
    let sashDragging = false;

    const isDocumentHidden = () => {
      try {
        if (doc?.visibilityState === 'hidden' || doc?.hidden === true) return true;
        if (win) {
          const sx = Number(win.screenX);
          const sy = Number(win.screenY);
          if ((Number.isFinite(sx) && sx <= -30000) || (Number.isFinite(sy) && sy <= -30000)) return true;
          const sl = Number(win.screenLeft);
          const st = Number(win.screenTop);
          if ((Number.isFinite(sl) && sl <= -30000) || (Number.isFinite(st) && st <= -30000)) return true;
        }
        return false;
      } catch {
        return false;
      }
    };

    const hasNodeHiddenFlag = (node) => {
      if (!node || typeof node !== 'object') return false;
      if (node.hidden === true) return true;
      if (typeof node.hasAttribute === 'function' && node.hasAttribute('hidden')) return true;
      if (node.style && (node.style.display === 'none' || node.style.visibility === 'hidden')) return true;
      if (typeof node.getAttribute === 'function') {
        if (node.getAttribute('aria-hidden') === 'true' || node.getAttribute('data-collapsed') === 'true') return true;
      }
      return false;
    };

    const isSurfaceHiddenOrZeroRect = (surfaceEl) => {
      if (!surfaceEl || disposed) return true;
      if (isDocumentHidden()) return true;
      if (surfaceEl.isConnected === false) return true;
      if (hasNodeHiddenFlag(surfaceEl)) return true;
      let cur = surfaceEl.parentElement || surfaceEl.parentNode || null;
      while (cur && cur !== doc) {
        if (hasNodeHiddenFlag(cur)) return true;
        cur = cur.parentElement || cur.parentNode || null;
      }
      if (typeof win?.getComputedStyle === 'function') {
        try {
          const cs = win.getComputedStyle(surfaceEl);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return true;
        } catch { }
      }
      if (typeof surfaceEl.getBoundingClientRect === 'function') {
        try {
          const r = surfaceEl.getBoundingClientRect();
          if (r) {
            const w = Number(r.width);
            const h = Number(r.height);
            if (Number.isFinite(w) && Number.isFinite(h)) {
              if (w > 0 || h > 0) {
                surfaceMeasuredPositiveSet?.add(surfaceEl);
                return false;
              }
              if (
                surfaceMeasuredPositiveSet?.has(surfaceEl)
                || (surfaceEl.style && (surfaceEl.style.width === '0px' || surfaceEl.style.height === '0px' || surfaceEl.style.width === '0' || surfaceEl.style.height === '0'))
              ) {
                return true;
              }
              const hostNode = doc?.body || doc?.documentElement || null;
              if (hostNode && typeof hostNode.getBoundingClientRect === 'function') {
                const hr = hostNode.getBoundingClientRect();
                if (hr && (Number(hr.width) > 0 || Number(hr.height) > 0)) return true;
              }
              if (Number(hostNode?.clientWidth) > 0 || Number(hostNode?.clientHeight) > 0) return true;
            }
          }
        } catch { }
      }
      return false;
    };

    const disconnectSurfaceVisibilityObservers = () => {
      try { surfaceVisibilityAttrObserver?.disconnect?.(); } catch { }
      surfaceVisibilityAttrObserver = null;
      try { surfaceBoxResizeObserver?.disconnect?.(); } catch { }
      surfaceBoxResizeObserver = null;
      observedPageSurfaceEl = null;
      observedProfileSurfaceEl = null;
    };

    const ensureSurfaceVisibilityObservers = () => {
      if (disposed) return;
      if (observedPageSurfaceEl === pageEl && observedProfileSurfaceEl === profileEl && (surfaceVisibilityAttrObserver || surfaceBoxResizeObserver)) {
        return;
      }
      disconnectSurfaceVisibilityObservers();
      observedPageSurfaceEl = pageEl || null;
      observedProfileSurfaceEl = profileEl || null;
      const targets = [pageEl, profileEl].filter(Boolean);
      if (!targets.length) return;
      const onSurfaceMayBecomeVisible = () => {
        if (disposed || !pendingHiddenSync) return;
        const canFlushFull = pendingHiddenTasks.fullPage && pageCtrl.getState().active && pageEl && !isSurfaceHiddenOrZeroRect(pageEl);
        const canFlushProf = pendingHiddenTasks.profile && profileActive && profileEl && !isSurfaceHiddenOrZeroRect(profileEl);
        if (canFlushFull || canFlushProf || (!isDocumentHidden() && (pendingHiddenTasks.mount || pendingHiddenTasks.theme || pendingHiddenTasks.layout))) {
          scheduleHiddenResumeFlush();
        }
      };
      const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (typeof MO === 'function') {
        try {
          surfaceVisibilityAttrObserver = new MO(onSurfaceMayBecomeVisible);
          for (const t of targets) {
            surfaceVisibilityAttrObserver.observe(t, {
              attributes: true,
              attributeFilter: ['hidden', 'style', 'class', 'aria-hidden', 'data-collapsed']
            });
          }
        } catch { surfaceVisibilityAttrObserver = null; }
      }
      const RO = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
      if (typeof RO === 'function') {
        try {
          surfaceBoxResizeObserver = new RO(onSurfaceMayBecomeVisible);
          for (const t of targets) {
            surfaceBoxResizeObserver.observe(t);
          }
        } catch { surfaceBoxResizeObserver = null; }
      }
    };

    function clearSidebarRepositionTimer() {
      if (sidebarRepositionTimer) {
        try { win?.clearTimeout?.(sidebarRepositionTimer); } catch { }
        try { clearTimeout(sidebarRepositionTimer); } catch { }
        sidebarRepositionTimer = null;
      }
    }

    function clearSidebarToggleTimers() {
      for (const tid of sidebarToggleTimers) {
        try { win?.clearTimeout?.(tid); } catch { }
        try { clearTimeout(tid); } catch { }
      }
      sidebarToggleTimers = [];
    }

    function cancelSidebarHostMutationRaf() {
      if (sidebarHostMutationRafId) {
        try { win?.cancelAnimationFrame?.(sidebarHostMutationRafId); } catch { }
        sidebarHostMutationRafId = 0;
      }
      if (sidebarHostMutationFallbackTimer) {
        try { clearTimeout(sidebarHostMutationFallbackTimer); } catch { }
        sidebarHostMutationFallbackTimer = null;
      }
    }

    function scheduleSidebarHostMountSync() {
      if (disposed || isInternalSidebarSync) return;
      if (isSupersededInsightsInstance()) { destroy(); return; }
      if (sidebarHostMutationRafId || sidebarHostMutationFallbackTimer) return;
      const runSync = () => {
        cancelSidebarHostMutationRaf();
        if (disposed || isInternalSidebarSync) return;
        if (isSupersededInsightsInstance()) { destroy(); return; }
        if (isDocumentHidden()) {
          pendingHiddenSync = true;
          pendingHiddenTasks.mount = true;
          return;
        }
        syncMount();
      };
      if (typeof win?.requestAnimationFrame === 'function') {
        sidebarHostMutationRafId = win.requestAnimationFrame(runSync);
        sidebarHostMutationFallbackTimer = setTimeout(runSync, 50);
      } else {
        runSync();
      }
    }

    function cancelHiddenResumeRaf() {
      if (hiddenResumeRafId) {
        try { win?.cancelAnimationFrame?.(hiddenResumeRafId); } catch { }
        hiddenResumeRafId = 0;
      }
    }

    function cancelSearchInputRaf() {
      if (searchInputRafId) {
        try { win?.cancelAnimationFrame?.(searchInputRafId); } catch { }
        searchInputRafId = 0;
      }
      pendingSearchInputValue = null;
    }

    function disconnectSidebarHostObserver() {
      cancelSidebarHostMutationRaf();
      try { sidebarHostMutationObserver?.disconnect?.(); } catch { }
      sidebarHostMutationObserver = null;
      observedSidebarHostEl = null;
    }

    function disconnectSidebarBootOrDetachObserver() {
      try { sidebarBootOrDetachObserver?.disconnect?.(); } catch { }
      sidebarBootOrDetachObserver = null;
      observedBootBodyEl = null;
    }

    function disconnectSidebarParentDetachObserver() {
      try { sidebarParentDetachObserver?.disconnect?.(); } catch { }
      sidebarParentDetachObserver = null;
      observedDetachParentEl = null;
    }

    function isSidebarMountedStably() {
      if (!sidebarBtnEl || sidebarBtnEl.isConnected === false) return false;
      if (!boundSidebarContainer || boundSidebarContainer.isConnected === false) return false;
      if (lastAnchor?.parent && lastAnchor.parent.isConnected === false) return false;
      if (lastAnchor?.parent && typeof lastAnchor.parent.contains === 'function' && !lastAnchor.parent.contains(sidebarBtnEl)) {
        return false;
      }
      if (typeof boundSidebarContainer.contains === 'function' && !boundSidebarContainer.contains(sidebarBtnEl)) {
        return false;
      }
      return true;
    }

    function ensureSidebarParentDetachObserver() {
      if (disposed || sidebarNavEntryHidden || !boundSidebarContainer || boundSidebarContainer.isConnected === false) {
        disconnectSidebarParentDetachObserver();
        return;
      }
      const directParent = boundSidebarContainer.parentElement || null;
      if (!directParent) {
        disconnectSidebarParentDetachObserver();
        return;
      }
      if (sidebarParentDetachObserver && observedDetachParentEl === directParent) return;
      disconnectSidebarParentDetachObserver();
      const Obs = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (typeof Obs !== 'function') return;
      observedDetachParentEl = directParent;
      try {
        sidebarParentDetachObserver = new Obs(() => {
          if (disposed || isInternalSidebarSync) return;
          if (isSupersededInsightsInstance()) { destroy(); return; }
          const containerConnected = Boolean(boundSidebarContainer && boundSidebarContainer.isConnected !== false);
          if (containerConnected && isSidebarMountedStably()) return;
          if (!containerConnected) {
            try { boundSidebarContainer?.removeEventListener?.('click', onSidebarNativeClick, true); } catch { }
            boundSidebarContainer = null;
            disconnectSidebarHostObserver();
            disconnectSidebarParentDetachObserver();
            ensureSidebarBootOrDetachObserver();
          }
          if (isDocumentHidden()) {
            cancelSidebarHostMutationRaf();
            pendingHiddenSync = true;
            pendingHiddenTasks.mount = true;
            return;
          }
          const hasAnchorNow = Boolean(
            doc.querySelector?.('[data-testid="plugins-button"], [data-testid="automations-button"], [data-testid="new-conversation-button"]')
          );
          if (hasAnchorNow) {
            scheduleSidebarHostMountSync();
          }
        });
        const ancestorChain = [];
        let cur = directParent;
        let hops = 0;
        while (cur && hops < 8 && cur !== doc?.documentElement) {
          if (cur === doc?.body && directParent !== doc?.body) break;
          ancestorChain.push(cur);
          cur = cur.parentElement || null;
          hops += 1;
        }
        for (let i = ancestorChain.length - 1; i >= 0; i -= 1) {
          sidebarParentDetachObserver.observe(ancestorChain[i], {
            childList: true,
            subtree: false
          });
        }
      } catch {
        sidebarParentDetachObserver = null;
        observedDetachParentEl = null;
      }
    }

    function ensureSidebarBootOrDetachObserver() {
      if (disposed || sidebarNavEntryHidden) {
        disconnectSidebarBootOrDetachObserver();
        disconnectSidebarParentDetachObserver();
        return;
      }
      if (isSidebarMountedStably()) {
        disconnectSidebarBootOrDetachObserver();
        ensureSidebarParentDetachObserver();
        return;
      }
      disconnectSidebarParentDetachObserver();
      const bodyTarget = doc?.body || doc?.documentElement || null;
      if (!bodyTarget) {
        disconnectSidebarBootOrDetachObserver();
        return;
      }
      if (sidebarBootOrDetachObserver && observedBootBodyEl === bodyTarget) return;
      disconnectSidebarBootOrDetachObserver();
      const Obs = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (typeof Obs !== 'function') return;
      observedBootBodyEl = bodyTarget;
      try {
        sidebarBootOrDetachObserver = new Obs(() => {
          if (disposed || isInternalSidebarSync) return;
          if (isSupersededInsightsInstance()) { destroy(); return; }
          if (sidebarNavEntryHidden) {
            disconnectSidebarBootOrDetachObserver();
            disconnectSidebarParentDetachObserver();
            return;
          }
          if (isSidebarMountedStably()) {
            disconnectSidebarBootOrDetachObserver();
            ensureSidebarParentDetachObserver();
            return;
          }
          if (isDocumentHidden()) {
            cancelSidebarHostMutationRaf();
            pendingHiddenSync = true;
            pendingHiddenTasks.mount = true;
            return;
          }
          const hasAnchorNow = Boolean(
            doc.querySelector?.('[data-testid="plugins-button"], [data-testid="automations-button"], [data-testid="new-conversation-button"]')
          );
          if (!hasAnchorNow) return;
          scheduleSidebarHostMountSync();
        });
        sidebarBootOrDetachObserver.observe(bodyTarget, {
          childList: true,
          subtree: true
        });
      } catch {
        sidebarBootOrDetachObserver = null;
        observedBootBodyEl = null;
      }
    }

    function ensureSidebarHostObserver() {
      if (boundSidebarContainer && boundSidebarContainer.isConnected === false) {
        try { boundSidebarContainer.removeEventListener?.('click', onSidebarNativeClick, true); } catch { }
        boundSidebarContainer = null;
      }
      const target = boundSidebarContainer || null;
      if (!target) {
        disconnectSidebarHostObserver();
        return;
      }
      if (sidebarHostMutationObserver && observedSidebarHostEl === target) return;
      disconnectSidebarHostObserver();
      const Obs = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (typeof Obs !== 'function') return;
      observedSidebarHostEl = target;
      try {
        sidebarHostMutationObserver = new Obs(() => {
          if (disposed || isInternalSidebarSync) return;
          if (isSupersededInsightsInstance()) { destroy(); return; }
          if (isDocumentHidden()) {
            cancelSidebarHostMutationRaf();
            pendingHiddenSync = true;
            pendingHiddenTasks.mount = true;
            return;
          }
          const themeSigCheck = `${doc?.body?.className || ''}|${doc?.documentElement?.className || ''}|${doc?.documentElement?.getAttribute?.('data-theme') || ''}`;
          const btnIntact = sidebarNavEntryHidden
            ? (!sidebarBtnEl || !sidebarBtnEl.isConnected)
            : Boolean(sidebarBtnEl && sidebarBtnEl.isConnected !== false && target.isConnected !== false && target.contains?.(sidebarBtnEl));
          if (btnIntact && themeSigCheck === lastSyncMountThemeSig) return;
          scheduleSidebarHostMountSync();
        });
        sidebarHostMutationObserver.observe(target, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'data-theme', 'style']
        });
      } catch {
        sidebarHostMutationObserver = null;
        observedSidebarHostEl = null;
      }
    }

    function repositionActiveFullPages() {
      if (disposed) return;
      if (isDocumentHidden()) {
        pendingHiddenSync = true;
        pendingHiddenTasks.layout = true;
        return;
      }
      if (pageCtrl.getState().active && pageEl) {
        try { ensureOverlayHostPosition(pageEl); } catch { }
      }
      if (profileActive && profileEl) {
        try { ensureOverlayHostPosition(profileEl); } catch { }
      }
      try {
        const clNode = doc?.getElementById?.(COMMUNITY_FULLPAGE_ID);
        const anyStandaloneActive = Boolean(
          pageCtrl.getState().active
          || profileActive
          || (clNode && clNode.isConnected !== false && !clNode.hidden)
        );
        if (anyStandaloneActive) {
          syncStandaloneTitlebarMask(doc, win, { active: true, sidebarContainer: boundSidebarContainer });
        }
      } catch { }
    }

    function ensureLayoutObservers(rectSnapshot = null) {
      const RO = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
      if (typeof RO !== 'function') return;
      const nextSidebar = boundSidebarContainer || null;
      const nextContent = rectSnapshot?.hostEl && rectSnapshot.hostEl !== doc?.body && rectSnapshot.hostEl !== doc?.documentElement
        ? rectSnapshot.hostEl
        : (doc?.querySelector?.('.agy-sheet, [data-testid="aux-pane-split"], [data-testid="sidebar-split"]') || null);
      const nextTitle = rectSnapshot?.titleBarEl || doc?.querySelector?.('[data-testid="title-menu-bar"]') || null;
      if (sidebarResizeObserver && observedSidebarEl === nextSidebar && observedContentEl === nextContent && observedTitleBarEl === nextTitle) {
        return;
      }
      try { sidebarResizeObserver?.disconnect?.(); } catch { }
      observedSidebarEl = nextSidebar;
      observedContentEl = nextContent;
      observedTitleBarEl = nextTitle;
      sidebarResizeObserver = new RO(() => {
        if (disposed) return;
        layoutResizeEpoch += 1;
        if (lastAnchor?.referenceBtn) {
          lastAnchor.referenceBtn.__agNavSizeEpoch = layoutResizeEpoch;
        }
        if (isDocumentHidden()) {
          clearSidebarRepositionTimer();
          pendingHiddenSync = true;
          pendingHiddenTasks.layout = true;
          return;
        }
        repositionActiveFullPages();
        clearSidebarRepositionTimer();
        sidebarRepositionTimer = win?.setTimeout?.(repositionActiveFullPages, 260);
      });
      const targets = [nextSidebar, nextContent, nextTitle].filter((n, idx, arr) => n && arr.indexOf(n) === idx);
      for (const node of targets) {
        try { sidebarResizeObserver.observe(node); } catch { }
      }
    }
    let mainHostEl = null;
    let savedMainHostPos = null;
    let pageEl = null;
    let profileEl = null;
    let lastAnchor = null;
    let savedNativeFocusEl = null;
    let savedNativeSelection = null;
    let savedNativeScrollSnap = null;
    let nativeSessionSnapshotCaptured = false;
    let nativeScrollRestoreRafId = 0;
    let fetchedTokenHistoryCache = null;

    function cancelNativeScrollRestoreRaf() {
      if (nativeScrollRestoreRafId) {
        try { win?.cancelAnimationFrame?.(nativeScrollRestoreRafId); } catch { }
        nativeScrollRestoreRafId = 0;
      }
    }

    function isInsideFullPageOverlay(el) {
      if (!el) return false;
      if (el === pageEl || el === profileEl) return true;
      if (pageEl?.contains?.(el) || profileEl?.contains?.(el)) return true;
      const clNode = doc?.getElementById?.(COMMUNITY_FULLPAGE_ID);
      if (clNode && (el === clNode || clNode.contains?.(el))) return true;
      return Boolean(el.closest?.('[data-ag-insights-page="true"], [data-ag-profile-home-page="true"], #ag-community-lounge-page'));
    }

    function isExcludedFromNativeScrollSnap(el) {
      if (!el || el === doc?.body || el === doc?.documentElement) return true;
      if (isInsideFullPageOverlay(el)) return true;
      if (boundSidebarContainer && (el === boundSidebarContainer || boundSidebarContainer.contains?.(el))) return true;
      if (el.closest?.('[data-testid="left-sidebar"], [data-ag-ws-owned="true"], #ag-context-meter')) return true;
      return false;
    }

    function readTextInputSelection(el) {
      if (!el) return null;
      const tag = String(el.tagName || '').toUpperCase();
      if (tag !== 'TEXTAREA' && tag !== 'INPUT') return null;
      if (tag === 'INPUT') {
        const inputType = String(el.type || 'text').toLowerCase();
        if (!['text', 'search', 'url', 'tel', 'password', ''].includes(inputType)) return null;
      }
      try {
        const start = el.selectionStart;
        const end = el.selectionEnd;
        if (typeof start === 'number' && typeof end === 'number' && Number.isFinite(start) && Number.isFinite(end)) {
          return {
            start,
            end,
            direction: typeof el.selectionDirection === 'string' ? el.selectionDirection : 'none'
          };
        }
      } catch { }
      return null;
    }

    function captureNativeDialogScrollSnapshot(focusEl) {
      if (!doc) return null;
      const entries = [];
      const seen = new Set();
      const pushNode = (node) => {
        if (!node || seen.has(node) || isExcludedFromNativeScrollSnap(node)) return;
        seen.add(node);
        entries.push({
          el: node,
          scrollTop: Math.max(0, Number(node.scrollTop) || 0),
          scrollLeft: Math.max(0, Number(node.scrollLeft) || 0)
        });
      };
      const collectScrollableDescendants = (root, maxDepth, maxNodes) => {
        if (!root) return;
        let scanned = 0;
        const walk = (node, depth) => {
          if (!node || depth > maxDepth || scanned >= maxNodes) return;
          const list = node.children || [];
          for (let i = 0; i < list.length && scanned < maxNodes; i++) {
            const ch = list[i];
            if (!ch || ch.nodeType !== 1) continue;
            scanned += 1;
            if (isExcludedFromNativeScrollSnap(ch)) continue;
            const st = Number(ch.scrollTop || 0);
            const sl = Number(ch.scrollLeft || 0);
            const sh = Number(ch.scrollHeight || 0);
            const chH = Number(ch.clientHeight || 0);
            if (st > 0 || sl > 0 || (sh > chH && chH > 0)) {
              pushNode(ch);
            }
            walk(ch, depth + 1);
          }
        };
        walk(root, 0);
      };

      const explicitSelectors = [
        '[data-testid="conversation-view"]',
        '[data-testid="conversation-messages"]',
        '[data-testid="chat-messages"]',
        '[data-cascade-id]',
        'main',
        '[role="main"]'
      ];
      if (typeof doc.querySelectorAll === 'function') {
        for (const sel of explicitSelectors) {
          let matches = [];
          try { matches = Array.from(doc.querySelectorAll(sel) || []); } catch { matches = []; }
          for (const m of matches) {
            if (isExcludedFromNativeScrollSnap(m)) continue;
            pushNode(m);
            collectScrollableDescendants(m, 6, 48);
          }
        }
      }
      const hasPositiveScroll = entries.some((e) => e.scrollTop > 0 || e.scrollLeft > 0);
      if (!hasPositiveScroll) {
        if (focusEl && !isExcludedFromNativeScrollSnap(focusEl)) {
          let cur = focusEl.parentElement || null;
          let hops = 0;
          while (cur && hops < 12) {
            if (!isExcludedFromNativeScrollSnap(cur) && (Number(cur.scrollTop || 0) > 0 || Number(cur.scrollLeft || 0) > 0)) {
              pushNode(cur);
            }
            cur = cur.parentElement || null;
            hops += 1;
          }
        }
        const hostArea = doc.querySelector?.('.agy-sheet, [data-testid="aux-pane-split"]') || null;
        if (hostArea && !isExcludedFromNativeScrollSnap(hostArea)) {
          collectScrollableDescendants(hostArea, 6, 48);
        }
      }
      return entries.length > 0 ? { entries } : null;
    }

    function captureNativeDialogSnapshotIfNeeded() {
      if (nativeSessionSnapshotCaptured || !doc) return;
      cancelNativeScrollRestoreRaf();
      const activeEl = doc.activeElement || null;
      const validFocus = Boolean(
        activeEl
        && activeEl !== doc.body
        && activeEl !== doc.documentElement
        && !isInsideFullPageOverlay(activeEl)
      );
      savedNativeFocusEl = validFocus ? activeEl : null;
      savedNativeSelection = validFocus ? readTextInputSelection(activeEl) : null;
      savedNativeScrollSnap = captureNativeDialogScrollSnapshot(savedNativeFocusEl);
      nativeSessionSnapshotCaptured = true;
    }

    function restoreNativeDialogSnapshot(opts = {}) {
      const focusEl = savedNativeFocusEl;
      const selection = savedNativeSelection;
      const scrollSnap = savedNativeScrollSnap;
      savedNativeFocusEl = null;
      savedNativeSelection = null;
      savedNativeScrollSnap = null;
      nativeSessionSnapshotCaptured = false;
      cancelNativeScrollRestoreRaf();
      if (opts.viaNativeNav) return;

      const applyScrollEntries = (onlyIfDeviated) => {
        if (!scrollSnap || !Array.isArray(scrollSnap.entries)) return;
        for (const entry of scrollSnap.entries) {
          const el = entry?.el;
          if (!el || el.isConnected === false) continue;
          if (typeof entry.scrollTop === 'number') {
            const curTop = Number(el.scrollTop || 0);
            if (!onlyIfDeviated || curTop !== entry.scrollTop) {
              if (curTop !== entry.scrollTop) {
                try { el.scrollTop = entry.scrollTop; } catch { }
              }
            }
          }
          if (typeof entry.scrollLeft === 'number') {
            const curLeft = Number(el.scrollLeft || 0);
            if (!onlyIfDeviated || curLeft !== entry.scrollLeft) {
              if (curLeft !== entry.scrollLeft) {
                try { el.scrollLeft = entry.scrollLeft; } catch { }
              }
            }
          }
        }
      };

      applyScrollEntries(false);
      if (focusEl && typeof focusEl.focus === 'function' && focusEl.isConnected !== false) {
        try {
          focusEl.focus({ preventScroll: true });
        } catch {
          try { focusEl.focus(); } catch { }
        }
        if (selection) {
          const maxLen = typeof focusEl.value === 'string' ? focusEl.value.length : null;
          const rawStart = Number(selection.start);
          const rawEnd = Number(selection.end);
          const start = maxLen !== null ? Math.max(0, Math.min(maxLen, rawStart)) : Math.max(0, rawStart);
          const end = maxLen !== null ? Math.max(start, Math.min(maxLen, rawEnd)) : Math.max(start, rawEnd);
          if (typeof focusEl.setSelectionRange === 'function') {
            try {
              focusEl.setSelectionRange(start, end, selection.direction || 'none');
            } catch {
              try { focusEl.setSelectionRange(start, end); } catch { }
            }
          } else {
            try {
              focusEl.selectionStart = start;
              focusEl.selectionEnd = end;
            } catch { }
          }
        }
      }
      applyScrollEntries(false);
      if (scrollSnap && Array.isArray(scrollSnap.entries) && scrollSnap.entries.length > 0 && typeof win?.requestAnimationFrame === 'function') {
        nativeScrollRestoreRafId = win.requestAnimationFrame(() => {
          nativeScrollRestoreRafId = 0;
          if (disposed || pageCtrl.getState().active || profileActive) return;
          applyScrollEntries(true);
        });
      }
    }
    let hoverTipEl = null;
    let hoverTipTarget = null;
    let archiveMenuEl = null;
    let archiveMenuTrigger = null;
    let archiveMenuCleanup = null;
    let themedSelectMenuEl = null;
    let themedSelectTrigger = null;
    let themedSelectCleanup = null;
    let pendingProfileRerender = false;
    let pendingFullPageRerender = false;
    let latestHeatThresholdConfig = null;
    const hasOpenFloatingSelect = () => Boolean(
      themedSelectMenuEl
      || archiveMenuEl
      || modelSpeedCompareCtrl?.hasOpenPopover?.()
      || modelSpeedCompareCtrl?.isInteracting?.()
    );
    let ignoreNextDocClick = false;

    const pageCtrl = createContextInsightsPageController({
      lang,
      initialDateRange: deps.initialDateRange || 'all',
      onRouteChange: (ev) => {
        if (ev?.active) {
          if (profileActive) closeProfileHome({ viaSwitch: true });
          presentFullPage();
        } else {
          hideFullPage({ viaNativeNav: Boolean(ev?.viaNativeNav), viaSwitch: Boolean(ev?.viaSwitch) });
        }
        deps.onRouteChange?.(ev);
      },
      onFiltersChanged: () => {
        if (pageCtrl.getState().active) renderFullPage();
      }
    });

    function muteOtherSidebarItems() {
      if (!boundSidebarContainer) return;
      boundSidebarContainer.setAttribute?.('data-ag-insights-active', 'true');
      const items = Array.from(boundSidebarContainer.querySelectorAll?.(
        'button, a, [role="button"], [role="listitem"], [data-session-id], [data-cascade-id], [data-testid*="conversation"], a[href*="/c/"], .left-nav-item'
      ) || []);
      for (const item of items) {
        if (!item || item === sidebarBtnEl || item.id === 'ag-sidebar-community-btn') continue;
        const hadAriaCurrent = item.getAttribute?.('aria-current');
        const hadAriaSelected = item.getAttribute?.('aria-selected');
        const hadDataActive = item.getAttribute?.('data-active');
        const activeClasses = ['bg-sidebar-secondary', 'bg-sidebar-accent', 'bg-accent', 'bg-secondary', 'active', 'is-active', 'selected']
          .filter((c) => item.classList?.contains?.(c));
        const isSessionItem = Boolean(
          item.getAttribute?.('data-session-id') != null
          || item.getAttribute?.('data-cascade-id') != null
          || (String(item.tagName || '').toUpperCase() === 'A' && String(item.getAttribute?.('href') || '').includes('/c/'))
        );
        if (hadAriaCurrent === 'page' || hadAriaSelected === 'true' || hadDataActive === 'true' || activeClasses.length > 0 || isSessionItem) {
          item.setAttribute?.('data-ag-si-muted', 'true');
          if (hadAriaCurrent) item.setAttribute?.('data-ag-si-prev-current', hadAriaCurrent);
          if (hadAriaSelected) item.setAttribute?.('data-ag-si-prev-selected', hadAriaSelected);
          if (hadDataActive) item.setAttribute?.('data-ag-si-prev-active', hadDataActive);
          if (activeClasses.length > 0) {
            item.setAttribute?.('data-ag-si-prev-cls', activeClasses.join(' '));
            for (const c of activeClasses) item.classList?.remove?.(c);
          }
          if (hadAriaCurrent === 'page') item.setAttribute?.('aria-current', 'false');
          if (hadAriaSelected === 'true') item.setAttribute?.('aria-selected', 'false');
          if (hadDataActive === 'true') item.setAttribute?.('data-active', 'false');
        }
      }
    }

    function restoreMutedSidebarItems(restorePreviousHighlight) {
      if (!boundSidebarContainer) return;
      boundSidebarContainer.removeAttribute?.('data-ag-insights-active');
      const muted = Array.from(boundSidebarContainer.querySelectorAll?.('[data-ag-si-muted="true"]') || []);
      for (const item of muted) {
        const prevCur = item.getAttribute?.('data-ag-si-prev-current');
        const prevSel = item.getAttribute?.('data-ag-si-prev-selected');
        const prevAct = item.getAttribute?.('data-ag-si-prev-active');
        const prevCls = item.getAttribute?.('data-ag-si-prev-cls') || '';
        item.removeAttribute?.('data-ag-si-muted');
        item.removeAttribute?.('data-ag-si-prev-current');
        item.removeAttribute?.('data-ag-si-prev-selected');
        item.removeAttribute?.('data-ag-si-prev-active');
        item.removeAttribute?.('data-ag-si-prev-cls');
        if (restorePreviousHighlight) {
          if (prevCur) item.setAttribute?.('aria-current', prevCur);
          if (prevSel) item.setAttribute?.('aria-selected', prevSel);
          if (prevAct) item.setAttribute?.('data-active', prevAct);
          for (const c of prevCls.split(/\s+/).filter(Boolean)) item.classList?.add?.(c);
        }
      }
    }

    function parseCssLuminance(colorStr) {
      try {
        const raw = String(colorStr || '').trim();
        if (!raw) return null;
        let r = null, g = null, b = null;
        const hex = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        if (hex) {
          const full = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
          const num = parseInt(full, 16);
          r = (num >> 16) & 255; g = (num >> 8) & 255; b = num & 255;
        } else {
          const rgb = raw.match(/rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)/i);
          if (!rgb) return null;
          r = Number(rgb[1]); g = Number(rgb[2]); b = Number(rgb[3]);
        }
        const toLin = (v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
      } catch { return null; }
    }

    let lastResolvedThemeCache = { sig: '', ts: 0, isLight: false };
    let lastBtnSafetyCache = {
      btn: null,
      sig: '',
      ts: 0,
      fgValid: false,
      secFgValid: false,
      hasHostSbSec: false,
      hasHostSbMuted: false
    };

    let cachedMeterRootEl = null;
    function findHostNodeByIdSkippingOverlays(targetId) {
      if (!doc || !targetId) return null;
      if (targetId === 'ag-context-meter' && cachedMeterRootEl && cachedMeterRootEl.isConnected !== false && cachedMeterRootEl.id === targetId) {
        return cachedMeterRootEl;
      }
      const root = doc.body || doc.documentElement;
      if (!root || !Array.isArray(root.children)) {
        const hit = doc.getElementById?.(targetId) || null;
        if (targetId === 'ag-context-meter') cachedMeterRootEl = hit;
        return hit;
      }
      const stack = [root];
      while (stack.length) {
        const cur = stack.pop();
        if (!cur || cur === pageEl || cur === profileEl) continue;
        const cid = cur.id || cur.getAttribute?.('id') || '';
        if (cid === targetId) {
          if (targetId === 'ag-context-meter') cachedMeterRootEl = cur;
          return cur;
        }
        if (cid === INSIGHTS_FULLPAGE_ID || cid === PROFILE_HOME_PAGE_ID || cid === COMMUNITY_FULLPAGE_ID) continue;
        const kids = cur.children;
        if (kids && kids.length) {
          for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
        }
      }
      return null;
    }

    function walkHostSkippingOverlays(startNode, visitor) {
      const root = startNode || doc?.body || doc?.documentElement;
      if (!root) return;
      if (!Array.isArray(root.children) && typeof root.querySelectorAll === 'function') {
        for (const el of Array.from(root.querySelectorAll('*') || [])) {
          if (el === pageEl || el === profileEl || pageEl?.contains?.(el) || profileEl?.contains?.(el)) continue;
          visitor(el);
        }
        return;
      }
      const stack = [root];
      while (stack.length) {
        const cur = stack.pop();
        if (!cur || cur === pageEl || cur === profileEl) continue;
        const cid = cur.id || cur.getAttribute?.('id') || '';
        if (cid === INSIGHTS_FULLPAGE_ID || cid === PROFILE_HOME_PAGE_ID || cid === COMMUNITY_FULLPAGE_ID) continue;
        if (cur !== root) visitor(cur);
        const kids = cur.children;
        if (kids && kids.length) {
          for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
        }
      }
    }

    function readZeroReflowThemeSig() {
      const de = doc?.documentElement;
      const body = doc?.body;
      const meter = findHostNodeByIdSkippingOverlays('ag-context-meter');
      return [
        meter?.getAttribute?.('data-panel-tone') || '',
        meter?.getAttribute?.('data-theme') || '',
        de?.style?.getPropertyValue?.('--ag-custom-panel-bg') || '',
        de?.getAttribute?.('data-theme') || '',
        de?.className || '',
        body?.getAttribute?.('data-theme') || '',
        body?.className || ''
      ].join('|');
    }

    function resolvePageLightTheme() {
      try {
        const de = doc?.documentElement;
        const meter = findHostNodeByIdSkippingOverlays('ag-context-meter');
        const panelTone = meter?.getAttribute?.('data-panel-tone');
        if (panelTone === 'light' || panelTone === 'dark') return panelTone === 'light';
        const panelBg = de?.style?.getPropertyValue?.('--ag-custom-panel-bg');
        if (panelBg && typeof prefersDarkPanelInk === 'function' && typeof normalizeHex === 'function') {
          const bg = normalizeHex(panelBg);
          if (bg) return prefersDarkPanelInk(bg);
        }
        const panelLum = panelBg ? parseCssLuminance(panelBg) : null;
        if (panelLum != null) return panelLum > 0.35;
        const meterMode = meter?.getAttribute?.('data-theme');
        if (meterMode === 'light' || meterMode === 'dark') return meterMode === 'light';
        const body = doc?.body;
        const attr = String(de?.getAttribute?.('data-theme') || body?.getAttribute?.('data-theme') || '').toLowerCase();
        if (attr === 'light' || attr === 'dark') return attr === 'light';
        const cls = `${de?.className || ''} ${body?.className || ''}`.toLowerCase();
        if (/(^|\s)(light|theme-light|vscode-light)(\s|$)/.test(cls)) return true;
        if (/(^|\s)(dark|theme-dark|vscode-dark)(\s|$)/.test(cls)) return false;
        const now = Date.now();
        const themeSig = readZeroReflowThemeSig();
        if (lastResolvedThemeCache.sig === themeSig && (now - lastResolvedThemeCache.ts) < SIDEBAR_NAV_STYLE_TTL_MS) {
          return lastResolvedThemeCache.isLight;
        }
        let resolvedLight = false;
        let hit = false;
        const vars = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(de) : null;
        const bgVar = vars?.getPropertyValue?.('--background') || '';
        const lumVar = parseCssLuminance(bgVar);
        if (lumVar != null) {
          resolvedLight = lumVar > 0.35;
          hit = true;
        }
        if (!hit) {
          const bodyBg = body && typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(body).backgroundColor : '';
          const lumBody = parseCssLuminance(bodyBg);
          if (lumBody != null) {
            resolvedLight = lumBody > 0.35;
            hit = true;
          }
        }
        if (!hit && typeof win?.matchMedia === 'function') {
          resolvedLight = Boolean(win.matchMedia('(prefers-color-scheme: light)')?.matches);
        }
        lastResolvedThemeCache = { sig: themeSig, ts: now, isLight: resolvedLight };
        return resolvedLight;
      } catch { }
      return false;
    }

    function syncSidebarBtnThemeSafety(btn, isLightOverride = null) {
      if (!btn || !btn.style) return;
      try {
        const isLight = typeof isLightOverride === 'boolean' ? isLightOverride : resolvePageLightTheme();
        btn.setAttribute?.('data-ag-si-theme', isLight ? 'light' : 'dark');
        btn.style.removeProperty?.('--ag-si-inactive-color');
        btn.style.removeProperty?.('--ag-si-inactive-opacity');
        btn.style.removeProperty?.('--ag-si-active-bg');
        btn.style.removeProperty?.('--ag-si-active-color');
        btn.style.removeProperty?.('--ag-si-hover-bg');

        const now = Date.now();
        const safetySig = `${isLight ? '1' : '0'}|${readZeroReflowThemeSig()}|${btn.className || ''}`;
        let fgValid = false;
        let secFgValid = false;
        let hasHostSbSec = false;
        let hasHostSbMuted = false;

        if (
          lastBtnSafetyCache.btn === btn
          && lastBtnSafetyCache.sig === safetySig
          && (now - lastBtnSafetyCache.ts) < SIDEBAR_NAV_STYLE_TTL_MS
        ) {
          fgValid = lastBtnSafetyCache.fgValid;
          secFgValid = lastBtnSafetyCache.secFgValid;
          hasHostSbSec = lastBtnSafetyCache.hasHostSbSec;
          hasHostSbMuted = lastBtnSafetyCache.hasHostSbMuted;
        } else {
          const cs = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(btn) : null;
          const hostFg = cs?.getPropertyValue?.('--foreground')?.trim() || '';
          const hostSecFg = cs?.getPropertyValue?.('--secondary-foreground')?.trim() || '';
          const hostSbSec = cs?.getPropertyValue?.('--sidebar-secondary')?.trim() || '';
          const hostSbMuted = cs?.getPropertyValue?.('--sidebar-muted')?.trim() || '';

          const fgLum = parseCssLuminance(hostFg);
          const secFgLum = parseCssLuminance(hostSecFg);
          fgValid = Boolean(hostFg) && (fgLum == null ? true : (isLight ? fgLum < 0.45 : fgLum > 0.45));
          secFgValid = Boolean(hostSecFg) && (secFgLum == null ? true : (isLight ? secFgLum < 0.55 : secFgLum > 0.35));
          hasHostSbSec = Boolean(hostSbSec && hostSbSec !== 'transparent' && hostSbSec !== 'rgba(0, 0, 0, 0)');
          hasHostSbMuted = Boolean(hostSbMuted && hostSbMuted !== 'transparent' && hostSbMuted !== 'rgba(0, 0, 0, 0)');
          lastBtnSafetyCache = {
            btn,
            sig: safetySig,
            ts: now,
            fgValid,
            secFgValid,
            hasHostSbSec,
            hasHostSbMuted
          };
        }

        if (fgValid) {
          btn.style.removeProperty?.('--ag-si-resolved-active-color');
        } else {
          btn.style.setProperty?.('--ag-si-resolved-active-color', isLight ? '#0a0a0c' : '#f4f4f5');
        }
        if (secFgValid) {
          btn.style.removeProperty?.('--ag-si-resolved-inactive-color');
        } else {
          btn.style.setProperty?.('--ag-si-resolved-inactive-color', isLight ? '#3f3f46' : '#a1a1aa');
        }
        if (hasHostSbSec) {
          btn.style.removeProperty?.('--ag-si-resolved-active-bg');
        } else {
          btn.style.setProperty?.('--ag-si-resolved-active-bg', isLight ? 'rgba(10, 10, 12, 0.08)' : 'rgba(255, 255, 255, 0.09)');
        }
        if (hasHostSbMuted) {
          btn.style.removeProperty?.('--ag-si-resolved-hover-bg');
        } else {
          btn.style.setProperty?.('--ag-si-resolved-hover-bg', isLight ? 'rgba(10, 10, 12, 0.045)' : 'rgba(255, 255, 255, 0.055)');
        }
      } catch { }
    }

    function syncPageThemeAttribute(pg, isLight) {
      if (!pg || !pg.setAttribute) return;
      const nextVal = isLight ? 'light' : 'dark';
      if (pg.getAttribute?.('data-ag-page-theme') !== nextVal) {
        pg.setAttribute('data-ag-page-theme', nextVal);
        if (pg === profileEl) pg.querySelector?.('.ag-ph-billing')?.setAttribute('data-theme', nextVal);
        if (pg === profileEl && profileHeatmapCtrl && typeof profileHeatmapCtrl.update === 'function') {
          try { profileHeatmapCtrl.update(undefined, { theme: nextVal }); } catch { }
        }
        if (pg === pageEl && modelSpeedCompareCtrl && typeof modelSpeedCompareCtrl.update === 'function') {
          try { modelSpeedCompareCtrl.update({ theme: nextVal }); } catch { }
        }
      }
    }

    let pageThemeObserver = null;
    let lastPageThemeObsSig = '';
    let lastOverlayPageBgCache = { sig: '', ts: 0, hostEl: null, bg: '' };
    function ensurePageThemeObserver() {
      if (pageThemeObserver) return;
      try {
        const Obs = win?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
        if (!Obs || !doc?.documentElement) return;
        const readThemeSig = () => `${doc.documentElement?.getAttribute?.('data-theme') || ''}|${doc.documentElement?.className || ''}|${doc.body?.getAttribute?.('data-theme') || ''}|${doc.body?.className || ''}`;
        lastPageThemeObsSig = readThemeSig();
        pageThemeObserver = new Obs(() => {
          if (disposed) return;
          if (isDocumentHidden()) {
            pendingHiddenSync = true;
            pendingHiddenTasks.theme = true;
            pendingHiddenTasks.layout = true;
            return;
          }
          const nextSig = readThemeSig();
          if (nextSig === lastPageThemeObsSig) return;
          lastPageThemeObsSig = nextSig;
          lastResolvedThemeCache.ts = 0;
          lastBtnSafetyCache.ts = 0;
          lastOverlayPageBgCache.ts = 0;
          if (doc && doc.__agTitlebarMaskStyleCache) doc.__agTitlebarMaskStyleCache.ts = 0;
          const light = resolvePageLightTheme();
          if (sidebarBtnEl) syncSidebarBtnThemeSafety(sidebarBtnEl, light);
          for (const pg of [pageEl, profileEl]) {
            if (!pg) continue;
            syncPageThemeAttribute(pg, light);
            try { ensureOverlayHostPosition(pg); } catch { }
          }
          try {
            const clNode = doc?.getElementById?.(COMMUNITY_FULLPAGE_ID);
            if (pageCtrl.getState().active || profileActive || (clNode && clNode.isConnected !== false && !clNode.hidden)) {
              syncStandaloneTitlebarMask(doc, win, { active: true, sidebarContainer: boundSidebarContainer });
            }
          } catch { }
        });
        pageThemeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
        if (doc.body) {
          pageThemeObserver.observe(doc.body, { attributes: true, attributeFilter: ['data-theme', 'class'] });
        }
      } catch { }
    }

    function ensureOverlayHostPosition(pg) {
      if (!pg || !mainHostEl) return;
      const isLight = resolvePageLightTheme();
      syncPageThemeAttribute(pg, isLight);
      if (sidebarBtnEl) syncSidebarBtnThemeSafety(sidebarBtnEl, isLight);
      ensurePageThemeObserver();
      try {
        const rect = computeMainContentRect(doc, win, boundSidebarContainer);
        const vwNow = Math.max(0, Math.round(Number(win?.innerWidth || doc?.documentElement?.clientWidth || 0) || 0));
        const vhNow = Math.max(0, Math.round(Number(win?.innerHeight || doc?.documentElement?.clientHeight || 0) || 0));
        if (pg.style) {
          if (rect.width > 0 && rect.height > 0) {
            pg.style.setProperty('position', 'fixed', 'important');
            pg.style.setProperty('inset', 'auto', 'important');
            pg.style.setProperty('left', `${rect.left}px`, 'important');
            pg.style.setProperty('top', `${rect.top}px`, 'important');
            if (vwNow > 0) {
              pg.style.setProperty('right', '0px', 'important');
              pg.style.setProperty('width', 'auto', 'important');
              pg.style.setProperty('max-width', 'none', 'important');
            } else {
              pg.style.setProperty('right', 'auto', 'important');
              pg.style.setProperty('width', `${rect.width}px`, 'important');
              pg.style.setProperty('max-width', `${rect.width}px`, 'important');
            }
            if (vhNow > 0) {
              pg.style.setProperty('bottom', '0px', 'important');
              pg.style.setProperty('height', 'auto', 'important');
            } else {
              pg.style.setProperty('bottom', '0px', 'important');
              pg.style.setProperty('height', `${rect.height}px`, 'important');
            }
            pg.style.setProperty('z-index', '40', 'important');
            pg.style.setProperty('--ag-si-left', `${rect.left}px`);
            pg.style.setProperty('--ag-si-top', `${rect.top}px`);
            pg.style.setProperty('--ag-si-float-inset-top', `${rect.floatInsetTop || 0}px`);
            pg.style.setProperty('--ag-si-win-controls-inset-top', `${rect.windowControlsInsetTop || 0}px`);
          } else {
            pg.style.setProperty('position', 'fixed', 'important');
            pg.style.setProperty('inset', 'auto', 'important');
            pg.style.setProperty('left', `${rect.left}px`, 'important');
            pg.style.setProperty('top', `${rect.top}px`, 'important');
            pg.style.setProperty('right', '0px', 'important');
            pg.style.setProperty('bottom', '0px', 'important');
            pg.style.setProperty('width', 'auto', 'important');
            pg.style.setProperty('max-width', 'none', 'important');
            pg.style.setProperty('height', 'auto', 'important');
            pg.style.setProperty('z-index', '40', 'important');
            pg.style.setProperty('--ag-si-left', `${rect.left}px`);
            pg.style.setProperty('--ag-si-top', `${rect.top}px`);
            pg.style.setProperty('--ag-si-float-inset-top', '0px');
            pg.style.setProperty('--ag-si-win-controls-inset-top', `${rect.windowControlsInsetTop || 0}px`);
          }
          let pageBg = isLight ? '#ffffff' : '#151518';
          const normColorFn = typeof normalizeHex === 'function' ? normalizeHex : null;
          const resolveMatchedThemeColor = (rawVal, allowAnyTone = false) => {
            const rawStr = String(rawVal || '').trim();
            if (!rawStr || rawStr === 'transparent' || rawStr === 'rgba(0, 0, 0, 0)') return '';
            const normHex = normColorFn ? normColorFn(rawStr) : null;
            if (normColorFn && !normHex) return '';
            if (!normColorFn && /^rgba\(/i.test(rawStr) && !/,\s*1\s*\)$/.test(rawStr)) return '';
            const candidate = normHex || rawStr;
            if (allowAnyTone) return candidate;
            if (normHex && typeof isColorMatchingThemeTone === 'function') {
              return isColorMatchingThemeTone(normHex, isLight) ? candidate : '';
            }
            const lum = parseCssLuminance(candidate);
            const matchesTheme = lum == null ? true : (isLight ? lum > 0.35 : lum <= 0.55);
            return matchesTheme ? candidate : '';
          };
          try {
            const meterHostEl = doc?.getElementById?.('ag-context-meter') || null;
            const customBgRaw = pg.style?.getPropertyValue?.('--ag-custom-panel-bg')
              || meterHostEl?.style?.getPropertyValue?.('--ag-custom-panel-bg')
              || doc?.documentElement?.style?.getPropertyValue?.('--ag-custom-panel-bg')
              || (!meterHostEl && win?.__AGContextMeterSettings?.uiPreferences?.customColors?.panelBg)
              || '';
            const customBgResolved = resolveMatchedThemeColor(customBgRaw, true);
            const inlineHostBg = resolveMatchedThemeColor(
              pg.style?.getPropertyValue?.('--ag-host-bg')
              || meterHostEl?.style?.getPropertyValue?.('--ag-host-bg')
              || doc?.documentElement?.style?.getPropertyValue?.('--ag-host-bg')
            );
            const inlineThemedBg = resolveMatchedThemeColor(
              doc?.documentElement?.style?.getPropertyValue?.('--ag-host-theme-bg')
            );
            if (customBgResolved || inlineHostBg || inlineThemedBg) {
              pageBg = customBgResolved || inlineHostBg || inlineThemedBg;
            } else {
              const nowBgTs = Date.now();
              const bgCacheSig = `${isLight ? '1' : '0'}|${readZeroReflowThemeSig()}|${pg.style?.getPropertyValue?.('--ag-host-bg') || ''}|${meterHostEl?.style?.getPropertyValue?.('--ag-host-bg') || ''}|${doc?.documentElement?.style?.getPropertyValue?.('--ag-host-bg') || ''}|${doc?.documentElement?.style?.getPropertyValue?.('--background') || ''}`;
              if (
                lastOverlayPageBgCache.sig === bgCacheSig
                && lastOverlayPageBgCache.hostEl === (rect.hostEl || null)
                && (nowBgTs - lastOverlayPageBgCache.ts) < SIDEBAR_NAV_STYLE_TTL_MS
                && lastOverlayPageBgCache.bg
              ) {
                pageBg = lastOverlayPageBgCache.bg;
              } else {
                const rootCsEarly = typeof win?.getComputedStyle === 'function' && doc?.documentElement
                  ? win.getComputedStyle(doc.documentElement)
                  : null;
                const hostBgDirect = resolveMatchedThemeColor(rootCsEarly?.getPropertyValue?.('--ag-host-bg'));
                const themedBg = resolveMatchedThemeColor(rootCsEarly?.getPropertyValue?.('--ag-host-theme-bg'));
                if (hostBgDirect || themedBg) {
                  pageBg = hostBgDirect || themedBg;
                } else {
                  let sampledBg = '';
                  if (typeof win?.getComputedStyle === 'function') {
                    const probeChain = [];
                    const pushNode = (n) => { if (n && !probeChain.includes(n)) probeChain.push(n); };
                    let cur = rect.hostEl || null;
                    let hops = 0;
                    while (cur && hops < 16) {
                      if (cur !== pg) pushNode(cur);
                      cur = cur.parentElement;
                      hops++;
                    }
                    pushNode(doc?.body);
                    pushNode(doc?.documentElement);
                    for (const node of probeChain) {
                      const cs = win.getComputedStyle(node);
                      const hit = resolveMatchedThemeColor(cs?.backgroundColor);
                      if (hit) {
                        sampledBg = hit;
                        break;
                      }
                    }
                    const rootCs = rootCsEarly || (doc?.documentElement ? win.getComputedStyle(doc.documentElement) : null);
                    const bodyCs = doc?.body ? win.getComputedStyle(doc.body) : null;
                    const cssBgVar = resolveMatchedThemeColor(
                      doc?.documentElement?.style?.getPropertyValue?.('--background')
                      || rootCs?.getPropertyValue?.('--background')
                      || bodyCs?.getPropertyValue?.('--background')
                      || rootCs?.getPropertyValue?.('--editor-background')
                      || rootCs?.getPropertyValue?.('--sidebar')
                    );
                    if (sampledBg) {
                      pageBg = sampledBg;
                    } else if (cssBgVar) {
                      pageBg = cssBgVar;
                    }
                  }
                }
                lastOverlayPageBgCache = { sig: bgCacheSig, ts: nowBgTs, hostEl: rect.hostEl || null, bg: pageBg };
              }
            }
          } catch { }
          pg.style.setProperty('--ag-si-page-bg', pageBg);
          pg.setAttribute('data-sidebar-collapsed', rect.sidebarCollapsed ? 'true' : 'false');
          pg.setAttribute('data-native-sidebar-toggle', rect.hasNativeSidebarToggle ? 'true' : 'false');
          pg.setAttribute('data-ag-main-rect-source', rect.source || 'fallback');
        }
        ensureLayoutObservers(rect);
      } catch { }
    }

    function releaseMainHostPositionIfIdle() {
      if (pageCtrl.getState().active || profileActive) return;
      if (mainHostEl && mainHostEl.style && savedMainHostPos !== null) {
        mainHostEl.style.position = savedMainHostPos;
        savedMainHostPos = null;
      }
    }

    let hoverTipScrollSurface = null;
    let hoverTipScrollTop = 0;
    let hoverTipScrollLeft = 0;
    let hoverTipGeomDirty = true;
    let hoverTipSizeCache = { width: 0, height: 0, text: '' };
    let hoverTipAnchorCache = { target: null, rect: null };
    let hoverTipViewportCache = { width: 0, height: 0 };
    let hoverTipRafId = 0;
    let hoverTipPendingCoords = null;
    let sashRafId = 0;

    function invalidateHoverTipGeomCache() {
      hoverTipGeomDirty = true;
      hoverTipAnchorCache = { target: null, rect: null };
    }

    function cancelHoverTipRaf() {
      if (hoverTipRafId) {
        try { win?.cancelAnimationFrame?.(hoverTipRafId); } catch { }
        hoverTipRafId = 0;
      }
      hoverTipPendingCoords = null;
    }

    function hideHoverTip() {
      cancelHoverTipRaf();
      hoverTipTarget = null;
      hoverTipScrollSurface = null;
      hoverTipAnchorCache = { target: null, rect: null };
      if (hoverTipEl) {
        hoverTipEl.classList?.remove?.('is-visible');
        hoverTipEl.setAttribute?.('aria-hidden', 'true');
        hoverTipEl.hidden = true;
        hoverTipEl.style.display = 'none';
      }
    }

    function applyHoverTipTransform(clientX, clientY) {
      if (!hoverTipEl || hoverTipEl.style.display === 'none') return;
      const pad = 8;
      if (hoverTipGeomDirty || !(hoverTipViewportCache.width > 0)) {
        hoverTipViewportCache.width = Number(win?.innerWidth || 0);
        hoverTipViewportCache.height = Number(win?.innerHeight || 0);
      }
      const vw = hoverTipViewportCache.width;
      const vh = hoverTipViewportCache.height;
      const tipW = hoverTipSizeCache.width > 0 ? hoverTipSizeCache.width : 180;
      const tipH = hoverTipSizeCache.height > 0 ? hoverTipSizeCache.height : 48;
      const anchor = hoverTipAnchorCache.rect;
      const rawX = Number.isFinite(clientX) ? clientX : (Number.isFinite(anchor?.left) ? anchor.left : pad);
      const rawY = Number.isFinite(clientY) ? clientY : (Number.isFinite(anchor?.bottom) ? anchor.bottom : pad);
      let left = rawX + 14;
      let top = rawY + 14;
      if (vw > 0 && left + tipW > vw - pad) left = rawX - tipW - 12;
      if (vh > 0 && top + tipH > vh - pad) {
        const flipAnchorY = Number.isFinite(clientY) ? clientY : (Number.isFinite(anchor?.top) ? anchor.top : rawY);
        top = flipAnchorY - tipH - 12;
      }
      const maxLeft = vw > 0 ? Math.max(0, vw - tipW - pad) : Number.POSITIVE_INFINITY;
      const maxTop = vh > 0 ? Math.max(0, vh - tipH - pad) : Number.POSITIVE_INFINITY;
      const minLeft = Math.min(pad, maxLeft);
      const minTop = Math.min(pad, maxTop);
      const clampedLeft = Math.round(Math.max(minLeft, Math.min(maxLeft, Number.isFinite(left) ? left : minLeft)));
      const clampedTop = Math.round(Math.max(minTop, Math.min(maxTop, Number.isFinite(top) ? top : minTop)));
      hoverTipEl.style.transform = `translate3d(${clampedLeft}px, ${clampedTop}px, 0)`;
    }

    function positionHoverTip(ev, opts = {}) {
      if (!hoverTipEl || hoverTipEl.style.display === 'none') return;
      const cx = Number.isFinite(ev?.clientX) ? ev.clientX : undefined;
      const cy = Number.isFinite(ev?.clientY) ? ev.clientY : undefined;
      const hasPointerCoords = cx !== undefined && cy !== undefined;
      const text = opts.text !== undefined ? opts.text : (hoverTipEl.textContent || '');
      const needTipMeasure = Boolean(opts.measure || hoverTipGeomDirty || hoverTipSizeCache.text !== text || !(hoverTipSizeCache.width > 0));
      const needAnchorMeasure = Boolean(!hasPointerCoords && hoverTipTarget && (opts.measure || hoverTipAnchorCache.target !== hoverTipTarget));

      const runMeasureAndPlace = (px, py) => {
        if (!hoverTipEl || hoverTipEl.style.display === 'none') return;
        if (needTipMeasure) {
          const rect = typeof hoverTipEl.getBoundingClientRect === 'function' ? hoverTipEl.getBoundingClientRect() : null;
          hoverTipSizeCache = {
            width: (rect && Number.isFinite(rect.width) && rect.width > 0) ? rect.width : 180,
            height: (rect && Number.isFinite(rect.height) && rect.height > 0) ? rect.height : 48,
            text
          };
          hoverTipViewportCache.width = Number(win?.innerWidth || 0);
          hoverTipViewportCache.height = Number(win?.innerHeight || 0);
          hoverTipGeomDirty = false;
        }
        if (needAnchorMeasure && hoverTipTarget) {
          const aRect = hoverTipTarget?.getBoundingClientRect?.() || null;
          hoverTipAnchorCache = {
            target: hoverTipTarget,
            rect: aRect ? { left: aRect.left, top: aRect.top, right: aRect.right, bottom: aRect.bottom, width: aRect.width, height: aRect.height } : null
          };
        }
        applyHoverTipTransform(px, py);
      };

      if (opts.immediate || typeof win?.requestAnimationFrame !== 'function') {
        runMeasureAndPlace(cx, cy);
        return;
      }
      hoverTipPendingCoords = { cx, cy, needTipMeasure, needAnchorMeasure };
      if (hoverTipRafId) return;
      hoverTipRafId = win.requestAnimationFrame(() => {
        hoverTipRafId = 0;
        const coords = hoverTipPendingCoords;
        hoverTipPendingCoords = null;
        if (!coords || !hoverTipTarget) return;
        if (coords.needTipMeasure || coords.needAnchorMeasure) {
          runMeasureAndPlace(coords.cx, coords.cy);
        } else {
          applyHoverTipTransform(coords.cx, coords.cy);
        }
      });
    }

    function showHoverTip(target, ev) {
      const text = String(target?.getAttribute?.('data-tip') || '').trim();
      if (!text) {
        hideHoverTip();
        return;
      }
      const surface = target.closest?.('[data-ag-page-theme]') || null;
      const nextScrollTop = surface ? (surface.scrollTop || 0) : 0;
      const nextScrollLeft = surface ? (surface.scrollLeft || 0) : 0;
      const nextTheme = surface?.getAttribute?.('data-ag-page-theme') === 'light' ? 'light' : 'dark';
      const hasCoords = Number.isFinite(ev?.clientX) && Number.isFinite(ev?.clientY);
      if (!hasCoords && hoverTipAnchorCache.target !== target) {
        const aRect = target?.getBoundingClientRect?.() || null;
        hoverTipAnchorCache = {
          target,
          rect: aRect ? { left: aRect.left, top: aRect.top, right: aRect.right, bottom: aRect.bottom, width: aRect.width, height: aRect.height } : null
        };
      }

      if (!hoverTipEl) {
        hoverTipEl = doc.createElement('div');
        hoverTipEl.id = 'ag-ci-hover-tip';
        hoverTipEl.setAttribute('role', 'tooltip');
        hoverTipEl.setAttribute('aria-hidden', 'true');
        hoverTipEl.hidden = true;
        hoverTipEl.setAttribute('data-ag-plugin-i18n', 'true');
        hoverTipEl.classList?.add?.('ag-i18n-skip-editor-instance');
        (doc.body || pageEl).appendChild(hoverTipEl);
      }
      const sameTarget = hoverTipTarget === target && hoverTipEl.style.display === 'block' && !hoverTipEl.hidden && hoverTipSizeCache.text === text;
      hoverTipTarget = target;
      hoverTipScrollSurface = surface;
      hoverTipScrollTop = nextScrollTop;
      hoverTipScrollLeft = nextScrollLeft;

      if (hoverTipEl.getAttribute?.('data-theme') !== nextTheme) {
        hoverTipEl.setAttribute('data-theme', nextTheme);
      }
      if (!sameTarget) {
        hoverTipEl.textContent = text;
        hoverTipEl.hidden = false;
        hoverTipEl.setAttribute('aria-hidden', 'false');
        hoverTipEl.style.display = 'block';
        hoverTipEl.classList?.add?.('is-visible');
      }
      positionHoverTip(ev, { measure: !sameTarget, immediate: true, text });
    }

    function onPagePointerOver(ev) {
      const surface = ev.currentTarget;
      if (!surface || surface.hidden || ev.pointerType === 'touch') return;
      const target = ev.target?.closest?.('[data-tip]');
      if (!target || !surface.contains(target)) {
        hideHoverTip();
        return;
      }
      showHoverTip(target, ev);
    }

    function onPagePointerMove(ev) {
      if (!hoverTipTarget) return;
      const currentTipTarget = ev.target?.closest?.('[data-tip]');
      if (!currentTipTarget || currentTipTarget !== hoverTipTarget) {
        if (currentTipTarget && ev.currentTarget?.contains?.(currentTipTarget)) {
          showHoverTip(currentTipTarget, ev);
        } else {
          hideHoverTip();
        }
        return;
      }
      positionHoverTip(ev, { measure: false, immediate: false });
    }

    function onPagePointerOut(ev) {
      if (!hoverTipTarget) return;
      const related = ev.relatedTarget;
      if (related && hoverTipTarget.contains?.(related)) return;
      hideHoverTip();
    }

    function bindHoverTip(surface) {
      if (!surface || surface.dataset?.agHoverTipBound === 'true') return;
      surface.dataset.agHoverTipBound = 'true';
      surface.addEventListener('pointerover', onPagePointerOver);
      surface.addEventListener('pointermove', onPagePointerMove);
      surface.addEventListener('pointerout', onPagePointerOut);
      surface.addEventListener('pointerleave', hideHoverTip);
      surface.addEventListener('focusin', onPagePointerOver);
      surface.addEventListener('focusout', onPagePointerOut);
      surface.addEventListener('keydown', ev => {
        if (!ev || ev.isComposing || ev.keyCode === 229) return;
        if (ev.key === 'Escape') hideHoverTip();
      });
      surface.addEventListener('scroll', (ev) => {
        if (!hoverTipTarget) return;
        const scroller = ev?.target && typeof ev.target.scrollTop === 'number' ? ev.target : surface;
        if (scroller === hoverTipScrollSurface
          && (scroller.scrollTop || 0) === hoverTipScrollTop
          && (scroller.scrollLeft || 0) === hoverTipScrollLeft) {
          return;
        }
        hideHoverTip();
      }, { passive: true, capture: true });
    }

    function setChartHoverDetails(mark, text, opts = {}) {
      mark.setAttribute('data-tip', text);
      mark.setAttribute('data-ag-chart-hover', '');
      mark.setAttribute('aria-label', text.replace(/\n/g, ' · '));
      const focusable = opts.focusable !== false;
      if (focusable && !mark.hasAttribute('tabindex') && mark.tagName?.toLowerCase() !== 'button') {
        mark.setAttribute('tabindex', '0');
      }
    }

    function closeThemedSelectMenu(opts = {}) {
      if (themedSelectCleanup) {
        try { themedSelectCleanup(); } catch { }
        themedSelectCleanup = null;
      }
      try { themedSelectMenuEl?.remove?.(); } catch { }
      themedSelectMenuEl = null;
      const prevTrigger = themedSelectTrigger;
      themedSelectTrigger = null;
      if (prevTrigger) {
        prevTrigger.setAttribute('aria-expanded', 'false');
        if (opts.restoreFocus && prevTrigger.isConnected !== false) {
          try { prevTrigger.focus(); } catch { }
        }
      }
      if (!opts.skipPendingRerender && !disposed) {
        if (pendingProfileRerender && profileActive && profileEnabled) {
          pendingProfileRerender = false;
          queueMicrotask(() => {
            if (!disposed && profileActive && profileEnabled && !hasOpenFloatingSelect()) {
              try { renderProfileHome(); } catch { }
            }
          });
        }
        if (pendingFullPageRerender && pageCtrl.getState().active) {
          pendingFullPageRerender = false;
          queueMicrotask(() => {
            if (!disposed && pageCtrl.getState().active && !hasOpenFloatingSelect()) {
              try { renderFullPage(); } catch { }
            }
          });
        }
      }
    }

    function createThemedSelect({ items = [], value = 'all', ariaLabel = '', dataAttr = '', extraClass = '', surfaceEl = null, disabled = false, onChange = null } = {}) {
      const normalized = (Array.isArray(items) ? items : []).map((it) => ({
        value: String(it?.value ?? ''),
        label: String(it?.label ?? it?.value ?? '')
      }));
      let currentValue = String(value ?? (normalized[0]?.value || ''));
      if (!normalized.some((it) => it.value === currentValue) && normalized.length) {
        currentValue = normalized[0].value;
      }
      const getCurrentLabel = () => {
        const hit = normalized.find((it) => it.value === currentValue);
        return hit ? hit.label : currentValue;
      };

      const trigger = doc.createElement('button');
      trigger.type = 'button';
      trigger.className = ['ag-ph-select-trigger', extraClass].filter(Boolean).join(' ');
      if (dataAttr) trigger.setAttribute(dataAttr, 'true');
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-expanded', 'false');
      if (ariaLabel) trigger.setAttribute('aria-label', ariaLabel);
      if (disabled) {
        trigger.disabled = true;
        trigger.setAttribute('aria-disabled', 'true');
      }

      const labelEl = doc.createElement('span');
      labelEl.className = 'ag-ph-select-label';
      labelEl.textContent = getCurrentLabel();
      trigger.title = getCurrentLabel();
      trigger.appendChild(labelEl);

      const svgNs = 'http://www.w3.org/2000/svg';
      const caret = doc.createElementNS(svgNs, 'svg');
      caret.setAttribute('viewBox', '0 0 16 16');
      caret.setAttribute('fill', 'none');
      caret.setAttribute('stroke', 'currentColor');
      caret.setAttribute('stroke-width', '1.65');
      caret.setAttribute('stroke-linecap', 'round');
      caret.setAttribute('stroke-linejoin', 'round');
      caret.setAttribute('aria-hidden', 'true');
      caret.setAttribute('class', 'ag-ph-select-caret');
      const caretPath = doc.createElementNS(svgNs, 'path');
      caretPath.setAttribute('d', 'M4.25 6.25L8 10L11.75 6.25');
      caret.appendChild(caretPath);
      trigger.appendChild(caret);

      try {
        Object.defineProperty(trigger, 'value', {
          configurable: true,
          get() { return currentValue; },
          set(nextVal) {
            currentValue = String(nextVal ?? '');
            labelEl.textContent = getCurrentLabel();
            trigger.title = getCurrentLabel();
          }
        });
      } catch { }

      const commitValue = (nextVal) => {
        const v = String(nextVal ?? '');
        const changed = v !== currentValue;
        currentValue = v;
        labelEl.textContent = getCurrentLabel();
        trigger.title = getCurrentLabel();
        closeThemedSelectMenu({ restoreFocus: true, skipPendingRerender: true });
        if (changed && typeof onChange === 'function') {
          onChange(v);
        }
      };

      const openMenu = () => {
        if (trigger.disabled) return;
        if (themedSelectTrigger === trigger && themedSelectMenuEl) {
          closeThemedSelectMenu({ restoreFocus: true });
          return;
        }
        closeArchiveMenu({ skipPendingRerender: true });
        closeThemedSelectMenu({ skipPendingRerender: true });
        if (!doc?.body || !normalized.length) return;

        themedSelectTrigger = trigger;
        trigger.setAttribute('aria-expanded', 'true');

        const menu = doc.createElement('div');
        menu.id = 'ag-themed-select-menu';
        menu.setAttribute('role', 'listbox');
        menu.setAttribute('data-ag-no-drag-surface', 'true');
        menu.setAttribute('data-ag-plugin-i18n', 'true');
        menu.classList?.add?.('ag-i18n-skip-editor-instance');
        if (ariaLabel) menu.setAttribute('aria-label', ariaLabel);
        const surf = surfaceEl || profileEl || pageEl;
        const isLight = surf?.getAttribute?.('data-ag-page-theme') === 'light';
        menu.setAttribute('data-theme', isLight ? 'light' : 'dark');

        const list = doc.createElement('div');
        list.className = 'ag-ts-list';
        const pill = doc.createElement('div');
        pill.className = 'ag-ts-pill';
        list.appendChild(pill);

        const optBtns = [];
        let activeIdx = Math.max(0, normalized.findIndex((it) => it.value === currentValue));

        let optMetricsCache = null;
        const readOptMetrics = () => {
          optMetricsCache = optBtns.map((b) => ({
            top: b.offsetTop || 0,
            height: b.offsetHeight || 0
          }));
        };
        const movePillTo = (idx, animate = true) => {
          const targetBtn = optBtns[idx];
          if (animate && idx === activeIdx && pill.style.opacity === '1') {
            return;
          }
          if (!optMetricsCache) readOptMetrics();
          const m = optMetricsCache?.[idx] || null;
          for (let i = 0; i < optBtns.length; i++) {
            optBtns[i].classList.toggle('is-highlighted', i === idx);
          }
          if (!targetBtn) {
            pill.style.opacity = '0';
            return;
          }
          activeIdx = idx;
          const nextTop = (m && m.height > 0) ? m.top : (targetBtn.offsetTop || 0);
          const nextH = (m && m.height > 0) ? m.height : (targetBtn.offsetHeight || 0);
          const curH = parseFloat(pill.style.height || '0');
          if (!animate) {
            const prevTrans = pill.style.transition;
            pill.style.transition = 'none';
            pill.style.transform = `translate3d(0, ${nextTop}px, 0)`;
            if (Math.abs(curH - nextH) > 0.5) pill.style.height = `${nextH}px`;
            pill.style.opacity = '1';
            if (typeof win?.requestAnimationFrame === 'function') {
              win.requestAnimationFrame(() => { pill.style.transition = prevTrans; });
            } else {
              pill.style.transition = prevTrans;
            }
          } else {
            pill.style.transform = `translate3d(0, ${nextTop}px, 0)`;
            if (Math.abs(curH - nextH) > 0.5) pill.style.height = `${nextH}px`;
            pill.style.opacity = '1';
          }
        };

        normalized.forEach((it, idx) => {
          const opt = doc.createElement('button');
          opt.type = 'button';
          opt.className = 'ag-ts-opt';
          opt.setAttribute('role', 'option');
          opt.setAttribute('data-select-value', it.value);
          opt.setAttribute('aria-selected', it.value === currentValue ? 'true' : 'false');

          const txt = doc.createElement('span');
          txt.className = 'ag-ts-opt-text';
          txt.textContent = it.label;
          opt.appendChild(txt);

          const chk = doc.createElementNS(svgNs, 'svg');
          chk.setAttribute('viewBox', '0 0 24 24');
          chk.setAttribute('fill', 'none');
          chk.setAttribute('stroke', 'currentColor');
          chk.setAttribute('stroke-width', '2.2');
          chk.setAttribute('stroke-linecap', 'round');
          chk.setAttribute('stroke-linejoin', 'round');
          chk.setAttribute('aria-hidden', 'true');
          chk.setAttribute('class', 'ag-ts-check');
          const p = doc.createElementNS(svgNs, 'path');
          p.setAttribute('d', 'M5 13.5L9.5 18L19 7');
          p.setAttribute('pathLength', '1');
          chk.appendChild(p);
          opt.appendChild(chk);

          opt.addEventListener('pointerenter', () => movePillTo(idx, true));
          opt.addEventListener('click', (ev) => {
            ev.stopPropagation();
            commitValue(it.value);
          });
          list.appendChild(opt);
          optBtns.push(opt);
        });

        menu.appendChild(list);
        doc.body.appendChild(menu);
        themedSelectMenuEl = menu;

        const positionMenu = () => {
          if (!themedSelectMenuEl || !themedSelectTrigger) return;
          const rect = themedSelectTrigger.getBoundingClientRect();
          menu.style.minWidth = `${Math.max(168, Math.round(rect.width))}px`;
          const menuRect = menu.getBoundingClientRect();
          const vw = win?.innerWidth || 0;
          const vh = win?.innerHeight || 0;
          const pad = 8;
          let left = rect.right - menuRect.width;
          if (left < pad) left = rect.left;
          if (vw > 0 && left + menuRect.width > vw - pad) left = Math.max(pad, vw - menuRect.width - pad);
          let top = rect.bottom + 6;
          let originY = 'top';
          if (vh > 0 && top + menuRect.height > vh - pad && rect.top - menuRect.height - 6 >= pad) {
            top = rect.top - menuRect.height - 6;
            originY = 'bottom';
          }
          menu.style.left = `${Math.max(pad, Math.round(left))}px`;
          menu.style.top = `${Math.max(pad, Math.round(top))}px`;
          menu.style.transformOrigin = `${originY} right`;
        };

        positionMenu();
        movePillTo(activeIdx, false);

        const scrollHost = surfaceEl || profileEl || pageEl;
        const onDocPointerDown = (ev) => {
          const t = ev?.target;
          if (menu.contains(t) || trigger.contains(t)) return;
          closeThemedSelectMenu();
        };
        const onKeyDown = (ev) => {
          if (!themedSelectMenuEl || !ev || ev.isComposing || ev.keyCode === 229) return;
          const k = ev?.key;
          if (k === 'Escape') {
            ev.preventDefault?.();
            ev.stopPropagation?.();
            ev.stopImmediatePropagation?.();
            closeThemedSelectMenu({ restoreFocus: true });
          } else if (k === 'ArrowDown') {
            ev.preventDefault();
            movePillTo((activeIdx + 1) % optBtns.length, true);
            optBtns[activeIdx]?.scrollIntoView?.({ block: 'nearest' });
          } else if (k === 'ArrowUp') {
            ev.preventDefault();
            movePillTo((activeIdx - 1 + optBtns.length) % optBtns.length, true);
            optBtns[activeIdx]?.scrollIntoView?.({ block: 'nearest' });
          } else if (k === 'Home') {
            ev.preventDefault();
            movePillTo(0, true);
          } else if (k === 'End') {
            ev.preventDefault();
            movePillTo(optBtns.length - 1, true);
          } else if (k === 'Enter' || k === ' ') {
            ev.preventDefault();
            const chosen = normalized[activeIdx];
            if (chosen) commitValue(chosen.value);
          }
        };
        let menuPosRafId = 0;
        const schedulePositionMenu = (checkVisible = false) => {
          const run = () => {
            if (!themedSelectTrigger || themedSelectTrigger.isConnected === false) {
              closeThemedSelectMenu();
              return;
            }
            if (checkVisible) {
              const rect = themedSelectTrigger.getBoundingClientRect();
              const vh = win?.innerHeight || 0;
              if (rect.bottom < 0 || (vh > 0 && rect.top > vh)) {
                closeThemedSelectMenu();
                return;
              }
            }
            positionMenu();
          };
          if (typeof win?.requestAnimationFrame !== 'function') {
            run();
            return;
          }
          if (menuPosRafId) return;
          menuPosRafId = win.requestAnimationFrame(() => {
            menuPosRafId = 0;
            run();
          });
        };
        const onScroll = () => {
          if (!themedSelectTrigger || themedSelectTrigger.isConnected === false) {
            closeThemedSelectMenu();
            return;
          }
          schedulePositionMenu(true);
        };
        const onResize = () => schedulePositionMenu(false);

        doc.addEventListener('pointerdown', onDocPointerDown, true);
        doc.addEventListener('keydown', onKeyDown, true);
        scrollHost?.addEventListener?.('scroll', onScroll, { passive: true });
        win?.addEventListener?.('resize', onResize, { passive: true });

        themedSelectCleanup = () => {
          if (menuPosRafId) {
            try { win?.cancelAnimationFrame?.(menuPosRafId); } catch { }
            menuPosRafId = 0;
          }
          doc.removeEventListener('pointerdown', onDocPointerDown, true);
          doc.removeEventListener('keydown', onKeyDown, true);
          scrollHost?.removeEventListener?.('scroll', onScroll);
          win?.removeEventListener?.('resize', onResize);
        };
      };

      trigger.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openMenu();
      });
      trigger.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          if (themedSelectTrigger !== trigger) openMenu();
        }
      });
      trigger.addEventListener('change', () => {
        if (typeof onChange === 'function') onChange(currentValue);
      });

      return trigger;
    }

    function closeArchiveMenu(opts = {}) {
      closeThemedSelectMenu(opts);
      if (archiveMenuCleanup) {
        try { archiveMenuCleanup(); } catch { }
        archiveMenuCleanup = null;
      }
      try { archiveMenuEl?.remove?.(); } catch { }
      archiveMenuEl = null;
      const prevTrigger = archiveMenuTrigger;
      archiveMenuTrigger = null;
      if (prevTrigger) {
        prevTrigger.setAttribute('aria-expanded', 'false');
        if (opts.restoreFocus && prevTrigger.isConnected !== false) {
          try { prevTrigger.focus(); } catch { }
        }
      }
    }

    function positionArchiveMenu() {
      if (!archiveMenuEl || !archiveMenuTrigger) return;
      const rect = archiveMenuTrigger.getBoundingClientRect();
      const menuRect = archiveMenuEl.getBoundingClientRect();
      const pad = 8;
      const vw = Number(win?.innerWidth || 0);
      const vh = Number(win?.innerHeight || 0);
      const mW = Number.isFinite(menuRect?.width) && menuRect.width > 0 ? menuRect.width : 168;
      const mH = Number.isFinite(menuRect?.height) && menuRect.height > 0 ? menuRect.height : 108;
      let left = (Number(rect?.right) || pad) - mW;
      let top = (Number(rect?.bottom) || pad) + 6;
      if (vh > 0 && top + mH > vh - pad && (Number(rect?.top) || 0) - mH - 6 >= pad) {
        top = (Number(rect?.top) || pad) - mH - 6;
      }
      const maxLeft = vw > 0 ? Math.max(pad, vw - mW - pad) : Number.POSITIVE_INFINITY;
      const maxTop = vh > 0 ? Math.max(pad, vh - mH - pad) : Number.POSITIVE_INFINITY;
      archiveMenuEl.style.left = `${Math.round(Math.max(pad, Math.min(maxLeft, Number.isFinite(left) ? left : pad)))}px`;
      archiveMenuEl.style.top = `${Math.round(Math.max(pad, Math.min(maxTop, Number.isFinite(top) ? top : pad)))}px`;
    }

    function openArchiveMenu(trigger, copy, current) {
      closeArchiveMenu();
      if (!doc?.body || !trigger) return;
      archiveMenuTrigger = trigger;
      trigger.setAttribute('aria-expanded', 'true');
      const menu = doc.createElement('div');
      menu.id = 'ag-ci-archive-menu';
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('data-ag-no-drag-surface', 'true');
      menu.setAttribute('data-ag-plugin-i18n', 'true');
      menu.classList?.add?.('ag-i18n-skip-editor-instance');
      menu.setAttribute('data-theme', pageEl?.getAttribute?.('data-ag-page-theme') === 'light' ? 'light' : 'dark');
      const options = [
        ['all', copy.archiveAll],
        ['active', copy.archiveActive],
        ['archived', copy.archiveOnly]
      ];
      for (const [value, label] of options) {
        const option = doc.createElement('button');
        option.type = 'button';
        option.className = 'ag-ci-menu-option';
        option.setAttribute('role', 'option');
        option.setAttribute('data-archive-value', value);
        option.setAttribute('aria-selected', archiveFilter === value ? 'true' : 'false');
        const text = doc.createElement('span');
        text.textContent = label;
        const check = doc.createElement('span');
        check.className = 'ag-ci-menu-check';
        check.textContent = archiveFilter === value ? '✓' : '';
        option.appendChild(text);
        option.appendChild(check);
        option.addEventListener('click', () => {
          ignoreNextDocClick = true;
          archiveFilter = value;
          sessionPage = 1;
          pageScrollMemory = pageEl?.scrollTop || 0;
          closeArchiveMenu();
          renderFullPage();
        });
        menu.appendChild(option);
      }
      doc.body.appendChild(menu);
      archiveMenuEl = menu;
      positionArchiveMenu();

      const onPointerDown = (ev) => {
        const target = ev.target;
        if (menu.contains?.(target) || trigger.contains?.(target)) return;
        closeArchiveMenu();
      };
      const onKeyDown = (ev) => {
        if (!ev || ev.isComposing || ev.keyCode === 229) return;
        if (ev?.key === 'Escape') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          ev.stopImmediatePropagation?.();
          closeArchiveMenu({ restoreFocus: true });
        }
      };
      const openedAtScroll = Number(pageEl?.scrollTop || 0);
      const onViewportChange = () => {
        if (Math.abs(Number(pageEl?.scrollTop || 0) - openedAtScroll) > 2) closeArchiveMenu();
      };
      const onResize = () => positionArchiveMenu();
      doc.addEventListener('pointerdown', onPointerDown, true);
      doc.addEventListener('keydown', onKeyDown, true);
      win?.addEventListener?.('resize', onResize);
      pageEl?.addEventListener?.('scroll', onViewportChange, { passive: true });
      archiveMenuCleanup = () => {
        doc.removeEventListener('pointerdown', onPointerDown, true);
        doc.removeEventListener('keydown', onKeyDown, true);
        win?.removeEventListener?.('resize', onResize);
        pageEl?.removeEventListener?.('scroll', onViewportChange);
      };
    }

    function toggleArchiveMenu(trigger, copy) {
      if (archiveMenuEl && archiveMenuTrigger === trigger) {
        closeArchiveMenu();
        return;
      }
      openArchiveMenu(trigger, copy, archiveFilter);
    }

    function ensureFullPageContainer() {
      if (!doc) return null;

      const host = doc.body || doc.documentElement;
      if (!host) return null;
      mainHostEl = host;
      if (!pageEl) {
        pageEl = doc.createElement('section');
        pageEl.id = INSIGHTS_FULLPAGE_ID;
        pageEl.setAttribute('role', 'region');
        pageEl.setAttribute('data-ag-insights-page', 'true');
        pageEl.setAttribute('data-ag-plugin-i18n', 'true');
        pageEl.classList?.add?.('ag-i18n-skip-editor-instance');
        pageEl.setAttribute('data-ag-no-drag-surface', 'true');
        pageEl.hidden = true;
      }
      if (pageEl.parentElement !== mainHostEl) {
        mainHostEl.appendChild(pageEl);
      }
      bindHoverTip(pageEl);
      ensureSurfaceVisibilityObservers();
      return pageEl;
    }

    function ensureProfilePageContainer() {
      if (!doc) return null;
      const host = doc.body || doc.documentElement;
      if (!host) return null;
      mainHostEl = host;
      try {
        for (const dup of Array.from(doc.querySelectorAll?.(`#${PROFILE_HOME_PAGE_ID}`) || [])) {
          if (dup && dup !== profileEl) dup.remove?.();
        }
      } catch { }
      if (!profileEl) {
        profileEl = doc.createElement('section');
        profileEl.id = PROFILE_HOME_PAGE_ID;
        profileEl.setAttribute('role', 'region');
        profileEl.setAttribute('data-ag-profile-home-page', 'true');
        profileEl.setAttribute('data-ag-plugin-i18n', 'true');
        profileEl.classList?.add?.('ag-i18n-skip-editor-instance');
        profileEl.setAttribute('data-ag-no-drag-surface', 'true');
        profileEl.hidden = true;
      }
      if (profileEl.parentElement !== mainHostEl) {
        mainHostEl.appendChild(profileEl);
      }
      bindHoverTip(profileEl);
      ensureSurfaceVisibilityObservers();
      return profileEl;
    }

    let fullPageLedgerMemo = {
      sig: '',
      rawSessionsRef: null,
      rawDailyRef: null,
      ledger: null,
      enrichedSessions: [],
      hostProjectMap: null,
      untitledTotal: 0,
      daySessionCount: null,
      hits: 0
    };
    let statAggMemo = {
      sig: '',
      ledgerRef: null,
      statSessions: [],
      statTotals: null,
      projectRows: [],
      hits: 0
    };
    let sessionAggMemo = {
      sig: '',
      ledgerRef: null,
      scopedSessions: [],
      gridSessions: [],
      groupScopeSessions: [],
      groupProjectCounts: null,
      hits: 0
    };

    function invalidateFullPageMemos() {
      fullPageLedgerMemo.sig = '';
      fullPageLedgerMemo.rawSessionsRef = null;
      fullPageLedgerMemo.rawDailyRef = null;
      fullPageLedgerMemo.ledger = null;
      statAggMemo.sig = '';
      statAggMemo.ledgerRef = null;
      sessionAggMemo.sig = '';
      sessionAggMemo.ledgerRef = null;
      lastFullPageFastPollSig = '';
      lastProfileFastPollSig = '';
    }

    function triggerLedgerRefresh(onDone) {
      const tasks = [];
      try {
        if (typeof win?.contextMeterAPI?.getTokenHistory === 'function') {
          tasks.push(
            Promise.resolve(win.contextMeterAPI.getTokenHistory())
              .then((res) => {
                const payload = res && typeof res === 'object' && res.data && typeof res.data === 'object' ? res.data : res;
                if (payload && typeof payload === 'object' && (payload.dailyMap || payload.crossSessionInsights || payload.summary)) {
                  fetchedTokenHistoryCache = payload;
                }
              })
              .catch(() => { })
          );
        }
        if (typeof deps.onRefreshData === 'function') {
          tasks.push(Promise.resolve(deps.onRefreshData()).catch(() => { }));
        } else if (typeof syncTokenHistoryFromHost === 'function') {
          tasks.push(Promise.resolve(syncTokenHistoryFromHost(true)).catch(() => { }));
        }
      } catch { }
      if (tasks.length) {
        Promise.allSettled(tasks).finally(() => {
          invalidateFullPageMemos();
          onDone?.();
        });
        return;
      }
      invalidateFullPageMemos();
      onDone?.();
    }

    const RANK_PALETTE = ['#f97316', '#3b82f6', '#10b981', 'rgb(168, 85, 247)', '#eab308', '#06b6d4', '#ef4444', '#84cc16'];
    function colorForName(name) {
      const text = String(name || '');
      let hash = 0;
      for (let i = 0; i < text.length; i++) hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
      return RANK_PALETTE[Math.abs(hash) % RANK_PALETTE.length];
    }

    function renderRankCard(title, rows, emptyText, opts = {}) {
      const kind = String(opts.kind || 'tools');
      const isProject = kind === 'projects';
      const card = doc.createElement('div');
      card.className = 'ag-ci-card ag-ci-tally-card';
      card.setAttribute('data-rank-kind', kind);
      const hdr = doc.createElement('div');
      hdr.className = 'ag-ci-card-hdr ag-ci-tally-head';
      const ttl = doc.createElement('div');
      ttl.className = 'ag-ci-card-title';
      ttl.textContent = title;
      const summaryEl = doc.createElement('span');
      summaryEl.className = 'ag-ci-subtitle ag-ci-tally-note';
      summaryEl.textContent = opts.summary || '';
      hdr.appendChild(ttl);
      if (summaryEl.textContent) hdr.appendChild(summaryEl);
      card.appendChild(hdr);
      if (!rows || !rows.length) {
        const em = doc.createElement('div');
        em.className = 'ag-ci-subtitle ag-ci-tally-empty';
        em.textContent = emptyText;
        card.appendChild(em);
        return card;
      }
      const body = doc.createElement('div');
      body.className = 'ag-ci-tally-body';
      const maxRows = Number(opts.maxRows) > 0 ? Number(opts.maxRows) : 12;
      const topRows = rows.slice(0, maxRows);
      const maxVal = Math.max(1, ...topRows.map((r) => Number(isProject ? (r.tokens || r.count) : r.count) || 0));
      for (const r of topRows) {
        const row = doc.createElement('button');
        row.type = 'button';
        row.className = 'ag-ci-rank-row ag-ci-tally-row';
        row.setAttribute('data-rank-name', r.name);
        row.setAttribute('aria-pressed', opts.selected === r.name ? 'true' : 'false');
        if (opts.selected === r.name) row.setAttribute('data-selected', 'true');
        const dot = doc.createElement('i');
        dot.className = 'ag-ci-rank-dot';
        dot.style.background = colorForName(r.name);
        const nm = doc.createElement('span');
        nm.className = 'ag-ci-rank-name ag-ci-tally-name';
        nm.textContent = r.name;
        nm.title = r.name;
        const val = doc.createElement('span');
        val.className = 'ag-ci-rank-val ag-ci-tally-count';
        const unitSessions = opts.units?.sessions || 'sessions';
        if (isProject) {
          val.textContent = `${r.count} · ${formatCompactCount(r.tokens || 0)}`;
          row.setAttribute('data-tip', `${r.name}\n${r.count} ${unitSessions} · ${formatCompactCount(r.tokens || 0)} tok`);
        } else {
          val.textContent = String(r.count);
          row.setAttribute('data-tip', `${r.name}\n${r.count}${r.sessionCount ? ` · ${r.sessionCount} ${unitSessions}` : ''}`);
        }
        const fill = doc.createElement('span');
        fill.className = 'ag-ci-rank-fill ag-ci-tally-bar';
        const valNum = Number(isProject ? (r.tokens || r.count) : r.count) || 0;
        fill.style.width = `${Math.max(4, Math.round((valNum / maxVal) * 100))}%`;
        fill.style.background = colorForName(r.name);
        row.appendChild(dot);
        row.appendChild(nm);
        row.appendChild(val);
        row.appendChild(fill);
        row.addEventListener('click', () => {
          if (typeof opts.onSelect === 'function') opts.onSelect(r.name);
        });
        body.appendChild(row);
      }
      card.appendChild(body);
      return card;
    }

    function collectHostProjectMap() {
      const byId = new Map();
      const labels = [];
      const labelSet = new Set();
      if (!doc) return { byId, labels, labelSet };
      const scopeRoot = (boundSidebarContainer && boundSidebarContainer.isConnected !== false)
        ? boundSidebarContainer
        : (doc.body || doc.documentElement);
      try {
        walkHostSkippingOverlays(scopeRoot, (section) => {
          const id = String(section.getAttribute?.('data-sidebar-section-drop-id') || '').trim();
          if (!id || id === 'main-section-header') return;
          const labelEl = section.querySelector?.('[data-project-label]');
          const visibleLabel = String(labelEl?.textContent || '').replace(/\s+/g, ' ').trim();
          const label = visibleLabel || String(labelEl?.getAttribute?.('data-project-label') || '').replace(/\s+/g, ' ').trim();
          if (!label) return;
          byId.set(id, label);
          if (!labelSet.has(label)) {
            labelSet.add(label);
            labels.push(label);
          }
        });
      } catch { }
      return { byId, labels, labelSet };
    }

    function collectHostSidebarTitleMap() {
      const map = new Map();
      if (!doc) return map;
      const scopeRoot = (boundSidebarContainer && boundSidebarContainer.isConnected !== false)
        ? boundSidebarContainer
        : (doc.body || doc.documentElement);
      try {
        walkHostSkippingOverlays(scopeRoot, (n) => {
          const sid = String(n.getAttribute?.('data-session-id') || '').trim();
          if (!sid) return;
          const txt = String(n.getAttribute?.('data-session-title') || n.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt) map.set(sid, txt);
        });
      } catch { }
      return map;
    }

    function formatRelativeTimeCompact(tsMs, dateStr, copy) {
      const n = Number(tsMs || 0);
      if (n > 0) {
        const diffMin = Math.max(0, Math.floor((Date.now() - n) / 60000));
        const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
        const tLang = (g && typeof g.__AG_T_FOR_LANG__ === 'function') ? g.__AG_T_FOR_LANG__ : null;
        const cpCopy = g?.__AGCompactRightPane?.getCopy?.(lang) || null;
        if (diffMin < 2) {
          if (cpCopy?.quotaJustNow) return cpCopy.quotaJustNow;
          if (tLang) { const h = tLang(lang, 'common.justNow'); if (h && h !== 'common.justNow') return h; }
          return 'Just now';
        }
        if (diffMin < 60) {
          if (cpCopy?.timeAgoMin) return String(cpCopy.timeAgoMin).replace('{m}', String(diffMin));
          if (tLang) { const h = tLang(lang, 'common.minsAgo', { n: diffMin }); if (h && h !== 'common.minsAgo') return h; }
          return `${diffMin}m ago`;
        }
        const diffH = Math.floor(diffMin / 60);
        if (diffH < 24) {
          if (cpCopy?.timeAgoHour) return String(cpCopy.timeAgoHour).replace('{h}', String(diffH));
          if (tLang) { const h = tLang(lang, 'common.hoursAgo', { n: diffH }); if (h && h !== 'common.hoursAgo') return h; }
          return `${diffH}h ago`;
        }
        const diffD = Math.floor(diffH / 24);
        if (diffD < 30) {
          if (cpCopy?.timeAgoDay) return String(cpCopy.timeAgoDay).replace('{d}', String(diffD));
          if (tLang) { const h = tLang(lang, 'common.daysAgo', { n: diffD }); if (h && h !== 'common.daysAgo') return h; }
          return `${diffD}d ago`;
        }
      }
      return String(dateStr || '').slice(5) || '--';
    }

    function formatClockShort(tsMs) {
      const n = Number(tsMs || 0);
      if (!(n > 0)) return '';
      const dt = new Date(n < 1e12 ? n * 1000 : n);
      if (!Number.isFinite(dt.getTime())) return '';
      return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
    }

    function buildCalendarHeatmapWeeks(allDailyMap, todayStr, weeks = 8, locale = 'zh-CN') {
      const daily = allDailyMap && typeof allDailyMap === 'object' ? allDailyMap : {};
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const todayDt = parseYmdLocal(todayStr) || new Date();
      const todayNorm = new Date(todayDt.getFullYear(), todayDt.getMonth(), todayDt.getDate());
      const mondayOffset = (todayNorm.getDay() + 6) % 7;
      const startDt = addDaysLocal(todayNorm, -mondayOffset - (Math.max(1, weeks) - 1) * 7);
      const columns = [];
      let previousMonth = null;
      for (let w = 0; w < weeks; w++) {
        const days = [];
        for (let d = 0; d < 7; d++) {
          const dt = addDaysLocal(startDt, w * 7 + d);
          const date = formatLocalYmdSafe(dt);
          const isFuture = dt.getTime() > todayNorm.getTime();
          const rec = daily[date] || null;
          days.push({
            date,
            future: isFuture,
            tokens: isFuture ? 0 : Number(rec?.total ?? rec?.tokens ?? 0),
            sessions: isFuture ? 0 : Number(rec?.sessions ?? 0),
            costUSD: isFuture ? 0 : Number(rec?.costUSD ?? 0),
            calls: isFuture ? 0 : Number(rec?.calls ?? rec?.steps ?? 0)
          });
        }
        const firstDt = parseYmdLocal(days[0].date);
        const month = firstDt ? firstDt.getMonth() + 1 : null;
        const label = (() => {
          if (month === null || month === previousMonth) return '';
          if (locale === 'zh-CN' || locale === 'zh-TW') return `${month}月`;
          if (locale === 'en') return monthNames[month - 1];
          try {
            const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
            const dateLoc = (g && typeof g.__AG_GET_PANEL_DATE_LOCALE__ === 'function') ? g.__AG_GET_PANEL_DATE_LOCALE__(locale) : locale;
            return new Intl.DateTimeFormat(dateLoc, { month: 'short' }).format(new Date(2024, month - 1, 15));
          } catch {
            return monthNames[month - 1];
          }
        })();
        if (month !== null) previousMonth = month;
        columns.push({ days, label });
      }
      return { columns, startDate: columns[0]?.days?.[0]?.date || '', endDate: columns[columns.length - 1]?.days?.[6]?.date || '' };
    }

    function heatLevelOf(value, maxValue) {
      if (!(value > 0) || !(maxValue > 0)) return 0;
      const ratio = value / maxValue;
      if (ratio >= 0.78) return 4;
      if (ratio >= 0.48) return 3;
      if (ratio >= 0.22) return 2;
      return 1;
    }

    function createSpectrum(segments, centerText, { waterfall = false, mini = false } = {}) {
      const scale = doc.createElement('div');
      scale.className = 'ag-ci-spectrum' + (waterfall ? ' is-waterfall' : '') + (mini ? ' is-mini' : '');
      const total = segments.reduce((n,x) => n + Math.max(0,x.value),0);
      const title = doc.createElement('strong');
      title.textContent = centerText;
      scale.appendChild(title);
      const bars = doc.createElement('div');
      bars.className = 'ag-ci-tracks';
      let offset = 0;
      for (const item of segments) {
        if (!(item.value > 0)) continue;
        const part = doc.createElement('i');
        const share = 100 * item.value / total;
        part.className = 'ag-ci-slice';
        part.style.width = share + '%';
        if (waterfall) part.style.marginInlineStart = offset + '%';
        part.style.background = item.color;
        part.setAttribute('data-seg-label',item.label);
        const format = waterfall ? formatDurationCompact : formatCompactCount;
        setChartHoverDetails(part, item.label + '\n' + format(item.value) + ' · ' + Math.round(share) + '%', { focusable: !mini });
        bars.appendChild(part);
        offset += share;
      }
      scale.appendChild(bars);
      return scale;
    }

    function normalizeSessionCtxCategoryKey(rawKey) {
      const k = String(rawKey || '').toLowerCase();
      if (k === 'system' || k === 'systemprompt') return 'system';
      if (k === 'tools' || k === 'tooldefs' || k === 'tooldefinitions') return 'tools';
      if (k === 'user' || k === 'usermessages') return 'user';
      if (k === 'injection' || k === 'injections' || k === 'injected') return 'injection';
      if (k === 'skills' || k === 'skill') return 'skills';
      if (k === 'toolresults' || k === 'tool_result' || k === 'toolcalls' || k === 'tools_result') return 'toolResults';
      return 'assistant';
    }

    function resolveCurrentSessionId() {
      try {
        const snap = typeof deps.getConversationSnapshot === 'function' ? deps.getConversationSnapshot() : null;
        const direct = String(snap?.sessionId || snap?.cascadeId || '').trim();
        if (direct) return direct.toLowerCase();
      } catch { }
      try {
        const m = String(win?.location?.pathname || '').match(/\/c\/([0-9a-f-]+)/i);
        if (m) return m[1].toLowerCase();
      } catch { }
      return '';
    }

    function destroyFullPageShell() {
      if (!fullPageShellState) return;
      for (const g of [
        fullPageShellState.rangeSegGlider,
        fullPageShellState.srcSegGlider,
        fullPageShellState.topTabsGlider,
        fullPageShellState.metricSegGlider,
        fullPageShellState.sortSegGlider
      ]) {
        try { g?.destroy?.(); } catch { }
      }
      try { fullPageShellState.kpiCardMap?.clear?.(); } catch { }
      try { fullPageShellState.sessionCardCache?.clear?.(); } catch { }
      fullPageShellState = null;
      lastFullPageRenderSig = '';
      lastFullPageFastPollSig = '';
    }

    function ensureFullPageShell(copy) {
      if (
        fullPageShellState
        && fullPageShellState.lang === lang
        && fullPageShellState.shell.parentElement === pageEl
      ) {
        return fullPageShellState;
      }
      destroyFullPageShell();
      while (pageEl.firstChild) pageEl.removeChild(pageEl.firstChild);
      const shell = doc.createElement('div');
      shell.className = 'ag-ci-shell';

      const header = doc.createElement('header');
      header.className = 'ag-ci-header';
      const sidebarReopen = doc.createElement('button');
      sidebarReopen.type = 'button';
      sidebarReopen.className = 'ag-ci-sidebar-reopen';
      const tLangUi = typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function' ? globalThis.__AG_T_FOR_LANG__ : null;
      const expandSidebarText = tLangUi ? tLangUi(lang, 'insightsDyn.expandSidebar') : 'Expand sidebar';
      sidebarReopen.setAttribute('aria-label', expandSidebarText);
      sidebarReopen.title = expandSidebarText;
      sidebarReopen.textContent = '▤';
      sidebarReopen.addEventListener('click', () => {
        const hostToggle = findPrimaryLeftSidebarToggleInHost(doc, {
          excludeRoot: pageEl,
          allowAriaLabelFallback: true
        });
        hostToggle?.click?.();
      });
      header.appendChild(sidebarReopen);

      const headMain = doc.createElement('div');
      headMain.className = 'ag-ci-head-main';
      const h1 = doc.createElement('h1');
      h1.className = 'ag-ci-title';
      h1.textContent = copy.pageTitle;
      const sub = doc.createElement('p');
      sub.className = 'ag-ci-subtitle';
      sub.textContent = copy.pageSubtitle;
      headMain.appendChild(h1);
      headMain.appendChild(sub);

      const actions = doc.createElement('div');
      actions.className = 'ag-ci-head-actions';

      const rangeSeg = doc.createElement('div');
      rangeSeg.className = 'ag-ci-seg ag-ci-range-seg';
      rangeSeg.setAttribute('role', 'group');
      rangeSeg.setAttribute('aria-label', copy.dateRangeCustom);
      const rangeBtns = Object.create(null);
      for (const [rk, rLabel] of [['7d', copy.dateRange7d], ['30d', copy.dateRange30d], ['all', copy.dateRangeAll]]) {
        const rb = doc.createElement('button');
        rb.type = 'button';
        rb.className = 'ag-ci-seg-btn';
        rb.setAttribute('data-range', rk);
        rb.setAttribute('aria-pressed', 'false');
        rb.textContent = rLabel;
        rb.addEventListener('click', () => {
          for (const k of ['7d', '30d', 'all']) {
            rangeBtns[k]?.setAttribute?.('aria-pressed', k === rk ? 'true' : 'false');
          }
          fullPageShellState?.rangeSegGlider?.sync?.();
          selectedHeatmapDate = '';
          customDateStart = '';
          customDateEnd = '';
          sessionPage = 1;
          pageScrollMemory = pageEl?.scrollTop || 0;
          pageCtrl.setFilters({ dateRange: rk });
        });
        rangeSeg.appendChild(rb);
        rangeBtns[rk] = rb;
      }

      const dateWrap = doc.createElement('div');
      dateWrap.className = 'ag-ci-date-wrap';
      const dateChip = doc.createElement('button');
      dateChip.type = 'button';
      dateChip.className = 'ag-ci-btn ag-ci-date-chip';
      dateChip.setAttribute('data-om-date-range-chip', 'true');
      dateChip.title = copy.dateRangeCustom;
      dateChip.setAttribute('aria-expanded', 'false');
      const customSeg = doc.createElement('div');
      customSeg.className = 'ag-ci-date-popover';
      customSeg.setAttribute('data-ag-ci-custom-range', 'true');
      customSeg.hidden = true;
      const mkDateInput = (value, label) => {
        const inp = doc.createElement('input');
        inp.type = 'date';
        inp.className = 'ag-ci-range-input';
        inp.value = value || '';
        inp.setAttribute('aria-label', label);
        inp.setAttribute('data-range-custom', 'input');
        return inp;
      };
      const startInp = mkDateInput(customDateStart, copy.dateRangeCustom);
      const endInp = mkDateInput(customDateEnd, copy.dateRangeCustom);
      const applyBtn = doc.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'ag-ci-seg-btn ag-ci-apply-btn';
      applyBtn.setAttribute('data-range-custom', 'apply');
      applyBtn.textContent = copy.dateRangeApply;
      applyBtn.addEventListener('click', () => {
        const s = String(startInp.value || '');
        const e = String(endInp.value || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e)) return;
        customDateStart = s;
        customDateEnd = e;
        selectedHeatmapDate = '';
        sessionPage = 1;
        pageScrollMemory = pageEl?.scrollTop || 0;
        customSeg.hidden = true;
        dateChip.setAttribute('aria-expanded', 'false');
        pageCtrl.setFilters({ dateRange: 'custom' });
      });
      const clearBtn = doc.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'ag-ci-seg-btn ag-ci-clear-btn';
      clearBtn.setAttribute('data-range-custom', 'clear');
      clearBtn.textContent = copy.dateRangeClear;
      clearBtn.addEventListener('click', () => {
        customDateStart = '';
        customDateEnd = '';
        selectedHeatmapDate = '';
        sessionPage = 1;
        pageScrollMemory = pageEl?.scrollTop || 0;
        customSeg.hidden = true;
        dateChip.setAttribute('aria-expanded', 'false');
        pageCtrl.setFilters({ dateRange: '7d' });
      });
      customSeg.appendChild(startInp);
      customSeg.appendChild(endInp);
      customSeg.appendChild(applyBtn);
      customSeg.appendChild(clearBtn);
      dateChip.addEventListener('click', () => {
        customSeg.hidden = !customSeg.hidden;
        dateChip.setAttribute('aria-expanded', customSeg.hidden ? 'false' : 'true');
        if (!customSeg.hidden) {
          try { startInp.focus({ preventScroll: true }); } catch { try { startInp.focus(); } catch { } }
        }
      });
      dateWrap.appendChild(dateChip);
      dateWrap.appendChild(customSeg);

      const srcSeg = doc.createElement('div');
      srcSeg.className = 'ag-ci-seg ag-ci-source-seg';
      srcSeg.setAttribute('role', 'group');
      const srcBtns = Object.create(null);
      for (const [sk, sLabel] of [['all', copy.sourceAll], ['desktop', copy.sourceDesktop], ['cli', copy.sourceCli]]) {
        const sb = doc.createElement('button');
        sb.type = 'button';
        sb.className = 'ag-ci-seg-btn';
        sb.setAttribute('data-source', sk);
        sb.setAttribute('aria-pressed', 'false');
        sb.textContent = sLabel;
        sb.addEventListener('click', () => {
          const nextSk = (sk !== 'all' && sourceFilter === sk) ? 'all' : sk;
          for (const k of ['all', 'desktop', 'cli']) {
            srcBtns[k]?.setAttribute?.('aria-pressed', k === nextSk ? 'true' : 'false');
          }
          fullPageShellState?.srcSegGlider?.sync?.();
          sourceFilter = nextSk;
          sessionPage = 1;
          pageScrollMemory = pageEl?.scrollTop || 0;
          renderFullPage();
        });
        srcSeg.appendChild(sb);
        srcBtns[sk] = sb;
      }

      const scopeSlot = doc.createElement('div');
      scopeSlot.className = 'ag-ci-scope-slot';
      scopeSlot.style.display = 'inline-flex';
      scopeSlot.style.alignItems = 'center';

      const actionGroup = doc.createElement('div');
      actionGroup.className = 'ag-ci-head-buttons';
      const profileBtn = doc.createElement('button');
      profileBtn.type = 'button';
      profileBtn.className = 'ag-ci-btn ag-ci-btn-quiet';
      profileBtn.setAttribute('data-ag-ci-action', 'profile');
      profileBtn.setAttribute('data-om-profile-entry', 'detailed-context');
      profileBtn.textContent = copy.openProfileHome;
      profileBtn.addEventListener('click', () => openProfileHome({ source: 'context-details' }));

      const refreshBtn = doc.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'ag-ci-btn ag-ci-btn-quiet ag-refresh-btn';
      refreshBtn.setAttribute('data-ag-ci-action', 'refresh');
      refreshBtn.innerHTML = AG_IV_REFRESH_SVG;
      const refreshLabel = doc.createElement('span');
      refreshLabel.textContent = copy.refreshData;
      refreshBtn.appendChild(refreshLabel);
      refreshBtn.addEventListener('click', () => {
        pageScrollMemory = pageEl?.scrollTop || 0;
        const doRefresh = () => new Promise((resolve) => {
          triggerLedgerRefresh(() => {
            renderFullPage({ force: true });
            resolve({ ok: true });
          });
        });
        if (typeof runWithFeedback === 'function') {
          const cpCopyRef = typeof globalThis !== 'undefined' ? globalThis.__AGCompactRightPane?.getCopy?.(lang) : null;
          const tLangFb = typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function' ? globalThis.__AG_T_FOR_LANG__ : null;
          const fbPromise = runWithFeedback(refreshBtn, doRefresh, {
            preserveChildren: true,
            loadingText: cpCopyRef?.quotaRefreshing || (tLangFb ? tLangFb(lang, 'insightsDyn.refreshing') : 'Refreshing…'),
            successText: tLangFb ? tLangFb(lang, 'insightsDyn.refreshed') : 'Refreshed'
          });
          globalThis.__agSpinRefreshIcon?.(refreshBtn, fbPromise);
        } else {
          const plainPromise = doRefresh();
          globalThis.__agSpinRefreshIcon?.(refreshBtn, plainPromise);
        }
      });

      const settingsBtn = doc.createElement('button');
      settingsBtn.type = 'button';
      settingsBtn.className = 'ag-ci-btn ag-ci-btn-quiet';
      settingsBtn.setAttribute('data-ag-ci-action', 'settings');
      settingsBtn.textContent = copy.openSettings;
      settingsBtn.addEventListener('click', () => {
        pageCtrl.closePage({ viaNativeNav: true });
        deps.onOpenSettings?.();
      });

      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'ag-ci-btn ag-ci-btn-quiet';
      backBtn.setAttribute('data-ag-ci-action', 'back');
      backBtn.textContent = copy.backToChat;
      backBtn.addEventListener('click', () => {
        pageCtrl.closePage({ viaNativeNav: false });
      });

      actionGroup.appendChild(profileBtn);
      actionGroup.appendChild(refreshBtn);
      actionGroup.appendChild(settingsBtn);
      actionGroup.appendChild(backBtn);
      actions.appendChild(rangeSeg);
      actions.appendChild(dateWrap);
      actions.appendChild(srcSeg);
      actions.appendChild(scopeSlot);
      actions.appendChild(actionGroup);
      header.appendChild(headMain);
      header.appendChild(actions);
      shell.appendChild(header);

      const tabLabels = getTopTabLabels(lang);
      const topTabs = doc.createElement('div');
      topTabs.className = 'ag-ci-top-tabs';
      topTabs.setAttribute('role', 'tablist');
      topTabs.setAttribute('data-ag-ci-top-tabs', 'true');
      const topTabBtns = Object.create(null);
      for (const [tabKey, tabText] of [['overview', tabLabels.overview], ['compare', tabLabels.compare]]) {
        const tb = doc.createElement('button');
        tb.type = 'button';
        tb.className = 'ag-ci-top-tab';
        tb.setAttribute('role', 'tab');
        tb.setAttribute('data-ag-ci-tab', tabKey);
        tb.setAttribute('aria-selected', 'false');
        tb.textContent = tabText;
        tb.addEventListener('click', () => {
          if (pageCtrl.getState().activeTab === tabKey) return;
          for (const k of ['overview', 'compare']) {
            topTabBtns[k]?.setAttribute?.('aria-selected', k === tabKey ? 'true' : 'false');
          }
          fullPageShellState?.topTabsGlider?.sync?.();
          pageScrollMemory = 0;
          pendingFullPageResetScroll = true;
          pageCtrl.setFilters({ activeTab: tabKey });
        });
        topTabs.appendChild(tb);
        topTabBtns[tabKey] = tb;
      }
      shell.appendChild(topTabs);

      const metricSeg = doc.createElement('div');
      metricSeg.className = 'ag-ci-seg';
      const metricBtns = Object.create(null);
      for (const [mk, mLbl] of [['sessions', copy.heatmapModeSessions], ['tokens', copy.heatmapModeTokens]]) {
        const mb = doc.createElement('button');
        mb.type = 'button';
        mb.className = 'ag-ci-seg-btn';
        mb.setAttribute('data-metric', mk);
        mb.setAttribute('aria-pressed', 'false');
        mb.textContent = mLbl;
        mb.addEventListener('click', () => {
          for (const k of ['sessions', 'tokens']) {
            metricBtns[k]?.setAttribute?.('aria-pressed', k === mk ? 'true' : 'false');
          }
          fullPageShellState?.metricSegGlider?.sync?.();
          pageScrollMemory = pageEl?.scrollTop || 0;
          pageCtrl.setFilters({ heatmapMetric: mk });
        });
        metricSeg.appendChild(mb);
        metricBtns[mk] = mb;
      }

      const sortSeg = doc.createElement('div');
      sortSeg.className = 'ag-ci-seg';
      sortSeg.setAttribute('role', 'group');
      const sortBtns = Object.create(null);
      for (const [sk, sLbl] of [['recent', copy.sortRecent], ['tokens', copy.sortTokens], ['context', copy.sortContext]]) {
        const sb = doc.createElement('button');
        sb.type = 'button';
        sb.className = 'ag-ci-seg-btn';
        sb.setAttribute('data-sort-by', sk);
        sb.setAttribute('aria-pressed', 'false');
        sb.textContent = sLbl;
        sb.addEventListener('click', () => {
          for (const k of ['recent', 'tokens', 'context']) {
            sortBtns[k]?.setAttribute?.('aria-pressed', k === sk ? 'true' : 'false');
          }
          fullPageShellState?.sortSegGlider?.sync?.();
          sessionSortBy = sk;
          sessionPage = 1;
          pageScrollMemory = pageEl?.scrollTop || 0;
          renderFullPage();
        });
        sortSeg.appendChild(sb);
        sortBtns[sk] = sb;
      }

      const bodySlot = doc.createElement('div');
      bodySlot.className = 'ag-ci-body-slot';
      bodySlot.setAttribute('data-ag-ci-body-slot', 'true');
      shell.appendChild(bodySlot);

      pageEl.appendChild(shell);
      fullPageShellState = {
        lang,
        copy,
        shell,
        header,
        rangeSeg,
        rangeBtns,
        rangeSegGlider: null,
        dateWrap,
        dateChip,
        customSeg,
        startInp,
        endInp,
        srcSeg,
        srcBtns,
        srcSegGlider: null,
        scopeSlot,
        profileBtn,
        refreshBtn,
        topTabs,
        topTabBtns,
        topTabsGlider: null,
        metricSeg,
        metricBtns,
        metricSegGlider: null,
        sortSeg,
        sortBtns,
        sortSegGlider: null,
        bodySlot,
        kpiGridEl: null,
        kpiCardMap: new Map(),
        sessionCardCache: new Map(),
        lastRange: null,
        lastSource: null,
        lastTopTab: null,
        lastHeatMode: null,
        lastSortBy: null,
        lastScopeSig: ''
      };
      return fullPageShellState;
    }

    const MAX_SESSION_CARD_CACHE_ENTRIES = 64;

    function computeFullPageFastFnvSig(params) {
      const pair = [0x811c9dc5, 0x050c5d1f];
      ivFnvMixStr(pair, params.lang);
      ivFnvMixStr(pair, params.copyProbe || '');
      ivFnvMixStr(pair, params.theme);
      ivFnvMixStr(pair, params.activeTopTab);
      ivFnvMixStr(pair, params.dateRange);
      ivFnvMixStr(pair, params.customStart);
      ivFnvMixStr(pair, params.customEnd);
      ivFnvMixStr(pair, params.sourceFilter);
      ivFnvMixStr(pair, params.accountScope);
      ivFnvMixStr(pair, params.todayStr);
      ivFnvMixStr(pair, params.heatmapMetric);
      ivFnvMixStr(pair, params.searchQuery);
      ivFnvMixStr(pair, params.selectedHeatmapDate);
      ivFnvMixStr(pair, params.selectedProjectFilter);
      ivFnvMixStr(pair, params.selectedSkillFilter);
      ivFnvMixStr(pair, params.selectedToolFilter);
      ivFnvMixStr(pair, params.selectedCommandFilter);
      ivFnvMixStr(pair, params.archiveFilter);
      ivFnvMixStr(pair, params.sessionSortBy);
      ivFnvMixNum(pair, params.showUntitledSessions);
      ivFnvMixNum(pair, params.sessionPage);
      ivFnvMixNum(pair, params.profileEnabled);
      ivFnvMixStr(pair, params.currentSessionId);
      ivFnvMixStr(pair, params.heatThresholdSig);
      ivFnvMixStr(pair, params.sidebarTitlesSig);
      ivFnvMixStr(pair, params.hostProjectLabelsSig);
      ivFnvMixStr(pair, params.revision);
      ivFnvMixNum(pair, params.sumTotalTokens);
      ivFnvMixNum(pair, params.sumApiCostUSD);
      ivFnvMixNum(pair, params.sumTotalCalls);
      ivFnvMixNum(pair, params.accountsLen);
      ivFnvMixStr(pair, params.activeAccountKey);
      ivMixDailyMap(pair, params.probeDaily);
      ivMixSessionsArray(pair, params.probeSessions);
      ivMixSpeedArray(pair, params.probeSpeedRecords);
      ivMixSpeedArray(pair, params.probeSamples);
      ivMixSpeedArray(pair, params.probeLogs);
      ivMixRankedList(pair, params.topTools);
      ivMixRankedList(pair, params.topSkills);
      ivMixRankedList(pair, params.topCommands);
      ivMixRankedList(pair, params.topProjects);
      return ivFormatFnvHex(pair);
    }

    function renderFullPage(renderOpts = {}) {
      if (!pageEl || !doc) return;
      if (isSurfaceHiddenOrZeroRect(pageEl)) {
        pendingHiddenSync = true;
        pendingHiddenTasks.fullPage = true;
        return;
      }
      pendingFullPageRerender = false;
      const resetScroll = Boolean(renderOpts?.resetScroll || pendingFullPageResetScroll);
      pendingFullPageResetScroll = false;

      const st = pageCtrl.getState();
      const copy = getInsightsCopy(lang);
      const activeTopTabEarly = st.activeTab === 'compare' ? 'compare' : 'overview';
      const isLightEarly = resolvePageLightTheme();
      syncPageThemeAttribute(pageEl, isLightEarly);
      const pageThemeNow = pageEl.getAttribute?.('data-ag-page-theme') || (isLightEarly ? 'light' : 'dark');

      const depsHasTokenData = Boolean(deps.tokenData && typeof deps.tokenData === 'object' && Object.keys(deps.tokenData).length);
      const effectiveLedgerDeps = fetchedTokenHistoryCache && !depsHasTokenData ? { ...deps, tokenData: fetchedTokenHistoryCache } : deps;
      const filterPayload = {
        ...st,
        lang,
        copy,
        source: sourceFilter,
        accountScope: insightsAccountScope,
        customStart: customDateStart,
        customEnd: customDateEnd,
        includeArchived: true
      };
      const preloadedExtRaw = (typeof effectiveLedgerDeps.getInsightsData === 'function' ? effectiveLedgerDeps.getInsightsData(filterPayload) : null) || {};
      const probeTd = (effectiveLedgerDeps.tokenData && typeof effectiveLedgerDeps.tokenData === 'object' && Object.keys(effectiveLedgerDeps.tokenData).length
        ? effectiveLedgerDeps.tokenData
        : safeReadClosureTokenData()) || {};
      const probeRawPayload = probeTd.rawPayload || preloadedExtRaw.rawPayload || {};
      const probeCsi = preloadedExtRaw.crossSessionInsights || probeTd.crossSessionInsights || probeRawPayload.crossSessionInsights || {};
      const probeSessions = (Array.isArray(preloadedExtRaw.sessions) && preloadedExtRaw.sessions.length)
        ? preloadedExtRaw.sessions
        : (Array.isArray(probeCsi.sessionArchives) ? probeCsi.sessionArchives : []);
      const probeDaily = preloadedExtRaw.dailyMap || probeTd.dailyMap || probeRawPayload.dailyMap || {};
      const probeLogs = (Array.isArray(preloadedExtRaw.recentRequestLogs) && preloadedExtRaw.recentRequestLogs.length)
        ? preloadedExtRaw.recentRequestLogs
        : (Array.isArray(probeTd.recentRequestLogs) ? probeTd.recentRequestLogs : []);
      const probeSpeedRecords = preloadedExtRaw.speedRecords || probeTd.speedRecords || probeRawPayload.speedRecords || [];
      const probeSamples = preloadedExtRaw.samples || preloadedExtRaw.sessionCalls || probeTd.samples || probeTd.sessionCalls || probeRawPayload.samples || probeRawPayload.sessionCalls || [];
      const probeSum = preloadedExtRaw.summary || probeTd.summary || {};
      const probeAcct = effectiveLedgerDeps.accountState || safeReadClosureAccounts() || {};
      const sidebarTitleMap = collectHostSidebarTitleMap();
      const hostProjectMap = collectHostProjectMap();
      const sidebarTitlesSig = sidebarTitleMap.size > 0
        ? Array.from(sidebarTitleMap.entries()).slice(0, 8).map(([k, v]) => `${k}:${v}`).join('\u0002') + `#${sidebarTitleMap.size}`
        : '0';
      const hostProjectLabelsSig = hostProjectMap.labels.join('\u0001');
      const todayStrEarly = String(st.todayStr || formatLocalYmdSafe(new Date()));
      const currentSessionIdEarly = resolveCurrentSessionId();
      const heatThresholdSig = latestHeatThresholdConfig
        ? JSON.stringify(latestHeatThresholdConfig)
        : (deps?.heatThresholdConfig ? JSON.stringify(deps.heatThresholdConfig) : '');

      const fastPollSig = computeFullPageFastFnvSig({
        lang,
        copyProbe: `${copy.pageTitle || ''}|${copy.kpiSessions || ''}`,
        theme: pageThemeNow,
        activeTopTab: activeTopTabEarly,
        dateRange: st.dateRange || 'all',
        customStart: customDateStart,
        customEnd: customDateEnd,
        sourceFilter,
        accountScope: insightsAccountScope,
        todayStr: todayStrEarly,
        heatmapMetric: st.heatmapMetric || 'tokens',
        searchQuery: String(st.searchQuery || ''),
        selectedHeatmapDate,
        selectedProjectFilter,
        selectedSkillFilter,
        selectedToolFilter,
        selectedCommandFilter,
        archiveFilter,
        sessionSortBy,
        showUntitledSessions,
        sessionPage,
        profileEnabled,
        currentSessionId: currentSessionIdEarly,
        heatThresholdSig,
        sidebarTitlesSig,
        hostProjectLabelsSig,
        revision: String(preloadedExtRaw.revision || probeRawPayload.revision || probeTd.revision || ''),
        sumTotalTokens: probeSum.grandTotalTokens ?? probeSum.totalTokens ?? 0,
        sumApiCostUSD: probeSum.apiCostUSD ?? 0,
        sumTotalCalls: probeSum.totalCalls ?? probeSum.totalSteps ?? 0,
        accountsLen: Array.isArray(probeAcct.accounts) ? probeAcct.accounts.length : 0,
        activeAccountKey: String(probeAcct.activeAccount?.accountScopeKey || probeAcct.activeAccount?.email || ''),
        probeDaily,
        probeSessions,
        probeSpeedRecords,
        probeSamples,
        probeLogs,
        topTools: probeCsi.topTools || preloadedExtRaw.topTools || [],
        topSkills: probeCsi.topSkills || preloadedExtRaw.topSkills || [],
        topCommands: probeCsi.topCommands || preloadedExtRaw.topCommands || [],
        topProjects: probeCsi.topProjects || preloadedExtRaw.topProjects || []
      });

      if (
        !renderOpts?.force
        && activeTopTabEarly === 'overview'
        && fullPageShellState
        && fullPageShellState.lang === lang
        && fullPageShellState.lastTopTab === 'overview'
        && fullPageShellState.bodySlot?.firstChild
        && lastFullPageFastPollSig === fastPollSig
      ) {
        fullPagePollShortCircuitHits += 1;
        fullPageLedgerMemo.hits += 1;
        if (statAggMemo.statTotals) statAggMemo.hits += 1;
        if (sessionAggMemo.groupProjectCounts) sessionAggMemo.hits += 1;
        if (resetScroll) {
          try { if (pageEl.scrollTop !== 0) pageEl.scrollTop = 0; } catch { }
        }
        return;
      }

      if (archiveMenuEl) {
        closeArchiveMenu({ skipPendingRerender: true });
      }
      if (hoverTipTarget && (!hoverTipTarget.isConnected || !pageEl.contains?.(hoverTipTarget))) {
        hideHoverTip();
      }
      const shouldPreserveScroll = !resetScroll && !renderOpts?.wasHidden && !pageEl.hidden;
      const scrollSnap = shouldPreserveScroll ? captureSurfaceScrollSnapshot(pageEl) : null;
      const restoreScroll = Math.max(0, Number(scrollSnap?.rootState?.scrollTop ?? pageEl.scrollTop) || 0);
      pageScrollMemory = resetScroll ? 0 : restoreScroll;
      const ledgerMemoSig = [
        lang,
        st.dateRange,
        customDateStart,
        customDateEnd,
        sourceFilter,
        insightsAccountScope,
        todayStrEarly,
        fastPollSig
      ].join('||');

      let ledger;
      let enrichedSessions;
      let cachedUntitledTotal;
      let cachedDaySessionCount;

      if (
        fullPageLedgerMemo.ledger
        && fullPageLedgerMemo.sig === ledgerMemoSig
        && fullPageLedgerMemo.rawSessionsRef === probeSessions
        && fullPageLedgerMemo.rawDailyRef === probeDaily
      ) {
        fullPageLedgerMemo.hits += 1;
        ledger = fullPageLedgerMemo.ledger;
        enrichedSessions = fullPageLedgerMemo.enrichedSessions;
        cachedUntitledTotal = fullPageLedgerMemo.untitledTotal;
        cachedDaySessionCount = fullPageLedgerMemo.daySessionCount;
      } else {
        ledger = resolveUnifiedLedgerSnapshot(
          effectiveLedgerDeps,
          {
            ...filterPayload,
            _preloadedExtRaw: preloadedExtRaw
          }
        );
        const looksLikeSessionId = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || '').trim());
        const isSystemNoise = /<SYSTEM_MESSAGE>|not actually sent by the user|^(?:创建于|Created at)/i;

        let untitledCnt = 0;
        const dayCntMap = new Map();
        enrichedSessions = ledger.sessions.map((s) => {
          const sid = String(s.sessionId || s.cascadeId || '').trim();
          const sidebarTitle = sidebarTitleMap.get(sid) || '';
          const explicitTitle = String(s.sidebarTitle || s.displayTitle || s.realTitle || '').trim();
          const fallbackTitle = String(s.title || '').trim();
          const firstMsg = String(s.firstUserMessage || '').trim();
          const lastSnippet = String(s.lastMessagePreview || s.lastAssistantPreview || s.firstUserMessage || '').trim();
          const readable = [sidebarTitle, explicitTitle, fallbackTitle, firstMsg, lastSnippet]
            .find((value) => value && !looksLikeSessionId(value) && !isSystemNoise.test(value));
          const hasReadableTitle = Boolean(readable);
          if (!hasReadableTitle) untitledCnt += 1;
          const dateTag = String(s.date || '').slice(5);
          const clockTag = formatClockShort(s.updatedAt);
          const untitled = `${copy.untitledSession}${dateTag ? ` · ${dateTag}` : ''}${clockTag ? ` ${clockTag}` : ''}`;
          const resolvedTitle = readable || untitled;
          const rawProject = String(s.workspaceTag || s.project || '').trim();
          const projectId = String(s.projectId || '').trim();
          const hostProjectLabel = hostProjectMap.byId.get(projectId) || '';
          const proj = hostProjectLabel
            || (hostProjectMap.labelSet.has(rawProject) ? rawProject : '')
            || (hostProjectMap.byId.size > 0 ? copy.ungroupedProject : rawProject);
          const ctxUsed = Number(s.contextUsed ?? s.currentContextTokens ?? s.lastContextTokens ?? s.inputTokens ?? 0);
          const ctxBudget = Number(s.contextBudget ?? s.contextLimit ?? s.serviceLimit ?? 1000000);
          const cleanSnippet = isSystemNoise.test(lastSnippet) ? '' : lastSnippet;
          const effDays = Array.isArray(s.dayKeys) && s.dayKeys.length ? s.dayKeys : [s.date];
          for (const dk of effDays) {
            if (dk) dayCntMap.set(dk, (dayCntMap.get(dk) || 0) + 1);
          }
          return {
            ...s,
            sessionId: sid,
            projectId,
            resolvedTitle,
            hasReadableTitle,
            resolvedProject: proj,
            ctxUsed,
            ctxBudget,
            lastSnippet: cleanSnippet,
            _effDays: effDays,
            _searchHayLower: `${resolvedTitle} ${proj} ${sid} ${cleanSnippet}`.toLowerCase()
          };
        });
        cachedUntitledTotal = untitledCnt;
        cachedDaySessionCount = dayCntMap;
        fullPageLedgerMemo = {
          sig: ledgerMemoSig,
          rawSessionsRef: probeSessions,
          rawDailyRef: probeDaily,
          ledger,
          enrichedSessions,
          hostProjectMap,
          untitledTotal: cachedUntitledTotal,
          daySessionCount: cachedDaySessionCount,
          hits: fullPageLedgerMemo.hits
        };
      }
      const summary = ledger.summary;

      pageEl.setAttribute('aria-label', copy.pageTitle);
      ensureOverlayHostPosition(pageEl);
      const shellState = ensureFullPageShell(copy);
      const bodySlot = shellState.bodySlot;

      const attachGliderNow = resolveMagneticGlider();
      const rangeChanged = shellState.lastRange !== null && shellState.lastRange !== st.dateRange;
      for (const rk of ['7d', '30d', 'all']) {
        const rb = shellState.rangeBtns[rk];
        if (rb) rb.setAttribute('aria-pressed', st.dateRange === rk ? 'true' : 'false');
      }
      if (!shellState.rangeSegGlider) {
        shellState.rangeSegGlider = attachGliderNow ? attachGliderNow(shellState.rangeSeg, '.ag-ci-seg-btn') : null;
      } else if (rangeChanged) {
        shellState.rangeSegGlider.sync?.();
      }
      shellState.lastRange = st.dateRange;

      const spanStart = st.dateRange === 'custom'
        ? customDateStart
        : (st.dateRange === 'all'
          ? String(ledger.firstUseDate || ledger.dailySeriesRange?.[0]?.date || ledger.todayStr)
          : String(ledger.dailySeriesRange?.[0]?.date || ledger.todayStr));
      const spanEnd = st.dateRange === 'custom'
        ? customDateEnd
        : (st.dateRange === 'lastWeek'
          ? String(ledger.dailySeriesRange?.[ledger.dailySeriesRange.length - 1]?.date || ledger.todayStr)
          : ledger.todayStr);
      const nextChipText = `${spanStart || '----'} → ${spanEnd || '----'}`;
      if (shellState.dateChip.textContent !== nextChipText) shellState.dateChip.textContent = nextChipText;
      if (shellState.customSeg.hidden) {
        if (shellState.startInp.value !== (customDateStart || '')) shellState.startInp.value = customDateStart || '';
        if (shellState.endInp.value !== (customDateEnd || '')) shellState.endInp.value = customDateEnd || '';
      }

      const srcChanged = shellState.lastSource !== null && shellState.lastSource !== sourceFilter;
      for (const sk of ['all', 'desktop', 'cli']) {
        const sb = shellState.srcBtns[sk];
        if (sb) sb.setAttribute('aria-pressed', sourceFilter === sk ? 'true' : 'false');
      }
      if (!shellState.srcSegGlider) {
        shellState.srcSegGlider = attachGliderNow ? attachGliderNow(shellState.srcSeg, '.ag-ci-seg-btn') : null;
      } else if (srcChanged) {
        shellState.srcSegGlider.sync?.();
      }
      shellState.lastSource = sourceFilter;

      {
        const seenKeys = new Set();
        const entries = [];
        for (const ac of (Array.isArray(ledger.accounts) ? ledger.accounts : [])) {
          const key = String(ac?.accountScopeKey || ac?.accountId || ac?.email || '').trim();
          if (!key || seenKeys.has(key)) continue;
          seenKeys.add(key);
          entries.push([key, String(ac?.email || ac?.name || key)]);
        }
        for (const key of (Array.isArray(ledger.accountScopeKeys) ? ledger.accountScopeKeys : [])) {
          if (!key || seenKeys.has(key)) continue;
          seenKeys.add(key);
          entries.push([key, key === 'external' ? (copy.billingExternalModels || 'External models') : key === 'unattributed' ? (copy.unattributedAccount || 'Unattributed history') : key]);
        }
        const shouldShowScope = entries.length > 1 || (entries.length === 1 && entries[0][0] !== 'unattributed');
        const nextScopeSig = shouldShowScope
          ? `${insightsAccountScope}::${entries.map(([k, l]) => `${k}=${l}`).join('|')}`
          : 'hidden';
        if (shellState.lastScopeSig !== nextScopeSig) {
          shellState.lastScopeSig = nextScopeSig;
          while (shellState.scopeSlot.firstChild) shellState.scopeSlot.removeChild(shellState.scopeSlot.firstChild);
          if (shouldShowScope) {
            shellState.scopeSlot.hidden = false;
            const selectItems = [
              { value: 'all', label: copy.allAccounts || '全部账号' },
              ...entries.map(([key, label]) => ({ value: key, label }))
            ];
            const scopeSel = createThemedSelect({
              items: selectItems,
              value: insightsAccountScope,
              ariaLabel: copy.allAccounts || '全部账号',
              dataAttr: 'data-ag-ci-account-scope',
              extraClass: 'ag-ci-account-select',
              surfaceEl: pageEl,
              onChange: (nextVal) => {
                insightsAccountScope = String(nextVal || 'all');
                sessionPage = 1;
                pageScrollMemory = pageEl?.scrollTop || 0;
                renderFullPage();
              }
            });
            shellState.scopeSlot.appendChild(scopeSel);
          } else {
            shellState.scopeSlot.hidden = true;
          }
        }
      }

      shellState.profileBtn.hidden = !profileEnabled;

      const activeTopTab = st.activeTab === 'compare' ? 'compare' : 'overview';
      const topTabChanged = shellState.lastTopTab !== null && shellState.lastTopTab !== activeTopTab;
      for (const tabKey of ['overview', 'compare']) {
        const tb = shellState.topTabBtns[tabKey];
        if (tb) tb.setAttribute('aria-selected', activeTopTab === tabKey ? 'true' : 'false');
      }
      if (!shellState.topTabsGlider) {
        shellState.topTabsGlider = attachGliderNow ? attachGliderNow(shellState.topTabs, '.ag-ci-top-tab') : null;
      } else if (topTabChanged) {
        shellState.topTabsGlider.sync?.();
      }
      shellState.lastTopTab = activeTopTab;

      if (activeTopTab === 'compare') {
        lastFullPageRenderSig = '';
        lastFullPageFastPollSig = '';
        const compareMod = resolveModelSpeedCompareMod();
        const isLightTheme = pageEl.getAttribute?.('data-ag-page-theme') === 'light' || resolvePageLightTheme();
        const compareFilters = {
          dateRange: st.dateRange,
          source: sourceFilter,
          accountScope: insightsAccountScope,
          customStart: customDateStart,
          customEnd: customDateEnd,
          todayStr: ledger.todayStr
        };
        const hasFullLedgerStreams = (Array.isArray(ledger.rawSpeedCalls) && ledger.rawSpeedCalls.length > 0)
          || (Array.isArray(ledger.speedRecords) && ledger.speedRecords.length > 0);
        const compareRecords = {
          samples: ledger.rawSpeedCalls,
          speedRecords: ledger.speedRecords,
          speedAggregateBuckets: ledger.speedAggregateBuckets,
          missingCallBuckets: ledger.speedMissingCallBuckets,
          recentRequestLogs: hasFullLedgerStreams ? [] : ledger.recentRequestLogs
        };
        if (compareMod && typeof compareMod.mount === 'function') {
          if (!modelSpeedCompareHostEl) {
            modelSpeedCompareHostEl = doc.createElement('div');
            modelSpeedCompareHostEl.className = 'ag-ci-compare-host';
            modelSpeedCompareHostEl.setAttribute('data-ag-ci-compare-host', 'true');
          }
          if (modelSpeedCompareHostEl.parentElement !== bodySlot) {
            while (bodySlot.firstChild) bodySlot.removeChild(bodySlot.firstChild);
            bodySlot.appendChild(modelSpeedCompareHostEl);
          }
          if (!modelSpeedCompareCtrl) {
            modelSpeedCompareCtrl = compareMod.mount(modelSpeedCompareHostEl, {
              document: doc,
              window: win,
              lang,
              theme: isLightTheme ? 'light' : 'dark',
              records: compareRecords,
              filters: compareFilters,
              onDatePreview: (preview) => {
                if (preview?.effectiveStartDate && preview?.effectiveEndDate) {
                  if (shellState.dateChip) shellState.dateChip.textContent = `${preview.effectiveStartDate} → ${preview.effectiveEndDate}`;
                }
              },
              onDateFilterChange: (nextDate) => {
                const nextRange = String(nextDate?.dateRange || 'all');
                customDateStart = nextRange === 'custom' ? String(nextDate?.customStart || '') : '';
                customDateEnd = nextRange === 'custom' ? String(nextDate?.customEnd || '') : '';
                selectedHeatmapDate = '';
                sessionPage = 1;
                pageScrollMemory = pageEl?.scrollTop || 0;

                if (!pageCtrl.pendingCompareRange) {
                  const { getState, setFilters } = pageCtrl;
                  pageCtrl.getState = () => ({ ...getState(), dateRange: pageCtrl.pendingCompareRange });
                  pageCtrl.setFilters = (patch = {}) => {
                    const dateRange = pageCtrl.pendingCompareRange;
                    delete pageCtrl.pendingCompareRange;
                    Object.assign(pageCtrl, { getState, setFilters });
                    return setFilters({ dateRange, ...patch });
                  };
                }
                pageCtrl.pendingCompareRange = nextRange;
                if (shellState.dateChip) shellState.dateChip.textContent = `${nextDate.effectiveStartDate} → ${nextDate.effectiveEndDate}`;
                for (const rk of ['7d', '30d', 'all']) {
                  shellState.rangeBtns[rk]?.setAttribute?.('aria-pressed', String(rk === nextRange));
                }
                shellState.rangeSegGlider?.sync?.({ immediate: false });
                shellState.lastRange = nextRange;
                shellState.startInp.value = customDateStart;
                shellState.endInp.value = customDateEnd;
              }
            });
          } else {
            modelSpeedCompareCtrl.update({
              lang,
              theme: isLightTheme ? 'light' : 'dark',
              records: compareRecords,
              filters: compareFilters
            });
          }
        } else {
          while (bodySlot.firstChild) bodySlot.removeChild(bodySlot.firstChild);
          const fallbackCard = doc.createElement('div');
          fallbackCard.className = 'ag-ci-card';
          fallbackCard.setAttribute('data-ag-ci-compare-fallback', 'true');
          const tLangCmp = typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function' ? globalThis.__AG_T_FOR_LANG__ : null;
          fallbackCard.textContent = tLangCmp ? tLangCmp(lang, 'insightsDyn.insufficientData') : 'Insufficient data';
          bodySlot.appendChild(fallbackCard);
        }
        if (resetScroll) {
          try { if (pageEl.scrollTop !== 0) pageEl.scrollTop = 0; } catch { }
        } else if (scrollSnap) {
          restoreSurfaceScrollSnapshot(pageEl, scrollSnap);
        }
        return;
      }
      destroyModelSpeedCompare();

      const fullPageContentSig = [
        fastPollSig,
        activeTopTab,
        String(pageEl.getAttribute?.('data-ag-page-theme') || '')
      ].join('§§');

      if (!renderOpts?.force && !topTabChanged && lastFullPageRenderSig === fullPageContentSig && bodySlot.firstChild) {
        lastFullPageFastPollSig = fastPollSig;
        fullPagePollShortCircuitHits += 1;
        if (statAggMemo.ledgerRef === ledger && statAggMemo.statTotals) statAggMemo.hits += 1;
        if (sessionAggMemo.ledgerRef === ledger && sessionAggMemo.groupProjectCounts) sessionAggMemo.hits += 1;
        if (resetScroll) {
          try { if (pageEl.scrollTop !== 0) pageEl.scrollTop = 0; } catch { }
        }
        return;
      }
      lastFullPageRenderSig = fullPageContentSig;
      lastFullPageFastPollSig = fastPollSig;

      const knownProjects = hostProjectMap.labels.length
        ? [...hostProjectMap.labels, copy.ungroupedProject]
        : (ledger.topProjects || []).map((p) => p.name).filter(Boolean);
      if (selectedProjectFilter !== 'all' && !knownProjects.includes(selectedProjectFilter)) selectedProjectFilter = 'all';
      const queryLower = String(st.searchQuery || '').trim().toLowerCase();

      const finPosOrZero = (v) => {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? n : 0;
      };
      const sumSessionTotals = (sessions) => sessions.reduce((acc, s) => {
        acc.tokens += finPosOrZero(s.totalTokens);
        acc.input += finPosOrZero(s.inputTokens);
        acc.cache += finPosOrZero(s.cacheReadTokens);
        const hasOutField = s.outputTokens !== undefined;
        const outVal = finPosOrZero(s.outputTokens);
        acc.output += outVal;
        acc.cost += finPosOrZero(s.costUSD);
        acc.tools += finPosOrZero(s.toolCount);
        acc.turns += finPosOrZero(s.turnCount ?? s.turns ?? s.callCount);
        const durVal = finPosOrZero(s.durationMs);
        acc.duration += durVal;
        acc.toolMs += finPosOrZero(s.toolDurationMs);
        const canMeasureSpeed = !hasOutField || outVal > 0;
        const rate = Number(s.streamingTps ?? s.tps ?? 0);
        if (canMeasureSpeed && Number.isFinite(rate) && rate > 0 && rate <= IV_MAX_PHYSICAL_TPS) {
          acc.rates += rate;
          acc.samples += 1;
        }
        const ttftVal = Number(s.ttftMs);
        if (
          canMeasureSpeed
          && Number.isFinite(ttftVal)
          && ttftVal > 0
          && (!(durVal > 0) || ttftVal <= durVal * IV_SLEEP_TTFT_RATIO + IV_SLEEP_TTFT_GRACE_MS)
        ) {
          acc.ttft += ttftVal;
          acc.ttftSessions += 1;
        }
        acc.calls += finPosOrZero(s.callCount);
        if (finPosOrZero(s.costUSD) > 0) acc.priced += 1;
        if (finPosOrZero(s.cacheReadTokens) > 0 || finPosOrZero(s.inputTokens) > 0) acc.cacheMeasured += 1;
        if (s.archived || s.isArchived) acc.archived += 1;
        return acc;
      }, { tokens: 0, input: 0, cache: 0, output: 0, cost: 0, tools: 0, turns: 0, duration: 0, toolMs: 0, rates: 0, samples: 0, ttft: 0, ttftSessions: 0, calls: 0, priced: 0, cacheMeasured: 0, archived: 0 });

      const statMemoSig = `${ledgerMemoSig}||hm=${selectedHeatmapDate}|proj=${selectedProjectFilter}|u=${showUntitledSessions ? 1 : 0}`;
      let statSessions;
      let statTotals;
      let projectRows;
      if (statAggMemo.ledgerRef === ledger && statAggMemo.sig === statMemoSig && statAggMemo.statTotals) {
        statAggMemo.hits += 1;
        statSessions = statAggMemo.statSessions;
        statTotals = statAggMemo.statTotals;
        projectRows = statAggMemo.projectRows;
      } else {
        statSessions = [];
        const projectAgg = new Map();
        for (const s of enrichedSessions) {
          if (!s) continue;
          if (!showUntitledSessions && !s.hasReadableTitle) continue;
          if (selectedHeatmapDate) {
            const days = s._effDays || (Array.isArray(s.dayKeys) && s.dayKeys.length ? s.dayKeys : [s.date]);
            if (!days.includes(selectedHeatmapDate)) continue;
          }
          const pName = String(s.resolvedProject || '').trim();
          if (pName && pName !== copy.ungroupedProject) {
            const row = projectAgg.get(pName) || { name: pName, count: 0, tokens: 0, costUSD: 0 };
            row.count += 1;
            row.tokens += Number(s.totalTokens || 0);
            row.costUSD += Number(s.costUSD || 0);
            projectAgg.set(pName, row);
          }
          if (selectedProjectFilter !== 'all' && s.resolvedProject !== selectedProjectFilter) continue;
          statSessions.push(s);
        }
        statTotals = sumSessionTotals(statSessions);
        projectRows = Array.from(projectAgg.values())
          .sort((a, b) => (b.tokens - a.tokens) || (b.count - a.count));
        statAggMemo = {
          sig: statMemoSig,
          ledgerRef: ledger,
          statSessions,
          statTotals,
          projectRows,
          hits: statAggMemo.hits
        };
      }

      const sessionAggSig = `${statMemoSig}|q=${queryLower}|skill=${selectedSkillFilter}|tool=${selectedToolFilter}|cmd=${selectedCommandFilter}|arch=${archiveFilter}|sort=${sessionSortBy}`;
      let scopedSessions;
      let memoGridSessions;
      let memoGroupScopeSessions;
      let memoGroupProjectCounts;
      if (sessionAggMemo.ledgerRef === ledger && sessionAggMemo.sig === sessionAggSig && sessionAggMemo.groupProjectCounts) {
        sessionAggMemo.hits += 1;
        scopedSessions = sessionAggMemo.scopedSessions;
        memoGridSessions = sessionAggMemo.gridSessions;
        memoGroupScopeSessions = sessionAggMemo.groupScopeSessions;
        memoGroupProjectCounts = sessionAggMemo.groupProjectCounts;
      } else {
        scopedSessions = [];
        memoGroupScopeSessions = [];
        memoGroupProjectCounts = new Map();
        for (const s of enrichedSessions) {
          if (!s) continue;
          if (!showUntitledSessions && !s.hasReadableTitle && archiveFilter !== 'archived') continue;
          if (selectedHeatmapDate) {
            const days = s._effDays || (Array.isArray(s.dayKeys) && s.dayKeys.length ? s.dayKeys : [s.date]);
            if (!days.includes(selectedHeatmapDate)) continue;
          }
          if (selectedSkillFilter && !(Array.isArray(s.skillNames) && s.skillNames.includes(selectedSkillFilter))) continue;
          if (selectedToolFilter && !(Array.isArray(s.toolNames) && s.toolNames.includes(selectedToolFilter))) continue;
          if (selectedCommandFilter && !(Array.isArray(s.commandPrograms) && s.commandPrograms.includes(selectedCommandFilter))) continue;
          if (archiveFilter === 'active' && (s.archived || s.isArchived)) continue;
          if (archiveFilter === 'archived' && !(s.archived || s.isArchived)) continue;
          if (queryLower) {
            const hay = s._searchHayLower || `${s.resolvedTitle} ${s.resolvedProject} ${s.sessionId} ${s.lastSnippet}`.toLowerCase();
            if (!hay.includes(queryLower)) continue;
          }
          memoGroupScopeSessions.push(s);
          const grpName = String(s.resolvedProject || '').trim();
          if (grpName) {
            memoGroupProjectCounts.set(grpName, (memoGroupProjectCounts.get(grpName) || 0) + 1);
          }
          if (selectedProjectFilter !== 'all' && s.resolvedProject !== selectedProjectFilter) continue;
          scopedSessions.push(s);
        }
        memoGridSessions = scopedSessions.slice();
        if (sessionSortBy === 'tokens') {
          memoGridSessions.sort((a, b) => Number(b.totalTokens || 0) - Number(a.totalTokens || 0));
        } else if (sessionSortBy === 'context') {
          memoGridSessions.sort((a, b) => Number(b.ctxUsed || 0) - Number(a.ctxUsed || 0));
        } else {
          memoGridSessions.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
        }
        sessionAggMemo = {
          sig: sessionAggSig,
          ledgerRef: ledger,
          scopedSessions,
          gridSessions: memoGridSessions,
          groupScopeSessions: memoGroupScopeSessions,
          groupProjectCounts: memoGroupProjectCounts,
          hits: sessionAggMemo.hits
        };
      }

      const statsActive = Boolean(selectedHeatmapDate || selectedProjectFilter !== 'all');
      const kpiSessions = statsActive ? statSessions.length : Number(summary.sessionCount ?? enrichedSessions.length);
      const kpiTokens = statsActive ? statTotals.tokens : Number(summary.totalTokens || 0);
      const kpiCost = statsActive ? statTotals.cost : Number(summary.apiCostUSD || 0);
      const kpiCostLabel = statsActive ? formatUsdShort(kpiCost) : (summary.apiCostLabel || formatUsdShort(kpiCost));
      const kpiCacheBase = statTotals.input + statTotals.cache;
      const kpiCachePct = statsActive
        ? (kpiCacheBase > 0 ? Number(((statTotals.cache / kpiCacheBase) * 100).toFixed(1)) : null)
        : summary.cacheHitPct;
      const kpiTools = statsActive ? statTotals.tools : Number(summary.toolCalls || 0);
      const kpiActiveMs = statsActive ? statTotals.duration : Number(summary.activeTimeMs || 0);
      const kpiTurns = statsActive ? statTotals.turns : Number(summary.totalTurnsCount || 0);
      const kpiPriced = statsActive ? statTotals.priced : Number(summary.pricedSessionCount || 0);
      const kpiCacheMeasured = statsActive ? statTotals.cacheMeasured : Number(summary.cacheMeasuredCount || 0);
      const kpiArchived = statsActive ? statTotals.archived : Number(summary.archivedSessionCount || 0);
      const kpiActiveLabel = kpiActiveMs > 0 ? formatDurationCompact(kpiActiveMs) : (statsActive ? '--' : (summary.activeTimeLabel || '--'));

      const daySessionCount = cachedDaySessionCount;
      const calendar = buildCalendarHeatmapWeeks(ledger.allDailyMap, ledger.todayStr, 8, lang);
      const heatMode = st.heatmapMetric === 'sessions' ? 'sessions' : 'tokens';
      const tokenScaleSpec = heatMode === 'tokens'
        ? buildUnifiedTokenHeatScaleSpec(ledger.allDailyMap, ledger.todayStr, {
          winRef: win,
          depsRef: deps,
          explicitConfig: latestHeatThresholdConfig || deps?.heatThresholdConfig || null
        })
        : null;

      const sessionsForDay = (date, count) => Math.max(Number(count) || 0, daySessionCount.get(date) || 0);
      const heatValueOf = (cell) => {
        if (!cell || cell.future) return 0;
        if (heatMode === 'sessions') return sessionsForDay(cell.date, cell.sessions);
        return Number(cell.tokens || 0);
      };
      const heatMax = calendar.columns.reduce((max, col) => {
        for (const cell of col.days) max = Math.max(max, heatValueOf(cell));
        return max;
      }, 0);

      const row1 = doc.createElement('div');
      row1.className = 'ag-ci-first ag-ci-row1-overview';
      row1.setAttribute('data-om-ci-row', '1');

      if (!shellState.kpiGridEl) {
        shellState.kpiGridEl = doc.createElement('div');
        shellState.kpiGridEl.className = 'ag-ci-kpi-grid-2x3 ag-ci-kpis';
      }
      const kpiGrid = shellState.kpiGridEl;
      const rawScopedTps = statsActive ? (statTotals.samples > 0 ? statTotals.rates / statTotals.samples : 0) : Number(summary.avgTps || 0);
      const scopedTps = Number.isFinite(rawScopedTps) && rawScopedTps > 0 && rawScopedTps <= IV_MAX_PHYSICAL_TPS ? rawScopedTps : 0;
      const rawAvgTtftMs = statsActive ? (statTotals.ttftSessions > 0 ? statTotals.ttft / statTotals.ttftSessions : 0) : Number(summary.avgTtftMs || 0);
      const avgTtftMs = Number.isFinite(rawAvgTtftMs) && rawAvgTtftMs > 0 ? rawAvgTtftMs : 0;
      const kpis = [
        ['sessions', copy.kpiSessions + ' / ' + copy.kpiModelCallsSub, String(kpiSessions) + " / " + formatCompactCount(statsActive ? statTotals.calls : summary.totalCalls || 0), `${copy.kpiArchivedSub} ${kpiArchived}`],
        ['tokens', copy.kpiTokens, formatCompactCount(kpiTokens), `${kpiTurns} ${copy.kpiTurnsSub}`],
        ['cost', copy.kpiApiCost, kpiCostLabel, `${kpiPriced} ${copy.kpiPricedSub}`],
        ['cache', copy.kpiCacheHit, kpiCachePct !== null && kpiCachePct !== undefined && Number.isFinite(kpiCachePct) ? `${kpiCachePct}%` : '--', `${kpiCacheMeasured} ${copy.kpiComputedSub}`],
        ['speed', copy.distAvgTps, scopedTps > 0 ? scopedTps.toFixed(1) + ' tok/s' : '—', copy.kpiToolCalls + ' ' + formatCompactCount(kpiTools)],
        ['ttft', copy.distAvgTtft, avgTtftMs > 0 ? formatDurationCompact(avgTtftMs) : '—', copy.kpiActiveTime + ' ' + kpiActiveLabel]
      ];
      for (const [kKey, lbl, val, subTxt] of kpis) {
        let entry = shellState.kpiCardMap.get(kKey);
        if (!entry) {
          const card = doc.createElement('div');
          card.className = 'ag-ci-kpi-card';
          card.setAttribute('data-kpi-key', kKey);
          const lEl = doc.createElement('span');
          lEl.className = 'ag-ci-kpi-label';
          const vEl = doc.createElement('span');
          vEl.className = 'ag-ci-kpi-val';
          const sEl = doc.createElement('span');
          sEl.className = 'ag-ci-kpi-sub';
          card.appendChild(lEl);
          card.appendChild(vEl);
          card.appendChild(sEl);
          entry = { card, lEl, vEl, sEl };
          shellState.kpiCardMap.set(kKey, entry);
          kpiGrid.appendChild(card);
        } else if (entry.card.parentElement !== kpiGrid) {
          kpiGrid.appendChild(entry.card);
        }
        if (entry.lEl.textContent !== lbl) entry.lEl.textContent = lbl;
        if (entry.vEl.textContent !== val) entry.vEl.textContent = val;
        if (entry.sEl.textContent !== subTxt) entry.sEl.textContent = subTxt;
      }
      row1.appendChild(kpiGrid);

      const chartCard = doc.createElement('div');
      chartCard.className = 'ag-ci-card ag-ci-usage-card';
      chartCard.setAttribute('data-ag-ci-7d-chart', 'true');
      chartCard.setAttribute('data-om-ci-range-chart', 'true');
      const chartHdr = doc.createElement('div');
      chartHdr.className = 'ag-ci-card-hdr';
      const chartTitle = doc.createElement('div');
      chartTitle.className = 'ag-ci-card-title';
      chartTitle.textContent = copy.chart7dTitle;
      const chartLegend = doc.createElement('div');
      chartLegend.className = 'ag-ci-subtitle ag-ci-chart-legend';
      const tokKey = doc.createElement('span');
      tokKey.className = 'ag-ci-usage-key-item';
      const tokSwatch = doc.createElement('i');
      tokSwatch.className = 'ag-ci-usage-swatch ag-ci-usage-tokens';
      tokKey.appendChild(tokSwatch);
      const tokKeyLabel = doc.createElement('span');
      tokKeyLabel.textContent = copy.chart7dTokensLegend;
      tokKey.appendChild(tokKeyLabel);
      const costKey = doc.createElement('span');
      costKey.className = 'ag-ci-usage-key-item';
      const costSwatch = doc.createElement('i');
      costSwatch.className = 'ag-ci-usage-swatch ag-ci-usage-cost';
      costKey.appendChild(costSwatch);
      const costKeyLabel = doc.createElement('span');
      costKeyLabel.textContent = copy.chart7dCostLegend;
      costKey.appendChild(costKeyLabel);
      chartLegend.appendChild(tokKey);
      chartLegend.appendChild(costKey);
      chartHdr.appendChild(chartTitle);
      chartHdr.appendChild(chartLegend);
      chartCard.appendChild(chartHdr);

      const usage7d = Array.isArray(ledger.dailySeries7d) ? ledger.dailySeries7d : [];
      const maxUsageTok = Math.max(1, ...usage7d.map((d) => Number(d.tokens || 0)));
      const maxUsageCost = Math.max(0.01, ...usage7d.map((d) => Number(d.costUSD || 0)));
      const usagePlot = doc.createElement('div');
      usagePlot.className = 'ag-ci-usage-plot';
      const railL = doc.createElement('div');
      railL.className = 'ag-ci-usage-rail ag-ci-usage-rail-l';
      const railR = doc.createElement('div');
      railR.className = 'ag-ci-usage-rail ag-ci-usage-rail-r';
      for (const pct of [100, 75, 50, 25, 0]) {
        const l = doc.createElement('span');
        l.className = 'ag-ci-usage-tick';
        l.style.top = `${100 - pct}%`;
        l.textContent = pct === 0 ? '0' : formatCompactCount(Math.round((maxUsageTok * pct) / 100));
        railL.appendChild(l);
        const r = doc.createElement('span');
        r.className = 'ag-ci-usage-tick';
        r.style.top = `${100 - pct}%`;
        r.textContent = pct === 0 ? '0' : formatUsdShort((maxUsageCost * pct) / 100);
        railR.appendChild(r);
      }
      const usageCanvas = doc.createElement('div');
      usageCanvas.className = 'ag-ci-usage-canvas';
      for (const pct of [100, 75, 50, 25, 0]) {
        const line = doc.createElement('span');
        line.className = `ag-ci-usage-line${pct === 0 ? ' ag-ci-usage-line-base' : ''}`;
        line.setAttribute('data-usage-pct', String(pct));
        if (pct === 100) {
          line.style.top = '0';
        } else {
          line.style.bottom = `${pct}%`;
        }
        usageCanvas.appendChild(line);
      }
      const usageCols = doc.createElement('div');
      usageCols.className = 'ag-ci-usage-cols';
      usageCols.setAttribute('data-bar-count', String(usage7d.length));
      for (const item of usage7d) {
        const col = doc.createElement('div');
        col.className = 'ag-ci-usage-col ag-ci-7d-col';
        col.setAttribute('data-date', item.date);
        if (item.date === ledger.todayStr) col.setAttribute('data-today', 'true');
        const tipText = `${item.date}\n${copy.chart7dTokensLegend} ${formatCompactCount(item.tokens)}\n${copy.chart7dCostLegend} ${formatUsdShort(item.costUSD)}`;
        const pair = doc.createElement('div');
        pair.className = 'ag-ci-usage-bars';
        const bTok = doc.createElement('span');
        bTok.className = 'ag-ci-7d-bar-tok ag-ci-usage-bar ag-ci-usage-tokens';
        bTok.setAttribute('data-date', item.date);
        bTok.setAttribute('data-bar-metric', 'tokens');
        const tokPct = item.tokens > 0 ? Math.max(4, Math.round((item.tokens / maxUsageTok) * 100)) : 0;
        bTok.style.height = `${tokPct}%`;
        if (tokPct > 0) {
          setChartHoverDetails(bTok, tipText);
        } else {
          bTok.style.minHeight = '0';
          bTok.style.pointerEvents = 'none';
        }
        const bCost = doc.createElement('span');
        bCost.className = 'ag-ci-7d-bar-cost ag-ci-usage-bar ag-ci-usage-cost';
        bCost.setAttribute('data-date', item.date);
        bCost.setAttribute('data-bar-metric', 'cost');
        const costPct = item.costUSD > 0 ? Math.max(4, Math.round((item.costUSD / maxUsageCost) * 100)) : 0;
        bCost.style.height = `${costPct}%`;
        if (costPct > 0) {
          setChartHoverDetails(bCost, tipText);
        } else {
          bCost.style.minHeight = '0';
          bCost.style.pointerEvents = 'none';
        }
        pair.appendChild(bTok);
        pair.appendChild(bCost);
        col.appendChild(pair);
        usageCols.appendChild(col);
      }
      usageCanvas.appendChild(usageCols);
      const usageDays = doc.createElement('div');
      usageDays.className = 'ag-ci-usage-days';
      for (const item of usage7d) {
        const lbl = doc.createElement('span');
        lbl.className = 'ag-ci-usage-day ag-ci-7d-lbl';
        lbl.textContent = String(item.date || '').slice(5);
        usageDays.appendChild(lbl);
      }
      usagePlot.appendChild(railL);
      usagePlot.appendChild(usageCanvas);
      usagePlot.appendChild(railR);
      usagePlot.appendChild(usageDays);
      chartCard.appendChild(usagePlot);
      row1.appendChild(chartCard);

      const heatCard = doc.createElement('div');
      heatCard.className = 'ag-ci-card ag-ci-heat-card';
      heatCard.setAttribute('data-om-ci-heatmap', 'true');
      heatCard.setAttribute('data-heatmap-direction', 'ltr');
      heatCard.setAttribute('data-heat-days', String(calendar.columns.length * 7));
      if (tokenScaleSpec) heatCard.setAttribute('data-threshold-mode', tokenScaleSpec.mode);
      const heatHdr = doc.createElement('div');
      heatHdr.className = 'ag-ci-card-hdr';
      const heatTitle = doc.createElement('div');
      heatTitle.className = 'ag-ci-card-title';
      heatTitle.textContent = copy.heatmapTitle;
      const metricChanged = shellState.lastHeatMode !== null && shellState.lastHeatMode !== heatMode;
      for (const mk of ['sessions', 'tokens']) {
        const mb = shellState.metricBtns[mk];
        if (mb) mb.setAttribute('aria-pressed', heatMode === mk ? 'true' : 'false');
      }
      heatHdr.appendChild(heatTitle);
      heatHdr.appendChild(shellState.metricSeg);
      heatCard.appendChild(heatHdr);

      const heatBody = doc.createElement('div');
      heatBody.className = 'ag-ci-heat-body';
      const weekdayCol = doc.createElement('div');
      weekdayCol.className = 'ag-ci-heat-weekdays';
      const weekdayLabels = (() => {
        try {
          const gWd = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
          const dateLoc = (gWd && typeof gWd.__AG_GET_PANEL_DATE_LOCALE__ === 'function') ? gWd.__AG_GET_PANEL_DATE_LOCALE__(lang) : lang;
          if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
            const fmtWd = new Intl.DateTimeFormat(dateLoc, { weekday: 'narrow', timeZone: 'UTC' });
            return [0, 1, 2, 3, 4, 5, 6].map((offset) => fmtWd.format(new Date(Date.UTC(2024, 0, 1 + offset))));
          }
        } catch { }
        return ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
      })();
      for (const label of weekdayLabels) {
        const wd = doc.createElement('span');
        wd.className = 'ag-ci-heat-weekday';
        wd.textContent = label;
        weekdayCol.appendChild(wd);
      }
      const heatCols = doc.createElement('div');
      heatCols.className = 'ag-ci-heat-cols';
      for (const column of calendar.columns) {
        const col = doc.createElement('div');
        col.className = 'ag-ci-heat-col';
        const month = doc.createElement('span');
        month.className = 'ag-ci-heat-month';
        month.textContent = column.label || '';
        col.appendChild(month);
        for (const cell of column.days) {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'ag-ci-heat-cell';
          btn.setAttribute('data-date', cell.date);
          btn.setAttribute('data-om-heat-date', cell.date);
          let cellLevel = 0;
          if (cell.future) {
            btn.setAttribute('data-future', 'true');
            btn.setAttribute('data-level', '0');
            btn.disabled = true;
            const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
            const futureHint = (g && typeof g.__AG_T_FOR_LANG__ === 'function')
              ? g.__AG_T_FOR_LANG__(lang, 'insightsDyn.futureDateTip', { date: cell.date })
              : `${cell.date} · Future date, no records`;
            btn.title = futureHint;
            btn.setAttribute('data-disabled-hint', futureHint);
          } else {
            const rawVal = heatValueOf(cell);
            cellLevel = (heatMode === 'tokens' && tokenScaleSpec)
              ? tokenScaleSpec.resolveLevel(rawVal)
              : heatLevelOf(rawVal, heatMax);
            btn.setAttribute('data-level', String(cellLevel));
            btn.setAttribute('data-selected', selectedHeatmapDate === cell.date ? 'true' : 'false');
            btn.setAttribute('aria-pressed', selectedHeatmapDate === cell.date ? 'true' : 'false');
          }
          if (cell.date === ledger.todayStr) btn.setAttribute('data-today', 'true');
          const cellSessions = sessionsForDay(cell.date, cell.sessions);
          const tierTipTag = (!cell.future && heatMode === 'tokens' && tokenScaleSpec)
            ? (tokenScaleSpec.tierRangeLabels?.[cellLevel] || `L${cellLevel}`)
            : '';
          const tipText = heatMode === 'sessions'
            ? `${cell.date}\n${cellSessions} ${copy.heatmapModeSessions} · ${formatUsdShort(cell.costUSD)}`
            : `${cell.date}\n${formatCompactCount(cell.tokens)} tok · ${formatUsdShort(cell.costUSD)}${tierTipTag ? `\n${tierTipTag}` : ''}`;
          if (cell.future) btn.setAttribute('aria-label', cell.date);
          else setChartHoverDetails(btn, tipText);
          btn.addEventListener('click', () => {
            if (cell.future) return;
            selectedHeatmapDate = selectedHeatmapDate === cell.date ? '' : cell.date;
            sessionPage = 1;
            pageScrollMemory = pageEl?.scrollTop || 0;
            renderFullPage();
          });
          col.appendChild(btn);
        }
        heatCols.appendChild(col);
      }
      heatBody.appendChild(weekdayCol);
      heatBody.appendChild(heatCols);
      heatCard.appendChild(heatBody);

      const legend = doc.createElement('div');
      legend.className = 'ag-ci-heat-legend';
      const lessLabel = doc.createElement('span');
      lessLabel.textContent = copy.heatmapLegendLess;
      legend.appendChild(lessLabel);
      for (const level of [0, 1, 2, 3, 4]) {
        const dot = doc.createElement('i');
        dot.className = 'ag-ci-heat-cell';
        dot.setAttribute('data-level', String(level));
        if (heatMode === 'tokens' && tokenScaleSpec) {
          const tierRangeLabel = tokenScaleSpec.tierRangeLabels?.[level] || `L${level}`;
          const exactRange = tokenScaleSpec.exactLabels?.[level] || '';
          const unitSuffix = (exactRange && exactRange !== '∅') ? ` ${copy.heatmapModeTokens}` : '';
          dot.setAttribute('data-range-label', tierRangeLabel);
          dot.title = `${tierRangeLabel}${unitSuffix}`;
          dot.setAttribute('aria-label', dot.title);
        }
        legend.appendChild(dot);
      }
      const moreLabel = doc.createElement('span');
      moreLabel.textContent = copy.heatmapLegendMore;
      legend.appendChild(moreLabel);
      heatCard.appendChild(legend);

      if (selectedHeatmapDate) {
        const selRec = ledger.allDailyMap?.[selectedHeatmapDate] || null;
        const selSessions = sessionsForDay(selectedHeatmapDate, selRec?.sessions);
        const detailBar = doc.createElement('div');
        detailBar.className = 'ag-ci-heat-detail-bar';
        detailBar.setAttribute('data-om-selected-day', selectedHeatmapDate);
        const infoSp = doc.createElement('span');
        infoSp.textContent = `${copy.heatmapDayDetail} ${selectedHeatmapDate} · ${formatCompactCount(selRec?.total || 0)} tok · ${selSessions} ${copy.heatmapModeSessions} · ${formatUsdShort(selRec?.costUSD || 0)}`;
        const clrBtn = doc.createElement('button');
        clrBtn.type = 'button';
        clrBtn.className = 'ag-ci-btn ag-ci-btn-quiet';
        clrBtn.textContent = copy.heatmapClearDay;
        clrBtn.addEventListener('click', () => {
          selectedHeatmapDate = '';
          sessionPage = 1;
          pageScrollMemory = pageEl?.scrollTop || 0;
          renderFullPage();
        });
        detailBar.appendChild(infoSp);
        detailBar.appendChild(clrBtn);
        heatCard.appendChild(detailBar);
      }
      row1.appendChild(heatCard);

      const row2 = doc.createElement('div');
      row2.className = 'ag-ci-grid-2';
      row2.setAttribute('data-om-ci-row', '2');

      const tokCard = doc.createElement('div');
      tokCard.className = 'ag-ci-card';
      tokCard.setAttribute('data-om-ci-card', 'token-stats');
      const tokHdr = doc.createElement('div');
      tokHdr.className = 'ag-ci-card-hdr';
      const tokTitle = doc.createElement('div');
      tokTitle.className = 'ag-ci-card-title';
      tokTitle.textContent = copy.tokenStatsTitle;
      const tokBadge = doc.createElement('span');
      tokBadge.className = 'ag-ci-subtitle';
      tokBadge.textContent = `${copy.kpiCacheHit} ${kpiCachePct !== null && kpiCachePct !== undefined ? `${kpiCachePct}%` : '--'}`;
      tokHdr.appendChild(tokTitle);
      tokHdr.appendChild(tokBadge);
      tokCard.appendChild(tokHdr);

      const tokInput = statsActive ? statTotals.input : Number(summary.inputTokens || 0);
      const tokCache = statsActive ? statTotals.cache : Number(summary.cacheReadTokens || 0);
      const tokOutput = statsActive ? statTotals.output : Number(summary.outputTokens || 0);
      const tokTotal = statsActive ? statTotals.tokens : Number(summary.totalTokens || 0);
      const tokSegs = [
        { label: copy.distInput, value: tokInput, color: '#10b981' },
        { label: copy.distCache, value: tokCache, color: '#06b6d4' },
        { label: copy.distOutput, value: tokOutput, color: '#3b82f6' }
      ];
      const tokBody = doc.createElement('div');
      tokBody.className = 'ag-ci-breakdown';
      const tokSvg = createSpectrum(tokSegs, formatCompactCount(tokTotal));
      tokBody.appendChild(tokSvg);
      const tokLeg = doc.createElement('div');
      tokLeg.className = 'ag-ci-values';
      const totMix = Math.max(1, tokInput + tokCache + tokOutput);
      for (const s of tokSegs) {
        const it = doc.createElement('div');
        it.className = 'ag-ci-legend-item';
        it.setAttribute('data-seg-row', s.label);
        const pct = Math.round((s.value / totMix) * 100);
        const valText = `${formatCompactCount(s.value)} · ${pct}%`;
        const tipText = `${s.label}\n${valText}`;
        const left = doc.createElement('span');
        left.className = 'ag-ci-legend-label ag-ci-legend-hit';
        left.setAttribute('data-seg-label', s.label);
        setChartHoverDetails(left, tipText);
        const dot = doc.createElement('i');
        dot.className = 'ag-ci-legend-dot';
        dot.style.background = s.color;
        const lblSp = doc.createElement('span');
        lblSp.textContent = s.label;
        left.appendChild(dot);
        left.appendChild(lblSp);
        const right = doc.createElement('strong');
        right.className = 'ag-ci-legend-val ag-ci-legend-hit';
        right.setAttribute('data-seg-label', s.label);
        right.style.fontVariantNumeric = 'tabular-nums';
        right.textContent = valText;
        setChartHoverDetails(right, tipText, { focusable: false });
        it.appendChild(left);
        it.appendChild(right);
        tokLeg.appendChild(it);
      }
      tokBody.appendChild(tokLeg);
      tokCard.appendChild(tokBody);
      row2.appendChild(tokCard);

      const timeCard = doc.createElement('div');
      timeCard.className = 'ag-ci-card';
      timeCard.setAttribute('data-om-ci-card', 'timing-stats');
      const timeHdr = doc.createElement('div');
      timeHdr.className = 'ag-ci-card-hdr';
      const timeTitle = doc.createElement('div');
      timeTitle.className = 'ag-ci-card-title';
      timeTitle.textContent = copy.timingStatsTitle;
      const tpsBadge = doc.createElement('span');
      tpsBadge.className = 'ag-ci-subtitle';
      tpsBadge.textContent = scopedTps > 0 ? `${scopedTps.toFixed(1)} tok/s` : '-- tok/s';
      timeHdr.appendChild(timeTitle);
      timeHdr.appendChild(tpsBadge);
      timeCard.appendChild(timeHdr);

      const timeTotalMs = statsActive ? statTotals.duration : Number(summary.activeTimeMs || 0);
      const timeTtftMs = statsActive ? statTotals.ttft : Number(summary.totalTtftMs || 0);
      const timeToolMs = statsActive ? statTotals.toolMs : Number(summary.toolExecMsTotal || 0);
      const genMs = Math.max(0, timeTotalMs - timeTtftMs - timeToolMs);
      const realTimeSegs = [
        { label: copy.timingWaitLabel, value: timeTtftMs, color: '#f59e0b' },
        { label: copy.timingGenLabel, value: genMs, color: '#3b82f6' },
        { label: copy.timingToolLabel, value: timeToolMs, color: '#10b981' }
      ].filter((x) => x.value > 0);
      const timeBody = doc.createElement('div');
      timeBody.className = 'ag-ci-breakdown';
      const realTimeTotalMs = realTimeSegs.reduce((acc, x) => acc + Math.max(0, Number(x.value || 0)), 0);
      const timeSvg = createSpectrum(realTimeSegs, timeTotalMs > 0 ? formatDurationCompact(timeTotalMs) : '--', { waterfall:true });
      timeBody.appendChild(timeSvg);
      const timeLeg = doc.createElement('div');
      timeLeg.className = 'ag-ci-values';
      if (!realTimeSegs.length) {
        const em = doc.createElement('div');
        em.className = 'ag-ci-subtitle';
        em.textContent = copy.timingEmpty;
        timeLeg.appendChild(em);
      } else {
        for (const s of realTimeSegs) {
          const it = doc.createElement('div');
          it.className = 'ag-ci-legend-item';
          it.setAttribute('data-seg-row', s.label);
          const pct = realTimeTotalMs > 0 ? Math.round((s.value / realTimeTotalMs) * 100) : 0;
          const valText = `${formatDurationCompact(s.value)} · ${pct}%`;
          const tipText = `${s.label}\n${valText}`;
          const left = doc.createElement('span');
          left.className = 'ag-ci-legend-label ag-ci-legend-hit';
          left.setAttribute('data-seg-label', s.label);
          setChartHoverDetails(left, tipText);
          const dot = doc.createElement('i');
          dot.className = 'ag-ci-legend-dot';
          dot.style.background = s.color;
          const lblSp = doc.createElement('span');
          lblSp.textContent = s.label;
          left.appendChild(dot);
          left.appendChild(lblSp);
          const right = doc.createElement('strong');
          right.className = 'ag-ci-legend-val ag-ci-legend-hit';
          right.setAttribute('data-seg-label', s.label);
          right.style.fontVariantNumeric = 'tabular-nums';
          right.textContent = valText;
          setChartHoverDetails(right, tipText, { focusable: false });
          it.appendChild(left);
          it.appendChild(right);
          timeLeg.appendChild(it);
        }
        if (avgTtftMs > 0) {
          const it = doc.createElement('div');
          it.className = 'ag-ci-legend-item';
          const lblSp = doc.createElement('span');
          lblSp.textContent = copy.distAvgTtft;
          it.appendChild(lblSp);
          const r = doc.createElement('strong');
          r.textContent = formatDurationCompact(avgTtftMs);
          it.appendChild(r);
          timeLeg.appendChild(it);
        }
      }
      timeBody.appendChild(timeLeg);
      timeCard.appendChild(timeBody);
      row2.appendChild(timeCard);

      const rankGrid = doc.createElement('div');
      rankGrid.className = 'ag-ci-grid-4';
      rankGrid.setAttribute('data-om-ci-row', '3');
      const projectTokenTotal = projectRows.reduce((s, p) => s + Number(p.tokens || 0), 0);
      const scopedTallyRows = (rows, dateKey) => (Array.isArray(rows) ? rows : [])
        .map((row) => ({
          ...row,
          count: dateKey ? Number(row?.byDate?.[dateKey] || 0) : Number(row?.count || 0)
        }))
        .filter((row) => Number(row.count) > 0);
      const skillRows = scopedTallyRows(ledger.topSkills, selectedHeatmapDate);
      const toolRows = scopedTallyRows(ledger.topTools, selectedHeatmapDate);
      const commandRows = scopedTallyRows(ledger.topCommands, selectedHeatmapDate);
      const skillLoadTotal = skillRows.reduce((s, p) => s + Number(p.count || 0), 0);
      const toolCallTotal = toolRows.reduce((s, p) => s + Number(p.count || 0), 0);
      const commandRunTotal = commandRows.reduce((s, p) => s + Number(p.count || 0), 0);
      const pickAndRender = (field, name) => {
        if (field === 'projects') selectedProjectFilter = selectedProjectFilter === name ? 'all' : name;
        if (field === 'skills') selectedSkillFilter = selectedSkillFilter === name ? '' : name;
        if (field === 'tools') selectedToolFilter = selectedToolFilter === name ? '' : name;
        if (field === 'commands') selectedCommandFilter = selectedCommandFilter === name ? '' : name;
        sessionPage = 1;
        pageScrollMemory = pageEl?.scrollTop || 0;
        renderFullPage();
      };
      rankGrid.appendChild(renderRankCard(copy.rankProjectsTitle, projectRows, copy.rankEmpty, {
        kind: 'projects',
        selected: selectedProjectFilter === 'all' || selectedProjectFilter === copy.ungroupedProject ? null : selectedProjectFilter,
        summary: `${projectRows.length} ${copy.unitProjects} · ${formatCompactCount(projectTokenTotal)}`,
        maxRows: 24,
        units: { sessions: copy.unitSessions },
        onSelect: (name) => pickAndRender('projects', name)
      }));
      rankGrid.appendChild(renderRankCard(copy.rankToolsTitle, toolRows, copy.rankEmpty, {
        kind: 'tools',
        selected: selectedToolFilter || null,
        summary: `${toolRows.length} ${copy.unitTools} · ${formatCompactCount(toolCallTotal)} ${copy.unitTimes}`,
        units: { sessions: copy.unitSessions },
        onSelect: (name) => pickAndRender('tools', name)
      }));
      rankGrid.appendChild(renderRankCard(copy.rankSkillsTitle, skillRows, copy.rankEmpty, {
        kind: 'skills',
        selected: selectedSkillFilter || null,
        summary: `${skillRows.length} ${copy.unitSkills} · ${formatCompactCount(skillLoadTotal)} ${copy.unitTimes}`,
        units: { sessions: copy.unitSessions },
        onSelect: (name) => pickAndRender('skills', name)
      }));
      rankGrid.appendChild(renderRankCard(copy.rankCommandsTitle, commandRows, copy.rankEmpty, {
        kind: 'commands',
        selected: selectedCommandFilter || null,
        summary: `${commandRows.length} ${copy.unitCommands} · ${formatCompactCount(commandRunTotal)} ${copy.unitTimes}`,
        units: { sessions: copy.unitSessions },
        onSelect: (name) => pickAndRender('commands', name)
      }));

      const sessCard = doc.createElement('div');
      sessCard.className = 'ag-ci-card ag-ci-sessions-card';
      sessCard.setAttribute('data-om-ci-row', '4');

      const gridSessions = memoGridSessions;
      const untitledTotal = cachedUntitledTotal;
      const sessToolbar = doc.createElement('div');
      sessToolbar.className = 'ag-ci-session-toolbar';
      const sessLeft = doc.createElement('div');
      sessLeft.className = 'ag-ci-session-head-left';
      const sessTitle = doc.createElement('div');
      sessTitle.className = 'ag-ci-card-title ag-ci-sessions-title';
      sessTitle.textContent = copy.sessionsTitle;
      const sessCount = doc.createElement('span');
      sessCount.className = 'ag-ci-session-count';
      sessCount.textContent = String(gridSessions.length);
      sessLeft.appendChild(sessTitle);
      sessLeft.appendChild(sessCount);
      const activeChips = doc.createElement('div');
      activeChips.className = 'ag-ci-active-filters';
      const addFilterChip = (label, onClear) => {
        const chip = doc.createElement('button');
        chip.type = 'button';
        chip.className = 'ag-ci-filter-chip';
        chip.textContent = `${label} ×`;
        chip.title = label;
        chip.addEventListener('click', onClear);
        activeChips.appendChild(chip);
      };
      if (selectedHeatmapDate) {
        addFilterChip(selectedHeatmapDate, () => { selectedHeatmapDate = ''; sessionPage = 1; pageScrollMemory = pageEl?.scrollTop || 0; renderFullPage(); });
      }
      if (selectedProjectFilter !== 'all') {
        addFilterChip(`${copy.rankProjectsTitle}: ${selectedProjectFilter}`, () => { selectedProjectFilter = 'all'; sessionPage = 1; pageScrollMemory = pageEl?.scrollTop || 0; renderFullPage(); });
      }
      if (selectedSkillFilter) {
        addFilterChip(`${copy.rankSkillsTitle}: ${selectedSkillFilter}`, () => { selectedSkillFilter = ''; sessionPage = 1; pageScrollMemory = pageEl?.scrollTop || 0; renderFullPage(); });
      }
      if (selectedToolFilter) {
        addFilterChip(`${copy.rankToolsTitle}: ${selectedToolFilter}`, () => { selectedToolFilter = ''; sessionPage = 1; pageScrollMemory = pageEl?.scrollTop || 0; renderFullPage(); });
      }
      if (selectedCommandFilter) {
        addFilterChip(`${copy.rankCommandsTitle}: ${selectedCommandFilter}`, () => { selectedCommandFilter = ''; sessionPage = 1; pageScrollMemory = pageEl?.scrollTop || 0; renderFullPage(); });
      }
      sessLeft.appendChild(activeChips);

      const sessRight = doc.createElement('div');
      sessRight.className = 'ag-ci-session-head-right';
      const searchInp = doc.createElement('input');
      searchInp.type = 'search';
      searchInp.className = 'ag-ci-search';
      searchInp.placeholder = copy.searchPlaceholder;
      searchInp.setAttribute('data-om-ci-search', 'true');
      searchInp.value = st.searchQuery || '';
      searchInp.addEventListener('input', (ev) => {
        const nextVal = String(ev?.target?.value ?? '');
        const nextCaret = Number(ev?.target?.selectionStart ?? nextVal.length);
        sessionPage = 1;
        pendingSearchFocus = true;
        pendingSearchCaret = nextCaret;
        pageScrollMemory = pageEl?.scrollTop || 0;
        pendingSearchInputValue = nextVal;
        if (typeof win?.requestAnimationFrame !== 'function') {
          pendingSearchInputValue = null;
          if (pageCtrl.getState().searchQuery === nextVal) return;
          pageCtrl.setFilters({ searchQuery: nextVal });
          return;
        }
        if (searchInputRafId) return;
        searchInputRafId = win.requestAnimationFrame(() => {
          searchInputRafId = 0;
          if (disposed) return;
          const committed = pendingSearchInputValue ?? '';
          pendingSearchInputValue = null;
          if (pageCtrl.getState().searchQuery === committed) return;
          pageCtrl.setFilters({ searchQuery: committed });
        });
      });

      const archWrap = doc.createElement('div');
      archWrap.className = 'ag-ci-select-wrap';
      const archTrigger = doc.createElement('button');
      archTrigger.type = 'button';
      archTrigger.className = 'ag-ci-select-trigger';
      archTrigger.setAttribute('data-archive-filter', 'true');
      archTrigger.setAttribute('aria-haspopup', 'listbox');
      archTrigger.setAttribute('aria-expanded', 'false');
      archTrigger.setAttribute('aria-label', copy.archiveAll);
      const archLabel = doc.createElement('span');
      archLabel.textContent = archiveFilter === 'active' ? copy.archiveActive : (archiveFilter === 'archived' ? copy.archiveOnly : copy.archiveAll);
      const archCaret = doc.createElement('span');
      archCaret.className = 'ag-ci-select-caret';
      archCaret.textContent = '▾';
      archTrigger.appendChild(archLabel);
      archTrigger.appendChild(archCaret);
      archTrigger.addEventListener('click', () => toggleArchiveMenu(archTrigger, copy));
      archWrap.appendChild(archTrigger);

      const sortChanged = shellState.lastSortBy !== null && shellState.lastSortBy !== sessionSortBy;
      for (const sk of ['recent', 'tokens', 'context']) {
        const sb = shellState.sortBtns[sk];
        if (sb) sb.setAttribute('aria-pressed', sessionSortBy === sk ? 'true' : 'false');
      }

      sessRight.appendChild(searchInp);
      if (untitledTotal > 0) {
        const legacyBtn = doc.createElement('button');
        legacyBtn.type = 'button';
        legacyBtn.className = 'ag-ci-btn ag-ci-btn-quiet';
        legacyBtn.setAttribute('data-om-legacy-sessions', 'true');
        legacyBtn.setAttribute('aria-pressed', showUntitledSessions ? 'true' : 'false');
        legacyBtn.textContent = `${showUntitledSessions ? copy.hideLegacySessions : copy.showLegacySessions} ${untitledTotal}`;
        legacyBtn.title = copy.showLegacySessions;
        legacyBtn.addEventListener('click', () => {
          showUntitledSessions = !showUntitledSessions;
          sessionPage = 1;
          pageScrollMemory = pageEl?.scrollTop || 0;
          renderFullPage();
        });
        sessRight.appendChild(legacyBtn);
      }
      sessRight.appendChild(archWrap);
      sessRight.appendChild(shellState.sortSeg);
      sessToolbar.appendChild(sessLeft);
      sessToolbar.appendChild(sessRight);
      sessCard.appendChild(sessToolbar);

      const groupScopeSessions = memoGroupScopeSessions;
      const groupProjectCounts = memoGroupProjectCounts;
      const groupsRow = doc.createElement('div');
      groupsRow.className = 'ag-ci-groups';
      groupsRow.setAttribute('role', 'group');
      const allGroup = doc.createElement('button');
      allGroup.type = 'button';
      allGroup.className = 'ag-ci-group-chip';
      allGroup.setAttribute('aria-pressed', selectedProjectFilter === 'all' ? 'true' : 'false');
      allGroup.textContent = copy.filterAllProjects;
      const allGroupCount = doc.createElement('span');
      allGroupCount.className = 'ag-ci-group-count';
      allGroupCount.textContent = String(groupScopeSessions.length);
      allGroup.appendChild(allGroupCount);
      allGroup.addEventListener('click', () => {
        selectedProjectFilter = 'all';
        sessionPage = 1;
        pageScrollMemory = pageEl?.scrollTop || 0;
        renderFullPage();
      });
      groupsRow.appendChild(allGroup);
      const groupNames = [];
      const seenGroupNames = new Set();
      for (const name of [...hostProjectMap.labels, ...groupProjectCounts.keys()]) {
        if (!name || seenGroupNames.has(name)) continue;
        seenGroupNames.add(name);
        groupNames.push(name);
      }
      for (const name of groupNames) {
        const countValue = groupProjectCounts.get(name) || 0;
        if (!countValue && selectedProjectFilter !== name) continue;
        const chip = doc.createElement('button');
        chip.type = 'button';
        chip.className = 'ag-ci-group-chip';
        chip.setAttribute('data-project-filter', name);
        chip.setAttribute('aria-pressed', selectedProjectFilter === name ? 'true' : 'false');
        chip.textContent = name;
        const count = doc.createElement('span');
        count.className = 'ag-ci-group-count';
        count.textContent = String(countValue);
        chip.appendChild(count);
        chip.addEventListener('click', () => {
          selectedProjectFilter = selectedProjectFilter === name ? 'all' : name;
          sessionPage = 1;
          pageScrollMemory = pageEl?.scrollTop || 0;
          renderFullPage();
        });
        groupsRow.appendChild(chip);
      }
      sessCard.appendChild(groupsRow);

      const PAGE_SIZE = 12;
      const totalPages = Math.max(1, Math.ceil(gridSessions.length / PAGE_SIZE));
      if (sessionPage > totalPages) sessionPage = totalPages;
      const pageSlice = gridSessions.slice((sessionPage - 1) * PAGE_SIZE, sessionPage * PAGE_SIZE);
      const currentSessionId = resolveCurrentSessionId();

      const gridWrap = doc.createElement('div');
      gridWrap.className = 'ag-ci-session-grid';
      gridWrap.setAttribute('data-om-session-grid', 'true');
      if (!pageSlice.length) {
        const empty = doc.createElement('div');
        empty.className = 'ag-ci-subtitle ag-ci-session-empty';
        empty.textContent = copy.emptySessions;
        gridWrap.appendChild(empty);
      } else {
        const sessCache = shellState.sessionCardCache;
        for (let sIdx = 0; sIdx < pageSlice.length; sIdx++) {
          const s = pageSlice[sIdx];
          const sidKey = String(s.sessionId || `anon-${sIdx}`);
          const isCurSess = Boolean(currentSessionId && String(s.sessionId || '').toLowerCase() === currentSessionId);
          const isArchSess = Boolean(s.archived || s.isArchived);
          const relTimeTxt = formatRelativeTimeCompact(s.updatedAt, s.date, copy);
          const turnsNum = finPosOrZero(s.turnCount ?? s.turns ?? s.callCount);
          const stepsNum = finPosOrZero(s.stepCount ?? s.steps ?? s.callCount);
          const cardSigPair = [0x811c9dc5, 0x050c5d1f];
          ivFnvMixStr(cardSigPair, lang);
          ivFnvMixStr(cardSigPair, copy.kpiTokens || '');
          ivFnvMixStr(cardSigPair, sidKey);
          ivFnvMixStr(cardSigPair, s.resolvedTitle || '');
          ivFnvMixStr(cardSigPair, relTimeTxt);
          ivFnvMixStr(cardSigPair, String(s.date || ''));
          ivFnvMixNum(cardSigPair, isArchSess);
          ivFnvMixNum(cardSigPair, isCurSess);
          ivFnvMixStr(cardSigPair, s.resolvedProject || '');
          ivFnvMixNum(cardSigPair, s.inputTokens);
          ivFnvMixNum(cardSigPair, s.cacheReadTokens);
          ivFnvMixNum(cardSigPair, s.outputTokens);
          ivFnvMixNum(cardSigPair, s.totalTokens);
          ivFnvMixNum(cardSigPair, s.ctxUsed);
          ivFnvMixNum(cardSigPair, s.ctxBudget);
          ivFnvMixNum(cardSigPair, turnsNum);
          ivFnvMixNum(cardSigPair, stepsNum);
          ivFnvMixNum(cardSigPair, s.costUSD);
          ivFnvMixStr(cardSigPair, s.lastSnippet || '');
          const sessCardSig = ivFormatFnvHex(cardSigPair);

          let cachedCard = sessCache.get(sidKey);
          if (cachedCard && cachedCard.sig === sessCardSig && cachedCard.el) {
            cachedCard.el.__agSessionPayload = s;
            sessCache.delete(sidKey);
            sessCache.set(sidKey, cachedCard);
            gridWrap.appendChild(cachedCard.el);
            continue;
          }

          let cardBtn = cachedCard?.el || null;
          if (!cardBtn) {
            cardBtn = doc.createElement('button');
            cardBtn.type = 'button';
            cardBtn.className = 'ag-ci-session-card ag-ci-session-row';
            cardBtn.setAttribute('data-om-session-card', 'true');
            cardBtn.addEventListener('click', () => {
              const targetSession = cardBtn.__agSessionPayload || s;
              pageCtrl.closePage({ viaNativeNav: true });
              deps.onOpenSession?.(targetSession);
            });
          } else {
            while (cardBtn.firstChild) cardBtn.removeChild(cardBtn.firstChild);
          }
          cardBtn.__agSessionPayload = s;
          if (isCurSess) cardBtn.setAttribute('data-current', 'true');
          else cardBtn.removeAttribute?.('data-current');
          cardBtn.setAttribute('data-session-id', s.sessionId);

          const top = doc.createElement('div');
          top.className = 'ag-ci-sc-top';
          const tEl = doc.createElement('div');
          tEl.className = 'ag-ci-sc-title ag-ci-session-title';
          tEl.setAttribute('data-om-session-title', 'true');
          tEl.setAttribute('data-tip', s.resolvedTitle);
          tEl.textContent = s.resolvedTitle;
          const times = doc.createElement('span');
          times.className = 'ag-ci-sc-times';
          const timeEl = doc.createElement('span');
          timeEl.className = 'ag-ci-sc-time';
          timeEl.textContent = relTimeTxt;
          times.appendChild(timeEl);
          if (s.date) {
            const createdEl = doc.createElement('span');
            createdEl.className = 'ag-ci-sc-created';
            createdEl.textContent = String(s.date);
            times.appendChild(createdEl);
          }
          top.appendChild(tEl);
          if (isArchSess) {
            const arch = doc.createElement('span');
            arch.className = 'ag-ci-sc-archived';
            arch.textContent = copy.archiveOnly;
            top.appendChild(arch);
          } else if (isCurSess) {
            const cur = doc.createElement('span');
            cur.className = 'ag-ci-sc-current';
            cur.textContent = copy.currentSessionTag;
            top.appendChild(cur);
          }
          top.appendChild(times);
          cardBtn.appendChild(top);

          const crumb = doc.createElement('div');
          crumb.className = 'ag-ci-sc-crumb';
          if (s.resolvedProject) {
            const tag = doc.createElement('span');
            tag.className = 'ag-ci-sc-project';
            tag.textContent = s.resolvedProject;
            tag.title = s.resolvedProject;
            crumb.appendChild(tag);
          }
          cardBtn.appendChild(crumb);

          const body = doc.createElement('div');
          body.className = 'ag-ci-sc-body';
          const mixSegments = [
            { label: copy.distInput, value: finPosOrZero(s.inputTokens), color: '#10b981' },
            { label: copy.distCache, value: finPosOrZero(s.cacheReadTokens), color: '#06b6d4' },
            { label: copy.distOutput, value: finPosOrZero(s.outputTokens), color: '#3b82f6' }
          ].filter((x) => x.value > 0);
          const ctxBudgetVal = finPosOrZero(s.ctxBudget);
          const ctxUsedVal = finPosOrZero(s.ctxUsed);
          const ctxPct = ctxBudgetVal > 0 ? Math.min(100, Math.round((ctxUsedVal / ctxBudgetVal) * 100)) : null;
          body.appendChild(createSpectrum(mixSegments, ctxPct !== null ? ctxPct + '%' : formatCompactCount(finPosOrZero(s.totalTokens)), { mini: true }));
          const metrics = doc.createElement('div');
          metrics.className = 'ag-ci-sc-metrics';
          const rows = [
            [copy.kpiTurnsSub, `${turnsNum}${stepsNum > turnsNum ? ` / ${stepsNum}` : ''}`],
            [copy.kpiTokens, formatCompactCount(finPosOrZero(s.totalTokens))],
            [copy.kpiApiCost, formatUsdShort(finPosOrZero(s.costUSD))]
          ];
          for (const [label, value] of rows) {
            const row = doc.createElement('div');
            row.className = 'ag-ci-sc-metric-row';
            const l = doc.createElement('span');
            l.className = 'ag-ci-sc-metric-label';
            l.textContent = label;
            const v = doc.createElement('strong');
            v.className = 'ag-ci-sc-metric-value';
            v.textContent = value;
            row.appendChild(l);
            row.appendChild(v);
            metrics.appendChild(row);
          }
          body.appendChild(metrics);
          cardBtn.appendChild(body);

          if (s.lastSnippet) {
            const snip = doc.createElement('div');
            snip.className = 'ag-ci-sc-snippet';
            const snipLabel = doc.createElement('span');
            snipLabel.className = 'ag-ci-sc-snippet-label';
            snipLabel.textContent = copy.lastPreviewLabel;
            const snipText = doc.createElement('span');
            snipText.className = 'ag-ci-sc-snippet-text';
            snipText.textContent = s.lastSnippet;
            snip.appendChild(snipLabel);
            snip.appendChild(snipText);
            cardBtn.appendChild(snip);
          }

          sessCache.delete(sidKey);
          sessCache.set(sidKey, { el: cardBtn, sig: sessCardSig });
          while (sessCache.size > MAX_SESSION_CARD_CACHE_ENTRIES) {
            const oldestKey = sessCache.keys().next().value;
            if (oldestKey === undefined) break;
            sessCache.delete(oldestKey);
          }
          gridWrap.appendChild(cardBtn);
        }
      }
      sessCard.appendChild(gridWrap);

      if (totalPages > 1) {
        const pager = doc.createElement('div');
        pager.className = 'ag-ci-pagination';
        pager.setAttribute('data-om-session-pagination', 'true');
        const prevBtn = doc.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'ag-ci-pager-btn';
        prevBtn.setAttribute('aria-label', copy.pagePrev);
        prevBtn.textContent = '‹';
        prevBtn.disabled = sessionPage <= 1;
        prevBtn.addEventListener('click', () => { if (sessionPage > 1) { sessionPage -= 1; pageScrollMemory = pageEl?.scrollTop || 0; renderFullPage(); } });
        const info = doc.createElement('span');
        info.className = 'ag-ci-pager-info';
        info.textContent = `${sessionPage} / ${totalPages}`;
        const nextBtn = doc.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'ag-ci-pager-btn';
        nextBtn.setAttribute('aria-label', copy.pageNext);
        nextBtn.textContent = '›';
        nextBtn.disabled = sessionPage >= totalPages;
        nextBtn.addEventListener('click', () => { if (sessionPage < totalPages) { sessionPage += 1; pageScrollMemory = pageEl?.scrollTop || 0; renderFullPage(); } });
        pager.appendChild(prevBtn);
        pager.appendChild(info);
        pager.appendChild(nextBtn);
        sessCard.appendChild(pager);
      }
      const nextBodyNodes = [row1, row2, rankGrid, sessCard];
      if (typeof bodySlot.replaceChildren === 'function') {
        bodySlot.replaceChildren(...nextBodyNodes);
      } else {
        while (bodySlot.firstChild) bodySlot.removeChild(bodySlot.firstChild);
        for (const n of nextBodyNodes) bodySlot.appendChild(n);
      }

      if (!shellState.metricSegGlider) {
        shellState.metricSegGlider = attachGliderNow ? attachGliderNow(shellState.metricSeg, '.ag-ci-seg-btn') : null;
      } else if (metricChanged) {
        shellState.metricSegGlider.sync?.();
      }
      shellState.lastHeatMode = heatMode;
      if (!shellState.sortSegGlider) {
        shellState.sortSegGlider = attachGliderNow ? attachGliderNow(shellState.sortSeg, '.ag-ci-seg-btn') : null;
      } else if (sortChanged) {
        shellState.sortSegGlider.sync?.();
      }
      shellState.lastSortBy = sessionSortBy;

      if (resetScroll) {
        try { if (pageEl.scrollTop !== 0) pageEl.scrollTop = 0; } catch { }
      } else if (scrollSnap) {
        restoreSurfaceScrollSnapshot(pageEl, scrollSnap);
      }
      const restoreFocus = pendingSearchFocus;
      pendingSearchFocus = false;
      const caret = pendingSearchCaret;
      if (restoreFocus) {
        const applySearchFocus = () => {
          const input = pageEl.querySelector?.('[data-om-ci-search]');
          if (!input) return;
          try {
            input.focus({ preventScroll: true });
          } catch {
            try { input.focus(); } catch { }
          }
          try {
            if (typeof input.setSelectionRange === 'function') input.setSelectionRange(caret, caret);
          } catch { }
        };
        applySearchFocus();
      }
    }

    function resolvePlanPriceCore() {
      try {
        return (typeof globalThis !== 'undefined' && globalThis.__AGContextMeterCore) || null;
      } catch {
        return null;
      }
    }

    function formatPlanMoney(symbol, value) {
      const n = Number(value);
      if (!Number.isFinite(n)) return '';
      const rounded = Math.round(n * 100) / 100;
      const decimals = Math.abs(rounded - Math.round(rounded)) < 0.005 ? 0 : 2;
      const body = rounded.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
      return `${symbol || ''}${body}`;
    }

    function buildPlanPriceModel(planStatus, copyText) {
      const core = resolvePlanPriceCore();
      const plan = planStatus && typeof planStatus === 'object' ? planStatus : {};
      const currency = String(plan.currency || plan.subscriptionCurrency || 'USD');
      const symbol = String(
        plan.currencySymbol
        || (core && core.CURRENCY_SYMBOLS ? core.CURRENCY_SYMBOLS[currency] : '')
        || '$'
      );
      const paidRaw = plan.actualPricePaid;
      const paid = paidRaw !== null && paidRaw !== undefined && Number.isFinite(Number(paidRaw)) ? Number(paidRaw) : null;
      const officialRaw = plan.officialPriceMonthly;
      const official = officialRaw !== null && officialRaw !== undefined && Number.isFinite(Number(officialRaw))
        ? Number(officialRaw)
        : null;
      const isFree = paid === 0 || plan.isZeroExtraCost === true;
      const priceMode = String(plan.priceMode || 'preset') === 'custom' ? 'custom' : 'preset';
      const tierKey = String(plan.tierKey || plan.tierSpecKey || '').trim();

      let amount = null;
      let amountCurrency = currency;
      let amountSymbol = symbol;
      let tagKey = 'profilePlanPriceUnset';
      let tagTone = 'muted';
      if (isFree) {
        amount = 0;
        tagKey = 'profilePlanPriceFree';
        tagTone = 'accent';
      } else if (paid !== null) {
        amount = paid;
        tagKey = (priceMode === 'custom' || plan.priceSource === 'custom') ? 'profilePlanPricePaid' : 'profilePlanPricePreset';
        tagTone = 'accent';
      } else if (official !== null) {
        amount = official;
        amountCurrency = 'USD';
        amountSymbol = '$';
        tagKey = 'profilePlanPricePublic';
        tagTone = 'muted';
      }

      let cny = null;
      if (amount !== null) {
        if (paid !== null && plan.actualPricePaidCNY !== null && plan.actualPricePaidCNY !== undefined && Number.isFinite(Number(plan.actualPricePaidCNY))) {
          cny = Number(plan.actualPricePaidCNY);
        } else if (core && typeof core.convertCurrency === 'function') {
          try {
            const conv = core.convertCurrency(amount, amountCurrency, 'CNY', plan.region || plan.subscriptionRegion || null);
            if (conv !== null && conv !== undefined && Number.isFinite(Number(conv))) cny = Number(conv);
          } catch { cny = null; }
        }
      }

      const isUltraRange = tierKey === 'ultra' && amount === null;
      const tierName = String(plan.tierName || plan.planName || copyText.profilePlanPriceUnknown).trim();
      const rawRegion = String(plan.subscriptionRegion || plan.region || plan.subscriptionCountry || plan.country || '').trim();
      const regionEnMap = {
        US: 'US · United States', CN: 'CN · China', JP: 'JP · Japan', HK: 'HK · Hong Kong',
        TW: 'TW · Taiwan', SG: 'SG · Singapore', KR: 'KR · South Korea', GB: 'GB · United Kingdom',
        UK: 'UK · United Kingdom', EU: 'EU · Eurozone', CA: 'CA · Canada', AU: 'AU · Australia',
        DE: 'DE · Germany', FR: 'FR · France', IN: 'IN · India', BR: 'BR · Brazil',
        TR: 'TR · Turkey', ID: 'ID · Indonesia', PH: 'PH · Philippines', MY: 'MY · Malaysia',
        TH: 'TH · Thailand', VN: 'VN · Vietnam', MX: 'MX · Mexico', NG: 'NG · Nigeria'
      };
      const regionLabel = (() => {
        if (!rawRegion) return '';
        if (typeof localizeRegionDisplayValue === 'function') {
          const localized = localizeRegionDisplayValue(rawRegion, lang);
          if (localized) return localized;
        }
        if (lang !== 'zh-CN' && lang !== 'zh-TW') {
          const codeMatch = rawRegion.match(/\b([A-Z]{2})\b/);
          if (codeMatch) {
            try {
              const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
              const dateLoc = (g && typeof g.__AG_GET_PANEL_DATE_LOCALE__ === 'function') ? g.__AG_GET_PANEL_DATE_LOCALE__(lang) : lang;
              if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
                const dn = new Intl.DisplayNames([dateLoc], { type: 'region' });
                const iso = codeMatch[1] === 'UK' ? 'GB' : codeMatch[1];
                const nm = dn.of(iso);
                if (nm) return `${codeMatch[1]} · ${nm}`;
              }
            } catch { }
            if (regionEnMap[codeMatch[1]]) return regionEnMap[codeMatch[1]];
          }
          const stripped = rawRegion.replace(/[\u4e00-\u9fa5\u3000-\u303f]+/g, ' ').replace(/\s+/g, ' ').trim();
          return stripped || rawRegion;
        }
        return rawRegion;
      })();
      const rawCycle = String(plan.billingCycle || '').trim();
      const isYearly = /年|year|annual|yr/i.test(rawCycle);
      const gScope = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
      const tLangPlan = (gScope && typeof gScope.__AG_T_FOR_LANG__ === 'function') ? gScope.__AG_T_FOR_LANG__ : null;
      const cycleShort = isYearly
        ? ((tLangPlan && tLangPlan(lang, 'common.yearUnit') !== 'common.yearUnit') ? tLangPlan(lang, 'common.yearUnit') : 'yr')
        : (copyText.profilePlanPricePerMonth || 'mo');
      const cycle = isYearly
        ? ((tLangPlan && tLangPlan(lang, 'plan.cycleOpt.yearly') !== 'plan.cycleOpt.yearly') ? tLangPlan(lang, 'plan.cycleOpt.yearly') : 'Yearly')
        : ((tLangPlan && tLangPlan(lang, 'plan.cycleOpt.monthly') !== 'plan.cycleOpt.monthly') ? tLangPlan(lang, 'plan.cycleOpt.monthly') : 'Monthly');
      const spec = plan.planSpec && typeof plan.planSpec === 'object' ? plan.planSpec : null;
      return {
        core,
        plan,
        tierKey,
        tierName,
        currency,
        symbol,
        paid,
        official,
        isFree,
        priceMode,
        amount,
        amountSymbol,
        amountCurrency,
        cny,
        tagKey,
        tagTone,
        isUltraRange,
        regionLabel,
        cycle,
        cycleShort,
        spec
      };
    }

    function resolveProfileTierContext(acc, planStatusInput) {
      const core = typeof globalThis !== 'undefined' ? globalThis.__AGContextMeterCore : null;
      const redesign = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
      let ps = planStatusInput;
      if (!ps && typeof deps.getPlanStatus === 'function') {
        try { ps = deps.getPlanStatus(); } catch { ps = null; }
      }
      const accEmail = String(acc?.email || '').trim().toLowerCase();
      const psEmail = String(ps?.email || '').trim().toLowerCase();
      const useGlobalPlan = Boolean(
        ps && (
          !acc
          || acc.isActive
          || profileAccountScope === 'all'
          || (accEmail && psEmail && accEmail === psEmail)
        )
      );
      const effectivePs = useGlobalPlan ? ps : null;
      let meta = null;
      if (redesign && typeof redesign.resolveAccountVisualTierMeta === 'function') {
        meta = redesign.resolveAccountVisualTierMeta(acc, effectivePs, core);
      } else {
        const raw = [
          effectivePs?.planTierOverride && effectivePs.planTierOverride !== 'auto' ? effectivePs.planTierOverride : '',
          effectivePs?.tierSpecKey,
          effectivePs?.tierKey,
          effectivePs?.tierName,
          acc?.planLabel,
          acc?.tierName,
          acc?.tierCode
        ].filter(Boolean).join(' ').toLowerCase();
        const mult = Number(effectivePs?.multiplier ?? acc?.multiplier);
        if (/pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b|workspace\s+ai\s+credits/.test(raw)) {
          meta = { specKey: 'payg', visualTier: 'pro', badgeLabel: 'PAYG', fullLabel: 'Workspace Pay-As-You-Go', isPaid: true, unknown: false };
        } else if (/team[\s_-]*premium|teams_tier_premium/.test(raw)) {
          meta = { specKey: 'team_premium', visualTier: 'ultra5', badgeLabel: '5x TEAM', fullLabel: 'Team Premium', isPaid: true, unknown: false };
        } else if (/team[\s_-]*standard|teams_tier_standard|gemini\s+teams\b|code[\s_-]*assist[\s_-]*standard|(?:^|\s)(?:g1[\s_-]*)?standard[\s_-]*tier(?:\s|$)/.test(raw)) {
          meta = { specKey: 'team_standard', visualTier: 'pro', badgeLabel: 'TEAM', fullLabel: 'Team Standard', isPaid: true, unknown: false };
        } else if (/\benterprise\b|teams_tier_enterprise|code[\s_-]*assist[\s_-]*enterprise/.test(raw)) {
          meta = { specKey: 'enterprise', visualTier: 'ultra5', badgeLabel: 'ENTERPRISE', fullLabel: 'Gemini Enterprise', isPaid: true, unknown: false };
        } else if (raw.includes('ultra') && (/\b20x\b|20\s*倍/.test(raw) || mult === 20)) {
          meta = { specKey: 'ultra_20x', visualTier: 'ultra20', badgeLabel: '20x ULTRA', fullLabel: 'Google AI Ultra 20x', isPaid: true, unknown: false };
        } else if (raw.includes('ultra') && (/\b5x\b|5\s*倍/.test(raw) || mult === 5)) {
          meta = { specKey: 'ultra_5x', visualTier: 'ultra5', badgeLabel: '5x ULTRA', fullLabel: 'Google AI Ultra 5x', isPaid: true, unknown: false };
        } else if (raw.includes('ultra')) {
          meta = { specKey: 'ultra', visualTier: 'ultra5', badgeLabel: 'ULTRA', fullLabel: 'Google AI Ultra', isPaid: true, unknown: false };
        } else if (/\bplus\b/.test(raw)) {
          meta = { specKey: 'plus', visualTier: 'pro', badgeLabel: 'PLUS', fullLabel: 'Google AI Plus', isPaid: true, unknown: false };
        } else if (/\bpro\b/.test(raw)) {
          meta = { specKey: 'pro', visualTier: 'pro', badgeLabel: 'PRO', fullLabel: 'Google AI Pro', isPaid: true, unknown: false };
        } else if (raw.includes('free') || /\bstarter[\s_-]*quota\b/.test(raw)) {
          meta = { specKey: 'free', visualTier: 'free', badgeLabel: 'FREE', fullLabel: 'Free', isPaid: false, unknown: false };
        } else {
          meta = { specKey: 'unknown', visualTier: 'unknown', badgeLabel: '', fullLabel: '', isPaid: false, unknown: true };
        }
      }
      const rawPrefs = (typeof redesign?.getLatestPlanUiPrefs === 'function' ? redesign.getLatestPlanUiPrefs() : null)
        || ps?.planUiPrefs
        || {};
      const prefs = typeof redesign?.normalizePlanUiPrefs === 'function'
        ? redesign.normalizePlanUiPrefs(rawPrefs)
        : {
          platinumPreset: ['warm18k', 'pt950', 'champagnePt'].includes(rawPrefs.platinumPreset) ? rawPrefs.platinumPreset : 'warm18k',
          goldPreset: ['rose', 'champagne', 'neon'].includes(rawPrefs.goldPreset) ? rawPrefs.goldPreset : 'rose'
        };
      return { meta, prefs };
    }

    function applyProfileMetallicBadge(node, meta, prefs, fallbackLabel) {
      if (!node) return;
      if (meta && !meta.unknown && meta.badgeLabel) {
        node.classList?.add?.('ag-pt-tier-badge', 'ag-plan-tier-badge');
        node.setAttribute?.('data-tier', meta.visualTier);
        node.setAttribute?.('data-tier-badge', meta.visualTier);
        node.setAttribute?.('data-plan-spec', meta.specKey);
        node.setAttribute?.('data-platinum-preset', prefs?.platinumPreset || 'warm18k');
        node.setAttribute?.('data-gold-preset', prefs?.goldPreset || 'rose');
        node.textContent = meta.badgeLabel;
        node.title = meta.fullLabel || fallbackLabel || meta.badgeLabel;
      } else {
        node.classList?.remove?.('ag-pt-tier-badge', 'ag-plan-tier-badge');
        node.removeAttribute?.('data-tier');
        node.removeAttribute?.('data-tier-badge');
        node.removeAttribute?.('data-plan-spec');
        node.removeAttribute?.('data-platinum-preset');
        node.removeAttribute?.('data-gold-preset');
        if (fallbackLabel) node.textContent = fallbackLabel;
      }
    }

    function syncProfileHeroTierPresentation(planStatusInput) {
      if (disposed || !profileEl || !profileActive) return false;
      const ledgerDeps = fetchedTokenHistoryCache && !deps.tokenData
        ? { ...deps, tokenData: fetchedTokenHistoryCache }
        : deps;
      const ledger = resolveUnifiedLedgerSnapshot(ledgerDeps, {
        dateRange: 'all',
        source: profileSourceFilter,
        accountScope: profileAccountScope
      });
      const { meta, prefs } = resolveProfileTierContext(ledger.account || null, planStatusInput);
      const ringEl = profileEl.querySelector?.('[data-ag-ph-avatar-ring="true"]');
      if (ringEl) {
        const showRing = Boolean(meta && meta.isPaid);
        ringEl.classList?.toggle?.('is-paid-ring', showRing);
        ringEl.setAttribute?.('data-paid-ring', showRing ? 'true' : 'false');
      }
      const heroPill = profileEl.querySelector?.('[data-om-ph-hero-tier-badge="true"]')
        || profileEl.querySelector?.('.ag-ph-handle .ag-ph-plan-pill');
      if (heroPill && meta && !meta.unknown && meta.badgeLabel) {
        applyProfileMetallicBadge(heroPill, meta, prefs, meta.fullLabel);
      }
      return true;
    }

    function renderProfilePlanPriceCard(copyText, opts = {}) {
      const standalonePlanTab = Boolean(opts && opts.standalonePlanTab);
      const load = () => {
        try {
          return typeof deps.getPlanStatus === 'function' ? deps.getPlanStatus() : null;
        } catch {
          return null;
        }
      };
      const model = buildPlanPriceModel(load(), copyText);
      const card = doc.createElement('div');
      card.className = 'ag-ph-card';
      card.setAttribute('data-om-ph-plan-price', 'true');
      if (typeof deps.mountPlanEditor === 'function') {
        const planEditorMount = doc.createElement('div');
        planEditorMount.className = 'ag-ph-plan-editor-mount';
        planEditorMount.setAttribute('data-om-ph-plan-editor', 'true');
        queueMicrotask(() => {
          if (!planEditorMount.isConnected) return;
          destroyProfilePlanEditor();
          profilePlanEditorCtrl = deps.mountPlanEditor(planEditorMount, { defaultExpanded: standalonePlanTab });
        });
        card.__agPlanEditorMount = planEditorMount;
      }
      card.setAttribute('data-plan-mode', model.priceMode);
      card.setAttribute('data-plan-tag', model.tagKey);
      if (model.tierKey) card.setAttribute('data-plan-tier', model.tierKey);
      const tierCtx = resolveProfileTierContext(null, model.plan);
      if (tierCtx.meta && !tierCtx.meta.unknown) {
        card.setAttribute('data-tier', tierCtx.meta.visualTier);
        card.setAttribute('data-platinum-preset', tierCtx.prefs.platinumPreset);
        card.setAttribute('data-gold-preset', tierCtx.prefs.goldPreset);
      }

      const hdr = doc.createElement('div');
      hdr.className = 'ag-ph-card-hdr';
      const titleWrap = doc.createElement('div');
      titleWrap.className = 'ag-ph-card-title';
      titleWrap.textContent = copyText.profilePlanPriceTitle;
      const planPill = doc.createElement('span');
      planPill.className = 'ag-ph-plan-pill';
      planPill.setAttribute('data-om-ph-plan-pill', 'true');
      applyProfileMetallicBadge(planPill, tierCtx.meta, tierCtx.prefs, model.tierName);
      titleWrap.appendChild(planPill);
      const toggle = doc.createElement('button');
      toggle.type = 'button';
      toggle.className = 'ag-ph-btn';
      toggle.setAttribute('data-om-ph-plan-price-toggle', 'true');
      toggle.setAttribute('aria-expanded', profilePlanExpanded ? 'true' : 'false');
      toggle.textContent = profilePlanExpanded ? copyText.profilePlanPriceCollapse : copyText.profilePlanPriceToggle;
      toggle.addEventListener('click', () => {
        profilePlanExpanded = !profilePlanExpanded;
        renderProfileHome();
      });
      hdr.appendChild(titleWrap);
      hdr.appendChild(toggle);
      card.appendChild(hdr);

      const priceRow = doc.createElement('div');
      priceRow.className = 'ag-ph-plan-price-row';
      const priceVal = doc.createElement('span');
      priceVal.className = 'ag-ph-plan-price-val';
      priceVal.setAttribute('data-om-ph-plan-price-val', 'true');
      if (model.amount !== null) {
        priceVal.textContent = formatPlanMoney(model.amountSymbol, model.amount);
      } else if (model.isUltraRange) {
        priceVal.textContent = '$99.99–$199.99';
      } else {
        priceVal.textContent = '—';
      }
      const cycleEl = doc.createElement('span');
      cycleEl.className = 'ag-ph-plan-price-cycle';
      cycleEl.setAttribute('data-om-ph-plan-price-cycle', 'true');
      cycleEl.textContent = model.amount !== null ? `/ ${model.cycleShort || model.cycle}` : (model.isUltraRange ? '' : copyText.profilePlanPriceUnset);
      const cnyEl = doc.createElement('span');
      cnyEl.className = 'ag-ph-plan-price-cny';
      cnyEl.setAttribute('data-om-ph-plan-price-cny', 'true');
      cnyEl.textContent = (model.cny !== null && model.cny !== undefined && model.amountCurrency !== 'CNY')
        ? `≈ ¥${(Math.round(model.cny * 10) / 10).toLocaleString('en-US')} CNY`
        : '';
      const tagEl = doc.createElement('span');
      tagEl.className = 'ag-ph-plan-price-tag';
      tagEl.setAttribute('data-om-ph-plan-price-tag', 'true');
      tagEl.setAttribute('data-tone', model.tagTone);
      tagEl.textContent = model.isUltraRange && model.amount === null
        ? copyText.profilePlanPriceTierRange
        : copyText[model.tagKey];
      priceRow.appendChild(priceVal);
      priceRow.appendChild(cycleEl);
      if (cnyEl.textContent) priceRow.appendChild(cnyEl);
      priceRow.appendChild(tagEl);
      card.appendChild(priceRow);

      const meta = doc.createElement('div');
      meta.className = 'ag-ph-plan-meta';
      const metaSpecs = [
        [copyText.profilePlanPriceRegion, model.regionLabel || copyText.profilePlanPriceUnknown],
        [copyText.profilePlanPriceCurrency, `${model.currency}`],
        [copyText.profilePlanPriceCycle, model.cycle],
        [copyText.profilePlanPriceBasis, String(model.plan.pricingTableVerifiedDate || '2026-11')]
      ];
      for (const [k, v] of metaSpecs) {
        const item = doc.createElement('span');
        item.setAttribute('data-om-ph-plan-meta', k);
        item.textContent = `${k} · `;
        const b = doc.createElement('b');
        b.textContent = String(v);
        item.appendChild(b);
        meta.appendChild(item);
      }
      card.appendChild(meta);

      const modeWrap = doc.createElement('div');
      modeWrap.className = 'ag-ph-plan-mode';
      modeWrap.setAttribute('role', 'group');
      modeWrap.setAttribute('data-om-ph-plan-mode', model.priceMode);
      const switchMode = (nextMode) => {
        if (nextMode === model.priceMode) return;
        let task = null;
        try {
          task = typeof deps.onPlanPriceModeChange === 'function' ? deps.onPlanPriceModeChange(nextMode) : null;
        } catch { task = null; }
        Promise.resolve(task).catch(() => { }).finally(() => {
          try { renderProfileHome(); } catch { }
        });
      };
      for (const [modeKey, labelKey] of [['preset', 'profilePlanPriceModePreset'], ['custom', 'profilePlanPriceModeCustom']]) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ag-ph-plan-mode-btn';
        btn.setAttribute('data-om-ph-plan-mode-btn', modeKey);
        btn.setAttribute('data-active', model.priceMode === modeKey ? 'true' : 'false');
        btn.setAttribute('aria-pressed', model.priceMode === modeKey ? 'true' : 'false');
        btn.textContent = copyText[labelKey];
        btn.addEventListener('click', () => switchMode(modeKey));
        modeWrap.appendChild(btn);
      }
      resolveMagneticGlider()?.(modeWrap, '.ag-ph-plan-mode-btn');
      card.appendChild(modeWrap);
      if (card.__agPlanEditorMount) card.appendChild(card.__agPlanEditorMount);

      if (profilePlanExpanded) {
        const spec = model.spec || {};
        const specRows = [
          [copyText.profilePlanPriceMultiplier, spec.multiplier != null ? `${spec.multiplier}x` : null],
          [copyText.profilePlanPriceStorage, spec.storage != null ? String(spec.storage) : null],
          [copyText.profilePlanPricePrompt, spec.promptMonthly != null ? String(spec.promptMonthly) : null],
          [copyText.profilePlanPriceFlow, spec.flowPoolMonthly != null ? String(spec.flowPoolMonthly) : null]
        ].filter(([, v]) => v);
        if (specRows.length) {
          const specList = doc.createElement('div');
          specList.className = 'ag-ph-kv-list';
          specList.setAttribute('data-om-ph-plan-specs', 'true');
          for (const [k, v] of specRows) {
            const row = doc.createElement('div');
            row.className = 'ag-ph-kv-row';
            const kEl = doc.createElement('span');
            kEl.className = 'ag-ph-kv-key';
            kEl.textContent = k;
            const vEl = doc.createElement('span');
            vEl.className = 'ag-ph-kv-val';
            vEl.textContent = v;
            row.appendChild(kEl);
            row.appendChild(vEl);
            specList.appendChild(row);
          }
          card.appendChild(specList);
        }

        const matrix = model.core && model.core.SUBSCRIPTION_TIER_REGION_PRICES;
        if (matrix && typeof matrix === 'object') {
          const wrap = doc.createElement('div');
          wrap.setAttribute('data-om-ph-plan-matrix', 'true');
          const note = doc.createElement('div');
          note.className = 'ag-ph-plan-meta';
          note.style.margin = '6px 0 0';
          note.textContent = `${copyText.profilePlanPriceMatrix} · ${copyText.profilePlanPriceMatrixNote} ${String(model.plan.pricingTableVerifiedDate || '2026-11')}`;
          wrap.appendChild(note);
          const table = doc.createElement('table');
          table.className = 'ag-ph-plan-matrix';
          const thead = doc.createElement('thead');
          const hr = doc.createElement('tr');
          for (const head of ['', 'Plus', 'Pro', 'Ultra 5x', 'Ultra 20x']) {
            const th = doc.createElement('th');
            th.textContent = head;
            hr.appendChild(th);
          }
          thead.appendChild(hr);
          table.appendChild(thead);
          const tbody = doc.createElement('tbody');
          const currentRegion = String(model.plan.region || model.plan.subscriptionRegion || model.plan.regionPreset?.id || '').toUpperCase();
          for (const [regionId, rowData] of Object.entries(matrix)) {
            if (!rowData || typeof rowData !== 'object') continue;
            const row = doc.createElement('tr');
            if (regionId === currentRegion) row.setAttribute('data-current', 'true');
            const nameCell = doc.createElement('td');
            nameCell.textContent = `${regionId} · ${rowData.currency || ''}`;
            row.appendChild(nameCell);
            for (const tier of ['plus', 'pro', 'ultra_5x', 'ultra_20x']) {
              const cell = doc.createElement('td');
              const val = rowData[tier];
              cell.textContent = val === null || val === undefined ? '—' : formatPlanMoney(rowData.symbol || '', val);
              row.appendChild(cell);
            }
            tbody.appendChild(row);
          }
          table.appendChild(tbody);
          wrap.appendChild(table);
          card.appendChild(wrap);
        }
      }
      return card;
    }

    function syncProfilePlanPriceCard() {
      if (disposed || !profileEl || !profileActive) return false;
      let planStatus = null;
      try {
        planStatus = typeof deps.getPlanStatus === 'function' ? deps.getPlanStatus() : null;
      } catch {
        planStatus = null;
      }
      syncProfileHeroTierPresentation(planStatus);
      const card = profileEl.querySelector?.('[data-om-ph-plan-price="true"]');
      if (!card) return true;
      const copyText = getInsightsCopy(lang);
      const model = buildPlanPriceModel(planStatus, copyText);
      card.setAttribute('data-plan-mode', model.priceMode);
      card.setAttribute('data-plan-tag', model.tagKey);
      if (model.tierKey) card.setAttribute('data-plan-tier', model.tierKey);
      else card.removeAttribute('data-plan-tier');
      const tierCtx = resolveProfileTierContext(null, model.plan);
      if (tierCtx.meta && !tierCtx.meta.unknown) {
        card.setAttribute('data-tier', tierCtx.meta.visualTier);
        card.setAttribute('data-platinum-preset', tierCtx.prefs.platinumPreset);
        card.setAttribute('data-gold-preset', tierCtx.prefs.goldPreset);
      }

      const pill = card.querySelector?.('[data-om-ph-plan-pill="true"]');
      if (pill) applyProfileMetallicBadge(pill, tierCtx.meta, tierCtx.prefs, model.tierName);

      const priceVal = card.querySelector?.('[data-om-ph-plan-price-val="true"]');
      if (priceVal) {
        if (model.amount !== null) priceVal.textContent = formatPlanMoney(model.amountSymbol, model.amount);
        else if (model.isUltraRange) priceVal.textContent = '$99.99–$199.99';
        else priceVal.textContent = '—';
      }
      const cycleEl = card.querySelector?.('[data-om-ph-plan-price-cycle="true"]');
      if (cycleEl) {
        cycleEl.textContent = model.amount !== null ? `/ ${model.cycleShort || model.cycle}` : (model.isUltraRange ? '' : copyText.profilePlanPriceUnset);
      }
      const priceRow = card.querySelector?.('.ag-ph-plan-price-row');
      let cnyEl = card.querySelector?.('[data-om-ph-plan-price-cny="true"]');
      const nextCnyText = (model.cny !== null && model.cny !== undefined && model.amountCurrency !== 'CNY')
        ? `≈ ¥${(Math.round(model.cny * 10) / 10).toLocaleString('en-US')} CNY`
        : '';
      if (nextCnyText) {
        if (!cnyEl && priceRow) {
          cnyEl = doc.createElement('span');
          cnyEl.className = 'ag-ph-plan-price-cny';
          cnyEl.setAttribute('data-om-ph-plan-price-cny', 'true');
          const tagNode = priceRow.querySelector?.('[data-om-ph-plan-price-tag="true"]');
          priceRow.insertBefore(cnyEl, tagNode || null);
        }
        if (cnyEl) cnyEl.textContent = nextCnyText;
      } else if (cnyEl) {
        cnyEl.remove();
      }
      const tagEl = card.querySelector?.('[data-om-ph-plan-price-tag="true"]');
      if (tagEl) {
        tagEl.setAttribute('data-tone', model.tagTone);
        tagEl.textContent = model.isUltraRange && model.amount === null
          ? copyText.profilePlanPriceTierRange
          : copyText[model.tagKey];
      }

      const metaValues = [
        model.regionLabel || copyText.profilePlanPriceUnknown,
        `${model.currency}`,
        model.cycle,
        String(model.plan.pricingTableVerifiedDate || '2026-11')
      ];
      const metaItems = card.querySelectorAll?.('.ag-ph-plan-meta > span') || [];
      for (let i = 0; i < metaItems.length && i < metaValues.length; i++) {
        const b = metaItems[i].querySelector?.('b');
        if (b) b.textContent = String(metaValues[i]);
      }

      const modeWrap = card.querySelector?.('[data-om-ph-plan-mode]');
      if (modeWrap) {
        modeWrap.setAttribute('data-om-ph-plan-mode', model.priceMode);
        for (const btn of modeWrap.querySelectorAll?.('[data-om-ph-plan-mode-btn]') || []) {
          const mk = btn.getAttribute?.('data-om-ph-plan-mode-btn');
          const active = mk === model.priceMode;
          btn.setAttribute('data-active', active ? 'true' : 'false');
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        resolveMagneticGlider()?.(modeWrap, '.ag-ph-plan-mode-btn', { immediate: false });
      }

      const currentRegion = String(model.plan.region || model.plan.subscriptionRegion || model.plan.regionPreset?.id || '').toUpperCase();
      for (const tr of card.querySelectorAll?.('.ag-ph-plan-matrix tbody tr') || []) {
        const firstTd = tr.querySelector?.('td');
        const rid = String(firstTd?.textContent || '').split('·')[0].trim().toUpperCase();
        if (rid && rid === currentRegion) tr.setAttribute('data-current', 'true');
        else tr.removeAttribute('data-current');
      }
      return true;
    }

    let __agActiveAvatarHatSeq = 0;
  function buildActiveAvatarHatSvgHtml(prefix) {
    __agActiveAvatarHatSeq += 1;
    const uid = `${prefix || 'avh'}-${__agActiveAvatarHatSeq}`;
    return `<svg class="ag-active-avatar-hat-svg" viewBox="-26 -26 52 52" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`
      + `<defs>`
      + `<linearGradient id="${uid}-r" x1="-2" y1="-24" x2="21" y2="0" gradientUnits="userSpaceOnUse">`
      + `<stop offset="0%" stop-color="#FF5464"/><stop offset="48%" stop-color="#E52234"/><stop offset="100%" stop-color="#B91C1C"/>`
      + `</linearGradient>`
      + `<linearGradient id="${uid}-b" x1="-4" y1="-20" x2="18" y2="-6" gradientUnits="userSpaceOnUse">`
      + `<stop offset="0%" stop-color="#FFFFFF"/><stop offset="68%" stop-color="#F8FAFC"/><stop offset="100%" stop-color="#E2E8F0"/>`
      + `</linearGradient>`
      + `<radialGradient id="${uid}-p" cx="36%" cy="34%" r="68%">`
      + `<stop offset="0%" stop-color="#FFFFFF"/><stop offset="65%" stop-color="#F1F5F9"/><stop offset="100%" stop-color="#CBD5E1"/>`
      + `</radialGradient>`
      + `</defs>`
      + `<path class="sa-xmas-hat-body" d="M -3.14 -17.83 C 0.5 -24.6, 11.4 -26.2, 18.2 -20.8 C 22.8 -17.1, 23.4 -9.2, 21.85 -1.15 L 19.55 -1.45 C 19.85 -4.4, 18.6 -6.4, 16.54 -7.36 A 18.1 18.1 0 0 0 -3.14 -17.83 Z" fill="url(#${uid}-r)" stroke="#991B1B" stroke-width="0.38" stroke-linejoin="round"/>`
      + `<path d="M 1.2 -21.4 C 6.8 -24.0, 13.4 -22.9, 17.2 -18.8" stroke="rgba(255,255,255,0.36)" stroke-width="1.15" stroke-linecap="round"/>`
      + `<path d="M 14.8 -13.6 C 18.0 -11.4, 19.8 -8.2, 20.2 -4.5" stroke="rgba(127,29,29,0.34)" stroke-width="0.9" stroke-linecap="round"/>`
      + `<path class="sa-xmas-hat-brim" d="M -4.48 -19.39 A 19.9 19.9 0 0 1 18.58 -7.13 A 1.85 1.85 0 0 1 15.12 -5.81 A 16.2 16.2 0 0 0 -3.64 -15.79 A 1.85 1.85 0 0 1 -4.48 -19.39 Z" fill="url(#${uid}-b)" stroke="rgba(148,163,184,0.44)" stroke-width="0.45" stroke-linejoin="round"/>`
      + `<circle class="sa-xmas-hat-pom" cx="20.85" cy="-0.45" r="2.45" fill="url(#${uid}-p)" stroke="rgba(148,163,184,0.48)" stroke-width="0.45"/>`
      + `</svg>`;
  }
  function syncActiveAvatarHatNode(doc, ringEl, shouldWear, prefix) {
    if (!ringEl || !doc || typeof doc.createElement !== 'function') return null;
    let hatEl = ringEl.querySelector ? ringEl.querySelector('[data-ag-active-avatar-hat="true"]') : null;
    if (!shouldWear) {
      if (hatEl) hatEl.hidden = true;
      return null;
    }
    if (!hatEl) {
      hatEl = doc.createElement('span');
      hatEl.className = 'ag-active-avatar-hat sa-xmas-hat';
      hatEl.setAttribute('data-ag-active-avatar-hat', 'true');
      hatEl.setAttribute('aria-hidden', 'true');
      hatEl.innerHTML = buildActiveAvatarHatSvgHtml(prefix);
      ringEl.appendChild(hatEl);
    }
    hatEl.hidden = false;
    return hatEl;
  }

    function computeProfileFourPeriods(dailyMap, todayKey, summary, useSumForAll) {
      const safeToday = String(todayKey || '');
      const monthPrefix = safeToday.slice(0, 7);
      const yearPrefix = safeToday.slice(0, 4);
      let allTok = 0, allUsd = 0, allMiss = 0, allDays = 0;
      let todayTok = 0, todayUsd = 0, todayMiss = 0, todayDays = 0;
      let monthTok = 0, monthUsd = 0, monthMiss = 0, monthDays = 0;
      let yearTok = 0, yearUsd = 0, yearMiss = 0, yearDays = 0;
      const rawMap = dailyMap || {};
      const keys = Object.keys(rawMap);
      for (let i = 0; i < keys.length; i++) {
        const dk = keys[i];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dk) || dk > safeToday) continue;
        const rec = rawMap[dk];
        const tVal = Number(rec?.total ?? rec?.tokens ?? 0);
        const cVal = Number(rec?.costUSD ?? 0);
        const mVal = rec?.missing || 0;
        const activeInc = tVal > 0 ? 1 : 0;
        allTok += tVal; allUsd += cVal; allMiss += mVal; allDays += activeInc;
        if (dk === safeToday) { todayTok += tVal; todayUsd += cVal; todayMiss += mVal; todayDays += activeInc; }
        if (dk.startsWith(monthPrefix)) { monthTok += tVal; monthUsd += cVal; monthMiss += mVal; monthDays += activeInc; }
        if (dk.startsWith(yearPrefix)) { yearTok += tVal; yearUsd += cVal; yearMiss += mVal; yearDays += activeInc; }
      }
      const sumAll = { tokens: allTok, costUSD: allUsd, missing: allMiss, activeDays: Math.max(1, allDays) };
      const periodAll = useSumForAll
        ? sumAll
        : {
          tokens: summary?.totalTokens || sumAll.tokens,
          costUSD: summary?.apiCostUSD || sumAll.costUSD,
          missing: sumAll.missing,
          activeDays: Math.max(1, summary?.activeDaysCount || sumAll.activeDays)
        };
      return {
        dailyKeysCount: keys.length,
        periodAll,
        periodToday: { tokens: todayTok, costUSD: todayUsd, missing: todayMiss, activeDays: Math.max(1, todayDays) },
        periodMonth: { tokens: monthTok, costUSD: monthUsd, missing: monthMiss, activeDays: Math.max(1, monthDays) },
        periodYear: { tokens: yearTok, costUSD: yearUsd, missing: yearMiss, activeDays: Math.max(1, yearDays) }
      };
    }

    function getMemoizedProfileData(ledgerDeps) {
      const filterState = {
        dateRange: 'all',
        source: profileSourceFilter,
        accountScope: profileAccountScope
      };
      const extRaw = typeof ledgerDeps.getInsightsData === 'function'
        ? (ledgerDeps.getInsightsData(filterState) || {})
        : null;
      const depsTokenData = (ledgerDeps.tokenData && typeof ledgerDeps.tokenData === 'object' && Object.keys(ledgerDeps.tokenData).length)
        ? ledgerDeps.tokenData
        : null;
      const closureTokenData = depsTokenData || safeReadClosureTokenData() || {};
      const rawPayload = closureTokenData.rawPayload || extRaw?.rawPayload || closureTokenData;
      const dailyMapRef = extRaw?.dailyMap || closureTokenData.dailyMap || rawPayload?.dailyMap || null;
      const csiRef = extRaw?.crossSessionInsights || closureTokenData.crossSessionInsights || rawPayload?.crossSessionInsights || null;
      const billingRowsRef = rawPayload?.billingRows || closureTokenData.billingRows || extRaw?.billingRows || null;
      const recentLogsRef = rawPayload?.recentRequestLogs || closureTokenData.recentRequestLogs || extRaw?.recentRequestLogs || null;
      const liveState = ledgerDeps.liveState || safeReadClosureState() || {};
      const liveLatestRef = liveState.latest || null;
      const accountInfo = ledgerDeps.accountState || safeReadClosureAccounts() || {};
      const stamp = [
        lang,
        profileSourceFilter,
        profileAccountScope,
        rawPayload?.revision || closureTokenData?.revision || '',
        rawPayload?.summary?.grandTotalTokens || closureTokenData?.summary?.grandTotalTokens || closureTokenData?.summary?.totalTokens || extRaw?.summary?.totalTokens || 0,
        rawPayload?.summary?.totalConversations || closureTokenData?.summary?.totalConversations || 0,
        dailyMapRef ? Object.keys(dailyMapRef).length : 0,
        Array.isArray(billingRowsRef) ? billingRowsRef.length : -1,
        Array.isArray(recentLogsRef) ? recentLogsRef.length : -1,
        String(accountInfo?.activeAccount?.accountScopeKey || accountInfo?.activeAccount?.email || ''),
        Array.isArray(accountInfo?.accounts) ? accountInfo.accounts.length : 0,
        Number(liveLatestRef?.totalTokens || 0)
      ].join('|');

      if (
        profileDataMemo
        && profileDataMemo.stamp === stamp
        && profileDataMemo.rawPayload === rawPayload
        && profileDataMemo.dailyMapRef === dailyMapRef
        && profileDataMemo.csiRef === csiRef
        && profileDataMemo.billingRowsRef === billingRowsRef
        && profileDataMemo.recentLogsRef === recentLogsRef
        && profileDataMemo.liveLatestRef === liveLatestRef
      ) {
        return profileDataMemo;
      }

      const baseLedger = resolveUnifiedLedgerSnapshot(
        ledgerDeps,
        extRaw ? { ...filterState, _preloadedExtRaw: extRaw } : filterState
      );
      const group = profileAccountScope === 'external' ? 'external' : (profileAccountScope === 'all' ? 'all' : 'builtin');
      const scopeLow = profileAccountScope.toLowerCase();
      const matchesBilling = (source, account, kind) => (
        (profileSourceFilter === 'all' || profileSourceFilter === (source === 'cli' ? 'cli' : 'desktop'))
        && (profileAccountScope === 'all' || profileAccountScope === 'external' || scopeLow === (account || 'unattributed'))
        && (group === 'all' || group === kind)
      );
      const rows = Array.isArray(baseLedger.billingRows)
        ? baseLedger.billingRows.filter((r) => matchesBilling(r.source, r.account, r.group))
        : null;

      let billingDailyMap = baseLedger.allDailyMap;
      let billingByModel = null;
      if (rows) {
        const byName = new Map();
        const daily = {};
        for (const r of rows) {
          const day = daily[r.date] ??= { total: 0, costUSD: 0, missing: 0 };
          day.total += r.total;
          day.costUSD += r.costUSD;
          day.missing += r.missing;
          const key = r.group + '|' + r.label;
          if (!byName.has(key)) {
            byName.set(key, { model: r.label, group: r.group, input: 0, cache: 0, costUSD: 0, missing: 0 });
          }
          const m = byName.get(key);
          m.input += r.input;
          m.cache += r.cache;
          m.costUSD += r.costUSD;
          m.missing += r.missing;
          m.hitPct = m.input + m.cache ? Math.round((m.cache / (m.input + m.cache)) * 1000) / 10 : null;
        }
        billingByModel = [...byName.values()].sort((a, b) => b.costUSD - a.costUSD);
        if (group !== 'all') {
          billingDailyMap = daily;
        } else {
          billingDailyMap = { ...baseLedger.allDailyMap };
          for (const [date, day] of Object.entries(daily)) {
            const old = billingDailyMap[date];
            billingDailyMap[date] = { ...day, total: old?.total ?? day.total };
          }
        }
      }

      const baseMetrics = computeProfileHomeMetrics(baseLedger, { lang });
      const billingMetrics = (rows && group !== 'all')
        ? computeProfileHomeMetrics({ ...baseLedger, allDailyMap: billingDailyMap }, { lang })
        : baseMetrics;
      const basePeriods = computeProfileFourPeriods(baseLedger.allDailyMap, baseLedger.todayStr, baseLedger.summary, false);
      const billingPeriods = rows
        ? computeProfileFourPeriods(billingDailyMap, baseLedger.todayStr, baseLedger.summary, true)
        : basePeriods;

      profileDataMemo = {
        stamp,
        rawPayload,
        dailyMapRef,
        csiRef,
        billingRowsRef,
        recentLogsRef,
        liveLatestRef,
        baseLedger,
        group,
        matchesBilling,
        rows,
        billingDailyMap,
        billingByModel,
        baseMetrics,
        billingMetrics,
        basePeriods,
        billingPeriods,
        fallbackHeatModel: null
      };
      return profileDataMemo;
    }

    function ensureProfileShell(copy) {
      const hasBillingTab = Boolean(billingCenter);
      if (
        profileShellState
        && profileShellState.lang === lang
        && profileShellState.hasBillingTab === hasBillingTab
        && profileShellState.shell.parentElement === profileEl
      ) {
        return profileShellState;
      }

      if (profileHeatmapCtrl) {
        try {
          const curSel = profileHeatmapCtrl.getSelectedDate?.();
          if (curSel) profileHeatmapSelectedDate = curSel;
        } catch { }
        try { profileHeatmapCtrl.destroy?.(); } catch { }
        profileHeatmapCtrl = null;
      }
      syncProfileQuota = null;
      billingMount?.destroy();
      billingMount = null;
      destroyProfileCacheRecords();
      destroyProfilePlanEditor();
      while (profileEl.firstChild) profileEl.removeChild(profileEl.firstChild);
      profilePaneSigs = Object.create(null);
      profileMountedHeatmapRange = null;
      profileBillingMountedScope = null;

      const attachGlider = resolveMagneticGlider();
      const shell = doc.createElement('div');
      shell.className = 'ag-ph-shell';

      const topbar = doc.createElement('div');
      topbar.className = 'ag-ph-topbar';
      const refreshBtn = doc.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'ag-ph-btn ag-refresh-btn';
      refreshBtn.setAttribute('data-ag-ph-action', 'refresh');
      refreshBtn.innerHTML = AG_IV_REFRESH_SVG;
      const refreshLabel = doc.createElement('span');
      refreshLabel.textContent = copy.refreshData;
      refreshBtn.appendChild(refreshLabel);
      refreshBtn.addEventListener('click', () => {
        const doRefresh = async () => {
          const ledgerTask = new Promise((resolve) => {
            triggerLedgerRefresh(() => resolve({ ok: true }));
          });
          const quotaTasks = [];
          if (billingMount && typeof billingMount.refresh === 'function') {
            if (billingMount.hasRefreshHandler) {
              quotaTasks.push(
                Promise.resolve().then(() => billingMount.refresh({ spinButton: false })).catch(() => ({ ok: false }))
              );
            } else {
              quotaTasks.push(
                Promise.resolve()
                  .then(async () => {
                    if (typeof deps.refreshQuota === 'function') {
                      await deps.refreshQuota({ manual: true });
                    } else if (typeof win?.contextMeterAPI?.getQuota === 'function') {
                      await win.contextMeterAPI.getQuota({ force: true, manual: true });
                    }
                    return billingMount.refresh({ spinButton: false });
                  })
                  .catch(() => ({ ok: false }))
              );
            }
          } else {
            if (typeof deps.refreshQuota === 'function') {
              quotaTasks.push(
                Promise.resolve().then(() => deps.refreshQuota({ manual: true })).catch(() => ({ ok: false }))
              );
            } else if (typeof win?.contextMeterAPI?.getQuota === 'function') {
              quotaTasks.push(
                Promise.resolve().then(() => win.contextMeterAPI.getQuota({ force: true, manual: true })).catch(() => ({ ok: false }))
              );
            }
            if (typeof billingCenter?.refreshQuotaStatus === 'function') {
              quotaTasks.push(
                Promise.resolve().then(() => billingCenter.refreshQuotaStatus()).catch(() => ({ ok: false }))
              );
            }
          }
          await Promise.allSettled([ledgerTask, ...quotaTasks]);
          profileDataMemo = null;
          profilePaneSigs = Object.create(null);
          renderProfileHome();
          try { syncProfileQuota?.(); } catch { }
          return { ok: true };
        };
        if (typeof runWithFeedback === 'function') {
          const cpCopyRef = typeof globalThis !== 'undefined' ? globalThis.__AGCompactRightPane?.getCopy?.(lang) : null;
          const tLangFb = typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function' ? globalThis.__AG_T_FOR_LANG__ : null;
          const fbPromise = runWithFeedback(refreshBtn, doRefresh, {
            preserveChildren: true,
            loadingText: cpCopyRef?.quotaRefreshing || (tLangFb ? tLangFb(lang, 'insightsDyn.refreshing') : 'Refreshing…'),
            successText: tLangFb ? tLangFb(lang, 'insightsDyn.refreshed') : 'Refreshed'
          });
          if (!refreshBtn.__agSpinActive) {
            globalThis.__agSpinRefreshIcon?.(refreshBtn, fbPromise);
          }
        } else {
          const plainPromise = doRefresh();
          if (!refreshBtn.__agSpinActive) {
            globalThis.__agSpinRefreshIcon?.(refreshBtn, plainPromise);
          }
        }
      });
      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'ag-ph-btn';
      backBtn.setAttribute('data-ag-ph-action', 'back');
      backBtn.textContent = copy.backToChat;
      backBtn.addEventListener('click', () => closeProfileHome({ viaNativeNav: false }));
      topbar.appendChild(refreshBtn);
      topbar.appendChild(backBtn);
      shell.appendChild(topbar);

      const hero = doc.createElement('div');
      hero.className = 'ag-ph-hero';
      const avatarRing = doc.createElement('div');
      avatarRing.className = 'ag-ph-avatar-ring';
      avatarRing.setAttribute('data-ag-ph-avatar-ring', 'true');
      avatarRing.setAttribute('data-paid-ring', 'false');
      const avatarRingGap = doc.createElement('div');
      avatarRingGap.className = 'ag-ph-avatar-ring-gap';
      const avatarBox = doc.createElement('div');
      avatarBox.className = 'ag-ph-avatar';
      avatarBox.setAttribute('data-ag-ph-avatar', 'true');
      avatarRingGap.appendChild(avatarBox);
      avatarRing.appendChild(avatarRingGap);
      const nameEl = doc.createElement('h1');
      nameEl.className = 'ag-ph-name';
      const handleEl = doc.createElement('p');
      handleEl.className = 'ag-ph-handle';
      const emailSpan = doc.createElement('span');
      handleEl.appendChild(emailSpan);
      hero.appendChild(avatarRing);
      hero.appendChild(nameEl);
      hero.appendChild(handleEl);
      shell.appendChild(hero);

      const strip = doc.createElement('div');
      strip.className = 'ag-ph-capsule-strip';
      strip.setAttribute('data-ag-ph-core-strip', 'true');
      const statValNodes = Object.create(null);
      const statSpecs = [
        ['totalTokens', copy.profileStatTotal],
        ['peakTokens', copy.profileStatPeak],
        ['longestTask', copy.profileStatLongestTask],
        ['longestStreak', copy.profileStatLongestStreak],
        ['currentStreak', copy.profileStatCurrentStreak]
      ];
      for (const [k, lbl] of statSpecs) {
        const cell = doc.createElement('div');
        cell.className = 'ag-ph-stat-cell';
        cell.setAttribute('data-stat-key', k);
        const vEl = doc.createElement('span');
        vEl.className = 'ag-ph-stat-val';
        const lEl = doc.createElement('span');
        lEl.className = 'ag-ph-stat-lbl';
        lEl.textContent = lbl;
        cell.appendChild(vEl);
        cell.appendChild(lEl);
        strip.appendChild(cell);
        statValNodes[k] = vEl;
      }
      shell.appendChild(strip);

      const ctrlBar = doc.createElement('div');
      ctrlBar.className = 'ag-ph-ctrl-bar';
      const subTabs = doc.createElement('div');
      subTabs.className = 'ag-ph-seg';
      subTabs.setAttribute('data-om-ph-subtabs', 'true');
      subTabs.style.flexWrap = 'wrap';
      const subtabOrder = ['tokens', 'models', 'cost', 'requests', 'cache', 'plan', ...(hasBillingTab ? ['usage-billing'] : [])];
      const subtabBtns = Object.create(null);
      for (const sk of subtabOrder) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'ag-ph-seg-btn';
        b.setAttribute('data-om-ph-subtab', sk);
        b.setAttribute('aria-pressed', profileSubtab === sk ? 'true' : 'false');
        b.textContent = sk === 'usage-billing' ? billingTitle() : copy.profileSubtabs?.[sk] || sk;
        b.addEventListener('click', () => {
          if (profileSubtab === sk) return;
          for (const k of subtabOrder) {
            subtabBtns[k]?.setAttribute?.('aria-pressed', k === sk ? 'true' : 'false');
          }
          subTabsGlider?.sync?.();
          profileSubtab = sk;
          renderProfileHome();
        });
        subTabs.appendChild(b);
        subtabBtns[sk] = b;
      }
      const subTabsGlider = attachGlider ? attachGlider(subTabs, '.ag-ph-seg-btn', { immediate: true }) : null;

      const ctrlRight = doc.createElement('div');
      ctrlRight.className = 'ag-ph-ctrl-right';
      const srcSeg = doc.createElement('div');
      srcSeg.className = 'ag-ph-seg';
      srcSeg.setAttribute('data-om-ph-source-seg', 'true');
      const srcBtns = Object.create(null);
      for (const [srcK, srcLbl] of [['all', copy.sourceAll], ['desktop', copy.sourceDesktop], ['cli', copy.sourceCli]]) {
        const sb = doc.createElement('button');
        sb.type = 'button';
        sb.className = 'ag-ph-seg-btn';
        sb.setAttribute('data-om-ph-source', srcK);
        sb.setAttribute('aria-pressed', profileSourceFilter === srcK ? 'true' : 'false');
        sb.textContent = srcLbl;
        sb.addEventListener('click', () => {
          const nextSrc = (srcK !== 'all' && profileSourceFilter === srcK) ? 'all' : srcK;
          if (profileSourceFilter === nextSrc) return;
          for (const k of ['all', 'desktop', 'cli']) {
            srcBtns[k]?.setAttribute?.('aria-pressed', k === nextSrc ? 'true' : 'false');
          }
          srcSegGlider?.sync?.();
          profileSourceFilter = nextSrc;
          renderProfileHome();
        });
        srcSeg.appendChild(sb);
        srcBtns[srcK] = sb;
      }
      const srcSegGlider = attachGlider ? attachGlider(srcSeg, '.ag-ph-seg-btn', { immediate: true }) : null;

      const scopeHost = doc.createElement('div');
      scopeHost.className = 'ag-ph-scope-host';
      ctrlRight.appendChild(srcSeg);
      ctrlRight.appendChild(scopeHost);
      ctrlBar.appendChild(subTabs);
      ctrlBar.appendChild(ctrlRight);
      shell.appendChild(ctrlBar);

      const stage = doc.createElement('div');
      stage.className = 'ag-ph-subview-stage';
      stage.setAttribute('data-ag-ph-stage', 'true');
      const panes = Object.create(null);
      for (const sk of subtabOrder) {
        const pane = doc.createElement('div');
        pane.className = 'ag-ph-subpane';
        pane.setAttribute('data-ag-ph-pane', sk);
        pane.hidden = true;
        stage.appendChild(pane);
        panes[sk] = pane;
      }
      shell.appendChild(stage);
      profileEl.appendChild(shell);

      profileShellState = {
        lang,
        copy,
        hasBillingTab,
        lastLayoutEpoch: -1,
        shell,
        topbar,
        hero,
        avatarRing,
        avatarBox,
        nameEl,
        handleEl,
        emailSpan,
        heroTierPill: null,
        strip,
        statValNodes,
        ctrlBar,
        subTabs,
        subtabOrder,
        subtabBtns,
        subTabsGlider,
        ctrlRight,
        srcSeg,
        srcBtns,
        srcSegGlider,
        scopeHost,
        stage,
        panes,
        activeSubtab: null,
        activeSource: profileSourceFilter,
        lastHeroSig: '',
        lastStripSig: '',
        lastScopeSig: ''
      };
      return profileShellState;
    }

    function syncProfileShellChrome(shellState, ledger, ledgerDeps, metrics, copy, groupLabels) {
      const isBillingView = Boolean(profileSubtab === 'usage-billing' && billingCenter);
      shellState.hero.hidden = isBillingView;
      shellState.strip.hidden = isBillingView;
      shellState.ctrlRight.hidden = isBillingView;

      const subtabChanged = shellState.activeSubtab !== profileSubtab;
      for (const sk of shellState.subtabOrder) {
        const b = shellState.subtabBtns[sk];
        if (b) b.setAttribute('aria-pressed', profileSubtab === sk ? 'true' : 'false');
      }
      shellState.subTabsGlider?.sync({ immediate: shellState.activeSubtab === null || !subtabChanged });

      const sourceChanged = shellState.activeSource !== profileSourceFilter;
      for (const srcK of ['all', 'desktop', 'cli']) {
        const sb = shellState.srcBtns[srcK];
        if (sb) sb.setAttribute('aria-pressed', profileSourceFilter === srcK ? 'true' : 'false');
      }
      shellState.srcSegGlider?.sync({ immediate: !sourceChanged });
      shellState.activeSource = profileSourceFilter;

      if (isBillingView) return;

      const acc = ledger.account || null;
      const displayName = String(acc?.name || acc?.email?.split?.('@')?.[0] || copy.profileGuest);
      const displayEmail = String(acc?.email || acc?.maskedEmail || copy.profileUnbound);
      const planLabel = String(acc?.planLabel || acc?.tierName || '').trim();
      const avatarUrl = typeof acc?.profilePictureUrl === 'string' && /^(?:https?:\/\/|data:image\/)/i.test(acc.profilePictureUrl.trim())
        ? acc.profilePictureUrl.trim()
        : '';
      const heroTierCtx = resolveProfileTierContext(acc);
      const showPaidRing = Boolean(heroTierCtx.meta && heroTierCtx.meta.isPaid);
      const knownAccountsList = Array.isArray(ledger.accounts)
        ? ledger.accounts
        : (Array.isArray(ledgerDeps?.accountState?.accounts)
          ? ledgerDeps.accountState.accounts
          : (typeof safeReadClosureAccounts === 'function' ? (safeReadClosureAccounts()?.accounts || []) : []));
      const currentActiveAcc = knownAccountsList.find((a) => a && a.isActive && !a.pendingRestartTarget)
        || knownAccountsList.find((a) => a && a.isActive)
        || null;
      const isViewingCurrentActiveAcc = Boolean(
        acc && (
          (acc.isActive === true && !acc.pendingRestartTarget)
          || (currentActiveAcc && (
            (acc.email && currentActiveAcc.email && String(acc.email).trim().toLowerCase() === String(currentActiveAcc.email).trim().toLowerCase())
            || (acc.accountId && currentActiveAcc.accountId && String(acc.accountId).trim().toLowerCase() === String(currentActiveAcc.accountId).trim().toLowerCase())
            || (acc.accountScopeKey && currentActiveAcc.accountScopeKey && String(acc.accountScopeKey).trim().toLowerCase() === String(currentActiveAcc.accountScopeKey).trim().toLowerCase())
          ))
          || (!currentActiveAcc && acc.isActive !== false && (acc.email || acc.name))
        )
      );
      const heroSig = [
        displayName,
        displayEmail,
        planLabel,
        avatarUrl,
        showPaidRing ? '1' : '0',
        isViewingCurrentActiveAcc ? '1' : '0',
        heroTierCtx.meta?.specKey || '',
        heroTierCtx.meta?.badgeLabel || '',
        heroTierCtx.prefs?.platinumPreset || '',
        heroTierCtx.prefs?.goldPreset || ''
      ].join('|');

      if (shellState.lastHeroSig !== heroSig) {
        shellState.lastHeroSig = heroSig;
        shellState.avatarRing.className = `ag-ph-avatar-ring${showPaidRing ? ' is-paid-ring' : ''}`;
        shellState.avatarRing.setAttribute('data-paid-ring', showPaidRing ? 'true' : 'false');
        while (shellState.avatarBox.firstChild) shellState.avatarBox.removeChild(shellState.avatarBox.firstChild);
        if (avatarUrl) {
          shellState.avatarBox.style.background = '';
          const img = doc.createElement('img');
          img.src = avatarUrl;
          img.alt = displayName;
          img.referrerPolicy = 'no-referrer';
          shellState.avatarBox.appendChild(img);
        } else {
          shellState.avatarBox.style.background = 'linear-gradient(135deg, var(--ag-host-accent, var(--primary, #3274f6)), #2563eb)';
          shellState.avatarBox.textContent = (displayName[0] || 'A').toUpperCase();
        }
        syncActiveAvatarHatNode(doc, shellState.avatarRing, isViewingCurrentActiveAcc, 'ph');
        shellState.nameEl.textContent = displayName;
        shellState.emailSpan.textContent = displayEmail;

        const hasKnownTier = Boolean(heroTierCtx.meta && !heroTierCtx.meta.unknown && heroTierCtx.meta.badgeLabel);
        if (hasKnownTier || (planLabel && !/^unknown$/i.test(planLabel))) {
          if (!shellState.heroTierPill) {
            const pill = doc.createElement('button');
            pill.type = 'button';
            pill.className = 'ag-ph-plan-pill';
            pill.setAttribute('data-om-ph-hero-tier-badge', 'true');
            pill.setAttribute('aria-pressed', profileSubtab === 'plan' ? 'true' : 'false');
            pill.addEventListener('click', () => {
              profileSubtab = profileSubtab === 'plan' ? 'tokens' : 'plan';
              renderProfileHome();
            });
            shellState.handleEl.appendChild(pill);
            shellState.heroTierPill = pill;
          }
          shellState.heroTierPill.hidden = false;
          applyProfileMetallicBadge(shellState.heroTierPill, heroTierCtx.meta, heroTierCtx.prefs, planLabel);
        } else if (shellState.heroTierPill) {
          shellState.heroTierPill.hidden = true;
        }
      }
      if (shellState.heroTierPill) {
        shellState.heroTierPill.setAttribute('aria-pressed', profileSubtab === 'plan' ? 'true' : 'false');
      }

      const coreStats = [
        ['totalTokens', formatCompactCount(metrics.totalTokens)],
        ['peakTokens', formatCompactCount(metrics.peakTokens)],
        ['longestTask', metrics.longestTaskLabel],
        ['longestStreak', `${metrics.longestStreakDays} ${copy.profileStreakUnit}`],
        ['currentStreak', `${metrics.currentStreakDays} ${copy.profileStreakUnit}`]
      ];
      const stripSig = coreStats.map(([, v]) => v).join('|');
      if (shellState.lastStripSig !== stripSig) {
        shellState.lastStripSig = stripSig;
        for (const [k, val] of coreStats) {
          const vNode = shellState.statValNodes[k];
          if (vNode) vNode.textContent = isoRtlText(val, lang);
        }
      }

      const scopeItems = [{ value: 'all', label: copy.allAccounts }, { value: 'external', label: groupLabels[2] }];
      const seenScopeOpts = new Set(['external']);
      for (const ac of (Array.isArray(ledger.accounts) ? ledger.accounts : [])) {
        const key = String(ac?.accountScopeKey || ac?.accountId || ac?.email || '').trim();
        if (!key || seenScopeOpts.has(key)) continue;
        seenScopeOpts.add(key);
        scopeItems.push({ value: key, label: String(ac?.email || ac?.name || key) });
      }
      for (const key of (Array.isArray(ledger.accountScopeKeys) ? ledger.accountScopeKeys : [])) {
        if (!key || seenScopeOpts.has(key)) continue;
        seenScopeOpts.add(key);
        scopeItems.push({
          value: key,
          label: key === 'unattributed' ? (copy.unattributedAccount || 'Unattributed history') : key
        });
      }
      const scopeSig = `${profileAccountScope}::${scopeItems.map((it) => `${it.value}=${it.label}`).join('|')}`;
      if (shellState.lastScopeSig !== scopeSig) {
        shellState.lastScopeSig = scopeSig;
        closeThemedSelectMenu({ skipPendingRerender: true });
        while (shellState.scopeHost.firstChild) shellState.scopeHost.removeChild(shellState.scopeHost.firstChild);
        const scopeSel = createThemedSelect({
          items: scopeItems,
          value: profileAccountScope,
          ariaLabel: copy.allAccounts,
          dataAttr: 'data-om-ph-scope',
          extraClass: 'ag-ph-select',
          surfaceEl: profileEl,
          onChange: (nextVal) => {
            profileAccountScope = String(nextVal || 'all');
            renderProfileHome();
          }
        });
        shellState.scopeHost.appendChild(scopeSel);
      }
    }

    function renderProfileHome(renderOpts = {}) {
      if (!profileEl || !doc || !profileEnabled) return;
      if (isSurfaceHiddenOrZeroRect(profileEl)) {
        pendingHiddenSync = true;
        pendingHiddenTasks.profile = true;
        return;
      }
      pendingProfileRerender = false;
      const isLightProfileNow = resolvePageLightTheme();
      syncPageThemeAttribute(profileEl, isLightProfileNow);
      const profileThemeNow = profileEl.getAttribute?.('data-ag-page-theme') || (isLightProfileNow ? 'light' : 'dark');
      const ledgerDepsEarly = fetchedTokenHistoryCache && !deps.tokenData
        ? { ...deps, tokenData: fetchedTokenHistoryCache }
        : deps;
      const filterStateEarly = {
        dateRange: 'all',
        source: profileSourceFilter,
        accountScope: profileAccountScope
      };
      const extRawEarly = typeof ledgerDepsEarly.getInsightsData === 'function'
        ? (ledgerDepsEarly.getInsightsData(filterStateEarly) || {})
        : null;
      const depsTdEarly = (ledgerDepsEarly.tokenData && typeof ledgerDepsEarly.tokenData === 'object' && Object.keys(ledgerDepsEarly.tokenData).length)
        ? ledgerDepsEarly.tokenData
        : null;
      const closureTdEarly = depsTdEarly || safeReadClosureTokenData() || {};
      const rawPayEarly = closureTdEarly.rawPayload || extRawEarly?.rawPayload || closureTdEarly;
      const dailyEarly = extRawEarly?.dailyMap || closureTdEarly.dailyMap || rawPayEarly?.dailyMap || null;
      const logsEarly = rawPayEarly?.recentRequestLogs || closureTdEarly.recentRequestLogs || extRawEarly?.recentRequestLogs || [];
      const acctEarly = ledgerDepsEarly.accountState || safeReadClosureAccounts() || {};
      const liveEarly = ledgerDepsEarly.liveState || safeReadClosureState() || {};
      let planEarly = null;
      if (profileSubtab === 'plan') {
        try { planEarly = typeof deps.getPlanStatus === 'function' ? deps.getPlanStatus() : null; } catch { planEarly = null; }
      }
      const copyProbeProf = getInsightsCopy(lang);
      const profPair = [0x811c9dc5, 0x050c5d1f];
      ivFnvMixStr(profPair, lang);
      ivFnvMixStr(profPair, copyProbeProf?.profileTitle || '');
      ivFnvMixStr(profPair, profileThemeNow);
      ivFnvMixStr(profPair, profileSubtab);
      ivFnvMixStr(profPair, profileSourceFilter);
      ivFnvMixStr(profPair, profileAccountScope);
      ivFnvMixStr(profPair, profileHeatmapRange);
      ivFnvMixStr(profPair, profileHeatmapMode);
      ivFnvMixStr(profPair, profileHeatmapSelectedDate || '');
      ivFnvMixNum(profPair, profilePlanExpanded);
      ivFnvMixStr(profPair, String(rawPayEarly?.revision || closureTdEarly?.revision || ''));
      ivFnvMixNum(profPair, rawPayEarly?.summary?.grandTotalTokens ?? closureTdEarly?.summary?.grandTotalTokens ?? closureTdEarly?.summary?.totalTokens ?? extRawEarly?.summary?.totalTokens ?? 0);
      ivFnvMixNum(profPair, rawPayEarly?.summary?.totalConversations ?? closureTdEarly?.summary?.totalConversations ?? 0);
      ivFnvMixNum(profPair, liveEarly?.latest?.totalTokens ?? 0);
      ivFnvMixStr(profPair, String(acctEarly?.activeAccount?.accountScopeKey || acctEarly?.activeAccount?.email || ''));
      ivFnvMixNum(profPair, Array.isArray(acctEarly?.accounts) ? acctEarly.accounts.length : 0);
      ivFnvMixNum(profPair, deps.getQuotaLedgerRevision?.() ?? 0);
      if (planEarly) {
        ivFnvMixStr(profPair, planEarly.tierKey || '');
        ivFnvMixStr(profPair, planEarly.priceMode || '');
        ivFnvMixNum(profPair, planEarly.actualPricePaid);
        ivFnvMixStr(profPair, planEarly.region || planEarly.subscriptionRegion || '');
        ivFnvMixStr(profPair, planEarly.currency || '');
        ivFnvMixStr(profPair, planEarly.billingCycle || '');
      }
      ivMixDailyMap(profPair, dailyEarly);
      ivMixSpeedArray(profPair, logsEarly);
      const fastProfileSig = ivFormatFnvHex(profPair);

      if (
        !renderOpts?.force
        && profileShellState
        && profileShellState.lang === lang
        && profileShellState.activeSubtab === profileSubtab
        && profileShellState.panes?.[profileSubtab]?.firstChild
        && lastProfileFastPollSig === fastProfileSig
      ) {
        profilePollShortCircuitHits += 1;
        if (renderOpts?.resetScroll) {
          try { if (profileEl.scrollTop !== 0) profileEl.scrollTop = 0; } catch { }
        }
        return;
      }
      lastProfileFastPollSig = fastProfileSig;

      const prevSubtabBefore = profileShellState ? profileShellState.activeSubtab : null;
      const isSubtabSwitch = Boolean(prevSubtabBefore && prevSubtabBefore !== profileSubtab);
      const shouldPreserveProfileScroll = !renderOpts?.resetScroll && !renderOpts?.wasHidden && !profileEl.hidden && !isSubtabSwitch;
      const profileScrollSnap = shouldPreserveProfileScroll ? captureSurfaceScrollSnapshot(profileEl) : null;

      const canReuseCopy = Boolean(profileShellState && profileShellState.lang === lang && profileShellState.copy);
      const copy = canReuseCopy ? profileShellState.copy : getInsightsCopy(lang);
      if (!canReuseCopy) {
        const isRtl = typeof globalThis !== 'undefined' && typeof globalThis.__AG_IS_RTL_PANEL_LANG__ === 'function'
          ? Boolean(globalThis.__AG_IS_RTL_PANEL_LANG__(lang))
          : String(lang || '').toLowerCase().startsWith('ar');
        profileEl.setAttribute('dir', isRtl ? 'rtl' : 'ltr');
        profileEl.setAttribute('data-panel-lang', resolveLang(lang));
        profileEl.setAttribute('aria-label', copy.profileTitle);
        profileEl.setAttribute('data-om-profile-lang', lang);
      }

      const ledgerDeps = fetchedTokenHistoryCache && !deps.tokenData
        ? { ...deps, tokenData: fetchedTokenHistoryCache }
        : deps;
      const memo = getMemoizedProfileData(ledgerDeps);
      const ledger = memo.baseLedger;
      const billingTab = profileSubtab === 'cost' || profileSubtab === 'requests' || profileSubtab === 'models';
      const metrics = billingTab ? memo.billingMetrics : memo.baseMetrics;
      const periods = billingTab ? memo.billingPeriods : memo.basePeriods;
      const { periodAll, periodToday, periodMonth, periodYear, dailyKeysCount } = periods;
      const group = memo.group;
      const rows = memo.rows;
      const matchesBilling = memo.matchesBilling;
      const money = (v) => (v > 0 && v < 0.01 ? (v < 0.000001 ? '<$0.000001' : '$' + v.toFixed(6)) : formatUsdShort(v));
      const groupLabels = [
        copy.billingAllModels || 'All models',
        copy.billingBuiltinModels || 'Built-in',
        copy.billingExternalModels || 'External models',
        copy.billingUnpriced || 'Unpriced',
        copy.billingPeak || 'Peak',
        copy.billingOffPeak || 'Off-peak',
        copy.billingLongContext || 'Long context'
      ];

      const shellState = ensureProfileShell(copy);
      ensureOverlayHostPosition(profileEl);
      const prevSubtab = shellState.activeSubtab;
      if (prevSubtab && prevSubtab !== profileSubtab) {
        closeThemedSelectMenu({ skipPendingRerender: true });
        if (hoverTipTarget && profileEl?.contains?.(hoverTipTarget)) hideHoverTip();
      }

      syncProfileShellChrome(shellState, ledger, ledgerDeps, metrics, copy, groupLabels);

      const prevIdx = prevSubtab ? shellState.subtabOrder.indexOf(prevSubtab) : -1;
      const nextIdx = shellState.subtabOrder.indexOf(profileSubtab);
      const slideDir = (prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx)
        ? (nextIdx > prevIdx ? 'right' : 'left')
        : '';

      profileEl.setAttribute('data-om-profile-subtab', profileSubtab);
      if (slideDir) {
        profileEl.setAttribute('data-slide-dir', slideDir);
        shellState.stage.setAttribute('data-slide-dir', slideDir);
        shellState.subTabs.setAttribute('data-slide-dir', slideDir);
      }

      const activePane = shellState.panes[profileSubtab] || shellState.panes.tokens;
      for (const sk of shellState.subtabOrder) {
        const p = shellState.panes[sk];
        if (!p) continue;
        if (p === activePane) {
          if (slideDir) p.setAttribute('data-slide-dir', slideDir);
        } else if (!p.hidden) {
          p.hidden = true;
        }
      }

      const renderHeatmapFn = (typeof renderProfileHeatmapInto === 'function' ? renderProfileHeatmapInto : null)
        || (typeof win?.renderProfileHeatmapInto === 'function' ? win.renderProfileHeatmapInto : null);
      const activeQuotaKey = profileAccountScope === 'all' ? (activeQuotaScope(ledger) || '') : '';
      const baseDataSig = [
        lang,
        profileSourceFilter,
        profileAccountScope,
        ledger.billingRevision || '',
        ledger.summary.totalTokens || 0,
        ledger.summary.sessionCount || 0,
        ledger.todayStr || '',
        memo.basePeriods.periodToday.tokens || 0,
        dailyKeysCount
      ].join('|');

      let curPlanObj = null;
      if (profileSubtab === 'plan') {
        try {
          curPlanObj = typeof deps.getPlanStatus === 'function' ? deps.getPlanStatus() : null;
        } catch {
          curPlanObj = null;
        }
      }
      const planDataSig = profileSubtab === 'plan'
        ? [
          lang,
          profilePlanExpanded ? '1' : '0',
          curPlanObj?.tierKey || '',
          curPlanObj?.tierName || '',
          curPlanObj?.priceMode || '',
          curPlanObj?.actualPricePaid ?? '',
          curPlanObj?.region || curPlanObj?.subscriptionRegion || '',
          curPlanObj?.currency || '',
          curPlanObj?.billingCycle || ''
        ].join('|')
        : '';

      const targetPaneSig = (() => {
        if (profileSubtab === 'usage-billing') {
          return `${lang}|${profileAccountScope}|${ledger.billingRevision || ''}|${ledger.summary.totalTokens || 0}|${profileEl.getAttribute('data-ag-page-theme') || ''}`;
        }
        if (profileSubtab === 'plan') return planDataSig;
        if (profileSubtab === 'cache') return baseDataSig;
        if (profileSubtab === 'models') return `${baseDataSig}|${rows ? rows.length : -1}`;
        if (profileSubtab === 'cost') return `${baseDataSig}|${periodAll.costUSD}|${periodToday.costUSD}`;
        if (profileSubtab === 'requests') return `${baseDataSig}|${Array.isArray(ledger.recentRequestLogs) ? ledger.recentRequestLogs.length : 0}`;
        return `${baseDataSig}|${profileHeatmapMode}|${renderHeatmapFn ? '' : profileHeatmapRange}|${activeQuotaKey}`;
      })();

      lastProfileRenderSig = [
        lang,
        profileSubtab,
        profileSourceFilter,
        profileAccountScope,
        profileHeatmapRange,
        profileHeatmapMode,
        activeQuotaKey,
        ledger.billingRevision,
        ledger.summary.totalTokens || 0,
        ledger.summary.sessionCount || 0,
        ledger.todayStr || '',
        periodToday.tokens || 0,
        dailyKeysCount
      ].join('|');

      if (profilePaneSigs[profileSubtab] === targetPaneSig && activePane.firstChild) {
        activePane.hidden = false;
        shellState.activeSubtab = profileSubtab;
        if (profileSubtab === 'tokens') {
          if (profileHeatmapCtrl && profileMountedHeatmapRange !== profileHeatmapRange) {
            profileMountedHeatmapRange = profileHeatmapRange;
            try {
              profileHeatmapCtrl.update?.({
                dailyMap: ledger.allDailyMap,
                dailyInsights: ledger.allDailyMap,
                dailyModelMap: ledger.dailyModelMap,
                modelMetaByKey: ledger.modelMetaByKey,
                cacheOverview: metrics.cacheOverview,
                summary: ledger.summary,
                firstUseDate: ledger.firstUseDate,
                todayStr: ledger.todayStr
              }, {
                lang,
                theme: profileEl?.getAttribute?.('data-ag-page-theme') || undefined,
                range: profileHeatmapRange,
                selectedDate: profileHeatmapSelectedDate,
                navState: profileHeatmapNavState,
                firstUseDate: ledger.firstUseDate,
                todayStr: ledger.todayStr
              });
            } catch { }
          }
          syncProfileQuota?.();
        }
        return;
      }

      if (profileSubtab === 'usage-billing' && billingCenter) {
        let slot = activePane.querySelector?.('.ag-ph-billing') || null;
        const themeAttr = profileEl.getAttribute('data-ag-page-theme') || (resolvePageLightTheme() ? 'light' : 'dark');
        if (billingMount && slot && profileBillingMountedScope === profileAccountScope) {
          slot.setAttribute('data-theme', themeAttr);
          billingMount.render();
        } else {
          billingMount?.destroy();
          billingMount = null;
          while (activePane.firstChild) activePane.removeChild(activePane.firstChild);
          slot = doc.createElement('div');
          slot.className = 'ag-ph-billing';
          slot.setAttribute('data-theme', themeAttr);
          activePane.appendChild(slot);
          activePane.hidden = false;
          profileBillingMountedScope = profileAccountScope;
          billingMount = billingCenter.mount(slot, {
            account: profileAccountScope,
            light: () => profileEl?.getAttribute('data-ag-page-theme') === 'light',
            plan: () => { profileSubtab = 'plan'; profilePlanExpanded = true; renderProfileHome(); },
            openChat: (info) => {
              if (typeof deps.onOpenChat === 'function') return deps.onOpenChat(info, {});
              try { closeProfileHome({ viaNativeNav: false }); } catch { }
              return deps.onOpenSession?.(info);
            }
          });
        }
        profilePaneSigs[profileSubtab] = targetPaneSig;
        activePane.hidden = false;
        shellState.activeSubtab = profileSubtab;
        if (renderOpts?.resetScroll) {
          try { if (profileEl.scrollTop !== 0) profileEl.scrollTop = 0; } catch { }
        } else if (profileScrollSnap) {
          restoreSurfaceScrollSnapshot(profileEl, profileScrollSnap);
        }
        return;
      }

      const baseCache = metrics.cacheOverview;
      const cache = (billingTab && memo.billingByModel)
        ? { ...baseCache, byModel: memo.billingByModel }
        : baseCache;

      if (profileSubtab === 'models') {
        while (activePane.firstChild) activePane.removeChild(activePane.firstChild);
        const mCard = doc.createElement('div');
        mCard.className = 'ag-ph-card';
        mCard.setAttribute('data-om-ph-subview', 'models');
        const mTitle = doc.createElement('div');
        mTitle.className = 'ag-ph-card-title';
        mTitle.textContent = copy.profileSubtabs.models;
        mCard.appendChild(mTitle);
        if (!cache.byModel.length) {
          const em = doc.createElement('div');
          em.className = 'ag-ph-kv-key';
          em.textContent = copy.profileModelEmpty;
          mCard.appendChild(em);
        } else {
          const tbl = doc.createElement('table');
          tbl.className = 'ag-ph-table';
          const thead = doc.createElement('thead');
          const hr = doc.createElement('tr');
          for (const h of [copy.profileInsightTopModel, copy.distInput, copy.distCache, copy.kpiCacheHit, copy.profileSubtabs.cost]) {
            const th = doc.createElement('th');
            th.textContent = h;
            hr.appendChild(th);
          }
          thead.appendChild(hr);
          tbl.appendChild(thead);
          const tbody = doc.createElement('tbody');
          for (const m of cache.byModel) {
            const tr = doc.createElement('tr');
            const modelDisplay = m.group && group === 'all' ? `${m.model} · ${groupLabels[m.group === 'external' ? 2 : 1]}` : m.model;
            const costDisplay = m.costUSD == null ? '--' : money(m.costUSD) + (m.missing ? ` + ${groupLabels[3]}` : '');
            for (const cVal of [modelDisplay, formatCompactCount(m.input || 0), formatCompactCount(m.cache || 0), m.hitPct !== null ? `${m.hitPct}%` : '--', costDisplay]) {
              const td = doc.createElement('td');
              td.textContent = cVal;
              tr.appendChild(td);
            }
            tbody.appendChild(tr);
          }
          tbl.appendChild(tbody);
          mCard.appendChild(tbl);
          if (cache.byModel.some((m) => m.isUnattributed)) {
            const unattrNote = doc.createElement('div');
            unattrNote.className = 'ag-ph-kv-key';
            unattrNote.setAttribute('data-ag-unattributed-note', '1');
            unattrNote.style.marginTop = '8px';
            unattrNote.textContent = getUnattributedModelNoteText(lang);
            mCard.appendChild(unattrNote);
          }
        }
        activePane.appendChild(mCard);
      } else if (profileSubtab === 'cost') {
        while (activePane.firstChild) activePane.removeChild(activePane.firstChild);
        const cCard = doc.createElement('div');
        cCard.className = 'ag-ph-card';
        cCard.setAttribute('data-om-ph-subview', 'cost');
        const cTitle = doc.createElement('div');
        cTitle.className = 'ag-ph-card-title';
        cTitle.textContent = `${copy.profileSubtabs.cost} · ${money(periodAll.costUSD)}`;
        cCard.appendChild(cTitle);
        const list = doc.createElement('div');
        list.className = 'ag-ph-kv-list';
        for (const [lbl, p] of [
          [copy.profilePeriodAll, periodAll],
          [copy.profilePeriodToday, periodToday],
          [copy.profilePeriodMonth, periodMonth],
          [copy.profilePeriodYear, periodYear]
        ]) {
          const row = doc.createElement('div');
          row.className = 'ag-ph-kv-row';
          const kEl = doc.createElement('span');
          kEl.className = 'ag-ph-kv-key';
          kEl.textContent = lbl;
          const vEl = doc.createElement('span');
          vEl.className = 'ag-ph-kv-val';
          vEl.textContent = `${money(p.costUSD)}${p.missing ? ' + ' + p.missing + ' ' + groupLabels[3] : ''} · ${formatCompactCount(p.tokens)} tok`;
          row.appendChild(kEl);
          row.appendChild(vEl);
          list.appendChild(row);
        }
        cCard.appendChild(list);
        activePane.appendChild(cCard);
      } else if (profileSubtab === 'cache') {
        if (profileCacheRecordsCtrl && activePane.querySelector?.('[data-om-ph-cache-records="true"]')) {
          try {
            if (typeof profileCacheRecordsCtrl.update === 'function') {
              profileCacheRecordsCtrl.update({ source: profileSourceFilter, accountScope: profileAccountScope, lang });
            } else {
              profileCacheRecordsCtrl.refresh?.();
            }
          } catch { }
        } else {
          while (activePane.firstChild) activePane.removeChild(activePane.firstChild);
          const cacheCard = doc.createElement('div');
          cacheCard.className = 'ag-ph-card ag-ph-card--cache-records';
          cacheCard.setAttribute('data-om-ph-subview', 'cache');
          const cTitle = doc.createElement('div');
          cTitle.className = 'ag-ph-card-title';
          cTitle.textContent = copy.profileSubtabs.cache;
          cacheCard.appendChild(cTitle);
          const mountEl = doc.createElement('div');
          mountEl.className = 'ag-ph-cache-records-mount';
          mountEl.setAttribute('data-om-ph-cache-records', 'true');
          cacheCard.appendChild(mountEl);
          activePane.appendChild(cacheCard);
          activePane.hidden = false;
          destroyProfileCacheRecords();
          profileCacheRecordsCtrl = typeof deps.mountCacheRecords === 'function'
            ? deps.mountCacheRecords(mountEl, {
              source: profileSourceFilter,
              accountScope: profileAccountScope,
              getResponsiveWidth: () => Number(profileEl?.clientWidth || mountEl?.clientWidth || 0)
            })
            : null;
          if (!profileCacheRecordsCtrl) {
            const em = doc.createElement('div');
            em.className = 'ag-ph-kv-key';
            em.textContent = copy.profileReqEmpty;
            mountEl.appendChild(em);
          }
        }
      } else if (profileSubtab === 'requests') {
        while (activePane.firstChild) activePane.removeChild(activePane.firstChild);
        const rCard = doc.createElement('div');
        rCard.className = 'ag-ph-card';
        rCard.setAttribute('data-om-ph-subview', 'requests');
        const rTitle = doc.createElement('div');
        rTitle.className = 'ag-ph-card-title';
        rTitle.textContent = copy.profileSubtabs.requests;
        rCard.appendChild(rTitle);
        const logs = Array.isArray(ledger.recentRequestLogs)
          ? ledger.recentRequestLogs.filter((r) => matchesBilling(r.source, r.accountScopeKey, r.externalModel ? 'external' : 'builtin')).slice(0, 30)
          : [];
        if (!logs.length) {
          const em = doc.createElement('div');
          em.className = 'ag-ph-kv-key';
          em.textContent = copy.profileReqEmpty;
          rCard.appendChild(em);
        } else {
          const list = doc.createElement('div');
          list.className = 'ag-ph-kv-list';
          for (const lg of logs) {
            const row = doc.createElement('div');
            row.className = 'ag-ph-kv-row';
            const kEl = doc.createElement('span');
            kEl.className = 'ag-ph-kv-key';
            kEl.textContent = `${lg.modelLabel || lg.model || '--'} · ${lg.date || ''}`;
            const vEl = doc.createElement('span');
            vEl.className = 'ag-ph-kv-val';
            const tags = (lg.priceRules || []).map((x) => groupLabels[x === 'peak' ? 4 : x === 'off-peak' ? 5 : 6]);
            if (tags.length) kEl.textContent += ' · ' + tags.join(' / ');
            vEl.textContent = `${formatCompactCount(lg.totalTokens ?? lg.total ?? 0)} tok · ${lg.costUSD == null ? groupLabels[3] : money(lg.costUSD)}`;
            row.appendChild(kEl);
            row.appendChild(vEl);
            list.appendChild(row);
          }
          rCard.appendChild(list);
        }
        activePane.appendChild(rCard);
      } else if (profileSubtab === 'plan') {
        const existingPriceCard = activePane.querySelector?.('[data-om-ph-plan-price="true"]');
        const prevExpandedAttr = activePane.getAttribute?.('data-plan-expanded');
        const nextExpandedAttr = profilePlanExpanded ? '1' : '0';
        if (existingPriceCard && prevExpandedAttr === nextExpandedAttr && profilePlanEditorCtrl) {
          syncProfilePlanPriceCard();
        } else {
          destroyProfilePlanEditor();
          while (activePane.firstChild) activePane.removeChild(activePane.firstChild);
          activePane.setAttribute('data-plan-expanded', nextExpandedAttr);
          const planWrap = doc.createElement('div');
          planWrap.setAttribute('data-om-ph-subview', 'plan');
          if (billingCenter) {
            const shortcut = doc.createElement('button');
            shortcut.className = 'ag-ph-btn';
            shortcut.textContent = billingTitle();
            shortcut.onclick = () => { profileSubtab = 'usage-billing'; renderProfileHome(); };
            planWrap.appendChild(shortcut);
          }
          planWrap.appendChild(renderProfilePlanPriceCard(copy, { standalonePlanTab: true }));
          activePane.appendChild(planWrap);
        }
      } else {
        const preservedHeatCard = (renderHeatmapFn && profileHeatmapCtrl)
          ? activePane.querySelector?.('[data-ag-ph-heatmap="true"]')
          : null;
        while (activePane.firstChild) activePane.removeChild(activePane.firstChild);

        const periodGrid = doc.createElement('div');
        periodGrid.className = 'ag-ph-period-grid';
        periodGrid.setAttribute('data-om-ph-period-kpis', 'true');
        const periodSpecs = [
          ['all', copy.profilePeriodAll, periodAll],
          ['today', copy.profilePeriodToday, periodToday],
          ['month', copy.profilePeriodMonth, periodMonth],
          ['year', copy.profilePeriodYear, periodYear]
        ];
        for (const [pk, pLbl, pObj] of periodSpecs) {
          const pc = doc.createElement('div');
          pc.className = 'ag-ph-period-card';
          pc.setAttribute('data-om-period', pk);
          const lEl = doc.createElement('span');
          lEl.className = 'ag-ph-period-lbl';
          lEl.textContent = pLbl;
          const vEl = doc.createElement('span');
          vEl.className = 'ag-ph-period-val';
          vEl.textContent = `${formatCompactCount(pObj.tokens)} tok`;
          const sEl = doc.createElement('span');
          sEl.className = 'ag-ph-period-sub';
          sEl.setAttribute('data-om-period-cost', pk);
          const avgDay = pObj.costUSD / Math.max(1, pObj.activeDays);
          sEl.textContent = isoRtlText(`${formatUsdShort(pObj.costUSD)} · ${copy.profileDailyAvg} ${formatUsdShort(avgDay)}`, lang);
          pc.appendChild(lEl);
          pc.appendChild(vEl);
          pc.appendChild(sEl);
          periodGrid.appendChild(pc);
        }
        activePane.appendChild(periodGrid);

        const heatCard = preservedHeatCard || doc.createElement('div');
        if (!preservedHeatCard) {
          heatCard.className = 'ag-ph-card';
          heatCard.setAttribute('data-ag-ph-heatmap', 'true');
          heatCard.setAttribute('data-heatmap-direction', 'ltr');
        }
        heatCard.setAttribute('data-heatmap-mode', profileHeatmapMode);
        activePane.appendChild(heatCard);

        if (renderHeatmapFn) {
          let hmMount = heatCard.querySelector?.('#ag-ph-hm-mount') || null;
          if (!hmMount) {
            hmMount = doc.createElement('div');
            hmMount.id = 'ag-ph-hm-mount';
            heatCard.appendChild(hmMount);
          }
          try {
            const activeScope = () => activeQuotaScope(ledger);
            const query = {
              scope: profileAccountScope, active: activeScope(), source: profileSourceFilter,
              get: deps.getQuotaLedger || win?.contextMeterAPI?.getQuotaLedger?.bind(win.contextMeterAPI)
            };
            profileMountedHeatmapRange = profileHeatmapRange;
            profileHeatmapCtrl = renderHeatmapFn(hmMount, {
              dailyMap: ledger.allDailyMap,
              dailyInsights: ledger.allDailyMap,
              dailyModelMap: ledger.dailyModelMap,
              modelMetaByKey: ledger.modelMetaByKey,
              cacheOverview: cache,
              summary: ledger.summary,
              firstUseDate: ledger.firstUseDate,
              todayStr: ledger.todayStr
            }, {
              lang,
              theme: profileEl?.getAttribute?.('data-ag-page-theme') || undefined,
              range: profileHeatmapRange,
              selectedDate: profileHeatmapSelectedDate,
              navState: profileHeatmapNavState,
              firstUseDate: ledger.firstUseDate,
              todayStr: ledger.todayStr,
              showPaletteEditor: true,
              createSelect: (selectOpts) => createThemedSelect({ ...selectOpts, surfaceEl: profileEl }),
              onCloseSelect: () => closeThemedSelectMenu({ skipPendingRerender: true }),
              scheduledQuotaSnapshotEnabled: typeof deps.isScheduledQuotaSnapshotEnabled === 'function'
                ? deps.isScheduledQuotaSnapshotEnabled()
                : undefined,
              onOpenQuotaSettings: typeof deps.onOpenQuotaSettings === 'function'
                ? () => {
                  try { closeProfileHome({ viaNativeNav: false }); } catch { }
                  deps.onOpenQuotaSettings();
                }
                : (typeof deps.onOpenSettings === 'function'
                  ? () => {
                    try { closeProfileHome({ viaNativeNav: false }); } catch { }
                    deps.onOpenSettings();
                  }
                  : undefined),
              onSelectDate: (nextDate) => { profileHeatmapSelectedDate = nextDate || null; },
              onNavChange: (nextNav) => {
                if (nextNav && typeof nextNav === 'object') {
                  profileHeatmapNavState = { ...profileHeatmapNavState, ...nextNav };
                }
              },
              onRangeChange: (nextRange) => {
                profileHeatmapRange = nextRange;
                profileMountedHeatmapRange = nextRange;
                profileHeatmapSelectedDate = null;
              }
            });
            const target = profileHeatmapCtrl;
            syncProfileQuota = createProfileQuotaSync({
              query, activeScope, getRevision: () => deps.getQuotaLedgerRevision?.(),
              current: () => !disposed && target && target === profileHeatmapCtrl
                && query.scope === profileAccountScope && query.source === profileSourceFilter,
              apply: (result) => target.setQuotaLedger?.(result)
            });
            syncProfileQuota();
          } catch { }
        } else {
          if (!memo.fallbackHeatModel) {
            memo.fallbackHeatModel = buildLeftToRightHeatmapModel(ledger.allDailyMap, {
              firstUseDate: ledger.firstUseDate,
              todayStr: ledger.todayStr,
              metric: 'tokens',
              maxWeeks: 52,
              minWeeks: 16
            });
          }
          const heatModel = memo.fallbackHeatModel;
          const heatHdr = doc.createElement('div');
          heatHdr.className = 'ag-ph-card-hdr';
          const heatTitle = doc.createElement('div');
          heatTitle.className = 'ag-ph-card-title';
          heatTitle.textContent = copy.profileHeatmapTitle;
          const modeSeg = doc.createElement('div');
          modeSeg.className = 'ag-ph-seg';
          for (const mk of PROFILE_HEATMAP_MODES) {
            const mb = doc.createElement('button');
            mb.type = 'button';
            mb.className = 'ag-ph-seg-btn';
            mb.setAttribute('data-heat-mode', mk);
            mb.setAttribute('aria-pressed', profileHeatmapMode === mk ? 'true' : 'false');
            mb.textContent = copy.profileHeatmapModes[mk];
            mb.addEventListener('click', () => {
              if (profileHeatmapMode === mk) return;
              for (const bNode of Array.from(modeSeg.querySelectorAll('.ag-ph-seg-btn') || [])) {
                bNode.setAttribute('aria-pressed', bNode.getAttribute('data-heat-mode') === mk ? 'true' : 'false');
              }
              profileHeatmapMode = mk;
              renderProfileHome();
            });
            modeSeg.appendChild(mb);
          }
          resolveMagneticGlider()?.(modeSeg, '.ag-ph-seg-btn');
          heatHdr.appendChild(heatTitle);
          heatHdr.appendChild(modeSeg);
          heatCard.appendChild(heatHdr);
          if (profileHeatmapMode === 'daily') {
            const scroll = doc.createElement('div');
            scroll.className = 'ag-ph-heat-scroll';
            const cols = doc.createElement('div');
            cols.className = 'ag-ph-heat-cols';
            for (const col of heatModel.columns) {
              const wCol = doc.createElement('div');
              wCol.className = 'ag-ph-heat-week';
              wCol.setAttribute('data-week-index', String(col.weekIndex));
              wCol.setAttribute('data-week-start', col.startDate);
              for (const day of col.days) {
                const dot = doc.createElement('span');
                dot.className = 'ag-ph-heat-dot';
                dot.setAttribute('data-date', day.date);
                dot.setAttribute('data-level', String(day.level));
                if (day.isFuture) dot.setAttribute('data-future', 'true');
                dot.title = `${day.date} · ${formatCompactCount(day.value)} Tokens`;
                wCol.appendChild(dot);
              }
              cols.appendChild(wCol);
            }
            scroll.appendChild(cols);
            heatCard.appendChild(scroll);
          } else if (profileHeatmapMode === 'weekly') {
            const bars = doc.createElement('div');
            bars.className = 'ag-ph-bar-strip';
            bars.setAttribute('data-weekly-bars', 'true');
            for (const wb of heatModel.weeklyBars) {
              const b = doc.createElement('span');
              b.className = 'ag-ph-bar-item';
              b.setAttribute('data-week-start', wb.startDate);
              b.style.height = `${wb.total > 0 ? Math.max(8, Math.round(wb.ratio * 76)) : 3}px`;
              bars.appendChild(b);
            }
            heatCard.appendChild(bars);
          } else {
            const bars = doc.createElement('div');
            bars.className = 'ag-ph-bar-strip';
            bars.setAttribute('data-cumulative-bars', 'true');
            for (const pt of heatModel.cumulativePoints) {
              const b = doc.createElement('span');
              b.className = 'ag-ph-bar-item';
              b.setAttribute('data-date', pt.date);
              b.style.height = `${Math.max(5, Math.round(pt.ratio * 76))}px`;
              bars.appendChild(b);
            }
            heatCard.appendChild(bars);
          }
        }

        const cacheCard = doc.createElement('div');
        cacheCard.className = 'ag-ph-card';
        cacheCard.setAttribute('data-ag-ph-cache', 'true');
        const cacheTitle = doc.createElement('div');
        cacheTitle.className = 'ag-ph-card-title';
        cacheTitle.textContent = copy.profileCacheTitle;
        cacheCard.appendChild(cacheTitle);

        const totalInputInclCache = Number(cache.totalInput || (Number(cache.totalUncachedInput || 0) + Number(cache.totalCacheWrite || 0) + Number(cache.totalCacheRead || 0)));
        const cacheGrid = doc.createElement('div');
        cacheGrid.className = 'ag-ph-cache-grid';
        const cacheItems = [
          ['globalHit', cache.globalHitPct !== null && cache.globalHitPct !== undefined ? `${cache.globalHitPct}%` : '--', copy.profileCacheGlobalHit],
          ['sessionHit', cache.sessionHitPct !== null && cache.sessionHitPct !== undefined ? `${cache.sessionHitPct}%` : '--', copy.profileCacheSessionHit],
          ['cacheRead', formatCompactCount(cache.totalCacheRead), copy.profileCacheReadTokens],
          ['uncachedInput', formatCompactCount(cache.totalUncachedInput), copy.profileCacheWriteInput],
          ['totalInputWithCache', formatCompactCount(totalInputInclCache), copy.profileCacheTotalInput],
          ['outputTokens', formatCompactCount(ledger.summary.outputTokens || 0), copy.profileCacheOutput],
          ['savedUsd', cache.savedUsdLabel, copy.profileCacheSavedEst]
        ];
        for (const [ck, val, lbl] of cacheItems) {
          const mBox = doc.createElement('div');
          mBox.className = 'ag-ph-cache-metric';
          mBox.setAttribute('data-cache-key', ck);
          const v = doc.createElement('span');
          v.className = 'ag-ph-cache-val';
          v.textContent = val;
          const l = doc.createElement('span');
          l.className = 'ag-ph-cache-lbl';
          l.textContent = lbl;
          mBox.appendChild(v);
          mBox.appendChild(l);
          cacheGrid.appendChild(mBox);
        }
        cacheCard.appendChild(cacheGrid);

        const cacheBar = doc.createElement('div');
        cacheBar.className = 'ag-ph-stack-bar';
        if (cache.cacheSharePct > 0) {
          const cSeg = doc.createElement('span');
          cSeg.style.cssText = `display:block;width:${cache.cacheSharePct}%;height:100%;background:var(--ag-host-accent, var(--primary, #3274f6));`;
          cacheBar.appendChild(cSeg);
        }
        if (cache.uncachedSharePct > 0) {
          const uSeg = doc.createElement('span');
          uSeg.style.cssText = `display:block;width:${cache.uncachedSharePct}%;height:100%;background:rgba(128,128,128,0.35);`;
          cacheBar.appendChild(uSeg);
        }
        cacheCard.appendChild(cacheBar);
        const cacheNote = doc.createElement('div');
        cacheNote.className = 'ag-ph-kv-key';
        cacheNote.textContent = copy.profileCacheNote;
        cacheCard.appendChild(cacheNote);

        if (cache.byModel.length > 0) {
          const modelList = doc.createElement('div');
          modelList.className = 'ag-ph-kv-list';
          modelList.setAttribute('data-om-ph-model-cache', 'true');
          for (const m of cache.byModel) {
            const row = doc.createElement('div');
            row.className = 'ag-ph-kv-row';
            const k = doc.createElement('span');
            k.className = 'ag-ph-kv-key';
            k.textContent = m.model;
            const v = doc.createElement('span');
            v.className = 'ag-ph-kv-val';
            v.textContent = `${m.hitPct !== null ? `${m.hitPct}%` : '--'} · ${formatCompactCount(m.cache)}`;
            row.appendChild(k);
            row.appendChild(v);
            modelList.appendChild(row);
          }
          cacheCard.appendChild(modelList);
          if (cache.byModel.some((m) => m.isUnattributed)) {
            const unattrNote = doc.createElement('div');
            unattrNote.className = 'ag-ph-kv-key';
            unattrNote.setAttribute('data-ag-unattributed-note', '1');
            unattrNote.style.marginTop = '6px';
            unattrNote.textContent = getUnattributedModelNoteText(lang);
            cacheCard.appendChild(unattrNote);
          }
        }
        activePane.appendChild(cacheCard);

        const csiCard = doc.createElement('div');
        csiCard.className = 'ag-ph-card';
        csiCard.setAttribute('data-om-ph-csi-overview', 'true');
        const csiTitle = doc.createElement('div');
        csiTitle.className = 'ag-ph-card-title';
        csiTitle.textContent = copy.profileCsiTitle;
        csiCard.appendChild(csiTitle);

        const csiMeta = doc.createElement('div');
        csiMeta.className = 'ag-ph-kv-list';
        for (const [kTxt, vTxt] of [
          [copy.kpiSessions, String(ledger.summary.sessionCount || 0)],
          [copy.rankProjectsTitle, ledger.topProjects.slice(0, 3).map((p) => p.name).join(' · ') || copy.rankEmpty],
          [copy.rankToolsTitle, ledger.topTools.slice(0, 3).map((tItem) => `${tItem.name} ${tItem.count}`).join(' · ') || copy.rankEmpty]
        ]) {
          const row = doc.createElement('div');
          row.className = 'ag-ph-kv-row';
          const kEl = doc.createElement('span');
          kEl.className = 'ag-ph-kv-key';
          kEl.textContent = kTxt;
          const vEl = doc.createElement('span');
          vEl.className = 'ag-ph-kv-val';
          vEl.textContent = vTxt;
          row.appendChild(kEl);
          row.appendChild(vEl);
          csiMeta.appendChild(row);
        }
        csiCard.appendChild(csiMeta);

        const bar7Title = doc.createElement('div');
        bar7Title.className = 'ag-ph-card-title';
        bar7Title.style.marginTop = '6px';
        bar7Title.textContent = copy.profile7dTitle;
        csiCard.appendChild(bar7Title);
        const bars7 = doc.createElement('div');
        bars7.className = 'ag-ph-7d-bars';
        bars7.setAttribute('data-om-ph-7d-bars', 'true');
        const max7T = Math.max(1, ...ledger.dailySeries7d.map((d) => d.tokens));
        const max7C = Math.max(0.01, ...ledger.dailySeries7d.map((d) => d.costUSD));
        for (const item of ledger.dailySeries7d) {
          const col = doc.createElement('div');
          col.className = 'ag-ph-7d-col';
          col.setAttribute('data-date', item.date);
          const tipText = `${item.date}\n${copy.chart7dTokensLegend} ${formatCompactCount(item.tokens)}\n${copy.chart7dCostLegend} ${formatUsdShort(item.costUSD)}`;
          const pair = doc.createElement('div');
          pair.className = 'ag-ph-7d-pair';
          const bT = doc.createElement('span');
          bT.className = 'ag-ph-7d-tok';
          bT.setAttribute('data-date', item.date);
          bT.setAttribute('data-bar-metric', 'tokens');
          bT.style.height = `${item.tokens > 0 ? Math.max(8, Math.round((item.tokens / max7T) * 76)) : 3}px`;
          setChartHoverDetails(bT, tipText);
          const bC = doc.createElement('span');
          bC.className = 'ag-ph-7d-cost';
          bC.setAttribute('data-date', item.date);
          bC.setAttribute('data-bar-metric', 'cost');
          bC.style.height = `${item.costUSD > 0 ? Math.max(6, Math.round((item.costUSD / max7C) * 76)) : 3}px`;
          setChartHoverDetails(bC, tipText);
          pair.appendChild(bT);
          pair.appendChild(bC);
          const lbl = doc.createElement('span');
          lbl.className = 'ag-ph-kv-key';
          lbl.style.fontSize = '10px';
          lbl.textContent = item.date.slice(5);
          col.appendChild(pair);
          col.appendChild(lbl);
          bars7.appendChild(col);
        }
        csiCard.appendChild(bars7);
        activePane.appendChild(csiCard);

        const insightsCard = doc.createElement('div');
        insightsCard.className = 'ag-ph-card';
        insightsCard.setAttribute('data-ag-ph-insights', 'true');
        const insTitle = doc.createElement('div');
        insTitle.className = 'ag-ph-card-title';
        insTitle.textContent = copy.profileInsightsTitle;
        insightsCard.appendChild(insTitle);

        const kvList = doc.createElement('div');
        kvList.className = 'ag-ph-kv-list';
        const kvRows = [
          [
            copy.profileInsightTopModel,
            metrics.topModel ? `${metrics.topModel.name} · ${metrics.topModel.sharePct}%` : copy.profileUnrecorded
          ],
          [
            copy.profileInsightEffort,
            metrics.effortMix || copy.profileUnrecorded
          ],
          [
            copy.profileInsightCachePerf,
            cache.globalHitPct !== null && cache.globalHitPct !== undefined
              ? `${cache.globalHitPct}% · ${formatCompactCount(cache.totalCacheRead)}`
              : copy.profileUnrecorded
          ],
          [copy.profileInsightSkillsExplored, String(metrics.exploredSkillsCount)],
          [copy.profileInsightSkillsTotal, String(metrics.totalSkillUses)],
          [copy.profileInsightToolsTotal, String(metrics.totalToolCalls)],
          [
            copy.profileInsightSourceSplit,
            metrics.desktopSharePct !== null
              ? `${copy.sourceDesktop} ${metrics.desktopSharePct}% · ${copy.sourceCli} ${metrics.cliSharePct}%`
              : copy.profileUnrecorded
          ],
          [
            copy.profileInsightActiveDays,
            `${metrics.activeDaysCount} ${copy.profileStreakUnit} · ${metrics.sessionCount}`
          ]
        ];
        for (const [k, v] of kvRows) {
          const row = doc.createElement('div');
          row.className = 'ag-ph-kv-row';
          const kEl = doc.createElement('span');
          kEl.className = 'ag-ph-kv-key';
          kEl.textContent = k;
          const vEl = doc.createElement('span');
          vEl.className = 'ag-ph-kv-val';
          vEl.textContent = v;
          row.appendChild(kEl);
          row.appendChild(vEl);
          kvList.appendChild(row);
        }
        insightsCard.appendChild(kvList);
        activePane.appendChild(insightsCard);
      }

      profilePaneSigs[profileSubtab] = targetPaneSig;
      activePane.hidden = false;
      shellState.activeSubtab = profileSubtab;
      if (renderOpts?.resetScroll) {
        try { if (profileEl.scrollTop !== 0) profileEl.scrollTop = 0; } catch { }
      } else if (profileScrollSnap) {
        restoreSurfaceScrollSnapshot(profileEl, profileScrollSnap);
      }
    }

    function syncFullpageActiveAttr() {
      const clNode = doc?.getElementById?.(COMMUNITY_FULLPAGE_ID);
      const communityActive = Boolean(clNode && clNode.isConnected !== false && !clNode.hidden);
      const active = Boolean(pageCtrl.getState().active || profileActive || communityActive);
      const nextVal = active ? 'true' : 'false';
      try {
        const htmlEl = doc?.documentElement;
        if (htmlEl && htmlEl.getAttribute?.('data-om-fullpage-active') !== nextVal) {
          htmlEl.setAttribute?.('data-om-fullpage-active', nextVal);
        }
      } catch { }
      try {
        syncStandaloneTitlebarMask(doc, win, {
          active,
          sidebarContainer: boundSidebarContainer
        });
      } catch { }
      return active;
    }

    function presentFullPage() {
      ensureSidebarInsightsHostStyle(doc);
      const pg = ensureFullPageContainer();
      if (!pg) return;
      captureNativeDialogSnapshotIfNeeded();
      muteOtherSidebarItems();
      if (sidebarBtnEl) {
        sidebarBtnEl.setAttribute('data-active', 'true');
        sidebarBtnEl.setAttribute('aria-current', 'page');
      }
      const wasHidden = pg.hidden;
      if (wasHidden) {
        showUntitledSessions = false;
        try { pg.scrollTop = 0; } catch { }
      }
      pg.hidden = false;
      ensureOverlayHostPosition(pg);
      renderFullPage({ resetScroll: wasHidden, wasHidden });
      syncFullpageActiveAttr();
      deps.onRouteChange?.({ route: 'detailed-context', active: true });
      triggerLedgerRefresh(() => {
        if (!disposed && pageCtrl.getState().active) {
          if (hasOpenFloatingSelect()) pendingFullPageRerender = true;
          else renderFullPage();
        }
      });
    }

    function hideFullPage(opts = {}) {
      cancelSearchInputRaf();
      pendingFullPageRerender = false;
      pendingProfileRerender = false;
      lastFullPageRenderSig = '';
      lastFullPageFastPollSig = '';
      try { fullPageShellState?.sessionCardCache?.clear?.(); } catch { }
      destroyModelSpeedCompare();
      closeArchiveMenu({ skipPendingRerender: true });
      hideHoverTip();
      if (pageEl) {
        pageEl.hidden = true;
      }
      releaseMainHostPositionIfIdle();
      if (sidebarBtnEl) {
        sidebarBtnEl.setAttribute('data-active', 'false');
        sidebarBtnEl.setAttribute('aria-current', 'false');
      }
      if (!profileActive && !opts.viaSwitch) {
        restoreMutedSidebarItems(!opts.viaNativeNav);
        restoreNativeDialogSnapshot({ viaNativeNav: Boolean(opts.viaNativeNav) });
      }
      if (!opts.viaSwitch) {
        syncFullpageActiveAttr();
        deps.onRouteChange?.({ route: profileActive ? 'profile-home' : 'conversation', active: profileActive });
      }
    }

    function resolveProfileOpenAccountScope(detail) {
      const explicit = String(detail?.accountScope || '').trim();
      if (explicit) return explicit;
      if (/avatar|sidebar-menu/i.test(String(detail?.source || ''))) {
        try {
          const info = deps.accountState || safeReadClosureAccounts();
          const list = Array.isArray(info?.accounts) ? info.accounts : [];
          const act = info?.activeAccount || list.find((a) => a && a.isActive) || null;
          const key = String(act?.accountScopeKey || act?.accountId || act?.email || '').trim();
          if (key) return key;
        } catch { }
      }
      return 'all';
    }

    function openProfileHome(detail = null) {
      if (disposed || !doc || !profileEnabled) return { active: false, disabled: !profileEnabled };
      if (!pageCtrl.getState().active && !profileActive) {
        captureNativeDialogSnapshotIfNeeded();
      }
      profileAccountScope = resolveProfileOpenAccountScope(detail);
      const reqSubtabRaw = String(detail?.subtab || '').trim();
      const reqSubtab = reqSubtabRaw === 'plan-settings' ? 'plan' : reqSubtabRaw;
      if (reqSubtab === 'usage-billing' || reqSubtab === 'tokens' || reqSubtab === 'models' || reqSubtab === 'cost' || reqSubtab === 'requests' || reqSubtab === 'cache' || reqSubtab === 'plan') {
        profileSubtab = reqSubtab;
      }
      const section = detail?.section;
      if (section === 'cache') profileSubtab = 'cache';
      if (section === 'plan-price' || section === 'plan') {
        profileSubtab = 'plan';
        if (detail?.expandPlanEditor !== false) profilePlanExpanded = true;
      }
      if (section === 'trend') profileHeatmapRange = 'week';
      if (pageCtrl.getState().active) {
        pageCtrl.closePage({ viaNativeNav: false, viaSwitch: true });
      }
      ensureSidebarInsightsHostStyle(doc);
      const pg = ensureProfilePageContainer();
      if (!pg) return { active: false };
      const wasHidden = pg.hidden || !profileActive;
      profileActive = true;
      muteOtherSidebarItems();
      if (sidebarBtnEl) {
        sidebarBtnEl.setAttribute('data-active', 'false');
        sidebarBtnEl.setAttribute('aria-current', 'false');
      }
      if (wasHidden && !section) {
        try { pg.scrollTop = 0; } catch { }
      }
      pg.hidden = false;
      ensureOverlayHostPosition(pg);
      renderProfileHome({ resetScroll: Boolean(wasHidden && !section), wasHidden });
      if (section === 'trend' || section === 'cache' || section === 'plan-price') {
        const selector = section === 'trend'
          ? '[data-ag-ph-heatmap]'
          : (section === 'cache' ? '[data-ag-ph-cache]' : '[data-om-ph-plan-price="true"]');
        pg.querySelector?.(selector)?.scrollIntoView?.({ block: 'start' });
      }
      if (section === 'plan-price') {
        const focusField = String(detail?.focusField || 'tier').trim();
        const expandPlanEditor = detail?.expandPlanEditor !== false;
        const focusPlanEditor = () => {
          if (disposed || !profileActive) return;
          try {
            if (typeof deps.onFocusPlanEditor === 'function') {
              deps.onFocusPlanEditor({ expandPlanEditor, focusField });
            }
          } catch { }
          try {
            pg.querySelector?.('[data-om-ph-plan-price="true"]')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
          } catch { }
        };
        queueMicrotask(() => setTimeout(focusPlanEditor, 60));
      }
      syncFullpageActiveAttr();
      triggerLedgerRefresh(() => {
        if (!disposed && profileActive && profileEnabled) {
          if (hasOpenFloatingSelect()) pendingProfileRerender = true;
          else renderProfileHome();
        }
      });
      deps.onRouteChange?.({ route: 'profile-home', active: true, detail });
      return { active: true, subtab: profileSubtab, heatmapRange: profileHeatmapRange, accountScope: profileAccountScope };
    }

    function closeProfileHome(opts = {}) {
      billingMount?.destroy();
      billingMount = null;
      destroyProfileCacheRecords();
      destroyProfilePlanEditor();
      pendingProfileRerender = false;
      profileHeatmapSelectedDate = null;
      syncProfileQuota = null;
      lastProfileRenderSig = '';
      closeThemedSelectMenu({ skipPendingRerender: true });
      if (profileHeatmapCtrl) {
        try { profileHeatmapCtrl.destroy?.(); } catch { }
        profileHeatmapCtrl = null;
      }
      resetProfileKeepAliveState();
      if (profileEl) {
        while (profileEl.firstChild) profileEl.removeChild(profileEl.firstChild);
      }
      if (!profileActive) {
        syncFullpageActiveAttr();
        return { active: false };
      }
      profileActive = false;
      if (hoverTipTarget && profileEl?.contains?.(hoverTipTarget)) hideHoverTip();
      if (profileEl) profileEl.hidden = true;
      releaseMainHostPositionIfIdle();
      if (!opts.viaSwitch) {
        restoreMutedSidebarItems(!opts.viaNativeNav);
        if (!pageCtrl.getState().active) {
          restoreNativeDialogSnapshot({ viaNativeNav: Boolean(opts.viaNativeNav) });
        }
        syncFullpageActiveAttr();
        deps.onRouteChange?.({ route: 'conversation', active: false, viaNativeNav: Boolean(opts.viaNativeNav) });
      }
      return { active: false };
    }

    function setProfileHomeEnabled(enabled) {
      const next = Boolean(enabled);
      if (profileEnabled === next && (next || (!profileActive && !profileEl))) {
        return profileEnabled;
      }
      profileEnabled = next;
      if (!profileEnabled) {
        if (profileActive) closeProfileHome({ viaNativeNav: true });
        if (profileHeatmapCtrl) {
          try { profileHeatmapCtrl.destroy?.(); } catch { }
          profileHeatmapCtrl = null;
        }
        resetProfileKeepAliveState();
        if (profileEl) {
          try { profileEl.remove?.(); } catch { }
          profileEl = null;
        }
      }
      if (pageCtrl.getState().active) {
        renderFullPage();
      }
      return profileEnabled;
    }

    function getProfileHomeEnabled() {
      return profileEnabled;
    }

    function openContextDetails(ctx = null) {
      if (disposed) return { active: false };
      if (!pageCtrl.getState().active && !profileActive) {
        captureNativeDialogSnapshotIfNeeded();
      }
      if (profileActive) closeProfileHome({ viaSwitch: true });
      return pageCtrl.openPage(ctx || (typeof deps.getConversationSnapshot === 'function' ? deps.getConversationSnapshot() : null));
    }

    function closeContextDetails(opts = {}) {
      return pageCtrl.closePage(opts);
    }

    const onOpenProfileHomeEvent = (ev) => {
      if (disposed) return;
      openProfileHome(ev?.detail || null);
    };

    const onPlanMaterialChangeEvent = () => {
      if (disposed || !profileActive) return;
      try { syncProfilePlanPriceCard(); } catch { }
    };

    const onOpenContextDetailsEvent = (ev) => {
      if (disposed) return;
      if (ev?.detail?.__alreadyHandledByBridge) return;
      openContextDetails(ev?.detail || null);
    };

    function registerGlobalViewsBridge() {
      if (!win) return;
      win.__agContextMeterViews = {
        openProfileHome,
        closeProfileHome,
        syncProfilePlanPriceCard,
        setProfileHomeEnabled,
        getProfileHomeEnabled,
        openContextDetails,
        closeContextDetails,
        computeMainContentRect: () => computeMainContentRect(doc, win, boundSidebarContainer)
      };
    }

    function isSidebarAccountOverlayEvent(ev, target) {
      const checkNode = (n) => {
        if (!n) return false;
        const id = String(n.id || '');
        if (id === 'ag-sidebar-account-host' || id === 'ag-sidebar-account-popover-host' || id === 'host-account-pill') return true;
        if (n.getAttribute?.('data-ag-sidebar-account') === 'true' || n.getAttribute?.('data-ag-sidebar-account-popover') === 'true') return true;
        if (n.getAttribute?.('data-testid') === 'sidebar-account-button') return true;
        return Boolean(typeof n.closest === 'function' && n.closest('#ag-sidebar-account-host, #ag-sidebar-account-popover-host, #host-account-pill, [data-testid="sidebar-account-button"], [data-ag-sidebar-account="true"], [data-ag-sidebar-account-popover="true"]'));
      };
      if (checkNode(target)) return true;
      const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : [];
      for (const node of path) {
        if (checkNode(node)) return true;
      }
      return false;
    }

    function isSidebarInteractiveNavOrSessionTarget(target, ev) {
      if (!target) return false;
      if (isSidebarAccountOverlayEvent(ev, target)) return false;
      if (target === sidebarBtnEl || sidebarBtnEl?.contains?.(target)) return false;
      if (pageEl?.contains?.(target) || profileEl?.contains?.(target)) return false;
      if (archiveMenuEl && (archiveMenuEl === target || archiveMenuEl.contains?.(target))) return false;
      if (themedSelectMenuEl && (themedSelectMenuEl === target || themedSelectMenuEl.contains?.(target))) return false;
      const tagLower = String(target.tagName || '').toLowerCase();
      if (tagLower === 'input' || tagLower === 'textarea' || target.isContentEditable) return false;
      const closest = typeof target.closest === 'function' ? (sel) => target.closest(sel) : () => null;
      if (closest('input, textarea, [contenteditable="true"]')) return false;

      const toggleBtn = closest('button, [role="button"]');
      if (toggleBtn) {
        const toggleTid = String(toggleBtn.getAttribute?.('data-testid') || '').toLowerCase();
        const toggleLabel = String(toggleBtn.getAttribute?.('aria-label') || toggleBtn.getAttribute?.('title') || toggleBtn.textContent || '').trim();
        if (toggleTid === 'sidebar-toggle' || /^(切换侧边栏|切换侧面板|切换概览面板|toggle sidebar|collapse sidebar|expand sidebar)$/i.test(toggleLabel)) return false;
      }

      const sessionNode = closest('[data-session-id], [data-cascade-id], a[href*="/c/"]');
      if (sessionNode && !pageEl?.contains?.(sessionNode) && !profileEl?.contains?.(sessionNode) && !isSidebarAccountOverlayEvent(ev, sessionNode)) {
        return true;
      }

      const projectSection = closest('[data-sidebar-section-drop-id]');
      if (projectSection && !pageEl?.contains?.(projectSection) && !profileEl?.contains?.(projectSection)) {
        const projectHdr = closest('[data-project-label]');
        if (projectHdr) return false;
        const rowNode = closest('button, a, [role="button"], [role="listitem"], [role="treeitem"], [role="option"], [tabindex], .left-nav-item, .cursor-pointer');
        if (rowNode && rowNode !== projectSection && rowNode !== boundSidebarContainer) {
          return true;
        }
      }

      const sidebarRoot = boundSidebarContainer || closest('aside, [data-testid*="sidebar"], .bg-sidebar');
      if (sidebarRoot && (sidebarRoot === target || sidebarRoot.contains?.(target))) {
        const hit = closest('button, a, [role="button"], [role="listitem"], [role="treeitem"], [role="option"], .left-nav-item, .cursor-pointer');
        if (hit && hit !== sidebarRoot && hit !== boundSidebarContainer && hit !== sidebarBtnEl && !sidebarBtnEl?.contains?.(hit) && !isSidebarAccountOverlayEvent(ev, hit)) {
          return true;
        }
      }

      const hitBtn = closest('button, a, [role="button"]');
      if (hitBtn && hitBtn !== boundSidebarContainer && hitBtn !== sidebarBtnEl && !sidebarBtnEl?.contains?.(hitBtn) && !isSidebarAccountOverlayEvent(ev, hitBtn)) {
        const tid = String(hitBtn.getAttribute?.('data-testid') || '').toLowerCase();
        const lbl = String(hitBtn.textContent || hitBtn.getAttribute?.('aria-label') || '').trim();
        if (
          tid.includes('settings')
          || tid === 'new-conversation-button'
          || tid === 'automations-button'
          || tid === 'plugins-button'
          || /^(settings|设置|設定|new conversation|new chat|新建会话|automations?|自动化|customizations|自定义扩展)$/i.test(lbl)
        ) {
          return true;
        }
      }
      return false;
    }

    const onSidebarNativeClick = (ev) => {
      if (disposed || (!pageCtrl.getState().active && !profileActive)) return;
      if (!isSidebarInteractiveNavOrSessionTarget(ev?.target, ev)) return;
      if (pageCtrl.getState().active) pageCtrl.closePage({ viaNativeNav: true });
      if (profileActive) closeProfileHome({ viaNativeNav: true });
    };

    const onSidebarLayoutToggle = (ev) => {
      if (disposed) return;
      const target = ev?.target;
      const hit = typeof target?.closest === 'function' ? target.closest('button, [role="button"]') : target;
      const tid = String(hit?.getAttribute?.('data-testid') || '').toLowerCase();
      const label = String(hit?.getAttribute?.('aria-label') || hit?.getAttribute?.('title') || hit?.textContent || '').trim();
      if (tid !== 'sidebar-toggle' && !/^(切换侧边栏|切换侧面板|切换概览面板|toggle sidebar|collapse sidebar|expand sidebar)$/i.test(label)) return;
      if (isDocumentHidden()) {
        clearSidebarToggleTimers();
        pendingHiddenSync = true;
        pendingHiddenTasks.layout = true;
        return;
      }
      repositionActiveFullPages();
      clearSidebarToggleTimers();
      for (const delay of [60, 180, 360, 700]) {
        try {
          const timerId = win?.setTimeout?.(repositionActiveFullPages, delay);
          if (timerId != null) sidebarToggleTimers.push(timerId);
        } catch { }
      }
    };

    let sashDragListenersBound = false;

    const bindSashDragListeners = () => {
      if (sashDragListenersBound) return;
      sashDragListenersBound = true;
      win?.addEventListener?.('pointermove', onSashPointerMove, true);
      win?.addEventListener?.('pointerup', onSashPointerEnd, true);
      win?.addEventListener?.('pointercancel', onSashPointerEnd, true);
      win?.addEventListener?.('blur', onSashPointerEnd);
    };

    const unbindSashDragListeners = () => {
      if (!sashDragListenersBound) return;
      sashDragListenersBound = false;
      win?.removeEventListener?.('pointermove', onSashPointerMove, true);
      win?.removeEventListener?.('pointerup', onSashPointerEnd, true);
      win?.removeEventListener?.('pointercancel', onSashPointerEnd, true);
      win?.removeEventListener?.('blur', onSashPointerEnd);
    };

    const onSashPointerDown = (ev) => {
      if (disposed || (!pageCtrl.getState().active && !profileActive)) return;
      const t = ev?.target;
      if (typeof t?.closest === 'function' && t.closest('[data-testid="sidebar-sash"], [data-sash-handle], [data-split-sash]')) {
        sashDragging = true;
        bindSashDragListeners();
      }
    };

    const onSashPointerMove = (ev) => {
      if (disposed || !sashDragging) return;
      if (ev && ev.isTrusted !== false && ev.pointerType === 'mouse' && ev.buttons === 0) {
        onSashPointerEnd();
        return;
      }
      if (typeof win?.requestAnimationFrame !== 'function') {
        repositionActiveFullPages();
        return;
      }
      if (sashRafId) return;
      sashRafId = win.requestAnimationFrame(() => {
        sashRafId = 0;
        if (disposed || !sashDragging) return;
        repositionActiveFullPages();
      });
    };

    const onSashPointerEnd = () => {
      unbindSashDragListeners();
      if (!sashDragging) return;
      sashDragging = false;
      if (sashRafId) {
        try { win?.cancelAnimationFrame?.(sashRafId); } catch { }
        sashRafId = 0;
      }
      if (!disposed) repositionActiveFullPages();
    };

    const onSidebarInsightsBtnClick = (ev) => {
      if (disposed) return;
      const owner = sidebarBtnEl?.getAttribute?.('data-ag-si-owner') || '';
      if (owner && owner !== controllerInstanceId) return;
      if (ev && handledClickEvents) {
        if (handledClickEvents.has(ev)) return;
        handledClickEvents.add(ev);
      }
      ev?.stopImmediatePropagation?.();
      ev?.stopPropagation?.();
      ev?.preventDefault?.();
      const cur = pageCtrl.getState();
      if (cur.active || profileActive) {
        if (cur.active) pageCtrl.closePage({ viaNativeNav: false });
        if (profileActive) closeProfileHome({ viaNativeNav: false });
      } else {
        openContextDetails();
      }
    };

    function bindSidebarInsightsBtnOwnership(btn) {
      if (!btn) return;
      if (boundClickBtnEl && boundClickBtnEl !== btn) {
        try { boundClickBtnEl.removeEventListener?.('click', onSidebarInsightsBtnClick, true); } catch { }
        boundClickBtnEl = null;
      }
      const prevOwner = btn.getAttribute?.('data-ag-si-owner') || '';
      if (prevOwner !== controllerInstanceId || boundClickBtnEl !== btn) {
        btn.setAttribute?.('data-ag-si-owner', controllerInstanceId);
        btn.setAttribute?.('data-ag-si-bound-epoch', controllerInstanceId);
        try { btn.removeEventListener?.('click', onSidebarInsightsBtnClick, true); } catch { }
        btn.addEventListener?.('click', onSidebarInsightsBtnClick, true);
        boundClickBtnEl = btn;
      }
    }

    const onDocGlobalClick = (ev) => {
      if (disposed) return;
      const target = ev?.target;
      if (
        adoptedExistingBtn
        && sidebarBtnEl
        && sidebarBtnEl.isConnected !== false
        && sidebarBtnEl.getAttribute?.('data-ag-si-owner') === controllerInstanceId
        && (target === sidebarBtnEl || sidebarBtnEl.contains?.(target))
      ) {
        onSidebarInsightsBtnClick(ev);
        return;
      }
      if (!pageCtrl.getState().active && !profileActive) return;
      if (ignoreNextDocClick) {
        ignoreNextDocClick = false;
        return;
      }
      if (!isSidebarInteractiveNavOrSessionTarget(ev?.target, ev)) return;
      if (pageCtrl.getState().active) pageCtrl.closePage({ viaNativeNav: true });
      if (profileActive) closeProfileHome({ viaNativeNav: true });
    };

    const isVisibleSubOverlay = (el) => {
      if (!el || el.nodeType !== 1 || el.hidden === true || el.isConnected === false) return false;
      if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
      if (el.getAttribute?.('aria-hidden') === 'true') return false;
      return true;
    };

    const closeTopmostActiveSubOverlay = (activeRoot) => {
      if (themedSelectMenuEl && themedSelectMenuEl.isConnected !== false) {
        closeThemedSelectMenu({ restoreFocus: true });
        return true;
      }
      if (archiveMenuEl && archiveMenuEl.isConnected !== false) {
        closeArchiveMenu({ restoreFocus: true });
        return true;
      }
      if (modelSpeedCompareCtrl?.hasOpenPopover?.()) {
        try { modelSpeedCompareCtrl.closeActivePopover?.({ restoreFocus: true }); } catch { }
        return true;
      }
      if (
        pageCtrl.getState().active
        && fullPageShellState?.customSeg
        && isVisibleSubOverlay(fullPageShellState.customSeg)
      ) {
        fullPageShellState.customSeg.hidden = true;
        fullPageShellState.dateChip?.setAttribute?.('aria-expanded', 'false');
        try { fullPageShellState.dateChip?.focus?.(); } catch { }
        return true;
      }
      const subOverlaySelector = [
        '[role="dialog"]',
        '[aria-modal="true"]',
        '[role="menu"]',
        '[role="listbox"]',
        '.ag-ci-date-popover',
        '[data-ag-ci-custom-range="true"]',
        '.om-hm-palette-editor',
        '[data-om-hm-palette-editor="true"]',
        '.ag-orch-detail-drawer',
        '[data-ag-popover-open="true"]',
        '[data-ag-dropdown-open="true"]',
        '[data-ag-modal-open="true"]'
      ].join(', ');
      const candidates = [];
      if (activeRoot && typeof activeRoot.querySelectorAll === 'function') {
        try {
          for (const node of Array.from(activeRoot.querySelectorAll(subOverlaySelector) || [])) {
            if (node !== activeRoot && isVisibleSubOverlay(node)) candidates.push(node);
          }
        } catch { }
      }
      if (doc?.body && typeof doc.body.querySelectorAll === 'function') {
        try {
          const portalSelector = '#ag-themed-select-menu, #ag-ci-archive-menu, [data-spd-popover], [data-ag-insights-submodal="true"], [data-ag-profile-submodal="true"]';
          for (const node of Array.from(doc.body.querySelectorAll(portalSelector) || [])) {
            if (isVisibleSubOverlay(node) && !candidates.includes(node)) candidates.push(node);
          }
        } catch { }
      }
      if (!candidates.length) return false;
      const topOverlay = candidates[candidates.length - 1];
      const closeBtn = topOverlay.querySelector?.('[data-close], [data-ag-close], [data-om-hm-palette-close], [data-modal-close], button[aria-label="Close"], button[aria-label="关闭"]');
      if (closeBtn && typeof closeBtn.click === 'function') {
        try { closeBtn.click(); } catch { }
      }
      if (isVisibleSubOverlay(topOverlay)) {
        topOverlay.hidden = true;
        try {
          if (topOverlay.getAttribute?.('data-ag-popover-open') === 'true') topOverlay.removeAttribute('data-ag-popover-open');
          if (topOverlay.getAttribute?.('data-ag-dropdown-open') === 'true') topOverlay.removeAttribute('data-ag-dropdown-open');
          if (topOverlay.getAttribute?.('data-ag-modal-open') === 'true') topOverlay.removeAttribute('data-ag-modal-open');
        } catch { }
      }
      return true;
    };

    const onKeyDown = (ev) => {
      if (disposed || !ev || ev.isComposing || ev.keyCode === 229) return;
      if (ev.key !== 'Escape') return;
      if (ev.defaultPrevented) return;
      const pageOpen = pageCtrl.getState().active;
      if (!pageOpen && !profileActive) return;
      const activeRoot = pageOpen ? pageEl : profileEl;
      if (closeTopmostActiveSubOverlay(activeRoot)) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        return;
      }
      if (pageOpen) pageCtrl.closePage({ viaNativeNav: false });
      else if (profileActive) closeProfileHome({ viaNativeNav: false });
    };

    const onHostThemePaletteChange = (ev) => {
      if (disposed) return;
      const hasActiveView = Boolean((pageCtrl.getState().active && pageEl) || (profileActive && profileEl));
      if (isDocumentHidden()) {
        pendingHiddenSync = true;
        pendingHiddenTasks.theme = true;
        return;
      }
      lastPageThemeObsSig = '';
      lastSyncMountThemeSig = '';
      lastResolvedThemeCache.ts = 0;
      lastBtnSafetyCache.ts = 0;
      if (!hasActiveView) {
        return;
      }
      const detailLight = typeof ev?.detail?.isLight === 'boolean' ? ev.detail.isLight : null;
      const light = detailLight !== null ? detailLight : resolvePageLightTheme();
      if (sidebarBtnEl) syncSidebarBtnThemeSafety(sidebarBtnEl, light);
      if (pageCtrl.getState().active && pageEl) syncPageThemeAttribute(pageEl, light);
      if (profileActive && profileEl) syncPageThemeAttribute(profileEl, light);
      onWindowResize();
    };

    const onWindowResize = () => {
      if (disposed) return;
      layoutResizeEpoch += 1;
      if (lastAnchor?.referenceBtn) {
        lastAnchor.referenceBtn.__agNavSizeEpoch = layoutResizeEpoch;
      }
      invalidateHoverTipGeomCache();
      if (isDocumentHidden()) {
        pendingHiddenSync = true;
        pendingHiddenTasks.layout = true;
        return;
      }
      if (pendingHiddenSync) {
        scheduleHiddenResumeFlush();
      }
      if (pageCtrl.getState().active && pageEl) {
        try { ensureOverlayHostPosition(pageEl); } catch { }
      }
      if (profileActive && profileEl) {
        try { ensureOverlayHostPosition(profileEl); } catch { }
      }
      try {
        const clNode = doc?.getElementById?.(COMMUNITY_FULLPAGE_ID);
        if (pageCtrl.getState().active || profileActive || (clNode && clNode.isConnected !== false && !clNode.hidden)) {
          syncStandaloneTitlebarMask(doc, win, { active: true, sidebarContainer: boundSidebarContainer });
        }
      } catch { }
    };

    function flushHiddenSync() {
      hiddenResumeRafId = 0;
      if (disposed || isDocumentHidden() || !pendingHiddenSync) return;
      const pageReady = !pendingHiddenTasks.fullPage || !pageCtrl.getState().active || !pageEl || !isSurfaceHiddenOrZeroRect(pageEl);
      const profileReady = !pendingHiddenTasks.profile || !profileActive || !profileEl || !isSurfaceHiddenOrZeroRect(profileEl);
      const tasks = {
        mount: pendingHiddenTasks.mount,
        layout: pendingHiddenTasks.layout,
        theme: pendingHiddenTasks.theme,
        fullPage: Boolean(pendingHiddenTasks.fullPage && pageReady),
        profile: Boolean(pendingHiddenTasks.profile && profileReady)
      };
      pendingHiddenTasks = {
        mount: false,
        layout: false,
        theme: false,
        fullPage: Boolean(pendingHiddenTasks.fullPage && !pageReady),
        profile: Boolean(pendingHiddenTasks.profile && !profileReady)
      };
      pendingHiddenSync = Boolean(pendingHiddenTasks.fullPage || pendingHiddenTasks.profile);
      if (!tasks.mount && !tasks.layout && !tasks.theme && !tasks.fullPage && !tasks.profile) return;
      if (tasks.theme) {
        lastPageThemeObsSig = '';
        lastSyncMountThemeSig = '';
        lastResolvedThemeCache.ts = 0;
        lastBtnSafetyCache.ts = 0;
        lastFullPageFastPollSig = '';
        lastProfileFastPollSig = '';
      }
      const pageWasActive = pageCtrl.getState().active;
      if (tasks.mount || tasks.theme) {
        syncMount();
      }
      if (tasks.theme) {
        const light = resolvePageLightTheme();
        if (sidebarBtnEl) syncSidebarBtnThemeSafety(sidebarBtnEl, light);
        for (const pg of [pageEl, profileEl]) {
          if (!pg) continue;
          syncPageThemeAttribute(pg, light);
          try { ensureOverlayHostPosition(pg); } catch { }
        }
        if (pageWasActive && pageEl && !isSurfaceHiddenOrZeroRect(pageEl)) renderFullPage();
        if (profileActive && profileEnabled && profileEl && !isSurfaceHiddenOrZeroRect(profileEl)) renderProfileHome();
      }
      if (tasks.fullPage && pageWasActive && !(tasks.mount || tasks.theme)) {
        if (hasOpenFloatingSelect()) pendingFullPageRerender = true;
        else renderFullPage();
      } else if (tasks.layout && pageCtrl.getState().active && pageEl && !tasks.theme) {
        try { ensureOverlayHostPosition(pageEl); } catch { }
      }
      if (tasks.profile && profileActive && profileEnabled && !(tasks.mount || tasks.theme)) {
        if (hasOpenFloatingSelect()) pendingProfileRerender = true;
        else renderProfileHome();
      } else if (tasks.layout && profileActive && profileEl && !tasks.theme) {
        try { ensureOverlayHostPosition(profileEl); } catch { }
      }
    }

    function scheduleHiddenResumeFlush() {
      if (disposed || isDocumentHidden() || !pendingHiddenSync || hiddenResumeRafId) return;
      if (typeof win?.requestAnimationFrame === 'function') {
        hiddenResumeRafId = win.requestAnimationFrame(flushHiddenSync);
      } else {
        flushHiddenSync();
      }
    }

    const onWindowFocus = () => {
      if (disposed || isDocumentHidden() || !pendingHiddenSync) return;
      scheduleHiddenResumeFlush();
    };

    const onDocumentVisibilityChange = () => {
      if (disposed) return;
      if (isDocumentHidden()) {
        cancelHiddenResumeRaf();
        cancelSidebarHostMutationRaf();
        clearSidebarRepositionTimer();
        clearSidebarToggleTimers();
        if (searchInputRafId && pendingSearchInputValue !== null) {
          const val = pendingSearchInputValue;
          cancelSearchInputRaf();
          pendingHiddenSync = true;
          pendingHiddenTasks.fullPage = true;
          pageCtrl.setFilters({ searchQuery: val });
        }
        return;
      }
      scheduleHiddenResumeFlush();
    };

    const onHeatThresholdChangeEvent = (ev) => {
      if (disposed) return;
      const { validThresholdConfig } = resolveClassicHeatScaleFns(win, deps);
      if (ev?.detail === undefined) {
        latestHeatThresholdConfig = null;
      } else {
        const nextCfg = normalizeThresholdEventConfig(ev.detail, validThresholdConfig);
        if (!nextCfg) return;
        latestHeatThresholdConfig = nextCfg;
      }
      if (!pageCtrl.getState().active) return;
      if ((pageCtrl.getState().heatmapMetric || 'tokens') !== 'tokens') return;
      if (hasOpenFloatingSelect()) {
        pendingFullPageRerender = true;
        return;
      }
      pageScrollMemory = pageEl?.scrollTop || 0;
      renderFullPage();
    };

    let globalListenersBound = false;
    function bindGlobalListeners() {
      if (globalListenersBound) return;
      globalListenersBound = true;
      doc?.addEventListener?.('visibilitychange', onDocumentVisibilityChange);
      doc?.addEventListener?.('click', onSidebarLayoutToggle, true);
      doc?.addEventListener?.('click', onDocGlobalClick, true);
      doc?.addEventListener?.('keydown', onKeyDown);
      doc?.addEventListener?.('pointerdown', onSashPointerDown, true);
      win?.addEventListener?.('resize', onWindowResize);
      win?.addEventListener?.('focus', onWindowFocus);
      win?.addEventListener?.('ag-open-profile-home', onOpenProfileHomeEvent);
      win?.addEventListener?.('ag-host-theme-palette-change', onHostThemePaletteChange);
      win?.addEventListener?.('ag-open-context-details', onOpenContextDetailsEvent);
      win?.addEventListener?.('ag-plan-material-change', onPlanMaterialChangeEvent);
      win?.addEventListener?.('ag-heatmap-threshold-change', onHeatThresholdChangeEvent);
      registerGlobalViewsBridge();
    }

    bindGlobalListeners();

    function collectAllSidebarInsightsButtons() {
      const nodes = [];
      const seen = new Set();
      const pushUnique = (n) => {
        if (!n || seen.has(n)) return;
        seen.add(n);
        nodes.push(n);
      };
      try {
        if (typeof doc?.querySelectorAll === 'function') {
          for (const n of Array.from(doc.querySelectorAll(`#${SIDEBAR_INSIGHTS_BTN_ID}, [id="${SIDEBAR_INSIGHTS_BTN_ID}"], [data-ag-sidebar-insights="true"]`) || [])) {
            pushUnique(n);
          }
        }
      } catch { }
      try {
        const byId = doc?.getElementById?.(SIDEBAR_INSIGHTS_BTN_ID);
        if (byId) pushUnique(byId);
      } catch { }
      return nodes;
    }

    function removeDuplicateSidebarInsightsNode(btn, row) {
      if (btn) {
        try { btn.id = ''; } catch { }
        try { btn.removeAttribute?.('id'); } catch { }
        try { btn.removeAttribute?.('data-ag-sidebar-insights'); } catch { }
        try {
          if (typeof btn.remove === 'function') btn.remove();
          else if (btn.parentElement && typeof btn.parentElement.removeChild === 'function') btn.parentElement.removeChild(btn);
        } catch { }
      }
      if (row) {
        try { row.removeAttribute?.('data-ag-sidebar-insights-row'); } catch { }
        if (!row.children || row.children.length === 0) {
          try {
            if (typeof row.remove === 'function') row.remove();
            else if (row.parentElement && typeof row.parentElement.removeChild === 'function') row.parentElement.removeChild(row);
          } catch { }
        }
      }
    }

    function dedupeSidebarInsightsNodes(keepBtn = null, keepRow = null) {
      const allBtns = collectAllSidebarInsightsButtons();
      for (const n of allBtns) {
        if (n === keepBtn) continue;
        const parent = n.parentElement;
        const rowWrap = parent && parent !== keepRow && parent.getAttribute?.('data-ag-sidebar-insights-row') === 'true' ? parent : null;
        removeDuplicateSidebarInsightsNode(n, rowWrap);
      }
      try {
        if (typeof doc?.querySelectorAll === 'function') {
          for (const row of Array.from(doc.querySelectorAll('[data-ag-sidebar-insights-row="true"]') || [])) {
            if (row === keepRow) continue;
            if (!keepBtn || !row.contains?.(keepBtn)) {
              try { row.remove?.(); } catch { }
            }
          }
        }
      } catch { }
    }

    let lastSyncMountThemeSig = '';
    let sidebarNavEntryHidden = false;
    function setSidebarNavEntryHidden(hidden) {
      const next = Boolean(hidden);
      sidebarNavEntryHidden = next;
      if (next) {
        if (pageCtrl.getState().active) {
          try { pageCtrl.closePage({ viaNativeNav: true }); } catch { }
        }
        if (boundClickBtnEl) {
          try { boundClickBtnEl.removeEventListener?.('click', onSidebarInsightsBtnClick, true); } catch { }
          boundClickBtnEl = null;
        }
        adoptedExistingBtn = false;
        dedupeSidebarInsightsNodes(null, null);
        if (sidebarRowEl && sidebarRowEl.isConnected) {
          try { sidebarRowEl.remove(); } catch { }
        }
        if (sidebarBtnEl && sidebarBtnEl.isConnected) {
          try { sidebarBtnEl.remove(); } catch { }
        }
        sidebarRowEl = null;
        sidebarBtnEl = null;
        disconnectSidebarBootOrDetachObserver();
        disconnectSidebarParentDetachObserver();
        return true;
      }
      return syncMount();
    }

    function syncMount(nextLang) {
      if (disposed || !doc) return false;
      if (isSupersededInsightsInstance()) { destroy(); return false; }
      syncMountExecCount += 1;
      const resolvedNextLang = nextLang ? resolveLang(nextLang) : lang;
      const langChanged = resolvedNextLang !== lang;
      if (nextLang) {
        lang = resolvedNextLang;
        if (langChanged || pageCtrl.getState().lang !== resolvedNextLang) {
          pageCtrl.setFilters({ lang });
        }
      }
      if (isDocumentHidden()) {
        pendingHiddenSync = true;
        pendingHiddenTasks.mount = true;
        if (langChanged) { pendingHiddenTasks.fullPage = true; pendingHiddenTasks.profile = true; }
        return false;
      }
      registerGlobalViewsBridge();
      if (sidebarNavEntryHidden) {
        try {
          if (!boundSidebarContainer || !boundSidebarContainer.isConnected) {
            const anchorInfo = findSidebarNavAnchor(doc);
            if (anchorInfo?.container) bindSidebarContainerClick(anchorInfo.container);
          }
        } catch { }
        dedupeSidebarInsightsNodes(null, null);
        if (sidebarRowEl && sidebarRowEl.isConnected) {
          try { sidebarRowEl.remove(); } catch { }
        }
        if (sidebarBtnEl && sidebarBtnEl.isConnected) {
          try { sidebarBtnEl.remove(); } catch { }
        }
        sidebarRowEl = null;
        sidebarBtnEl = null;
        disconnectSidebarBootOrDetachObserver();
        disconnectSidebarParentDetachObserver();
        if (langChanged) {
          if (hasOpenFloatingSelect()) closeThemedSelectMenu({ skipPendingRerender: true });
          if (pageCtrl.getState().active) renderFullPage();
          if (profileActive) renderProfileHome();
        } else if (profileActive && !hasOpenFloatingSelect()) syncProfileQuota?.();
        return false;
      }
      const themeSigNow = `${doc.body?.className || ''}|${doc.documentElement?.className || ''}|${doc.documentElement?.getAttribute?.('data-theme') || ''}`;
      const hasStaleInlineThemeVar = Boolean(
        sidebarBtnEl?.style?.getPropertyValue?.('--ag-si-active-color')
        || sidebarBtnEl?.style?.getPropertyValue?.('--ag-si-active-bg')
      );
      const sidebarCheckRoot = (boundSidebarContainer && boundSidebarContainer.isConnected)
        ? boundSidebarContainer
        : (lastAnchor?.parent?.isConnected ? lastAnchor.parent : null);
      let mountedBtnCountInScope = 0;
      if (sidebarCheckRoot) {
        walkHostSkippingOverlays(sidebarCheckRoot, (n) => {
          if (
            n.id === SIDEBAR_INSIGHTS_BTN_ID
            || n.getAttribute?.('id') === SIDEBAR_INSIGHTS_BTN_ID
            || n.getAttribute?.('data-ag-sidebar-insights') === 'true'
          ) {
            mountedBtnCountInScope += 1;
          }
        });
      }
      const currentPluginsBtn = doc.querySelector?.('[data-testid="plugins-button"]') || null;
      const trappedInConversationRow = Boolean(
        sidebarBtnEl?.closest?.('[data-testid="conversation-row-sidebar"], [data-cascade-id], [data-session-id], [data-sidebar-section-drop-id], [data-sidebar-row-id]')
      );
      const anchorStaleForPlugins = Boolean(
        currentPluginsBtn
        && (
          lastAnchor?.anchorKind !== 'after-customizations'
          || !lastAnchor?.parent?.contains?.(currentPluginsBtn)
        )
      );
      const fastStableMount = Boolean(
        !langChanged
        && themeSigNow === lastSyncMountThemeSig
        && !hasStaleInlineThemeVar
        && !trappedInConversationRow
        && !anchorStaleForPlugins
        && sidebarBtnEl
        && sidebarBtnEl.isConnected
        && lastAnchor?.parent?.isConnected
        && lastAnchor.parent.contains?.(sidebarBtnEl)
        && (!boundSidebarContainer || (boundSidebarContainer.isConnected && boundSidebarContainer.contains?.(sidebarBtnEl)))
        && mountedBtnCountInScope === 1
      );
      if (fastStableMount) {
        ensureSidebarHostObserver();
        ensureSidebarBootOrDetachObserver();
        if (pageCtrl.getState().active) {
          if (hasOpenFloatingSelect()) pendingFullPageRerender = true;
          else renderFullPage();
        }
        if (profileActive) {
          if (hasOpenFloatingSelect()) pendingProfileRerender = true;
          else renderProfileHome();
        }
        return true;
      }
      const existingGlobalBtns = collectAllSidebarInsightsButtons();
      if (existingGlobalBtns.length > 1) {
        const preferredKeepBtn = (sidebarBtnEl && sidebarBtnEl.isConnected)
          ? sidebarBtnEl
          : (existingGlobalBtns.find((b) => b && b.isConnected !== false) || null);
        const preferredKeepRow = (sidebarRowEl && sidebarRowEl.isConnected)
          ? sidebarRowEl
          : (preferredKeepBtn?.closest?.('[data-ag-sidebar-insights-row="true"]') || null);
        dedupeSidebarInsightsNodes(preferredKeepBtn, preferredKeepRow);
      }
      const prevAnchorKind = lastAnchor?.anchorKind || '';
      lastSyncMountThemeSig = themeSigNow;
      const anchor = findSidebarInsightsAnchor(doc);
      if (!anchor || !anchor.parent) {
        if (boundSidebarContainer && boundSidebarContainer.isConnected === false) {
          try { boundSidebarContainer.removeEventListener?.('click', onSidebarNativeClick, true); } catch { }
          boundSidebarContainer = null;
          disconnectSidebarHostObserver();
        }
        ensureSidebarBootOrDetachObserver();
        if (langChanged) {
          if (hasOpenFloatingSelect()) closeThemedSelectMenu({ skipPendingRerender: true });
          if (pageCtrl.getState().active) renderFullPage();
          if (profileActive) renderProfileHome();
        } else if (profileActive && !hasOpenFloatingSelect()) syncProfileQuota?.();
        return false;
      }
      lastAnchor = anchor;
      ensureSidebarInsightsHostStyle(doc);
      bindGlobalListeners();

      if (anchor.sidebarContainer && anchor.sidebarContainer !== boundSidebarContainer) {
        if (boundSidebarContainer) {
          boundSidebarContainer.removeEventListener?.('click', onSidebarNativeClick, true);
        }
        boundSidebarContainer = anchor.sidebarContainer;
        boundSidebarContainer.addEventListener?.('click', onSidebarNativeClick, true);
      }
      ensureSidebarHostObserver();
      ensureLayoutObservers();

      const copy = getInsightsCopy(lang);
      const refBtn = anchor.referenceBtn || null;
      const baseCls = sanitizeSidebarBtnClass(refBtn);
      const desiredBtnCls = baseCls ? `${baseCls} ag-sidebar-insights-nav-btn` : 'ag-sidebar-insights-nav-btn';

      const mountSidebarNavEntry = true;

      isInternalSidebarSync = true;
      try {
        if (mountSidebarNavEntry && (!sidebarBtnEl || sidebarBtnEl.isConnected === false)) {
          const existingLiveBtn = doc.getElementById?.(SIDEBAR_INSIGHTS_BTN_ID) || null;
          if (
            existingLiveBtn
            && existingLiveBtn.isConnected !== false
            && existingLiveBtn.getAttribute?.('data-ag-si-retired') !== '1'
            && anchor.parent.contains?.(existingLiveBtn)
          ) {
            sidebarBtnEl = existingLiveBtn;
            const existingRow = existingLiveBtn.closest?.('[data-ag-sidebar-insights-row="true"]') || null;
            sidebarRowEl = (existingRow && anchor.parent.contains?.(existingRow)) ? existingRow : existingLiveBtn;
            adoptedExistingBtn = true;
            if (sidebarBtnEl.className !== desiredBtnCls) sidebarBtnEl.className = desiredBtnCls;
            sidebarBtnEl.setAttribute('data-ag-sidebar-insights', 'true');
            sidebarBtnEl.setAttribute('data-ag-si-managed', 'v119');
            sidebarBtnEl.setAttribute('data-ag-plugin-i18n', 'true');
            sidebarBtnEl.setAttribute('data-active', pageCtrl.getState().active ? 'true' : 'false');
            sidebarBtnEl.setAttribute('aria-current', pageCtrl.getState().active ? 'page' : 'false');
            const existingLbl = sidebarBtnEl.querySelector?.('.ag-sidebar-insights-label');
            if (existingLbl) {
              if (existingLbl.textContent !== copy.sidebarNavLabel) existingLbl.textContent = copy.sidebarNavLabel;
            } else {
              const labelSpan = doc.createElement('span');
              labelSpan.className = 'truncate ag-sidebar-insights-label';
              labelSpan.textContent = copy.sidebarNavLabel;
              sidebarBtnEl.appendChild(labelSpan);
            }
            bindSidebarInsightsBtnOwnership(sidebarBtnEl);
          } else {
            adoptedExistingBtn = false;
            dedupeSidebarInsightsNodes(null, null);
            const btn = doc.createElement('button');
            btn.id = SIDEBAR_INSIGHTS_BTN_ID;
            btn.type = 'button';
            btn.className = baseCls ? `${baseCls} ag-sidebar-insights-nav-btn` : 'ag-sidebar-insights-nav-btn';
            btn.setAttribute('data-ag-sidebar-insights', 'true');
            btn.setAttribute('data-ag-si-managed', 'v119');
            btn.setAttribute('data-ag-plugin-i18n', 'true');
            btn.setAttribute('data-active', pageCtrl.getState().active ? 'true' : 'false');
            btn.setAttribute('aria-current', pageCtrl.getState().active ? 'page' : 'false');

            const iconWrap = doc.createElement('span');
            iconWrap.className = 'flex shrink-0 ag-sidebar-insights-icon-wrap';
            iconWrap.setAttribute('aria-hidden', 'true');
            iconWrap.appendChild(createSidebarInsightsIconSvg(doc, 16));

            const labelSpan = doc.createElement('span');
            labelSpan.className = 'truncate ag-sidebar-insights-label';
            labelSpan.textContent = copy.sidebarNavLabel;

            btn.appendChild(iconWrap);
            btn.appendChild(labelSpan);

            sidebarBtnEl = btn;
            bindSidebarInsightsBtnOwnership(sidebarBtnEl);
          }
        } else if (mountSidebarNavEntry) {
          if (sidebarBtnEl.className !== desiredBtnCls) sidebarBtnEl.className = desiredBtnCls;
          const lbl = sidebarBtnEl.querySelector?.('.ag-sidebar-insights-label');
          if (lbl && lbl.textContent !== copy.sidebarNavLabel) lbl.textContent = copy.sidebarNavLabel;
          bindSidebarInsightsBtnOwnership(sidebarBtnEl);
        }

        if (mountSidebarNavEntry) {
          let mountNode = sidebarBtnEl;
          if (anchor.useRowWrapper) {
            if (!sidebarRowEl || sidebarRowEl === sidebarBtnEl) {
              sidebarRowEl = doc.createElement('div');
              sidebarRowEl.setAttribute('data-ag-sidebar-insights-row', 'true');
            }
            const rowCls = String(anchor.referenceRow?.className || '').trim();
            if (rowCls && sidebarRowEl.className !== rowCls) sidebarRowEl.className = rowCls;
            if (sidebarBtnEl.parentElement !== sidebarRowEl) {
              sidebarRowEl.appendChild(sidebarBtnEl);
            }
            mountNode = sidebarRowEl;
          } else {
            if (sidebarRowEl && sidebarRowEl !== sidebarBtnEl) {
              try { sidebarRowEl.remove?.(); } catch { }
            }
            sidebarRowEl = sidebarBtnEl;
          }

          const alreadyAtAnchorPos = mountNode.parentElement === anchor.parent
            && (anchor.insertBefore
              ? (anchor.insertBefore === mountNode || mountNode.nextSibling === anchor.insertBefore)
              : mountNode.nextSibling === null);
          const needsReinsert = !alreadyAtAnchorPos && (
            mountNode.parentElement !== anchor.parent
            || (anchor.insertBefore && anchor.insertBefore !== mountNode && mountNode.nextSibling !== anchor.insertBefore)
            || (anchor.anchorKind === 'after-customizations' && prevAnchorKind !== 'after-customizations')
          );
          if (needsReinsert) {
            if (typeof anchor.parent.insertBefore === 'function') {
              anchor.parent.insertBefore(mountNode, anchor.insertBefore || null);
            } else {
              anchor.parent.appendChild?.(mountNode);
            }
          }

          dedupeSidebarInsightsNodes(sidebarBtnEl, anchor.useRowWrapper ? sidebarRowEl : null);
          if (refBtn) {
            syncSidebarInsightsButtonStyle(sidebarBtnEl, refBtn, win, anchor.activeReferenceBtn || null);
          }
          syncSidebarBtnThemeSafety(sidebarBtnEl);
          ensurePageThemeObserver();
        } else {
          if (boundClickBtnEl) {
            try { boundClickBtnEl.removeEventListener?.('click', onSidebarInsightsBtnClick, true); } catch { }
            boundClickBtnEl = null;
          }
          adoptedExistingBtn = false;
          try { (sidebarRowEl || sidebarBtnEl)?.remove?.(); } catch { }
          dedupeSidebarInsightsNodes(null, null);
          sidebarBtnEl = null;
          sidebarRowEl = null;
        }
      } finally {
        isInternalSidebarSync = false;
      }
      ensureSidebarBootOrDetachObserver();

      if (pageCtrl.getState().active) {
        if (hasOpenFloatingSelect()) pendingFullPageRerender = true;
        else renderFullPage();
      }
      if (profileActive) {
        if (hasOpenFloatingSelect()) pendingProfileRerender = true;
        else {
          const ledgerDeps = fetchedTokenHistoryCache && !deps.tokenData
            ? { ...deps, tokenData: fetchedTokenHistoryCache }
            : deps;
          const quickLedger = resolveUnifiedLedgerSnapshot(ledgerDeps, {
            dateRange: 'all',
            source: profileSourceFilter,
            accountScope: profileAccountScope
          });
          const todayRec = quickLedger.allDailyMap?.[quickLedger.todayStr];
          const todayTok = Number(todayRec?.total ?? todayRec?.tokens ?? 0);
          const nextSig = [
            lang,
            profileSubtab,
            profileSourceFilter,
            profileAccountScope,
            profileHeatmapRange,
            profileHeatmapMode,
            profileAccountScope === 'all' ? activeQuotaScope(quickLedger) : '',
            quickLedger.billingRevision,
            quickLedger.summary.totalTokens || 0,
            quickLedger.summary.sessionCount || 0,
            quickLedger.todayStr || '',
            todayTok,
            Object.keys(quickLedger.allDailyMap || {}).length
          ].join('|');
          if (!profileEl?.firstChild || nextSig !== lastProfileRenderSig) {
            renderProfileHome();
          } else {
            ensureOverlayHostPosition(profileEl);
            syncProfileQuota?.();
            if (profileSubtab === 'cache' && profileCacheRecordsCtrl) {
              try {
                profileCacheRecordsCtrl.update?.({ source: profileSourceFilter, accountScope: profileAccountScope, lang });
              } catch { }
            }
          }
        }
      }
      return true;
    }

    function notifyHostRouteChanged() {
      if (pageCtrl.getState().active) {
        pageCtrl.closePage({ viaNativeNav: true });
      }
      if (profileActive) {
        closeProfileHome({ viaNativeNav: true });
      }
    }

    function destroy() {
      disposed = true;
      if (activeInsightsSingletonToken && doc && doc.__agSidebarInsightsActiveCtrl === activeInsightsSingletonToken) {
        try { doc.__agSidebarInsightsActiveCtrl = null; } catch { }
      }
      cancelHiddenResumeRaf();
      cancelSidebarHostMutationRaf();
      cancelSearchInputRaf();
      cancelAllScrollRestoreRafs();
      cancelNativeScrollRestoreRaf();
      savedNativeFocusEl = null;
      savedNativeSelection = null;
      savedNativeScrollSnap = null;
      nativeSessionSnapshotCaptured = false;
      destroyFullPageShell();
      clearSidebarRepositionTimer();
      clearSidebarToggleTimers();
      disconnectSidebarHostObserver();
      disconnectSidebarBootOrDetachObserver();
      disconnectSidebarParentDetachObserver();
      destroyModelSpeedCompare();
      try { pageCtrl.closePage({ viaNativeNav: true }); } catch { }
      try { closeProfileHome({ viaNativeNav: true }); } catch { }
      if (boundSidebarContainer) {
        boundSidebarContainer.removeEventListener?.('click', onSidebarNativeClick, true);
        boundSidebarContainer = null;
      }
      if (globalListenersBound) {
        doc?.removeEventListener?.('visibilitychange', onDocumentVisibilityChange);
        doc?.removeEventListener?.('click', onSidebarLayoutToggle, true);
        doc?.removeEventListener?.('click', onDocGlobalClick, true);
        doc?.removeEventListener?.('keydown', onKeyDown);
        doc?.removeEventListener?.('pointerdown', onSashPointerDown, true);
        win?.removeEventListener?.('resize', onWindowResize);
        win?.removeEventListener?.('focus', onWindowFocus);
        win?.removeEventListener?.('ag-open-profile-home', onOpenProfileHomeEvent);
        win?.removeEventListener?.('ag-host-theme-palette-change', onHostThemePaletteChange);
        win?.removeEventListener?.('ag-open-context-details', onOpenContextDetailsEvent);
        win?.removeEventListener?.('ag-plan-material-change', onPlanMaterialChangeEvent);
        win?.removeEventListener?.('ag-heatmap-threshold-change', onHeatThresholdChangeEvent);
        globalListenersBound = false;
      }
      unbindSashDragListeners();
      if (boundClickBtnEl) {
        try { boundClickBtnEl.removeEventListener?.('click', onSidebarInsightsBtnClick, true); } catch { }
        boundClickBtnEl = null;
      }
      adoptedExistingBtn = false;
      try { (sidebarRowEl || sidebarBtnEl)?.remove?.(); } catch { }
      try { sidebarBtnEl?.remove?.(); } catch { }
      dedupeSidebarInsightsNodes(null, null);
      try { pageEl?.remove?.(); } catch { }
      try { profileEl?.remove?.(); } catch { }
      try { hoverTipEl?.remove?.(); } catch { }
      try { syncStandaloneTitlebarMask(doc, win, { active: false }); } catch { }
      cancelHoverTipRaf();
      if (sashRafId) {
        try { win?.cancelAnimationFrame?.(sashRafId); } catch { }
        sashRafId = 0;
      }
      try { sidebarResizeObserver?.disconnect?.(); } catch { }
      try { pageThemeObserver?.disconnect?.(); } catch { }
      disconnectSurfaceVisibilityObservers();
      pageThemeObserver = null;
      sidebarResizeObserver = null;
      observedSidebarEl = null;
      observedContentEl = null;
      observedTitleBarEl = null;
      sashDragging = false;
      pendingHiddenSync = false;
      pendingHiddenTasks = { mount: false, layout: false, theme: false, fullPage: false, profile: false };
      pendingFullPageRerender = false;
      pendingProfileRerender = false;
      invalidateFullPageMemos();
      closeArchiveMenu({ skipPendingRerender: true });
      hoverTipEl = null;
      hoverTipTarget = null;
      try { topbarTabOrderGuard?.disconnect?.(); } catch { }
      topbarTabOrderGuard = null;
      sidebarBtnEl = null;
      sidebarRowEl = null;
      cachedMeterRootEl = null;
      pageEl = null;
      profileEl = null;
      mainHostEl = null;
    }

    if (doc && typeof doc === 'object') {
      try {
        const prevActive = doc.__agSidebarInsightsActiveCtrl;
        if (prevActive && typeof prevActive.destroy === 'function') {
          prevActive.destroy();
        }
      } catch { }
      activeInsightsSingletonToken = { destroy };
      try { doc.__agSidebarInsightsActiveCtrl = activeInsightsSingletonToken; } catch { }
    }

    return {
      syncMount,
      openPage: openContextDetails,
      closePage: closeContextDetails,
      openContextDetails,
      closeContextDetails,
      openProfileHome,
      closeProfileHome,
      syncProfilePlanPriceCard,
      setProfileHomeEnabled,
      getProfileHomeEnabled,
      setSidebarNavEntryHidden,
      setFilters: (patch) => pageCtrl.setFilters(patch),
      filterSessions: (list) => pageCtrl.filterSessions(list),
      notifyHostRouteChanged,
      getState: () => ({
        ...pageCtrl.getState(),
        sourceFilter,
        profileEnabled,
        profileActive,
        profileSubtab,
        profileHeatmapRange,
        profileHeatmapMode,
        fullpageZIndex: FULLPAGE_Z_INDEX,
        buttonMounted: Boolean(sidebarBtnEl && sidebarBtnEl.parentElement),
        pageVisible: Boolean(pageEl && !pageEl.hidden),
        profileVisible: Boolean(profileEl && !profileEl.hidden),
        profileMounted: Boolean(profileEl && profileEl.isConnected !== false),
        anchorKind: lastAnchor?.anchorKind || null,
        pendingHiddenSync,
        syncMountCount: syncMountExecCount,
        boundSidebarConnected: Boolean(boundSidebarContainer && boundSidebarContainer.isConnected !== false),
        ledgerMemoHits: fullPageLedgerMemo.hits,
        statAggMemoHits: statAggMemo.hits,
        sessionAggMemoHits: sessionAggMemo.hits,
        fullPageShortCircuitHits: fullPagePollShortCircuitHits,
        profileShortCircuitHits: profilePollShortCircuitHits,
        disposed
      }),
      getButtonEl: () => sidebarBtnEl,
      getPageEl: () => pageEl,
      getProfilePageEl: () => profileEl,
      getModelSpeedCompareCtrl: () => modelSpeedCompareCtrl,
      refreshProfileHome: () => {
        try {
          if (!profileActive) return;
          if (hasOpenFloatingSelect()) pendingProfileRerender = true;
          else renderProfileHome();
        } catch { }
      },
      renderProfilePlanPriceCard,
      buildPlanPriceModel,
      destroy
    };
  }

  function syncSessionTopbarTabOrder(rootOrDoc, order = SESSION_TOPBAR_TAB_ORDER) {
    const targetOrder = Array.isArray(order) && order.length ? order : SESSION_TOPBAR_TAB_ORDER;
    if (!rootOrDoc) return { found: false, reordered: false, order: [] };
    const ownerDoc = rootOrDoc.nodeType === 9
      ? rootOrDoc
      : (rootOrDoc.ownerDocument || (rootOrDoc.head ? rootOrDoc : null));
    if (ownerDoc?.head) {
      ensureSessionTopbarPillbarOverflowStyle(ownerDoc);
    }
    let tablists = [];
    try {
      if (rootOrDoc.classList?.contains?.('om-st-tablist')) {
        tablists = [rootOrDoc];
      } else if (typeof rootOrDoc.querySelectorAll === 'function') {
        tablists = Array.from(rootOrDoc.querySelectorAll('.om-st-tablist') || []);
      }
    } catch {
      tablists = [];
    }
    if (!tablists.length) return { found: false, reordered: false, order: [] };

    let anyReordered = false;
    let lastOrder = [];
    const getOwnedTabButtons = (tl) => {
      const kids = Array.from(tl.children || []);
      return kids.filter((el) => (
        el
        && el.classList?.contains?.('om-st-tab')
        && (el.getAttribute?.('data-om-tab') || el.getAttribute?.('data-om-view'))
      ));
    };

    for (const tablist of tablists) {
      const buttons = getOwnedTabButtons(tablist);
      if (buttons.length < 2) continue;

      const keyOf = (btn) => String(btn.getAttribute?.('data-om-tab') || btn.getAttribute?.('data-om-view') || '').trim();
      const currentKeys = buttons.map(keyOf);
      const rankOf = (key, origIdx) => {
        const idx = targetOrder.indexOf(key);
        return idx >= 0 ? idx : targetOrder.length + origIdx;
      };
      const desiredButtons = buttons
        .map((btn, idx) => ({ btn, key: keyOf(btn), rank: rankOf(keyOf(btn), idx) }))
        .sort((a, b) => a.rank - b.rank)
        .map((item) => item.btn);
      const desiredKeys = desiredButtons.map(keyOf);
      lastOrder = desiredKeys;

      const alreadyOrdered = currentKeys.length === desiredKeys.length
        && currentKeys.every((k, idx) => k === desiredKeys[idx]);
      const moreAnchor = tablist.querySelector?.('.om-st-more-btn, .om-st-more-wrap') || null;
      const moreInsideTablist = Boolean(moreAnchor && moreAnchor.parentElement === tablist);
      const kidsArr = moreInsideTablist ? Array.from(tablist.children || []) : [];
      const lastDesiredBtn = desiredButtons[desiredButtons.length - 1] || null;
      const moreOutOfPlace = Boolean(
        moreInsideTablist
        && lastDesiredBtn
        && kidsArr.indexOf(moreAnchor) < kidsArr.indexOf(lastDesiredBtn)
      );

      if (!alreadyOrdered || moreOutOfPlace) {
        for (let i = 0; i < desiredButtons.length; i += 1) {
          const wantBtn = desiredButtons[i];
          const curOwned = getOwnedTabButtons(tablist);
          if (curOwned[i] === wantBtn) continue;
          const refNode = curOwned[i] || (moreInsideTablist ? moreAnchor : null);
          if (refNode && typeof tablist.insertBefore === 'function') {
            tablist.insertBefore(wantBtn, refNode);
          } else if (typeof tablist.appendChild === 'function') {
            tablist.appendChild(wantBtn);
          }
        }
        if (moreInsideTablist && typeof tablist.appendChild === 'function') {
          tablist.appendChild(moreAnchor);
        }
        anyReordered = true;
        if (tablist.getAttribute?.('data-om-overflow') !== 'true' && tablist.scrollLeft) {
          tablist.scrollLeft = 0;
        }
        try {
          const gliderFn = typeof globalThis !== 'undefined' && typeof globalThis.attachMagneticSegmentedGlider === 'function'
            ? globalThis.attachMagneticSegmentedGlider
            : null;
          if (gliderFn) {
            const glider = gliderFn(tablist, '.om-st-tab[data-om-tab], .om-st-tab[data-om-view]', { immediate: true });
            glider?.sync?.({ immediate: true });
          }
        } catch { }
      }

      if (tablist.getAttribute?.('data-ag-topbar-order-nav') !== 'true' && typeof tablist.addEventListener === 'function') {
        tablist.setAttribute?.('data-ag-topbar-order-nav', 'true');
        tablist.addEventListener('keydown', (ev) => {
          if (!ev || (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft')) return;
          const orderedBtns = getOwnedTabButtons(tablist);
          if (orderedBtns.length < 2) return;
          const origin = ev.target?.closest?.('.om-st-tab[data-om-tab], .om-st-tab[data-om-view]') || null;
          if (ev.target && ev.target !== tablist && (!origin || origin.parentElement !== tablist)) return;
          ev.preventDefault?.();
          ev.stopImmediatePropagation?.();
          const activeBtn = origin || orderedBtns.find((b) => b.getAttribute?.('aria-selected') === 'true') || orderedBtns[0];
          const curIdx = Math.max(0, orderedBtns.indexOf(activeBtn));
          const step = ev.key === 'ArrowRight' ? 1 : -1;
          const nextBtn = orderedBtns[(curIdx + step + orderedBtns.length) % orderedBtns.length];
          if (!nextBtn) return;
          const nextKey = keyOf(nextBtn);
          if (nextKey !== 'studio') nextBtn.click?.();
          nextBtn.focus?.({ preventScroll: true });
        }, true);
      }
    }

    return { found: true, reordered: anyReordered, order: lastOrder };
  }

  function installSessionTopbarTabOrderObserver(doc, win) {
    if (!doc) return { sync: () => ({ found: false, reordered: false, order: [] }), disconnect: () => {} };
    ensureSessionTopbarPillbarOverflowStyle(doc);
    let isReordering = false;
    const syncNow = () => {
      if (isReordering) return { found: false, reordered: false, order: [] };
      isReordering = true;
      try {
        return syncSessionTopbarTabOrder(doc);
      } finally {
        isReordering = false;
      }
    };
    syncNow();
    const MO = win?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
    let observer = null;
    const cachedChatContainers = new Set();
    if (typeof MO === 'function' && (doc.body || doc.documentElement)) {
      let scheduled = false;
      const CHAT_VIEWPORT_SELECTOR = '[data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-testid="chat-scroll-viewport"], [data-testid="messages-scroll"], [data-testid="chat-viewport"], [data-testid="message-list"], .ag-chat-scroll-viewport, .chat-scroll-viewport, .conversation-scroll-viewport';
      const isHostWindowHiddenOrMinimized = () => {
        try {
          if (doc?.hidden === true || doc?.visibilityState === 'hidden') return true;
          if (win) {
            const sx = Number(win.screenX);
            const sy = Number(win.screenY);
            if ((Number.isFinite(sx) && sx <= -30000) || (Number.isFinite(sy) && sy <= -30000)) return true;
            const sl = Number(win.screenLeft);
            const st = Number(win.screenTop);
            if ((Number.isFinite(sl) && sl <= -30000) || (Number.isFinite(st) && st <= -30000)) return true;
          }
          return false;
        } catch {
          return false;
        }
      };
      const isSessionTabContainerOrItem = (node) => Boolean(
        node
        && node.nodeType === 1
        && (
          node.id === 'ag-om-session-tabs'
          || node.id === 'ag-om-session-tabs-root'
          || node.id === 'ag-om-session-tabs-host'
          || node.classList?.contains?.('om-st-tablist')
          || node.classList?.contains?.('om-st-tab')
        )
      );
      const hasPluginWsOwnedAttr = (node) => {
        if (!node || node.nodeType !== 1) return false;
        if (typeof node.hasAttribute === 'function') {
          return node.hasAttribute('data-ag-ws-owned');
        }
        if (typeof node.getAttribute === 'function') {
          const val = node.getAttribute('data-ag-ws-owned');
          return val !== null && val !== undefined;
        }
        return false;
      };
      const isPluginOwnedNonTabNode = (node) => Boolean(hasPluginWsOwnedAttr(node) && !isSessionTabContainerOrItem(node));
      const isConnectedNode = (el) => Boolean(el && el.isConnected !== false && (!doc?.body || el === doc.body || doc.body.contains?.(el) !== false));
      const cacheChatContainer = (el) => {
        if (!el || el.nodeType !== 1 || !isConnectedNode(el)) return;
        if (cachedChatContainers.has(el)) return;
        if (cachedChatContainers.size >= 16) {
          for (const existing of cachedChatContainers) {
            if (!isConnectedNode(existing)) {
              cachedChatContainers.delete(existing);
            }
          }
        }
        if (cachedChatContainers.size < 24) {
          cachedChatContainers.add(el);
        }
      };
      const isChatContainerNode = (cur, tid) => Boolean(
        tid === 'conversation-view'
        || tid === 'autoscroll-viewport'
        || tid === 'chat-scroll-viewport'
        || tid === 'messages-scroll'
        || tid === 'chat-viewport'
        || tid === 'message-list'
        || cur.classList?.contains?.('ag-chat-scroll-viewport')
        || cur.classList?.contains?.('chat-scroll-viewport')
        || cur.classList?.contains?.('conversation-scroll-viewport')
        || cur.getAttribute?.('data-ag-chat-viewport') === 'true'
      );
      const isInsideConnectedChatStream = (el) => {
        if (!el || el.nodeType !== 1) return false;
        if (isSessionTabContainerOrItem(el)) {
          return false;
        }
        if (hasPluginWsOwnedAttr(el)) {
          return true;
        }
        for (const container of cachedChatContainers) {
          if (!isConnectedNode(container)) {
            cachedChatContainers.delete(container);
            continue;
          }
          if (el === container || container.contains?.(el)) return true;
        }
        let cur = el;
        let hops = 0;
        let hitMessageBranch = false;
        while (cur && cur.nodeType === 1 && hops < 48) {
          if (isSessionTabContainerOrItem(cur)) {
            return false;
          }
          if (hasPluginWsOwnedAttr(cur)) {
            return true;
          }
          const tid = cur.getAttribute?.('data-testid') || '';
          if (isChatContainerNode(cur, tid) && isConnectedNode(cur)) {
            cacheChatContainer(cur);
            return true;
          }
          if (
            tid === 'user-message'
            || tid === 'assistant-message'
            || tid === 'agent-response'
            || tid === 'user-input-step'
            || cur.classList?.contains?.('prose')
            || cur.classList?.contains?.('markdown-body')
          ) {
            if (isConnectedNode(cur)) {
              hitMessageBranch = true;
            }
          } else if (typeof cur.matches === 'function') {
            try {
              if (cur.matches(CHAT_VIEWPORT_SELECTOR) && isConnectedNode(cur)) {
                cacheChatContainer(cur);
                return true;
              }
            } catch { }
          }
          cur = cur.parentElement || null;
          hops += 1;
        }
        return hitMessageBranch;
      };
      const runSync = () => {
        scheduled = false;
        if (isHostWindowHiddenOrMinimized()) return;
        syncNow();
      };
      observer = new MO((mutations) => {
        if (scheduled || isReordering || isHostWindowHiddenOrMinimized()) return;
        for (const m of mutations || []) {
          if (!m || m.type !== 'childList' || !m.addedNodes?.length) continue;
          const targetEl = m.target?.nodeType === 1 ? m.target : m.target?.parentElement;
          if (targetEl && isPluginOwnedNonTabNode(targetEl)) continue;
          if (targetEl && isInsideConnectedChatStream(targetEl)) continue;
          const added = m.addedNodes;
          for (let i = 0; i < added.length; i += 1) {
            const node = added[i];
            if (!node || node.nodeType !== 1) continue;
            if (isSessionTabContainerOrItem(node)) {
              scheduled = true;
              if (typeof queueMicrotask === 'function') queueMicrotask(runSync);
              else runSync();
              return;
            }
            if (isPluginOwnedNonTabNode(node)) continue;
            if (!targetEl && node.parentElement && isInsideConnectedChatStream(node.parentElement)) continue;
            if (node.querySelector?.('.om-st-tablist')) {
              scheduled = true;
              if (typeof queueMicrotask === 'function') queueMicrotask(runSync);
              else runSync();
              return;
            }
          }
        }
      });
      try {
        observer.observe(doc.body || doc.documentElement, { childList: true, subtree: true });
      } catch {
        observer = null;
      }
    }
    return {
      sync: syncNow,
      disconnect: () => {
        try { observer?.disconnect?.(); } catch { }
        observer = null;
        cachedChatContainers.clear();
      }
    };
  }

  function createSessionFourViewsController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    let lang = resolveLang(deps.lang);
    const activeViewByPane = new Map();
    const preservedDraftByPane = new Map();

    function getView(paneId = 'pane-primary') {
      return activeViewByPane.get(String(paneId)) || 'chat';
    }

    function switchView(paneId, nextView, preservePayload = null) {
      const pid = String(paneId || 'pane-primary');
      const valid = SESSION_VIEW_KEYS.includes(nextView) ? nextView : 'chat';
      const prev = getView(pid);
      if (prev === 'chat' && valid !== 'chat' && preservePayload) {
        preservedDraftByPane.set(pid, { ...preservePayload });
      }
      activeViewByPane.set(pid, valid);
      const restored = valid === 'chat' ? (preservedDraftByPane.get(pid) || null) : null;
      deps.onViewChange?.({ paneId: pid, prevView: prev, view: valid, restoredChatState: restored });
      return { paneId: pid, view: valid, restoredChatState: restored };
    }

    function mountSwitcher(container, paneId = 'pane-primary') {
      if (!doc || !container) return null;
      const pid = String(paneId || 'pane-primary');
      const copy = getInsightsCopy(lang);
      const bar = doc.createElement('div');
      bar.className = 'ag-session-views-bar';
      bar.setAttribute('role', 'tablist');
      bar.setAttribute('aria-label', copy.viewSwitcherAria);
      bar.setAttribute('data-pane-id', pid);

      const syncTabs = (explicitView) => {
        const cur = explicitView || getView(pid);
        for (const btn of Array.from(bar.querySelectorAll('.ag-session-view-tab') || [])) {
          const k = btn.getAttribute('data-view-key');
          const sel = k === cur;
          btn.setAttribute('aria-selected', sel ? 'true' : 'false');
          btn.setAttribute('tabindex', sel ? '0' : '-1');
        }
      };

      for (const viewKey of SESSION_VIEW_KEYS) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ag-session-view-tab';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('data-view-key', viewKey);
        btn.textContent = copy.views[viewKey];
        btn.addEventListener('click', () => {
          const curView = getView(pid);
          let targetView = viewKey;
          if (viewKey !== 'chat' && curView === viewKey) {
            let toggleDismissEnabled = true;
            try {
              const ls = deps.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
              if (ls && typeof ls.getItem === 'function') {
                toggleDismissEnabled = ls.getItem('ag_second_click_toggle_dismiss_enabled') !== 'false';
              }
            } catch { }
            if (toggleDismissEnabled) targetView = 'chat';
          }
          syncTabs(targetView);
          switchView(pid, targetView);
        });
        bar.appendChild(btn);
      }

      bar.addEventListener('keydown', (ev) => {
        if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
        ev.preventDefault?.();
        const curIdx = SESSION_VIEW_KEYS.indexOf(getView(pid));
        const nextIdx = (curIdx + (ev.key === 'ArrowRight' ? 1 : -1) + SESSION_VIEW_KEYS.length) % SESSION_VIEW_KEYS.length;
        const nextViewKey = SESSION_VIEW_KEYS[nextIdx];
        syncTabs(nextViewKey);
        switchView(pid, nextViewKey);
        bar.querySelector?.(`[data-view-key="${nextViewKey}"]`)?.focus?.();
      });

      syncTabs();
      container.appendChild(bar);
      return { bar, syncTabs };
    }

    return {
      getView,
      switchView,
      mountSwitcher,
      setLang: (nextLang) => { lang = resolveLang(nextLang); }
    };
  }

  function normalizeOrchestratorState(raw = {}, lang = 'zh-CN') {
    const copy = getInsightsCopy(lang);
    const events = Array.isArray(raw.events) ? raw.events.filter(Boolean) : [];
    const seenEventIds = new Set();
    const dedupedEvents = [];
    for (const ev of events) {
      const eid = String(ev.eventId || ev.requestId || '');
      if (eid && seenEventIds.has(eid)) continue;
      if (eid) seenEventIds.add(eid);
      dedupedEvents.push(ev);
    }

    const hasRuntimeEvidence = Boolean(
      dedupedEvents.length > 0
      || raw.plannerBusy === true
      || raw.executorBusy === true
      || (raw.confirmedActionText && raw.hasVerifiedRuntime === true)
    );

    const plannerBusy = hasRuntimeEvidence && Boolean(raw.plannerBusy);
    const executorBusy = hasRuntimeEvidence && Boolean(raw.executorBusy);
    const dualBusy = plannerBusy && executorBusy;

    let direction = 'none';
    if (hasRuntimeEvidence) {
      if (raw.handoffDirection === 'planner-to-executor' || raw.handoffDirection === 'executor-to-planner') {
        direction = raw.handoffDirection;
      } else {
        const lastHandoff = [...dedupedEvents].reverse().find(e => e.type === 'handoff');
        if (lastHandoff?.from === 'planner' && lastHandoff?.to === 'executor') direction = 'planner-to-executor';
        else if (lastHandoff?.from === 'executor' && lastHandoff?.to === 'planner') direction = 'executor-to-planner';
      }
    }

    let actionText = copy.orchNotRecorded;
    let directionText = copy.orchConfiguredOnly;
    if (hasRuntimeEvidence) {
      if (raw.confirmedActionText) actionText = String(raw.confirmedActionText);
      else if (dualBusy) actionText = copy.orchDualBusy;
      else actionText = copy.orchIdle;

      if (direction === 'planner-to-executor') directionText = copy.orchToExecutor;
      else if (direction === 'executor-to-planner') directionText = copy.orchBackToPlanner;
      else directionText = dualBusy ? copy.orchDualBusy : '';
    }

    return {
      hasRuntimeEvidence,
      statusBadge: hasRuntimeEvidence ? null : copy.orchConfiguredOnly,
      plannerModel: String(raw.plannerModel || copy.orchModelUnrecorded),
      executorModel: String(raw.executorModel || copy.orchModelUnrecorded),
      plannerBusy,
      executorBusy,
      dualBusy,
      direction,
      actionText,
      directionText,
      events: dedupedEvents,
      plannerCalls: dedupedEvents.filter(e => e.role === 'planner'),
      executorCalls: dedupedEvents.filter(e => e.role === 'executor')
    };
  }

  function createRobotSvg(doc, role) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ag-orch-bot-svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const add = (tag, attrs) => {
      const el = doc.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      svg.appendChild(el);
    };

    add('rect', { x: 11, y: 10, width: 22, height: 16, rx: 7 });
    add('circle', { cx: 18, cy: 18, r: 1.6, fill: 'currentColor' });
    add('circle', { cx: 26, cy: 18, r: 1.6, fill: 'currentColor' });
    add('line', { x1: 22, y1: 6, x2: 22, y2: 10 });
    add('rect', { x: 13, y: 27, width: 18, height: 13, rx: 5 });

    if (role === 'planner') {
      add('rect', { x: 32, y: 22, width: 10, height: 13, rx: 2 });
      add('line', { x1: 35, y1: 26, x2: 39, y2: 26 });
      add('line', { x1: 35, y1: 30, x2: 39, y2: 30 });
    } else {
      add('path', { d: 'M34 35 L41 26' });
      add('circle', { cx: 42, cy: 24.5, r: 2.3 });
    }
    return svg;
  }

  function createOrchestratorVisualController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    let lang = resolveLang(deps.lang);
    let reducedMotion = Boolean(deps.reducedMotion);
    let containerWidth = Number.isFinite(Number(deps.containerWidth)) ? Number(deps.containerWidth) : 480;
    let expandedDrawer = null;
    let lastEventCount = 0;
    let cardEl = null;
    let lastNormalized = null;
    let disposed = false;

    function ensureStyle(styleRoot) {
      if (!doc) return;
      const target = styleRoot && styleRoot.nodeType === 11 ? styleRoot : doc.head;
      if (!target) return;
      if (target.querySelector?.(`#${INSIGHTS_STYLE_ID}`) || doc.getElementById?.(INSIGHTS_STYLE_ID)) return;
      const st = doc.createElement('style');
      st.id = INSIGHTS_STYLE_ID;
      st.textContent = INSIGHTS_VIEWS_CSS;
      target.appendChild(st);
    }

    function render(rawState = {}) {
      if (disposed || !cardEl || !doc) return null;
      if (rawState.lang) lang = resolveLang(rawState.lang);
      if (typeof rawState.reducedMotion === 'boolean') reducedMotion = rawState.reducedMotion;
      if (Number.isFinite(Number(rawState.containerWidth))) containerWidth = Number(rawState.containerWidth);

      const copy = getInsightsCopy(lang);
      const norm = normalizeOrchestratorState(rawState, lang);
      const isNewHandoff = norm.hasRuntimeEvidence && norm.events.length > lastEventCount && norm.direction !== 'none';
      lastEventCount = norm.events.length;
      lastNormalized = norm;

      cardEl.setAttribute('data-stacked', containerWidth < 340 ? 'true' : 'false');
      cardEl.setAttribute('data-reduced-motion', reducedMotion ? 'true' : 'false');
      cardEl.setAttribute('data-runtime-recorded', norm.hasRuntimeEvidence ? 'true' : 'false');
      cardEl.setAttribute('data-direction', norm.direction);

      while (cardEl.firstChild) cardEl.removeChild(cardEl.firstChild);

      const stage = doc.createElement('div');
      stage.className = 'ag-orch-stage';

      const buildBotBtn = (roleKey, roleTitle, modelName, busy) => {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ag-orch-bot-btn';
        btn.setAttribute('data-orch-role', roleKey);
        btn.setAttribute('data-active', busy ? 'true' : 'false');
        btn.appendChild(createRobotSvg(doc, roleKey));
        const rEl = doc.createElement('span');
        rEl.className = 'ag-orch-bot-role';
        rEl.textContent = roleTitle;
        const mEl = doc.createElement('span');
        mEl.className = 'ag-orch-bot-model';
        mEl.textContent = modelName;
        btn.appendChild(rEl);
        btn.appendChild(mEl);
        btn.addEventListener('click', () => {
          expandedDrawer = expandedDrawer === roleKey ? null : roleKey;
          deps.onSelectRole?.(roleKey, norm);
          render(rawState);
        });
        return btn;
      };

      const plannerBtn = buildBotBtn('planner', copy.orchPlanner, norm.plannerModel, norm.plannerBusy);
      const executorBtn = buildBotBtn('executor', copy.orchExecutor, norm.executorModel, norm.executorBusy);

      const bridge = doc.createElement('div');
      bridge.className = 'ag-orch-bridge';
      const handoffBtn = doc.createElement('button');
      handoffBtn.type = 'button';
      handoffBtn.className = 'ag-orch-handoff-btn';
      handoffBtn.setAttribute('data-orch-handoff', 'true');

      if (norm.hasRuntimeEvidence) {
        const track = doc.createElement('div');
        track.className = 'ag-orch-track';
        const arrowSpan = doc.createElement('span');
        arrowSpan.className = 'ag-orch-arrow';
        arrowSpan.textContent = norm.direction === 'executor-to-planner'
          ? '←'
          : (norm.direction === 'planner-to-executor' ? '→' : '↔');
        const chip = doc.createElement('span');
        chip.className = 'ag-orch-task-chip';
        if (isNewHandoff && !reducedMotion) {
          chip.classList.add(norm.direction === 'executor-to-planner' ? 'is-sliding-left' : 'is-sliding-right');
        }
        track.appendChild(arrowSpan);
        track.appendChild(chip);
        handoffBtn.appendChild(track);
      }

      const actionEl = doc.createElement('span');
      actionEl.className = 'ag-orch-action-text';
      actionEl.textContent = norm.actionText;
      handoffBtn.appendChild(actionEl);

      if (norm.directionText) {
        const dirEl = doc.createElement('span');
        dirEl.className = 'ag-orch-direction-text';
        dirEl.textContent = norm.directionText;
        handoffBtn.appendChild(dirEl);
      }

      handoffBtn.addEventListener('click', () => {
        expandedDrawer = expandedDrawer === 'timeline' ? null : 'timeline';
        render(rawState);
      });
      bridge.appendChild(handoffBtn);

      stage.appendChild(plannerBtn);
      stage.appendChild(bridge);
      stage.appendChild(executorBtn);
      cardEl.appendChild(stage);

      const drawer = doc.createElement('div');
      drawer.className = 'ag-orch-detail-drawer';
      drawer.hidden = !expandedDrawer;
      if (expandedDrawer) {
        const list = expandedDrawer === 'planner'
          ? norm.plannerCalls
          : (expandedDrawer === 'executor' ? norm.executorCalls : norm.events);
        const titleEl = doc.createElement('div');
        titleEl.className = 'ag-orch-direction-text';
        titleEl.textContent = expandedDrawer === 'timeline'
          ? copy.orchTimelineTitle
          : `${expandedDrawer === 'planner' ? copy.orchPlanner : copy.orchExecutor} · ${copy.orchRoleCalls}`;
        drawer.appendChild(titleEl);

        if (!list.length) {
          const empty = doc.createElement('div');
          empty.className = 'ag-orch-direction-text';
          empty.textContent = copy.orchNotRecorded;
          drawer.appendChild(empty);
        } else {
          for (const ev of list) {
            const row = doc.createElement('div');
            row.className = 'ag-orch-event-row';
            const summary = doc.createElement('span');
            summary.textContent = String(ev.summary || ev.action || ev.eventId || '');
            row.appendChild(summary);
            if (ev.traceEventId || ev.eventId) {
              const locBtn = doc.createElement('button');
              locBtn.type = 'button';
              locBtn.className = 'ag-orch-locate-btn';
              locBtn.textContent = copy.orchLocateTrace;
              locBtn.addEventListener('click', () => {
                deps.onLocateInTrace?.(ev.traceEventId || ev.eventId, ev);
              });
              row.appendChild(locBtn);
            }
            drawer.appendChild(row);
          }
        }
      }
      cardEl.appendChild(drawer);
      return norm;
    }

    function mount(container, styleRoot = null) {
      if (disposed || !doc || !container) return null;
      unmount();
      ensureStyle(styleRoot || (container.getRootNode ? container.getRootNode() : null));
      cardEl = doc.createElement('section');
      cardEl.className = 'ag-orch-card';
      cardEl.setAttribute('data-ag-orchestrator-card', 'true');
      container.appendChild(cardEl);
      return cardEl;
    }

    function unmount() {
      if (cardEl) try { cardEl.remove?.(); } catch { }
      cardEl = null;
      expandedDrawer = null;
    }

    function destroy() {
      disposed = true;
      unmount();
    }

    return {
      mount,
      render,
      getState: () => ({
        expandedDrawer,
        reducedMotion,
        stacked: containerWidth < 340,
        lastNormalized
      }),
      unmount,
      destroy
    };
  }

  function buildSessionRequestDetail(documentRef, snapshot, copyText = {}) {
    const doc = documentRef;
    if (!doc || !snapshot || typeof snapshot !== 'object') return null;
    const calls = Array.isArray(snapshot.sessionCalls) ? snapshot.sessionCalls.filter((c) => c && typeof c === 'object') : [];
    if (!calls.length) return null;
    const parseStepIndex = (val) => {
      if (val === null || val === undefined) return null;
      if (typeof val === 'string' && !val.trim()) return null;
      const num = Number(val);
      return Number.isFinite(num) ? num : null;
    };
    const parseCallTimestamp = (c) => {
      const raw = c?.timestamp ?? c?.createdAt;
      if (raw === null || raw === undefined || raw === '') return null;
      if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
      if (raw instanceof Date) {
        const ms = raw.getTime();
        return Number.isFinite(ms) ? ms : null;
      }
      if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return null;
        const asNum = Number(trimmed);
        if (Number.isFinite(asNum)) return asNum;
        const parsed = Date.parse(trimmed);
        return Number.isFinite(parsed) ? parsed : null;
      }
      return null;
    };
    const resolveCallTokenBreakdown = (c) => {
      const rawIn = Math.max(0, Number(c?.inputTokens) || 0);
      const cacheRead = Math.max(0, Number(c?.cacheReadTokens) || 0);
      const includedFlag = c?.cacheCreationTokensIncluded;
      const includedNum = (typeof includedFlag === 'number' && Number.isFinite(includedFlag) && includedFlag > 0) ? includedFlag : 0;
      const rawCacheWrite = Math.max(
        0,
        Number(
          c?.cacheWriteTokens
          ?? c?.cacheCreationInputTokens
          ?? c?.cacheCreationTokens
          ?? c?.cache_creation_tokens
          ?? (includedNum > 0 ? includedNum : 0)
        ) || 0
      );
      const includedCacheWrite = (includedFlag === true || c?.freshInputIncludesCacheWrite === true)
        ? rawCacheWrite
        : (includedNum > 0 ? Math.min(rawCacheWrite, includedNum) : 0);
      const extraCacheWrite = Math.max(0, rawCacheWrite - includedCacheWrite);
      let promptTotal;
      if (c?.inputIncludesCache === true) {
        promptTotal = Math.max(rawIn, cacheRead + includedCacheWrite) + extraCacheWrite;
      } else {
        const freshAndWrite = includedCacheWrite > 0
          ? (Math.max(rawIn, includedCacheWrite) + extraCacheWrite)
          : (rawIn + rawCacheWrite);
        promptTotal = freshAndWrite + cacheRead;
      }
      const out = Math.max(0, Number(c?.outputTokens) || 0);
      return { promptTotal, cacheRead, out };
    };
    const byStep = new Map();
    for (const item of (Array.isArray(snapshot.contextByStep) ? snapshot.contextByStep : [])) {
      if (!item) continue;
      const idx = parseStepIndex(item.stepIndex);
      if (idx !== null) byStep.set(idx, item);
    }
    const fmt = (n) => {
      try { return formatCompactCount(Number(n) || 0); } catch { return String(Number(n) || 0); }
    };
    const totalOf = (c) => {
      const { promptTotal, out } = resolveCallTokenBreakdown(c);
      const computed = promptTotal + out;
      const rawTotal = Number(c?.totalTokens);
      return (Number.isFinite(rawTotal) && rawTotal > 0 && rawTotal >= computed) ? rawTotal : computed;
    };
    const durOf = (c) => {
      const sec = Number(c.durationSec || 0);
      if (!(sec > 0)) return '—';
      if (sec < 60) return `${sec.toFixed(1)}s`;
      const min = Math.floor(sec / 60);
      const rest = Math.round(sec % 60);
      return rest > 0 ? `${min}m${rest}s` : `${min}m`;
    };
    const cacheOf = (c) => {
      const { promptTotal, cacheRead } = resolveCallTokenBreakdown(c);
      return promptTotal > 0 ? `${Math.min(100, Math.round((cacheRead / promptTotal) * 100))}%` : '—';
    };

    const orderedEntries = calls
      .map((call, origIndex) => ({
        call,
        origIndex,
        stepIndex: parseStepIndex(call.stepIndex),
        timeMs: parseCallTimestamp(call)
      }))
      .sort((a, b) => {
        const aHasStep = a.stepIndex !== null;
        const bHasStep = b.stepIndex !== null;
        if (aHasStep !== bHasStep) return aHasStep ? -1 : 1;
        if (aHasStep && bHasStep && a.stepIndex !== b.stepIndex) {
          return a.stepIndex - b.stepIndex;
        }
        const aHasTime = a.timeMs !== null;
        const bHasTime = b.timeMs !== null;
        if (aHasTime !== bHasTime) return aHasTime ? -1 : 1;
        if (aHasTime && bHasTime && a.timeMs !== b.timeMs) {
          return a.timeMs - b.timeMs;
        }
        return a.origIndex - b.origIndex;
      })
      .map((entry, orderedIdx) => ({
        ...entry,
        displaySeq: orderedIdx + 1,
        stepLabel: entry.stepIndex !== null ? `S${entry.stepIndex}` : `#${orderedIdx + 1}`
      }));
    const recent = orderedEntries.slice(-12).reverse();
    if (!recent.length) return null;

    const box = doc.createElement('div');
    box.className = 'ag-ci-sess-req';
    box.setAttribute('data-om-ci-session-req', 'true');

    const title = doc.createElement('div');
    title.className = 'ag-ci-sess-ctx-events-title';
    title.textContent = String(copyText.sessionReqTitle || '请求明细');
    box.appendChild(title);

    const list = doc.createElement('div');
    list.className = 'ag-ci-sess-req-list';
    const detailHost = doc.createElement('div');
    detailHost.className = 'ag-ci-sess-req-detail';
    detailHost.setAttribute('data-om-ci-session-req-detail', 'true');
    let selectedCallKey = null;

    const getCallKey = (entry, idx) => `${entry.stepIndex ?? ''}:${entry.call?.requestId ?? entry.call?.id ?? entry.origIndex}:${idx}`;

    const collapseDetail = () => {
      selectedCallKey = null;
      for (const item of list.children) {
        if (item && item.setAttribute) item.setAttribute('aria-pressed', 'false');
      }
      if (typeof detailHost.replaceChildren === 'function') detailHost.replaceChildren();
      else detailHost.textContent = '';
      detailHost.hidden = true;
    };

    const renderDetail = (entry) => {
      const call = entry.call;
      detailHost.hidden = false;
      if (typeof detailHost.replaceChildren === 'function') detailHost.replaceChildren();
      else detailHost.textContent = '';
      const seg = entry.stepIndex !== null ? byStep.get(entry.stepIndex) : null;
      const groups = seg && Array.isArray(seg.groups) ? seg.groups.filter(g => Number(g.tokens) > 0) : [];
      const used = seg?.usedTokens ?? call?.contextWindowTokens ?? null;
      const max = seg?.maxTokens ?? null;
      const head = doc.createElement('div');
      head.className = 'ag-ci-sess-ctx-sub';
      head.textContent = `${entry.stepLabel} · ${fmt(used)}${max ? ` / ${fmt(max)}` : ''}`;
      detailHost.appendChild(head);
      if (!groups.length) {
        const note = doc.createElement('div');
        note.className = 'ag-ci-sess-ctx-empty';
        note.setAttribute('data-om-ci-session-req-noseg', 'true');
        note.textContent = String(copyText.sessionReqNoSeg || '该请求未记录分段构成');
        detailHost.appendChild(note);
        return;
      }
      const bar = doc.createElement('div');
      bar.className = 'ag-ci-sess-ctx-bar';
      bar.setAttribute('data-om-ci-session-req-bar', 'true');
      const sum = Math.max(1, groups.reduce((acc, g) => acc + Number(g.tokens || 0), 0));
      for (const g of groups) {
        const cell = doc.createElement('div');
        cell.className = 'ag-ci-sess-req-seg';
        cell.style.width = `${Math.max(1.2, (Number(g.tokens) / sum) * 100).toFixed(1)}%`;
        cell.setAttribute('data-seg', String(g.label || ''));
        bar.appendChild(cell);
      }
      detailHost.appendChild(bar);
      const sorted = groups.slice().sort((a, b) => Number(b.tokens) - Number(a.tokens));
      for (const g of sorted.slice(0, 3)) {
        const row = doc.createElement('div');
        row.className = 'ag-ci-sess-req-row';
        const name = doc.createElement('span');
        name.textContent = String(g.label || '—');
        const val = doc.createElement('span');
        val.textContent = fmt(g.tokens);
        row.appendChild(name);
        row.appendChild(val);
        detailHost.appendChild(row);
      }
      const biggest = sorted[0];
      if (biggest && Array.isArray(biggest.children) && biggest.children.length) {
        for (const kid of biggest.children.slice(0, 3)) {
          const row = doc.createElement('div');
          row.className = 'ag-ci-sess-req-row';
          const name = doc.createElement('span');
          name.textContent = `↳ ${kid.label}`;
          const val = doc.createElement('span');
          val.textContent = fmt(kid.tokens);
          row.appendChild(name);
          row.appendChild(val);
          detailHost.appendChild(row);
        }
      }
    };

    for (let callIdx = 0; callIdx < recent.length; callIdx++) {
      const entry = recent[callIdx];
      const call = entry.call;
      const callKey = getCallKey(entry, callIdx);
      const row = doc.createElement('button');
      row.type = 'button';
      row.className = 'ag-ci-sess-req-item';
      row.setAttribute('data-om-ci-session-req-step', entry.stepIndex !== null ? String(entry.stepIndex) : '');
      row.setAttribute('aria-pressed', 'false');
      const left = doc.createElement('span');
      left.textContent = `${entry.stepLabel} · ${String(call.modelLabel || call.model || '—')}`;
      const right = doc.createElement('span');
      right.textContent = `${fmt(totalOf(call))} · ${durOf(call)} · ${cacheOf(call)}`;
      row.appendChild(left);
      row.appendChild(right);
      row.addEventListener('click', () => {
        if (selectedCallKey === callKey) {
          collapseDetail();
          return;
        }
        selectedCallKey = callKey;
        for (const item of list.children) {
          if (item && item.setAttribute) item.setAttribute('aria-pressed', item === row ? 'true' : 'false');
        }
        renderDetail(entry);
      });
      list.appendChild(row);
    }
    box.appendChild(list);
    box.appendChild(detailHost);

    const initial = recent.find((entry) => {
      const seg = entry.stepIndex !== null ? byStep.get(entry.stepIndex) : null;
      return seg && Array.isArray(seg.groups) && seg.groups.length > 0;
    }) || recent[0];
    const initialIdx = recent.indexOf(initial);
    const initialRow = list.children[initialIdx];
    selectedCallKey = getCallKey(initial, initialIdx);
    if (initialRow && initialRow.setAttribute) initialRow.setAttribute('aria-pressed', 'true');
    renderDetail(initial);
    return box;
  }

  const exported = {
    INSIGHTS_STYLE_ID,
    SIDEBAR_INSIGHTS_STYLE_ID,
    SIDEBAR_INSIGHTS_BTN_ID,
    INSIGHTS_FULLPAGE_ID,
    PROFILE_HOME_PAGE_ID,
    COMMUNITY_FULLPAGE_ID,
    STANDALONE_TITLEBAR_MASK_ID,
    FULLPAGE_Z_INDEX,
    SESSION_VIEW_KEYS,
    SESSION_TOPBAR_TAB_ORDER,
    HEATMAP_METRIC_KEYS,
    PROFILE_HEATMAP_MODES,
    INSIGHTS_I18N,
    INSIGHTS_VIEWS_CSS,
    SIDEBAR_INSIGHTS_HOST_CSS,
    getInsightsCopy,
    syncSessionTopbarTabOrder,
    installSessionTopbarTabOrderObserver,
    findPrimaryLeftSidebarToggle: findPrimaryLeftSidebarToggleInHost,
    findSidebarInsightsAnchor,
    computeMainContentRect,
    syncStandaloneTitlebarMask,
    syncSidebarInsightsButtonStyle,
    buildLeftToRightHeatmapModel,
    resolveUnifiedLedgerSnapshot,
    loadProfileQuotaLedger,
    createProfileQuotaSync,
    computeCacheOverviewMetrics,
    computeProfileHomeMetrics,
    createContextInsightsPageController,
    createSidebarInsightsHostController,
    createSessionFourViewsController,
    buildSessionRequestDetail,
    normalizeOrchestratorState,
    createOrchestratorVisualController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGInsightsAndViews = exported;
  }
  try {
    const isTestEnv = typeof process !== 'undefined' && (process.env?.AG_METER_TEST_MODE === '1' || process.env?.NODE_TEST_CONTEXT);
    if (!isTestEnv && typeof document !== 'undefined' && !document.__agSessionTopbarOrderInstalled) {
      document.__agSessionTopbarOrderInstalled = true;
      installSessionTopbarTabOrderObserver(document, typeof window !== 'undefined' ? window : null);
    }
  } catch { }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
