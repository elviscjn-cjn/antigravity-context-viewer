const COLLAB_STATUS_COLORS = {
  running: 'var(--ag-viz-fresh-strong, #3B6FD8)',
  in_progress: 'var(--ag-viz-fresh-strong, #3B6FD8)',
  pending: 'var(--ag-viz-status-warn, #946014)',
  completed: 'var(--ag-viz-status-ok, #2F7A40)',
  failed: 'var(--ag-viz-status-error, #C53030)'
};

const OM_COLLAB_STYLE_ID = 'ag-om-agent-collab-view-style';
const OM_COLLAB_SUBTABS = ['overview', 'board', 'members', 'graph'];
const OM_COLLAB_DEFAULT_SEARCH_DEBOUNCE_MS = 120;
let omCollabInstanceSeq = 0;

const OM_COLLAB_I18N = {
  'zh-CN': {
    bannerTitle: '多 Agent 编队',
    bannerSub: '在同一时间线上观察主 Agent 与子 Agent 的实时上下文、协作泳道与委派任务',
    statAgents: 'Agent 数',
    statRunning: '运行中',
    statTasks: '工作项',
    statMessages: '消息数',
    networkTitle: 'Agent 网络',
    networkSub: '点击节点高亮并联动右侧协作记录与事件检查',
    currentTag: '当前',
    stepsSuffix: '步',
    turnsSuffix: '轮',
    emptySubagent: '还没有子 Agent · 当 Agent 通过 subagent 工具委派任务时，网络会在这里展开',
    crossTitle: '跨 Agent 协作',
    recordsLabel: '条记录',
    lanesLabel: '条泳道',
    sortOldest: '最早',
    sortNewest: '最新',
    searchAgent: '搜索 Agent',
    emptyCross: '这个编队还没有跨 Agent 事件',
    tasksTitle: '协作任务',
    tasksTotalSuffix: '个工作项',
    filterAll: '全部',
    statusRunning: '进行中',
    statusPending: '待处理',
    statusDone: '已完成',
    emptyTasks: '暂无任务 · 团队任务与子 Agent 委派会在这里出现',
    eventsTitle: '事件检查',
    filterMsg: '消息',
    filterReport: '回报',
    filterDelegate: '委派',
    searchEvent: '搜索事件',
    emptyEvents: '这个编队还没有跨 Agent 事件',
    selectEventHint: '选择左侧事件节点查看完整记录',
    mainAgentFallback: '主 Agent',
    graphTitle: '编队拓扑',
    inspectorTitle: 'Agent 明细',
    inspCalls: '调用',
    inspDuration: '耗时',
    inspTps: '吞吐',
    inspContext: '上下文',
    inspModels: '模型',
    inspModelCalls: '次',
    inspConfidence: '归属',
    inspParentStep: '来源步',
    inspNoModels: '无模型记录',
    closeLabel: '关闭',
    subOverview: '概览',
    subBoard: '看板',
    subMembers: '成员',
    subGraph: '关系图',
    ovMembers: '成员',
    ovRecent: '最近活动',
    ovGoal: '目标',
    relGraphTitle: '成员关系图',
    subComms: '协作',
    subEvents: '事件'
  },
  'zh-TW': {
    bannerTitle: '多 Agent 編隊',
    bannerSub: '在同一時間線上觀察主 Agent 與子 Agent 的即時上下文、協作泳道與委派任務',
    statAgents: 'Agent 數',
    statRunning: '執行中',
    statTasks: '工作項',
    statMessages: '訊息數',
    networkTitle: 'Agent 網路',
    networkSub: '點擊節點高亮並聯動右側協作記錄與事件檢查',
    currentTag: '目前',
    stepsSuffix: '步',
    turnsSuffix: '輪',
    emptySubagent: '還沒有子 Agent · 當 Agent 透過 subagent 工具委派任務時，網路會在這裡展開',
    crossTitle: '跨 Agent 協作',
    recordsLabel: '筆記錄',
    lanesLabel: '條泳道',
    sortOldest: '最早',
    sortNewest: '最新',
    searchAgent: '搜尋 Agent',
    emptyCross: '這個編隊還沒有跨 Agent 事件',
    tasksTitle: '協作任務',
    tasksTotalSuffix: '個工作項',
    filterAll: '全部',
    statusRunning: '進行中',
    statusPending: '待處理',
    statusDone: '已完成',
    emptyTasks: '暫無任務 · 團隊任務與子 Agent 委派會在這裡出現',
    eventsTitle: '事件檢查',
    filterMsg: '訊息',
    filterReport: '回報',
    filterDelegate: '委派',
    searchEvent: '搜尋事件',
    emptyEvents: '這個編隊還沒有跨 Agent 事件',
    selectEventHint: '選擇左側事件節點查看完整記錄',
    mainAgentFallback: '主 Agent',
    graphTitle: '編隊拓撲',
    inspectorTitle: 'Agent 明細',
    inspCalls: '呼叫',
    inspDuration: '耗時',
    inspTps: '吞吐',
    inspContext: '上下文',
    inspModels: '模型',
    inspModelCalls: '次',
    inspConfidence: '歸屬',
    inspParentStep: '來源步',
    inspNoModels: '無模型記錄',
    closeLabel: '關閉',
    subOverview: '概覽',
    subBoard: '看板',
    subMembers: '成員',
    subGraph: '關係圖',
    ovMembers: '成員',
    ovRecent: '最近活動',
    ovGoal: '目標',
    relGraphTitle: '成員關係圖',
    subComms: '協作',
    subEvents: '事件'
  },
  en: {
    bannerTitle: 'Multi-Agent Squad',
    bannerSub: 'Observe live context, collaboration lanes, and delegated tasks on one timeline',
    statAgents: 'Agents',
    statRunning: 'Running',
    statTasks: 'Work Items',
    statMessages: 'Messages',
    networkTitle: 'Agent Network',
    networkSub: 'Click any node to highlight and filter collaboration panels',
    currentTag: 'Active',
    stepsSuffix: 'steps',
    turnsSuffix: 'turns',
    emptySubagent: 'No subagents yet · The network expands here when the agent delegates via subagent tools',
    crossTitle: 'Cross-Agent Collaboration',
    recordsLabel: 'records',
    lanesLabel: 'lanes',
    sortOldest: 'Oldest',
    sortNewest: 'Newest',
    searchAgent: 'Search agent',
    emptyCross: 'No cross-agent events in this squad yet',
    tasksTitle: 'Collaboration Tasks',
    tasksTotalSuffix: 'items',
    filterAll: 'All',
    statusRunning: 'In Progress',
    statusPending: 'Pending',
    statusDone: 'Completed',
    emptyTasks: 'No tasks yet · Delegated work items appear here',
    eventsTitle: 'Event Inspector',
    filterMsg: 'Message',
    filterReport: 'Report',
    filterDelegate: 'Delegate',
    searchEvent: 'Search events',
    emptyEvents: 'No cross-agent events in this squad yet',
    selectEventHint: 'Select an event on the left to inspect full details',
    mainAgentFallback: 'Main Agent',
    graphTitle: 'Fleet topology',
    inspectorTitle: 'Agent detail',
    inspCalls: 'Calls',
    inspDuration: 'Duration',
    inspTps: 'Throughput',
    inspContext: 'Context',
    inspModels: 'Models',
    inspModelCalls: 'calls',
    inspConfidence: 'Attribution',
    inspParentStep: 'Source step',
    inspNoModels: 'No model records',
    closeLabel: 'Close',
    subOverview: 'Overview',
    subBoard: 'Board',
    subMembers: 'Members',
    subGraph: 'Graph',
    ovMembers: 'Members',
    ovRecent: 'Recent activity',
    ovGoal: 'Goal',
    relGraphTitle: 'Agent relation graph',
    subComms: 'Comms',
    subEvents: 'Events'
  }
};

function omCollabResolveLang(lang) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
    return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN'));
  }
  const raw = String(lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN') || 'zh-CN').toLowerCase();
  if (raw.includes('tw') || raw.includes('hk') || raw.includes('hant')) return 'zh-TW';
  if (raw.startsWith('en')) return 'en';
  return 'zh-CN';
}

function omCollabGetCopy(lang) {
  const norm = omCollabResolveLang(lang);
  if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
    return globalThis.__AG_LOCALIZE_DICT__(norm, OM_COLLAB_I18N, 'collab');
  }
  return OM_COLLAB_I18N[norm] || OM_COLLAB_I18N['zh-CN'];
}

function omCollabShort(n) {
  if (typeof short === 'function') return short(n);
  const v = Number(n || 0);
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}

function omCollabDur(sec) {
  const v = Number(sec || 0);
  if (!Number.isFinite(v) || v <= 0) return '0s';
  if (v < 60) return `${v.toFixed(v < 10 ? 1 : 0)}s`;
  const m = Math.floor(v / 60);
  const s = Math.round(v % 60);
  return s > 0 ? `${m}m${s}s` : `${m}m`;
}

function omCollabEnsureStyles(containerEl) {
  if (!containerEl) return;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;
  const root = typeof containerEl.getRootNode === 'function' ? containerEl.getRootNode() : doc;
  const target = root && root.nodeType === 11 ? root : (doc.head || containerEl);
  if (!target || target.querySelector?.(`#${OM_COLLAB_STYLE_ID}`)) return;
  const st = doc.createElement('style');
  st.id = OM_COLLAB_STYLE_ID;
  st.setAttribute('data-om-view-style', 'collab');
  st.textContent = `
    .om-collab-scroll {
      --om-accent: var(--ag-host-accent, var(--primary, #3274f6));
      --om-bg: var(--ag-custom-panel-bg, var(--ag-host-chat-bg, var(--ag-host-theme-bg, var(--ag-host-bg, var(--background, #141416)))));
      --om-card: var(--ag-panel-card, var(--ag-host-card, var(--card, rgba(255, 255, 255, 0.035))));
      --om-surface: var(--ag-panel-surface, rgba(148, 163, 184, 0.06));
      --om-border: var(--ag-host-border, var(--border, rgba(148, 163, 184, 0.18)));
      --om-text: var(--ag-host-fg, var(--foreground, #ececef));
      --om-muted: var(--ag-host-fg-muted, var(--muted-foreground, #94a3b8));
      height: 100%;
      width: 100%;
      overflow-y: auto;
      overflow-x: hidden;
      box-sizing: border-box;
      container-type: inline-size;
      container-name: om-collab;
      padding: 12px 14px 28px;
      background: var(--om-bg);
      color: var(--om-text);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 12px;
      line-height: 1.45;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .om-collab-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      flex-wrap: wrap;
      padding: 14px 16px;
      border-radius: 12px;
      border: 1px solid color-mix(in srgb, var(--om-accent) 30%, var(--om-border));
      background: linear-gradient(120deg, color-mix(in srgb, var(--om-accent) 12%, transparent), var(--om-card));
    }
    .om-collab-banner-title {
      font-size: 16px;
      font-weight: 500;
      color: var(--om-text);
    }
    .om-collab-banner-sub {
      font-size: 11.5px;
      color: var(--om-muted);
      margin-top: 3px;
    }
    .om-collab-stat-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(66px, auto));
      gap: 8px;
    }
    .om-collab-stat-card {
      padding: 7px 12px;
      border-radius: 8px;
      border: 1px solid var(--om-border);
      background: var(--om-card);
      text-align: center;
    }
    .om-collab-stat-lbl {
      font-size: 10.5px;
      color: var(--om-muted);
    }
    .om-collab-stat-val {
      font-size: 16px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      color: var(--om-text);
    }
    .om-collab-subtabs {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px;
      border-radius: 9px;
      border: 1px solid var(--om-border);
      background: var(--om-card);
      align-self: flex-start;
      width: fit-content;
    }
    .om-collab-subtab {
      font-size: 11.5px;
    }
    .om-collab-pane {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
      flex: 0 0 auto;
    }
    .om-collab-pane[hidden] {
      display: none;
    }
    .om-collab-ov-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 12px;
    }
    @container om-collab (max-width: 900px) {
      .om-collab-ov-grid { grid-template-columns: minmax(0, 1fr); }
    }
    .om-collab-rel-svg {
      display: block;
      width: 100%;
      height: auto;
      min-height: 260px;
      color: var(--om-text);
      border-radius: 8px;
      background: rgba(148, 163, 184, 0.04);
    }
    .om-collab-mid {
      display: grid;
      grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
      gap: 12px;
      min-width: 0;
    }
    @container om-collab (max-width: 880px) {
      .om-collab-mid { grid-template-columns: minmax(0, 1fr); }
    }
    .om-collab-card {
      background: var(--om-card);
      border: 1px solid var(--om-border);
      border-radius: 10px;
      padding: 12px 14px;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .om-collab-card-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .om-collab-card-title {
      font-size: 12.5px;
      font-weight: 450;
      color: var(--om-text);
    }
    .om-collab-subtle {
      font-size: 11px;
      color: var(--om-muted);
      font-variant-numeric: tabular-nums;
    }
    .om-collab-canvas {
      flex: 1 1 auto;
      min-height: 210px;
      border-radius: 8px;
      border: 1px dashed var(--om-border);
      background: rgba(148, 163, 184, 0.025);
      padding: 18px 14px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
    }
    .om-collab-graph {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 6px 0 8px;
    }
    .om-collab-graph-row {
      display: flex;
      align-items: center;
      min-width: 0;
    }
    .om-collab-graph-root {
      appearance: none;
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 7px;
      border: 1px solid var(--om-border);
      background: var(--om-surface);
      color: var(--om-text);
      font-size: 11px;
      cursor: pointer;
      max-width: 190px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .om-collab-graph-root.is-selected {
      border-color: color-mix(in srgb, var(--om-accent) 60%, transparent);
      background: color-mix(in srgb, var(--om-accent) 16%, transparent);
    }
    .om-collab-graph-root::after {
      content: '';
      position: absolute;
      right: -16px;
      top: 50%;
      width: 16px;
      border-top: 1px solid var(--om-border);
    }
    .om-collab-graph-kids {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-left: 30px;
      min-width: 0;
    }
    .om-collab-graph-kids::before {
      content: '';
      position: absolute;
      left: -14px;
      top: 14px;
      bottom: 14px;
      border-left: 1px solid var(--om-border);
    }
    .om-collab-graph-chip {
      appearance: none;
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 4px 9px;
      border-radius: 7px;
      border: 1px solid var(--om-border);
      background: transparent;
      color: var(--om-text);
      font-size: 11px;
      cursor: pointer;
      max-width: 250px;
      min-width: 0;
    }
    .om-collab-graph-chip.is-selected {
      border-color: color-mix(in srgb, var(--om-accent) 60%, transparent);
      background: color-mix(in srgb, var(--om-accent) 16%, transparent);
    }
    .om-collab-graph-chip::before {
      content: '';
      position: absolute;
      left: -14px;
      top: 50%;
      width: 14px;
      border-top: 1px solid var(--om-border);
    }
    .om-collab-graph-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .om-collab-inspector {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 6px;
      padding: 8px;
      border: 1px solid var(--om-border);
      border-radius: 8px;
      background: var(--om-surface);
      animation: omCollabPanelIn 160ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    @keyframes omCollabPanelIn {
      from { opacity: 0; transform: translate3d(0, -4px, 0); }
      to { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    .om-collab-status-dot {
      display: inline-block;
      width: 7px;
      height: 7px;
      border-radius: 999px;
      flex-shrink: 0;
      background: var(--ag-viz-status-ok, #2F7A40);
      transform: translate3d(0, 0, 0);
    }
    .om-collab-status-dot.is-running {
      background: var(--ag-viz-fresh-strong, #3B6FD8);
      animation: omCollabPulse 1.5s cubic-bezier(0.4, 0, 0.2, 1) infinite;
    }
    .om-collab-status-dot.is-pending {
      background: var(--ag-viz-status-warn, #946014);
    }
    .om-collab-status-dot.is-failed {
      background: var(--ag-viz-status-error, #C53030);
    }
    @keyframes omCollabPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.38; transform: scale(0.8); }
    }
    .om-collab-insp-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(86px, 1fr));
      gap: 6px;
    }
    .om-collab-insp-cell {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 4px 6px;
      border-radius: 6px;
      background: rgba(148, 163, 184, 0.1);
      min-width: 0;
    }
    .om-collab-insp-cell span {
      font-size: 10px;
      color: var(--om-muted);
    }
    .om-collab-insp-cell strong {
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .om-collab-insp-models {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .om-collab-insp-model {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      font-size: 11px;
      min-width: 0;
    }
    .om-collab-insp-model span:first-child {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .om-collab-link-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: var(--om-muted);
      font-size: 11px;
      cursor: pointer;
    }
    .om-collab-nodes-grid {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 12px;
      width: 100%;
    }
    .om-collab-node {
      width: 230px;
      max-width: 100%;
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--om-border);
      background: var(--om-bg);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 6px;
      transition: border-color 180ms ease-out;
    }
    @media (prefers-reduced-motion: reduce) {
      .om-collab-node { transition: none !important; }
    }
    .om-collab-node:hover {
      border-color: color-mix(in srgb, var(--om-accent) 55%, transparent);
    }
    .om-collab-node.is-selected {
      border-color: var(--om-accent);
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--om-accent) 45%, transparent);
    }
    .om-collab-node-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .om-collab-node-title {
      font-weight: 450;
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .om-collab-badge {
      font-size: 10px;
      padding: 1px 6px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--om-accent) 16%, transparent);
      color: var(--om-accent);
      flex-shrink: 0;
    }
    .om-collab-mini-bar {
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.16);
      overflow: hidden;
      display: flex;
    }
    .om-collab-right-stack {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .om-collab-seg {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 999px;
      border: 1px solid var(--om-border);
      background: var(--ag-panel-inset, var(--om-surface));
      flex-wrap: wrap;
    }
    .om-collab-pill {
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
    .om-collab-pill:hover {
      color: var(--om-text);
    }
    .om-collab-pill:focus-visible {
      outline: 2px solid var(--ag-host-control-border, var(--om-text));
      outline-offset: 1px;
    }
    .om-collab-pill.is-active {
      background: var(--ag-panel-elevated, var(--ag-host-surface-elevated, color-mix(in srgb, var(--om-text) 14%, var(--om-bg))));
      color: var(--om-text);
      font-weight: 500;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
    }
    .om-collab-input {
      height: 25px;
      width: 150px;
      padding: 0 8px;
      border-radius: 6px;
      border: 1px solid var(--om-border);
      background: var(--om-surface);
      color: var(--om-text);
      font-size: 11px;
      outline: none;
      box-sizing: border-box;
    }
    .om-collab-input:focus,
    .om-collab-input:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--om-border);
    }
    .om-collab-empty {
      padding: 18px 12px;
      text-align: center;
      color: var(--om-muted);
      font-size: 11.5px;
    }
    .om-collab-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 180px;
      overflow-y: auto;
    }
    .om-collab-row {
      padding: 7px 9px;
      border-radius: 7px;
      background: var(--om-surface);
      border: 1px solid transparent;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .om-collab-row[data-om-collab-event-row] {
      cursor: pointer;
      transition: background-color 110ms ease, transform 65ms ease, filter 65ms ease;
    }
    .om-collab-row[data-om-collab-event-row]:hover {
      background: rgba(148, 163, 184, 0.12);
    }
    .om-collab-row[data-om-collab-event-row]:active {
      transform: scale(0.992);
      filter: brightness(0.92);
    }
    .om-collab-row[data-om-collab-event-row]:focus-visible,
    .om-collab-node:focus-visible,
    .om-collab-pill:focus-visible,
    .om-collab-graph-root:focus-visible,
    .om-collab-graph-chip:focus-visible,
    .om-collab-link-btn:focus-visible {
      outline: 1.5px solid var(--om-accent);
      outline-offset: 1px;
    }
    .om-collab-pill:active:not(:disabled),
    .om-collab-node:active,
    .om-collab-graph-root:active,
    .om-collab-graph-chip:active,
    .om-collab-link-btn:active {
      transform: scale(0.97);
      filter: brightness(0.92);
    }
    .om-collab-row.is-active {
      border-color: color-mix(in srgb, var(--om-accent) 55%, transparent);
      background: color-mix(in srgb, var(--om-accent) 12%, transparent);
    }
    .om-collab-events-split {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
      gap: 12px;
      min-height: 150px;
    }
    @container om-collab (max-width: 820px) {
      .om-collab-events-split { grid-template-columns: minmax(0, 1fr); }
    }
    @container om-collab (max-width: 520px) {
      .om-collab-scroll { padding: 10px 10px 22px; }
      .om-collab-banner { padding: 11px 12px; gap: 10px; }
      .om-collab-stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); width: 100%; }
      .om-collab-subtabs { max-width: 100%; flex-wrap: wrap; }
      .om-collab-input { width: 100%; max-width: none; }
    }
    @container om-collab (max-width: 360px) {
      .om-collab-card { padding: 10px; }
      .om-collab-stat-card { padding: 6px 8px; }
    }
    .om-collab-scroll[data-om-motion-paused="true"] *,
    .om-collab-scroll[data-om-motion-paused="true"] *::before,
    .om-collab-scroll[data-om-motion-paused="true"] *::after {
      animation-play-state: paused !important;
      transition: none !important;
    }
    @media (prefers-reduced-motion: reduce) {
      .om-collab-scroll *, .om-collab-scroll *::before, .om-collab-scroll *::after {
        animation: none !important;
        transition: none !important;
      }
    }
    .om-collab-detail-box {
      border-radius: 8px;
      border: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.03);
      padding: 12px;
      min-height: 130px;
      min-width: 0;
      max-width: 100%;
      display: flex;
      flex-direction: column;
      gap: 6px;
      overflow-wrap: anywhere;
    }
    .om-collab-pre {
      margin: 0;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 11px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
      color: var(--om-text);
      max-height: 220px;
      overflow-y: auto;
    }
  `;
  target.appendChild(st);
}

