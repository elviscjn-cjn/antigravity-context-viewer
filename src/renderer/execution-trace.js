const TRACE_TRACK_DEFS = [
  { key: 'user', color: 'var(--ag-viz-user-mid, #59A167)', labelKey: 'session.trace.catUser' },
  { key: 'thinking', color: 'var(--ag-viz-thinking-mid, #D56C9E)', labelKey: 'session.trace.catThinking' },
  { key: 'tool', color: 'var(--ag-viz-tool-mid, #BF8128)', labelKey: 'session.trace.catTool' },
  { key: 'assistant', color: 'var(--ag-viz-output-mid, #9B82E0)', labelKey: 'session.trace.catAssistant' },
  { key: 'subagent', color: 'var(--ag-viz-injection-mid, #8A9947)', labelKey: 'session.widget.agentCollab' }
];

const TRACE_CAT_COLORS = {
  system: 'var(--ag-viz-system-mid, #8693A8)',
  user: 'var(--ag-viz-user-mid, #59A167)',
  injection: 'var(--ag-viz-injection-mid, #8A9947)',
  thinking: 'var(--ag-viz-thinking-mid, #D56C9E)',
  tool: 'var(--ag-viz-tool-mid, #BF8128)',
  assistant: 'var(--ag-viz-output-mid, #9B82E0)',
  subagent: 'var(--ag-viz-injection-mid, #8A9947)'
};

const OM_TRACE_SECOND_CLICK_PREF_KEY = 'ag_second_click_toggle_dismiss_enabled';

function omTraceAppend(parent, ...nodes) {
  if (!parent || typeof parent.appendChild !== 'function') return parent;
  for (let i = 0; i < nodes.length; i += 1) {
    if (nodes[i]) parent.appendChild(nodes[i]);
  }
  return parent;
}

function omTraceReadBoolPref(key, fallback) {
  try {
    const ls = typeof globalThis !== 'undefined' && globalThis.localStorage
      ? globalThis.localStorage
      : (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!ls || typeof ls.getItem !== 'function') return fallback;
    const v = ls.getItem(key);
    if (v == null) return fallback;
    return v !== 'false';
  } catch {
    return fallback;
  }
}

function omTraceFindByAttr(parent, attrName, value) {
  if (!parent) return null;
  const list = typeof parent.querySelectorAll === 'function'
    ? Array.from(parent.querySelectorAll(`[${attrName}]`) || [])
    : [];
  const target = String(value ?? '');
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].getAttribute?.(attrName) === target) return list[i];
  }
  return null;
}

var renderExecutionTraceInto = function () {
  return {
    update() {},
    setActive() {},
    setLang() {},
    setView() {},
    cleanup() {},
    destroy() {},
    getState() { return {}; }
  };
};

// @ag-ide-exclude-start:desktop-fullpage-timeline
const OM_TRACE_STYLE_ID = 'ag-om-execution-trace-view-style';
const OM_TRACE_SNAP_PREF_KEY = 'ag_timeline_magnetic_snap_enabled';

const OM_TRACE_I18N = {
  'zh-CN': {
    modeDuration: '时长',
    modeTurn: '轮次',
    modeCall: '调用',
    modeSubcall: '子调用',
    searchPlaceholder: '搜索工具、命令或摘要',
    laneInput: '输入',
    laneModel: '模型',
    laneTool: '工具',
    roleAssistant: '助手',
    roleTool: '工具',
    roleContext: '上下文',
    emptyTitle: '暂无执行轨迹记录',
    emptyDesc: '当前会话产生新的对话或工具调用后，这里会实时展示泳道与流水',
    emptyFilter: '没有匹配当前筛选条件的轨迹记录',
    argsLabel: '参数',
    outLabel: '输出预览',
    detailLabel: '详情',
    timeRangePrefix: '起止',
    durationPrefix: '耗时',
    countSuffix: '条',
    rangeLabel: '区间',
    rangeClear: '清除区间',
    rangeHint: '在泳道上拖动可选取时间区间',
    jumpInspector: '定位到上下文步骤',
    tokensPrefix: 'Token 输入/缓存/输出',
    statusLabel: '状态',
    milestoneCompact: '压缩',
    nodeUserInput: '用户输入',
    nodeContextInject: '上下文注入',
    nodeThinking: '模型思考',
    nodeAssistantOut: '助手输出',
    nodeUserMessage: '用户消息',
    nodeModelResp: '模型响应',
    nodeModelRespSuffix: '响应'
  },
  'zh-TW': {
    modeDuration: '時長',
    modeTurn: '輪次',
    modeCall: '呼叫',
    modeSubcall: '子呼叫',
    searchPlaceholder: '搜尋工具、命令或摘要',
    laneInput: '輸入',
    laneModel: '模型',
    laneTool: '工具',
    roleAssistant: '助手',
    roleTool: '工具',
    roleContext: '上下文',
    emptyTitle: '暫無執行軌跡記錄',
    emptyDesc: '目前工作階段產生新的對話或工具呼叫後，這裡會即時顯示泳道與流水',
    emptyFilter: '沒有符合目前篩選條件的軌跡記錄',
    argsLabel: '參數',
    outLabel: '輸出預覽',
    detailLabel: '詳情',
    timeRangePrefix: '起迄',
    durationPrefix: '耗時',
    countSuffix: '筆',
    rangeLabel: '區間',
    rangeClear: '清除區間',
    rangeHint: '在泳道上拖曳可選取時間區間',
    jumpInspector: '定位至上下文步驟',
    tokensPrefix: 'Token 輸入/快取/輸出',
    statusLabel: '狀態',
    milestoneCompact: '壓縮',
    nodeUserInput: '使用者輸入',
    nodeContextInject: '上下文注入',
    nodeThinking: '模型思考',
    nodeAssistantOut: '助手輸出',
    nodeUserMessage: '使用者訊息',
    nodeModelResp: '模型回應',
    nodeModelRespSuffix: '回應'
  },
  en: {
    modeDuration: 'Duration',
    modeTurn: 'Turn',
    modeCall: 'Call',
    modeSubcall: 'Subcall',
    searchPlaceholder: 'Search tools, commands or summary',
    laneInput: 'Input',
    laneModel: 'Model',
    laneTool: 'Tool',
    roleAssistant: 'Assistant',
    roleTool: 'Tool',
    roleContext: 'Context',
    emptyTitle: 'No execution trace records',
    emptyDesc: 'Timeline lanes and trace entries appear here once turns or tool calls run',
    emptyFilter: 'No trace entries match the active filter',
    argsLabel: 'Args',
    outLabel: 'Output Preview',
    detailLabel: 'Details',
    timeRangePrefix: 'Window',
    durationPrefix: 'Duration',
    countSuffix: 'items',
    rangeLabel: 'Range',
    rangeClear: 'Clear range',
    rangeHint: 'Drag on the lanes to select a time range',
    jumpInspector: 'Locate in Context',
    tokensPrefix: 'Tokens in/cache/out',
    statusLabel: 'Status',
    milestoneCompact: 'Compaction',
    nodeUserInput: 'User Input',
    nodeContextInject: 'Context Injection',
    nodeThinking: 'Model Thinking',
    nodeAssistantOut: 'Assistant Output',
    nodeUserMessage: 'User message',
    nodeModelResp: 'Model response',
    nodeModelRespSuffix: 'response'
  }
};

function omTraceTrFallback(l, zhCn, zhTw, en) {
  const s = String(l || 'zh-CN').toLowerCase();
  if (s.includes('tw') || s.includes('hk') || s.includes('hant')) return zhTw || zhCn || en;
  if (s.startsWith('zh')) return zhCn || en;
  return en || zhCn;
}

const OM_TRACE_EXT_COPY_CACHE = new Map();

function omTraceBuildExtendedCopy(rawLang) {
  const l = omTraceResolveLang(rawLang);
  if (OM_TRACE_EXT_COPY_CACHE.has(l)) return OM_TRACE_EXT_COPY_CACHE.get(l);
  const trFn = (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function')
    ? globalThis.__AG_TR__
    : omTraceTrFallback;
  const x = (a, b, c) => trFn(l, a, b, c);
  const __AG_TR__ = x;
  const out = {
    tlZoomToSel: __AG_TR__('放大到框选', '放大到框選', 'Zoom to Selection'),
    tlZoomBack: __AG_TR__('退回上一级', '退回上一級', 'Back'),
    tlZoomReset: __AG_TR__('复原全程', '復原全程', 'Reset 1x'),
    tlSnapOn: __AG_TR__('磁吸 开', '磁吸 開', 'Snap ON'),
    tlSnapOff: __AG_TR__('磁吸 关', '磁吸 關', 'Snap OFF'),
    tlDrawerBtn: __AG_TR__('解剖详情', '解剖詳情', 'Inspector'),
    tlPanoramic: __AG_TR__('全景', '全景', 'All'),
    tlTurnPrefix: 'Turn',
    tlRulerHeader: __AG_TR__('标尺与拐点', '標尺與拐點', 'Ruler & Flags'),
    tlRulerSub: __AG_TR__('1ms~20s 缩放', '1ms~20s 縮放', '1ms~20s zoom'),
    tlClipHeader: __AG_TR__('Turn 分段轨', 'Turn 分段軌', 'Turn Clips'),
    tlClipSub: __AG_TR__('点击定位 / 再点取消', '點擊定位 / 再點取消', 'Click to focus / toggle'),
    tlTrackThinking: __AG_TR__('思考与推理', '思考與推理', 'Thinking & Reasoning'),
    tlTrackThinkingSub: __AG_TR__('深度思考与响应', '深度思考與回應', 'Reasoning & responses'),
    tlTrackWait: __AG_TR__('首字等待与退避', '首字等待與退避', 'TTFT & Backoff'),
    tlTrackWaitSub: __AG_TR__('TTFT / 限流 / 输入', 'TTFT / 限流 / 輸入', 'TTFT / retry / input'),
    tlTrackFile: __AG_TR__('文件读写与变更', '檔案讀寫與變更', 'File I/O & Diff'),
    tlTrackFileSub: __AG_TR__('读取 / 编辑 / Diff', '讀取 / 編輯 / Diff', 'Read / Edit / Diff'),
    tlTrackShell: __AG_TR__('终端命令与校验', '終端命令與校驗', 'Shell & Checks'),
    tlTrackShellSub: __AG_TR__('命令 / 测试 / 工具', '命令 / 測試 / 工具', 'Commands / tests / tools'),
    tlTrackSubagent: __AG_TR__('子代理与自动压缩', '子代理與自動壓縮', 'Subagents & Compaction'),
    tlTrackSubagentSub: __AG_TR__('并行车道 / 压缩检查点', '並行車道 / 壓縮檢查點', 'Parallel lanes / compaction'),
    tlFloatZoom: __AG_TR__('放大到此框选', '放大到此框選', 'Zoom Selection'),
    tlFloatInspect: __AG_TR__('解剖', '解剖', 'Inspect'),
    tlFloatClear: __AG_TR__('清除', '清除', 'Clear'),
    tlFilterAll: __AG_TR__('全部', '全部', 'All'),
    tlFilterThinking: __AG_TR__('深度思考', '深度思考', 'Thinking'),
    tlFilterWait: __AG_TR__('首字等待', '首字等待', 'TTFT Wait'),
    tlFilterFile: __AG_TR__('文件读写', '檔案讀寫', 'File I/O'),
    tlFilterShell: __AG_TR__('终端命令', '終端命令', 'Terminal'),
    tlFilterSubagent: __AG_TR__('子代理', '子代理', 'Subagents'),
    tlFilterCompact: __AG_TR__('自动压缩', '自動壓縮', 'Compaction'),
    tlOnlyAnom: __AG_TR__('仅看异常 / 突变', '僅看異常 / 突變', 'Anomalies / Spikes'),
    tlFileFocusPrefix: __AG_TR__('聚焦文件', '聚焦檔案', 'File'),
    tlCardSlowTitle: __AG_TR__('最慢调用榜', '最慢呼叫榜', 'Slowest Calls'),
    tlCardCostTitle: __AG_TR__('Token 突变与峰值费用', 'Token 突變與峰值費用', 'Token Spikes & Peak Cost'),
    tlCardFileTitle: __AG_TR__('文件读写热点', '檔案讀寫熱點', 'File I/O Hotspots'),
    tlCardAttrTitle: __AG_TR__('耗时构成归因', '耗時構成歸因', 'Latency Breakdown'),
    tlPeakStep: __AG_TR__('最高单步', '最高單步', 'Peak Step'),
    tlCacheHit: __AG_TR__('缓存命中', '快取命中', 'Cache Hit'),
    tlTotalCost: __AG_TR__('合计', '合計', 'Total'),
    tlNoMatch: __AG_TR__('当前范围无匹配事件', '目前範圍無符合事件', 'No matching events in scope'),
    tlNoFileIo: __AG_TR__('当前范围无文件读写事件', '目前範圍無檔案讀寫事件', 'No file I/O events in scope'),
    tlFileOpsSuffix: __AG_TR__('次读写', '次讀寫', 'ops'),
    tlFilesSuffix: __AG_TR__('文件', '檔案', 'files'),
    tlAnomSuffix: __AG_TR__('处异常', '處異常', 'anomalies'),
    tlDiagClean: __AG_TR__('当前范围缓存命中稳定，未检出明显长阻塞或退避异常', '目前範圍快取命中穩定，未檢出明顯長阻塞或退避異常', 'Cache hit rate is stable with no long stalls or backoff spikes'),
    tlDiagDetected: __AG_TR__('检出异常或高耗时突变事件，点击上方条目可解剖定位', '檢出異常或高耗時突變事件，點擊上方項目可解剖定位', 'Detected latency or cost anomalies; click any item above to inspect'),
    tlLayoutSplit: __AG_TR__('双栏同屏 (因果树瀑布 + 日志)', '雙欄同屏 (因果樹瀑布 + 日誌)', 'Split (Tree Waterfall + Log)'),
    tlLayoutTree: __AG_TR__('仅因果调用树瀑布', '僅因果呼叫樹瀑布', 'Tree Waterfall Only'),
    tlLayoutLog: __AG_TR__('仅日志视图', '僅日誌檢視', 'Log Only'),
    tlExpandAll: __AG_TR__('全部展开', '全部展開', 'Expand All'),
    tlCollapseTurns: __AG_TR__('折叠至轮次', '折疊至輪次', 'Collapse Turns'),
    tlLinksOn: __AG_TR__('因果连线 开', '因果連線 開', 'Causal Links ON'),
    tlLinksOff: __AG_TR__('因果连线 关', '因果連線 關', 'Causal Links OFF'),
    tlSelFilterOn: __AG_TR__('框选仅看命中 开', '框選僅看命中 開', 'Selection Filter ON'),
    tlSelFilterOff: __AG_TR__('框选仅看命中 关', '框選僅看命中 關', 'Selection Filter OFF'),
    tlTreePaneTitle: __AG_TR__('因果调用树与瀑布流', '因果呼叫樹與瀑布流', 'Causal Call Tree & Waterfall'),
    tlLogPaneTitle: __AG_TR__('毫秒级原子日志流', '毫秒級原子日誌流', 'Atomic Event Log Stream'),
    tlWaterfallColTitle: __AG_TR__('瀑布流时间条', '瀑布流時間條', 'Waterfall Bars'),
    tlNodesVisible: __AG_TR__('节点可见', '節點可見', 'nodes visible'),
    tlDrawerRangeTitle: __AG_TR__('2D 框选聚合解剖', '2D 框選聚合解剖', '2D Selection Summary'),
    tlDrawerAllTitle: __AG_TR__('全会话聚合解剖', '全工作階段聚合解剖', 'Session Summary'),
    tlDrawerBackRange: __AG_TR__('返回框选集', '返回框選集', 'Back to Selection'),
    tlDrawerClose: __AG_TR__('收起', '收起', 'Close'),
    tlMetricSpan: __AG_TR__('时间区间跨度', '時間區間跨度', 'Time Span'),
    tlMetricHits: __AG_TR__('命中事件数', '命中事件數', 'Matched Events'),
    tlMetricTokens: __AG_TR__('累计 Token', '累計 Token', 'Total Tokens'),
    tlMetricCost: __AG_TR__('估算费用', '估算費用', 'Est. Cost'),
    tlMetricClock: __AG_TR__('精确起止时刻', '精確起迄時刻', 'Exact Window'),
    tlMetricDur: __AG_TR__('原子耗时', '原子耗時', 'Duration'),
    tlMetricCache: __AG_TR__('Token / 缓存命中', 'Token / 快取命中', 'Tokens / Cache Hit'),
    tlMetricStepCost: __AG_TR__('单步估算费用', '單步估算費用', 'Step Est. Cost'),
    tlTargetSection: __AG_TR__('操作目标与参数', '操作目標與參數', 'Target & Arguments'),
    tlDiffSection: __AG_TR__('文件变更 Diff 预览', '檔案變更 Diff 預覽', 'File Diff Preview'),
    tlCmdSection: __AG_TR__('终端输出与返回码', '終端輸出與返回碼', 'Command Output & Exit Code'),
    tlTopHitsSection: __AG_TR__('命中事件耗时排行', '命中事件耗時排行', 'Slowest Matched Events'),
    tlZoomEventBtn: __AG_TR__('平滑放大到此事件周边', '平滑放大到此事件周邊', 'Smooth Zoom to Event'),
    tlTracksUnit: __AG_TR__('轨', '軌', 'lanes'),
    tlEventsUnit: __AG_TR__('事件', '事件', 'events'),
    tlStepUnit: __AG_TR__('步', '步', 'steps'),
    tlSnapAligned: __AG_TR__('磁吸对齐', '磁吸對齊', 'Snapped'),
    tlViewportPrefix: __AG_TR__('视窗', '視窗', 'View'),
    tlStepTickPrefix: __AG_TR__('标尺步进', '標尺步進', 'Tick'),
    tlMsSlowTtft: __AG_TR__('冷启动慢首字', '冷啟動慢首字', 'Slow TTFT'),
    tlMsRateLimit: __AG_TR__('限流 / 错误重试', '限流 / 錯誤重試', 'Rate Limit / Retry'),
    tlMsCompact: __AG_TR__('自动压缩', '自動壓縮', 'Compaction'),
    tlMsCostSpike: __AG_TR__('峰值消耗突变', '峰值消耗突變', 'Peak Cost Spike'),
    tlParallelTag: __AG_TR__('并行', '並行', 'Parallel'),
    tlAnomTag: __AG_TR__('突变', '突變', 'Spike'),
    tlCanvasAria: __AG_TR__('会话时间线多轨画布，支持自由 2D 框选与滚轮缩放', '工作階段時間線多軌畫布，支援自由 2D 框選與滾輪縮放', 'Session timeline multi-lane canvas supporting 2D marquee selection and wheel zoom'),
    tlWaterfallAria: __AG_TR__('因果调用树瀑布流时间条画布', '因果呼叫樹瀑布流時間條畫布', 'Causal call tree waterfall timeline canvas'),
    tlDrawerAria: __AG_TR__('时间线解剖详情抽屉', '時間線解剖詳情抽屜', 'Timeline event detail drawer'),
    tlMilestonesTitle: __AG_TR__('关键拐点', '關鍵拐點', 'Key Flags')
  };
  if (OM_TRACE_EXT_COPY_CACHE.size > 32) OM_TRACE_EXT_COPY_CACHE.clear();
  OM_TRACE_EXT_COPY_CACHE.set(l, out);
  return out;
}

function omTraceLocalizeNodeLabel(node, copy) {
  const raw = String(node?.label || '').trim();
  if (!raw) return '';
  if (raw === '用户输入' || raw === '使用者輸入' || raw === 'User Input') return copy.nodeUserInput || raw;
  if (raw === '上下文注入' || raw === 'Context Injection') return copy.nodeContextInject || raw;
  if (raw === '模型思考' || raw === 'Model Thinking') return copy.nodeThinking || raw;
  if (raw === '助手输出' || raw === '助手輸出' || raw === 'Assistant Output') return copy.nodeAssistantOut || raw;
  return raw;
}

function omTraceLocalizeNodeSummary(rawSummary, copy) {
  const s = String(rawSummary || '').trim();
  if (!s) return '';
  if (s === '用户消息' || s === '使用者訊息') return copy.nodeUserMessage || s;
  if (s === '模型响应' || s === '模型回應') return copy.nodeModelResp || s;
  const m = s.match(/^([A-Za-z0-9._\-\s/()]+?)\s*(?:响应|回應)$/);
  if (m && copy.nodeModelRespSuffix) {
    return `${m[1].trim()} ${copy.nodeModelRespSuffix}`;
  }
  return s;
}

function omTraceResolveLang(lang) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
    return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN'));
  }
  const raw = String(lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN') || 'zh-CN').toLowerCase();
  if (raw.includes('tw') || raw.includes('hk') || raw.includes('hant')) return 'zh-TW';
  if (raw.startsWith('en')) return 'en';
  return 'zh-CN';
}

function omTraceWriteBoolPref(key, val) {
  try {
    const ls = typeof globalThis !== 'undefined' && globalThis.localStorage
      ? globalThis.localStorage
      : (typeof localStorage !== 'undefined' ? localStorage : null);
    if (ls && typeof ls.setItem === 'function') {
      ls.setItem(key, val ? 'true' : 'false');
    }
  } catch { }
}

function omTraceClamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function omTraceFormatTok(n) {
  if (typeof short === 'function') return short(n);
  const v = Number(n || 0);
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}

function omTraceFormatDur(sec) {
  const v = Number(sec || 0);
  if (!Number.isFinite(v) || v <= 0) return '0ms';
  if (v < 1) return `${Math.round(v * 1000)}ms`;
  if (v < 60) return `${v.toFixed(v < 10 ? 1 : 0)}s`;
  const mins = Math.floor(v / 60);
  const rem = Math.round(v % 60);
  return rem > 0 ? `${mins}m${rem}s` : `${mins}m`;
}

function omTraceFormatDurMs(ms) {
  const v = Number(ms);
  if (!Number.isFinite(v) || v <= 0) return '0ms';
  if (v < 1) return `${v.toFixed(2)}ms`;
  if (v < 1000) return `${Math.round(v)}ms`;
  if (v < 60000) return `${(v / 1000).toFixed(v < 10000 ? 2 : 1)}s`;
  const m = Math.floor(v / 60000);
  const s = ((v % 60000) / 1000).toFixed(1);
  return `${m}m${s}s`;
}

function omTraceFormatUsd(u) {
  const v = Number(u);
  if (!Number.isFinite(v) || v <= 0) return '$0.0000';
  return `$${v.toFixed(v >= 0.1 ? 3 : 4)}`;
}

function omTraceFormatRelClock(ms, precision = 3) {
  const v = Number.isFinite(Number(ms)) && Number(ms) > 0 ? Number(ms) : 0;
  const totalInt = Math.floor(v);
  const hours = Math.floor(totalInt / 3600000);
  const mins = Math.floor((totalInt % 3600000) / 60000);
  const secs = Math.floor((totalInt % 60000) / 1000);
  const rem = Math.max(0, v - Math.floor(totalInt / 1000) * 1000);
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  const head = hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
  if (precision <= 0) return head;
  if (precision === 1) return `${head}.${omTraceClamp(Math.floor((rem + 1e-6) / 100), 0, 9)}`;
  if (precision === 2) return `${head}.${String(omTraceClamp(Math.floor((rem + 1e-6) / 10), 0, 99)).padStart(2, '0')}`;
  if (precision === 4) return `${head}.${String(omTraceClamp(Math.round(rem * 10), 0, 9999)).padStart(4, '0')}`;
  return `${head}.${String(omTraceClamp(Math.round(rem), 0, 999)).padStart(3, '0')}`;
}

function omTraceEstimateTextPx(text, isMono = false) {
  const str = String(text || '');
  if (!str) return 0;
  if (isMono) return Math.ceil(str.length * 6.3);
  let w = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code > 0x2e7f) w += 10.2;
    else if (code === 32 || code === 46 || code === 58 || code === 105 || code === 108 || code === 73) w += 3.4;
    else if (code >= 65 && code <= 90) w += 6.5;
    else w += 5.8;
  }
  return Math.ceil(w);
}

const OM_TL_CLIP_MAIN_FONT = '500 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const OM_TL_CLIP_SUB_FONT = '400 9.5px ui-monospace, SFMono-Regular, Consolas, monospace';

function omTraceMeasureTurnClipTextPx(text, ctx = null, fontSpec = OM_TL_CLIP_MAIN_FONT, isMono = false) {
  const str = String(text || '');
  if (!str) return 0;
  let est = 0;
  if (isMono) {
    est = str.length * 6.4;
  } else {
    for (let i = 0; i < str.length; i += 1) {
      const code = str.charCodeAt(i);
      if (code > 0x2e7f) est += 10.8;
      else if (code === 32) est += 3.2;
      else if (code === 183 || code === 46 || code === 58) est += 3.6;
      else if (code >= 48 && code <= 57) est += 6.6;
      else if (code >= 65 && code <= 90) est += 6.8;
      else est += 6.0;
    }
  }
  let measured = 0;
  if (ctx && typeof ctx.measureText === 'function') {
    if (fontSpec) ctx.font = fontSpec;
    const rawW = Number(ctx.measureText(str)?.width || 0);
    if (Number.isFinite(rawW) && rawW > 0) measured = rawW;
  }
  return Math.ceil(Math.max(est, measured));
}

function omTraceResolveTurnClipLabelFit(boxWidthPx, turnObj, copy, ctx = null) {
  const cw = Number(boxWidthPx) || 0;
  const turnNum = Math.max(1, Math.trunc(Number(turnObj?.turn ?? turnObj?.turnIndex) || 1));
  const turnStr = String(turnNum);
  const digits = turnStr.length;
  const compactText = `T${turnStr}`;
  const compactTextPx = omTraceMeasureTurnClipTextPx(compactText, ctx, OM_TL_CLIP_MAIN_FONT, false);
  const compactLabelMinPx = Math.max(18 + digits * 7, compactTextPx + 12);

  const prefix = String(copy?.tlTurnPrefix || copy?.modeTurn || 'Turn').trim() || 'Turn';
  const fullText = `${prefix} ${turnStr}`;
  const fullTextPx = omTraceMeasureTurnClipTextPx(fullText, ctx, OM_TL_CLIP_MAIN_FONT, false);
  const fullSideMargin = 10;
  const fullLabelMinPx = Math.max(compactLabelMinPx + 12, fullTextPx + fullSideMargin * 2);

  if (cw < compactLabelMinPx) {
    return {
      mode: 'none',
      text: '',
      textPx: 0,
      subText: '',
      subTextPx: 0,
      digits,
      compactLabelMinPx,
      fullLabelMinPx,
      padLeft: 0,
      padRight: 0
    };
  }

  if (cw < fullLabelMinPx) {
    const padLeft = Math.max(5, Math.floor((cw - compactTextPx) / 2));
    const padRight = Math.max(0, cw - padLeft - compactTextPx);
    return {
      mode: 'compact',
      text: compactText,
      textPx: compactTextPx,
      subText: '',
      subTextPx: 0,
      digits,
      compactLabelMinPx,
      fullLabelMinPx,
      padLeft,
      padRight
    };
  }

  const durStr = omTraceFormatDurMs(turnObj?.durationMs || 0);
  const richText = `${fullText} · ${durStr}`;
  const richTextPx = omTraceMeasureTurnClipTextPx(richText, ctx, OM_TL_CLIP_MAIN_FONT, false);
  const richLabelMinPx = richTextPx + fullSideMargin * 2;
  const useRich = cw >= richLabelMinPx;
  const chosenText = useRich ? richText : fullText;
  const chosenTextPx = useRich ? richTextPx : fullTextPx;
  const padLeft = fullSideMargin;
  let subText = '';
  let subTextPx = 0;

  if (useRich && turnObj?.modelShort) {
    const candSub = `${turnObj.modelShort} · ${omTraceFormatTok(turnObj.totalTokens)}`;
    const candSubPx = omTraceMeasureTurnClipTextPx(candSub, ctx, OM_TL_CLIP_SUB_FONT, true);
    if (cw >= padLeft + chosenTextPx + 16 + candSubPx + fullSideMargin) {
      subText = candSub;
      subTextPx = candSubPx;
    }
  }

  const padRight = subText
    ? fullSideMargin
    : Math.max(0, cw - padLeft - chosenTextPx);

  return {
    mode: useRich ? 'full_rich' : 'full',
    text: chosenText,
    textPx: chosenTextPx,
    subText,
    subTextPx,
    digits,
    compactLabelMinPx,
    fullLabelMinPx,
    padLeft,
    padRight
  };
}

function omTraceNodeRatioSpan(node, idx, count, maxTurn, totalSpanSec, mode) {
  if (mode === 'turn') {
    const slot = 1 / Math.max(1, maxTurn);
    const turnVal = Number(node?.turnIndex);
    const t = Math.max(0, (Number.isFinite(turnVal) && turnVal > 0 ? turnVal : 1) - 1);
    return [t * slot, (t + 1) * slot];
  }
  if (mode === 'call' || mode === 'subcall') {
    const slot = 1 / Math.max(1, count);
    return [idx * slot, (idx + 1) * slot];
  }
  const span = Math.max(1e-6, Number.isFinite(Number(totalSpanSec)) && Number(totalSpanSec) > 0 ? Number(totalSpanSec) : 1);
  const rawStart = Number(node?.startOffsetSec);
  const rawDur = Number(node?.durationSec);
  const safeStart = Number.isFinite(rawStart) && rawStart > 0 ? rawStart : 0;
  const safeDur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0.2;
  const start = Math.min(0.985, Math.max(0, safeStart / span));
  const dur = Math.max(0.008, Math.min(1 - start, Math.max(0.12, safeDur) / span));
  return [start, start + dur];
}

function omTraceNodeInRange(span, range) {
  if (!range) return true;
  const lo = Math.min(range.r0, range.r1);
  const hi = Math.max(range.r0, range.r1);
  return span[1] >= lo && span[0] <= hi;
}

function omTraceFormatClock(ms, fallbackOffsetSec) {
  const n = Number(ms);
  if (Number.isFinite(n) && n > 946684800000) {
    const d = new Date(n);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }
  const off = Number(fallbackOffsetSec);
  if (Number.isFinite(off) && off >= 0) {
    return `+${omTraceFormatDur(off)}`;
  }
  return '--:--:--';
}

function omTraceMapLane(node) {
  const cat = String(node?.category || node?.subKind || '').toLowerCase();
  if (cat === 'user' || cat === 'injection' || cat === 'system' || cat === 'context') return 'input';
  if (cat === 'tool' || cat === 'subagent' || cat === 'command') return 'tool';
  return 'model';
}

function omTraceMapRole(node, copy) {
  const lane = omTraceMapLane(node);
  if (lane === 'input') return { key: 'context', label: copy.roleContext, color: 'var(--ag-viz-user-mid, #59A167)' };
  if (lane === 'tool') return { key: 'tool', label: copy.roleTool, color: 'var(--ag-viz-tool-mid, #BF8128)' };
  return { key: 'assistant', label: copy.roleAssistant, color: 'var(--ag-viz-output-mid, #9B82E0)' };
}

const OM_TRACE_SECRET_FAST_RE = /(?:ya29\.|1\/\/|GOCSPX-|Bearer\s|(?:sk|pk|ghp|AIza)[A-Za-z0-9_\-]{12})/i;

function omTraceSanitizeText(text, maxLen = 1800) {
  const raw = String(text || '');
  if (!raw) return '';
  if (typeof sanitizeCompositionPreview === 'function') {
    return sanitizeCompositionPreview(raw, maxLen);
  }
  if (!OM_TRACE_SECRET_FAST_RE.test(raw)) {
    return raw.length > maxLen ? raw.slice(0, maxLen) : raw;
  }
  return raw
    .replace(/\bya29\.[A-Za-z0-9._-]{10,}\b/g, '[REDACTED]')
    .replace(/\b1\/\/[A-Za-z0-9._-]{10,}\b/g, '[REDACTED]')
    .replace(/\bGOCSPX-[A-Za-z0-9._-]{8,}\b/g, '[REDACTED]')
    .replace(/(?:sk|pk|ghp|AIza)[A-Za-z0-9_\-]{12,}/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]{12,}/gi, 'Bearer [REDACTED]')
    .slice(0, maxLen);
}

function omTraceFnv1aMix(hash, str) {
  let h = hash >>> 0;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function omTraceFnv1aNum(hash, num) {
  let h = hash >>> 0;
  const n = Number(num);
  if (!Number.isFinite(n)) {
    h ^= 0x7fffffff;
    return Math.imul(h, 16777619) >>> 0;
  }
  const scaled = Math.trunc(n * 1000);
  h ^= scaled & 0xffffffff;
  h = Math.imul(h, 16777619) >>> 0;
  const hi = Math.floor(scaled / 4294967296);
  if (hi !== 0) {
    h ^= hi & 0xffffffff;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function omTraceFnv1aBoundStr(hash, val) {
  let h = hash >>> 0;
  if (val == null || val === '') {
    h ^= 1;
    return Math.imul(h, 16777619) >>> 0;
  }
  const s = String(val);
  const len = s.length;
  h ^= len;
  h = Math.imul(h, 16777619) >>> 0;
  if (len <= 64) {
    for (let i = 0; i < len; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h;
  }
  for (let i = 0; i < 48; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  for (let i = len - 16; i < len; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function omTraceResolveKernelXray() {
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

function omTraceKxT(lang, key, vars = null) {
  const kxApi = omTraceResolveKernelXray();
  if (kxApi && typeof kxApi.kxT === 'function') {
    return kxApi.kxT(lang, key, vars);
  }
  if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function') {
    return globalThis.__AG_T_FOR_LANG__(lang, key, vars);
  }
  return key;
}

function omTraceCubicBezier(p1x, p1y, p2x, p2y) {
  const cx = 3 * p1x;
  const bx = 3 * (p2x - p1x) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * p1y;
  const by = 3 * (p2y - p1y) - cy;
  const ay = 1 - cy - by;
  const sx = (t) => ((ax * t + bx) * t + cx) * t;
  const sy = (t) => ((ay * t + by) * t + cy) * t;
  const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let t = p;
    for (let i = 0; i < 8; i += 1) {
      const err = sx(t) - p;
      const d = dx(t);
      if (Math.abs(err) < 1e-6 || Math.abs(d) < 1e-6) break;
      t = omTraceClamp(t - err / d, 0, 1);
    }
    return sy(t);
  };
}

const OM_TL_EASE = omTraceCubicBezier(0.22, 1, 0.36, 1);

function omTraceLerpBox(a, b, e) {
  return {
    x: a.x + (b.x - a.x) * e,
    y: a.y + (b.y - a.y) * e,
    w: a.w + (b.w - a.w) * e,
    h: a.h + (b.h - a.h) * e
  };
}

const OM_TL_TICK_STEPS = [
  0.1, 0.2, 0.5,
  1, 2, 5,
  10, 20, 50,
  100, 200, 500,
  1000, 2000, 5000,
  10000, 15000, 30000,
  60000, 120000, 300000, 600000, 900000, 1800000,
  3600000, 7200000, 14400000, 21600000, 43200000, 86400000
];

function omTraceTickPrecision(stepMs) {
  if (stepMs >= 1000) return 0;
  if (stepMs >= 100) return 1;
  if (stepMs >= 10) return 2;
  if (stepMs >= 1) return 3;
  return 4;
}

function omTraceMinorTickStep(stepMs) {
  if (stepMs === 15000 || stepMs === 30000 || stepMs === 900000) return stepMs / 3;
  if (stepMs === 1800000 || stepMs === 21600000) return stepMs / 6;
  if (
    stepMs === 0.2 || stepMs === 2 || stepMs === 20 || stepMs === 200 || stepMs === 2000
    || stepMs === 60000 || stepMs === 120000
    || stepMs === 3600000 || stepMs === 7200000 || stepMs === 14400000
    || stepMs === 43200000 || stepMs === 86400000
  ) {
    return stepMs / 4;
  }
  return stepMs / 5;
}

function omTraceFormatTickStep(stepMs) {
  const v = Number(stepMs || 0);
  if (v >= 3600000 && v % 3600000 === 0) return `${v / 3600000}h`;
  if (v >= 60000 && v % 60000 === 0) return `${v / 60000}m`;
  if (v >= 1000) return `${Number((v / 1000).toFixed(2))}s`;
  return `${Number(v.toFixed(2))}ms`;
}

function omTraceComputeTicks(startMs, endMs, widthPx, measureFn = null) {
  const s0 = Number.isFinite(Number(startMs)) ? Number(startMs) : 0;
  const s1 = Number.isFinite(Number(endMs)) ? Number(endMs) : (s0 + 1000);
  const span = Math.max(0.05, s1 - s0);
  const rawW = Number(widthPx);
  const w = Math.max(120, Number.isFinite(rawW) && rawW > 0 ? rawW : 480);
  const measureMono = (txt) => {
    const str = String(txt || '');
    const fallbackW = omTraceEstimateTextPx(str, true);
    if (typeof measureFn === 'function') {
      const m = Number(measureFn(str) || 0);
      if (Number.isFinite(m) && m > 0) return Math.ceil(Math.max(m, str.length * 5.8)) + 2;
    }
    return fallbackW;
  };

  let stepMs = OM_TL_TICK_STEPS[OM_TL_TICK_STEPS.length - 1];
  let matched = false;
  for (let i = 0; i < OM_TL_TICK_STEPS.length; i += 1) {
    const cand = OM_TL_TICK_STEPS[i];
    const pxGap = (cand / span) * w;
    if (pxGap < 72) continue;
    const prec = omTraceTickPrecision(cand);
    const sampleEnd = omTraceFormatRelClock(Math.max(0, s1), prec);
    const requiredGap = Math.max(72, measureMono(sampleEnd) + 18);
    if (pxGap >= requiredGap) {
      stepMs = cand;
      matched = true;
      break;
    }
  }
  if (!matched) {
    while ((stepMs / span) * w < 96) {
      stepMs *= 2;
    }
  }

  const minorStepMs = omTraceMinorTickStep(stepMs);
  const precision = omTraceTickPrecision(stepMs);
  const eps = stepMs * 1e-7;
  const firstMajor = Math.ceil((s0 - eps) / stepMs);
  const lastMajor = Math.floor((s1 + eps) / stepMs);
  const majors = [];
  const minLabelNetGap = 14;
  let prevLabelRight = -Infinity;

  if (lastMajor >= firstMajor && lastMajor - firstMajor <= 320) {
    for (let idx = firstMajor; idx <= lastMajor; idx += 1) {
      const ms = Math.max(0, Math.round(idx * stepMs * 10000) / 10000);
      const x = omTraceClamp(((ms - s0) / span) * w, 0, w);
      const label = omTraceFormatRelClock(ms, precision);
      const lw = measureMono(label);
      let labelLeft = Math.round(x + 3);
      if (labelLeft < 2) labelLeft = 2;
      if (labelLeft + lw > w - 3) {
        labelLeft = Math.max(2, Math.floor(w - lw - 3));
      }
      const fitsInBounds = labelLeft >= 2 && (labelLeft + lw <= w - 2);
      const noCollision = labelLeft >= prevLabelRight + minLabelNetGap;
      const showLabel = fitsInBounds && noCollision;
      if (showLabel) {
        prevLabelRight = labelLeft + lw;
      }
      majors.push({
        ms,
        x,
        label,
        labelLeft,
        labelWidth: lw,
        showLabel
      });
    }
  }

  const minors = [];
  if (minorStepMs >= 0.02) {
    const mEps = minorStepMs * 1e-7;
    const fMin = Math.ceil((s0 - mEps) / minorStepMs);
    const lMin = Math.floor((s1 + mEps) / minorStepMs);
    if (lMin >= fMin && lMin - fMin <= 600) {
      for (let idx = fMin; idx <= lMin; idx += 1) {
        const ms = Math.max(0, Math.round(idx * minorStepMs * 10000) / 10000);
        const majorRatio = ms / stepMs;
        if (Math.abs(majorRatio - Math.round(majorRatio)) < 1e-4) continue;
        minors.push({ ms, x: omTraceClamp(((ms - s0) / span) * w, 0, w) });
      }
    }
  }
  return { stepMs, minorStepMs, precision, majors, minors };
}

function omTraceWrapCanvasCtx(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.moveTo === 'function' && typeof raw.stroke === 'function' && typeof raw.fillText === 'function' && typeof raw.measureText === 'function' && typeof raw.bezierCurveTo === 'function' && typeof raw.drawImage === 'function') {
    return raw;
  }
  const noop = () => {};
  return {
    setTransform: typeof raw.setTransform === 'function' ? raw.setTransform.bind(raw) : noop,
    translate: typeof raw.translate === 'function' ? raw.translate.bind(raw) : noop,
    clearRect: typeof raw.clearRect === 'function' ? raw.clearRect.bind(raw) : noop,
    save: typeof raw.save === 'function' ? raw.save.bind(raw) : noop,
    restore: typeof raw.restore === 'function' ? raw.restore.bind(raw) : noop,
    beginPath: typeof raw.beginPath === 'function' ? raw.beginPath.bind(raw) : noop,
    closePath: typeof raw.closePath === 'function' ? raw.closePath.bind(raw) : noop,
    moveTo: typeof raw.moveTo === 'function' ? raw.moveTo.bind(raw) : noop,
    lineTo: typeof raw.lineTo === 'function' ? raw.lineTo.bind(raw) : noop,
    bezierCurveTo: typeof raw.bezierCurveTo === 'function' ? raw.bezierCurveTo.bind(raw) : noop,
    arc: typeof raw.arc === 'function' ? raw.arc.bind(raw) : noop,
    rect: typeof raw.rect === 'function' ? raw.rect.bind(raw) : noop,
    roundRect: typeof raw.roundRect === 'function' ? raw.roundRect.bind(raw) : (typeof raw.rect === 'function' ? raw.rect.bind(raw) : noop),
    clip: typeof raw.clip === 'function' ? raw.clip.bind(raw) : noop,
    fill: typeof raw.fill === 'function' ? raw.fill.bind(raw) : noop,
    stroke: typeof raw.stroke === 'function' ? raw.stroke.bind(raw) : noop,
    fillRect: typeof raw.fillRect === 'function' ? raw.fillRect.bind(raw) : noop,
    strokeRect: typeof raw.strokeRect === 'function' ? raw.strokeRect.bind(raw) : noop,
    setLineDash: typeof raw.setLineDash === 'function' ? raw.setLineDash.bind(raw) : noop,
    fillText: typeof raw.fillText === 'function' ? raw.fillText.bind(raw) : noop,
    drawImage: typeof raw.drawImage === 'function' ? raw.drawImage.bind(raw) : noop,
    measureText: typeof raw.measureText === 'function' ? raw.measureText.bind(raw) : ((txt) => ({ width: String(txt || '').length * 6 })),
    set fillStyle(v) { try { raw.fillStyle = v; } catch { } },
    set strokeStyle(v) { try { raw.strokeStyle = v; } catch { } },
    set lineWidth(v) { try { raw.lineWidth = v; } catch { } },
    set lineCap(v) { try { raw.lineCap = v; } catch { } },
    set globalAlpha(v) { try { raw.globalAlpha = v; } catch { } },
    set font(v) { try { raw.font = v; } catch { } },
    set textBaseline(v) { try { raw.textBaseline = v; } catch { } },
    set textAlign(v) { try { raw.textAlign = v; } catch { } }
  };
}

function omTraceCreateSvgIcon(doc, name, size = 12) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => {
    const el = doc.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.appendChild(el);
  };
  if (name === 'zoom_in') {
    add('circle', { cx: 7, cy: 7, r: 4.5 });
    add('line', { x1: 10.5, y1: 10.5, x2: 14, y2: 14 });
    add('line', { x1: 7, y1: 5, x2: 7, y2: 9 });
    add('line', { x1: 5, y1: 7, x2: 9, y2: 7 });
  } else if (name === 'zoom_out') {
    add('circle', { cx: 7, cy: 7, r: 4.5 });
    add('line', { x1: 10.5, y1: 10.5, x2: 14, y2: 14 });
    add('line', { x1: 5, y1: 7, x2: 9, y2: 7 });
  } else if (name === 'undo') {
    add('path', { d: 'M3.5 6.5H10a3.5 3.5 0 1 1 0 7H6' });
    add('path', { d: 'M6 4L3.5 6.5L6 9' });
  } else if (name === 'reset') {
    add('path', { d: 'M3 8a5 5 0 1 0 1.4-3.5L3 6' });
    add('path', { d: 'M3 3v3h3' });
  } else if (name === 'magnet') {
    add('path', { d: 'M4 3v5a4 4 0 0 0 8 0V3' });
    add('line', { x1: 4, y1: 5.5, x2: 6, y2: 5.5 });
    add('line', { x1: 10, y1: 5.5, x2: 12, y2: 5.5 });
  } else if (name === 'drawer') {
    add('rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 1.5 });
    add('line', { x1: 9.5, y1: 2.5, x2: 9.5, y2: 13.5 });
  } else if (name === 'close') {
    add('line', { x1: 4, y1: 4, x2: 12, y2: 12 });
    add('line', { x1: 12, y1: 4, x2: 4, y2: 12 });
  } else if (name === 'chevron') {
    add('path', { d: 'M4.5 6l3.5 3.5L11.5 6' });
  } else if (name === 'alert') {
    add('path', { d: 'M8 2.5L14 13H2L8 2.5z' });
    add('line', { x1: 8, y1: 6.5, x2: 8, y2: 9.5 });
    add('circle', { cx: 8, cy: 11.3, r: 0.5, fill: 'currentColor' });
  } else if (name === 'link') {
    add('path', { d: 'M4 5h4a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2h1' });
    add('circle', { cx: 3, cy: 5, r: 1.2, fill: 'currentColor' });
    add('circle', { cx: 13, cy: 11, r: 1.2, fill: 'currentColor' });
  }
  return svg;
}

function omTraceEnsureStyles(containerEl) {
  if (!containerEl) return;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;
  const root = typeof containerEl.getRootNode === 'function' ? containerEl.getRootNode() : doc;
  const target = root && root.nodeType === 11 ? root : (doc.head || containerEl);
  if (!target || target.querySelector?.(`#${OM_TRACE_STYLE_ID}`)) return;
  const style = doc.createElement('style');
  style.id = OM_TRACE_STYLE_ID;
  style.setAttribute('data-om-view-style', 'trace');
  style.textContent = `
    .om-trace-root {
      --om-accent: var(--ag-host-accent, var(--primary, #3B82F6));
      --om-bg: var(--ag-custom-panel-bg, var(--ag-host-chat-bg, var(--ag-host-theme-bg, var(--ag-host-bg, var(--background, #141519)))));
      --om-card: var(--ag-panel-card, var(--ag-host-card, var(--card, rgba(255, 255, 255, 0.038))));
      --om-elev: color-mix(in srgb, var(--om-card) 82%, var(--om-text) 5%);
      --om-border: var(--ag-host-border, var(--border, rgba(148, 163, 184, 0.18)));
      --om-border-strong: color-mix(in srgb, var(--om-border) 150%, transparent);
      --om-text: var(--ag-host-fg, var(--foreground, #eceef4));
      --om-muted: var(--ag-host-fg-muted, var(--muted-foreground, #94a3b8));
      --om-lane-input: var(--ag-viz-user-mid, #59A167);
      --om-lane-model: var(--ag-viz-output-mid, #9B82E0);
      --om-lane-tool: var(--ag-viz-tool-mid, #BF8128);
      --om-lane-think: var(--ag-viz-thinking-mid, #D56C9E);
      --om-lane-sub: var(--ag-viz-injection-mid, #8A9947);
      --om-lane-err: var(--ag-viz-status-error, #C53030);
      --om-amber: #D99126;
      --om-cyan: #22B8CF;
      --om-drawer-bg: color-mix(in srgb, var(--om-bg) 96%, var(--om-text) 4%);
      display: flex;
      flex-direction: column;
      height: 100%;
      width: 100%;
      min-height: 0;
      min-width: 0;
      overflow: hidden;
      box-sizing: border-box;
      container-type: inline-size;
      container-name: om-trace;
      background: var(--om-bg);
      color: var(--om-text);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 12px;
      line-height: 1.45;
      font-variant-numeric: tabular-nums;
    }
    .om-trace-root *, .om-trace-root *::before, .om-trace-root *::after {
      box-sizing: border-box;
    }
    .om-trace-root[data-theme="light"]:not([data-panel-tone="dark"]),
    .om-trace-root[data-panel-tone="light"] {
      --om-bg: var(--ag-custom-panel-bg, var(--ag-host-chat-bg, var(--ag-host-theme-bg, var(--ag-host-bg, var(--background, #f6f7fa)))));
      --om-card: var(--ag-panel-card, var(--ag-host-card, #ffffff));
      --om-border: var(--ag-host-border, rgba(24, 24, 27, 0.12));
      --om-text: var(--ag-host-fg, #18181b);
      --om-muted: var(--ag-host-fg-muted, #52525b);
      --om-drawer-bg: color-mix(in srgb, var(--om-card) 98%, var(--om-bg) 2%);
    }
    .om-trace-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 12px;
      border-bottom: 1px solid var(--om-border);
      background: var(--om-card);
      flex-shrink: 0;
      flex-wrap: wrap;
      min-width: 0;
    }
    .om-trace-modes {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      flex-wrap: wrap;
    }
    .om-tl-zoom-ctrls {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    .om-trace-modes[hidden],
    .om-trace-right-tools[hidden],
    .om-tl-zoom-ctrls[hidden],
    .om-trace-stage-shell[hidden],
    .om-trace-swimlane-wrap[hidden],
    .om-trace-scroll[hidden],
    .om-trace-range-chip[hidden],
    .om-trace-pill[hidden],
    .om-kx-stage[hidden],
    .om-tl-file-focus-btn[hidden],
    .om-tl-drawer-back[hidden],
    .om-tl-wf-tooltip[hidden],
    .om-tl-hover-tip[hidden] {
      display: none !important;
    }
    .om-trace-pill {
      appearance: none;
      border: 1px solid transparent;
      background: transparent;
      color: var(--om-muted);
      border-radius: 999px;
      padding: 3px 9px;
      font: inherit;
      font-size: 11px;
      font-weight: 450;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
      transition: background-color 150ms ease-out, color 150ms ease-out, border-color 150ms ease-out, transform 120ms ease-out;
    }
    .om-trace-pill:hover:not(:disabled) {
      color: var(--om-text);
      background: rgba(148, 163, 184, 0.12);
    }
    .om-trace-pill:active:not(:disabled) {
      transform: scale(0.97);
    }
    .om-trace-pill:disabled {
      opacity: 0.42;
      cursor: default;
    }
    .om-trace-pill.is-bordered {
      border-color: var(--om-border);
      background: rgba(148, 163, 184, 0.06);
    }
    .om-trace-pill.is-active {
      color: var(--om-text);
      background: color-mix(in srgb, var(--om-accent) 18%, transparent);
      border-color: color-mix(in srgb, var(--om-accent) 46%, transparent);
    }
    .om-trace-pill.is-primary {
      color: #ffffff;
      background: var(--om-accent);
      border-color: var(--om-accent);
    }
    .om-trace-pill.is-anom {
      border-color: rgba(213, 108, 158, 0.36);
      color: var(--om-lane-think);
    }
    .om-trace-pill.is-anom.is-active {
      background: rgba(213, 108, 158, 0.16);
      border-color: var(--om-lane-think);
      color: var(--om-lane-think);
    }
    .om-tl-zoom-badge {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 10.5px;
      font-weight: 500;
      color: var(--om-accent);
      padding: 2px 6px;
      border-radius: 6px;
      background: rgba(148, 163, 184, 0.08);
      border: 1px solid var(--om-border);
      min-width: 48px;
      text-align: center;
    }
    .om-trace-right-tools {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-left: auto;
      min-width: 0;
      flex-wrap: wrap;
    }
    .om-trace-range-chip {
      font-size: 10.5px;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--ag-viz-fresh-strong, #3B6FD8) 45%, transparent);
      background: var(--ag-viz-fresh-tint, rgba(91, 141, 239, 0.12));
      color: var(--om-text);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .om-trace-count {
      font-size: 11px;
      color: var(--om-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .om-trace-search {
      height: 25px;
      width: 176px;
      max-width: 42vw;
      padding: 0 9px;
      border-radius: 7px;
      border: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.08);
      color: var(--om-text);
      font-size: 11px;
      outline: none;
      box-shadow: none;
    }
    .om-trace-search:focus,
    .om-trace-search:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--om-border);
    }
    .om-trace-stage-shell {
      position: relative;
      flex: 1 1 auto;
      min-height: 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .om-trace-timeline-body {
      flex: 1 1 auto;
      min-height: 0;
      min-width: 0;
      overflow-y: auto;
      overflow-x: hidden;
      display: flex;
      flex-direction: column;
    }
    .om-tl-turnbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 12px;
      border-bottom: 1px solid var(--om-border);
      background: var(--om-card);
      flex-shrink: 0;
      flex-wrap: wrap;
      min-width: 0;
    }
    .om-tl-turn-pills {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: nowrap;
      overflow-x: auto;
      max-width: 100%;
      scrollbar-width: none;
    }
    .om-tl-turn-pills::-webkit-scrollbar { display: none; }
    .om-tl-turn-meta {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 10.5px;
      color: var(--om-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
    }
    .om-tl-milestones-row {
      display: flex;
      align-items: center;
      gap: 5px;
      padding: 4px 12px;
      border-bottom: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.025);
      flex-shrink: 0;
      flex-wrap: wrap;
      min-width: 0;
    }
    .om-tl-ms-title {
      font-size: 10px;
      font-weight: 500;
      color: var(--om-muted);
      margin-right: 2px;
    }
    .om-tl-board {
      display: flex;
      align-items: stretch;
      border-bottom: 1px solid var(--om-border);
      background: var(--om-bg);
      flex-shrink: 0;
      min-width: 0;
      position: relative;
    }
    .om-tl-lane-headers {
      width: 132px;
      flex: 0 0 132px;
      border-right: 1px solid var(--om-border);
      background: var(--om-card);
      user-select: none;
    }
    .om-tl-lh-item {
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 0 8px;
      border-bottom: 1px solid var(--om-border);
      overflow: hidden;
    }
    .om-tl-lh-item:last-child { border-bottom: none; }
    .om-tl-lh-top {
      font-size: 10.5px;
      font-weight: 500;
      color: var(--om-text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .om-tl-lh-sub {
      font-size: 9.5px;
      color: var(--om-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .om-tl-canvas-wrap {
      flex: 1 1 auto;
      min-width: 0;
      position: relative;
      overflow: hidden;
      user-select: none;
      touch-action: none;
    }
    .om-tl-main-canvas {
      display: block;
      width: 100%;
      height: 232px;
      cursor: crosshair;
    }
    .om-tl-ruler-overlay {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 34px;
      overflow: hidden;
      pointer-events: none;
      z-index: 4;
      user-select: none;
    }
    .om-tl-ruler-tick {
      position: absolute;
      top: 2px;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 9.5px;
      font-weight: 500;
      line-height: 11px;
      color: var(--om-muted);
      white-space: nowrap;
      pointer-events: none;
    }
    .om-tl-ruler-flag {
      position: absolute;
      top: 16px;
      height: 16px;
      padding: 0 6px;
      border-radius: 8px;
      border: 1px solid currentColor;
      background: #1e212b;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 9.5px;
      font-weight: 500;
      line-height: 14px;
      display: inline-flex;
      align-items: center;
      white-space: nowrap;
      pointer-events: none;
    }
    .om-trace-root[data-theme="light"]:not([data-panel-tone="dark"]) .om-tl-ruler-flag,
    .om-trace-root[data-panel-tone="light"] .om-tl-ruler-flag {
      background: #ffffff;
    }
    .om-tl-float-bar {
      position: absolute;
      top: 0;
      left: 0;
      z-index: 25;
      display: none;
      align-items: center;
      gap: 3px;
      padding: 3px 5px;
      border-radius: 999px;
      background: var(--om-drawer-bg);
      border: 1px solid var(--om-accent);
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.36);
      transform: translate3d(0, 0, 0);
    }
    .om-tl-float-bar.is-visible {
      display: inline-flex;
    }
    .om-tl-float-chip {
      appearance: none;
      border: none;
      background: transparent;
      color: var(--om-text);
      border-radius: 999px;
      padding: 2px 8px;
      font: inherit;
      font-size: 10.5px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
      transition: background-color 120ms ease, transform 120ms ease;
    }
    .om-tl-float-chip:hover { background: rgba(148, 163, 184, 0.14); }
    .om-tl-float-chip:active { transform: scale(0.97); }
    .om-tl-float-chip.is-zoom {
      background: var(--om-accent);
      color: #ffffff;
    }
    .om-trace-swimlane-wrap {
      position: relative;
      padding: 6px 12px 5px;
      border-bottom: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.025);
      flex-shrink: 0;
      touch-action: none;
      user-select: none;
    }
    .om-trace-swimlane-wrap.is-dragging,
    .om-trace-swimlane-wrap.is-dragging * { cursor: grabbing !important; }
    .om-trace-swimlane-svg {
      display: block;
      width: 100%;
      height: 54px;
      overflow: visible;
      cursor: grab;
      transition: opacity 160ms ease-out;
    }
    .om-trace-swimlane-svg:hover { opacity: 0.95; }
    .om-trace-swimlane-svg:active { cursor: grabbing; opacity: 0.9; }
    .om-trace-swimlane-svg:focus-visible { outline: 2px solid var(--om-accent); outline-offset: 1px; }
    .om-trace-swimlane-svg text { pointer-events: none; cursor: default; }
    .om-trace-swimlane-wrap rect[data-om-node-id]:hover {
      stroke: var(--ag-viz-output-strong, #7A5AC8);
      stroke-width: 1.5;
      opacity: 1;
    }
    .om-trace-hover-tip {
      position: absolute;
      right: 12px;
      top: 5px;
      padding: 2px 8px;
      border-radius: 6px;
      background: var(--om-drawer-bg);
      border: 1px solid var(--om-border);
      color: var(--om-text);
      font-size: 10.5px;
      pointer-events: none;
      white-space: nowrap;
      max-width: 72%;
      overflow: hidden;
      text-overflow: ellipsis;
      z-index: 4;
    }
    .om-tl-filter-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 5px 12px;
      border-bottom: 1px solid var(--om-border);
      background: var(--om-card);
      flex-shrink: 0;
      flex-wrap: wrap;
      min-width: 0;
    }
    .om-tl-filter-pills {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    .om-tl-file-focus-btn {
      appearance: none;
      border: 1px solid color-mix(in srgb, var(--om-lane-input) 50%, transparent);
      background: rgba(89, 161, 103, 0.14);
      color: var(--om-lane-input);
      border-radius: 999px;
      padding: 2px 8px;
      font: inherit;
      font-size: 10.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
    }
    .om-tl-analytics {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      padding: 8px 12px;
      border-bottom: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.02);
      flex-shrink: 0;
      min-width: 0;
    }
    .om-tl-acard {
      background: var(--om-card);
      border: 1px solid var(--om-border);
      border-radius: 8px;
      padding: 7px 9px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      min-width: 0;
    }
    .om-tl-acard-hd {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10.5px;
      font-weight: 500;
      color: var(--om-muted);
    }
    .om-tl-acard-kpis {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 3px 6px;
      border-radius: 5px;
      background: rgba(148, 163, 184, 0.06);
      font-size: 10px;
      color: var(--om-text);
      min-width: 0;
    }
    .om-tl-alist {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .om-tl-arow {
      appearance: none;
      width: 100%;
      text-align: left;
      font: inherit;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 3px 6px;
      border-radius: 5px;
      border: 1px solid transparent;
      background: rgba(148, 163, 184, 0.05);
      color: var(--om-text);
      font-size: 10.5px;
      cursor: pointer;
      min-width: 0;
      transition: background-color 120ms ease, border-color 120ms ease, transform 100ms ease;
    }
    .om-tl-arow:hover {
      background: rgba(148, 163, 184, 0.12);
      border-color: var(--om-border);
    }
    .om-tl-arow:active { transform: scale(0.97); }
    .om-tl-arow.is-active {
      border-color: var(--om-accent);
      background: color-mix(in srgb, var(--om-accent) 15%, transparent);
    }
    .om-tl-arow-main {
      display: flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
      flex: 1 1 auto;
      overflow: hidden;
    }
    .om-tl-arow-txt {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .om-tl-dot {
      display: inline-block;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .om-tl-stack-bar {
      display: flex;
      height: 7px;
      border-radius: 999px;
      overflow: hidden;
      background: rgba(148, 163, 184, 0.14);
      gap: 1px;
    }
    .om-tl-stack-seg { height: 100%; min-width: 2px; }
    .om-tl-attr-legend {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 2px 5px;
      font-size: 9.5px;
      color: var(--om-muted);
    }
    .om-tl-attr-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 3px;
      min-width: 0;
    }
    .om-tl-diag-note {
      font-size: 10px;
      color: var(--om-muted);
      padding: 3px 6px;
      border-radius: 5px;
      background: rgba(148, 163, 184, 0.06);
      overflow-wrap: anywhere;
    }
    .om-tl-wb-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 12px;
      border-bottom: 1px solid var(--om-border);
      background: var(--om-card);
      flex-shrink: 0;
      flex-wrap: wrap;
      min-width: 0;
    }
    .om-tl-wb-left {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .om-tl-layout-pills {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 8px;
      border: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.06);
      flex-wrap: wrap;
    }
    .om-tl-workbench {
      display: flex;
      flex: 1 1 auto;
      min-height: 260px;
      min-width: 0;
      background: var(--om-bg);
    }
    .om-tl-workbench[data-layout="tree"] .om-tl-log-pane { display: none; }
    .om-tl-workbench[data-layout="tree"] .om-tl-tree-pane { width: 100%; flex: 1 1 100%; border-right: none; }
    .om-tl-workbench[data-layout="log"] .om-tl-tree-pane { display: none; }
    .om-tl-workbench[data-layout="log"] .om-tl-log-pane { width: 100%; flex: 1 1 100%; }
    .om-tl-tree-pane {
      width: 54%;
      flex: 0 0 54%;
      border-right: 1px solid var(--om-border);
      display: flex;
      flex-direction: column;
      min-width: 0;
      background: var(--om-card);
    }
    .om-tl-pane-hd {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      height: 26px;
      padding: 0 10px;
      border-bottom: 1px solid var(--om-border);
      font-size: 10.5px;
      font-weight: 500;
      color: var(--om-muted);
      flex-shrink: 0;
    }
    .om-tl-wf-scroll {
      position: relative;
      flex: 1 1 auto;
      min-height: 180px;
      max-height: 360px;
      overflow-y: auto;
      overflow-x: hidden;
    }
    .om-tl-wf-inner {
      display: flex;
      align-items: stretch;
      min-width: 0;
      position: relative;
    }
    .om-tl-wf-tree-col {
      width: 46%;
      flex: 0 0 46%;
      border-right: 1px solid var(--om-border);
      min-width: 0;
      background: var(--om-card);
    }
    .om-tl-wf-gantt-col {
      flex: 1 1 54%;
      min-width: 90px;
      position: relative;
      overflow: hidden;
      background: var(--om-bg);
    }
    .om-tl-wf-canvas {
      display: block;
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      cursor: pointer;
    }
    .om-tl-main-canvas:hover,
    .om-tl-wf-canvas:hover {
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--om-accent) 35%, transparent);
    }
    .om-tl-main-canvas:active,
    .om-tl-wf-canvas:active,
    .om-tl-main-canvas:focus-visible,
    .om-tl-wf-canvas:focus-visible {
      outline: 1.5px solid var(--om-accent);
      outline-offset: -2px;
    }
    .om-tl-wf-row {
      width: 100%;
      box-sizing: border-box;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: start;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 5px;
      height: 26px;
      padding: 0 8px;
      border-bottom: 1px solid color-mix(in srgb, var(--om-border) 60%, transparent);
      font-size: 11px;
      cursor: pointer;
      min-width: 0;
      user-select: none;
      transition: background-color 110ms ease;
    }
    .om-tl-wf-row:hover { background: rgba(148, 163, 184, 0.08); }
    .om-tl-wf-row.is-turn {
      background: rgba(148, 163, 184, 0.07);
      font-weight: 500;
    }
    .om-tl-wf-row.is-hit {
      background: color-mix(in srgb, var(--om-accent) 12%, transparent);
    }
    .om-tl-wf-row.is-selected {
      background: color-mix(in srgb, var(--om-accent) 18%, transparent);
      box-shadow: inset 2px 0 0 var(--om-accent);
    }
    .om-tl-wf-row.is-dim { opacity: 0.38; }
    .om-tl-wf-row:active {
      background: color-mix(in srgb, var(--om-accent) 26%, transparent);
    }
    .om-tl-wf-row-left {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      flex: 1 1 auto;
      overflow: hidden;
    }
    .om-tl-wf-row-title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--om-text);
    }
    .om-tl-wf-row-dur {
      flex-shrink: 0;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 10px;
      color: var(--om-muted);
    }
    .om-tl-caret {
      display: inline-flex;
      color: var(--om-muted);
      transition: transform 120ms ease;
      flex-shrink: 0;
    }
    .om-tl-caret.is-closed {
      transform: rotate(-90deg);
    }
    .om-tl-tag-mini {
      font-size: 9px;
      padding: 0 4px;
      border-radius: 3px;
      background: rgba(217, 145, 38, 0.16);
      color: var(--om-amber);
      flex-shrink: 0;
    }
    .om-tl-wf-tooltip,
    .om-tl-hover-tip {
      position: absolute;
      top: 0;
      left: 0;
      z-index: 50;
      padding: 6px 9px;
      border-radius: 7px;
      background: var(--om-drawer-bg);
      border: 1px solid var(--om-border);
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.36);
      color: var(--om-text);
      font-size: 10.5px;
      line-height: 1.4;
      max-width: 310px;
      pointer-events: none;
      transform: translate3d(0, 0, 0);
    }
    .om-tl-tip-line1 {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .om-tl-tip-line2 {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 10px;
      color: var(--om-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 2px;
    }
    .om-tl-log-pane {
      width: 46%;
      flex: 1 1 46%;
      display: flex;
      flex-direction: column;
      min-width: 0;
      background: var(--om-bg);
    }
    .om-trace-scroll {
      flex: 1 1 auto;
      min-height: 180px;
      max-height: 360px;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 5px 8px 14px;
    }
    .om-trace-row {
      position: relative;
      border-radius: 6px;
      margin-bottom: 2px;
      border-left: 3px solid var(--om-lane-model);
      background: transparent;
      transition: background-color 120ms ease;
    }
    .om-trace-row:hover {
      background: rgba(148, 163, 184, 0.08);
    }
    .om-trace-row.is-expanded,
    .om-trace-row.is-selected {
      background: color-mix(in srgb, var(--om-accent) 12%, transparent);
      margin-bottom: 5px;
    }
    .om-trace-row.is-dim { opacity: 0.38; }
    .om-trace-row[data-lane="input"] { border-left-color: var(--om-lane-input); }
    .om-trace-row[data-lane="model"] { border-left-color: var(--om-lane-model); }
    .om-trace-row[data-lane="tool"] { border-left-color: var(--om-lane-tool); }
    .om-trace-row[data-status="error"] { border-left-color: var(--om-lane-err); }
    .om-trace-row-hdr {
      display: flex;
      align-items: center;
      gap: 7px;
      min-height: 27px;
      padding: 3px 7px;
      cursor: pointer;
      user-select: none;
      transition: transform 65ms ease, filter 65ms ease;
    }
    .om-trace-row-hdr:active {
      transform: scale(0.992);
      filter: brightness(0.94);
    }
    .om-trace-ts {
      flex: 0 0 auto;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 10px;
      color: var(--om-muted);
      min-width: 50px;
    }
    .om-trace-role {
      flex: 0 0 auto;
      font-size: 10px;
      font-weight: 450;
      padding: 1px 6px;
      border-radius: 4px;
      line-height: 1.35;
      white-space: nowrap;
    }
    .om-trace-role[data-role="context"] {
      background: var(--ag-viz-user-tint, rgba(89, 161, 103, 0.12));
      color: var(--ag-viz-user-strong, #2F7A40);
    }
    .om-trace-role[data-role="assistant"] {
      background: var(--ag-viz-output-tint, rgba(155, 130, 224, 0.12));
      color: var(--ag-viz-output-strong, #7A5AC8);
    }
    .om-trace-role[data-role="tool"] {
      background: var(--ag-viz-tool-tint, rgba(191, 129, 40, 0.12));
      color: var(--ag-viz-tool-strong, #946014);
    }
    .om-trace-label {
      flex: 0 0 auto;
      font-weight: 450;
      color: var(--om-text);
      max-width: 148px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .om-trace-summary {
      flex: 1 1 auto;
      min-width: 0;
      color: var(--om-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .om-trace-meta {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 10px;
      color: var(--om-muted);
      white-space: nowrap;
    }
    .om-trace-err-badge {
      color: var(--ag-viz-status-error, #C53030);
      font-weight: 500;
    }
    .om-trace-detail {
      padding: 7px 10px 9px 12px;
      border-top: 1px dashed var(--om-border);
      display: flex;
      flex-direction: column;
      gap: 6px;
      animation: omTraceDetailIn 150ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    @keyframes omTraceDetailIn {
      from { opacity: 0; transform: translate3d(0, -4px, 0); }
      to { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    .om-trace-detail-sec-title {
      font-size: 10px;
      font-weight: 450;
      color: var(--om-muted);
      margin-bottom: 2px;
    }
    .om-trace-pre {
      margin: 0;
      padding: 7px 9px;
      border-radius: 6px;
      background: rgba(0, 0, 0, 0.22);
      border: 1px solid var(--om-border);
      color: var(--om-text);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 10.5px;
      line-height: 1.48;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
      max-height: 220px;
      overflow-y: auto;
    }
    .om-trace-root[data-theme="light"] .om-trace-pre {
      background: rgba(15, 23, 42, 0.045);
    }
    .om-trace-jump-btn {
      align-self: flex-start;
      appearance: none;
      border: 1px solid color-mix(in srgb, var(--om-accent) 42%, transparent);
      background: color-mix(in srgb, var(--om-accent) 14%, transparent);
      color: var(--om-text);
      border-radius: 6px;
      padding: 3px 9px;
      font: inherit;
      font-size: 11px;
      cursor: pointer;
      transition: transform 65ms ease, filter 65ms ease;
    }
    .om-trace-jump-btn:active:not(:disabled) {
      transform: scale(0.97);
      filter: brightness(0.92);
    }
    .om-tl-drawer {
      position: absolute;
      top: 0;
      right: 0;
      bottom: 0;
      width: 344px;
      max-width: calc(100% - 12px);
      background: var(--om-drawer-bg);
      border-left: 1px solid var(--om-border);
      box-shadow: -10px 0 28px rgba(0, 0, 0, 0.34);
      z-index: 40;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: translate3d(104%, 0, 0);
      opacity: 0;
      pointer-events: none;
      transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;
    }
    .om-tl-drawer.is-open {
      transform: translate3d(0, 0, 0);
      opacity: 1;
      pointer-events: auto;
    }
    .om-tl-drawer-hd {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 8px 10px;
      border-bottom: 1px solid var(--om-border);
      background: var(--om-card);
      flex-shrink: 0;
    }
    .om-tl-drawer-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      font-weight: 500;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .om-tl-drawer-body {
      flex: 1 1 auto;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 9px 10px 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .om-tl-d-sec {
      padding: 8px 9px;
      border-radius: 7px;
      background: var(--om-card);
      border: 1px solid var(--om-border);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .om-tl-d-sec-hd {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10px;
      font-weight: 500;
      color: var(--om-muted);
    }
    .om-tl-d-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 5px;
    }
    .om-tl-d-kpi {
      padding: 5px 7px;
      border-radius: 5px;
      background: rgba(148, 163, 184, 0.06);
      border: 1px solid color-mix(in srgb, var(--om-border) 65%, transparent);
    }
    .om-tl-d-kpi-k { font-size: 9.5px; color: var(--om-muted); }
    .om-tl-d-kpi-v { font-size: 11.5px; font-weight: 500; color: var(--om-text); margin-top: 1px; }
    .om-tl-diff-add { display: block; color: #49B49B; background: rgba(73, 180, 155, 0.12); padding: 0 3px; }
    .om-tl-diff-del { display: block; color: #F87171; background: rgba(248, 113, 113, 0.12); padding: 0 3px; }
    .om-trace-empty {
      padding: 32px 18px;
      text-align: center;
      color: var(--om-muted);
    }
    .om-trace-empty-title {
      font-size: 13px;
      font-weight: 450;
      color: var(--om-text);
      margin-bottom: 4px;
    }
    .om-trace-view-switch {
      position: relative;
      display: inline-grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: center;
      padding: 2px;
      border-radius: 999px;
      border: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.08);
      flex-shrink: 0;
    }
    .om-trace-view-slider {
      position: absolute;
      top: 2px;
      bottom: 2px;
      left: 2px;
      width: calc(50% - 2px);
      border-radius: 999px;
      background: color-mix(in srgb, var(--om-accent) 20%, var(--om-card));
      border: 1px solid color-mix(in srgb, var(--om-accent) 44%, transparent);
      transform: translate3d(0, 0, 0);
      transition: transform 170ms cubic-bezier(0.23, 1, 0.32, 1), width 170ms cubic-bezier(0.23, 1, 0.32, 1);
      pointer-events: none;
      z-index: 0;
    }
    .om-trace-view-btn {
      position: relative;
      z-index: 1;
      appearance: none;
      border: none;
      background: transparent;
      color: var(--om-muted);
      border-radius: 999px;
      padding: 4px 11px;
      font: inherit;
      font-size: 11.5px;
      font-weight: 450;
      line-height: 1.25;
      white-space: nowrap;
      cursor: pointer;
      outline: none;
      transition: color 150ms ease, transform 140ms cubic-bezier(0.23, 1, 0.32, 1);
    }
    @media (hover: hover) and (pointer: fine) {
      .om-trace-view-btn:hover:not(.is-active) {
        color: var(--om-text);
      }
    }
    .om-trace-view-btn:active:not(:disabled) {
      transform: scale(0.97);
    }
    .om-trace-view-btn:focus-visible,
    .om-trace-pill:focus-visible,
    .om-trace-row-hdr:focus-visible,
    .om-trace-jump-btn:focus-visible,
    .om-tl-arow:focus-visible,
    .om-tl-wf-row:focus-visible {
      outline: 1.5px solid var(--om-accent);
      outline-offset: 1px;
    }
    .om-trace-view-btn.is-active {
      color: var(--om-text);
    }
    .om-kx-stage {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 12px 14px 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      font-variant-numeric: tabular-nums;
    }
    .om-kx-summary-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding: 8px 12px;
      border-radius: 10px;
      border: 1px solid var(--om-border);
      background: var(--om-card);
    }
    .om-kx-summary-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .om-kx-status-dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: #16A37F;
      flex-shrink: 0;
    }
    .om-kx-status-dot.is-running {
      background: var(--om-accent);
    }
    .om-kx-status-pill {
      font-size: 11px;
      font-weight: 450;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--om-border);
      color: var(--om-text);
      background: rgba(148, 163, 184, 0.10);
    }
    .om-kx-status-pill.is-running {
      border-color: color-mix(in srgb, var(--om-accent) 44%, transparent);
      background: color-mix(in srgb, var(--om-accent) 16%, transparent);
    }
    .om-kx-summary-meta {
      font-size: 11.5px;
      color: var(--om-muted);
      font-weight: 400;
    }
    .om-kx-summary-right {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-left: auto;
    }
    .om-kx-bottleneck-pill {
      font-size: 10.5px;
      font-weight: 450;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid rgba(217, 145, 38, 0.36);
      background: rgba(217, 145, 38, 0.12);
      color: #D99126;
    }
    .om-trace-root[data-theme="light"] .om-kx-bottleneck-pill {
      color: #A16207;
      border-color: rgba(161, 98, 7, 0.32);
    }
    .om-kx-pipeline {
      display: flex;
      align-items: stretch;
      gap: 5px;
      flex-wrap: nowrap;
      overflow-x: auto;
      overflow-y: hidden;
      padding-bottom: 5px;
    }
    .om-kx-pipeline[data-native-scrollbar="true"]::-webkit-scrollbar {
      display: block !important;
      width: 4px !important;
      height: 4px !important;
    }
    .om-kx-pipeline[data-native-scrollbar="true"]::-webkit-scrollbar-button {
      display: none !important;
      width: 0 !important;
      height: 0 !important;
    }
    .om-kx-pipeline[data-native-scrollbar="true"]::-webkit-scrollbar-track,
    .om-kx-pipeline[data-native-scrollbar="true"]::-webkit-scrollbar-corner {
      background: transparent !important;
    }
    .om-kx-pipeline[data-native-scrollbar="true"]::-webkit-scrollbar-thumb {
      background: var(--ag-scrollbar-thumb, rgba(255, 255, 255, 0.30)) !important;
      border-radius: 999px !important;
    }
    .om-kx-pipeline[data-native-scrollbar="true"]::-webkit-scrollbar-thumb:hover {
      background: var(--ag-scrollbar-hover, rgba(255, 255, 255, 0.50)) !important;
    }
    .om-trace-root[data-theme="light"] .om-kx-pipeline[data-native-scrollbar="true"]::-webkit-scrollbar-thumb {
      background: rgba(15, 23, 42, 0.28) !important;
    }
    .om-kx-node {
      flex: 1 1 0;
      min-width: 112px;
      appearance: none;
      text-align: left;
      padding: 8px 9px;
      border-radius: 9px;
      border: 1px solid var(--om-border);
      background: var(--om-card);
      color: var(--om-text);
      font: inherit;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 4px;
      outline: none;
      transition: border-color 150ms ease, background-color 150ms ease, transform 140ms cubic-bezier(0.23, 1, 0.32, 1);
    }
    @media (hover: hover) and (pointer: fine) {
      .om-kx-node:hover { background: rgba(148, 163, 184, 0.08); }
    }
    .om-kx-node:active:not(:disabled) { transform: scale(0.97); }
    .om-kx-node:focus-visible { outline: 2px solid var(--om-accent); outline-offset: 1px; }
    .om-kx-node.is-active {
      border-color: color-mix(in srgb, var(--om-accent) 55%, var(--om-border));
      background: color-mix(in srgb, var(--om-accent) 10%, var(--om-card));
    }
    .om-kx-node.is-selected {
      border-color: var(--om-accent);
      background: color-mix(in srgb, var(--om-accent) 14%, var(--om-card));
    }
    .om-kx-node-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .om-kx-node-code { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 500; color: var(--om-text); }
    .om-kx-node-sw { width: 7px; height: 7px; border-radius: 2px; flex-shrink: 0; }
    .om-kx-node-dur { font-size: 11px; font-weight: 450; color: var(--om-muted); }
    .om-kx-node-name { font-size: 11.5px; font-weight: 450; color: var(--om-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .om-kx-node-hl { font-size: 10.5px; font-weight: 400; color: var(--om-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .om-kx-arrow { flex: 0 0 auto; align-self: center; color: var(--om-muted); opacity: 0.52; font-size: 11px; user-select: none; }
    .om-kx-card { padding: 10px 12px; border-radius: 10px; border: 1px solid var(--om-border); background: var(--om-card); display: flex; flex-direction: column; gap: 8px; }
    .om-kx-card-hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .om-kx-card-title { font-size: 12px; font-weight: 500; color: var(--om-text); }
    .om-kx-card-sub { font-size: 11px; font-weight: 400; color: var(--om-muted); }
    .om-kx-ratio-bar { display: flex; align-items: stretch; width: 100%; height: 10px; border-radius: 999px; overflow: hidden; background: rgba(148, 163, 184, 0.14); gap: 1.5px; }
    .om-kx-ratio-seg { height: 100%; min-width: 3px; border-radius: 2px; }
    .om-kx-ratio-badges { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
    .om-kx-ratio-badge { display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--om-border); background: rgba(148, 163, 184, 0.05); font-size: 11px; color: var(--om-text); }
    .om-kx-ratio-badge-muted { color: var(--om-muted); }
    .om-kx-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .om-kx-inj-cats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
    .om-kx-inj-cat { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 5px 8px; border-radius: 7px; background: rgba(148, 163, 184, 0.06); font-size: 11px; }
    .om-kx-inj-cat-lbl { color: var(--om-muted); }
    .om-kx-inj-cat-val { color: var(--om-text); font-weight: 450; }
    .om-kx-inj-list { display: flex; flex-direction: column; gap: 4px; }
    .om-kx-inj-row { display: flex; align-items: center; gap: 8px; padding: 4px 6px; border-radius: 6px; background: rgba(148, 163, 184, 0.04); font-size: 11px; }
    .om-kx-inj-tag { flex-shrink: 0; font-size: 10px; padding: 1px 6px; border-radius: 4px; background: rgba(126, 141, 163, 0.16); color: var(--om-text); }
    .om-kx-inj-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--om-text); }
    .om-kx-inj-tok { flex-shrink: 0; color: var(--om-muted); font-size: 10.5px; }
    .om-kx-safety-split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .om-kx-safety-box { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--om-border); background: rgba(148, 163, 184, 0.045); display: flex; flex-direction: column; gap: 4px; }
    .om-kx-safety-box.is-local { border-color: rgba(22, 163, 127, 0.34); background: rgba(22, 163, 127, 0.07); }
    .om-kx-safety-box.is-cloud { border-color: rgba(201, 106, 43, 0.38); background: rgba(201, 106, 43, 0.08); }
    .om-kx-safety-title { font-size: 11.5px; font-weight: 500; color: var(--om-text); }
    .om-kx-safety-metric { font-size: 15px; font-weight: 500; color: var(--om-text); }
    .om-kx-safety-desc { font-size: 10.5px; color: var(--om-muted); }
    .om-kx-subsignals { display: flex; flex-direction: column; gap: 6px; padding-top: 4px; border-top: 1px dashed var(--om-border); }
    .om-kx-subsig-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; }
    .om-kx-stream-bar { display: flex; width: 100%; height: 6px; border-radius: 999px; overflow: hidden; background: rgba(148, 163, 184, 0.14); gap: 1px; }
    .om-kx-table-wrap { width: 100%; overflow-x: auto; }
    .om-kx-table { width: 100%; border-collapse: collapse; font-size: 11px; }
    .om-kx-table th { text-align: left; font-weight: 450; color: var(--om-muted); padding: 5px 8px; border-bottom: 1px solid var(--om-border); white-space: nowrap; }
    .om-kx-table td { padding: 6px 8px; border-bottom: 1px solid color-mix(in srgb, var(--om-border) 55%, transparent); color: var(--om-text); vertical-align: middle; overflow-wrap: anywhere; word-break: break-word; max-width: 360px; }
    .om-kx-table tr:last-child td { border-bottom: none; }
    .om-kx-gate-pill { display: inline-flex; align-items: center; padding: 1.5px 6px; border-radius: 4px; font-size: 10px; font-weight: 450; white-space: nowrap; background: rgba(22, 163, 127, 0.14); color: #16A37F; }
    .om-kx-gate-pill.is-cloud { background: rgba(201, 106, 43, 0.16); color: #D97736; }
    .om-trace-root[data-theme="light"] .om-kx-gate-pill.is-cloud { color: #B45309; }
    .om-kx-step-tool-name { font-weight: 500; margin-right: 6px; }
    .om-kx-step-target-code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: var(--om-muted); overflow-wrap: anywhere; word-break: break-word; max-width: 100%; }
    .om-kx-state-pill { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 450; background: rgba(22, 163, 127, 0.14); color: #16A37F; }
    .om-kx-state-pill.is-running { background: color-mix(in srgb, var(--om-accent) 18%, transparent); color: var(--om-accent); }
    .om-kx-state-pill.is-error { background: rgba(197, 48, 48, 0.15); color: var(--om-lane-err); }
    .om-kx-loop-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding-top: 6px; border-top: 1px dashed var(--om-border); font-size: 11px; color: var(--om-muted); }
    .om-kx-subagent-chips { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; }
    .om-kx-subagent-chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--om-border); background: rgba(107, 142, 58, 0.10); color: var(--om-text); font-size: 10.5px; }
    @container om-trace (max-width: 920px) {
      .om-tl-analytics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .om-tl-workbench { flex-direction: column; }
      .om-tl-tree-pane, .om-tl-log-pane { width: 100%; flex: 0 0 auto; border-right: none; border-bottom: 1px solid var(--om-border); }
    }
    @container om-trace (max-width: 720px) {
      .om-kx-grid { grid-template-columns: minmax(0, 1fr); }
      .om-kx-pipeline { flex-wrap: wrap; }
      .om-kx-arrow { display: none; }
      .om-kx-node { flex: 1 1 calc(50% - 6px); min-width: 132px; }
    }
    @container om-trace (max-width: 560px) {
      .om-trace-toolbar { padding: 6px 8px; gap: 5px; }
      .om-trace-right-tools { flex-wrap: wrap; width: 100%; margin-left: 0; gap: 5px; }
      .om-trace-search { flex: 1 1 120px; width: auto; max-width: none; min-width: 0; }
      .om-trace-swimlane-wrap { padding: 5px 8px 4px; }
      .om-trace-label { max-width: 104px; }
      .om-tl-lane-headers { width: 82px; flex: 0 0 82px; }
      .om-tl-lh-sub { display: none; }
      .om-tl-analytics { grid-template-columns: minmax(0, 1fr); padding: 6px 8px; }
      .om-tl-wf-tree-col { width: 52%; flex: 0 0 52%; }
      .om-kx-safety-split { grid-template-columns: minmax(0, 1fr); }
      .om-kx-inj-cats { grid-template-columns: minmax(0, 1fr); }
    }
    @container om-trace (max-width: 380px) {
      .om-trace-ts { display: none; }
      .om-trace-row-hdr { gap: 4px; padding: 3px 5px; }
      .om-trace-label { max-width: 80px; }
      .om-tl-lane-headers { width: 64px; flex: 0 0 64px; }
      .om-kx-node { flex: 1 1 100%; }
    }
    .om-trace-root[data-om-motion-paused="true"] *,
    .om-trace-root[data-om-motion-paused="true"] *::before,
    .om-trace-root[data-om-motion-paused="true"] *::after {
      animation-play-state: paused !important;
      transition: none !important;
    }
    @media (prefers-reduced-motion: reduce) {
      .om-trace-root *, .om-trace-root *::before, .om-trace-root *::after {
        animation: none !important;
        transition: none !important;
      }
    }
  `;
  target.appendChild(style);
}

function omTraceExtractNormalized(data) {
  const src = data && typeof data === 'object' ? data : {};
  const tl = src.timeline || src.tl || src;
  const trace = src.executionTrace || tl?.executionTrace || null;
  let nodes = Array.isArray(trace?.nodes) ? trace.nodes.filter(Boolean) : [];

  if (!nodes.length && Array.isArray(tl?.turns)) {
    const derived = [];
    for (const turn of tl.turns) {
      if (!turn) continue;
      if (turn.preview) {
        derived.push({
          id: `turn-u-${turn.turnIndex ?? derived.length}`,
          stepIndex: turn.stepIndex ?? derived.length,
          turnIndex: turn.turnIndex ?? 1,
          category: 'user',
          label: 'user',
          summary: String(turn.preview),
          detail: String(turn.preview),
          status: 'ok',
          startMs: turn.timestamp || null,
          endMs: turn.timestamp || null,
          durationSec: 0,
          tokens: 0,
          agentRole: 'main'
        });
      }
      for (const c of Array.isArray(turn.calls) ? turn.calls : []) {
        if (!c) continue;
        const dur = Number(c.durationSec || (Number(c.durationMs || 0) / 1000) || 0);
        const endMs = Number(c.endedAtMs || c.timestamp || 0) || null;
        const startMs = Number(c.startedAtMs || 0) || (endMs && dur > 0 ? endMs - Math.round(dur * 1000) : endMs);
        derived.push({
          id: c.callId || `turn-c-${c.stepIndex ?? derived.length}`,
          stepIndex: c.stepIndex ?? null,
          turnIndex: turn.turnIndex ?? 1,
          category: c.agentRole === 'subagent' ? 'subagent' : 'assistant',
          label: c.modelLabel || c.actualModel || c.model || 'model',
          summary: `${omTraceFormatTok(c.totalTokens || (Number(c.inputTokens || 0) + Number(c.outputTokens || 0)))} tok · ${omTraceFormatDur(dur)}`,
          detail: '',
          argsSummary: '',
          outputSummary: '',
          status: c.status === 'error' ? 'error' : 'ok',
          startMs,
          endMs,
          durationSec: dur,
          tokens: Number(c.totalTokens || (Number(c.inputTokens || 0) + Number(c.cacheReadTokens || 0) + Number(c.outputTokens || 0)) || 0),
          inputTokens: Number(c.inputTokens || 0),
          cacheReadTokens: Number(c.cacheReadTokens || 0),
          outputTokens: Number(c.outputTokens || 0),
          thinkingTokens: Number(c.thinkingTokens || 0),
          ttftMs: Number(c.ttftMs || (Number(c.ttftSec || 0) * 1000) || 0),
          costUsd: Number(c.costUsd || c.cost || 0),
          modelLabel: c.modelLabel || c.actualModel || c.model || '',
          agentRole: c.agentRole || 'main'
        });
      }
    }
    nodes = derived;
  }

  if (!nodes.length) {
    const rawReqs = Array.isArray(src.requests) ? src.requests
      : (Array.isArray(src.sessionCalls) ? src.sessionCalls
        : (Array.isArray(src.calls) ? src.calls
          : (Array.isArray(tl?.calls) ? tl.calls : [])));
    if (rawReqs.length) {
      const derived = [];
      for (let i = 0; i < rawReqs.length; i += 1) {
        const c = rawReqs[i];
        if (!c) continue;
        const dur = Number(c.durationSec || (Number(c.durationMs || 0) / 1000) || 0);
        const endMs = Number(c.endedAtMs || c.timestamp || 0) || null;
        const startMs = Number(c.startedAtMs || 0) || (endMs && dur > 0 ? endMs - Math.round(dur * 1000) : endMs);
        derived.push({
          id: c.callId || c.id || `req-${i}`,
          stepIndex: c.stepIndex ?? (i + 1),
          turnIndex: c.turnIndex ?? 1,
          category: c.agentRole === 'subagent' ? 'subagent' : 'assistant',
          label: c.modelLabel || c.actualModel || c.model || 'model',
          summary: `${omTraceFormatTok(c.totalTokens || (Number(c.inputTokens || 0) + Number(c.outputTokens || 0)))} tok · ${omTraceFormatDur(dur)}`,
          status: c.status === 'error' ? 'error' : 'ok',
          startMs,
          endMs,
          durationSec: dur,
          tokens: Number(c.totalTokens || (Number(c.inputTokens || 0) + Number(c.cacheReadTokens || 0) + Number(c.outputTokens || 0)) || 0),
          inputTokens: Number(c.inputTokens || 0),
          cacheReadTokens: Number(c.cacheReadTokens || 0),
          outputTokens: Number(c.outputTokens || 0),
          thinkingTokens: Number(c.thinkingTokens || 0),
          ttftMs: Number(c.ttftMs || (Number(c.ttftSec || 0) * 1000) || 0),
          costUsd: Number(c.costUsd || c.cost || 0),
          modelLabel: c.modelLabel || c.actualModel || c.model || '',
          agentRole: c.agentRole || 'main'
        });
      }
      nodes = derived;
    }
  }

  let minMs = Infinity;
  let maxMs = -Infinity;
  for (const n of nodes) {
    const s = Number(n.startMs);
    const e = Number(n.endMs ?? n.startMs);
    if (Number.isFinite(s) && s > 0 && s < minMs) minMs = s;
    if (Number.isFinite(e) && e > 0 && e > maxMs) maxMs = e;
  }
  const derivedSpanSec = (Number.isFinite(minMs) && Number.isFinite(maxMs) && maxMs > minMs)
    ? (maxMs - minMs) / 1000
    : nodes.reduce((acc, n) => {
      const d = Number(n.durationSec);
      return acc + Math.max(0.15, Number.isFinite(d) && d > 0 ? d : 0);
    }, 0);
  const rawTraceSpan = Number(trace?.totalSpanSec);
  const totalSpanSec = Math.max(0.5, (Number.isFinite(rawTraceSpan) && rawTraceSpan > 0 ? rawTraceSpan : 0) || derivedSpanSec || 1);

  let runningOffset = 0;
  const enriched = nodes.map((n, idx) => {
    const rawDur = Number(n.durationSec);
    const rawStartMs = Number(n.startMs);
    const rawEndMs = Number(n.endMs);
    const hasStart = Number.isFinite(rawStartMs) && rawStartMs > 0;
    const hasEnd = Number.isFinite(rawEndMs) && rawEndMs > 0;
    const derivedDur = (hasStart && hasEnd && rawEndMs >= rawStartMs) ? (rawEndMs - rawStartMs) / 1000 : 0;
    const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : Math.max(0, derivedDur);
    const rawOffset = Number(n.startOffsetSec);
    const startOffsetSec = (Number.isFinite(rawOffset) && rawOffset >= 0)
      ? rawOffset
      : (hasStart && Number.isFinite(minMs) ? Math.max(0, (rawStartMs - minMs) / 1000) : runningOffset);
    runningOffset = Math.max(runningOffset + Math.max(0.15, dur), startOffsetSec + dur);
    return {
      ...n,
      id: String(n.id || `om-trace-node-${idx}`),
      lane: omTraceMapLane(n),
      durationSec: dur,
      startOffsetSec,
      startMs: hasStart ? rawStartMs : null,
      endMs: hasEnd ? Math.max(hasStart ? rawStartMs : 0, rawEndMs) : null,
      tokens: Number.isFinite(Number(n.tokens)) && Number(n.tokens) > 0 ? Number(n.tokens) : 0,
      isSubcall: Boolean(
        n.agentRole === 'subagent'
        || n.category === 'subagent'
        || n.parentStepIndex != null
        || n.parentCallId
        || n.isSubcall
      )
    };
  });

  return {
    nodes: enriched,
    totalSpanSec: Math.max(totalSpanSec, runningOffset || 1),
    minMs: Number.isFinite(minMs) ? minMs : null
  };
}

function omTraceClassifyFusionEvent(item) {
  const cat = String(item?.category || item?.kind || item?.type || '').toLowerCase();
  const label = String(item?.label || item?.toolName || item?.name || '').toLowerCase();
  const hasFile = Boolean(item?.filePath || item?.path || item?.targetFile);

  if (cat.includes('compact') || label.includes('compact')) {
    return { track: 4, filterGroup: 'compaction', cat: 'compaction', colorDark: '#D56C9E', colorLight: '#B84B7F' };
  }
  if (cat === 'subagent' || item?.isSubcall || item?.agentRole === 'subagent' || label.includes('subagent') || label.includes('workflow') || label.includes('swarm')) {
    return { track: 4, filterGroup: 'subagent', cat: 'subagent', colorDark: '#8A9947', colorLight: '#65752B' };
  }
  if (cat === 'ttft' || cat === 'wait' || cat === 'rate_limit' || cat === 'backoff' || label.includes('ttft') || label.includes('backoff') || label.includes('rate_limit')) {
    return { track: 1, filterGroup: 'wait', cat: cat === 'rate_limit' ? 'rate_limit' : 'ttft', colorDark: '#E59543', colorLight: '#C06E1F' };
  }
  if (cat === 'user' || cat === 'injection' || cat === 'system' || cat === 'context') {
    return { track: 1, filterGroup: 'wait', cat: 'user', colorDark: '#59A167', colorLight: '#2F7A40' };
  }
  if (cat === 'file_read' || cat === 'file_edit' || cat === 'file_write' || cat === 'file' || hasFile
    || label.includes('read_file') || label.includes('view_file') || label.includes('edit_file') || label.includes('write_file') || label.includes('apply_edits') || label.includes('replace_file')) {
    const isEdit = cat.includes('edit') || label.includes('edit') || label.includes('replace') || label.includes('apply_edits');
    const isWrite = cat.includes('write') || label.includes('write');
    return {
      track: 2,
      filterGroup: 'file',
      cat: isEdit ? 'file_edit' : (isWrite ? 'file_write' : 'file_read'),
      colorDark: isEdit ? '#60A5FA' : (isWrite ? '#9B82E0' : '#49B49B'),
      colorLight: isEdit ? '#2563EB' : (isWrite ? '#7A5AC8' : '#059669')
    };
  }
  if (cat === 'shell' || cat === 'command' || cat === 'tool' || label.includes('command') || label.includes('check') || label.includes('shell') || label.includes('grep') || label.includes('search')) {
    return { track: 3, filterGroup: 'shell', cat: 'shell', colorDark: '#D99126', colorLight: '#A86812' };
  }
  if (cat === 'thinking' || label.includes('think')) {
    return { track: 0, filterGroup: 'thinking', cat: 'thinking', colorDark: '#D56C9E', colorLight: '#B84B7F' };
  }
  return { track: 0, filterGroup: 'thinking', cat: 'assistant', colorDark: '#9B82E0', colorLight: '#7A5AC8' };
}

function omTraceEstimateCostUsdDirect(directCost, inTok, cacheTok, outTok, thinkingTok, totalTok) {
  const direct = Number(directCost || 0);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const effOut = outTok + Math.max(0, Number(thinkingTok || 0));
  if (inTok || cacheTok || effOut) {
    return (inTok * 1.25 + cacheTok * 0.125 + effOut * 5.0) / 1e6;
  }
  return totalTok > 0 ? (totalTok * 0.85) / 1e6 : 0;
}

function omTraceEstimateCostUsd(raw) {
  return omTraceEstimateCostUsdDirect(
    raw?.costUsd ?? raw?.cost,
    Math.max(0, Number(raw?.inputTokens || 0)),
    Math.max(0, Number(raw?.cacheReadTokens || 0)),
    Math.max(0, Number(raw?.outputTokens || 0)),
    Math.max(0, Number(raw?.thinkingTokens || 0)),
    Math.max(0, Number(raw?.tokens || raw?.totalTokens || 0))
  );
}

function omTraceExtractFilePath(raw) {
  const direct = raw?.filePath || raw?.path || raw?.targetFile || '';
  if (typeof direct === 'string' && direct.trim()) return direct.trim().replace(/\\/g, '/');
  const args = String(raw?.argsSummary || raw?.summary || '');
  const m = args.match(/["']?(?:path|Path|filePath|TargetFile)["']?\s*[:=]\s*["']([^"'\s,}]+)["']/);
  if (m && m[1]) return m[1].replace(/\\/g, '/');
  return '';
}

function omTraceBuildFusionModel(data, norm, copy) {
  const src = data && typeof data === 'object' ? data : {};
  const tl = src.timeline || src.tl || src;
  const rawNodes = Array.isArray(norm?.nodes) ? norm.nodes : [];
  const baseAbsMs = norm?.minMs || 0;
  const events = [];
  const seenIds = new Set();

  const pushEvent = (raw, idx) => {
    const id = String(raw.id || `ev-${idx}`);
    if (seenIds.has(id)) return;
    seenIds.add(id);

    const cls = omTraceClassifyFusionEvent(raw);
    const startRelMs = Number.isFinite(Number(raw.startRelMs)) && Number(raw.startRelMs) >= 0
      ? Number(raw.startRelMs)
      : (baseAbsMs && Number.isFinite(Number(raw.startMs)) && Number(raw.startMs) >= baseAbsMs
        ? Number(raw.startMs) - baseAbsMs
        : Math.max(0, Number(raw.startOffsetSec || 0) * 1000));
    const rawDurMs = Number.isFinite(Number(raw.durationMs)) && Number(raw.durationMs) >= 0
      ? Number(raw.durationMs)
      : Math.max(0, Number(raw.durationSec || 0) * 1000);
    const durationMs = Math.max(1, Math.round(rawDurMs || 120));
    const endRelMs = startRelMs + durationMs;

    const inTok = Math.max(0, Math.round(Number(raw.inputTokens || 0)));
    const cacheTok = Math.max(0, Math.round(Number(raw.cacheReadTokens || 0)));
    const outTok = Math.max(0, Math.round(Number(raw.outputTokens || 0)));
    const totalTokens = Math.max(0, Math.round(Number(raw.tokens || raw.totalTokens || (inTok + cacheTok + outTok) || 0)));
    const cacheDenom = inTok + cacheTok;
    const cacheHitPct = cacheDenom > 0 ? Math.round((cacheTok / cacheDenom) * 100) : 0;
    const costUsd = omTraceEstimateCostUsdDirect(raw.costUsd ?? raw.cost, inTok, cacheTok, outTok, raw.thinkingTokens, totalTokens);
    const filePath = omTraceExtractFilePath(raw);
    const fileOp = cls.cat === 'file_edit' ? 'edit' : (cls.cat === 'file_write' ? 'write' : (filePath ? 'read' : ''));
    const addLines = Math.max(0, Math.round(Number(raw.addLines ?? raw.addedLines ?? 0)));
    const delLines = Math.max(0, Math.round(Number(raw.delLines ?? raw.deletedLines ?? 0)));
    const diffStat = raw.diffStat || ((addLines || delLines) ? `+${addLines}/-${delLines}` : '');
    const status = String(raw.status || 'ok').toLowerCase() === 'error' ? 'error' : 'ok';
    const ttftMs = Math.max(0, Math.round(Number(raw.ttftMs || 0)));
    const isRateLimit = cls.cat === 'rate_limit' || Number(raw.httpStatus || 0) === 429 || Number(raw.retryCount || 0) > 0;
    const isSlowTtft = (cls.cat === 'ttft' && durationMs >= 1500) || ttftMs >= 1500;
    const isAnomaly = Boolean(
      raw.isAnomaly
      || status === 'error'
      || isRateLimit
      || cls.cat === 'compaction'
      || isSlowTtft
      || costUsd >= 0.06
    );
    const anomalyLabel = raw.anomalyLabel
      || (cls.cat === 'compaction' ? copy.tlMsCompact
        : (isRateLimit || status === 'error' ? copy.tlMsRateLimit
          : (isSlowTtft ? copy.tlMsSlowTtft
            : (costUsd >= 0.06 ? copy.tlMsCostSpike : ''))));

    const turnVal = Number(raw.turnIndex ?? raw.turn ?? 1);
    const turn = Number.isFinite(turnVal) && turnVal > 0 ? Math.round(turnVal) : 1;
    const locLabel = omTraceLocalizeNodeLabel(raw, copy) || String(raw.toolName || raw.label || cls.cat);
    const rawSumStr = raw.summary || raw.argsSummary || raw.outputSummary || '';
    const locSummary = omTraceLocalizeNodeSummary(omTraceSanitizeText(rawSumStr, 200), copy);
    const rawTargetStr = filePath || raw.command || raw.argsSummary || locSummary || locLabel;

    events.push({
      id,
      seqId: `E${String(events.length + 1).padStart(2, '0')}`,
      turn,
      stepIndex: raw.stepIndex ?? null,
      track: cls.track,
      subLane: 0,
      cat: cls.cat,
      filterGroup: cls.filterGroup,
      colorDark: status === 'error' ? '#E05252' : cls.colorDark,
      colorLight: status === 'error' ? '#C53030' : cls.colorLight,
      label: locLabel,
      summary: locSummary,
      target: omTraceSanitizeText(rawTargetStr, 240),
      filePath,
      fileOp,
      addLines,
      delLines,
      diffStat,
      diffPreview: raw.diffPreview || raw.diff || '',
      cmdOut: raw.cmdOut || raw.outputSummary || '',
      exitCode: raw.exitCode != null && Number.isFinite(Number(raw.exitCode)) ? Number(raw.exitCode) : null,
      startMs: raw.startMs ?? null,
      endMs: raw.endMs ?? null,
      startRelMs,
      endRelMs,
      durationMs,
      tokens: totalTokens,
      inputTokens: inTok,
      cacheReadTokens: cacheTok,
      outputTokens: outTok,
      cacheHitPct,
      costUsd,
      isAnomaly,
      anomalyLabel,
      status,
      modelLabel: String(raw.modelLabel || src.modelLabel || '').trim(),
      argsSummary: raw.argsSummary || '',
      outputSummary: raw.outputSummary || '',
      detail: raw.detail || '',
      parentStepIndex: raw.parentStepIndex ?? null,
      parentCallId: raw.parentCallId || null,
      parentId: null,
      prevId: null,
      isParallel: false,
      rawNode: raw
    });
  };

  const filePathSet = new Set();
  const filePathStepSet = new Set();
  const shellStepSet = new Set();
  const shellTargets = [];

  for (let i = 0; i < rawNodes.length; i += 1) {
    const prevLen = events.length;
    pushEvent(rawNodes[i], i);
    if (events.length > prevLen) {
      const added = events[events.length - 1];
      if (added.filePath) {
        filePathSet.add(added.filePath);
        if (added.stepIndex != null) filePathStepSet.add(`${added.filePath}\x00${added.stepIndex}`);
      }
      if (added.filterGroup === 'shell') {
        if (added.stepIndex != null) shellStepSet.add(added.stepIndex);
        if (added.target) shellTargets.push(added.target);
      }
    }
  }

  const extraFiles = Array.isArray(src.fileActivities) ? src.fileActivities
    : (Array.isArray(tl?.fileActivities) ? tl.fileActivities : []);
  for (let i = 0; i < extraFiles.length; i += 1) {
    const f = extraFiles[i];
    if (!f) continue;
    const fp = f.path || f.filePath || '';
    if (!fp) continue;
    const normFp = fp.replace(/\\/g, '/');
    const already = f.stepIndex == null
      ? filePathSet.has(normFp)
      : filePathStepSet.has(`${normFp}\x00${f.stepIndex}`);
    if (already) continue;
    const prevLen = events.length;
    pushEvent({
      id: f.id || `file-act-${i}`,
      category: f.op === 'edit' ? 'file_edit' : (f.op === 'write' ? 'file_write' : 'file_read'),
      label: f.op || 'file',
      filePath: fp,
      addLines: f.addLines ?? f.addedLines ?? 0,
      delLines: f.delLines ?? f.deletedLines ?? 0,
      diffPreview: f.diffPreview || f.diff || '',
      turnIndex: f.turnIndex ?? 1,
      stepIndex: f.stepIndex ?? null,
      startMs: f.startMs ?? f.timestamp ?? null,
      durationMs: f.durationMs ?? 80,
      summary: fp
    }, rawNodes.length + i);
    if (events.length > prevLen) {
      filePathSet.add(normFp);
      if (f.stepIndex != null) filePathStepSet.add(`${normFp}\x00${f.stepIndex}`);
    }
  }

  const extraCmds = Array.isArray(src.commandActivities) ? src.commandActivities
    : (Array.isArray(src.commandExecutions) ? src.commandExecutions
      : (Array.isArray(tl?.commandActivities) ? tl.commandActivities : []));
  for (let i = 0; i < extraCmds.length; i += 1) {
    const c = extraCmds[i];
    if (!c) continue;
    const cmd = String(c.command || c.cmd || '').trim();
    if (!cmd) continue;
    let already = c.stepIndex != null && shellStepSet.has(c.stepIndex);
    if (!already) {
      for (let j = 0; j < shellTargets.length; j += 1) {
        if (shellTargets[j].includes(cmd)) {
          already = true;
          break;
        }
      }
    }
    if (already) continue;
    const prevLen = events.length;
    pushEvent({
      id: c.id || `cmd-act-${i}`,
      category: 'command',
      label: 'run_command',
      command: cmd,
      argsSummary: cmd,
      outputSummary: c.output || c.outputSummary || '',
      exitCode: c.exitCode ?? 0,
      status: c.exitCode && Number(c.exitCode) !== 0 ? 'error' : 'ok',
      turnIndex: c.turnIndex ?? 1,
      stepIndex: c.stepIndex ?? null,
      startMs: c.startMs ?? c.timestamp ?? null,
      durationMs: c.durationMs ?? 240,
      summary: cmd
    }, rawNodes.length + extraFiles.length + i);
    if (events.length > prevLen) {
      if (c.stepIndex != null) shellStepSet.add(c.stepIndex);
      shellTargets.push(events[events.length - 1].target);
    }
  }

  const rawChangeEvents = Array.isArray(src.contextChangeEvents) ? src.contextChangeEvents
    : (Array.isArray(src.contextEvents) ? src.contextEvents
      : (Array.isArray(tl?.contextChangeEvents) ? tl.contextChangeEvents : []));
  for (let i = 0; i < rawChangeEvents.length; i += 1) {
    const ce = rawChangeEvents[i];
    if (!ce) continue;
    const kindStr = String(ce.type || ce.kind || '').toLowerCase();
    if (!kindStr.includes('compact')) continue;
    const ts = Number(ce.timestamp ?? ce.at ?? 0);
    const startRelMs = (baseAbsMs && ts >= baseAbsMs) ? (ts - baseAbsMs) : (events.length ? events[Math.floor(events.length / 2)].startRelMs : 0);
    pushEvent({
      id: ce.id || `compact-ev-${i}`,
      category: 'compaction',
      label: copy.tlMsCompact,
      summary: ce.freedTokens ? `-${omTraceFormatTok(ce.freedTokens)} tok` : copy.tlMsCompact,
      turnIndex: ce.turnIndex ?? 1,
      stepIndex: ce.stepIndex ?? null,
      startMs: ts || null,
      startRelMs,
      durationMs: Math.max(80, Number(ce.durationMs || 220)),
      tokens: Math.max(0, Number(ce.freedTokens || 0)),
      isAnomaly: true,
      anomalyLabel: copy.tlMsCompact
    }, rawNodes.length + extraFiles.length + extraCmds.length + i);
  }

  events.sort((a, b) => (a.startRelMs - b.startRelMs) || ((a.stepIndex ?? 0) - (b.stepIndex ?? 0)));
  for (let i = 0; i < events.length; i += 1) {
    events[i].seqId = `E${String(i + 1).padStart(2, '0')}`;
  }

  const subLaneEnds = [0, 0, 0];
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev.track === 4 && ev.cat !== 'compaction') {
      let chosen = 0;
      for (let l = 0; l < 3; l += 1) {
        if (subLaneEnds[l] <= ev.startRelMs) {
          chosen = l;
          break;
        }
        if (subLaneEnds[l] < subLaneEnds[chosen]) chosen = l;
      }
      ev.subLane = chosen;
      subLaneEnds[chosen] = ev.endRelMs;
    }
  }

  const maxEventEnd = events.reduce((mx, e) => Math.max(mx, e.endRelMs), 0);
  const totalMs = Math.max(500, Math.round(Math.max(maxEventEnd, Number(norm?.totalSpanSec || 1) * 1000)));

  const turnMap = new Map();
  const rawTurnsMeta = Array.isArray(src.turns) ? src.turns : (Array.isArray(tl?.turns) ? tl.turns : []);
  const turnTitleByIdx = new Map();
  for (const rt of rawTurnsMeta) {
    if (!rt) continue;
    const tn = Number(rt.turnIndex ?? rt.turn ?? 0);
    if (tn > 0 && (rt.title || rt.preview)) {
      turnTitleByIdx.set(tn, omTraceSanitizeText(rt.title || rt.preview, 80));
    }
  }
  for (const ev of events) {
    if (ev.cat === 'user' && ev.summary) {
      turnTitleByIdx.set(ev.turn, omTraceSanitizeText(ev.summary, 80));
    }
  }

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    let rec = turnMap.get(ev.turn);
    if (!rec) {
      rec = {
        turn: ev.turn,
        title: turnTitleByIdx.get(ev.turn) || `${copy.tlTurnPrefix} ${ev.turn}`,
        startMs: ev.startRelMs,
        endMs: ev.endRelMs,
        durationMs: 0,
        modelShort: ev.modelLabel || src.modelLabel || '',
        totalTokens: 0,
        costUsd: 0,
        eventIds: []
      };
      turnMap.set(ev.turn, rec);
    }
    rec.startMs = Math.min(rec.startMs, ev.startRelMs);
    rec.endMs = Math.max(rec.endMs, ev.endRelMs);
    if (!rec.modelShort && ev.modelLabel) rec.modelShort = ev.modelLabel;
    rec.totalTokens += ev.tokens;
    rec.costUsd += ev.costUsd;
    rec.eventIds.push(ev.id);
  }

  const turns = Array.from(turnMap.values()).sort((a, b) => a.turn - b.turn);
  for (const t of turns) {
    t.durationMs = Math.max(1, t.endMs - t.startMs);
    if (t.modelShort.length > 22) t.modelShort = `${t.modelShort.slice(0, 20)}..`;
  }

  const eventsByTurn = new Map();
  for (const ev of events) {
    let arr = eventsByTurn.get(ev.turn);
    if (!arr) {
      arr = [];
      eventsByTurn.set(ev.turn, arr);
    }
    arr.push(ev);
  }
  for (const arr of eventsByTurn.values()) {
    const turnIdSet = new Set();
    const turnStepMap = new Map();
    for (let i = 0; i < arr.length; i += 1) {
      const item = arr[i];
      turnIdSet.add(item.id);
      if (item.stepIndex != null && !turnStepMap.has(item.stepIndex)) {
        turnStepMap.set(item.stepIndex, item);
      }
    }
    let lastMain = null;
    for (let i = 0; i < arr.length; i += 1) {
      const ev = arr[i];
      const prev = i > 0 ? arr[i - 1] : null;
      if (prev && ev.startRelMs < prev.endRelMs - 2) {
        ev.isParallel = true;
        prev.isParallel = true;
        ev.parentId = lastMain && lastMain.id !== ev.id ? lastMain.id : prev.parentId || prev.id;
        ev.prevId = ev.parentId;
      } else if (ev.parentCallId && turnIdSet.has(ev.parentCallId)) {
        ev.parentId = ev.parentCallId;
        ev.prevId = ev.parentCallId;
      } else if (ev.parentStepIndex != null) {
        const pNode = turnStepMap.get(ev.parentStepIndex);
        const validParent = pNode && pNode.id !== ev.id ? pNode : null;
        ev.parentId = validParent ? validParent.id : (prev ? prev.id : null);
        ev.prevId = ev.parentId;
      } else {
        ev.prevId = prev ? prev.id : null;
        if (ev.track === 2 || ev.track === 3 || ev.track === 4) {
          ev.parentId = lastMain ? lastMain.id : (prev ? prev.id : null);
        }
      }
      if (ev.track === 0 || ev.track === 1) {
        lastMain = ev;
      }
    }
  }

  const compactionMilestones = [];
  const spikeByTurnAndKind = new Map();
  const milestoneEventIds = new Set();
  const MAX_SPIKE_MILESTONES = 5;

  for (const ev of events) {
    if (!ev.isAnomaly || milestoneEventIds.has(ev.id)) continue;
    milestoneEventIds.add(ev.id);
    const labelText = String(ev.anomalyLabel || ev.label || '').trim();
    if (ev.cat === 'compaction') {
      compactionMilestones.push({
        id: ev.id,
        turn: ev.turn,
        kind: 'compaction',
        isCompaction: true,
        priority: 1,
        severity: 1e6 + Math.max(0, Number(ev.tokens || 0)),
        ms: ev.startRelMs,
        endMs: ev.endRelMs,
        label: labelText || copy.tlMsCompact,
        colorDark: ev.colorDark,
        colorLight: ev.colorLight
      });
      continue;
    }
    const isErrOrRate = ev.status === 'error' || ev.cat === 'rate_limit' || labelText === copy.tlMsRateLimit;
    const isSlowTtft = !isErrOrRate && (ev.cat === 'ttft' || labelText === copy.tlMsSlowTtft);
    const isCostSpike = !isErrOrRate && !isSlowTtft && labelText === copy.tlMsCostSpike;
    const kind = isErrOrRate
      ? 'rate_limit'
      : (isSlowTtft ? 'slow_ttft' : (isCostSpike ? 'cost_spike' : `spike:${labelText.toLowerCase()}`));
    const priority = isErrOrRate ? 2 : 3;
    const ttftRaw = Math.max(0, Number(ev.rawNode?.ttftMs || 0));
    const withinKindScore = isErrOrRate
      ? ((ev.status === 'error' ? 1e6 : 5e5) + ev.durationMs)
      : (isSlowTtft
        ? Math.max(ev.durationMs, ttftRaw)
        : (ev.costUsd * 1e6 + ev.tokens + ev.durationMs * 0.001));
    const rankScore = isErrOrRate
      ? (1000 + ev.durationMs / 1000)
      : (isCostSpike
        ? ((ev.costUsd / 0.06) * 100 + ev.tokens / 10000)
        : (isSlowTtft
          ? ((Math.max(ev.durationMs, ttftRaw) / 1500) * 80)
          : (120 + (ev.costUsd / 0.06) * 80 + ev.durationMs / 100)));
    const dedupKey = `${ev.turn}\x00${labelText}`;
    const kindKey = `${ev.turn}\x00${kind}`;
    const cand = {
      id: ev.id,
      turn: ev.turn,
      kind,
      isCompaction: false,
      priority,
      severity: rankScore,
      withinKindScore,
      dedupKey,
      kindKey,
      ms: ev.startRelMs,
      endMs: ev.endRelMs,
      label: labelText,
      colorDark: ev.colorDark,
      colorLight: ev.colorLight
    };
    const prevByKind = spikeByTurnAndKind.get(kindKey);
    const prevByLabel = spikeByTurnAndKind.get(dedupKey);
    const prev = prevByKind || prevByLabel;
    if (!prev || cand.withinKindScore > prev.withinKindScore || (cand.withinKindScore === prev.withinKindScore && cand.ms < prev.ms)) {
      if (prev) {
        spikeByTurnAndKind.delete(prev.kindKey);
        spikeByTurnAndKind.delete(prev.dedupKey);
      }
      spikeByTurnAndKind.set(kindKey, cand);
      spikeByTurnAndKind.set(dedupKey, cand);
    }
  }

  const uniqueSpikes = [];
  const addedSpikeIds = new Set();
  for (const item of spikeByTurnAndKind.values()) {
    if (addedSpikeIds.has(item.id)) continue;
    addedSpikeIds.add(item.id);
    uniqueSpikes.push(item);
  }
  uniqueSpikes.sort((a, b) => (a.priority - b.priority) || (b.severity - a.severity) || (a.ms - b.ms));
  const topSpikes = uniqueSpikes.slice(0, MAX_SPIKE_MILESTONES);

  const cappedMilestones = [...compactionMilestones, ...topSpikes];
  if (!cappedMilestones.length && events.length >= 2) {
    const slowest = events.slice().sort((a, b) => b.durationMs - a.durationMs)[0];
    if (slowest) {
      cappedMilestones.push({
        id: slowest.id,
        turn: slowest.turn,
        kind: 'slowest',
        isCompaction: false,
        priority: 3,
        severity: slowest.durationMs,
        ms: slowest.startRelMs,
        endMs: slowest.endRelMs,
        label: slowest.label,
        colorDark: slowest.colorDark,
        colorLight: slowest.colorLight
      });
    }
  }
  cappedMilestones.sort((a, b) => (a.ms - b.ms) || (a.priority - b.priority));

  const snapTargets = [];
  const snapSeen = new Set();
  const pushSnap = (ms, priority, label) => {
    const key = `${Math.round(ms * 10)}`;
    if (snapSeen.has(key)) return;
    snapSeen.add(key);
    snapTargets.push({ ms, priority, label });
  };
  for (const t of turns) {
    pushSnap(t.startMs, 3, `T${t.turn} start`);
    pushSnap(t.endMs, 3, `T${t.turn} end`);
  }
  for (const m of cappedMilestones) {
    pushSnap(m.ms, 3, m.label);
  }
  for (const ev of events) {
    pushSnap(ev.startRelMs, 1, ev.seqId);
    pushSnap(ev.endRelMs, 1, ev.seqId);
  }
  snapTargets.sort((a, b) => a.ms - b.ms);

  return {
    totalMs,
    baseAbsMs,
    turns,
    events,
    eventMap: new Map(events.map((e) => [e.id, e])),
    milestones: cappedMilestones,
    snapTargets
  };
}

renderExecutionTraceInto = function renderExecutionTraceInto(containerEl, data, opts = {}) {
  if (!containerEl) return null;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const win = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
  if (!doc) return null;

  if (containerEl.__omTraceCtrl && typeof containerEl.__omTraceCtrl.update === 'function') {
    containerEl.__omTraceCtrl.update(data, opts);
    return containerEl.__omTraceCtrl;
  }

  omTraceEnsureStyles(containerEl);

  const RULER_H = 34;
  const NLE_H = 26;
  const LANES_TOP = RULER_H + NLE_H;
  const LANE_LAYOUT = [
    { idx: 0, y: 60, h: 32, bh: 20 },
    { idx: 1, y: 92, h: 32, bh: 20 },
    { idx: 2, y: 124, h: 32, bh: 20 },
    { idx: 3, y: 156, h: 32, bh: 20 },
    { idx: 4, y: 188, h: 44, bh: 11 }
  ];
  const CANVAS_H = 232;
  const WF_ROW_H = 26;
  const WF_MAX_CANVAS_PX = 16384;
  const WF_VIRTUAL_OVERSCAN_ROWS = 12;
  const SNAP_MS = 160;
  const FADE_MS = 150;
  const ZOOM_MS = 240;

  const st = {
    lang: omTraceResolveLang(opts.lang),
    view: opts.initialView === 'xray' ? 'xray' : 'timeline',
    selectedLayerCode: null,
    lastXraySnapshot: null,
    lastXrayRenderSig: '',
    mode: opts.initialMode || 'duration',
    query: '',
    expandedIds: new Set(),
    selectedId: null,
    active: opts.active !== false,
    disposed: false,
    rafId: null,
    brushRafId: null,
    resizeRafId: null,
    tlRafId: null,
    wfRafId: null,
    fgHoverRafId: null,
    wfHoverRafId: null,
    fgHoverPending: null,
    wfHoverPending: null,
    cachedSwimRect: null,
    layoutCache: {
      tlWrapW: 0,
      tlWrapH: 0,
      fgRect: null,
      wfGanttW: 0,
      wfTreeW: 0,
      wfScrollW: 0,
      wfScrollH: 0,
      wfCanvasRect: null,
      tlTipW: 0,
      tlTipH: 0,
      wfTipW: 0,
      wfTipH: 0,
      floatBarW: 0,
      floatBarH: 0
    },
    wfViewport: {
      virtualized: false,
      totalH: WF_ROW_H,
      winTopPx: 0,
      winLogicalH: WF_ROW_H,
      startRow: 0,
      endRow: 0,
      width: 320
    },
    resizeObserver: null,
    searchComposing: false,
    lastDataSig: '',
    renderCount: 0,
    xrayRenderCount: 0,
    skipCount: 0,
    hiddenSkipCount: 0,
    pendingRenderOnVisible: false,
    sessionKey: '',
    lastWfTreeSig: '',
    lastVisibleRowsSig: '',
    lastSwimlaneSig: '',
    wfRowElByEvId: new Map(),
    swimNodeMap: new Map(),
    swimNodeIdxMap: new Map(),
    logNodeMap: new Map(),
    data: data || null,
    opts: { ...opts },
    filteredNodes: [],
    totalSpanSec: 1,
    range: null,
    brush: null,
    suppressClickUntil: 0,

    fusion: null,
    viewStartMs: 0,
    viewEndMs: 1000,
    targetStartMs: 0,
    targetEndMs: 1000,
    zoomAnim: null,
    zoomStack: [],
    activeTurnJump: null,
    activeMilestoneId: null,
    snapEnabled: omTraceReadBoolPref(OM_TRACE_SNAP_PREF_KEY, true),
    secondClickDismiss: omTraceReadBoolPref(OM_TRACE_SECOND_CLICK_PREF_KEY, true),
    causalLinksEnabled: true,
    sel2D: null,
    tlBrush: null,
    snapAnim: null,
    fadeAnim: null,
    hoverZone: null,
    hoverEventId: null,
    selectedEventId: null,
    catFilter: 'all',
    onlyAnomalies: false,
    focusedFilePath: null,
    wbLayout: 'split',
    syncFilterOnSel: true,
    collapsedTurns: new Set(),
    drawerOpen: false,
    drawerMode: 'range',
    bgDirty: true,
    G: {
      W: 640,
      H: CANVAS_H,
      dpr: 1,
      T0: 0,
      T1: 1000,
      pillBars: [],
      idToBarIdx: new Map(),
      flagBoxes: [],
      turnClipBoxes: [],
      rangeBox: null,
      drawBox: null,
      rubber: null
    },
    lastLaneHdrLang: '',
    lastToolbarCopySig: '',
    wfRows: [],
    wfLinks: [],
    wfHoverRowIdx: -1
  };

  function getCopy() {
    const base = (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function')
      ? globalThis.__AG_LOCALIZE_DICT__(st.lang, OM_TRACE_I18N, 'execTrace')
      : (OM_TRACE_I18N[st.lang] || OM_TRACE_I18N['zh-CN']);
    const ext = omTraceBuildExtendedCopy(st.lang);
    return Object.assign({}, base, ext);
  }

  function getTotalMs() {
    return Math.max(500, Number(st.fusion?.totalMs || 1000));
  }

  function getMinSpanMs() {
    const total = getTotalMs();
    return Math.min(15, Math.max(0.05, total / 12000));
  }

  function getZoomFactor() {
    const span = Math.max(getMinSpanMs(), st.viewEndMs - st.viewStartMs);
    return getTotalMs() / span;
  }

  function nowTime() {
    if (win?.performance && typeof win.performance.now === 'function') return win.performance.now();
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
    return Date.now();
  }

  const supportsBubbling = Boolean(
    doc?.__omBubbles === true
    || (typeof Element === 'function' && containerEl instanceof Element)
  );

  function findAncestorUntil(startEl, stopEl, pred) {
    let cur = startEl;
    while (cur && cur !== stopEl) {
      if (pred(cur)) return cur;
      cur = cur.parentElement || cur.parentNode || null;
    }
    return null;
  }

  function resolveTraceSessionKey(payload) {
    if (!payload || typeof payload !== 'object') return '';
    const tl = payload.timeline || payload.tl || payload;
    return String(payload.route || payload.cascadeId || payload.sessionId || tl?.cascadeId || tl?.sessionId || '');
  }

  function isTraceContainerHidden() {
    if (doc.hidden === true || doc.visibilityState === 'hidden') return true;
    let cur = containerEl;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 32) {
      if (cur.hidden === true || (typeof cur.hasAttribute === 'function' && cur.hasAttribute('hidden'))) return true;
      if (cur.getAttribute?.('aria-hidden') === 'true') return true;
      const disp = cur.style?.display;
      const vis = cur.style?.visibility;
      if (disp === 'none' || vis === 'hidden') return true;
      if (typeof win?.getComputedStyle === 'function') {
        try {
          const cs = win.getComputedStyle(cur);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return true;
        } catch { }
      }
      cur = cur.parentElement || cur.parentNode || cur.host || null;
      depth += 1;
    }
    if (typeof containerEl.getBoundingClientRect === 'function') {
      const rect = containerEl.getBoundingClientRect();
      if (rect && Number(rect.width) <= 0 && Number(rect.height) <= 0) return true;
    }
    return false;
  }

  function resetSessionTransientState() {
    st.expandedIds.clear();
    st.collapsedTurns.clear();
    st.sel2D = null;
    st.range = null;
    st.zoomStack.length = 0;
    st.selectedEventId = null;
    st.selectedId = null;
    st.activeTurnJump = null;
    st.activeMilestoneId = null;
    st.focusedFilePath = null;
    st.hoverEventId = null;
    st.hoverZone = null;
    st.wfHoverRowIdx = -1;
    st.drawerOpen = false;
    st.lastXraySnapshot = null;
    st.lastXrayRenderSig = '';
    st.lastWfTreeSig = '';
    st.lastVisibleRowsSig = '';
    st.lastSwimlaneSig = '';
    st.wfRowElByEvId.clear();
    st.swimNodeMap.clear();
    st.swimNodeIdxMap.clear();
    st.logNodeMap.clear();
  }

  const root = doc.createElement('div');
  root.className = 'om-trace-root';
  root.setAttribute('data-om-session-view-body', 'trace');
  if (opts.theme === 'light') root.setAttribute('data-theme', 'light');
  if (doc.visibilityState === 'hidden') root.setAttribute('data-om-motion-paused', 'true');

  const toolbar = doc.createElement('div');
  toolbar.className = 'om-trace-toolbar';
  toolbar.setAttribute('data-om-trace-toolbar', 'true');

  const viewSwitch = doc.createElement('div');
  viewSwitch.className = 'om-trace-view-switch';
  viewSwitch.setAttribute('role', 'tablist');
  viewSwitch.setAttribute('data-om-trace-view-switch', 'true');

  const viewSlider = doc.createElement('span');
  viewSlider.className = 'om-trace-view-slider';
  viewSlider.setAttribute('data-om-trace-view-slider', 'true');
  viewSlider.setAttribute('aria-hidden', 'true');
  viewSwitch.appendChild(viewSlider);

  const viewKeys = ['timeline', 'xray'];
  const viewButtons = new Map();
  const syncViewSlider = () => {
    const idx = st.view === 'xray' ? 1 : 0;
    const activeBtn = viewButtons.get(st.view);
    const w = Number(activeBtn?.offsetWidth || 0);
    const l = Number(activeBtn?.offsetLeft || 0);
    if (w > 0) {
      viewSlider.style.width = `${w}px`;
      viewSlider.style.transform = `translate3d(${Math.max(0, l - 2)}px, 0, 0)`;
    } else {
      viewSlider.style.width = 'calc(50% - 2px)';
      viewSlider.style.transform = idx === 1 ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)';
    }
  };
  for (const vk of viewKeys) {
    const vbtn = doc.createElement('button');
    vbtn.type = 'button';
    vbtn.className = 'om-trace-view-btn';
    vbtn.setAttribute('role', 'tab');
    vbtn.setAttribute('data-om-trace-view', vk);
    vbtn.addEventListener('click', () => {
      if (st.view === vk) return;
      st.view = vk;
      renderAll();
    });
    vbtn.addEventListener('keydown', (ev) => {
      const k = String(ev?.key || '');
      if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
      ev.preventDefault?.();
      const idx = viewKeys.indexOf(vk);
      const nextIdx = k === 'Home' ? 0
        : (k === 'End' ? viewKeys.length - 1
          : (k === 'ArrowRight' ? (idx + 1) % viewKeys.length : (idx - 1 + viewKeys.length) % viewKeys.length));
      const nextVk = viewKeys[nextIdx];
      st.view = nextVk;
      renderAll();
      try { viewButtons.get(nextVk)?.focus?.({ preventScroll: true }); } catch { }
    });
    viewButtons.set(vk, vbtn);
    viewSwitch.appendChild(vbtn);
  }
  toolbar.appendChild(viewSwitch);

  const modesWrap = doc.createElement('div');
  modesWrap.className = 'om-trace-modes';
  modesWrap.setAttribute('role', 'group');

  const modeButtons = new Map();
  const modeKeys = ['duration', 'turn', 'call', 'subcall'];
  for (const mk of modeKeys) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'om-trace-pill';
    btn.setAttribute('data-om-trace-mode', mk);
    btn.addEventListener('click', () => {
      st.mode = mk;
      renderAll();
    });
    btn.addEventListener('keydown', (ev) => {
      const k = String(ev?.key || '');
      if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
      ev.preventDefault?.();
      const idx = modeKeys.indexOf(mk);
      const nextIdx = k === 'Home' ? 0
        : (k === 'End' ? modeKeys.length - 1
          : (k === 'ArrowRight' ? (idx + 1) % modeKeys.length : (idx - 1 + modeKeys.length) % modeKeys.length));
      const nextMk = modeKeys[nextIdx];
      st.mode = nextMk;
      renderAll();
      try { modeButtons.get(nextMk)?.focus?.({ preventScroll: true }); } catch { }
    });
    modeButtons.set(mk, btn);
    modesWrap.appendChild(btn);
  }

  const zoomCtrls = doc.createElement('div');
  zoomCtrls.className = 'om-tl-zoom-ctrls';
  const btnZoomSel = doc.createElement('button');
  btnZoomSel.type = 'button';
  btnZoomSel.className = 'om-trace-pill is-bordered';
  btnZoomSel.setAttribute('data-om-tl-zoom-sel', 'true');
  const btnZoomBack = doc.createElement('button');
  btnZoomBack.type = 'button';
  btnZoomBack.className = 'om-trace-pill is-bordered';
  btnZoomBack.setAttribute('data-om-tl-zoom-back', 'true');
  const btnZoomReset = doc.createElement('button');
  btnZoomReset.type = 'button';
  btnZoomReset.className = 'om-trace-pill is-bordered';
  btnZoomReset.setAttribute('data-om-tl-zoom-reset', 'true');
  const btnZoomOut = doc.createElement('button');
  btnZoomOut.type = 'button';
  btnZoomOut.className = 'om-trace-pill is-bordered';
  btnZoomOut.setAttribute('data-om-tl-zoom-out', 'true');
  const zoomReadout = doc.createElement('span');
  zoomReadout.className = 'om-tl-zoom-badge';
  zoomReadout.setAttribute('data-om-tl-zoom-readout', 'true');
  zoomReadout.textContent = '1.00x';
  const btnZoomIn = doc.createElement('button');
  btnZoomIn.type = 'button';
  btnZoomIn.className = 'om-trace-pill is-bordered';
  btnZoomIn.setAttribute('data-om-tl-zoom-in', 'true');
  const btnSnapToggle = doc.createElement('button');
  btnSnapToggle.type = 'button';
  btnSnapToggle.className = 'om-trace-pill is-bordered';
  btnSnapToggle.setAttribute('data-om-tl-snap-toggle', 'true');
  const btnDrawerToggle = doc.createElement('button');
  btnDrawerToggle.type = 'button';
  btnDrawerToggle.className = 'om-trace-pill is-bordered';
  btnDrawerToggle.setAttribute('data-om-tl-drawer-toggle', 'true');
  omTraceAppend(zoomCtrls, btnZoomSel, btnZoomBack, btnZoomReset, btnZoomOut, zoomReadout, btnZoomIn, btnSnapToggle, btnDrawerToggle);

  const rightTools = doc.createElement('div');
  rightTools.className = 'om-trace-right-tools';
  const countEl = doc.createElement('span');
  countEl.className = 'om-trace-count';
  const searchInput = doc.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'om-trace-search';
  searchInput.setAttribute('data-om-trace-search', 'true');
  searchInput.addEventListener('compositionstart', () => {
    st.searchComposing = true;
  });
  searchInput.addEventListener('compositionend', () => {
    st.searchComposing = false;
    st.query = String(searchInput.value || '');
    renderAll();
  });
  searchInput.addEventListener('blur', () => {
    st.searchComposing = false;
  });
  searchInput.addEventListener('input', (ev) => {
    if (st.searchComposing || ev?.isComposing) return;
    st.query = String(searchInput.value || '');
    renderAll();
  });
  searchInput.addEventListener('keydown', (ev) => {
    if (ev?.isComposing || st.searchComposing || ev?.keyCode === 229) return;
    if (ev?.key === 'Escape' && (searchInput.value || st.query)) {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      searchInput.value = '';
      st.query = '';
      renderAll();
    }
  });
  const rangeChip = doc.createElement('span');
  rangeChip.className = 'om-trace-range-chip';
  rangeChip.setAttribute('data-om-trace-range-chip', 'true');
  rangeChip.hidden = true;
  const rangeClearBtn = doc.createElement('button');
  rangeClearBtn.type = 'button';
  rangeClearBtn.className = 'om-trace-pill';
  rangeClearBtn.setAttribute('data-om-trace-range-clear', 'true');
  rangeClearBtn.hidden = true;
  rangeClearBtn.addEventListener('click', () => {
    st.range = null;
    st.sel2D = null;
    renderAll();
  });
  omTraceAppend(rightTools, rangeChip, rangeClearBtn, countEl, searchInput);

  omTraceAppend(toolbar, modesWrap, zoomCtrls, rightTools);

  const stageShell = doc.createElement('div');
  stageShell.className = 'om-trace-stage-shell';

  const timelineBody = doc.createElement('div');
  timelineBody.className = 'om-trace-timeline-body';

  const turnBar = doc.createElement('div');
  turnBar.className = 'om-tl-turnbar';
  turnBar.setAttribute('data-om-tl-turn-bar', 'true');
  const turnPillsWrap = doc.createElement('div');
  turnPillsWrap.className = 'om-tl-turn-pills';
  const viewportMetaEl = doc.createElement('div');
  viewportMetaEl.className = 'om-tl-turn-meta';
  viewportMetaEl.setAttribute('data-om-tl-viewport-meta', 'true');
  omTraceAppend(turnBar, turnPillsWrap, viewportMetaEl);

  const milestonesRow = doc.createElement('div');
  milestonesRow.className = 'om-tl-milestones-row';
  milestonesRow.setAttribute('data-om-tl-milestone-bar', 'true');

  const tlBoard = doc.createElement('div');
  tlBoard.className = 'om-tl-board';
  tlBoard.setAttribute('data-om-tl-board', 'true');
  const laneHeadersEl = doc.createElement('div');
  laneHeadersEl.className = 'om-tl-lane-headers';
  const tlCanvasWrap = doc.createElement('div');
  tlCanvasWrap.className = 'om-tl-canvas-wrap';
  const fgCanvas = doc.createElement('canvas');
  fgCanvas.className = 'om-tl-main-canvas';
  fgCanvas.setAttribute('data-om-tl-canvas', 'true');
  fgCanvas.setAttribute('tabindex', '0');
  const bgCanvas = doc.createElement('canvas');
  const tlRulerOverlay = doc.createElement('div');
  tlRulerOverlay.className = 'om-tl-ruler-overlay';
  tlRulerOverlay.setAttribute('data-om-tl-ruler-overlay', 'true');
  tlRulerOverlay.setAttribute('aria-hidden', 'true');
  const rulerTickPool = [];
  const rulerFlagPool = [];
  let lastRulerOverlaySig = '';

  const floatSelBar = doc.createElement('div');
  floatSelBar.className = 'om-tl-float-bar';
  floatSelBar.setAttribute('data-om-tl-float-bar', 'true');
  const btnFloatZoom = doc.createElement('button');
  btnFloatZoom.type = 'button';
  btnFloatZoom.className = 'om-tl-float-chip is-zoom';
  btnFloatZoom.setAttribute('data-om-tl-float-zoom', 'true');
  const btnFloatInspect = doc.createElement('button');
  btnFloatInspect.type = 'button';
  btnFloatInspect.className = 'om-tl-float-chip';
  btnFloatInspect.setAttribute('data-om-tl-float-inspect', 'true');
  const btnFloatClear = doc.createElement('button');
  btnFloatClear.type = 'button';
  btnFloatClear.className = 'om-tl-float-chip';
  btnFloatClear.setAttribute('data-om-tl-float-clear', 'true');
  omTraceAppend(floatSelBar, btnFloatZoom, btnFloatInspect, btnFloatClear);

  const tlHoverTip = doc.createElement('div');
  tlHoverTip.className = 'om-tl-hover-tip';
  tlHoverTip.setAttribute('data-om-tl-hover-tip', 'true');
  tlHoverTip.hidden = true;

  omTraceAppend(tlCanvasWrap, fgCanvas, tlRulerOverlay, floatSelBar, tlHoverTip);
  omTraceAppend(tlBoard, laneHeadersEl, tlCanvasWrap);

  const swimWrap = doc.createElement('div');
  swimWrap.className = 'om-trace-swimlane-wrap';
  swimWrap.setAttribute('data-om-trace-swimlane', 'true');
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const swimSvg = doc.createElementNS(SVG_NS, 'svg');
  swimSvg.setAttribute('class', 'om-trace-swimlane-svg');
  swimSvg.setAttribute('role', 'img');
  const hoverTip = doc.createElement('div');
  hoverTip.className = 'om-trace-hover-tip';
  hoverTip.hidden = true;
  omTraceAppend(swimWrap, swimSvg, hoverTip);
  swimWrap.setAttribute('tabindex', '0');
  swimWrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (st.range || st.sel2D)) {
      e.preventDefault?.();
      st.range = null;
      st.sel2D = null;
      renderAll();
    }
  });

  const filterBar = doc.createElement('div');
  filterBar.className = 'om-tl-filter-bar';
  filterBar.setAttribute('data-om-tl-filter-bar', 'true');
  const filterPillsWrap = doc.createElement('div');
  filterPillsWrap.className = 'om-tl-filter-pills';
  const btnClearFileFocus = doc.createElement('button');
  btnClearFileFocus.type = 'button';
  btnClearFileFocus.className = 'om-tl-file-focus-btn';
  btnClearFileFocus.setAttribute('data-om-tl-file-focus-clear', 'true');
  btnClearFileFocus.hidden = true;
  btnClearFileFocus.addEventListener('click', () => {
    st.focusedFilePath = null;
    syncFusionViews();
  });
  omTraceAppend(filterBar, filterPillsWrap, btnClearFileFocus);

  const analyticsBand = doc.createElement('div');
  analyticsBand.className = 'om-tl-analytics';
  analyticsBand.setAttribute('data-om-tl-analytics', 'true');

  const wbBar = doc.createElement('div');
  wbBar.className = 'om-tl-wb-bar';
  const wbLeft = doc.createElement('div');
  wbLeft.className = 'om-tl-wb-left';
  const btnExpandAll = doc.createElement('button');
  btnExpandAll.type = 'button';
  btnExpandAll.className = 'om-trace-pill is-bordered';
  btnExpandAll.setAttribute('data-om-tl-expand-all', 'true');
  const btnCollapseTurns = doc.createElement('button');
  btnCollapseTurns.type = 'button';
  btnCollapseTurns.className = 'om-trace-pill is-bordered';
  btnCollapseTurns.setAttribute('data-om-tl-collapse-turns', 'true');
  const btnToggleLinks = doc.createElement('button');
  btnToggleLinks.type = 'button';
  btnToggleLinks.className = 'om-trace-pill is-bordered';
  btnToggleLinks.setAttribute('data-om-tl-links-toggle', 'true');
  const btnToggleSelFilter = doc.createElement('button');
  btnToggleSelFilter.type = 'button';
  btnToggleSelFilter.className = 'om-trace-pill is-bordered';
  btnToggleSelFilter.setAttribute('data-om-tl-selfilter-toggle', 'true');
  omTraceAppend(wbLeft, btnExpandAll, btnCollapseTurns, btnToggleLinks, btnToggleSelFilter);

  const layoutPills = doc.createElement('div');
  layoutPills.className = 'om-tl-layout-pills';
  layoutPills.setAttribute('data-om-tl-layout-switch', 'true');
  const layoutBtns = new Map();
  for (const lk of ['split', 'tree', 'log']) {
    const lb = doc.createElement('button');
    lb.type = 'button';
    lb.className = 'om-trace-pill';
    lb.setAttribute('data-om-tl-layout', lk);
    lb.addEventListener('click', () => {
      st.wbLayout = lk;
      workbench.setAttribute('data-layout', lk);
      invalidateLayoutCache();
      syncLayoutButtons();
      drawWaterfallCanvas();
    });
    layoutBtns.set(lk, lb);
    layoutPills.appendChild(lb);
  }
  omTraceAppend(wbBar, wbLeft, layoutPills);

  const workbench = doc.createElement('div');
  workbench.className = 'om-tl-workbench';
  workbench.setAttribute('data-om-tl-workbench', 'true');
  workbench.setAttribute('data-layout', st.wbLayout);

  const treePane = doc.createElement('div');
  treePane.className = 'om-tl-tree-pane';
  treePane.setAttribute('data-om-tl-tree-pane', 'true');
  const treePaneHd = doc.createElement('div');
  treePaneHd.className = 'om-tl-pane-hd';
  const treePaneTitle = doc.createElement('span');
  const treePaneCount = doc.createElement('span');
  omTraceAppend(treePaneHd, treePaneTitle, treePaneCount);

  const wfScroll = doc.createElement('div');
  wfScroll.className = 'om-tl-wf-scroll';
  wfScroll.setAttribute('data-om-tl-wf-scroll', 'true');
  const wfInner = doc.createElement('div');
  wfInner.className = 'om-tl-wf-inner';
  const wfTreeCol = doc.createElement('div');
  wfTreeCol.className = 'om-tl-wf-tree-col';
  wfTreeCol.setAttribute('data-om-tl-wf-tree', 'true');
  const wfGanttCol = doc.createElement('div');
  wfGanttCol.className = 'om-tl-wf-gantt-col';
  const wfCanvas = doc.createElement('canvas');
  wfCanvas.className = 'om-tl-wf-canvas';
  wfCanvas.setAttribute('data-om-tl-waterfall-canvas', 'true');
  wfGanttCol.appendChild(wfCanvas);
  const wfTooltip = doc.createElement('div');
  wfTooltip.className = 'om-tl-wf-tooltip';
  wfTooltip.setAttribute('data-om-tl-wf-tooltip', 'true');
  wfTooltip.hidden = true;
  omTraceAppend(wfInner, wfTreeCol, wfGanttCol);
  omTraceAppend(wfScroll, wfInner, wfTooltip);
  omTraceAppend(treePane, treePaneHd, wfScroll);

  const logPane = doc.createElement('div');
  logPane.className = 'om-tl-log-pane';
  logPane.setAttribute('data-om-tl-log-pane', 'true');
  const logPaneHd = doc.createElement('div');
  logPaneHd.className = 'om-tl-pane-hd';
  const logPaneTitle = doc.createElement('span');
  const logPaneCount = doc.createElement('span');
  omTraceAppend(logPaneHd, logPaneTitle, logPaneCount);

  const scrollBox = doc.createElement('div');
  scrollBox.className = 'om-trace-scroll';
  scrollBox.setAttribute('data-om-view-scroll', 'trace');
  scrollBox.setAttribute('data-om-trace-stream', 'true');
  const topSpacer = doc.createElement('div');
  topSpacer.className = 'om-trace-spacer-top';
  const itemsHost = doc.createElement('div');
  itemsHost.className = 'om-trace-items-host';
  const botSpacer = doc.createElement('div');
  botSpacer.className = 'om-trace-spacer-bot';
  omTraceAppend(scrollBox, topSpacer, itemsHost, botSpacer);
  omTraceAppend(logPane, logPaneHd, scrollBox);

  omTraceAppend(workbench, treePane, logPane);

  omTraceAppend(timelineBody, turnBar, milestonesRow, tlBoard, swimWrap, filterBar, analyticsBand, wbBar, workbench);

  const drawerEl = doc.createElement('aside');
  drawerEl.className = 'om-tl-drawer';
  drawerEl.setAttribute('data-om-tl-drawer', 'true');
  const drawerHd = doc.createElement('div');
  drawerHd.className = 'om-tl-drawer-hd';
  const drawerTitle = doc.createElement('div');
  drawerTitle.className = 'om-tl-drawer-title';
  const drawerActions = doc.createElement('div');
  drawerActions.style.cssText = 'display:inline-flex;align-items:center;gap:4px;flex-shrink:0;';
  const btnDrawerBack = doc.createElement('button');
  btnDrawerBack.type = 'button';
  btnDrawerBack.className = 'om-trace-pill is-bordered om-tl-drawer-back';
  btnDrawerBack.setAttribute('data-om-tl-drawer-back', 'true');
  btnDrawerBack.hidden = true;
  const btnDrawerClose = doc.createElement('button');
  btnDrawerClose.type = 'button';
  btnDrawerClose.className = 'om-trace-pill is-bordered';
  btnDrawerClose.setAttribute('data-om-tl-drawer-close', 'true');
  omTraceAppend(drawerActions, btnDrawerBack, btnDrawerClose);
  omTraceAppend(drawerHd, drawerTitle, drawerActions);
  const drawerBody = doc.createElement('div');
  drawerBody.className = 'om-tl-drawer-body';
  drawerBody.setAttribute('data-om-tl-drawer-body', 'true');
  omTraceAppend(drawerEl, drawerHd, drawerBody);

  omTraceAppend(stageShell, timelineBody, drawerEl);

  const xrayStage = doc.createElement('div');
  xrayStage.className = 'om-kx-stage';
  xrayStage.setAttribute('data-om-trace-xray-view', 'true');
  xrayStage.hidden = st.view !== 'xray';

  omTraceAppend(root, toolbar, stageShell, xrayStage);
  containerEl.replaceChildren(root);

  function syncLayoutButtons() {
    const copy = getCopy();
    const map = {
      split: copy.tlLayoutSplit,
      tree: copy.tlLayoutTree,
      log: copy.tlLayoutLog
    };
    for (const [k, btn] of layoutBtns.entries()) {
      btn.textContent = map[k];
      const act = st.wbLayout === k;
      btn.classList.toggle('is-active', act);
      btn.setAttribute('aria-pressed', act ? 'true' : 'false');
    }
  }

  function eventMatchesFusionFilter(ev) {
    if (!ev) return false;
    if (st.catFilter !== 'all' && ev.filterGroup !== st.catFilter) return false;
    if (st.onlyAnomalies && !ev.isAnomaly) return false;
    if (st.focusedFilePath && ev.filePath !== st.focusedFilePath) return false;
    const q = st.query.trim().toLowerCase();
    if (q) {
      const hay = `${ev.id} ${ev.seqId} ${ev.label} ${ev.summary} ${ev.target} ${ev.filePath || ''} ${ev.anomalyLabel || ''} ${ev.modelLabel || ''} S${ev.stepIndex ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function getActiveScopeEvents() {
    const all = st.fusion?.events || [];
    if (st.sel2D && st.sel2D.ids.size > 0) {
      return all.filter((ev) => st.sel2D.ids.has(ev.id) && eventMatchesFusionFilter(ev));
    }
    return all.filter(eventMatchesFusionFilter);
  }

  function invalidateLayoutCache() {
    const lc = st.layoutCache;
    lc.tlWrapW = 0;
    lc.tlWrapH = 0;
    lc.fgRect = null;
    lc.wfGanttW = 0;
    lc.wfTreeW = 0;
    lc.wfScrollW = 0;
    lc.wfScrollH = 0;
    lc.wfCanvasRect = null;
    lc.tlTipW = 0;
    lc.tlTipH = 0;
    lc.wfTipW = 0;
    lc.wfTipH = 0;
    lc.floatBarW = 0;
    lc.floatBarH = 0;
  }

  function readCachedTlWrapWidth(refresh = false) {
    const lc = st.layoutCache;
    if (refresh || !(lc.tlWrapW > 0)) {
      let measured = Number(tlCanvasWrap.clientWidth || 0);
      if (!(measured > 0) && typeof tlCanvasWrap.getBoundingClientRect === 'function') {
        const r = tlCanvasWrap.getBoundingClientRect();
        if (r && Number(r.width) > 0) measured = Math.round(Number(r.width));
      }
      if (measured > 0) lc.tlWrapW = Math.max(160, measured);
      const measuredH = Number(tlCanvasWrap.clientHeight || 0);
      if (measuredH > 0) lc.tlWrapH = Math.max(120, measuredH);
    }
    return lc.tlWrapW > 0 ? lc.tlWrapW : 480;
  }

  function readCachedWfMetrics(refresh = false) {
    const lc = st.layoutCache;
    if (refresh || !(lc.wfGanttW > 0)) {
      const gw = Number(wfGanttCol.clientWidth || 0);
      if (gw > 0) lc.wfGanttW = Math.max(140, gw);
    }
    if (refresh || !(lc.wfTreeW > 0)) {
      const tw = Number(wfTreeCol.clientWidth || 0);
      if (tw > 0) lc.wfTreeW = tw;
    }
    if (refresh || !(lc.wfScrollW > 0)) {
      const sw = Number(wfScroll.clientWidth || 0);
      if (sw > 0) lc.wfScrollW = Math.max(220, sw);
    }
    if (refresh || !(lc.wfScrollH > 0)) {
      const sh = Number(wfScroll.clientHeight || 0);
      if (sh > 0) lc.wfScrollH = Math.max(120, sh);
    }
    return {
      wfGanttW: lc.wfGanttW > 0 ? lc.wfGanttW : 320,
      wfTreeW: lc.wfTreeW > 0 ? lc.wfTreeW : 160,
      wfScrollW: lc.wfScrollW > 0 ? lc.wfScrollW : ((lc.wfTreeW > 0 ? lc.wfTreeW : 160) + (lc.wfGanttW > 0 ? lc.wfGanttW : 320)),
      wfScrollH: lc.wfScrollH > 0 ? lc.wfScrollH : 360
    };
  }

  function readCachedCanvasRect(canvasEl, cacheKey, logicalW, logicalH, refresh = false) {
    const lc = st.layoutCache;
    if (refresh || !lc[cacheKey]) {
      const r = typeof canvasEl.getBoundingClientRect === 'function'
        ? canvasEl.getBoundingClientRect()
        : { left: 0, top: 0, width: logicalW, height: logicalH };
      lc[cacheKey] = {
        left: Number(r.left || 0),
        top: Number(r.top || 0),
        width: Math.max(1, Number(r.width || logicalW)),
        height: Math.max(1, Number(r.height || logicalH))
      };
    }
    return lc[cacheKey];
  }

  function scheduleWaterfallDraw() {
    if (st.disposed || !st.active || doc.visibilityState === 'hidden') return;
    if (st.wfRafId != null) return;
    if (win && typeof win.requestAnimationFrame === 'function') {
      st.wfRafId = win.requestAnimationFrame(() => {
        st.wfRafId = null;
        if (st.disposed || !st.active) return;
        drawWaterfallCanvas();
      });
    } else {
      drawWaterfallCanvas();
    }
  }

  function kickTlRaf() {
    if (st.disposed || !st.active || doc.visibilityState === 'hidden') return;
    if (st.tlRafId != null) return;
    if (win && typeof win.requestAnimationFrame === 'function') {
      st.tlRafId = win.requestAnimationFrame((ts) => {
        st.tlRafId = null;
        if (st.disposed) return;
        const more = paintMainCanvas(ts || nowTime());
        if (more) kickTlRaf();
      });
    } else {
      paintMainCanvas(nowTime());
    }
  }

  function syncZoomControls() {
    const copy = getCopy();
    const total = getTotalMs();
    const span = Math.max(getMinSpanMs(), st.viewEndMs - st.viewStartMs);
    const z = total / span;
    const zTxt = z >= 1000 ? `${Math.round(z)}x` : (z >= 100 ? `${z.toFixed(0)}x` : (z >= 10 ? `${z.toFixed(1)}x` : `${z.toFixed(2)}x`));
    zoomReadout.textContent = zTxt;
    btnZoomSel.disabled = !(st.sel2D && st.sel2D.ids.size > 0);
    btnZoomBack.disabled = st.zoomStack.length === 0;
    btnZoomSel.title = btnZoomSel.disabled ? copy.rangeHint : copy.tlZoomToSel;
    btnZoomBack.title = btnZoomBack.disabled ? copy.tlPanoramic : copy.tlZoomBack;
    const cw = readCachedTlWrapWidth(false);
    const ticks = omTraceComputeTicks(st.viewStartMs, st.viewEndMs, cw);
    const stepTxt = omTraceFormatTickStep(ticks.stepMs);
    const prec = span < 5000 ? 3 : 2;
    viewportMetaEl.textContent = `${copy.tlViewportPrefix} ${omTraceFormatRelClock(st.viewStartMs, prec)} - ${omTraceFormatRelClock(st.viewEndMs, prec)} (${omTraceFormatDurMs(span)}) · ${copy.tlStepTickPrefix} ${stepTxt}`;
  }

  function animateZoomTo(nextStart, nextEnd, durMs = ZOOM_MS, pushStack = false) {
    const total = getTotalMs();
    const minSpan = getMinSpanMs();
    const span = omTraceClamp(nextEnd - nextStart, minSpan, total);
    const s = omTraceClamp(nextStart, 0, Math.max(0, total - span));
    const e = s + span;

    if (pushStack) {
      const curSpan = st.viewEndMs - st.viewStartMs;
      if (Math.abs(s - st.viewStartMs) > 0.5 || Math.abs(span - curSpan) > 0.5) {
        st.zoomStack.push([st.viewStartMs, st.viewEndMs, st.activeTurnJump]);
        if (st.zoomStack.length > 24) st.zoomStack.shift();
      }
    }

    st.targetStartMs = s;
    st.targetEndMs = e;
    if (durMs <= 0 || !win || typeof win.requestAnimationFrame !== 'function' || doc.visibilityState === 'hidden') {
      st.viewStartMs = s;
      st.viewEndMs = e;
      st.zoomAnim = null;
      st.bgDirty = true;
      syncZoomControls();
      paintMainCanvas(nowTime());
      drawWaterfallCanvas();
      return;
    }
    st.zoomAnim = {
      from: [st.viewStartMs, st.viewEndMs],
      to: [s, e],
      t0: nowTime(),
      dur: durMs
    };
    kickTlRaf();
  }

  function resetFullZoom(animated = true) {
    st.zoomStack.length = 0;
    st.activeTurnJump = null;
    st.activeMilestoneId = null;
    renderTurnAndMilestoneBars();
    animateZoomTo(0, getTotalMs(), animated ? ZOOM_MS : 0, false);
  }

  function toggleTurnJump(turnNum) {
    if (turnNum === 'all' || turnNum == null) {
      resetFullZoom(true);
      return;
    }
    const tn = Number(turnNum);
    if (st.secondClickDismiss && st.activeTurnJump === tn) {
      resetFullZoom(true);
      return;
    }
    const t = (st.fusion?.turns || []).find((x) => x.turn === tn);
    if (!t) return;
    st.activeTurnJump = tn;
    st.activeMilestoneId = null;
    renderTurnAndMilestoneBars();
    const pad = Math.max(10, (t.endMs - t.startMs) * 0.04);
    animateZoomTo(t.startMs - pad, t.endMs + pad, ZOOM_MS, true);
  }

  function toggleMilestoneFocus(msId) {
    if (st.secondClickDismiss && st.activeMilestoneId === msId) {
      st.activeMilestoneId = null;
      st.selectedEventId = null;
      st.selectedId = null;
      st.drawerOpen = false;
      resetFullZoom(true);
      syncFusionViews();
      return;
    }
    const ev = st.fusion?.eventMap?.get(msId);
    if (!ev) return;
    st.activeMilestoneId = msId;
    st.activeTurnJump = null;
    st.selectedEventId = ev.id;
    st.selectedId = ev.id;
    st.drawerMode = 'event';
    st.drawerOpen = true;
    const span = omTraceClamp(Math.max(ev.durationMs * 5, 180), getMinSpanMs(), getTotalMs());
    const mid = (ev.startRelMs + ev.endRelMs) / 2;
    renderTurnAndMilestoneBars();
    animateZoomTo(mid - span / 2, mid + span / 2, ZOOM_MS, true);
    syncFusionViews();
  }

  function toggleEventSelection(evId, optsClick = {}) {
    const id = String(evId || '');
    if (!id) return;
    if (st.secondClickDismiss && st.selectedEventId === id && st.drawerOpen && st.drawerMode === 'event') {
      st.selectedEventId = null;
      st.selectedId = null;
      st.activeMilestoneId = null;
      st.drawerOpen = false;
      syncFusionViews();
      return;
    }
    const ev = st.fusion?.eventMap?.get(id);
    if (!ev) return;
    st.selectedEventId = id;
    st.selectedId = id;
    st.drawerMode = 'event';
    st.drawerOpen = true;
    if (optsClick.zoom) {
      const span = omTraceClamp(Math.max(ev.durationMs * 5, 180), getMinSpanMs(), getTotalMs());
      const mid = (ev.startRelMs + ev.endRelMs) / 2;
      st.activeTurnJump = null;
      renderTurnAndMilestoneBars();
      animateZoomTo(mid - span / 2, mid + span / 2, ZOOM_MS, true);
    } else if (ev.endRelMs < st.viewStartMs || ev.startRelMs > st.viewEndMs) {
      const curSpan = st.viewEndMs - st.viewStartMs;
      const mid = (ev.startRelMs + ev.endRelMs) / 2;
      animateZoomTo(mid - curSpan / 2, mid + curSpan / 2, 180, false);
    }
    syncFusionViews();
  }

  function computeSel2DRangeBox() {
    const G = st.G;
    if (!st.sel2D || !st.sel2D.ids.size) return null;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    let found = 0;
    st.sel2D.ids.forEach((id) => {
      const bIdx = G.idToBarIdx.get(id);
      if (bIdx != null) {
        const b = G.pillBars[bIdx];
        x0 = Math.min(x0, b.x);
        x1 = Math.max(x1, b.x + b.w);
        y0 = Math.min(y0, b.y);
        y1 = Math.max(y1, b.y + b.h);
        found += 1;
      }
    });
    if (!found) {
      const span = Math.max(1e-3, G.T1 - G.T0);
      const px0 = ((st.sel2D.t0 - G.T0) / span) * G.W;
      const px1 = ((st.sel2D.t1 - G.T0) / span) * G.W;
      if (px1 < 0 || px0 > G.W) return null;
      x0 = omTraceClamp(px0, 0, G.W);
      x1 = omTraceClamp(px1, 0, G.W);
      const lnTop = LANE_LAYOUT[st.sel2D.trackMin] || LANE_LAYOUT[0];
      const lnBot = LANE_LAYOUT[st.sel2D.trackMax] || LANE_LAYOUT[4];
      y0 = lnTop.y + 4;
      y1 = lnBot.y + lnBot.h - 4;
    }
    const pad = 3.5;
    return {
      x: Math.max(1, x0 - pad),
      y: Math.max(LANES_TOP + 1, y0 - pad),
      w: Math.max(8, Math.min(G.W - 2, x1 - x0 + pad * 2)),
      h: Math.max(12, y1 - y0 + pad * 2)
    };
  }

  function buildBgAndBars() {
    const copy = getCopy();
    const W = readCachedTlWrapWidth(false);
    const H = CANVAS_H;
    const dpr = Math.min(Number(win?.devicePixelRatio || 1), 2);
    const PW = Math.round(W * dpr);
    const PH = Math.round(H * dpr);

    if (fgCanvas.width !== PW || fgCanvas.height !== PH) {
      fgCanvas.width = PW;
      fgCanvas.height = PH;
    }
    if (bgCanvas.width !== PW || bgCanvas.height !== PH) {
      bgCanvas.width = PW;
      bgCanvas.height = PH;
    }

    const isDark = st.opts?.theme !== 'light';
    const T0 = st.viewStartMs;
    const T1 = st.viewEndMs;
    const span = Math.max(1e-3, T1 - T0);
    const X = (ms) => ((ms - T0) / span) * W;

    const ctx = omTraceWrapCanvasCtx(bgCanvas.getContext?.('2d'));
    const measureMonoFn = ctx
      ? (str) => {
        ctx.font = '500 9.5px ui-monospace, SFMono-Regular, Consolas, monospace';
        return ctx.measureText(str).width;
      }
      : null;
    const ticks = omTraceComputeTicks(T0, T1, W, measureMonoFn);
    const visibleTicks = [];
    for (let i = 0; i < ticks.majors.length; i += 1) {
      const tk = ticks.majors[i];
      if (tk.showLabel !== false) visibleTicks.push(tk);
    }

    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.04)';
      ctx.fillRect(0, 0, W, RULER_H);
      ctx.fillStyle = isDark ? 'rgba(255,255,255,0.015)' : 'rgba(15,23,42,0.02)';
      ctx.fillRect(0, RULER_H, W, NLE_H);

      for (let i = 0; i < LANE_LAYOUT.length; i += 1) {
        const ln = LANE_LAYOUT[i];
        if (i % 2 === 1) {
          ctx.fillStyle = isDark ? 'rgba(255,255,255,0.016)' : 'rgba(15,23,42,0.018)';
          ctx.fillRect(0, ln.y, W, ln.h);
        }
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, ln.y + ln.h + 0.5);
        ctx.lineTo(W, ln.y + ln.h + 0.5);
        ctx.stroke();
      }

      const subLn = LANE_LAYOUT[4];
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.035)' : 'rgba(15,23,42,0.04)';
      for (let s = 1; s <= 2; s += 1) {
        const sy = Math.round(subLn.y + (subLn.h / 3) * s) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, sy);
        ctx.lineTo(W, sy);
        ctx.stroke();
      }

      for (const m of ticks.minors) {
        const xx = Math.round(m.x) + 0.5;
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.06)';
        ctx.beginPath();
        ctx.moveTo(xx, 0);
        ctx.lineTo(xx, 5);
        ctx.stroke();
      }
      for (const tk of ticks.majors) {
        const xx = Math.round(tk.x) + 0.5;
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.16)';
        ctx.beginPath();
        ctx.moveTo(xx, 0);
        ctx.lineTo(xx, 10);
        ctx.stroke();
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.055)';
        ctx.beginPath();
        ctx.moveTo(xx, LANES_TOP);
        ctx.lineTo(xx, H);
        ctx.stroke();
      }

      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.11)';
      ctx.beginPath();
      ctx.moveTo(0, RULER_H + 0.5);
      ctx.lineTo(W, RULER_H + 0.5);
      ctx.moveTo(0, LANES_TOP + 0.5);
      ctx.lineTo(W, LANES_TOP + 0.5);
      ctx.stroke();
    }

    const turnClipBoxes = [];
    const turnAccents = ['#60A5FA', '#9B82E0', '#D56C9E', '#49B49B', '#D99126', '#22B8CF'];
    const turns = st.fusion?.turns || [];
    for (let i = 0; i < turns.length; i += 1) {
      const t = turns[i];
      if (t.endMs < T0 || t.startMs > T1) continue;
      const rx1 = X(t.startMs);
      const rx2 = X(t.endMs);
      const cx1 = Math.max(0, rx1) + 1;
      const cx2 = Math.min(W, rx2) - 1;
      const cw = Math.max(3, cx2 - cx1);
      const cy = RULER_H + 3;
      const ch = NLE_H - 6;
      const accent = turnAccents[i % turnAccents.length];
      const isAct = st.activeTurnJump === t.turn;
      let fit = omTraceResolveTurnClipLabelFit(cw, t, copy, ctx);
      if (ctx) {
        if (rx1 > 1 && rx1 < W - 1) {
          ctx.save();
          ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.13)';
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(Math.round(rx1) + 0.5, RULER_H);
          ctx.lineTo(Math.round(rx1) + 0.5, H);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
        ctx.save();
        ctx.fillStyle = isAct
          ? (isDark ? 'rgba(59,130,246,0.22)' : 'rgba(37,99,235,0.14)')
          : (isDark ? 'rgba(255,255,255,0.05)' : '#ffffff');
        ctx.beginPath();
        ctx.roundRect(cx1, cy, cw, ch, 4);
        ctx.fill();
        ctx.fillStyle = accent;
        ctx.fillRect(cx1, cy, cw, 2.5);
        ctx.strokeStyle = isAct ? accent : (isDark ? 'rgba(255,255,255,0.13)' : 'rgba(15,23,42,0.14)');
        ctx.lineWidth = isAct ? 1.4 : 1;
        ctx.beginPath();
        ctx.roundRect(cx1, cy, cw, ch, 4);
        ctx.stroke();
        if (fit.mode !== 'none' && fit.text) {
          ctx.font = OM_TL_CLIP_MAIN_FONT;
          const actualMainW = Number(ctx.measureText(fit.text)?.width || 0);
          if (fit.padLeft + actualMainW > cw - 3) {
            const fallbackCompact = `T${t.turn}`;
            const fallbackW = Number(ctx.measureText(fallbackCompact)?.width || 0);
            if (cw >= Math.max(18 + String(t.turn).length * 7, Math.ceil(fallbackW) + 10) && fallbackW <= cw - 8) {
              const fbPad = Math.max(4, Math.floor((cw - fallbackW) / 2));
              fit = {
                ...fit,
                mode: 'compact',
                text: fallbackCompact,
                textPx: Math.ceil(fallbackW),
                subText: '',
                subTextPx: 0,
                padLeft: fbPad,
                padRight: Math.max(0, cw - fbPad - Math.ceil(fallbackW))
              };
            } else {
              fit = {
                ...fit,
                mode: 'none',
                text: '',
                textPx: 0,
                subText: '',
                subTextPx: 0,
                padLeft: 0,
                padRight: 0
              };
            }
          }
          if (fit.mode !== 'none' && fit.text) {
            ctx.beginPath();
            ctx.rect(cx1 + 2, cy, Math.max(1, cw - 4), ch);
            ctx.clip();
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            ctx.font = OM_TL_CLIP_MAIN_FONT;
            ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
            ctx.fillText(fit.text, cx1 + fit.padLeft, cy + ch / 2 + 1);
            if (fit.subText) {
              ctx.font = OM_TL_CLIP_SUB_FONT;
              const actualSubW = Number(ctx.measureText(fit.subText)?.width || fit.subTextPx);
              if (fit.padLeft + fit.textPx + 12 + actualSubW + fit.padRight <= cw) {
                ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
                ctx.fillText(fit.subText, cx1 + cw - actualSubW - fit.padRight, cy + ch / 2 + 1);
              }
            }
          }
        }
        ctx.restore();
      }
      turnClipBoxes.push({
        turn: t.turn,
        x: cx1,
        y: cy,
        w: cw,
        h: ch,
        labelMode: fit.mode,
        labelText: fit.text,
        textPx: fit.textPx,
        subText: fit.subText,
        subTextPx: fit.subTextPx,
        padLeft: fit.padLeft,
        padRight: fit.padRight,
        compactLabelMinPx: fit.compactLabelMinPx,
        fullLabelMinPx: fit.fullLabelMinPx,
        accent,
        turnObj: t
      });
    }

    const flagBoxes = [];
    const milestones = st.fusion?.milestones || [];
    const flagCandidates = [];
    if (ctx) {
      ctx.font = '500 9.5px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    }
    for (const m of milestones) {
      if (m.endMs < T0 - span * 0.01 || m.ms > T1 + span * 0.01) continue;
      const px = omTraceClamp(X(m.ms), 3, W - 3);
      const measuredTextW = ctx ? Number(ctx.measureText(m.label).width || 0) : 0;
      const estTextW = omTraceEstimateTextPx(m.label, false);
      const pillW = Math.ceil(Math.max(measuredTextW, estTextW)) + 15;
      if (pillW > W - 6) continue;
      const bx = omTraceClamp(Math.round(px - 6), 3, Math.floor(W - pillW - 3));
      const isFocused = st.activeMilestoneId === m.id || st.selectedEventId === m.id;
      const effPriority = isFocused ? 0 : (m.isCompaction ? 1 : (Number(m.priority) || 3));
      const effSeverity = Number(m.severity || 0);
      flagCandidates.push({ m, px, bx, pillW, effPriority, effSeverity });
    }
    flagCandidates.sort((a, b) => (a.effPriority - b.effPriority) || (b.effSeverity - a.effSeverity) || (a.m.ms - b.m.ms));

    const FLAG_SAFE_GAP = 8;
    const occupiedFlagRanges = [];
    const placedFlags = [];
    for (let i = 0; i < flagCandidates.length; i += 1) {
      const cand = flagCandidates[i];
      const left = cand.bx;
      const right = cand.bx + cand.pillW;
      let collided = false;
      for (let j = 0; j < occupiedFlagRanges.length; j += 1) {
        const occ = occupiedFlagRanges[j];
        if (left < occ[1] + FLAG_SAFE_GAP && right + FLAG_SAFE_GAP > occ[0]) {
          collided = true;
          break;
        }
      }
      if (collided) continue;
      occupiedFlagRanges.push([left, right]);
      placedFlags.push(cand);
    }
    placedFlags.sort((a, b) => a.bx - b.bx);

    const fy = 16;
    const fh = 16;
    for (const it of placedFlags) {
      const col = isDark ? it.m.colorDark : it.m.colorLight;
      if (ctx) {
        ctx.save();
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.36;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(Math.round(it.px) + 0.5, fy + fh);
        ctx.lineTo(Math.round(it.px) + 0.5, H);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      flagBoxes.push({
        id: it.m.id,
        turn: it.m.turn,
        kind: it.m.kind || '',
        isCompaction: Boolean(it.m.isCompaction),
        label: it.m.label,
        ms: it.m.ms,
        endMs: it.m.endMs,
        x: it.bx,
        y: fy - 1,
        w: it.pillW,
        h: fh + 2
      });
    }

    let overlayHash = 2166136261;
    overlayHash = omTraceFnv1aNum(overlayHash, W);
    overlayHash = omTraceFnv1aNum(overlayHash, isDark ? 1 : 0);
    overlayHash = omTraceFnv1aNum(overlayHash, visibleTicks.length);
    for (let i = 0; i < visibleTicks.length; i += 1) {
      const tk = visibleTicks[i];
      overlayHash = omTraceFnv1aBoundStr(overlayHash, tk.label);
      overlayHash = omTraceFnv1aNum(overlayHash, tk.labelLeft);
    }
    overlayHash = omTraceFnv1aNum(overlayHash, placedFlags.length);
    for (let i = 0; i < placedFlags.length; i += 1) {
      const pf = placedFlags[i];
      overlayHash = omTraceFnv1aBoundStr(overlayHash, pf.m.id);
      overlayHash = omTraceFnv1aBoundStr(overlayHash, pf.m.label);
      overlayHash = omTraceFnv1aNum(overlayHash, pf.bx);
    }
    const nextOverlaySig = `${visibleTicks.length}:${placedFlags.length}:${overlayHash.toString(36)}`;
    if (lastRulerOverlaySig !== nextOverlaySig) {
      lastRulerOverlaySig = nextOverlaySig;
      const overlayNodes = [];
      const tickColor = isDark ? '#94a3b8' : '#475569';
      for (let i = 0; i < visibleTicks.length; i += 1) {
        const tk = visibleTicks[i];
        let node = rulerTickPool[i];
        if (!node) {
          node = doc.createElement('span');
          node.className = 'om-tl-ruler-tick';
          node.setAttribute('data-om-tl-ruler-tick', 'true');
          rulerTickPool.push(node);
        }
        node.textContent = tk.label;
        node.setAttribute('data-tick-ms', String(tk.ms));
        node.style.left = `${tk.labelLeft}px`;
        node.style.color = tickColor;
        overlayNodes.push(node);
      }
      for (let i = 0; i < placedFlags.length; i += 1) {
        const pf = placedFlags[i];
        const col = isDark ? pf.m.colorDark : pf.m.colorLight;
        let node = rulerFlagPool[i];
        if (!node) {
          node = doc.createElement('span');
          node.className = 'om-tl-ruler-flag';
          rulerFlagPool.push(node);
        }
        node.textContent = pf.m.label;
        node.setAttribute('data-om-tl-ruler-flag', pf.m.id);
        node.setAttribute('data-flag-turn', String(pf.m.turn));
        node.setAttribute('data-flag-kind', String(pf.m.kind || ''));
        node.style.left = `${pf.bx}px`;
        node.style.color = col;
        node.style.borderColor = col;
        overlayNodes.push(node);
      }
      tlRulerOverlay.replaceChildren(...overlayNodes);
    }

    const pillBars = [];
    const idToBarIdx = new Map();
    const events = st.fusion?.events || [];
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (ev.endRelMs < T0 || ev.startRelMs > T1) continue;
      const ti = omTraceClamp(ev.track, 0, 4);
      const ln = LANE_LAYOUT[ti];
      const rawX1 = X(ev.startRelMs);
      const rawX2 = X(ev.endRelMs);
      const cx1 = Math.max(-2, rawX1);
      const cx2 = Math.min(W + 2, rawX2);
      const minW = (ti === 4 && ev.cat === 'compaction') ? 8 : 5;
      let bx = cx1;
      let bw = cx2 - cx1;
      if (bw < minW) {
        const mid = (rawX1 + rawX2) / 2;
        bx = omTraceClamp(mid - minW / 2, 0, Math.max(0, W - minW));
        bw = minW;
      } else {
        bx = Math.max(0, cx1);
        bw = Math.min(W - bx, cx2 - bx);
      }
      let by = ln.y + Math.floor((ln.h - ln.bh) / 2);
      let bh = ln.bh;
      if (ti === 4) {
        if (ev.cat === 'compaction') {
          by = ln.y + 5;
          bh = ln.h - 10;
        } else {
          bh = 11;
          by = ln.y + 4 + (ev.subLane || 0) * 12;
        }
      }
      const idx = pillBars.length;
      pillBars.push({
        idx,
        ev,
        trackIdx: ti,
        x: bx,
        y: by,
        w: bw,
        h: bh,
        color: isDark ? ev.colorDark : ev.colorLight,
        matchedFilter: eventMatchesFusionFilter(ev)
      });
      idToBarIdx.set(ev.id, idx);
    }

    st.G = {
      W,
      H,
      dpr,
      T0,
      T1,
      pillBars,
      idToBarIdx,
      tickBoxes: visibleTicks.map((tk) => ({
        ms: tk.ms,
        label: tk.label,
        x: tk.labelLeft,
        w: tk.labelWidth
      })),
      flagBoxes,
      turnClipBoxes,
      rangeBox: null,
      drawBox: null,
      rubber: null
    };
    st.G.rangeBox = computeSel2DRangeBox();
    st.bgDirty = false;
  }

  function computeLiveRubber(B) {
    const G = st.G;
    const xMin = omTraceClamp(Math.min(B.xa, B.xbSnap), 0, G.W);
    const xMax = omTraceClamp(Math.max(B.xa, B.xbSnap), 0, G.W);
    const yMin = omTraceClamp(Math.min(B.ya, B.yb), LANES_TOP, CANVAS_H);
    const yMax = omTraceClamp(Math.max(B.ya, B.yb), LANES_TOP, CANVAS_H);
    return { x: xMin, y: yMin, w: Math.max(1, xMax - xMin), h: Math.max(1, yMax - yMin) };
  }

  function hitTest2DRubber(rub) {
    const G = st.G;
    const hitIds = new Set();
    const hitTracks = new Set();
    for (let i = 0; i < G.pillBars.length; i += 1) {
      const b = G.pillBars[i];
      if (!b.matchedFilter) continue;
      if (b.x < rub.x + rub.w && b.x + b.w > rub.x && b.y < rub.y + rub.h && b.y + b.h > rub.y) {
        hitIds.add(b.ev.id);
        hitTracks.add(b.trackIdx);
      }
    }
    return { hitIds, hitTracks };
  }

  function resolveSnapX(rawX, altPressed) {
    const G = st.G;
    const cx = omTraceClamp(rawX, 0, G.W);
    if (!st.snapEnabled || altPressed || G.W <= 0) {
      return { x: cx, snapped: false, label: '', ms: 0 };
    }
    const span = Math.max(1e-3, G.T1 - G.T0);
    const radiusPx = 8;
    let best = null;
    let bestScore = Infinity;
    const targets = st.fusion?.snapTargets || [];
    for (let i = 0; i < targets.length; i += 1) {
      const t = targets[i];
      if (t.ms < G.T0 - span * 0.03 || t.ms > G.T1 + span * 0.03) continue;
      const tx = ((t.ms - G.T0) / span) * G.W;
      const dist = Math.abs(tx - cx);
      if (dist <= radiusPx) {
        const score = dist - t.priority * 0.35;
        if (score < bestScore) {
          bestScore = score;
          best = { x: omTraceClamp(tx, 0, G.W), snapped: true, label: t.label, ms: t.ms };
        }
      }
    }
    return best || { x: cx, snapped: false, label: '', ms: G.T0 + (cx / G.W) * span };
  }

  function syncFloatSelBar(drawBox) {
    const copy = getCopy();
    if (!drawBox || (st.tlBrush && st.tlBrush.moved)) {
      floatSelBar.classList.remove('is-visible');
      return;
    }
    const cnt = st.sel2D ? st.sel2D.ids.size : 0;
    if (!cnt) {
      floatSelBar.classList.remove('is-visible');
      return;
    }
    btnFloatInspect.textContent = `${copy.tlFloatInspect} (${cnt})`;
    floatSelBar.classList.add('is-visible');
    const lc = st.layoutCache;
    if (!(lc.floatBarW > 0)) {
      const fw = Number(floatSelBar.offsetWidth || 0);
      const fh = Number(floatSelBar.offsetHeight || 0);
      if (fw > 0) lc.floatBarW = fw;
      if (fh > 0) lc.floatBarH = fh;
    }
    const barW = lc.floatBarW > 0 ? lc.floatBarW : 210;
    const barH = lc.floatBarH > 0 ? lc.floatBarH : 26;
    const fx = omTraceClamp(drawBox.x + drawBox.w - barW, 4, Math.max(4, st.G.W - barW - 4));
    let fy = drawBox.y - barH - 5;
    if (fy < 4) {
      fy = drawBox.y + drawBox.h + 5;
      if (fy + barH > CANVAS_H - 4) fy = omTraceClamp(drawBox.y + 4, 4, CANVAS_H - barH - 4);
    }
    floatSelBar.style.transform = `translate3d(${Math.round(fx)}px, ${Math.round(fy)}px, 0)`;
  }

  function paintMainCanvas(now = nowTime()) {
    let needMoreFrames = false;
    if (st.zoomAnim) {
      const p = (now - st.zoomAnim.t0) / st.zoomAnim.dur;
      if (p >= 1) {
        st.viewStartMs = st.zoomAnim.to[0];
        st.viewEndMs = st.zoomAnim.to[1];
        st.zoomAnim = null;
      } else {
        const e = OM_TL_EASE(omTraceClamp(p, 0, 1));
        st.viewStartMs = st.zoomAnim.from[0] + (st.zoomAnim.to[0] - st.zoomAnim.from[0]) * e;
        st.viewEndMs = st.zoomAnim.from[1] + (st.zoomAnim.to[1] - st.zoomAnim.from[1]) * e;
        needMoreFrames = true;
      }
      st.bgDirty = true;
      syncZoomControls();
      drawWaterfallCanvas();
    }

    if (st.bgDirty) {
      buildBgAndBars();
    } else {
      st.G.rangeBox = computeSel2DRangeBox();
    }

    const G = st.G;
    const isDark = st.opts?.theme !== 'light';
    const B = st.tlBrush && st.tlBrush.moved ? st.tlBrush : null;
    let rub = null;
    let liveHit = null;
    if (B) {
      rub = computeLiveRubber(B);
      G.rubber = rub;
      liveHit = hitTest2DRubber(rub);
    } else {
      G.rubber = null;
    }

    const activeHitSet = liveHit ? liveHit.hitIds : (st.sel2D ? st.sel2D.ids : null);

    let drawBox = null;
    let boxAlpha = 1;
    if (!B && G.rangeBox) {
      drawBox = G.rangeBox;
      if (st.snapAnim) {
        const p = (now - st.snapAnim.t0) / st.snapAnim.dur;
        if (p >= 1) {
          st.snapAnim = null;
        } else {
          drawBox = omTraceLerpBox(st.snapAnim.from, G.rangeBox, OM_TL_EASE(omTraceClamp(p, 0, 1)));
          needMoreFrames = true;
        }
      }
    } else if (!B && st.fadeAnim) {
      const p = (now - st.fadeAnim.t0) / st.fadeAnim.dur;
      if (p >= 1) {
        st.fadeAnim = null;
      } else {
        drawBox = st.fadeAnim.box;
        boxAlpha = 1 - OM_TL_EASE(omTraceClamp(p, 0, 1));
        needMoreFrames = true;
      }
    }
    G.drawBox = (!B && G.rangeBox) ? drawBox : null;

    const ctx = omTraceWrapCanvasCtx(fgCanvas.getContext?.('2d'));
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, fgCanvas.width, fgCanvas.height);
      ctx.drawImage(bgCanvas, 0, 0);
      ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);

      if (rub) {
        ctx.save();
        ctx.fillStyle = isDark ? 'rgba(59, 130, 246, 0.13)' : 'rgba(37, 99, 235, 0.10)';
        ctx.beginPath();
        ctx.roundRect(rub.x, rub.y, rub.w, rub.h, 5);
        ctx.fill();
        ctx.restore();
      } else if (drawBox) {
        ctx.save();
        ctx.globalAlpha = boxAlpha;
        ctx.fillStyle = isDark ? 'rgba(59, 130, 246, 0.13)' : 'rgba(37, 99, 235, 0.10)';
        ctx.beginPath();
        ctx.roundRect(drawBox.x, drawBox.y, drawBox.w, drawBox.h, 6);
        ctx.fill();
        ctx.restore();
      }

      for (let i = 0; i < G.pillBars.length; i += 1) {
        const b = G.pillBars[i];
        const ev = b.ev;
        let alpha = 0.92;
        if (!b.matchedFilter) alpha = 0.14;
        else if (activeHitSet) alpha = (activeHitSet.has(ev.id) || st.selectedEventId === ev.id) ? 1 : 0.22;
        else if (st.hoverEventId && st.hoverEventId !== ev.id && st.selectedEventId !== ev.id) alpha = 0.78;

        const radius = Math.min(b.h / 2, b.w / 2, 10);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.roundRect(b.x, b.y, b.w, b.h, radius);
        ctx.fill();

        const isSelEv = st.selectedEventId === ev.id || (st.focusedFilePath && ev.filePath === st.focusedFilePath);
        if (isSelEv) {
          ctx.strokeStyle = isDark ? '#ffffff' : '#0f172a';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.roundRect(b.x - 0.5, b.y - 0.5, b.w + 1, b.h + 1, radius + 0.5);
          ctx.stroke();
        }

        if (b.w >= 28 && b.h >= 11) {
          ctx.beginPath();
          ctx.roundRect(b.x + 2, b.y, Math.max(1, b.w - 4), b.h, radius);
          ctx.clip();
          ctx.fillStyle = isDark ? '#0b0d12' : '#ffffff';
          ctx.textBaseline = 'middle';
          const cy = b.y + b.h / 2 + 0.5;
          const shortLbl = ev.filePath ? ev.filePath.split('/').pop() : ev.label;
          const durTxt = omTraceFormatDurMs(ev.durationMs);
          ctx.font = '500 9.5px ui-monospace, Consolas, monospace';
          const txt = b.w >= 160
            ? `${shortLbl} · ${durTxt}${ev.diffStat ? ` (${ev.diffStat})` : ''}`
            : (b.w >= 68 ? `${shortLbl} ${durTxt}` : durTxt);
          ctx.fillText(txt, b.x + 5, cy);
        }
        ctx.restore();
      }

      if (rub && B) {
        const copy = getCopy();
        ctx.save();
        if (B.snapInfo && B.snapInfo.snapped) {
          const sx = Math.round(B.xbSnap) + 0.5;
          ctx.strokeStyle = isDark ? '#22B8CF' : '#0891B2';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(sx, RULER_H);
          ctx.lineTo(sx, CANVAS_H);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.strokeStyle = isDark ? '#60A5FA' : '#2563EB';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(rub.x, rub.y, rub.w, rub.h, 5);
        ctx.stroke();

        const span = Math.max(1e-3, G.T1 - G.T0);
        const tA = G.T0 + (rub.x / G.W) * span;
        const tB = G.T0 + ((rub.x + rub.w) / G.W) * span;
        const dMs = Math.max(0, tB - tA);
        const hitCnt = liveHit ? liveHit.hitIds.size : 0;
        const trkCnt = liveHit ? liveHit.hitTracks.size : 0;
        const prec = dMs < 1000 ? 3 : 2;
        const snapTxt = (B.snapInfo && B.snapInfo.snapped) ? ` · ${copy.tlSnapAligned}` : '';
        const pillTxt = `${omTraceFormatRelClock(tA, prec)} - ${omTraceFormatRelClock(tB, prec)} · ${omTraceFormatDurMs(dMs)} · ${trkCnt} ${copy.tlTracksUnit} · ${hitCnt} ${copy.tlEventsUnit}${snapTxt}`;
        ctx.font = '500 10px ui-monospace, Consolas, monospace';
        const tw = Math.ceil(ctx.measureText(pillTxt).width) + 14;
        const ph = 18;
        const px = omTraceClamp(rub.x + rub.w / 2 - tw / 2, 4, Math.max(4, G.W - tw - 4));
        const py = rub.y - ph - 4 >= 4 ? rub.y - ph - 4 : Math.min(CANVAS_H - ph - 4, rub.y + rub.h + 4);
        ctx.fillStyle = isDark ? '#191c24' : '#ffffff';
        ctx.beginPath();
        ctx.roundRect(px, py, tw, ph, 5);
        ctx.fill();
        ctx.strokeStyle = (B.snapInfo && B.snapInfo.snapped) ? '#22B8CF' : '#3B82F6';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillTxt, px + tw / 2, py + ph / 2 + 0.5);
        ctx.restore();
      } else if (drawBox) {
        ctx.save();
        ctx.globalAlpha = boxAlpha;
        ctx.strokeStyle = isDark ? '#60A5FA' : '#2563EB';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(drawBox.x, drawBox.y, drawBox.w, drawBox.h, 6);
        ctx.stroke();
        if (G.rangeBox) {
          const hCol = isDark ? '#93C5FD' : '#1D4ED8';
          const vhh = omTraceClamp(Math.round(drawBox.h * 0.36), 8, 16);
          const vhy = Math.round(drawBox.y + drawBox.h / 2 - vhh / 2);
          ctx.fillStyle = hCol;
          ctx.beginPath();
          ctx.roundRect(Math.round(drawBox.x) - 2, vhy, 3.5, vhh, 1.5);
          ctx.roundRect(Math.round(drawBox.x + drawBox.w) - 1.5, vhy, 3.5, vhh, 1.5);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    syncFloatSelBar(G.drawBox);
    return needMoreFrames;
  }

  function detectBoxZone(xx, yy) {
    const r = st.G.rangeBox;
    if (!r) return null;
    const tol = 6;
    if (yy >= r.y - tol && yy <= r.y + r.h + tol) {
      if (Math.abs(xx - r.x) <= tol) return 'L';
      if (Math.abs(xx - (r.x + r.w)) <= tol) return 'R';
    }
    if (xx >= r.x - tol && xx <= r.x + r.w + tol) {
      if (Math.abs(yy - r.y) <= tol) return 'T';
      if (Math.abs(yy - (r.y + r.h)) <= tol) return 'B';
    }
    if (xx > r.x && xx < r.x + r.w && yy > r.y && yy < r.y + r.h) return 'M';
    return null;
  }

  function hitTestPillAt(xx, yy) {
    if (yy < LANES_TOP) return null;
    const bars = st.G.pillBars;
    for (let i = bars.length - 1; i >= 0; i -= 1) {
      const b = bars[i];
      if (!b.matchedFilter) continue;
      if (yy >= b.y - 2 && yy <= b.y + b.h + 2 && xx >= b.x - 3 && xx <= b.x + b.w + 3) {
        return b;
      }
    }
    return null;
  }

  function hitTestFlagAt(xx, yy) {
    if (yy > RULER_H + 2) return null;
    const flags = st.G.flagBoxes;
    for (let i = flags.length - 1; i >= 0; i -= 1) {
      const f = flags[i];
      if (xx >= f.x - 2 && xx <= f.x + f.w + 2 && yy >= f.y - 2 && yy <= f.y + f.h + 2) return f;
    }
    return null;
  }

  function hitTestTurnClipAt(xx, yy) {
    if (yy < RULER_H || yy > LANES_TOP) return null;
    const clips = st.G.turnClipBoxes;
    for (let i = 0; i < clips.length; i += 1) {
      const c = clips[i];
      if (xx >= c.x && xx <= c.x + c.w && yy >= c.y && yy <= c.y + c.h) return c;
    }
    return null;
  }

  function commitSel2DFromIds(idSet, fromRect) {
    const evs = [];
    const tracks = new Set();
    idSet.forEach((id) => {
      const ev = st.fusion?.eventMap?.get(id);
      if (ev) {
        evs.push(ev);
        tracks.add(ev.track);
      }
    });
    if (!evs.length) {
      st.sel2D = null;
      st.snapAnim = null;
      if (fromRect) st.fadeAnim = { box: { ...fromRect }, t0: nowTime(), dur: FADE_MS };
      fgCanvas.setAttribute('data-sel2d-count', '0');
      fgCanvas.setAttribute('data-sel2d-tracks', '');
      return;
    }
    const trArr = Array.from(tracks).sort((a, b) => a - b);
    st.sel2D = {
      ids: new Set(evs.map((e) => e.id)),
      tracks: new Set(trArr),
      t0: Math.min(...evs.map((e) => e.startRelMs)),
      t1: Math.max(...evs.map((e) => e.endRelMs)),
      trackMin: trArr[0],
      trackMax: trArr[trArr.length - 1]
    };
    st.G.rangeBox = computeSel2DRangeBox();
    if (fromRect && st.G.rangeBox && win && typeof win.requestAnimationFrame === 'function') {
      st.snapAnim = { from: { ...fromRect }, t0: nowTime(), dur: SNAP_MS };
    } else {
      st.snapAnim = null;
    }
    st.fadeAnim = null;
    fgCanvas.setAttribute('data-sel2d-count', String(st.sel2D.ids.size));
    fgCanvas.setAttribute('data-sel2d-tracks', trArr.join(','));
  }

  function clearSel2DWithFade() {
    const curBox = st.G.drawBox || st.G.rangeBox;
    st.snapAnim = null;
    if (curBox && win && typeof win.requestAnimationFrame === 'function') {
      st.fadeAnim = { box: { ...curBox }, t0: nowTime(), dur: FADE_MS };
    }
    st.sel2D = null;
    st.range = null;
    fgCanvas.setAttribute('data-sel2d-count', '0');
    fgCanvas.setAttribute('data-sel2d-tracks', '');
    syncFusionViews();
  }

  function canvasLocalCoords(e, canvasEl, logicalW, logicalH) {
    const r = typeof canvasEl.getBoundingClientRect === 'function'
      ? canvasEl.getBoundingClientRect()
      : { left: 0, top: 0, width: logicalW, height: logicalH };
    const rw = Math.max(1, Number(r.width || logicalW));
    const rh = Math.max(1, Number(r.height || logicalH));
    return {
      rect: { left: Number(r.left || 0), top: Number(r.top || 0), width: rw, height: rh },
      x: (Number(e.clientX || 0) - Number(r.left || 0)) * (logicalW / rw),
      y: (Number(e.clientY || 0) - Number(r.top || 0)) * (logicalH / rh)
    };
  }

  function updateTwoLineTooltipContent(tipNode, ev) {
    if (!ev) {
      tipNode.hidden = true;
      return;
    }
    const contentKey = `${ev.id}|${st.lang}|${st.opts?.theme || 'dark'}`;
    if (tipNode.__omTipKey !== contentKey) {
      tipNode.__omTipKey = contentKey;
      const copy = getCopy();
      const isDark = st.opts?.theme !== 'light';
      const col = isDark ? ev.colorDark : ev.colorLight;
      const line1 = doc.createElement('div');
      line1.className = 'om-tl-tip-line1';
      const left = doc.createElement('span');
      left.style.cssText = 'display:inline-flex;align-items:center;gap:5px;min-width:0;overflow:hidden;text-overflow:ellipsis;';
      const dot = doc.createElement('span');
      dot.className = 'om-tl-dot';
      dot.style.backgroundColor = col;
      const nm = doc.createElement('span');
      nm.textContent = `${ev.seqId} ${ev.label}`;
      omTraceAppend(left, dot, nm);
      const durEl = doc.createElement('span');
      durEl.textContent = omTraceFormatDurMs(ev.durationMs);
      omTraceAppend(line1, left, durEl);

      const line2 = doc.createElement('div');
      line2.className = 'om-tl-tip-line2';
      line2.textContent = `${copy.tlTurnPrefix} #${ev.turn} · ${omTraceFormatRelClock(ev.startRelMs, 3)} - ${omTraceFormatRelClock(ev.endRelMs, 3)} · ${omTraceFormatDurMs(ev.durationMs)} · ${omTraceFormatTok(ev.tokens)} tok · ${omTraceFormatUsd(ev.costUsd)}`;

      tipNode.replaceChildren(line1, line2);
    }
    tipNode.hidden = false;
  }

  function showTwoLineTooltip(tipNode, hostWrap, ev, localX, localY) {
    if (!ev) {
      tipNode.hidden = true;
      return;
    }
    const isTlTip = tipNode === tlHoverTip;
    updateTwoLineTooltipContent(tipNode, ev);

    const lc = st.layoutCache;
    let maxW;
    let maxH;
    if (isTlTip) {
      const wrapW = readCachedTlWrapWidth(false);
      maxW = Math.max(220, wrapW);
      maxH = Math.max(120, lc.tlWrapH > 0 ? lc.tlWrapH : CANVAS_H);
    } else {
      const wfMetrics = readCachedWfMetrics(false);
      maxW = Math.max(220, wfMetrics.wfScrollW);
      maxH = Math.max(120, wfMetrics.wfScrollH);
    }
    const twKey = isTlTip ? 'tlTipW' : 'wfTipW';
    const thKey = isTlTip ? 'tlTipH' : 'wfTipH';
    if (!(lc[twKey] > 0)) {
      const measuredTw = Number(tipNode.offsetWidth || 0);
      const measuredTh = Number(tipNode.offsetHeight || 0);
      if (measuredTw > 0) lc[twKey] = Math.min(310, measuredTw);
      if (measuredTh > 0) lc[thKey] = measuredTh;
    }
    const tw = lc[twKey] > 0 ? lc[twKey] : 260;
    const th = lc[thKey] > 0 ? lc[thKey] : 44;
    const tx = omTraceClamp(localX + 12, 6, Math.max(6, maxW - tw - 6));
    const ty = localY - th - 10 >= 4 ? (localY - th - 10) : omTraceClamp(localY + 14, 4, Math.max(4, maxH - th - 4));
    tipNode.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0)`;
  }

  function buildTurnClipHoverPayload(clipHit) {
    const t = clipHit?.turnObj;
    if (!t) return null;
    const copy = getCopy();
    const baseTitle = `${copy.tlTurnPrefix} ${t.turn}`;
    const extra = (t.title && t.title !== baseTitle)
      ? ` · ${t.title}`
      : (t.modelShort ? ` · ${t.modelShort}` : '');
    return {
      id: `turn-clip-${t.turn}-${t.durationMs}-${t.totalTokens}`,
      seqId: `T${t.turn}`,
      label: `${baseTitle}${extra}`,
      turn: t.turn,
      startRelMs: t.startMs,
      endRelMs: t.endMs,
      durationMs: t.durationMs,
      tokens: t.totalTokens,
      costUsd: t.costUsd,
      colorDark: clipHit.accent || '#60A5FA',
      colorLight: clipHit.accent || '#2563EB'
    };
  }

  function processFgHoverMove() {
    const pt = st.fgHoverPending;
    st.fgHoverPending = null;
    if (!pt || st.disposed || st.tlBrush) return;
    const r = readCachedCanvasRect(fgCanvas, 'fgRect', st.G.W, st.G.H, false);
    const x = (pt.clientX - r.left) * (st.G.W / Math.max(1, r.width));
    const y = (pt.clientY - r.top) * (st.G.H / Math.max(1, r.height));
    const flagHit = hitTestFlagAt(x, y);
    const clipHit = !flagHit ? hitTestTurnClipAt(x, y) : null;
    if (flagHit || clipHit) {
      fgCanvas.style.cursor = 'pointer';
      if (flagHit) {
        const ev = st.fusion?.eventMap?.get(flagHit.id);
        showTwoLineTooltip(tlHoverTip, tlCanvasWrap, ev, x, y);
      } else {
        showTwoLineTooltip(tlHoverTip, tlCanvasWrap, buildTurnClipHoverPayload(clipHit), x, y);
      }
      if (st.hoverEventId != null) {
        st.hoverEventId = null;
        kickTlRaf();
      }
      return;
    }
    const z = detectBoxZone(x, y);
    const pill = hitTestPillAt(x, y);
    fgCanvas.style.cursor = (z === 'L' || z === 'R') ? 'ew-resize'
      : ((z === 'T' || z === 'B') ? 'ns-resize'
        : (pill ? 'pointer' : (z === 'M' ? 'grab' : 'crosshair')));

    let dirty = false;
    if (st.hoverZone !== z) { st.hoverZone = z; dirty = true; }
    const nextHov = pill ? pill.ev.id : null;
    if (st.hoverEventId !== nextHov) { st.hoverEventId = nextHov; dirty = true; }
    if (pill) showTwoLineTooltip(tlHoverTip, tlCanvasWrap, pill.ev, x, y);
    else tlHoverTip.hidden = true;
    if (dirty) kickTlRaf();
  }

  function scheduleFgHoverProcess() {
    if (st.disposed || st.tlBrush || st.fgHoverRafId != null) return;
    if (win && typeof win.requestAnimationFrame === 'function') {
      st.fgHoverRafId = win.requestAnimationFrame(() => {
        st.fgHoverRafId = null;
        processFgHoverMove();
      });
    } else {
      processFgHoverMove();
    }
  }

  fgCanvas.addEventListener('pointerenter', () => {
    st.layoutCache.fgRect = null;
  });

  fgCanvas.addEventListener('pointermove', (e) => {
    if (st.tlBrush) return;
    st.fgHoverPending = {
      clientX: Number(e.clientX || 0),
      clientY: Number(e.clientY || 0)
    };
    scheduleFgHoverProcess();
  });

  fgCanvas.addEventListener('pointerleave', () => {
    st.fgHoverPending = null;
    if (st.fgHoverRafId != null) {
      win?.cancelAnimationFrame?.(st.fgHoverRafId);
      st.fgHoverRafId = null;
    }
    if (st.tlBrush) return;
    tlHoverTip.hidden = true;
    if (st.hoverEventId || st.hoverZone) {
      st.hoverEventId = null;
      st.hoverZone = null;
      kickTlRaf();
    }
  });

  fgCanvas.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (st.bgDirty) buildBgAndBars();
    st.fgHoverPending = null;
    if (st.fgHoverRafId != null) {
      win?.cancelAnimationFrame?.(st.fgHoverRafId);
      st.fgHoverRafId = null;
    }
    st.layoutCache.fgRect = null;
    const { rect, x, y } = canvasLocalCoords(e, fgCanvas, st.G.W, st.G.H);
    st.layoutCache.fgRect = rect;
    tlHoverTip.hidden = true;

    const flagHit = hitTestFlagAt(x, y);
    if (flagHit) {
      e.preventDefault?.();
      toggleMilestoneFocus(flagHit.id);
      return;
    }
    const clipHit = hitTestTurnClipAt(x, y);
    if (clipHit) {
      e.preventDefault?.();
      toggleTurnJump(clipHit.turn);
      return;
    }

    e.preventDefault?.();
    try { fgCanvas.setPointerCapture?.(e.pointerId); } catch { }
    const z = detectBoxZone(x, y);
    const r = st.G.rangeBox;
    const clampY = omTraceClamp(y, LANES_TOP, CANVAS_H);
    const B = {
      pid: e.pointerId ?? 1,
      rect,
      mode: 'new',
      x0: x,
      y0: clampY,
      xa: x,
      ya: clampY,
      xb: x,
      yb: clampY,
      xbSnap: x,
      snapInfo: null,
      origBox: r ? { ...r } : null,
      moved: false
    };
    if (z && r) {
      B.mode = z;
      if (z === 'L') { B.xa = r.x + r.w; B.xb = B.xbSnap = r.x; B.ya = r.y; B.yb = r.y + r.h; }
      else if (z === 'R') { B.xa = r.x; B.xb = B.xbSnap = r.x + r.w; B.ya = r.y; B.yb = r.y + r.h; }
      else if (z === 'T') { B.xa = r.x; B.xb = B.xbSnap = r.x + r.w; B.ya = r.y + r.h; B.yb = r.y; }
      else if (z === 'B') { B.xa = r.x; B.xb = B.xbSnap = r.x + r.w; B.ya = r.y; B.yb = r.y + r.h; }
      else if (z === 'M') { B.xa = r.x; B.xb = B.xbSnap = r.x + r.w; B.ya = r.y; B.yb = r.y + r.h; }
    }
    st.tlBrush = B;
    st.snapAnim = null;
    st.hoverEventId = null;
    syncWinDragListeners();
  });

  const onWinPointerMove = (e) => {
    const B = st.tlBrush;
    if (!B || (e.pointerId != null && e.pointerId !== B.pid)) return;
    const xx = (Number(e.clientX || 0) - B.rect.left) * (st.G.W / Math.max(1, B.rect.width));
    const yy = omTraceClamp((Number(e.clientY || 0) - B.rect.top) * (st.G.H / Math.max(1, B.rect.height)), LANES_TOP, CANVAS_H);
    if (!B.moved && Math.hypot(xx - B.x0, yy - B.y0) > 3) {
      B.moved = true;
    }
    if (!B.moved) return;

    if (B.mode === 'new' || B.mode === 'L' || B.mode === 'R') {
      B.xb = xx;
      if (B.mode === 'new') B.yb = yy;
      const sn = resolveSnapX(xx, Boolean(e.altKey));
      B.xbSnap = sn.x;
      B.snapInfo = sn;
    } else if (B.mode === 'T' || B.mode === 'B') {
      B.yb = yy;
    } else if (B.mode === 'M' && B.origBox) {
      const dx = omTraceClamp(xx - B.x0, -B.origBox.x, st.G.W - (B.origBox.x + B.origBox.w));
      const dy = omTraceClamp(yy - B.y0, LANES_TOP - B.origBox.y, CANVAS_H - (B.origBox.y + B.origBox.h));
      B.xa = B.origBox.x + dx;
      B.xb = B.xbSnap = B.origBox.x + B.origBox.w + dx;
      B.ya = B.origBox.y + dy;
      B.yb = B.origBox.y + B.origBox.h + dy;
    }
    fgCanvas.setAttribute('data-snap-active', B.snapInfo && B.snapInfo.snapped ? 'true' : 'false');
    kickTlRaf();
  };

  const onWinPointerUp = (e) => {
    const B = st.tlBrush;
    if (!B || (e.pointerId != null && e.pointerId !== B.pid)) return;
    st.tlBrush = null;
    st.G.rubber = null;
    fgCanvas.setAttribute('data-snap-active', 'false');
    syncWinDragListeners();
    try { fgCanvas.releasePointerCapture?.(B.pid); } catch { }
    if (e.type === 'pointercancel') {
      if (!st.disposed) paintMainCanvas(nowTime());
      return;
    }
    if (B.moved) {
      const fromRect = computeLiveRubber(B);
      const { hitIds } = hitTest2DRubber(fromRect);
      commitSel2DFromIds(hitIds, fromRect);
      if (st.sel2D && st.sel2D.ids.size > 0) {
        st.drawerMode = 'range';
      }
      syncFusionViews();
    } else {
      const pill = hitTestPillAt(B.x0, B.y0);
      if (pill) {
        toggleEventSelection(pill.ev.id, { zoom: false });
      } else if (st.sel2D) {
        clearSel2DWithFade();
      } else if (!st.disposed) {
        paintMainCanvas(nowTime());
      }
    }
  };

  fgCanvas.addEventListener('wheel', (e) => {
    e.preventDefault?.();
    const { x } = canvasLocalCoords(e, fgCanvas, st.G.W, st.G.H);
    const ratio = omTraceClamp(x / Math.max(1, st.G.W), 0, 1);
    const baseStart = st.zoomAnim ? st.targetStartMs : st.viewStartMs;
    const baseEnd = st.zoomAnim ? st.targetEndMs : st.viewEndMs;
    const minSpan = getMinSpanMs();
    const total = getTotalMs();
    const oldSpan = Math.max(minSpan, baseEnd - baseStart);
    const anchorMs = baseStart + ratio * oldSpan;
    const factor = Math.pow(1.0035, omTraceClamp(Number(e.deltaY || 0), -1600, 1600));
    const newSpan = omTraceClamp(oldSpan * factor, minSpan, total);
    const nextStart = omTraceClamp(anchorMs - ratio * newSpan, 0, Math.max(0, total - newSpan));
    st.activeTurnJump = null;
    renderTurnAndMilestoneBars();
    animateZoomTo(nextStart, nextStart + newSpan, 110, false);
  }, { passive: false });

  fgCanvas.addEventListener('dblclick', (e) => {
    const { y } = canvasLocalCoords(e, fgCanvas, st.G.W, st.G.H);
    if (y <= RULER_H) resetFullZoom(true);
  });

  function zoomToSelection() {
    if (!st.sel2D || !st.sel2D.ids.size) return;
    const rawSpan = Math.max(8, st.sel2D.t1 - st.sel2D.t0);
    const pad = Math.max(3, rawSpan * 0.08);
    st.activeTurnJump = null;
    renderTurnAndMilestoneBars();
    animateZoomTo(st.sel2D.t0 - pad, st.sel2D.t1 + pad, ZOOM_MS, true);
  }

  btnZoomSel.addEventListener('click', zoomToSelection);
  btnFloatZoom.addEventListener('click', zoomToSelection);
  btnFloatInspect.addEventListener('click', () => {
    st.drawerMode = 'range';
    st.drawerOpen = true;
    renderDrawer();
  });
  btnFloatClear.addEventListener('click', clearSel2DWithFade);
  btnZoomBack.addEventListener('click', () => {
    if (!st.zoomStack.length) return;
    const prev = st.zoomStack.pop();
    st.activeTurnJump = prev[2] ?? null;
    renderTurnAndMilestoneBars();
    animateZoomTo(prev[0], prev[1], ZOOM_MS, false);
  });
  btnZoomReset.addEventListener('click', () => resetFullZoom(true));
  btnZoomIn.addEventListener('click', () => {
    const span = st.viewEndMs - st.viewStartMs;
    const mid = (st.viewStartMs + st.viewEndMs) / 2;
    const nextSpan = omTraceClamp(span * 0.45, getMinSpanMs(), getTotalMs());
    animateZoomTo(mid - nextSpan / 2, mid + nextSpan / 2, 180, true);
  });
  btnZoomOut.addEventListener('click', () => {
    const span = st.viewEndMs - st.viewStartMs;
    const mid = (st.viewStartMs + st.viewEndMs) / 2;
    const nextSpan = omTraceClamp(span * 2.2, getMinSpanMs(), getTotalMs());
    animateZoomTo(mid - nextSpan / 2, mid + nextSpan / 2, 180, false);
  });
  btnSnapToggle.addEventListener('click', () => {
    st.snapEnabled = !st.snapEnabled;
    omTraceWriteBoolPref(OM_TRACE_SNAP_PREF_KEY, st.snapEnabled);
    syncToolbarStaticCopy();
    drawWaterfallCanvas();
  });
  btnDrawerToggle.addEventListener('click', () => {
    st.drawerOpen = !st.drawerOpen;
    renderDrawer();
  });
  btnDrawerClose.addEventListener('click', () => {
    st.drawerOpen = false;
    renderDrawer();
  });
  btnDrawerBack.addEventListener('click', () => {
    st.drawerMode = 'range';
    st.selectedEventId = null;
    st.selectedId = null;
    syncFusionViews();
  });

  btnExpandAll.addEventListener('click', () => {
    st.collapsedTurns.clear();
    renderWaterfallTreeAndCanvas();
  });
  btnCollapseTurns.addEventListener('click', () => {
    for (const t of st.fusion?.turns || []) st.collapsedTurns.add(t.turn);
    renderWaterfallTreeAndCanvas();
  });
  btnToggleLinks.addEventListener('click', () => {
    st.causalLinksEnabled = !st.causalLinksEnabled;
    syncToolbarStaticCopy();
    drawWaterfallCanvas();
  });
  btnToggleSelFilter.addEventListener('click', () => {
    st.syncFilterOnSel = !st.syncFilterOnSel;
    syncToolbarStaticCopy();
    renderWaterfallTreeAndCanvas();
    renderVisibleRows();
  });

  const onTimelinePrefsChange = () => {
    if (st.disposed) return;
    st.snapEnabled = omTraceReadBoolPref(OM_TRACE_SNAP_PREF_KEY, true);
    st.secondClickDismiss = omTraceReadBoolPref(OM_TRACE_SECOND_CLICK_PREF_KEY, true);
    syncToolbarStaticCopy();
    drawWaterfallCanvas();
  };

  const isEditableKeyTarget = (tgt) => {
    if (!tgt) return false;
    const tag = String(tgt.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tgt.isContentEditable === true) return true;
    if (typeof tgt.getAttribute === 'function') {
      const ce = tgt.getAttribute('contenteditable');
      if (ce === '' || ce === 'true' || ce === 'plaintext-only') return true;
      if (tgt.getAttribute('role') === 'textbox') return true;
    }
    if (typeof tgt.closest === 'function') {
      try {
        if (tgt.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"]')) {
          return true;
        }
      } catch { }
    }
    return false;
  };

  const onWinKeyDown = (e) => {
    if (st.disposed || !st.active || st.view !== 'timeline') return;
    if (e?.isComposing || e?.keyCode === 229) return;
    if (isEditableKeyTarget(e?.target)) return;
    if (e.key === 'Escape') {
      if (st.drawerOpen) {
        st.drawerOpen = false;
        renderDrawer();
      } else if (st.sel2D) {
        clearSel2DWithFade();
      }
    }
  };

  const SWIM_VIEW_W = 920;
  const SWIM_PAD_L = 44;
  const SWIM_PAD_R = 8;
  const readSwimRect = (refresh = false) => {
    if (refresh || !st.cachedSwimRect) {
      const r = typeof swimSvg.getBoundingClientRect === 'function' ? swimSvg.getBoundingClientRect() : null;
      if (r && Number.isFinite(Number(r.width)) && Number(r.width) > 0) {
        st.cachedSwimRect = { left: Number(r.left || 0), width: Number(r.width) };
      } else {
        st.cachedSwimRect = { left: Number(r?.left || 0), width: SWIM_VIEW_W };
      }
    }
    return st.cachedSwimRect;
  };
  const clientXToRatio = (clientX, refreshRect = false) => {
    const rect = readSwimRect(refreshRect);
    const w = rect.width || SWIM_VIEW_W;
    const xv = ((clientX - rect.left) / w) * SWIM_VIEW_W;
    const plotW = SWIM_VIEW_W - SWIM_PAD_L - SWIM_PAD_R;
    return Math.min(1, Math.max(0, (xv - SWIM_PAD_L) / plotW));
  };
  const scheduleBrushRender = () => {
    if (st.disposed || st.brushRafId != null) return;
    if (win && typeof win.requestAnimationFrame === 'function') {
      st.brushRafId = win.requestAnimationFrame(() => {
        st.brushRafId = null;
        if (!st.disposed) renderAll();
      });
    } else {
      renderAll();
    }
  };
  let tlWinDragBound = false;
  let winBlurBound = false;
  const syncWinDragListeners = () => {
    const needTlDrag = !st.disposed && Boolean(st.tlBrush);
    const needBlur = !st.disposed && Boolean(st.tlBrush || st.brush);
    if (needTlDrag && !tlWinDragBound) {
      tlWinDragBound = true;
      win?.addEventListener?.('pointermove', onWinPointerMove);
      win?.addEventListener?.('pointerup', onWinPointerUp);
      win?.addEventListener?.('pointercancel', onWinPointerUp);
    } else if (!needTlDrag && tlWinDragBound) {
      tlWinDragBound = false;
      win?.removeEventListener?.('pointermove', onWinPointerMove);
      win?.removeEventListener?.('pointerup', onWinPointerUp);
      win?.removeEventListener?.('pointercancel', onWinPointerUp);
    }
    if (needBlur && !winBlurBound) {
      winBlurBound = true;
      win?.addEventListener?.('blur', cancelBrush);
    } else if (!needBlur && winBlurBound) {
      winBlurBound = false;
      win?.removeEventListener?.('blur', cancelBrush);
    }
  };
  const cancelBrush = () => {
    const activeTlBrush = st.tlBrush;
    const activeSwimBrush = st.brush;
    st.tlBrush = null;
    st.brush = null;
    syncWinDragListeners();
    if (activeTlBrush) {
      st.G.rubber = null;
      fgCanvas.setAttribute('data-snap-active', 'false');
      try { fgCanvas.releasePointerCapture?.(activeTlBrush.pid); } catch { }
      if (!st.disposed) paintMainCanvas(nowTime());
    }
    if (activeSwimBrush) {
      swimWrap.classList.remove('is-dragging');
      try { swimSvg.releasePointerCapture?.(activeSwimBrush.pointerId); } catch { }
    }
  };
  fgCanvas.addEventListener('lostpointercapture', cancelBrush);
  fgCanvas.addEventListener('pointercancel', cancelBrush);
  swimSvg.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    st.brush = { startX: e.clientX, r0: clientXToRatio(e.clientX, true), dragging: false, pointerId: e.pointerId };
    syncWinDragListeners();
  });
  swimSvg.addEventListener('pointermove', (e) => {
    const b = st.brush;
    if (!b) return;
    if (!b.dragging && Math.abs(e.clientX - b.startX) >= 4) {
      b.dragging = true;
      swimWrap.classList.add('is-dragging');
      try { swimSvg.setPointerCapture?.(b.pointerId); } catch { }
    }
    if (b.dragging) {
      st.range = { r0: b.r0, r1: clientXToRatio(e.clientX, false) };
      scheduleBrushRender();
    }
  });
  const endBrush = (e) => {
    const b = st.brush;
    st.brush = null;
    syncWinDragListeners();
    swimWrap.classList.remove('is-dragging');
    if (!b || !b.dragging) return;
    try { swimSvg.releasePointerCapture?.(b.pointerId); } catch { }
    const r1 = clientXToRatio(e.clientX, false);
    if (Math.abs(r1 - b.r0) < 0.01) st.range = null;
    else st.range = { r0: b.r0, r1 };
    st.suppressClickUntil = Date.now() + 250;
    renderAll();
  };
  swimSvg.addEventListener('pointerup', endBrush);
  swimSvg.addEventListener('pointercancel', cancelBrush);
  swimSvg.addEventListener('lostpointercapture', cancelBrush);

  win?.addEventListener?.('keydown', onWinKeyDown);
  win?.addEventListener?.('ag-timeline-prefs-change', onTimelinePrefsChange);

  const scheduleResizeSync = () => {
    if (st.disposed || st.resizeRafId != null || doc.visibilityState === 'hidden') return;
    const run = () => {
      st.resizeRafId = null;
      if (st.disposed) return;
      st.cachedSwimRect = null;
      invalidateLayoutCache();
      if (st.pendingRenderOnVisible && st.active && !isTraceContainerHidden()) {
        st.pendingRenderOnVisible = false;
        renderAll();
        return;
      }
      st.bgDirty = true;
      syncViewSlider();
      if (st.view === 'timeline') {
        paintMainCanvas(nowTime());
        drawWaterfallCanvas();
      }
    };
    if (win && typeof win.requestAnimationFrame === 'function') {
      st.resizeRafId = win.requestAnimationFrame(run);
    } else {
      run();
    }
  };
  const ResizeObsCtor = win?.ResizeObserver || (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);
  if (ResizeObsCtor) {
    try {
      st.resizeObserver = new ResizeObsCtor(() => {
        scheduleResizeSync();
      });
      st.resizeObserver.observe(root);
      st.resizeObserver.observe(tlCanvasWrap);
    } catch {
      st.resizeObserver = null;
    }
  }

  const onVisibilityChange = () => {
    if (st.disposed) return;
    const hidden = doc.visibilityState === 'hidden';
    if (hidden) {
      root.setAttribute('data-om-motion-paused', 'true');
      if (st.rafId != null) { win?.cancelAnimationFrame?.(st.rafId); st.rafId = null; }
      if (st.brushRafId != null) { win?.cancelAnimationFrame?.(st.brushRafId); st.brushRafId = null; }
      if (st.resizeRafId != null) { win?.cancelAnimationFrame?.(st.resizeRafId); st.resizeRafId = null; }
      if (st.tlRafId != null) { win?.cancelAnimationFrame?.(st.tlRafId); st.tlRafId = null; }
      if (st.wfRafId != null) { win?.cancelAnimationFrame?.(st.wfRafId); st.wfRafId = null; }
      if (st.fgHoverRafId != null) { win?.cancelAnimationFrame?.(st.fgHoverRafId); st.fgHoverRafId = null; }
      if (st.wfHoverRafId != null) { win?.cancelAnimationFrame?.(st.wfHoverRafId); st.wfHoverRafId = null; }
      st.fgHoverPending = null;
      st.wfHoverPending = null;
    } else {
      root.removeAttribute('data-om-motion-paused');
      if (st.pendingRenderOnVisible && st.active && !isTraceContainerHidden()) {
        st.pendingRenderOnVisible = false;
        renderAll();
      }
    }
  };
  try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }

  const ROW_EST_PX = 31;
  const VIRTUAL_THRESHOLD = 100;

  function scheduleVirtualRender() {
    if (st.disposed || !st.active) return;
    if (st.rafId != null) return;
    if (win && typeof win.requestAnimationFrame === 'function') {
      st.rafId = win.requestAnimationFrame(() => {
        st.rafId = null;
        renderVisibleRows();
      });
    } else {
      renderVisibleRows();
    }
  }

  const onScroll = () => {
    if (st.filteredNodes.length > VIRTUAL_THRESHOLD) {
      scheduleVirtualRender();
    }
  };
  scrollBox.addEventListener('scroll', onScroll, { passive: true });

  function renderLaneHeaders() {
    if (st.lastLaneHdrLang === st.lang) return;
    st.lastLaneHdrLang = st.lang;
    const copy = getCopy();
    const defs = [
      { h: RULER_H, top: copy.tlRulerHeader, sub: copy.tlRulerSub },
      { h: NLE_H, top: copy.tlClipHeader, sub: copy.tlClipSub },
      { h: LANE_LAYOUT[0].h, top: copy.tlTrackThinking, sub: copy.tlTrackThinkingSub },
      { h: LANE_LAYOUT[1].h, top: copy.tlTrackWait, sub: copy.tlTrackWaitSub },
      { h: LANE_LAYOUT[2].h, top: copy.tlTrackFile, sub: copy.tlTrackFileSub },
      { h: LANE_LAYOUT[3].h, top: copy.tlTrackShell, sub: copy.tlTrackShellSub },
      { h: LANE_LAYOUT[4].h, top: copy.tlTrackSubagent, sub: copy.tlTrackSubagentSub }
    ];
    const frag = doc.createDocumentFragment();
    for (const d of defs) {
      const item = doc.createElement('div');
      item.className = 'om-tl-lh-item';
      item.style.height = `${d.h}px`;
      const tEl = doc.createElement('div');
      tEl.className = 'om-tl-lh-top';
      tEl.textContent = d.top;
      const sEl = doc.createElement('div');
      sEl.className = 'om-tl-lh-sub';
      sEl.textContent = d.sub;
      omTraceAppend(item, tEl, sEl);
      frag.appendChild(item);
    }
    laneHeadersEl.replaceChildren(frag);
  }

  const onTurnPillsClick = (ev) => {
    if (st.disposed || !ev || ev.__omTurnPillHandled) return;
    const btn = findAncestorUntil(ev.target, turnPillsWrap, (el) => el.getAttribute?.('data-om-tl-turn-pill') != null);
    if (!btn) return;
    ev.__omTurnPillHandled = true;
    const raw = btn.getAttribute('data-om-tl-turn-pill');
    toggleTurnJump(raw === 'all' ? 'all' : Number(raw));
  };
  const onMilestonesClick = (ev) => {
    if (st.disposed || !ev || ev.__omMsPillHandled) return;
    const btn = findAncestorUntil(ev.target, milestonesRow, (el) => el.getAttribute?.('data-om-tl-milestone-pill') != null);
    if (!btn) return;
    ev.__omMsPillHandled = true;
    toggleMilestoneFocus(btn.getAttribute('data-om-tl-milestone-pill'));
  };
  const onFilterPillsClick = (ev) => {
    if (st.disposed || !ev || ev.__omFilterPillHandled) return;
    const anomBtn = findAncestorUntil(ev.target, filterPillsWrap, (el) => el.getAttribute?.('data-om-tl-anom-btn') === 'true');
    if (anomBtn) {
      ev.__omFilterPillHandled = true;
      st.onlyAnomalies = !st.onlyAnomalies;
      syncFusionViews();
      return;
    }
    const catBtn = findAncestorUntil(ev.target, filterPillsWrap, (el) => el.getAttribute?.('data-om-tl-cat') != null);
    if (!catBtn) return;
    ev.__omFilterPillHandled = true;
    const key = catBtn.getAttribute('data-om-tl-cat');
    if (st.secondClickDismiss && st.catFilter === key && key !== 'all') {
      st.catFilter = 'all';
    } else {
      st.catFilter = key;
    }
    syncFusionViews();
  };
  const onAnalyticsClick = (ev) => {
    if (st.disposed || !ev || ev.__omAnalyticsHandled) return;
    const fileBtn = findAncestorUntil(ev.target, analyticsBand, (el) => el.getAttribute?.('data-om-tl-focus-file') != null);
    if (fileBtn) {
      ev.__omAnalyticsHandled = true;
      const fp = fileBtn.getAttribute('data-om-tl-focus-file');
      st.focusedFilePath = (st.focusedFilePath === fp) ? null : fp;
      syncFusionViews();
      return;
    }
    const evBtn = findAncestorUntil(ev.target, analyticsBand, (el) => el.getAttribute?.('data-om-tl-card-ev') != null);
    if (!evBtn) return;
    ev.__omAnalyticsHandled = true;
    toggleEventSelection(evBtn.getAttribute('data-om-tl-card-ev'), { zoom: false });
  };
  turnPillsWrap.addEventListener('click', onTurnPillsClick);
  milestonesRow.addEventListener('click', onMilestonesClick);
  filterPillsWrap.addEventListener('click', onFilterPillsClick);
  analyticsBand.addEventListener('click', onAnalyticsClick);

  function renderTurnAndMilestoneBars() {
    const copy = getCopy();
    const turns = st.fusion?.turns || [];
    const totalMs = getTotalMs();
    const tFrag = doc.createDocumentFragment();

    const allBtn = doc.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `om-trace-pill is-bordered${st.activeTurnJump == null ? ' is-active' : ''}`;
    allBtn.setAttribute('data-om-tl-turn-pill', 'all');
    allBtn.textContent = `${copy.tlPanoramic} (${omTraceFormatDurMs(totalMs)})`;
    if (!supportsBubbling) allBtn.addEventListener('click', onTurnPillsClick);
    tFrag.appendChild(allBtn);

    for (const t of turns) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      const isAct = st.activeTurnJump === t.turn;
      btn.className = `om-trace-pill is-bordered${isAct ? ' is-active' : ''}`;
      btn.setAttribute('data-om-tl-turn-pill', String(t.turn));
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
      btn.textContent = `${copy.tlTurnPrefix} ${t.turn} (${omTraceFormatDurMs(t.durationMs)})`;
      if (!supportsBubbling) btn.addEventListener('click', onTurnPillsClick);
      tFrag.appendChild(btn);
    }
    turnPillsWrap.replaceChildren(tFrag);

    const milestones = st.fusion?.milestones || [];
    if (!milestones.length) {
      milestonesRow.hidden = true;
    } else {
      milestonesRow.hidden = false;
      const mFrag = doc.createDocumentFragment();
      const titleSpan = doc.createElement('span');
      titleSpan.className = 'om-tl-ms-title';
      titleSpan.textContent = `${copy.tlMilestonesTitle}:`;
      mFrag.appendChild(titleSpan);
      for (const m of milestones) {
        const mb = doc.createElement('button');
        mb.type = 'button';
        const isAct = st.activeMilestoneId === m.id;
        mb.className = `om-trace-pill is-bordered${isAct ? ' is-active' : ''}`;
        mb.setAttribute('data-om-tl-milestone-pill', m.id);
        mb.setAttribute('aria-pressed', isAct ? 'true' : 'false');
        const dot = doc.createElement('span');
        dot.className = 'om-tl-dot';
        dot.style.backgroundColor = st.opts?.theme === 'light' ? m.colorLight : m.colorDark;
        const lbl = doc.createElement('span');
        lbl.textContent = `${m.label} · T${m.turn}`;
        omTraceAppend(mb, dot, lbl);
        if (!supportsBubbling) mb.addEventListener('click', onMilestonesClick);
        mFrag.appendChild(mb);
      }
      milestonesRow.replaceChildren(mFrag);
    }
  }

  function renderFilterBar() {
    const copy = getCopy();
    const events = st.fusion?.events || [];
    const anomCount = events.filter((e) => e.isAnomaly).length;
    const defs = [
      { key: 'all', label: `${copy.tlFilterAll} (${events.length})` },
      { key: 'thinking', label: copy.tlFilterThinking },
      { key: 'wait', label: copy.tlFilterWait },
      { key: 'file', label: copy.tlFilterFile },
      { key: 'shell', label: copy.tlFilterShell },
      { key: 'subagent', label: copy.tlFilterSubagent },
      { key: 'compaction', label: copy.tlFilterCompact }
    ];
    const frag = doc.createDocumentFragment();
    for (const d of defs) {
      const b = doc.createElement('button');
      b.type = 'button';
      const isOn = st.catFilter === d.key;
      b.className = `om-trace-pill is-bordered${isOn ? ' is-active' : ''}`;
      b.setAttribute('data-om-tl-cat', d.key);
      b.setAttribute('aria-pressed', isOn ? 'true' : 'false');
      b.textContent = d.label;
      if (!supportsBubbling) b.addEventListener('click', onFilterPillsClick);
      frag.appendChild(b);
    }
    const anomBtn = doc.createElement('button');
    anomBtn.type = 'button';
    anomBtn.className = `om-trace-pill is-bordered is-anom${st.onlyAnomalies ? ' is-active' : ''}`;
    anomBtn.setAttribute('data-om-tl-anom-btn', 'true');
    anomBtn.setAttribute('aria-pressed', st.onlyAnomalies ? 'true' : 'false');
    anomBtn.appendChild(omTraceCreateSvgIcon(doc, 'alert', 11));
    const aTxt = doc.createElement('span');
    aTxt.textContent = `${copy.tlOnlyAnom} (${anomCount})`;
    anomBtn.appendChild(aTxt);
    if (!supportsBubbling) anomBtn.addEventListener('click', onFilterPillsClick);
    frag.appendChild(anomBtn);
    filterPillsWrap.replaceChildren(frag);

    if (st.focusedFilePath) {
      btnClearFileFocus.hidden = false;
      btnClearFileFocus.textContent = `${copy.tlFileFocusPrefix}: ${st.focusedFilePath.split('/').pop()} ×`;
    } else {
      btnClearFileFocus.hidden = true;
    }
  }

  function renderAnalyticsCards() {
    const copy = getCopy();
    const evs = getActiveScopeEvents();
    const isDark = st.opts?.theme !== 'light';
    const frag = doc.createDocumentFragment();

    const makeCard = (title, subText) => {
      const c = doc.createElement('div');
      c.className = 'om-tl-acard';
      const hd = doc.createElement('div');
      hd.className = 'om-tl-acard-hd';
      const t = doc.createElement('span');
      t.textContent = title;
      const s = doc.createElement('span');
      s.textContent = subText;
      omTraceAppend(hd, t, s);
      c.appendChild(hd);
      return c;
    };

    const topSlow = evs.slice().sort((a, b) => b.durationMs - a.durationMs).slice(0, 4);
    const c1 = makeCard(copy.tlCardSlowTitle, `${evs.length} ${copy.tlStepUnit}`);
    const list1 = doc.createElement('div');
    list1.className = 'om-tl-alist';
    if (!topSlow.length) {
      const em = doc.createElement('div');
      em.className = 'om-tl-diag-note';
      em.textContent = copy.tlNoMatch;
      list1.appendChild(em);
    } else {
      for (const ev of topSlow) {
        const row = doc.createElement('button');
        row.type = 'button';
        row.className = `om-tl-arow${st.selectedEventId === ev.id ? ' is-active' : ''}`;
        row.setAttribute('data-om-tl-card-ev', ev.id);
        const main = doc.createElement('span');
        main.className = 'om-tl-arow-main';
        const dot = doc.createElement('span');
        dot.className = 'om-tl-dot';
        dot.style.backgroundColor = isDark ? ev.colorDark : ev.colorLight;
        const txt = doc.createElement('span');
        txt.className = 'om-tl-arow-txt';
        txt.textContent = `${ev.seqId} ${ev.label}`;
        omTraceAppend(main, dot, txt);
        const val = doc.createElement('span');
        val.textContent = omTraceFormatDurMs(ev.durationMs);
        omTraceAppend(row, main, val);
        if (!supportsBubbling) row.addEventListener('click', onAnalyticsClick);
        list1.appendChild(row);
      }
    }
    c1.appendChild(list1);
    frag.appendChild(c1);

    const sortedCost = evs.slice().sort((a, b) => b.costUsd - a.costUsd || b.tokens - a.tokens);
    const peakEv = sortedCost[0] || null;
    const totalCost = evs.reduce((s, e) => s + e.costUsd, 0);
    const sumCache = evs.reduce((s, e) => s + e.cacheReadTokens, 0);
    const sumIn = evs.reduce((s, e) => s + e.inputTokens, 0);
    const hitPct = (sumCache + sumIn) > 0 ? Math.round((sumCache / (sumCache + sumIn)) * 100) : 0;
    const c2 = makeCard(copy.tlCardCostTitle, `${copy.tlTotalCost} ${omTraceFormatUsd(totalCost)}`);
    const kpi2 = doc.createElement('div');
    kpi2.className = 'om-tl-acard-kpis';
    const k2a = doc.createElement('span');
    k2a.textContent = `${copy.tlPeakStep} ${peakEv ? `${omTraceFormatUsd(peakEv.costUsd)} · ${peakEv.seqId}` : '$0.0000'}`;
    const k2b = doc.createElement('span');
    k2b.textContent = `${copy.tlCacheHit} ${hitPct}%`;
    omTraceAppend(kpi2, k2a, k2b);
    c2.appendChild(kpi2);
    const list2 = doc.createElement('div');
    list2.className = 'om-tl-alist';
    for (const ev of sortedCost.slice(0, 3)) {
      const row = doc.createElement('button');
      row.type = 'button';
      row.className = `om-tl-arow${st.selectedEventId === ev.id ? ' is-active' : ''}`;
      row.setAttribute('data-om-tl-card-ev', ev.id);
      const main = doc.createElement('span');
      main.className = 'om-tl-arow-main';
      const txt = doc.createElement('span');
      txt.className = 'om-tl-arow-txt';
      txt.textContent = `${ev.seqId} ${ev.label}`;
      main.appendChild(txt);
      const val = doc.createElement('span');
      val.textContent = `${omTraceFormatUsd(ev.costUsd)} (${omTraceFormatTok(ev.tokens)})`;
      omTraceAppend(row, main, val);
      if (!supportsBubbling) row.addEventListener('click', onAnalyticsClick);
      list2.appendChild(row);
    }
    c2.appendChild(list2);
    frag.appendChild(c2);

    const fileMap = new Map();
    let ioCount = 0;
    let netAdd = 0;
    let netDel = 0;
    for (const ev of evs) {
      if (!ev.filePath) continue;
      ioCount += 1;
      netAdd += ev.addLines || 0;
      netDel += ev.delLines || 0;
      let rec = fileMap.get(ev.filePath);
      if (!rec) {
        rec = { path: ev.filePath, base: ev.filePath.split('/').pop(), count: 0, durMs: 0, add: 0, del: 0 };
        fileMap.set(ev.filePath, rec);
      }
      rec.count += 1;
      rec.durMs += ev.durationMs;
      rec.add += ev.addLines || 0;
      rec.del += ev.delLines || 0;
    }
    const fileList = Array.from(fileMap.values()).sort((a, b) => (b.add + b.del) - (a.add + a.del) || b.count - a.count).slice(0, 3);
    const c3 = makeCard(copy.tlCardFileTitle, `${ioCount} ${copy.tlFileOpsSuffix} · ${fileMap.size} ${copy.tlFilesSuffix}`);
    const kpi3 = doc.createElement('div');
    kpi3.className = 'om-tl-acard-kpis';
    const k3a = doc.createElement('span');
    k3a.textContent = `+${netAdd} / -${netDel}`;
    kpi3.appendChild(k3a);
    c3.appendChild(kpi3);
    const list3 = doc.createElement('div');
    list3.className = 'om-tl-alist';
    if (!fileList.length) {
      const em = doc.createElement('div');
      em.className = 'om-tl-diag-note';
      em.textContent = copy.tlNoFileIo;
      list3.appendChild(em);
    } else {
      for (const f of fileList) {
        const row = doc.createElement('button');
        row.type = 'button';
        row.className = `om-tl-arow${st.focusedFilePath === f.path ? ' is-active' : ''}`;
        row.setAttribute('data-om-tl-focus-file', f.path);
        const main = doc.createElement('span');
        main.className = 'om-tl-arow-main';
        const txt = doc.createElement('span');
        txt.className = 'om-tl-arow-txt';
        txt.textContent = f.base;
        main.appendChild(txt);
        const val = doc.createElement('span');
        val.textContent = `${f.count}x · ${omTraceFormatDurMs(f.durMs)}`;
        omTraceAppend(row, main, val);
        if (!supportsBubbling) row.addEventListener('click', onAnalyticsClick);
        list3.appendChild(row);
      }
    }
    c3.appendChild(list3);
    frag.appendChild(c3);

    const catMs = { thinking: 0, wait: 0, file: 0, shell: 0, subagent: 0, compaction: 0 };
    for (const ev of evs) {
      if (Object.prototype.hasOwnProperty.call(catMs, ev.filterGroup)) {
        catMs[ev.filterGroup] += ev.durationMs;
      } else {
        catMs.thinking += ev.durationMs;
      }
    }
    const sumCat = Math.max(1, Object.values(catMs).reduce((a, b) => a + b, 0));
    const segs = [
      { k: copy.tlFilterThinking, ms: catMs.thinking, c: '#D56C9E' },
      { k: copy.tlFilterWait, ms: catMs.wait, c: '#E59543' },
      { k: copy.tlFilterFile, ms: catMs.file, c: '#49B49B' },
      { k: copy.tlFilterShell, ms: catMs.shell, c: '#D99126' },
      { k: copy.tlFilterSubagent, ms: catMs.subagent, c: '#8A9947' },
      { k: copy.tlFilterCompact, ms: catMs.compaction, c: '#9B82E0' }
    ];
    const anomInScope = evs.filter((e) => e.isAnomaly);
    const c4 = makeCard(copy.tlCardAttrTitle, `${anomInScope.length} ${copy.tlAnomSuffix}`);
    const sBar = doc.createElement('div');
    sBar.className = 'om-tl-stack-bar';
    for (const sg of segs) {
      if (sg.ms <= 0) continue;
      const seg = doc.createElement('span');
      seg.className = 'om-tl-stack-seg';
      seg.style.width = `${((sg.ms / sumCat) * 100).toFixed(1)}%`;
      seg.style.backgroundColor = sg.c;
      sBar.appendChild(seg);
    }
    const legend = doc.createElement('div');
    legend.className = 'om-tl-attr-legend';
    for (const sg of segs) {
      const it = doc.createElement('div');
      it.className = 'om-tl-attr-item';
      const l = doc.createElement('span');
      l.style.cssText = 'display:inline-flex;align-items:center;gap:3px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      const d = doc.createElement('span');
      d.className = 'om-tl-dot';
      d.style.backgroundColor = sg.c;
      const tx = doc.createElement('span');
      tx.textContent = sg.k;
      omTraceAppend(l, d, tx);
      const pct = doc.createElement('span');
      pct.textContent = `${Math.round((sg.ms / sumCat) * 100)}%`;
      omTraceAppend(it, l, pct);
      legend.appendChild(it);
    }
    const diag = doc.createElement('div');
    diag.className = 'om-tl-diag-note';
    diag.textContent = anomInScope.length ? copy.tlDiagDetected : copy.tlDiagClean;
    omTraceAppend(c4, sBar, legend, diag);
    frag.appendChild(c4);

    analyticsBand.replaceChildren(frag);
  }

  function buildWaterfallRows() {
    const copy = getCopy();
    const turns = st.fusion?.turns || [];
    const events = st.fusion?.events || [];
    const hasSel = Boolean(st.sel2D && st.sel2D.ids.size > 0);
    const rows = [];

    for (const t of turns) {
      const turnEvs = events.filter((e) => {
        if (e.turn !== t.turn) return false;
        if (!eventMatchesFusionFilter(e)) return false;
        if (hasSel && st.syncFilterOnSel && !st.sel2D.ids.has(e.id)) return false;
        return true;
      });
      if ((st.catFilter !== 'all' || st.onlyAnomalies || st.focusedFilePath || st.query.trim() || (hasSel && st.syncFilterOnSel)) && !turnEvs.length) {
        continue;
      }
      const isClosed = st.collapsedTurns.has(t.turn);
      rows.push({
        kind: 'turn',
        turn: t.turn,
        startMs: t.startMs,
        endMs: t.endMs,
        durationMs: t.durationMs,
        costUsd: t.costUsd,
        title: `${copy.tlTurnPrefix} ${t.turn} · ${t.title}`,
        closed: isClosed
      });
      if (!isClosed) {
        for (const ev of turnEvs) {
          const depth = (ev.track === 2 || ev.track === 3 || ev.track === 4 || ev.isParallel) ? 2 : 1;
          rows.push({
            kind: 'event',
            ev,
            depth
          });
        }
      }
    }
    return rows;
  }

  function drawWaterfallCanvas() {
    if (st.wfRafId != null) {
      win?.cancelAnimationFrame?.(st.wfRafId);
      st.wfRafId = null;
    }
    const rows = st.wfRows;
    const isDark = st.opts?.theme !== 'light';
    const lc = readCachedWfMetrics(false);
    const W = Math.max(140, lc.wfGanttW || 320);
    const totalH = Math.max(WF_ROW_H, rows.length * WF_ROW_H);
    const dpr = Math.min(Number(win?.devicePixelRatio || 1), 2);
    const rawPhysicalH = Math.round(totalH * dpr);
    const viewportH = Math.max(WF_ROW_H * 4, lc.wfScrollH || 360);
    const scrollTop = Math.max(0, Number(wfScroll.scrollTop || 0));
    const virtualized = rawPhysicalH > WF_MAX_CANVAS_PX || totalH > Math.max(viewportH * 3, 2400);

    let startRow = 0;
    let endRow = rows.length;
    let winTopPx = 0;
    let winLogicalH = totalH;

    if (virtualized && rows.length > 0) {
      const maxWindowLogicalH = Math.max(WF_ROW_H, Math.floor(WF_MAX_CANVAS_PX / Math.max(1, dpr)));
      const targetWinH = Math.min(
        totalH,
        maxWindowLogicalH,
        Math.max(viewportH + WF_VIRTUAL_OVERSCAN_ROWS * 2 * WF_ROW_H, WF_ROW_H * 40)
      );
      const maxWindowRows = Math.max(1, Math.floor(targetWinH / WF_ROW_H));
      startRow = Math.max(0, Math.floor(scrollTop / WF_ROW_H) - WF_VIRTUAL_OVERSCAN_ROWS);
      endRow = Math.min(rows.length, startRow + maxWindowRows);
      if (endRow === rows.length) {
        startRow = Math.max(0, endRow - maxWindowRows);
      }
      winTopPx = startRow * WF_ROW_H;
      winLogicalH = Math.max(WF_ROW_H, (endRow - startRow) * WF_ROW_H);
    }

    wfGanttCol.style.height = `${totalH}px`;
    wfCanvas.style.height = `${winLogicalH}px`;
    wfCanvas.style.transform = winTopPx > 0 ? `translate3d(0, ${winTopPx}px, 0)` : 'translate3d(0, 0, 0)';

    const PW = Math.min(WF_MAX_CANVAS_PX, Math.max(1, Math.round(W * dpr)));
    const PH = Math.min(WF_MAX_CANVAS_PX, Math.max(1, Math.round(winLogicalH * dpr)));
    const effectiveDprX = PW / Math.max(1, W);
    const effectiveDprY = PH / Math.max(1, winLogicalH);
    if (wfCanvas.width !== PW || wfCanvas.height !== PH) {
      wfCanvas.width = PW;
      wfCanvas.height = PH;
    }
    st.wfViewport = {
      virtualized,
      totalH,
      winTopPx,
      winLogicalH,
      startRow,
      endRow,
      width: W
    };
    st.layoutCache.wfCanvasRect = null;

    const T0 = st.viewStartMs;
    const T1 = st.viewEndMs;
    const span = Math.max(1e-3, T1 - T0);
    const X = (ms) => ((ms - T0) / span) * W;

    const rowIdxByEvId = new Map();
    const geomByEvId = new Map();
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      if (r.kind !== 'event') continue;
      rowIdxByEvId.set(r.ev.id, i);
      const x1 = X(r.ev.startRelMs);
      const x2 = X(r.ev.endRelMs);
      const bx = omTraceClamp(x1, 0, Math.max(0, W - 4));
      const bw = Math.max(4, Math.min(W - bx, Math.max(4, x2 - x1)));
      geomByEvId.set(r.ev.id, {
        idx: i,
        rawX1: x1,
        rawX2: x2,
        bx,
        bw,
        midY: i * WF_ROW_H + WF_ROW_H / 2
      });
    }

    const links = [];
    if (st.causalLinksEnabled) {
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i];
        if (r.kind !== 'event') continue;
        const srcId = r.ev.prevId || r.ev.parentId;
        if (!srcId || !geomByEvId.has(srcId)) continue;
        const srcG = geomByEvId.get(srcId);
        const dstG = geomByEvId.get(r.ev.id);
        if (!srcG || !dstG || srcG.idx === dstG.idx) continue;
        const startX = omTraceClamp(srcG.bx + srcG.bw, 1, W - 1);
        const endX = omTraceClamp(dstG.bx, 1, W - 1);
        links.push({
          fromId: srcId,
          toId: r.ev.id,
          x1: startX,
          y1: srcG.midY,
          x2: endX,
          y2: dstG.midY,
          isParallel: Boolean(r.ev.isParallel)
        });
      }
    }
    st.wfLinks = links;
    wfCanvas.setAttribute('data-wf-rows', String(rows.length));
    wfCanvas.setAttribute('data-wf-links', String(links.length));
    wfCanvas.setAttribute('data-wf-virtualized', virtualized ? 'true' : 'false');
    wfCanvas.setAttribute('data-wf-win-start', String(startRow));
    wfCanvas.setAttribute('data-wf-win-end', String(endRow));

    const ctx = omTraceWrapCanvasCtx(wfCanvas.getContext?.('2d'));
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, PW, PH);
    ctx.setTransform(effectiveDprX, 0, 0, effectiveDprY, 0, -winTopPx * effectiveDprY);

    const winBotPx = winTopPx + winLogicalH;
    const ticks = omTraceComputeTicks(T0, T1, W);
    for (const tk of ticks.majors) {
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(tk.x) + 0.5, winTopPx);
      ctx.lineTo(Math.round(tk.x) + 0.5, winBotPx);
      ctx.stroke();
    }

    const hasSel = Boolean(st.sel2D && st.sel2D.ids.size > 0);
    for (let i = startRow; i < endRow; i += 1) {
      const r = rows[i];
      const y = i * WF_ROW_H;
      if (st.wfHoverRowIdx === i) {
        ctx.fillStyle = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.045)';
        ctx.fillRect(0, y, W, WF_ROW_H);
      }
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.06)';
      ctx.beginPath();
      ctx.moveTo(0, y + WF_ROW_H - 0.5);
      ctx.lineTo(W, y + WF_ROW_H - 0.5);
      ctx.stroke();

      if (r.kind === 'turn') {
        ctx.fillStyle = isDark ? 'rgba(255,255,255,0.025)' : 'rgba(15,23,42,0.025)';
        ctx.fillRect(0, y, W, WF_ROW_H);
        if (r.endMs >= T0 && r.startMs <= T1) {
          const x1 = Math.max(0, X(r.startMs));
          const x2 = Math.min(W, X(r.endMs));
          const bw = Math.max(4, x2 - x1);
          ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.32)' : 'rgba(100, 116, 139, 0.28)';
          ctx.fillRect(x1, y + 10, bw, 6);
          ctx.fillRect(x1, y + 6, 2, 14);
          ctx.fillRect(x1 + bw - 2, y + 6, 2, 14);
        }
      }
    }

    if (st.causalLinksEnabled && links.length > 0) {
      ctx.save();
      ctx.strokeStyle = isDark ? 'rgba(217, 145, 38, 0.72)' : 'rgba(180, 108, 16, 0.72)';
      ctx.fillStyle = isDark ? '#D99126' : '#B46C10';
      ctx.lineWidth = 1.25;
      const linkMinY = winTopPx - WF_ROW_H;
      const linkMaxY = winBotPx + WF_ROW_H;
      for (const lk of links) {
        if (Math.max(lk.y1, lk.y2) < linkMinY || Math.min(lk.y1, lk.y2) > linkMaxY) continue;
        const dx = lk.x2 - lk.x1;
        const cOff = Math.min(28, Math.max(8, Math.abs(dx) * 0.45));
        ctx.beginPath();
        ctx.moveTo(lk.x1, lk.y1);
        ctx.bezierCurveTo(lk.x1 + cOff, lk.y1, lk.x2 - cOff, lk.y2, lk.x2, lk.y2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(lk.x2, lk.y2, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (let i = startRow; i < endRow; i += 1) {
      const r = rows[i];
      if (r.kind !== 'event') continue;
      const ev = r.ev;
      if (ev.endRelMs < T0 || ev.startRelMs > T1) continue;
      const g = geomByEvId.get(ev.id);
      if (!g) continue;
      const y = i * WF_ROW_H;
      const by = y + 6;
      const bh = WF_ROW_H - 12;
      const col = isDark ? ev.colorDark : ev.colorLight;
      const isSel = st.selectedEventId === ev.id;
      const isHit = hasSel && st.sel2D.ids.has(ev.id);
      const isDim = hasSel && !st.syncFilterOnSel && !isHit;

      ctx.save();
      ctx.globalAlpha = isDim ? 0.3 : 0.94;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(g.bx, by, g.bw, bh, 4);
      ctx.fill();
      if (isSel) {
        ctx.strokeStyle = isDark ? '#ffffff' : '#0f172a';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(g.bx - 0.5, by - 0.5, g.bw + 1, bh + 1, 4.5);
        ctx.stroke();
      }

      const shortName = ev.filePath ? ev.filePath.split('/').pop() : '';
      const tagTxt = shortName ? `${omTraceFormatDurMs(ev.durationMs)} · ${shortName}` : omTraceFormatDurMs(ev.durationMs);
      ctx.font = '500 9.5px ui-monospace, Consolas, monospace';
      ctx.textBaseline = 'middle';
      if (g.bx + g.bw + 5 + 36 < W) {
        ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
        ctx.fillText(tagTxt, g.bx + g.bw + 5, y + WF_ROW_H / 2 + 0.5);
      } else if (g.bw > 48) {
        ctx.fillStyle = isDark ? '#0b0d12' : '#ffffff';
        ctx.fillText(omTraceFormatDurMs(ev.durationMs), g.bx + 4, y + WF_ROW_H / 2 + 0.5);
      }
      ctx.restore();
    }
  }

  function handleWfTreeClickTarget(rowEl) {
    if (!rowEl) return;
    const turnAttr = rowEl.getAttribute?.('data-om-tl-wf-turn');
    if (turnAttr != null) {
      const turnNum = Number(turnAttr);
      if (st.collapsedTurns.has(turnNum)) st.collapsedTurns.delete(turnNum);
      else st.collapsedTurns.add(turnNum);
      renderWaterfallTreeAndCanvas();
      return;
    }
    const evId = rowEl.getAttribute?.('data-om-tl-wf-ev');
    if (evId) {
      toggleEventSelection(evId, { zoom: false });
    }
  }

  function handleWfTreeHoverTarget(rowEl) {
    if (!rowEl) return;
    const idxAttr = rowEl.getAttribute?.('data-om-tl-wf-idx');
    const evId = rowEl.getAttribute?.('data-om-tl-wf-ev');
    if (idxAttr == null || !evId) return;
    const i = Number(idxAttr);
    const ev = st.fusion?.eventMap?.get(evId);
    if (!ev) return;
    st.wfHoverRowIdx = i;
    scheduleWaterfallDraw();
    const lc = readCachedWfMetrics(false);
    showTwoLineTooltip(wfTooltip, wfScroll, ev, lc.wfTreeW || 160, i * WF_ROW_H - Number(wfScroll.scrollTop || 0) + 12);
  }

  function handleWfTreeLeave() {
    if (st.wfHoverRowIdx !== -1) {
      st.wfHoverRowIdx = -1;
      scheduleWaterfallDraw();
    }
    wfTooltip.hidden = true;
  }

  const onWfTreeDelegatedClick = (ev) => {
    if (st.disposed || !ev || ev.__omWfHandled) return;
    const rowEl = findAncestorUntil(ev.target, wfTreeCol, (el) => el.getAttribute?.('data-om-tl-wf-turn') != null || el.getAttribute?.('data-om-tl-wf-ev') != null);
    if (!rowEl) return;
    ev.__omWfHandled = true;
    handleWfTreeClickTarget(rowEl);
  };

  const onWfTreeDelegatedOver = (ev) => {
    if (st.disposed || !ev) return;
    const rowEl = findAncestorUntil(ev.target, wfTreeCol, (el) => el.getAttribute?.('data-om-tl-wf-ev') != null);
    if (!rowEl) return;
    handleWfTreeHoverTarget(rowEl);
  };

  const onWfTreeDelegatedLeave = () => {
    if (st.disposed) return;
    handleWfTreeLeave();
  };

  wfTreeCol.addEventListener('click', onWfTreeDelegatedClick);
  wfTreeCol.addEventListener('pointerover', onWfTreeDelegatedOver);
  wfTreeCol.addEventListener('pointerleave', onWfTreeDelegatedLeave);

  const onMockWfRowClick = (ev) => {
    if (st.disposed || !ev || ev.__omWfHandled) return;
    ev.__omWfHandled = true;
    handleWfTreeClickTarget(ev.target);
  };

  const onMockWfRowEnter = (ev) => {
    if (st.disposed || !ev) return;
    handleWfTreeHoverTarget(ev.target);
  };

  function computeWfRowsStructureSignature(rows, hasSel) {
    let h = 2166136261;
    h = omTraceFnv1aBoundStr(h, st.lang);
    h = omTraceFnv1aBoundStr(h, st.opts?.theme || 'dark');
    h = omTraceFnv1aNum(h, rows.length);
    h = omTraceFnv1aNum(h, hasSel ? (st.sel2D?.ids?.size || 0) : 0);
    h = omTraceFnv1aNum(h, st.syncFilterOnSel ? 1 : 0);
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      if (r.kind === 'turn') {
        h = omTraceFnv1aNum(h, r.turn * 2 + (r.closed ? 1 : 0));
        h = omTraceFnv1aNum(h, r.durationMs);
      } else {
        const ev = r.ev;
        const isHit = hasSel && st.sel2D.ids.has(ev.id) ? 1 : 0;
        h = omTraceFnv1aBoundStr(h, ev.id);
        h = omTraceFnv1aNum(h, ev.durationMs * 4 + (ev.isParallel ? 2 : 0) + isHit);
      }
    }
    return `${rows.length}:${h.toString(36)}`;
  }

  let activeWfSelectedRowEl = null;

  function renderWaterfallTreeAndCanvas() {
    const copy = getCopy();
    const isDark = st.opts?.theme !== 'light';
    const hasSel = Boolean(st.sel2D && st.sel2D.ids.size > 0);
    st.wfRows = buildWaterfallRows();
    treePaneTitle.textContent = `${copy.tlTreePaneTitle} · ${copy.tlWaterfallColTitle}`;
    treePaneCount.textContent = `${st.wfRows.length} ${copy.tlNodesVisible}`;

    const structSig = computeWfRowsStructureSignature(st.wfRows, hasSel);
    if (st.lastWfTreeSig && st.lastWfTreeSig === structSig && wfTreeCol.children && wfTreeCol.children.length === st.wfRows.length && st.wfRows.length > 0) {
      if (activeWfSelectedRowEl) {
        activeWfSelectedRowEl.classList?.remove?.('is-selected');
        activeWfSelectedRowEl = null;
      }
      if (st.selectedEventId) {
        const nextEl = st.wfRowElByEvId.get(st.selectedEventId) || null;
        if (nextEl) {
          nextEl.classList?.add?.('is-selected');
          activeWfSelectedRowEl = nextEl;
        }
      }
      drawWaterfallCanvas();
      return;
    }

    st.lastWfTreeSig = structSig;
    st.wfRowElByEvId.clear();
    activeWfSelectedRowEl = null;

    const frag = doc.createDocumentFragment();
    for (let i = 0; i < st.wfRows.length; i += 1) {
      const r = st.wfRows[i];
      const rowEl = doc.createElement('button');
      rowEl.type = 'button';
      rowEl.style.height = `${WF_ROW_H}px`;
      if (r.kind === 'turn') {
        rowEl.className = 'om-tl-wf-row is-turn';
        rowEl.setAttribute('data-om-tl-wf-turn', String(r.turn));
        rowEl.setAttribute('aria-expanded', String(!r.closed));
        const left = doc.createElement('span');
        left.className = 'om-tl-wf-row-left';
        const caret = doc.createElement('span');
        caret.className = `om-tl-caret${r.closed ? ' is-closed' : ''}`;
        caret.appendChild(omTraceCreateSvgIcon(doc, 'chevron', 11));
        const title = doc.createElement('span');
        title.className = 'om-tl-wf-row-title';
        title.textContent = r.title;
        omTraceAppend(left, caret, title);
        const dur = doc.createElement('span');
        dur.className = 'om-tl-wf-row-dur';
        dur.textContent = omTraceFormatDurMs(r.durationMs);
        omTraceAppend(rowEl, left, dur);
        if (!supportsBubbling) {
          rowEl.addEventListener('click', onMockWfRowClick);
        }
      } else {
        const ev = r.ev;
        const isHit = hasSel && st.sel2D.ids.has(ev.id);
        const isSel = st.selectedEventId === ev.id;
        const isDim = hasSel && !st.syncFilterOnSel && !isHit;
        rowEl.className = `om-tl-wf-row${isHit ? ' is-hit' : ''}${isSel ? ' is-selected' : ''}${isDim ? ' is-dim' : ''}`;
        rowEl.setAttribute('data-om-tl-wf-ev', ev.id);
        rowEl.setAttribute('data-om-tl-wf-idx', String(i));
        rowEl.style.paddingLeft = `${r.depth === 2 ? 22 : 12}px`;
        const left = doc.createElement('span');
        left.className = 'om-tl-wf-row-left';
        const dot = doc.createElement('span');
        dot.className = 'om-tl-dot';
        dot.style.backgroundColor = isDark ? ev.colorDark : ev.colorLight;
        const title = doc.createElement('span');
        title.className = 'om-tl-wf-row-title';
        title.textContent = `${ev.seqId} ${ev.label}`;
        omTraceAppend(left, dot, title);
        if (ev.isParallel) {
          const pTag = doc.createElement('span');
          pTag.className = 'om-tl-tag-mini';
          pTag.textContent = copy.tlParallelTag;
          left.appendChild(pTag);
        }
        const dur = doc.createElement('span');
        dur.className = 'om-tl-wf-row-dur';
        dur.textContent = omTraceFormatDurMs(ev.durationMs);
        omTraceAppend(rowEl, left, dur);
        st.wfRowElByEvId.set(ev.id, rowEl);
        if (isSel) activeWfSelectedRowEl = rowEl;
        if (!supportsBubbling) {
          rowEl.addEventListener('click', onMockWfRowClick);
          rowEl.addEventListener('mouseenter', onMockWfRowEnter);
          rowEl.addEventListener('mouseleave', onWfTreeDelegatedLeave);
        }
      }
      frag.appendChild(rowEl);
    }

    if (!st.wfRows.length) {
      const empty = doc.createElement('div');
      empty.className = 'om-trace-empty';
      empty.textContent = copy.tlNoMatch;
      frag.appendChild(empty);
    }
    wfTreeCol.replaceChildren(frag);
    drawWaterfallCanvas();
  }

  function resolveWaterfallPointerCoords(clientX, clientY, refreshRect = false) {
    const vp = st.wfViewport;
    const W = Math.max(140, vp.width || readCachedWfMetrics(false).wfGanttW || 320);
    const winLogicalH = Math.max(WF_ROW_H, vp.winLogicalH || Math.max(WF_ROW_H, st.wfRows.length * WF_ROW_H));
    const r = readCachedCanvasRect(wfCanvas, 'wfCanvasRect', W, winLogicalH, refreshRect);
    const x = (clientX - r.left) * (W / Math.max(1, r.width));
    const localY = (clientY - r.top) * (winLogicalH / Math.max(1, r.height));
    const contentY = (vp.winTopPx || 0) + localY;
    return { x, y: contentY };
  }

  function processWfHoverMove() {
    const pt = st.wfHoverPending;
    st.wfHoverPending = null;
    if (!pt || st.disposed) return;
    const { x, y } = resolveWaterfallPointerCoords(pt.clientX, pt.clientY, false);
    const idx = Math.floor(y / WF_ROW_H);
    const r = st.wfRows[idx];
    if (st.wfHoverRowIdx !== idx) {
      st.wfHoverRowIdx = idx;
      drawWaterfallCanvas();
    }
    if (r && r.kind === 'event') {
      const lc = readCachedWfMetrics(false);
      showTwoLineTooltip(wfTooltip, wfScroll, r.ev, (lc.wfTreeW || 160) + x, y - Number(wfScroll.scrollTop || 0));
    } else {
      wfTooltip.hidden = true;
    }
  }

  function scheduleWfHoverProcess() {
    if (st.disposed || st.wfHoverRafId != null) return;
    if (win && typeof win.requestAnimationFrame === 'function') {
      st.wfHoverRafId = win.requestAnimationFrame(() => {
        st.wfHoverRafId = null;
        processWfHoverMove();
      });
    } else {
      processWfHoverMove();
    }
  }

  const onWfScroll = () => {
    if (st.disposed || !st.active || st.view !== 'timeline') return;
    st.layoutCache.wfCanvasRect = null;
    const vp = st.wfViewport;
    if (vp && vp.virtualized) {
      const curScrollTop = Math.max(0, Number(wfScroll.scrollTop || 0));
      const lc = readCachedWfMetrics(false);
      const curViewH = Math.max(WF_ROW_H * 4, lc.wfScrollH || 360);
      const margin = WF_ROW_H * 4;
      const topEdge = vp.winTopPx;
      const botEdge = topEdge + vp.winLogicalH;
      const needRedraw = (curScrollTop < topEdge + margin && vp.startRow > 0)
        || (curScrollTop + curViewH > botEdge - margin && vp.endRow < st.wfRows.length);
      if (needRedraw) {
        scheduleWaterfallDraw();
      }
    }
  };
  wfScroll.addEventListener('scroll', onWfScroll, { passive: true });

  wfCanvas.addEventListener('pointerenter', () => {
    st.layoutCache.wfCanvasRect = null;
  });
  wfCanvas.addEventListener('pointermove', (e) => {
    const cx = Number(e.clientX || 0);
    const cy = Number(e.clientY || 0);
    st.wfHoverPending = {
      clientX: cx,
      clientY: cy
    };
    if (st.wfRows.length > 0 && st.wfHoverRafId == null) {
      const vp = st.wfViewport;
      const W = Math.max(140, vp.width || st.layoutCache.wfGanttW || 320);
      const winLogicalH = Math.max(WF_ROW_H, vp.winLogicalH || Math.max(WF_ROW_H, st.wfRows.length * WF_ROW_H));
      const r = readCachedCanvasRect(wfCanvas, 'wfCanvasRect', W, winLogicalH, false);
      const localY = (cy - r.top) * (winLogicalH / Math.max(1, r.height));
      const idx = Math.floor(((vp.winTopPx || 0) + localY) / WF_ROW_H);
      const rowItem = st.wfRows[idx];
      if (rowItem && rowItem.kind === 'event') {
        updateTwoLineTooltipContent(wfTooltip, rowItem.ev);
      } else {
        wfTooltip.hidden = true;
      }
    }
    scheduleWfHoverProcess();
  });
  wfCanvas.addEventListener('pointerleave', () => {
    st.wfHoverPending = null;
    if (st.wfHoverRafId != null) {
      win?.cancelAnimationFrame?.(st.wfHoverRafId);
      st.wfHoverRafId = null;
    }
    if (st.wfHoverRowIdx !== -1) {
      st.wfHoverRowIdx = -1;
      scheduleWaterfallDraw();
    }
    wfTooltip.hidden = true;
  });
  wfCanvas.addEventListener('click', (e) => {
    const { y } = resolveWaterfallPointerCoords(Number(e.clientX || 0), Number(e.clientY || 0), true);
    const idx = Math.floor(y / WF_ROW_H);
    const r = st.wfRows[idx];
    if (!r) return;
    if (r.kind === 'event') {
      toggleEventSelection(r.ev.id, { zoom: false });
    } else if (r.kind === 'turn') {
      if (st.collapsedTurns.has(r.turn)) st.collapsedTurns.delete(r.turn);
      else st.collapsedTurns.add(r.turn);
      renderWaterfallTreeAndCanvas();
    }
  });

  function renderDrawer() {
    const copy = getCopy();
    drawerEl.setAttribute('aria-label', copy.tlDrawerAria);
    drawerEl.classList.toggle('is-open', st.drawerOpen);
    btnDrawerToggle.classList.toggle('is-active', st.drawerOpen);
    btnDrawerClose.textContent = copy.tlDrawerClose;
    btnDrawerBack.textContent = copy.tlDrawerBackRange;
    if (!st.drawerOpen) return;

    const isDark = st.opts?.theme !== 'light';
    const mkSec = (hdLeft, hdRight) => {
      const sec = doc.createElement('div');
      sec.className = 'om-tl-d-sec';
      const hd = doc.createElement('div');
      hd.className = 'om-tl-d-sec-hd';
      const l = doc.createElement('span');
      l.textContent = hdLeft;
      const r = doc.createElement('span');
      r.textContent = hdRight || '';
      omTraceAppend(hd, l, r);
      sec.appendChild(hd);
      return sec;
    };
    const mkKpi = (k, v) => {
      const box = doc.createElement('div');
      box.className = 'om-tl-d-kpi';
      const ke = doc.createElement('div');
      ke.className = 'om-tl-d-kpi-k';
      ke.textContent = k;
      const ve = doc.createElement('div');
      ve.className = 'om-tl-d-kpi-v';
      ve.textContent = v;
      omTraceAppend(box, ke, ve);
      return box;
    };

    const frag = doc.createDocumentFragment();
    if (st.drawerMode === 'event' && st.selectedEventId) {
      const ev = st.fusion?.eventMap?.get(st.selectedEventId);
      if (!ev) return;
      btnDrawerBack.hidden = !(st.sel2D && st.sel2D.ids.size > 0);
      const dot = doc.createElement('span');
      dot.className = 'om-tl-dot';
      dot.style.backgroundColor = isDark ? ev.colorDark : ev.colorLight;
      const ttl = doc.createElement('span');
      ttl.textContent = `${ev.seqId} ${ev.label}`;
      drawerTitle.replaceChildren(dot, ttl);

      const s1 = mkSec(`${copy.tlTurnPrefix} ${ev.turn}`, ev.modelLabel || '');
      const g1 = doc.createElement('div');
      g1.className = 'om-tl-d-grid';
      omTraceAppend(
        g1,
        mkKpi(copy.tlMetricClock, `${omTraceFormatRelClock(ev.startRelMs, 3)} - ${omTraceFormatRelClock(ev.endRelMs, 3)}`),
        mkKpi(copy.tlMetricDur, omTraceFormatDurMs(ev.durationMs)),
        mkKpi(copy.tlMetricCache, `${omTraceFormatTok(ev.tokens)} (${ev.cacheHitPct}%)`),
        mkKpi(copy.tlMetricStepCost, omTraceFormatUsd(ev.costUsd))
      );
      s1.appendChild(g1);
      if (ev.summary) {
        const desc = doc.createElement('div');
        desc.style.cssText = 'font-size:11px;color:var(--om-muted);overflow-wrap:anywhere;';
        desc.textContent = ev.summary;
        s1.appendChild(desc);
      }
      frag.appendChild(s1);

      const s2 = mkSec(copy.tlTargetSection, ev.stepIndex != null ? `S${ev.stepIndex}` : '');
      const pre2 = doc.createElement('pre');
      pre2.className = 'om-trace-pre';
      pre2.textContent = omTraceSanitizeText(ev.argsSummary || ev.target || ev.detail || '-', 1600);
      s2.appendChild(pre2);
      frag.appendChild(s2);

      if (ev.diffPreview) {
        const s3 = mkSec(copy.tlDiffSection, ev.diffStat || '');
        const pre3 = doc.createElement('pre');
        pre3.className = 'om-trace-pre';
        const lines = omTraceSanitizeText(ev.diffPreview, 1200).split('\n');
        for (const ln of lines) {
          const sp = doc.createElement('span');
          if (ln.startsWith('+') && !ln.startsWith('+++')) sp.className = 'om-tl-diff-add';
          else if (ln.startsWith('-') && !ln.startsWith('---')) sp.className = 'om-tl-diff-del';
          sp.textContent = `${ln}\n`;
          pre3.appendChild(sp);
        }
        s3.appendChild(pre3);
        frag.appendChild(s3);
      }

      if (ev.cmdOut || ev.outputSummary) {
        const s4 = mkSec(copy.tlCmdSection, ev.exitCode != null ? `Exit ${ev.exitCode}` : '');
        const pre4 = doc.createElement('pre');
        pre4.className = 'om-trace-pre';
        pre4.textContent = omTraceSanitizeText(ev.cmdOut || ev.outputSummary, 1600);
        s4.appendChild(pre4);
        frag.appendChild(s4);
      }

      const actWrap = doc.createElement('div');
      actWrap.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';
      const zBtn = doc.createElement('button');
      zBtn.type = 'button';
      zBtn.className = 'om-trace-pill is-primary';
      zBtn.textContent = copy.tlZoomEventBtn;
      zBtn.addEventListener('click', () => {
        const span = omTraceClamp(Math.max(ev.durationMs * 5, 180), getMinSpanMs(), getTotalMs());
        const mid = (ev.startRelMs + ev.endRelMs) / 2;
        animateZoomTo(mid - span / 2, mid + span / 2, ZOOM_MS, true);
      });
      actWrap.appendChild(zBtn);
      if (ev.stepIndex != null && typeof st.opts.onJumpStep === 'function') {
        const jBtn = doc.createElement('button');
        jBtn.type = 'button';
        jBtn.className = 'om-trace-jump-btn';
        jBtn.textContent = `${copy.jumpInspector} · S${ev.stepIndex}`;
        jBtn.addEventListener('click', () => st.opts.onJumpStep({ stepIndex: ev.stepIndex, turnIndex: ev.turn }));
        actWrap.appendChild(jBtn);
      }
      frag.appendChild(actWrap);
      drawerBody.replaceChildren(frag);
      return;
    }

    btnDrawerBack.hidden = true;
    const evs = getActiveScopeEvents();
    const hasSel = Boolean(st.sel2D && st.sel2D.ids.size > 0);
    drawerTitle.textContent = hasSel
      ? `${copy.tlDrawerRangeTitle} (${evs.length})`
      : `${copy.tlDrawerAllTitle} (${evs.length})`;

    const spanMs = hasSel ? Math.max(0, st.sel2D.t1 - st.sel2D.t0) : getTotalMs();
    const sumTok = evs.reduce((s, e) => s + e.tokens, 0);
    const sumCost = evs.reduce((s, e) => s + e.costUsd, 0);
    const s1 = mkSec(copy.tlMetricSpan, hasSel ? `${st.sel2D.tracks.size} ${copy.tlTracksUnit}` : '');
    const g1 = doc.createElement('div');
    g1.className = 'om-tl-d-grid';
    omTraceAppend(
      g1,
      mkKpi(copy.tlMetricSpan, omTraceFormatDurMs(spanMs)),
      mkKpi(copy.tlMetricHits, `${evs.length} ${copy.tlStepUnit}`),
      mkKpi(copy.tlMetricTokens, omTraceFormatTok(sumTok)),
      mkKpi(copy.tlMetricCost, omTraceFormatUsd(sumCost))
    );
    s1.appendChild(g1);
    frag.appendChild(s1);

    const s2 = mkSec(copy.tlTopHitsSection, '');
    const list = doc.createElement('div');
    list.className = 'om-tl-alist';
    for (const ev of evs.slice().sort((a, b) => b.durationMs - a.durationMs).slice(0, 6)) {
      const row = doc.createElement('button');
      row.type = 'button';
      row.className = 'om-tl-arow';
      row.setAttribute('data-om-tl-drawer-ev', ev.id);
      const main = doc.createElement('span');
      main.className = 'om-tl-arow-main';
      const dot = doc.createElement('span');
      dot.className = 'om-tl-dot';
      dot.style.backgroundColor = isDark ? ev.colorDark : ev.colorLight;
      const txt = doc.createElement('span');
      txt.className = 'om-tl-arow-txt';
      txt.textContent = `${ev.seqId} ${ev.label}`;
      omTraceAppend(main, dot, txt);
      const val = doc.createElement('span');
      val.textContent = omTraceFormatDurMs(ev.durationMs);
      omTraceAppend(row, main, val);
      row.addEventListener('click', () => toggleEventSelection(ev.id, { zoom: false }));
      list.appendChild(row);
    }
    s2.appendChild(list);
    frag.appendChild(s2);
    drawerBody.replaceChildren(frag);
  }

  function syncToolbarStaticCopy() {
    const sig = `${st.lang}|${st.snapEnabled ? 1 : 0}|${st.causalLinksEnabled ? 1 : 0}|${st.syncFilterOnSel ? 1 : 0}|${st.wbLayout}|${st.drawerOpen ? 1 : 0}`;
    if (st.lastToolbarCopySig === sig) return;
    st.lastToolbarCopySig = sig;
    const copy = getCopy();
    fgCanvas.setAttribute('aria-label', copy.tlCanvasAria);
    wfCanvas.setAttribute('aria-label', copy.tlWaterfallAria);

    const setIconBtn = (btn, iconName, text) => {
      const sp = doc.createElement('span');
      sp.textContent = text;
      btn.replaceChildren(omTraceCreateSvgIcon(doc, iconName, 11), sp);
    };
    setIconBtn(btnZoomSel, 'zoom_in', copy.tlZoomToSel);
    setIconBtn(btnZoomBack, 'undo', copy.tlZoomBack);
    setIconBtn(btnZoomReset, 'reset', copy.tlZoomReset);
    btnZoomOut.replaceChildren(omTraceCreateSvgIcon(doc, 'zoom_out', 11));
    btnZoomIn.replaceChildren(omTraceCreateSvgIcon(doc, 'zoom_in', 11));
    setIconBtn(btnSnapToggle, 'magnet', st.snapEnabled ? copy.tlSnapOn : copy.tlSnapOff);
    btnSnapToggle.classList.toggle('is-active', st.snapEnabled);
    setIconBtn(btnDrawerToggle, 'drawer', copy.tlDrawerBtn);
    btnDrawerToggle.classList.toggle('is-active', st.drawerOpen);

    btnFloatZoom.textContent = copy.tlFloatZoom;
    btnFloatClear.textContent = copy.tlFloatClear;

    btnExpandAll.textContent = copy.tlExpandAll;
    btnCollapseTurns.textContent = copy.tlCollapseTurns;
    setIconBtn(btnToggleLinks, 'link', st.causalLinksEnabled ? copy.tlLinksOn : copy.tlLinksOff);
    btnToggleLinks.classList.toggle('is-active', st.causalLinksEnabled);
    btnToggleSelFilter.textContent = st.syncFilterOnSel ? copy.tlSelFilterOn : copy.tlSelFilterOff;
    btnToggleSelFilter.classList.toggle('is-active', st.syncFilterOnSel);
    logPaneTitle.textContent = copy.tlLogPaneTitle;
    syncLayoutButtons();
  }

  function syncFusionViews() {
    st.bgDirty = true;
    syncZoomControls();
    renderTurnAndMilestoneBars();
    renderFilterBar();
    renderAnalyticsCards();
    renderWaterfallTreeAndCanvas();
    renderVisibleRows();
    renderDrawer();
    paintMainCanvas(nowTime());
  }

  function buildSwimNodeTooltipText(n, laneLabel, copy) {
    const startStr = omTraceFormatClock(n.startMs, n.startOffsetSec);
    const endStr = omTraceFormatClock(n.endMs, n.startOffsetSec + n.durationSec);
    const durStr = omTraceFormatDur(n.durationSec);
    const inTok = Number(n.inputTokens ?? n.tokens ?? 0) || 0;
    const cacheTok = Number(n.cacheReadTokens ?? 0) || 0;
    const outTok = Number(n.outputTokens ?? 0) || 0;
    const tokTxt = (inTok || cacheTok || outTok)
      ? ` · ${copy.tokensPrefix} ${omTraceFormatTok(inTok)}/${omTraceFormatTok(cacheTok)}/${omTraceFormatTok(outTok)}`
      : '';
    const statusTxt = n.status === 'error' ? ` · ${copy.statusLabel} error` : '';
    return `${n.label || laneLabel} · ${copy.timeRangePrefix} ${startStr} - ${endStr} · ${copy.durationPrefix} ${durStr}${tokTxt}${statusTxt}`;
  }

  function handleSwimRectHover(nodeId) {
    const n = st.swimNodeMap.get(nodeId);
    if (!n) return;
    const copy = getCopy();
    const laneLabel = n.lane === 'input' ? copy.laneInput : (n.lane === 'tool' ? copy.laneTool : copy.laneModel);
    const tipText = buildSwimNodeTooltipText(n, laneLabel, copy);
    if (hoverTip.textContent !== tipText) hoverTip.textContent = tipText;
    if (hoverTip.hidden) hoverTip.hidden = false;
  }

  function handleSwimRectLeave() {
    if (!hoverTip.hidden) hoverTip.hidden = true;
  }

  function handleSwimRectClick(nodeId) {
    if (Date.now() < st.suppressClickUntil) return;
    const n = st.swimNodeMap.get(nodeId);
    if (!n) return;
    const idx = st.swimNodeIdxMap.get(nodeId) ?? 0;
    if (st.secondClickDismiss && st.selectedId === n.id) {
      st.selectedId = null;
      st.selectedEventId = null;
      st.expandedIds.delete(n.id);
      st.drawerOpen = false;
      renderAll();
      return;
    }
    st.selectedId = n.id;
    st.selectedEventId = n.id;
    st.expandedIds.add(n.id);
    renderAll();
    if (st.filteredNodes.length > VIRTUAL_THRESHOLD) {
      scrollBox.scrollTop = Math.max(0, idx * ROW_EST_PX - 60);
      renderVisibleRows();
    }
    const rowNode = omTraceFindByAttr(itemsHost, 'data-om-trace-row', n.id);
    rowNode?.scrollIntoView?.({ block: 'nearest' });
  }

  const onSwimDelegatedOver = (ev) => {
    if (st.disposed || !ev) return;
    const rectEl = findAncestorUntil(ev.target, swimSvg, (el) => el.getAttribute?.('data-om-node-id') != null);
    if (!rectEl) return;
    handleSwimRectHover(rectEl.getAttribute('data-om-node-id'));
  };

  const onSwimDelegatedOut = (ev) => {
    if (st.disposed || !ev) return;
    const rectEl = findAncestorUntil(ev.target, swimSvg, (el) => el.getAttribute?.('data-om-node-id') != null);
    if (rectEl) handleSwimRectLeave();
  };

  const onSwimDelegatedClick = (ev) => {
    if (st.disposed || !ev || ev.__omSwimHandled) return;
    const rectEl = findAncestorUntil(ev.target, swimSvg, (el) => el.getAttribute?.('data-om-node-id') != null);
    if (!rectEl) return;
    ev.__omSwimHandled = true;
    handleSwimRectClick(rectEl.getAttribute('data-om-node-id'));
  };

  swimSvg.addEventListener('mouseover', onSwimDelegatedOver);
  swimSvg.addEventListener('mouseout', onSwimDelegatedOut);
  swimSvg.addEventListener('click', onSwimDelegatedClick);

  const onMockSwimEnter = (ev) => {
    if (st.disposed || !ev) return;
    const nodeId = ev.target?.getAttribute?.('data-om-node-id');
    if (nodeId) handleSwimRectHover(nodeId);
  };

  const onMockSwimLeave = () => {
    if (st.disposed) return;
    handleSwimRectLeave();
  };

  const onMockSwimClick = (ev) => {
    if (st.disposed || !ev || ev.__omSwimHandled) return;
    const nodeId = ev.target?.getAttribute?.('data-om-node-id');
    if (!nodeId) return;
    ev.__omSwimHandled = true;
    handleSwimRectClick(nodeId);
  };

  function renderSwimlane(nodes, totalSpanSec, copy, inRangeIds = null) {
    const lanes = [
      { key: 'input', label: copy.laneInput, color: 'var(--ag-viz-user-mid, #59A167)' },
      { key: 'model', label: copy.laneModel, color: 'var(--ag-viz-output-mid, #9B82E0)' },
      { key: 'tool', label: copy.laneTool, color: 'var(--ag-viz-tool-mid, #BF8128)' }
    ];
    const width = 920;
    const padL = 44;
    const padR = 8;
    const padT = 4;
    const laneH = 17;
    const height = padT + lanes.length * laneH + 4;
    const plotW = width - padL - padR;
    swimSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    st.swimNodeMap.clear();
    st.swimNodeIdxMap.clear();

    const frag = [];
    let maxTurn = 1;
    let minMs = Infinity;
    let maxEndMs = -Infinity;
    for (let i = 0; i < nodes.length; i += 1) {
      const nd = nodes[i];
      st.swimNodeMap.set(nd.id, nd);
      st.swimNodeIdxMap.set(nd.id, i);
      const ti = Number(nd.turnIndex || 1);
      if (Number.isFinite(ti) && ti > maxTurn) maxTurn = ti;
      const sm = Number(nd.startMs);
      const em = Number(nd.endMs);
      if (Number.isFinite(sm) && sm > 0 && sm < minMs) minMs = sm;
      if (Number.isFinite(em) && em > 0 && em > maxEndMs) maxEndMs = em;
    }
    const totalCount = Math.max(1, nodes.length);

    lanes.forEach((ln, idx) => {
      const y = padT + idx * laneH;
      const track = doc.createElementNS(SVG_NS, 'rect');
      track.setAttribute('x', String(padL));
      track.setAttribute('y', String(y + 2));
      track.setAttribute('width', String(plotW));
      track.setAttribute('height', String(laneH - 5));
      track.setAttribute('rx', '3');
      track.setAttribute('fill', 'rgba(148, 163, 184, 0.08)');
      frag.push(track);

      const lbl = doc.createElementNS(SVG_NS, 'text');
      lbl.setAttribute('x', String(padL - 6));
      lbl.setAttribute('y', String(y + 11.5));
      lbl.setAttribute('text-anchor', 'end');
      lbl.setAttribute('fill', 'var(--muted-foreground, #94a3b8)');
      lbl.setAttribute('font-size', '9.5');
      lbl.textContent = ln.label;
      frag.push(lbl);
    });

    const compactSwimMode = nodes.length > 400;
    const occupiedBuckets = compactSwimMode ? new Set() : null;

    for (let idx = 0; idx < nodes.length; idx += 1) {
      const n = nodes[idx];
      const laneIdx = n.lane === 'input' ? 0 : (n.lane === 'tool' ? 2 : 1);
      const y = padT + laneIdx * laneH;
      let bx = padL;
      let bw = 6;

      if (st.mode === 'turn') {
        const tIdx = Math.max(0, Number(n.turnIndex || 1) - 1);
        const slot = plotW / maxTurn;
        bx = padL + tIdx * slot + 1;
        bw = Math.max(4, slot - 2);
      } else if (st.mode === 'call' || st.mode === 'subcall') {
        const slot = plotW / totalCount;
        bx = padL + idx * slot;
        bw = Math.max(4, slot * 0.84);
      } else {
        const startRatio = Math.min(0.985, Math.max(0, Number(n.startOffsetSec || 0) / totalSpanSec));
        const durRatio = Math.max(0.008, Math.min(1 - startRatio, Math.max(0.12, Number(n.durationSec || 0.2)) / totalSpanSec));
        bx = padL + startRatio * plotW;
        bw = Math.max(4, durRatio * plotW);
      }

      const isErr = n.status === 'error';
      const isSel = st.selectedId === n.id;
      const outOfRange = Boolean(inRangeIds && !inRangeIds.has(n.id));

      if (compactSwimMode && !isErr && !isSel && idx !== 0 && idx !== nodes.length - 1) {
        const bucketKey = (laneIdx << 12) | (Math.floor((bx - padL) / 4) << 1) | (outOfRange ? 1 : 0);
        if (occupiedBuckets.has(bucketKey)) continue;
        occupiedBuckets.add(bucketKey);
      }

      const rect = doc.createElementNS(SVG_NS, 'rect');
      const fill = isErr ? 'var(--ag-viz-status-error, #C53030)' : lanes[laneIdx].color;
      rect.setAttribute('x', bx.toFixed(1));
      rect.setAttribute('y', String(y + 3));
      rect.setAttribute('width', bw.toFixed(1));
      rect.setAttribute('height', String(laneH - 7));
      rect.setAttribute('rx', '2');
      rect.setAttribute('fill', fill);
      rect.setAttribute('opacity', outOfRange ? '0.22' : (isSel ? '1' : '0.86'));
      if (outOfRange) rect.setAttribute('data-om-trace-out-of-range', 'true');
      rect.setAttribute('data-om-lane', n.lane);
      rect.setAttribute('data-om-node-id', n.id);
      rect.style.cursor = 'pointer';

      if (!compactSwimMode) {
        const titleEl = doc.createElementNS(SVG_NS, 'title');
        titleEl.textContent = buildSwimNodeTooltipText(n, lanes[laneIdx].label, copy);
        rect.appendChild(titleEl);
      }

      if (!supportsBubbling) {
        rect.addEventListener('mouseenter', onMockSwimEnter);
        rect.addEventListener('mouseleave', onMockSwimLeave);
        rect.addEventListener('click', onMockSwimClick);
      }

      frag.push(rect);
    }

    const rawChangeEvents = Array.isArray(st.data?.contextChangeEvents)
      ? st.data.contextChangeEvents
      : (Array.isArray(st.data?.timeline?.contextChangeEvents) ? st.data.timeline.contextChangeEvents : []);
    const compactEvents = rawChangeEvents.filter((ev) => String(ev?.type || ev?.kind || '').toLowerCase().includes('compact'));
    if (compactEvents.length && Number.isFinite(minMs) && Number.isFinite(maxEndMs)) {
      const spanMs = Math.max(1, maxEndMs - minMs);
      for (const ev of compactEvents) {
        const ts = Number(ev?.timestamp ?? ev?.at ?? 0);
        if (!(ts > 0)) continue;
        const ratio = Math.min(1, Math.max(0, (ts - minMs) / spanMs));
        const x = (padL + ratio * plotW).toFixed(1);
        const line = doc.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', x);
        line.setAttribute('x2', x);
        line.setAttribute('y1', String(padT));
        line.setAttribute('y2', String(height - 4));
        line.setAttribute('stroke', 'var(--ag-viz-tool-mid, #BF8128)');
        line.setAttribute('stroke-width', '1');
        line.setAttribute('stroke-dasharray', '3 2');
        line.setAttribute('data-om-trace-milestone', 'compact');
        const lineTitle = doc.createElementNS(SVG_NS, 'title');
        lineTitle.textContent = `${copy.milestoneCompact} · ${omTraceFormatClock(ts)}`;
        line.appendChild(lineTitle);
        frag.push(line);
        const flag = doc.createElementNS(SVG_NS, 'circle');
        flag.setAttribute('cx', x);
        flag.setAttribute('cy', String(padT + 1));
        flag.setAttribute('r', '2.6');
        flag.setAttribute('fill', 'var(--ag-viz-tool-mid, #BF8128)');
        flag.setAttribute('data-om-trace-milestone', 'compact');
        frag.push(flag);
      }
    }

    if (st.range) {
      const lo = Math.min(st.range.r0, st.range.r1);
      const hi = Math.max(st.range.r0, st.range.r1);
      const sel = doc.createElementNS(SVG_NS, 'rect');
      sel.setAttribute('x', (padL + lo * plotW).toFixed(1));
      sel.setAttribute('y', String(padT));
      sel.setAttribute('width', Math.max(1, (hi - lo) * plotW).toFixed(1));
      sel.setAttribute('height', String(height - 6));
      sel.setAttribute('rx', '3');
      sel.setAttribute('fill', 'var(--ag-viz-fresh-tint, rgba(91, 141, 239, 0.12))');
      sel.setAttribute('stroke', 'var(--ag-viz-fresh-strong, #3B6FD8)');
      sel.setAttribute('stroke-width', '1');
      sel.setAttribute('data-om-trace-range-overlay', 'true');
      sel.setAttribute('pointer-events', 'none');
      frag.push(sel);
    }

    swimSvg.replaceChildren(...frag);
  }

  function buildRowDetailNode(node, copy) {
    const detail = doc.createElement('div');
    detail.className = 'om-trace-detail';
    detail.setAttribute('data-om-trace-detail', node.id);

    const argsClean = omTraceSanitizeText(node.argsSummary || '', 1600);
    const outClean = omTraceSanitizeText(node.outputSummary || '', 1600);
    const bodyClean = omTraceSanitizeText(node.detail || node.summary || '', 2000);

    if (argsClean) {
      const sec = doc.createElement('div');
      const stitle = doc.createElement('div');
      stitle.className = 'om-trace-detail-sec-title';
      stitle.textContent = copy.argsLabel;
      const pre = doc.createElement('pre');
      pre.className = 'om-trace-pre';
      pre.textContent = argsClean;
      omTraceAppend(sec, stitle, pre);
      detail.appendChild(sec);
    }
    if (outClean) {
      const sec = doc.createElement('div');
      const stitle = doc.createElement('div');
      stitle.className = 'om-trace-detail-sec-title';
      stitle.textContent = copy.outLabel;
      const pre = doc.createElement('pre');
      pre.className = 'om-trace-pre';
      pre.textContent = outClean;
      omTraceAppend(sec, stitle, pre);
      detail.appendChild(sec);
    }
    if (!argsClean && !outClean) {
      const sec = doc.createElement('div');
      const stitle = doc.createElement('div');
      stitle.className = 'om-trace-detail-sec-title';
      stitle.textContent = copy.detailLabel;
      const pre = doc.createElement('pre');
      pre.className = 'om-trace-pre';
      pre.textContent = bodyClean || '-';
      omTraceAppend(sec, stitle, pre);
      detail.appendChild(sec);
    }

    if (node.stepIndex != null && typeof st.opts.onJumpStep === 'function') {
      const jumpBtn = doc.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'om-trace-jump-btn';
      jumpBtn.setAttribute('data-om-trace-jump-step', String(node.stepIndex));
      jumpBtn.setAttribute('data-om-trace-jump-turn', String(node.turnIndex ?? 1));
      jumpBtn.textContent = `${copy.jumpInspector} · S${node.stepIndex}`;
      if (!supportsBubbling) {
        jumpBtn.addEventListener('click', onMockLogJumpClick);
      }
      detail.appendChild(jumpBtn);
    }
    return detail;
  }

  function toggleLogRowElement(rowEl, preserveFocus = false) {
    if (!rowEl) return;
    const nodeId = rowEl.getAttribute?.('data-om-trace-row');
    if (!nodeId) return;
    const node = st.logNodeMap.get(nodeId);
    if (!node) return;
    const copy = getCopy();
    const hdr = rowEl.firstChild || rowEl.querySelector?.('.om-trace-row-hdr') || null;
    const nextExpanded = !st.expandedIds.has(node.id);
    if (nextExpanded) {
      st.expandedIds.add(node.id);
      st.selectedId = node.id;
      st.selectedEventId = node.id;
      st.drawerMode = 'event';
      st.drawerOpen = true;
    } else {
      st.expandedIds.delete(node.id);
      if (st.secondClickDismiss && st.selectedEventId === node.id) {
        st.selectedId = null;
        st.selectedEventId = null;
        st.drawerOpen = false;
      }
    }
    rowEl.classList.toggle('is-expanded', nextExpanded);
    rowEl.classList.toggle('is-selected', st.selectedEventId === node.id);
    rowEl.setAttribute('data-expanded', nextExpanded ? 'true' : 'false');
    rowEl.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
    hdr?.setAttribute?.('aria-expanded', nextExpanded ? 'true' : 'false');
    const existingDetail = (rowEl.children || []).find((c) => c?.getAttribute?.('data-om-trace-detail') != null) || null;
    if (nextExpanded) {
      if (!existingDetail) {
        rowEl.appendChild(buildRowDetailNode(node, copy));
      }
    } else if (existingDetail) {
      try { existingDetail.remove?.(); } catch { }
      if (Array.isArray(rowEl.children)) {
        const dIdx = rowEl.children.indexOf(existingDetail);
        if (dIdx >= 0) rowEl.children.splice(dIdx, 1);
      }
    }
    st.lastVisibleRowsSig = '';
    renderDrawer();
    drawWaterfallCanvas();
    paintMainCanvas(nowTime());
    if (preserveFocus && hdr) {
      try { hdr.focus?.({ preventScroll: true }); } catch { }
    }
  }

  const onMockLogJumpClick = (ev) => {
    if (st.disposed || !ev || ev.__omTraceJumpHandled) return;
    ev.__omTraceJumpHandled = true;
    ev.stopPropagation?.();
    const stepAttr = ev.target?.getAttribute?.('data-om-trace-jump-step');
    const turnAttr = ev.target?.getAttribute?.('data-om-trace-jump-turn');
    if (stepAttr != null && typeof st.opts.onJumpStep === 'function') {
      st.opts.onJumpStep({ stepIndex: Number(stepAttr), turnIndex: Number(turnAttr || 1) });
    }
  };

  const onItemsHostClick = (ev) => {
    if (st.disposed || !ev || ev.__omTraceRowHandled) return;
    const jumpBtn = findAncestorUntil(ev.target, itemsHost, (el) => el.getAttribute?.('data-om-trace-jump-step') != null);
    if (jumpBtn) {
      ev.__omTraceRowHandled = true;
      ev.stopPropagation?.();
      if (typeof st.opts.onJumpStep === 'function') {
        st.opts.onJumpStep({
          stepIndex: Number(jumpBtn.getAttribute('data-om-trace-jump-step')),
          turnIndex: Number(jumpBtn.getAttribute('data-om-trace-jump-turn') || 1)
        });
      }
      return;
    }
    const detailEl = findAncestorUntil(ev.target, itemsHost, (el) => el.getAttribute?.('data-om-trace-detail') != null);
    if (detailEl) return;
    const rowEl = findAncestorUntil(ev.target, itemsHost, (el) => el.getAttribute?.('data-om-trace-row') != null);
    if (!rowEl) return;
    ev.__omTraceRowHandled = true;
    toggleLogRowElement(rowEl, false);
  };

  const onItemsHostKeyDown = (ev) => {
    if (st.disposed || !ev) return;
    const k = String(ev.key || '');
    const hdr = findAncestorUntil(ev.target, itemsHost, (el) => el.classList?.contains?.('om-trace-row-hdr'));
    if (!hdr) return;
    const rowEl = findAncestorUntil(hdr, itemsHost, (el) => el.getAttribute?.('data-om-trace-row') != null);
    if (!rowEl) return;
    if (k === 'Enter' || k === ' ') {
      ev.preventDefault?.();
      toggleLogRowElement(rowEl, true);
    } else if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Home' || k === 'End') {
      const hdrs = Array.from(itemsHost.querySelectorAll?.('.om-trace-row-hdr') || []);
      const curPos = hdrs.indexOf(hdr);
      if (curPos < 0 || !hdrs.length) return;
      const nextPos = k === 'Home' ? 0
        : (k === 'End' ? hdrs.length - 1
          : (k === 'ArrowDown' ? Math.min(hdrs.length - 1, curPos + 1) : Math.max(0, curPos - 1)));
      if (nextPos !== curPos && hdrs[nextPos]) {
        ev.preventDefault?.();
        try { hdrs[nextPos].scrollIntoView?.({ block: 'nearest' }); } catch { }
        try { hdrs[nextPos].focus?.({ preventScroll: true }); } catch { }
      }
    }
  };

  itemsHost.addEventListener('click', onItemsHostClick);
  itemsHost.addEventListener('keydown', onItemsHostKeyDown);

  const onMockLogRowClick = (ev) => {
    if (st.disposed || !ev || ev.__omTraceRowHandled) return;
    const target = ev.target;
    const detailEl = findAncestorUntil(target, itemsHost, (el) => el.getAttribute?.('data-om-trace-detail') != null);
    if (detailEl) return;
    const rowEl = findAncestorUntil(target, itemsHost, (el) => el.getAttribute?.('data-om-trace-row') != null);
    if (!rowEl) return;
    ev.__omTraceRowHandled = true;
    toggleLogRowElement(rowEl, false);
  };

  function buildRowElement(node, copy) {
    const isExp = st.expandedIds.has(node.id);
    const isSel = st.selectedEventId === node.id;
    const roleInfo = omTraceMapRole(node, copy);
    const row = doc.createElement('div');
    row.className = `om-trace-row${isExp ? ' is-expanded' : ''}${isSel ? ' is-selected' : ''}`;
    row.setAttribute('data-om-trace-row', node.id);
    row.setAttribute('data-lane', node.lane);
    row.setAttribute('data-status', node.status || 'ok');
    row.setAttribute('data-expanded', isExp ? 'true' : 'false');
    row.setAttribute('aria-expanded', isExp ? 'true' : 'false');

    const hdr = doc.createElement('div');
    hdr.className = 'om-trace-row-hdr';
    hdr.setAttribute('role', 'button');
    hdr.setAttribute('tabindex', '0');
    hdr.setAttribute('aria-expanded', isExp ? 'true' : 'false');

    const tsEl = doc.createElement('span');
    tsEl.className = 'om-trace-ts';
    tsEl.textContent = omTraceFormatClock(node.startMs, node.startOffsetSec);

    const roleEl = doc.createElement('span');
    roleEl.className = 'om-trace-role';
    roleEl.setAttribute('data-role', roleInfo.key);
    roleEl.textContent = roleInfo.label;

    const lblEl = doc.createElement('span');
    lblEl.className = 'om-trace-label';
    lblEl.textContent = omTraceLocalizeNodeLabel(node, copy) || roleInfo.label;

    const sumEl = doc.createElement('span');
    sumEl.className = 'om-trace-summary';
    const rawSum = omTraceSanitizeText(node.summary || node.argsSummary || node.outputSummary || '', 180);
    sumEl.textContent = omTraceLocalizeNodeSummary(rawSum, copy);

    const metaEl = doc.createElement('span');
    metaEl.className = 'om-trace-meta';
    const metaParts = [];
    if (node.stepIndex != null) metaParts.push(`S${node.stepIndex}`);
    if (node.durationSec > 0) metaParts.push(omTraceFormatDur(node.durationSec));
    if (node.tokens > 0) metaParts.push(`${omTraceFormatTok(node.tokens)} tok`);
    metaEl.textContent = metaParts.join(' · ');
    if (node.status === 'error') {
      const errSpan = doc.createElement('span');
      errSpan.className = 'om-trace-err-badge';
      errSpan.textContent = 'ERR';
      metaEl.appendChild(errSpan);
    }

    omTraceAppend(hdr, tsEl, roleEl, lblEl, sumEl, metaEl);
    if (!supportsBubbling) {
      row.addEventListener('click', onMockLogRowClick);
      hdr.addEventListener('click', onMockLogRowClick);
      hdr.addEventListener('keydown', onItemsHostKeyDown);
    }
    row.appendChild(hdr);

    if (isExp) {
      row.appendChild(buildRowDetailNode(node, copy));
    }

    return row;
  }

  function renderVisibleRows() {
    if (st.disposed) return;
    const copy = getCopy();
    const hasSel2D = Boolean(st.sel2D && st.sel2D.ids.size > 0);
    const list = st.filteredNodes.filter((n) => {
      const fEv = st.fusion?.eventMap?.get(n.id);
      if (fEv && !eventMatchesFusionFilter(fEv)) return false;
      if (hasSel2D && st.syncFilterOnSel && !st.sel2D.ids.has(n.id)) return false;
      return true;
    });
    logPaneCount.textContent = `${list.length} ${copy.countSuffix}`;

    if (!list.length) {
      const emptySig = `empty|${st.lang}|${st.opts?.theme || 'dark'}|${(st.query || st.range || st.sel2D || st.catFilter !== 'all' || st.onlyAnomalies || st.mode === 'subcall') ? 1 : 0}`;
      if (st.lastVisibleRowsSig === emptySig) return;
      st.lastVisibleRowsSig = emptySig;
      st.logNodeMap.clear();
      topSpacer.style.height = '0px';
      botSpacer.style.height = '0px';
      const empty = doc.createElement('div');
      empty.className = 'om-trace-empty';
      const title = doc.createElement('div');
      title.className = 'om-trace-empty-title';
      title.textContent = (st.query || st.range || st.sel2D || st.catFilter !== 'all' || st.onlyAnomalies || st.mode === 'subcall') ? copy.emptyFilter : copy.emptyTitle;
      const desc = doc.createElement('div');
      desc.textContent = copy.emptyDesc;
      omTraceAppend(empty, title, desc);
      itemsHost.replaceChildren(empty);
      return;
    }

    let startIdx = 0;
    let endIdx = list.length;
    if (list.length > VIRTUAL_THRESHOLD) {
      const viewH = Number(scrollBox.clientHeight || 0) || 640;
      const scrollTop = Number(scrollBox.scrollTop || 0);
      const visibleCount = Math.max(40, Math.ceil(viewH / ROW_EST_PX) + 20);
      startIdx = Math.max(0, Math.floor(scrollTop / ROW_EST_PX) - 10);
      endIdx = Math.min(list.length, startIdx + visibleCount);
      topSpacer.style.height = `${startIdx * ROW_EST_PX}px`;
      botSpacer.style.height = `${Math.max(0, (list.length - endIdx) * ROW_EST_PX)}px`;
    } else {
      topSpacer.style.height = '0px';
      botSpacer.style.height = '0px';
    }

    let winHash = 2166136261;
    for (let i = startIdx; i < endIdx; i += 1) {
      const n = list[i];
      winHash = omTraceFnv1aBoundStr(winHash, n.id);
      winHash = omTraceFnv1aNum(winHash, (st.expandedIds.has(n.id) ? 2 : 0) | (st.selectedEventId === n.id ? 1 : 0));
    }
    const visSig = `${st.lang}|${st.opts?.theme || 'dark'}|${list.length}|${startIdx}|${endIdx}|${st.selectedEventId || ''}|${st.expandedIds.size}|${winHash.toString(36)}`;
    if (st.lastVisibleRowsSig === visSig && itemsHost.children && itemsHost.children.length === (endIdx - startIdx)) {
      return;
    }
    st.lastVisibleRowsSig = visSig;
    st.logNodeMap.clear();

    const frag = doc.createDocumentFragment();
    for (let i = startIdx; i < endIdx; i += 1) {
      const item = list[i];
      st.logNodeMap.set(item.id, item);
      frag.appendChild(buildRowElement(item, copy));
    }
    itemsHost.replaceChildren(frag);
  }

  function renderXrayView(forceRender = false) {
    if (st.disposed) return;
    const kxApi = omTraceResolveKernelXray();
    const lang = st.lang;
    const tx = (k, vars) => omTraceKxT(lang, k, vars);
    const fmtTok = (n) => (kxApi ? kxApi.formatTokCompact(n) : omTraceFormatTok(n));
    const fmtDur = (ms) => (kxApi ? kxApi.formatDurCompact(ms) : omTraceFormatDur(Number(ms || 0) / 1000));

    const snap = kxApi && typeof kxApi.buildKernelXraySnapshot === 'function'
      ? kxApi.buildKernelXraySnapshot(
        {
          ...(st.data && typeof st.data === 'object' ? st.data : {}),
          lang,
          modelLabel: st.data?.modelLabel || st.opts?.modelLabel || st.data?.model || st.opts?.model || ''
        },
        st.opts?.liveSignal || st.data?.liveSignal || null
      )
      : null;
    st.lastXraySnapshot = snap;

    if (kxApi && typeof kxApi.syncChatRunningBadge === 'function' && st.active) {
      try { kxApi.syncChatRunningBadge(doc, snap); } catch { }
    }

    const xrayRenderSig = `${kxApi && typeof kxApi.computeKernelXraySignature === 'function' ? kxApi.computeKernelXraySignature(snap) : ''}|sel:${st.selectedLayerCode || ''}|theme:${st.opts?.theme || 'dark'}`;
    if (!forceRender && st.lastXrayRenderSig && st.lastXrayRenderSig === xrayRenderSig && xrayStage.children && xrayStage.children.length > 0) {
      return;
    }
    st.lastXrayRenderSig = xrayRenderSig;
    st.xrayRenderCount += 1;

    const mk = (tag, cls, txt) => {
      const node = doc.createElement(tag);
      if (cls) node.className = cls;
      if (txt !== undefined && txt !== null) node.textContent = String(txt);
      return node;
    };

    if (!snap || (!snap.hasAnyData && !snap.isRunning)) {
      const empty = mk('div', 'om-trace-empty');
      empty.appendChild(mk('div', 'om-trace-empty-title', tx('kernelXray.emptyTitle')));
      empty.appendChild(mk('div', '', tx('kernelXray.emptyDesc')));
      xrayStage.replaceChildren(empty);
      return;
    }

    const frag = doc.createDocumentFragment();
    const strip = mk('div', 'om-kx-summary-strip');
    const sLeft = mk('div', 'om-kx-summary-left');
    sLeft.appendChild(mk('span', `om-kx-status-dot${snap.isRunning ? ' is-running' : ''}`));
    sLeft.appendChild(mk(
      'span',
      `om-kx-status-pill${snap.isRunning ? ' is-running' : ''}`,
      snap.isRunning ? `${tx('kernelXray.running')} · ${snap.activeLayerCode}` : tx('kernelXray.ready')
    ));
    const metaParts = [];
    if (snap.modelLabel) metaParts.push(snap.modelLabel);
    metaParts.push(fmtDur(snap.elapsedMs));
    metaParts.push(tx('kernelXray.ctxCacheHit', { pct: snap.contextCache.cacheHitPct }));
    sLeft.appendChild(mk('span', 'om-kx-summary-meta', metaParts.join(' · ')));
    strip.appendChild(sLeft);

    const sRight = mk('div', 'om-kx-summary-right');
    if (snap.bottleneckLayerCode) {
      sRight.appendChild(mk('span', 'om-kx-bottleneck-pill', `${tx('kernelXray.bottleneck')} ${snap.bottleneckLayerCode}`));
    }
    if (st.selectedLayerCode) {
      const resetBtn = mk('button', 'om-trace-pill', tx('kernelXray.allLayers'));
      resetBtn.type = 'button';
      resetBtn.setAttribute('data-om-kx-reset-filter', 'true');
      resetBtn.addEventListener('click', () => {
        st.selectedLayerCode = null;
        renderXrayView();
      });
      sRight.appendChild(resetBtn);
    }
    strip.appendChild(sRight);
    frag.appendChild(strip);

    const pipe = mk('div', 'om-kx-pipeline');
    pipe.setAttribute('data-native-scrollbar', 'true');
    pipe.setAttribute('data-om-kx-pipeline', 'true');
    if (typeof globalThis?.AGHStripNav?.bindHorizontalWheelScroll === 'function') {
      globalThis.AGHStripNav.bindHorizontalWheelScroll(pipe);
    } else {
      pipe.addEventListener('wheel', (e) => {
        if (!e || e.ctrlKey || e.metaKey) return;
        const maxScroll = Math.max(0, Math.round(Number(pipe.scrollWidth || 0) - Number(pipe.clientWidth || 0)));
        if (maxScroll <= 1) return;
        const dx = Number(e.deltaX || 0);
        const dy = Number(e.deltaY || 0);
        if (dy === 0 || Math.abs(dy) < Math.abs(dx)) return;
        const cur = Number(pipe.scrollLeft || 0);
        if ((dy > 0 && cur >= maxScroll - 1) || (dy < 0 && cur <= 1)) return;
        e.preventDefault?.();
        e.stopPropagation?.();
        pipe.scrollLeft = Math.max(0, Math.min(maxScroll, cur + dy));
      }, { passive: false });
    }
    (snap.layers || []).forEach((ly, idx) => {
      if (idx > 0) pipe.appendChild(mk('span', 'om-kx-arrow', '→'));
      const isAct = snap.activeLayerId === ly.id;
      const isSel = st.selectedLayerCode === ly.code;
      const nodeBtn = mk('button', `om-kx-node${isAct ? ' is-active' : ''}${isSel ? ' is-selected' : ''}`);
      nodeBtn.type = 'button';
      nodeBtn.setAttribute('data-om-kx-node', ly.code);
      nodeBtn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
      nodeBtn.title = `${ly.code} ${ly.name} · ${ly.detailLine}`;
      const top = mk('div', 'om-kx-node-top');
      const codeWrap = mk('span', 'om-kx-node-code');
      const sw = mk('span', 'om-kx-node-sw');
      sw.style.backgroundColor = ly.color;
      codeWrap.appendChild(sw);
      codeWrap.appendChild(mk('span', '', ly.code));
      top.appendChild(codeWrap);
      top.appendChild(mk('span', 'om-kx-node-dur', fmtDur(ly.durationMs)));
      nodeBtn.appendChild(top);
      nodeBtn.appendChild(mk('div', 'om-kx-node-name', ly.shortName));
      nodeBtn.appendChild(mk('div', 'om-kx-node-hl', ly.headline));
      nodeBtn.addEventListener('click', () => {
        st.selectedLayerCode = st.selectedLayerCode === ly.code ? null : ly.code;
        renderXrayView();
      });
      pipe.appendChild(nodeBtn);
    });
    frag.appendChild(pipe);

    const ratioCard = mk('div', 'om-kx-card');
    const ratioHdr = mk('div', 'om-kx-card-hdr');
    ratioHdr.appendChild(mk('span', 'om-kx-card-title', tx('kernelXray.barTitle')));
    ratioHdr.appendChild(mk('span', 'om-kx-card-sub', `${fmtDur(snap.totalLayerMs)} · ${tx('kernelXray.filterHint')}`));
    ratioCard.appendChild(ratioHdr);

    const ratioBar = mk('div', 'om-kx-ratio-bar');
    ratioBar.setAttribute('data-om-kx-ratio-bar', 'true');
    for (const ly of snap.layers || []) {
      if (!(ly.sharePct > 0)) continue;
      const seg = mk('span', 'om-kx-ratio-seg');
      seg.style.width = `${Math.max(1.5, ly.sharePct).toFixed(1)}%`;
      seg.style.backgroundColor = ly.color;
      seg.setAttribute('data-om-kx-ratio-seg', ly.code);
      seg.title = `${ly.code} ${ly.name}: ${fmtDur(ly.durationMs)} (${ly.sharePct}%)`;
      ratioBar.appendChild(seg);
    }
    ratioCard.appendChild(ratioBar);

    const badgesWrap = mk('div', 'om-kx-ratio-badges');
    for (const ly of snap.layers || []) {
      const b = mk('span', 'om-kx-ratio-badge');
      const sw = mk('span', 'om-kx-node-sw');
      sw.style.backgroundColor = ly.color;
      b.appendChild(sw);
      b.appendChild(mk('span', '', `${ly.code} ${ly.shortName}`));
      b.appendChild(mk('span', 'om-kx-ratio-badge-muted', `${fmtDur(ly.durationMs)} (${ly.sharePct}%)`));
      badgesWrap.appendChild(b);
    }
    ratioCard.appendChild(badgesWrap);
    frag.appendChild(ratioCard);

    const grid = mk('div', 'om-kx-grid');
    const injCard = mk('div', 'om-kx-card');
    injCard.setAttribute('data-om-kx-injections', 'true');
    const injHdr = mk('div', 'om-kx-card-hdr');
    injHdr.appendChild(mk('span', 'om-kx-card-title', tx('kernelXray.injTitle')));
    injHdr.appendChild(mk('span', 'om-kx-card-sub', tx('kernelXray.injSummary', {
      tok: fmtTok(snap.injections.totalTokens),
      count: snap.injections.items.length
    })));
    injCard.appendChild(injHdr);

    const injKindLabels = {
      rules: tx('kernelXray.injRules'),
      memory: tx('kernelXray.injMemory'),
      skills: tx('kernelXray.injSkills'),
      ephemeral: tx('kernelXray.injEphemeral')
    };
    const catGrid = mk('div', 'om-kx-inj-cats');
    for (const kindKey of ['rules', 'memory', 'skills', 'ephemeral']) {
      const catEl = mk('div', 'om-kx-inj-cat');
      catEl.appendChild(mk('span', 'om-kx-inj-cat-lbl', injKindLabels[kindKey]));
      catEl.appendChild(mk('span', 'om-kx-inj-cat-val', fmtTok(snap.injections.breakdownByKind[kindKey] || 0)));
      catGrid.appendChild(catEl);
    }
    injCard.appendChild(catGrid);

    const injList = mk('div', 'om-kx-inj-list');
    if (snap.injections.items.length > 0) {
      for (const it of snap.injections.items.slice(0, 7)) {
        const rowEl = mk('div', 'om-kx-inj-row');
        rowEl.appendChild(mk('span', 'om-kx-inj-tag', injKindLabels[it.kind] || it.kind));
        const nm = mk('span', 'om-kx-inj-name', it.label);
        nm.title = it.label;
        rowEl.appendChild(nm);
        rowEl.appendChild(mk('span', 'om-kx-inj-tok', `${fmtTok(it.tokens)} (${it.pct}%)`));
        injList.appendChild(rowEl);
      }
    } else {
      injList.appendChild(mk('div', 'om-kx-card-sub', tx('kernelXray.injEmpty')));
    }
    injCard.appendChild(injList);
    grid.appendChild(injCard);

    const safetyCard = mk('div', 'om-kx-card');
    safetyCard.setAttribute('data-om-kx-safety', 'true');
    const safHdr = mk('div', 'om-kx-card-hdr');
    safHdr.appendChild(mk('span', 'om-kx-card-title', tx('kernelXray.safetyTitle')));
    safHdr.appendChild(mk('span', 'om-kx-card-sub', `${fmtDur(snap.safetyAudit.totalSafetyMs)} (${snap.safetyAudit.ratioPct}%)`));
    safetyCard.appendChild(safHdr);

    const safSplit = mk('div', 'om-kx-safety-split');
    const localBox = mk('div', 'om-kx-safety-box is-local');
    localBox.setAttribute('data-om-kx-safety-local', 'true');
    localBox.appendChild(mk('div', 'om-kx-safety-title', tx('kernelXray.safetyLocalTitle')));
    localBox.appendChild(mk('div', 'om-kx-safety-metric', `${tx('kernelXray.safetyCountCalls', { n: snap.safetyAudit.localAllowlistCount })} · ${fmtDur(snap.safetyAudit.localAllowlistMs)}`));
    localBox.appendChild(mk('div', 'om-kx-safety-desc', `${tx('kernelXray.safetyAvg', { dur: fmtDur(snap.safetyAudit.localAvgMs) })} · ${tx('kernelXray.safetyLocalDesc')}`));
    safSplit.appendChild(localBox);

    const cloudBox = mk('div', 'om-kx-safety-box is-cloud');
    cloudBox.setAttribute('data-om-kx-safety-cloud', 'true');
    cloudBox.appendChild(mk('div', 'om-kx-safety-title', tx('kernelXray.safetyCloudTitle')));
    cloudBox.appendChild(mk('div', 'om-kx-safety-metric', `${tx('kernelXray.safetyCountCalls', { n: snap.safetyAudit.cloudReviewCount })} · ${fmtDur(snap.safetyAudit.cloudReviewMs)}`));
    cloudBox.appendChild(mk('div', 'om-kx-safety-desc', `${tx('kernelXray.safetyAvg', { dur: fmtDur(snap.safetyAudit.cloudAvgMs) })} · ${tx('kernelXray.safetyCloudDesc')}`));
    safSplit.appendChild(cloudBox);
    safetyCard.appendChild(safSplit);

    const subSigs = mk('div', 'om-kx-subsignals');
    const l2Row = mk('div', 'om-kx-subsig-row');
    l2Row.appendChild(mk('span', 'om-kx-card-sub', `L2 · ${tx('kernelXray.ctxPacked', { tok: fmtTok(snap.contextCache.packedTokens) })}`));
    l2Row.appendChild(mk('span', '', snap.contextCache.compactionTriggered
      ? `${tx('kernelXray.ctxCacheHit', { pct: snap.contextCache.cacheHitPct })} · ${tx('kernelXray.ctxCompacted', { tok: fmtTok(snap.contextCache.compactionFreedTokens) })}`
      : (snap.contextCache.cacheRebuildTokens > 0
        ? `${tx('kernelXray.ctxCacheHit', { pct: snap.contextCache.cacheHitPct })} · ${tx('kernelXray.ctxCacheRebuild', { tok: fmtTok(snap.contextCache.cacheRebuildTokens) })}`
        : `${tx('kernelXray.ctxCacheHit', { pct: snap.contextCache.cacheHitPct })} · ${tx('kernelXray.ctxNoCompact')}`)));
    subSigs.appendChild(l2Row);

    const l3Row = mk('div', 'om-kx-subsig-row');
    l3Row.appendChild(mk('span', 'om-kx-card-sub', `L3 · ${tx('kernelXray.waitTtft', { dur: fmtDur(snap.waitRateLimit.ttftMs) })}`));
    l3Row.appendChild(mk('span', '', snap.waitRateLimit.rateLimitActive
      ? tx('kernelXray.waitRateLimit', { dur: fmtDur(snap.waitRateLimit.rateLimitBackoffMs), n: snap.waitRateLimit.retryCount })
      : tx('kernelXray.waitClean')));
    subSigs.appendChild(l3Row);

    const l4Row = mk('div', 'om-kx-subsig-row');
    l4Row.appendChild(mk('span', 'om-kx-card-sub', `L4 · ${tx('kernelXray.streamEffort', { level: snap.streamSplit.thinkingEffort })} · ${tx('kernelXray.streamRate', { tps: snap.streamSplit.thinkingTps || snap.streamSplit.outputTps })}`));
    l4Row.appendChild(mk('span', '', tx('kernelXray.streamShare', { thinkPct: snap.streamSplit.thinkingSharePct, outPct: snap.streamSplit.outputSharePct })));
    subSigs.appendChild(l4Row);

    const stBar = mk('div', 'om-kx-stream-bar');
    if (snap.streamSplit.thinkingSharePct > 0) {
      const thSeg = mk('span', 'om-kx-ratio-seg');
      thSeg.style.width = `${snap.streamSplit.thinkingSharePct}%`;
      thSeg.style.backgroundColor = '#D56C9E';
      stBar.appendChild(thSeg);
    }
    if (snap.streamSplit.outputSharePct > 0) {
      const outSeg = mk('span', 'om-kx-ratio-seg');
      outSeg.style.width = `${snap.streamSplit.outputSharePct}%`;
      outSeg.style.backgroundColor = '#9B82E0';
      stBar.appendChild(outSeg);
    }
    subSigs.appendChild(stBar);
    safetyCard.appendChild(subSigs);
    grid.appendChild(safetyCard);
    frag.appendChild(grid);

    const stepsCard = mk('div', 'om-kx-card');
    stepsCard.setAttribute('data-om-kx-steps', 'true');
    const stHdr = mk('div', 'om-kx-card-hdr');
    stHdr.appendChild(mk('span', 'om-kx-card-title', tx('kernelXray.stepsTitle')));
    const rawSteps = Array.isArray(snap.atomicSteps) ? snap.atomicSteps : [];
    const shownSteps = st.selectedLayerCode === 'L5'
      ? rawSteps.filter((s) => s.safetyGate === 'cloud_review')
      : rawSteps;
    stHdr.appendChild(mk('span', 'om-kx-card-sub', tx('kernelXray.safetyCountCalls', { n: shownSteps.length })));
    stepsCard.appendChild(stHdr);

    if (shownSteps.length > 0) {
      const tblWrap = mk('div', 'om-kx-table-wrap');
      const tbl = mk('table', 'om-kx-table');
      const thead = doc.createElement('thead');
      const htr = doc.createElement('tr');
      for (const ck of ['kernelXray.colStep', 'kernelXray.colGate', 'kernelXray.colTool', 'kernelXray.colSafetyDur', 'kernelXray.colExecDur', 'kernelXray.colDelta', 'kernelXray.colStatus']) {
        htr.appendChild(mk('th', '', tx(ck)));
      }
      thead.appendChild(htr);
      tbl.appendChild(thead);

      const tbody = doc.createElement('tbody');
      for (const s of shownSteps) {
        const tr = doc.createElement('tr');
        tr.setAttribute('data-om-kx-step-row', s.id);
        tr.appendChild(mk('td', '', `S${s.stepIndex}`));
        const tdGate = doc.createElement('td');
        const isCloud = s.safetyGate === 'cloud_review';
        const gPill = mk('span', `om-kx-gate-pill${isCloud ? ' is-cloud' : ''}`, isCloud ? tx('kernelXray.safetyBadgeCloud') : tx('kernelXray.safetyBadgeLocal'));
        gPill.title = s.safetySource === 'measured' ? tx('kernelXray.safetyMeasured') : tx('kernelXray.safetyAttributed');
        tdGate.appendChild(gPill);
        tr.appendChild(tdGate);
        const tdTool = doc.createElement('td');
        tdTool.appendChild(mk('span', 'om-kx-step-tool-name', s.toolName));
        if (s.target && s.target !== s.toolName) {
          tdTool.appendChild(mk('span', 'om-kx-step-target-code', s.target));
        }
        tr.appendChild(tdTool);
        tr.appendChild(mk('td', '', fmtDur(s.safetyMs)));
        tr.appendChild(mk('td', '', fmtDur(s.durationMs)));
        tr.appendChild(mk('td', '', s.resultTokens > 0 ? `+${fmtTok(s.resultTokens)}` : '-'));
        const tdSt = doc.createElement('td');
        const stCls = s.status === 'running' ? ' is-running' : (s.status === 'error' ? ' is-error' : '');
        const stKey = s.status === 'running' ? 'kernelXray.statusRunning' : (s.status === 'error' ? 'kernelXray.statusError' : 'kernelXray.statusDone');
        tdSt.appendChild(mk('span', `om-kx-state-pill${stCls}`, tx(stKey)));
        tr.appendChild(tdSt);
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      tblWrap.appendChild(tbl);
      stepsCard.appendChild(tblWrap);
    } else {
      stepsCard.appendChild(mk('div', 'om-kx-card-sub', tx('kernelXray.stepsEmpty')));
    }

    const loopBar = mk('div', 'om-kx-loop-bar');
    loopBar.setAttribute('data-om-kx-loop', 'true');
    const lp = snap.loopSummary;
    const loopInfo = [
      tx('kernelXray.loopTitle'),
      tx('kernelXray.loopRounds', { n: lp.loopCount }),
      tx('kernelXray.loopAddedCtx', { tok: fmtTok(lp.toolReturnAddedTokens) }),
      lp.subagentTotal > 0
        ? tx('kernelXray.loopSubagents', { running: lp.subagentRunning, total: lp.subagentTotal })
        : tx('kernelXray.loopNoSubagents')
    ];
    loopBar.appendChild(mk('span', '', loopInfo.join(' · ')));

    if (lp.subagents && lp.subagents.length > 0) {
      const chips = mk('div', 'om-kx-subagent-chips');
      for (const ag of lp.subagents) {
        const chip = mk('span', 'om-kx-subagent-chip');
        const agStKey = ag.status === 'running' ? 'kernelXray.statusRunning' : (ag.status === 'error' ? 'kernelXray.statusError' : 'kernelXray.statusDone');
        chip.textContent = `${ag.role}${ag.model ? ` · ${ag.model}` : ''} · ${tx(agStKey)}`;
        chips.appendChild(chip);
      }
      loopBar.appendChild(chips);
    }
    stepsCard.appendChild(loopBar);
    frag.appendChild(stepsCard);
    xrayStage.replaceChildren(frag);
  }

  function buildRawTraceDataSignature(rawData, lang) {
    const src = rawData && typeof rawData === 'object' ? rawData : {};
    const tl = src.timeline || src.tl || src;
    const trace = src.executionTrace || tl?.executionTrace || null;
    const rawNodes = Array.isArray(trace?.nodes) ? trace.nodes : null;
    let h = 2166136261;
    let itemCount = 0;
    let firstId = '';
    let lastId = '';

    if (rawNodes && rawNodes.length > 0) {
      itemCount = rawNodes.length;
      const lastIdx = itemCount - 1;
      const f0 = rawNodes[0];
      const fLast = rawNodes[lastIdx];
      firstId = f0 && f0.id != null ? String(f0.id) : '0';
      lastId = fLast && fLast.id != null ? String(fLast.id) : String(lastIdx);
      for (let i = 0; i < itemCount; i += 1) {
        const n = rawNodes[i];
        if (!n) continue;
        const nid = n.id;
        const nst = n.status;
        const sum = n.summary;
        const args = n.argsSummary;
        const outs = n.outputSummary;
        const m1 = ((n.tokens | 0) ^ ((n.inputTokens | 0) << 1) ^ ((n.outputTokens | 0) << 2))
          ^ ((((n.durationSec || 0) * 1000) | 0) << 3)
          ^ (nst ? nst.charCodeAt(0) : 0);
        const m2 = (n.startMs | 0)
          ^ ((n.endMs | 0) << 1)
          ^ (nid ? (nid.length ^ (nid.charCodeAt(nid.length - 1) << 7)) : i)
          ^ (sum ? (sum.length ^ (sum.charCodeAt(0) << 11)) : 0)
          ^ (args ? (args.length << 4) : 0)
          ^ (outs ? (outs.length << 8) : 0);
        h = Math.imul(h ^ m1, 16777619) >>> 0;
        h = Math.imul(h ^ m2, 16777619) >>> 0;
      }
    } else if (Array.isArray(tl?.turns) && tl.turns.length > 0) {
      const turns = tl.turns;
      for (let t = 0; t < turns.length; t += 1) {
        const tr = turns[t];
        if (!tr) continue;
        h = Math.imul(h ^ (tr.turnIndex | 0), 16777619) >>> 0;
        const calls = Array.isArray(tr.calls) ? tr.calls : [];
        itemCount += calls.length;
        for (let c = 0; c < calls.length; c += 1) {
          const call = calls[c];
          if (!call) continue;
          const cid = call.callId || call.stepIndex || c;
          if (!firstId) firstId = String(cid);
          lastId = String(cid);
          h = Math.imul(h ^ ((call.totalTokens | 0) ^ (call.inputTokens | 0) ^ ((call.outputTokens | 0) << 1)), 16777619) >>> 0;
          h = Math.imul(h ^ (Math.round((call.durationSec || call.durationMs || 0) * 1000) | 0) ^ ((call.endedAtMs || call.timestamp || 0) | 0), 16777619) >>> 0;
        }
      }
    } else {
      const rawReqs = Array.isArray(src.requests) ? src.requests
        : (Array.isArray(src.sessionCalls) ? src.sessionCalls
          : (Array.isArray(src.calls) ? src.calls
            : (Array.isArray(tl?.calls) ? tl.calls : [])));
      itemCount = rawReqs.length;
      for (let i = 0; i < itemCount; i += 1) {
        const c = rawReqs[i];
        if (!c) continue;
        const cid = c.callId || c.id || i;
        if (i === 0) firstId = String(cid);
        if (i === itemCount - 1) lastId = String(cid);
        h = Math.imul(h ^ ((c.totalTokens | 0) ^ (c.inputTokens | 0) ^ ((c.outputTokens | 0) << 1)), 16777619) >>> 0;
        h = Math.imul(h ^ (Math.round((c.durationSec || c.durationMs || 0) * 1000) | 0) ^ ((c.endedAtMs || c.timestamp || 0) | 0), 16777619) >>> 0;
      }
    }

    const rawChangeEvents = Array.isArray(src.contextChangeEvents)
      ? src.contextChangeEvents
      : (Array.isArray(tl?.contextChangeEvents) ? tl.contextChangeEvents : []);
    for (let i = 0; i < rawChangeEvents.length; i += 1) {
      const ev = rawChangeEvents[i];
      if (!ev) continue;
      const tp = ev.type || ev.kind || '';
      if (tp) h = Math.imul(h ^ tp.charCodeAt(0) ^ (tp.length << 8), 16777619) >>> 0;
      h = Math.imul(h ^ ((ev.timestamp || ev.at || 0) | 0) ^ ((ev.freedTokens || 0) | 0), 16777619) >>> 0;
    }
    const extraFiles = Array.isArray(src.fileActivities) ? src.fileActivities : (Array.isArray(tl?.fileActivities) ? tl.fileActivities : []);
    const extraCmds = Array.isArray(src.commandActivities) ? src.commandActivities : (Array.isArray(tl?.commandActivities) ? tl.commandActivities : []);
    const theme = st.opts?.theme || 'dark';
    const sessKey = resolveTraceSessionKey(src);
    const totalSpan = Math.round((Number(trace?.totalSpanSec) || 0) * 100);
    const baseSig = `${lang}|${theme}|${st.view}|${st.mode}|${sessKey}|${itemCount}|${firstId}|${lastId}|${totalSpan}|${rawChangeEvents.length}|${extraFiles.length}|${extraCmds.length}|h:${h.toString(36)}`;
    if (st.view === 'xray') {
      const kxApi = omTraceResolveKernelXray();
      if (kxApi && typeof kxApi.buildKernelXraySnapshot === 'function' && typeof kxApi.computeKernelXraySignature === 'function') {
        const snap = kxApi.buildKernelXraySnapshot(
          {
            ...src,
            lang,
            modelLabel: src.modelLabel || st.opts?.modelLabel || src.model || st.opts?.model || ''
          },
          st.opts?.liveSignal || src.liveSignal || null
        );
        return `${baseSig}|kx:${kxApi.computeKernelXraySignature(snap)}`;
      }
    }
    return baseSig;
  }

  function renderAll() {
    if (st.disposed) return;
    st.layoutCache.tlWrapW = 0;
    st.layoutCache.fgRect = null;
    const copy = getCopy();
    if (st.opts?.theme === 'light') root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');

    viewSwitch.setAttribute('aria-label', omTraceKxT(st.lang, 'kernelXray.viewSwitchAria'));
    const viewLabels = {
      timeline: omTraceKxT(st.lang, 'kernelXray.viewTimeline'),
      xray: omTraceKxT(st.lang, 'kernelXray.viewXray')
    };
    for (const [vk, btn] of viewButtons.entries()) {
      btn.textContent = viewLabels[vk];
      const act = st.view === vk;
      btn.classList.toggle('is-active', act);
      btn.setAttribute('aria-selected', act ? 'true' : 'false');
      btn.setAttribute('tabindex', act ? '0' : '-1');
    }
    syncViewSlider();
    if (win && typeof win.requestAnimationFrame === 'function' && doc.visibilityState !== 'hidden') {
      win.requestAnimationFrame(() => {
        if (st.disposed) return;
        syncViewSlider();
        if (!(st.layoutCache.tlWrapW > 0) && Number(tlCanvasWrap.clientWidth || 0) > 0 && st.view === 'timeline') {
          st.bgDirty = true;
          syncZoomControls();
          paintMainCanvas(nowTime());
        }
      });
    }

    const isXray = st.view === 'xray';
    modesWrap.hidden = isXray;
    zoomCtrls.hidden = isXray;
    rightTools.hidden = isXray;
    stageShell.hidden = isXray;
    xrayStage.hidden = !isXray;

    if (isXray) {
      st.lastDataSig = buildRawTraceDataSignature(st.data, st.lang);
      renderXrayView();
      return;
    }
    st.renderCount += 1;

    const labels = {
      duration: copy.modeDuration,
      turn: copy.modeTurn,
      call: copy.modeCall,
      subcall: copy.modeSubcall
    };
    for (const [mk, btn] of modeButtons.entries()) {
      btn.textContent = labels[mk];
      const act = st.mode === mk;
      btn.classList.toggle('is-active', act);
      btn.setAttribute('aria-pressed', act ? 'true' : 'false');
    }
    searchInput.placeholder = copy.searchPlaceholder;
    searchInput.setAttribute('aria-label', copy.searchPlaceholder);

    const prevTotalMs = st.fusion?.totalMs || 0;
    const norm = omTraceExtractNormalized(st.data);
    st.totalSpanSec = norm.totalSpanSec;
    st.lastDataSig = buildRawTraceDataSignature(st.data, st.lang);
    st.fusion = omTraceBuildFusionModel(st.data, norm, copy);
    if (!prevTotalMs || st.viewEndMs <= st.viewStartMs || (st.viewStartMs === 0 && Math.abs(st.viewEndMs - prevTotalMs) < 2)) {
      st.viewStartMs = 0;
      st.viewEndMs = getTotalMs();
      st.targetStartMs = 0;
      st.targetEndMs = getTotalMs();
    } else {
      st.viewEndMs = Math.min(getTotalMs(), Math.max(st.viewStartMs + getMinSpanMs(), st.viewEndMs));
    }

    const hasFusionData = (st.fusion?.events?.length || 0) > 0;
    turnBar.hidden = !hasFusionData;
    tlBoard.hidden = !hasFusionData;
    filterBar.hidden = !hasFusionData;
    analyticsBand.hidden = !hasFusionData;
    wbBar.hidden = !hasFusionData;
    treePane.hidden = !hasFusionData;
    if (!hasFusionData) milestonesRow.hidden = true;

    const q = st.query.trim().toLowerCase();
    st.filteredNodes = norm.nodes.filter((n) => {
      if (st.mode === 'subcall' && !n.isSubcall) return false;
      if (!q) return true;
      const hay = `${n.label || ''} ${n.summary || ''} ${n.argsSummary || ''} ${n.outputSummary || ''} ${n.modelLabel || ''} S${n.stepIndex ?? ''}`.toLowerCase();
      return hay.includes(q);
    });

    const baseNodes = st.filteredNodes;
    let inRangeIds = null;
    if (st.range) {
      let maxTurn = 1;
      for (let i = 0; i < baseNodes.length; i += 1) {
        const ti = Number(baseNodes[i].turnIndex || 1);
        if (Number.isFinite(ti) && ti > maxTurn) maxTurn = ti;
      }
      inRangeIds = new Set();
      baseNodes.forEach((n, i) => {
        const span = omTraceNodeRatioSpan(n, i, baseNodes.length, maxTurn, st.totalSpanSec, st.mode);
        if (omTraceNodeInRange(span, st.range)) inRangeIds.add(n.id);
      });
      st.filteredNodes = baseNodes.filter((n) => inRangeIds.has(n.id));
    }
    const lo = st.range ? Math.min(st.range.r0, st.range.r1) : 0;
    const hi = st.range ? Math.max(st.range.r0, st.range.r1) : 0;
    rangeChip.hidden = !st.range;
    rangeClearBtn.hidden = !st.range;
    rangeClearBtn.textContent = copy.rangeClear;
    if (st.range) {
      rangeChip.textContent = st.mode === 'duration'
        ? `${copy.rangeLabel} ${omTraceFormatDur(lo * st.totalSpanSec)} – ${omTraceFormatDur(hi * st.totalSpanSec)}`
        : `${copy.rangeLabel} ${Math.round(lo * 100)}% – ${Math.round(hi * 100)}%`;
    }
    swimWrap.setAttribute('title', copy.rangeHint);
    countEl.textContent = `${st.filteredNodes.length} / ${norm.nodes.length} ${copy.countSuffix}`;

    syncToolbarStaticCopy();
    renderLaneHeaders();
    renderSwimlane(baseNodes, st.totalSpanSec, copy, inRangeIds);
    if (hasFusionData) {
      syncFusionViews();
    } else {
      renderVisibleRows();
      renderDrawer();
    }
  }

  function setActive(active) {
    st.active = Boolean(active);
    if (!st.active) {
      if (st.rafId != null) { win?.cancelAnimationFrame?.(st.rafId); st.rafId = null; }
      if (st.tlRafId != null) { win?.cancelAnimationFrame?.(st.tlRafId); st.tlRafId = null; }
      if (st.wfRafId != null) { win?.cancelAnimationFrame?.(st.wfRafId); st.wfRafId = null; }
      if (st.fgHoverRafId != null) { win?.cancelAnimationFrame?.(st.fgHoverRafId); st.fgHoverRafId = null; }
      if (st.wfHoverRafId != null) { win?.cancelAnimationFrame?.(st.wfHoverRafId); st.wfHoverRafId = null; }
      st.fgHoverPending = null;
      st.wfHoverPending = null;
      cancelBrush();
    } else if (!st.disposed) {
      invalidateLayoutCache();
      if (isTraceContainerHidden()) {
        st.pendingRenderOnVisible = true;
        st.hiddenSkipCount += 1;
        return;
      }
      st.pendingRenderOnVisible = false;
      renderAll();
    }
  }

  function setLang(nextLang) {
    const resolved = omTraceResolveLang(nextLang);
    st.lang = resolved;
    if (st.disposed) return;
    if (isTraceContainerHidden()) {
      st.pendingRenderOnVisible = true;
      st.hiddenSkipCount += 1;
      return;
    }
    st.pendingRenderOnVisible = false;
    renderAll();
  }

  function setView(nextView) {
    st.view = nextView === 'xray' ? 'xray' : 'timeline';
    if (st.disposed) return;
    if (isTraceContainerHidden()) {
      st.pendingRenderOnVisible = true;
      st.hiddenSkipCount += 1;
      return;
    }
    st.pendingRenderOnVisible = false;
    renderAll();
  }

  function update(nextData, nextOpts = {}) {
    if (st.disposed) return;
    const prevLang = st.lang;
    const prevTheme = st.opts?.theme || 'dark';
    const nextSessionKey = resolveTraceSessionKey(nextData);
    if (nextSessionKey && st.sessionKey && nextSessionKey !== st.sessionKey) {
      resetSessionTransientState();
      st.lastDataSig = '';
      st.fusion = null;
    }
    if (nextSessionKey) st.sessionKey = nextSessionKey;
    st.data = nextData;
    if (nextOpts && typeof nextOpts === 'object') {
      st.opts = { ...st.opts, ...nextOpts };
      if (nextOpts.lang) st.lang = omTraceResolveLang(nextOpts.lang);
      if (typeof nextOpts.active === 'boolean') st.active = nextOpts.active;
    }
    if (!st.active) return;
    if (nextOpts?.force !== true && isTraceContainerHidden()) {
      st.pendingRenderOnVisible = true;
      st.hiddenSkipCount += 1;
      return;
    }
    const needFlushPending = st.pendingRenderOnVisible;
    st.pendingRenderOnVisible = false;
    const nextTheme = st.opts?.theme || 'dark';
    if (nextOpts?.force !== true && !needFlushPending && st.lang === prevLang && nextTheme === prevTheme && st.lastDataSig) {
      const nextSig = buildRawTraceDataSignature(st.data, st.lang);
      if (nextSig === st.lastDataSig) {
        st.skipCount += 1;
        return;
      }
    }
    renderAll();
  }

  function cleanup() {
    if (st.disposed) return;
    st.disposed = true;
    st.active = false;
    if (st.rafId != null) { win?.cancelAnimationFrame?.(st.rafId); st.rafId = null; }
    if (st.brushRafId != null) { win?.cancelAnimationFrame?.(st.brushRafId); st.brushRafId = null; }
    if (st.resizeRafId != null) { win?.cancelAnimationFrame?.(st.resizeRafId); st.resizeRafId = null; }
    if (st.tlRafId != null) { win?.cancelAnimationFrame?.(st.tlRafId); st.tlRafId = null; }
    if (st.wfRafId != null) { win?.cancelAnimationFrame?.(st.wfRafId); st.wfRafId = null; }
    if (st.fgHoverRafId != null) { win?.cancelAnimationFrame?.(st.fgHoverRafId); st.fgHoverRafId = null; }
    if (st.wfHoverRafId != null) { win?.cancelAnimationFrame?.(st.wfHoverRafId); st.wfHoverRafId = null; }
    st.fgHoverPending = null;
    st.wfHoverPending = null;
    if (st.resizeObserver) {
      try { st.resizeObserver.disconnect(); } catch { }
      st.resizeObserver = null;
    }
    st.cachedSwimRect = null;
    invalidateLayoutCache();
    cancelBrush();
    syncWinDragListeners();
    win?.removeEventListener?.('keydown', onWinKeyDown);
    win?.removeEventListener?.('ag-timeline-prefs-change', onTimelinePrefsChange);
    try { doc.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
    scrollBox.removeEventListener('scroll', onScroll);
    wfScroll.removeEventListener('scroll', onWfScroll);
    wfTreeCol.removeEventListener('click', onWfTreeDelegatedClick);
    wfTreeCol.removeEventListener('pointerover', onWfTreeDelegatedOver);
    wfTreeCol.removeEventListener('pointerleave', onWfTreeDelegatedLeave);
    swimSvg.removeEventListener('mouseover', onSwimDelegatedOver);
    swimSvg.removeEventListener('mouseout', onSwimDelegatedOut);
    swimSvg.removeEventListener('click', onSwimDelegatedClick);
    itemsHost.removeEventListener('click', onItemsHostClick);
    itemsHost.removeEventListener('keydown', onItemsHostKeyDown);
    turnPillsWrap.removeEventListener('click', onTurnPillsClick);
    milestonesRow.removeEventListener('click', onMilestonesClick);
    filterPillsWrap.removeEventListener('click', onFilterPillsClick);
    analyticsBand.removeEventListener('click', onAnalyticsClick);
    resetSessionTransientState();
    st.fusion = null;
    st.filteredNodes = [];
    st.wfRows = [];
    st.wfLinks = [];
    st.data = null;
    st.G.pillBars = [];
    st.G.idToBarIdx.clear();
    st.G.tickBoxes = [];
    st.G.flagBoxes = [];
    st.G.turnClipBoxes = [];
    rulerTickPool.length = 0;
    rulerFlagPool.length = 0;
    lastRulerOverlaySig = '';
    tlRulerOverlay.replaceChildren();
    activeWfSelectedRowEl = null;
    try { fgCanvas.width = 0; fgCanvas.height = 0; } catch { }
    try { bgCanvas.width = 0; bgCanvas.height = 0; } catch { }
    try { wfCanvas.width = 0; wfCanvas.height = 0; } catch { }
    if (containerEl.__omTraceCtrl === handle) {
      delete containerEl.__omTraceCtrl;
    }
  }

  const handle = {
    update,
    setActive,
    setLang,
    setView,
    cleanup,
    destroy: cleanup,
    getState: () => ({
      lang: st.lang,
      view: st.view,
      selectedLayerCode: st.selectedLayerCode,
      lastXraySnapshot: st.lastXraySnapshot,
      mode: st.mode,
      query: st.query,
      active: st.active,
      totalCount: st.filteredNodes.length,
      expandedCount: st.expandedIds.size,
      renderCount: st.renderCount,
      xrayRenderCount: st.xrayRenderCount,
      skipCount: st.skipCount,
      hiddenSkipCount: st.hiddenSkipCount,
      pendingRenderOnVisible: Boolean(st.pendingRenderOnVisible),
      motionPaused: root.getAttribute('data-om-motion-paused') === 'true',
      zoom: Number(getZoomFactor().toFixed(2)),
      viewStartMs: st.viewStartMs,
      viewEndMs: st.viewEndMs,
      sel2DCount: st.sel2D ? st.sel2D.ids.size : 0,
      sel2DTracks: st.sel2D ? Array.from(st.sel2D.tracks) : [],
      selectedEventId: st.selectedEventId,
      activeTurnJump: st.activeTurnJump,
      activeMilestoneId: st.activeMilestoneId,
      drawerOpen: st.drawerOpen,
      drawerMode: st.drawerMode,
      snapEnabled: st.snapEnabled,
      secondClickDismiss: st.secondClickDismiss,
      causalLinksEnabled: st.causalLinksEnabled,
      wbLayout: st.wbLayout,
      catFilter: st.catFilter,
      onlyAnomalies: st.onlyAnomalies,
      focusedFilePath: st.focusedFilePath,
      turnsCount: st.fusion?.turns?.length || 0,
      eventsCount: st.fusion?.events?.length || 0,
      milestonesCount: st.fusion?.milestones?.length || 0,
      visibleTickCount: st.G.tickBoxes?.length || 0,
      placedFlagCount: st.G.flagBoxes?.length || 0,
      turnClipBoxes: (st.G.turnClipBoxes || []).map((c) => ({
        turn: c.turn,
        x: c.x,
        y: c.y,
        w: c.w,
        h: c.h,
        labelMode: c.labelMode,
        labelText: c.labelText,
        textPx: c.textPx,
        subText: c.subText,
        subTextPx: c.subTextPx,
        padLeft: c.padLeft,
        padRight: c.padRight,
        compactLabelMinPx: c.compactLabelMinPx,
        fullLabelMinPx: c.fullLabelMinPx
      })),
      waterfallRowCount: st.wfRows.length,
      waterfallLinkCount: st.wfLinks.length,
      waterfallLinks: st.wfLinks.slice()
    })
  };

  st.sessionKey = resolveTraceSessionKey(st.data);
  containerEl.__omTraceCtrl = handle;
  if (st.active && isTraceContainerHidden() && opts.force !== true) {
    st.pendingRenderOnVisible = true;
    st.hiddenSkipCount += 1;
  } else {
    renderAll();
  }
  return handle;
};
// @ag-ide-exclude-end:desktop-fullpage-timeline

if (typeof window !== 'undefined') {
  window.renderExecutionTraceInto = renderExecutionTraceInto;
}

function renderExecutionTraceWidget(tl) {
  const segWrap = el('ctx-trace-view-segs');
  const catWrap = el('ctx-trace-cat-filters');
  const badgeEl = el('ctx-trace-summary-badge');
  const svg = el('ctx-trace-gantt-svg');
  const streamEl = el('ctx-trace-stream-list');
  if (!svg || !streamEl) return;

  const mode = state.traceMode || 'duration';
  const catFilter = state.traceCatFilter || 'all';
  const query = String(state.traceSearchQuery || '').trim().toLowerCase();
  const secondClickDismiss = omTraceReadBoolPref(OM_TRACE_SECOND_CLICK_PREF_KEY, true);

  if (segWrap) {
    for (const b of Array.from(segWrap.querySelectorAll?.('[data-trace-mode]') || [])) {
      const act = b.getAttribute('data-trace-mode') === mode;
      b.classList?.toggle?.('active', act);
      b.setAttribute?.('aria-pressed', act ? 'true' : 'false');
    }
  }
  if (catWrap) {
    for (const b of Array.from(catWrap.querySelectorAll?.('[data-trace-cat]') || [])) {
      const act = b.getAttribute('data-trace-cat') === catFilter;
      b.classList?.toggle?.('active', act);
      b.setAttribute?.('aria-pressed', act ? 'true' : 'false');
    }
  }

  const trace = tl?.executionTrace || null;
  const rawNodes = Array.isArray(trace?.nodes) ? trace.nodes : [];

  const widgetLang = typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN';
  let wHash = 2166136261;
  let maxTurn = 1;
  const nodeIdxById = new Map();
  for (let i = 0; i < rawNodes.length; i += 1) {
    const rn = rawNodes[i];
    if (!rn) continue;
    nodeIdxById.set(rn.id, i);
    const ti = Number(rn.turnIndex || 1);
    if (Number.isFinite(ti) && ti > maxTurn) maxTurn = ti;
    wHash = omTraceFnv1aBoundStr(wHash, rn.id);
    wHash = omTraceFnv1aBoundStr(wHash, rn.status);
    wHash = omTraceFnv1aNum(wHash, rn.durationSec ?? 0);
    wHash = omTraceFnv1aNum(wHash, rn.tokens ?? 0);
  }
  const widgetSig = `${widgetLang}|${mode}|${catFilter}|${query}|${state.traceSelectedNodeId || ''}|${rawNodes.length}|${trace?.totalSpanSec || 0}|${wHash.toString(36)}`;
  if (streamEl.__agTraceWidgetSig === widgetSig && streamEl.children && streamEl.children.length > 0) {
    return;
  }
  streamEl.__agTraceWidgetSig = widgetSig;

  const filteredNodes = rawNodes.filter((n) => {
    if (!n) return false;
    if (catFilter !== 'all' && n.category !== catFilter) return false;
    if (!query) return true;
    const hay = `${n.label || ''} ${n.summary || ''} ${n.argsSummary || ''} ${n.modelLabel || ''} S${n.stepIndex ?? ''}`.toLowerCase();
    return hay.includes(query);
  });

  if (badgeEl) {
    const spanTxt = trace?.totalSpanSec ? ` · ${trace.totalSpanSec}s` : '';
    badgeEl.textContent = `${filteredNodes.length} / ${rawNodes.length}${spanTxt}`;
  }

  const width = 620;
  const laneH = 22;
  const padL = 74;
  const padR = 14;
  const padT = 8;
  const height = padT + TRACE_TRACK_DEFS.length * laneH + 8;
  const plotW = width - padL - padR;
  svg.setAttribute?.('viewBox', `0 0 ${width} ${height}`);

  const svgNodes = [];
  const ganttTracks = trace?.ganttTracks || {};
  const visibleNodeIds = new Set(filteredNodes.map((n) => n.id));
  const totalSpanSec = Math.max(0.5, Number(trace?.totalSpanSec || 1));
  const totalCallCount = Math.max(1, rawNodes.length);

  TRACE_TRACK_DEFS.forEach((tr, rowIdx) => {
    const cy = padT + rowIdx * laneH;
    const bgRect = createSvgEl('rect', {
      x: padL,
      y: cy + 2,
      width: plotW,
      height: laneH - 5,
      rx: 4,
      fill: 'rgba(148,163,184,0.08)'
    });
    if (bgRect) svgNodes.push(bgRect);

    const lbl = createSvgEl('text', {
      x: padL - 6,
      y: cy + 14,
      'text-anchor': 'end',
      fill: 'var(--ctx-ck-subtext, #8a8a94)',
      'font-size': '9.5'
    });
    if (lbl) {
      lbl.textContent = t(tr.labelKey);
      svgNodes.push(lbl);
    }

    const laneBars = Array.isArray(ganttTracks[tr.key]) ? ganttTracks[tr.key] : [];
    laneBars.forEach((bar, bIdx) => {
      if (!visibleNodeIds.has(bar.nodeId)) return;
      let bx = padL;
      let bw = 6;
      if (mode === 'turn') {
        const tIdx = Math.max(0, Number(bar.turnIndex || 1) - 1);
        const turnSlot = plotW / maxTurn;
        bx = padL + tIdx * turnSlot + 2;
        bw = Math.max(4, turnSlot - 4);
      } else if (mode === 'call') {
        const nodeIdx = nodeIdxById.has(bar.nodeId) ? nodeIdxById.get(bar.nodeId) : 0;
        const cSlot = plotW / totalCallCount;
        bx = padL + nodeIdx * cSlot;
        bw = Math.max(4, cSlot * 0.85);
      } else {
        const startRatio = Math.min(0.98, Math.max(0, Number(bar.startOffsetSec || 0) / totalSpanSec));
        const durRatio = Math.max(0.015, Math.min(1 - startRatio, Number(bar.durationSec || 0.25) / totalSpanSec));
        bx = padL + startRatio * plotW;
        bw = Math.max(4, durRatio * plotW);
      }

      const isErr = bar.status === 'error';
      const rect = createSvgEl('rect', {
        x: bx.toFixed(1),
        y: (cy + 4).toFixed(1),
        width: bw.toFixed(1),
        height: String(laneH - 9),
        rx: '3',
        fill: isErr ? 'var(--ag-viz-status-error, #C53030)' : tr.color,
        opacity: state.traceSelectedNodeId === bar.nodeId ? '1' : '0.82',
        stroke: state.traceSelectedNodeId === bar.nodeId ? '#FFFFFF' : 'none',
        'stroke-width': state.traceSelectedNodeId === bar.nodeId ? '1.2' : '0',
        style: 'cursor:pointer',
        'data-trace-node-id': bar.nodeId || `lane-${tr.key}-${bIdx}`
      });
      const tip = createSvgEl('title', {});
      if (tip) {
        tip.textContent = `${bar.label || ''} · S${bar.stepIndex ?? '?'} · ${bar.durationSec ?? 0}s · ${bar.summary || ''}`;
        rect?.appendChild?.(tip);
      }
      if (rect) {
        rect.addEventListener?.('click', () => {
          const isSame = state.traceSelectedNodeId === bar.nodeId;
          state.traceSelectedNodeId = (secondClickDismiss && isSame) ? null : bar.nodeId;
          renderExecutionTraceWidget(tl);
          if (state.traceSelectedNodeId != null) {
            const rowEl = omTraceFindByAttr(streamEl, 'data-trace-row-id', state.traceSelectedNodeId);
            rowEl?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
          }
        });
        svgNodes.push(rect);
      }
    });
  });

  if (typeof svg.replaceChildren === 'function') svg.replaceChildren(...svgNodes);
  else {
    svg.innerHTML = '';
    svgNodes.forEach((n) => svg.appendChild?.(n));
  }

  streamEl.replaceChildren();
  if (!filteredNodes.length) {
    const emptyEl = document.createElement('div');
    emptyEl.className = 'timeline-turn-meta';
    emptyEl.textContent = t('session.trace.empty');
    streamEl.appendChild(emptyEl);
    return;
  }

  for (const node of filteredNodes.slice(-140)) {
    const isSel = state.traceSelectedNodeId === node.id;
    const row = document.createElement('div');
    row.className = `ctx-trace-row${isSel ? ' is-active' : ''}`;
    row.setAttribute('data-trace-row-id', node.id);
    row.setAttribute('role', 'button');
    row.setAttribute('tabindex', '0');
    row.setAttribute('aria-expanded', isSel ? 'true' : 'false');

    const hdr = document.createElement('div');
    hdr.className = 'ctx-trace-row-hdr';
    const left = document.createElement('span');
    left.style.cssText = 'display:inline-flex;align-items:center;gap:6px;min-width:0;flex:1;';
    const dot = document.createElement('i');
    dot.className = 'key-seg-swatch';
    dot.style.background = node.status === 'error' ? 'var(--ag-viz-status-error, #C53030)' : (TRACE_CAT_COLORS[node.category] || 'var(--ag-viz-system-mid, #8693A8)');
    const stepTag = document.createElement('span');
    stepTag.className = 'ctx-ov-meta-pill';
    stepTag.textContent = node.stepIndex != null ? `S${node.stepIndex}` : '#';
    const lblSp = document.createElement('span');
    lblSp.style.cssText = 'font-weight:450;white-space:nowrap;';
    lblSp.textContent = node.label || node.category;
    const sumSp = document.createElement('span');
    sumSp.style.cssText = 'color:var(--ctx-ck-subtext);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    sumSp.textContent = node.summary || '';
    omTraceAppend(left, dot, stepTag, lblSp, sumSp);

    const right = document.createElement('span');
    right.style.cssText = 'display:inline-flex;align-items:center;gap:6px;flex-shrink:0;font-size:10px;color:var(--ctx-ck-subtext);';
    const metricParts = [];
    if (node.durationSec > 0) metricParts.push(`${node.durationSec}s`);
    if (node.tokens > 0) metricParts.push(`${short(node.tokens)} tok`);
    if (node.status === 'error') metricParts.push('ERR');
    right.textContent = metricParts.join(' · ') || '-';

    omTraceAppend(hdr, left, right);
    row.appendChild(hdr);

    if (isSel) {
      const det = document.createElement('div');
      det.className = 'ctx-trace-row-detail';
      const textWrap = document.createElement('div');
      textWrap.style.cssText = 'white-space:pre-wrap;word-break:break-word;margin-bottom:6px;';
      const chunks = [];
      if (node.argsSummary) chunks.push(`Args · ${node.argsSummary}`);
      if (node.outputSummary) chunks.push(`Out · ${node.outputSummary}`);
      if (!chunks.length && node.detail) chunks.push(node.detail);
      textWrap.textContent = chunks.join('\n\n') || node.summary || '-';
      det.appendChild(textWrap);

      if (node.stepIndex != null) {
        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'ctx-mini-link-btn';
        jumpBtn.textContent = `${t('session.trace.jumpInspector')} · S${node.stepIndex}`;
        jumpBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          if (typeof jumpToStepOrTurn === 'function') jumpToStepOrTurn({ stepIndex: node.stepIndex });
          if (typeof revealAndScrollToCockpitWidget === 'function') revealAndScrollToCockpitWidget('context-inspector', { flash: true });
        });
        det.appendChild(jumpBtn);
      }
      row.appendChild(det);
    }

    const toggleWidgetRow = () => {
      state.traceSelectedNodeId = (secondClickDismiss && isSel) ? null : node.id;
      renderExecutionTraceWidget(tl);
    };
    row.addEventListener('click', toggleWidgetRow);
    row.addEventListener('keydown', (ev) => {
      const k = String(ev?.key || '');
      if (k === 'Enter' || k === ' ') {
        ev.preventDefault?.();
        toggleWidgetRow();
      }
    });
    streamEl.appendChild(row);
  }
}

function initExecutionTraceControls() {
  const segWrap = el('ctx-trace-view-segs');
  if (segWrap && !segWrap._traceBound) {
    segWrap._traceBound = true;
    segWrap.addEventListener('click', (ev) => {
      const btn = ev?.target?.closest?.('[data-trace-mode]');
      if (!btn) return;
      state.traceMode = btn.getAttribute('data-trace-mode') || 'duration';
      renderExecutionTraceWidget(typeof resolveTrendTimelineSource === 'function' ? resolveTrendTimelineSource() : state.sessionTimeline);
    });
  }

  const catWrap = el('ctx-trace-cat-filters');
  if (catWrap && !catWrap._traceBound) {
    catWrap._traceBound = true;
    catWrap.addEventListener('click', (ev) => {
      const btn = ev?.target?.closest?.('[data-trace-cat]');
      if (!btn) return;
      const nextCat = btn.getAttribute('data-trace-cat') || 'all';
      const allowToggle = omTraceReadBoolPref(OM_TRACE_SECOND_CLICK_PREF_KEY, true);
      state.traceCatFilter = (allowToggle && nextCat !== 'all' && state.traceCatFilter === nextCat) ? 'all' : nextCat;
      renderExecutionTraceWidget(typeof resolveTrendTimelineSource === 'function' ? resolveTrendTimelineSource() : state.sessionTimeline);
    });
  }

  const searchInp = el('inp-trace-search');
  if (searchInp && !searchInp._traceBound) {
    searchInp._traceBound = true;
    searchInp.addEventListener('input', () => {
      state.traceSearchQuery = searchInp.value || '';
      renderExecutionTraceWidget(typeof resolveTrendTimelineSource === 'function' ? resolveTrendTimelineSource() : state.sessionTimeline);
    });
  }
}
