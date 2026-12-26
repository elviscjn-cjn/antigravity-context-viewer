const INSPECTOR_SOURCE_LABEL_KEYS = {
  builtin: 'session.inspector.sourceBuiltin',
  mcp: 'session.inspector.sourceMcp',
  skill: 'session.inspector.sourceSkill'
};

let inspectorCopyResetTimer = null;

const OM_CTX_STYLE_ID = 'ag-om-context-inspector-view-style';

const OM_CTX_CAT_META = [
  { key: 'system', color: 'var(--ag-viz-system-mid, #8693A8)' },
  { key: 'tools', color: 'var(--ag-viz-tool-defs-mid, #BA8A28)' },
  { key: 'user', color: 'var(--ag-viz-user-mid, #59A167)' },
  { key: 'injection', color: 'var(--ag-viz-injection-mid, #8A9947)' },
  { key: 'skills', color: 'var(--ag-viz-skills-mid, #B68B3C)' },
  { key: 'assistant', color: 'var(--ag-viz-output-mid, #9B82E0)' },
  { key: 'toolResults', color: 'var(--ag-viz-tool-mid, #BF8128)' }
];

const OM_CTX_I18N = {
  'zh-CN': {
    overviewTitle: '上下文统计',
    turns: '轮次',
    steps: '步数',
    skillsLoaded: '技能加载',
    modelReplies: '模型回复',
    ctxEvents: '上下文事件',
    evInject: '注入',
    evWrite: '写入',
    evCompact: '压缩',
    evRefresh: '刷新',
    ioTitle: '输入输出',
    ioUser: '用户',
    ioModel: '模型',
    ioBlocks: '内容块',
    toolsTitle: '工具调用',
    commandsTitle: '命令执行',
    othersLabel: '其它',
    mainAgent: '当前 Agent',
    subAgent: '子 Agent',
    pluginInfoTitle: '插件信息',
    pluginVersion: '版本',
    pluginBudget: '模型与预算',
    openBudget: '预算设置',
    openSettings: '打开插件设置',
    tokenStatsTitle: 'Token 统计',
    totalUsage: '总用量',
    cacheHit: '缓存命中',
    latencyStatsTitle: '耗时统计',
    activeTime: '活跃时长',
    outputSpeed: '输出速度',
    latWait: '模型等待',
    latGen: '模型输出',
    latTool: '工具执行',
    latUnavailable: '暂无可采集耗时明细',
    currentCtxTitle: '当前上下文',
    usedLabel: '上下文已用',
    timelineTitle: '上下文时间线',
    byStep: '按步',
    byTurn: '按轮',
    modeTotal: '总量',
    modeDelta: '增量',
    metricTokens: '上下文',
    metricDuration: '耗时',
    metricTps: '吞吐',
    zoomReset: '重置缩放',
    zoomHint: '滚轮缩放 / 0 复位 / +/- 步进',
    markCompact: '压缩',
    stepRealTitle: '官方分段',
    stepRealNoGroups: '该请求未记录分段构成',
    stepDetailTitle: '第 {turn} 轮 · 第 {step} 步',
    actualCtx: '实际上下文',
    outputTok: '输出',
    timestamp: '时间戳',
    userSummary: '用户输入',
    replySummary: '回复摘要',
    browserTitle: '上下文浏览器',
    currentReq: '当前请求构成',
    estTotal: '估算合计',
    actualTotal: '实际总量',
    itemsSuffix: '项',
    officialTitle: '官方真实分段',
    officialRows: '列表',
    officialTreemap: '方块图',
    officialShowMore: '显示更多',
    officialMerged: '已并入上方大类',
    eventsCardTitle: '上下文事件',
    filesCardTitle: '文件活动',
    filesSuffix: '个文件',
    filterAll: '全部',
    filterRead: '读取',
    filterWrite: '写入',
    filterSearch: '搜索',
    cmdCardTitle: '命令执行',
    cmdRuns: '执行次数',
    cmdTotalDur: '合计耗时',
    cmdFailed: '失败',
    cmdBackground: '后台',
    cmdPrograms: '高频程序',
    cmdSearchPlaceholder: '过滤命令或程序',
    cmdFilterFailed: '失败',
    cmdFilterSlow: '慢命令',
    cmdFilterBg: '后台',
    emptySection: '暂无记录',
    cats: {
      system: '系统提示词',
      tools: '工具定义',
      user: '用户消息',
      injection: '注入内容',
      skills: '技能注入',
      assistant: '助手消息',
      toolResults: '工具结果'
    }
  },
  'zh-TW': {
    overviewTitle: '上下文統計',
    turns: '輪次',
    steps: '步數',
    skillsLoaded: '技能載入',
    modelReplies: '模型回覆',
    ctxEvents: '上下文事件',
    evInject: '注入',
    evWrite: '寫入',
    evCompact: '壓縮',
    evRefresh: '重新整理',
    ioTitle: '輸入輸出',
    ioUser: '使用者',
    ioModel: '模型',
    ioBlocks: '內容區塊',
    toolsTitle: '工具呼叫',
    commandsTitle: '命令執行',
    othersLabel: '其他',
    mainAgent: '目前 Agent',
    subAgent: '子 Agent',
    pluginInfoTitle: '外掛資訊',
    pluginVersion: '版本',
    pluginBudget: '模型與預算',
    openBudget: '預算設定',
    openSettings: '開啟外掛設定',
    tokenStatsTitle: 'Token 統計',
    totalUsage: '總用量',
    cacheHit: '快取命中',
    latencyStatsTitle: '耗時統計',
    activeTime: '活躍時長',
    outputSpeed: '輸出速度',
    latWait: '模型等待',
    latGen: '模型輸出',
    latTool: '工具執行',
    latUnavailable: '暫無可採集耗時明細',
    currentCtxTitle: '目前上下文',
    usedLabel: '上下文已用',
    timelineTitle: '上下文時間線',
    byStep: '按步',
    byTurn: '按輪',
    modeTotal: '總量',
    modeDelta: '增量',
    metricTokens: '上下文',
    metricDuration: '耗時',
    metricTps: '吞吐',
    zoomReset: '重設縮放',
    zoomHint: '滾輪縮放 / 0 復位 / +/- 步進',
    markCompact: '壓縮',
    stepRealTitle: '官方分段',
    stepRealNoGroups: '此請求未記錄分段構成',
    stepDetailTitle: '第 {turn} 輪 · 第 {step} 步',
    actualCtx: '實際上下文',
    outputTok: '輸出',
    timestamp: '時間戳',
    userSummary: '使用者輸入',
    replySummary: '回覆摘要',
    browserTitle: '上下文瀏覽器',
    currentReq: '目前請求構成',
    estTotal: '估算合計',
    actualTotal: '實際總量',
    itemsSuffix: '項',
    officialTitle: '官方真實分段',
    officialRows: '列表',
    officialTreemap: '方塊圖',
    officialShowMore: '顯示更多',
    officialMerged: '已併入上方大類',
    eventsCardTitle: '上下文事件',
    filesCardTitle: '檔案活動',
    filesSuffix: '個檔案',
    filterAll: '全部',
    filterRead: '讀取',
    filterWrite: '寫入',
    filterSearch: '搜尋',
    cmdCardTitle: '命令執行',
    cmdRuns: '執行次數',
    cmdTotalDur: '合計耗時',
    cmdFailed: '失敗',
    cmdBackground: '背景',
    cmdPrograms: '高頻程式',
    cmdSearchPlaceholder: '過濾命令或程式',
    cmdFilterFailed: '失敗',
    cmdFilterSlow: '慢命令',
    cmdFilterBg: '背景',
    emptySection: '暫無記錄',
    cats: {
      system: '系統提示詞',
      tools: '工具定義',
      user: '使用者訊息',
      injection: '注入內容',
      skills: '技能注入',
      assistant: '助手訊息',
      toolResults: '工具結果'
    }
  },
  en: {
    overviewTitle: 'Context Summary',
    turns: 'Turns',
    steps: 'Steps',
    skillsLoaded: 'Skills Loaded',
    modelReplies: 'Model Replies',
    ctxEvents: 'Context Events',
    evInject: 'Inject',
    evWrite: 'Write',
    evCompact: 'Compact',
    evRefresh: 'Refresh',
    ioTitle: 'Input Output',
    ioUser: 'User',
    ioModel: 'Model',
    ioBlocks: 'Blocks',
    toolsTitle: 'Tool Calls',
    commandsTitle: 'Commands',
    othersLabel: 'Others',
    mainAgent: 'Main Agent',
    subAgent: 'Sub Agent',
    pluginInfoTitle: 'Plugin Info',
    pluginVersion: 'Version',
    pluginBudget: 'Model Budget',
    openBudget: 'Budget',
    openSettings: 'Open Settings',
    tokenStatsTitle: 'Token Breakdown',
    totalUsage: 'Total',
    cacheHit: 'Cache Hit',
    latencyStatsTitle: 'Latency Stats',
    activeTime: 'Active Time',
    outputSpeed: 'Speed',
    latWait: 'Model Wait',
    latGen: 'Model Output',
    latTool: 'Tool Exec',
    latUnavailable: 'No exported latency breakdown',
    currentCtxTitle: 'Current Context',
    usedLabel: 'Context Used',
    timelineTitle: 'Context Timeline',
    byStep: 'Step',
    byTurn: 'Turn',
    modeTotal: 'Total',
    modeDelta: 'Delta',
    metricTokens: 'Context',
    metricDuration: 'Latency',
    metricTps: 'Throughput',
    zoomReset: 'Reset zoom',
    zoomHint: 'Wheel to zoom / 0 resets / +/- step',
    markCompact: 'Compaction',
    stepRealTitle: 'Official mix',
    stepRealNoGroups: 'No segment breakdown recorded for this request',
    stepDetailTitle: 'Turn {turn} · Step {step}',
    actualCtx: 'Actual Context',
    outputTok: 'Output',
    timestamp: 'Time',
    userSummary: 'User Input',
    replySummary: 'Reply Summary',
    browserTitle: 'Context Browser',
    currentReq: 'Current Request Mix',
    estTotal: 'Estimated',
    actualTotal: 'Actual',
    itemsSuffix: 'items',
    officialTitle: 'Official Segments',
    officialRows: 'List',
    officialTreemap: 'Treemap',
    officialShowMore: 'Show more',
    officialMerged: 'Folded into categories above',
    eventsCardTitle: 'Context Events',
    filesCardTitle: 'File Activity',
    filesSuffix: 'files',
    filterAll: 'All',
    filterRead: 'Read',
    filterWrite: 'Write',
    filterSearch: 'Search',
    cmdCardTitle: 'Command Executions',
    cmdRuns: 'Runs',
    cmdTotalDur: 'Total Duration',
    cmdFailed: 'Failed',
    cmdBackground: 'Background',
    cmdPrograms: 'Top Programs',
    cmdSearchPlaceholder: 'Filter commands or programs',
    cmdFilterFailed: 'Failed',
    cmdFilterSlow: 'Slow',
    cmdFilterBg: 'Background',
    emptySection: 'No records yet',
    cats: {
      system: 'System Prompt',
      tools: 'Tool Definitions',
      user: 'User Messages',
      injection: 'Injected Content',
      skills: 'Skill Injections',
      assistant: 'Assistant Replies',
      toolResults: 'Tool Results'
    }
  }
};

function omCtxResolveLang(lang) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
    return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN'));
  }
  const raw = String(lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN') || 'zh-CN').toLowerCase();
  if (raw.includes('tw') || raw.includes('hk') || raw.includes('hant')) return 'zh-TW';
  if (raw.startsWith('en')) return 'en';
  return 'zh-CN';
}

function omCtxGetCopy(lang) {
  const norm = omCtxResolveLang(lang);
  if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
    return globalThis.__AG_LOCALIZE_DICT__(norm, OM_CTX_I18N, 'ctxInspector');
  }
  return OM_CTX_I18N[norm] || OM_CTX_I18N['zh-CN'];
}

function omCtxShort(n) {
  if (typeof short === 'function') return short(n);
  const v = Number(n || 0);
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}

function omCtxDur(sec) {
  const v = Number(sec || 0);
  if (!Number.isFinite(v) || v <= 0) return '0s';
  if (v < 1) return `${Math.round(v * 1000)}ms`;
  if (v < 60) return `${v.toFixed(v < 10 ? 1 : 0)}s`;
  const m = Math.floor(v / 60);
  const s = Math.round(v % 60);
  return s > 0 ? `${m}m${s}s` : `${m}m`;
}

function omCtxClock(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 946684800000) return '--:--:--';
  const d = new Date(n);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function omCtxEnsureStyles(containerEl) {
  if (!containerEl) return;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;
  const root = typeof containerEl.getRootNode === 'function' ? containerEl.getRootNode() : doc;
  const target = root && root.nodeType === 11 ? root : (doc.head || containerEl);
  if (!target || target.querySelector?.(`#${OM_CTX_STYLE_ID}`)) return;
  const st = doc.createElement('style');
  st.id = OM_CTX_STYLE_ID;
  st.setAttribute('data-om-view-style', 'context');
  st.textContent = `
    .om-ctx-scroll {
      --om-accent: var(--ag-host-accent, var(--primary, #3274f6));
      --om-bg: var(--ag-custom-panel-bg, var(--ag-host-bg, var(--ag-host-theme-bg, var(--ag-host-chat-bg, var(--background, #141416)))));
      --om-card: var(--ag-panel-card, var(--ag-host-card, var(--ag-host-surface, var(--card, rgba(255, 255, 255, 0.035)))));
      --om-surface: var(--ag-panel-surface, var(--ag-host-surface, var(--ag-host-card, rgba(148, 163, 184, 0.06))));
      --om-border: var(--ag-host-border, var(--border, rgba(148, 163, 184, 0.18)));
      --om-text: var(--ag-host-fg, var(--foreground, #ececef));
      --om-muted: var(--ag-host-fg-muted, var(--muted-foreground, color-mix(in srgb, var(--om-text) 72%, transparent)));
      container-type: inline-size;
      container-name: deck om-ctx;
      height: 100%;
      width: 100%;
      overflow-y: auto;
      overflow-x: hidden;
      box-sizing: border-box;
      padding: 12px 14px 28px;
      background: var(--om-bg);
      color: var(--om-text);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 12px;
      line-height: 1.45;
      text-rendering: optimizeLegibility;
      font-feature-settings: "cv02", "cv03", "cv04", "cv11", "ss01";
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .om-ctx-scroll{--om-mint:var(--ag-viz-cache-mid, #3E9E8F);--om-cache-write:var(--ag-viz-cache-write-mid, #C9973F);--om-blue:var(--ag-viz-fresh-mid, #5F8DE8);--om-gold:var(--ag-viz-tool-mid, #B9832F);font-size:12px;line-height:1.5;font-variant-numeric:tabular-nums}
    .om-ctx-scroll[data-theme=light]:not([data-panel-tone=dark]),.om-ctx-scroll[data-panel-tone=light]{--om-mint:var(--ag-viz-cache-strong, #23766C);--om-cache-write:var(--ag-viz-cache-write-strong, #9A6B16);--om-blue:var(--ag-viz-fresh-strong, #3B6FD8);--om-gold:var(--ag-viz-tool-strong, #946014);--om-bg:var(--ag-custom-panel-bg,var(--ag-host-bg,var(--ag-host-theme-bg,var(--ag-host-chat-bg,var(--background,#F2F2F4)))));--om-text:var(--ag-host-fg,var(--foreground,#111827));--om-muted:var(--ag-host-fg-muted,#4B5563);--om-card:var(--ag-panel-card,var(--ag-host-card,var(--ag-host-surface,var(--card,#FCFCFD))));--om-surface:var(--ag-panel-surface,var(--ag-host-surface,var(--ag-host-card,rgba(15,23,42,0.045))))}
    @media (prefers-reduced-motion: reduce){.om-ctx-scroll *{transition:none !important;animation:none !important}}
    .om-ctx-scroll *{box-sizing:border-box;min-width:0}
    .om-ctx-scroll>*{flex:none}
    .om-ctx-scroll button{cursor:pointer;font-family:inherit}
    .om-ctx-scroll button:focus-visible{outline:2px solid var(--om-blue);outline-offset:-2px}
    .om-beam,.om-split,.om-ctx-card,.om-audit{background:var(--om-card);border:1px solid var(--om-border);border-radius:12px}
    .om-beam{display:grid;grid-template-columns:auto 1fr minmax(124px,16%);gap:24px;align-items:center;padding:18px 20px;background:linear-gradient(112deg,color-mix(in srgb,var(--om-blue) 9%,transparent),transparent 60%),var(--om-card)}
    .om-ctx-subtle,.om-label small,.om-scale-key,.om-rates,.om-facts,.om-ctx-step-fields,.om-band,.om-audit{color:var(--om-muted);font-size:11.5px}
    .om-readout{font:16px Consolas,monospace;letter-spacing:-.04em;margin:4px 0 8px}
    .om-readout strong{font-size:29px;font-weight:450}
    .om-room,.om-window{font-size:11px;display:block}
    .om-room[data-alert=true],.om-notch{color:var(--om-gold)}
    .om-window[data-warm=true],.om-range{color:var(--om-mint)}
    .om-scale-key,.om-ctx-card-hdr,.om-ctx-step-fields,.om-band,.om-ctx-og-kid,.om-rates>div,.om-facts>div{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
    .om-scale-key{justify-content:flex-start;gap:4px 13px;padding-inline-end:32px}
    .om-scale,.om-ctx-segbar,.om-micro,.om-ctx-tbar-stack{display:flex;background:color-mix(in srgb,var(--om-muted) 14%,transparent);height:7px;position:relative;border-radius:2px}
    .om-scale{height:10px;margin-top:7px;direction:ltr}
    .om-scale[data-track=context]{margin-bottom:16px}
    .om-scale::after{content:'';position:absolute;inset:0;background:repeating-linear-gradient(90deg,transparent 0 calc(5% - 1px),var(--om-bg) calc(5% - 1px) 5%);opacity:.52}
    .om-line{position:absolute;left:97%;top:-21px;transform:translateX(-50%);font:11px Consolas,monospace;color:var(--om-gold)}
    .om-line::after{content:'';background:currentColor;width:1px;height:17px;display:block;margin:4px auto}
    .om-rates>div,.om-facts>div,.om-ctx-og-kid{padding:5px 0;border-bottom:1px solid var(--om-border)}
    .om-rates b,.om-facts b,.om-ctx-step-fields strong,.om-band b{color:var(--om-text)}
    .om-split,.om-ctx-row-4{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start}
    .om-split{grid-template-columns:47% 1fr;background:linear-gradient(90deg,var(--om-surface) 47%,transparent 47%),var(--om-card)}
    .om-ledger,.om-lens,.om-ctx-card{padding:16px}
    .om-lens,.om-ctx-step-detail{position:sticky;top:0;overflow-wrap:anywhere}
    .om-lens h3{font-size:15px;margin:14px 0 2px;color:var(--om-blue)}
    .om-lens pre,.om-ctx-step-box{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--om-surface);padding:14px;border-radius:7px;margin:12px 0 0}
    .om-lens pre{font:12px/1.7 Consolas,monospace;border-inline-start:2px solid var(--om-mint)}
    .om-ctx-card-title{font-size:14px;font-weight:450;letter-spacing:-.015em}
    .om-band{margin:16px 6px 6px;padding-bottom:5px;border-bottom:1px solid var(--om-border)}
    .om-load,.om-source,.om-pulse{width:100%;display:grid;align-items:center;gap:9px;background:none;border:0;border-radius:6px;color:inherit;font-size:12px;padding:7px 6px;text-align:start;font-variant-numeric:tabular-nums;transition:background-color 140ms ease,transform 120ms cubic-bezier(0.22,1,0.36,1),opacity 140ms ease}
    .om-load:active:not(:disabled),.om-source:active:not(:disabled),.om-pulse:active:not(:disabled),.om-ctx-seg-btn:active:not(:disabled){transform:scale(0.97)}
    .om-load{grid-template-columns:1.55fr 22px 1fr 66px}
    .om-source{grid-template-columns:1fr auto;padding-inline-start:24px;color:var(--om-muted);animation:omCtxDrillIn 160ms cubic-bezier(0.22,1,0.36,1) both}
    @keyframes omCtxDrillIn{from{opacity:0;transform:translate3d(0,-3px,0)}to{opacity:1;transform:translate3d(0,0,0)}}
    .om-lens pre,.om-ctx-step-box{max-width:100%;word-break:break-word}
    .om-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-split button b{text-align:end;font-weight:450}
    .om-split button:hover{background:var(--om-surface)}
    .om-split button[aria-pressed=true]{background:color-mix(in srgb,var(--om-blue) 14%,transparent);color:var(--om-text)}
    .om-matrix{background:none;border:none;gap:12px;grid-template-columns:56% 1fr}
    .om-ctx-timeline-chart{user-select:none;cursor:grab;touch-action:pan-y;margin-top:10px}
    .om-ctx-timeline-chart.is-dragging,.om-ctx-timeline-chart.is-dragging .om-pulse{cursor:grabbing}
    .om-pulse{grid-template-columns:68px 1fr auto 65px;min-height:var(--om-row,29px);padding-block:3px}
    .om-pulse:active{cursor:grabbing}
    .om-ctx-step-fields,.om-ctx-segbar,.om-ctx-step-real,.om-range:not(:empty){margin-top:12px}
    .om-audit{padding:10px 16px}
    .om-audit summary{cursor:pointer;word-spacing:2px;color:var(--om-text)}
    .om-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:2px 18px;margin:12px 0}
    .om-ctx-row-4{gap:12px}
    .om-ctx-list,.om-ctx-cmd-split{margin-top:10px}
    @container deck (max-width:780px){
      .om-beam{grid-template-columns:1fr auto;gap:12px}
      .om-ruler{grid-column:1/-1;grid-row:2}
      .om-split,.om-ctx-row-4{grid-template-columns:100%;background:var(--om-card)}
      .om-matrix{background:none}
      .om-lens,.om-ctx-step-detail{position:static}
    }
    @container deck (max-width:380px){
      .om-beam{grid-template-columns:100%}
      .om-rates{display:flex;gap:8px;flex-wrap:wrap}
      .om-load{grid-template-columns:1fr 20px 36px 56px}
      .om-pulse{grid-template-columns:56px 1fr auto 54px;font-size:11px}
    }
    .om-ctx-kpi-box {
      background: var(--om-surface);
      border: 1px solid var(--om-border);
      border-radius: 8px;
      padding: 8px 10px;
      min-width: 0;
    }
    .om-ctx-kpi-num {
      font-size: 17px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      color: var(--om-text);
      line-height: 1.2;
    }
    .om-ctx-kpi-lbl {
      font-size: 10.5px;
      color: var(--om-muted);
      margin-top: 2px;
    }
    .om-ctx-seg-group {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 999px;
      border: 1px solid var(--om-border);
      background: var(--ag-panel-inset, var(--om-surface));
    }
    .om-ctx-seg-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: var(--om-muted);
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 11.5px;
      cursor: pointer;
      transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
    }
    .om-ctx-seg-btn:hover {
      color: var(--om-text);
    }
    .om-ctx-seg-btn.is-active {
      background: var(--ag-panel-elevated, var(--ag-host-surface-elevated, color-mix(in srgb, var(--om-text) 14%, var(--om-bg))));
      color: var(--om-text);
      font-weight: 500;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
    }
    .om-pulse:focus-visible,
    .om-load:focus-visible,
    .om-source:focus-visible,
    .om-ctx-tbar:focus-visible,
    .om-ctx-btn:focus-visible,
    .om-ctx-seg-btn:focus-visible,
    .om-ctx-timeline-chart:focus-visible {
      outline: 1.5px solid var(--om-accent);
      outline-offset: 1px;
    }
    .om-ctx-list {
      display: flex;
      flex-direction: column;
      gap: 4px;

    }
    .om-ctx-list-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 8px;
      border-radius: 6px;
      background: var(--om-surface);
      font-size: 11.5px;
      min-width: 0;
    }
    .om-ctx-diff-add { color: var(--ag-viz-status-ok, #2F7A40); font-variant-numeric: tabular-nums; font-weight: 450; }
    .om-ctx-diff-del { color: var(--ag-viz-status-error, #C53030); font-variant-numeric: tabular-nums; font-weight: 450; }
    .om-ctx-cmd-split {
      display: grid;
      grid-template-columns: 260px minmax(0, 1fr);
      gap: 14px;
      min-width: 0;
    }
    @container deck (max-width: 680px) {
      .om-ctx-cmd-split { grid-template-columns: minmax(0, 1fr); }
    }
    .om-ctx-prog-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 11px;
    }
    .om-ctx-prog-track {
      flex: 1 1 auto;
      height: 6px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.16);
      overflow: hidden;
    }
    .om-ctx-prog-fill {
      display: block;
      height: 100%;
      border-radius: 999px;
      background: var(--om-accent);
    }
    .om-ctx-cmd-table {
      display: flex;
      flex-direction: column;
      gap: 3px;

      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 11px;
    }
    .om-ctx-cmd-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 8px;
      border-radius: 5px;
      background: var(--om-surface);
      min-width: 0;
    }
    .om-ctx-cmd-text {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .om-ctx-input {
      height: 26px;
      padding: 0 8px;
      border-radius: 6px;
      border: 1px solid var(--om-border);
      background: var(--om-surface);
      color: var(--om-text);
      font-size: 11.5px;
      outline: none;
      box-sizing: border-box;
    }
    .om-ctx-input:focus,
    .om-ctx-input:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--om-border);
    }
    .om-ctx-scroll[data-om-motion-paused="true"] *,
    .om-ctx-scroll[data-om-motion-paused="true"] *::before,
    .om-ctx-scroll[data-om-motion-paused="true"] *::after {
      animation-play-state: paused !important;
      transition: none !important;
    }
    @media (prefers-reduced-motion: reduce) {
      .om-ctx-scroll *, .om-ctx-scroll *::before, .om-ctx-scroll *::after {
        animation: none !important;
        transition: none !important;
      }
    }
  `;
  target.appendChild(st);
}