function omCollabNonNeg(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function omCollabFiniteNonNegOrNull(v) {
  if (v === null || v === undefined || typeof v === 'boolean' || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function omCollabStatusDotClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'running' || s === 'in_progress' || s === 'working' || s === 'active') return 'om-collab-status-dot is-running';
  if (s === 'pending' || s === 'queued') return 'om-collab-status-dot is-pending';
  if (s === 'failed' || s === 'error') return 'om-collab-status-dot is-failed';
  return 'om-collab-status-dot';
}

function omCollabIsActiveStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  return s === 'running' || s === 'in_progress' || s === 'working' || s === 'active';
}

function omCollabSecondClickDismissEnabled() {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem('ag_second_click_toggle_dismiss_enabled') !== 'false';
  } catch {
    return true;
  }
}

function omCollabAllocateUniqueNodeId(primaryRaw, alternateRaw, fallbackId, usedIds) {
  const primary = String(primaryRaw || '').trim();
  const alternate = String(alternateRaw || '').trim();
  const fallback = String(fallbackId || 'sub').trim() || 'sub';
  const base = primary || alternate || fallback;
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }
  if (alternate && alternate !== base && !usedIds.has(alternate)) {
    usedIds.add(alternate);
    return alternate;
  }
  let seq = 2;
  let candidate = `${base}#${seq}`;
  while (usedIds.has(candidate)) {
    seq += 1;
    candidate = `${base}#${seq}`;
  }
  usedIds.add(candidate);
  return candidate;
}

function omCollabCountActiveAgents(mainAgent, subNodes, delegatedTasks) {
  const activeKeys = new Set();
  const idToCanonicalKey = new Map();
  const activeSubRoles = new Set();

  if (mainAgent && omCollabIsActiveStatus(mainAgent.status)) {
    activeKeys.add('main');
  }

  const listSubs = Array.isArray(subNodes) ? subNodes : [];
  for (let i = 0; i < listSubs.length; i += 1) {
    const n = listSubs[i];
    if (!n || typeof n !== 'object') continue;
    const canonicalKey = String(n.childCid || n.id || `sub-${i}`).trim() || `sub-${i}`;
    if (n.id) idToCanonicalKey.set(String(n.id), canonicalKey);
    if (n.childCid) idToCanonicalKey.set(String(n.childCid), canonicalKey);
    if (omCollabIsActiveStatus(n.status)) {
      activeKeys.add(canonicalKey);
      const roleKey = String(n.role || '').trim();
      if (roleKey) activeSubRoles.add(roleKey);
    }
  }

  const listTasks = Array.isArray(delegatedTasks) ? delegatedTasks : [];
  for (let i = 0; i < listTasks.length; i += 1) {
    const tk = listTasks[i];
    if (!tk || typeof tk !== 'object' || !omCollabIsActiveStatus(tk.status)) continue;
    const explicitId = String(tk.childCid || tk.agentId || '').trim();
    if (explicitId) {
      if (explicitId === 'main') {
        activeKeys.add('main');
      } else {
        activeKeys.add(idToCanonicalKey.get(explicitId) || explicitId);
      }
      continue;
    }
    const roleKey = String(tk.role || '').trim();
    if (roleKey === 'main') {
      activeKeys.add('main');
    } else if (roleKey) {
      if (!activeSubRoles.has(roleKey)) {
        activeKeys.add(`role:${roleKey}`);
      }
    } else {
      activeKeys.add(`task:${String(tk.id || i)}`);
    }
  }

  return activeKeys.size;
}

function omCollabDigestText(input) {
  const str = String(input || '');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (ch + ((i + 1) & 0xff));
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function omCollabMatchesSelectedAgent(record, selectedAgentId, selectedAgent, mode) {
  if (!selectedAgentId) return true;
  const selId = selectedAgent ? selectedAgent.id : selectedAgentId;
  const selChildCid = selectedAgent && selectedAgent.childCid ? selectedAgent.childCid : '';
  const selRole = selectedAgent && selectedAgent.role ? selectedAgent.role : '';
  const matchesId = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return false;
    return clean === selId || (Boolean(selChildCid) && clean === selChildCid);
  };
  if (mode === 'receipt') {
    const hasExplicit = Boolean(record?.fromAgentId || record?.toAgentId || record?.childCid || record?.agentId);
    if (hasExplicit) {
      return matchesId(record.fromAgentId)
        || matchesId(record.toAgentId)
        || matchesId(record.childCid)
        || matchesId(record.agentId)
        || matchesId(record.fromAgent)
        || matchesId(record.toAgent);
    }
    return matchesId(record?.fromAgent)
      || matchesId(record?.toAgent)
      || (Boolean(selRole) && (record?.fromAgent === selRole || record?.toAgent === selRole));
  }
  const explicitId = String(record?.childCid || record?.agentId || '').trim();
  if (explicitId) {
    return matchesId(explicitId);
  }
  return matchesId(record?.role) || (Boolean(selRole) && record?.role === selRole);
}

function omCollabNormalizeData(data, copy) {
  const src = data && typeof data === 'object' ? data : {};
  const tl = src.timeline || src.tl || src;
  const hub = src.agentCollabHub || tl?.agentCollabHub || tl?.agentFleetSummary || null;
  const latest = src.latest || tl?.latest || null;
  const turns = Array.isArray(tl?.turns) ? tl.turns : [];
  const subagents = Array.isArray(hub?.subagents) ? hub.subagents.filter(Boolean) : [];
  const delegatedTasks = Array.isArray(hub?.delegatedTasks) ? hub.delegatedTasks.filter(Boolean) : [];
  const receipts = Array.isArray(hub?.interactionReceipts) ? hub.interactionReceipts.filter(Boolean) : [];
  const rawTimeline = Array.isArray(hub?.collaborationTimeline) ? hub.collaborationTimeline.filter(Boolean) : [];
  const crossEvents = rawTimeline.filter(e => e.kind !== 'main_call' || subagents.length > 0);

  const used = omCollabNonNeg(latest?.actual ?? latest?.postCompactEstimate ?? src.contextUsed, 0);
  const budget = omCollabNonNeg(latest?.budget ?? latest?.serviceLimit ?? src.contextBudget, 0);
  const mainCtxPct = budget > 0 ? Math.min(100, Math.round((used / budget) * 1000) / 10) : null;

  const mainRaw = hub?.mainAgent || null;
  const mainNode = {
    id: 'main',
    childCid: '',
    role: 'main',
    title: String(src.sessionTitle || tl?.sessionTitle || mainRaw?.title || copy.mainAgentFallback),
    modelLabel: String(mainRaw?.modelLabel || latest?.modelLabel || 'Main'),
    models: Array.isArray(mainRaw?.models) ? mainRaw.models.filter(Boolean).map(String).slice(0, 8) : [],
    modelBreakdown: Array.isArray(mainRaw?.modelBreakdown) ? mainRaw.modelBreakdown.filter(Boolean).slice(0, 8) : [],
    avgTps: omCollabFiniteNonNegOrNull(mainRaw?.avgStreamTps),
    status: String(mainRaw?.status || 'completed'),
    totalTokens: omCollabNonNeg(mainRaw?.totalTokens ?? tl?.sessionTokenTotals?.totalTokens, 0),
    inputTokens: omCollabNonNeg(mainRaw?.inputTokens ?? tl?.sessionTokenTotals?.inputTokens, 0),
    cacheWriteTokens: omCollabNonNeg(
      mainRaw?.cacheWriteTokens ?? mainRaw?.cacheCreationTokens ?? mainRaw?.cacheCreationInputTokens
      ?? tl?.sessionTokenTotals?.cacheWriteTokens ?? tl?.sessionTokenTotals?.cacheCreationTokens ?? tl?.sessionTokenTotals?.cacheCreationInputTokens,
      0
    ),
    cacheReadTokens: omCollabNonNeg(mainRaw?.cacheReadTokens ?? tl?.sessionTokenTotals?.cacheReadTokens, 0),
    outputTokens: omCollabNonNeg(mainRaw?.outputTokens ?? tl?.sessionTokenTotals?.outputTokens, 0),
    turnCount: Math.round(omCollabNonNeg(mainRaw?.turnCount ?? turns.length, 0)),
    stepCount: Math.round(omCollabNonNeg(mainRaw?.callCount ?? mainRaw?.stepCount, 0)),
    durationSec: omCollabFiniteNonNegOrNull(mainRaw?.durationSec),
    ctxPct: mainCtxPct,
    isMain: true
  };

  const usedNodeIds = new Set(['main']);
  const subNodes = subagents.map((s, idx) => {
    const childCid = String(s.childCid || '').trim();
    const role = String(s.role || s.type || `subagent-${idx + 1}`);
    const uniqueId = omCollabAllocateUniqueNodeId(
      childCid || role,
      s.id || s.agentId,
      `sub-${idx}`,
      usedNodeIds
    );
    return {
      id: uniqueId,
      childCid,
      role,
      title: String(s.title || s.role || s.type || `subagent-${idx + 1}`),
      type: String(s.type || s.subagentType || ''),
      modelLabel: String(s.modelLabel || s.type || 'Subagent'),
      models: Array.isArray(s.models) ? s.models.filter(Boolean).map(String).slice(0, 8) : [],
      modelBreakdown: Array.isArray(s.modelBreakdown) ? s.modelBreakdown.filter(Boolean).slice(0, 8) : [],
      avgTps: omCollabFiniteNonNegOrNull(s.avgStreamTps != null ? s.avgStreamTps : s.avgOverallTps),
      compositionRatios: s.compositionRatios && typeof s.compositionRatios === 'object' ? s.compositionRatios : null,
      parentStepIndex: omCollabFiniteNonNegOrNull(s.parentStepIndex),
      confidence: String(s.confidence || s.attributionConfidence || ''),
      status: String(s.status || 'completed'),
      totalTokens: omCollabNonNeg(s.totalTokens, 0),
      inputTokens: omCollabNonNeg(s.inputTokens, 0),
      cacheWriteTokens: omCollabNonNeg(s.cacheWriteTokens ?? s.cacheCreationTokens ?? s.cacheCreationInputTokens, 0),
      cacheReadTokens: omCollabNonNeg(s.cacheReadTokens, 0),
      outputTokens: omCollabNonNeg(s.outputTokens, 0),
      turnCount: Math.round(omCollabNonNeg(s.turnCount, 0)),
      stepCount: Math.round(omCollabNonNeg(s.callCount || s.stepCount, 0)),
      durationSec: omCollabFiniteNonNegOrNull(s.durationSec),
      ctxPct: (() => {
        const p = omCollabFiniteNonNegOrNull(s.contextPct);
        return p == null ? null : Math.min(100, p);
      })(),
      isMain: false
    };
  });

  const nodes = [mainNode, ...subNodes];
  const runningCount = omCollabCountActiveAgents(mainNode, subNodes, delegatedTasks);

  return {
    nodes,
    subagents: subNodes,
    hasSubagents: subNodes.length > 0,
    runningCount,
    delegatedTasks,
    receipts,
    crossEvents
  };
}

