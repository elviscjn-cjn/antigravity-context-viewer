'use strict';
(function (rootFactory) {
  const api = rootFactory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.__AGCompactRightPane = api;
  }
})(function () {
  'use strict';

  const COMPACT_ROOT_ID = 'ag-compact-right-pane-root';
  const COMPACT_STYLE_ID = 'ag-compact-right-pane-style';
  const COMPACT_TOPBAR_HOST_ID = 'ag-compact-topbar-strip-host';
  const COMPACT_TOPBAR_STYLE_ID = 'ag-compact-topbar-strip-style';
  const OVERVIEW_MODE_TOGGLE_ID = 'ag-overview-mode-toggle-btn';
  const OVERVIEW_MODE_TOGGLE_STYLE_ID = 'ag-overview-mode-toggle-style';
  const OVERVIEW_MODE_TOGGLE_TOOLTIP_ID = 'ag-overview-mode-toggle-tooltip';
  const MODE_TOGGLE_GUIDE_ID = 'ag-mode-toggle-onboarding-guide';
  const MODE_TOGGLE_GUIDE_STYLE_ID = 'ag-mode-toggle-onboarding-guide-style';
  const DUAL_MODE_SHOWCASE_ID = 'ag-dual-mode-showcase-overlay';
  const DUAL_MODE_SHOWCASE_STYLE_ID = 'ag-dual-mode-showcase-style';
  const COMPACTION_OBS_STORAGE_KEY = 'ag_compact_line_observations_v1';
  const MAX_OBS_PER_BUCKET = 5;
  const MAX_OBS_BUCKETS = 48;

  const BRAND_LOGO_DATA_URIS = Object.freeze({
    dark: /* @INSERT_BRAND_LOGO_DARK */ '',
    light: /* @INSERT_BRAND_LOGO_LIGHT */ ''
  });

  const SHOWCASE_PREVIEW_DATA_URIS = Object.freeze({
    compact: Object.freeze({
      dark: /* @INSERT_SHOWCASE_COMPACT_DARK */ '',
      light: /* @INSERT_SHOWCASE_COMPACT_LIGHT */ ''
    }),
    full: Object.freeze({
      dark: /* @INSERT_SHOWCASE_FULL_DARK */ '',
      light: /* @INSERT_SHOWCASE_FULL_LIGHT */ ''
    })
  });
  const _showcaseRuntimeDataUriCache = new Map();

  function getBrandLogoDataUri(theme = 'dark') {
    const isLight = String(theme || '').toLowerCase() === 'light';
    return isLight ? (BRAND_LOGO_DATA_URIS.light || BRAND_LOGO_DATA_URIS.dark || '') : (BRAND_LOGO_DATA_URIS.dark || BRAND_LOGO_DATA_URIS.light || '');
  }

  function resolveShowcasePreviewSrc(modeKey = 'compact', theme = 'dark') {
    const mode = modeKey === 'compact' ? 'compact' : 'full';
    const th = String(theme || '').toLowerCase() === 'light' ? 'light' : 'dark';
    const inlineUri = SHOWCASE_PREVIEW_DATA_URIS[mode]?.[th] || '';
    if (inlineUri) return inlineUri;

    const cacheKey = `${mode}:${th}`;
    if (_showcaseRuntimeDataUriCache.has(cacheKey)) {
      return _showcaseRuntimeDataUriCache.get(cacheKey);
    }
    if (typeof require === 'function' && typeof __dirname === 'string') {
      try {
        const fsMod = require('fs');
        const pathMod = require('path');
        const fileName = `showcase-${mode}-${th}.webp`;
        const assetPath = pathMod.join(__dirname, 'assets', fileName);
        if (fsMod.existsSync(assetPath)) {
          const uri = `data:image/webp;base64,${fsMod.readFileSync(assetPath).toString('base64')}`;
          _showcaseRuntimeDataUriCache.set(cacheKey, uri);
          return uri;
        }
      } catch { }
    }
    const fallbackInline = SHOWCASE_PREVIEW_DATA_URIS[mode]?.[th === 'light' ? 'dark' : 'light'] || '';
    return fallbackInline;
  }

  const COMPACT_PALETTE = Object.freeze({
    dark: Object.freeze({
      messages: '#338CED',
      assistant: '#338CED',
      user: '#5CA6F8',
      toolResults: '#E76624',
      systemTools: '#E76624',
      mcpTools: '#00A888',
      tools: '#00A888',
      system: '#D28E05',
      mcpInstructions: '#95959D',
      memoryFiles: '#ACACB4',
      injection: '#95959D',
      skills: '#ACACB4',
      other: '#82828B',
      unaccounted: '#686872',
      deferred: '#5E5E66',
      free: '#2B2B30',
      ok: '#2FBF71',
      warn: '#E0A028',
      bad: '#E5534B'
    }),
    light: Object.freeze({
      messages: '#2563EB',
      assistant: '#2563EB',
      user: '#3B82F6',
      toolResults: '#D95A1B',
      systemTools: '#D95A1B',
      mcpTools: '#008A70',
      tools: '#008A70',
      system: '#B57700',
      mcpInstructions: '#6B7280',
      memoryFiles: '#828A97',
      injection: '#6B7280',
      skills: '#828A97',
      other: '#71717A',
      unaccounted: '#9CA3AF',
      deferred: '#94A3B8',
      free: '#E4E4E7',
      ok: '#15803D',
      warn: '#B45309',
      bad: '#DC2626'
    })
  });

  const COMPACT_QUOTA_TIER_COLORS = Object.freeze({
    gemini: Object.freeze({
      dark: Object.freeze({
        full: '#22C55E',
        used_20: '#2DD4BF',
        used_40: '#FACC15',
        used_50_60: '#FB923C',
        used_80_plus: '#EF4444',
        exhausted: '#EF4444',
        unknown: '#686872',
        accent: '#22C55E'
      }),
      light: Object.freeze({
        full: '#16A34A',
        used_20: '#0D9488',
        used_40: '#CA8A04',
        used_50_60: '#EA580C',
        used_80_plus: '#DC2626',
        exhausted: '#DC2626',
        unknown: '#9CA3AF',
        accent: '#16A34A'
      })
    }),
    claude: Object.freeze({
      dark: Object.freeze({
        full: '#FDBA74',
        used_20: '#F59E0B',
        used_40: '#F97316',
        used_50_60: '#D9480F',
        used_80_plus: '#F43F5E',
        exhausted: '#EF4444',
        unknown: '#686872',
        accent: '#FB923C'
      }),
      light: Object.freeze({
        full: '#FB923C',
        used_20: '#D97706',
        used_40: '#EA580C',
        used_50_60: '#B93815',
        used_80_plus: '#E11D48',
        exhausted: '#DC2626',
        unknown: '#9CA3AF',
        accent: '#EA580C'
      })
    })
  });

  const QUOTA_5H_WINDOW_MS = 5 * 3600_000;
  const QUOTA_WEEKLY_WINDOW_MS = 7 * 86400_000;
  const QUOTA_PACE_WINDOW_TOLERANCE_MS = 5 * 60_000;
  const QUOTA_PACE_OVERPACE_THRESHOLD_PCT = 105;
  const QUOTA_PACE_MIN_EARLY_MS = 60_000;
  const QUOTA_DEFAULT_STALE_MS = 180_000;
  const QUOTA_SEGMENT_COUNT = 10;

  const COMPACT_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      sectionContext: '上下文',
      sectionQuota: '额度',
      modeCompact: '精简模式',
      modeCompactDesc: '只看上下文和额度',
      modeFull: '完整模式',
      modeFullDesc: '全部卡片、图表、多账号',
      backToFull: '完整模式',
      backToFullTitle: '一键切换回完整模式并恢复原有布局',
      usedPrefix: '已使用',
      unknown: '未知',
      chipReported: '实报',
      chipReportedTip: '数据来自宿主或服务端实际返回用量',
      chipEstimated: '估算',
      chipEstimatedTip: '服务端尚未返回实际用量，当前采用本地估算',
      chipUnknown: '未知',
      chipUnknownTip: '当前会话尚未采集到有效上下文用量',
      catMessages: '消息',
      catAssistant: '助手消息',
      catUser: '用户消息',
      catToolResults: '工具结果',
      catTools: '工具定义',
      catSystemTools: '系统工具',
      catMcpTools: 'MCP 工具',
      catMcpInstructions: 'MCP 服务器指令',
      catMemoryFiles: '记忆文件',
      catSystem: '系统提示词',
      catInjection: '注入与规则',
      catSkills: '技能',
      catOther: '其他',
      catUnaccounted: '未归因',
      deferredTitle: '延迟加载（未计入已占用）',
      deferredMcpLabel: 'MCP 工具（延迟加载）',
      deferredSuffix: '未计入已占用',
      invMcpTools: 'MCP 工具',
      invMemoryFiles: '记忆文件 · 本机扫描',
      invDeferredMcp: 'MCP 工具（延迟加载）',
      invShowAll: '展开其余 {n} 项',
      fileViewerBack: '返回',
      fileViewerOpen: '打开',
      fileViewerOpened: '已打开',
      fileViewerOpenedAsText: '已以纯文本安全打开',
      fileViewerOpenBlocked: '出于安全考虑已禁止直接运行可执行文件',
      fileViewerOpenUncBlocked: '出于安全考虑已拦截远程网络路径',
      fileViewerOpenFailed: '无法打开该文件',
      fileViewerReveal: '在文件夹中显示',
      fileViewerLoading: '正在读取文件…',
      fileViewerTruncated: '文件较大，仅显示前 1 MB（共 {size}）',
      fileViewerNotFound: '文件已删除或已移动',
      fileViewerPermissionDenied: '没有读取此文件的权限',
      fileViewerOutsideRoot: '路径超出允许的扫描目录，已拒绝读取',
      fileViewerReadFailed: '无法读取文件内容',
      fileViewerOpenAria: '查看 {name} 内容',
      fileViewerRevealed: '已在文件夹中显示',
      fileViewerEmpty: '（空文件）',
      pluginsMenuLabel: 'Context Viewer 完整面板',
      pluginsMenuActive: '已打开',
      distanceToCompaction: '距离自动压缩',
      availableSpace: '可用空间',
      compactionLineHost: '压缩线 {val} · 宿主阈值',
      compactionLineObs: '压缩线 ≈ {val} · 观测估算',
      compactionLineUnlearned: '压缩线：发生过一次确认压缩后显示',
      nearCompactionTurns: '约 {n} 轮后自动压缩. 较早的工具结果会被概括，重要信息请先让助手记下来.',
      nearCompactionNoTurns: '即将自动压缩. 较早的工具结果会被概括，重要信息请先让助手记下来.',
      nearHardCapWarn: '已接近窗口上限，尚未学到压缩线，后续请求可能被拒绝.',
      detailItemsCount: '{n} 项',
      detailDenomWindow: '分母：窗口上限 {val}',
      detailDenomUsed: '分母：当前已用 {val}',
      detailSourceHostDb: '来源：官方分段',
      detailSourceReported: '来源：宿主实报',
      detailSourceLocalScan: '本机扫描 · 未确认加载',
      popoverMoreSuffix: '项',
      popoverCollapseMore: '收起',
      detailSourceEstimated: '来源：本地估算',
      detailSourceUnaccounted: '来源：未归因残差',
      detailSourceDeferred: '来源：延迟加载',
      detailRawEstimateHint: '原始估算 {val}',
      quota5h: '5H',
      quota7d: '7D',
      quotaSharedPool: '共享池',
      quotaEnterpriseSharedHint: '企业席位共享配额池',
      quotaEnterprisePaygHint: '按 Token API 费率计费',
      quotaLow: '偏低',
      quotaCritical: '极低',
      quotaExhausted: '已耗尽',
      quotaForecastDepleteInline: '按本周期速度，约 {t}后用完',
      quotaForecastSafeDetail: '预计重置时剩余约 {pct}%',
      quotaForecastEarlyBy: '比重置早 {t}',
      quotaForecastDepleteAtLabel: '预计耗尽',
      quotaForecastResetAtLabel: '周期重置',
      quotaForecastEarlyLabel: '提前耗时',
      quotaForecastTitleOver: '耗尽预测',
      quotaForecastTitleSafe: '周期预测',
      quotaResetIn: '{t}后重置',
      quotaResetUnknown: '重置时间未知',
      quotaAutoSwitchHint: '低于 {pct}% 自动切号',
      quotaUpdatedAgo: '{t}更新',
      quotaJustNow: '刚刚',
      quotaAutoOff: '自动查询已关闭',
      quotaStale: '数据陈旧',
      quotaError: '刷新失败',
      quotaUnauth: '未登录',
      quotaNoPerm: '无权限',
      quotaEmpty: '暂无可用额度池',
      quotaRefresh: '刷新',
      quotaRefreshing: '刷新中…',
      quotaCooldown: '冷却中',
      expandHint: '点击或按回车展开明细',
      topbarContextLabel: '上下文',
      topbarFullBtn: '完整',
      topbarFullTitle: '切回完整模式',
      turnNearCompactPill: '约 {n} 轮后压缩',
      turnSoonCompactPill: '即将自动压缩',
      turnHardCapPill: '已接近窗口上限，可能被拒绝',
      turnCompactingText: '正在自动压缩上下文…',
      turnCompactedBadge: '已压缩',
      turnCompactedReleased: '释放 {val}',
      turnCompactedHoverHint: '压缩后第一轮的缓存命中率通常会明显下降，这是正常现象.',
      overviewSwitchLabel: '精简',
      overviewSwitchToCompactTip: '开启右侧概览精简模式',
      overviewSwitchToFullTip: '当前为精简模式，点击切回完整模式',
      autoCompactLabel: '自动压缩阈值',
      autoCompactAuto: '自动',
      autoCompactOff: '自动',
      autoCompactMenuOff: '自动',
      autoCompactImmediateTag: '将立即压缩',
      autoCompactHintOff: '设置越低，消耗上下文越少，会更早地总结较早的消息.',
      autoCompactHintOn: '达到 {val} ({pct}%) 时自动发送 /compact 总结较早消息.',
      autoCompactCustomLabel: '自定义…',
      autoCompactCustomRangeHint: '50-99%',
      autoCompactCustomPlaceholder: '82% 或 42万',
      autoCompactCustomInvalid: '请输入 50%-99% 或有效 Token',
      autoCompactCustomPreview: '约 {val} ({pct}%)',
      autoCompactApply: '确定',
      manualCompactBtn: '压缩会话',
      manualCompactBusy: '压缩中…',
      manualCompactTitle: '向当前会话发送官方 /compact 命令',
      compactFooterDist: '距自动压缩还剩 {val}',
      compactFooterAutoPct: '达到 {pct}% 自动压缩',
      compactFooterReached: '已达自动压缩阈值',
      compactFooterFree: '可用空间 {val}',
      ctxLenTitle: '模型上下文长度',
      ctxLenScopeModel: '当前模型',
      ctxLenScopeUnified: '全局统一',
      ctxLenPresetDefault: '默认',
      ctxLenPresetModelMax: '模型上限',
      ctxLenPresetModelMaxShort: '上限',
      ctxLenPresetDynamic: '动态跟随',
      ctxLenCustomPlaceholder: '自定义 (16K-2M)',
      ctxLenSave: '保存',
      ctxLenApplyUnlock: '保存并解锁',
      ctxLenRestore: '还原底座',
      ctxLenRestart: '重启生效',
      ctxLenBusy: '处理中…',
      ctxLenRestoredRestart: '已还原底座默认限制，重启客户端生效.',
      ctxLenRestored: '已还原底座默认限制.',
      timeSoon: '即将',
      timeAgoMin: '{m} 分钟前',
      timeAgoHour: '{h} 小时前',
      timeAgoDay: '{d} 天前',
      durDayHour: '{d} 天 {h} 小时',
      durDay: '{d} 天',
      durHourMin: '{h} 小时 {m} 分',
      durHour: '{h} 小时',
      durMin: '{m} 分钟',
      modeGuideBadge: '新入口',
      modeGuideTitle: '随时切换精简与完整视图',
      modeGuideDesc: '点击右上角此图标，可在精简侧栏与完整看板间一键切换.',
      modeGuideGotIt: '知道了',
      modeGuideCloseAria: '关闭引导提示',
      headerSwitchFull: '完整模式',
      showcaseTitle: '选择适合你的会话监控模式',
      showcaseSubtitle: '提供 12 卡实时动态完整面板与轻量精简模式，两种视图随时一键互切.',
      showcaseCloseAria: '关闭模式选择引导',
      showcaseCurrentBadge: '当前模式',
      showcaseCompactTitle: '精简模式',
      showcaseCompactTag: '嵌入原生概览右栏',
      showcaseCompactBullet1: '嵌入原生概览右栏，不遮挡对话与代码区',
      showcaseCompactBullet2: '同屏掌握上下文构成、97% 压缩线与 5H/7D 额度预测',
      showcaseCompactBullet3: '专注日常编码，支持直点记忆与规则清单预览',
      showcaseCompactUseBtn: '使用精简模式',
      showcaseCompactKeepBtn: '保持精简模式',
      showcaseFullTitle: '完整模式',
      showcaseFullTag: '12 卡动态仪器台',
      showcaseFullBullet1: '12 张实时动态仪器画布与 4 套场景预设，专注单会话深钻',
      showcaseFullBullet2: '支持像素级磁吸拉伸、拖拽换位与单卡全屏视图',
      showcaseFullBullet3: '6 类画布跨图刷选联动，点击文件与规则即可原地预览源码',
      showcaseFullUseBtn: '使用完整模式',
      showcaseFullKeepBtn: '保持完整模式',
      showcaseFooterHint: '随时可通过宿主顶栏切换图标、面板顶栏 [⇄ 精简/完整模式] 按钮或插件设置页互切.',
      weeklyPacingWarn: '{pace}x · 预计提前 {hours}h 耗尽',
      cacheWarmPill: '缓存保温 {t}',
      cacheExpiringPill: '<1m 即将冷失效',
      cacheColdPill: '缓存已冷',
      cacheColdRewarmTip: '缓存已冷 · 直接续聊需重热 ~{tok} 写缓存, 建议先 /compact 或复制交接词',
      ballastSummary: '固定底座 {ballast} ({pct}%) · 会话净增 {net}',
      ballastHeavyBadge: '底座偏重 {pct}%',
      ballastTopTip: '常驻底座占用 Top: {items}'
    }),
    'zh-TW': Object.freeze({
      sectionContext: '上下文',
      sectionQuota: '額度',
      modeCompact: '精簡模式',
      modeCompactDesc: '只看上下文與額度',
      modeFull: '完整模式',
      modeFullDesc: '全部卡片、圖表、多帳號',
      backToFull: '完整模式',
      backToFullTitle: '一鍵切換回完整模式並恢復原有版面',
      usedPrefix: '已使用',
      unknown: '未知',
      chipReported: '實報',
      chipReportedTip: '資料來自宿主或伺服器實際回傳用量',
      chipEstimated: '估算',
      chipEstimatedTip: '伺服器尚未回傳實際用量，目前採用本地估算',
      chipUnknown: '未知',
      chipUnknownTip: '目前工作階段尚未採集到有效上下文用量',
      catMessages: '訊息',
      catAssistant: '助手訊息',
      catUser: '使用者訊息',
      catToolResults: '工具結果',
      catTools: '工具定義',
      catSystemTools: '系統工具',
      catMcpTools: 'MCP 工具',
      catMcpInstructions: 'MCP 伺服器指令',
      catMemoryFiles: '記憶檔案',
      catSystem: '系統提示詞',
      catInjection: '注入與規則',
      catSkills: '技能',
      catOther: '其他',
      catUnaccounted: '未歸因',
      deferredTitle: '延遲載入（未計入已佔用）',
      deferredMcpLabel: 'MCP 工具（延遲載入）',
      deferredSuffix: '未計入已佔用',
      invMcpTools: 'MCP 工具',
      invMemoryFiles: '記憶檔案 · 本機掃描',
      invDeferredMcp: 'MCP 工具（延遲載入）',
      invShowAll: '展開其餘 {n} 項',
      fileViewerBack: '返回',
      fileViewerOpen: '開啟',
      fileViewerOpened: '已開啟',
      fileViewerOpenedAsText: '已以純文字安全開啟',
      fileViewerOpenBlocked: '出於安全考量已禁止直接執行可執行檔',
      fileViewerOpenUncBlocked: '出於安全考量已攔截遠端網路路徑',
      fileViewerOpenFailed: '無法開啟該檔案',
      fileViewerReveal: '在資料夾中顯示',
      fileViewerLoading: '正在讀取檔案…',
      fileViewerTruncated: '檔案較大，僅顯示前 1 MB（共 {size}）',
      fileViewerNotFound: '檔案已刪除或已移動',
      fileViewerPermissionDenied: '沒有讀取此檔案的權限',
      fileViewerOutsideRoot: '路徑超出允許的掃描目錄，已拒絕讀取',
      fileViewerReadFailed: '無法讀取檔案內容',
      fileViewerOpenAria: '檢視 {name} 內容',
      fileViewerRevealed: '已在資料夾中顯示',
      fileViewerEmpty: '（空檔案）',
      pluginsMenuLabel: 'Context Viewer 完整面板',
      pluginsMenuActive: '已開啟',
      distanceToCompaction: '距離自動壓縮',
      availableSpace: '可用空間',
      compactionLineHost: '壓縮線 {val} · 宿主閾值',
      compactionLineObs: '壓縮線 ≈ {val} · 觀測估算',
      compactionLineUnlearned: '壓縮線：發生過一次確認壓縮後顯示',
      nearCompactionTurns: '約 {n} 輪後自動壓縮. 較早的工具結果會被概括，重要資訊請先讓助手記下來.',
      nearCompactionNoTurns: '即將自動壓縮. 較早的工具結果會被概括，重要資訊請先讓助手記下來.',
      nearHardCapWarn: '已接近視窗上限，尚未學到壓縮線，後續請求可能被拒絕.',
      detailItemsCount: '{n} 項',
      detailDenomWindow: '分母：視窗上限 {val}',
      detailDenomUsed: '分母：目前己用 {val}',
      detailSourceHostDb: '來源：官方分段',
      detailSourceReported: '來源：宿主實報',
      detailSourceLocalScan: '本機掃描 · 未確認載入',
      popoverMoreSuffix: '項',
      popoverCollapseMore: '收起',
      detailSourceEstimated: '來源：本地估算',
      detailSourceUnaccounted: '來源：未歸因殘差',
      detailSourceDeferred: '來源：延遲載入',
      detailRawEstimateHint: '原始估算 {val}',
      quota5h: '5H',
      quota7d: '7D',
      quotaSharedPool: '共享池',
      quotaEnterpriseSharedHint: '企業席位共享配額池',
      quotaEnterprisePaygHint: '按 Token API 費率計算',
      quotaLow: '偏低',
      quotaCritical: '極低',
      quotaExhausted: '已耗盡',
      quotaForecastDepleteInline: '按本週期速度，約 {t}後用完',
      quotaForecastSafeDetail: '預計重設時剩餘約 {pct}%',
      quotaForecastEarlyBy: '比重設早 {t}',
      quotaForecastDepleteAtLabel: '預計耗盡',
      quotaForecastResetAtLabel: '週期重設',
      quotaForecastEarlyLabel: '提前耗時',
      quotaForecastTitleOver: '耗盡預測',
      quotaForecastTitleSafe: '週期預測',
      quotaResetIn: '{t}後重設',
      quotaResetUnknown: '重設時間未知',
      quotaAutoSwitchHint: '低於 {pct}% 自動切號',
      quotaUpdatedAgo: '{t}更新',
      quotaJustNow: '剛剛',
      quotaAutoOff: '自動查詢已關閉',
      quotaStale: '資料陳舊',
      quotaError: '重新整理失敗',
      quotaUnauth: '未登入',
      quotaNoPerm: '無權限',
      quotaEmpty: '暫無可用額度池',
      quotaRefresh: '重新整理',
      quotaRefreshing: '重新整理中…',
      quotaCooldown: '冷卻中',
      expandHint: '點擊或按 Enter 展開明細',
      topbarContextLabel: '上下文',
      topbarFullBtn: '完整',
      topbarFullTitle: '切回完整模式',
      turnNearCompactPill: '約 {n} 輪後壓縮',
      turnSoonCompactPill: '即將自動壓縮',
      turnHardCapPill: '已接近視窗上限，可能被拒絕',
      turnCompactingText: '正在自動壓縮上下文…',
      turnCompactedBadge: '已壓縮',
      turnCompactedReleased: '釋放 {val}',
      turnCompactedHoverHint: '壓縮後第一輪的快取命中率通常會明顯下降，這是正常現象.',
      overviewSwitchLabel: '精簡',
      overviewSwitchToCompactTip: '開啟右側概覽精簡模式',
      overviewSwitchToFullTip: '目前為精簡模式，點擊切回完整模式',
      autoCompactLabel: '自動壓縮閾值',
      autoCompactAuto: '自動',
      autoCompactOff: '自動',
      autoCompactMenuOff: '自動',
      autoCompactImmediateTag: '將立即壓縮',
      autoCompactHintOff: '設定越低，消耗上下文越少，會更早地總結較早的訊息.',
      autoCompactHintOn: '達到 {val} ({pct}%) 時自動發送 /compact 總結較早訊息.',
      autoCompactCustomLabel: '自訂…',
      autoCompactCustomRangeHint: '50-99%',
      autoCompactCustomPlaceholder: '82% 或 42萬',
      autoCompactCustomInvalid: '請輸入 50%-99% 或有效 Token',
      autoCompactCustomPreview: '約 {val} ({pct}%)',
      autoCompactApply: '確定',
      manualCompactBtn: '壓縮工作階段',
      manualCompactBusy: '壓縮中…',
      manualCompactTitle: '向目前工作階段發送官方 /compact 指令',
      compactFooterDist: '距自動壓縮還剩 {val}',
      compactFooterAutoPct: '達到 {pct}% 自動壓縮',
      compactFooterReached: '已達自動壓縮閾值',
      compactFooterFree: '可用空間 {val}',
      ctxLenTitle: '模型上下文長度',
      ctxLenScopeModel: '目前模型',
      ctxLenScopeUnified: '全域統一',
      ctxLenPresetDefault: '預設',
      ctxLenPresetModelMax: '模型上限',
      ctxLenPresetModelMaxShort: '上限',
      ctxLenPresetDynamic: '動態跟隨',
      ctxLenCustomPlaceholder: '自訂 (16K-2M)',
      ctxLenSave: '儲存',
      ctxLenApplyUnlock: '儲存並解鎖',
      ctxLenRestore: '還原底座',
      ctxLenRestart: '重啟生效',
      ctxLenBusy: '處理中…',
      ctxLenRestoredRestart: '已還原底座預設限制，重啟用戶端生效.',
      ctxLenRestored: '已還原底座預設限制.',
      timeSoon: '即將',
      timeAgoMin: '{m} 分鐘前',
      timeAgoHour: '{h} 小時前',
      timeAgoDay: '{d} 天前',
      durDayHour: '{d} 天 {h} 小時',
      durDay: '{d} 天',
      durHourMin: '{h} 小時 {m} 分',
      durHour: '{h} 小時',
      durMin: '{m} 分鐘',
      modeGuideBadge: '新入口',
      modeGuideTitle: '隨時切換精簡與完整檢視',
      modeGuideDesc: '點擊右上角此圖示，可在精簡側欄與完整看板間一鍵切換.',
      modeGuideGotIt: '知道了',
      modeGuideCloseAria: '關閉引導提示',
      headerSwitchFull: '完整模式',
      showcaseTitle: '選擇適合你的工作階段監控模式',
      showcaseSubtitle: '提供 12 卡即時動態完整面板與輕量精簡模式，兩種檢視隨時一鍵互切.',
      showcaseCloseAria: '關閉模式選擇引導',
      showcaseCurrentBadge: '目前模式',
      showcaseCompactTitle: '精簡模式',
      showcaseCompactTag: '嵌入原生概覽右欄',
      showcaseCompactBullet1: '嵌入原生概覽右欄，不遮擋對話與程式碼區',
      showcaseCompactBullet2: '同屏掌握上下文構成、97% 壓縮線與 5H/7D 額度預測',
      showcaseCompactBullet3: '專注日常編碼，支援直點記憶與規則清單預覽',
      showcaseCompactUseBtn: '使用精簡模式',
      showcaseCompactKeepBtn: '保持精簡模式',
      showcaseFullTitle: '完整模式',
      showcaseFullTag: '12 卡動態儀器台',
      showcaseFullBullet1: '12 張即時動態儀器畫布與 4 套場景預設，專注單工作階段深鑽',
      showcaseFullBullet2: '支援像素級磁吸拉伸、拖曳換位與單卡全螢幕檢視',
      showcaseFullBullet3: '6 類畫布跨圖刷選聯動，點擊檔案與規則即可原地預覽原始碼',
      showcaseFullUseBtn: '使用完整模式',
      showcaseFullKeepBtn: '保持完整模式',
      showcaseFooterHint: '隨時可透過宿主頂欄切換圖示、面板頂欄 [⇄ 精簡/完整模式] 按鈕或外掛設定頁互切.',
      weeklyPacingWarn: '{pace}x · 預計提前 {hours}h 耗盡',
      cacheWarmPill: '快取保溫 {t}',
      cacheExpiringPill: '<1m 即將冷失效',
      cacheColdPill: '快取已冷',
      cacheColdRewarmTip: '快取已冷 · 直接續聊需重熱 ~{tok} 寫快取, 建議先 /compact 或複製交接詞',
      ballastSummary: '固定底座 {ballast} ({pct}%) · 工作階段淨增 {net}',
      ballastHeavyBadge: '底座偏重 {pct}%',
      ballastTopTip: '常駐底座佔用 Top: {items}'
    }),
    en: Object.freeze({
      sectionContext: 'Context',
      sectionQuota: 'Quota',
      modeCompact: 'Compact mode',
      modeCompactDesc: 'Context and quota only',
      modeFull: 'Full mode',
      modeFullDesc: 'All cards, charts, multi-account',
      backToFull: 'Full mode',
      backToFullTitle: 'Switch back to full mode and restore previous layout',
      usedPrefix: 'Used',
      unknown: 'Unknown',
      chipReported: 'Reported',
      chipReportedTip: 'Actual usage reported by host or server',
      chipEstimated: 'Estimated',
      chipEstimatedTip: 'Using local estimate before server reports usage',
      chipUnknown: 'Unknown',
      chipUnknownTip: 'No valid context usage sampled yet',
      catMessages: 'Messages',
      catAssistant: 'Assistant messages',
      catUser: 'User messages',
      catToolResults: 'Tool results',
      catTools: 'Tool definitions',
      catSystemTools: 'System tools',
      catMcpTools: 'MCP tools',
      catMcpInstructions: 'MCP instructions',
      catMemoryFiles: 'Memory files',
      catSystem: 'System prompt',
      catInjection: 'Injections & rules',
      catSkills: 'Skills',
      catOther: 'Other',
      catUnaccounted: 'Unattributed',
      deferredTitle: 'Deferred (not counted in used)',
      deferredMcpLabel: 'MCP tools (deferred)',
      deferredSuffix: 'not counted',
      invMcpTools: 'MCP tools',
      invMemoryFiles: 'Memory files · Local scan',
      invDeferredMcp: 'MCP tools (deferred)',
      invShowAll: 'Show {n} more',
      fileViewerBack: 'Back',
      fileViewerOpen: 'Open',
      fileViewerOpened: 'Opened',
      fileViewerOpenedAsText: 'Opened safely as plain text',
      fileViewerOpenBlocked: 'Direct execution of executable files is blocked for safety',
      fileViewerOpenUncBlocked: 'Remote network paths are blocked for safety',
      fileViewerOpenFailed: 'Unable to open file',
      fileViewerReveal: 'Reveal in Folder',
      fileViewerLoading: 'Reading file…',
      fileViewerTruncated: 'Large file: showing first 1 MB ({size} total)',
      fileViewerNotFound: 'File was deleted or moved',
      fileViewerPermissionDenied: 'Permission denied to read this file',
      fileViewerOutsideRoot: 'Blocked: path resolves outside scanned directory',
      fileViewerReadFailed: 'Failed to read file content',
      fileViewerOpenAria: 'View {name}',
      fileViewerRevealed: 'Revealed in folder',
      fileViewerEmpty: '(Empty file)',
      pluginsMenuLabel: 'Context Viewer Full Panel',
      pluginsMenuActive: 'Open',
      distanceToCompaction: 'Until auto-compact',
      availableSpace: 'Available space',
      compactionLineHost: 'Compact at {val} · Host threshold',
      compactionLineObs: 'Compact ≈ {val} · Observed',
      compactionLineUnlearned: 'Compact line: shown after 1 confirmed compaction',
      nearCompactionTurns: 'Auto-compact in ~{n} turns. Older tool results will be summarized.',
      nearCompactionNoTurns: 'Auto-compact soon. Older tool results will be summarized.',
      nearHardCapWarn: 'Near window limit with no learned compact line; requests may be rejected.',
      detailItemsCount: '{n} items',
      detailDenomWindow: 'Denominator: window {val}',
      detailDenomUsed: 'Denominator: used {val}',
      detailSourceHostDb: 'Source: host breakdown',
      detailSourceReported: 'Source: host reported',
      detailSourceLocalScan: 'Local scan · not confirmed loaded',
      popoverMoreSuffix: 'more',
      popoverCollapseMore: 'Show less',
      detailSourceEstimated: 'Source: local estimate',
      detailSourceUnaccounted: 'Source: unattributed residual',
      detailSourceDeferred: 'Source: deferred load',
      detailRawEstimateHint: 'Raw estimate {val}',
      quota5h: '5H',
      quota7d: '7D',
      quotaSharedPool: 'Shared',
      quotaEnterpriseSharedHint: 'Enterprise shared seat pool',
      quotaEnterprisePaygHint: 'Billed per token at API pricing',
      quotaLow: 'Low',
      quotaCritical: 'Critical',
      quotaExhausted: 'Exhausted',
      quotaForecastDepleteInline: 'At current pace, runs out in ~{t}',
      quotaForecastSafeDetail: 'Est. ~{pct}% left at reset',
      quotaForecastEarlyBy: '{t} before reset',
      quotaForecastDepleteAtLabel: 'Est. depleted',
      quotaForecastResetAtLabel: 'Cycle reset',
      quotaForecastEarlyLabel: 'Earlier by',
      quotaForecastTitleOver: 'Depletion forecast',
      quotaForecastTitleSafe: 'Cycle forecast',
      quotaResetIn: 'Resets in {t}',
      quotaResetUnknown: 'Reset time unknown',
      quotaAutoSwitchHint: 'Auto-switch below {pct}%',
      quotaUpdatedAgo: 'Updated {t}',
      quotaJustNow: 'just now',
      quotaAutoOff: 'Auto query off',
      quotaStale: 'Stale',
      quotaError: 'Refresh failed',
      quotaUnauth: 'Not signed in',
      quotaNoPerm: 'No access',
      quotaEmpty: 'No quota pool available',
      quotaRefresh: 'Refresh',
      quotaRefreshing: 'Refreshing…',
      quotaCooldown: 'Cooldown',
      expandHint: 'Click or press Enter to expand details',
      topbarContextLabel: 'Context',
      topbarFullBtn: 'Full',
      topbarFullTitle: 'Switch to full mode',
      turnNearCompactPill: 'Compact in ~{n} turns',
      turnSoonCompactPill: 'Auto-compact soon',
      turnHardCapPill: 'Near window cap, may be rejected',
      turnCompactingText: 'Auto-compacting context…',
      turnCompactedBadge: 'Compacted',
      turnCompactedReleased: 'Freed {val}',
      turnCompactedHoverHint: 'Cache hit rate typically drops on the first turn after compaction.',
      overviewSwitchLabel: 'Compact',
      overviewSwitchToCompactTip: 'Switch to compact Overview mode',
      overviewSwitchToFullTip: 'Compact mode active, click to restore full mode',
      autoCompactLabel: 'Auto-compact threshold',
      autoCompactAuto: 'Auto',
      autoCompactOff: 'Auto',
      autoCompactMenuOff: 'Auto',
      autoCompactImmediateTag: 'Compacts immediately',
      autoCompactHintOff: 'Lower threshold uses less context and summarizes earlier messages sooner.',
      autoCompactHintOn: 'Auto-sends /compact at {val} ({pct}%) to summarize earlier messages.',
      autoCompactCustomLabel: 'Custom…',
      autoCompactCustomRangeHint: '50-99%',
      autoCompactCustomPlaceholder: '82% or 400K',
      autoCompactCustomInvalid: 'Enter 50%-99% or valid tokens',
      autoCompactCustomPreview: '≈ {val} ({pct}%)',
      autoCompactApply: 'Set',
      manualCompactBtn: 'Compact',
      manualCompactBusy: 'Compacting…',
      manualCompactTitle: 'Send native /compact command to current session',
      compactFooterDist: '{val} until auto-compact',
      compactFooterAutoPct: 'Auto-compact at {pct}%',
      compactFooterReached: 'Auto-compact threshold reached',
      compactFooterFree: '{val} available',
      ctxLenTitle: 'Model context length',
      ctxLenScopeModel: 'Current model',
      ctxLenScopeUnified: 'Unified',
      ctxLenPresetDefault: 'Default',
      ctxLenPresetModelMax: 'Max',
      ctxLenPresetModelMaxShort: 'Max',
      ctxLenPresetDynamic: 'Dynamic',
      ctxLenCustomPlaceholder: 'Custom (16K-2M)',
      ctxLenSave: 'Save',
      ctxLenApplyUnlock: 'Save & unlock',
      ctxLenRestore: 'Restore',
      ctxLenRestart: 'Restart',
      ctxLenBusy: 'Working…',
      ctxLenRestoredRestart: 'Restored default host limit. Restart client to apply.',
      ctxLenRestored: 'Restored default host limit.',
      timeSoon: 'soon',
      timeAgoMin: '{m}m ago',
      timeAgoHour: '{h}h ago',
      timeAgoDay: '{d}d ago',
      durDayHour: '{d}d {h}h',
      durDay: '{d}d',
      durHourMin: '{h}h {m}m',
      durHour: '{h}h',
      durMin: '{m}m',
      modeGuideBadge: 'New',
      modeGuideTitle: 'Switch Compact & Full views',
      modeGuideDesc: 'Click this top-right icon anytime to switch between the compact sidebar and full dashboard.',
      modeGuideGotIt: 'Got it',
      modeGuideCloseAria: 'Dismiss tip',
      headerSwitchFull: 'Full mode',
      showcaseTitle: 'Choose your session monitoring mode',
      showcaseSubtitle: '12-card live instrument deck alongside the lightweight compact sidebar. Switch anytime with one click.',
      showcaseCloseAria: 'Close mode selector',
      showcaseCurrentBadge: 'Current',
      showcaseCompactTitle: 'Compact mode',
      showcaseCompactTag: 'Embedded in native Overview',
      showcaseCompactBullet1: 'Lives inside the native Overview pane without covering chat or code',
      showcaseCompactBullet2: 'Shows context breakdown, 97% compaction line, and 5H/7D quota pace together',
      showcaseCompactBullet3: 'Low-distraction daily coding view with clickable memory & rule items',
      showcaseCompactUseBtn: 'Use Compact mode',
      showcaseCompactKeepBtn: 'Keep Compact mode',
      showcaseFullTitle: 'Full mode',
      showcaseFullTag: '12-card live instrument deck',
      showcaseFullBullet1: '12 live canvases and 4 presets focused purely on deep single-session telemetry',
      showcaseFullBullet2: 'Snap-edge resizing, drag reordering, and single-card fullscreen drilldown',
      showcaseFullBullet3: 'Cross-chart brush linking across 6 canvas types plus in-place source preview',
      showcaseFullUseBtn: 'Use Full mode',
      showcaseFullKeepBtn: 'Keep Full mode',
      showcaseFooterHint: 'Switch anytime from the host top-bar icon, the panel header [⇄ Compact/Full] button, or Settings.',
      weeklyPacingWarn: '{pace}x · est. {hours}h early',
      cacheWarmPill: 'Cache warm {t}',
      cacheExpiringPill: '<1m cache expiring',
      cacheColdPill: 'Cache cold',
      cacheColdRewarmTip: 'Cache cold · continuing now re-warms ~{tok} cache write, consider /compact or copy handoff prompt',
      ballastSummary: 'Fixed base {ballast} ({pct}%) · Session net +{net}',
      ballastHeavyBadge: 'Heavy base {pct}%',
      ballastTopTip: 'Top resident base items: {items}'
    })
  });

  function resolveLang(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang);
    }
    const raw = String(lang || 'zh-CN');
    if (raw === 'zh-TW' || /^zh[-_](tw|hk|mo|hant)/i.test(raw)) return 'zh-TW';
    if (/^en/i.test(raw)) return 'en';
    return 'zh-CN';
  }

  function getCopy(lang) {
    const norm = resolveLang(lang);
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(norm, COMPACT_I18N, 'compactRightPane');
    }
    return COMPACT_I18N[norm] || COMPACT_I18N['zh-CN'];
  }

  function fmtTpl(tpl, params) {
    let out = String(tpl || '');
    if (!params) return out;
    for (const [k, v] of Object.entries(params)) {
      out = out.split(`{${k}}`).join(String(v ?? ''));
    }
    return out;
  }

  function resolveKernelXrayApi() {
    if (typeof globalThis !== 'undefined' && globalThis.__AGKernelXray) {
      return globalThis.__AGKernelXray;
    }
    if (typeof require === 'function' && typeof __dirname === 'string') {
      try {
        const mod = require('./kernel-xray.js');
        if (mod) return mod;
      } catch { }
    }
    return null;
  }

  function resolveMetricsSpecApi() {
    if (typeof globalThis !== 'undefined' && globalThis.__AGMetricsSpec) {
      return globalThis.__AGMetricsSpec;
    }
    if (typeof require === 'function' && typeof __dirname === 'string') {
      try {
        const mod = require('../../lib/meter-metrics-spec.js');
        if (mod) return mod;
      } catch { }
    }
    return null;
  }

  function formatCompactTopbarKernelSummary(kxSnap, cacheMetrics, lang = 'zh-CN') {
    const baseText = kxSnap?.isRunning
      ? String(kxSnap?.activeActionText || '')
      : String(kxSnap?.readySummaryText || '');
    if (!kxSnap || !cacheMetrics || !cacheMetrics.shortText) {
      return { text: baseText, tooltip: baseText };
    }
    if (kxSnap.isRunning) {
      const tipParts = [baseText, cacheMetrics.tooltip].filter(Boolean);
      return { text: baseText, tooltip: tipParts.join('\n') };
    }
    const bareCacheRe = /(?:缓存|快取|cache)\s+\d+(?:\.\d+)?%/i;
    const text = bareCacheRe.test(baseText)
      ? baseText.replace(bareCacheRe, cacheMetrics.shortText)
      : (baseText ? `${baseText} · ${cacheMetrics.shortText}` : cacheMetrics.shortText);
    const tipParts = [text, cacheMetrics.tooltip].filter(Boolean);
    return { text, tooltip: tipParts.join('\n') };
  }

  function toFiniteNonNeg(v) {
    if (v === null || v === undefined || typeof v === 'boolean') return null;
    if (typeof v === 'string' && !v.trim()) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function toPositive(v) {
    const n = toFiniteNonNeg(v);
    return n !== null && n > 0 ? n : null;
  }

  function toEpochMs(v) {
    if (v === null || v === undefined || typeof v === 'boolean') return null;
    if (typeof v === 'number') {
      if (!Number.isFinite(v) || v <= 0) return null;
      return v < 1e11 ? Math.round(v * 1000) : Math.round(v);
    }
    if (typeof v === 'string') {
      const s = v.trim();
      if (!s) return null;
      const num = Number(s);
      if (Number.isFinite(num) && num > 0) {
        return num < 1e11 ? Math.round(num * 1000) : Math.round(num);
      }
      const parsed = Date.parse(s);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
    return null;
  }

  function normalizeCompactWindowKey(raw, bucketId = '') {
    const low = String(raw || '').trim().toLowerCase();
    if (low === 'weekly' || low === '7d' || low === '7day' || low === '7_day' || low === 'week') return 'weekly';
    if (low === '5h' || low === 'five_hour' || low === 'five-hour' || low === '5hour' || low === '5_hour' || low === 'fivehour') return '5h';
    const bid = String(bucketId || '').trim().toLowerCase();
    if (bid) {
      if (bid.includes('weekly') || bid.includes('7d') || bid.includes('7day')) return 'weekly';
      if (bid.includes('5h') || bid.includes('five_hour') || bid.includes('five-hour') || bid.includes('5hour')) return '5h';
    }
    return '';
  }

  function formatTokensDisplay(val, lang = 'zh-CN', opts = {}) {
    const n = toFiniteNonNeg(val);
    const norm = resolveLang(lang);
    const copy = getCopy(norm);
    if (n === null) return opts.dashWhenMissing ? '—' : copy.unknown;
    if (n === 0) return '0';
    if (norm === 'zh-CN' || norm === 'zh-TW') {
      const unitWan = norm === 'zh-TW' ? '萬' : '万';
      const unitYi = norm === 'zh-TW' ? '億' : '亿';
      if (n >= 1e8) return `${(n / 1e8).toFixed(2).replace(/\.?0+$/, '')}${unitYi}`;
      if (n >= 1e4) {
        const wan = n / 1e4;
        const formatted = wan >= 100 ? Math.round(wan).toString() : wan.toFixed(1);
        return `${formatted}${unitWan}`;
      }
      return Math.round(n).toLocaleString('en-US');
    }
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.00$/, '').replace(/\.0$/, '')}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '')}K`;
    return Math.round(n).toLocaleString('en-US');
  }

  function formatAutoCompactThresholdTokens(val, lang = 'zh-CN') {
    const n = toPositive(val);
    if (n === null) return '';
    const norm = resolveLang(lang);
    if (norm === 'zh-CN' || norm === 'zh-TW') {
      const unitWan = norm === 'zh-TW' ? '萬' : '万';
      if (n >= 1e4) {
        const wan = n / 1e4;
        if (Math.abs(wan - Math.round(wan)) < 0.05) return `${Math.round(wan)}${unitWan}`;
        return `${wan.toFixed(1).replace(/\.0$/, '')}${unitWan}`;
      }
      return Math.round(n).toLocaleString('en-US');
    }
    if (n >= 1e6) {
      const m = n / 1e6;
      if (Math.abs(m - Math.round(m)) < 0.02) return `${Math.round(m)}M`;
      return `${m.toFixed(1).replace(/\.0$/, '')}M`;
    }
    if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
    return Math.round(n).toLocaleString('en-US');
  }

  function buildAutoCompactPresets(limitTokens, usedTokens, lang = 'zh-CN') {
    const lim = toPositive(limitTokens);
    const used = toFiniteNonNeg(usedTokens);
    const usedPct = (lim && used !== null) ? (used / lim) * 100 : null;
    if (!lim) {
      return [95, 85, 75, 60].map((pct) => ({
        pct,
        tokens: null,
        label: `${pct}%`,
        willCompactNow: false
      }));
    }
    let candidates;
    if (lim >= 900000) {
      const top = Math.min(Math.floor((lim * 0.98) / 50000) * 50000, Math.round((lim * 0.95) / 50000) * 50000);
      candidates = [Math.max(850000, top), 800000, 650000, 500000];
    } else if (lim >= 450000) {
      candidates = [480000, 400000, 350000, 300000];
    } else if (lim >= 240000) {
      candidates = [240000, 200000, 170000, 140000];
    } else if (lim >= 150000) {
      candidates = [180000, 160000, 140000, 110000];
    } else {
      candidates = [0.95, 0.80, 0.70, 0.55].map((r) => Math.max(1000, Math.round((lim * r) / 1000) * 1000));
    }
    const seenPct = new Set();
    const out = [];
    for (const tok of candidates) {
      if (!(tok > 0 && tok <= lim)) continue;
      const pct = Math.max(50, Math.min(99, Math.round((tok / lim) * 100)));
      if (seenPct.has(pct)) continue;
      seenPct.add(pct);
      out.push({
        pct,
        tokens: tok,
        label: formatAutoCompactThresholdTokens(tok, lang),
        willCompactNow: Boolean(usedPct !== null && usedPct >= pct)
      });
    }
    out.sort((a, b) => b.pct - a.pct);
    return out;
  }

  function parseAutoCompactCustomInput(rawInput, limitTokens) {
    const text = String(rawInput ?? '').trim().replace(/[,_\s]/g, '');
    if (!text) return { ok: false, reason: 'empty' };
    const lim = toPositive(limitTokens);

    const pctMatch = text.match(/^(\d+(?:\.\d+)?)%$/);
    if (pctMatch) {
      const pct = Math.round(Number(pctMatch[1]));
      if (!Number.isInteger(pct) || pct < 50 || pct > 99) return { ok: false, reason: 'range' };
      return { ok: true, pct, tokens: lim ? Math.round((lim * pct) / 100) : null };
    }

    const unitMatch = text.match(/^(\d+(?:\.\d+)?)(万|萬|w|k|m)$/i);
    if (unitMatch) {
      if (!lim) return { ok: false, reason: 'no_limit' };
      const num = Number(unitMatch[1]);
      const unit = unitMatch[2].toLowerCase();
      const mult = (unit === 'm') ? 1e6 : ((unit === 'k') ? 1e3 : 1e4);
      const tok = Math.round(num * mult);
      const pct = Math.round((tok / lim) * 100);
      if (!Number.isInteger(pct) || pct < 50 || pct > 99) return { ok: false, reason: 'range' };
      return { ok: true, pct, tokens: tok };
    }

    const plainNum = Number(text);
    if (!Number.isFinite(plainNum) || plainNum <= 0) return { ok: false, reason: 'invalid' };
    if (plainNum <= 100) {
      const pct = Math.round(plainNum);
      if (!Number.isInteger(pct) || pct < 50 || pct > 99) return { ok: false, reason: 'range' };
      return { ok: true, pct, tokens: lim ? Math.round((lim * pct) / 100) : null };
    }
    if (!lim) return { ok: false, reason: 'no_limit' };
    const tok = Math.round(plainNum);
    const pct = Math.round((tok / lim) * 100);
    if (!Number.isInteger(pct) || pct < 50 || pct > 99) return { ok: false, reason: 'range' };
    return { ok: true, pct, tokens: tok };
  }

  function formatPctDisplay(pct, opts = {}) {
    const spec = resolveMetricsSpecApi();
    if (spec) {
      if (opts && opts.usedTokens !== undefined && opts.limitTokens !== undefined) {
        return spec.formatContextUsedPercent(opts.usedTokens, opts.limitTokens, opts);
      }
      if (typeof spec.formatPercentValue === 'function') {
        return spec.formatPercentValue(pct, opts);
      }
    }
    if (pct === null || pct === undefined || pct === '' || typeof pct === 'boolean' || !Number.isFinite(Number(pct))) {
      return opts.dashWhenMissing ? '—' : getCopy(opts.lang).unknown;
    }
    const n = Math.max(0, Number(pct));
    if (n === 0) return opts.zeroWithDecimal ? '0.0%' : '0%';
    if (opts.decimals === 0) return `${Math.round(n)}%`;
    const r1 = Math.round(Math.min(100, n) * 10) / 10;
    if (r1 >= 100 && opts.allowOverflow !== true) return '100%';
    if (Number.isInteger(r1) && opts.keepTrailingZero !== true) return `${r1}%`;
    return `${r1.toFixed(1)}%`;
  }

  function maskAccountEmail(rawEmail) {
    const raw = String(rawEmail || '').trim();
    if (!raw) return '';
    const at = raw.indexOf('@');
    const local = at > 0 ? raw.slice(0, at) : raw;
    if (local.length <= 2) return `${local[0] || '*'}***`;
    if (local.length <= 5) return `${local.slice(0, 2)}***${local.slice(-1)}`;
    return `${local.slice(0, 3)}***${local.slice(-3)}`;
  }

  function formatShortClockHm(tsMs) {
    const n = Number(tsMs);
    if (!Number.isFinite(n) || n <= 0) return '';
    try {
      const d = new Date(n);
      if (Number.isNaN(d.getTime())) return '';
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch {
      return '';
    }
  }

  function formatAgeText(fetchedAtMs, nowMs, lang) {
    const copy = getCopy(lang);
    const ts = Number(fetchedAtMs);
    if (!Number.isFinite(ts) || ts <= 0) return copy.unknown;
    const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
    if (diffSec < 60) return copy.quotaJustNow;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return fmtTpl(copy.timeAgoMin, { m: mins });
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return fmtTpl(copy.timeAgoHour, { h: hrs });
    const days = Math.floor(hrs / 24);
    return fmtTpl(copy.timeAgoDay, { d: days });
  }

  function formatResetCountdown(resetAtMs, nowMs, lang, fallbackCountdownText) {
    const norm = resolveLang(lang);
    const copy = getCopy(norm);
    const ts = toEpochMs(resetAtMs);
    const safeNow = toEpochMs(nowMs) ?? Date.now();
    if (ts !== null) {
      const diffMs = Math.max(0, ts - safeNow);
      const totalMin = Math.ceil(diffMs / 60000);
      if (totalMin <= 0) {
        return copy.timeSoon;
      }
      const days = Math.floor(totalMin / 1440);
      const hours = Math.floor((totalMin % 1440) / 60);
      const mins = totalMin % 60;
      if (days > 0) {
        return hours > 0 ? fmtTpl(copy.durDayHour, { d: days, h: hours }) : fmtTpl(copy.durDay, { d: days });
      }
      if (hours > 0) {
        if (norm === 'zh-CN' || norm === 'zh-TW') {
          return fmtTpl(copy.durHourMin, { h: hours, m: String(mins).padStart(2, '0') });
        }
        return mins > 0 ? fmtTpl(copy.durHourMin, { h: hours, m: mins }) : fmtTpl(copy.durHour, { h: hours });
      }
      return fmtTpl(copy.durMin, { m: mins });
    }
    const fb = String(fallbackCountdownText || '').trim();
    return fb || '';
  }

  function formatForecastDuration(durationMs, lang) {
    const ms = Number(durationMs);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    const copy = getCopy(lang);
    const totalMin = Math.max(1, Math.round(ms / 60_000));
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) {
      return hours > 0 ? fmtTpl(copy.durDayHour, { d: days, h: hours }) : fmtTpl(copy.durDay, { d: days });
    }
    if (hours > 0) {
      return mins > 0 ? fmtTpl(copy.durHourMin, { h: hours, m: mins }) : fmtTpl(copy.durHour, { h: hours });
    }
    return fmtTpl(copy.durMin, { m: mins });
  }

  function formatLocalForecastTime(tsMs, nowMs, lang) {
    const ts = Number(tsMs);
    if (!Number.isFinite(ts) || ts <= 0) return '';
    try {
      const target = new Date(ts);
      const ref = new Date(Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now());
      if (Number.isNaN(target.getTime())) return '';
      const hh = String(target.getHours()).padStart(2, '0');
      const mm = String(target.getMinutes()).padStart(2, '0');
      const sameDay = !Number.isNaN(ref.getTime())
        && target.getFullYear() === ref.getFullYear()
        && target.getMonth() === ref.getMonth()
        && target.getDate() === ref.getDate();
      if (sameDay) return `${hh}:${mm}`;
      const mo = String(target.getMonth() + 1).padStart(2, '0');
      const da = String(target.getDate()).padStart(2, '0');
      return `${mo}-${da} ${hh}:${mm}`;
    } catch {
      return '';
    }
  }

  function normalizeModelKey(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const base = s.split(/\s*[·•]\s*/)[0].trim();
    return (base || s).toLowerCase().replace(/\s+/g, ' ');
  }

  function computeMedian(nums) {
    const arr = (Array.isArray(nums) ? nums : [])
      .map(Number)
      .filter(n => Number.isFinite(n) && n > 0)
      .sort((a, b) => a - b);
    if (!arr.length) return null;
    const mid = Math.floor(arr.length / 2);
    if (arr.length % 2 === 1) return Math.round(arr[mid]);
    return Math.round((arr[mid - 1] + arr[mid]) / 2);
  }

  function buildCompactionBucketKey(modelKey, windowTokens) {
    const mk = normalizeModelKey(modelKey);
    const wt = toPositive(windowTokens);
    if (!mk || !wt) return '';
    return `${mk}::${Math.round(wt)}`;
  }

  function createCompactionLineStore(opts = {}) {
    const storageKey = opts.storageKey || COMPACTION_OBS_STORAGE_KEY;
    const storage = opts.storage !== undefined
      ? opts.storage
      : (typeof localStorage !== 'undefined' ? localStorage : null);
    const onPersist = typeof opts.onPersist === 'function' ? opts.onPersist : null;
    const buckets = new Map();

    const sanitizeRecord = (rec) => {
      if (!rec || typeof rec !== 'object') return null;
      const beforeTokens = toPositive(rec.beforeTokens);
      const afterTokens = toFiniteNonNeg(rec.afterTokens);
      const windowTokens = toPositive(rec.windowTokens);
      const modelKey = normalizeModelKey(rec.modelKey);
      const sessionId = String(rec.sessionId || '').trim();
      const eventKey = String(rec.eventKey || '').trim();
      if (!beforeTokens || afterTokens === null || afterTokens >= beforeTokens || !windowTokens || !modelKey || !sessionId || !eventKey) {
        return null;
      }
      return {
        eventKey,
        sessionId,
        modelKey,
        windowTokens: Math.round(windowTokens),
        beforeTokens: Math.round(beforeTokens),
        afterTokens: Math.round(afterTokens),
        releasedTokens: Math.max(0, Math.round(beforeTokens - afterTokens)),
        timestamp: Number.isFinite(Number(rec.timestamp)) && Number(rec.timestamp) > 0 ? Number(rec.timestamp) : Date.now()
      };
    };

    const loadObject = (rawObj, optsLoad = {}) => {
      if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) return;
      const src = rawObj.buckets && typeof rawObj.buckets === 'object' ? rawObj.buckets : rawObj;
      for (const [bk, list] of Object.entries(src)) {
        if (!bk || !Array.isArray(list)) continue;
        for (const item of list) {
          const s = sanitizeRecord(item);
          if (!s) continue;
          const expectedKey = buildCompactionBucketKey(s.modelKey, s.windowTokens);
          if (!expectedKey) continue;
          const existing = buckets.get(expectedKey) || [];
          if (existing.some(it => it.eventKey === s.eventKey)) continue;
          const merged = existing.concat([s]);
          merged.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
          buckets.set(expectedKey, merged.slice(-MAX_OBS_PER_BUCKET));
        }
      }
      while (buckets.size > MAX_OBS_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        buckets.delete(oldestKey);
      }
    };

    if (opts.initialData) {
      loadObject(opts.initialData);
    } else if (storage && typeof storage.getItem === 'function') {
      try {
        const raw = storage.getItem(storageKey);
        if (raw) loadObject(JSON.parse(raw));
      } catch { }
    }

    const toJSON = () => {
      const out = {};
      for (const [k, v] of buckets.entries()) {
        out[k] = v.slice(-MAX_OBS_PER_BUCKET);
      }
      return { schemaVersion: 1, updatedAt: new Date().toISOString(), buckets: out };
    };

    const persist = () => {
      const payload = toJSON();
      if (storage && typeof storage.setItem === 'function') {
        try { storage.setItem(storageKey, JSON.stringify(payload)); } catch { }
      }
      if (onPersist) {
        try { onPersist(payload); } catch { }
      }
      return payload;
    };

    const recordObservation = (obs = {}) => {
      if (!obs || obs.confirmed !== true) return { recorded: false, reason: 'unconfirmed' };
      if (obs.modelSwitched === true) return { recorded: false, reason: 'model_switched' };
      if (obs.crossSession === true) return { recorded: false, reason: 'cross_session' };
      if (obs.prevSessionId && obs.sessionId && String(obs.prevSessionId).trim() !== String(obs.sessionId).trim()) {
        return { recorded: false, reason: 'cross_session' };
      }
      if (obs.prevModelKey && obs.modelKey && normalizeModelKey(obs.prevModelKey) !== normalizeModelKey(obs.modelKey)) {
        return { recorded: false, reason: 'model_switched' };
      }
      if (obs.prevWindowTokens && obs.windowTokens && Math.round(Number(obs.prevWindowTokens)) !== Math.round(Number(obs.windowTokens))) {
        return { recorded: false, reason: 'window_changed' };
      }
      const clean = sanitizeRecord(obs);
      if (!clean) return { recorded: false, reason: 'invalid_payload' };
      const key = buildCompactionBucketKey(clean.modelKey, clean.windowTokens);
      const list = buckets.get(key) || [];
      if (list.some(it => it.eventKey === clean.eventKey)) {
        return { recorded: false, reason: 'duplicate_event', bucketKey: key };
      }
      list.push(clean);
      const trimmed = list.slice(-MAX_OBS_PER_BUCKET);
      buckets.set(key, trimmed);
      while (buckets.size > MAX_OBS_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        buckets.delete(oldestKey);
      }
      persist();
      return {
        recorded: true,
        bucketKey: key,
        sampleCount: trimmed.length,
        medianTokens: computeMedian(trimmed.map(it => it.beforeTokens))
      };
    };

    const getObservations = (modelKey, windowTokens) => {
      const key = buildCompactionBucketKey(modelKey, windowTokens);
      if (!key) return [];
      return (buckets.get(key) || []).map(x => ({ ...x }));
    };

    const getThreshold = ({ modelKey, windowTokens, hostThresholdTokens = null } = {}) => {
      const wt = toPositive(windowTokens);
      const hostTh = toPositive(hostThresholdTokens);
      if (hostTh !== null && (wt === null || hostTh <= wt)) {
        return {
          tokens: Math.round(hostTh),
          source: 'host',
          sampleCount: 0,
          samples: [],
          pctOfWindow: wt ? Math.min(100, (hostTh / wt) * 100) : null
        };
      }
      const list = getObservations(modelKey, wt);
      if (!list.length) {
        return {
          tokens: null,
          source: 'none',
          sampleCount: 0,
          samples: [],
          pctOfWindow: null
        };
      }
      const med = computeMedian(list.map(it => it.beforeTokens));
      if (med === null) {
        return {
          tokens: null,
          source: 'none',
          sampleCount: 0,
          samples: [],
          pctOfWindow: null
        };
      }
      const clampedMed = wt ? Math.min(wt, med) : med;
      return {
        tokens: clampedMed,
        source: 'observed_median',
        sampleCount: list.length,
        samples: list,
        pctOfWindow: wt ? Math.min(100, (clampedMed / wt) * 100) : null
      };
    };

    const mergeExternalData = (rawObj) => {
      loadObject(rawObj, { merge: true });
    };

    return {
      recordObservation,
      getObservations,
      getThreshold,
      mergeExternalData,
      toJSON,
      clear() {
        buckets.clear();
        persist();
      }
    };
  }

  function computeCompactionForecast(input = {}) {
    const usedTokens = toFiniteNonNeg(input.usedTokens);
    const limitTokens = toPositive(input.limitTokens);
    const lineInfo = input.compactionLine && typeof input.compactionLine === 'object'
      ? input.compactionLine
      : { tokens: null, source: 'none', sampleCount: 0, pctOfWindow: null };
    const lineTokens = toPositive(lineInfo.tokens);

    const windowRemainingTokens = (usedTokens !== null && limitTokens !== null)
      ? Math.max(0, Math.round(limitTokens - usedTokens))
      : null;
    const windowRemainingPct = (windowRemainingTokens !== null && limitTokens !== null)
      ? (windowRemainingTokens / limitTokens) * 100
      : null;

    const distanceToCompactionTokens = (usedTokens !== null && lineTokens !== null)
      ? Math.max(0, Math.round(lineTokens - usedTokens))
      : null;
    const distanceToCompactionPctOfWindow = (distanceToCompactionTokens !== null && limitTokens !== null)
      ? (distanceToCompactionTokens / limitTokens) * 100
      : null;
    const distanceRatioToLine = (distanceToCompactionTokens !== null && lineTokens !== null && lineTokens > 0)
      ? (distanceToCompactionTokens / lineTokens)
      : null;

    const isNearCompaction = Boolean(
      lineTokens !== null
      && usedTokens !== null
      && distanceRatioToLine !== null
      && distanceRatioToLine <= 0.15
    );

    const isNearWindowHardCap = Boolean(
      lineTokens === null
      && usedTokens !== null
      && limitTokens !== null
      && (usedTokens / limitTokens) >= 0.95
    );

    const turnsSource = Array.isArray(input.annotatedTurns)
      ? input.annotatedTurns
      : (Array.isArray(input.recentTurns) ? input.recentTurns : []);
    const ordered = turnsSource.slice().sort((a, b) => {
      const ra = a?.record || a || {};
      const rb = b?.record || b || {};
      const sa = Number.isInteger(ra.stepIndex) ? ra.stepIndex : Number.MAX_SAFE_INTEGER;
      const sb = Number.isInteger(rb.stepIndex) ? rb.stepIndex : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return (Number(ra.timestamp) || 0) - (Number(rb.timestamp) || 0);
    });
    const lastFive = ordered.slice(-5);
    const positiveDeltas = [];
    for (const item of lastFive) {
      const cmp = item?.comparison || item;
      if (!cmp || cmp.comparable !== true) continue;
      const d = Number(cmp.delta);
      if (Number.isFinite(d) && d > 0) {
        positiveDeltas.push(d);
      }
    }

    let avgPositiveGrowth = null;
    let estimatedTurnsLeft = null;
    if (positiveDeltas.length >= 2) {
      avgPositiveGrowth = positiveDeltas.reduce((s, v) => s + v, 0) / positiveDeltas.length;
      if (distanceToCompactionTokens !== null && avgPositiveGrowth > 0) {
        estimatedTurnsLeft = distanceToCompactionTokens === 0
          ? 1
          : Math.max(1, Math.ceil(distanceToCompactionTokens / avgPositiveGrowth));
      }
    }

    return {
      hasCompactionLine: lineTokens !== null,
      compactionLineTokens: lineTokens,
      compactionLineSource: lineInfo.source || 'none',
      compactionLineSampleCount: Number(lineInfo.sampleCount || 0),
      compactionLinePctOfWindow: lineTokens !== null && limitTokens !== null
        ? Math.min(100, (lineTokens / limitTokens) * 100)
        : (lineInfo.pctOfWindow ?? null),
      windowRemainingTokens,
      windowRemainingPct,
      distanceToCompactionTokens,
      distanceToCompactionPctOfWindow,
      distanceRatioToLine,
      isNearCompaction,
      isNearWindowHardCap,
      positiveGrowthSamples: positiveDeltas.length,
      avgPositiveGrowth: avgPositiveGrowth !== null ? Math.round(avgPositiveGrowth) : null,
      estimatedTurnsLeft
    };
  }

  function normalizeCategoryKey(rawKey) {
    const k = String(rawKey || '').trim().toLowerCase();
    if (k === 'system' || k === 'systemprompt' || k === 'system prompt') return 'system';
    if (k === 'tools' || k === 'definitions' || k === 'tooldefs' || k === 'tooldefinitions') return 'tools';
    if (k === 'mcp' || k === 'mcp tools' || k === 'mcptools') return 'mcp';
    if (k === 'user' || k === 'usermessages') return 'user';
    if (k === 'assistant' || k === 'thinking') return 'assistant';
    if (k === 'toolresults' || k === 'tool_result' || k === 'toolcalls') return 'toolResults';
    if (k === 'skills' || k === 'skill') return 'skills';
    if (k === 'injection' || k === 'injections' || k === 'summaries' || k === 'rules' || k === 'plugins' || k === 'subagents') return 'injection';
    return 'other';
  }

  function classifyDbMessageChild(label) {
    const raw = String(label || '');
    const idx = raw.lastIndexOf(': ');
    const type = String(idx >= 0 ? raw.slice(idx + 2) : raw).trim().toUpperCase();
    if (type.includes('USER_INPUT') || type.includes('USER')) return 'user';
    if (type.includes('CHECKPOINT')) return 'injection';
    if (type.includes('ERROR') || type.includes('TOOL')) return 'toolResults';
    return 'assistant';
  }

  function isDeferredGroupLabel(label) {
    const s = String(label || '').toLowerCase();
    return /\bdeferred\b|延迟加载|延遲載入|lazy[\s_-]?load/i.test(s);
  }

  function isTimelineForSession(timeline, sessionId) {
    if (!timeline || typeof timeline !== 'object') return false;
    const cleanSid = String(sessionId || '').trim().toLowerCase();
    if (!cleanSid) return true;
    const tlSid = String(
      timeline.cascadeId
      || timeline.sessionId
      || timeline.conversationId
      || timeline.route
      || ''
    ).trim().toLowerCase();
    if (!tlSid) return true;
    return tlSid === cleanSid;
  }

  function resolveUnifiedSessionContext(input = {}) {
    const sessionId = String(input.sessionId || input.rpDetail?.sessionId || '').trim() || null;
    const rpDetail = input.rpDetail || null;
    const latest = input.latest || null;
    const hostUsage = input.hostContextWindowUsage || null;
    const tokenUsage = input.tokenUsage || null;
    const rawTimeline = input.sessionTimeline || null;
    const timelineMatched = rawTimeline ? isTimelineForSession(rawTimeline, sessionId) : false;
    const matchedTimeline = timelineMatched ? rawTimeline : null;

    const rawDbContext = input.dbContext !== undefined
      ? input.dbContext
      : (matchedTimeline?.contextFromDb || matchedTimeline?.dbContext || null);
    const envInventory = input.envInventory !== undefined
      ? input.envInventory
      : (matchedTimeline?.contextEnvInventory || null);

    const isPostCompactEstimate = Boolean(
      rpDetail?.isPostCompactEstimate
      || (latest?.compacted && toFiniteNonNeg(latest?.actual) === null && toFiniteNonNeg(latest?.postCompactEstimate) !== null)
    );

    const rawDbGroups = Array.isArray(rawDbContext?.groups) ? rawDbContext.groups : [];
    const dbReportedTotal = toFiniteNonNeg(rawDbContext?.usedTokens)
      ?? rawDbGroups.reduce((s, g) => s + (toFiniteNonNeg(g?.tokens) ?? 0), 0);

    let usedTokens = null;
    let usedSource = 'unavailable';
    if (isPostCompactEstimate) {
      usedTokens = toFiniteNonNeg(latest?.postCompactEstimate) ?? toFiniteNonNeg(rpDetail?.usedTokens);
      usedSource = 'estimated';
    } else if (toFiniteNonNeg(latest?.actual) !== null) {
      usedTokens = toFiniteNonNeg(latest.actual);
      usedSource = 'reported';
    } else if (toFiniteNonNeg(rpDetail?.usedTokens) !== null) {
      usedTokens = toFiniteNonNeg(rpDetail.usedTokens);
      usedSource = rpDetail.usedSource || 'reported';
    } else if (toFiniteNonNeg(rawDbContext?.usedTokens) !== null) {
      usedTokens = toFiniteNonNeg(rawDbContext.usedTokens);
      usedSource = 'reported';
    } else if (toFiniteNonNeg(hostUsage?.used) !== null) {
      usedTokens = toFiniteNonNeg(hostUsage.used);
      usedSource = 'reported';
    } else if (toFiniteNonNeg(latest?.postCompactEstimate) !== null) {
      usedTokens = toFiniteNonNeg(latest.postCompactEstimate);
      usedSource = 'estimated';
    } else if (toFiniteNonNeg(latest?.estimate) !== null) {
      usedTokens = toFiniteNonNeg(latest.estimate);
      usedSource = 'estimated';
    } else if (toFiniteNonNeg(tokenUsage?.used) !== null) {
      usedTokens = toFiniteNonNeg(tokenUsage.used);
      usedSource = 'reported';
    }

    const dbContextIsStalePreCompact = Boolean(
      isPostCompactEstimate
      && usedTokens !== null
      && dbReportedTotal > Math.max(usedTokens * 1.2, usedTokens + 15000)
    );
    const dbContext = dbContextIsStalePreCompact ? null : rawDbContext;

    const limitTokens = toPositive(
      latest?.budget
      ?? latest?.serviceLimit
      ?? rpDetail?.limitTokens
      ?? dbContext?.maxTokens
      ?? hostUsage?.limit
      ?? tokenUsage?.limit
      ?? input.windowTokens
    );
    const usedPct = (usedTokens !== null && limitTokens !== null)
      ? (usedTokens / limitTokens) * 100
      : null;

    return {
      sessionId,
      usedTokens,
      usedSource,
      limitTokens,
      usedPct,
      isPostCompactEstimate,
      dbContextIsStalePreCompact,
      dbContext,
      envInventory,
      timelineMatched,
      matchedTimeline
    };
  }

  function buildConversationDetailsContextFromModel(ctxModel, opts = {}) {
    const model = ctxModel && typeof ctxModel === 'object' ? ctxModel : {};
    return {
      used: model.usedTokens ?? null,
      limit: model.limitTokens ?? null,
      usedPct: model.usedPct ?? null,
      unifiedRows: Array.isArray(model.rows) ? model.rows : [],
      unifiedDeferred: Array.isArray(model.deferredItems) ? model.deferredItems : [],
      groups: [],
      estimates: [],
      threshold: opts.threshold,
      automatic: Boolean(opts.automatic),
      canCompact: Boolean(opts.canCompact)
    };
  }

  function buildCompactContextModel(input = {}) {
    const lang = resolveLang(input.lang);
    const copy = getCopy(lang);
    const theme = input.theme === 'light' ? 'light' : 'dark';
    const pal = COMPACT_PALETTE[theme];

    const rpDetail = input.rpDetail || null;
    const latest = input.latest || null;
    const unified = resolveUnifiedSessionContext(input);
    const isPostCompactEstimate = unified.isPostCompactEstimate;
    const usedTokens = unified.usedTokens;
    const usedSource = unified.usedSource;
    const limitTokens = unified.limitTokens;
    const usedPct = unified.usedPct;

    const deferredItems = [];
    const envInv = unified.envInventory && typeof unified.envInventory === 'object' ? unified.envInventory : null;
    const loadedMcpNames = new Set();
    const loadedMcpList = [];
    const buckets = {
      user: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      assistant: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      toolResults: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      systemTools: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      mcpTools: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      mcpInstructions: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      memoryFiles: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      toolsCombined: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      system: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      injection: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      skills: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] },
      other: { tokens: 0, count: 0, hasData: false, source: 'estimated', children: [] }
    };

    let hasReliableToolSourceSplit = false;
    let breakdownSourceKind = 'unavailable';

    const dbGroups = Array.isArray(unified.dbContext?.groups) ? unified.dbContext.groups : [];
    if (dbGroups.length > 0) {
      breakdownSourceKind = 'host_db';
      let sawMcpGroup = false;
      let sawSysToolsGroup = false;
      const mcpToolExactByFullName = new Map();
      const mcpToolExactByShortName = new Map();
      if (Array.isArray(envInv?.mcpTools)) {
        for (const mt of envInv.mcpTools) {
          if (!mt || !mt.itemId) continue;
          const fn = String(mt.fullName || '').trim().toLowerCase();
          if (fn) {
            mcpToolExactByFullName.set(fn, mcpToolExactByFullName.has(fn) ? null : mt);
          }
          const sn = String(mt.tool || '').trim().toLowerCase();
          if (sn) {
            mcpToolExactByShortName.set(sn, mcpToolExactByShortName.has(sn) ? null : mt);
          }
        }
      }
      const resolveUniqueMcpToolItem = (rawName) => {
        const k = String(rawName || '').trim().toLowerCase();
        if (!k) return null;
        if (mcpToolExactByFullName.has(k)) return mcpToolExactByFullName.get(k) || null;
        if (mcpToolExactByShortName.has(k)) return mcpToolExactByShortName.get(k) || null;
        return null;
      };
      const hasToolsMcpChildren = dbGroups.some((g) => {
        const l = String(g?.label || '').trim().toLowerCase();
        return (l === 'tools' || l === 'system tools')
          && Array.isArray(g?.children)
          && g.children.some((c) => /^mcp_/i.test(String(c?.label || '').trim()));
      });
      for (const grp of dbGroups) {
        if (!grp) continue;
        const lbl = String(grp.label || '').trim();
        const tok = toFiniteNonNeg(grp.tokens) ?? 0;
        const children = Array.isArray(grp.children) ? grp.children : [];
        if (grp.deferred === true || isDeferredGroupLabel(lbl)) {
          if (tok > 0) {
            deferredItems.push({
              key: `deferred:${lbl.toLowerCase().replace(/\s+/g, '_')}`,
              label: lbl || copy.deferredTitle,
              tokens: Math.round(tok),
              count: children.length || 1,
              source: 'deferred'
            });
          }
          continue;
        }
        const low = lbl.toLowerCase();
        if (low === 'chat messages' || low === 'messages') {
          if (children.length > 0) {
            let sumChild = 0;
            for (const ch of children) {
              const ct = toFiniteNonNeg(ch?.tokens) ?? 0;
              sumChild += ct;
              const ck = classifyDbMessageChild(ch?.label);
              buckets[ck].tokens += ct;
              buckets[ck].count += 1;
              buckets[ck].hasData = true;
              buckets[ck].source = 'host_db';
            }
            const residual = Math.max(0, tok - sumChild);
            if (residual > 0) {
              buckets.assistant.tokens += residual;
              buckets.assistant.count += 1;
              buckets.assistant.hasData = true;
              buckets.assistant.source = 'host_db';
            }
          } else {
            buckets.assistant.tokens += tok;
            buckets.assistant.count += 1;
            buckets.assistant.hasData = true;
            buckets.assistant.source = 'host_db';
          }
        } else if (low === 'mcp tools') {

          const onlyServerRoster = children.length > 0
            && children.every((c) => /^mcp_servers$/i.test(String(c?.label || '').trim()));
          if (onlyServerRoster && hasToolsMcpChildren) {
            buckets.mcpInstructions.tokens += tok;
            buckets.mcpInstructions.count += (envInv?.mcpInstructions?.length || children.length || 1);
            buckets.mcpInstructions.hasData = true;
            buckets.mcpInstructions.source = 'host_db';
            if (Array.isArray(envInv?.mcpInstructions) && envInv.mcpInstructions.length > 0) {
              for (const ins of envInv.mcpInstructions) {
                buckets.mcpInstructions.children.push({
                  key: `mcp_ins:${ins.server}:${ins.itemId || ''}`,
                  label: ins.name || ins.server,
                  meta: ins.server || '',
                  itemId: ins.itemId || '',
                  itemKind: 'mcp_instruction',
                  color: pal.mcpInstructions,
                  tokens: Math.round(toFiniteNonNeg(ins.estimatedTokens) ?? 0),
                  count: 0,
                  source: 'estimated'
                });
              }
            }
          } else {
            sawMcpGroup = true;
            buckets.mcpTools.tokens += tok;
            buckets.mcpTools.count += (children.length || (tok > 0 ? 1 : 0));
            buckets.mcpTools.hasData = true;
            buckets.mcpTools.source = 'host_db';
            for (const ch of children) {
              const cn = String(ch?.label || '').trim();
              const ct = Math.round(toFiniteNonNeg(ch?.tokens) ?? 0);
              if (cn) {
                const matchedTool = resolveUniqueMcpToolItem(cn);
                loadedMcpNames.add(cn.toLowerCase());
                loadedMcpList.push({
                  name: cn,
                  meta: matchedTool?.server || '',
                  itemId: matchedTool?.itemId || '',
                  tokens: ct
                });
                buckets.mcpTools.children.push({
                  key: `mcp:${cn}`,
                  label: cn,
                  meta: matchedTool?.server || '',
                  itemId: matchedTool?.itemId || '',
                  itemKind: matchedTool?.itemId ? 'mcp_tool' : '',
                  color: pal.mcpTools,
                  tokens: ct,
                  count: 0,
                  source: 'host_db'
                });
              }
            }
          }
        } else if (low === 'tools' || low === 'system tools') {
          sawSysToolsGroup = true;
          if (hasToolsMcpChildren && children.length > 0) {
            let sysSum = 0;
            let mcpSum = 0;
            for (const ch of children) {
              const cn = String(ch?.label || '').trim();
              const ct = Math.round(toFiniteNonNeg(ch?.tokens) ?? 0);
              if (/^mcp_/i.test(cn)) {
                sawMcpGroup = true;
                mcpSum += ct;
                buckets.mcpTools.tokens += ct;
                buckets.mcpTools.count += 1;
                buckets.mcpTools.hasData = true;
                buckets.mcpTools.source = 'host_db';
                const matchedTool = resolveUniqueMcpToolItem(cn);
                loadedMcpNames.add(cn.toLowerCase());
                loadedMcpList.push({
                  name: cn,
                  meta: matchedTool?.server || '',
                  itemId: matchedTool?.itemId || '',
                  tokens: ct
                });
                buckets.mcpTools.children.push({
                  key: `mcp:${cn}`,
                  label: cn,
                  meta: matchedTool?.server || '',
                  itemId: matchedTool?.itemId || '',
                  itemKind: matchedTool?.itemId ? 'mcp_tool' : '',
                  color: pal.mcpTools,
                  tokens: ct,
                  count: 0,
                  source: 'host_db'
                });
              } else {
                sysSum += ct;
                buckets.systemTools.tokens += ct;
                buckets.systemTools.count += 1;
                buckets.systemTools.hasData = true;
                buckets.systemTools.source = 'host_db';
                if (cn) {
                  buckets.systemTools.children.push({
                    key: `systool:${cn}`,
                    label: cn,
                    color: pal.systemTools,
                    tokens: ct,
                    count: 0,
                    source: 'host_db'
                  });
                }
              }
            }
            const residual = Math.max(0, tok - sysSum - mcpSum);
            if (residual > 0) {
              buckets.systemTools.tokens += residual;
              buckets.systemTools.hasData = true;
              buckets.systemTools.source = 'host_db';
            }
          } else {
            buckets.systemTools.tokens += tok;
            buckets.systemTools.count += (children.length || (tok > 0 ? 1 : 0));
            buckets.systemTools.hasData = true;
            buckets.systemTools.source = 'host_db';
            for (const ch of children) {
              const cn = String(ch?.label || '').trim();
              const ct = Math.round(toFiniteNonNeg(ch?.tokens) ?? 0);
              if (cn) {
                buckets.systemTools.children.push({
                  key: `systool:${cn}`,
                  label: cn,
                  color: pal.systemTools,
                  tokens: ct,
                  count: 0,
                  source: 'host_db'
                });
              }
            }
          }
        } else if (low === 'system prompt') {
          buckets.system.tokens += tok;
          buckets.system.count += (children.length || (tok > 0 ? 1 : 0));
          buckets.system.hasData = true;
          buckets.system.source = 'host_db';
          for (const ch of children) {
            const cn = String(ch?.label || '').trim();
            const ct = Math.round(toFiniteNonNeg(ch?.tokens) ?? 0);
            if (cn) {
              buckets.system.children.push({
                key: `sys:${cn}`,
                label: cn,
                color: pal.system,
                tokens: ct,
                count: 0,
                source: 'host_db'
              });
            }
          }
        } else if (low === 'skills') {
          buckets.skills.tokens += tok;
          buckets.skills.count += (envInv?.skillsCount || children.length || (tok > 0 ? 1 : 0));
          buckets.skills.hasData = true;
          buckets.skills.source = 'host_db';
          if (Array.isArray(envInv?.skills) && envInv.skills.length > 0 && buckets.skills.children.length === 0) {
            for (const sk of envInv.skills) {
              if (!sk || !sk.name) continue;
              buckets.skills.children.push({
                key: `skill:${sk.scope || ''}:${sk.name}:${sk.itemId || ''}`,
                label: sk.name,
                meta: sk.scope || '',
                itemId: sk.itemId || '',
                itemKind: sk.itemId ? 'skill' : '',
                color: pal.skills,
                tokens: Math.round(toFiniteNonNeg(sk.estimatedTokens) ?? 0),
                count: 0,
                source: 'estimated'
              });
            }
          }
        } else if (low === 'rules') {

          buckets.memoryFiles.tokens += tok;
          buckets.memoryFiles.hasData = true;
          buckets.memoryFiles.source = 'host_db';

          const isAggregateRuleShell = children.length === 1
            && /^(?:user_rules|rules)$/i.test(String(children[0]?.label || '').trim());
          const specificHostChildren = isAggregateRuleShell
            ? []
            : children.filter(ch => String(ch?.label || '').trim().length > 0);
          const dbLoadedRules = Array.isArray(unified.dbContext?.loadedRules)
            ? unified.dbContext.loadedRules.filter(lr => lr && String(lr.label || '').trim().length > 0)
            : [];

          if (specificHostChildren.length > 0) {
            buckets.memoryFiles.count = specificHostChildren.length;
            for (const ch of specificHostChildren) {
              const cn = String(ch?.label || '').trim();
              const ct = Math.round(toFiniteNonNeg(ch?.tokens) ?? 0);
              buckets.memoryFiles.children.push({
                key: `mem:db:${cn}`,
                label: cn,
                color: pal.memoryFiles,
                tokens: ct,
                count: 0,
                source: 'host_db'
              });
            }
          } else if (dbLoadedRules.length > 0) {
            buckets.memoryFiles.count = dbLoadedRules.length;
            for (const lr of dbLoadedRules) {
              const cn = String(lr.label || '').trim();
              const scopeRaw = String(lr.scope || '').trim();
              const scopeMeta = scopeRaw && scopeRaw !== 'user' ? scopeRaw.replace(/^plugin:/, '') : '';
              const ct = Math.round(toFiniteNonNeg(lr.tokens) ?? 0);
              buckets.memoryFiles.children.push({
                key: `mem:loaded:${scopeRaw || 'user'}:${cn}:${lr.itemId || ''}`,
                label: cn,
                meta: scopeMeta,
                itemId: lr.itemId || '',
                itemKind: lr.itemId ? 'memory' : '',
                color: pal.memoryFiles,
                tokens: ct,
                count: 0,
                source: 'host_db'
              });
            }
          } else if (Array.isArray(envInv?.memoryFiles) && envInv.memoryFiles.length > 0) {
            buckets.memoryFiles.count = envInv.memoryFiles.length;
            for (const mf of envInv.memoryFiles) {
              const scopeMeta = mf.scope && mf.scope !== 'user' ? mf.scope.replace(/^plugin:/, '') : '';
              buckets.memoryFiles.children.push({
                key: `mem:${mf.scope || 'user'}:${mf.name}:${mf.itemId || ''}`,
                label: mf.name,
                meta: scopeMeta,
                itemId: mf.itemId || '',
                itemKind: mf.itemId ? 'memory' : '',
                color: pal.memoryFiles,
                tokens: Math.round(toFiniteNonNeg(mf.estimatedTokens) ?? 0),
                count: 0,
                source: 'local_scan'
              });
            }
          } else {
            buckets.memoryFiles.count += (children.length || (tok > 0 ? 1 : 0));
          }
        } else if (low === 'plugins' || low === 'subagents') {
          buckets.injection.tokens += tok;
          buckets.injection.count += (children.length || (tok > 0 ? 1 : 0));
          buckets.injection.hasData = true;
          buckets.injection.source = 'host_db';
          buckets.injection.children.push({
            key: `inj:${low}`,
            label: lbl,
            color: pal.injection,
            tokens: Math.round(tok),
            count: children.length,
            source: 'host_db'
          });
        } else {
          buckets.other.tokens += tok;
          buckets.other.count += (children.length || (tok > 0 ? 1 : 0));
          buckets.other.hasData = true;
          buckets.other.source = 'host_db';
        }
      }
      hasReliableToolSourceSplit = sawMcpGroup || (sawSysToolsGroup && sawMcpGroup);
      if (!hasReliableToolSourceSplit && sawSysToolsGroup) {
        buckets.toolsCombined.tokens = buckets.systemTools.tokens;
        buckets.toolsCombined.count = buckets.systemTools.count;
        buckets.toolsCombined.hasData = buckets.systemTools.hasData;
        buckets.toolsCombined.source = 'host_db';
        buckets.toolsCombined.children = buckets.systemTools.children;
        buckets.systemTools.tokens = 0;
        buckets.systemTools.count = 0;
        buckets.systemTools.hasData = false;
        buckets.systemTools.children = [];
      }
    } else if (input.breakdown && Array.isArray(input.breakdown.items)) {
      breakdownSourceKind = input.breakdown.source === 'host_db' ? 'host_db' : 'estimated';

      const rawItems = input.breakdown.items;
      const hasExplicitSevenCatShape = rawItems.some(it => it?.key === 'toolResults');
      for (const it of rawItems) {
        if (!it) continue;
        if (!hasExplicitSevenCatShape && it.overlapped === true) continue;
        const tok = toFiniteNonNeg(it.median ?? it.tokens) ?? 0;
        const cnt = Math.max(0, Number(it.count ?? (Array.isArray(it.entries) ? it.entries.length : 0)) || 0);
        const rawKey = String(it.key || '');
        let nk = normalizeCategoryKey(rawKey);
        if (!hasExplicitSevenCatShape && rawKey === 'tools') nk = 'toolResults';
        if (!hasExplicitSevenCatShape && rawKey === 'definitions') nk = 'tools';
        if (nk === 'tools') {
          const entries = Array.isArray(it.entries) ? it.entries : [];
          const mcpEntries = entries.filter(e => String(e?.sourceTag || '').toLowerCase() === 'mcp');
          if (mcpEntries.length > 0 && entries.length > 0) {
            const mcpTok = mcpEntries.reduce((s, e) => s + (toFiniteNonNeg(e?.tokens) ?? 0), 0);
            const boundedMcp = Math.min(tok, mcpTok);
            const sysTok = Math.max(0, tok - boundedMcp);
            buckets.mcpTools.tokens += boundedMcp;
            buckets.mcpTools.count += mcpEntries.length;
            buckets.mcpTools.hasData = true;
            buckets.mcpTools.source = breakdownSourceKind;
            buckets.systemTools.tokens += sysTok;
            buckets.systemTools.count += Math.max(0, cnt - mcpEntries.length);
            buckets.systemTools.hasData = true;
            buckets.systemTools.source = breakdownSourceKind;
            hasReliableToolSourceSplit = true;
          } else {
            buckets.toolsCombined.tokens += tok;
            buckets.toolsCombined.count += cnt;
            buckets.toolsCombined.hasData = true;
            buckets.toolsCombined.source = breakdownSourceKind;
          }
        } else if (buckets[nk]) {
          buckets[nk].tokens += tok;
          buckets[nk].count += cnt;
          buckets[nk].hasData = true;
          buckets[nk].source = breakdownSourceKind;
        }
      }
    }

    if (Array.isArray(input.deferredItems)) {
      for (const df of input.deferredItems) {
        const tok = toPositive(df?.tokens);
        if (!tok) continue;
        deferredItems.push({
          key: String(df.key || `deferred:${deferredItems.length}`),
          label: String(df.label || copy.deferredTitle),
          tokens: Math.round(tok),
          count: Math.max(1, Number(df.count || 1)),
          source: 'deferred'
        });
      }
    }

    const deferredMcpList = [];
    if (Array.isArray(envInv?.mcpTools) && envInv.mcpTools.length > 0) {
      for (const mt of envInv.mcpTools) {
        const fn = String(mt?.fullName || '').toLowerCase();
        const shortN = String(mt?.tool || '').toLowerCase();
        if (fn && loadedMcpNames.has(fn)) continue;
        if (shortN && loadedMcpNames.has(shortN)) continue;
        deferredMcpList.push({
          itemId: mt.itemId || '',
          name: mt.tool || mt.fullName,
          server: mt.server || '',
          fullName: mt.fullName || mt.tool || '',
          tokens: Math.round(toFiniteNonNeg(mt.estimatedTokens) ?? 0)
        });
      }
      const alreadyHasDeferredMcp = deferredItems.some((d) => /mcp/i.test(String(d.key || d.label || '')));
      if (!alreadyHasDeferredMcp && deferredMcpList.length > 0) {
        const deferredTokSum = deferredMcpList.reduce((s, x) => s + (x.tokens || 0), 0);
        if (deferredTokSum > 0) {
          deferredItems.push({
            key: 'deferred:mcp_tools',
            label: copy.deferredMcpLabel,
            tokens: deferredTokSum,
            count: deferredMcpList.length,
            source: 'deferred'
          });
        }
      }
    }

    const inventoryLists = [];
    if (loadedMcpList.length > 0) {
      loadedMcpList.sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
      inventoryLists.push({
        key: 'mcp_tools',
        label: copy.invMcpTools,
        count: loadedMcpList.length,
        items: loadedMcpList.map((x) => ({
          itemId: x.itemId || '',
          name: x.name,
          meta: x.meta || '',
          tokens: x.tokens
        }))
      });
    }
    if (Array.isArray(envInv?.memoryFiles) && envInv.memoryFiles.length > 0) {
      inventoryLists.push({
        key: 'memory_files',
        label: copy.invMemoryFiles,
        source: 'local_scan',
        count: envInv.memoryFiles.length,
        items: envInv.memoryFiles.map((x) => ({
          itemId: x.itemId || '',
          name: x.name,
          meta: x.scope && x.scope !== 'user' ? x.scope.replace(/^plugin:/, '') : '',
          tokens: Math.round(toFiniteNonNeg(x.estimatedTokens) ?? 0),
          source: 'local_scan'
        }))
      });
    }
    if (!buckets.mcpInstructions.hasData && Array.isArray(envInv?.mcpInstructions) && envInv.mcpInstructions.length > 0) {
      inventoryLists.push({
        key: 'mcp_instructions',
        label: copy.catMcpInstructions,
        count: envInv.mcpInstructions.length,
        items: envInv.mcpInstructions.map((x) => ({
          itemId: x.itemId || '',
          name: x.name || `${x.server || 'MCP'}/instructions.md`,
          meta: x.server || '',
          tokens: Math.round(toFiniteNonNeg(x.estimatedTokens) ?? 0)
        }))
      });
    }
    if (deferredMcpList.length > 0) {
      deferredMcpList.sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
      inventoryLists.push({
        key: 'deferred_mcp',
        label: copy.invDeferredMcp,
        count: deferredMcpList.length,
        items: deferredMcpList.map((x) => ({
          itemId: x.itemId || '',
          name: x.name,
          meta: x.server,
          tokens: x.tokens
        }))
      });
    }

    const rawRows = [];

    const msgTokens = Math.round(buckets.user.tokens + buckets.assistant.tokens);
    const msgHasData = buckets.user.hasData || buckets.assistant.hasData;
    if (msgHasData && msgTokens > 0) {
      const msgChildren = [];
      if (buckets.assistant.hasData && buckets.assistant.tokens > 0) {
        msgChildren.push({
          key: 'assistant',
          label: copy.catAssistant,
          color: pal.assistant,
          tokens: Math.round(buckets.assistant.tokens),
          count: buckets.assistant.count,
          source: buckets.assistant.source
        });
      }
      if (buckets.user.hasData && buckets.user.tokens > 0) {
        msgChildren.push({
          key: 'user',
          label: copy.catUser,
          color: pal.user,
          tokens: Math.round(buckets.user.tokens),
          count: buckets.user.count,
          source: buckets.user.source
        });
      }
      msgChildren.sort((a, b) => b.tokens - a.tokens);
      rawRows.push({
        key: 'messages',
        label: copy.catMessages,
        color: pal.messages,
        rawTokens: msgTokens,
        count: buckets.user.count + buckets.assistant.count,
        source: buckets.assistant.source === 'host_db' || buckets.user.source === 'host_db' ? 'host_db' : breakdownSourceKind,
        children: msgChildren
      });
    }

    if (buckets.toolResults.hasData && buckets.toolResults.tokens > 0) {
      rawRows.push({
        key: 'toolResults',
        label: copy.catToolResults,
        color: pal.toolResults,
        rawTokens: Math.round(buckets.toolResults.tokens),
        count: buckets.toolResults.count,
        source: buckets.toolResults.source,
        children: []
      });
    }

    if (hasReliableToolSourceSplit) {
      if (buckets.systemTools.tokens > 0) {
        const sysKids = (buckets.systemTools.children || []).slice().sort((a, b) => b.tokens - a.tokens).slice(0, 12);
        rawRows.push({
          key: 'systemTools',
          label: copy.catSystemTools,
          color: pal.systemTools,
          rawTokens: Math.round(buckets.systemTools.tokens),
          count: buckets.systemTools.count,
          source: buckets.systemTools.source,
          children: sysKids
        });
      }
      if (buckets.mcpTools.tokens > 0) {
        const mcpKids = (buckets.mcpTools.children || []).slice().sort((a, b) => b.tokens - a.tokens).slice(0, 12);
        rawRows.push({
          key: 'mcpTools',
          label: copy.catMcpTools,
          color: pal.mcpTools,
          rawTokens: Math.round(buckets.mcpTools.tokens),
          count: buckets.mcpTools.count,
          source: buckets.mcpTools.source,
          children: mcpKids
        });
      }
    } else if (buckets.toolsCombined.hasData && buckets.toolsCombined.tokens > 0) {
      const combKids = (buckets.toolsCombined.children || []).slice().sort((a, b) => b.tokens - a.tokens).slice(0, 12);
      rawRows.push({
        key: 'tools',
        label: copy.catTools,
        color: pal.tools,
        rawTokens: Math.round(buckets.toolsCombined.tokens),
        count: buckets.toolsCombined.count,
        source: buckets.toolsCombined.source,
        children: combKids
      });
    }

    if (buckets.system.hasData && buckets.system.tokens > 0) {
      const sysPromptKids = (buckets.system.children || []).slice().sort((a, b) => b.tokens - a.tokens);
      rawRows.push({
        key: 'system',
        label: copy.catSystem,
        color: pal.system,
        rawTokens: Math.round(buckets.system.tokens),
        count: buckets.system.count,
        source: buckets.system.source,
        children: sysPromptKids
      });
    }

    if (buckets.skills.hasData && buckets.skills.tokens > 0) {
      rawRows.push({
        key: 'skills',
        label: copy.catSkills,
        color: pal.skills,
        rawTokens: Math.round(buckets.skills.tokens),
        count: buckets.skills.count,
        source: buckets.skills.source,
        children: buckets.skills.children || []
      });
    }

    if (buckets.mcpInstructions.hasData && buckets.mcpInstructions.tokens > 0) {
      rawRows.push({
        key: 'mcpInstructions',
        label: copy.catMcpInstructions,
        color: pal.mcpInstructions,
        rawTokens: Math.round(buckets.mcpInstructions.tokens),
        count: buckets.mcpInstructions.count,
        source: buckets.mcpInstructions.source,
        children: buckets.mcpInstructions.children || []
      });
    }

    if (buckets.memoryFiles.hasData && buckets.memoryFiles.tokens > 0) {
      rawRows.push({
        key: 'memoryFiles',
        label: copy.catMemoryFiles,
        color: pal.memoryFiles,
        rawTokens: Math.round(buckets.memoryFiles.tokens),
        count: buckets.memoryFiles.count,
        source: buckets.memoryFiles.source,
        children: buckets.memoryFiles.children || []
      });
    }

    if (buckets.injection.hasData && buckets.injection.tokens > 0) {
      rawRows.push({
        key: 'injection',
        label: copy.catInjection,
        color: pal.injection,
        rawTokens: Math.round(buckets.injection.tokens),
        count: buckets.injection.count,
        source: buckets.injection.source,
        children: buckets.injection.children || []
      });
    }

    if (buckets.other.hasData && buckets.other.tokens > 0) {
      rawRows.push({
        key: 'other',
        label: copy.catOther,
        color: pal.other,
        rawTokens: Math.round(buckets.other.tokens),
        count: buckets.other.count,
        source: buckets.other.source,
        children: []
      });
    }

    const classifiedSum = rawRows.reduce((s, r) => s + r.rawTokens, 0);
    const estimateExceedsReported = Boolean(
      (usedSource === 'reported' || isPostCompactEstimate)
      && usedTokens !== null
      && classifiedSum > usedTokens
    );
    const unaccountedTokens = ((usedSource === 'reported' || isPostCompactEstimate) && usedTokens !== null && usedTokens > classifiedSum)
      ? Math.round(usedTokens - classifiedSum)
      : 0;

    if (unaccountedTokens > 0) {
      rawRows.push({
        key: 'unaccounted',
        label: copy.catUnaccounted,
        color: pal.unaccounted,
        rawTokens: unaccountedTokens,
        count: 0,
        source: 'unaccounted',
        children: []
      });
    }

    const effectiveUsedForScale = usedTokens !== null ? usedTokens : classifiedSum;
    const denomTokens = limitTokens || effectiveUsedForScale || null;
    const denomKind = limitTokens ? 'window' : (effectiveUsedForScale ? 'used' : 'none');

    const rows = rawRows.map((r) => {
      const scaledTokens = (estimateExceedsReported && classifiedSum > 0 && usedTokens !== null)
        ? Math.round((r.rawTokens / classifiedSum) * usedTokens)
        : r.rawTokens;
      const pctOfDenom = (denomTokens && denomTokens > 0)
        ? (scaledTokens / denomTokens) * 100
        : null;
      const barWidthPct = (limitTokens && limitTokens > 0)
        ? Math.min(100, (scaledTokens / limitTokens) * 100)
        : (effectiveUsedForScale > 0 ? Math.min(100, (scaledTokens / effectiveUsedForScale) * 100) : 0);
      const children = (r.children || []).map((ch) => {
        const chScaled = (estimateExceedsReported && classifiedSum > 0 && usedTokens !== null)
          ? Math.round((ch.tokens / classifiedSum) * usedTokens)
          : ch.tokens;
        return {
          ...ch,
          displayTokens: chScaled,
          rawTokens: ch.tokens,
          pctOfDenom: (denomTokens && denomTokens > 0) ? (chScaled / denomTokens) * 100 : null
        };
      });
      return {
        key: r.key,
        label: r.label,
        color: r.color,
        tokens: scaledTokens,
        rawTokens: r.rawTokens,
        isScaledFromEstimate: estimateExceedsReported && r.source !== 'unaccounted',
        count: r.count,
        source: r.source,
        pctOfDenom,
        barWidthPct,
        children
      };
    });

    rows.sort((a, b) => b.tokens - a.tokens || a.label.localeCompare(b.label));

    const forecast = computeCompactionForecast({
      usedTokens,
      limitTokens,
      compactionLine: input.compactionLine,
      annotatedTurns: input.annotatedTurns,
      recentTurns: rpDetail?.recentTurns
    });

    const latestRec = rpDetail?.latestRecord || null;
    const matchedTimeline = unified.matchedTimeline || null;
    const rawCalls = Array.isArray(input.calls) && input.calls.length > 0
      ? input.calls
      : (Array.isArray(matchedTimeline?.calls) ? matchedTimeline.calls : []);
    let lastDoneCall = null;
    for (let ci = rawCalls.length - 1; ci >= 0; ci--) {
      const c = rawCalls[ci];
      if (c && !c.isStreaming) {
        lastDoneCall = c;
        break;
      }
    }
    const cwNowMs = Number.isFinite(Number(input.nowMs)) ? Number(input.nowMs) : Date.now();
    const cwIsStreaming = Boolean(input.isStreaming || matchedTimeline?.isLiveStreaming);
    const cwReadTokens = toFiniteNonNeg(
      input.cacheReadTokens
      ?? lastDoneCall?.cacheReadTokens
      ?? lastDoneCall?.cacheTokens
      ?? rpDetail?.cacheReadTokens
      ?? latest?.cacheReadTokens
      ?? latest?.cacheTokens
    ) ?? 0;
    const cwWriteTokens = toFiniteNonNeg(
      input.cacheWriteTokens
      ?? lastDoneCall?.cacheWriteTokens
      ?? lastDoneCall?.cacheCreationInputTokens
      ?? lastDoneCall?.cacheCreationTokens
      ?? latest?.cacheWriteTokens
      ?? latest?.cacheCreationInputTokens
    ) ?? 0;
    const cwCallCreatedMs = lastDoneCall?.created_at ? Date.parse(lastDoneCall.created_at) : NaN;
    const cwLastCompletedAtMs = toPositive(
      input.lastCompletedAtMs
      ?? lastDoneCall?.completedAtMs
      ?? lastDoneCall?.endedAtMs
      ?? lastDoneCall?.timestamp
      ?? (Number.isFinite(cwCallCreatedMs) ? cwCallCreatedMs : null)
      ?? latestRec?.timestamp
      ?? latest?.completedAtMs
      ?? latest?.timestamp
    ) ?? 0;
    const cwInput = {
      lastCompletedAtMs: cwLastCompletedAtMs,
      contextTokens: usedTokens ?? 0,
      cacheReadTokens: cwReadTokens,
      cacheWriteTokens: cwWriteTokens,
      isStreaming: cwIsStreaming,
      ttlMs: Number.isFinite(Number(input.cacheTtlMs)) && Number(input.cacheTtlMs) > 0 ? Number(input.cacheTtlMs) : 300000
    };
    const cacheWarmth = formatCacheWarmthView(
      evalPromptCacheWarmth({ ...cwInput, nowMs: cwNowMs }),
      lang,
      cwInput
    );

    const COMPACT_BALLAST_ROW_KEYS = new Set([
      'system', 'systemTools', 'mcpTools', 'mcpInstructions', 'tools', 'memoryFiles', 'injection', 'skills'
    ]);
    let compactResidentSum = 0;
    const compactBallastItems = [];
    const compactBallastInjected = [];
    for (const r of rows) {
      if (!COMPACT_BALLAST_ROW_KEYS.has(r.key)) continue;
      compactResidentSum += Math.max(0, r.tokens || 0);
      compactBallastItems.push({ name: r.label, category: r.key, tokens: r.tokens || 0, resident: true });
      if (Array.isArray(r.children)) {
        for (const ch of r.children) {
          const chTok = Math.max(0, Math.round(Number(ch.displayTokens ?? ch.tokens ?? 0) || 0));
          if (chTok > 0 && ch.label) {
            compactBallastInjected.push({ name: ch.label, category: r.key, tokens: chTok });
          }
        }
      }
    }
    const ballastSummary = formatBallastSummaryView(
      evalHarnessBallastRatio({
        residentTokens: compactResidentSum,
        usedTokens: usedTokens ?? effectiveUsedForScale ?? 0,
        limitTokens,
        items: compactBallastItems,
        injectedItems: compactBallastInjected
      }),
      lang
    );

    const metricsSpec = resolveMetricsSpecApi();
    const effectiveCalls = rawCalls;
    const cacheMetrics = metricsSpec && typeof metricsSpec.computeDualCacheMetrics === 'function'
      ? metricsSpec.computeDualCacheMetrics({
        lang,
        calls: effectiveCalls,
        latestCall: lastDoneCall,
        latest,
        sessionTimeline: matchedTimeline,
        cacheSummary: input.cacheSummary || matchedTimeline?.cacheSummary || null,
        turnCacheHitPct: input.turnCacheHitPct,
        sessionCacheHitPct: input.sessionCacheHitPct
      })
      : null;

    const kxApi = resolveKernelXrayApi();
    let kernelXray = null;
    if (input.kernelXray && typeof input.kernelXray === 'object') {
      kernelXray = input.kernelXray;
    } else if (kxApi && typeof kxApi.buildKernelXraySnapshot === 'function') {
      try {
        kernelXray = kxApi.buildKernelXraySnapshot({
          lang,
          sessionId: rpDetail?.sessionId || input.sessionId || null,
          modelDisplay: rpDetail?.modelDisplay || latest?.model || '',
          usedTokens,
          limitTokens,
          rows,
          calls: effectiveCalls,
          sessionTimeline: matchedTimeline,
          latest,
          breakdown: input.breakdown || null,
          dbContext: unified.dbContext || null,
          cacheWarmth,
          isStreaming: Boolean(cwIsStreaming),
          nowMs: cwNowMs
        }, input.liveSignal || null);
      } catch {
        kernelXray = null;
      }
    }

    const usedPctText = (metricsSpec && typeof metricsSpec.formatContextUsedPercent === 'function' && usedTokens !== null && limitTokens !== null)
      ? metricsSpec.formatContextUsedPercent(usedTokens, limitTokens, { lang })
      : (usedPct !== null ? formatPctDisplay(usedPct, { lang }) : copy.unknown);

    return {
      lang,
      theme,
      sessionId: rpDetail?.sessionId || input.sessionId || null,
      shortSessionId: rpDetail?.shortSessionId || '',
      modelKey: rpDetail?.modelKey || normalizeModelKey(latest?.model),
      modelDisplay: rpDetail?.modelDisplay || latest?.model || copy.unknown,
      usedTokens,
      usedSource,
      limitTokens,
      limitSource: rpDetail?.limitSource || (limitTokens ? 'host_window' : 'unavailable'),
      usedPct,
      usedPctText,
      denomTokens,
      denomKind,
      estimateExceedsReported,
      classifiedSum,
      unaccountedTokens,
      hasReliableToolSourceSplit,
      breakdownSourceKind,
      rows,
      deferredItems,
      inventoryLists,
      forecast,
      cacheWarmth,
      cacheMetrics,
      ballastSummary,
      kernelXray,
      latestRequestMeta: latestRec ? {
        callId: latestRec.callId,
        stepIndex: latestRec.stepIndex,
        timestamp: latestRec.timestamp,
        createdAt: latestRec.createdAt,
        usedTokens: latestRec.usedTokens,
        windowTokens: latestRec.windowTokens,
        basis: latestRec.basis
      } : null
    };
  }

  function evalWeeklyQuotaPacing(opts = {}) {
    const core = typeof globalThis !== 'undefined' ? globalThis.__AGContextMeterCore : null;
    if (core && typeof core.computeWeeklyQuotaPacing === 'function') {
      return core.computeWeeklyQuotaPacing(opts);
    }
    const remNum = toFiniteNonNeg(opts?.remainingPct);
    const resetNum = toEpochMs(opts?.resetAtMs) ?? toEpochMs(opts?.resetTimeIso ?? opts?.resetTime ?? opts?.reset_time);
    const nowNum = toEpochMs(opts?.nowMs) ?? Date.now();
    const cycleHours = toPositive(opts?.cycleHours) || 168;
    if (remNum === null || resetNum === null) {
      return { active: false, warnEarlyExhaust: false };
    }
    const remainingPct = Math.max(0, Math.min(100, remNum));
    const remHours = (resetNum - nowNum) / 3600000;
    const elapsedHours = cycleHours - remHours;
    const usedPct = 100 - remainingPct;
    if (!(remHours > 0 && remHours < cycleHours) || elapsedHours < 6 || usedPct < 15 || remainingPct <= 0) {
      return { active: false, warnEarlyExhaust: false };
    }
    const idealUsedPct = (elapsedHours / cycleHours) * 100;
    if (!(idealUsedPct > 0)) return { active: false, warnEarlyExhaust: false };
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
      shortfallHours: Number(Math.max(0, shortfallHours).toFixed(2)),
      shortfallHoursRounded: shortfallHours > 0 ? Math.max(1, Math.round(shortfallHours)) : 0
    };
  }

  function evalPromptCacheWarmth(opts = {}) {
    const core = typeof globalThis !== 'undefined' ? globalThis.__AGContextMeterCore : null;
    if (core && typeof core.computePromptCacheWarmth === 'function') {
      return core.computePromptCacheWarmth(opts);
    }
    const isStreaming = Boolean(opts?.isStreaming);
    const contextTokens = toFiniteNonNeg(opts?.contextTokens) ?? 0;
    const cacheReadTokens = toFiniteNonNeg(opts?.cacheReadTokens) ?? 0;
    const cacheWriteTokens = toFiniteNonNeg(opts?.cacheWriteTokens) ?? 0;
    const lastCompletedAtMs = toEpochMs(opts?.lastCompletedAtMs) ?? 0;
    const nowMs = toEpochMs(opts?.nowMs) ?? Date.now();
    const ttlMs = toPositive(opts?.ttlMs) || 300000;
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
    const state = remainingSec > 60 ? 'warm' : (remainingSec > 0 ? 'expiring' : 'cold');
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

  function formatCacheWarmthView(warmthRaw, lang = 'zh-CN', rawInput = null) {
    const norm = resolveLang(lang);
    const copy = getCopy(norm);
    const w = warmthRaw && typeof warmthRaw === 'object' ? warmthRaw : { active: false, state: 'inactive', remainingSec: 0, mmss: '0:00', warnRewarmPenalty: false, contextTokens: 0 };
    if (!w.active) {
      return {
        ...w,
        text: '',
        tooltip: '',
        _input: rawInput || null
      };
    }
    let text = '';
    let tooltip = '';
    if (w.state === 'warm') {
      text = fmtTpl(copy.cacheWarmPill, { t: w.mmss });
      tooltip = text;
    } else if (w.state === 'expiring') {
      text = copy.cacheExpiringPill;
      tooltip = `${copy.cacheExpiringPill} (${w.mmss})`;
    } else {
      text = copy.cacheColdPill;
      tooltip = w.warnRewarmPenalty
        ? fmtTpl(copy.cacheColdRewarmTip, { tok: formatTokensDisplay(w.contextTokens, norm) })
        : copy.cacheColdPill;
    }
    return {
      ...w,
      text,
      tooltip,
      _input: rawInput || null
    };
  }

  function evalHarnessBallastRatio(opts = {}) {
    const core = typeof globalThis !== 'undefined' ? globalThis.__AGContextMeterCore : null;
    if (core && typeof core.computeHarnessBallastRatio === 'function') {
      return core.computeHarnessBallastRatio(opts);
    }
    const items = Array.isArray(opts?.items) ? opts.items : [];
    const injectedItems = Array.isArray(opts?.injectedItems) ? opts.injectedItems : [];
    const ballastTokens = Math.max(0, Math.round(Number(opts?.residentTokens || 0) || 0));
    const rawUsed = Math.max(0, Math.round(Number(opts?.usedTokens || 0) || 0));
    const effectiveUsed = Math.max(ballastTokens, rawUsed);
    const sessionNetTokens = Math.max(0, effectiveUsed - ballastTokens);
    const shareOfUsedPct = effectiveUsed > 0 ? Number(((ballastTokens / effectiveUsed) * 100).toFixed(1)) : 0;
    const limitNum = Number(opts?.limitTokens || 0);
    const shareOfWindowPct = (Number.isFinite(limitNum) && limitNum > 0) ? Number(((ballastTokens / limitNum) * 100).toFixed(1)) : null;
    const heavyWarn = Boolean(
      ballastTokens >= 30000
      && ((shareOfWindowPct !== null && shareOfWindowPct >= 18) || (effectiveUsed >= 45000 && shareOfUsedPct >= 40))
    );
    const topBallastItems = [...injectedItems]
      .filter((x) => x && x.name && Number(x.tokens) > 0)
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 3);
    if (topBallastItems.length < 3) {
      const coveredCats = new Set(topBallastItems.map((x) => x.category));
      for (const it of [...items].filter((x) => x && x.name && Number(x.tokens) > 0).sort((a, b) => b.tokens - a.tokens)) {
        if (topBallastItems.length >= 3) break;
        if (topBallastItems.length > 0 && coveredCats.has(it.category)) continue;
        topBallastItems.push({ name: it.name, category: it.category || '', tokens: Math.round(Number(it.tokens)) });
      }
      topBallastItems.sort((a, b) => b.tokens - a.tokens);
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

  function formatBallastSummaryView(rawBallast, lang = 'zh-CN') {
    const norm = resolveLang(lang);
    const copy = getCopy(norm);
    const b = rawBallast && typeof rawBallast === 'object'
      ? rawBallast
      : { active: false, heavyWarn: false, ballastTokens: 0, sessionNetTokens: 0, effectiveUsed: 0, shareOfUsedPct: 0, shareOfWindowPct: null, topBallastItems: [] };
    if (!b.active) {
      return {
        ...b,
        summaryText: '',
        heavyBadgeText: '',
        topTipText: '',
        tooltip: ''
      };
    }
    const pctRound = Math.round(b.shareOfUsedPct);
    const summaryText = fmtTpl(copy.ballastSummary, {
      ballast: formatTokensDisplay(b.ballastTokens, norm),
      pct: pctRound,
      net: formatTokensDisplay(b.sessionNetTokens, norm)
    });
    const heavyBadgeText = b.heavyWarn ? fmtTpl(copy.ballastHeavyBadge, { pct: pctRound }) : '';
    const topItemsStr = (b.topBallastItems || [])
      .map((it) => `${it.name} (${formatTokensDisplay(it.tokens, norm)})`)
      .join(', ');
    const topTipText = topItemsStr ? fmtTpl(copy.ballastTopTip, { items: topItemsStr }) : '';
    const tooltip = [summaryText, b.heavyWarn && topTipText ? topTipText : ''].filter(Boolean).join(' · ');
    return {
      ...b,
      summaryText,
      heavyBadgeText,
      topTipText,
      tooltip
    };
  }

  function resolveQuotaTone(pct) {
    const n = toFiniteNonNeg(pct);
    if (n === null) return 'unknown';
    if (n < 10) return 'bad';
    if (n < 30) return 'warn';
    return 'ok';
  }

  function resolveQuotaUsageTier(remainingPct, opts = {}) {
    const n = toFiniteNonNeg(remainingPct);
    if (opts.noPermission || n === null) {
      return 'unknown';
    }
    const rem = Math.max(0, Math.min(100, n));
    if (opts.isExhausted === true || rem <= 0.0001) return 'exhausted';
    const used = 100 - rem;
    if (used <= 5) return 'full';
    if (used < 35) return 'used_20';
    if (used < 50) return 'used_40';
    if (used < 75) return 'used_50_60';
    return 'used_80_plus';
  }

  function buildQuotaSegments(remainingPct, count = QUOTA_SEGMENT_COUNT) {
    const segCount = Math.max(1, Math.floor(Number(count) || QUOTA_SEGMENT_COUNT));
    const n = toFiniteNonNeg(remainingPct);
    const hasVal = n !== null;
    const rem = hasVal ? Math.max(0, Math.min(100, n)) : 0;
    const step = 100 / segCount;
    const out = [];
    for (let i = 0; i < segCount; i += 1) {
      const ratio = hasVal ? Math.max(0, Math.min(1, (rem - i * step) / step)) : 0;
      out.push({
        index: i,
        fillRatio: Number(ratio.toFixed(4)),
        fillPct: Number((ratio * 100).toFixed(1))
      });
    }
    return out;
  }

  function extractActiveModelSignal(activeModel) {
    if (!activeModel) return '';
    if (typeof activeModel === 'string') return activeModel.trim().toLowerCase();
    if (typeof activeModel === 'object') {
      return [
        activeModel.modelId,
        activeModel.modelOrAlias?.model,
        activeModel.productKey,
        activeModel.productLabel,
        activeModel.label,
        activeModel.model,
        activeModel.vendor
      ].filter(Boolean).join(' ').trim().toLowerCase();
    }
    return String(activeModel).trim().toLowerCase();
  }

  function isClaudeModelSignal(signalText) {
    return /\b(claude|anthropic|opus|sonnet|haiku)\b|claude|anthropic|opus|sonnet|haiku/i.test(String(signalText || ''));
  }

  function isGeminiModelSignal(signalText) {
    return /gemini|google|neon|helium|hydrogen|pro-high|pro-low|flash|(?:^|[^a-z0-9])m5(?:2[5-9]|[34]\d|5\d)(?=$|[^0-9])/i.test(String(signalText || ''));
  }

  function isClaudePoolObj(pool) {
    if (!pool || typeof pool !== 'object') return false;
    const text = `${pool.key || ''} ${pool.poolKey || ''} ${pool.shortTitle || ''} ${pool.title || ''}`.toLowerCase();
    if (/shared_3p_pool|3p_pool|\b3p\b|claude|anthropic|opus|sonnet|haiku/.test(text)) return true;
    const models = Array.isArray(pool.models) ? pool.models : [];
    return models.some(m => isClaudeModelSignal(`${m?.vendor || ''} ${m?.productKey || ''} ${m?.productLabel || ''} ${m?.label || ''}`));
  }

  function isCarbonModelSignal(signalText) {
    return /carbon|m670|m667/i.test(String(signalText || ''));
  }

  function isArgonModelSignal(signalText) {
    return /argon|m417|m668|m681/i.test(String(signalText || ''));
  }

  function isHeliumModelSignal(signalText) {
    return /helium|(?:^|[^a-z0-9])m55[6-9](?=$|[^0-9])/i.test(String(signalText || ''));
  }

  function isCarbonPoolObj(pool) {
    if (!pool || typeof pool !== 'object') return false;
    const text = `${pool.key || ''} ${pool.poolKey || ''} ${pool.shortTitle || ''} ${pool.title || ''}`.toLowerCase();
    return text.includes('carbon') || text.includes('m670') || text.includes('m667');
  }

  function isArgonPoolObj(pool) {
    if (!pool || typeof pool !== 'object') return false;
    const text = `${pool.key || ''} ${pool.poolKey || ''} ${pool.shortTitle || ''} ${pool.title || ''}`.toLowerCase();
    return text.includes('argon') || text.includes('m417') || text.includes('m668') || text.includes('m681');
  }

  function isHeliumPoolObj(pool) {
    if (!pool || typeof pool !== 'object') return false;
    const pk = String(pool.poolKey || pool.key || '').trim().toLowerCase();
    if (pk === 'shared_gemini_main') return false;
    const text = `${pk} ${pool.shortTitle || ''} ${pool.title || ''}`.toLowerCase();
    return /helium|(?:^|[^a-z0-9])m55[6-9](?=$|[^0-9])/.test(text);
  }

  function extractExplicitPoolKey(modelInput) {
    if (!modelInput || typeof modelInput !== 'object') return '';
    return String(modelInput.poolKey || modelInput.sharedGroupKey || '').trim().toLowerCase();
  }

  function extractModelIdentityTokens(modelInput) {
    const idTokens = new Set();
    const labelTokens = new Set();
    if (!modelInput) return { idTokens, labelTokens };
    const pushClean = (set, raw) => {
      const s = String(raw || '').trim().toLowerCase();
      if (s) set.add(s);
    };
    if (typeof modelInput === 'string') {
      pushClean(idTokens, modelInput);
      pushClean(labelTokens, modelInput);
      return { idTokens, labelTokens };
    }
    if (typeof modelInput === 'object') {
      pushClean(idTokens, modelInput.modelId);
      pushClean(idTokens, modelInput.modelOrAlias?.model);
      pushClean(idTokens, modelInput.model);
      pushClean(idTokens, modelInput.id);
      pushClean(idTokens, modelInput.productKey);
      pushClean(labelTokens, modelInput.productLabel);
      pushClean(labelTokens, modelInput.label);
    }
    return { idTokens, labelTokens };
  }

  function findPoolByKeyExact(pools, activePool, targetKey) {
    const want = String(targetKey || '').trim().toLowerCase();
    if (!want) return null;
    const hit = pools.find(p => String(p.poolKey || p.key || '').trim().toLowerCase() === want);
    if (hit) return hit;
    if (activePool && String(activePool.poolKey || activePool.key || '').trim().toLowerCase() === want) {
      return activePool;
    }
    return null;
  }

  function poolMatchesExactTokens(pool, tokens, includeLabels) {
    if (!pool || typeof pool !== 'object' || !tokens || tokens.size === 0) return false;
    const entries = [
      ...(Array.isArray(pool.models) ? pool.models : []),
      ...(Array.isArray(pool.modelIds) ? pool.modelIds : [])
    ];
    for (const entry of entries) {
      if (!entry) continue;
      if (typeof entry === 'string') {
        if (tokens.has(entry.trim().toLowerCase())) return true;
        continue;
      }
      if (typeof entry === 'object') {
        const candidates = [
          entry.modelId,
          entry.modelOrAlias?.model,
          entry.model,
          entry.id,
          entry.productKey
        ];
        if (includeLabels) {
          candidates.push(entry.productLabel, entry.label);
        }
        for (const c of candidates) {
          const norm = String(c || '').trim().toLowerCase();
          if (norm && tokens.has(norm)) return true;
        }
      }
    }
    return false;
  }

  function findPoolByExactModel(pools, activePool, modelInput) {
    const { idTokens, labelTokens } = extractModelIdentityTokens(modelInput);
    if (idTokens.size === 0 && labelTokens.size === 0) return null;
    const orderedPools = [
      ...pools.filter(p => String(p.poolKey || p.key || '').trim().toLowerCase() !== 'shared_gemini_main'),
      ...pools.filter(p => String(p.poolKey || p.key || '').trim().toLowerCase() === 'shared_gemini_main')
    ];
    if (idTokens.size > 0) {
      const byId = orderedPools.find(p => poolMatchesExactTokens(p, idTokens, false));
      if (byId) return byId;
      if (activePool && poolMatchesExactTokens(activePool, idTokens, false)) return activePool;
    }
    if (labelTokens.size > 0) {
      const byLabel = orderedPools.find(p => poolMatchesExactTokens(p, labelTokens, true));
      if (byLabel) return byLabel;
      if (activePool && poolMatchesExactTokens(activePool, labelTokens, true)) return activePool;
    }
    return null;
  }

  function isActiveModelAlignedWithCurrent(activeModel, currentModel, modelSig, curModelSig) {
    if (!modelSig) return true;
    if (!currentModel) return false;
    if (curModelSig && modelSig === curModelSig) return true;
    const a = extractModelIdentityTokens(activeModel);
    const c = extractModelIdentityTokens(currentModel);
    for (const tok of a.idTokens) {
      if (c.idTokens.has(tok) || c.labelTokens.has(tok)) return true;
    }
    for (const tok of a.labelTokens) {
      if (c.idTokens.has(tok) || c.labelTokens.has(tok)) return true;
    }
    return false;
  }

  function resolveCompactQuotaPool(view, activeModel) {
    const pools = Array.isArray(view?.pools) ? view.pools.filter(Boolean) : [];
    const activePool = view?.activePool || null;
    const currentModel = view?.currentModel || null;
    const modelSig = extractActiveModelSignal(activeModel);
    const curModelSig = extractActiveModelSignal(currentModel);
    const effectiveSig = modelSig || curModelSig;

    const activePoolKey = extractExplicitPoolKey(activeModel);
    if (activePoolKey) {
      const byActiveKey = findPoolByKeyExact(pools, activePool, activePoolKey);
      if (byActiveKey) return byActiveKey;
    }

    const currentPoolKey = extractExplicitPoolKey(currentModel);
    const alignedWithCurrent = isActiveModelAlignedWithCurrent(activeModel, currentModel, modelSig, curModelSig);
    if (currentPoolKey && alignedWithCurrent) {
      const byCurrentKey = findPoolByKeyExact(pools, activePool, currentPoolKey);
      if (byCurrentKey) return byCurrentKey;
    }

    if (activeModel) {
      const byActiveExactModel = findPoolByExactModel(pools, activePool, activeModel);
      if (byActiveExactModel) return byActiveExactModel;
    }

    if (currentModel && alignedWithCurrent) {
      const byCurrentExactModel = findPoolByExactModel(pools, activePool, currentModel);
      if (byCurrentExactModel) return byCurrentExactModel;
    }

    if (effectiveSig && isCarbonModelSignal(effectiveSig)) {
      const carbonPool = pools.find(isCarbonPoolObj);
      if (carbonPool) return carbonPool;
      if (activePool && isCarbonPoolObj(activePool)) return activePool;
    }
    if (effectiveSig && isArgonModelSignal(effectiveSig)) {
      const argonPool = pools.find(isArgonPoolObj);
      if (argonPool) return argonPool;
      if (activePool && isArgonPoolObj(activePool)) return activePool;
    }
    if (effectiveSig && isHeliumModelSignal(effectiveSig)) {
      const heliumPool = pools.find(isHeliumPoolObj);
      if (heliumPool) return heliumPool;
      if (activePool && isHeliumPoolObj(activePool)) return activePool;
    }

    if (effectiveSig && isClaudeModelSignal(effectiveSig)) {
      const claudeFromList = pools.find(isClaudePoolObj);
      if (claudeFromList) return claudeFromList;
      if (activePool && isClaudePoolObj(activePool)) return activePool;
    }

    if (effectiveSig && isGeminiModelSignal(effectiveSig) && !isClaudeModelSignal(effectiveSig)) {
      const mainExact = pools.find(p => String(p.poolKey || p.key || '').trim().toLowerCase() === 'shared_gemini_main');
      if (mainExact) return mainExact;
      const geminiFromList = pools.find(p => !isClaudePoolObj(p) && !isCarbonPoolObj(p) && !isArgonPoolObj(p) && !isHeliumPoolObj(p) && /gemini|helium|hydrogen/i.test(`${p.key || ''} ${p.poolKey || ''} ${p.title || ''}`));
      if (geminiFromList) return geminiFromList;
    }

    if (currentPoolKey && pools.length > 0) {
      const byCurrentFallback = findPoolByKeyExact(pools, activePool, currentPoolKey);
      if (byCurrentFallback) return byCurrentFallback;
    }

    return activePool || pools[0] || null;
  }

  function resolveBucketResetAtMs(bucket) {
    if (!bucket || typeof bucket !== 'object') return null;
    return toEpochMs(bucket.resetAtMs)
      ?? toEpochMs(bucket.resetTimeIso ?? bucket.resetTime ?? bucket.reset_time)
      ?? null;
  }

  function resolveBucketWindowMs(bucket, windowKey) {
    const paceWin = toPositive(bucket?.pace?.windowDurationMs);
    if (paceWin !== null) return paceWin;
    const explicitWin = toPositive(bucket?.windowDurationMs ?? bucket?.windowMs);
    if (explicitWin !== null) return explicitWin;
    const norm = normalizeCompactWindowKey(windowKey || bucket?.windowKey || bucket?.windowShort, bucket?.bucketId);
    if (norm === 'weekly') return QUOTA_WEEKLY_WINDOW_MS;
    if (norm === '5h') return QUOTA_5H_WINDOW_MS;
    return null;
  }

  function computeCompactQuotaDepletionForecast(opts = {}) {
    const lang = resolveLang(opts.lang);
    const copy = getCopy(lang);
    const nowMs = toEpochMs(opts.nowMs) ?? Date.now();
    const bucket = opts.bucket || null;
    const windowKey = opts.windowKey || bucket?.windowKey || '5h';
    const hasData = opts.hasData === true;
    const noPermission = opts.noPermission === true;
    const isUnauth = opts.isUnauth === true;
    const isError = opts.isError === true;
    const isStale = opts.isStale === true;
    const fetchedAtMs = toEpochMs(opts.fetchedAtMs);
    const staleThresholdMs = toPositive(opts.staleThresholdMs) || QUOTA_DEFAULT_STALE_MS;
    const snapshotExpired = Boolean(fetchedAtMs && (nowMs - fetchedAtMs > staleThresholdMs));

    const resetAtMs = resolveBucketResetAtMs(bucket);
    const windowMs = resolveBucketWindowMs(bucket, windowKey);
    const resetAtText = (resetAtMs && resetAtMs > nowMs) ? formatLocalForecastTime(resetAtMs, nowMs, lang) : '';

    const emptyResult = (kind, reason) => ({
      kind,
      reason,
      canForecast: false,
      isOverPace: false,
      isExhausted: false,
      hasDetail: false,
      inlineText: '',
      detailTitle: '',
      detailSummary: '',
      detailRows: [],
      tooltipText: '',
      projectedEndUsedPct: null,
      projectedEndRemPct: null,
      msToDeplete: null,
      earlyByMs: null,
      depleteAtMs: null,
      depleteAtText: '',
      resetAtMs: (resetAtMs && resetAtMs > nowMs) ? resetAtMs : null,
      resetAtText,
      depleteInText: '',
      earlyByText: ''
    });

    if (noPermission || isUnauth || isError) {
      return emptyResult('none', 'unavailable');
    }
    if (isStale || snapshotExpired) {
      return emptyResult('stale', 'stale_snapshot');
    }
    if (!hasData) {
      return emptyResult('none', 'no_data');
    }

    const optRem = toFiniteNonNeg(opts.remainingPct);
    const bucketFrac = toFiniteNonNeg(bucket?.remainingFraction);
    const remRaw = optRem !== null
      ? optRem
      : (bucketFrac !== null ? bucketFrac * 100 : null);
    if (remRaw === null || !Number.isFinite(remRaw)) {
      return emptyResult('none', 'no_data');
    }
    const safeRem = Math.max(0, Math.min(100, remRaw));
    const safeUsed = Math.max(0, Math.min(100, 100 - safeRem));
    const isExhausted = opts.isExhausted === true || bucket?.isExhausted === true || safeRem <= 0.0001;

    if (isExhausted) {
      if (resetAtMs && resetAtMs <= nowMs) {
        return emptyResult('none', 'reset_passed');
      }
      const detailRows = resetAtText ? [{ label: copy.quotaForecastResetAtLabel, value: resetAtText }] : [];
      const tooltipParts = [copy.quotaExhausted];
      if (resetAtText) tooltipParts.push(`${copy.quotaForecastResetAtLabel} ${resetAtText}`);
      return {
        kind: 'exhausted',
        reason: 'exhausted',
        canForecast: false,
        isOverPace: false,
        isExhausted: true,
        hasDetail: detailRows.length > 0,
        inlineText: copy.quotaExhausted,
        detailTitle: copy.quotaExhausted,
        detailSummary: copy.quotaExhausted,
        detailRows,
        tooltipText: tooltipParts.join(' · '),
        projectedEndUsedPct: 100,
        projectedEndRemPct: 0,
        msToDeplete: 0,
        earlyByMs: (resetAtMs && resetAtMs > nowMs) ? (resetAtMs - nowMs) : null,
        depleteAtMs: nowMs,
        depleteAtText: '',
        resetAtMs: (resetAtMs && resetAtMs > nowMs) ? resetAtMs : null,
        resetAtText,
        depleteInText: '',
        earlyByText: ''
      };
    }

    if (!resetAtMs || !(windowMs > 0)) {
      return emptyResult('none', !resetAtMs ? 'missing_reset_time' : 'missing_window');
    }
    if (resetAtMs <= nowMs) {
      return emptyResult('none', 'reset_passed');
    }
    const rawRemainingMs = resetAtMs - nowMs;
    if (rawRemainingMs > windowMs + QUOTA_PACE_WINDOW_TOLERANCE_MS) {
      return emptyResult('none', 'outside_window');
    }

    const remainingMs = Math.max(0, Math.min(windowMs, rawRemainingMs));
    const elapsedMs = windowMs - remainingMs;
    const elapsedRatio = elapsedMs / windowMs;

    if (safeUsed < 0.05 && elapsedRatio < 0.02) {
      return emptyResult('none', 'idle_or_new_cycle');
    }

    const canForecast =
      safeUsed < 99.95 &&
      ((elapsedRatio >= 0.05 && safeUsed >= 1) || (elapsedMs >= 60_000 && safeUsed >= 15));

    if (!canForecast || !(elapsedMs > 0)) {
      return emptyResult('none', 'cold_start');
    }

    const projectedEndUsedPct = safeUsed / elapsedRatio;
    const burnRatePerMs = safeUsed / elapsedMs;

    if (
      projectedEndUsedPct > QUOTA_PACE_OVERPACE_THRESHOLD_PCT &&
      safeRem > 0 &&
      burnRatePerMs > 0
    ) {
      const estDepleteMs = safeRem / burnRatePerMs;
      const estEarlyMs = remainingMs - estDepleteMs;
      if (estEarlyMs >= QUOTA_PACE_MIN_EARLY_MS) {
        const depleteAtMs = nowMs + estDepleteMs;
        const depleteInText = formatForecastDuration(estDepleteMs, lang);
        const earlyByDur = formatForecastDuration(estEarlyMs, lang);
        const depleteAtText = formatLocalForecastTime(depleteAtMs, nowMs, lang);
        const inlineText = fmtTpl(copy.quotaForecastDepleteInline, { t: depleteInText });
        const earlyByText = fmtTpl(copy.quotaForecastEarlyBy, { t: earlyByDur });
        const detailRows = [
          { label: copy.quotaForecastDepleteAtLabel, value: depleteAtText },
          { label: copy.quotaForecastResetAtLabel, value: resetAtText },
          { label: copy.quotaForecastEarlyLabel, value: earlyByText }
        ];
        return {
          kind: 'over_pace',
          reason: 'over_pace',
          canForecast: true,
          isOverPace: true,
          isExhausted: false,
          hasDetail: true,
          inlineText,
          detailTitle: copy.quotaForecastTitleOver,
          detailSummary: inlineText,
          detailRows,
          tooltipText: `${inlineText}（${copy.quotaForecastDepleteAtLabel} ${depleteAtText}，${copy.quotaForecastResetAtLabel} ${resetAtText}，${earlyByText}）`,
          projectedEndUsedPct: Number(projectedEndUsedPct.toFixed(2)),
          projectedEndRemPct: 0,
          msToDeplete: Math.round(estDepleteMs),
          earlyByMs: Math.round(estEarlyMs),
          depleteAtMs: Math.round(depleteAtMs),
          depleteAtText,
          resetAtMs,
          resetAtText,
          depleteInText,
          earlyByText
        };
      }
    }

    const projectedEndRemPct = Math.max(0, Math.min(100, 100 - Math.min(100, projectedEndUsedPct)));
    const projectedEndRemRounded = Math.round(projectedEndRemPct);
    const detailSummary = fmtTpl(copy.quotaForecastSafeDetail, { pct: projectedEndRemRounded });
    const detailRows = resetAtText ? [{ label: copy.quotaForecastResetAtLabel, value: resetAtText }] : [];
    return {
      kind: 'normal_pace',
      reason: 'normal_pace',
      canForecast: true,
      isOverPace: false,
      isExhausted: false,
      hasDetail: true,
      inlineText: '',
      detailTitle: copy.quotaForecastTitleSafe,
      detailSummary,
      detailRows,
      tooltipText: resetAtText ? `${detailSummary}（${copy.quotaForecastResetAtLabel} ${resetAtText}）` : detailSummary,
      projectedEndUsedPct: Number(projectedEndUsedPct.toFixed(2)),
      projectedEndRemPct: projectedEndRemRounded,
      msToDeplete: null,
      earlyByMs: null,
      depleteAtMs: null,
      depleteAtText: '',
      resetAtMs,
      resetAtText,
      depleteInText: '',
      earlyByText: ''
    };
  }

  function doesAutoSwitchMatch(autoSwitchConfig, pool, windowKey) {
    if (!autoSwitchConfig || autoSwitchConfig.enabled !== true) return { matched: false, thresholdPct: null };
    const normWin = normalizeCompactWindowKey(windowKey) || '5h';
    const poolKey = String(pool?.key || pool?.poolKey || '').toLowerCase();
    const targets = Array.isArray(autoSwitchConfig.targets) ? autoSwitchConfig.targets : [];
    for (const tgt of targets) {
      if (!tgt || tgt.enabled === false) continue;
      const tWin = normalizeCompactWindowKey(tgt.windowKey) || '5h';
      const tPool = String(tgt.poolKey || '').toLowerCase();
      if (tWin === normWin && (!tPool || !poolKey || tPool === poolKey || poolKey.includes(tPool) || tPool.includes(poolKey))) {
        const th = toFiniteNonNeg(tgt.thresholdPct ?? autoSwitchConfig.thresholdPct);
        if (th !== null) return { matched: true, thresholdPct: Math.round(th) };
      }
    }
    if (targets.length === 0) {
      const cfgWin = normalizeCompactWindowKey(autoSwitchConfig.windowKey) || '5h';
      const cfgPool = String(autoSwitchConfig.poolKey || '').toLowerCase();
      if (cfgWin === normWin && (!cfgPool || !poolKey || cfgPool === poolKey || poolKey.includes(cfgPool))) {
        const th = toFiniteNonNeg(autoSwitchConfig.thresholdPct);
        if (th !== null) return { matched: true, thresholdPct: Math.round(th) };
      }
    }
    return { matched: false, thresholdPct: null };
  }

  function buildCompactQuotaModel(input = {}) {
    const lang = resolveLang(input.lang);
    const theme = input.theme === 'light' ? 'light' : 'dark';
    const copy = getCopy(lang);
    const nowMs = toEpochMs(input.nowMs) ?? Date.now();
    const rawView = input.quotaView || null;
    const coreRef = (typeof __AGContextMeterCore !== 'undefined' && __AGContextMeterCore)
      || (typeof globalThis !== 'undefined' && globalThis.__AGContextMeterCore)
      || null;
    const normalizedView = (rawView && coreRef?.normalizeEnterpriseQuotaSnapshot)
      ? coreRef.normalizeEnterpriseQuotaSnapshot(
        rawView,
        input.planTier ? { tierName: input.planTier } : null,
        nowMs
      )
      : rawView;
    const rawFallbackView = input.lastValidQuotaView || input.fallbackQuotaView || rawView?.lastValidQuotaView || null;
    const normalizedFallbackView = (rawFallbackView && coreRef?.normalizeEnterpriseQuotaSnapshot)
      ? coreRef.normalizeEnterpriseQuotaSnapshot(
        rawFallbackView,
        input.planTier ? { tierName: input.planTier } : null,
        nowMs
      )
      : rawFallbackView;
    const metricsSpec = resolveMetricsSpecApi();
    const quotaFallbackRes = (metricsSpec && typeof metricsSpec.resolveQuotaSnapshotWithFallback === 'function')
      ? metricsSpec.resolveQuotaSnapshotWithFallback({
        currentView: normalizedView,
        lastValidView: normalizedFallbackView,
        accountScopeKey: input.accountScopeKey || normalizedView?.accountScopeKey || input.accountEmail || '',
        accountEmail: input.accountEmail || normalizedView?.accountEmail || normalizedView?.email || '',
        unauthenticated: input.unauthenticated === true
      })
      : { view: normalizedView, usedFallbackSnapshot: false, reason: 'direct' };
    const view = quotaFallbackRes.view;
    const usedFallbackSnapshot = Boolean(quotaFallbackRes.usedFallbackSnapshot);
    const autoQuotaEnabled = input.autoQuotaEnabled !== false;
    const refreshing = input.refreshing === true;
    const cooldownRemainSec = Math.max(0, Math.ceil(Number(input.cooldownRemainSec || 0)));

    const rawEmail = String(
      input.accountEmail
      || view?.accountEmail
      || view?.email
      || ''
    ).trim();
    const accountScopeKey = String(
      input.accountScopeKey
      || view?.accountScopeKey
      || rawEmail
      || ''
    ).trim();
    const viewAccountScopeKey = String(view?.accountScopeKey || '').trim();
    const viewEmail = String(view?.accountEmail || view?.email || '').trim();
    const prevAccountScopeKey = String(input.prevAccountScopeKey || '').trim();
    const accountMismatchWithView = Boolean(
      (input.accountScopeKey && viewAccountScopeKey && String(input.accountScopeKey).trim().toLowerCase() !== viewAccountScopeKey.toLowerCase())
      || (input.accountEmail && viewEmail && String(input.accountEmail).trim().toLowerCase() !== viewEmail.toLowerCase())
    );
    const accountSwitched = Boolean(
      accountMismatchWithView
      || (prevAccountScopeKey && accountScopeKey && prevAccountScopeKey.toLowerCase() !== accountScopeKey.toLowerCase())
    );

    const maskedAccount = maskAccountEmail(rawEmail);
    const planTier = String(input.planTier || view?.planTierName || '').trim().toUpperCase();
    const accountDisplay = maskedAccount
      ? (planTier ? `${maskedAccount} · ${planTier}` : maskedAccount)
      : (planTier || '');

    const syncState = String(view?.syncState || 'unknown');
    const errorKind = String(view?.errorKind || '').toLowerCase();
    const fetchedAtMs = toEpochMs(view?.fetchedAtMs ?? view?.updatedAtMs);
    const staleThresholdMs = toPositive(input.staleThresholdMs ?? view?.staleThresholdMs) || QUOTA_DEFAULT_STALE_MS;
    const ageExpired = Boolean(fetchedAtMs && (nowMs - fetchedAtMs > staleThresholdMs));
    const isUnauth = Boolean(
      input.unauthenticated === true
      || errorKind === 'unauthenticated'
      || errorKind === 'auth'
      || errorKind === 'not_logged_in'
      || syncState === 'unauthenticated'
    );
    const isError = !isUnauth && (syncState === 'error' || Boolean(view?.lastError));
    const isStale = !isUnauth && !isError && (syncState === 'stale' || ageExpired || accountMismatchWithView);

    const activeModelSig = extractActiveModelSignal(input.activeModel ?? view?.currentModel);
    const pool = resolveCompactQuotaPool(view, input.activeModel);
    const isClaudePool = Boolean(
      pool && (
        isClaudePoolObj(pool)
        || (isClaudeModelSignal(activeModelSig) && !/gemini/i.test(`${pool.key || ''} ${pool.poolKey || ''} ${pool.title || ''}`))
      )
    );
    const poolTheme = isClaudePool ? 'claude' : 'gemini';
    const rawPoolTitle = String(pool?.shortTitle || pool?.title || 'Gemini')
      .replace(/\s*(5H|7D|配额|额度|Quota)\s*$/i, '')
      .trim() || 'Gemini';
    const poolTitle = isClaudePool ? 'Claude' : rawPoolTitle;
    const tierPaletteDark = COMPACT_QUOTA_TIER_COLORS[poolTheme].dark;
    const tierPaletteLight = COMPACT_QUOTA_TIER_COLORS[poolTheme].light;
    const activeTierPalette = theme === 'light' ? tierPaletteLight : tierPaletteDark;

    const findBucket = (want) => {
      const list = Array.isArray(pool?.buckets) ? pool.buckets : [];
      const wantedNorm = normalizeCompactWindowKey(want);
      return list.find(b => b && normalizeCompactWindowKey(b.windowKey || b.windowShort, b.bucketId) === wantedNorm) || null;
    };

    const prevWindowCycles = (input.prevWindowCycles && typeof input.prevWindowCycles === 'object') ? input.prevWindowCycles : null;
    const poolNoPermission = Boolean(pool?.noPermission || String(pool?.status || '').trim().toLowerCase() === 'no_permission');

    const buildWindowRow = (winKey, shortTag) => {
      const b = findBucket(winKey);
      const extractedQuota = (metricsSpec && typeof metricsSpec.extractValidQuotaPercent === 'function')
        ? metricsSpec.extractValidQuotaPercent(b)
        : null;
      const frac = toFiniteNonNeg(b?.remainingFraction);
      const pct = extractedQuota !== null
        ? extractedQuota.pct
        : (frac !== null ? Math.min(100, Math.max(0, frac * 100)) : null);
      const resetAtMs = resolveBucketResetAtMs(b);
      const windowMs = resolveBucketWindowMs(b, winKey);
      const hasData = Boolean(b && pct !== null && !poolNoPermission && !accountMismatchWithView);
      const effectivePct = hasData ? pct : null;
      const usedPct = effectivePct !== null ? Math.max(0, Math.min(100, 100 - effectivePct)) : null;
      const isExhausted = Boolean(hasData && (b?.isExhausted === true || effectivePct <= 0.0001));
      const tone = poolNoPermission ? 'unknown' : resolveQuotaTone(effectivePct);
      const toneText = isExhausted
        ? ''
        : (tone === 'bad' ? copy.quotaCritical : (tone === 'warn' ? copy.quotaLow : ''));
      const usageTier = resolveQuotaUsageTier(effectivePct, { noPermission: poolNoPermission, isExhausted });
      const barColors = {
        dark: tierPaletteDark[usageTier] || tierPaletteDark.unknown,
        light: tierPaletteLight[usageTier] || tierPaletteLight.unknown
      };
      const barColor = activeTierPalette[usageTier] || activeTierPalette.unknown;
      const segments = buildQuotaSegments(effectivePct, QUOTA_SEGMENT_COUNT);
      const cd = formatResetCountdown(resetAtMs, nowMs, lang, b?.countdownText);
      const resetText = cd ? fmtTpl(copy.quotaResetIn, { t: cd }) : copy.quotaResetUnknown;
      const asMatch = doesAutoSwitchMatch(input.autoSwitchConfig, pool, winKey);

      const prevWin = (!accountSwitched && prevWindowCycles) ? prevWindowCycles[winKey] : null;
      const prevRemPct = toFiniteNonNeg(prevWin?.remainingPct);
      const prevResetMs = toEpochMs(prevWin?.resetAtMs);
      const cycleResetDetected = Boolean(
        prevWin
        && (
          (resetAtMs && prevResetMs && (resetAtMs - prevResetMs) > 60_000)
          || (effectivePct !== null && prevRemPct !== null && (effectivePct - prevRemPct) >= 4)
        )
      );

      const forecast = computeCompactQuotaDepletionForecast({
        bucket: b,
        windowKey: winKey,
        remainingPct: effectivePct,
        hasData,
        isExhausted,
        isStale: isStale || accountMismatchWithView,
        isError,
        isUnauth,
        noPermission: poolNoPermission,
        nowMs,
        lang,
        fetchedAtMs,
        staleThresholdMs
      });

      const weeklyPacing = (
        winKey === 'weekly'
        && hasData
        && !isExhausted
        && !isStale
        && !accountMismatchWithView
        && !isError
        && !isUnauth
      )
        ? evalWeeklyQuotaPacing({ remainingPct: effectivePct, resetAtMs, nowMs })
        : { active: false, warnEarlyExhaust: false };
      const weeklyPacingText = weeklyPacing?.warnEarlyExhaust
        ? fmtTpl(copy.weeklyPacingWarn, {
          pace: weeklyPacing.paceLabel || weeklyPacing.paceMultiplier.toFixed(1),
          hours: weeklyPacing.shortfallHoursRounded
        })
        : '';

      return {
        windowKey: winKey,
        shortTag,
        label: `${poolTitle} ${shortTag}`,
        hasData,
        noPermission: poolNoPermission,
        isExhausted,
        isClaudePool,
        poolTheme,
        remainingPct: effectivePct,
        usedPct,
        resetAtMs,
        windowMs,
        cycleResetDetected,
        pctText: poolNoPermission
          ? copy.quotaNoPerm
          : (effectivePct !== null ? `${Math.round(effectivePct)}%` : copy.unknown),
        tone,
        toneText,
        usageTier,
        barColor,
        barColors,
        segments,
        forecast,
        weeklyPacing,
        weeklyPacingText,
        resetText,
        autoSwitchThresholdPct: asMatch.matched ? asMatch.thresholdPct : null,
        autoSwitchText: asMatch.matched ? fmtTpl(copy.quotaAutoSwitchHint, { pct: asMatch.thresholdPct }) : ''
      };
    };

    const buildEnterpriseSharedRow = () => {
      const b = pool?.primaryBucket || pool?.buckets?.[0] || null;
      const isPayg = (pool?.quotaModel || b?.quotaModel) === 'payg_usage';
      const usageTier = poolNoPermission ? 'unknown' : 'high';
      const barColors = {
        dark: tierPaletteDark[usageTier] || tierPaletteDark.unknown,
        light: tierPaletteLight[usageTier] || tierPaletteLight.unknown
      };
      const barColor = activeTierPalette[usageTier] || activeTierPalette.unknown;
      const entEst = b?.tokenEstimate || pool?.tokenEstimate || null;
      const usedTok = Number(entEst?.cycleTokensUsed);
      const hasUsedTok = Number.isFinite(usedTok) && usedTok > 0;
      const usedText = hasUsedTok
        ? `7D ${formatTokensDisplay(usedTok, lang)}${entEst?.cycleCostUsd != null ? ` · ≈$${Number(entEst.cycleCostUsd).toFixed(2)}` : ''}`
        : (isPayg ? copy.quotaEnterprisePaygHint : copy.quotaEnterpriseSharedHint);
      return {
        windowKey: isPayg ? 'payg' : 'shared',
        shortTag: isPayg ? 'PAYG' : 'TEAM',
        label: `${poolTitle} ${isPayg ? 'PAYG' : copy.quotaSharedPool}`,
        hasData: !poolNoPermission && !accountMismatchWithView,
        noPermission: poolNoPermission,
        isEnterpriseShared: true,
        isExhausted: false,
        isClaudePool,
        poolTheme,
        remainingPct: poolNoPermission ? null : 100,
        usedPct: poolNoPermission ? null : 0,
        resetAtMs: null,
        windowMs: 7 * 86400 * 1000,
        cycleResetDetected: false,
        pctText: poolNoPermission ? copy.quotaNoPerm : (isPayg ? 'PAYG' : copy.quotaSharedPool),
        tone: poolNoPermission ? 'unknown' : 'ok',
        toneText: '',
        usageTier,
        barColor,
        barColors,
        segments: buildQuotaSegments(poolNoPermission ? null : 100, QUOTA_SEGMENT_COUNT),
        forecast: { kind: 'none', inlineText: '', detailText: '' },
        weeklyPacing: { active: false, warnEarlyExhaust: false },
        weeklyPacingText: '',
        resetText: usedText,
        autoSwitchThresholdPct: null,
        autoSwitchText: ''
      };
    };

    const b5Real = findBucket('5h');
    const b7Real = findBucket('weekly');
    const isPoolEnterpriseSharedOnly = Boolean(
      pool
      && !poolNoPermission
      && pool.isEnterpriseShared
      && !(b5Real && b5Real.remainingFraction != null)
      && !(b7Real && b7Real.remainingFraction != null)
    );
    const windows = pool
      ? (isPoolEnterpriseSharedOnly
        ? [buildEnterpriseSharedRow()]
        : [buildWindowRow('5h', copy.quota5h), buildWindowRow('weekly', copy.quota7d)])
      : [];

    let statusText = '';
    let statusTone = 'normal';
    if (isUnauth) {
      statusText = copy.quotaUnauth;
      statusTone = 'bad';
    } else if (isError) {
      statusText = copy.quotaError;
      statusTone = 'bad';
    } else if (isStale) {
      statusText = `${copy.quotaStale}${fetchedAtMs ? ` · ${fmtTpl(copy.quotaUpdatedAgo, { t: formatAgeText(fetchedAtMs, nowMs, lang) })}` : ''}`;
      statusTone = 'warn';
    } else if (!autoQuotaEnabled) {
      statusText = copy.quotaAutoOff;
      statusTone = 'muted';
    } else if (fetchedAtMs) {
      statusText = fmtTpl(copy.quotaUpdatedAgo, { t: formatAgeText(fetchedAtMs, nowMs, lang) });
    } else {
      statusText = copy.unknown;
      statusTone = 'muted';
    }

    return {
      lang,
      theme,
      accountScopeKey,
      accountSwitched,
      accountMismatchWithView,
      accountDisplay,
      maskedAccount,
      planTier,
      poolKey: pool?.key || pool?.poolKey || null,
      poolTitle,
      isClaudePool,
      poolTheme,
      poolAccentColor: activeTierPalette.accent,
      windows,
      fetchedAtMs,
      staleThresholdMs,
      autoQuotaEnabled,
      syncState,
      isUnauth,
      isError,
      isStale,
      statusText,
      statusTone,
      refreshing,
      cooldownRemainSec,
      usedFallbackSnapshot
    };
  }

  function isVisibleElement(el) {
    if (!el || el.hidden) return false;
    try {
      if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
      if (typeof getComputedStyle === 'function') {
        const cs = getComputedStyle(el);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
      }
    } catch { }
    return true;
  }

  function resolveDeepActiveElement(doc) {
    let cur = doc?.activeElement || null;
    let depth = 0;
    while (cur && cur.shadowRoot && cur.shadowRoot.activeElement && depth < 12) {
      cur = cur.shadowRoot.activeElement;
      depth += 1;
    }
    return cur;
  }

  function hasActiveFocusMarker(node) {
    if (!node || typeof node !== 'object') return false;
    if (typeof node.getAttribute === 'function') {
      if (
        node.getAttribute('data-focused') === 'true'
        || node.getAttribute('data-active') === 'true'
        || node.getAttribute('data-pane-active') === 'true'
        || node.getAttribute('data-active-pane') === 'true'
        || node.getAttribute('aria-current') === 'true'
      ) {
        return true;
      }
    }
    if (node.classList && typeof node.classList.contains === 'function') {
      if (
        node.classList.contains('is-focused')
        || node.classList.contains('is-active')
        || node.classList.contains('focused')
        || node.classList.contains('active-pane')
      ) {
        return true;
      }
    }
    return false;
  }

  function selectPreferredOverviewPanel(doc, visiblePanels) {
    if (visiblePanels.length <= 1) return visiblePanels[0] || null;

    const activeEl = resolveDeepActiveElement(doc);
    if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement) {
      const directHit = visiblePanels.find((panel) => panel === activeEl || panel.contains?.(activeEl));
      if (directHit) return directHit;

      let ancestor = activeEl.parentElement || activeEl.parentNode || activeEl.host || null;
      let steps = 0;
      while (ancestor && ancestor !== doc.body && ancestor !== doc.documentElement && ancestor !== doc && steps < 48) {
        const contained = visiblePanels.filter((panel) => ancestor.contains?.(panel));
        if (contained.length === 1) return contained[0];
        if (contained.length > 1) break;
        ancestor = ancestor.parentElement || ancestor.parentNode || ancestor.host || null;
        steps += 1;
      }
    }

    for (const panel of visiblePanels) {
      if (hasActiveFocusMarker(panel)) return panel;
      let ancestor = panel.parentElement || panel.parentNode || panel.host || null;
      let steps = 0;
      while (ancestor && ancestor !== doc.body && ancestor !== doc.documentElement && ancestor !== doc && steps < 24) {
        const contained = visiblePanels.filter((p) => ancestor.contains?.(p));
        if (contained.length > 1) break;
        if (hasActiveFocusMarker(ancestor)) return panel;
        ancestor = ancestor.parentElement || ancestor.parentNode || ancestor.host || null;
        steps += 1;
      }
    }

    return visiblePanels[0];
  }

  function findOverviewMountTarget(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const panels = Array.from(doc.querySelectorAll('[data-testid="overview-panel"]'));
    const visiblePanels = panels.filter(isVisibleElement);
    const visiblePanel = selectPreferredOverviewPanel(doc, visiblePanels) || panels[0] || null;
    if (!visiblePanel) return null;

    const overviewCard = visiblePanel.querySelector?.('[data-testid="overview-panel-overview-card"]') || null;
    const isCardLayout = Boolean(overviewCard || visiblePanel.getAttribute?.('data-layout') === 'cards');

    let scrollContainer = null;
    const directChildren = Array.from(visiblePanel.children || []);
    for (let i = directChildren.length - 1; i >= 0; i -= 1) {
      const ch = directChildren[i];
      if (!ch || ch.getAttribute?.('data-ag-compact-right-pane') === 'true') continue;
      const cls = String(ch.className || '');
      if (cls.includes('overflow-y-auto') || ch.hasAttribute?.('data-ag-overview-scroll-container')) {
        scrollContainer = ch;
        break;
      }
    }
    if (!scrollContainer) {
      const rowAnchor = visiblePanel.querySelector?.(
        '[data-testid="overview-panel-row-review"], [data-testid="overview-panel-row-files"], [data-testid="overview-panel-overview-card"]'
      );
      if (rowAnchor) {
        let p = rowAnchor.parentElement;
        while (p && p !== visiblePanel) {
          const cls = String(p.className || '');
          if (cls.includes('overflow-y-auto')) {
            scrollContainer = p;
            break;
          }
          p = p.parentElement;
        }
      }
    }
    if (!scrollContainer) {
      scrollContainer = visiblePanel;
    }

    return {
      overviewPanel: visiblePanel,
      scrollContainer,
      isCardLayout
    };
  }

  const COMPACT_PANE_CSS = `
    @keyframes ag-cp-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes ag-cp-spin-alt {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes ag-cp-subtle-breathe {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.78; }
    }
    @keyframes ag-cp-theme-sync-sweep {
      0% { background-position: -65% 0; opacity: 0.72; }
      55% { opacity: 1; }
      100% { background-position: 165% 0; opacity: 0.72; }
    }
    #${COMPACT_ROOT_ID}:not([data-ag-split-flow="true"]) {
      position: relative;
      overflow-x: clip;
    }
    #${COMPACT_ROOT_ID}[data-ag-split-flow="true"] > .ag-cp-part-top {
      position: relative;
      overflow-x: clip;
    }
    #${COMPACT_ROOT_ID}:not([data-ag-split-flow="true"])[data-theme-syncing="true"]::before,
    #${COMPACT_ROOT_ID}[data-ag-split-flow="true"][data-theme-syncing="true"] > .ag-cp-part-top::before {
      content: "";
      position: sticky;
      top: 0;
      left: 0;
      display: block;
      width: 100%;
      height: 2px;
      margin-bottom: -2px;
      z-index: 40;
      pointer-events: none;
      background-image: linear-gradient(90deg, transparent 0%, var(--ag-host-accent, #338CED) 42%, color-mix(in srgb, var(--ag-host-accent, #338CED) 78%, #ffffff) 52%, transparent 100%);
      background-size: 55% 100%;
      background-repeat: no-repeat;
      background-position: -60% 0;
      will-change: background-position, opacity;
      animation: ag-cp-theme-sync-sweep 0.65s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      #${COMPACT_ROOT_ID}:not([data-ag-split-flow="true"])[data-theme-syncing="true"]::before,
      #${COMPACT_ROOT_ID}[data-ag-split-flow="true"][data-theme-syncing="true"] > .ag-cp-part-top::before {
        animation: none !important;
        background: var(--ag-host-accent, #338CED);
        opacity: 0.65;
      }
    }
    #${COMPACT_ROOT_ID}[data-ag-lite-mode="true"],
    #${COMPACT_ROOT_ID}[data-ag-lite-mode="true"] *,
    #${COMPACT_ROOT_ID}[data-ag-lite-mode="true"]::before,
    #${COMPACT_ROOT_ID}[data-ag-lite-mode="true"] > .ag-cp-part-top::before {
      animation: none !important;
      transition: none !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    [data-ag-compact-overview="true"] {
      display: flex !important;
      flex-direction: column !important;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-slot="actions"] {
      order: -30;
      border-top: none !important;
      border-bottom: 1px solid rgba(255, 255, 255, 0.085);
      padding-bottom: 6px !important;
    }
    [data-ag-compact-overview="true"][data-ag-theme="light"] > [data-ag-ov-slot="actions"] {
      border-bottom-color: rgba(24, 24, 27, 0.11);
    }
    [data-ag-compact-overview="true"] > #${COMPACT_ROOT_ID}:not([data-ag-split-flow="true"]) {
      order: -20;
      border-top: none !important;
      border-bottom: 1px solid rgba(255, 255, 255, 0.085);
      padding-bottom: 12px;
      margin-bottom: 2px;
    }
    [data-ag-compact-overview="true"] > #${COMPACT_ROOT_ID}:not([data-ag-split-flow="true"])[data-theme="light"] {
      border-bottom-color: rgba(24, 24, 27, 0.11);
    }
    [data-ag-compact-overview="true"] > #${COMPACT_ROOT_ID}[data-ag-split-flow="true"] {
      display: contents !important;
      border: none !important;
      padding: 0 !important;
      margin: 0 !important;
    }
    #${COMPACT_ROOT_ID}[data-ag-split-flow="true"] > .ag-cp-part-top {
      order: -20;
      display: block;
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
      padding: 10px 12px 0;
      border-top: none !important;
      color: var(--ag-cp-text);
      background: var(--ag-cp-bg);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 13px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      user-select: text;
    }
    #${COMPACT_ROOT_ID}[data-ag-split-flow="true"] > .ag-cp-part-bottom {
      order: -10;
      display: block;
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
      padding: 0 12px 12px;
      border-top: none !important;
      border-bottom: 1px solid var(--ag-cp-line);
      margin-bottom: 2px;
      color: var(--ag-cp-text);
      background: var(--ag-cp-bg);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 13px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      user-select: text;
    }
    [data-ag-compact-overview="true"][data-ag-ov-has-tail="false"] > #${COMPACT_ROOT_ID}[data-ag-split-flow="true"] > .ag-cp-part-bottom {
      border-bottom: none;
      margin-bottom: 0;
    }
    #${COMPACT_ROOT_ID}[data-ag-split-flow="true"] > .ag-cp-part-bottom > .ag-cp-ctx-body-bottom > .ag-cp-sep:first-child {
      margin: 5px 0 6px;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-fused="true"] {
      border-top: none !important;
      padding: 1px 6px 0 !important;
      margin: 0 !important;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-slot="fused-subagents"] {
      order: -16;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-slot="fused-skills"] {
      order: -15;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-slot="fused-tasks"] {
      order: -14;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-slot="fused-files"] {
      order: -13;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-slot="fused-uploads"] {
      order: -12;
    }
    [data-ag-compact-overview="true"][data-ag-compact-ctx-collapsed="true"] > [data-ag-ov-fused="true"] {
      display: none !important;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-fused="true"] > button {
      display: flex !important;
      align-items: center !important;
      gap: 6px !important;
      width: 100% !important;
      border-radius: 6px !important;
      padding: 4px 6px !important;
      min-height: 26px !important;
      color: var(--ag-host-fg-muted, #9b9ba3) !important;
      transition: background-color 110ms ease, color 110ms ease, transform 90ms cubic-bezier(0.2, 0, 0, 1) !important;
    }
    [data-ag-compact-overview="true"][data-ag-theme="light"] > [data-ag-ov-fused="true"] > button {
      color: var(--ag-host-fg-muted, #63636e) !important;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-fused="true"] > button::before {
      content: "▸";
      display: inline-block;
      width: 10px;
      text-align: center;
      font-size: 10px;
      line-height: 1;
      opacity: 0.72;
      flex-shrink: 0;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-fused="true"] > button[aria-expanded="true"]::before {
      content: "▾";
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-fused="true"] > button:hover {
      background: color-mix(in srgb, var(--ag-host-fg, #efefef) 6%, transparent) !important;
      color: var(--ag-host-fg, #efefef) !important;
    }
    [data-ag-compact-overview="true"][data-ag-theme="light"] > [data-ag-ov-fused="true"] > button:hover {
      background: color-mix(in srgb, var(--ag-host-fg, #18181b) 6%, transparent) !important;
      color: var(--ag-host-fg, #18181b) !important;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-fused="true"] > button:active {
      transform: scale(0.985) translateY(0.5px);
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-fused="true"] > button > span:first-child {
      font-size: 11.5px !important;
      opacity: 1 !important;
      font-weight: 400 !important;
      color: inherit !important;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-fused="true"] > button > span:nth-of-type(2) {
      margin-left: auto !important;
      background: transparent !important;
      padding: 0 !important;
      border-radius: 0 !important;
      font-size: 11px !important;
      font-variant-numeric: tabular-nums !important;
      font-weight: 400 !important;
      opacity: 0.85 !important;
      color: inherit !important;
    }
    [data-ag-compact-overview="true"] > [data-ag-ov-fused="true"] > button > svg {
      display: none !important;
    }
    [data-ag-compact-overview="true"] > :not(#${COMPACT_ROOT_ID}):not([data-ag-ov-slot]) {
      order: 0;
    }
    #${COMPACT_ROOT_ID} {
      --ag-cp-bg: transparent;
      --ag-cp-card-bg: var(--ag-panel-card, var(--ag-host-card, #1e1e20));
      --ag-cp-hover: color-mix(in srgb, var(--ag-cp-text) 6%, transparent);
      --ag-cp-line: var(--ag-host-border, rgba(255, 255, 255, 0.085));
      --ag-cp-track: color-mix(in srgb, var(--ag-cp-text) 12%, transparent);
      --ag-cp-text: var(--ag-host-fg, var(--foreground, #efefef));
      --ag-cp-sub: var(--ag-host-fg-secondary, #c8c8ce);
      --ag-cp-muted: var(--ag-host-fg-muted, #9b9ba3);
      --ag-cp-faint: color-mix(in srgb, var(--ag-cp-muted) 78%, transparent);
      --ag-cp-accent: var(--ag-host-accent, var(--primary, #338ced));
      --ag-cp-ok: #2fbf71;
      --ag-cp-warn: #e0a028;
      --ag-cp-bad: #e5534b;
      --ag-cp-menu-bg: var(--ag-panel-popover-bg, var(--ag-panel-elevated, var(--ag-host-surface-elevated, var(--ag-host-card, #262628))));
      --ag-cp-menu-border: var(--ag-host-border, rgba(255, 255, 255, 0.11));
      --ag-cp-menu-active: color-mix(in srgb, var(--ag-cp-text) 11%, transparent);
      --ag-cp-menu-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
      --ag-cp-ac-pill-bg: color-mix(in srgb, var(--ag-cp-text) 8%, transparent);
      --ag-cp-ac-pill-hover: color-mix(in srgb, var(--ag-cp-text) 14%, transparent);
      --ag-cp-ac-check: #60a5fa;
      --ag-cp-warn-bg: rgba(224, 160, 40, 0.10);
      --ag-cp-warn-border: rgba(224, 160, 40, 0.34);
      --ag-cp-bad-bg: rgba(229, 83, 75, 0.10);
      --ag-cp-bad-border: rgba(229, 83, 75, 0.36);

      display: block;
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
      padding: 10px 11px 9px;
      color: var(--ag-cp-text);
      background: var(--ag-cp-bg);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 12px;
      line-height: 1.42;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      font-feature-settings: "cv02", "cv03", "cv04", "cv11", "ss01";
      user-select: text;
    }
    #${COMPACT_ROOT_ID}[data-card-layout="true"] {
      background: var(--ag-cp-card-bg);
      border: 1px solid var(--ag-cp-line);
      border-radius: 14px;
      padding: 12px 12px 10px;
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"]:not([data-panel-tone="dark"]),
    #${COMPACT_ROOT_ID}[data-panel-tone="light"] {
      --ag-cp-card-bg: var(--ag-panel-card, var(--ag-host-card, #ffffff));
      --ag-cp-hover: color-mix(in srgb, var(--ag-cp-text) 6%, transparent);
      --ag-cp-line: var(--ag-host-border, rgba(24, 24, 27, 0.11));
      --ag-cp-track: color-mix(in srgb, var(--ag-cp-text) 10%, transparent);
      --ag-cp-text: var(--ag-host-fg, var(--foreground, #18181b));
      --ag-cp-sub: var(--ag-host-fg-secondary, #3f3f46);
      --ag-cp-muted: var(--ag-host-fg-muted, #63636e);
      --ag-cp-faint: color-mix(in srgb, var(--ag-cp-muted) 80%, transparent);
      --ag-cp-accent: var(--ag-host-accent, var(--primary, #2563eb));
      --ag-cp-ok: #15803d;
      --ag-cp-warn: #b45309;
      --ag-cp-bad: #dc2626;
      --ag-cp-menu-bg: var(--ag-panel-popover-bg, var(--ag-panel-elevated, var(--ag-host-surface-elevated, var(--ag-host-card, #ffffff))));
      --ag-cp-menu-border: var(--ag-host-border, rgba(24, 24, 27, 0.12));
      --ag-cp-menu-active: color-mix(in srgb, var(--ag-cp-text) 8%, transparent);
      --ag-cp-menu-shadow: 0 10px 26px rgba(24, 24, 27, 0.14);
      --ag-cp-ac-pill-bg: color-mix(in srgb, var(--ag-cp-text) 6%, transparent);
      --ag-cp-ac-pill-hover: color-mix(in srgb, var(--ag-cp-text) 11%, transparent);
      --ag-cp-ac-check: #2563eb;
      --ag-cp-warn-bg: rgba(180, 83, 9, 0.08);
      --ag-cp-warn-border: rgba(180, 83, 9, 0.28);
      --ag-cp-bad-bg: rgba(220, 38, 38, 0.08);
      --ag-cp-bad-border: rgba(220, 38, 38, 0.28);
    }
    #${COMPACT_ROOT_ID} * {
      box-sizing: border-box;
    }
    #${COMPACT_ROOT_ID} .ag-cp-hdr {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-mode-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 6px;
      margin-left: -6px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 12.5px;
      font-weight: 450;
      cursor: pointer;
      outline: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-mode-btn:hover,
    #${COMPACT_ROOT_ID} .ag-cp-mode-btn:focus-visible {
      background: var(--ag-cp-hover);
    }
    #${COMPACT_ROOT_ID} .ag-cp-mode-btn:focus-visible {
      box-shadow: 0 0 0 1.5px var(--ag-cp-accent);
    }
    #${COMPACT_ROOT_ID} .ag-cp-caret {
      color: var(--ag-cp-muted);
      font-size: 9.5px;
      line-height: 1;
    }
    #${COMPACT_ROOT_ID} .ag-cp-chip {
      display: inline-flex;
      align-items: center;
      font-size: 10px;
      font-weight: 400;
      padding: 1px 6px;
      border-radius: 999px;
      border: 1px solid var(--ag-cp-line);
      color: var(--ag-cp-muted);
      white-space: nowrap;
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-export:hover { background: color-mix(in srgb, currentColor 9%, transparent) !important; }
    #${COMPACT_ROOT_ID} .ag-cp-chip.is-reported {
      color: var(--ag-cp-ok);
      border-color: color-mix(in srgb, var(--ag-cp-ok) 36%, transparent);
    }
    #${COMPACT_ROOT_ID} .ag-cp-cache-chip {
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-cache-chip.is-warm {
      color: var(--ag-cp-ok);
      border-color: color-mix(in srgb, var(--ag-cp-ok) 34%, transparent);
    }
    #${COMPACT_ROOT_ID} .ag-cp-cache-chip.is-expiring {
      color: #FBBF24;
      border-color: rgba(251, 191, 36, 0.42);
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-cache-chip.is-expiring {
      color: #B45309;
      border-color: rgba(180, 83, 9, 0.36);
    }
    #${COMPACT_ROOT_ID} .ag-cp-cache-chip.is-cold {
      color: var(--ag-cp-muted);
      border-color: var(--ag-cp-line);
    }
    #${COMPACT_ROOT_ID} .ag-cp-cache-chip.is-cold.is-rewarm-warn {
      color: #F59E0B;
      border-color: rgba(245, 158, 11, 0.36);
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-cache-chip.is-cold.is-rewarm-warn {
      color: #B45309;
      border-color: rgba(180, 83, 9, 0.32);
    }
    #${COMPACT_ROOT_ID} .ag-cp-amber-chip,
    [data-ag-native-popover-compact="true"] .ag-cp-amber-chip {
      display: inline-flex;
      align-items: center;
      font-size: 10px;
      font-weight: 400;
      padding: 1px 6px;
      border-radius: 999px;
      border: 1px solid rgba(245, 158, 11, 0.38);
      color: #F59E0B;
      white-space: nowrap;
      flex-shrink: 0;
      font-variant-numeric: tabular-nums;
      align-self: center;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-amber-chip,
    [data-ag-native-popover-compact="true"][data-theme="light"] .ag-cp-amber-chip {
      color: #B45309;
      border-color: rgba(180, 83, 9, 0.34);
    }
    #${COMPACT_ROOT_ID} .ag-cp-usage-left,
    [data-ag-native-popover-compact="true"] .ag-cp-usage-left {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-menu {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
      width: 204px;
      padding: 4px;
      border-radius: 9px;
      background: var(--ag-cp-menu-bg);
      border: 1px solid var(--ag-cp-menu-border);
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.32);
      z-index: 30;
    }
    #${COMPACT_ROOT_ID} .ag-cp-menu[hidden] {
      display: none !important;
    }
    #${COMPACT_ROOT_ID} .ag-cp-menu-item {
      appearance: none;
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 11.5px;
      text-align: left;
      cursor: pointer;
      outline: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-menu-item:hover,
    #${COMPACT_ROOT_ID} .ag-cp-menu-item:focus-visible,
    #${COMPACT_ROOT_ID} .ag-cp-menu-item[aria-checked="true"] {
      background: var(--ag-cp-menu-active);
    }
    #${COMPACT_ROOT_ID} .ag-cp-menu-item small {
      display: block;
      font-size: 10px;
      color: var(--ag-cp-muted);
      margin-top: 1px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-menu-check {
      color: var(--ag-cp-accent);
      font-weight: 450;
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-usage {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-usage-pct {
      font-size: 13.5px;
      font-weight: 450;
      letter-spacing: -0.01em;
      color: var(--ag-cp-text);
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-usage.is-warn .ag-cp-usage-pct {
      color: var(--ag-cp-warn);
    }
    #${COMPACT_ROOT_ID} .ag-cp-usage.is-bad .ag-cp-usage-pct {
      color: var(--ag-cp-bad);
    }
    #${COMPACT_ROOT_ID} .ag-cp-usage-ratio {
      font-size: 11.5px;
      color: var(--ag-cp-muted);
      text-align: right;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-bar-wrap {
      position: relative;
      margin-bottom: 4px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-bar {
      display: flex;
      width: 100%;
      height: 5px;
      border-radius: 999px;
      overflow: hidden;
      background: var(--ag-cp-track);
    }
    #${COMPACT_ROOT_ID} .ag-cp-seg {
      display: block;
      height: 100%;
      min-width: 2px;
      transition: opacity 120ms ease, filter 120ms ease;
      cursor: pointer;
    }
    #${COMPACT_ROOT_ID} .ag-cp-seg + .ag-cp-seg {
      margin-left: 1px;
    }
    #${COMPACT_ROOT_ID}[data-hl-key] .ag-cp-seg {
      opacity: 0.22;
      filter: saturate(0.5);
    }
    #${COMPACT_ROOT_ID} .ag-cp-seg.is-hl {
      opacity: 1 !important;
      filter: brightness(1.22) saturate(1.15);
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.45) inset;
    }
    #${COMPACT_ROOT_ID} .ag-cp-cline {
      position: absolute;
      top: -3px;
      bottom: -3px;
      width: 0;
      border-left: 2px dashed var(--ag-cp-warn);
      pointer-events: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-cline-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 10.5px;
      color: var(--ag-cp-muted);
      margin: 4px 0 7px;
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-cline-row.is-learned {
      justify-content: flex-end;
      color: var(--ag-cp-warn);
    }
    #${COMPACT_ROOT_ID} .ag-cp-banner {
      border-radius: 7px;
      padding: 5px 8px;
      font-size: 10.8px;
      line-height: 1.42;
      margin: 0 0 7px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-banner.is-warn {
      background: var(--ag-cp-warn-bg);
      border: 1px solid var(--ag-cp-warn-border);
      color: var(--ag-cp-warn);
    }
    #${COMPACT_ROOT_ID} .ag-cp-banner.is-bad {
      background: var(--ag-cp-bad-bg);
      border: 1px solid var(--ag-cp-bad-border);
      color: var(--ag-cp-bad);
    }
    #${COMPACT_ROOT_ID} .ag-cp-rows {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-row-wrap {
      margin: 0;
      padding: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-row {
      display: grid;
      grid-template-columns: 9px minmax(0, 1fr) 58px 46px;
      font-variant-numeric: tabular-nums;
      align-items: center;
      gap: 6px;
      padding: 3.5px 6px;
      margin: 0 -6px;
      border-radius: 6px;
      font-size: 11.5px;
      outline: none;
      transition: background-color 110ms ease;
    }
    #${COMPACT_ROOT_ID}[data-wide="true"] .ag-cp-row-wrap + .ag-cp-row-wrap .ag-cp-row {
      border-top: 1px solid color-mix(in srgb, var(--ag-cp-line) 55%, transparent);
      border-radius: 0;
    }
    #${COMPACT_ROOT_ID}[data-wide="true"] .ag-cp-row:hover,
    #${COMPACT_ROOT_ID}[data-wide="true"] .ag-cp-row.is-hl {
      border-radius: 6px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-row-caret {
      font-size: 9.5px;
      color: var(--ag-cp-faint);
      opacity: 0.45;
      margin-left: 2px;
      flex-shrink: 0;
      transition: opacity 110ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-row:hover .ag-cp-row-caret,
    #${COMPACT_ROOT_ID} .ag-cp-row[aria-expanded="true"] .ag-cp-row-caret {
      opacity: 0.9;
    }
    #${COMPACT_ROOT_ID} .ag-cp-row.is-interactive {
      cursor: pointer;
    }
    #${COMPACT_ROOT_ID} .ag-cp-row:hover,
    #${COMPACT_ROOT_ID} .ag-cp-row:focus-visible,
    #${COMPACT_ROOT_ID} .ag-cp-row.is-hl {
      background: var(--ag-cp-hover);
    }
    #${COMPACT_ROOT_ID} .ag-cp-row:focus-visible {
      box-shadow: inset 0 0 0 1px var(--ag-cp-accent);
    }
    #${COMPACT_ROOT_ID} .ag-cp-sw {
      width: 9px;
      height: 9px;
      border-radius: 2px;
      display: inline-block;
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-sw.is-dashed {
      background: transparent;
      border: 1.5px dashed var(--ag-cp-warn);
    }
    #${COMPACT_ROOT_ID} .ag-cp-sw.is-dashed-muted {
      background: transparent;
      border: 1.5px dashed var(--ag-cp-faint);
    }
    #${COMPACT_ROOT_ID} .ag-cp-name {
      color: var(--ag-cp-sub);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-name.is-expandable {
      text-decoration: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-name-text.is-dotted,
    [data-ag-native-popover-compact="true"] .ag-cp-name-text.is-dotted {
      border-bottom: 1px dotted rgba(255, 255, 255, 0.34);
      padding-bottom: 1px;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-name-text.is-dotted,
    [data-ag-native-popover-compact="true"][data-theme="light"] .ag-cp-name-text.is-dotted {
      border-bottom-color: rgba(24, 24, 27, 0.34);
    }
    #${COMPACT_ROOT_ID} .ag-cp-row:hover .ag-cp-name-text.is-dotted,
    [data-ag-native-popover-compact="true"] .ag-cp-row:hover .ag-cp-name-text.is-dotted {
      border-bottom-color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-wrap {
      margin-top: 2px;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-toggle {
      appearance: none;
      width: calc(100% + 12px);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin: 0 -6px;
      padding: 4px 6px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--ag-cp-muted);
      font: inherit;
      font-size: 11.5px;
      cursor: pointer;
      outline: none;
      transition: background-color 110ms ease, color 110ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-toggle:hover,
    #${COMPACT_ROOT_ID} .ag-cp-inv-toggle:focus-visible {
      background: var(--ag-cp-hover);
      color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-left {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-count {
      font-size: 11px;
      color: var(--ag-cp-muted);
      font-variant-numeric: tabular-nums;
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-list {
      margin: 2px 0 6px 14px;
      padding: 4px 8px;
      border-left: 1px solid var(--ag-cp-line);
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-height: 180px;
      overflow-y: auto;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 10.8px;
      color: var(--ag-cp-sub);
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-item-name {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-item-meta {
      font-size: 10px;
      color: var(--ag-cp-faint);
      margin-left: 5px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-item-tok {
      color: var(--ag-cp-muted);
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-more {
      appearance: none;
      align-self: flex-start;
      margin-top: 4px;
      padding: 3px 9px;
      border: 1px solid var(--ag-cp-line);
      border-radius: 6px;
      background: var(--ag-cp-hover);
      color: var(--ag-cp-accent);
      font: inherit;
      font-size: 11px;
      font-weight: 400;
      cursor: pointer;
      transition: transform 90ms cubic-bezier(0.2, 0, 0, 1), background-color 110ms ease, border-color 110ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-more:hover {
      border-color: color-mix(in srgb, var(--ag-cp-accent) 45%, transparent);
      background: color-mix(in srgb, var(--ag-cp-accent) 14%, transparent);
    }
    #${COMPACT_ROOT_ID} .ag-cp-inv-more:active {
      transform: scale(0.95) translateY(0.5px);
    }
    [data-ag-native-popover-compact="true"] {
      --ag-cp-hover: color-mix(in srgb, var(--ag-cp-text) 6%, transparent);
      --ag-cp-line: var(--ag-host-border, rgba(255, 255, 255, 0.08));
      --ag-cp-track: color-mix(in srgb, var(--ag-cp-text) 10%, transparent);
      --ag-cp-text: var(--ag-host-fg, var(--foreground, #f4f4f5));
      --ag-cp-sub: var(--ag-host-fg-secondary, var(--foreground, rgba(244, 244, 245, 0.9)));
      --ag-cp-muted: var(--ag-host-fg-muted, var(--muted-foreground, #a1a1aa));
      --ag-cp-faint: color-mix(in srgb, var(--ag-cp-muted) 78%, transparent);
      --ag-cp-accent: #338ced;
      --ag-cp-ok: #2fbf71;
      --ag-cp-warn: #e0a028;
      --ag-cp-bad: #e5534b;
      display: flex;
      flex-direction: column;
      gap: 2px;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      overflow-x: hidden;
      margin-top: 6px;
      margin-bottom: 2px;
      padding-bottom: 0;
      font-family: inherit;
      font-variant-numeric: tabular-nums;
      box-sizing: border-box;
    }
    [data-ag-native-popover-compact="true"][data-ag-pop-soft-divider="true"] {
      margin-bottom: 6px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--ag-cp-line);
    }
    [data-ag-native-popover-compact="true"][data-theme="light"] {
      --ag-cp-hover: color-mix(in srgb, var(--ag-cp-text) 5.5%, transparent);
      --ag-cp-line: var(--ag-host-border, rgba(24, 24, 27, 0.09));
      --ag-cp-track: color-mix(in srgb, var(--ag-cp-text) 8%, transparent);
      --ag-cp-text: var(--ag-host-fg, var(--foreground, #18181b));
      --ag-cp-sub: var(--ag-host-fg-secondary, var(--foreground, rgba(24, 24, 27, 0.88)));
      --ag-cp-muted: var(--ag-host-fg-muted, var(--muted-foreground, #71717a));
      --ag-cp-faint: color-mix(in srgb, var(--ag-cp-muted) 80%, transparent);
      --ag-cp-accent: #2563eb;
      --ag-cp-ok: #15803d;
      --ag-cp-warn: #b45309;
      --ag-cp-bad: #dc2626;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-usage {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-usage-pct {
      font-size: 13.5px;
      font-weight: 450;
      line-height: 1.35;
      color: var(--ag-cp-text);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-usage-ratio {
      font-size: 12.5px;
      line-height: 1.35;
      color: var(--ag-cp-muted);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-bar-wrap {
      position: relative;
      margin: 6px 0 8px;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-bar {
      display: flex;
      width: 100%;
      height: 6px;
      border-radius: 999px;
      overflow: hidden;
      background: var(--ag-cp-track);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-seg {
      display: block;
      height: 100%;
      min-width: 2px;
      transition: opacity 110ms ease, filter 110ms ease;
      cursor: pointer;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-seg + .ag-cp-seg {
      margin-left: 1px;
    }
    [data-ag-native-popover-compact="true"][data-hl-key] .ag-cp-seg {
      opacity: 0.22;
      filter: saturate(0.5);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-seg.is-hl {
      opacity: 1 !important;
      filter: brightness(1.22) saturate(1.15);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-cline {
      position: absolute;
      top: -2px;
      bottom: -2px;
      width: 0;
      border-left: 1.5px dashed var(--ag-cp-warn);
      pointer-events: none;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-pop-scroll {
      max-height: none;
      overflow: visible;
      padding-right: 0;
      min-width: 0;
      max-width: 100%;
      box-sizing: border-box;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-rows {
      margin: 0;
      padding: 0;
      list-style: none;
      min-width: 0;
      max-width: 100%;
      box-sizing: border-box;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-rows > li {
      min-width: 0;
      max-width: 100%;
      box-sizing: border-box;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-row {
      display: grid;
      grid-template-columns: 8px minmax(0, 1fr) 62px 46px;
      font-variant-numeric: tabular-nums;
      align-items: center;
      gap: 7px;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      padding: 3.5px 0;
      margin: 0;
      box-sizing: border-box;
      border-radius: 6px;
      font-size: 12.5px;
      line-height: 1.38;
      cursor: pointer;
      transition: background-color 110ms ease, color 110ms ease;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-row:hover,
    [data-ag-native-popover-compact="true"] .ag-cp-row.is-hl {
      background: var(--ag-cp-hover);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-row:focus-visible {
      outline: none;
      box-shadow: inset 0 0 0 1.5px var(--ag-cp-accent, #3b82f6);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-row.is-meta {
      cursor: default;
      color: var(--ag-cp-muted);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-sw {
      width: 8px;
      height: 8px;
      border-radius: 2.5px;
      display: inline-block;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-name {
      color: var(--ag-cp-sub);
      min-width: 0;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      box-sizing: border-box;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-name-text {
      min-width: 0;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      box-sizing: border-box;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-pop-caret {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 11px;
      height: 11px;
      flex: 0 0 11px;
      color: var(--ag-cp-muted);
      opacity: 0.78;
      transform: rotate(0deg);
      transition: transform 150ms cubic-bezier(0.23, 1, 0.32, 1), opacity 150ms ease;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-row[aria-expanded="true"] .ag-cp-pop-caret {
      transform: rotate(90deg);
      opacity: 1;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-row.is-meta .ag-cp-name {
      color: var(--ag-cp-muted);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-num {
      color: var(--ag-cp-muted);
      font-size: 12px;
      text-align: right;
      white-space: nowrap;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-pct {
      color: var(--ag-cp-text);
      text-align: right;
      font-weight: 400;
      white-space: nowrap;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-sep {
      height: 1px;
      background: var(--ag-cp-line);
      margin: 5px 0;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-detail {
      margin: 2px 0 4px 12px;
      padding: 4px 6px;
      border-left: 1px solid var(--ag-cp-line);
      font-size: 11.5px;
      color: var(--ag-cp-muted);
      display: flex;
      flex-direction: column;
      gap: 2.5px;
      min-width: 0;
      max-width: calc(100% - 12px);
      overflow-x: hidden;
      box-sizing: border-box;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-detail-meta {
      min-width: 0;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 10.5px;
      color: var(--ag-cp-faint);
      box-sizing: border-box;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-subrow {
      display: grid;
      grid-template-columns: 7px minmax(0, 1fr) 56px 42px;
      font-variant-numeric: tabular-nums;
      align-items: center;
      gap: 5px;
      width: 100%;
      min-width: 0;
      max-width: 100%;
      overflow: hidden;
      box-sizing: border-box;
      color: var(--ag-cp-sub);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-subrow-sw {
      width: 6px;
      height: 6px;
      border-radius: 2px;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-subrow-label {
      display: block;
      min-width: 0;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      box-sizing: border-box;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-subrow-meta {
      min-width: 0;
      max-width: 100%;
      margin-inline-start: 5px;
      font-size: 10px;
      color: var(--ag-cp-faint);
      box-sizing: border-box;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-pop-more-btn {
      align-self: flex-start;
      appearance: none;
      border: none;
      background: transparent;
      color: var(--ag-cp-accent);
      font: inherit;
      font-size: 11px;
      line-height: 1.4;
      padding: 2px 5px;
      margin-top: 2px;
      border-radius: 4px;
      cursor: pointer;
      transition: background-color 120ms ease, transform 120ms ease;
    }
    [data-ag-native-popover-compact="true"] .ag-cp-pop-more-btn:hover {
      background: var(--ag-cp-hover);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-pop-more-btn:active {
      transform: scale(0.97);
    }
    [data-ag-native-popover-compact="true"] .ag-cp-pop-more-btn:focus-visible {
      outline: none;
      box-shadow: 0 0 0 1.5px var(--ag-cp-accent, #3b82f6);
    }
    @media (prefers-reduced-motion: reduce) {
      [data-ag-native-popover-compact="true"] .ag-cp-pop-caret,
      [data-ag-native-popover-compact="true"] .ag-cp-pop-more-btn {
        transition: none;
      }
    }
    #${COMPACT_ROOT_ID} .ag-cp-num {
      color: var(--ag-cp-muted);
      text-align: right;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-pct {
      color: var(--ag-cp-text);
      text-align: right;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-row.is-meta .ag-cp-name {
      color: var(--ag-cp-muted);
    }
    #${COMPACT_ROOT_ID} .ag-cp-row.is-meta .ag-cp-num,
    #${COMPACT_ROOT_ID} .ag-cp-row.is-meta .ag-cp-pct {
      color: var(--ag-cp-muted);
    }
    #${COMPACT_ROOT_ID} .ag-cp-row.is-meta.is-warn .ag-cp-name,
    #${COMPACT_ROOT_ID} .ag-cp-row.is-meta.is-warn .ag-cp-num,
    #${COMPACT_ROOT_ID} .ag-cp-row.is-meta.is-warn .ag-cp-pct {
      color: var(--ag-cp-warn);
      font-weight: 400;
    }
    #${COMPACT_ROOT_ID} .ag-cp-detail {
      margin: 2px 0 6px 17px;
      padding: 5px 8px;
      border-left: 2px solid var(--ag-cp-line);
      font-size: 10.8px;
      color: var(--ag-cp-sub);
      display: flex;
      flex-direction: column;
      gap: 3.5px;
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-detail-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 5px;
      color: var(--ag-cp-muted);
      font-size: 10.2px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-subrow {
      display: grid;
      grid-template-columns: 8px minmax(0, 1fr) 58px 46px;
      font-variant-numeric: tabular-nums;
      align-items: center;
      gap: 6px;
      cursor: default;
      border-radius: 5px;
      padding: 2px 4px;
      margin: 0 -4px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-subrow.is-clickable,
    #${COMPACT_ROOT_ID} .ag-cp-inv-item.is-clickable,
    [data-ag-native-popover-compact="true"] .ag-cp-subrow.is-clickable {
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-subrow.is-clickable:hover,
    #${COMPACT_ROOT_ID} .ag-cp-subrow.is-clickable:focus-visible,
    #${COMPACT_ROOT_ID} .ag-cp-inv-item.is-clickable:hover,
    #${COMPACT_ROOT_ID} .ag-cp-inv-item.is-clickable:focus-visible,
    [data-ag-native-popover-compact="true"] .ag-cp-subrow.is-clickable:hover,
    [data-ag-native-popover-compact="true"] .ag-cp-subrow.is-clickable:focus-visible {
      background: var(--ag-cp-hover);
      color: var(--ag-cp-text);
      outline: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-subrow.is-clickable:focus-visible,
    #${COMPACT_ROOT_ID} .ag-cp-inv-item.is-clickable:focus-visible,
    [data-ag-native-popover-compact="true"] .ag-cp-subrow.is-clickable:focus-visible {
      box-shadow: inset 0 0 0 1.5px var(--ag-cp-accent, #3b82f6);
    }
    #${COMPACT_ROOT_ID} .ag-cp-subrow-label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-subrow-meta {
      margin-inline-start: 5px;
      font-size: 9.8px;
      color: var(--ag-cp-faint);
    }
    #${COMPACT_ROOT_ID} .ag-cp-file-viewer,
    [data-ag-native-popover-compact="true"] .ag-cp-file-viewer {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 4px 0 6px;
      color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-bar,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--ag-cp-line);
      min-width: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-back,
    #${COMPACT_ROOT_ID} .ag-cp-fv-open,
    #${COMPACT_ROOT_ID} .ag-cp-fv-reveal,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-back,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-open,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-reveal {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 7px;
      border: 1px solid var(--ag-cp-line);
      border-radius: 6px;
      background: transparent;
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 11px;
      line-height: 1.3;
      cursor: pointer;
      flex-shrink: 0;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-back:hover,
    #${COMPACT_ROOT_ID} .ag-cp-fv-back:focus-visible,
    #${COMPACT_ROOT_ID} .ag-cp-fv-open:hover,
    #${COMPACT_ROOT_ID} .ag-cp-fv-open:focus-visible,
    #${COMPACT_ROOT_ID} .ag-cp-fv-reveal:hover,
    #${COMPACT_ROOT_ID} .ag-cp-fv-reveal:focus-visible,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-back:hover,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-back:focus-visible,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-open:hover,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-open:focus-visible,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-reveal:hover,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-reveal:focus-visible {
      background: var(--ag-cp-hover);
      outline: none;
      box-shadow: inset 0 0 0 1px var(--ag-cp-accent, #3b82f6);
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-title-wrap,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-title-wrap {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-title,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-title {
      font-size: 11.5px;
      font-weight: 450;
      color: var(--ag-cp-text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-scope,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-scope {
      font-size: 10px;
      color: var(--ag-cp-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-banner,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-banner {
      padding: 6px 8px;
      border-radius: 6px;
      font-size: 11px;
      line-height: 1.45;
      background: rgba(245, 158, 11, 0.14);
      border: 1px solid rgba(245, 158, 11, 0.35);
      color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-status,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-status {
      padding: 12px 8px;
      font-size: 11.5px;
      color: var(--ag-cp-muted);
      text-align: center;
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-error,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-error {
      padding: 10px 10px;
      border-radius: 6px;
      font-size: 11.5px;
      line-height: 1.45;
      background: rgba(239, 68, 68, 0.12);
      border: 1px solid rgba(239, 68, 68, 0.32);
      color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-body,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-body {
      max-height: 520px;
      overflow: auto;
      border: 1px solid var(--ag-cp-line);
      border-radius: 7px;
      background: var(--ag-cp-surface-2, rgba(127, 127, 127, 0.08));
      padding: 8px 10px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-fv-pre,
    [data-ag-native-popover-compact="true"] .ag-cp-fv-pre {
      margin: 0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11px;
      line-height: 1.5;
      color: var(--ag-cp-text);
      white-space: pre-wrap;
      word-break: break-word;
      overflow-wrap: anywhere;
      unicode-bidi: plaintext;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-fv-body,
    [data-ag-native-popover-compact="true"][data-theme="light"] .ag-cp-fv-body {
      background: rgba(15, 23, 42, 0.04);
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-fv-banner,
    [data-ag-native-popover-compact="true"][data-theme="light"] .ag-cp-fv-banner {
      background: rgba(245, 158, 11, 0.12);
      color: #78350f;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-fv-error,
    [data-ag-native-popover-compact="true"][data-theme="light"] .ag-cp-fv-error {
      background: rgba(239, 68, 68, 0.08);
      color: #991b1b;
    }
    #${COMPACT_ROOT_ID} .ag-cp-subrow-sw {
      width: 7px;
      height: 7px;
      border-radius: 2px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-sep {
      height: 1px;
      background: var(--ag-cp-line);
      margin: 8px 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-deferred-hdr {
      font-size: 11px;
      color: var(--ag-cp-faint);
      margin: 0 0 4px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-sec-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin: 10px 0 6px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-sec-toggle {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 5px;
      margin-left: -5px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 12.5px;
      font-weight: 450;
      cursor: pointer;
    }
    #${COMPACT_ROOT_ID} .ag-cp-sec-toggle:hover,
    #${COMPACT_ROOT_ID} .ag-cp-sec-toggle:focus-visible {
      background: var(--ag-cp-hover);
      outline: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-acct {
      font-size: 10.8px;
      color: var(--ag-cp-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 170px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-list[hidden] {
      display: none !important;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      overflow: visible;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 5px;
      margin: 0 -6px;
      padding: 5px 6px;
      border-radius: 8px;
      font-variant-numeric: tabular-nums;
      outline: none;
      transition: background-color 120ms ease, box-shadow 120ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q:hover,
    #${COMPACT_ROOT_ID} .ag-cp-q:focus-within {
      background: var(--ag-cp-hover);
    }
    #${COMPACT_ROOT_ID} .ag-cp-q:focus-visible {
      background: var(--ag-cp-hover);
      box-shadow: inset 0 0 0 1px var(--ag-cp-accent);
    }
    #${COMPACT_ROOT_ID} .ag-cp-q[data-pool-theme="claude"]:focus-visible {
      box-shadow: inset 0 0 0 1px #FB923C;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-lbl {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11.5px;
      font-weight: 400;
      color: var(--ag-cp-sub);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q[data-pool-theme="claude"] .ag-cp-q-lbl {
      color: #FDBA74;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-q[data-pool-theme="claude"] .ag-cp-q-lbl {
      color: #C2410C;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-pool-dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      flex-shrink: 0;
      background: #FB923C;
      box-shadow: 0 0 0 2px rgba(251, 146, 60, 0.22);
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-q-pool-dot {
      background: #EA580C;
      box-shadow: 0 0 0 2px rgba(234, 88, 12, 0.18);
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-cells {
      display: grid;
      grid-template-columns: repeat(10, minmax(0, 1fr));
      gap: 3px;
      height: 6px;
      width: 100%;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-cell {
      position: relative;
      display: block;
      height: 100%;
      border-radius: 2.5px;
      background: rgba(255, 255, 255, 0.10);
      overflow: hidden;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-q-cell {
      background: rgba(24, 24, 27, 0.11);
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-list.is-syncing-subtle {
      animation: ag-cp-subtle-breathe 960ms cubic-bezier(0.22, 1, 0.36, 1) 2;
      transition: opacity 180ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-cell-fill {
      display: block;
      height: 100%;
      border-radius: 2px;
      transition: width 260ms cubic-bezier(0.22, 1, 0.36, 1), background-color 200ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-pct {
      font-size: 11.5px;
      font-weight: 450;
      text-align: right;
      white-space: nowrap;
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-pct.is-ok { color: var(--ag-cp-ok); }
    #${COMPACT_ROOT_ID} .ag-cp-q-pct.is-warn { color: var(--ag-cp-warn); }
    #${COMPACT_ROOT_ID} .ag-cp-q-pct.is-bad { color: var(--ag-cp-bad); }
    #${COMPACT_ROOT_ID} .ag-cp-q-pct.is-unknown { color: var(--ag-cp-muted); font-weight: 400; }
    #${COMPACT_ROOT_ID} .ag-cp-q-forecast {
      font-size: 10.6px;
      font-weight: 400;
      line-height: 1.35;
      padding-left: 1px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-forecast.is-over-pace {
      color: #FBBF24;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-q-forecast.is-over-pace {
      color: #B45309;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-forecast.is-exhausted {
      color: var(--ag-cp-bad);
      font-weight: 450;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-sub {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 2px 6px;
      font-size: 10.2px;
      color: var(--ag-cp-faint);
      line-height: 1.3;
      padding-left: 1px;
      min-width: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-sub-text {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-lbl {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-acct {
      min-width: 0;
      max-width: 58%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-pacing-warn {
      color: #FBBF24;
      font-weight: 450;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-q-pacing-warn {
      color: #B45309;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-tip {
      position: absolute;
      left: 0;
      right: 0;
      bottom: calc(100% + 6px);
      z-index: 45;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--ag-cp-menu-border);
      background: var(--ag-cp-menu-bg);
      box-shadow: var(--ag-cp-menu-shadow);
      color: var(--ag-cp-text);
      font-size: 10.8px;
      line-height: 1.45;
      opacity: 0;
      visibility: hidden;
      transform: translateY(3px);
      pointer-events: none;
      transition: opacity 130ms ease, transform 130ms ease, visibility 130ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q:hover .ag-cp-q-tip,
    #${COMPACT_ROOT_ID} .ag-cp-q:focus .ag-cp-q-tip,
    #${COMPACT_ROOT_ID} .ag-cp-q:focus-visible .ag-cp-q-tip,
    #${COMPACT_ROOT_ID} .ag-cp-q:focus-within .ag-cp-q-tip,
    #${COMPACT_ROOT_ID} .ag-cp-q.is-tip-open .ag-cp-q-tip {
      opacity: 1;
      visibility: visible;
      transform: translateY(0);
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-tip-title {
      font-size: 10.2px;
      font-weight: 450;
      color: var(--ag-cp-muted);
      margin-bottom: 3px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-tip-summary {
      font-size: 11px;
      font-weight: 450;
      color: var(--ag-cp-text);
      margin-bottom: 5px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-tip-summary.is-over-pace {
      color: #FBBF24;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-q-tip-summary.is-over-pace {
      color: #B45309;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-tip-summary.is-exhausted {
      color: var(--ag-cp-bad);
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-tip-rows {
      display: flex;
      flex-direction: column;
      gap: 2px;
      border-top: 1px solid var(--ag-cp-line);
      padding-top: 4px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-tip-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 10.4px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-tip-k {
      color: var(--ag-cp-muted);
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-tip-v {
      color: var(--ag-cp-text);
      font-weight: 400;
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-empty {
      font-size: 11.2px;
      color: var(--ag-cp-muted);
      padding: 4px 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-q-empty.is-bad { color: var(--ag-cp-bad); }
    #${COMPACT_ROOT_ID} .ag-cp-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px 8px;
      margin-top: 8px;
      padding-top: 7px;
      border-top: 1px solid var(--ag-cp-line);
      font-size: 10.5px;
      color: var(--ag-cp-faint);
    }
    #${COMPACT_ROOT_ID} .ag-cp-foot-left {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-foot-status.is-warn { color: var(--ag-cp-warn); }
    #${COMPACT_ROOT_ID} .ag-cp-foot-status.is-bad { color: var(--ag-cp-bad); }
    #${COMPACT_ROOT_ID} .ag-cp-link-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 22px;
      border: 1px solid var(--ag-cp-line);
      background: var(--ag-cp-hover);
      padding: 0 7px;
      margin: 0;
      font: inherit;
      font-size: 10.5px;
      font-weight: 400;
      color: var(--ag-cp-sub);
      cursor: pointer;
      white-space: nowrap;
      border-radius: 6px;
      outline: none;
      transition: transform 90ms cubic-bezier(0.2, 0, 0, 1), background-color 110ms ease, border-color 110ms ease, color 110ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-link-btn:hover:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-link-btn:focus-visible:not(:disabled) {
      border-color: color-mix(in srgb, var(--ag-cp-accent) 48%, transparent);
      background: color-mix(in srgb, var(--ag-cp-accent) 14%, transparent);
      color: var(--ag-cp-text);
      text-decoration: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-link-btn:active:not(:disabled) {
      transform: scale(0.94) translateY(0.5px);
      background: color-mix(in srgb, var(--ag-cp-accent) 22%, transparent);
    }
    #${COMPACT_ROOT_ID} .ag-cp-link-btn:disabled {
      opacity: 0.56;
      color: var(--ag-cp-muted);
      cursor: not-allowed;
      text-decoration: none;
    }
    #${COMPACT_ROOT_ID} [data-testid="ag-compact-quota-refresh"] {
      min-inline-size: 8em;
      justify-content: center;
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-refresh-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-refresh-icon .ag-cp-ico-done {
      display: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-refreshing .ag-cp-refresh-icon .ag-cp-ico-refresh,
    #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-spinning .ag-cp-refresh-icon .ag-cp-ico-refresh,
    #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-spin-once .ag-cp-refresh-icon .ag-cp-ico-refresh {
      transform-origin: 50% 50%;
      animation: ag-cp-spin 540ms cubic-bezier(0.22, 1, 0.36, 1) 1 both;
    }
    #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-refreshing.is-spin-alt .ag-cp-refresh-icon .ag-cp-ico-refresh,
    #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-spinning.is-spin-alt .ag-cp-refresh-icon .ag-cp-ico-refresh {
      transform-origin: 50% 50%;
      animation: ag-cp-spin-alt 540ms cubic-bezier(0.22, 1, 0.36, 1) 1 both;
    }
    #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-refresh-done .ag-cp-refresh-icon .ag-cp-ico-refresh {
      display: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-refresh-done .ag-cp-refresh-icon .ag-cp-ico-done {
      display: inline-block;
      color: var(--ag-cp-ok, #2FBF71);
    }
    #${COMPACT_ROOT_ID} button:not(:disabled) {
      transition: transform 90ms cubic-bezier(0.2, 0, 0, 1), background-color 110ms ease, border-color 110ms ease, color 110ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-row.is-interactive {
      transition: background-color 110ms ease, color 110ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ctl-btn:active:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-pill:active:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-ac-trigger:active:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-ok:active:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-seg-tab:active:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-mode-btn:active:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-sec-toggle:active:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-export:active:not(:disabled) {
      transform: scale(0.95) translateY(0.5px);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt:active:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-inv-toggle:active:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-len-toggle:active:not(:disabled) {
      transform: scale(0.985);
    }
    #${COMPACT_ROOT_ID} .ag-cp-hdr-right {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn,
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn:focus,
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn:focus-visible,
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn[aria-pressed],
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn[data-active],
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn[data-state] {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 22px;
      padding: 0 8px;
      border-radius: 6px;
      border: 1px solid var(--ag-cp-line, var(--ag-cp-border)) !important;
      border-color: var(--ag-cp-line, var(--ag-cp-border)) !important;
      background: var(--ag-cp-ac-pill-bg) !important;
      background-color: var(--ag-cp-ac-pill-bg) !important;
      color: var(--ag-cp-text) !important;
      font: inherit;
      font-size: 11px;
      font-weight: 400;
      line-height: 1;
      cursor: pointer;
      white-space: nowrap;
      outline: none !important;
      box-shadow: none !important;
      transform: scale(1);
      transition: transform 85ms cubic-bezier(0.2, 0, 0, 1), background-color 120ms ease, color 120ms ease !important;
    }
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn:hover {
      border-color: rgba(255, 255, 255, 0.20) !important;
      background: rgba(255, 255, 255, 0.10) !important;
      background-color: rgba(255, 255, 255, 0.10) !important;
      color: #f4f4f5 !important;
      outline: none !important;
      box-shadow: none !important;
    }
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn:active,
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn:hover:active,
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn:focus:active,
    #${COMPACT_ROOT_ID} .ag-cp-hdr-switch-btn:focus-visible:active {
      border-color: rgba(255, 255, 255, 0.24) !important;
      background: rgba(255, 255, 255, 0.16) !important;
      background-color: rgba(255, 255, 255, 0.16) !important;
      color: #ffffff !important;
      transform: scale(0.93) !important;
      outline: none !important;
      box-shadow: none !important;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn,
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn:focus,
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn:focus-visible,
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn[aria-pressed],
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn[data-active],
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn[data-state] {
      border: 1px solid var(--ag-cp-line) !important;
      border-color: var(--ag-cp-line) !important;
      background: var(--ag-cp-ac-pill-bg) !important;
      background-color: var(--ag-cp-ac-pill-bg) !important;
      color: var(--ag-cp-text) !important;
      outline: none !important;
      box-shadow: none !important;
      transform: scale(1);
      transition: transform 85ms cubic-bezier(0.2, 0, 0, 1), background-color 120ms ease, color 120ms ease !important;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn:hover {
      border-color: rgba(24, 24, 27, 0.20) !important;
      background: rgba(24, 24, 27, 0.08) !important;
      background-color: rgba(24, 24, 27, 0.08) !important;
      color: #18181b !important;
      outline: none !important;
      box-shadow: none !important;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn:active,
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn:hover:active,
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn:focus:active,
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-hdr-switch-btn:focus-visible:active {
      border-color: rgba(24, 24, 27, 0.24) !important;
      background: rgba(24, 24, 27, 0.13) !important;
      background-color: rgba(24, 24, 27, 0.13) !important;
      color: #09090b !important;
      transform: scale(0.93) !important;
      outline: none !important;
      box-shadow: none !important;
    }
    #${COMPACT_ROOT_ID} .ag-cp-collapsed-pct {
      font-size: 11.5px;
      font-weight: 450;
      color: var(--ag-cp-sub);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ctx-body[hidden] {
      display: none !important;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-box {
      position: relative;
      margin: 6px 0 10px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-height: 26px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-title {
      font-size: 11.8px;
      font-weight: 400;
      color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-trigger {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
      gap: 5px;
      height: 24px;
      padding: 0 8px 0 10px;
      border: none;
      border-radius: 7px;
      background: var(--ag-cp-ac-pill-bg);
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 11.5px;
      font-weight: 400;
      cursor: pointer;
      white-space: nowrap;
      outline: none;
      transition: background-color 120ms ease, color 120ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-trigger:hover:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-ac-trigger:focus-visible:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-ac-trigger[aria-expanded="true"] {
      background: var(--ag-cp-ac-pill-hover);
      color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-trigger:disabled {
      opacity: 0.48;
      cursor: not-allowed;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-chevron {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--ag-cp-muted);
      flex-shrink: 0;
      transition: transform 140ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-trigger[aria-expanded="true"] .ag-cp-ac-chevron {
      color: var(--ag-cp-sub);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-hint {
      font-size: 10.5px;
      line-height: 1.42;
      color: var(--ag-cp-muted);
      margin-top: 3px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ctl-wrap {
      position: relative;
      margin-top: 4px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-compact-action-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-top: 7px;
      padding-top: 2px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-compact-action-hint {
      font-size: 10.8px;
      color: var(--ag-cp-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-compact-action-hint.is-warn {
      color: var(--ag-cp-warn);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ctl-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 23px;
      padding: 0 8px;
      border: 1px solid var(--ag-cp-menu-border);
      border-radius: 6px;
      background: var(--ag-cp-hover);
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 10.8px;
      font-weight: 400;
      line-height: 1;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      outline: none;
      transition: background-color 110ms ease, border-color 110ms ease, color 110ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ctl-btn:hover:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-ctl-btn:focus-visible:not(:disabled) {
      border-color: var(--ag-cp-accent);
      background: color-mix(in srgb, var(--ag-cp-accent) 14%, transparent);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ctl-btn.is-active {
      border-color: var(--ag-cp-warn-border);
      color: var(--ag-cp-warn);
      background: var(--ag-cp-warn-bg);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ctl-btn.is-primary {
      border-color: color-mix(in srgb, var(--ag-cp-accent) 55%, transparent);
      color: var(--ag-cp-accent);
      background: color-mix(in srgb, var(--ag-cp-accent) 12%, transparent);
      font-weight: 450;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ctl-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    @keyframes ag-cp-menu-pop-in {
      from {
        opacity: 0;
        transform: translate3d(0, -4px, 0) scale(0.96);
      }
      to {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
      }
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-menu {
      position: absolute;
      right: 0;
      top: 31px;
      z-index: 30;
      width: min(214px, 100%);
      max-height: min(320px, calc(100vh - 32px));
      overflow-y: auto;
      padding: 6px;
      border-radius: 12px;
      border: 1px solid var(--ag-cp-menu-border);
      background: var(--ag-cp-menu-bg);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.46);
      display: flex;
      flex-direction: column;
      gap: 2px;
      transform-origin: top right;
      will-change: transform, opacity;
      animation: ag-cp-menu-pop-in 190ms cubic-bezier(0.22, 1.12, 0.36, 1) both;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-menu.is-drop-up {
      top: auto;
      bottom: 31px;
      transform-origin: bottom right;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-menu[hidden] {
      display: none !important;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt {
      appearance: none;
      width: 100%;
      height: 30px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 0 9px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 12px;
      text-align: left;
      cursor: pointer;
      outline: none;
      transition: background-color 110ms ease, color 110ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt:hover:not(.is-selected),
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt:focus-visible:not(.is-selected) {
      background: var(--ag-cp-hover);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt.is-selected {
      background: var(--ag-cp-menu-active);
      color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt.is-immediate:not(.is-selected) {
      color: var(--ag-cp-faint);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt.is-immediate:not(.is-selected):hover {
      color: var(--ag-cp-sub);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt-main {
      display: inline-flex;
      align-items: baseline;
      gap: 10px;
      min-width: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt-label {
      font-size: 12px;
      font-weight: 400;
      line-height: 1.2;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt.is-selected .ag-cp-ac-opt-label {
      font-weight: 400;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-opt-tag {
      font-size: 10.8px;
      color: var(--ag-cp-faint);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-check {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--ag-cp-ac-check);
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-divider {
      height: 1px;
      margin: 4px 6px;
      background: var(--ag-cp-line);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-trigger {
      color: var(--ag-cp-sub);
      height: 32px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-trigger .ag-cp-ac-opt-label {
      font-size: 12.5px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-box {
      padding: 4px 4px 2px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-row {
      display: flex;
      align-items: center;
      gap: 5px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-input {
      flex: 1 1 auto;
      min-width: 0;
      height: 28px;
      padding: 0 8px;
      border: 1px solid var(--ag-cp-menu-border);
      border-radius: 7px;
      background: var(--ag-cp-hover);
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 12px;
      outline: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-input:focus,
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-input:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--ag-cp-menu-border);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-ok {
      appearance: none;
      height: 28px;
      padding: 0 10px;
      border: none;
      border-radius: 7px;
      background: var(--ag-cp-ac-check);
      color: #ffffff;
      font: inherit;
      font-size: 12px;
      font-weight: 400;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      outline: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-ok:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-hint {
      font-size: 11px;
      line-height: 1.35;
      color: var(--ag-cp-muted);
      padding: 0 2px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-hint.is-error {
      color: var(--ag-cp-bad);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-custom-hint.is-warn {
      color: var(--ag-cp-warn);
    }
    #${COMPACT_ROOT_ID} .ag-cp-ac-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 4px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-pill {
      appearance: none;
      height: 23px;
      padding: 0 5px;
      border: 1px solid var(--ag-cp-line);
      border-radius: 5px;
      background: transparent;
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 11px;
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      outline: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-pill:hover:not(:disabled),
    #${COMPACT_ROOT_ID} .ag-cp-pill:focus-visible:not(:disabled) {
      border-color: var(--ag-cp-accent);
      background: var(--ag-cp-hover);
    }
    #${COMPACT_ROOT_ID} .ag-cp-pill.is-selected {
      border-color: color-mix(in srgb, var(--ag-cp-accent) 60%, transparent);
      background: color-mix(in srgb, var(--ag-cp-accent) 14%, transparent);
      color: var(--ag-cp-accent);
      font-weight: 450;
    }
    #${COMPACT_ROOT_ID} .ag-cp-pill:disabled {
      opacity: 0.42;
      cursor: not-allowed;
    }
    #${COMPACT_ROOT_ID} .ag-cp-inline-form {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-input {
      flex: 1 1 auto;
      min-width: 0;
      height: 23px;
      padding: 0 6px;
      border: 1px solid var(--ag-cp-line);
      border-radius: 5px;
      background: var(--ag-cp-track);
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 11px;
      outline: none;
    }
    #${COMPACT_ROOT_ID} .ag-cp-input:focus,
    #${COMPACT_ROOT_ID} .ag-cp-input:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--ag-cp-line);
    }
    #${COMPACT_ROOT_ID} .ag-cp-inline-feedback {
      margin-top: 4px;
      font-size: 11px;
      line-height: 1.35;
      color: var(--ag-cp-muted);
    }
    #${COMPACT_ROOT_ID} .ag-cp-inline-feedback.is-warn { color: var(--ag-cp-warn); }
    #${COMPACT_ROOT_ID} .ag-cp-inline-feedback.is-bad { color: var(--ag-cp-bad); }
    #${COMPACT_ROOT_ID} .ag-cp-inline-feedback.is-ok { color: var(--ag-cp-ok); }
    #${COMPACT_ROOT_ID} .ag-cp-len-toggle {
      appearance: none;
      width: calc(100% + 12px);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin: 2px -6px 0;
      padding: 4px 6px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--ag-cp-sub);
      font: inherit;
      font-size: 11.5px;
      cursor: pointer;
      outline: none;
      transition: background-color 110ms ease, color 110ms ease;
    }
    #${COMPACT_ROOT_ID} .ag-cp-len-toggle:hover,
    #${COMPACT_ROOT_ID} .ag-cp-len-toggle:focus-visible {
      background: var(--ag-cp-hover);
      color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-len-left {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-len-badge {
      font-size: 11px;
      color: var(--ag-cp-muted);
      font-weight: 400;
      font-variant-numeric: tabular-nums;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 56%;
    }
    #${COMPACT_ROOT_ID} .ag-cp-len-badge.is-warn { color: var(--ag-cp-warn); }
    #${COMPACT_ROOT_ID} .ag-cp-len-panel {
      margin-top: 5px;
      padding: 8px;
      border-radius: 8px;
      border: 1px solid var(--ag-cp-line);
      background: var(--ag-cp-card-bg);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-len-panel[hidden] {
      display: none !important;
    }
    #${COMPACT_ROOT_ID} .ag-cp-len-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-seg-tabs {
      display: inline-flex;
      padding: 1px;
      border-radius: 6px;
      border: 1px solid var(--ag-cp-line);
      background: var(--ag-cp-track);
      gap: 2px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-seg-tab {
      appearance: none;
      border: none;
      border-radius: 4px;
      padding: 2px 6px;
      background: transparent;
      color: var(--ag-cp-muted);
      font: inherit;
      font-size: 10.5px;
      cursor: pointer;
    }
    #${COMPACT_ROOT_ID} .ag-cp-seg-tab.is-active {
      background: color-mix(in srgb, var(--ag-cp-accent) 16%, transparent);
      color: var(--ag-cp-accent);
      font-weight: 450;
    }
    #${COMPACT_ROOT_ID} .ag-cp-len-status {
      font-size: 10.5px;
      color: var(--ag-cp-faint);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-len-status.is-warn { color: var(--ag-cp-warn); }
    #${COMPACT_ROOT_ID} .ag-cp-len-status.is-ok { color: var(--ag-cp-ok); }
    #${COMPACT_ROOT_ID} .ag-cp-len-actions {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-wrap {
      margin: 0 0 8px;
      border-radius: 9px;
      border: 1px solid var(--ag-cp-line);
      background: rgba(255, 255, 255, 0.025);
      overflow: hidden;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-kx-wrap {
      background: rgba(24, 24, 27, 0.024);
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-wrap[data-kx-running="true"] {
      border-color: color-mix(in srgb, var(--ag-cp-accent) 34%, var(--ag-cp-line));
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-bar {
      appearance: none;
      width: 100%;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--ag-cp-text);
      font: inherit;
      font-size: 11px;
      line-height: 1.35;
      text-align: left;
      cursor: pointer;
      outline: none;
      transition: background-color 150ms ease, transform 140ms cubic-bezier(0.23, 1, 0.32, 1);
    }
    @media (hover: hover) and (pointer: fine) {
      #${COMPACT_ROOT_ID} .ag-cp-kx-bar:hover {
        background: var(--ag-cp-hover);
      }
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-bar:active:not(:disabled) {
      transform: scale(0.98);
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-bar:focus-visible {
      outline: 2px solid var(--ag-cp-accent);
      outline-offset: -2px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      flex-shrink: 0;
      background: var(--ag-cp-ok);
      opacity: 0.86;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-dot.is-running {
      background: var(--ag-cp-accent);
      animation: agCpKxPulse 1.5s cubic-bezier(0.4, 0, 0.2, 1) infinite;
    }
    @keyframes agCpKxPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.82); }
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-badge {
      flex-shrink: 0;
      font-size: 9.5px;
      font-weight: 500;
      padding: 1px 5px;
      border-radius: 4px;
      letter-spacing: 0.02em;
      font-variant-numeric: tabular-nums;
      background: rgba(148, 163, 184, 0.14);
      color: var(--ag-cp-sub);
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-summary {
      flex: 1 1 auto;
      min-width: 0;
      color: var(--ag-cp-sub);
      font-weight: 400;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-wrap[data-kx-running="true"] .ag-cp-kx-summary {
      color: var(--ag-cp-text);
      font-weight: 450;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-timer {
      flex-shrink: 0;
      font-size: 10.5px;
      font-weight: 450;
      color: var(--ag-cp-muted);
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-caret {
      flex-shrink: 0;
      font-size: 9.5px;
      color: var(--ag-cp-muted);
      transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-wrap[data-kx-expanded="true"] .ag-cp-kx-caret {
      transform: rotate(180deg);
    }
    @keyframes ag-cp-kx-drawer-in {
      from {
        opacity: 0;
        transform: translate3d(0, -4px, 0) scale(0.985);
      }
      to {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
      }
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-drawer {
      padding: 7px 8px 8px;
      border-top: 1px solid var(--ag-cp-line);
      display: flex;
      flex-direction: column;
      gap: 7px;
      opacity: 1;
      transform: translate3d(0, 0, 0) scale(1);
      transform-origin: top center;
      will-change: transform, opacity;
      animation: ag-cp-kx-drawer-in 210ms cubic-bezier(0.22, 1.12, 0.36, 1) both;
      transition: opacity 180ms cubic-bezier(0.22, 1.12, 0.36, 1), transform 180ms cubic-bezier(0.22, 1.12, 0.36, 1);
    }
    #${COMPACT_ROOT_ID}[data-page-hidden="true"] .ag-cp-kx-dot.is-running,
    #${COMPACT_ROOT_ID}[data-page-hidden="true"] .ag-cp-link-btn.is-spinning .ag-cp-refresh-icon svg {
      animation-play-state: paused !important;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-bars-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10px;
      color: var(--ag-cp-muted);
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-bars {
      display: flex;
      align-items: stretch;
      width: 100%;
      height: 6px;
      border-radius: 999px;
      overflow: hidden;
      background: var(--ag-cp-track);
      gap: 1px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-seg {
      height: 100%;
      min-width: 2px;
      border-radius: 1px;
      opacity: 0.9;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-layers {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-layer-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 2px 4px;
      border-radius: 5px;
      font-size: 10.5px;
      line-height: 1.35;
      color: var(--ag-cp-sub);
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-layer-row.is-active {
      background: color-mix(in srgb, var(--ag-cp-accent) 13%, transparent);
      color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-layer-sw {
      width: 6px;
      height: 6px;
      border-radius: 2px;
      flex-shrink: 0;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-layer-code {
      flex-shrink: 0;
      width: 18px;
      font-size: 10px;
      font-weight: 500;
      color: var(--ag-cp-muted);
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-layer-hl {
      flex: 1 1 auto;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-layer-dur {
      flex-shrink: 0;
      font-size: 10px;
      color: var(--ag-cp-muted);
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-safety-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 4px 6px;
      border-radius: 6px;
      background: rgba(148, 163, 184, 0.07);
      font-size: 10px;
      color: var(--ag-cp-muted);
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-safety-cloud {
      color: #D97736;
      font-weight: 450;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-kx-safety-cloud {
      color: #B45309;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-steps-hdr {
      font-size: 10px;
      color: var(--ag-cp-muted);
      font-weight: 450;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-steps {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-step-row {
      display: flex;
      align-items: center;
      gap: 5px;
      padding: 2.5px 5px;
      border-radius: 5px;
      background: rgba(148, 163, 184, 0.05);
      font-size: 10px;
      line-height: 1.35;
      font-variant-numeric: tabular-nums;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-step-gate {
      flex-shrink: 0;
      padding: 0 4px;
      border-radius: 3px;
      font-size: 9.5px;
      font-weight: 450;
      background: rgba(22, 163, 127, 0.14);
      color: #16A37F;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-step-gate.is-cloud {
      background: rgba(201, 106, 43, 0.16);
      color: #D97736;
    }
    #${COMPACT_ROOT_ID}[data-theme="light"] .ag-cp-kx-step-gate.is-cloud {
      color: #B45309;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-step-tool {
      flex-shrink: 0;
      font-weight: 450;
      color: var(--ag-cp-text);
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-step-target {
      flex: 1 1 auto;
      min-width: 0;
      color: var(--ag-cp-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${COMPACT_ROOT_ID} .ag-cp-kx-step-dur {
      flex-shrink: 0;
      color: var(--ag-cp-muted);
    }
    @media (prefers-reduced-motion: reduce) {
      #${COMPACT_ROOT_ID} .ag-cp-seg,
      #${COMPACT_ROOT_ID} .ag-cp-q-list.is-syncing-subtle,
      #${COMPACT_ROOT_ID} .ag-cp-q-cell-fill,
      #${COMPACT_ROOT_ID} .ag-cp-q-tip,
      #${COMPACT_ROOT_ID} .ag-cp-ac-menu,
      #${COMPACT_ROOT_ID} .ag-cp-link-btn,
      #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-refreshing .ag-cp-refresh-icon .ag-cp-ico-refresh,
      #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-spinning .ag-cp-refresh-icon .ag-cp-ico-refresh,
      #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-spin-once .ag-cp-refresh-icon .ag-cp-ico-refresh,
      #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-refreshing.is-spin-alt .ag-cp-refresh-icon .ag-cp-ico-refresh,
      #${COMPACT_ROOT_ID} .ag-cp-link-btn.is-spinning.is-spin-alt .ag-cp-refresh-icon .ag-cp-ico-refresh,
      #${COMPACT_ROOT_ID} .ag-cp-export,
      #${COMPACT_ROOT_ID} .ag-cp-kx-bar,
      #${COMPACT_ROOT_ID} .ag-cp-kx-dot,
      #${COMPACT_ROOT_ID} .ag-cp-kx-caret,
      #${COMPACT_ROOT_ID} .ag-cp-kx-drawer {
        transition: none !important;
        animation: none !important;
      }
    }
  `;

  const COMPACT_TOPBAR_CSS = `
    #${COMPACT_TOPBAR_HOST_ID} {
      display: inline-flex;
      align-items: center;
      flex-wrap: nowrap;
      gap: 6px;
      margin-right: 6px;
      padding: 2px 6px;
      border-radius: 8px;
      border: 1px solid var(--ag-host-border, rgba(255, 255, 255, 0.10));
      background: color-mix(in srgb, var(--ag-host-fg, #ececee) 5%, transparent);
      color: var(--ag-host-fg, var(--foreground, #ececee));
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 11.5px;
      line-height: 1.2;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      font-variant-numeric: tabular-nums;
      -webkit-app-region: no-drag;
      user-select: none;
      flex: 0 0 auto;
      flex-shrink: 0;
      white-space: nowrap;
      align-self: center;
      vertical-align: middle;
      box-sizing: border-box;
    }
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] {
      border-color: var(--ag-host-border, rgba(24, 24, 27, 0.12));
      background: color-mix(in srgb, var(--ag-host-fg, #18181b) 4.5%, transparent);
      color: var(--ag-host-fg, var(--foreground, #18181b));
    }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 22px;
      padding: 0 6px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
      white-space: nowrap;
      outline: none;
    }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-btn:hover,
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-btn:focus-visible {
      background: rgba(128, 128, 128, 0.16);
    }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-sep {
      width: 1px;
      height: 12px;
      background: rgba(128, 128, 128, 0.28);
      flex-shrink: 0;
    }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: #338ced;
      flex-shrink: 0;
    }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-val {
      font-weight: 450;
      transition: color 160ms ease, opacity 150ms ease;
    }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-val.is-ok { color: #2fbf71; }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-val.is-warn { color: #e0a028; }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-val.is-bad { color: #e5534b; }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-val.is-claude { color: #fb923c; }
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-val.is-ok { color: #15803d; }
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-val.is-warn { color: #b45309; }
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-val.is-bad { color: #dc2626; }
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-val.is-claude { color: #ea580c; }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-pool-tag {
      font-size: 10.5px;
      font-weight: 450;
      color: #fb923c;
    }
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-pool-tag {
      color: #ea580c;
    }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full,
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full:focus,
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full:focus-visible,
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full[aria-pressed],
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full[data-active],
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full[data-state] {
      color: var(--foreground, #ececee) !important;
      font-size: 11.5px;
      padding: 0 7px;
      background: rgba(255, 255, 255, 0.05) !important;
      background-color: rgba(255, 255, 255, 0.05) !important;
      border: 1px solid rgba(255, 255, 255, 0.12) !important;
      border-color: rgba(255, 255, 255, 0.12) !important;
      outline: none !important;
      box-shadow: none !important;
      transform: scale(1);
      transition: transform 85ms cubic-bezier(0.2, 0, 0, 1), background-color 120ms ease, color 120ms ease !important;
    }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full:hover:not(:active):not([data-pressing="true"]) {
      color: #ffffff !important;
      background: rgba(255, 255, 255, 0.11) !important;
      background-color: rgba(255, 255, 255, 0.11) !important;
      border-color: rgba(255, 255, 255, 0.20) !important;
      outline: none !important;
      box-shadow: none !important;
    }
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full:active,
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full:hover:active,
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full:focus:active,
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full:focus-visible:active,
    #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-full[data-pressing="true"] {
      color: #ffffff !important;
      background: rgba(255, 255, 255, 0.17) !important;
      background-color: rgba(255, 255, 255, 0.17) !important;
      border-color: rgba(255, 255, 255, 0.24) !important;
      transform: scale(0.93) !important;
      outline: none !important;
      box-shadow: none !important;
    }
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full,
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full:focus,
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full:focus-visible,
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full[aria-pressed],
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full[data-active],
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full[data-state] {
      color: #18181b !important;
      background: rgba(24, 24, 27, 0.045) !important;
      background-color: rgba(24, 24, 27, 0.045) !important;
      border: 1px solid rgba(24, 24, 27, 0.14) !important;
      border-color: rgba(24, 24, 27, 0.14) !important;
      outline: none !important;
      box-shadow: none !important;
      transform: scale(1);
      transition: transform 85ms cubic-bezier(0.2, 0, 0, 1), background-color 120ms ease, color 120ms ease !important;
    }
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full:hover:not(:active):not([data-pressing="true"]) {
      color: #09090b !important;
      background: rgba(24, 24, 27, 0.09) !important;
      background-color: rgba(24, 24, 27, 0.09) !important;
      border-color: rgba(24, 24, 27, 0.22) !important;
      outline: none !important;
      box-shadow: none !important;
    }
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full:active,
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full:hover:active,
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full:focus:active,
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full:focus-visible:active,
    #${COMPACT_TOPBAR_HOST_ID}[data-theme="light"] .ag-ctb-full[data-pressing="true"] {
      color: #09090b !important;
      background: rgba(24, 24, 27, 0.14) !important;
      background-color: rgba(24, 24, 27, 0.14) !important;
      border-color: rgba(24, 24, 27, 0.26) !important;
      transform: scale(0.93) !important;
      outline: none !important;
      box-shadow: none !important;
    }
    #${COMPACT_TOPBAR_HOST_ID} button:not(.ag-ctb-full) {
      transition: transform 110ms cubic-bezier(0.22, 1.12, 0.36, 1), background-color 110ms ease;
    }
    #${COMPACT_TOPBAR_HOST_ID} button:not(.ag-ctb-full):active:not(:disabled) {
      transform: scale(0.95) translateY(0.5px);
    }
    @media (prefers-reduced-motion: reduce) {
      #${COMPACT_TOPBAR_HOST_ID} button,
      #${COMPACT_TOPBAR_HOST_ID} .ag-ctb-val {
        transition: none !important;
        animation: none !important;
      }
    }
  `;

  const OVERVIEW_MODE_TOGGLE_CSS = `
    html body #${OVERVIEW_MODE_TOGGLE_ID},
    html body #${OVERVIEW_MODE_TOGGLE_ID}:focus,
    html body #${OVERVIEW_MODE_TOGGLE_ID}:focus-visible,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[aria-pressed],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-active],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-state],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-mode-icon],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-mode-icon]:focus,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-mode-icon]:focus-visible,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[aria-pressed]:focus,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[aria-pressed]:focus-visible,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-active]:focus,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-active]:focus-visible,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-state]:focus,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-state]:focus-visible {
      appearance: none !important;
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      margin-right: 4px;
      border-radius: 9999px !important;
      border: none !important;
      border-color: transparent !important;
      background: transparent !important;
      background-color: transparent !important;
      background-image: none !important;
      color: var(--ag-host-fg-secondary, rgba(196, 198, 206, 0.88)) !important;
      opacity: 1 !important;
      filter: none !important;
      cursor: pointer;
      flex: 0 0 auto;
      flex-shrink: 0;
      white-space: nowrap;
      align-self: center;
      vertical-align: middle;
      box-sizing: border-box;
      outline: none !important;
      box-shadow: none !important;
      -webkit-tap-highlight-color: transparent !important;
      -webkit-app-region: no-drag;
      user-select: none;
      transform: scale(1) !important;
      transition: transform 85ms cubic-bezier(0.2, 0, 0, 1), background-color 120ms ease, color 120ms ease !important;
    }
    html body #${OVERVIEW_MODE_TOGGLE_ID}:hover:not(:active):not([data-pressing="true"]),
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-mode-icon]:hover:not(:active):not([data-pressing="true"]),
    html body #${OVERVIEW_MODE_TOGGLE_ID}[aria-pressed]:hover:not(:active):not([data-pressing="true"]),
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-active]:hover:not(:active):not([data-pressing="true"]),
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-state]:hover:not(:active):not([data-pressing="true"]) {
      border-radius: 9999px !important;
      border: none !important;
      border-color: transparent !important;
      background: rgba(255, 255, 255, 0.10) !important;
      background-color: rgba(255, 255, 255, 0.10) !important;
      background-image: none !important;
      color: #f4f4f5 !important;
      box-shadow: none !important;
      outline: none !important;
      transform: scale(1) !important;
    }
    html body #${OVERVIEW_MODE_TOGGLE_ID}:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}:hover:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}:focus:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}:focus-visible:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-pressing="true"],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-mode-icon]:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-mode-icon]:hover:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-mode-icon][data-pressing="true"],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[aria-pressed]:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-active]:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-state]:active {
      border-radius: 9999px !important;
      border: none !important;
      border-color: transparent !important;
      background: rgba(255, 255, 255, 0.16) !important;
      background-color: rgba(255, 255, 255, 0.16) !important;
      background-image: none !important;
      color: #ffffff !important;
      box-shadow: none !important;
      outline: none !important;
      transform: scale(0.88) !important;
    }
    html body #${OVERVIEW_MODE_TOGGLE_ID}::before,
    html body #${OVERVIEW_MODE_TOGGLE_ID}::after {
      display: none !important;
      content: none !important;
      background: transparent !important;
      box-shadow: none !important;
    }
    html body #${OVERVIEW_MODE_TOGGLE_ID} svg {
      display: block;
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      color: inherit !important;
      opacity: 1 !important;
      filter: none !important;
      transition: none !important;
      pointer-events: none;
    }
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"]:focus,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"]:focus-visible,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][aria-pressed],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-active],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-state],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-mode-icon],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-mode-icon]:focus,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-mode-icon]:focus-visible,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][aria-pressed]:focus,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][aria-pressed]:focus-visible,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-active]:focus,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-active]:focus-visible,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-state]:focus,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-state]:focus-visible {
      border-radius: 9999px !important;
      background: transparent !important;
      background-color: transparent !important;
      background-image: none !important;
      border: none !important;
      border-color: transparent !important;
      box-shadow: none !important;
      outline: none !important;
      color: var(--ag-host-fg-secondary, rgba(63, 63, 70, 0.86)) !important;
      opacity: 1 !important;
      filter: none !important;
      transform: scale(1) !important;
      transition: transform 85ms cubic-bezier(0.2, 0, 0, 1), background-color 120ms ease, color 120ms ease !important;
    }
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"]:hover:not(:active):not([data-pressing="true"]),
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-mode-icon]:hover:not(:active):not([data-pressing="true"]),
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][aria-pressed]:hover:not(:active):not([data-pressing="true"]),
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-active]:hover:not(:active):not([data-pressing="true"]),
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-state]:hover:not(:active):not([data-pressing="true"]) {
      border-radius: 9999px !important;
      border: none !important;
      border-color: transparent !important;
      background: rgba(24, 24, 27, 0.08) !important;
      background-color: rgba(24, 24, 27, 0.08) !important;
      background-image: none !important;
      color: #18181b !important;
      box-shadow: none !important;
      outline: none !important;
      transform: scale(1) !important;
    }
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"]:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"]:hover:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"]:focus:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"]:focus-visible:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-pressing="true"],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-mode-icon]:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-mode-icon]:hover:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-mode-icon][data-pressing="true"],
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][aria-pressed]:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-active]:active,
    html body #${OVERVIEW_MODE_TOGGLE_ID}[data-theme="light"][data-state]:active {
      border-radius: 9999px !important;
      border: none !important;
      border-color: transparent !important;
      background: rgba(24, 24, 27, 0.13) !important;
      background-color: rgba(24, 24, 27, 0.13) !important;
      background-image: none !important;
      color: #09090b !important;
      box-shadow: none !important;
      outline: none !important;
      transform: scale(0.88) !important;
    }
    html body #${OVERVIEW_MODE_TOGGLE_TOOLTIP_ID} {
      position: fixed;
      top: 0;
      left: 0;
      z-index: 2147483600;
      pointer-events: none;
      padding: 5px 11px;
      border-radius: 9999px;
      font-size: 12px;
      font-weight: 400;
      line-height: 1.25;
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      white-space: nowrap;
      background: #1c1c1f;
      color: #ececef;
      border: 1px solid rgba(255, 255, 255, 0.13);
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.42);
      opacity: 0;
      visibility: hidden;
      transform: translate3d(0, -3px, 0);
      transition: opacity 120ms ease, transform 120ms cubic-bezier(0.2, 0, 0, 1), visibility 0s linear 120ms;
      user-select: none;
      -webkit-font-smoothing: antialiased;
    }
    html body #${OVERVIEW_MODE_TOGGLE_TOOLTIP_ID}[data-visible="true"] {
      opacity: 1;
      visibility: visible;
      transform: translate3d(0, 0, 0);
      transition: opacity 120ms ease, transform 120ms cubic-bezier(0.2, 0, 0, 1), visibility 0s linear 0s;
    }
    html body #${OVERVIEW_MODE_TOGGLE_TOOLTIP_ID}[data-theme="light"] {
      background: #ffffff;
      color: #18181b;
      border: 1px solid rgba(24, 24, 27, 0.12);
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.10);
    }
    @media (prefers-reduced-motion: reduce) {
      html body #${OVERVIEW_MODE_TOGGLE_ID},
      html body #${OVERVIEW_MODE_TOGGLE_TOOLTIP_ID} {
        transition: none !important;
      }
    }
  `;

  const MODE_TOGGLE_GUIDE_CSS = `
    #${MODE_TOGGLE_GUIDE_ID} {
      position: fixed;
      top: 44px;
      left: 0;
      z-index: 2147483000;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      width: 274px;
      max-width: calc(100vw - 24px);
      padding: 13px 14px 12px;
      border-radius: 13px;
      border: 1px solid var(--ag-host-border, rgba(255, 255, 255, 0.14));
      background: var(--ag-panel-elevated, var(--ag-host-surface-elevated, var(--ag-host-card, #232429)));
      color: var(--ag-host-fg, #f3f4f6);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.52), 0 0 0 1px rgba(96, 165, 250, 0.14);
      pointer-events: auto;
      user-select: none;
      animation: ag-mtguide-in 180ms cubic-bezier(0.2, 0.85, 0.25, 1);
    }
    @keyframes ag-mtguide-in {
      from { opacity: 0; transform: translateY(-5px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    #${MODE_TOGGLE_GUIDE_ID}[hidden] {
      display: none !important;
    }
    #${MODE_TOGGLE_GUIDE_ID}[data-theme="light"] {
      border-color: var(--ag-host-border, rgba(24, 24, 27, 0.14));
      background: var(--ag-panel-elevated, var(--ag-host-surface-elevated, var(--ag-host-card, #ffffff)));
      color: var(--ag-host-fg, #18181b);
      box-shadow: 0 14px 36px rgba(15, 23, 42, 0.16), 0 0 0 1px rgba(37, 99, 235, 0.12);
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-arrow {
      position: absolute;
      top: -6px;
      width: 11px;
      height: 11px;
      background: var(--ag-panel-elevated, var(--ag-host-surface-elevated, var(--ag-host-card, #232429)));
      border-top: 1px solid var(--ag-host-border, rgba(255, 255, 255, 0.14));
      border-left: 1px solid var(--ag-host-border, rgba(255, 255, 255, 0.14));
      transform: translateX(-50%) rotate(45deg);
      pointer-events: none;
    }
    #${MODE_TOGGLE_GUIDE_ID}[data-theme="light"] .ag-mtg-arrow {
      background: var(--ag-panel-elevated, var(--ag-host-surface-elevated, var(--ag-host-card, #ffffff)));
      border-top-color: var(--ag-host-border, rgba(24, 24, 27, 0.14));
      border-left-color: var(--ag-host-border, rgba(24, 24, 27, 0.14));
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-head-left {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-badge {
      display: inline-flex;
      align-items: center;
      height: 18px;
      padding: 0 6px;
      border-radius: 999px;
      background: rgba(59, 130, 246, 0.2);
      color: #93c5fd;
      font-size: 10.5px;
      font-weight: 450;
      letter-spacing: 0.01em;
      flex-shrink: 0;
    }
    #${MODE_TOGGLE_GUIDE_ID}[data-theme="light"] .ag-mtg-badge {
      background: rgba(37, 99, 235, 0.11);
      color: #2563eb;
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-title {
      font-size: 12.5px;
      font-weight: 500;
      line-height: 1.3;
      color: inherit;
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-close {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      padding: 0;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: #9ca3af;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
      flex-shrink: 0;
      transition: background-color 110ms ease, color 110ms ease;
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-close:hover {
      background: rgba(255, 255, 255, 0.09);
      color: #f3f4f6;
    }
    #${MODE_TOGGLE_GUIDE_ID}[data-theme="light"] .ag-mtg-close {
      color: #71717a;
    }
    #${MODE_TOGGLE_GUIDE_ID}[data-theme="light"] .ag-mtg-close:hover {
      background: rgba(24, 24, 27, 0.07);
      color: #18181b;
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-desc {
      margin: 0 0 11px;
      font-size: 11.8px;
      line-height: 1.5;
      color: #b4b8c3;
    }
    #${MODE_TOGGLE_GUIDE_ID}[data-theme="light"] .ag-mtg-desc {
      color: #52525b;
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-foot {
      display: flex;
      align-items: center;
      justify-content: flex-end;
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-ok {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 26px;
      padding: 0 12px;
      border: 1px solid rgba(96, 165, 250, 0.45);
      border-radius: 7px;
      background: rgba(59, 130, 246, 0.22);
      color: #dbeafe;
      font: inherit;
      font-size: 11.5px;
      font-weight: 450;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, transform 100ms ease;
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-ok:hover {
      background: rgba(59, 130, 246, 0.34);
      border-color: rgba(147, 197, 253, 0.65);
    }
    #${MODE_TOGGLE_GUIDE_ID} .ag-mtg-ok:active {
      transform: scale(0.95);
    }
    #${MODE_TOGGLE_GUIDE_ID}[data-theme="light"] .ag-mtg-ok {
      border-color: rgba(37, 99, 235, 0.36);
      background: #2563eb;
      color: #ffffff;
    }
    #${MODE_TOGGLE_GUIDE_ID}[data-theme="light"] .ag-mtg-ok:hover {
      background: #1d4ed8;
    }
    @media (prefers-reduced-motion: reduce) {
      #${MODE_TOGGLE_GUIDE_ID} { animation: none; }
    }
  `;

  function markOwned(node) {
    if (!node) return node;
    if (typeof markPluginOwnedNode === 'function') return markPluginOwnedNode(node);
    if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') return globalThis.__AG_MARK_PLUGIN_NODE__(node);
    try {
      node.setAttribute?.('data-ag-ws-owned', 'true');
      node.setAttribute?.('data-ag-i18n-ignore', 'true');
    } catch { }
    return node;
  }

  function formatBytesCompact(bytes) {
    const n = Number(bytes || 0);
    if (!(n > 0)) return '0 B';
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${Math.round(n)} B`;
  }

  function isRtlCompactLang(lang) {
    return /^ar(?:[-_]|$)/i.test(String(lang || ''));
  }

  function createContextFileViewerController(deps = {}) {
    let state = null;
    let reqSeq = 0;

    const notify = () => {
      try { deps.onChange?.(state); } catch { }
    };

    async function open(item = {}) {
      const itemId = typeof item?.itemId === 'string' ? item.itemId.trim() : '';
      if (!itemId) return { ok: false, errorCode: 'unknown_item_id' };
      const mySeq = ++reqSeq;
      const sessionId = String(item.sessionId || '');
      const label = String(item.label || item.name || itemId);
      const meta = String(item.meta || '');

      if (typeof deps.openContextItemInIde === 'function') {
        try {
          const directRes = await deps.openContextItemInIde(itemId, { label, meta, sessionId });
          if (mySeq !== reqSeq) return { ok: false, stale: true };
          if (directRes && directRes.ok && directRes.openedInEditor) {
            return directRes;
          }
        } catch { }
      }

      const prevSavedScroll = state ? state.savedScrollTop : null;
      const prevTriggerId = state ? state.triggerItemId : null;
      state = {
        itemId,
        label,
        meta,
        sessionId,
        reqSeq: mySeq,
        status: 'loading',
        data: null,
        errorCode: '',
        errorMessage: '',
        revealStatus: '',
        openStatus: '',
        savedScrollTop: Number.isFinite(Number(item.scrollTop)) ? Number(item.scrollTop) : (prevSavedScroll ?? 0),
        triggerItemId: item.triggerItemId || prevTriggerId || itemId
      };
      notify();

      if (typeof deps.readContextItem !== 'function') {
        if (state && state.reqSeq === mySeq) {
          state = { ...state, status: 'error', errorCode: 'read_failed', errorMessage: '' };
          notify();
        }
        return { ok: false, errorCode: 'read_failed' };
      }

      let res;
      try {
        res = await deps.readContextItem(itemId);
      } catch (err) {
        res = { ok: false, errorCode: 'read_failed', message: err?.message || '' };
      }

      if (!state || state.reqSeq !== mySeq || state.sessionId !== sessionId) {
        return { ok: false, stale: true };
      }
      if (res && res.ok) {
        state = {
          ...state,
          status: 'ready',
          label: String(res.name || label),
          meta: String(res.scope || meta),
          data: res,
          errorCode: '',
          errorMessage: ''
        };
      } else {
        state = {
          ...state,
          status: 'error',
          data: null,
          errorCode: String(res?.errorCode || 'read_failed'),
          errorMessage: String(res?.message || '')
        };
      }
      notify();
      return res;
    }

    function close() {
      reqSeq++;
      const prev = state;
      state = null;
      notify();
      return prev ? {
        savedScrollTop: prev.savedScrollTop || 0,
        triggerItemId: prev.triggerItemId || prev.itemId || ''
      } : null;
    }

    function onSessionSync(nextSessionId) {
      if (!state) return false;
      const next = String(nextSessionId || '');
      if (next && state.sessionId && next !== state.sessionId) {
        reqSeq++;
        state = null;
        notify();
        return true;
      }
      return false;
    }

    async function openCurrent(mode = 'default') {
      if (!state || !state.itemId || typeof deps.openContextItem !== 'function') {
        return { ok: false, errorCode: 'unavailable', status: 'unavailable' };
      }
      const mySeq = state.reqSeq;
      let res;
      try {
        res = await deps.openContextItem(state.itemId, mode);
      } catch (err) {
        res = { ok: false, errorCode: 'open_failed', status: 'open_failed', message: err?.message || '' };
      }
      if (state && state.reqSeq === mySeq) {
        let openStatus = 'open_failed';
        if (res && res.ok) {
          if (res.openedAsText || res.status === 'opened_as_text') openStatus = 'opened_as_text';
          else if (res.status === 'browser_opened') openStatus = 'browser_opened';
          else openStatus = 'opened';
        } else {
          const code = String(res?.errorCode || res?.status || res?.reason || '');
          if (code === 'executable_blocked') openStatus = 'executable_blocked';
          else if (code === 'unc_blocked' || code === 'unc_path_blocked') openStatus = 'unc_blocked';
          else if (code === 'file_not_found' || code === 'not_found' || code === 'path_not_found') openStatus = 'file_not_found';
          else openStatus = 'open_failed';
        }
        state = { ...state, openStatus };
        notify();
      }
      return res || { ok: false, errorCode: 'open_failed', status: 'open_failed' };
    }

    async function revealCurrent() {
      if (!state || !state.itemId || typeof deps.revealContextItem !== 'function') {
        return { ok: false, errorCode: 'unavailable' };
      }
      const mySeq = state.reqSeq;
      const res = await deps.revealContextItem(state.itemId);
      if (state && state.reqSeq === mySeq && res && res.ok) {
        state = { ...state, revealStatus: 'revealed' };
        notify();
      }
      return res;
    }

    return {
      open,
      close,
      onSessionSync,
      openCurrent,
      revealCurrent,
      isOpen: () => Boolean(state),
      getState: () => state
    };
  }

  function bindClickableContextItem(el, item, copy, onActivate) {
    const itemId = typeof item?.itemId === 'string' ? item.itemId.trim() : '';
    if (!el || !itemId || typeof onActivate !== 'function') return false;
    const displayName = String(item.label || item.name || itemId);
    el.classList.add('is-clickable');
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.setAttribute('data-cp-item-id', itemId);
    el.setAttribute('aria-label', fmtTpl(copy.fileViewerOpenAria, { name: displayName }));
    const trigger = (ev) => {
      if (ev) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
      }
      onActivate({
        itemId,
        label: displayName,
        meta: String(item.meta || '')
      });
    };
    el.addEventListener('click', trigger);
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        trigger(ev);
      }
    });
    return true;
  }

  function resolveFileViewerErrorText(errorCode, copy) {
    if (errorCode === 'file_not_found') return copy.fileViewerNotFound;
    if (errorCode === 'permission_denied') return copy.fileViewerPermissionDenied;
    if (errorCode === 'outside_scan_root') return copy.fileViewerOutsideRoot;
    return copy.fileViewerReadFailed;
  }

  function renderContextFileViewerDom(doc, viewState, copy, lang, handlers = {}) {
    const rtl = isRtlCompactLang(lang);
    const wrap = markOwned(doc.createElement('div'));
    wrap.className = 'ag-cp-file-viewer';
    wrap.setAttribute('data-testid', 'ag-compact-file-viewer');
    wrap.setAttribute('data-cp-viewer-item-id', viewState.itemId || '');
    wrap.setAttribute('dir', rtl ? 'rtl' : 'ltr');

    wrap.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        handlers.onBack?.();
      }
    });

    const bar = doc.createElement('div');
    bar.className = 'ag-cp-fv-bar';

    const backBtn = doc.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'ag-cp-fv-back';
    backBtn.setAttribute('data-testid', 'ag-compact-file-viewer-back');
    backBtn.textContent = `${rtl ? '→' : '←'} ${copy.fileViewerBack}`;
    backBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      handlers.onBack?.();
    });
    bar.appendChild(backBtn);

    const titleWrap = doc.createElement('div');
    titleWrap.className = 'ag-cp-fv-title-wrap';
    const titleEl = doc.createElement('div');
    titleEl.className = 'ag-cp-fv-title';
    titleEl.setAttribute('data-testid', 'ag-compact-file-viewer-title');
    titleEl.textContent = viewState.label || '';
    titleEl.title = viewState.label || '';
    titleWrap.appendChild(titleEl);
    if (viewState.meta) {
      const scopeEl = doc.createElement('div');
      scopeEl.className = 'ag-cp-fv-scope';
      scopeEl.textContent = viewState.meta;
      titleWrap.appendChild(scopeEl);
    }
    bar.appendChild(titleWrap);

    if (typeof handlers.onOpen === 'function') {
      const openBtn = doc.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'ag-cp-fv-open';
      openBtn.setAttribute('data-testid', 'ag-compact-file-viewer-open');
      openBtn.textContent = (viewState.openStatus === 'opened' || viewState.openStatus === 'browser_opened')
        ? (copy.fileViewerOpened || copy.fileViewerOpen)
        : copy.fileViewerOpen;
      openBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        handlers.onOpen();
      });
      bar.appendChild(openBtn);
    }

    if (typeof handlers.onReveal === 'function') {
      const revealBtn = doc.createElement('button');
      revealBtn.type = 'button';
      revealBtn.className = 'ag-cp-fv-reveal';
      revealBtn.setAttribute('data-testid', 'ag-compact-file-viewer-reveal');
      revealBtn.textContent = viewState.revealStatus === 'revealed' ? copy.fileViewerRevealed : copy.fileViewerReveal;
      revealBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        handlers.onReveal();
      });
      bar.appendChild(revealBtn);
    }
    wrap.appendChild(bar);

    if (viewState.openStatus && viewState.openStatus !== 'opened' && viewState.openStatus !== 'browser_opened') {
      const fbEl = doc.createElement('div');
      const isErrStatus = viewState.openStatus !== 'opened_as_text';
      fbEl.className = isErrStatus ? 'ag-cp-fv-error' : 'ag-cp-fv-banner';
      fbEl.setAttribute('data-testid', 'ag-compact-file-viewer-open-feedback');
      if (viewState.openStatus === 'opened_as_text') fbEl.textContent = copy.fileViewerOpenedAsText;
      else if (viewState.openStatus === 'executable_blocked') fbEl.textContent = copy.fileViewerOpenBlocked;
      else if (viewState.openStatus === 'unc_blocked') fbEl.textContent = copy.fileViewerOpenUncBlocked;
      else if (viewState.openStatus === 'file_not_found') fbEl.textContent = copy.fileViewerNotFound;
      else fbEl.textContent = copy.fileViewerOpenFailed;
      wrap.appendChild(fbEl);
    }

    if (viewState.status === 'loading') {
      const loadEl = doc.createElement('div');
      loadEl.className = 'ag-cp-fv-status';
      loadEl.setAttribute('data-testid', 'ag-compact-file-viewer-loading');
      loadEl.textContent = copy.fileViewerLoading;
      wrap.appendChild(loadEl);
      return wrap;
    }

    if (viewState.status === 'error') {
      const errEl = doc.createElement('div');
      errEl.className = 'ag-cp-fv-error';
      errEl.setAttribute('data-testid', 'ag-compact-file-viewer-error');
      errEl.textContent = resolveFileViewerErrorText(viewState.errorCode, copy);
      wrap.appendChild(errEl);
      return wrap;
    }

    const data = viewState.data || {};
    if (data.truncated) {
      const truncBanner = doc.createElement('div');
      truncBanner.className = 'ag-cp-fv-banner';
      truncBanner.setAttribute('data-testid', 'ag-compact-file-viewer-truncated');
      truncBanner.textContent = fmtTpl(copy.fileViewerTruncated, { size: formatBytesCompact(data.totalBytes) });
      wrap.appendChild(truncBanner);
    }

    const body = doc.createElement('div');
    body.className = 'ag-cp-fv-body';
    body.setAttribute('data-testid', 'ag-compact-file-viewer-body');
    const pre = doc.createElement('pre');
    pre.className = 'ag-cp-fv-pre';
    let displayText = typeof data.content === 'string' ? data.content : '';
    if (data.ext === '.json' && !data.truncated && displayText.trim()) {
      try {
        displayText = JSON.stringify(JSON.parse(displayText), null, 2);
      } catch { }
    }
    if (!displayText) {
      pre.textContent = copy.fileViewerEmpty;
    } else {
      pre.appendChild(doc.createTextNode(displayText));
    }
    body.appendChild(pre);
    wrap.appendChild(body);
    return wrap;
  }

  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
  const REMOUNT_TYPING_WINDOW_DEFAULT_MS = 240;
  const COMPACT_LITE_MODE_ATTR = 'data-ag-lite-mode';

  function isCompactLiteMode(docRef) {
    try {
      return Boolean(
        docRef?.documentElement?.getAttribute?.(COMPACT_LITE_MODE_ATTR) === 'true'
        || docRef?.body?.getAttribute?.(COMPACT_LITE_MODE_ATTR) === 'true'
      );
    } catch {
      return false;
    }
  }

  function isWindowMinimizedOffscreen(winObj) {
    if (!winObj) return false;
    try {
      const coords = [winObj.screenX, winObj.screenY, winObj.screenLeft, winObj.screenTop];
      for (let i = 0; i < coords.length; i += 1) {
        const val = coords[i];
        if (val !== undefined && val !== null && val !== '') {
          const n = Number(val);
          if (Number.isFinite(n) && n <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
        }
      }
    } catch { }
    return false;
  }

  function isTypingWindowActive(windowMs = REMOUNT_TYPING_WINDOW_DEFAULT_MS) {
    const rawTs = typeof globalThis !== 'undefined' ? globalThis.__AG_METER_LAST_TYPING_AT__ : 0;
    const lastTypingAt = Number(rawTs || 0);
    if (!(lastTypingAt > 0) || !Number.isFinite(lastTypingAt)) return false;
    const thresholdMs = Number(windowMs) > 0 ? Number(windowMs) : REMOUNT_TYPING_WINDOW_DEFAULT_MS;
    const nowEpoch = Date.now();
    if (nowEpoch < 1e11 || lastTypingAt >= 1e11) {
      const epochDelta = nowEpoch - lastTypingAt;
      return epochDelta >= 0 && epochDelta < thresholdMs;
    }
    const nowPerf = (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? performance.now()
      : nowEpoch;
    const perfDelta = nowPerf - lastTypingAt;
    return perfDelta >= 0 && perfDelta < thresholdMs;
  }

  function isDocHidden(docRef, winRef = null) {
    if (docRef && (docRef.hidden === true || docRef.visibilityState === 'hidden')) return true;
    const w = winRef || docRef?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (isWindowMinimizedOffscreen(w)) return true;
    return false;
  }

  function setAttrIfChanged(el, name, val) {
    if (!el || typeof el.setAttribute !== 'function') return false;
    const strVal = String(val);
    if (typeof el.getAttribute === 'function' && el.getAttribute(name) === strVal) return false;
    el.setAttribute(name, strVal);
    return true;
  }

  function removeAttrIfPresent(el, name) {
    if (!el || typeof el.removeAttribute !== 'function') return false;
    if (typeof el.hasAttribute === 'function' && !el.hasAttribute(name)) return false;
    el.removeAttribute(name);
    return true;
  }

  function setTextIfChanged(el, val) {
    if (!el) return false;
    const next = String(val ?? '');
    if (el.textContent === next) return false;
    el.textContent = next;
    return true;
  }

  function isImeComposingEvent(ev) {
    if (!ev) return false;
    return Boolean(
      ev.isComposing === true
      || ev.keyCode === 229
      || ev.which === 229
      || ev.key === 'Process'
    );
  }

  function createCompactRightPaneController(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const win = opts.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const isHiddenNow = () => isDocHidden(doc, win);
    const isLiteModeNow = () => isCompactLiteMode(doc);
    let rootEl = null;
    let mountedScrollEl = null;
    let mountedOverviewEl = null;
    let observer = null;
    let liteModeObserver = null;
    let scrollObsRaf = null;
    let scrollObsFallbackTimer = null;
    let lastNativeSlotsSig = '';
    let lastNativeChildrenSnap = null;
    let disposed = false;
    let activeDesired = false;
    let contextCollapsed = false;
    let acMenuOpen = false;
    let acCustomEditing = false;
    let acCustomComposing = false;
    let ctxLenExpanded = false;
    let ctxLenDraft = null;
    let quotaCollapsed = false;
    let kernelXrayExpanded = false;
    let kernelXrayTickTimer = null;
    const expandedKeys = new Set();
    const expandedInvKeys = new Set();
    const expandedInvFullKeys = new Set();
    let highlightedKey = null;
    let pinnedKey = null;
    let lastRenderSig = '';
    let lastContentSig = '';
    let lastAppliedTheme = '';
    let themeInPlaceCount = 0;
    let lastTopSig = '';
    let lastBottomSig = '';
    let cachedHostBodyFont = null;
    let lastContextModel = null;
    let lastQuotaModel = null;
    let lastQuotaAccountKey = '';
    const lastQuotaWindowCycles = new Map();
    const lastValidQuotaModelByAccount = new Map();
    const REMOUNT_WATCH_BASE_DELAY_MS = Number(opts.remountWatchBaseDelayMs) > 0
      ? Number(opts.remountWatchBaseDelayMs)
      : 180;
    const REMOUNT_WATCH_MAX_DELAY_MS = Number(opts.remountWatchMaxDelayMs) > 0
      ? Number(opts.remountWatchMaxDelayMs)
      : 2880;
    const REMOUNT_WATCH_MAX_ATTEMPTS = Number.isInteger(Number(opts.remountWatchMaxAttempts)) && Number(opts.remountWatchMaxAttempts) > 0
      ? Number(opts.remountWatchMaxAttempts)
      : 12;
    const REMOUNT_TYPING_DEFER_MS = Number(opts.remountTypingDeferMs) > 0
      ? Number(opts.remountTypingDeferMs)
      : REMOUNT_TYPING_WINDOW_DEFAULT_MS;
    const REMOUNT_RESIZE_WAKE_COOLDOWN_MS = Number(opts.remountResizeWakeCooldownMs) >= 0
      ? Number(opts.remountResizeWakeCooldownMs)
      : 250;
    const REMOUNT_BURST_STEP_DELAYS_MS = Array.isArray(opts.remountBurstDelaysMs) && opts.remountBurstDelaysMs.length > 0
      ? opts.remountBurstDelaysMs.map((d) => Math.max(0, Number(d) || 0))
      : [0, 35, 75, 130, 240, 420];
    let remountWatchTimer = null;
    let remountWatchSeq = 0;
    let remountWatchAttempts = 0;
    let remountWatchTypingSkips = 0;
    let remountWatchSleeping = false;
    let remountWatchDeferred = false;
    let remountWakeObserver = null;
    let pendingHiddenSync = false;
    let pendingData = null;
    let explicitHidden = opts.initiallyHidden === true;
    let lastSessionEquivSig = '';
    let hiddenSkipCount = 0;
    let equivSkipCount = 0;
    let domRebuildCount = 0;
    let autoOpenOverviewEnabled = opts.autoOpenOverview === true;
    const manuallyClosedSessions = new Set();
    let autoOpenAttemptedSessionKey = null;
    let autoOpenCooldownUntil = 0;
    let isAutoClickingOverviewToggle = false;
    let adjustingTailOrder = false;
    let remountBurstTimer = null;
    let remountBurstSeq = 0;
    let remountBurstTypingSkips = 0;
    let lastResizeWakeAt = 0;
    let remountProbeCount = 0;
    let remountTypingDeferCount = 0;
    let remountBurstStepCount = 0;
    let seenTopbarHostEl = null;
    let cooldownTickTimer = null;
    let cacheWarmthTickTimer = null;
    const QUOTA_REFRESH_TURN_MS = 540;
    const QUOTA_REFRESH_DONE_MS = 400;
    let quotaRefreshTurnTimer = null;
    let quotaRefreshDoneTimer = null;
    let quotaRefreshPhase = 'idle';
    let persistentQuotaRefreshBtn = null;
    let persistentQuotaRefreshLabel = null;
    let pendingRestoreAfterViewerClose = null;
    let lastViewerBodyScrollTop = 0;
    let lastAutoFocusedViewerItemId = null;

    function isCompactReducedMotion() {
      if (isLiteModeNow()) return true;
      try {
        return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      } catch {
        return false;
      }
    }

    function syncRootLiteModeState() {
      const lite = isLiteModeNow();
      if (rootEl) {
        if (lite) {
          setAttrIfChanged(rootEl, COMPACT_LITE_MODE_ATTR, 'true');
          if (rootEl.style) {
            if (rootEl.style.backdropFilter && rootEl.style.backdropFilter !== 'none') rootEl.style.backdropFilter = 'none';
            if (rootEl.style.webkitBackdropFilter && rootEl.style.webkitBackdropFilter !== 'none') rootEl.style.webkitBackdropFilter = 'none';
          }
        } else {
          removeAttrIfPresent(rootEl, COMPACT_LITE_MODE_ATTR);
        }
      }
      if (lite) {
        clearQuotaRefreshVisualTimers();
        const qListNode = rootEl?.querySelector?.('.ag-cp-q-list');
        if (qListNode) qListNode.classList.remove('is-syncing-subtle');
      }
      return lite;
    }

    function clearQuotaRefreshVisualTimers() {
      if (quotaRefreshTurnTimer) {
        try { clearTimeout(quotaRefreshTurnTimer); } catch { }
        quotaRefreshTurnTimer = null;
      }
      if (quotaRefreshDoneTimer) {
        try { clearTimeout(quotaRefreshDoneTimer); } catch { }
        quotaRefreshDoneTimer = null;
      }
      quotaRefreshPhase = 'idle';
      if (persistentQuotaRefreshBtn) {
        persistentQuotaRefreshBtn.classList.remove('is-refreshing', 'is-spinning', 'is-spin-once', 'is-spin-alt', 'is-refresh-done');
        setAttrIfChanged(persistentQuotaRefreshBtn, 'data-refresh-state', 'idle');
      }
    }

    function syncQuotaSubtleState() {
      if (!rootEl) return;
      const qListNode = rootEl.querySelector?.('.ag-cp-q-list');
      if (qListNode) {
        const shouldPulse = Boolean(!isLiteModeNow() && !quotaCollapsed && (lastQuotaModel?.refreshing || quotaRefreshPhase === 'spinning') && qListNode.querySelector?.('.ag-cp-q'));
        qListNode.classList.toggle('is-syncing-subtle', shouldPulse);
      }
    }

    function finishQuotaRefreshSpinToDoneOrIdle() {
      if (disposed || !persistentQuotaRefreshBtn) return;
      persistentQuotaRefreshBtn.classList.remove('is-refreshing', 'is-spinning', 'is-spin-once', 'is-spin-alt');
      syncQuotaSubtleState();
      const failed = Boolean(lastQuotaModel?.isError || lastQuotaModel?.isUnauth);
      if (failed) {
        quotaRefreshPhase = 'idle';
        persistentQuotaRefreshBtn.classList.remove('is-refresh-done');
        setAttrIfChanged(persistentQuotaRefreshBtn, 'data-refresh-state', 'idle');
        return;
      }
      quotaRefreshPhase = 'done';
      persistentQuotaRefreshBtn.classList.add('is-refresh-done');
      setAttrIfChanged(persistentQuotaRefreshBtn, 'data-refresh-state', 'done');
      if (quotaRefreshDoneTimer) {
        try { clearTimeout(quotaRefreshDoneTimer); } catch { }
      }
      quotaRefreshDoneTimer = setTimeout(() => {
        quotaRefreshDoneTimer = null;
        if (disposed || quotaRefreshPhase !== 'done' || !persistentQuotaRefreshBtn) return;
        quotaRefreshPhase = 'idle';
        persistentQuotaRefreshBtn.classList.remove('is-refresh-done');
        setAttrIfChanged(persistentQuotaRefreshBtn, 'data-refresh-state', 'idle');
      }, QUOTA_REFRESH_DONE_MS);
    }

    function startQuotaRefreshVisualCycle() {
      if (disposed || !persistentQuotaRefreshBtn || isLiteModeNow() || isHiddenNow()) return;
      if (quotaRefreshPhase === 'spinning' && quotaRefreshTurnTimer) return;
      if (quotaRefreshTurnTimer) {
        try { clearTimeout(quotaRefreshTurnTimer); } catch { }
        quotaRefreshTurnTimer = null;
      }
      if (quotaRefreshDoneTimer) {
        try { clearTimeout(quotaRefreshDoneTimer); } catch { }
        quotaRefreshDoneTimer = null;
      }
      const reduced = isCompactReducedMotion();
      quotaRefreshPhase = 'spinning';
      persistentQuotaRefreshBtn.classList.remove('is-refresh-done', 'is-spin-alt');
      if (!reduced) {
        persistentQuotaRefreshBtn.classList.add('is-refreshing', 'is-spinning');
      }
      setAttrIfChanged(persistentQuotaRefreshBtn, 'data-refresh-state', 'spinning');
      syncQuotaSubtleState();

      if (reduced) {
        if (!lastQuotaModel?.refreshing) {
          quotaRefreshTurnTimer = setTimeout(() => {
            quotaRefreshTurnTimer = null;
            if (!lastQuotaModel?.refreshing) finishQuotaRefreshSpinToDoneOrIdle();
          }, 0);
        }
        return;
      }

      const scheduleTurn = () => {
        quotaRefreshTurnTimer = setTimeout(() => {
          quotaRefreshTurnTimer = null;
          if (disposed || quotaRefreshPhase !== 'spinning' || !persistentQuotaRefreshBtn) return;
          if (lastQuotaModel?.refreshing) {
            persistentQuotaRefreshBtn.classList.toggle('is-spin-alt');
            scheduleTurn();
            return;
          }
          finishQuotaRefreshSpinToDoneOrIdle();
        }, QUOTA_REFRESH_TURN_MS);
      };
      scheduleTurn();
    }

    function ensurePersistentQuotaRefreshBtn() {
      if (persistentQuotaRefreshBtn && persistentQuotaRefreshLabel) {
        return persistentQuotaRefreshBtn;
      }
      const btn = doc.createElement('button');
      btn.className = 'ag-cp-link-btn';
      btn.type = 'button';
      btn.setAttribute('data-testid', 'ag-compact-quota-refresh');
      btn.setAttribute('data-refresh-state', 'idle');
      const refIconWrap = doc.createElement('span');
      refIconWrap.className = 'ag-cp-refresh-icon';
      if (typeof doc.createElementNS === 'function') {
        const rSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
        rSvg.setAttribute('width', '12');
        rSvg.setAttribute('height', '12');
        rSvg.setAttribute('viewBox', '0 0 16 16');
        rSvg.setAttribute('fill', 'none');
        rSvg.setAttribute('aria-hidden', 'true');
        rSvg.setAttribute('class', 'ag-cp-ico-refresh');
        const rp = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
        rp.setAttribute('d', 'M13.5 8a5.5 5.5 0 1 1-1.35-3.6M13.5 3.2v2.9h-2.9');
        rp.setAttribute('stroke', 'currentColor');
        rp.setAttribute('stroke-width', '1.6');
        rp.setAttribute('stroke-linecap', 'round');
        rp.setAttribute('stroke-linejoin', 'round');
        rSvg.appendChild(rp);
        refIconWrap.appendChild(rSvg);

        const cSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
        cSvg.setAttribute('width', '12');
        cSvg.setAttribute('height', '12');
        cSvg.setAttribute('viewBox', '0 0 16 16');
        cSvg.setAttribute('fill', 'none');
        cSvg.setAttribute('aria-hidden', 'true');
        cSvg.setAttribute('class', 'ag-cp-ico-done');
        const cp = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
        cp.setAttribute('d', 'M3.2 8.4L6.4 11.6L12.8 4.6');
        cp.setAttribute('stroke', 'currentColor');
        cp.setAttribute('stroke-width', '1.75');
        cp.setAttribute('stroke-linecap', 'round');
        cp.setAttribute('stroke-linejoin', 'round');
        cSvg.appendChild(cp);
        refIconWrap.appendChild(cSvg);
      } else {
        const rSp = doc.createElement('span');
        rSp.className = 'ag-cp-ico-refresh';
        rSp.textContent = '↻';
        const cSp = doc.createElement('span');
        cSp.className = 'ag-cp-ico-done';
        cSp.textContent = '✓';
        refIconWrap.appendChild(rSp);
        refIconWrap.appendChild(cSp);
      }
      const lbl = doc.createElement('span');
      lbl.setAttribute('data-cp-refresh-label', 'true');
      btn.appendChild(refIconWrap);
      btn.appendChild(lbl);
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        startQuotaRefreshVisualCycle();
        try { opts.onRefreshQuota?.(); } catch { }
      });
      persistentQuotaRefreshBtn = btn;
      persistentQuotaRefreshLabel = lbl;
      return btn;
    }

    const fileViewerCtrl = createContextFileViewerController({
      readContextItem: opts.readContextItem,
      revealContextItem: opts.revealContextItem,
      openContextItem: opts.openContextItem,
      openContextItemInIde: opts.openContextItemInIde,
      onChange: () => {
        if (!disposed && lastContextModel) {
          render(lastContextModel, lastQuotaModel, { force: true });
        }
      }
    });

    function openContextFileItem(item) {
      const itemId = typeof item?.itemId === 'string' ? item.itemId.trim() : '';
      if (!itemId) return Promise.resolve({ ok: false, errorCode: 'unknown_item_id' });
      const curScrollTop = Number(mountedScrollEl?.scrollTop || 0);
      return fileViewerCtrl.open({
        itemId,
        label: item.label || item.name || itemId,
        meta: item.meta || '',
        sessionId: lastContextModel?.sessionId || '',
        scrollTop: curScrollTop,
        triggerItemId: itemId
      });
    }

    function closeContextFileViewer() {
      lastViewerBodyScrollTop = 0;
      lastAutoFocusedViewerItemId = null;
      const saved = fileViewerCtrl.close();
      if (saved) {
        pendingRestoreAfterViewerClose = saved;
      }
      if (!disposed && lastContextModel) {
        render(lastContextModel, lastQuotaModel, { force: true });
      }
    }

    const activeListeners = new Set();
    function addTrackedListener(target, type, fn, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, fn, options);
      activeListeners.add({ target, type, fn, options });
    }
    function clearTrackedListeners() {
      for (const rec of Array.from(activeListeners)) {
        try { rec.target.removeEventListener(rec.type, rec.fn, rec.options); } catch { }
      }
      activeListeners.clear();
    }

    function clearCooldownTickTimer() {
      if (cooldownTickTimer) {
        try { clearTimeout(cooldownTickTimer); } catch { }
        cooldownTickTimer = null;
      }
    }

    function syncCooldownTickTimer(qModel) {
      clearCooldownTickTimer();
      if (disposed || !activeDesired || isHiddenNow()) return;
      const remain = Number(qModel?.cooldownRemainSec || 0);
      if (!(remain > 0) || qModel?.refreshing) return;
      const tickMs = Number(opts.cooldownTickIntervalMs) > 0 ? Number(opts.cooldownTickIntervalMs) : 1000;
      cooldownTickTimer = setTimeout(() => {
        cooldownTickTimer = null;
        if (disposed || !activeDesired || isHiddenNow()) return;
        if (typeof opts.onCooldownTick === 'function') {
          try { opts.onCooldownTick(); } catch { }
          return;
        }
        if (lastQuotaModel && Number(lastQuotaModel.cooldownRemainSec || 0) > 0) {
          const nextRemain = Math.max(0, Math.floor(Number(lastQuotaModel.cooldownRemainSec)) - 1);
          const nextQuota = { ...lastQuotaModel, cooldownRemainSec: nextRemain };
          lastQuotaModel = nextQuota;
          const refBtn = rootEl?.querySelector?.('[data-testid="ag-compact-quota-refresh"]');
          if (refBtn && rootEl?.isConnected) {
            const langNow = resolveLang(lastContextModel?.lang || nextQuota?.lang || 'zh-CN');
            const copyNow = getCopy(langNow);
            refBtn.disabled = Boolean(nextQuota.refreshing || nextRemain > 0);
            const labelSpan = refBtn.children && refBtn.children.length > 1 ? refBtn.children[refBtn.children.length - 1] : null;
            const nextTxt = nextQuota.refreshing
              ? copyNow.quotaRefreshing
              : (nextRemain > 0 ? `${copyNow.quotaCooldown} ${nextRemain}s` : copyNow.quotaRefresh);
            if (labelSpan) setTextIfChanged(labelSpan, nextTxt);
            const curW = lastMeasuredPaneWidth;
            lastBottomSig = buildBottomRenderSig(lastContextModel, nextQuota, curW);
            lastRenderSig = `${lastTopSig}###${lastBottomSig}`;
            syncCooldownTickTimer(nextQuota);
            return;
          }
          render(lastContextModel, nextQuota, { force: true });
        }
      }, tickMs);
    }

    function clearCacheWarmthTickTimer() {
      if (cacheWarmthTickTimer) {
        try { clearTimeout(cacheWarmthTickTimer); } catch { }
        cacheWarmthTickTimer = null;
      }
    }

    function clearKernelXrayTickTimer() {
      if (kernelXrayTickTimer) {
        try { clearTimeout(kernelXrayTickTimer); } catch { }
        kernelXrayTickTimer = null;
      }
    }

    function syncKernelXrayTickTimer(ctxModel) {
      clearKernelXrayTickTimer();
      if (disposed || !activeDesired) return;
      if (!rootEl || !rootEl.isConnected) return;
      if (isHiddenNow()) return;
      const snap = ctxModel?.kernelXray;
      const kxApi = resolveKernelXrayApi();
      if (!snap || !snap.isRunning || !kxApi) return;
      const tickMs = Number(opts.kernelXrayTickIntervalMs) > 0 ? Number(opts.kernelXrayTickIntervalMs) : 1000;
      const baseMs = Number(snap.elapsedMs || 0);
      const startedSnapAt = Number(snap.generatedAtMs || Date.now());
      kernelXrayTickTimer = setTimeout(() => {
        kernelXrayTickTimer = null;
        if (disposed || !activeDesired || isHiddenNow() || !rootEl || !rootEl.isConnected) return;
        const timerNode = rootEl.querySelector?.('[data-testid="ag-compact-kernel-xray-timer"]');
        if (timerNode && lastContextModel?.kernelXray?.isRunning) {
          const nextElapsed = Math.max(baseMs, baseMs + Math.max(0, Date.now() - startedSnapAt));
          setTextIfChanged(timerNode, kxApi.formatDurCompact(nextElapsed));
          syncKernelXrayTickTimer(lastContextModel);
        }
      }, tickMs);
    }

    function updateCacheWarmthDomInPlace(nowMs = Date.now()) {
      if (!rootEl || !rootEl.isConnected || !lastContextModel?.cacheWarmth?._input) return null;
      const langNow = resolveLang(lastContextModel.lang || 'zh-CN');
      const rawIn = lastContextModel.cacheWarmth._input;
      const nextView = formatCacheWarmthView(
        evalPromptCacheWarmth({ ...rawIn, nowMs }),
        langNow,
        rawIn
      );
      lastContextModel.cacheWarmth = nextView;
      const chipNode = rootEl.querySelector?.('[data-testid="ag-compact-cache-warmth"]');
      if (chipNode && nextView.active) {
        const nextCls = `ag-cp-chip ag-cp-cache-chip is-${nextView.state}${nextView.warnRewarmPenalty ? ' is-rewarm-warn' : ''}`;
        if (chipNode.className !== nextCls) chipNode.className = nextCls;
        setAttrIfChanged(chipNode, 'data-cache-state', nextView.state);
        setTextIfChanged(chipNode, nextView.text);
        if (chipNode.title !== nextView.tooltip) chipNode.title = nextView.tooltip;
      }
      const barWrapNode = rootEl.querySelector?.('[data-testid="ag-compact-bar-wrap"]');
      if (barWrapNode) {
        const mergedBarTip = [
          lastContextModel?.ballastSummary?.active ? lastContextModel.ballastSummary.tooltip : '',
          nextView.active ? nextView.tooltip : ''
        ].filter(Boolean).join('\n');
        if (mergedBarTip && barWrapNode.title !== mergedBarTip) barWrapNode.title = mergedBarTip;
      }
      return nextView;
    }

    function syncCacheWarmthTickTimer(ctxModel) {
      clearCacheWarmthTickTimer();
      if (disposed || !activeDesired) return;
      if (!rootEl || !rootEl.isConnected || contextCollapsed) return;
      if (isHiddenNow()) return;
      const cw = ctxModel?.cacheWarmth;
      if (!cw || !cw.active || (cw.state !== 'warm' && cw.state !== 'expiring')) return;
      const tickMs = Number(opts.cacheWarmthTickIntervalMs) > 0 ? Number(opts.cacheWarmthTickIntervalMs) : 1000;
      cacheWarmthTickTimer = setTimeout(() => {
        cacheWarmthTickTimer = null;
        if (disposed || !activeDesired || isHiddenNow()) return;
        const updated = updateCacheWarmthDomInPlace(Date.now());
        if (updated && (updated.state === 'warm' || updated.state === 'expiring')) {
          syncCacheWarmthTickTimer(lastContextModel);
        }
      }, tickMs);
    }

    function flushPendingHiddenSync() {
      scrollObsRaf = null;
      scrollObsFallbackTimer = null;
      if (disposed || !activeDesired) {
        pendingHiddenSync = false;
        return;
      }
      if (explicitHidden || isHiddenNow()) {
        pendingHiddenSync = true;
        return;
      }
      pendingHiddenSync = false;
      if (pendingData) {
        const nextPending = pendingData;
        pendingData = null;
        render(nextPending.ctxModel, nextPending.qModel, nextPending.renderOpts);
        return;
      }
      if (!rootEl || !rootEl.isConnected) {
        tryInstantRemount();
        return;
      }
      if (mountedScrollEl && rootEl.parentElement === mountedScrollEl) {
        if (
          mountedScrollEl.lastElementChild !== rootEl
          || !isNativeSlotsSnapshotUnchanged(mountedScrollEl)
        ) {
          ensureTailOrder();
        }
        try {
          let curW = lastMeasuredPaneWidth;
          if (!paneResizeObserver && !hasResizeMeasuredWidth) {
            curW = (mountedScrollEl?.getBoundingClientRect?.().width || rootEl.getBoundingClientRect?.().width || 0);
            if (Number.isFinite(curW) && curW > 0) lastMeasuredPaneWidth = curW;
          }
          setAttrIfChanged(rootEl, 'data-wide', curW >= 420 ? 'true' : 'false');
        } catch { }
      }
    }

    function isCompactRootHealthy() {
      return Boolean(
        rootEl
        && rootEl.isConnected
        && mountedScrollEl
        && mountedScrollEl.isConnected
        && rootEl.parentElement === mountedScrollEl
        && rootEl.childElementCount > 0
      );
    }

    function disconnectRemountWakeObserver() {
      if (remountWakeObserver) {
        try { remountWakeObserver.disconnect(); } catch { }
        remountWakeObserver = null;
      }
    }

    function isPotentialOverviewWakeNode(node) {
      if (!node || node.nodeType !== 1 || isCompactPluginOwnedNode(node)) return false;
      if (node.getAttribute?.('data-testid') === 'overview-panel') return true;
      if (node.hasAttribute?.('data-side-panel-open') || node.hasAttribute?.('data-aux-pane-open')) return true;
      if (node.childElementCount > 0 && typeof node.querySelector === 'function') {
        try {
          if (node.querySelector('[data-testid="overview-panel"]')) return true;
        } catch { }
      }
      return false;
    }

    function hasOverviewWakeMutation(records) {
      if (!Array.isArray(records) || records.length === 0) return true;
      for (let i = 0; i < records.length; i += 1) {
        const rec = records[i];
        if (!rec) continue;
        const tgt = rec.target;
        if (tgt && tgt.nodeType === 1 && tgt.closest?.('[data-testid="conversation-view"]')) continue;
        if (rec.type === 'attributes') {
          if (!tgt || tgt.nodeType !== 1 || isCompactPluginOwnedNode(tgt)) continue;
          if (
            tgt.getAttribute?.('data-testid') === 'overview-panel'
            || tgt.hasAttribute?.('data-side-panel-open')
            || tgt.hasAttribute?.('data-aux-pane-open')
            || tgt.querySelector?.('[data-testid="overview-panel"]')
          ) {
            return true;
          }
          continue;
        }
        if (rec.type === 'childList') {
          const added = rec.addedNodes || [];
          for (let j = 0; j < added.length; j += 1) {
            if (isPotentialOverviewWakeNode(added[j])) return true;
          }
        }
      }
      return false;
    }

    function attachRemountWakeObserver() {
      if (remountWakeObserver || disposed || !activeDesired || explicitHidden || isHiddenNow()) return;
      const targetBody = doc?.body || doc?.documentElement || null;
      const MOCtor = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (!targetBody || typeof MOCtor !== 'function') return;
      try {
        remountWakeObserver = new MOCtor((records) => {
          if (disposed || !activeDesired || explicitHidden || isHiddenNow()) return;
          if (!remountWatchSleeping) return;
          if (!hasOverviewWakeMutation(records)) return;
          wakeRemountWatch();
        });
        remountWakeObserver.observe(targetBody, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['hidden', 'aria-hidden', 'data-side-panel-open', 'data-aux-pane-open', 'data-state']
        });
      } catch {
        remountWakeObserver = null;
      }
    }

    function disconnectLiteModeObserver() {
      if (liteModeObserver) {
        try { liteModeObserver.disconnect(); } catch { }
        liteModeObserver = null;
      }
    }

    function attachLiteModeObserver() {
      if (liteModeObserver || disposed || !activeDesired || explicitHidden || isHiddenNow()) return;
      if (!rootEl || !rootEl.isConnected) return;
      const MOCtor = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (typeof MOCtor !== 'function') return;
      const targets = [doc?.documentElement, doc?.body].filter(Boolean);
      if (!targets.length) return;
      try {
        liteModeObserver = new MOCtor(() => {
          if (disposed || !activeDesired) return;
          if (isHiddenNow()) {
            pendingHiddenSync = true;
            return;
          }
          syncRootLiteModeState();
        });
        for (const t of targets) {
          liteModeObserver.observe(t, { attributes: true, attributeFilter: [COMPACT_LITE_MODE_ATTR] });
        }
      } catch {
        disconnectLiteModeObserver();
      }
    }

    function onLiteModeChange() {
      if (disposed || !activeDesired) return;
      if (isHiddenNow()) {
        pendingHiddenSync = true;
        return;
      }
      syncRootLiteModeState();
    }

    function onDocVisibilityChange() {
      if (disposed || !activeDesired) {
        pendingHiddenSync = false;
        clearCacheWarmthTickTimer();
        clearKernelXrayTickTimer();
        clearCooldownTickTimer();
        clearQuotaRefreshVisualTimers();
        clearRemountBurstTimer();
        stopRemountWatch();
        disconnectLiteModeObserver();
        return;
      }
      if (isHiddenNow()) {
        if (rootEl) setAttrIfChanged(rootEl, 'data-page-hidden', 'true');
        clearCacheWarmthTickTimer();
        clearKernelXrayTickTimer();
        clearCooldownTickTimer();
        clearQuotaRefreshVisualTimers();
        disconnectLiteModeObserver();
        const cancelRaf = win?.cancelAnimationFrame?.bind(win) || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
        if (scrollObsRaf !== null && cancelRaf) {
          try { cancelRaf(scrollObsRaf); } catch { }
          scrollObsRaf = null;
          pendingHiddenSync = true;
        }
        if (paneResizeRaf !== null && cancelRaf) {
          try { cancelRaf(paneResizeRaf); } catch { }
          paneResizeRaf = null;
          pendingHiddenSync = true;
        }
        if (remountBurstTimer) {
          clearRemountBurstTimer();
          remountWatchDeferred = true;
          pendingHiddenSync = true;
        }
        if (remountWatchTimer || remountWatchSleeping || !rootEl || !rootEl.isConnected) {
          remountWatchDeferred = true;
          stopRemountWatch();
        }
        return;
      }
      if (rootEl) setAttrIfChanged(rootEl, 'data-page-hidden', 'false');
      syncRootLiteModeState();
      attachLiteModeObserver();
      if (pendingData && !explicitHidden) {
        const nextPending = pendingData;
        pendingData = null;
        pendingHiddenSync = false;
        remountWatchDeferred = false;
        remountWatchSleeping = false;
        remountWatchAttempts = 0;
        remountWatchTypingSkips = 0;
        render(nextPending.ctxModel, nextPending.qModel, nextPending.renderOpts);
      } else if (remountWatchDeferred || !rootEl || !rootEl.isConnected) {
        remountWatchDeferred = false;
        pendingHiddenSync = false;
        wakeRemountWatch();
      } else if (pendingHiddenSync) {
        pendingHiddenSync = false;
        const rafFn = win?.requestAnimationFrame?.bind(win) || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
        if (rafFn) {
          if (scrollObsRaf === null) {
            scrollObsRaf = rafFn(flushPendingHiddenSync);
          }
        } else {
          flushPendingHiddenSync();
        }
      }
      updateCacheWarmthDomInPlace(Date.now());
      syncCacheWarmthTickTimer(lastContextModel);
      syncKernelXrayTickTimer(lastContextModel);
      syncCooldownTickTimer(lastQuotaModel);
    }

    function clearRemountWatchTimerOnly() {
      remountWatchSeq += 1;
      if (remountWatchTimer) {
        try { clearTimeout(remountWatchTimer); } catch { }
        remountWatchTimer = null;
      }
    }

    function clearRemountBurstTimer() {
      remountBurstSeq += 1;
      if (remountBurstTimer) {
        try { clearTimeout(remountBurstTimer); } catch { }
        remountBurstTimer = null;
      }
    }

    function clearRemountTimers() {
      clearCooldownTickTimer();
      clearCacheWarmthTickTimer();
      clearKernelXrayTickTimer();
      remountWatchDeferred = false;
      stopRemountWatch();
      clearRemountBurstTimer();
      remountBurstTypingSkips = 0;
    }

    function stopRemountWatch() {
      clearRemountWatchTimerOnly();
      disconnectRemountWakeObserver();
      remountWatchAttempts = 0;
      remountWatchTypingSkips = 0;
      remountWatchSleeping = false;
      lastResizeWakeAt = 0;
    }

    function enterRemountWatchSleep() {
      clearRemountWatchTimerOnly();
      remountWatchSleeping = true;
      attachRemountWakeObserver();
    }

    function getRemountWatchDelayMs(attemptIdx) {
      const step = Math.max(0, Math.min(Number(attemptIdx) || 0, 6));
      return Math.min(REMOUNT_WATCH_MAX_DELAY_MS, Math.round(REMOUNT_WATCH_BASE_DELAY_MS * Math.pow(2, step)));
    }

    function scheduleNextRemountWatchProbe(delayMs) {
      if (disposed || !activeDesired || explicitHidden || remountWatchTimer || remountBurstTimer) return;
      if (isHiddenNow()) {
        remountWatchDeferred = true;
        return;
      }
      const watchSeq = ++remountWatchSeq;
      remountWatchTimer = setTimeout(() => {
        if (watchSeq !== remountWatchSeq) return;
        remountWatchTimer = null;
        if (disposed || !activeDesired || explicitHidden) {
          stopRemountWatch();
          return;
        }
        if (isHiddenNow()) {
          remountWatchDeferred = true;
          stopRemountWatch();
          return;
        }
        if (isCompactRootHealthy()) {
          stopRemountWatch();
          return;
        }
        if (isTypingWindowActive(REMOUNT_TYPING_DEFER_MS)) {
          remountTypingDeferCount += 1;
          remountWatchTypingSkips += 1;
          if (remountWatchTypingSkips > REMOUNT_WATCH_MAX_ATTEMPTS) {
            enterRemountWatchSleep();
            return;
          }
          const deferDelay = Math.max(getRemountWatchDelayMs(remountWatchAttempts), REMOUNT_TYPING_DEFER_MS);
          scheduleNextRemountWatchProbe(deferDelay);
          return;
        }
        remountWatchTypingSkips = 0;
        remountWatchAttempts += 1;
        remountProbeCount += 1;
        const mountedNow = tryInstantRemount({ fromWatch: true, skipWatchStart: true });
        if (mountedNow || disposed || !activeDesired || explicitHidden || remountBurstTimer || isCompactRootHealthy()) {
          return;
        }
        if (isHiddenNow()) {
          remountWatchDeferred = true;
          stopRemountWatch();
          return;
        }
        if (remountWatchAttempts >= REMOUNT_WATCH_MAX_ATTEMPTS) {
          enterRemountWatchSleep();
          return;
        }
        scheduleNextRemountWatchProbe(getRemountWatchDelayMs(remountWatchAttempts));
      }, delayMs);
    }

    function tryInstantRemount(remountOpts = {}) {
      if (disposed || !activeDesired || !lastContextModel) return false;
      if (explicitHidden || isHiddenNow()) {
        remountWatchDeferred = true;
        stopRemountWatch();
        return false;
      }
      const target = findOverviewMountTarget(doc);
      if (!target || !target.scrollContainer) {
        maybeAutoOpenOverviewPanel();
        if (!remountOpts.skipWatchStart && !remountBurstTimer) {
          startRemountWatch();
        }
        return false;
      }
      const alreadyGood = Boolean(
        rootEl
        && rootEl.isConnected
        && rootEl.parentElement === target.scrollContainer
        && rootEl.childElementCount > 0
      );
      if (alreadyGood) {
        ensureTailOrder();
        stopRemountWatch();
        clearRemountBurstTimer();
        remountWatchDeferred = false;
        return true;
      }
      const res = render(lastContextModel, lastQuotaModel, {
        force: !rootEl || rootEl.childElementCount === 0,
        skipWatchStart: Boolean(remountOpts.skipWatchStart)
      });
      if (res?.mounted) {
        stopRemountWatch();
        clearRemountBurstTimer();
        remountWatchDeferred = false;
        return true;
      }
      if (!remountOpts.skipWatchStart && !remountBurstTimer) {
        startRemountWatch();
      }
      return false;
    }

    function startRemountWatch() {
      if (disposed || !activeDesired || explicitHidden || remountWatchTimer || remountBurstTimer) return;
      if (isHiddenNow()) {
        remountWatchDeferred = true;
        return;
      }
      if (remountWatchSleeping || remountWatchAttempts >= REMOUNT_WATCH_MAX_ATTEMPTS) {
        remountWatchSleeping = true;
        attachRemountWakeObserver();
        return;
      }
      remountWatchDeferred = false;
      disconnectRemountWakeObserver();
      scheduleNextRemountWatchProbe(getRemountWatchDelayMs(remountWatchAttempts));
    }

    function wakeRemountWatch() {
      if (disposed || !activeDesired || explicitHidden || isHiddenNow()) return false;
      if (isCompactRootHealthy()) {
        ensureTailOrder();
        stopRemountWatch();
        return true;
      }
      disconnectRemountWakeObserver();
      remountWatchSleeping = false;
      remountWatchAttempts = 0;
      remountWatchTypingSkips = 0;
      remountWatchDeferred = false;
      if (isTypingWindowActive(REMOUNT_TYPING_DEFER_MS)) {
        remountTypingDeferCount += 1;
        if (!remountWatchTimer && !remountBurstTimer) {
          scheduleNextRemountWatchProbe(REMOUNT_TYPING_DEFER_MS);
        }
        return false;
      }
      return tryInstantRemount();
    }

    function onWinResize() {
      if (disposed || !activeDesired || explicitHidden) return;
      if (isHiddenNow()) {
        onDocVisibilityChange();
        return;
      }
      if (pendingData || pendingHiddenSync || rootEl?.getAttribute?.('data-page-hidden') === 'true') {
        onDocVisibilityChange();
      }
      if (isCompactRootHealthy()) return;
      const nowMs = Date.now();
      if (lastResizeWakeAt > 0 && (nowMs - lastResizeWakeAt) >= 0 && (nowMs - lastResizeWakeAt) < REMOUNT_RESIZE_WAKE_COOLDOWN_MS) {
        return;
      }
      if (remountWatchSleeping || (!remountWatchTimer && !remountBurstTimer)) {
        lastResizeWakeAt = nowMs;
        wakeRemountWatch();
      }
    }

    function scheduleFastRemountBurst() {
      if (disposed || !activeDesired) return;
      if (explicitHidden || isHiddenNow()) {
        remountWatchDeferred = true;
        pendingHiddenSync = true;
        clearRemountBurstTimer();
        stopRemountWatch();
        return;
      }
      clearRemountBurstTimer();
      stopRemountWatch();
      remountBurstTypingSkips = 0;
      const burstSeq = remountBurstSeq;
      const scheduleStep = (stepIndex, overrideDelayMs = null) => {
        if (disposed || !activeDesired || explicitHidden || burstSeq !== remountBurstSeq) return;
        if (stepIndex >= REMOUNT_BURST_STEP_DELAYS_MS.length) {
          remountBurstTimer = null;
          if (!isCompactRootHealthy()) {
            startRemountWatch();
          }
          return;
        }
        const delayMs = overrideDelayMs !== null ? overrideDelayMs : REMOUNT_BURST_STEP_DELAYS_MS[stepIndex];
        remountBurstTimer = setTimeout(() => {
          if (burstSeq !== remountBurstSeq) return;
          remountBurstTimer = null;
          if (disposed || !activeDesired || explicitHidden) {
            clearRemountBurstTimer();
            return;
          }
          if (isHiddenNow()) {
            remountWatchDeferred = true;
            pendingHiddenSync = true;
            clearRemountBurstTimer();
            stopRemountWatch();
            return;
          }
          if (isTypingWindowActive(REMOUNT_TYPING_DEFER_MS)) {
            remountTypingDeferCount += 1;
            remountBurstTypingSkips += 1;
            if (remountBurstTypingSkips <= REMOUNT_WATCH_MAX_ATTEMPTS) {
              scheduleStep(stepIndex, REMOUNT_TYPING_DEFER_MS);
            } else {
              startRemountWatch();
            }
            return;
          }
          remountBurstTypingSkips = 0;
          remountBurstStepCount += 1;
          const mountedNow = tryInstantRemount({ skipWatchStart: true });
          if (burstSeq !== remountBurstSeq) return;
          if (mountedNow && isCompactRootHealthy()) {
            clearRemountBurstTimer();
            stopRemountWatch();
            remountWatchDeferred = false;
            return;
          }
          scheduleStep(stepIndex + 1);
        }, delayMs);
      };
      scheduleStep(0);
    }

    function ensureGlobalListeners() {
      if (!doc || activeListeners.size > 0) return;
      addTrackedListener(doc, 'pointerdown', onDocPointerDown, true);
      addTrackedListener(doc, 'click', onDocClick, true);
      addTrackedListener(doc, 'keydown', onDocKeyDown, true);
      addTrackedListener(doc, 'visibilitychange', onDocVisibilityChange, false);
      addTrackedListener(doc, 'ag-lite-mode-change', onLiteModeChange, false);
      if (win && typeof win.addEventListener === 'function') {
        addTrackedListener(win, 'focus', onDocVisibilityChange, false);
        addTrackedListener(win, 'resize', onWinResize, { passive: true });
        addTrackedListener(win, 'ag-lite-mode-change', onLiteModeChange, false);
      }
    }

    function ensureStyle() {
      if (!doc || !doc.head) return;
      let st = doc.getElementById?.(COMPACT_STYLE_ID);
      if (st) {
        if (st.textContent !== COMPACT_PANE_CSS) st.textContent = COMPACT_PANE_CSS;
        return;
      }
      st = doc.createElement('style');
      st.id = COMPACT_STYLE_ID;
      st.setAttribute('data-ag-ws-owned', 'true');
      st.textContent = COMPACT_PANE_CSS;
      doc.head.appendChild(st);
    }

    function disconnectObserver() {
      if (scrollObsRaf !== null && typeof cancelAnimationFrame === 'function') {
        try { cancelAnimationFrame(scrollObsRaf); } catch { }
      }
      scrollObsRaf = null;
      if (scrollObsFallbackTimer) {
        try { clearTimeout(scrollObsFallbackTimer); } catch { }
        scrollObsFallbackTimer = null;
      }
      if (paneResizeRaf !== null && typeof cancelAnimationFrame === 'function') {
        try { cancelAnimationFrame(paneResizeRaf); } catch { }
      }
      paneResizeRaf = null;
      if (paneResizeObserver) {
        try { paneResizeObserver.disconnect(); } catch { }
        paneResizeObserver = null;
      }
      hasResizeMeasuredWidth = false;
      lastNativeSlotsSig = '';
      lastNativeChildrenSnap = null;
      if (observer) {
        try { observer.disconnect(); } catch { }
        observer = null;
      }
      disconnectLiteModeObserver();
      disconnectRemountWakeObserver();
    }

    function removeDuplicateInstances(keepNode = null) {
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      const nodes = Array.from(doc.querySelectorAll(`[data-ag-compact-right-pane="true"], #${COMPACT_ROOT_ID}`));
      for (const n of nodes) {
        if (n && n !== keepNode) {
          try { n.remove(); } catch { }
        }
      }
    }

    function syncOverviewNativeSlots(scrollEl) {
      if (!scrollEl || !scrollEl.children) return { hasActions: false, fusedCount: 0, unfusedCount: 0 };
      let hasActions = false;
      let fusedCount = 0;
      let unfusedCount = 0;
      const children = Array.from(scrollEl.children);
      for (const ch of children) {
        if (!ch || ch === rootEl || ch.id === COMPACT_ROOT_ID) continue;
        let slot = null;
        let isFused = false;
        if (ch.querySelector?.(
          '[data-testid="overview-panel-row-review"], [data-testid="overview-panel-row-files"], [data-testid="overview-panel-row-terminal"], [data-testid="overview-panel-row-plugins"]'
        )) {
          slot = 'actions';
          hasActions = true;
        } else {
          const btn = ch.querySelector?.('button');
          const firstSpan = btn?.querySelector?.('span');
          const labelTxt = String(firstSpan?.textContent || btn?.textContent || '')
            .replace(/\d+/g, '')
            .replace(/\s+/g, ' ')
            .trim();
          if (/^(子智能体|子代理|子エージェント|Subagents?)$/i.test(labelTxt)) {
            slot = 'fused-subagents';
            isFused = true;
          } else if (/^(已使用技能|已使用的技能|使用済みスキル|Used\s+skills?|Skills?\s+used)$/i.test(labelTxt)) {
            slot = 'fused-skills';
            isFused = true;
          } else if (/^(后台任务|背景任務|バックグラウンドタスク|Background\s+tasks?)$/i.test(labelTxt)) {
            slot = 'fused-tasks';
            isFused = true;
          } else if (/^(已修改文件|已修改檔案|変更されたファイル|Modified\s+files?|Changed\s+files?)$/i.test(labelTxt)) {
            slot = 'fused-files';
            isFused = true;
          } else if (/^(上传内容|上傳內容|アップロード|Uploads?|Uploaded\s+files?|Attachments?)$/i.test(labelTxt)) {
            slot = 'fused-uploads';
            isFused = true;
          } else {
            unfusedCount += 1;
          }
          if (isFused) fusedCount += 1;
        }
        try {
          if (slot) {
            if (ch.getAttribute?.('data-ag-ov-slot') !== slot) ch.setAttribute('data-ag-ov-slot', slot);
          } else if (ch.hasAttribute?.('data-ag-ov-slot')) {
            ch.removeAttribute('data-ag-ov-slot');
          }
          if (isFused) {
            if (ch.getAttribute?.('data-ag-ov-fused') !== 'true') ch.setAttribute('data-ag-ov-fused', 'true');
          } else if (ch.hasAttribute?.('data-ag-ov-fused')) {
            ch.removeAttribute('data-ag-ov-fused');
          }
        } catch { }
      }
      const useSplitFlow = Boolean(hasActions && rootEl && rootEl.getAttribute?.('data-card-layout') !== 'true');
      try {
        if (rootEl) {
          if (useSplitFlow) setAttrIfChanged(rootEl, 'data-ag-split-flow', 'true');
          else removeAttrIfPresent(rootEl, 'data-ag-split-flow');
        }
        setAttrIfChanged(scrollEl, 'data-ag-compact-ctx-collapsed', contextCollapsed ? 'true' : 'false');
        setAttrIfChanged(scrollEl, 'data-ag-ov-has-tail', unfusedCount > 0 ? 'true' : 'false');
      } catch { }
      lastNativeChildrenSnap = children;
      lastNativeSlotsSig = `${children.length}|${contextCollapsed ? 1 : 0}|${rootEl?.getAttribute?.('data-card-layout') || ''}`;
      return { hasActions, fusedCount, unfusedCount, useSplitFlow };
    }

    function clearOverviewNativeSlots(scrollEl) {
      if (!scrollEl) return;
      try { scrollEl.removeAttribute?.('data-ag-compact-overview'); } catch { }
      try { scrollEl.removeAttribute?.('data-ag-compact-ctx-collapsed'); } catch { }
      try { scrollEl.removeAttribute?.('data-ag-ov-has-tail'); } catch { }
      try { scrollEl.removeAttribute?.('data-ag-theme'); } catch { }
      const children = Array.from(scrollEl.children || []);
      for (const ch of children) {
        try { ch?.removeAttribute?.('data-ag-ov-slot'); } catch { }
        try { ch?.removeAttribute?.('data-ag-ov-fused'); } catch { }
      }
    }

    function isNativeSlotsSnapshotUnchanged(scrollEl) {
      if (!scrollEl || !lastNativeChildrenSnap) return false;
      const curChildren = scrollEl.children;
      if (!curChildren || curChildren.length !== lastNativeChildrenSnap.length) return false;
      const nextSig = `${curChildren.length}|${contextCollapsed ? 1 : 0}|${rootEl?.getAttribute?.('data-card-layout') || ''}`;
      if (nextSig !== lastNativeSlotsSig) return false;
      for (let i = 0; i < curChildren.length; i++) {
        if (curChildren[i] !== lastNativeChildrenSnap[i]) return false;
      }
      return true;
    }

    function ensureTailOrder() {
      if (!mountedScrollEl || !rootEl || rootEl.parentElement !== mountedScrollEl) return;
      let moved = false;
      if (mountedScrollEl.lastElementChild !== rootEl) {
        adjustingTailOrder = true;
        try {
          mountedScrollEl.appendChild(rootEl);
          moved = true;
        } catch { } finally {
          adjustingTailOrder = false;
        }
      }
      if (!moved && isNativeSlotsSnapshotUnchanged(mountedScrollEl)) {
        return;
      }
      syncOverviewNativeSlots(mountedScrollEl);
    }

    let lastMeasuredPaneWidth = 0;
    let paneResizeObserver = null;
    let paneResizeRaf = null;
    let hasResizeMeasuredWidth = false;

    function extractResizeEntryWidth(entry) {
      if (!entry || typeof entry !== 'object') return 0;
      const crW = Number(entry.contentRect?.width);
      if (Number.isFinite(crW) && crW > 0) return crW;
      const bbs = entry.borderBoxSize;
      if (Array.isArray(bbs) && bbs.length > 0) {
        const inlineW = Number(bbs[0]?.inlineSize);
        if (Number.isFinite(inlineW) && inlineW > 0) return inlineW;
      } else if (bbs && typeof bbs === 'object') {
        const inlineW = Number(bbs.inlineSize);
        if (Number.isFinite(inlineW) && inlineW > 0) return inlineW;
      }
      return 0;
    }

    function attachPaneResizeObserver(scrollEl) {
      if (paneResizeRaf !== null && typeof cancelAnimationFrame === 'function') {
        try { cancelAnimationFrame(paneResizeRaf); } catch { }
      }
      paneResizeRaf = null;
      if (paneResizeObserver) {
        try { paneResizeObserver.disconnect(); } catch { }
        paneResizeObserver = null;
      }
      hasResizeMeasuredWidth = false;
      const winRef = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
      const ROCtor = winRef?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
      if (typeof ROCtor !== 'function') return;
      const targets = [scrollEl, mountedOverviewEl, rootEl].filter((el, idx, arr) => el && arr.indexOf(el) === idx);
      if (!targets.length) return;
      try {
        paneResizeObserver = new ROCtor((entries) => {
          if (disposed || !activeDesired) return;
          const list = Array.isArray(entries) ? entries : [];
          let scrollW = 0;
          let ovW = 0;
          let rootW = 0;
          for (const entry of list) {
            const w = extractResizeEntryWidth(entry);
            if (!(w > 0)) continue;
            if (entry.target === mountedScrollEl) scrollW = w;
            else if (entry.target === mountedOverviewEl) ovW = w;
            else if (entry.target === rootEl) rootW = w;
            else if (!(scrollW > 0)) scrollW = w;
          }
          const nextW = scrollW > 0 ? scrollW : (ovW > 0 ? ovW : rootW);
          if (!(nextW > 0)) return;
          const prevW = lastMeasuredPaneWidth;
          lastMeasuredPaneWidth = nextW;
          hasResizeMeasuredWidth = true;
          if (rootEl && !explicitHidden && !isHiddenNow()) {
            setAttrIfChanged(rootEl, 'data-wide', nextW >= 420 ? 'true' : 'false');
          }
          if (Math.abs(nextW - prevW) < 1) return;
          if (!lastContextModel || explicitHidden || isHiddenNow()) return;
          const nextBottomSig = buildBottomRenderSig(lastContextModel, lastQuotaModel, nextW);
          if (nextBottomSig === lastBottomSig) return;
          const rafFn = winRef?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
          if (rafFn) {
            if (paneResizeRaf !== null) return;
            paneResizeRaf = rafFn(() => {
              paneResizeRaf = null;
              if (!disposed && activeDesired && !explicitHidden && !isHiddenNow() && lastContextModel) {
                render(lastContextModel, lastQuotaModel);
              }
            });
          } else {
            render(lastContextModel, lastQuotaModel);
          }
        });
        for (const target of targets) {
          paneResizeObserver.observe(target);
        }
      } catch {
        paneResizeObserver = null;
      }
    }

    function isCompactPluginOwnedNode(node) {
      if (!node || typeof node !== 'object') return false;
      if (node === rootEl) return true;
      const id = String(node.id || '');
      if (id.startsWith('ag-') || id.startsWith('acv-')) return true;
      if (
        node.hasAttribute?.('data-ag-ws-owned')
        || node.hasAttribute?.('data-ag-compact-right-pane')
        || node.hasAttribute?.('data-ag-overview-mode-toggle')
      ) return true;
      return false;
    }

    function replaceDirectChild(parent, oldChild, newChild) {
      if (!parent || !oldChild || !newChild) return false;
      if (typeof oldChild.replaceWith === 'function') {
        oldChild.replaceWith(newChild);
        return true;
      }
      if (typeof parent.insertBefore === 'function') {
        parent.insertBefore(newChild, oldChild);
        oldChild.remove?.();
        return true;
      }
      return false;
    }

    function attachScrollObserver(scrollEl) {
      disconnectObserver();
      if (!scrollEl || typeof MutationObserver !== 'function') return;
      const flushScrollMutation = () => {
        scrollObsRaf = null;
        scrollObsFallbackTimer = null;
        if (disposed || !rootEl || !mountedScrollEl) return;
        if (isHiddenNow()) {
          pendingHiddenSync = true;
          return;
        }
        if (!rootEl.isConnected) return;
        if (
          rootEl.parentElement === mountedScrollEl
          && mountedScrollEl.lastElementChild === rootEl
          && isNativeSlotsSnapshotUnchanged(mountedScrollEl)
        ) {
          return;
        }
        ensureTailOrder();
      };
      observer = new MutationObserver((records) => {
        if (disposed || adjustingTailOrder || !rootEl || !mountedScrollEl) return;
        if (Array.isArray(records) && records.length > 0) {
          let onlyPluginOwned = true;
          for (const rec of records) {
            if (!rec || rec.type !== 'childList') { onlyPluginOwned = false; break; }
            const added = Array.from(rec.addedNodes || []);
            const removed = Array.from(rec.removedNodes || []);
            if (added.length === 0 && removed.length === 0) continue;
            if (!added.every(isCompactPluginOwnedNode) || !removed.every(isCompactPluginOwnedNode)) {
              onlyPluginOwned = false;
              break;
            }
          }
          if (onlyPluginOwned && rootEl.parentElement === mountedScrollEl && mountedScrollEl.lastElementChild === rootEl) {
            return;
          }
        }
        if (isHiddenNow()) {
          pendingHiddenSync = true;
          return;
        }
        if (!rootEl.isConnected) return;
        if (
          rootEl.parentElement === mountedScrollEl
          && mountedScrollEl.lastElementChild === rootEl
          && isNativeSlotsSnapshotUnchanged(mountedScrollEl)
        ) {
          return;
        }
        if (typeof requestAnimationFrame === 'function') {
          if (scrollObsRaf !== null) return;
          scrollObsRaf = requestAnimationFrame(flushScrollMutation);
        } else {
          flushScrollMutation();
        }
      });
      try {
        observer.observe(scrollEl, { childList: true });
      } catch {
        observer = null;
      }
      attachPaneResizeObserver(scrollEl);
      attachLiteModeObserver();
    }

    function applyHighlightKey(nextKey) {
      highlightedKey = nextKey || null;
      if (!rootEl) return;
      if (highlightedKey) {
        rootEl.setAttribute('data-hl-key', highlightedKey);
      } else {
        rootEl.removeAttribute('data-hl-key');
      }
      const segs = rootEl.querySelectorAll?.('[data-cp-seg-key]') || [];
      for (const s of segs) {
        const k = s.getAttribute('data-cp-seg-key');
        s.classList.toggle('is-hl', Boolean(highlightedKey && k === highlightedKey));
      }
      const rows = rootEl.querySelectorAll?.('[data-cp-row-key]') || [];
      for (const r of rows) {
        const k = r.getAttribute('data-cp-row-key');
        r.classList.toggle('is-hl', Boolean(highlightedKey && k === highlightedKey));
      }
    }

    function onDocPointerDown(ev) {
      if (!acMenuOpen || !rootEl) return;
      const target = ev?.target;
      if (!(target && rootEl.contains(target) && target.closest?.('.ag-cp-ac-box'))) {
        const wasCustom = acCustomEditing;
        acMenuOpen = false;
        acCustomEditing = false;
        acCustomComposing = false;
        if (wasCustom) {
          render(lastContextModel, lastQuotaModel, { force: true });
          return;
        }
        const acMenu = rootEl.querySelector?.('[data-testid="ag-compact-autocompact-menu"]');
        const acBtn = rootEl.querySelector?.('[data-testid="ag-compact-autocompact-trigger"]');
        if (acMenu) acMenu.hidden = true;
        if (acBtn) acBtn.setAttribute('aria-expanded', 'false');
      }
    }

    function getAutoOpenSessionKey() {
      const sid = String(lastContextModel?.sessionId || '').trim();
      return sid || '__new_session__';
    }

    function markSessionManuallyClosed(sessKey) {
      if (!sessKey) return;
      manuallyClosedSessions.add(sessKey);
      if (manuallyClosedSessions.size > 50) {
        const oldest = manuallyClosedSessions.values().next().value;
        if (oldest !== undefined) manuallyClosedSessions.delete(oldest);
      }
    }

    function maybeAutoOpenOverviewPanel() {
      if (disposed || !activeDesired || !doc) return false;
      if (!autoOpenOverviewEnabled) return false;
      if (isHiddenNow()) return false;
      if (findOverviewMountTarget(doc)) return false;
      const sessKey = getAutoOpenSessionKey();
      if (manuallyClosedSessions.has(sessKey)) return false;
      if (autoOpenAttemptedSessionKey === sessKey) return false;
      const nowMs = Date.now();
      if (nowMs < autoOpenCooldownUntil) return false;
      const ovBtn = findOverviewToggleButton(doc);
      if (!ovBtn || typeof ovBtn.click !== 'function') return false;
      if (
        ovBtn.getAttribute?.('aria-pressed') === 'true'
        || ovBtn.getAttribute?.('aria-expanded') === 'true'
      ) {
        return false;
      }
      autoOpenAttemptedSessionKey = sessKey;
      const cooldownMs = Number(opts.autoOpenCooldownMs) > 0 ? Number(opts.autoOpenCooldownMs) : 1200;
      autoOpenCooldownUntil = nowMs + cooldownMs;
      isAutoClickingOverviewToggle = true;
      try {
        ovBtn.click();
      } finally {
        isAutoClickingOverviewToggle = false;
      }
      scheduleFastRemountBurst();
      return true;
    }

    function setAutoOpenOverview(enabled) {
      autoOpenOverviewEnabled = Boolean(enabled);
      if (autoOpenOverviewEnabled && activeDesired && !disposed) {
        maybeAutoOpenOverviewPanel();
      }
    }

    function onDocClick(ev) {
      if (disposed || !activeDesired) return;
      if (isAutoClickingOverviewToggle) return;
      const target = ev?.target;
      const btn = target?.closest?.('button, [role="button"]') || null;
      if (!btn) return;
      const meta = [
        btn.getAttribute?.('aria-label') || '',
        btn.getAttribute?.('title') || '',
        btn.getAttribute?.('data-testid') || '',
        btn.hasAttribute?.('data-overview-panel-toggle') ? 'data-overview-panel-toggle' : ''
      ].join(' ');
      const isNativeOverviewToggle = btn.id !== OVERVIEW_MODE_TOGGLE_ID
        && !btn.closest?.('#ag-compact-right-pane-root')
        && /切换概览面板|切換概覽面板|toggle overview|overview panel|overview-panel-overview-toggle|toggle-overview-panel|data-overview-panel-toggle/i.test(meta);
      const isOverviewInnerClose = Boolean(
        btn.closest?.('[data-testid="overview-panel"]')
        && !btn.closest?.('#ag-compact-right-pane-root')
        && /\u5173\u95ed|\u95dc\u9589|close/i.test(meta)
      );
      if (isNativeOverviewToggle) {
        const sessKey = getAutoOpenSessionKey();
        if (findOverviewMountTarget(doc)) {
          markSessionManuallyClosed(sessKey);
        } else {
          manuallyClosedSessions.delete(sessKey);
        }
      } else if (isOverviewInnerClose) {
        markSessionManuallyClosed(getAutoOpenSessionKey());
      }
      if (/切换概览面板|切換概覽面板|toggle overview|overview panel|overview-panel-overview-toggle|toggle-overview-panel|data-overview-panel-toggle|概览|概覽|ag-overview-mode-toggle/i.test(meta)) {
        scheduleFastRemountBurst();
      }
    }

    function onDocKeyDown(ev) {
      if (isImeComposingEvent(ev)) return;
      if (acCustomComposing) {
        if (!acCustomEditing) {
          acCustomComposing = false;
        } else {
          const activeEl = doc?.activeElement || null;
          const targetEl = ev?.target || null;
          const activeTestId = activeEl?.getAttribute?.('data-testid') || '';
          const targetTestId = targetEl?.getAttribute?.('data-testid') || '';
          const focusMovedAway = Boolean(
            activeEl
            && activeEl !== doc?.body
            && activeEl !== doc?.documentElement
            && activeTestId !== 'ag-compact-autocompact-input'
            && targetTestId !== 'ag-compact-autocompact-input'
          );
          if (!focusMovedAway) return;
          acCustomComposing = false;
        }
      }
      if (ev?.key === 'Escape' && fileViewerCtrl.isOpen()) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeContextFileViewer();
        return;
      }
      if (ev?.key === 'Escape' && acMenuOpen && rootEl) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        const wasCustom = acCustomEditing;
        acMenuOpen = false;
        acCustomEditing = false;
        acCustomComposing = false;
        if (wasCustom) {
          render(lastContextModel, lastQuotaModel, { force: true });
          const nextAcBtn = rootEl.querySelector?.('[data-testid="ag-compact-autocompact-trigger"]');
          if (nextAcBtn) {
            try { nextAcBtn.focus({ preventScroll: true }); } catch { try { nextAcBtn.focus(); } catch { } }
          }
          return;
        }
        const acMenu = rootEl.querySelector?.('[data-testid="ag-compact-autocompact-menu"]');
        const acBtn = rootEl.querySelector?.('[data-testid="ag-compact-autocompact-trigger"]');
        if (acMenu) {
          acMenu.hidden = true;
          acMenu.classList?.remove?.('is-drop-up');
        }
        if (acBtn) {
          setAttrIfChanged(acBtn, 'aria-expanded', 'false');
          try { acBtn.focus({ preventScroll: true }); } catch { try { acBtn.focus(); } catch { } }
        }
        return;
      }
      if (ev?.key === 'Escape' && kernelXrayExpanded && rootEl) {
        const kxWrap = rootEl.querySelector?.('[data-testid="ag-compact-kernel-xray"]');
        const activeEl = doc?.activeElement || null;
        if (kxWrap && (!activeEl || kxWrap.contains?.(activeEl) || activeEl === doc?.body)) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          kernelXrayExpanded = false;
          setAttrIfChanged(kxWrap, 'data-kx-expanded', 'false');
          const kxBtn = kxWrap.querySelector?.('[data-testid="ag-compact-kernel-xray-toggle"]');
          if (kxBtn) {
            setAttrIfChanged(kxBtn, 'aria-expanded', 'false');
            try { kxBtn.focus({ preventScroll: true }); } catch { try { kxBtn.focus(); } catch { } }
          }
          const curDrawer = kxWrap.querySelector?.('[data-testid="ag-compact-kernel-xray-drawer"]');
          if (curDrawer) curDrawer.remove();
          lastTopSig = buildTopRenderSig(lastContextModel);
          lastRenderSig = `${lastTopSig}###${lastBottomSig}`;
          return;
        }
      }
      const keyName = String(ev?.key || '');
      if (
        ev?.repeat === true
        || keyName === 'Control'
        || keyName === 'Meta'
        || keyName === 'Alt'
        || keyName === 'Shift'
        || keyName === 'AltGraph'
      ) {
        return;
      }
      if (activeDesired && (ev?.ctrlKey || ev?.metaKey || ev?.altKey)) {
        const rightHealthy = Boolean(
          rootEl
          && rootEl.isConnected
          && mountedScrollEl
          && mountedScrollEl.isConnected
          && rootEl.parentElement === mountedScrollEl
        );
        const curTopbarEl = doc?.getElementById?.(COMPACT_TOPBAR_HOST_ID)
          || doc?.querySelector?.('[data-ag-compact-topbar="true"]')
          || null;
        if (curTopbarEl) seenTopbarHostEl = curTopbarEl;
        const topbarHealthy = typeof opts.isTopbarMounted === 'function'
          ? Boolean(opts.isTopbarMounted())
          : (curTopbarEl
            ? Boolean(curTopbarEl.isConnected)
            : (!seenTopbarHostEl || Boolean(seenTopbarHostEl.isConnected)));
        if (rightHealthy && topbarHealthy) return;
        scheduleFastRemountBurst();
      }
    }

    function ensureRootMounted(mountOpts = {}) {
      if (disposed || !doc) return { mounted: false, reason: 'disposed' };
      const target = findOverviewMountTarget(doc);
      if (!target || !target.scrollContainer) {
        if (rootEl && rootEl.isConnected) {
          try { rootEl.remove(); } catch { }
        }
        disconnectObserver();
        mountedScrollEl = null;
        mountedOverviewEl = null;
        if (activeDesired) {
          ensureGlobalListeners();
          if (!mountOpts.skipAutoOpenOverview) {
            maybeAutoOpenOverviewPanel();
          }
          if (!mountOpts.skipWatchStart && !remountBurstTimer) {
            startRemountWatch();
          }
        }
        return { mounted: false, reason: 'overview_not_found' };
      }

      ensureStyle();
      if (cachedHostBodyFont === null) {
        try {
          const winRef = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
          if (doc?.body && typeof winRef?.getComputedStyle === 'function') {
            cachedHostBodyFont = String(winRef.getComputedStyle(doc.body)?.fontFamily || '').trim();
          } else {
            cachedHostBodyFont = '';
          }
        } catch {
          cachedHostBodyFont = '';
        }
      }
      const needsAttach = !rootEl || !rootEl.isConnected || rootEl.parentElement !== target.scrollContainer;
      if (!rootEl) {
        rootEl = doc.createElement('section');
        rootEl.id = COMPACT_ROOT_ID;
        rootEl.setAttribute('data-ag-compact-right-pane', 'true');
        rootEl.setAttribute('data-ag-ws-owned', 'true');
        rootEl.setAttribute('data-testid', 'ag-compact-right-pane');
        rootEl.setAttribute('aria-label', 'Context and quota compact view');
      }
      setAttrIfChanged(rootEl, 'data-card-layout', target.isCardLayout ? 'true' : 'false');
      syncRootLiteModeState();
      try {
        if (cachedHostBodyFont && rootEl.style?.setProperty) {
          if (String(rootEl.style.getPropertyValue?.('--ag-host-font-family') || '').trim() !== cachedHostBodyFont) {
            rootEl.style.setProperty('--ag-host-font-family', cachedHostBodyFont);
          }
        }
      } catch { }

      if (needsAttach) {
        removeDuplicateInstances(rootEl);
      }

      if (needsAttach) {
        if (mountedScrollEl && mountedScrollEl !== target.scrollContainer) {
          clearOverviewNativeSlots(mountedScrollEl);
        }
        target.scrollContainer.appendChild(rootEl);
        mountedScrollEl = target.scrollContainer;
        mountedOverviewEl = target.overviewPanel;
        try { setAttrIfChanged(mountedScrollEl, 'data-ag-compact-overview', 'true'); } catch { }
        syncOverviewNativeSlots(mountedScrollEl);
        attachScrollObserver(mountedScrollEl);
      } else {
        mountedScrollEl = target.scrollContainer;
        mountedOverviewEl = target.overviewPanel;
        try { setAttrIfChanged(mountedScrollEl, 'data-ag-compact-overview', 'true'); } catch { }
        ensureTailOrder();
      }

      stopRemountWatch();
      clearRemountBurstTimer();
      const existingTopbarEl = doc?.getElementById?.(COMPACT_TOPBAR_HOST_ID)
        || doc?.querySelector?.('[data-ag-compact-topbar="true"]')
        || null;
      if (existingTopbarEl) seenTopbarHostEl = existingTopbarEl;
      ensureGlobalListeners();
      return { mounted: true, overviewPanel: mountedOverviewEl, scrollContainer: mountedScrollEl, isCardLayout: target.isCardLayout };
    }

    function sourceLabelOf(source, copy) {
      if (source === 'host_db') return copy.detailSourceHostDb;
      if (source === 'reported') return copy.detailSourceReported;
      if (source === 'local_scan') return copy.detailSourceLocalScan;
      if (source === 'unaccounted') return copy.detailSourceUnaccounted;
      if (source === 'deferred') return copy.detailSourceDeferred;
      return copy.detailSourceEstimated;
    }

    function buildTopRenderSig(ctxModel) {
      const rSig = (ctxModel?.rows || []).map(r => `${r.key}:${r.tokens}:${r.count}:${r.children?.[0]?.source || ''}:${expandedKeys.has(r.key) ? 1 : 0}`).join('|');
      const dSig = (ctxModel?.deferredItems || []).map(d => `${d.key}:${d.tokens}`).join('|');
      const invSig = (ctxModel?.inventoryLists || []).map(it => `${it.key}:${it.count}:${expandedInvKeys.has(it.key) ? 1 : 0}:${expandedInvFullKeys.has(it.key) ? 1 : 0}`).join('|');
      const ac = ctxModel?.controls?.autoCompact || null;
      const acSig = ac ? `${ac.enabled ? 1 : 0}:${ac.threshold ?? ''}:${ac.busy ? 1 : 0}` : '';
      return [
        ctxModel?.lang,
        ctxModel?.theme,
        ctxModel?.usedTokens,
        ctxModel?.usedSource,
        ctxModel?.limitTokens,
        ctxModel?.forecast?.compactionLineTokens,
        ctxModel?.forecast?.compactionLineSource,
        ctxModel?.forecast?.estimatedTurnsLeft,
        ctxModel?.forecast?.isNearCompaction ? 1 : 0,
        ctxModel?.forecast?.isNearWindowHardCap ? 1 : 0,
        ctxModel?.cacheWarmth?.active ? `${ctxModel.cacheWarmth.state}:${ctxModel.cacheWarmth.mmss}:${ctxModel.cacheWarmth.warnRewarmPenalty ? 1 : 0}` : 'cw:0',
        rSig,
        dSig,
        invSig,
        acSig,
        contextCollapsed ? 1 : 0,
        acMenuOpen ? 1 : 0,
        acCustomEditing ? 1 : 0,
        kernelXrayExpanded ? 1 : 0,
        (() => {
          const cm = ctxModel?.cacheMetrics;
          if (!cm) return 'cm:0';
          return `cm:${cm.displayScope || 'none'}:${cm.turn?.hitPct ?? ''}:${cm.session?.hitPct ?? ''}`;
        })(),
        (() => {
          const kx = ctxModel?.kernelXray;
          if (!kx) return 'kx:0';
          return `kx:${kx.isRunning ? 1 : 0}:${kx.activeLayerCode || ''}:${Math.round((kx.elapsedMs || 0) / 100)}:${kx.atomicSteps?.length || 0}:${kx.contextCache?.cacheHitPct ?? ''}:${kx.safetyAudit?.totalSafetyMs || 0}`;
        })(),
        (() => {
          const vs = fileViewerCtrl.getState();
          if (!vs) return 'fv:0';
          return `fv:1:${vs.itemId}:${vs.status}:${vs.errorCode}:${vs.revealStatus}:${vs.data?.truncated ? 1 : 0}`;
        })()
      ].join('||');
    }

    function buildBottomRenderSig(ctxModel, qModel, paneWidth = 0) {
      const qSig = (qModel?.windows || []).map(w => [
        w.windowKey,
        w.label,
        w.poolTheme || 'gemini',
        w.pctText,
        w.tone,
        w.usageTier || 'unknown',
        w.barColor || '',
        w.forecast?.kind || 'none',
        w.forecast?.inlineText || '',
        w.forecast?.detailSummary || '',
        w.forecast?.depleteAtText || '',
        w.forecast?.resetAtText || '',
        w.forecast?.earlyByText || '',
        w.weeklyPacingText || '',
        w.resetText,
        w.autoSwitchText
      ].join(':')).join('|');
      const ctl = ctxModel?.controls || null;
      const ctlBottomSig = ctl ? [
        ctl.autoCompact?.enabled ? 1 : 0,
        ctl.autoCompact?.threshold ?? '',
        ctl.manualCompact?.busy ? 1 : 0,
        ctl.manualCompact?.available ? 1 : 0,
        ctl.manualCompact?.feedbackText || '',
        ctl.contextLength?.scope || '',
        ctl.contextLength?.targetLabel || '',
        ctl.contextLength?.activeMode || '',
        ctl.contextLength?.activeLimit ?? '',
        ctl.contextLength?.modelMaxTokens ?? '',
        ctl.contextLength?.summaryBadge || '',
        ctl.contextLength?.baseStatusBadge || '',
        ctl.contextLength?.baseStatusTone || '',
        ctl.contextLength?.needsRestart ? 1 : 0,
        ctl.contextLength?.canRestore ? 1 : 0,
        ctl.contextLength?.busy ? 1 : 0,
        ctl.contextLength?.feedbackText || '',
        ctl.contextLength?.feedbackTone || ''
      ].join(':') : '';
      return [
        ctxModel?.lang || qModel?.lang || '',
        ctxModel?.theme || '',
        ctxModel?.usedTokens,
        ctxModel?.limitTokens,
        ctxModel?.forecast?.distanceToCompactionTokens,
        ctxModel?.forecast?.windowRemainingTokens,
        ctxModel?.forecast?.isNearCompaction ? 1 : 0,
        qModel?.accountDisplay,
        qModel?.accountScopeKey || '',
        qModel?.poolKey || '',
        qModel?.poolTheme || 'gemini',
        qModel?.statusText,
        qModel?.statusTone,
        qModel?.refreshing ? 1 : 0,
        qModel?.cooldownRemainSec,
        qSig,
        ctlBottomSig,
        contextCollapsed ? 1 : 0,
        ctxLenExpanded ? 1 : 0,
        ctxLenDraft ? `${ctxLenDraft.mode}:${ctxLenDraft.limitTokens ?? ''}` : '',
        quotaCollapsed ? 1 : 0,
        paneWidth >= 320 ? 1 : 0
      ].join('||');
    }

    function isElementMarkedHidden(el) {
      let cur = el;
      let depth = 0;
      while (cur && depth < 10) {
        if (cur.hidden === true) return true;
        if (cur.style && (cur.style.display === 'none' || cur.style.visibility === 'hidden')) return true;
        if (typeof cur.getAttribute === 'function') {
          if (cur.getAttribute('aria-hidden') === 'true' || cur.getAttribute('data-ag-pane-hidden') === 'true') return true;
          if (cur.getAttribute('data-display-mode') === 'full') return true;
        }
        cur = cur.parentElement || null;
        depth += 1;
      }
      return false;
    }

    function buildSessionEquivSig(ctxModel, qModel) {
      const cid = String(ctxModel?.cascadeId || ctxModel?.sessionId || '').trim();
      const latestStep = ctxModel?.latestStep ?? ctxModel?.stepCount ?? '';
      const totalTokens = ctxModel?.totalTokens ?? ctxModel?.usedTokens ?? '';
      const updatedAt = ctxModel?.updatedAt ?? qModel?.updatedAt ?? '';
      return `${cid}|${latestStep}|${totalTokens}|${ctxModel?.limitTokens ?? ''}|${updatedAt}|${ctxModel?.lang || qModel?.lang || ''}|${ctxModel?.theme || ''}`;
    }

    function buildRenderSig(ctxModel, qModel, paneWidth = 0) {
      return `${buildTopRenderSig(ctxModel)}###${buildBottomRenderSig(ctxModel, qModel, paneWidth)}`;
    }

    function buildContentSig(ctxModel, qModel, paneWidth = 0) {
      const stripTheme = (seg) => {
        const parts = String(seg || '').split('||');
        if (parts.length > 1) parts[1] = '_';
        return parts.join('||');
      };
      return `${stripTheme(buildTopRenderSig(ctxModel))}###${stripTheme(buildBottomRenderSig(ctxModel, qModel, paneWidth))}`;
    }

    function resolveCompactPalKey(colorVal, fallbackKey) {
      if (fallbackKey && COMPACT_PALETTE.dark[fallbackKey]) {
        const needle = String(colorVal || '').trim().toLowerCase();
        if (!needle
          || needle === String(COMPACT_PALETTE.dark[fallbackKey]).toLowerCase()
          || needle === String(COMPACT_PALETTE.light[fallbackKey]).toLowerCase()) {
          return fallbackKey;
        }
      }
      const needle = String(colorVal || '').trim().toLowerCase();
      if (needle) {
        for (const [k, v] of Object.entries(COMPACT_PALETTE.dark)) {
          if (String(v).toLowerCase() === needle) return k;
        }
        for (const [k, v] of Object.entries(COMPACT_PALETTE.light)) {
          if (String(v).toLowerCase() === needle) return k;
        }
      }
      return (fallbackKey && COMPACT_PALETTE.dark[fallbackKey]) ? fallbackKey : '';
    }

    function setSyncing(active) {
      if (disposed || !rootEl) return false;
      if (active) {
        setAttrIfChanged(rootEl, 'data-theme-syncing', 'true');
      } else if (rootEl.hasAttribute?.('data-theme-syncing')) {
        try { rootEl.removeAttribute('data-theme-syncing'); } catch { }
      }
      return true;
    }

    function applyThemeInPlace(nextTheme) {
      if (disposed || !rootEl || rootEl.childElementCount === 0) return false;
      const theme = nextTheme === 'light' ? 'light' : 'dark';
      const pal = COMPACT_PALETTE[theme];
      setAttrIfChanged(rootEl, 'data-theme', theme);
      try { setAttrIfChanged(mountedScrollEl, 'data-ag-theme', theme); } catch { }
      if (typeof rootEl.querySelectorAll === 'function') {
        const palNodes = rootEl.querySelectorAll('[data-cp-pal-key]');
        for (let i = 0; i < palNodes.length; i++) {
          const n = palNodes[i];
          const pk = n.getAttribute?.('data-cp-pal-key') || '';
          const col = pal[pk];
          if (col && n.style) n.style.backgroundColor = col;
        }
        const qColorNodes = rootEl.querySelectorAll('[data-cp-q-color-dark]');
        for (let i = 0; i < qColorNodes.length; i++) {
          const n = qColorNodes[i];
          const col = n.getAttribute?.(theme === 'light' ? 'data-cp-q-color-light' : 'data-cp-q-color-dark') || '';
          const prop = n.getAttribute?.('data-cp-q-color-prop') || 'backgroundColor';
          if (col && n.style) n.style[prop] = col;
        }
      }
      if (lastContextModel && typeof lastContextModel === 'object') {
        lastContextModel = { ...lastContextModel, theme };
      }
      lastAppliedTheme = theme;
      if (lastContextModel && lastQuotaModel) {
        lastTopSig = buildTopRenderSig(lastContextModel);
        lastBottomSig = buildBottomRenderSig(lastContextModel, lastQuotaModel, lastMeasuredPaneWidth);
        lastRenderSig = `${lastTopSig}###${lastBottomSig}`;
        lastContentSig = buildContentSig(lastContextModel, lastQuotaModel, lastMeasuredPaneWidth);
      }
      themeInPlaceCount += 1;
      return true;
    }

    function render(ctxModel, qModel, renderOpts = {}) {
      if (disposed) return { mounted: false, rendered: false };
      activeDesired = true;
      lastContextModel = ctxModel;
      fileViewerCtrl.onSessionSync(ctxModel?.sessionId || '');

      let effectiveQModel = qModel;
      const acctNormKey = String(qModel?.accountScopeKey || qModel?.accountDisplay || (qModel ? '__active_default__' : '')).trim().toLowerCase();
      if (qModel && acctNormKey && !qModel.isUnauth && !qModel.accountMismatchWithView) {
        const hasValidWindow = Array.isArray(qModel.windows) && qModel.windows.some((w) => w && w.hasData && !w.noPermission);
        const allNoPerm = Array.isArray(qModel.windows) && qModel.windows.length > 0 && qModel.windows.every((w) => w && w.noPermission);
        const syncLower = String(qModel.syncState || '').trim().toLowerCase();
        const isTransientPending = Boolean(
          qModel.refreshing
          || syncLower === 'pending'
          || syncLower === 'pending_sync'
          || syncLower === 'syncing'
          || syncLower === 'loading'
        );
        if (hasValidWindow) {
          let mergedQModel = qModel;
          if (isTransientPending && lastValidQuotaModelByAccount.has(acctNormKey)) {
            const prevValid = lastValidQuotaModelByAccount.get(acctNormKey);
            const prevMap = new Map((prevValid?.windows || []).filter((pw) => pw && pw.hasData).map((pw) => [pw.windowKey, pw]));
            let preservedAny = false;
            const nextWindows = qModel.windows.map((w) => {
              if (w && !w.hasData && !w.noPermission && prevMap.has(w.windowKey)) {
                preservedAny = true;
                return prevMap.get(w.windowKey);
              }
              return w;
            });
            if (preservedAny) {
              mergedQModel = { ...qModel, windows: nextWindows };
            }
          }
          effectiveQModel = mergedQModel;
          lastValidQuotaModelByAccount.set(acctNormKey, mergedQModel);
          if (lastValidQuotaModelByAccount.size > 16) {
            const oldestKey = lastValidQuotaModelByAccount.keys().next().value;
            if (oldestKey !== undefined) lastValidQuotaModelByAccount.delete(oldestKey);
          }
        } else if (!allNoPerm && isTransientPending && lastValidQuotaModelByAccount.has(acctNormKey)) {
          const prevValid = lastValidQuotaModelByAccount.get(acctNormKey);
          effectiveQModel = {
            ...prevValid,
            refreshing: Boolean(qModel.refreshing),
            cooldownRemainSec: qModel.cooldownRemainSec ?? prevValid.cooldownRemainSec,
            usedFallbackSnapshot: true
          };
        }
      } else if (qModel && (qModel.isUnauth || qModel.accountMismatchWithView)) {
        if (acctNormKey) lastValidQuotaModelByAccount.delete(acctNormKey);
      }
      qModel = effectiveQModel;

      const nextAcctKey = String(qModel?.accountScopeKey || qModel?.accountDisplay || '').trim();
      if (nextAcctKey !== lastQuotaAccountKey) {
        lastQuotaWindowCycles.clear();
        lastQuotaAccountKey = nextAcctKey;
      }
      if (!qModel || qModel.isUnauth || qModel.isError || qModel.isStale) {
        lastQuotaWindowCycles.clear();
      } else if (Array.isArray(qModel.windows)) {
        for (const w of qModel.windows) {
          const cycleKey = `${qModel.poolKey || qModel.poolTheme || 'default'}::${w.windowKey}`;
          const prev = lastQuotaWindowCycles.get(cycleKey);
          const resetAdvanced = Boolean(prev?.resetAtMs && w.resetAtMs && (w.resetAtMs - prev.resetAtMs) > 60_000);
          const remRebounded = Boolean(prev && prev.remainingPct !== null && w.remainingPct !== null && (w.remainingPct - prev.remainingPct) >= 4);
          if (resetAdvanced || remRebounded) {
            lastQuotaWindowCycles.delete(cycleKey);
          }
          lastQuotaWindowCycles.set(cycleKey, {
            resetAtMs: w.resetAtMs || null,
            remainingPct: w.remainingPct !== undefined ? w.remainingPct : null
          });
        }
      }
      lastQuotaModel = qModel;
      const pageHiddenNow = isHiddenNow();

      if (!renderOpts.forceWhenHidden && (explicitHidden || pageHiddenNow)) {
        if (pageHiddenNow && !explicitHidden) {
          ensureGlobalListeners();
        }
        pendingData = {
          ctxModel,
          qModel,
          renderOpts: { ...renderOpts, force: false }
        };
        pendingHiddenSync = true;
        hiddenSkipCount += 1;
        if (rootEl) setAttrIfChanged(rootEl, 'data-page-hidden', 'true');
        clearCooldownTickTimer();
        clearCacheWarmthTickTimer();
        clearKernelXrayTickTimer();
        clearQuotaRefreshVisualTimers();
        disconnectLiteModeObserver();
        if (pageHiddenNow) remountWatchDeferred = true;
        clearRemountBurstTimer();
        stopRemountWatch();
        return {
          mounted: Boolean(rootEl && rootEl.isConnected),
          rendered: false,
          deferred: true,
          reason: explicitHidden ? 'pane_hidden' : 'doc_hidden'
        };
      }

      const mountRes = ensureRootMounted({
        skipAutoOpenOverview: Boolean(renderOpts.skipAutoOpenOverview),
        skipWatchStart: Boolean(renderOpts.skipWatchStart)
      });
      if (!mountRes.mounted || !rootEl) {
        pendingData = {
          ctxModel,
          qModel,
          renderOpts: { ...renderOpts, force: false }
        };
        pendingHiddenSync = true;
        hiddenSkipCount += 1;
        return { mounted: false, rendered: false, deferred: true, reason: mountRes.reason };
      }

      if (
        !renderOpts.forceWhenHidden
        && (isElementMarkedHidden(rootEl) || isElementMarkedHidden(mountedOverviewEl) || isElementMarkedHidden(mountedScrollEl))
      ) {
        pendingData = {
          ctxModel,
          qModel,
          renderOpts: { ...renderOpts, force: false }
        };
        pendingHiddenSync = true;
        hiddenSkipCount += 1;
        clearCooldownTickTimer();
        clearCacheWarmthTickTimer();
        clearKernelXrayTickTimer();
        return { mounted: true, rendered: false, deferred: true, reason: 'container_hidden' };
      }

      const lang = resolveLang(ctxModel?.lang || qModel?.lang || 'zh-CN');
      const copy = getCopy(lang);
      const theme = ctxModel?.theme === 'light' ? 'light' : 'dark';
      const pal = COMPACT_PALETTE[theme];
      syncRootLiteModeState();
      attachLiteModeObserver();

      const activeViewer = fileViewerCtrl.getState();
      if (activeViewer && !renderOpts.force && rootEl.childElementCount > 0) {
        const curViewerEl = rootEl.querySelector?.('[data-testid="ag-compact-file-viewer"]');
        if (curViewerEl && curViewerEl.getAttribute('data-cp-viewer-item-id') === activeViewer.itemId && rootEl.getAttribute('data-theme') === theme) {
          setAttrIfChanged(rootEl, 'data-page-hidden', pageHiddenNow ? 'true' : 'false');
          syncCooldownTickTimer(qModel);
          syncCacheWarmthTickTimer(ctxModel);
          return { mounted: true, rendered: false, skipped: true, reason: 'file_viewer_open' };
        }
      }

      const preTopSig = buildTopRenderSig(ctxModel);
      const preBottomSig = buildBottomRenderSig(ctxModel, qModel, lastMeasuredPaneWidth);
      const preSig = `${preTopSig}###${preBottomSig}`;
      const preEquivSig = buildSessionEquivSig(ctxModel, qModel);
      const preContentSig = buildContentSig(ctxModel, qModel, lastMeasuredPaneWidth);
      if (!renderOpts.force && preSig === lastRenderSig && preEquivSig === lastSessionEquivSig && rootEl.childElementCount > 0) {
        equivSkipCount += 1;
        pendingData = null;
        pendingHiddenSync = false;
        setAttrIfChanged(rootEl, 'data-theme', theme);
        try { setAttrIfChanged(mountedScrollEl, 'data-ag-theme', theme); } catch { }
        setAttrIfChanged(rootEl, 'data-session-id', ctxModel?.sessionId || '');
        setAttrIfChanged(rootEl, 'data-used-source', ctxModel?.usedSource || 'unavailable');
        setAttrIfChanged(rootEl, 'data-page-hidden', pageHiddenNow ? 'true' : 'false');
        if (!isNativeSlotsSnapshotUnchanged(mountedScrollEl)) {
          syncOverviewNativeSlots(mountedScrollEl);
        }
        syncCooldownTickTimer(qModel);
        syncCacheWarmthTickTimer(ctxModel);
        return { mounted: true, rendered: false, skipped: true, reason: 'equiv_signature' };
      }
      if (!renderOpts.force && !activeViewer && preContentSig === lastContentSig && rootEl.childElementCount > 0) {
        applyThemeInPlace(theme);
        setAttrIfChanged(rootEl, 'data-session-id', ctxModel?.sessionId || '');
        setAttrIfChanged(rootEl, 'data-used-source', ctxModel?.usedSource || 'unavailable');
        setAttrIfChanged(rootEl, 'data-page-hidden', pageHiddenNow ? 'true' : 'false');
        if (!isNativeSlotsSnapshotUnchanged(mountedScrollEl)) {
          syncOverviewNativeSlots(mountedScrollEl);
        }
        syncCooldownTickTimer(qModel);
        syncCacheWarmthTickTimer(ctxModel);
        return { mounted: true, rendered: false, skipped: true, themeInPlace: true };
      }

      if (activeViewer && rootEl) {
        const prevBody = rootEl.querySelector?.('[data-testid="ag-compact-file-viewer-body"]');
        if (prevBody) lastViewerBodyScrollTop = Number(prevBody.scrollTop || 0);
      }
      const prevMeasuredPaneWidth = lastMeasuredPaneWidth;
      let measuredPaneWidth = prevMeasuredPaneWidth;
      if (!pageHiddenNow && !paneResizeObserver && !hasResizeMeasuredWidth) {
        try {
          const scrollW = mountedScrollEl?.getBoundingClientRect?.().width || 0;
          const ovW = scrollW > 0 ? scrollW : (mountedOverviewEl?.getBoundingClientRect?.().width || 0);
          const curW = ovW > 0 ? ovW : (rootEl.getBoundingClientRect?.().width || 0);
          measuredPaneWidth = Number.isFinite(curW) && curW > 0 ? curW : 0;
          lastMeasuredPaneWidth = measuredPaneWidth;
        } catch { }
      }

      const topSig = preTopSig;
      const bottomSig = measuredPaneWidth === prevMeasuredPaneWidth
        ? preBottomSig
        : buildBottomRenderSig(ctxModel, qModel, measuredPaneWidth);
      const sig = `${topSig}###${bottomSig}`;
      const contentSig = measuredPaneWidth === prevMeasuredPaneWidth
        ? preContentSig
        : buildContentSig(ctxModel, qModel, measuredPaneWidth);

      setAttrIfChanged(rootEl, 'data-theme', theme);
      try { setAttrIfChanged(mountedScrollEl, 'data-ag-theme', theme); } catch { }
      setAttrIfChanged(rootEl, 'data-session-id', ctxModel?.sessionId || '');
      setAttrIfChanged(rootEl, 'data-used-source', ctxModel?.usedSource || 'unavailable');
      setAttrIfChanged(rootEl, 'data-page-hidden', pageHiddenNow ? 'true' : 'false');
      syncOverviewNativeSlots(mountedScrollEl);
      if (pageHiddenNow) {
        pendingHiddenSync = true;
      } else {
        try {
          setAttrIfChanged(rootEl, 'data-wide', measuredPaneWidth >= 420 ? 'true' : 'false');
        } catch { }
      }
      if (!renderOpts.force && rootEl.childElementCount > 0) {
        const activeEl = doc?.activeElement || null;
        const activeTag = String(activeEl?.tagName || '').toUpperCase();
        if (activeEl && (activeTag === 'INPUT' || activeTag === 'TEXTAREA') && typeof rootEl.contains === 'function' && rootEl.contains(activeEl)) {
          syncCooldownTickTimer(qModel);
          syncCacheWarmthTickTimer(ctxModel);
          return { mounted: true, rendered: false, skipped: true, reason: 'input_focused' };
        }
        if (activeEl && typeof rootEl.contains === 'function' && rootEl.contains(activeEl)) {
          const focusedItemId = activeEl.getAttribute?.('data-cp-item-id') || '';
          if (focusedItemId) {
            renderOpts = { ...renderOpts, _restoreFocusItemId: focusedItemId };
          }
        }
      }
      const existingPartTop = !activeViewer ? (rootEl.querySelector?.('[data-testid="ag-compact-part-top"]') || null) : null;
      const existingPartBottom = !activeViewer ? (rootEl.querySelector?.('[data-testid="ag-compact-part-bottom"]') || null) : null;
      const hasExistingViewer = Boolean(rootEl.querySelector?.('[data-testid="ag-compact-file-viewer"]'));
      const canIncrementalSwap = Boolean(
        !renderOpts.force
        && !activeViewer
        && !hasExistingViewer
        && existingPartTop
        && existingPartBottom
        && existingPartTop.parentElement === rootEl
        && existingPartBottom.parentElement === rootEl
      );
      const shouldBuildTop = Boolean(!canIncrementalSwap || topSig !== lastTopSig);
      const shouldBuildBottom = Boolean(!canIncrementalSwap || bottomSig !== lastBottomSig);

      lastTopSig = topSig;
      lastBottomSig = bottomSig;
      lastRenderSig = sig;
      lastSessionEquivSig = preEquivSig;
      lastContentSig = contentSig;
      lastAppliedTheme = theme;
      pendingData = null;
      pendingHiddenSync = false;
      domRebuildCount += 1;

      const mk = (tag, cls, txt) => {
        const el = doc.createElement(tag);
        if (cls) el.className = cls;
        if (txt !== undefined && txt !== null) el.textContent = String(txt);
        return el;
      };

      const canPatchExistingBottomInPlace = Boolean(
        !activeViewer
        && !hasExistingViewer
        && existingPartBottom
        && existingPartBottom.parentElement === rootEl
      );
      const frag = (shouldBuildTop && shouldBuildBottom && !canPatchExistingBottomInPlace) ? doc.createDocumentFragment() : null;
      const partTop = shouldBuildTop ? mk('div', 'ag-cp-part-top') : null;
      if (partTop) partTop.setAttribute('data-testid', 'ag-compact-part-top');
      const partBottom = (shouldBuildBottom && !canPatchExistingBottomInPlace) ? mk('div', 'ag-cp-part-bottom') : existingPartBottom;
      if (partBottom && !canPatchExistingBottomInPlace) partBottom.setAttribute('data-testid', 'ag-compact-part-bottom');
      const fc = ctxModel.forecast;
      const ctl = ctxModel?.controls || null;

      if (shouldBuildTop) {

      const kxApi = resolveKernelXrayApi();
      const kxSnap = ctxModel?.kernelXray || null;
      if (kxApi && kxSnap && (kxSnap.hasAnyData || kxSnap.isRunning)) {
        const buildKxDrawerEl = (snap) => {
          const drawer = mk('div', 'ag-cp-kx-drawer');
          drawer.setAttribute('data-testid', 'ag-compact-kernel-xray-drawer');

          const barHdr = mk('div', 'ag-cp-kx-bars-hdr');
          barHdr.appendChild(mk('span', '', kxApi.kxT(lang, 'kernelXray.barTitle')));
          const totLabel = snap.bottleneckLayerCode
            ? `${kxApi.formatDurCompact(snap.totalLayerMs)} · ${kxApi.kxT(lang, 'kernelXray.bottleneck')} ${snap.bottleneckLayerCode}`
            : kxApi.formatDurCompact(snap.totalLayerMs);
          barHdr.appendChild(mk('span', '', totLabel));
          drawer.appendChild(barHdr);

          const bars = mk('div', 'ag-cp-kx-bars');
          bars.setAttribute('data-testid', 'ag-compact-kernel-xray-bars');
          for (const ly of snap.layers || []) {
            if (!(ly.sharePct > 0)) continue;
            const seg = mk('span', 'ag-cp-kx-seg');
            seg.style.width = `${Math.max(2, ly.sharePct).toFixed(1)}%`;
            seg.style.backgroundColor = ly.color;
            seg.setAttribute('data-kx-layer-seg', ly.code);
            seg.title = `${ly.code} ${ly.name}: ${kxApi.formatDurCompact(ly.durationMs)} (${ly.sharePct}%)`;
            bars.appendChild(seg);
          }
          drawer.appendChild(bars);

          const layersBox = mk('div', 'ag-cp-kx-layers');
          for (const ly of snap.layers || []) {
            const isAct = snap.activeLayerId === ly.id;
            const rowEl = mk('div', `ag-cp-kx-layer-row${isAct ? ' is-active' : ''}`);
            rowEl.setAttribute('data-kx-layer-row', ly.code);
            const sw = mk('span', 'ag-cp-kx-layer-sw');
            sw.style.backgroundColor = ly.color;
            rowEl.appendChild(sw);
            rowEl.appendChild(mk('span', 'ag-cp-kx-layer-code', ly.code));
            const hl = mk('span', 'ag-cp-kx-layer-hl', ly.headline);
            hl.title = `${ly.name} · ${ly.detailLine}`;
            rowEl.appendChild(hl);
            rowEl.appendChild(mk('span', 'ag-cp-kx-layer-dur', kxApi.formatDurCompact(ly.durationMs)));
            layersBox.appendChild(rowEl);
          }
          drawer.appendChild(layersBox);

          if (snap.safetyAudit && (snap.safetyAudit.localAllowlistCount > 0 || snap.safetyAudit.cloudReviewCount > 0)) {
            const sa = snap.safetyAudit;
            const strip = mk('div', 'ag-cp-kx-safety-strip');
            strip.appendChild(mk('span', '', `${kxApi.kxT(lang, 'kernelXray.safetyBadgeLocal')} ${sa.localAllowlistCount} (${kxApi.formatDurCompact(sa.localAllowlistMs)})`));
            const cloudEl = mk('span', 'ag-cp-kx-safety-cloud', `${kxApi.kxT(lang, 'kernelXray.safetyBadgeCloud')} ${sa.cloudReviewCount} (${kxApi.formatDurCompact(sa.cloudReviewMs)})`);
            strip.appendChild(cloudEl);
            drawer.appendChild(strip);
          }

          const steps = Array.isArray(snap.atomicSteps) ? snap.atomicSteps : [];
          if (steps.length > 0) {
            drawer.appendChild(mk('div', 'ag-cp-kx-steps-hdr', kxApi.kxT(lang, 'kernelXray.compactStepsHeader', { n: steps.length })));
            const stepsBox = mk('div', 'ag-cp-kx-steps');
            stepsBox.setAttribute('data-testid', 'ag-compact-kernel-xray-steps');
            for (const st of steps.slice(-6)) {
              const sRow = mk('div', 'ag-cp-kx-step-row');
              sRow.setAttribute('data-kx-step-id', st.id);
              const isCloud = st.safetyGate === 'cloud_review';
              const gateTag = mk(
                'span',
                `ag-cp-kx-step-gate${isCloud ? ' is-cloud' : ''}`,
                isCloud ? kxApi.kxT(lang, 'kernelXray.safetyBadgeCloud') : kxApi.kxT(lang, 'kernelXray.safetyBadgeLocal')
              );
              sRow.appendChild(gateTag);
              sRow.appendChild(mk('span', 'ag-cp-kx-step-tool', st.toolName));
              const tgt = mk('span', 'ag-cp-kx-step-target', st.target);
              tgt.title = st.target;
              sRow.appendChild(tgt);
              sRow.appendChild(mk('span', 'ag-cp-kx-step-dur', kxApi.formatDurCompact(st.durationMs || st.safetyMs)));
              stepsBox.appendChild(sRow);
            }
            drawer.appendChild(stepsBox);
          }

          return drawer;
        };

        const kxWrap = mk('div', 'ag-cp-kx-wrap');
        kxWrap.setAttribute('data-testid', 'ag-compact-kernel-xray');
        kxWrap.setAttribute('data-kx-running', kxSnap.isRunning ? 'true' : 'false');
        kxWrap.setAttribute('data-kx-expanded', kernelXrayExpanded ? 'true' : 'false');

        const kxBtn = mk('button', 'ag-cp-kx-bar');
        kxBtn.type = 'button';
        kxBtn.setAttribute('data-testid', 'ag-compact-kernel-xray-toggle');
        kxBtn.setAttribute('aria-expanded', kernelXrayExpanded ? 'true' : 'false');
        kxBtn.setAttribute('aria-label', kxApi.kxT(lang, 'kernelXray.expandAria'));

        const dot = mk('span', `ag-cp-kx-dot${kxSnap.isRunning ? ' is-running' : ''}`);
        const activeLy = (kxSnap.layers || []).find((l) => l.id === kxSnap.activeLayerId) || null;
        if (kxSnap.isRunning && activeLy?.color) {
          dot.style.backgroundColor = activeLy.color;
        }
        kxBtn.appendChild(dot);

        const badgeText = kxSnap.isRunning ? (kxSnap.activeLayerCode || 'L2') : 'L1-L7';
        const badgeEl = mk('span', 'ag-cp-kx-badge', badgeText);
        if (kxSnap.isRunning && activeLy?.color) {
          badgeEl.style.color = activeLy.color;
        }
        kxBtn.appendChild(badgeEl);

        const topbarKxSummary = formatCompactTopbarKernelSummary(kxSnap, ctxModel?.cacheMetrics || null, lang);
        const sumText = topbarKxSummary.text;
        const sumEl = mk('span', 'ag-cp-kx-summary', sumText);
        sumEl.title = topbarKxSummary.tooltip || sumText;
        if (ctxModel?.cacheMetrics) {
          kxWrap.setAttribute('data-cache-scope', ctxModel.cacheMetrics.displayScope || 'none');
          if (ctxModel.cacheMetrics.turn?.hitPct !== null && ctxModel.cacheMetrics.turn?.hitPct !== undefined) {
            kxWrap.setAttribute('data-cache-turn-pct', String(ctxModel.cacheMetrics.turn.hitPct));
          }
          if (ctxModel.cacheMetrics.session?.hitPct !== null && ctxModel.cacheMetrics.session?.hitPct !== undefined) {
            kxWrap.setAttribute('data-cache-session-pct', String(ctxModel.cacheMetrics.session.hitPct));
          }
        }
        kxBtn.appendChild(sumEl);

        if (kxSnap.isRunning) {
          const timerEl = mk('span', 'ag-cp-kx-timer', kxApi.formatDurCompact(kxSnap.elapsedMs));
          timerEl.setAttribute('data-testid', 'ag-compact-kernel-xray-timer');
          kxBtn.appendChild(timerEl);
        }
        kxBtn.appendChild(mk('span', 'ag-cp-kx-caret', '▾'));

        kxBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          kernelXrayExpanded = !kernelXrayExpanded;
          kxWrap.setAttribute('data-kx-expanded', kernelXrayExpanded ? 'true' : 'false');
          kxBtn.setAttribute('aria-expanded', kernelXrayExpanded ? 'true' : 'false');
          const curDrawer = kxWrap.querySelector?.('[data-testid="ag-compact-kernel-xray-drawer"]');
          if (kernelXrayExpanded) {
            if (!curDrawer) kxWrap.appendChild(buildKxDrawerEl(kxSnap));
          } else if (curDrawer) {
            curDrawer.remove();
          }
          lastTopSig = buildTopRenderSig(lastContextModel);
          lastRenderSig = `${lastTopSig}###${lastBottomSig}`;
        });

        kxWrap.appendChild(kxBtn);
        if (kernelXrayExpanded) {
          kxWrap.appendChild(buildKxDrawerEl(kxSnap));
        }
        partTop.appendChild(kxWrap);
      }

      const hdr = mk('div', 'ag-cp-hdr');
      const ctxToggleBtn = mk('button', 'ag-cp-mode-btn');
      ctxToggleBtn.type = 'button';
      ctxToggleBtn.setAttribute('data-testid', 'ag-compact-context-toggle');
      ctxToggleBtn.setAttribute('aria-expanded', contextCollapsed ? 'false' : 'true');
      ctxToggleBtn.appendChild(mk('span', '', copy.sectionContext));
      ctxToggleBtn.appendChild(mk('span', 'ag-cp-caret', contextCollapsed ? '▸' : '▾'));
      ctxToggleBtn.addEventListener('click', () => {
        contextCollapsed = !contextCollapsed;
        if (contextCollapsed) {
          acMenuOpen = false;
          acCustomEditing = false;
          acCustomComposing = false;
        }
        render(lastContextModel, lastQuotaModel, { force: true });
      });
      hdr.appendChild(ctxToggleBtn);

      const hdrRight = mk('div', 'ag-cp-hdr-right');
      if (contextCollapsed) {
        const shortPct = ctxModel.usedPct !== null
          ? formatPctDisplay(ctxModel.usedPct, { lang, usedTokens: ctxModel.usedTokens, limitTokens: ctxModel.limitTokens })
          : copy.unknown;
        hdrRight.appendChild(mk('span', 'ag-cp-collapsed-pct', shortPct));
      }
      if (ctxModel.cacheWarmth?.active) {
        const cw = ctxModel.cacheWarmth;
        const cwChip = mk(
          'span',
          `ag-cp-chip ag-cp-cache-chip is-${cw.state}${cw.warnRewarmPenalty ? ' is-rewarm-warn' : ''}`,
          cw.text
        );
        cwChip.setAttribute('data-testid', 'ag-compact-cache-warmth');
        cwChip.setAttribute('data-cache-state', cw.state);
        cwChip.title = cw.tooltip;
        hdrRight.appendChild(cwChip);
      }
      const chipCls = ctxModel.usedSource === 'reported' ? 'ag-cp-chip is-reported' : 'ag-cp-chip';
      const chipTxt = ctxModel.usedSource === 'reported'
        ? copy.chipReported
        : (ctxModel.usedSource === 'estimated' ? copy.chipEstimated : copy.chipUnknown);
      const chipTip = ctxModel.usedSource === 'reported'
        ? copy.chipReportedTip
        : (ctxModel.usedSource === 'estimated' ? copy.chipEstimatedTip : copy.chipUnknownTip);
      const chip = mk('span', chipCls, chipTxt);
      chip.setAttribute('data-testid', 'ag-compact-source-chip');
      chip.title = chipTip;
      hdrRight.appendChild(chip);
      const exportBtn = mk('button', 'ag-cp-export');
      exportBtn.type = 'button';
      exportBtn.title = opts.translate?.('usageBilling.export') || 'Markdown / HTML / PDF';
      exportBtn.setAttribute('aria-label', exportBtn.title);
      exportBtn.style.cssText = 'display:grid;place-items:center;width:28px;height:28px;border:0;border-radius:7px;background:transparent;color:inherit;cursor:pointer';
      exportBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3m-5 5 5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
      exportBtn.addEventListener('click', e => {
        e.stopPropagation();
        if (opts.onExportSession) opts.onExportSession();
        else doc.getElementById?.('btn-export-session')?.click();
      });
      hdrRight.appendChild(exportBtn);
      hdr.appendChild(hdrRight);
      partTop.appendChild(hdr);

      const ctxBody = mk('div', 'ag-cp-ctx-body');
      ctxBody.setAttribute('data-testid', 'ag-compact-context-body');
      ctxBody.hidden = contextCollapsed;

      if (activeViewer) {
        const viewerNode = renderContextFileViewerDom(doc, activeViewer, copy, lang, {
          onBack: closeContextFileViewer,
          onOpen: typeof opts.openContextItem === 'function' ? () => { void fileViewerCtrl.openCurrent(); } : undefined,
          onReveal: () => { void fileViewerCtrl.revealCurrent(); }
        });
        ctxBody.appendChild(viewerNode);
        partTop.appendChild(ctxBody);
        const viewerFrag = frag || doc.createDocumentFragment();
        viewerFrag.appendChild(partTop);
        if (typeof rootEl.replaceChildren === 'function') {
          rootEl.replaceChildren(viewerFrag);
        } else {
          rootEl.innerHTML = '';
          rootEl.appendChild(viewerFrag);
        }
        const nextBody = rootEl.querySelector?.('[data-testid="ag-compact-file-viewer-body"]');
        if (nextBody && lastViewerBodyScrollTop > 0) {
          nextBody.scrollTop = lastViewerBodyScrollTop;
        }
        if (activeViewer.itemId && lastAutoFocusedViewerItemId !== activeViewer.itemId) {
          lastAutoFocusedViewerItemId = activeViewer.itemId;
          const nextBackBtn = rootEl.querySelector?.('[data-testid="ag-compact-file-viewer-back"]');
          if (nextBackBtn && typeof nextBackBtn.focus === 'function') {
            try { nextBackBtn.focus({ preventScroll: true }); } catch { }
          }
        }
        syncCooldownTickTimer(qModel);
        return { mounted: true, rendered: true, overviewPanel: mountedOverviewEl, scrollContainer: mountedScrollEl };
      }

      if (!contextCollapsed) {
      const bs = ctxModel.ballastSummary;
      const usageToneCls = fc.isNearWindowHardCap ? ' is-bad' : (fc.isNearCompaction ? ' is-warn' : '');
      const usageRow = mk('div', `ag-cp-usage${usageToneCls}`);
      if (bs?.active && bs.tooltip) {
        usageRow.title = bs.tooltip;
      }
      const pctText = ctxModel.usedPct !== null
        ? `${copy.usedPrefix} ${formatPctDisplay(ctxModel.usedPct, { lang, usedTokens: ctxModel.usedTokens, limitTokens: ctxModel.limitTokens })}`
        : `${copy.usedPrefix} ${copy.unknown}`;
      const usedStr = formatTokensDisplay(ctxModel.usedTokens, lang);
      const limitStr = formatTokensDisplay(ctxModel.limitTokens, lang);
      const usageLeft = mk('span', 'ag-cp-usage-left');
      const pctNode = mk('span', 'ag-cp-usage-pct', pctText);
      pctNode.setAttribute('data-testid', 'ag-compact-used-pct');
      usageLeft.appendChild(pctNode);
      if (bs?.heavyWarn && bs.heavyBadgeText) {
        const bBadge = mk('span', 'ag-cp-chip ag-cp-amber-chip', bs.heavyBadgeText);
        bBadge.setAttribute('data-testid', 'ag-compact-ballast-badge');
        bBadge.title = bs.tooltip;
        usageLeft.appendChild(bBadge);
      }
      const ratioNode = mk('span', 'ag-cp-usage-ratio', `${usedStr} / ${limitStr}`);
      ratioNode.setAttribute('data-testid', 'ag-compact-used-ratio');
      usageRow.appendChild(usageLeft);
      usageRow.appendChild(ratioNode);
      ctxBody.appendChild(usageRow);

      const rowDomByKey = new Map();
      const buildRowDetailEl = (row) => {
        const det = mk('div', 'ag-cp-detail');
        det.setAttribute('data-testid', `ag-compact-detail-${row.key}`);
        const metaLine = mk('div', 'ag-cp-detail-meta');
        const metaParts = [];
        if (row.count > 0) metaParts.push(fmtTpl(copy.detailItemsCount, { n: row.count }));
        if (ctxModel.denomTokens) {
          const dTpl = ctxModel.denomKind === 'window' ? copy.detailDenomWindow : copy.detailDenomUsed;
          metaParts.push(fmtTpl(dTpl, { val: formatTokensDisplay(ctxModel.denomTokens, lang) }));
        }
        metaParts.push(sourceLabelOf(row.source, copy));
        const hasLocalScanChildren = Array.isArray(row.children) && row.children.some(ch => ch?.source === 'local_scan');
        if (hasLocalScanChildren && row.source !== 'local_scan') {
          metaParts.push(sourceLabelOf('local_scan', copy));
        }
        if (row.isScaledFromEstimate && row.rawTokens !== row.tokens) {
          metaParts.push(fmtTpl(copy.detailRawEstimateHint, { val: formatTokensDisplay(row.rawTokens, lang) }));
        }
        metaLine.textContent = metaParts.join(' · ');
        det.appendChild(metaLine);

        if (row.children && row.children.length > 0) {
          for (const ch of row.children) {
            const sub = mk('div', 'ag-cp-subrow');
            if (ch.source) sub.setAttribute('data-cp-item-source', ch.source);
            const csw = mk('span', 'ag-cp-subrow-sw');
            csw.style.backgroundColor = ch.color;
            const cPalKey = resolveCompactPalKey(ch.color, ch.palKey || row.key);
            if (cPalKey) csw.setAttribute('data-cp-pal-key', cPalKey);
            sub.appendChild(csw);
            const lblWrap = mk('span', 'ag-cp-subrow-label');
            const lblText = ch.count > 0 ? `${ch.label} (${ch.count})` : ch.label;
            lblWrap.appendChild(doc.createTextNode(lblText));
            const localScanTag = ch.source === 'local_scan' ? sourceLabelOf('local_scan', copy) : '';
            const metaText = [ch.meta || '', localScanTag].filter(Boolean).join(' · ');
            if (metaText) lblWrap.appendChild(mk('span', 'ag-cp-subrow-meta', metaText));
            lblWrap.title = metaText ? `${lblText} · ${metaText}` : lblText;
            sub.appendChild(lblWrap);
            sub.appendChild(mk('span', 'ag-cp-num', formatTokensDisplay(ch.displayTokens, lang)));
            sub.appendChild(mk('span', 'ag-cp-pct', formatPctDisplay(ch.pctOfDenom, { lang, dashWhenMissing: true })));
            bindClickableContextItem(sub, ch, copy, openContextFileItem);
            det.appendChild(sub);
          }
        }
        return det;
      };

      const findDirectDetailEl = (liEl) => {
        if (!liEl) return null;
        for (const ch of Array.from(liEl.children || [])) {
          if (ch?.classList?.contains?.('ag-cp-detail')) return ch;
        }
        return null;
      };

      const toggleRowPinAndExpandInPlace = (rowKey) => {
        const entry = rowDomByKey.get(rowKey);
        if (!entry) return;
        const { row, li, rEl } = entry;
        const isUnpinning = pinnedKey === row.key && expandedKeys.has(row.key);
        if (isUnpinning) {
          pinnedKey = null;
          expandedKeys.delete(row.key);
          rEl.setAttribute('aria-expanded', 'false');
          const existingDet = findDirectDetailEl(li);
          if (existingDet) existingDet.remove();
          applyHighlightKey(null);
        } else {
          pinnedKey = row.key;
          expandedKeys.add(row.key);
          rEl.setAttribute('aria-expanded', 'true');
          if (!findDirectDetailEl(li)) {
            li.appendChild(buildRowDetailEl(row));
          }
          applyHighlightKey(pinnedKey);
        }
        lastTopSig = buildTopRenderSig(lastContextModel);
        lastRenderSig = `${lastTopSig}###${lastBottomSig}`;
      };

      const barWrap = mk('div', 'ag-cp-bar-wrap');
      barWrap.setAttribute('data-testid', 'ag-compact-bar-wrap');
      const barTips = [
        bs?.active ? bs.tooltip : '',
        ctxModel.cacheWarmth?.active ? ctxModel.cacheWarmth.tooltip : ''
      ].filter(Boolean);
      if (barTips.length > 0) {
        barWrap.title = barTips.join('\n');
      }
      const bar = mk('div', 'ag-cp-bar');
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', `${pctText} ${usedStr} / ${limitStr}`);
      for (const row of ctxModel.rows) {
        if (!(row.barWidthPct > 0)) continue;
        const seg = mk('span', 'ag-cp-seg');
        seg.style.width = `${Math.max(0.4, row.barWidthPct).toFixed(2)}%`;
        seg.style.backgroundColor = row.color;
        seg.setAttribute('data-cp-seg-key', row.key);
        if (COMPACT_PALETTE.dark[row.key]) seg.setAttribute('data-cp-pal-key', row.key);
        seg.title = `${row.label}: ${formatTokensDisplay(row.tokens, lang)} (${formatPctDisplay(row.pctOfDenom, { lang })})`;
        seg.addEventListener('mouseenter', () => applyHighlightKey(row.key));
        seg.addEventListener('mouseleave', () => applyHighlightKey(pinnedKey));
        seg.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          toggleRowPinAndExpandInPlace(row.key);
        });
        bar.appendChild(seg);
      }
      barWrap.appendChild(bar);

      if (fc.hasCompactionLine && fc.compactionLinePctOfWindow !== null) {
        const cline = mk('div', 'ag-cp-cline');
        cline.setAttribute('data-testid', 'ag-compact-compaction-line');
        cline.style.left = `${Math.min(99, Math.max(1, fc.compactionLinePctOfWindow)).toFixed(1)}%`;
        barWrap.appendChild(cline);
      }
      ctxBody.appendChild(barWrap);

      const clineRow = mk('div', `ag-cp-cline-row${fc.hasCompactionLine ? ' is-learned' : ''}`);
      clineRow.setAttribute('data-testid', 'ag-compact-compaction-caption');
      if (fc.hasCompactionLine) {
        const lineValStr = formatTokensDisplay(fc.compactionLineTokens, lang);
        const tpl = fc.compactionLineSource === 'host' ? copy.compactionLineHost : copy.compactionLineObs;
        clineRow.appendChild(mk('span', '', `▲ ${fmtTpl(tpl, { val: lineValStr })}`));
      } else {
        clineRow.appendChild(mk('span', '', copy.compactionLineUnlearned));
        clineRow.appendChild(mk('span', '', limitStr));
      }
      ctxBody.appendChild(clineRow);

      if (ctl && ctl.autoCompact) {
        const makeSvgIcon = (pathD, size, strokeW, fallbackText) => {
          if (typeof doc.createElementNS !== 'function') return doc.createTextNode(fallbackText);
          const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('width', String(size));
          svg.setAttribute('height', String(size));
          svg.setAttribute('viewBox', '0 0 16 16');
          svg.setAttribute('fill', 'none');
          svg.setAttribute('aria-hidden', 'true');
          const p = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
          p.setAttribute('d', pathD);
          p.setAttribute('stroke', 'currentColor');
          p.setAttribute('stroke-width', String(strokeW));
          p.setAttribute('stroke-linecap', 'round');
          p.setAttribute('stroke-linejoin', 'round');
          svg.appendChild(p);
          return svg;
        };

        const acBox = mk('div', 'ag-cp-ac-box');
        const acRow = mk('div', 'ag-cp-ac-row');
        const acCfg = ctl.autoCompact;
        const acEnabled = Boolean(acCfg.enabled);
        const acTh = Number.isFinite(Number(acCfg.threshold)) ? Math.round(Number(acCfg.threshold)) : 85;
        const acPresets = buildAutoCompactPresets(ctxModel.limitTokens, ctxModel.usedTokens, lang);
        const matchedPreset = acEnabled ? acPresets.find((p) => p.pct === acTh) : null;
        const activeTokenLabel = matchedPreset
          ? matchedPreset.label
          : (ctxModel.limitTokens ? formatAutoCompactThresholdTokens(Math.round((ctxModel.limitTokens * acTh) / 100), lang) : `${acTh}%`);

        acRow.appendChild(mk('span', 'ag-cp-ac-title', copy.autoCompactLabel));

        const acBtn = mk('button', `ag-cp-ac-trigger${acEnabled ? ' is-active' : ''}`);
        acBtn.type = 'button';
        acBtn.setAttribute('data-testid', 'ag-compact-autocompact-trigger');
        acBtn.setAttribute('aria-haspopup', 'listbox');
        acBtn.setAttribute('aria-expanded', acMenuOpen ? 'true' : 'false');
        acBtn.disabled = Boolean(acCfg.busy);
        acBtn.title = acEnabled ? `${activeTokenLabel} (${acTh}%)` : copy.autoCompactAuto;
        acBtn.appendChild(mk('span', '', acEnabled ? activeTokenLabel : copy.autoCompactAuto));
        const chevWrap = mk('span', 'ag-cp-ac-chevron');
        chevWrap.appendChild(makeSvgIcon('M4 6L8 10L12 6', 13, 1.5, '⌄'));
        acBtn.appendChild(chevWrap);
        acRow.appendChild(acBtn);
        acBox.appendChild(acRow);

        const hintText = acEnabled
          ? fmtTpl(copy.autoCompactHintOn, { val: activeTokenLabel, pct: acTh })
          : copy.autoCompactHintOff;
        acBox.appendChild(mk('div', 'ag-cp-ac-hint', hintText));

        const acMenu = mk('div', 'ag-cp-ac-menu');
        acMenu.setAttribute('role', 'listbox');
        acMenu.setAttribute('data-testid', 'ag-compact-autocompact-menu');
        acMenu.hidden = !acMenuOpen;

        const appendAcOption = ({ testId, label, selected, willCompactNow, title, onClick }) => {
          const optBtn = mk(
            'button',
            `ag-cp-ac-opt${selected ? ' is-selected' : ''}${willCompactNow ? ' is-immediate' : ''}`
          );
          optBtn.type = 'button';
          optBtn.setAttribute('role', 'option');
          optBtn.setAttribute('aria-selected', selected ? 'true' : 'false');
          optBtn.setAttribute('data-testid', testId);
          if (title) optBtn.title = title;
          const mainSpan = mk('span', 'ag-cp-ac-opt-main');
          mainSpan.appendChild(mk('span', 'ag-cp-ac-opt-label', label));
          if (willCompactNow) {
            mainSpan.appendChild(mk('span', 'ag-cp-ac-opt-tag', copy.autoCompactImmediateTag));
          }
          optBtn.appendChild(mainSpan);
          if (selected) {
            const chk = mk('span', 'ag-cp-ac-check');
            chk.appendChild(makeSvgIcon('M3.2 8.4L6.4 11.6L12.8 4.4', 15, 1.8, '✓'));
            optBtn.appendChild(chk);
          }
          optBtn.addEventListener('click', onClick);
          acMenu.appendChild(optBtn);
        };

        appendAcOption({
          testId: 'ag-compact-autocompact-off',
          label: copy.autoCompactAuto,
          selected: !acEnabled,
          willCompactNow: false,
          onClick: () => {
            acMenuOpen = false;
            try { opts.onSaveAutoCompact?.({ enabled: false, threshold: acTh, triggerImmediately: false }); } catch { }
            render(lastContextModel, lastQuotaModel, { force: true });
          }
        });

        for (const preset of acPresets) {
          appendAcOption({
            testId: `ag-compact-autocompact-${preset.pct}`,
            label: preset.label,
            selected: acEnabled && acTh === preset.pct,
            willCompactNow: preset.willCompactNow,
            title: preset.tokens ? `${preset.label} (${preset.pct}%)` : `${preset.pct}%`,
            onClick: () => {
              acMenuOpen = false;
              try {
                opts.onSaveAutoCompact?.({
                  enabled: true,
                  threshold: preset.pct,
                  triggerImmediately: Boolean(preset.willCompactNow)
                });
              } catch { }
              render(lastContextModel, lastQuotaModel, { force: true });
            }
          });
        }

        if (acEnabled && !matchedPreset) {
          const customImmediate = Boolean(ctxModel.usedPct !== null && ctxModel.usedPct >= acTh);
          appendAcOption({
            testId: `ag-compact-autocompact-custom-${acTh}`,
            label: activeTokenLabel,
            selected: true,
            willCompactNow: customImmediate,
            title: `${activeTokenLabel} (${acTh}%)`,
            onClick: () => {
              acMenuOpen = false;
              acCustomEditing = false;
              render(lastContextModel, lastQuotaModel, { force: true });
            }
          });
        }

        acMenu.appendChild(mk('div', 'ag-cp-ac-divider'));
        if (!acCustomEditing) {
          const customOpenBtn = mk('button', 'ag-cp-ac-opt ag-cp-ac-custom-trigger');
          customOpenBtn.type = 'button';
          customOpenBtn.setAttribute('data-testid', 'ag-compact-autocompact-custom-open');
          const cm = mk('span', 'ag-cp-ac-opt-main');
          cm.appendChild(mk('span', 'ag-cp-ac-opt-label', copy.autoCompactCustomLabel));
          customOpenBtn.appendChild(cm);
          customOpenBtn.appendChild(mk('span', 'ag-cp-ac-opt-tag', copy.autoCompactCustomRangeHint));
          customOpenBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            acCustomEditing = true;
            render(lastContextModel, lastQuotaModel, { force: true });
            try {
              const inp = rootEl?.querySelector?.('[data-testid="ag-compact-autocompact-input"]');
              inp?.focus?.();
              inp?.select?.();
            } catch { }
          });
          acMenu.appendChild(customOpenBtn);
        } else {
          const customBox = mk('div', 'ag-cp-ac-custom-box');
          customBox.setAttribute('data-testid', 'ag-compact-autocompact-custom-box');
          const customRow = mk('div', 'ag-cp-ac-custom-row');
          const acInp = mk('input', 'ag-cp-ac-custom-input');
          acInp.type = 'text';
          acInp.placeholder = copy.autoCompactCustomPlaceholder;
          acInp.value = acEnabled ? `${acTh}%` : '';
          acInp.setAttribute('data-testid', 'ag-compact-autocompact-input');
          const acOkBtn = mk('button', 'ag-cp-ac-custom-ok', copy.autoCompactApply);
          acOkBtn.type = 'button';
          acOkBtn.setAttribute('data-testid', 'ag-compact-autocompact-apply');
          const customHint = mk('div', 'ag-cp-ac-custom-hint', copy.autoCompactCustomRangeHint);
          customHint.setAttribute('data-testid', 'ag-compact-autocompact-custom-hint');

          const syncCustomPreview = () => {
            const raw = String(acInp.value || '').trim();
            if (!raw) {
              acOkBtn.disabled = true;
              customHint.className = 'ag-cp-ac-custom-hint';
              customHint.textContent = copy.autoCompactCustomRangeHint;
              return null;
            }
            const parsed = parseAutoCompactCustomInput(raw, ctxModel.limitTokens);
            if (!parsed.ok) {
              acOkBtn.disabled = true;
              customHint.className = 'ag-cp-ac-custom-hint is-error';
              customHint.textContent = copy.autoCompactCustomInvalid;
              return null;
            }
            acOkBtn.disabled = false;
            const willNow = Boolean(ctxModel.usedPct !== null && ctxModel.usedPct >= parsed.pct);
            const tokStr = parsed.tokens ? formatAutoCompactThresholdTokens(parsed.tokens, lang) : `${parsed.pct}%`;
            const basePreview = parsed.tokens
              ? fmtTpl(copy.autoCompactCustomPreview, { val: tokStr, pct: parsed.pct })
              : `${parsed.pct}%`;
            customHint.className = `ag-cp-ac-custom-hint${willNow ? ' is-warn' : ''}`;
            customHint.textContent = willNow ? `${basePreview} · ${copy.autoCompactImmediateTag}` : basePreview;
            return { ...parsed, willCompactNow: willNow };
          };

          const submitCustom = () => {
            const parsed = syncCustomPreview();
            if (!parsed) return;
            acMenuOpen = false;
            acCustomEditing = false;
            acCustomComposing = false;
            try {
              opts.onSaveAutoCompact?.({
                enabled: true,
                threshold: parsed.pct,
                triggerImmediately: Boolean(parsed.willCompactNow)
              });
            } catch { }
            render(lastContextModel, lastQuotaModel, { force: true });
          };

          acCustomComposing = false;
          acInp.addEventListener('compositionstart', () => {
            acCustomComposing = true;
          });
          acInp.addEventListener('compositionend', () => {
            acCustomComposing = false;
            syncCustomPreview();
          });
          acInp.addEventListener('blur', () => {
            acCustomComposing = false;
          });
          acInp.addEventListener('input', syncCustomPreview);
          acInp.addEventListener('keydown', (ev) => {
            if (acCustomComposing || isImeComposingEvent(ev)) return;
            if (ev.key === 'Enter') {
              ev.preventDefault?.();
              submitCustom();
              return;
            }
            if (ev.key === 'Escape') {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              acCustomEditing = false;
              acCustomComposing = false;
              render(lastContextModel, lastQuotaModel, { force: true });
            }
          });
          acOkBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            submitCustom();
          });

          customRow.appendChild(acInp);
          customRow.appendChild(acOkBtn);
          customBox.appendChild(customRow);
          customBox.appendChild(customHint);
          syncCustomPreview();
          acMenu.appendChild(customBox);
        }

        acMenu.addEventListener('keydown', (ev) => {
          if (ev?.key === 'ArrowDown' || ev?.key === 'ArrowUp') {
            ev.preventDefault?.();
            const optsList = Array.from(acMenu.querySelectorAll?.('button.ag-cp-ac-opt:not([disabled])') || []);
            if (!optsList.length) return;
            const curIdx = optsList.indexOf(doc?.activeElement);
            const nextIdx = ev.key === 'ArrowDown'
              ? (curIdx < 0 ? 0 : (curIdx + 1) % optsList.length)
              : (curIdx <= 0 ? optsList.length - 1 : curIdx - 1);
            try { optsList[nextIdx]?.focus?.({ preventScroll: true }); } catch { try { optsList[nextIdx]?.focus?.(); } catch { } }
          }
        });

        acBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          acMenuOpen = !acMenuOpen;
          if (!acMenuOpen) {
            acCustomEditing = false;
            acCustomComposing = false;
          }
          acMenu.hidden = !acMenuOpen;
          setAttrIfChanged(acBtn, 'aria-expanded', acMenuOpen ? 'true' : 'false');
          if (acMenuOpen) {
            try {
              const btnRect = acBtn.getBoundingClientRect?.();
              const vh = (doc?.defaultView?.innerHeight) || (typeof window !== 'undefined' && window.innerHeight) || 800;
              const estMenuH = acMenu.offsetHeight || 220;
              const dropUp = Boolean(btnRect && btnRect.bottom > 0 && (btnRect.bottom + estMenuH + 16 > vh) && btnRect.top > estMenuH);
              acMenu.classList?.toggle?.('is-drop-up', dropUp);
            } catch { }
          } else {
            acMenu.classList?.remove?.('is-drop-up');
            render(lastContextModel, lastQuotaModel, { force: true });
          }
        });
        acBox.appendChild(acMenu);
        ctxBody.appendChild(acBox);
      }

      if (fc.isNearCompaction) {
        const msg = fc.estimatedTurnsLeft !== null
          ? fmtTpl(copy.nearCompactionTurns, { n: fc.estimatedTurnsLeft })
          : copy.nearCompactionNoTurns;
        const banner = mk('div', 'ag-cp-banner is-warn', msg);
        banner.setAttribute('data-testid', 'ag-compact-near-banner');
        ctxBody.appendChild(banner);
      } else if (fc.isNearWindowHardCap) {
        const banner = mk('div', 'ag-cp-banner is-bad', copy.nearHardCapWarn);
        banner.setAttribute('data-testid', 'ag-compact-hardcap-banner');
        ctxBody.appendChild(banner);
      }

      const ul = mk('ul', 'ag-cp-rows');
      for (const row of ctxModel.rows) {
        const li = mk('li', 'ag-cp-row-wrap');
        const isExpanded = expandedKeys.has(row.key);
        const rEl = mk('div', 'ag-cp-row is-interactive');
        rEl.tabIndex = 0;
        rEl.setAttribute('role', 'button');
        rEl.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
        rEl.setAttribute('data-cp-row-key', row.key);
        rEl.title = copy.expandHint;

        const sw = mk('span', 'ag-cp-sw');
        sw.style.backgroundColor = row.color;
        if (COMPACT_PALETTE.dark[row.key]) sw.setAttribute('data-cp-pal-key', row.key);
        const hasDrill = Boolean(row.children.length > 0 || row.count > 0 || row.source);
        const isDottedCat = Boolean(
          row.key === 'mcpTools'
          || row.key === 'skills'
          || row.key === 'mcpInstructions'
          || row.key === 'memoryFiles'
          || row.children.length > 0
        );
        const nameCls = hasDrill ? 'ag-cp-name is-expandable' : 'ag-cp-name';
        const nameEl = mk('span', nameCls);
        nameEl.appendChild(mk('span', isDottedCat ? 'ag-cp-name-text is-dotted' : 'ag-cp-name-text', row.label));
        const numEl = mk('span', 'ag-cp-num', formatTokensDisplay(row.tokens, lang));
        const pEl = mk('span', 'ag-cp-pct', formatPctDisplay(row.pctOfDenom, { lang, dashWhenMissing: true }));

        rEl.appendChild(sw);
        rEl.appendChild(nameEl);
        rEl.appendChild(numEl);
        rEl.appendChild(pEl);

        rowDomByKey.set(row.key, { row, li, rEl });

        const toggleExpand = (ev) => {
          ev?.stopPropagation?.();
          toggleRowPinAndExpandInPlace(row.key);
        };
        rEl.addEventListener('click', toggleExpand);
        rEl.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            toggleExpand(ev);
          }
        });
        rEl.addEventListener('mouseenter', () => applyHighlightKey(row.key));
        rEl.addEventListener('mouseleave', () => applyHighlightKey(pinnedKey));
        rEl.addEventListener('focus', () => applyHighlightKey(row.key));
        rEl.addEventListener('blur', () => applyHighlightKey(pinnedKey));
        li.appendChild(rEl);

        if (isExpanded) {
          li.appendChild(buildRowDetailEl(row));
        }
        ul.appendChild(li);
      }
      ctxBody.appendChild(ul);

      ctxBody.appendChild(mk('div', 'ag-cp-sep'));
      const metaUl = mk('ul', 'ag-cp-rows');

      const distLi = mk('li', 'ag-cp-row-wrap');
      const distRow = mk('div', `ag-cp-row is-meta${fc.isNearCompaction ? ' is-warn' : ''}`);
      distRow.setAttribute('data-testid', 'ag-compact-distance-row');
      distRow.appendChild(mk('span', `ag-cp-sw ${fc.hasCompactionLine ? 'is-dashed' : 'is-dashed-muted'}`));
      distRow.appendChild(mk('span', 'ag-cp-name', copy.distanceToCompaction));
      distRow.appendChild(mk('span', 'ag-cp-num', fc.hasCompactionLine ? formatTokensDisplay(fc.distanceToCompactionTokens, lang, { dashWhenMissing: true }) : '—'));
      distRow.appendChild(mk('span', 'ag-cp-pct', fc.hasCompactionLine ? formatPctDisplay(fc.distanceToCompactionPctOfWindow, { lang, dashWhenMissing: true }) : '—'));
      distLi.appendChild(distRow);
      metaUl.appendChild(distLi);

      const availLi = mk('li', 'ag-cp-row-wrap');
      const availRow = mk('div', 'ag-cp-row is-meta');
      availRow.setAttribute('data-testid', 'ag-compact-available-row');
      const availSw = mk('span', 'ag-cp-sw');
      availSw.style.backgroundColor = pal.free;
      availSw.setAttribute('data-cp-pal-key', 'free');
      availRow.appendChild(availSw);
      availRow.appendChild(mk('span', 'ag-cp-name', copy.availableSpace));
      availRow.appendChild(mk('span', 'ag-cp-num', formatTokensDisplay(fc.windowRemainingTokens, lang, { dashWhenMissing: true })));
      availRow.appendChild(mk('span', 'ag-cp-pct', formatPctDisplay(fc.windowRemainingPct, { lang, dashWhenMissing: true })));
      availLi.appendChild(availRow);
      metaUl.appendChild(availLi);
      ctxBody.appendChild(metaUl);

      if (ctxModel.deferredItems && ctxModel.deferredItems.length > 0) {
        const defUl = mk('ul', 'ag-cp-rows');
        for (const df of ctxModel.deferredItems) {
          const dLi = mk('li', 'ag-cp-row-wrap');
          const dRow = mk('div', 'ag-cp-row is-meta');
          dRow.setAttribute('data-testid', `ag-compact-deferred-${df.key}`);
          const dSw = mk('span', 'ag-cp-sw');
          dSw.style.backgroundColor = pal.deferred;
          dSw.setAttribute('data-cp-pal-key', 'deferred');
          dRow.appendChild(dSw);
          dRow.appendChild(mk('span', 'ag-cp-name', df.label));
          dRow.appendChild(mk('span', 'ag-cp-num', formatTokensDisplay(df.tokens, lang)));
          dRow.appendChild(mk('span', 'ag-cp-pct', '—'));
          dLi.appendChild(dRow);
          defUl.appendChild(dLi);
        }
        ctxBody.appendChild(defUl);
      }

      if (Array.isArray(ctxModel.inventoryLists) && ctxModel.inventoryLists.length > 0) {
        ctxBody.appendChild(mk('div', 'ag-cp-sep'));
        const invWrap = mk('div', 'ag-cp-inv-wrap');
        for (const inv of ctxModel.inventoryLists) {
          const isInvOpen = expandedInvKeys.has(inv.key);
          const tBtn = mk('button', 'ag-cp-inv-toggle');
          tBtn.type = 'button';
          tBtn.setAttribute('data-testid', `ag-compact-inv-toggle-${inv.key}`);
          tBtn.setAttribute('aria-expanded', isInvOpen ? 'true' : 'false');
          if (inv.source) {
            tBtn.setAttribute('data-cp-inv-source', inv.source);
            if (inv.source === 'local_scan') {
              tBtn.title = sourceLabelOf('local_scan', copy);
            }
          }
          const left = mk('span', 'ag-cp-inv-left');
          left.appendChild(mk('span', 'ag-cp-caret', isInvOpen ? '▾' : '▸'));
          left.appendChild(doc.createTextNode(inv.label));
          tBtn.appendChild(left);
          tBtn.appendChild(mk('span', 'ag-cp-inv-count', String(inv.count)));
          tBtn.addEventListener('click', () => {
            if (expandedInvKeys.has(inv.key)) expandedInvKeys.delete(inv.key);
            else expandedInvKeys.add(inv.key);
            render(lastContextModel, lastQuotaModel, { force: true });
          });
          invWrap.appendChild(tBtn);

          if (isInvOpen && Array.isArray(inv.items) && inv.items.length > 0) {
            const listEl = mk('div', 'ag-cp-inv-list');
            listEl.setAttribute('data-testid', `ag-compact-inv-list-${inv.key}`);
            const showAll = expandedInvFullKeys.has(inv.key);
            const maxVisible = showAll ? inv.items.length : 12;
            const visibleItems = inv.items.slice(0, maxVisible);
            for (const item of visibleItems) {
              const rowEl = mk('div', 'ag-cp-inv-item');
              const nm = mk('span', 'ag-cp-inv-item-name');
              nm.appendChild(doc.createTextNode(item.name));
              if (item.meta) nm.appendChild(mk('span', 'ag-cp-inv-item-meta', item.meta));
              nm.title = item.meta ? `${item.name} (${item.meta})` : item.name;
              rowEl.appendChild(nm);
              rowEl.appendChild(mk('span', 'ag-cp-inv-item-tok', item.tokens > 0 ? formatTokensDisplay(item.tokens, lang) : '—'));
              bindClickableContextItem(rowEl, item, copy, openContextFileItem);
              listEl.appendChild(rowEl);
            }
            if (!showAll && inv.items.length > maxVisible) {
              const moreBtn = mk('button', 'ag-cp-inv-more', fmtTpl(copy.invShowAll, { n: inv.items.length - maxVisible }));
              moreBtn.type = 'button';
              moreBtn.addEventListener('click', () => {
                expandedInvFullKeys.add(inv.key);
                render(lastContextModel, lastQuotaModel, { force: true });
              });
              listEl.appendChild(moreBtn);
            }
            invWrap.appendChild(listEl);
          }
        }
        ctxBody.appendChild(invWrap);
      }
      }

      partTop.appendChild(ctxBody);
      }

      if (shouldBuildBottom) {
      const ctxBottomBody = mk('div', 'ag-cp-ctx-body-bottom');
      ctxBottomBody.setAttribute('data-testid', 'ag-compact-context-body-controls');
      ctxBottomBody.hidden = contextCollapsed;

      if (!contextCollapsed && ctl) {
        const ctlWrap = mk('div', 'ag-cp-ctl-wrap');

        const cl = ctl.contextLength || null;
        if (cl) {
          ctxBottomBody.appendChild(mk('div', 'ag-cp-sep'));
          const lenToggle = mk('button', 'ag-cp-len-toggle');
          lenToggle.type = 'button';
          lenToggle.setAttribute('data-testid', 'ag-compact-ctxlen-toggle');
          lenToggle.setAttribute('aria-expanded', ctxLenExpanded ? 'true' : 'false');
          const ltLeft = mk('span', 'ag-cp-len-left');
          ltLeft.appendChild(mk('span', 'ag-cp-caret', ctxLenExpanded ? '▾' : '▸'));
          ltLeft.appendChild(doc.createTextNode(copy.ctxLenTitle));
          lenToggle.appendChild(ltLeft);
          const ltBadge = mk('span', `ag-cp-len-badge${cl.needsRestart ? ' is-warn' : ''}`, cl.summaryBadge || copy.ctxLenPresetDefault);
          ltBadge.setAttribute('data-testid', 'ag-compact-ctxlen-badge');
          lenToggle.appendChild(ltBadge);
          lenToggle.addEventListener('click', () => {
            ctxLenExpanded = !ctxLenExpanded;
            if (!ctxLenExpanded) ctxLenDraft = null;
            render(lastContextModel, lastQuotaModel, { force: true });
          });
          ctlWrap.appendChild(lenToggle);

          if (ctxLenExpanded) {
            const draft = ctxLenDraft || { mode: cl.activeMode || 'default', limitTokens: cl.activeLimit ?? null };
            const lenPanel = mk('div', 'ag-cp-len-panel');
            lenPanel.setAttribute('data-testid', 'ag-compact-ctxlen-panel');

            const lh = mk('div', 'ag-cp-len-head');
            const tabs = mk('div', 'ag-cp-seg-tabs');
            const tabModel = mk('button', `ag-cp-seg-tab${cl.scope !== 'unified' ? ' is-active' : ''}`, copy.ctxLenScopeModel);
            tabModel.type = 'button';
            tabModel.setAttribute('data-testid', 'ag-compact-ctxlen-scope-model');
            tabModel.addEventListener('click', () => {
              ctxLenDraft = null;
              try { opts.onSetContextScope?.('per_model'); } catch { }
            });
            const tabUni = mk('button', `ag-cp-seg-tab${cl.scope === 'unified' ? ' is-active' : ''}`, copy.ctxLenScopeUnified);
            tabUni.type = 'button';
            tabUni.setAttribute('data-testid', 'ag-compact-ctxlen-scope-unified');
            tabUni.addEventListener('click', () => {
              ctxLenDraft = null;
              try { opts.onSetContextScope?.('unified'); } catch { }
            });
            tabs.appendChild(tabModel);
            tabs.appendChild(tabUni);
            lh.appendChild(tabs);

            const stText = cl.baseStatusBadge
              ? `${cl.targetLabel ? `${cl.targetLabel} · ` : ''}${cl.baseStatusBadge}`
              : (cl.targetLabel || '');
            const stNode = mk('span', `ag-cp-len-status${cl.baseStatusTone ? ` is-${cl.baseStatusTone}` : ''}`, stText);
            stNode.title = stText;
            lh.appendChild(stNode);
            lenPanel.appendChild(lh);

            const presets = [
              { id: 'default', label: copy.ctxLenPresetDefault, mode: 'default', limit: null, disabled: false },
              { id: '128k', label: '128K', mode: 'fixed', limit: 128000, disabled: false },
              { id: '256k', label: '256K', mode: 'fixed', limit: 256000, disabled: false },
              { id: '512k', label: '512K', mode: 'fixed', limit: 512000, disabled: false },
              {
                id: 'model_max',
                label: cl.modelMaxTokens ? `${copy.ctxLenPresetModelMaxShort || copy.ctxLenPresetModelMax} ${Math.round(cl.modelMaxTokens / 1000)}K` : copy.ctxLenPresetModelMax,
                mode: 'fixed',
                limit: cl.modelMaxTokens || null,
                disabled: !(cl.scope !== 'unified' && cl.modelMaxTokens > 0)
              },
              { id: 'dynamic', label: copy.ctxLenPresetDynamic, mode: 'dynamic', limit: null, disabled: false }
            ];
            const pGrid = mk('div', 'ag-cp-ac-grid');
            for (const p of presets) {
              const isSel = (p.mode === 'fixed' && draft.mode === 'fixed' && Number(draft.limitTokens) === Number(p.limit))
                || (p.mode !== 'fixed' && draft.mode === p.mode);
              const pb = mk('button', `ag-cp-pill${isSel ? ' is-selected' : ''}`, p.label);
              pb.type = 'button';
              pb.disabled = Boolean(p.disabled || cl.busy);
              pb.setAttribute('data-testid', `ag-compact-ctxlen-preset-${p.id}`);
              pb.addEventListener('click', () => {
                ctxLenDraft = { mode: p.mode, limitTokens: p.limit };
                render(lastContextModel, lastQuotaModel, { force: true });
              });
              pGrid.appendChild(pb);
            }
            lenPanel.appendChild(pGrid);

            const cForm = mk('div', 'ag-cp-inline-form');
            const cInp = mk('input', 'ag-cp-input');
            cInp.type = 'text';
            cInp.inputMode = 'numeric';
            cInp.placeholder = copy.ctxLenCustomPlaceholder;
            cInp.value = (draft.mode === 'fixed' && draft.limitTokens) ? String(draft.limitTokens) : '';
            cInp.setAttribute('data-testid', 'ag-compact-ctxlen-input');
            cInp.addEventListener('input', () => {
              const raw = String(cInp.value || '').replace(/[,\s_]/g, '');
              const num = Number(raw);
              ctxLenDraft = { mode: 'fixed', limitTokens: Number.isFinite(num) && num > 0 ? Math.round(num) : null };
            });
            cForm.appendChild(cInp);
            lenPanel.appendChild(cForm);

            const actRow = mk('div', 'ag-cp-len-actions');
            const resolveSubmitDraft = () => {
              const raw = String(cInp.value || '').replace(/[,\s_]/g, '');
              if (draft.mode === 'fixed' && raw) {
                const n = Number(raw);
                if (Number.isFinite(n) && n > 0) return { mode: 'fixed', limitTokens: Math.round(n) };
              }
              return draft;
            };
            const saveBtn = mk('button', 'ag-cp-ctl-btn', cl.busy ? copy.ctxLenBusy : copy.ctxLenSave);
            saveBtn.type = 'button';
            saveBtn.disabled = Boolean(cl.busy);
            saveBtn.setAttribute('data-testid', 'ag-compact-ctxlen-save');
            saveBtn.addEventListener('click', () => {
              const d = resolveSubmitDraft();
              ctxLenDraft = null;
              try { opts.onSaveContextLength?.({ ...d, applyUnlock: false }); } catch { }
            });
            actRow.appendChild(saveBtn);

            const applyBtn = mk('button', 'ag-cp-ctl-btn is-primary', cl.busy ? copy.ctxLenBusy : copy.ctxLenApplyUnlock);
            applyBtn.type = 'button';
            applyBtn.disabled = Boolean(cl.busy || cl.applyDisabled);
            applyBtn.setAttribute('data-testid', 'ag-compact-ctxlen-apply');
            applyBtn.addEventListener('click', () => {
              const d = resolveSubmitDraft();
              ctxLenDraft = null;
              try { opts.onSaveContextLength?.({ ...d, applyUnlock: true }); } catch { }
            });
            actRow.appendChild(applyBtn);

            if (cl.needsRestart && cl.hostSupportsRestart) {
              const rstBtn = mk('button', 'ag-cp-ctl-btn is-active', copy.ctxLenRestart);
              rstBtn.type = 'button';
              rstBtn.setAttribute('data-testid', 'ag-compact-ctxlen-restart');
              rstBtn.addEventListener('click', () => {
                try { opts.onRestartHost?.(); } catch { }
              });
              actRow.appendChild(rstBtn);
            } else if (cl.canRestore) {
              const revBtn = mk('button', 'ag-cp-link-btn', copy.ctxLenRestore);
              revBtn.type = 'button';
              revBtn.disabled = Boolean(cl.busy);
              revBtn.setAttribute('data-testid', 'ag-compact-ctxlen-restore');
              revBtn.addEventListener('click', () => {
                ctxLenDraft = null;
                try { opts.onRestoreContextUnlock?.(); } catch { }
              });
              actRow.appendChild(revBtn);
            }
            lenPanel.appendChild(actRow);

            if (cl.feedbackText) {
              const lfb = mk('div', `ag-cp-inline-feedback is-${cl.feedbackTone || 'ok'}`, cl.feedbackText);
              lfb.setAttribute('data-testid', 'ag-compact-ctxlen-feedback');
              lenPanel.appendChild(lfb);
            }
            ctlWrap.appendChild(lenPanel);
          }
        }

        const mcCfg = ctl.manualCompact || {};
        const acCfgForFoot = ctl.autoCompact || {};
        const actFoot = mk('div', 'ag-cp-compact-action-row');
        let leftHintText = '';
        let leftHintWarn = Boolean(fc.isNearCompaction);
        if (fc.hasCompactionLine && fc.distanceToCompactionTokens !== null) {
          leftHintText = fmtTpl(copy.compactFooterDist, { val: formatTokensDisplay(fc.distanceToCompactionTokens, lang) });
        } else if (acCfgForFoot.enabled) {
          const acPct = Math.round(Number(acCfgForFoot.threshold || 85));
          if (ctxModel.limitTokens && ctxModel.usedTokens !== null) {
            const targetTok = Math.round((ctxModel.limitTokens * acPct) / 100);
            const remainTok = targetTok - ctxModel.usedTokens;
            if (remainTok <= 0) {
              leftHintText = copy.compactFooterReached;
              leftHintWarn = true;
            } else {
              leftHintText = fmtTpl(copy.compactFooterDist, { val: formatTokensDisplay(remainTok, lang) });
              if (remainTok <= targetTok * 0.15) leftHintWarn = true;
            }
          } else {
            leftHintText = fmtTpl(copy.compactFooterAutoPct, { pct: acPct });
          }
        } else if (fc.windowRemainingTokens !== null) {
          leftHintText = fmtTpl(copy.compactFooterFree, { val: formatTokensDisplay(fc.windowRemainingTokens, lang) });
        }
        const leftHintEl = mk('span', `ag-cp-compact-action-hint${leftHintWarn ? ' is-warn' : ''}`, leftHintText);
        leftHintEl.setAttribute('data-testid', 'ag-compact-footer-distance');
        actFoot.appendChild(leftHintEl);

        const mcBtn = mk('button', 'ag-cp-ctl-btn');
        mcBtn.type = 'button';
        mcBtn.setAttribute('data-testid', 'ag-compact-manual-btn');
        mcBtn.title = copy.manualCompactTitle;
        mcBtn.disabled = Boolean(mcCfg.busy || mcCfg.available === false);
        mcBtn.textContent = mcCfg.busy ? copy.manualCompactBusy : copy.manualCompactBtn;
        mcBtn.addEventListener('click', () => {
          try { opts.onTriggerManualCompact?.(); } catch { }
        });
        actFoot.appendChild(mcBtn);
        ctlWrap.appendChild(actFoot);

        if (mcCfg.feedbackText) {
          const fb = mk('div', `ag-cp-inline-feedback is-${mcCfg.feedbackTone || 'warn'}`, mcCfg.feedbackText);
          fb.setAttribute('data-testid', 'ag-compact-manual-feedback');
          ctlWrap.appendChild(fb);
        }

        ctxBottomBody.appendChild(ctlWrap);
      }

      const patchOrBuildQuotaWindowRow = (w, existingRow = null) => {
        const row = existingRow || mk('div', 'ag-cp-q');
        setAttrIfChanged(row, 'data-testid', `ag-compact-quota-${w.windowKey}`);
        setAttrIfChanged(row, 'data-pool-theme', w.poolTheme || qModel.poolTheme || 'gemini');
        setAttrIfChanged(row, 'data-usage-tier', w.usageTier || 'unknown');
        setAttrIfChanged(row, 'data-forecast-kind', w.forecast?.kind || 'none');
        setAttrIfChanged(row, 'tabindex', '0');
        setAttrIfChanged(row, 'role', 'group');

        const rowAriaParts = [`${w.label} ${w.pctText}`];
        if (w.weeklyPacingText) rowAriaParts.push(w.weeklyPacingText);
        if (w.forecast?.tooltipText) rowAriaParts.push(w.forecast.tooltipText);
        else if (w.resetText) rowAriaParts.push(w.resetText);
        setAttrIfChanged(row, 'aria-label', rowAriaParts.join(' · '));
        if (w.forecast?.tooltipText) {
          row.title = w.weeklyPacingText ? `${w.weeklyPacingText} · ${w.forecast.tooltipText}` : w.forecast.tooltipText;
        } else if (w.resetText) {
          row.title = w.weeklyPacingText
            ? `${w.label} · ${w.resetText} · ${w.weeklyPacingText}`
            : `${w.label} · ${w.resetText}`;
        } else {
          row.title = '';
        }

        const resolvedBarColorDark = w.barColors
          ? (w.barColors.dark || w.barColor)
          : (w.barColor || (w.tone === 'bad' ? COMPACT_PALETTE.dark.bad : (w.tone === 'warn' ? COMPACT_PALETTE.dark.warn : (w.tone === 'ok' ? COMPACT_PALETTE.dark.ok : COMPACT_PALETTE.dark.other))));
        const resolvedBarColorLight = w.barColors
          ? (w.barColors.light || w.barColor)
          : (w.barColor || (w.tone === 'bad' ? COMPACT_PALETTE.light.bad : (w.tone === 'warn' ? COMPACT_PALETTE.light.warn : (w.tone === 'ok' ? COMPACT_PALETTE.light.ok : COMPACT_PALETTE.light.other))));
        const resolvedBarColor = theme === 'light' ? resolvedBarColorLight : resolvedBarColorDark;

        let head = existingRow ? row.querySelector?.('.ag-cp-q-head') : null;
        if (!head) {
          head = mk('div', 'ag-cp-q-head');
          row.appendChild(head);
        }
        let lbl = head.querySelector?.('.ag-cp-q-lbl');
        if (!lbl) {
          lbl = mk('span', 'ag-cp-q-lbl');
          head.appendChild(lbl);
        } else {
          if (typeof lbl.replaceChildren === 'function') lbl.replaceChildren();
          else lbl.textContent = '';
        }
        lbl.title = w.label;
        if (w.isClaudePool || qModel.isClaudePool) {
          const pDot = mk('span', 'ag-cp-q-pool-dot');
          pDot.setAttribute('aria-hidden', 'true');
          lbl.appendChild(pDot);
        }
        lbl.appendChild(mk('span', '', w.label));

        const pctLabel = w.toneText ? `${w.pctText} ${w.toneText}` : w.pctText;
        let pctEl = head.querySelector?.('.ag-cp-q-pct');
        const nextPctCls = `ag-cp-q-pct is-${w.tone}`;
        if (!pctEl) {
          pctEl = mk('span', nextPctCls, pctLabel);
          head.appendChild(pctEl);
        } else {
          if (pctEl.className !== nextPctCls) pctEl.className = nextPctCls;
          setTextIfChanged(pctEl, pctLabel);
        }
        if (w.hasData && resolvedBarColor) {
          pctEl.style.color = resolvedBarColor;
          setAttrIfChanged(pctEl, 'data-cp-q-color-dark', resolvedBarColorDark);
          setAttrIfChanged(pctEl, 'data-cp-q-color-light', resolvedBarColorLight);
          setAttrIfChanged(pctEl, 'data-cp-q-color-prop', 'color');
        } else {
          pctEl.style.color = '';
          removeAttrIfPresent(pctEl, 'data-cp-q-color-dark');
          removeAttrIfPresent(pctEl, 'data-cp-q-color-light');
          removeAttrIfPresent(pctEl, 'data-cp-q-color-prop');
        }

        const segs = Array.isArray(w.segments) && w.segments.length > 0
          ? w.segments
          : buildQuotaSegments(w.hasData ? w.remainingPct : null, QUOTA_SEGMENT_COUNT);
        let cellsBox = existingRow ? row.querySelector?.(`[data-testid="ag-compact-quota-bar-${w.windowKey}"]`) : null;
        if (!cellsBox) {
          cellsBox = mk('div', 'ag-cp-q-cells');
          cellsBox.setAttribute('data-testid', `ag-compact-quota-bar-${w.windowKey}`);
          cellsBox.setAttribute('aria-hidden', 'true');
          row.appendChild(cellsBox);
        }
        setAttrIfChanged(cellsBox, 'data-usage-tier', w.usageTier || 'unknown');
        setAttrIfChanged(cellsBox, 'data-pool-theme', w.poolTheme || qModel.poolTheme || 'gemini');

        const existingFills = cellsBox.querySelectorAll ? cellsBox.querySelectorAll('.ag-cp-q-cell-fill') : [];
        if (existingFills.length === segs.length) {
          for (let i = 0; i < segs.length; i += 1) {
            const seg = segs[i];
            const fill = existingFills[i];
            const targetWidth = `${seg.fillPct}%`;
            if (fill.style.width !== targetWidth) fill.style.width = targetWidth;
            if (seg.fillPct > 0 && resolvedBarColor) {
              fill.style.backgroundColor = resolvedBarColor;
              setAttrIfChanged(fill, 'data-cp-q-color-dark', resolvedBarColorDark);
              setAttrIfChanged(fill, 'data-cp-q-color-light', resolvedBarColorLight);
              setAttrIfChanged(fill, 'data-cp-q-color-prop', 'backgroundColor');
            } else {
              fill.style.backgroundColor = '';
              removeAttrIfPresent(fill, 'data-cp-q-color-dark');
              removeAttrIfPresent(fill, 'data-cp-q-color-light');
              removeAttrIfPresent(fill, 'data-cp-q-color-prop');
            }
          }
        } else {
          if (typeof cellsBox.replaceChildren === 'function') cellsBox.replaceChildren();
          else cellsBox.children = [];
          for (const seg of segs) {
            const cell = mk('span', 'ag-cp-q-cell');
            const fill = mk('span', 'ag-cp-q-cell-fill');
            fill.style.width = `${seg.fillPct}%`;
            if (seg.fillPct > 0 && resolvedBarColor) {
              fill.style.backgroundColor = resolvedBarColor;
              fill.setAttribute('data-cp-q-color-dark', resolvedBarColorDark);
              fill.setAttribute('data-cp-q-color-light', resolvedBarColorLight);
              fill.setAttribute('data-cp-q-color-prop', 'backgroundColor');
            }
            cell.appendChild(fill);
            cellsBox.appendChild(cell);
          }
        }

        let fcEl = row.querySelector?.(`[data-testid="ag-compact-quota-forecast-${w.windowKey}"]`);
        let subEl = row.querySelector?.('.ag-cp-q-sub');
        if (w.forecast?.inlineText) {
          const fcCls = w.forecast.kind === 'exhausted'
            ? 'ag-cp-q-forecast is-exhausted'
            : 'ag-cp-q-forecast is-over-pace';
          if (!fcEl) {
            fcEl = mk('div', fcCls, w.forecast.inlineText);
            fcEl.setAttribute('data-testid', `ag-compact-quota-forecast-${w.windowKey}`);
            if (subEl) row.insertBefore(fcEl, subEl);
            else row.appendChild(fcEl);
          } else {
            if (fcEl.className !== fcCls) fcEl.className = fcCls;
            setTextIfChanged(fcEl, w.forecast.inlineText);
          }
        } else if (fcEl) {
          fcEl.remove?.();
        }

        const subText = w.autoSwitchText ? `${w.resetText} · ${w.autoSwitchText}` : w.resetText;
        if (!subEl) {
          subEl = mk('span', 'ag-cp-q-sub');
          row.appendChild(subEl);
        }
        let subTxtSpan = subEl.querySelector?.('.ag-cp-q-sub-text');
        if (!subTxtSpan) {
          subTxtSpan = mk('span', 'ag-cp-q-sub-text', subText);
          subEl.insertBefore(subTxtSpan, subEl.firstChild || null);
        } else {
          setTextIfChanged(subTxtSpan, subText);
        }
        subTxtSpan.title = subText || '';
        let pwEl = subEl.querySelector?.(`[data-testid="ag-compact-quota-pacing-${w.windowKey}"]`);
        if (w.weeklyPacingText) {
          if (!pwEl) {
            pwEl = mk('span', 'ag-cp-q-pacing-warn', w.weeklyPacingText);
            pwEl.setAttribute('data-testid', `ag-compact-quota-pacing-${w.windowKey}`);
            subEl.appendChild(pwEl);
          } else {
            setTextIfChanged(pwEl, w.weeklyPacingText);
          }
          pwEl.title = w.weeklyPacingText;
        } else if (pwEl) {
          pwEl.remove?.();
        }

        const oldTip = row.querySelector?.(`[data-testid="ag-compact-quota-tip-${w.windowKey}"]`);
        if (oldTip) oldTip.remove?.();
        if (w.forecast?.hasDetail) {
          const tip = mk('div', 'ag-cp-q-tip');
          tip.setAttribute('role', 'tooltip');
          tip.setAttribute('data-testid', `ag-compact-quota-tip-${w.windowKey}`);
          tip.appendChild(mk('div', 'ag-cp-q-tip-title', `${w.label} · ${w.forecast.detailTitle}`));
          const sumCls = w.forecast.kind === 'over_pace'
            ? 'ag-cp-q-tip-summary is-over-pace'
            : (w.forecast.kind === 'exhausted' ? 'ag-cp-q-tip-summary is-exhausted' : 'ag-cp-q-tip-summary');
          tip.appendChild(mk('div', sumCls, w.forecast.detailSummary));
          if (Array.isArray(w.forecast.detailRows) && w.forecast.detailRows.length > 0) {
            const rowsBox = mk('div', 'ag-cp-q-tip-rows');
            for (const dr of w.forecast.detailRows) {
              const tr = mk('div', 'ag-cp-q-tip-row');
              tr.appendChild(mk('span', 'ag-cp-q-tip-k', dr.label));
              tr.appendChild(mk('span', 'ag-cp-q-tip-v', dr.value));
              rowsBox.appendChild(tr);
            }
            tip.appendChild(rowsBox);
          }
          row.appendChild(tip);
        }

        return row;
      };

      const populateQuotaListContainer = (qList) => {
        setAttrIfChanged(qList, 'data-pool-theme', qModel?.poolTheme || 'gemini');
        qList.hidden = quotaCollapsed;
        if (quotaCollapsed) {
          qList.classList.remove('is-syncing-subtle');
          return;
        }
        if (!qModel || qModel.isUnauth) {
          qList.classList.remove('is-syncing-subtle');
          if (typeof qList.replaceChildren === 'function') qList.replaceChildren(mk('div', 'ag-cp-q-empty is-bad', copy.quotaUnauth));
          return;
        }
        if (!qModel.windows || qModel.windows.length === 0) {
          qList.classList.remove('is-syncing-subtle');
          if (typeof qList.replaceChildren === 'function') qList.replaceChildren(mk('div', `ag-cp-q-empty${qModel.isError ? ' is-bad' : ''}`, qModel.isError ? copy.quotaError : copy.quotaEmpty));
          return;
        }

        for (const emp of Array.from(qList.querySelectorAll?.('.ag-cp-q-empty') || [])) {
          emp.remove?.();
        }

        const existingRowMap = new Map();
        for (const ch of Array.from(qList.children || [])) {
          const tid = ch?.getAttribute?.('data-testid') || '';
          if (tid.startsWith('ag-compact-quota-')) {
            existingRowMap.set(tid.slice('ag-compact-quota-'.length), ch);
          }
        }

        const wantedKeys = new Set();
        let idx = 0;
        for (const w of qModel.windows) {
          wantedKeys.add(w.windowKey);
          const reused = existingRowMap.get(w.windowKey) || null;
          const rowNode = patchOrBuildQuotaWindowRow(w, reused);
          const curAtIdx = qList.children?.[idx] || null;
          if (curAtIdx !== rowNode) {
            if (curAtIdx && typeof qList.insertBefore === 'function') {
              qList.insertBefore(rowNode, curAtIdx);
            } else {
              qList.appendChild(rowNode);
            }
          }
          idx += 1;
        }

        for (const [wk, staleNode] of existingRowMap.entries()) {
          if (!wantedKeys.has(wk)) staleNode.remove?.();
        }
      };

      const syncQuotaRefreshBtnInPlace = () => {
        const refBtn = ensurePersistentQuotaRefreshBtn();
        refBtn.disabled = Boolean(qModel?.refreshing || qModel?.cooldownRemainSec > 0);
        const nextTxt = qModel?.refreshing
          ? copy.quotaRefreshing
          : (qModel?.cooldownRemainSec > 0 ? `${copy.quotaCooldown} ${qModel.cooldownRemainSec}s` : copy.quotaRefresh);
        if (persistentQuotaRefreshLabel) {
          setTextIfChanged(persistentQuotaRefreshLabel, nextTxt);
        }
        if (qModel?.refreshing) {
          startQuotaRefreshVisualCycle();
        } else if (quotaRefreshPhase === 'spinning' && isCompactReducedMotion()) {
          finishQuotaRefreshSpinToDoneOrIdle();
        } else if (quotaRefreshPhase === 'idle') {
          refBtn.classList.remove('is-refreshing', 'is-spinning', 'is-spin-once', 'is-spin-alt', 'is-refresh-done');
        }
        return refBtn;
      };

      const buildCommunityStripNode = () => {
        const communityStrip = mk('div', 'ag-cp-community-strip');
        communityStrip.setAttribute('data-testid', 'ag-compact-community-strip');
        try {
          const starApi = (typeof globalThis !== 'undefined' && globalThis.AGStarFounderBadge)
            || (typeof window !== 'undefined' && window.AGStarFounderBadge)
            || null;
          if (starApi && typeof starApi.buildCompactCornerBadgeEl === 'function' && typeof opts.getStarBadgeState === 'function') {
            const runtimeMeta = typeof opts.getStarBadgeRuntime === 'function' ? (opts.getStarBadgeRuntime() || {}) : {};
            const starNode = starApi.buildCompactCornerBadgeEl(doc, opts.getStarBadgeState(), {
              t: opts.translate,
              locale: lang,
              oneClickStarAvailable: Boolean(runtimeMeta.oneClickStarAvailable),
              detectedGithubUser: runtimeMeta.detectedGithubUser || null,
              onOpenRepo: () => { try { opts.onOpenRepo?.(); } catch { } },
              onOneClickStar: typeof opts.onOneClickStar === 'function'
                ? () => { try { opts.onOneClickStar?.(); } catch { } }
                : null,
              onOpenStarSettings: () => { try { opts.onOpenStarSettings?.(); } catch { } },
              onDismiss: typeof opts.onDismissStarBadge === 'function'
                ? () => { try { opts.onDismissStarBadge?.(); } catch { } }
                : null
            });
            if (starNode) communityStrip.appendChild(starNode);
          }
        } catch { }
        try {
          const portalApi = (typeof globalThis !== 'undefined' && globalThis.AGQuickIssuePrPortal)
            || (typeof window !== 'undefined' && window.AGQuickIssuePrPortal)
            || (typeof require === 'function' ? (() => { try { return require('./quick-issue-pr-portal.js'); } catch { return null; } })() : null);
          if (portalApi && typeof portalApi.buildCompactQuickPortalEl === 'function') {
            const paneW = measuredPaneWidth;
            const portalNode = portalApi.buildCompactQuickPortalEl(doc, {
              t: opts.translate,
              containerWidth: paneW,
              getRuntimeMeta: () => (typeof opts.getQuickPortalRuntimeMeta === 'function' ? (opts.getQuickPortalRuntimeMeta() || {}) : {}),
              onOpenIssue: typeof opts.onOpenQuickIssue === 'function'
                ? (url) => { try { opts.onOpenQuickIssue(url); } catch { } }
                : undefined,
              onOpenPr: typeof opts.onOpenQuickPr === 'function'
                ? (url) => { try { opts.onOpenQuickPr(url); } catch { } }
                : undefined
            });
            if (portalNode) communityStrip.appendChild(portalNode);
          }
        } catch { }
        return communityStrip;
      };

      if (canPatchExistingBottomInPlace) {
        const oldCtxBottomBody = existingPartBottom.querySelector?.('[data-testid="ag-compact-context-body-controls"]');
        if (oldCtxBottomBody) {
          replaceDirectChild(existingPartBottom, oldCtxBottomBody, ctxBottomBody);
        } else {
          existingPartBottom.insertBefore(ctxBottomBody, existingPartBottom.firstChild || null);
        }

        const existingQHdr = existingPartBottom.querySelector?.('[data-testid="ag-compact-quota-hdr"]');
        if (existingQHdr) {
          const qToggleBtn = existingQHdr.querySelector?.('.ag-cp-sec-toggle');
          if (qToggleBtn) {
            setAttrIfChanged(qToggleBtn, 'aria-expanded', quotaCollapsed ? 'false' : 'true');
            const titleSp = qToggleBtn.children?.[0];
            const caretSp = qToggleBtn.querySelector?.('.ag-cp-caret');
            if (titleSp) setTextIfChanged(titleSp, copy.sectionQuota);
            if (caretSp) setTextIfChanged(caretSp, quotaCollapsed ? '▸' : '▾');
          }
          let acctNode = existingQHdr.querySelector?.('[data-testid="ag-compact-quota-account"]');
          if (qModel?.accountDisplay) {
            if (!acctNode) {
              acctNode = mk('span', 'ag-cp-acct', qModel.accountDisplay);
              acctNode.setAttribute('data-testid', 'ag-compact-quota-account');
              existingQHdr.appendChild(acctNode);
            } else {
              setTextIfChanged(acctNode, qModel.accountDisplay);
            }
            acctNode.title = qModel.accountDisplay;
          } else if (acctNode) {
            acctNode.remove?.();
          }
        }

        const existingQList = existingPartBottom.querySelector?.('.ag-cp-q-list');
        if (existingQList) {
          populateQuotaListContainer(existingQList);
        }

        const existingFoot = existingPartBottom.querySelector?.('.ag-cp-foot');
        if (existingFoot) {
          const statusSpan = existingFoot.querySelector?.('[data-testid="ag-compact-quota-status"]');
          if (statusSpan) {
            const nextStCls = `ag-cp-foot-status is-${qModel?.statusTone || 'normal'}`;
            if (statusSpan.className !== nextStCls) statusSpan.className = nextStCls;
            setTextIfChanged(statusSpan, qModel?.statusText || copy.unknown);
          }
          const refBtn = syncQuotaRefreshBtnInPlace();
          const footLeft = existingFoot.querySelector?.('.ag-cp-foot-left');
          if (footLeft && refBtn.parentElement !== footLeft) {
            footLeft.appendChild(refBtn);
          }
          const oldStrip = existingFoot.querySelector?.('[data-testid="ag-compact-community-strip"]');
          const nextStrip = buildCommunityStripNode();
          if (nextStrip.children.length > 0) {
            if (oldStrip) replaceDirectChild(existingFoot, oldStrip, nextStrip);
            else existingFoot.appendChild(nextStrip);
          } else if (oldStrip) {
            oldStrip.remove?.();
          }
        }
        syncQuotaSubtleState();
      } else {
        partBottom.appendChild(ctxBottomBody);

        partBottom.appendChild(mk('div', 'ag-cp-sep'));
        const qHdr = mk('div', 'ag-cp-sec-hdr');
        qHdr.setAttribute('data-testid', 'ag-compact-quota-hdr');
        const qToggle = mk('button', 'ag-cp-sec-toggle');
        qToggle.type = 'button';
        qToggle.setAttribute('aria-expanded', quotaCollapsed ? 'false' : 'true');
        qToggle.appendChild(mk('span', '', copy.sectionQuota));
        qToggle.appendChild(mk('span', 'ag-cp-caret', quotaCollapsed ? '▸' : '▾'));
        qToggle.addEventListener('click', () => {
          quotaCollapsed = !quotaCollapsed;
          render(lastContextModel, lastQuotaModel, { force: true });
        });
        qHdr.appendChild(qToggle);
        if (qModel?.accountDisplay) {
          const acctNode = mk('span', 'ag-cp-acct', qModel.accountDisplay);
          acctNode.setAttribute('data-testid', 'ag-compact-quota-account');
          acctNode.title = qModel.accountDisplay;
          qHdr.appendChild(acctNode);
        }
        partBottom.appendChild(qHdr);

        const qList = mk('div', 'ag-cp-q-list');
        populateQuotaListContainer(qList);
        partBottom.appendChild(qList);

        const foot = mk('div', 'ag-cp-foot');
        const footLeft = mk('span', 'ag-cp-foot-left');
        const statusSpan = mk('span', `ag-cp-foot-status is-${qModel?.statusTone || 'normal'}`, qModel?.statusText || copy.unknown);
        statusSpan.setAttribute('data-testid', 'ag-compact-quota-status');
        footLeft.appendChild(statusSpan);
        footLeft.appendChild(mk('span', '', '·'));

        const refBtn = syncQuotaRefreshBtnInPlace();
        footLeft.appendChild(refBtn);
        foot.appendChild(footLeft);
        const communityStrip = buildCommunityStripNode();
        if (communityStrip.children.length > 0) foot.appendChild(communityStrip);
        partBottom.appendChild(foot);
      }
      }

      if (shouldBuildTop && shouldBuildBottom && !canPatchExistingBottomInPlace) {
        frag.appendChild(partTop);
        frag.appendChild(partBottom);
        if (typeof rootEl.replaceChildren === 'function') {
          rootEl.replaceChildren(frag);
        } else {
          rootEl.innerHTML = '';
          rootEl.appendChild(frag);
        }
      } else {
        if (shouldBuildTop && partTop) {
          if (existingPartTop) replaceDirectChild(rootEl, existingPartTop, partTop);
          else rootEl.insertBefore(partTop, rootEl.firstChild || null);
        }
        if (shouldBuildBottom && !canPatchExistingBottomInPlace && partBottom) {
          if (existingPartBottom) replaceDirectChild(rootEl, existingPartBottom, partBottom);
          else rootEl.appendChild(partBottom);
        }
      }
      syncQuotaSubtleState();
      if (pendingRestoreAfterViewerClose) {
        const restoreInfo = pendingRestoreAfterViewerClose;
        pendingRestoreAfterViewerClose = null;
        if (mountedScrollEl && Number.isFinite(restoreInfo.savedScrollTop)) {
          try { mountedScrollEl.scrollTop = restoreInfo.savedScrollTop; } catch { }
        }
        if (restoreInfo.triggerItemId) {
          const targetEl = rootEl.querySelector?.(`[data-cp-item-id="${String(restoreInfo.triggerItemId).replace(/"/g, '')}"]`);
          try { targetEl?.focus?.(); } catch { }
        }
      } else if (renderOpts._restoreFocusItemId) {
        const targetEl = rootEl.querySelector?.(`[data-cp-item-id="${String(renderOpts._restoreFocusItemId).replace(/"/g, '')}"]`);
        try { targetEl?.focus?.(); } catch { }
      }
      if (pinnedKey && !(ctxModel.rows || []).some(r => r.key === pinnedKey)) {
        pinnedKey = null;
      }
      const effectiveHl = highlightedKey || pinnedKey;
      if (effectiveHl) applyHighlightKey(effectiveHl);
      syncCooldownTickTimer(qModel);
      syncCacheWarmthTickTimer(ctxModel);
      syncKernelXrayTickTimer(ctxModel);
      try {
        const kxApiSync = resolveKernelXrayApi();
        if (kxApiSync && typeof kxApiSync.syncChatRunningBadge === 'function') {
          kxApiSync.syncChatRunningBadge(doc, ctxModel?.kernelXray || null);
        }
      } catch { }

      return { mounted: true, rendered: true, overviewPanel: mountedOverviewEl, scrollContainer: mountedScrollEl };
    }

    function unmount() {
      activeDesired = false;
      pendingHiddenSync = false;
      pendingData = null;
      clearRemountTimers();
      clearQuotaRefreshVisualTimers();
      persistentQuotaRefreshBtn = null;
      persistentQuotaRefreshLabel = null;
      disconnectObserver();
      clearTrackedListeners();
      acMenuOpen = false;
      acCustomEditing = false;
      acCustomComposing = false;
      highlightedKey = null;
      pinnedKey = null;
      lastRenderSig = '';
      lastSessionEquivSig = '';
      lastContentSig = '';
      lastAppliedTheme = '';
      lastTopSig = '';
      lastBottomSig = '';
      cachedHostBodyFont = null;
      lastMeasuredPaneWidth = 0;
      hasResizeMeasuredWidth = false;
      lastQuotaAccountKey = '';
      lastQuotaWindowCycles.clear();
      lastValidQuotaModelByAccount.clear();
      manuallyClosedSessions.clear();
      autoOpenAttemptedSessionKey = null;
      autoOpenCooldownUntil = 0;
      isAutoClickingOverviewToggle = false;
      if (mountedScrollEl) {
        clearOverviewNativeSlots(mountedScrollEl);
      }
      if (rootEl) {
        try { rootEl.removeAttribute?.('data-ag-split-flow'); } catch { }
        try { rootEl.remove(); } catch { }
      }
      removeDuplicateInstances(null);
      mountedScrollEl = null;
      mountedOverviewEl = null;
      seenTopbarHostEl = null;
    }

    function dispose() {
      disposed = true;
      unmount();
      rootEl = null;
    }

    function resumeVisible(resumeOpts = {}) {
      if (disposed || explicitHidden || isHiddenNow()) {
        return { resumed: false, rendered: false };
      }
      if (pendingData) {
        const nextPending = pendingData;
        pendingData = null;
        pendingHiddenSync = false;
        const res = render(nextPending.ctxModel, nextPending.qModel, {
          ...(nextPending.renderOpts || {}),
          ...(resumeOpts || {})
        });
        return { resumed: true, ...res };
      }
      if (pendingHiddenSync) {
        flushPendingHiddenSync();
        return { resumed: true, rendered: false };
      }
      return { resumed: false, rendered: false };
    }

    function setVisible(visible, resumeOpts = {}) {
      const nextHidden = !visible;
      explicitHidden = nextHidden;
      if (nextHidden) {
        clearCooldownTickTimer();
        clearCacheWarmthTickTimer();
        clearKernelXrayTickTimer();
        clearRemountBurstTimer();
        stopRemountWatch();
        return { visible: false, rendered: false };
      }
      const res = resumeVisible(resumeOpts);
      return { visible: true, ...res };
    }

    function getState() {
      return {
        mounted: Boolean(rootEl && rootEl.isConnected),
        overviewConnected: Boolean(mountedOverviewEl && mountedOverviewEl.isConnected),
        scrollContainerConnected: Boolean(mountedScrollEl && mountedScrollEl.isConnected),
        observerActive: Boolean(observer),
        remountWakeObserverActive: Boolean(remountWakeObserver),
        trackedListenerCount: activeListeners.size,
        remountTimerActive: Boolean(remountWatchTimer || remountBurstTimer || cooldownTickTimer || cacheWarmthTickTimer || kernelXrayTickTimer),
        remountWatchActive: Boolean(remountWatchTimer),
        remountWatchSleeping,
        remountWatchAttempts,
        remountBurstActive: Boolean(remountBurstTimer),
        remountProbeCount,
        remountTypingDeferCount,
        remountBurstStepCount,
        instanceCount: doc?.querySelectorAll ? doc.querySelectorAll(`[data-ag-compact-right-pane="true"]`).length : 0,
        themeInPlaceCount,
        lastAppliedTheme,
        lastContextModel,
        lastQuotaModel,
        hasPendingData: Boolean(pendingData),
        pendingHiddenSync,
        isHidden: Boolean(explicitHidden || isHiddenNow()),
        liteModeActive: isLiteModeNow(),
        hiddenSkipCount,
        equivSkipCount,
        domRebuildCount
      };
    }

    return {
      render,
      update: render,
      setVisible,
      resumeVisible,
      syncLiteMode: syncRootLiteModeState,
      setTheme: applyThemeInPlace,
      setSyncing,
      ensureRootMounted,
      setAutoOpenOverview,
      getHostElement: () => (rootEl && rootEl.isConnected ? rootEl : null),
      nudgeRemount: scheduleFastRemountBurst,
      openContextItem: openContextFileItem,
      closeContextItem: closeContextFileViewer,
      getFileViewerState: () => fileViewerCtrl.getState(),
      unmount,
      dispose,
      destroy: dispose,
      getState,
      getListenerStats() {
        return {
          observerCount: (observer ? 1 : 0) + (remountWakeObserver ? 1 : 0) + (liteModeObserver ? 1 : 0),
          listenerCount: activeListeners.size,
          timerCount: (remountWatchTimer ? 1 : 0) + (remountBurstTimer ? 1 : 0) + (cooldownTickTimer ? 1 : 0) + (cacheWarmthTickTimer ? 1 : 0) + (kernelXrayTickTimer ? 1 : 0) + (quotaRefreshTurnTimer ? 1 : 0) + (quotaRefreshDoneTimer ? 1 : 0) + (scrollObsRaf !== null ? 1 : 0) + (scrollObsFallbackTimer ? 1 : 0),
          mounted: Boolean(rootEl && rootEl.isConnected)
        };
      }
    };
  }

  function createCompactTopbarController(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    let hostEl = null;
    let disposed = false;
    let lastSig = '';
    const activeListeners = new Set();

    function ensureStyle() {
      if (!doc || !doc.head) return;
      let st = doc.getElementById?.(COMPACT_TOPBAR_STYLE_ID);
      if (st) {
        if (st.textContent !== COMPACT_TOPBAR_CSS) st.textContent = COMPACT_TOPBAR_CSS;
        return;
      }
      st = doc.createElement('style');
      st.id = COMPACT_TOPBAR_STYLE_ID;
      st.setAttribute('data-ag-ws-owned', 'true');
      st.textContent = COMPACT_TOPBAR_CSS;
      doc.head.appendChild(st);
    }

    function clearListeners() {
      for (const rec of Array.from(activeListeners)) {
        try { rec.target.removeEventListener(rec.type, rec.fn, rec.options); } catch { }
      }
      activeListeners.clear();
    }

    function render(anchorInfo, ctxModel, qModel) {
      if (disposed || !doc) return { mounted: false };
      if (!anchorInfo || !anchorInfo.parent) {
        unmount();
        return { mounted: false };
      }
      ensureStyle();
      const lang = resolveLang(ctxModel?.lang || qModel?.lang || 'zh-CN');
      const copy = getCopy(lang);
      const theme = ctxModel?.theme === 'light' ? 'light' : 'dark';

      if (!hostEl) {
        hostEl = doc.createElement('div');
        hostEl.id = COMPACT_TOPBAR_HOST_ID;
        hostEl.setAttribute('data-ag-compact-topbar', 'true');
        hostEl.setAttribute('data-ag-ws-owned', 'true');
        hostEl.setAttribute('data-testid', 'ag-compact-topbar-strip');
      }
      setAttrIfChanged(hostEl, 'data-theme', theme);

      const alreadyMountedInAnchor = Boolean(hostEl.isConnected && hostEl.parentElement === anchorInfo.parent);
      if (!alreadyMountedInAnchor) {
        const stale = Array.from(doc.querySelectorAll?.(`[data-ag-compact-topbar="true"], #${COMPACT_TOPBAR_HOST_ID}`) || []);
        for (const n of stale) {
          if (n && n !== hostEl) {
            try { n.remove(); } catch { }
          }
        }
        try {
          if (anchorInfo.beforeNode && anchorInfo.beforeNode.parentElement === anchorInfo.parent) {
            anchorInfo.parent.insertBefore(hostEl, anchorInfo.beforeNode);
          } else {
            anchorInfo.parent.appendChild(hostEl);
          }
        } catch {
          return { mounted: false };
        }
      }

      const w5 = qModel?.windows?.find?.(w => w.windowKey === '5h') || null;
      const w7 = qModel?.windows?.find?.(w => w.windowKey === 'weekly') || null;
      const wShared = (!w5 && !w7) ? (qModel?.windows?.find?.(w => w.isEnterpriseShared) || null) : null;
      const ctxPctTxt = ctxModel?.usedPct !== null && ctxModel?.usedPct !== undefined
        ? formatPctDisplay(ctxModel.usedPct, { lang, usedTokens: ctxModel.usedTokens, limitTokens: ctxModel.limitTokens })
        : copy.unknown;
      const ctxTone = ctxModel?.forecast?.isNearWindowHardCap
        ? 'bad'
        : (ctxModel?.forecast?.isNearCompaction ? 'warn' : 'normal');
      const q5Txt = wShared ? wShared.pctText : (w5 ? `${copy.quota5h} ${w5.pctText}` : `${copy.quota5h} ${copy.unknown}`);
      const q7Txt = wShared ? '' : (w7 ? `${copy.quota7d} ${w7.pctText}` : `${copy.quota7d} ${copy.unknown}`);
      const isClaudeTop = Boolean(qModel?.isClaudePool);
      const q5Tone = wShared ? (wShared.tone || 'ok') : ((isClaudeTop && w5?.tone === 'ok') ? 'claude' : (w5?.tone || 'unknown'));
      const q7Tone = (isClaudeTop && w7?.tone === 'ok') ? 'claude' : (w7?.tone || 'unknown');
      const q5ColorDark = wShared ? (wShared.barColors?.dark || wShared.barColor || '') : (w5?.hasData ? (w5.barColors?.dark || w5.barColor || '') : '');
      const q5ColorLight = wShared ? (wShared.barColors?.light || wShared.barColor || '') : (w5?.hasData ? (w5.barColors?.light || w5.barColor || '') : '');
      const q7ColorDark = w7?.hasData ? (w7.barColors?.dark || w7.barColor || '') : '';
      const q7ColorLight = w7?.hasData ? (w7.barColors?.light || w7.barColor || '') : '';
      const q5Color = theme === 'light' ? q5ColorLight : q5ColorDark;
      const q7Color = theme === 'light' ? q7ColorLight : q7ColorDark;
      const overviewMounted = opts.isRightPaneMounted ? Boolean(opts.isRightPaneMounted()) : true;

      const sig = `${lang}|${theme}|${ctxPctTxt}|${ctxTone}|${isClaudeTop ? 'claude' : 'gemini'}|${qModel?.poolTitle || ''}|${q5Txt}|${q5Tone}|${q5Color}|${q7Txt}|${q7Tone}|${q7Color}|${overviewMounted ? 1 : 0}`;
      if (sig === lastSig && hostEl.childElementCount > 0) {
        return { mounted: true, skipped: true };
      }
      lastSig = sig;
      clearListeners();

      const mk = (tag, cls, txt) => {
        const el = doc.createElement(tag);
        if (cls) el.className = cls;
        if (txt !== undefined && txt !== null) el.textContent = String(txt);
        return el;
      };

      const frag = doc.createDocumentFragment();

      const ctxBtn = mk('button', 'ag-ctb-btn');
      ctxBtn.type = 'button';
      ctxBtn.setAttribute('data-testid', 'ag-compact-topbar-context');
      ctxBtn.title = `${copy.topbarContextLabel}: ${formatTokensDisplay(ctxModel?.usedTokens, lang)} / ${formatTokensDisplay(ctxModel?.limitTokens, lang)}`;
      const dot = mk('span', 'ag-ctb-dot');
      const dotPalKey = ctxTone === 'warn' ? 'warn' : (ctxTone === 'bad' ? 'bad' : 'messages');
      dot.style.backgroundColor = COMPACT_PALETTE[theme][dotPalKey];
      dot.setAttribute('data-cp-pal-key', dotPalKey);
      ctxBtn.appendChild(dot);
      ctxBtn.appendChild(mk('span', '', copy.topbarContextLabel));
      ctxBtn.appendChild(mk('span', `ag-ctb-val${ctxTone !== 'normal' ? ` is-${ctxTone}` : ''}`, ctxPctTxt));
      const onCtxClick = () => { try { opts.onClickContext?.(); } catch { } };
      ctxBtn.addEventListener('click', onCtxClick);
      activeListeners.add({ target: ctxBtn, type: 'click', fn: onCtxClick });
      frag.appendChild(ctxBtn);

      frag.appendChild(mk('span', 'ag-ctb-sep'));

      const quotaBtn = mk('button', 'ag-ctb-btn');
      quotaBtn.type = 'button';
      quotaBtn.setAttribute('data-testid', 'ag-compact-topbar-quota');
      quotaBtn.setAttribute('data-pool-theme', isClaudeTop ? 'claude' : 'gemini');
      const tipExtra = [w5?.forecast?.inlineText, w7?.forecast?.inlineText].filter(Boolean).join(' · ');
      quotaBtn.title = `${qModel?.poolTitle || 'Gemini'}${tipExtra ? ` · ${tipExtra}` : ''}${qModel?.statusText ? ` · ${qModel.statusText}` : ''}`;
      if (isClaudeTop) {
        const cDot = mk('span', 'ag-ctb-dot');
        cDot.style.backgroundColor = theme === 'light' ? '#EA580C' : '#FB923C';
        cDot.setAttribute('data-cp-q-color-dark', '#FB923C');
        cDot.setAttribute('data-cp-q-color-light', '#EA580C');
        cDot.setAttribute('data-cp-q-color-prop', 'backgroundColor');
        quotaBtn.appendChild(cDot);
        quotaBtn.appendChild(mk('span', 'ag-ctb-pool-tag', 'Claude'));
      }
      const q5ValEl = mk('span', `ag-ctb-val is-${q5Tone}`, q5Txt);
      if (q5Color) {
        q5ValEl.style.color = q5Color;
        q5ValEl.setAttribute('data-cp-q-color-dark', q5ColorDark || q5Color);
        q5ValEl.setAttribute('data-cp-q-color-light', q5ColorLight || q5Color);
        q5ValEl.setAttribute('data-cp-q-color-prop', 'color');
      }
      quotaBtn.appendChild(q5ValEl);
      if (q7Txt) {
        quotaBtn.appendChild(mk('span', '', '·'));
        const q7ValEl = mk('span', `ag-ctb-val is-${q7Tone}`, q7Txt);
        if (q7Color) {
          q7ValEl.style.color = q7Color;
          q7ValEl.setAttribute('data-cp-q-color-dark', q7ColorDark || q7Color);
          q7ValEl.setAttribute('data-cp-q-color-light', q7ColorLight || q7Color);
          q7ValEl.setAttribute('data-cp-q-color-prop', 'color');
        }
        quotaBtn.appendChild(q7ValEl);
      }
      const onQuotaClick = () => { try { opts.onClickQuota?.(); } catch { } };
      quotaBtn.addEventListener('click', onQuotaClick);
      activeListeners.add({ target: quotaBtn, type: 'click', fn: onQuotaClick });
      frag.appendChild(quotaBtn);

      if (!overviewMounted) {
        frag.appendChild(mk('span', 'ag-ctb-sep'));
        const fullBtn = mk('button', 'ag-ctb-btn ag-ctb-full', copy.topbarFullBtn);
        fullBtn.type = 'button';
        fullBtn.setAttribute('data-testid', 'ag-compact-topbar-switch-full');
        fullBtn.title = copy.topbarFullTitle;
        const onFullPointerDown = () => {
          try { fullBtn.setAttribute('data-pressing', 'true'); } catch { }
        };
        const onFullMouseDown = (ev) => { ev?.preventDefault?.(); };
        const onFullReleasePress = () => {
          try { fullBtn.removeAttribute('data-pressing'); } catch { }
        };
        const onFullClick = () => {
          onFullReleasePress();
          try { fullBtn?.blur?.(); } catch { }
          try { opts.onSwitchToFull?.(); } catch { }
        };
        fullBtn.addEventListener('pointerdown', onFullPointerDown);
        fullBtn.addEventListener('mousedown', onFullMouseDown);
        fullBtn.addEventListener('pointerup', onFullReleasePress);
        fullBtn.addEventListener('pointerleave', onFullReleasePress);
        fullBtn.addEventListener('pointercancel', onFullReleasePress);
        fullBtn.addEventListener('blur', onFullReleasePress);
        fullBtn.addEventListener('click', onFullClick);
        activeListeners.add({ target: fullBtn, type: 'pointerdown', fn: onFullPointerDown });
        activeListeners.add({ target: fullBtn, type: 'mousedown', fn: onFullMouseDown });
        activeListeners.add({ target: fullBtn, type: 'pointerup', fn: onFullReleasePress });
        activeListeners.add({ target: fullBtn, type: 'pointerleave', fn: onFullReleasePress });
        activeListeners.add({ target: fullBtn, type: 'pointercancel', fn: onFullReleasePress });
        activeListeners.add({ target: fullBtn, type: 'blur', fn: onFullReleasePress });
        activeListeners.add({ target: fullBtn, type: 'click', fn: onFullClick });
        frag.appendChild(fullBtn);
      }

      if (typeof hostEl.replaceChildren === 'function') hostEl.replaceChildren(frag);
      else { hostEl.innerHTML = ''; hostEl.appendChild(frag); }
      return { mounted: true, rendered: true };
    }

    function setTheme(nextTheme) {
      if (disposed || !hostEl || hostEl.childElementCount === 0) return false;
      const theme = nextTheme === 'light' ? 'light' : 'dark';
      const pal = COMPACT_PALETTE[theme];
      setAttrIfChanged(hostEl, 'data-theme', theme);
      if (typeof hostEl.querySelectorAll === 'function') {
        const palNodes = hostEl.querySelectorAll('[data-cp-pal-key]');
        for (let i = 0; i < palNodes.length; i++) {
          const n = palNodes[i];
          const pk = n.getAttribute?.('data-cp-pal-key') || '';
          const col = pal[pk];
          if (col && n.style) n.style.backgroundColor = col;
        }
        const qNodes = hostEl.querySelectorAll('[data-cp-q-color-dark]');
        for (let i = 0; i < qNodes.length; i++) {
          const n = qNodes[i];
          const col = n.getAttribute?.(theme === 'light' ? 'data-cp-q-color-light' : 'data-cp-q-color-dark') || '';
          const prop = n.getAttribute?.('data-cp-q-color-prop') || 'color';
          if (col && n.style) n.style[prop] = col;
        }
      }
      if (lastSig) {
        const parts = lastSig.split('|');
        if (parts.length > 1) {
          parts[1] = theme;
          lastSig = parts.join('|');
        }
      }
      return true;
    }

    function unmount() {
      clearListeners();
      lastSig = '';
      if (hostEl) {
        try { hostEl.remove(); } catch { }
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        for (const n of Array.from(doc.querySelectorAll(`[data-ag-compact-topbar="true"], #${COMPACT_TOPBAR_HOST_ID}`))) {
          try { n.remove(); } catch { }
        }
      }
    }

    function dispose() {
      disposed = true;
      unmount();
      hostEl = null;
    }

    return {
      render,
      setTheme,
      unmount,
      dispose,
      getListenerStats() {
        return {
          listenerCount: activeListeners.size,
          mounted: Boolean(hostEl && hostEl.isConnected)
        };
      }
    };
  }

  function normalizeFocusedSlotToken(raw) {
    let val = String(raw ?? '').trim();
    if (!val) return '';
    try { val = decodeURIComponent(val); } catch { }
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1).trim();
    }
    return val;
  }

  function readLiveRouterLocation(win) {
    if (!win || typeof win !== 'object') return null;
    try {
      const routers = [win.__TSR_ROUTER__, win.__TANSTACK_ROUTER__];
      for (const router of routers) {
        if (!router || typeof router !== 'object') continue;
        const st = (router.state && typeof router.state === 'object') ? router.state : null;
        const loc = st?.pendingBuiltLocation
          || router.pendingBuiltLocation
          || st?.pendingLocation
          || st?.location
          || st?.resolvedLocation
          || null;
        if (loc && typeof loc === 'object') return loc;
      }
      if (win.__agRouterLocation && typeof win.__agRouterLocation === 'object') {
        return win.__agRouterLocation;
      }
    } catch { }
    return null;
  }

  function parseOverviewSplitFocusRoute(doc) {
    const win = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const routerLoc = readLiveRouterLocation(win);
    const pathname = String(
      (routerLoc && typeof routerLoc.pathname === 'string' && routerLoc.pathname)
        ? routerLoc.pathname
        : (win?.location?.pathname || '')
    );
    let focusedSlot = '';
    if (routerLoc && routerLoc.search && typeof routerLoc.search === 'object' && !Array.isArray(routerLoc.search)) {
      focusedSlot = normalizeFocusedSlotToken(routerLoc.search.focused);
    }
    if (!focusedSlot) {
      let hrefSearch = '';
      if (typeof routerLoc?.href === 'string' && routerLoc.href.includes('?')) {
        const tail = routerLoc.href.slice(routerLoc.href.indexOf('?'));
        const hashIdx = tail.indexOf('#');
        hrefSearch = hashIdx >= 0 ? tail.slice(0, hashIdx) : tail;
      }
      const searchStr = typeof routerLoc?.searchStr === 'string' && routerLoc.searchStr
        ? routerLoc.searchStr
        : (typeof routerLoc?.search === 'string' && routerLoc.search
          ? routerLoc.search
          : (hrefSearch || String(win?.location?.search || '')));
      if (searchStr) {
        try {
          const sp = new URLSearchParams(searchStr.startsWith('?') ? searchStr.slice(1) : searchStr);
          focusedSlot = normalizeFocusedSlotToken(sp.get('focused'));
        } catch {
          const m = searchStr.match(/(?:^|[?&])focused=([^&#]+)/);
          if (m && m[1]) focusedSlot = normalizeFocusedSlotToken(m[1]);
        }
      }
    }
    let slots = [];
    const pathMatch = pathname.match(/\/c\/([^/?#]+)/i);
    if (pathMatch && pathMatch[1]) {
      let seg = pathMatch[1];
      try { seg = decodeURIComponent(seg); } catch { }
      if (seg.includes('+')) {
        slots = seg.split('+').map(normalizeFocusedSlotToken).filter(Boolean);
      } else {
        const single = normalizeFocusedSlotToken(seg);
        if (single) slots = [single];
      }
    }
    const targetSlotIndex = focusedSlot ? slots.indexOf(focusedSlot) : -1;
    return { slots, focusedSlot, targetSlotIndex };
  }

  function collectExclusiveAncestors(btn, allButtons, doc, maxSteps = 24) {
    const chain = [];
    let cur = btn;
    let steps = 0;
    while (cur && cur !== doc && cur !== doc?.body && cur !== doc?.documentElement && steps < maxSteps) {
      const contained = allButtons.filter((other) => cur === other || cur.contains?.(other));
      if (contained.length > 1) break;
      chain.push(cur);
      cur = cur.parentElement || cur.parentNode || cur.host || null;
      steps += 1;
    }
    return chain;
  }

  function getButtonHorizontalMetrics(btn, index) {
    let left = Number.NEGATIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    if (typeof btn?.getBoundingClientRect === 'function') {
      try {
        const r = btn.getBoundingClientRect();
        if (r && Number.isFinite(Number(r.left))) {
          left = Number(r.left);
          right = Number.isFinite(Number(r.right))
            ? Number(r.right)
            : (left + (Number.isFinite(Number(r.width)) ? Number(r.width) : 0));
        }
      } catch { }
    }
    return { btn, index, left, right };
  }

  function pickRightmostToggleButton(buttons) {
    if (!buttons || buttons.length === 0) return null;
    if (buttons.length === 1) return buttons[0];
    const scored = buttons.map((btn, index) => getButtonHorizontalMetrics(btn, index));
    scored.sort((a, b) => {
      if (b.right !== a.right) return b.right - a.right;
      if (b.left !== a.left) return b.left - a.left;
      return b.index - a.index;
    });
    return scored[0].btn;
  }

  function nodeMatchesSlotToken(node, focusedSlot) {
    if (!node || !focusedSlot || typeof node.getAttribute !== 'function') return false;
    for (const attr of ['data-pane-id', 'data-cascade-id', 'data-conversation-id', 'data-session-id']) {
      const val = normalizeFocusedSlotToken(node.getAttribute(attr));
      if (val && val === focusedSlot) return true;
    }
    if (focusedSlot === '_new' && node.classList?.contains?.('agy-home')) return true;
    return false;
  }

  function selectPreferredOverviewToggleButton(doc, visibleButtons) {
    if (visibleButtons.length <= 1) return visibleButtons[0] || null;

    const activeEl = resolveDeepActiveElement(doc);
    if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement) {
      const directHit = visibleButtons.find((btn) => btn === activeEl || btn.contains?.(activeEl));
      if (directHit) return directHit;

      let ancestor = activeEl.parentElement || activeEl.parentNode || activeEl.host || null;
      let steps = 0;
      while (ancestor && ancestor !== doc.body && ancestor !== doc.documentElement && ancestor !== doc && steps < 48) {
        const contained = visibleButtons.filter((btn) => ancestor.contains?.(btn));
        if (contained.length === 1) return contained[0];
        if (contained.length > 1) break;
        ancestor = ancestor.parentElement || ancestor.parentNode || ancestor.host || null;
        steps += 1;
      }
    }

    const exclusiveMap = new Map();
    for (const btn of visibleButtons) {
      exclusiveMap.set(btn, collectExclusiveAncestors(btn, visibleButtons, doc, 24));
    }

    const markerHits = [];
    for (const btn of visibleButtons) {
      const chain = exclusiveMap.get(btn) || [];
      let hit = false;
      for (const anc of chain) {
        if (hasActiveFocusMarker(anc)) {
          hit = true;
          break;
        }
      }
      if (!hit && chain.length > 0) {
        const outerScope = chain[chain.length - 1];
        if (typeof outerScope?.querySelectorAll === 'function') {
          const innerFocused = Array.from(outerScope.querySelectorAll(
            '[data-focused="true"], [data-pane-active="true"], [data-active-pane="true"]'
          ) || []);
          if (innerFocused.some((el) => el && el !== btn && !el.closest?.('#ag-compact-right-pane-root, [data-ag-ws-owned]'))) {
            hit = true;
          }
        }
      }
      if (hit) markerHits.push(btn);
    }
    if (markerHits.length > 0) return pickRightmostToggleButton(markerHits);

    const routeInfo = parseOverviewSplitFocusRoute(doc);
    if (routeInfo.focusedSlot) {
      const tokenHits = [];
      for (const btn of visibleButtons) {
        const chain = exclusiveMap.get(btn) || [];
        let matchedToken = false;
        for (const anc of chain) {
          if (nodeMatchesSlotToken(anc, routeInfo.focusedSlot)) {
            matchedToken = true;
            break;
          }
        }
        if (!matchedToken && chain.length > 0) {
          const outerScope = chain[chain.length - 1];
          if (typeof outerScope?.querySelectorAll === 'function') {
            const scopedTagged = Array.from(outerScope.querySelectorAll(
              '[data-pane-id], [data-cascade-id], [data-conversation-id], [data-session-id], .agy-home'
            ) || []);
            if (scopedTagged.some((el) => nodeMatchesSlotToken(el, routeInfo.focusedSlot))) {
              matchedToken = true;
            }
          }
        }
        if (matchedToken) tokenHits.push(btn);
      }
      if (tokenHits.length === 1) return tokenHits[0];
      if (tokenHits.length > 1) return pickRightmostToggleButton(tokenHits);

      if (routeInfo.slots.length >= 2 && routeInfo.targetSlotIndex >= 0) {
        const byLeft = visibleButtons
          .map((btn, index) => getButtonHorizontalMetrics(btn, index))
          .sort((a, b) => {
            if (a.left !== b.left) return a.left - b.left;
            return a.index - b.index;
          });
        if (routeInfo.targetSlotIndex < byLeft.length) {
          return byLeft[routeInfo.targetSlotIndex].btn;
        }
      }
    }

    const panels = Array.from(doc.querySelectorAll?.('[data-testid="overview-panel"]') || []);
    const visiblePanels = panels.filter(isVisibleElement);
    const preferredPanel = selectPreferredOverviewPanel(doc, visiblePanels);
    if (preferredPanel) {
      let ancestor = preferredPanel.parentElement || preferredPanel.parentNode || preferredPanel.host || null;
      let steps = 0;
      while (ancestor && ancestor !== doc.body && ancestor !== doc.documentElement && ancestor !== doc && steps < 48) {
        const contained = visibleButtons.filter((btn) => ancestor.contains?.(btn));
        if (contained.length === 1) return contained[0];
        if (contained.length > 1) break;
        ancestor = ancestor.parentElement || ancestor.parentNode || ancestor.host || null;
        steps += 1;
      }
    }

    return pickRightmostToggleButton(visibleButtons);
  }

  function findOverviewToggleButton(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const candidates = Array.from(doc.querySelectorAll('button, [role="button"]'));
    const visibleButtons = [];
    for (const btn of candidates) {
      if (!btn || btn.id === OVERVIEW_MODE_TOGGLE_ID) continue;
      if (btn.closest?.('[data-ag-ws-owned], #ag-context-meter, #ag-compact-right-pane-root, #ag-compact-topbar-strip-host')) continue;
      const meta = [
        btn.getAttribute?.('aria-label') || '',
        btn.getAttribute?.('title') || '',
        btn.getAttribute?.('data-testid') || '',
        btn.hasAttribute?.('data-overview-panel-toggle') ? 'data-overview-panel-toggle' : '',
        btn.getAttribute?.('data-overview-panel-toggle') || ''
      ].join(' ');
      if (!/切换概览面板|切換概覽面板|toggle overview|overview panel|overview-panel-overview-toggle|toggle-overview-panel|data-overview-panel-toggle/i.test(meta)) continue;
      if (btn.hidden || btn.getAttribute?.('aria-hidden') === 'true' || !isVisibleElement(btn)) continue;
      if (typeof btn.getBoundingClientRect === 'function') {
        const r = btn.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.left < 220 && r.width > 0) continue;
      }
      if (btn.parentElement) visibleButtons.push(btn);
    }
    if (visibleButtons.length === 0) return null;
    if (visibleButtons.length === 1) return visibleButtons[0];
    return selectPreferredOverviewToggleButton(doc, visibleButtons);
  }

  function isWindowControlNode(el) {
    if (!el) return false;
    const meta = [
      el.getAttribute?.('aria-label') || '',
      el.getAttribute?.('title') || '',
      el.getAttribute?.('data-testid') || '',
      el.className || ''
    ].join(' ');
    return /最小化|最大化|还原窗口|恢复窗口|关闭窗口|minimize|maximize|unmaximize|restore\s*window|close\s*window|window-control|titlebar-controls|titlebar-min|titlebar-max|titlebar-close|titlebar-restore|traffic-lights/i.test(meta);
  }

  function isExcludedToolbarAncestor(el) {
    let cur = el;
    while (cur) {
      if (cur.nodeType === 9) break;
      const tag = String(cur.tagName || '').toUpperCase();
      if (tag === 'NAV' || tag === 'ASIDE') return true;
      if (
        cur.hasAttribute?.('data-ag-ws-owned')
        || cur.id === 'ag-context-meter'
        || cur.id === 'ag-compact-right-pane-root'
        || cur.id === 'ag-compact-topbar-strip-host'
        || cur.id === 'ag-om-main-capsule-host'
        || cur.id === 'ag-classic-topbar-strip-host'
      ) return true;
      const tid = String(cur.getAttribute?.('data-testid') || '');
      const cls = String(cur.className || '');
      if (/(sidebar|window-controls|titlebar-controls|traffic-lights)/i.test(`${tid} ${cls}`)) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function selectPreferredFallbackToolbarCandidate(doc, candidates) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0];

    const exclusiveMap = new Map();
    for (const cand of candidates) {
      exclusiveMap.set(cand, collectExclusiveAncestors(cand, candidates, doc, 24));
    }

    const activeEl = resolveDeepActiveElement(doc);
    if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement && !isExcludedToolbarAncestor(activeEl)) {
      const directHit = candidates.find((cand) => cand === activeEl || cand.contains?.(activeEl));
      if (directHit) return directHit;

      let ancestor = activeEl.parentElement || activeEl.parentNode || activeEl.host || null;
      let steps = 0;
      while (ancestor && ancestor !== doc.body && ancestor !== doc.documentElement && ancestor !== doc && steps < 48) {
        const contained = candidates.filter((cand) => ancestor.contains?.(cand));
        if (contained.length === 1) return contained[0];
        if (contained.length > 1) break;
        ancestor = ancestor.parentElement || ancestor.parentNode || ancestor.host || null;
        steps += 1;
      }
    }

    const pickByRouteOrRightmost = (pool) => {
      if (pool.length === 1) return pool[0];
      const routeInfo = parseOverviewSplitFocusRoute(doc);
      if (routeInfo.focusedSlot) {
        const tokenHits = [];
        for (const cand of pool) {
          const chain = exclusiveMap.get(cand) || [];
          let matchedToken = false;
          for (const anc of chain) {
            if (nodeMatchesSlotToken(anc, routeInfo.focusedSlot)) {
              matchedToken = true;
              break;
            }
          }
          if (!matchedToken && chain.length > 0) {
            const outerScope = chain[chain.length - 1];
            if (typeof outerScope?.querySelectorAll === 'function') {
              const scopedTagged = Array.from(outerScope.querySelectorAll(
                '[data-pane-id], [data-cascade-id], [data-conversation-id], [data-session-id], .agy-home'
              ) || []);
              if (scopedTagged.some((el) => nodeMatchesSlotToken(el, routeInfo.focusedSlot))) {
                matchedToken = true;
              }
            }
          }
          if (matchedToken) tokenHits.push(cand);
        }
        if (tokenHits.length === 1) return tokenHits[0];
        if (tokenHits.length > 1) return pickRightmostToggleButton(tokenHits);

        if (routeInfo.slots.length >= 2 && routeInfo.targetSlotIndex >= 0) {
          const byLeft = candidates
            .map((cand, index) => getButtonHorizontalMetrics(cand, index))
            .sort((a, b) => {
              const aHas = Number.isFinite(a.left);
              const bHas = Number.isFinite(b.left);
              if (aHas && bHas && a.left !== b.left) return a.left - b.left;
              return a.index - b.index;
            });
          if (routeInfo.targetSlotIndex < byLeft.length) {
            const slotMatch = byLeft[routeInfo.targetSlotIndex].btn;
            if (pool.includes(slotMatch)) return slotMatch;
          }
        }
      }
      return pickRightmostToggleButton(pool);
    };

    const markerHits = [];
    for (const cand of candidates) {
      const chain = exclusiveMap.get(cand) || [];
      let hit = false;
      for (const anc of chain) {
        if (hasActiveFocusMarker(anc)) {
          hit = true;
          break;
        }
      }
      if (!hit && chain.length > 0) {
        const outerScope = chain[chain.length - 1];
        if (typeof outerScope?.querySelectorAll === 'function') {
          const innerFocused = Array.from(outerScope.querySelectorAll(
            '[data-testid="conversation-view"][data-focused="true"], [data-focused="true"], [data-pane-active="true"], [data-active-pane="true"]'
          ) || []);
          if (innerFocused.some((el) => el && el !== cand && !el.closest?.('#ag-compact-right-pane-root, [data-ag-ws-owned]'))) {
            hit = true;
          }
        }
      }
      if (hit) markerHits.push(cand);
    }
    if (markerHits.length > 0) return pickByRouteOrRightmost(markerHits);

    const routeInfo = parseOverviewSplitFocusRoute(doc);
    if (routeInfo.focusedSlot) {
      const tokenHits = [];
      for (const cand of candidates) {
        const chain = exclusiveMap.get(cand) || [];
        let matchedToken = false;
        for (const anc of chain) {
          if (nodeMatchesSlotToken(anc, routeInfo.focusedSlot)) {
            matchedToken = true;
            break;
          }
        }
        if (!matchedToken && chain.length > 0) {
          const outerScope = chain[chain.length - 1];
          if (typeof outerScope?.querySelectorAll === 'function') {
            const scopedTagged = Array.from(outerScope.querySelectorAll(
              '[data-pane-id], [data-cascade-id], [data-conversation-id], [data-session-id], .agy-home'
            ) || []);
            if (scopedTagged.some((el) => nodeMatchesSlotToken(el, routeInfo.focusedSlot))) {
              matchedToken = true;
            }
          }
        }
        if (matchedToken) tokenHits.push(cand);
      }
      if (tokenHits.length === 1) return tokenHits[0];
      if (tokenHits.length > 1) return pickRightmostToggleButton(tokenHits);

      if (routeInfo.slots.length >= 2 && routeInfo.targetSlotIndex >= 0) {
        const byLeft = candidates
          .map((cand, index) => getButtonHorizontalMetrics(cand, index))
          .sort((a, b) => {
            const aHas = Number.isFinite(a.left);
            const bHas = Number.isFinite(b.left);
            if (aHas && bHas && a.left !== b.left) return a.left - b.left;
            return a.index - b.index;
          });
        if (routeInfo.targetSlotIndex < byLeft.length) {
          return byLeft[routeInfo.targetSlotIndex].btn;
        }
      }
    }

    const panels = Array.from(doc.querySelectorAll?.('[data-testid="overview-panel"]') || []);
    const visiblePanels = panels.filter(isVisibleElement);
    const preferredPanel = selectPreferredOverviewPanel(doc, visiblePanels);
    if (preferredPanel) {
      let ancestor = preferredPanel.parentElement || preferredPanel.parentNode || preferredPanel.host || null;
      let steps = 0;
      while (ancestor && ancestor !== doc.body && ancestor !== doc.documentElement && ancestor !== doc && steps < 48) {
        const contained = candidates.filter((cand) => ancestor.contains?.(cand));
        if (contained.length === 1) return contained[0];
        if (contained.length > 1) break;
        ancestor = ancestor.parentElement || ancestor.parentNode || ancestor.host || null;
        steps += 1;
      }
    }

    return pickRightmostToggleButton(candidates);
  }

  function findFallbackToolbarAnchor(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;

    const isVisibleInTopRightZone = (el) => {
      if (!el || el.hidden || el.getAttribute?.('aria-hidden') === 'true') return false;
      if (typeof el.getBoundingClientRect === 'function') {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return false;
        if (r.left < 220 && r.width > 0) return false;
        if (r.top > 120 && r.height > 0) return false;
      }
      return true;
    };

    const resolveBeforeWindowControl = (container) => {
      if (!container) return null;
      for (const ch of Array.from(container.children || [])) {
        if (!ch || ch.id === OVERVIEW_MODE_TOGGLE_ID) continue;
        if (isWindowControlNode(ch)) return ch;
      }
      return null;
    };

    const toolbars = Array.from(doc.querySelectorAll('[data-testid="pane-titlebar-toolbar"]'));
    const validToolbars = [];
    for (const tb of toolbars) {
      if (!tb || tb === doc.body || tb === doc.documentElement) continue;
      if (isExcludedToolbarAncestor(tb)) continue;
      if (!isVisibleInTopRightZone(tb)) continue;
      validToolbars.push(tb);
    }
    if (validToolbars.length > 0) {
      const chosenToolbar = selectPreferredFallbackToolbarCandidate(doc, validToolbars);
      if (chosenToolbar) {
        return {
          parent: chosenToolbar,
          beforeNode: resolveBeforeWindowControl(chosenToolbar),
          kind: 'pane-titlebar-toolbar'
        };
      }
    }

    const headerCandidates = Array.from(doc.querySelectorAll('header, [role="banner"]'));
    const clusterParents = [];
    const seenClusterParents = new Set();
    for (const hdr of headerCandidates) {
      if (!hdr || isExcludedToolbarAncestor(hdr)) continue;
      const btns = Array.from(hdr.querySelectorAll('button, [role="button"]'));
      const hdrButtons = [];
      for (const btn of btns) {
        if (!btn || btn.id === OVERVIEW_MODE_TOGGLE_ID) continue;
        if (isExcludedToolbarAncestor(btn) || isWindowControlNode(btn)) continue;
        const meta = [
          btn.getAttribute?.('aria-label') || '',
          btn.getAttribute?.('title') || '',
          btn.getAttribute?.('data-testid') || ''
        ].join(' ');
        if (/toggle-sidebar|sidebar-toggle|\u5de6\u4fa7\u680f|\u4fa7\u8fb9\u680f/i.test(meta)) continue;
        if (!isVisibleInTopRightZone(btn)) continue;
        const parent = btn.parentElement;
        if (!parent || parent === doc.body || parent === doc.documentElement) continue;
        if (isExcludedToolbarAncestor(parent) || isWindowControlNode(parent)) continue;
        const r = typeof btn.getBoundingClientRect === 'function' ? btn.getBoundingClientRect() : null;
        hdrButtons.push({ btn, parent, left: r ? Number(r.left || 0) : 0 });
      }
      if (hdrButtons.length > 0) {
        hdrButtons.sort((a, b) => b.left - a.left);
        const chosenParent = hdrButtons[0].parent;
        if (!seenClusterParents.has(chosenParent)) {
          seenClusterParents.add(chosenParent);
          clusterParents.push(chosenParent);
        }
      }
    }
    if (clusterParents.length > 0) {
      const chosenParent = selectPreferredFallbackToolbarCandidate(doc, clusterParents);
      if (chosenParent) {
        return {
          parent: chosenParent,
          beforeNode: resolveBeforeWindowControl(chosenParent),
          kind: 'header-right-cluster'
        };
      }
    }

    return null;
  }

  function createOverviewModeToggleController(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    let btnEl = null;
    let tooltipEl = null;
    let attrObserver = null;
    let disposed = false;
    let lastSig = '';
    let mountMode = '';
    let mountedRefBtn = null;
    let currentTipText = '';
    let currentTheme = 'dark';
    let tooltipVisible = false;
    const activeListeners = new Set();

    function purgeHostToggleAttrs(node) {
      if (!node) return;
      try { if (node.getAttribute?.('aria-pressed') !== null) node.removeAttribute?.('aria-pressed'); } catch { }
      try { if (node.getAttribute?.('data-active') !== null) node.removeAttribute?.('data-active'); } catch { }
      try { if (node.getAttribute?.('data-state') !== null) node.removeAttribute?.('data-state'); } catch { }
      try {
        if (node.getAttribute?.('title') !== null) node.removeAttribute?.('title');
        if (node.title) node.title = '';
      } catch { }
      try {
        const inlineStyle = node.getAttribute?.('style');
        if (inlineStyle !== null && inlineStyle !== '') {
          node.removeAttribute?.('style');
        }
        if (node.style && typeof node.style.cssText === 'string' && node.style.cssText) {
          node.style.cssText = '';
        }
      } catch { }
    }

    function setPressingState(pressing) {
      if (!btnEl) return;
      try {
        if (pressing) btnEl.setAttribute('data-pressing', 'true');
        else btnEl.removeAttribute('data-pressing');
      } catch { }
    }

    function ensureTooltipEl() {
      if (!doc || !doc.body) return null;
      const stale = Array.from(doc.querySelectorAll?.(`[data-ag-overview-mode-tooltip="true"], #${OVERVIEW_MODE_TOGGLE_TOOLTIP_ID}`) || []);
      for (const n of stale) {
        if (n && n !== tooltipEl) {
          try { n.remove(); } catch { }
        }
      }
      if (!tooltipEl) {
        tooltipEl = doc.createElement('div');
        tooltipEl.id = OVERVIEW_MODE_TOGGLE_TOOLTIP_ID;
        tooltipEl.setAttribute('role', 'tooltip');
        tooltipEl.setAttribute('data-ag-ws-owned', 'true');
        tooltipEl.setAttribute('data-ag-overview-mode-tooltip', 'true');
        tooltipEl.setAttribute('data-testid', 'ag-overview-mode-toggle-tooltip');
        tooltipEl.setAttribute('data-visible', 'false');
      }
      if (tooltipEl.parentElement !== doc.body) {
        try { doc.body.appendChild(tooltipEl); } catch { }
      }
      return tooltipEl;
    }

    function positionTooltip() {
      if (!btnEl || !tooltipEl || !doc) return;
      const rect = typeof btnEl.getBoundingClientRect === 'function'
        ? btnEl.getBoundingClientRect()
        : { left: 0, top: 0, right: 28, bottom: 28, width: 28, height: 28 };
      const tipRect = typeof tooltipEl.getBoundingClientRect === 'function'
        ? tooltipEl.getBoundingClientRect()
        : { width: 0, height: 0 };
      const winRef = opts.window || doc.defaultView || (typeof window !== 'undefined' ? window : null);
      const vw = Number(winRef?.innerWidth || doc.documentElement?.clientWidth || 1280);
      const estimatedW = Math.min(280, Math.max(72, String(currentTipText || '').length * 12 + 22));
      const tipW = Number(tipRect?.width || 0) > 0 ? Number(tipRect.width) : estimatedW;
      const btnW = Number(rect?.width || 0) > 0 ? Number(rect.width) : 28;
      const btnCenterX = Number(rect?.left || 0) + (btnW / 2);
      const rawLeft = Math.round(btnCenterX - (tipW / 2));
      const maxLeft = Math.max(8, Math.round(vw - tipW - 8));
      const clampedLeft = Math.max(8, Math.min(rawLeft, maxLeft));
      const btnBottom = Number(rect?.bottom || 0) > 0
        ? Number(rect.bottom)
        : (Number(rect?.top || 0) + (Number(rect?.height || 0) || 28));
      const topPx = Math.round(btnBottom + 6);
      if (tooltipEl.style) {
        tooltipEl.style.left = `${clampedLeft}px`;
        tooltipEl.style.top = `${topPx}px`;
      }
    }

    function showTooltip() {
      if (disposed || !btnEl || !btnEl.isConnected || !currentTipText) return;
      const tipNode = ensureTooltipEl();
      if (!tipNode) return;
      tipNode.textContent = currentTipText;
      tipNode.setAttribute('data-theme', currentTheme);
      positionTooltip();
      tipNode.setAttribute('data-visible', 'true');
      tooltipVisible = true;
    }

    function hideTooltip() {
      tooltipVisible = false;
      if (tooltipEl) {
        try { tooltipEl.setAttribute('data-visible', 'false'); } catch { }
      }
    }

    function removeTooltip() {
      tooltipVisible = false;
      if (tooltipEl) {
        try { tooltipEl.remove(); } catch { }
        tooltipEl = null;
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        for (const n of Array.from(doc.querySelectorAll(`[data-ag-overview-mode-tooltip="true"], #${OVERVIEW_MODE_TOGGLE_TOOLTIP_ID}`))) {
          try { n.remove(); } catch { }
        }
      }
    }

    function disconnectAttrObserver() {
      if (attrObserver) {
        try { attrObserver.disconnect(); } catch { }
        attrObserver = null;
      }
    }

    function attachAttrObserver(node) {
      disconnectAttrObserver();
      if (!node) return;
      const MO = doc?.defaultView?.MutationObserver
        || (typeof globalThis !== 'undefined' && typeof globalThis.MutationObserver === 'function' ? globalThis.MutationObserver : null);
      if (typeof MO !== 'function') return;
      try {
        attrObserver = new MO(() => {
          purgeHostToggleAttrs(node);
        });
        attrObserver.observe(node, {
          attributes: true,
          attributeFilter: ['aria-pressed', 'data-active', 'data-state', 'style', 'title']
        });
      } catch {
        attrObserver = null;
      }
    }

    function ensureStyle() {
      if (!doc || !doc.head) return;
      const existingList = typeof doc.querySelectorAll === 'function'
        ? Array.from(doc.querySelectorAll(`#${OVERVIEW_MODE_TOGGLE_STYLE_ID}`))
        : [];
      let st = existingList[0] || doc.getElementById?.(OVERVIEW_MODE_TOGGLE_STYLE_ID);
      for (let i = 1; i < existingList.length; i += 1) {
        try { existingList[i].remove?.(); } catch { }
      }
      if (st) {
        if (st.textContent !== OVERVIEW_MODE_TOGGLE_CSS) st.textContent = OVERVIEW_MODE_TOGGLE_CSS;
        return;
      }
      st = doc.createElement('style');
      st.id = OVERVIEW_MODE_TOGGLE_STYLE_ID;
      st.setAttribute('data-ag-ws-owned', 'true');
      st.textContent = OVERVIEW_MODE_TOGGLE_CSS;
      doc.head.appendChild(st);
    }

    function clearListeners() {
      for (const rec of Array.from(activeListeners)) {
        try { rec.target.removeEventListener(rec.type, rec.fn, rec.options); } catch { }
      }
      activeListeners.clear();
    }

    let lastMissAt = 0;

    function sync(params = {}) {
      if (disposed || !doc) return { mounted: false };
      ensureStyle();
      const mode = params.displayMode === 'compact' ? 'compact' : 'full';
      const isCompact = mode === 'compact';
      const lang = resolveLang(params.lang || 'zh-CN');
      const copy = getCopy(lang);
      const theme = params.theme === 'light' ? 'light' : 'dark';
      const sig = `${mode}|${lang}|${theme}`;

      const nowMs = Date.now();
      if (!btnEl && !params.force && lastMissAt > 0 && (nowMs - lastMissAt) < 450) {
        return { mounted: false, skipped: true, reason: 'throttled_miss' };
      }

      const ovBtn = findOverviewToggleButton(doc);
      if (
        mountMode === 'overview'
        && btnEl && btnEl.isConnected && btnEl.parentElement
        && mountedRefBtn && mountedRefBtn.isConnected
        && (!ovBtn || ovBtn === mountedRefBtn)
        && btnEl.nextSibling === mountedRefBtn
        && sig === lastSig && btnEl.childElementCount > 0
      ) {
        purgeHostToggleAttrs(btnEl);
        return { mounted: true, skipped: true };
      }
      let targetParent = null;
      let targetBefore = null;
      let nextMountMode = '';
      if (ovBtn && ovBtn.parentElement) {
        targetParent = ovBtn.parentElement;
        targetBefore = ovBtn;
        nextMountMode = 'overview';
      } else {
        const fbAnchor = findFallbackToolbarAnchor(doc);
        if (fbAnchor && fbAnchor.parent) {
          targetParent = fbAnchor.parent;
          targetBefore = fbAnchor.beforeNode && fbAnchor.beforeNode.parentElement === fbAnchor.parent
            ? fbAnchor.beforeNode
            : null;
          nextMountMode = 'fallback';
        }
      }

      if (!targetParent) {
        lastMissAt = nowMs;
        unmount();
        return { mounted: false, reason: 'overview_toggle_not_found' };
      }
      lastMissAt = 0;
      ensureStyle();

      if (!btnEl) {
        btnEl = doc.createElement('button');
        btnEl.id = OVERVIEW_MODE_TOGGLE_ID;
        btnEl.type = 'button';
        btnEl.setAttribute('data-ag-overview-mode-toggle', 'true');
        btnEl.setAttribute('data-ag-ws-owned', 'true');
        btnEl.setAttribute('data-testid', 'ag-overview-mode-toggle');
        const onPointerDown = () => {
          setPressingState(true);
          hideTooltip();
          purgeHostToggleAttrs(btnEl);
        };
        const onMouseDown = (ev) => {
          ev?.preventDefault?.();
          purgeHostToggleAttrs(btnEl);
        };
        const onReleasePress = () => {
          setPressingState(false);
        };
        const onHoverEnter = () => {
          showTooltip();
        };
        const onHoverLeave = () => {
          setPressingState(false);
          hideTooltip();
        };
        const onClick = (ev) => {
          ev?.stopPropagation?.();
          setPressingState(false);
          hideTooltip();
          try { btnEl?.blur?.(); } catch { }
          purgeHostToggleAttrs(btnEl);
          try { opts.onToggleDisplayMode?.(); } catch { }
        };
        const listenerPairs = [
          ['pointerdown', onPointerDown],
          ['mousedown', onMouseDown],
          ['pointerup', onReleasePress],
          ['pointercancel', onReleasePress],
          ['blur', onReleasePress],
          ['pointerenter', onHoverEnter],
          ['mouseenter', onHoverEnter],
          ['pointerleave', onHoverLeave],
          ['mouseleave', onHoverLeave],
          ['click', onClick]
        ];
        for (const [evType, fn] of listenerPairs) {
          btnEl.addEventListener(evType, fn);
          activeListeners.add({ target: btnEl, type: evType, fn });
        }
        attachAttrObserver(btnEl);
      }

      const stale = Array.from(doc.querySelectorAll?.(`[data-ag-overview-mode-toggle="true"], #${OVERVIEW_MODE_TOGGLE_ID}`) || []);
      for (const n of stale) {
        if (n && n !== btnEl) {
          try { n.remove(); } catch { }
        }
      }

      const alreadyInPlace = targetBefore
        ? (btnEl.parentElement === targetParent && btnEl.nextSibling === targetBefore)
        : (btnEl.parentElement === targetParent && btnEl.isConnected);
      if (!alreadyInPlace) {
        try {
          if (targetBefore && targetBefore.parentElement === targetParent) {
            targetParent.insertBefore(btnEl, targetBefore);
          } else {
            targetParent.appendChild(btnEl);
          }
        } catch {
          return { mounted: false };
        }
      }
      mountMode = nextMountMode;
      mountedRefBtn = nextMountMode === 'overview' ? ovBtn : null;
      btnEl.setAttribute('data-ag-mount-kind', nextMountMode);

      purgeHostToggleAttrs(btnEl);
      if (sig === lastSig && btnEl.childElementCount > 0) {
        return { mounted: true, skipped: true, fallback: nextMountMode === 'fallback' };
      }
      lastSig = sig;
      currentTheme = theme;
      btnEl.setAttribute('data-theme', theme);
      purgeHostToggleAttrs(btnEl);
      const tip = isCompact ? copy.overviewSwitchToFullTip : copy.overviewSwitchToCompactTip;
      currentTipText = tip;
      btnEl.removeAttribute?.('title');
      btnEl.title = '';
      btnEl.setAttribute('aria-label', tip);
      btnEl.setAttribute('data-mode-icon', isCompact ? 'compact' : 'full');
      if (tooltipEl) {
        tooltipEl.textContent = tip;
        tooltipEl.setAttribute('data-theme', theme);
        if (tooltipVisible) positionTooltip();
      }

      const buildModeIconSvg = (compactActive) => {
        if (typeof doc.createElementNS !== 'function') {
          const fallback = doc.createElement('span');
          fallback.textContent = compactActive ? '▣' : '⊞';
          return fallback;
        }
        const svgNS = 'http://www.w3.org/2000/svg';
        const svg = doc.createElementNS(svgNS, 'svg');
        svg.setAttribute('width', '16');
        svg.setAttribute('height', '16');
        svg.setAttribute('viewBox', '0 0 16 16');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('aria-hidden', 'true');
        if (compactActive) {
          const frame = doc.createElementNS(svgNS, 'rect');
          frame.setAttribute('x', '1.75');
          frame.setAttribute('y', '2.5');
          frame.setAttribute('width', '12.5');
          frame.setAttribute('height', '11');
          frame.setAttribute('rx', '2.25');
          frame.setAttribute('stroke', 'currentColor');
          frame.setAttribute('stroke-width', '1.35');
          svg.appendChild(frame);

          const divLine = doc.createElementNS(svgNS, 'path');
          divLine.setAttribute('d', 'M9.6 2.9V13.1');
          divLine.setAttribute('stroke', 'currentColor');
          divLine.setAttribute('stroke-width', '1.3');
          svg.appendChild(divLine);

          const sideLines = doc.createElementNS(svgNS, 'path');
          sideLines.setAttribute('d', 'M11.15 6.15H12.7M11.15 8.6H12.7M11.15 11.05H12.25');
          sideLines.setAttribute('stroke', 'currentColor');
          sideLines.setAttribute('stroke-width', '1.2');
          sideLines.setAttribute('stroke-linecap', 'round');
          svg.appendChild(sideLines);
        } else {
          const gridCards = [
            { x: '2', y: '2.5', cell: 'tl' },
            { x: '8.9', y: '2.5', cell: 'tr' },
            { x: '2', y: '8.9', cell: 'bl' },
            { x: '8.9', y: '8.9', cell: 'br' }
          ];
          for (const card of gridCards) {
            const tile = doc.createElementNS(svgNS, 'rect');
            tile.setAttribute('x', card.x);
            tile.setAttribute('y', card.y);
            tile.setAttribute('width', '5.1');
            tile.setAttribute('height', '4.6');
            tile.setAttribute('rx', '1.2');
            tile.setAttribute('stroke', 'currentColor');
            tile.setAttribute('stroke-width', '1.35');
            tile.setAttribute('data-grid-card', card.cell);
            svg.appendChild(tile);
          }
          const trDot = doc.createElementNS(svgNS, 'circle');
          trDot.setAttribute('cx', '11.45');
          trDot.setAttribute('cy', '4.8');
          trDot.setAttribute('r', '1.15');
          trDot.setAttribute('fill', 'currentColor');
          svg.appendChild(trDot);
        }
        return svg;
      };

      const iconNode = buildModeIconSvg(isCompact);
      if (typeof btnEl.replaceChildren === 'function') btnEl.replaceChildren(iconNode);
      else { btnEl.innerHTML = ''; btnEl.appendChild(iconNode); }

      return { mounted: true, rendered: true, displayMode: mode, fallback: nextMountMode === 'fallback' };
    }

    function unmount() {
      clearListeners();
      disconnectAttrObserver();
      removeTooltip();
      lastSig = '';
      mountMode = '';
      mountedRefBtn = null;
      currentTipText = '';
      if (btnEl) {
        try { btnEl.remove(); } catch { }
        btnEl = null;
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        for (const n of Array.from(doc.querySelectorAll(`[data-ag-overview-mode-toggle="true"], #${OVERVIEW_MODE_TOGGLE_ID}`))) {
          try { n.remove(); } catch { }
        }
      }
    }

    function dispose() {
      disposed = true;
      unmount();
    }

    return {
      sync,
      unmount,
      dispose,
      getButtonEl: () => (btnEl && btnEl.isConnected ? btnEl : null),
      getMountedOverviewToggleEl: () => (mountMode === 'overview' && mountedRefBtn && mountedRefBtn.isConnected ? mountedRefBtn : null),
      getListenerStats() {
        return {
          listenerCount: activeListeners.size,
          mounted: Boolean(btnEl && btnEl.isConnected)
        };
      }
    };
  }

  function createModeToggleOnboardingGuideController(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const win = opts.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    let guideEl = null;
    let arrowEl = null;
    let highlightedAnchorEl = null;
    let disposed = false;
    let dismissed = false;
    let lastSig = '';
    const activeListeners = new Set();

    function ensureStyle() {
      if (!doc || !doc.head) return;
      let st = doc.getElementById?.(MODE_TOGGLE_GUIDE_STYLE_ID);
      if (st) {
        if (st.textContent !== MODE_TOGGLE_GUIDE_CSS) st.textContent = MODE_TOGGLE_GUIDE_CSS;
        return;
      }
      st = doc.createElement('style');
      st.id = MODE_TOGGLE_GUIDE_STYLE_ID;
      st.setAttribute('data-ag-ws-owned', 'true');
      st.textContent = MODE_TOGGLE_GUIDE_CSS;
      doc.head.appendChild(st);
    }

    function addTracked(target, type, fn, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, fn, options);
      activeListeners.add({ target, type, fn, options });
    }

    function clearListeners() {
      for (const rec of Array.from(activeListeners)) {
        try { rec.target.removeEventListener(rec.type, rec.fn, rec.options); } catch { }
      }
      activeListeners.clear();
    }

    function clearAnchorHighlight() {
      if (highlightedAnchorEl) {
        try { highlightedAnchorEl.removeAttribute('data-guide-highlight'); } catch { }
        highlightedAnchorEl = null;
      }
    }

    function resolveAnchorEl() {
      const fromOpt = typeof opts.getAnchorEl === 'function' ? opts.getAnchorEl() : null;
      const el = fromOpt || doc?.getElementById?.(OVERVIEW_MODE_TOGGLE_ID) || null;
      if (!el || !el.isConnected) return null;
      if (typeof el.getBoundingClientRect === 'function') {
        const r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) return null;
      }
      return el;
    }

    function positionGuide(anchorEl) {
      if (!guideEl || !anchorEl || typeof anchorEl.getBoundingClientRect !== 'function') return false;
      const r = anchorEl.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return false;
      const vw = Number(win?.innerWidth) || 1280;
      const guideW = Math.min(274, Math.max(210, vw - 24));
      guideEl.style.width = `${guideW}px`;
      const centerX = r.left + r.width / 2;
      let left = Math.round(centerX - guideW + 28);
      if (left + guideW > vw - 12) left = vw - 12 - guideW;
      if (left < 12) left = 12;
      const top = Math.max(8, Math.round(r.bottom + 10));
      guideEl.style.left = `${left}px`;
      guideEl.style.top = `${top}px`;
      if (arrowEl) {
        const arrowX = Math.max(18, Math.min(guideW - 18, Math.round(centerX - left)));
        arrowEl.style.left = `${arrowX}px`;
      }
      return true;
    }

    function unmount() {
      clearListeners();
      clearAnchorHighlight();
      lastSig = '';
      if (guideEl) {
        try { guideEl.remove(); } catch { }
        guideEl = null;
      }
      arrowEl = null;
      if (doc && typeof doc.querySelectorAll === 'function') {
        for (const n of Array.from(doc.querySelectorAll(`[data-ag-mode-toggle-guide="true"], #${MODE_TOGGLE_GUIDE_ID}`))) {
          try { n.remove(); } catch { }
        }
      }
    }

    function dismiss(reason = 'user') {
      if (dismissed) {
        unmount();
        return;
      }
      dismissed = true;
      unmount();
      try { opts.onDismiss?.(reason); } catch { }
    }

    function sync(params = {}) {
      if (disposed || dismissed || !doc || !doc.body) {
        unmount();
        return { visible: false };
      }
      if (params.shouldShow === false) {
        unmount();
        return { visible: false };
      }
      const anchorEl = resolveAnchorEl();
      if (!anchorEl) {
        unmount();
        return { visible: false, reason: 'anchor_unavailable' };
      }
      ensureStyle();
      const lang = resolveLang(params.lang || 'zh-CN');
      const copy = getCopy(lang);
      const theme = params.theme === 'light' ? 'light' : 'dark';
      const isRtl = typeof globalThis !== 'undefined' && typeof globalThis.__AG_IS_RTL_PANEL_LANG__ === 'function'
        ? Boolean(globalThis.__AG_IS_RTL_PANEL_LANG__(lang))
        : (lang === 'ar' || /^ar(?:[-_]|$)/i.test(String(params.lang || '')));
      const sig = `${lang}|${theme}|${isRtl ? 'rtl' : 'ltr'}`;

      if (!guideEl || !guideEl.isConnected) {
        unmount();
        guideEl = doc.createElement('div');
        guideEl.id = MODE_TOGGLE_GUIDE_ID;
        guideEl.setAttribute('data-ag-mode-toggle-guide', 'true');
        guideEl.setAttribute('data-ag-ws-owned', 'true');
        guideEl.setAttribute('data-ag-plugin-i18n', 'true');
        guideEl.classList?.add?.('ag-i18n-skip-editor-instance');
        guideEl.setAttribute('data-testid', 'ag-mode-toggle-onboarding-guide');
        guideEl.setAttribute('role', 'dialog');
        guideEl.setAttribute('aria-live', 'polite');
        guideEl.hidden = true;
        doc.body.appendChild(guideEl);

        const onReposition = () => {
          const curAnchor = resolveAnchorEl();
          if (!curAnchor) {
            unmount();
            return;
          }
          positionGuide(curAnchor);
        };
        const onKeyDown = (ev) => {
          if (ev?.key === 'Escape') dismiss('escape');
        };
        addTracked(win, 'resize', onReposition, { passive: true });
        addTracked(doc, 'keydown', onKeyDown, true);
      }

      if (highlightedAnchorEl !== anchorEl) {
        clearAnchorHighlight();
        highlightedAnchorEl = anchorEl;
        try { anchorEl.setAttribute('data-guide-highlight', 'true'); } catch { }
      }

      if (sig !== lastSig || guideEl.childElementCount === 0) {
        lastSig = sig;
        guideEl.setAttribute('data-theme', theme);
        guideEl.setAttribute('dir', isRtl ? 'rtl' : 'ltr');
        guideEl.setAttribute('aria-label', copy.modeGuideTitle);

        const mk = (tag, cls, txt) => {
          const node = doc.createElement(tag);
          if (cls) node.className = cls;
          if (txt !== undefined && txt !== null) node.textContent = String(txt);
          return node;
        };

        const frag = doc.createDocumentFragment();
        arrowEl = mk('div', 'ag-mtg-arrow');
        arrowEl.setAttribute('aria-hidden', 'true');
        frag.appendChild(arrowEl);

        const head = mk('div', 'ag-mtg-head');
        const headLeft = mk('div', 'ag-mtg-head-left');
        headLeft.appendChild(mk('span', 'ag-mtg-badge', copy.modeGuideBadge));
        headLeft.appendChild(mk('span', 'ag-mtg-title', copy.modeGuideTitle));
        head.appendChild(headLeft);

        const closeBtn = mk('button', 'ag-mtg-close', '×');
        closeBtn.type = 'button';
        closeBtn.setAttribute('data-testid', 'ag-mode-toggle-guide-close');
        closeBtn.setAttribute('aria-label', copy.modeGuideCloseAria);
        closeBtn.title = copy.modeGuideCloseAria;
        closeBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          dismiss('close_button');
        });
        head.appendChild(closeBtn);
        frag.appendChild(head);

        frag.appendChild(mk('p', 'ag-mtg-desc', copy.modeGuideDesc));

        const foot = mk('div', 'ag-mtg-foot');
        const okBtn = mk('button', 'ag-mtg-ok', copy.modeGuideGotIt);
        okBtn.type = 'button';
        okBtn.setAttribute('data-testid', 'ag-mode-toggle-guide-ok');
        okBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          dismiss('got_it');
        });
        foot.appendChild(okBtn);
        frag.appendChild(foot);

        if (typeof guideEl.replaceChildren === 'function') guideEl.replaceChildren(frag);
        else { guideEl.innerHTML = ''; guideEl.appendChild(frag); }
      }

      if (positionGuide(anchorEl)) {
        guideEl.hidden = false;
      } else {
        guideEl.hidden = true;
      }
      return { visible: !guideEl.hidden, lang, theme };
    }

    function dispose() {
      disposed = true;
      unmount();
    }

    return {
      sync,
      dismiss,
      unmount,
      dispose,
      isDismissed: () => dismissed,
      getListenerStats() {
        return {
          listenerCount: activeListeners.size,
          visible: Boolean(guideEl && guideEl.isConnected)
        };
      }
    };
  }

  const DUAL_MODE_SHOWCASE_CSS = `
    #${DUAL_MODE_SHOWCASE_ID} {
      position: fixed;
      inset: 44px 0 0 0;
      z-index: 9500;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
      background: rgba(10, 12, 16, 0.62);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      box-sizing: border-box;
      --ag-dms-bg: var(--ag-custom-panel-bg, var(--ag-host-bg, #1b1d22));
      --ag-dms-card: var(--ag-panel-card, var(--ag-host-card, #22252c));
      --ag-dms-card-hover: var(--ag-panel-surface, var(--ag-host-surface, #272b34));
      --ag-dms-border: var(--ag-host-border, rgba(255, 255, 255, 0.11));
      --ag-dms-border-strong: rgba(91, 147, 248, 0.56);
      --ag-dms-fg: var(--ag-host-fg, #eceef2);
      --ag-dms-sub: var(--ag-host-fg-secondary, rgba(236, 238, 242, 0.68));
      --ag-dms-muted: var(--ag-host-fg-muted, rgba(236, 238, 242, 0.52));
      --ag-dms-accent: var(--ag-host-accent, #4f8ef7);
      --ag-dms-teal: #2dd4bf;
      --ag-dms-badge-bg: rgba(79, 142, 247, 0.18);
      --ag-dms-badge-fg: #93c5fd;
      --ag-dms-btn-bg: var(--ag-panel-surface, rgba(255, 255, 255, 0.08));
      --ag-dms-btn-fg: var(--ag-host-fg, #eceef2);
      --ag-dms-primary-bg: var(--ag-host-accent, #3b82f6);
      --ag-dms-primary-fg: var(--ag-host-accent-fg, #ffffff);
      --ag-dms-shadow: 0 24px 64px rgba(0, 0, 0, 0.56);
    }
    #${DUAL_MODE_SHOWCASE_ID}[data-theme="light"] {
      background: rgba(15, 23, 42, 0.34);
      --ag-dms-bg: var(--ag-custom-panel-bg, var(--ag-host-bg, #ffffff));
      --ag-dms-card: var(--ag-panel-card, var(--ag-host-card, #f7f8fa));
      --ag-dms-card-hover: var(--ag-panel-surface, var(--ag-host-surface, #f1f4f9));
      --ag-dms-border: var(--ag-host-border, rgba(15, 23, 42, 0.11));
      --ag-dms-border-strong: rgba(37, 99, 235, 0.55);
      --ag-dms-fg: var(--ag-host-fg, #18181b);
      --ag-dms-sub: var(--ag-host-fg-secondary, rgba(24, 24, 27, 0.72));
      --ag-dms-muted: var(--ag-host-fg-muted, rgba(24, 24, 27, 0.54));
      --ag-dms-accent: var(--ag-host-accent, #2563eb);
      --ag-dms-teal: #0d9488;
      --ag-dms-badge-bg: rgba(37, 99, 235, 0.12);
      --ag-dms-badge-fg: #1d4ed8;
      --ag-dms-btn-bg: var(--ag-panel-surface, rgba(15, 23, 42, 0.06));
      --ag-dms-btn-fg: var(--ag-host-fg, #18181b);
      --ag-dms-primary-bg: var(--ag-host-accent, #2563eb);
      --ag-dms-primary-fg: var(--ag-host-accent-fg, #ffffff);
      --ag-dms-shadow: 0 20px 56px rgba(15, 23, 42, 0.22);
    }
    #${DUAL_MODE_SHOWCASE_ID}[data-ag-lite-mode="true"],
    #${DUAL_MODE_SHOWCASE_ID}[data-ag-lite-mode="true"] .ag-dms-lightbox {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    #${DUAL_MODE_SHOWCASE_ID}[data-ag-lite-mode="true"] * {
      animation: none !important;
      transition: none !important;
    }
    #${DUAL_MODE_SHOWCASE_ID} * { box-sizing: border-box; }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-dialog {
      width: min(760px, calc(100vw - 32px));
      max-height: calc(100vh - 80px);
      overflow-y: auto;
      container-type: inline-size;
      container-name: ag-dms-dialog;
      background: var(--ag-dms-bg);
      color: var(--ag-dms-fg);
      border: 1px solid var(--ag-dms-border);
      border-radius: 14px;
      padding: 18px 20px 16px;
      box-shadow: var(--ag-dms-shadow);
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-head-txt {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-title {
      margin: 0;
      font-size: 16px;
      font-weight: 500;
      line-height: 1.3;
      color: var(--ag-dms-fg);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-sub {
      margin: 0;
      font-size: 12px;
      line-height: 1.45;
      color: var(--ag-dms-sub);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-close {
      appearance: none;
      width: 28px;
      height: 28px;
      border-radius: 8px;
      border: 1px solid var(--ag-dms-border);
      background: var(--ag-dms-btn-bg);
      color: var(--ag-dms-sub);
      font-size: 16px;
      line-height: 1;
      cursor: pointer;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background-color 120ms ease, color 120ms ease;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-close:hover {
      color: var(--ag-dms-fg);
      border-color: var(--ag-dms-border-strong);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-close:active {
      transform: scale(0.95);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-close:focus-visible {
      color: var(--ag-dms-fg);
      border-color: var(--ag-dms-border-strong);
      outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
      outline-offset: 2px;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }
    @container ag-dms-dialog (max-width: 620px) {
      #${DUAL_MODE_SHOWCASE_ID} .ag-dms-grid {
        grid-template-columns: 1fr;
      }
    }
    @media (max-width: 680px) {
      #${DUAL_MODE_SHOWCASE_ID} .ag-dms-grid {
        grid-template-columns: 1fr;
      }
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-card {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 12px;
      border-radius: 11px;
      border: 1px solid var(--ag-dms-border);
      background: var(--ag-dms-card);
      transition: border-color 140ms ease, background-color 140ms ease, transform 120ms ease;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-card:hover {
      background: var(--ag-dms-card-hover);
      border-color: var(--ag-dms-border-strong);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-card.is-current {
      border-color: var(--ag-dms-border-strong);
      box-shadow: inset 0 0 0 1px rgba(79, 142, 247, 0.25);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview {
      position: relative;
      width: 100%;
      aspect-ratio: 2000 / 1374;
      border-radius: 9px;
      overflow: hidden;
      border: 1px solid var(--ag-dms-border);
      background: var(--ag-panel-inset, var(--ag-host-surface-inset, #14161b));
      cursor: zoom-in;
      user-select: none;
    }
    #${DUAL_MODE_SHOWCASE_ID}[data-theme="light"] .ag-dms-preview {
      background: var(--ag-panel-inset, var(--ag-host-surface-inset, #eef1f6));
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview:focus-visible {
      outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
      outline-offset: 2px;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview-img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      object-position: center;
      display: block;
      transition: transform 180ms ease-out;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview:hover .ag-dms-preview-img {
      transform: scale(1.015);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview-zoom-hint {
      position: absolute;
      inset-inline-end: 8px;
      bottom: 8px;
      width: 24px;
      height: 24px;
      border-radius: 7px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: rgba(15, 17, 22, 0.72);
      color: #f4f4f5;
      border: 1px solid rgba(255, 255, 255, 0.16);
      opacity: 0;
      pointer-events: none;
      transition: opacity 150ms ease;
    }
    #${DUAL_MODE_SHOWCASE_ID}[data-theme="light"] .ag-dms-preview-zoom-hint {
      background: rgba(255, 255, 255, 0.88);
      color: #18181b;
      border-color: rgba(15, 23, 42, 0.14);
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.12);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview:hover .ag-dms-preview-zoom-hint,
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview:focus-visible .ag-dms-preview-zoom-hint {
      opacity: 1;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview svg:not(.ag-dms-zoom-ico) {
      width: 100%;
      height: 100%;
      display: block;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-lightbox {
      position: fixed;
      inset: 0;
      z-index: 10;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: rgba(6, 8, 12, 0.78);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      cursor: zoom-out;
    }
    #${DUAL_MODE_SHOWCASE_ID}[data-theme="light"] .ag-dms-lightbox {
      background: rgba(15, 23, 42, 0.56);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-lightbox-stage {
      position: relative;
      max-width: min(1120px, calc(100vw - 48px));
      max-height: calc(100vh - 64px);
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 12px;
      border-radius: 13px;
      background: var(--ag-dms-bg);
      border: 1px solid var(--ag-dms-border);
      box-shadow: var(--ag-dms-shadow);
      cursor: default;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-lightbox-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0 2px;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-lightbox-title {
      font-size: 13px;
      font-weight: 500;
      color: var(--ag-dms-fg);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-lightbox-close {
      appearance: none;
      width: 28px;
      height: 28px;
      border-radius: 8px;
      border: 1px solid var(--ag-dms-border);
      background: var(--ag-dms-btn-bg);
      color: var(--ag-dms-sub);
      font-size: 16px;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background-color 120ms ease, color 120ms ease;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-lightbox-close:hover {
      color: var(--ag-dms-fg);
      border-color: var(--ag-dms-border-strong);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-lightbox-close:focus-visible {
      color: var(--ag-dms-fg);
      outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
      outline-offset: 2px;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-lightbox-img {
      display: block;
      max-width: 100%;
      max-height: calc(100vh - 138px);
      width: auto;
      height: auto;
      border-radius: 8px;
      border: 1px solid var(--ag-dms-border);
      object-fit: contain;
    }
    @media (prefers-reduced-motion: reduce) {
      #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview-img,
      #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview-zoom-hint {
        transition: none !important;
      }
      #${DUAL_MODE_SHOWCASE_ID} .ag-dms-preview:hover .ag-dms-preview-img {
        transform: none !important;
      }
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-card-title-wrap {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-card-title {
      font-size: 14px;
      font-weight: 500;
      color: var(--ag-dms-fg);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-card-tag {
      font-size: 11px;
      color: var(--ag-dms-muted);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-current-badge {
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--ag-dms-badge-bg);
      color: var(--ag-dms-badge-fg);
      font-size: 10.5px;
      font-weight: 450;
      white-space: nowrap;
      flex-shrink: 0;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-list {
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 5px;
      flex: 1;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-list li {
      position: relative;
      padding-inline-start: 14px;
      font-size: 11.8px;
      line-height: 1.42;
      color: var(--ag-dms-sub);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-list li::before {
      content: '';
      position: absolute;
      inset-inline-start: 2px;
      top: 6px;
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: var(--ag-dms-accent);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-card[data-mode="compact"] .ag-dms-list li::before {
      background: var(--ag-dms-teal);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-btn {
      appearance: none;
      width: 100%;
      height: 32px;
      border-radius: 8px;
      border: 1px solid var(--ag-dms-border);
      background: var(--ag-dms-btn-bg);
      color: var(--ag-dms-btn-fg);
      font: inherit;
      font-size: 12.5px;
      font-weight: 450;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, transform 90ms ease;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-btn.is-primary {
      background: var(--ag-dms-primary-bg);
      border-color: var(--ag-dms-primary-bg);
      color: var(--ag-dms-primary-fg);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-btn:hover {
      filter: brightness(1.08);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-btn:focus-visible {
      filter: brightness(1.08);
      outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
      outline-offset: 2px;
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-btn:active {
      transform: scale(0.98);
    }
    #${DUAL_MODE_SHOWCASE_ID} .ag-dms-foot {
      font-size: 11.2px;
      line-height: 1.45;
      color: var(--ag-dms-muted);
      padding-top: 8px;
      border-top: 1px solid var(--ag-dms-border);
    }
  `;

  function buildDualModePreviewSvg(doc, mode, theme) {
    const isLight = theme === 'light';
    const bgHost = isLight ? '#edf0f5' : '#14171d';
    const bgPane = isLight ? '#ffffff' : '#1d212a';
    const bgCard = isLight ? '#f4f6fa' : '#252a35';
    const stroke = isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.10)';
    const txtMain = isLight ? '#334155' : '#cbd5e1';
    const txtDim = isLight ? '#94a3b8' : '#64748b';
    const blue = isLight ? '#2563eb' : '#4f8ef7';
    const teal = isLight ? '#0d9488' : '#2dd4bf';
    const amber = isLight ? '#d97706' : '#f59e0b';
    const red = isLight ? '#dc2626' : '#ef4444';
    const green = isLight ? '#16a34a' : '#22c55e';

    const svgNS = 'http://www.w3.org/2000/svg';
    const mkSvg = (tag, attrs) => {
      if (typeof doc.createElementNS !== 'function') {
        const el = doc.createElement(tag);
        if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
        return el;
      }
      const el = doc.createElementNS(svgNS, tag);
      if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      return el;
    };

    const svg = mkSvg('svg', { viewBox: '0 0 320 180', fill: 'none', 'aria-hidden': 'true' });
    svg.appendChild(mkSvg('rect', { x: 0, y: 0, width: 320, height: 180, fill: bgHost }));

    if (mode === 'compact') {
      svg.appendChild(mkSvg('rect', { x: 8, y: 10, width: 178, height: 160, rx: 6, fill: bgPane, stroke }));
      svg.appendChild(mkSvg('rect', { x: 20, y: 24, width: 88, height: 8, rx: 3, fill: txtDim, 'fill-opacity': '0.32' }));
      svg.appendChild(mkSvg('rect', { x: 20, y: 40, width: 148, height: 6, rx: 2, fill: txtDim, 'fill-opacity': '0.2' }));
      svg.appendChild(mkSvg('rect', { x: 20, y: 52, width: 126, height: 6, rx: 2, fill: txtDim, 'fill-opacity': '0.2' }));
      svg.appendChild(mkSvg('rect', { x: 20, y: 74, width: 154, height: 34, rx: 5, fill: bgCard, stroke }));
      svg.appendChild(mkSvg('rect', { x: 28, y: 84, width: 72, height: 5, rx: 2, fill: blue, 'fill-opacity': '0.45' }));
      svg.appendChild(mkSvg('rect', { x: 28, y: 94, width: 118, height: 5, rx: 2, fill: txtDim, 'fill-opacity': '0.28' }));
      svg.appendChild(mkSvg('rect', { x: 20, y: 142, width: 154, height: 18, rx: 5, fill: bgCard, stroke }));

      svg.appendChild(mkSvg('rect', { x: 194, y: 10, width: 118, height: 160, rx: 6, fill: bgPane, stroke: teal, 'stroke-opacity': '0.55' }));
      svg.appendChild(mkSvg('rect', { x: 203, y: 19, width: 34, height: 6, rx: 2, fill: txtMain, 'fill-opacity': '0.78' }));
      svg.appendChild(mkSvg('rect', { x: 272, y: 17, width: 31, height: 10, rx: 5, fill: blue, 'fill-opacity': '0.22', stroke: blue, 'stroke-opacity': '0.45' }));
      svg.appendChild(mkSvg('rect', { x: 203, y: 34, width: 100, height: 9, rx: 3, fill: bgCard }));
      svg.appendChild(mkSvg('rect', { x: 203, y: 34, width: 36, height: 9, rx: 3, fill: blue }));
      svg.appendChild(mkSvg('rect', { x: 240, y: 34, width: 22, height: 9, rx: 1, fill: amber }));
      svg.appendChild(mkSvg('rect', { x: 263, y: 34, width: 14, height: 9, rx: 1, fill: teal }));
      svg.appendChild(mkSvg('line', { x1: 298, y1: 31, x2: 298, y2: 46, stroke: red, 'stroke-width': '1.4', 'stroke-dasharray': '2 2' }));
      svg.appendChild(mkSvg('rect', { x: 203, y: 52, width: 100, height: 12, rx: 3, fill: bgCard }));
      svg.appendChild(mkSvg('circle', { cx: 210, cy: 58, r: 2.3, fill: blue }));
      svg.appendChild(mkSvg('rect', { x: 217, y: 56, width: 52, height: 4, rx: 1.5, fill: txtMain, 'fill-opacity': '0.55' }));
      svg.appendChild(mkSvg('rect', { x: 203, y: 68, width: 100, height: 12, rx: 3, fill: bgCard }));
      svg.appendChild(mkSvg('circle', { cx: 210, cy: 74, r: 2.3, fill: teal }));
      svg.appendChild(mkSvg('rect', { x: 217, y: 72, width: 44, height: 4, rx: 1.5, fill: txtMain, 'fill-opacity': '0.55' }));
      svg.appendChild(mkSvg('rect', { x: 203, y: 84, width: 100, height: 12, rx: 3, fill: bgCard }));
      svg.appendChild(mkSvg('circle', { cx: 210, cy: 90, r: 2.3, fill: amber }));
      svg.appendChild(mkSvg('rect', { x: 217, y: 88, width: 60, height: 4, rx: 1.5, fill: txtMain, 'fill-opacity': '0.55' }));
      svg.appendChild(mkSvg('line', { x1: 203, y1: 104, x2: 303, y2: 104, stroke }));
      svg.appendChild(mkSvg('rect', { x: 203, y: 111, width: 20, height: 5, rx: 1.5, fill: txtMain, 'fill-opacity': '0.7' }));
      for (let i = 0; i < 10; i++) {
        svg.appendChild(mkSvg('rect', {
          x: 203 + i * 10.2,
          y: 120,
          width: 8,
          height: 6,
          rx: 1.5,
          fill: i < 7 ? green : txtDim,
          'fill-opacity': i < 7 ? '0.9' : '0.25'
        }));
      }
      svg.appendChild(mkSvg('rect', { x: 203, y: 133, width: 20, height: 5, rx: 1.5, fill: txtMain, 'fill-opacity': '0.7' }));
      for (let i = 0; i < 10; i++) {
        svg.appendChild(mkSvg('rect', {
          x: 203 + i * 10.2,
          y: 142,
          width: 8,
          height: 6,
          rx: 1.5,
          fill: i < 5 ? teal : txtDim,
          'fill-opacity': i < 5 ? '0.9' : '0.25'
        }));
      }
      svg.appendChild(mkSvg('rect', { x: 203, y: 155, width: 64, height: 4, rx: 1.5, fill: txtDim, 'fill-opacity': '0.35' }));
      return svg;
    }

    svg.appendChild(mkSvg('rect', { x: 8, y: 8, width: 304, height: 164, rx: 7, fill: bgPane, stroke: blue, 'stroke-opacity': '0.55' }));
    svg.appendChild(mkSvg('rect', { x: 14, y: 14, width: 42, height: 10, rx: 4, fill: blue, 'fill-opacity': '0.28', stroke: blue, 'stroke-opacity': '0.55' }));
    svg.appendChild(mkSvg('rect', { x: 60, y: 14, width: 36, height: 10, rx: 4, fill: bgCard, stroke }));
    svg.appendChild(mkSvg('rect', { x: 100, y: 14, width: 36, height: 10, rx: 4, fill: bgCard, stroke }));
    svg.appendChild(mkSvg('rect', { x: 140, y: 14, width: 36, height: 10, rx: 4, fill: bgCard, stroke }));
    svg.appendChild(mkSvg('rect', { x: 266, y: 14, width: 40, height: 10, rx: 5, fill: bgCard, stroke }));
    svg.appendChild(mkSvg('rect', { x: 14, y: 29, width: 214, height: 32, rx: 5, fill: bgCard, stroke }));
    const cellColors = [blue, blue, blue, amber, amber, teal, teal, green, txtDim, txtDim, txtDim, txtDim];
    for (let i = 0; i < cellColors.length; i++) {
      svg.appendChild(mkSvg('rect', {
        x: 20 + i * 16.8,
        y: 35,
        width: 14,
        height: 8,
        rx: 1.5,
        fill: cellColors[i],
        'fill-opacity': i < 8 ? '0.88' : '0.22'
      }));
    }
    for (let k = 0; k < 4; k++) {
      svg.appendChild(mkSvg('rect', { x: 20 + k * 50, y: 48, width: 44, height: 8, rx: 2, fill: bgPane }));
    }
    svg.appendChild(mkSvg('rect', { x: 14, y: 66, width: 104, height: 48, rx: 5, fill: bgCard, stroke }));
    svg.appendChild(mkSvg('path', {
      d: 'M20 104 L34 96 L48 99 L62 84 L76 88 L90 76 L110 80',
      stroke: blue,
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    }));
    svg.appendChild(mkSvg('path', {
      d: 'M20 106 L34 102 L48 104 L62 94 L76 96 L90 90 L110 92',
      stroke: teal,
      'stroke-width': '1.4',
      'stroke-linecap': 'round'
    }));
    svg.appendChild(mkSvg('rect', { x: 124, y: 66, width: 104, height: 48, rx: 5, fill: bgCard, stroke }));
    svg.appendChild(mkSvg('rect', { x: 132, y: 76, width: 42, height: 6, rx: 2, fill: blue }));
    svg.appendChild(mkSvg('rect', { x: 148, y: 86, width: 54, height: 6, rx: 2, fill: teal }));
    svg.appendChild(mkSvg('rect', { x: 162, y: 96, width: 36, height: 6, rx: 2, fill: amber }));
    svg.appendChild(mkSvg('rect', { x: 14, y: 119, width: 104, height: 46, rx: 5, fill: bgCard, stroke }));
    const bars = [14, 24, 18, 30, 22, 16, 26];
    bars.forEach((bh, idx) => {
      svg.appendChild(mkSvg('rect', { x: 22 + idx * 12.5, y: 158 - bh, width: 8, height: bh, rx: 1.5, fill: idx === 3 ? amber : blue, 'fill-opacity': '0.82' }));
    });
    svg.appendChild(mkSvg('rect', { x: 124, y: 119, width: 104, height: 46, rx: 5, fill: bgCard, stroke }));
    for (let r = 0; r < 3; r++) {
      svg.appendChild(mkSvg('rect', { x: 132, y: 127 + r * 12, width: 52 + (r % 2) * 18, height: 5, rx: 1.5, fill: txtMain, 'fill-opacity': '0.45' }));
      svg.appendChild(mkSvg('rect', { x: 204, y: 127 + r * 12, width: 16, height: 5, rx: 1.5, fill: r === 0 ? green : teal, 'fill-opacity': '0.75' }));
    }
    svg.appendChild(mkSvg('rect', { x: 234, y: 29, width: 72, height: 136, rx: 5, fill: bgCard, stroke: blue, 'stroke-opacity': '0.42' }));
    svg.appendChild(mkSvg('rect', { x: 241, y: 37, width: 46, height: 6, rx: 2, fill: txtMain, 'fill-opacity': '0.75' }));
    svg.appendChild(mkSvg('rect', { x: 241, y: 48, width: 58, height: 12, rx: 3, fill: blue, 'fill-opacity': '0.18' }));
    for (let ln = 0; ln < 8; ln++) {
      svg.appendChild(mkSvg('rect', { x: 241, y: 67 + ln * 11, width: 9, height: 4, rx: 1, fill: txtDim, 'fill-opacity': '0.5' }));
      svg.appendChild(mkSvg('rect', {
        x: 254,
        y: 67 + ln * 11,
        width: 24 + ((ln * 17) % 24),
        height: 4,
        rx: 1,
        fill: ln === 3 || ln === 4 ? amber : txtMain,
        'fill-opacity': ln === 3 || ln === 4 ? '0.85' : '0.42'
      }));
    }
    return svg;
  }

  function createDualModeShowcaseController(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    let overlayEl = null;
    let lightboxEl = null;
    let lightboxTriggerEl = null;
    let disposed = false;
    let visible = false;
    let activeForce = false;
    let lastSig = '';
    let prevFocusEl = null;
    const activeListeners = new Set();

    function closeLightbox(restoreFocus = true) {
      if (lightboxEl) {
        try { lightboxEl.remove(); } catch { }
        lightboxEl = null;
      }
      const trigger = lightboxTriggerEl;
      lightboxTriggerEl = null;
      if (restoreFocus && trigger && trigger.isConnected !== false && typeof trigger.focus === 'function') {
        try { trigger.focus({ preventScroll: true }); } catch {
          try { trigger.focus(); } catch { }
        }
      }
    }

    function openLightbox(modeKey, theme, titleText, closeAria, triggerEl) {
      if (!overlayEl || !overlayEl.isConnected) return;
      const src = resolveShowcasePreviewSrc(modeKey, theme);
      if (!src) return;
      closeLightbox(false);
      lightboxTriggerEl = triggerEl || null;

      const lb = doc.createElement('div');
      lb.className = 'ag-dms-lightbox';
      lb.setAttribute('data-testid', 'ag-dual-mode-lightbox');
      lb.setAttribute('data-mode', modeKey === 'compact' ? 'compact' : 'full');
      lb.setAttribute('role', 'dialog');
      lb.setAttribute('aria-modal', 'true');
      lb.setAttribute('aria-label', titleText || '');

      const stage = doc.createElement('div');
      stage.className = 'ag-dms-lightbox-stage';
      stage.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
      });

      const bar = doc.createElement('div');
      bar.className = 'ag-dms-lightbox-bar';
      const ttl = doc.createElement('span');
      ttl.className = 'ag-dms-lightbox-title';
      ttl.textContent = String(titleText || '');
      bar.appendChild(ttl);

      const lbClose = doc.createElement('button');
      lbClose.type = 'button';
      lbClose.className = 'ag-dms-lightbox-close';
      lbClose.textContent = '×';
      lbClose.setAttribute('data-testid', 'ag-dual-mode-lightbox-close');
      lbClose.setAttribute('aria-label', String(closeAria || 'Close'));
      lbClose.title = String(closeAria || 'Close');
      lbClose.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        closeLightbox(true);
      });
      bar.appendChild(lbClose);
      stage.appendChild(bar);

      const bigImg = doc.createElement('img');
      bigImg.className = 'ag-dms-lightbox-img';
      bigImg.src = src;
      bigImg.alt = String(titleText || '');
      bigImg.draggable = false;
      bigImg.decoding = 'async';
      bigImg.setAttribute('data-testid', 'ag-dual-mode-lightbox-img');
      stage.appendChild(bigImg);

      lb.appendChild(stage);
      lb.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        if (ev?.target === lb) closeLightbox(true);
      });

      overlayEl.appendChild(lb);
      lightboxEl = lb;
      if (typeof lbClose.focus === 'function') {
        try { lbClose.focus({ preventScroll: true }); } catch {
          try { lbClose.focus(); } catch { }
        }
      }
    }

    function getActiveDialogScope() {
      if (lightboxEl && lightboxEl.isConnected !== false) return lightboxEl;
      return overlayEl;
    }

    function getDialogFocusables() {
      const scope = getActiveDialogScope();
      if (!scope || typeof scope.querySelectorAll !== 'function') return [];
      return Array.from(scope.querySelectorAll('button:not([disabled]):not([hidden]), [href], [tabindex]:not([tabindex="-1"])'))
        .filter((el) => el && el.isConnected !== false && !el.hidden);
    }

    function restorePrevFocus() {
      const target = prevFocusEl;
      prevFocusEl = null;
      if (target && target.isConnected !== false && typeof target.focus === 'function') {
        try { target.focus({ preventScroll: true }); } catch {
          try { target.focus(); } catch { }
        }
      }
    }

    function ensureStyle() {
      if (!doc || !doc.head) return;
      let st = doc.getElementById?.(DUAL_MODE_SHOWCASE_STYLE_ID);
      if (st) {
        if (st.textContent !== DUAL_MODE_SHOWCASE_CSS) st.textContent = DUAL_MODE_SHOWCASE_CSS;
        return;
      }
      st = doc.createElement('style');
      st.id = DUAL_MODE_SHOWCASE_STYLE_ID;
      st.setAttribute('data-ag-ws-owned', 'true');
      st.textContent = DUAL_MODE_SHOWCASE_CSS;
      doc.head.appendChild(st);
    }

    function addTracked(target, type, fn, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, fn, options);
      activeListeners.add({ target, type, fn, options });
    }

    function clearListeners() {
      for (const rec of Array.from(activeListeners)) {
        try { rec.target.removeEventListener(rec.type, rec.fn, rec.options); } catch { }
      }
      activeListeners.clear();
    }

    function unmount(restoreFocus = false) {
      closeLightbox(false);
      clearListeners();
      visible = false;
      activeForce = false;
      lastSig = '';
      if (overlayEl) {
        try { overlayEl.remove(); } catch { }
        overlayEl = null;
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        for (const n of Array.from(doc.querySelectorAll(`[data-ag-dual-mode-showcase="true"], #${DUAL_MODE_SHOWCASE_ID}`))) {
          try { n.remove(); } catch { }
        }
      }
      if (restoreFocus) restorePrevFocus();
      else prevFocusEl = null;
    }

    function close(reason = 'dismiss') {
      const wasVisible = visible;
      unmount(wasVisible);
      if (wasVisible) {
        try { opts.onDismiss?.(reason); } catch { }
      }
    }

    function choose(mode) {
      const next = mode === 'compact' ? 'compact' : 'full';
      unmount(true);
      try { opts.onChooseMode?.(next); } catch { }
    }

    function render(params = {}) {
      if (disposed || !doc || !doc.body) return { visible: false };
      const forceOpen = Boolean(params.force || activeForce);
      if (!forceOpen && params.shouldShow === false) {
        unmount();
        return { visible: false };
      }
      ensureStyle();
      const lang = resolveLang(params.lang || 'zh-CN');
      const copy = getCopy(lang);
      const theme = params.theme === 'light' ? 'light' : 'dark';
      const currentMode = params.displayMode === 'compact' ? 'compact' : 'full';
      const isRtl = typeof globalThis !== 'undefined' && typeof globalThis.__AG_IS_RTL_PANEL_LANG__ === 'function'
        ? Boolean(globalThis.__AG_IS_RTL_PANEL_LANG__(lang))
        : (lang === 'ar' || /^ar(?:[-_]|$)/i.test(String(params.lang || '')));
      const sig = `${lang}|${theme}|${currentMode}|${isRtl ? 'rtl' : 'ltr'}`;

      let justMounted = false;
      if (!overlayEl || !overlayEl.isConnected) {
        const capturedActive = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
        unmount(false);
        prevFocusEl = capturedActive;
        justMounted = true;
        overlayEl = doc.createElement('div');
        overlayEl.id = DUAL_MODE_SHOWCASE_ID;
        overlayEl.setAttribute('data-ag-dual-mode-showcase', 'true');
        overlayEl.setAttribute('data-ag-ws-owned', 'true');
        overlayEl.setAttribute('data-ag-plugin-i18n', 'true');
        overlayEl.classList?.add?.('ag-i18n-skip-editor-instance');
        overlayEl.setAttribute('data-testid', 'ag-dual-mode-showcase');
        overlayEl.setAttribute('role', 'dialog');
        overlayEl.setAttribute('aria-modal', 'true');
        doc.body.appendChild(overlayEl);

        const onBackdropClick = (ev) => {
          if (ev?.target === overlayEl) close('backdrop');
        };
        const onKeyDown = (ev) => {
          if (ev?.key === 'Escape') {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            if (lightboxEl && lightboxEl.isConnected !== false) {
              closeLightbox(true);
              return;
            }
            close('escape');
            return;
          }
          if (ev?.key === 'Tab') {
            const scope = getActiveDialogScope();
            const focusables = getDialogFocusables();
            if (!focusables.length) {
              if (lightboxEl && lightboxEl.isConnected !== false) {
                ev.preventDefault?.();
              }
              return;
            }
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            const cur = doc.activeElement;
            if (ev.shiftKey) {
              if (cur === first || !scope?.contains?.(cur)) {
                ev.preventDefault?.();
                try { last.focus(); } catch { }
              }
            } else if (cur === last || !scope?.contains?.(cur)) {
              ev.preventDefault?.();
              try { first.focus(); } catch { }
            }
          }
        };
        addTracked(overlayEl, 'click', onBackdropClick);
        addTracked(doc, 'keydown', onKeyDown, true);
      }

      visible = true;
      activeForce = forceOpen;

      if (sig === lastSig && overlayEl.childElementCount > 0) {
        return { visible: true, skipped: true };
      }
      lastSig = sig;
      overlayEl.setAttribute('data-theme', theme);
      if (isCompactLiteMode(doc)) overlayEl.setAttribute(COMPACT_LITE_MODE_ATTR, 'true');
      else overlayEl.removeAttribute?.(COMPACT_LITE_MODE_ATTR);
      overlayEl.setAttribute('dir', isRtl ? 'rtl' : 'ltr');
      overlayEl.setAttribute('aria-label', copy.showcaseTitle);

      const mk = (tag, cls, txt) => {
        const node = doc.createElement(tag);
        if (cls) node.className = cls;
        if (txt !== undefined && txt !== null) node.textContent = String(txt);
        return node;
      };

      const dialog = mk('div', 'ag-dms-dialog');
      dialog.setAttribute('data-testid', 'ag-dual-mode-showcase-dialog');

      const head = mk('div', 'ag-dms-head');
      const headTxt = mk('div', 'ag-dms-head-txt');
      headTxt.appendChild(mk('h3', 'ag-dms-title', copy.showcaseTitle));
      headTxt.appendChild(mk('p', 'ag-dms-sub', copy.showcaseSubtitle));
      head.appendChild(headTxt);

      const closeBtn = mk('button', 'ag-dms-close', '×');
      closeBtn.type = 'button';
      closeBtn.setAttribute('data-testid', 'ag-dual-mode-showcase-close');
      closeBtn.setAttribute('aria-label', copy.showcaseCloseAria);
      closeBtn.title = copy.showcaseCloseAria;
      closeBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        close('close_button');
      });
      head.appendChild(closeBtn);
      dialog.appendChild(head);

      const grid = mk('div', 'ag-dms-grid');
      const buildCard = (modeKey) => {
        const isCompact = modeKey === 'compact';
        const isCurrent = currentMode === modeKey;
        const card = mk('div', `ag-dms-card${isCurrent ? ' is-current' : ''}`);
        card.setAttribute('data-mode', modeKey);
        card.setAttribute('data-testid', isCompact ? 'ag-dual-mode-card-compact' : 'ag-dual-mode-card-full');

        const preview = mk('div', 'ag-dms-preview');
        const previewAlt = isCompact ? copy.showcaseCompactTitle : copy.showcaseFullTitle;
        const previewSrc = resolveShowcasePreviewSrc(modeKey, theme);
        preview.setAttribute('role', 'button');
        preview.setAttribute('tabindex', '0');
        preview.setAttribute('aria-label', previewAlt);
        preview.setAttribute('data-testid', isCompact ? 'ag-dual-mode-preview-compact' : 'ag-dual-mode-preview-full');
        if (previewSrc) {
          const img = doc.createElement('img');
          img.className = 'ag-dms-preview-img';
          img.src = previewSrc;
          img.alt = previewAlt;
          img.draggable = false;
          img.decoding = 'async';
          img.setAttribute('data-testid', isCompact ? 'ag-dual-mode-img-compact' : 'ag-dual-mode-img-full');
          preview.appendChild(img);
          const zoomHint = mk('span', 'ag-dms-preview-zoom-hint');
          zoomHint.setAttribute('aria-hidden', 'true');
          if (typeof doc.createElementNS === 'function') {
            const zSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
            zSvg.setAttribute('class', 'ag-dms-zoom-ico');
            zSvg.setAttribute('width', '13');
            zSvg.setAttribute('height', '13');
            zSvg.setAttribute('viewBox', '0 0 24 24');
            zSvg.setAttribute('fill', 'none');
            zSvg.setAttribute('stroke', 'currentColor');
            zSvg.setAttribute('stroke-width', '2');
            zSvg.setAttribute('stroke-linecap', 'round');
            zSvg.setAttribute('stroke-linejoin', 'round');
            const c = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
            c.setAttribute('cx', '11');
            c.setAttribute('cy', '11');
            c.setAttribute('r', '7');
            const p = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
            p.setAttribute('d', 'M20 20l-3.8-3.8M11 8v6M8 11h6');
            zSvg.appendChild(c);
            zSvg.appendChild(p);
            zoomHint.appendChild(zSvg);
          } else {
            zoomHint.textContent = '+';
          }
          preview.appendChild(zoomHint);
        } else {
          preview.appendChild(buildDualModePreviewSvg(doc, modeKey, theme));
        }
        const handleOpenLightbox = (ev) => {
          ev?.stopPropagation?.();
          if (!previewSrc) return;
          openLightbox(modeKey, theme, previewAlt, copy.showcaseCloseAria, preview);
        };
        preview.addEventListener('click', handleOpenLightbox);
        preview.addEventListener('keydown', (ev) => {
          if (ev?.key === 'Enter' || ev?.key === ' ') {
            ev?.preventDefault?.();
            handleOpenLightbox(ev);
          }
        });
        card.appendChild(preview);

        const cHead = mk('div', 'ag-dms-card-head');
        const cTitleWrap = mk('div', 'ag-dms-card-title-wrap');
        cTitleWrap.appendChild(mk('span', 'ag-dms-card-title', isCompact ? copy.showcaseCompactTitle : copy.showcaseFullTitle));
        cTitleWrap.appendChild(mk('span', 'ag-dms-card-tag', isCompact ? copy.showcaseCompactTag : copy.showcaseFullTag));
        cHead.appendChild(cTitleWrap);
        if (isCurrent) {
          const curBadge = mk('span', 'ag-dms-current-badge', copy.showcaseCurrentBadge);
          curBadge.setAttribute('data-testid', 'ag-dual-mode-badge-current');
          cHead.appendChild(curBadge);
        }
        card.appendChild(cHead);

        const ul = mk('ul', 'ag-dms-list');
        const bullets = isCompact
          ? [copy.showcaseCompactBullet1, copy.showcaseCompactBullet2, copy.showcaseCompactBullet3]
          : [copy.showcaseFullBullet1, copy.showcaseFullBullet2, copy.showcaseFullBullet3];
        for (const b of bullets) {
          ul.appendChild(mk('li', '', b));
        }
        card.appendChild(ul);

        const btnLabel = isCompact
          ? (isCurrent ? copy.showcaseCompactKeepBtn : copy.showcaseCompactUseBtn)
          : (isCurrent ? copy.showcaseFullKeepBtn : copy.showcaseFullUseBtn);
        const btn = mk('button', `ag-dms-btn${!isCurrent || !isCompact ? ' is-primary' : ''}`, btnLabel);
        btn.type = 'button';
        btn.setAttribute('data-testid', isCompact ? 'ag-dual-mode-choose-compact' : 'ag-dual-mode-choose-full');
        btn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          choose(modeKey);
        });
        card.appendChild(btn);
        return card;
      };

      grid.appendChild(buildCard('compact'));
      grid.appendChild(buildCard('full'));
      dialog.appendChild(grid);

      dialog.appendChild(mk('div', 'ag-dms-foot', copy.showcaseFooterHint));

      closeLightbox(false);
      if (typeof overlayEl.replaceChildren === 'function') overlayEl.replaceChildren(dialog);
      else { overlayEl.innerHTML = ''; overlayEl.appendChild(dialog); }

      if (justMounted) {
        const focusTarget = dialog.querySelector?.('.ag-dms-btn.is-primary') || closeBtn;
        if (focusTarget && typeof focusTarget.focus === 'function') {
          try { focusTarget.focus({ preventScroll: true }); } catch {
            try { focusTarget.focus(); } catch { }
          }
        }
      }

      return { visible: true, lang, theme, displayMode: currentMode };
    }

    function open(params = {}) {
      activeForce = true;
      return render({ ...params, force: true, shouldShow: true });
    }

    function sync(params = {}) {
      if (activeForce && visible) {
        return render({ ...params, force: true, shouldShow: true });
      }
      return render(params);
    }

    function dispose() {
      disposed = true;
      unmount();
    }

    return {
      open,
      sync,
      close,
      unmount,
      dispose,
      isVisible: () => Boolean(visible && overlayEl && overlayEl.isConnected),
      isLightboxVisible: () => Boolean(lightboxEl && lightboxEl.isConnected !== false),
      getListenerStats() {
        return {
          listenerCount: activeListeners.size,
          visible: Boolean(visible && overlayEl && overlayEl.isConnected)
        };
      }
    };
  }

  function renderCompactContextIntoNativePopover(panelEl, ctxModel, opts = {}) {
    if (!panelEl || !ctxModel) return false;
    const doc = opts.document || panelEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return false;

    if (doc.head) {
      let st = doc.getElementById?.(COMPACT_STYLE_ID);
      if (!st) {
        st = doc.createElement('style');
        st.id = COMPACT_STYLE_ID;
        st.setAttribute('data-ag-ws-owned', 'true');
        st.textContent = COMPACT_PANE_CSS;
        doc.head.appendChild(st);
      } else if (st.textContent !== COMPACT_PANE_CSS) {
        st.textContent = COMPACT_PANE_CSS;
      }
    }

    let hasHostDivider = false;
    let shouldCheckDivider = false;
    try {
      const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
      const nextSibling = panelEl.nextElementSibling || null;
      if (nextSibling && win && typeof win.getComputedStyle === 'function') {
        shouldCheckDivider = true;
        const nextStyle = win.getComputedStyle(nextSibling);
        const panelStyle = win.getComputedStyle(panelEl);
        hasHostDivider = (parseFloat(nextStyle?.borderTopWidth) || 0) > 0
          || (parseFloat(panelStyle?.borderBottomWidth) || 0) > 0;
      }
    } catch { }

    const children = Array.from(panelEl.children || []);
    for (let i = 1; i < children.length; i++) {
      const ch = children[i];
      if (!ch) continue;
      if (ch.getAttribute?.('data-ag-rp-native-entry') === 'true') continue;
      if (ch.getAttribute?.('data-ag-native-popover-compact') === 'true') continue;
      setAttrIfChanged(ch, 'data-ag-native-replaced', 'true');
      if (!ch.hidden) ch.hidden = true;
    }

    const existingWrap = panelEl.querySelector?.('[data-ag-native-popover-compact="true"]') || null;
    const isFreshMount = !existingWrap;
    let wrap = existingWrap;
    if (!wrap) {
      wrap = markOwned(doc.createElement('div'));
      wrap.setAttribute('data-ag-native-popover-compact', 'true');
      wrap.setAttribute('data-testid', 'ag-native-popover-compact-breakdown');
      const entryBtn = panelEl.querySelector?.('[data-ag-rp-native-entry="true"]');
      if (entryBtn && entryBtn.parentElement === panelEl) {
        panelEl.insertBefore(wrap, entryBtn);
      } else {
        panelEl.appendChild(wrap);
      }
    }

    try {
      if (shouldCheckDivider && !hasHostDivider) setAttrIfChanged(wrap, 'data-ag-pop-soft-divider', 'true');
      else removeAttrIfPresent(wrap, 'data-ag-pop-soft-divider');
    } catch { }

    const lang = resolveLang(ctxModel.lang || 'zh-CN');
    const copy = getCopy(lang);
    const theme = ctxModel.theme === 'light' ? 'light' : 'dark';
    const pal = COMPACT_PALETTE[theme];
    wrap.setAttribute('data-theme', theme);

    const expandedSet = opts.expandedSet instanceof Set ? opts.expandedSet : new Set();
    if (isFreshMount) {
      if (opts.preserveInitialExpanded !== true) {
        expandedSet.clear();
      }
      wrap.__agPopPinnedKey = null;
      wrap.__agPopShowAllKeys = new Set();
    }
    if (!(wrap.__agPopShowAllKeys instanceof Set)) {
      wrap.__agPopShowAllKeys = new Set();
    }
    const showAllKeysSet = wrap.__agPopShowAllKeys;
    if (opts.triggerEl && opts.triggerEl.isConnected !== false) {
      wrap.__agPopTriggerEl = opts.triggerEl;
    }

    let pinnedKey = typeof wrap.__agPopPinnedKey === 'string' ? wrap.__agPopPinnedKey : null;
    if (pinnedKey && !(ctxModel.rows || []).some(r => r.key === pinnedKey)) {
      pinnedKey = null;
      wrap.__agPopPinnedKey = null;
    }

    const mk = (tag, cls, txt) => {
      const el = doc.createElement(tag);
      if (cls) el.className = cls;
      if (txt !== undefined && txt !== null) el.textContent = String(txt);
      return el;
    };

    const applyHl = (key) => {
      if (key) wrap.setAttribute('data-hl-key', key);
      else wrap.removeAttribute('data-hl-key');
      for (const s of Array.from(wrap.querySelectorAll?.('[data-cp-seg-key]') || [])) {
        s.classList.toggle('is-hl', Boolean(key && s.getAttribute('data-cp-seg-key') === key));
      }
      for (const r of Array.from(wrap.querySelectorAll?.('[data-cp-row-key]') || [])) {
        r.classList.toggle('is-hl', Boolean(key && r.getAttribute('data-cp-row-key') === key));
      }
    };

    const buildPopoverDataSig = () => {
      const fc = ctxModel.forecast || {};
      const rowsSig = (ctxModel.rows || []).map(r => `${r.key}:${r.tokens}:${r.count}:${r.barWidthPct}:${(r.children || []).length}`).join('|');
      const defSig = (ctxModel.deferredItems || []).map(d => `${d.key}:${d.tokens}`).join('|');
      return [
        lang,
        theme,
        ctxModel.usedTokens,
        ctxModel.limitTokens,
        ctxModel.usedPct,
        fc.compactionLinePctOfWindow,
        fc.windowRemainingTokens,
        rowsSig,
        defSig
      ].join('||');
    };

    const resolvePopoverContainers = () => {
      const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
      let popBox = panelEl.closest?.('[data-radix-popper-content-wrapper]') || null;
      if (!popBox) {
        let cur = panelEl;
        for (let i = 0; i < 6 && cur && cur !== doc.body && cur !== doc.documentElement; i++) {
          const st = win?.getComputedStyle?.(cur);
          if (st && (st.position === 'fixed' || st.position === 'absolute')) {
            popBox = cur;
            break;
          }
          cur = cur.parentElement;
        }
      }
      if (!popBox || popBox === doc.body || popBox === doc.documentElement) {
        popBox = panelEl.parentElement && panelEl.parentElement !== doc.body ? panelEl.parentElement : panelEl;
      }
      const isRadixWrapper = Boolean(popBox?.hasAttribute?.('data-radix-popper-content-wrapper'));
      let cardEl = isRadixWrapper ? (popBox.firstElementChild || panelEl) : popBox;
      if (!cardEl || cardEl === doc.body || cardEl === doc.documentElement) cardEl = panelEl;
      return { popBox, cardEl, isRadixWrapper, win };
    };

    const resolvePopoverTriggerIndicator = (popBox, triggerHint, rawBoxRect) => {
      const allIndicators = Array.from(doc.querySelectorAll?.('[data-testid="context-usage-indicator"]') || []);
      if (allIndicators.length === 0) return null;
      const visibleIndicators = allIndicators.filter(ind => {
        if (!ind || ind.isConnected === false) return false;
        const r = ind.getBoundingClientRect?.();
        return Boolean(r && (r.width > 0 || r.height > 0));
      });
      const pool = visibleIndicators.length > 0 ? visibleIndicators : allIndicators;
      const openPool = pool.filter(ind => (
        ind.getAttribute?.('aria-expanded') === 'true'
        || ind.getAttribute?.('data-state') === 'open'
      ));

      if (triggerHint && triggerHint.isConnected !== false && pool.includes(triggerHint)) {
        const hintClosed = (
          triggerHint.getAttribute?.('aria-expanded') === 'false'
          || triggerHint.getAttribute?.('data-state') === 'closed'
        );
        if (!hintClosed || openPool.length === 0 || openPool.includes(triggerHint)) {
          return triggerHint;
        }
      }

      const ids = new Set();
      let cur = panelEl;
      for (let i = 0; i < 6 && cur && cur !== doc.body; i++) {
        if (cur.id) ids.add(cur.id);
        cur = cur.parentElement;
      }
      if (popBox?.id) ids.add(popBox.id);
      if (ids.size > 0) {
        const byCtrl = pool.find(ind => {
          const cid = ind.getAttribute?.('aria-controls');
          return Boolean(cid && ids.has(cid));
        });
        if (byCtrl) return byCtrl;
      }

      if (openPool.length === 1) return openPool[0];

      const candidates = openPool.length > 0 ? openPool : pool;
      if (rawBoxRect && (rawBoxRect.width > 0 || rawBoxRect.height > 0)) {
        const bcx = rawBoxRect.left + rawBoxRect.width * 0.5;
        const bcy = rawBoxRect.top + rawBoxRect.height * 0.5;
        let best = candidates[0];
        let bestDist = Infinity;
        for (const ind of candidates) {
          const ir = ind.getBoundingClientRect?.();
          if (!ir) continue;
          const icx = ir.left + ir.width * 0.5;
          const icy = ir.top + ir.height * 0.5;
          const dy = Math.min(Math.abs(rawBoxRect.top - ir.bottom), Math.abs(rawBoxRect.bottom - ir.top), Math.abs(bcy - icy));
          const dist = Math.hypot(bcx - icx, dy);
          if (dist < bestDist) {
            bestDist = dist;
            best = ind;
          }
        }
        return best;
      }
      return candidates[0] || null;
    };

    const syncNativePopoverViewportBounds = (triggerHint = null) => {
      try {
        if (!panelEl.isConnected) return;
        const { popBox, cardEl, win } = resolvePopoverContainers();
        if (!popBox || popBox === doc.body || !cardEl) return;

        const SAFE_MARGIN = 12;
        const GAP = 10;
        const vh = win?.innerHeight || 900;
        const vw = win?.innerWidth || 1280;

        if (popBox.style.marginTop) popBox.style.marginTop = '';
        if (popBox.style.marginLeft) popBox.style.marginLeft = '';
        const preRect = popBox.getBoundingClientRect?.();

        const ind = resolvePopoverTriggerIndicator(popBox, triggerHint || wrap.__agPopTriggerEl || null, preRect);
        if (ind) wrap.__agPopTriggerEl = ind;
        const indRect = ind?.getBoundingClientRect?.();
        const hasValidIndRect = Boolean(indRect && (indRect.width > 0 || indRect.height > 0));

        const explicitSide = String(
          cardEl.getAttribute?.('data-side')
          || popBox.getAttribute?.('data-side')
          || panelEl.getAttribute?.('data-side')
          || ''
        ).trim().toLowerCase();
        const placement = (explicitSide === 'top' || explicitSide === 'bottom')
          ? explicitSide
          : (hasValidIndRect ? (indRect.top > vh * 0.5 ? 'top' : 'bottom') : 'top');

        const rawAvailH = placement === 'top'
          ? Math.floor((hasValidIndRect ? indRect.top : (vh - 80)) - SAFE_MARGIN - GAP)
          : Math.floor(vh - (hasValidIndRect ? indRect.bottom : 44) - SAFE_MARGIN - GAP);
        const availH = Math.max(200, Math.min(vh - SAFE_MARGIN * 2, rawAvailH));

        cardEl.style.boxSizing = 'border-box';
        cardEl.style.maxHeight = `${availH}px`;
        cardEl.style.overflowY = 'auto';
        cardEl.style.overflowX = 'hidden';
        cardEl.style.overscrollBehavior = 'contain';

        const rawRect = popBox.getBoundingClientRect?.();
        if (!rawRect || !(rawRect.height > 0 && rawRect.width > 0)) return;

        let dy = 0;
        if (placement === 'top' && hasValidIndRect) {
          const targetBottom = indRect.top - GAP;
          if (rawRect.bottom > indRect.top - 4 || rawRect.bottom < indRect.top - 28) {
            dy = targetBottom - rawRect.bottom;
          }
          if (rawRect.top + dy < SAFE_MARGIN) {
            dy = SAFE_MARGIN - rawRect.top;
          }
          if (rawRect.bottom + dy > vh - SAFE_MARGIN) {
            const clampedDown = (vh - SAFE_MARGIN) - rawRect.bottom;
            dy = Math.max(SAFE_MARGIN - rawRect.top, Math.min(dy, clampedDown));
          }
        } else if (placement === 'bottom') {
          if (rawRect.top < SAFE_MARGIN) {
            dy = SAFE_MARGIN - rawRect.top;
          } else if (rawRect.bottom > vh - SAFE_MARGIN) {
            const shiftUp = (vh - SAFE_MARGIN) - rawRect.bottom;
            dy = Math.max(SAFE_MARGIN - rawRect.top, shiftUp);
          }
        } else {
          if (rawRect.top < SAFE_MARGIN) dy = SAFE_MARGIN - rawRect.top;
          else if (rawRect.bottom > vh - SAFE_MARGIN) dy = Math.max(SAFE_MARGIN - rawRect.top, (vh - SAFE_MARGIN) - rawRect.bottom);
        }

        if (Math.abs(dy) > 1) {
          popBox.style.marginTop = `${Math.round(dy)}px`;
        }

        let dx = 0;
        if (rawRect.right > vw - SAFE_MARGIN) {
          dx = (vw - SAFE_MARGIN) - rawRect.right;
        } else if (rawRect.left < SAFE_MARGIN) {
          dx = SAFE_MARGIN - rawRect.left;
        }
        if (rawRect.left + dx < SAFE_MARGIN) {
          dx = SAFE_MARGIN - rawRect.left;
        }
        if (Math.abs(dx) > 1) {
          popBox.style.marginLeft = `${Math.round(dx)}px`;
        }
      } catch { }
    };

    const scheduleBoundsSync = () => {
      syncNativePopoverViewportBounds(wrap.__agPopTriggerEl || null);
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          if (panelEl.isConnected) syncNativePopoverViewportBounds(wrap.__agPopTriggerEl || null);
        });
      }
    };

    const dataSig = buildPopoverDataSig();
    if (!opts.force && wrap.childElementCount > 0 && wrap.__agPopDataSig === dataSig) {
      applyHl(pinnedKey);
      syncNativePopoverViewportBounds(wrap.__agPopTriggerEl || null);
      return true;
    }

    const POPOVER_DETAIL_INITIAL_LIMIT = 8;
    const createCaretEl = () => {
      const caret = mk('span', 'ag-cp-pop-caret');
      caret.setAttribute('aria-hidden', 'true');
      caret.innerHTML = '<svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5L8 6L4.5 9.5"/></svg>';
      return caret;
    };

    const buildPopoverRowDetailEl = (row, onRebuildDetail) => {
      if (!row?.children || row.children.length === 0) return null;
      const det = mk('div', 'ag-cp-detail');
      det.setAttribute('data-testid', `ag-popover-detail-${row.key}`);
      const hasLocalScanChildren = row.children.some(ch => ch?.source === 'local_scan');
      if (hasLocalScanChildren) {
        const hintEl = mk('div', 'ag-cp-detail-meta', copy.detailSourceLocalScan);
        hintEl.setAttribute('data-testid', `ag-popover-local-scan-${row.key}`);
        det.appendChild(hintEl);
      }
      const totalCount = row.children.length;
      const isShowingAll = showAllKeysSet.has(row.key);
      const visibleChildren = (totalCount > POPOVER_DETAIL_INITIAL_LIMIT && !isShowingAll)
        ? row.children.slice(0, POPOVER_DETAIL_INITIAL_LIMIT)
        : row.children;
      for (const ch of visibleChildren) {
        const sub = mk('div', 'ag-cp-subrow');
        if (ch.source) sub.setAttribute('data-cp-item-source', ch.source);
        const csw = mk('span', 'ag-cp-subrow-sw');
        csw.style.backgroundColor = ch.color || row.color;
        sub.appendChild(csw);
        const lblWrap = mk('span', 'ag-cp-subrow-label');
        lblWrap.appendChild(doc.createTextNode(ch.label));
        const localScanTag = ch.source === 'local_scan' ? copy.detailSourceLocalScan : '';
        const metaText = [ch.meta || '', localScanTag].filter(Boolean).join(' · ');
        if (metaText) lblWrap.appendChild(mk('span', 'ag-cp-subrow-meta', metaText));
        lblWrap.title = metaText ? `${ch.label} · ${metaText}` : ch.label;
        sub.appendChild(lblWrap);
        sub.appendChild(mk('span', 'ag-cp-num', formatTokensDisplay(ch.displayTokens ?? ch.tokens, lang)));
        sub.appendChild(mk('span', 'ag-cp-pct', formatPctDisplay(ch.pctOfDenom, { lang, dashWhenMissing: true })));
        if (typeof opts.onOpenContextItem === 'function') {
          bindClickableContextItem(sub, ch, copy, opts.onOpenContextItem);
        }
        det.appendChild(sub);
      }
      if (totalCount > POPOVER_DETAIL_INITIAL_LIMIT) {
        const remain = totalCount - POPOVER_DETAIL_INITIAL_LIMIT;
        const moreBtn = mk(
          'button',
          'ag-cp-pop-more-btn',
          isShowingAll ? copy.popoverCollapseMore : `+${remain} ${copy.popoverMoreSuffix}`
        );
        moreBtn.type = 'button';
        moreBtn.setAttribute('data-testid', `ag-popover-more-${row.key}`);
        moreBtn.setAttribute('aria-expanded', isShowingAll ? 'true' : 'false');
        moreBtn.addEventListener('click', (ev) => {
          ev?.preventDefault?.();
          ev?.stopPropagation?.();
          if (showAllKeysSet.has(row.key)) showAllKeysSet.delete(row.key);
          else showAllKeysSet.add(row.key);
          if (typeof onRebuildDetail === 'function') onRebuildDetail();
        });
        det.appendChild(moreBtn);
      }
      return det;
    };

    const findPopoverDirectDetailEl = (liEl) => {
      if (!liEl) return null;
      for (const ch of Array.from(liEl.children || [])) {
        if (ch?.classList?.contains?.('ag-cp-detail')) return ch;
      }
      return null;
    };

    const draw = () => {
      const { cardEl: scrollHost } = resolvePopoverContainers();
      const savedScrollTop = scrollHost && Number.isFinite(scrollHost.scrollTop) ? scrollHost.scrollTop : 0;

      const frag = doc.createDocumentFragment();
      const fc = ctxModel.forecast || {};
      const popRowDomByKey = new Map();

      const rebuildDetailInPlace = (rowKey) => {
        const entry = popRowDomByKey.get(rowKey);
        if (!entry) return;
        const { row, li } = entry;
        const { cardEl } = resolvePopoverContainers();
        const prevTop = cardEl ? cardEl.scrollTop : 0;
        const existingDet = findPopoverDirectDetailEl(li);
        const nextDet = buildPopoverRowDetailEl(row, () => rebuildDetailInPlace(rowKey));
        if (existingDet && nextDet) existingDet.replaceWith(nextDet);
        else if (existingDet) existingDet.remove();
        else if (nextDet) li.appendChild(nextDet);
        if (cardEl && prevTop > 0) cardEl.scrollTop = prevTop;
        scheduleBoundsSync();
      };

      const pickFallbackPinnedKey = () => {
        const validKeys = new Set((ctxModel.rows || []).map(r => r.key));
        let last = null;
        for (const k of expandedSet) {
          if (validKeys.has(k)) last = k;
        }
        return last;
      };

      const togglePopoverRowInPlace = (rowKey) => {
        const entry = popRowDomByKey.get(rowKey);
        if (!entry) return;
        const { row, li, rEl, hasDetail } = entry;
        if (!hasDetail) {
          pinnedKey = pinnedKey === row.key ? null : row.key;
          wrap.__agPopPinnedKey = pinnedKey;
          applyHl(pinnedKey);
          return;
        }
        const existingDet = findPopoverDirectDetailEl(li);
        const isCurrentlyExpanded = expandedSet.has(row.key) || Boolean(existingDet);
        if (isCurrentlyExpanded) {
          expandedSet.delete(row.key);
          if (existingDet) existingDet.remove();
          rEl.setAttribute('aria-expanded', 'false');
          if (pinnedKey === row.key) {
            pinnedKey = pickFallbackPinnedKey();
            wrap.__agPopPinnedKey = pinnedKey;
          }
          applyHl(pinnedKey);
        } else {
          expandedSet.add(row.key);
          pinnedKey = row.key;
          wrap.__agPopPinnedKey = pinnedKey;
          rEl.setAttribute('aria-expanded', 'true');
          if (!existingDet) {
            const det = buildPopoverRowDetailEl(row, () => rebuildDetailInPlace(row.key));
            if (det) li.appendChild(det);
          }
          applyHl(pinnedKey);
        }
        scheduleBoundsSync();
      };

      const popBs = ctxModel.ballastSummary;
      const usageRow = mk('div', 'ag-cp-usage');
      if (popBs?.active && popBs.tooltip) {
        usageRow.title = popBs.tooltip;
      }
      const pctText = ctxModel.usedPct !== null
        ? `${copy.usedPrefix} ${formatPctDisplay(ctxModel.usedPct, { lang, usedTokens: ctxModel.usedTokens, limitTokens: ctxModel.limitTokens })}`
        : `${copy.usedPrefix} ${copy.unknown}`;
      const usedStr = formatTokensDisplay(ctxModel.usedTokens, lang);
      const limitStr = formatTokensDisplay(ctxModel.limitTokens, lang);
      const popLeft = mk('span', 'ag-cp-usage-left');
      popLeft.appendChild(mk('span', 'ag-cp-usage-pct', pctText));
      if (popBs?.heavyWarn && popBs.heavyBadgeText) {
        const popBadge = mk('span', 'ag-cp-chip ag-cp-amber-chip', popBs.heavyBadgeText);
        popBadge.setAttribute('data-testid', 'ag-popover-ballast-badge');
        popBadge.title = popBs.tooltip;
        popLeft.appendChild(popBadge);
      }
      usageRow.appendChild(popLeft);
      usageRow.appendChild(mk('span', 'ag-cp-usage-ratio', `${usedStr} / ${limitStr}`));
      frag.appendChild(usageRow);

      const barWrap = mk('div', 'ag-cp-bar-wrap');
      if (popBs?.active && popBs.tooltip) {
        barWrap.title = popBs.tooltip;
      }
      const bar = mk('div', 'ag-cp-bar');
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', `${pctText} ${usedStr} / ${limitStr}`);
      for (const row of (ctxModel.rows || [])) {
        if (!(row.barWidthPct > 0)) continue;
        const seg = mk('span', 'ag-cp-seg');
        seg.style.width = `${Math.max(0.4, row.barWidthPct).toFixed(2)}%`;
        seg.style.backgroundColor = row.color;
        seg.setAttribute('data-cp-seg-key', row.key);
        seg.title = `${row.label}: ${formatTokensDisplay(row.tokens, lang)} (${formatPctDisplay(row.pctOfDenom, { lang })})`;
        seg.addEventListener('mouseenter', () => applyHl(row.key));
        seg.addEventListener('mouseleave', () => applyHl(pinnedKey));
        seg.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          togglePopoverRowInPlace(row.key);
        });
        bar.appendChild(seg);
      }
      barWrap.appendChild(bar);
      if (fc.hasCompactionLine && fc.compactionLinePctOfWindow !== null) {
        const cline = mk('div', 'ag-cp-cline');
        cline.style.left = `${Math.min(99, Math.max(1, fc.compactionLinePctOfWindow)).toFixed(1)}%`;
        barWrap.appendChild(cline);
      }
      frag.appendChild(barWrap);

      const scrollArea = mk('div', 'ag-cp-pop-scroll');
      const ul = mk('ul', 'ag-cp-rows');
      for (const row of (ctxModel.rows || [])) {
        const li = mk('li', '');
        const hasDetail = Array.isArray(row.children) && row.children.length > 0;
        const isExp = hasDetail && expandedSet.has(row.key);
        const rEl = mk('div', 'ag-cp-row');
        rEl.setAttribute('data-cp-row-key', row.key);
        if (hasDetail) {
          rEl.setAttribute('role', 'button');
          rEl.tabIndex = 0;
          rEl.setAttribute('aria-expanded', isExp ? 'true' : 'false');
        }
        const sw = mk('span', 'ag-cp-sw');
        sw.style.backgroundColor = row.color;
        const isDotted = Boolean(hasDetail || row.key === 'mcpTools' || row.key === 'skills' || row.key === 'mcpInstructions' || row.key === 'memoryFiles');
        const nameEl = mk('span', 'ag-cp-name');
        const txtSpan = mk('span', isDotted ? 'ag-cp-name-text is-dotted' : 'ag-cp-name-text', row.label);
        txtSpan.setAttribute('data-ag-i18n-ignore', 'true');
        nameEl.appendChild(txtSpan);
        if (hasDetail) {
          nameEl.appendChild(createCaretEl());
        }
        rEl.appendChild(sw);
        rEl.appendChild(nameEl);
        rEl.appendChild(mk('span', 'ag-cp-num', formatTokensDisplay(row.tokens, lang)));
        rEl.appendChild(mk('span', 'ag-cp-pct', formatPctDisplay(row.pctOfDenom, { lang, dashWhenMissing: true })));
        popRowDomByKey.set(row.key, { row, li, rEl, hasDetail });

        rEl.addEventListener('mouseenter', () => applyHl(row.key));
        rEl.addEventListener('mouseleave', () => applyHl(pinnedKey));
        rEl.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          togglePopoverRowInPlace(row.key);
        });
        if (hasDetail) {
          rEl.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              ev.stopPropagation();
              togglePopoverRowInPlace(row.key);
            }
          });
        }
        li.appendChild(rEl);

        if (isExp) {
          const det = buildPopoverRowDetailEl(row, () => rebuildDetailInPlace(row.key));
          if (det) li.appendChild(det);
        }
        ul.appendChild(li);
      }
      scrollArea.appendChild(ul);

      scrollArea.appendChild(mk('div', 'ag-cp-sep'));
      const metaUl = mk('ul', 'ag-cp-rows');
      const availRow = mk('div', 'ag-cp-row is-meta');
      const availSw = mk('span', 'ag-cp-sw');
      availSw.style.backgroundColor = pal.free;
      availRow.appendChild(availSw);
      availRow.appendChild(mk('span', 'ag-cp-name', copy.availableSpace));
      availRow.appendChild(mk('span', 'ag-cp-num', formatTokensDisplay(fc.windowRemainingTokens, lang, { dashWhenMissing: true })));
      availRow.appendChild(mk('span', 'ag-cp-pct', formatPctDisplay(fc.windowRemainingPct, { lang, dashWhenMissing: true })));
      metaUl.appendChild(availRow);

      for (const df of (ctxModel.deferredItems || [])) {
        const dRow = mk('div', 'ag-cp-row is-meta');
        const dSw = mk('span', 'ag-cp-sw');
        dSw.style.backgroundColor = pal.deferred;
        dRow.appendChild(dSw);
        dRow.appendChild(mk('span', 'ag-cp-name', df.label));
        dRow.appendChild(mk('span', 'ag-cp-num', formatTokensDisplay(df.tokens, lang)));
        dRow.appendChild(mk('span', 'ag-cp-pct', '—'));
        metaUl.appendChild(dRow);
      }
      scrollArea.appendChild(metaUl);
      frag.appendChild(scrollArea);

      if (typeof wrap.replaceChildren === 'function') wrap.replaceChildren(frag);
      else { wrap.textContent = ''; wrap.appendChild(frag); }
      wrap.__agPopDataSig = dataSig;
      if (pinnedKey) applyHl(pinnedKey);
      if (scrollHost && savedScrollTop > 0) scrollHost.scrollTop = savedScrollTop;
    };
    draw();
    scheduleBoundsSync();
    if (typeof setTimeout === 'function') {
      if (Array.isArray(panelEl.__agPopRepositionTimers)) {
        for (const oldTid of panelEl.__agPopRepositionTimers) {
          try { clearTimeout(oldTid); } catch { }
        }
      }
      panelEl.__agPopRepositionTimers = [60, 220].map(delay => setTimeout(() => {
        if (!panelEl.isConnected) return;
        syncNativePopoverViewportBounds(wrap.__agPopTriggerEl || null);
      }, delay));
    }
    return true;
  }

  function createPluginsSubmenuBridgeController(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    let disposed = false;
    const timers = new Set();
    const activeListeners = new Set();

    const clearTimers = () => {
      for (const id of timers) clearTimeout(id);
      timers.clear();
    };

    const addTracked = (target, type, fn, capture = true) => {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, fn, capture);
      activeListeners.add({ target, type, fn, capture });
    };

    const findSwarmPluginsMenus = () => {
      if (!doc || typeof doc.querySelectorAll !== 'function') return [];
      const items = Array.from(doc.querySelectorAll('[data-testid="plugins-submenu-item"]'));
      if (items.length === 0) return [];
      const seen = new Set();
      const hits = [];
      for (const item of items) {
        const container = item.parentElement || item.closest?.('[role="group"], [role="menu"]');
        if (!container || seen.has(container)) continue;
        seen.add(container);
        const swarmTpl = container.querySelector?.('[data-testid="plugins-submenu-item"][data-sidecar-id*="swarm" i]') || item;
        hits.push({ container, templateItem: swarmTpl });
      }
      return hits;
    };

    const mountIntoPluginsMenu = () => {
      if (disposed || !doc) return false;
      const hits = findSwarmPluginsMenus();
      if (!hits.length) return false;

      const lang = resolveLang(typeof opts.getLang === 'function' ? opts.getLang() : (opts.lang || 'zh-CN'));
      const copy = getCopy(lang);
      const isOpen = Boolean(typeof opts.isFullPanelOpen === 'function' ? opts.isFullPanelOpen() : false);
      const themeNow = typeof opts.getTheme === 'function' ? opts.getTheme() : (opts.theme || 'dark');
      const logoUri = getBrandLogoDataUri(themeNow);

      let mountedAny = false;
      for (const hit of hits) {
        if (!hit?.container) continue;
        let item = hit.container.querySelector?.('[data-testid="ag-plugins-submenu-context-meter"]');
        if (!item) {
          item = doc.createElement('div');
          item.setAttribute('role', 'menuitem');
          item.tabIndex = -1;
          item.setAttribute('data-testid', 'ag-plugins-submenu-context-meter');
          item.setAttribute('data-ag-plugins-submenu-entry', 'true');
          const tplCls = hit.templateItem?.className;
          if (tplCls) {
            item.className = tplCls;
            item.style.cssText = 'display:flex;align-items:center;gap:8px;padding-right:10px;cursor:pointer;';
          } else {
            item.className = 'agy-overlay-item group w-full pr-2 pl-2 text-left cursor-pointer flex items-center rounded-md';
            item.style.cssText = 'display:flex;align-items:center;gap:8px;min-height:30px;padding:5px 10px 5px 8px;border-radius:6px;cursor:pointer;';
          }
          const activateMenuItem = (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            try {
              if (typeof KeyboardEvent === 'function') {
                doc.dispatchEvent?.(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
              }
            } catch { }
            try { opts.onToggleFullPanel?.(); } catch { }
          };
          item.addEventListener('click', activateMenuItem);
          item.addEventListener('keydown', (ev) => {
            if (ev?.key === 'Enter' || ev?.key === ' ' || ev?.key === 'Spacebar') {
              activateMenuItem(ev);
            }
          });
          hit.container.appendChild(item);
        }

        const frag = doc.createDocumentFragment();
        if (logoUri) {
          const img = doc.createElement('img');
          img.src = logoUri;
          img.alt = '';
          img.setAttribute('aria-hidden', 'true');
          img.style.cssText = 'width:17px;height:17px;border-radius:4px;flex-shrink:0;object-fit:contain;display:block;';
          frag.appendChild(img);
        } else if (typeof doc.createElementNS === 'function') {
          const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('width', '15');
          svg.setAttribute('height', '15');
          svg.setAttribute('viewBox', '0 0 16 16');
          svg.setAttribute('fill', 'none');
          svg.style.flexShrink = '0';
          const p1 = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
          p1.setAttribute('cx', '8');
          p1.setAttribute('cy', '8');
          p1.setAttribute('r', '6');
          p1.setAttribute('stroke', '#338CED');
          p1.setAttribute('stroke-width', '1.6');
          const p2 = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
          p2.setAttribute('d', 'M8 8L11.4 5.4');
          p2.setAttribute('stroke', '#00A888');
          p2.setAttribute('stroke-width', '1.7');
          p2.setAttribute('stroke-linecap', 'round');
          svg.appendChild(p1);
          svg.appendChild(p2);
          frag.appendChild(svg);
        }
        const lbl = doc.createElement('span');
        lbl.className = 'truncate';
        lbl.style.flex = '1 1 auto';
        lbl.textContent = copy.pluginsMenuLabel;
        frag.appendChild(lbl);

        if (isOpen) {
          const badge = doc.createElement('span');
          badge.textContent = copy.pluginsMenuActive;
          badge.style.cssText = 'font-size:10.5px;color:#60a5fa;font-weight:400;flex-shrink:0;';
          frag.appendChild(badge);
        }

        if (typeof item.replaceChildren === 'function') item.replaceChildren(frag);
        else { item.textContent = ''; item.appendChild(frag); }
        mountedAny = true;
      }
      return mountedAny;
    };

    const scheduleProbe = () => {
      if (disposed) return;
      clearTimers();
      if (mountIntoPluginsMenu()) return;
      for (const delay of [20, 80, 180, 360, 600]) {
        const tid = setTimeout(() => {
          timers.delete(tid);
          if (mountIntoPluginsMenu()) {
            clearTimers();
          }
        }, delay);
        timers.add(tid);
      }
    };

    const isPluginsTriggerElement = (target) => {
      if (!target || typeof target.closest !== 'function') return false;
      if (target.closest('[data-testid="overview-panel-row-plugins"], [data-testid="new-tab-card-extensions"]')) {
        return true;
      }
      const btn = target.closest('button[aria-haspopup="menu"], [role="menuitem"][aria-haspopup="menu"]');
      if (btn) {
        const txt = String(btn.textContent || '').replace(/\s+/g, ' ').trim();
        if (/^(插件|外掛|Plugins?|Extensions?)$/i.test(txt)) return true;
      }
      return false;
    };

    const onTriggerEvent = (ev) => {
      if (disposed) return;
      if (ev?.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'ArrowRight' && ev.key !== 'ArrowDown') {
        return;
      }
      if (isPluginsTriggerElement(ev?.target)) {
        scheduleProbe();
      }
    };

    if (doc) {
      addTracked(doc, 'pointerdown', onTriggerEvent, true);
      addTracked(doc, 'click', onTriggerEvent, true);
      addTracked(doc, 'pointerenter', onTriggerEvent, true);
      addTracked(doc, 'focusin', onTriggerEvent, true);
      addTracked(doc, 'keydown', onTriggerEvent, true);
    }

    return {
      syncNow: mountIntoPluginsMenu,
      dispose() {
        disposed = true;
        clearTimers();
        for (const rec of activeListeners) {
          try { rec.target.removeEventListener(rec.type, rec.fn, rec.capture); } catch { }
        }
        activeListeners.clear();
        if (doc && typeof doc.querySelectorAll === 'function') {
          doc.querySelectorAll('[data-ag-plugins-submenu-entry="true"]').forEach((n) => {
            try { n.remove(); } catch { }
          });
        }
      },
      getListenerStats() {
        return { listenerCount: activeListeners.size, timerCount: timers.size };
      }
    };
  }

  return {
    COMPACT_ROOT_ID,
    COMPACT_TOPBAR_HOST_ID,
    OVERVIEW_MODE_TOGGLE_ID,
    MODE_TOGGLE_GUIDE_ID,
    DUAL_MODE_SHOWCASE_ID,
    COMPACTION_OBS_STORAGE_KEY,
    COMPACT_PALETTE,
    COMPACT_QUOTA_TIER_COLORS,
    QUOTA_5H_WINDOW_MS,
    QUOTA_WEEKLY_WINDOW_MS,
    QUOTA_PACE_WINDOW_TOLERANCE_MS,
    QUOTA_PACE_OVERPACE_THRESHOLD_PCT,
    QUOTA_PACE_MIN_EARLY_MS,
    QUOTA_DEFAULT_STALE_MS,
    COMPACT_I18N,
    BRAND_LOGO_DATA_URIS,
    SHOWCASE_PREVIEW_DATA_URIS,
    getBrandLogoDataUri,
    resolveShowcasePreviewSrc,
    getCopy,
    formatTokensDisplay,
    formatAutoCompactThresholdTokens,
    buildAutoCompactPresets,
    parseAutoCompactCustomInput,
    formatPctDisplay,
    resolveMetricsSpecApi,
    formatCompactTopbarKernelSummary,
    maskAccountEmail,
    formatShortClockHm,
    formatForecastDuration,
    formatLocalForecastTime,
    resolveQuotaUsageTier,
    buildQuotaSegments,
    computeCompactQuotaDepletionForecast,
    formatCacheWarmthView,
    formatBallastSummaryView,
    computeMedian,
    buildCompactionBucketKey,
    createCompactionLineStore,
    computeCompactionForecast,
    isTimelineForSession,
    resolveUnifiedSessionContext,
    buildConversationDetailsContextFromModel,
    buildCompactContextModel,
    buildCompactQuotaModel,
    resolveCompactQuotaPool,
    createContextFileViewerController,
    renderContextFileViewerDom,
    findOverviewMountTarget,
    findOverviewToggleButton,
    findFallbackToolbarAnchor,
    createCompactRightPaneController,
    createCompactTopbarController,
    createOverviewModeToggleController,
    createModeToggleOnboardingGuideController,
    createDualModeShowcaseController,
    renderCompactContextIntoNativePopover,
    createPluginsSubmenuBridgeController
  };
});