function omCtxNormalizeCategoryKey(rawKey) {
  const k = String(rawKey || '').toLowerCase();
  if (k === 'system' || k === 'systemprompt') return 'system';
  if (k === 'tools' || k === 'tooldefs' || k === 'tooldefinitions') return 'tools';
  if (k === 'user' || k === 'usermessages') return 'user';
  if (k === 'injection' || k === 'injected') return 'injection';
  if (k === 'skills' || k === 'skill') return 'skills';
  if (k === 'toolresults' || k === 'tool_result' || k === 'toolcalls') return 'toolResults';
  return 'assistant';
}

function omCtxResolveMetricsSpec() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.__AGMetricsSpec) {
      return globalThis.__AGMetricsSpec;
    }
  } catch { }
  try {
    if (typeof window !== 'undefined' && window.__AGMetricsSpec) {
      return window.__AGMetricsSpec;
    }
  } catch { }
  return null;
}

function omCtxToFiniteNonNeg(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function omCtxToPositive(v) {
  const n = omCtxToFiniteNonNeg(v);
  return n !== null && n > 0 ? n : null;
}

function omCtxResolveContextTokens(input = {}) {
  const spec = omCtxResolveMetricsSpec();
  if (spec && typeof spec.resolveSessionContextTokens === 'function') {
    return spec.resolveSessionContextTokens(input);
  }
  const src = input && typeof input === 'object' ? input : {};
  const latest = src.latest && typeof src.latest === 'object' ? src.latest : null;
  const dbContext = src.dbContext && typeof src.dbContext === 'object' ? src.dbContext : null;
  const dbContextView = src.dbContextView && typeof src.dbContextView === 'object' ? src.dbContextView : null;
  const rpDetail = src.rpDetail && typeof src.rpDetail === 'object' ? src.rpDetail : null;
  const hostUsage = src.hostContextWindowUsage && typeof src.hostContextWindowUsage === 'object' ? src.hostContextWindowUsage : null;
  const tokenUsage = src.tokenUsage && typeof src.tokenUsage === 'object' ? src.tokenUsage : null;
  const breakdown = src.breakdown && typeof src.breakdown === 'object' ? src.breakdown : null;

  const postCompactEst = omCtxToFiniteNonNeg(latest?.postCompactEstimate);
  const isPostCompact = Boolean(
    src.isPostCompactEstimate === true
    || rpDetail?.isPostCompactEstimate === true
    || (latest?.compacted === true && postCompactEst !== null)
  );

  const rawDbUsed = omCtxToFiniteNonNeg(dbContextView?.used ?? dbContext?.usedTokens ?? dbContext?.used);
  const rawDbGroups = Array.isArray(dbContextView?.groups)
    ? dbContextView.groups
    : (Array.isArray(dbContext?.groups) ? dbContext.groups : []);
  const dbGroupSum = rawDbGroups.length
    ? rawDbGroups.reduce((s, g) => s + (omCtxToFiniteNonNeg(g?.tokens) ?? 0), 0)
    : null;
  const dbReportedTotal = rawDbUsed ?? dbGroupSum;
  const rawDbMax = omCtxToPositive(dbContextView?.max ?? dbContext?.maxTokens ?? dbContext?.max);

  let usedTokens = null;
  let usedSource = 'unavailable';

  if (isPostCompact && postCompactEst !== null) {
    usedTokens = postCompactEst;
    usedSource = 'post_compact_estimate';
  } else if (isPostCompact && omCtxToFiniteNonNeg(rpDetail?.usedTokens) !== null) {
    usedTokens = omCtxToFiniteNonNeg(rpDetail.usedTokens);
    usedSource = 'post_compact_estimate';
  } else if (omCtxToFiniteNonNeg(latest?.actual) !== null) {
    usedTokens = omCtxToFiniteNonNeg(latest.actual);
    usedSource = 'reported';
  } else if (omCtxToFiniteNonNeg(rpDetail?.usedTokens) !== null) {
    usedTokens = omCtxToFiniteNonNeg(rpDetail.usedTokens);
    usedSource = rpDetail.usedSource || 'reported';
  } else if (rawDbUsed !== null) {
    usedTokens = rawDbUsed;
    usedSource = 'db';
  } else if (omCtxToFiniteNonNeg(hostUsage?.used) !== null) {
    usedTokens = omCtxToFiniteNonNeg(hostUsage.used);
    usedSource = 'host';
  } else if (postCompactEst !== null) {
    usedTokens = postCompactEst;
    usedSource = 'post_compact_estimate';
  } else if (omCtxToFiniteNonNeg(latest?.estimate) !== null) {
    usedTokens = omCtxToFiniteNonNeg(latest.estimate);
    usedSource = 'estimated';
  } else if (omCtxToFiniteNonNeg(tokenUsage?.used) !== null) {
    usedTokens = omCtxToFiniteNonNeg(tokenUsage.used);
    usedSource = 'reported';
  } else if (omCtxToFiniteNonNeg(src.contextUsed) !== null) {
    usedTokens = omCtxToFiniteNonNeg(src.contextUsed);
    usedSource = 'fallback';
  } else if (omCtxToFiniteNonNeg(breakdown?.actualTotal) !== null) {
    usedTokens = omCtxToFiniteNonNeg(breakdown.actualTotal);
    usedSource = 'breakdown';
  } else if (omCtxToFiniteNonNeg(src.estimatedSum) !== null) {
    usedTokens = omCtxToFiniteNonNeg(src.estimatedSum);
    usedSource = 'estimated';
  }

  const dbContextIsStalePreCompact = Boolean(
    isPostCompact
    && usedTokens !== null
    && dbReportedTotal !== null
    && dbReportedTotal > Math.max(usedTokens * 1.2, usedTokens + 15000)
  );

  const limitTokens = omCtxToPositive(
    latest?.budget
    ?? latest?.serviceLimit
    ?? rpDetail?.limitTokens
    ?? (dbContextIsStalePreCompact ? null : rawDbMax)
    ?? hostUsage?.limit
    ?? tokenUsage?.limit
    ?? src.contextBudget
    ?? src.windowTokens
    ?? rawDbMax
  );

  return {
    usedTokens,
    budgetTokens: limitTokens,
    limitTokens,
    usedSource,
    isPostCompact,
    dbContextIsStalePreCompact
  };
}

function omCtxComputeTurnCacheHitRate(rec) {
  const spec = omCtxResolveMetricsSpec();
  if (spec && typeof spec.computeTurnCacheHitRate === 'function') {
    return spec.computeTurnCacheHitRate(rec);
  }
  const r = rec && typeof rec === 'object' ? rec : null;
  if (!r) return { hasData: false, hitPct: null, totalInputTokens: null };
  const cacheWrite = omCtxToFiniteNonNeg(
    r.cacheWriteTokens
    ?? r.cacheCreationInputTokens
    ?? r.cacheCreationTokens
    ?? r.cacheWriteInputTokens
    ?? r.cache_creation_input_tokens
    ?? r.cache_creation_tokens
    ?? r.cache_write_tokens
    ?? r.cacheWrite
    ?? (typeof r.cacheCreationTokensIncluded === 'number' ? r.cacheCreationTokensIncluded : null)
  ) ?? 0;
  const cacheRead = omCtxToFiniteNonNeg(
    r.cacheReadTokens
    ?? r.cacheReadInputTokens
    ?? r.cache_read_input_tokens
    ?? r.cache_read_tokens
    ?? r.cachedContentTokenCount
    ?? r.cachedTokens
    ?? r.cacheTokens
    ?? r.cached
  ) ?? 0;
  const explicitUncached = omCtxToFiniteNonNeg(r.uncachedInputTokens);
  let freshIn;
  if (explicitUncached !== null) {
    freshIn = explicitUncached;
  } else {
    const rawIn = omCtxToFiniteNonNeg(r.inputTokens ?? r.freshInputTokens ?? r.input) ?? 0;
    if (r.inputIncludesCache === true) {
      const deductCw = r.cacheCreationTokensIncluded === false ? 0 : cacheWrite;
      freshIn = Math.max(0, rawIn - cacheRead - deductCw);
    } else if (r.cacheCreationTokensIncluded === true || r.freshInputIncludesCacheWrite === true) {
      freshIn = Math.max(0, rawIn - cacheWrite);
    } else if (
      typeof r.cacheCreationTokensIncluded === 'number'
      && Number.isFinite(r.cacheCreationTokensIncluded)
      && r.cacheCreationTokensIncluded > 0
    ) {
      freshIn = Math.max(0, rawIn - Math.min(cacheWrite, r.cacheCreationTokensIncluded));
    } else {
      freshIn = rawIn;
    }
  }
  const totalInput = freshIn + cacheWrite + cacheRead;
  if (!(totalInput > 0)) {
    return { hasData: false, hitPct: null, totalInputTokens: 0 };
  }
  const ratio = Math.max(0, Math.min(1, cacheRead / totalInput));
  return {
    hasData: true,
    hitPct: Math.round(ratio * 1000) / 10,
    totalInputTokens: totalInput
  };
}

function omCtxHashNum(hash, num) {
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

function omCtxHashStr(hash, val) {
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
  for (let i = 0; i < 40; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  for (let i = len - 24; i < len; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

const OM_CTX_SNAPSHOT_CACHE_MAX = 12;
const OM_CTX_SNAPSHOT_CACHE = new Map();

function omCtxSetBoundedCache(cacheMap, key, val, limit) {
  if (cacheMap.has(key)) {
    cacheMap.delete(key);
  }
  cacheMap.set(key, val);
  while (cacheMap.size > limit) {
    const oldestKey = cacheMap.keys().next().value;
    if (oldestKey === undefined) break;
    cacheMap.delete(oldestKey);
  }
}

function omCtxBuildRawSignature(data, opts = {}, lang = 'zh-CN') {
  const src = data && typeof data === 'object' ? data : {};
  const tl = src.timeline || src.tl || src;
  const latest = src.latest || tl?.latest || null;
  const breakdown = src.breakdown || tl?.breakdown || null;
  const dbCtx = src.dbContext || tl?.contextFromDb || tl?.dbContext || null;
  const totals = tl?.sessionTokenTotals || src.sessionTokenTotals || null;
  let h = 2166136261;

  h = omCtxHashStr(h, lang);
  h = omCtxHashStr(h, opts?.theme || 'dark');
  h = Math.imul(h ^ (opts?.stream ? 1 : 0), 16777619) >>> 0;
  h = omCtxHashStr(h, src.route || src.cascadeId || src.sessionId || '');
  h = omCtxHashStr(h, opts?.version || src.version || '');
  h = omCtxHashStr(h, opts?.modelLabel || src.modelLabel || latest?.modelLabel || '');
  h = Math.imul(h ^ ((src.contextUsed ?? -1) | 0) ^ (((src.contextBudget ?? -1) | 0) << 1) ^ ((src.windowTokens ?? -1) | 0) ^ (src.isPostCompactEstimate ? 1 : 0), 16777619) >>> 0;

  if (latest) {
    h = Math.imul(h ^ ((latest.actual ?? -1) | 0) ^ (((latest.estimate ?? -1) | 0) << 1) ^ ((latest.postCompactEstimate ?? -1) | 0), 16777619) >>> 0;
    h = Math.imul(h ^ (latest.compacted ? 1 : 0) ^ ((latest.budget ?? latest.serviceLimit ?? -1) | 0) ^ ((Math.round((latest.cacheHitPct ?? -1) * 10)) | 0) ^ ((Math.round((latest.streamingTps ?? latest.tps ?? -1) * 10)) | 0), 16777619) >>> 0;
    if (latest.timestamp != null) h = Math.imul(h ^ (typeof latest.timestamp === 'number' ? (latest.timestamp | 0) : omCtxHashStr(h, latest.timestamp)), 16777619) >>> 0;
  }

  if (totals) {
    h = Math.imul(h ^ ((totals.totalTokens ?? -1) | 0) ^ (((totals.inputTokens ?? -1) | 0) << 1) ^ ((totals.freshInputTokens ?? -1) | 0) ^ ((totals.uncachedInputTokens ?? -1) | 0), 16777619) >>> 0;
    const tcw = totals.cacheWriteTokens ?? totals.cacheCreationTokens ?? totals.cacheCreationInputTokens ?? -1;
    h = Math.imul(h ^ (tcw | 0) ^ (((totals.cacheReadTokens ?? -1) | 0) << 1) ^ ((totals.outputTokens ?? -1) | 0) ^ ((totals.inputIncludesCache ? 1 : 0) | (totals.freshInputIncludesCacheWrite ? 2 : 0) | (totals.cacheCreationTokensIncluded ? 4 : 0)), 16777619) >>> 0;
  }

  const turns = Array.isArray(tl?.turns) ? tl.turns : [];
  let callCount = 0;
  let lastStepIdx = -1;
  let lastCallTok = 0;
  if (turns.length > 0) {
    h = Math.imul(h ^ turns.length, 16777619) >>> 0;
    for (let t = 0; t < turns.length; t += 1) {
      const tr = turns[t];
      if (!tr) continue;
      const calls = Array.isArray(tr.calls) ? tr.calls : [];
      h = Math.imul(h ^ ((tr.turnIndex ?? t) | 0) ^ (calls.length << 8), 16777619) >>> 0;
      const pv = tr.preview;
      if (pv) h = Math.imul(h ^ pv.length ^ pv.charCodeAt(0) ^ (pv.charCodeAt(pv.length - 1) << 8), 16777619) >>> 0;
      for (let c = 0; c < calls.length; c += 1) {
        const call = calls[c];
        if (!call) continue;
        callCount += 1;
        const inp = (call.inputTokens ?? call.freshInputTokens ?? 0) | 0;
        const cw = (call.cacheWriteTokens ?? call.cacheCreationTokens ?? call.cacheCreationInputTokens ?? call.cacheWrite ?? 0) | 0;
        const cr = (call.cacheReadTokens ?? call.cacheTokens ?? 0) | 0;
        const out = (call.outputTokens ?? 0) | 0;
        lastStepIdx = (call.stepIndex ?? callCount) | 0;
        lastCallTok = inp + cw + cr + out;
        h = Math.imul(h ^ lastStepIdx ^ inp ^ (cw << 1), 16777619) >>> 0;
        h = Math.imul(h ^ cr ^ (out << 1) ^ ((Math.round((call.durationSec ?? call.durationMs ?? 0) * 100)) | 0), 16777619) >>> 0;
        const role = call.agentRole;
        if (role) h = Math.imul(h ^ role.charCodeAt(0), 16777619) >>> 0;
      }
    }
  } else if (Array.isArray(src.calls)) {
    const calls = src.calls;
    callCount = calls.length;
    h = Math.imul(h ^ callCount, 16777619) >>> 0;
    for (let c = 0; c < callCount; c += 1) {
      const call = calls[c];
      if (!call) continue;
      const inp = (call.inputTokens ?? call.freshInputTokens ?? 0) | 0;
      const cw = (call.cacheWriteTokens ?? call.cacheCreationTokens ?? call.cacheCreationInputTokens ?? call.cacheWrite ?? 0) | 0;
      const cr = (call.cacheReadTokens ?? call.cacheTokens ?? 0) | 0;
      const out = (call.outputTokens ?? 0) | 0;
      lastStepIdx = (call.stepIndex ?? c) | 0;
      lastCallTok = inp + cw + cr + out;
      h = Math.imul(h ^ lastStepIdx ^ inp ^ (cw << 1) ^ cr ^ (out << 2), 16777619) >>> 0;
    }
  }

  const rawItems = Array.isArray(breakdown?.items) ? breakdown.items : [];
  h = Math.imul(h ^ rawItems.length, 16777619) >>> 0;
  for (let i = 0; i < rawItems.length; i += 1) {
    const it = rawItems[i];
    if (!it) continue;
    const ik = it.key;
    if (ik) h = Math.imul(h ^ ik.charCodeAt(0) ^ (ik.length << 8), 16777619) >>> 0;
    const cnt = it.count ?? (Array.isArray(it.entries) ? it.entries.length : 0);
    h = Math.imul(h ^ ((it.median ?? it.tokens ?? 0) | 0) ^ ((cnt | 0) << 1) ^ ((it.deltaTokens ?? 0) | 0), 16777619) >>> 0;
  }

  if (dbCtx) {
    h = Math.imul(h ^ ((dbCtx.usedTokens ?? dbCtx.used ?? -1) | 0) ^ (((dbCtx.maxTokens ?? dbCtx.max ?? -1) | 0) << 1), 16777619) >>> 0;
    const dGroups = Array.isArray(dbCtx.groups) ? dbCtx.groups : [];
    h = Math.imul(h ^ dGroups.length, 16777619) >>> 0;
    for (let i = 0; i < dGroups.length; i += 1) {
      const g = dGroups[i];
      if (!g) continue;
      const gk = g.key || g.label;
      if (gk) h = Math.imul(h ^ gk.charCodeAt(0) ^ (gk.length << 8), 16777619) >>> 0;
      h = Math.imul(h ^ ((g.tokens ?? 0) | 0) ^ ((Array.isArray(g.children) ? g.children.length : 0) << 8), 16777619) >>> 0;
    }
  }

  const events = Array.isArray(tl?.contextChangeEvents) ? tl.contextChangeEvents : (Array.isArray(src.contextChangeEvents) ? src.contextChangeEvents : []);
  const files = Array.isArray(tl?.fileActivities) ? tl.fileActivities : (Array.isArray(src.fileActivities) ? src.fileActivities : []);
  const commands = Array.isArray(tl?.commandExecutions) ? tl.commandExecutions : (Array.isArray(src.commandExecutions) ? src.commandExecutions : []);
  const traceNodes = Array.isArray(tl?.executionTrace?.nodes) ? tl.executionTrace.nodes : [];
  const ctxByStep = Array.isArray(src.contextByStep) ? src.contextByStep : (Array.isArray(tl?.contextByStep) ? tl.contextByStep : []);

  h = Math.imul(h ^ events.length ^ (files.length << 8) ^ (commands.length << 16), 16777619) >>> 0;
  if (events.length > 0) {
    const le = events[events.length - 1];
    if (le?.type) h = Math.imul(h ^ le.type.charCodeAt(0) ^ ((le.stepIndex ?? -1) | 0), 16777619) >>> 0;
  }
  h = Math.imul(h ^ traceNodes.length ^ (ctxByStep.length << 12), 16777619) >>> 0;

  return `${lang}|${opts?.theme || 'dark'}|${opts?.stream ? 1 : 0}|${turns.length}|${callCount}|${lastStepIdx}|${lastCallTok}|${rawItems.length}|${events.length}|${files.length}|${commands.length}|${h.toString(36)}`;
}

function omCtxAggregateTurnSeries(stepPoints, events = []) {
  const list = Array.isArray(stepPoints) ? stepPoints : [];
  const evList = Array.isArray(events) ? events : [];
  const compactSteps = new Set();
  for (let i = 0; i < evList.length; i += 1) {
    const e = evList[i];
    if (e && e.type === 'compact' && e.stepIndex != null) compactSteps.add(e.stepIndex);
  }
  const byTurn = new Map();
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i];
    const prev = byTurn.get(p.turnIndex);
    const pStreamSec = p.tps > 0 ? p.outputTokens / p.tps : 0;
    const pMeasuredOut = p.tps > 0 ? p.outputTokens : 0;
    const isComp = Boolean(p.compacted || compactSteps.has(p.stepIndex));
    if (!prev) {
      const entry = {
        ...p,
        durationSec: p.durationSec || 0,
        outputTokens: p.outputTokens || 0,
        inputTokens: p.inputTokens || 0,
        cacheWriteTokens: p.cacheWriteTokens || 0,
        cacheReadTokens: p.cacheReadTokens || 0,
        tools: p.tools || 0,
        deltaTokens: p.deltaTokens || 0,
        streamSec: pStreamSec,
        measuredOut: pMeasuredOut,
        tps: pStreamSec ? pMeasuredOut / pStreamSec : null,
        compacted: isComp
      };
      entry.cacheHitPct = omCtxComputeTurnCacheHitRate({
        inputTokens: entry.inputTokens,
        cacheWriteTokens: entry.cacheWriteTokens,
        cacheReadTokens: entry.cacheReadTokens
      }).hitPct;
      byTurn.set(p.turnIndex, entry);
    } else {
      prev.idx = p.idx;
      prev.stepIndex = p.stepIndex;
      prev.actualTokens = p.actualTokens;
      prev.timestamp = p.timestamp;
      prev.userSummary = p.userSummary;
      prev.replySummary = p.replySummary;
      prev.ttftSec = p.ttftSec;
      prev.durationSec += p.durationSec || 0;
      prev.outputTokens += p.outputTokens || 0;
      prev.inputTokens += p.inputTokens || 0;
      prev.cacheWriteTokens += p.cacheWriteTokens || 0;
      prev.cacheReadTokens += p.cacheReadTokens || 0;
      prev.tools += p.tools || 0;
      prev.deltaTokens += p.deltaTokens || 0;
      prev.streamSec += pStreamSec;
      prev.measuredOut += pMeasuredOut;
      prev.tps = prev.streamSec ? prev.measuredOut / prev.streamSec : null;
      prev.cacheHitPct = omCtxComputeTurnCacheHitRate({
        inputTokens: prev.inputTokens,
        cacheWriteTokens: prev.cacheWriteTokens,
        cacheReadTokens: prev.cacheReadTokens
      }).hitPct;
      prev.compacted = prev.compacted || isComp;
      if (p.cacheBreakReason) prev.cacheBreakReason = p.cacheBreakReason;
    }
  }
  return Array.from(byTurn.values());
}

function omCtxResolveBreakdownModule() {
  try {
    if (typeof resolveCtxBreakdownModule === 'function') return resolveCtxBreakdownModule();
  } catch { }
  try {
    return (typeof window !== 'undefined' ? window.AGContextBreakdown : null) || null;
  } catch {
    return null;
  }
}

function omCtxSecondClickDismissEnabled() {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem('ag_second_click_toggle_dismiss_enabled') !== 'false';
  } catch {
    return true;
  }
}

function omCtxBuildSnapshot(data, opts = {}) {
  const src = data && typeof data === 'object' ? data : {};
  const tl = src.timeline || src.tl || src;
  const breakdown = src.breakdown || tl?.breakdown || null;
  const breakdownMod = omCtxResolveBreakdownModule();
  let dbContextView = null;
  try {
    if (breakdownMod && typeof breakdownMod.normalizeDbContext === 'function' && src.dbContext) {
      dbContextView = breakdownMod.normalizeDbContext(src.dbContext, opts.lang);
    }
  } catch {
    dbContextView = null;
  }
  const latest = src.latest || tl?.latest || null;
  const turns = Array.isArray(tl?.turns) ? tl.turns : [];
  const allCalls = turns.length
    ? turns.flatMap((tr, tIdx) => (Array.isArray(tr?.calls)
      ? tr.calls
        .filter(c => c && c.agentRole !== 'subagent')
        .map(c => ({ ...c, _turnNum: tr.turnIndex || tIdx + 1, _turnPreview: tr.preview || '' }))
      : []))
    : (Array.isArray(src.calls) ? src.calls.filter(c => c && c.agentRole !== 'subagent') : []);
  const events = Array.isArray(tl?.contextChangeEvents) ? tl.contextChangeEvents : (Array.isArray(src.contextChangeEvents) ? src.contextChangeEvents : []);
  const files = Array.isArray(tl?.fileActivities) ? tl.fileActivities : (Array.isArray(src.fileActivities) ? src.fileActivities : []);
  const fileSummary = tl?.fileActivitySummary || src.fileActivitySummary || {
    uniqueFiles: files.length,
    totalAddedLines: files.reduce((s, f) => s + Number(f?.addedLines || 0), 0),
    totalRemovedLines: files.reduce((s, f) => s + Number(f?.removedLines || 0), 0),
    readCount: files.filter(f => Number(f?.readCount || 0) > 0).length,
    writeCount: files.filter(f => Number(f?.writeCount || 0) > 0).length,
    searchCount: files.filter(f => Number(f?.searchCount || 0) > 0).length
  };
  const commands = Array.isArray(tl?.commandExecutions) ? tl.commandExecutions : (Array.isArray(src.commandExecutions) ? src.commandExecutions : []);
  const cmdSummary = tl?.commandSummary || src.commandSummary || {
    totalCount: commands.length,
    failedCount: commands.filter(c => c?.status === 'failed' || c?.status === 'error').length,
    slowCount: commands.filter(c => Boolean(c?.isSlow)).length,
    backgroundCount: commands.filter(c => Boolean(c?.isBackground)).length,
    topPrograms: []
  };

  const catBuckets = {};
  for (const m of OM_CTX_CAT_META) {
    catBuckets[m.key] = { key: m.key, color: m.color, tokens: 0, count: 0, deltaTokens: 0, entries: [] };
  }
  const rawItems = Array.isArray(breakdown?.items) ? breakdown.items : [];
  for (const it of rawItems) {
    if (!it) continue;
    const nk = omCtxNormalizeCategoryKey(it.key);
    const b = catBuckets[nk];
    b.tokens += Math.max(0, Number(it.median ?? it.tokens ?? 0));
    b.count += Math.max(0, Number(it.count ?? (Array.isArray(it.entries) ? it.entries.length : 0)));
    if (it.deltaTokens != null && Number.isFinite(Number(it.deltaTokens))) {
      b.deltaTokens += Number(it.deltaTokens);
    }
    if (Array.isArray(it.entries)) b.entries.push(...it.entries);
  }
  const categories = OM_CTX_CAT_META.map(m => catBuckets[m.key]);
  const estimatedSum = categories.reduce((s, c) => s + c.tokens, 0);

  const ctxTokens = omCtxResolveContextTokens({
    latest,
    dbContext: src.dbContext || tl?.contextFromDb || tl?.dbContext || null,
    dbContextView,
    breakdown,
    contextUsed: src.contextUsed,
    contextBudget: src.contextBudget,
    estimatedSum
  });
  const usedTokens = ctxTokens.usedTokens ?? 0;
  const budgetTokens = ctxTokens.budgetTokens ?? 0;

  const evCounts = { inject: 0, write: 0, compact: 0, refresh: 0 };
  for (const ev of events) {
    const tp = String(ev?.type || '').toLowerCase();
    if (tp.includes('inject')) evCounts.inject++;
    else if (tp.includes('write') || tp.includes('prune')) evCounts.write++;
    else if (tp.includes('compact')) evCounts.compact++;
    else evCounts.refresh++;
  }

  const toolMap = new Map();
  const traceNodes = Array.isArray(tl?.executionTrace?.nodes) ? tl.executionTrace.nodes : [];
  for (const n of traceNodes) {
    if (n && (n.category === 'tool' || n.subKind === 'tool_call')) {
      const tn = String(n.label || 'tool').trim();
      toolMap.set(tn, (toolMap.get(tn) || 0) + 1);
    }
  }
  const topTools = Array.from(toolMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const progMap = new Map();
  for (const c of commands) {
    const p = String(c?.program || c?.command?.split?.(/\s+/)?.[0] || 'cmd').trim();
    if (p) progMap.set(p, (progMap.get(p) || 0) + 1);
  }
  const topPrograms = Array.isArray(cmdSummary.topPrograms) && cmdSummary.topPrograms.length
    ? cmdSummary.topPrograms.slice().sort((a, b) => b.count - a.count)
    : Array.from(progMap.entries()).map(([program, count]) => ({ program, count })).sort((a, b) => b.count - a.count);

  const ciFiniteNumOrNull = (v) => {
    if (v === null || v === undefined || typeof v === 'boolean') return null;
    if (typeof v === 'string' && !v.trim()) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const ciExtractCacheWrite = (obj) => {
    const raw = obj?.cacheWriteTokens
      ?? obj?.cacheCreationTokens
      ?? obj?.cacheCreationInputTokens
      ?? obj?.cache_creation_input_tokens
      ?? obj?.cache_creation_tokens
      ?? obj?.cacheWriteInputTokens
      ?? obj?.cache_write_tokens
      ?? obj?.cacheWrite
      ?? (typeof obj?.cacheCreationTokensIncluded === 'number' ? obj.cacheCreationTokensIncluded : null)
      ?? null;
    const n = ciFiniteNumOrNull(raw);
    return n !== null ? Math.max(0, n) : 0;
  };
  const ciFiniteNonNeg = (v) => {
    const n = ciFiniteNumOrNull(v);
    return n !== null && n >= 0 ? n : 0;
  };
  const ciExtractCacheRead = (obj) => {
    const raw = obj?.cacheReadTokens
      ?? obj?.cacheReadInputTokens
      ?? obj?.cache_read_input_tokens
      ?? obj?.cache_read_tokens
      ?? obj?.cachedContentTokenCount
      ?? obj?.cachedTokens
      ?? obj?.cacheTokens
      ?? null;
    return ciFiniteNonNeg(raw);
  };
  const ciResolveNetFreshInput = (rawInput, rec, cw, cr) => {
    const explicitUncached = ciFiniteNumOrNull(rec?.uncachedInputTokens);
    if (explicitUncached !== null && explicitUncached >= 0) {
      return explicitUncached;
    }
    const baseInput = ciFiniteNonNeg(rawInput);
    if (rec?.inputIncludesCache === true) {
      const deductCw = rec?.cacheCreationTokensIncluded === false ? 0 : cw;
      return Math.max(0, baseInput - cr - deductCw);
    }
    if (rec?.cacheCreationTokensIncluded === true || rec?.freshInputIncludesCacheWrite === true) {
      return Math.max(0, baseInput - cw);
    }
    if (
      typeof rec?.cacheCreationTokensIncluded === 'number'
      && Number.isFinite(rec.cacheCreationTokensIncluded)
      && rec.cacheCreationTokensIncluded > 0
    ) {
      return Math.max(0, baseInput - Math.min(cw, rec.cacheCreationTokensIncluded));
    }
    return baseInput;
  };
  const ciResolveCallTokens = (c) => {
    const cw = ciExtractCacheWrite(c);
    const cr = ciExtractCacheRead(c);
    const netFreshInput = ciResolveNetFreshInput(c?.freshInputTokens ?? c?.inputTokens, c, cw, cr);
    const computedInput = netFreshInput + cw + cr;
    const explicitTotalInput = ciFiniteNumOrNull(c?.totalInputTokens);
    const actualTokens = explicitTotalInput !== null && explicitTotalInput >= 0
      ? explicitTotalInput
      : (computedInput || ciFiniteNonNeg(c?.totalTokens));
    return {
      netFreshInput,
      cacheWrite: cw,
      cacheRead: cr,
      actualTokens,
      outputTokens: ciFiniteNonNeg(c?.outputTokens)
    };
  };
  const usedTokensSafe = ciFiniteNonNeg(usedTokens);
  const budgetTokensSafe = ciFiniteNonNeg(budgetTokens);
  const callTokenParts = new Array(allCalls.length);
  let fallbackFreshIn = 0;
  let fallbackCacheWrite = 0;
  let fallbackCacheRead = 0;
  let fallbackOutputTok = 0;
  for (let i = 0; i < allCalls.length; i++) {
    const parts = ciResolveCallTokens(allCalls[i]);
    callTokenParts[i] = parts;
    fallbackFreshIn += parts.netFreshInput;
    fallbackCacheWrite += parts.cacheWrite;
    fallbackCacheRead += parts.cacheRead;
    fallbackOutputTok += parts.outputTokens;
  }
  const totals = tl?.sessionTokenTotals || src.sessionTokenTotals || {};
  const totalsCwRaw = totals.cacheWriteTokens
    ?? totals.cacheCreationTokens
    ?? totals.cacheCreationInputTokens
    ?? totals.cacheWriteInputTokens
    ?? totals.cache_creation_input_tokens
    ?? totals.cache_creation_tokens
    ?? totals.cacheWrite
    ?? (typeof totals.cacheCreationTokensIncluded === 'number' ? totals.cacheCreationTokensIncluded : null)
    ?? null;
  const totalsCwNum = ciFiniteNumOrNull(totalsCwRaw);
  const cacheWrite = totalsCwNum !== null && totalsCwNum >= 0
    ? totalsCwNum
    : fallbackCacheWrite;
  const toolsPerStep = new Map();
  for (const n of traceNodes) if (n?.category === 'tool') toolsPerStep.set(n.stepIndex,(toolsPerStep.get(n.stepIndex)||0)+1);
  const totalsCrNum = ciFiniteNumOrNull(totals.cacheReadTokens);
  const cacheRead = totalsCrNum !== null && totalsCrNum >= 0
    ? totalsCrNum
    : fallbackCacheRead;
  const totalsFreshNum = ciFiniteNumOrNull(totals.freshInputTokens);
  const totalsUncachedNum = ciFiniteNumOrNull(totals.uncachedInputTokens);
  const totalsInputNum = ciFiniteNumOrNull(totals.inputTokens);
  let freshIn;
  if (totalsFreshNum !== null && totalsFreshNum >= 0) {
    freshIn = (totals.freshInputIncludesCacheWrite === true || totals.cacheCreationTokensIncluded === true)
      ? Math.max(0, totalsFreshNum - cacheWrite)
      : totalsFreshNum;
  } else if (totalsUncachedNum !== null && totalsUncachedNum >= 0) {
    freshIn = totalsUncachedNum;
  } else if (totalsInputNum !== null && totalsInputNum >= 0) {
    freshIn = ciResolveNetFreshInput(totalsInputNum, totals, cacheWrite, cacheRead);
  } else {
    freshIn = fallbackFreshIn;
  }
  const totalsOutNum = ciFiniteNumOrNull(totals.outputTokens);
  const outputTok = totalsOutNum !== null && totalsOutNum >= 0
    ? totalsOutNum
    : fallbackOutputTok;
  const totalTok = Math.max(ciFiniteNonNeg(totals.totalTokens), freshIn + cacheWrite + cacheRead + outputTok, ciFiniteNonNeg(estimatedSum));
  const totalInputWithCache = freshIn + cacheWrite + cacheRead;
  const latestHitNum = ciFiniteNumOrNull(latest?.cacheHitPct);
  const cacheHitPct = totalInputWithCache > 0
    ? Math.round((cacheRead / totalInputWithCache) * 1000) / 10
    : (latestHitNum != null && latestHitNum >= 0 ? Math.min(100, latestHitNum) : null);

  let waitSec = 0;
  let genSec = 0;
  let toolSec = 0;
  let tpsSum = 0;
  let tpsCnt = 0;
  for (const c of allCalls) {
    const ttft = c?.ttftSec != null ? ciFiniteNonNeg(c.ttftSec) : ciFiniteNonNeg(c?.ttftMs) / 1000;
    const dur = c?.durationSec != null ? ciFiniteNonNeg(c.durationSec) : ciFiniteNonNeg(c?.durationMs) / 1000;
    const stream = c?.streamingSec != null ? ciFiniteNonNeg(c.streamingSec) : (dur > ttft ? dur - ttft : 0);
    if (ttft > 0) waitSec += ttft;
    if (stream > 0) genSec += stream;
    const tps = ciFiniteNonNeg(c?.streamingTps ?? c?.tps);
    if (tps > 0) { tpsSum += tps; tpsCnt++; }
  }
  for (const n of traceNodes) {
    const nd = ciFiniteNonNeg(n?.durationSec);
    if (n?.category === 'tool' && nd > 0) {
      toolSec += nd;
    }
  }
  const latestTps = ciFiniteNonNeg(latest?.streamingTps ?? latest?.tps);
  const avgTps = tpsCnt > 0 ? Math.round((tpsSum / tpsCnt) * 10) / 10 : (latestTps > 0 ? latestTps : null);

  const turnPreviewByIndex = new Map();
  for (const tr of turns) {
    if (tr && tr.turnIndex != null && !turnPreviewByIndex.has(tr.turnIndex)) {
      turnPreviewByIndex.set(tr.turnIndex, tr.preview || '');
    }
  }
  const stepPoints = allCalls.map((c, idx) => {
    const prevParts = idx > 0 ? callTokenParts[idx - 1] : null;
    const prevActual = prevParts ? prevParts.actualTokens : 0;
    const curParts = callTokenParts[idx];
    const curCw = curParts.cacheWrite;
    const curIn = curParts.netFreshInput;
    const curCr = curParts.cacheRead;
    const curActual = curParts.actualTokens;
    const stepCacheStat = omCtxComputeTurnCacheHitRate({
      inputTokens: curIn,
      cacheWriteTokens: curCw,
      cacheReadTokens: curCr
    });
    const stepDurSec = c.durationSec != null ? ciFiniteNonNeg(c.durationSec) : ciFiniteNonNeg(c.durationMs) / 1000;
    const stepTtftSec = c.ttftSec != null ? ciFiniteNonNeg(c.ttftSec) : ciFiniteNonNeg(c.ttftMs) / 1000;
    const stepTps = ciFiniteNonNeg(c.streamingTps ?? c.tps);
    const rawTurn = ciFiniteNumOrNull(c._turnNum ?? c.turnIndex);
    const rawStep = ciFiniteNumOrNull(c.stepIndex);
    return {
      idx, tools: toolsPerStep.get(c.stepIndex) || ciFiniteNonNeg(c.toolCount),
      cacheBreakReason: c.cacheBreakReason, compacted: c.compacted,
      turnIndex: rawTurn != null && rawTurn > 0 ? Math.round(rawTurn) : 1,
      stepIndex: rawStep != null && rawStep >= 0 ? Math.round(rawStep) : idx + 1,
      actualTokens: curActual,
      deltaTokens: curActual - prevActual,
      outputTokens: curParts.outputTokens,
      cacheHitPct: stepCacheStat.hitPct,
      timestamp: c.timestamp || c.endedAtMs || c.startedAtMs || null,
      userSummary: String(c._turnPreview || turnPreviewByIndex.get(c._turnNum) || ''),
      replySummary: String(c.responsePreview || c.summary || c.modelLabel || ''),
      inputTokens: curIn,
      cacheWriteTokens: curCw,
      cacheReadTokens: curCr,
      durationSec: stepDurSec > 0 ? stepDurSec : null,
      ttftSec: stepTtftSec > 0 ? stepTtftSec : null,
      tps: stepTps > 0 ? stepTps : null
    };
  });

  const subagentCount = Array.isArray(tl?.agentCollabHub?.subagents)
    ? tl.agentCollabHub.subagents.length
    : (Array.isArray(tl?.agentFleetSummary?.subagents) ? tl.agentFleetSummary.subagents.length : 0);

  let maxTurnIdx = 0;
  for (let i = 0; i < stepPoints.length; i++) {
    if (stepPoints[i].turnIndex > maxTurnIdx) maxTurnIdx = stepPoints[i].turnIndex;
  }

  return {
    turnsCount: turns.length || maxTurnIdx,
    stepsCount: stepPoints.length || traceNodes.length,
    skillsCount: catBuckets.skills.count,
    repliesCount: allCalls.length,
    userMsgCount: catBuckets.user.count || turns.length,
    modelBlocksCount: catBuckets.assistant.count || allCalls.length,
    evCounts,
    topTools,
    totalToolCalls: topTools.reduce((s, x) => s + x.count, 0),
    topPrograms,
    totalCommands: commands.length,
    subagentCount,
    version: String(opts.version || src.version || (typeof METER_DISPLAY_VERSION !== 'undefined' ? METER_DISPLAY_VERSION : '0.9.3')),
    modelLabel: String(opts.modelLabel || src.modelLabel || latest?.modelLabel || allCalls[allCalls.length - 1]?.modelLabel || '—'),
    usedTokens: usedTokensSafe,
    budgetTokens: budgetTokensSafe,
    isPostCompact: ctxTokens.isPostCompact,
    dbContextIsStalePreCompact: ctxTokens.dbContextIsStalePreCompact,
    estimatedSum: ciFiniteNonNeg(estimatedSum),
    categories,
    dbContextView,
    contextByStep: Array.isArray(src.contextByStep) ? src.contextByStep : (Array.isArray(tl?.contextByStep) ? tl.contextByStep : []),
    totalTok, cacheWrite,
    freshIn,
    cacheRead,
    outputTok,
    cacheHitPct,
    waitSec,
    genSec,
    toolSec,
    avgTps,
    stepPoints,
    events,
    files,
    fileSummary,
    commands,
    cmdSummary
  };
}

const OM_CTX_MINIMIZED_SCREEN_COORD = -30000;

function omCtxIsWindowHidden(docRef, winRef) {
  try {
    if (docRef && (docRef.hidden === true || docRef.visibilityState === 'hidden')) return true;
    const view = winRef || docRef?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (view) {
      for (const prop of ['screenX', 'screenY', 'screenLeft', 'screenTop']) {
        const raw = view[prop];
        if (raw !== undefined && raw !== null && raw !== '') {
          const num = Number(raw);
          if (Number.isFinite(num) && num <= OM_CTX_MINIMIZED_SCREEN_COORD) return true;
        }
      }
    }
  } catch { }
  return false;
}

function renderContextInspectorInto(containerEl, data, opts = {}) {
  if (!containerEl) return null;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return null;

  if (containerEl.__omCtxCtrl && typeof containerEl.__omCtxCtrl.update === 'function') {
    containerEl.__omCtxCtrl.update(data, opts);
    return containerEl.__omCtxCtrl;
  }

  omCtxEnsureStyles(containerEl);

  const win = opts.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
  const isHostHidden = () => omCtxIsWindowHidden(doc, win);

  const st = {
    lang: omCtxResolveLang(opts.lang),
    active: opts.active !== false,
    disposed: false,
    data: data || null,
    opts: { ...opts },
    timelineGroup: 'step',
    timelineMetric: 'total',
    timelineValueMetric: 'tokens',
    timelineZoom: 1,
    selectedStepIdx: null,
    stepSelectionDismissed: false,
    browserMode: 'total',
    brChildCap: 40,
    expandedCats: new Set(),
    expandedGroupKey: null,
    eventFilter: 'all',
    fileFilter: 'all',
    cmdFilter: 'all',
    cmdQuery: '',
    timer: null,
    updateTimerFn: null,
    pointerRafId: null,
    resizeObserver: null,
    pendingRenderOnVisible: false,
    _skipCount: 0,
    _hiddenSkipCount: 0,
    _lastRawSig: '',
    _lastUpdateSig: '',
    _lastSnap: null
  };

  const supportsBubbling = Boolean(
    doc?.__omBubbles === true
    || (typeof Element === 'function' && containerEl instanceof Element)
  );

  const scrollRoot = doc.createElement('div');
  scrollRoot.className = 'om-ctx-scroll';
  scrollRoot.setAttribute('data-om-session-view-body', 'context');
  scrollRoot.setAttribute('data-om-view-scroll', 'context');
  if (isHostHidden()) scrollRoot.setAttribute('data-om-motion-paused', 'true');
  containerEl.replaceChildren(scrollRoot);

  const stopCacheTimer = () => {
    if (st.timer) {
      clearInterval(st.timer);
      st.timer = null;
    }
  };

  const pauseForHiddenHost = () => {
    if (scrollRoot.getAttribute('data-om-motion-paused') !== 'true') {
      scrollRoot.setAttribute('data-om-motion-paused', 'true');
    }
    stopCacheTimer();
    if (st.pointerRafId != null) {
      win?.cancelAnimationFrame?.(st.pointerRafId);
      st.pointerRafId = null;
    }
  };

  const isInspectorNodeHidden = (el) => {
    if (!el) return false;
    if (el.isConnected === false) return true;
    if (el.hidden === true) return true;
    if (typeof el.hasAttribute === 'function'
      ? el.hasAttribute('hidden')
      : (el.getAttribute?.('hidden') !== null && el.getAttribute?.('hidden') !== undefined)) {
      return true;
    }
    if (String(el.getAttribute?.('aria-hidden') || '').trim().toLowerCase() === 'true') return true;
    if (String(el.style?.display || '').trim().toLowerCase() === 'none') return true;
    const cssText = typeof el.style?.cssText === 'string' ? el.style.cssText : '';
    if (cssText && /(?:^|;)\s*display\s*:\s*none\b/i.test(cssText)) return true;
    try {
      const cs = win?.getComputedStyle?.(el);
      if (cs && String(cs.display || '').trim().toLowerCase() === 'none') return true;
    } catch { }
    return false;
  };

  const isInspectorContainerVisible = () => {
    if (isHostHidden()) return false;
    const visited = new Set();
    const walkChain = (startEl) => {
      let cur = startEl;
      let depth = 0;
      while (cur && depth < 32 && !visited.has(cur)) {
        visited.add(cur);
        if (isInspectorNodeHidden(cur)) return false;
        if (cur.parentElement) {
          cur = cur.parentElement;
        } else {
          const root = typeof cur.getRootNode === 'function' ? cur.getRootNode() : null;
          cur = (root && root.host && root.host !== cur) ? root.host : null;
        }
        depth += 1;
      }
      return true;
    };
    if (!walkChain(scrollRoot)) return false;
    if (containerEl && !visited.has(containerEl) && !walkChain(containerEl)) return false;
    const rootNode = typeof scrollRoot.getRootNode === 'function'
      ? scrollRoot.getRootNode()
      : (typeof containerEl.getRootNode === 'function' ? containerEl.getRootNode() : null);
    const shadowHost = rootNode && rootNode.host ? rootNode.host : null;
    if (shadowHost && !visited.has(shadowHost) && !walkChain(shadowHost)) return false;
    return true;
  };

  const tickCacheTimer = () => {
    if (st.disposed || scrollRoot.isConnected === false) {
      cleanup();
      return;
    }
    if (isHostHidden()) {
      pauseForHiddenHost();
      return;
    }
    if (!isInspectorContainerVisible()) return;
    try { st.updateTimerFn?.(); } catch { }
  };

  const startCacheTimer = () => {
    stopCacheTimer();
    if (st.disposed || !st.active || isHostHidden() || scrollRoot.isConnected === false) return;
    if ((doc.defaultView || opts.window) && typeof st.updateTimerFn === 'function') {
      st.timer = setInterval(tickCacheTimer, 1000);
    }
  };

  const isContainerHiddenOrZeroSize = () => {
    if (isHostHidden()) return true;
    if (!isInspectorContainerVisible()) return true;
    if (typeof containerEl.getBoundingClientRect === 'function') {
      const rect = containerEl.getBoundingClientRect();
      if (rect && Number(rect.width) <= 0 && Number(rect.height) <= 0) return true;
    }
    return false;
  };

  const onVisibilityChange = () => {
    if (st.disposed) return;
    if (isContainerHiddenOrZeroSize()) {
      pauseForHiddenHost();
      return;
    }
    const wasPaused = scrollRoot.getAttribute('data-om-motion-paused') === 'true';
    if (wasPaused) scrollRoot.removeAttribute('data-om-motion-paused');
    if (st.pendingRenderOnVisible && st.active) {
      st.pendingRenderOnVisible = false;
      renderAll();
    } else if (st.active && (wasPaused || !st.timer)) {
      try { st.updateTimerFn?.(); } catch { }
      startCacheTimer();
    }
  };
  try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }
  try { win?.addEventListener?.('focus', onVisibilityChange); } catch { }
  try { win?.addEventListener?.('blur', onVisibilityChange); } catch { }
  try { win?.addEventListener?.('resize', onVisibilityChange); } catch { }

  const ResizeObsCtor = win?.ResizeObserver || (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);
  if (typeof ResizeObsCtor === 'function') {
    try {
      st.resizeObserver = new ResizeObsCtor((entries) => {
        if (st.disposed) return;
        const entryW = Number(entries?.[0]?.contentRect?.width || 0);
        const entryH = Number(entries?.[0]?.contentRect?.height || 0);
        if (st.pendingRenderOnVisible && st.active && !isHostHidden() && (entryW > 0 || entryH > 0 || !isContainerHiddenOrZeroSize())) {
          if (scrollRoot.getAttribute('data-om-motion-paused') === 'true') {
            scrollRoot.removeAttribute('data-om-motion-paused');
          }
          st.pendingRenderOnVisible = false;
          renderAll();
        }
      });
      st.resizeObserver.observe(containerEl);
    } catch {
      st.resizeObserver = null;
    }
  }

  function captureFocusSnapshot() {
    if (st._pendingFocusSeg) {
      const pending = st._pendingFocusSeg;
      st._pendingFocusSeg = null;
      return { kind: 'seg', group: pending.group, val: pending.val };
    }
    const rootNode = typeof scrollRoot.getRootNode === 'function' ? scrollRoot.getRootNode() : null;
    const activeEl = (rootNode && rootNode.activeElement) || doc.activeElement || null;
    if (!activeEl) return null;
    const isInside = typeof scrollRoot.contains === 'function' ? scrollRoot.contains(activeEl) : false;
    if (!isInside) return null;
    if (activeEl.getAttribute?.('data-om-ctx-cmd-search') === 'true') {
      return {
        kind: 'cmdSearch',
        selStart: typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null,
        selEnd: typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null
      };
    }
    const segGroup = activeEl.getAttribute?.('data-om-seg-group');
    const segVal = activeEl.getAttribute?.('data-om-seg-val');
    if (segGroup) {
      return { kind: 'seg', group: segGroup, val: segVal || '' };
    }
    const treeKey = activeEl.getAttribute?.('data-om-tree-key');
    if (treeKey) {
      return { kind: 'tree', key: treeKey };
    }
    const treemapKey = activeEl.getAttribute?.('data-om-treemap-key');
    if (treemapKey) {
      return { kind: 'treemap', key: treemapKey };
    }
    const ogKey = activeEl.getAttribute?.('data-om-og-key');
    if (ogKey) {
      return { kind: 'ogItem', key: ogKey };
    }
    return null;
  }

  function restoreFocusSnapshot(focusSnap) {
    if (!focusSnap || typeof scrollRoot.querySelector !== 'function') return;
    if (focusSnap.kind === 'cmdSearch') {
      const nextInp = scrollRoot.querySelector('[data-om-ctx-cmd-search="true"]');
      if (!nextInp) return;
      try { nextInp.focus?.({ preventScroll: true }); } catch { }
      if (focusSnap.selStart != null && focusSnap.selEnd != null && typeof nextInp.setSelectionRange === 'function') {
        const maxLen = String(nextInp.value || '').length;
        const s = Math.max(0, Math.min(maxLen, focusSnap.selStart));
        const e = Math.max(s, Math.min(maxLen, focusSnap.selEnd));
        try { nextInp.setSelectionRange(s, e); } catch { }
      }
      return;
    }
    if (focusSnap.kind === 'seg' && focusSnap.group) {
      const candidates = typeof scrollRoot.querySelectorAll === 'function'
        ? Array.from(scrollRoot.querySelectorAll(`[data-om-seg-group="${focusSnap.group}"]`))
        : [];
      const targetBtn = candidates.find((el) => el.getAttribute?.('data-om-seg-val') === focusSnap.val)
        || candidates.find((el) => el.getAttribute?.('aria-pressed') === 'true')
        || candidates[0];
      if (targetBtn) {
        try { targetBtn.focus?.({ preventScroll: true }); } catch { }
      }
      return;
    }
    if (focusSnap.kind === 'tree' && focusSnap.key) {
      const nodes = typeof scrollRoot.querySelectorAll === 'function'
        ? Array.from(scrollRoot.querySelectorAll('[data-om-tree-key]'))
        : [];
      const targetTree = nodes.find((el) => el.getAttribute?.('data-om-tree-key') === focusSnap.key);
      if (targetTree) {
        try { targetTree.focus?.({ preventScroll: true }); } catch { }
      }
      return;
    }
    if (focusSnap.kind === 'treemap' && focusSnap.key) {
      const cells = typeof scrollRoot.querySelectorAll === 'function'
        ? Array.from(scrollRoot.querySelectorAll('[data-om-treemap-key]'))
        : [];
      const targetCell = cells.find((el) => el.getAttribute?.('data-om-treemap-key') === focusSnap.key);
      if (targetCell) {
        try { targetCell.focus?.({ preventScroll: true }); } catch { }
      }
      return;
    }
    if (focusSnap.kind === 'ogItem' && focusSnap.key) {
      const ogItems = typeof scrollRoot.querySelectorAll === 'function'
        ? Array.from(scrollRoot.querySelectorAll('[data-om-og-key]'))
        : [];
      const targetOg = ogItems.find((el) => el.getAttribute?.('data-om-og-key') === focusSnap.key);
      if (targetOg) {
        try { targetOg.focus?.({ preventScroll: true }); } catch { }
      }
    }
  }

  function buildUpdateSignature(snap) {
    const lastPt = snap.stepPoints.length ? snap.stepPoints[snap.stepPoints.length - 1] : null;
    const catSig = Array.isArray(snap.categories)
      ? snap.categories.map((c) => `${c.key}:${c.tokens}:${c.count}`).join(',')
      : '';
    const dbView = snap.dbContextView;
    const dbSig = dbView
      ? `${dbView.total || 0}:${dbView.used || 0}:${Array.isArray(dbView.groups) ? dbView.groups.map((g) => `${g.key}=${g.tokens}`).join(',') : ''}`
      : '';
    return [
      st.lang,
      st.data?.route || '',
      st.opts?.theme || 'dark',
      st.opts?.stream ? '1' : '0',
      snap.version,
      snap.modelLabel,
      snap.usedTokens,
      snap.budgetTokens,
      snap.estimatedSum,
      snap.turnsCount,
      snap.stepsCount,
      snap.repliesCount,
      snap.totalTok,
      snap.freshIn,
      snap.cacheWrite,
      snap.cacheRead,
      snap.outputTok,
      snap.events.length,
      snap.files.length,
      snap.commands.length,
      lastPt ? `${lastPt.stepIndex}:${lastPt.actualTokens}:${lastPt.outputTokens}:${lastPt.timestamp || ''}` : '',
      catSig,
      dbSig
    ].join('|');
  }

  function renderAll(prebuiltSnap = null, prebuiltRawSig = '') {
    if (st.disposed) return;
    const focusSnap = captureFocusSnapshot();
    scrollRoot.setAttribute('data-theme', st.opts.theme || 'dark');
    const copy = { ...omCtxGetCopy(st.lang) };
    if (typeof t === 'function') Object.assign(copy, {
      headroom: t('deck.headroom'), ballast: t('deck.ballast'), live: t('deck.live'),
      ledger: t('deck.ledger'), lens: t('deck.lens'), stream: t('deck.stream')
    });
    const rawSig = prebuiltRawSig || omCtxBuildRawSignature(st.data, st.opts, st.lang);
    let snap = prebuiltSnap;
    if (!snap) {
      const cachedSnap = OM_CTX_SNAPSHOT_CACHE.get(rawSig);
      if (cachedSnap) {
        snap = cachedSnap;
      } else {
        snap = omCtxBuildSnapshot(st.data, st.opts);
        omCtxSetBoundedCache(OM_CTX_SNAPSHOT_CACHE, rawSig, snap, OM_CTX_SNAPSHOT_CACHE_MAX);
      }
    } else {
      omCtxSetBoundedCache(OM_CTX_SNAPSHOT_CACHE, rawSig, snap, OM_CTX_SNAPSHOT_CACHE_MAX);
    }
    st._lastSnap = snap;
    st._lastRawSig = rawSig;
    st._lastUpdateSig = buildUpdateSignature(snap);
    st._renderCount = (st._renderCount || 0) + 1;
    const prevScrollTop = scrollRoot.scrollTop;

    const frag = doc.createDocumentFragment();

    const mkSeg = (pairs, curVal, onPick, segGroupKey = '') => {
      const grp = doc.createElement('div');
      grp.className = 'om-ctx-seg-group';
      grp.setAttribute('role', 'group');
      const segBtns = [];
      for (const [val, txt] of pairs) {
        const b = doc.createElement('button');
        b.type = 'button';
        const isAct = curVal === val;
        b.className = `om-ctx-seg-btn${isAct ? ' is-active' : ''}`;
        b.setAttribute('aria-pressed', isAct ? 'true' : 'false');
        if (segGroupKey) {
          b.setAttribute('data-om-seg-group', segGroupKey);
          b.setAttribute('data-om-seg-val', String(val));
        }
        b.textContent = txt;
        b.addEventListener('click', () => {
          if (segGroupKey) st._pendingFocusSeg = { group: segGroupKey, val: String(val) };
          onPick(val);
        });
        b.addEventListener('keydown', (ev) => {
          const k = String(ev?.key || '');
          if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
          const idx = segBtns.indexOf(b);
          if (idx < 0 || segBtns.length < 2) return;
          ev.preventDefault?.();
          const nextIdx = k === 'Home' ? 0 : (k === 'End' ? segBtns.length - 1 : (idx + (k === 'ArrowRight' ? 1 : -1) + segBtns.length) % segBtns.length);
          const nextBtn = segBtns[nextIdx];
          if (nextBtn) {
            if (segGroupKey) {
              st._pendingFocusSeg = { group: segGroupKey, val: String(pairs[nextIdx]?.[0] ?? '') };
            }
            try { nextBtn.focus?.({ preventScroll: true }); } catch { }
            nextBtn.click?.();
          }
        });
        segBtns.push(b);
        grp.appendChild(b);
      }
      return grp;
    };
    const node = (tag, cls, text, parent) => {
      const n = doc.createElement(tag);
      n.className = cls;
      if (text != null) n.textContent = String(text);
      parent?.appendChild(n);
      return n;
    };
    const button = (parent, cls, title, fn) => {
      const b = node('button', cls, title, parent);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    };
    const tr = (key, fallback) => typeof t === 'function' ? t(key) : fallback;
    const exact = n => Number(n || 0).toLocaleString(st.lang);
    const rawDb = snap.dbContextView;
    const resolvedCtx = omCtxResolveContextTokens({
      latest: st.data?.latest || st.data?.timeline?.latest || st.data?.tl?.latest || null,
      dbContext: st.data?.dbContext || st.data?.timeline?.contextFromDb || st.data?.timeline?.dbContext || null,
      dbContextView: rawDb,
      contextUsed: snap.usedTokens,
      contextBudget: snap.budgetTokens
    });
    const db = resolvedCtx.dbContextIsStalePreCompact ? null : rawDb;
    const used = resolvedCtx.usedTokens ?? snap.usedTokens;
    const limit = resolvedCtx.budgetTokens ?? snap.budgetTokens;
    const pct = (v, base) => Math.min(100, Math.max(0, base ? 100 * v / base : 0));
    const groups = db?.groups?.length ? db.groups : snap.categories.filter(c => c.tokens || c.entries.length)
      .map(c => ({ ...c, displayLabel: copy.cats[c.key], children: c.entries }));
    const fixed = g => ['system','tools','plugins','mcp','rules','skills','subagents','injection'].includes(g.key);
    const sum = rows => rows.reduce((s, r) => s + r.tokens, 0);
    const base = groups.filter(fixed);
    const live = groups.filter(g => !fixed(g));
    const beam = node('section', 'om-beam', null, frag);
    beam.setAttribute('data-om-ctx-card', 'current-context');
    const dial = node('div', 'om-pressure', null, beam);
    node('span', 'om-ctx-subtle', snap.modelLabel + '  /  ' + copy.currentCtxTitle, dial);
    const readout = node('div', 'om-readout', null, dial);
    node('strong', '', omCtxShort(used), readout).title = exact(used);
    node('span', '', ' / ' + (limit ? omCtxShort(limit) : '—'), readout);
    const margin = Math.floor(limit * 0.97) - used;
    const room = node('span', 'om-room', copy.headroom + '  ' + (limit ? (margin < 0 ? '−' : '') + omCtxShort(Math.abs(margin)) : '—'), dial);
    room.setAttribute('data-alert', String(limit > 0 && margin <= 0));
    const timer = node('span', 'om-window', null, dial);
    const last = snap.stepPoints.at(-1)?.timestamp ?? st.data?.latest?.timestamp;
    const parsedTs = typeof last === 'number' ? last : (last ? Date.parse(String(last)) : NaN);
    const timestamp = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : null;
    const updateTimer = () => {
      if (st.disposed || scrollRoot.isConnected === false) {
        cleanup();
        return;
      }
      const elapsed = timestamp ? Math.floor((Date.now() - timestamp) / 1000) : NaN;
      const left = Number.isFinite(elapsed) && elapsed >= 0 ? Math.max(0, 300 - elapsed) : null;
      timer.textContent = 'Prompt Cache 5m  ≈ ' + (left == null ? '—' : Math.floor(left / 60) + ':' + String(left % 60).padStart(2,'0'));
      timer.setAttribute('data-warm', String(left > 0));
    };
    updateTimer();
    st.updateTimerFn = timestamp ? updateTimer : null;
    startCacheTimer();
    const ruler = node('div', 'om-ruler', null, beam);
    const track = (rows, total, pressure) => {
      const key = node('div', 'om-scale-key', null, ruler);
      const strip = node('div', 'om-scale', null, ruler);
      strip.setAttribute('data-track', pressure ? 'context' : 'cache');
      for (const [label, amount, color, segKey] of rows) {
        const entry = node('span', '', label + '  ', key);
        node('b', '', omCtxShort(amount), entry).style.color = color;
        const mark = node('i', '', null, strip);
        if (segKey) mark.setAttribute('data-track-seg', segKey);
        mark.style.width = pct(amount, total) + '%';
        mark.style.background = color;
        mark.title = entry.title = label + '  ' + exact(amount) + '  /  ' + pct(amount, total).toFixed(1) + '%';
      }
      if (pressure) node('b', 'om-line', '97%', strip);
    };
    const mint = 'var(--om-mint)', blue = 'var(--om-blue)', gold = 'var(--om-gold)';
    const writeTone = 'var(--ag-viz-cache-write-mid, var(--om-gold, #D49B35))';
    track([[(db ? '' : '≈ ') + copy.ballast, sum(base), blue], [copy.live, sum(live), mint]], limit, true);
    const cacheTrackRows = [
      [tr('fsp.tok.cache', copy.cacheHit), snap.cacheRead, mint, 'cache-read']
    ];
    if (snap.cacheWrite > 0) {
      cacheTrackRows.push([tr('fsp.tok.cacheWrite', copy.evWrite), snap.cacheWrite, writeTone, 'cache-write']);
    }
    cacheTrackRows.push(
      [tr('fsp.tok.fresh', copy.ioUser), snap.freshIn, blue, 'fresh'],
      [copy.outputTok, snap.outputTok, gold, 'output']
    );
    track(cacheTrackRows, snap.cacheRead + snap.cacheWrite + snap.freshIn + snap.outputTok, false);
    const stats = node('div', 'om-rates', null, beam);
    const delays = snap.stepPoints.map(p => p.ttftSec).filter(v => v > 0).sort((a,b) => a-b);
    const mid = Math.floor(delays.length / 2);
    const median = delays.length ? (delays[mid] + delays[Math.floor((delays.length-1)/2)]) / 2 : null;
    for (const [label, value] of [[copy.cacheHit,snap.cacheHitPct == null ? '—' : snap.cacheHitPct+'%'],
      ['tok/s', snap.avgTps ?? '—'], ['TTFT P50', median ? omCtxDur(median) : '—']]) {
      const line = node('div', '', null, stats);
      node('span','',label,line);
      node('b','',value,line);
    }

    const split = node('section', 'om-split', null, frag);
    const ledger = node('div','om-ledger',null,split);
    const lens = node('div','om-lens',null,split);
    const entries = [...snap.categories.flatMap(c => c.entries), ...(st.data?.breakdown?.sequentialSlices || []),
      ...snap.files, ...(st.data?.sourceItems || []), ...(st.data?.dbContext?.groups || []).flatMap(g => [g,...(g.children || [])])];
    const sourceOf = e => e?.fullSnippet || e?.content || e?.text || e?.preview || e?.snippet || '';
    const nameOf = e => e?.label || e?.name || e?.path || e?.filePath || '';
    const lookup = new Map();
    const LOOKUP_CAP = 600;
    for (let ei = 0; ei < entries.length && lookup.size < LOOKUP_CAP; ei += 1) {
      const e = entries[ei];
      const nm = nameOf(e);
      if (nm && !lookup.has(nm) && sourceOf(e)) lookup.set(nm, e);
    }
    const renderEmptyLens = () => {
      lens.replaceChildren();
      node('div','om-ctx-card-title',copy.lens,lens);
      node('div','om-ctx-subtle',copy.emptySection,lens);
      for (const b of ledger.querySelectorAll('[data-source]')) b.setAttribute('aria-pressed','false');
    };
    const showSource = (e, id, label, showOpts = {}) => {
      if (showOpts?.allowToggle && st.chosen === id && omCtxSecondClickDismissEnabled()) {
        st.chosen = '__none__';
        renderEmptyLens();
        return;
      }
      st.chosen = id;
      lens.replaceChildren();
      node('div','om-ctx-card-title',copy.lens,lens);
      node('h3','',label,lens);
      const match = lookup.get(label);
      const raw = sourceOf(e) || sourceOf(match);
      node('div','om-ctx-subtle', exact(e.tokens ?? e.median) + ' Token  /  ' + pct(e.tokens ?? e.median,used).toFixed(2) + '%', lens);
      const safe = typeof sanitizeCompositionPreview === 'function' && raw ? sanitizeCompositionPreview(String(raw), String(raw).length) : raw;
      node('pre','',safe || copy.emptySection,lens);
      for (const b of ledger.querySelectorAll('[data-source]')) b.setAttribute('aria-pressed',String(b.getAttribute('data-source') === id));
    };
    const ledgerHead = node('div','om-ctx-card-hdr',null,ledger);
    node('div','om-ctx-card-title',copy.ledger,ledgerHead);
    ledgerHead.appendChild(mkSeg([['total', copy.modeTotal], ['delta', copy.modeDelta]], st.browserMode, v => { st.browserMode = v; renderAll(); }, 'browser-mode'));
    const bindLedgerTreeKeys = (btn) => {
      btn.addEventListener('keydown', (ev) => {
        const k = String(ev?.key || '');
        if (k !== 'ArrowDown' && k !== 'ArrowUp' && k !== 'Home' && k !== 'End') return;
        const allItems = ledger.querySelectorAll ? Array.from(ledger.querySelectorAll('[data-om-tree-key]')) : [];
        const idx = allItems.indexOf(btn);
        if (idx < 0 || allItems.length < 2) return;
        ev.preventDefault?.();
        const next = k === 'Home' ? 0 : (k === 'End' ? allItems.length - 1 : Math.max(0, Math.min(allItems.length - 1, idx + (k === 'ArrowDown' ? 1 : -1))));
        allItems[next]?.focus?.({ preventScroll: true });
      });
    };
    const candidates = [];
    if (!st.chosen && !st.expandedCats.size && !st.initialized) {
      const first = groups.find(g => g.children?.some(e => sourceOf(e) || lookup.has(nameOf(e))));
      if (first) st.expandedCats.add(first.key + '/' + (first.label || first.displayLabel));
      st.initialized = true;
    }
    const previous = snap.contextByStep.at(-2)?.groups;
    for (const [name, rows] of [[copy.ballast,base],[copy.live,live]]) {
      const hdr = node('div','om-band',null,ledger);
      node('span','',name,hdr);
      node('b','',exact(sum(rows)),hdr);
      for (const g of rows) {
        const id = g.key + '/' + (g.label || g.displayLabel);
        const kids = g.children || [];
        const open = st.expandedCats.has(id);
        const line = button(ledger,'om-load',null,() => {
          if (kids.length) {
            if (open) st.expandedCats.delete(id);
            else st.expandedCats.add(id);
            st.chosen = open ? id : id + '/0';
            renderAll();
          } else showSource(g,id,g.displayLabel,{ allowToggle: true });
        });
        line.setAttribute('data-source',id);
        line.setAttribute('data-om-tree-key','ledger:' + id);
        if (kids.length) line.setAttribute('aria-expanded',String(open));
        bindLedgerTreeKeys(line);
        const prev = previous?.find(x => x.label === g.label);
        const delta = db ? (previous ? g.tokens - (prev?.tokens || 0) : null) : g.deltaTokens;
        const value = st.browserMode === 'delta' ? delta : g.tokens;
        node('span','om-label',(kids.length ? (open ? '−  ' : '+  ') : '   ') + g.displayLabel,line);
        node('small','',g.count || kids.length || '·',line);
        const bar = node('span','om-micro',null,line);
        const fill = node('i','',null,bar);
        fill.style.width = pct(Math.abs(value),used) + '%';
        fill.style.background = value < 0 ? gold : fixed(g) ? blue : mint;
        node('b','',value == null ? '—' : exact(value),line);
        line.title = g.displayLabel + '  ' + pct(g.tokens,used).toFixed(2) + '%';
        candidates.push([g,id,g.displayLabel]);
        if (!open) continue;
        kids.slice(0,st.brChildCap).forEach((kid,i) => {
          const key = id + '/' + i;
          const label = nameOf(kid) || g.displayLabel;
          const pick = button(ledger,'om-source',null,() => showSource(kid,key,label,{ allowToggle: true }));
          pick.setAttribute('data-source',key);
          pick.setAttribute('data-om-tree-key','source:' + key);
          bindLedgerTreeKeys(pick);
          node('span','om-label',label,pick).title = label;
          node('b','',exact(kid.tokens ?? kid.median),pick);
          candidates.push([kid,key,label]);
        });
        if (kids.length > st.brChildCap) {
          button(ledger,'om-ctx-seg-btn',copy.officialShowMore + ' (' + (kids.length-st.brChildCap) + ')',() => {
            st.brChildCap += 40;
            renderAll();
          }).setAttribute('data-om-official-more',g.key);
        }
      }
    }
    if (st.chosen === '__none__') {
      renderEmptyLens();
    } else {
      const chosen = candidates.find(([,id]) => id === st.chosen) ||
        candidates.find(([e,,name]) => sourceOf(e) || lookup.has(name)) || candidates[0];
      if (chosen) showSource(...chosen);
      else renderEmptyLens();
    }
    const tlCard = doc.createElement('section');
    tlCard.className = 'om-ctx-card';
    tlCard.setAttribute('data-om-ctx-card', 'timeline');
    const tlHdr = doc.createElement('div');
    tlHdr.className = 'om-ctx-card-hdr';
    const tlTitle = doc.createElement('div');
    tlTitle.className = 'om-ctx-card-title';
    tlTitle.textContent = copy.stream;

    const tlControls = doc.createElement('div');
    tlControls.style.cssText = 'display:inline-flex;gap:6px;flex-wrap:wrap;';
    tlControls.appendChild(mkSeg([['step', copy.byStep], ['turn', copy.byTurn]], st.timelineGroup, (v) => {
      st.timelineGroup = v;
      st.selectedStepIdx = null;
      st.stepSelectionDismissed = false;
      renderAll();
    }, 'timeline-group'));
    tlControls.appendChild(mkSeg([['total', copy.modeTotal], ['delta', copy.modeDelta]], st.timelineMetric, (v) => {
      st.timelineMetric = v;
      renderAll();
    }, 'timeline-metric'));
    tlControls.appendChild(mkSeg([
      ['tokens', copy.metricTokens],
      ['duration', copy.metricDuration],
      ['tps', copy.metricTps]
    ], st.timelineValueMetric, (v) => {
      st.timelineValueMetric = v;
      renderAll();
    }, 'timeline-value'));
    const zoomBtn = doc.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'om-ctx-seg-btn om-ctx-zoom-btn';
    zoomBtn.title = copy.zoomHint;
    zoomBtn.setAttribute('data-om-timeline-zoom', 'true');
    const setZoomLabel = () => {
      const zTxt = `×${(Math.round(st.timelineZoom * 10) / 10).toFixed(1)}`;
      zoomBtn.textContent = zTxt;
      zoomBtn.setAttribute('aria-label', `${copy.zoomReset} (${zTxt})`);
      zoomBtn.setAttribute('aria-pressed', st.timelineZoom > 1.001 ? 'true' : 'false');
    };
    setZoomLabel();
    tlControls.appendChild(zoomBtn);
    tlHdr.appendChild(tlTitle);
    tlHdr.appendChild(tlControls);
    tlCard.appendChild(tlHdr);

    let series = snap.stepPoints;
    if (st.timelineGroup === 'turn') {
      series = omCtxAggregateTurnSeries(snap.stepPoints, snap.events);
    }
    if (series.length && !st.stepSelectionDismissed && (st.selectedStepIdx == null || !series.some(p => p.stepIndex === st.selectedStepIdx))) {
      st.selectedStepIdx = series[series.length - 1].stepIndex;
    }

    const chart = doc.createElement('div');
    chart.className = 'om-ctx-timeline-chart';
    chart.setAttribute('data-om-ctx-timeline-chart', 'true');
    chart.setAttribute('data-om-timeline-metric', st.timelineValueMetric);
    chart.setAttribute('data-om-timeline-zoom', String(st.timelineZoom));
    chart.setAttribute('tabindex', '0');
    const BAR_BASE_W = 10;
    const BAR_MAX_W = 40;
    const barWidthFor = (zoom) => Math.max(BAR_BASE_W, Math.min(BAR_MAX_W, Math.round(BAR_BASE_W * zoom)));
    const barEntries = [];
    let applyTimelineZoom = () => {};
    const commitZoom = (nextZoom, offset = 0) => {
      const prevZoom = st.timelineZoom;
      const z = Math.max(1, Math.min(BAR_MAX_W / BAR_BASE_W, Number(nextZoom) || 1));
      if (Math.abs(z - prevZoom) < 0.001) return;
      const contentAnchor = Number(chart.scrollLeft || 0) + offset;
      st.timelineZoom = z;
      applyTimelineZoom(z);
      try {
        chart.scrollLeft = Math.max(0, contentAnchor * (z / prevZoom) - offset);
      } catch { }
      chart.setAttribute('data-om-timeline-zoom', String(z));
      setZoomLabel();
    };
    chart.addEventListener('wheel', (ev) => {
      const dy = Number(ev?.deltaY || 0);
      if (!dy || ev?.shiftKey || ev?.ctrlKey === false) return;
      ev.preventDefault?.();
      const rect = typeof chart.getBoundingClientRect === 'function' ? chart.getBoundingClientRect() : null;
      const offset = rect && Number.isFinite(Number(ev?.clientX)) ? Math.max(0, Number(ev.clientX) - Number(rect.left || 0)) : 0;
      commitZoom(st.timelineZoom * Math.exp(-dy * 0.0015), offset);
    }, { passive: false });
    let navigateTimelineByKey = () => false;
    chart.addEventListener('keydown', (ev) => {
      const key = String(ev?.key || '');
      if (!key) return;
      if (key === '0') {
        ev.preventDefault?.();
        commitZoom(1, 0);
      } else if (key === '+' || key === '=') {
        ev.preventDefault?.();
        commitZoom(st.timelineZoom * 1.25, 0);
      } else if (key === '-' || key === '_') {
        ev.preventDefault?.();
        commitZoom(st.timelineZoom / 1.25, 0);
      } else if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown' || key === 'Home' || key === 'End') {
        if (navigateTimelineByKey(key, false, Boolean(ev?.shiftKey))) {
          ev.preventDefault?.();
        }
      } else if (key === 'Escape' && st.selectedRange && st.selectedRange[0] !== st.selectedRange[1]) {
        if (navigateTimelineByKey('Escape', false, false)) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
        }
      }
    });
    zoomBtn.addEventListener('click', () => {
      commitZoom(1, 0);
    });
    zoomBtn.addEventListener('keydown', (ev) => {
      const k = String(ev?.key || '');
      if (k === '+' || k === '=') {
        ev.preventDefault?.();
        commitZoom(st.timelineZoom * 1.25, 0);
      } else if (k === '-' || k === '_') {
        ev.preventDefault?.();
        commitZoom(st.timelineZoom / 1.25, 0);
      } else if (k === '0') {
        ev.preventDefault?.();
        commitZoom(1, 0);
      }
    });

    const stepCard = doc.createElement('section');
    stepCard.className = 'om-ctx-card om-ctx-step-detail';
    stepCard.setAttribute('data-om-ctx-card', 'step-detail');
    stepCard.setAttribute('data-om-step-detail', 'true');
    stepCard.setAttribute('aria-live', 'polite');

    const brCmpVal = node('div','om-ctx-subtle',null,ledger);

    const renderStepCardInPlace = (activePt) => {
      stepCard.setAttribute('data-selected-step', activePt ? String(activePt.stepIndex) : '');
      const stepHdr = doc.createElement('div');
      stepHdr.className = 'om-ctx-card-hdr';
      const stepTitle = doc.createElement('div');
      stepTitle.className = 'om-ctx-card-title';
      stepTitle.setAttribute('data-om-step-detail-title', 'true');
      stepTitle.textContent = activePt
        ? copy.stepDetailTitle.replace('{turn}', String(activePt.turnIndex)).replace('{step}', String(activePt.stepIndex))
        : copy.stepDetailTitle.replace('{turn}', '0').replace('{step}', '0');
      const stepTs = doc.createElement('span');
      stepTs.className = 'om-ctx-subtle';
      stepTs.textContent = activePt ? omCtxClock(activePt.timestamp) : '--:--:--';
      stepHdr.appendChild(stepTitle);
      stepHdr.appendChild(stepTs);

      const stepFields = doc.createElement('div');
      stepFields.className = 'om-ctx-step-fields';
      for (const [fLbl, fVal] of [
        [copy.actualCtx, activePt ? omCtxShort(activePt.actualTokens) : '—'],
        [copy.outputTok, activePt ? omCtxShort(activePt.outputTokens) : '—'],
        [copy.cacheHit, activePt && activePt.cacheHitPct != null ? `${activePt.cacheHitPct}%` : '—']
      ]) {
        const fWrap = doc.createElement('span');
        fWrap.appendChild(doc.createTextNode(`${fLbl} `));
        const fStrong = doc.createElement('strong');
        fStrong.textContent = fVal;
        fWrap.appendChild(fStrong);
        stepFields.appendChild(fWrap);
      }

      const uBox = doc.createElement('div');
      uBox.className = 'om-ctx-step-box';
      uBox.textContent = `${copy.userSummary} · ${activePt?.userSummary || copy.emptySection}`;
      const rBox = doc.createElement('div');
      rBox.className = 'om-ctx-step-box';
      rBox.textContent = `${copy.replySummary} · ${activePt?.replySummary || copy.emptySection}`;

      const stepBar = doc.createElement('div');
      stepBar.className = 'om-ctx-segbar';
      if (activePt) {
        const stepCw = Math.max(0, Number(activePt.cacheWriteTokens) || 0);
        const sDen = Math.max(1, activePt.inputTokens + stepCw + activePt.cacheReadTokens + activePt.outputTokens);
        for (const [segKind, col, v] of [
          ['fresh', 'var(--ag-viz-fresh-mid, #5B8DEF)', activePt.inputTokens],
          ['cache-write', 'var(--ag-viz-cache-write-mid, var(--om-gold, #D49B35))', stepCw],
          ['cache-read', 'var(--ag-viz-cache-mid, #389A8B)', activePt.cacheReadTokens],
          ['output', 'var(--ag-viz-output-mid, #9B82E0)', activePt.outputTokens]
        ]) {
          if (v <= 0) continue;
          const seg = doc.createElement('div');
          seg.className = 'om-ctx-seg';
          seg.setAttribute('data-om-step-seg', segKind);
          seg.style.width = `${Math.max(2, (v / sDen) * 100).toFixed(1)}%`;
          seg.style.background = col;
          stepBar.appendChild(seg);
        }
      }

      const realCtx = activePt && Array.isArray(snap.contextByStep)
        ? snap.contextByStep.find(x => Number(x?.stepIndex) === Number(activePt.stepIndex))
        : null;
      const realGroups = realCtx && Array.isArray(realCtx.groups)
        ? realCtx.groups.filter(g => Number(g?.tokens) > 0)
        : [];
      let realBlock = null;
      if (realCtx && (realGroups.length || realCtx.usedTokens != null)) {
        realBlock = doc.createElement('div');
        realBlock.className = 'om-ctx-step-real';
        realBlock.setAttribute('data-om-step-real-context', String(activePt.stepIndex));
        const realLbl = doc.createElement('div');
        realLbl.className = 'om-ctx-subtle';
        realLbl.textContent = `${copy.stepRealTitle} · ${omCtxShort(realCtx.usedTokens || snap.usedTokens)} / ${omCtxShort(realCtx.maxTokens || snap.budgetTokens)}`;
        realBlock.appendChild(realLbl);
        if (!realGroups.length) {
          const note = doc.createElement('div');
          note.className = 'om-ctx-subtle';
          note.setAttribute('data-om-step-real-nogroups', 'true');
          note.textContent = copy.stepRealNoGroups;
          realBlock.appendChild(note);
        }
      }
      if (realBlock && realGroups.length) {
        const colorOfGroup = (label) => {
          const mod = omCtxResolveBreakdownModule();
          const meta = mod && Array.isArray(mod.GROUP_META)
            ? mod.GROUP_META.find(m => m.match === String(label || '').trim().toLowerCase())
            : null;
          return meta ? meta.color : 'var(--ag-viz-system-mid, #8693A8)';
        };
        const realSum = Math.max(1, realGroups.reduce((sum, g) => sum + Number(g.tokens || 0), 0));
        const realBar = doc.createElement('div');
        realBar.className = 'om-ctx-segbar';
        for (const g of realGroups) {
          const seg = doc.createElement('div');
          seg.className = 'om-ctx-seg';
          seg.style.width = `${Math.max(1.2, (Number(g.tokens) / realSum) * 100).toFixed(1)}%`;
          seg.style.background = colorOfGroup(g.label);
          seg.title = `${g.label} · ${omCtxShort(g.tokens)}`;
          realBar.appendChild(seg);
        }
        realBlock.appendChild(realBar);
        const sortedReal = realGroups.slice().sort((a, b) => Number(b.tokens) - Number(a.tokens));
        for (const g of sortedReal.slice(0, 3)) {
          const row = doc.createElement('div');
          row.className = 'om-ctx-og-kid';
          const name = doc.createElement('span');
          name.textContent = g.label;
          name.title = g.label;
          const val = doc.createElement('b');
          val.textContent = omCtxShort(g.tokens);
          row.appendChild(name);
          row.appendChild(val);
          realBlock.appendChild(row);
        }
        const biggest = sortedReal[0];
        if (biggest && Array.isArray(biggest.children) && biggest.children.length) {
          for (const kid of biggest.children.slice(0, 3)) {
            const row = doc.createElement('div');
            row.className = 'om-ctx-og-kid';
            const name = doc.createElement('span');
            name.textContent = `↳ ${kid.label}`;
            name.title = kid.label;
            const val = doc.createElement('b');
            val.textContent = omCtxShort(kid.tokens);
            row.appendChild(name);
            row.appendChild(val);
            realBlock.appendChild(row);
          }
        }
      }

      stepCard.replaceChildren(stepHdr, stepFields, uBox, rBox, stepBar, ...(realBlock ? [realBlock] : []));

      if (brCmpVal) {
        const targetActual = activePt && activePt.actualTokens > 0 ? activePt.actualTokens : snap.usedTokens;
        brCmpVal.textContent = `${copy.estTotal} ${omCtxShort(snap.estimatedSum)} · ${copy.actualTotal} ${omCtxShort(targetActual)}`;
      }
    };
    const matrix = node('div','om-split om-matrix');
    const range = node('div','om-range');
    tlCard.append(chart,range);
    matrix.append(tlCard,stepCard);
    const values = series.map(p => st.timelineValueMetric === 'duration' ? p.durationSec :
      st.timelineValueMetric === 'tps' ? p.tps : st.timelineMetric === 'delta' ? p.deltaTokens : p.actualTokens);
    let peak = 1;
    for (let vi = 0; vi < values.length; vi += 1) {
      const av = Math.abs(values[vi] || 0);
      if (av > peak) peak = av;
    }
    const compact = new Set();
    for (let ei = 0; ei < snap.events.length; ei += 1) {
      const ev = snap.events[ei];
      if (ev && /compact/i.test(ev.type)) compact.add(Number(ev.stepIndex));
    }
    const TIMELINE_WINDOW_THRESHOLD = 240;
    const TIMELINE_WINDOW_SIZE = 160;
    let winStart = 0;
    let winEnd = series.length;
    const isTimelineWindowed = series.length > TIMELINE_WINDOW_THRESHOLD;
    if (isTimelineWindowed) {
      let focusPos = series.length - 1;
      if (st.selectedStepIdx != null) {
        const foundPos = series.findIndex((p) => p.stepIndex === st.selectedStepIdx);
        if (foundPos >= 0) focusPos = foundPos;
      }
      winStart = Math.max(0, Math.min(series.length - TIMELINE_WINDOW_SIZE, focusPos - Math.floor(TIMELINE_WINDOW_SIZE * 0.75)));
      winEnd = Math.min(series.length, winStart + TIMELINE_WINDOW_SIZE);
      chart.setAttribute('data-om-timeline-windowed', 'true');
      chart.setAttribute('data-om-timeline-total', String(series.length));
      chart.setAttribute('data-om-timeline-window', `${winStart}:${winEnd}`);
    } else {
      chart.removeAttribute?.('data-om-timeline-windowed');
      chart.setAttribute('data-om-timeline-total', String(series.length));
    }
    let anchor = null;
    let dragged = false;
    let wasSingleBeforePointerDown = false;
    const clearSelection = () => {
      st.selectedStepIdx = null;
      st.selectedRange = null;
      st.stepSelectionDismissed = true;
      keyRangeAnchor = null;
      for (let bi = 0; bi < barEntries.length; bi += 1) barEntries[bi].setAttribute('aria-pressed', 'false');
      range.textContent = '';
      renderStepCardInPlace(null);
    };
    const select = (start, end) => {
      const lo = Math.min(start,end), hi = Math.max(start,end);
      st.selectedStepIdx = series[end]?.stepIndex;
      st.selectedRange = [lo, hi];
      st.stepSelectionDismissed = false;
      for (let bi = 0; bi < barEntries.length; bi += 1) {
        const globalIdx = winStart + bi;
        barEntries[bi].setAttribute('aria-pressed', String(globalIdx >= lo && globalIdx <= hi));
      }
      const selected = series.slice(lo,hi+1);
      range.textContent = selected.length > 1 ? 'S' + selected[0].stepIndex + ' – S' + selected.at(-1).stepIndex +
        '   /   ' + copy.outputTok + ' ' + exact(selected.reduce((n,p) => n+p.outputTokens,0)) +
        '   /   ' + omCtxDur(selected.reduce((n,p) => n+(p.durationSec || 0),0)) : '';
      renderStepCardInPlace(series[end]);
    };
    const resolveBarGlobalIdx = (el) => {
      let cur = el;
      while (cur && cur !== chart) {
        const raw = cur.getAttribute?.('data-om-bar-gidx');
        if (raw != null) return Number(raw);
        cur = cur.parentElement || cur.parentNode || null;
      }
      return -1;
    };
    const onBarClickShared = (ev) => {
      if (!ev || ev.__omPulseHandled) return;
      const gIdx = resolveBarGlobalIdx(ev.target);
      if (gIdx < 0) return;
      ev.__omPulseHandled = true;
      if (dragged) {
        dragged = false;
        wasSingleBeforePointerDown = false;
        return;
      }
      const isAlreadySingle = wasSingleBeforePointerDown
        || (Array.isArray(st.selectedRange) && st.selectedRange[0] === gIdx && st.selectedRange[1] === gIdx);
      wasSingleBeforePointerDown = false;
      if (isAlreadySingle && omCtxSecondClickDismissEnabled()) {
        clearSelection();
        return;
      }
      select(gIdx, gIdx);
    };
    const onBarKeyDownFromChild = (ev) => {
      if (!ev || ev.__omPulseKeyHandled) return;
      const key = String(ev?.key || '');
      if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown' || key === 'Home' || key === 'End') {
        if (navigateTimelineByKey(key, true, Boolean(ev?.shiftKey))) {
          ev.__omPulseKeyHandled = true;
          ev.preventDefault?.();
          ev.stopPropagation?.();
        }
      } else if (key === 'Escape' && st.selectedRange && st.selectedRange[0] !== st.selectedRange[1]) {
        if (navigateTimelineByKey('Escape', true, false)) {
          ev.__omPulseKeyHandled = true;
          ev.preventDefault?.();
          ev.stopPropagation?.();
        }
      }
    };
    const onBarKeyDownShared = (ev) => {
      if (!ev || ev.__omPulseKeyHandled) return;
      const gIdx = resolveBarGlobalIdx(ev.target);
      if (gIdx < 0) return;
      onBarKeyDownFromChild(ev);
    };
    const onBarPointerDownShared = (ev) => {
      if (!ev || ev.button !== 0 || ev.__omPulsePdHandled) return;
      const gIdx = resolveBarGlobalIdx(ev.target);
      if (gIdx < 0) return;
      ev.__omPulsePdHandled = true;
      wasSingleBeforePointerDown = Array.isArray(st.selectedRange) && st.selectedRange[0] === gIdx && st.selectedRange[1] === gIdx;
      anchor = gIdx;
      dragged = false;
      keyRangeAnchor = gIdx;
      chart.classList.add('is-dragging');
      chart.setPointerCapture?.(ev.pointerId);
    };
    chart.addEventListener('click', onBarClickShared);
    chart.addEventListener('keydown', onBarKeyDownShared);
    chart.addEventListener('pointerdown', onBarPointerDownShared);

    for (let i = winStart; i < winEnd; i += 1) {
      const pt = series[i];
      const col = node('button', 'om-pulse', null, chart);
      col.type = 'button';
      barEntries.push(col);
      col.setAttribute('data-om-timeline-bar','true');
      col.setAttribute('data-step-index',String(pt.stepIndex));
      col.setAttribute('data-om-step-idx',String(pt.stepIndex));
      col.setAttribute('data-om-bar-gidx',String(i));
      node('span','',st.timelineGroup === 'turn' ? 'T' + pt.turnIndex : 'T' + pt.turnIndex + ' / S' + pt.stepIndex,col);
      const rail = node('span','om-ctx-tbar-stack',null,col);
      const v = values[i];
      const ink = node('i','',null,rail);
      ink.style.width = pct(Math.abs(v),peak) + '%';
      const cold = pt.cacheBreakReason || (i && series[i-1].cacheHitPct > 50 && pt.cacheHitPct != null && pt.cacheHitPct < 10);
      ink.style.background = v < 0 || cold ? gold : pt.tools ? blue : mint;
      if (compact.has(pt.stepIndex) || pt.compacted) node('span','om-notch',copy.markCompact,col).setAttribute('data-om-bar-mark','compact');
      else node('span','om-notch',cold ? '↯' : pt.tools ? '×'+pt.tools : '',col);
      node('b','',v == null ? '—' : st.timelineValueMetric === 'duration' ? omCtxDur(v) :
        st.timelineValueMetric === 'tps' ? v.toFixed(1) : exact(v),col);
      col.title = [pt.userSummary, pt.tools ? copy.toolsTitle + ' ' + pt.tools : copy.mainAgent,
        copy.cacheHit + ' ' + (pt.cacheHitPct != null ? pt.cacheHitPct + '%' : '—')].join(' · ');
      if (!supportsBubbling) {
        col.addEventListener('click', onBarClickShared);
        col.addEventListener('keydown', onBarKeyDownFromChild);
        col.addEventListener('pointerdown', onBarPointerDownShared);
      }
    }
    let keyRangeAnchor = null;
    let pendingPointerCoords = null;
    const flushPointerSelect = () => {
      st.pointerRafId = null;
      if (anchor === null || !pendingPointerCoords || st.disposed) return;
      const { x, y } = pendingPointerCoords;
      pendingPointerCoords = null;
      const rootNode = typeof chart.getRootNode === 'function' ? chart.getRootNode() : null;
      const rawHit = (typeof rootNode?.elementFromPoint === 'function'
        ? rootNode.elementFromPoint(x, y)
        : null) || doc.elementFromPoint?.(x, y);
      const hit = rawHit?.closest?.('[data-step-index]');
      const localPos = barEntries.indexOf(hit);
      if (localPos < 0) return;
      const pos = winStart + localPos;
      if (!series[pos] || series[pos].stepIndex === st.selectedStepIdx) return;
      dragged = true;
      select(anchor, pos);
    };
    chart.addEventListener('pointermove',ev => {
      if (anchor === null) return;
      pendingPointerCoords = { x: ev.clientX, y: ev.clientY };
      if (win && typeof win.requestAnimationFrame === 'function') {
        if (st.pointerRafId == null) {
          st.pointerRafId = win.requestAnimationFrame(flushPointerSelect);
        }
      } else {
        flushPointerSelect();
      }
    });
    for (const event of ['pointerup','pointercancel','lostpointercapture']) chart.addEventListener(event,() => {
      anchor = null;
      pendingPointerCoords = null;
      if (st.pointerRafId != null) {
        win?.cancelAnimationFrame?.(st.pointerRafId);
        st.pointerRafId = null;
      }
      chart.classList.remove('is-dragging');
    });
    navigateTimelineByKey = (key, moveFocus, extendRange = false) => {
      if (!barEntries.length || !series.length) return false;
      let globalCurIdx = series.findIndex((pt) => pt.stepIndex === st.selectedStepIdx);
      if (globalCurIdx < 0) globalCurIdx = winEnd - 1;
      let curIdx = Math.max(0, Math.min(barEntries.length - 1, globalCurIdx - winStart));
      if (key === 'Escape') {
        keyRangeAnchor = null;
        select(winStart + curIdx, winStart + curIdx);
        return true;
      }
      let nextIdx = curIdx;
      if (key === 'ArrowLeft' || key === 'ArrowUp') nextIdx = Math.max(0, curIdx - 1);
      else if (key === 'ArrowRight' || key === 'ArrowDown') nextIdx = Math.min(barEntries.length - 1, curIdx + 1);
      else if (key === 'Home') nextIdx = 0;
      else if (key === 'End') nextIdx = barEntries.length - 1;
      const target = barEntries[nextIdx];
      if (!target) return false;
      const nextGlobalIdx = winStart + nextIdx;
      const curGlobalIdx = winStart + curIdx;
      if (extendRange) {
        if (keyRangeAnchor === null) {
          keyRangeAnchor = Array.isArray(st.selectedRange) && st.selectedRange.length === 2
            ? (curGlobalIdx === st.selectedRange[1] ? st.selectedRange[0] : st.selectedRange[1])
            : curGlobalIdx;
        }
        select(keyRangeAnchor, nextGlobalIdx);
      } else {
        keyRangeAnchor = null;
        select(nextGlobalIdx, nextGlobalIdx);
      }
      try { target.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }); } catch { }
      if (moveFocus) {
        try { target.focus?.({ preventScroll: true }); } catch { }
      }
      return true;
    };
    applyTimelineZoom = z => { chart.style.setProperty?.('--om-row',Math.round(29*z)+'px'); };
    applyTimelineZoom(st.timelineZoom);
    st.syncSelectedStepInPlace = idx => {
      if (idx == null || st.stepSelectionDismissed) {
        clearSelection();
        return;
      }
      const pos = series.findIndex(p => p.stepIndex === idx);
      if (pos >= 0) select(pos,pos);
      else clearSelection();
    };
    st.syncSelectedStepInPlace(st.selectedStepIdx);
    if (!series.length) node('div','om-ctx-subtle',copy.emptySection,chart);
    if (st.opts.stream) frag.replaceChildren(beam,matrix,split);
    else frag.appendChild(matrix);

    const audit = node('details','om-audit',null,frag);
    const counts = [[copy.turns,snap.turnsCount],[copy.steps,snap.stepsCount],[copy.toolsTitle,snap.totalToolCalls],
      [copy.commandsTitle,snap.totalCommands],[copy.subAgent,snap.subagentCount],[copy.totalUsage,exact(snap.totalTok)]];
    node('summary','',counts.map(([k,v]) => k+' '+v).join('   ·   '),audit);
    const flags = node('div','om-facts',null,audit);
    for (const [name,value] of [...counts,[copy.skillsLoaded,snap.skillsCount],[copy.modelReplies,snap.repliesCount],
      [copy.ioUser,snap.userMsgCount],[copy.ioBlocks,snap.modelBlocksCount],[copy.evInject,snap.evCounts.inject],
      [copy.evWrite,snap.evCounts.write],[copy.evCompact,snap.evCounts.compact],[copy.evRefresh,snap.evCounts.refresh],
      [tr('fsp.tok.cacheWrite',copy.evWrite),exact(snap.cacheWrite)],[copy.latWait,omCtxDur(snap.waitSec)],
      [copy.latGen,omCtxDur(snap.genSec)],[copy.latTool,omCtxDur(snap.toolSec)],[copy.pluginVersion,snap.version],
      ...snap.topTools.map(x => [x.name,x.count])]) {
      const pair = node('div','',null,flags);
      node('span','',name,pair);
      node('b','',value,pair);
    }
    button(audit,'om-ctx-seg-btn',copy.openBudget,() => st.opts.onOpenBudget?.());
    button(audit,'om-ctx-seg-btn',copy.openSettings,() => st.opts.onOpenSettings?.());
    const row4 = doc.createElement('div');
    row4.className = 'om-ctx-row om-ctx-row-4';
    row4.setAttribute('data-om-ctx-row', '4');

    const evCard = doc.createElement('section');
    evCard.className = 'om-ctx-card';
    evCard.setAttribute('data-om-ctx-card', 'events');
    const evCardHdr = doc.createElement('div');
    evCardHdr.className = 'om-ctx-card-hdr';
    const evCardTitle = doc.createElement('div');
    evCardTitle.className = 'om-ctx-card-title';
    evCardTitle.textContent = `${copy.eventsCardTitle} · ${snap.events.length}`;
    const evTypes = ['all', ...Array.from(new Set(snap.events.map(e => String(e?.type || '')).filter(Boolean)))];
    evCardHdr.appendChild(evCardTitle);
    evCardHdr.appendChild(mkSeg(evTypes.map(tp => [tp, tp === 'all' ? copy.filterAll : tp]), st.eventFilter, (v) => {
      const next = (v !== 'all' && st.eventFilter === v && omCtxSecondClickDismissEnabled()) ? 'all' : v;
      st.eventFilter = next;
      st._pendingFocusSeg = { group: 'event-filter', val: String(next) };
      renderAll();
    }, 'event-filter'));
    evCard.appendChild(evCardHdr);

    const evList = doc.createElement('div');
    evList.className = 'om-ctx-list';
    const visEv = snap.events.filter(e => st.eventFilter === 'all' || String(e?.type || '') === st.eventFilter);
    if (st.eventFilter !== 'all') {
      evCardTitle.textContent = `${copy.eventsCardTitle} · ${visEv.length}/${snap.events.length}`;
    }
    if (!visEv.length) {
      const em = doc.createElement('div');
      em.className = 'om-ctx-subtle';
      em.textContent = copy.emptySection;
      evList.appendChild(em);
    } else {
      for (const ev of visEv.slice(-40).reverse()) {
        const r = doc.createElement('div');
        r.className = 'om-ctx-list-row';
        const lft = doc.createElement('span');
        lft.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1;';
        lft.textContent = `${ev.type || 'event'} · ${ev.summary || ev.label || ev.detail || '—'}`;
        const rgt = doc.createElement('span');
        rgt.className = 'om-ctx-subtle';
        const deltaStr = ev.tokensSaved > 0
          ? `-${omCtxShort(ev.tokensSaved)}`
          : (ev.deltaTokens != null ? `${ev.deltaTokens > 0 ? '+' : ''}${omCtxShort(ev.deltaTokens)}` : '');
        rgt.textContent = [deltaStr, omCtxClock(ev.timestamp)].filter(Boolean).join(' · ');
        r.appendChild(lft);
        r.appendChild(rgt);
        evList.appendChild(r);
      }
    }
    evCard.appendChild(evList);

    const fileCard = doc.createElement('section');
    fileCard.className = 'om-ctx-card';
    fileCard.setAttribute('data-om-ctx-card', 'files');
    const fHdr = doc.createElement('div');
    fHdr.className = 'om-ctx-card-hdr';
    const fTitle = doc.createElement('div');
    fTitle.className = 'om-ctx-card-title';
    fTitle.textContent = `${copy.filesCardTitle} · ${snap.fileSummary.uniqueFiles || snap.files.length} ${copy.filesSuffix} +${snap.fileSummary.totalAddedLines || 0} -${snap.fileSummary.totalRemovedLines || 0}`;
    fHdr.appendChild(fTitle);
    fHdr.appendChild(mkSeg([
      ['all', copy.filterAll],
      ['read', copy.filterRead],
      ['write', copy.filterWrite],
      ['search', copy.filterSearch]
    ], st.fileFilter, (v) => {
      const next = (v !== 'all' && st.fileFilter === v && omCtxSecondClickDismissEnabled()) ? 'all' : v;
      st.fileFilter = next;
      st._pendingFocusSeg = { group: 'file-filter', val: String(next) };
      renderAll();
    }, 'file-filter'));
    fileCard.appendChild(fHdr);

    const fileList = doc.createElement('div');
    fileList.className = 'om-ctx-list';
    const visFiles = snap.files.filter(f => {
      if (!f) return false;
      if (st.fileFilter === 'read') return Number(f.readCount || 0) > 0;
      if (st.fileFilter === 'write') return Number(f.writeCount || 0) > 0;
      if (st.fileFilter === 'search') return Number(f.searchCount || 0) > 0;
      return true;
    });
    if (st.fileFilter !== 'all') {
      const totalFilesCnt = snap.fileSummary.uniqueFiles || snap.files.length;
      fTitle.textContent = `${copy.filesCardTitle} · ${visFiles.length}/${totalFilesCnt} ${copy.filesSuffix} +${snap.fileSummary.totalAddedLines || 0} -${snap.fileSummary.totalRemovedLines || 0}`;
    }
    if (!visFiles.length) {
      const em = doc.createElement('div');
      em.className = 'om-ctx-subtle';
      em.textContent = copy.emptySection;
      fileList.appendChild(em);
    } else {
      for (const f of visFiles.slice(0, 50)) {
        const r = doc.createElement('div');
        r.className = 'om-ctx-list-row';
        const nm = doc.createElement('span');
        nm.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1;';
        nm.textContent = f.path || f.basename || 'file';
        nm.title = f.path || '';
        const diff = doc.createElement('span');
        diff.style.cssText = 'display:inline-flex;gap:6px;flex-shrink:0;';
        if (f.addedLines > 0) {
          const a = doc.createElement('span');
          a.className = 'om-ctx-diff-add';
          a.textContent = `+${f.addedLines}`;
          diff.appendChild(a);
        }
        if (f.removedLines > 0) {
          const d = doc.createElement('span');
          d.className = 'om-ctx-diff-del';
          d.textContent = `-${f.removedLines}`;
          diff.appendChild(d);
        }
        const cnt = doc.createElement('span');
        cnt.className = 'om-ctx-subtle';
        cnt.textContent = `${f.totalCount || 1}x`;
        diff.appendChild(cnt);
        r.appendChild(nm);
        r.appendChild(diff);
        fileList.appendChild(r);
      }
    }
    fileCard.appendChild(fileList);

    row4.appendChild(evCard);
    row4.appendChild(fileCard);
    frag.appendChild(row4);

    const row5 = doc.createElement('div');
    row5.className = 'om-ctx-row om-ctx-row-5';
    row5.setAttribute('data-om-ctx-row', '5');

    const cmdCard = doc.createElement('section');
    cmdCard.className = 'om-ctx-card';
    cmdCard.setAttribute('data-om-ctx-card', 'commands');
    const cHdr = doc.createElement('div');
    cHdr.className = 'om-ctx-card-hdr';
    const cTitle = doc.createElement('div');
    cTitle.className = 'om-ctx-card-title';
    cTitle.textContent = `${copy.cmdCardTitle} · ${snap.commands.length}`;

    const cTools = doc.createElement('div');
    cTools.style.cssText = 'display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;';
    const cmdInp = doc.createElement('input');
    cmdInp.type = 'search';
    cmdInp.className = 'om-ctx-input';
    cmdInp.placeholder = copy.cmdSearchPlaceholder;
    cmdInp.setAttribute('aria-label', copy.cmdSearchPlaceholder);
    cmdInp.setAttribute('data-om-ctx-cmd-search', 'true');
    cmdInp.value = st.cmdQuery;
    cmdInp.addEventListener('compositionstart', () => {
      st.cmdComposing = true;
    });
    cmdInp.addEventListener('compositionend', () => {
      st.cmdComposing = false;
      st.cmdQuery = String(cmdInp.value || '');
      renderAll();
    });
    cmdInp.addEventListener('blur', () => {
      st.cmdComposing = false;
    });
    cmdInp.addEventListener('input', (ev) => {
      if (st.cmdComposing || ev?.isComposing) return;
      st.cmdQuery = String(cmdInp.value || '');
      renderAll();
    });
    cmdInp.addEventListener('keydown', (ev) => {
      if (st.cmdComposing || ev?.isComposing || ev?.keyCode === 229) return;
      if (ev && ev.key === 'Escape' && st.cmdQuery) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        st.cmdQuery = '';
        cmdInp.value = '';
        renderAll();
      }
    });
    cTools.appendChild(cmdInp);
    cTools.appendChild(mkSeg([
      ['all', copy.filterAll],
      ['failed', copy.cmdFilterFailed],
      ['slow', copy.cmdFilterSlow],
      ['bg', copy.cmdFilterBg]
    ], st.cmdFilter, (v) => {
      const next = (v !== 'all' && st.cmdFilter === v && omCtxSecondClickDismissEnabled()) ? 'all' : v;
      st.cmdFilter = next;
      st._pendingFocusSeg = { group: 'cmd-filter', val: String(next) };
      renderAll();
    }, 'cmd-filter'));
    cHdr.appendChild(cTitle);
    cHdr.appendChild(cTools);
    cmdCard.appendChild(cHdr);

    const cmdSplit = doc.createElement('div');
    cmdSplit.className = 'om-ctx-cmd-split';

    const cmdLeft = doc.createElement('div');
    cmdLeft.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
    const totalCmdDur = snap.commands.reduce((s, c) => {
      const d = Number(c?.durationSec ?? (c?.durationMs || 0) / 1000);
      return s + (Number.isFinite(d) && d > 0 ? d : 0);
    }, 0);
    const failRate = snap.commands.length > 0 ? Math.round(((snap.cmdSummary.failedCount || 0) / snap.commands.length) * 1000) / 10 : 0;
    const sumGrid = doc.createElement('div');
    sumGrid.style.cssText = 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;';
    for (const [slbl, sval] of [
      [copy.cmdRuns, String(snap.commands.length)],
      [copy.cmdTotalDur, omCtxDur(totalCmdDur)],
      [copy.cmdFailed, `${snap.cmdSummary.failedCount || 0} · ${failRate}%`],
      [copy.cmdBackground, String(snap.cmdSummary.backgroundCount || 0)]
    ]) {
      const b = doc.createElement('div');
      b.className = 'om-ctx-kpi-box';
      const bn = doc.createElement('div');
      bn.className = 'om-ctx-kpi-num';
      bn.style.fontSize = '14px';
      bn.textContent = sval;
      const bl = doc.createElement('div');
      bl.className = 'om-ctx-kpi-lbl';
      bl.textContent = slbl;
      b.appendChild(bn);
      b.appendChild(bl);
      sumGrid.appendChild(b);
    }
    cmdLeft.appendChild(sumGrid);

    const progTitle = doc.createElement('div');
    progTitle.className = 'om-ctx-subtle';
    progTitle.textContent = copy.cmdPrograms;
    cmdLeft.appendChild(progTitle);

    let maxProg = 1;
    for (let pi = 0; pi < snap.topPrograms.length; pi += 1) {
      const cnt = Number(snap.topPrograms[pi]?.count || 0);
      if (cnt > maxProg) maxProg = cnt;
    }
    for (const pr of snap.topPrograms.slice(0, 8)) {
      const prRow = doc.createElement('div');
      prRow.className = 'om-ctx-prog-row';
      const nm = doc.createElement('span');
      nm.style.cssText = 'width:82px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      nm.textContent = pr.program;
      const track = doc.createElement('span');
      track.className = 'om-ctx-prog-track';
      const fill = doc.createElement('span');
      fill.className = 'om-ctx-prog-fill';
      fill.style.width = `${Math.max(8, Math.round((pr.count / maxProg) * 100))}%`;
      track.appendChild(fill);
      const cnt = doc.createElement('span');
      cnt.className = 'om-ctx-subtle';
      cnt.textContent = String(pr.count);
      prRow.appendChild(nm);
      prRow.appendChild(track);
      prRow.appendChild(cnt);
      cmdLeft.appendChild(prRow);
    }

    const cmdTable = doc.createElement('div');
    cmdTable.className = 'om-ctx-cmd-table';
    const cq = st.cmdQuery.trim().toLowerCase();
    const visCmds = snap.commands.filter(c => {
      if (!c) return false;
      if (st.cmdFilter === 'failed' && c.status !== 'failed' && c.status !== 'error') return false;
      if (st.cmdFilter === 'slow' && !c.isSlow) return false;
      if (st.cmdFilter === 'bg' && !c.isBackground) return false;
      if (!cq) return true;
      return `${c.program || ''} ${c.command || ''}`.toLowerCase().includes(cq);
    });
    if (st.cmdFilter !== 'all' || cq) {
      cTitle.textContent = `${copy.cmdCardTitle} · ${visCmds.length}/${snap.commands.length}`;
    }
    if (!visCmds.length) {
      const em = doc.createElement('div');
      em.className = 'om-ctx-subtle';
      em.textContent = copy.emptySection;
      cmdTable.appendChild(em);
    } else {
      for (const c of visCmds.slice(-80).reverse()) {
        const cr = doc.createElement('div');
        cr.className = 'om-ctx-cmd-row';
        const stDot = doc.createElement('span');
        const isErr = c.status === 'failed' || c.status === 'error';
        stDot.style.color = isErr ? 'var(--ag-viz-status-error, #C53030)' : 'var(--ag-viz-status-ok, #2F7A40)';
        stDot.textContent = isErr ? '×' : '✓';
        const txt = doc.createElement('span');
        txt.className = 'om-ctx-cmd-text';
        txt.textContent = String(c.command || c.program || '');
        txt.title = String(c.command || '');
        const meta = doc.createElement('span');
        meta.className = 'om-ctx-subtle';
        meta.textContent = [
          c.durationSec != null ? omCtxDur(c.durationSec) : '',
          c.stepIndex != null ? `T${c.turnNumber || 1} S${c.stepIndex}` : '',
          omCtxClock(c.timestamp)
        ].filter(Boolean).join(' · ');
        cr.appendChild(stDot);
        cr.appendChild(txt);
        cr.appendChild(meta);
        cmdTable.appendChild(cr);
      }
    }

    cmdSplit.appendChild(cmdLeft);
    cmdSplit.appendChild(cmdTable);
    cmdCard.appendChild(cmdSplit);
    row5.appendChild(cmdCard);
    frag.appendChild(row5);

    scrollRoot.replaceChildren(frag);
    scrollRoot.scrollTop = prevScrollTop;
    restoreFocusSnapshot(focusSnap);
  }

  function setActive(active) {
    if (st.active === Boolean(active)) return;
    if (!active) stopCacheTimer();
    st.active = Boolean(active);
    if (st.active && !st.disposed) {
      if (isContainerHiddenOrZeroSize()) {
        pauseForHiddenHost();
        st.pendingRenderOnVisible = true;
        st._hiddenSkipCount += 1;
        return;
      }
      if (scrollRoot.getAttribute('data-om-motion-paused') === 'true') {
        scrollRoot.removeAttribute('data-om-motion-paused');
      }
      st.pendingRenderOnVisible = false;
      renderAll();
    }
  }

  function setLang(nextLang) {
    st.lang = omCtxResolveLang(nextLang);
    if (!st.disposed) {
      if (isContainerHiddenOrZeroSize()) {
        pauseForHiddenHost();
        st.pendingRenderOnVisible = true;
        st._hiddenSkipCount += 1;
        return;
      }
      if (scrollRoot.getAttribute('data-om-motion-paused') === 'true') {
        scrollRoot.removeAttribute('data-om-motion-paused');
      }
      st.pendingRenderOnVisible = false;
      renderAll();
    }
  }

  function update(nextData, nextOpts = {}) {
    if (st.disposed) return;
    const prevActive = st.active;
    const routeChanged = nextData?.route !== st.data?.route;
    if (routeChanged) {
      st.initialized = false;
      st.chosen = null;
      st.expandedCats.clear();
      st.selectedStepIdx = null;
      st.stepSelectionDismissed = false;
      st.brChildCap = 40;
      st._lastRawSig = '';
      st._lastUpdateSig = '';
      st._lastSnap = null;
      scrollRoot.scrollTop = 0;
    }
    st.data = nextData;
    if (nextOpts && typeof nextOpts === 'object') {
      st.opts = { ...st.opts, ...nextOpts };
      if (nextOpts.lang) st.lang = omCtxResolveLang(nextOpts.lang);
      if (typeof nextOpts.active === 'boolean') st.active = nextOpts.active;
    }
    if (!st.active) return;
    if (nextOpts?.force !== true && isContainerHiddenOrZeroSize()) {
      pauseForHiddenHost();
      st.pendingRenderOnVisible = true;
      st._hiddenSkipCount += 1;
      return;
    }
    if (!isHostHidden() && scrollRoot.getAttribute('data-om-motion-paused') === 'true') {
      scrollRoot.removeAttribute('data-om-motion-paused');
    }
    const needFlushPending = st.pendingRenderOnVisible;
    st.pendingRenderOnVisible = false;
    const nextRawSig = omCtxBuildRawSignature(st.data, st.opts, st.lang);
    if (prevActive && nextOpts?.force !== true && !needFlushPending && st._lastRawSig === nextRawSig && st._lastUpdateSig) {
      st._skipCount += 1;
      return;
    }
    let nextSnap = OM_CTX_SNAPSHOT_CACHE.get(nextRawSig) || null;
    if (!nextSnap) {
      nextSnap = omCtxBuildSnapshot(st.data, st.opts);
      omCtxSetBoundedCache(OM_CTX_SNAPSHOT_CACHE, nextRawSig, nextSnap, OM_CTX_SNAPSHOT_CACHE_MAX);
    }
    const nextSig = buildUpdateSignature(nextSnap);
    if (prevActive && nextOpts?.force !== true && !needFlushPending && st._lastUpdateSig === nextSig) {
      st._lastRawSig = nextRawSig;
      st._skipCount += 1;
      return;
    }
    renderAll(nextSnap, nextRawSig);
  }

  function cleanup() {
    if (st.disposed) return;
    stopCacheTimer();
    if (st.pointerRafId != null) {
      win?.cancelAnimationFrame?.(st.pointerRafId);
      st.pointerRafId = null;
    }
    if (st.resizeObserver) {
      try { st.resizeObserver.disconnect(); } catch { }
      st.resizeObserver = null;
    }
    try { doc.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
    try { win?.removeEventListener?.('focus', onVisibilityChange); } catch { }
    try { win?.removeEventListener?.('blur', onVisibilityChange); } catch { }
    try { win?.removeEventListener?.('resize', onVisibilityChange); } catch { }
    st.disposed = true;
    st.active = false;
    st.data = null;
    st._lastSnap = null;
    st.updateTimerFn = null;
    st.syncSelectedStepInPlace = null;
    st.expandedCats.clear();
    if (containerEl.__omCtxCtrl === handle) {
      delete containerEl.__omCtxCtrl;
    }
  }

  const handle = {
    update,
    setActive,
    setTheme(theme) {
      if (st.disposed) return;
      const prevTheme = st.opts?.theme || 'dark';
      st.opts = { ...st.opts, theme };
      scrollRoot.setAttribute('data-theme', theme);
      if (theme !== prevTheme) {
        st._lastRawSig = '';
        st._lastUpdateSig = '';
        if (st.active) {
          if (isContainerHiddenOrZeroSize()) {
            st.pendingRenderOnVisible = true;
            st._hiddenSkipCount += 1;
          } else {
            renderAll();
          }
        }
      }
    },
    setLang,
    cleanup,
    destroy: cleanup,
    selectStep: (stepIndex) => {
      const idx = Number(stepIndex);
      st.selectedStepIdx = idx;
      st.stepSelectionDismissed = false;
      if (st.disposed) return;
      if (typeof st.syncSelectedStepInPlace === 'function') st.syncSelectedStepInPlace(idx);
      else renderAll();
    },
    getState: () => ({
      lang: st.lang,
      active: st.active,
      chosen: st.chosen || null,
      timelineGroup: st.timelineGroup,
      timelineMetric: st.timelineMetric,
      selectedStepIdx: st.selectedStepIdx,
      eventFilter: st.eventFilter,
      fileFilter: st.fileFilter,
      cmdFilter: st.cmdFilter,
      expandedCats: Array.from(st.expandedCats),
      renderCount: st._renderCount || 0,
      skipCount: st._skipCount || 0,
      hiddenSkipCount: st._hiddenSkipCount || 0,
      snapshotCacheSize: OM_CTX_SNAPSHOT_CACHE.size,
      pendingRenderOnVisible: Boolean(st.pendingRenderOnVisible),
      motionPaused: scrollRoot.getAttribute('data-om-motion-paused') === 'true',
      timerActive: Boolean(st.timer)
    })
  };

  containerEl.__omCtxCtrl = handle;
  if (st.active && opts.force !== true && isContainerHiddenOrZeroSize()) {
    pauseForHiddenHost();
    st.pendingRenderOnVisible = true;
    st._hiddenSkipCount += 1;
  } else {
    renderAll();
  }
  return handle;
}