function renderAgentCollabInto(containerEl, data, opts = {}) {
  if (!containerEl) return null;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return null;
  const win = opts.window || doc.defaultView || (typeof window !== 'undefined' ? window : null);

  if (containerEl.__omCollabCtrl && typeof containerEl.__omCollabCtrl.update === 'function') {
    containerEl.__omCollabCtrl.update(data, opts);
    return containerEl.__omCollabCtrl;
  }

  omCollabEnsureStyles(containerEl);

  const instanceUid = `om-collab-${++omCollabInstanceSeq}`;
  const resolveDebounceMs = (raw) => {
    if (raw === undefined || raw === null || raw === '') return OM_COLLAB_DEFAULT_SEARCH_DEBOUNCE_MS;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : OM_COLLAB_DEFAULT_SEARCH_DEBOUNCE_MS;
  };

  const st = {
    lang: omCollabResolveLang(opts.lang),
    active: opts.active !== false,
    disposed: false,
    data: data || null,
    opts: { ...opts },
    selectedAgentId: null,
    crossSort: 'oldest',
    crossQuery: '',
    taskFilter: 'all',
    eventFilter: 'all',
    eventQuery: '',
    selectedEventId: null,
    subTab: OM_COLLAB_SUBTABS.includes(opts.initialSubTab) ? opts.initialSubTab : 'overview',
    crossComposing: false,
    eventComposing: false,
    crossSearchTimer: null,
    eventSearchTimer: null,
    pendingCrossQuery: null,
    pendingEventQuery: null,
    searchDebounceMs: resolveDebounceMs(opts.searchDebounceMs),
    dirtyPanes: { overview: true, board: true, members: true, graph: true },
    paneRenderCounts: { overview: 0, board: 0, members: 0, graph: 0 },
    cachedSnap: null,
    lastDataSig: '',
    renderCount: 0,
    pendingRenderOnVisible: false
  };

  const shell = {
    mounted: false,
    subBar: null,
    tabs: {},
    panes: {},
    boardRefs: null
  };

  function getTimerApi() {
    const view = win || doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const setFn = (view && typeof view.setTimeout === 'function')
      ? view.setTimeout.bind(view)
      : (typeof setTimeout === 'function' ? setTimeout : null);
    const clearFn = (view && typeof view.clearTimeout === 'function')
      ? view.clearTimeout.bind(view)
      : (typeof clearTimeout === 'function' ? clearTimeout : null);
    return { setFn, clearFn };
  }

  function clearSearchTimer(kind) {
    const { clearFn } = getTimerApi();
    if (!kind || kind === 'cross') {
      if (st.crossSearchTimer != null) {
        try { clearFn?.(st.crossSearchTimer); } catch { }
        st.crossSearchTimer = null;
      }
      st.pendingCrossQuery = null;
    }
    if (!kind || kind === 'event') {
      if (st.eventSearchTimer != null) {
        try { clearFn?.(st.eventSearchTimer); } catch { }
        st.eventSearchTimer = null;
      }
      st.pendingEventQuery = null;
    }
  }

  function markPaneDirty(tabKey) {
    if (!OM_COLLAB_SUBTABS.includes(tabKey)) return;
    st.dirtyPanes[tabKey] = true;
    const pane = shell.panes[tabKey];
    if (pane) pane.setAttribute('data-om-collab-pane-dirty', 'true');
  }

  function markPanesDirty(tabKeys) {
    const list = Array.isArray(tabKeys) ? tabKeys : OM_COLLAB_SUBTABS;
    for (let i = 0; i < list.length; i += 1) {
      markPaneDirty(list[i]);
    }
  }

  function omCollabNodeContains(parent, child) {
    if (!parent || !child) return false;
    if (typeof parent.contains === 'function') return parent.contains(child);
    let cur = child;
    while (cur) {
      if (cur === parent) return true;
      cur = cur.parentNode || cur.parentElement || null;
    }
    return false;
  }

  function captureFocusSnapshot() {
    const rootNode = typeof scrollRoot.getRootNode === 'function' ? scrollRoot.getRootNode() : doc;
    const activeEl = (rootNode && rootNode.activeElement) || doc.activeElement;
    if (!activeEl || !omCollabNodeContains(scrollRoot, activeEl)) return null;
    const searchKind = activeEl.getAttribute?.('data-om-collab-search');
    if (searchKind) {
      return {
        kind: 'search',
        key: searchKind,
        selStart: typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null,
        selEnd: typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null
      };
    }
    const subTabKey = activeEl.getAttribute?.('data-om-collab-subtab');
    if (subTabKey) return { kind: 'subtab', key: subTabKey };
    const nodeKey = activeEl.getAttribute?.('data-om-collab-node');
    if (nodeKey) return { kind: 'node', key: nodeKey };
    const evRowKey = activeEl.getAttribute?.('data-om-collab-event-row');
    if (evRowKey) return { kind: 'eventRow', key: evRowKey };
    return null;
  }

  function restoreFocusSnapshot(focusSnap) {
    if (!focusSnap) return;
    const esc = (v) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(String(v)) : String(v).replace(/"/g, '\\"'));
    let target = null;
    if (focusSnap.kind === 'search') {
      target = scrollRoot.querySelector(`[data-om-collab-search="${esc(focusSnap.key)}"]`);
    } else if (focusSnap.kind === 'subtab') {
      target = scrollRoot.querySelector(`[data-om-collab-subtab="${esc(focusSnap.key)}"]`);
    } else if (focusSnap.kind === 'node') {
      target = scrollRoot.querySelector(`[data-om-collab-node="${esc(focusSnap.key)}"]`);
    } else if (focusSnap.kind === 'eventRow') {
      target = scrollRoot.querySelector(`[data-om-collab-event-row="${esc(focusSnap.key)}"]`);
    }
    if (!target) return;
    try { target.focus?.({ preventScroll: true }); } catch { }
    if (focusSnap.kind === 'search' && focusSnap.selStart != null && focusSnap.selEnd != null && typeof target.setSelectionRange === 'function') {
      try { target.setSelectionRange(focusSnap.selStart, focusSnap.selEnd); } catch { }
    }
  }

  function buildCollabDataSignature(snap, lang) {
    const nodes = Array.isArray(snap?.nodes) ? snap.nodes : [];
    const cross = Array.isArray(snap?.crossEvents) ? snap.crossEvents : [];
    const tasks = Array.isArray(snap?.delegatedTasks) ? snap.delegatedTasks : [];
    const receipts = Array.isArray(snap?.receipts) ? snap.receipts : [];
    const nodeSig = nodes.map((n) => `${n.id}\x1f${n.role}\x1f${n.title}\x1f${n.status}\x1f${n.totalTokens}\x1f${n.inputTokens}\x1f${n.cacheWriteTokens}\x1f${n.cacheReadTokens}\x1f${n.outputTokens}\x1f${n.turnCount}\x1f${n.stepCount}\x1f${n.durationSec ?? ''}\x1f${n.ctxPct ?? ''}\x1f${n.modelLabel}\x1f${n.modelBreakdown?.length || 0}`).join('\x1e');
    const crossSig = cross.map((ev) => `${ev.stepIndex ?? ''}\x1f${ev.kind || ''}\x1f${ev.role || ''}\x1f${ev.agentId || ''}\x1f${ev.childCid || ''}\x1f${ev.status || ''}\x1f${ev.totalTokens ?? ''}\x1f${ev.durationSec ?? ''}\x1f${ev.summary || ''}\x1f${ev.detail || ''}`).join('\x1e');
    const taskSig = tasks.map((tk) => `${tk.id || ''}\x1f${tk.childCid || ''}\x1f${tk.agentId || ''}\x1f${tk.role || ''}\x1f${tk.type || ''}\x1f${tk.status || ''}\x1f${tk.title || ''}\x1f${tk.summary || ''}`).join('\x1e');
    const receiptSig = receipts.map((rc) => `${rc.id || ''}\x1f${rc.stepIndex ?? ''}\x1f${rc.kind || ''}\x1f${rc.status || ''}\x1f${rc.fromAgent || ''}\x1f${rc.toAgent || ''}\x1f${rc.fromAgentId || ''}\x1f${rc.toAgentId || ''}\x1f${rc.summary || ''}\x1f${rc.detail || ''}`).join('\x1e');
    const theme = st.opts?.theme || 'dark';
    return `${lang}|${theme}|${nodes.length}|${snap?.runningCount || 0}|${omCollabDigestText(nodeSig)}|${cross.length}:${omCollabDigestText(crossSig)}|${tasks.length}:${omCollabDigestText(taskSig)}|${receipts.length}:${omCollabDigestText(receiptSig)}`;
  }

  function isCollabHostHidden() {
    try {
      if (doc.hidden === true || doc.visibilityState === 'hidden') return true;
      const view = win || doc.defaultView || (typeof window !== 'undefined' ? window : null);
      if (view && (Number(view.screenX) <= -30000 || Number(view.screenY) <= -30000)) return true;
    } catch { }
    return false;
  }

  const scrollRoot = doc.createElement('div');
  scrollRoot.className = 'om-collab-scroll';
  scrollRoot.setAttribute('data-om-session-view-body', 'collab');
  scrollRoot.setAttribute('data-om-view-scroll', 'collab');
  if (isCollabHostHidden()) scrollRoot.setAttribute('data-om-motion-paused', 'true');
  containerEl.replaceChildren(scrollRoot);

  const onVisibilityChange = () => {
    if (st.disposed) return;
    if (isCollabHostHidden()) {
      scrollRoot.setAttribute('data-om-motion-paused', 'true');
    } else {
      scrollRoot.removeAttribute('data-om-motion-paused');
      if (st.pendingRenderOnVisible && st.active) {
        st.pendingRenderOnVisible = false;
        renderAll();
      }
    }
  };
  try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }
  try { win?.addEventListener?.('focus', onVisibilityChange); } catch { }
  try { win?.addEventListener?.('resize', onVisibilityChange); } catch { }
  try { win?.addEventListener?.('blur', onVisibilityChange); } catch { }

  function classifyEventKind(ev) {
    const k = String(ev?.kind || ev?.type || '').toLowerCase();
    if (k.includes('delegate') || k.includes('spawn') || k.includes('dispatch')) return 'delegate';
    if (k.includes('report') || k.includes('result') || k.includes('return')) return 'report';
    return 'message';
  }

  function classifyTaskStatus(tk) {
    const s = String(tk?.status || '').toLowerCase();
    if (s === 'in_progress' || s === 'running') return 'in_progress';
    if (s === 'pending' || s === 'queued') return 'pending';
    return 'completed';
  }

  function isImeKeyEvent(ev, composingFlag) {
    return Boolean(ev?.isComposing || composingFlag || ev?.keyCode === 229 || ev?.which === 229);
  }

  function resetComposingFlags() {
    st.crossComposing = false;
    st.eventComposing = false;
  }

  function getActiveSearchContext() {
    if (st.subTab !== 'board') return null;
    const rootNode = typeof scrollRoot.getRootNode === 'function' ? scrollRoot.getRootNode() : doc;
    const activeEl = (rootNode && rootNode.activeElement) || doc.activeElement;
    if (activeEl && omCollabNodeContains(scrollRoot, activeEl)) {
      const kind = activeEl.getAttribute?.('data-om-collab-search');
      if (kind === 'cross' || kind === 'event') {
        return { el: activeEl, kind };
      }
    }
    if (st.crossComposing) {
      const el = scrollRoot.querySelector?.('[data-om-collab-search="cross"]') || null;
      if (el) return { el, kind: 'cross' };
    }
    if (st.eventComposing) {
      const el = scrollRoot.querySelector?.('[data-om-collab-search="event"]') || null;
      if (el) return { el, kind: 'event' };
    }
    return null;
  }

  function buildSubTabMeta(snap, copy) {
    const subCounts = {
      overview: null,
      board: snap.crossEvents.length + snap.delegatedTasks.length,
      members: snap.nodes.length,
      graph: null
    };
    return [
      ['overview', copy.subOverview, subCounts.overview],
      ['board', copy.subBoard, subCounts.board],
      ['members', copy.subMembers, subCounts.members],
      ['graph', copy.subGraph, subCounts.graph]
    ];
  }

  function syncSubBar(snap, copy) {
    if (!shell.mounted || !shell.subBar) return;
    shell.subBar.setAttribute('aria-label', copy.bannerTitle);
    const defs = buildSubTabMeta(snap, copy);
    for (let i = 0; i < defs.length; i += 1) {
      const [sk, label, count] = defs[i];
      const sb = shell.tabs[sk];
      const pane = shell.panes[sk];
      const isActive = st.subTab === sk;
      if (sb) {
        sb.className = `om-collab-pill om-collab-subtab${isActive ? ' is-active' : ''}`;
        sb.setAttribute('aria-selected', isActive ? 'true' : 'false');
        sb.tabIndex = isActive ? 0 : -1;
        sb.setAttribute('tabindex', isActive ? '0' : '-1');
        sb.textContent = count == null ? label : `${label} ${count}`;
      }
      if (pane) {
        pane.hidden = !isActive;
      }
    }
  }

  function switchSubTab(nextTab, focusTab = false) {
    if (st.disposed || !OM_COLLAB_SUBTABS.includes(nextTab)) return;
    if (st.subTab === 'board' && nextTab !== 'board') {
      if (st.pendingCrossQuery !== null) {
        const nextCross = st.pendingCrossQuery;
        clearSearchTimer('cross');
        if (nextCross !== st.crossQuery) {
          st.crossQuery = nextCross;
          markPaneDirty('board');
        }
      }
      if (st.pendingEventQuery !== null) {
        const nextEvent = st.pendingEventQuery;
        clearSearchTimer('event');
        if (nextEvent !== st.eventQuery) {
          st.eventQuery = nextEvent;
          markPaneDirty('board');
        }
      }
      resetComposingFlags();
    }
    st.subTab = nextTab;
    const copy = omCollabGetCopy(st.lang);
    const snap = st.cachedSnap || omCollabNormalizeData(st.data, copy);
    st.cachedSnap = snap;
    ensureShell();
    syncSubBar(snap, copy);
    if (st.dirtyPanes[nextTab]) {
      const selectedAgent = st.selectedAgentId
        ? snap.nodes.find((n) => n.id === st.selectedAgentId) || null
        : null;
      renderPane(nextTab, snap, selectedAgent, copy);
      st.renderCount += 1;
    }
    if (focusTab && shell.tabs[nextTab]) {
      try { shell.tabs[nextTab].focus?.({ preventScroll: true }); } catch { }
    }
  }

  function ensureShell() {
    if (shell.mounted && shell.subBar && omCollabNodeContains(scrollRoot, shell.subBar)) return;
    const frag = doc.createDocumentFragment();
    const subBar = doc.createElement('div');
    subBar.className = 'om-collab-subtabs';
    subBar.setAttribute('data-om-collab-subtabs', 'true');
    subBar.setAttribute('role', 'tablist');
    subBar.setAttribute('aria-orientation', 'horizontal');
    shell.subBar = subBar;
    shell.tabs = {};
    shell.panes = {};
    shell.boardRefs = null;

    for (let sIdx = 0; sIdx < OM_COLLAB_SUBTABS.length; sIdx += 1) {
      const sk = OM_COLLAB_SUBTABS[sIdx];
      const tabId = `${instanceUid}-tab-${sk}`;
      const paneId = `${instanceUid}-pane-${sk}`;
      const isActive = st.subTab === sk;

      const sb = doc.createElement('button');
      sb.type = 'button';
      sb.id = tabId;
      sb.className = `om-collab-pill om-collab-subtab${isActive ? ' is-active' : ''}`;
      sb.setAttribute('role', 'tab');
      sb.setAttribute('data-om-collab-subtab', sk);
      sb.setAttribute('aria-controls', paneId);
      sb.setAttribute('aria-selected', isActive ? 'true' : 'false');
      sb.tabIndex = isActive ? 0 : -1;
      sb.setAttribute('tabindex', isActive ? '0' : '-1');
      sb.addEventListener('click', () => {
        switchSubTab(sk, true);
      });
      sb.addEventListener('keydown', (ev) => {
        const k = String(ev?.key || '');
        if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
        ev.preventDefault?.();
        const nextIdx = k === 'Home' ? 0
          : (k === 'End' ? OM_COLLAB_SUBTABS.length - 1
            : (k === 'ArrowRight' ? (sIdx + 1) % OM_COLLAB_SUBTABS.length : (sIdx - 1 + OM_COLLAB_SUBTABS.length) % OM_COLLAB_SUBTABS.length));
        switchSubTab(OM_COLLAB_SUBTABS[nextIdx], true);
      });
      shell.tabs[sk] = sb;
      subBar.appendChild(sb);

      const pane = doc.createElement('div');
      pane.id = paneId;
      pane.className = 'om-collab-pane';
      pane.setAttribute('role', 'tabpanel');
      pane.setAttribute('aria-labelledby', tabId);
      pane.setAttribute('data-om-collab-pane', sk);
      pane.setAttribute('data-om-collab-pane-dirty', st.dirtyPanes[sk] ? 'true' : 'false');
      pane.hidden = !isActive;
      shell.panes[sk] = pane;
    }

    frag.appendChild(subBar);
    for (let i = 0; i < OM_COLLAB_SUBTABS.length; i += 1) {
      frag.appendChild(shell.panes[OM_COLLAB_SUBTABS[i]]);
    }
    scrollRoot.replaceChildren(frag);
    shell.mounted = true;
  }

  function buildOverviewPaneContent(snap, copy) {
    const f = doc.createDocumentFragment();
    const banner = doc.createElement('section');
    banner.className = 'om-collab-banner';
    banner.setAttribute('data-om-collab-banner', 'true');
    const bLeft = doc.createElement('div');
    const bTitle = doc.createElement('div');
    bTitle.className = 'om-collab-banner-title';
    bTitle.textContent = copy.bannerTitle;
    const bSub = doc.createElement('div');
    bSub.className = 'om-collab-banner-sub';
    bSub.textContent = copy.bannerSub;
    bLeft.appendChild(bTitle);
    bLeft.appendChild(bSub);

    const statGrid = doc.createElement('div');
    statGrid.className = 'om-collab-stat-grid';
    for (const [k, v] of [
      [copy.statAgents, snap.nodes.length],
      [copy.statRunning, snap.runningCount],
      [copy.statTasks, snap.delegatedTasks.length],
      [copy.statMessages, snap.receipts.length]
    ]) {
      const sc = doc.createElement('div');
      sc.className = 'om-collab-stat-card';
      const l = doc.createElement('div');
      l.className = 'om-collab-stat-lbl';
      l.textContent = k;
      const val = doc.createElement('div');
      val.className = 'om-collab-stat-val';
      val.textContent = String(v);
      sc.appendChild(l);
      sc.appendChild(val);
      statGrid.appendChild(sc);
    }
    banner.appendChild(bLeft);
    banner.appendChild(statGrid);
    f.appendChild(banner);

    const ovGrid = doc.createElement('div');
    ovGrid.className = 'om-collab-ov-grid';

    const ovMembers = doc.createElement('section');
    ovMembers.className = 'om-collab-card';
    ovMembers.setAttribute('data-om-collab-ov-members', 'true');
    const ovmHdr = doc.createElement('div');
    ovmHdr.className = 'om-collab-card-hdr';
    const ovmTitle = doc.createElement('div');
    ovmTitle.className = 'om-collab-card-title';
    ovmTitle.textContent = copy.ovMembers;
    const ovmCount = doc.createElement('span');
    ovmCount.className = 'om-collab-subtle';
    ovmCount.textContent = snap.nodes.length + ' ' + copy.lanesLabel;
    ovmHdr.appendChild(ovmTitle);
    ovmHdr.appendChild(ovmCount);
    ovMembers.appendChild(ovmHdr);
    for (const n of snap.nodes.slice(0, 12)) {
      const row = doc.createElement('div');
      row.className = 'om-collab-row';
      const top = doc.createElement('div');
      top.className = 'om-collab-node-top';
      const nameWrap = doc.createElement('span');
      nameWrap.style.cssText = 'display:inline-flex;align-items:center;gap:6px;min-width:0;';
      const dot = doc.createElement('span');
      dot.className = omCollabStatusDotClass(n.status);
      dot.setAttribute('data-om-collab-status-dot', n.status || 'completed');
      const nm = doc.createElement('strong');
      nm.textContent = n.title || n.id;
      nameWrap.appendChild(dot);
      nameWrap.appendChild(nm);
      const stx = doc.createElement('span');
      stx.className = 'om-collab-subtle';
      stx.textContent = String(n.status || 'completed');
      top.appendChild(nameWrap);
      top.appendChild(stx);
      const sub = doc.createElement('div');
      sub.className = 'om-collab-subtle';
      sub.textContent = [n.modelLabel || n.model || '', n.totalTokens ? omCollabShort(n.totalTokens) + ' tok' : ''].filter(Boolean).join(' · ');
      row.appendChild(top);
      row.appendChild(sub);
      ovMembers.appendChild(row);
    }
    if (!snap.nodes.length) {
      const em = doc.createElement('div');
      em.className = 'om-collab-empty';
      em.textContent = copy.emptySubagent;
      ovMembers.appendChild(em);
    }
    ovGrid.appendChild(ovMembers);

    const ovRecent = doc.createElement('section');
    ovRecent.className = 'om-collab-card';
    ovRecent.setAttribute('data-om-collab-ov-recent', 'true');
    const ovrHdr = doc.createElement('div');
    ovrHdr.className = 'om-collab-card-hdr';
    const ovrTitle = doc.createElement('div');
    ovrTitle.className = 'om-collab-card-title';
    ovrTitle.textContent = copy.ovRecent;
    const ovrCount = doc.createElement('span');
    ovrCount.className = 'om-collab-subtle';
    ovrCount.textContent = snap.crossEvents.length + ' ' + copy.recordsLabel;
    ovrHdr.appendChild(ovrTitle);
    ovrHdr.appendChild(ovrCount);
    ovRecent.appendChild(ovrHdr);
    const recentList = snap.crossEvents.slice(-6).reverse();
    if (!recentList.length) {
      const em = doc.createElement('div');
      em.className = 'om-collab-empty';
      em.textContent = copy.emptyCross;
      ovRecent.appendChild(em);
    } else {
      for (const ev of recentList) {
        const row = doc.createElement('div');
        row.className = 'om-collab-row';
        const top = doc.createElement('div');
        top.className = 'om-collab-node-top';
        const l = doc.createElement('strong');
        l.textContent = 'S' + (ev.stepIndex ?? '?') + ' · ' + (ev.role || ev.from || 'agent');
        const r = doc.createElement('span');
        r.className = 'om-collab-subtle';
        r.textContent = String(ev.kind || 'event');
        top.appendChild(l);
        top.appendChild(r);
        const det = doc.createElement('div');
        det.className = 'om-collab-subtle';
        det.textContent = ev.detail || ev.summary || '—';
        row.appendChild(top);
        row.appendChild(det);
        ovRecent.appendChild(row);
      }
    }
    ovGrid.appendChild(ovRecent);
    f.appendChild(ovGrid);
    return f;
  }

  function appendCompositionBarSegments(barEl, inputTokens, cacheWriteTokens, cacheReadTokens, outputTokens) {
    const inp = omCollabNonNeg(inputTokens, 0);
    const cw = omCollabNonNeg(cacheWriteTokens, 0);
    const cr = omCollabNonNeg(cacheReadTokens, 0);
    const out = omCollabNonNeg(outputTokens, 0);
    const tot = Math.max(1, inp + cw + cr + out);
    for (const [col, val, segKind] of [
      ['var(--ag-viz-fresh-mid, #5B8DEF)', inp, 'input'],
      ['var(--ag-viz-cache-write-mid, #C9973F)', cw, 'cache-write'],
      ['var(--ag-viz-cache-mid, #389A8B)', cr, 'cache-read'],
      ['var(--ag-viz-output-mid, #9B82E0)', out, 'output']
    ]) {
      if (val <= 0) continue;
      const seg = doc.createElement('div');
      seg.setAttribute('data-om-collab-bar-seg', segKind);
      seg.style.width = `${Math.max(3, (val / tot) * 100).toFixed(1)}%`;
      seg.style.background = col;
      barEl.appendChild(seg);
    }
  }

  function buildMembersPaneContent(snap, selectedAgent, copy) {
    const netCard = doc.createElement('section');
    netCard.className = 'om-collab-card';
    netCard.setAttribute('data-om-collab-network', 'true');
    const netHdr = doc.createElement('div');
    netHdr.className = 'om-collab-card-hdr';
    const netT = doc.createElement('div');
    netT.className = 'om-collab-card-title';
    netT.textContent = copy.networkTitle;
    const netSub = doc.createElement('span');
    netSub.className = 'om-collab-subtle';
    netSub.textContent = copy.networkSub;
    netHdr.appendChild(netT);
    netHdr.appendChild(netSub);
    netCard.appendChild(netHdr);

    const graph = doc.createElement('div');
    graph.className = 'om-collab-graph';
    graph.setAttribute('data-om-collab-graph', 'true');
    const graphLabel = doc.createElement('span');
    graphLabel.className = 'om-collab-subtle';
    graphLabel.textContent = copy.graphTitle;
    graph.appendChild(graphLabel);
    const graphRow = doc.createElement('div');
    graphRow.className = 'om-collab-graph-row';
    const rootChip = doc.createElement('button');
    rootChip.type = 'button';
    rootChip.className = `om-collab-graph-root${st.selectedAgentId === 'main' ? ' is-selected' : ''}`;
    rootChip.setAttribute('data-om-graph-node', 'main');
    rootChip.setAttribute('aria-pressed', st.selectedAgentId === 'main' ? 'true' : 'false');
    rootChip.textContent = snap.nodes[0]?.title || copy.mainAgentFallback;
    rootChip.addEventListener('click', () => {
      st.selectedAgentId = (st.selectedAgentId === 'main' && omCollabSecondClickDismissEnabled()) ? null : 'main';
      renderAll(null, null, {
        dirtyTargets: ['members', 'board'],
        extraRenderTabs: st.subTab === 'members' ? null : ['members', 'board']
      });
    });
    graphRow.appendChild(rootChip);
    if (snap.hasSubagents) {
      const kids = doc.createElement('div');
      kids.className = 'om-collab-graph-kids';
      for (const sub of snap.subagents) {
        const isSel = st.selectedAgentId === sub.id;
        const chip = doc.createElement('button');
        chip.type = 'button';
        chip.className = `om-collab-graph-chip${isSel ? ' is-selected' : ''}`;
        chip.setAttribute('data-om-graph-node', sub.id);
        chip.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        const name = doc.createElement('span');
        name.className = 'om-collab-graph-name';
        name.textContent = sub.title || sub.role;
        name.title = name.textContent;
        const tok = doc.createElement('span');
        tok.className = 'om-collab-subtle';
        tok.textContent = `${omCollabShort(sub.totalTokens)} tok`;
        chip.appendChild(name);
        chip.appendChild(tok);
        chip.addEventListener('click', () => {
          st.selectedAgentId = (isSel && omCollabSecondClickDismissEnabled()) ? null : sub.id;
          renderAll(null, null, {
            dirtyTargets: ['members', 'board'],
            extraRenderTabs: st.subTab === 'members' ? null : ['members', 'board']
          });
        });
        kids.appendChild(chip);
      }
      graphRow.appendChild(kids);
    }
    graph.appendChild(graphRow);
    netCard.appendChild(graph);

    const canvas = doc.createElement('div');
    canvas.className = 'om-collab-canvas';
    const nodesGrid = doc.createElement('div');
    nodesGrid.className = 'om-collab-nodes-grid';

    for (const ag of snap.nodes) {
      const isSel = st.selectedAgentId === ag.id;
      const card = doc.createElement('div');
      card.className = `om-collab-node${isSel ? ' is-selected' : ''}`;
      card.setAttribute('data-om-collab-node', ag.id);
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-pressed', isSel ? 'true' : 'false');

      const top = doc.createElement('div');
      top.className = 'om-collab-node-top';
      const titleWrap = doc.createElement('span');
      titleWrap.style.cssText = 'display:inline-flex;align-items:center;gap:6px;min-width:0;';
      const dot = doc.createElement('span');
      dot.className = omCollabStatusDotClass(ag.status);
      dot.setAttribute('data-om-collab-status-dot', ag.status || 'completed');
      const ttl = doc.createElement('span');
      ttl.className = 'om-collab-node-title';
      ttl.textContent = ag.title;
      ttl.title = ag.title;
      titleWrap.appendChild(dot);
      titleWrap.appendChild(ttl);
      top.appendChild(titleWrap);
      if (ag.isMain) {
        const badge = doc.createElement('span');
        badge.className = 'om-collab-badge';
        badge.textContent = copy.currentTag;
        top.appendChild(badge);
      }

      const usageLine = doc.createElement('div');
      usageLine.className = 'om-collab-subtle';
      usageLine.textContent = `${omCollabShort(ag.totalTokens)} tok · ${ag.modelLabel}`;

      const bar = doc.createElement('div');
      bar.className = 'om-collab-mini-bar';
      appendCompositionBarSegments(bar, ag.inputTokens, ag.cacheWriteTokens, ag.cacheReadTokens, ag.outputTokens);

      const foot = doc.createElement('div');
      foot.className = 'om-collab-node-top om-collab-subtle';
      const leftF = doc.createElement('span');
      const durTxt = ag.durationSec != null ? `${omCollabDur(ag.durationSec)} · ` : '';
      leftF.textContent = `${durTxt}${ag.turnCount} ${copy.turnsSuffix} · ${ag.stepCount} ${copy.stepsSuffix}`;
      const rightF = doc.createElement('span');
      rightF.style.color = 'var(--ag-viz-status-ok, #2F7A40)';
      rightF.textContent = ag.ctxPct != null ? `${ag.ctxPct}%` : '--%';
      foot.appendChild(leftF);
      foot.appendChild(rightF);

      card.appendChild(top);
      card.appendChild(usageLine);
      card.appendChild(bar);
      card.appendChild(foot);
      card.addEventListener('click', () => {
        st.selectedAgentId = (isSel && omCollabSecondClickDismissEnabled()) ? null : ag.id;
        renderAll(null, { kind: 'node', key: ag.id }, {
          dirtyTargets: ['members', 'board'],
          extraRenderTabs: st.subTab === 'members' ? null : ['members', 'board']
        });
      });
      card.addEventListener('keydown', (ev) => {
        if (ev?.key === 'Enter' || ev?.key === ' ') {
          ev.preventDefault?.();
          st.selectedAgentId = (isSel && omCollabSecondClickDismissEnabled()) ? null : ag.id;
          renderAll(null, { kind: 'node', key: ag.id }, {
            dirtyTargets: ['members', 'board'],
            extraRenderTabs: st.subTab === 'members' ? null : ['members', 'board']
          });
        }
      });
      nodesGrid.appendChild(card);
    }
    canvas.appendChild(nodesGrid);

    if (!snap.hasSubagents) {
      const hint = doc.createElement('div');
      hint.className = 'om-collab-empty';
      hint.setAttribute('data-om-collab-empty-subagent', 'true');
      hint.textContent = copy.emptySubagent;
      canvas.appendChild(hint);
    }
    netCard.appendChild(canvas);

    if (selectedAgent) {
      const insp = doc.createElement('section');
      insp.className = 'om-collab-inspector';
      insp.setAttribute('data-om-collab-inspector', selectedAgent.id);
      const insHdr = doc.createElement('div');
      insHdr.className = 'om-collab-card-hdr';
      const insTitle = doc.createElement('div');
      insTitle.className = 'om-collab-card-title';
      insTitle.textContent = `${copy.inspectorTitle} · ${selectedAgent.title}`;
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'om-collab-link-btn';
      closeBtn.setAttribute('data-om-collab-inspector-close', 'true');
      closeBtn.textContent = copy.closeLabel;
      closeBtn.addEventListener('click', () => {
        st.selectedAgentId = null;
        renderAll(null, null, {
          dirtyTargets: ['members', 'board'],
          extraRenderTabs: st.subTab === 'members' ? null : ['members', 'board']
        });
      });
      insHdr.appendChild(insTitle);
      insHdr.appendChild(closeBtn);
      insp.appendChild(insHdr);

      const grid = doc.createElement('div');
      grid.className = 'om-collab-insp-grid';
      const inspMetrics = [
        [copy.inspCalls, String(selectedAgent.stepCount || 0)],
        [copy.inspDuration, selectedAgent.durationSec != null ? omCollabDur(selectedAgent.durationSec) : '—'],
        [copy.inspTps, selectedAgent.avgTps != null ? `${Math.round(selectedAgent.avgTps * 10) / 10}` : '—'],
        [copy.inspContext, selectedAgent.ctxPct != null ? `${selectedAgent.ctxPct}%` : '—'],
        [copy.inspConfidence, selectedAgent.confidence || '—'],
        [copy.inspParentStep, selectedAgent.parentStepIndex != null ? `S${selectedAgent.parentStepIndex}` : '—']
      ];
      for (const [lbl, val] of inspMetrics) {
        const cell = doc.createElement('div');
        cell.className = 'om-collab-insp-cell';
        const l = doc.createElement('span');
        l.textContent = lbl;
        const v = doc.createElement('strong');
        v.textContent = val;
        cell.appendChild(l);
        cell.appendChild(v);
        grid.appendChild(cell);
      }
      insp.appendChild(grid);

      const bar = doc.createElement('div');
      bar.className = 'om-collab-mini-bar';
      bar.setAttribute('data-om-collab-insp-bar', 'true');
      appendCompositionBarSegments(
        bar,
        selectedAgent.inputTokens,
        selectedAgent.cacheWriteTokens,
        selectedAgent.cacheReadTokens,
        selectedAgent.outputTokens
      );
      insp.appendChild(bar);

      const modelsHost = doc.createElement('div');
      modelsHost.className = 'om-collab-insp-models';
      const breakdown = Array.isArray(selectedAgent.modelBreakdown) ? selectedAgent.modelBreakdown : [];
      if (!breakdown.length) {
        const em = doc.createElement('div');
        em.className = 'om-collab-subtle';
        em.textContent = copy.inspNoModels;
        modelsHost.appendChild(em);
      } else {
        for (const mb of breakdown) {
          const row = doc.createElement('div');
          row.className = 'om-collab-insp-model';
          const nm = doc.createElement('span');
          nm.textContent = String(mb.modelLabel || '—');
          nm.title = nm.textContent;
          const val = doc.createElement('span');
          val.className = 'om-collab-subtle';
          val.textContent = `${omCollabShort(mb.totalTokens || 0)} tok · ${Number(mb.callCount || 0)}${copy.inspModelCalls}`;
          row.appendChild(nm);
          row.appendChild(val);
          modelsHost.appendChild(row);
        }
      }
      insp.appendChild(modelsHost);
      netCard.appendChild(insp);
    }

    return netCard;
  }

  function buildCrossSortContent(copy) {
    const f = doc.createDocumentFragment();
    for (const [sv, sl] of [['oldest', copy.sortOldest], ['newest', copy.sortNewest]]) {
      const sb = doc.createElement('button');
      sb.type = 'button';
      sb.className = `om-collab-pill${st.crossSort === sv ? ' is-active' : ''}`;
      sb.textContent = sl;
      sb.addEventListener('click', () => {
        st.crossSort = sv;
        renderAll(null, null, {
          dirtyTargets: ['board'],
          extraRenderTabs: st.subTab === 'board' ? null : ['board']
        });
      });
      f.appendChild(sb);
    }
    return f;
  }

  function buildCrossBodyContent(snap, selectedAgent, copy) {
    const f = doc.createDocumentFragment();
    const cq = st.crossQuery.trim().toLowerCase();
    let visCross = snap.crossEvents.filter(ev => {
      if (!omCollabMatchesSelectedAgent(ev, st.selectedAgentId, selectedAgent, 'cross')) return false;
      if (!cq) return true;
      return `${ev.role || ''} ${ev.detail || ''}`.toLowerCase().includes(cq);
    });
    if (st.crossSort === 'newest') visCross = visCross.slice().reverse();

    if (!visCross.length) {
      const em = doc.createElement('div');
      em.className = 'om-collab-empty';
      em.textContent = copy.emptyCross;
      f.appendChild(em);
    } else {
      const list = doc.createElement('div');
      list.className = 'om-collab-list';
      for (const ev of visCross.slice(0, 40)) {
        const row = doc.createElement('div');
        row.className = 'om-collab-row';
        const top = doc.createElement('div');
        top.className = 'om-collab-node-top';
        const l = doc.createElement('strong');
        l.textContent = `S${ev.stepIndex ?? '?'} · ${ev.role || 'agent'}`;
        const r = doc.createElement('span');
        r.className = 'om-collab-subtle';
        r.textContent = ev.totalTokens > 0 ? `${omCollabShort(ev.totalTokens)} tok` : (ev.durationSec ? omCollabDur(ev.durationSec) : String(ev.status || ''));
        top.appendChild(l);
        top.appendChild(r);
        const det = doc.createElement('div');
        det.className = 'om-collab-subtle';
        det.textContent = ev.detail || '—';
        row.appendChild(top);
        row.appendChild(det);
        list.appendChild(row);
      }
      f.appendChild(list);
    }
    return f;
  }

  function buildTasksBodyContent(snap, selectedAgent, copy) {
    const f = doc.createDocumentFragment();
    const taskCounts = { in_progress: 0, pending: 0, completed: 0 };
    for (const tk of snap.delegatedTasks) taskCounts[classifyTaskStatus(tk)]++;
    const tFilterSeg = doc.createElement('div');
    tFilterSeg.className = 'om-collab-seg';
    for (const [fk, fl, fc] of [
      ['all', copy.filterAll, snap.delegatedTasks.length],
      ['in_progress', copy.statusRunning, taskCounts.in_progress],
      ['pending', copy.statusPending, taskCounts.pending],
      ['completed', copy.statusDone, taskCounts.completed]
    ]) {
      const pb = doc.createElement('button');
      pb.type = 'button';
      pb.className = `om-collab-pill${st.taskFilter === fk ? ' is-active' : ''}`;
      pb.setAttribute('data-om-task-filter', fk);
      pb.setAttribute('aria-pressed', st.taskFilter === fk ? 'true' : 'false');
      pb.textContent = `${fl} ${fc}`;
      pb.addEventListener('click', () => {
        st.taskFilter = (fk !== 'all' && st.taskFilter === fk && omCollabSecondClickDismissEnabled()) ? 'all' : fk;
        renderAll(null, null, {
          dirtyTargets: ['board'],
          extraRenderTabs: st.subTab === 'board' ? null : ['board']
        });
      });
      tFilterSeg.appendChild(pb);
    }
    f.appendChild(tFilterSeg);

    const visTasks = snap.delegatedTasks.filter(tk => {
      if (!omCollabMatchesSelectedAgent(tk, st.selectedAgentId, selectedAgent, 'task')) return false;
      if (st.taskFilter !== 'all' && classifyTaskStatus(tk) !== st.taskFilter) return false;
      return true;
    });
    if (!visTasks.length) {
      const em = doc.createElement('div');
      em.className = 'om-collab-empty';
      em.textContent = copy.emptyTasks;
      f.appendChild(em);
    } else {
      const tList = doc.createElement('div');
      tList.className = 'om-collab-list';
      for (const tk of visTasks.slice(0, 30)) {
        const row = doc.createElement('div');
        row.className = 'om-collab-row';
        const top = doc.createElement('div');
        top.className = 'om-collab-node-top';
        const l = doc.createElement('strong');
        l.textContent = `${tk.role || 'task'} · ${tk.type || ''}`;
        const stKey = classifyTaskStatus(tk);
        const pill = doc.createElement('span');
        pill.className = 'om-collab-badge';
        pill.textContent = stKey === 'in_progress' ? copy.statusRunning : (stKey === 'pending' ? copy.statusPending : copy.statusDone);
        top.appendChild(l);
        top.appendChild(pill);
        const sum = doc.createElement('div');
        sum.className = 'om-collab-subtle';
        sum.textContent = tk.summary || '—';
        row.appendChild(top);
        row.appendChild(sum);
        tList.appendChild(row);
      }
      f.appendChild(tList);
    }
    return f;
  }

  function buildGraphPaneContent(snap, copy) {
    const graphCard = doc.createElement('section');
    graphCard.className = 'om-collab-card';
    graphCard.setAttribute('data-om-collab-relation-graph', 'true');
    const gHdr = doc.createElement('div');
    gHdr.className = 'om-collab-card-hdr';
    const gTitle = doc.createElement('div');
    gTitle.className = 'om-collab-card-title';
    gTitle.textContent = copy.relGraphTitle;
    const gSub = doc.createElement('span');
    gSub.className = 'om-collab-subtle';
    gSub.textContent = snap.crossEvents.length + ' ' + copy.recordsLabel + ' · ' + snap.nodes.length + ' ' + copy.lanesLabel;
    gHdr.appendChild(gTitle);
    gHdr.appendChild(gSub);
    graphCard.appendChild(gHdr);

    const svgNS = 'http://www.w3.org/2000/svg';
    const relSvg = doc.createElementNS(svgNS, 'svg');
    relSvg.setAttribute('viewBox', '0 0 640 340');
    relSvg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    relSvg.setAttribute('class', 'om-collab-rel-svg');
    relSvg.setAttribute('data-om-collab-relation-svg', 'true');

    const nodeByKey = new Map();
    const relPos = new Map();
    const relCx = 320;
    const relCy = 172;
    const mainNode = snap.nodes[0] || null;
    const mainPt = { x: relCx, y: relCy };
    relPos.set('main', mainPt);
    if (mainNode) {
      nodeByKey.set('main', mainNode);
      if (mainNode.id) {
        relPos.set(mainNode.id, mainPt);
        nodeByKey.set(mainNode.id, mainNode);
      }
      if (mainNode.childCid) {
        relPos.set(mainNode.childCid, mainPt);
        nodeByKey.set(mainNode.childCid, mainNode);
      }
    }
    const relSubs = snap.nodes.slice(1);
    const subPoints = relSubs.map((n, i) => {
      const ang = -Math.PI / 2 + (i / Math.max(1, relSubs.length)) * Math.PI * 2;
      const pt = { x: relCx + Math.cos(ang) * 228, y: relCy + Math.sin(ang) * 120 };
      if (n.id) {
        relPos.set(n.id, pt);
        nodeByKey.set(n.id, n);
      }
      if (n.childCid) {
        relPos.set(n.childCid, pt);
        nodeByKey.set(n.childCid, n);
      }
      return { node: n, pt };
    });
    if (mainNode?.title && !relPos.has(mainNode.title)) {
      relPos.set(mainNode.title, mainPt);
      nodeByKey.set(mainNode.title, mainNode);
    }
    for (const { node: n, pt } of subPoints) {
      if (n.role && !relPos.has(n.role)) {
        relPos.set(n.role, pt);
        nodeByKey.set(n.role, n);
      }
      if (n.title && !relPos.has(n.title)) {
        relPos.set(n.title, pt);
        nodeByKey.set(n.title, n);
      }
    }
    const resolveNode = (key) => {
      const raw = String(key || '').trim();
      if (!raw || raw === 'main') return mainNode;
      return nodeByKey.get(raw) || null;
    };
    const resolveFirstNode = (candidates) => {
      for (const raw of candidates) {
        const clean = String(raw || '').trim();
        if (!clean) continue;
        const hit = resolveNode(clean);
        if (hit) return hit;
      }
      return null;
    };
    const relTitle = (key) => {
      const hit = resolveNode(key);
      if (hit) return hit.title || hit.id || copy.mainAgentFallback;
      const raw = String(key || '').trim();
      return !raw || raw === 'main' ? (mainNode?.title || copy.mainAgentFallback) : raw;
    };
    const relEdges = new Map();
    const taskEventKeys = new Set();
    const recordDirectedEdge = (fromNode, toNode) => {
      if (!fromNode || !toNode || fromNode.id === toNode.id) return false;
      const a = relPos.get(fromNode.id) || (fromNode.childCid ? relPos.get(fromNode.childCid) : null);
      const b = relPos.get(toNode.id) || (toNode.childCid ? relPos.get(toNode.childCid) : null);
      if (!a || !b) return false;
      const eid = fromNode.id + '->' + toNode.id;
      const cur = relEdges.get(eid);
      if (cur) cur.count += 1;
      else {
        relEdges.set(eid, {
          fromId: fromNode.id,
          toId: toNode.id,
          a,
          b,
          count: 1,
          from: relTitle(fromNode.id),
          to: relTitle(toNode.id)
        });
      }
      return true;
    };
    const isDispatchEvent = (ev) => {
      const dir = String(ev?.direction || '').trim().toLowerCase();
      if (dir === 'outbound' || dir === 'dispatch' || dir === 'main_to_sub') return true;
      const kind = String(ev?.kind || ev?.type || '').trim().toLowerCase();
      return kind === 'task_event'
        || kind.includes('delegate')
        || kind.includes('spawn')
        || kind.includes('dispatch')
        || kind.includes('wake')
        || kind.includes('invoke')
        || kind.includes('assign');
    };
    const isReportEvent = (ev) => {
      const dir = String(ev?.direction || '').trim().toLowerCase();
      if (dir === 'inbound' || dir === 'report' || dir === 'sub_to_main') return true;
      const kind = String(ev?.kind || ev?.type || '').trim().toLowerCase();
      return kind === 'subagent_call'
        || kind.includes('report')
        || kind.includes('result')
        || kind.includes('return')
        || kind.includes('reply')
        || kind.includes('response');
    };
    for (const ev of snap.crossEvents) {
      if (!ev || typeof ev !== 'object') continue;
      const explicitFrom = String(ev.fromAgentId || ev.from || ev.fromAgent || '').trim();
      const explicitTo = String(ev.toAgentId || ev.to || ev.toAgent || '').trim();
      const evKind = String(ev.kind || ev.type || '').trim().toLowerCase();
      let fromNode = null;
      let toNode = null;
      if (explicitFrom && explicitTo) {
        fromNode = resolveFirstNode([ev.fromAgentId, ev.from, ev.fromAgent]);
        toNode = resolveFirstNode([ev.toAgentId, ev.to, ev.toAgent]);
      } else if (isDispatchEvent(ev)) {
        fromNode = resolveFirstNode([ev.fromAgentId, ev.from, ev.fromAgent, 'main']);
        toNode = resolveFirstNode([ev.toAgentId, ev.to, ev.toAgent, ev.childCid, ev.agentId, ev.role, relSubs[0]?.id]);
      } else if (isReportEvent(ev)) {
        fromNode = resolveFirstNode([ev.fromAgentId, ev.from, ev.fromAgent, ev.childCid, ev.agentId, ev.role]);
        toNode = resolveFirstNode([ev.toAgentId, ev.to, ev.toAgent, 'main']);
      } else if (evKind === 'main_call') {
        if (explicitTo || ev.childCid) {
          fromNode = mainNode;
          toNode = resolveFirstNode([ev.toAgentId, ev.to, ev.toAgent, ev.childCid]);
        }
      } else if (explicitFrom) {
        fromNode = resolveFirstNode([ev.fromAgentId, ev.from, ev.fromAgent]);
        toNode = resolveFirstNode([ev.toAgentId, ev.to, ev.toAgent, ev.childCid, ev.agentId, ev.role, fromNode?.isMain ? relSubs[0]?.id : 'main']);
      } else {
        fromNode = resolveFirstNode([ev.childCid, ev.agentId, ev.role]);
        toNode = resolveFirstNode([ev.toAgentId, ev.to, ev.toAgent, fromNode?.isMain ? relSubs[0]?.id : 'main']);
      }
      if (recordDirectedEdge(fromNode, toNode) && evKind === 'task_event' && ev.stepIndex != null) {
        taskEventKeys.add(`${ev.stepIndex}|${fromNode.id}->${toNode.id}`);
      }
    }
    for (const rc of snap.receipts) {
      if (!rc || typeof rc !== 'object') continue;
      const fromRaw = String(rc.fromAgentId || rc.fromAgent || rc.from || '').trim();
      const toRaw = String(rc.toAgentId || rc.toAgent || rc.to || '').trim();
      if (!fromRaw && !toRaw) continue;
      const fromIsMain = !fromRaw || fromRaw === 'main' || Boolean(resolveNode(fromRaw)?.isMain);
      const toIsMain = !toRaw || toRaw === 'main' || Boolean(resolveNode(toRaw)?.isMain);
      const fromNode = fromIsMain
        ? mainNode
        : resolveFirstNode([rc.fromAgentId, toIsMain ? rc.childCid : '', rc.fromAgent, rc.from, rc.agentId]);
      const toNode = toIsMain
        ? mainNode
        : resolveFirstNode([rc.toAgentId, fromIsMain ? rc.childCid : '', rc.toAgent, rc.to, rc.agentId]);
      if (!fromNode || !toNode || fromNode.id === toNode.id) continue;
      if (String(rc.id || '').startsWith('rcpt-task-') && rc.stepIndex != null && taskEventKeys.has(`${rc.stepIndex}|${fromNode.id}->${toNode.id}`)) {
        continue;
      }
      recordDirectedEdge(fromNode, toNode);
    }
    const defs = doc.createElementNS(svgNS, 'defs');
    const arrowId = `${instanceUid}-rel-arrow`;
    const marker = doc.createElementNS(svgNS, 'marker');
    marker.setAttribute('id', arrowId);
    marker.setAttribute('viewBox', '0 0 8 8');
    marker.setAttribute('refX', '7');
    marker.setAttribute('refY', '4');
    marker.setAttribute('markerWidth', '6');
    marker.setAttribute('markerHeight', '6');
    marker.setAttribute('orient', 'auto');
    const arrowPath = doc.createElementNS(svgNS, 'path');
    arrowPath.setAttribute('d', 'M 0 1 L 7 4 L 0 7 z');
    arrowPath.setAttribute('fill', 'rgba(148,163,184,0.75)');
    marker.appendChild(arrowPath);
    defs.appendChild(marker);
    relSvg.appendChild(defs);
    for (const e of relEdges.values()) {
      const dx = e.b.x - e.a.x;
      const dy = e.b.y - e.a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const hasReverse = relEdges.has(e.toId + '->' + e.fromId);
      const lineOffset = hasReverse ? 6 : 0;
      const x1 = e.a.x + nx * lineOffset;
      const y1 = e.a.y + ny * lineOffset;
      const x2 = e.b.x + nx * lineOffset;
      const y2 = e.b.y + ny * lineOffset;
      const line = doc.createElementNS(svgNS, 'line');
      line.setAttribute('x1', x1.toFixed(1));
      line.setAttribute('y1', y1.toFixed(1));
      line.setAttribute('x2', x2.toFixed(1));
      line.setAttribute('y2', y2.toFixed(1));
      line.setAttribute('stroke', 'rgba(148,163,184,0.5)');
      line.setAttribute('stroke-width', String(1 + Math.min(4, e.count)));
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('marker-end', `url(#${arrowId})`);
      line.setAttribute('data-om-collab-edge', `${e.fromId}->${e.toId}`);
      line.setAttribute('data-om-collab-edge-from', e.fromId);
      line.setAttribute('data-om-collab-edge-to', e.toId);
      line.setAttribute('data-om-collab-edge-count', String(e.count));
      const tip = doc.createElementNS(svgNS, 'title');
      tip.textContent = e.from + ' → ' + e.to + ' × ' + e.count;
      line.appendChild(tip);
      relSvg.appendChild(line);
      if (e.count > 1) {
        const labelOffset = hasReverse ? 14 : 0;
        const lx = (e.a.x + e.b.x) / 2 + nx * labelOffset;
        const ly = (e.a.y + e.b.y) / 2 + (hasReverse ? ny * labelOffset : -4);
        const cnt = doc.createElementNS(svgNS, 'text');
        cnt.setAttribute('x', lx.toFixed(1));
        cnt.setAttribute('y', ly.toFixed(1));
        cnt.setAttribute('text-anchor', 'middle');
        if (hasReverse) cnt.setAttribute('dominant-baseline', 'central');
        cnt.setAttribute('font-size', '9.5');
        cnt.setAttribute('fill', 'rgba(148,163,184,0.85)');
        cnt.setAttribute('data-om-collab-edge-label', `${e.fromId}->${e.toId}`);
        cnt.textContent = '×' + e.count;
        relSvg.appendChild(cnt);
      }
    }
    for (const n of snap.nodes) {
      const pt = relPos.get(n.id);
      if (!pt) continue;
      const g = doc.createElementNS(svgNS, 'g');
      g.setAttribute('data-om-collab-rel-node', n.id);
      const dot = doc.createElementNS(svgNS, 'circle');
      dot.setAttribute('cx', pt.x.toFixed(1));
      dot.setAttribute('cy', pt.y.toFixed(1));
      dot.setAttribute('r', n.isMain ? '17' : '12');
      dot.setAttribute('fill', n.isMain ? 'var(--ag-viz-fresh-mid, #5B8DEF)' : 'var(--ag-viz-injection-mid, #8A9947)');
      dot.setAttribute('stroke', 'rgba(255,255,255,0.35)');
      dot.setAttribute('stroke-width', '1');
      const label = doc.createElementNS(svgNS, 'text');
      label.setAttribute('x', pt.x.toFixed(1));
      label.setAttribute('y', String(Math.round(pt.y + (n.isMain ? 32 : 26))));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('fill', 'currentColor');
      label.setAttribute('font-size', '10.5');
      label.setAttribute('font-weight', n.isMain ? '500' : '450');
      const short = String(n.title || '');
      label.textContent = short.length > 14 ? short.slice(0, 13) + '…' : short;
      const tn = doc.createElementNS(svgNS, 'title');
      tn.textContent = String(n.title || n.id);
      label.appendChild(tn);
      g.appendChild(dot);
      g.appendChild(label);
      relSvg.appendChild(g);
    }
    graphCard.appendChild(relSvg);
    if (!relEdges.size) {
      const gEmpty = doc.createElement('div');
      gEmpty.className = 'om-collab-empty';
      gEmpty.setAttribute('data-om-collab-relation-empty', 'true');
      gEmpty.textContent = copy.emptyCross;
      graphCard.appendChild(gEmpty);
    }
    return graphCard;
  }

  function buildEventFilterContent(snap, copy) {
    const f = doc.createDocumentFragment();
    const evCounts = { message: 0, report: 0, delegate: 0 };
    for (const rc of snap.receipts) evCounts[classifyEventKind(rc)]++;
    for (const [ek, elbl, ec] of [
      ['all', copy.filterAll, snap.receipts.length],
      ['message', copy.filterMsg, evCounts.message],
      ['report', copy.filterReport, evCounts.report],
      ['delegate', copy.filterDelegate, evCounts.delegate]
    ]) {
      const eb = doc.createElement('button');
      eb.type = 'button';
      eb.className = `om-collab-pill${st.eventFilter === ek ? ' is-active' : ''}`;
      eb.setAttribute('data-om-event-filter', ek);
      eb.setAttribute('aria-pressed', st.eventFilter === ek ? 'true' : 'false');
      eb.textContent = `${elbl} ${ec}`;
      eb.addEventListener('click', () => {
        st.eventFilter = (ek !== 'all' && st.eventFilter === ek && omCollabSecondClickDismissEnabled()) ? 'all' : ek;
        renderAll(null, null, {
          dirtyTargets: ['board'],
          extraRenderTabs: st.subTab === 'board' ? null : ['board']
        });
      });
      f.appendChild(eb);
    }
    return f;
  }

  function buildEventBodyContent(snap, selectedAgent, copy) {
    const eq = st.eventQuery.trim().toLowerCase();
    const visReceipts = snap.receipts.filter(rc => {
      if (!omCollabMatchesSelectedAgent(rc, st.selectedAgentId, selectedAgent, 'receipt')) return false;
      if (st.eventFilter !== 'all' && classifyEventKind(rc) !== st.eventFilter) return false;
      if (!eq) return true;
      return `${rc.fromAgent || ''} ${rc.toAgent || ''} ${rc.summary || ''} ${rc.detail || ''}`.toLowerCase().includes(eq);
    });

    const evSplit = doc.createElement('div');
    evSplit.className = 'om-collab-events-split';

    const evLeft = doc.createElement('div');
    if (!visReceipts.length) {
      const em = doc.createElement('div');
      em.className = 'om-collab-empty';
      em.textContent = copy.emptyEvents;
      evLeft.appendChild(em);
    } else {
      const eList = doc.createElement('div');
      eList.className = 'om-collab-list';
      for (const rc of visReceipts.slice(0, 50)) {
        const rid = String(rc.id || `${rc.fromAgent}-${rc.toAgent}-${rc.stepIndex}`);
        const isSel = st.selectedEventId === rid;
        const row = doc.createElement('div');
        row.className = `om-collab-row${isSel ? ' is-active' : ''}`;
        row.setAttribute('data-om-collab-event-row', rid);
        row.setAttribute('role', 'button');
        row.setAttribute('tabindex', '0');
        row.setAttribute('aria-selected', isSel ? 'true' : 'false');
        row.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        const top = doc.createElement('div');
        top.className = 'om-collab-node-top';
        const route = doc.createElement('strong');
        route.textContent = `${rc.fromAgent || 'main'} -> ${rc.toAgent || 'subagent'}`;
        const meta = doc.createElement('span');
        meta.className = 'om-collab-subtle';
        meta.textContent = `S${rc.stepIndex ?? '?'} · ${rc.kind || 'msg'}`;
        top.appendChild(route);
        top.appendChild(meta);
        const sum = doc.createElement('div');
        sum.className = 'om-collab-subtle';
        sum.textContent = rc.summary || '—';
        row.appendChild(top);
        row.appendChild(sum);
        row.addEventListener('click', () => {
          st.selectedEventId = (st.selectedEventId === rid && omCollabSecondClickDismissEnabled()) ? null : rid;
          renderAll(null, { kind: 'eventRow', key: rid }, {
            dirtyTargets: ['board'],
            extraRenderTabs: st.subTab === 'board' ? null : ['board']
          });
        });
        row.addEventListener('keydown', (ev) => {
          const k = String(ev?.key || '');
          if (k === 'Enter' || k === ' ') {
            ev.preventDefault?.();
            st.selectedEventId = (st.selectedEventId === rid && omCollabSecondClickDismissEnabled()) ? null : rid;
            renderAll(null, { kind: 'eventRow', key: rid }, {
              dirtyTargets: ['board'],
              extraRenderTabs: st.subTab === 'board' ? null : ['board']
            });
          } else if (k === 'ArrowDown' || k === 'ArrowUp') {
            const rows = Array.from(eList.querySelectorAll('[data-om-collab-event-row]'));
            const cur = rows.indexOf(row);
            const next = k === 'ArrowDown' ? Math.min(rows.length - 1, cur + 1) : Math.max(0, cur - 1);
            if (next !== cur && rows[next]) {
              ev.preventDefault?.();
              try { rows[next].focus?.({ preventScroll: true }); } catch { }
            }
          }
        });
        eList.appendChild(row);
      }
      evLeft.appendChild(eList);
    }

    const evRight = doc.createElement('div');
    evRight.className = 'om-collab-detail-box';
    evRight.setAttribute('data-om-collab-event-detail', 'true');
    const activeRc = st.selectedEventId != null
      ? (visReceipts.find(rc => String(rc.id || `${rc.fromAgent}-${rc.toAgent}-${rc.stepIndex}`) === st.selectedEventId) || null)
      : null;
    if (!activeRc) {
      const em = doc.createElement('div');
      em.className = 'om-collab-empty';
      em.textContent = copy.selectEventHint;
      evRight.appendChild(em);
    } else {
      const dTop = doc.createElement('strong');
      dTop.textContent = `${activeRc.fromAgent || 'main'} -> ${activeRc.toAgent || 'subagent'} · S${activeRc.stepIndex ?? '?'}`;
      const pre = doc.createElement('pre');
      pre.className = 'om-collab-pre';
      pre.textContent = activeRc.detail || activeRc.summary || '—';
      evRight.appendChild(dTop);
      evRight.appendChild(pre);
    }

    evSplit.appendChild(evLeft);
    evSplit.appendChild(evRight);
    return evSplit;
  }

  function applySearchQueryChange(kind, rawValue, focusOverride = null) {
    if (st.disposed) return;
    const normalized = String(rawValue || '');
    const prevValue = kind === 'cross' ? st.crossQuery : st.eventQuery;
    if (kind === 'cross') st.crossQuery = normalized;
    else st.eventQuery = normalized;
    if (normalized === prevValue && !focusOverride) return;
    const copy = omCollabGetCopy(st.lang);
    const snap = st.cachedSnap || omCollabNormalizeData(st.data, copy);
    st.cachedSnap = snap;
    const selectedAgent = st.selectedAgentId
      ? snap.nodes.find((n) => n.id === st.selectedAgentId) || null
      : null;
    const prevTop = scrollRoot.scrollTop;
    st.renderCount += 1;
    if (st.subTab === 'board' && shell.boardRefs) {
      if (kind === 'cross') {
        shell.boardRefs.crossBody.replaceChildren(buildCrossBodyContent(snap, selectedAgent, copy));
      } else {
        shell.boardRefs.eventBody.replaceChildren(buildEventBodyContent(snap, selectedAgent, copy));
      }
      st.paneRenderCounts.board += 1;
      st.dirtyPanes.board = false;
      shell.panes.board.setAttribute('data-om-collab-pane-dirty', 'false');
    } else {
      markPaneDirty('board');
    }
    scrollRoot.scrollTop = prevTop;
    if (focusOverride) restoreFocusSnapshot(focusOverride);
  }

  function commitSearchImmediate(kind, rawValue, focusOverride = null) {
    clearSearchTimer(kind);
    applySearchQueryChange(kind, rawValue, focusOverride);
  }

  function scheduleDebouncedSearch(kind, rawValue) {
    const nextValue = String(rawValue || '');
    clearSearchTimer(kind);
    const delay = st.searchDebounceMs;
    const { setFn } = getTimerApi();
    if (delay <= 0 || !setFn) {
      applySearchQueryChange(kind, nextValue);
      return;
    }
    if (kind === 'cross') {
      st.pendingCrossQuery = nextValue;
      st.crossSearchTimer = setFn(() => {
        const queued = st.pendingCrossQuery;
        st.crossSearchTimer = null;
        st.pendingCrossQuery = null;
        if (st.disposed || st.crossComposing) return;
        applySearchQueryChange('cross', queued != null ? queued : (shell.boardRefs?.cSearch?.value || ''));
      }, delay);
    } else {
      st.pendingEventQuery = nextValue;
      st.eventSearchTimer = setFn(() => {
        const queued = st.pendingEventQuery;
        st.eventSearchTimer = null;
        st.pendingEventQuery = null;
        if (st.disposed || st.eventComposing) return;
        applySearchQueryChange('event', queued != null ? queued : (shell.boardRefs?.eSearch?.value || ''));
      }, delay);
    }
  }

  function flushSearch() {
    if (st.disposed) return;
    if (st.crossSearchTimer != null || st.pendingCrossQuery !== null) {
      const val = st.pendingCrossQuery != null ? st.pendingCrossQuery : (shell.boardRefs?.cSearch?.value || '');
      commitSearchImmediate('cross', val);
    }
    if (st.eventSearchTimer != null || st.pendingEventQuery !== null) {
      const val = st.pendingEventQuery != null ? st.pendingEventQuery : (shell.boardRefs?.eSearch?.value || '');
      commitSearchImmediate('event', val);
    }
  }

  function ensureBoardShell() {
    if (shell.boardRefs && shell.panes.board && omCollabNodeContains(shell.panes.board, shell.boardRefs.cSearch)) {
      return shell.boardRefs;
    }
    const rightStack = doc.createElement('div');
    rightStack.className = 'om-collab-right-stack';

    const crossCard = doc.createElement('section');
    crossCard.className = 'om-collab-card';
    crossCard.setAttribute('data-om-collab-swimlane', 'true');
    const cHdr = doc.createElement('div');
    cHdr.className = 'om-collab-card-hdr';
    const cTitle = doc.createElement('div');
    cTitle.className = 'om-collab-card-title';
    cTitle.setAttribute('data-om-collab-cross-title', 'true');

    const cTools = doc.createElement('div');
    cTools.style.cssText = 'display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;';
    const cMeta = doc.createElement('span');
    cMeta.className = 'om-collab-subtle';
    cMeta.setAttribute('data-om-collab-cross-meta', 'true');
    const cSearch = doc.createElement('input');
    cSearch.type = 'search';
    cSearch.className = 'om-collab-input';
    cSearch.setAttribute('data-om-collab-search', 'cross');
    cSearch.value = st.crossQuery;
    cSearch.addEventListener('compositionstart', () => {
      st.crossComposing = true;
      clearSearchTimer('cross');
    });
    cSearch.addEventListener('compositionend', () => {
      st.crossComposing = false;
      commitSearchImmediate('cross', cSearch.value);
    });
    cSearch.addEventListener('blur', () => {
      if (st.disposed) return;
      if (st.crossComposing || st.crossSearchTimer != null || st.pendingCrossQuery !== null) {
        st.crossComposing = false;
        commitSearchImmediate('cross', cSearch.value);
      }
    });
    cSearch.addEventListener('input', (ev) => {
      if (st.crossComposing || ev?.isComposing || ev?.inputType === 'insertCompositionText') return;
      scheduleDebouncedSearch('cross', cSearch.value);
    });
    cSearch.addEventListener('keydown', (ev) => {
      if (isImeKeyEvent(ev, st.crossComposing)) return;
      if (ev?.key === 'Escape' && (cSearch.value || st.crossQuery || st.pendingCrossQuery)) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        cSearch.value = '';
        commitSearchImmediate('cross', '', { kind: 'search', key: 'cross', selStart: 0, selEnd: 0 });
      }
    });
    const sortSeg = doc.createElement('div');
    sortSeg.className = 'om-collab-seg';
    sortSeg.setAttribute('data-om-collab-cross-sort', 'true');
    cTools.appendChild(cMeta);
    cTools.appendChild(cSearch);
    cTools.appendChild(sortSeg);
    cHdr.appendChild(cTitle);
    cHdr.appendChild(cTools);
    crossCard.appendChild(cHdr);

    const crossBody = doc.createElement('div');
    crossBody.setAttribute('data-om-collab-cross-body', 'true');
    crossCard.appendChild(crossBody);

    const tasksCard = doc.createElement('section');
    tasksCard.className = 'om-collab-card';
    tasksCard.setAttribute('data-om-collab-tasks', 'true');
    const tHdr = doc.createElement('div');
    tHdr.className = 'om-collab-card-hdr';
    const tTitle = doc.createElement('div');
    tTitle.className = 'om-collab-card-title';
    tTitle.setAttribute('data-om-collab-tasks-title', 'true');
    const tTotal = doc.createElement('span');
    tTotal.className = 'om-collab-subtle';
    tTotal.setAttribute('data-om-collab-tasks-total', 'true');
    tHdr.appendChild(tTitle);
    tHdr.appendChild(tTotal);
    tasksCard.appendChild(tHdr);

    const tasksBody = doc.createElement('div');
    tasksBody.setAttribute('data-om-collab-tasks-body', 'true');
    tasksCard.appendChild(tasksBody);

    rightStack.appendChild(crossCard);
    rightStack.appendChild(tasksCard);

    const evCard = doc.createElement('section');
    evCard.className = 'om-collab-card';
    evCard.setAttribute('data-om-collab-events', 'true');
    const eHdr = doc.createElement('div');
    eHdr.className = 'om-collab-card-hdr';
    const eTitle = doc.createElement('div');
    eTitle.className = 'om-collab-card-title';
    eTitle.setAttribute('data-om-collab-event-title', 'true');

    const eSeg = doc.createElement('div');
    eSeg.className = 'om-collab-seg';
    eSeg.setAttribute('data-om-collab-event-filters', 'true');

    const eSearch = doc.createElement('input');
    eSearch.type = 'search';
    eSearch.className = 'om-collab-input';
    eSearch.setAttribute('data-om-collab-search', 'event');
    eSearch.value = st.eventQuery;
    eSearch.addEventListener('compositionstart', () => {
      st.eventComposing = true;
      clearSearchTimer('event');
    });
    eSearch.addEventListener('compositionend', () => {
      st.eventComposing = false;
      commitSearchImmediate('event', eSearch.value);
    });
    eSearch.addEventListener('blur', () => {
      if (st.disposed) return;
      if (st.eventComposing || st.eventSearchTimer != null || st.pendingEventQuery !== null) {
        st.eventComposing = false;
        commitSearchImmediate('event', eSearch.value);
      }
    });
    eSearch.addEventListener('input', (ev) => {
      if (st.eventComposing || ev?.isComposing || ev?.inputType === 'insertCompositionText') return;
      scheduleDebouncedSearch('event', eSearch.value);
    });
    eSearch.addEventListener('keydown', (ev) => {
      if (isImeKeyEvent(ev, st.eventComposing)) return;
      if (ev?.key === 'Escape' && (eSearch.value || st.eventQuery || st.pendingEventQuery)) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        eSearch.value = '';
        commitSearchImmediate('event', '', { kind: 'search', key: 'event', selStart: 0, selEnd: 0 });
      }
    });
    const eTools = doc.createElement('div');
    eTools.style.cssText = 'display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;';
    eTools.appendChild(eSeg);
    eTools.appendChild(eSearch);
    eHdr.appendChild(eTitle);
    eHdr.appendChild(eTools);
    evCard.appendChild(eHdr);

    const eventBody = doc.createElement('div');
    eventBody.setAttribute('data-om-collab-event-body', 'true');
    evCard.appendChild(eventBody);

    shell.panes.board.replaceChildren(rightStack, evCard);
    shell.boardRefs = {
      crossTitle: cTitle,
      crossMeta: cMeta,
      crossSort: sortSeg,
      crossBody,
      cSearch,
      tasksTitle: tTitle,
      tasksTotal: tTotal,
      tasksBody,
      eventTitle: eTitle,
      eventFilters: eSeg,
      eventBody,
      eSearch
    };
    return shell.boardRefs;
  }

  function renderPane(tabKey, snap, selectedAgent, copy) {
    const pane = shell.panes[tabKey];
    if (!pane) return;
    if (tabKey === 'overview') {
      pane.replaceChildren(buildOverviewPaneContent(snap, copy));
    } else if (tabKey === 'members') {
      pane.replaceChildren(buildMembersPaneContent(snap, selectedAgent, copy));
    } else if (tabKey === 'graph') {
      pane.replaceChildren(buildGraphPaneContent(snap, copy));
    } else if (tabKey === 'board') {
      const refs = ensureBoardShell();
      refs.crossTitle.textContent = copy.crossTitle;
      refs.crossMeta.textContent = `${snap.crossEvents.length} ${copy.recordsLabel} · ${snap.nodes.length} ${copy.lanesLabel}`;
      refs.cSearch.placeholder = copy.searchAgent;
      refs.cSearch.setAttribute('aria-label', copy.searchAgent);
      if (!st.crossComposing && st.crossSearchTimer == null && refs.cSearch.value !== st.crossQuery) {
        refs.cSearch.value = st.crossQuery;
      }
      refs.crossSort.replaceChildren(buildCrossSortContent(copy));
      refs.crossBody.replaceChildren(buildCrossBodyContent(snap, selectedAgent, copy));

      refs.tasksTitle.textContent = copy.tasksTitle;
      refs.tasksTotal.textContent = `${snap.delegatedTasks.length} ${copy.tasksTotalSuffix}`;
      refs.tasksBody.replaceChildren(buildTasksBodyContent(snap, selectedAgent, copy));

      refs.eventTitle.textContent = copy.eventsTitle;
      refs.eventFilters.replaceChildren(buildEventFilterContent(snap, copy));
      refs.eSearch.placeholder = copy.searchEvent;
      refs.eSearch.setAttribute('aria-label', copy.searchEvent);
      if (!st.eventComposing && st.eventSearchTimer == null && refs.eSearch.value !== st.eventQuery) {
        refs.eSearch.value = st.eventQuery;
      }
      refs.eventBody.replaceChildren(buildEventBodyContent(snap, selectedAgent, copy));
    }
    st.dirtyPanes[tabKey] = false;
    st.paneRenderCounts[tabKey] += 1;
    pane.setAttribute('data-om-collab-pane-dirty', 'false');
  }

  function patchWhileSearchActive(snap, selectedAgent, copy) {
    if (st.subTab !== 'board' || !shell.mounted || !shell.boardRefs) return false;
    syncSubBar(snap, copy);
    renderPane('board', snap, selectedAgent, copy);
    return true;
  }

  function renderAll(prebuiltSnap = null, focusOverride = null, renderOpts = null) {
    if (st.disposed) return;
    const focusSnap = focusOverride || captureFocusSnapshot();
    const copy = omCollabGetCopy(st.lang);
    const snap = prebuiltSnap || omCollabNormalizeData(st.data, copy);
    st.cachedSnap = snap;
    st.lastDataSig = buildCollabDataSignature(snap, st.lang);
    st.renderCount += 1;
    const prevTop = scrollRoot.scrollTop;
    const selectedAgent = st.selectedAgentId
      ? snap.nodes.find((n) => n.id === st.selectedAgentId) || null
      : null;

    const isInitialMount = !shell.mounted || Boolean(renderOpts?.isInitialMount);
    ensureShell();
    const dirtyTargets = Array.isArray(renderOpts?.dirtyTargets) ? renderOpts.dirtyTargets : OM_COLLAB_SUBTABS;
    markPanesDirty(dirtyTargets);

    const activeSearch = getActiveSearchContext();
    if (activeSearch && patchWhileSearchActive(snap, selectedAgent, copy)) {
      scrollRoot.scrollTop = prevTop;
      if (focusOverride) restoreFocusSnapshot(focusOverride);
      return;
    }

    if (st.subTab !== 'board') {
      resetComposingFlags();
    }

    syncSubBar(snap, copy);

    const tabsToRender = new Set();
    if (st.dirtyPanes[st.subTab]) {
      tabsToRender.add(st.subTab);
    }
    if (isInitialMount && st.opts?.lazyInitialMount !== true) {
      tabsToRender.add('overview');
      tabsToRender.add('members');
      tabsToRender.add('board');
    }
    if (Array.isArray(renderOpts?.extraRenderTabs)) {
      for (let i = 0; i < renderOpts.extraRenderTabs.length; i += 1) {
        const extra = renderOpts.extraRenderTabs[i];
        if (OM_COLLAB_SUBTABS.includes(extra)) tabsToRender.add(extra);
      }
    }

    for (const tabKey of tabsToRender) {
      renderPane(tabKey, snap, selectedAgent, copy);
    }

    scrollRoot.scrollTop = prevTop;
    if (focusOverride || (focusSnap && (focusSnap.kind === 'node' || focusSnap.kind === 'eventRow'))) {
      restoreFocusSnapshot(focusOverride || focusSnap);
    }
  }

  function setActive(active) {
    st.active = Boolean(active);
    if (st.active && !st.disposed) {
      if (isCollabHostHidden()) {
        scrollRoot.setAttribute('data-om-motion-paused', 'true');
        st.pendingRenderOnVisible = true;
        return;
      }
      scrollRoot.removeAttribute('data-om-motion-paused');
      st.pendingRenderOnVisible = false;
      renderAll();
    }
  }

  function setLang(nextLang) {
    st.lang = omCollabResolveLang(nextLang);
    if (!st.disposed) {
      if (isCollabHostHidden()) {
        scrollRoot.setAttribute('data-om-motion-paused', 'true');
        st.pendingRenderOnVisible = true;
        return;
      }
      scrollRoot.removeAttribute('data-om-motion-paused');
      st.pendingRenderOnVisible = false;
      renderAll();
    }
  }

  function update(nextData, nextOpts = {}) {
    if (st.disposed) return;
    const prevLang = st.lang;
    st.data = nextData;
    if (nextOpts && typeof nextOpts === 'object') {
      st.opts = { ...st.opts, ...nextOpts };
      if (nextOpts.lang) st.lang = omCollabResolveLang(nextOpts.lang);
      if (typeof nextOpts.active === 'boolean') st.active = nextOpts.active;
      if (nextOpts.searchDebounceMs !== undefined) {
        st.searchDebounceMs = resolveDebounceMs(nextOpts.searchDebounceMs);
      }
    }
    if (!st.active) return;
    if (isCollabHostHidden() && nextOpts?.force !== true) {
      scrollRoot.setAttribute('data-om-motion-paused', 'true');
      st.pendingRenderOnVisible = true;
      return;
    }
    if (!isCollabHostHidden()) {
      scrollRoot.removeAttribute('data-om-motion-paused');
    }
    st.pendingRenderOnVisible = false;
    const copy = omCollabGetCopy(st.lang);
    const nextSnap = omCollabNormalizeData(st.data, copy);
    if (nextOpts?.force !== true && st.lang === prevLang && st.lastDataSig) {
      if (buildCollabDataSignature(nextSnap, st.lang) === st.lastDataSig) return;
    }
    renderAll(nextSnap);
  }

  function cleanup() {
    if (st.disposed) return;
    st.disposed = true;
    st.active = false;
    clearSearchTimer();
    resetComposingFlags();
    try { doc.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
    try { win?.removeEventListener?.('focus', onVisibilityChange); } catch { }
    try { win?.removeEventListener?.('resize', onVisibilityChange); } catch { }
    try { win?.removeEventListener?.('blur', onVisibilityChange); } catch { }
    if (containerEl.__omCollabCtrl === handle) {
      delete containerEl.__omCollabCtrl;
    }
  }

  const handle = {
    update,
    setActive,
    setLang,
    flushSearch,
    cleanup,
    destroy: cleanup,
    getState: () => ({
      lang: st.lang,
      active: st.active,
      subTab: st.subTab,
      selectedAgentId: st.selectedAgentId,
      selectedEventId: st.selectedEventId,
      taskFilter: st.taskFilter,
      eventFilter: st.eventFilter,
      crossComposing: st.crossComposing,
      eventComposing: st.eventComposing,
      crossQuery: st.crossQuery,
      eventQuery: st.eventQuery,
      searchDebounceMs: st.searchDebounceMs,
      dirtyPanes: { ...st.dirtyPanes },
      paneRenderCounts: { ...st.paneRenderCounts },
      renderCount: st.renderCount,
      pendingRenderOnVisible: Boolean(st.pendingRenderOnVisible),
      motionPaused: scrollRoot.getAttribute('data-om-motion-paused') === 'true'
    })
  };

  containerEl.__omCollabCtrl = handle;
  renderAll(null, null, { isInitialMount: true });
  return handle;
}

