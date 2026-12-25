(function (rootScope) {
  'use strict';

  const __AGFspPlaceFixedTip = rootScope.__AGFspPlaceFixedTip;
  const __AGFspResolveTipBounds = (typeof globalThis !== 'undefined' && typeof globalThis.__AGFspResolveTipBounds === 'function')
    ? globalThis.__AGFspResolveTipBounds
    : function __agFspTipBoundsFallback(_tipEl, _anchorEl, pad = 8) {
        const vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1280;
        const vh = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 800;
        return { left: 0, top: 0, right: vw, bottom: vh, minX: pad, maxX: Math.max(pad + 1, vw - pad), minY: pad, maxY: Math.max(pad + 1, vh - pad), availW: Math.max(120, vw - pad * 2), availH: Math.max(60, vh - pad * 2), originX: 0, originY: 0 };
      };
  const __AGFspScrollGuard = rootScope.__AGFspScrollGuard || { capture: () => null, restore: () => {} };
  const __AG_TR__ = function __agProtoTr(lang, zhCn, zhTw, en, vars) {
    const fn = (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function')
      ? globalThis.__AG_TR__
      : (rootScope && typeof rootScope.__AG_TR__ === 'function' ? rootScope.__AG_TR__ : null);
    if (fn) return fn(lang, zhCn, zhTw, en, vars);
    const cur = String(lang || (typeof globalThis !== 'undefined' && globalThis.currentPanelLanguage) || (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) || 'zh-CN');
    let out = /^zh-(?:tw|hk|mo|hant)/i.test(cur)
      ? (zhTw ?? zhCn ?? en)
      : (/^zh/i.test(cur) ? (zhCn ?? en) : (en ?? zhCn));
    out = String(out || '');
    if (vars && typeof vars === 'object') {
      out = out.replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''));
    }
    return out;
  };

  const FF = '"Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif';

  const PROTO_A_I18N = Object.freeze({
    'zh-CN': {
      'fsp.preset.quickAddTitle': '新建当前布局为预设',
      'fsp.preset.quickAddPh': '输入新预设名称...',
      'fsp.preset.quickAddSave': '保存预设',
      'fsp.preset.quickAddCancel': '取消',
      'fsp.preset.quickAddDefault': '自定义 {n}',
      'fsp.preset.delTip': '删除此预设',
      'fsp.cust.all12': '全选 12 卡',
      'fsp.cust.selectNone': '全不选',
      'fsp.cust.only3': '核心 3 卡',
      'fsp.cust.openBtn': '打开卡片配置',
      'fsp.emptyBoard.title': '当前未显示任何监控卡片',
      'fsp.emptyBoard.desc': '已清空全部卡片勾选. 可点击下方按钮一键恢复，或在右上角「面板卡片配置」中任选 1~2 张想看的卡片.',
      'fsp.c01.stReady': '会话就绪',
      'fsp.c01.stReadyShort': '就绪',
      'fsp.c01.stLive': '流式生成中',
      'fsp.c01.stLiveShort': '生成中',
      'fsp.c01.stWarn': '临近压缩阈值',
      'fsp.c01.stWarnShort': '临近阈值',
      'fsp.c01.stIdle': '等待首轮提问',
      'fsp.c01.stIdleShort': '待提问',
      'fsp.c01.recalcBy': '按 {id} 重算',
      'fsp.c01.taskProg': '任务进度',
      'fsp.c01.clearLink': '已联动 · 清除',
      'fsp.c01.clearLinkAria': '清除联动筛选',
      'fsp.c01.foldAria': '折叠为摘要条',
      'fsp.c01.unfoldAria': '展开面板',
      'fsp.c01.fsEnterAria': '全屏深潜',
      'fsp.c01.fsExitAria': '退出全屏',
      'fsp.c01.usedShort': '已用',
      'fsp.c01.usedLabel': '已使用',
      'fsp.c01.autoCompact97': '97% 自动压缩',
      'fsp.c01.segMsg': '消息',
      'fsp.c01.segSkill': '技能',
      'fsp.c01.segMem': '记忆文件',
      'fsp.c01.segMemShort': '记忆',
      'fsp.c01.segUnacc': '未归因',
      'fsp.c01.segStool': '系统工具',
      'fsp.c01.segStoolShort': '工具',
      'fsp.c01.segInj': '注入与规则',
      'fsp.c01.segInjShort': '注入',
      'fsp.c01.segSys': '系统提示词',
      'fsp.c01.segSysShort': '系统',
      'fsp.c01.segMcp': 'MCP 工具',
      'fsp.c01.segMcpShort': 'MCP',
      'fsp.c01.partUser': '用户与工具结果',
      'fsp.c01.partAsst': '助手输出与思考',
      'fsp.c01.partSum': '历史压缩摘要',
      'fsp.c01.mCtx': '上下文占用',
      'fsp.c01.mGap': '距压缩阈值',
      'fsp.c01.mCost': '估算费用',
      'fsp.c01.mHit': '缓存命中率',
      'fsp.c01.mSpd': '生成速度',
      'fsp.c01.mErr': '异常与重试',
      'fsp.c01.mTok': '累计 Token',
      'fsp.c01.mDur': '活跃总时长',
      'fsp.c01.mTtft': '首字延迟 P50',
      'fsp.c01.mThink': '思考占比',
      'fsp.c01.mIdle': '缓存空闲',
      'fsp.c01.mTask': '运行中任务',
      'fsp.c01.waitFirst': '等待首轮请求',
      'fsp.c01.recentRounds': '近期轮次',
      'fsp.c01.roundHint': '点选一轮，整卡按该轮范围重算',
      'fsp.c01.roundRecalc': '已按 {id} 重算  {n} 次请求',
      'fsp.c01.roundEmpty': '在对话框发送第一条提示词，这里会列出可点选的轮次',
      'fsp.c01.tblPrompt': '提示词轮次台账',
      'fsp.c01.tblPromptSub': '{n} 轮  点行按该轮重算  点表头排序',
      'fsp.c01.tblCtx': '上下文构成审计',
      'fsp.c01.tblCtxSub': '常驻 {res}  动态 {dyn}  点行锁定类别',
      'fsp.c01.tblTotal': '合计已用',
      'fsp.c01.resident': '常驻',
      'fsp.c01.dynamic': '动态',
      'fsp.c01.stagePrefix': '阶段',
      'fsp.c01.xsEmpty': '发送第一条提示词后开始统计',
      'fsp.c01.triCtx': '上下文',
      'fsp.c01.triHit': '缓存命中',
      'fsp.c01.triProg': '任务进度',
      'fsp.c02.title': '请求明细',
      'fsp.c02.fAll': '全部',
      'fsp.c02.fAnom': '异常',
      'fsp.c02.fSlow': '首字慢',
      'fsp.c02.fLow': '低命中',
      'fsp.c02.fBrk': '断缓',
      'fsp.c02.fRetry': '重试',
      'fsp.c02.fFail': '失败',
      'fsp.c02.filtered': '已筛 {a}/{b}',
      'fsp.c02.clearShort': '· 清除',
      'fsp.c02.brushTag': '框选 <b>R{a}–R{b}</b> · {n} 次',
      'fsp.c02.axisCost': '费用',
      'fsp.c02.axisDur': '耗时',
      'fsp.c02.waitFirst': '等待首个请求…',
      'fsp.c02.colReq': '请求',
      'fsp.c02.colStep': '步骤',
      'fsp.c02.colTime': '时间',
      'fsp.c02.colAgent': '代理',
      'fsp.c02.colCtx': '上下文',
      'fsp.c02.colFresh': '新输入',
      'fsp.c02.colCache': '缓存读',
      'fsp.c02.colHit': '命中',
      'fsp.c02.colOut': '输出',
      'fsp.c02.colThink': '思考',
      'fsp.c02.colTtft': '首字',
      'fsp.c02.colTool': '工具',
      'fsp.c02.colDur': '耗时',
      'fsp.c02.colDurFull': '总耗时',
      'fsp.c02.colTps': 't/s',
      'fsp.c02.colCost': '费用',
      'fsp.c02.colDist': '耗时分布',
      'fsp.c02.colFlag': '标记',
      'fsp.c02.mainAgent': '主代理',
      'fsp.c02.mainShort': '主',
      'fsp.c02.emptyTitle': '新会话还没有发出请求',
      'fsp.c02.emptyDesc': '发送第一条提示词后，这里会逐条记录每次模型请求的新输入、缓存命中、首字延迟、耗时拆解与费用，异常请求会自动标记.',
      'fsp.c02.noMatch': '没有匹配当前筛选的请求 · ',
      'fsp.c02.clearBtn': '清除筛选',
      'fsp.c02.footList': '列表请求',
      'fsp.c02.footTotal': '总计',
      'fsp.c02.footHit': '命中',
      'fsp.c02.footCost': '合计费用 ',
      'fsp.c02.footSaved': '省',
      'fsp.c03.title': '上下文趋势',
      'fsp.c03.modeLayer': '分层构成',
      'fsp.c03.modeLayerShort': '分层',
      'fsp.c03.modeRw': '读写双层',
      'fsp.c03.modeRwShort': '读写',
      'fsp.c03.perBar': '/柱',
      'fsp.c03.axAuto': '自适应轴',
      'fsp.c03.axAutoShort': '自适应',
      'fsp.c03.axFull': '全量轴 {lim}',
      'fsp.c03.axFullShort': '{lim}',
      'fsp.c03.lockedPrefix': '锁定 ',
      'fsp.c03.focusDimSummary': '单维聚焦 {name} · 峰值 {peak} · 纵轴自适应',
      'fsp.c03.distCompact': '距 97% 压缩线 ',
      'fsp.c03.distCompactShort': '距压缩线 ',
      'fsp.c03.distRemain': ' 还有 ',
      'fsp.c03.trackTtft': '首字',
      'fsp.c03.trackOut': '输出',
      'fsp.c03.fcMore60': '预计 >60 轮',
      'fsp.c03.fcSoon': '即将压缩',
      'fsp.c03.fcEst': '预计 ≈{n} 轮',
      'fsp.c03.fcTouch': '触及压缩',
      'fsp.c03.fcMargin': '压缩余量',
      'fsp.c03.fcNeedMore': '样本不足',
      'fsp.c03.fcFlat': '增长停滞',
      'fsp.c03.topGrowTitle': '单次暴涨 Top 请求',
      'fsp.c03.layerTitle': '上下文构成层级',
      'fsp.c03.msTitle': '压缩 / 裁剪 / 断缓关键里程碑',
      'fsp.c03.emptyTitle': '新会话还没有发出请求',
      'fsp.c03.emptyDesc': '发送首条提示词后，这里按请求逐柱绘制上下文水位、首字与输出，并预测距自动压缩还剩几轮.'
    },
    en: {
      'fsp.preset.quickAddTitle': 'Save current layout as new preset',
      'fsp.preset.quickAddPh': 'New preset name...',
      'fsp.preset.quickAddSave': 'Save preset',
      'fsp.preset.quickAddCancel': 'Cancel',
      'fsp.preset.quickAddDefault': 'Custom {n}',
      'fsp.preset.delTip': 'Delete preset',
      'fsp.cust.all12': 'Select all 12',
      'fsp.cust.selectNone': 'Select none',
      'fsp.cust.only3': 'Core 3 cards',
      'fsp.cust.openBtn': 'Configure cards',
      'fsp.emptyBoard.title': 'No monitoring cards visible',
      'fsp.emptyBoard.desc': 'All cards are unchecked. Restore a preset below or pick 1-2 cards from Panel Card Settings.',
      'fsp.c01.stReady': 'Session ready',
      'fsp.c01.stReadyShort': 'Ready',
      'fsp.c01.stLive': 'Streaming',
      'fsp.c01.stLiveShort': 'Live',
      'fsp.c01.stWarn': 'Near compaction',
      'fsp.c01.stWarnShort': 'Near cap',
      'fsp.c01.stIdle': 'Waiting for prompt',
      'fsp.c01.stIdleShort': 'Idle',
      'fsp.c01.recalcBy': 'Scoped to {id}',
      'fsp.c01.taskProg': 'Task progress',
      'fsp.c01.clearLink': 'Linked · Clear',
      'fsp.c01.clearLinkAria': 'Clear linked filter',
      'fsp.c01.foldAria': 'Collapse to summary bar',
      'fsp.c01.unfoldAria': 'Expand panel',
      'fsp.c01.fsEnterAria': 'Full screen',
      'fsp.c01.fsExitAria': 'Exit full screen',
      'fsp.c01.usedShort': 'Used',
      'fsp.c01.usedLabel': 'Used',
      'fsp.c01.autoCompact97': '97% auto-compact',
      'fsp.c01.segMsg': 'Messages',
      'fsp.c01.segSkill': 'Skills',
      'fsp.c01.segMem': 'Memory',
      'fsp.c01.segMemShort': 'Mem',
      'fsp.c01.segUnacc': 'Unattributed',
      'fsp.c01.segStool': 'Sys Tools',
      'fsp.c01.segStoolShort': 'Tools',
      'fsp.c01.segInj': 'Rules & Hooks',
      'fsp.c01.segInjShort': 'Rules',
      'fsp.c01.segSys': 'System Prompt',
      'fsp.c01.segSysShort': 'Sys',
      'fsp.c01.segMcp': 'MCP Tools',
      'fsp.c01.segMcpShort': 'MCP',
      'fsp.c01.partUser': 'User & Tool Results',
      'fsp.c01.partAsst': 'Assistant & Thinking',
      'fsp.c01.partSum': 'Compaction Summary',
      'fsp.c01.mCtx': 'Context Usage',
      'fsp.c01.mGap': 'To Compaction',
      'fsp.c01.mCost': 'Est. Cost',
      'fsp.c01.mHit': 'Cache Hit',
      'fsp.c01.mSpd': 'Gen Speed',
      'fsp.c01.mErr': 'Errors & Retries',
      'fsp.c01.mTok': 'Total Tokens',
      'fsp.c01.mDur': 'Active Time',
      'fsp.c01.mTtft': 'TTFT P50',
      'fsp.c01.mThink': 'Thinking Share',
      'fsp.c01.mIdle': 'Cache Idle',
      'fsp.c01.mTask': 'Running Tasks',
      'fsp.c01.waitFirst': 'Waiting for first request',
      'fsp.c01.recentRounds': 'Recent turns',
      'fsp.c01.roundHint': 'Click a turn to recalculate this card',
      'fsp.c01.roundRecalc': 'Scoped to {id} · {n} requests',
      'fsp.c01.roundEmpty': 'Send a prompt to list clickable turns here',
      'fsp.c01.tblPrompt': 'Prompt Turn Ledger',
      'fsp.c01.tblPromptSub': '{n} turns · click row to scope',
      'fsp.c01.tblCtx': 'Context Breakdown Audit',
      'fsp.c01.tblCtxSub': 'Resident {res} · Dynamic {dyn}',
      'fsp.c01.tblTotal': 'Total Used',
      'fsp.c01.resident': 'Resident',
      'fsp.c01.dynamic': 'Dynamic',
      'fsp.c01.stagePrefix': 'Stage ',
      'fsp.c01.xsEmpty': 'Send first prompt to start tracking',
      'fsp.c01.triCtx': 'Context',
      'fsp.c01.triHit': 'Cache Hit',
      'fsp.c01.triProg': 'Progress',
      'fsp.c02.title': 'Request Ledger',
      'fsp.c02.fAll': 'All',
      'fsp.c02.fAnom': 'Anom',
      'fsp.c02.fSlow': 'Slow TTFT',
      'fsp.c02.fLow': 'Low Hit',
      'fsp.c02.fBrk': 'Break',
      'fsp.c02.fRetry': 'Retry',
      'fsp.c02.fFail': 'Fail',
      'fsp.c02.filtered': 'Filtered {a}/{b}',
      'fsp.c02.clearShort': '· Clear',
      'fsp.c02.brushTag': 'Range <b>R{a}–R{b}</b> · {n}',
      'fsp.c02.axisCost': 'Cost',
      'fsp.c02.axisDur': 'Dur',
      'fsp.c02.waitFirst': 'Waiting for first request...',
      'fsp.c02.colReq': 'Req',
      'fsp.c02.colStep': 'Step',
      'fsp.c02.colTime': 'Time',
      'fsp.c02.colAgent': 'Agent',
      'fsp.c02.colCtx': 'Ctx',
      'fsp.c02.colFresh': 'Fresh',
      'fsp.c02.colCache': 'Cache',
      'fsp.c02.colHit': 'Hit',
      'fsp.c02.colOut': 'Out',
      'fsp.c02.colThink': 'Think',
      'fsp.c02.colTtft': 'TTFT',
      'fsp.c02.colTool': 'Tool',
      'fsp.c02.colDur': 'Dur',
      'fsp.c02.colDurFull': 'Total Dur',
      'fsp.c02.colTps': 't/s',
      'fsp.c02.colCost': 'Cost',
      'fsp.c02.colDist': 'Duration Split',
      'fsp.c02.colFlag': 'Flags',
      'fsp.c02.mainAgent': 'Main Agent',
      'fsp.c02.mainShort': 'Main',
      'fsp.c02.emptyTitle': 'No requests yet',
      'fsp.c02.emptyDesc': 'Send your first prompt to inspect fresh tokens, cache hit, TTFT, duration breakdown and cost per call.',
      'fsp.c02.noMatch': 'No requests match current filter · ',
      'fsp.c02.clearBtn': 'Clear filter',
      'fsp.c02.footList': 'Requests',
      'fsp.c02.footTotal': 'Total',
      'fsp.c02.footHit': 'Hit',
      'fsp.c02.footCost': 'Total Cost ',
      'fsp.c02.footSaved': 'Saved',
      'fsp.c03.title': 'Context Trend',
      'fsp.c03.modeLayer': 'Layered',
      'fsp.c03.modeLayerShort': 'Layer',
      'fsp.c03.modeRw': 'Read/Fresh',
      'fsp.c03.modeRwShort': 'R/W',
      'fsp.c03.perBar': '/bar',
      'fsp.c03.axAuto': 'Auto Y',
      'fsp.c03.axAutoShort': 'Auto',
      'fsp.c03.axFull': 'Full {lim}',
      'fsp.c03.axFullShort': '{lim}',
      'fsp.c03.lockedPrefix': 'Focus ',
      'fsp.c03.focusDimSummary': 'Single Dim {name} · Peak {peak} · Auto Y',
      'fsp.c03.distCompact': 'To 97% line ',
      'fsp.c03.distCompactShort': 'To cap ',
      'fsp.c03.distRemain': ' left ',
      'fsp.c03.trackTtft': 'TTFT',
      'fsp.c03.trackOut': 'Out',
      'fsp.c03.fcMore60': '>60 calls',
      'fsp.c03.fcSoon': 'Imminent',
      'fsp.c03.fcEst': '~{n} calls',
      'fsp.c03.fcTouch': 'to compact',
      'fsp.c03.fcMargin': 'Headroom',
      'fsp.c03.fcNeedMore': 'Low sample',
      'fsp.c03.fcFlat': 'Flat growth',
      'fsp.c03.topGrowTitle': 'Top Context Spikes',
      'fsp.c03.layerTitle': 'Context Composition',
      'fsp.c03.msTitle': 'Compaction / Trim / Break Milestones',
      'fsp.c03.emptyTitle': 'No requests yet',
      'fsp.c03.emptyDesc': 'Send a prompt to plot context growth, TTFT, output bars and compaction forecast.'
    },
    'zh-TW': {
      'fsp.preset.quickAddTitle': '將目前版面存為新預設',
      'fsp.preset.quickAddPh': '輸入新預設名稱...',
      'fsp.preset.quickAddSave': '儲存預設',
      'fsp.preset.quickAddCancel': '取消',
      'fsp.preset.quickAddDefault': '自訂 {n}',
      'fsp.preset.delTip': '刪除此預設',
      'fsp.cust.all12': '全選 12 卡',
      'fsp.cust.selectNone': '全不選',
      'fsp.cust.only3': '核心 3 卡',
      'fsp.cust.openBtn': '開啟卡片設定',
      'fsp.emptyBoard.title': '目前未顯示任何監控卡片',
      'fsp.emptyBoard.desc': '已清空全部卡片勾選. 可點選下方按鈕一鍵恢復，或在右上角「面板卡片設定」中任選 1~2 張卡片.',
      'fsp.c01.stReady': '工作階段就緒',
      'fsp.c01.stReadyShort': '就緒',
      'fsp.c01.stLive': '串流生成中',
      'fsp.c01.stLiveShort': '生成中',
      'fsp.c01.stWarn': '臨近壓縮閾值',
      'fsp.c01.stWarnShort': '臨近閾值',
      'fsp.c01.stIdle': '等待首輪提問',
      'fsp.c01.stIdleShort': '待提問',
      'fsp.c01.recalcBy': '按 {id} 重算',
      'fsp.c01.taskProg': '任務進度',
      'fsp.c01.clearLink': '已聯動 · 清除',
      'fsp.c01.clearLinkAria': '清除聯動篩選',
      'fsp.c01.foldAria': '摺疊為摘要條',
      'fsp.c01.unfoldAria': '展開面板',
      'fsp.c01.fsEnterAria': '全螢幕檢視',
      'fsp.c01.fsExitAria': '離開全螢幕',
      'fsp.c01.usedShort': '已用',
      'fsp.c01.usedLabel': '已使用',
      'fsp.c01.autoCompact97': '97% 自動壓縮',
      'fsp.c01.segMsg': '訊息',
      'fsp.c01.segSkill': '技能',
      'fsp.c01.segMem': '記憶檔案',
      'fsp.c01.segMemShort': '記憶',
      'fsp.c01.segUnacc': '未歸因',
      'fsp.c01.segStool': '系統工具',
      'fsp.c01.segStoolShort': '工具',
      'fsp.c01.segInj': '注入與規則',
      'fsp.c01.segInjShort': '注入',
      'fsp.c01.segSys': '系統提示詞',
      'fsp.c01.segSysShort': '系統',
      'fsp.c01.segMcp': 'MCP 工具',
      'fsp.c01.segMcpShort': 'MCP',
      'fsp.c01.partUser': '使用者與工具結果',
      'fsp.c01.partAsst': '助手輸出與思考',
      'fsp.c01.partSum': '歷史壓縮摘要',
      'fsp.c01.mCtx': '上下文佔用',
      'fsp.c01.mGap': '距壓縮閾值',
      'fsp.c01.mCost': '估算費用',
      'fsp.c01.mHit': '快取命中率',
      'fsp.c01.mSpd': '生成速度',
      'fsp.c01.mErr': '異常與重試',
      'fsp.c01.mTok': '累計 Token',
      'fsp.c01.mDur': '活躍總時長',
      'fsp.c01.mTtft': '首字延遲 P50',
      'fsp.c01.mThink': '思考佔比',
      'fsp.c01.mIdle': '快取空閒',
      'fsp.c01.mTask': '執行中任務',
      'fsp.c01.waitFirst': '等待首輪請求',
      'fsp.c01.recentRounds': '近期輪次',
      'fsp.c01.roundHint': '點選一輪，整卡按該輪範圍重算',
      'fsp.c01.roundRecalc': '已按 {id} 重算  {n} 次請求',
      'fsp.c01.roundEmpty': '發送第一條提示詞後，這裡會列出可點選的輪次',
      'fsp.c01.tblPrompt': '提示詞輪次台帳',
      'fsp.c01.tblPromptSub': '{n} 輪  點列按該輪重算  點表頭排序',
      'fsp.c01.tblCtx': '上下文構成稽核',
      'fsp.c01.tblCtxSub': '常駐 {res}  動態 {dyn}  點列鎖定類別',
      'fsp.c01.tblTotal': '合計已用',
      'fsp.c01.resident': '常駐',
      'fsp.c01.dynamic': '動態',
      'fsp.c01.stagePrefix': '階段',
      'fsp.c01.xsEmpty': '發送第一條提示詞後開始統計',
      'fsp.c01.triCtx': '上下文',
      'fsp.c01.triHit': '快取命中',
      'fsp.c01.triProg': '任務進度',
      'fsp.c02.title': '請求明細',
      'fsp.c02.fAll': '全部',
      'fsp.c02.fAnom': '異常',
      'fsp.c02.fSlow': '首字慢',
      'fsp.c02.fLow': '低命中',
      'fsp.c02.fBrk': '斷快取',
      'fsp.c02.fRetry': '重試',
      'fsp.c02.fFail': '失敗',
      'fsp.c02.filtered': '已篩 {a}/{b}',
      'fsp.c02.clearShort': '· 清除',
      'fsp.c02.brushTag': '框選 <b>R{a}–R{b}</b> · {n} 次',
      'fsp.c02.axisCost': '費用',
      'fsp.c02.axisDur': '耗時',
      'fsp.c02.waitFirst': '等待首個請求…',
      'fsp.c02.colReq': '請求',
      'fsp.c02.colStep': '步驟',
      'fsp.c02.colTime': '時間',
      'fsp.c02.colAgent': '代理',
      'fsp.c02.colCtx': '上下文',
      'fsp.c02.colFresh': '新輸入',
      'fsp.c02.colCache': '快取讀',
      'fsp.c02.colHit': '命中',
      'fsp.c02.colOut': '輸出',
      'fsp.c02.colThink': '思考',
      'fsp.c02.colTtft': '首字',
      'fsp.c02.colTool': '工具',
      'fsp.c02.colDur': '耗時',
      'fsp.c02.colDurFull': '總耗時',
      'fsp.c02.colTps': 't/s',
      'fsp.c02.colCost': '費用',
      'fsp.c02.colDist': '耗時分布',
      'fsp.c02.colFlag': '標記',
      'fsp.c02.mainAgent': '主代理',
      'fsp.c02.mainShort': '主',
      'fsp.c02.emptyTitle': '新工作階段還沒有發出請求',
      'fsp.c02.emptyDesc': '發送第一條提示詞後，這裡會逐條記錄每次請求的新輸入、快取命中、首字延遲、耗時拆解與費用.',
      'fsp.c02.noMatch': '沒有符合目前篩選的請求 · ',
      'fsp.c02.clearBtn': '清除篩選',
      'fsp.c02.footList': '列表請求',
      'fsp.c02.footTotal': '總計',
      'fsp.c02.footHit': '命中',
      'fsp.c02.footCost': '合計費用 ',
      'fsp.c02.footSaved': '省',
      'fsp.c03.title': '上下文趨勢',
      'fsp.c03.modeLayer': '分層構成',
      'fsp.c03.modeLayerShort': '分層',
      'fsp.c03.modeRw': '讀寫雙層',
      'fsp.c03.modeRwShort': '讀寫',
      'fsp.c03.perBar': '/柱',
      'fsp.c03.axAuto': '自適應軸',
      'fsp.c03.axAutoShort': '自適應',
      'fsp.c03.axFull': '全量軸 {lim}',
      'fsp.c03.axFullShort': '{lim}',
      'fsp.c03.lockedPrefix': '鎖定 ',
      'fsp.c03.focusDimSummary': '單維聚焦 {name} · 峰值 {peak} · 縱軸自適應',
      'fsp.c03.distCompact': '距 97% 壓縮線 ',
      'fsp.c03.distCompactShort': '距壓縮線 ',
      'fsp.c03.distRemain': ' 還有 ',
      'fsp.c03.trackTtft': '首字',
      'fsp.c03.trackOut': '輸出',
      'fsp.c03.fcMore60': '預計 >60 輪',
      'fsp.c03.fcSoon': '即將壓縮',
      'fsp.c03.fcEst': '預計 ≈{n} 輪',
      'fsp.c03.fcTouch': '觸及壓縮',
      'fsp.c03.fcMargin': '壓縮餘量',
      'fsp.c03.fcNeedMore': '樣本不足',
      'fsp.c03.fcFlat': '成長停滯',
      'fsp.c03.topGrowTitle': '單次暴漲 Top 請求',
      'fsp.c03.layerTitle': '上下文構成層級',
      'fsp.c03.msTitle': '壓縮 / 裁剪 / 斷快取關鍵里程碑',
      'fsp.c03.emptyTitle': '新工作階段還沒有發出請求',
      'fsp.c03.emptyDesc': '發送首條提示詞後，這裡按請求逐柱繪製上下文水位、首字與輸出，並預測距自動壓縮還剩幾輪.'
    }
  });

  function createTranslator(txFn, langHint) {
    const rawLang = String(langHint || (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) || 'zh-CN');
    const normLang = /^zh-(tw|hk|mo|hant)/i.test(rawLang) ? 'zh-TW' : (/^en/i.test(rawLang) ? 'en' : 'zh-CN');
    const dict = PROTO_A_I18N[normLang] || PROTO_A_I18N['zh-CN'];
    const zhDict = PROTO_A_I18N['zh-CN'];
    return function t(key, vars, fallback) {
      const fb = dict[key] || fallback || zhDict[key] || key;
      let out = fb;
      if (typeof txFn === 'function') {
        try {
          const r = txFn(key, fb);
          if (r && r !== key) out = String(r);
        } catch (_) {  }
      }
      if (vars && typeof vars === 'object') {
        out = out.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
      }
      return out;
    };
  }

  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const escHtml = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const pctF = (x, d = 1) => (x * 100).toFixed(d);
  const fT = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : Math.round(n) + '');
  const fK = (k) => Number(k || 0).toFixed(1) + 'K';
  const fS = (s) => {
    s = Math.round(Math.max(0, Number(s) || 0));
    const h = (s / 3600) | 0;
    const m = ((s % 3600) / 60) | 0;
    const x = s % 60;
    return h ? `${h}h ${String(m).padStart(2, '0')}m` : m ? `${m}m ${String(x).padStart(2, '0')}s` : `${x}s`;
  };
  const fS2 = (s) => fS(s).replace(' ', '');
  const fmtValSmall = (s) => String(s).replace(/ ?(tok\/s|[hmsKM%])(?= |$)/g, '<small>$1</small>').replace(/^≈/, '<small>≈</small>');
  const tk = (v) => {
    const a = Math.abs(Number(v) || 0);
    return a >= 1e6 ? (v / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M'
      : a >= 1e3 ? (v / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K' : String(Math.round(v || 0));
  };
  const tkM = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : tk(v));
  const tkAx = (v) => tk(v).replace(/\.0(?=[KM]$)/, '');
  const sgn = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + tk(Math.abs(v));
  const sec = (v) => (v == null ? '—' : (v >= 100 ? Math.round(v) : Number(v).toFixed(1)) + 's');
  const usd = (v, d = 2) => '$' + Number(v || 0).toFixed(d);
  const pctS = (v) => (v * 100).toFixed(v >= 0.995 ? 0 : 1).replace(/\.0$/, '') + '%';
  const clockUTC = (ms) => {
    const d = new Date(Number(ms) || Date.now());
    return [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map((x) => String(x).padStart(2, '0')).join(':');
  };
  const quantArr = (arr, q) => {
    if (!arr.length) return null;
    const a = [...arr].sort((x, y) => x - y);
    const i = q * (a.length - 1);
    const lo = Math.floor(i);
    const hi = Math.ceil(i);
    return a[lo] + (a[hi] - a[lo]) * (i - lo);
  };
  const stepFloor = (v) => {
    const e = Math.pow(10, Math.floor(Math.log10(Math.max(1, v))));
    const f = v / e;
    return (f >= 5 ? 5 : f >= 2 ? 2 : 1) * e;
  };
  const stepCeil = (v) => {
    const e = Math.pow(10, Math.floor(Math.log10(Math.max(1, v))));
    const f = v / e;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e;
  };
  const hexRgba = (hex, a) => {
    const s = String(hex || '#338CED').trim();
    if (s.startsWith('rgb')) {
      const m = s.match(/[\d.]+/g);
      if (m && m.length >= 3) return `rgba(${m[0]},${m[1]},${m[2]},${a})`;
    }
    const h = s.replace('#', '');
    const v = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
    if (!Number.isFinite(v)) return `rgba(51,140,237,${a})`;
    return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
  };

  function detectTheme(el, optTheme) {
    if (optTheme === 'light' || optTheme === 'dark') return optTheme;
    if (!el) return 'dark';
    const lightSel = '.th-light, [data-theme="light"], [data-panel-tone="light"]';
    if (el.matches && el.matches(lightSel)) return 'light';
    if (el.closest && el.closest(lightSel)) return 'light';
    const root = el.getRootNode && el.getRootNode();
    if (root && root.host) {
      const dt = root.host.getAttribute('data-theme');
      const pt = root.host.getAttribute('data-panel-tone');
      if (pt === 'light' || (dt === 'light' && pt !== 'dark')) return 'light';
    }
    if (typeof document !== 'undefined' && document.body && document.body.classList.contains('th-light')) return 'light';
    return 'dark';
  }

  function ensureTipEl(anchorEl) {
    const docObj = typeof document !== 'undefined' ? document : null;
    const root = anchorEl && typeof anchorEl.getRootNode === 'function' ? anchorEl.getRootNode() : docObj;
    const mountParent = (root && root !== docObj && typeof root.appendChild === 'function')
      ? root
      : (docObj && (docObj.body || docObj.documentElement));
    let tip = (root && typeof root.getElementById === 'function' ? root.getElementById('fsp-proto-tip') : null)
      || (root && typeof root.querySelector === 'function' ? root.querySelector('#fsp-proto-tip') : null)
      || (docObj && typeof docObj.getElementById === 'function' ? docObj.getElementById('fsp-proto-tip') : null);
    if (!tip && docObj && typeof docObj.createElement === 'function' && mountParent && typeof mountParent.appendChild === 'function') {
      tip = docObj.createElement('div');
      tip.id = 'fsp-proto-tip';
      tip.className = 'fsp-proto-tip';
      tip.setAttribute('role', 'tooltip');
      tip.setAttribute('aria-hidden', 'true');
      tip.hidden = true;
      const radialHost = (mountParent === docObj.body && typeof docObj.getElementById === 'function')
        ? docObj.getElementById('ag-context-meter-radial-host')
        : null;
      if (radialHost && radialHost.parentElement === mountParent) {
        if (typeof mountParent.insertBefore === 'function') {
          mountParent.insertBefore(tip, radialHost);
        } else {
          mountParent.appendChild(tip);
          mountParent.appendChild(radialHost);
        }
      } else {
        mountParent.appendChild(tip);
      }
    }
    return tip;
  }

  function placeSharedTip(tip, clientX, rect, theme, compact) {
    if (!tip) return;
    tip.classList.toggle('th-light', theme === 'light');
    tip.classList.toggle('th-dark', theme !== 'light');
    tip.classList.toggle('fsp-tip-compact', Boolean(compact));
    if (__AGFspPlaceFixedTip) {
      __AGFspPlaceFixedTip(tip, {
        mode: 'anchor-center',
        clientX,
        rect,
        gapY: 10,
        pad: 8,
        fallbackW: compact ? 214 : 244,
        fallbackH: 120
      });
      return;
    }
    const w = tip.offsetWidth || (compact ? 214 : 244);
    const h = tip.offsetHeight || 120;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const X = clamp(clientX - w / 2, 8, Math.max(8, vw - w - 8));
    let Y = rect.top - h - 10;
    if (Y < 16) Y = rect.bottom + 10;
    Y = clamp(Y, 8, Math.max(8, vh - h - 8));
    tip.style.transform = `translate3d(${Math.round(X)}px,${Math.round(Y)}px,0)`;
  }

  function showSharedTip(tip, clientX, rect, theme, compact) {
    if (!tip) return;
    const fresh = !tip.classList.contains('show');
    tip.hidden = false;
    tip.setAttribute('aria-hidden', 'false');
    if (fresh) {
      tip.classList.add('snap');
      placeSharedTip(tip, clientX, rect, theme, compact);
      void tip.offsetWidth;
      tip.classList.add('show');
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => tip.classList.remove('snap'));
      } else {
        tip.classList.remove('snap');
      }
    } else {
      placeSharedTip(tip, clientX, rect, theme, compact);
    }
  }

  function hideSharedTip(tip) {
    if (!tip) return;
    tip.classList.remove('show');
    tip.setAttribute('aria-hidden', 'true');
    tip.hidden = true;
  }

  function mapBreakdownTokens(rawBreakdown, contextUsedTokens) {
    const out = { msg: 0, user: 0, asst: 0, sum: 0, skill: 0, mem: 0, unacc: 0, stool: 0, inj: 0, sys: 0, mcp: 0 };
    if (!rawBreakdown) {
      out.msg = Math.max(0, Number(contextUsedTokens) || 0);
      out.user = out.msg * 0.7;
      out.asst = out.msg - out.user;
      return out;
    }
    if (Array.isArray(rawBreakdown)) {
      for (const it of rawBreakdown) {
        const k = String(it.key || it.id || '').toLowerCase();
        const tok = Math.max(0, Number(it.tokens || it.value || 0));
        if (k === 'sys' || k === 'system') out.sys += tok;
        else if (k === 'stool' || k === 'tools' || k === 'tooldefs' || k === 'systemtools') out.stool += tok;
        else if (k === 'mcp') out.mcp += tok;
        else if (k === 'inj' || k === 'rules' || k === 'injection' || k === 'hooks' || k === 'plugins') out.inj += tok;
        else if (k === 'mem' || k === 'memory' || k === 'files') out.mem += tok;
        else if (k === 'skill' || k === 'skills') out.skill += tok;
        else if (k === 'unacc' || k === 'unattributed' || k === 'other') out.unacc += tok;
        else if (k === 'sum' || k === 'summary') out.sum += tok;
        else if (k === 'user' || k === 'dialogue' || k === 'toolresults' || k === 'tool') out.user += tok;
        else if (k === 'asst' || k === 'assistant' || k === 'output' || k === 'thinking') out.asst += tok;
        else out.msg += tok;
      }
      if (out.msg === 0 && (out.user + out.asst + out.sum) > 0) out.msg = out.user + out.asst + out.sum;
      else if (out.msg > 0 && (out.user + out.asst + out.sum) === 0) {
        out.user = out.msg * 0.7;
        out.asst = out.msg - out.user;
      }
      return out;
    }
    const b = rawBreakdown;
    const rawVals = Object.values(b).filter((v) => typeof v === 'number' && Number.isFinite(v));
    const rawSum = sum(rawVals);
    const isInK = rawSum > 0 && rawSum < 4000 && Number(contextUsedTokens) > 4000;
    const mul = isInK ? 1000 : 1;
    const pick = (...keys) => {
      for (const k of keys) if (b[k] != null && Number.isFinite(Number(b[k]))) return Math.max(0, Number(b[k]) * mul);
      return 0;
    };
    out.sys = pick('sys', 'system', 'systemPrompt');
    out.stool = pick('stool', 'systemTools', 'toolDefs', 'tools');
    out.mcp = pick('mcp', 'mcpTools');
    out.inj = pick('inj', 'injection', 'rules', 'hooks');
    out.mem = pick('mem', 'memory', 'memoryFiles', 'files');
    out.skill = pick('skill', 'skills');
    out.unacc = pick('unacc', 'unattributed', 'other');
    out.sum = pick('sum', 'summary', 'compactionSummary');
    out.user = pick('user', 'dialogue', 'userAndTool', 'toolResults');
    out.asst = pick('asst', 'assistant', 'output', 'assistantAndThinking');
    const explicitMsg = pick('msg', 'messages');
    out.msg = explicitMsg > 0 ? explicitMsg : (out.user + out.asst + out.sum);
    if (out.msg > 0 && (out.user + out.asst + out.sum) === 0) {
      out.user = out.msg * 0.708;
      out.asst = out.msg - out.user;
    }
    return out;
  }

  function normalizeLiveData(liveData, t) {
    const ld = liveData && typeof liveData === 'object' ? liveData : {};
    const statsObj = ld.sessionStats || ld.totals || {};
    const budget = Math.max(1000, Number(ld.contextBudget || ld.contextLimit || ld.limit || 786000));
    const compactThr = Number(ld.compactThreshold || Math.round(budget * 0.97));
    const rawCalls = Array.isArray(ld.calls) ? ld.calls
      : (Array.isArray(ld.asc) && ld.asc.length ? ld.asc : (Array.isArray(ld.requests) ? [...ld.requests].sort((a, b) => (a.n || 0) - (b.n || 0)) : []));
    const rawTurns = Array.isArray(ld.turns) ? ld.turns : (Array.isArray(ld.prompts) ? ld.prompts : []);

    let cumTok = 0;
    let cumEv = 0;
    const calls = rawCalls.map((r, idx) => {
      const n = Number(r.n || (idx + 1));
      const rawFresh = Math.max(0, Number(r.freshInputTokens ?? r.fresh ?? r.neu ?? r.newInputTokens ?? 0));
      const cache = Math.max(0, Number(r.cacheReadTokens ?? r.cache ?? r.read ?? 0));
      const wr = Math.max(0, Number(r.cacheWriteTokens ?? r.wr ?? r.unc ?? r.cacheCreationInputTokens ?? 0));
      const fresh = r.freshInputIncludesCacheWrite ? Math.max(0, rawFresh - wr) : rawFresh;
      const totalInput = fresh + cache + wr;
      const explicitCtx = Number(r.contextTokens ?? r.ctx ?? r.inp ?? 0);
      const inp = explicitCtx > 0 ? explicitCtx : totalInput;
      const ctxTok = inp;
      const out = Math.max(0, Number(r.outputTokens ?? r.out ?? 0));
      const think = Math.max(0, Number(r.thinkingTokens ?? r.think ?? 0));
      const ttft = r.ttftSec != null ? Number(r.ttftSec) : (r.ttft != null ? Number(r.ttft) : null);
      const dur = Math.max(0, Number(r.totalDurationSec ?? r.dur ?? r.durationSec ?? ((ttft || 0) + (r.streamingSec || 0) + (r.toolDurationSec || 0))));
      const tps = r.tps != null ? Number(r.tps) : (r.spd != null ? Number(r.spd) : (dur > 0 && out > 0 ? out / Math.max(0.1, dur - (ttft || 0)) : null));
      const outD = r.outD != null ? Number(r.outD) : (tps && out > 0 ? out / tps : Math.max(0, Number(r.streamingSec ?? (dur - (ttft || 0) - Number(r.toolDurationSec ?? r.tool ?? 0)))));
      const tool = Math.max(0, Number(r.toolDurationSec ?? r.tool ?? Math.max(0, dur - (ttft || 0) - outD)));
      const brk = Boolean(r.cacheBreak || r.brk || (Array.isArray(r.flags) && r.flags.includes('cache_break')));
      const fail = Boolean(r.isFailed || r.fail || r.status === 'failed' || (Array.isArray(r.flags) && r.flags.includes('failed')));
      const retry = Boolean((r.retryCount || 0) > 0 || r.retry || (Array.isArray(r.flags) && r.flags.includes('retry')));
      const comp = Boolean(r.compactedFrom > 0 || r.comp || r.isCompaction);
      const live = Boolean(r.isStreaming || r.live);
      const hit = r.cacheHitPct != null ? Number(r.cacheHitPct) : (r.hit != null ? Number(r.hit) : (totalInput > 0 ? (cache / totalInput) * 100 : null));
      const cost = Math.max(0, Number(r.costUSD ?? r.cost ?? 0));
      const saved = Math.max(0, Number(r.cacheSavingsUSD ?? r.saved ?? (cache * 2.7e-6)));
      const steps = Math.max(0, Number(r.steps ?? r.stepCount ?? 1));
      const step = Number(r.stepIndex ?? r.step ?? (idx + 1));
      const pNum = Number(r.promptNum ?? r.p ?? r.turnIndex ?? 1);
      const ts = Number(r.timestampMs ?? r.ts ?? (Date.UTC(2026, 11, 19, 21, 58, 4) + idx * 12000));
      const gap = Math.max(0, Number(r.gapSec ?? r.gap ?? (idx === 0 ? 18 : 6)));
      const tasks = Math.max(0, Number(r.runningTasks ?? r.tasks ?? 0));
      const isSub = Boolean(r.sub || (r.agentRole && r.agentRole !== 'main'));
      const agent = r.agentName || r.agent || (t ? t('fsp.c02.mainAgent') : '主代理');
      const model = r.model || r.modelShort || 'gemini-3.1-pro-high';
      const trim = Math.max(0, Number(r.trim ?? r.trimmedTokens ?? 0));
      const reason = r.reason || (comp ? 'comp' : brk ? 'brk' : idx === 0 ? 'first' : tool > 0.5 ? 'tool' : 'inc');
      cumTok += cache + fresh + wr + out + think;
      cumEv += (brk ? 1 : 0) + (fail ? 1 : 0) + (retry ? 1 : 0);
      const cacheBreakReason = r.cacheBreakReason || null;
      const cacheBreakTitle = r.cacheBreakTitle || (brk
        ? (cacheBreakReason === 'idle_ttl'
          ? `空闲 ${r.cacheBreakIdleMin != null ? Math.round(r.cacheBreakIdleMin) : 8}m 超过 5m 缓存窗口导致断缓存`
          : (cacheBreakReason === 'model_switch'
            ? `模型从 ${r.cacheBreakPrevModel || ''} 切换为 ${model} 导致断缓存`
            : '提示词前缀变动导致断缓存 (prefix changed)'))
        : '');
      return {
        i: idx, n, step, p: pNum, pIdx: 0, ts, sub: isSub, agent, model,
        inp: ctxTok, ctx: ctxTok, fresh, cache, wr, hit,
        out, think, ttft, outD, tool, dur, tps, spd: tps || 0,
        brk, fail, retry, comp, cmp: comp ? 1 : 0, live, trim, reason,
        cacheBreakReason, cacheBreakTitle,
        cost, saved, steps, gap, tasks, tokc: cumTok, evc: cumEv,
        cat: r.cat || null
      };
    });

    let cmpSeen = 0;
    for (const c of calls) {
      if (c.comp) cmpSeen = 1;
      c.cmp = cmpSeen;
    }

    let turns = [];
    if (rawTurns.length) {
      turns = rawTurns.map((p, pi) => {
        const a = p.a != null ? Number(p.a) : Math.max(0, Number((p.reqStart || 1) - 1));
        const b = p.b != null ? Number(p.b) : Math.max(a, Number((p.reqEnd || (a + 1)) - 1));
        return { pi, id: p.id || ('P' + (pi + 1)), title: p.title || '', a, b: Math.min(Math.max(0, calls.length - 1), b) };
      });
    } else if (calls.length) {
      const byP = new Map();
      calls.forEach((c, idx) => {
        const k = c.p;
        if (!byP.has(k)) byP.set(k, { id: 'P' + k, a: idx, b: idx });
        else byP.get(k).b = idx;
      });
      turns = Array.from(byP.values()).map((x, pi) => ({ pi, id: x.id, title: '', a: x.a, b: x.b }));
    }
    turns.forEach((tr) => {
      for (let i = tr.a; i <= tr.b && i < calls.length; i++) calls[i].pIdx = tr.pi;
    });

    const latestCtx = calls.length ? calls[calls.length - 1].ctx : 0;
    const contextUsed = Number(ld.contextUsed ?? (ld.contextStructure && ld.contextStructure.usedTokens) ?? latestCtx);
    const breakdownRaw = ld.breakdown || (ld.contextStructure && ld.contextStructure.items) || null;
    const compTok = mapBreakdownTokens(breakdownRaw, contextUsed);
    const resTok = compTok.skill + compTok.mem + compTok.unacc + compTok.stool + compTok.inj + compTok.sys + compTok.mcp;

    for (let i = 0; i < calls.length; i++) {
      const c = calls[i];
      if (!c.cat) {
        const fixedSum = resTok;
        const k = fixedSum > c.ctx * 0.85 && fixedSum > 0 ? (c.ctx * 0.85) / fixedSum : 1;
        const cat = {
          sys: compTok.sys * k,
          stool: compTok.stool * k,
          mcp: compTok.mcp * k,
          inj: compTok.inj * k,
          mem: compTok.mem * k,
          skill: compTok.skill * k * (0.65 + 0.35 * (calls.length > 1 ? i / (calls.length - 1) : 1)),
          unacc: compTok.unacc > 0 ? compTok.unacc * k : c.ctx * 0.03
        };
        const usedFixed = cat.sys + cat.stool + cat.mcp + cat.inj + cat.mem + cat.skill + cat.unacc;
        cat.msg = Math.max(0, c.ctx - usedFixed);
        c.cat = cat;
      }
    }

    let events = [];
    if (Array.isArray(ld.events) && ld.events.length) {
      events = ld.events.map((e) => ({
        n: Number(e.n || e.reqNum || 1),
        step: Number(e.step || e.stepIndex || 1),
        type: e.type === 'compaction' ? 'comp' : e.type === 'cache_break' ? 'brk' : (e.type || 'trim'),
        l: e.l || e.summary || '',
        d: Number(e.d ?? e.deltaTokens ?? 0)
      }));
    } else {
      calls.forEach((c, i) => {
        if (c.comp && i > 0) events.push({ n: c.n, step: c.step, type: 'comp', l: `自动压缩 R${c.n} · ${tk(calls[i - 1].ctx)} → ${tk(c.ctx)}`, d: c.ctx - calls[i - 1].ctx });
        if (c.trim) events.push({ n: c.n, step: c.step, type: 'trim', l: `裁剪旧工具输出 R${c.n}`, d: -c.trim });
        if (c.brk) events.push({ n: c.n, step: c.step, type: 'brk', l: `断缓重建 R${c.n} · 缓存失效重读`, d: c.fresh });
      });
      events.sort((a, b) => b.n - a.n);
    }

    const isLive = Boolean(ld.isLiveStreaming || ld.status === 'live' || calls.some((c) => c.live));
    const ratio = contextUsed / budget;
    const status = ld.status || (!calls.length ? 'idle' : isLive ? 'live' : ratio >= 0.9 ? 'warn' : 'ready');
    const tp = ld.taskProgress;
    const prog = Array.isArray(ld.prog) ? ld.prog : (tp && tp.total > 0 ? [Number(tp.done || 0), Number(tp.total || 0)] : [0, 0]);
    const mainCnt = ld.mainAgentCount != null ? Number(ld.mainAgentCount) : (calls.length ? 1 : 0);
    const subCnt = ld.subAgentCount != null ? Number(ld.subAgentCount) : (Array.isArray(ld.agents) ? Math.max(0, ld.agents.length - 1) : 0);

    return {
      budget,
      winK: budget / 1000,
      compactThr,
      thrK: compactThr / 1000,
      contextUsed,
      compTok,
      resTok,
      calls,
      turns,
      events,
      status,
      isLive,
      title: ld.title || ld.sessionTitle || '',
      prog,
      idleSec: Number(ld.idleSec ?? statsObj.idleSec ?? 0),
      runningTasks: Number(ld.runningTasks ?? ld.runningCount ?? 0),
      mainAgents: mainCnt,
      subAgents: subCnt,
      statsObj
    };
  }

  function renderZeroCardsEmptyState(gridEl, opts = {}) {
    if (!gridEl) return null;
    const t = createTranslator(opts.tx, opts.lang);
    const existing = gridEl.querySelector('.fsp-empty-board');
    if (existing) existing.remove();
    const box = document.createElement('div');
    box.className = 'fsp-empty-board';
    box.setAttribute('data-fsp-empty-board', '1');
    box.setAttribute('role', 'status');
    box.innerHTML =
      `<div class="fsp-empty-board-hd"><i class="fsp-empty-board-dot" aria-hidden="true"></i><span>${escHtml(t('fsp.emptyBoard.title'))}</span></div>` +
      `<div class="fsp-empty-board-desc">${escHtml(t('fsp.emptyBoard.desc'))}</div>` +
      `<div class="fsp-empty-board-acts">` +
        `<button type="button" class="fsp-eb-pri" data-fsp-empty-act="selall12">${escHtml(t('fsp.cust.all12'))}</button>` +
        `<button type="button" data-fsp-empty-act="only3">${escHtml(t('fsp.cust.only3'))}</button>` +
        `<button type="button" data-fsp-empty-act="opencust">${escHtml(t('fsp.cust.openBtn'))}</button>` +
      `</div>`;
    box.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button[data-fsp-empty-act]') : null;
      if (!btn) return;
      const act = btn.getAttribute('data-fsp-empty-act');
      if (act === 'selall12' && typeof opts.onSelectAll === 'function') opts.onSelectAll();
      else if (act === 'only3' && typeof opts.onSelectCore3 === 'function') opts.onSelectCore3();
      else if (act === 'opencust' && typeof opts.onOpenCust === 'function') opts.onOpenCust();
    });
    gridEl.appendChild(box);
    return box;
  }

  function enhanceCustPopoverSelectNone(custPopEl, opts = {}) {
    if (!custPopEl) return null;
    const t = createTranslator(opts.tx, opts.lang);
    const acts = custPopEl.querySelector('.fsp-cacts');
    if (acts) {
      let noneBtn = acts.querySelector('[data-fsp-act="selnone"]');
      if (!noneBtn) {
        noneBtn = document.createElement('button');
        noneBtn.type = 'button';
        noneBtn.setAttribute('data-fsp-act', 'selnone');
        noneBtn.textContent = t('fsp.cust.selectNone');
        const allBtn = acts.querySelector('[data-fsp-act="selall12"]');
        if (allBtn && allBtn.nextSibling) acts.insertBefore(noneBtn, allBtn.nextSibling);
        else acts.appendChild(noneBtn);
      } else {
        noneBtn.textContent = t('fsp.cust.selectNone');
      }
    }

    if (custPopEl._protoPackACustBound) return { destroy() {} };
    custPopEl._protoPackACustBound = true;

    const applyZeroStateToDom = () => {
      if (Array.isArray(opts.cardsCfg)) {
        opts.cardsCfg.forEach((c) => { c.vis = false; });
      }
      custPopEl.querySelectorAll('.fsp-crow').forEach((row) => {
        row.classList.remove('fsp-lit');
        row.classList.add('fsp-off');
        const tg = row.querySelector('.fsp-ctoggle');
        if (tg) {
          tg.classList.remove('fsp-on');
          tg.setAttribute('aria-checked', 'false');
        }
        row.querySelectorAll('.fsp-spb').forEach((sb) => {
          sb.classList.remove('fsp-on');
          sb.setAttribute('aria-pressed', 'false');
        });
      });
      if (opts.gridEl) {
        opts.gridEl.querySelectorAll('.fsp-card').forEach((card) => { card.style.display = 'none'; });
        renderZeroCardsEmptyState(opts.gridEl, opts);
      }
    };

    const applyAllStateToDom = () => {
      if (Array.isArray(opts.cardsCfg)) {
        opts.cardsCfg.forEach((c) => { c.vis = true; });
      }
      custPopEl.querySelectorAll('.fsp-crow').forEach((row) => {
        row.classList.add('fsp-lit');
        row.classList.remove('fsp-off');
        const tg = row.querySelector('.fsp-ctoggle');
        if (tg) {
          tg.classList.add('fsp-on');
          tg.setAttribute('aria-checked', 'true');
        }
      });
      if (opts.gridEl) {
        const eb = opts.gridEl.querySelector('.fsp-empty-board');
        if (eb) eb.remove();
        opts.gridEl.querySelectorAll('.fsp-card').forEach((card) => { card.style.display = ''; });
      }
    };

    const onClick = (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-fsp-act]') : null;
      if (!btn) return;
      const act = btn.getAttribute('data-fsp-act');
      if (act === 'selnone') {
        e.stopPropagation();
        if (typeof opts.onSelectNone === 'function') opts.onSelectNone();
        else applyZeroStateToDom();
      } else if (act === 'selall12') {
        if (typeof opts.onSelectAll === 'function') {
          e.stopPropagation();
          opts.onSelectAll();
        } else {
          applyAllStateToDom();
        }
      }
    };

    custPopEl.addEventListener('click', onClick);
    return {
      applyZeroState: applyZeroStateToDom,
      applyAllState: applyAllStateToDom,
      destroy() {
        custPopEl.removeEventListener('click', onClick);
        custPopEl._protoPackACustBound = false;
      }
    };
  }

  function renderQuickPresetAddController(pbarOrOpts, maybeOpts) {
    const isDirectEl = pbarOrOpts && typeof pbarOrOpts === 'object' && typeof pbarOrOpts.querySelector === 'function';
    const opts = isDirectEl ? (maybeOpts || {}) : (pbarOrOpts || {});
    const pbarEl = isDirectEl ? pbarOrOpts : opts.pbarEl;
    if (!pbarEl) return null;

    const t = createTranslator(opts.tx, opts.lang);
    const state = {
      adding: false,
      draft: '',
      presets: Array.isArray(opts.presets) ? opts.presets.map((p) => Object.assign({}, p)) : null,
      activePresetId: opts.activePresetId || (Array.isArray(opts.presets) && opts.presets[0] ? opts.presets[0].id : ''),
      visibleCount: typeof opts.visibleCount === 'number' ? opts.visibleCount : 12
    };

    function getCustomCount() {
      if (state.presets) return state.presets.filter((p) => !p.builtin).length;
      return pbarEl.querySelectorAll('.fsp-pbtn[data-fsp-custom="1"]').length;
    }

    function renderQuickAddFragment() {
      const wrap = document.createElement('span');
      wrap.className = 'fsp-padd-wrap';
      wrap.setAttribute('data-fsp-quickadd-wrap', '1');
      if (!state.adding) {
        wrap.innerHTML =
          `<button type="button" class="fsp-padd-btn" data-fsp-act="quickaddopen" aria-label="${escHtml(t('fsp.preset.quickAddTitle'))}" title="${escHtml(t('fsp.preset.quickAddTitle'))}">+</button>`;
      } else {
        wrap.innerHTML =
          `<span class="fsp-padd-inline" role="group" aria-label="${escHtml(t('fsp.preset.quickAddTitle'))}">` +
            `<input type="text" class="fsp-padd-input" data-fsp-quickadd-input="1" maxlength="32" placeholder="${escHtml(t('fsp.preset.quickAddPh'))}" aria-label="${escHtml(t('fsp.preset.quickAddPh'))}" value="${escHtml(state.draft)}">` +
            `<button type="button" class="fsp-padd-ok" data-fsp-act="quickaddsave" title="${escHtml(t('fsp.preset.quickAddSave'))}" aria-label="${escHtml(t('fsp.preset.quickAddSave'))}">✓</button>` +
            `<button type="button" class="fsp-padd-cancel" data-fsp-act="quickaddcancel" title="${escHtml(t('fsp.preset.quickAddCancel'))}" aria-label="${escHtml(t('fsp.preset.quickAddCancel'))}">×</button>` +
          `</span>`;
      }
      return wrap;
    }

    function mountControls() {
      if (state.presets) {
        const canDelAny = state.presets.length > 1;
        const buttonsHtml = state.presets.map((p) => {
          const isAct = p.id === state.activePresetId;
          const cnt = isAct ? state.visibleCount : (p.count != null ? p.count : (Array.isArray(p.items) ? p.items.length : 0));
          const isCustom = !p.builtin;
          const showX = isCustom || (opts.allowDeleteBuiltin && canDelAny);
          return `<button type="button" class="fsp-pbtn${isAct ? ' fsp-on' : ''}" aria-pressed="${isAct ? 'true' : 'false'}" data-fsp-preset="${escHtml(p.id)}"${isCustom ? ' data-fsp-custom="1"' : ''} title="${escHtml(p.desc || p.name || '')}">` +
            `${escHtml(p.name)}<span class="fsp-cntbadge">${cnt}</span>` +
            (showX ? `<span class="fsp-px" role="button" tabindex="-1" data-fsp-delpreset="${escHtml(p.id)}" aria-label="${escHtml(t('fsp.preset.delTip'))}" title="${escHtml(t('fsp.preset.delTip'))}">×</span>` : '') +
          `</button>`;
        }).join('');

        let slot = pbarEl.querySelector('[data-fsp-preset-slot="1"]');
        if (!slot) {
          pbarEl.innerHTML = `<span data-fsp-preset-slot="1" style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap;"></span>` +
            (opts.trailingHtml || '');
          slot = pbarEl.querySelector('[data-fsp-preset-slot="1"]');
        }
        slot.innerHTML = buttonsHtml;
        slot.appendChild(renderQuickAddFragment());
      } else {
        const old = pbarEl.querySelector('[data-fsp-quickadd-wrap="1"]');
        if (old) old.remove();
        const frag = renderQuickAddFragment();
        const pbtns = pbarEl.querySelectorAll('.fsp-pbtn');
        const lastBtn = pbtns.length ? pbtns[pbtns.length - 1] : null;
        if (lastBtn && lastBtn.parentNode) {
          lastBtn.parentNode.insertBefore(frag, lastBtn.nextSibling);
        } else {
          pbarEl.insertBefore(frag, pbarEl.firstChild);
        }
      }

      if (state.adding) {
        const inp = pbarEl.querySelector('[data-fsp-quickadd-input="1"]');
        if (inp) {
          try {
            inp.focus({ preventScroll: true });
            inp.setSelectionRange(inp.value.length, inp.value.length);
          } catch (_) {  }
        }
      }
    }

    function openAdd() {
      state.adding = true;
      state.draft = '';
      mountControls();
    }

    function closeAdd(restoreFocus) {
      state.adding = false;
      state.draft = '';
      mountControls();
      if (restoreFocus) {
        const plusBtn = pbarEl.querySelector('[data-fsp-act="quickaddopen"]');
        if (plusBtn) try { plusBtn.focus({ preventScroll: true }); } catch (_) {  }
      }
    }

    function commitAdd() {
      const inp = pbarEl.querySelector('[data-fsp-quickadd-input="1"]');
      const raw = String((inp ? inp.value : state.draft) || '').trim();
      const name = (raw || t('fsp.preset.quickAddDefault', { n: getCustomCount() + 1 })).slice(0, 32);
      const newId = 'cust_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      const curItems = typeof opts.getCurrentLayoutItems === 'function' ? opts.getCurrentLayoutItems() : null;
      const count = Array.isArray(curItems) ? curItems.length : state.visibleCount;
      const created = { id: newId, name, builtin: false, count, items: curItems || [] };
      if (state.presets) {
        state.presets.push(created);
        state.activePresetId = newId;
        state.visibleCount = count;
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fsp-pbtn fsp-on';
        btn.setAttribute('aria-pressed', 'true');
        btn.setAttribute('data-fsp-preset', newId);
        btn.setAttribute('data-fsp-custom', '1');
        btn.innerHTML = `${escHtml(name)}<span class="fsp-cntbadge">${count}</span><span class="fsp-px" role="button" tabindex="-1" data-fsp-delpreset="${escHtml(newId)}" aria-label="${escHtml(t('fsp.preset.delTip'))}" title="${escHtml(t('fsp.preset.delTip'))}">×</span>`;
        pbarEl.querySelectorAll('.fsp-pbtn.fsp-on').forEach((b) => {
          b.classList.remove('fsp-on');
          b.setAttribute('aria-pressed', 'false');
        });
        const wrap = pbarEl.querySelector('[data-fsp-quickadd-wrap="1"]');
        if (wrap && wrap.parentNode) wrap.parentNode.insertBefore(btn, wrap);
      }
      state.adding = false;
      state.draft = '';
      if (typeof opts.onSavePreset === 'function') {
        opts.onSavePreset(name, created);
      }
      mountControls();
      return created;
    }

    const onClick = (e) => {
      const del = e.target && e.target.closest ? e.target.closest('[data-fsp-delpreset]') : null;
      if (del) {
        e.stopPropagation();
        const pid = del.getAttribute('data-fsp-delpreset');
        if (state.presets) {
          if (state.presets.length <= 1) return;
          const idx = state.presets.findIndex((p) => p.id === pid);
          if (idx >= 0) {
            state.presets.splice(idx, 1);
            if (state.activePresetId === pid) {
              const fb = state.presets[Math.min(idx, state.presets.length - 1)] || state.presets[0];
              state.activePresetId = fb ? fb.id : '';
              if (fb && typeof opts.onSelectPreset === 'function') opts.onSelectPreset(fb.id, fb);
            }
          }
          mountControls();
        } else {
          const btn = del.closest('.fsp-pbtn[data-fsp-custom="1"]');
          if (btn) btn.remove();
        }
        if (typeof opts.onDeletePreset === 'function') opts.onDeletePreset(pid);
        return;
      }

      const pre = e.target && e.target.closest ? e.target.closest('button.fsp-pbtn[data-fsp-preset]') : null;
      if (pre && state.presets) {
        const pid = pre.getAttribute('data-fsp-preset');
        state.activePresetId = pid;
        const found = state.presets.find((p) => p.id === pid);
        if (found && found.count != null) state.visibleCount = found.count;
        mountControls();
        if (typeof opts.onSelectPreset === 'function') opts.onSelectPreset(pid, found);
        return;
      }

      const actEl = e.target && e.target.closest ? e.target.closest('[data-fsp-act]') : null;
      if (!actEl) return;
      const act = actEl.getAttribute('data-fsp-act');
      if (act === 'quickaddopen') {
        e.stopPropagation();
        openAdd();
      } else if (act === 'quickaddsave') {
        e.stopPropagation();
        commitAdd();
      } else if (act === 'quickaddcancel') {
        e.stopPropagation();
        closeAdd(true);
      }
    };

    const onKeyDown = (e) => {
      const inp = e.target && e.target.matches && e.target.matches('[data-fsp-quickadd-input="1"]') ? e.target : null;
      if (!inp) return;
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        e.stopPropagation();
        commitAdd();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeAdd(true);
      }
    };

    const onInput = (e) => {
      if (e.target && e.target.matches && e.target.matches('[data-fsp-quickadd-input="1"]')) {
        state.draft = e.target.value;
      }
    };

    pbarEl.addEventListener('click', onClick);
    pbarEl.addEventListener('keydown', onKeyDown);
    pbarEl.addEventListener('input', onInput);
    mountControls();

    const rootNode = pbarEl.getRootNode ? pbarEl.getRootNode() : document;
    const custPopEl = opts.custPopEl
      || (rootNode && rootNode.querySelector ? (rootNode.querySelector('#fsp-custpop') || rootNode.querySelector('#fsp-cpop')) : null);
    const custCtrl = custPopEl ? enhanceCustPopoverSelectNone(custPopEl, opts) : null;

    return {
      openAdd,
      closeAdd,
      commitAdd,
      sync(next = {}) {
        if (Array.isArray(next.presets)) state.presets = next.presets.map((p) => Object.assign({}, p));
        if (next.activePresetId !== undefined) state.activePresetId = next.activePresetId;
        if (typeof next.visibleCount === 'number') state.visibleCount = next.visibleCount;
        mountControls();
        if (custPopEl) enhanceCustPopoverSelectNone(custPopEl, opts);
      },
      getState() {
        return {
          adding: state.adding,
          activePresetId: state.activePresetId,
          presets: state.presets ? state.presets.map((p) => Object.assign({}, p)) : null
        };
      },
      destroy() {
        pbarEl.removeEventListener('click', onClick);
        pbarEl.removeEventListener('keydown', onKeyDown);
        pbarEl.removeEventListener('input', onInput);
        if (custCtrl && typeof custCtrl.destroy === 'function') custCtrl.destroy();
      }
    };
  }

  const IC01 = {
    fs: '<svg viewBox="0 0 16 16"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/></svg>',
    ex: '<svg viewBox="0 0 16 16"><path d="M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5"/></svg>',
    up: '<svg viewBox="0 0 16 16"><path d="M4 10l4-4 4 4"/></svg>',
    down: '<svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg>'
  };

  function tierOf01(w, h) {
    if (h < 140) return 'XS';
    if (w >= 1000 && h >= 440) return 'FS';
    if (w >= 880 && h >= 290) return 'XL';
    if (w >= 560) return 'M';
    if (h >= 262) return 'L';
    if (w < 372) return 'C';
    return 'S';
  }

  function mountCard01(container, liveData, opts = {}) {
    if (!container) return null;
    if (!container.id) container.id = 'fsp-card-overview-kpi';
    container.classList.add('fsp-proto-host');

    const t = createTranslator(opts.tx, opts.lang);
    const SEGS = [
      { id: 'msg',   name: t('fsp.c01.segMsg'),   sh: t('fsp.c01.segMsg'),        c: '--c-msg',   res: 0, d: '用户提示词与工具结果 + 助手输出与思考，压缩后还包含历史摘要.' },
      { id: 'skill', name: t('fsp.c01.segSkill'), sh: t('fsp.c01.segSkill'),      c: '--c-skill', res: 1, d: '本会话读取过的 SKILL.md 正文，读取后持续常驻.' },
      { id: 'mem',   name: t('fsp.c01.segMem'),   sh: t('fsp.c01.segMemShort'),   c: '--c-mem',   res: 1, d: 'GEMINI.md / AGENTS.md 等记忆文件正文，会话启动时载入.' },
      { id: 'unacc', name: t('fsp.c01.segUnacc'), sh: t('fsp.c01.segUnacc'),      c: '--c-unacc', res: 1, d: '服务端计入但无法归属到具体来源的 Token.' },
      { id: 'stool', name: t('fsp.c01.segStool'), sh: t('fsp.c01.segStoolShort'), c: '--c-stool', res: 1, d: '内置系统工具的 JSON Schema 定义，会话内常驻.' },
      { id: 'inj',   name: t('fsp.c01.segInj'),   sh: t('fsp.c01.segInjShort'),   c: '--c-inj',   res: 1, d: '用户规则、工作区规则与 Hook 注入的上下文片段.' },
      { id: 'sys',   name: t('fsp.c01.segSys'),   sh: t('fsp.c01.segSysShort'),   c: '--c-sys',   res: 1, d: '系统提示词正文，每次请求都会完整携带.' },
      { id: 'mcp',   name: t('fsp.c01.segMcp'),   sh: t('fsp.c01.segMcpShort'),   c: '--c-mcp',   res: 1, d: '已连接 MCP 服务器暴露的工具定义，会话内常驻.' }
    ];
    const SEG = Object.fromEntries(SEGS.map((s) => [s.id, s]));
    const RES_KEYS = ['skill', 'mem', 'unacc', 'stool', 'inj', 'sys', 'mcp'];
    const MSG_PARTS = [
      ['user', t('fsp.c01.partUser'), '--c-user'],
      ['asst', t('fsp.c01.partAsst'), '--c-msg'],
      ['sum', t('fsp.c01.partSum'), '--c-inj']
    ];
    const LCOL = [
      ['p', '轮次'], ['n', '请求'], ['steps', '步骤'], ['tok', 'Token'],
      ['cost', '费用'], ['hit', '命中'], ['spd', '均速'], ['p50', '首字 P50'], ['ev', '异常']
    ];
    const RCOL = [
      ['name', '构成类别'], ['type', '性质'], ['k', '占用'],
      ['win', '占窗口'], ['used', '占已用'], ['delta', '较上一轮']
    ];
    const CELL2COL = { cost: 'cost', hit: 'hit', spd: 'spd', err: 'ev', tok: 'tok', dur: 'steps', ttft: 'p50', think: 'tok' };

    const st = {
      norm: normalizeLiveData(liveData, t),
      opts: Object.assign({}, opts),
      seg: opts.initialSeg || null,
      cell: opts.initialCell || null,
      round: opts.initialRound != null ? opts.initialRound : null,
      probe: null,
      hov: null,
      gh: null,
      brush: null,
      rng: null,
      sortL: { k: 'p', d: -1 },
      sortR: { k: 'k', d: -1 },
      tier: null,
      m: null,
      grid: null,
      w: 0,
      h: 0,
      folded: false
    };

    let cardEl = container.querySelector(':scope > .card.fsp-proto-card-01');
    if (!cardEl) {
      const rzEls = Array.from(container.querySelectorAll(':scope > .fsp-rz'));
      container.innerHTML = '';
      cardEl = document.createElement('div');
      cardEl.className = 'card fsp-proto-card-01';
      container.appendChild(cardEl);
      rzEls.forEach((r) => container.appendChild(r));
    }

    const tip = ensureTipEl(container);
    const lvVar = (n) => '--lv' + n;
    const isLive = () => st.norm.isLive || st.norm.status === 'live';
    const winK = () => st.norm.winK;
    const thrK = () => st.norm.thrK;
    const hasFilter = () => !!(st.seg || st.cell || st.rng || st.round != null);

    function compAtK(q) {
      const N = st.norm;
      const base = N.compTok;
      const o = { sum: 0, user: 0, asst: 0 };
      RES_KEYS.forEach((k) => { o[k] = (base[k] || 0) / 1000; });
      const resK = N.resTok / 1000;
      if (q) {
        const qCtxK = q.ctx / 1000;
        o.sum = q.cmp ? (base.sum || 0) / 1000 : 0;
        const dyn = Math.max(0, qCtxK - resK - o.sum);
        const ru = (base.user + base.asst) > 0 ? base.user / (base.user + base.asst) : 0.708;
        o.user = dyn * ru;
        o.asst = dyn - o.user;
      }
      o.msg = o.sum + o.user + o.asst;
      return o;
    }

    function computeStats(pi) {
      const N = st.norm;
      const resK = N.resTok / 1000;
      if (!N.calls.length) {
        return { empty: true, ctx: resK, res: resK, comp: compAtK(null), n: 0, steps: 0, rs: [], cmp: 0, ev: 0 };
      }
      const rs = pi == null ? N.calls : N.calls.filter((q) => q.pIdx === pi);
      const list = rs.length ? rs : N.calls;
      const last = list[list.length - 1];
      const S = (k) => sum(list.map((q) => Number(q[k] || 0)));
      const read = S('cache');
      const neu = S('fresh');
      const unc = S('wr');
      const out = S('out');
      const think = S('think');
      const brk = list.filter((q) => q.brk).length;
      const fail = list.filter((q) => q.fail).length;
      const retry = list.filter((q) => q.retry).length;
      const tt = list.map((q) => q.ttft).filter((v) => v != null && Number.isFinite(v)).sort((a, b) => a - b);
      const pc = (p) => (tt.length ? tt[Math.round(p * (tt.length - 1))] : 0);
      const spdArr = list.map((q) => q.spd).filter((v) => v > 0);
      const spdMean = spdArr.length ? sum(spdArr) / spdArr.length : 0;
      const spdLast = last.spd || spdMean;
      const lastCtxK = last.ctx / 1000;
      const totalIn = read + neu + unc;
      return {
        empty: false,
        rs: list,
        last,
        res: resK,
        ctx: lastCtxK,
        comp: compAtK(last),
        cmp: last.cmp || 0,
        read,
        neu,
        unc,
        out,
        think,
        tok: totalIn + out + think,
        cost: S('cost'),
        saved: S('saved'),
        hit: totalIn > 0 ? read / totalIn : 0,
        spdLast,
        spdMean,
        n: list.length,
        steps: S('steps'),
        dur: S('dur'),
        p50: pc(0.5),
        p95: pc(0.95),
        tLast: last.ttft != null ? last.ttft : pc(0.5),
        brk,
        fail,
        retry,
        ev: brk + fail + retry
      };
    }

    const taskNow = (m) => (st.round != null && m.last ? m.last.tasks : st.norm.runningTasks);
    const ctxTone = (m) => (m.ctx / winK() < 0.7 ? '--ok' : m.ctx / winK() < 0.9 ? '--warn' : '--bad');

    const METRICS = [
      { k: 'ctx', th: [20, 52, 82], inv: 0, l: t('fsp.c01.mCtx'), always: 1, tone: ctxTone,
        v: (m) => pctF(m.ctx / winK()) + '%',
        sub: (m) => `${fK(m.ctx)} / ${Math.round(winK())}K`,
        d3: (m) => `${t('fsp.c01.resident')} ${fK(m.res)}`,
        s: (q) => (q.ctx / 1000) / winK() * 100, pt: (x) => x.toFixed(1) + '%' },
      { k: 'gap', th: [605, 360, 140], inv: 1, l: t('fsp.c01.mGap'), always: 1, tone: ctxTone,
        v: (m) => fK(Math.max(0, thrK() - m.ctx)),
        sub: (m) => `已压缩 ${m.cmp} 次`,
        d3: () => `阈值 ${Math.round(thrK())}K`,
        s: (q) => Math.max(0, thrK() - q.ctx / 1000), pt: (x) => x.toFixed(1) + 'K' },
      { k: 'cost', th: [0.022, 0.038, 0.068], inv: 0, l: t('fsp.c01.mCost'),
        v: (m) => '≈$' + m.cost.toFixed(2),
        sub: (m) => '省 ≈$' + m.saved.toFixed(2),
        d3: (m) => `均 $${(m.cost / Math.max(1, m.n)).toFixed(3)}/次`,
        s: (q) => q.cost, pt: (x) => '$' + x.toFixed(3) },
      { k: 'hit', th: [92, 84, 72], inv: 1, l: t('fsp.c01.mHit'),
        tone: (m) => (m.hit >= 0.9 ? '--ok' : m.hit >= 0.75 ? '--warn' : '--bad'),
        v: (m) => pctF(m.hit) + '%',
        sub: (m) => `${m.brk} 次断缓`,
        d3: (m) => `读 ${fT(m.read)} / 新 ${fT(m.neu)}`,
        s: (q) => (q.cache + q.fresh > 0 ? (q.cache / (q.cache + q.fresh)) * 100 : 100), pt: (x) => x.toFixed(1) + '%' },
      { k: 'spd', th: [258, 228, 192], inv: 1, l: t('fsp.c01.mSpd'),
        tone: () => (isLive() ? '--live' : '--t3'),
        v: (m) => Math.round(m.spdLast) + ' tok/s',
        sub: (m) => `${m.n} 次请求`,
        d3: (m) => `均值 ${Math.round(m.spdMean)} tok/s`,
        s: (q) => q.spd, pt: (x) => Math.round(x) + ' tok/s' },
      { k: 'err', th: [1, 4, 9], inv: 0, l: t('fsp.c01.mErr'),
        tone: (m) => (m.fail ? '--bad' : m.ev ? '--warn' : '--ok'),
        v: (m) => String(m.ev),
        sub: (m) => `${m.fail} 败 · ${m.retry} 重 · ${m.brk} 断`,
        subS: (m) => `${m.fail}败 ${m.retry}重 ${m.brk}断`,
        d3: (m) => `异常率 ${pctF(m.ev / Math.max(1, m.n))}%`,
        s: (q) => q.evc, pt: (x) => `累计 ${x} 次` },
      { k: 'tok', th: [8e6, 26e6, 62e6], inv: 0, l: t('fsp.c01.mTok'),
        v: (m) => fT(m.tok),
        sub: (m) => `出 ${fT(m.out)} · 思 ${fT(m.think)}`,
        d3: (m) => `入 ${fT(m.read + m.neu + m.unc)} 含缓存读`,
        s: (q) => q.tokc, pt: (x) => '累计 ' + fT(x) },
      { k: 'dur', th: [6.0, 11.5, 17.5], inv: 0, l: t('fsp.c01.mDur'),
        v: (m) => fS(m.dur),
        sub: (m) => `${m.steps} 步实测`,
        d3: (m) => `均 ${(m.dur / Math.max(1, m.steps)).toFixed(1)}s/步`,
        s: (q) => q.dur, pt: (x) => x.toFixed(1) + 's 耗时' },
      { k: 'ttft', th: [2.2, 4.2, 6.8], inv: 0, l: t('fsp.c01.mTtft'),
        v: (m) => m.p50.toFixed(1) + 's',
        sub: (m) => `最近 ${m.tLast.toFixed(1)}s`,
        d3: (m) => `P95 ${m.p95.toFixed(1)}s`,
        s: (q) => q.ttft != null ? q.ttft : 0, pt: (x) => x.toFixed(1) + 's' },
      { k: 'think', th: [25, 34, 43], inv: 0, l: t('fsp.c01.mThink'),
        v: (m) => Math.round((m.think / Math.max(1, m.out + m.think)) * 100) + '%',
        sub: (m) => `${fT(m.think)} / ${fT(m.out + m.think)}`,
        d3: () => '不重复计费',
        s: (q) => (q.out + q.think > 0 ? (q.think / (q.out + q.think)) * 100 : 0), pt: (x) => Math.round(x) + '%' },
      { k: 'idle', th: [45, 140, 240], inv: 0, l: t('fsp.c01.mIdle'),
        tone: () => (st.round == null && !isLive() && st.norm.idleSec >= 240 ? '--warn' : '--t3'),
        v: (m) => (st.round != null && m.rs[0] ? fS(m.rs[0].gap) : isLive() ? '0s' : st.norm.idleSec >= 300 ? '5m+' : fS(st.norm.idleSec)),
        sub: () => (st.round != null ? '该轮开始前空闲' : isLive() ? '生成中 缓存保温' : st.norm.idleSec >= 300 ? 'TTL 已过期' : `5m TTL 余 ${fS2(300 - st.norm.idleSec)}`),
        subS: () => (st.round != null ? '轮前空闲' : isLive() ? '保温中' : st.norm.idleSec >= 300 ? '已过期' : `余 ${fS2(300 - st.norm.idleSec)}`),
        d3: () => (st.norm.idleSec >= 300 && !isLive() ? '下次请求将重写缓存' : '过期后整段重写缓存'),
        s: (q) => q.gap, pt: (x) => Math.round(x) + 's 间隔' },
      { k: 'task', th: [1, 2, 3], inv: 0, l: t('fsp.c01.mTask'),
        tone: (m) => (taskNow(m) ? '--live' : '--t3'),
        v: (m) => String(taskNow(m)),
        sub: () => `主 ${st.norm.mainAgents} · 子 ${st.norm.subAgents}`,
        d3: (m) => (taskNow(m) ? `${taskNow(m)} 个仍在运行` : '当前无后台任务'),
        s: (q) => q.tasks, pt: (x) => x + ' 个并行' }
    ];
    const MET = Object.fromEntries(METRICS.map((d) => [d.k, d]));

    function stageOf01(d, v) {
      const th = d && d.th;
      if (!th) return 1;
      if (d.inv) return v > th[0] ? 1 : v > th[1] ? 2 : v > th[2] ? 3 : 4;
      return v < th[0] ? 1 : v < th[1] ? 2 : v < th[2] ? 3 : 4;
    }

    function sampleRs(d, rs, K = 34) {
      const n = rs.length;
      const vs = rs.map(d.s);
      const keep = new Set([0, n - 1]);
      for (let i = 1; i < n; i++) if (rs[i].cmp !== rs[i - 1].cmp) { keep.add(i - 1); keep.add(i); }
      const B = Math.max(2, K - keep.size);
      for (let b = 0; b < B; b++) {
        const a = Math.floor((b * n) / B);
        const e = Math.max(a + 1, Math.floor(((b + 1) * n) / B));
        let mean = 0;
        for (let i = a; i < e; i++) mean += vs[i];
        mean /= e - a;
        let best = a;
        let bs = -1;
        for (let i = a; i < e; i++) {
          const q = rs[i];
          const sc = Math.abs(vs[i] - mean) * (q.brk || q.fail || q.retry ? 2 : 1);
          if (sc > bs) { bs = sc; best = i; }
        }
        keep.add(best);
      }
      return [...keep].sort((x, y) => x - y).map((i) => rs[i]);
    }

    function series01(d, m) {
      if (m.empty) return [];
      const rs = st.round == null && m.rs.length > 36 ? sampleRs(d, m.rs) : m.rs;
      return rs.map((q) => ({ i: q.i, v: d.s(q) }));
    }

    function statusHTML(tier) {
      const map = {
        ready: ['', t('fsp.c01.stReady'), t('fsp.c01.stReadyShort')],
        live: ['live', t('fsp.c01.stLive'), t('fsp.c01.stLiveShort')],
        warn: ['warn', t('fsp.c01.stWarn'), t('fsp.c01.stWarnShort')],
        idle: ['idle', t('fsp.c01.stIdle'), t('fsp.c01.stIdleShort')]
      };
      const s = map[st.norm.status] || map.ready;
      return `<span class="st"><i class="dot ${s[0]}"></i>${escHtml(tier === 'C' ? s[2] : s[1])}</span>`;
    }

    function headHTML(tier, m) {
      const N = st.norm;
      const wide = tier === 'M' || tier === 'XL' || tier === 'FS';
      const f = hasFilter();
      const [d, n] = N.prog;
      const progPct = n > 0 ? Math.round((d / n) * 100) : 0;
      const prog = tier !== 'C' && n > 0
        ? `<span class="prog" title="${escHtml(t('fsp.c01.taskProg'))}"><span class="fsp-task-pbar"><i style="width:${progPct}%"></i></span>${d}/${n}</span>`
        : '';
      const R = st.round != null ? N.turns[st.round] : null;
      const cnt = R ? `${R.id} · ${m.n}R` : tier === 'C' ? `${m.n}R` : `${m.n}R · ${m.steps}S`;
      const titleText = N.title + (R ? `  ${t('fsp.c01.recalcBy', { id: R.id })}` : '');
      const title = wide ? `<span class="ttl fsp-t">${escHtml(titleText || t('fsp.c01.stReady'))}</span>` : `<span class="sp-f"></span>`;
      const lk = f ? `<button type="button" class="lk" data-a="clear" aria-label="${escHtml(t('fsp.c01.clearLinkAria'))}">${escHtml(t('fsp.c01.clearLink'))}<em>×</em></button>` : '';
      const isFS = tier === 'FS';
      return `<div class="hd fsp-h${f ? ' lkon' : ''}" data-fsp-drag="overview-kpi"><span class="fsp-t-wrap">${statusHTML(tier)}</span><span class="tier">${tier}</span>${title}${prog}<span class="cnt">${escHtml(cnt)}</span>${lk}` +
        `<button type="button" class="ib" data-a="fold" aria-label="${escHtml(t('fsp.c01.foldAria'))}">${IC01.up}</button>` +
        `<button type="button" class="ib" data-a="fs" aria-label="${escHtml(isFS ? t('fsp.c01.fsExitAria') : t('fsp.c01.fsEnterAria'))}">${isFS ? IC01.ex : IC01.fs}</button></div>`;
    }

    function wbHTML(tier, m) {
      const W = winK();
      const segs = SEGS.map((s) => (m.comp[s.id] > 0
        ? `<i class="sg${st.seg === s.id ? ' on' : ''}" data-sid="${s.id}" style="width:${(m.comp[s.id] / W) * 100}%;background:var(${s.c})"></i>`
        : '')).join('') + '<i class="sg sg-free" data-sid="free"></i>';
      const u = m.ctx / W;
      const p = pctF(u);
      const pc = `<b class="${u >= 0.9 ? 'hot' : ''}">${p}%</b>`;
      const cap = tier === 'C'
        ? `${t('fsp.c01.usedShort')} ${pc}`
        : tier === 'S'
          ? `${t('fsp.c01.usedLabel')} ${pc} · ${fK(m.ctx)}`
          : `${t('fsp.c01.usedLabel')} ${pc} · ${fK(m.ctx)} / ${Math.round(W)}K${tier === 'XL' || tier === 'FS' ? `<em>${escHtml(t('fsp.c01.autoCompact97'))}</em>` : ''}`;
      let triHtml = '';
      if (st.opts.showTripleBars) {
        const ctxPct = clamp(u * 100, 0, 100);
        const hitPct = m.empty ? 0 : clamp(m.hit * 100, 0, 100);
        const [pd, pn] = st.norm.prog;
        const progPct = pn > 0 ? clamp((pd / pn) * 100, 0, 100) : 0;
        triHtml = `<div class="wb-tri">` +
          `<div class="wb-tri-item"><span>${escHtml(t('fsp.c01.triCtx'))}</span><span class="wb-tri-track"><i style="width:${ctxPct.toFixed(1)}%;--c:var(--c-msg)"></i></span><b>${p}%</b></div>` +
          `<div class="wb-tri-item"><span>${escHtml(t('fsp.c01.triHit'))}</span><span class="wb-tri-track"><i style="width:${hitPct.toFixed(1)}%;--c:var(--c-user)"></i></span><b>${m.empty ? '—' : pctF(m.hit) + '%'}</b></div>` +
          `<div class="wb-tri-item"><span>${escHtml(t('fsp.c01.triProg'))}</span><span class="wb-tri-track"><i style="width:${progPct.toFixed(1)}%;--c:var(--c-mcp)"></i></span><b>${pn > 0 ? `${pd}/${pn}` : '—'}</b></div>` +
          `</div>`;
      }
      return `<div class="wb"><div class="wb-row"><div class="wb-t" data-wb role="img" aria-label="${escHtml(t('fsp.c01.mCtx'))} ${p}%"><div class="wb-tr">${segs}</div><div class="wb-z"></div><div class="wb-th"></div></div><span class="wb-cap">${cap}</span></div>` +
        triHtml +
        `<div class="sgd fsp-seg" data-grid role="img" aria-label="上下文步进格子条"><canvas data-fsp-v="ctxmap"></canvas><i class="sgd-head"></i></div></div>`;
    }

    function lgHTML(tier, m) {
      return `<div class="lg">${SEGS.map((s) => {
        const on = st.seg === s.id;
        const v = m.comp[s.id];
        return `<button type="button" class="${on ? 'on' : ''}" data-seg="${s.id}" aria-pressed="${on}" style="--c:var(${s.c})"><i></i>${escHtml(tier === 'L' ? s.sh : s.name)}<span>${tier === 'FS' ? fK(v) : Math.round(v) + 'K'}</span></button>`;
      }).join('')}</div>`;
    }

    const KP_BRUSH_IDX = new Set([0, 1, 2, 3, 4, 6]);
    const prevKpiVals = new Map();

    function cellHTML(d, idx, tier, m, lay) {
      const nil = m.empty && !d.always;
      const on = st.cell === d.k;
      const rawValStr = nil ? '—' : String(d.v(m));
      const bumped = prevKpiVals.has(d.k) && prevKpiVals.get(d.k) !== rawValStr;
      prevKpiVals.set(d.k, rawValStr);
      const lvAttr = d.k === 'idle' ? ' data-fsp-lv="idle"' : '';
      const v = nil
        ? `<b class="v nil"${lvAttr}>—</b>`
        : `<b class="v${bumped ? ' fsp-kpi-bump' : ''}"${lvAttr}>${fmtValSmall(rawValStr)}</b>`;
      let sub = nil ? t('fsp.c01.waitFirst') : (tier === 'C' && d.subS ? d.subS(m) : d.sub(m));
      let pr = 0;
      if (d.k === 'ctx' && st.seg) {
        const s = SEG[st.seg];
        sub = `${tier === 'C' ? s.sh : s.name} ${fK(m.comp[st.seg])}`;
        pr = 1;
      }
      const d3 = nil ? '' : d.d3 ? d.d3(m) : '';
      const sp = nil ? [] : series01(d, m);
      const tone = nil ? '--t3' : lvVar(sp.length ? stageOf01(d, sp[sp.length - 1].v) : 1);
      const canBrush = KP_BRUSH_IDX.has(idx);
      const cvStyle = canBrush ? 'cursor:grab;pointer-events:auto' : 'cursor:default;pointer-events:none';
      const sb = `<em class="sub${pr ? ' pr' : ''}" data-sub data-o="${escHtml(sub)}" data-p="${pr}" style="display:block;font-style:normal;white-space:nowrap">${escHtml(sub)}</em>`;
      const body = `<div class="cv">${v}</div>${sb}<div class="ck"><canvas class="fsp-kbg" data-fsp-v="kp${idx}" style="${cvStyle}"></canvas></div><div class="d3">${escHtml(d3)}</div>`;
      return `<div class="cell${on ? ' on' : ''}" data-k="${d.k}" data-fsp-kp="${idx}"${canBrush ? ' data-fsp-brush="1"' : ''} style="cursor:pointer" tabindex="0" role="button" aria-pressed="${on}" aria-label="${escHtml(d.l)}"><div class="ci">` +
        `<div class="cl"><i style="--tone:var(${tone})"></i><span>${escHtml(d.l)}</span></div>${body}</div></div>`;
    }

    function resolveKpiCols01(tier, width) {
      const w = Number(width) || 0;
      if (w > 0 && w < 300) return 1;
      if (w > 0 && w < 460) return 2;
      const six = tier === 'C' || tier === 'S';
      return (six || tier === 'L') ? 3 : 6;
    }

    function gridHTML(tier, m, width) {
      const six = tier === 'C' || tier === 'S';
      const list = six ? METRICS.slice(0, 6) : METRICS;
      const cols = resolveKpiCols01(tier, width);
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const lay = 'lay-stack';
      return `<div class="gr fsp-k ${lay}" data-kpi-cols="${cols}" style="--cols:${cols};--rows:${rows}">${list.map((d, idx) => cellHTML(d, idx, tier, m, lay)).join('')}</div>`;
    }

    function chipsHTML(w, m) {
      const N = st.norm;
      if (!N.turns.length) return `<div class="pc"><span class="empty-hint">${escHtml(t('fsp.c01.roundEmpty'))}</span></div>`;
      const k = clamp(Math.floor((w - 330) / 92), 3, 8);
      const d = st.cell ? MET[st.cell] : null;
      const chips = N.turns.slice(-k).map((p) => {
        const ms = computeStats(p.pi);
        const on = st.round === p.pi;
        const val = d && d.k !== 'idle' && d.k !== 'task' ? d.v(ms) : `${ms.n}R`;
        return `<button type="button" class="chip${on ? ' on' : ''}" data-round="${p.pi}" aria-pressed="${on}">${escHtml(p.id)}<small>${escHtml(val)}</small>${ms.ev ? '<i></i>' : ''}</button>`;
      }).join('');
      const R = st.round != null ? N.turns[st.round] : null;
      return `<div class="pc"><span>${escHtml(t('fsp.c01.recentRounds'))}</span>${chips}<em>${escHtml(R ? t('fsp.c01.roundRecalc', { id: R.id, n: m.n }) : t('fsp.c01.roundHint'))}</em></div>`;
    }

    const thHTML = (cols, side, so, hc) => cols.map(([k, l]) => {
      const on = so.k === k;
      return `<th data-sort="${side}:${k}" class="${on ? 'on' : ''}${hc === k ? ' hl' : ''}" aria-sort="${on ? (so.d > 0 ? 'ascending' : 'descending') : 'none'}">${escHtml(l)}<span class="ar">${on ? (so.d > 0 ? '↑' : '↓') : ''}</span></th>`;
    }).join('');
    const sorter = (so) => (a, b) => {
      const x = a[so.k];
      const y = b[so.k];
      return (typeof x === 'string' ? x.localeCompare(y, 'zh') : x - y) * so.d;
    };
    const dlK = (d) => (Math.abs(d) < 0.05 ? '—' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(1) + 'K');

    function prevCompK() {
      const N = st.norm;
      if (!N.calls.length || !N.turns.length) return null;
      const pi = st.round != null ? st.round : N.turns.length - 1;
      if (pi <= 0) return null;
      const prevTurn = N.turns[pi - 1];
      return prevTurn ? compAtK(N.calls[prevTurn.b]) : null;
    }

    function rightTableHTML(m) {
      const cur = m.comp;
      const prev = prevCompK();
      const W = winK();
      const rows = SEGS.map((s, i) => ({
        id: s.id, i, name: s.name, c: s.c, type: s.res ? 0 : 1,
        k: cur[s.id], win: cur[s.id] / W, used: m.ctx ? cur[s.id] / m.ctx : 0,
        delta: prev ? cur[s.id] - prev[s.id] : 0
      }));
      const so = st.sortR;
      const max = Math.max(...rows.map((r) => r.k)) || 1;
      rows.sort(so.k === 'name' ? (a, b) => (a.i - b.i) * so.d : sorter(so));
      const tr = rows.map((r) => `<tr data-seg="${r.id}" class="${st.seg === r.id ? 'on' : ''}" tabindex="0" aria-selected="${st.seg === r.id ? 'true' : 'false'}"><td><span class="cdot" style="--c:var(${r.c})"></span>${escHtml(r.name)}</td><td><span class="tag${r.type ? '' : ' r'}">${escHtml(r.type ? t('fsp.c01.dynamic') : t('fsp.c01.resident'))}</span></td><td><span class="bi" style="--c:var(${r.c});width:${Math.max(2, (r.k / max) * 44)}px"></span>${fK(r.k)}</td><td>${pctF(r.win)}%</td><td>${pctF(r.used)}%</td><td>${dlK(r.delta)}</td></tr>`).join('');
      const tot = sum(rows.map((r) => r.delta));
      return `<div class="tph">${escHtml(t('fsp.c01.tblCtx'))}<span>${escHtml(t('fsp.c01.tblCtxSub', { res: fK(m.res), dyn: fK(Math.max(0, m.ctx - m.res)) }))}</span></div><div class="tw"><table><thead><tr>${thHTML(RCOL, 'R', so, null)}</tr></thead><tbody>${tr}</tbody><tfoot><tr><td>${escHtml(t('fsp.c01.tblTotal'))}</td><td></td><td>${fK(m.ctx)}</td><td>${pctF(m.ctx / W)}%</td><td>100%</td><td>${prev ? dlK(tot) : '—'}</td></tr></tfoot></table></div>`;
    }

    function tablesHTML(m) {
      const N = st.norm;
      if (!N.turns.length) {
        return `<div class="tb2"><div class="tp"><div class="tph">${escHtml(t('fsp.c01.tblPrompt'))}</div><div class="tmsg">${escHtml(t('fsp.c01.roundEmpty'))}</div></div><div class="tp">${rightTableHTML(m)}</div></div>`;
      }
      const rows = N.turns.map((p) => {
        const s = computeStats(p.pi);
        return { pi: p.pi, p: p.pi, id: p.id, n: s.n, steps: s.steps, tok: s.tok, cost: s.cost, hit: s.hit, spd: s.spdMean, p50: s.p50, ev: s.ev, fail: s.fail };
      });
      rows.sort(sorter(st.sortL));
      const hc = CELL2COL[st.cell];
      const td = (k, v) => `<td${hc === k ? ' class="hl"' : ''}>${v}</td>`;
      const tr = rows.map((r) => `<tr data-round="${r.pi}" class="${st.round === r.pi ? 'on' : ''}" tabindex="0" aria-selected="${st.round === r.pi ? 'true' : 'false'}"><td>${escHtml(r.id)}${r.ev ? `<span class="evd${r.fail ? ' f' : ''}"></span>` : ''}</td>${td('n', r.n)}${td('steps', r.steps)}${td('tok', fT(r.tok))}${td('cost', '$' + r.cost.toFixed(2))}${td('hit', pctF(r.hit) + '%')}${td('spd', Math.round(r.spd))}${td('p50', r.p50.toFixed(1) + 's')}${td('ev', r.ev)}</tr>`).join('');
      return `<div class="tb2"><div class="tp"><div class="tph">${escHtml(t('fsp.c01.tblPrompt'))}<span>${escHtml(t('fsp.c01.tblPromptSub', { n: N.turns.length }))}</span></div><div class="tw"><table><thead><tr>${thHTML(LCOL, 'L', st.sortL, hc)}</tr></thead><tbody>${tr}</tbody></table></div></div><div class="tp">${rightTableHTML(m)}</div></div>`;
    }

    function xsHTML(w, m) {
      const W = winK();
      const mini = SEGS.map((s) => (m.comp[s.id] > 0 ? `<i style="width:${(m.comp[s.id] / W) * 100}%;background:var(${s.c})"></i>` : '')).join('');
      const sep = '<span class="xs-sep"></span>';
      const parts = [statusHTML(w >= 480 ? 'S' : 'C'), `<span class="xs-m"><span class="xs-bar">${mini}</span><b>${pctF(m.ctx / W)}%</b></span>`];
      if (m.empty) parts.push(sep, `<span class="empty-hint">${escHtml(t('fsp.c01.xsEmpty'))}</span>`);
      else {
        parts.push(sep, `<span class="xs-m">${escHtml(t('fsp.c02.colHit'))} <b>${pctF(m.hit)}%</b></span>`);
        if (w >= 372) parts.push(sep, `<span class="xs-m"><b>${Math.round(m.spdLast)}</b>tok/s</span>`);
        if (w >= 560) parts.push(sep, `<span class="xs-m">≈$<b>${m.cost.toFixed(2)}</b></span>`, sep, `<span class="xs-m"><b>${m.n}</b>R  ${m.steps}S</span>`);
      }
      parts.push('<span class="sp-f"></span>', `<button type="button" class="ib" data-a="unfold" aria-label="${escHtml(t('fsp.c01.unfoldAria'))}">${IC01.down}</button>`);
      return parts.join('');
    }

    function snapshotVars01(el) {
      const getCS = typeof getComputedStyle === 'function'
        ? getComputedStyle
        : (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function' ? window.getComputedStyle.bind(window) : null);
      const cs = getCS ? getCS(el) : null;
      if (!cs || typeof cs.getPropertyValue !== 'function') return () => '';
      const cache = Object.create(null);
      const keys = ['--line-2', '--card', '--lv1', '--lv2', '--lv3', '--lv4', '--cell-e', '--cell-s', '--t1', '--t2', '--t3', '--bad', '--ff', ...SEGS.map((s) => s.c)];
      for (const k of keys) cache[k] = cs.getPropertyValue(k).trim();
      return (k) => (k in cache ? cache[k] : cs.getPropertyValue(k).trim());
    }

    function drawSpark(cv, pts, o) {
      const shared = st.sharedCss;
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      let W = 0, H = 0;
      if (shared && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW;
        H = cv._fspCssH;
      } else {
        const r = (o && o.rect) || cv.getBoundingClientRect();
        W = r.width;
        H = r.height;
        if (W > 0 && H > 0) { cv._fspCssW = W; cv._fspCssH = H; }
      }
      if (!W || !H) return;
      const g = shared ? (k) => shared.get(k) : ((o && o.g) || snapshotVars01(cv));
      const nextW = Math.round(W * dpr);
      const nextH = Math.round(H * dpr);
      if (cv.width !== nextW || cv.height !== nextH) {
        cv.width = nextW;
        cv.height = nextH;
      }
      const x = cv.getContext('2d');
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, W, H);
      const line = g('--line-2') || 'rgba(255,255,255,0.11)';
      const lv = (v) => stageOf01(o.d, v);
      const lc = (v) => g(lvVar(lv(v))) || '#338CED';
      if (pts.length < 2) {
        x.strokeStyle = line;
        x.setLineDash([2, 3]);
        x.beginPath();
        x.moveTo(0, H - 1.5);
        x.lineTo(W, H - 1.5);
        x.stroke();
        if (pts.length === 1) {
          x.setLineDash([]);
          x.fillStyle = lc(pts[0].v);
          x.beginPath();
          x.arc(W - 3, H / 2, 2.2, 0, Math.PI * 2);
          x.fill();
        }
        return;
      }
      const vs = pts.map((p) => p.v);
      let lo = Math.min(...vs);
      let hi = Math.max(...vs);
      if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
      const pad = 2.5;
      const n = pts.length;
      const X = (i) => pad + ((W - 2 * pad) * i) / (n - 1);
      const Y = (v) => H - pad - ((H - 2 * pad) * (v - lo)) / (hi - lo);
      const th = (o.d && o.d.th) || [];
      const runs = [];
      const push = (l, p0, p1) => {
        const s = runs[runs.length - 1];
        if (s && s.lv === l) s.p.push(p1);
        else runs.push({ lv: l, p: [p0, p1] });
      };
      for (let i = 1; i < n; i++) {
        const v0 = pts[i - 1].v;
        const v1 = pts[i].v;
        const x0 = X(i - 1);
        const x1 = X(i);
        const a = Math.min(v0, v1);
        const b = Math.max(v0, v1);
        const cuts = th.filter((T) => T > a && T < b).map((T) => (T - v0) / (v1 - v0)).sort((p, q) => p - q);
        let tp = 0;
        let pp = [x0, Y(v0)];
        [...cuts, 1].forEach((frac) => {
          const p = [x0 + (x1 - x0) * frac, Y(v0 + (v1 - v0) * frac)];
          push(lv(v0 + (v1 - v0) * (tp + frac) / 2), pp, p);
          tp = frac;
          pp = p;
        });
      }
      const tracePath = (s) => {
        x.beginPath();
        s.p.forEach((p, k) => (k ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
      };
      runs.forEach((s) => {
        tracePath(s);
        x.lineTo(s.p[s.p.length - 1][0], H);
        x.lineTo(s.p[0][0], H);
        x.closePath();
        x.globalAlpha = o.sel ? 0.15 : 0.09;
        x.fillStyle = g(lvVar(s.lv)) || '#338CED';
        x.fill();
      });
      x.globalAlpha = 1;
      x.lineWidth = o.sel ? 1.75 : 1.45;
      x.lineJoin = 'round';
      x.lineCap = 'round';
      runs.forEach((s) => {
        tracePath(s);
        x.strokeStyle = g(lvVar(s.lv)) || '#338CED';
        x.stroke();
      });
      const li = o.probe != null ? o.probe : n - 1;
      if (o.probe != null) {
        x.strokeStyle = line;
        x.lineWidth = 1;
        x.beginPath();
        x.moveTo(Math.round(X(li)) + 0.5, 0);
        x.lineTo(Math.round(X(li)) + 0.5, H);
        x.stroke();
      }
      const stageSet = new Set(runs.map((s) => s.lv));
      if (stageSet.size < 2 && pts.length >= 2 && hi > lo) {
        stageSet.add(1);
        stageSet.add(2);
      }
      cv._kpStages = [...stageSet];
      cv._kpLastPt = { x: X(li), y: Y(pts[li].v), col: lc(pts[li].v), W, H };
      const kpIdx = Number(cv.closest('.cell')?.dataset?.fspKp);
      if (KP_BRUSH_IDX.has(kpIdx)) {
        cv._brush = { kind: 'time', x0: 0, pw: W, t0: -90, t1: 0 };
        cv.style.cursor = 'grab';
      } else {
        cv._brush = null;
        cv.style.cursor = 'default';
      }
      x.fillStyle = g('--card') || '#151517';
      x.beginPath();
      x.arc(X(li), Y(pts[li].v), 3.4, 0, Math.PI * 2);
      x.fill();
      x.fillStyle = lc(pts[li].v);
      x.beginPath();
      x.arc(X(li), Y(pts[li].v), 2.2, 0, Math.PI * 2);
      x.fill();
    }

    function drawCell(cell, preRead) {
      const d = MET[cell.dataset.k];
      if (!d || !st.m) return;
      const pts = series01(d, st.m);
      const pr = st.probe && st.probe.k === d.k && pts.length ? Math.min(st.probe.idx, pts.length - 1) : null;
      const cv = (preRead && preRead.cv) || cell.querySelector('canvas');
      if (cv) drawSpark(cv, pts, { probe: pr, d, sel: st.cell === d.k, rect: preRead && preRead.rect, g: preRead && preRead.g });
      if (st.sharedCss) return;
      const dot = cell.querySelector('.cl i');
      const lp = pr != null ? pts[pr] : pts[pts.length - 1];
      if (dot && lp) {
        const nextTone = `var(${lvVar(stageOf01(d, lp.v))})`;
        if (dot.style.getPropertyValue('--tone') !== nextTone) dot.style.setProperty('--tone', nextTone);
      }
      const sb = cell.querySelector('[data-sub]');
      if (!sb) return;
      if (pr != null) {
        const nextTxt = `R${pts[pr].i + 1} · ${d.pt(pts[pr].v)} · ${t('fsp.c01.stagePrefix')}${stageOf01(d, pts[pr].v)}`;
        if (sb.textContent !== nextTxt) sb.textContent = nextTxt;
        sb.classList.add('pr');
      } else {
        if (sb.textContent !== sb.dataset.o) sb.textContent = sb.dataset.o;
        sb.classList.toggle('pr', sb.dataset.p === '1');
      }
    }

    const gridCfg = (tier) => (tier === 'FS' ? { rows: 4, cols: 48, lw: 40 } : (tier === 'C' || tier === 'S') ? { rows: 1, cols: 80, lw: 0 } : { rows: 1, cols: 96, lw: 0 });
    function catRanges(m) {
      let a = 0;
      return SEGS.filter((s) => m.comp[s.id] > 0).map((s) => {
        const r = { id: s.id, s, k0: a, k1: a + m.comp[s.id] };
        a = r.k1;
        return r;
      });
    }
    const catAt = (rs, k) => rs.find((r) => k >= r.k0 && k < r.k1) || rs[rs.length - 1];

    function writeOf(m, cat, k) {
      const N = st.norm;
      if (cat.id !== 'msg') return cat.id === 'skill' ? '读取后常驻' : '会话启动常驻';
      if (m.empty || !m.last) return '—';
      const last = m.last;
      if (last.cmp && k < m.comp.sum) {
        const cCall = N.calls.find((r) => r.comp);
        const turn = cCall && N.turns[cCall.pIdx];
        return `${turn ? turn.id : 'P1'} 压缩摘要`;
      }
      const q = N.calls.find((r) => r.i <= last.i && r.cmp === last.cmp && (r.ctx / 1000) - m.res >= k) || last;
      const turn = N.turns[q.pIdx];
      return `${turn ? turn.id : 'R' + q.n} 写入`;
    }

    function drawGrid(preRead) {
      const box = (preRead && preRead.box) || cardEl.querySelector('[data-grid]');
      if (!box || !st.m) return;
      const cv = box.querySelector('canvas');
      if (!cv) return;
      const shared = st.sharedCss;
      let W = 0, H = 0;
      if (shared && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW;
        H = cv._fspCssH;
      } else {
        const R = (preRead && preRead.rect) || box.getBoundingClientRect();
        W = R.width;
        H = R.height;
        if (W > 0 && H > 0) { cv._fspCssW = W; cv._fspCssH = H; }
      }
      if (!W || !H) return;
      const g = shared ? (k) => shared.get(k) : ((preRead && preRead.g) || snapshotVars01(box));
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      const nextW = Math.round(W * dpr);
      const nextH = Math.round(H * dpr);
      if (cv.width !== nextW || cv.height !== nextH) {
        cv.width = nextW;
        cv.height = nextH;
      }
      const x = cv.getContext('2d');
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, W, H);
      const cf = gridCfg(st.tier);
      const N = cf.rows * cf.cols;
      const unit = winK() / N;
      const used = st.m.ctx;
      const rs = catRanges(st.m);
      const X0 = cf.lw;
      const cw = (W - X0) / cf.cols;
      const gy = cf.rows > 1 ? 2 : 0;
      const ch = (H + gy) / cf.rows;
      const gap = cw > 5 ? 1.5 : 1;
      const wC = Math.max(0.8, cw - gap);
      const hC = Math.max(0.8, ch - gy);
      const br = st.brush ? [Math.min(st.brush.a, st.brush.b), Math.max(st.brush.a, st.brush.b)] : null;
      const rg = !br && st.rng ? st.rng : null;
      const hv = st.gh != null ? st.gh : -1;
      const thrI = clamp(Math.floor(thrK() / unit), 0, N - 1);
      const headI = used > 0 ? Math.min(N - 1, Math.ceil(used / unit) - 1) : -1;
      st.grid = { cf, N, unit, X0, cw, ch, W, H, headI, wC, hC };
      cv._brush = { kind: 'mem', cols: cf.cols, rows: cf.rows, unit, limitK: Math.max(1, Math.round(st.norm.budget / 1000)), nCells: cf.n, x0: X0, y0: 0, pw: Math.max(1, W - X0), ph: H };
      if (cv.style.cursor !== 'grab') cv.style.cursor = 'grab';

      for (let i = 0; i < N; i++) {
        const r = Math.floor(i / cf.cols);
        const q = i % cf.cols;
        const X = X0 + q * cw;
        const Y = r * ch;
        const k0 = i * unit;
        const k1 = k0 + unit;
        if (k0 < used && rs.length) {
          const cat = catAt(rs, k0);
          const dim = br ? (i < br[0] || i > br[1]) : (st.seg && st.seg !== cat.id) || (rg && (k1 <= rg[0] || k0 >= rg[1]));
          x.globalAlpha = dim ? 0.22 : 0.92;
          x.fillStyle = g(cat.s.c) || '#338CED';
          x.fillRect(X, Y, wC, hC);
        } else {
          x.globalAlpha = 1;
          x.fillStyle = g('--cell-e') || 'rgba(255,255,255,0.035)';
          x.fillRect(X, Y, wC, hC);
          if (cw >= 3 && i !== thrI) {
            x.strokeStyle = g('--cell-s') || 'rgba(255,255,255,0.075)';
            x.lineWidth = 0.6;
            x.strokeRect(X + 0.3, Y + 0.3, wC - 0.6, hC - 0.6);
          }
        }
        if (br && i >= br[0] && i <= br[1]) {
          x.globalAlpha = 0.9;
          x.strokeStyle = g('--t1') || '#ECECEF';
          x.lineWidth = 1;
          x.strokeRect(X + 0.5, Y + 0.5, wC - 1, hC - 1);
        }
      }
      {
        const r = Math.floor(thrI / cf.cols);
        const q = thrI % cf.cols;
        const X = X0 + q * cw;
        const Y = r * ch;
        x.globalAlpha = 0.2;
        x.fillStyle = g('--bad') || '#E5534B';
        x.fillRect(X, Y, wC, hC);
        x.globalAlpha = 0.95;
        x.strokeStyle = g('--bad') || '#E5534B';
        x.lineWidth = 1.2;
        x.strokeRect(X + 0.6, Y + 0.6, wC - 1.2, hC - 1.2);
      }
      if (hv >= 0) {
        const r = Math.floor(hv / cf.cols);
        const q = hv % cf.cols;
        x.globalAlpha = 1;
        x.strokeStyle = g('--t1') || '#ECECEF';
        x.lineWidth = 1.2;
        x.strokeRect(X0 + q * cw + 0.6, r * ch + 0.6, wC - 1.2, hC - 1.2);
      }
      if (cf.lw) {
        x.globalAlpha = 1;
        x.fillStyle = g('--t3') || '#6F7079';
        x.font = `9.5px ${g('--ff') || FF}`;
        x.textAlign = 'right';
        x.textBaseline = 'middle';
        for (let r = 0; r < cf.rows; r++) {
          x.fillText(Math.round(r * cf.cols * unit) + 'K', X0 - 7, r * ch + hC / 2 + 0.5);
        }
      }
      x.globalAlpha = 1;
      const hd = box.querySelector('.sgd-head');
      if (hd) {
        if (headI >= 0) {
          const r = Math.floor(headI / cf.cols);
          const q = headI % cf.cols;
          Object.assign(hd.style, {
            display: 'block',
            left: (X0 + q * cw - 1.5) + 'px',
            top: (r * ch - 1.5) + 'px',
            width: (wC + 3) + 'px',
            height: (hC + 3) + 'px'
          });
        } else {
          hd.style.display = 'none';
        }
      }
    }

    function gridIdx(box, e) {
      const G = st.grid;
      if (!G) return -1;
      const r = box.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      if (px < G.X0) return -1;
      const q = clamp(Math.floor((px - G.X0) / G.cw), 0, G.cf.cols - 1);
      const row = clamp(Math.floor(py / G.ch), 0, G.cf.rows - 1);
      return row * G.cf.cols + q;
    }

    function segAt(x01) {
      let acc = 0;
      const W = winK();
      for (const s of SEGS) {
        const v = st.m.comp[s.id] / W;
        if (v > 0 && x01 < acc + v) return s.id;
        acc += v;
      }
      return 'free';
    }

    function fillWbTip(id) {
      const m = st.m;
      const W = winK();
      if (!m || !tip) return;
      if (id === 'free') {
        tip.innerHTML = `<div class="tp-h" style="--c:var(--fsp-c-free)"><i></i>可用空间<span>剩余</span></div><div class="tp-v">${fK(W - m.ctx)}<small>${pctF(1 - m.ctx / W)}% 窗口</small></div>` +
          `<div class="tp-r">距自动压缩<b>${fK(Math.max(0, thrK() - m.ctx))}</b></div><div class="tp-r">压缩阈值<b>97%  ${Math.round(thrK())}K</b></div><div class="tp-d">触及阈值后，历史会被自动压缩为摘要并保留常驻部分.</div>`;
        return;
      }
      const s = SEG[id];
      const v = m.comp[id];
      const pv = prevCompK();
      const parts = id === 'msg'
        ? MSG_PARTS.filter(([k]) => m.comp[k] > 0.05).map(([k, n, cc]) => `<div class="tp-sp" style="--c:var(--fsp-${cc.slice(2)})"><i></i>${escHtml(n)}<b>${fK(m.comp[k])}  ${v ? pctF(m.comp[k] / v, 0) : 0}%</b></div>`).join('')
        : '';
      tip.innerHTML = `<div class="tp-h" style="--c:var(--fsp-${s.c.slice(2)})"><i></i>${escHtml(s.name)}<span>${escHtml(s.res ? t('fsp.c01.resident') : t('fsp.c01.dynamic'))}</span></div>` +
        `<div class="tp-v">${fK(v)}<small>${pctF(v / W)}% 窗口</small></div>` +
        `<div class="tp-r">占已用<b>${m.ctx ? pctF(v / m.ctx) : '0.0'}%</b></div><div class="tp-r">较上一轮<b>${pv ? dlK(v - pv[id]) : '—'}</b></div>` +
        (parts ? `<div class="tp-d" style="margin-top:5px;padding-top:5px">${parts}</div>` : '') +
        `<div class="tp-d">${escHtml(s.d)}${st.seg === id ? ' 再次点击取消锁定.' : ' 点击锁定筛选.'}</div>`;
    }

    function fillGridTip(idx) {
      const m = st.m;
      const G = st.grid;
      if (!m || !G || !tip) return;
      const rs = catRanges(m);
      const u = G.unit;
      const rk = (k) => Math.round(k) + 'K';
      const br = st.brush && st.brush.a !== st.brush.b ? [Math.min(st.brush.a, st.brush.b), Math.max(st.brush.a, st.brush.b)] : null;
      if (br) {
        const k0 = br[0] * u;
        const k1 = (br[1] + 1) * u;
        const used = Math.max(0, Math.min(k1, m.ctx) - k0);
        const ov = rs.map((r) => ({ r, v: Math.max(0, Math.min(k1, r.k1, m.ctx) - Math.max(k0, r.k0)) })).filter((o) => o.v > 0.05).sort((a, b) => b.v - a.v);
        tip.innerHTML = `<div class="tp-h" style="--c:var(--fsp-t2)"><i></i>刷选区间<span>${br[1] - br[0] + 1} 格</span></div><div class="tp-v">${rk(k0)}–${rk(k1)}<small>已占 ${fK(used)}</small></div>` +
          ov.slice(0, 4).map((o) => `<div class="tp-sp" style="--c:var(--fsp-${o.r.s.c.slice(2)})"><i></i>${escHtml(o.r.s.name)}<b>${fK(o.v)}</b></div>`).join('') +
          `<div class="tp-d">松开鼠标锁定该区间，点击「${escHtml(t('fsp.c01.clearLink'))}」解除.</div>`;
        return;
      }
      const k0 = idx * u;
      const k1 = k0 + u;
      const thr = k0 <= thrK() && k1 > thrK();
      if (k0 >= m.ctx || !rs.length) {
        tip.innerHTML = `<div class="tp-h" style="--c:var(${thr ? '--fsp-bad' : '--fsp-c-free'})"><i></i>${thr ? '自动压缩阈值格' : '空闲格'}<span>#${idx + 1} / ${G.N}</span></div><div class="tp-v">${rk(k0)}–${rk(k1)}</div>` +
          `<div class="tp-r">距当前前沿<b>${fK(Math.max(0, k0 - m.ctx))}</b></div><div class="tp-r">每格容量<b>${fK(u)}</b></div>` +
          `<div class="tp-d">${thr ? `97%  ${Math.round(thrK())}K 自动压缩触发位置.` : '尚未写入，按住拖拽可刷选一段格子.'}</div>`;
        return;
      }
      const cat = catAt(rs, k0);
      const s = cat.s;
      const head = k1 >= m.ctx;
      tip.innerHTML = `<div class="tp-h" style="--c:var(--fsp-${s.c.slice(2)})"><i></i>${escHtml(s.name)}<span>${head ? '当前前沿' : s.res ? t('fsp.c01.resident') : t('fsp.c01.dynamic')}</span></div>` +
        `<div class="tp-v">${rk(k0)}–${rk(k1)}<small>#${idx + 1} / ${G.N}</small></div>` +
        `<div class="tp-r">写入<b>${escHtml(writeOf(m, cat, k0))}</b></div><div class="tp-r">该类合计<b>${fK(m.comp[s.id])}  ${pctF(m.comp[s.id] / winK())}%</b></div>` +
        `<div class="tp-d">${rk(k0)}–${rk(k1)} · ${escHtml(s.name)} (${escHtml(writeOf(m, cat, k0))}).</div>`;
    }

    function redrawAllCanvases01() {
      const cells = Array.from(cardEl.querySelectorAll('.cell'));
      const sharedG = snapshotVars01(cardEl);
      const cellReads = cells.map((cell) => {
        const cv = cell.querySelector('canvas');
        return { cell, cv, rect: cv ? cv.getBoundingClientRect() : null };
      });
      const gridBox = cardEl.querySelector('[data-grid]');
      const gridRect = gridBox ? gridBox.getBoundingClientRect() : null;
      for (const item of cellReads) {
        drawCell(item.cell, { cv: item.cv, rect: item.rect, g: sharedG });
      }
      if (gridBox) drawGrid({ box: gridBox, rect: gridRect, g: sharedG });
    }

    function render() {
      const hostW = st.opts.hostManaged && Number(st.opts.width) > 0 ? Number(st.opts.width) : 0;
      const hostH = st.opts.hostManaged && Number(st.opts.height) > 0 ? Number(st.opts.height) : 0;
      const rect = (hostW && hostH) ? null : container.getBoundingClientRect();
      st.w = Math.round(hostW || (rect && rect.width) || container.clientWidth || st.opts.width || 1040);
      st.h = Math.round(hostH || (rect && rect.height) || container.clientHeight || st.opts.height || 480);
      const tier = st.folded ? 'XS' : (st.opts.forceTier || tierOf01(st.w, st.h));
      const changed = st.tier && st.tier !== tier;
      st.tier = tier;
      st.kpiCols = resolveKpiCols01(tier, st.w);
      st.m = computeStats(st.round);
      cardEl.className = `card fsp-proto-card-01 t-${tier}${st.seg ? ' fil' : ''}`;
      let nextHtml01 = '';
      if (tier === 'XS') {
        nextHtml01 = xsHTML(st.w, st.m);
      } else {
        let h = headHTML(tier, st.m) + wbHTML(tier, st.m);
        if (tier === 'L' || tier === 'XL' || tier === 'FS') h += lgHTML(tier, st.m);
        h += gridHTML(tier, st.m, st.w);
        if (tier === 'XL') h += chipsHTML(st.w, st.m);
        if (tier === 'FS') h += tablesHTML(st.m);
        nextHtml01 = h;
      }
      if (cardEl._fspLastHtml !== nextHtml01 || !cardEl.firstChild) {
        const sc01 = __AGFspScrollGuard.capture(cardEl, { includeRoot: false });
        cardEl._fspLastHtml = nextHtml01;
        cardEl.innerHTML = nextHtml01;
        __AGFspScrollGuard.restore(cardEl, sc01);
      }
      if (changed) { void cardEl.offsetWidth; cardEl.classList.add('swap'); }
      redrawAllCanvases01();
    }

    function resizeOnly01(wArg, hArg) {
      const nextW = Number.isFinite(Number(wArg)) && Number(wArg) > 0 ? Math.round(Number(wArg)) : Math.round(container.clientWidth || st.w || 1040);
      const nextH = Number.isFinite(Number(hArg)) && Number(hArg) > 0 ? Math.round(Number(hArg)) : Math.round(container.clientHeight || st.h || 480);
      st.opts.width = nextW;
      st.opts.height = nextH;
      const nextTier = st.folded ? 'XS' : (st.opts.forceTier || tierOf01(nextW, nextH));
      const nextCols = resolveKpiCols01(nextTier, nextW);
      if (st.m && st.tier === nextTier && st.kpiCols === nextCols && nextTier !== 'XS' && nextTier !== 'XL' && cardEl.firstChild) {
        st.w = nextW;
        st.h = nextH;
        redrawAllCanvases01();
        return;
      }
      render();
    }

    const onPointerMove = (e) => {
      if (st.brush) return;
      const th = detectTheme(container, st.opts.theme);
      const wb = e.target.closest && e.target.closest('[data-wb]');
      if (wb) {
        const r = wb.getBoundingClientRect();
        const id = segAt((e.clientX - r.left) / Math.max(1, r.width));
        if (st.hov !== id) {
          st.hov = id;
          wb.classList.toggle('hov', id !== 'free');
          wb.querySelectorAll('.sg').forEach((s) => s.classList.toggle('hv', s.dataset.sid === id));
          fillWbTip(id);
        }
        showSharedTip(tip, e.clientX, r, th, true);
      } else if (st.hov) {
        st.hov = null;
        hideSharedTip(tip);
        const wbEl = cardEl.querySelector('[data-wb]');
        if (wbEl) {
          wbEl.classList.remove('hov');
          wbEl.querySelectorAll('.hv').forEach((s) => s.classList.remove('hv'));
        }
      }

      const gb = e.target.closest && e.target.closest('[data-grid]');
      if (gb && !wb) {
        const idx = gridIdx(gb, e);
        if (idx >= 0) {
          if (st.gh !== idx) {
            st.gh = idx;
            fillGridTip(idx);
            drawGrid();
          }
          showSharedTip(tip, e.clientX, gb.getBoundingClientRect(), th, true);
        }
      } else if (st.gh != null) {
        st.gh = null;
        if (!wb) hideSharedTip(tip);
        drawGrid();
      }

      const cell = e.target.closest && e.target.closest('.cell');
      if (cell && st.m && !st.m.empty) {
        const d = MET[cell.dataset.k];
        const n = series01(d, st.m).length;
        const r = cell.getBoundingClientRect();
        const idx = clamp(Math.round(((e.clientX - r.left - 10) / Math.max(1, r.width - 20)) * (n - 1)), 0, Math.max(0, n - 1));
        if (!st.probe || st.probe.k !== cell.dataset.k || st.probe.idx !== idx) {
          const oldK = st.probe ? st.probe.k : null;
          st.probe = { k: cell.dataset.k, idx };
          if (oldK && oldK !== cell.dataset.k) {
            const oldEl = cardEl.querySelector(`.cell[data-k="${oldK}"]`);
            if (oldEl) drawCell(oldEl);
          }
          drawCell(cell);
        }
      } else if (st.probe) {
        const oldK = st.probe.k;
        st.probe = null;
        const oldEl = cardEl.querySelector(`.cell[data-k="${oldK}"]`);
        if (oldEl) drawCell(oldEl);
      }
    };

    const onPointerLeave = () => {
      if (st.probe) {
        const oldK = st.probe.k;
        st.probe = null;
        const oldEl = cardEl.querySelector(`.cell[data-k="${oldK}"]`);
        if (oldEl) drawCell(oldEl);
      }
      if (st.hov) { st.hov = null; hideSharedTip(tip); render(); }
      if (st.gh != null && !st.brush) { st.gh = null; hideSharedTip(tip); drawGrid(); }
    };

    const onPointerDown = (e) => {
      if (e.button !== 0) return;
      const gb = e.target.closest && e.target.closest('[data-grid]');
      if (!gb || !st.grid) return;
      const idx = gridIdx(gb, e);
      if (idx < 0) return;
      e.preventDefault();
      try { gb.setPointerCapture(e.pointerId); } catch (_) {  }
      st.brush = { a: idx, b: idx, el: gb, pid: e.pointerId };
    };

    const onWinPointerMove = (e) => {
      const B = st.brush;
      if (!B || e.pointerId !== B.pid) return;
      const idx = gridIdx(B.el, e);
      if (idx < 0 || idx === B.b) return;
      B.b = idx;
      st.gh = idx;
      fillGridTip(idx);
      drawGrid();
      showSharedTip(tip, e.clientX, B.el.getBoundingClientRect(), detectTheme(container, st.opts.theme), true);
    };

    const onWinPointerUp = (e) => {
      const B = st.brush;
      if (!B || e.pointerId !== B.pid) return;
      try { B.el.releasePointerCapture(B.pid); } catch (_) {  }
      st.brush = null;
      if (e.type === 'pointercancel' || !st.grid) { st.gh = null; hideSharedTip(tip); render(); return; }
      const u = st.grid.unit;
      const a = Math.min(B.a, B.b);
      const b = Math.max(B.a, B.b);
      if (a === b) {
        const k0 = a * u;
        const rs = catRanges(st.m);
        if (k0 < st.m.ctx && rs.length) {
          const id = catAt(rs, k0).id;
          st.seg = st.seg === id ? null : id;
          st.rng = null;
        }
      } else {
        st.rng = [a * u, (b + 1) * u];
        st.seg = null;
      }
      st.gh = null;
      hideSharedTip(tip);
      render();
      if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ seg: st.seg, rng: st.rng, round: st.round, cell: st.cell });
    };

    const onClick = (e) => {
      const target = e.target;
      if (target.closest && target.closest('[data-grid]')) return;
      const a = target.closest && target.closest('[data-a]');
      if (a) {
        const k = a.dataset.a;
        if (k === 'clear') { st.seg = st.cell = st.round = st.rng = null; render(); }
        else if (k === 'fold') { if (typeof st.opts.onFold === 'function') st.opts.onFold(true); else { st.folded = true; render(); } }
        else if (k === 'unfold') { if (typeof st.opts.onFold === 'function') st.opts.onFold(false); else { st.folded = false; render(); } }
        else if (k === 'fs' && typeof st.opts.onFullscreen === 'function') st.opts.onFullscreen();
        return;
      }
      const th = target.closest && target.closest('th[data-sort]');
      if (th) {
        const [side, k] = th.dataset.sort.split(':');
        const so = side === 'L' ? st.sortL : st.sortR;
        if (so.k === k) so.d *= -1;
        else { so.k = k; so.d = (k === 'p' || k === 'name') ? 1 : -1; }
        render();
        return;
      }
      const rd = target.closest && target.closest('[data-round]');
      if (rd) {
        const pi = Number(rd.dataset.round);
        st.round = st.round === pi ? null : pi;
        st.probe = null;
        render();
        if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ seg: st.seg, rng: st.rng, round: st.round, cell: st.cell });
        return;
      }
      const sg = target.closest && target.closest('[data-seg]');
      if (sg) {
        st.seg = st.seg === sg.dataset.seg ? null : sg.dataset.seg;
        render();
        if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ seg: st.seg, rng: st.rng, round: st.round, cell: st.cell });
        return;
      }
      const wb = target.closest && target.closest('[data-wb]');
      if (wb) {
        const id = st.hov || 'free';
        if (id !== 'free') {
          st.seg = st.seg === id ? null : id;
          render();
          if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ seg: st.seg, rng: st.rng, round: st.round, cell: st.cell });
        }
        return;
      }
      const cell = target.closest && target.closest('.cell');
      if (cell) {
        st.cell = st.cell === cell.dataset.k ? null : cell.dataset.k;
        render();
        if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ seg: st.seg, rng: st.rng, round: st.round, cell: st.cell });
      }
    };

    const syncHostFloatTip = (show, text, clientX, rect) => {
      const root = container.getRootNode && container.getRootNode();
      const ftip = root && root.getElementById ? root.getElementById('fsp-ftip') : null;
      if (!ftip) return;
      if (!show) { ftip.classList.remove('fsp-on'); return; }
      ftip.textContent = text || '';
      ftip.classList.add('fsp-on');
      const rRoot = root.getElementById('fsp-root');
      if (rRoot && rect) {
        const rr = rRoot.getBoundingClientRect();
        const bounds = __AGFspResolveTipBounds(ftip, container, 8);
        const rootW = Math.max(120, rRoot.clientWidth || rr.width || 600);
        const rootH = Math.max(80, rRoot.scrollHeight || rRoot.clientHeight || rr.height || 600);
        ftip.style.maxWidth = `${Math.max(120, Math.floor(bounds.availW))}px`;
        const tipW = Math.max(60, ftip.offsetWidth || 180);
        const tipH = Math.max(24, ftip.offsetHeight || 34);
        const minX = Math.max(6, Math.round(bounds.minX - rr.left));
        const maxX = Math.max(minX, Math.round(Math.min(rootW - 6, bounds.maxX - rr.left) - tipW));
        const minY = Math.max(6, Math.round(bounds.minY - rr.top));
        const maxY = Math.max(minY, Math.round(Math.min(rootH - 6, bounds.maxY - rr.top) - tipH));
        const lx = clamp(clientX - rr.left - tipW * 0.45, minX, maxX);
        let ty = rect.bottom - rr.top + 6;
        if (ty > maxY && rect.top - rr.top - tipH - 6 >= minY) ty = rect.top - rr.top - tipH - 6;
        ty = clamp(ty, minY, maxY);
        ftip.style.left = `${Math.round(lx)}px`;
        ftip.style.top = `${Math.round(ty)}px`;
      }
    };

    const onGridMouseMove = (e) => {
      const gb = e.target.closest && e.target.closest('[data-grid]');
      if (!gb || !st.grid || !st.m) return;
      const cv = gb.querySelector('canvas[data-fsp-v="ctxmap"]');
      const rawIdx = gridIdx(gb, e);
      const idx = rawIdx >= 0 ? rawIdx : 0;
      const u = st.grid.unit;
      const k0 = idx * u;
      const rs = catRanges(st.m);
      const cat = k0 < st.m.ctx && rs.length ? catAt(rs, k0) : (rs[0] || null);
      if (cv) {
        cv._hit = cat ? `cat:${cat.id}` : null;
        cv.style.cursor = cat ? 'pointer' : 'grab';
      }
      const label = cat ? `${cat.s.name} · ${Math.round(k0)}K–${Math.round(k0 + u)}K` : `${Math.round(k0)}K–${Math.round(k0 + u)}K`;
      syncHostFloatTip(true, label, e.clientX, gb.getBoundingClientRect());
    };
    const onGridMouseLeave = () => { syncHostFloatTip(false); };

    const onKeyDown = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') {
        if (st.seg || st.cell || st.round != null || st.rng) {
          e.preventDefault();
          e.stopPropagation();
          st.seg = st.cell = st.round = st.rng = null;
          render();
          if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ seg: null, rng: null, round: null, cell: null });
        }
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const target = e.target;
      const tag = String(target && target.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
      const item = target && target.closest && target.closest('.cell[data-k], tr[data-seg], tr[data-round], [data-wb]');
      if (item && String(item.tagName || '').toUpperCase() !== 'BUTTON') {
        e.preventDefault();
        e.stopPropagation();
        item.click();
      }
    };

    cardEl.addEventListener('pointermove', onPointerMove);
    cardEl.addEventListener('mousemove', onGridMouseMove);
    cardEl.addEventListener('mouseleave', onGridMouseLeave);
    cardEl.addEventListener('pointerleave', onPointerLeave);
    cardEl.addEventListener('pointerdown', onPointerDown);
    cardEl.addEventListener('click', onClick);
    cardEl.addEventListener('keydown', onKeyDown);
    if (typeof window !== 'undefined') {
      window?.addEventListener?.('pointermove', onWinPointerMove);
      window?.addEventListener?.('pointerup', onWinPointerUp);
      window?.addEventListener?.('pointercancel', onWinPointerUp);
    }

    let ro = null;
    if (!opts.disableResizeObserver && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => render());
      ro.observe(container);
    }
    render();

    return {
      update(nextLiveData, nextOpts) {
        if (nextOpts) Object.assign(st.opts, nextOpts);
        if (nextLiveData !== undefined) st.norm = normalizeLiveData(nextLiveData, t);
        render();
      },
      setTheme(th) {
        const isL = th === 'light';
        cardEl.classList.toggle('th-light', isL);
        cardEl.classList.toggle('th-dark', !isL);
        render();
      },
      redrawTheme(th, sharedCss) {
        const isL = th === 'light';
        if (cardEl.classList.contains('th-light') !== isL) cardEl.classList.toggle('th-light', isL);
        if (cardEl.classList.contains('th-dark') !== !isL) cardEl.classList.toggle('th-dark', !isL);
        st.sharedCss = sharedCss || null;
        try {
          cardEl.querySelectorAll('.cell').forEach((cell) => drawCell(cell));
          drawGrid();
        } finally {
          st.sharedCss = null;
        }
      },
      resize: resizeOnly01,
      tickLive(pulse) {
        const p = Number.isFinite(pulse) ? pulse : 0.5;
        const cvGrid = cardEl.querySelector('canvas[data-fsp-v="ctxmap"]');
        if (cvGrid && st.grid && st.grid.headI >= 0) {
          const x = cvGrid.getContext('2d');
          if (x) {
            const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
            const G = st.grid;
            const r = Math.floor(G.headI / G.cf.cols);
            const q = G.headI % G.cf.cols;
            x.save();
            x.setTransform(dpr, 0, 0, dpr, 0, 0);
            x.fillStyle = `rgba(236,236,239,${(0.18 + 0.45 * p).toFixed(2)})`;
            x.fillRect(G.X0 + q * G.cw + 0.5, r * G.ch + 0.5, Math.max(1, G.wC - 1), Math.max(1, G.hC - 1));
            x.restore();
          }
        }
        const cvKp0 = cardEl.querySelector('canvas[data-fsp-v="kp0"]');
        if (cvKp0 && cvKp0._kpLastPt) {
          const x = cvKp0.getContext('2d');
          const lp = cvKp0._kpLastPt;
          if (x) {
            const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
            x.save();
            x.setTransform(dpr, 0, 0, dpr, 0, 0);
            x.clearRect(Math.max(0, lp.x - 5), Math.max(0, lp.y - 5), 10, 10);
            x.fillStyle = hexRgba(lp.col, 0.18 + 0.38 * p);
            x.beginPath();
            x.arc(lp.x, lp.y, 2.2 + 1.8 * p, 0, Math.PI * 2);
            x.fill();
            x.fillStyle = lp.col;
            x.beginPath();
            x.arc(lp.x, lp.y, 2.1, 0, Math.PI * 2);
            x.fill();
            x.restore();
          }
        }
      },
      getState() { return { tier: st.tier, seg: st.seg, cell: st.cell, round: st.round, rng: st.rng, w: st.w, h: st.h }; },
      destroy() {
        if (ro) ro.disconnect();
        cardEl.removeEventListener('pointermove', onPointerMove);
        cardEl.removeEventListener('mousemove', onGridMouseMove);
        cardEl.removeEventListener('mouseleave', onGridMouseLeave);
        cardEl.removeEventListener('pointerleave', onPointerLeave);
        cardEl.removeEventListener('pointerdown', onPointerDown);
        cardEl.removeEventListener('click', onClick);
        cardEl.removeEventListener('keydown', onKeyDown);
        if (typeof window !== 'undefined') {
          window?.removeEventListener?.('pointermove', onWinPointerMove);
          window?.removeEventListener?.('pointerup', onWinPointerUp);
          window?.removeEventListener?.('pointercancel', onWinPointerUp);
        }
        hideSharedTip(tip);
      }
    };
  }

  const IC02 = {
    fold: '<svg viewBox="0 0 16 16"><path d="M5.5 2.5 8 5l2.5-2.5M5.5 13.5 8 11l2.5 2.5M3 8h10"/></svg>',
    unfold: '<svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg>',
    fs: '<svg viewBox="0 0 16 16"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/></svg>',
    fsx: '<svg viewBox="0 0 16 16"><path d="M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5"/></svg>'
  };
  const PULSE_H02 = { L: 58, M: 56, XL: 74, FS: 124 };

  function tierOf02(w, h) {
    if (h < 64) return 'XS';
    if (w >= 1000 && h >= 440) return 'FS';
    if (w >= 880 && h >= 300) return 'XL';
    if (w >= 560) return 'M';
    if (h >= 340) return 'L';
    if (w < 372) return 'C';
    return 'S';
  }
  function lvOf02(w, tier) {
    return ((tier === 'FS' && w >= 900) || w >= 940) ? 4 : (w >= 700 ? 3 : (w >= 550 ? 2 : (w >= 420 ? 1 : 0)));
  }

  function layoutCompactionBandLabels({ items, minX, maxX, minGap, measureWidth, summaryText, compactSummaryText }) {
    const runPass = (limitRight) => {
      const placed = [];
      let omitted = 0;
      const fits = (x1, x2) => x1 >= minX && x2 <= limitRight
        && !placed.some((p) => !(x2 + minGap <= p.x1 || x1 >= p.x2 + minGap));
      for (const item of items) {
        let drew = false;
        for (const lbl of item.candidates) {
          const tw = Math.ceil(measureWidth(lbl));
          let lx1 = Math.round(item.anchorX + 4);
          let lx2 = lx1 + tw;
          let align = 'left';
          let drawX = lx1;
          if (lx2 > limitRight) {
            lx2 = Math.round(item.anchorX - 4);
            lx1 = lx2 - tw;
            align = 'right';
            drawX = lx2;
          }
          if (fits(lx1, lx2)) {
            placed.push({ x1: lx1, x2: lx2, align, drawX, text: lbl, isSummary: false });
            drew = true;
            break;
          }
        }
        if (!drew) omitted += item.count || 1;
      }
      return { placed, omitted };
    };
    const fullPass = runPass(maxX);
    if (fullPass.omitted <= 0 || (!summaryText && !compactSummaryText)) return fullPass.placed;

    let chosenSummary = summaryText || compactSummaryText;
    let badgeW = Math.ceil(measureWidth(chosenSummary));
    if (maxX - badgeW < minX && compactSummaryText && compactSummaryText !== chosenSummary) {
      chosenSummary = compactSummaryText;
      badgeW = Math.ceil(measureWidth(chosenSummary));
    }
    const bx2 = maxX;
    const bx1 = bx2 - badgeW;
    if (bx1 < minX) return fullPass.placed;
    const reservedLimit = bx1 - minGap;
    const reservedPass = reservedLimit >= minX ? runPass(reservedLimit) : { placed: [], omitted: items.length };
    reservedPass.placed.push({ x1: bx1, x2: bx2, align: 'right', drawX: bx2, text: chosenSummary, isSummary: true });
    return reservedPass.placed;
  }

  function mountCard02(container, liveData, opts = {}) {
    if (!container) return null;
    if (!container.id) container.id = 'fsp-card-request-cost';
    container.classList.add('fsp-proto-host');

    const t = createTranslator(opts.tx, opts.lang);
    const FILTERS = [
      { k: 'all',   l: t('fsp.c02.fAll'),   f: () => true },
      { k: 'anom',  l: t('fsp.c02.fAnom'),  c: '--lv4', f: (r) => r.fail || r.retry || r.brk },
      { k: 'slow',  l: t('fsp.c02.fSlow'),  c: '--lv3', f: (r) => r.ttft != null && r.ttft > 6, d: 'TTFT > 6s' },
      { k: 'low',   l: t('fsp.c02.fLow'),   c: '--lv3', f: (r) => r.hit != null && r.hit < 85, d: '缓存命中 < 85%' },
      { k: 'brk',   l: t('fsp.c02.fBrk'),   c: '--lv3', f: (r) => r.brk },
      { k: 'retry', l: t('fsp.c02.fRetry'), c: '--lv3', f: (r) => r.retry },
      { k: 'fail',  l: t('fsp.c02.fFail'),  c: '--lv4', f: (r) => r.fail }
    ];
    const FL = Object.fromEntries(FILTERS.map((f) => [f.k, f]));

    const st = {
      norm: normalizeLiveData(liveData, t),
      opts: Object.assign({}, opts),
      filter: opts.initialFilter || 'all',
      range: opts.initialRange || null,
      sel: opts.initialSel != null ? opts.initialSel : null,
      sort: { k: 'n', d: -1 },
      hov: -1,
      brush: null,
      tier: null,
      pg: null,
      w: 0,
      h: 0,
      folded: false,
      scrollTo: null
    };

    let cardEl = container.querySelector(':scope > .card.fsp-proto-card-02');
    if (!cardEl) {
      const rzEls = Array.from(container.querySelectorAll(':scope > .fsp-rz'));
      container.innerHTML = '';
      cardEl = document.createElement('div');
      cardEl.className = 'card fsp-proto-card-02';
      container.appendChild(cardEl);
      rzEls.forEach((r) => container.appendChild(r));
    }
    const tip = ensureTipEl(container);

    const pool = () => {
      const all = st.norm.calls;
      const hm = st.opts && st.opts.hostMatchedReqNums;
      if (hm && typeof hm.has === 'function') return all.filter((r) => hm.has(r.n));
      return all;
    };
    const subsetOn = () => st.filter !== 'all' || !!st.range;
    const subset = () => {
      const fn = (FL[st.filter] || FL.all).f;
      const rg = st.range;
      return pool().filter((r) => fn(r) && (!rg || (r.n >= rg.a && r.n <= rg.b)));
    };
    const dotCls = () => {
      const s = st.norm.status;
      return s === 'live' ? 'live' : s === 'warn' ? 'warn' : s === 'idle' ? 'idle' : '';
    };
    const hitCls = (h) => (h == null ? 'mu' : h < 70 ? 'bad' : h < 85 ? 'wa' : 'ok');
    const stageName = (s) => ['', '阶段 1 基线', '阶段 2 活跃', '阶段 3 预警', '阶段 4 临界'][s] || '';
    const flagsOf = (r) => {
      const a = [];
      if (r.live) a.push(['生成中', '--lv1']);
      if (r.fail) a.push([t('fsp.c02.fFail'), '--lv4']);
      if (r.retry) a.push([t('fsp.c02.fRetry'), '--lv3']);
      if (r.comp) a.push(['压缩', '--t2']);
      if (r.brk) a.push([t('fsp.c02.fBrk'), '--lv3']);
      return a;
    };
    const tagHTML = (a) => a.map(([l, c]) => `<span class="tg" style="--c:var(${c})">${escHtml(l)}</span>`).join('');
    const tipTagHTML = (a) => a.map(([l, c]) => `<span class="tg" style="--c:var(--fsp-${c.slice(2)})">${escHtml(l)}</span>`).join('');
    const segs = (r) => [r.ttft || 0, Math.max(0, r.outD || 0), Math.max(0, r.tool || 0)];
    const barHTML = (r, base, tipMode) => {
      const [a, b, c] = segs(r);
      const tot = Math.max(0.1, a + b + c);
      const k = base || tot;
      const pfx = tipMode ? '--fsp-' : '--';
      return `<i style="width:${((a / k) * 100).toFixed(1)}%;background:var(${pfx}d-ttft)"></i><i style="width:${((b / k) * 100).toFixed(1)}%;background:var(${pfx}d-out)"></i><i style="width:${((c / k) * 100).toFixed(1)}%;background:var(${pfx}d-tool)"></i>`;
    };

    function annotateStages() {
      const P = pool();
      const ds = P.filter((r) => !r.live && r.dur > 0).map((r) => r.dur);
      const os = P.filter((r) => !r.live).map((r) => r.out);
      const d75 = quantArr(ds, 0.75) || 0;
      const o75 = quantArr(os, 0.75) || 0;
      P.forEach((r) => {
        if (r.live) r.stage = 1;
        else if (r.fail || r.comp || (r.brk && r.hit != null && r.hit < 60)) r.stage = 4;
        else if (r.brk || r.retry || (r.ttft != null && r.ttft > 6) || (r.hit != null && r.hit < 85)) r.stage = 3;
        else if (r.dur > d75 || r.out > o75) r.stage = 2;
        else r.stage = 1;
      });
    }

    function aggStats(list) {
      const fresh = sum(list.map((r) => r.fresh));
      const cache = sum(list.map((r) => r.cache));
      const wr = sum(list.map((r) => r.wr));
      const totalInput = fresh + cache + wr;
      const tt = list.filter((r) => r.ttft != null).map((r) => r.ttft);
      return {
        n: list.length,
        fresh,
        cache,
        wr,
        tot: totalInput + sum(list.map((r) => r.out + r.think)),
        hit: totalInput > 0 ? (cache / totalInput) * 100 : null,
        p50: quantArr(tt, 0.5),
        p95: quantArr(tt, 0.95),
        cost: sum(list.map((r) => r.cost)),
        saved: sum(list.map((r) => r.saved))
      };
    }

    const DASH = '<span class="mu">—</span>';
    const COLS = [
      { k: 'n', l: t('fsp.c02.colReq'), lv: 0, al: 'l', cls: 'c-n', v: (r) => r.n,
        h: (r) => `<span class="sk" style="--c:var(--lv${r.stage || 1})"></span><span class="${r.live ? 'lvv' : ''}">R${r.n}</span>${r.live ? '<i class="ld"></i>' : ''}` },
      { k: 'step', l: t('fsp.c02.colStep'), lv: 2, v: (r) => r.step, h: (r) => `S${r.step}` },
      { k: 'time', l: t('fsp.c02.colTime'), lv: 4, v: (r) => r.ts, h: (r) => `<span class="mu">${clockUTC(r.ts)}</span>` },
      { k: 'agent', l: t('fsp.c02.colAgent'), lv: 4, al: 'l', v: (r) => (r.sub ? 1 : 0),
        h: (r) => (r.sub ? escHtml(r.agent) : `<span class="mu">${escHtml(t('fsp.c02.mainShort'))}</span>`) },
      { k: 'ctx', l: t('fsp.c02.colCtx'), lv: 4, v: (r) => r.inp, h: (r) => tk(r.inp) },
      { k: 'fresh', l: t('fsp.c02.colFresh'), lv: 1, v: (r) => r.fresh, h: (r) => tk(r.fresh) },
      { k: 'cache', l: t('fsp.c02.colCache'), lv: 2, v: (r) => r.cache, h: (r) => tk(r.cache) },
      { k: 'hit', l: t('fsp.c02.colHit'), lv: 0, v: (r) => (r.hit == null ? -1 : r.hit),
        h: (r) => (r.hit == null ? DASH : `<span class="${hitCls(r.hit)}">${r.hit.toFixed(1)}%</span>`) },
      { k: 'out', l: t('fsp.c02.colOut'), lv: 0, v: (r) => r.out,
        h: (r) => (r.fail ? DASH : `<span class="${r.live ? 'lvv' : ''}">${Math.round(r.out).toLocaleString('en')}</span>`) },
      { k: 'think', l: t('fsp.c02.colThink'), lv: 2, v: (r) => r.think,
        h: (r) => (r.fail ? DASH : Math.round(r.think).toLocaleString('en')) },
      { k: 'ttft', l: t('fsp.c02.colTtft'), lv: 0, v: (r) => (r.ttft == null ? -1 : r.ttft),
        h: (r) => (r.ttft == null ? `<span class="mu">${r.live ? '…' : '—'}</span>` : r.ttft > 6 ? `<span class="wa">${sec(r.ttft)}</span>` : sec(r.ttft)) },
      { k: 'tool', l: t('fsp.c02.colTool'), lv: 4, v: (r) => r.tool, h: (r) => (r.tool > 0.05 ? sec(r.tool) : DASH) },
      { k: 'dur', l: t('fsp.c02.colDur'), l4: t('fsp.c02.colDurFull'), lv: 1, v: (r) => r.dur,
        h: (r) => `<span class="${r.live ? 'lvv' : ''}">${sec(r.dur)}</span>` },
      { k: 'tps', l: t('fsp.c02.colTps'), lv: 1, v: (r) => (r.tps == null ? -1 : r.tps),
        h: (r) => (r.tps == null ? DASH : String(Math.round(r.tps))) },
      { k: 'cost', l: t('fsp.c02.colCost'), lv: 0, cls: 'c-cost', v: (r) => r.cost, h: (r) => r.cost.toFixed(3) },
      { k: 'dist', l: t('fsp.c02.colDist'), lv: 3, al: 'l', cls: 'dist', v: (r) => r.dur,
        h: (r, mx) => (r.dur > 0 ? `<div class="dbt"><div class="db" style="width:${Math.max(6, Math.min(100, (r.dur / mx) * 100)).toFixed(1)}%">${barHTML(r, null, false)}</div></div>` : DASH) },
      { k: 'flag', l: t('fsp.c02.colFlag'), lv: 1, al: 'l', v: (r) => flagsOf(r).length + (r.fail ? 5 : 0),
        h: (r, mx, lv) => {
          const a = flagsOf(r).filter((x) => x[0] !== '生成中');
          if (!a.length) return DASH;
          const wrapTag = (item) => {
            const isBrk = item[0] === t('fsp.c02.fBrk');
            const extraAttr = isBrk ? ` data-fsp-f="flag:cache_break" title="${escHtml(r.cacheBreakTitle || '')}"` : '';
            return `<span class="tg fsp-fl" style="--c:var(${item[1]})"${extraAttr}>${escHtml(item[0])}</span>`;
          };
          if (lv === 0) return wrapTag([a[0][0].slice(0, 1) + (a.length > 1 ? '+' : ''), a[0][1]]);
          const m = lv >= 3 ? 2 : 1;
          return a.slice(0, m).map(wrapTag).join('') + (a.length > m ? `<span class="mu"> +${a.length - m}</span>` : '');
        } }
    ];

    function headHTML(w, tier) {
      const P = pool();
      const on = subsetOn();
      let ids = w < 372 ? ['anom', 'fail'] : w < 440 ? ['anom', 'low', 'fail'] : w < 620 ? ['anom', 'slow', 'low', 'brk', 'fail'] : FILTERS.map((f) => f.k);
      if (on) {
        if (w < 440) ids = st.filter !== 'all' ? [st.filter] : [];
        else if (w < 620) {
          ids = ['anom', 'low', 'fail'];
          if (st.filter !== 'all' && !ids.includes(st.filter)) ids = ['anom', 'low', st.filter];
        } else ids = ids.filter((k) => k !== 'all');
      }
      const chips = ids.map((k) => {
        const f = FL[k];
        const n = P.filter(f.f).length;
        return `<button type="button" class="chip${n ? '' : ' z'}" data-f="${k}" aria-pressed="${st.filter === k}" title="${escHtml(f.d || f.l)}">${f.c && n ? `<i style="--c:var(${f.c})"></i>` : ''}${escHtml(f.l)} <b>${n}</b></button>`;
      }).join('');
      const lk = on ? `<button type="button" class="lk" data-a="clr" aria-label="${escHtml(t('fsp.c02.clearBtn'))}">${escHtml(t('fsp.c02.filtered', { a: subset().length, b: P.length }))}${w >= 520 ? `<span>${escHtml(t('fsp.c02.clearShort'))}</span>` : ''}<em>×</em></button>` : '';
      return `<div class="hd fsp-h" data-fsp-drag="request-cost"><span class="st fsp-t"><i class="dot ${dotCls()}"></i>${escHtml(t('fsp.c02.title'))}</span>${tier === 'C' && on ? '' : `<span class="tier">${tier}</span>`}<span class="sp-f"></span>` +
        `<div class="chips" role="group">${chips}${lk}</div>` +
        `<button type="button" class="ib" data-a="fold" aria-label="${escHtml(t('fsp.c01.foldAria'))}">${IC02.fold}</button>` +
        `<button type="button" class="ib" data-a="fs" aria-label="${escHtml(tier === 'FS' ? t('fsp.c01.fsExitAria') : t('fsp.c01.fsEnterAria'))}">${tier === 'FS' ? IC02.fsx : IC02.fs}</button></div>`;
    }

    function dxHTML(r, w) {
      const asc = subset();
      const i = asc.findIndex((x) => x.n === r.n);
      const prev = i > 0 ? asc[i - 1] : null;
      const next = i >= 0 && i < asc.length - 1 ? asc[i + 1] : null;
      const [a, b, c] = segs(r);
      const tot = Math.max(0.1, a + b + c);
      const cp = w < 560;
      const totalInput = r.fresh + r.cache + r.wr;
      const inp = Math.max(1, totalInput);
      const fl = flagsOf(r);
      if (r.ttft != null && r.ttft > 6) fl.push([t('fsp.c02.fSlow'), '--lv3']);
      if (r.hit != null && r.hit < 85 && !r.brk) fl.push([t('fsp.c02.fLow'), '--lv3']);
      return `<div class="dx-in${cp ? ' cp' : ''}">` +
        `<div class="dx-h"><b><span class="sk" style="--c:var(--lv${r.stage || 1})"></span>R${r.n}</b><span>S${r.step} · P${r.p}</span><span class="md">${escHtml(r.model)}${cp ? '' : ` · ${escHtml(r.agent)} · ${clockUTC(r.ts)}`}</span>${tagHTML(fl.slice(0, cp ? 1 : 3))}<span class="sp-f"></span>` +
        `<span class="dx-nav"><button type="button" data-a="prev" ${prev ? '' : 'disabled'}>‹${cp ? '' : ' 上一次'}</button><button type="button" data-a="next" ${next ? '' : 'disabled'}>${cp ? '' : '下一次 '}›</button><button type="button" data-a="close">×</button></span></div>` +
        `<div class="dx-g">` +
        `<div class="dx-b"><div class="dx-l">Token 对照<b>输入 ${tk(totalInput)}</b></div><div class="dx-k">` +
        `<div><span><i style="--c:var(--t2)"></i>${escHtml(t('fsp.c02.colFresh'))}</span><b>${tk(r.fresh)}</b></div><div><span><i style="--c:var(--lv2)"></i>${escHtml(t('fsp.c02.colCache'))}</span><b>${tk(r.cache)}</b></div>` +
        `<div><span><i style="--c:var(--d-out)"></i>${escHtml(t('fsp.c02.colOut'))}</span><b>${r.fail ? '—' : tk(r.out)}</b></div><div><span><i style="--c:var(--d-ttft)"></i>${escHtml(t('fsp.c02.colThink'))}</span><b>${r.fail ? '—' : tk(r.think)}</b></div></div>` +
        `<div class="dx-bar"><i style="width:${((r.cache / inp) * 100).toFixed(1)}%;background:var(--lv2)"></i><i style="width:${((r.wr / inp) * 100).toFixed(1)}%;background:var(--lv3)"></i><i style="width:${((r.fresh / inp) * 100).toFixed(1)}%;background:var(--t2)"></i></div></div>` +
        `<div class="dx-b"><div class="dx-l">耗时拆解<b>总 ${sec(r.dur)}</b></div><div class="dx-bar">${barHTML(r, tot, false)}</div>` +
        `<div class="dx-s"><span><i style="--c:var(--d-ttft)"></i>${escHtml(t('fsp.c02.colTtft'))} <b>${r.ttft == null ? '—' : sec(a)}</b></span><span><i style="--c:var(--d-out)"></i>流式 <b>${sec(b)}</b></span><span><i style="--c:var(--d-tool)"></i>${escHtml(t('fsp.c02.colTool'))} <b>${c > 0.05 ? sec(c) : '—'}</b></span></div></div>` +
        `<div class="dx-b"><div class="dx-l">费用与省费<b class="${hitCls(r.hit)}">${escHtml(t('fsp.c02.colHit'))} ${r.hit == null ? '—' : r.hit.toFixed(1) + '%'}</b></div>` +
        `<div class="dx-v"><b>${usd(r.cost, 3)}</b><span>缓存省 <em>${usd(r.saved, 3)}</em></span></div>` +
        `<div class="dx-s"><span>${escHtml(t('fsp.c02.colCtx'))} <b>${tk(r.inp)}</b></span><span>缓存写 <b>${tk(r.wr)}</b></span><span>速度 <b>${r.tps == null ? '—' : Math.round(r.tps) + ' t/s'}</b></span></div></div>` +
        `</div></div>`;
    }

    function tableHTML(w, tier) {
      const lv = lvOf02(w, tier);
      const P = pool();
      if (!P.length) {
        return `<div class="emp"><b>${escHtml(t('fsp.c02.emptyTitle'))}</b><p>${escHtml(t('fsp.c02.emptyDesc'))}</p>` +
          `<ol><li><i>1</i>发送提示词</li><li><i>2</i>观察首字与命中</li><li><i>3</i>点击行查看解剖详情</li></ol></div>`;
      }
      const flagMin = w < 355 ? 99 : 0;
      const cols = COLS.filter((k) => (k.k === 'flag' ? flagMin : k.lv) <= lv);
      const L = subset();
      const col = COLS.find((x) => x.k === st.sort.k) || COLS[0];
      const d = st.sort.d;
      const sorted = [...L].sort((x, y) => {
        const a = col.v(x);
        const b = col.v(y);
        return (a < b ? -1 : a > b ? 1 : 0) * d || (y.n - x.n);
      });
      const lim = tier === 'FS' ? 240 : tier === 'XL' ? 160 : 90;
      const shown = sorted.slice(0, lim);
      const mx = Math.max(0.5, ...L.map((r) => r.dur));
      const th = cols.map((k) => {
        const on = st.sort.k === k.k;
        return `<th class="${k.al || ''}" data-k="${k.k}" data-fsp-sort="req:${k.k}"${on ? ` aria-sort="${d < 0 ? 'descending' : 'ascending'}"` : ''}><button type="button">${escHtml(lv >= 4 && k.l4 ? k.l4 : k.l)}${on ? `<u>${d < 0 ? '↓' : '↑'}</u>` : ''}</button></th>`;
      }).join('');
      let body = shown.map((r) => {
        const sel = st.sel === r.n;
        const row = `<tr class="r${sel ? ' sel' : ''}${r.live ? ' live' : ''}" data-n="${r.n}" data-fsp-f="req:${r.n}" tabindex="0" aria-expanded="${sel}" aria-selected="${sel ? 'true' : 'false'}">${cols.map((k) => `<td class="${k.al || ''} ${k.cls || ''}">${k.h(r, mx, lv)}</td>`).join('')}</tr>`;
        return sel ? row + `<tr class="dx"><td colspan="${cols.length}">${dxHTML(r, w)}</td></tr>` : row;
      }).join('');
      if (!shown.length) body = `<tr class="none"><td colspan="${cols.length}">${escHtml(t('fsp.c02.noMatch'))}<button type="button" data-a="clr">${escHtml(t('fsp.c02.clearBtn'))}</button></td></tr>`;
      else if (sorted.length > lim) body += `<tr class="more"><td colspan="${cols.length}">仅显示 ${lim} 条 · 共 ${sorted.length} 条，可用筛选或框选聚焦</td></tr>`;
      return `<div class="tb"><table class="fsp-req tlv${lv}"><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>`;
    }

    function footHTML(w) {
      const P = pool();
      if (!P.length) return `<div class="sumfoot"><span>${escHtml(t('fsp.c02.footList'))} <b>0</b></span><span class="sf-r">${escHtml(t('fsp.c02.footCost'))}<b>—</b></span></div>`;
      const on = subsetOn();
      const L = on ? subset() : P;
      const A = aggStats(L);
      const it = [`<span>${escHtml(t('fsp.c02.footList'))} <b>${P.length}</b>${on ? `<em>已聚焦 ${L.length} 次 · ${usd(A.cost)}</em>` : ''}</span>`];
      if (w >= 560 || !on) it.push(`<span>${escHtml(t('fsp.c02.footTotal'))} <b>${tkM(A.tot)}</b></span>`);
      if (w >= 720) it.push(`<span>${escHtml(t('fsp.c02.colFresh'))} <b>${tkM(A.fresh)}</b> · ${escHtml(t('fsp.c02.colCache'))} <b>${tkM(A.cache)}</b></span>`);
      it.push(`<span>${escHtml(t('fsp.c02.footHit'))} <b>${A.hit == null ? '—' : A.hit.toFixed(1) + '%'}</b></span>`);
      if (w >= 600 && (!on || w >= 720) && A.p50 != null) it.push(`<span>${escHtml(t('fsp.c02.colTtft'))} P50 <b>${sec(A.p50)}</b> / P95 <b>${sec(A.p95)}</b></span>`);
      it.push(`<span class="sf-r">${w >= 560 ? escHtml(t('fsp.c02.footCost')) : ''}<b>≈${usd(A.cost)}</b>${w >= 560 ? ` · ${escHtml(t('fsp.c02.footSaved'))} <b>≈${usd(A.saved)}</b>` : ''}</span>`);
      return `<div class="sumfoot">${it.join('')}</div>`;
    }

    function xsHTML(w) {
      const P = pool();
      const A = aggStats(P);
      const n = P.length;
      const nb = Math.min(28, n);
      const bars = Array.from({ length: nb }, (_, j) => {
        const sl = P.slice(Math.floor((j * n) / nb), Math.max(Math.floor((j * n) / nb) + 1, Math.floor(((j + 1) * n) / nb)));
        const s = Math.max(...sl.map((r) => r.stage || 1));
        return `<i style="height:${s >= 3 ? 100 : s === 2 ? 58 : 36}%;--c:${s >= 3 ? `var(--lv${s})` : 'var(--t3)'}"></i>`;
      }).join('');
      return `<span class="st"><i class="dot ${dotCls()}"></i>${escHtml(t('fsp.c02.title'))}</span>${n ? `<span class="xs-sp" aria-hidden="true">${bars}</span>` : ''}` +
        `<span class="xs-m">${n ? `<b>${n}R</b><span>·</span>${escHtml(t('fsp.c02.colHit'))} <b>${A.hit == null ? '—' : A.hit.toFixed(1) + '%'}</b>${w >= 400 && A.p50 != null ? `<span>·</span>P50 <b>${sec(A.p50)}</b>` : ''}<span>·</span><b>≈${usd(A.cost)}</b>` : '暂无请求 · 发送提示词后开始记录'}</span>` +
        `<span class="sp-f"></span><button type="button" class="ib" data-a="unfold" aria-label="${escHtml(t('fsp.c01.unfoldAria'))}">${IC02.unfold}</button>`;
    }

    const barCenter = (b) => b.x + b.w / 2;
    const pulseX = (G, rect, clientX) => (clientX - rect.left) * (G.W / Math.max(1, rect.width));
    function nearestGroup(G, xx) {
      const bars = G.bars;
      let lo = 0;
      let hi = bars.length - 1;
      while (lo < hi) {
        const k = (lo + hi) >> 1;
        if (xx < (barCenter(bars[k]) + barCenter(bars[k + 1])) / 2) hi = k;
        else lo = k + 1;
      }
      return lo;
    }
    const brushGroups = (G, B) => [nearestGroup(G, Math.min(B.xa, B.xb)), nearestGroup(G, Math.max(B.xa, B.xb))];
    function groupAt(clientX) {
      const cv = cardEl.querySelector('canvas[data-rp]');
      const G = st.pg;
      if (!cv || !G || !G.bars.length) return -1;
      const xx = pulseX(G, cv.getBoundingClientRect(), clientX);
      return xx < G.x0 || xx >= G.x0 + G.pw ? -1 : nearestGroup(G, xx);
    }
    function repOf(k) {
      const G = st.pg;
      const sl = pool().slice(k * G.per, k * G.per + G.per);
      return sl.reduce((b, r) => (r.cost > b.cost ? r : b), sl[0]);
    }

    function drawPulse() {
      const cv = cardEl.querySelector('canvas[data-rp]');
      st.pg = null;
      if (!cv) return;
      const shared = st.sharedCss;
      let W = 0, H = 0;
      if (shared && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW;
        H = cv._fspCssH;
      } else {
        W = cv.clientWidth;
        H = cv.clientHeight;
        if (W > 0 && H > 0) { cv._fspCssW = W; cv._fspCssH = H; }
      }
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      if (!W || !H) return;
      const PW = Math.round(W * dpr), PH = Math.round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) {
        cv.width = PW;
        cv.height = PH;
      }
      const x = cv.getContext('2d');
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, W, H);
      const cs = shared ? null : getComputedStyle(cardEl);
      const g = (k) => (shared ? shared.get(k) : cs.getPropertyValue(k).trim());
      const LV = [null, g('--lv1') || '#338CED', g('--lv2') || '#00A888', g('--lv3') || '#E0A028', g('--lv4') || '#E5534B'];
      const R = pool();
      const n = R.length;
      const big = H >= 52;
      const costTitle = t('fsp.c02.axisCost');
      const durTitle = t('fsp.c02.axisDur');
      const hmRef = st.opts.hostMatchedReqNums;
      const pulseCacheKey = `${W}|${H}|${st.filter}|${st.range ? `${st.range.a}-${st.range.b}` : ''}|${st.sel ?? ''}|${st.hov}|${st.brush && st.brush.moved ? `${Math.round(st.brush.xa)}:${Math.round(st.brush.xb)}` : ''}|${costTitle}|${durTitle}|${st.opts.lang || ''}|${hmRef ? hmRef.size : -1}|${n}`;
      let PGeo = st._pulseGeomCache;
      const hitPulseCache = Boolean(
        PGeo
        && PGeo.normRef === st.norm
        && PGeo.hmRef === hmRef
        && PGeo.key === pulseCacheKey
        && !(st.brush && st.brush.moved)
      );

      let hasComp, topLane, p90c, mxc, oc, p90d, mxd, od, costSub, durSub, x0, pw, mid, up, dn, topHalfH, botHalfH, showCostSub, showDurSub, costMainY, durMainY, isSinglePulse, per, gN, stW, bw, bars, singleSummary, ba, bb, hk, sk, selBox, hoverBox, rangeBox, compBuckets, denseComp, placedCompLabels, lineTopY, lineAlpha, triTopY, labelCenterY;

      if (hitPulseCache) {
        ({
          hasComp, topLane, p90c, mxc, oc, p90d, mxd, od, costSub, durSub,
          x0, pw, mid, up, dn, topHalfH, botHalfH, showCostSub, showDurSub,
          costMainY, durMainY, isSinglePulse, per, gN, stW, bw, bars, singleSummary,
          ba, bb, hk, sk, selBox, hoverBox, rangeBox, compBuckets, denseComp,
          placedCompLabels, lineTopY, lineAlpha, triTopY, labelCenterY
        } = PGeo);
        for (let i = 0; i < bars.length; i++) bars[i].color = LV[bars[i].maxStage || 1];
      } else {
        hasComp = big && R.some((r) => r.comp);
        topLane = hasComp ? 16 : 0;
        const cS = [];
        const dS = [];
        mxc = 1e-6;
        mxd = 1e-6;
        for (let i = 0; i < n; i++) {
          const r = R[i];
          if (r.cost > mxc) mxc = r.cost;
          if (r.dur > mxd) mxd = r.dur;
          if (!r.live) {
            if (r.cost > 0) cS.push(r.cost);
            if (r.dur > 0) dS.push(r.dur);
          }
        }
        p90c = n ? (quantArr(cS, 0.9) || 1e-6) : 1e-6;
        oc = n > 0 && cS.length >= 4 && mxc > p90c * 1.4;
        p90d = n ? (quantArr(dS, 0.9) || 1e-6) : 1e-6;
        od = n > 0 && dS.length >= 4 && mxd > p90d * 1.4;
        const fs = (v) => (v >= 10 ? Math.round(v) : v.toFixed(1)) + 's';
        costSub = n ? (oc ? `P90 $${p90c.toFixed(p90c >= 1 ? 1 : 2)}` : `$${mxc.toFixed(2)}`) : '';
        durSub = n ? (od ? `P90 ${fs(p90d)}` : fs(mxd)) : '';

        x.font = `400 10px ${FF}`;
        const maxTitleW = Math.max(x.measureText(costTitle).width, x.measureText(durTitle).width);
        let maxSubW = 0;
        if (big && n) {
          x.font = `400 9px ${FF}`;
          maxSubW = Math.max(x.measureText(costSub).width, x.measureText(durSub).width);
        }
        x0 = big
          ? Math.max(58, Math.min(92, Math.ceil(Math.max(maxTitleW, maxSubW)) + 12))
          : Math.max(38, Math.min(64, Math.ceil(maxTitleW) + 10));
        pw = Math.max(24, W - x0 - 10);
        mid = Math.round((H + topLane) / 2);
        up = Math.max(8, mid - topLane - 3);
        dn = Math.max(8, H - mid - 3);
        topHalfH = mid - topLane;
        botHalfH = H - mid;
        showCostSub = Boolean(big && n && topHalfH >= 23);
        showDurSub = Boolean(big && n && botHalfH >= 23);
        costMainY = showCostSub ? (topLane + 10) : Math.round(topLane + topHalfH / 2 + 3.5);
        durMainY = showDurSub ? (mid + 11) : Math.round(mid + botHalfH / 2 + 3.5);
        isSinglePulse = n === 1;
        per = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(pw / 3))));
        gN = Math.ceil(n / per);
        stW = isSinglePulse ? 0 : pw / gN;
        bw = isSinglePulse ? Math.min(28, Math.max(12, Math.round(pw * 0.08))) : Math.max(1, Math.min(10, Math.floor(stW) - 1));
        const pad = isSinglePulse ? Math.round(Math.min(24, Math.max(8, (pw - bw) * 0.1))) : (stW - bw) / 2;
        const fFn = (FL[st.filter] || FL.all).f;
        const K = 0.80;
        const mapV = (v, p, m, o) => {
          if (v <= 0) return 0;
          if (!o) return Math.min(1, v / m);
          return v <= p
            ? (0.34 + 0.46 * (v / p))
            : (K + (1 - K) * Math.min(1, (v - p) / Math.max(1e-6, m - p)));
        };
        bars = new Array(gN);
        for (let k = 0; k < gN; k++) {
          const i0 = k * per;
          const i1 = Math.min(n, i0 + per);
          let cost = 0;
          let dur = 0;
          let maxStage = 1;
          let match = st.filter === 'all';
          let live = false;
          let comps = null;
          for (let j = i0; j < i1; j++) {
            const r = R[j];
            if (r.cost > cost) cost = r.cost;
            if (r.dur > dur) dur = r.dur;
            const rs = r.stage || 1;
            if (rs > maxStage) maxStage = rs;
            if (!match && fFn(r)) match = true;
            if (r.live) live = true;
            if (r.comp) { if (!comps) comps = []; comps.push(r); }
          }
          const hu = Math.max(2, mapV(cost, p90c, mxc, oc) * up);
          const hd = mapV(dur, p90d, mxd, od) * dn;
          const upY = Math.round(mid - 1 - hu);
          const upH = mid - 1 - upY;
          const dnY = mid + 2;
          const dnH = Math.max(2, Math.round(hd));
          const botY = dnY + dnH;
          bars[k] = {
            x: Math.round(x0 + k * stW + pad), w: bw, upY, upH, dnY, dnH, topY: upY, botY, h: botY - upY,
            cost, dur, repN: R[i1 - 1].n,
            comps: comps || [],
            maxStage,
            color: LV[maxStage],
            match,
            live
          };
        }
        singleSummary = null;
        if (isSinglePulse && R[0] && bars[0]) {
          const sq = R[0];
          const costPart = Number.isFinite(sq.cost) && sq.cost > 0 ? usd(sq.cost, 3) : t('fsp.unpriced');
          const durPart = Number.isFinite(sq.dur) && sq.dur > 0 ? sec(sq.dur) : '';
          singleSummary = durPart ? `R${sq.n} · ${costPart} · ${durPart}` : `R${sq.n} · ${costPart}`;
        }
        const tempG = { W, H, x0, pw, st: stW, per, gN, mid, up, dn, topLane, bars };
        const B = st.brush;
        ba = -1;
        bb = -1;
        if (B && B.moved) [ba, bb] = brushGroups(tempG, B);
        else if (st.range) {
          ba = clamp(Math.floor((st.range.a - 1) / per), 0, gN - 1);
          bb = clamp(Math.floor((st.range.b - 1) / per), 0, gN - 1);
        }
        hk = st.hov;
        sk = st.sel != null ? Math.floor((st.sel - 1) / per) : -1;
        const outline = (b) => (b ? { x: b.x - 0.5, y: b.topY - 0.5, w: b.w + 1, h: b.h + 1 } : null);
        selBox = outline(bars[sk]);
        hoverBox = outline(bars[hk]);
        rangeBox = null;
        if (ba >= 0 && bars.length) {
          const first = bars[ba];
          const last = bars[bb];
          const prev = bars[ba - 1];
          const next = bars[bb + 1];
          const left = first.x;
          const right = last.x + last.w;
          const x1 = left - (prev ? Math.min(1.5, (left - prev.x - prev.w) / 2) : 1.5);
          const x2 = right + (next ? Math.min(1.5, (next.x - right) / 2) : 1.5);
          let y1 = Infinity;
          let y2 = -Infinity;
          for (let k = ba; k <= bb; k++) {
            if (bars[k].topY < y1) y1 = bars[k].topY;
            if (bars[k].botY > y2) y2 = bars[k].botY;
          }
          y1 -= 2;
          y2 += 2;
          rangeBox = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
        }
        compBuckets = bars.filter((b) => b.comps && b.comps.length);
        const totalCompCount = compBuckets.reduce((acc, b) => acc + b.comps.length, 0);
        denseComp = compBuckets.length >= 5 || (compBuckets.length > 1 && pw / compBuckets.length < 56);
        let maxLabelRight = x0 + pw - 2;
        const tagEl = cardEl.querySelector('.rp-tag');
        if (tagEl && typeof cv.getBoundingClientRect === 'function') {
          let tagRel = shared ? cv._fspTagRel : null;
          if (!tagRel && !shared) {
            const cvR = cv.getBoundingClientRect();
            const tgR = tagEl.getBoundingClientRect();
            tagRel = {
              localLeft: tgR.left - cvR.left,
              relTop: tgR.top - cvR.top,
              relBottom: tgR.bottom - cvR.top,
              width: tgR.width,
              cvWidth: cvR.width
            };
            cv._fspTagRel = tagRel;
          }
          if (tagRel) {
            const tgOverlapsBand = tagRel.relTop < topLane + 4 && tagRel.relBottom > 0;
            if (tagRel.width > 0 && tagRel.cvWidth > 0 && tgOverlapsBand && tagRel.localLeft > x0 + 36) {
              maxLabelRight = Math.min(maxLabelRight, Math.floor(tagRel.localLeft) - 6);
            }
          }
        }
        lineTopY = topLane > 0 ? topLane : 1;
        lineAlpha = denseComp ? 0.36 : 0.55;
        triTopY = topLane > 0 ? topLane - 4.5 : 0;
        labelCenterY = Math.round((triTopY - 1) / 2);
        placedCompLabels = [];
        if (big && topLane > 0 && compBuckets.length) {
          const compPrefix = __AG_TR__(st.opts.lang, '\u538b\u7f29 R', '\u58d3\u7e2e R', 'Compact R');
          const compBadgePrefix = __AG_TR__(st.opts.lang, '\u538b\u7f29 \u00d7', '\u58d3\u7e2e \u00d7', 'Compact \u00d7');
          const labelItems = compBuckets.map((b) => {
            const xx = Math.floor(barCenter(b)) + 0.5;
            const repComp = b.comps[b.comps.length - 1];
            const suffix = b.comps.length > 1 ? `\u00d7${b.comps.length}` : '';
            const fullTxt = `${compPrefix}${repComp.n}${suffix}`;
            const shortTxt = `R${repComp.n}${suffix}`;
            return { anchorX: xx, count: b.comps.length, candidates: denseComp ? [shortTxt] : [fullTxt, shortTxt] };
          });
          const badgeTxt = `${compBadgePrefix}${totalCompCount}`;
          x.font = `450 9px ${FF}`;
          placedCompLabels = layoutCompactionBandLabels({
            items: labelItems,
            minX: x0,
            maxX: maxLabelRight,
            minGap: 6,
            measureWidth: (s) => x.measureText(s).width,
            summaryText: badgeTxt,
            compactSummaryText: `\u00d7${totalCompCount}`
          });
        }
        if (!(st.brush && st.brush.moved)) {
          st._pulseGeomCache = {
            normRef: st.norm, hmRef, key: pulseCacheKey,
            hasComp, topLane, p90c, mxc, oc, p90d, mxd, od, costSub, durSub,
            x0, pw, mid, up, dn, topHalfH, botHalfH, showCostSub, showDurSub,
            costMainY, durMainY, isSinglePulse, per, gN, stW, bw, bars, singleSummary,
            ba, bb, hk, sk, selBox, hoverBox, rangeBox, compBuckets, denseComp,
            placedCompLabels, lineTopY, lineAlpha, triTopY, labelCenterY
          };
        }
      }

      const axisLabels = [];
      const drawAxisText = (txt, yBase, fontSize, color) => {
        x.font = `400 ${fontSize}px ${FF}`;
        x.fillStyle = color;
        x.fillText(txt, x0 - 8, yBase);
        if (!shared) {
          const tw = Math.ceil(x.measureText(txt).width);
          axisLabels.push({ text: txt, x1: (x0 - 8) - tw, x2: x0 - 8, y1: yBase - fontSize, y2: yBase });
        }
      };

      x.textAlign = 'right';
      x.textBaseline = 'alphabetic';
      const titleColor = g('--t2') || '#A6A7AE';
      const subColor = g('--t3') || '#6F7079';
      drawAxisText(costTitle, costMainY, 10, titleColor);
      drawAxisText(durTitle, durMainY, 10, titleColor);
      x.fillStyle = g('--line-2') || 'rgba(255,255,255,0.11)';
      x.fillRect(x0, mid, pw, 1);
      if (!n) {
        x.textAlign = 'left';
        x.fillStyle = subColor;
        x.fillText(t('fsp.c02.waitFirst'), x0 + 8, mid - 7);
        return;
      }
      const K = 0.80;
      if (big) {
        if (showCostSub) {
          drawAxisText(costSub, Math.min(mid - 2, costMainY + 11), 9, subColor);
        }
        if (showDurSub) {
          drawAxisText(durSub, Math.min(H - 2, durMainY + 11), 9, subColor);
        }
        x.strokeStyle = g('--line-2') || 'rgba(255,255,255,0.11)';
        x.lineWidth = 1;
        x.setLineDash([2, 3]);
        x.beginPath();
        if (oc) { const y = Math.round(mid - 1 - K * up) + 0.5; x.moveTo(x0, y); x.lineTo(x0 + pw, y); }
        if (od) { const y = Math.round(mid + 2 + K * dn) + 0.5; x.moveTo(x0, y); x.lineTo(x0 + pw, y); }
        x.stroke();
        x.setLineDash([]);
      }
      if (singleSummary && bars[0]) {
        const sb = bars[0];
        x.save();
        x.strokeStyle = hexRgba(sb.color || '#338CED', 0.36);
        x.lineWidth = 0.75;
        x.setLineDash([3, 3]);
        x.beginPath();
        x.moveTo(sb.x + sb.w, sb.upY + 0.5);
        x.lineTo(x0 + pw, sb.upY + 0.5);
        x.stroke();
        x.setLineDash([]);
        x.font = `400 9px ${FF}`;
        x.textAlign = 'left';
        x.textBaseline = 'alphabetic';
        x.fillStyle = titleColor;
        x.fillText(singleSummary, Math.min(x0 + pw - 4, sb.x + sb.w + 8), Math.max(topLane + 10, Math.min(mid - 3, sb.upY + 4)));
        x.restore();
      }
      const G = (st.pg = { W, H, x0, pw, st: stW, per, gN, mid, up, dn, topLane, bars, selBox, hoverBox, rangeBox });
      if (!shared) {
        cv._pulseGeom = {
          x0,
          topLane,
          upMaxH: up,
          dnMaxH: dn,
          axisLabels,
          singleSummary,
          bars: bars.map((b) => ({ costUSD: b.cost, costPx: b.upH, durSec: b.dur, durPx: b.dnH, x: b.x, w: b.w, upY: b.upY }))
        };
        cv._brush = { kind: 'req', x0, pw, st: Math.max(1, stW), per, nMin: R[0]?.n || 1, nMax: R[R.length - 1]?.n || n, bars };
        if (cv.style.cursor !== 'grab') cv.style.cursor = 'grab';
      }
      const boxPath = (box, rad) => { x.beginPath(); x.roundRect(box.x, box.y, box.w, box.h, rad); };
      if (rangeBox) {
        boxPath(rangeBox, 2);
        x.fillStyle = g('--sel') || 'rgba(255,255,255,0.06)';
        x.fill();
        x.strokeStyle = titleColor;
        x.lineWidth = 1;
        x.stroke();
      }
      const breath = 0.55 + 0.45 * Math.abs(Math.sin(Date.now() / 480));
      for (let k = 0; k < bars.length; k++) {
        const b = bars[k];
        const inR = ba < 0 || (k >= ba && k <= bb);
        let a = b.match && inR ? 1 : 0.2;
        if (hk >= 0 && k !== hk && a === 1) a = 0.6;
        if (b.live) a *= breath;
        x.fillStyle = b.color;
        x.globalAlpha = a;
        x.fillRect(b.x, b.upY, b.w, b.upH);
        x.globalAlpha = a * 0.62;
        x.fillRect(b.x, b.dnY, b.w, b.dnH);
      }
      x.globalAlpha = 1;
      const compLabels = [];
      const colT1 = g('--t1') || '#ECECEF';
      for (let i = 0; i < compBuckets.length; i++) {
        const b = compBuckets[i];
        const xx = Math.floor(barCenter(b)) + 0.5;
        x.strokeStyle = colT1;
        x.globalAlpha = lineAlpha;
        x.setLineDash([2, 2]);
        x.beginPath();
        x.moveTo(xx, lineTopY);
        x.lineTo(xx, H - 1);
        x.stroke();
        x.setLineDash([]);
        if (topLane > 0) {
          x.fillStyle = titleColor;
          x.globalAlpha = denseComp ? 0.78 : 0.92;
          x.beginPath();
          x.moveTo(xx, topLane - 1);
          x.lineTo(xx - 2.5, triTopY);
          x.lineTo(xx + 2.5, triTopY);
          x.closePath();
          x.fill();
        }
        x.globalAlpha = 1;
      }
      if (placedCompLabels.length) {
        for (let i = 0; i < placedCompLabels.length; i++) {
          const p = placedCompLabels[i];
          x.font = p.isSummary ? `450 9px ${FF}` : `400 9px ${FF}`;
          x.textAlign = p.align;
          x.textBaseline = 'middle';
          x.fillStyle = p.isSummary ? subColor : titleColor;
          x.fillText(p.text, p.drawX, labelCenterY);
          if (!shared) compLabels.push({ x1: p.x1, x2: p.x2, y1: 1, y2: Math.max(10, Math.floor(triTopY)), text: p.text, isSummary: p.isSummary });
        }
      }
      if (!shared) cv._compLabels = compLabels;
      x.strokeStyle = colT1;
      if (G.hoverBox && hk !== sk) {
        boxPath(G.hoverBox, 1.5);
        x.lineWidth = 1;
        x.globalAlpha = 0.55;
        x.stroke();
        x.globalAlpha = 1;
      }
      if (G.selBox) {
        boxPath(G.selBox, 1.5);
        x.lineWidth = 1.2;
        x.stroke();
      }
    }

    function snapWholeRows() {
      const tb = cardEl.querySelector('.tb');
      if (!tb) return;
      tb.style.flex = '';
      tb.style.height = '';
      tb.style.marginBottom = '';
      tb.style.paddingBottom = '';
    }

    function reqTip(r, grp, comps) {
      if (!tip || !r) return;
      const [a, b, d] = segs(r);
      const tot = Math.max(0.1, a + b + d);
      const fl = flagsOf(r);
      if (r.ttft != null && r.ttft > 6) fl.push([t('fsp.c02.fSlow'), '--lv3']);
      if (r.hit != null && r.hit < 85 && !r.brk) fl.push([t('fsp.c02.fLow'), '--lv3']);
      const compList = Array.isArray(comps) && comps.length ? comps : (r.comp ? [r] : []);
      const compRowLabel = escHtml(__AG_TR__(st.opts.lang, '\u672c\u67f1\u538b\u7f29', '\u672c\u67f1\u58d3\u7e2e', 'Compactions'));
      const compRow = compList.length
        ? `<div class="tp-r">${compRowLabel}<b>${compList.slice(0, 4).map((c) => `R${c.n}`).join(' \u00b7 ')}${compList.length > 4 ? ` +${compList.length - 4}` : ''}</b></div>`
        : '';
      tip.innerHTML = `<div class="tp-h" style="--c:var(--fsp-lv${r.stage || 1})"><i></i>R${r.n} · S${r.step} · P${r.p}<span>${escHtml(stageName(r.stage || 1))}</span></div>` +
        `<div class="tp-m">${escHtml(r.model)} · ${escHtml(r.agent)}${grp > 1 ? ` · 本柱聚合 ${grp} 次` : ''}</div>` +
        `<div class="tp-v">${usd(r.cost, 3)}<small>缓存省 <em>${usd(r.saved, 3)}</em></small></div>` +
        `<div class="tp-r">${escHtml(t('fsp.c02.colHit'))}<b class="${hitCls(r.hit)}">${r.hit == null ? '—' : r.hit.toFixed(1) + '%'}</b></div>` +
        `<div class="tp-r">${escHtml(t('fsp.c02.colCtx'))} · ${escHtml(t('fsp.c02.colFresh'))}<b>${tk(r.inp)} · ${tk(r.fresh)}</b></div>` +
        `<div class="tp-r">${escHtml(t('fsp.c02.colOut'))} · ${escHtml(t('fsp.c02.colThink'))}<b>${r.fail ? '—' : Math.round(r.out).toLocaleString('en') + ' · ' + Math.round(r.think).toLocaleString('en')}</b></div>` +
        compRow +
        `<div class="tp-bar">${barHTML(r, tot, true)}</div>` +
        `<div class="tp-r">首字 · 流式 · 工具<b>${r.ttft == null ? '—' : sec(a)} · ${sec(b)} · ${d > 0.05 ? sec(d) : '—'}</b></div>` +
        `<div class="tp-r">总耗时<b>${sec(r.dur)}</b></div>` +
        (fl.length ? `<div class="tp-tg">${tipTagHTML(fl)}</div>` : '') +
        `<div class="tp-d">点击定位到表格行并展开详情，按住左右拖拽框选请求区间.</div>`;
    }

    function rangeTip(a, b) {
      if (!tip) return;
      const L = pool().filter((r) => r.n >= a && r.n <= b);
      const A = aggStats(L);
      const an = L.filter(FL.anom.f).length;
      tip.innerHTML = `<div class="tp-h" style="--c:var(--fsp-t2)"><i></i>框选区间<span>${L.length} 次</span></div>` +
        `<div class="tp-v">R${a}–R${b}<small>${usd(A.cost)}</small></div>` +
        `<div class="tp-r">${escHtml(t('fsp.c02.colHit'))}<b class="${hitCls(A.hit)}">${A.hit == null ? '—' : A.hit.toFixed(1) + '%'}</b></div>` +
        `<div class="tp-r">首字 P50 / P95<b>${sec(A.p50)} / ${sec(A.p95)}</b></div>` +
        `<div class="tp-r">异常<b class="${an ? 'wa' : ''}">${an}</b></div>` +
        `<div class="tp-d">松开鼠标锁定区间，表格与底部汇总按该子集实时重算.</div>`;
    }

    function render() {
      annotateStages();
      const hostW = st.opts.hostManaged && Number(st.opts.width) > 0 ? Number(st.opts.width) : 0;
      const hostH = st.opts.hostManaged && Number(st.opts.height) > 0 ? Number(st.opts.height) : 0;
      const rect = (hostW && hostH) ? null : container.getBoundingClientRect();
      st.w = Math.round(hostW || (rect && rect.width) || container.clientWidth || st.opts.width || 1060);
      st.h = Math.round(hostH || (rect && rect.height) || container.clientHeight || st.opts.height || 480);
      const tier = st.folded ? 'XS' : (st.opts.forceTier || tierOf02(st.w, st.h));
      const changed = st.tier && st.tier !== tier;
      st.tier = tier;
      cardEl.className = `card fsp-proto-card-02 t-${tier}`;
      let nextHtml02 = '';
      if (tier === 'XS') {
        nextHtml02 = xsHTML(st.w);
      } else {
        const showP = !!PULSE_H02[tier] && st.h >= 160 && (subset().length > 0 || Boolean(st.range));
        const showF = tier !== 'C' && tier !== 'S' && st.h >= 200;
        const hasComp02 = showP && PULSE_H02[tier] >= 52 && pool().some((r) => r.comp);
        const ph = showP ? (hasComp02 ? PULSE_H02[tier] + 14 : PULSE_H02[tier]) : 0;
        const tag = st.range && showP ? `<span class="rp-tag">${t('fsp.c02.brushTag', { a: st.range.a, b: st.range.b, n: subset().length })}</span>` : '';
        nextHtml02 = headHTML(st.w, tier) +
          (showP ? `<div class="rp-w" style="height:${ph}px"><canvas data-rp data-fsp-v="reqpulse" aria-label="请求脉冲"></canvas>${tag}</div>` : '') +
          tableHTML(st.w, tier) +
          (showF ? footHTML(st.w) : '');
      }
      if (cardEl._fspLastHtml !== nextHtml02 || !cardEl.firstChild) {
        const sc02 = __AGFspScrollGuard.capture(cardEl, { includeRoot: false });
        cardEl._fspLastHtml = nextHtml02;
        cardEl.innerHTML = nextHtml02;
        __AGFspScrollGuard.restore(cardEl, sc02);
      }
      const tb = cardEl.querySelector('.tb');
      if (changed) { void cardEl.offsetWidth; cardEl.classList.add('swap'); }
      drawPulse();
      snapWholeRows();
      if (st.scrollTo != null && tb) {
        const tr = tb.querySelector(`tr[data-n="${st.scrollTo}"]`);
        st.scrollTo = null;
        if (tr) {
          const top = tb.scrollTop + tr.getBoundingClientRect().top - tb.getBoundingClientRect().top - 30;
          tb.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        }
      }
    }

    const onPointerMove = (e) => {
      if (st.brush) return;
      const cv = e.target.closest && e.target.closest('canvas[data-rp]');
      if (cv && st.pg) {
        const k = groupAt(e.clientX);
        if (k >= 0) {
          if (st.hov !== k) {
            st.hov = k;
            drawPulse();
            reqTip(repOf(k), st.pg.per, st.pg.bars[k] && st.pg.bars[k].comps);
          }
          showSharedTip(tip, e.clientX, cv.getBoundingClientRect(), detectTheme(container, st.opts.theme), false);
          return;
        }
      }
      if (st.hov >= 0) { st.hov = -1; hideSharedTip(tip); drawPulse(); }
    };

    const onPointerLeave = () => {
      if (!st.brush && st.hov >= 0) { st.hov = -1; hideSharedTip(tip); drawPulse(); }
    };

    const onPointerDown = (e) => {
      if (e.button !== 0) return;
      const cv = e.target.closest && e.target.closest('canvas[data-rp]');
      if (!cv || !st.pg || !st.pg.bars.length) return;
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (_) {  }
      const xx = pulseX(st.pg, cv.getBoundingClientRect(), e.clientX);
      st.brush = { pid: e.pointerId, el: cv, xa: xx, xb: xx, moved: false, cx: e.clientX };
    };

    const onWinPointerMove = (e) => {
      const B = st.brush;
      if (!B || e.pointerId !== B.pid || !st.pg) return;
      const r = B.el.getBoundingClientRect();
      const G = st.pg;
      B.xb = pulseX(G, r, e.clientX);
      if (Math.abs(B.xb - B.xa) > 4) B.moved = true;
      if (B.moved) {
        st.hov = -1;
        drawPulse();
        const [ka, kb] = brushGroups(G, B);
        rangeTip(ka * G.per + 1, Math.min(pool().length, (kb + 1) * G.per));
        showSharedTip(tip, e.clientX, r, detectTheme(container, st.opts.theme), false);
      }
    };

    const onWinPointerUp = (e) => {
      const B = st.brush;
      if (!B || e.pointerId !== B.pid) return;
      try { B.el.releasePointerCapture(B.pid); } catch (_) {  }
      st.brush = null;
      hideSharedTip(tip);
      st.hov = -1;
      const G = st.pg;
      if (!G || e.type === 'pointercancel') { render(); return; }
      if (B.moved) {
        B.xb = pulseX(G, B.el.getBoundingClientRect(), e.clientX);
        const [ka, kb] = brushGroups(G, B);
        st.range = { a: ka * G.per + 1, b: Math.min(pool().length, (kb + 1) * G.per) };
      } else {
        const k = groupAt(B.cx);
        if (k >= 0) {
          const r = repOf(k);
          st.sel = st.sel === r.n ? null : r.n;
          if (st.sel != null) st.scrollTo = st.sel;
        }
      }
      render();
      if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ filter: st.filter, range: st.range, sel: st.sel });
    };

    const onClick = (e) => {
      if (e.target.closest && e.target.closest('canvas[data-rp]')) return;
      const a = e.target.closest && e.target.closest('[data-a]');
      const f = e.target.closest && e.target.closest('[data-f]');
      const th = e.target.closest && e.target.closest('th[data-k]');
      const tr = e.target.closest && e.target.closest('tr.r');
      if (a) {
        const k = a.dataset.a;
        if (k === 'fold') { if (typeof st.opts.onFold === 'function') st.opts.onFold(true); else { st.folded = true; render(); } }
        else if (k === 'unfold') { if (typeof st.opts.onFold === 'function') st.opts.onFold(false); else { st.folded = false; render(); } }
        else if (k === 'fs' && typeof st.opts.onFullscreen === 'function') st.opts.onFullscreen();
        else if (k === 'clr') {
          st.filter = 'all'; st.range = null; render();
          if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ filter: st.filter, range: st.range, sel: st.sel });
        }
        else if (k === 'close') {
          st.sel = null; render();
          if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ filter: st.filter, range: st.range, sel: null });
        }
        else if (k === 'prev' || k === 'next') {
          const L = subset();
          const i = L.findIndex((r) => r.n === st.sel);
          const j = i + (k === 'prev' ? -1 : 1);
          if (L[j]) { st.sel = L[j].n; st.scrollTo = st.sel; render(); }
        }
        return;
      }
      if (f) {
        const k = f.dataset.f;
        st.filter = st.filter === k && k !== 'all' ? 'all' : k;
        render();
        if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ filter: st.filter, range: st.range, sel: st.sel });
        return;
      }
      if (th) { const k = th.dataset.k; st.sort = st.sort.k === k ? { k, d: -st.sort.d } : { k, d: -1 }; render(); return; }
      if (tr) { const n = Number(tr.dataset.n); st.sel = st.sel === n ? null : n; render(); }
    };

    const onKeyDown02 = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') {
        hideSharedTip(tip);
        if (st.sel != null) st.sel = null;
        else if (st.range) st.range = null;
        else if (st.filter !== 'all') st.filter = 'all';
        else return;
        e.preventDefault();
        e.stopPropagation();
        render();
        if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ filter: st.filter, range: st.range, sel: st.sel });
        return;
      }
      const cv = e.target.closest && e.target.closest('canvas[data-rp]');
      if (cv && st.pg && st.pg.bars.length) {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          const G = st.pg;
          const n = G.bars.length;
          const curIdx = st.sel != null ? G.bars.findIndex((b, idx) => repOf(idx).n === st.sel) : -1;
          const k0 = curIdx >= 0 ? curIdx : n;
          const k = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : clamp(k0 + (e.key === 'ArrowLeft' ? -1 : 1), 0, n - 1);
          st.sel = repOf(k).n;
          st.scrollTo = st.sel;
          render();
          if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ filter: st.filter, range: st.range, sel: st.sel });
          return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          if (st.sel != null) st.sel = null;
          else {
            const idx = st.hov >= 0 && st.hov < st.pg.bars.length ? st.hov : st.pg.bars.length - 1;
            st.sel = repOf(idx).n;
            st.scrollTo = st.sel;
          }
          render();
          if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ filter: st.filter, range: st.range, sel: st.sel });
          return;
        }
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tag = String(e.target && e.target.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
      const tr = e.target.closest && e.target.closest('tr.r[data-n]');
      if (tr) {
        e.preventDefault();
        e.stopPropagation();
        tr.click();
      }
    };

    const onMouseHover02 = (e) => {
      const cv = e.target.closest && e.target.closest('canvas[data-rp]');
      if (!cv || !st.pg || !st.pg.bars.length) return;
      const k = groupAt(e.clientX);
      if (k >= 0 && st.pg.bars[k]) {
        const rep = repOf(k);
        cv._hit = rep ? `req:${rep.n}` : null;
        cv.style.cursor = cv._hit ? 'pointer' : 'grab';
      } else {
        cv._hit = null;
        cv.style.cursor = 'grab';
      }
    };

    cardEl.addEventListener('pointermove', onPointerMove);
    cardEl.addEventListener('mousemove', onMouseHover02);
    cardEl.addEventListener('pointerleave', onPointerLeave);
    cardEl.addEventListener('pointerdown', onPointerDown);
    cardEl.addEventListener('click', onClick);
    cardEl.addEventListener('keydown', onKeyDown02);
    if (typeof window !== 'undefined') {
      window?.addEventListener?.('pointermove', onWinPointerMove);
      window?.addEventListener?.('pointerup', onWinPointerUp);
      window?.addEventListener?.('pointercancel', onWinPointerUp);
    }

    let ro = null;
    if (!opts.disableResizeObserver && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => render());
      ro.observe(container);
    }
    render();

    return {
      update(nextLiveData, nextOpts) {
        if (nextOpts) Object.assign(st.opts, nextOpts);
        if (nextLiveData !== undefined) st.norm = normalizeLiveData(nextLiveData, t);
        render();
      },
      setTheme(th) {
        const isL = th === 'light';
        cardEl.classList.toggle('th-light', isL);
        cardEl.classList.toggle('th-dark', !isL);
        render();
      },
      redrawTheme(th, sharedCss) {
        const isL = th === 'light';
        if (cardEl.classList.contains('th-light') !== isL) cardEl.classList.toggle('th-light', isL);
        if (cardEl.classList.contains('th-dark') !== !isL) cardEl.classList.toggle('th-dark', !isL);
        st.sharedCss = sharedCss || null;
        try { drawPulse(); } finally { st.sharedCss = null; }
      },
      resize(wArg, hArg) {
        const nextW = Number.isFinite(Number(wArg)) && Number(wArg) > 0 ? Math.round(Number(wArg)) : Math.round(container.clientWidth || st.w || 1060);
        const nextH = Number.isFinite(Number(hArg)) && Number(hArg) > 0 ? Math.round(Number(hArg)) : Math.round(container.clientHeight || st.h || 480);
        st.opts.width = nextW;
        st.opts.height = nextH;
        const nextTier = st.folded ? 'XS' : (st.opts.forceTier || tierOf02(nextW, nextH));
        if (
          st.tier === nextTier
          && nextTier !== 'XS'
          && lvOf02(st.w, st.tier) === lvOf02(nextW, nextTier)
          && cardEl.firstChild
        ) {
          st.w = nextW;
          st.h = nextH;
          drawPulse();
          return;
        }
        render();
      },
      tickLive(pulse) {
        const cv = cardEl.querySelector('canvas[data-rp]');
        const G = st.pg;
        if (!cv || !G || !G.bars.length) return;
        const lb = G.bars[G.bars.length - 1];
        const x = cv.getContext('2d');
        if (!x || !lb) return;
        const p = Number.isFinite(pulse) ? pulse : 0.5;
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
        x.save();
        x.setTransform(dpr, 0, 0, dpr, 0, 0);
        x.clearRect(Math.max(0, lb.x - 1), Math.max(0, lb.upY - 1), lb.w + 2, lb.upH + 2);
        x.fillStyle = lb.color || '#338CED';
        x.globalAlpha = 0.55 + 0.45 * p;
        x.fillRect(lb.x, lb.upY, lb.w, lb.upH);
        x.restore();
      },
      getState() { return { tier: st.tier, filter: st.filter, range: st.range, sel: st.sel, w: st.w, h: st.h }; },
      destroy() {
        if (ro) ro.disconnect();
        cardEl.removeEventListener('pointermove', onPointerMove);
        cardEl.removeEventListener('pointerleave', onPointerLeave);
        cardEl.removeEventListener('pointerdown', onPointerDown);
        cardEl.removeEventListener('click', onClick);
        cardEl.removeEventListener('keydown', onKeyDown02);
        if (typeof window !== 'undefined') {
          window?.removeEventListener?.('pointermove', onWinPointerMove);
          window?.removeEventListener?.('pointerup', onWinPointerUp);
          window?.removeEventListener?.('pointercancel', onWinPointerUp);
        }
        hideSharedTip(tip);
      }
    };
  }

  function tierOf03(w, h) {
    if (h < 64) return 'XS';
    if (w >= 1000 && h >= 440) return 'FS';
    if (w >= 880 && h >= 300) return 'XL';
    if (w >= 560) return 'M';
    if (h >= 340) return 'L';
    if (w < 372) return 'C';
    return 'S';
  }

  function mountCard03(container, liveData, opts = {}) {
    if (!container) return null;
    if (!container.id) container.id = 'fsp-card-trend-pulse';
    container.classList.add('fsp-proto-host');

    const t = createTranslator(opts.tx, opts.lang);
    const CATS = [
      { k: 'msg',   l: t('fsp.c01.segMsg'),   v: '--c-msg',   res: 0 },
      { k: 'skill', l: t('fsp.c01.segSkill'), v: '--c-skill', res: 0 },
      { k: 'mem',   l: t('fsp.c01.segMem'),   v: '--c-mem',   res: 1 },
      { k: 'unacc', l: t('fsp.c01.segUnacc'), v: '--c-unacc', res: 0 },
      { k: 'stool', l: t('fsp.c01.segStool'), v: '--c-stool', res: 1 },
      { k: 'inj',   l: t('fsp.c01.segInj'),   v: '--c-inj',   res: 1 },
      { k: 'sys',   l: t('fsp.c01.segSys'),   v: '--c-sys',   res: 1 },
      { k: 'mcp',   l: t('fsp.c01.segMcp'),   v: '--c-mcp',   res: 1 }
    ];
    const CAT = Object.fromEntries(CATS.map((c) => [c.k, c]));
    const STACK = ['sys', 'stool', 'mcp', 'inj', 'mem', 'skill', 'unacc', 'msg'];
    const STAGE_NM = ['', '阶段 1 基线', '阶段 2 活跃', '阶段 3 预警', '阶段 4 临界'];
    const REASON = {
      comp: ['压缩重建', '--t2'],
      brk: ['断缓重建', '--lv3'],
      tool: ['工具读取', '--c-stool'],
      first: ['首次装载', '--lv1'],
      prompt: ['新提示词', '--lv1'],
      inc: ['增量续写', '']
    };
    const EVT = { comp: ['压缩', '--t1'], trim: ['裁剪', '--t3'], brk: ['断缓', '--lv3'] };
    const stageOfPct = (f) => (f < 0.5 ? 1 : f < 0.75 ? 2 : f < 0.9 ? 3 : 4);
    const tagChip = (l, c, tipMode) => {
      if (!c) return `<span class="tg q">${escHtml(l)}</span>`;
      const cv = tipMode ? `--fsp-${c.slice(2)}` : c;
      return `<span class="tg" style="--c:var(${cv})">${escHtml(l)}</span>`;
    };

    const st = {
      norm: normalizeLiveData(liveData, t),
      opts: Object.assign({}, opts),
      yAxis: opts.initialYAxis === 'full' ? 'full' : 'auto',
      mode: opts.initialMode || null,
      cat: opts.initialCat || null,
      range: opts.initialRange || null,
      sel: opts.initialSel != null ? opts.initialSel : null,
      sortG: { k: 'fresh', d: -1 },
      hov: -1,
      brush: null,
      ptrFocus: false,
      tier: null,
      pg: null,
      w: 0,
      h: 0,
      folded: false
    };

    let cardEl = container.querySelector(':scope > .card.fsp-proto-card-03');
    if (!cardEl) {
      const rzEls = Array.from(container.querySelectorAll(':scope > .fsp-rz'));
      container.innerHTML = '';
      cardEl = document.createElement('div');
      cardEl.className = 'card fsp-proto-card-03';
      container.appendChild(cardEl);
      rzEls.forEach((r) => container.appendChild(r));
    }
    const tip = ensureTipEl(container);

    const LIMIT = () => st.norm.budget;
    const THR = () => st.norm.compactThr;
    const pool = () => st.norm.calls;
    const done = () => st.norm.calls.filter((r) => !r.live);
    const subset = () => {
      const rg = st.range;
      return pool().filter((r) => !rg || (r.n >= rg.a && r.n <= rg.b));
    };
    const filtOn = () => !!st.range || !!st.cat;
    const modeOf = (tier) => st.mode || (tier === 'C' || tier === 'S' ? 'rw' : 'layer');
    const showLegend = (tier) => (tier === 'L' || tier === 'XL' || tier === 'FS') && modeOf(tier) === 'layer';
    const dotCls = () => {
      const s = st.norm.status;
      return s === 'live' ? 'live' : s === 'warn' ? 'warn' : s === 'idle' ? 'idle' : '';
    };
    const dims = (W) => {
      const nar = W < 380;
      const x0 = nar ? 42 : 64;
      const FW = nar ? 0 : 74;
      return { nar, x0, FW, pw: Math.max(40, W - x0 - FW - (FW ? 4 : 10)) };
    };
    const grouping = (n, pw) => {
      if (n <= 1) return { per: 1, gN: n };
      const per = Math.max(1, Math.ceil(n / Math.max(12, Math.floor(pw / 4.5))));
      return { per, gN: Math.ceil(n / per) };
    };
    const softRef = (a) => {
      if (!a.length) return 1;
      const s = [...a].sort((p, q) => p - q);
      const mx = s[s.length - 1];
      const p95 = s[Math.min(s.length - 1, Math.floor(0.95 * (s.length - 1)))];
      return Math.min(mx, p95 * 1.25) || 1;
    };
    const softFill = (v, ref) => {
      const r = v / ref;
      return r <= 0.82 ? r : 0.82 + 0.08 * (1 - Math.exp(-(r - 0.82) / 0.08));
    };

    function forecast() {
      const R = done();
      if (R.length < 2) return { ok: false, rem: null, avg: 0, cur: R.length ? R[R.length - 1].ctx : 0 };
      const rec = R.slice(-10);
      const ds = [];
      for (let i = 1; i < rec.length; i++) {
        const d = rec[i].ctx - rec[i - 1].ctx;
        if (d > 0 && d < LIMIT() * 0.2) ds.push(d);
      }
      const avg = ds.length ? sum(ds) / ds.length : 0;
      const cur = R[R.length - 1].ctx;
      return { ok: avg > 0, avg, cur, rem: avg > 0 ? Math.max(0, Math.ceil((THR() - cur) / avg)) : null };
    }

    function yAxisOf(vals, singleDim) {
      const n = vals.length;
      const lim = LIMIT();
      const thr = THR();
      const mode = singleDim ? 'auto' : st.yAxis;
      if (!n) return { mode, full: !singleDim, singleDim: Boolean(singleDim), yMin: 0, yMax: lim, dataMin: 0, dataMax: 0 };
      let dMax = -Infinity;
      let dMin = Infinity;
      for (let i = 0; i < n; i++) {
        const v = vals[i];
        if (v > dMax) dMax = v;
        if (v < dMin) dMin = v;
      }
      if (!singleDim && (mode === 'full' || dMax >= thr * 0.85)) {
        return { mode, full: true, singleDim: false, yMin: 0, yMax: lim, dataMin: dMin, dataMax: dMax };
      }
      if (dMax <= 0) {
        return { mode, full: false, singleDim: Boolean(singleDim), yMin: 0, yMax: 1000, dataMin: 0, dataMax: 0 };
      }
      let yMin = 0;
      if (!singleDim && n >= 2 && dMin > 0 && dMin / dMax > 0.38) {
        const s2 = stepFloor((dMin * 0.78) / 10);
        yMin = Math.floor((dMin * 0.78) / s2) * s2;
      } else if (singleDim && n >= 2 && dMin > 0 && dMin / dMax > 0.55 && (dMax - dMin) / dMax > 0.04) {
        const s2 = stepFloor((dMin * 0.8) / 10);
        yMin = Math.floor((dMin * 0.8) / s2) * s2;
      }
      const d = Math.max(1, dMax - yMin);
      const s1 = stepFloor(Math.max(1, d * 0.02));
      const yMax = yMin + Math.ceil((d * 1.081) / s1) * s1;
      return { mode, full: false, singleDim: Boolean(singleDim), yMin, yMax, dataMin: dMin, dataMax: dMax };
    }

    function headHTML(w, tier) {
      const P = pool();
      const m = modeOf(tier);
      const shortL = w < 560;
      const { per } = grouping(P.length, dims(w - 2).pw);
      let lk = '';
      if (filtOn()) {
        const cat = st.cat ? CAT[st.cat] : null;
        const dot = cat ? `<i style="--c:var(${cat.v})"></i>` : '';
        let body;
        if (st.range && cat) body = w >= 520 ? `已筛 R${st.range.a}–R${st.range.b} · ${escHtml(cat.l)}` : '已筛 2 项';
        else if (st.range) body = w >= 520 ? `已筛 R${st.range.a}–R${st.range.b}` : `R${st.range.a}–${st.range.b}`;
        else body = w < 372 ? dot : `${dot}${w >= 520 ? escHtml(t('fsp.c03.lockedPrefix')) : ''}${escHtml(cat.l)}`;
        lk = `<button type="button" class="lk" data-a="clr" aria-label="清除框选与构成锁定">${body}${w >= 640 ? `<span>${escHtml(t('fsp.c02.clearShort'))}</span>` : ''}<em>×</em></button>`;
      }
      const perH = P.length > 1 && w >= 400 && !(lk && w < 520) ? `<span class="per"><b>${per}R</b>${escHtml(t('fsp.c03.perBar'))}</span>` : '';
      const mode = `<div class="mode" role="group">` +
        [['layer', shortL ? t('fsp.c03.modeLayerShort') : t('fsp.c03.modeLayer')], ['rw', shortL ? t('fsp.c03.modeRwShort') : t('fsp.c03.modeRw')]]
          .map(([k, l]) => `<button type="button" data-m="${k}" aria-pressed="${m === k}">${escHtml(l)}</button>`).join('') + `</div>`;
      return `<div class="hd fsp-h" data-fsp-drag="trend-pulse"><span class="st fsp-t"><i class="dot ${dotCls()}"></i>${escHtml(t('fsp.c03.title'))}</span>${tier === 'C' && lk ? '' : `<span class="tier">${tier}</span>`}${mode}<span class="sp-f"></span>${perH}${lk}` +
        `<button type="button" class="ib" data-a="fold" aria-label="${escHtml(t('fsp.c01.foldAria'))}">${IC02.fold}</button>` +
        `<button type="button" class="ib" data-a="fs" aria-label="${escHtml(tier === 'FS' ? t('fsp.c01.fsExitAria') : t('fsp.c01.fsEnterAria'))}">${tier === 'FS' ? IC02.fsx : IC02.fs}</button></div>`;
    }

    function legendHTML() {
      const L = subset();
      const last = L.length ? L[L.length - 1] : null;
      return `<div class="lg${st.cat ? ' lock' : ''}" role="group">` + CATS.map((k) =>
        `<button type="button" class="lgi fsp-catpill" data-cat="${k.k}" aria-pressed="${st.cat === k.k}"><i style="--c:var(${k.v})"></i>${escHtml(k.l)}${last ? `<b>${tk(last.cat[k.k] || 0)}</b>` : ''}</button>`).join('') + `</div>`;
    }

    function trendHTML(w, h, tier) {
      let stCss = '';
      if (tier === 'XL' || tier === 'FS') {
        const rest = h - 2 - 32 - (showLegend(tier) ? 24 : 0);
        stCss = ` style="height:${tier === 'FS' ? Math.round(clamp(rest * 0.41, 190, 250)) : Math.round(clamp(rest * 0.5, 132, 176))}px"`;
      }
      const sh = w < 420;
      const limTxt = tkAx(LIMIT());
      const ax = pool().length && !st.cat
        ? `<div class="ax" role="group">` +
          [['auto', sh ? t('fsp.c03.axAutoShort') : t('fsp.c03.axAuto')], ['full', sh ? t('fsp.c03.axFullShort', { lim: limTxt }) : t('fsp.c03.axFull', { lim: limTxt })]]
            .map(([k, l]) => `<button type="button" data-ax="${k}" aria-pressed="${st.yAxis === k}">${escHtml(l)}</button>`).join('') + `</div>`
        : '';
      const emp = pool().length ? '' : `<div class="emp-o"><b>${escHtml(t('fsp.c03.emptyTitle'))}</b><p>${escHtml(t('fsp.c03.emptyDesc'))}</p></div>`;
      return `<div class="tr-w${stCss ? ' fix' : ''}"${stCss}><canvas data-tr data-fsp-v="trend"${st.ptrFocus ? ' class="pf"' : ''} tabindex="0" aria-label="${escHtml(t('fsp.c03.title'))}"></canvas>${ax}${emp}</div>`;
    }

    const GCOLS = [
      { k: 'n', l: t('fsp.c02.colReq'), al: 'l', cls: 'c-n', v: (r) => r.n,
        h: (r) => `<span class="sk" style="--c:var(--lv${stageOfPct(r.ctx / LIMIT())})"></span>R${r.n}` },
      { k: 'step', l: t('fsp.c02.colStep'), v: (r) => r.step, h: (r) => `S${r.step}` },
      { k: 'reason', l: '原因', al: 'l', v: (r) => (REASON[r.reason] || REASON.inc)[0], h: (r) => tagChip(...(REASON[r.reason] || REASON.inc), false) },
      { k: 'fresh', l: '新增输入', cls: 'c-v', v: (r) => r.fresh, h: (r) => '+' + tk(r.fresh) },
      { k: 'ctx', l: '总上下文', v: (r) => r.ctx, h: (r) => `${tk(r.ctx)} <span class="mu">${pctS(r.ctx / LIMIT())}</span>` },
      { k: 'ttft', l: t('fsp.c02.colTtft'), v: (r) => (r.ttft == null ? -1 : r.ttft),
        h: (r) => (r.ttft == null ? '<span class="mu">—</span>' : r.ttft > 6 ? `<span class="wa">${sec(r.ttft)}</span>` : sec(r.ttft)) }
    ];

    function ledgerHTML(h, tier) {
      const L = subset().filter((r) => !r.live);
      const lim = Math.max(tier === 'FS' ? 24 : 12, Math.ceil((h * 0.45) / 19));
      const top = [...L].sort((a, b) => b.fresh - a.fresh).slice(0, lim);
      const col = GCOLS.find((x) => x.k === st.sortG.k) || GCOLS[3];
      const d = st.sortG.d;
      top.sort((x, y) => {
        const a = col.v(x);
        const b = col.v(y);
        return (a < b ? -1 : a > b ? 1 : 0) * d || (y.fresh - x.fresh);
      });
      const th = GCOLS.map((k) => {
        const on = st.sortG.k === k.k;
        return `<th class="${k.al || ''}" data-k="${k.k}"${on ? ` aria-sort="${d < 0 ? 'descending' : 'ascending'}"` : ''}><button type="button">${escHtml(k.l)}${on ? `<u>${d < 0 ? '↓' : '↑'}</u>` : ''}</button></th>`;
      }).join('');
      const body = top.length
        ? top.map((r) => `<tr class="r${st.sel === r.n ? ' sel' : ''}" data-n="${r.n}" tabindex="0" aria-selected="${st.sel === r.n}">${GCOLS.map((k) => `<td class="${k.al || ''} ${k.cls || ''}">${k.h(r)}</td>`).join('')}</tr>`).join('')
        : `<tr class="none"><td colspan="6">${pool().length ? '该区间没有已完成的请求' : '暂无请求'}</td></tr>`;
      const sub = st.range ? `R${st.range.a}–R${st.range.b} · ${L.length} 次` : `全会话 ${L.length} 次`;
      const left = `<div class="pane"><div class="phdr">${escHtml(t('fsp.c03.topGrowTitle'))}<span>${sub} · 取新增输入前 ${Math.min(lim, L.length)}</span></div>` +
        `<div class="tb"><table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div></div>`;
      const a0 = L[0];
      const a1 = L[L.length - 1];
      const rows = a1 ? CATS.map((k) => {
        const v = a1.cat[k.k] || 0;
        const dv = v - ((a0 && a0.cat[k.k]) || 0);
        const on = st.cat === k.k;
        return `<tr class="r${on ? ' sel' : ''}${st.cat && !on ? ' dim' : ''}" data-cat="${k.k}" tabindex="0" aria-selected="${on}"><td class="l"><span class="cd" style="--c:var(${k.v})"></span>${escHtml(k.l)}</td><td class="l mu">${escHtml(k.res ? t('fsp.c01.resident') : t('fsp.c01.dynamic'))}</td><td class="c-v">${tk(v)}</td><td>${pctS(v / Math.max(1, a1.ctx))}</td><td class="${dv > 500 ? 'up' : 'mu'}">${L.length > 1 ? sgn(dv) : '—'}</td></tr>`;
      }).join('') : `<tr class="none"><td colspan="5">暂无构成数据</td></tr>`;
      let ms = '';
      if (h >= 480) {
        const evs = st.norm.events.filter((e) => !st.range || (e.n >= st.range.a && e.n <= st.range.b)).slice(0, 10);
        ms = `<div class="ms-h">${escHtml(t('fsp.c03.msTitle'))}<span>${evs.length ? `最近 ${evs.length} 条` : '0 条'}</span></div>` +
          `<table class="ms"><tbody>` +
          (evs.length ? evs.map((e) => `<tr class="r${st.sel === e.n ? ' sel' : ''}" data-n="${e.n}" tabindex="0" aria-selected="${st.sel === e.n}"><td class="l mu">S${e.step}</td><td class="l">${tagChip(...(EVT[e.type] || EVT.trim), false)}</td><td class="l ev">${escHtml(e.l)}</td><td class="${e.d < 0 ? 'up' : 'wa'}">${sgn(e.d)}</td></tr>`).join('')
            : `<tr class="none"><td colspan="4">该区间没有压缩、裁剪或断缓事件</td></tr>`) + `</tbody></table>`;
      }
      const right = `<div class="pane"><div class="phdr">${escHtml(t('fsp.c03.layerTitle'))}<span>${a1 ? (st.range ? `区间末 R${a1.n} · ${tk(a1.ctx)}` : `最新 R${a1.n} · ${tk(a1.ctx)}`) : '—'}</span></div>` +
        `<div class="tb"><table><thead><tr><th class="l">类别</th><th class="l">属性</th><th>占用</th><th>占比</th><th>${st.range ? '区间增长' : `较 R${a0 ? a0.n : 1}`}</th></tr></thead><tbody>${rows}</tbody></table>${ms}</div></div>`;
      return `<div class="ldg">${left}${right}</div>`;
    }

    function xsHTML(w) {
      const P = pool();
      const n = P.length;
      const fc = forecast();
      const last = n ? P[n - 1] : null;
      const f = last ? last.ctx / LIMIT() : 0;
      const s = stageOfPct(f);
      const nb = Math.min(28, n);
      const pk = Array.from({ length: nb }, (_, j) => Math.max(...P.slice(Math.floor((j * n) / nb), Math.max(Math.floor((j * n) / nb) + 1, Math.floor(((j + 1) * n) / nb))).map((r) => r.ctx)));
      const AX = yAxisOf(pk, false);
      const bars = pk.map((v) => {
        const m = v / LIMIT();
        const ss = stageOfPct(m);
        const hf = (v - AX.yMin) / Math.max(1, AX.yMax - AX.yMin);
        return `<i style="height:${Math.max(10, Math.round(hf * 100))}%;--c:${ss >= 3 ? `var(--lv${ss})` : 'var(--t3)'}"></i>`;
      }).join('');
      const lng = w >= 520;
      const fcT = fc.ok ? (fc.rem > 60 ? (lng ? '预计 >60 轮触及压缩' : '>60 轮压缩') : (lng ? `预计 ≈${fc.rem} 轮触及压缩` : `≈${fc.rem} 轮压缩`)) : '';
      return `<span class="st"><i class="dot ${dotCls()}"></i>${escHtml(t('fsp.c03.title'))}</span>${n ? `<span class="xs-sp" aria-hidden="true">${bars}</span>` : ''}` +
        `<span class="xs-m">${n ? `<b>${tk(last.ctx)}</b>/ ${tk(LIMIT())}<span>·</span><b class="${s >= 4 ? 'bad' : s === 3 ? 'wa' : ''}">${pctS(f)}</b>${w >= 400 && fcT ? `<span>·</span>${fc.rem < 10 ? `<b class="wa">${fcT}</b>` : fcT}` : ''}` : '暂无请求 · 发送提示词后开始绘制'}</span>` +
        `<span class="sp-f"></span><button type="button" class="ib" data-a="unfold" aria-label="${escHtml(t('fsp.c01.unfoldAria'))}">${IC02.unfold}</button>`;
    }

    const barCenter = (b) => b.x + b.w / 2;
    const canvasX = (G, rect, clientX) => (clientX - rect.left) * (G.W / Math.max(1, rect.width));
    function nearestGroup(G, xx) {
      const bars = G.bars;
      let lo = 0;
      let hi = bars.length - 1;
      while (lo < hi) {
        const k = (lo + hi) >> 1;
        if (xx < (barCenter(bars[k]) + barCenter(bars[k + 1])) / 2) hi = k;
        else lo = k + 1;
      }
      return lo;
    }
    const brushGroups = (G, B) => [nearestGroup(G, Math.min(B.xa, B.xb)), nearestGroup(G, Math.max(B.xa, B.xb))];
    function groupAt(clientX) {
      const cv = cardEl.querySelector('canvas[data-tr]');
      const G = st.pg;
      if (!cv || !G || !G.bars.length) return -1;
      const xx = canvasX(G, cv.getBoundingClientRect(), clientX);
      return xx < G.x0 || xx >= G.x0 + G.pw ? -1 : nearestGroup(G, xx);
    }

    function drawForecast(x, g, G, Yc, big) {
      const fx = G.x0 + G.pw + 6;
      const fw = G.W - fx - 4;
      const cx = fx + fw / 2;
      const fc = forecast();
      G.fc = { rem: fc.rem, avgGrow: Math.round(fc.avg), cur: Math.round(fc.cur), steps: 0, x: fx, w: fw };
      x.fillStyle = g('--track') || 'rgba(255,255,255,0.055)';
      x.beginPath();
      x.roundRect(fx, G.yLim, fw, G.yb - G.yLim, 3);
      x.fill();
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      if (fc.ok) {
        const nb = Math.min(fc.rem, 6);
        const pbw = Math.floor((fw - 4) / 6);
        const warn = fc.rem < 10;
        const col = warn ? (g('--lv3') || '#E0A028') : (g('--t2') || '#A6A7AE');
        x.strokeStyle = col;
        x.lineWidth = 1;
        x.globalAlpha = 0.75;
        x.setLineDash([2, 2]);
        for (let i = 0; i < nb; i++) {
          const yy = Math.round(Yc(Math.min(THR(), fc.cur + fc.avg * (i + 1))));
          x.strokeRect(fx + 2 + i * pbw + 0.5, yy + 0.5, Math.max(2, pbw - 3), Math.max(1, G.yb - yy - 1));
        }
        x.setLineDash([]);
        x.globalAlpha = 1;
        G.fc.steps = nb;
        x.font = `450 10px ${FF}`;
        x.fillStyle = warn ? (g('--lv3') || '#E0A028') : (g('--t2') || '#A6A7AE');
        x.fillText(fc.rem > 60 ? t('fsp.c03.fcMore60') : fc.rem === 0 ? t('fsp.c03.fcSoon') : t('fsp.c03.fcEst', { n: fc.rem }), cx, G.tY - G.TT / 2);
        x.font = `400 9.5px ${FF}`;
        x.fillStyle = g('--t3') || '#6F7079';
        x.fillText(t('fsp.c03.fcTouch'), cx, G.oY - G.OT / 2);
      } else {
        x.font = `400 9.5px ${FF}`;
        x.fillStyle = g('--t3') || '#6F7079';
        x.fillText(t('fsp.c03.fcMargin'), cx, G.tY - G.TT / 2);
        x.fillText(done().length < 2 ? t('fsp.c03.fcNeedMore') : t('fsp.c03.fcFlat'), cx, G.oY - G.OT / 2);
      }
      if (big) {
        x.font = `400 9.5px ${FF}`;
        x.textBaseline = 'alphabetic';
        x.fillStyle = g('--t3') || '#6F7079';
        x.fillText('Forecast', cx, G.H - 3);
      }
    }

    function drawTrend() {
      const cv = cardEl.querySelector('canvas[data-tr]');
      st.pg = null;
      if (!cv) return;
      const shared = st.sharedCss;
      let W = 0, H = 0;
      if (shared && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW;
        H = cv._fspCssH;
      } else {
        W = cv.clientWidth;
        H = cv.clientHeight;
        if (W > 0 && H > 0) { cv._fspCssW = W; cv._fspCssH = H; }
      }
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      if (!W || !H) return;
      const axEl03 = cardEl.querySelector('.ax');
      let axRel = shared ? cv._fspAx03Rel : null;
      if (!axRel && !shared && axEl03 && typeof cv.getBoundingClientRect === 'function' && typeof axEl03.getBoundingClientRect === 'function') {
        const cvR03 = cv.getBoundingClientRect();
        const axRct03 = axEl03.getBoundingClientRect();
        axRel = {
          localLeft: axRct03.left - cvR03.left,
          relTop: axRct03.top - cvR03.top,
          relBottom: axRct03.bottom - cvR03.top,
          width: axRct03.width,
          cvWidth: cvR03.width
        };
        cv._fspAx03Rel = axRel;
      }
      let g;
      if (shared) {
        g = (k) => shared.get(k);
      } else {
        const cs = getComputedStyle(cardEl);
        const varCache = Object.create(null);
        const varKeys = ['--track', '--line', '--line-2', '--sel', '--t1', '--t2', '--t3', '--lv1', '--lv2', '--lv3', '--lv4', '--c-inj', '--c-msg', ...CATS.map((c) => c.v)];
        for (const k of varKeys) varCache[k] = cs.getPropertyValue(k).trim();
        g = (k) => (k in varCache ? varCache[k] : cs.getPropertyValue(k).trim());
      }
      const nextW = Math.round(W * dpr);
      const nextH = Math.round(H * dpr);
      if (cv.width !== nextW || cv.height !== nextH) {
        cv.width = nextW;
        cv.height = nextH;
      }
      const x = cv.getContext('2d');
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, W, H);
      const { nar, x0: baseX0, FW } = dims(W);
      const big = H >= 170;
      const P = pool();
      const n = P.length;
      const TT = big ? 18 : 12;
      const OT = big ? 17 : 11;
      const axR = big ? 12 : 0;
      const curMode = modeOf(st.tier);
      const singleDimKey = st.cat && curMode === 'layer' ? st.cat : null;
      const hmRef03 = st.opts.hostMatchedReqNums;
      const trendCacheKey = `${W}|${H}|${st.tier}|${curMode}|${st.yAxis}|${singleDimKey || ''}|${st.range ? `${st.range.a}-${st.range.b}` : ''}|${st.sel ?? ''}|${st.hov}|${hmRef03 ? hmRef03.size : -1}|${n}|${st.opts.lang || ''}`;
      const cachedTGeo = st._trendGeomCache;
      const hitTrendCache = Boolean(
        cachedTGeo
        && cachedTGeo.normRef === st.norm
        && cachedTGeo.hmRef === hmRef03
        && cachedTGeo.key === trendCacheKey
        && !(st.brush && st.brush.moved)
      );

      let x0, pw, per, gN, peaks, AX, hasComp, summaryRowH, yLim, oY, tY, yb, H1, span, yThr, yHalf, single, stW, bw, bars, ba, bb, hk, sk, selBox, hoverBox, rangeBox, compBars, denseComp3, triTop3, bandY, placed3, tickYs;
      const getAxSafeRight = (bandCenterY) => {
        let maxR = x0 + pw - 2;
        if (axRel) {
          const axOverlaps = axRel.relTop < bandCenterY + 6 && axRel.relBottom > bandCenterY - 6;
          if (axRel.width > 0 && axRel.cvWidth > 0 && axOverlaps && axRel.localLeft > x0 + 36) {
            maxR = Math.min(maxR, Math.floor(axRel.localLeft) - 6);
          }
        }
        return maxR;
      };

      if (hitTrendCache) {
        ({
          x0, pw, per, gN, peaks, AX, hasComp, summaryRowH, yLim, oY, tY, yb, H1, span, yThr, yHalf,
          single, stW, bw, bars, ba, bb, hk, sk, selBox, hoverBox, rangeBox,
          compBars, denseComp3, triTop3, bandY, placed3, tickYs
        } = cachedTGeo);
      } else {
        x.font = '10px "Cascadia Mono", Consolas, monospace';
        const ttftLabelW = Math.ceil(x.measureText(t('fsp.col.ttft') || 'TTFT').width || 0);
        x0 = Math.max(baseX0, ttftLabelW + 14);
        pw = Math.max(40, W - x0 - FW - (FW ? 4 : 10));
        ({ per, gN } = grouping(n, pw));
        peaks = new Array(gN);
        const mainVals = new Array(gN);
        for (let k = 0; k < gN; k++) {
          const i0 = k * per;
          const i1 = Math.min(n, i0 + per);
          let best = P[i0];
          let bv = singleDimKey ? (best.cat[singleDimKey] || 0) : best.ctx;
          for (let j = i0 + 1; j < i1; j++) {
            const r = P[j];
            const rv = singleDimKey ? (r.cat[singleDimKey] || 0) : r.ctx;
            if (rv > bv) { best = r; bv = rv; }
          }
          peaks[k] = best;
          mainVals[k] = bv;
        }
        AX = yAxisOf(mainVals, Boolean(singleDimKey));
        hasComp = Boolean(!singleDimKey && n > 0 && P.some((r) => r.comp));
        summaryRowH = !AX.full && n ? 18 : 0;
        yLim = !n ? 9 : (AX.full ? (hasComp ? 24 : 21) : (hasComp ? 36 : 21));
        oY = H - 4 - axR;
        tY = oY - OT - 6;
        yb = tY - TT - 9;
        H1 = Math.max(24, yb - yLim);
        span = Math.max(1, AX.yMax - AX.yMin);
        const YcLocal = (v) => yb - clamp((v - AX.yMin) / span, 0, 1) * H1;
        yThr = Math.round(YcLocal(THR()));
        yHalf = Math.round(YcLocal(LIMIT() / 2));
        tickYs = [];
        if (!AX.full) {
          const ts = stepCeil(span / 3.2);
          for (let tv = Math.floor(AX.yMin / ts) * ts + ts; tv < AX.yMax; tv += ts) {
            const yy = Math.round(YcLocal(tv));
            if (yy - yLim < 6 || yb - yy < 11) continue;
            tickYs.push({ y: yy, label: tkAx(tv) });
          }
        }
        single = n === 1;
        stW = 0;
        let pad = 0;
        if (single) bw = Math.min(44, Math.max(20, Math.round(pw * 0.14)));
        else if (n > 0) {
          stW = pw / gN;
          bw = clamp(Math.floor(stW * 0.78), 2, Math.min(14, Math.max(2, Math.floor(stW) - 1)));
          pad = (stW - bw) / 2;
        } else {
          bw = 2;
        }
        bars = [];
        if (n > 0) {
          const tVals = [];
          const oVals = [];
          for (let k = 0; k < gN; k++) {
            const q = peaks[k];
            if (q.ttft > 0) tVals.push(q.ttft);
            const ot = q.out + q.think;
            if (ot > 0) oVals.push(ot);
          }
          const tRef = softRef(tVals);
          const oRef = softRef(oVals);
          bars = new Array(gN);
          for (let k = 0; k < gN; k++) {
            const i0 = k * per;
            const i1 = Math.min(n, i0 + per);
            const q = peaks[k];
            const vMain = singleDimKey ? (q.cat[singleDimKey] || 0) : q.ctx;
            const bx = single ? Math.round(x0 + Math.min(28, Math.max(8, (pw - bw) * 0.12))) : Math.round(x0 + k * stW + pad);
            const h = Math.min(H1, Math.max(2, Math.round(((vMain - AX.yMin) / span) * H1)));
            const topY = yb - h;
            const ttH = q.ttft ? Math.max(1, Math.round(softFill(q.ttft, tRef) * TT)) : 0;
            const ot = q.out + q.think;
            const oH = ot > 0 ? Math.max(1, Math.round(softFill(ot, oRef) * OT)) : 0;
            const thH = ot > 0 ? Math.round((oH * q.think) / ot) : 0;
            let live = false;
            const slComps = [];
            for (let j = i0; j < i1; j++) {
              const rr = P[j];
              if (rr.live) live = true;
              if (rr.comp) slComps.push({ r: rr, prev: j > 0 ? P[j - 1] : null });
            }
            bars[k] = {
              k, x: bx, w: bw, topY, botY: yb, h, ttY: tY - ttH, ttH, oTop: oY - oH, oH, thH,
              q, a: P[i0].n, b: P[i1 - 1].n, live,
              comp: slComps.length ? slComps[slComps.length - 1].r : null,
              comps: slComps
            };
          }
        }
        const tempG = { W, H, x0, pw, st: stW, per, gN, bars };
        const B = st.brush;
        ba = -1;
        bb = -1;
        if (B && B.moved && bars.length) [ba, bb] = brushGroups(tempG, B);
        else if (st.range && bars.length) {
          ba = clamp(Math.floor((st.range.a - 1) / per), 0, gN - 1);
          bb = clamp(Math.floor((st.range.b - 1) / per), 0, gN - 1);
        }
        hk = st.hov;
        sk = st.sel != null && st.sel <= n ? Math.floor((st.sel - 1) / per) : -1;
        const outline = (b) => (b ? { x: b.x - 0.5, y: b.topY - 0.5, w: b.w + 1, h: b.h + 1 } : null);
        selBox = outline(bars[sk]);
        hoverBox = outline(bars[hk]);
        rangeBox = null;
        if (ba >= 0 && bars.length) {
          const first = bars[ba];
          const last = bars[bb];
          const prev = bars[ba - 1];
          const next = bars[bb + 1];
          const left = first.x;
          const right = last.x + last.w;
          const x1 = left - (prev ? Math.min(1.5, (left - prev.x - prev.w) / 2) : 1.5);
          const x2 = right + (next ? Math.min(1.5, (next.x - right) / 2) : 1.5);
          let y1 = Infinity;
          for (let k = ba; k <= bb; k++) if (bars[k].topY < y1) y1 = bars[k].topY;
          y1 = Math.max(1, y1 - 2);
          rangeBox = { x: x1, y: y1, w: x2 - x1, h: yb + 2 - y1 };
        }
        compBars = !singleDimKey ? bars.filter((b) => b.comps && b.comps.length) : [];
        const totalComp3 = compBars.reduce((acc, b) => acc + b.comps.length, 0);
        denseComp3 = compBars.length >= 4 || (compBars.length > 1 && pw / compBars.length < 78);
        triTop3 = yLim - 4.5;
        bandY = AX.full ? Math.round((triTop3 - 1) / 2) : Math.round(summaryRowH + (triTop3 - summaryRowH) / 2);
        placed3 = [];
        if (compBars.length) {
          const maxCompRight = getAxSafeRight(bandY);
          const compPrefix3 = __AG_TR__(st.opts.lang, '\u538b\u7f29 R', '\u58d3\u7e2e R', 'Compact R');
          const compBadgePrefix3 = __AG_TR__(st.opts.lang, '\u538b\u7f29 \u00d7', '\u58d3\u7e2e \u00d7', 'Compact \u00d7');
          const items3 = compBars.map((b) => {
            const rep = b.comps[b.comps.length - 1];
            const r = rep.r;
            const prev = rep.prev;
            const xx = b.x - 1 + 0.5;
            const suffix = b.comps.length > 1 ? `\u00d7${b.comps.length}` : '';
            const longLabel = prev
              ? `${compPrefix3}${r.n}${suffix} \u00b7 ${tk(prev.ctx)}\u2192${tk(r.ctx)}`
              : `${compPrefix3}${r.n}${suffix} \u00b7 \u2192${tk(r.ctx)}`;
            const midLabel = `${compPrefix3}${r.n}${suffix}`;
            const shortLabel = `R${r.n}${suffix}`;
            return {
              anchorX: xx,
              count: b.comps.length,
              candidates: denseComp3 ? [shortLabel] : (big ? [longLabel, midLabel, shortLabel] : [midLabel, shortLabel])
            };
          });
          const badgeTxt = `${compBadgePrefix3}${totalComp3}`;
          x.font = `450 9px ${FF}`;
          placed3 = layoutCompactionBandLabels({
            items: items3,
            minX: x0,
            maxX: maxCompRight,
            minGap: 8,
            measureWidth: (s) => x.measureText(s).width,
            summaryText: badgeTxt,
            compactSummaryText: `\u00d7${totalComp3}`
          });
        }
        if (!(st.brush && st.brush.moved)) {
          st._trendGeomCache = {
            normRef: st.norm, hmRef: hmRef03, key: trendCacheKey,
            x0, pw, per, gN, peaks, AX, hasComp, summaryRowH, yLim, oY, tY, yb, H1, span, yThr, yHalf,
            single, stW, bw, bars, ba, bb, hk, sk, selBox, hoverBox, rangeBox,
            compBars, denseComp3, triTop3, bandY, placed3, tickYs
          };
        }
      }

      if (!shared) {
        cv._axisLeft = x0;
        cv._trendAxisTopTok = AX.yMax;
        cv._trendSoloCat = singleDimKey || null;
        cv._brush = { kind: 'req', x0, pw, st: Math.max(1, pw / Math.max(1, gN)), per, nMin: P[0]?.n || 1, nMax: P[P.length - 1]?.n || n };
        if (cv.style.cursor !== 'grab') cv.style.cursor = 'grab';
      }
      const Yc = (v) => yb - clamp((v - AX.yMin) / span, 0, 1) * H1;
      const hline = (y, col, dash, a = 1, x1 = x0, x2 = W - 2) => {
        x.strokeStyle = col;
        x.globalAlpha = a;
        x.lineWidth = 1;
        x.setLineDash(dash || []);
        x.beginPath();
        x.moveTo(x1, y + 0.5);
        x.lineTo(x2, y + 0.5);
        x.stroke();
        x.setLineDash([]);
        x.globalAlpha = 1;
      };

      const colT1 = g('--t1') || '#ECECEF';
      const colT2 = g('--t2') || '#A6A7AE';
      const colT3 = g('--t3') || '#6F7079';
      const colLine = g('--line') || 'rgba(255,255,255,0.065)';
      const colLine2 = g('--line-2') || 'rgba(255,255,255,0.115)';
      const colLv4 = g('--lv4') || '#E5534B';

      x.font = `400 9.5px ${FF}`;
      x.textAlign = 'right';
      if (AX.full) {
        hline(yLim, colT3, [3, 3], 0.7);
        hline(yThr, colLv4, [4, 3], 0.6);
        hline(yHalf, colLine);
        hline(yb, colLine2);
        x.textBaseline = 'alphabetic';
        x.fillStyle = colT2;
        x.fillText(tk(LIMIT()), x0 - 6, yLim + 3);
        x.textBaseline = 'top';
        x.fillStyle = colLv4;
        x.fillText(nar ? tk(THR()) : `${tk(THR())} (97%)`, x0 - 6, yThr + 3);
        x.textBaseline = 'middle';
        x.fillStyle = colT3;
        x.fillText(tk(LIMIT() / 2), x0 - 6, yHalf + 0.5);
        x.fillText('0', x0 - 6, yb);
      } else {
        x.textBaseline = 'middle';
        x.fillStyle = colT3;
        for (let i = 0; i < tickYs.length; i++) {
          const tkItem = tickYs[i];
          hline(tkItem.y, colLine, null, 1, x0, x0 + pw);
          x.fillStyle = colT3;
          x.fillText(tkItem.label, x0 - 6, tkItem.y + 0.5);
        }
        hline(yb, colLine2);
        if (AX.yMin > 0) {
          x.fillStyle = colT3;
          x.fillText(tkAx(AX.yMin), x0 - 12, yb + 0.5);
          x.strokeStyle = colT2;
          x.lineWidth = 1;
          x.beginPath();
          [0, 3].forEach((d) => { x.moveTo(x0 - 8.5 + d, yb + 2.5); x.lineTo(x0 - 6.5 + d, yb - 1.5); });
          x.stroke();
        } else {
          x.fillStyle = colT3;
          x.fillText('0', x0 - 6, yb + 0.5);
        }
        if (n) {
          const ty = summaryRowH ? Math.round(summaryRowH / 2) + 0.5 : Math.round(yLim / 2) + 0.5;
          const sumMaxR = getAxSafeRight(ty);
          if (singleDimKey) {
            const cat = CAT[singleDimKey];
            const col = g(cat.v) || '#338CED';
            x.fillStyle = col;
            x.fillRect(x0, ty - 3.5, 7, 7);
            x.textAlign = 'left';
            x.fillStyle = colT2;
            let dimTxt = String(t('fsp.c03.focusDimSummary', { name: cat.l, peak: tk(AX.dataMax) }) || '');
            const dimAvailW = Math.max(24, sumMaxR - (x0 + 12));
            if (x.measureText(dimTxt).width > dimAvailW) {
              while (dimTxt.length > 2 && x.measureText(dimTxt + '…').width > dimAvailW) dimTxt = dimTxt.slice(0, -1);
              dimTxt += '…';
            }
            x.fillText(dimTxt, x0 + 12, ty);
            x.textAlign = 'right';
          } else {
            const cur = P[n - 1].ctx;
            const parts = nar
              ? [[t('fsp.c03.distCompactShort'), '--t3'], [tk(THR()), '--lv4'], [t('fsp.c03.distRemain'), '--t3'], [tk(Math.max(0, THR() - cur)), '--t1']]
              : [[t('fsp.c03.distCompact'), '--t3'], [tk(THR()), '--lv4'], [t('fsp.c03.distRemain'), '--t3'], [tk(Math.max(0, THR() - cur)), '--t1']];
            hline(ty - 0.5, colLv4, [2, 2], 0.75, x0, x0 + 9);
            x.textAlign = 'left';
            let txPos = x0 + 14;
            for (const [rawSeg, v] of parts) {
              const seg = String(rawSeg || '');
              const remW = sumMaxR - txPos;
              if (remW <= 8) break;
              let drawSeg = seg;
              const segW = x.measureText(drawSeg).width;
              if (segW > remW) {
                while (drawSeg.length > 1 && x.measureText(drawSeg + '…').width > remW) drawSeg = drawSeg.slice(0, -1);
                x.fillStyle = g(v) || colT2;
                x.fillText(drawSeg + '…', txPos, ty);
                break;
              }
              x.fillStyle = g(v) || colT2;
              x.fillText(drawSeg, txPos, ty);
              txPos += segW;
            }
            x.textAlign = 'right';
          }
        }
      }
      x.textBaseline = 'middle';
      x.fillStyle = colT2;
      x.fillText(t('fsp.c03.trackTtft'), x0 - 6, tY - TT / 2);
      x.fillText(t('fsp.c03.trackOut'), x0 - 6, oY - OT / 2);
      hline(tY, colLine, null, 1, x0, x0 + pw);
      hline(oY, colLine, null, 1, x0, x0 + pw);

      const G = (st.pg = { W, H, x0, pw, FW, yLim, yb, H1, tY, oY, TT, OT, yThr, ax: AX, per, gN, st: stW, bars, selBox, hoverBox, rangeBox, ba, bb, sk, hk, fc: null, singleDimKey });
      if (FW && !singleDimKey) drawForecast(x, g, G, Yc, big);
      if (!n) {
        if (!shared) { cv._trendAxisLabels = []; cv._singleReqGeom = null; }
        return;
      }

      if (!shared) {
        let nonZero = 0;
        for (let i = 0; i < bars.length; i++) if (bars[i].h > 0) nonZero += 1;
        cv._trendBarStats = { totalBars: bars.length, nonZeroBars: nonZero, growComplete: true };
      }

      if (rangeBox) {
        x.beginPath();
        x.roundRect(rangeBox.x, rangeBox.y, rangeBox.w, rangeBox.h, 2);
        x.fillStyle = g('--sel') || 'rgba(255,255,255,0.06)';
        x.fill();
      }
      if (single) {
        const b = bars[0];
        const x1 = b.x + b.w;
        const x2 = x0 + pw;
        const lv = g('--lv1') || '#338CED';
        const gr = x.createLinearGradient(x1, 0, x2, 0);
        gr.addColorStop(0, hexRgba(lv, 0.13));
        gr.addColorStop(1, hexRgba(lv, 0.02));
        x.fillStyle = gr;
        x.fillRect(x1, b.topY, x2 - x1, yb - b.topY);
        hline(b.topY, lv, [3, 3], 0.5, x1, x2);
        x.textAlign = 'left';
        x.textBaseline = 'alphabetic';
        x.fillStyle = colT2;
        x.fillText(`R${b.q.n} · ${tk(b.q.ctx)} · ${pctS(b.q.ctx / LIMIT())}`, x1 + 8, b.topY - 5);
      }
      const layer = curMode === 'layer';
      const breath = 0.55 + 0.45 * Math.abs(Math.sin(Date.now() / 480));
      const CC = Object.fromEntries(CATS.map((k) => [k.k, g(k.v) || '#338CED']));
      const cFresh = g('--lv1') || '#338CED';
      const cCache = g('--lv2') || '#00A888';
      const cTT = g('--c-inj') || '#8A8A94';
      const cTTw = g('--lv3') || '#E0A028';
      const cOut = g('--c-msg') || '#338CED';

      for (let k = 0; k < bars.length; k++) {
        const b = bars[k];
        const inR = ba < 0 || (k >= ba && k <= bb);
        const q = b.q;
        let a = inR || k === sk ? 1 : 0.22;
        if (hk >= 0 && k !== hk && k !== sk && a === 1) a = 0.6;
        if (b.live) a *= breath;
        if (singleDimKey) {
          x.globalAlpha = a;
          x.fillStyle = CC[singleDimKey];
          x.fillRect(b.x, b.topY, b.w, b.h);
        } else if (layer) {
          let acc = 0;
          let yPrev = yb;
          for (let si = 0; si < STACK.length; si++) {
            const key = STACK[si];
            acc += q.cat[key] || 0;
            const yTop = key === 'msg' ? b.topY : yb - Math.round(b.h * Math.min(1, acc / Math.max(1, q.ctx)));
            if (yPrev - yTop > 0) {
              x.globalAlpha = a;
              x.fillStyle = CC[key];
              x.fillRect(b.x, yTop, b.w, yPrev - yTop);
            }
            yPrev = Math.min(yPrev, yTop);
          }
        } else {
          const hn = clamp(Math.round((q.fresh / Math.max(1, q.ctx)) * b.h), 1, b.h);
          x.globalAlpha = a;
          x.fillStyle = cCache;
          x.fillRect(b.x, b.topY, b.w, b.h - hn);
          x.fillStyle = cFresh;
          x.fillRect(b.x, yb - hn, b.w, hn);
        }
        const sa = k === hk || k === sk ? 1 : 0.78;
        x.globalAlpha = a * sa;
        if (b.ttH) { x.fillStyle = q.ttft > 6 ? cTTw : cTT; x.fillRect(b.x, b.ttY, b.w, b.ttH); }
        if (b.oH) {
          const oh = b.oH - b.thH;
          x.fillStyle = cOut;
          if (oh > 0) x.fillRect(b.x, oY - oh, b.w, oh);
          if (b.thH) { x.globalAlpha = a * sa * 0.42; x.fillRect(b.x, b.oTop, b.w, b.thH); }
        }
      }
      x.globalAlpha = 1;
      const trendCompLabels = [];
      if (compBars.length) {
        for (let i = 0; i < compBars.length; i++) {
          const b = compBars[i];
          const xx = b.x - 1 + 0.5;
          x.strokeStyle = colT1;
          x.globalAlpha = denseComp3 ? 0.34 : 0.58;
          x.setLineDash([2, 2]);
          x.beginPath();
          x.moveTo(xx, yLim);
          x.lineTo(xx, yb);
          x.stroke();
          x.setLineDash([]);
          x.fillStyle = colT2;
          x.globalAlpha = denseComp3 ? 0.78 : 0.94;
          x.beginPath();
          x.moveTo(xx, yLim - 0.5);
          x.lineTo(xx - 2.5, triTop3);
          x.lineTo(xx + 2.5, triTop3);
          x.closePath();
          x.fill();
          x.globalAlpha = 1;
        }
        for (let i = 0; i < placed3.length; i++) {
          const p = placed3[i];
          x.font = p.isSummary ? `450 9px ${FF}` : `400 9px ${FF}`;
          x.textAlign = p.align;
          x.textBaseline = 'middle';
          x.fillStyle = p.isSummary ? colT3 : colT2;
          x.fillText(p.text, p.drawX, bandY);
          if (!shared) {
            trendCompLabels.push({
              x1: p.x1,
              x2: p.x2,
              y1: bandY - 4.5,
              y2: Math.min(Math.floor(triTop3), bandY + 4.5),
              text: p.text,
              isSummary: p.isSummary
            });
          }
        }
      }
      if (!shared) {
        cv._compLabels = trendCompLabels;
        cv._trendGeom = { yLim, yb, hasComp };
      }
      const lb = bars[gN - 1];
      const lbCenterX = lb.x + lb.w / 2;
      x.globalAlpha = lb.live ? breath : 1;
      x.fillStyle = colT1;
      x.beginPath();
      x.arc(lbCenterX, lb.topY - 4.5, 2.25, 0, Math.PI * 2);
      x.fill();
      x.globalAlpha = 1;
      if (!shared) {
        if (single) {
          cv._trendAxisLabels = ['R1'];
          cv._singleReqGeom = {
            centerX: lbCenterX,
            mainCenterX: lbCenterX,
            ttftCenterX: lbCenterX,
            outCenterX: lbCenterX,
            labelCenterX: lbCenterX,
            dotX: lbCenterX
          };
        } else {
          cv._trendAxisLabels = [`R${P[0].n}`, `R${P[n - 1].n}`];
          cv._singleReqGeom = null;
        }
      }
      if (big) {
        x.font = `400 9.5px ${FF}`;
        x.textBaseline = 'alphabetic';
        x.fillStyle = colT3;
        if (single) { x.textAlign = 'center'; x.fillText('R1', lbCenterX, H - 3); }
        else { x.textAlign = 'left'; x.fillText(`R${P[0].n}`, x0, H - 3); x.textAlign = 'right'; x.fillText(`R${P[n - 1].n}`, x0 + pw, H - 3); }
      }
      if (G.rangeBox) {
        const r = G.rangeBox;
        x.beginPath();
        x.roundRect(r.x, r.y, r.w, r.h, 2);
        x.strokeStyle = colT2;
        x.lineWidth = 1;
        x.stroke();
      }
      x.strokeStyle = g('--t1') || '#ECECEF';
      x.lineWidth = 1;
      if (G.hoverBox && hk !== sk) {
        const s = G.hoverBox;
        x.beginPath();
        x.roundRect(s.x, s.y, s.w, s.h, 1.5);
        x.globalAlpha = 0.55;
        x.stroke();
        x.globalAlpha = 1;
      }
      if (G.selBox) {
        const s = G.selBox;
        x.beginPath();
        x.roundRect(s.x, s.y, s.w, s.h, 1.5);
        x.stroke();
      }
    }

    function barTip(b) {
      if (!tip || !b) return;
      const r = b.q;
      const f = r.ctx / LIMIT();
      const s = stageOfPct(f);
      const [rl, rc] = REASON[r.reason] || REASON.inc;
      const top4 = [...CATS].sort((p, q) => (r.cat[q.k] || 0) - (r.cat[p.k] || 0)).slice(0, 4);
      tip.innerHTML = `<div class="tp-h" style="--c:var(--fsp-lv${s})"><i></i>R${r.n} · S${r.step} · P${r.p}<span>${STAGE_NM[s]}</span></div>` +
        `<div class="tp-m">${escHtml(r.model)} · ${escHtml(r.agent)}${b.b > b.a ? ` · 本柱 R${b.a}–R${b.b} 取峰值` : ''}</div>` +
        `<div class="tp-v">${tk(r.ctx)}<small>占窗口 ${pctS(f)} · ${r.ctx >= THR() ? '已越过压缩阈值' : `距压缩 ${tk(THR() - r.ctx)}`}</small></div>` +
        `<div class="tp-r">新增输入 · 缓存读<b>+${tk(r.fresh)} · ${tk(r.cache)}</b></div>` +
        `<div class="tp-bar">${CATS.map((k) => `<i style="width:${(((r.cat[k.k] || 0) / Math.max(1, r.ctx)) * 100).toFixed(2)}%;background:var(--fsp-${k.v.slice(2)})"></i>`).join('')}</div>` +
        `<div class="tp-c">${top4.map((k) => `<span><i style="--c:var(--fsp-${k.v.slice(2)})"></i>${escHtml(k.l)}<b>${tk(r.cat[k.k] || 0)}</b></span>`).join('')}</div>` +
        `<div class="tp-r">首字<b class="${r.ttft > 6 ? 'wa' : ''}">${r.ttft == null ? '等待中…' : sec(r.ttft)}</b></div>` +
        `<div class="tp-r">输出 · 思考<b>${Math.round(r.out).toLocaleString('en')} · ${Math.round(r.think).toLocaleString('en')}</b></div>` +
        (b.comps && b.comps.length ? `<div class="tp-r">${escHtml(__AG_TR__(st.opts.lang, '\u538b\u7f29\u660e\u7ec6', '\u58d3\u7e2e\u660e\u7d30', 'Compactions'))}<b>${b.comps.slice(0, 2).map((c) => c.prev ? `R${c.r.n} ${tk(c.prev.ctx)}\u2192${tk(c.r.ctx)}` : `R${c.r.n} \u2192${tk(c.r.ctx)}`).join(' \u00b7 ')}${b.comps.length > 2 ? ` +${b.comps.length - 2}` : ''}</b></div>` : '') +
        `<div class="tp-tg">${tagChip(rl, rc, true)}${r.trim ? tagChip('裁剪 −' + tk(r.trim), '--t3', true) : ''}${r.live ? tagChip('生成中', '--lv1', true) : ''}</div>` +
        `<div class="tp-d">点击锁定该柱，按住左右拖拽框选请求区间.</div>`;
    }

    function rangeTip(a, b) {
      if (!tip) return;
      const L = pool().filter((r) => r.n >= a && r.n <= b);
      if (!L.length) return;
      const s0 = L[0];
      const s1 = L[L.length - 1];
      const fr = sum(L.map((r) => r.fresh));
      const nb = L.filter((r) => r.brk).length;
      const nc = L.filter((r) => r.comp).length;
      tip.innerHTML = `<div class="tp-h" style="--c:var(--fsp-t2)"><i></i>框选区间<span>${L.length} 次</span></div>` +
        `<div class="tp-v">R${a}–R${b}<small>净增 ${sgn(s1.ctx - s0.ctx)}</small></div>` +
        `<div class="tp-r">上下文<b>${tk(s0.ctx)} → ${tk(s1.ctx)}</b></div>` +
        `<div class="tp-r">新增输入合计<b>+${tk(fr)}</b></div>` +
        `<div class="tp-r">断缓 · 压缩<b class="${nb || nc ? 'wa' : ''}">${nb} · ${nc}</b></div>` +
        `<div class="tp-d">松开鼠标锁定区间，下方双台账按该区间实时重算.</div>`;
    }

    function render() {
      const hostW = st.opts.hostManaged && Number(st.opts.width) > 0 ? Number(st.opts.width) : 0;
      const hostH = st.opts.hostManaged && Number(st.opts.height) > 0 ? Number(st.opts.height) : 0;
      const rect = (hostW && hostH) ? null : container.getBoundingClientRect();
      st.w = Math.round(hostW || (rect && rect.width) || container.clientWidth || st.opts.width || 1060);
      st.h = Math.round(hostH || (rect && rect.height) || container.clientHeight || st.opts.height || 480);
      const tier = st.folded ? 'XS' : (st.opts.forceTier || tierOf03(st.w, st.h));
      const changed = st.tier && st.tier !== tier;
      st.tier = tier;
      cardEl.className = `card fsp-proto-card-03 t-${tier}`;
      const nextHtml03 = tier === 'XS'
        ? xsHTML(st.w)
        : headHTML(st.w, tier) + (showLegend(tier) ? legendHTML() : '') + trendHTML(st.w, st.h, tier) + (tier === 'XL' || tier === 'FS' ? ledgerHTML(st.h, tier) : '');
      if (cardEl._fspLastHtml !== nextHtml03 || !cardEl.firstChild) {
        const sc03 = __AGFspScrollGuard.capture(cardEl, { includeRoot: false });
        cardEl._fspLastHtml = nextHtml03;
        cardEl.innerHTML = nextHtml03;
        __AGFspScrollGuard.restore(cardEl, sc03);
      }
      if (changed) { void cardEl.offsetWidth; cardEl.classList.add('swap'); }
      drawTrend();
    }

    const onPointerMove = (e) => {
      if (st.brush) return;
      const cv = e.target.closest && e.target.closest('canvas[data-tr]');
      if (cv && st.pg) {
        const k = groupAt(e.clientX);
        if (k >= 0) {
          if (st.hov !== k) {
            st.hov = k;
            drawTrend();
            barTip(st.pg.bars[k]);
          }
          showSharedTip(tip, e.clientX, cv.getBoundingClientRect(), detectTheme(container, st.opts.theme), false);
          return;
        }
      }
      if (st.hov >= 0) { st.hov = -1; hideSharedTip(tip); drawTrend(); }
    };

    const onPointerLeave = () => {
      if (!st.brush && st.hov >= 0) { st.hov = -1; hideSharedTip(tip); drawTrend(); }
    };

    const onPointerDown = (e) => {
      if (e.button !== 0) return;
      const cv = e.target.closest && e.target.closest('canvas[data-tr]');
      if (!cv || !st.pg || !st.pg.bars.length) return;
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (_) {  }
      st.ptrFocus = true;
      cv.classList.add('pf');
      try { cv.focus({ preventScroll: true }); } catch (_) {  }
      const xx = canvasX(st.pg, cv.getBoundingClientRect(), e.clientX);
      st.brush = { pid: e.pointerId, el: cv, xa: xx, xb: xx, moved: false, cx: e.clientX };
    };

    const onWinPointerMove = (e) => {
      const B = st.brush;
      if (!B || e.pointerId !== B.pid || !st.pg) return;
      const r = B.el.getBoundingClientRect();
      const G = st.pg;
      B.xb = canvasX(G, r, e.clientX);
      if (Math.abs(B.xb - B.xa) > 4) B.moved = true;
      if (B.moved) {
        st.hov = -1;
        drawTrend();
        const [ka, kb] = brushGroups(G, B);
        rangeTip(G.bars[ka].a, G.bars[kb].b);
        showSharedTip(tip, e.clientX, r, detectTheme(container, st.opts.theme), false);
      }
    };

    const onWinPointerUp = (e) => {
      const B = st.brush;
      if (!B || e.pointerId !== B.pid) return;
      try { B.el.releasePointerCapture(B.pid); } catch (_) {  }
      st.brush = null;
      hideSharedTip(tip);
      st.hov = -1;
      const G = st.pg;
      if (!G || e.type === 'pointercancel') { render(); return; }
      if (B.moved) {
        B.xb = canvasX(G, B.el.getBoundingClientRect(), e.clientX);
        const [ka, kb] = brushGroups(G, B);
        st.range = { a: G.bars[ka].a, b: G.bars[kb].b };
      } else {
        const k = groupAt(B.cx);
        if (k >= 0) { const n = G.bars[k].q.n; st.sel = st.sel === n ? null : n; }
      }
      render();
      if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ range: st.range, cat: st.cat, sel: st.sel });
    };

    const onClick = (e) => {
      if (e.target.closest && e.target.closest('canvas[data-tr]')) return;
      const a = e.target.closest && e.target.closest('[data-a]');
      const m = e.target.closest && e.target.closest('[data-m]');
      const ax = e.target.closest && e.target.closest('[data-ax]');
      const cat = e.target.closest && e.target.closest('[data-cat]');
      const th = e.target.closest && e.target.closest('th[data-k]');
      const tr = e.target.closest && e.target.closest('tr.r[data-n]');
      if (a) {
        const k = a.dataset.a;
        if (k === 'fold') { if (typeof st.opts.onFold === 'function') st.opts.onFold(true); else { st.folded = true; render(); } }
        else if (k === 'unfold') { if (typeof st.opts.onFold === 'function') st.opts.onFold(false); else { st.folded = false; render(); } }
        else if (k === 'fs' && typeof st.opts.onFullscreen === 'function') st.opts.onFullscreen();
        else if (k === 'clr') { st.range = null; st.cat = null; render(); }
        return;
      }
      if (m) { st.mode = m.dataset.m; render(); return; }
      if (ax) { st.yAxis = ax.dataset.ax; render(); return; }
      if (cat) {
        const k = cat.dataset.cat;
        st.cat = st.cat === k ? null : k;
        if (st.cat && modeOf(st.tier) !== 'layer') st.mode = 'layer';
        render();
        if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ range: st.range, cat: st.cat, sel: st.sel });
        return;
      }
      if (th) { const k = th.dataset.k; st.sortG = st.sortG.k === k ? { k, d: -st.sortG.d } : { k, d: -1 }; render(); return; }
      if (tr) { const n = Number(tr.dataset.n); st.sel = st.sel === n ? null : n; render(); }
    };

    const onKeyDown = (e) => {
      if (st.ptrFocus) { st.ptrFocus = false; const cv = cardEl.querySelector('canvas.pf'); if (cv) cv.classList.remove('pf'); }
      const cv = e.target.closest && e.target.closest('canvas[data-tr]');
      if (cv && st.pg && st.pg.bars.length && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        const G = st.pg;
        const n = G.bars.length;
        const k0 = G.sk >= 0 ? G.sk : n;
        const k = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : clamp(k0 + (e.key === 'ArrowLeft' ? -1 : 1), 0, n - 1);
        st.sel = G.bars[k].q.n;
        render();
        if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ range: st.range, cat: st.cat, sel: st.sel });
      } else if (cv && st.pg && st.pg.bars.length && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        e.stopPropagation();
        if (st.sel != null) st.sel = null;
        else {
          const idx = st.hov >= 0 && st.hov < st.pg.bars.length ? st.hov : st.pg.bars.length - 1;
          st.sel = st.pg.bars[idx].q.n;
        }
        render();
        if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ range: st.range, cat: st.cat, sel: st.sel });
      } else if (e.key === 'Enter' || e.key === ' ') {
        const tag = String(e.target && e.target.tagName || '').toUpperCase();
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
        const row = e.target.closest && e.target.closest('tr.r[data-n], tr.r[data-cat]');
        if (row) {
          e.preventDefault();
          e.stopPropagation();
          row.click();
        }
      } else if (e.key === 'Escape') {
        hideSharedTip(tip);
        if (st.sel != null) st.sel = null;
        else if (st.range) st.range = null;
        else if (st.cat) st.cat = null;
        else return;
        e.preventDefault();
        e.stopPropagation();
        render();
        if (typeof st.opts.onFilterChange === 'function') st.opts.onFilterChange({ range: st.range, cat: st.cat, sel: st.sel });
      }
    };

    const onMouseHover03 = (e) => {
      const cv = e.target.closest && e.target.closest('canvas[data-tr]');
      if (!cv || !st.pg || !st.pg.bars.length) return;
      const k = groupAt(e.clientX);
      if (k >= 0 && st.pg.bars[k]) {
        cv._hit = `req:${st.pg.bars[k].q.n}`;
        cv.style.cursor = 'pointer';
      } else {
        cv._hit = null;
        cv.style.cursor = 'grab';
      }
    };

    cardEl.addEventListener('pointermove', onPointerMove);
    cardEl.addEventListener('mousemove', onMouseHover03);
    cardEl.addEventListener('pointerleave', onPointerLeave);
    cardEl.addEventListener('pointerdown', onPointerDown);
    cardEl.addEventListener('click', onClick);
    cardEl.addEventListener('keydown', onKeyDown);
    if (typeof window !== 'undefined') {
      window?.addEventListener?.('pointermove', onWinPointerMove);
      window?.addEventListener?.('pointerup', onWinPointerUp);
      window?.addEventListener?.('pointercancel', onWinPointerUp);
    }

    let ro = null;
    if (!opts.disableResizeObserver && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => render());
      ro.observe(container);
    }
    render();

    return {
      update(nextLiveData, nextOpts) {
        if (nextOpts) Object.assign(st.opts, nextOpts);
        if (nextLiveData !== undefined) st.norm = normalizeLiveData(nextLiveData, t);
        render();
      },
      setTheme(th) {
        const isL = th === 'light';
        cardEl.classList.toggle('th-light', isL);
        cardEl.classList.toggle('th-dark', !isL);
        render();
      },
      redrawTheme(th, sharedCss) {
        const isL = th === 'light';
        if (cardEl.classList.contains('th-light') !== isL) cardEl.classList.toggle('th-light', isL);
        if (cardEl.classList.contains('th-dark') !== !isL) cardEl.classList.toggle('th-dark', !isL);
        st.sharedCss = sharedCss || null;
        try { drawTrend(); } finally { st.sharedCss = null; }
      },
      resize(wArg, hArg) {
        const nextW = Number.isFinite(Number(wArg)) && Number(wArg) > 0 ? Math.round(Number(wArg)) : Math.round(container.clientWidth || st.w || 1060);
        const nextH = Number.isFinite(Number(hArg)) && Number(hArg) > 0 ? Math.round(Number(hArg)) : Math.round(container.clientHeight || st.h || 480);
        st.opts.width = nextW;
        st.opts.height = nextH;
        const nextTier = st.folded ? 'XS' : (st.opts.forceTier || tierOf03(nextW, nextH));
        if (st.tier === nextTier && nextTier !== 'XS' && cardEl.querySelector('canvas[data-tr]')) {
          st.w = nextW;
          st.h = nextH;
          drawTrend();
          return;
        }
        render();
      },
      tickLive(pulse) {
        const cv = cardEl.querySelector('canvas[data-tr]');
        const G = st.pg;
        if (!cv || !G || !G.bars.length) return;
        const lb = G.bars[G.bars.length - 1];
        const x = cv.getContext('2d');
        if (!x || !lb) return;
        const p = Number.isFinite(pulse) ? pulse : 0.5;
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
        const cx = lb.x + lb.w / 2;
        const cy = Math.max(4, lb.topY - 4.5);
        x.save();
        x.setTransform(dpr, 0, 0, dpr, 0, 0);
        x.clearRect(Math.max(0, cx - 5), Math.max(0, cy - 5), 10, 10);
        x.fillStyle = `rgba(51,140,237,${(0.18 + 0.42 * p).toFixed(2)})`;
        x.beginPath();
        x.arc(cx, cy, 2.2 + 2.0 * p, 0, Math.PI * 2);
        x.fill();
        x.fillStyle = '#ECECEF';
        x.globalAlpha = 0.65 + 0.35 * p;
        x.beginPath();
        x.arc(cx, cy, 2.1, 0, Math.PI * 2);
        x.fill();
        x.restore();
      },
      getState() {
        const G = st.pg;
        const peakBarRatio = G && G.bars && G.bars.length && G.H1 > 0
          ? +(Math.max(...G.bars.map((b) => b.h)) / G.H1).toFixed(4)
          : 0;
        return { tier: st.tier, mode: modeOf(st.tier), yAxis: st.yAxis, cat: st.cat, range: st.range, sel: st.sel, peakBarRatio, w: st.w, h: st.h };
      },
      destroy() {
        if (ro) ro.disconnect();
        cardEl.removeEventListener('pointermove', onPointerMove);
        cardEl.removeEventListener('pointerleave', onPointerLeave);
        cardEl.removeEventListener('pointerdown', onPointerDown);
        cardEl.removeEventListener('click', onClick);
        cardEl.removeEventListener('keydown', onKeyDown);
        if (typeof window !== 'undefined') {
          window?.removeEventListener?.('pointermove', onWinPointerMove);
          window?.removeEventListener?.('pointerup', onWinPointerUp);
          window?.removeEventListener?.('pointercancel', onWinPointerUp);
        }
        hideSharedTip(tip);
      }
    };
  }

  const ProtoPackA = Object.freeze({
    version: '1.0.0',
    PROTO_A_I18N,
    createTranslator,
    normalizeLiveData,
    renderQuickPresetAddController,
    enhanceCustPopoverSelectNone,
    renderZeroCardsEmptyState,
    mountCard01,
    mountCard02,
    mountCard03
  });

  if (typeof globalThis !== 'undefined') globalThis.__AGProtoPackA = ProtoPackA;
  if (rootScope && typeof rootScope === 'object') rootScope.__AGProtoPackA = ProtoPackA;
  if (typeof module !== 'undefined' && module.exports) module.exports = ProtoPackA;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