if (typeof window !== 'undefined') {
  window.renderContextInspectorInto = renderContextInspectorInto;
}

function resolveInspectorSourceLabel(sourceTag) {
  const norm = String(sourceTag || '').trim().toLowerCase();
  const key = INSPECTOR_SOURCE_LABEL_KEYS[norm];
  return key ? t(key) : '';
}

function appendSafeRenderedSnippet(container, text) {
  const lines = String(text || '').split(/\r?\n/);
  let inCode = false;
  let codeBuf = [];
  const flushCode = () => {
    if (!codeBuf.length) return;
    const pre = document.createElement('pre');
    pre.className = 'ctx-comp-preview-code';
    pre.textContent = codeBuf.join('\n');
    container.appendChild(pre);
    codeBuf = [];
  };

  for (const rawLine of lines.slice(0, 80)) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      if (inCode) {
        flushCode();
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(rawLine);
      continue;
    }
    if (!trimmed) continue;
    const row = document.createElement('div');
    if (trimmed.startsWith('#')) {
      row.style.cssText = 'font-weight:500;font-size:11.5px;margin:2px 0;color:var(--ctx-ck-text);';
      row.textContent = trimmed.replace(/^#+\s*/, '');
    } else if (/^[-*+]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      row.style.cssText = 'padding-left:8px;font-size:11px;line-height:1.45;color:var(--ctx-ck-subtext);';
      row.textContent = `• ${trimmed.replace(/^(?:[-*+]|\d+\.)\s+/, '')}`;
    } else {
      row.style.cssText = 'font-size:11px;line-height:1.45;color:var(--ctx-ck-subtext);word-break:break-word;';
      row.textContent = rawLine;
    }
    container.appendChild(row);
  }
  flushCode();
}