if (typeof window !== 'undefined') {
  window.renderAgentCollabInto = renderAgentCollabInto;
}

function resolveCollabTaskStatusLabel(statusVal) {
  const s = String(statusVal || '').toLowerCase();
  if (s === 'in_progress' || s === 'running') return t('session.collab.taskInProgress');
  if (s === 'pending' || s === 'queued') return t('session.collab.taskPending');
  if (s === 'failed' || s === 'error') return 'ERR';
  return t('session.collab.taskCompleted');
}

function buildCollabMiniBar(inpTok, cacheTok, outTok, cacheWriteTok = 0) {
  const bar = document.createElement('div');
  bar.className = 'csi-archive-bar';
  const inp = omCollabNonNeg(inpTok, 0);
  const cw = omCollabNonNeg(cacheWriteTok, 0);
  const cr = omCollabNonNeg(cacheTok, 0);
  const out = omCollabNonNeg(outTok, 0);
  const tot = Math.max(1, inp + cw + cr + out);
  const segs = [
    ['var(--ag-viz-fresh-mid, #5B8DEF)', (inp / tot) * 100, 'input'],
    ['var(--ag-viz-cache-write-mid, #C9973F)', (cw / tot) * 100, 'cache-write'],
    ['var(--ag-viz-cache-mid, #389A8B)', (cr / tot) * 100, 'cache-read'],
    ['var(--ag-viz-output-mid, #9B82E0)', (out / tot) * 100, 'output']
  ];
  for (const [col, pct, segKind] of segs) {
    if (pct <= 0) continue;
    const d = document.createElement('div');
    d.setAttribute('data-om-collab-bar-seg', segKind);
    d.style.cssText = `width:${Math.max(2, pct).toFixed(1)}%;background:${col};height:100%;`;
    bar.appendChild(d);
  }
  return bar;
}

