// =========================================================================
// 模块 3C: 会话执行轨迹 · 独立全视角视图 (renderExecutionTraceInto) + 兼容旧版面板组件
// =========================================================================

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

const OM_TRACE_STYLE_ID = 'ag-om-execution-trace-view-style';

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

/**
 * 泳道上节点的归一化横向区间 [r0, r1]（0..1），与 renderSwimlane 的定位口径一致：
 * duration 按起始偏移/耗时占总跨度；turn 按轮次槽位；call/subcall 按序号槽位。
 */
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

/** 区间选取：节点与 [r0, r1] 有重叠即在区间内 */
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

function omTraceSanitizeText(text, maxLen = 1800) {
  const raw = String(text || '');
  if (!raw) return '';
  if (typeof sanitizeCompositionPreview === 'function') {
    return sanitizeCompositionPreview(raw, maxLen);
  }
  return raw
    .replace(/\bya29\.[A-Za-z0-9._-]{10,}\b/g, '[REDACTED]')
    .replace(/\b1\/\/[A-Za-z0-9._-]{10,}\b/g, '[REDACTED]')
    .replace(/\bGOCSPX-[A-Za-z0-9._-]{8,}\b/g, '[REDACTED]')
    .replace(/(?:sk|pk|ghp|AIza)[A-Za-z0-9_\-]{12,}/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]{12,}/gi, 'Bearer [REDACTED]')
    .slice(0, maxLen);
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
      --om-accent: var(--ag-host-accent, var(--primary, #3274f6));
      --om-bg: var(--ag-custom-panel-bg, var(--ag-host-chat-bg, var(--ag-host-theme-bg, var(--ag-host-bg, var(--background, #141416)))));
      --om-card: var(--ag-panel-card, var(--ag-host-card, var(--card, rgba(255, 255, 255, 0.035))));
      --om-border: var(--ag-host-border, var(--border, rgba(148, 163, 184, 0.18)));
      --om-text: var(--ag-host-fg, var(--foreground, #ececef));
      --om-muted: var(--ag-host-fg-muted, var(--muted-foreground, #94a3b8));
      --om-lane-input: var(--ag-viz-user-mid, #59A167);
      --om-lane-model: var(--ag-viz-output-mid, #9B82E0);
      --om-lane-tool: var(--ag-viz-tool-mid, #BF8128);
      --om-lane-err: var(--ag-viz-status-error, #C53030);
      display: flex;
      flex-direction: column;
      height: 100%;
      width: 100%;
      min-height: 0;
      box-sizing: border-box;
      container-type: inline-size;
      container-name: om-trace;
      background: var(--om-bg);
      color: var(--om-text);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      font-size: 12px;
      line-height: 1.45;
    }
    .om-trace-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 14px;
      border-bottom: 1px solid var(--om-border);
      background: var(--om-card);
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .om-trace-modes {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    .om-trace-modes[hidden],
    .om-trace-right-tools[hidden],
    .om-trace-swimlane-wrap[hidden],
    .om-trace-scroll[hidden],
    .om-trace-range-chip[hidden],
    .om-trace-pill[hidden] {
      display: none !important;
    }
    .om-trace-pill {
      appearance: none;
      border: 1px solid transparent;
      background: transparent;
      color: var(--om-muted);
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 11.5px;
      font-weight: 400;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: background-color 180ms ease-out, color 180ms ease-out, border-color 180ms ease-out;
    }
    .om-trace-pill:hover {
      color: var(--om-text);
      background: rgba(148, 163, 184, 0.12);
    }
    .om-trace-pill:active:not(:disabled) {
      transform: scale(0.97);
    }
    .om-trace-pill.is-active {
      color: var(--om-text);
      background: color-mix(in srgb, var(--om-accent) 18%, transparent);
      border-color: color-mix(in srgb, var(--om-accent) 46%, transparent);
    }
    .om-trace-right-tools {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-left: auto;
    }
    .om-trace-range-chip {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--ag-viz-fresh-strong, #3B6FD8) 45%, transparent);
      background: var(--ag-viz-fresh-tint, rgba(91, 141, 239, 0.12));
      color: var(--om-fg, inherit);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .om-trace-swimlane-wrap { touch-action: none; user-select: none; }
    .om-trace-swimlane-wrap.is-dragging,
    .om-trace-swimlane-wrap.is-dragging * { cursor: grabbing !important; }
    .om-trace-swimlane-svg {
      cursor: grab;
      transition: opacity 180ms ease-out;
    }
    .om-trace-swimlane-svg:hover { opacity: 0.94; }
    .om-trace-swimlane-svg:active { cursor: grabbing; opacity: 0.88; }
    .om-trace-swimlane-svg:focus-visible { outline: 2px solid var(--om-accent); outline-offset: 1px; }
    .om-trace-swimlane-svg text { pointer-events: none; cursor: default; }
    .om-trace-swimlane-wrap rect[data-om-node-id]:hover {
      stroke: var(--ag-viz-output-strong, #7A5AC8);
      stroke-width: 1.5;
      opacity: 1;
    }
    .om-trace-swimlane-wrap:focus-visible { outline: 2px solid var(--om-accent); outline-offset: 1px; }
    @media (prefers-reduced-motion: reduce) {
      .om-trace-root * { transition: none !important; animation: none !important; }
    }
    .om-trace-pill:focus-visible,
    .om-trace-row-hdr:focus-visible,
    .om-trace-jump-btn:focus-visible {
      outline: 1.5px solid var(--om-accent);
      outline-offset: 1px;
    }
    .om-trace-count {
      font-size: 11px;
      color: var(--om-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .om-trace-search {
      height: 26px;
      width: 190px;
      max-width: 44vw;
      padding: 0 9px;
      border-radius: 7px;
      border: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.08);
      color: var(--om-text);
      font-size: 11.5px;
      outline: none;
      box-sizing: border-box;
    }
    .om-trace-search:focus,
    .om-trace-search:focus-visible {
      outline: none;
      box-shadow: none;
      border-color: var(--om-border);
    }
    .om-trace-swimlane-wrap {
      position: relative;
      padding: 8px 14px 6px;
      border-bottom: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.025);
      flex-shrink: 0;
    }
    .om-trace-swimlane-svg {
      display: block;
      width: 100%;
      height: 58px;
      overflow: visible;
    }
    .om-trace-hover-tip {
      position: absolute;
      right: 14px;
      top: 6px;
      padding: 2px 8px;
      border-radius: 6px;
      background: color-mix(in srgb, var(--om-bg) 92%, var(--om-text) 8%);
      border: 1px solid var(--om-border);
      color: var(--om-text);
      font-size: 10.5px;
      font-variant-numeric: tabular-nums;
      pointer-events: none;
      white-space: nowrap;
      max-width: 72%;
      overflow: hidden;
      text-overflow: ellipsis;
      z-index: 4;
    }
    .om-trace-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 6px 10px 18px;
      box-sizing: border-box;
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
    .om-trace-row.is-expanded {
      background: rgba(148, 163, 184, 0.09);
      margin-bottom: 6px;
    }
    .om-trace-row[data-lane="input"] { border-left-color: var(--om-lane-input); }
    .om-trace-row[data-lane="model"] { border-left-color: var(--om-lane-model); }
    .om-trace-row[data-lane="tool"] { border-left-color: var(--om-lane-tool); }
    .om-trace-row[data-status="error"] { border-left-color: var(--om-lane-err); }
    .om-trace-row-hdr {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 28px;
      padding: 4px 8px;
      cursor: pointer;
      user-select: none;
      transition: transform 65ms ease, filter 65ms ease;
    }
    .om-trace-row-hdr:active {
      transform: scale(0.992);
      filter: brightness(0.92);
    }
    .om-trace-ts {
      flex: 0 0 auto;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 10.5px;
      color: var(--om-muted);
      font-variant-numeric: tabular-nums;
      min-width: 54px;
    }
    .om-trace-role {
      flex: 0 0 auto;
      font-size: 10.5px;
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
      max-width: 180px;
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
      gap: 6px;
      font-size: 10.5px;
      color: var(--om-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .om-trace-err-badge {
      color: var(--ag-viz-status-error, #C53030);
      font-weight: 500;
    }
    .om-trace-detail {
      padding: 8px 12px 10px 14px;
      border-top: 1px dashed var(--om-border);
      display: flex;
      flex-direction: column;
      gap: 8px;
      animation: omTraceDetailIn 160ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    @keyframes omTraceDetailIn {
      from { opacity: 0; transform: translate3d(0, -4px, 0); }
      to { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    .om-trace-detail-sec-title {
      font-size: 10.5px;
      font-weight: 450;
      color: var(--om-muted);
      margin-bottom: 3px;
    }
    .om-trace-pre {
      margin: 0;
      padding: 8px 10px;
      border-radius: 6px;
      background: rgba(0, 0, 0, 0.24);
      border: 1px solid var(--om-border);
      color: var(--om-text);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 11px;
      line-height: 1.5;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
      max-height: 240px;
      overflow-y: auto;
    }
    .om-trace-jump-btn {
      align-self: flex-start;
      appearance: none;
      border: 1px solid color-mix(in srgb, var(--om-accent) 42%, transparent);
      background: color-mix(in srgb, var(--om-accent) 14%, transparent);
      color: var(--om-text);
      border-radius: 6px;
      padding: 3px 9px;
      font-size: 11px;
      cursor: pointer;
      transition: transform 65ms ease, filter 65ms ease;
    }
    .om-trace-jump-btn:active:not(:disabled) {
      transform: scale(0.97);
      filter: brightness(0.92);
    }
    .om-trace-empty {
      padding: 36px 20px;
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
      padding: 4px 12px;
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
    .om-trace-view-btn:focus-visible {
      outline: 2px solid var(--om-accent);
      outline-offset: 2px;
    }
    .om-trace-view-btn.is-active {
      color: var(--om-text);
    }
    .om-trace-root[data-theme="light"]:not([data-panel-tone="dark"]),
    .om-trace-root[data-panel-tone="light"] {
      --om-bg: var(--ag-custom-panel-bg, var(--ag-host-chat-bg, var(--ag-host-theme-bg, var(--ag-host-bg, var(--background, #f8f9fb)))));
      --om-card: var(--ag-panel-card, var(--ag-host-card, #ffffff));
      --om-border: var(--ag-host-border, rgba(24, 24, 27, 0.12));
      --om-text: var(--ag-host-fg, #18181b);
      --om-muted: var(--ag-host-fg-muted, #52525b);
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
      box-sizing: border-box;
      font-variant-numeric: tabular-nums;
    }
    .om-kx-stage[hidden] {
      display: none !important;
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
      animation: omKxPulse 1.5s cubic-bezier(0.4, 0, 0.2, 1) infinite;
    }
    @keyframes omKxPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.38; transform: scale(0.82); }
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
      box-sizing: border-box;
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
    .om-trace-root[data-theme="light"] .om-kx-pipeline[data-native-scrollbar="true"]::-webkit-scrollbar-thumb:hover {
      background: rgba(15, 23, 42, 0.48) !important;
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
      .om-kx-node:hover {
        background: rgba(148, 163, 184, 0.08);
      }
    }
    .om-kx-node:active:not(:disabled) {
      transform: scale(0.97);
    }
    .om-kx-node:focus-visible {
      outline: 2px solid var(--om-accent);
      outline-offset: 1px;
    }
    .om-kx-node.is-active {
      border-color: color-mix(in srgb, var(--om-accent) 55%, var(--om-border));
      background: color-mix(in srgb, var(--om-accent) 10%, var(--om-card));
    }
    .om-kx-node.is-selected {
      border-color: var(--om-accent);
      background: color-mix(in srgb, var(--om-accent) 14%, var(--om-card));
    }
    .om-kx-node-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .om-kx-node-code {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 500;
      color: var(--om-text);
    }
    .om-kx-node-sw {
      width: 7px;
      height: 7px;
      border-radius: 2px;
      flex-shrink: 0;
    }
    .om-kx-node-dur {
      font-size: 11px;
      font-weight: 450;
      color: var(--om-muted);
    }
    .om-kx-node-name {
      font-size: 11.5px;
      font-weight: 450;
      color: var(--om-text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .om-kx-node-hl {
      font-size: 10.5px;
      font-weight: 400;
      color: var(--om-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .om-kx-arrow {
      flex: 0 0 auto;
      align-self: center;
      color: var(--om-muted);
      opacity: 0.52;
      font-size: 11px;
      user-select: none;
    }
    .om-kx-card {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--om-border);
      background: var(--om-card);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .om-kx-card-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .om-kx-card-title {
      font-size: 12px;
      font-weight: 500;
      color: var(--om-text);
    }
    .om-kx-card-sub {
      font-size: 11px;
      font-weight: 400;
      color: var(--om-muted);
    }
    .om-kx-ratio-bar {
      display: flex;
      align-items: stretch;
      width: 100%;
      height: 10px;
      border-radius: 999px;
      overflow: hidden;
      background: rgba(148, 163, 184, 0.14);
      gap: 1.5px;
    }
    .om-kx-ratio-seg {
      height: 100%;
      min-width: 3px;
      border-radius: 2px;
    }
    .om-kx-ratio-badges {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .om-kx-ratio-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 8px;
      border-radius: 6px;
      border: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.05);
      font-size: 11px;
      color: var(--om-text);
    }
    .om-kx-ratio-badge-muted {
      color: var(--om-muted);
    }
    .om-kx-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
    .om-kx-inj-cats {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    .om-kx-inj-cat {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 5px 8px;
      border-radius: 7px;
      background: rgba(148, 163, 184, 0.06);
      font-size: 11px;
    }
    .om-kx-inj-cat-lbl {
      color: var(--om-muted);
    }
    .om-kx-inj-cat-val {
      color: var(--om-text);
      font-weight: 450;
    }
    .om-kx-inj-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .om-kx-inj-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 6px;
      border-radius: 6px;
      background: rgba(148, 163, 184, 0.04);
      font-size: 11px;
    }
    .om-kx-inj-tag {
      flex-shrink: 0;
      font-size: 10px;
      padding: 1px 6px;
      border-radius: 4px;
      background: rgba(126, 141, 163, 0.16);
      color: var(--om-text);
    }
    .om-kx-inj-name {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--om-text);
    }
    .om-kx-inj-tok {
      flex-shrink: 0;
      color: var(--om-muted);
      font-size: 10.5px;
    }
    .om-kx-safety-split {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .om-kx-safety-box {
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--om-border);
      background: rgba(148, 163, 184, 0.045);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .om-kx-safety-box.is-local {
      border-color: rgba(22, 163, 127, 0.34);
      background: rgba(22, 163, 127, 0.07);
    }
    .om-kx-safety-box.is-cloud {
      border-color: rgba(201, 106, 43, 0.38);
      background: rgba(201, 106, 43, 0.08);
    }
    .om-kx-safety-title {
      font-size: 11.5px;
      font-weight: 500;
      color: var(--om-text);
    }
    .om-kx-safety-metric {
      font-size: 15px;
      font-weight: 500;
      color: var(--om-text);
    }
    .om-kx-safety-desc {
      font-size: 10.5px;
      color: var(--om-muted);
    }
    .om-kx-subsignals {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 4px;
      border-top: 1px dashed var(--om-border);
    }
    .om-kx-subsig-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11px;
    }
    .om-kx-stream-bar {
      display: flex;
      width: 100%;
      height: 6px;
      border-radius: 999px;
      overflow: hidden;
      background: rgba(148, 163, 184, 0.14);
      gap: 1px;
    }
    .om-kx-table-wrap {
      width: 100%;
      overflow-x: auto;
    }
    .om-kx-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
    }
    .om-kx-table th {
      text-align: left;
      font-weight: 450;
      color: var(--om-muted);
      padding: 5px 8px;
      border-bottom: 1px solid var(--om-border);
      white-space: nowrap;
    }
    .om-kx-table td {
      padding: 6px 8px;
      border-bottom: 1px solid color-mix(in srgb, var(--om-border) 55%, transparent);
      color: var(--om-text);
      vertical-align: middle;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 360px;
    }
    .om-kx-table tr:last-child td {
      border-bottom: none;
    }
    .om-kx-gate-pill {
      display: inline-flex;
      align-items: center;
      padding: 1.5px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 450;
      white-space: nowrap;
      background: rgba(22, 163, 127, 0.14);
      color: #16A37F;
    }
    .om-kx-gate-pill.is-cloud {
      background: rgba(201, 106, 43, 0.16);
      color: #D97736;
    }
    .om-trace-root[data-theme="light"] .om-kx-gate-pill.is-cloud {
      color: #B45309;
    }
    .om-kx-step-tool-name {
      font-weight: 500;
      margin-right: 6px;
    }
    .om-kx-step-target-code {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 10.5px;
      color: var(--om-muted);
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .om-kx-state-pill {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 450;
      background: rgba(22, 163, 127, 0.14);
      color: #16A37F;
    }
    .om-kx-state-pill.is-running {
      background: color-mix(in srgb, var(--om-accent) 18%, transparent);
      color: var(--om-accent);
    }
    .om-kx-state-pill.is-error {
      background: rgba(197, 48, 48, 0.15);
      color: var(--om-lane-err);
    }
    .om-kx-loop-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding-top: 6px;
      border-top: 1px dashed var(--om-border);
      font-size: 11px;
      color: var(--om-muted);
    }
    .om-kx-subagent-chips {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .om-kx-subagent-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--om-border);
      background: rgba(107, 142, 58, 0.10);
      color: var(--om-text);
      font-size: 10.5px;
    }
    @container om-trace (max-width: 720px) {
      .om-kx-grid { grid-template-columns: minmax(0, 1fr); }
      .om-kx-pipeline { flex-wrap: wrap; }
      .om-kx-arrow { display: none; }
      .om-kx-node { flex: 1 1 calc(50% - 6px); min-width: 132px; }
    }
    @container om-trace (max-width: 560px) {
      .om-trace-toolbar { padding: 7px 10px; gap: 6px; }
      .om-trace-right-tools { flex-wrap: wrap; width: 100%; margin-left: 0; gap: 6px; }
      .om-trace-search { flex: 1 1 130px; width: auto; max-width: none; min-width: 0; }
      .om-trace-swimlane-wrap { padding: 6px 10px 4px; }
      .om-trace-label { max-width: 112px; }
      .om-kx-safety-split { grid-template-columns: minmax(0, 1fr); }
      .om-kx-inj-cats { grid-template-columns: minmax(0, 1fr); }
    }
    @container om-trace (max-width: 380px) {
      .om-trace-ts { display: none; }
      .om-trace-row-hdr { gap: 5px; padding: 4px 6px; }
      .om-trace-label { max-width: 84px; }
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
        const dur = Number(c.durationSec || 0);
        const endMs = Number(c.timestamp || 0) || null;
        const startMs = endMs && dur > 0 ? endMs - Math.round(dur * 1000) : endMs;
        derived.push({
          id: c.callId || `turn-c-${c.stepIndex ?? derived.length}`,
          stepIndex: c.stepIndex ?? null,
          turnIndex: turn.turnIndex ?? 1,
          category: c.agentRole === 'subagent' ? 'subagent' : 'assistant',
          label: c.modelLabel || c.model || 'model',
          summary: `${omTraceFormatTok(c.totalTokens || 0)} tok · ${omTraceFormatDur(dur)}`,
          detail: '',
          argsSummary: '',
          outputSummary: '',
          status: c.status === 'error' ? 'error' : 'ok',
          startMs,
          endMs,
          durationSec: dur,
          tokens: Number(c.totalTokens || 0),
          modelLabel: c.modelLabel || '',
          agentRole: c.agentRole || 'main'
        });
      }
    }
    nodes = derived;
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
    totalSpanSec: Math.max(totalSpanSec, runningOffset || 1)
  };
}

/**
 * 统一契约：将完整「轨迹」视图渲染到任意独立滚动容器。
 * 布局说明见下。
 */
function renderExecutionTraceInto(containerEl, data, opts = {}) {
  if (!containerEl) return null;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const win = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
  if (!doc) return null;

  if (containerEl.__omTraceCtrl && typeof containerEl.__omTraceCtrl.update === 'function') {
    containerEl.__omTraceCtrl.update(data, opts);
    return containerEl.__omTraceCtrl;
  }

  omTraceEnsureStyles(containerEl);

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
    cachedSwimRect: null,
    resizeObserver: null,
    searchComposing: false,
    lastDataSig: '',
    renderCount: 0,
    xrayRenderCount: 0,
    pendingRenderOnVisible: false,
    data: data || null,
    opts: { ...opts },
    filteredNodes: [],
    totalSpanSec: 1,
    range: null,        // { r0, r1 } 归一化泳道区间，null 表示未选取
    brush: null,        // 拖选中的临时状态
    suppressClickUntil: 0
  };

  const root = doc.createElement('div');
  root.className = 'om-trace-root';
  root.setAttribute('data-om-session-view-body', 'trace');
  if (opts.theme === 'light') root.setAttribute('data-theme', 'light');
  if (doc.visibilityState === 'hidden') root.setAttribute('data-om-motion-paused', 'true');

  // 顶部控制条：视图分段切换（时间泳道 | 内核透视）+ 泳道模式筛选 + 搜索框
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
    renderAll();
  });
  rightTools.appendChild(rangeChip);
  rightTools.appendChild(rangeClearBtn);
  rightTools.appendChild(countEl);
  rightTools.appendChild(searchInput);

  toolbar.appendChild(modesWrap);
  toolbar.appendChild(rightTools);

  // 贯通全宽三轨彩色泳道（输入 / 模型 / 工具）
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
  swimWrap.appendChild(swimSvg);
  swimWrap.appendChild(hoverTip);
  swimWrap.setAttribute('tabindex', '0');
  swimWrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && st.range) {
      e.preventDefault();
      st.range = null;
      renderAll();
    }
  });
  // 拖选时间区间：位移 >= 4px 才算拖选（否则仍是点击选中节点）；拖选结束后吞掉紧随其后的 click
  // 缓存泳道 rect 并在 ResizeObserver/rAF 中更新，避免 pointermove 期间触发强制同步回流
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
  const cancelBrush = () => {
    if (!st.brush) return;
    const pid = st.brush.pointerId;
    st.brush = null;
    swimWrap.classList.remove('is-dragging');
    try { swimSvg.releasePointerCapture?.(pid); } catch { }
  };
  swimSvg.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    st.brush = { startX: e.clientX, r0: clientXToRatio(e.clientX, true), dragging: false, pointerId: e.pointerId };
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
  win?.addEventListener?.('blur', cancelBrush);

  const scheduleResizeSync = () => {
    if (st.disposed || st.resizeRafId != null || doc.visibilityState === 'hidden') return;
    const run = () => {
      st.resizeRafId = null;
      if (st.disposed) return;
      st.cachedSwimRect = null;
      syncViewSlider();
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
    } else {
      root.removeAttribute('data-om-motion-paused');
      if (st.pendingRenderOnVisible && st.active) {
        st.pendingRenderOnVisible = false;
        renderAll();
      }
    }
  };
  try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }

  // 独立滚动流水列表区（支持长会话虚拟滚动）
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
  scrollBox.appendChild(topSpacer);
  scrollBox.appendChild(itemsHost);
  scrollBox.appendChild(botSpacer);

  // 内核透视全链路舞台（L1 -> L7 流程节点链、7 层耗时比例横条、暗装注入清单、安全审查对比、原子流水表）
  const xrayStage = doc.createElement('div');
  xrayStage.className = 'om-kx-stage';
  xrayStage.setAttribute('data-om-trace-xray-view', 'true');
  xrayStage.hidden = st.view !== 'xray';

  root.appendChild(toolbar);
  root.appendChild(swimWrap);
  root.appendChild(scrollBox);
  root.appendChild(xrayStage);

  containerEl.replaceChildren(root);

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

  function getCopy() {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(st.lang, OM_TRACE_I18N, 'execTrace');
    }
    return OM_TRACE_I18N[st.lang] || OM_TRACE_I18N['zh-CN'];
  }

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

    const frag = [];
    let maxTurn = 1;
    let minMs = Infinity;
    let maxEndMs = -Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const nd = nodes[i];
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

    nodes.forEach((n, idx) => {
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

      const rect = doc.createElementNS(SVG_NS, 'rect');
      const isErr = n.status === 'error';
      const isSel = st.selectedId === n.id;
      const outOfRange = Boolean(inRangeIds && !inRangeIds.has(n.id));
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
      const tipText = `${n.label || lanes[laneIdx].label} · ${copy.timeRangePrefix} ${startStr} - ${endStr} · ${copy.durationPrefix} ${durStr}${tokTxt}${statusTxt}`;
      const titleEl = doc.createElementNS(SVG_NS, 'title');
      titleEl.textContent = tipText;
      rect.appendChild(titleEl);

      rect.addEventListener('mouseenter', () => {
        if (hoverTip.textContent !== tipText) hoverTip.textContent = tipText;
        if (hoverTip.hidden) hoverTip.hidden = false;
      });
      rect.addEventListener('mouseleave', () => {
        if (!hoverTip.hidden) hoverTip.hidden = true;
      });
      rect.addEventListener('click', () => {
        if (Date.now() < st.suppressClickUntil) return;
        st.selectedId = n.id;
        st.expandedIds.add(n.id);
        renderAll();
        if (st.filteredNodes.length > VIRTUAL_THRESHOLD) {
          scrollBox.scrollTop = Math.max(0, idx * ROW_EST_PX - 60);
          renderVisibleRows();
        }
        const rowNode = itemsHost.querySelector?.(`[data-om-trace-row="${CSS?.escape ? CSS.escape(n.id) : n.id}"]`);
        rowNode?.scrollIntoView?.({ block: 'nearest' });
      });

      frag.push(rect);
    });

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

  function buildRowElement(node, copy) {
    const isExp = st.expandedIds.has(node.id);
    const roleInfo = omTraceMapRole(node, copy);
    const row = doc.createElement('div');
    row.className = `om-trace-row${isExp ? ' is-expanded' : ''}`;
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

    hdr.appendChild(tsEl);
    hdr.appendChild(roleEl);
    hdr.appendChild(lblEl);
    hdr.appendChild(sumEl);
    hdr.appendChild(metaEl);

    const buildDetailElement = () => {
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
        sec.appendChild(stitle);
        sec.appendChild(pre);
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
        sec.appendChild(stitle);
        sec.appendChild(pre);
        detail.appendChild(sec);
      }
      if (!argsClean && !outClean) {
        const sec = doc.createElement('div');
        const stitle = doc.createElement('div');
        stitle.className = 'om-trace-detail-sec-title';
        stitle.textContent = copy.detailLabel;
        const pre = doc.createElement('pre');
        pre.className = 'om-trace-pre';
        pre.textContent = bodyClean || '—';
        sec.appendChild(stitle);
        sec.appendChild(pre);
        detail.appendChild(sec);
      }

      if (node.stepIndex != null && typeof st.opts.onJumpStep === 'function') {
        const jumpBtn = doc.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'om-trace-jump-btn';
        jumpBtn.textContent = `${copy.jumpInspector} · S${node.stepIndex}`;
        jumpBtn.addEventListener('click', (ev) => {
          ev.stopPropagation?.();
          st.opts.onJumpStep({ stepIndex: node.stepIndex, turnIndex: node.turnIndex });
        });
        detail.appendChild(jumpBtn);
      }
      return detail;
    };

    let detailNode = null;
    const toggleExpand = (preserveFocus = false) => {
      const nextExpanded = !st.expandedIds.has(node.id);
      if (nextExpanded) {
        st.expandedIds.add(node.id);
        st.selectedId = node.id;
      } else {
        st.expandedIds.delete(node.id);
      }
      row.classList.toggle('is-expanded', nextExpanded);
      row.setAttribute('data-expanded', nextExpanded ? 'true' : 'false');
      row.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
      hdr.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
      if (nextExpanded) {
        if (!detailNode) {
          detailNode = buildDetailElement();
          row.appendChild(detailNode);
        }
      } else if (detailNode) {
        try { detailNode.remove?.(); } catch { }
        if (Array.isArray(row.children)) {
          const dIdx = row.children.indexOf(detailNode);
          if (dIdx >= 0) row.children.splice(dIdx, 1);
        }
        detailNode = null;
      }
      if (preserveFocus) {
        try { hdr.focus?.({ preventScroll: true }); } catch { }
      }
    };
    const handleToggleClick = (ev) => {
      if (ev && ev.__omTraceRowHandled) return;
      if (ev?.target?.closest?.('[data-om-trace-detail]')) return;
      if (ev) ev.__omTraceRowHandled = true;
      toggleExpand(false);
    };
    row.addEventListener('click', handleToggleClick);
    hdr.addEventListener('click', handleToggleClick);
    hdr.addEventListener('keydown', (ev) => {
      const k = String(ev?.key || '');
      if (k === 'Enter' || k === ' ') {
        ev.preventDefault?.();
        toggleExpand(true);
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
    });
    row.appendChild(hdr);

    if (isExp) {
      detailNode = buildDetailElement();
      row.appendChild(detailNode);
    }

    return row;
  }

  function renderVisibleRows() {
    if (st.disposed) return;
    const copy = getCopy();
    const list = st.filteredNodes;
    if (!list.length) {
      topSpacer.style.height = '0px';
      botSpacer.style.height = '0px';
      const empty = doc.createElement('div');
      empty.className = 'om-trace-empty';
      const title = doc.createElement('div');
      title.className = 'om-trace-empty-title';
      title.textContent = (st.query || st.range || st.mode === 'subcall') ? copy.emptyFilter : copy.emptyTitle;
      const desc = doc.createElement('div');
      desc.textContent = copy.emptyDesc;
      empty.appendChild(title);
      empty.appendChild(desc);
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

    const frag = doc.createDocumentFragment();
    for (let i = startIdx; i < endIdx; i++) {
      frag.appendChild(buildRowElement(list[i], copy));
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

    // 1. 顶部实时/就绪摘要条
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

    // 2. L1 -> L7 流程节点链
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
      if (idx > 0) {
        pipe.appendChild(mk('span', 'om-kx-arrow', '→'));
      }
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

    // 3. 7 层耗时比例横条与数值徽标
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

    // 4. 双栏深度解剖：L1 暗装注入清单 + L5 安全审查暗卡对比 & L2/L3/L4 指标
    const grid = mk('div', 'om-kx-grid');

    // 左卡：L1 暗装注入清单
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

    // 右卡：L5 本地白名单 vs 云端安全审查对比 + L2/L3/L4 核心指标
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

    // L2 / L3 / L4 关键子信号条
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

    // 5. L6-L7 原子工具步骤与回环流水表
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
        tr.appendChild(mk('td', '', s.resultTokens > 0 ? `+${fmtTok(s.resultTokens)}` : '—'));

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

    // L7 子代理与回环底栏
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

  function renderAll() {
    if (st.disposed) return;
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
    if (win && typeof win.requestAnimationFrame === 'function') {
      win.requestAnimationFrame(() => {
        if (!st.disposed) syncViewSlider();
      });
    }

    const isXray = st.view === 'xray';
    modesWrap.hidden = isXray;
    rightTools.hidden = isXray;
    swimWrap.hidden = isXray;
    scrollBox.hidden = isXray;
    xrayStage.hidden = !isXray;

    if (isXray) {
      const normForSig = omTraceExtractNormalized(st.data);
      st.lastDataSig = buildTraceDataSignature(normForSig, st.lang);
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

    const norm = omTraceExtractNormalized(st.data);
    st.totalSpanSec = norm.totalSpanSec;
    st.lastDataSig = buildTraceDataSignature(norm, st.lang);

    const q = st.query.trim().toLowerCase();
    st.filteredNodes = norm.nodes.filter((n) => {
      if (st.mode === 'subcall' && !n.isSubcall) return false;
      if (!q) return true;
      const hay = `${n.label || ''} ${n.summary || ''} ${n.argsSummary || ''} ${n.outputSummary || ''} ${n.modelLabel || ''} S${n.stepIndex ?? ''}`.toLowerCase();
      return hay.includes(q);
    });

    // 区间选取：泳道始终按（模式+搜索）后的全集绘制，区间外变淡；列表只显示区间内的节点
    const baseNodes = st.filteredNodes;
    let inRangeIds = null;
    if (st.range) {
      let maxTurn = 1;
      for (let i = 0; i < baseNodes.length; i++) {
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
    renderSwimlane(baseNodes, st.totalSpanSec, copy, inRangeIds);
    renderVisibleRows();
  }

  function setActive(active) {
    st.active = Boolean(active);
    if (!st.active && st.rafId != null) {
      win?.cancelAnimationFrame?.(st.rafId);
      st.rafId = null;
    } else if (st.active && !st.disposed) {
      renderAll();
    }
  }

  function setLang(nextLang) {
    st.lang = omTraceResolveLang(nextLang);
    if (!st.disposed) renderAll();
  }

  function setView(nextView) {
    st.view = nextView === 'xray' ? 'xray' : 'timeline';
    if (!st.disposed) renderAll();
  }

  function buildTraceDataSignature(norm, lang) {
    const nodes = Array.isArray(norm?.nodes) ? norm.nodes : [];
    const first = nodes.length ? nodes[0] : null;
    const mid = nodes.length > 2 ? nodes[nodes.length >> 1] : null;
    const last = nodes.length ? nodes[nodes.length - 1] : null;
    const rawChangeEvents = Array.isArray(st.data?.contextChangeEvents)
      ? st.data.contextChangeEvents
      : (Array.isArray(st.data?.timeline?.contextChangeEvents) ? st.data.timeline.contextChangeEvents : []);
    const theme = st.opts?.theme || 'dark';
    const baseSig = `${lang}|${theme}|${st.view}|${nodes.length}|${Math.round((norm?.totalSpanSec || 0) * 100)}|${first?.id || ''}|${mid?.id || ''}:${mid?.status || ''}|${last?.id || ''}|${last?.status || ''}|${last?.tokens || 0}|${Math.round((last?.durationSec || 0) * 100)}|${rawChangeEvents.length}`;
    if (st.view === 'xray') {
      const kxApi = omTraceResolveKernelXray();
      if (kxApi && typeof kxApi.buildKernelXraySnapshot === 'function' && typeof kxApi.computeKernelXraySignature === 'function') {
        const snap = kxApi.buildKernelXraySnapshot(
          {
            ...(st.data && typeof st.data === 'object' ? st.data : {}),
            lang,
            modelLabel: st.data?.modelLabel || st.opts?.modelLabel || st.data?.model || st.opts?.model || ''
          },
          st.opts?.liveSignal || st.data?.liveSignal || null
        );
        return `${baseSig}|kx:${kxApi.computeKernelXraySignature(snap)}`;
      }
    }
    return baseSig;
  }

  function update(nextData, nextOpts = {}) {
    if (st.disposed) return;
    const prevLang = st.lang;
    st.data = nextData;
    if (nextOpts && typeof nextOpts === 'object') {
      st.opts = { ...st.opts, ...nextOpts };
      if (nextOpts.lang) st.lang = omTraceResolveLang(nextOpts.lang);
      if (typeof nextOpts.active === 'boolean') st.active = nextOpts.active;
    }
    if (!st.active) return;
    if (doc.visibilityState === 'hidden' && nextOpts?.force !== true) {
      st.pendingRenderOnVisible = true;
      return;
    }
    if (nextOpts?.force !== true && st.lang === prevLang && st.lastDataSig) {
      const nextSig = buildTraceDataSignature(omTraceExtractNormalized(st.data), st.lang);
      if (nextSig === st.lastDataSig) return;
    }
    renderAll();
  }

  function cleanup() {
    if (st.disposed) return;
    st.disposed = true;
    st.active = false;
    if (st.rafId != null) {
      win?.cancelAnimationFrame?.(st.rafId);
      st.rafId = null;
    }
    if (st.brushRafId != null) {
      win?.cancelAnimationFrame?.(st.brushRafId);
      st.brushRafId = null;
    }
    if (st.resizeRafId != null) {
      win?.cancelAnimationFrame?.(st.resizeRafId);
      st.resizeRafId = null;
    }
    if (st.resizeObserver) {
      try { st.resizeObserver.disconnect(); } catch { }
      st.resizeObserver = null;
    }
    st.cachedSwimRect = null;
    cancelBrush();
    win?.removeEventListener?.('blur', cancelBrush);
    try { doc.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
    scrollBox.removeEventListener('scroll', onScroll);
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
      motionPaused: root.getAttribute('data-om-motion-paused') === 'true'
    })
  };

  containerEl.__omTraceCtrl = handle;
  renderAll();
  return handle;
}

if (typeof window !== 'undefined') {
  window.renderExecutionTraceInto = renderExecutionTraceInto;
}

// =========================================================================
// 兼容旧版面板 Widget 导出（保留以保障既有单测 100% 通过）
// =========================================================================

/**
 * 在执行轨迹组件内同步按钮状态并渲染五泳道甘特图与步骤明细流。
 */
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
  const filteredNodes = rawNodes.filter(n => {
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
  const visibleNodeIds = new Set(filteredNodes.map(n => n.id));
  const totalSpanSec = Math.max(0.5, Number(trace?.totalSpanSec || 1));
  const maxTurn = Math.max(1, ...rawNodes.map(n => Number(n.turnIndex || 1)));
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
        const nodeIdx = Math.max(0, rawNodes.findIndex(rn => rn.id === bar.nodeId));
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
          state.traceSelectedNodeId = bar.nodeId;
          renderExecutionTraceWidget(tl);
          const rowEl = streamEl.querySelector?.(`[data-trace-row-id="${bar.nodeId}"]`);
          rowEl?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
        });
        svgNodes.push(rect);
      }
    });
  });

  if (typeof svg.replaceChildren === 'function') svg.replaceChildren(...svgNodes);
  else {
    svg.innerHTML = '';
    svgNodes.forEach(n => svg.appendChild?.(n));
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
    left.appendChild(dot);
    left.appendChild(stepTag);
    left.appendChild(lblSp);
    left.appendChild(sumSp);

    const right = document.createElement('span');
    right.style.cssText = 'display:inline-flex;align-items:center;gap:6px;flex-shrink:0;font-size:10px;color:var(--ctx-ck-subtext);';
    const metricParts = [];
    if (node.durationSec > 0) metricParts.push(`${node.durationSec}s`);
    if (node.tokens > 0) metricParts.push(`${short(node.tokens)} tok`);
    if (node.status === 'error') metricParts.push('ERR');
    right.textContent = metricParts.join(' · ') || '—';

    hdr.appendChild(left);
    hdr.appendChild(right);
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
      textWrap.textContent = chunks.join('\n\n') || node.summary || '—';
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

    row.addEventListener('click', () => {
      state.traceSelectedNodeId = isSel ? null : node.id;
      renderExecutionTraceWidget(tl);
    });
    streamEl.appendChild(row);
  }
}

/**
 * 绑定会话执行轨迹视图分段、分类筛选胶囊及搜索框。
 */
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
      state.traceCatFilter = btn.getAttribute('data-trace-cat') || 'all';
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