function filterAndSortInspectorEntries(entries, { query = '', sortBy = 'size', asstSub = 'all' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const filtered = (Array.isArray(entries) ? entries : []).filter(ent => {
    if (!ent) return false;
    if (asstSub && asstSub !== 'all') {
      const cat = String(ent.category || '');
      const sub = String(ent.subKind || '');
      if (asstSub === 'thinking' && cat !== 'thinking' && sub !== 'thinking') return false;
      if (asstSub === 'tools' && cat !== 'toolCalls' && cat !== 'tools' && sub !== 'tool_call') return false;
      if (asstSub === 'text' && cat !== 'assistant' && sub !== 'assistant') return false;
    }
    if (!q) return true;
    const hay = `${ent.label || ''} ${ent.category || ''} ${ent.preview || ''} ${ent.fullSnippet || ''} ${ent.sourceTag || ''}`.toLowerCase();
    return hay.includes(q);
  });

  const sorted = filtered.slice();
  if (sortBy === 'order') {
    sorted.sort((a, b) => (Number(a.seqOrder || 0) - Number(b.seqOrder || 0)) || (Number(a.stepIndex ?? 0) - Number(b.stepIndex ?? 0)));
  } else if (sortBy === 'name') {
    sorted.sort((a, b) => String(a.label || a.category || '').localeCompare(String(b.label || b.category || '')));
  } else {
    sorted.sort((a, b) => Number(b.tokens || 0) - Number(a.tokens || 0));
  }
  return sorted;
}

function omCtxIsPanelElementHidden(nodeEl) {
  if (!nodeEl) return false;
  if (typeof document !== 'undefined' && (document.hidden === true || document.visibilityState === 'hidden')) return true;
  let cur = nodeEl;
  let depth = 0;
  while (cur && depth < 16) {
    if (cur.hidden === true) return true;
    if (cur.getAttribute?.('aria-hidden') === 'true') return true;
    if (cur.style?.display === 'none' || cur.style?.visibility === 'hidden') return true;
    cur = cur.parentElement || cur.parentNode || null;
    depth += 1;
  }
  if (typeof nodeEl.getBoundingClientRect === 'function') {
    const r = nodeEl.getBoundingClientRect();
    if (r && Number(r.width) <= 0 && Number(r.height) <= 0) return true;
  }
  return false;
}

function renderContextInspectorView(breakdown, ctxInfo = {}) {
  const { tl, unaccTok = 0, usedDenom = 1, targetStepIndex = null } = ctxInfo;
  const viewMode = state.inspectorViewMode === 'slices' ? 'slices' : 'tree';
  const searchQuery = String(state.inspectorSearchQuery || '');
  const sortBy = state.inspectorSortBy || 'size';
  const asstSub = state.inspectorAsstSubFilter || 'all';
  const previewMode = state.inspectorPreviewMode === 'rendered' ? 'rendered' : 'raw';
  const activeLang = typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN';
  const activeTheme = (typeof document !== 'undefined' && document.documentElement?.getAttribute?.('data-theme')) || 'dark';

  setPillActive(el('btn-inspector-view-tree'), viewMode !== 'slices');
  setPillActive(el('btn-inspector-view-slices'), viewMode === 'slices');
  setPillActive(el('ctx-tree-mode-full'), state.ctxTreeMode !== 'delta');
  setPillActive(el('ctx-tree-mode-delta'), state.ctxTreeMode === 'delta');
  setPillActive(el('btn-inspector-sort-size'), sortBy === 'size');
  setPillActive(el('btn-inspector-sort-order'), sortBy === 'order');
  setPillActive(el('btn-inspector-sort-name'), sortBy === 'name');
  setPillActive(el('ctx-comp-preview-mode-raw'), previewMode !== 'rendered');
  setPillActive(el('ctx-comp-preview-mode-render'), previewMode === 'rendered');

  const asstWrap = el('ctx-inspector-asst-filters');
  if (asstWrap) {
    for (const btn of Array.from(asstWrap.querySelectorAll?.('[data-asst-sub]') || [])) {
      const active = btn.getAttribute('data-asst-sub') === asstSub;
      btn.classList?.toggle?.('active', active);
      btn.setAttribute?.('aria-pressed', active ? 'true' : 'false');
    }
  }

  const treeCovBadge = el('ctx-tree-coverage-badge');
  const treeScopeNote = el('ctx-tree-scope-note');
  const treeListEl = el('ctx-composition-tree-list');
  const slicesListEl = el('ctx-slices-list');

  if (treeCovBadge) {
    const cov = breakdown?.coverageScope || 'unavailable';
    treeCovBadge.setAttribute('data-basis', cov === 'host_only' ? 'server_usage' : (cov === 'unavailable' ? 'empty' : 'local_estimate'));
    treeCovBadge.textContent = cov === 'host_only' ? t('session.dual.basisHostOnly') : (breakdown?.estimatedTotalMedian > 0 ? `≈ ${short(breakdown.estimatedTotalMedian)}` : '—');
  }
  if (treeScopeNote) {
    if (breakdown?.stepScope === 'step_bounded' && breakdown?.targetStepIndex != null) {
      treeScopeNote.textContent = t('session.tree.scopeStepBounded', { step: breakdown.targetStepIndex });
    } else if (breakdown?.stepScope === 'session_approx') {
      treeScopeNote.textContent = t('session.tree.scopeSessionApprox');
    } else {
      treeScopeNote.textContent = t('session.tree.scopeSessionFull');
    }
  }
  if (treeScopeNote && state.ctxTreeMode === 'delta') {
    const anyDelta = (breakdown?.items || []).some((it) => it && it.deltaTokens != null && Number.isFinite(Number(it.deltaTokens)));
    if (!anyDelta) treeScopeNote.textContent = `${treeScopeNote.textContent} · ${t('session.tree.deltaUnavailable')}`;
  }

  if (treeListEl) treeListEl.hidden = viewMode === 'slices';
  if (slicesListEl) slicesListEl.hidden = viewMode !== 'slices';

  const activeListEl = viewMode === 'slices' ? slicesListEl : treeListEl;
  if (activeListEl && omCtxIsPanelElementHidden(activeListEl)) {
    return;
  }

  const rawItems = Array.isArray(breakdown?.items) ? breakdown.items : [];
  const filteredItems = rawItems
    .map(it => {
      const matchedEntries = filterAndSortInspectorEntries(
        (it.entries || []).map(e => ({ ...e, category: e.category || it.key })),
        { query: searchQuery, sortBy, asstSub }
      );
      return { ...it, filteredEntries: matchedEntries };
    })
    .filter(it => {
      if (asstSub === 'thinking' && it.key !== 'thinking') return false;
      if (asstSub === 'tools' && it.key !== 'tools' && it.key !== 'toolCalls') return false;
      if (asstSub === 'text' && it.key !== 'assistant') return false;
      if (!searchQuery.trim()) return true;
      const catLabel = String(t(`session.comp.cat.${it.key}`) || it.key).toLowerCase();
      return catLabel.includes(searchQuery.trim().toLowerCase()) || it.filteredEntries.length > 0;
    });

  if (sortBy === 'name') {
    filteredItems.sort((a, b) => String(t(`session.comp.cat.${a.key}`)).localeCompare(String(t(`session.comp.cat.${b.key}`))));
  } else if (sortBy === 'size') {
    filteredItems.sort((a, b) => Number(b.median || 0) - Number(a.median || 0));
  }

  let treeHash = 2166136261;
  treeHash = omCtxHashStr(treeHash, activeLang);
  treeHash = omCtxHashStr(treeHash, activeTheme);
  treeHash = omCtxHashStr(treeHash, t('session.tree.noEntries'));
  treeHash = omCtxHashStr(treeHash, state.ctxTreeMode || '');
  treeHash = omCtxHashStr(treeHash, state.ctxFocusedTreeCat || '');
  treeHash = omCtxHashStr(treeHash, state.inspectorSelectedEntryKey || '');
  treeHash = omCtxHashStr(treeHash, sortBy);
  treeHash = omCtxHashStr(treeHash, asstSub);
  treeHash = omCtxHashStr(treeHash, searchQuery);
  treeHash = omCtxHashNum(treeHash, unaccTok);
  treeHash = omCtxHashNum(treeHash, usedDenom);
  treeHash = omCtxHashNum(treeHash, targetStepIndex ?? -1);
  if (state.expandedTreeCats && typeof state.expandedTreeCats.size === 'number') {
    const expSorted = Array.from(state.expandedTreeCats).sort();
    for (let i = 0; i < expSorted.length; i += 1) treeHash = omCtxHashStr(treeHash, expSorted[i]);
  }
  for (let i = 0; i < filteredItems.length; i += 1) {
    const it = filteredItems[i];
    treeHash = omCtxHashStr(treeHash, it.key);
    treeHash = omCtxHashNum(treeHash, it.median ?? 0);
    treeHash = omCtxHashNum(treeHash, it.count ?? 0);
    treeHash = omCtxHashNum(treeHash, it.pctOfUsed ?? it.pct ?? 0);
    treeHash = omCtxHashNum(treeHash, it.deltaTokens ?? -1);
    const ents = it.filteredEntries || [];
    treeHash = omCtxHashNum(treeHash, ents.length);
    if (state.expandedTreeCats?.has?.(it.key)) {
      const cap = Math.min(24, ents.length);
      for (let j = 0; j < cap; j += 1) {
        const e = ents[j];
        treeHash = omCtxHashNum(treeHash, e.stepIndex ?? -1);
        treeHash = omCtxHashNum(treeHash, e.tokens || 0);
        treeHash = omCtxHashStr(treeHash, e.sourceTag || '');
        treeHash = omCtxHashStr(treeHash, e.label || '');
        treeHash = omCtxHashStr(treeHash, e.preview || '');
      }
    }
  }
  const treeSig = `${filteredItems.length}:${treeHash.toString(36)}`;
  const treeUnchanged = Boolean(treeSig) && treeListEl && treeListEl.__agTreeSig === treeSig;
  if (treeListEl && viewMode !== 'slices' && !treeUnchanged) {
    treeListEl.__agTreeSig = treeSig;
    treeListEl.replaceChildren();
    if (!filteredItems.length && unaccTok <= 0) {
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'timeline-turn-meta';
      emptyDiv.textContent = t('session.tree.noEntries');
      treeListEl.appendChild(emptyDiv);
    } else {
      const renderTreeNode = (key, color, titleText, countVal, tokVal, pctVal, deltaTokVal, entriesList) => {
        const isOpen = state.expandedTreeCats?.has?.(key);
        const isFocused = state.ctxFocusedTreeCat === key;
        const wrap = document.createElement('div');
        wrap.className = `ctx-tree-node${isFocused ? ' is-focused' : ''}`;
        wrap.setAttribute('data-tree-cat', key);

        const hdr = document.createElement('button');
        hdr.type = 'button';
        hdr.className = 'ctx-tree-node-hdr';
        hdr.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        const left = document.createElement('span');
        left.className = 'ctx-tree-node-left';
        const sw = document.createElement('i');
        sw.className = 'key-seg-swatch';
        sw.style.background = color;
        const titleSp = document.createElement('span');
        titleSp.textContent = titleText;
        const cntSp = document.createElement('span');
        cntSp.className = 'ctx-ov-meta-pill';
        cntSp.textContent = t('session.tree.itemsCount', { n: countVal || 0 });
        left.appendChild(sw);
        left.appendChild(titleSp);
        left.appendChild(cntSp);

        const right = document.createElement('span');
        right.className = 'ctx-tree-node-right';
        if (state.ctxTreeMode === 'delta' && deltaTokVal != null) {
          right.textContent = `${deltaTokVal > 0 ? '+' : ''}${short(deltaTokVal)} · ${tokVal > 0 ? short(tokVal) : '0'} ${isOpen ? '▴' : '▾'}`;
        } else {
          right.textContent = `${tokVal > 0 ? short(tokVal) : '0'} · ${pctVal ?? 0}% ${isOpen ? '▴' : '▾'}`;
        }
        hdr.appendChild(left);
        hdr.appendChild(right);
        hdr.addEventListener('keydown', (ev) => {
          if (!ev || ev.altKey || ev.ctrlKey || ev.metaKey) return;
          if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(ev.key)) return;
          const allHdrs = treeListEl.querySelectorAll ? Array.from(treeListEl.querySelectorAll('.ctx-tree-node-hdr')) : [];
          const idx = allHdrs.indexOf(hdr);
          if (idx < 0 || allHdrs.length < 2) return;
          ev.preventDefault();
          const nextIdx = ev.key === 'Home'
            ? 0
            : (ev.key === 'End'
              ? allHdrs.length - 1
              : (idx + (ev.key === 'ArrowDown' ? 1 : -1) + allHdrs.length) % allHdrs.length);
          allHdrs[nextIdx]?.focus?.({ preventScroll: true });
        });
        hdr.addEventListener('click', () => {
          if (!state.expandedTreeCats) state.expandedTreeCats = new Set();
          if (state.expandedTreeCats.has(key)) state.expandedTreeCats.delete(key);
          else state.expandedTreeCats.add(key);
          state.ctxFocusedTreeCat = key;
          state.inspectorSelectedSliceId = null;
          renderSessionBentoSections();
        });
        wrap.appendChild(hdr);

        if (isOpen) {
          const body = document.createElement('div');
          body.className = 'ctx-tree-node-body';
          const list = Array.isArray(entriesList) ? entriesList : [];
          if (!list.length) {
            const noE = document.createElement('div');
            noE.className = 'ctx-tree-entry';
            noE.textContent = t('session.tree.noEntries');
            body.appendChild(noE);
          } else {
            for (const ent of list.slice(0, 24)) {
              const entryKey = `${key}::${ent.id || ent.seqOrder || ent.stepIndex || ''}::${ent.label || ''}::${ent.tokens || 0}`;
              const isEntrySel = state.inspectorSelectedEntryKey === entryKey;
              const entryLine = document.createElement('div');
              entryLine.className = 'ctx-tree-entry-line';
              entryLine.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
              const row = document.createElement('div');
              row.className = 'ctx-tree-entry';
              row.setAttribute('role', 'button');
              row.setAttribute('tabindex', '0');
              row.setAttribute('data-entry-key', entryKey);
              row.setAttribute('aria-pressed', isEntrySel ? 'true' : 'false');
              if (isEntrySel) row.classList?.add?.('is-selected');
              row.style.cssText = 'flex:1;min-width:0;';
              const pEl = document.createElement('span');
              pEl.className = 'ctx-tree-entry-preview';
              const safePrev = typeof sanitizeCompositionPreview === 'function' ? sanitizeCompositionPreview(ent.preview || ent.label, 96) : (ent.preview || ent.label);
              pEl.textContent = `S${ent.stepIndex ?? '?'} · ${safePrev || ent.label}`;
              pEl.title = safePrev || ent.label;

              const srcLbl = resolveInspectorSourceLabel(ent.sourceTag);
              const metaWrap = document.createElement('span');
              metaWrap.style.cssText = 'display:inline-flex;align-items:center;gap:4px;flex-shrink:0;';
              if (srcLbl) {
                const srcBadge = document.createElement('span');
                srcBadge.className = 'ctx-ov-meta-pill';
                srcBadge.textContent = srcLbl;
                metaWrap.appendChild(srcBadge);
              }
              const vEl = document.createElement('span');
              vEl.textContent = `≈${short(ent.tokens || 0)}`;
              metaWrap.appendChild(vEl);
              row.appendChild(pEl);
              row.appendChild(metaWrap);
              row.addEventListener('keydown', (ev) => {
                if (!ev || ev.altKey || ev.ctrlKey || ev.metaKey) return;
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault();
                  row.click();
                  return;
                }
                if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                  const rows = body.querySelectorAll ? Array.from(body.querySelectorAll('.ctx-tree-entry[tabindex="0"]')) : [];
                  const rIdx = rows.indexOf(row);
                  if (rIdx >= 0 && rows.length > 1) {
                    ev.preventDefault();
                    const nextIdx = Math.max(0, Math.min(rows.length - 1, rIdx + (ev.key === 'ArrowDown' ? 1 : -1)));
                    rows[nextIdx]?.focus?.({ preventScroll: true });
                  }
                }
              });
              row.addEventListener('click', () => {
                if (state.inspectorSelectedEntryKey === entryKey && omCtxSecondClickDismissEnabled()) {
                  state.inspectorSelectedEntryKey = null;
                  state.inspectorSelectedEntry = null;
                  state.ctxFocusedTreeCat = '__none__';
                } else {
                  state.ctxFocusedTreeCat = key;
                  state.inspectorSelectedEntryKey = entryKey;
                  state.inspectorSelectedEntry = ent;
                }
                renderSessionBentoSections();
              });
              entryLine.appendChild(row);
              if (ent.stepIndex != null) {
                const jBtn = document.createElement('button');
                jBtn.type = 'button';
                jBtn.className = 'ctx-jump-step-btn';
                jBtn.textContent = `S${ent.stepIndex}`;
                jBtn.addEventListener('click', (ev) => {
                  ev?.stopPropagation?.();
                  jumpToStepOrTurn({ stepIndex: ent.stepIndex });
                });
                entryLine.appendChild(jBtn);
              }
              body.appendChild(entryLine);
            }
          }
          wrap.appendChild(body);
        }
        return wrap;
      };

      for (const it of filteredItems) {
        treeListEl.appendChild(renderTreeNode(
          it.key,
          CTX_COMP_COLOR_MAP[it.key] || 'var(--ag-viz-system-mid, #8693A8)',
          t(`session.comp.cat.${it.key}`),
          it.filteredEntries.length || it.count,
          it.median,
          it.pctOfUsed ?? it.pct,
          it.deltaTokens,
          it.filteredEntries
        ));
      }
      if (unaccTok > 0 && !searchQuery.trim() && asstSub === 'all') {
        const uPct = usedDenom > 0 ? Math.round((unaccTok / usedDenom) * 1000) / 10 : 0;
        treeListEl.appendChild(renderTreeNode(
          'unaccounted',
          'var(--ag-viz-system-mid, #8693A8)',
          t('session.dual.unaccounted'),
          1,
          unaccTok,
          uPct,
          null,
          [{ stepIndex: targetStepIndex, label: 'overhead', tokens: unaccTok, preview: t('session.dual.unaccountedTip') }]
        ));
      }
    }
  }

  const rawSlices = Array.isArray(breakdown?.sequentialSlices) ? breakdown.sequentialSlices : [];
  let displaySlices = filterAndSortInspectorEntries(rawSlices, { query: searchQuery, sortBy, asstSub });
  if (sortBy === 'order') {
    displaySlices = displaySlices.slice().reverse();
  }
  if (slicesListEl && viewMode === 'slices') {
    let sliceHash = 2166136261;
    sliceHash = omCtxHashStr(sliceHash, activeLang);
    sliceHash = omCtxHashStr(sliceHash, activeTheme);
    sliceHash = omCtxHashStr(sliceHash, state.inspectorSelectedSliceId || '');
    sliceHash = omCtxHashStr(sliceHash, sortBy);
    sliceHash = omCtxHashStr(sliceHash, asstSub);
    sliceHash = omCtxHashStr(sliceHash, searchQuery);
    const sliceCap = Math.min(80, displaySlices.length);
    for (let i = 0; i < sliceCap; i += 1) {
      const sl = displaySlices[i];
      sliceHash = omCtxHashStr(sliceHash, sl.id || i);
      sliceHash = omCtxHashNum(sliceHash, sl.tokens || 0);
      sliceHash = omCtxHashStr(sliceHash, sl.label || '');
      sliceHash = omCtxHashStr(sliceHash, sl.preview || '');
    }
    const sliceSig = `${displaySlices.length}:${sliceHash.toString(36)}`;
    if (slicesListEl.__agSlicesSig !== sliceSig) {
      slicesListEl.__agSlicesSig = sliceSig;
      slicesListEl.replaceChildren();
      if (!displaySlices.length) {
        const emptySl = document.createElement('div');
        emptySl.className = 'timeline-turn-meta';
        emptySl.textContent = t('session.tree.noEntries');
        slicesListEl.appendChild(emptySl);
      } else {
        for (let i = 0; i < sliceCap; i++) {
          const sl = displaySlices[i];
          const sliceId = sl.id || `slice-${i}`;
          const card = document.createElement('div');
          const isSel = state.inspectorSelectedSliceId === sliceId;
          card.className = `ctx-slice-card${isSel ? ' is-selected' : ''}`;
          card.setAttribute('data-slice-id', sliceId);
          card.setAttribute('role', 'button');
          card.setAttribute('tabindex', '0');
          card.setAttribute('aria-pressed', isSel ? 'true' : 'false');

          const top = document.createElement('div');
          top.className = 'ctx-slice-top';
          const leftWrap = document.createElement('span');
          leftWrap.style.cssText = 'display:inline-flex;align-items:center;gap:5px;min-width:0;';
          const seqTag = document.createElement('span');
          seqTag.className = 'ctx-ov-meta-pill';
          seqTag.textContent = `#${sl.seqOrder || i + 1}`;
          const catDot = document.createElement('i');
          catDot.className = 'key-seg-swatch';
          catDot.style.background = CTX_COMP_COLOR_MAP[sl.category] || 'var(--ag-viz-system-mid, #8693A8)';
          const nameEl = document.createElement('span');
          nameEl.style.cssText = 'font-weight:450;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
          nameEl.textContent = sl.label || t(`session.comp.cat.${sl.category}`);
          leftWrap.appendChild(seqTag);
          leftWrap.appendChild(catDot);
          leftWrap.appendChild(nameEl);

          const rightWrap = document.createElement('span');
          rightWrap.style.cssText = 'display:inline-flex;align-items:center;gap:5px;flex-shrink:0;';
          const srcTxt = resolveInspectorSourceLabel(sl.sourceTag);
          if (srcTxt) {
            const srcSp = document.createElement('span');
            srcSp.className = 'ctx-ov-meta-pill';
            srcSp.textContent = srcTxt;
            rightWrap.appendChild(srcSp);
          }
          const tokSp = document.createElement('span');
          tokSp.textContent = `≈${short(sl.tokens || 0)}`;
          rightWrap.appendChild(tokSp);

          top.appendChild(leftWrap);
          top.appendChild(rightWrap);
          const sub = document.createElement('div');
          sub.style.cssText = 'font-size:10.5px;color:var(--ctx-ck-subtext);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
          sub.textContent = sl.preview || '—';

          card.appendChild(top);
          card.appendChild(sub);
          card.addEventListener('keydown', (ev) => {
            if (!ev || ev.altKey || ev.ctrlKey || ev.metaKey) return;
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              card.click();
              return;
            }
            if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(ev.key)) {
              const cards = slicesListEl.querySelectorAll ? Array.from(slicesListEl.querySelectorAll('.ctx-slice-card[tabindex="0"]')) : [];
              const cIdx = cards.indexOf(card);
              if (cIdx >= 0 && cards.length > 1) {
                ev.preventDefault();
                const nextIdx = ev.key === 'Home'
                  ? 0
                  : (ev.key === 'End'
                    ? cards.length - 1
                    : (cIdx + (ev.key === 'ArrowDown' ? 1 : -1) + cards.length) % cards.length);
                cards[nextIdx]?.focus?.({ preventScroll: true });
              }
            }
          });
          card.addEventListener('click', () => {
            if (state.inspectorSelectedSliceId === sliceId && omCtxSecondClickDismissEnabled()) {
              state.inspectorSelectedSliceId = '__none__';
              state.inspectorSelectedEntry = null;
              state.inspectorSelectedEntryKey = null;
            } else {
              state.inspectorSelectedSliceId = sliceId;
              state.inspectorSelectedEntry = sl;
              state.ctxFocusedTreeCat = sl.category || state.ctxFocusedTreeCat;
            }
            renderSessionBentoSections();
          });
          slicesListEl.appendChild(card);
        }
      }
    }
  }

  const prevTitleEl = el('ctx-comp-preview-title');
  const prevMetaEl = el('ctx-comp-preview-meta');
  const prevBodyEl = el('ctx-comp-preview-body');
  if (prevBodyEl) {
    const previewNodes = [...(breakdown?.items || [])];
    if (unaccTok > 0) {
      previewNodes.push({
        key: 'unaccounted',
        median: unaccTok,
        count: 1,
        entries: [{ stepIndex: targetStepIndex, label: 'overhead', tokens: unaccTok, preview: t('session.dual.unaccountedTip') }]
      });
    }
    const chosenCat = state.ctxFocusedTreeCat === '__none__'
      ? null
      : (previewNodes.find(n => n.key === state.ctxFocusedTreeCat)
        || previewNodes.find(n => n.median > 0 || (Array.isArray(n.entries) && n.entries.length > 0))
        || previewNodes[0]
        || null);
    prevBodyEl.replaceChildren();

    let previewEntries = [];
    if (viewMode === 'slices' && displaySlices.length) {
      const pickedSlice = state.inspectorSelectedSliceId === '__none__'
        ? null
        : (displaySlices.find((s, i) => (s.id || `slice-${i}`) === state.inspectorSelectedSliceId) || displaySlices[0]);
      if (!pickedSlice) {
        if (prevTitleEl) prevTitleEl.textContent = t('session.tree.previewPlaceholder');
        if (prevMetaEl) prevMetaEl.textContent = '—';
        previewEntries = [];
      } else {
        if (prevTitleEl) prevTitleEl.textContent = `${pickedSlice.label || t(`session.comp.cat.${pickedSlice.category}`)} · #${pickedSlice.seqOrder || 1}`;
        if (prevMetaEl) prevMetaEl.textContent = `≈${short(pickedSlice.tokens || 0)} · ${pickedSlice.lineCount || 0} L`;
        previewEntries = [pickedSlice];
      }
    } else if (!chosenCat) {
      if (prevTitleEl) prevTitleEl.textContent = t('session.tree.previewPlaceholder');
      if (prevMetaEl) prevMetaEl.textContent = '—';
    } else {
      const catTitle = chosenCat.key === 'unaccounted' ? t('session.dual.unaccounted') : t(`session.comp.cat.${chosenCat.key}`);
      if (prevTitleEl) prevTitleEl.textContent = t('session.tree.selectedHeader', { name: catTitle });
      const entries = filterAndSortInspectorEntries(chosenCat.entries || [], { query: searchQuery, sortBy });
      if (prevMetaEl) prevMetaEl.textContent = t('session.tree.previewCount', { n: short(chosenCat.median || 0), count: chosenCat.count ?? entries.length });
      previewEntries = entries.slice(0, 12);
    }

    const copyChunks = [];
    if (!previewEntries.length) {
      const emptyMsg = document.createElement('div');
      emptyMsg.className = 'timeline-turn-meta';
      emptyMsg.textContent = t('session.tree.noEntries');
      prevBodyEl.appendChild(emptyMsg);
    } else {
      for (const ent of previewEntries) {
        const box = document.createElement('div');
        box.className = 'ctx-comp-preview-entry';
        const top = document.createElement('div');
        top.className = 'ctx-comp-preview-entry-top';
        const lblSp = document.createElement('span');
        lblSp.textContent = ent.label || t(`session.comp.cat.${ent.category || 'system'}`);
        const rightWrap = document.createElement('span');
        rightWrap.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
        const srcText = resolveInspectorSourceLabel(ent.sourceTag);
        if (srcText) {
          const srcPill = document.createElement('span');
          srcPill.className = 'ctx-ov-meta-pill';
          srcPill.textContent = srcText;
          rightWrap.appendChild(srcPill);
        }
        const tokSp = document.createElement('span');
        tokSp.textContent = `≈${short(ent.tokens || 0)}`;
        rightWrap.appendChild(tokSp);
        if (ent.stepIndex != null) {
          const jBtn = document.createElement('button');
          jBtn.type = 'button';
          jBtn.className = 'ctx-jump-step-btn';
          jBtn.textContent = `S${ent.stepIndex}`;
          jBtn.addEventListener('click', (ev) => {
            ev?.stopPropagation?.();
            jumpToStepOrTurn({ stepIndex: ent.stepIndex });
          });
          rightWrap.appendChild(jBtn);
        }
        top.appendChild(lblSp);
        top.appendChild(rightWrap);
        box.appendChild(top);

        const snippetRaw = typeof sanitizeCompositionPreview === 'function'
          ? sanitizeCompositionPreview(ent.fullSnippet || ent.preview || ent.label || '', 1200)
          : String(ent.fullSnippet || ent.preview || ent.label || '').slice(0, 1200);
        copyChunks.push(snippetRaw);
        if (previewMode === 'rendered') {
          const renBox = document.createElement('div');
          renBox.className = 'ctx-comp-preview-rendered';
          appendSafeRenderedSnippet(renBox, snippetRaw);
          box.appendChild(renBox);
        } else {
          const pre = document.createElement('pre');
          pre.className = 'ctx-comp-preview-code';
          pre.textContent = snippetRaw.slice(0, 420);
          box.appendChild(pre);
        }
        prevBodyEl.appendChild(box);
      }
    }
    state.inspectorCurrentPreviewText = copyChunks.join('\n\n---\n\n');
  }

  const attBox = el('ctx-inspector-attachments');
  if (attBox) {
    const attList = Array.isArray(tl?.attachmentsDetail) && tl.attachmentsDetail.length
      ? tl.attachmentsDetail
      : (Array.isArray(state.scan?.session?.attachmentsDetail) ? state.scan.session.attachmentsDetail : []);
    attBox.replaceChildren();
    if (!attList.length) {
      attBox.hidden = true;
    } else {
      attBox.hidden = false;
      const hdr = document.createElement('div');
      hdr.style.cssText = 'font-size:10.5px;font-weight:450;color:var(--ctx-ck-subtext);margin-bottom:4px;grid-column:1 / -1;';
      hdr.textContent = `${t('session.inspector.attachmentsTitle')} · ${attList.length}`;
      attBox.appendChild(hdr);
      for (const att of attList.slice(0, 12)) {
        const card = document.createElement('div');
        card.className = 'ctx-att-card';
        const titleEl = document.createElement('div');
        titleEl.style.cssText = 'font-weight:450;color:var(--ctx-ck-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        titleEl.textContent = att.name || 'attachment';
        const metaParts = [];
        if (att.mime) metaParts.push(att.mime);
        if (att.dimensions) metaParts.push(att.dimensions);
        if (att.sizeBytes > 0) metaParts.push(`${Math.max(1, Math.round(att.sizeBytes / 1024))}KB`);
        if (att.estimatedTokens > 0) metaParts.push(`≈${short(att.estimatedTokens)} tok`);
        const metaEl = document.createElement('div');
        metaEl.style.cssText = 'font-size:10px;color:var(--ctx-ck-subtext);';
        metaEl.textContent = metaParts.join(' · ') || '—';
        card.appendChild(titleEl);
        card.appendChild(metaEl);
        attBox.appendChild(card);
      }
    }
  }
}