function renderAgentCollabHubWidget(tl) {
  const countPill = el('ctx-collab-count-pill');
  const summaryStrip = el('ctx-collab-summary-strip');
  const emptyBox = el('ctx-collab-empty');
  const workspaceBox = el('ctx-collab-workspace');
  const topoList = el('ctx-collab-topology-list');
  const swimlaneBox = el('ctx-collab-swimlane');
  const tasksBox = el('ctx-collab-tasks');
  const receiptStream = el('ctx-collab-receipt-stream');
  const receiptDetail = el('ctx-collab-receipt-detail');
  if (!summaryStrip || !workspaceBox) return;

  const hub = tl?.agentCollabHub || tl?.agentFleetSummary || null;
  const subagents = Array.isArray(hub?.subagents) ? hub.subagents : [];
  const collabEvents = Array.isArray(hub?.collaborationTimeline) ? hub.collaborationTimeline : [];
  const delegatedTasks = Array.isArray(hub?.delegatedTasks) ? hub.delegatedTasks : [];
  const receipts = Array.isArray(hub?.interactionReceipts) ? hub.interactionReceipts : [];
  const mainAgent = hub?.mainAgent || null;

  const agentNodes = [];
  const usedWidgetNodeIds = new Set(['main']);
  if (mainAgent) {
    agentNodes.push({
      id: 'main',
      childCid: '',
      role: 'main',
      modelLabel: mainAgent.modelLabel || 'Main',
      status: mainAgent.status || 'completed',
      callCount: Number(mainAgent.callCount || 0),
      totalTokens: Number(mainAgent.totalTokens || 0),
      inputTokens: Number(mainAgent.inputTokens || 0),
      cacheWriteTokens: Number(mainAgent.cacheWriteTokens ?? mainAgent.cacheCreationTokens ?? mainAgent.cacheCreationInputTokens ?? 0),
      cacheReadTokens: Number(mainAgent.cacheReadTokens || 0),
      outputTokens: Number(mainAgent.outputTokens || 0),
      durationSec: mainAgent.durationSec ?? null
    });
  }
  const widgetSubNodes = [];
  subagents.forEach((s, idx) => {
    const childCid = String(s.childCid || '').trim();
    const role = String(s.role || s.type || `subagent-${idx + 1}`);
    const uniqueId = omCollabAllocateUniqueNodeId(
      childCid || role,
      s.id || s.agentId,
      `sub-${idx}`,
      usedWidgetNodeIds
    );
    const node = {
      id: uniqueId,
      childCid,
      role,
      modelLabel: s.modelLabel || s.type || 'Subagent',
      status: s.status || 'completed',
      callCount: Number(s.callCount || 0),
      totalTokens: Number(s.totalTokens || 0),
      inputTokens: Number(s.inputTokens || 0),
      cacheWriteTokens: Number(s.cacheWriteTokens ?? s.cacheCreationTokens ?? s.cacheCreationInputTokens ?? 0),
      cacheReadTokens: Number(s.cacheReadTokens || 0),
      outputTokens: Number(s.outputTokens || 0),
      durationSec: s.durationSec ?? null
    };
    agentNodes.push(node);
    widgetSubNodes.push(node);
  });

  const totalAgents = mainAgent ? (1 + subagents.length) : subagents.length;
  const activeAgents = omCollabCountActiveAgents(mainAgent, widgetSubNodes, delegatedTasks);

  if (countPill) {
    countPill.textContent = `${totalAgents}`;
  }

  summaryStrip.replaceChildren();
  const statSpecs = [
    [t('session.collab.agentsTotal'), String(totalAgents)],
    [t('session.collab.agentsActive'), String(activeAgents)],
    [t('session.collab.tasksTotal'), String(delegatedTasks.length)],
    [t('session.collab.receiptsTotal'), String(receipts.length)]
  ];
  for (const [kTxt, vTxt] of statSpecs) {
    const p = document.createElement('div');
    p.className = 'ctx-collab-stat-pill';
    const kSp = document.createElement('span');
    kSp.style.color = 'var(--ctx-ck-subtext)';
    kSp.textContent = kTxt;
    const vSp = document.createElement('strong');
    vSp.textContent = vTxt;
    p.appendChild(kSp);
    p.appendChild(vSp);
    summaryStrip.appendChild(p);
  }

  const hasCollabActivity = subagents.length > 0 || delegatedTasks.length > 0 || receipts.length > 0 || collabEvents.some(e => e.kind !== 'main_call');
  if (!hasCollabActivity) {
    if (emptyBox) {
      emptyBox.hidden = false;
      emptyBox.replaceChildren();
      const tDiv = document.createElement('div');
      tDiv.style.cssText = 'font-weight:450;color:var(--ctx-ck-text);margin-bottom:4px;';
      tDiv.textContent = t('session.collab.emptyTitle');
      const dDiv = document.createElement('div');
      dDiv.textContent = t('session.collab.emptyDesc');
      emptyBox.appendChild(tDiv);
      emptyBox.appendChild(dDiv);
    }
    workspaceBox.hidden = true;
    return;
  }

  if (emptyBox) emptyBox.hidden = true;
  workspaceBox.hidden = false;

  if (topoList) {
    topoList.replaceChildren();
    for (const ag of agentNodes) {
      const isSel = state.collabSelectedAgent === ag.id;
      const card = document.createElement('div');
      card.className = `ctx-collab-node-card${isSel ? ' is-selected' : ''}`;
      card.setAttribute('data-collab-agent', ag.id);
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-pressed', isSel ? 'true' : 'false');

      const top = document.createElement('div');
      top.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
      const left = document.createElement('span');
      left.style.cssText = 'display:inline-flex;align-items:center;gap:6px;min-width:0;';
      const dot = document.createElement('i');
      dot.className = 'key-seg-swatch';
      dot.style.background = COLLAB_STATUS_COLORS[ag.status] || 'var(--ag-viz-status-ok, #2F7A40)';
      const roleSp = document.createElement('strong');
      roleSp.style.cssText = 'font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      roleSp.textContent = ag.role;
      left.appendChild(dot);
      left.appendChild(roleSp);

      const statusPill = document.createElement('span');
      statusPill.className = 'ctx-ov-meta-pill';
      statusPill.textContent = ag.modelLabel || ag.status;
      top.appendChild(left);
      top.appendChild(statusPill);

      const meta = document.createElement('div');
      meta.style.cssText = 'display:flex;justify-content:space-between;font-size:10.5px;color:var(--ctx-ck-subtext);';
      const durTxt = ag.durationSec != null ? ` · ${ag.durationSec}s` : '';
      const callsUnit = typeof t === 'function' ? t('common.callsUnit') : 'calls';
      meta.textContent = `${short(ag.totalTokens)} Token · ${ag.callCount} ${callsUnit}${durTxt}`;

      card.appendChild(top);
      card.appendChild(buildCollabMiniBar(ag.inputTokens, ag.cacheReadTokens, ag.outputTokens, ag.cacheWriteTokens));
      card.appendChild(meta);

      card.addEventListener('click', () => {
        state.collabSelectedAgent = (isSel && omCollabSecondClickDismissEnabled()) ? null : ag.id;
        renderAgentCollabHubWidget(tl);
      });
      card.addEventListener('keydown', (ev) => {
        if (ev?.key === 'Enter' || ev?.key === ' ') {
          ev.preventDefault?.();
          state.collabSelectedAgent = (isSel && omCollabSecondClickDismissEnabled()) ? null : ag.id;
          renderAgentCollabHubWidget(tl);
        }
      });
      card.addEventListener('mouseenter', () => {
        if (!swimlaneBox) return;
        for (const elNode of Array.from(swimlaneBox.querySelectorAll?.('[data-swim-agent]') || [])) {
          const swimId = elNode.getAttribute('data-swim-agent-id') || '';
          const match = swimId
            ? (swimId === ag.id || (Boolean(ag.childCid) && swimId === ag.childCid))
            : (elNode.getAttribute('data-swim-agent') === ag.id || elNode.getAttribute('data-swim-agent') === ag.role);
          elNode.classList?.toggle?.('is-linked', match);
        }
      });
      card.addEventListener('mouseleave', () => {
        if (!swimlaneBox) return;
        for (const elNode of Array.from(swimlaneBox.querySelectorAll?.('.is-linked') || [])) {
          elNode.classList?.remove?.('is-linked');
        }
      });
      topoList.appendChild(card);
    }
  }

  const activeFilter = state.collabSelectedAgent || null;
  const activeSelectedNode = activeFilter
    ? agentNodes.find((n) => n.id === activeFilter) || null
    : null;

  if (swimlaneBox) {
    swimlaneBox.replaceChildren();
    const laneEvents = collabEvents.filter(ev => omCollabMatchesSelectedAgent(ev, activeFilter, activeSelectedNode, 'cross'));
    if (!laneEvents.length) {
      const m = document.createElement('div');
      m.className = 'timeline-turn-meta';
      m.textContent = '—';
      swimlaneBox.appendChild(m);
    } else {
      for (const ev of laneEvents.slice(0, 40)) {
        const row = document.createElement('div');
        row.className = 'ctx-radar-row';
        row.setAttribute('data-swim-agent', ev.role || ev.agentId || '');
        if (ev.childCid || ev.agentId) {
          row.setAttribute('data-swim-agent-id', String(ev.childCid || ev.agentId));
        }
        const top = document.createElement('div');
        top.className = 'ctx-radar-top';
        const lSp = document.createElement('span');
        lSp.textContent = `S${ev.stepIndex ?? '?'} · ${ev.role || 'agent'}`;
        const rSp = document.createElement('span');
        rSp.style.color = 'var(--ctx-ck-subtext)';
        rSp.textContent = ev.totalTokens > 0 ? `${short(ev.totalTokens)} tok` : (ev.durationSec ? `${ev.durationSec}s` : ev.status);
        top.appendChild(lSp);
        top.appendChild(rSp);
        const det = document.createElement('div');
        det.style.cssText = 'font-size:10px;color:var(--ctx-ck-subtext);margin-top:2px;';
        det.textContent = ev.detail || '—';
        row.appendChild(top);
        row.appendChild(det);
        row.addEventListener('click', () => {
          if (ev.stepIndex != null && typeof jumpToStepOrTurn === 'function') {
            jumpToStepOrTurn({ stepIndex: ev.stepIndex });
          }
        });
        swimlaneBox.appendChild(row);
      }
    }
  }

  if (tasksBox) {
    tasksBox.replaceChildren();
    const visibleTasks = delegatedTasks.filter(d => omCollabMatchesSelectedAgent(d, activeFilter, activeSelectedNode, 'task'));
    if (!visibleTasks.length) {
      const m = document.createElement('div');
      m.className = 'timeline-turn-meta';
      m.textContent = '—';
      tasksBox.appendChild(m);
    } else {
      for (const tk of visibleTasks.slice(0, 24)) {
        const row = document.createElement('div');
        row.className = 'ctx-radar-row';
        const top = document.createElement('div');
        top.className = 'ctx-radar-top';
        const left = document.createElement('span');
        left.style.fontWeight = '450';
        left.textContent = `${tk.role || tk.type || 'task'} · ${tk.type || ''}`;
        const pill = document.createElement('span');
        pill.className = 'ctx-ov-meta-pill';
        pill.style.borderColor = COLLAB_STATUS_COLORS[tk.status] || 'var(--ctx-ck-border)';
        pill.textContent = resolveCollabTaskStatusLabel(tk.status);
        top.appendChild(left);
        top.appendChild(pill);
        const sum = document.createElement('div');
        sum.style.cssText = 'font-size:10.5px;color:var(--ctx-ck-subtext);margin-top:2px;';
        sum.textContent = tk.summary || '—';
        row.appendChild(top);
        row.appendChild(sum);
        tasksBox.appendChild(row);
      }
    }
  }

  if (receiptStream && receiptDetail) {
    receiptStream.replaceChildren();
    receiptDetail.replaceChildren();
    const visibleReceipts = receipts.filter(r =>
      omCollabMatchesSelectedAgent(r, activeFilter, activeSelectedNode, 'receipt')
    );
    if (!visibleReceipts.length) {
      const emptyR = document.createElement('div');
      emptyR.className = 'timeline-turn-meta';
      emptyR.textContent = t('session.collab.receiptDetailEmpty');
      receiptDetail.appendChild(emptyR);
      return;
    }

    const selectedReceipt = state.collabSelectedReceiptId != null
      ? (visibleReceipts.find(r => r.id === state.collabSelectedReceiptId) || null)
      : null;
    for (const rc of visibleReceipts.slice(0, 40)) {
      const isSel = Boolean(selectedReceipt && selectedReceipt.id === rc.id);
      const item = document.createElement('div');
      item.className = `ctx-trace-row${isSel ? ' is-active' : ''}`;
      item.setAttribute('data-receipt-id', rc.id);
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');
      item.setAttribute('aria-selected', isSel ? 'true' : 'false');
      item.setAttribute('aria-pressed', isSel ? 'true' : 'false');
      const top = document.createElement('div');
      top.className = 'ctx-trace-row-hdr';
      const route = document.createElement('span');
      route.style.fontWeight = '450';
      route.textContent = `${rc.fromAgent || 'main'} -> ${rc.toAgent || 'subagent'}`;
      const meta = document.createElement('span');
      meta.style.cssText = 'font-size:10px;color:var(--ctx-ck-subtext);';
      meta.textContent = `S${rc.stepIndex ?? '?'} · ${rc.kind || 'msg'}`;
      top.appendChild(route);
      top.appendChild(meta);
      const sum = document.createElement('div');
      sum.style.cssText = 'font-size:10.5px;color:var(--ctx-ck-subtext);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      sum.textContent = rc.summary || '—';
      item.appendChild(top);
      item.appendChild(sum);
      const toggleReceipt = () => {
        state.collabSelectedReceiptId = (state.collabSelectedReceiptId === rc.id && omCollabSecondClickDismissEnabled()) ? null : rc.id;
        renderAgentCollabHubWidget(tl);
      };
      item.addEventListener('click', toggleReceipt);
      item.addEventListener('keydown', (ev) => {
        if (ev?.key === 'Enter' || ev?.key === ' ') {
          ev.preventDefault?.();
          toggleReceipt();
        }
      });
      receiptStream.appendChild(item);
    }

    if (selectedReceipt) {
      const dTop = document.createElement('div');
      dTop.style.cssText = 'font-weight:500;margin-bottom:6px;color:var(--ctx-ck-text);';
      dTop.textContent = `${selectedReceipt.fromAgent || 'main'} -> ${selectedReceipt.toAgent || 'subagent'} · S${selectedReceipt.stepIndex ?? '?'}`;
      const dBody = document.createElement('pre');
      dBody.className = 'ctx-comp-preview-code';
      dBody.textContent = selectedReceipt.detail || selectedReceipt.summary || '—';
      receiptDetail.appendChild(dTop);
      receiptDetail.appendChild(dBody);
    } else {
      const emptyR = document.createElement('div');
      emptyR.className = 'timeline-turn-meta';
      emptyR.textContent = t('session.collab.receiptDetailEmpty');
      receiptDetail.appendChild(emptyR);
    }
  }
}

function initAgentCollabHubControls() {
}
