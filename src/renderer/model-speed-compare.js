'use strict';
/**
 * 模型横向比较模块（14 视角分析实验室）
 * 独立挂载于「上下文汇总」全页的「模型横向比较」标签下，支持深浅双主题与宽窄屏自适应。
 * 同时兼容读取真实账本顶层速度字段与历史归档 speedArchive 字段，支持日期、来源与账号筛选。
 */
(function (rootScope) {
  const STYLE_ID = 'ag-model-speed-compare-styles';
  const STYLE_VERSION = '2.2.0';
  const COMPACT_BREAKPOINT_PX = 760;

  // 高对比非紫色调色板，避免任何紫色字面量
  const PALETTE = Object.freeze([
    '#10B981', '#E11D74', '#EAB308', '#F97316', '#06B6D4',
    '#38BDF8', '#84CC16', '#F43F5E', '#14B8A6', '#D97706'
  ]);

  const VIEW_GROUPS = Object.freeze([
    Object.freeze({ id: 'core', views: Object.freeze(['quadrant', 'beeswarm']) }),
    Object.freeze({ id: 'insight', views: Object.freeze(['ridgeline', 'crossover', 'matrix', 'circadian']) }),
    Object.freeze({ id: 'engineering', views: Object.freeze(['tail', 'ctxscale', 'parallel', 'waterfall']) }),
    Object.freeze({ id: 'release', views: Object.freeze(['dumbbell', 'effort', 'releasebars', 'scorecard']) })
  ]);

  const ALL_VIEW_IDS = Object.freeze(VIEW_GROUPS.flatMap((g) => g.views));

  const TIER_ORDER = Object.freeze(['low', 'medium', 'high', 'xhigh', 'default', 'unknown']);

  const DATE_PRESETS = Object.freeze(['today', '7d', 'lastWeek', '14d', 'all']);

  const CTX_BUCKET_DEFS = Object.freeze([
    Object.freeze({ key: '0-16K', label: '0–16K', min: 0, max: 16 }),
    Object.freeze({ key: '16-32K', label: '16–32K', min: 16, max: 32 }),
    Object.freeze({ key: '32-64K', label: '32–64K', min: 32, max: 64 }),
    Object.freeze({ key: '64-128K', label: '64–128K', min: 64, max: 128 }),
    Object.freeze({ key: '128K+', label: '128K+', min: 128, max: 999999 })
  ]);

  // 全站可见三语文案，严格不含任何中英文括号
  const SPEED_COMPARE_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      navSummary: '上下文汇总',
      tabOverview: '用量总览',
      tabCompare: '模型横向比较',
      compareTitle: '模型横向比较',
      compareSubtitle: '14 视角真实账本速度分析 · 联动顶部日期、来源与账号筛选',
      rateStream: '纯流式 tok/s',
      rateE2e: '端到端 tok/s',
      statP50: '中位数 P50',
      statMean: '均值 Mean',
      statP90: '慢尾 P90',
      statEfficiency: '综合效率',
      basisLabel: '统计口径',
      basisTtft: '首字等待 ttftSec',
      basisGen: '生成耗时 streamingSec / durationSec',
      basisOutput: '输出量 outputTokens',
      basisRateStream: '速率 streamingTps 纯流式',
      basisRateE2e: '速率 tps 端到端',
      basisSamples: '有效速度样本',
      basisCalls: '筛选后调用',
      basisMissing: '缺速度字段',
      basisTopLevel: '顶层字段',
      basisArchive: '历史归档',
      groupCore: '核心解剖',
      groupInsight: '深度洞察',
      groupEngineering: '工程基准',
      groupRelease: '代际发布',
      groupSelectAria: '分析视角分组',
      viewSelectAria: '选择分析视角',
      views: Object.freeze({
        quadrant: '二维体感象限',
        beeswarm: '样本分布解剖',
        ridgeline: '密度山脊瀑布',
        crossover: '任务长度拐点',
        matrix: '实测胜率矩阵',
        circadian: '24h 波动指纹',
        tail: '尾延迟 ECDF',
        ctxscale: '上下文衰减',
        parallel: '帕累托平行轴',
        waterfall: 'ITL 瀑布竞速',
        dumbbell: '世代跃迁哑铃',
        effort: '思考档位缩放',
        releasebars: '基准柱图与置信区间',
        scorecard: '权威总榜'
      }),
      poolTitle: '对比池',
      poolSelectedPrefix: '已选',
      poolSelectedSuffix: '款',
      presetFeatured: '精选 Top 7',
      presetFamily: '同家族全档',
      presetHigh: '高档 PK',
      presetAll: '全选',
      presetClear: '清空',
      openLibrary: '选择模型库',
      poolEmptyHint: '未勾选任何模型 · 支持多模型横向扩展',
      emptySelectedTitle: '当前对比池为空 · 已选 0 款',
      emptySelectedDesc: '点击下方精选 Top 7、全选或选择模型库，即可自由添加任意数量模型进行横向对比',
      emptySelectedAction: '加载精选 Top 7',
      insufficientDataTitle: '数据不足',
      insufficientDataDesc: '当前筛选条件下缺少有效速度字段记录 · 请放宽日期、来源或账号范围',
      insufficientFieldBadge: '数据不足',
      libTitle: '全量模型库 · 跟随真实账本',
      libDesc: '勾选任意模型加入对比池，或点击准星设为 1.00× 对照基准',
      libSearchPlaceholder: '搜索模型名称、档位或变体',
      libDone: '完成',
      libNoMatch: '未找到匹配的模型',
      libSummaryFmt: '已选 {sel} / 可用 {total} 款模型',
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
      date30d: '近 30 天',
      dateAll: '使用至今',
      dateCustom: '自定义日期',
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
      heroTitle: '本机实测速览',
      heroSubtitle: '当前时间段测了哪些模型 · 谁出字快 · 谁先开始回答 · 各测了多少次',
      heroSortLabel: '首屏排序',
      heroSortSpeed: '按出字最快',
      heroSortTtft: '按首字最快',
      heroSortCount: '按请求最多',
      heroSortEff: '按综合效率',
      heroMetricSpeed: '谁出字快',
      heroMetricTtft: '谁先开始回答',
      heroCallsShort: '请求',
      heroSpeedN: '速度',
      heroTtftN: '首字延迟',
      heroSamplesUnit: '条',
      heroSingleModelHint: '当前时间段仅测到 1 款模型档位 · 已展示单模型实测数据',
      heroEmptyTitle: '当前筛选范围内无本机实测记录',
      heroEmptyDesc: '本页仅展示你这台设备实际调用过的模型 · 尝试拖动上方日期条或切换时间预设',
      heroAlgoNote: '实测算法 · 速度与首字延迟按勾选口径独立取中位数 P50 或均值或 P90 · 缺失字段仅排除该项指标不补零不互填',
      heroEstNote: '估算说明 · 固定输出长度耗时按实测 TTFT + 长度 / 实测速率推演，仅用同时具备两项实测值的样本',
      estTag: '估算',
      measuredTag: '实测',
      readoutInspectHint: '滑过或拖动指标条可查看对应刻度与数值',
      deepDiveTitle: '深入分析实验室',
      deepDiveDesc: '多维剖析 14 个交互式速度视角 · 象限分布、首字尾延迟、长文衰减与思考档位缩放',
      deepDiveExpand: '展开 14 视角深入分析',
      deepDiveCollapse: '收起深入分析',
      selectMetricAria: '选择排序或指标',
      selectBaselineAria: '选择对照基准',
      selectTargetAria: '选择对比目标',
      selectHeroAria: '选择聚焦主角',
      noMetricSample: '无有效样本',
      stabBimodal: '双峰',
      stabTight: '极稳',
      stabVolatile: '波动',
      stabSteady: '平稳',
      stabSparse: '稀疏',
      quadShowError: '显示 P25–P75 十字误差须',
      quadShowFamily: '连接同家族档位轨迹 低→中→高',
      quadHint: '气泡大小映射样本量 · 越靠左上角体感越流畅 · 点击气泡切换 1.00× 基准',
      quadSweetSpot: '秒回飞驰甜点区',
      quadWarmFast: '慢热高速引擎',
      quadLight: '轻快响应',
      quadSlow: '等待且偏慢',
      quadAxisX: '首字延迟 TTFT s · 越靠左起手越快',
      quadAxisY: '输出速度 tok/s · 越高越快',
      quadSideTitle: '综合体感速览',
      quadBaseTag: '基准',
      beeMetricTps: '输出速度 tok/s',
      beeMetricTtft: '首字延迟 TTFT s',
      beeMetricTotal500: '500 字总耗时 s',
      beeHint: '箱体 P25–P75 · 竖线中位数 P50 · 须线 P10–P90 · 点击行解剖详情',
      beeP50: 'P50 中位数',
      beeMean: '均值 Mean',
      beeP10P90: 'P10 / P90',
      beeP99: 'P99 极值',
      beeSd: '标准差 SD',
      beeCount: '有效样本量',
      beeBreakdownTitle: '真实口径拆解',
      beeAvgGen: '中位生成耗时',
      beeAvgDur: '中位总耗时',
      beeAvgOut: '中位输出量',
      beeThinkRatio: '思考占比',
      beeSourceMix: '样本来源',
      ridgeMetricTps: '速率密度 tok/s',
      ridgeMetricTtft: '首字延迟密度 TTFT',
      ridgeMetricTotal500: '500 字总耗时密度',
      ridgeHint: '高斯核密度估计 KDE · 自动识别双峰限速特征',
      ridgePrompt: '横向扫过山脊图，右侧实时同步各模型分位占比',
      ridgeCursorLabel: '当前准星',
      ridgeLeqPrefix: '小于等于此值',
      ridgeBimodalBadge: '双峰限速特征',
      crossPreset150: '短答 150 tok',
      crossPreset500: '常规 500 tok',
      crossPreset1500: '长代码 1500 tok',
      crossPreset2500: '超长 2500 tok',
      crossFoundPrefix: '已探测',
      crossFoundSuffix: '个两两反超拐点',
      crossHint: '左右拖动绿色游标或点击图面 · 悬浮绿环看反超字数',
      crossAxisX: '单次回答输出长度 L tokens',
      crossAxisY: '总交卷耗时 TTFT + L / TPS s',
      crossRankTitle: 'tok 实时交卷榜',
      crossShorterBetter: '越短越快',
      crossFastest: '最快交卷',
      crossTipTitle: '反超拐点',
      crossTipOvertakes: '反超',
      crossTipTotal: '交汇总耗时',
      matrixRuleLabel: '胜负规则',
      matrixRuleTps: '纯流式更快 tok/s',
      matrixRuleTtft: '首字更早出 TTFT',
      matrixRuleShort: '短答先交卷 200 tok',
      matrixRuleLong: '长代码先交卷 1500 tok',
      matrixHint: '行击败列的经验胜率 · 点击任意非对角单元格展开双分布对决',
      matrixCorner: '行模型 vs 列模型',
      matrixDuelTitle: 'VS 实测分布对决',
      matrixWinSuffix: '胜',
      circModeRel: '相对自身掉速率',
      circModeAbs: '绝对速度标尺',
      circPrompt: '悬浮任意时段方块查看中位速率与样本量',
      circLegendFull: '满血',
      circLegendMid: '轻度波动',
      circLegendDrop: '高峰掉速',
      circColModel: '模型规格',
      circColPeakTrough: '黄金 / 低谷',
      circColDrop: '掉速',
      circNoHourSample: '该时段无实测样本',
      circSlopeTitle: '同家族思考税坡度 · 低 → 中 → 高档位代价',
      circSingleTierHint: '当前对比池暂无包含多档位的同家族模型 · 勾选同家族多档位后自动展开思考税坡度',
      tailModeEcdf: '累积分布 ECDF',
      tailModePct: '分位爬坡 P10→P99',
      tailMetricTtft: '首字 TTFT',
      tailMetricTps: '输出速率 tok/s',
      tailMetricTotal500: '500 字总耗时',
      tailSlaLabel: 'SLA 达标线',
      tailAxisEcdfXSpeed: '输出速率 tok/s · 越靠右且陡峭越稳 · 绿底为 SLA 达标区',
      tailAxisEcdfXTime: '耗时 s · 越靠左且陡峭越稳 · 绿底为 SLA 达标区',
      tailAxisEcdfY: '累积请求分位 ECDF',
      tailAxisPctX: '分位阶梯 P10 → P99 慢尾翘起越平缓越稳',
      tailAxisPctYSpeed: '速率 tok/s',
      tailAxisPctYTime: '耗时 s',
      tailRankTitle: 'SLA 达标榜',
      tailRatioSpeed: 'P50 / P10 跌落',
      tailRatioTime: 'P99 / P50 暴击',
      tailPassSuffix: '达标',
      ctxMetricTps: '速率衰减 tok/s',
      ctxMetricTtft: '首字延迟增长 TTFT',
      ctxMetricRel: '速度保持率 %',
      ctxShowDots: '叠加原始样本散点',
      ctxHint: '按真实会话上下文体量分桶 · 缺失上下文字段不绘制虚构曲线',
      ctxAxisX: '上下文体量分桶 Context Tokens',
      ctxAxisYTps: '输出速度 tok/s',
      ctxAxisYTtft: '首字延迟 TTFT s',
      ctxAxisYRel: '相对短上下文保持率 %',
      ctxRankTitle: '长上下文抗衰减榜',
      ctxRankSub: '长窗 vs 短窗',
      ctxKeepPrefix: '保持',
      ctxEmptyTitle: '无上下文体量分桶数据',
      ctxEmptyDesc: '当前所选模型的有效速度样本均缺少输入与缓存 Token 字段，已跳过分桶曲线以避免失真',
      parOnlyPareto: '仅显示帕累托前沿最优解',
      parHint: '实线为帕累托前沿 · 虚线为被支配模型 · 越靠上表现越强',
      parSideTitle: '帕累托前沿清单',
      parFrontierTag: '前沿最优',
      parDominatedTag: '被支配',
      parBestPrefix: '最优',
      parAxisTps: '输出速度',
      parAxisTtft: '首字快度',
      parAxisStab: '输出稳定性',
      parAxisCtx: '长文抗衰减',
      parAxisT500: '500 字交卷',
      wfPreset200: '短答 200 tok',
      wfPreset500: '常规 500 tok',
      wfPreset1200: '长代码 1200 tok',
      wfSortTotal: '排序 · 总耗时最快',
      wfSortTtft: '排序 · 首字 TTFT 最快',
      wfSortTps: '排序 · 输出速度最快',
      wfSortItl: '排序 · ITL 间隔最短',
      wfLegend: '斜纹 首字等待 TTFT · 实色 流式冲刺',
      wfStartRace: '同步发车竞速',
      wfStopRace: '停止竞速',
      wfReplayRace: '重新发车竞速',
      wfClockPrefix: '实景计时',
      wfThinking: '首字等待',
      wfStreaming: '吐字',
      wfWaitLabel: '等',
      wfGenLabel: '吐',
      dumbModePair: '1v1 世代跃迁哑铃',
      dumbModeField: '1vN 全池倍率发散',
      dumbBaseLabel: '锚点基准',
      dumbTargetLabel: '对比目标',
      dumbHint: '直出代际提速倍率 · 空心圆为基准锚点 · 实心圆为目标模型',
      dumbHigherBetter: '越高越好',
      dumbLowerBetter: '越低越好',
      dumbFasterSuffix: '更快',
      dumbSlowerSuffix: '更慢',
      dumbTie: '持平 1.00×',
      dumbFieldAnchor: '基准 0% 锚点',
      dumbFieldAxisHint: '← 慢于基准 · 基准线 · 快于基准 →',
      dumbKpiTps: '速率倍率',
      dumbKpiTtft: '首字响应提速',
      dumbKpiT500: '500 字交卷提速',
      dumbKpiCtx: '长文保持率变化',
      dumbMetricTps: '输出吞吐',
      dumbMetricTtft: '首字延迟 TTFT',
      dumbMetricT150: '短答 150 tok',
      dumbMetricT500: '常规 500 tok',
      dumbMetricT1500: '长代码 1500 tok',
      dumbMetricP10: 'P10 慢尾速率底线',
      dumbFieldTps: '输出速度',
      dumbFieldTtft: '首字响应',
      dumbFieldEff500: '500 字等效',
      dumbFieldT1500: '1500 字长码',
      effortMetricTps: '输出速率 tok/s',
      effortMetricTtft: '首字思考 TTFT',
      effortMetricT500: '500 字总耗时',
      effortMetricEff500: '500 字综合效率',
      effortShowBand: '显示 IQR 波动带',
      effortHint: '横看同家族低→中→高思考档位缩放曲线 · 同档多变体自动错开',
      effortSideTitle: '各家族升档缩放比',
      effortSideHint: '单档模型自动呈现单点 · 选择同家族多档位后连成缩放曲线',
      effortSingleTier: '单档样本',
      rbScaleIndex: '基准 100 相对指数',
      rbScaleRaw: '原始等效速率 tok/s',
      rbShowCi: '95% 置信区间误差须 CI',
      rbFocusMode: '主角聚焦 · 其余压灰',
      rbHeroLabel: '聚焦主角',
      rbBaseLine: '100 基准线',
      rbAxisIndex: '相对基准指数 Base 100',
      rbAxisRaw: '实测等效吞吐 tok/s',
      rbSuiteTps: '纯流式吞吐',
      rbSuiteEff150: '短答 150t',
      rbSuiteEff500: '常规 500t',
      rbSuiteEff1500: '长代码 1500t',
      rbSuiteCtx: '长上下文吞吐',
      rbSuiteP10: 'P10 稳态底线',
      scBestOnly: '仅保留各家族最强档',
      scHint: '点击表头排序 · 点击行首准星切换 Δ% 对照基准',
      scExportMd: '复制 Markdown 评测表',
      scColRank: '排名',
      scColModel: '模型规格与配置',
      scColComposite: '综合速度指数',
      scColTps: '速率 tok/s',
      scColTtft: '首字 TTFT',
      scColItl: 'ITL ms/tok',
      scColT500: '500 字交卷',
      scColP90: 'TTFT P90',
      scColCtx: '长文保持',
      scColSamples: '样本与稳态',
      scBaseMark: '基准',
      unitSec: 's',
      unitTps: 'tok/s',
      unitMs: 'ms',
      unitTok: 'tok',
      unitTimes: '次',
      noDataDash: '—'
    }),
    'zh-TW': Object.freeze({
      navSummary: '上下文彙總',
      tabOverview: '用量總覽',
      tabCompare: '模型橫向比較',
      compareTitle: '模型橫向比較',
      compareSubtitle: '14 視角真實帳本速度分析 · 聯動頂部日期、來源與帳號篩選',
      rateStream: '純串流 tok/s',
      rateE2e: '端到端 tok/s',
      statP50: '中位數 P50',
      statMean: '均值 Mean',
      statP90: '慢尾 P90',
      statEfficiency: '綜合效率',
      basisLabel: '統計口徑',
      basisTtft: '首字等待 ttftSec',
      basisGen: '生成耗時 streamingSec / durationSec',
      basisOutput: '輸出量 outputTokens',
      basisRateStream: '速率 streamingTps 純串流',
      basisRateE2e: '速率 tps 端到端',
      basisSamples: '有效速度樣本',
      basisCalls: '篩選後呼叫',
      basisMissing: '缺速度欄位',
      basisTopLevel: '頂層欄位',
      basisArchive: '歷史歸檔',
      groupCore: '核心解剖',
      groupInsight: '深度洞察',
      groupEngineering: '工程基準',
      groupRelease: '代際發布',
      groupSelectAria: '分析視角分組',
      viewSelectAria: '選擇分析視角',
      views: Object.freeze({
        quadrant: '二維體感象限',
        beeswarm: '樣本分布解剖',
        ridgeline: '密度山脊瀑布',
        crossover: '任務長度拐點',
        matrix: '實測勝率矩陣',
        circadian: '24h 波動指紋',
        tail: '尾延遲 ECDF',
        ctxscale: '上下文衰減',
        parallel: '柏拉圖平行軸',
        waterfall: 'ITL 瀑布競速',
        dumbbell: '世代躍遷啞鈴',
        effort: '思考檔位縮放',
        releasebars: '基準柱圖與信賴區間',
        scorecard: '權威總榜'
      }),
      poolTitle: '對比池',
      poolSelectedPrefix: '已選',
      poolSelectedSuffix: '款',
      presetFeatured: '精選 Top 7',
      presetFamily: '同家族全檔',
      presetHigh: '高檔 PK',
      presetAll: '全選',
      presetClear: '清空',
      openLibrary: '選擇模型庫',
      poolEmptyHint: '未勾選任何模型 · 支援多模型橫向擴展',
      emptySelectedTitle: '目前對比池為空 · 已選 0 款',
      emptySelectedDesc: '點擊下方精選 Top 7、全選或選擇模型庫，即可自由新增任意數量模型進行橫向對比',
      emptySelectedAction: '載入精選 Top 7',
      insufficientDataTitle: '資料不足',
      insufficientDataDesc: '目前篩選條件下缺少有效速度欄位記錄 · 請放寬日期、來源或帳號範圍',
      insufficientFieldBadge: '資料不足',
      libTitle: '全量模型庫 · 跟隨真實帳本',
      libDesc: '勾選任意模型加入對比池，或點擊準星設為 1.00× 對照基準',
      libSearchPlaceholder: '搜尋模型名稱、檔位或變體',
      libDone: '完成',
      libNoMatch: '未找到符合的模型',
      libSummaryFmt: '已選 {sel} / 可用 {total} 款模型',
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
      date30d: '近 30 天',
      dateAll: '使用至今',
      dateCustom: '自訂日期',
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
      heroTitle: '本機實測速覽',
      heroSubtitle: '目前時間段測了哪些模型 · 誰出字快 · 誰先開始回答 · 各測了多少次',
      heroSortLabel: '首頁排序',
      heroSortSpeed: '依出字最快',
      heroSortTtft: '依首字最快',
      heroSortCount: '依請求最多',
      heroSortEff: '依綜合效率',
      heroMetricSpeed: '誰出字快',
      heroMetricTtft: '誰先開始回答',
      heroCallsShort: '請求',
      heroSpeedN: '速度',
      heroTtftN: '首字延遲',
      heroSamplesUnit: '筆',
      heroSingleModelHint: '目前時間段僅測到 1 款模型檔位 · 已展示單模型實測資料',
      heroEmptyTitle: '目前篩選範圍內無本機實測記錄',
      heroEmptyDesc: '本頁僅展示這台裝置實際呼叫過的模型 · 可拖動上方日期條或切換時間預設',
      heroAlgoNote: '實測演算法 · 速度與首字延遲依口徑獨立計算 P50 或均值或 P90 · 缺失欄位僅排除該項指標不補零不互填',
      heroEstNote: '估算說明 · 固定輸出長度耗時依實測 TTFT + 長度 / 實測速率推演，僅用同時具備兩項實測值的樣本',
      estTag: '估算',
      measuredTag: '實測',
      readoutInspectHint: '滑過或拖動指標條可檢視對應刻度與數值',
      deepDiveTitle: '深入分析實驗室',
      deepDiveDesc: '多維剖析 14 個互動式速度視角 · 象限分布、首字尾延遲、長文衰減與思考檔位縮放',
      deepDiveExpand: '展開 14 視角深入分析',
      deepDiveCollapse: '收起深入分析',
      selectMetricAria: '選擇排序或指標',
      selectBaselineAria: '選擇對照基準',
      selectTargetAria: '選擇對比目標',
      selectHeroAria: '選擇聚焦主角',
      noMetricSample: '無有效樣本',
      stabBimodal: '雙峰',
      stabTight: '極穩',
      stabVolatile: '波動',
      stabSteady: '平穩',
      stabSparse: '稀疏',
      quadShowError: '顯示 P25–P75 十字誤差鬚',
      quadShowFamily: '連接同家族檔位軌跡 低→中→高',
      quadHint: '氣泡大小映射樣本量 · 越靠左上角體感越流暢 · 點擊氣泡切換 1.00× 基準',
      quadSweetSpot: '秒回飛馳甜區',
      quadWarmFast: '慢熱高速引擎',
      quadLight: '輕快回應',
      quadSlow: '等待且偏慢',
      quadAxisX: '首字延遲 TTFT s · 越靠左起手越快',
      quadAxisY: '輸出速度 tok/s · 越高越快',
      quadSideTitle: '綜合體感速覽',
      quadBaseTag: '基準',
      beeMetricTps: '輸出速度 tok/s',
      beeMetricTtft: '首字延遲 TTFT s',
      beeMetricTotal500: '500 字總耗時 s',
      beeHint: '箱體 P25–P75 · 豎線中位數 P50 · 鬚線 P10–P90 · 點擊列解剖詳情',
      beeP50: 'P50 中位數',
      beeMean: '均值 Mean',
      beeP10P90: 'P10 / P90',
      beeP99: 'P99 極值',
      beeSd: '標準差 SD',
      beeCount: '有效樣本量',
      beeBreakdownTitle: '真實口徑拆解',
      beeAvgGen: '中位生成耗時',
      beeAvgDur: '中位總耗時',
      beeAvgOut: '中位輸出量',
      beeThinkRatio: '思考占比',
      beeSourceMix: '樣本來源',
      ridgeMetricTps: '速率密度 tok/s',
      ridgeMetricTtft: '首字延遲密度 TTFT',
      ridgeMetricTotal500: '500 字總耗時密度',
      ridgeHint: '高斯核密度估計 KDE · 自動識別雙峰限速特徵',
      ridgePrompt: '橫向掃過山脊圖，右側即時同步各模型分位占比',
      ridgeCursorLabel: '目前準星',
      ridgeLeqPrefix: '小於等於此值',
      ridgeBimodalBadge: '雙峰限速特徵',
      crossPreset150: '短答 150 tok',
      crossPreset500: '常規 500 tok',
      crossPreset1500: '長程式 1500 tok',
      crossPreset2500: '超長 2500 tok',
      crossFoundPrefix: '已探測',
      crossFoundSuffix: '個兩兩反超拐點',
      crossHint: '左右拖動綠色游標或點擊圖面 · 懸浮綠環看反超字數',
      crossAxisX: '單次回答輸出長度 L tokens',
      crossAxisY: '總交卷耗時 TTFT + L / TPS s',
      crossRankTitle: 'tok 即時交卷榜',
      crossShorterBetter: '越短越快',
      crossFastest: '最快交卷',
      crossTipTitle: '反超拐點',
      crossTipOvertakes: '反超',
      crossTipTotal: '交匯總耗時',
      matrixRuleLabel: '勝負規則',
      matrixRuleTps: '純串流更快 tok/s',
      matrixRuleTtft: '首字更早出 TTFT',
      matrixRuleShort: '短答先交卷 200 tok',
      matrixRuleLong: '長程式先交卷 1500 tok',
      matrixHint: '列擊敗欄的經驗勝率 · 點擊任意非對角儲存格展開雙分布對決',
      matrixCorner: '列模型 vs 欄模型',
      matrixDuelTitle: 'VS 實測分布對決',
      matrixWinSuffix: '勝',
      circModeRel: '相對自身掉速率',
      circModeAbs: '絕對速度標尺',
      circPrompt: '懸浮任意時段方塊查看中位速率與樣本量',
      circLegendFull: '滿血',
      circLegendMid: '輕度波動',
      circLegendDrop: '高峰掉速',
      circColModel: '模型規格',
      circColPeakTrough: '黃金 / 低谷',
      circColDrop: '掉速',
      circNoHourSample: '該時段無實測樣本',
      circSlopeTitle: '同家族思考稅坡度 · 低 → 中 → 高檔位代價',
      circSingleTierHint: '目前對比池暫無包含多檔位的同家族模型 · 勾選同家族多檔位後自動展開思考稅坡度',
      tailModeEcdf: '累積分布 ECDF',
      tailModePct: '分位爬坡 P10→P99',
      tailMetricTtft: '首字 TTFT',
      tailMetricTps: '輸出速率 tok/s',
      tailMetricTotal500: '500 字總耗時',
      tailSlaLabel: 'SLA 達標線',
      tailAxisEcdfXSpeed: '輸出速率 tok/s · 越靠右且陡峭越穩 · 綠底為 SLA 達標區',
      tailAxisEcdfXTime: '耗時 s · 越靠左且陡峭越穩 · 綠底為 SLA 達標區',
      tailAxisEcdfY: '累積請求分位 ECDF',
      tailAxisPctX: '分位階梯 P10 → P99 慢尾翹起越平緩越穩',
      tailAxisPctYSpeed: '速率 tok/s',
      tailAxisPctYTime: '耗時 s',
      tailRankTitle: 'SLA 達標榜',
      tailRatioSpeed: 'P50 / P10 跌落',
      tailRatioTime: 'P99 / P50 暴擊',
      tailPassSuffix: '達標',
      ctxMetricTps: '速率衰減 tok/s',
      ctxMetricTtft: '首字延遲成長 TTFT',
      ctxMetricRel: '速度保持率 %',
      ctxShowDots: '疊加原始樣本散點',
      ctxHint: '依真實工作階段上下文體量分桶 · 缺失上下文字段不繪製虛構曲線',
      ctxAxisX: '上下文體量分桶 Context Tokens',
      ctxAxisYTps: '輸出速度 tok/s',
      ctxAxisYTtft: '首字延遲 TTFT s',
      ctxAxisYRel: '相對短上下文保持率 %',
      ctxRankTitle: '長上下文抗衰減榜',
      ctxRankSub: '長窗 vs 短窗',
      ctxKeepPrefix: '保持',
      ctxEmptyTitle: '無上下文體量分桶資料',
      ctxEmptyDesc: '目前所選模型的有效速度樣本均缺少輸入與快取 Token 欄位，已跳過分桶曲線以避免失真',
      parOnlyPareto: '僅顯示柏拉圖前沿最優解',
      parHint: '實線為柏拉圖前沿 · 虛線為被支配模型 · 越靠上表現越強',
      parSideTitle: '柏拉圖前沿清單',
      parFrontierTag: '前沿最優',
      parDominatedTag: '被支配',
      parBestPrefix: '最優',
      parAxisTps: '輸出速度',
      parAxisTtft: '首字快度',
      parAxisStab: '輸出穩定性',
      parAxisCtx: '長文抗衰減',
      parAxisT500: '500 字交卷',
      wfPreset200: '短答 200 tok',
      wfPreset500: '常規 500 tok',
      wfPreset1200: '長程式 1200 tok',
      wfSortTotal: '排序 · 總耗時最快',
      wfSortTtft: '排序 · 首字 TTFT 最快',
      wfSortTps: '排序 · 輸出速度最快',
      wfSortItl: '排序 · ITL 間隔最短',
      wfLegend: '斜紋 首字等待 TTFT · 實色 串流衝刺',
      wfStartRace: '同步發車競速',
      wfStopRace: '停止競速',
      wfReplayRace: '重新發車競速',
      wfClockPrefix: '實景計時',
      wfThinking: '首字等待',
      wfStreaming: '吐字',
      wfWaitLabel: '等',
      wfGenLabel: '吐',
      dumbModePair: '1v1 世代躍遷啞鈴',
      dumbModeField: '1vN 全池倍率發散',
      dumbBaseLabel: '錨點基準',
      dumbTargetLabel: '對比目標',
      dumbHint: '直出代際提速倍率 · 空心圓為基準錨點 · 實心圓為目標模型',
      dumbHigherBetter: '越高越好',
      dumbLowerBetter: '越低越好',
      dumbFasterSuffix: '更快',
      dumbSlowerSuffix: '更慢',
      dumbTie: '持平 1.00×',
      dumbFieldAnchor: '基準 0% 錨點',
      dumbFieldAxisHint: '← 慢於基準 · 基準線 · 快於基準 →',
      dumbKpiTps: '速率倍率',
      dumbKpiTtft: '首字回應提速',
      dumbKpiT500: '500 字交卷提速',
      dumbKpiCtx: '長文保持率變化',
      dumbMetricTps: '輸出吞吐',
      dumbMetricTtft: '首字延遲 TTFT',
      dumbMetricT150: '短答 150 tok',
      dumbMetricT500: '常規 500 tok',
      dumbMetricT1500: '長程式 1500 tok',
      dumbMetricP10: 'P10 慢尾速率底線',
      dumbFieldTps: '輸出速度',
      dumbFieldTtft: '首字回應',
      dumbFieldEff500: '500 字等效',
      dumbFieldT1500: '1500 字長碼',
      effortMetricTps: '輸出速率 tok/s',
      effortMetricTtft: '首字思考 TTFT',
      effortMetricT500: '500 字總耗時',
      effortMetricEff500: '500 字綜合效率',
      effortShowBand: '顯示 IQR 波動帶',
      effortHint: '橫看同家族低→中→高思考檔位縮放曲線 · 同檔多變體自動錯開',
      effortSideTitle: '各家族升檔縮放比',
      effortSideHint: '單檔模型自動呈現單點 · 選擇同家族多檔位後連成縮放曲線',
      effortSingleTier: '單檔樣本',
      rbScaleIndex: '基準 100 相對指數',
      rbScaleRaw: '原始等效速率 tok/s',
      rbShowCi: '95% 信賴區間誤差鬚 CI',
      rbFocusMode: '主角聚焦 · 其餘壓灰',
      rbHeroLabel: '聚焦主角',
      rbBaseLine: '100 基準線',
      rbAxisIndex: '相對基準指數 Base 100',
      rbAxisRaw: '實測等效吞吐 tok/s',
      rbSuiteTps: '純串流吞吐',
      rbSuiteEff150: '短答 150t',
      rbSuiteEff500: '常規 500t',
      rbSuiteEff1500: '長程式 1500t',
      rbSuiteCtx: '長上下文吞吐',
      rbSuiteP10: 'P10 穩態底線',
      scBestOnly: '僅保留各家族最強檔',
      scHint: '點擊表頭排序 · 點擊列首準星切換 Δ% 對照基準',
      scExportMd: '複製 Markdown 評測表',
      scColRank: '排名',
      scColModel: '模型規格與設定',
      scColComposite: '綜合速度指數',
      scColTps: '速率 tok/s',
      scColTtft: '首字 TTFT',
      scColItl: 'ITL ms/tok',
      scColT500: '500 字交卷',
      scColP90: 'TTFT P90',
      scColCtx: '長文保持',
      scColSamples: '樣本與穩態',
      scBaseMark: '基準',
      unitSec: 's',
      unitTps: 'tok/s',
      unitMs: 'ms',
      unitTok: 'tok',
      unitTimes: '次',
      noDataDash: '—'
    }),
    en: Object.freeze({
      navSummary: 'Context Summary',
      tabOverview: 'Usage Overview',
      tabCompare: 'Model Comparison',
      compareTitle: 'Model Comparison',
      compareSubtitle: '14-view ledger speed analytics · synced with date, source, and account filters',
      rateStream: 'Streaming tok/s',
      rateE2e: 'End-to-End tok/s',
      statP50: 'Median P50',
      statMean: 'Mean',
      statP90: 'Tail P90',
      statEfficiency: 'Efficiency',
      basisLabel: 'Metric Basis',
      basisTtft: 'TTFT ttftSec',
      basisGen: 'Gen Time streamingSec / durationSec',
      basisOutput: 'Output outputTokens',
      basisRateStream: 'Rate streamingTps',
      basisRateE2e: 'Rate tps end-to-end',
      basisSamples: 'Valid Speed Samples',
      basisCalls: 'Filtered Calls',
      basisMissing: 'Missing Speed Fields',
      basisTopLevel: 'Top-level',
      basisArchive: 'Archived',
      groupCore: 'Core Anatomy',
      groupInsight: 'Deep Insights',
      groupEngineering: 'Engineering Benchmarks',
      groupRelease: 'Release Comparisons',
      groupSelectAria: 'Analysis view group',
      viewSelectAria: 'Select analysis view',
      views: Object.freeze({
        quadrant: 'Feel Quadrant',
        beeswarm: 'Sample Distribution',
        ridgeline: 'Density Ridgeline',
        crossover: 'Length Crossover',
        matrix: 'Win-Rate Matrix',
        circadian: '24h Circadian',
        tail: 'Tail Latency ECDF',
        ctxscale: 'Context Scaling',
        parallel: 'Pareto Parallel',
        waterfall: 'ITL Waterfall Race',
        dumbbell: 'Generation Dumbbell',
        effort: 'Effort Scaling',
        releasebars: 'Benchmark Bars CI',
        scorecard: 'Scorecard'
      }),
      poolTitle: 'Comparison Pool',
      poolSelectedPrefix: 'Selected',
      poolSelectedSuffix: 'models',
      presetFeatured: 'Top 7',
      presetFamily: 'Same Family',
      presetHigh: 'High Tier PK',
      presetAll: 'Select All',
      presetClear: 'Clear',
      openLibrary: 'Model Library',
      poolEmptyHint: 'No models selected · add any number of models to compare',
      emptySelectedTitle: 'Comparison pool is empty · 0 models selected',
      emptySelectedDesc: 'Click Top 7, Select All, or Model Library below to compare any number of models',
      emptySelectedAction: 'Load Top 7',
      insufficientDataTitle: 'Insufficient data',
      insufficientDataDesc: 'No valid speed fields found under the current filters · try widening date, source, or account scope',
      insufficientFieldBadge: 'Insufficient data',
      libTitle: 'Full Model Library · Ledger Backed',
      libDesc: 'Check models to add them to the pool, or click target to set 1.00× baseline',
      libSearchPlaceholder: 'Search model name, tier, or variant',
      libDone: 'Done',
      libNoMatch: 'No matching models found',
      libSummaryFmt: 'Selected {sel} / Available {total} models',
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
      date30d: 'Last 30d',
      dateAll: 'All Time',
      dateCustom: 'Custom',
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
      heroTitle: 'Local Measured Summary',
      heroSubtitle: 'Models tested in range · fastest stream · earliest first token · valid sample counts',
      heroSortLabel: 'Sort By',
      heroSortSpeed: 'Fastest Output',
      heroSortTtft: 'Fastest TTFT',
      heroSortCount: 'Most Requests',
      heroSortEff: 'Efficiency',
      heroMetricSpeed: 'Fastest Output',
      heroMetricTtft: 'Earliest First Token',
      heroCallsShort: 'Calls',
      heroSpeedN: 'Speed',
      heroTtftN: 'TTFT',
      heroSamplesUnit: 'samples',
      heroSingleModelHint: 'Single model tier measured in this window · showing solo benchmark',
      heroEmptyTitle: 'No local measured records in this window',
      heroEmptyDesc: 'Only models actually invoked on this device appear here · drag the date bar or change preset',
      heroAlgoNote: 'Measured basis · speed and TTFT use P50, Mean, or P90 per metric · missing values are excluded per metric without zero-fill or cross-fill',
      heroEstNote: 'Estimate note · fixed-length durations project TTFT + L / Rate using only samples with both real TTFT and real rate',
      estTag: 'Est',
      measuredTag: 'Measured',
      readoutInspectHint: 'Hover or drag across bars to inspect scale and exact readings',
      deepDiveTitle: 'Deep Analysis Lab',
      deepDiveDesc: 'Explore 14 interactive speed views across quadrants, TTFT tail latency, context scaling and effort tiers',
      deepDiveExpand: 'Show 14-View Deep Analysis',
      deepDiveCollapse: 'Hide Deep Analysis',
      selectMetricAria: 'Select sort or metric',
      selectBaselineAria: 'Select baseline',
      selectTargetAria: 'Select comparison target',
      selectHeroAria: 'Select spotlight hero',
      noMetricSample: 'No valid samples',
      stabBimodal: 'Bimodal',
      stabTight: 'Tight',
      stabVolatile: 'Volatile',
      stabSteady: 'Steady',
      stabSparse: 'Sparse',
      quadShowError: 'Show P25–P75 error crosshairs',
      quadShowFamily: 'Connect family tier trajectory Low→Med→High',
      quadHint: 'Bubble size maps sample count · upper-left feels snappiest · click bubble to set 1.00× baseline',
      quadSweetSpot: 'Snappy Sweet Spot',
      quadWarmFast: 'Slow Start Fast Stream',
      quadLight: 'Quick Response',
      quadSlow: 'Slow Start & Stream',
      quadAxisX: 'First Token TTFT s · further left starts faster',
      quadAxisY: 'Output Speed tok/s · higher is faster',
      quadSideTitle: 'Feel Summary',
      quadBaseTag: 'Base',
      beeMetricTps: 'Output Speed tok/s',
      beeMetricTtft: 'TTFT s',
      beeMetricTotal500: '500 tok Total s',
      beeHint: 'Box P25–P75 · line Median P50 · whisker P10–P90 · click row for details',
      beeP50: 'Median P50',
      beeMean: 'Mean',
      beeP10P90: 'P10 / P90',
      beeP99: 'P99 Tail',
      beeSd: 'Std Dev SD',
      beeCount: 'Valid Samples',
      beeBreakdownTitle: 'Metric Breakdown',
      beeAvgGen: 'Median Gen Time',
      beeAvgDur: 'Median Duration',
      beeAvgOut: 'Median Output',
      beeThinkRatio: 'Thinking Share',
      beeSourceMix: 'Sample Source',
      ridgeMetricTps: 'Speed Density tok/s',
      ridgeMetricTtft: 'TTFT Density s',
      ridgeMetricTotal500: '500 tok Total Density',
      ridgeHint: 'Gaussian KDE · automatic bimodal throttling detection',
      ridgePrompt: 'Hover across ridges to inspect cumulative share per model',
      ridgeCursorLabel: 'Cursor',
      ridgeLeqPrefix: 'At or below',
      ridgeBimodalBadge: 'Bimodal Pattern',
      crossPreset150: 'Short 150 tok',
      crossPreset500: 'Medium 500 tok',
      crossPreset1500: 'Long 1500 tok',
      crossPreset2500: 'XL 2500 tok',
      crossFoundPrefix: 'Detected',
      crossFoundSuffix: 'pairwise crossovers',
      crossHint: 'Drag green cursor or click plot · hover green rings for exact crossover length',
      crossAxisX: 'Output Length L tokens',
      crossAxisY: 'Total Completion Time TTFT + L / TPS s',
      crossRankTitle: 'tok Finish Order',
      crossShorterBetter: 'Shorter is faster',
      crossFastest: 'Fastest',
      crossTipTitle: 'Crossover',
      crossTipOvertakes: 'overtakes',
      crossTipTotal: 'Intersection time',
      matrixRuleLabel: 'Win Rule',
      matrixRuleTps: 'Faster Stream tok/s',
      matrixRuleTtft: 'Earlier First Token TTFT',
      matrixRuleShort: 'Short Answer 200 tok',
      matrixRuleLong: 'Long Code 1500 tok',
      matrixHint: 'Empirical probability row beats column · click off-diagonal cell for duel card',
      matrixCorner: 'Row vs Column',
      matrixDuelTitle: 'VS Empirical Duel',
      matrixWinSuffix: 'win',
      circModeRel: 'Relative Drop Rate',
      circModeAbs: 'Absolute Speed Scale',
      circPrompt: 'Hover any hourly cell to inspect median speed and sample count',
      circLegendFull: 'Peak',
      circLegendMid: 'Mild Dip',
      circLegendDrop: 'Busy Dip',
      circColModel: 'Model Spec',
      circColPeakTrough: 'Peak / Low',
      circColDrop: 'Drop',
      circNoHourSample: 'No measured samples in this hour',
      circSlopeTitle: 'Family Thinking Tax · Low → Medium → High Tier Cost',
      circSingleTierHint: 'No multi-tier model family in current pool · select multiple tiers of one family to view slope',
      tailModeEcdf: 'Cumulative ECDF',
      tailModePct: 'Percentile Ramp P10→P99',
      tailMetricTtft: 'TTFT',
      tailMetricTps: 'Speed tok/s',
      tailMetricTotal500: '500 tok Total',
      tailSlaLabel: 'SLA Threshold',
      tailAxisEcdfXSpeed: 'Speed tok/s · further right and steeper is steadier · green zone meets SLA',
      tailAxisEcdfXTime: 'Latency s · further left and steeper is steadier · green zone meets SLA',
      tailAxisEcdfY: 'Cumulative Percentile ECDF',
      tailAxisPctX: 'Percentile Ladder P10 → P99 flatter tail is steadier',
      tailAxisPctYSpeed: 'Speed tok/s',
      tailAxisPctYTime: 'Latency s',
      tailRankTitle: 'SLA Compliance',
      tailRatioSpeed: 'P50 / P10 Drop',
      tailRatioTime: 'P99 / P50 Spike',
      tailPassSuffix: 'pass',
      ctxMetricTps: 'Speed Scaling tok/s',
      ctxMetricTtft: 'Prefill Latency TTFT',
      ctxMetricRel: 'Retention Rate %',
      ctxShowDots: 'Overlay raw samples',
      ctxHint: 'Bucketed by real context volume · missing context fields are never fabricated',
      ctxAxisX: 'Context Volume Bucket Context Tokens',
      ctxAxisYTps: 'Output Speed tok/s',
      ctxAxisYTtft: 'TTFT s',
      ctxAxisYRel: 'Retention vs Short Context %',
      ctxRankTitle: 'Long Context Retention',
      ctxRankSub: 'Long vs Short',
      ctxKeepPrefix: 'Keep',
      ctxEmptyTitle: 'No context bucket data',
      ctxEmptyDesc: 'Valid speed samples for selected models lack input and cache token fields · bucket curves skipped',
      parOnlyPareto: 'Pareto frontier only',
      parHint: 'Solid line Pareto frontier · dashed line dominated · higher is stronger',
      parSideTitle: 'Pareto Frontier',
      parFrontierTag: 'Frontier',
      parDominatedTag: 'Dominated',
      parBestPrefix: 'Best',
      parAxisTps: 'Output Speed',
      parAxisTtft: 'TTFT Quickness',
      parAxisStab: 'Stability',
      parAxisCtx: 'Context Retention',
      parAxisT500: '500 tok Finish',
      wfPreset200: 'Short 200 tok',
      wfPreset500: 'Medium 500 tok',
      wfPreset1200: 'Long 1200 tok',
      wfSortTotal: 'Sort · Fastest Total',
      wfSortTtft: 'Sort · Fastest TTFT',
      wfSortTps: 'Sort · Fastest Stream',
      wfSortItl: 'Sort · Shortest ITL',
      wfLegend: 'Striped TTFT Wait · Solid Streaming Sprint',
      wfStartRace: 'Start Sync Race',
      wfStopRace: 'Stop Race',
      wfReplayRace: 'Replay Race',
      wfClockPrefix: 'Live Clock',
      wfThinking: 'Waiting',
      wfStreaming: 'Emitting',
      wfWaitLabel: 'Wait',
      wfGenLabel: 'Gen',
      dumbModePair: '1v1 Generation Dumbbell',
      dumbModeField: '1vN Pool Divergence',
      dumbBaseLabel: 'Baseline Anchor',
      dumbTargetLabel: 'Challenger',
      dumbHint: 'Direct generation speedup · hollow circle baseline · solid circle target',
      dumbHigherBetter: 'Higher is better',
      dumbLowerBetter: 'Lower is better',
      dumbFasterSuffix: 'faster',
      dumbSlowerSuffix: 'slower',
      dumbTie: 'Tie 1.00×',
      dumbFieldAnchor: 'Baseline 0% Anchor',
      dumbFieldAxisHint: '← Slower than base · Baseline · Faster than base →',
      dumbKpiTps: 'Speed Multiplier',
      dumbKpiTtft: 'TTFT Speedup',
      dumbKpiT500: '500 tok Speedup',
      dumbKpiCtx: 'Context Retention Delta',
      dumbMetricTps: 'Output Throughput',
      dumbMetricTtft: 'First Token TTFT',
      dumbMetricT150: 'Short 150 tok',
      dumbMetricT500: 'Medium 500 tok',
      dumbMetricT1500: 'Long Code 1500 tok',
      dumbMetricP10: 'P10 Floor Speed',
      dumbFieldTps: 'Stream Speed',
      dumbFieldTtft: 'First Token',
      dumbFieldEff500: '500 tok Equiv',
      dumbFieldT1500: '1500 tok Finish',
      effortMetricTps: 'Speed tok/s',
      effortMetricTtft: 'TTFT s',
      effortMetricT500: '500 tok Total',
      effortMetricEff500: '500 tok Efficiency',
      effortShowBand: 'Show IQR band',
      effortHint: 'Compare Low→Medium→High effort scaling per family · same-tier variants offset cleanly',
      effortSideTitle: 'Family Effort Scaling',
      effortSideHint: 'Single-tier models show a single point · select multiple tiers to connect curve',
      effortSingleTier: 'Single tier',
      rbScaleIndex: 'Base 100 Index',
      rbScaleRaw: 'Raw Throughput tok/s',
      rbShowCi: '95% Confidence Interval CI',
      rbFocusMode: 'Spotlight hero · mute others',
      rbHeroLabel: 'Hero',
      rbBaseLine: '100 Baseline',
      rbAxisIndex: 'Relative Index Base 100',
      rbAxisRaw: 'Measured Throughput tok/s',
      rbSuiteTps: 'Stream Throughput',
      rbSuiteEff150: 'Short 150t',
      rbSuiteEff500: 'Medium 500t',
      rbSuiteEff1500: 'Long 1500t',
      rbSuiteCtx: 'Long Context',
      rbSuiteP10: 'P10 Floor',
      scBestOnly: 'Best tier per family only',
      scHint: 'Click column header to sort · click target to switch Δ% baseline',
      scExportMd: 'Copy Markdown Table',
      scColRank: 'Rank',
      scColModel: 'Model Spec',
      scColComposite: 'Composite Index',
      scColTps: 'Speed tok/s',
      scColTtft: 'TTFT',
      scColItl: 'ITL ms/tok',
      scColT500: '500 tok Finish',
      scColP90: 'TTFT P90',
      scColCtx: 'Ctx Keep',
      scColSamples: 'Samples & State',
      scBaseMark: 'Base',
      unitSec: 's',
      unitTps: 'tok/s',
      unitMs: 'ms',
      unitTok: 'tok',
      unitTimes: 'calls',
      noDataDash: '—'
    })
  });

  function resolveSpeedLang(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang || 'zh-CN');
    }
    const raw = String(lang || '').trim().toLowerCase();
    if (raw === 'en' || raw.startsWith('en-')) return 'en';
    if (raw === 'zh-tw' || raw === 'zh_tw' || raw === 'zh-hk' || raw === 'zh-hant') return 'zh-TW';
    return 'zh-CN';
  }

  function getSpeedCompareCopy(lang) {
    const norm = resolveSpeedLang(lang);
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(norm, SPEED_COMPARE_I18N, 'speedCompare');
    }
    return SPEED_COMPARE_I18N[norm] || SPEED_COMPARE_I18N['zh-CN'];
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
    // 黄金角扩展色相，跳过紫色区间 255-305 度
    let hue = Math.round((i * 137.508) % 360);
    if (hue >= 255 && hue <= 305) hue = (hue + 56) % 360;
    return `hsl(${hue}, 74%, 52%)`;
  }

  function mulberry32(seed) {
    let s = Number(seed) >>> 0;
    return function () {
      let t = (s += 0x6D2B79F5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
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

  /**
   * 按用户本地时区计算预设或自定义时间起止日期：
   * - today：今天单日
   * - 7d：近 7 天（含今天）
   * - lastWeek：上一个完整自然周（周一至周日）
   * - 14d：近 14 天（含今天）
   * - 30d：近 30 天（含今天，向后兼容）
   * - all：从本机最早有效记录起至今天
   * - custom：自定义起止日期
   */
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
      const dowMon0 = (todayDt.getDay() + 6) % 7; // 周一=0 .. 周日=6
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
    let dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(rec?.date || '')) ? String(rec.date) : '';
    if (!dateStr && ts) dateStr = formatLocalYmd(new Date(ts));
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

  /**
   * 严格校验记录是否属于当前本机真实采集（本机桌面或本机 CLI），
   * 排除演示数据、远端设备、同步/导入数据以及无法核实来源的记录。
   */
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

    // 缺失 source 字段的旧记录：仅在具备本机采集实证字段时归入本机桌面，否则拒绝混入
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
    if (/(?:^|[\s\-_/(（:·])(?:xhigh|x-high|x_high|extra[\s_-]?high|max|超高|超高档|极高)(?:$|[\s\-_/)）:·])/.test(s) || /(?:超高|极高)/.test(s)) {
      return 'xhigh';
    }
    if (/(?:^|[\s\-_/(（:·])(?:high|高|高档)(?:$|[\s\-_/)）:·])/.test(s)) {
      return 'high';
    }
    if (/(?:^|[\s\-_/(（:·])(?:medium|med|mid|中|中档)(?:$|[\s\-_/)）:·])/.test(s)) {
      return 'medium';
    }
    if (/(?:^|[\s\-_/(（:·])(?:low|minimal|min|低|低档)(?:$|[\s\-_/)）:·])/.test(s)) {
      return 'low';
    }
    if (/(?:^|[\s\-_/(（:·])(?:default|standard|normal|默认|默认档|标准)(?:$|[\s\-_/)）:·])/.test(s)) {
      return 'default';
    }
    return null;
  }

  /**
   * 规范化思考档位标识：
   * - 优先识别结构化 effort 字段，其次识别模型名称/别名/括号中的档位与中文「超高」；
   * - 只有明确标明默认档时返回 default；无法判定时返回 unknown（显示「档位未知」）。
   */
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
    // 幂等保护：若传入的已经是规范化后的记录（无原始 model/modelLabel/modelKey 但有 family/familySlug/tierKey），直接沿用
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
      // 先移除括号内的纯档位词，保留非档位括号变体（已在 variant 中单独记录，主名中去掉括号本身）
      out = out.replace(/[（(]\s*([^()（）]+?)\s*[）)]/g, (_, inner) => (matchEffortFromString(inner) ? ' ' : ' '));
      out = out
        .replace(/(?:^|[\s\-_/])tiered(?:[\s\-_/]+(?:xhigh|x-high|x_high|extra[\s_-]?high|high|medium|med|mid|low|minimal|default))?(?=$|[\s\-_/])/gi, ' ')
        .replace(/(?:^|[\s\-_/])(?:xhigh|x-high|x_high|extra[\s_-]?high|high|medium|med|mid|low|minimal|default)(?=$|[\s\-_/])/gi, ' ')
        .replace(/(?:^|[\s\-_/])(?:超高档|超高|极高|高档|中档|低档|默认档|默认)(?=$|[\s\-_/])/g, ' ')
        .replace(/(?:[\s\-_/])(?:高|中|低)$/g, '')
        .replace(/[-_/\s]+$/g, '')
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

    // 统一版本小数点（例如 claude-opus-5-5 -> claude-opus-5.5），保留真实变体词避免误合并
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

  /**
   * 标准化单条账本记录：
   * - 同时兼容顶层速度字段与历史归档 speedArchive.* 字段；
   * - 保留合法实测 0 值，缺失按指标置 null（不将 ttftSec 缺失当 0 或用 durationSec 捏造）；
   * - 整体速度 tps 与纯流式速度 streamingTps 严格分离，不互相回填；
   * - 瞬时批吐离群（streamingSec < 0.25s 且 streamingTps > 500）仅从纯流式速度排除，不拿 tps 替代。
   */
  function normalizeSpeedCallRecord(rec, opts = {}) {
    if (!rec || typeof rec !== 'object') return null;
    if (rec.isLocal === true && rec.familySlug && rec.tierKey && rec.speedFieldSource !== undefined) {
      return { ...rec };
    }
    const localCheck = classifyLocalRecord(rec, opts);
    const arch = rec.speedArchive && typeof rec.speedArchive === 'object' ? rec.speedArchive : null;

    const topTtft = toFiniteNonNeg(rec.ttftSec ?? (rec.ttftMs != null ? Number(rec.ttftMs) / 1000 : null));
    const topStream = toFiniteNonNeg(rec.streamingSec);
    const topDur = toFinitePos(rec.durationSec ?? (rec.durationMs != null ? Number(rec.durationMs) / 1000 : null));
    const topTps = toFinitePos(rec.tps ?? rec.tokensPerSec);
    const topStreamTps = toFinitePos(rec.streamingTps);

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

    const inputTokens = Math.max(0, Number(rec.inputTokens ?? rec.input ?? 0) || 0);
    const cacheReadTokens = Math.max(0, Number(rec.cacheReadTokens ?? rec.cacheTokens ?? rec.cache ?? 0) || 0);
    const outputTokens = Math.max(0, Number(rec.outputTokens ?? rec.output ?? 0) || 0);
    const thinkingTokens = Math.max(0, Number(rec.thinkingTokens ?? 0) || 0);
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

    // 瞬时批吐缓存离群排除：streamingSec < 0.25s 且 streamingTps > 500 时从纯流式指标中排除，不以端到端速率回填
    let isBurstStream = false;
    let streamingTps = rawStreamingTps;
    if (streamingTps !== null && streamingSec !== null && streamingSec < 0.25 && streamingTps > 500) {
      isBurstStream = true;
      streamingTps = null;
    }

    const explicitCtx = toFinitePos(rec.contextTokens);
    const derivedCtx = (inputTokens + cacheReadTokens) > 0 ? (inputTokens + cacheReadTokens) : null;
    const contextTokens = explicitCtx !== null ? explicitCtx : derivedCtx;
    const ctxK = contextTokens !== null ? Number((contextTokens / 1000).toFixed(2)) : null;

    // 排除非终态/估算/0输出占位及异常端到端超速(>1500 tok/s)记录的测速值，防止 429 额度耗尽占位 ttftSec=0 污染中位数（仍保留计入 totalCalls）
    const isInvalidSpeedStatus = (rec.status && String(rec.status).toLowerCase() !== 'final')
      || rec.isEstimated === true
      || rec.isSynthetic === true;
    const isZeroOutputPlaceholder = outputTokens <= 0
      && durationSec === null
      && topTps === null && archTps === null
      && topStreamTps === null && archStreamTps === null;
    const isUnreasonableE2e = (tps !== null && tps > 1500)
      || (outputTokens > 0 && durationSec !== null && durationSec > 0 && (outputTokens / durationSec) > 1500);
    const speedDisqualified = isInvalidSpeedStatus || isZeroOutputPlaceholder || isUnreasonableE2e;
    const effTtftSec = speedDisqualified ? null : ttftSec;
    const effTps = speedDisqualified ? null : tps;
    const effStreamingTps = speedDisqualified ? null : streamingTps;
    if (speedDisqualified) isBurstStream = false;

    // 只要至少具备一项真实测量指标（纯流式速率、端到端速率或首字延迟），即视为有效实测记录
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
      outputTokens,
      thinkingTokens,
      responseTokens,
      contextTokens,
      ctxK,
      ttftSec: effTtftSec,
      hasExplicitTtft: effTtftSec !== null,
      streamingSec,
      durationSec,
      tps: effTps,
      streamingTps: effStreamingTps,
      rawStreamingTps,
      isBurstStream,
      speedFieldSource,
      hasSpeedData
    };
  }

  function mergeNormalizedRecords(prev, norm) {
    const pickNonNull = (a, b) => (a !== null && a !== undefined ? a : b);
    const ttftSec = prev.hasExplicitTtft ? prev.ttftSec : (norm.hasExplicitTtft ? norm.ttftSec : null);
    const streamingSec = pickNonNull(prev.streamingSec, norm.streamingSec);
    const durationSec = pickNonNull(prev.durationSec, norm.durationSec);
    const tps = pickNonNull(prev.tps, norm.tps);
    const isBurstStream = prev.isBurstStream || norm.isBurstStream;
    const rawStreamingTps = pickNonNull(prev.rawStreamingTps, norm.rawStreamingTps);
    const streamingTps = isBurstStream ? null : pickNonNull(prev.streamingTps, norm.streamingTps);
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
      contextTokens: pickNonNull(prev.contextTokens, norm.contextTokens),
      ctxK: pickNonNull(prev.ctxK, norm.ctxK),
      thinkingTokens: Math.max(prev.thinkingTokens, norm.thinkingTokens),
      responseTokens: Math.max(prev.responseTokens, norm.responseTokens),
      outputTokens: Math.max(prev.outputTokens, norm.outputTokens),
      inputTokens: Math.max(prev.inputTokens, norm.inputTokens),
      cacheReadTokens: Math.max(prev.cacheReadTokens, norm.cacheReadTokens),
      hasSpeedData: Boolean((streamingTps !== null && streamingTps > 0) || (tps !== null && tps > 0) || (ttftSec !== null && ttftSec >= 0))
    };
  }

  /**
   * 合并多来源本机账本记录：
   * - 排除非本机（演示、远端、同步/导入及无法核实来源）记录；
   * - 按 callId / responseId / source:cascadeId#stepIndex / 内容指纹 跨来源四级去重并融合最完整字段；
   * - 返回标准本机记录数组，并附带 _collectStats 审计统计。
   */
  function collectSpeedLedgerRecords(sources = {}, opts = {}) {
    const lists = [];
    if (Array.isArray(sources)) {
      lists.push(sources);
    } else if (sources && typeof sources === 'object') {
      if (Array.isArray(sources.samples)) lists.push(sources.samples);
      if (Array.isArray(sources.rawSpeedCalls)) lists.push(sources.rawSpeedCalls);
      if (Array.isArray(sources.speedRecords)) lists.push(sources.speedRecords);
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
      // 1) callId / responseId 精确与交叉匹配（兼容实时记录把 responseId 写入 callId 的情况）
      if (rec.rawCallId && byCallId.has(rec.rawCallId)) return byCallId.get(rec.rawCallId);
      if (rec.rawCallId && byRespId.has(rec.rawCallId)) return byRespId.get(rec.rawCallId);
      if (rec.responseId && byRespId.has(rec.responseId)) return byRespId.get(rec.responseId);
      if (rec.responseId && byCallId.has(rec.responseId)) return byCallId.get(rec.responseId);

      // 2) source:cascadeId#stepIndex 匹配：仅当至少一方是合成/无真实 API callId 时才合并，不误合并两条不同真实 API callId 的独立请求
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

      // 3) 内容指纹兜底：同样仅当至少一方缺少真实 API callId 时触发，避免不同真实调用在 2s 窗内同字数被误吞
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

  /**
   * 按日期、来源与账号筛选本机账本记录并聚合成模型分档池。
   */
  function filterAndBuildModelPool(records, filters = {}, opts = {}) {
    const rawList = Array.isArray(records) ? records : [];
    const collectStats = rawList._collectStats || null;
    // 防御性再次确认仅处理本机记录
    const allRecords = [];
    let inlineExcluded = 0;
    for (const r of rawList) {
      if (!r) continue;
      if (r.isLocal === false) {
        inlineExcluded += 1;
        continue;
      }
      allRecords.push(r);
    }

    const dateRange = String(filters.dateRange || 'all');
    const sourceFilter = String(filters.source || 'all').trim().toLowerCase();
    const accountScope = String(filters.accountScope || 'all').trim().toLowerCase() || 'all';
    const todayStr = parseLocalYmd(filters.todayStr)
      ? String(filters.todayStr)
      : formatLocalYmd(new Date());

    // 计算本机最早记录日期（受来源与账号范围约束前后的全局最早记录，确保「使用至今」与滑条域完整）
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

    for (const b of speedAggBuckets) {
      if (!b || !(b.count > 0)) continue;
      if (cutoffStr && (!b.date || b.date < cutoffStr)) continue;
      if (untilStr && (!b.date || b.date > untilStr)) continue;
      if (sourceFilter !== 'all' && b.source !== sourceFilter) continue;
      if (accountScope !== 'all' && b.accountScopeKey !== accountScope) continue;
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
      const avgDur = b.durationCount > 0 ? b.durationSecSum / b.durationCount : null;
      const avgTtft = b.ttftCount > 0 ? b.ttftSecSum / b.ttftCount : null;
      const avgStream = b.streamingCount > 0 ? b.streamingSecSum / b.streamingCount : null;
      const avgTps = b.tpsCount > 0 ? b.tpsSum / b.tpsCount : null;
      const avgStps = b.streamingTpsCount > 0 ? b.streamingTpsSum / b.streamingTpsCount : null;
      const avgOut = b.count > 0 ? Math.round(b.outputTokens / b.count) : 0;
      const avgIn = b.count > 0 ? Math.round(b.inputTokens / b.count) : 0;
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
        outputTokens: avgOut,
        thinkingTokens: b.count > 0 ? Math.round(b.thinkingTokens / b.count) : 0,
        responseTokens: b.count > 0 ? Math.round(b.responseTokens / b.count) : 0,
        ctxK: null,
        hasSpeedData: true,
        speedFieldSource: 'speed-archive',
        isAggregatedBucket: true,
        bucketWeight: b.count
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

    // 分配稳定颜色（按全量已知模型顺序固定颜色，切换日期范围时颜色不乱跳）
    const knownOrdered = Array.from(allKnownMap.values())
      .sort((a, b) => (b.totalAllTimeSamples - a.totalAllTimeSamples) || (b.totalAllTimeCalls - a.totalAllTimeCalls) || a.id.localeCompare(b.id));
    const colorById = new Map();
    knownOrdered.forEach((km, idx) => {
      km.color = getModelColor(idx);
      colorById.set(km.id, km.color);
    });

    const models = Array.from(byModel.values())
      .filter((m) => m.samples.length > 0)
      .sort((a, b) => (b.samples.length - a.samples.length) || a.id.localeCompare(b.id))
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

    return {
      models,
      insufficientModels,
      allKnownModels: knownOrdered,
      meta: {
        totalInputRecords: collectStats?.totalRawInput ?? allRecords.length,
        localRecordsTotal: allRecords.length + missingBuckets.reduce((s, b) => s + (b?.count || 0), 0),
        filteredRecords: filtered.length + missingBucketFilteredCount,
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

  /**
   * 按模型版本分组构建选择器结构：每组只写一次模型名，组内按 TIER_ORDER 排列档位与当前范围请求数。
   */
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
      const filteredSamples = act ? act.samples.length : 0;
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

  /* ==========================================================================
     数学与统计计算引擎（稀疏样本安全保护：n=1/n=2 不产生 NaN / Infinity）
     ========================================================================== */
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

  function pickRate(sample, rateMode) {
    if (!sample) return null;
    if (rateMode === 'e2e') {
      return toFinitePos(sample.tps);
    }
    return toFinitePos(sample.streamingTps);
  }

  function pickTtft(sample) {
    if (!sample || sample.ttftSec === null || sample.ttftSec === undefined) return null;
    const v = Number(sample.ttftSec);
    return Number.isFinite(v) && v >= 0 ? v : null;
  }

  function sampleMetricValue(sample, kind, rateMode) {
    const tps = pickRate(sample, rateMode);
    const ttft = pickTtft(sample);
    if (kind === 'ttft') return ttft;
    if (kind === 'total500') {
      if (ttft === null || tps === null || !(tps > 0)) return null;
      return ttft + 500 / tps;
    }
    return tps;
  }

  function pickStat(statObj, mode, fallbackEff) {
    if (!statObj) return 0;
    if (mode === 'efficiency' && fallbackEff && fallbackEff.n > 0) return fallbackEff.p50;
    if (!(statObj.n > 0)) return 0;
    if (mode === 'mean') return statObj.mean;
    if (mode === 'p90') return statObj.p90;
    return statObj.p50;
  }

  function computeKDE(values, minX, maxX, steps = 56) {
    const clean = (Array.isArray(values) ? values : []).filter((v) => Number.isFinite(v));
    const safeMin = Number.isFinite(minX) ? minX : 0;
    const safeMax = Number.isFinite(maxX) && maxX > safeMin ? maxX : safeMin + 1;
    const count = Math.max(2, Number(steps) || 56);
    if (!clean.length) {
      const xs = Array.from({ length: count }, (_, i) => safeMin + (i / (count - 1)) * (safeMax - safeMin));
      return { xs, ys: xs.map(() => 0), maxY: 1 };
    }
    const n = clean.length;
    const mean = clean.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1
      ? Math.sqrt(clean.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1))
      : 0;
    const span = Math.max(1e-3, safeMax - safeMin);
    const bw = Math.max(span * 0.045, sd > 0 ? 0.9 * sd * Math.pow(n, -0.2) : span * 0.08);
    const xs = [];
    const ys = [];
    let maxY = 1e-9;

    for (let i = 0; i < count; i++) {
      const x = safeMin + (i / (count - 1)) * span;
      let sum = 0;
      for (let j = 0; j < n; j++) {
        const z = (x - clean[j]) / bw;
        sum += Math.exp(-0.5 * z * z);
      }
      const y = sum / (n * bw * Math.sqrt(2 * Math.PI));
      xs.push(x);
      ys.push(y);
      if (y > maxY) maxY = y;
    }
    return { xs, ys, maxY: Math.max(1e-9, maxY) };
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
    const tpsVals = active.map((s) => pickRate(s, rateMode)).filter((v) => v !== null && Number.isFinite(v) && v > 0);
    const ttftVals = active.map((s) => pickTtft(s)).filter((v) => v !== null && Number.isFinite(v) && v >= 0);
    const genVals = active.map((s) => (s.streamingSec !== null && s.streamingSec !== undefined ? Number(s.streamingSec) : null)).filter((v) => v !== null && Number.isFinite(v) && v >= 0);
    const durVals = active.map((s) => toFinitePos(s.durationSec)).filter((v) => v !== null);
    const outVals = active.map((s) => toFinitePos(s.outputTokens)).filter((v) => v !== null);

    // 固定输出长度耗时推演（估算）：仅使用同时具备实测 TTFT 与实测速率的样本
    const pairedSamples = active.filter((s) => {
      const r = pickRate(s, rateMode);
      const tf = pickTtft(s);
      return r !== null && r > 0 && tf !== null && tf >= 0;
    });
    const t150Vals = pairedSamples.map((s) => pickTtft(s) + 150 / pickRate(s, rateMode));
    const t500Vals = pairedSamples.map((s) => pickTtft(s) + 500 / pickRate(s, rateMode));
    const t1500Vals = pairedSamples.map((s) => pickTtft(s) + 1500 / pickRate(s, rateMode));

    const tps = safeStatObj(tpsVals);
    const ttft = safeStatObj(ttftVals);
    const genSec = safeStatObj(genVals);
    const durationSec = safeStatObj(durVals);
    const outputTokens = safeStatObj(outVals);
    const total150 = safeStatObj(t150Vals);
    const total500 = safeStatObj(t500Vals);
    const total1500 = safeStatObj(t1500Vals);
    const eff150 = safeStatObj(t150Vals.map((t) => 150 / Math.max(0.05, t)));
    const eff500 = safeStatObj(t500Vals.map((t) => 500 / Math.max(0.05, t)));
    const eff1500 = safeStatObj(t1500Vals.map((t) => 1500 / Math.max(0.05, t)));

    const totalOutSum = active.reduce((a, s) => a + (Number(s.outputTokens) || 0), 0);
    const totalThinkSum = active.reduce((a, s) => a + (Number(s.thinkingTokens) || 0), 0);
    const thinkRatioPct = totalOutSum > 0 ? Math.round((totalThinkSum / totalOutSum) * 100) : 0;

    // 真实上下文分桶：仅统计 ctxK !== null 的样本，且速度与首字各自按非缺失统计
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
      pairedN: pairedSamples.length,
      speedN: tps.n,
      ttftN: ttft.n,
      totalCalls: Number(model?.totalCalls || active.length),
      itlMs,
      ctxBuckets,
      hasCtxData: populatedBuckets.length > 0,
      ctxRetentionPct,
      compositeScore,
      stabScore,
      isBimodal: tps.n >= 6 && peaks >= 2,
      stability,
      displayN: active.length
    };
  }

  function calcWinProb(mA, mB, rateMode, rule) {
    const sA = Array.isArray(mA?.samples) ? mA.samples : [];
    const sB = Array.isArray(mB?.samples) ? mB.samples : [];
    if (!sA.length || !sB.length) return 0.5;
    const val = (s) => {
      const r = pickRate(s, rateMode);
      const ttft = pickTtft(s);
      if (rule === 'tps') return r;
      if (rule === 'ttft') return ttft;
      if (r === null || ttft === null) return null;
      if (rule === 'short200') return ttft + 200 / r;
      return ttft + 1500 / r;
    };
    const higher = rule === 'tps';
    const aArr = sA.map(val).filter((v) => v !== null && Number.isFinite(v));
    const bArr = sB.map(val).filter((v) => v !== null && Number.isFinite(v));
    if (!aArr.length || !bArr.length) return 0.5;
    let wins = 0;
    let total = 0;
    const stepA = Math.max(1, Math.floor(aArr.length / 32));
    const stepB = Math.max(1, Math.floor(bArr.length / 32));
    for (let i = 0; i < aArr.length; i += stepA) {
      for (let j = 0; j < bArr.length; j += stepB) {
        total += 1;
        if (higher ? (aArr[i] > bArr[j]) : (aArr[i] < bArr[j])) wins += 1;
        else if (Math.abs(aArr[i] - bArr[j]) < 1e-9) wins += 0.5;
      }
    }
    return total ? wins / total : 0.5;
  }

  function solveCrossovers(rows, minL = 50, maxL = 3000) {
    const crosses = [];
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        const a = rows[i];
        const b = rows[j];
        if (!(a.tps > 0) || !(b.tps > 0)) continue;
        const denom = (1 / a.tps) - (1 / b.tps);
        if (Math.abs(denom) < 1e-6) continue;
        const L = (b.ttft - a.ttft) / denom;
        if (L > minL + 20 && L < maxL - 20) {
          const tAbs = a.ttft + L / a.tps;
          const fasterAfter = a.tps > b.tps ? a : b;
          const slowerAfter = a.tps > b.tps ? b : a;
          crosses.push({ L: Math.round(L), tAbs, fasterAfter, slowerAfter });
        }
      }
    }
    return crosses;
  }

  function computeParetoFlags(rows) {
    return rows.map((a) => {
      const dominated = rows.some((b) => {
        if (b.m.id === a.m.id) return false;
        const geAll = b.raw.tps >= a.raw.tps
          && b.raw.ttft <= a.raw.ttft
          && b.raw.stab >= a.raw.stab
          && b.raw.ctx >= a.raw.ctx;
        const gtOne = b.raw.tps > a.raw.tps
          || b.raw.ttft < a.raw.ttft
          || b.raw.stab > a.raw.stab
          || b.raw.ctx > a.raw.ctx;
        return geAll && gtOne;
      });
      return { ...a, isPareto: !dominated };
    });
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
      --spd-canvas: #0A0A0A;
      --spd-surface: #121212;
      --spd-card: #171717;
      --spd-inset: #1E1E20;
      --spd-plot: #0E0E0F;
      --spd-border: #262626;
      --spd-border-hover: #3A3A3D;
      --spd-border-strong: #525257;
      --spd-text: #F4F4F5;
      --spd-text-sec: #9A9AA0;
      --spd-text-muted: #707078;
      --spd-tab-bg: #2A2A2E;
      --spd-tab-border: rgba(255, 255, 255, 0.14);
      --spd-tab-text: #FAFAFA;
      --spd-tab-shadow: 0 1px 2px rgba(0, 0, 0, 0.45);
      --spd-grid: #202022;
      --spd-float-shadow: 0 14px 36px rgba(0, 0, 0, 0.72);
      --spd-row-hover: rgba(255, 255, 255, 0.035);
      --spd-stripe-a: rgba(255, 255, 255, 0.14);
      --spd-stripe-b: rgba(255, 255, 255, 0.04);
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 9px;
      container-type: inline-size;
      container-name: ag-spd-root;
      color: var(--spd-text);
      font-size: 11.5px;
      line-height: 1.42;
      box-sizing: border-box;
    }
    .ag-spd-root.is-dragging {
      user-select: none !important;
      -webkit-user-select: none !important;
      touch-action: none !important;
    }
    .ag-spd-root.is-dragging .ag-spd-bar-fill,
    .ag-spd-root.is-dragging .ag-spd-date-fill,
    .ag-spd-root.is-dragging .ag-spd-date-thumb,
    .ag-spd-root.is-dragging .ag-spd-wf-ttft,
    .ag-spd-root.is-dragging .ag-spd-wf-gen {
      transition: none !important;
    }
    .ag-spd-root *, .ag-spd-root *::before, .ag-spd-root *::after { box-sizing: border-box; }
    /* 全页交互控件统一清理鼠标默认焦点框与多余高亮外框，保留贴边 :focus-visible 键盘无障碍聚焦 */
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
      --spd-canvas: #F2F2F3;
      --spd-surface: #F8F8F9;
      --spd-card: #FFFFFF;
      --spd-inset: #F1F1F4;
      --spd-plot: #FAFAFB;
      --spd-border: #E4E4E7;
      --spd-border-hover: #D0D0D6;
      --spd-border-strong: #A1A1AA;
      --spd-text: #111111;
      --spd-text-sec: #5E5E66;
      --spd-text-muted: #767680;
      --spd-tab-bg: #FFFFFF;
      --spd-tab-border: #DCDCE0;
      --spd-tab-text: #111111;
      --spd-tab-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
      --spd-grid: #EAEAEF;
      --spd-float-shadow: 0 14px 36px rgba(0, 0, 0, 0.14);
      --spd-row-hover: rgba(0, 0, 0, 0.025);
      --spd-stripe-a: rgba(0, 0, 0, 0.13);
      --spd-stripe-b: rgba(0, 0, 0, 0.04);
    }
    .ag-spd-mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }
    .ag-spd-panel {
      background: var(--spd-surface);
      border: 1px solid var(--spd-border);
      border-radius: 10px;
    }
    .ag-spd-card {
      background: var(--spd-card);
      border: 1px solid var(--spd-border);
      border-radius: 9px;
    }
    .ag-spd-inset {
      background: var(--spd-inset);
      border: 1px solid var(--spd-border);
      border-radius: 7px;
    }
    .ag-spd-topbar {
      padding: 10px 14px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 12px;
    }
    .ag-spd-basis-bar {
      padding: 7px 14px;
      border-top: 1px solid var(--spd-border);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 12px;
      font-size: 11px;
      color: var(--spd-text-sec);
    }
    .ag-spd-basis-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--spd-inset);
      border: 1px solid var(--spd-border);
      color: var(--spd-text-sec);
      font-size: 10.5px;
      white-space: nowrap;
    }
    .ag-spd-basis-pill strong { color: var(--spd-text); font-weight: 600; }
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
      border-radius: 7px;
      flex-wrap: nowrap;
    }
    .ag-spd-seg-indicator {
      position: absolute;
      top: 0;
      left: 0;
      width: 0;
      height: 0;
      box-sizing: border-box;
      border-radius: 5px;
      background: var(--spd-tab-bg);
      border: 1px solid var(--spd-tab-border);
      box-shadow: var(--spd-tab-shadow);
      pointer-events: none;
      z-index: 0;
      opacity: 0;
      will-change: transform, width, height, opacity;
      transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), width 200ms cubic-bezier(0.22, 1, 0.36, 1), height 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;
    }
    .ag-spd-seg-btn {
      position: relative;
      z-index: 1;
      box-sizing: border-box;
      border: 1px solid transparent;
      background: transparent;
      color: var(--spd-text-sec);
      padding: 4px 9px;
      border-radius: 5px;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      font-family: inherit;
      transition: color 160ms ease, opacity 160ms ease;
    }
    .ag-spd-seg-btn:hover { color: var(--spd-text); }
    .ag-spd-seg-btn.is-active {
      background: var(--spd-tab-bg);
      border-color: var(--spd-tab-border);
      color: var(--spd-tab-text);
      box-shadow: var(--spd-tab-shadow);
      font-weight: 600;
    }
    .ag-spd-seg.has-indicator .ag-spd-seg-btn.is-active {
      background: transparent;
      border-color: transparent;
      box-shadow: none;
    }
    .ag-spd-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 10px;
      border-radius: 7px;
      border: 1px solid var(--spd-border);
      background: var(--spd-inset);
      color: var(--spd-text);
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      font-family: inherit;
    }
    .ag-spd-btn:hover { border-color: var(--spd-border-hover); }
    .ag-spd-btn-accent {
      background: #10B981;
      color: #0A0A0A;
      border-color: transparent;
      font-weight: 600;
    }
    .ag-spd-input {
      padding: 5px 9px;
      border-radius: 7px;
      border: 1px solid var(--spd-border);
      background: var(--spd-inset);
      color: var(--spd-text);
      font-size: 11.5px;
      outline: none;
      font-family: inherit;
    }
    .ag-spd-input:focus,
    .ag-spd-input:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--spd-border);
    }
    /* 分组导航：宽屏双层胶囊，窄屏紧凑下拉 */
    .ag-spd-nav-wide {
      padding: 8px 12px 10px;
      border-top: 1px solid var(--spd-border);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .ag-spd-group-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .ag-spd-group-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 11px;
      border-radius: 999px;
      border: 1px solid var(--spd-border);
      background: var(--spd-inset);
      color: var(--spd-text-sec);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      font-family: inherit;
    }
    .ag-spd-group-pill:hover { color: var(--spd-text); border-color: var(--spd-border-hover); }
    .ag-spd-group-pill.is-active {
      background: rgba(16, 185, 129, 0.14);
      border-color: rgba(16, 185, 129, 0.55);
      color: #10B981;
    }
    .ag-spd-subview-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 5px;
    }
    .ag-spd-view-tab {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 10px;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--spd-text-sec);
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      font-family: inherit;
    }
    .ag-spd-view-tab:hover { color: var(--spd-text); background: var(--spd-row-hover); }
    .ag-spd-view-tab.is-active {
      background: var(--spd-tab-bg);
      border-color: var(--spd-tab-border);
      color: var(--spd-tab-text);
      box-shadow: var(--spd-tab-shadow);
      font-weight: 600;
    }
    .ag-spd-nav-compact {
      padding: 8px 12px;
      border-top: 1px solid var(--spd-border);
      display: none;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr);
      gap: 8px;
      align-items: center;
    }
    .ag-spd-root[data-layout="compact"] .ag-spd-nav-wide { display: none; }
    .ag-spd-root[data-layout="compact"] .ag-spd-nav-compact { display: grid; }
    .ag-spd-dock {
      padding: 10px 14px;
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
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      max-height: 92px;
      overflow-y: auto;
      padding-right: 4px;
    }
    .ag-spd-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 8px;
      border-radius: 999px;
      background: var(--spd-inset);
      border: 1px solid var(--spd-border);
      font-size: 11px;
      color: var(--spd-text);
      flex-shrink: 0;
      white-space: nowrap;
    }
    .ag-spd-chip.is-base {
      border-color: var(--spd-border-hover);
      background: rgba(16, 185, 129, 0.09);
      box-shadow: inset 2px 0 0 #10B981;
    }
    .ag-spd-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
      display: inline-block;
    }
    .ag-spd-chip-x {
      border: none;
      background: transparent;
      color: var(--spd-text-muted);
      cursor: pointer;
      font-size: 11px;
      padding: 0 2px;
      line-height: 1;
    }
    .ag-spd-chip-x:hover { color: var(--spd-text); }
    .ag-spd-workspace {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .ag-spd-view-card {
      padding: 12px 14px 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .ag-spd-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .ag-spd-toolbar-left, .ag-spd-toolbar-right {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .ag-spd-check {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11.5px;
      color: var(--spd-text-sec);
      cursor: pointer;
      user-select: none;
    }
    .ag-spd-check input { accent-color: #10B981; cursor: pointer; }
    .ag-spd-split {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 305px;
      gap: 12px;
      align-items: start;
    }
    .ag-spd-root[data-layout="compact"] .ag-spd-split { grid-template-columns: 1fr; }
    @container ag-spd-root (max-width: 820px) {
      .ag-spd-split { grid-template-columns: 1fr; }
    }
    @media (max-width: 1060px) {
      .ag-spd-split { grid-template-columns: 1fr; }
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-spd-bar-fill,
      .ag-spd-date-fill,
      .ag-spd-date-thumb,
      .ag-spd-wf-ttft,
      .ag-spd-wf-gen { transition: none !important; }
    }
    .ag-spd-plot {
      background: var(--spd-plot);
      border: 1px solid var(--spd-border);
      border-radius: 9px;
      padding: 10px;
      overflow: hidden;
      position: relative;
    }
    .ag-spd-scroll-box {
      overflow: auto;
      max-height: 520px;
      border: 1px solid var(--spd-border);
      border-radius: 8px;
      background: var(--spd-plot);
    }
    .ag-spd-matrix-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
    }
    .ag-spd-matrix-table th, .ag-spd-matrix-table td {
      border: 1px solid var(--spd-border);
      padding: 7px 6px;
      text-align: center;
      white-space: nowrap;
    }
    .ag-spd-matrix-table thead th {
      position: sticky;
      top: 0;
      z-index: 2;
      background: var(--spd-surface);
      color: var(--spd-text-sec);
      font-weight: 600;
    }
    .ag-spd-matrix-table tbody th {
      position: sticky;
      left: 0;
      z-index: 1;
      background: var(--spd-surface);
      text-align: left;
      padding: 7px 10px;
      font-weight: 600;
    }
    .ag-spd-matrix-cell { cursor: pointer; }
    .ag-spd-matrix-cell:hover { outline: 2px solid var(--spd-text); outline-offset: -2px; }
    .ag-spd-matrix-cell.is-duel { outline: 2px solid #10B981; outline-offset: -2px; }
    .ag-spd-hm-table {
      width: 100%;
      min-width: 780px;
      border-collapse: separate;
      border-spacing: 3px;
      font-size: 11px;
      padding: 6px;
    }
    .ag-spd-hm-cell {
      height: 22px;
      border-radius: 4px;
      cursor: pointer;
    }
    .ag-spd-hm-cell.is-hi { outline: 2px solid var(--spd-text); }
    .ag-spd-wf-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 500px;
      overflow-y: auto;
    }
    .ag-spd-wf-row {
      display: grid;
      grid-template-columns: 205px minmax(0, 1fr) 172px;
      align-items: center;
      gap: 10px;
      padding: 7px 10px;
      border-radius: 8px;
      background: var(--spd-card);
      border: 1px solid var(--spd-border);
    }
    .ag-spd-wf-row.is-base { border-color: rgba(16, 185, 129, 0.5); }
    .ag-spd-root[data-layout="compact"] .ag-spd-wf-row { grid-template-columns: 1fr; gap: 6px; }
    .ag-spd-wf-track {
      position: relative;
      height: 24px;
      border-radius: 6px;
      background: var(--spd-plot);
      border: 1px solid var(--spd-border);
      overflow: hidden;
      display: flex;
      align-items: center;
    }
    .ag-spd-wf-ttft {
      height: 100%;
      background: repeating-linear-gradient(-45deg, var(--spd-stripe-a), var(--spd-stripe-a) 5px, var(--spd-stripe-b) 5px, var(--spd-stripe-b) 10px);
      border-right: 1px solid var(--spd-border-strong);
    }
    .ag-spd-wf-gen { height: 100%; opacity: 0.9; border-radius: 0 4px 4px 0; }
    .ag-spd-kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }
    .ag-spd-root[data-layout="compact"] .ag-spd-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .ag-spd-kpi {
      padding: 10px 12px;
      border-radius: 8px;
      background: var(--spd-card);
      border: 1px solid var(--spd-border);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .ag-spd-sc-table {
      width: 100%;
      min-width: 920px;
      border-collapse: collapse;
      font-size: 11.5px;
    }
    .ag-spd-sc-table thead th {
      position: sticky;
      top: 0;
      z-index: 2;
      background: var(--spd-surface);
      border-bottom: 1px solid var(--spd-border);
      padding: 8px 10px;
      text-align: right;
      font-weight: 600;
      color: var(--spd-text-sec);
      cursor: pointer;
      white-space: nowrap;
    }
    .ag-spd-sc-table thead th:first-child,
    .ag-spd-sc-table thead th:nth-child(2) { text-align: left; }
    .ag-spd-sc-table thead th.is-sorted { color: #10B981; }
    .ag-spd-sc-table tbody td {
      padding: 8px 10px;
      border-bottom: 1px solid var(--spd-border);
      text-align: right;
      white-space: nowrap;
    }
    .ag-spd-sc-table tbody td:first-child,
    .ag-spd-sc-table tbody td:nth-child(2) { text-align: left; }
    .ag-spd-sc-table tbody tr:hover { background: var(--spd-row-hover); }
    .ag-spd-sc-table tbody tr.is-base { background: rgba(16, 185, 129, 0.07); }
    .ag-spd-empty {
      padding: 44px 20px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      color: var(--spd-text-sec);
    }
    .ag-spd-backdrop {
      position: fixed;
      inset: 0;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      background: rgba(0, 0, 0, 0.6);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 60;
      padding: 16px;
    }
    .ag-spd-backdrop.is-open { display: flex; }
    .ag-spd-modal {
      width: min(680px, 100%);
      background: var(--spd-surface);
      border: 1px solid var(--spd-border-hover);
      border-radius: 12px;
      padding: 16px;
      box-shadow: var(--spd-float-shadow);
      display: flex;
      flex-direction: column;
      gap: 12px;
      color: var(--spd-text);
    }
    .ag-spd-tooltip {
      position: fixed;
      left: 0;
      top: 0;
      pointer-events: none;
      z-index: 80;
      background: var(--spd-card);
      border: 1px solid var(--spd-border-hover);
      border-radius: 8px;
      padding: 8px 10px;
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
      background: var(--spd-card);
      border: 1px solid #10B981;
      color: var(--spd-text);
      padding: 7px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 500;
      box-shadow: var(--spd-float-shadow);
      z-index: 85;
      pointer-events: none;
      display: none;
    }
    .ag-spd-toast.is-open { display: block; }
    /* 横评横向可拖动滚动条：保留触屏纵向滚页，支持鼠标拖拽与触控板横滑 */
    .ag-spd-hstrip {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
      overflow-y: hidden;
      flex-wrap: nowrap;
      scrollbar-width: none;
      -ms-overflow-style: none;
      touch-action: pan-x pan-y;
      cursor: grab;
      min-width: 0;
      max-width: 100%;
    }
    .ag-spd-hstrip::-webkit-scrollbar { display: none; }
    .ag-spd-hstrip.is-panning { cursor: grabbing; user-select: none; }
    /* 对齐插件标准下拉触发器（共享控件保持标准 12px 字号与 28px 高度，不随横评内容缩小） */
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
      border: 1px solid var(--border, rgba(255, 255, 255, 0.14));
      background: var(--secondary, rgba(255, 255, 255, 0.05));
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
      border-color: color-mix(in srgb, var(--foreground, #ffffff) 32%, transparent);
      background: color-mix(in srgb, var(--foreground, #ffffff) 10%, transparent);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--foreground, #ffffff) 10%, transparent);
    }
    .ag-spd-root[data-theme="light"] .ag-ph-select-trigger,
    [data-ag-page-theme="light"] .ag-spd-root .ag-ph-select-trigger {
      background: rgba(255, 255, 255, 0.78);
      border-color: rgba(9, 9, 11, 0.14);
      color: #18181b;
    }
    .ag-spd-root[data-theme="light"] .ag-ph-select-trigger:hover,
    [data-ag-page-theme="light"] .ag-spd-root .ag-ph-select-trigger:hover {
      background: #ffffff;
      border-color: rgba(9, 9, 11, 0.24);
    }
    .ag-spd-root[data-theme="light"] .ag-ph-select-trigger:focus-visible,
    .ag-spd-root[data-theme="light"] .ag-ph-select-trigger[aria-expanded="true"],
    [data-ag-page-theme="light"] .ag-spd-root .ag-ph-select-trigger:focus-visible,
    [data-ag-page-theme="light"] .ag-spd-root .ag-ph-select-trigger[aria-expanded="true"] {
      outline: none;
      background: #ffffff;
      border-color: rgba(9, 9, 11, 0.32);
      box-shadow: 0 0 0 2px rgba(9, 9, 11, 0.08);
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
      transition: transform 180ms cubic-bezier(0.22, 1.12, 0.36, 1), color 140ms ease;
    }
    .ag-spd-root .ag-ph-select-trigger[aria-expanded="true"] .ag-ph-select-caret {
      transform: rotate(180deg);
      color: var(--foreground, #ececef);
    }
    .ag-spd-root[data-theme="light"] .ag-ph-select-trigger[aria-expanded="true"] .ag-ph-select-caret,
    [data-ag-page-theme="light"] .ag-spd-root .ag-ph-select-trigger[aria-expanded="true"] .ag-ph-select-caret {
      color: #18181b;
    }
    /* 共用标准弹层（单选下拉 & 分档模型多选选择器，复用 #ag-themed-select-menu 规范） */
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
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: rgba(24, 24, 28, 0.92);
      -webkit-backdrop-filter: blur(18px) saturate(1.25);
      backdrop-filter: blur(18px) saturate(1.25);
      color: #f4f4f6;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif;
      font-size: 12px;
      animation: agSpdMenuPopIn 140ms cubic-bezier(0.2, 0, 0, 1) both;
    }
    .ag-spd-floating-menu[data-theme="light"] {
      border-color: rgba(9, 9, 11, 0.11);
      background: rgba(255, 255, 255, 0.95);
      color: #18181b;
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
      background: rgba(255, 255, 255, 0.11);
      pointer-events: none;
      opacity: 0;
      will-change: transform;
      transition: transform 130ms cubic-bezier(0.2, 0, 0, 1), opacity 110ms ease;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-pill {
      background: rgba(9, 9, 11, 0.075);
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
      color: rgba(244, 244, 246, 0.84);
      font: inherit;
      font-weight: 450;
      text-align: left;
      cursor: pointer;
      outline: none;
      transition: color 120ms ease;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-opt {
      color: rgba(24, 24, 27, 0.82);
    }
    .ag-spd-floating-menu .ag-ts-opt.is-highlighted,
    .ag-spd-floating-menu .ag-ts-opt:hover {
      color: #ffffff;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-opt.is-highlighted,
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-opt:hover {
      color: #09090b;
    }
    .ag-spd-floating-menu .ag-ts-opt[aria-selected="true"] {
      color: #ffffff;
      font-weight: 560;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-opt[aria-selected="true"] {
      color: #09090b;
      font-weight: 560;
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
      color: var(--primary, #4f8cff);
    }
    .ag-spd-floating-menu .ag-ts-opt[aria-selected="true"] .ag-ts-check {
      opacity: 1;
    }
    .ag-spd-floating-menu .ag-ts-group-hd {
      padding: 5px 9px 2px;
      font-size: 10.5px;
      font-weight: 600;
      color: rgba(244, 244, 246, 0.5);
      user-select: none;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-ts-group-hd {
      color: rgba(24, 24, 27, 0.52);
    }
    /* 分档模型多选选择器内部样式 */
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
    .ag-spd-picker-search {
      width: 100%;
      height: 28px;
      padding: 0 9px;
      border-radius: 7px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.06);
      color: inherit;
      font: inherit;
      font-size: 12px;
      outline: none;
      box-sizing: border-box;
    }
    .ag-spd-picker-search:focus,
    .ag-spd-picker-search:focus-visible {
      outline: none;
      box-shadow: none;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-search {
      border-color: rgba(9, 9, 11, 0.14);
      background: rgba(9, 9, 11, 0.04);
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
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.03);
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-row {
      border-color: rgba(9, 9, 11, 0.09);
      background: rgba(9, 9, 11, 0.025);
    }
    .ag-spd-picker-row-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ag-spd-picker-model-name {
      font-weight: 600;
      font-size: 12px;
      color: inherit;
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
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: transparent;
      color: inherit;
      opacity: 0.78;
      border-radius: 5px;
      padding: 2px 6px;
      font-size: 10.5px;
      cursor: pointer;
      font-family: inherit;
    }
    .ag-spd-picker-mini-btn:hover { opacity: 1; background: rgba(255, 255, 255, 0.08); }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-mini-btn {
      border-color: rgba(9, 9, 11, 0.14);
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-picker-mini-btn:hover {
      background: rgba(9, 9, 11, 0.06);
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
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.04);
      color: inherit;
      font-family: inherit;
      font-size: 11.5px;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .ag-spd-floating-menu[data-theme="light"] .ag-spd-tier-pill {
      border-color: rgba(9, 9, 11, 0.14);
      background: rgba(9, 9, 11, 0.03);
    }
    .ag-spd-tier-pill[aria-pressed="true"] {
      border-color: rgba(16, 185, 129, 0.65);
      background: rgba(16, 185, 129, 0.16);
      font-weight: 600;
    }
    .ag-spd-tier-pill.is-zero {
      border-style: dashed;
      opacity: 0.72;
    }
    .ag-spd-tier-count {
      font-size: 10px;
      opacity: 0.72;
      font-variant-numeric: tabular-nums;
    }
    /* 双柄日期区间滑条 */
    .ag-spd-date-panel {
      padding: 9px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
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
      gap: 5px;
      flex-wrap: wrap;
    }
    .ag-spd-date-input {
      height: 26px;
      padding: 0 7px;
      border-radius: 6px;
      border: 1px solid var(--spd-border);
      background: var(--spd-inset);
      color: var(--spd-text);
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      outline: none;
    }
    .ag-spd-date-input:focus,
    .ag-spd-date-input:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--spd-border);
    }
    .ag-spd-date-slider-wrap {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 2px 4px 0;
    }
    .ag-spd-date-track {
      position: relative;
      height: 24px;
      display: flex;
      align-items: center;
      cursor: pointer;
      touch-action: none;
      user-select: none;
    }
    .ag-spd-date-rail {
      position: relative;
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: var(--spd-inset);
      border: 1px solid var(--spd-border);
      overflow: visible;
    }
    .ag-spd-date-fill {
      position: absolute;
      left: 0;
      top: -1px;
      bottom: -1px;
      width: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, rgba(16, 185, 129, 0.52), rgba(16, 185, 129, 0.92));
      cursor: grab;
      transform-origin: 0 50%;
      will-change: transform;
      transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ag-spd-date-fill:active { cursor: grabbing; }
    .ag-spd-date-thumb {
      position: absolute;
      left: 0;
      top: 50%;
      width: 14px;
      height: 14px;
      margin-top: -7px;
      border-radius: 50%;
      background: #10B981;
      border: 2px solid var(--spd-card);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.42);
      cursor: ew-resize;
      outline: none;
      touch-action: none;
      z-index: 2;
      will-change: transform;
      transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ag-spd-date-thumb:hover {
      box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.24);
    }
    .ag-spd-date-thumb:focus-visible {
      outline: 2px solid rgba(16, 185, 129, 0.85);
      outline-offset: 1px;
      box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.24);
    }
    .ag-spd-date-axis {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10px;
      color: var(--spd-text-muted);
    }
    /* 首屏本机实测速览 */
    .ag-spd-hero {
      padding: 11px 13px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .ag-spd-hero-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ag-spd-hero-kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 7px;
    }
    .ag-spd-root[data-layout="compact"] .ag-spd-hero-kpis {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .ag-spd-hero-kpi {
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--spd-card);
      border: 1px solid var(--spd-border);
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .ag-spd-hero-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ag-spd-hero-row {
      display: grid;
      grid-template-columns: minmax(150px, 1.15fr) minmax(0, 1fr) minmax(0, 1fr);
      gap: 10px;
      align-items: center;
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--spd-card);
      border: 1px solid var(--spd-border);
    }
    .ag-spd-hero-row.is-base {
      border-color: var(--spd-border-hover);
      box-shadow: inset 2px 0 0 rgba(16, 185, 129, 0.72);
    }
    .ag-spd-hero-row.is-zero { border-style: dashed; opacity: 0.72; }
    .ag-spd-root[data-layout="compact"] .ag-spd-hero-row {
      grid-template-columns: 1fr;
      gap: 6px;
    }
    .ag-spd-scale-head {
      display: grid;
      grid-template-columns: minmax(150px, 1.15fr) minmax(0, 1fr) minmax(0, 1fr);
      gap: 10px;
      padding: 0 10px;
      font-size: 10px;
      color: var(--spd-text-muted);
    }
    .ag-spd-root[data-layout="compact"] .ag-spd-scale-head { display: none; }
    .ag-spd-scale-ticks {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .ag-spd-bar-box {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }
    .ag-spd-bar-meta {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
      font-size: 10.5px;
    }
    .ag-spd-bar-track {
      position: relative;
      height: 16px;
      border-radius: 5px;
      background: var(--spd-plot);
      border: 1px solid var(--spd-border);
      overflow: hidden;
      cursor: crosshair;
      touch-action: pan-y;
      outline: none;
    }
    .ag-spd-bar-track:hover {
      border-color: var(--spd-border-strong);
    }
    .ag-spd-bar-track:focus-visible {
      border-color: var(--spd-border-strong);
      outline: 2px solid rgba(16, 185, 129, 0.65);
      outline-offset: -2px;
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
      border-radius: 4px;
      opacity: 0.88;
      transform-origin: 0 50%;
      will-change: transform, opacity;
      transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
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
    .ag-spd-tag {
      display: inline-flex;
      align-items: center;
      padding: 1px 5px;
      border-radius: 4px;
      font-size: 9.5px;
      font-weight: 600;
      border: 1px solid var(--spd-border);
      background: var(--spd-inset);
      color: var(--spd-text-sec);
      white-space: nowrap;
    }
    .ag-spd-tag-measured {
      border-color: rgba(16, 185, 129, 0.45);
      background: rgba(16, 185, 129, 0.12);
      color: #10B981;
    }
    .ag-spd-tag-est {
      border-color: rgba(249, 115, 22, 0.45);
      background: rgba(249, 115, 22, 0.12);
      color: #F97316;
    }
    .ag-spd-chip.is-zero {
      border-style: dashed;
      opacity: 0.72;
    }
    /* 顶部醒目深入分析实验室入口卡与平滑高度展开容器 */
    .ag-spd-deep-card {
      border-color: rgba(16, 185, 129, 0.28);
      background: linear-gradient(135deg, rgba(16, 185, 129, 0.08) 0%, var(--spd-surface) 58%);
    }
    .ag-spd-root[data-theme="light"] .ag-spd-deep-card,
    [data-ag-page-theme="light"] .ag-spd-root .ag-spd-deep-card {
      border-color: rgba(16, 185, 129, 0.30);
      background: linear-gradient(135deg, rgba(16, 185, 129, 0.07) 0%, var(--spd-card) 62%);
    }
    .ag-spd-deep-bar {
      padding: 11px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .ag-spd-deep-lead {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1 1 280px;
    }
    .ag-spd-deep-icon {
      width: 34px;
      height: 34px;
      border-radius: 9px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(16, 185, 129, 0.32);
      color: #10B981;
    }
    .ag-spd-deep-copy {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .ag-spd-deep-title-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ag-spd-deep-desc {
      font-size: 11px;
      color: var(--spd-text-sec);
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ag-spd-deep-cta {
      padding: 6px 13px;
      font-size: 11.5px;
      font-weight: 600;
      border-radius: 8px;
      transition: transform 160ms ease, opacity 160ms ease;
    }
    .ag-spd-deep-cta:active {
      transform: scale(0.98);
    }
    .ag-spd-deep-cta-caret {
      width: 13px;
      height: 13px;
      transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ag-spd-deep-cta[aria-expanded="true"] .ag-spd-deep-cta-caret {
      transform: rotate(180deg);
    }
    .ag-spd-deep-collapse {
      display: grid;
      grid-template-rows: 0fr;
      opacity: 0;
      transition: grid-template-rows 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease;
      margin-top: -9px;
      pointer-events: none;
    }
    .ag-spd-deep-collapse[data-open="true"] {
      grid-template-rows: 1fr;
      opacity: 1;
      margin-top: 0;
      pointer-events: auto;
    }
    .ag-spd-deep-collapse-inner {
      overflow: hidden;
      min-height: 0;
    }
    .ag-spd-algo-foot {
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 10px;
      color: var(--spd-text-muted);
      border-top: 1px solid var(--spd-border);
      padding-top: 7px;
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-spd-bar-fill,
      .ag-spd-date-fill,
      .ag-spd-date-thumb,
      .ag-spd-seg-indicator,
      .ag-spd-deep-collapse,
      .ag-spd-deep-cta-caret,
      .ag-spd-root .ag-ph-select-trigger,
      .ag-spd-root .ag-ph-select-caret,
      .ag-spd-floating-menu,
      .ag-spd-floating-menu .ag-ts-pill,
      .ag-spd-tier-pill {
        animation: none !important;
        transition: none !important;
      }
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

  function findGroupForView(viewId) {
    for (const g of VIEW_GROUPS) {
      if (g.views.includes(viewId)) return g.id;
    }
    return 'core';
  }

  function getGroupLabel(groupId, copy) {
    if (groupId === 'core') return copy.groupCore;
    if (groupId === 'insight') return copy.groupInsight;
    if (groupId === 'engineering') return copy.groupEngineering;
    return copy.groupRelease;
  }

  /**
   * 挂载 14 视角模型横向比较控制器到指定容器。
   */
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
      heroSort: ['speed', 'ttft', 'count', 'efficiency'].includes(initialOptions.heroSort) ? initialOptions.heroSort : 'speed',
      deepDiveOpen: Boolean(initialOptions.defaultDeepDiveOpen || initialOptions.initialView),
      view: ALL_VIEW_IDS.includes(initialOptions.initialView) ? initialOptions.initialView : 'quadrant',
      group: findGroupForView(ALL_VIEW_IDS.includes(initialOptions.initialView) ? initialOptions.initialView : 'quadrant'),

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
      libOpen: false,
      libSearch: '',
      pickerSearch: '',

      // 14 视角内部交互状态
      quadShowError: true,
      quadShowFamily: true,
      beeMetric: 'tps',
      beeFocusId: null,
      ridgeMetric: 'tps',
      crossTokens: 500,
      matrixRule: 'short200',
      duelPair: [],
      circMode: 'rel',
      tailMode: 'ecdf',
      tailMetric: 'ttft',
      tailSla: 4.5,
      tailHoverId: null,
      ctxMetric: 'tps',
      ctxShowDots: false,
      parParetoOnly: false,
      parHoverId: null,
      wfTokens: 500,
      wfSort: 'total',
      wfRaceRunning: false,
      wfRaceElapsed: 0,
      dumbMode: 'pair',
      dumbTargetId: null,
      dumbFieldMetric: 'eff500',
      effortMetric: 'tps',
      effortShowBand: true,
      rbScale: 'index',
      rbFocusMode: true,
      rbHeroId: null,
      rbShowCI: true,
      scSortKey: 'composite',
      scSortAsc: false,
      scBestTierOnly: false,
      lastExportedMarkdown: ''
    };

    let disposed = false;
    let crossDragging = false;
    let crossDragCleanup = null;
    let dateDragging = false;
    let dateDragCleanup = null;
    let activePopoverEl = null;
    let activePopoverTrigger = null;
    let activePopoverType = null; // 'select' | 'picker'
    let activePopoverCleanup = null;
    let activeSelectItemsMap = new WeakMap();
    let stripCleanups = [];
    let readoutCleanups = [];
    let wfRafId = null;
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
      <div class="ag-spd-panel" data-spd-header="true"></div>
      <div class="ag-spd-panel ag-spd-deep-card" data-spd-deep-shell="true"></div>
      <div class="ag-spd-deep-collapse" data-spd-deep-collapse="true" data-open="false">
        <div class="ag-spd-deep-collapse-inner">
          <div class="ag-spd-workspace" data-spd-workspace="true"></div>
        </div>
      </div>
      <div class="ag-spd-panel ag-spd-date-panel" data-spd-date-bar="true"></div>
      <div class="ag-spd-panel ag-spd-dock" data-spd-dock="true"></div>
      <div class="ag-spd-panel ag-spd-hero" data-spd-hero="true"></div>
      <div class="ag-spd-backdrop" data-spd-lib-modal="true">
        <div class="ag-spd-modal" data-spd-lib-box="true"></div>
      </div>
      <div class="ag-spd-tooltip" data-spd-tooltip="true"></div>
      <div class="ag-spd-toast" data-spd-toast="true"></div>
    `;
    while (containerEl.firstChild) containerEl.removeChild(containerEl.firstChild);
    containerEl.appendChild(rootEl);

    const headerEl = rootEl.querySelector('[data-spd-header]');
    const deepShellEl = rootEl.querySelector('[data-spd-deep-shell]');
    const deepCollapseEl = rootEl.querySelector('[data-spd-deep-collapse]');
    const wsEl = rootEl.querySelector('[data-spd-workspace]');
    const dateBarEl = rootEl.querySelector('[data-spd-date-bar]');
    const dockEl = rootEl.querySelector('[data-spd-dock]');
    const heroEl = rootEl.querySelector('[data-spd-hero]');
    const libBackdropEl = rootEl.querySelector('[data-spd-lib-modal]');
    const libBoxEl = rootEl.querySelector('[data-spd-lib-box]');
    const tooltipEl = rootEl.querySelector('[data-spd-tooltip]');
    const toastEl = rootEl.querySelector('[data-spd-toast]');

    const CARET_SVG_HTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="ag-ph-select-caret"><path d="M4.25 6.25L8 10L11.75 6.25"/></svg>';
    const CHECK_SVG_HTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="ag-ts-check"><path d="M5 13.5L9.5 18L19 7" pathLength="1"/></svg>';

    function getCopy() {
      return getSpeedCompareCopy(state.lang);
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

    function pickDisplaySpeed(st) {
      return pickStat(st.tps, state.statMode, st.eff500);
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
      while (stripCleanups.length) {
        const fn = stripCleanups.pop();
        try { fn(); } catch { }
      }
    }

    function clearReadoutCleanups() {
      while (readoutCleanups.length) {
        const fn = readoutCleanups.pop();
        try { fn(); } catch { }
      }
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

    function stopWaterfallRace() {
      if (wfRafId !== null) {
        try {
          const cancelFn = win?.cancelAnimationFrame || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout);
          cancelFn(wfRafId);
        } catch { }
        wfRafId = null;
      }
      state.wfRaceRunning = false;
    }

    function clearViewResources() {
      hideTooltip();
      clearCrossDrag();
      stopWaterfallRace();
    }

    /**
     * 为横向溢出容器绑定鼠标拖动平移 + 触屏纵滑保留 + 松手防误触点击。
     */
    function bindDragScrollStrip(stripEl) {
      if (!stripEl || typeof stripEl.addEventListener !== 'function') return;
      let dragging = false;
      let moved = false;
      let startX = 0;
      let startScrollLeft = 0;
      let suppressClick = false;
      let winBound = false;

      const unbindWin = () => {
        if (!winBound) return;
        winBound = false;
        win?.removeEventListener?.('pointermove', onPointerMove);
        win?.removeEventListener?.('pointerup', onPointerUp);
        win?.removeEventListener?.('pointercancel', onPointerUp);
        activeGlobalListeners = Math.max(0, activeGlobalListeners - 3);
      };
      const onPointerMove = (e) => {
        if (!dragging) return;
        const dx = Number(e.clientX || 0) - startX;
        if (!moved && Math.abs(dx) > 4) {
          moved = true;
          stripEl.classList.add('is-panning');
        }
        if (moved) {
          stripEl.scrollLeft = Math.max(0, startScrollLeft - dx);
        }
      };
      const onPointerUp = () => {
        unbindWin();
        if (!dragging) return;
        dragging = false;
        stripEl.classList.remove('is-panning');
        if (moved) {
          suppressClick = true;
          setTimeout(() => { suppressClick = false; }, 120);
        }
      };
      const onPointerDown = (e) => {
        if (e.pointerType === 'touch') return; // 触屏交由浏览器原生平滑横滑与纵滚
        if (e.button !== undefined && e.button !== 0) return;
        dragging = true;
        moved = false;
        startX = Number(e.clientX || 0);
        startScrollLeft = Number(stripEl.scrollLeft || 0);
        if (!winBound) {
          winBound = true;
          win?.addEventListener?.('pointermove', onPointerMove);
          win?.addEventListener?.('pointerup', onPointerUp);
          win?.addEventListener?.('pointercancel', onPointerUp);
          activeGlobalListeners += 3;
        }
      };
      const onClickCapture = (e) => {
        if (suppressClick) {
          suppressClick = false;
          e.preventDefault?.();
          e.stopPropagation?.();
        }
      };

      stripEl.addEventListener('pointerdown', onPointerDown);
      stripEl.addEventListener('click', onClickCapture, true);

      stripCleanups.push(() => {
        unbindWin();
        stripEl.removeEventListener('pointerdown', onPointerDown);
        stripEl.removeEventListener('click', onClickCapture, true);
      });
    }

    /**
     * 为只读指标条绑定滑过 / 指针拖动 / 键盘焦点巡检：
     * 显示垂直刻度指针与对应数值，保持实测值严格只读，拖动结束不误触按钮。
     */
    function bindReadoutBar(barEl) {
      if (!barEl || typeof barEl.addEventListener !== 'function') return;
      const cursorEl = barEl.querySelector('.ag-spd-bar-cursor');
      const maxScale = Number(barEl.getAttribute('data-scale-max') || 100);
      const unit = barEl.getAttribute('data-unit') || '';
      const label = barEl.getAttribute('data-model-label') || '';
      const actualStr = barEl.getAttribute('data-actual-text') || '';
      const sampleStr = barEl.getAttribute('data-sample-text') || '';
      const metricName = barEl.getAttribute('data-metric-name') || '';
      let inspecting = false;

      const updateAt = (clientX, clientY) => {
        const rect = barEl.getBoundingClientRect ? barEl.getBoundingClientRect() : { left: 0, top: 0, width: 200, height: 16 };
        const w = rect.width > 0 ? rect.width : 200;
        const ratio = Math.max(0, Math.min(1, (Number(clientX || 0) - rect.left) / w));
        const scaleVal = ratio * maxScale;
        if (cursorEl) cursorEl.style.transform = `translate3d(${(ratio * w).toFixed(1)}px, 0, 0)`;
        barEl.classList.add('is-inspecting');
        const dec = unit === 's' ? 2 : 1;
        const tipHtml = `
          <div style="font-weight:700; margin-bottom:3px;">${escHtml(label)}</div>
          <div class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-sec);">
            ${escHtml(metricName)} · <strong>${escHtml(actualStr)}</strong>${sampleStr ? ` · ${escHtml(sampleStr)}` : ''}<br/>
            @ ${scaleVal.toFixed(dec)} ${escHtml(unit)} · ${Math.round(ratio * 100)}%
          </div>`;
        showTooltip({ clientX: clientX ?? (rect.left + w / 2), clientY: clientY ?? rect.top }, tipHtml);
      };

      const onEnterMove = (e) => {
        updateAt(e.clientX, e.clientY);
      };
      const onPointerDown = (e) => {
        inspecting = true;
        updateAt(e.clientX, e.clientY);
      };
      const onPointerUp = () => {
        if (!inspecting) return;
        inspecting = false;
      };
      const onLeave = () => {
        if (!inspecting) {
          barEl.classList.remove('is-inspecting');
          hideTooltip();
        }
      };
      const onFocus = () => {
        const rect = barEl.getBoundingClientRect ? barEl.getBoundingClientRect() : { left: 80, top: 80, width: 200 };
        const fillPct = Number(barEl.getAttribute('data-fill-pct') || 50) / 100;
        updateAt(rect.left + (rect.width || 200) * fillPct, rect.top);
      };
      const onBlur = () => {
        inspecting = false;
        barEl.classList.remove('is-inspecting');
        hideTooltip();
      };

      barEl.addEventListener('pointermove', onEnterMove);
      barEl.addEventListener('pointerdown', onPointerDown);
      barEl.addEventListener('pointerup', onPointerUp);
      barEl.addEventListener('pointerleave', onLeave);
      barEl.addEventListener('focus', onFocus);
      barEl.addEventListener('blur', onBlur);
      readoutCleanups.push(() => {
        barEl.removeEventListener('pointermove', onEnterMove);
        barEl.removeEventListener('pointerdown', onPointerDown);
        barEl.removeEventListener('pointerup', onPointerUp);
        barEl.removeEventListener('pointerleave', onLeave);
        barEl.removeEventListener('focus', onFocus);
        barEl.removeEventListener('blur', onBlur);
      });
    }

    /**
     * 定位浮层菜单至触发器边缘，支持视口边缘避让、上下翻转以及滚动/缩放重新锚定。
     */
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

    /**
     * 渲染对齐插件标准风格的自定义下拉触发器 HTML（复用 .ag-ph-select-trigger）。
     */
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

    /**
     * 绑定标准单选下拉触发器的 .value 属性与选项列表，供点击/键盘弹出对齐插件标准的菜单。
     */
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

    /**
     * 渲染分档模型多选选择器内部内容（支持一次展开连续勾选、按模型版本分组、一键全选有样本档、逐项取消）。
     */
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
        listEl.innerHTML = `<div style="padding:18px 8px; text-align:center; opacity:0.65;">${escHtml(copy.libNoMatch)}</div>`;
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
          <span style="font-size:11px; opacity:0.78;">${escHtml(copy.pickerHeaderHint)}</span>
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

    function showTooltip(ev, html) {
      if (!tooltipEl || disposed) return;
      tooltipEl.innerHTML = html;
      tooltipEl.classList.add('is-open');
      const pad = 12;
      const vw = Number(win?.innerWidth || 1280);
      const vh = Number(win?.innerHeight || 800);
      const w = Number(tooltipEl.offsetWidth || 220);
      const h = Number(tooltipEl.offsetHeight || 68);
      let x = Number(ev?.clientX || 0) + pad;
      let y = Number(ev?.clientY || 0) + pad;
      if (x + w > vw - 10) x = Number(ev?.clientX || 0) - w - pad;
      if (y + h > vh - 10) y = Number(ev?.clientY || 0) - h - pad;
      tooltipEl.style.transform = `translate3d(${Math.round(Math.max(8, x))}px, ${Math.round(Math.max(8, y))}px, 0)`;
    }

    function hideTooltip() {
      if (tooltipEl) tooltipEl.classList.remove('is-open');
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
      // 仅剔除全量本机历史中根本不存在的 ID；改时间后样本归零的已选档位必须保留选择，扩大范围即恢复
      const knownIds = new Set(state.allKnownModels.map((m) => m.id));
      state.models.forEach((m) => knownIds.add(m.id));
      state.selectedIds = state.selectedIds.filter((id) => knownIds.has(id));

      if (!state.initializedSelection && state.models.length) {
        state.initializedSelection = true;
        if (!state.userClearedSelection) {
          state.selectedIds = state.models.slice(0, Math.min(7, state.models.length)).map((m) => m.id);
        }
      }

      const activeSelIds = state.selectedIds.filter((id) => Boolean(getModel(id)));
      if (!activeSelIds.length) {
        state.baselineId = null;
        state.beeFocusId = null;
        state.dumbTargetId = null;
        state.rbHeroId = null;
        return;
      }
      if (!activeSelIds.includes(state.baselineId)) state.baselineId = activeSelIds[0];
      if (!activeSelIds.includes(state.beeFocusId)) state.beeFocusId = activeSelIds[0];
      if (!activeSelIds.includes(state.rbHeroId)) state.rbHeroId = activeSelIds[0];
      if (!activeSelIds.includes(state.dumbTargetId) || state.dumbTargetId === state.baselineId) {
        state.dumbTargetId = activeSelIds.find((id) => id !== state.baselineId) || activeSelIds[0];
      }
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

    function commitDateFilter(nextPatch, opts = {}) {
      state.filters = {
        ...state.filters,
        ...nextPatch
      };
      rebuildPoolFromCurrentFilters();
      if (opts.previewOnly) {
        renderDateBarValuesOnly();
        renderHeader();
        renderDock();
        renderHeroOverview();
        if (state.deepDiveOpen) renderWorkspace();
        if (activePopoverType === 'picker' && activePopoverEl) renderModelPickerBody(activePopoverEl);
        if (onDatePreview) {
          try {
            onDatePreview({
              dateRange: state.filters.dateRange,
              customStart: state.filters.customStart,
              customEnd: state.filters.customEnd,
              effectiveStartDate: state.meta.effectiveStartDate,
              effectiveEndDate: state.meta.effectiveEndDate
            });
          } catch { }
        }
        return;
      }
      renderAll();
      if (onDateFilterChange && !opts.silent) {
        try {
          onDateFilterChange({
            dateRange: state.filters.dateRange,
            customStart: state.filters.customStart,
            customEnd: state.filters.customEnd
          });
        } catch { }
      }
    }

    function emptyPoolHtml() {
      const copy = getCopy();
      const retained = getSelectedWithRetained();
      if (!state.models.length) {
        return `
          <div class="ag-spd-panel ag-spd-empty" data-spd-insufficient="true">
            <div style="font-size:14px; font-weight:700; color:var(--spd-text);">${escHtml(state.meta.filteredRecords > 0 ? copy.insufficientDataTitle : copy.heroEmptyTitle)}</div>
            <div style="font-size:11.5px; max-width:520px;">${escHtml(state.meta.filteredRecords > 0 ? copy.insufficientDataDesc : copy.heroEmptyDesc)}</div>
            <div class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-muted);">
              ${escHtml(copy.basisCalls)} ${state.meta.filteredRecords} · ${escHtml(copy.basisSamples)} ${state.meta.validSpeedSamples} · ${escHtml(copy.basisMissing)} ${state.meta.missingSpeedSamples}
            </div>
          </div>`;
      }
      if (retained.length && !getSelected().length) {
        return `
          <div class="ag-spd-panel ag-spd-empty" data-spd-zero-retained="true">
            <div style="font-size:13.5px; font-weight:700; color:var(--spd-text);">${escHtml(copy.pickerZeroRetained)}</div>
            <div style="font-size:11.5px; max-width:520px;">${escHtml(copy.heroEmptyDesc)}</div>
          </div>`;
      }
      return `
        <div class="ag-spd-panel ag-spd-empty" data-spd-empty-selection="true">
          <div style="font-size:13.5px; font-weight:700; color:var(--spd-text);">${escHtml(copy.emptySelectedTitle)}</div>
          <div style="font-size:11.5px; max-width:520px;">${escHtml(copy.emptySelectedDesc)}</div>
          <div style="display:flex; gap:8px; margin-top:4px; flex-wrap:wrap; justify-content:center;">
            <button type="button" class="ag-spd-btn ag-spd-btn-accent" data-spd-act="preset" data-val="featured">${escHtml(copy.emptySelectedAction)}</button>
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
            <div style="font-size:13.5px; font-weight:700; color:var(--spd-text);">${escHtml(copy.compareTitle)}</div>
            <div style="font-size:10.5px; color:var(--spd-text-muted);">${escHtml(copy.compareSubtitle)}</div>
          </div>
          <div class="ag-spd-controls ag-spd-hstrip" data-spd-hstrip="true">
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
          <span class="ag-spd-basis-pill" data-spd-local-source="true">${escHtml(copy.localSourceLabel)} <strong class="ag-spd-mono">${escHtml(copy.localDesktop)} ${state.meta.filteredDesktopCount} · ${escHtml(copy.localCli)} ${state.meta.filteredCliCount}</strong></span>
          <span class="ag-spd-basis-pill" data-spd-effective-range="true">${escHtml(copy.dateRangeLabel)} <strong class="ag-spd-mono">${escHtml(state.meta.effectiveStartDate || '—')} → ${escHtml(state.meta.effectiveEndDate || '—')}</strong></span>
          <span class="ag-spd-basis-pill">${escHtml(copy.basisSamples)} <strong class="ag-spd-mono">${state.meta.validSpeedSamples}</strong> / ${state.meta.filteredRecords}</span>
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

    /**
     * 同步单个分段按钮组的选中滑块几何位置与尺寸（使用真实像素宽高 + translate3d，彻底杜绝 scaleX 拉伸边框与圆角畸变）。
     */
    function syncSegmentedIndicator(segEl, immediate = false) {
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
        return;
      }
      if (!ind) {
        ind = doc.createElement('span');
        ind.className = 'ag-spd-seg-indicator';
        ind.setAttribute('aria-hidden', 'true');
        segEl.insertBefore(ind, segEl.firstChild);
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
        // 兼容极简 DOM 测试桩（仅提供 offsetWidth 无 offsetHeight 时回退垂直撑满）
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
      scopeEl.querySelectorAll('.ag-spd-seg').forEach((seg) => syncSegmentedIndicator(seg, immediate));
    }

    function scheduleSegmentedIndicatorSync(immediate = true, scopeEl = rootEl) {
      if (disposed) return;
      const targetScope = scopeEl || rootEl;
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(() => {
          if (disposed) return;
          syncAllSegmentedIndicators(immediate, targetScope);
        });
      }
    }

    function renderHeaderBasisOnly() {
      const basisEl = headerEl?.querySelector('[data-spd-basis]');
      if (!basisEl) return false;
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
      basisEl.innerHTML = `
          <span class="ag-spd-tag ag-spd-tag-measured" data-spd-local-only="true">${escHtml(copy.localOnlyBadge)}</span>
          <span class="ag-spd-basis-pill" data-spd-local-source="true">${escHtml(copy.localSourceLabel)} <strong class="ag-spd-mono">${escHtml(copy.localDesktop)} ${state.meta.filteredDesktopCount} · ${escHtml(copy.localCli)} ${state.meta.filteredCliCount}</strong></span>
          <span class="ag-spd-basis-pill" data-spd-effective-range="true">${escHtml(copy.dateRangeLabel)} <strong class="ag-spd-mono">${escHtml(state.meta.effectiveStartDate || '—')} → ${escHtml(state.meta.effectiveEndDate || '—')}</strong></span>
          <span class="ag-spd-basis-pill">${escHtml(copy.basisSamples)} <strong class="ag-spd-mono">${state.meta.validSpeedSamples}</strong> / ${state.meta.filteredRecords}</span>
          <span class="ag-spd-basis-pill">${escHtml(rateDesc)} <strong class="ag-spd-mono">${rateSampleN}</strong> · ${escHtml(copy.heroTtftN)} <strong class="ag-spd-mono">${state.meta.ttftMeasuredSamples}</strong></span>
          ${dedupedBadge}
          ${excludedBadge}
          ${burstBadge}
          ${missingBadge}
      `;
      return true;
    }

    function applyDateTrackTransforms(sIdx, eIdx, maxIdx, trackWidthOverride = null) {
      const railEl = dateBarEl?.querySelector('.ag-spd-date-rail');
      const fillEl = dateBarEl?.querySelector('[data-spd-date-fill]');
      const hStart = dateBarEl?.querySelector('[data-spd-date-handle="start"]');
      const hEnd = dateBarEl?.querySelector('[data-spd-date-handle="end"]');
      const sFrac = maxIdx > 0 ? Math.max(0, Math.min(1, sIdx / maxIdx)) : 0;
      const eFrac = maxIdx > 0 ? Math.max(0, Math.min(1, eIdx / maxIdx)) : 1;
      const spanFrac = Math.max(0, eFrac - sFrac);
      const railW = Number.isFinite(trackWidthOverride) && trackWidthOverride > 0
        ? trackWidthOverride
        : Number(railEl?.clientWidth || railEl?.getBoundingClientRect?.()?.width || 0);

      if (fillEl) {
        fillEl.style.transform = `translate3d(${(sFrac * 100).toFixed(3)}%, 0, 0) scaleX(${spanFrac.toFixed(5)})`;
      }
      if (railW > 0) {
        if (hStart) {
          hStart.style.left = '0px';
          hStart.style.transform = `translate3d(${(sFrac * railW - 7).toFixed(2)}px, 0, 0)`;
        }
        if (hEnd) {
          hEnd.style.left = '0px';
          hEnd.style.transform = `translate3d(${(eFrac * railW - 7).toFixed(2)}px, 0, 0)`;
        }
      } else {
        // 无布局宽度环境（轻量 Mock DOM）回退百分比定位，不影响浏览器 GPU 合成
        if (hStart) hStart.style.left = `${(sFrac * 100).toFixed(2)}%`;
        if (hEnd) hEnd.style.left = `${(eFrac * 100).toFixed(2)}%`;
      }
    }

    function renderDateBarValuesOnly(idxOverride = null, trackWidthOverride = null) {
      const axisDays = getDateAxisDays();
      const maxIdx = Math.max(0, axisDays.length - 1);
      let sIdx;
      let eIdx;
      let effS;
      let effE;
      if (idxOverride) {
        sIdx = Math.max(0, Math.min(maxIdx, idxOverride.start));
        eIdx = Math.max(0, Math.min(maxIdx, idxOverride.end));
        if (sIdx > eIdx) { const t = sIdx; sIdx = eIdx; eIdx = t; }
        effS = axisDays[sIdx] || axisDays[0];
        effE = axisDays[eIdx] || axisDays[maxIdx];
      } else {
        effS = state.meta.effectiveStartDate || axisDays[0];
        effE = state.meta.effectiveEndDate || axisDays[maxIdx];
        sIdx = axisDays.indexOf(effS);
        if (sIdx < 0) sIdx = 0;
        eIdx = axisDays.indexOf(effE);
        if (eIdx < 0) eIdx = maxIdx;
        if (sIdx > eIdx) { const t = sIdx; sIdx = eIdx; eIdx = t; }
      }

      applyDateTrackTransforms(sIdx, eIdx, maxIdx, trackWidthOverride);

      const hStart = dateBarEl?.querySelector('[data-spd-date-handle="start"]');
      const hEnd = dateBarEl?.querySelector('[data-spd-date-handle="end"]');
      const inpS = dateBarEl?.querySelector('[data-spd-date-input="start"]');
      const inpE = dateBarEl?.querySelector('[data-spd-date-input="end"]');
      const readoutEl = dateBarEl?.querySelector('[data-spd-date-readout]');

      if (hStart) {
        hStart.setAttribute('aria-valuenow', String(sIdx));
        hStart.setAttribute('aria-valuetext', effS);
      }
      if (hEnd) {
        hEnd.setAttribute('aria-valuenow', String(eIdx));
        hEnd.setAttribute('aria-valuetext', effE);
      }
      if (inpS && inpS.value !== effS) inpS.value = effS;
      if (inpE && inpE.value !== effE) inpE.value = effE;
      if (readoutEl) readoutEl.textContent = `${effS} → ${effE}`;
      const headerRangeEl = headerEl?.querySelector('[data-spd-effective-range] strong');
      if (headerRangeEl) headerRangeEl.textContent = `${effS} → ${effE}`;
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
      const sPct = maxIdx > 0 ? (sIdx / maxIdx) * 100 : 0;
      const ePct = maxIdx > 0 ? (eIdx / maxIdx) * 100 : 100;

      const presetLabels = {
        today: copy.dateToday,
        '7d': copy.date7d,
        lastWeek: copy.dateLastWeek,
        '14d': copy.date14d,
        all: copy.dateAll
      };

      dateBarEl.innerHTML = `
        <div class="ag-spd-date-top">
          <div class="ag-spd-seg ag-spd-hstrip" role="group" data-spd-date-presets="true" data-spd-hstrip="true" aria-label="${escHtml(copy.dateRangeLabel)}">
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
            <button type="button" class="ag-spd-btn" style="padding:3px 9px; font-size:11px;" data-spd-act="date-apply">${escHtml(copy.dateApply)}</button>
          </div>
        </div>
        <div class="ag-spd-date-slider-wrap">
          <div class="ag-spd-date-track" data-spd-date-track="true" aria-label="${escHtml(copy.dateSliderAria)}">
            <div class="ag-spd-date-rail">
              <div class="ag-spd-date-fill" data-spd-date-fill="true" style="transform:translate3d(${sPct.toFixed(3)}%, 0, 0) scaleX(${(Math.max(0, ePct - sPct) / 100).toFixed(5)});"></div>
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

      applyDateTrackTransforms(sIdx, eIdx, maxIdx);

      const trackEl = dateBarEl.querySelector('[data-spd-date-track]');
      const railEl = dateBarEl.querySelector('.ag-spd-date-rail');
      const fillEl = dateBarEl.querySelector('[data-spd-date-fill]');
      const hStart = dateBarEl.querySelector('[data-spd-date-handle="start"]');
      const hEnd = dateBarEl.querySelector('[data-spd-date-handle="end"]');
      if (!trackEl || !hStart || !hEnd) return;

      let dragMode = null; // 'start' | 'end' | 'range'
      let dragCurStart = sIdx;
      let dragCurEnd = eIdx;
      let dragAnchorIdx = 0;
      let dragOrigStart = sIdx;
      let dragOrigEnd = eIdx;
      let dragMoved = false;
      let dragPointerId = null;
      let dragCaptureEl = null;
      let cachedTrackRect = null;
      let dragRafId = null;
      let pendingVisualDirty = false;
      let lastNotifiedPairKey = `${sIdx}:${eIdx}`;

      const rafFn = (cb) => (win && typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame(cb) : setTimeout(cb, 16));
      const cafFn = (id) => {
        if (id === null || id === undefined) return;
        if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id);
        else clearTimeout(id);
      };

      const cancelDragRaf = () => {
        if (dragRafId !== null) {
          cafFn(dragRafId);
          dragRafId = null;
        }
        pendingVisualDirty = false;
      };

      const clientXToIdx = (clientX, rectOverride = null) => {
        const rect = rectOverride || cachedTrackRect || (trackEl.getBoundingClientRect ? trackEl.getBoundingClientRect() : { left: 0, width: 400 });
        const w = rect.width > 0 ? rect.width : 400;
        const ratio = Math.max(0, Math.min(1, (Number(clientX || 0) - rect.left) / w));
        return Math.round(ratio * maxIdx);
      };

      const applyIdxPair = (nextS, nextE, previewOnly) => {
        let a = Math.max(0, Math.min(maxIdx, nextS));
        let b = Math.max(0, Math.min(maxIdx, nextE));
        if (a > b) { const t = a; a = b; b = t; }
        dragCurStart = a;
        dragCurEnd = b;
        const startYmd = axisDays[a] || effS;
        const endYmd = axisDays[b] || effE;
        commitDateFilter(
          { dateRange: 'custom', customStart: startYmd, customEnd: endYmd },
          { previewOnly }
        );
      };

      const flushDragVisualFrame = () => {
        dragRafId = null;
        if (!dateDragging || !pendingVisualDirty) return;
        pendingVisualDirty = false;
        const railW = cachedTrackRect?.width > 0 ? cachedTrackRect.width : null;
        // 拖动期间仅通过 GPU transform 更新手柄与填充条以及日期标签，避免触发全页重排重绘
        renderDateBarValuesOnly({ start: dragCurStart, end: dragCurEnd }, railW);
        const pairKey = `${dragCurStart}:${dragCurEnd}`;
        if (pairKey !== lastNotifiedPairKey) {
          lastNotifiedPairKey = pairKey;
          const startYmd = axisDays[dragCurStart] || effS;
          const endYmd = axisDays[dragCurEnd] || effE;
          if (onDatePreview) {
            try {
              onDatePreview({
                dateRange: 'custom',
                customStart: startYmd,
                customEnd: endYmd,
                effectiveStartDate: startYmd,
                effectiveEndDate: endYmd
              });
            } catch { }
          }
        }
      };

      const scheduleDragVisualFrame = () => {
        pendingVisualDirty = true;
        if (dragRafId === null) {
          dragRafId = rafFn(flushDragVisualFrame);
        }
      };

      let dragWinBound = false;
      const unbindDateWin = () => {
        cancelDragRaf();
        if (dragCaptureEl && dragPointerId !== null) {
          try { dragCaptureEl.releasePointerCapture?.(dragPointerId); } catch { }
        }
        dragCaptureEl = null;
        dragPointerId = null;
        cachedTrackRect = null;
        if (!dragWinBound) return;
        dragWinBound = false;
        win?.removeEventListener?.('pointermove', onMove, true);
        win?.removeEventListener?.('pointerup', onUp, true);
        win?.removeEventListener?.('pointercancel', onUp, true);
        activeGlobalListeners = Math.max(0, activeGlobalListeners - 3);
      };

      const beginDrag = (mode, clientX, e, captureTarget) => {
        if (maxIdx <= 0 || dateDragging) return;
        if (e?.button !== undefined && e.button !== 0) return;
        e?.preventDefault?.();
        dragMode = mode;
        dateDragging = true;
        dragMoved = false;
        rootEl.classList.add('is-dragging');
        cachedTrackRect = railEl?.getBoundingClientRect?.() || trackEl.getBoundingClientRect?.() || { left: 0, width: 400 };
        if (e?.pointerId !== undefined && captureTarget && typeof captureTarget.setPointerCapture === 'function') {
          try {
            captureTarget.setPointerCapture(e.pointerId);
            dragCaptureEl = captureTarget;
            dragPointerId = e.pointerId;
          } catch { }
        }
        const curEffS = state.meta.effectiveStartDate || axisDays[0];
        const curEffE = state.meta.effectiveEndDate || axisDays[maxIdx];
        dragOrigStart = Math.max(0, axisDays.indexOf(curEffS));
        dragOrigEnd = axisDays.indexOf(curEffE) >= 0 ? axisDays.indexOf(curEffE) : maxIdx;
        dragCurStart = dragOrigStart;
        dragCurEnd = dragOrigEnd;
        lastNotifiedPairKey = `${dragCurStart}:${dragCurEnd}`;
        dragAnchorIdx = clientXToIdx(clientX, cachedTrackRect);
        if (!dragWinBound) {
          dragWinBound = true;
          win?.addEventListener?.('pointermove', onMove, true);
          win?.addEventListener?.('pointerup', onUp, true);
          win?.addEventListener?.('pointercancel', onUp, true);
          activeGlobalListeners += 3;
        }
      };

      const onMove = (e) => {
        if (!dateDragging || !dragMode) return;
        if (dragPointerId !== null && e?.pointerId !== undefined && e.pointerId !== dragPointerId) return;
        e?.preventDefault?.();
        dragMoved = true;
        const idx = clientXToIdx(e.clientX, cachedTrackRect);
        let nextS = dragCurStart;
        let nextE = dragCurEnd;
        if (dragMode === 'start') {
          nextS = Math.max(0, Math.min(idx, dragCurEnd));
        } else if (dragMode === 'end') {
          nextE = Math.min(maxIdx, Math.max(idx, dragCurStart));
        } else if (dragMode === 'range') {
          const span = dragOrigEnd - dragOrigStart;
          const delta = idx - dragAnchorIdx;
          nextS = Math.max(0, Math.min(maxIdx - span, dragOrigStart + delta));
          nextE = nextS + span;
        }
        if (nextS !== dragCurStart || nextE !== dragCurEnd) {
          dragCurStart = nextS;
          dragCurEnd = nextE;
          scheduleDragVisualFrame();
        }
      };

      const onUp = (e) => {
        if (dragPointerId !== null && e?.pointerId !== undefined && e.pointerId !== dragPointerId) return;
        const wasDragging = dateDragging;
        const didMove = dragMoved;
        const finalStart = dragCurStart;
        const finalEnd = dragCurEnd;
        unbindDateWin();
        if (!wasDragging) return;
        dateDragging = false;
        dragMode = null;
        rootEl.classList.remove('is-dragging');
        if (didMove) {
          // 松手后执行唯一一次完整统计重算与全视图更新
          applyIdxPair(finalStart, finalEnd, false);
        }
      };

      const onStartDown = (e) => { e.stopPropagation?.(); beginDrag('start', e.clientX, e, hStart); };
      const onEndDown = (e) => { e.stopPropagation?.(); beginDrag('end', e.clientX, e, hEnd); };
      const onFillDown = (e) => { e.stopPropagation?.(); beginDrag('range', e.clientX, e, fillEl); };
      const onTrackDown = (e) => {
        if (e.target === hStart || e.target === hEnd || e.target === fillEl) return;
        const rect = railEl?.getBoundingClientRect?.() || trackEl.getBoundingClientRect?.() || { left: 0, width: 400 };
        const idx = clientXToIdx(e.clientX, rect);
        const curS = Math.max(0, axisDays.indexOf(state.meta.effectiveStartDate || axisDays[0]));
        const curE = axisDays.indexOf(state.meta.effectiveEndDate || axisDays[maxIdx]);
        const effCurE = curE >= 0 ? curE : maxIdx;
        if (Math.abs(idx - curS) <= Math.abs(idx - effCurE)) {
          applyIdxPair(idx, effCurE, false);
        } else {
          applyIdxPair(curS, idx, false);
        }
      };

      const onThumbKeyDown = (which) => (e) => {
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

      const onStartKey = onThumbKeyDown('start');
      const onEndKey = onThumbKeyDown('end');

      hStart.addEventListener('pointerdown', onStartDown);
      hEnd.addEventListener('pointerdown', onEndDown);
      fillEl?.addEventListener('pointerdown', onFillDown);
      trackEl.addEventListener('pointerdown', onTrackDown);
      hStart.addEventListener('keydown', onStartKey);
      hEnd.addEventListener('keydown', onEndKey);

      dateDragCleanup = () => {
        unbindDateWin();
        hStart.removeEventListener('pointerdown', onStartDown);
        hEnd.removeEventListener('pointerdown', onEndDown);
        fillEl?.removeEventListener('pointerdown', onFillDown);
        trackEl.removeEventListener('pointerdown', onTrackDown);
        hStart.removeEventListener('keydown', onStartKey);
        hEnd.removeEventListener('keydown', onEndKey);
      };
    }

    function renderDock() {
      const copy = getCopy();
      const retained = getSelectedWithRetained();
      const activeCount = retained.filter((x) => x.hasSample).length;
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
              <span class="ag-spd-dot" style="background:${m.color};"></span>
              <span style="cursor:${hasSample ? 'pointer' : 'default'};" ${hasSample ? `data-spd-act="baseline" data-val="${escHtml(m.id)}" title="${escHtml(copy.setBaselineTip)}"` : `title="${escHtml(copy.pickerZeroRetained)}"`}>${escHtml(formatModelFullLabel(m, copy))}${isBase ? ' · 1.00×' : ''}${escHtml(zeroTag)}</span>
              <button type="button" class="ag-spd-chip-x" data-spd-act="toggle-model" data-val="${escHtml(m.id)}" title="${escHtml(copy.removeModelTip)}">✕</button>
            </span>`;
        }).join('');

      dockEl.innerHTML = `
        <div class="ag-spd-dock-top">
          <div class="ag-spd-dock-actions ag-spd-hstrip" data-spd-hstrip="true">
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
            <button type="button" class="ag-spd-btn" data-spd-act="preset" data-val="featured">${escHtml(copy.presetFeatured)}</button>
            <button type="button" class="ag-spd-btn" data-spd-act="preset" data-val="family">${escHtml(copy.presetFamily)}</button>
            <button type="button" class="ag-spd-btn" data-spd-act="preset" data-val="high">${escHtml(copy.presetHigh)}</button>
            <button type="button" class="ag-spd-btn" data-spd-act="preset" data-val="all">${escHtml(copy.presetAll)} · ${totalAvail}</button>
            <button type="button" class="ag-spd-btn" data-spd-act="preset" data-val="clear" style="color:var(--spd-text-sec);">${escHtml(copy.presetClear)}</button>
          </div>
          <div class="ag-spd-dock-actions">
            <button type="button" class="ag-spd-btn" data-spd-act="open-lib">${escHtml(copy.openLibrary)} · ${totalAvail}</button>
          </div>
        </div>
        <div class="ag-spd-chips ag-spd-hstrip" data-spd-chips="true" data-spd-hstrip="true">${chipsHtml}</div>
      `;
      if (activePopoverType === 'picker' && activePopoverEl) {
        const nextTrig = dockEl.querySelector('[data-spd-picker-trigger]');
        if (nextTrig) activePopoverTrigger = nextTrig;
      }
      void activeCount;
    }

    /**
     * 首屏「本机实测速览」：直接回答测了哪些模型、谁出字快、谁先开始回答、各测了多少次。
     */
    function renderHeroOverview() {
      const copy = getCopy();
      const retained = getSelectedWithRetained();
      const activeRows = retained.filter((x) => x.hasSample).map((x) => {
        const st = getStats(x.model);
        const speedVal = st.tps.n > 0 ? pickDisplaySpeed(st) : null;
        const ttftVal = st.ttft.n > 0 ? pickStat(st.ttft, state.statMode) : null;
        return { model: x.model, hasSample: true, st, speedVal, ttftVal };
      });
      const zeroRows = retained.filter((x) => !x.hasSample).map((x) => ({
        model: x.model,
        hasSample: false,
        st: null,
        speedVal: null,
        ttftVal: null
      }));

      activeRows.sort((a, b) => {
        if (state.heroSort === 'ttft') {
          if (a.ttftVal === null && b.ttftVal === null) return b.st.totalCalls - a.st.totalCalls;
          if (a.ttftVal === null) return 1;
          if (b.ttftVal === null) return -1;
          return a.ttftVal - b.ttftVal;
        }
        if (state.heroSort === 'count') return b.st.totalCalls - a.st.totalCalls;
        if (state.heroSort === 'efficiency') return b.st.compositeScore - a.st.compositeScore;
        if (a.speedVal === null && b.speedVal === null) return b.st.totalCalls - a.st.totalCalls;
        if (a.speedVal === null) return 1;
        if (b.speedVal === null) return -1;
        return b.speedVal - a.speedVal;
      });

      const sortOptions = [
        { value: 'speed', label: copy.heroSortSpeed },
        { value: 'ttft', label: copy.heroSortTtft },
        { value: 'count', label: copy.heroSortCount },
        { value: 'efficiency', label: copy.heroSortEff }
      ];
      const sortLabel = sortOptions.find((o) => o.value === state.heroSort)?.label || copy.heroSortSpeed;

      const withSpeed = activeRows.filter((r) => r.speedVal !== null && r.speedVal > 0);
      const withTtft = activeRows.filter((r) => r.ttftVal !== null && r.ttftVal >= 0);
      const fastestSpeedRow = withSpeed.length ? withSpeed.reduce((best, r) => (r.speedVal > best.speedVal ? r : best), withSpeed[0]) : null;
      const fastestTtftRow = withTtft.length ? withTtft.reduce((best, r) => (r.ttftVal < best.ttftVal ? r : best), withTtft[0]) : null;
      const totalSelectedCalls = activeRows.reduce((s, r) => s + r.st.totalCalls, 0);

      const maxSpeedScale = Math.max(10, ...withSpeed.map((r) => r.speedVal)) * 1.1;
      const maxTtftScale = Math.max(1, ...withTtft.map((r) => r.ttftVal)) * 1.12;

      let bodyHtml = '';
      if (!state.models.length && !retained.length) {
        bodyHtml = emptyPoolHtml();
      } else if (!retained.length) {
        bodyHtml = emptyPoolHtml();
      } else {
        const singleHint = activeRows.length === 1
          ? `<div class="ag-spd-inset" data-spd-single-model-hint="true" style="padding:6px 10px; font-size:11px; color:var(--spd-text-sec);">${escHtml(copy.heroSingleModelHint)}</div>`
          : '';
        const scaleHead = `
          <div class="ag-spd-scale-head ag-spd-mono">
            <span>${escHtml(copy.scColModel)} · ${escHtml(copy.measuredTag)}</span>
            <div class="ag-spd-scale-ticks">
              <span>${escHtml(copy.heroMetricSpeed)} · 0</span>
              <span>${(maxSpeedScale / 2).toFixed(0)}</span>
              <span>${maxSpeedScale.toFixed(0)} ${escHtml(copy.unitTps)}</span>
            </div>
            <div class="ag-spd-scale-ticks">
              <span>${escHtml(copy.heroMetricTtft)} · 0</span>
              <span>${(maxTtftScale / 2).toFixed(1)}</span>
              <span>${maxTtftScale.toFixed(1)} ${escHtml(copy.unitSec)}</span>
            </div>
          </div>`;

        const rowsHtml = [...activeRows, ...zeroRows].map((r, idx) => {
          const fullLabel = formatModelFullLabel(r.model, copy);
          if (!r.hasSample) {
            return `
              <div class="ag-spd-hero-row is-zero" data-spd-hero-row="${escHtml(r.model.id)}">
                <div style="display:flex; align-items:center; gap:6px; min-width:0;">
                  <span class="ag-spd-dot" style="background:${r.model.color};"></span>
                  <div style="min-width:0;">
                    <div style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(fullLabel)}</div>
                    <div style="font-size:10px; color:var(--spd-text-muted);">${escHtml(copy.pickerZeroRetained)}</div>
                  </div>
                </div>
                <div class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-muted);">${escHtml(copy.pickerNoSample)}</div>
                <div class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-muted);">${escHtml(copy.pickerNoSample)}</div>
              </div>`;
          }
          const isBase = r.model.id === state.baselineId;
          const speedPct = r.speedVal !== null ? Math.min(100, (r.speedVal / maxSpeedScale) * 100) : 0;
          const ttftPct = r.ttftVal !== null ? Math.min(100, (r.ttftVal / maxTtftScale) * 100) : 0;
          const speedText = r.speedVal !== null ? `${r.speedVal.toFixed(1)} ${copy.unitTps}` : copy.noMetricSample;
          const ttftText = r.ttftVal !== null ? `${r.ttftVal.toFixed(2)} ${copy.unitSec}` : copy.noMetricSample;
          const sampleBreakdown = `${copy.heroCallsShort} ${r.st.totalCalls} · ${copy.heroSpeedN} ${r.st.speedN} ${copy.heroSamplesUnit} · ${copy.heroTtftN} ${r.st.ttftN} ${copy.heroSamplesUnit}`;
          return `
            <div class="ag-spd-hero-row ${isBase ? 'is-base' : ''}" data-spd-hero-row="${escHtml(r.model.id)}">
              <div style="display:flex; align-items:center; gap:6px; min-width:0; cursor:pointer;" data-spd-act="baseline" data-val="${escHtml(r.model.id)}" title="${escHtml(copy.setBaselineTip)}">
                <span class="ag-spd-mono" style="font-size:10.5px; font-weight:700; width:20px; color:${idx === 0 ? '#10B981' : 'var(--spd-text-muted)'};">#${idx + 1}</span>
                <span class="ag-spd-dot" style="background:${r.model.color};"></span>
                <div style="min-width:0;">
                  <div style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(fullLabel)}${isBase ? ' · 1.00×' : ''}</div>
                  <div class="ag-spd-mono" style="font-size:10px; color:var(--spd-text-muted);">${escHtml(sampleBreakdown)}</div>
                </div>
              </div>
              <div class="ag-spd-bar-box">
                <div class="ag-spd-bar-meta ag-spd-mono">
                  <span style="color:var(--spd-text-sec);">${escHtml(copy.heroMetricSpeed)}</span>
                  <strong style="color:${r.speedVal !== null ? 'var(--spd-text)' : 'var(--spd-text-muted)'};">${escHtml(speedText)}</strong>
                </div>
                <div class="ag-spd-bar-track" tabindex="0" role="img"
                  aria-label="${escHtml(`${fullLabel} ${copy.heroMetricSpeed} ${speedText}`)}"
                  data-spd-readout-bar="true"
                  data-scale-max="${maxSpeedScale.toFixed(2)}"
                  data-unit="${escHtml(copy.unitTps)}"
                  data-model-label="${escHtml(fullLabel)}"
                  data-metric-name="${escHtml(copy.heroMetricSpeed)}"
                  data-actual-text="${escHtml(speedText)}"
                  data-sample-text="${escHtml(`${copy.heroSpeedN} ${r.st.speedN} ${copy.heroSamplesUnit}`)}"
                  data-fill-pct="${speedPct.toFixed(1)}">
                  <div class="ag-spd-bar-grid"></div>
                  ${r.speedVal !== null ? `<div class="ag-spd-bar-fill" style="transform:scaleX(${(speedPct / 100).toFixed(4)}); background:${r.model.color};"></div>` : ''}
                  <div class="ag-spd-bar-cursor"></div>
                </div>
              </div>
              <div class="ag-spd-bar-box">
                <div class="ag-spd-bar-meta ag-spd-mono">
                  <span style="color:var(--spd-text-sec);">${escHtml(copy.heroMetricTtft)}</span>
                  <strong style="color:${r.ttftVal !== null ? 'var(--spd-text)' : 'var(--spd-text-muted)'};">${escHtml(ttftText)}</strong>
                </div>
                <div class="ag-spd-bar-track" tabindex="0" role="img"
                  aria-label="${escHtml(`${fullLabel} ${copy.heroMetricTtft} ${ttftText}`)}"
                  data-spd-readout-bar="true"
                  data-scale-max="${maxTtftScale.toFixed(2)}"
                  data-unit="${escHtml(copy.unitSec)}"
                  data-model-label="${escHtml(fullLabel)}"
                  data-metric-name="${escHtml(copy.heroMetricTtft)}"
                  data-actual-text="${escHtml(ttftText)}"
                  data-sample-text="${escHtml(`${copy.heroTtftN} ${r.st.ttftN} ${copy.heroSamplesUnit}`)}"
                  data-fill-pct="${ttftPct.toFixed(1)}">
                  <div class="ag-spd-bar-grid"></div>
                  ${r.ttftVal !== null ? `<div class="ag-spd-bar-fill" style="transform:scaleX(${(Math.max(r.ttftVal === 0 ? 2 : 0, ttftPct) / 100).toFixed(4)}); background:${r.model.color}; opacity:0.74;"></div>` : ''}
                  <div class="ag-spd-bar-cursor"></div>
                </div>
              </div>
            </div>`;
        }).join('');

        bodyHtml = `
          <div class="ag-spd-hero-kpis">
            <div class="ag-spd-hero-kpi">
              <span style="font-size:10px; color:var(--spd-text-muted);">${escHtml(copy.heroTitle)}</span>
              <strong class="ag-spd-mono" style="font-size:15px;">${activeRows.length} / ${state.models.length}</strong>
              <span style="font-size:10px; color:var(--spd-text-sec);">${escHtml(copy.measuredTag)}</span>
            </div>
            <div class="ag-spd-hero-kpi">
              <span style="font-size:10px; color:var(--spd-text-muted);">${escHtml(copy.heroMetricSpeed)}</span>
              <strong class="ag-spd-mono" style="font-size:15px; color:#10B981;">${fastestSpeedRow ? `${fastestSpeedRow.speedVal.toFixed(1)} ${escHtml(copy.unitTps)}` : escHtml(copy.noDataDash)}</strong>
              <span style="font-size:10px; color:var(--spd-text-sec); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${fastestSpeedRow ? escHtml(formatModelFullLabel(fastestSpeedRow.model, copy)) : escHtml(copy.noMetricSample)}</span>
            </div>
            <div class="ag-spd-hero-kpi">
              <span style="font-size:10px; color:var(--spd-text-muted);">${escHtml(copy.heroMetricTtft)}</span>
              <strong class="ag-spd-mono" style="font-size:15px; color:#38BDF8;">${fastestTtftRow ? `${fastestTtftRow.ttftVal.toFixed(2)} ${escHtml(copy.unitSec)}` : escHtml(copy.noDataDash)}</strong>
              <span style="font-size:10px; color:var(--spd-text-sec); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${fastestTtftRow ? escHtml(formatModelFullLabel(fastestTtftRow.model, copy)) : escHtml(copy.noMetricSample)}</span>
            </div>
            <div class="ag-spd-hero-kpi">
              <span style="font-size:10px; color:var(--spd-text-muted);">${escHtml(copy.heroCallsShort)}</span>
              <strong class="ag-spd-mono" style="font-size:15px;">${totalSelectedCalls}</strong>
              <span style="font-size:10px; color:var(--spd-text-sec);">${escHtml(copy.readoutInspectHint)}</span>
            </div>
          </div>
          ${singleHint}
          ${scaleHead}
          <div class="ag-spd-hero-list">${rowsHtml}</div>
          <div class="ag-spd-algo-foot">
            <div><span class="ag-spd-tag ag-spd-tag-measured">${escHtml(copy.measuredTag)}</span> ${escHtml(copy.heroAlgoNote)}</div>
            <div><span class="ag-spd-tag ag-spd-tag-est">${escHtml(copy.estTag)}</span> ${escHtml(copy.heroEstNote)}</div>
          </div>
        `;
      }

      heroEl.innerHTML = `
        <div class="ag-spd-hero-head">
          <div>
            <div style="font-size:12.5px; font-weight:700; color:var(--spd-text);">${escHtml(copy.heroTitle)}</div>
            <div style="font-size:10.5px; color:var(--spd-text-muted);">${escHtml(copy.heroSubtitle)}</div>
          </div>
          <div style="display:inline-flex; align-items:center; gap:6px;">
            <span style="font-size:10.5px; color:var(--spd-text-sec);">${escHtml(copy.heroSortLabel)}</span>
            ${renderStandardSelectTriggerHtml({
              act: 'select-opt',
              key: 'heroSort',
              value: state.heroSort,
              label: sortLabel,
              ariaLabel: copy.selectMetricAria,
              extraAttr: 'data-spd-hero-sort="true"'
            })}
          </div>
        </div>
        ${bodyHtml}
      `;

      const heroSortTrig = heroEl.querySelector('[data-spd-hero-sort]');
      if (heroSortTrig) {
        registerSelectTrigger(heroSortTrig, sortOptions, state.heroSort, (nextVal) => {
          state.heroSort = nextVal;
          renderHeroOverview();
          attachInteractiveBars();
        }, { align: 'right' });
      }
    }

    function renderDeepDiveShell() {
      const copy = getCopy();
      const activeGroupObj = VIEW_GROUPS.find((g) => g.id === state.group) || VIEW_GROUPS[0];
      const groupItems = VIEW_GROUPS.map((g) => ({ value: g.id, label: `${getGroupLabel(g.id, copy)} · ${g.views.length}` }));
      const viewItems = [];
      VIEW_GROUPS.forEach((g) => {
        viewItems.push({ isGroupHeader: true, label: getGroupLabel(g.id, copy) });
        g.views.forEach((vid) => viewItems.push({ value: vid, label: copy.views[vid] }));
      });

      const LAB_ICON_SVG = '<svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3h4"/><path d="M9 3v4.8L5.1 14.6A1.8 1.8 0 0 0 6.65 17h6.7a1.8 1.8 0 0 0 1.55-2.4L11 7.8V3"/><path d="M7.2 12.2h5.6"/></svg>';
      const CTA_CARET_SVG = '<svg class="ag-spd-deep-cta-caret" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.25 6.25L8 10L11.75 6.25"/></svg>';

      deepShellEl.innerHTML = `
        <div class="ag-spd-deep-bar">
          <div class="ag-spd-deep-lead">
            <span class="ag-spd-deep-icon" aria-hidden="true">${LAB_ICON_SVG}</span>
            <div class="ag-spd-deep-copy">
              <div class="ag-spd-deep-title-row">
                <strong style="font-size:12.5px; color:var(--spd-text);">${escHtml(copy.deepDiveTitle)}</strong>
                <span class="ag-spd-basis-pill ag-spd-mono">${ALL_VIEW_IDS.length} · ${escHtml(copy.views[state.view] || '')}</span>
              </div>
              <span class="ag-spd-deep-desc">${escHtml(copy.deepDiveDesc || '')}</span>
            </div>
          </div>
          <button type="button" class="ag-spd-btn ag-spd-btn-accent ag-spd-deep-cta" data-spd-act="toggle-deep-dive" aria-expanded="${state.deepDiveOpen ? 'true' : 'false'}">
            <span>${escHtml(state.deepDiveOpen ? copy.deepDiveCollapse : copy.deepDiveExpand)}</span>
            ${CTA_CARET_SVG}
          </button>
        </div>
        ${state.deepDiveOpen ? `
          <div class="ag-spd-nav-wide" data-spd-nav-wide="true">
            <div class="ag-spd-group-row ag-spd-hstrip" role="tablist" data-spd-hstrip="true" aria-label="${escHtml(copy.groupSelectAria)}">
              ${VIEW_GROUPS.map((g) => `
                <button type="button" class="ag-spd-group-pill ${g.id === state.group ? 'is-active' : ''}"
                  data-spd-act="group" data-val="${g.id}" aria-pressed="${g.id === state.group ? 'true' : 'false'}">
                  <span>${escHtml(getGroupLabel(g.id, copy))}</span>
                  <span class="ag-spd-mono" style="font-size:10px; opacity:0.8;">${g.views.length}</span>
                </button>`).join('')}
            </div>
            <div class="ag-spd-subview-row ag-spd-hstrip" role="tablist" data-spd-hstrip="true" aria-label="${escHtml(copy.viewSelectAria)}">
              ${activeGroupObj.views.map((vid) => `
                <button type="button" class="ag-spd-view-tab ${vid === state.view ? 'is-active' : ''}"
                  data-spd-act="view" data-val="${vid}" aria-selected="${vid === state.view ? 'true' : 'false'}">
                  ${escHtml(copy.views[vid])}
                </button>`).join('')}
            </div>
          </div>
          <div class="ag-spd-nav-compact" data-spd-nav-compact="true">
            ${renderStandardSelectTriggerHtml({
              act: 'group-select',
              value: state.group,
              label: `${getGroupLabel(state.group, copy)} · ${activeGroupObj.views.length}`,
              ariaLabel: copy.groupSelectAria
            })}
            ${renderStandardSelectTriggerHtml({
              act: 'view-select',
              value: state.view,
              label: copy.views[state.view] || state.view,
              ariaLabel: copy.viewSelectAria
            })}
          </div>
        ` : ''}
      `;

      if (state.deepDiveOpen) {
        const gTrig = deepShellEl.querySelector('[data-spd-act="group-select"]');
        const vTrig = deepShellEl.querySelector('[data-spd-act="view-select"]');
        if (gTrig) registerSelectTrigger(gTrig, groupItems, state.group, (val) => setGroup(val));
        if (vTrig) registerSelectTrigger(vTrig, viewItems, state.view, (val) => setView(val));
      }
    }

    function attachInteractiveBars() {
      clearStripCleanups();
      clearReadoutCleanups();
      rootEl.querySelectorAll('[data-spd-hstrip]').forEach((el) => bindDragScrollStrip(el));
      rootEl.querySelectorAll('[data-spd-readout-bar]').forEach((el) => bindReadoutBar(el));
    }

    function renderLibraryModal() {
      if (!libBackdropEl || !libBoxEl) return;
      libBackdropEl.classList.toggle('is-open', state.libOpen);
      if (!state.libOpen) return;
      const copy = getCopy();
      const q = String(state.libSearch || '').trim().toLowerCase();
      const filtered = state.models.filter((m) => !q || formatModelFullLabel(m, copy).toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
      const insuffFiltered = state.insufficientModels.filter((m) => !q || formatModelFullLabel(m, copy).toLowerCase().includes(q));

      const rowsHtml = filtered.map((m) => {
        const checked = state.selectedIds.includes(m.id);
        const isBase = state.baselineId === m.id;
        const st = getStats(m);
        return `
          <div class="ag-spd-inset" style="padding:8px 10px; display:flex; align-items:center; justify-content:space-between; gap:10px; border-color:${checked ? 'var(--spd-border-hover)' : 'var(--spd-border)'};">
            <label style="display:flex; align-items:center; gap:8px; cursor:pointer; flex:1; min-width:0;">
              <input type="checkbox" ${checked ? 'checked' : ''} data-spd-act="toggle-model" data-val="${escHtml(m.id)}" style="accent-color:#10B981; cursor:pointer;" />
              <span class="ag-spd-dot" style="background:${m.color};"></span>
              <span style="font-weight:600; font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(formatModelFullLabel(m, copy))}</span>
            </label>
            <div class="ag-spd-mono" style="display:flex; align-items:center; gap:10px; font-size:11px; color:var(--spd-text-sec); flex-shrink:0;">
              <span>${st.tps.p50.toFixed(1)} ${escHtml(copy.unitTps)}</span>
              <span>TTFT ${st.ttft.p50.toFixed(1)}${escHtml(copy.unitSec)}</span>
              <span>n=${st.displayN}</span>
              <button type="button" class="ag-spd-btn" style="padding:2px 6px; font-size:10.5px; ${isBase ? 'border-color:#10B981; color:#10B981;' : ''}" data-spd-act="baseline" data-val="${escHtml(m.id)}" title="${escHtml(copy.setBaselineTip)}">1.00×</button>
            </div>
          </div>`;
      }).join('');

      const insuffHtml = insuffFiltered.map((m) => `
        <div class="ag-spd-inset" style="padding:7px 10px; display:flex; align-items:center; justify-content:space-between; gap:10px; opacity:0.65;">
          <span style="font-size:11.5px; color:var(--spd-text-sec);">${escHtml(formatModelFullLabel(m, copy))}</span>
          <span class="ag-spd-mono" style="font-size:10.5px; color:#F97316;">${escHtml(copy.insufficientFieldBadge)} · ${m.totalCalls} ${escHtml(copy.unitTimes)}</span>
        </div>`).join('');

      libBoxEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <div>
            <div style="font-weight:700; font-size:14px;">${escHtml(copy.libTitle)}</div>
            <div style="font-size:11px; color:var(--spd-text-sec);">${escHtml(copy.libDesc)}</div>
          </div>
          <button type="button" class="ag-spd-btn" data-spd-act="close-lib">✕</button>
        </div>
        <input class="ag-spd-input" data-spd-lib-search="true" value="${escHtml(state.libSearch)}" placeholder="${escHtml(copy.libSearchPlaceholder)}" />
        <div style="overflow-y:auto; max-height:50vh; display:flex; flex-direction:column; gap:5px;">
          ${rowsHtml || `<div style="padding:18px; text-align:center; color:var(--spd-text-muted); font-size:12px;">${escHtml(copy.libNoMatch)}</div>`}
          ${insuffHtml}
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; padding-top:6px; border-top:1px solid var(--spd-border);">
          <span class="ag-spd-mono" style="font-size:11px; color:var(--spd-text-sec);">${escHtml(formatTemplate(copy.libSummaryFmt, { sel: state.selectedIds.length, total: state.models.length }))}</span>
          <button type="button" class="ag-spd-btn ag-spd-btn-accent" data-spd-act="close-lib">${escHtml(copy.libDone)}</button>
        </div>
      `;
    }

    /* ========================================================================
       视图 1：二维体感象限
       ======================================================================== */
    function renderQuadrant() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const rows = sel.map((m) => {
        const st = getStats(m);
        return {
          m,
          st,
          x: pickStat(st.ttft, state.statMode),
          y: pickDisplaySpeed(st)
        };
      });

      const base = rows.find((r) => r.m.id === state.baselineId) || rows[0];
      const maxX = Math.max(4, ...rows.map((r) => Math.max(r.x, r.st.ttft.p75))) * 1.18;
      const maxY = Math.max(40, ...rows.map((r) => Math.max(r.y, r.st.tps.p75))) * 1.15;
      const midX = Math.min(maxX * 0.45, Math.max(1.5, quantile(rows.map((r) => r.x).sort((a, b) => a - b), 0.5)));
      const midY = Math.max(20, quantile(rows.map((r) => r.y).sort((a, b) => a - b), 0.5));

      const W = 820;
      const H = 440;
      const pad = { t: 26, r: 28, b: 44, l: 56 };
      const pW = W - pad.l - pad.r;
      const pH = H - pad.t - pad.b;
      const sx = (v) => pad.l + (Math.max(0, v) / Math.max(1e-6, maxX)) * pW;
      const sy = (v) => pad.t + pH - (Math.max(0, v) / Math.max(1e-6, maxY)) * pH;
      const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxX);
      const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxY);

      let famSvg = '';
      if (state.quadShowFamily) {
        const families = [...new Set(rows.map((r) => r.m.familySlug))];
        for (const fam of families) {
          const pts = TIER_ORDER.map((t) => rows.find((r) => r.m.familySlug === fam && r.m.tierKey === t)).filter(Boolean);
          if (pts.length >= 2) {
            const poly = pts.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
            famSvg += `<polyline points="${poly}" fill="none" stroke="${pts[0].m.color}" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.55" />`;
          }
        }
      }

      // 二维气泡标签防碰撞排布（避免近邻点或靠右点叠字出界）
      const placedLabels = [];
      const overlapsPlaced = (bx, by, bw, bh) => placedLabels.some(
        (p) => bx < p.x + p.w + 4 && bx + bw + 4 > p.x && by < p.y + p.h + 2 && by + bh + 2 > p.y
      );
      const ptsSvg = rows.map((r) => {
        const cx = sx(r.x);
        const cy = sy(r.y);
        const isBase = r.m.id === base.m.id;
        const rad = Math.max(6, Math.min(13, 4.8 + Math.log10(Math.max(2, r.st.displayN)) * 2.4));
        const labelTxt = formatModelShortLabel(r.m, copy);
        const estW = Math.max(48, labelTxt.length * 6.4);
        const estH = 13;
        const maxRight = pad.l + pW - 4;
        const preferLeft = (cx + rad + 5 + estW) > maxRight;
        const candidates = preferLeft
          ? [
              { lx: cx - rad - 5, ly: cy + 3.5, anchor: 'end' },
              { lx: cx - rad - 5, ly: cy - 11, anchor: 'end' },
              { lx: cx - rad - 5, ly: cy + 17, anchor: 'end' },
              { lx: cx + rad + 5, ly: cy - 11, anchor: 'start' },
              { lx: cx - rad - 5, ly: cy - 24, anchor: 'end' },
              { lx: cx - rad - 5, ly: cy + 30, anchor: 'end' }
            ]
          : [
              { lx: cx + rad + 5, ly: cy + 3.5, anchor: 'start' },
              { lx: cx + rad + 5, ly: cy - 11, anchor: 'start' },
              { lx: cx + rad + 5, ly: cy + 17, anchor: 'start' },
              { lx: cx - rad - 5, ly: cy + 3.5, anchor: 'end' },
              { lx: cx + rad + 5, ly: cy - 24, anchor: 'start' },
              { lx: cx + rad + 5, ly: cy + 30, anchor: 'start' }
            ];
        let picked = candidates[0];
        for (const cand of candidates) {
          const bx = cand.anchor === 'end' ? cand.lx - estW : cand.lx;
          const by = cand.ly - estH + 2;
          if (bx < pad.l + 2 || bx + estW > maxRight + 6 || by < pad.t + 4 || by + estH > pad.t + pH - 2) continue;
          if (!overlapsPlaced(bx, by, estW, estH)) {
            picked = cand;
            break;
          }
        }
        const finalBx = picked.anchor === 'end' ? picked.lx - estW : picked.lx;
        placedLabels.push({ x: finalBx, y: picked.ly - estH + 2, w: estW, h: estH });
        const errSvg = (state.quadShowError && r.st.displayN >= 2) ? `
          <line x1="${sx(r.st.ttft.p25).toFixed(1)}" y1="${cy.toFixed(1)}" x2="${sx(r.st.ttft.p75).toFixed(1)}" y2="${cy.toFixed(1)}" stroke="${r.m.color}" stroke-width="1.4" opacity="0.45" />
          <line x1="${cx.toFixed(1)}" y1="${sy(r.st.tps.p25).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${sy(r.st.tps.p75).toFixed(1)}" stroke="${r.m.color}" stroke-width="1.4" opacity="0.45" />
        ` : '';
        const tipHtml = `<div style="font-weight:700; margin-bottom:4px;">${escHtml(formatModelFullLabel(r.m, copy))}</div><div class="ag-spd-mono" style="font-size:11px; color:var(--spd-text-sec);">P50 ${r.st.tps.p50.toFixed(1)} ${escHtml(copy.unitTps)} · IQR ${r.st.tps.p25.toFixed(1)}–${r.st.tps.p75.toFixed(1)}<br/>TTFT ${r.st.ttft.p50.toFixed(2)}${escHtml(copy.unitSec)} · P90 ${r.st.ttft.p90.toFixed(1)}${escHtml(copy.unitSec)}<br/>500 ${escHtml(copy.unitTok)} ${r.st.total500.p50.toFixed(1)}${escHtml(copy.unitSec)} · n=${r.st.displayN}</div>`;
        return `
          <g style="cursor:pointer;" data-spd-act="baseline" data-val="${escHtml(r.m.id)}" data-spd-tip="${escHtml(tipHtml)}">
            ${errSvg}
            ${isBase ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(rad + 5).toFixed(1)}" fill="none" stroke="#10B981" stroke-width="1.6" stroke-dasharray="3 2" />` : ''}
            <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rad.toFixed(1)}" fill="${r.m.color}" fill-opacity="0.88" stroke="var(--spd-plot)" stroke-width="1.6" />
            <text x="${picked.lx.toFixed(1)}" y="${picked.ly.toFixed(1)}" text-anchor="${picked.anchor}" font-size="10.5" font-weight="${isBase ? 700 : 500}" fill="var(--spd-text)">${escHtml(labelTxt)}</text>
          </g>`;
      }).join('');

      const ranked = [...rows].sort((a, b) => a.st.total500.p50 - b.st.total500.p50);

      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="quadrant">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <label class="ag-spd-check"><input type="checkbox" ${state.quadShowError ? 'checked' : ''} data-spd-act="toggle-opt" data-val="quadShowError" /> ${escHtml(copy.quadShowError)}</label>
              <label class="ag-spd-check"><input type="checkbox" ${state.quadShowFamily ? 'checked' : ''} data-spd-act="toggle-opt" data-val="quadShowFamily" /> ${escHtml(copy.quadShowFamily)}</label>
            </div>
            <div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.quadHint)}</div>
          </div>
          <div class="ag-spd-split">
            <div class="ag-spd-plot">
              <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">
                <rect x="${pad.l}" y="${pad.t}" width="${Math.max(0, sx(midX) - pad.l)}" height="${Math.max(0, sy(midY) - pad.t)}" fill="#10B981" fill-opacity="0.06" />
                ${yTicks.map((v) => `
                  <line x1="${pad.l}" y1="${sy(v).toFixed(1)}" x2="${pad.l + pW}" y2="${sy(v).toFixed(1)}" stroke="var(--spd-grid)" />
                  <text x="${pad.l - 8}" y="${(sy(v) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${Math.round(v)}</text>
                `).join('')}
                ${xTicks.map((v) => `
                  <line x1="${sx(v).toFixed(1)}" y1="${pad.t}" x2="${sx(v).toFixed(1)}" y2="${pad.t + pH}" stroke="var(--spd-grid)" />
                  <text x="${sx(v).toFixed(1)}" y="${H - 16}" text-anchor="middle" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${v.toFixed(1)}s</text>
                `).join('')}
                <line x1="${sx(midX).toFixed(1)}" y1="${pad.t}" x2="${sx(midX).toFixed(1)}" y2="${pad.t + pH}" stroke="var(--spd-border-strong)" stroke-dasharray="4 4" opacity="0.6" />
                <line x1="${pad.l}" y1="${sy(midY).toFixed(1)}" x2="${pad.l + pW}" y2="${sy(midY).toFixed(1)}" stroke="var(--spd-border-strong)" stroke-dasharray="4 4" opacity="0.6" />
                <text x="${pad.l + 10}" y="${pad.t + 16}" font-size="10.5" font-weight="600" fill="#10B981" opacity="0.88">${escHtml(copy.quadSweetSpot)}</text>
                <text x="${pad.l + pW - 10}" y="${pad.t + 16}" text-anchor="end" font-size="10.5" fill="var(--spd-text-muted)">${escHtml(copy.quadWarmFast)}</text>
                <text x="${pad.l + 10}" y="${pad.t + pH - 8}" font-size="10.5" fill="var(--spd-text-muted)">${escHtml(copy.quadLight)}</text>
                <text x="${pad.l + pW - 10}" y="${pad.t + pH - 8}" text-anchor="end" font-size="10.5" fill="#F97316" opacity="0.8">${escHtml(copy.quadSlow)}</text>
                ${famSvg}
                ${ptsSvg}
                <text x="${pad.l + pW / 2}" y="${H - 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)">${escHtml(copy.quadAxisX)}</text>
                <text x="15" y="${pad.t + pH / 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)" transform="rotate(-90 15 ${pad.t + pH / 2})">${escHtml(copy.quadAxisY)}</text>
              </svg>
            </div>
            <div class="ag-spd-card" style="padding:12px; display:flex; flex-direction:column; gap:8px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span style="font-weight:700; font-size:12.5px;">${escHtml(copy.quadSideTitle)}</span>
                <span class="ag-spd-mono" style="font-size:10.5px; color:#10B981;">${escHtml(copy.quadBaseTag)} ${escHtml(formatModelShortLabel(base.m, copy))}</span>
              </div>
              <div style="display:flex; flex-direction:column; gap:6px; max-height:385px; overflow-y:auto;">
                ${ranked.map((r) => {
                  const isBase = r.m.id === base.m.id;
                  const mult = r.y / Math.max(0.1, base.y);
                  return `
                    <div class="ag-spd-inset" style="padding:7px 9px; cursor:pointer; border-color:${isBase ? '#10B981' : 'var(--spd-border)'};" data-spd-act="baseline" data-val="${escHtml(r.m.id)}">
                      <div style="display:flex; justify-content:space-between; font-size:11.5px; margin-bottom:2px;">
                        <span style="display:flex; align-items:center; gap:5px; font-weight:600;"><span class="ag-spd-dot" style="background:${r.m.color};"></span>${escHtml(formatModelShortLabel(r.m, copy))}</span>
                        <span class="ag-spd-mono" style="font-weight:700; color:${isBase ? '#10B981' : (mult >= 1 ? '#10B981' : '#F97316')};">${isBase ? '1.00×' : `${mult.toFixed(2)}×`}</span>
                      </div>
                      <div class="ag-spd-mono" style="display:flex; justify-content:space-between; font-size:10px; color:var(--spd-text-sec);">
                        <span>${r.y.toFixed(1)} ${escHtml(copy.unitTps)} · TTFT ${r.x.toFixed(1)}${escHtml(copy.unitSec)}</span>
                        <span>n=${r.st.displayN} · <span style="color:${r.st.stability.color};">${escHtml(r.st.stability.text)}</span></span>
                      </div>
                    </div>`;
                }).join('')}
              </div>
            </div>
          </div>
        </div>`;
    }

    /* ========================================================================
       视图 2：样本分布解剖
       ======================================================================== */
    function renderBeeswarm() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const metric = state.beeMetric;
      const unit = metric === 'tps' ? copy.unitTps : copy.unitSec;
      const rows = sel.map((m) => {
        const st = getStats(m);
        const vals = st.active.map((s) => sampleMetricValue(s, metric, state.rateMode)).filter((v) => v !== null && Number.isFinite(v));
        const stat = metric === 'ttft' ? st.ttft : (metric === 'total500' ? st.total500 : st.tps);
        return { m, st, vals, stat };
      });

      const allVals = rows.flatMap((r) => r.vals).filter((v) => Number.isFinite(v));
      const rawMin = allVals.length ? Math.min(...allVals) : 0;
      const rawMax = allVals.length ? Math.max(...allVals) : 10;
      const minX = Math.max(0, rawMin * 0.88);
      const maxX = Math.max(minX + 1, rawMax * 1.08);
      const rowH = 54;
      const pad = { t: 22, r: 28, b: 36, l: 175 };
      const W = 820;
      const H = Math.max(220, pad.t + rows.length * rowH + pad.b);
      const pW = W - pad.l - pad.r;
      const sx = (v) => pad.l + ((v - minX) / Math.max(1e-6, maxX - minX)) * pW;
      const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => minX + f * (maxX - minX));

      const focusRow = rows.find((r) => r.m.id === state.beeFocusId) || rows[0];
      const rowsSvg = rows.map((r, idx) => {
        const cy = pad.t + idx * rowH + rowH / 2;
        const isFocus = r.m.id === focusRow.m.id;
        const rand = mulberry32((idx + 11) * 4099);
        const dots = r.vals.slice(0, 90).map((v) => {
          const jitter = (rand() - 0.5) * 24;
          return `<circle cx="${sx(v).toFixed(1)}" cy="${(cy + jitter).toFixed(1)}" r="2.5" fill="${r.m.color}" fill-opacity="0.48" />`;
        }).join('');
        const x10 = sx(r.stat.p10);
        const x25 = sx(r.stat.p25);
        const x50 = sx(r.stat.p50);
        const x75 = sx(r.stat.p75);
        const x90 = sx(r.stat.p90);
        return `
          <g style="cursor:pointer;" data-spd-act="bee-focus" data-val="${escHtml(r.m.id)}">
            <rect x="4" y="${cy - rowH / 2 + 3}" width="${W - 8}" height="${rowH - 6}" rx="6" fill="${isFocus ? 'rgba(16,185,129,0.08)' : 'transparent'}" stroke="${isFocus ? 'rgba(16,185,129,0.4)' : 'transparent'}" />
            <line x1="${pad.l}" y1="${cy}" x2="${pad.l + pW}" y2="${cy}" stroke="var(--spd-grid)" />
            <circle cx="16" cy="${cy}" r="4" fill="${r.m.color}" />
            <text x="26" y="${cy - 1}" font-size="11" font-weight="${isFocus ? 700 : 500}" fill="var(--spd-text)">${escHtml(formatModelShortLabel(r.m, copy))}</text>
            <text x="26" y="${cy + 12}" font-size="9.5" fill="var(--spd-text-muted)" class="ag-spd-mono">P50 ${r.stat.p50.toFixed(1)} ${escHtml(unit)} · n=${r.st.displayN}</text>
            ${dots}
            <line x1="${x10.toFixed(1)}" y1="${cy}" x2="${x90.toFixed(1)}" y2="${cy}" stroke="${r.m.color}" stroke-width="1.5" opacity="0.85" />
            <line x1="${x10.toFixed(1)}" y1="${cy - 5}" x2="${x10.toFixed(1)}" y2="${cy + 5}" stroke="${r.m.color}" stroke-width="1.5" />
            <line x1="${x90.toFixed(1)}" y1="${cy - 5}" x2="${x90.toFixed(1)}" y2="${cy + 5}" stroke="${r.m.color}" stroke-width="1.5" />
            <rect x="${x25.toFixed(1)}" y="${cy - 9}" width="${Math.max(3, x75 - x25).toFixed(1)}" height="18" rx="3" fill="${r.m.color}" fill-opacity="0.28" stroke="${r.m.color}" stroke-width="1.5" />
            <line x1="${x50.toFixed(1)}" y1="${cy - 11}" x2="${x50.toFixed(1)}" y2="${cy + 11}" stroke="var(--spd-text)" stroke-width="2.2" />
          </g>`;
      }).join('');

      const srcSummary = `${copy.basisTopLevel} ${focusRow.m.topLevelCount} · ${copy.basisArchive} ${focusRow.m.archiveCount}`;
      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="beeswarm">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <div class="ag-spd-seg">
                <button type="button" class="ag-spd-seg-btn ${metric === 'tps' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="beeMetric" data-val="tps">${escHtml(copy.beeMetricTps)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'ttft' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="beeMetric" data-val="ttft">${escHtml(copy.beeMetricTtft)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'total500' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="beeMetric" data-val="total500">${escHtml(copy.beeMetricTotal500)}</button>
              </div>
            </div>
            <div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.beeHint)}</div>
          </div>
          <div class="ag-spd-split">
            <div class="ag-spd-plot" style="max-height:520px; overflow-y:auto;">
              <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">
                ${xTicks.map((v) => `
                  <line x1="${sx(v).toFixed(1)}" y1="${pad.t}" x2="${sx(v).toFixed(1)}" y2="${H - pad.b}" stroke="var(--spd-grid)" />
                  <text x="${sx(v).toFixed(1)}" y="${H - 14}" text-anchor="middle" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${v.toFixed(1)} ${escHtml(unit)}</text>
                `).join('')}
                ${rowsSvg}
              </svg>
            </div>
            <div class="ag-spd-card" style="padding:12px; display:flex; flex-direction:column; gap:10px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span style="font-weight:700; font-size:12.5px; display:flex; align-items:center; gap:6px;">
                  <span class="ag-spd-dot" style="background:${focusRow.m.color};"></span>${escHtml(formatModelShortLabel(focusRow.m, copy))}
                </span>
                <span class="ag-spd-mono" style="font-size:10.5px; padding:1px 6px; border-radius:4px; background:var(--spd-inset); color:${focusRow.st.stability.color};">${escHtml(focusRow.st.stability.text)}</span>
              </div>
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;" class="ag-spd-mono">
                ${[
                  [copy.beeP50, `${focusRow.stat.p50.toFixed(2)} ${unit}`],
                  [copy.beeMean, `${focusRow.stat.mean.toFixed(2)} ${unit}`],
                  [copy.beeP10P90, `${focusRow.stat.p10.toFixed(1)} / ${focusRow.stat.p90.toFixed(1)}`],
                  [copy.beeP99, `${focusRow.stat.p99.toFixed(2)} ${unit}`],
                  [copy.beeSd, `±${focusRow.stat.sd.toFixed(2)}`],
                  [copy.beeCount, `${focusRow.st.displayN}`]
                ].map(([k, v]) => `
                  <div class="ag-spd-inset" style="padding:7px 8px;">
                    <div style="font-size:10px; color:var(--spd-text-muted);">${escHtml(k)}</div>
                    <div style="font-size:12px; font-weight:700; margin-top:2px;">${escHtml(v)}</div>
                  </div>`).join('')}
              </div>
              <div style="border-top:1px solid var(--spd-border); padding-top:9px; display:flex; flex-direction:column; gap:5px;">
                <div style="font-size:11px; font-weight:600; color:var(--spd-text-sec);">${escHtml(copy.beeBreakdownTitle)}</div>
                <div class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-sec); display:flex; flex-direction:column; gap:3px;">
                  <div>${escHtml(copy.beeAvgGen)} · <strong style="color:var(--spd-text);">${focusRow.st.genSec.n ? `${focusRow.st.genSec.p50.toFixed(2)} ${copy.unitSec}` : copy.noDataDash}</strong></div>
                  <div>${escHtml(copy.beeAvgDur)} · <strong style="color:var(--spd-text);">${focusRow.st.durationSec.n ? `${focusRow.st.durationSec.p50.toFixed(2)} ${copy.unitSec}` : copy.noDataDash}</strong></div>
                  <div>${escHtml(copy.beeAvgOut)} · <strong style="color:var(--spd-text);">${focusRow.st.outputTokens.n ? `${Math.round(focusRow.st.outputTokens.p50)} ${copy.unitTok}` : copy.noDataDash}</strong> · ${escHtml(copy.beeThinkRatio)} ${focusRow.st.thinkRatioPct}%</div>
                  <div>${escHtml(copy.beeSourceMix)} · <strong style="color:var(--spd-text);">${escHtml(srcSummary)}</strong></div>
                </div>
              </div>
            </div>
          </div>
        </div>`;
    }

    /* ========================================================================
       视图 3：密度山脊瀑布
       ======================================================================== */
    function renderRidgeline() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const metric = state.ridgeMetric;
      const unit = metric === 'tps' ? copy.unitTps : copy.unitSec;
      const rows = sel.map((m) => {
        const st = getStats(m);
        const vals = st.active.map((s) => sampleMetricValue(s, metric, state.rateMode)).filter((v) => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
        return { m, st, vals };
      });

      const allVals = rows.flatMap((r) => r.vals).filter((v) => Number.isFinite(v));
      const minX = Math.max(0, (allVals.length ? Math.min(...allVals) : 0) * 0.85);
      const maxX = Math.max(minX + 1, (allVals.length ? Math.max(...allVals) : 10) * 1.1);
      const W = 940;
      const stepH = 52;
      const ridgeAmp = 54;
      const pad = { t: 44, r: 126, b: 38, l: 175 };
      const H = Math.max(240, pad.t + rows.length * stepH + pad.b);
      const pW = W - pad.l - pad.r;
      const sx = (v) => pad.l + ((v - minX) / Math.max(1e-6, maxX - minX)) * pW;
      const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => minX + f * (maxX - minX));

      const ridgeSvg = rows.map((r, idx) => {
        const baseY = pad.t + (idx + 1) * stepH;
        const kde = computeKDE(r.vals, minX, maxX, 60);
        const areaPts = [
          `${pad.l.toFixed(1)},${baseY.toFixed(1)}`,
          ...kde.xs.map((x, i) => `${sx(x).toFixed(1)},${(baseY - (kde.ys[i] / kde.maxY) * ridgeAmp).toFixed(1)}`),
          `${(pad.l + pW).toFixed(1)},${baseY.toFixed(1)}`
        ].join(' ');
        const linePts = kde.xs.map((x, i) => `${sx(x).toFixed(1)},${(baseY - (kde.ys[i] / kde.maxY) * ridgeAmp).toFixed(1)}`).join(' ');
        const med = quantile(r.vals, 0.5);
        return `
          <g>
            <line x1="${pad.l}" y1="${baseY}" x2="${pad.l + pW}" y2="${baseY}" stroke="var(--spd-grid)" />
            <polygon points="${areaPts}" fill="${r.m.color}" fill-opacity="0.22" />
            <polyline points="${linePts}" fill="none" stroke="${r.m.color}" stroke-width="2" />
            <line x1="${sx(med).toFixed(1)}" y1="${baseY}" x2="${sx(med).toFixed(1)}" y2="${baseY - 22}" stroke="var(--spd-text)" stroke-width="1.4" stroke-dasharray="2 2" />
            <circle cx="16" cy="${baseY - 8}" r="4" fill="${r.m.color}" />
            <text x="26" y="${baseY - 4}" font-size="11" font-weight="600" fill="var(--spd-text)">${escHtml(formatModelShortLabel(r.m, copy))}</text>
            ${r.st.isBimodal && metric === 'tps' ? `<rect x="26" y="${baseY + 2}" width="84" height="14" rx="3" fill="rgba(225,29,116,0.18)" /><text x="68" y="${baseY + 12}" text-anchor="middle" font-size="9" font-weight="600" fill="#E11D74">${escHtml(copy.ridgeBimodalBadge)}</text>` : ''}
            <text data-spd-ridge-pct="${idx}" x="${pad.l + pW + 10}" y="${baseY - 4}" font-size="10.5" fill="var(--spd-text-sec)" class="ag-spd-mono">P50 ${med.toFixed(1)} ${escHtml(unit)}</text>
          </g>`;
      }).join('');

      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="ridgeline">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <div class="ag-spd-seg">
                <button type="button" class="ag-spd-seg-btn ${metric === 'tps' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="ridgeMetric" data-val="tps">${escHtml(copy.ridgeMetricTps)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'ttft' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="ridgeMetric" data-val="ttft">${escHtml(copy.ridgeMetricTtft)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'total500' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="ridgeMetric" data-val="total500">${escHtml(copy.ridgeMetricTotal500)}</button>
              </div>
              <span data-spd-ridge-readout="true" class="ag-spd-mono" style="font-size:11px; color:var(--spd-text-sec);">${escHtml(copy.ridgePrompt)}</span>
            </div>
            <div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.ridgeHint)}</div>
          </div>
          <div class="ag-spd-plot" style="max-height:560px; overflow-y:auto;">
            <svg data-spd-ridge-svg="true" viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block; cursor:crosshair;">
              ${xTicks.map((v) => `
                <line x1="${sx(v).toFixed(1)}" y1="${pad.t - 10}" x2="${sx(v).toFixed(1)}" y2="${H - pad.b}" stroke="var(--spd-grid)" />
                <text x="${sx(v).toFixed(1)}" y="${H - 14}" text-anchor="middle" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${v.toFixed(1)} ${escHtml(unit)}</text>
              `).join('')}
              ${ridgeSvg}
              <line data-spd-ridge-cursor="true" x1="${pad.l}" y1="${pad.t - 12}" x2="${pad.l}" y2="${H - pad.b}" stroke="#10B981" stroke-width="1.4" stroke-dasharray="4 3" opacity="0" />
            </svg>
          </div>
        </div>`;

      const svgEl = wsEl.querySelector('[data-spd-ridge-svg]');
      const curEl = wsEl.querySelector('[data-spd-ridge-cursor]');
      const roEl = wsEl.querySelector('[data-spd-ridge-readout]');
      if (svgEl && curEl) {
        svgEl.addEventListener('mousemove', (e) => {
          const rect = svgEl.getBoundingClientRect ? svgEl.getBoundingClientRect() : { left: 0, width: W };
          const rw = rect.width > 0 ? rect.width : W;
          const svgX = ((e.clientX - rect.left) / rw) * W;
          const clampedX = Math.max(pad.l, Math.min(pad.l + pW, svgX));
          const val = minX + ((clampedX - pad.l) / pW) * (maxX - minX);
          curEl.setAttribute('x1', clampedX.toFixed(1));
          curEl.setAttribute('x2', clampedX.toFixed(1));
          curEl.setAttribute('opacity', '0.9');
          if (roEl) roEl.innerHTML = `${escHtml(copy.ridgeCursorLabel)} · <strong style="color:#10B981;">${val.toFixed(1)} ${escHtml(unit)}</strong>`;
          rows.forEach((r, idx) => {
            const less = r.vals.filter((v) => v <= val).length;
            const pct = Math.round((less / Math.max(1, r.vals.length)) * 100);
            const lb = wsEl.querySelector(`[data-spd-ridge-pct="${idx}"]`);
            if (lb) lb.textContent = `${copy.ridgeLeqPrefix} ${pct}%`;
          });
        });
        svgEl.addEventListener('mouseleave', () => {
          curEl.setAttribute('opacity', '0');
          if (roEl) roEl.textContent = copy.ridgePrompt;
          rows.forEach((r, idx) => {
            const lb = wsEl.querySelector(`[data-spd-ridge-pct="${idx}"]`);
            if (lb) lb.textContent = `P50 ${quantile(r.vals, 0.5).toFixed(1)} ${unit}`;
          });
        });
      }
    }

    /* ========================================================================
       视图 4：任务长度拐点（含全局 mousemove/mouseup 严格清理）
       ======================================================================== */
    function renderCrossover() {
      clearCrossDrag();
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const rows = sel.map((m) => {
        const st = getStats(m);
        const ttft = st.ttft.n > 0 ? Math.max(0, pickStat(st.ttft, state.statMode)) : null;
        const tps = st.tps.n > 0 ? Math.max(0.5, pickDisplaySpeed(st)) : null;
        return { m, st, ttft, tps };
      }).filter((r) => r.ttft !== null && r.tps !== null);
      if (!rows.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const minL = 50;
      const maxL = 3000;
      const maxT = Math.max(10, ...rows.map((r) => r.ttft + maxL / r.tps)) * 1.08;
      const crosses = solveCrossovers(rows, minL, maxL);

      const W = 820;
      const H = 440;
      const pad = { t: 28, r: 28, b: 42, l: 56 };
      const pW = W - pad.l - pad.r;
      const pH = H - pad.t - pad.b;
      const sx = (L) => pad.l + ((L - minL) / (maxL - minL)) * pW;
      const sy = (t) => pad.t + pH - (Math.max(0, t) / Math.max(1e-6, maxT)) * pH;
      const xTicks = [50, 500, 1000, 1500, 2000, 2500, 3000];
      const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxT);

      const linesSvg = rows.map((r) => {
        const x1 = sx(minL);
        const y1 = sy(r.ttft + minL / r.tps);
        const x2 = sx(maxL);
        const y2 = sy(r.ttft + maxL / r.tps);
        return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${r.m.color}" stroke-width="2.1" opacity="0.88" />`;
      }).join('');

      const pinsSvg = crosses.slice(0, 24).map((c) => {
        const fn = escHtml(formatModelShortLabel(c.fasterAfter.m, copy));
        const sn = escHtml(formatModelShortLabel(c.slowerAfter.m, copy));
        const tipHtml = `<div style="font-weight:700; color:#10B981; margin-bottom:3px;">${escHtml(copy.crossTipTitle)} · ${c.L} ${escHtml(copy.unitTok)}</div><div><strong>${fn}</strong> ${escHtml(copy.crossTipOvertakes)} <strong>${sn}</strong></div><div class="ag-spd-mono" style="color:var(--spd-text-sec); margin-top:2px;">${escHtml(copy.crossTipTotal)} · ${c.tAbs.toFixed(1)} ${escHtml(copy.unitSec)}</div>`;
        return `<circle cx="${sx(c.L).toFixed(1)}" cy="${sy(c.tAbs).toFixed(1)}" r="4.6" fill="var(--spd-plot)" stroke="#10B981" stroke-width="2" style="cursor:pointer;" data-spd-tip="${escHtml(tipHtml)}" />`;
      }).join('');

      const curL = Math.max(minL, Math.min(maxL, Number(state.crossTokens) || 500));
      const curX = sx(curL);
      const ranked = rows.map((r) => ({ ...r, tCur: r.ttft + curL / r.tps })).sort((a, b) => a.tCur - b.tCur);

      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="crossover">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <div class="ag-spd-seg">
                ${[[150, copy.crossPreset150], [500, copy.crossPreset500], [1500, copy.crossPreset1500], [2500, copy.crossPreset2500]].map(([tk, lb]) =>
                  `<button type="button" class="ag-spd-seg-btn ${curL === tk ? 'is-active' : ''}" data-spd-act="set-num" data-key="crossTokens" data-val="${tk}">${escHtml(lb)}</button>`
                ).join('')}
              </div>
              <span class="ag-spd-tag ag-spd-tag-est">${escHtml(copy.estTag)}</span>
              <span class="ag-spd-mono" style="font-size:11px; color:#10B981;">${escHtml(copy.crossFoundPrefix)} ${crosses.length} ${escHtml(copy.crossFoundSuffix)}</span>
            </div>
            <div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.crossHint)}</div>
          </div>
          <div class="ag-spd-split">
            <div class="ag-spd-plot">
              <svg data-spd-cross-svg="true" tabindex="0" role="slider" aria-label="${escHtml(copy.crossAxisX)}" aria-valuemin="${minL}" aria-valuemax="${maxL}" aria-valuenow="${curL}" viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block; cursor:ew-resize; user-select:none; touch-action:pan-y; outline:none;">
                ${yTicks.map((v) => `
                  <line x1="${pad.l}" y1="${sy(v).toFixed(1)}" x2="${pad.l + pW}" y2="${sy(v).toFixed(1)}" stroke="var(--spd-grid)" />
                  <text x="${pad.l - 8}" y="${(sy(v) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${v.toFixed(0)}s</text>
                `).join('')}
                ${xTicks.map((v) => `
                  <line x1="${sx(v).toFixed(1)}" y1="${pad.t}" x2="${sx(v).toFixed(1)}" y2="${pad.t + pH}" stroke="var(--spd-grid)" />
                  <text x="${sx(v).toFixed(1)}" y="${H - 16}" text-anchor="middle" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${v}</text>
                `).join('')}
                ${linesSvg}
                ${pinsSvg}
                <line x1="${curX.toFixed(1)}" y1="${pad.t}" x2="${curX.toFixed(1)}" y2="${pad.t + pH}" stroke="#10B981" stroke-width="2" />
                <rect x="${Math.min(W - 102, Math.max(pad.l, curX - 44)).toFixed(1)}" y="4" width="88" height="19" rx="5" fill="#10B981" />
                <text x="${Math.min(W - 58, Math.max(pad.l + 44, curX)).toFixed(1)}" y="17" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0A0A0A" class="ag-spd-mono">${curL} ${escHtml(copy.unitTok)}</text>
                ${ranked.map((r) => `<circle cx="${curX.toFixed(1)}" cy="${sy(r.tCur).toFixed(1)}" r="3.8" fill="${r.m.color}" stroke="var(--spd-plot)" stroke-width="1.2" />`).join('')}
                <text x="${pad.l + pW / 2}" y="${H - 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)">${escHtml(copy.crossAxisX)}</text>
                <text x="15" y="${pad.t + pH / 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)" transform="rotate(-90 15 ${pad.t + pH / 2})">${escHtml(copy.crossAxisY)}</text>
              </svg>
            </div>
            <div class="ag-spd-card" style="padding:12px; display:flex; flex-direction:column; gap:8px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span style="font-weight:700; font-size:12.5px;">${curL} ${escHtml(copy.crossRankTitle)}</span>
                <span class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-muted);">${escHtml(copy.crossShorterBetter)}</span>
              </div>
              <div style="display:flex; flex-direction:column; gap:6px; max-height:375px; overflow-y:auto;">
                ${ranked.map((r, i) => {
                  const best = ranked[0].tCur;
                  const diff = r.tCur - best;
                  return `
                    <div class="ag-spd-inset" style="padding:7px 9px; display:flex; justify-content:space-between; align-items:center; gap:6px;">
                      <div style="display:flex; align-items:center; gap:6px; min-width:0;">
                        <span class="ag-spd-mono" style="font-size:10.5px; font-weight:700; color:${i === 0 ? '#10B981' : 'var(--spd-text-muted)'}; width:18px;">#${i + 1}</span>
                        <span class="ag-spd-dot" style="background:${r.m.color};"></span>
                        <span style="font-size:11.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(formatModelShortLabel(r.m, copy))}</span>
                      </div>
                      <div class="ag-spd-mono" style="text-align:right; flex-shrink:0;">
                        <div style="font-size:11.5px; font-weight:700;">${r.tCur.toFixed(1)}${escHtml(copy.unitSec)}</div>
                        <div style="font-size:9.5px; color:${i === 0 ? '#10B981' : 'var(--spd-text-muted)'};">${i === 0 ? escHtml(copy.crossFastest) : `+${diff.toFixed(1)}${copy.unitSec}`}</div>
                      </div>
                    </div>`;
                }).join('')}
              </div>
            </div>
          </div>
        </div>`;

      const svgEl = wsEl.querySelector('[data-spd-cross-svg]');
      if (svgEl && win) {
        const updateFromClientX = (clientX) => {
          const rect = svgEl.getBoundingClientRect ? svgEl.getBoundingClientRect() : { left: 0, width: W };
          const rw = rect.width > 0 ? rect.width : W;
          const svgX = ((clientX - rect.left) / rw) * W;
          const ratio = Math.max(0, Math.min(1, (svgX - pad.l) / pW));
          const nextL = Math.max(minL, Math.min(maxL, Math.round((minL + ratio * (maxL - minL)) / 25) * 25));
          if (nextL !== state.crossTokens) {
            state.crossTokens = nextL;
            renderWorkspace();
          }
        };
        const onMove = (e) => { if (crossDragging) updateFromClientX(e.clientX); };
        const onUp = () => { crossDragging = false; };
        const onDown = (e) => {
          crossDragging = true;
          updateFromClientX(e.clientX);
        };
        const onSvgKey = (e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
          e.preventDefault?.();
          const step = e.shiftKey ? 100 : 25;
          let nextL = state.crossTokens;
          if (e.key === 'ArrowLeft') nextL = Math.max(minL, state.crossTokens - step);
          else if (e.key === 'ArrowRight') nextL = Math.min(maxL, state.crossTokens + step);
          else if (e.key === 'Home') nextL = minL;
          else if (e.key === 'End') nextL = maxL;
          if (nextL !== state.crossTokens) {
            state.crossTokens = nextL;
            renderWorkspace();
            wsEl.querySelector('[data-spd-cross-svg]')?.focus?.();
          }
        };
        svgEl.addEventListener('mousedown', onDown);
        svgEl.addEventListener('pointerdown', onDown);
        svgEl.addEventListener('keydown', onSvgKey);
        win.addEventListener?.('mousemove', onMove);
        win.addEventListener?.('mouseup', onUp);
        win.addEventListener?.('pointermove', onMove);
        win.addEventListener?.('pointerup', onUp);
        activeGlobalListeners += 4;
        crossDragCleanup = () => {
          svgEl.removeEventListener('mousedown', onDown);
          svgEl.removeEventListener('pointerdown', onDown);
          svgEl.removeEventListener('keydown', onSvgKey);
          win.removeEventListener?.('mousemove', onMove);
          win.removeEventListener?.('mouseup', onUp);
          win.removeEventListener?.('pointermove', onMove);
          win.removeEventListener?.('pointerup', onUp);
          activeGlobalListeners = Math.max(0, activeGlobalListeners - 4);
        };
      }
    }

    /* ========================================================================
       视图 5：实测胜率矩阵
       ======================================================================== */
    function renderMatrix() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const rule = state.matrixRule;
      const statsMap = new Map(sel.map((m) => [m.id, getStats(m)]));
      let [dA, dB] = Array.isArray(state.duelPair) ? state.duelPair : [];
      if (!sel.some((m) => m.id === dA) || !sel.some((m) => m.id === dB) || dA === dB) {
        dA = sel[0].id;
        dB = (sel[1] || sel[0]).id;
        state.duelPair = [dA, dB];
      }

      const cellBg = (p) => (p >= 0.5
        ? `rgba(16, 185, 129, ${(0.08 + (p - 0.5) * 0.72).toFixed(2)})`
        : `rgba(249, 115, 22, ${(0.08 + (0.5 - p) * 0.72).toFixed(2)})`);

      let duelHtml = '';
      if (sel.length >= 2 && dA !== dB) {
        const mA = getModel(dA);
        const mB = getModel(dB);
        const pWin = calcWinProb(mA, mB, state.rateMode, rule);
        const pctA = Math.round(pWin * 100);
        const pctB = 100 - pctA;
        const metricKind = rule === 'ttft' ? 'ttft' : (rule === 'tps' ? 'tps' : 'total500');
        const vA = mA.samples.map((s) => sampleMetricValue(s, metricKind, state.rateMode)).filter((v) => v !== null && Number.isFinite(v));
        const vB = mB.samples.map((s) => sampleMetricValue(s, metricKind, state.rateMode)).filter((v) => v !== null && Number.isFinite(v));
        const allV = [...vA, ...vB].filter((v) => Number.isFinite(v));
        const minV = Math.max(0, (allV.length ? Math.min(...allV) : 0) * 0.85);
        const maxV = Math.max(minV + 1, (allV.length ? Math.max(...allV) : 10) * 1.1);
        const kA = computeKDE(vA, minV, maxV, 44);
        const kB = computeKDE(vB, minV, maxV, 44);
        const maxY = Math.max(kA.maxY, kB.maxY, 1e-9);
        const pathOf = (k) => k.xs.map((_, i) => `${(4 + (i / (k.xs.length - 1)) * 232).toFixed(1)},${(54 - (k.ys[i] / maxY) * 46).toFixed(1)}`).join(' ');

        duelHtml = `
          <div class="ag-spd-card" data-spd-duel-card="true" style="padding:12px 14px; display:grid; grid-template-columns:minmax(0,1fr) 240px; gap:14px; align-items:center;">
            <div style="display:flex; flex-direction:column; gap:8px;">
              <div style="font-size:12px; font-weight:700; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                <span style="display:flex; align-items:center; gap:6px;"><span class="ag-spd-dot" style="background:${mA.color};"></span>${escHtml(formatModelFullLabel(mA, copy))}</span>
                <span style="color:var(--spd-text-muted); font-size:11px;">${escHtml(copy.matrixDuelTitle)}</span>
                <span style="display:flex; align-items:center; gap:6px;">${escHtml(formatModelFullLabel(mB, copy))}<span class="ag-spd-dot" style="background:${mB.color};"></span></span>
              </div>
              <div style="height:22px; border-radius:6px; overflow:hidden; display:flex; font-size:11px; font-weight:700;" class="ag-spd-mono">
                <div style="width:${pctA}%; background:${mA.color}; color:#0A0A0A; display:flex; align-items:center; padding-left:8px; white-space:nowrap;">${pctA >= 16 ? `${pctA}% ${copy.matrixWinSuffix}` : ''}</div>
                <div style="width:${pctB}%; background:${mB.color}; color:#0A0A0A; display:flex; align-items:center; justify-content:flex-end; padding-right:8px; white-space:nowrap;">${pctB >= 16 ? `${pctB}% ${copy.matrixWinSuffix}` : ''}</div>
              </div>
              <div class="ag-spd-mono" style="font-size:11px; color:var(--spd-text-sec); display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
                <span>P50 ${statsMap.get(dA).tps.p50.toFixed(1)} ${escHtml(copy.unitTps)} · TTFT ${statsMap.get(dA).ttft.p50.toFixed(2)}${escHtml(copy.unitSec)}</span>
                <span>P50 ${statsMap.get(dB).tps.p50.toFixed(1)} ${escHtml(copy.unitTps)} · TTFT ${statsMap.get(dB).ttft.p50.toFixed(2)}${escHtml(copy.unitSec)}</span>
              </div>
            </div>
            <div class="ag-spd-plot" style="padding:4px;">
              <svg viewBox="0 0 240 60" style="width:100%; height:60px; display:block;">
                <polyline fill="none" stroke="${mA.color}" stroke-width="2" points="${pathOf(kA)}" />
                <polyline fill="none" stroke="${mB.color}" stroke-width="2" points="${pathOf(kB)}" />
              </svg>
            </div>
          </div>`;
      }

      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="matrix">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <span style="font-size:12px; font-weight:600;">${escHtml(copy.matrixRuleLabel)}</span>
              <div class="ag-spd-seg">
                ${[['tps', copy.matrixRuleTps], ['ttft', copy.matrixRuleTtft], ['short200', copy.matrixRuleShort], ['long1500', copy.matrixRuleLong]].map(([k, lb]) =>
                  `<button type="button" class="ag-spd-seg-btn ${rule === k ? 'is-active' : ''}" data-spd-act="set-opt" data-key="matrixRule" data-val="${k}">${escHtml(lb)}</button>`
                ).join('')}
              </div>
            </div>
            <div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.matrixHint)}</div>
          </div>
          <div class="ag-spd-scroll-box">
            <table class="ag-spd-matrix-table ag-spd-mono">
              <thead>
                <tr>
                  <th>${escHtml(copy.matrixCorner)}</th>
                  ${sel.map((c) => `<th><div style="display:flex; align-items:center; justify-content:center; gap:4px;"><span class="ag-spd-dot" style="background:${c.color};"></span><span>${escHtml(formatModelShortLabel(c, copy))}</span></div></th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${sel.map((r) => `
                  <tr>
                    <th><div style="display:flex; align-items:center; gap:6px;"><span class="ag-spd-dot" style="background:${r.color};"></span><span>${escHtml(formatModelShortLabel(r, copy))}</span></div></th>
                    ${sel.map((c) => {
                      if (r.id === c.id) {
                        const st = statsMap.get(r.id);
                        return `<td style="background:var(--spd-inset); color:var(--spd-text-muted); font-size:10px;">${st.tps.p50.toFixed(1)}<br/>n=${st.displayN}</td>`;
                      }
                      const p = calcWinProb(r, c, state.rateMode, rule);
                      const pct = Math.round(p * 100);
                      const isSel = (dA === r.id && dB === c.id);
                      return `<td class="ag-spd-matrix-cell ${isSel ? 'is-duel' : ''}" style="background:${cellBg(p)}; font-weight:${pct >= 65 || pct <= 35 ? 700 : 500};" data-spd-act="duel" data-a="${escHtml(r.id)}" data-b="${escHtml(c.id)}">${pct}%</td>`;
                    }).join('')}
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
          ${duelHtml}
        </div>`;
    }

    /* ========================================================================
       视图 6：24h 波动指纹与同家族思考税坡度
       ======================================================================== */
    function renderCircadian() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const isRel = state.circMode === 'rel';
      const hours = Array.from({ length: 24 }, (_, i) => i);

      const modelRows = sel.map((m) => {
        const byH = hours.map((h) => {
          const vals = m.samples
            .filter((s) => s.hour === h)
            .map((s) => pickRate(s, state.rateMode))
            .filter((v) => v > 0)
            .sort((a, b) => a - b);
          if (!vals.length) return { med: null, n: 0 };
          return { med: quantile(vals, 0.5), n: vals.length };
        });
        const realMeds = byH.filter((x) => x.med !== null).map((x) => x.med);
        const peak = realMeds.length ? Math.max(...realMeds) : 0;
        const trough = realMeds.length ? Math.min(...realMeds) : 0;
        const dropPct = peak > 0 ? Math.round(((trough - peak) / peak) * 100) : 0;
        return { m, byH, peak, trough, dropPct, hasRealHours: realMeds.length > 0 };
      });

      const globalMax = Math.max(40, ...modelRows.map((r) => r.peak));
      const cellColor = (val, peak) => {
        if (val === null) return 'var(--spd-inset)';
        const ratio = isRel ? (val / Math.max(1, peak)) : (val / globalMax);
        if (ratio >= 0.86) return '#10B981';
        if (ratio >= 0.72) return '#84CC16';
        if (ratio >= 0.58) return '#EAB308';
        return '#F97316';
      };

      const famSlugs = [...new Set(sel.map((m) => m.familySlug))];
      const slopeCards = famSlugs.map((slug) => {
        const tModels = TIER_ORDER.map((t) => sel.find((m) => m.familySlug === slug && m.tierKey === t)).filter(Boolean);
        if (tModels.length < 2) return '';
        const pts = tModels.map((m) => ({ m, st: getStats(m) }));
        const first = pts[0];
        const last = pts[pts.length - 1];
        const dTtft = last.st.ttft.p50 - first.st.ttft.p50;
        const dTpsPct = Math.round(((last.st.tps.p50 - first.st.tps.p50) / Math.max(0.1, first.st.tps.p50)) * 100);
        return `
          <div class="ag-spd-card" style="padding:10px 12px; display:flex; flex-direction:column; gap:6px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-weight:700; font-size:12px;">${escHtml(first.m.family)}</span>
              <span class="ag-spd-mono" style="font-size:10.5px; color:#F97316;">TTFT ${dTtft >= 0 ? '+' : ''}${dTtft.toFixed(1)}${escHtml(copy.unitSec)} · ${dTpsPct >= 0 ? '+' : ''}${dTpsPct}%</span>
            </div>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; font-size:11px;" class="ag-spd-mono">
              ${pts.map((p, idx) => `
                <div class="ag-spd-inset" style="flex:1; padding:5px 7px; text-align:center;">
                  <div style="color:var(--spd-text-sec); font-size:10px;">${escHtml(formatTierLabel(p.m.tierKey, copy))}</div>
                  <div style="font-weight:700; color:${p.m.color};">${p.st.tps.p50.toFixed(1)}</div>
                  <div style="font-size:10px; color:var(--spd-text-muted);">${p.st.ttft.p50.toFixed(1)}${escHtml(copy.unitSec)}</div>
                </div>
                ${idx < pts.length - 1 ? '<span style="color:var(--spd-text-muted);">→</span>' : ''}
              `).join('')}
            </div>
          </div>`;
      }).filter(Boolean).join('');

      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="circadian">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <div class="ag-spd-seg">
                <button type="button" class="ag-spd-seg-btn ${isRel ? 'is-active' : ''}" data-spd-act="set-opt" data-key="circMode" data-val="rel">${escHtml(copy.circModeRel)}</button>
                <button type="button" class="ag-spd-seg-btn ${!isRel ? 'is-active' : ''}" data-spd-act="set-opt" data-key="circMode" data-val="abs">${escHtml(copy.circModeAbs)}</button>
              </div>
              <span data-spd-circ-readout="true" class="ag-spd-mono" style="font-size:11px; color:var(--spd-text-sec);">${escHtml(copy.circPrompt)}</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px; font-size:10.5px; color:var(--spd-text-muted);">
              <span><span class="ag-spd-dot" style="background:#10B981;"></span> ${escHtml(copy.circLegendFull)}</span>
              <span><span class="ag-spd-dot" style="background:#EAB308;"></span> ${escHtml(copy.circLegendMid)}</span>
              <span><span class="ag-spd-dot" style="background:#F97316;"></span> ${escHtml(copy.circLegendDrop)}</span>
            </div>
          </div>
          <div class="ag-spd-scroll-box">
            <table class="ag-spd-hm-table">
              <thead>
                <tr style="color:var(--spd-text-muted);">
                  <th style="text-align:left; padding-left:10px; width:190px;">${escHtml(copy.circColModel)}</th>
                  ${hours.map((h) => `<th class="ag-spd-mono" style="font-size:10px; text-align:center;">${String(h).padStart(2, '0')}</th>`).join('')}
                  <th class="ag-spd-mono" style="text-align:right; padding-right:8px;">${escHtml(copy.circColPeakTrough)}</th>
                  <th class="ag-spd-mono" style="text-align:right; padding-right:10px;">${escHtml(copy.circColDrop)}</th>
                </tr>
              </thead>
              <tbody>
                ${modelRows.map((r) => `
                  <tr>
                    <td style="padding-left:10px; font-weight:600; white-space:nowrap;">
                      <span class="ag-spd-dot" style="background:${r.m.color}; margin-right:6px;"></span>${escHtml(formatModelShortLabel(r.m, copy))}
                    </td>
                    ${r.byH.map((hObj, h) => {
                      const label = `${String(h).padStart(2, '0')}:00 · ${formatModelShortLabel(r.m, copy)} · ${hObj.n ? `${hObj.med.toFixed(1)} ${copy.unitTps} · n=${hObj.n}` : copy.circNoHourSample}`;
                      return `
                        <td>
                          <div class="ag-spd-hm-cell" data-spd-circ-h="${h}" data-spd-circ-msg="${escHtml(label)}"
                            style="background:${cellColor(hObj.med, r.peak)}; opacity:${hObj.n ? 0.9 : 0.35};"></div>
                        </td>`;
                    }).join('')}
                    <td class="ag-spd-mono" style="text-align:right; padding-right:8px; font-size:10.5px; color:var(--spd-text-sec);">${r.hasRealHours ? `${r.peak.toFixed(0)} / ${r.trough.toFixed(0)}` : copy.noDataDash}</td>
                    <td class="ag-spd-mono" style="text-align:right; padding-right:10px; font-weight:700; color:${r.dropPct <= -20 ? '#F97316' : '#10B981'};">${r.hasRealHours ? `${r.dropPct}%` : copy.noDataDash}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
          <div style="display:flex; flex-direction:column; gap:8px; padding-top:4px;">
            <div style="font-size:12px; font-weight:700;">${escHtml(copy.circSlopeTitle)}</div>
            ${slopeCards
              ? `<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:10px;">${slopeCards}</div>`
              : `<div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.circSingleTierHint)}</div>`}
          </div>
        </div>`;
    }

    /* ========================================================================
       视图 7：尾延迟 ECDF 与分位爬坡 P10→P99
       ======================================================================== */
    function renderTail() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const metric = state.tailMetric;
      const isHigherBetter = metric === 'tps';
      const unit = metric === 'tps' ? copy.unitTps : copy.unitSec;
      const isEcdf = state.tailMode === 'ecdf';

      const rows = sel.map((m) => {
        const st = getStats(m);
        const vals = st.active.map((s) => sampleMetricValue(s, metric, state.rateMode)).filter((v) => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
        const stat = metric === 'ttft' ? st.ttft : (metric === 'total500' ? st.total500 : st.tps);
        const passCount = vals.filter((v) => (isHigherBetter ? v >= state.tailSla : v <= state.tailSla)).length;
        const passPct = vals.length ? Math.round((passCount / vals.length) * 100) : 0;
        const tailRatio = isHigherBetter
          ? (stat.p50 / Math.max(0.1, stat.p10))
          : (stat.p99 / Math.max(0.05, stat.p50));
        return { m, st, vals, stat, passPct, tailRatio };
      });

      const W = 820;
      const H = 440;
      const pad = { t: 24, r: 28, b: 42, l: 56 };
      const pW = W - pad.l - pad.r;
      const pH = H - pad.t - pad.b;

      const allVals = rows.flatMap((r) => r.vals).filter((v) => Number.isFinite(v));
      const minV = Math.max(0, (allVals.length ? Math.min(...allVals) : 0) * 0.9);
      const maxV = Math.max(minV + 1, (allVals.length ? Math.max(...allVals) : 10) * 1.06);
      const slaVal = Math.max(minV, Math.min(maxV, Number(state.tailSla) || minV));

      let plotSvg = '';
      if (isEcdf) {
        const sx = (v) => pad.l + ((v - minV) / Math.max(1e-6, maxV - minV)) * pW;
        const sy = (p) => pad.t + pH - p * pH;
        const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => minV + f * (maxV - minV));
        const yTicks = [0, 0.25, 0.5, 0.75, 0.9, 1];

        const curves = rows.map((r) => {
          const n = r.vals.length;
          if (!n) return '';
          const step = Math.max(1, Math.floor(n / 70));
          const pts = [];
          for (let i = 0; i < n; i += step) {
            pts.push(`${sx(r.vals[i]).toFixed(1)},${sy((i + 1) / n).toFixed(1)}`);
          }
          if (n === 1) pts.unshift(`${sx(r.vals[0]).toFixed(1)},${sy(0).toFixed(1)}`);
          pts.push(`${sx(r.vals[n - 1]).toFixed(1)},${sy(1).toFixed(1)}`);
          const dimmed = state.tailHoverId && state.tailHoverId !== r.m.id;
          return `<polyline points="${pts.join(' ')}" fill="none" stroke="${r.m.color}" stroke-width="${state.tailHoverId === r.m.id ? 3 : 1.9}" opacity="${dimmed ? 0.18 : 0.92}" style="cursor:pointer;" data-spd-tail-hover="${escHtml(r.m.id)}" />`;
        }).join('');

        const slaX = sx(slaVal);
        const passArea = isHigherBetter
          ? `<rect x="${slaX.toFixed(1)}" y="${pad.t}" width="${Math.max(0, pad.l + pW - slaX).toFixed(1)}" height="${pH}" fill="#10B981" fill-opacity="0.06" />`
          : `<rect x="${pad.l}" y="${pad.t}" width="${Math.max(0, slaX - pad.l).toFixed(1)}" height="${pH}" fill="#10B981" fill-opacity="0.06" />`;

        plotSvg = `
          ${passArea}
          ${yTicks.map((p) => `
            <line x1="${pad.l}" y1="${sy(p).toFixed(1)}" x2="${pad.l + pW}" y2="${sy(p).toFixed(1)}" stroke="${p === 0.9 ? '#E11D74' : 'var(--spd-grid)'}" stroke-dasharray="${p === 0.9 ? '4 3' : ''}" opacity="${p === 0.9 ? 0.55 : 1}" />
            <text x="${pad.l - 8}" y="${(sy(p) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="${p === 0.9 ? '#E11D74' : 'var(--spd-text-muted)'}" class="ag-spd-mono">P${Math.round(p * 100)}</text>
          `).join('')}
          ${xTicks.map((v) => `
            <line x1="${sx(v).toFixed(1)}" y1="${pad.t}" x2="${sx(v).toFixed(1)}" y2="${pad.t + pH}" stroke="var(--spd-grid)" />
            <text x="${sx(v).toFixed(1)}" y="${H - 16}" text-anchor="middle" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${v.toFixed(1)}</text>
          `).join('')}
          ${curves}
          <line x1="${slaX.toFixed(1)}" y1="${pad.t}" x2="${slaX.toFixed(1)}" y2="${pad.t + pH}" stroke="#10B981" stroke-width="1.8" stroke-dasharray="5 3" />
          <rect x="${Math.min(W - 114, Math.max(pad.l, slaX - 48)).toFixed(1)}" y="4" width="102" height="18" rx="4" fill="#10B981" />
          <text x="${Math.min(W - 63, Math.max(pad.l + 51, slaX + 3)).toFixed(1)}" y="16" text-anchor="middle" font-size="10" font-weight="700" fill="#0A0A0A" class="ag-spd-mono">SLA ${isHigherBetter ? '≥' : '≤'} ${slaVal.toFixed(1)} ${escHtml(unit)}</text>
          <text x="${pad.l + pW / 2}" y="${H - 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)">${escHtml(isHigherBetter ? copy.tailAxisEcdfXSpeed : copy.tailAxisEcdfXTime)}</text>
          <text x="15" y="${pad.t + pH / 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)" transform="rotate(-90 15 ${pad.t + pH / 2})">${escHtml(copy.tailAxisEcdfY)}</text>
        `;
      } else {
        const pKeys = ['p10', 'p25', 'p50', 'p75', 'p90', 'p95', 'p99'];
        const pLabels = ['P10', 'P25', 'P50', 'P75', 'P90', 'P95', 'P99'];
        const sx = (i) => pad.l + (i / (pKeys.length - 1)) * pW;
        const sy = (v) => pad.t + pH - ((v - minV) / Math.max(1e-6, maxV - minV)) * pH;
        const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => minV + f * (maxV - minV));

        const lines = rows.map((r) => {
          const pts = pKeys.map((k, i) => `${sx(i).toFixed(1)},${sy(r.stat[k]).toFixed(1)}`).join(' ');
          const dimmed = state.tailHoverId && state.tailHoverId !== r.m.id;
          const dots = pKeys.map((k, i) => `<circle cx="${sx(i).toFixed(1)}" cy="${sy(r.stat[k]).toFixed(1)}" r="3.2" fill="${r.m.color}" />`).join('');
          return `<g opacity="${dimmed ? 0.18 : 0.94}" style="cursor:pointer;" data-spd-tail-hover="${escHtml(r.m.id)}">
            <polyline points="${pts}" fill="none" stroke="${r.m.color}" stroke-width="${state.tailHoverId === r.m.id ? 3 : 2}" />
            ${dots}
          </g>`;
        }).join('');

        plotSvg = `
          ${yTicks.map((v) => `
            <line x1="${pad.l}" y1="${sy(v).toFixed(1)}" x2="${pad.l + pW}" y2="${sy(v).toFixed(1)}" stroke="var(--spd-grid)" />
            <text x="${pad.l - 8}" y="${(sy(v) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${v.toFixed(1)}</text>
          `).join('')}
          ${pLabels.map((lb, i) => `
            <line x1="${sx(i).toFixed(1)}" y1="${pad.t}" x2="${sx(i).toFixed(1)}" y2="${pad.t + pH}" stroke="${i >= 4 ? 'rgba(225,29,116,0.28)' : 'var(--spd-grid)'}" stroke-dasharray="${i >= 4 ? '3 3' : ''}" />
            <text x="${sx(i).toFixed(1)}" y="${H - 16}" text-anchor="middle" font-size="10.5" font-weight="${i === 2 || i === 6 ? 700 : 500}" fill="${i >= 5 ? '#E11D74' : 'var(--spd-text-sec)'}" class="ag-spd-mono">${lb}</text>
          `).join('')}
          <line x1="${pad.l}" y1="${sy(slaVal).toFixed(1)}" x2="${pad.l + pW}" y2="${sy(slaVal).toFixed(1)}" stroke="#10B981" stroke-width="1.6" stroke-dasharray="5 3" />
          ${lines}
          <text x="${pad.l + pW / 2}" y="${H - 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)">${escHtml(copy.tailAxisPctX)}</text>
          <text x="15" y="${pad.t + pH / 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)" transform="rotate(-90 15 ${pad.t + pH / 2})">${escHtml(isHigherBetter ? copy.tailAxisPctYSpeed : copy.tailAxisPctYTime)}</text>
        `;
      }

      const ranked = [...rows].sort((a, b) => b.passPct - a.passPct);
      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="tail">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <div class="ag-spd-seg">
                <button type="button" class="ag-spd-seg-btn ${isEcdf ? 'is-active' : ''}" data-spd-act="set-opt" data-key="tailMode" data-val="ecdf">${escHtml(copy.tailModeEcdf)}</button>
                <button type="button" class="ag-spd-seg-btn ${!isEcdf ? 'is-active' : ''}" data-spd-act="set-opt" data-key="tailMode" data-val="pct">${escHtml(copy.tailModePct)}</button>
              </div>
              <div class="ag-spd-seg">
                <button type="button" class="ag-spd-seg-btn ${metric === 'ttft' ? 'is-active' : ''}" data-spd-act="tail-metric" data-val="ttft">${escHtml(copy.tailMetricTtft)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'tps' ? 'is-active' : ''}" data-spd-act="tail-metric" data-val="tps">${escHtml(copy.tailMetricTps)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'total500' ? 'is-active' : ''}" data-spd-act="tail-metric" data-val="total500">${escHtml(copy.tailMetricTotal500)}</button>
              </div>
            </div>
            <div class="ag-spd-toolbar-right">
              <span style="font-size:11px; color:var(--spd-text-sec);">${escHtml(copy.tailSlaLabel)} · ${isHigherBetter ? '≥' : '≤'} <strong class="ag-spd-mono" style="color:#10B981;">${slaVal.toFixed(1)} ${escHtml(unit)}</strong></span>
              <input type="range" data-spd-act="tail-sla" min="${minV.toFixed(1)}" max="${maxV.toFixed(1)}" step="${metric === 'tps' ? 1 : 0.2}" value="${slaVal.toFixed(1)}" style="width:128px; accent-color:#10B981; cursor:pointer;" />
            </div>
          </div>
          <div class="ag-spd-split">
            <div class="ag-spd-plot">
              <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">${plotSvg}</svg>
            </div>
            <div class="ag-spd-card" style="padding:12px; display:flex; flex-direction:column; gap:8px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span style="font-weight:700; font-size:12.5px;">${escHtml(copy.tailRankTitle)}</span>
                <span class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-muted);">${escHtml(isHigherBetter ? copy.tailRatioSpeed : copy.tailRatioTime)}</span>
              </div>
              <div style="display:flex; flex-direction:column; gap:6px; max-height:365px; overflow-y:auto;">
                ${ranked.map((r) => `
                  <div class="ag-spd-inset" style="padding:7px 9px; display:flex; flex-direction:column; gap:4px; cursor:pointer; border-color:${state.tailHoverId === r.m.id ? '#10B981' : 'var(--spd-border)'};" data-spd-tail-hover="${escHtml(r.m.id)}">
                    <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px;">
                      <span style="display:flex; align-items:center; gap:5px; font-weight:600; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                        <span class="ag-spd-dot" style="background:${r.m.color};"></span>${escHtml(formatModelShortLabel(r.m, copy))}
                      </span>
                      <span class="ag-spd-mono" style="font-weight:700; color:${r.passPct >= 80 ? '#10B981' : (r.passPct >= 50 ? '#EAB308' : '#F97316')};">${r.passPct}% ${escHtml(copy.tailPassSuffix)}</span>
                    </div>
                    <div style="height:5px; border-radius:3px; background:var(--spd-plot); overflow:hidden;">
                      <div style="width:${r.passPct}%; height:100%; background:${r.m.color};"></div>
                    </div>
                    <div class="ag-spd-mono" style="display:flex; justify-content:space-between; font-size:10px; color:var(--spd-text-muted);">
                      <span>P50 ${r.stat.p50.toFixed(1)} · P99 ${r.stat.p99.toFixed(1)} ${escHtml(unit)}</span>
                      <span style="color:${r.tailRatio >= 2.1 ? '#F97316' : 'var(--spd-text-sec)'};">${r.tailRatio.toFixed(2)}×</span>
                    </div>
                  </div>`).join('')}
              </div>
            </div>
          </div>
        </div>`;
    }

    /* ========================================================================
       视图 8：上下文衰减曲线（缺失上下文字段不绘制虚构曲线）
       ======================================================================== */
    function renderCtxScale() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const metric = state.ctxMetric;
      const rows = sel.map((m) => ({ m, st: getStats(m) }));
      const withCtx = rows.filter((r) => r.st.hasCtxData);

      if (!withCtx.length) {
        wsEl.innerHTML = `
          <div class="ag-spd-panel ag-spd-view-card" data-spd-view="ctxscale">
            <div class="ag-spd-empty" data-spd-ctx-empty="true">
              <div style="font-size:14px; font-weight:700; color:var(--spd-text);">${escHtml(copy.ctxEmptyTitle)}</div>
              <div style="font-size:12px; max-width:520px;">${escHtml(copy.ctxEmptyDesc)}</div>
            </div>
          </div>`;
        return;
      }

      const labels = CTX_BUCKET_DEFS.map((b) => b.label);
      const W = 820;
      const H = 440;
      const pad = { t: 26, r: 30, b: 44, l: 58 };
      const pW = W - pad.l - pad.r;
      const pH = H - pad.t - pad.b;

      const valOf = (r, bIdx) => {
        const b = r.st.ctxBuckets[bIdx];
        if (!b || !b.n || b.tps === null) return null;
        if (metric === 'ttft') return b.ttft;
        if (metric === 'rel') {
          const baseB = r.st.ctxBuckets.find((x) => x.n > 0 && x.tps > 0);
          return baseB ? (b.tps / Math.max(0.1, baseB.tps)) * 100 : null;
        }
        return b.tps;
      };

      const allY = withCtx.flatMap((r) => labels.map((_, i) => valOf(r, i))).filter((v) => v !== null && Number.isFinite(v));
      const minY = metric === 'rel' ? Math.max(0, Math.min(55, (allY.length ? Math.min(...allY) : 60) - 8)) : 0;
      const maxY = metric === 'rel'
        ? Math.max(108, (allY.length ? Math.max(...allY) : 100) + 6)
        : Math.max(10, (allY.length ? Math.max(...allY) : 50) * 1.14);
      const sx = (i) => pad.l + (i / (labels.length - 1)) * pW;
      const sy = (v) => pad.t + pH - ((v - minY) / Math.max(1e-6, maxY - minY)) * pH;
      const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => minY + f * (maxY - minY));

      let dotsSvg = '';
      if (state.ctxShowDots && metric !== 'rel') {
        withCtx.forEach((r) => {
          r.st.active.filter((s) => s.ctxK !== null).slice(0, 45).forEach((s) => {
            const rawY = metric === 'ttft' ? pickTtft(s) : pickRate(s, state.rateMode);
            if (rawY === null) return;
            const xRatio = Math.min(1, Math.max(0, Math.log2(Math.max(4, s.ctxK) / 4) / Math.log2(200 / 4)));
            const cx = pad.l + xRatio * pW;
            const cy = sy(rawY);
            if (cy >= pad.t && cy <= pad.t + pH) {
              dotsSvg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.2" fill="${r.m.color}" fill-opacity="0.28" />`;
            }
          });
        });
      }

      const linesSvg = withCtx.map((r) => {
        const pts = [];
        const nodes = [];
        const unit = metric === 'ttft' ? copy.unitSec : (metric === 'rel' ? '%' : copy.unitTps);
        labels.forEach((lb, i) => {
          const v = valOf(r, i);
          const b = r.st.ctxBuckets[i];
          if (v === null) return;
          pts.push(`${sx(i).toFixed(1)},${sy(v).toFixed(1)}`);
          const tipHtml = `<div style="font-weight:700;">${escHtml(formatModelShortLabel(r.m, copy))} · ${escHtml(lb)}</div><div class="ag-spd-mono">P50 <strong>${v.toFixed(1)} ${escHtml(unit)}</strong> · n=${b.n}</div>`;
          nodes.push(`<circle cx="${sx(i).toFixed(1)}" cy="${sy(v).toFixed(1)}" r="4.3" fill="${r.m.color}" stroke="var(--spd-plot)" stroke-width="1.4" style="cursor:pointer;" data-spd-tip="${escHtml(tipHtml)}" />`);
        });
        const poly = pts.length >= 2 ? `<polyline points="${pts.join(' ')}" fill="none" stroke="${r.m.color}" stroke-width="2.2" opacity="0.92" />` : '';
        return `${poly}${nodes.join('')}`;
      }).join('');

      const ranked = [...rows].sort((a, b) => (b.st.ctxRetentionPct ?? -1) - (a.st.ctxRetentionPct ?? -1));
      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="ctxscale">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <div class="ag-spd-seg">
                <button type="button" class="ag-spd-seg-btn ${metric === 'tps' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="ctxMetric" data-val="tps">${escHtml(copy.ctxMetricTps)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'ttft' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="ctxMetric" data-val="ttft">${escHtml(copy.ctxMetricTtft)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'rel' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="ctxMetric" data-val="rel">${escHtml(copy.ctxMetricRel)}</button>
              </div>
              <label class="ag-spd-check"><input type="checkbox" ${state.ctxShowDots ? 'checked' : ''} data-spd-act="toggle-opt" data-val="ctxShowDots" /> ${escHtml(copy.ctxShowDots)}</label>
            </div>
            <div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.ctxHint)}</div>
          </div>
          <div class="ag-spd-split">
            <div class="ag-spd-plot">
              <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">
                ${yTicks.map((v) => `
                  <line x1="${pad.l}" y1="${sy(v).toFixed(1)}" x2="${pad.l + pW}" y2="${sy(v).toFixed(1)}" stroke="var(--spd-grid)" />
                  <text x="${pad.l - 8}" y="${(sy(v) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${metric === 'rel' ? `${Math.round(v)}%` : v.toFixed(1)}</text>
                `).join('')}
                ${metric === 'rel' ? `<line x1="${pad.l}" y1="${sy(100).toFixed(1)}" x2="${pad.l + pW}" y2="${sy(100).toFixed(1)}" stroke="#10B981" stroke-dasharray="4 4" opacity="0.6" />` : ''}
                ${labels.map((lb, i) => `
                  <line x1="${sx(i).toFixed(1)}" y1="${pad.t}" x2="${sx(i).toFixed(1)}" y2="${pad.t + pH}" stroke="var(--spd-grid)" />
                  <text x="${sx(i).toFixed(1)}" y="${H - 16}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)" class="ag-spd-mono">${escHtml(lb)}</text>
                `).join('')}
                ${dotsSvg}
                ${linesSvg}
                <text x="${pad.l + pW / 2}" y="${H - 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)">${escHtml(copy.ctxAxisX)}</text>
                <text x="16" y="${pad.t + pH / 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)" transform="rotate(-90 16 ${pad.t + pH / 2})">${escHtml(metric === 'ttft' ? copy.ctxAxisYTtft : (metric === 'rel' ? copy.ctxAxisYRel : copy.ctxAxisYTps))}</text>
              </svg>
            </div>
            <div class="ag-spd-card" style="padding:12px; display:flex; flex-direction:column; gap:8px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span style="font-weight:700; font-size:12.5px;">${escHtml(copy.ctxRankTitle)}</span>
                <span class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-muted);">${escHtml(copy.ctxRankSub)}</span>
              </div>
              <div style="display:flex; flex-direction:column; gap:6px; max-height:365px; overflow-y:auto;">
                ${ranked.map((r) => {
                  const pop = r.st.ctxBuckets.filter((b) => b.n > 0 && b.tps !== null);
                  const bFirst = pop[0];
                  const bLast = pop[pop.length - 1];
                  const ret = r.st.ctxRetentionPct;
                  const ttftMult = (bFirst && bLast && bFirst.ttft > 0) ? (bLast.ttft / Math.max(0.1, bFirst.ttft)).toFixed(1) : copy.noDataDash;
                  return `
                    <div class="ag-spd-inset" style="padding:7px 9px; display:flex; flex-direction:column; gap:4px;">
                      <div style="display:flex; justify-content:space-between; font-size:11px;">
                        <span style="display:flex; align-items:center; gap:5px; font-weight:600;">
                          <span class="ag-spd-dot" style="background:${r.m.color};"></span>${escHtml(formatModelShortLabel(r.m, copy))}
                        </span>
                        <span class="ag-spd-mono" style="font-weight:700; color:${ret === null ? 'var(--spd-text-muted)' : (ret >= 85 ? '#10B981' : (ret >= 72 ? '#EAB308' : '#F97316'))};">${ret !== null ? `${escHtml(copy.ctxKeepPrefix)} ${ret}%` : escHtml(copy.insufficientFieldBadge)}</span>
                      </div>
                      <div class="ag-spd-mono" style="display:flex; justify-content:space-between; font-size:10px; color:var(--spd-text-muted);">
                        <span>${bFirst && bLast ? `${bFirst.tps.toFixed(0)} → ${bLast.tps.toFixed(0)} ${escHtml(copy.unitTps)}` : escHtml(copy.noDataDash)}</span>
                        <span>TTFT ×${escHtml(ttftMult)}</span>
                      </div>
                    </div>`;
                }).join('')}
              </div>
            </div>
          </div>
        </div>`;
    }

    /* ========================================================================
       视图 9：帕累托平行坐标轴
       ======================================================================== */
    function renderParallel() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const baseRows = sel.map((m) => {
        const st = getStats(m);
        return {
          m,
          st,
          raw: {
            tps: st.tps.p50,
            ttft: st.ttft.p50,
            stab: st.stabScore,
            ctx: st.ctxRetentionPct !== null ? st.ctxRetentionPct : 85,
            t500: st.total500.p50
          }
        };
      });
      const rows = computeParetoFlags(baseRows);

      const axes = [
        { key: 'tps', label: copy.parAxisTps, unit: copy.unitTps, higher: true },
        { key: 'ttft', label: copy.parAxisTtft, unit: copy.unitSec, higher: false },
        { key: 'stab', label: copy.parAxisStab, unit: '', higher: true },
        { key: 'ctx', label: copy.parAxisCtx, unit: '%', higher: true },
        { key: 't500', label: copy.parAxisT500, unit: copy.unitSec, higher: false }
      ];

      const domains = axes.map((ax) => {
        const vals = rows.map((r) => r.raw[ax.key]);
        let lo = Math.min(...vals);
        let hi = Math.max(...vals);
        if (Math.abs(hi - lo) < 1e-4) {
          lo = Math.max(0, lo * 0.8);
          hi = hi * 1.2 + 1;
        }
        return { lo, hi };
      });

      const W = 820;
      const H = 430;
      const pad = { t: 46, r: 52, b: 36, l: 52 };
      const pW = W - pad.l - pad.r;
      const pH = H - pad.t - pad.b;
      const axX = (i) => pad.l + (i / (axes.length - 1)) * pW;
      const valY = (axIdx, val) => {
        const { lo, hi } = domains[axIdx];
        const norm = (val - lo) / Math.max(1e-6, hi - lo);
        const score = axes[axIdx].higher ? norm : (1 - norm);
        return pad.t + (1 - score) * pH;
      };

      const visibleRows = state.parParetoOnly ? rows.filter((r) => r.isPareto) : rows;
      const linesSvg = visibleRows.map((r) => {
        const pts = axes.map((ax, i) => `${axX(i).toFixed(1)},${valY(i, r.raw[ax.key]).toFixed(1)}`).join(' ');
        const isHi = state.parHoverId === r.m.id;
        const isDim = state.parHoverId && !isHi;
        return `
          <g style="cursor:pointer;" opacity="${isDim ? 0.14 : (isHi ? 1 : (r.isPareto ? 0.92 : 0.48))}" data-spd-par-hover="${escHtml(r.m.id)}">
            <polyline points="${pts}" fill="none" stroke="${r.m.color}" stroke-width="${isHi ? 3.2 : (r.isPareto ? 2.2 : 1.4)}" stroke-dasharray="${r.isPareto ? '' : '4 3'}" />
            ${axes.map((ax, i) => `<circle cx="${axX(i).toFixed(1)}" cy="${valY(i, r.raw[ax.key]).toFixed(1)}" r="${isHi ? 4.2 : 2.8}" fill="${r.m.color}" />`).join('')}
          </g>`;
      }).join('');

      const paretoCount = rows.filter((r) => r.isPareto).length;
      const sortedList = [...rows].sort((a, b) => Number(b.isPareto) - Number(a.isPareto));

      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="parallel">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <label class="ag-spd-check"><input type="checkbox" ${state.parParetoOnly ? 'checked' : ''} data-spd-act="toggle-opt" data-val="parParetoOnly" /> ${escHtml(copy.parOnlyPareto)} · ${paretoCount}</label>
            </div>
            <div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.parHint)}</div>
          </div>
          <div class="ag-spd-split">
            <div class="ag-spd-plot">
              <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">
                ${axes.map((ax, i) => {
                  const x = axX(i);
                  const { lo, hi } = domains[i];
                  const topVal = ax.higher ? hi : lo;
                  const botVal = ax.higher ? lo : hi;
                  return `
                    <line x1="${x.toFixed(1)}" y1="${pad.t}" x2="${x.toFixed(1)}" y2="${pad.t + pH}" stroke="var(--spd-border-hover)" stroke-width="1.5" />
                    <text x="${x.toFixed(1)}" y="18" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--spd-text)">${escHtml(ax.label)}</text>
                    <text x="${x.toFixed(1)}" y="34" text-anchor="middle" font-size="10" fill="#10B981" class="ag-spd-mono">${escHtml(copy.parBestPrefix)} ${topVal.toFixed(1)}${escHtml(ax.unit)}</text>
                    <text x="${x.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${botVal.toFixed(1)}${escHtml(ax.unit)}</text>
                  `;
                }).join('')}
                ${linesSvg}
              </svg>
            </div>
            <div class="ag-spd-card" style="padding:12px; display:flex; flex-direction:column; gap:7px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span style="font-weight:700; font-size:12.5px;">${escHtml(copy.parSideTitle)}</span>
                <span class="ag-spd-mono" style="font-size:10.5px; color:#10B981;">${paretoCount} / ${rows.length}</span>
              </div>
              <div style="display:flex; flex-direction:column; gap:6px; max-height:365px; overflow-y:auto;">
                ${sortedList.map((r) => `
                  <div class="ag-spd-inset" style="padding:7px 9px; cursor:pointer; border-color:${state.parHoverId === r.m.id ? '#10B981' : 'var(--spd-border)'};" data-spd-par-hover="${escHtml(r.m.id)}">
                    <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; margin-bottom:3px;">
                      <span style="display:flex; align-items:center; gap:5px; font-weight:600;">
                        <span class="ag-spd-dot" style="background:${r.m.color};"></span>${escHtml(formatModelShortLabel(r.m, copy))}
                      </span>
                      <span class="ag-spd-mono" style="font-size:10px; padding:1px 5px; border-radius:4px; background:${r.isPareto ? 'rgba(16,185,129,0.16)' : 'var(--spd-card)'}; color:${r.isPareto ? '#10B981' : 'var(--spd-text-muted)'};">${escHtml(r.isPareto ? copy.parFrontierTag : copy.parDominatedTag)}</span>
                    </div>
                    <div class="ag-spd-mono" style="font-size:10px; color:var(--spd-text-sec); display:flex; justify-content:space-between;">
                      <span>${r.raw.tps.toFixed(0)} ${escHtml(copy.unitTps)}</span>
                      <span>TTFT ${r.raw.ttft.toFixed(1)}${escHtml(copy.unitSec)}</span>
                      <span>${Math.round(r.raw.stab)}</span>
                      <span>${r.st.ctxRetentionPct !== null ? `${r.st.ctxRetentionPct}%` : escHtml(copy.noDataDash)}</span>
                    </div>
                  </div>`).join('')}
              </div>
            </div>
          </div>
        </div>`;
    }

    /* ========================================================================
       视图 10：ITL 瀑布实景竞速（含 RAF 动画生命周期清理）
       ======================================================================== */
    function toggleWaterfallRace() {
      const copy = getCopy();
      if (state.wfRaceRunning) {
        stopWaterfallRace();
        renderWorkspace();
        return;
      }
      const sel = getSelected();
      if (!sel.length) return;
      const rows = sel.map((m) => {
        const st = getStats(m);
        const ttft = Math.max(0, pickStat(st.ttft, state.statMode));
        const tps = Math.max(0.5, pickDisplaySpeed(st));
        return { id: m.id, ttft, tps, total: ttft + state.wfTokens / tps };
      });
      const maxTotal = Math.max(1, ...rows.map((r) => r.total));

      state.wfRaceRunning = true;
      state.wfRaceElapsed = 0;
      const btn = wsEl.querySelector('[data-spd-wf-btn]');
      if (btn) btn.textContent = copy.wfStopRace;

      const nowFn = () => (typeof win?.performance?.now === 'function' ? win.performance.now() : Date.now());
      const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb) => setTimeout(() => cb(nowFn()), 16));
      const startTs = nowFn();
      const timeScale = Math.max(1.8, maxTotal / 4.2);

      function step(now) {
        if (disposed || !state.wfRaceRunning || state.view !== 'waterfall') {
          stopWaterfallRace();
          return;
        }
        const simSec = ((now - startTs) / 1000) * timeScale;
        state.wfRaceElapsed = Math.min(maxTotal, simSec);
        const clock = wsEl.querySelector('[data-spd-wf-clock]');
        if (clock) clock.textContent = `${copy.wfClockPrefix} ${state.wfRaceElapsed.toFixed(1)}${copy.unitSec} / ${maxTotal.toFixed(1)}${copy.unitSec}`;

        rows.forEach((r) => {
          const elT = wsEl.querySelector(`[data-spd-wft="${r.id}"]`);
          const elG = wsEl.querySelector(`[data-spd-wfg="${r.id}"]`);
          const elS = wsEl.querySelector(`[data-spd-wfs="${r.id}"]`);
          if (!elT || !elG || !elS) return;
          const curTtft = Math.min(r.ttft, simSec);
          const curGen = Math.max(0, Math.min(r.total - r.ttft, simSec - r.ttft));
          elT.style.width = `${(curTtft / maxTotal) * 100}%`;
          elG.style.width = `${(curGen / maxTotal) * 100}%`;
          if (simSec < r.ttft) elS.textContent = `${copy.wfThinking} ${simSec.toFixed(1)}${copy.unitSec}`;
          else if (simSec < r.total) elS.textContent = `${copy.wfStreaming} ${Math.min(state.wfTokens, Math.round((simSec - r.ttft) * r.tps))} / ${state.wfTokens}`;
          else elS.textContent = `${r.total.toFixed(1)}${copy.unitSec}`;
        });

        if (simSec < maxTotal) {
          wfRafId = rafFn(step);
        } else {
          stopWaterfallRace();
          const b = wsEl.querySelector('[data-spd-wf-btn]');
          if (b) b.textContent = copy.wfReplayRace;
        }
      }
      wfRafId = rafFn(step);
    }

    function renderWaterfall() {
      stopWaterfallRace();
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const L = Number(state.wfTokens) || 500;
      const rows = sel.map((m) => {
        const st = getStats(m);
        if (!(st.ttft.n > 0) || !(st.tps.n > 0)) return null;
        const ttft = Math.max(0, pickStat(st.ttft, state.statMode));
        const tps = Math.max(0.5, pickDisplaySpeed(st));
        const gen = L / tps;
        const total = ttft + gen;
        const itl = 1000 / tps;
        return { m, st, ttft, tps, gen, total, itl };
      }).filter(Boolean);
      if (!rows.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      rows.sort((a, b) => {
        if (state.wfSort === 'tps') return b.tps - a.tps;
        if (state.wfSort === 'ttft') return a.ttft - b.ttft;
        if (state.wfSort === 'itl') return a.itl - b.itl;
        return a.total - b.total;
      });

      const baseRow = rows.find((r) => r.m.id === state.baselineId) || rows[0];
      const maxTotal = Math.max(1, ...rows.map((r) => r.total));

      const wfSortOptions = [
        { value: 'total', label: copy.wfSortTotal },
        { value: 'ttft', label: copy.wfSortTtft },
        { value: 'tps', label: copy.wfSortTps },
        { value: 'itl', label: copy.wfSortItl }
      ];
      const wfSortLabel = wfSortOptions.find((o) => o.value === state.wfSort)?.label || copy.wfSortTotal;

      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="waterfall">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <span class="ag-spd-tag ag-spd-tag-est">${escHtml(copy.estTag)}</span>
              <div class="ag-spd-seg">
                ${[[200, copy.wfPreset200], [500, copy.wfPreset500], [1200, copy.wfPreset1200]].map(([tk, lb]) =>
                  `<button type="button" class="ag-spd-seg-btn ${L === tk ? 'is-active' : ''}" data-spd-act="set-num" data-key="wfTokens" data-val="${tk}">${escHtml(lb)}</button>`
                ).join('')}
              </div>
              ${renderStandardSelectTriggerHtml({
                act: 'select-opt',
                key: 'wfSort',
                value: state.wfSort,
                label: wfSortLabel,
                ariaLabel: copy.selectMetricAria,
                extraAttr: 'data-spd-wf-sort="true"'
              })}
            </div>
            <div class="ag-spd-toolbar-right">
              <span data-spd-wf-clock="true" class="ag-spd-mono" style="font-size:11px; color:var(--spd-text-sec);">${escHtml(copy.wfLegend)}</span>
              <button type="button" data-spd-wf-btn="true" class="ag-spd-btn ag-spd-btn-accent" data-spd-act="wf-race">${escHtml(copy.wfStartRace)}</button>
            </div>
          </div>
          <div class="ag-spd-wf-list">
            ${rows.map((r, i) => {
              const ttftPct = (r.ttft / maxTotal) * 100;
              const genPct = (r.gen / maxTotal) * 100;
              const ratio = baseRow.total / Math.max(0.05, r.total);
              const isBase = r.m.id === baseRow.m.id;
              return `
                <div class="ag-spd-wf-row ${isBase ? 'is-base' : ''}">
                  <div style="display:flex; align-items:center; gap:7px; min-width:0; cursor:pointer;" data-spd-act="baseline" data-val="${escHtml(r.m.id)}">
                    <span class="ag-spd-mono" style="font-size:11px; width:20px; color:${i === 0 ? '#10B981' : 'var(--spd-text-muted)'}; font-weight:700;">#${i + 1}</span>
                    <span class="ag-spd-dot" style="background:${r.m.color};"></span>
                    <div style="min-width:0;">
                      <div style="font-size:11.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(formatModelShortLabel(r.m, copy))}${isBase ? ' · 1.00×' : ''}</div>
                      <div class="ag-spd-mono" style="font-size:10px; color:var(--spd-text-muted);">ITL ${r.itl.toFixed(1)} ms/tok · ${r.tps.toFixed(1)} ${escHtml(copy.unitTps)}</div>
                    </div>
                  </div>
                  <div class="ag-spd-wf-track" tabindex="0" role="img"
                    data-spd-readout-bar="true"
                    data-scale-max="${maxTotal.toFixed(2)}"
                    data-unit="${escHtml(copy.unitSec)}"
                    data-model-label="${escHtml(formatModelFullLabel(r.m, copy))}"
                    data-metric-name="${escHtml(`${L} ${copy.unitTok} ${copy.estTag}`)}"
                    data-actual-text="${escHtml(`${r.total.toFixed(1)} ${copy.unitSec}`)}"
                    data-sample-text="${escHtml(`${copy.wfWaitLabel} ${r.ttft.toFixed(1)}s + ${copy.wfGenLabel} ${r.gen.toFixed(1)}s`)}"
                    data-fill-pct="${(ttftPct + genPct).toFixed(1)}">
                    <div data-spd-wft="${escHtml(r.m.id)}" class="ag-spd-wf-ttft" style="width:${ttftPct.toFixed(2)}%;"></div>
                    <div data-spd-wfg="${escHtml(r.m.id)}" class="ag-spd-wf-gen" style="width:${genPct.toFixed(2)}%; background:${r.m.color};"></div>
                    <div class="ag-spd-bar-cursor"></div>
                    <span data-spd-wfs="${escHtml(r.m.id)}" class="ag-spd-mono" style="position:absolute; right:8px; font-size:10.5px; font-weight:600; color:var(--spd-text);">${r.total.toFixed(1)}${escHtml(copy.unitSec)}</span>
                  </div>
                  <div class="ag-spd-mono" style="display:flex; align-items:center; justify-content:flex-end; gap:9px; font-size:11px;">
                    <span style="color:var(--spd-text-sec);">${escHtml(copy.wfWaitLabel)} ${r.ttft.toFixed(1)}${escHtml(copy.unitSec)} + ${escHtml(copy.wfGenLabel)} ${r.gen.toFixed(1)}${escHtml(copy.unitSec)}</span>
                    <span style="padding:2px 6px; border-radius:4px; font-size:10.5px; font-weight:700; background:${isBase ? 'rgba(16,185,129,0.16)' : 'var(--spd-inset)'}; color:${ratio >= 1.05 ? '#10B981' : (ratio <= 0.95 ? '#F97316' : 'var(--spd-text)')};">${isBase ? '1.00×' : `${ratio.toFixed(2)}×`}</span>
                  </div>
                </div>`;
            }).join('')}
          </div>
        </div>`;

      const wfSortTrig = wsEl.querySelector('[data-spd-wf-sort]');
      if (wfSortTrig) {
        registerSelectTrigger(wfSortTrig, wfSortOptions, state.wfSort, (val) => {
          state.wfSort = val;
          renderWorkspace();
        });
      }
      attachInteractiveBars();
    }

    /* ========================================================================
       视图 11：世代跃迁哑铃与 1vN 全池倍率发散
       ======================================================================== */
    function renderDumbbell() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const baseModel = getModel(state.baselineId) || sel[0];
      const targetModel = getModel(state.dumbTargetId) || sel.find((m) => m.id !== baseModel.id) || baseModel;
      const baseSt = getStats(baseModel);
      const targSt = getStats(targetModel);
      const isPair = state.dumbMode === 'pair';

      const metrics = [
        { key: 'tps', label: copy.dumbMetricTps, unit: copy.unitTps, higher: true, b: pickDisplaySpeed(baseSt), t: pickDisplaySpeed(targSt) },
        { key: 'ttft', label: copy.dumbMetricTtft, unit: copy.unitSec, higher: false, b: pickStat(baseSt.ttft, state.statMode), t: pickStat(targSt.ttft, state.statMode) },
        { key: 'total150', label: copy.dumbMetricT150, unit: copy.unitSec, higher: false, b: pickStat(baseSt.total150, state.statMode), t: pickStat(targSt.total150, state.statMode) },
        { key: 'total500', label: copy.dumbMetricT500, unit: copy.unitSec, higher: false, b: pickStat(baseSt.total500, state.statMode), t: pickStat(targSt.total500, state.statMode) },
        { key: 'total1500', label: copy.dumbMetricT1500, unit: copy.unitSec, higher: false, b: pickStat(baseSt.total1500, state.statMode), t: pickStat(targSt.total1500, state.statMode) },
        { key: 'p10tps', label: copy.dumbMetricP10, unit: copy.unitTps, higher: true, b: baseSt.tps.p10, t: targSt.tps.p10 }
      ];

      const speedGain = (b, t, higher) => (higher ? (t / Math.max(0.01, b)) : (b / Math.max(0.01, t)));
      const pctGain = (b, t, higher) => Math.round((speedGain(b, t, higher) - 1) * 100);

      let mainVisual = '';
      if (isPair) {
        const ctxDiff = (baseSt.ctxRetentionPct !== null && targSt.ctxRetentionPct !== null)
          ? (targSt.ctxRetentionPct - baseSt.ctxRetentionPct)
          : null;
        const heroCards = [
          { title: copy.dumbKpiTps, mult: speedGain(metrics[0].b, metrics[0].t, true), sub: `${metrics[0].b.toFixed(1)} → ${metrics[0].t.toFixed(1)} ${copy.unitTps}` },
          { title: copy.dumbKpiTtft, mult: speedGain(metrics[1].b, metrics[1].t, false), sub: `${metrics[1].b.toFixed(2)}${copy.unitSec} → ${metrics[1].t.toFixed(2)}${copy.unitSec}` },
          { title: copy.dumbKpiT500, mult: speedGain(metrics[3].b, metrics[3].t, false), sub: `${metrics[3].b.toFixed(1)}${copy.unitSec} → ${metrics[3].t.toFixed(1)}${copy.unitSec}` },
          { title: copy.dumbKpiCtx, rawDiff: ctxDiff, sub: ctxDiff !== null ? `${baseSt.ctxRetentionPct}% → ${targSt.ctxRetentionPct}%` : copy.insufficientFieldBadge }
        ];

        const W = 940;
        const rowH = 54;
        const topM = 34;
        const botM = 20;
        const leftM = 160;
        const rightM = 165;
        const H = topM + metrics.length * rowH + botM;
        const pW = W - leftM - rightM;

        const rowsSvg = metrics.map((mt, idx) => {
          const y = topM + idx * rowH + rowH / 2;
          const domMax = Math.max(mt.b, mt.t, 1) * 1.18;
          const sx = (v) => leftM + (Math.max(0, v) / domMax) * pW;
          const xB = sx(mt.b);
          const xT = sx(mt.t);
          const mult = speedGain(mt.b, mt.t, mt.higher);
          const better = mult >= 1.01;
          const worse = mult <= 0.99;
          const accent = better ? '#10B981' : (worse ? '#F97316' : 'var(--spd-text-sec)');
          const badgeTxt = Math.abs(mt.b - mt.t) < 1e-4
            ? copy.dumbTie
            : (mult >= 1 ? `${mult.toFixed(2)}× ${copy.dumbFasterSuffix}` : `${(1 / Math.max(0.01, mult)).toFixed(2)}× ${copy.dumbSlowerSuffix}`);
          return `
            <g>
              <line x1="${leftM}" y1="${y}" x2="${W - rightM}" y2="${y}" stroke="var(--spd-grid)" stroke-width="1" />
              <text x="${leftM - 14}" y="${y + 4}" text-anchor="end" font-size="11.5" font-weight="600" fill="var(--spd-text)">${escHtml(mt.label)}</text>
              <text x="${leftM - 14}" y="${y + 16}" text-anchor="end" font-size="9.5" fill="var(--spd-text-muted)">${escHtml(mt.higher ? copy.dumbHigherBetter : copy.dumbLowerBetter)}</text>
              <line x1="${xB.toFixed(1)}" y1="${y}" x2="${xT.toFixed(1)}" y2="${y}" stroke="${accent}" stroke-width="4" stroke-linecap="round" opacity="0.72" />
              <circle cx="${xB.toFixed(1)}" cy="${y}" r="6.5" fill="var(--spd-plot)" stroke="${baseModel.color}" stroke-width="2.4" />
              <text x="${xB.toFixed(1)}" y="${y - 12}" text-anchor="middle" font-size="10" fill="var(--spd-text-sec)" class="ag-spd-mono">${mt.b.toFixed(mt.unit === copy.unitSec ? 2 : 1)}</text>
              <circle cx="${xT.toFixed(1)}" cy="${y}" r="7.5" fill="${targetModel.color}" stroke="var(--spd-plot)" stroke-width="1.8" />
              <text x="${xT.toFixed(1)}" y="${y + 20}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--spd-text)" class="ag-spd-mono">${mt.t.toFixed(mt.unit === copy.unitSec ? 2 : 1)}${mt.unit === copy.unitSec ? copy.unitSec : ''}</text>
              <rect x="${W - rightM + 16}" y="${y - 12}" width="134" height="24" rx="6" fill="var(--spd-inset)" stroke="${better ? 'rgba(16,185,129,0.45)' : (worse ? 'rgba(249,115,22,0.4)' : 'var(--spd-border)')}" />
              <text x="${W - rightM + 83}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${accent}" class="ag-spd-mono">${escHtml(badgeTxt)}</text>
            </g>`;
        }).join('');

        mainVisual = `
          <div class="ag-spd-kpi-grid">
            ${heroCards.map((c) => {
              const isGood = c.rawDiff !== undefined ? (c.rawDiff === null || c.rawDiff >= 0) : c.mult >= 1;
              const mainVal = c.rawDiff !== undefined
                ? (c.rawDiff === null ? copy.noDataDash : `${c.rawDiff >= 0 ? '+' : ''}${c.rawDiff}%`)
                : `${c.mult.toFixed(2)}×`;
              return `
                <div class="ag-spd-kpi">
                  <span style="font-size:11px; color:var(--spd-text-sec);">${escHtml(c.title)}</span>
                  <span class="ag-spd-mono" style="font-size:21px; font-weight:800; color:${isGood ? '#10B981' : '#F97316'}; letter-spacing:-0.02em;">${escHtml(mainVal)}</span>
                  <span class="ag-spd-mono" style="font-size:10.5px; color:var(--spd-text-muted);">${escHtml(c.sub)}</span>
                </div>`;
            }).join('')}
          </div>
          <div class="ag-spd-plot">
            <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">
              <g font-size="10.5" fill="var(--spd-text-sec)">
                <circle cx="${leftM + 6}" cy="16" r="5" fill="var(--spd-plot)" stroke="${baseModel.color}" stroke-width="2.2" />
                <text x="${leftM + 16}" y="20">${escHtml(copy.dumbBaseLabel)} · ${escHtml(formatModelShortLabel(baseModel, copy))}</text>
                <circle cx="${leftM + 250}" cy="16" r="5.5" fill="${targetModel.color}" />
                <text x="${leftM + 260}" y="20" font-weight="600" fill="var(--spd-text)">${escHtml(copy.dumbTargetLabel)} · ${escHtml(formatModelShortLabel(targetModel, copy))}</text>
              </g>
              ${rowsSvg}
            </svg>
          </div>`;
      } else {
        const fm = state.dumbFieldMetric;
        const fmMeta = {
          tps: { higher: true, get: (st) => pickDisplaySpeed(st), unit: copy.unitTps },
          ttft: { higher: false, get: (st) => pickStat(st.ttft, state.statMode), unit: copy.unitSec },
          eff500: { higher: true, get: (st) => pickStat(st.eff500, state.statMode), unit: copy.unitTps },
          total1500: { higher: false, get: (st) => pickStat(st.total1500, state.statMode), unit: copy.unitSec }
        }[fm] || { higher: true, get: (st) => pickStat(st.eff500, state.statMode), unit: copy.unitTps };

        const baseVal = fmMeta.get(baseSt);
        const items = sel.map((m) => {
          const st = getStats(m);
          const val = fmMeta.get(st);
          const pct = pctGain(baseVal, val, fmMeta.higher);
          return { m, val, pct };
        }).sort((a, b) => b.pct - a.pct);
        const maxAbs = Math.max(40, ...items.map((x) => Math.abs(x.pct))) * 1.15;

        mainVisual = `
          <div class="ag-spd-card" style="padding:12px 14px; display:flex; flex-direction:column; gap:8px; max-height:520px; overflow-y:auto;">
            <div style="display:flex; justify-content:space-between; font-size:11px; color:var(--spd-text-sec); padding-bottom:6px; border-bottom:1px solid var(--spd-border); flex-wrap:wrap; gap:6px;">
              <span>${escHtml(copy.dumbFieldAnchor)} · <strong style="color:#10B981;">${escHtml(formatModelFullLabel(baseModel, copy))}</strong> · ${baseVal.toFixed(1)} ${escHtml(fmMeta.unit)}</span>
              <span>${escHtml(copy.dumbFieldAxisHint)}</span>
            </div>
            ${items.map((x) => {
              const isBase = x.m.id === baseModel.id;
              const barW = Math.min(48, (Math.abs(x.pct) / maxAbs) * 48);
              const leftPct = x.pct >= 0 ? 50 : (50 - barW);
              const col = isBase ? '#10B981' : (x.pct >= 0 ? '#10B981' : '#F97316');
              return `
                <div style="display:grid; grid-template-columns:195px 1fr 145px; align-items:center; gap:10px; padding:4px 0;">
                  <div style="display:flex; align-items:center; gap:6px; min-width:0; cursor:pointer;" data-spd-act="baseline" data-val="${escHtml(x.m.id)}">
                    <span class="ag-spd-dot" style="background:${x.m.color};"></span>
                    <span style="font-size:11.5px; font-weight:${isBase ? 700 : 500}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(formatModelShortLabel(x.m, copy))}${isBase ? ' · 1.00×' : ''}</span>
                  </div>
                  <div style="position:relative; height:18px; background:var(--spd-inset); border-radius:4px;">
                    <div style="position:absolute; left:50%; top:0; bottom:0; width:1.5px; background:var(--spd-border-strong);"></div>
                    ${!isBase ? `<div style="position:absolute; left:${leftPct.toFixed(2)}%; width:${barW.toFixed(2)}%; top:3px; bottom:3px; border-radius:3px; background:${col}; opacity:0.88;"></div>` : ''}
                  </div>
                  <div class="ag-spd-mono" style="text-align:right; font-size:11px;">
                    <strong style="color:${col};">${isBase ? '1.00×' : `${x.pct > 0 ? '+' : ''}${x.pct}%`}</strong>
                    <span style="color:var(--spd-text-muted); font-size:10px;"> · ${x.val.toFixed(1)}</span>
                  </div>
                </div>`;
            }).join('')}
          </div>`;
      }

      const modelOpts = sel.map((m) => ({ value: m.id, label: formatModelShortLabel(m, copy) }));
      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="dumbbell">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <div class="ag-spd-seg">
                <button type="button" class="ag-spd-seg-btn ${isPair ? 'is-active' : ''}" data-spd-act="set-opt" data-key="dumbMode" data-val="pair">${escHtml(copy.dumbModePair)}</button>
                <button type="button" class="ag-spd-seg-btn ${!isPair ? 'is-active' : ''}" data-spd-act="set-opt" data-key="dumbMode" data-val="field">${escHtml(copy.dumbModeField)}</button>
              </div>
              <span style="font-size:11px; color:var(--spd-text-sec); display:inline-flex; align-items:center; gap:5px;">
                ${escHtml(copy.dumbBaseLabel)}
                ${renderStandardSelectTriggerHtml({
                  act: 'baseline-select',
                  value: baseModel.id,
                  label: formatModelShortLabel(baseModel, copy),
                  ariaLabel: copy.selectBaselineAria,
                  extraAttr: 'data-spd-dumb-base="true"'
                })}
              </span>
              ${isPair ? `
                <span style="font-size:11px; color:var(--spd-text-sec); display:inline-flex; align-items:center; gap:5px;">
                  ${escHtml(copy.dumbTargetLabel)}
                  ${renderStandardSelectTriggerHtml({
                    act: 'select-opt',
                    key: 'dumbTargetId',
                    value: targetModel.id,
                    label: formatModelShortLabel(targetModel, copy),
                    ariaLabel: copy.selectTargetAria,
                    extraAttr: 'data-spd-dumb-target="true"'
                  })}
                </span>` : `
                <div class="ag-spd-seg">
                  ${[['tps', copy.dumbFieldTps], ['ttft', copy.dumbFieldTtft], ['eff500', copy.dumbFieldEff500], ['total1500', copy.dumbFieldT1500]].map(([k, lb]) =>
                    `<button type="button" class="ag-spd-seg-btn ${state.dumbFieldMetric === k ? 'is-active' : ''}" data-spd-act="set-opt" data-key="dumbFieldMetric" data-val="${k}">${escHtml(lb)}</button>`
                  ).join('')}
                </div>`}
            </div>
            <div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.dumbHint)}</div>
          </div>
          ${mainVisual}
        </div>`;
      const baseTrig = wsEl.querySelector('[data-spd-dumb-base]');
      const targetTrig = wsEl.querySelector('[data-spd-dumb-target]');
      if (baseTrig) registerSelectTrigger(baseTrig, modelOpts, baseModel.id, (val) => setBaseline(val));
      if (targetTrig) registerSelectTrigger(targetTrig, modelOpts, targetModel.id, (val) => { state.dumbTargetId = val; renderWorkspace(); });
    }

    /* ========================================================================
       视图 12：思考档位缩放曲线
       ======================================================================== */
    function renderEffortScaling() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const metric = state.effortMetric;
      const meta = {
        tps: { label: copy.effortMetricTps, unit: copy.unitTps, get: (st) => st.tps, higher: true },
        ttft: { label: copy.effortMetricTtft, unit: copy.unitSec, get: (st) => st.ttft, higher: false },
        total500: { label: copy.effortMetricT500, unit: copy.unitSec, get: (st) => st.total500, higher: false },
        eff500: { label: copy.effortMetricEff500, unit: copy.unitTps, get: (st) => st.eff500, higher: true }
      }[metric] || { label: copy.effortMetricTps, unit: copy.unitTps, get: (st) => st.tps, higher: true };

      const hasXhigh = sel.some((m) => m.tierKey === 'xhigh');
      const tiers = hasXhigh ? ['low', 'medium', 'high', 'xhigh'] : ['low', 'medium', 'high'];
      const tierLabels = tiers.map((t) => formatTierLabel(t, copy));
      const famSlugs = [...new Set(sel.map((m) => m.familySlug))];

      const famSeries = famSlugs.map((slug) => {
        const members = sel.filter((m) => m.familySlug === slug).map((m) => ({ m, st: getStats(m) }));
        const color = members[0].m.color;
        const famName = members[0].m.family;
        const byTier = tiers.map((t) => {
          const grp = members.filter((x) => x.m.tierKey === t && meta.get(x.st).n > 0);
          if (!grp.length) return null;
          const vals = grp.map((x) => pickStat(meta.get(x.st), state.statMode));
          const p25s = grp.map((x) => meta.get(x.st).p25);
          const p75s = grp.map((x) => meta.get(x.st).p75);
          const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
          return { tier: t, val: avg, p25: Math.min(...p25s), p75: Math.max(...p75s), members: grp };
        });
        return { fam: famName, color, byTier, count: members.length };
      });

      const allY = famSeries.flatMap((f) => f.byTier.filter(Boolean).flatMap((t) => [t.p25, t.p75, t.val]));
      const maxY = Math.max(10, ...(allY.length ? allY : [10])) * 1.15;
      const minY = 0;

      const W = 820;
      const H = 440;
      const pad = { t: 28, r: 78, b: 44, l: 60 };
      const pW = W - pad.l - pad.r;
      const pH = H - pad.t - pad.b;
      const sx = (ti) => pad.l + (ti / Math.max(1, tiers.length - 1)) * pW;
      const sy = (v) => pad.t + pH - ((Math.max(0, v) - minY) / Math.max(1e-6, maxY - minY)) * pH;
      const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => minY + f * (maxY - minY));

      let seriesSvg = '';
      famSeries.forEach((f) => {
        const valid = f.byTier.map((d, i) => (d ? { ...d, ti: i } : null)).filter(Boolean);
        if (!valid.length) return;
        if (state.effortShowBand && valid.length >= 2) {
          const upper = valid.map((v) => `${sx(v.ti).toFixed(1)},${sy(v.p75).toFixed(1)}`).join(' ');
          const lower = [...valid].reverse().map((v) => `${sx(v.ti).toFixed(1)},${sy(v.p25).toFixed(1)}`).join(' ');
          seriesSvg += `<polygon points="${upper} ${lower}" fill="${f.color}" fill-opacity="0.11" />`;
        }
        if (valid.length >= 2) {
          const pts = valid.map((v) => `${sx(v.ti).toFixed(1)},${sy(v.val).toFixed(1)}`).join(' ');
          seriesSvg += `<polyline points="${pts}" fill="none" stroke="${f.color}" stroke-width="2.6" opacity="0.92" />`;
        }
        valid.forEach((v) => {
          const cx = sx(v.ti);
          const cy = sy(v.val);
          if (v.members.length > 1) {
            v.members.forEach((mb, k) => {
              const mv = pickStat(meta.get(mb.st), state.statMode);
              const ox = (k - (v.members.length - 1) / 2) * 14;
              const my = sy(mv);
              const tipHtml = `<div style="font-weight:700;">${escHtml(formatModelFullLabel(mb.m, copy))}</div><div class="ag-spd-mono">${escHtml(meta.label)} · <strong>${mv.toFixed(1)} ${escHtml(meta.unit)}</strong></div>`;
              seriesSvg += `
                <line x1="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(cx + ox).toFixed(1)}" y2="${my.toFixed(1)}" stroke="${mb.m.color}" stroke-width="1.1" stroke-dasharray="2 2" opacity="0.65" />
                <circle cx="${(cx + ox).toFixed(1)}" cy="${my.toFixed(1)}" r="4.8" fill="${mb.m.color}" stroke="var(--spd-plot)" stroke-width="1.4" style="cursor:pointer;" data-spd-tip="${escHtml(tipHtml)}" />`;
            });
          } else {
            const mb = v.members[0];
            const tipHtml = `<div style="font-weight:700;">${escHtml(formatModelFullLabel(mb.m, copy))}</div><div class="ag-spd-mono">${escHtml(meta.label)} · <strong>${v.val.toFixed(1)} ${escHtml(meta.unit)}</strong> · IQR ${v.p25.toFixed(1)}–${v.p75.toFixed(1)}</div>`;
            seriesSvg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5.6" fill="${f.color}" stroke="var(--spd-plot)" stroke-width="1.6" style="cursor:pointer;" data-spd-tip="${escHtml(tipHtml)}" />`;
          }
        });
        const last = valid[valid.length - 1];
        const shortFam = stripParens(f.fam).replace(/^Gemini 4\s+/i, '').replace(/^Claude\s+/i, '');
        seriesSvg += `<text x="${(sx(last.ti) + 10).toFixed(1)}" y="${(sy(last.val) + 4).toFixed(1)}" font-size="10.5" font-weight="600" fill="${f.color}">${escHtml(shortFam)}</text>`;
      });

      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="effort">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <div class="ag-spd-seg">
                <button type="button" class="ag-spd-seg-btn ${metric === 'tps' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="effortMetric" data-val="tps">${escHtml(copy.effortMetricTps)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'ttft' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="effortMetric" data-val="ttft">${escHtml(copy.effortMetricTtft)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'total500' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="effortMetric" data-val="total500">${escHtml(copy.effortMetricT500)}</button>
                <button type="button" class="ag-spd-seg-btn ${metric === 'eff500' ? 'is-active' : ''}" data-spd-act="set-opt" data-key="effortMetric" data-val="eff500">${escHtml(copy.effortMetricEff500)}</button>
              </div>
              <label class="ag-spd-check"><input type="checkbox" ${state.effortShowBand ? 'checked' : ''} data-spd-act="toggle-opt" data-val="effortShowBand" /> ${escHtml(copy.effortShowBand)}</label>
            </div>
            <div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.effortHint)}</div>
          </div>
          <div class="ag-spd-split">
            <div class="ag-spd-plot">
              <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">
                ${yTicks.map((v) => `
                  <line x1="${pad.l}" y1="${sy(v).toFixed(1)}" x2="${pad.l + pW}" y2="${sy(v).toFixed(1)}" stroke="var(--spd-grid)" />
                  <text x="${pad.l - 8}" y="${(sy(v) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${v.toFixed(1)}</text>
                `).join('')}
                ${tierLabels.map((lb, i) => `
                  <line x1="${sx(i).toFixed(1)}" y1="${pad.t}" x2="${sx(i).toFixed(1)}" y2="${pad.t + pH}" stroke="var(--spd-grid)" stroke-dasharray="3 3" />
                  <text x="${sx(i).toFixed(1)}" y="${H - 16}" text-anchor="middle" font-size="11" font-weight="600" fill="var(--spd-text)">${escHtml(lb)}</text>
                `).join('')}
                ${seriesSvg}
                <text x="16" y="${pad.t + pH / 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)" transform="rotate(-90 16 ${pad.t + pH / 2})">${escHtml(meta.label)}</text>
              </svg>
            </div>
            <div class="ag-spd-card" style="padding:12px; display:flex; flex-direction:column; gap:8px;">
              <div style="font-weight:700; font-size:12.5px;">${escHtml(copy.effortSideTitle)}</div>
              <div style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.effortSideHint)}</div>
              <div style="display:flex; flex-direction:column; gap:7px; max-height:345px; overflow-y:auto;">
                ${famSeries.map((f) => {
                  const present = f.byTier.filter(Boolean);
                  const first = present[0];
                  const last = present[present.length - 1];
                  let deltaHtml = `<span style="color:var(--spd-text-muted);">${escHtml(copy.effortSingleTier)}</span>`;
                  if (present.length >= 2) {
                    const ratio = last.val / Math.max(0.01, first.val);
                    const pct = Math.round((ratio - 1) * 100);
                    const col = (meta.higher ? pct >= 0 : pct <= 0) ? '#10B981' : '#F97316';
                    deltaHtml = `<span style="color:${col}; font-weight:700;">${escHtml(formatTierLabel(first.tier, copy))}→${escHtml(formatTierLabel(last.tier, copy))} ${pct >= 0 ? '+' : ''}${pct}%</span>`;
                  }
                  return `
                    <div class="ag-spd-inset" style="padding:8px 10px; display:flex; flex-direction:column; gap:4px;">
                      <div style="display:flex; justify-content:space-between; font-size:11.5px;">
                        <span style="display:flex; align-items:center; gap:5px; font-weight:600;"><span class="ag-spd-dot" style="background:${f.color};"></span>${escHtml(f.fam)}</span>
                        <span class="ag-spd-mono" style="font-size:10.5px;">${deltaHtml}</span>
                      </div>
                      <div class="ag-spd-mono" style="display:flex; gap:6px; font-size:10.5px; color:var(--spd-text-sec);">
                        ${f.byTier.map((d, idx) => `<span style="flex:1; padding:2px 5px; border-radius:4px; background:var(--spd-card); text-align:center;">${escHtml(tierLabels[idx])} ${d ? d.val.toFixed(1) : copy.noDataDash}</span>`).join('')}
                      </div>
                    </div>`;
                }).join('')}
              </div>
            </div>
          </div>
        </div>`;
    }

    /* ========================================================================
       视图 13：基准柱图与 95% 置信区间
       ======================================================================== */
    function renderReleaseBars() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const isIndex = state.rbScale === 'index';
      const rows = sel.map((m) => ({ m, st: getStats(m) }));
      const baseRow = rows.find((r) => r.m.id === state.baselineId) || rows[0];
      const heroId = state.rbHeroId || rows[0].m.id;

      const getLongCtx = (st) => {
        const pop = st.ctxBuckets.filter((b) => b.n > 0 && b.tps !== null);
        if (pop.length) {
          const last = pop[pop.length - 1];
          return { v: last.tps, ci: last.ci95Tps || st.tps.ci95 };
        }
        return { v: st.tps.p50, ci: st.tps.ci95 };
      };

      const suites = [
        { key: 'tps', label: copy.rbSuiteTps, get: (st) => ({ v: st.tps.mean, ci: st.tps.ci95 }) },
        { key: 'eff150', label: copy.rbSuiteEff150, get: (st) => ({ v: st.eff150.mean, ci: st.eff150.ci95 }) },
        { key: 'eff500', label: copy.rbSuiteEff500, get: (st) => ({ v: st.eff500.mean, ci: st.eff500.ci95 }) },
        { key: 'eff1500', label: copy.rbSuiteEff1500, get: (st) => ({ v: st.eff1500.mean, ci: st.eff1500.ci95 }) },
        { key: 'ctxLong', label: copy.rbSuiteCtx, get: (st) => getLongCtx(st) },
        { key: 'p10', label: copy.rbSuiteP10, get: (st) => ({ v: st.tps.p10, ci: st.tps.ci95 * 0.85 }) }
      ];

      const data = suites.map((s) => {
        const bv = Math.max(0.1, s.get(baseRow.st).v);
        return {
          suite: s,
          bars: rows.map((r) => {
            const raw = s.get(r.st);
            const val = isIndex ? (raw.v / bv) * 100 : raw.v;
            const ci = isIndex ? (raw.ci / bv) * 100 : raw.ci;
            return { m: r.m, val, ci };
          })
        };
      });

      const maxY = Math.max(isIndex ? 130 : 80, ...data.flatMap((g) => g.bars.map((b) => b.val + b.ci))) * 1.14;
      const barW = Math.max(12, Math.min(28, Math.floor(130 / Math.max(2, rows.length))));
      const barGap = 4;
      const grpW = rows.length * (barW + barGap) + 34;
      const pad = { t: 28, r: 24, b: 48, l: 54 };
      const W = Math.max(880, pad.l + pad.r + suites.length * grpW);
      const H = 410;
      const pH = H - pad.t - pad.b;
      const sy = (v) => pad.t + pH - (Math.max(0, v) / Math.max(1e-6, maxY)) * pH;
      const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxY);

      let groupsSvg = '';
      data.forEach((g, gi) => {
        const gx = pad.l + gi * grpW + 17;
        const gCenter = gx + (rows.length * (barW + barGap) - barGap) / 2;
        g.bars.forEach((b, bi) => {
          const bx = gx + bi * (barW + barGap);
          const by = sy(b.val);
          const bh = Math.max(2, pad.t + pH - by);
          const isHero = b.m.id === heroId;
          const muted = state.rbFocusMode && !isHero;
          const fillCol = muted ? 'var(--spd-text-muted)' : b.m.color;
          const fillOp = muted ? 0.34 : 0.92;
          const ciHi = sy(Math.min(maxY, b.val + b.ci));
          const ciLo = sy(Math.max(0, b.val - b.ci));
          const tipHtml = `<div style="font-weight:700;">${escHtml(formatModelFullLabel(b.m, copy))} · ${escHtml(g.suite.label)}</div><div class="ag-spd-mono"><strong>${b.val.toFixed(1)}${isIndex ? '' : ` ${copy.unitTps}`}</strong> ± ${b.ci.toFixed(1)} · 95% CI</div>`;

          groupsSvg += `
            <g style="cursor:pointer;" data-spd-act="set-opt" data-key="rbHeroId" data-val="${escHtml(b.m.id)}" data-spd-tip="${escHtml(tipHtml)}">
              <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW}" height="${bh.toFixed(1)}" rx="3" fill="${fillCol}" fill-opacity="${fillOp}" />
              ${state.rbShowCI && b.ci > 0 ? `
                <line x1="${(bx + barW / 2).toFixed(1)}" y1="${ciHi.toFixed(1)}" x2="${(bx + barW / 2).toFixed(1)}" y2="${ciLo.toFixed(1)}" stroke="var(--spd-text)" stroke-width="1.2" opacity="${muted ? 0.35 : 0.85}" />
                <line x1="${(bx + barW / 2 - 3.5).toFixed(1)}" y1="${ciHi.toFixed(1)}" x2="${(bx + barW / 2 + 3.5).toFixed(1)}" y2="${ciHi.toFixed(1)}" stroke="var(--spd-text)" stroke-width="1.2" opacity="${muted ? 0.35 : 0.85}" />
                <line x1="${(bx + barW / 2 - 3.5).toFixed(1)}" y1="${ciLo.toFixed(1)}" x2="${(bx + barW / 2 + 3.5).toFixed(1)}" y2="${ciLo.toFixed(1)}" stroke="var(--spd-text)" stroke-width="1.2" opacity="${muted ? 0.35 : 0.85}" />
              ` : ''}
              ${(barW >= 18 || isHero) ? `<text x="${(bx + barW / 2).toFixed(1)}" y="${(ciHi - 5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="${isHero ? 700 : 500}" fill="${muted ? 'var(--spd-text-muted)' : 'var(--spd-text)'}" class="ag-spd-mono">${Math.round(b.val)}</text>` : ''}
            </g>`;
        });
        groupsSvg += `<text x="${gCenter.toFixed(1)}" y="${H - 18}" text-anchor="middle" font-size="11" font-weight="600" fill="var(--spd-text)">${escHtml(g.suite.label)}</text>`;
      });

      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="releasebars">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <div class="ag-spd-seg">
                <button type="button" class="ag-spd-seg-btn ${isIndex ? 'is-active' : ''}" data-spd-act="set-opt" data-key="rbScale" data-val="index">${escHtml(copy.rbScaleIndex)}</button>
                <button type="button" class="ag-spd-seg-btn ${!isIndex ? 'is-active' : ''}" data-spd-act="set-opt" data-key="rbScale" data-val="raw">${escHtml(copy.rbScaleRaw)}</button>
              </div>
              <label class="ag-spd-check"><input type="checkbox" ${state.rbShowCI ? 'checked' : ''} data-spd-act="toggle-opt" data-val="rbShowCI" /> ${escHtml(copy.rbShowCi)}</label>
              <label class="ag-spd-check"><input type="checkbox" ${state.rbFocusMode ? 'checked' : ''} data-spd-act="toggle-opt" data-val="rbFocusMode" /> ${escHtml(copy.rbFocusMode)}</label>
            </div>
            <div class="ag-spd-toolbar-right">
              <span style="font-size:11px; color:var(--spd-text-sec);">${escHtml(copy.rbHeroLabel)}</span>
              ${renderStandardSelectTriggerHtml({
                act: 'select-opt',
                key: 'rbHeroId',
                value: heroId,
                label: formatModelShortLabel(rows.find((r) => r.m.id === heroId)?.m || rows[0].m, copy),
                ariaLabel: copy.selectHeroAria,
                extraAttr: 'data-spd-rb-hero="true"'
              })}
            </div>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:10px; font-size:11px; color:var(--spd-text-sec);">
            ${rows.map((r) => {
              const isHero = r.m.id === heroId;
              return `<span style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; opacity:${state.rbFocusMode && !isHero ? 0.5 : 1}; font-weight:${isHero ? 700 : 500};" data-spd-act="set-opt" data-key="rbHeroId" data-val="${escHtml(r.m.id)}">
                <span class="ag-spd-dot" style="background:${state.rbFocusMode && !isHero ? 'var(--spd-text-muted)' : r.m.color};"></span>${escHtml(formatModelShortLabel(r.m, copy))}${r.m.id === baseRow.m.id ? ' · 100' : ''}
              </span>`;
            }).join('')}
          </div>
          <div class="ag-spd-plot" style="overflow-x:auto;">
            <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="min-width:100%; height:auto; display:block;">
              ${yTicks.map((v) => `
                <line x1="${pad.l}" y1="${sy(v).toFixed(1)}" x2="${W - pad.r}" y2="${sy(v).toFixed(1)}" stroke="var(--spd-grid)" />
                <text x="${pad.l - 8}" y="${(sy(v) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--spd-text-muted)" class="ag-spd-mono">${Math.round(v)}</text>
              `).join('')}
              ${isIndex ? `
                <line x1="${pad.l}" y1="${sy(100).toFixed(1)}" x2="${W - pad.r}" y2="${sy(100).toFixed(1)}" stroke="#10B981" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.75" />
                <text x="${W - pad.r}" y="${(sy(100) - 5).toFixed(1)}" text-anchor="end" font-size="10" font-weight="600" fill="#10B981" class="ag-spd-mono">${escHtml(copy.rbBaseLine)} · ${escHtml(formatModelShortLabel(baseRow.m, copy))}</text>
              ` : ''}
              ${groupsSvg}
              <text x="15" y="${pad.t + pH / 2}" text-anchor="middle" font-size="10.5" fill="var(--spd-text-sec)" transform="rotate(-90 15 ${pad.t + pH / 2})">${escHtml(isIndex ? copy.rbAxisIndex : copy.rbAxisRaw)}</text>
            </svg>
          </div>
        </div>`;
      const rbHeroTrig = wsEl.querySelector('[data-spd-rb-hero]');
      if (rbHeroTrig) {
        registerSelectTrigger(
          rbHeroTrig,
          rows.map((r) => ({ value: r.m.id, label: formatModelShortLabel(r.m, copy) })),
          heroId,
          (val) => { state.rbHeroId = val; renderWorkspace(); },
          { align: 'right' }
        );
      }
    }

    /* ========================================================================
       视图 14：权威总榜与 Markdown 导出
       ======================================================================== */
    function getScorecardRows() {
      const sel = getSelected();
      let rows = sel.map((m) => ({ m, st: getStats(m) }));
      if (state.scBestTierOnly) {
        const byFam = new Map();
        rows.forEach((r) => {
          const prev = byFam.get(r.m.familySlug);
          if (!prev || r.st.compositeScore > prev.st.compositeScore) byFam.set(r.m.familySlug, r);
        });
        rows = [...byFam.values()];
      }
      const valMap = {
        composite: (r) => r.st.compositeScore,
        tps: (r) => pickDisplaySpeed(r.st),
        ttft: (r) => pickStat(r.st.ttft, state.statMode),
        itl: (r) => r.st.itlMs,
        total500: (r) => pickStat(r.st.total500, state.statMode),
        p90: (r) => r.st.ttft.p90,
        ctx: (r) => (r.st.ctxRetentionPct !== null ? r.st.ctxRetentionPct : -1),
        n: (r) => r.st.displayN
      };
      const getter = valMap[state.scSortKey] || valMap.composite;
      rows.sort((a, b) => (state.scSortAsc ? (getter(a) - getter(b)) : (getter(b) - getter(a))));
      return rows;
    }

    function exportMarkdown() {
      const rows = getScorecardRows();
      if (!rows.length) return '';
      const md = buildScorecardMarkdown(rows, {
        lang: state.lang,
        rateMode: state.rateMode,
        effectiveStartDate: state.meta.effectiveStartDate,
        effectiveEndDate: state.meta.effectiveEndDate
      });
      copyText(md, getCopy().toastCopiedMd);
      return md;
    }

    function renderScorecard() {
      const sel = getSelected();
      const copy = getCopy();
      if (!sel.length) { wsEl.innerHTML = emptyPoolHtml(); return; }

      const rows = getScorecardRows();
      const baseRow = rows.find((r) => r.m.id === state.baselineId) || rows[0];
      const maxScore = Math.max(100, ...rows.map((r) => r.st.compositeScore));
      const th = (key, label) => {
        const active = state.scSortKey === key;
        const arrow = active ? (state.scSortAsc ? ' ↑' : ' ↓') : '';
        return `<th class="${active ? 'is-sorted' : ''}" data-spd-act="sc-sort" data-val="${key}">${escHtml(label)}${arrow}</th>`;
      };
      const deltaSpan = (cur, base, higher) => {
        if (Math.abs(cur - base) < 1e-4) return `<span style="color:var(--spd-text-muted); font-size:10px; margin-left:4px;">${escHtml(copy.scBaseMark)}</span>`;
        const pct = Math.round(((cur - base) / Math.max(0.01, base)) * 100);
        const good = higher ? pct > 0 : pct < 0;
        return `<span style="color:${good ? '#10B981' : '#F97316'}; font-size:10px; margin-left:4px;">${pct > 0 ? '+' : ''}${pct}%</span>`;
      };

      wsEl.innerHTML = `
        <div class="ag-spd-panel ag-spd-view-card" data-spd-view="scorecard">
          <div class="ag-spd-toolbar">
            <div class="ag-spd-toolbar-left">
              <label class="ag-spd-check"><input type="checkbox" ${state.scBestTierOnly ? 'checked' : ''} data-spd-act="toggle-opt" data-val="scBestTierOnly" /> ${escHtml(copy.scBestOnly)}</label>
              <span style="font-size:11px; color:var(--spd-text-muted);">${escHtml(copy.scHint)}</span>
            </div>
            <div class="ag-spd-toolbar-right">
              <button type="button" class="ag-spd-btn" data-spd-act="export-md">${escHtml(copy.scExportMd)}</button>
            </div>
          </div>
          <div class="ag-spd-scroll-box">
            <table class="ag-spd-sc-table ag-spd-mono">
              <thead>
                <tr>
                  <th style="width:52px; cursor:default;">${escHtml(copy.scColRank)}</th>
                  <th style="min-width:210px; cursor:default;">${escHtml(copy.scColModel)}</th>
                  ${th('composite', copy.scColComposite)}
                  ${th('tps', copy.scColTps)}
                  ${th('ttft', copy.scColTtft)}
                  ${th('itl', copy.scColItl)}
                  ${th('total500', `${copy.scColT500} · ${copy.estTag}`)}
                  ${th('p90', copy.scColP90)}
                  ${th('ctx', copy.scColCtx)}
                  ${th('n', copy.scColSamples)}
                </tr>
              </thead>
              <tbody>
                ${rows.map((r, idx) => {
                  const isBase = r.m.id === baseRow.m.id;
                  const tpsV = pickDisplaySpeed(r.st);
                  const bTps = pickDisplaySpeed(baseRow.st);
                  const ttftV = pickStat(r.st.ttft, state.statMode);
                  const bTtft = pickStat(baseRow.st.ttft, state.statMode);
                  const t500V = pickStat(r.st.total500, state.statMode);
                  const bT500 = pickStat(baseRow.st.total500, state.statMode);
                  return `
                    <tr class="${isBase ? 'is-base' : ''}">
                      <td style="font-weight:700;">#${idx + 1}</td>
                      <td>
                        <div style="display:flex; align-items:center; gap:7px;">
                          <button type="button" class="ag-spd-btn" style="padding:1px 5px; font-size:10px; ${isBase ? 'border-color:#10B981; color:#10B981;' : ''}" data-spd-act="baseline" data-val="${escHtml(r.m.id)}" title="${escHtml(copy.setBaselineTip)}">1.00×</button>
                          <span class="ag-spd-dot" style="background:${r.m.color};"></span>
                          <span style="font-family:inherit; font-weight:600;">${escHtml(formatModelFullLabel(r.m, copy))}</span>
                        </div>
                      </td>
                      <td>
                        <div style="display:inline-flex; align-items:center; gap:7px;">
                          <div style="width:66px; height:6px; border-radius:3px; background:var(--spd-inset); overflow:hidden;">
                            <div style="width:${Math.min(100, (r.st.compositeScore / maxScore) * 100).toFixed(1)}%; height:100%; background:${r.m.color};"></div>
                          </div>
                          <strong>${r.st.compositeScore.toFixed(1)}</strong>
                        </div>
                      </td>
                      <td>${r.st.tps.n > 0 ? `<strong>${tpsV.toFixed(1)}</strong>${baseRow.st.tps.n > 0 ? deltaSpan(tpsV, bTps, true) : ''}` : escHtml(copy.noDataDash)}</td>
                      <td>${r.st.ttft.n > 0 ? `<strong>${ttftV.toFixed(2)}${escHtml(copy.unitSec)}</strong>${baseRow.st.ttft.n > 0 ? deltaSpan(ttftV, bTtft, false) : ''}` : escHtml(copy.noDataDash)}</td>
                      <td style="color:var(--spd-text-sec);">${r.st.tps.n > 0 ? `${r.st.itlMs.toFixed(1)} ${escHtml(copy.unitMs)}` : escHtml(copy.noDataDash)}</td>
                      <td>${r.st.total500.n > 0 ? `<strong>${t500V.toFixed(1)}${escHtml(copy.unitSec)}</strong>${baseRow.st.total500.n > 0 ? deltaSpan(t500V, bT500, false) : ''}` : escHtml(copy.noDataDash)}</td>
                      <td style="color:${r.st.ttft.n > 0 && r.st.ttft.p90 > 9 ? '#F97316' : 'var(--spd-text-sec)'};">${r.st.ttft.n > 0 ? `${r.st.ttft.p90.toFixed(1)}${escHtml(copy.unitSec)}` : escHtml(copy.noDataDash)}</td>
                      <td style="color:${r.st.ctxRetentionPct === null ? 'var(--spd-text-muted)' : (r.st.ctxRetentionPct >= 85 ? '#10B981' : (r.st.ctxRetentionPct < 72 ? '#F97316' : 'var(--spd-text)'))}; font-weight:600;">${r.st.ctxRetentionPct !== null ? `${r.st.ctxRetentionPct}%` : escHtml(copy.noDataDash)}</td>
                      <td>
                        <span style="color:var(--spd-text-sec); margin-right:6px;">${r.st.totalCalls} · ${r.st.speedN}/${r.st.ttftN}</span>
                        <span style="padding:1px 5px; border-radius:4px; font-size:10px; background:var(--spd-inset); color:${r.st.stability.color};">${escHtml(r.st.stability.text)}</span>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>`;
    }

    function renderWorkspace() {
      if (disposed) return;
      clearViewResources();
      if (!state.deepDiveOpen) {
        wsEl.innerHTML = '';
        wsEl.hidden = true;
        deepCollapseEl?.setAttribute('data-open', 'false');
        return;
      }
      wsEl.hidden = false;
      deepCollapseEl?.setAttribute('data-open', 'true');
      const v = state.view;
      if (v === 'quadrant') renderQuadrant();
      else if (v === 'beeswarm') renderBeeswarm();
      else if (v === 'ridgeline') renderRidgeline();
      else if (v === 'crossover') renderCrossover();
      else if (v === 'matrix') renderMatrix();
      else if (v === 'circadian') renderCircadian();
      else if (v === 'tail') renderTail();
      else if (v === 'ctxscale') renderCtxScale();
      else if (v === 'parallel') renderParallel();
      else if (v === 'waterfall') renderWaterfall();
      else if (v === 'dumbbell') renderDumbbell();
      else if (v === 'effort') renderEffortScaling();
      else if (v === 'releasebars') renderReleaseBars();
      else if (v === 'scorecard') renderScorecard();
      syncAllSegmentedIndicators(true, wsEl);
      scheduleSegmentedIndicatorSync(true, wsEl);
    }

    function renderAll(opts = {}) {
      if (disposed) return;
      if (!opts.preservePicker && activePopoverType === 'select') {
        closeActivePopover();
      } else if (!opts.preservePicker && activePopoverType === 'picker') {
        closeActivePopover();
      }
      rootEl.setAttribute('data-theme', state.theme);
      resolveEffectiveLayout();
      ensureValidRefs();
      renderHeader();
      renderDeepDiveShell();
      renderWorkspace();
      renderDateBar();
      renderDock();
      renderHeroOverview();
      attachInteractiveBars();
      syncAllSegmentedIndicators(true);
      scheduleSegmentedIndicatorSync(true);
      if (state.libOpen) renderLibraryModal();
      if (opts.preservePicker && activePopoverType === 'picker' && activePopoverEl) {
        activePopoverEl.setAttribute('data-theme', state.theme);
        renderModelPickerBody(activePopoverEl);
      }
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

    function applyPreset(name) {
      if (name === 'featured') {
        state.selectedIds = state.models.slice(0, Math.min(7, state.models.length)).map((m) => m.id);
        state.userClearedSelection = false;
      } else if (name === 'family') {
        const anchor = getModel(state.baselineId) || state.models[0];
        if (anchor) {
          state.selectedIds = state.models.filter((m) => m.groupKey === anchor.groupKey || m.familySlug === anchor.familySlug).map((m) => m.id);
          state.userClearedSelection = false;
        }
      } else if (name === 'high') {
        const highOnes = state.models.filter((m) => m.tierKey === 'high' || m.tierKey === 'xhigh');
        state.selectedIds = (highOnes.length ? highOnes : state.models.slice(0, 7)).map((m) => m.id);
        state.userClearedSelection = false;
      } else if (name === 'all') {
        state.selectedIds = state.models.map((m) => m.id);
        state.userClearedSelection = false;
      } else if (name === 'clear') {
        state.selectedIds = [];
        state.userClearedSelection = true;
      }
      ensureValidRefs();
      renderAll();
    }

    function setDeepDiveOpen(open) {
      state.deepDiveOpen = Boolean(open);
      renderDeepDiveShell();
      renderWorkspace();
      attachInteractiveBars();
      syncAllSegmentedIndicators(true);
      scheduleSegmentedIndicatorSync(true);
    }

    function setGroup(groupId) {
      const grp = VIEW_GROUPS.find((g) => g.id === groupId);
      if (!grp) return;
      state.deepDiveOpen = true;
      state.group = grp.id;
      if (!grp.views.includes(state.view)) state.view = grp.views[0];
      renderAll();
    }

    function setView(viewId) {
      if (!ALL_VIEW_IDS.includes(viewId)) return;
      state.deepDiveOpen = true;
      state.view = viewId;
      state.group = findGroupForView(viewId);
      renderAll();
    }

    function setRateMode(mode) {
      if (mode !== 'streaming' && mode !== 'e2e') return;
      if (state.rateMode === mode) return;
      state.rateMode = mode;
      const seg = headerEl?.querySelector('[data-spd-rate-seg]');
      if (seg) {
        seg.querySelectorAll('.ag-spd-seg-btn').forEach((b) => {
          b.classList.toggle('is-active', b.getAttribute('data-val') === mode);
        });
        syncSegmentedIndicator(seg, false);
        renderHeaderBasisOnly();
        renderHeroOverview();
        if (state.deepDiveOpen) renderWorkspace();
        attachInteractiveBars();
        return;
      }
      renderAll();
    }

    function setStatMode(mode) {
      if (!['p50', 'mean', 'p90', 'efficiency'].includes(mode)) return;
      if (state.statMode === mode) return;
      state.statMode = mode;
      const seg = headerEl?.querySelector('[data-spd-stat-seg]');
      if (seg) {
        seg.querySelectorAll('.ag-spd-seg-btn').forEach((b) => {
          b.classList.toggle('is-active', b.getAttribute('data-val') === mode);
        });
        syncSegmentedIndicator(seg, false);
        renderHeroOverview();
        if (state.deepDiveOpen) renderWorkspace();
        attachInteractiveBars();
        return;
      }
      renderAll();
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

    // 统一事件委托：避免任何全局内联 onclick 污染
    const onRootClick = (ev) => {
      if (disposed) return;
      const target = ev?.target;
      if (!target) return;
      if (target === libBackdropEl) {
        state.libOpen = false;
        renderLibraryModal();
        return;
      }
      const el = typeof target.closest === 'function' ? target.closest('[data-spd-act]') : null;
      if (!el || !rootEl.contains(el)) return;
      if (el.tagName && el.tagName.toLowerCase() === 'input' && el.type === 'checkbox') return;
      if (el.tagName && el.tagName.toLowerCase() === 'select') return;
      if (el.getAttribute('data-spd-select') === 'true') {
        ev.stopPropagation?.();
        openSelectPopover(el);
        return;
      }
      const act = el.getAttribute('data-spd-act');
      const val = el.getAttribute('data-val');
      if (act === 'open-picker') {
        ev.stopPropagation?.();
        openModelPickerPopover(el);
      } else if (act === 'toggle-deep-dive') {
        setDeepDiveOpen(!state.deepDiveOpen);
      } else if (act === 'date-preset') {
        setDateRange(val);
      } else if (act === 'date-apply') {
        const sVal = String(dateBarEl?.querySelector('[data-spd-date-input="start"]')?.value || '');
        const eVal = String(dateBarEl?.querySelector('[data-spd-date-input="end"]')?.value || '');
        if (/^\d{4}-\d{2}-\d{2}$/.test(sVal) && /^\d{4}-\d{2}-\d{2}$/.test(eVal)) {
          setDateRange('custom', sVal, eVal);
        }
      } else if (act === 'group') setGroup(val);
      else if (act === 'view') setView(val);
      else if (act === 'rate') setRateMode(val);
      else if (act === 'stat') setStatMode(val);
      else if (act === 'preset') applyPreset(val);
      else if (act === 'baseline') setBaseline(val);
      else if (act === 'toggle-model') toggleModel(val);
      else if (act === 'open-lib') { state.libOpen = true; renderLibraryModal(); }
      else if (act === 'close-lib') { state.libOpen = false; renderLibraryModal(); }
      else if (act === 'bee-focus') { state.beeFocusId = val; renderWorkspace(); }
      else if (act === 'set-opt') {
        const key = el.getAttribute('data-key');
        if (key && Object.prototype.hasOwnProperty.call(state, key)) {
          state[key] = val;
          renderWorkspace();
        }
      } else if (act === 'set-num') {
        const key = el.getAttribute('data-key');
        const num = Number(val);
        if (key && Number.isFinite(num)) {
          state[key] = num;
          renderWorkspace();
        }
      } else if (act === 'duel') {
        state.duelPair = [el.getAttribute('data-a'), el.getAttribute('data-b')];
        renderWorkspace();
      } else if (act === 'tail-metric') {
        state.tailMetric = val;
        state.tailSla = val === 'ttft' ? 4.5 : (val === 'tps' ? 65 : 12);
        renderWorkspace();
      } else if (act === 'wf-race') {
        toggleWaterfallRace();
      } else if (act === 'sc-sort') {
        if (state.scSortKey === val) state.scSortAsc = !state.scSortAsc;
        else {
          state.scSortKey = val;
          state.scSortAsc = (val === 'ttft' || val === 'itl' || val === 'total500' || val === 'p90');
        }
        renderWorkspace();
      } else if (act === 'export-md') {
        exportMarkdown();
      }
    };

    const onRootChange = (ev) => {
      if (disposed) return;
      const target = ev?.target;
      if (!target) return;
      const act = target.getAttribute?.('data-spd-act');
      if (!act) return;
      if (act === 'toggle-opt') {
        const key = target.getAttribute('data-val');
        if (key && Object.prototype.hasOwnProperty.call(state, key)) {
          state[key] = Boolean(target.checked);
          renderWorkspace();
        }
      } else if (act === 'toggle-model') {
        toggleModel(target.getAttribute('data-val'));
      } else if (act === 'select-opt') {
        const key = target.getAttribute('data-key');
        if (key && Object.prototype.hasOwnProperty.call(state, key)) {
          state[key] = target.value;
          if (key === 'heroSort') { renderHeroOverview(); attachInteractiveBars(); }
          else renderWorkspace();
        }
      } else if (act === 'baseline-select') {
        setBaseline(target.value);
      } else if (act === 'group-select') {
        setGroup(target.value);
      } else if (act === 'view-select') {
        setView(target.value);
      }
    };

    const onRootKeyDown = (ev) => {
      if (disposed) return;
      const target = ev?.target;
      if (!target || typeof target.getAttribute !== 'function') return;
      if (target.getAttribute('data-spd-select') === 'true' && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
        ev.preventDefault?.();
        openSelectPopover(target);
      } else if (target.getAttribute('data-spd-picker-trigger') === 'true' && (ev.key === 'ArrowDown' || ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault?.();
        openModelPickerPopover(target);
      }
    };

    const onRootInput = (ev) => {
      if (disposed) return;
      const target = ev?.target;
      if (!target) return;
      if (target.getAttribute?.('data-spd-lib-search') === 'true') {
        state.libSearch = String(target.value || '');
        renderLibraryModal();
      } else if (target.getAttribute?.('data-spd-act') === 'tail-sla') {
        const num = Number(target.value);
        if (Number.isFinite(num)) {
          state.tailSla = num;
          renderWorkspace();
        }
      }
    };

    const onRootMouseOver = (ev) => {
      if (disposed) return;
      const target = ev?.target;
      if (!target || typeof target.closest !== 'function') return;
      const tipNode = target.closest('[data-spd-tip]');
      if (tipNode && rootEl.contains(tipNode)) {
        showTooltip(ev, tipNode.getAttribute('data-spd-tip'));
      }
      const circNode = target.closest('[data-spd-circ-h]');
      if (circNode && rootEl.contains(circNode)) {
        const h = circNode.getAttribute('data-spd-circ-h');
        const msg = circNode.getAttribute('data-spd-circ-msg');
        wsEl.querySelectorAll('.ag-spd-hm-cell').forEach((el) => el.classList.toggle('is-hi', el.getAttribute('data-spd-circ-h') === h));
        const ro = wsEl.querySelector('[data-spd-circ-readout]');
        if (ro && msg) ro.textContent = msg;
      }
    };

    const onRootMouseOut = (ev) => {
      if (disposed) return;
      const target = ev?.target;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('[data-spd-tip]')) hideTooltip();
      if (target.closest('[data-spd-circ-h]')) {
        wsEl.querySelectorAll('.ag-spd-hm-cell.is-hi').forEach((el) => el.classList.remove('is-hi'));
      }
    };

    const onWindowResize = () => {
      if (disposed) return;
      const prev = state.effectiveLayout;
      resolveEffectiveLayout();
      if (prev !== state.effectiveLayout) {
        renderDeepDiveShell();
        attachInteractiveBars();
      }
      renderDateBarValuesOnly();
      syncAllSegmentedIndicators(true);
    };

    const onKeyDown = (ev) => {
      if (disposed) return;
      if (ev?.key === 'Escape') {
        if (activePopoverEl) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          closeActivePopover({ restoreFocus: true });
          return;
        }
        if (state.libOpen) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          state.libOpen = false;
          renderLibraryModal();
        }
      }
    };

    const onDeepCollapseTransitionEnd = (ev) => {
      if (disposed || !state.deepDiveOpen) return;
      if (ev?.target && ev.target !== deepCollapseEl) return;
      syncAllSegmentedIndicators(true, wsEl);
    };

    rootEl.addEventListener('click', onRootClick);
    rootEl.addEventListener('change', onRootChange);
    rootEl.addEventListener('input', onRootInput);
    rootEl.addEventListener('keydown', onRootKeyDown);
    rootEl.addEventListener('mouseover', onRootMouseOver);
    rootEl.addEventListener('mouseout', onRootMouseOut);
    deepCollapseEl?.addEventListener?.('transitionend', onDeepCollapseTransitionEnd);
    win?.addEventListener?.('resize', onWindowResize);
    win?.addEventListener?.('keydown', onKeyDown);
    activeGlobalListeners += 2;

    const RO = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
    if (typeof RO === 'function') {
      try {
        resizeObs = new RO(() => onWindowResize());
        resizeObs.observe(containerEl);
      } catch { resizeObs = null; }
    }

    ingestData(initialOptions.records ?? initialOptions.ledger ?? [], initialOptions.filters || {});
    renderAll();

    function update(nextOptions = {}) {
      if (disposed) return;
      const keepPicker = activePopoverType === 'picker' && Boolean(activePopoverEl);
      if (nextOptions.lang) state.lang = resolveSpeedLang(nextOptions.lang);
      if (nextOptions.theme) state.theme = nextOptions.theme === 'light' ? 'light' : 'dark';
      if (nextOptions.layoutMode) state.layoutMode = nextOptions.layoutMode;
      if (nextOptions.localDeviceId !== undefined) state.localDeviceId = String(nextOptions.localDeviceId || '');
      if (nextOptions.records !== undefined || nextOptions.ledger !== undefined || nextOptions.filters) {
        ingestData(
          nextOptions.records !== undefined ? nextOptions.records : nextOptions.ledger,
          nextOptions.filters
        );
      }
      renderAll({ preservePicker: keepPicker });
    }

    function destroy() {
      if (disposed) return;
      disposed = true;
      closeActivePopover();
      clearViewResources();
      clearDateDrag();
      clearStripCleanups();
      clearReadoutCleanups();
      try { clearTimeout(toastTimer); } catch { }
      toastTimer = null;
      rootEl.removeEventListener('click', onRootClick);
      rootEl.removeEventListener('change', onRootChange);
      rootEl.removeEventListener('input', onRootInput);
      rootEl.removeEventListener('keydown', onRootKeyDown);
      rootEl.removeEventListener('mouseover', onRootMouseOver);
      rootEl.removeEventListener('mouseout', onRootMouseOut);
      deepCollapseEl?.removeEventListener?.('transitionend', onDeepCollapseTransitionEnd);
      win?.removeEventListener?.('resize', onWindowResize);
      win?.removeEventListener?.('keydown', onKeyDown);
      activeGlobalListeners = Math.max(0, activeGlobalListeners - 2);
      try { resizeObs?.disconnect?.(); } catch { }
      resizeObs = null;
      try { rootEl.remove?.(); } catch { }
    }

    return {
      update,
      setView,
      setGroup,
      setDeepDiveOpen,
      setBaseline,
      applyPreset,
      toggleModel,
      setRateMode,
      setStatMode,
      setDateRange,
      openModelPicker,
      closeActivePopover,
      hasOpenPopover: () => Boolean(activePopoverEl),
      isInteracting: () => Boolean(dateDragging || crossDragging || activePopoverEl),
      exportMarkdown,
      toggleWaterfallRace,
      getState: () => ({
        lang: state.lang,
        theme: state.theme,
        layoutMode: state.layoutMode,
        effectiveLayout: state.effectiveLayout,
        deepDiveOpen: state.deepDiveOpen,
        view: state.view,
        group: state.group,
        rateMode: state.rateMode,
        statMode: state.statMode,
        heroSort: state.heroSort,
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
        stripCleanupCount: stripCleanups.length,
        readoutCleanupCount: readoutCleanups.length,
        wfRaceRunning: state.wfRaceRunning,
        hasWfRaf: wfRafId !== null,
        hasToastTimer: toastTimer !== null,
        hasResizeObserver: Boolean(resizeObs),
        rootConnected: Boolean(rootEl.parentElement)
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
    VIEW_GROUPS,
    ALL_VIEW_IDS,
    CTX_BUCKET_DEFS,
    SPEED_COMPARE_I18N,
    SPEED_COMPARE_CSS,
    resolveSpeedLang,
    getSpeedCompareCopy,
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
    computeKDE,
    countKdePeaks,
    computeModelStats,
    calcWinProb,
    solveCrossovers,
    computeParetoFlags,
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
