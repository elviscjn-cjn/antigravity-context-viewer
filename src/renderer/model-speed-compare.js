'use strict';
(function (rootScope) {
  const STYLE_ID = 'ag-model-speed-compare-styles';
  const STYLE_VERSION = '3.1.2';
  const COMPACT_BREAKPOINT_PX = 760;

  const PALETTE = Object.freeze([
    '#10B981', '#F43F5E', '#F59E0B', '#38BDF8', '#FB923C',
    '#14B8A6', '#84CC16', '#E11D74', '#06B6D4', '#D97706'
  ]);

  const ALL_VIEW_IDS = Object.freeze(["leaderboard","quadrant","cost","crossover","agent","reasoning","matrix","ctxscale"]);
  const PRESET_KEY = 'ag_spd_user_presets_v1';

  const TIER_ORDER = Object.freeze(['low', 'medium', 'high', 'xhigh', 'default', 'unknown']);

  const DATE_PRESETS = Object.freeze(['today', '7d', 'lastWeek', '14d', 'all']);

  const CTX_BUCKET_DEFS = Object.freeze([
    Object.freeze({ key: '0-16K', label: '0–16K', min: 0, max: 16 }),
    Object.freeze({ key: '16-32K', label: '16–32K', min: 16, max: 32 }),
    Object.freeze({ key: '32-64K', label: '32–64K', min: 32, max: 64 }),
    Object.freeze({ key: '64-128K', label: '64–128K', min: 64, max: 128 }),
    Object.freeze({ key: '128-256K', label: '128–256K', min: 128, max: 256 }),
    Object.freeze({ key: '256K+', label: '256K+', min: 256, max: Infinity })
  ]);

  const SPEED_COMPARE_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      navSummary: '上下文汇总',
      tabOverview: '用量总览',
      tabCompare: '模型横向比较',
      compareTitle: '模型横向比较',
      rateStream: '纯流式 tok/s',
      rateE2e: '端到端 tok/s',
      statP50: '中位数 P50',
      statMean: '均值 Mean',
      statP90: '慢尾 P90',
      statEfficiency: '综合效率',
      basisRateStream: '速率 streamingTps 纯流式',
      basisRateE2e: '速率 tps 端到端',
      basisSamples: '有效速度样本',
      basisCalls: '筛选后调用',
      basisMissing: '缺速度字段',

      poolSelectedPrefix: '已选',
      poolSelectedSuffix: '款',
      presetAll: '全选',
      presetClear: '清空',
      openLibrary: '选择模型库',
      poolEmptyHint: '未勾选任何模型 · 支持多模型横向扩展',
      emptySelectedTitle: '当前对比池为空 · 已选 0 款',
      insufficientDataTitle: '数据不足',
      insufficientDataDesc: '当前筛选条件下缺少有效速度字段记录 · 请放宽日期、来源或账号范围',
      libSearchPlaceholder: '搜索模型名称、档位或变体',
      libDone: '完成',
      libNoMatch: '未找到匹配的模型',
      setBaselineTip: '设为 1.00× 对照基准',
      removeModelTip: '移出对比池',
      toastBaselineSet: '已设为 1.00× 对照基准 · {name}',
      toastCopiedMd: '已复制 Markdown 评测表',
      toastCopyFail: '复制失败，请手动复制 Markdown 内容',
      tierLow: '低',
      tierMedium: '中',
      tierHigh: '高',
      tierXhigh: '超高',
      tierDefault: '默认',
      tierUnknown: '档位未知',
      dateToday: '今天',
      date7d: '近 7 天',
      dateLastWeek: '上周',
      date14d: '近 14 天',
      dateAll: '使用至今',
      dateApply: '应用',
      dateSliderAria: '筛选日期区间滑条',
      dateHandleStart: '起始日期手柄',
      dateHandleEnd: '结束日期手柄',
      dateRangeLabel: '筛选时间',
      localSourceLabel: '本机来源',
      localDesktop: '本机桌面',
      localCli: '本机 CLI',
      localOnlyBadge: '仅统计本机实测',
      excludedBadge: '已排除非本机 {n} 条',
      dedupedBadge: '跨来源去重 {n} 条',
      burstExcludedBadge: '批吐离群排除 {n} 条',
      pickerTriggerFmt: '选择模型 · 已选 {sel} / {total}',
      pickerTriggerEmpty: '选择模型 · 已选 0 档',
      pickerAllTiers: '全选有样本档',
      pickerClearTiers: '取消本组',
      pickerNoSample: '无样本',
      pickerZeroRetained: '范围内无样本 · 已保留选择',
      pickerRequestsFmt: '{n} 次',
      pickerHeaderHint: '按模型版本分组 · 可连续勾选多档位',
      heroSpeedN: '速度',
      heroTtftN: '首字延迟',
      heroEmptyTitle: '当前筛选范围内无本机实测记录',
      heroEmptyDesc: '本页仅展示你这台设备实际调用过的模型 · 尝试拖动上方日期条或切换时间预设',
      heroAlgoNote: '实测算法 · 速度与首字延迟按勾选口径独立取中位数 P50 或均值或 P90 · 缺失字段仅排除该项指标不补零不互填',
      heroEstNote: '估算说明 · 固定输出长度耗时按实测 TTFT + 长度 / 实测速率推演，仅用同时具备两项实测值的样本',
      estTag: '估算',
      stabBimodal: '双峰',
      stabTight: '极稳',
      stabVolatile: '波动',
      stabSteady: '平稳',
      stabSparse: '稀疏',
      scColRank: '排名',
      scColModel: '模型规格与配置',
      scColComposite: '综合速度指数',
      scColTps: '速率 tok/s',
      scColTtft: '首字 TTFT',
      scColItl: 'ITL ms/tok',
      scColT500: '500 字交卷',
      scColCtx: '长文保持',
      scColSamples: '样本与稳态',
      unitSec: 's',
      unitMs: 'ms',
      noDataDash: '—',
      presetStorageSessionOnly: '预设仅本次有效',
      presetNameUsed: '名称已使用',
      presetDelete: '删除',
      presetNamePlaceholder: '输入预设名称，如 主力编码',
      presetSave: '保存',
      presetCancel: '取消',
      presetNewBtn: '+ 保存预设',
      viewLeaderboard: '综合实测总榜',
      viewQuadrant: '速度 × 首字',
      viewCost: '速度 × 成本',
      viewCrossover: '任务耗时竞速',
      viewAgent: 'Agent 多步会话',
      viewReasoning: '思考与缓存',
      viewMatrix: '多模型胜率擂台',
      viewCtxscale: '长上下文与 SLA',
      hintLeaderboard: '按列比较 · 成本为已计价请求总费用折算每百万输出 Token',
      hintQuadrant: '越靠左上越好 · 虚线连接帕累托前沿 · 气泡大小代表样本量',
      hintCost: '越靠左上越好 · 含输入成本 · 未计价不参与前沿计算',
      hintCrossover: '估算 · 同批请求的首字中位数 + 目标长度 / 流式速度中位数',
      hintAgent: '仅统计筛选内可识别会话的本模型步骤 · 缺少步骤编号时按调用计 · 费用仅含计价完整的会话',
      hintReasoning: '按实际 Token 用量加权 · 延迟差异为样本对比，未控制任务难度',
      hintMatrix: '多模型自由同场对比 · 勾选参战模型，点击矩阵格可聚焦两款，再次点击恢复全部同场',
      hintCtxscale: '按请求输入及读写缓存分组 · 曲线显示中位数 · SLA 按首字延迟计算',
      costUnpriced: '未计价',
      costFree: '免费',
      sortFastestOutput: '出字最快',
      sortFastestTtft: '首字最快',
      sortLowestCost: '成本最低',
      sortEfficiency: '综合效率',
      sortMostSamples: '样本最多',
      colSamples: '实测样本',
      unitModelsCount: '款模型',
      labelPriced: '已计价',
      archiveBucketNote: '样本数包含历史汇总。速度和首字优先采用逐条明细，无明细时显示汇总均值的统计结果。',
      efficiencyBarNote: '综合效率按 500 tok 估算耗时折算 · 条长表示数值大小',
      btnExportMarkdown: '导出 Markdown',
      paretoFrontier: '帕累托前沿',
      axisTailCompressed: ' · 压缩长尾',
      quadrantLowCostFast: '低成本 · 高速',
      quadrantLowLatencyFast: '低延迟 · 高速',
      sliderAll: '全部',
      raceStartBtn: '▶ 实时流式竞速动画',
      raceTargetOutput: '目标输出',
      raceEstFinish: '预计耗时',
      raceCrossovers: '反超点',
      racePasses: '反超',
      raceStopBtn: '停止竞速',
      raceWaiting: '等待首字',
      raceFinished: '已完成',
      agentMinSteps: '最少步骤',
      agentStepUnit: '步',
      agentSessionsAvgSteps: '会话数 · 平均步数',
      agentMeanPerCall: '单轮平均耗时',
      agentCostPerSession: '每会话均费',
      agentSessionUnit: '会话',
      agentCallP50P90: '单轮 P50 → P90',
      reasoningOverhead: '思考开销',
      reasoningCacheHits: '缓存命中',
      reasoningCacheNote: '读取 / 输入与读取之和 · 对比有无缓存读取的首字中位数',
      reasoningThinkingNote: '每 100 个正文 Token 的思考量 · 耗时差相对同系列相邻低档',
      reasoningHitTtft: '命中 TTFT',
      reasoningMissTtft: '未命中 TTFT',
      reasoningTtftReduction: '首字等待缩短',
      reasoningCallP50: '单轮耗时 P50',
      reasoningTierDelta: '档位耗时差',
      arenaRuleStream: '流式速度',
      arenaRuleTtft: '首字',
      arenaRuleUnitCost: '单位成本',
      arenaModePair: '1v1 对决',
      arenaModeField: '1vN 全池胜率',
      arenaDensity: '密度',
      arenaAxisClipped: ' · 截断极端长尾，胜率含全部样本',
      ctxTtftCompliance: '首字达标率'
    }),
    'zh-TW': Object.freeze({
      navSummary: '上下文彙總',
      tabOverview: '用量總覽',
      tabCompare: '模型橫向比較',
      compareTitle: '模型橫向比較',
      rateStream: '純串流 tok/s',
      rateE2e: '端到端 tok/s',
      statP50: '中位數 P50',
      statMean: '均值 Mean',
      statP90: '慢尾 P90',
      statEfficiency: '綜合效率',
      basisRateStream: '速率 streamingTps 純串流',
      basisRateE2e: '速率 tps 端到端',
      basisSamples: '有效速度樣本',
      basisCalls: '篩選後呼叫',
      basisMissing: '缺速度欄位',

      poolSelectedPrefix: '已選',
      poolSelectedSuffix: '款',
      presetAll: '全選',
      presetClear: '清空',
      openLibrary: '選擇模型庫',
      poolEmptyHint: '未勾選任何模型 · 支援多模型橫向擴展',
      emptySelectedTitle: '目前對比池為空 · 已選 0 款',
      insufficientDataTitle: '資料不足',
      insufficientDataDesc: '目前篩選條件下缺少有效速度欄位記錄 · 請放寬日期、來源或帳號範圍',
      libSearchPlaceholder: '搜尋模型名稱、檔位或變體',
      libDone: '完成',
      libNoMatch: '未找到符合的模型',
      setBaselineTip: '設為 1.00× 對照基準',
      removeModelTip: '移出對比池',
      toastBaselineSet: '已設為 1.00× 對照基準 · {name}',
      toastCopiedMd: '已複製 Markdown 評測表',
      toastCopyFail: '複製失敗，請手動複製 Markdown 內容',
      tierLow: '低',
      tierMedium: '中',
      tierHigh: '高',
      tierXhigh: '超高',
      tierDefault: '預設',
      tierUnknown: '檔位未知',
      dateToday: '今天',
      date7d: '近 7 天',
      dateLastWeek: '上週',
      date14d: '近 14 天',
      dateAll: '使用至今',
      dateApply: '套用',
      dateSliderAria: '篩選日期區間滑條',
      dateHandleStart: '起始日期手柄',
      dateHandleEnd: '結束日期手柄',
      dateRangeLabel: '篩選時間',
      localSourceLabel: '本機來源',
      localDesktop: '本機桌面',
      localCli: '本機 CLI',
      localOnlyBadge: '僅統計本機實測',
      excludedBadge: '已排除非本機 {n} 筆',
      dedupedBadge: '跨來源去重 {n} 筆',
      burstExcludedBadge: '批吐離群排除 {n} 筆',
      pickerTriggerFmt: '選擇模型 · 已選 {sel} / {total}',
      pickerTriggerEmpty: '選擇模型 · 已選 0 檔',
      pickerAllTiers: '全選有樣本檔',
      pickerClearTiers: '取消本組',
      pickerNoSample: '無樣本',
      pickerZeroRetained: '範圍內無樣本 · 已保留選擇',
      pickerRequestsFmt: '{n} 次',
      pickerHeaderHint: '依模型版本分組 · 可連續勾選多檔位',
      heroSpeedN: '速度',
      heroTtftN: '首字延遲',
      heroEmptyTitle: '目前篩選範圍內無本機實測記錄',
      heroEmptyDesc: '本頁僅展示這台裝置實際呼叫過的模型 · 可拖動上方日期條或切換時間預設',
      heroAlgoNote: '實測演算法 · 速度與首字延遲依口徑獨立計算 P50 或均值或 P90 · 缺失欄位僅排除該項指標不補零不互填',
      heroEstNote: '估算說明 · 固定輸出長度耗時依實測 TTFT + 長度 / 實測速率推演，僅用同時具備兩項實測值的樣本',
      estTag: '估算',
      stabBimodal: '雙峰',
      stabTight: '極穩',
      stabVolatile: '波動',
      stabSteady: '平穩',
      stabSparse: '稀疏',
      scColRank: '排名',
      scColModel: '模型規格與設定',
      scColComposite: '綜合速度指數',
      scColTps: '速率 tok/s',
      scColTtft: '首字 TTFT',
      scColItl: 'ITL ms/tok',
      scColT500: '500 字交卷',
      scColCtx: '長文保持',
      scColSamples: '樣本與穩態',
      unitSec: 's',
      unitMs: 'ms',
      noDataDash: '—',
      presetStorageSessionOnly: '預設僅本次有效',
      presetNameUsed: '名稱已使用',
      presetDelete: '刪除',
      presetNamePlaceholder: '輸入預設名稱',
      presetSave: '儲存',
      presetCancel: '取消',
      presetNewBtn: '+ 儲存預設',
      viewLeaderboard: '綜合實測總榜',
      viewQuadrant: '速度 × 首字',
      viewCost: '速度 × 成本',
      viewCrossover: '任務耗時競速',
      viewAgent: 'Agent 多步會話',
      viewReasoning: '思考與快取',
      viewMatrix: '多模型勝率擂台',
      viewCtxscale: '長上下文與 SLA',
      hintLeaderboard: '按欄比較 · 每百萬輸出 Token 成本',
      hintQuadrant: '越靠左上越好 · 虛線連接帕累托前沿',
      hintCost: '越靠左上越好 · 含輸入成本 · 排除未計價',
      hintCrossover: '估算 · 首字中位數 + 目標長度 / 流式速度中位數',
      hintAgent: '依會話統計本模型步數 · 僅計完整費用',
      hintReasoning: '依 Token 數加權 · 延遲差異僅供參考',
      hintMatrix: '多模型自由同場對比 · 勾選參戰模型，點擊矩陣格可聚焦兩款，再次點擊恢復全部同場',
      hintCtxscale: '依輸入與快取分組 · 中位數曲線 · 首字 SLA',
      costUnpriced: '未計價',
      costFree: '免費',
      sortFastestOutput: '出字最快',
      sortFastestTtft: '首字最快',
      sortLowestCost: '成本最低',
      sortEfficiency: '綜合效率',
      sortMostSamples: '樣本最多',
      colSamples: '實測樣本',
      unitModelsCount: '款模型',
      labelPriced: '已計價',
      archiveBucketNote: '樣本數含歷史彙總，速度及首字優先使用明細。',
      efficiencyBarNote: '綜合效率依 500 tok 估算',
      btnExportMarkdown: '匯出 Markdown',
      paretoFrontier: '帕累托前沿',
      axisTailCompressed: ' · 壓縮長尾',
      quadrantLowCostFast: '低成本 · 高速',
      quadrantLowLatencyFast: '低延遲 · 高速',
      sliderAll: '全部',
      raceStartBtn: '▶ 即時串流競速',
      raceTargetOutput: '目標輸出',
      raceEstFinish: '預計耗時',
      raceCrossovers: '反超點',
      racePasses: '反超',
      raceStopBtn: '停止競速',
      raceWaiting: '等待首字',
      raceFinished: '已完成',
      agentMinSteps: '最少步驟',
      agentStepUnit: '步',
      agentSessionsAvgSteps: '會話數 · 平均步數',
      agentMeanPerCall: '單輪平均耗時',
      agentCostPerSession: '每會話均費',
      agentSessionUnit: '會話',
      agentCallP50P90: '單輪 P50 → P90',
      reasoningOverhead: '思考開銷',
      reasoningCacheHits: '快取命中',
      reasoningCacheNote: '讀取 / 輸入與讀取之和',
      reasoningThinkingNote: '每 100 個正文 Token 的思考量 · 對比相鄰低檔',
      reasoningHitTtft: '命中 TTFT',
      reasoningMissTtft: '未命中 TTFT',
      reasoningTtftReduction: '首字等待縮短',
      reasoningCallP50: '單輪耗時 P50',
      reasoningTierDelta: '檔位耗時差',
      arenaRuleStream: '串流速度',
      arenaRuleTtft: '首字',
      arenaRuleUnitCost: '單位成本',
      arenaModePair: '1v1 對決',
      arenaModeField: '1vN 全池勝率',
      arenaDensity: '密度',
      arenaAxisClipped: ' · 截斷長尾，勝率含全部樣本',
      ctxTtftCompliance: '首字達標率'
    }),
    en: Object.freeze({
      navSummary: 'Context Summary',
      tabOverview: 'Usage Overview',
      tabCompare: 'Model Comparison',
      compareTitle: 'Model Comparison',
      rateStream: 'Streaming tok/s',
      rateE2e: 'End-to-End tok/s',
      statP50: 'Median P50',
      statMean: 'Mean',
      statP90: 'Tail P90',
      statEfficiency: 'Efficiency',
      basisRateStream: 'Rate streamingTps',
      basisRateE2e: 'Rate tps end-to-end',
      basisSamples: 'Valid Speed Samples',
      basisCalls: 'Filtered Calls',
      basisMissing: 'Missing Speed Fields',

      poolSelectedPrefix: 'Selected',
      poolSelectedSuffix: 'models',
      presetAll: 'Select All',
      presetClear: 'Clear',
      openLibrary: 'Model Library',
      poolEmptyHint: 'No models selected · add any number of models to compare',
      emptySelectedTitle: 'Comparison pool is empty · 0 models selected',
      insufficientDataTitle: 'Insufficient data',
      insufficientDataDesc: 'No valid speed fields found under the current filters · try widening date, source, or account scope',
      libSearchPlaceholder: 'Search model name, tier, or variant',
      libDone: 'Done',
      libNoMatch: 'No matching models found',
      setBaselineTip: 'Set as 1.00× baseline',
      removeModelTip: 'Remove from pool',
      toastBaselineSet: 'Baseline set to 1.00× · {name}',
      toastCopiedMd: 'Markdown scorecard copied',
      toastCopyFail: 'Copy failed · copy Markdown manually',
      tierLow: 'Low',
      tierMedium: 'Medium',
      tierHigh: 'High',
      tierXhigh: 'XHigh',
      tierDefault: 'Default',
      tierUnknown: 'Unknown Tier',
      dateToday: 'Today',
      date7d: 'Last 7d',
      dateLastWeek: 'Last Week',
      date14d: 'Last 14d',
      dateAll: 'All Time',
      dateApply: 'Apply',
      dateSliderAria: 'Date range slider',
      dateHandleStart: 'Start date handle',
      dateHandleEnd: 'End date handle',
      dateRangeLabel: 'Date Window',
      localSourceLabel: 'Local Origin',
      localDesktop: 'Local Desktop',
      localCli: 'Local CLI',
      localOnlyBadge: 'Local Device Only',
      excludedBadge: 'Excluded {n} non-local',
      dedupedBadge: 'Deduped {n} cross-source',
      burstExcludedBadge: 'Burst filtered {n}',
      pickerTriggerFmt: 'Models · {sel} / {total} selected',
      pickerTriggerEmpty: 'Models · 0 selected',
      pickerAllTiers: 'All measured',
      pickerClearTiers: 'Clear group',
      pickerNoSample: 'No samples',
      pickerZeroRetained: '0 samples in range · selection kept',
      pickerRequestsFmt: '{n}',
      pickerHeaderHint: 'Grouped by model version · multi-select tiers in one open',
      heroSpeedN: 'Speed',
      heroTtftN: 'TTFT',
      heroEmptyTitle: 'No local measured records in this window',
      heroEmptyDesc: 'Only models actually invoked on this device appear here · drag the date bar or change preset',
      heroAlgoNote: 'Measured basis · speed and TTFT use P50, Mean, or P90 per metric · missing values are excluded per metric without zero-fill or cross-fill',
      heroEstNote: 'Estimate note · fixed-length durations project TTFT + L / Rate using only samples with both real TTFT and real rate',
      estTag: 'Est',
      stabBimodal: 'Bimodal',
      stabTight: 'Tight',
      stabVolatile: 'Volatile',
      stabSteady: 'Steady',
      stabSparse: 'Sparse',
      scColRank: 'Rank',
      scColModel: 'Model Spec',
      scColComposite: 'Composite Index',
      scColTps: 'Speed tok/s',
      scColTtft: 'TTFT',
      scColItl: 'ITL ms/tok',
      scColT500: '500 tok Finish',
      scColCtx: 'Ctx Keep',
      scColSamples: 'Samples & State',
      unitSec: 's',
      unitMs: 'ms',
      noDataDash: '—',
      presetStorageSessionOnly: 'Storage unavailable · session only',
      presetNameUsed: 'Name already in use',
      presetDelete: 'Delete',
      presetNamePlaceholder: 'Preset name, e.g. Coding',
      presetSave: 'Save',
      presetCancel: 'Cancel',
      presetNewBtn: '+ Save preset',
      viewLeaderboard: 'Leaderboard',
      viewQuadrant: 'Speed × TTFT',
      viewCost: 'Speed × Cost',
      viewCrossover: 'Finish time',
      viewAgent: 'Agent sessions',
      viewReasoning: 'Reasoning & cache',
      viewMatrix: 'Win-rate arena',
      viewCtxscale: 'Context & SLA',
      hintLeaderboard: 'Compare by column · total priced spend per million output tokens',
      hintQuadrant: 'Upper left is better · dashed Pareto frontier · size shows sample count',
      hintCost: 'Upper left is better · includes inputs · unpriced models excluded',
      hintCrossover: 'Estimate · paired median TTFT + target / median streaming speed',
      hintAgent: 'Filtered steps per model and session · missing step IDs count as calls · fully priced sessions only for cost',
      hintReasoning: 'Token weighted · latency differences are observational',
      hintMatrix: 'Compare any N models together · toggle contenders, click a matrix cell to focus a pair, click again to restore all',
      hintCtxscale: 'Input and cache buckets · median curves · SLA based on TTFT',
      costUnpriced: 'Unpriced',
      costFree: 'Free',
      sortFastestOutput: 'Fastest output',
      sortFastestTtft: 'First token',
      sortLowestCost: 'Lowest cost',
      sortEfficiency: 'Efficiency',
      sortMostSamples: 'Most samples',
      colSamples: 'Samples',
      unitModelsCount: 'models',
      labelPriced: 'Priced',
      archiveBucketNote: 'Counts include archive buckets. Speed and TTFT use details when available, otherwise bucket means.',
      efficiencyBarNote: 'Efficiency uses estimated time for 500 tokens · bars show magnitude',
      btnExportMarkdown: 'Export Markdown',
      paretoFrontier: 'Pareto frontier',
      axisTailCompressed: ' · log1p',
      quadrantLowCostFast: 'Low cost · fast',
      quadrantLowLatencyFast: 'Low latency · fast',
      sliderAll: 'All',
      raceStartBtn: '▶ Start live race',
      raceTargetOutput: 'Output target',
      raceEstFinish: 'Estimated finish',
      raceCrossovers: 'Crossovers',
      racePasses: 'passes',
      raceStopBtn: 'Stop',
      raceWaiting: 'Waiting',
      raceFinished: 'Finished',
      agentMinSteps: 'Minimum steps',
      agentStepUnit: 'steps',
      agentSessionsAvgSteps: 'Sessions · steps/session',
      agentMeanPerCall: 'Mean per call',
      agentCostPerSession: 'Cost/session',
      agentSessionUnit: 'session',
      agentCallP50P90: 'Call P50 → P90',
      reasoningOverhead: 'Reasoning',
      reasoningCacheHits: 'Cache hits',
      reasoningCacheNote: 'Read / input plus read · compare median TTFT',
      reasoningThinkingNote: 'Thinking per 100 response tokens · difference vs prior tier',
      reasoningHitTtft: 'Hit TTFT',
      reasoningMissTtft: 'Miss TTFT',
      reasoningTtftReduction: 'TTFT reduction',
      reasoningCallP50: 'Call P50',
      reasoningTierDelta: 'Tier delta',
      arenaRuleStream: 'Stream',
      arenaRuleTtft: 'TTFT',
      arenaRuleUnitCost: 'Unit cost',
      arenaModePair: '1v1 duel',
      arenaModeField: '1vN vs field',
      arenaDensity: 'Density',
      arenaAxisClipped: ' · clipped axis, all samples counted',
      ctxTtftCompliance: 'TTFT compliance'
    })
  });

  const PANEL_LANG_LOOKUP = Object.freeze((() => {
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

  function resolveSpeedLang(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang || 'zh-CN');
    }
    const raw = String(lang || '').trim().toLowerCase().replace(/_/g, '-');
    if (!raw) return 'zh-CN';
    if (PANEL_LANG_LOOKUP[raw]) return PANEL_LANG_LOOKUP[raw];
    const base = raw.split('-')[0];
    if (base === 'zh') {
      return /(?:tw|hk|mo|hant)/.test(raw) ? 'zh-TW' : 'zh-CN';
    }
    if (base === 'es' && /419|mx|ar|co|cl|pe/.test(raw)) return 'es-419';
    return PANEL_LANG_LOOKUP[base] || 'zh-CN';
  }

  function getSpeedCompareCopy(lang) {
    const norm = resolveSpeedLang(lang);
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(norm, SPEED_COMPARE_I18N, 'speedCompare');
    }
    return SPEED_COMPARE_I18N[norm] || SPEED_COMPARE_I18N.en || SPEED_COMPARE_I18N['zh-CN'];
  }

  const MAX_PHYSICAL_STREAM_TPS = 5000;
  const MAX_PHYSICAL_E2E_TPS = 1500;
  const SLEEP_TTFT_DURATION_RATIO = 1.05;
  const SLEEP_TTFT_GRACE_SEC = 0.5;

  function isSleepDistortedTtftSec(ttftSec, durationSec) {
    if (ttftSec === null || ttftSec === undefined) return false;
    if (!Number.isFinite(ttftSec) || ttftSec < 0) return true;
    if (durationSec !== null && durationSec !== undefined && Number.isFinite(durationSec) && durationSec > 0) {
      if (ttftSec > durationSec * SLEEP_TTFT_DURATION_RATIO + SLEEP_TTFT_GRACE_SEC) return true;
    }
    return false;
  }

  function hasExplicitInvalidNumber(rawVal, allowZero = true) {
    if (rawVal === undefined || rawVal === null || rawVal === '') return false;
    if (typeof rawVal === 'boolean') return true;
    const n = Number(rawVal);
    if (!Number.isFinite(n)) return true;
    return allowZero ? n < 0 : n <= 0;
  }

  function toSafeNonNegNum(rawVal) {
    if (rawVal === undefined || rawVal === null || rawVal === '') return 0;
    const n = Number(rawVal);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function fnvMixStrDual(statePair, str) {
    const s = String(str ?? '');
    let h1 = statePair[0] >>> 0;
    let h2 = statePair[1] >>> 0;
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
    statePair[0] = h1;
    statePair[1] = h2;
  }

  function fnvMixNumDual(statePair, val) {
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
        const scaled = Math.round(n * 10000);
        lo = scaled | 0;
        hi = Math.trunc(scaled / 4294967296) | 0;
      }
    }
    let h1 = statePair[0] >>> 0;
    let h2 = statePair[1] >>> 0;
    h1 ^= tag;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h1 ^= lo >>> 0;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (tag << 4) ^ (hi >>> 0);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    h2 ^= lo >>> 0;
    h2 = Math.imul(h2, 0xc2b2ae35) >>> 0;
    statePair[0] = h1;
    statePair[1] = h2;
  }

  function formatFnvDualHex(statePair) {
    return `${(statePair[0] >>> 0).toString(16).padStart(8, '0')}${(statePair[1] >>> 0).toString(16).padStart(8, '0')}`;
  }

  function mixSingleSpeedRecordFnv(acc, r) {
    if (!r || typeof r !== 'object') {
      fnvMixNumDual(acc, null);
      return;
    }
    const arch = r.speedArchive && typeof r.speedArchive === 'object' ? r.speedArchive : null;
    fnvMixStrDual(acc, r.callId || r.responseId || r.id || '');
    fnvMixStrDual(acc, r.cascadeId || '');
    fnvMixNumDual(acc, r.stepIndex);
    fnvMixNumDual(acc, r.timestamp);
    fnvMixStrDual(acc, r.date || r.created_at || '');
    fnvMixStrDual(acc, r.modelLabel || r.model || r.modelKey || r.familySlug || '');
    fnvMixStrDual(acc, r.effort || r.reasoningEffort || r.tierKey || '');
    fnvMixStrDual(acc, r.variant || '');
    fnvMixStrDual(acc, r.source || '');
    fnvMixStrDual(acc, r.accountScopeKey || '');
    fnvMixStrDual(acc, r.origin || '');
    fnvMixStrDual(acc, r.deviceId || r.machineId || '');
    fnvMixStrDual(acc, r.status || '');
    fnvMixNumDual(acc, r.isLocal);
    fnvMixNumDual(acc, r.isDemo || r.demo || r.synthetic || r.isSynthetic || r.mock);
    fnvMixNumDual(acc, r.isRemote || r.remote || r.fromRemote);
    fnvMixNumDual(acc, r.imported || r.isImported || r.synced || r.isSynced);
    fnvMixNumDual(acc, r.isEstimated);
    fnvMixNumDual(acc, r.isPriced);
    fnvMixNumDual(acc, r.outputTokens ?? r.output);
    fnvMixNumDual(acc, r.inputTokens ?? r.input);
    fnvMixNumDual(acc, r.cacheReadTokens ?? r.cacheTokens ?? r.cache);
    fnvMixNumDual(acc, r.thinkingTokens);
    fnvMixNumDual(acc, r.responseTokens);
    fnvMixNumDual(acc, r.contextTokens);
    fnvMixNumDual(acc, r.durationSec ?? r.durationMs ?? r.elapsedMs ?? r.genDurationMs);
    fnvMixNumDual(acc, r.ttftSec ?? r.ttftMs);
    fnvMixNumDual(acc, r.streamingSec);
    fnvMixNumDual(acc, r.tps ?? r.tokensPerSec ?? r.e2eTps);
    fnvMixNumDual(acc, r.streamingTps ?? r.streamTps);
    fnvMixNumDual(acc, r.costUSD);
    if (arch) {
      fnvMixNumDual(acc, arch.durationSec ?? arch.durationMs);
      fnvMixNumDual(acc, arch.ttftSec ?? arch.ttftMs);
      fnvMixNumDual(acc, arch.streamingSec);
      fnvMixNumDual(acc, arch.tps ?? arch.tokensPerSec);
      fnvMixNumDual(acc, arch.streamingTps);
    }
  }

  function computeRecordsDataFnvSig(sources, localDeviceId = '') {
    const acc = [0x811c9dc5, 0x050c5d1f];
    fnvMixStrDual(acc, localDeviceId);
    const lists = [];
    if (Array.isArray(sources)) {
      lists.push(['arr', sources]);
    } else if (sources && typeof sources === 'object') {
      for (const k of ['samples', 'rawSpeedCalls', 'speedRecords', 'sessionCalls', 'recentRequestLogs', 'calls']) {
        if (Array.isArray(sources[k])) lists.push([k, sources[k]]);
      }
    }
    fnvMixNumDual(acc, lists.length);
    for (let li = 0; li < lists.length; li++) {
      const [listName, arr] = lists[li];
      const len = arr.length;
      fnvMixStrDual(acc, listName);
      fnvMixNumDual(acc, len);
      if (len <= 96) {
        for (let i = 0; i < len; i++) mixSingleSpeedRecordFnv(acc, arr[i]);
      } else {
        for (let i = 0; i < 16; i++) mixSingleSpeedRecordFnv(acc, arr[i]);
        const tailStart = Math.max(16, len - 24);
        const span = tailStart - 16;
        if (span > 0) {
          const anchors = 32;
          const step = Math.max(1, Math.floor(span / anchors));
          for (let idx = 16; idx < tailStart; idx += step) {
            mixSingleSpeedRecordFnv(acc, arr[idx]);
          }
        }
        for (let i = tailStart; i < len; i++) mixSingleSpeedRecordFnv(acc, arr[i]);
      }
    }
    const aggBuckets = sources && !Array.isArray(sources) && Array.isArray(sources.speedAggregateBuckets)
      ? sources.speedAggregateBuckets
      : (Array.isArray(sources?._speedAggregateBuckets) ? sources._speedAggregateBuckets : []);
    fnvMixNumDual(acc, aggBuckets.length);
    const aggLim = Math.min(aggBuckets.length, 64);
    for (let i = 0; i < aggLim; i++) {
      const b = aggBuckets[i];
      if (!b) continue;
      fnvMixStrDual(acc, b.model || b.modelKey || b.id || '');
      fnvMixStrDual(acc, b.effort || b.tierKey || '');
      fnvMixStrDual(acc, b.source || '');
      fnvMixStrDual(acc, b.date || '');
      fnvMixStrDual(acc, b.accountScopeKey || '');
      fnvMixNumDual(acc, b.count);
      fnvMixNumDual(acc, b.durationSecSum);
      fnvMixNumDual(acc, b.ttftSecSum);
      fnvMixNumDual(acc, b.tpsSum);
      fnvMixNumDual(acc, b.streamingTpsSum);
      fnvMixNumDual(acc, b.outputTokens);
    }
    const missBuckets = sources && !Array.isArray(sources) && Array.isArray(sources.missingCallBuckets)
      ? sources.missingCallBuckets
      : (Array.isArray(sources?._missingCallBuckets) ? sources._missingCallBuckets : []);
    fnvMixNumDual(acc, missBuckets.length);
    const missLim = Math.min(missBuckets.length, 64);
    for (let i = 0; i < missLim; i++) {
      const b = missBuckets[i];
      if (!b) continue;
      fnvMixStrDual(acc, b.model || b.modelKey || b.id || '');
      fnvMixStrDual(acc, b.date || '');
      fnvMixNumDual(acc, b.count);
    }
    return formatFnvDualHex(acc);
  }

  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripParens(str) {
    return String(str == null ? '' : str)
      .replace(/[()（）]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function formatTemplate(tpl, vars = {}) {
    return String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''));
  }

  function getModelColor(idx) {
    const i = Math.max(0, Number(idx) || 0);
    if (i < PALETTE.length) return PALETTE[i];
    let hue = Math.round((i * 137.508) % 360);
    if (hue >= 255 && hue <= 305) hue = (hue + 56) % 360;
    return `hsl(${hue}, 74%, 52%)`;
  }

  function toFinitePos(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function toFiniteNonNeg(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function parseLocalYmd(ymdStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymdStr || '').trim());
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isFinite(d.getTime()) ? d : null;
  }

  function formatLocalYmd(dt) {
    const d = dt instanceof Date ? dt : new Date(dt);
    if (!Number.isFinite(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function addDaysYmd(ymdStr, deltaDays) {
    const d = parseLocalYmd(ymdStr);
    if (!d) return '';
    d.setDate(d.getDate() + Number(deltaDays || 0));
    return formatLocalYmd(d);
  }

  function buildContinuousDays(startYmd, endYmd) {
    const sDt = parseLocalYmd(startYmd);
    const eDt = parseLocalYmd(endYmd);
    if (!sDt && !eDt) return [];
    if (!sDt) return [formatLocalYmd(eDt)];
    if (!eDt) return [formatLocalYmd(sDt)];
    let cur = new Date(sDt.getFullYear(), sDt.getMonth(), sDt.getDate());
    let end = new Date(eDt.getFullYear(), eDt.getMonth(), eDt.getDate());
    if (cur.getTime() > end.getTime()) {
      const tmp = cur; cur = end; end = tmp;
    }
    const out = [];
    let guard = 0;
    while (cur.getTime() <= end.getTime() && guard < 1500) {
      out.push(formatLocalYmd(cur));
      cur.setDate(cur.getDate() + 1);
      guard += 1;
    }
    return out;
  }

  function resolveDatePresetRange(dateRange, todayStr, earliestDateStr = '', customStart = '', customEnd = '') {
    const safeToday = parseLocalYmd(todayStr) ? String(todayStr) : formatLocalYmd(new Date());
    const safeEarliest = parseLocalYmd(earliestDateStr) && earliestDateStr <= safeToday ? String(earliestDateStr) : '';
    const mode = String(dateRange || 'all');

    if (mode === 'today') {
      return { preset: 'today', start: safeToday, end: safeToday };
    }
    if (mode === '7d') {
      return { preset: '7d', start: addDaysYmd(safeToday, -6), end: safeToday };
    }
    if (mode === 'lastWeek') {
      const todayDt = parseLocalYmd(safeToday) || new Date();
      const dowMon0 = (todayDt.getDay() + 6) % 7;
      const lastMon = addDaysYmd(safeToday, -dowMon0 - 7);
      const lastSun = addDaysYmd(safeToday, -dowMon0 - 1);
      return { preset: 'lastWeek', start: lastMon, end: lastSun };
    }
    if (mode === '14d') {
      return { preset: '14d', start: addDaysYmd(safeToday, -13), end: safeToday };
    }
    if (mode === '30d') {
      return { preset: '30d', start: addDaysYmd(safeToday, -29), end: safeToday };
    }
    if (mode === 'custom') {
      let s = parseLocalYmd(customStart) ? String(customStart) : '';
      let e = parseLocalYmd(customEnd) ? String(customEnd) : '';
      if (s && e && s > e) { const t = s; s = e; e = t; }
      if (s && !e) e = s;
      if (!s && e) s = e;
      return { preset: 'custom', start: s || safeEarliest || safeToday, end: e || safeToday };
    }
    return { preset: 'all', start: safeEarliest || safeToday, end: safeToday };
  }

  function parseRecordDateAndHour(rec) {
    let ts = toFinitePos(rec?.timestamp);
    if (!ts && rec?.created_at) {
      const parsed = Date.parse(rec.created_at);
      if (Number.isFinite(parsed) && parsed > 0) ts = parsed;
    }
    const fallbackDate = /^\d{4}-\d{2}-\d{2}$/.test(String(rec?.date || '')) ? String(rec.date) : '';
    const dateStr = ts ? formatLocalYmd(new Date(ts)) : fallbackDate;
    let hour = null;
    if (ts) {
      const h = new Date(ts).getHours();
      if (Number.isInteger(h) && h >= 0 && h <= 23) hour = h;
    } else if (Number.isInteger(rec?.hour) && rec.hour >= 0 && rec.hour <= 23) {
      hour = rec.hour;
    }
    return { timestamp: ts || null, date: dateStr, hour };
  }

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const NON_LOCAL_ORIGIN_RE = /(?:demo|mock|synthetic|sample|seed|fixture|remote|sync|synced|import|imported|cloud|preset|benchmark)/i;
  const NON_LOCAL_SOURCE_RE = /(?:remote|sync|synced|import|imported|cloud|demo|mock|synthetic|external|ssh|vscode-remote|unknown)/i;
  const NON_LOCAL_ID_PREFIX_RE = /^(?:demo|mock|synthetic|fixture|sample|remote|sync|import)[-_:/]/i;

  function classifyLocalRecord(rec, opts = {}) {
    if (!rec || typeof rec !== 'object') {
      return { isLocal: false, source: null, reason: 'invalid_record' };
    }
    if (rec.isDemo === true || rec.demo === true || rec.synthetic === true || rec.isSynthetic === true || rec.mock === true) {
      return { isLocal: false, source: null, reason: 'demo_or_synthetic' };
    }
    if (rec.isRemote === true || rec.remote === true || String(rec.locationKind || '').toLowerCase() === 'remote' || rec.fromRemote === true || rec.remoteHost) {
      return { isLocal: false, source: null, reason: 'remote_device' };
    }
    if (rec.imported === true || rec.isImported === true || rec.synced === true || rec.isSynced === true || rec.syncSource || rec.importSource) {
      return { isLocal: false, source: null, reason: 'synced_or_imported' };
    }
    const rawOrigin = String(rec.origin || rec.speedArchive?.origin || '').trim();
    if (rawOrigin && NON_LOCAL_ORIGIN_RE.test(rawOrigin)) {
      return { isLocal: false, source: null, reason: 'non_local_origin' };
    }
    const rawCallId = String(rec.callId || rec.responseId || '').trim();
    if (rawCallId && NON_LOCAL_ID_PREFIX_RE.test(rawCallId)) {
      return { isLocal: false, source: null, reason: 'non_local_call_id' };
    }
    const localDeviceId = String(opts.localDeviceId || '').trim();
    const recDeviceId = String(rec.deviceId || rec.machineId || rec.hostId || '').trim();
    if (localDeviceId && recDeviceId && recDeviceId !== localDeviceId) {
      return { isLocal: false, source: null, reason: 'other_device' };
    }

    const rawSource = String(rec.source ?? '').trim().toLowerCase();
    if (rawSource) {
      if (NON_LOCAL_SOURCE_RE.test(rawSource)) {
        return { isLocal: false, source: null, reason: 'non_local_source' };
      }
      if (rawSource === 'cli' || rawSource === 'local-cli' || rawSource === 'local_cli') {
        return { isLocal: true, source: 'cli', reason: null };
      }
      if (rawSource === 'desktop' || rawSource === 'local' || rawSource === 'local-desktop' || rawSource === 'local_desktop' || rawSource === 'ide') {
        return { isLocal: true, source: 'desktop', reason: null };
      }
      return { isLocal: false, source: null, reason: 'unverified_source' };
    }

    const hasVerifiableLocalEvidence = Boolean(
      rec._convDirNorm
      || rec.fromTranscriptScan === true
      || rec.liveRealtimeConfirmed === true
      || (Number(rec.liveObservedAtMs) > 0)
      || (rec.cascadeId && UUID_RE.test(String(rec.cascadeId)))
      || (rec.speedArchive && typeof rec.speedArchive === 'object')
    );
    if (hasVerifiableLocalEvidence) {
      return { isLocal: true, source: 'desktop', reason: null };
    }
    return { isLocal: false, source: null, reason: 'unverified_source' };
  }

  function matchEffortFromString(str) {
    const s = String(str || '').trim().toLowerCase();
    if (!s) return null;
    if (/(?:^|[\s\-_/(（:·,;\uff0c\uff1b])(?:xhigh|x-high|x_high|extra[\s_-]?high|max|超高|超高档|极高)(?:$|[\s\-_/)）:·,;\uff0c\uff1b])/.test(s) || /(?:超高|极高)/.test(s)) {
      return 'xhigh';
    }
    if (/(?:^|[\s\-_/(（:·,;\uff0c\uff1b])(?:high|高|高档)(?:$|[\s\-_/)）:·,;\uff0c\uff1b])/.test(s)) {
      return 'high';
    }
    if (/(?:^|[\s\-_/(（:·,;\uff0c\uff1b])(?:medium|med|mid|中|中档)(?:$|[\s\-_/)）:·,;\uff0c\uff1b])/.test(s)) {
      return 'medium';
    }
    if (/(?:^|[\s\-_/(（:·,;\uff0c\uff1b])(?:low|minimal|min|低|低档)(?:$|[\s\-_/)）:·,;\uff0c\uff1b])/.test(s)) {
      return 'low';
    }
    if (/(?:^|[\s\-_/(（:·,;\uff0c\uff1b])(?:default|standard|normal|默认|默认档|标准)(?:$|[\s\-_/)）:·,;\uff0c\uff1b])/.test(s)) {
      return 'default';
    }
    return null;
  }

  function normalizeEffortKey(rawEffort, rawModelText) {
    const fromField = matchEffortFromString(rawEffort);
    if (fromField) return fromField;
    const fromText = matchEffortFromString(rawModelText);
    if (fromText) return fromText;
    return 'unknown';
  }

  function formatTierLabel(tierKey, copy) {
    if (tierKey === 'low') return copy.tierLow;
    if (tierKey === 'medium') return copy.tierMedium;
    if (tierKey === 'high') return copy.tierHigh;
    if (tierKey === 'xhigh') return copy.tierXhigh;
    if (tierKey === 'default') return copy.tierDefault;
    return copy.tierUnknown;
  }

  function prettifyFamilySlug(slug) {
    const cleaned = String(slug || '')
      .replace(/(\d+)-(\d+)(?=$|[\s\-_])/g, '$1.$2')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return 'Unknown Model';
    return cleaned.split(' ').map((tok) => {
      if (/^(gpt|o\d|glm|qwen|deepseek|claude|gemini|llama|grok|kimi|mistral|seed)$/i.test(tok)) {
        if (/^gpt$/i.test(tok)) return 'GPT';
        if (/^glm$/i.test(tok)) return 'GLM';
        if (/^deepseek$/i.test(tok)) return 'DeepSeek';
        return tok.charAt(0).toUpperCase() + tok.slice(1).toLowerCase();
      }
      if (/^[\d.]+$/.test(tok)) return tok;
      if (/^[a-z]$/i.test(tok)) return tok.toUpperCase();
      return tok.charAt(0).toUpperCase() + tok.slice(1);
    }).join(' ');
  }

  const TIER_PAREN_RE = /[（(]\s*([^()（）]+?)\s*[）)]/g;

  function extractNonTierVariantFromText(rawText) {
    const text = String(rawText || '');
    const variants = [];
    let m;
    TIER_PAREN_RE.lastIndex = 0;
    while ((m = TIER_PAREN_RE.exec(text)) !== null) {
      const inner = String(m[1] || '').trim();
      if (!inner) continue;
      if (!matchEffortFromString(inner)) {
        variants.push(inner);
      }
    }
    return variants.join(' ').trim();
  }

  function normalizeModelIdentity(rec) {
    if (rec && !rec.modelLabel && !rec.model && !rec.modelKey && rec.family && rec.familySlug && rec.tierKey) {
      const variant = stripParens(rec.variant || '');
      const variantSlug = variant ? variant.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') : '';
      const groupKey = rec.groupKey || (variantSlug ? `${rec.familySlug}--${variantSlug}` : rec.familySlug);
      const groupDisplay = rec.groupDisplay || (variant ? `${rec.family} ${variant}` : rec.family);
      return {
        id: rec.id || `${groupKey}::${rec.tierKey}`,
        groupKey,
        groupDisplay,
        family: rec.family,
        familySlug: rec.familySlug,
        tierKey: rec.tierKey,
        variant
      };
    }
    const rawLabelOrig = String(rec?.modelLabel || '').trim();
    const rawModelOrig = String(rec?.model || '').trim();
    const rawKeyOrig = String(rec?.modelKey || '').trim().toLowerCase();
    const rawRequestedOrig = String(rec?.requestedModel || '').trim();

    const structuredEffort = rec?.effort ?? rec?.reasoningEffort ?? rec?.thinkingEffort ?? '';
    const tierKey = normalizeEffortKey(structuredEffort, `${rawLabelOrig} ${rawModelOrig} ${rawRequestedOrig}`);

    const parenVariant = extractNonTierVariantFromText(rawLabelOrig) || extractNonTierVariantFromText(rawModelOrig);
    const explicitVariant = stripParens(rec?.variant || rec?.endpointVariant || '');
    const variant = explicitVariant || stripParens(parenVariant);

    const stripTierTokens = (s) => {
      let out = String(s || '');
      out = out.replace(/[（(]\s*([^()（）]+?)\s*[）)]/g, (_, inner) => (matchEffortFromString(inner) ? ' ' : ' '));
      out = out
        .replace(/(?:^|[\s\-_/,;\uff0c\uff1b])tiered(?:[\s\-_/]+(?:xhigh|x-high|x_high|extra[\s_-]?high|high|medium|med|mid|low|minimal|default))?(?=$|[\s\-_/,;\uff0c\uff1b])/gi, ' ')
        .replace(/(?:^|[\s\-_/,;\uff0c\uff1b])(?:xhigh|x-high|x_high|extra[\s_-]?high|high|medium|med|mid|low|minimal|default)(?=$|[\s\-_/,;\uff0c\uff1b])/gi, ' ')
        .replace(/(?:^|[\s\-_/,;\uff0c\uff1b])(?:超高档|超高|极高|高档|中档|低档|默认档|默认)(?=$|[\s\-_/,;\uff0c\uff1b])/g, ' ')
        .replace(/(?:[\s\-_/,;\uff0c\uff1b])(?:高|中|低)$/g, '')
        .replace(/[-_/\s,;\uff0c\uff1b]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      return out;
    };

    const isPlaceholder = (s) => /^model_placeholder_/i.test(String(s || '').trim());

    let familyDisplay = '';
    if (rawLabelOrig && !isPlaceholder(rawLabelOrig)) {
      familyDisplay = stripTierTokens(rawLabelOrig);
    } else if (rawModelOrig && !/^[a-z0-9._-]+$/.test(rawModelOrig) && !isPlaceholder(rawModelOrig)) {
      familyDisplay = stripTierTokens(rawModelOrig);
    } else if (rawModelOrig && /-(?:trial|n|preview|mini|pro|turbo|lite|orchestrator)(?:$|-)/i.test(rawModelOrig) && !isPlaceholder(rawModelOrig)) {
      familyDisplay = prettifyFamilySlug(stripTierTokens(rawModelOrig));
    } else if (rawKeyOrig && !isPlaceholder(rawKeyOrig)) {
      familyDisplay = prettifyFamilySlug(stripTierTokens(rawKeyOrig));
    } else if (rawModelOrig && !isPlaceholder(rawModelOrig)) {
      familyDisplay = prettifyFamilySlug(stripTierTokens(rawModelOrig));
    } else {
      familyDisplay = 'Unknown Model';
    }
    if (!familyDisplay) familyDisplay = prettifyFamilySlug(stripTierTokens(rawKeyOrig || rawModelOrig) || 'Unknown Model');

    const slugSource = (familyDisplay && familyDisplay !== 'Unknown Model')
      ? familyDisplay
      : (rawModelOrig || rawKeyOrig || 'unknown');
    const familySlug = slugSource
      .toLowerCase()
      .replace(/(\d+)-(\d+)(?=$|[^0-9])/g, '$1.$2')
      .replace(/(?:^|[\s\-_/])(?:tiered|xhigh|x-high|x_high|extra[\s_-]?high|high|medium|med|mid|low|minimal|default)(?=$|[\s\-_/])/g, ' ')
      .replace(/[^a-z0-9.]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'unknown';

    const variantSlug = variant ? variant.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') : '';
    const groupKey = variantSlug ? `${familySlug}--${variantSlug}` : familySlug;
    const groupDisplay = variant ? `${familyDisplay} ${variant}` : familyDisplay;
    const id = `${groupKey}::${tierKey}`;

    return {
      id,
      groupKey,
      groupDisplay,
      family: familyDisplay,
      familySlug,
      tierKey,
      variant
    };
  }

  function isPreNormalizedRecordClean(rec) {
    if (!rec || rec.isLocal !== true || !rec.familySlug || !rec.tierKey || rec.speedFieldSource === undefined) {
      return false;
    }
    if (!Number.isFinite(rec.outputTokens) || rec.outputTokens < 0) return false;
    if (!Number.isFinite(rec.inputTokens) || rec.inputTokens < 0) return false;
    if (rec.durationSec !== null && (!Number.isFinite(rec.durationSec) || rec.durationSec <= 0)) return false;
    if (rec.streamingSec !== null && (!Number.isFinite(rec.streamingSec) || rec.streamingSec < 0)) return false;
    if (rec.ttftSec !== null && (!Number.isFinite(rec.ttftSec) || rec.ttftSec < 0)) return false;
    if (isSleepDistortedTtftSec(rec.ttftSec, rec.durationSec)) return false;
    if (rec.tps !== null && (!Number.isFinite(rec.tps) || rec.tps <= 0 || rec.tps > MAX_PHYSICAL_E2E_TPS)) return false;
    if (rec.streamingTps !== null && (!Number.isFinite(rec.streamingTps) || rec.streamingTps <= 0 || rec.streamingTps > MAX_PHYSICAL_STREAM_TPS)) return false;
    if (rec.outputTokens <= 0 && (rec.ttftSec !== null || rec.tps !== null || rec.streamingTps !== null || rec.hasSpeedData)) return false;
    return true;
  }

  function normalizeSpeedCallRecord(rec, opts = {}) {
    if (!rec || typeof rec !== 'object') return null;
    if (isPreNormalizedRecordClean(rec)) {
      return { ...rec };
    }
    const localCheck = classifyLocalRecord(rec, opts);
    const arch = rec.speedArchive && typeof rec.speedArchive === 'object' ? rec.speedArchive : null;

    const rawDurTop = rec.durationSec ?? (rec.durationMs != null ? rec.durationMs : (rec.elapsedMs != null ? rec.elapsedMs : rec.genDurationMs));
    const rawDurArch = arch ? (arch.durationSec ?? arch.durationMs) : undefined;
    const rawTtftTop = rec.ttftSec ?? rec.ttftMs;
    const rawTtftArch = arch ? (arch.ttftSec ?? arch.ttftMs) : undefined;
    const rawTpsTop = rec.tps ?? rec.tokensPerSec ?? rec.e2eTps;
    const rawTpsArch = arch ? (arch.tps ?? arch.tokensPerSec) : undefined;
    const rawStpsTop = rec.streamingTps ?? rec.streamTps;
    const rawStpsArch = arch ? arch.streamingTps : undefined;
    const hasExplicitOutputField = rec.outputTokens !== undefined || rec.output !== undefined || (arch !== null && arch.outputTokens !== undefined);
    const rawExplicitOutput = rec.outputTokens ?? rec.output ?? arch?.outputTokens;

    const hasCorruptExplicitMetric = hasExplicitInvalidNumber(rawDurTop, false)
      || hasExplicitInvalidNumber(rawDurArch, false)
      || hasExplicitInvalidNumber(rec.streamingSec, true)
      || hasExplicitInvalidNumber(arch?.streamingSec, true)
      || hasExplicitInvalidNumber(rawTtftTop, true)
      || hasExplicitInvalidNumber(rawTtftArch, true)
      || hasExplicitInvalidNumber(rawTpsTop, true)
      || hasExplicitInvalidNumber(rawTpsArch, true)
      || hasExplicitInvalidNumber(rawStpsTop, true)
      || hasExplicitInvalidNumber(rawStpsArch, true)
      || (hasExplicitOutputField && hasExplicitInvalidNumber(rawExplicitOutput, false));

    const topTtft = toFiniteNonNeg(rec.ttftSec ?? (rec.ttftMs != null ? Number(rec.ttftMs) / 1000 : null));
    const topStream = toFiniteNonNeg(rec.streamingSec);
    const rawTopMs = rec.durationMs ?? rec.elapsedMs ?? rec.genDurationMs;
    const topDur = toFinitePos(rec.durationSec ?? (rawTopMs != null ? Number(rawTopMs) / 1000 : null));
    const topTps = toFinitePos(rec.tps ?? rec.tokensPerSec ?? rec.e2eTps);
    const topStreamTps = toFinitePos(rec.streamingTps ?? rec.streamTps);

    const archTtft = arch ? toFiniteNonNeg(arch.ttftSec ?? (arch.ttftMs != null ? Number(arch.ttftMs) / 1000 : null)) : null;
    const archStream = arch ? toFiniteNonNeg(arch.streamingSec) : null;
    const archDur = arch ? toFinitePos(arch.durationSec ?? (arch.durationMs != null ? Number(arch.durationMs) / 1000 : null)) : null;
    const archTps = arch ? toFinitePos(arch.tps ?? arch.tokensPerSec) : null;
    const archStreamTps = arch ? toFinitePos(arch.streamingTps) : null;

    const hasTopAny = topTtft !== null || topStream !== null || topDur !== null || topTps !== null || topStreamTps !== null;
    const hasArchAny = archTtft !== null || archStream !== null || archDur !== null || archTps !== null || archStreamTps !== null;

    let speedFieldSource = 'none';
    if (hasTopAny && hasArchAny) speedFieldSource = 'mixed';
    else if (hasTopAny) speedFieldSource = 'top-level';
    else if (hasArchAny) speedFieldSource = 'speed-archive';

    const ttftSec = topTtft !== null ? topTtft : archTtft;
    let streamingSec = topStream !== null ? topStream : archStream;
    let durationSec = topDur !== null ? topDur : archDur;

    const inputTokens = toSafeNonNegNum(rec.inputTokens ?? rec.input);
    const cacheReadTokens = toSafeNonNegNum(rec.cacheReadTokens ?? rec.cacheTokens ?? rec.cache);
    const outputTokens = toSafeNonNegNum(rawExplicitOutput);
    const thinkingTokens = toSafeNonNegNum(rec.thinkingTokens);
    const responseTokens = rec.responseTokens != null && Number.isFinite(Number(rec.responseTokens))
      ? Math.max(0, Number(rec.responseTokens))
      : Math.max(0, outputTokens - thinkingTokens);

    if (durationSec === null && ttftSec !== null && streamingSec !== null && (ttftSec + streamingSec) > 0) {
      durationSec = Number((ttftSec + streamingSec).toFixed(4));
    }
    if (streamingSec === null && durationSec !== null && ttftSec !== null && durationSec > ttftSec) {
      streamingSec = Number((durationSec - ttftSec).toFixed(4));
    }

    let tps = topTps !== null ? topTps : archTps;
    if (tps === null && outputTokens > 0 && durationSec !== null && durationSec > 0) {
      tps = Number((outputTokens / durationSec).toFixed(2));
    }

    let rawStreamingTps = topStreamTps !== null ? topStreamTps : archStreamTps;
    if (rawStreamingTps === null && outputTokens > 0 && streamingSec !== null && streamingSec > 0) {
      rawStreamingTps = Number((outputTokens / streamingSec).toFixed(2));
    }

    const isUnreasonableStreamPeak = (rawStreamingTps !== null && rawStreamingTps > MAX_PHYSICAL_STREAM_TPS)
      || (outputTokens > 0 && streamingSec !== null && streamingSec > 0 && (outputTokens / streamingSec) > MAX_PHYSICAL_STREAM_TPS);

    let isBurstStream = false;
    let streamingTps = rawStreamingTps;
    if (!isUnreasonableStreamPeak && streamingTps !== null && streamingSec !== null && streamingSec < 0.25 && streamingTps > 500) {
      isBurstStream = true;
      streamingTps = null;
    }

    const explicitCtx = toFinitePos(rec.contextTokens);
    const cacheCreationTokens = toFiniteNonNeg(rec.cacheCreationTokens ?? rec.cacheCreationInputTokens ?? rec.cache_creation_input_tokens ?? rec.cacheWriteTokens) ?? 0;
    const derivedCtx = (inputTokens + cacheReadTokens + cacheCreationTokens) || null;
    const contextTokens = explicitCtx !== null ? explicitCtx : derivedCtx;
    const ctxK = contextTokens !== null ? contextTokens / 1000 : null;

    const isInvalidSpeedStatus = (rec.status && String(rec.status).toLowerCase() !== 'final')
      || rec.isEstimated === true
      || rec.isSynthetic === true;
    const isZeroOutputDisqualified = hasExplicitOutputField
      ? !(outputTokens > 0)
      : (outputTokens <= 0
        && durationSec === null
        && topTps === null && archTps === null
        && topStreamTps === null && archStreamTps === null);
    const impliedDurSec = durationSec !== null
      ? durationSec
      : ((outputTokens > 0 && tps !== null && tps > 0) ? (outputTokens / tps) : null);
    const isSleepDistorted = isSleepDistortedTtftSec(ttftSec, impliedDurSec);
    const isUnreasonableE2e = (tps !== null && tps > MAX_PHYSICAL_E2E_TPS)
      || (outputTokens > 0 && durationSec !== null && durationSec > 0 && (outputTokens / durationSec) > MAX_PHYSICAL_E2E_TPS);
    const speedDisqualified = hasCorruptExplicitMetric
      || isInvalidSpeedStatus
      || isZeroOutputDisqualified
      || isSleepDistorted
      || isUnreasonableE2e
      || isUnreasonableStreamPeak;
    const effTtftSec = speedDisqualified ? null : ttftSec;
    const effTps = speedDisqualified ? null : tps;
    const effStreamingTps = speedDisqualified ? null : streamingTps;
    const effDurationSec = hasCorruptExplicitMetric ? null : durationSec;
    const effStreamingSec = hasCorruptExplicitMetric ? null : streamingSec;
    if (speedDisqualified) isBurstStream = false;

    const hasSpeedData = Boolean(
      (effStreamingTps !== null && effStreamingTps > 0)
      || (effTps !== null && effTps > 0)
      || (effTtftSec !== null && effTtftSec >= 0)
    );

    const { timestamp, date, hour } = parseRecordDateAndHour(rec);
    const ident = normalizeModelIdentity(rec);
    const source = localCheck.source || (String(rec.source || '').trim().toLowerCase() === 'cli' ? 'cli' : 'desktop');
    const accountScopeKey = String(rec.accountScopeKey || '').trim().toLowerCase() || 'unattributed';
    const origin = String(rec.origin || arch?.origin || 'chat');
    const rawCallId = String(rec.callId || '').trim();
    const rawRespId = String(rec.responseId || '').trim();
    const cascadeId = String(rec.cascadeId || '').trim().toLowerCase();
    const stepIndex = Number.isInteger(rec.stepIndex) && rec.stepIndex >= 0 ? rec.stepIndex : null;

    return {
      callId: rawCallId || rawRespId || `${ident.id}:${timestamp || 0}:${outputTokens}:${inputTokens}`,
      rawCallId: rawCallId || null,
      responseId: rawRespId || null,
      cascadeId: cascadeId || null,
      stepIndex,
      ...ident,
      isLocal: localCheck.isLocal,
      excludedReason: localCheck.reason,
      source,
      accountScopeKey,
      origin,
      date,
      timestamp,
      hour,
      inputTokens,
      cacheReadTokens,
      cacheCreationTokens,
      hasPrompt: [rec.inputTokens, rec.input, rec.cacheReadTokens, rec.cacheTokens, rec.cache].some(v => toFiniteNonNeg(v) !== null),
      hasThinking: toFiniteNonNeg(rec.thinkingTokens) !== null,
      hasResponse: toFiniteNonNeg(rec.responseTokens) !== null,
      costUSD: toFiniteNonNeg(rec.costUSD),
      isPriced: rec.isPriced === true,
      outputTokens,
      thinkingTokens,
      responseTokens,
      contextTokens,
      ctxK,
      ttftSec: effTtftSec,
      hasExplicitTtft: effTtftSec !== null,
      streamingSec: effStreamingSec,
      durationSec: effDurationSec,
      tps: effTps,
      streamingTps: effStreamingTps,
      rawStreamingTps: speedDisqualified ? null : rawStreamingTps,
      isBurstStream,
      speedFieldSource,
      hasSpeedData
    };
  }

  function mergeNormalizedRecords(prev, norm) {
    const pickNonNull = (a, b) => (a !== null && a !== undefined ? a : b);
    let ttftSec = prev.hasExplicitTtft ? prev.ttftSec : (norm.hasExplicitTtft ? norm.ttftSec : null);
    const streamingSec = pickNonNull(prev.streamingSec, norm.streamingSec);
    const durationSec = pickNonNull(prev.durationSec, norm.durationSec);
    let tps = pickNonNull(prev.tps, norm.tps);
    let isBurstStream = prev.isBurstStream || norm.isBurstStream;
    const rawStreamingTps = pickNonNull(prev.rawStreamingTps, norm.rawStreamingTps);
    let streamingTps = isBurstStream ? null : pickNonNull(prev.streamingTps, norm.streamingTps);
    const mergedOut = Math.max(prev.outputTokens, norm.outputTokens);
    const impliedDur = durationSec !== null ? durationSec : ((mergedOut > 0 && tps !== null && tps > 0) ? (mergedOut / tps) : null);
    if (
      isSleepDistortedTtftSec(ttftSec, impliedDur)
      || (tps !== null && tps > MAX_PHYSICAL_E2E_TPS)
      || (streamingTps !== null && streamingTps > MAX_PHYSICAL_STREAM_TPS)
    ) {
      ttftSec = null;
      tps = null;
      streamingTps = null;
      isBurstStream = false;
    }
    const tierResolved = prev.tierKey !== 'unknown' ? prev : (norm.tierKey !== 'unknown' ? norm : prev);
    const speedFieldSource = (prev.speedFieldSource === 'mixed' || norm.speedFieldSource === 'mixed')
      ? 'mixed'
      : (prev.speedFieldSource !== 'none' && norm.speedFieldSource !== 'none' && prev.speedFieldSource !== norm.speedFieldSource
        ? 'mixed'
        : (prev.speedFieldSource !== 'none' ? prev.speedFieldSource : norm.speedFieldSource));

    return {
      ...prev,
      id: tierResolved.id,
      groupKey: tierResolved.groupKey,
      groupDisplay: tierResolved.groupDisplay,
      family: tierResolved.family,
      familySlug: tierResolved.familySlug,
      tierKey: tierResolved.tierKey,
      variant: tierResolved.variant || norm.variant || '',
      rawCallId: prev.rawCallId || norm.rawCallId,
      responseId: prev.responseId || norm.responseId,
      cascadeId: prev.cascadeId || norm.cascadeId,
      stepIndex: prev.stepIndex !== null ? prev.stepIndex : norm.stepIndex,
      source: prev.source === 'desktop' && norm.source === 'cli' ? 'cli' : prev.source,
      accountScopeKey: prev.accountScopeKey === 'unattributed' && norm.accountScopeKey !== 'unattributed' ? norm.accountScopeKey : prev.accountScopeKey,
      date: prev.date || norm.date,
      timestamp: prev.timestamp || norm.timestamp,
      hour: prev.hour !== null ? prev.hour : norm.hour,
      ttftSec,
      hasExplicitTtft: ttftSec !== null,
      streamingSec,
      durationSec,
      tps,
      streamingTps,
      rawStreamingTps,
      isBurstStream,
      speedFieldSource,
      contextTokens: Math.max(prev.contextTokens || 0, norm.contextTokens || 0) || null,
      ctxK: Math.max(prev.ctxK || 0, norm.ctxK || 0) || null,
      thinkingTokens: Math.max(prev.thinkingTokens, norm.thinkingTokens),
      cacheCreationTokens: Math.max(prev.cacheCreationTokens, norm.cacheCreationTokens),
      hasPrompt: prev.hasPrompt || norm.hasPrompt,
      hasThinking: prev.hasThinking || norm.hasThinking,
      hasResponse: prev.hasResponse || norm.hasResponse,
      responseTokens: prev.hasResponse ? prev.responseTokens : norm.hasResponse ? norm.responseTokens :
        Math.max(0, mergedOut - Math.max(prev.thinkingTokens, norm.thinkingTokens)),
      ...mergePrice(prev, norm),
      outputTokens: mergedOut,
      inputTokens: Math.max(prev.inputTokens, norm.inputTokens),
      cacheReadTokens: Math.max(prev.cacheReadTokens, norm.cacheReadTokens),
      hasSpeedData: Boolean((streamingTps !== null && streamingTps > 0) || (tps !== null && tps > 0) || (ttftSec !== null && ttftSec >= 0))
    };
  }

  function collectSpeedLedgerRecords(sources = {}, opts = {}) {
    const lists = [];
    if (Array.isArray(sources)) {
      lists.push(sources);
    } else if (sources && typeof sources === 'object') {
      if (Array.isArray(sources.samples)) lists.push(sources.samples);
      if (Array.isArray(sources.rawSpeedCalls)) lists.push(sources.rawSpeedCalls);
      if (Array.isArray(sources.speedRecords)) lists.push(sources.speedRecords);
      if (Array.isArray(sources.sessionCalls)) lists.push(sources.sessionCalls);
      if (Array.isArray(sources.recentRequestLogs)) lists.push(sources.recentRequestLogs);
      if (Array.isArray(sources.calls)) lists.push(sources.calls);
    }

    const records = [];
    const byCallId = new Map();
    const byRespId = new Map();
    const byStepKey = new Map();
    const byContentSig = new Map();

    let totalRawInput = 0;
    let excludedNonLocalCount = 0;
    const excludedReasons = {};
    let dedupedCount = 0;

    const isSyntheticCallId = (id) => {
      if (!id) return true;
      const s = String(id).trim();
      return !s || /#\d+$/.test(s) || /[\\/]/.test(s);
    };

    const indexRecord = (idx, rec) => {
      if (rec.rawCallId) byCallId.set(rec.rawCallId, idx);
      if (rec.responseId) byRespId.set(rec.responseId, idx);
      if (rec.cascadeId && rec.stepIndex !== null) {
        const sk = `${rec.source}:${rec.cascadeId}#${rec.stepIndex}`;
        let list = byStepKey.get(sk);
        if (!list) { list = []; byStepKey.set(sk, list); }
        if (!list.includes(idx)) list.push(idx);
      }
      if (rec.timestamp && rec.outputTokens > 0) {
        const tsBucket = Math.round(rec.timestamp / 2000);
        const sig = `${rec.source}|${rec.familySlug}|${tsBucket}|${rec.outputTokens}|${rec.inputTokens}`;
        let list = byContentSig.get(sig);
        if (!list) { list = []; byContentSig.set(sig, list); }
        if (!list.includes(idx)) list.push(idx);
      }
    };

    const findExistingIndex = (rec) => {
      if (rec.rawCallId && byCallId.has(rec.rawCallId)) return byCallId.get(rec.rawCallId);
      if (rec.rawCallId && byRespId.has(rec.rawCallId)) return byRespId.get(rec.rawCallId);
      if (rec.responseId && byRespId.has(rec.responseId)) return byRespId.get(rec.responseId);
      if (rec.responseId && byCallId.has(rec.responseId)) return byCallId.get(rec.responseId);

      const recIsSynth = isSyntheticCallId(rec.rawCallId);
      if (rec.cascadeId && rec.stepIndex !== null) {
        const sk = `${rec.source}:${rec.cascadeId}#${rec.stepIndex}`;
        const candidates = byStepKey.get(sk);
        if (candidates && candidates.length) {
          for (const idx of candidates) {
            const existing = records[idx];
            if (!existing) continue;
            if (recIsSynth || isSyntheticCallId(existing.rawCallId)) return idx;
          }
        }
      }

      if (rec.timestamp && rec.outputTokens > 0) {
        const tsBucket = Math.round(rec.timestamp / 2000);
        for (const delta of [0, -1, 1]) {
          const sig = `${rec.source}|${rec.familySlug}|${tsBucket + delta}|${rec.outputTokens}|${rec.inputTokens}`;
          const candidates = byContentSig.get(sig);
          if (candidates && candidates.length) {
            for (const idx of candidates) {
              const existing = records[idx];
              if (!existing) continue;
              if (recIsSynth || isSyntheticCallId(existing.rawCallId)) return idx;
            }
          }
        }
      }
      return -1;
    };

    for (const list of lists) {
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        totalRawInput += 1;
        const norm = normalizeSpeedCallRecord(raw, opts);
        if (!norm) continue;
        if (!norm.isLocal) {
          excludedNonLocalCount += 1;
          const reason = norm.excludedReason || 'non_local';
          excludedReasons[reason] = (excludedReasons[reason] || 0) + 1;
          continue;
        }
        const hitIdx = findExistingIndex(norm);
        if (hitIdx >= 0) {
          dedupedCount += 1;
          const merged = mergeNormalizedRecords(records[hitIdx], norm);
          records[hitIdx] = merged;
          indexRecord(hitIdx, merged);
        } else {
          const nextIdx = records.length;
          records.push(norm);
          indexRecord(nextIdx, norm);
        }
      }
    }

    let desktopCount = 0;
    let cliCount = 0;
    let burstExcludedCount = 0;
    let earliestDate = '';
    let latestDate = '';
    for (const r of records) {
      if (r.source === 'cli') cliCount += 1;
      else desktopCount += 1;
      if (r.isBurstStream) burstExcludedCount += 1;
      if (r.date) {
        if (!earliestDate || r.date < earliestDate) earliestDate = r.date;
        if (!latestDate || r.date > latestDate) latestDate = r.date;
      }
    }

    const missingCallBuckets = [];
    const rawMissingBuckets = sources && !Array.isArray(sources) && Array.isArray(sources.missingCallBuckets)
      ? sources.missingCallBuckets
      : [];
    for (const b of rawMissingBuckets) {
      if (!b || typeof b !== 'object') continue;
      const cnt = Math.max(0, Math.trunc(Number(b.count || 0)));
      if (!(cnt > 0)) continue;
      const ident = normalizeModelIdentity(b);
      const src = String(b.source || '').trim().toLowerCase() === 'cli' ? 'cli' : 'desktop';
      const dateStr = parseLocalYmd(b.date) ? String(b.date).trim() : '';
      const accountScopeKey = String(b.accountScopeKey || '').trim().toLowerCase() || 'unattributed';
      missingCallBuckets.push({
        ...ident,
        source: src,
        date: dateStr,
        accountScopeKey,
        count: cnt
      });
      if (dateStr) {
        if (!earliestDate || dateStr < earliestDate) earliestDate = dateStr;
        if (!latestDate || dateStr > latestDate) latestDate = dateStr;
      }
    }

    const speedAggregateBuckets = [];
    const rawAggBuckets = sources && !Array.isArray(sources) && Array.isArray(sources.speedAggregateBuckets)
      ? sources.speedAggregateBuckets
      : [];
    for (const b of rawAggBuckets) {
      if (!b || typeof b !== 'object') continue;
      const cnt = Math.max(0, Math.trunc(Number(b.count || 0)));
      if (!(cnt > 0)) continue;
      const ident = normalizeModelIdentity(b);
      const src = String(b.source || '').trim().toLowerCase() === 'cli' ? 'cli' : 'desktop';
      const dateStr = parseLocalYmd(b.date) ? String(b.date).trim() : '';
      const accountScopeKey = String(b.accountScopeKey || '').trim().toLowerCase() || 'unattributed';
      speedAggregateBuckets.push({
        ...ident,
        source: src,
        date: dateStr,
        accountScopeKey,
        count: cnt,
        durationCount: Math.max(0, Math.trunc(Number(b.durationCount || 0))),
        durationSecSum: Number(b.durationSecSum || 0),
        ttftCount: Math.max(0, Math.trunc(Number(b.ttftCount || 0))),
        ttftSecSum: Number(b.ttftSecSum || 0),
        streamingCount: Math.max(0, Math.trunc(Number(b.streamingCount || 0))),
        streamingSecSum: Number(b.streamingSecSum || 0),
        tpsCount: Math.max(0, Math.trunc(Number(b.tpsCount || 0))),
        tpsSum: Number(b.tpsSum || 0),
        streamingTpsCount: Math.max(0, Math.trunc(Number(b.streamingTpsCount || 0))),
        streamingTpsSum: Number(b.streamingTpsSum || 0),
        inputTokens: Math.max(0, Number(b.inputTokens || 0)),
        cacheCreationTokens: Math.max(0, Number(b.cacheCreationTokens || 0)),
        cacheReadTokens: Math.max(0, Number(b.cacheReadTokens || 0)),
        outputTokens: Math.max(0, Number(b.outputTokens || 0)),
        thinkingTokens: Math.max(0, Number(b.thinkingTokens || 0)),
        responseTokens: Math.max(0, Number(b.responseTokens || 0)),
        totalTokens: Math.max(0, Number(b.totalTokens || 0))
      });
      if (dateStr) {
        if (!earliestDate || dateStr < earliestDate) earliestDate = dateStr;
        if (!latestDate || dateStr > latestDate) latestDate = dateStr;
      }
    }

    Object.defineProperty(records, '_speedAggregateBuckets', {
      value: speedAggregateBuckets,
      enumerable: false,
      configurable: true
    });

    Object.defineProperty(records, '_missingCallBuckets', {
      value: missingCallBuckets,
      enumerable: false,
      configurable: true
    });

    Object.defineProperty(records, '_collectStats', {
      value: {
        totalRawInput,
        localCount: records.length,
        desktopCount,
        cliCount,
        excludedNonLocalCount,
        excludedReasons,
        dedupedCount,
        burstExcludedCount,
        earliestDate,
        latestDate
      },
      enumerable: false,
      configurable: true
    });
    return records;
  }

  function filterAndBuildModelPool(records, filters = {}, opts = {}) {
    const rawList = Array.isArray(records) ? records : [];
    const collectStats = rawList._collectStats || null;
    const allRecords = [];
    let inlineExcluded = 0;
    for (const r of rawList) {
      if (!r || typeof r !== 'object') continue;
      const cleanRec = isPreNormalizedRecordClean(r) ? r : normalizeSpeedCallRecord(r, opts);
      if (!cleanRec) continue;
      if (cleanRec.isLocal === false) {
        inlineExcluded += 1;
        continue;
      }
      allRecords.push(cleanRec);
    }

    const dateRange = String(filters.dateRange || 'all');
    const sourceFilter = String(filters.source || 'all').trim().toLowerCase();
    const accountScope = String(filters.accountScope || 'all').trim().toLowerCase() || 'all';
    const todayStr = parseLocalYmd(filters.todayStr)
      ? String(filters.todayStr)
      : formatLocalYmd(new Date());

    let earliestLocalDate = '';
    let latestLocalDate = '';
    const allKnownMap = new Map();
    for (const r of allRecords) {
      if (r.date) {
        if (!earliestLocalDate || r.date < earliestLocalDate) earliestLocalDate = r.date;
        if (!latestLocalDate || r.date > latestLocalDate) latestLocalDate = r.date;
      }
      if (!allKnownMap.has(r.id)) {
        allKnownMap.set(r.id, {
          id: r.id,
          groupKey: r.groupKey || r.familySlug,
          groupDisplay: r.groupDisplay || (r.variant ? `${r.family} ${r.variant}` : r.family),
          family: r.family,
          familySlug: r.familySlug,
          tierKey: r.tierKey,
          variant: r.variant || '',
          totalAllTimeCalls: 0,
          totalAllTimeSamples: 0
        });
      }
      const km = allKnownMap.get(r.id);
      km.totalAllTimeCalls += 1;
      if (r.hasSpeedData) km.totalAllTimeSamples += 1;
    }

    const speedAggBuckets = Array.isArray(rawList._speedAggregateBuckets) ? rawList._speedAggregateBuckets : [];
    for (const b of speedAggBuckets) {
      if (!b || !(b.count > 0)) continue;
      if (b.date) {
        if (!earliestLocalDate || b.date < earliestLocalDate) earliestLocalDate = b.date;
        if (!latestLocalDate || b.date > latestLocalDate) latestLocalDate = b.date;
      }
      if (!allKnownMap.has(b.id)) {
        allKnownMap.set(b.id, {
          id: b.id,
          groupKey: b.groupKey || b.familySlug,
          groupDisplay: b.groupDisplay || (b.variant ? `${b.family} ${b.variant}` : b.family),
          family: b.family,
          familySlug: b.familySlug,
          tierKey: b.tierKey,
          variant: b.variant || '',
          totalAllTimeCalls: 0,
          totalAllTimeSamples: 0
        });
      }
      allKnownMap.get(b.id).totalAllTimeCalls += b.count;
      allKnownMap.get(b.id).totalAllTimeSamples += b.count;
    }

    const missingBuckets = Array.isArray(rawList._missingCallBuckets) ? rawList._missingCallBuckets : [];
    for (const b of missingBuckets) {
      if (!b || !(b.count > 0)) continue;
      if (b.date) {
        if (!earliestLocalDate || b.date < earliestLocalDate) earliestLocalDate = b.date;
        if (!latestLocalDate || b.date > latestLocalDate) latestLocalDate = b.date;
      }
      if (!allKnownMap.has(b.id)) {
        allKnownMap.set(b.id, {
          id: b.id,
          groupKey: b.groupKey || b.familySlug,
          groupDisplay: b.groupDisplay || (b.variant ? `${b.family} ${b.variant}` : b.family),
          family: b.family,
          familySlug: b.familySlug,
          tierKey: b.tierKey,
          variant: b.variant || '',
          totalAllTimeCalls: 0,
          totalAllTimeSamples: 0
        });
      }
      allKnownMap.get(b.id).totalAllTimeCalls += b.count;
    }

    const resolvedRange = resolveDatePresetRange(
      dateRange,
      todayStr,
      earliestLocalDate,
      filters.customStart,
      filters.customEnd
    );
    const cutoffStr = dateRange === 'all' ? '' : resolvedRange.start;
    const untilStr = dateRange === 'all' ? '' : resolvedRange.end;

    const filtered = [];
    let filteredDesktopCount = 0;
    let filteredCliCount = 0;
    for (const r of allRecords) {
      if (cutoffStr && (!r.date || r.date < cutoffStr)) continue;
      if (untilStr && (!r.date || r.date > untilStr)) continue;
      if (sourceFilter !== 'all' && r.source !== sourceFilter) continue;
      if (accountScope !== 'all' && r.accountScopeKey !== accountScope) continue;
      filtered.push(r);
      if (r.source === 'cli') filteredCliCount += 1;
      else filteredDesktopCount += 1;
    }

    let validSpeedSamples = 0;
    let missingSpeedSamples = 0;
    let topLevelSpeedCount = 0;
    let archiveSpeedCount = 0;
    let burstAdjustedCount = 0;
    let contextMeasuredCount = 0;
    let totalOutputTokens = 0;
    let totalThinkingTokens = 0;
    let totalResponseTokens = 0;
    let streamingRateSamples = 0;
    let e2eRateSamples = 0;
    let ttftMeasuredSamples = 0;

    const byModel = new Map();
    for (const r of filtered) {
      totalOutputTokens += r.outputTokens || 0;
      totalThinkingTokens += r.thinkingTokens || 0;
      totalResponseTokens += r.responseTokens || 0;

      if (!byModel.has(r.id)) {
        byModel.set(r.id, {
          id: r.id,
          groupKey: r.groupKey || r.familySlug,
          groupDisplay: r.groupDisplay || (r.variant ? `${r.family} ${r.variant}` : r.family),
          family: r.family,
          familySlug: r.familySlug,
          tierKey: r.tierKey,
          variant: r.variant || '',
          totalCalls: 0,
          desktopCalls: 0,
          cliCalls: 0,
          missingSpeedCount: 0,
          topLevelCount: 0,
          archiveCount: 0,
          burstExcludedCount: 0,
          samples: []
        });
      }
      const bucket = byModel.get(r.id);
      bucket.totalCalls += 1;
      if (r.source === 'cli') bucket.cliCalls += 1;
      else bucket.desktopCalls += 1;
      if (r.isBurstStream) {
        burstAdjustedCount += 1;
        bucket.burstExcludedCount += 1;
      }

      if (r.hasSpeedData) {
        validSpeedSamples += 1;
        if (r.speedFieldSource === 'top-level' || r.speedFieldSource === 'mixed') {
          topLevelSpeedCount += 1;
          bucket.topLevelCount += 1;
        }
        if (r.speedFieldSource === 'speed-archive' || r.speedFieldSource === 'mixed') {
          archiveSpeedCount += 1;
          bucket.archiveCount += 1;
        }
        if (r.streamingTps !== null && r.streamingTps > 0) streamingRateSamples += 1;
        if (r.tps !== null && r.tps > 0) e2eRateSamples += 1;
        if (r.ttftSec !== null && r.ttftSec >= 0) ttftMeasuredSamples += 1;
        if (r.ctxK !== null) contextMeasuredCount += 1;
        bucket.samples.push(r);
      } else {
        missingSpeedSamples += 1;
        bucket.missingSpeedCount += 1;
      }
    }

    let speedAggBucketFilteredCount = 0;
    for (const b of speedAggBuckets) {
      if (!b || !(b.count > 0)) continue;
      if (cutoffStr && (!b.date || b.date < cutoffStr)) continue;
      if (untilStr && (!b.date || b.date > untilStr)) continue;
      if (sourceFilter !== 'all' && b.source !== sourceFilter) continue;
      if (accountScope !== 'all' && b.accountScopeKey !== accountScope) continue;
      speedAggBucketFilteredCount += b.count;
      validSpeedSamples += b.count;
      if (b.source === 'cli') filteredCliCount += b.count;
      else filteredDesktopCount += b.count;
      totalOutputTokens += b.outputTokens || 0;
      totalThinkingTokens += b.thinkingTokens || 0;
      totalResponseTokens += b.responseTokens || 0;
      if (b.streamingTpsCount > 0) streamingRateSamples += b.streamingTpsCount;
      if (b.tpsCount > 0) e2eRateSamples += b.tpsCount;
      if (b.ttftCount > 0) ttftMeasuredSamples += b.ttftCount;
      if (!byModel.has(b.id)) {
        byModel.set(b.id, {
          id: b.id,
          groupKey: b.groupKey || b.familySlug,
          groupDisplay: b.groupDisplay || (b.variant ? `${b.family} ${b.variant}` : b.family),
          family: b.family,
          familySlug: b.familySlug,
          tierKey: b.tierKey,
          variant: b.variant || '',
          totalCalls: 0,
          desktopCalls: 0,
          cliCalls: 0,
          missingSpeedCount: 0,
          topLevelCount: 0,
          archiveCount: 0,
          burstExcludedCount: 0,
          samples: []
        });
      }
      const bucket = byModel.get(b.id);
      bucket.totalCalls += b.count;
      bucket.archiveCount += b.count;
      if (b.source === 'cli') bucket.cliCalls += b.count;
      else bucket.desktopCalls += b.count;
      const avgDurRaw = b.durationCount > 0 ? b.durationSecSum / b.durationCount : null;
      const avgDur = avgDurRaw !== null && Number.isFinite(avgDurRaw) && avgDurRaw > 0 ? avgDurRaw : null;
      const avgTtftRaw = b.ttftCount > 0 ? b.ttftSecSum / b.ttftCount : null;
      const avgTtft = avgTtftRaw !== null && Number.isFinite(avgTtftRaw) && avgTtftRaw >= 0 && !isSleepDistortedTtftSec(avgTtftRaw, avgDur)
        ? avgTtftRaw
        : null;
      const avgStreamRaw = b.streamingCount > 0 ? b.streamingSecSum / b.streamingCount : null;
      const avgStream = avgStreamRaw !== null && Number.isFinite(avgStreamRaw) && avgStreamRaw >= 0 ? avgStreamRaw : null;
      const avgTpsRaw = b.tpsCount > 0 ? b.tpsSum / b.tpsCount : null;
      const avgTps = avgTpsRaw !== null && Number.isFinite(avgTpsRaw) && avgTpsRaw > 0 && avgTpsRaw <= MAX_PHYSICAL_E2E_TPS ? avgTpsRaw : null;
      const avgStpsRaw = b.streamingTpsCount > 0 ? b.streamingTpsSum / b.streamingTpsCount : null;
      const avgStps = avgStpsRaw !== null && Number.isFinite(avgStpsRaw) && avgStpsRaw > 0 && avgStpsRaw <= MAX_PHYSICAL_STREAM_TPS ? avgStpsRaw : null;
      const rawOutTotal = toSafeNonNegNum(b.outputTokens);
      const rawInTotal = toSafeNonNegNum(b.inputTokens);
      const rawThinkTotal = toSafeNonNegNum(b.thinkingTokens);
      const rawRespTotal = toSafeNonNegNum(b.responseTokens);
      if (avgTps === null && avgStps === null && avgTtft === null) {
        validSpeedSamples = Math.max(0, validSpeedSamples - b.count);
        missingSpeedSamples += b.count;
        bucket.missingSpeedCount += b.count;
        continue;
      }
      const avgOut = b.count > 0 ? rawOutTotal / b.count : 0;
      const avgIn = b.count > 0 ? rawInTotal / b.count : 0;
      const avgThink = b.count > 0 ? rawThinkTotal / b.count : 0;
      const avgResp = b.count > 0 ? rawRespTotal / b.count : 0;
      const avgCacheRead = b.count > 0
        ? (Math.round(b.cacheReadTokens / b.count) || (b.cacheReadTokens > 0 ? b.cacheReadTokens / b.count : 0))
        : 0;
      const avgCacheCreate = b.count > 0
        ? (Math.round(b.cacheCreationTokens / b.count) || (b.cacheCreationTokens > 0 ? b.cacheCreationTokens / b.count : 0))
        : 0;
      const hasPrompt = (b.inputTokens + b.cacheReadTokens + b.cacheCreationTokens) > 0;
      const hasThinking = b.thinkingTokens > 0;
      const tsParsed = b.date ? Date.parse(`${b.date}T12:00:00Z`) : 0;
      bucket.samples.push({
        id: b.id,
        family: b.family,
        familySlug: b.familySlug,
        tierKey: b.tierKey,
        variant: b.variant || '',
        source: b.source,
        date: b.date,
        accountScopeKey: b.accountScopeKey,
        timestamp: Number.isFinite(tsParsed) ? tsParsed : 0,
        durationSec: avgDur,
        ttftSec: avgTtft,
        streamingSec: avgStream,
        tps: avgTps,
        streamingTps: avgStps,
        inputTokens: avgIn,
        cacheReadTokens: avgCacheRead,
        cacheCreationTokens: avgCacheCreate,
        hasPrompt,
        hasThinking,
        outputTokens: avgOut,
        thinkingTokens: avgThink,
        responseTokens: avgResp,
        bucketInputTokensTotal: rawInTotal,
        bucketOutputTokensTotal: rawOutTotal,
        bucketThinkingTokensTotal: rawThinkTotal,
        bucketResponseTokensTotal: rawRespTotal,
        ctxK: null,
        hasSpeedData: true,
        speedFieldSource: 'speed-archive',
        isAggregatedBucket: true,
        bucketWeight: b.count,
        tpsCount: b.tpsCount || 0,
        streamingTpsCount: b.streamingTpsCount || 0,
        ttftCount: b.ttftCount || 0,
        durationCount: b.durationCount || 0,
        streamingCount: b.streamingCount || 0
      });
    }

    let missingBucketFilteredCount = 0;
    for (const b of missingBuckets) {
      if (!b || !(b.count > 0)) continue;
      if (cutoffStr && (!b.date || b.date < cutoffStr)) continue;
      if (untilStr && (!b.date || b.date > untilStr)) continue;
      if (sourceFilter !== 'all' && b.source !== sourceFilter) continue;
      if (accountScope !== 'all' && b.accountScopeKey !== accountScope) continue;
      missingBucketFilteredCount += b.count;
      missingSpeedSamples += b.count;
      if (b.source === 'cli') filteredCliCount += b.count;
      else filteredDesktopCount += b.count;
      if (!byModel.has(b.id)) {
        byModel.set(b.id, {
          id: b.id,
          groupKey: b.groupKey || b.familySlug,
          groupDisplay: b.groupDisplay || (b.variant ? `${b.family} ${b.variant}` : b.family),
          family: b.family,
          familySlug: b.familySlug,
          tierKey: b.tierKey,
          variant: b.variant || '',
          totalCalls: 0,
          desktopCalls: 0,
          cliCalls: 0,
          missingSpeedCount: 0,
          topLevelCount: 0,
          archiveCount: 0,
          burstExcludedCount: 0,
          samples: []
        });
      }
      const bucket = byModel.get(b.id);
      bucket.totalCalls += b.count;
      bucket.missingSpeedCount += b.count;
      if (b.source === 'cli') bucket.cliCalls += b.count;
      else bucket.desktopCalls += b.count;
    }

    const knownOrdered = Array.from(allKnownMap.values())
      .sort((a, b) => (b.totalAllTimeSamples - a.totalAllTimeSamples) || (b.totalAllTimeCalls - a.totalAllTimeCalls) || a.id.localeCompare(b.id));
    const colorById = new Map();
    knownOrdered.forEach((km, idx) => {
      km.color = getModelColor(idx);
      colorById.set(km.id, km.color);
    });

    const countWeightedSamples = (samples) => (Array.isArray(samples) ? samples : []).reduce(
      (sum, s) => sum + (s?.isAggregatedBucket ? Math.max(1, Number(s.bucketWeight) || 1) : 1),
      0
    );

    const models = Array.from(byModel.values())
      .filter((m) => m.samples.length > 0)
      .sort((a, b) => (countWeightedSamples(b.samples) - countWeightedSamples(a.samples)) || (b.totalCalls - a.totalCalls) || a.id.localeCompare(b.id))
      .map((m, idx) => ({
        ...m,
        color: colorById.get(m.id) || getModelColor(idx)
      }));

    const insufficientModels = Array.from(byModel.values())
      .filter((m) => m.samples.length === 0)
      .sort((a, b) => b.totalCalls - a.totalCalls)
      .map((m, idx) => ({
        ...m,
        color: colorById.get(m.id) || getModelColor(models.length + idx)
      }));

    const excludedNonLocalCount = (collectStats?.excludedNonLocalCount || 0) + inlineExcluded;
    const dedupedCount = collectStats?.dedupedCount || 0;

    const speedAggBucketTotalCount = speedAggBuckets.reduce((s, b) => s + (b?.count > 0 ? b.count : 0), 0);

    return {
      models,
      insufficientModels,
      allKnownModels: knownOrdered,
      meta: {
        totalInputRecords: collectStats?.totalRawInput ?? allRecords.length,
        localRecordsTotal: allRecords.length + speedAggBucketTotalCount + missingBuckets.reduce((s, b) => s + (b?.count || 0), 0),
        filteredRecords: filtered.length + speedAggBucketFilteredCount + missingBucketFilteredCount,
        filteredDesktopCount,
        filteredCliCount,
        validSpeedSamples,
        missingSpeedSamples,
        streamingRateSamples,
        e2eRateSamples,
        ttftMeasuredSamples,
        topLevelSpeedCount,
        archiveSpeedCount,
        burstAdjustedCount,
        burstExcludedCount: burstAdjustedCount,
        excludedNonLocalCount,
        excludedReasons: collectStats?.excludedReasons || {},
        dedupedCount,
        contextMeasuredCount,
        modelCount: models.length,
        insufficientModelCount: insufficientModels.length,
        totalOutputTokens,
        totalThinkingTokens,
        totalResponseTokens,
        earliestLocalDate,
        latestLocalDate,
        effectiveStartDate: resolvedRange.start,
        effectiveEndDate: resolvedRange.end,
        todayStr,
        cutoffStr,
        untilStr,
        dateRange,
        sourceFilter,
        accountScope
      }
    };
  }

  function buildModelPickerGroups(allKnownModels = [], activeModels = [], insufficientModels = [], selectedIds = []) {
    const activeMap = new Map((activeModels || []).map((m) => [m.id, m]));
    const insuffMap = new Map((insufficientModels || []).map((m) => [m.id, m]));
    const selectedSet = new Set(Array.isArray(selectedIds) ? selectedIds : []);
    const groupMap = new Map();

    const ensureItem = (meta) => {
      if (!meta || !meta.id) return;
      const gKey = meta.groupKey || meta.familySlug || 'unknown';
      const gDisplay = meta.groupDisplay || (meta.variant ? `${meta.family} ${meta.variant}` : meta.family) || 'Unknown Model';
      if (!groupMap.has(gKey)) {
        groupMap.set(gKey, {
          groupKey: gKey,
          groupDisplay: gDisplay,
          family: meta.family,
          familySlug: meta.familySlug,
          variant: meta.variant || '',
          totalFilteredCalls: 0,
          totalFilteredSamples: 0,
          tiers: []
        });
      }
      const grp = groupMap.get(gKey);
      if (grp.tiers.some((t) => t.id === meta.id)) return;
      const act = activeMap.get(meta.id);
      const ins = insuffMap.get(meta.id);
      const filteredCalls = act ? act.totalCalls : (ins ? ins.totalCalls : 0);
      const filteredSamples = act
        ? (act.samples || []).reduce((sum, s) => sum + (s?.isAggregatedBucket ? Math.max(1, Number(s.bucketWeight) || 1) : 1), 0)
        : 0;
      grp.totalFilteredCalls += filteredCalls;
      grp.totalFilteredSamples += filteredSamples;
      grp.tiers.push({
        id: meta.id,
        tierKey: meta.tierKey || 'unknown',
        color: act?.color || ins?.color || meta.color || '#10B981',
        filteredCalls,
        filteredSamples,
        hasSample: filteredSamples > 0,
        selected: selectedSet.has(meta.id),
        allTimeCalls: meta.totalAllTimeCalls ?? filteredCalls
      });
    };

    for (const m of (activeModels || [])) ensureItem(m);
    for (const m of (insufficientModels || [])) ensureItem(m);
    for (const m of (allKnownModels || [])) ensureItem(m);

    const tierRank = (k) => {
      const idx = TIER_ORDER.indexOf(k);
      return idx >= 0 ? idx : TIER_ORDER.length;
    };

    const groups = Array.from(groupMap.values());
    groups.forEach((g) => {
      g.tiers.sort((a, b) => tierRank(a.tierKey) - tierRank(b.tierKey));
      g.sampledTierIds = g.tiers.filter((t) => t.hasSample).map((t) => t.id);
      g.allSampledSelected = g.sampledTierIds.length > 0 && g.sampledTierIds.every((id) => selectedSet.has(id));
      g.anySelected = g.tiers.some((t) => selectedSet.has(t.id));
    });
    groups.sort((a, b) => (b.totalFilteredSamples - a.totalFilteredSamples) || (b.totalFilteredCalls - a.totalFilteredCalls) || a.groupDisplay.localeCompare(b.groupDisplay));
    return groups;
  }

  function quantile(sorted, p) {
    if (!Array.isArray(sorted) || !sorted.length) return 0;
    if (sorted.length === 1) return sorted[0];
    const clampedP = Math.max(0, Math.min(1, Number(p) || 0));
    const idx = (sorted.length - 1) * clampedP;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  function safeStatObj(rawValues) {
    const arr = (Array.isArray(rawValues) ? rawValues : [])
      .filter((v) => Number.isFinite(v))
      .sort((a, b) => a - b);
    if (!arr.length) {
      return { n: 0, p10: 0, p25: 0, p50: 0, p75: 0, p90: 0, p95: 0, p99: 0, mean: 0, sd: 0, ci95: 0 };
    }
    const n = arr.length;
    const mean = arr.reduce((a, b) => a + b, 0) / n;
    const variance = n > 1
      ? arr.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1)
      : 0;
    const sd = Math.sqrt(Math.max(0, variance));
    const ci95 = n > 1 ? 1.96 * (sd / Math.sqrt(n)) : 0;
    return {
      n,
      p10: quantile(arr, 0.1),
      p25: quantile(arr, 0.25),
      p50: quantile(arr, 0.5),
      p75: quantile(arr, 0.75),
      p90: quantile(arr, 0.9),
      p95: quantile(arr, 0.95),
      p99: quantile(arr, 0.99),
      mean,
      sd,
      ci95
    };
  }

  function weightedQuantile(sortedPairs, cumWeights, totalWeight, p) {
    if (!Array.isArray(sortedPairs) || !sortedPairs.length || !(totalWeight > 0)) return 0;
    if (sortedPairs.length === 1) return sortedPairs[0].value;
    const clampedP = Math.max(0, Math.min(1, Number(p) || 0));
    const valueAtRank = (rank) => {
      let loIdx = 0;
      let hiIdx = cumWeights.length - 1;
      while (loIdx < hiIdx) {
        const mid = (loIdx + hiIdx) >> 1;
        if (cumWeights[mid] > rank) hiIdx = mid;
        else loIdx = mid + 1;
      }
      return sortedPairs[loIdx].value;
    };
    if (totalWeight <= 1) {
      return valueAtRank(totalWeight * clampedP);
    }
    const idx = (totalWeight - 1) * clampedP;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    const vLo = valueAtRank(lo);
    if (lo === hi) return vLo;
    const vHi = valueAtRank(hi);
    return vLo + (vHi - vLo) * (idx - lo);
  }

  function safeWeightedStatObj(weightedPairs) {
    const pairs = (Array.isArray(weightedPairs) ? weightedPairs : [])
      .filter((entry) => entry && Number.isFinite(entry.value) && Number.isFinite(entry.weight) && entry.weight > 0)
      .map((entry) => ({ value: Number(entry.value), weight: Number(entry.weight) }))
      .sort((a, b) => a.value - b.value);
    if (!pairs.length) {
      return { n: 0, p10: 0, p25: 0, p50: 0, p75: 0, p90: 0, p95: 0, p99: 0, mean: 0, sd: 0, ci95: 0 };
    }
    const cumWeights = new Array(pairs.length);
    let n = 0;
    let weightedSum = 0;
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i];
      n += p.weight;
      cumWeights[i] = n;
      weightedSum += p.value * p.weight;
    }
    const mean = weightedSum / n;
    let sumSq = 0;
    for (let i = 0; i < pairs.length; i++) {
      const diff = pairs[i].value - mean;
      sumSq += pairs[i].weight * diff * diff;
    }
    const variance = n > 1 ? sumSq / (n - 1) : 0;
    const sd = Math.sqrt(Math.max(0, variance));
    const ci95 = n > 1 ? 1.96 * (sd / Math.sqrt(n)) : 0;
    return {
      n,
      p10: weightedQuantile(pairs, cumWeights, n, 0.1),
      p25: weightedQuantile(pairs, cumWeights, n, 0.25),
      p50: weightedQuantile(pairs, cumWeights, n, 0.5),
      p75: weightedQuantile(pairs, cumWeights, n, 0.75),
      p90: weightedQuantile(pairs, cumWeights, n, 0.9),
      p95: weightedQuantile(pairs, cumWeights, n, 0.95),
      p99: weightedQuantile(pairs, cumWeights, n, 0.99),
      mean,
      sd,
      ci95
    };
  }

  function pickRate(sample, rateMode) {
    if (!sample) return null;
    if (sample.outputTokens !== undefined && sample.outputTokens !== null && !(Number(sample.outputTokens) > 0)) {
      return null;
    }
    if (rateMode === 'e2e') {
      const v = toFinitePos(sample.tps);
      return v !== null && v <= MAX_PHYSICAL_E2E_TPS ? v : null;
    }
    const v = toFinitePos(sample.streamingTps);
    return v !== null && v <= MAX_PHYSICAL_STREAM_TPS ? v : null;
  }

  function pickTtft(sample) {
    if (!sample || sample.ttftSec === null || sample.ttftSec === undefined) return null;
    if (sample.outputTokens !== undefined && sample.outputTokens !== null && !(Number(sample.outputTokens) > 0)) {
      return null;
    }
    const v = Number(sample.ttftSec);
    if (!Number.isFinite(v) || v < 0) return null;
    const dur = toFinitePos(sample.durationSec);
    if (dur !== null && isSleepDistortedTtftSec(v, dur)) return null;
    return v;
  }


  function pickStat(statObj, mode, fallbackEff) {
    if (!statObj) return 0;
    if (mode === 'efficiency' && fallbackEff && fallbackEff.n > 0) return fallbackEff.p50;
    if (!(statObj.n > 0)) return 0;
    if (mode === 'mean') return statObj.mean;
    if (mode === 'p90') return statObj.p90;
    return statObj.p50;
  }

  function computeRobustUpperBound(allSortedVals, modelP90Max = 0) {
    if (!Array.isArray(allSortedVals) || !allSortedVals.length) return 10;
    const sorted = allSortedVals.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
    if (!sorted.length) return 10;
    const rawMax = sorted[sorted.length - 1];
    if (sorted.length < 8) return Math.max(1, rawMax * 1.1);
    const refPool = sorted.length >= 50 ? sorted : sorted.slice(0, -1);
    const q98 = quantile(refPool, 0.98);
    const baseRef = Math.max(Number(modelP90Max) || 0, 0);
    const robustCap = Math.max(baseRef * 1.32, q98 * 1.2);
    if (robustCap > 0 && rawMax > robustCap * 1.4) {
      return Math.max(1, robustCap);
    }
    return Math.max(1, rawMax * 1.1);
  }

  function buildSmoothSplinePath(pts, maxYClamp = Infinity) {
    if (!Array.isArray(pts) || !pts.length) return '';
    if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    if (pts.length === 2) {
      return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
    }
    const clampY = (y) => (Number.isFinite(maxYClamp) ? Math.min(maxYClamp, y) : y);
    const segs = [`M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`];
    const tension = 0.2;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i > 0 ? i - 1 : i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
      const cp1x = p1.x + (p2.x - p0.x) * tension;
      const cp1y = clampY(p1.y + (p2.y - p0.y) * tension);
      const cp2x = p2.x - (p3.x - p1.x) * tension;
      const cp2y = clampY(p2.y - (p3.y - p1.y) * tension);
      segs.push(`C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`);
    }
    return segs.join(' ');
  }

  const KDE_CACHE_MAX_ENTRIES = 64;
  const kdeMemoCache = new Map();
  const kdeMemoStats = { hits: 0, misses: 0 };

  function buildKdeSampleSignature(clean) {
    const n = clean.length;
    if (n === 0) return '0';
    let minVal = Infinity;
    let maxVal = -Infinity;
    let sum = 0;
    let sumSq = 0;
    let hashAdd = 0;
    let hashXor = 0;
    for (let i = 0; i < n; i++) {
      const v = clean[i];
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
      sum += v;
      sumSq += v * v;
      const q = Math.round(v * 1e6);
      const lo = q | 0;
      const hi = Math.floor(q / 4294967296) | 0;
      const mix = Math.imul(lo ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(hi ^ 0xc2b2ae35, 0x27d4eb2f);
      hashAdd = (hashAdd + mix) | 0;
      hashXor = (hashXor ^ mix) | 0;
    }
    return `${n}|${minVal}|${maxVal}|${sum.toPrecision(12)}|${sumSq.toPrecision(12)}|${hashAdd}|${hashXor}`;
  }

  function getKdeCacheStats() {
    return {
      hits: kdeMemoStats.hits,
      misses: kdeMemoStats.misses,
      size: kdeMemoCache.size,
      maxEntries: KDE_CACHE_MAX_ENTRIES
    };
  }

  function clearKdeCache() {
    kdeMemoCache.clear();
    kdeMemoStats.hits = 0;
    kdeMemoStats.misses = 0;
  }

  function computeKDE(values, minX, maxX, steps = 56, bandwidthOverride = null) {
    const rawArr = Array.isArray(values) ? values : [];
    const clean = [];
    for (let i = 0; i < rawArr.length; i++) {
      const v = rawArr[i];
      if (Number.isFinite(v)) clean.push(v);
    }
    const safeMin = Number.isFinite(minX) ? minX : 0;
    const safeMax = Number.isFinite(maxX) && maxX > safeMin ? maxX : safeMin + 1;
    const count = Math.max(2, Number(steps) || 56);
    const customBw = (bandwidthOverride != null && Number.isFinite(Number(bandwidthOverride)) && Number(bandwidthOverride) > 0)
      ? Number(bandwidthOverride)
      : null;

    const cacheKey = `${safeMin}|${safeMax}|${count}|${customBw == null ? 'auto' : customBw}|${buildKdeSampleSignature(clean)}`;
    const cached = kdeMemoCache.get(cacheKey);
    if (cached) {
      kdeMemoStats.hits += 1;
      kdeMemoCache.delete(cacheKey);
      kdeMemoCache.set(cacheKey, cached);
      return cached;
    }
    kdeMemoStats.misses += 1;

    if (!clean.length) {
      const xs = Array.from({ length: count }, (_, i) => safeMin + (i / (count - 1)) * (safeMax - safeMin));
      const ys = xs.map(() => 0);
      const emptyRes = Object.freeze({ xs: Object.freeze(xs), ys: Object.freeze(ys), maxY: 1, bw: customBw || 0 });
      if (kdeMemoCache.size >= KDE_CACHE_MAX_ENTRIES) {
        const oldestKey = kdeMemoCache.keys().next().value;
        if (oldestKey !== undefined) kdeMemoCache.delete(oldestKey);
      }
      kdeMemoCache.set(cacheKey, emptyRes);
      return emptyRes;
    }
    const sorted = [...clean].sort((a, b) => a - b);
    const n = sorted.length;
    const span = Math.max(1e-3, safeMax - safeMin);
    let bw = customBw;
    if (bw == null) {
      const mean = sorted.reduce((a, b) => a + b, 0) / n;
      const sd = n > 1
        ? Math.sqrt(sorted.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1))
        : 0;
      const iqr = Math.max(0, quantile(sorted, 0.75) - quantile(sorted, 0.25));
      const robustScale = (iqr > 0 && sd > 0) ? Math.min(sd, iqr / 1.34) : (iqr > 0 ? iqr / 1.34 : sd);
      const rawBw = robustScale > 0 ? 0.9 * robustScale * Math.pow(n, -0.2) : span * 0.08;
      bw = Math.min(span * 0.2, Math.max(span * 0.045, rawBw));
    }
    const invBw = 1 / bw;
    const normFactor = 1 / (n * bw * Math.sqrt(2 * Math.PI));
    const xs = new Array(count);
    const ys = new Array(count);
    let maxY = 1e-9;

    for (let i = 0; i < count; i++) {
      const x = safeMin + (i / (count - 1)) * span;
      let sum = 0;
      for (let j = 0; j < n; j++) {
        const z = (x - sorted[j]) * invBw;
        sum += Math.exp(-0.5 * z * z);
      }
      const y = sum * normFactor;
      xs[i] = x;
      ys[i] = y;
      if (y > maxY) maxY = y;
    }
    const result = Object.freeze({
      xs: Object.freeze(xs),
      ys: Object.freeze(ys),
      maxY: Math.max(1e-9, maxY),
      bw
    });
    if (kdeMemoCache.size >= KDE_CACHE_MAX_ENTRIES) {
      const oldestKey = kdeMemoCache.keys().next().value;
      if (oldestKey !== undefined) kdeMemoCache.delete(oldestKey);
    }
    kdeMemoCache.set(cacheKey, result);
    return result;
  }

  function countKdePeaks(ys) {
    if (!Array.isArray(ys) || ys.length < 7) return 1;
    const maxY = Math.max(...ys, 1e-9);
    const peaks = [];
    for (let i = 2; i < ys.length - 2; i++) {
      if (ys[i] > ys[i - 1] && ys[i] >= ys[i + 1] && ys[i] > maxY * 0.28) {
        peaks.push({ idx: i, val: ys[i] });
      }
    }
    let distinct = 0;
    let lastIdx = -99;
    for (const pk of peaks) {
      if (lastIdx < 0) {
        distinct = 1;
        lastIdx = pk.idx;
      } else if (pk.idx - lastIdx >= 6) {
        const valley = Math.min(...ys.slice(lastIdx, pk.idx + 1));
        if (valley < Math.min(ys[lastIdx], pk.val) * 0.78) {
          distinct += 1;
          lastIdx = pk.idx;
        }
      }
    }
    return distinct;
  }

  function computeModelStats(model, rateMode = 'streaming', copy = SPEED_COMPARE_I18N['zh-CN']) {
    const active = Array.isArray(model?.samples) ? model.samples : [];
    const rateCountField = rateMode === 'e2e' ? 'tpsCount' : 'streamingTpsCount';
    const getSampleWeight = (s, countField = null) => {
      if (!s || !s.isAggregatedBucket) return 1;
      if (countField && s[countField] !== undefined && s[countField] !== null) {
        const c = Number(s[countField]);
        if (Number.isFinite(c)) return c > 0 ? c : 0;
      }
      const bw = Number(s.bucketWeight);
      return Number.isFinite(bw) && bw > 0 ? bw : 1;
    };

    const tpsPairs = [];
    const ttftPairs = [];
    const genPairs = [];
    const durPairs = [];
    const outPairs = [];
    const t150Pairs = [];
    const t500Pairs = [];
    const t1500Pairs = [];
    const eff150Pairs = [];
    const eff500Pairs = [];
    const eff1500Pairs = [];
    let totalOutSum = 0;
    let totalThinkSum = 0;
    let displayN = 0;

    for (const s of active) {
      if (!s) continue;
      const baseWeight = getSampleWeight(s);
      displayN += baseWeight;
      const bucketOutTotal = s.isAggregatedBucket && s.bucketOutputTokensTotal !== undefined && s.bucketOutputTokensTotal !== null
        ? toFiniteNonNeg(s.bucketOutputTokensTotal)
        : null;
      const bucketThinkTotal = s.isAggregatedBucket && s.bucketThinkingTokensTotal !== undefined && s.bucketThinkingTokensTotal !== null
        ? toFiniteNonNeg(s.bucketThinkingTokensTotal)
        : null;
      totalOutSum += bucketOutTotal !== null ? bucketOutTotal : (Number(s.outputTokens) || 0) * baseWeight;
      totalThinkSum += bucketThinkTotal !== null ? bucketThinkTotal : (Number(s.thinkingTokens) || 0) * baseWeight;

      const r = pickRate(s, rateMode);
      const rWeight = r !== null && Number.isFinite(r) && r > 0 ? getSampleWeight(s, rateCountField) : 0;
      if (rWeight > 0) {
        tpsPairs.push({ value: r, weight: rWeight });
      }

      const tf = pickTtft(s);
      const tfWeight = tf !== null && Number.isFinite(tf) && tf >= 0 ? getSampleWeight(s, 'ttftCount') : 0;
      if (tfWeight > 0) {
        ttftPairs.push({ value: tf, weight: tfWeight });
      }

      const gen = s.streamingSec !== null && s.streamingSec !== undefined ? Number(s.streamingSec) : null;
      if (gen !== null && Number.isFinite(gen) && gen >= 0) {
        const genWeight = getSampleWeight(s, 'streamingCount');
        if (genWeight > 0) genPairs.push({ value: gen, weight: genWeight });
      }

      const dur = toFinitePos(s.durationSec);
      if (dur !== null) {
        const durWeight = getSampleWeight(s, 'durationCount');
        if (durWeight > 0) durPairs.push({ value: dur, weight: durWeight });
      }

      const outTok = bucketOutTotal !== null && baseWeight > 0
        ? toFinitePos(bucketOutTotal / baseWeight)
        : toFinitePos(s.outputTokens);
      if (outTok !== null && baseWeight > 0) {
        outPairs.push({ value: outTok, weight: baseWeight });
      }

      if (rWeight > 0 && tfWeight > 0) {
        const pairedWeight = Math.min(rWeight, tfWeight);
        if (pairedWeight > 0) {
          const t150 = tf + 150 / r;
          const t500 = tf + 500 / r;
          const t1500 = tf + 1500 / r;
          t150Pairs.push({ value: t150, weight: pairedWeight });
          t500Pairs.push({ value: t500, weight: pairedWeight });
          t1500Pairs.push({ value: t1500, weight: pairedWeight });
          eff150Pairs.push({ value: 150 / Math.max(0.05, t150), weight: pairedWeight });
          eff500Pairs.push({ value: 500 / Math.max(0.05, t500), weight: pairedWeight });
          eff1500Pairs.push({ value: 1500 / Math.max(0.05, t1500), weight: pairedWeight });
        }
      }
    }

    const tps = safeWeightedStatObj(tpsPairs);
    const ttft = safeWeightedStatObj(ttftPairs);
    const genSec = safeWeightedStatObj(genPairs);
    const durationSec = safeWeightedStatObj(durPairs);
    const outputTokens = safeWeightedStatObj(outPairs);
    const total150 = safeWeightedStatObj(t150Pairs);
    const total500 = safeWeightedStatObj(t500Pairs);
    const total1500 = safeWeightedStatObj(t1500Pairs);
    const eff150 = safeWeightedStatObj(eff150Pairs);
    const eff500 = safeWeightedStatObj(eff500Pairs);
    const eff1500 = safeWeightedStatObj(eff1500Pairs);
    const tpsVals = tpsPairs.map((p) => p.value);

    const thinkRatioPct = totalOutSum > 0 ? Math.round((totalThinkSum / totalOutSum) * 100) : 0;

    const ctxMeasured = active.filter((s) => s.ctxK !== null && Number.isFinite(s.ctxK));
    const ctxBuckets = CTX_BUCKET_DEFS.map((b) => {
      const sub = ctxMeasured.filter((s) => s.ctxK >= b.min && s.ctxK < b.max);
      if (!sub.length) {
        return { key: b.key, label: b.label, n: 0, tps: null, ttft: null, ci95Tps: 0 };
      }
      const subTps = sub.map((s) => pickRate(s, rateMode)).filter((v) => v !== null && v > 0);
      const subTtft = sub.map((s) => pickTtft(s)).filter((v) => v !== null && v >= 0);
      const stTps = safeStatObj(subTps);
      const stTtft = safeStatObj(subTtft);
      return {
        key: b.key,
        label: b.label,
        n: sub.length,
        tps: stTps.n > 0 ? stTps.p50 : null,
        ttft: stTtft.n > 0 ? stTtft.p50 : null,
        ci95Tps: stTps.ci95
      };
    });

    const populatedBuckets = ctxBuckets.filter((b) => b.n > 0 && b.tps !== null);
    let ctxRetentionPct = null;
    if (populatedBuckets.length >= 2) {
      const firstB = populatedBuckets[0];
      const lastB = populatedBuckets[populatedBuckets.length - 1];
      ctxRetentionPct = Math.max(10, Math.min(130, Math.round((lastB.tps / Math.max(0.1, firstB.tps)) * 100)));
    } else if (populatedBuckets.length === 1) {
      ctxRetentionPct = 100;
    }

    const itlMs = tps.n > 0 && tps.p50 > 0 ? 1000 / tps.p50 : 0;
    const minTps = tpsVals.length ? Math.min(...tpsVals) : 0;
    const maxTps = tpsVals.length ? Math.max(...tpsVals) : 1;
    const kde = tpsVals.length >= 4
      ? computeKDE(tpsVals, Math.max(0, minTps * 0.85), Math.max(maxTps * 1.15, minTps + 1), 48)
      : null;
    const peaks = kde ? countKdePeaks(kde.ys) : 1;
    const iqrRatio = tps.n > 0 && tps.p50 > 0 ? (tps.p75 - tps.p25) / tps.p50 : 0;

    const stabScore = tps.n <= 2
      ? 72
      : Math.max(0, Math.min(100, 100 - iqrRatio * 220));
    const tpsNorm = tps.n > 0 ? Math.min(100, (tps.p50 / 130) * 100) : 0;
    const ttftNorm = ttft.n > 0 ? Math.min(100, (1.2 / Math.max(0.4, ttft.p50 || 0.4)) * 72) : 0;
    const effNorm = eff500.n > 0 ? Math.min(100, (eff500.p50 / 85) * 100) : tpsNorm;
    const retForScore = ctxRetentionPct !== null ? ctxRetentionPct : 85;
    const compositeScore = Math.round(
      (tpsNorm * 0.32 + ttftNorm * 0.28 + effNorm * 0.22 + stabScore * 0.1 + retForScore * 0.08) * 10
    ) / 10;

    let stability = { text: copy.stabSteady, color: '#8E8E93' };
    if (tps.n <= 2) stability = { text: copy.stabSparse, color: '#38BDF8' };
    else if (peaks >= 2) stability = { text: copy.stabBimodal, color: '#E11D74' };
    else if (iqrRatio < 0.16) stability = { text: copy.stabTight, color: '#10B981' };
    else if (iqrRatio > 0.26) stability = { text: copy.stabVolatile, color: '#F97316' };

    return {
      active,
      tps,
      ttft,
      genSec,
      durationSec,
      outputTokens,
      thinkRatioPct,
      total150,
      total500,
      total1500,
      eff150,
      eff500,
      eff1500,
      pairedN: total150.n,
      speedN: tps.n,
      ttftN: ttft.n,
      totalCalls: Number(model?.totalCalls || displayN),
      itlMs,
      ctxBuckets,
      hasCtxData: populatedBuckets.length > 0,
      ctxRetentionPct,
      compositeScore,
      stabScore,
      isBimodal: tps.n >= 6 && peaks >= 2,
      stability,
      displayN
    };
  }


  const priced = s => s.isPriced && Number.isFinite(s.costUSD) && s.costUSD >= 0;
  function mergePrice(a, b) {
    const source = priced(a) ? a : priced(b) ? b : a.costUSD != null ? a : b;
    return { costUSD: source.costUSD, isPriced: source.isPriced };
  }
  const sum = (list, fn) => list.reduce((n, s) => n + fn(s), 0);
  const average = list => list.length ? sum(list, n => n) / list.length : null;
  const ratio = (a,b) => b > 0 ? a / b : null;
  const sortedNumbers = list => list.filter(Number.isFinite).sort((a,b) => a-b);
  const median = list => list.length ? quantile(sortedNumbers(list), .5) : null;
  const detail = model => (model.samples || []).filter(s => !s.isAggregatedBucket);

  function computeEconomics(samples) {
    const list = Array.isArray(samples) ? samples : [];
    const weightOf = s => (Number(s?.bucketWeight) > 0 ? Number(s.bucketWeight) : 1);
    const paid = list.filter(s => priced(s) && s.outputTokens > 0);
    const reason = list.filter(s => s.hasThinking && s.responseTokens > 0);
    const prompt = list.filter(s => s.hasPrompt && (Number(s.cacheReadTokens) || 0) + (Number(s.inputTokens) || 0) > 0);
    const detailPrompt = prompt.filter(s => !s.isAggregatedBucket);
    const delayPool = detailPrompt.length ? detailPrompt : prompt;
    const delay = hit => median(delayPool.filter(s => ((Number(s.cacheReadTokens) || 0) > 0) === hit && s.ttftSec != null).map(pickTtft));
    const hit = delay(true), miss = delay(false);
    return {
      pricedN: paid.length,
      cost: ratio(1e6 * sum(paid, s => s.costUSD), sum(paid, s => s.outputTokens)),
      thinking: ratio(100 * sum(reason, s => s.thinkingTokens * weightOf(s)), sum(reason, s => s.responseTokens * weightOf(s))),
      cache: ratio(100 * sum(prompt, s => (Number(s.cacheReadTokens) || 0) * weightOf(s)), sum(prompt, s => ((Number(s.inputTokens) || 0) + (Number(s.cacheReadTokens) || 0)) * weightOf(s))),
      hit, miss, saved: hit != null && miss > 0 ? 100 * (1 - hit / miss) : null
    };
  }

  function groupAgentSessions(samples) {
    const groups = new Map();
    for (const s of samples) {
      if (!s.cascadeId || s.isAggregatedBucket) continue;
      const key = JSON.stringify([s.accountScopeKey, s.source, s.cascadeId]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    return Array.from(groups.values(), calls => ({
      steps: new Set(calls.map((s,i) => s.stepIndex ?? 'call-' + i)).size,
      durations: calls.map(s => s.durationSec).filter(Number.isFinite),
      tokens: sum(calls, s => s.inputTokens + s.cacheReadTokens + s.cacheCreationTokens + s.outputTokens),
      cost: calls.every(priced) ? sum(calls, s => s.costUSD) : null
    }));
  }

  function agentStats(sessions, threshold) {
    const active = sessions.filter(s => s.steps >= threshold);
    const delays = active.flatMap(s => s.durations);
    const tail = safeStatObj(delays);
    return {
      n: active.length, steps: average(active.map(s => s.steps)), duration: average(delays),
      cost: average(active.map(s => s.cost).filter(Number.isFinite)), tokens: average(active.map(s => s.tokens)),
      p50: tail.n ? tail.p50 : null, p90: tail.n ? tail.p90 : null
    };
  }

  function duelValues(m, rule, mode = 'streaming') {
    return sortedNumbers(detail(m).map(s => {
      if (rule === 'cost') return priced(s) && s.outputTokens > 0 ? 1e6 * s.costUSD / s.outputTokens : null;
      if (rule === 'ttft') return pickTtft(s);
      if (rule === 'tps') return pickRate(s, mode);
      const speed = pickRate(s, 'streaming');
      return speed && pickTtft(s) != null ? s.ttftSec + (rule === 'short200' ? 200 : 1500) / speed : null;
    }));
  }

  function winRate(a, b, higher) {
    if (!a.length || !b.length) return null;
    let left = 0, right = 0, wins = 0;
    for (const x of a) {
      while (left < b.length && b[left] < x) left++;
      while (right < b.length && b[right] <= x) right++;
      wins += (left + right) / 2;
    }
    const p = wins / (a.length * b.length);
    return higher ? p : 1 - p;
  }

  function calcWinProb(a,b,mode,rule) {
    return winRate(duelValues(a,rule,mode), duelValues(b,rule,mode), rule === 'tps');
  }

  function solveCrossovers(rows, minL = 50, maxL = 4000) {
    const crosses = [];
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        const a = rows[i];
        const b = rows[j];
        if (!(a.tps > 0) || !(b.tps > 0)) continue;
        const denom = (1 / a.tps) - (1 / b.tps);
        if (Math.abs(denom) < 1e-12) continue;
        const L = (b.ttft - a.ttft) / denom;
        if (L > minL && L < maxL) {
          const tAbs = a.ttft + L / a.tps;
          const fasterAfter = a.tps > b.tps ? a : b;
          const slowerAfter = a.tps > b.tps ? b : a;
          crosses.push({ L: Math.round(L), tAbs, fasterAfter, slowerAfter });
        }
      }
    }
    return crosses;
  }

  function formatModelFullLabel(m, copy) {
    if (!m) return '';
    const tierTxt = formatTierLabel(m.tierKey || 'unknown', copy);
    const baseName = stripParens(m.groupDisplay || (m.variant ? `${m.family} ${m.variant}` : m.family));
    return [baseName, tierTxt].filter(Boolean).join(' · ');
  }

  function formatModelShortLabel(m, copy) {
    if (!m) return '';
    const baseName = stripParens(m.groupDisplay || (m.variant ? `${m.family} ${m.variant}` : m.family));
    const tierTxt = formatTierLabel(m.tierKey || 'unknown', copy);
    return [baseName, tierTxt].filter(Boolean).join(' · ');
  }

  function buildScorecardMarkdown(rows, ctx = {}) {
    const copy = getSpeedCompareCopy(ctx.lang);
    const rateLabel = ctx.rateMode === 'e2e' ? copy.rateE2e : copy.rateStream;
    const rangeTxt = ctx.effectiveStartDate && ctx.effectiveEndDate
      ? ` · ${copy.dateRangeLabel} ${ctx.effectiveStartDate} → ${ctx.effectiveEndDate}`
      : '';
    const headerLines = [
      `### ${copy.compareTitle} · ${rateLabel}${rangeTxt}`,
      `> ${copy.localOnlyBadge} · ${copy.heroAlgoNote} · ${copy.estTag}: ${copy.heroEstNote}`,
      '',
      `| ${copy.scColRank} | ${copy.scColModel} | ${copy.scColComposite} | ${copy.scColTps} | ${copy.scColTtft} | ${copy.scColItl} | ${copy.scColT500} ${copy.estTag} | ${copy.scColCtx} | ${copy.scColSamples} |`,
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'
    ];
    (Array.isArray(rows) ? rows : []).forEach((r, i) => {
      const tpsCell = r.st.tps.n > 0 ? r.st.tps.p50.toFixed(1) : copy.noDataDash;
      const ttftCell = r.st.ttft.n > 0 ? `${r.st.ttft.p50.toFixed(2)}${copy.unitSec}` : copy.noDataDash;
      const itlCell = r.st.tps.n > 0 ? `${r.st.itlMs.toFixed(1)}${copy.unitMs}` : copy.noDataDash;
      const t500Cell = r.st.total500.n > 0 ? `${r.st.total500.p50.toFixed(1)}${copy.unitSec}` : copy.noDataDash;
      const ctxCell = r.st.ctxRetentionPct !== null ? `${r.st.ctxRetentionPct}%` : copy.noDataDash;
      const sampleCell = `${r.st.totalCalls} / ${copy.heroSpeedN} ${r.st.speedN} / ${copy.heroTtftN} ${r.st.ttftN}`;
      headerLines.push(
        `| #${i + 1} | ${formatModelFullLabel(r.m, copy)} | ${r.st.compositeScore.toFixed(1)} | ${tpsCell} | ${ttftCell} | ${itlCell} | ${t500Cell} | ${ctxCell} | ${sampleCell} |`
      );
    });
    return headerLines.join('\n');
  }


  const SPEED_COMPARE_CSS = `
    .ag-spd-root {
      --spd-ease-out: cubic-bezier(0.23, 1, 0.32, 1);
      --spd-canvas: var(--ag-custom-panel-bg, var(--ag-host-chat-bg, var(--ag-host-theme-bg, var(--ag-host-bg, var(--background, #0D0E12)))));
      --spd-surface: var(--ag-panel-card, color-mix(in srgb, var(--spd-text) 2.5%, transparent));
      --spd-card: var(--ag-panel-card, color-mix(in srgb, var(--spd-text) 3.5%, transparent));
      --spd-inset: var(--ag-panel-inset, color-mix(in srgb, var(--spd-text) 4.5%, transparent));
      --spd-plot: var(--ag-panel-inset, color-mix(in srgb, var(--spd-text) 2%, transparent));
      --spd-border: var(--ag-host-border, rgba(255, 255, 255, 0.07));
      --spd-border-hover: color-mix(in srgb, var(--spd-text) 16%, transparent);
      --spd-border-strong: color-mix(in srgb, var(--spd-text) 24%, transparent);
      --spd-text: var(--ag-host-fg, #F2F3F7);
      --spd-text-sec: var(--ag-host-fg-secondary, #A1A4B0);
      --spd-text-muted: var(--ag-host-fg-muted, #767A87);
      --spd-tab-bg: var(--ag-panel-surface, color-mix(in srgb, var(--spd-text) 9.5%, transparent));
      --spd-tab-border: var(--ag-host-border, rgba(255, 255, 255, 0.13));
      --spd-tab-text: var(--ag-host-fg, #FAFAFC);
      --spd-tab-shadow: 0 1px 3px rgba(0, 0, 0, 0.32);
      --spd-card-shadow: none;
      --spd-grid: color-mix(in srgb, var(--spd-text) 5.5%, transparent);
      --spd-float-shadow: 0 14px 36px rgba(0, 0, 0, 0.62);
      --spd-row-hover: color-mix(in srgb, var(--spd-text) 4%, transparent);
      --spd-stripe-a: color-mix(in srgb, var(--spd-text) 14%, transparent);
      --spd-stripe-b: color-mix(in srgb, var(--spd-text) 4%, transparent);
      --spd-bar-track-bg: color-mix(in srgb, var(--spd-text) 6%, transparent);
      --spd-bar-track-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.18);
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 10px;
      container-type: inline-size;
      container-name: ag-spd-root;
      color: var(--spd-text);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 11.5px;
      line-height: 1.44;
      box-sizing: border-box;
    }
    .ag-spd-root.is-dragging {
      user-select: none !important;
      -webkit-user-select: none !important;
      touch-action: none !important;
    }
    .ag-spd-root.is-dragging .ag-spd-date-fill,
    .ag-spd-root.is-dragging .ag-spd-date-thumb {
      transition: none !important;
    }
    .ag-spd-root *, .ag-spd-root *::before, .ag-spd-root *::after { box-sizing: border-box; }
    .ag-spd-root button,
    .ag-spd-root [role="slider"],
    .ag-spd-root [role="button"],
    .ag-spd-root .ag-spd-bar-track,
    .ag-spd-root .ag-spd-chip,
    .ag-spd-root .ag-spd-date-track {
      -webkit-tap-highlight-color: transparent;
      user-select: none;
      -webkit-user-select: none;
    }
    .ag-spd-root button:focus,
    .ag-spd-root [role="slider"]:focus,
    .ag-spd-root .ag-spd-bar-track:focus,
    .ag-spd-root .ag-spd-select-trigger:focus {
      outline: none;
    }
    .ag-spd-root button:focus:not(:focus-visible),
    .ag-spd-root [role="slider"]:focus:not(:focus-visible),
    .ag-spd-root .ag-spd-bar-track:focus:not(:focus-visible),
    .ag-spd-root .ag-spd-select-trigger:focus:not(:focus-visible) {
      outline: none;
      box-shadow: none;
    }
    .ag-spd-root button:focus-visible,
    .ag-spd-root [role="slider"]:focus-visible,
    .ag-spd-root .ag-spd-bar-track:focus-visible {
      outline: 2px solid rgba(16, 185, 129, 0.72);
      outline-offset: -2px;
    }
    .ag-spd-root[data-theme="light"],
    [data-ag-page-theme="light"] .ag-spd-root {
      --spd-canvas: var(--ag-custom-panel-bg, var(--ag-host-chat-bg, var(--ag-host-theme-bg, var(--ag-host-bg, var(--background, #F2F4F8)))));
      --spd-surface: var(--ag-panel-card, #F6F7F9);
      --spd-card: var(--ag-panel-card, #FFFFFF);
      --spd-inset: var(--ag-panel-inset, rgba(15, 23, 42, 0.036));
      --spd-plot: var(--ag-panel-inset, #FAFBFC);
      --spd-border: var(--ag-host-border, rgba(15, 23, 42, 0.075));
      --spd-border-hover: color-mix(in srgb, var(--spd-text) 16%, transparent);
      --spd-border-strong: color-mix(in srgb, var(--spd-text) 28%, transparent);
      --spd-text: var(--ag-host-fg, #111318);
      --spd-text-sec: var(--ag-host-fg-secondary, #575D6B);
      --spd-text-muted: var(--ag-host-fg-muted, #7B8190);
      --spd-tab-bg: var(--ag-panel-elevated, #FFFFFF);
      --spd-tab-border: var(--ag-host-border, rgba(15, 23, 42, 0.1));
      --spd-tab-text: var(--ag-host-fg, #111318);
      --spd-tab-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
      --spd-card-shadow: 0 1px 2px rgba(15, 23, 42, 0.035);
      --spd-grid: color-mix(in srgb, var(--spd-text) 6%, transparent);
      --spd-float-shadow: 0 14px 36px rgba(15, 23, 42, 0.13);
      --spd-row-hover: color-mix(in srgb, var(--spd-text) 3%, transparent);
      --spd-stripe-a: color-mix(in srgb, var(--spd-text) 12%, transparent);
      --spd-stripe-b: color-mix(in srgb, var(--spd-text) 4%, transparent);
      --spd-bar-track-bg: color-mix(in srgb, var(--spd-text) 6.5%, transparent);
      --spd-bar-track-shadow: inset 0 1px 1px rgba(15, 23, 42, 0.05);
    }
    .ag-spd-mono {
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif);
      font-variant-numeric: tabular-nums;
    }
    .ag-spd-num {
      font-family: inherit;
      font-variant-numeric: tabular-nums;
    }
    .ag-spd-panel {
      background: var(--spd-surface);
      border: 1px solid var(--spd-border);
      border-radius: 12px;
      box-shadow: var(--spd-card-shadow);
    }
    .ag-spd-card {
      background: var(--spd-card);
      border: 1px solid var(--spd-border);
      border-radius: 10px;
      box-shadow: var(--spd-card-shadow);
    }
    .ag-spd-inset {
      background: var(--spd-inset);
      border: 1px solid var(--spd-border);
      border-radius: 8px;
    }
    .ag-spd-topbar {
      padding: 11px 15px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 12px;
    }
    .ag-spd-basis-bar {
      padding: 8px 15px;
      border-top: 1px solid var(--spd-border);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 10px;
      font-size: 11px;
      color: var(--spd-text-sec);
    }
    .ag-spd-basis-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 9px;
      border-radius: 999px;
      background: var(--spd-inset);
      border: 1px solid var(--spd-border);
      color: var(--spd-text-sec);
      font-size: 10.5px;
      white-space: nowrap;
    }
    .ag-spd-basis-pill strong { color: var(--spd-text); font-weight: 450; }
    .ag-spd-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .ag-spd-seg {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      box-sizing: border-box;
      overflow: hidden;
      background: var(--spd-inset);
      border: 1px solid var(--spd-border);
      border-radius: 8px;
      flex-wrap: nowrap;
      --ag-seg-inactive-fg: var(--spd-text-sec, rgba(228, 228, 235, 0.78));
      --ag-seg-inactive-fg-light: var(--spd-text-sec, rgba(24, 24, 27, 0.74));
      --ag-seg-active-fg: var(--spd-tab-text, #ffffff);
      --ag-seg-active-fg-light: var(--spd-tab-text, #111827);
    }
    .ag-spd-seg-indicator {
      position: absolute;
      top: 0;
      left: 0;
      width: 0;
      height: 0;
      box-sizing: border-box;
      border-radius: 6px;
      background: var(--spd-tab-bg, rgba(255, 255, 255, 0.14)) !important;
      border: 1px solid var(--spd-tab-border, rgba(255, 255, 255, 0.14)) !important;
      box-shadow: var(--spd-tab-shadow) !important;
      pointer-events: none;
      z-index: 1;
      opacity: 0;
      will-change: transform, width, height, opacity;
      transition: transform 200ms var(--spd-ease-out), width 200ms var(--spd-ease-out), height 200ms var(--spd-ease-out), opacity 160ms ease;
    }
    .ag-spd-seg > .ag-seg-hover-pill {
      position: absolute;
      top: 0;
      left: 0;
      width: 0;
      height: 0;
      box-sizing: border-box;
      border-radius: 6px;
      background: rgba(128, 134, 148, 0.12);
      pointer-events: none;
      z-index: 0;
      opacity: 0;
      transform: translate3d(0, 0, 0);
      will-change: transform, opacity;
      transition: transform 135ms cubic-bezier(0.22, 1, 0.36, 1), opacity 135ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ag-spd-seg-btn {
      position: relative !important;
      z-index: 2 !important;
      appearance: none !important;
      -webkit-appearance: none !important;
      box-sizing: border-box;
      border: 1px solid transparent !important;
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
      color: var(--spd-text-sec, rgba(228, 228, 235, 0.78)) !important;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 11.5px;
      font-weight: 400;
      cursor: pointer;
      white-space: nowrap;
      font-family: inherit;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: color 150ms ease, opacity 150ms ease;
    }
    .ag-spd-seg-btn:hover { color: var(--spd-text) !important; }
    .ag-spd-seg-btn.is-active {
      background: var(--spd-tab-bg, rgba(255, 255, 255, 0.14)) !important;
      background-color: var(--spd-tab-bg, rgba(255, 255, 255, 0.14)) !important;
      border-color: var(--spd-tab-border, rgba(255, 255, 255, 0.14)) !important;
      color: var(--spd-tab-text, #ffffff) !important;
      box-shadow: var(--spd-tab-shadow) !important;
      font-weight: 450;
    }
    .ag-spd-seg.has-indicator .ag-spd-seg-btn.is-active {
      background: transparent !important;
      background-color: transparent !important;
      border-color: transparent !important;
      box-shadow: none !important;
    }
    .ag-spd-btn {
      appearance: none !important;
      -webkit-appearance: none !important;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 10px;
      border-radius: 8px;
      border: 1px solid var(--spd-border) !important;
      background: var(--spd-inset) !important;
      background-color: var(--spd-inset) !important;
      color: var(--spd-text) !important;
      font-size: 11.5px;
      font-weight: 400;
      cursor: pointer;
      white-space: nowrap;
      font-family: inherit;
      transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, transform 140ms var(--spd-ease-out);
    }
    .ag-spd-btn:hover {
      border-color: var(--spd-border-hover) !important;
      background: var(--spd-row-hover) !important;
      background-color: var(--spd-row-hover) !important;
    }
    .ag-spd-btn:active {
      transform: scale(0.975);
    }
    .ag-spd-btn-accent {
      background: #10B981;
      color: #071A12;
      border-color: transparent;
      font-weight: 450;
    }
    .ag-spd-btn-accent:hover {
      background: #0EA572;
      border-color: transparent;
    }
    .ag-spd-input {
      padding: 5px 10px;
      border-radius: 8px;
      border: 1px solid var(--spd-border);
      background: var(--spd-inset);
      color: var(--spd-text);
      font-size: 11.5px;
      outline: none;
      font-family: inherit;
      transition: border-color 150ms ease, background-color 150ms ease;
    }
    .ag-spd-input:focus,
    .ag-spd-input:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--spd-border-hover);
    }
    .ag-spd-dock {
      padding: 10px 15px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ag-spd-dock-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .ag-spd-dock-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .ag-spd-chips {
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      gap: 6px;
      padding: 2px 4px 2px 0;
    }
    .ag-spd-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 9px;
      border-radius: 999px;
      background: var(--spd-inset);
      border: 1px solid var(--spd-border);
      font-size: 11px;
      color: var(--spd-text);
      flex-shrink: 0;
      white-space: nowrap;
      transition: background-color 150ms ease, border-color 150ms ease;
    }
    .ag-spd-chip:hover {
      border-color: var(--spd-border-hover);
      background: var(--spd-row-hover);
    }
    .ag-spd-chip.is-base {
      border-color: rgba(16, 185, 129, 0.36);
      background: rgba(16, 185, 129, 0.08);
      box-shadow: inset 2px 0 0 #10B981;
    }
    .ag-spd-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
      display: inline-block;
      box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 16%, transparent);
    }
    .ag-spd-chip-x {
      border: none;
      background: transparent;
      color: var(--spd-text-muted);
      cursor: pointer;
      font-size: 11px;
      padding: 0 2px;
      line-height: 1;
      transition: color 140ms ease;
    }
    .ag-spd-chip-x:hover { color: var(--spd-text); }
    .ag-spd-tooltip {
      position: fixed;
      left: 0;
      top: 0;
      pointer-events: none;
      z-index: 80;
      background: var(--spd-canvas);
      border: 1px solid var(--spd-border-hover);
      border-radius: 10px;
      padding: 8px 11px;
      font-size: 11.5px;
      color: var(--spd-text);
      box-shadow: var(--spd-float-shadow);
      max-width: 300px;
      display: none;
      will-change: transform;
    }
    .ag-spd-tooltip.is-open { display: block; }
    .ag-spd-toast {
      position: fixed;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      background: var(--spd-canvas);
      border: 1px solid rgba(16, 185, 129, 0.55);
      color: var(--spd-text);
      padding: 7px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 400;
      box-shadow: var(--spd-float-shadow);
      z-index: 85;
      pointer-events: none;
      display: none;
    }
    .ag-spd-toast.is-open { display: block; }
    .ag-spd-hstrip {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
      overflow-y: hidden;
      flex-wrap: nowrap;
      padding-bottom: 5px;
      box-sizing: border-box;
      touch-action: pan-x pan-y;
      cursor: grab;
      min-width: 0;
      max-width: 100%;
    }
    .ag-spd-hstrip[data-native-scrollbar="true"]::-webkit-scrollbar {
      display: block !important;
      width: 4px !important;
      height: 4px !important;
    }
    .ag-spd-hstrip[data-native-scrollbar="true"]::-webkit-scrollbar-button {
      display: none !important;
      width: 0 !important;
      height: 0 !important;
    }
    .ag-spd-hstrip[data-native-scrollbar="true"]::-webkit-scrollbar-track,
    .ag-spd-hstrip[data-native-scrollbar="true"]::-webkit-scrollbar-corner {
      background: transparent !important;
    }
    .ag-spd-hstrip[data-native-scrollbar="true"]::-webkit-scrollbar-thumb {
      background: var(--ag-scrollbar-thumb, rgba(255, 255, 255, 0.30)) !important;
      border-radius: 999px !important;
    }
    .ag-spd-hstrip[data-native-scrollbar="true"]::-webkit-scrollbar-thumb:hover {
      background: var(--ag-scrollbar-hover, rgba(255, 255, 255, 0.50)) !important;
    }
    .ag-spd-root[data-theme="light"] .ag-spd-hstrip[data-native-scrollbar="true"]::-webkit-scrollbar-thumb {
      background: rgba(15, 23, 42, 0.28) !important;
    }
    .ag-spd-root[data-theme="light"] .ag-spd-hstrip[data-native-scrollbar="true"]::-webkit-scrollbar-thumb:hover {
      background: rgba(15, 23, 42, 0.48) !important;
    }
    .ag-spd-hstrip.is-panning { cursor: grabbing; user-select: none; }
    .ag-spd-root .ag-spd-seg.ag-spd-hstrip { flex-wrap: nowrap; padding-bottom: 5px; }
    .ag-spd-root .ag-ph-select-trigger,
    .ag-spd-select-trigger {
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      height: 28px;
      min-width: 120px;
      max-width: 248px;
      padding: 0 9px 0 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(255, 255, 255, 0.12));
      background: var(--secondary, rgba(255, 255, 255, 0.045));
      color: var(--foreground, #ececef);
      font-family: inherit;
      font-size: 12px;
      font-weight: 450;
      line-height: 1;
      cursor: pointer;
      outline: none;
      box-sizing: border-box;
      flex-shrink: 0;
      transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease, color 140ms ease;
    }
    .ag-spd-root .ag-ph-select-trigger:hover,
    .ag-spd-select-trigger:hover {
      background: color-mix(in srgb, var(--foreground, #ffffff) 9%, transparent);
      border-color: color-mix(in srgb, var(--foreground, #ffffff) 22%, transparent);
    }
    .ag-spd-root .ag-ph-select-trigger:focus-visible,
    .ag-spd-root .ag-ph-select-trigger[aria-expanded="true"],
    .ag-spd-select-trigger:focus-visible,
    .ag-spd-select-trigger[aria-expanded="true"] {
      outline: none;
      border-color: color-mix(in srgb, var(--foreground, #ffffff) 30%, transparent);
      background: color-mix(in srgb, var(--foreground, #ffffff) 10%, transparent);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--foreground, #ffffff) 10%, transparent);
    }
    .ag-spd-root[data-theme="light"] .ag-ph-select-trigger,
    [data-ag-page-theme="light"] .ag-spd-root .ag-ph-select-trigger {
      background: rgba(255, 255, 255, 0.86);
      border-color: rgba(15, 23, 42, 0.12);
      color: #111318;
    }
    .ag-spd-root[data-theme="light"] .ag-ph-select-trigger:hover,
    [data-ag-page-theme="light"] .ag-spd-root .ag-ph-select-trigger:hover {
      background: #ffffff;
      border-color: rgba(15, 23, 42, 0.22);
    }
    .ag-spd-root[data-theme="light"] .ag-ph-select-trigger:focus-visible,
    .ag-spd-root[data-theme="light"] .ag-ph-select-trigger[aria-expanded="true"],
    [data-ag-page-theme="light"] .ag-spd-root .ag-ph-select-trigger:focus-visible,
    [data-ag-page-theme="light"] .ag-spd-root .ag-ph-select-trigger[aria-expanded="true"] {
      outline: none;
      background: #ffffff;
      border-color: rgba(15, 23, 42, 0.30);
      box-shadow: 0 0 0 2px rgba(15, 23, 42, 0.08);
    }
    .ag-spd-root .ag-ph-select-label {
      min-width: 0;
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      text-align: left;
    }
    .ag-spd-root .ag-ph-select-caret {
      width: 13px;
      height: 13px;
      flex: 0 0 13px;
      color: var(--muted-foreground, #9a9aa6);
      transition: transform 180ms var(--spd-ease-out), color 140ms ease;
    }
    .ag-spd-root .ag-ph-select-trigger[aria-expanded="true"] .ag-ph-select-caret {
      transform: rotate(180deg);
      color: var(--foreground, #ececef);
    }
    .ag-spd-root[data-theme="light"] .ag-ph-select-trigger[aria-expanded="true"] .ag-ph-select-caret,
    [data-ag-page-theme="light"] .ag-spd-root .ag-ph-select-trigger[aria-expanded="true"] .ag-ph-select-caret {
      color: #111318;
    }
    .ag-spd-floating-menu {
      position: fixed;
      z-index: 2147483615;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      min-width: 168px;
      max-width: min(460px, calc(100vw - 16px));
      max-height: min(360px, calc(100vh - 24px));
      overflow-y: auto;
      overflow-x: hidden;
      padding: 4px;
      box-sizing: border-box;
      border-radius: 10px;
      border: 1px solid var(--ag-host-control-border, var(--ag-host-border, rgba(255, 255, 255, 0.18)));
      background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, var(--ag-host-surface-elevated, var(--ag-host-card, #18181c))));
      color: var(--ag-host-fg, #f4f4f6);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 12px;
      animation: agSpdMenuPopIn 140ms cubic-bezier(0.23, 1, 0.32, 1) both;
    }
    .ag-spd-floating-menu[data-theme="light"] {
      border-color: var(--ag-host-control-border, var(--ag-host-border, rgba(15, 23, 42, 0.18)));
      background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, var(--ag-host-surface-elevated, var(--ag-host-card, #ffffff))));
      color: var(--ag-host-fg, #111318);
      box-shadow: 0 12px 30px rgba(15, 23, 42, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.9);
    }
    @keyframes agSpdMenuPopIn {
      0% { opacity: 0; transform: translate3d(0, -4px, 0); }
      100% { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    .ag-spd-floating-menu .ag-ts-list {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow: hidden;
    }
    .ag-spd-floating-menu .ag-ts-pill {
      position: absolute;
      left: 0;
      right: 0;
      top: 0;
      border-radius: 7px;
      background: var(--ag-panel-row-bg, rgba(255, 255, 255, 0.11));
      pointer-events: none;
      opacity: 0;
      will-change: transform;
      transition: transform 130ms cubic-bezier(0.23, 1, 0.32, 1), opacity 110ms ease;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-pill {
      background: var(--ag-panel-row-bg, rgba(15, 23, 42, 0.075));
    }
    .ag-spd-floating-menu .ag-ts-opt {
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
      color: var(--ag-host-fg-secondary, rgba(244, 244, 246, 0.84));
      font: inherit;
      font-weight: 450;
      text-align: left;
      cursor: pointer;
      outline: none;
      transition: color 120ms ease;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-opt {
      color: var(--ag-host-fg-secondary, rgba(17, 19, 24, 0.82));
    }
    .ag-spd-floating-menu .ag-ts-opt.is-highlighted,
    .ag-spd-floating-menu .ag-ts-opt:hover {
      color: var(--ag-host-fg, #ffffff);
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-opt.is-highlighted,
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-opt:hover {
      color: var(--ag-host-fg, #09090b);
    }
    .ag-spd-floating-menu .ag-ts-opt[aria-selected="true"] {
      color: var(--ag-host-fg, #ffffff);
      font-weight: 450;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-opt[aria-selected="true"] {
      color: var(--ag-host-fg, #09090b);
      font-weight: 450;
    }
    .ag-spd-floating-menu .ag-ts-opt-text {
      min-width: 0;
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ag-spd-floating-menu .ag-ts-check {
      width: 14px;
      height: 14px;
      flex: 0 0 14px;
      opacity: 0;
      color: var(--ag-host-accent-text, #10B981);
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-check {
      color: var(--ag-host-accent-text, #047857);
    }
    .ag-spd-floating-menu .ag-ts-opt[aria-selected="true"] .ag-ts-check {
      opacity: 1;
    }
    .ag-spd-floating-menu .ag-ts-group-hd {
      padding: 5px 9px 2px;
      font-size: 10.5px;
      font-weight: 450;
      color: var(--ag-host-fg-muted, rgba(244, 244, 246, 0.68));
      user-select: none;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-group-hd {
      color: var(--ag-host-fg-muted, #525866);
    }
    .ag-spd-picker-popover {
      width: min(520px, calc(100vw - 16px));
      max-width: min(520px, calc(100vw - 16px));
      max-height: min(440px, calc(100vh - 24px));
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ag-spd-picker-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .ag-spd-picker-head-hint {
      font-size: 11px;
      color: var(--ag-host-fg-secondary, #a1a4b0);
    }
    .ag-spd-picker-empty {
      padding: 18px 8px;
      text-align: center;
      color: var(--ag-host-fg-secondary, #a1a4b0);
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-head-hint,
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-empty {
      color: var(--ag-host-fg-secondary, #525866);
    }
    .ag-spd-picker-search {
      width: 100%;
      height: 28px;
      padding: 0 9px;
      border-radius: 8px;
      border: 1px solid var(--ag-host-control-border, rgba(255, 255, 255, 0.18));
      background: var(--ag-panel-surface, rgba(255, 255, 255, 0.06));
      color: var(--ag-host-fg, inherit);
      font: inherit;
      font-size: 12px;
      outline: none;
      box-sizing: border-box;
      transition: border-color 140ms ease, box-shadow 140ms ease;
    }
    .ag-spd-picker-search::placeholder {
      color: var(--ag-host-placeholder, var(--ag-host-fg-muted, #9ca3af));
      opacity: 1;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-search {
      border-color: var(--ag-host-control-border, rgba(15, 23, 42, 0.22));
      background: var(--ag-panel-surface, rgba(15, 23, 42, 0.04));
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-search::placeholder {
      color: var(--ag-host-placeholder, var(--ag-host-fg-muted, #575d6b));
      opacity: 1;
    }
    .ag-spd-floating-menu .ag-spd-picker-search:focus,
    .ag-spd-floating-menu .ag-spd-picker-search:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--ag-host-fg, rgba(255, 255, 255, 0.56));
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-search:focus,
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-search:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--ag-host-fg, #18181b);
    }
    .ag-spd-picker-groups {
      display: flex;
      flex-direction: column;
      gap: 6px;
      overflow-y: auto;
      max-height: 310px;
      padding-right: 2px;
    }
    .ag-spd-picker-row {
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 7px 8px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--ag-host-control-border, rgba(255, 255, 255, 0.16)) 55%, transparent);
      background: var(--ag-panel-row-bg, rgba(255, 255, 255, 0.03));
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-row {
      border-color: color-mix(in srgb, var(--ag-host-control-border, rgba(15, 23, 42, 0.16)) 55%, transparent);
      background: var(--ag-panel-row-bg, rgba(15, 23, 42, 0.025));
    }
    .ag-spd-picker-row-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ag-spd-picker-model-name {
      font-weight: 450;
      font-size: 12px;
      color: var(--ag-host-fg, inherit);
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ag-spd-picker-group-acts {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .ag-spd-picker-mini-btn {
      border: 1px solid var(--ag-host-control-border, rgba(255, 255, 255, 0.18));
      background: transparent;
      color: var(--ag-host-fg-secondary, #a1a4b0);
      border-radius: 6px;
      padding: 2px 6px;
      font-size: 10.5px;
      cursor: pointer;
      font-family: inherit;
      transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
    }
    .ag-spd-picker-mini-btn:hover {
      color: var(--ag-host-fg, #f4f4f6);
      background: var(--ag-panel-surface, rgba(255, 255, 255, 0.08));
    }
    .ag-spd-floating-menu button.ag-spd-picker-mini-btn:focus-visible {
      outline: 2px solid var(--ag-host-accent-border, var(--ag-host-control-border, currentColor));
      outline-offset: 1px;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-mini-btn {
      border-color: var(--ag-host-control-border, rgba(15, 23, 42, 0.22));
      color: var(--ag-host-fg-secondary, #3f4654);
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-mini-btn:hover {
      color: var(--ag-host-fg, #111318);
      background: var(--ag-panel-surface, rgba(15, 23, 42, 0.06));
    }
    .ag-spd-floating-menu[data-theme="light"] button.ag-spd-picker-mini-btn:focus-visible {
      outline: 2px solid var(--ag-host-accent-border, var(--ag-host-control-border, #2563eb));
      outline-offset: 1px;
    }
    .ag-spd-picker-tiers {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 5px;
    }
    .ag-spd-tier-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 26px;
      padding: 3px 8px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--ag-host-control-border, rgba(255, 255, 255, 0.22)) 68%, transparent);
      background: transparent;
      color: var(--ag-host-fg, inherit);
      font-family: inherit;
      font-size: 11.5px;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .ag-spd-floating-menu button.ag-spd-tier-pill:focus-visible {
      outline: 2px solid var(--ag-host-accent-border, var(--ag-host-control-border, currentColor));
      outline-offset: 1px;
    }
    .ag-spd-floating-menu[data-theme="light"] button.ag-spd-tier-pill:focus-visible {
      outline: 2px solid var(--ag-host-accent-border, var(--ag-host-control-border, #2563eb));
      outline-offset: 1px;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-tier-pill {
      border-color: color-mix(in srgb, var(--ag-host-control-border, rgba(15, 23, 42, 0.22)) 72%, transparent);
      background: transparent;
    }
    .ag-spd-floating-menu .ag-spd-tier-pill[aria-pressed="true"] {
      border-color: var(--ag-host-accent-border, rgba(16, 185, 129, 0.65));
      background: var(--ag-host-accent-soft-bg, rgba(16, 185, 129, 0.16));
      color: var(--ag-host-accent-on-soft, inherit);
      font-weight: 450;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-tier-pill[aria-pressed="true"] {
      border-color: var(--ag-host-accent-border, #059669);
      background: var(--ag-host-accent-soft-bg, rgba(5, 150, 105, 0.12));
      color: var(--ag-host-accent-on-soft, #065f46);
      font-weight: 450;
    }
    .ag-spd-tier-pill.is-zero {
      border-style: dashed;
      background: transparent;
      color: var(--ag-host-fg-muted, var(--ag-host-fg-secondary, #9ca3af));
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-tier-pill.is-zero {
      color: var(--ag-host-fg-muted, var(--ag-host-fg-secondary, #525866));
    }
    .ag-spd-floating-menu .ag-spd-tier-pill.is-zero[aria-pressed="true"] {
      color: var(--ag-host-accent-on-soft, inherit);
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-tier-pill.is-zero[aria-pressed="true"] {
      color: var(--ag-host-accent-on-soft, #065f46);
    }
    .ag-spd-tier-count {
      font-size: 10px;
      color: var(--ag-host-fg-secondary, #a1a4b0);
      font-variant-numeric: tabular-nums;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-tier-count {
      color: var(--ag-host-fg-secondary, #525866);
    }
    .ag-spd-floating-menu .ag-spd-tier-pill[aria-pressed="true"] .ag-spd-tier-count,
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-tier-pill[aria-pressed="true"] .ag-spd-tier-count {
      color: var(--ag-host-accent-on-soft, inherit);
    }
    .ag-spd-date-panel {
      padding: 11px 15px 10px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .ag-spd-date-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ag-spd-date-custom {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .ag-spd-date-input {
      height: 27px;
      padding: 0 8px;
      border-radius: 8px;
      border: 1px solid var(--spd-border);
      background: var(--spd-inset);
      color: var(--spd-text);
      color-scheme: dark;
      font-size: 11px;
      font-family: "JetBrains Mono", "Cascadia Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
      font-variant-numeric: tabular-nums;
      outline: none;
      transition: border-color 150ms ease;
    }
    .ag-spd-root[data-theme="light"] .ag-spd-date-input,
    [data-ag-page-theme="light"] .ag-spd-root .ag-spd-date-input {
      color-scheme: light;
    }
    .ag-spd-date-input:focus,
    .ag-spd-date-input:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--spd-border-hover);
    }
    .ag-spd-date-slider-wrap {
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 2px 6px 0;
    }
    .ag-spd-date-track {
      position: relative;
      height: 26px;
      display: flex;
      align-items: center;
      cursor: pointer;
      touch-action: none;
      user-select: none;
    }
    .ag-spd-date-rail {
      position: relative;
      width: 100%;
      height: 7px;
      border-radius: 999px;
      background: var(--spd-bar-track-bg);
      box-shadow: var(--spd-bar-track-shadow);
      overflow: visible;
    }
    .ag-spd-date-fill {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, rgba(16, 185, 129, 0.62), rgba(52, 211, 153, 0.94));
      cursor: pointer;
      transform-origin: 0 50%;
      will-change: transform;
      transition: transform 150ms var(--spd-ease-out), width 150ms var(--spd-ease-out);
    }
    .ag-spd-root.is-panning-range .ag-spd-date-fill { cursor: grabbing; }
    .ag-spd-date-thumb {
      position: absolute;
      left: 0;
      top: 50%;
      width: 16px;
      height: 16px;
      margin-top: -8px;
      border-radius: 50%;
      background: #FFFFFF;
      border: 2.5px solid #10B981;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.34);
      cursor: ew-resize;
      outline: none;
      touch-action: none;
      z-index: 2;
      will-change: transform;
      transition: transform 150ms var(--spd-ease-out), box-shadow 150ms ease;
    }
    .ag-spd-date-thumb:hover,
    .ag-spd-date-thumb.is-active-thumb {
      box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.22), 0 2px 6px rgba(0, 0, 0, 0.32);
    }
    .ag-spd-date-thumb:focus-visible {
      outline: 2px solid rgba(16, 185, 129, 0.85);
      outline-offset: 1px;
      box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.22), 0 2px 6px rgba(0, 0, 0, 0.32);
    }
    .ag-spd-date-axis {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5px;
      color: var(--spd-text-muted);
    }
    .ag-spd-bar-track {
      position: relative;
      height: 9px;
      border-radius: 999px;
      background: var(--spd-bar-track-bg);
      border: none;
      box-shadow: var(--spd-bar-track-shadow);
      overflow: hidden;
      cursor: crosshair;
      touch-action: pan-y;
      outline: none;
    }
    .ag-spd-bar-track:hover {
      box-shadow: inset 0 0 0 1px var(--spd-border-hover), var(--spd-bar-track-shadow);
    }
    .ag-spd-bar-track:focus-visible {
      outline: 2px solid rgba(16, 185, 129, 0.65);
      outline-offset: -1px;
    }
    .ag-spd-bar-grid {
      position: absolute;
      inset: 0;
      pointer-events: none;
      background: linear-gradient(90deg, transparent calc(25% - 0.5px), var(--spd-grid) 25%, transparent calc(25% + 0.5px), transparent calc(50% - 0.5px), var(--spd-grid) 50%, transparent calc(50% + 0.5px), transparent calc(75% - 0.5px), var(--spd-grid) 75%, transparent calc(75% + 0.5px));
    }
    .ag-spd-bar-fill {
      position: relative;
      width: 100%;
      height: 100%;
      border-radius: 999px;
      opacity: 0.94;
      clip-path: inset(0 calc(100% - var(--fill-pct, 0%)) 0 0 round 999px);
      will-change: clip-path, transform, opacity;
      transition: clip-path 220ms var(--spd-ease-out), transform 220ms var(--spd-ease-out), opacity 180ms ease;
    }
    .ag-spd-bar-cursor {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 1.5px;
      background: var(--spd-text);
      opacity: 0;
      pointer-events: none;
      z-index: 2;
      will-change: transform, opacity;
      transition: opacity 120ms ease;
    }
    .ag-spd-bar-track.is-inspecting .ag-spd-bar-cursor { opacity: 0.85; }
    .ag-spd-chip.is-zero {
      border-style: dashed;
      color: var(--spd-text-sec);
    }

    .ag-spd-root { --accent:#35d5aa; font-variant-numeric:tabular-nums; font-size:13px }
    .ag-spd-root[data-theme="light"] { --accent:#04765d }
    .ag-spd-root button, .ag-spd-root input { font-family:inherit; font-variant-numeric:inherit }
    .ag-spd-root .ag-spd-seg { flex-wrap:wrap; max-width:100% }
    .ag-spd-root .ag-spd-seg-btn { font-size:12px; min-height:30px }
    .ag-spd-root .ag-spd-btn { font-size:12px }
    .ag-spd-root button:disabled { opacity:.5; cursor:default }
    .ag-spd-root .ag-spd-chip { flex-shrink:0 }
    .ag-spd-root .ag-spd-dock-actions { min-width:0; max-width:100% }
    .ag-spd-root .ag-spd-input { width:min(220px,100%) }
    .ag-spd-root .ag-spd-chip.is-base, .ag-spd-root .is-match { color:var(--accent); border-color:var(--accent) }
    .ag-spd-stage { padding:16px; min-width:0 }
    .ag-spd-stage .ag-spd-nav { width:100%; gap:4px; padding:4px; border-radius:12px; --ag-seg-active-fg:var(--accent); --ag-seg-active-fg-light:var(--accent) }
    .ag-spd-nav .ag-spd-seg-btn { justify-content:center; flex:1 0 auto; font-size:13px; min-height:38px; font-weight:450 }
    .ag-spd-nav .ag-spd-seg-indicator { background:rgba(16,185,129,.14) !important; border-color:rgba(16,185,129,.35) !important; border-radius:8px }
    .ag-spd-nav .ag-spd-seg-btn.is-active { color:var(--accent) !important }
    .ag-spd-stage .ag-spd-topbar { padding:16px 0 12px }
    .ag-spd-stage .ag-spd-basis-bar { padding:9px 0; border-bottom:1px solid var(--spd-border); margin-bottom:14px }
    .ag-spd-workspace { min-width:0 }
    .ag-spd-stack { display:grid; grid-template-columns:minmax(0,1fr); align-content:start; gap:12px; min-width:0 }
    .ag-spd-inline, .ag-spd-toolbar-left { display:flex; flex-wrap:wrap; gap:10px; align-items:center; min-width:0 }
    .ag-spd-note { color:var(--spd-text-sec); font-size:12px; line-height:1.7 }
    .ag-spd-split { display:grid; gap:22px; grid-template-columns:minmax(0,1fr) minmax(300px,26%); align-items:start }
    .ag-spd-half { grid-template-columns:minmax(0,1fr) minmax(0,1fr) }
    .ag-spd-kpis { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px }
    .ag-spd-kpis > div { padding:14px 16px; color:var(--spd-text-sec); overflow-wrap:anywhere }
    .ag-spd-kpis strong { display:block; font-size:clamp(17px,1.5cqw,26px); line-height:1.6; font-weight:500; color:var(--spd-text); letter-spacing:-.025em }
    .ag-spd-line { display:grid; grid-template-columns:minmax(180px,1.35fr) repeat(var(--cols,4),minmax(0,1fr)); align-items:center; gap:20px; padding:14px 12px; border-bottom:1px solid var(--spd-border); overflow-wrap:anywhere }
    .ag-spd-line:hover { background:var(--spd-row-hover) }
    .ag-spd-line b { font-weight:450 }
    .ag-spd-line small { color:var(--spd-text-sec); display:block; font-size:11.5px; margin-bottom:5px }
    .ag-spd-line strong { float:right; font-size:13px; color:var(--spd-text) }
    .ag-spd-name { display:flex; align-items:center; gap:8px; font-weight:450; font-size:13px; overflow-wrap:anywhere }
    .ag-spd-name i { background:var(--c); width:9px; height:9px; border-radius:50%; flex:none; box-shadow:0 0 0 3px color-mix(in srgb,var(--c) 12%,transparent) }
    .ag-spd-name em { font-style:normal; font-weight:400; color:var(--spd-text-sec); min-width:24px }
    .ag-spd-root .ag-spd-legend { display:flex; flex-wrap:wrap; gap:8px; padding:12px 0 0 }
    .ag-spd-root .ag-spd-legend button { padding:7px 10px; border-radius:20px; font-size:12px; white-space:normal; height:auto }
    .ag-spd-root [data-series] { transition:opacity 140ms ease,filter 140ms ease,transform 140ms ease }
    .ag-spd-root [data-series].is-muted { opacity:.22 }
    .ag-spd-root [data-series].is-lit { border-color:var(--c); filter:drop-shadow(0 0 4px color-mix(in srgb,var(--c) 40%,transparent)) }
    .ag-spd-chart circle { transform-origin:center; transform-box:fill-box; transition:transform 140ms ease }
    .ag-spd-chart .is-lit circle { transform:scale(1.25) }
    .ag-spd-chart .is-lit path { stroke-width:3.5px }
    .ag-spd-chart { display:block; width:100%; overflow:visible; color:var(--spd-text-sec) }
    .ag-spd-chart text { font-size: 11.5px; font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif); fill:currentColor; pointer-events:none }
    .ag-spd-chart [data-series] { cursor:pointer }
    .ag-spd-range {
      -webkit-appearance:none;
      appearance:none;
      flex:1;
      min-width:120px;
      height:8px;
      border-radius:9px;
      margin:12px 6px;
      outline:none;
      cursor:pointer;
      touch-action:none;
      --ag-range-accent:#10b981;
      --ag-range-track-bg:var(--spd-border-hover);
      background:linear-gradient(to right,#10b981 var(--ag-range-pct,var(--pct,0%)),var(--spd-border-hover) var(--ag-range-pct,var(--pct,0%)));
    }
    .ag-spd-range::-webkit-slider-thumb {
      -webkit-appearance:none;
      appearance:none;
      width:18px;
      height:18px;
      background:#ffffff;
      border-radius:50%;
      border:3px solid #10b981;
      box-shadow:0 1px 6px rgba(0,0,0,0.22);
      cursor:ew-resize;
      will-change:transform,box-shadow;
      transform:scale(1);
      transition:transform 150ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 150ms ease;
    }
    .ag-spd-range:not(:disabled):hover::-webkit-slider-thumb,
    .ag-spd-range:not(:disabled):focus-visible::-webkit-slider-thumb {
      transform:scale(1.18);
      box-shadow:0 0 0 4px rgba(16,185,129,0.26), 0 2px 6px rgba(0,0,0,0.32);
    }
    .ag-spd-range:not(:disabled):active::-webkit-slider-thumb {
      transform:scale(1.08);
      box-shadow:0 0 0 5px rgba(16,185,129,0.34), 0 1px 4px rgba(0,0,0,0.35);
    }
    .ag-spd-stage output { font-weight:500; min-width:84px; color:var(--accent); font-size:16px; text-align:right }
    .ag-spd-stage .ag-spd-bar-fill { background:var(--c); clip-path:inset(0 var(--right,0%) 0 var(--left,0%) round 9px) }
    .ag-spd-stage .ag-spd-mini { padding:10px 2px; border-bottom:1px solid var(--spd-border); overflow-wrap:anywhere }
    .ag-spd-mini .ag-spd-name { flex:1 }
    .ag-spd-mini .ag-spd-bar-track { margin-top:8px; cursor:default }
    .ag-spd-mini [data-progress] { transition:none }
    .ag-spd-mini.is-waiting .ag-spd-name i { animation:agSpdPulse .8s ease infinite alternate }
    .ag-spd-matrix { display:grid; gap:4px; align-items:center; min-width:0 }
    .ag-spd-matrix .ag-spd-btn { justify-content:center; width:100%; padding:0; min-width:0; height:36px; font-size:11.5px; border:1px solid transparent }
    .ag-spd-matrix .is-picked { outline:2px solid var(--spd-text); outline-offset:-2px; box-shadow:0 0 0 1px var(--spd-border-strong) }
    .ag-msc-arena-bar {
      display:flex;
      flex-wrap:wrap;
      align-items:center;
      justify-content:space-between;
      gap:8px 12px;
      padding:9px 11px;
      border-radius:10px;
      background:var(--spd-inset);
      border:1px solid var(--spd-border);
    }
    .ag-msc-arena-pills {
      display:flex;
      flex-wrap:wrap;
      align-items:center;
      gap:6px;
      flex:1 1 320px;
      min-width:0;
    }
    .ag-msc-pill {
      display:inline-flex;
      align-items:center;
      gap:6px;
      min-height:28px;
      padding:4px 10px;
      border-radius:999px;
      border:1px solid var(--spd-border);
      background:transparent;
      color:var(--spd-text-sec);
      font-size:11.5px;
      font-weight:400;
      cursor:pointer;
      white-space:nowrap;
      transition:background-color 140ms ease, border-color 140ms ease, color 140ms ease;
    }
    .ag-msc-pill:hover {
      border-color:var(--spd-border-hover);
      color:var(--spd-text);
      background:var(--spd-row-hover);
    }
    .ag-msc-pill.is-selected {
      background:rgba(255, 255, 255, 0.11);
      border-color:rgba(255, 255, 255, 0.34);
      color:#F5F6F8;
      font-weight:500;
    }
    .ag-spd-root[data-theme="light"] .ag-msc-pill.is-selected,
    [data-ag-page-theme="light"] .ag-spd-root .ag-msc-pill.is-selected {
      background:#17191E;
      border-color:#17191E;
      color:#FAFAFC;
    }
    .ag-msc-pill-dot {
      width:7px;
      height:7px;
      border-radius:50%;
      flex:none;
      background:var(--c);
      box-shadow:0 0 0 2px color-mix(in srgb, var(--c) 24%, transparent);
    }
    .ag-msc-pill-check {
      font-size:10.5px;
      opacity:0.85;
      line-height:1;
    }
    .ag-msc-quick-group {
      display:inline-flex;
      align-items:center;
      gap:5px;
      flex-wrap:wrap;
      flex-shrink:0;
    }
    .ag-msc-quick-btn {
      display:inline-flex;
      align-items:center;
      gap:4px;
      height:26px;
      padding:0 9px;
      border-radius:999px;
      border:1px solid var(--spd-border);
      background:var(--spd-card);
      color:var(--spd-text-sec);
      font-size:11px;
      font-weight:450;
      cursor:pointer;
      white-space:nowrap;
      transition:background-color 130ms ease, border-color 130ms ease, color 130ms ease;
    }
    .ag-msc-quick-btn:hover {
      border-color:var(--spd-border-strong);
      color:var(--spd-text);
      background:var(--spd-row-hover);
    }
    .ag-msc-quick-btn.is-active {
      background:rgba(255, 255, 255, 0.12);
      border-color:rgba(255, 255, 255, 0.32);
      color:#F5F6F8;
    }
    .ag-spd-root[data-theme="light"] .ag-msc-quick-btn.is-active,
    [data-ag-page-theme="light"] .ag-spd-root .ag-msc-quick-btn.is-active {
      background:#17191E;
      border-color:#17191E;
      color:#FAFAFC;
    }
    .ag-msc-count-badge {
      font-size:11px;
      color:var(--spd-text-sec);
      padding:2px 8px;
      border-radius:999px;
      border:1px solid var(--spd-border);
      background:var(--spd-card);
      white-space:nowrap;
    }
    .ag-msc-focus-banner {
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:8px;
      flex-wrap:wrap;
      padding:7px 11px;
      border-radius:8px;
      border:1px solid var(--spd-border-strong);
      background:var(--spd-inset);
      font-size:11.5px;
      color:var(--spd-text);
    }
    .ag-msc-standings {
      display:flex;
      flex-direction:column;
      gap:6px;
      margin-bottom:10px;
    }
    .ag-msc-standing-head {
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:8px;
      font-size:12px;
      font-weight:500;
      color:var(--spd-text);
    }
    .ag-msc-standing-row {
      display:flex;
      flex-direction:column;
      gap:5px;
      padding:8px 10px;
      border-radius:9px;
      border:1px solid var(--spd-border);
      background:var(--spd-card);
      cursor:pointer;
      transition:border-color 140ms ease, background-color 140ms ease, opacity 140ms ease;
    }
    .ag-msc-standing-row:hover {
      border-color:var(--spd-border-hover);
      background:var(--spd-row-hover);
    }
    .ag-msc-standing-row.is-lit {
      border-color:var(--c);
    }
    .ag-msc-standing-top {
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:8px;
    }
    .ag-msc-standing-pct {
      font-size:13px;
      font-weight:550;
      color:var(--spd-text);
      white-space:nowrap;
    }
    .ag-msc-standing-meta {
      display:flex;
      flex-wrap:wrap;
      align-items:center;
      gap:6px 10px;
      font-size:11px;
      color:var(--spd-text-sec);
    }
    .ag-msc-ratio-tag {
      display:inline-flex;
      align-items:center;
      padding:1px 7px;
      border-radius:999px;
      font-size:10.5px;
      font-weight:500;
      border:1px solid var(--spd-border-hover);
      background:var(--spd-inset);
      color:var(--spd-text);
      margin-left:auto;
    }
    .ag-msc-ratio-tag.is-leader {
      border-color:rgba(16, 185, 129, 0.42);
      background:rgba(16, 185, 129, 0.14);
      color:var(--accent);
    }
    .ag-msc-h2h-card {
      display:flex;
      flex-direction:column;
      gap:8px;
      padding:11px 12px;
      border-radius:10px;
      border:1px solid var(--spd-border);
      background:var(--spd-card);
      margin-bottom:10px;
    }
    .ag-msc-h2h-sides {
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:10px;
      flex-wrap:wrap;
    }
    .ag-msc-h2h-bar {
      display:flex;
      width:100%;
      height:10px;
      border-radius:999px;
      overflow:hidden;
      background:var(--spd-bar-track-bg);
      gap:2px;
    }
    .ag-msc-h2h-seg {
      height:100%;
      border-radius:999px;
      transition:width 180ms var(--spd-ease-out);
    }
    .ag-msc-kde-wrap {
      position:relative;
      min-width:0;
    }
    .ag-msc-kde-svg {
      cursor:crosshair;
    }
    .ag-msc-crosshair-line {
      pointer-events:none;
      opacity:0;
      transition:opacity 100ms ease;
    }
    .ag-msc-crosshair-line.is-visible {
      opacity:0.85;
    }
    .ag-msc-crosshair-dot {
      pointer-events:none;
      opacity:0;
    }
    .ag-msc-crosshair-dot.is-visible {
      opacity:1;
    }
    .ag-msc-p50-line {
      pointer-events:none;
    }
    .ag-msc-race-range {
      transition:none !important;
    }
    .ag-msc-race-cross {
      transition:r 150ms ease, opacity 150ms ease, stroke-width 150ms ease;
    }
    .ag-msc-race-cross.is-crossed {
      opacity:1 !important;
      stroke-width:2.4px;
    }
    .ag-msc-race-cross.is-near-cross {
      stroke:#F59E0B;
      fill:#F59E0B;
      opacity:1 !important;
    }
    .ag-msc-race-bar-wrap {
      position:relative;
      height:9px;
      border-radius:999px;
      background:var(--spd-bar-track-bg);
      box-shadow:var(--spd-bar-track-shadow);
      overflow:hidden;
      margin-top:8px;
    }
    .ag-msc-race-ttft-seg {
      position:absolute;
      left:0;
      top:0;
      bottom:0;
      background:color-mix(in srgb, var(--c) 32%, transparent);
      border-radius:999px 0 0 999px;
      pointer-events:none;
      z-index:1;
    }
    .ag-msc-agent-slider-wrap {
      display:flex;
      flex-wrap:wrap;
      align-items:center;
      gap:10px;
      padding:8px 11px;
      border-radius:10px;
      border:1px solid var(--spd-border);
      background:var(--spd-inset);
    }
    .ag-msc-agent-summary {
      font-size:11.5px;
      color:var(--spd-text-sec);
      padding:2px 8px;
      border-radius:999px;
      border:1px solid var(--spd-border);
      background:var(--spd-card);
      white-space:nowrap;
    }
    .ag-msc-agent-sessions .ag-spd-bar-fill {
      transition:none !important;
    }
    .ag-spd-range {
      transition:none;
    }
    .ag-spd-empty { padding:38px 14px; text-align:center; color:var(--spd-text-sec) }
    .ag-spd-enter { animation:agSpdIn 180ms cubic-bezier(0.23, 1, 0.32, 1) }
    @keyframes agSpdIn { from { opacity:0; transform:translateY(4px) } to { opacity:1; transform:none } }
    @keyframes agSpdPulse { to { opacity:.25; transform:scale(.65) } }
    @container ag-spd-root (max-width:1000px) {
      .ag-spd-split { grid-template-columns:minmax(0,1fr) }
      .ag-spd-line { grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px }
      .ag-spd-line > :first-child { grid-column:1/-1 }
      .ag-spd-kpis { grid-template-columns:repeat(2,minmax(0,1fr)) }
    }
    @container ag-spd-root (max-width: 820px) {
      .ag-spd-nav .ag-spd-seg-btn { flex-basis: 22%; white-space:normal }
      .ag-spd-stage .ag-spd-topbar { align-items:flex-start }
    }
    @container ag-spd-root (max-width:490px) {
      .ag-spd-line,.ag-spd-kpis { grid-template-columns:minmax(0,1fr) }
      .ag-spd-date-custom { flex-wrap:wrap }
      .ag-spd-date-axis > span { display:none }
      .ag-spd-stage { padding:9px }
    }
    @media (prefers-reduced-motion:reduce) {
      .ag-spd-root * { transition:none!important; animation:none!important }
    }
  `;

  function ensureSpeedCompareStyles(doc, rootContainer) {
    if (!doc) return null;
    const styleHost = (rootContainer && typeof rootContainer.getRootNode === 'function' && rootContainer.getRootNode()?.host)
      ? rootContainer.getRootNode()
      : (doc.head || doc.documentElement || doc.body);
    if (!styleHost) return null;
    const existing = typeof styleHost.querySelector === 'function'
      ? styleHost.querySelector(`#${STYLE_ID}`)
      : (doc.getElementById ? doc.getElementById(STYLE_ID) : null);
    if (existing && existing.getAttribute?.('data-version') === STYLE_VERSION) {
      return existing;
    }
    if (existing) {
      try { existing.remove?.(); } catch { }
    }
    const styleEl = doc.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.setAttribute('data-version', STYLE_VERSION);
    styleEl.textContent = SPEED_COMPARE_CSS;
    styleHost.appendChild(styleEl);
    return styleEl;
  }


  function mount(containerEl, initialOptions = {}) {
    if (!containerEl) throw new Error('model-speed-compare mount requires a container element');
    const doc = initialOptions.document || containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const win = initialOptions.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!doc) throw new Error('model-speed-compare mount requires a document');

    ensureSpeedCompareStyles(doc, containerEl);

    const state = {
      lang: resolveSpeedLang(initialOptions.lang),
      theme: initialOptions.theme === 'light' ? 'light' : 'dark',
      layoutMode: initialOptions.layoutMode || 'auto',
      effectiveLayout: 'wide',
      localDeviceId: String(initialOptions.localDeviceId || ''),
      filters: {
        dateRange: String(initialOptions.filters?.dateRange || 'all'),
        source: String(initialOptions.filters?.source || 'all'),
        accountScope: String(initialOptions.filters?.accountScope || 'all'),
        customStart: String(initialOptions.filters?.customStart || ''),
        customEnd: String(initialOptions.filters?.customEnd || ''),
        todayStr: String(initialOptions.filters?.todayStr || '')
      },
      rateMode: initialOptions.rateMode === 'e2e' ? 'e2e' : 'streaming',
      statMode: ['p50', 'mean', 'p90', 'efficiency'].includes(initialOptions.statMode) ? initialOptions.statMode : 'p50',
      heroSort: ['speed', 'ttft', 'cost', 'count', 'efficiency'].includes(initialOptions.heroSort) ? initialOptions.heroSort : 'speed',
      view: ALL_VIEW_IDS.includes(initialOptions.initialView) ? initialOptions.initialView : 'leaderboard',

      rawRecords: [],
      models: [],
      insufficientModels: [],
      allKnownModels: [],
      meta: {
        totalInputRecords: 0,
        localRecordsTotal: 0,
        filteredRecords: 0,
        filteredDesktopCount: 0,
        filteredCliCount: 0,
        validSpeedSamples: 0,
        missingSpeedSamples: 0,
        streamingRateSamples: 0,
        e2eRateSamples: 0,
        ttftMeasuredSamples: 0,
        topLevelSpeedCount: 0,
        archiveSpeedCount: 0,
        burstAdjustedCount: 0,
        burstExcludedCount: 0,
        excludedNonLocalCount: 0,
        excludedReasons: {},
        dedupedCount: 0,
        contextMeasuredCount: 0,
        modelCount: 0,
        insufficientModelCount: 0,
        totalOutputTokens: 0,
        totalThinkingTokens: 0,
        totalResponseTokens: 0,
        earliestLocalDate: '',
        latestLocalDate: '',
        effectiveStartDate: '',
        effectiveEndDate: '',
        todayStr: ''
      },

      initializedSelection: false,
      userClearedSelection: false,
      selectedIds: [],
      baselineId: null,
      pickerSearch: '',
      crossTokens: 750, matrixRule: 'tps', duelPair: [], tailSla: 4.5,
      ctxMetric: 'tps', agentMin: 3, mode: 'thinking', dumbMode: 'pair',
      arenaSelectedIds: [],
      arenaFocusPair: null,
      wfRaceRunning: false,
      lastExportedMarkdown: ''
    };

    let disposed = false;
    let crossDragging = false;
    let crossDragCleanup = null;
    let rangeDragging = false;
    let rangeDragCleanups = [];
    let dateDragging = false;
    let dateDragCleanup = null;
    let activePopoverEl = null;
    let activePopoverTrigger = null;
    let activePopoverType = null;
    let activePopoverCleanup = null;
    let activeSelectItemsMap = new WeakMap();
    const activeStripCleanups = new Map();
    const activeReadoutCleanups = new Map();
    const rectInvalidators = new Set();
    const tooltipSizeCache = new Map();
    let readoutCleanups = [];
    let wfRafId = null;
    let wfWatchdogId = null;
    let agentRafId = null;
    let hoverRafId = null;
    let pendingHoverFrameFn = null;
    let lastTooltipHtml = '';
    let lastTooltipTransform = '';
    let tooltipOpen = false;
    let kdeHoverCleanup = null;
    let invalidateKdeRectFn = null;
    let activeRaceButton = null;
    let activeRacePauseLabel = '';
    let pausedByVisibility = false;
    let hasMeasuredPositiveWidth = false;
    let hasEverBeenConnected = Boolean(containerEl && containerEl.isConnected === true);
    let lastRecordsDataSig = '';
    let lastRenderedPollSig = '';
    let pollShortCircuitHits = 0;
    let pendingVisibleRender = false;
    let pendingForceRender = false;
    let deferredHasRecords = false;
    let deferredRecordsInput = undefined;
    let deferredFiltersInput = null;
    let visibilityAttrObs = null;
    let userModifiedSelection = false;
    const autoSeenModelIds = new Set();
    const VISIBILITY_CACHE_TTL_MS = 120;
    const HIDDEN_ANCESTOR_SELECTOR = '[hidden], [aria-hidden="true"], [data-collapsed="true"]';
    let visibilityCacheValue = null;
    let visibilityCacheAt = -Infinity;
    let winListenersBound = false;
    let raceWindowListenersBound = false;
    let visibilityBound = false;
    let scrollDocBound = false;
    let toastTimer = null;
    let resizeObs = null;
    let activeGlobalListeners = 0;
    const onExportMarkdown = typeof initialOptions.onExportMarkdown === 'function' ? initialOptions.onExportMarkdown : null;
    const onDateFilterChange = typeof initialOptions.onDateFilterChange === 'function' ? initialOptions.onDateFilterChange : null;
    const onDatePreview = typeof initialOptions.onDatePreview === 'function' ? initialOptions.onDatePreview : null;

    const rootEl = doc.createElement('div');
    rootEl.className = 'ag-spd-root';
    rootEl.setAttribute('data-ag-model-speed-compare', 'true');
    rootEl.setAttribute('data-theme', state.theme);
    rootEl.innerHTML = `
      <div class="ag-spd-panel ag-spd-date-panel" data-spd-date-bar="true"></div>
      <div class="ag-spd-panel ag-spd-dock" data-spd-dock="true"></div>
      <div class="ag-spd-panel ag-spd-stage" data-spd-stage-card="true">
        <div data-stage-nav="true"></div>
        <div data-spd-header="true"></div>
        <div class="ag-spd-workspace" data-spd-workspace="true"></div>
      </div>
      <div class="ag-spd-tooltip" data-spd-tooltip="true"></div>
      <div class="ag-spd-toast" data-spd-toast="true"></div>
    `;
    while (containerEl.firstChild) containerEl.removeChild(containerEl.firstChild);
    containerEl.appendChild(rootEl);

    const headerEl = rootEl.querySelector('[data-spd-header]');
    const wsEl = rootEl.querySelector('[data-spd-workspace]');
    const dateBarEl = rootEl.querySelector('[data-spd-date-bar]');
    const dockEl = rootEl.querySelector('[data-spd-dock]');
    const tooltipEl = rootEl.querySelector('[data-spd-tooltip]');
    const toastEl = rootEl.querySelector('[data-spd-toast]');

    const CARET_SVG_HTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="ag-ph-select-caret"><path d="M4.25 6.25L8 10L11.75 6.25"/></svg>';
    const CHECK_SVG_HTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="ag-ts-check"><path d="M5 13.5L9.5 18L19 7" pathLength="1"/></svg>';

    function getCopy() {
      return getSpeedCompareCopy(state.lang);
    }

    function __AG_TR__(lang, zhCn, zhTw, en, vars) {
      const g = typeof globalThis !== 'undefined' ? globalThis : null;
      if (g && typeof g.__AG_TR__ === 'function') {
        return g.__AG_TR__(lang, zhCn, zhTw, en, vars);
      }
      const norm = resolveSpeedLang(lang);
      const raw = ({ 'zh-CN': zhCn, 'zh-TW': zhTw, en })[norm] || en || zhCn || '';
      return vars ? formatTemplate(raw, vars) : String(raw);
    }

    function t(key, fallback, vars) {
      const g = typeof globalThis !== 'undefined' ? globalThis : null;
      if (g && typeof g.__AG_T_FOR_LANG__ === 'function') {
        const hit = g.__AG_T_FOR_LANG__(state.lang, key, vars);
        if (hit && hit !== key) return hit;
      }
      return vars ? formatTemplate(fallback, vars) : String(fallback == null ? key : fallback);
    }

    function getModel(id) {
      return state.models.find((m) => m.id === id) || null;
    }

    function getKnownModel(id) {
      return getModel(id)
        || state.insufficientModels.find((m) => m.id === id)
        || state.allKnownModels.find((m) => m.id === id)
        || null;
    }

    function getSelected() {
      return state.selectedIds.map((id) => getModel(id)).filter(Boolean);
    }

    function getSelectedWithRetained() {
      return state.selectedIds.map((id) => {
        const active = getModel(id);
        if (active) return { model: active, hasSample: true };
        const known = getKnownModel(id);
        if (known) return { model: known, hasSample: false };
        return null;
      }).filter(Boolean);
    }

    let statsCacheMode = '';
    let statsCacheLang = '';
    let statsCache = new WeakMap();
    function getStats(model) {
      if (!model || typeof model !== 'object') return computeModelStats(model, state.rateMode, getCopy());
      if (statsCacheMode !== state.rateMode || statsCacheLang !== state.lang) {
        statsCacheMode = state.rateMode;
        statsCacheLang = state.lang;
        statsCache = new WeakMap();
      }
      let cached = statsCache.get(model);
      if (!cached) {
        cached = computeModelStats(model, state.rateMode, getCopy());
        statsCache.set(model, cached);
      }
      return cached;
    }

    function clearCrossDrag() {
      crossDragging = false;
      if (typeof crossDragCleanup === 'function') {
        try { crossDragCleanup(); } catch { }
        crossDragCleanup = null;
      }
    }

    function clearDateDrag() {
      dateDragging = false;
      rootEl.classList.remove('is-dragging');
      if (typeof dateDragCleanup === 'function') {
        try { dateDragCleanup(); } catch { }
        dateDragCleanup = null;
      }
    }

    function clearStripCleanups() {
      for (const cleanup of activeStripCleanups.values()) {
        try { cleanup?.(); } catch { }
      }
      activeStripCleanups.clear();
    }

    function pruneDetachedStripEntries(liveSet) {
      for (const [el, cleanup] of activeStripCleanups.entries()) {
        const stillLive = liveSet
          ? liveSet.has(el)
          : Boolean(el && rootEl?.contains?.(el) && (rootEl.isConnected === false || el.isConnected !== false));
        if (!stillLive) {
          try { cleanup?.(); } catch { }
          activeStripCleanups.delete(el);
        }
      }
    }

    function clearReadoutCleanups() {
      cancelHoverRaf();
      for (const cleanup of activeReadoutCleanups.values()) {
        try { cleanup?.(); } catch { }
      }
      activeReadoutCleanups.clear();
      while (readoutCleanups.length) {
        const fn = readoutCleanups.pop();
        try { fn(); } catch { }
      }
    }

    function pruneDetachedReadoutEntries(liveSet) {
      for (const [el, cleanup] of activeReadoutCleanups.entries()) {
        const stillLive = liveSet
          ? liveSet.has(el)
          : Boolean(el && rootEl?.contains?.(el) && (rootEl.isConnected === false || el.isConnected !== false));
        if (!stillLive) {
          try { cleanup?.(); } catch { }
          activeReadoutCleanups.delete(el);
        }
      }
      readoutCleanups.length = 0;
      for (const fn of activeReadoutCleanups.values()) readoutCleanups.push(fn);
    }

    function invalidateCachedRects() {
      for (const fn of rectInvalidators) {
        try { fn(); } catch { }
      }
      if (typeof invalidateKdeRectFn === 'function') {
        try { invalidateKdeRectFn(); } catch { }
      }
    }

    function invalidateTooltipCache() {
      tooltipSizeCache.clear();
    }

    function cancelHoverRaf() {
      pendingHoverFrameFn = null;
      if (hoverRafId !== null) {
        try { win?.cancelAnimationFrame?.(hoverRafId); } catch { }
        hoverRafId = null;
      }
    }

    function scheduleHoverFrame(fn) {
      if (disposed || typeof fn !== 'function') return;
      if (typeof win?.requestAnimationFrame !== 'function') {
        fn();
        return;
      }
      if (hoverRafId !== null) {
        pendingHoverFrameFn = fn;
        return;
      }
      fn();
      const onHoverFrame = () => {
        hoverRafId = null;
        if (disposed) {
          pendingHoverFrameFn = null;
          return;
        }
        const run = pendingHoverFrameFn;
        pendingHoverFrameFn = null;
        if (typeof run === 'function') {
          run();
          if (!disposed && hoverRafId === null) {
            hoverRafId = win.requestAnimationFrame(onHoverFrame);
          }
        }
      };
      hoverRafId = win.requestAnimationFrame(onHoverFrame);
    }

    function closeActivePopover(opts = {}) {
      const prevTrigger = activePopoverTrigger;
      if (typeof activePopoverCleanup === 'function') {
        try { activePopoverCleanup(); } catch { }
        activePopoverCleanup = null;
      }
      try { activePopoverEl?.remove?.(); } catch { }
      activePopoverEl = null;
      activePopoverType = null;
      if (prevTrigger) {
        try { prevTrigger.setAttribute('aria-expanded', 'false'); } catch { }
        if (opts.restoreFocus && prevTrigger.isConnected !== false) {
          try { prevTrigger.focus?.(); } catch { }
        }
      }
      activePopoverTrigger = null;
    }

    function getVisibilityNowMs() {
      return typeof win?.performance?.now === 'function' ? win.performance.now() : Date.now();
    }

    function invalidateVisibilityCache() {
      visibilityCacheValue = null;
      visibilityCacheAt = -Infinity;
    }

    function hasHiddenAttrOrInlineStyle(el) {
      if (!el || typeof el !== 'object') return false;
      if (el.hidden === true) return true;
      if (typeof el.hasAttribute === 'function' && el.hasAttribute('hidden')) return true;
      if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return true;
      if (typeof el.getAttribute === 'function') {
        if (el.getAttribute('aria-hidden') === 'true' || el.getAttribute('data-collapsed') === 'true') return true;
      }
      return false;
    }

    function isComputedStyleHidden(el) {
      if (!el || typeof win?.getComputedStyle !== 'function') return false;
      try {
        const cs = win.getComputedStyle(el);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return true;
      } catch { }
      return false;
    }

    function hasPositiveHostLayout() {
      if (hasMeasuredPositiveWidth) return true;
      const hostNode = doc?.body || doc?.documentElement || null;
      if (hostNode && typeof hostNode.getBoundingClientRect === 'function') {
        try {
          const hr = hostNode.getBoundingClientRect();
          if (hr && (Number(hr.width) > 0 || Number(hr.height) > 0)) return true;
        } catch { }
      }
      if (Number(hostNode?.clientWidth) > 0 || Number(hostNode?.clientHeight) > 0) return true;
      return false;
    }

    function isZeroSizedBox(el) {
      if (!el || typeof el.getBoundingClientRect !== 'function') return false;
      try {
        const r = el.getBoundingClientRect();
        if (!r) return false;
        const w = Number(r.width);
        const h = Number(r.height);
        if (Number.isFinite(w) && Number.isFinite(h)) {
          if (w > 0 || h > 0) return false;
          if (el.style && (el.style.width === '0px' || el.style.height === '0px' || el.style.width === '0' || el.style.height === '0')) {
            return true;
          }
          return hasPositiveHostLayout();
        }
      } catch { }
      return false;
    }

    function hasHiddenAncestorFast() {
      let cur = containerEl?.parentElement || rootEl?.parentElement || null;
      while (cur && cur !== doc) {
        if (hasHiddenAttrOrInlineStyle(cur)) return true;
        cur = cur.parentElement || null;
      }
      return false;
    }

    function isViewportOrPanelHidden() {
      if (disposed) return true;
      if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
      if (win) {
        try {
          const sx = Number(win.screenX);
          const sy = Number(win.screenY);
          if ((Number.isFinite(sx) && sx <= -30000) || (Number.isFinite(sy) && sy <= -30000)) return true;
        } catch { }
      }
      if (containerEl && containerEl.isConnected === true) hasEverBeenConnected = true;
      if (hasEverBeenConnected) {
        if (rootEl && rootEl.isConnected === false) return true;
        if (containerEl && containerEl.isConnected === false) return true;
      }

      const nowTs = getVisibilityNowMs();
      if (visibilityCacheValue !== null && (nowTs - visibilityCacheAt) < VISIBILITY_CACHE_TTL_MS) {
        return visibilityCacheValue;
      }

      let hidden = false;
      if (hasHiddenAttrOrInlineStyle(rootEl) || hasHiddenAttrOrInlineStyle(containerEl)) {
        hidden = true;
      }
      if (!hidden && typeof rootEl?.closest === 'function') {
        try {
          if (rootEl.closest(HIDDEN_ANCESTOR_SELECTOR)) hidden = true;
        } catch { }
      }
      if (!hidden && typeof containerEl?.closest === 'function') {
        try {
          if (containerEl.closest(HIDDEN_ANCESTOR_SELECTOR)) hidden = true;
        } catch { }
      }
      if (!hidden) {
        let cur = containerEl?.parentElement || containerEl?.parentNode || rootEl?.parentElement || rootEl?.parentNode || null;
        while (cur && cur !== doc) {
          if (hasHiddenAttrOrInlineStyle(cur)) {
            hidden = true;
            break;
          }
          cur = cur.parentElement || cur.parentNode || null;
        }
      }
      if (!hidden && (isComputedStyleHidden(rootEl) || isComputedStyleHidden(containerEl))) {
        hidden = true;
      }
      if (!hidden && (isZeroSizedBox(containerEl) || (hasMeasuredPositiveWidth && isZeroSizedBox(wsEl)))) {
        hidden = true;
      }

      visibilityCacheValue = hidden;
      visibilityCacheAt = nowTs;
      return hidden;
    }

    function stopWaterfallRace() {
      if (wfRafId !== null) {
        try {
          win.cancelAnimationFrame(wfRafId);
        } catch { }
        wfRafId = null;
      }
      if (wfWatchdogId !== null) {
        try {
          (win?.clearInterval || clearInterval)(wfWatchdogId);
        } catch { }
        wfWatchdogId = null;
      }
      state.wfRaceRunning = false;
    }

    function pauseWaterfallRaceForHidden() {
      const wasRunning = Boolean(state.wfRaceRunning || wfRafId !== null || wfWatchdogId !== null);
      if (wasRunning) {
        stopWaterfallRace();
        pausedByVisibility = true;
        if (activeRaceButton && activeRacePauseLabel) {
          try { activeRaceButton.textContent = activeRacePauseLabel; } catch { }
        }
      }
      stopAgentRaf();
      return wasRunning;
    }

    function bindRaceWindowVisibilityListeners() {
      if (raceWindowListenersBound || disposed || !win || typeof win.addEventListener !== 'function') return;
      win.addEventListener('blur', onWindowBlur);
      win.addEventListener('focus', onWindowFocus);
      raceWindowListenersBound = true;
      activeGlobalListeners += 2;
    }

    function unbindRaceWindowVisibilityListeners() {
      if (!raceWindowListenersBound) return;
      raceWindowListenersBound = false;
      if (win && typeof win.removeEventListener === 'function') {
        try { win.removeEventListener('blur', onWindowBlur); } catch { }
        try { win.removeEventListener('focus', onWindowFocus); } catch { }
      }
      activeGlobalListeners = Math.max(0, activeGlobalListeners - 2);
    }

    function resumeWaterfallRaceIfPaused() {
      if (disposed || !pausedByVisibility || state.wfRaceRunning) return false;
      if (isViewportOrPanelHidden()) return false;
      if (typeof startRace !== 'function') {
        pausedByVisibility = false;
        unbindRaceWindowVisibilityListeners();
        return false;
      }
      startRace();
      return Boolean(state.wfRaceRunning);
    }

    function onVisibilityChange() {
      if (disposed) return;
      invalidateVisibilityCache();
      if (isViewportOrPanelHidden()) {
        pauseWaterfallRaceForHidden();
        return;
      }
      flushPendingVisibleRender();
      resumeWaterfallRaceIfPaused();
    }

    function onWindowBlur() {
      if (disposed) return;
      invalidateVisibilityCache();
      if (isViewportOrPanelHidden()) {
        pauseWaterfallRaceForHidden();
      }
    }

    function onWindowFocus() {
      if (disposed) return;
      invalidateVisibilityCache();
      if (isViewportOrPanelHidden()) {
        pauseWaterfallRaceForHidden();
        return;
      }
      flushPendingVisibleRender();
      resumeWaterfallRaceIfPaused();
    }

    function stopAgentRaf() {
      if (agentRafId !== null) {
        try {
          win.cancelAnimationFrame(agentRafId);
        } catch { }
        agentRafId = null;
      }
    }

    function clearRangeDrags() {
      rangeDragging = false;
      while (rangeDragCleanups.length) {
        const fn = rangeDragCleanups.pop();
        try { fn(); } catch { }
      }
    }

    function clearKdeHover() {
      invalidateKdeRectFn = null;
      cancelHoverRaf();
      if (typeof kdeHoverCleanup === 'function') {
        try { kdeHoverCleanup(); } catch { }
        kdeHoverCleanup = null;
      }
    }

    function clearViewResources(opts = {}) {
      if (!opts.keepTooltip) {
        cancelHoverRaf();
        hideTooltip();
      }
      clearCrossDrag();
      clearRangeDrags();
      clearKdeHover();
      stopAgentRaf();
      stopWaterfallRace();
      activeRaceButton = null;
      activeRacePauseLabel = '';
    }

    function bindDragScrollStrip(stripEl) {
      if (!stripEl || typeof stripEl.addEventListener !== 'function') return;
      try {
        stripEl.setAttribute?.('data-native-scrollbar', 'true');
        stripEl.classList?.remove?.('scrollbar-none');
      } catch { }
      if (activeStripCleanups.has(stripEl)) return;
      let dragging = false;
      let moved = false;
      let startX = 0;
      let startScrollLeft = 0;
      let suppressClick = false;
      let suppressClickTimer = null;
      let winBound = false;
      let capturedPointerId = null;
      let lastProcessedMoveEvent = null;

      const unbindWin = () => {
        if (!winBound) return;
        winBound = false;
        win?.removeEventListener?.('pointermove', onPointerMove);
        win?.removeEventListener?.('pointerup', onPointerUp);
        win?.removeEventListener?.('pointercancel', onPointerUp);
        win?.removeEventListener?.('blur', onPointerUp);
        activeGlobalListeners = Math.max(0, activeGlobalListeners - 4);
      };
      const releaseCapture = () => {
        if (capturedPointerId === null) return;
        const pid = capturedPointerId;
        capturedPointerId = null;
        if (typeof stripEl.releasePointerCapture === 'function') {
          try {
            if (typeof stripEl.hasPointerCapture !== 'function' || stripEl.hasPointerCapture(pid)) {
              stripEl.releasePointerCapture(pid);
            }
          } catch { }
        }
      };
      const onPointerUp = () => {
        unbindWin();
        releaseCapture();
        if (!dragging) return;
        dragging = false;
        lastProcessedMoveEvent = null;
        stripEl.classList.remove('is-panning');
        if (moved) {
          suppressClick = true;
          try { clearTimeout(suppressClickTimer); } catch { }
          suppressClickTimer = setTimeout(() => {
            suppressClick = false;
            suppressClickTimer = null;
          }, 120);
        }
      };
      const onLostPointerCapture = () => {
        capturedPointerId = null;
        onPointerUp();
      };
      const onPointerMove = (e) => {
        if (!dragging) return;
        if (e && e === lastProcessedMoveEvent) return;
        lastProcessedMoveEvent = e || null;
        if (e && e.buttons === 0) {
          onPointerUp();
          return;
        }
        const dx = Number(e?.clientX || 0) - startX;
        if (!moved && Math.abs(dx) > 4) {
          moved = true;
          stripEl.classList.add('is-panning');
        }
        if (moved) {
          stripEl.scrollLeft = Math.max(0, startScrollLeft - dx);
        }
      };
      const onPointerDown = (e) => {
        if (e.pointerType === 'touch') return;
        if (e.button !== undefined && e.button !== 0) return;
        dragging = true;
        moved = false;
        lastProcessedMoveEvent = null;
        startX = Number(e.clientX || 0);
        startScrollLeft = Number(stripEl.scrollLeft || 0);
        if (e.pointerId != null && typeof stripEl.setPointerCapture === 'function') {
          try {
            stripEl.setPointerCapture(e.pointerId);
            capturedPointerId = e.pointerId;
          } catch {
            capturedPointerId = null;
          }
        }
        if (!winBound) {
          winBound = true;
          win?.addEventListener?.('pointermove', onPointerMove);
          win?.addEventListener?.('pointerup', onPointerUp);
          win?.addEventListener?.('pointercancel', onPointerUp);
          win?.addEventListener?.('blur', onPointerUp);
          activeGlobalListeners += 4;
        }
      };
      const onClickCapture = (e) => {
        if (suppressClick) {
          suppressClick = false;
          e.preventDefault?.();
          e.stopPropagation?.();
        }
      };
      const onWheel = (e) => {
        if (typeof globalThis?.AGHStripNav?.handleHorizontalWheelEvent === 'function') {
          globalThis.AGHStripNav.handleHorizontalWheelEvent(stripEl, e);
          return;
        }
        if (!e || e.ctrlKey || e.metaKey) return;
        const maxScroll = Math.max(0, Math.round(Number(stripEl.scrollWidth || 0) - Number(stripEl.clientWidth || 0)));
        if (maxScroll <= 1) return;
        const dx = Number(e.deltaX || 0);
        const dy = Number(e.deltaY || 0);
        if (dy === 0 || Math.abs(dy) < Math.abs(dx)) return;
        const cur = Number(stripEl.scrollLeft || 0);
        if ((dy > 0 && cur >= maxScroll - 1) || (dy < 0 && cur <= 1)) return;
        e.preventDefault?.();
        e.stopPropagation?.();
        stripEl.scrollLeft = Math.max(0, Math.min(maxScroll, cur + dy));
      };

      stripEl.addEventListener('pointerdown', onPointerDown);
      stripEl.addEventListener('pointermove', onPointerMove);
      stripEl.addEventListener('lostpointercapture', onLostPointerCapture);
      stripEl.addEventListener('click', onClickCapture, true);
      stripEl.addEventListener('wheel', onWheel, { passive: false });

      activeStripCleanups.set(stripEl, () => {
        unbindWin();
        releaseCapture();
        dragging = false;
        moved = false;
        lastProcessedMoveEvent = null;
        try { clearTimeout(suppressClickTimer); } catch { }
        suppressClickTimer = null;
        stripEl.classList?.remove?.('is-panning');
        stripEl.removeEventListener('pointerdown', onPointerDown);
        stripEl.removeEventListener('pointermove', onPointerMove);
        stripEl.removeEventListener('lostpointercapture', onLostPointerCapture);
        stripEl.removeEventListener('click', onClickCapture, true);
        stripEl.removeEventListener('wheel', onWheel);
      });
    }

    function bindReadoutBar(barEl) {
      if (!barEl || typeof barEl.addEventListener !== 'function') return;
      if (activeReadoutCleanups.has(barEl)) return;
      const cursorEl = barEl.querySelector('.ag-spd-bar-cursor');
      let inspecting = false;
      let capturedPointerId = null;
      let winBound = false;
      let cachedRect = null;
      let pendingMove = null;
      let lastCursorX = '';

      const invalidateRect = () => { cachedRect = null; };
      rectInvalidators.add(invalidateRect);

      const measureRect = () => (barEl.getBoundingClientRect ? barEl.getBoundingClientRect() : { left: 0, top: 0, width: 200, height: 16 });
      const getRect = () => {
        if (!cachedRect) cachedRect = measureRect();
        return cachedRect;
      };

      const resetInspectVisual = () => {
        pendingMove = null;
        cachedRect = null;
        lastCursorX = '';
        cancelHoverRaf();
        barEl.classList.remove('is-inspecting');
        hideTooltip();
      };

      const releaseCapture = () => {
        if (capturedPointerId === null) return;
        const pid = capturedPointerId;
        capturedPointerId = null;
        if (typeof barEl.releasePointerCapture === 'function') {
          try {
            if (typeof barEl.hasPointerCapture !== 'function' || barEl.hasPointerCapture(pid)) {
              barEl.releasePointerCapture(pid);
            }
          } catch { }
        }
      };

      const unbindWin = () => {
        if (!winBound) return;
        winBound = false;
        win?.removeEventListener?.('pointerup', onWinPointerEnd, true);
        win?.removeEventListener?.('pointercancel', onWinPointerEnd, true);
        win?.removeEventListener?.('blur', onWinBlur);
        activeGlobalListeners = Math.max(0, activeGlobalListeners - 3);
      };

      const endInspect = (clearVisual) => {
        unbindWin();
        releaseCapture();
        inspecting = false;
        if (clearVisual) resetInspectVisual();
      };

      const onWinPointerEnd = (ev) => {
        if (!inspecting && !winBound && capturedPointerId === null) return;
        if (ev && (ev.type === 'pointerup' || ev.type === 'pointercancel') && capturedPointerId !== null && ev.pointerId != null && ev.pointerId !== capturedPointerId) {
          return;
        }
        const outside = Boolean(ev?.type !== 'pointerup' || (ev?.target && typeof barEl.contains === 'function' && !barEl.contains(ev.target)));
        endInspect(outside);
      };

      const onWinBlur = () => {
        if (!inspecting && !winBound && capturedPointerId === null) return;
        endInspect(true);
      };

      const updateAt = (clientX, clientY) => {
        const rect = getRect();
        const w = rect.width > 0 ? rect.width : 200;
        const maxScaleRaw = Number(barEl.getAttribute('data-scale-max') || 100);
        const maxScale = Number.isFinite(maxScaleRaw) && maxScaleRaw > 0 ? maxScaleRaw : 100;
        const unit = barEl.getAttribute('data-unit') || '';
        const label = barEl.getAttribute('data-model-label') || '';
        const actualStr = barEl.getAttribute('data-actual-text') || '';
        const sampleStr = barEl.getAttribute('data-sample-text') || '';
        const metricName = barEl.getAttribute('data-metric-name') || '';
        const dec = unit === 's' ? 2 : 1;
        const tipPrefix = `<div style="font-weight:500; margin-bottom:3px;">${escHtml(label)}</div><div class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-sec);">${escHtml(metricName)} · <strong>${escHtml(actualStr)}</strong>${sampleStr ? ` · ${escHtml(sampleStr)}` : ''}<br/>@ `;
        const tipUnitEsc = escHtml(unit);
        const ratio = Math.max(0, Math.min(1, (Number(clientX || 0) - rect.left) / w));
        const scaleVal = ratio * maxScale;
        if (cursorEl) {
          const nextCursorX = (ratio * w).toFixed(1);
          if (nextCursorX !== lastCursorX) {
            lastCursorX = nextCursorX;
            cursorEl.style.transform = `translate3d(${nextCursorX}px, 0, 0)`;
          }
        }
        barEl.classList.add('is-inspecting');
        const tipHtml = `${tipPrefix}${scaleVal.toFixed(dec)} ${tipUnitEsc} · ${Math.round(ratio * 100)}%</div>`;
        showTooltip({ clientX: clientX ?? (rect.left + w / 2), clientY: clientY ?? rect.top }, tipHtml);
      };

      const flushPendingMove = () => {
        const pt = pendingMove;
        pendingMove = null;
        if (!pt || disposed) return;
        updateAt(pt.clientX, pt.clientY);
      };

      const onPointerEnter = () => {
        cachedRect = measureRect();
      };
      const onEnterMove = (e) => {
        if (inspecting && e && e.isTrusted !== false && e.pointerType === 'mouse' && e.buttons === 0) {
          endInspect(true);
          return;
        }
        pendingMove = { clientX: Number(e?.clientX || 0), clientY: Number(e?.clientY || 0) };
        scheduleHoverFrame(flushPendingMove);
      };
      const onPointerDown = (e) => {
        if (e && e.button !== undefined && e.button !== 0) return;
        inspecting = true;
        if (e?.pointerId != null && typeof barEl.setPointerCapture === 'function') {
          try {
            barEl.setPointerCapture(e.pointerId);
            capturedPointerId = e.pointerId;
          } catch {
            capturedPointerId = null;
          }
        }
        if (!winBound) {
          winBound = true;
          win?.addEventListener?.('pointerup', onWinPointerEnd, true);
          win?.addEventListener?.('pointercancel', onWinPointerEnd, true);
          win?.addEventListener?.('blur', onWinBlur);
          activeGlobalListeners += 3;
        }
        pendingMove = null;
        cancelHoverRaf();
        if (!cachedRect) cachedRect = measureRect();
        updateAt(e.clientX, e.clientY);
      };
      const onPointerUp = () => {
        if (!inspecting && !winBound && capturedPointerId === null) return;
        endInspect(false);
      };
      const onPointerCancel = () => {
        endInspect(true);
      };
      const onLostPointerCapture = () => {
        capturedPointerId = null;
        endInspect(true);
      };
      const onLeave = () => {
        pendingMove = null;
        if (!inspecting) {
          resetInspectVisual();
        }
      };
      const onFocus = () => {
        cachedRect = measureRect();
        const fillPct = Number(barEl.getAttribute('data-fill-pct') || 50) / 100;
        updateAt(cachedRect.left + (cachedRect.width || 200) * fillPct, cachedRect.top);
      };
      const onBlur = () => {
        endInspect(true);
      };

      barEl.addEventListener('pointerenter', onPointerEnter);
      barEl.addEventListener('pointermove', onEnterMove);
      barEl.addEventListener('pointerdown', onPointerDown);
      barEl.addEventListener('pointerup', onPointerUp);
      barEl.addEventListener('pointercancel', onPointerCancel);
      barEl.addEventListener('lostpointercapture', onLostPointerCapture);
      barEl.addEventListener('pointerleave', onLeave);
      barEl.addEventListener('focus', onFocus);
      barEl.addEventListener('blur', onBlur);
      const cleanupReadout = () => {
        unbindWin();
        releaseCapture();
        inspecting = false;
        rectInvalidators.delete(invalidateRect);
        cachedRect = null;
        pendingMove = null;
        barEl.removeEventListener('pointerenter', onPointerEnter);
        barEl.removeEventListener('pointermove', onEnterMove);
        barEl.removeEventListener('pointerdown', onPointerDown);
        barEl.removeEventListener('pointerup', onPointerUp);
        barEl.removeEventListener('pointercancel', onPointerCancel);
        barEl.removeEventListener('lostpointercapture', onLostPointerCapture);
        barEl.removeEventListener('pointerleave', onLeave);
        barEl.removeEventListener('focus', onFocus);
        barEl.removeEventListener('blur', onBlur);
      };
      activeReadoutCleanups.set(barEl, cleanupReadout);
      readoutCleanups.push(cleanupReadout);
    }

    function positionFloatingMenu(menuEl, triggerEl, opts = {}) {
      if (!menuEl || !triggerEl) return;
      const rect = triggerEl.getBoundingClientRect ? triggerEl.getBoundingClientRect() : { left: 16, right: 200, top: 16, bottom: 44, width: 184, height: 28 };
      const minW = Math.max(Number(opts.minWidth || 168), Math.round(rect.width || 0));
      menuEl.style.minWidth = `${minW}px`;
      const menuRect = menuEl.getBoundingClientRect ? menuEl.getBoundingClientRect() : { width: minW, height: 220 };
      const vw = Number(win?.innerWidth || 1280);
      const vh = Number(win?.innerHeight || 800);
      const pad = 8;
      const alignRight = opts.align === 'right';
      let left = alignRight ? (rect.right - (menuRect.width || minW)) : rect.left;
      if (vw > 0 && left + (menuRect.width || minW) > vw - pad) {
        left = Math.max(pad, vw - (menuRect.width || minW) - pad);
      }
      if (left < pad) left = pad;

      let top = rect.bottom + 6;
      let originY = 'top';
      const mh = Number(menuRect.height || 220);
      if (vh > 0 && top + mh > vh - pad && rect.top - mh - 6 >= pad) {
        top = rect.top - mh - 6;
        originY = 'bottom';
      } else if (vh > 0 && top + mh > vh - pad) {
        top = Math.max(pad, vh - mh - pad);
      }
      menuEl.style.left = `${Math.round(left)}px`;
      menuEl.style.top = `${Math.round(top)}px`;
      menuEl.style.transformOrigin = `${originY} ${alignRight ? 'right' : 'left'}`;
    }

    function renderStandardSelectTriggerHtml({ act, key = '', value = '', label = '', ariaLabel = '', extraAttr = '', minWidth = '' }) {
      const styleAttr = minWidth ? ` style="min-width:${minWidth};"` : '';
      return `
        <button type="button" class="ag-ph-select-trigger ag-spd-select-trigger"
          data-spd-select="true"
          data-spd-act="${escHtml(act)}"
          ${key ? `data-key="${escHtml(key)}"` : ''}
          data-value="${escHtml(value)}"
          aria-haspopup="listbox"
          aria-expanded="false"
          aria-label="${escHtml(ariaLabel || label)}"
          title="${escHtml(label)}"
          ${extraAttr}${styleAttr}>
          <span class="ag-ph-select-label">${escHtml(label)}</span>
          ${CARET_SVG_HTML}
        </button>`;
    }

    function registerSelectTrigger(triggerEl, items, currentValue, onCommit, opts = {}) {
      if (!triggerEl) return;
      activeSelectItemsMap.set(triggerEl, { items, currentValue: String(currentValue ?? ''), onCommit, opts });
      try {
        Object.defineProperty(triggerEl, 'value', {
          configurable: true,
          get() { return triggerEl.getAttribute('data-value') || ''; },
          set(nextVal) {
            const nv = String(nextVal ?? '');
            triggerEl.setAttribute('data-value', nv);
            const hit = items.find((it) => String(it.value) === nv);
            const lbl = triggerEl.querySelector('.ag-ph-select-label');
            if (lbl && hit) lbl.textContent = hit.label;
            triggerEl.title = hit ? hit.label : nv;
          }
        });
      } catch { }
    }

    function resolveCurrentTheme() {
      const rootTheme = rootEl?.getAttribute?.('data-theme');
      if (rootTheme === 'light' || rootTheme === 'dark') return rootTheme;
      const pageTheme = rootEl?.closest?.('[data-ag-page-theme]')?.getAttribute?.('data-ag-page-theme');
      if (pageTheme === 'light' || pageTheme === 'dark') return pageTheme;
      return state.theme === 'light' ? 'light' : 'dark';
    }

    function openSelectPopover(triggerEl) {
      const cfg = activeSelectItemsMap.get(triggerEl);
      if (!cfg || !doc?.body) return;
      if (activePopoverTrigger === triggerEl && activePopoverEl) {
        closeActivePopover({ restoreFocus: true });
        return;
      }
      closeActivePopover();

      const flatItems = (cfg.items || []).filter((it) => !it.isGroupHeader);
      if (!flatItems.length) return;

      activePopoverTrigger = triggerEl;
      activePopoverType = 'select';
      triggerEl.setAttribute('aria-expanded', 'true');

      const menu = doc.createElement('div');
      menu.className = 'ag-spd-floating-menu';
      menu.setAttribute('data-spd-select-menu', 'true');
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('data-theme', resolveCurrentTheme());
      menu.setAttribute('aria-label', triggerEl.getAttribute('aria-label') || '');

      const list = doc.createElement('div');
      list.className = 'ag-ts-list';
      const pill = doc.createElement('div');
      pill.className = 'ag-ts-pill';
      list.appendChild(pill);

      const optBtns = [];
      let activeIdx = Math.max(0, flatItems.findIndex((it) => String(it.value) === String(cfg.currentValue)));

      const movePillTo = (idx, animate = true) => {
        const targetBtn = optBtns[idx];
        for (let i = 0; i < optBtns.length; i++) {
          optBtns[i].classList.toggle('is-highlighted', i === idx);
        }
        if (!targetBtn) {
          pill.style.opacity = '0';
          return;
        }
        activeIdx = idx;
        const nextH = Number(targetBtn.offsetHeight || 30);
        const nextTop = Number(targetBtn.offsetTop || 0);
        if (!animate) {
          const prevTrans = pill.style.transition;
          pill.style.transition = 'none';
          pill.style.transform = `translate3d(0, ${nextTop}px, 0)`;
          pill.style.height = `${nextH}px`;
          pill.style.opacity = '1';
          pill.style.transition = prevTrans;
        } else {
          pill.style.transform = `translate3d(0, ${nextTop}px, 0)`;
          pill.style.height = `${nextH}px`;
          pill.style.opacity = '1';
        }
      };

      const commit = (val) => {
        closeActivePopover({ restoreFocus: true });
        if (typeof cfg.onCommit === 'function') cfg.onCommit(String(val));
      };

      (cfg.items || []).forEach((it) => {
        if (it.isGroupHeader) {
          const hd = doc.createElement('div');
          hd.className = 'ag-ts-group-hd';
          hd.textContent = it.label;
          list.appendChild(hd);
          return;
        }
        const optIdx = optBtns.length;
        const opt = doc.createElement('button');
        opt.type = 'button';
        opt.className = 'ag-ts-opt';
        opt.setAttribute('role', 'option');
        opt.setAttribute('data-select-value', String(it.value));
        opt.setAttribute('aria-selected', String(it.value) === String(cfg.currentValue) ? 'true' : 'false');
        opt.innerHTML = `<span class="ag-ts-opt-text">${escHtml(it.label)}</span>${CHECK_SVG_HTML}`;
        opt.addEventListener('pointerenter', () => movePillTo(optIdx, true));
        opt.addEventListener('click', (ev) => {
          ev.stopPropagation?.();
          commit(it.value);
        });
        list.appendChild(opt);
        optBtns.push(opt);
      });

      menu.setAttribute('data-ag-plugin-i18n', 'true');
      menu.classList?.add?.('ag-i18n-skip-editor-instance');
      menu.appendChild(list);
      doc.body.appendChild(menu);
      activePopoverEl = menu;

      positionFloatingMenu(menu, triggerEl, cfg.opts || {});
      movePillTo(activeIdx, false);

      const onDocPointerDown = (ev) => {
        const t = ev?.target;
        if (menu.contains(t) || triggerEl.contains(t)) return;
        closeActivePopover();
      };
      const onKeyDown = (ev) => {
        if (!ev || ev.isComposing || ev.keyCode === 229) return;
        const k = ev?.key;
        if (k === 'Escape') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          ev.stopImmediatePropagation?.();
          closeActivePopover({ restoreFocus: true });
        } else if (k === 'ArrowDown') {
          ev.preventDefault?.();
          movePillTo((activeIdx + 1) % optBtns.length, true);
        } else if (k === 'ArrowUp') {
          ev.preventDefault?.();
          movePillTo((activeIdx - 1 + optBtns.length) % optBtns.length, true);
        } else if (k === 'Home') {
          ev.preventDefault?.();
          movePillTo(0, true);
        } else if (k === 'End') {
          ev.preventDefault?.();
          movePillTo(optBtns.length - 1, true);
        } else if (k === 'Enter' || k === ' ') {
          ev.preventDefault?.();
          const chosen = flatItems[activeIdx];
          if (chosen) commit(chosen.value);
        }
      };
      const onReposition = () => {
        if (!activePopoverEl || !activePopoverTrigger || activePopoverTrigger.isConnected === false) {
          closeActivePopover();
          return;
        }
        const rect = activePopoverTrigger.getBoundingClientRect ? activePopoverTrigger.getBoundingClientRect() : null;
        const vh = Number(win?.innerHeight || 0);
        if (rect && (rect.bottom < 0 || (vh > 0 && rect.top > vh))) {
          closeActivePopover();
          return;
        }
        positionFloatingMenu(activePopoverEl, activePopoverTrigger, cfg.opts || {});
      };

      doc.addEventListener('pointerdown', onDocPointerDown, true);
      doc.addEventListener('keydown', onKeyDown, true);
      doc.addEventListener('scroll', onReposition, true);
      win?.addEventListener?.('resize', onReposition);
      activeGlobalListeners += 4;
      activePopoverCleanup = () => {
        doc.removeEventListener('pointerdown', onDocPointerDown, true);
        doc.removeEventListener('keydown', onKeyDown, true);
        doc.removeEventListener('scroll', onReposition, true);
        win?.removeEventListener?.('resize', onReposition);
        activeGlobalListeners = Math.max(0, activeGlobalListeners - 4);
      };
    }

    function renderModelPickerBody(menuEl) {
      if (!menuEl) return;
      const copy = getCopy();
      const q = String(state.pickerSearch || '').trim().toLowerCase();
      const groups = buildModelPickerGroups(state.allKnownModels, state.models, state.insufficientModels, state.selectedIds);
      const filteredGroups = groups.filter((g) => {
        if (!q) return true;
        if (g.groupDisplay.toLowerCase().includes(q) || g.groupKey.includes(q)) return true;
        return g.tiers.some((t) => formatTierLabel(t.tierKey, copy).toLowerCase().includes(q) || t.id.toLowerCase().includes(q));
      });

      const listEl = menuEl.querySelector('[data-spd-picker-groups]');
      if (!listEl) return;
      if (!filteredGroups.length) {
        listEl.innerHTML = `<div class="ag-spd-picker-empty">${escHtml(copy.libNoMatch)}</div>`;
        return;
      }

      listEl.innerHTML = filteredGroups.map((g) => `
        <div class="ag-spd-picker-row" data-spd-picker-group="${escHtml(g.groupKey)}">
          <div class="ag-spd-picker-row-top">
            <span class="ag-spd-picker-model-name">${escHtml(g.groupDisplay)}</span>
            <div class="ag-spd-picker-group-acts">
              ${g.sampledTierIds.length > 0 ? `<button type="button" class="ag-spd-picker-mini-btn" data-spd-picker-act="select-group-sampled" data-group="${escHtml(g.groupKey)}">${escHtml(copy.pickerAllTiers)}</button>` : ''}
              ${g.anySelected ? `<button type="button" class="ag-spd-picker-mini-btn" data-spd-picker-act="clear-group" data-group="${escHtml(g.groupKey)}">${escHtml(copy.pickerClearTiers)}</button>` : ''}
            </div>
          </div>
          <div class="ag-spd-picker-tiers">
            ${g.tiers.map((t) => {
              const tierLabel = formatTierLabel(t.tierKey, copy);
              const countTxt = t.hasSample
                ? formatTemplate(copy.pickerRequestsFmt, { n: t.filteredCalls })
                : copy.pickerNoSample;
              return `
                <button type="button" class="ag-spd-tier-pill ${!t.hasSample ? 'is-zero' : ''}"
                  data-spd-picker-act="toggle-tier"
                  data-id="${escHtml(t.id)}"
                  aria-pressed="${t.selected ? 'true' : 'false'}"
                  title="${escHtml(`${g.groupDisplay} · ${tierLabel} · ${countTxt}`)}">
                  <span class="ag-spd-dot" style="background:${t.color};"></span>
                  <span>${t.selected ? '✓ ' : ''}${escHtml(tierLabel)}</span>
                  <span class="ag-spd-tier-count">${escHtml(countTxt)}</span>
                </button>`;
            }).join('')}
          </div>
        </div>`).join('');
    }

    function openModelPickerPopover(triggerEl) {
      if (!triggerEl || !doc?.body) return;
      if (activePopoverTrigger === triggerEl && activePopoverType === 'picker' && activePopoverEl) {
        closeActivePopover({ restoreFocus: true });
        return;
      }
      closeActivePopover();

      const copy = getCopy();
      activePopoverTrigger = triggerEl;
      activePopoverType = 'picker';
      triggerEl.setAttribute('aria-expanded', 'true');

      const menu = doc.createElement('div');
      menu.className = 'ag-spd-floating-menu ag-spd-picker-popover';
      menu.setAttribute('data-spd-model-picker', 'true');
      menu.setAttribute('role', 'dialog');
      menu.setAttribute('aria-label', copy.pickerHeaderHint);
      menu.setAttribute('data-theme', resolveCurrentTheme());
      menu.innerHTML = `
        <div class="ag-spd-picker-head">
          <span class="ag-spd-picker-head-hint">${escHtml(copy.pickerHeaderHint)}</span>
          <button type="button" class="ag-spd-picker-mini-btn" data-spd-picker-act="close">${escHtml(copy.libDone)}</button>
        </div>
        <input type="text" class="ag-spd-picker-search" data-spd-picker-search="true" value="${escHtml(state.pickerSearch)}" placeholder="${escHtml(copy.libSearchPlaceholder)}" />
        <div class="ag-spd-picker-groups" data-spd-picker-groups="true"></div>
      `;

      menu.setAttribute('data-ag-plugin-i18n', 'true');
      menu.classList?.add?.('ag-i18n-skip-editor-instance');
      doc.body.appendChild(menu);
      activePopoverEl = menu;
      renderModelPickerBody(menu);
      positionFloatingMenu(menu, triggerEl, { minWidth: 320, align: 'left' });

      const onMenuClick = (ev) => {
        const btn = ev?.target?.closest?.('[data-spd-picker-act]');
        if (!btn) return;
        ev.stopPropagation?.();
        const act = btn.getAttribute('data-spd-picker-act');
        if (act === 'close') {
          closeActivePopover({ restoreFocus: true });
          return;
        }
        if (act === 'toggle-tier') {
          const id = btn.getAttribute('data-id');
          if (id) toggleModel(id, { keepPickerOpen: true });
          return;
        }
        if (act === 'select-group-sampled') {
          const gKey = btn.getAttribute('data-group');
          const grp = buildModelPickerGroups(state.allKnownModels, state.models, state.insufficientModels, state.selectedIds).find((g) => g.groupKey === gKey);
          if (grp && grp.sampledTierIds.length) {
            const set = new Set(state.selectedIds);
            grp.sampledTierIds.forEach((id) => set.add(id));
            state.selectedIds = Array.from(set);
            state.userClearedSelection = false;
            ensureValidRefs();
            renderAll({ preservePicker: true });
          }
          return;
        }
        if (act === 'clear-group') {
          const gKey = btn.getAttribute('data-group');
          const grp = buildModelPickerGroups(state.allKnownModels, state.models, state.insufficientModels, state.selectedIds).find((g) => g.groupKey === gKey);
          if (grp) {
            const drop = new Set(grp.tiers.map((t) => t.id));
            state.selectedIds = state.selectedIds.filter((id) => !drop.has(id));
            if (!state.selectedIds.length) state.userClearedSelection = true;
            ensureValidRefs();
            renderAll({ preservePicker: true });
          }
        }
      };

      const onMenuInput = (ev) => {
        if (ev?.target?.getAttribute?.('data-spd-picker-search') === 'true') {
          state.pickerSearch = String(ev.target.value || '');
          renderModelPickerBody(menu);
        }
      };

      const onDocPointerDown = (ev) => {
        const t = ev?.target;
        if (menu.contains(t) || triggerEl.contains(t)) return;
        closeActivePopover();
      };
      const onKeyDown = (ev) => {
        if (!ev || ev.isComposing || ev.keyCode === 229) return;
        if (ev?.key === 'Escape') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          ev.stopImmediatePropagation?.();
          closeActivePopover({ restoreFocus: true });
        }
      };
      const onReposition = () => {
        if (!activePopoverEl || !activePopoverTrigger || activePopoverTrigger.isConnected === false) {
          closeActivePopover();
          return;
        }
        positionFloatingMenu(activePopoverEl, activePopoverTrigger, { minWidth: 320, align: 'left' });
      };

      menu.addEventListener('click', onMenuClick);
      menu.addEventListener('input', onMenuInput);
      doc.addEventListener('pointerdown', onDocPointerDown, true);
      doc.addEventListener('keydown', onKeyDown, true);
      doc.addEventListener('scroll', onReposition, true);
      win?.addEventListener?.('resize', onReposition);
      activeGlobalListeners += 4;
      activePopoverCleanup = () => {
        menu.removeEventListener('click', onMenuClick);
        menu.removeEventListener('input', onMenuInput);
        doc.removeEventListener('pointerdown', onDocPointerDown, true);
        doc.removeEventListener('keydown', onKeyDown, true);
        doc.removeEventListener('scroll', onReposition, true);
        win?.removeEventListener?.('resize', onReposition);
        activeGlobalListeners = Math.max(0, activeGlobalListeners - 4);
      };
    }

    function buildTooltipSizeKey(html) {
      return String(html || '').replace(/\d+(?:\.\d+)?/g, (m) => m.replace(/\d/g, '0'));
    }

    function showTooltip(ev, html) {
      if (!tooltipEl || disposed) return;
      const nextHtml = String(html ?? '');
      if (nextHtml !== lastTooltipHtml) {
        tooltipEl.innerHTML = nextHtml;
        lastTooltipHtml = nextHtml;
      }
      if (!tooltipOpen) {
        tooltipEl.classList.add('is-open');
        tooltipOpen = true;
      }
      const pad = 12;
      const vw = Number(win?.innerWidth || 1280);
      const vh = Number(win?.innerHeight || 800);
      const sig = buildTooltipSizeKey(nextHtml);
      let dims = tooltipSizeCache.get(sig);
      if (!dims) {
        const w = Number(tooltipEl.offsetWidth || 220);
        const h = Number(tooltipEl.offsetHeight || 68);
        dims = { w, h };
        if (tooltipSizeCache.size >= 256) {
          const oldestKey = tooltipSizeCache.keys().next().value;
          if (oldestKey !== undefined) tooltipSizeCache.delete(oldestKey);
        }
        tooltipSizeCache.set(sig, dims);
      }
      const { w, h } = dims;
      let x = Number(ev?.clientX || 0) + pad;
      let y = Number(ev?.clientY || 0) + pad;
      if (x + w > vw - 10) x = Number(ev?.clientX || 0) - w - pad;
      if (y + h > vh - 10) y = Number(ev?.clientY || 0) - h - pad;
      const nextTransform = `translate3d(${Math.round(Math.max(8, x))}px, ${Math.round(Math.max(8, y))}px, 0)`;
      if (nextTransform !== lastTooltipTransform) {
        tooltipEl.style.transform = nextTransform;
        lastTooltipTransform = nextTransform;
      }
    }

    function hideTooltip() {
      if (tooltipEl && tooltipOpen) {
        tooltipEl.classList.remove('is-open');
        tooltipOpen = false;
      } else if (tooltipEl) {
        tooltipEl.classList.remove('is-open');
      }
    }

    function showToast(msg) {
      if (!toastEl || disposed) return;
      toastEl.textContent = String(msg || '');
      toastEl.classList.add('is-open');
      try { clearTimeout(toastTimer); } catch { }
      toastTimer = setTimeout(() => {
        if (toastEl) toastEl.classList.remove('is-open');
        toastTimer = null;
      }, 2200);
    }

    function copyText(text, okMsg) {
      state.lastExportedMarkdown = text;
      if (onExportMarkdown) {
        try { onExportMarkdown(text); } catch { }
      }
      try {
        if (win?.navigator?.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
          Promise.resolve(win.navigator.clipboard.writeText(text)).then(
            () => showToast(okMsg),
            () => fallbackCopy(text, okMsg)
          );
          return true;
        }
      } catch { }
      return fallbackCopy(text, okMsg);
    }

    function fallbackCopy(text, okMsg) {
      try {
        const ta = doc.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        rootEl.appendChild(ta);
        if (typeof ta.select === 'function') ta.select();
        const ok = typeof doc.execCommand === 'function' ? doc.execCommand('copy') : true;
        ta.remove?.();
        showToast(ok ? okMsg : getCopy().toastCopyFail);
        return Boolean(ok);
      } catch {
        showToast(getCopy().toastCopyFail);
        return false;
      }
    }

    function resolveEffectiveLayout() {
      if (state.layoutMode === 'compact' || state.layoutMode === 'wide') {
        state.effectiveLayout = state.layoutMode;
      } else {
        const w = Number(containerEl?.clientWidth || containerEl?.getBoundingClientRect?.()?.width || win?.innerWidth || 1200);
        state.effectiveLayout = (w > 0 && w < COMPACT_BREAKPOINT_PX) ? 'compact' : 'wide';
      }
      rootEl.setAttribute('data-layout', state.effectiveLayout);
    }

    function ensureValidRefs() {
      const knownIds = new Set(state.allKnownModels.map((m) => m.id));
      state.models.forEach((m) => knownIds.add(m.id));
      state.selectedIds = state.selectedIds.filter((id) => knownIds.has(id));

      if (!state.initializedSelection && state.models.length) {
        state.initializedSelection = true;
        state.models.forEach((m) => autoSeenModelIds.add(m.id));
        if (!state.userClearedSelection) {
          state.selectedIds = state.models.map((m) => m.id);
        }
      } else if (state.initializedSelection && !state.userClearedSelection && !userModifiedSelection) {
        for (const m of state.models) {
          if (!autoSeenModelIds.has(m.id)) {
            autoSeenModelIds.add(m.id);
            if (!state.selectedIds.includes(m.id)) {
              state.selectedIds.push(m.id);
            }
          }
        }
      } else {
        for (const m of state.models) autoSeenModelIds.add(m.id);
      }

      const activeSelIds = state.selectedIds.filter((id) => Boolean(getModel(id)));
      if (!activeSelIds.length) {
        state.baselineId = null;
        return;
      }
      if (!activeSelIds.includes(state.baselineId)) state.baselineId = activeSelIds[0];
    }

    function rebuildPoolFromCurrentFilters() {
      statsCache = new WeakMap();
      const built = filterAndBuildModelPool(state.rawRecords, state.filters);
      state.models = built.models;
      state.insufficientModels = built.insufficientModels;
      state.allKnownModels = built.allKnownModels;
      state.meta = built.meta;
      ensureValidRefs();
    }

    function ingestData(recordsInput, nextFilters) {
      if (recordsInput !== undefined) {
        state.rawRecords = collectSpeedLedgerRecords(recordsInput, { localDeviceId: state.localDeviceId });
      }
      if (nextFilters && typeof nextFilters === 'object') {
        state.filters = {
          ...state.filters,
          ...nextFilters
        };
      }
      rebuildPoolFromCurrentFilters();
    }



    const clamp = n => Math.max(0, Math.min(1, n));
    let visualRange = null;
    function currentDates() {
      const { dateRange, customStart, customEnd } = state.filters;
      const { effectiveStartDate, effectiveEndDate } = state.meta;
      return { dateRange, customStart, customEnd, effectiveStartDate, effectiveEndDate };
    }

    function commitDateFilter(patch) {
      visualRange = null;
      Object.assign(state.filters, patch);
      rebuildPoolFromCurrentFilters();
      renderAll();
      onDateFilterChange?.(currentDates());
    }

    function emptyPoolHtml() {
      const copy = getCopy();
      const retained = getSelectedWithRetained();
      if (!state.models.length) {
        return `
          <div class="ag-spd-panel ag-spd-empty" data-spd-insufficient="true">
            <div style="font-size:14px; font-weight:500; color:var(--spd-text);">${escHtml(state.meta.filteredRecords > 0 ? copy.insufficientDataTitle : copy.heroEmptyTitle)}</div>
            <div style="font-size:11.5px; max-width:520px;">${escHtml(state.meta.filteredRecords > 0 ? copy.insufficientDataDesc : copy.heroEmptyDesc)}</div>
            <div class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-muted);">
              ${escHtml(copy.basisCalls)} ${state.meta.filteredRecords} · ${escHtml(copy.basisSamples)} ${state.meta.validSpeedSamples} · ${escHtml(copy.basisMissing)} ${state.meta.missingSpeedSamples}
            </div>
          </div>`;
      }
      if (retained.length && !getSelected().length) {
        return `
          <div class="ag-spd-panel ag-spd-empty" data-spd-zero-retained="true">
            <div style="font-size:13.5px; font-weight:500; color:var(--spd-text);">${escHtml(copy.pickerZeroRetained)}</div>
            <div style="font-size:11.5px; max-width:520px;">${escHtml(copy.heroEmptyDesc)}</div>
          </div>`;
      }
      return `
        <div class="ag-spd-panel ag-spd-empty" data-spd-empty-selection="true">
          <div style="font-size:13.5px; font-weight:500; color:var(--spd-text);">${escHtml(copy.emptySelectedTitle)}</div>
          <div style="font-size:11.5px; max-width:520px;">${escHtml(copy.pickerHeaderHint)}</div>
          <div style="display:flex; gap:8px; margin-top:4px; flex-wrap:wrap; justify-content:center;">
            <button type="button" class="ag-spd-btn" data-spd-act="open-picker">${escHtml(copy.openLibrary)}</button>
          </div>
        </div>`;
    }

    function renderHeader() {
      const copy = getCopy();
      const rateDesc = state.rateMode === 'e2e' ? copy.basisRateE2e : copy.basisRateStream;
      const rateSampleN = state.rateMode === 'e2e' ? state.meta.e2eRateSamples : state.meta.streamingRateSamples;
      const excludedBadge = state.meta.excludedNonLocalCount > 0
        ? `<span class="ag-spd-basis-pill" data-spd-excluded-badge="true">${escHtml(formatTemplate(copy.excludedBadge, { n: state.meta.excludedNonLocalCount }))}</span>`
        : '';
      const dedupedBadge = state.meta.dedupedCount > 0
        ? `<span class="ag-spd-basis-pill" data-spd-deduped-badge="true">${escHtml(formatTemplate(copy.dedupedBadge, { n: state.meta.dedupedCount }))}</span>`
        : '';
      const burstBadge = state.meta.burstExcludedCount > 0
        ? `<span class="ag-spd-basis-pill" data-spd-burst-badge="true">${escHtml(formatTemplate(copy.burstExcludedBadge, { n: state.meta.burstExcludedCount }))}</span>`
        : '';
      const missingBadge = state.meta.missingSpeedSamples > 0
        ? `<span class="ag-spd-basis-pill">${escHtml(copy.basisMissing)} <strong class="ag-spd-mono">${state.meta.missingSpeedSamples}</strong></span>`
        : '';

      headerEl.innerHTML = `
        <div class="ag-spd-topbar">
          <div>
            <div style="font-size:13.5px; font-weight:500; color:var(--spd-text);">${escHtml(viewLabels()[state.view])}</div>
            <div style="font-size:11px; color:var(--spd-text-muted);">${viewHint()}</div>
          </div>
          <div class="ag-spd-controls" style="display:${['leaderboard','cost','quadrant'].includes(state.view) ? 'flex' : 'none'}">
            <div class="ag-spd-seg" role="group" data-spd-rate-seg="true">
              <button type="button" class="ag-spd-seg-btn ${state.rateMode === 'streaming' ? 'is-active' : ''}" data-spd-act="rate" data-val="streaming">${escHtml(copy.rateStream)}</button>
              <button type="button" class="ag-spd-seg-btn ${state.rateMode === 'e2e' ? 'is-active' : ''}" data-spd-act="rate" data-val="e2e">${escHtml(copy.rateE2e)}</button>
            </div>
            <div class="ag-spd-seg" role="group" data-spd-stat-seg="true">
              <button type="button" class="ag-spd-seg-btn ${state.statMode === 'p50' ? 'is-active' : ''}" data-spd-act="stat" data-val="p50">${escHtml(copy.statP50)}</button>
              <button type="button" class="ag-spd-seg-btn ${state.statMode === 'mean' ? 'is-active' : ''}" data-spd-act="stat" data-val="mean">${escHtml(copy.statMean)}</button>
              <button type="button" class="ag-spd-seg-btn ${state.statMode === 'efficiency' ? 'is-active' : ''}" data-spd-act="stat" data-val="efficiency">${escHtml(copy.statEfficiency)}</button>
              <button type="button" class="ag-spd-seg-btn ${state.statMode === 'p90' ? 'is-active' : ''}" data-spd-act="stat" data-val="p90">${escHtml(copy.statP90)}</button>
            </div>
          </div>
        </div>
        <div class="ag-spd-basis-bar" data-spd-basis="true">
          <span class="ag-spd-tag ag-spd-tag-measured" data-spd-local-only="true">${escHtml(copy.localOnlyBadge)}</span>
          <span class="ag-spd-basis-pill" data-spd-local-source="true">${escHtml(copy.localSourceLabel)} <strong class="ag-spd-num">${escHtml(copy.localDesktop)} ${state.meta.filteredDesktopCount} · ${escHtml(copy.localCli)} ${state.meta.filteredCliCount}</strong></span>
          <span class="ag-spd-basis-pill" data-spd-effective-range="true">${escHtml(copy.dateRangeLabel)} <strong class="ag-spd-mono">${escHtml(state.meta.effectiveStartDate || '—')} → ${escHtml(state.meta.effectiveEndDate || '—')}</strong></span>
          <span class="ag-spd-basis-pill">${escHtml(copy.basisSamples)} <strong class="ag-spd-mono">${state.meta.validSpeedSamples}</strong> / <span class="ag-spd-mono">${state.meta.filteredRecords}</span></span>
          <span class="ag-spd-basis-pill">${escHtml(rateDesc)} <strong class="ag-spd-mono">${rateSampleN}</strong> · ${escHtml(copy.heroTtftN)} <strong class="ag-spd-mono">${state.meta.ttftMeasuredSamples}</strong></span>
          ${dedupedBadge}
          ${excludedBadge}
          ${burstBadge}
          ${missingBadge}
        </div>
      `;
    }

    function getDateAxisDays() {
      const today = state.meta.todayStr || formatLocalYmd(new Date());
      const earliest = state.meta.earliestLocalDate && state.meta.earliestLocalDate <= today
        ? state.meta.earliestLocalDate
        : addDaysYmd(today, -13);
      const spanStart = state.meta.effectiveStartDate && state.meta.effectiveStartDate < earliest
        ? state.meta.effectiveStartDate
        : earliest;
      const days = buildContinuousDays(spanStart, today);
      return days.length ? days : [today];
    }

    function syncSegmentedIndicator(segEl, immediate = false, retryDepth = 0) {
      if (!segEl || typeof segEl.querySelector !== 'function') return;
      const activeBtn = segEl.querySelector('.ag-spd-seg-btn.is-active');
      let ind = segEl.querySelector('.ag-spd-seg-indicator');
      if (!activeBtn) {
        if (ind) ind.style.opacity = '0';
        return;
      }
      const left = Number(activeBtn.offsetLeft || 0);
      const top = Number(activeBtn.offsetTop || 0);
      const width = Number(activeBtn.offsetWidth || 0);
      const height = Number(activeBtn.offsetHeight || 0);
      if (width <= 0) {
        segEl.classList.remove('has-indicator');
        if (ind) ind.style.opacity = '0';
        if (retryDepth < 3 && typeof win?.requestAnimationFrame === 'function') {
          win.requestAnimationFrame(() => syncSegmentedIndicator(segEl, true, retryDepth + 1));
        }
        return;
      }
      if (!ind) {
        ind = doc.createElement('span');
        ind.className = 'ag-spd-seg-indicator';
        ind.setAttribute('aria-hidden', 'true');
        if (typeof segEl.insertBefore === 'function') {
          segEl.insertBefore(ind, segEl.firstChild);
        } else {
          segEl.appendChild(ind);
        }
      }
      segEl.classList.add('has-indicator');
      if (immediate) {
        ind.style.transition = 'none';
      }
      ind.style.width = `${width.toFixed(1)}px`;
      if (height > 0) {
        ind.style.top = '0';
        ind.style.bottom = '';
        ind.style.height = `${height.toFixed(1)}px`;
        ind.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
      } else {
        ind.style.top = '2px';
        ind.style.bottom = '2px';
        ind.style.height = 'auto';
        ind.style.transform = `translate3d(${left.toFixed(1)}px, 0, 0)`;
      }
      ind.style.opacity = '1';
      if (immediate) {
        try { void ind.offsetWidth; } catch { }
        ind.style.transition = '';
      }
    }

    function syncAllSegmentedIndicators(immediate = false, scopeEl = rootEl) {
      if (!scopeEl || typeof scopeEl.querySelectorAll !== 'function') return;
      const attachSpdGlider = (typeof attachMagneticSegmentedGlider === 'function' && attachMagneticSegmentedGlider)
        || globalThis?.attachMagneticSegmentedGlider
        || null;
      scopeEl.querySelectorAll('.ag-spd-seg').forEach((seg) => {
        if (attachSpdGlider) attachSpdGlider(seg, '.ag-spd-seg-btn', { activePill: false });
        syncSegmentedIndicator(seg, immediate);
      });
    }



    function applyDateTrackTransforms(start, end, width) {
      const rail = dateBarEl.querySelector('.ag-spd-date-rail');
      const fill = rail.querySelector('[data-spd-date-fill]');
      const w = width || rail.getBoundingClientRect().width || rail.clientWidth;
      const x = start * w, y = end * w;
      fill.style.transform = `translate3d(${x}px, 0, 0)`;
      fill.style.width = `${Math.max(0, y-x)}px`;
      rail.querySelector('[data-spd-date-handle="start"]').style.transform = `translate3d(${x-8}px, 0, 0)`;
      rail.querySelector('[data-spd-date-handle="end"]').style.transform = `translate3d(${y-8}px, 0, 0)`;
    }

    function syncDatePresetButtons() {
      const seg = dateBarEl?.querySelector('[data-spd-date-presets]');
      if (!seg) return;
      seg.querySelectorAll('[data-spd-act="date-preset"]').forEach((btn) => {
        const active = btn.getAttribute('data-val') === state.filters.dateRange;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      syncSegmentedIndicator(seg, true);
    }


    function dateIndices(days) {
      const a = days.indexOf(state.meta.effectiveStartDate);
      const b = days.indexOf(state.meta.effectiveEndDate);
      return [Math.max(0,a), b < 0 ? days.length-1 : b];
    }

    function syncDates() {
      if (dateDragging) return;
      const days = getDateAxisDays(), last = days.length - 1;
      const [a,b] = dateIndices(days);
      const endpoints = dateBarEl.querySelectorAll('.ag-spd-date-axis span');
      for (const [i,side] of ['start','end'].entries()) {
        const index = i ? b : a;
        const handle = dateBarEl.querySelector(`[data-spd-date-handle="${side}"]`);
        handle.setAttribute('aria-valuemax', last);
        handle.setAttribute('aria-valuenow', index);
        handle.setAttribute('aria-valuetext', days[index]);
        const field = dateBarEl.querySelector(`[data-spd-date-input="${side}"]`);
        field.min = days[0];
        field.max = days[last];
        field.value = days[index];
        if (endpoints[i]) endpoints[i].textContent = i ? days[last] : days[0];
      }
      dateBarEl.querySelector('[data-spd-date-readout]').textContent = `${days[a]} → ${days[b]}`;
      applyDateTrackTransforms(...(visualRange || (last ? [a/last,b/last] : [0,1])));
      syncDatePresetButtons();
    }

    function renderDateBar() {
      clearDateDrag();
      const copy = getCopy();
      const axisDays = getDateAxisDays();
      const maxIdx = Math.max(0, axisDays.length - 1);
      const effS = state.meta.effectiveStartDate || axisDays[0];
      const effE = state.meta.effectiveEndDate || axisDays[maxIdx];
      let sIdx = axisDays.indexOf(effS);
      if (sIdx < 0) sIdx = 0;
      let eIdx = axisDays.indexOf(effE);
      if (eIdx < 0) eIdx = maxIdx;
      if (sIdx > eIdx) { const t = sIdx; sIdx = eIdx; eIdx = t; }

      const presetLabels = {
        today: copy.dateToday,
        '7d': copy.date7d,
        lastWeek: copy.dateLastWeek,
        '14d': copy.date14d,
        all: copy.dateAll
      };

      dateBarEl.innerHTML = `
        <div class="ag-spd-date-top">
          <div class="ag-spd-seg ag-spd-hstrip" role="group" data-native-scrollbar="true" data-spd-date-presets="true" data-spd-hstrip="true" aria-label="${escHtml(copy.dateRangeLabel)}">
            ${DATE_PRESETS.map((pk) => `
              <button type="button" class="ag-spd-seg-btn ${state.filters.dateRange === pk ? 'is-active' : ''}"
                data-spd-act="date-preset" data-val="${pk}" aria-pressed="${state.filters.dateRange === pk ? 'true' : 'false'}">
                ${escHtml(presetLabels[pk] || pk)}
              </button>`).join('')}
          </div>
          <div class="ag-spd-date-custom">
            <input type="date" class="ag-spd-date-input" data-spd-date-input="start" aria-label="${escHtml(copy.dateHandleStart)}" value="${escHtml(effS)}" min="${escHtml(axisDays[0])}" max="${escHtml(axisDays[maxIdx])}" />
            <span style="color:var(--spd-text-muted);">→</span>
            <input type="date" class="ag-spd-date-input" data-spd-date-input="end" aria-label="${escHtml(copy.dateHandleEnd)}" value="${escHtml(effE)}" min="${escHtml(axisDays[0])}" max="${escHtml(axisDays[maxIdx])}" />
            <button type="button" class="ag-spd-btn" style="padding:4px 10px; font-size:11px;" data-spd-act="date-apply">${escHtml(copy.dateApply)}</button>
          </div>
        </div>
        <div class="ag-spd-date-slider-wrap">
          <div class="ag-spd-date-track" data-spd-date-track="true" aria-label="${escHtml(copy.dateSliderAria)}">
            <div class="ag-spd-date-rail">
              <div class="ag-spd-date-fill" data-spd-date-fill="true"></div>
              <div class="ag-spd-date-thumb" data-spd-date-handle="start" role="slider" tabindex="0"
                aria-label="${escHtml(copy.dateHandleStart)}"
                aria-valuemin="0" aria-valuemax="${maxIdx}" aria-valuenow="${sIdx}" aria-valuetext="${escHtml(effS)}"></div>
              <div class="ag-spd-date-thumb" data-spd-date-handle="end" role="slider" tabindex="0"
                aria-label="${escHtml(copy.dateHandleEnd)}"
                aria-valuemin="0" aria-valuemax="${maxIdx}" aria-valuenow="${eIdx}" aria-valuetext="${escHtml(effE)}"></div>
            </div>
          </div>
          <div class="ag-spd-date-axis ag-spd-mono">
            <span>${escHtml(axisDays[0])}</span>
            <strong data-spd-date-readout="true" style="color:var(--spd-text);">${escHtml(effS)} → ${escHtml(effE)}</strong>
            <span>${escHtml(axisDays[maxIdx])}</span>
          </div>
        </div>
      `;
      const trackEl = dateBarEl.querySelector('[data-spd-date-track]');
      const railEl = dateBarEl.querySelector('.ag-spd-date-rail');
      const fillEl = dateBarEl.querySelector('[data-spd-date-fill]');
      const hStart = dateBarEl.querySelector('[data-spd-date-handle="start"]');
      const hEnd = dateBarEl.querySelector('[data-spd-date-handle="end"]');
      if (!trackEl || !hStart || !hEnd) return;


      const DATE_DRAG_REBUILD_THROTTLE_MS = 80;
      const begin = (mode, ev) => {
        if (dateDragging || (ev.button != null && ev.button !== 0)) return;
        const days = getDateAxisDays(), last = days.length - 1;
        if (!last) return;
        ev.preventDefault?.();
        const rect = railEl.getBoundingClientRect();
        const width = rect.width || railEl.clientWidth || 1;
        const frac = x => clamp((x - rect.left) / width);
        const orig = visualRange || dateIndices(days).map(i => i / last);
        const initial = currentDates();
        const readoutEl = dateBarEl.querySelector('[data-spd-date-readout]');
        const startInputEl = dateBarEl.querySelector('[data-spd-date-input="start"]');
        const endInputEl = dateBarEl.querySelector('[data-spd-date-input="end"]');
        const setTimer = typeof win?.setTimeout === 'function' ? win.setTimeout.bind(win) : setTimeout;
        const clearTimer = typeof win?.clearTimeout === 'function' ? win.clearTimeout.bind(win) : clearTimeout;
        let raf = null, throttleTimer = null, moved = false;
        let lastFlushTs = Date.now();
        let lastReadoutKey = '';
        let pair = orig;
        dateDragging = true;
        rootEl.classList.add('is-dragging');
        try { trackEl.setPointerCapture?.(ev.pointerId); } catch {}
        function clearThrottleTimer() {
          if (throttleTimer != null) {
            clearTimer(throttleTimer);
            throttleTimer = null;
          }
        }
        function flush(preview) {
          raf = null;
          clearThrottleTimer();
          lastFlushTs = Date.now();
          const [customStart,customEnd] = pair.map(n => days[Math.round(n * last)]);
          if (state.filters.dateRange !== 'custom' || customStart !== state.filters.customStart || customEnd !== state.filters.customEnd) {
            Object.assign(state.filters, { dateRange:'custom', customStart, customEnd });
            rebuildPoolFromCurrentFilters();
            renderContent(false);
            syncDatePresetButtons();
            if (preview) onDatePreview?.(currentDates());
          }
        }
        function scheduleThrottledPreview() {
          const [customStart, customEnd] = pair.map(n => days[Math.round(n * last)]);
          if (state.filters.dateRange === 'custom' && customStart === state.filters.customStart && customEnd === state.filters.customEnd) {
            return;
          }
          const remaining = DATE_DRAG_REBUILD_THROTTLE_MS - (Date.now() - lastFlushTs);
          if (remaining <= 0) {
            clearThrottleTimer();
            if (raf == null) raf = win.requestAnimationFrame(() => flush(true));
          } else if (throttleTimer == null) {
            throttleTimer = setTimer(() => {
              throttleTimer = null;
              if (!dateDragging) return;
              if (raf == null) raf = win.requestAnimationFrame(() => flush(true));
            }, remaining);
          }
        }
        function applyPointerVisual(e) {
          const dx = e.clientX - ev.clientX;
          if (!moved && Math.abs(dx) < (mode === 'range' ? 4 : 1)) return false;
          moved = true;
          let [a,b] = orig;
          if (mode === 'range') {
            rootEl.classList.add('is-panning-range');
            const shift = Math.max(-a,Math.min(1-b,dx / width));
            a += shift;
            b += shift;
          } else if (mode === 'start') a = Math.min(b,frac(e.clientX));
          else b = Math.max(a,frac(e.clientX));
          pair = [a,b];
          applyDateTrackTransforms(a,b,width);
          const [s,t] = pair.map(n => days[Math.round(n*last)]);
          const key = `${s}|${t}`;
          if (key !== lastReadoutKey) {
            lastReadoutKey = key;
            if (readoutEl) readoutEl.textContent = `${s} → ${t}`;
            if (startInputEl) startInputEl.value = s;
            if (endInputEl) endInputEl.value = t;
          }
          return true;
        }
        function move(e) {
          if (ev.pointerId != null && e.pointerId !== ev.pointerId) return;
          if (!applyPointerVisual(e)) return;
          scheduleThrottledPreview();
        }
        function cleanup() {
          if (raf != null) {
            win.cancelAnimationFrame(raf);
            raf = null;
          }
          clearThrottleTimer();
          try { trackEl.releasePointerCapture?.(ev.pointerId); } catch {}
          win.removeEventListener('pointermove',move,true);
          win.removeEventListener('pointerup',up,true);
          win.removeEventListener('pointercancel',up,true);
          rootEl.classList.remove('is-panning-range');
          rootEl.classList.remove('is-dragging');
          dateDragging = false;
          dateDragCleanup = null;
          activeGlobalListeners -= 3;
        }
        function up(e) {
          if (ev.pointerId != null && e.pointerId !== ev.pointerId) return;
          if (e.type === 'pointercancel') {
            cleanup();
            Object.assign(state.filters, { dateRange:initial.dateRange, customStart:initial.customStart, customEnd:initial.customEnd });
            rebuildPoolFromCurrentFilters();
            renderAll();
            onDatePreview?.(initial);
            return;
          }
          if (Number.isFinite(e.clientX)) applyPointerVisual(e);
          cleanup();
          if (!moved) {
            if (mode !== 'range') return;
            const x = frac(e.clientX ?? ev.clientX);
            const [a,b] = orig;
            pair = Math.abs(x-a) <= Math.abs(x-b) ? [x,b] : [a,x];
          }
          visualRange = pair;
          flush(false);
          syncDates();
          onDateFilterChange?.(currentDates());
        }
        win.addEventListener('pointermove',move,true);
        win.addEventListener('pointerup',up,true);
        win.addEventListener('pointercancel',up,true);
        activeGlobalListeners += 3;
        dateDragCleanup = cleanup;
      };
      for (const [el,mode] of [[hStart,'start'],[hEnd,'end'],[fillEl,'range'],[trackEl,'range']]) {
        el.addEventListener('pointerdown', e => {
          e.stopPropagation?.();
          begin(mode,e);
        });
      }
      const applyIdxPair = (a,b) => {
        const days = getDateAxisDays();
        setDateRange('custom',days[a],days[b]);
      };

      const onThumbKeyDown = (which) => (e) => {
        const axisDays = getDateAxisDays(), maxIdx = axisDays.length - 1;
        const k = e?.key;
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(k)) return;
        e.preventDefault?.();
        const step = e.shiftKey ? 7 : 1;
        const curS = Math.max(0, axisDays.indexOf(state.meta.effectiveStartDate || axisDays[0]));
        const rawE = axisDays.indexOf(state.meta.effectiveEndDate || axisDays[maxIdx]);
        const curE = rawE >= 0 ? rawE : maxIdx;
        if (which === 'start') {
          let nextS = curS;
          if (k === 'ArrowLeft') nextS = Math.max(0, curS - step);
          else if (k === 'ArrowRight') nextS = Math.min(curE, curS + step);
          else if (k === 'Home') nextS = 0;
          else if (k === 'End') nextS = curE;
          applyIdxPair(nextS, curE, false);
          dateBarEl.querySelector('[data-spd-date-handle="start"]')?.focus?.();
        } else {
          let nextE = curE;
          if (k === 'ArrowLeft') nextE = Math.max(curS, curE - step);
          else if (k === 'ArrowRight') nextE = Math.min(maxIdx, curE + step);
          else if (k === 'Home') nextE = curS;
          else if (k === 'End') nextE = maxIdx;
          applyIdxPair(curS, nextE, false);
          dateBarEl.querySelector('[data-spd-date-handle="end"]')?.focus?.();
        }
      };

      hStart.addEventListener('keydown', onThumbKeyDown('start'));
      hEnd.addEventListener('keydown', onThumbKeyDown('end'));
    }


    const $ = selector => wsEl.querySelector(selector);
    const all = selector => Array.from(wsEl.querySelectorAll(selector));
    const btn = (act, value, label, extra='') => `<button type="button" class="ag-spd-btn" data-spd-act="${act}" data-val="${escHtml(value)}" ${extra}>${escHtml(label)}</button>`;
    function segment(options, key) {
      return `<div class="ag-spd-seg">${Object.entries(options).map(([v,label]) =>
        `<button type="button" class="ag-spd-seg-btn ${state[key]===v?'is-active':''}" data-spd-act="set-opt" data-key="${key}" data-val="${v}" aria-pressed="${state[key]===v}">${label}</button>`).join('')}</div>`;
    }
    function readPresets() {
      try {
        const list = JSON.parse(win.localStorage.getItem(PRESET_KEY) || '[]');
        return list.filter(p => typeof p?.name === 'string' && Array.isArray(p.ids) && p.ids.every(id => typeof id === 'string'));
      } catch { return []; }
    }
    let presets = readPresets();
    let naming = false;
    function changePresets(next) {
      try { win.localStorage.setItem(PRESET_KEY, JSON.stringify(next)); }
      catch { showToast(getCopy().presetStorageSessionOnly); }
      presets = next;
      naming = false;
      renderDock();
      attachInteractiveBars();
    }
    function savePreset() {
      const field = dockEl.querySelector('[data-preset-name]');
      const name = field?.value.trim();
      if (!name || !state.selectedIds.length) return;
      if (presets.some(p => p.name === name)) {
        showToast(getCopy().presetNameUsed);
        return;
      }
      changePresets([...presets,{name,ids:state.selectedIds.slice()}]);
    }
    function applyPreset(key) {
      const ids = key==='all' ? state.models.map(m=>m.id) : key==='clear' ? [] : presets[key]?.ids;
      if (!ids) return;
      state.selectedIds = [...new Set(ids)];
      state.initializedSelection = true;
      state.userClearedSelection = !ids.length;
      userModifiedSelection = key !== 'all';
      if (key === 'all') state.models.forEach((m) => autoSeenModelIds.add(m.id));
      naming = false;
      renderAll();
    }
    function customPresets() {
      const copy = getCopy();
      const pills = presets.map(({name,ids},i) => {
        const active = ids.length===state.selectedIds.length && ids.every(id=>state.selectedIds.includes(id));
        return `<span class="ag-spd-chip ${active?'is-match':''}">
          <button class="ag-spd-chip-x" style="color:inherit;width:auto" type="button" aria-pressed="${active}" data-spd-act="preset" data-val="${i}">${escHtml(name)}</button>
          <button type="button" class="ag-spd-chip-x" data-spd-act="delete-preset" data-val="${i}" aria-label="${escHtml(copy.presetDelete)} ${escHtml(name)}">×</button></span>`;
      }).join('');
      const prompt = copy.presetNamePlaceholder;
      return pills + (naming ? `<div class="ag-spd-inline ag-spd-enter"><input class="ag-spd-input" data-preset-name="true" aria-label="${escHtml(prompt)}" placeholder="${escHtml(prompt)}" maxlength="45">
        ${btn('save-preset','',copy.presetSave)}${btn('cancel-preset','',copy.presetCancel)}</div>` :
        btn('new-preset','',copy.presetNewBtn,state.selectedIds.length?'':'disabled'));
    }

    function renderDock() {
      const copy = getCopy();
      const retained = getSelectedWithRetained();
      const totalAvail = state.models.length;
      const pickerLabel = retained.length
        ? formatTemplate(copy.pickerTriggerFmt, { sel: retained.length, total: Math.max(totalAvail, retained.length) })
        : copy.pickerTriggerEmpty;

      const chipsHtml = !retained.length
        ? `<span style="font-size:11px; color:var(--spd-text-muted); padding:2px 0;">${escHtml(copy.poolEmptyHint)}</span>`
        : retained.map(({ model: m, hasSample }) => {
          const isBase = hasSample && m.id === state.baselineId;
          const zeroTag = !hasSample ? ` · ${copy.pickerNoSample}` : '';
          return `
            <span class="ag-spd-chip ${isBase ? 'is-base' : ''} ${!hasSample ? 'is-zero' : ''}" data-spd-chip="${escHtml(m.id)}">
              <span class="ag-spd-dot" style="background:${m.color}; color:${m.color};"></span>
              <span style="cursor:${hasSample ? 'pointer' : 'default'};" ${hasSample ? `data-spd-act="baseline" data-val="${escHtml(m.id)}" title="${escHtml(copy.setBaselineTip)}"` : `title="${escHtml(copy.pickerZeroRetained)}"`}>${escHtml(formatModelFullLabel(m, copy))}${isBase ? ' · 1.00×' : ''}${escHtml(zeroTag)}</span>
              <button type="button" class="ag-spd-chip-x" data-spd-act="toggle-model" data-val="${escHtml(m.id)}" title="${escHtml(copy.removeModelTip)}">✕</button>
            </span>`;
        }).join('');

      dockEl.innerHTML = `
        <div class="ag-spd-dock-top">
          <div class="ag-spd-dock-actions">
            <button type="button" class="ag-ph-select-trigger ag-spd-select-trigger"
              data-spd-act="open-picker"
              data-spd-picker-trigger="true"
              aria-haspopup="dialog"
              aria-expanded="${activePopoverType === 'picker' ? 'true' : 'false'}"
              aria-label="${escHtml(copy.pickerHeaderHint)}"
              style="min-width:172px;">
              <span class="ag-ph-select-label">${escHtml(pickerLabel)}</span>
              ${CARET_SVG_HTML}
            </button>
            <span data-spd-pool-badge="true" class="ag-spd-mono" style="font-size:10.5px; padding:2px 7px; border-radius:5px; background:rgba(16,185,129,0.15); color:#10B981;">${escHtml(copy.poolSelectedPrefix)} ${retained.length} ${escHtml(copy.poolSelectedSuffix)}</span>
            ${customPresets()}
          </div>
          <div class="ag-spd-dock-actions">
            <button type="button" class="ag-spd-btn" data-spd-act="preset" data-val="all">${escHtml(copy.presetAll)} · ${totalAvail}</button>
            <button type="button" class="ag-spd-btn" data-spd-act="preset" data-val="clear" style="color:var(--spd-text-sec);">${escHtml(copy.presetClear)}</button>
          </div>
        </div>
        <div class="ag-spd-chips ag-spd-hstrip" data-native-scrollbar="true" data-spd-chips="true" data-spd-hstrip="true">${chipsHtml}</div>
      `;
      if (activePopoverType === 'picker' && activePopoverEl) {
        const nextTrig = dockEl.querySelector('[data-spd-picker-trigger]');
        if (nextTrig) activePopoverTrigger = nextTrig;
      }
    }
    function attachInteractiveBars() {
      const liveStrips = Array.from(rootEl.querySelectorAll('[data-spd-hstrip]'));
      pruneDetachedStripEntries(new Set(liveStrips));
      const liveBars = Array.from(rootEl.querySelectorAll('[data-spd-readout-bar]'));
      pruneDetachedReadoutEntries(new Set(liveBars));
      liveStrips.forEach((el) => bindDragScrollStrip(el));
      liveBars.forEach((el) => bindReadoutBar(el));
    }

    function setBaseline(id) {
      if (!getModel(id)) return;
      if (!state.selectedIds.includes(id)) {
        state.selectedIds.push(id);
        state.userClearedSelection = false;
      }
      state.baselineId = id;
      ensureValidRefs();
      showToast(formatTemplate(getCopy().toastBaselineSet, { name: formatModelShortLabel(getModel(id), getCopy()) }));
      renderAll();
    }

    function toggleModel(id, opts = {}) {
      userModifiedSelection = true;
      const idx = state.selectedIds.indexOf(id);
      if (idx >= 0) {
        state.selectedIds.splice(idx, 1);
        if (!state.selectedIds.length) state.userClearedSelection = true;
      } else if (getKnownModel(id)) {
        state.selectedIds.push(id);
        state.userClearedSelection = false;
      }
      ensureValidRefs();
      renderAll({ preservePicker: Boolean(opts.keepPickerOpen) });
    }

    function setDateRange(dateRange, customStart = '', customEnd = '') {
      commitDateFilter({
        dateRange: String(dateRange || 'all'),
        customStart: dateRange === 'custom' ? String(customStart || '') : '',
        customEnd: dateRange === 'custom' ? String(customEnd || '') : ''
      });
    }

    function openModelPicker() {
      const trig = dockEl?.querySelector('[data-spd-picker-trigger]');
      if (trig) openModelPickerPopover(trig);
    }



    function viewLabels() {
      const copy = getCopy();
      return {
        leaderboard: copy.viewLeaderboard,
        quadrant: copy.viewQuadrant,
        cost: copy.viewCost,
        crossover: copy.viewCrossover,
        agent: copy.viewAgent,
        reasoning: copy.viewReasoning,
        matrix: copy.viewMatrix,
        ctxscale: copy.viewCtxscale
      };
    }
    function viewHint() {
      const copy = getCopy();
      return {
        leaderboard: copy.hintLeaderboard,
        quadrant: copy.hintQuadrant,
        cost: copy.hintCost,
        crossover: copy.hintCrossover,
        agent: copy.hintAgent,
        reasoning: copy.hintReasoning,
        matrix: copy.hintMatrix,
        ctxscale: copy.hintCtxscale
      }[state.view];
    }
    const name = m => escHtml(formatModelFullLabel(m,getCopy()));
    const dot = (m,rank='') => `<span class="ag-spd-name" style="--c:${m.color}">${rank?`<em>${rank}</em>`:''}<i></i>${name(m)}</span>`;
    const fmt = (n,d=1,u='') => Number.isFinite(n) ? n.toFixed(d)+u : '—';
    const seconds = n => fmt(n,2,' s');
    const money = n => (n == null || !Number.isFinite(n) || n < 0) ? getCopy().costUnpriced : n===0 ? getCopy().costFree : '$'+Number(n.toPrecision(4));
    const note = label => `<div class="ag-spd-note">${label}</div>`;
    const empty = () => `<div class="ag-spd-empty">${escHtml(getCopy().insufficientDataTitle)}</div>`;
    const maxOf = values => Math.max(0,...values.filter(Number.isFinite)) || 1;
    const clampBarPct = pct => {
      const n = Number(pct);
      if (!Number.isFinite(n) || n <= 0) return 3.5;
      return Math.max(3.5, Math.min(100, n));
    };
    const bar = (pct, color, from=0) => {
      if (!Number.isFinite(pct) || pct <= 0) {
        return `<div class="ag-spd-bar-track" data-bar-empty="true" style="cursor:default"></div>`;
      }
      const safePct = clampBarPct(pct);
      return `<div class="ag-spd-bar-track" style="cursor:default"><div class="ag-spd-bar-fill" style="--c:${color};--left:${from}%;--right:${Number((100-safePct).toFixed(3))}%"></div></div>`;
    };
    const metric = (title,value,chart='') => `<div><small>${title}</small><b>${value}</b>${chart}</div>`;
    const row = (m,cells) => `<div class="ag-spd-line" style="--cols:${cells.length}">${dot(m)}${cells.join('')}</div>`;
    const reduced = () => win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const animate = (el, frames) => {
      if (!reduced()) el.animate?.(frames,{duration:260,easing:'cubic-bezier(.23,1,.32,1)'});
    };
    function positionMap() {
      return new Map(all('[data-row]').map(el=>[el.getAttribute('data-row'),el.getBoundingClientRect().top]));
    }
    function reorder(before) {
      for (const el of all('[data-row]')) {
        const old = before.get(el.getAttribute('data-row'));
        if (old!=null) {
          const dy = old - el.getBoundingClientRect().top;
          if (dy) animate(el,[{transform:`translateY(${dy}px)`},{transform:'none'}]);
        }
      }
    }
    function buildRows() {
      return getSelected().map(m => {
        const samples = detail(m);
        const st = getStats(m);
        const econ = computeEconomics(m.samples || samples);
        const efficiency = median(samples.filter(s=>s.streamingTps>0 && s.ttftSec!=null)
          .map(s=>500/(s.ttftSec+500/s.streamingTps)));
        return { m, samples, st, econ, efficiency, cost:econ.cost, count:sum(m.samples,s=>s.bucketWeight || 1),
          speed:state.statMode==='efficiency' ? efficiency : st.speedN ? pickStat(st.tps,state.statMode) : null,
          ttft:st.ttftN ? pickStat(st.ttft,state.statMode) : null };
      });
    }
    const sortedBy = (rows,key) => rows.slice().sort((a,b) =>
      a[key]==null ? Number(b[key]!=null) : b[key]==null ? -1 : (a[key]-b[key]) * (['ttft','cost'].includes(key)?1:-1));
    function exportMarkdown() {
      const rows = sortedBy(buildRows(),state.heroSort);
      if (!rows.length) return '';
      const md = buildScorecardMarkdown(rows,{...state.meta,lang:state.lang,rateMode:state.rateMode});
      copyText(md,getCopy().toastCopiedMd);
      return md;
    }
    const fills = new Map();
    function renderLeaderboard(rows) {
      if (!Array.isArray(rows) || !rows.length || !rows.some((r) => (r.st?.speedN > 0) || (r.st?.ttftN > 0))) {
        clearReadoutCleanups();
        wsEl.innerHTML = emptyPoolHtml();
        return;
      }
      const copy = getCopy();
      const labels = {
        speed: copy.sortFastestOutput,
        ttft: copy.sortFastestTtft,
        cost: copy.sortLowestCost,
        efficiency: copy.sortEfficiency,
        count: copy.sortMostSamples
      };
      const options = Object.entries(labels).map(([value, label]) => ({ value, label }));
      const keys = ['speed', 'ttft', 'cost', 'count'];
      const units = ['tok/s', 's', 'USD', ''];
      const names = [
        state.statMode === 'efficiency' ? '500 tok · ' + labels.efficiency : state.rateMode === 'e2e' ? copy.rateE2e : copy.rateStream,
        'TTFT · s',
        'USD / 1M out',
        copy.colSamples
      ];
      const maxima = keys.map((key) => maxOf(rows.map((r) => (Number.isFinite(r[key]) && r[key] >= 0 ? r[key] : null))));
      const format = (k, v) => (
        k === 'cost'
          ? money(v)
          : k === 'ttft'
            ? seconds(v)
            : k === 'speed'
              ? fmt(v, 1, ' tok/s')
              : (Number.isFinite(v) ? String(v) : '0')
      );

      let heroRoot = wsEl.querySelector('[data-spd-hero="true"]');
      if (!heroRoot) {
        wsEl.innerHTML = `<div data-spd-hero="true" class="ag-spd-stack">`
          + `<div data-spd-archive-slot="true"></div>`
          + `<div class="ag-spd-kpis" data-spd-kpis="true"></div>`
          + `<div class="ag-spd-inline" data-spd-hero-toolbar="true">`
          + renderStandardSelectTriggerHtml({ act: 'sort', value: state.heroSort, label: labels[state.heroSort] || labels.speed, extraAttr: 'data-spd-hero-sort="true"', minWidth: '142px' })
          + `<div class="ag-spd-note" data-spd-eff-note="true"></div>`
          + btn('export-md', '', copy.btnExportMarkdown, 'data-spd-export-btn="true" style="margin-left:auto"')
          + `</div>`
          + `<div data-spd-lines="true"></div>`
          + `</div>`;
        heroRoot = wsEl.querySelector('[data-spd-hero="true"]');
      }

      const archiveSlot = heroRoot.querySelector('[data-spd-archive-slot]');
      const showArchive = rows.some((r) => r.count > r.samples.length);
      if (archiveSlot) {
        const nextArchHtml = showArchive ? note(copy.archiveBucketNote) : '';
        if (archiveSlot._lastHtml !== nextArchHtml) {
          archiveSlot.innerHTML = nextArchHtml;
          archiveSlot._lastHtml = nextArchHtml;
        }
      }

      const kpisHost = heroRoot.querySelector('[data-spd-kpis]') || heroRoot.querySelector('.ag-spd-kpis');
      const existingKpiCards = new Map();
      if (kpisHost) {
        for (const c of Array.from(kpisHost.querySelectorAll('[data-spd-kpi-card]'))) {
          existingKpiCards.set(c.getAttribute('data-spd-kpi-card'), c);
        }
      }
      keys.forEach((k, i) => {
        if (!kpisHost) return;
        const best = sortedBy(rows, k)[0] || null;
        const kpiAttr = k === 'count' ? 'calls' : k;
        const titleText = k === 'count' ? names[i] : labels[k];
        const valText = format(k, k === 'count' ? sum(rows, (r) => r.count) : (best ? best[k] : null));
        const subHtml = k === 'count'
          ? escHtml(`${rows.length} ${copy.unitModelsCount}`)
          : (best && best[k] != null && Number.isFinite(best[k]) ? dot(best.m) : '—');
        let cardEl = existingKpiCards.get(k);
        if (!cardEl) {
          cardEl = doc.createElement('div');
          cardEl.className = 'ag-spd-card';
          cardEl.setAttribute('data-spd-kpi-card', k);
          cardEl.innerHTML = `<span data-spd-kpi-title="true"></span>`
            + `<strong data-spd-kpi-${kpiAttr}="true"></strong>`
            + `<span data-spd-kpi-sub="true"></span>`;
          kpisHost.appendChild(cardEl);
        }
        const tNode = cardEl.querySelector('[data-spd-kpi-title]');
        if (tNode && tNode.textContent !== titleText) tNode.textContent = titleText;
        const vNode = cardEl.querySelector(`[data-spd-kpi-${kpiAttr}]`);
        if (vNode && vNode.textContent !== valText) vNode.textContent = valText;
        const sNode = cardEl.querySelector('[data-spd-kpi-sub]');
        if (sNode && sNode._lastHtml !== subHtml) {
          sNode.innerHTML = subHtml;
          sNode._lastHtml = subHtml;
        }
      });

      const sortTrigger = heroRoot.querySelector('[data-spd-hero-sort]');
      if (sortTrigger) {
        const sortLblText = labels[state.heroSort] || labels.speed;
        sortTrigger.setAttribute('data-value', state.heroSort);
        sortTrigger.setAttribute('aria-label', sortLblText);
        sortTrigger.title = sortLblText;
        const sortLblEl = sortTrigger.querySelector('.ag-ph-select-label');
        if (sortLblEl && sortLblEl.textContent !== sortLblText) sortLblEl.textContent = sortLblText;
        registerSelectTrigger(sortTrigger, options, state.heroSort, (value) => {
          state.heroSort = value;
          renderWorkspace(false);
          lastRenderedPollSig = buildCurrentPollSig();
        });
      }
      const effNoteEl = heroRoot.querySelector('[data-spd-eff-note]');
      if (effNoteEl && effNoteEl.textContent !== copy.efficiencyBarNote) {
        effNoteEl.textContent = copy.efficiencyBarNote;
      }
      const exportBtnEl = heroRoot.querySelector('[data-spd-export-btn]');
      if (exportBtnEl && exportBtnEl.textContent !== copy.btnExportMarkdown) {
        exportBtnEl.textContent = copy.btnExportMarkdown;
      }

      const linesHost = heroRoot.querySelector('[data-spd-lines]') || heroRoot.children[heroRoot.children.length - 1];
      const existingRows = new Map();
      for (const el of Array.from(linesHost.querySelectorAll('[data-row]'))) {
        existingRows.set(el.getAttribute('data-row'), el);
      }

      const baseline = rows.find((r) => r.m.id === state.baselineId)?.speed;
      const ordered = sortedBy(rows, state.heroSort);
      const keepIds = new Set();

      ordered.forEach((r, i) => {
        const rowId = r.m.id;
        keepIds.add(rowId);
        let lineEl = existingRows.get(rowId);
        if (!lineEl) {
          lineEl = doc.createElement('div');
          lineEl.className = 'ag-spd-line';
          lineEl.setAttribute('data-row', rowId);
          const cellsInit = keys.map((k) => (
            `<div data-spd-cell="${k}">`
            + `<small data-spd-cell-head="true"><strong data-spd-cell-val="true"></strong><span data-spd-cell-meta="true"></span></small>`
            + `<div class="ag-spd-bar-track" tabindex="0" data-spd-readout-bar="true">`
            + `<div class="ag-spd-bar-cursor"></div>`
            + `</div></div>`
          )).join('');
          lineEl.innerHTML = `<div data-spd-row-lead="true"><div data-spd-row-dot="true"></div><div class="ag-spd-note" data-spd-row-note="true"></div></div>${cellsInit}`;
        }
        lineEl.setAttribute('data-series', rowId);
        lineEl.style.setProperty('--c', r.m.color);

        const dotHost = lineEl.querySelector('[data-spd-row-dot]');
        const dotHtml = dot(r.m, '#' + (i + 1));
        if (dotHost && dotHost._lastHtml !== dotHtml) {
          dotHost.innerHTML = dotHtml;
          dotHost._lastHtml = dotHtml;
        }
        const noteHost = lineEl.querySelector('[data-spd-row-note]');
        const noteText = `${copy.heroSpeedN} ${r.st.speedN} · TTFT ${r.st.ttftN} · ${copy.labelPriced} ${r.econ.pricedN}`;
        if (noteHost && noteHost.textContent !== noteText) {
          noteHost.textContent = noteText;
        }

        const modelFullLabel = formatModelFullLabel(r.m, copy);
        const sampleCounts = [r.st.speedN, r.st.ttftN, r.econ.pricedN, r.count];

        keys.forEach((k, j) => {
          const cellEl = lineEl.querySelector(`[data-spd-cell="${k}"]`);
          if (!cellEl) return;
          const rawVal = r[k];
          const hasMeasured = rawVal !== null && rawVal !== undefined && Number.isFinite(rawVal) && rawVal >= 0 && (k === 'count' ? rawVal > 0 : true);
          const denom = Number.isFinite(maxima[j]) && maxima[j] > 0 ? maxima[j] : 1;
          const pct = hasMeasured ? clampBarPct((100 * rawVal) / denom) : 0;
          const rightPct = hasMeasured ? `${Number((100 - pct).toFixed(3))}%` : '100%';
          const valueText = format(k, rawVal);
          const multLabel = (k === 'speed' && baseline && r.speed && Number.isFinite(r.speed / baseline))
            ? fmt(r.speed / baseline, 2, '×')
            : '';
          const metaText = multLabel ? `${names[j]} ${multLabel}` : `${names[j]} `;

          const valEl = cellEl.querySelector('[data-spd-cell-val]');
          if (valEl && valEl.textContent !== valueText) valEl.textContent = valueText;
          const metaEl = cellEl.querySelector('[data-spd-cell-meta]');
          if (metaEl && metaEl.textContent !== metaText) metaEl.textContent = metaText;

          const trackEl = cellEl.querySelector('[data-spd-readout-bar]');
          if (!trackEl) return;
          trackEl.setAttribute('data-scale-max', String(denom));
          trackEl.setAttribute('data-unit', units[j]);
          trackEl.setAttribute('data-model-label', modelFullLabel);
          trackEl.setAttribute('data-metric-name', names[j]);
          trackEl.setAttribute('data-actual-text', valueText);
          trackEl.setAttribute('data-sample-text', `n = ${sampleCounts[j]}`);
          trackEl.setAttribute('data-fill-pct', hasMeasured ? String(Number(pct.toFixed(2))) : '0');

          const fillKey = `${rowId}:${k}`;
          let fillEl = trackEl.querySelector('[data-fill]');
          if (hasMeasured) {
            trackEl.removeAttribute('data-bar-empty');
            if (!fillEl) {
              fillEl = doc.createElement('div');
              fillEl.className = 'ag-spd-bar-fill';
              fillEl.setAttribute('data-fill', fillKey);
              const cursorNode = trackEl.querySelector('.ag-spd-bar-cursor');
              if (cursorNode && typeof trackEl.insertBefore === 'function') trackEl.insertBefore(fillEl, cursorNode);
              else trackEl.appendChild(fillEl);
            } else if (fillEl.getAttribute('data-fill') !== fillKey) {
              fillEl.setAttribute('data-fill', fillKey);
            }
            fillEl.style.setProperty('--c', r.m.color);
            fillEl.style.setProperty('--right', rightPct);
            const prevEnd = fills.get(fillKey);
            if (prevEnd !== rightPct) {
              const clip = (n) => `inset(0 ${n} 0 0 round 9px)`;
              animate(fillEl, [{ clipPath: clip(prevEnd || '100%') }, { clipPath: clip(rightPct) }]);
              fills.set(fillKey, rightPct);
            }
          } else {
            trackEl.setAttribute('data-bar-empty', 'true');
            if (fillEl) {
              fillEl.remove();
            }
            fills.delete(fillKey);
          }
        });

        const curAtPos = linesHost.children[i] || null;
        if (curAtPos !== lineEl) {
          if (typeof linesHost.insertBefore === 'function') linesHost.insertBefore(lineEl, curAtPos);
          else linesHost.appendChild(lineEl);
        }
      });

      for (const [oldId, oldEl] of existingRows.entries()) {
        if (!keepIds.has(oldId)) {
          oldEl.remove();
          for (const k of keys) fills.delete(`${oldId}:${k}`);
        }
      }
      if (fills.size > 512) {
        for (const fk of Array.from(fills.keys())) {
          const sepIdx = fk.lastIndexOf(':');
          const mid = sepIdx > 0 ? fk.slice(0, sepIdx) : fk;
          if (!keepIds.has(mid)) fills.delete(fk);
        }
      }
    }



    const series = m => `data-series="${escHtml(m.id)}" style="--c:${m.color}"`;
    let tips = new Map(), pinned = null;
    function legend(rows,describe) {
      return `<div class="ag-spd-legend" data-spd-legend="true">${rows.map(r=>{
        const msg = describe(r);
        tips.set(r.m.id,`<b>${name(r.m)}</b>${note(msg)}`);
        return `<button type="button" class="ag-spd-btn" ${series(r.m)} aria-pressed="false">${dot(r.m)}${r.badge||''}</button>`;
      }).join('')}</div>`;
    }
    function spotlight(id,e) {
      for (const node of all('[data-series]')) {
        const lit = node.getAttribute('data-series')===id;
        node.classList.toggle('is-lit',lit);
        node.classList.toggle('is-muted',Boolean(id && !lit));
        if (node.tagName.toLowerCase()==='button' || node.getAttribute('role')==='button' || node.hasAttribute('data-msc-standing-id')) {
          node.setAttribute('aria-pressed',String(lit && id===pinned));
        }
      }
      if (tips.has(id)) showTooltip(e,tips.get(id));
      else hideTooltip();
    }

    function plot(host,height=355) {
      host.style.height = height + 'px';
      const w = host.getBoundingClientRect().width || host.clientWidth || 900;
      const h = height, l = 64, r = w-32, t = 32, b = h-43;
      const x = f=>l+f*(r-l), y = f=>b-f*(b-t);
      const ticks = [0,.25,.5,.75,1];
      const line = (x1,y1,x2,y2,extra='')=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--spd-border-hover)" ${extra}/>`;
      const label = (a,c,text,anchor='middle')=>`<text x="${a}" y="${c}" text-anchor="${anchor}">${escHtml(text)}</text>`;
      function draw(xLabels,yLabels,unit,caption,body) {
        const grid = xLabels.map((s,i)=>{
          const px=x(i/(xLabels.length-1));
          return line(px,t,px,b)+label(px,b+18,s);
        }).join('') + ticks.map(f=>line(l,y(f),r,y(f))+label(l-10,y(f)+4,yLabels(f),'end')).join('');
        host.innerHTML = `<svg class="ag-spd-chart" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escHtml(caption+' · '+unit)}">
          ${grid}${label(l,16,unit,'start')}${label(w/2,h-3,caption)}${body}</svg>`;
      }
      return {w,h,l,r,t,b,x,y,line,label,ticks,draw};
    }
    function axis(values) {
      const a = sortedNumbers(values);
      const max = maxOf(a)*1.08;
      const pivot = median(a.filter(n=>n>0)) || max;
      const skew = max>3*pivot;
      const scale = n=>skew ? Math.log1p(n/pivot)/Math.log1p(max/pivot) : n/max;
      const tick = f=>Number((skew?pivot*Math.expm1(f*Math.log1p(max/pivot)):f*max).toPrecision(3));
      return {scale,tick,skew};
    }
    function renderFrontier(rows,cost) {
      const copy = getCopy();
      const key = cost?'cost':'ttft';
      const valid = rows.filter(r=>r.speed!=null && r[key]!=null).sort((a,b)=>a[key]-b[key] || b.speed-a.speed);
      const ax=axis(valid.map(r=>r[key])), ay=axis(valid.map(r=>r.speed));
      const frontier = valid.filter(r=>!valid.some(q=>q[key]<=r[key] && q.speed>=r.speed && (q[key]<r[key] || q.speed>r.speed)));
      rows.forEach(r=>r.badge=frontier.includes(r)?' ◆':'');
      const describe = r=>`${fmt(r.speed,1,' tok/s')} · ${cost ? money(r.cost) : seconds(r.ttft)} · n = ${cost?r.econ.pricedN:r.st.speedN}`;
      wsEl.innerHTML=`<div class="ag-spd-split"><div><div data-plot="true"></div>${legend(rows,describe)}</div>
        <div><b style="color:var(--accent)">◆ ${copy.paretoFrontier}</b>
        ${[...frontier,...rows.filter(r=>!frontier.includes(r))].map(r=>`<div class="ag-spd-mini" ${series(r.m)}>${dot(r.m)}${note(describe(r))}</div>`).join('')}</div></div>`;
      const host=$('[data-plot]');
      if (!valid.length) { host.innerHTML=empty(); return; }
      const {x,y,l,r,t,b,line,label,ticks,draw}=plot(host,420);
      const px=q=>x(ax.scale(q[key])), py=q=>y(ay.scale(q.speed));
      const maxN=maxOf(valid.map(q=>q.count));
      const path=frontier.map((q,i)=>`${i?'L':'M'}${px(q)} ${py(q)}`).join(' ');
      const points=valid.map(q=>{
        const radius=5+8*Math.sqrt(q.count/maxN);
        return `<g ${series(q.m)} fill="${q.m.color}"><circle cx="${px(q)}" cy="${py(q)}" r="${radius+6}" opacity=".16"/>
          <circle cx="${px(q)}" cy="${py(q)}" r="${radius}" stroke="var(--spd-canvas)" stroke-width="2"/></g>`;
      }).join('');
      const tail=copy.axisTailCompressed;
      draw(ticks.map(ax.tick),ay.tick,'tok/s'+(ay.skew?tail:''),(cost?'USD / 1M out':'TTFT · s')+(ax.skew?tail:''),
        `<rect x="${l}" y="${t}" width="${x(.5)-l}" height="${y(.5)-t}" fill="#10b981" opacity=".045"/>
        ${line(l,y(.5),r,y(.5),'stroke-dasharray="4 4"')+line(x(.5),t,x(.5),b,'stroke-dasharray="4 4"')}
        ${label(l+8,t+17,cost?copy.quadrantLowCostFast:copy.quadrantLowLatencyFast,'start')}
        <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="6 5"/>${points}`);
    }

    function slider(key,title,min,max,step,unit,extraClass='') {
      return `<div class="ag-spd-inline ${extraClass}" data-range-wrap="${key}"><b>${title}</b><span>${min}</span><input type="range" class="ag-spd-range ag-msc-race-range" aria-label="${title}" data-range-key="${key}" min="${min}" max="${max}" step="${step}" value="${state[key]}"><span>${max}</span><output data-range-out="${key}"></output>${unit}</div>`;
    }
    function connectSlider(key,render,opts={}) {
      const input = $(`[data-range-key="${key}"]`);
      const outEl = $(`[data-range-out="${key}"]`) || $('output');
      const minVal = Number(input.getAttribute('min'));
      const maxVal = Number(input.getAttribute('max'));
      const span = Math.max(1e-6, maxVal - minVal);
      const formatOut = typeof opts.formatOutput === 'function'
        ? opts.formatOutput
        : (v => key === 'agentMin' ? (v <= 1 ? getCopy().sliderAll : `≥ ${v}`) : String(v));
      const snapVal = typeof opts.transformValue === 'function' ? opts.transformValue : (v => v);

      const syncVisual = (rawValue, displayValue) => {
        const clampedRaw = Math.max(minVal, Math.min(maxVal, Number(rawValue)));
        const pct = Math.max(0, Math.min(100, ((clampedRaw - minVal) / span) * 100));
        const pctCss = `${Number(pct.toFixed(3))}%`;
        input.style.setProperty('--pct', pctCss);
        input.style.setProperty('--ag-range-pct', pctCss);
        input.setAttribute?.('data-ag-range-enhanced', 'true');
        if (outEl) outEl.textContent = formatOut(displayValue);
      };

      let dragActive = false;
      let winUpBound = false;
      let activePointerId = null;
      const unbindWin = () => {
        if (!winUpBound) return;
        winUpBound = false;
        win?.removeEventListener?.('pointermove', onPointerMove, true);
        win?.removeEventListener?.('pointerup', onEndDrag, true);
        win?.removeEventListener?.('pointercancel', onEndDrag, true);
        win?.removeEventListener?.('blur', onEndDrag);
        activeGlobalListeners = Math.max(0, activeGlobalListeners - 4);
      };
      const onEndDrag = (ev) => {
        if (ev && (ev.type === 'pointerup' || ev.type === 'pointercancel') && activePointerId !== null && ev.pointerId != null && ev.pointerId !== activePointerId) {
          return;
        }
        unbindWin();
        activePointerId = null;
        if (!dragActive) return;
        dragActive = false;
        rangeDragging = false;
        const finalVal = snapVal(Number(input.value));
        input.value = String(finalVal);
        state[key] = finalVal;
        syncVisual(finalVal, finalVal);
        if (typeof opts.onCommit === 'function') opts.onCommit(finalVal);
      };
      const onPointerMove = (e) => {
        if (!dragActive) return;
        if (e && e.isTrusted !== false && e.pointerType === 'mouse' && e.buttons === 0) {
          onEndDrag(e);
        }
      };
      const onLostPointerCapture = () => {
        onEndDrag();
      };
      const onPointerDown = (e) => {
        if (e && e.button !== undefined && e.button !== 0) return;
        dragActive = true;
        rangeDragging = true;
        activePointerId = e?.pointerId != null ? e.pointerId : null;
        if (!winUpBound) {
          winUpBound = true;
          win?.addEventListener?.('pointermove', onPointerMove, true);
          win?.addEventListener?.('pointerup', onEndDrag, true);
          win?.addEventListener?.('pointercancel', onEndDrag, true);
          win?.addEventListener?.('blur', onEndDrag);
          activeGlobalListeners += 4;
        }
      };

      const update = (value, meta = {}) => {
        const clamped = Math.max(minVal, Math.min(maxVal, Number(value)));
        const nextVal = snapVal(clamped);
        state[key] = nextVal;
        if (meta.fromInput !== true) {
          input.value = String(nextVal);
        }
        syncVisual(meta.fromInput ? clamped : nextVal, nextVal);
        render(nextVal, { fromInput: Boolean(meta.fromInput), dragging: dragActive, rawValue: clamped });
      };

      const onInput = () => update(Number(input.value), { fromInput: true });
      const onChange = () => {
        const finalVal = snapVal(Number(input.value));
        state[key] = finalVal;
        input.value = String(finalVal);
        syncVisual(finalVal, finalVal);
        if (typeof opts.onCommit === 'function') opts.onCommit(finalVal);
        else render(finalVal, { fromInput: false, dragging: false, rawValue: finalVal });
      };

      input.addEventListener('pointerdown', onPointerDown);
      input.addEventListener('pointermove', onPointerMove);
      input.addEventListener('pointercancel', onEndDrag);
      input.addEventListener('lostpointercapture', onLostPointerCapture);
      input.addEventListener('input', onInput);
      input.addEventListener('change', onChange);
      rangeDragCleanups.push(() => {
        input.removeEventListener('pointerdown', onPointerDown);
        input.removeEventListener('pointermove', onPointerMove);
        input.removeEventListener('pointercancel', onEndDrag);
        input.removeEventListener('lostpointercapture', onLostPointerCapture);
        input.removeEventListener('input', onInput);
        input.removeEventListener('change', onChange);
        unbindWin();
        activePointerId = null;
        if (dragActive) {
          dragActive = false;
          rangeDragging = false;
        }
      });

      const initVal = Math.max(minVal, Math.min(maxVal, snapVal(state[key])));
      update(initVal, { fromInput: false });
      const enhanceFn = (typeof enhanceRangeSliders === 'function' && enhanceRangeSliders)
        || globalThis?.enhanceRangeSliders
        || null;
      if (enhanceFn) {
        try { enhanceFn(input); } catch { }
      }
      return update;
    }

    let startRace = null;
    function toggleWaterfallRace() { startRace?.(); }
    function renderRace(rows) {
      const copy = getCopy();
      const MIN_TOK = 50;
      const MAX_TOK = 4000;
      const SPAN_TOK = MAX_TOK - MIN_TOK;
      const FULL_RACE_MS = 5600;
      const MIN_PARTIAL_RACE_MS = 2400;

      const racers = rows.map(r => {
        const primary = [];
        const fallbackE2e = [];
        for (const s of r.samples) {
          const ttftVal = pickTtft(s);
          if (ttftVal == null) continue;
          const rate = pickRate(s, state.rateMode);
          if (rate != null && rate > 0) {
            primary.push({ rate, ttft: ttftVal });
          } else if (state.rateMode !== 'e2e') {
            const e2eRate = pickRate(s, 'e2e');
            if (e2eRate != null && e2eRate > 0) {
              fallbackE2e.push({ rate: e2eRate, ttft: ttftVal });
            }
          }
        }
        const active = primary.length ? primary : fallbackE2e;
        return {
          ...r,
          tps: median(active.map(item => item.rate)),
          ttft: median(active.map(item => item.ttft))
        };
      }).filter(r => r.tps > 0 && r.ttft != null);
      if (!racers.length) { wsEl.innerHTML = empty(); return; }

      const crosses = solveCrossovers(racers, MIN_TOK, MAX_TOK);
      const finish = (r, n) => r.ttft + n / r.tps;
      const startText = copy.raceStartBtn;
      const replayText = t('msc.race.replayBtn', __AG_TR__(state.lang, '↻ 重新竞速', '↻ 重新競速', '↻ Replay race'));
      const passedTag = t('msc.race.passedTag', __AG_TR__(state.lang, '已反超', '已反超', 'Passed'));

      wsEl.innerHTML = `<div class="ag-spd-stack">${slider('crossTokens', copy.raceTargetOutput, MIN_TOK, MAX_TOK, 1, 'tok')}
        <div class="ag-spd-inline">${btn('race', '', startText)}<span data-cross-info="true" class="ag-spd-note"></span></div>
        <div class="ag-spd-split"><div><div data-plot="true" style="touch-action:pan-y;cursor:ew-resize;user-select:none"></div>
        ${legend(racers, r => `TTFT ${seconds(r.ttft)} · ${fmt(r.tps)} tok/s`)}</div><div data-places="true"></div></div></div>`;

      const host = $('[data-plot]');
      const places = $('[data-places]');
      const button = $('[data-spd-act="race"]');
      const crossInfoEl = $('[data-cross-info]');
      const rangeInput = $(`[data-range-key="crossTokens"]`);
      const rangeOut = $(`[data-range-out="crossTokens"]`);

      const { x, y, l, r, t: topY, b, ticks, draw } = plot(host, 400);
      const maxFinish4000 = Math.max(0.1, maxOf(racers.map(q => finish(q, MAX_TOK))));
      const maxY = maxFinish4000 * 1.06;
      const X = n => x((n - MIN_TOK) / SPAN_TOK);
      const Y = n => y(n / maxY);

      draw(
        ticks.map(f => Math.round(MIN_TOK + SPAN_TOK * f)),
        f => fmt(maxY * f),
        copy.raceEstFinish + ' · s',
        'Output · tok',
        racers.map(q => `<g ${series(q.m)}><path d="M${l} ${Y(finish(q, MIN_TOK))} L${r} ${Y(finish(q, MAX_TOK))}" fill="none" stroke="${q.m.color}" stroke-width="2.4"/>
          <circle data-intersection="true" r="5" fill="${q.m.color}" stroke="var(--spd-canvas)" stroke-width="2"/></g>`).join('') +
        crosses.map((c, idx) => `<circle data-cross-dot="${idx}" class="ag-msc-race-cross" cx="${X(c.L)}" cy="${Y(c.tAbs)}" r="3.5" stroke="var(--accent)" fill="var(--spd-canvas)" opacity=".68"/>`).join('') +
        `<g data-scan="true"><line y1="${topY}" y2="${b}" stroke="var(--accent)" stroke-width="2"/><line y1="${topY}" y2="${b}" stroke="transparent" stroke-width="18"/><text y="${topY + 14}" text-anchor="middle"></text></g>`
      );

      const scan = $('[data-scan]');
      const scanText = scan.querySelector('text');
      const marks = all('[data-intersection]');
      const crossDots = all('[data-cross-dot]');

      const initOrder = racers.slice().sort((a, b2) => finish(a, state.crossTokens) - finish(b2, state.crossTokens));
      places.innerHTML = initOrder.map((q, i) => `<div class="ag-spd-mini" data-row="${escHtml(q.m.id)}" ${series(q.m)}>
        <div class="ag-spd-inline">${dot(q.m, i + 1)}<b data-race-time="true">${seconds(finish(q, state.crossTokens))}</b></div>
        <span class="ag-spd-note" data-status="true">TTFT ${seconds(q.ttft)} · ${fmt(q.tps)} tok/s</span>
        <div class="ag-msc-race-bar-wrap"><div data-ttft-seg="true" class="ag-msc-race-ttft-seg" style="width:0%"></div><div data-progress="true" class="ag-spd-bar-fill" style="--right:100%"></div></div></div>`).join('');

      const laneById = new Map();
      for (const el of all('[data-row]')) {
        const id = el.getAttribute('data-row');
        laneById.set(id, {
          el,
          rankEl: el.querySelector('.ag-spd-name em'),
          timeEl: el.querySelector('[data-race-time]'),
          statusEl: el.querySelector('[data-status]'),
          barEl: el.querySelector('[data-progress]'),
          ttftSegEl: el.querySelector('[data-ttft-seg]')
        });
      }
      let currentOrderIds = initOrder.map(q => q.m.id);

      function applyRaceState(rawLength, opts = {}) {
        const playing = Boolean(opts.playing);
        const elapsedSec = Number(opts.elapsedSec || 0);
        const length = Math.max(MIN_TOK, Math.min(MAX_TOK, Math.round(rawLength)));
        state.crossTokens = length;

        if (!opts.skipInputSync && rangeInput) {
          rangeInput.value = String(length);
          const pct = ((length - MIN_TOK) / SPAN_TOK) * 100;
          rangeInput.style.setProperty('--pct', `${pct.toFixed(3)}%`);
          if (rangeOut) rangeOut.textContent = String(length);
        }

        const scanX = X(length);
        scan.setAttribute('transform', `translate(${scanX.toFixed(2)} 0)`);
        if (scanText) {
          scanText.textContent = `${length} tok`;
          if (scanX < l + 76) {
            scanText.setAttribute('text-anchor', 'start');
            scanText.setAttribute('x', '6');
          } else if (scanX > r - 56) {
            scanText.setAttribute('text-anchor', 'end');
            scanText.setAttribute('x', '-6');
          } else {
            scanText.setAttribute('text-anchor', 'middle');
            scanText.setAttribute('x', '0');
          }
        }

        for (let i = 0; i < racers.length; i++) {
          const q = racers[i];
          marks[i].setAttribute('cx', scanX.toFixed(2));
          marks[i].setAttribute('cy', Y(finish(q, length)).toFixed(2));
        }

        let activeCross = null;
        for (let idx = 0; idx < crosses.length; idx++) {
          const c = crosses[idx];
          const passed = length >= c.L;
          const near = Math.abs(c.L - length) <= 130;
          if (crossDots[idx]) {
            crossDots[idx].classList.toggle('is-crossed', passed);
            crossDots[idx].classList.toggle('is-near-cross', near);
            crossDots[idx].setAttribute('r', near ? '5.5' : (passed ? '4.2' : '3.5'));
          }
          if (near || (!activeCross && passed)) activeCross = c;
        }
        const nearest = activeCross || crosses.reduce((acc, c) => (!acc || Math.abs(c.L - length) < Math.abs(acc.L - length) ? c : acc), null);
        const crossSuffix = nearest
          ? ` · ${length >= nearest.L ? passedTag + ' ' : ''}${nearest.L} tok · ${formatModelFullLabel(nearest.fasterAfter.m, copy)} ${copy.racePasses} ${formatModelFullLabel(nearest.slowerAfter.m, copy)}`
          : '';
        crossInfoEl.textContent = `${copy.raceCrossovers} ${crosses.length}${crossSuffix}`;

        const nextOrder = racers.slice().sort((a, b2) => finish(a, length) - finish(b2, length));
        const nextIds = nextOrder.map(q => q.m.id);
        const orderChanged = nextIds.length !== currentOrderIds.length || nextIds.some((id, idx) => id !== currentOrderIds[idx]);

        let beforePos = null;
        if (orderChanged && !playing) {
          beforePos = positionMap();
        }
        if (orderChanged) {
          currentOrderIds = nextIds;
          for (const q of nextOrder) {
            const lane = laneById.get(q.m.id);
            if (lane) places.appendChild(lane.el);
          }
        }

        for (let i = 0; i < nextOrder.length; i++) {
          const q = nextOrder[i];
          const lane = laneById.get(q.m.id);
          if (!lane) continue;
          const totalSec = finish(q, length);
          const genSec = length / q.tps;
          const barPct = Math.max(2, Math.min(100, (totalSec / maxFinish4000) * 100));
          const ttftPct = Math.max(0, Math.min(barPct, (q.ttft / maxFinish4000) * 100));

          if (lane.rankEl) lane.rankEl.textContent = String(i + 1);
          if (lane.timeEl) lane.timeEl.textContent = seconds(totalSec);
          if (lane.barEl) lane.barEl.style.setProperty('--right', `${(100 - barPct).toFixed(2)}%`);
          if (lane.ttftSegEl) lane.ttftSegEl.style.width = `${ttftPct.toFixed(2)}%`;

          const waitingNow = playing && elapsedSec < q.ttft;
          lane.el.classList.toggle('is-waiting', waitingNow);
          if (lane.statusEl) {
            lane.statusEl.textContent = waitingNow
              ? `${copy.raceWaiting} · ${seconds(q.ttft)} · ${length} tok`
              : t('msc.race.breakdown', __AG_TR__(state.lang, '首字 {ttft} · 生成 {gen} · {tok} tok', '首字 {ttft} · 生成 {gen} · {tok} tok', 'TTFT {ttft} · Gen {gen} · {tok} tok', { ttft: seconds(q.ttft), gen: seconds(genSec), tok: length }), { ttft: seconds(q.ttft), gen: seconds(genSec), tok: length });
          }
        }

        if (beforePos) reorder(beforePos);
      }

      const seek = connectSlider('crossTokens', (length, meta) => {
        if (state.wfRaceRunning) {
          stopWaterfallRace();
          button.textContent = length >= MAX_TOK ? replayText : startText;
        } else {
          button.textContent = length >= MAX_TOK ? replayText : startText;
        }
        pausedByVisibility = false;
        unbindRaceWindowVisibilityListeners();
        applyRaceState(length, { playing: false, skipInputSync: Boolean(meta?.fromInput) });
      }, { transformValue: v => Math.round(v) });

      host.addEventListener('pointerdown', e => {
        if ((e.button !== undefined && e.button !== 0) || crossDragging) return;
        e.preventDefault?.();
        const left = host.getBoundingClientRect().left;
        const activePointerId = e.pointerId != null ? e.pointerId : null;
        let capturedPointerId = null;
        let winBound = false;
        let lastMoveEv = null;
        const applyPoint = p => {
          seek(MIN_TOK + Math.round(SPAN_TOK * clamp((Number(p?.clientX || 0) - left - l) / (r - l))));
        };
        const move = p => {
          if (!crossDragging) return;
          if (p && p === lastMoveEv) return;
          lastMoveEv = p || null;
          if (p && p.isTrusted !== false && p.pointerType === 'mouse' && p.buttons === 0) {
            clearCrossDrag();
            return;
          }
          if (activePointerId !== null && p?.pointerId != null && p.pointerId !== activePointerId) return;
          applyPoint(p);
        };
        const up = p => {
          if (activePointerId !== null && p?.pointerId != null && p.pointerId !== activePointerId) return;
          clearCrossDrag();
        };
        const onLostCapture = () => {
          capturedPointerId = null;
          clearCrossDrag();
        };
        const onBlur = () => {
          clearCrossDrag();
        };
        crossDragging = true;
        if (activePointerId !== null && typeof host.setPointerCapture === 'function') {
          try {
            host.setPointerCapture(activePointerId);
            capturedPointerId = activePointerId;
          } catch {
            capturedPointerId = null;
          }
        }
        host.addEventListener('pointermove', move);
        host.addEventListener('pointerup', up);
        host.addEventListener('pointercancel', up);
        host.addEventListener('lostpointercapture', onLostCapture);
        winBound = true;
        win?.addEventListener?.('pointermove', move, true);
        win?.addEventListener?.('pointerup', up, true);
        win?.addEventListener?.('pointercancel', up, true);
        win?.addEventListener?.('blur', onBlur);
        activeGlobalListeners += 4;
        crossDragCleanup = () => {
          if (capturedPointerId !== null && typeof host.releasePointerCapture === 'function') {
            const pid = capturedPointerId;
            capturedPointerId = null;
            try {
              if (typeof host.hasPointerCapture !== 'function' || host.hasPointerCapture(pid)) {
                host.releasePointerCapture(pid);
              }
            } catch { }
          }
          host.removeEventListener('pointermove', move);
          host.removeEventListener('pointerup', up);
          host.removeEventListener('pointercancel', up);
          host.removeEventListener('lostpointercapture', onLostCapture);
          if (winBound) {
            winBound = false;
            win?.removeEventListener?.('pointermove', move, true);
            win?.removeEventListener?.('pointerup', up, true);
            win?.removeEventListener?.('pointercancel', up, true);
            win?.removeEventListener?.('blur', onBlur);
            activeGlobalListeners = Math.max(0, activeGlobalListeners - 4);
          }
          lastMoveEv = null;
        };
        applyPoint(e);
      });

      activeRaceButton = button;
      activeRacePauseLabel = startText;

      startRace = () => {
        if (state.wfRaceRunning) {
          stopWaterfallRace();
          pausedByVisibility = false;
          unbindRaceWindowVisibilityListeners();
          button.textContent = state.crossTokens >= MAX_TOK ? replayText : startText;
          applyRaceState(state.crossTokens, { playing: false });
          return;
        }
        invalidateVisibilityCache();
        if (isViewportOrPanelHidden()) {
          pausedByVisibility = true;
          bindRaceWindowVisibilityListeners();
          button.textContent = state.crossTokens >= MAX_TOK ? replayText : startText;
          return;
        }
        pausedByVisibility = false;
        bindRaceWindowVisibilityListeners();
        const fromTokens = state.crossTokens >= MAX_TOK - 5 ? MIN_TOK : Math.max(MIN_TOK, state.crossTokens);
        const ratioRemaining = Math.max(0.05, (MAX_TOK - fromTokens) / SPAN_TOK);
        const durationMs = fromTokens <= MIN_TOK
          ? FULL_RACE_MS
          : Math.max(MIN_PARTIAL_RACE_MS, Math.round(FULL_RACE_MS * ratioRemaining));
        const nowMs = () => (typeof win?.performance?.now === 'function' ? win.performance.now() : Date.now());
        const startTs = nowMs();
        let lastStepTs = startTs;
        state.wfRaceRunning = true;
        activeRaceButton = button;
        activeRacePauseLabel = startText;
        button.textContent = copy.raceStopBtn;
        applyRaceState(fromTokens, { playing: true, elapsedSec: 0 });

        function advanceTo(ts) {
          if (!state.wfRaceRunning || disposed) return true;
          if (isViewportOrPanelHidden()) {
            pauseWaterfallRaceForHidden();
            return true;
          }
          const curTs = Number.isFinite(ts) ? ts : nowMs();
          lastStepTs = curTs;
          const elapsedMs = Math.max(0, curTs - startTs);
          const progress = Math.min(1, elapsedMs / durationMs);
          const curTokens = fromTokens + (MAX_TOK - fromTokens) * progress;
          applyRaceState(curTokens, { playing: progress < 1, elapsedSec: elapsedMs / 1000 });
          if (progress >= 1) {
            stopWaterfallRace();
            pausedByVisibility = false;
            unbindRaceWindowVisibilityListeners();
            button.textContent = replayText;
            return true;
          }
          return false;
        }

        function frame(now) {
          wfRafId = null;
          if (!state.wfRaceRunning || disposed) return;
          if (isViewportOrPanelHidden()) {
            pauseWaterfallRaceForHidden();
            return;
          }
          const done = advanceTo(Number.isFinite(now) ? now : nowMs());
          if (!done && state.wfRaceRunning) {
            wfRafId = win.requestAnimationFrame(frame);
          }
        }
        wfRafId = win.requestAnimationFrame(frame);
        if (typeof win?.setInterval === 'function') {
          wfWatchdogId = win.setInterval(() => {
            if (!state.wfRaceRunning || disposed) {
              stopWaterfallRace();
              return;
            }
            if (isViewportOrPanelHidden()) {
              pauseWaterfallRaceForHidden();
              return;
            }
            const cur = nowMs();
            if (cur - lastStepTs >= 80) {
              advanceTo(cur);
            }
          }, 40);
        }
      };
    }


    function renderAgent(rows) {
      const copy = getCopy();
      const sessionsByRow = rows.map(r => groupAgentSessions(r.samples));
      const maxObservedSteps = Math.max(
        15,
        Math.min(50, sessionsByRow.reduce((m, list) => list.reduce((a, s) => Math.max(a, s.steps || 0), m), 15))
      );
      state.agentMin = Math.max(1, Math.min(maxObservedSteps, Math.round(state.agentMin || 3)));

      wsEl.innerHTML = `<div class="ag-spd-stack">
        <div class="ag-msc-agent-slider-wrap">
          ${slider('agentMin', copy.agentMinSteps, 1, maxObservedSteps, 0.05, copy.agentStepUnit)}
          <span class="ag-msc-agent-summary" data-agent-summary="true"></span>
        </div>
        <div class="ag-msc-agent-sessions" data-sessions="true"></div>
      </div>`;

      const host = $('[data-sessions]');
      const summaryEl = $('[data-agent-summary]');

      host.innerHTML = rows.map(r => `<div class="ag-spd-line" data-agent-row="${escHtml(r.m.id)}" style="--cols:5">
        ${dot(r.m)}
        <div><small>${escHtml(copy.agentSessionsAvgSteps)}</small><b data-ag-cell="sessions">—</b></div>
        <div><small>${escHtml(copy.agentMeanPerCall)}</small><b data-ag-cell="duration">—</b></div>
        <div><small>${escHtml(copy.agentCostPerSession)}</small><b data-ag-cell="cost">—</b></div>
        <div><small>Token / ${escHtml(copy.agentSessionUnit)}</small><b data-ag-cell="tokens">—</b></div>
        <div><small>${escHtml(copy.agentCallP50P90)}</small><b data-ag-cell="p50p90">—</b>
          <div class="ag-spd-bar-track" data-ag-bar-track="true" style="cursor:default"><div class="ag-spd-bar-fill" data-ag-bar-fill="true" style="--c:${r.m.color};--left:0%;--right:96.5%"></div></div>
        </div>
      </div>`).join('') + `<div data-agent-empty="true" style="display:none">${empty()}</div>`;

      const agentRowById = new Map();
      host.querySelectorAll('[data-agent-row]').forEach(el => {
        const rowId = el.getAttribute('data-agent-row');
        if (rowId != null) agentRowById.set(rowId, el);
      });

      const rowNodes = rows.map(r => {
        const el = agentRowById.get(String(r.m.id)) || null;
        return {
          m: r.m,
          el,
          sessionsEl: el?.querySelector('[data-ag-cell="sessions"]'),
          durationEl: el?.querySelector('[data-ag-cell="duration"]'),
          costEl: el?.querySelector('[data-ag-cell="cost"]'),
          tokensEl: el?.querySelector('[data-ag-cell="tokens"]'),
          p50p90El: el?.querySelector('[data-ag-cell="p50p90"]'),
          barTrackEl: el?.querySelector('[data-ag-bar-track]'),
          barFillEl: el?.querySelector('[data-ag-bar-fill]')
        };
      });
      const emptyEl = host.querySelector('[data-agent-empty]');

      let lastRenderedThreshold = null;
      let pendingThreshold = state.agentMin;

      function flushAgentRows(threshold) {
        const n = Math.max(1, Math.min(maxObservedSteps, Math.round(threshold)));
        if (n === lastRenderedThreshold) return;
        lastRenderedThreshold = n;

        const computed = rows.map((r, i) => ({ ...agentStats(sessionsByRow[i], n), m: r.m }));
        const active = computed.filter(c => c.n > 0);
        const maxP90 = maxOf(active.map(c => c.p90));
        let totalMatchedSessions = 0;

        for (let i = 0; i < computed.length; i++) {
          const st = computed[i];
          const node = rowNodes[i];
          if (!node || !node.el) continue;
          if (!st.n) {
            node.el.style.display = 'none';
            if (node.barTrackEl) node.barTrackEl.style.display = 'none';
            continue;
          }
          totalMatchedSessions += st.n;
          node.el.style.display = '';
          if (node.sessionsEl) node.sessionsEl.textContent = `${st.n} · ${fmt(st.steps)}`;
          if (node.durationEl) node.durationEl.textContent = seconds(st.duration);
          if (node.costEl) node.costEl.textContent = money(st.cost);
          if (node.tokensEl) node.tokensEl.textContent = fmt(st.tokens, 0);
          if (node.p50p90El) node.p50p90El.textContent = `${seconds(st.p50)} → ${seconds(st.p90)}`;
          if (node.barTrackEl && node.barFillEl) {
            if (st.p90 == null || !(maxP90 > 0)) {
              node.barTrackEl.style.display = 'none';
            } else {
              node.barTrackEl.style.display = '';
              const leftPct = Math.max(0, Math.min(96.5, (100 * (st.p50 || 0)) / maxP90));
              const rawRight = Math.max(0, Math.min(100, 100 - (100 * st.p90) / maxP90));
              const rightPct = Math.min(rawRight, Math.max(0, 100 - leftPct - 3.5));
              node.barFillEl.style.setProperty('--left', `${leftPct.toFixed(2)}%`);
              node.barFillEl.style.setProperty('--right', `${rightPct.toFixed(2)}%`);
            }
          }
        }
        if (emptyEl) emptyEl.style.display = active.length ? 'none' : '';
        if (summaryEl) {
          const thresholdTxt = n <= 1 ? copy.sliderAll : `≥ ${n} ${copy.agentStepUnit}`;
          summaryEl.textContent = t('msc.agent.matchedSummary', __AG_TR__(state.lang, '命中 {sessions} 个会话 · {models} 款模型 · 阈值 {threshold}', '命中 {sessions} 個會話 · {models} 款模型 · 閾值 {threshold}', '{sessions} sessions · {models} models · threshold {threshold}', { sessions: totalMatchedSessions, models: active.length, threshold: thresholdTxt }), { sessions: totalMatchedSessions, models: active.length, threshold: thresholdTxt });
        }
      }

      function scheduleAgentFlush(threshold, useRaf) {
        pendingThreshold = Math.max(1, Math.min(maxObservedSteps, Math.round(threshold)));
        if (pendingThreshold === lastRenderedThreshold) return;
        if (!useRaf || typeof win?.requestAnimationFrame !== 'function') {
          stopAgentRaf();
          flushAgentRows(pendingThreshold);
          return;
        }
        if (agentRafId !== null) return;
        agentRafId = win.requestAnimationFrame(() => {
          agentRafId = null;
          flushAgentRows(pendingThreshold);
        });
      }

      connectSlider('agentMin', (n, meta) => {
        scheduleAgentFlush(n, Boolean(meta?.dragging));
      }, {
        transformValue: v => Math.max(1, Math.min(maxObservedSteps, Math.round(v))),
        onCommit: n => scheduleAgentFlush(n, false)
      });
    }

    function renderReasoning(rows) {
      const copy = getCopy();
      const cache=state.mode==='cache';
      const max=maxOf(rows.map(r=>r.econ.thinking));
      const modes={thinking:copy.reasoningOverhead,cache:copy.reasoningCacheHits};
      wsEl.innerHTML=`<div class="ag-spd-stack"><div class="ag-spd-inline">${segment(modes,'mode')}
        ${note(cache?copy.reasoningCacheNote:copy.reasoningThinkingNote)}</div>
        <div>${rows.map(({m,econ:e,st})=>{
          const tier=TIER_ORDER.slice(0,4).indexOf(m.tierKey);
          const lower=rows.find(r=>r.m.groupKey===m.groupKey && tier>0 && r.m.tierKey===TIER_ORDER[tier-1]);
          const delta=lower?.st.durationSec.n && st.durationSec.n ? st.durationSec.p50-lower.st.durationSec.p50 : null;
          return row(m,cache?[
            metric(modes.cache,fmt(e.cache,1,'%'),bar(e.cache??0,m.color)),
            metric(copy.reasoningHitTtft,seconds(e.hit)),metric(copy.reasoningMissTtft,seconds(e.miss)),
            metric(copy.reasoningTtftReduction,fmt(e.saved,1,'%'))
          ]:[
            metric('Thinking / 100 tok',fmt(e.thinking),bar(100*e.thinking/max,m.color)),
            metric(copy.reasoningCallP50,seconds(st.durationSec.n?st.durationSec.p50:null)),
            metric(copy.reasoningTierDelta,(delta>0?'+':'')+seconds(delta)),
            metric(modes.cache,fmt(e.cache,1,'%'))
          ]);
        }).join('')}</div></div>`;
    }

    function renderArena(rows) {
      if (!Array.isArray(rows) || !rows.length) {
        wsEl.innerHTML = empty();
        return;
      }
      const copy = getCopy();
      const rules = { tps: copy.arenaRuleStream, ttft: copy.arenaRuleTtft, short200: '200 tok', long1500: '1500 tok', cost: copy.arenaRuleUnitCost };
      const multiModeLabel = t('msc.arena.modeMulti', __AG_TR__(state.lang, '多模型同场', '多模型同場', 'Multi-model'));
      const modes = { pair: multiModeLabel, field: copy.arenaModeField };
      const rule = state.matrixRule;
      const higherBetter = rule === 'tps';
      const unit = rule === 'cost' ? 'USD / 1M out' : (rule === 'tps' ? 'tok/s' : 's');

      rows.forEach(q => { q.vals = duelValues(q.m, rule); });
      const pool = rows.filter(q => q.vals.length);
      if (pool.length < 2) {
        const emptyControls = `<div class="ag-spd-toolbar-left">${segment(modes, 'dumbMode')}${segment(rules, 'matrixRule')}</div>`;
        wsEl.innerHTML = `<div class="ag-spd-stack" data-spd-view="dumbbell">${emptyControls}<div data-msc-arena-body="true" class="ag-spd-stack">${empty()}</div></div>`;
        return;
      }
      const anchor = pool.find(q => q.m.id === state.baselineId) || pool[0];
      if (!anchor || !anchor.m) {
        wsEl.innerHTML = empty();
        return;
      }
      const field = state.dumbMode === 'field';
      const pick = renderStandardSelectTriggerHtml({ act: 'anchor', label: formatModelFullLabel(anchor.m, copy), value: anchor.m.id, extraAttr: 'data-spd-dumb-base="true"' });
      const controls = `<div class="ag-spd-toolbar-left">${segment(modes, 'dumbMode')}<div style="max-width:100%">${pick}</div>${segment(rules, 'matrixRule')}</div>`;

      const poolIds = pool.map(q => q.m.id);
      const poolIdSet = new Set(poolIds);
      let arenaSel = (Array.isArray(state.arenaSelectedIds) ? state.arenaSelectedIds : []).filter(id => poolIdSet.has(id));
      if (arenaSel.length < Math.min(2, poolIds.length)) {
        arenaSel = poolIds.slice();
      }
      state.arenaSelectedIds = arenaSel;
      if (state.arenaFocusPair && (!poolIdSet.has(state.arenaFocusPair[0]) || !poolIdSet.has(state.arenaFocusPair[1]) || !arenaSel.includes(state.arenaFocusPair[0]) || !arenaSel.includes(state.arenaFocusPair[1]))) {
        state.arenaFocusPair = null;
      }

      wsEl.innerHTML = `<div class="ag-spd-stack" data-spd-view="dumbbell">${controls}<div data-msc-arena-body="true" class="ag-spd-stack"></div></div>`;
      registerSelectTrigger($('[data-spd-dumb-base]'), pool.map(q => ({ label: formatModelFullLabel(q.m, copy), value: q.m.id })), anchor.m.id, id => {
        state.duelPair = [];
        state.arenaFocusPair = null;
        setBaseline(id);
      });

      const bodyEl = $('[data-msc-arena-body]');
      if (field && !anchor.vals.length) {
        bodyEl.innerHTML = empty();
        return;
      }

      const formatVal = v => (v == null || !Number.isFinite(v)) ? '—' : (rule === 'cost' ? money(v) : (rule === 'tps' ? fmt(v, 1, ' tok/s') : seconds(v)));
      const formatCompact = v => (v == null || !Number.isFinite(v)) ? '—' : (rule === 'cost' ? money(v) : (rule === 'tps' ? fmt(v, 1) : fmt(v, 2)));

      function computePoolStandings(list) {
        return list.map(a => {
          const others = list.filter(b => b !== a);
          const rates = others.map(b => winRate(a.vals, b.vals, higherBetter)).filter(Number.isFinite);
          const avgWin = rates.length ? average(rates) : 0.5;
          const p50 = median(a.vals);
          const p90 = quantile(a.vals, 0.9);
          const ttftVal = a.st.ttftN > 0 ? a.st.ttft.p50 : null;
          return { q: a, avgWin, p50, p90, ttftVal, n: a.vals.length };
        }).sort((x, y2) => (y2.avgWin - x.avgWin) || (higherBetter ? (y2.p50 - x.p50) : (x.p50 - y2.p50)));
      }

      function percentileRank(sortedArr, val) {
        if (!sortedArr.length) return 0;
        let lo = 0, hi = sortedArr.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (sortedArr[mid] <= val) lo = mid + 1;
          else hi = mid;
        }
        return (lo / sortedArr.length) * 100;
      }

      function renderArenaBody() {
        clearKdeHover();
        pinned = null;
        tips.clear();

        const selectedList = field
          ? pool.slice()
          : state.arenaSelectedIds.map(id => pool.find(q => q.m.id === id)).filter(Boolean);
        const contenders = selectedList.length >= 2 ? selectedList : pool.slice();
        const standings = computePoolStandings(contenders);
        const leaderEntry = standings[0];
        const fastestP50 = leaderEntry ? leaderEntry.p50 : null;

        const focusPair = (state.arenaFocusPair && state.arenaFocusPair.length === 2)
          ? state.arenaFocusPair.map(id => contenders.find(q => q.m.id === id)).filter(Boolean)
          : [];
        const isFocused = focusPair.length === 2;
        const displayModels = isFocused ? focusPair : contenders;

        const contendersLabel = t('msc.arena.contenders', __AG_TR__(state.lang, '参战模型', '參戰模型', 'Contenders'));
        const quickAllLabel = t('msc.arena.quickAll', __AG_TR__(state.lang, '全选', '全選', 'All'));
        const quickTop3Label = t('msc.arena.quickTop3', __AG_TR__(state.lang, 'Top 3', 'Top 3', 'Top 3'));
        const quickReset2Label = t('msc.arena.quickReset2', __AG_TR__(state.lang, '重置 2 款', '重設 2 款', 'Reset 2'));
        const countBadgeTxt = t('msc.arena.multiCount', __AG_TR__(state.lang, '同场对比 · {n} / {total} 款', '同場對比 · {n} / {total} 款', 'Comparing {n} / {total} models', { n: contenders.length, total: pool.length }), { n: contenders.length, total: pool.length });

        const allSelected = contenders.length === pool.length;
        const pickerHtml = field ? '' : `<div class="ag-msc-arena-bar" data-msc-arena-picker="true">
          <div class="ag-msc-arena-pills">
            <span class="ag-spd-note" style="font-weight:500;color:var(--spd-text);">${escHtml(contendersLabel)}</span>
            ${pool.map(q => {
              const sel = state.arenaSelectedIds.includes(q.m.id);
              return `<button type="button" class="ag-msc-pill ${sel ? 'is-selected' : ''}" data-msc-arena-toggle="${escHtml(q.m.id)}" aria-pressed="${sel}" style="--c:${q.m.color}">
                <span class="ag-msc-pill-dot"></span>
                <span>${name(q.m)}</span>
                ${sel ? '<span class="ag-msc-pill-check" aria-hidden="true">✓</span>' : ''}
              </button>`;
            }).join('')}
          </div>
          <div class="ag-msc-quick-group">
            <span class="ag-msc-count-badge" data-msc-arena-count="true">${escHtml(countBadgeTxt)}</span>
            <button type="button" class="ag-msc-quick-btn ${allSelected ? 'is-active' : ''}" data-msc-arena-quick="all">${escHtml(quickAllLabel)}</button>
            <button type="button" class="ag-msc-quick-btn ${contenders.length === Math.min(3, pool.length) && !allSelected ? 'is-active' : ''}" data-msc-arena-quick="top3">${escHtml(quickTop3Label)}</button>
            <button type="button" class="ag-msc-quick-btn ${contenders.length === 2 && pool.length > 2 ? 'is-active' : ''}" data-msc-arena-quick="reset2">${escHtml(quickReset2Label)}</button>
          </div>
        </div>`;

        let summaryHtml = '';
        if (!field && contenders.length === 2) {
          const [mA, mB] = contenders;
          const pA = winRate(mA.vals, mB.vals, higherBetter);
          const pB = 1 - pA;
          const p50A = median(mA.vals);
          const p50B = median(mB.vals);
          const p90A = quantile(mA.vals, 0.9);
          const p90B = quantile(mB.vals, 0.9);
          const aBetter = higherBetter ? p50A >= p50B : p50A <= p50B;
          const ratioNum = aBetter
            ? (higherBetter ? (p50B > 0 ? p50A / p50B : null) : (p50A > 0 ? p50B / p50A : null))
            : (higherBetter ? (p50A > 0 ? p50B / p50A : null) : (p50B > 0 ? p50A / p50B : null));
          const ratioBadge = ratioNum != null && Number.isFinite(ratioNum)
            ? `<span class="ag-msc-ratio-tag is-leader">${name(aBetter ? mA.m : mB.m)} · ${fmt(ratioNum, 2, '×')}</span>`
            : '';
          const h2hTitle = t('msc.arena.h2hTitle', __AG_TR__(state.lang, '1v1 头对头对决', '1v1 頭對頭對決', 'Head-to-head duel'));
          summaryHtml = `<div class="ag-msc-h2h-card" data-msc-h2h="true">
            <div class="ag-msc-standing-head"><span>${escHtml(h2hTitle)}</span>${ratioBadge}</div>
            <div class="ag-msc-h2h-sides">
              <div class="ag-spd-inline" ${series(mA.m)}>${dot(mA.m)}<b class="ag-msc-standing-pct">${fmt(pA * 100, 1, '%')}</b></div>
              <div class="ag-spd-inline" ${series(mB.m)}><b class="ag-msc-standing-pct">${fmt(pB * 100, 1, '%')}</b>${dot(mB.m)}</div>
            </div>
            <div class="ag-msc-h2h-bar">
              <div class="ag-msc-h2h-seg" style="width:${(pA * 100).toFixed(1)}%;background:${mA.m.color}"></div>
              <div class="ag-msc-h2h-seg" style="width:${(pB * 100).toFixed(1)}%;background:${mB.m.color}"></div>
            </div>
            <div class="ag-msc-standing-meta">
              <span>${name(mA.m)} · P50 ${formatVal(p50A)} · P90 ${formatCompact(p90A)} · TTFT ${seconds(mA.st.ttftN ? mA.st.ttft.p50 : null)} · n=${mA.vals.length}</span>
            </div>
            <div class="ag-msc-standing-meta">
              <span>${name(mB.m)} · P50 ${formatVal(p50B)} · P90 ${formatCompact(p90B)} · TTFT ${seconds(mB.st.ttftN ? mB.st.ttft.p50 : null)} · n=${mB.vals.length}</span>
            </div>
          </div>`;
        } else {
          const standingsTitle = t('msc.arena.standingsTitle', __AG_TR__(state.lang, '综合胜率领跑榜', '綜合勝率領跑榜', 'Overall win-rate standings'));
          const avgWinLabel = t('msc.arena.avgWinRate', __AG_TR__(state.lang, '综合胜率', '綜合勝率', 'Avg win rate'));
          const leaderTagTxt = t('msc.arena.fastestRef', __AG_TR__(state.lang, '领跑基准', '領跑基準', 'Leader'));
          const samplesLbl = t('msc.arena.samplesShort', __AG_TR__(state.lang, '样本', '樣本', 'Samples'));

          const bestMetricP50 = higherBetter
            ? Math.max(...standings.map(s => s.p50).filter(Number.isFinite))
            : Math.min(...standings.map(s => s.p50).filter(v => Number.isFinite(v) && v > 0));

          summaryHtml = `<div class="ag-msc-standings" data-msc-standings="true">
            <div class="ag-msc-standing-head"><span>${escHtml(standingsTitle)}</span><span class="ag-spd-note">${escHtml(avgWinLabel)} · ${contenders.length}</span></div>
            ${standings.map((item, idx) => {
              const pct = Math.max(0, Math.min(100, item.avgWin * 100));
              let ratioHtml = '';
              if (Number.isFinite(bestMetricP50) && bestMetricP50 > 0 && Number.isFinite(item.p50) && item.p50 > 0) {
                const rel = item.p50 / bestMetricP50;
                const isBest = Math.abs(item.p50 - bestMetricP50) < 1e-6;
                ratioHtml = `<span class="ag-msc-ratio-tag ${isBest ? 'is-leader' : ''}">${isBest ? '1.00× ' + escHtml(leaderTagTxt) : fmt(rel, 2, '×')}</span>`;
              }
              return `<div class="ag-msc-standing-row" data-msc-standing-id="${escHtml(item.q.m.id)}" ${series(item.q.m)} tabindex="0" role="button" aria-pressed="false">
                <div class="ag-msc-standing-top">
                  ${dot(item.q.m, '#' + (idx + 1))}
                  <span class="ag-msc-standing-pct">${fmt(pct, 1, '%')}</span>
                </div>
                ${bar(pct, item.q.m.color)}
                <div class="ag-msc-standing-meta">
                  <span>P50 <strong>${formatVal(item.p50)}</strong></span>
                  <span>P90 ${formatCompact(item.p90)}</span>
                  <span>TTFT ${seconds(item.ttftVal)}</span>
                  <span>${escHtml(samplesLbl)} ${item.n}</span>
                  ${ratioHtml}
                </div>
              </div>`;
            }).join('')}
          </div>`;
        }

        const matrixRows = field ? pool : contenders;
        const matrixCols = field ? [anchor] : contenders;
        const focusKeyA = isFocused ? `${focusPair[0].m.id}::${focusPair[1].m.id}` : '';
        const focusKeyB = isFocused ? `${focusPair[1].m.id}::${focusPair[0].m.id}` : '';
        const gridHtml = matrixRows.map((a, i) => {
          const cells = matrixCols.map(b => {
            if (a === b || !b.vals.length) return '<span style="text-align:center">—</span>';
            const p = winRate(a.vals, b.vals, higherBetter);
            const rgb = p >= 0.5 ? '16,185,129' : '244,63,94';
            const pairKey = `${a.m.id}::${b.m.id}`;
            const picked = isFocused && (pairKey === focusKeyA || pairKey === focusKeyB);
            return `<button type="button" class="ag-spd-btn${picked ? ' is-picked' : ''}" data-spd-act="duel" data-val="${i}:${matrixRows.indexOf(b)}" data-pair-a="${escHtml(a.m.id)}" data-pair-b="${escHtml(b.m.id)}" aria-pressed="${picked ? 'true' : 'false'}" title="${name(a.m)} vs ${name(b.m)}" style="background:rgba(${rgb},${(0.06 + 0.78 * Math.abs(0.5 - p)).toFixed(3)})">${fmt(100 * p, 0, '%')}</button>`;
          });
          return `<div class="ag-spd-matrix" style="grid-template-columns:minmax(130px,1fr) repeat(${cells.length}, minmax(44px,1fr))">${dot(a.m, i + 1)}${cells.join('')}</div>`;
        }).join('');

        const matrixHint = t('msc.arena.matrixHint', __AG_TR__(state.lang, '点击任意格聚焦两款 · 再点恢复全选', '點擊任意格聚焦兩款 · 再點恢復全選', 'Click any cell to focus pair · click again to restore all'));
        const focusBannerHtml = isFocused
          ? `<div class="ag-msc-focus-banner" data-msc-focus-banner="true">
              <span>${escHtml(t('msc.arena.focusBanner', __AG_TR__(state.lang, '已聚焦两款对决 · 点击恢复全部 {n} 款同场', '已聚焦兩款對決 · 點擊恢復全部 {n} 款同場', 'Focused 2-model duel · click to restore all {n}', { n: contenders.length }), { n: contenders.length }))}</span>
              <button type="button" class="ag-msc-quick-btn is-active" data-msc-arena-restore="true">${escHtml(t('msc.arena.restoreAll', __AG_TR__(state.lang, '恢复全部 {n} 款', '恢復全部 {n} 款', 'Restore all {n}', { n: contenders.length }), { n: contenders.length }))}</button>
            </div>`
          : '';

        bodyEl.innerHTML = `${pickerHtml}
          <div class="ag-spd-split ag-spd-half">
            <div style="min-width:0">
              ${summaryHtml}
              <div class="ag-spd-note" style="margin-bottom:4px">${escHtml(matrixHint)}</div>
              <div class="ag-spd-hstrip" data-native-scrollbar="true" data-spd-hstrip="true">
                <div class="ag-spd-stack" style="width:100%;gap:5px;min-width:${164 + 48 * matrixCols.length}px">
                  <div class="ag-spd-matrix" style="grid-template-columns:minmax(130px,1fr) repeat(${matrixCols.length},minmax(44px,1fr))">
                    <b>${escHtml(rules[rule])}</b>
                    ${matrixCols.map(q => `<center title="${name(q.m)}">#${matrixRows.indexOf(q) + 1}</center>`).join('')}
                  </div>
                  ${gridHtml}
                </div>
              </div>
            </div>
            <div data-duel-panel="true" class="ag-spd-stack" style="gap:8px">
              ${focusBannerHtml}
              <div data-msc-kde-host="true"></div>
            </div>
          </div>`;

        const kdeHost = bodyEl.querySelector('[data-msc-kde-host]');
        const kdeTitle = displayModels.length === 2
          ? `${name(displayModels[0].m)} · ${fmt(100 * winRate(displayModels[0].vals, displayModels[1].vals, higherBetter), 1, '%')} vs ${name(displayModels[1].m)}`
          : escHtml(t('msc.arena.kdeTitleMulti', __AG_TR__(state.lang, '{n} 款模型分布同场叠绘', '{n} 款模型分布同場疊繪', '{n}-model distribution overlay', { n: displayModels.length }), { n: displayModels.length }));

        kdeHost.innerHTML = `<b>${kdeTitle}</b>
          <div class="ag-msc-kde-wrap" data-plot="true"></div>
          ${legend(displayModels, q => `P50 ${formatVal(median(q.vals))} · P90 ${formatCompact(quantile(q.vals, 0.9))} · n = ${q.vals.length}`)}
          ${note(displayModels.map(q => `${formatModelShortLabel(q.m, copy)} P50 ${formatCompact(median(q.vals))} ${unit}`).join(' · '))}`;

        const plotHost = kdeHost.querySelector('[data-plot]');
        const { x, y, l, r: rightX, t: topY, b: base, ticks, draw } = plot(plotHost, 310);
        const max = Math.max(1e-4, maxOf(displayModels.map(q => computeRobustUpperBound(q.vals, quantile(q.vals, 0.9)))));
        const clipped = displayModels.some(q => q.vals[q.vals.length - 1] > max);
        const kdeSteps = 84;
        const curves = displayModels.map(q => computeKDE(q.vals, 0, max, kdeSteps));
        const peak = Math.max(1e-6, maxOf(curves.map(c => c.maxY)) * 1.1);
        const uidPrefix = `agMscGrad${Date.now().toString(36)}`;

        const defsHtml = `<defs>${displayModels.map((q, k) => `<linearGradient id="${uidPrefix}-${k}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${q.m.color}" stop-opacity="0.24"/>
          <stop offset="100%" stop-color="${q.m.color}" stop-opacity="0.02"/>
        </linearGradient>`).join('')}</defs>`;

        const curvesHtml = curves.map((c, k) => {
          const m = displayModels[k].m;
          const pts = c.xs.map((v, j) => ({ x: x(v / max), y: y(c.ys[j] / peak) }));
          const path = buildSmoothSplinePath(pts, base);
          const p50Val = median(displayModels[k].vals);
          const p50Clamped = Math.max(0, Math.min(max, Number.isFinite(p50Val) ? p50Val : 0));
          const p50X = x(p50Clamped / max);
          return `<g data-kde-series="${escHtml(m.id)}" ${series(m)}>
            <path d="${path} L${x(1).toFixed(1)} ${base} L${x(0).toFixed(1)} ${base} Z" fill="url(#${uidPrefix}-${k})"/>
            <path class="ag-msc-kde-line" data-kde-model="${escHtml(m.id)}" d="${path}" stroke="${m.color}" fill="none" stroke-width="2.4"/>
            <line class="ag-msc-p50-line" data-p50-model="${escHtml(m.id)}" x1="${p50X.toFixed(1)}" y1="${topY}" x2="${p50X.toFixed(1)}" y2="${base}" stroke="${m.color}" stroke-width="1.4" stroke-dasharray="4 3" opacity="0.82"/>
            <circle cx="${p50X.toFixed(1)}" cy="${topY + 4}" r="3" fill="${m.color}"/>
          </g>`;
        }).join('');

        const crosshairHtml = `<g data-msc-crosshair-group="true">
          <line data-msc-crosshair="true" class="ag-msc-crosshair-line" x1="${l}" y1="${topY}" x2="${l}" y2="${base}" stroke="var(--spd-text)" stroke-width="1.3" stroke-dasharray="3 3"/>
          ${displayModels.map((q, k) => `<circle data-msc-crosshair-dot="${k}" class="ag-msc-crosshair-dot" cx="${l}" cy="${base}" r="4.5" fill="${q.m.color}" stroke="var(--spd-canvas)" stroke-width="2"/>`).join('')}
        </g>`;

        draw(
          ticks.map(f => Number((max * f).toPrecision(3))),
          f => Number((peak * f).toPrecision(2)),
          copy.arenaDensity,
          unit + (clipped ? copy.arenaAxisClipped : ''),
          defsHtml + curvesHtml + crosshairHtml
        );

        const svgEl = plotHost.querySelector('svg');
        if (svgEl) {
          svgEl.classList.add('ag-msc-kde-svg');
          svgEl.setAttribute('data-msc-kde-svg', 'true');
          const crossLine = svgEl.querySelector('[data-msc-crosshair]');
          const crossDots = displayModels.map((_, k) => svgEl.querySelector(`[data-msc-crosshair-dot="${k}"]`));
          const pctLabel = t('msc.arena.hoverPercentile', __AG_TR__(state.lang, '分位', '分位', 'Pct'));
          const hoverStats = displayModels.map((q) => ({
            p50Text: formatCompact(median(q.vals)),
            p90Text: formatCompact(quantile(q.vals, 0.9)),
            labelHtml: name(q.m),
            color: q.m.color
          }));
          const svgW = svgEl.viewBox?.baseVal?.width || (rightX + 32);
          let cachedSvgRect = null;
          let pendingKdeEvent = null;
          const measureSvgRect = () => (svgEl.getBoundingClientRect ? svgEl.getBoundingClientRect() : { left: 0, width: rightX + 32 });
          const invalidateSvgRect = () => { cachedSvgRect = null; };
          invalidateKdeRectFn = invalidateSvgRect;
          rectInvalidators.add(invalidateSvgRect);

          const onKdeEnter = () => {
            cachedSvgRect = measureSvgRect();
          };

          const flushKdeMove = () => {
            const ev = pendingKdeEvent;
            pendingKdeEvent = null;
            if (!ev || disposed) return;
            if (!cachedSvgRect) cachedSvgRect = measureSvgRect();
            const rect = cachedSvgRect;
            const scaleX = rect.width > 0 ? svgW / rect.width : 1;
            const localX = (ev.clientX - rect.left) * scaleX;
            const frac = clamp((localX - l) / Math.max(1, rightX - l));
            const pxX = x(frac);
            const valAtX = frac * max;

            if (crossLine) {
              crossLine.setAttribute('x1', pxX.toFixed(1));
              crossLine.setAttribute('x2', pxX.toFixed(1));
              crossLine.classList.add('is-visible');
            }
            const rowsTip = displayModels.map((q, k) => {
              const c = curves[k];
              const idxFloat = frac * (c.ys.length - 1);
              const lo = Math.floor(idxFloat);
              const hi = Math.min(c.ys.length - 1, lo + 1);
              const dens = c.ys[lo] + (c.ys[hi] - c.ys[lo]) * (idxFloat - lo);
              const pyY = y(dens / peak);
              if (crossDots[k]) {
                crossDots[k].setAttribute('cx', pxX.toFixed(1));
                crossDots[k].setAttribute('cy', pyY.toFixed(1));
                crossDots[k].classList.add('is-visible');
              }
              const pct = percentileRank(q.vals, valAtX);
              const hs = hoverStats[k];
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:4px;font-size:11px;">
                <span style="display:inline-flex;align-items:center;gap:5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  <span style="width:7px;height:7px;border-radius:50%;background:${hs.color};flex:none;"></span>${hs.labelHtml}
                </span>
                <span class="ag-spd-mono" style="white-space:nowrap;color:var(--spd-text-sec);">${escHtml(pctLabel)} ${Math.round(pct)}% · P50 ${hs.p50Text} · P90 ${hs.p90Text}</span>
              </div>`;
            }).join('');

            showTooltip(ev, `<div style="font-weight:500;margin-bottom:2px;">@ ${formatCompact(valAtX)} ${escHtml(unit)}</div>${rowsTip}`);
          };

          const onKdeMove = (ev) => {
            pendingKdeEvent = { clientX: Number(ev?.clientX || 0), clientY: Number(ev?.clientY || 0) };
            scheduleHoverFrame(flushKdeMove);
          };

          const onKdeLeave = () => {
            pendingKdeEvent = null;
            cancelHoverRaf();
            cachedSvgRect = null;
            if (crossLine) crossLine.classList.remove('is-visible');
            for (const d of crossDots) d?.classList?.remove('is-visible');
            hideTooltip();
          };

          svgEl.addEventListener('pointerenter', onKdeEnter);
          svgEl.addEventListener('pointermove', onKdeMove);
          svgEl.addEventListener('pointerleave', onKdeLeave);
          kdeHoverCleanup = () => {
            if (invalidateKdeRectFn === invalidateSvgRect) invalidateKdeRectFn = null;
            rectInvalidators.delete(invalidateSvgRect);
            pendingKdeEvent = null;
            cachedSvgRect = null;
            cancelHoverRaf();
            svgEl.removeEventListener('pointerenter', onKdeEnter);
            svgEl.removeEventListener('pointermove', onKdeMove);
            svgEl.removeEventListener('pointerleave', onKdeLeave);
          };
        }

        bodyEl.querySelectorAll('[data-msc-arena-toggle]').forEach(btnEl => {
          btnEl.addEventListener('click', () => {
            const id = btnEl.getAttribute('data-msc-arena-toggle');
            const cur = state.arenaSelectedIds.slice();
            const idx = cur.indexOf(id);
            if (idx >= 0) {
              if (cur.length <= 2) {
                showToast(t('msc.arena.minTwoHint', __AG_TR__(state.lang, '至少保留 2 款模型参与对比', '至少保留 2 款模型參與對比', 'Keep at least 2 models selected')));
                return;
              }
              cur.splice(idx, 1);
            } else {
              cur.push(id);
            }
            state.arenaSelectedIds = cur;
            state.arenaFocusPair = null;
            renderArenaBody();
            attachInteractiveBars();
          });
        });

        bodyEl.querySelectorAll('[data-msc-arena-quick]').forEach(qBtn => {
          qBtn.addEventListener('click', () => {
            const kind = qBtn.getAttribute('data-msc-arena-quick');
            const rankedPool = computePoolStandings(pool).map(s => s.q.m.id);
            if (kind === 'all') {
              state.arenaSelectedIds = poolIds.slice();
            } else if (kind === 'top3') {
              state.arenaSelectedIds = rankedPool.slice(0, Math.min(3, rankedPool.length));
            } else if (kind === 'reset2') {
              state.arenaSelectedIds = rankedPool.slice(0, Math.min(2, rankedPool.length));
            }
            state.arenaFocusPair = null;
            renderArenaBody();
            attachInteractiveBars();
          });
        });

        bodyEl.querySelectorAll('[data-spd-act="duel"]').forEach(cellEl => {
          cellEl.addEventListener('click', () => {
            const idA = cellEl.getAttribute('data-pair-a');
            const idB = cellEl.getAttribute('data-pair-b');
            if (!idA || !idB) return;
            const samePair = state.arenaFocusPair
              && ((state.arenaFocusPair[0] === idA && state.arenaFocusPair[1] === idB)
                || (state.arenaFocusPair[0] === idB && state.arenaFocusPair[1] === idA));
            state.arenaFocusPair = samePair ? null : [idA, idB];
            state.duelPair = samePair ? [] : [idA, idB];
            renderArenaBody();
            attachInteractiveBars();
          });
        });

        const restoreBtn = bodyEl.querySelector('[data-msc-arena-restore]');
        if (restoreBtn) {
          restoreBtn.addEventListener('click', () => {
            state.arenaFocusPair = null;
            state.duelPair = [];
            renderArenaBody();
            attachInteractiveBars();
          });
        }

        bodyEl.querySelectorAll('[data-msc-standing-id]').forEach(rowEl => {
          rowEl.addEventListener('keydown', ev => {
            if (ev.key !== 'Enter' && ev.key !== ' ') return;
            ev.preventDefault?.();
            const id = rowEl.getAttribute('data-msc-standing-id');
            if (!id) return;
            pinned = pinned === id ? null : id;
            spotlight(pinned, ev);
          });
        });
      }

      renderArenaBody();
    }
    function renderContext(rows) {
      const copy = getCopy();
      const k=state.ctxMetric;
      const options={tps:'tok/s',ttft:'TTFT · s'};
      rows.forEach(q=>{
        q.buckets=CTX_BUCKET_DEFS.map(def=>median(q.samples.filter(s=>s.ctxK!=null && s.ctxK>=def.min && s.ctxK<def.max)
          .map(s=>k==='tps'?s.streamingTps:s.ttftSec).filter(Number.isFinite)));
        q.times=sortedNumbers(q.samples.map(pickTtft));
      });
      const max=maxOf(rows.flatMap(q=>q.buckets))*1.08;
      const describe=q=>q.buckets.map((n,i)=>n!=null?CTX_BUCKET_DEFS[i].label+' · '+fmt(n,2):'').filter(Boolean).join(' / ')||'—';
      wsEl.innerHTML=`<div class="ag-spd-stack">${slider('tailSla','SLA · TTFT',.5,60,.1,'s')}
        <div class="ag-spd-split"><div><div class="ag-spd-inline">${segment(options,'ctxMetric')}</div><div data-plot="true"></div>${legend(rows,describe)}</div>
        <div><b>${copy.ctxTtftCompliance}</b>${rows.map(q=>`<div class="ag-spd-mini" ${series(q.m)}><div class="ag-spd-inline">${dot(q.m)}<b data-sla="true"></b></div>${bar(0,q.m.color)}</div>`).join('')}</div></div></div>`;
      const host=$('[data-plot]');
      const {x,y,draw,b,w}=plot(host,275);
      const paths=rows.map(q=>{
        const points=q.buckets.map((n,i)=>n==null?null:{x:x(i/(q.buckets.length-1)),y:y(n/max)}).filter(Boolean);
        if (!points.length) return '';
        return `<g ${series(q.m)}><path fill="none" stroke="var(--c)" stroke-width="2.3" d="${buildSmoothSplinePath(points,b)}"/>
          ${points.map(p=>`<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="var(--c)"/>`).join('')}</g>`;
      }).join('');
      if (paths) draw(CTX_BUCKET_DEFS.map(d=>w<510?d.label.split('–')[0]:d.label),f=>fmt(f*max),options[k],'Context · K',paths);
      else host.innerHTML=`<div data-spd-ctx-empty="true">${empty()}</div>`;
      const rates=all('[data-sla]'), tracks=all('.ag-spd-mini .ag-spd-bar-track');
      connectSlider('tailSla',limit=>rows.forEach((q,i)=>{
        const n=q.times.length, hits=q.times.filter(t=>t<=limit).length;
        rates[i].textContent=n?`${hits}/${n} · ${fmt(100*hits/n,1,'%')}`:'—';
        const trk = tracks[i];
        if (!trk) return;
        let fillNode = trk.querySelector('.ag-spd-bar-fill');
        if (n > 0 && hits > 0) {
          const pct = clampBarPct((100 * hits) / n);
          trk.removeAttribute('data-bar-empty');
          if (!fillNode) {
            fillNode = doc.createElement('div');
            fillNode.className = 'ag-spd-bar-fill';
            trk.appendChild(fillNode);
          }
          fillNode.style.setProperty('--c', q.m.color);
          fillNode.style.setProperty('--left', '0%');
          fillNode.style.setProperty('--right', `${Number((100 - pct).toFixed(3))}%`);
        } else {
          trk.setAttribute('data-bar-empty', 'true');
          if (fillNode) fillNode.remove();
        }
      }));
    }


    const nav = rootEl.querySelector('[data-stage-nav]');
    const renderers = {
      leaderboard:renderLeaderboard, quadrant:rows=>renderFrontier(rows,false),
      cost:rows=>renderFrontier(rows,true), crossover:renderRace, agent:renderAgent,
      reasoning:renderReasoning, matrix:renderArena, ctxscale:renderContext
    };
    function buildPollSigForParams(params) {
      const acc = [0x811c9dc5, 0x050c5d1f];
      fnvMixStrDual(acc, params.lang);
      fnvMixStrDual(acc, params.theme);
      fnvMixStrDual(acc, params.layoutMode);
      fnvMixStrDual(acc, params.effectiveLayout);
      fnvMixStrDual(acc, params.localDeviceId);
      fnvMixStrDual(acc, params.view);
      fnvMixStrDual(acc, params.rateMode);
      fnvMixStrDual(acc, params.statMode);
      fnvMixStrDual(acc, params.heroSort);
      fnvMixStrDual(acc, params.baselineId || '');
      fnvMixStrDual(acc, Array.isArray(params.selectedIds) ? params.selectedIds.join('\u0001') : '');
      fnvMixNumDual(acc, params.initializedSelection);
      fnvMixNumDual(acc, params.userClearedSelection);
      fnvMixNumDual(acc, params.crossTokens);
      fnvMixStrDual(acc, params.matrixRule);
      fnvMixStrDual(acc, Array.isArray(params.duelPair) ? params.duelPair.join('\u0001') : '');
      fnvMixNumDual(acc, params.tailSla);
      fnvMixStrDual(acc, params.ctxMetric);
      fnvMixNumDual(acc, params.agentMin);
      fnvMixStrDual(acc, params.mode);
      fnvMixStrDual(acc, params.dumbMode);
      fnvMixStrDual(acc, Array.isArray(params.arenaSelectedIds) ? params.arenaSelectedIds.join('\u0001') : '');
      fnvMixStrDual(acc, Array.isArray(params.arenaFocusPair) ? params.arenaFocusPair.join('\u0001') : '');
      const f = params.filters || state.filters;
      fnvMixStrDual(acc, f.dateRange || 'all');
      fnvMixStrDual(acc, f.source || 'all');
      fnvMixStrDual(acc, f.accountScope || 'all');
      fnvMixStrDual(acc, f.customStart || '');
      fnvMixStrDual(acc, f.customEnd || '');
      fnvMixStrDual(acc, f.todayStr || formatLocalYmd(new Date()));
      fnvMixStrDual(acc, params.recordsDataSig || '');
      const copyProbe = getSpeedCompareCopy(params.lang);
      fnvMixStrDual(acc, copyProbe?.viewLeaderboard || '');
      fnvMixStrDual(acc, copyProbe?.heroEmptyTitle || '');
      return formatFnvDualHex(acc);
    }

    function buildCurrentPollSig() {
      return buildPollSigForParams({
        lang: state.lang,
        theme: state.theme,
        layoutMode: state.layoutMode,
        effectiveLayout: state.effectiveLayout,
        localDeviceId: state.localDeviceId,
        view: state.view,
        rateMode: state.rateMode,
        statMode: state.statMode,
        heroSort: state.heroSort,
        baselineId: state.baselineId,
        selectedIds: state.selectedIds,
        initializedSelection: state.initializedSelection,
        userClearedSelection: state.userClearedSelection,
        crossTokens: state.crossTokens,
        matrixRule: state.matrixRule,
        duelPair: state.duelPair,
        tailSla: state.tailSla,
        ctxMetric: state.ctxMetric,
        agentMin: state.agentMin,
        mode: state.mode,
        dumbMode: state.dumbMode,
        arenaSelectedIds: state.arenaSelectedIds,
        arenaFocusPair: state.arenaFocusPair,
        filters: state.filters,
        recordsDataSig: lastRecordsDataSig
      });
    }

    function renderNavigation() {
      const labels=viewLabels();
      const navSig = `${state.lang}:${labels.leaderboard || ''}:${labels.matrix || ''}`;
      if (nav.getAttribute('data-nav-sig')!==navSig) {
        nav.setAttribute('lang',state.lang);
        nav.setAttribute('data-nav-sig',navSig);
        nav.innerHTML=`<div class="ag-spd-seg ag-spd-nav">${ALL_VIEW_IDS.map(id=>{
          const label=id==='matrix'?`<span data-spd-act="toggle-deep-dive"><span data-spd-act="group" data-val="release"><span data-spd-act="view" data-val="dumbbell">${labels[id]}</span></span></span>`:labels[id];
          return `<button type="button" class="ag-spd-seg-btn" data-spd-act="view" data-val="${id}" data-stage-view="${id}">${label}</button>`;
        }).join('')}</div>`;
      }
      nav.querySelectorAll('[data-stage-view]').forEach(el=>{
        const active=el.getAttribute('data-stage-view')===state.view;
        el.classList.toggle('is-active',active);
        el.setAttribute('aria-pressed',String(active));
      });
      syncSegmentedIndicator(nav.querySelector('.ag-spd-seg'));
    }
    function renderWorkspace(enter=true) {
      const prevView = wsEl.getAttribute('data-spd-view');
      const rows=buildRows();
      const hasValidHero = state.view === 'leaderboard'
        && prevView === 'leaderboard'
        && rows.length > 0
        && rows.some((r) => (r.st?.speedN > 0) || (r.st?.ttftN > 0))
        && Boolean(wsEl.querySelector('[data-spd-hero="true"]'));
      const before=positionMap();
      wsEl.style.minHeight = wsEl.getBoundingClientRect().height + 'px';
      clearViewResources({ keepTooltip: hasValidHero && tooltipOpen });
      startRace=null;
      if (!hasValidHero) pinned=null;
      tips.clear();
      wsEl.setAttribute('data-spd-view',state.view);
      if (rows.length) renderers[state.view](rows);
      else {
        clearReadoutCleanups();
        wsEl.innerHTML=emptyPoolHtml();
      }
      wsEl.style.minHeight = '';
      if (enter) animateStage();
      else if (state.view==='leaderboard') reorder(before);
      attachInteractiveBars();
      syncAllSegmentedIndicators(true,wsEl);
    }
    function animateStage() {
      wsEl.classList.remove('ag-spd-enter');
      void wsEl.offsetWidth;
      wsEl.classList.add('ag-spd-enter');
    }
    function renderContent(enter) {
      renderDock();
      renderHeader();
      renderWorkspace(enter);
      syncAllSegmentedIndicators(true,headerEl);
    }
    function renderAll(opts={}) {
      if (disposed) return;
      if (!opts.preservePicker) closeActivePopover();
      rootEl.setAttribute('data-theme',state.theme);
      resolveEffectiveLayout();
      ensureValidRefs();
      if (!dateBarEl.querySelector('[data-spd-date-track]') || opts.force) renderDateBar();
      syncDates();
      renderNavigation();
      renderContent(false);
      if (opts.preservePicker && activePopoverEl) {
        activePopoverEl.setAttribute('data-theme',state.theme);
        renderModelPickerBody(activePopoverEl);
      }
      lastRenderedPollSig = buildCurrentPollSig();
    }
    function setView(id) {
      if (!ALL_VIEW_IDS.includes(id) || disposed) return;
      if (id !== 'crossover') {
        pausedByVisibility = false;
        unbindRaceWindowVisibilityListeners();
      }
      state.view=id;
      renderNavigation();
      renderHeader();
      renderWorkspace();
      syncAllSegmentedIndicators(true,headerEl);
      lastRenderedPollSig = buildCurrentPollSig();
    }
    function setRateMode(mode) {
      state.rateMode=mode==='e2e'?'e2e':'streaming';
      renderContent(false);
      lastRenderedPollSig = buildCurrentPollSig();
    }
    function setStatMode(mode) {
      if (!['mean','p50','p90','efficiency'].includes(mode)) return;
      state.statMode=mode;
      renderContent(false);
      lastRenderedPollSig = buildCurrentPollSig();
    }
    function editName(open) {
      naming=open;
      renderDock();
      attachInteractiveBars();
      dockEl.querySelector(open?'[data-preset-name]':'[data-spd-act="new-preset"]')?.focus?.();
    }
    function onRootClick(ev) {
      const target=ev.target;
      const el=target.closest?.('[data-stage-view]') || target.closest?.('[data-spd-act]');
      if (!el || !rootEl.contains(el)) return;
      const val=el.getAttribute('data-val');
      if (el.getAttribute('data-spd-select')==='true') {
        ev.stopPropagation?.();
        openSelectPopover(el);
        return;
      }
      switch(el.getAttribute('data-spd-act')) {
        case 'rate': setRateMode(val);break;
        case 'stat': setStatMode(val);break;
        case 'view': setView(val);break;
        case 'date-preset': setDateRange(val);break;
        case 'date-apply': {
          const s=dateBarEl.querySelector('[data-spd-date-input="start"]').value;
          const e=dateBarEl.querySelector('[data-spd-date-input="end"]').value;
          if (parseLocalYmd(s) && parseLocalYmd(e)) setDateRange('custom',s,e);
          break;
        }
        case 'open-picker': ev.stopPropagation?.();openModelPicker();break;
        case 'toggle-model': toggleModel(val);break;
        case 'baseline': setBaseline(val);break;
        case 'preset': applyPreset(val);break;
        case 'new-preset': editName(true);break;
        case 'cancel-preset': editName(false);break;
        case 'save-preset': savePreset();break;
        case 'delete-preset': changePresets(presets.filter((_,i)=>i!==Number(val)));break;
        case 'race': toggleWaterfallRace();break;
        case 'export-md': exportMarkdown();break;
        case 'set-opt': {
          const key=el.getAttribute('data-key');
          if (['ctxMetric','matrixRule','dumbMode','mode'].includes(key)) {
            state[key]=val;
            renderWorkspace();
          }
        }
      }
    }
    function handleSeries(ev) {
      const node=ev.target?.closest?.('[data-series]');
      if (!node || !wsEl.contains(node)) return;
      const id=node.getAttribute('data-series');
      if (ev.type==='click') {
        const interactive = ev.target?.closest?.('input, textarea, select, a[href], [data-spd-act], [data-range-wrap], [role="slider"]');
        if (interactive && interactive !== node) return;
        if (node.matches?.('[data-spd-act]')) return;
        pinned=pinned===id?null:id;
        spotlight(pinned,ev);
      } else if (!pinned && !node.contains(ev.relatedTarget || null)) {
        spotlight(ev.type==='mouseout'?null:id,ev);
      }
    }
    function onKeyDown(ev) {
      if (!ev || ev.isComposing || ev.keyCode === 229) return;
      if (ev.key !== 'Escape') return;
      invalidateVisibilityCache();
      if (isViewportOrPanelHidden()) return;
      if (naming) editName(false);
      if (activePopoverEl) closeActivePopover({ restoreFocus: true });
      pinned = null;
      spotlight(null, ev);
    }
    function onRootKeyDown(ev) {
      if (!ev || ev.isComposing || ev.keyCode === 229) return;
      if (ev.target.getAttribute?.('data-preset-name') && ev.key==='Enter') {
        ev.preventDefault?.();
        savePreset();
      } else if (['ArrowDown','ArrowUp'].includes(ev.key) && ev.target.getAttribute?.('data-spd-select')) {
        ev.preventDefault?.();
        openSelectPopover(ev.target);
      }
    }
    let lastWidth=0;
    function onScrollInvalidate() {
      if (
        disposed
        || !rootEl
        || rootEl.isConnected === false
        || (containerEl && containerEl.isConnected === false)
        || (doc && (doc.hidden === true || doc.visibilityState === 'hidden'))
        || hasHiddenAttrOrInlineStyle(rootEl)
        || hasHiddenAttrOrInlineStyle(containerEl)
        || hasHiddenAncestorFast()
        || isViewportOrPanelHidden()
      ) {
        return;
      }
      invalidateCachedRects();
    }
    function flushPendingVisibleRender() {
      if (disposed || !pendingVisibleRender) return false;
      invalidateVisibilityCache();
      if (isViewportOrPanelHidden()) return false;
      const shouldForce = pendingForceRender;
      pendingVisibleRender = false;
      pendingForceRender = false;
      if (deferredHasRecords || deferredFiltersInput) {
        const recPayload = deferredHasRecords ? deferredRecordsInput : undefined;
        const fltPayload = deferredFiltersInput || undefined;
        deferredHasRecords = false;
        deferredRecordsInput = undefined;
        deferredFiltersInput = null;
        if (recPayload !== undefined) {
          lastRecordsDataSig = computeRecordsDataFnvSig(recPayload, state.localDeviceId);
        }
        ingestData(recPayload, fltPayload);
      }
      const keepPicker = activePopoverType === 'picker' && Boolean(activePopoverEl);
      renderAll({ preservePicker: keepPicker, force: shouldForce || !dateBarEl.querySelector('[data-spd-date-track]') });
      const wNow = wsEl.getBoundingClientRect().width;
      if (wNow > 0) {
        hasMeasuredPositiveWidth = true;
        lastWidth = wNow;
      }
      return true;
    }

    function onWindowResize() {
      if (disposed) return;
      invalidateVisibilityCache();
      invalidateCachedRects();
      invalidateTooltipCache();
      if (isViewportOrPanelHidden()) {
        pauseWaterfallRaceForHidden();
        return;
      }
      if (flushPendingVisibleRender()) {
        return;
      }
      resolveEffectiveLayout();
      const width=wsEl.getBoundingClientRect().width;
      if (width > 0) hasMeasuredPositiveWidth = true;
      const chart = $('.ag-spd-chart');
      const mismatch = chart?.viewBox && Math.abs(chart.getBoundingClientRect().width-chart.viewBox.baseVal.width)>.05;
      if (!width || (width===lastWidth && (!mismatch || rangeDragging || state.wfRaceRunning))) return;
      lastWidth=width;
      syncDates();
      syncAllSegmentedIndicators(true);
      if (mismatch && !rangeDragging && !state.wfRaceRunning) renderWorkspace(false);
      lastRenderedPollSig = buildCurrentPollSig();
    }
    rootEl.addEventListener('click',onRootClick);
    rootEl.addEventListener('keydown',onRootKeyDown);
    for (const event of ['mouseover','mouseout','click']) wsEl.addEventListener(event,handleSeries);
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('resize', onWindowResize);
      win.addEventListener('keydown', onKeyDown);
      winListenersBound = true;
      activeGlobalListeners += 2;
    }
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', onVisibilityChange);
      visibilityBound = true;
      activeGlobalListeners += 1;
      doc.addEventListener('scroll', onScrollInvalidate, true);
      scrollDocBound = true;
      activeGlobalListeners += 1;
    }

    const RO = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
    if (typeof RO === 'function') {
      try {
        resizeObs = new RO(() => onWindowResize());
        resizeObs.observe(containerEl);
      } catch { resizeObs = null; }
    }

    const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
    if (typeof MO === 'function') {
      try {
        visibilityAttrObs = new MO(() => {
          if (disposed) return;
          invalidateVisibilityCache();
          if (isViewportOrPanelHidden()) {
            pauseWaterfallRaceForHidden();
            return;
          }
          flushPendingVisibleRender();
        });
        const attrTargets = [containerEl, containerEl?.parentElement || containerEl?.parentNode].filter(Boolean);
        for (const tNode of attrTargets) {
          if (typeof tNode.addEventListener === 'function' || tNode.nodeType === 1) {
            try {
              visibilityAttrObs.observe(tNode, {
                attributes: true,
                attributeFilter: ['hidden', 'style', 'class', 'aria-hidden', 'data-collapsed']
              });
            } catch { }
          }
        }
      } catch { visibilityAttrObs = null; }
    }

    const initRecordsPayload = initialOptions.records ?? initialOptions.ledger ?? [];
    invalidateVisibilityCache();
    if (isViewportOrPanelHidden()) {
      deferredHasRecords = true;
      deferredRecordsInput = initRecordsPayload;
      deferredFiltersInput = initialOptions.filters ? { ...initialOptions.filters } : {};
      pendingVisibleRender = true;
      pendingForceRender = true;
    } else {
      lastRecordsDataSig = computeRecordsDataFnvSig(initRecordsPayload, state.localDeviceId);
      ingestData(initRecordsPayload, initialOptions.filters || {});
      renderAll();
      lastWidth = wsEl.getBoundingClientRect().width;
      if (lastWidth > 0) hasMeasuredPositiveWidth = true;
    }

    function update(nextOptions={}) {
      if (disposed) return;
      const nextLang = nextOptions.lang ? resolveSpeedLang(nextOptions.lang) : state.lang;
      const nextTheme = nextOptions.theme ? (nextOptions.theme === 'light' ? 'light' : 'dark') : state.theme;
      const nextLayoutMode = nextOptions.layoutMode || state.layoutMode;
      const nextDeviceId = nextOptions.localDeviceId !== undefined ? String(nextOptions.localDeviceId || '') : state.localDeviceId;
      const nextFilters = (nextOptions.filters && typeof nextOptions.filters === 'object')
        ? { ...state.filters, ...nextOptions.filters }
        : state.filters;
      const hasRecordsUpdate = nextOptions.records !== undefined || nextOptions.ledger !== undefined;
      const incomingRecords = nextOptions.records !== undefined ? nextOptions.records : nextOptions.ledger;

      invalidateVisibilityCache();
      if (isViewportOrPanelHidden()) {
        if (nextLang !== state.lang || nextTheme !== state.theme) invalidateTooltipCache();
        if (nextLang !== state.lang) pendingForceRender = true;
        state.lang = nextLang;
        state.theme = nextTheme;
        state.layoutMode = nextLayoutMode;
        state.localDeviceId = nextDeviceId;
        state.filters = nextFilters;
        rootEl.setAttribute('data-theme', state.theme);
        if (hasRecordsUpdate) {
          deferredHasRecords = true;
          deferredRecordsInput = incomingRecords;
        }
        if (nextOptions.filters && typeof nextOptions.filters === 'object') {
          deferredFiltersInput = { ...(deferredFiltersInput || {}), ...nextOptions.filters };
        }
        if (nextOptions.force) pendingForceRender = true;
        pendingVisibleRender = true;
        return;
      }

      if (pendingVisibleRender) {
        if (nextOptions.lang) state.lang = nextLang;
        if (nextOptions.theme) state.theme = nextTheme;
        if (nextOptions.layoutMode) state.layoutMode = nextLayoutMode;
        if (nextOptions.localDeviceId !== undefined) state.localDeviceId = nextDeviceId;
        if (hasRecordsUpdate) {
          deferredHasRecords = true;
          deferredRecordsInput = incomingRecords;
        }
        if (nextOptions.filters && typeof nextOptions.filters === 'object') {
          deferredFiltersInput = { ...(deferredFiltersInput || {}), ...nextOptions.filters };
        }
        if (nextOptions.force) pendingForceRender = true;
        flushPendingVisibleRender();
        return;
      }

      const candidateRecordsSig = (hasRecordsUpdate || nextDeviceId !== state.localDeviceId)
        ? computeRecordsDataFnvSig(hasRecordsUpdate ? incomingRecords : state.rawRecords, nextDeviceId)
        : lastRecordsDataSig;

      let nextEffectiveLayout = state.effectiveLayout;
      if (nextLayoutMode === 'compact' || nextLayoutMode === 'wide') {
        nextEffectiveLayout = nextLayoutMode;
      } else {
        const w = Number(containerEl?.clientWidth || containerEl?.getBoundingClientRect?.()?.width || win?.innerWidth || 1200);
        nextEffectiveLayout = (w > 0 && w < COMPACT_BREAKPOINT_PX) ? 'compact' : 'wide';
      }

      if (!nextOptions.force && wsEl.firstChild && lastRenderedPollSig) {
        const candidatePollSig = buildPollSigForParams({
          lang: nextLang,
          theme: nextTheme,
          layoutMode: nextLayoutMode,
          effectiveLayout: nextEffectiveLayout,
          localDeviceId: nextDeviceId,
          view: state.view,
          rateMode: state.rateMode,
          statMode: state.statMode,
          heroSort: state.heroSort,
          baselineId: state.baselineId,
          selectedIds: state.selectedIds,
          initializedSelection: state.initializedSelection,
          userClearedSelection: state.userClearedSelection,
          crossTokens: state.crossTokens,
          matrixRule: state.matrixRule,
          duelPair: state.duelPair,
          tailSla: state.tailSla,
          ctxMetric: state.ctxMetric,
          agentMin: state.agentMin,
          mode: state.mode,
          dumbMode: state.dumbMode,
          arenaSelectedIds: state.arenaSelectedIds,
          arenaFocusPair: state.arenaFocusPair,
          filters: nextFilters,
          recordsDataSig: candidateRecordsSig
        });
        if (candidatePollSig === lastRenderedPollSig) {
          pollShortCircuitHits += 1;
          return;
        }
      }

      const prev=currentDates(), oldLang=state.lang, oldTheme=state.theme, oldLayout=state.layoutMode;
      const keepPicker = activePopoverType === 'picker' && Boolean(activePopoverEl);
      state.lang = nextLang;
      state.theme = nextTheme;
      state.layoutMode = nextLayoutMode;
      state.localDeviceId = nextDeviceId;
      if (hasRecordsUpdate || nextOptions.filters) {
        lastRecordsDataSig = candidateRecordsSig;
        ingestData(
          hasRecordsUpdate ? incomingRecords : undefined,
          nextOptions.filters
        );
      }

      const dateChanged = prev.effectiveStartDate !== state.meta.effectiveStartDate || prev.effectiveEndDate !== state.meta.effectiveEndDate;
      const majorChange = Boolean(nextOptions.force || oldLang !== state.lang || oldTheme !== state.theme || oldLayout !== state.layoutMode || dateChanged);
      if (oldLang !== state.lang || oldTheme !== state.theme) invalidateTooltipCache();
      if (nextOptions.force || dateChanged) visualRange = null;
      if (!majorChange && (state.wfRaceRunning || rangeDragging || crossDragging)) {
        return;
      }
      renderAll({preservePicker:keepPicker,force:nextOptions.force || oldLang!==state.lang});
    }
    function destroy() {
      if (disposed) return;
      disposed = true;
      pendingVisibleRender = false;
      pendingForceRender = false;
      deferredHasRecords = false;
      deferredRecordsInput = undefined;
      deferredFiltersInput = null;
      lastRenderedPollSig = '';
      lastRecordsDataSig = '';
      fills.clear();
      tips.clear();
      autoSeenModelIds.clear();
      statsCache = new WeakMap();
      activeSelectItemsMap = new WeakMap();
      invalidateVisibilityCache();
      invalidateCachedRects();
      invalidateTooltipCache();
      rectInvalidators.clear();
      lastTooltipHtml = '';
      lastTooltipTransform = '';
      tooltipOpen = false;
      closeActivePopover();
      clearViewResources();
      clearDateDrag();
      clearStripCleanups();
      clearReadoutCleanups();
      try { clearTimeout(toastTimer); } catch { }
      toastTimer = null;
      rootEl.removeEventListener('click', onRootClick);
      rootEl.removeEventListener('keydown',onRootKeyDown);
      for (const event of ['mouseover','mouseout','click']) wsEl.removeEventListener(event,handleSeries);
      pausedByVisibility = false;
      unbindRaceWindowVisibilityListeners();
      if (winListenersBound && win && typeof win.removeEventListener === 'function') {
        try { win.removeEventListener('resize', onWindowResize); } catch { }
        try { win.removeEventListener('keydown', onKeyDown); } catch { }
        winListenersBound = false;
        activeGlobalListeners = Math.max(0, activeGlobalListeners - 2);
      }
      if (visibilityBound && doc && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('visibilitychange', onVisibilityChange); } catch { }
        visibilityBound = false;
        activeGlobalListeners = Math.max(0, activeGlobalListeners - 1);
      }
      if (scrollDocBound && doc && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('scroll', onScrollInvalidate, true); } catch { }
        scrollDocBound = false;
        activeGlobalListeners = Math.max(0, activeGlobalListeners - 1);
      }
      try { resizeObs?.disconnect?.(); } catch { }
      resizeObs = null;
      try { visibilityAttrObs?.disconnect?.(); } catch { }
      visibilityAttrObs = null;
      try { rootEl.remove?.(); } catch { }
    }

    return {
      update,
      setView,
      setBaseline,
      applyPreset,
      toggleModel,
      setRateMode,
      setStatMode,
      setDateRange,
      openModelPicker,
      closeActivePopover,
      hasOpenPopover: () => Boolean(activePopoverEl),
      isInteracting: () => Boolean(dateDragging || crossDragging || rangeDragging || state.wfRaceRunning || activePopoverEl),
      exportMarkdown,
      toggleWaterfallRace,
      getState: () => ({
        lang: state.lang,
        theme: state.theme,
        layoutMode: state.layoutMode,
        effectiveLayout: state.effectiveLayout,
        view: state.view,
        rateMode: state.rateMode,
        statMode: state.statMode,
        heroSort: state.heroSort,
        crossTokens: state.crossTokens,
        agentMin: state.agentMin,
        arenaSelectedIds: state.arenaSelectedIds.slice(),
        arenaFocusPair: state.arenaFocusPair ? state.arenaFocusPair.slice() : null,
        filters: { ...state.filters },
        selectedIds: state.selectedIds.slice(),
        activeSelectedIds: getSelected().map((m) => m.id),
        baselineId: state.baselineId,
        userClearedSelection: state.userClearedSelection,
        modelCount: state.models.length,
        insufficientModelCount: state.insufficientModels.length,
        allKnownModelCount: state.allKnownModels.length,
        meta: { ...state.meta },
        lastExportedMarkdown: state.lastExportedMarkdown,
        disposed
      }),
      getActiveDiagnostics: () => ({
        disposed,
        activeGlobalListeners,
        hasCrossDragCleanup: Boolean(crossDragCleanup),
        hasDateDragCleanup: Boolean(dateDragCleanup),
        hasOpenPopover: Boolean(activePopoverEl),
        stripCleanupCount: activeStripCleanups.size,
        readoutCleanupCount: activeReadoutCleanups.size,
        wfRaceRunning: state.wfRaceRunning,
        hasWfRaf: wfRafId !== null,
        hasWfWatchdog: wfWatchdogId !== null,
        hasToastTimer: toastTimer !== null,
        hasResizeObserver: Boolean(resizeObs),
        hasVisibilityAttrObserver: Boolean(visibilityAttrObs),
        pendingVisibleRender,
        pollShortCircuitHits,
        lastPollSignature: lastRenderedPollSig,
        rootConnected: Boolean(rootEl.parentElement || rootEl.parentNode),
        pausedByVisibility,
        kdeCacheHits: kdeMemoStats.hits,
        kdeCacheMisses: kdeMemoStats.misses,
        kdeCacheSize: kdeMemoCache.size
      }),
      destroy,
      dispose: destroy
    };
  }

  const exported = {
    STYLE_ID,
    STYLE_VERSION,
    PALETTE,
    TIER_ORDER,
    DATE_PRESETS,
    ALL_VIEW_IDS,
    CTX_BUCKET_DEFS,
    SPEED_COMPARE_I18N,
    SPEED_COMPARE_CSS,
    MAX_PHYSICAL_STREAM_TPS,
    MAX_PHYSICAL_E2E_TPS,
    resolveSpeedLang,
    getSpeedCompareCopy,
    computeRecordsDataFnvSig,
    getModelColor,
    parseLocalYmd,
    formatLocalYmd,
    addDaysYmd,
    buildContinuousDays,
    resolveDatePresetRange,
    classifyLocalRecord,
    normalizeEffortKey,
    formatTierLabel,
    normalizeModelIdentity,
    normalizeSpeedCallRecord,
    collectSpeedLedgerRecords,
    filterAndBuildModelPool,
    buildModelPickerGroups,
    quantile,
    safeStatObj,
    safeWeightedStatObj,
    computeRobustUpperBound,
    buildSmoothSplinePath,
    computeKDE,
    getKdeCacheStats,
    clearKdeCache,
    countKdePeaks,
    computeModelStats,
    calcWinProb,
    solveCrossovers,
    computeEconomics, groupAgentSessions, agentStats, duelValues,
    formatModelFullLabel,
    formatModelShortLabel,
    buildScorecardMarkdown,
    mount
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGModelSpeedCompare = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