function initContextInspectorControls() {
  const bindBtn = (id, fn) => {
    const node = el(id);
    if (node && !node._inspectorBound) {
      node._inspectorBound = true;
      node.addEventListener('click', fn);
    }
  };

  bindBtn('btn-inspector-view-tree', () => {
    state.inspectorViewMode = 'tree';
    renderSessionBentoSections();
  });
  bindBtn('btn-inspector-view-slices', () => {
    state.inspectorViewMode = 'slices';
    renderSessionBentoSections();
  });
  bindBtn('btn-inspector-sort-size', () => {
    state.inspectorSortBy = 'size';
    renderSessionBentoSections();
  });
  bindBtn('btn-inspector-sort-order', () => {
    state.inspectorSortBy = 'order';
    renderSessionBentoSections();
  });
  bindBtn('btn-inspector-sort-name', () => {
    state.inspectorSortBy = 'name';
    renderSessionBentoSections();
  });
  bindBtn('ctx-comp-preview-mode-raw', () => {
    state.inspectorPreviewMode = 'raw';
    renderSessionBentoSections();
  });
  bindBtn('ctx-comp-preview-mode-render', () => {
    state.inspectorPreviewMode = 'rendered';
    renderSessionBentoSections();
  });

  const searchInp = el('inp-inspector-search');
  if (searchInp && !searchInp._inspectorBound) {
    searchInp._inspectorBound = true;
    let searchComposing = false;
    searchInp.addEventListener('compositionstart', () => {
      searchComposing = true;
    });
    searchInp.addEventListener('compositionend', () => {
      searchComposing = false;
      state.inspectorSearchQuery = searchInp.value || '';
      renderSessionBentoSections();
    });
    searchInp.addEventListener('blur', () => {
      searchComposing = false;
    });
    searchInp.addEventListener('input', (ev) => {
      if (searchComposing || ev?.isComposing) return;
      state.inspectorSearchQuery = searchInp.value || '';
      renderSessionBentoSections();
    });
    searchInp.addEventListener('keydown', (ev) => {
      if (searchComposing || ev?.isComposing || ev?.keyCode === 229) return;
      if (ev && ev.key === 'Escape' && (searchInp.value || state.inspectorSearchQuery)) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        searchInp.value = '';
        state.inspectorSearchQuery = '';
        renderSessionBentoSections();
      }
    });
  }

  const asstWrap = el('ctx-inspector-asst-filters');
  if (asstWrap && !asstWrap._inspectorBound) {
    asstWrap._inspectorBound = true;
    asstWrap.addEventListener('click', (ev) => {
      const btn = ev?.target?.closest?.('[data-asst-sub]');
      if (!btn) return;
      const nextSub = btn.getAttribute('data-asst-sub') || 'all';
      state.inspectorAsstSubFilter = (nextSub !== 'all' && state.inspectorAsstSubFilter === nextSub && omCtxSecondClickDismissEnabled())
        ? 'all'
        : nextSub;
      renderSessionBentoSections();
    });
    asstWrap.addEventListener('keydown', (ev) => {
      const k = String(ev?.key || '');
      if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
      const btn = ev?.target?.closest?.('[data-asst-sub]');
      if (!btn) return;
      const btns = Array.from(asstWrap.querySelectorAll?.('[data-asst-sub]:not([disabled])') || []);
      const idx = btns.indexOf(btn);
      if (idx < 0 || btns.length < 2) return;
      ev.preventDefault?.();
      const nextIdx = k === 'Home' ? 0 : (k === 'End' ? btns.length - 1 : (idx + (k === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length);
      const nextBtn = btns[nextIdx];
      if (nextBtn) {
        try { nextBtn.focus?.({ preventScroll: true }); } catch { }
        nextBtn.click?.();
      }
    });
  }

  bindBtn('btn-comp-preview-copy', () => {
    const btn = el('btn-comp-preview-copy');
    const txt = String(state.inspectorCurrentPreviewText || '');
    if (!txt) return;
    const writeFn = typeof navigator !== 'undefined' && typeof navigator?.clipboard?.writeText === 'function'
      ? () => navigator.clipboard.writeText(txt)
      : null;
    if (!writeFn) return;
    Promise.resolve()
      .then(() => writeFn())
      .then(() => {
        if (!btn) return;
        btn.textContent = t('session.inspector.copiedBtn');
        if (inspectorCopyResetTimer) clearTimeout(inspectorCopyResetTimer);
        inspectorCopyResetTimer = setTimeout(() => {
          if (btn) btn.textContent = t('session.inspector.copyBtn');
        }, 1400);
      })
      .catch(() => { });
  });
}
