(function (rootFactory) {
  const api = rootFactory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.__AGRightPaneSession = api;
  }
})(function () {
  'use strict';

  const RIGHT_PANE_SESSION_I18N = {
    'zh-CN': {
      sectionTitle: '本轮变化与消息定位',
      sessionLabel: '当前会话',
      untitledSession: '未命名会话',
      noActiveSession: '等待进入会话',
      modelLabel: '模型',
      usedLabel: '已用量',
      limitLabel: '窗口上限',
      remainingLabel: '剩余量',
      cacheReadLabel: '缓存读取',
      latestDeltaLabel: '最近一轮变化',
      recentTurnsTitle: '近期相邻轮次',
      sourceReported: '宿主报告值',
      sourceEstimated: '估算值',
      sourceUnavailable: '无样本',
      limitSourceHost: '宿主窗口',
      limitSourcePref: '预设上限',
      deltaCompactionDrop: '精简回落',
      deltaFlat: '无变化',
      reasonNoSample: '暂无请求样本',
      reasonFirstTurn: '首轮记录，暂无上一轮可比',
      reasonSessionChanged: '跨会话记录，不参与差值计算',
      reasonModelSwitched: '模型已切换，不参与差值计算',
      reasonWindowChanged: '窗口上限已变化，不参与差值计算',
      reasonSourceMismatch: '统计口径不一致，不参与差值计算',
      reasonMissingTokens: '缺少有效用量数值，无法计算差值',
      jumpBtn: '跳到消息',
      jumpUnavailableBtn: '无法定位',
      jumpReasonNoRecord: '当前暂无可关联的请求记录',
      jumpReasonSubagent: '子代理调用不对应主消息流',
      jumpReasonSessionMismatch: '记录不属于当前打开的会话',
      jumpReasonMissingStep: '当前记录缺少步骤索引，无法定位',
      jumpReasonNotInDom: '主消息区未找到对应步骤，可能尚未展开或已被清理',
      jumpSuccess: '已定位并高亮步骤 {step}',
      jumpLoadingOlder: '正在展开较早消息…',
      stepPrefix: '步骤 {step}',
      stepUnknown: '未标注步骤',
      cacheNone: '无缓存读取',
      nativeEntryBtn: '在右栏打开会话详情',
      nativeEntryAria: '在右侧栏打开 Context Viewer 会话详情',
      nativeEntryCompactTip: '在右侧打开概览精简上下文',
      nativeEntryFullTip: '在右栏打开完整上下文面板',
      emptyTurnsHint: '当前会话暂无可对比的相邻请求记录',
      exportBtn: '导出会话',
      exportTitle: '导出当前会话记录',
      compactModeBtn: '精简模式',
      compactModeTitle: '切换到右侧概览精简模式'
    },
    'zh-TW': {
      sectionTitle: '本輪變化與訊息定位',
      sessionLabel: '目前工作階段',
      untitledSession: '未命名工作階段',
      noActiveSession: '等待進入工作階段',
      modelLabel: '模型',
      usedLabel: '已用量',
      limitLabel: '視窗上限',
      remainingLabel: '剩餘量',
      cacheReadLabel: '快取讀取',
      latestDeltaLabel: '最近一輪變化',
      recentTurnsTitle: '近期相鄰輪次',
      sourceReported: '宿主報告值',
      sourceEstimated: '估算值',
      sourceUnavailable: '無樣本',
      limitSourceHost: '宿主視窗',
      limitSourcePref: '預設上限',
      deltaCompactionDrop: '精簡回落',
      deltaFlat: '無變化',
      reasonNoSample: '暫無請求樣本',
      reasonFirstTurn: '首輪記錄，暫無上一輪可比',
      reasonSessionChanged: '跨工作階段記錄，不參與差值計算',
      reasonModelSwitched: '模型已切換，不參與差值計算',
      reasonWindowChanged: '視窗上限已變化，不參與差值計算',
      reasonSourceMismatch: '統計口徑不一致，不參與差值計算',
      reasonMissingTokens: '缺少有效用量數值，無法計算差值',
      jumpBtn: '跳到訊息',
      jumpUnavailableBtn: '無法定位',
      jumpReasonNoRecord: '目前暫無可關聯的請求記錄',
      jumpReasonSubagent: '子代理呼叫不對應主訊息流',
      jumpReasonSessionMismatch: '記錄不屬於目前開啟的工作階段',
      jumpReasonMissingStep: '目前記錄缺少步驟索引，無法定位',
      jumpReasonNotInDom: '主訊息區未找到對應步驟，可能尚未展開或已被清理',
      jumpSuccess: '已定位並醒目標示步驟 {step}',
      jumpLoadingOlder: '正在展開較早訊息…',
      stepPrefix: '步驟 {step}',
      stepUnknown: '未標註步驟',
      cacheNone: '無快取讀取',
      nativeEntryBtn: '在右欄開啟工作階段詳情',
      nativeEntryAria: '在右側欄開啟 Context Viewer 工作階段詳情',
      nativeEntryCompactTip: '在右側開啟概覽精簡上下文',
      nativeEntryFullTip: '在右欄開啟完整上下文面板',
      emptyTurnsHint: '目前工作階段暫無可對比的相鄰請求記錄',
      exportBtn: '匯出工作階段',
      exportTitle: '匯出目前工作階段記錄',
      compactModeBtn: '精簡模式',
      compactModeTitle: '切換到右側概覽精簡模式'
    },
    en: {
      sectionTitle: 'Turn Delta & Message Jump',
      sessionLabel: 'Session',
      untitledSession: 'Untitled session',
      noActiveSession: 'No active session',
      modelLabel: 'Model',
      usedLabel: 'Used',
      limitLabel: 'Limit',
      remainingLabel: 'Remaining',
      cacheReadLabel: 'Cache read',
      latestDeltaLabel: 'Latest turn change',
      recentTurnsTitle: 'Recent adjacent turns',
      sourceReported: 'Host reported',
      sourceEstimated: 'Estimated',
      sourceUnavailable: 'No sample',
      limitSourceHost: 'Host window',
      limitSourcePref: 'Configured cap',
      deltaCompactionDrop: 'Compacted drop',
      deltaFlat: 'No change',
      reasonNoSample: 'No request samples yet',
      reasonFirstTurn: 'First turn, no prior baseline',
      reasonSessionChanged: 'Different session, skipped delta',
      reasonModelSwitched: 'Model switched, skipped delta',
      reasonWindowChanged: 'Window limit changed, skipped delta',
      reasonSourceMismatch: 'Metric source mismatch, skipped delta',
      reasonMissingTokens: 'Missing token value, cannot compute delta',
      jumpBtn: 'Jump to message',
      jumpUnavailableBtn: 'Not locatable',
      jumpReasonNoRecord: 'No request record available to locate',
      jumpReasonSubagent: 'Subagent call is outside the main message stream',
      jumpReasonSessionMismatch: 'Record belongs to another session',
      jumpReasonMissingStep: 'Missing step index for this record',
      jumpReasonNotInDom: 'Step not found in main message view, may be collapsed or removed',
      jumpSuccess: 'Located and highlighted step {step}',
      jumpLoadingOlder: 'Loading older messages…',
      stepPrefix: 'Step {step}',
      stepUnknown: 'No step index',
      cacheNone: 'No cache read',
      nativeEntryBtn: 'Open session details in right pane',
      nativeEntryAria: 'Open Context Viewer session details in the right pane',
      nativeEntryCompactTip: 'Open compact context in right overview',
      nativeEntryFullTip: 'Open full context panel in right sidebar',
      emptyTurnsHint: 'No adjacent request records to compare in this session yet',
      exportBtn: 'Export',
      exportTitle: 'Export current conversation',
      compactModeBtn: 'Compact',
      compactModeTitle: 'Switch to compact Overview mode'
    }
  };

  function getRightPaneSessionCopy(lang) {
    const raw = String(lang || 'zh-CN');
    const norm = (raw === 'en' || raw === 'zh-TW' || raw === 'zh-CN')
      ? raw
      : (raw.toLowerCase().startsWith('zh-tw') || raw.toLowerCase().startsWith('zh-hk') ? 'zh-TW' : (raw.toLowerCase().startsWith('zh') ? 'zh-CN' : raw));
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, RIGHT_PANE_SESSION_I18N, 'rightPaneSession');
    }
    return RIGHT_PANE_SESSION_I18N[norm] || RIGHT_PANE_SESSION_I18N.en;
  }

  function formatCopy(template, params) {
    let out = String(template || '');
    if (!params || typeof params !== 'object') return out;
    for (const [k, v] of Object.entries(params)) {
      out = out.split(`{${k}}`).join(String(v ?? ''));
    }
    return out;
  }

  function toFiniteNonNegNumber(val) {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function toPositiveNumber(val) {
    const n = toFiniteNonNegNumber(val);
    return n !== null && n > 0 ? n : null;
  }

  function toNonNegInt(val) {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isInteger(n) && n >= 0 ? n : null;
  }

  function normalizeSessionId(val) {
    const s = String(val || '').trim();
    return s || null;
  }

  function normalizeSessionIdForCompare(val) {
    const s = normalizeSessionId(val);
    return s ? s.toLowerCase() : null;
  }

  function areSessionIdsEqual(a, b) {
    const na = normalizeSessionIdForCompare(a);
    const nb = normalizeSessionIdForCompare(b);
    return Boolean(na && nb && na === nb);
  }

  function getBasisRank(basis) {
    if (basis === 'reported') return 2;
    if (basis === 'estimated') return 1;
    return 0;
  }

  function mergeNormalizedTurnRecord(existing, incoming) {
    if (!existing || !incoming) return existing || incoming;
    const incomingIsNewerOrEqual = incoming.timestamp === null
      || existing.timestamp === null
      || incoming.timestamp >= existing.timestamp;

    if (incoming.stepIndex !== null && (existing.stepIndex === null || incomingIsNewerOrEqual)) {
      existing.stepIndex = incoming.stepIndex;
    }
    if (incoming.turnIndex !== null && (existing.turnIndex === null || incomingIsNewerOrEqual)) {
      existing.turnIndex = incoming.turnIndex;
    }
    if (!existing.cascadeId && incoming.cascadeId) {
      existing.cascadeId = incoming.cascadeId;
    }
    if (!existing.agentRole && incoming.agentRole) {
      existing.agentRole = incoming.agentRole;
    }
    if (incoming.timestamp !== null && (existing.timestamp === null || incoming.timestamp >= existing.timestamp)) {
      existing.timestamp = incoming.timestamp;
      if (incoming.createdAt) existing.createdAt = incoming.createdAt;
    } else if (!existing.createdAt && incoming.createdAt) {
      existing.createdAt = incoming.createdAt;
    }

    const inRank = getBasisRank(incoming.basis);
    const exRank = getBasisRank(existing.basis);
    const shouldTakeMetrics = incoming.usedTokens !== null && (
      inRank > exRank
      || (inRank === exRank && (existing.usedTokens === null || incomingIsNewerOrEqual))
    );
    if (shouldTakeMetrics) {
      existing.usedTokens = incoming.usedTokens;
      existing.basis = incoming.basis;
      if (incoming.inputTokens !== null) existing.inputTokens = incoming.inputTokens;
      if (incoming.cacheReadTokens !== null) {
        existing.cacheReadTokens = incoming.cacheReadTokens;
        existing.cacheReadBasis = incoming.cacheReadBasis;
      }
      if (incoming.cacheWriteTokens !== null) existing.cacheWriteTokens = incoming.cacheWriteTokens;
      if (incoming.outputTokens !== null) existing.outputTokens = incoming.outputTokens;
      if (incoming.totalTokens !== null) existing.totalTokens = incoming.totalTokens;
    } else {
      if (existing.inputTokens === null && incoming.inputTokens !== null) existing.inputTokens = incoming.inputTokens;
      if (existing.cacheReadTokens === null && incoming.cacheReadTokens !== null) {
        existing.cacheReadTokens = incoming.cacheReadTokens;
        existing.cacheReadBasis = incoming.cacheReadBasis;
      }
      if (existing.cacheWriteTokens === null && incoming.cacheWriteTokens !== null) existing.cacheWriteTokens = incoming.cacheWriteTokens;
      if (existing.outputTokens === null && incoming.outputTokens !== null) existing.outputTokens = incoming.outputTokens;
      if (existing.totalTokens === null && incoming.totalTokens !== null) existing.totalTokens = incoming.totalTokens;
    }

    const existingWinRank = existing.windowTokens !== null ? (existing.windowInherited ? 1 : 2) : 0;
    const incomingWinRank = incoming.windowTokens !== null ? (incoming.windowInherited ? 1 : 2) : 0;
    if (
      incomingWinRank > existingWinRank
      || (incomingWinRank === existingWinRank && incomingWinRank > 0 && incomingIsNewerOrEqual)
    ) {
      existing.windowTokens = incoming.windowTokens;
      existing.windowInherited = incoming.windowInherited;
    }

    if (incoming.modelKey && (!existing.modelKey || incomingIsNewerOrEqual)) {
      existing.modelKey = incoming.modelKey;
      existing.modelDisplay = incoming.modelDisplay;
    } else if ((!existing.modelDisplay || existing.modelDisplay === '—') && incoming.modelDisplay && incoming.modelDisplay !== '—') {
      existing.modelDisplay = incoming.modelDisplay;
    }

    return existing;
  }

  function formatShortSessionId(sessionId) {
    const s = normalizeSessionId(sessionId);
    if (!s) return '';
    return s.length > 10 ? `${s.slice(0, 8)}…${s.slice(-4)}` : s;
  }

  function normalizeModelKey(rec) {
    const raw = String(
      rec?.modelLabel
      || rec?.model
      || rec?.modelKey
      || rec?.modelExactId
      || ''
    ).trim();
    if (!raw) return null;
    const base = raw.split(/\s*[·•]\s*/)[0].trim();
    return (base || raw).toLowerCase().replace(/\s+/g, ' ');
  }

  function formatModelDisplay(rec, fallbackModel, fallbackEffort) {
    const name = String(
      rec?.modelLabel
      || rec?.model
      || rec?.modelExactId
      || fallbackModel
      || ''
    ).trim();
    const eff = String(rec?.effort || fallbackEffort || '').trim();
    if (!name) return '—';
    if (eff && !name.toLowerCase().includes(eff.toLowerCase())) {
      return `${name} · ${eff}`;
    }
    return name;
  }

  function formatCompactTokens(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    const num = Number(val);
    const abs = Math.abs(num);
    const sign = num < 0 ? '-' : '';
    if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(abs >= 1e7 ? 1 : 2)}M`;
    if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(abs >= 1e5 ? 0 : 1)}K`;
    return `${sign}${Math.round(abs).toLocaleString('en-US')}`;
  }

  function formatSignedDeltaTokens(delta) {
    if (delta === null || delta === undefined || !Number.isFinite(Number(delta))) return '—';
    const num = Number(delta);
    if (num === 0) return '0';
    return num > 0 ? `+${formatCompactTokens(num)}` : formatCompactTokens(num);
  }

  function formatRecordClock(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return '';
    try {
      const d = new Date(n);
      if (Number.isNaN(d.getTime())) return '';
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const ss = String(d.getSeconds()).padStart(2, '0');
      return `${hh}:${mm}:${ss}`;
    } catch {
      return '';
    }
  }

  function normalizeSessionTurnRecord(raw, defaults = {}) {
    if (!raw || typeof raw !== 'object') return null;
    const cascadeId = normalizeSessionId(raw.cascadeId || raw.sessionId || defaults.sessionId);
    const stepIndex = toNonNegInt(raw.stepIndex);
    const turnIndex = toNonNegInt(raw.turnIndex);
    const tsRaw = raw.timestamp ?? (raw.created_at ? Date.parse(raw.created_at) : null);
    const timestamp = Number.isFinite(Number(tsRaw)) && Number(tsRaw) > 0 ? Number(tsRaw) : null;
    const modelKey = normalizeModelKey(raw);
    const modelDisplay = formatModelDisplay(raw, defaults.model, defaults.effort);

    const explicitBasis = String(raw.basis || raw.dataSource || raw.usedSource || '').trim().toLowerCase();
    const markedEstimated = Boolean(
      raw.isEstimated === true
      || explicitBasis === 'estimated'
      || explicitBasis === 'estimate'
      || explicitBasis === 'local_estimate'
    );
    const markedReported = Boolean(
      !markedEstimated && (
        explicitBasis === 'reported'
        || explicitBasis === 'host_reported'
        || explicitBasis === 'server_usage'
        || raw.hasInputCacheFields === true
      )
    );

    const pickFiniteNonNeg = (...vals) => {
      for (const v of vals) {
        if (typeof v === 'boolean') continue;
        const n = toFiniteNonNegNumber(v);
        if (n !== null) return n;
      }
      return null;
    };
    const inp = toFiniteNonNegNumber(raw.inputTokens);
    const explicitUncached = pickFiniteNonNeg(
      raw.uncachedInputTokens,
      raw.uncachedInput,
      raw.uncached_input_tokens
    );
    const cacheRead = toFiniteNonNegNumber(raw.cacheReadTokens ?? raw.cacheTokens);
    const cacheWriteDirect = pickFiniteNonNeg(
      raw.cacheWriteTokens,
      raw.cacheCreationInputTokens,
      raw.cacheCreationTokens,
      raw.cache_creation_input_tokens,
      raw.cache_write_tokens,
      raw.cache_creation_tokens
    );
    const includedCacheWriteNum = pickFiniteNonNeg(raw.cacheCreationTokensIncluded);
    const cacheWrite = cacheWriteDirect ?? includedCacheWriteNum;
    const cacheWriteAlreadyIncluded = raw.freshInputIncludesCacheWrite === true
      || raw.cacheCreationTokensIncluded === true;
    const netCacheWrite = cacheWrite === null
      ? 0
      : (cacheWriteAlreadyIncluded
        ? 0
        : Math.max(0, cacheWrite - (includedCacheWriteNum !== null ? includedCacheWriteNum : 0)));
    const hasTokenParts = inp !== null || explicitUncached !== null || cacheRead !== null || cacheWrite !== null;
    let tokenSum = 0;
    if (explicitUncached !== null) {
      const extraCacheWrite = raw.freshInputIncludesCacheWrite === false ? netCacheWrite : 0;
      tokenSum = explicitUncached + (cacheRead || 0) + extraCacheWrite;
    } else if (raw.inputIncludesCache === true && inp !== null) {
      tokenSum = Math.max(inp, cacheRead || 0) + netCacheWrite;
    } else {
      tokenSum = (inp || 0) + (cacheRead || 0) + netCacheWrite;
    }
    const ctxDirect = toFiniteNonNegNumber(raw.contextWindowTokens ?? raw.actualTokens);
    const estDirect = toFiniteNonNegNumber(raw.estimatedContextTokens ?? raw.estimateTokens ?? raw.postCompactEstimate ?? raw.estimate);

    let usedTokens = null;
    let basis = 'unavailable';

    if (markedEstimated) {
      usedTokens = estDirect ?? ctxDirect ?? (hasTokenParts ? tokenSum : null);
      basis = usedTokens !== null ? 'estimated' : 'unavailable';
    } else if (ctxDirect !== null) {
      usedTokens = ctxDirect;
      basis = 'reported';
    } else if (markedReported && hasTokenParts) {
      usedTokens = tokenSum;
      basis = 'reported';
    } else if (hasTokenParts) {
      usedTokens = tokenSum;
      basis = 'reported';
    } else if (estDirect !== null) {
      usedTokens = estDirect;
      basis = 'estimated';
    }

    const cacheReadBasis = cacheRead !== null
      ? (markedEstimated ? 'estimated' : 'reported')
      : 'unavailable';

    const ownWindow = toPositiveNumber(
      raw.windowTokens
      ?? raw.contextLimitTokens
      ?? raw.serviceLimit
      ?? raw.budgetTokens
      ?? raw.limitTokens
    );
    const defaultModelKey = defaults.modelKey || (defaults.model ? String(defaults.model).trim().toLowerCase().replace(/\s+/g, ' ') : null);
    const canInheritWindow = Boolean(
      ownWindow === null
      && toPositiveNumber(defaults.windowTokens) !== null
      && (!modelKey || !defaultModelKey || modelKey === defaultModelKey)
    );
    const windowTokens = ownWindow ?? (canInheritWindow ? toPositiveNumber(defaults.windowTokens) : null);

    return {
      callId: String(raw.callId || raw.id || (stepIndex !== null ? `step:${stepIndex}` : `ts:${timestamp || 0}`)),
      cascadeId,
      stepIndex,
      turnIndex,
      timestamp,
      createdAt: raw.created_at || (timestamp ? new Date(timestamp).toISOString() : null),
      agentRole: raw.agentRole || null,
      modelKey,
      modelDisplay,
      usedTokens,
      basis,
      inputTokens: inp ?? explicitUncached,
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
      cacheReadBasis,
      outputTokens: toFiniteNonNegNumber(raw.outputTokens),
      totalTokens: toFiniteNonNegNumber(raw.totalTokens),
      windowTokens,
      windowInherited: ownWindow === null && windowTokens !== null
    };
  }

  function compareAdjacentTurnRecords(prev, curr) {
    if (!curr) {
      return { comparable: false, delta: null, direction: 'none', isCompactionDrop: false, reasonCode: 'no_sample', basis: 'unavailable' };
    }
    if (curr.usedTokens === null || curr.basis === 'unavailable') {
      return { comparable: false, delta: null, direction: 'none', isCompactionDrop: false, reasonCode: 'missing_tokens', basis: 'unavailable' };
    }
    if (!prev) {
      return { comparable: false, delta: null, direction: 'none', isCompactionDrop: false, reasonCode: 'first_turn', basis: curr.basis };
    }
    if (prev.usedTokens === null || prev.basis === 'unavailable') {
      return { comparable: false, delta: null, direction: 'none', isCompactionDrop: false, reasonCode: 'missing_tokens', basis: curr.basis };
    }
    if (prev.cascadeId && curr.cascadeId && !areSessionIdsEqual(prev.cascadeId, curr.cascadeId)) {
      return { comparable: false, delta: null, direction: 'none', isCompactionDrop: false, reasonCode: 'session_changed', basis: curr.basis };
    }
    if (prev.modelKey && curr.modelKey && prev.modelKey !== curr.modelKey) {
      return {
        comparable: false,
        delta: null,
        direction: 'none',
        isCompactionDrop: false,
        reasonCode: 'model_switched',
        basis: curr.basis,
        prevModel: prev.modelDisplay,
        currModel: curr.modelDisplay
      };
    }
    if (prev.windowTokens !== null && curr.windowTokens !== null && prev.windowTokens !== curr.windowTokens) {
      return {
        comparable: false,
        delta: null,
        direction: 'none',
        isCompactionDrop: false,
        reasonCode: 'window_changed',
        basis: curr.basis,
        prevWindow: prev.windowTokens,
        currWindow: curr.windowTokens
      };
    }
    if (prev.basis !== curr.basis) {
      return {
        comparable: false,
        delta: null,
        direction: 'none',
        isCompactionDrop: false,
        reasonCode: 'source_mismatch',
        basis: curr.basis,
        prevBasis: prev.basis,
        currBasis: curr.basis
      };
    }

    const delta = curr.usedTokens - prev.usedTokens;
    return {
      comparable: true,
      delta,
      direction: delta > 0 ? 'up' : (delta < 0 ? 'down' : 'flat'),
      isCompactionDrop: delta < 0,
      reasonCode: null,
      basis: curr.basis,
      prevUsedTokens: prev.usedTokens,
      currUsedTokens: curr.usedTokens,
      prevStepIndex: prev.stepIndex,
      currStepIndex: curr.stepIndex,
      prevCallId: prev.callId,
      currCallId: curr.callId
    };
  }

  function assessMessageLinkability(record, activeSessionId) {
    if (!record) {
      return { linkable: false, reasonCode: 'no_record', stepIndex: null };
    }
    if (record.agentRole === 'subagent') {
      return { linkable: false, reasonCode: 'subagent_record', stepIndex: null };
    }
    const normActive = normalizeSessionId(activeSessionId);
    const normRec = normalizeSessionId(record.cascadeId);
    if (normActive && normRec && !areSessionIdsEqual(normActive, normRec)) {
      return { linkable: false, reasonCode: 'session_mismatch', stepIndex: null };
    }
    const stepIndex = toNonNegInt(record.stepIndex);
    if (stepIndex === null) {
      return { linkable: false, reasonCode: 'missing_step_index', stepIndex: null };
    }
    return {
      linkable: true,
      reasonCode: null,
      stepIndex,
      cascadeId: normRec || normActive || null
    };
  }

  function computeRightPaneSessionDetail(input = {}) {
    const sessionId = normalizeSessionId(input.sessionId || input.route || input.session?.id);
    const sessionTitle = String(
      input.sessionTitle
      || input.session?.title
      || input.timeline?.sessionTitle
      || ''
    ).trim();
    const latest = input.latest || null;
    const hostUsage = input.hostContextWindowUsage || null;
    const hostUsageMatches = Boolean(
      hostUsage
      && (!hostUsage.cascadeId || !sessionId || areSessionIdsEqual(hostUsage.cascadeId, sessionId))
    );

    const limitTokens = toPositiveNumber(
      latest?.budget
      ?? latest?.serviceLimit
      ?? (hostUsageMatches ? hostUsage.limit : null)
      ?? input.windowTokens
    );
    const limitSource = (
      toPositiveNumber(latest?.serviceLimit) !== null
      || (hostUsageMatches && toPositiveNumber(hostUsage?.limit) !== null)
      || (toFiniteNonNegNumber(latest?.actual) !== null && toPositiveNumber(latest?.budget) !== null)
    ) ? 'host_window' : (limitTokens !== null ? 'configured_cap' : 'unavailable');

    const defaults = {
      sessionId,
      model: latest?.model || null,
      effort: latest?.effort || null,
      windowTokens: limitTokens
    };

    const rawCalls = Array.isArray(input.calls) ? input.calls : [];
    const seenWithoutCallId = new Set();
    const byExplicitCallId = new Map();
    const orderedRecords = [];
    for (const raw of rawCalls) {
      if (!raw || raw.agentRole === 'subagent') continue;
      const recCascade = normalizeSessionId(raw.cascadeId || raw.sessionId);
      if (sessionId && recCascade && !areSessionIdsEqual(recCascade, sessionId)) continue;
      const norm = normalizeSessionTurnRecord(raw, defaults);
      if (!norm) continue;
      const explicitCallId = String(raw.callId || raw.id || '').trim();
      if (explicitCallId) {
        const existing = byExplicitCallId.get(explicitCallId);
        if (existing) {
          mergeNormalizedTurnRecord(existing, norm);
        } else {
          norm.callId = explicitCallId;
          byExplicitCallId.set(explicitCallId, norm);
          orderedRecords.push(norm);
        }
        continue;
      }
      const dedupeKey = `${norm.callId}|${norm.stepIndex ?? ''}|${norm.timestamp ?? ''}`;
      if (seenWithoutCallId.has(dedupeKey)) continue;
      seenWithoutCallId.add(dedupeKey);
      orderedRecords.push(norm);
    }

    orderedRecords.sort((a, b) => {
      const sa = a.stepIndex !== null ? a.stepIndex : Number.MAX_SAFE_INTEGER;
      const sb = b.stepIndex !== null ? b.stepIndex : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return (a.timestamp || 0) - (b.timestamp || 0);
    });

    const annotatedTurns = orderedRecords.map((rec, idx) => {
      const prev = idx > 0 ? orderedRecords[idx - 1] : null;
      const comparison = compareAdjacentTurnRecords(prev, rec);
      const linkability = assessMessageLinkability(rec, sessionId);
      return {
        record: rec,
        previousRecord: prev,
        comparison,
        linkability
      };
    });

    let activeEntry = null;
    if (input.activeCall) {
      const targetId = String(input.activeCall.callId || input.activeCall.id || '').trim();
      const targetStep = toNonNegInt(input.activeCall.stepIndex);
      activeEntry = annotatedTurns.find(item =>
        (targetId && item.record.callId === targetId)
        || (targetStep !== null && item.record.stepIndex === targetStep)
      ) || null;
    }
    if (!activeEntry && annotatedTurns.length > 0) {
      activeEntry = annotatedTurns[annotatedTurns.length - 1];
    }

    const isPostCompactPendingNextTurn = Boolean(
      latest?.compacted
      && toFiniteNonNegNumber(latest?.actual) === null
      && toFiniteNonNegNumber(latest?.postCompactEstimate) !== null
    );
    let usedTokens = null;
    let usedSource = 'unavailable';
    if (isPostCompactPendingNextTurn) {
      usedTokens = toFiniteNonNegNumber(latest.postCompactEstimate);
      usedSource = 'estimated';
    } else if (activeEntry && activeEntry.record.usedTokens !== null && activeEntry.record.basis !== 'unavailable') {
      usedTokens = activeEntry.record.usedTokens;
      usedSource = activeEntry.record.basis;
    } else if (toFiniteNonNegNumber(latest?.actual) !== null) {
      usedTokens = toFiniteNonNegNumber(latest.actual);
      usedSource = 'reported';
    } else if (hostUsageMatches && toFiniteNonNegNumber(hostUsage?.used) !== null) {
      usedTokens = toFiniteNonNegNumber(hostUsage.used);
      usedSource = 'reported';
    } else if (toFiniteNonNegNumber(latest?.postCompactEstimate) !== null) {
      usedTokens = toFiniteNonNegNumber(latest.postCompactEstimate);
      usedSource = 'estimated';
    } else if (toFiniteNonNegNumber(latest?.estimate) !== null) {
      usedTokens = toFiniteNonNegNumber(latest.estimate);
      usedSource = 'estimated';
    }

    const effectiveLimit = activeEntry?.record?.windowTokens ?? limitTokens;
    const remainingTokens = (usedTokens !== null && effectiveLimit !== null)
      ? Math.max(0, effectiveLimit - usedTokens)
      : null;
    const usedPct = (usedTokens !== null && effectiveLimit !== null && effectiveLimit > 0)
      ? (usedTokens / effectiveLimit) * 100
      : null;

    const cacheReadTokens = activeEntry?.record?.cacheReadTokens ?? null;
    const cacheReadSource = activeEntry?.record?.cacheReadBasis || 'unavailable';

    const latestComparison = activeEntry
      ? activeEntry.comparison
      : {
        comparable: false,
        delta: null,
        direction: 'none',
        isCompactionDrop: false,
        reasonCode: usedTokens === null ? 'no_sample' : 'first_turn',
        basis: usedSource
      };

    const latestLinkability = activeEntry
      ? activeEntry.linkability
      : { linkable: false, reasonCode: 'no_record', stepIndex: null };

    const maxRecent = Number.isInteger(input.maxRecentTurns) && input.maxRecentTurns > 0
      ? input.maxRecentTurns
      : 4;
    const recentTurns = annotatedTurns.slice(-maxRecent).reverse();

    return {
      sessionId,
      shortSessionId: formatShortSessionId(sessionId),
      sessionTitle,
      modelDisplay: activeEntry?.record?.modelDisplay || formatModelDisplay(null, latest?.model, latest?.effort),
      modelKey: activeEntry?.record?.modelKey || normalizeModelKey({ model: latest?.model }),
      usedTokens,
      usedSource,
      isPostCompactEstimate: isPostCompactPendingNextTurn,
      limitTokens: effectiveLimit,
      limitSource,
      remainingTokens,
      usedPct,
      cacheReadTokens,
      cacheReadSource,
      latestRecord: activeEntry?.record || null,
      previousRecord: activeEntry?.previousRecord || null,
      latestComparison,
      latestLinkability,
      recentTurns,
      totalTurns: annotatedTurns.length
    };
  }

  function getReactFiberFromNode(node) {
    if (!node || typeof node !== 'object') return null;
    try {
      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        if (keys[i].startsWith('__reactFiber$')) return node[keys[i]];
      }
    } catch { }
    return null;
  }

  function extractStepIdxFromStepObj(step) {
    if (!step || typeof step !== 'object') return null;
    const cand = step.metadata?.sourceTrajectoryStepInfo?.stepIndex
      ?? step.stepIndex
      ?? step.index;
    return toNonNegInt(cand);
  }

  function isElementVisible(node) {
    if (!node || node.hidden) return false;
    try {
      if (typeof node.getClientRects === 'function' && node.getClientRects().length === 0) return false;
    } catch { }
    return true;
  }

  function parseSplitPaneSlotsFromLocation(doc, winObj) {
    const loc = winObj?.location
      || doc?.defaultView?.location
      || (typeof window !== 'undefined' ? window.location : null);
    if (!loc) return [];
    let routePath = '';
    try {
      const rawHref = String(loc.href || '').trim();
      if (rawHref) {
        try {
          const u = new URL(rawHref, 'http://localhost');
          routePath = u.pathname || '';
          if (u.hash && u.hash.startsWith('#/')) {
            routePath = u.hash.slice(1).split('?')[0];
          }
        } catch {
          routePath = rawHref.split('#')[0].split('?')[0];
        }
      } else if (typeof loc.pathname === 'string') {
        routePath = loc.pathname;
      }
    } catch {
      routePath = '';
    }
    if (!routePath) return [];
    const m = routePath.match(/\/c\/([^/?#]+)/i);
    if (!m || !m[1]) return [];
    return m[1]
      .split('+')
      .map((seg) => {
        try { return decodeURIComponent(seg).trim(); } catch { return String(seg || '').trim(); }
      })
      .filter(Boolean);
  }

  function extractViewSessionIds(view) {
    const out = [];
    const pushId = (raw) => {
      const id = normalizeSessionId(raw);
      if (!id || id === '_new') return;
      if (!out.some((x) => areSessionIdsEqual(x, id))) out.push(id);
    };
    const attrNames = ['data-cascade-id', 'data-conversation-id', 'data-session-id', 'data-pane-id'];
    const paneHost = view?.closest?.('[data-pane-id], [data-cascade-id], [data-conversation-id], [data-session-id]') || null;
    for (const node of [view, paneHost]) {
      if (!node || typeof node.getAttribute !== 'function') continue;
      for (const attr of attrNames) {
        pushId(node.getAttribute(attr));
      }
    }
    const fiber = getReactFiberFromNode(view);
    if (fiber) {
      let hops = 0;
      for (let node = fiber; node && hops < 16; node = node.return, hops++) {
        const props = node.memoizedProps;
        if (!props || typeof props !== 'object') continue;
        pushId(
          props.conversationId
          || props.cascadeId
          || props.value?.cascadeContext?.state?.agentStateProvider?.getState?.()?.conversationId
        );
      }
    }
    return out;
  }

  function orderViewsByVisualSlot(views) {
    if (!Array.isArray(views) || views.length <= 1) return views || [];
    const measured = views.map((view, idx) => {
      let left = null;
      try {
        if (typeof view?.getBoundingClientRect === 'function') {
          const rect = view.getBoundingClientRect();
          if (rect && Number.isFinite(rect.left) && (rect.width > 0 || rect.height > 0)) {
            left = rect.left;
          }
        }
      } catch { }
      return { view, idx, left };
    });
    const allHaveLeft = measured.every((m) => m.left !== null);
    const hasDistinctLeft = allHaveLeft && new Set(measured.map((m) => Math.round(m.left))).size > 1;
    if (!hasDistinctLeft) return views;
    return measured
      .sort((a, b) => (a.left !== b.left ? a.left - b.left : a.idx - b.idx))
      .map((m) => m.view);
  }

  function resolveActiveConversationContainer(doc, expectedSessionId, winObj) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const rawViews = Array.from(doc.querySelectorAll('[data-testid="conversation-view"]'));
    if (!rawViews.length) return doc;
    const filteredViews = rawViews.filter((v) => !(
      v.closest?.('#ag-context-meter')
      || v.closest?.('#ag-session-export-modal-host')
      || v.closest?.('[data-testid="side-question-tab-conversation"]')
      || v.closest?.('[data-side-question]')
      || v.closest?.('.side-question-container')
    ));
    const views = filteredViews.length > 0 ? filteredViews : rawViews;
    const visibleViews = views.filter(isElementVisible);
    const candidateViews = visibleViews.length > 0 ? visibleViews : views;
    const normExp = normalizeSessionId(expectedSessionId);
    if (normExp) {
      const exact = candidateViews.find((v) => extractViewSessionIds(v).some((cid) => areSessionIdsEqual(cid, normExp)))
        || views.find((v) => extractViewSessionIds(v).some((cid) => areSessionIdsEqual(cid, normExp)));
      if (exact) return exact;

      const slots = parseSplitPaneSlotsFromLocation(doc, winObj);
      if (slots.length >= 2) {
        const slotIdx = slots.findIndex((sid) => areSessionIdsEqual(sid, normExp));
        if (slotIdx >= 0) {
          const orderedViews = orderViewsByVisualSlot(candidateViews);
          const isPlaceholderSlot = (sid) => String(sid || '').trim().toLowerCase() === '_new';
          const hasPlaceholderSlot = slots.some(isPlaceholderSlot);
          const activeSlots = hasPlaceholderSlot ? slots.filter((sid) => !isPlaceholderSlot(sid)) : slots;
          let targetIdx = slotIdx;
          if (hasPlaceholderSlot && orderedViews.length === activeSlots.length) {
            targetIdx = activeSlots.findIndex((sid) => areSessionIdsEqual(sid, normExp));
          }
          if (targetIdx >= 0 && targetIdx < orderedViews.length) {
            const slotView = orderedViews[targetIdx];
            const slotIds = extractViewSessionIds(slotView);
            const hasConflict = slotIds.length > 0 && !slotIds.some((cid) => areSessionIdsEqual(cid, normExp));
            if (!hasConflict) return slotView;
          }
        }
      }

      const unconflicted = candidateViews.find((v) => {
        const ids = extractViewSessionIds(v);
        return ids.length === 0 || ids.some((cid) => areSessionIdsEqual(cid, normExp));
      });
      if (unconflicted) return unconflicted;
    }
    return candidateViews[0] || views[0];
  }

  function inspectElementStepMatch(el, targetStep, expectedSessionId) {
    const attrStep = toNonNegInt(el.getAttribute?.('data-step-index') ?? el.getAttribute?.('data-ag-step-index'));
    if (attrStep !== null && attrStep === targetStep) {
      return { matched: true, exact: true, minStep: attrStep };
    }
    const fiber = getReactFiberFromNode(el);
    if (!fiber) return { matched: false, minStep: null };

    const normExp = normalizeSessionId(expectedSessionId);
    let minStep = null;
    let exactMatch = false;
    let rangeMatch = false;
    let sessionConflict = false;

    let hops = 0;
    for (let node = fiber; node && hops < 24; node = node.return, hops++) {
      const props = node.memoizedProps;
      if (!props || typeof props !== 'object') continue;
      const cid = normalizeSessionId(
        props.conversationId
        || props.cascadeId
        || props.value?.cascadeContext?.state?.agentStateProvider?.getState?.()?.conversationId
      );
      if (normExp && cid && !areSessionIdsEqual(cid, normExp)) {
        sessionConflict = true;
        break;
      }

      const directIdx = toNonNegInt(props.stepIndex ?? extractStepIdxFromStepObj(props.step));
      if (directIdx !== null) {
        if (minStep === null || directIdx < minStep) minStep = directIdx;
        if (directIdx === targetStep) exactMatch = true;
      }

      if (Array.isArray(props.steps) && props.steps.length > 0) {
        let localMin = null;
        let localMax = null;
        for (let i = 0; i < props.steps.length; i++) {
          const idx = extractStepIdxFromStepObj(props.steps[i]);
          if (idx === null) continue;
          if (minStep === null || idx < minStep) minStep = idx;
          if (localMin === null || idx < localMin) localMin = idx;
          if (localMax === null || idx > localMax) localMax = idx;
          if (idx === targetStep) exactMatch = true;
        }
        if (localMin !== null && localMax !== null && targetStep >= localMin && targetStep <= localMax) {
          rangeMatch = true;
        }
      }
      if (exactMatch) break;
    }

    if (sessionConflict) return { matched: false, minStep: null };
    return { matched: exactMatch || rangeMatch, exact: exactMatch, minStep };
  }

  function findNativeMessageElementForStep(container, targetStep, expectedSessionId) {
    if (!container || typeof container.querySelectorAll !== 'function') {
      return { element: null, minRenderedStep: null };
    }
    let minRenderedStep = null;
    const trackMin = (val) => {
      if (val !== null && (minRenderedStep === null || val < minRenderedStep)) minRenderedStep = val;
    };

    const explicitAttr = container.querySelector?.(`[data-step-index="${targetStep}"], [data-ag-step-index="${targetStep}"]`);
    if (explicitAttr) return { element: explicitAttr, minRenderedStep: targetStep };

    const msgNodes = Array.from(container.querySelectorAll('[data-testid="agent-response"], [data-testid="user-message"]'));
    let rangeFallback = null;
    for (let i = 0; i < msgNodes.length; i++) {
      const m = inspectElementStepMatch(msgNodes[i], targetStep, expectedSessionId);
      trackMin(m.minStep);
      if (m.matched && m.exact) return { element: msgNodes[i], minRenderedStep };
      if (m.matched && !rangeFallback) rangeFallback = msgNodes[i];
    }
    if (rangeFallback) return { element: rangeFallback, minRenderedStep };

    const toolbars = Array.from(container.querySelectorAll('[data-testid="cascade-system-message-toolbar"]'));
    for (let i = 0; i < toolbars.length; i++) {
      const tb = toolbars[i];
      const m = inspectElementStepMatch(tb, targetStep, expectedSessionId);
      trackMin(m.minStep);
      if (m.matched) {
        const parent = tb.parentElement;
        const responsePeer = parent?.querySelector?.('[data-testid="agent-response"]')
          || tb.previousElementSibling?.querySelector?.('[data-testid="agent-response"]')
          || tb.previousElementSibling
          || parent
          || tb;
        return { element: responsePeer, minRenderedStep };
      }
    }

    return { element: null, minRenderedStep };
  }

  let activeFlashEl = null;
  let activeFlashTimer = null;

  function isFlashNodeDisconnected(node) {
    if (!node) return true;
    if (typeof node.isConnected === 'boolean') return !node.isConnected;
    const ownerDoc = node.ownerDocument;
    if (ownerDoc && (ownerDoc.body || ownerDoc.documentElement)) {
      let cur = node;
      let depth = 0;
      while (cur && depth < 128) {
        if (cur === ownerDoc.body || cur === ownerDoc.documentElement) return false;
        cur = cur.parentElement || cur.parentNode || null;
        depth += 1;
      }
      return true;
    }
    return false;
  }

  function pruneDisconnectedFlashEl() {
    if (activeFlashEl && isFlashNodeDisconnected(activeFlashEl)) {
      clearNativeMessageHighlight();
      return true;
    }
    return false;
  }

  function ensureNativeHighlightStyle(doc) {
    if (!doc || !doc.head || typeof doc.getElementById !== 'function') return;
    if (doc.getElementById('ag-rp-native-flash-style')) return;
    const style = doc.createElement('style');
    style.id = 'ag-rp-native-flash-style';
    style.textContent = [
      '@keyframes agRpMsgPulse {',
      '  0% { box-shadow: 0 0 0 0 rgba(50, 116, 246, 0.55); background-color: rgba(50, 116, 246, 0.16); }',
      '  35% { box-shadow: 0 0 0 4px rgba(50, 116, 246, 0.28); background-color: rgba(50, 116, 246, 0.12); }',
      '  100% { box-shadow: 0 0 0 0 rgba(50, 116, 246, 0); background-color: transparent; }',
      '}',
      '.ag-rp-native-msg-flash {',
      '  border-radius: 10px !important;',
      '  outline: 2px solid rgba(50, 116, 246, 0.65) !important;',
      '  outline-offset: 3px !important;',
      '  animation: agRpMsgPulse 2.4s ease-out 1 !important;',
      '}',
      '@media (prefers-reduced-motion: reduce) {',
      '  .ag-rp-native-msg-flash { animation: none !important; }',
      '}'
    ].join('\n');
    doc.head.appendChild(style);
  }

  function applyNativeMessageHighlight(doc, el, stepIndex, durationMs = 2600) {
    if (!el || isFlashNodeDisconnected(el)) {
      pruneDisconnectedFlashEl();
      return;
    }
    ensureNativeHighlightStyle(doc);
    if (activeFlashTimer) {
      clearTimeout(activeFlashTimer);
      activeFlashTimer = null;
    }
    if (activeFlashEl && activeFlashEl !== el) {
      try {
        activeFlashEl.classList?.remove?.('ag-rp-native-msg-flash');
        activeFlashEl.removeAttribute?.('data-ag-rp-flash-step');
      } catch { }
      activeFlashEl = null;
    }
    activeFlashEl = el;
    try {
      el.classList?.remove?.('ag-rp-native-msg-flash');
      el.setAttribute?.('data-ag-rp-flash-step', String(stepIndex));
      el.classList?.add?.('ag-rp-native-msg-flash');
    } catch { }
    try {
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch {
      try { el.scrollIntoView(); } catch { }
    }
    activeFlashTimer = setTimeout(() => {
      try {
        el.classList?.remove?.('ag-rp-native-msg-flash');
        el.removeAttribute?.('data-ag-rp-flash-step');
      } catch { }
      if (activeFlashEl === el) activeFlashEl = null;
      activeFlashTimer = null;
    }, Math.max(400, Number(durationMs) || 2600));
  }

  function clearNativeMessageHighlight() {
    if (activeFlashTimer) {
      clearTimeout(activeFlashTimer);
      activeFlashTimer = null;
    }
    if (activeFlashEl) {
      try {
        activeFlashEl.classList?.remove?.('ag-rp-native-msg-flash');
        activeFlashEl.removeAttribute?.('data-ag-rp-flash-step');
      } catch { }
      activeFlashEl = null;
    }
  }

  function getActiveNativeFlashElement() {
    pruneDisconnectedFlashEl();
    return activeFlashEl;
  }

  async function locateAndJumpToNativeMessage(record, opts = {}) {
    pruneDisconnectedFlashEl();
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const activeSessionId = normalizeSessionId(opts.activeSessionId);
    const link = assessMessageLinkability(record, activeSessionId);
    if (!link.linkable) {
      return { ok: false, reasonCode: link.reasonCode, stepIndex: null };
    }
    if (!doc) {
      return { ok: false, reasonCode: 'message_not_in_dom', stepIndex: link.stepIndex };
    }

    const winObj = opts.window || doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const expectedSessionId = link.cascadeId || activeSessionId;
    const isStaleSessionOrAborted = () => {
      if (typeof opts.shouldAbort === 'function' && opts.shouldAbort()) {
        return 'stale_jump';
      }
      if (typeof opts.getActiveSessionId === 'function' && expectedSessionId) {
        const currentSessionId = normalizeSessionId(opts.getActiveSessionId());
        if (!areSessionIdsEqual(currentSessionId, expectedSessionId)) return 'session_mismatch';
      }
      return null;
    };

    const initialAbort = isStaleSessionOrAborted();
    if (initialAbort) {
      return { ok: false, reasonCode: initialAbort, aborted: true, stepIndex: link.stepIndex };
    }

    let container = resolveActiveConversationContainer(doc, expectedSessionId, winObj);
    if (!container) {
      return { ok: false, reasonCode: 'message_not_in_dom', stepIndex: link.stepIndex };
    }

    const maxOlderClicks = Number.isInteger(opts.maxLoadOlderAttempts) ? opts.maxLoadOlderAttempts : 3;
    const waitMs = Number.isFinite(Number(opts.loadOlderWaitMs)) ? Number(opts.loadOlderWaitMs) : 260;

    let hit = findNativeMessageElementForStep(container, link.stepIndex, expectedSessionId);
    let attempts = 0;
    while (!hit.element && attempts < maxOlderClicks) {
      const preAbort = isStaleSessionOrAborted();
      if (preAbort) {
        return { ok: false, reasonCode: preAbort, aborted: true, stepIndex: link.stepIndex, loadOlderAttempts: attempts };
      }
      const olderBtn = container.querySelector?.('[data-testid="load-older-messages-button"]');
      if (!olderBtn || olderBtn.disabled) break;
      if (hit.minRenderedStep !== null && link.stepIndex >= hit.minRenderedStep) break;
      attempts++;
      try { olderBtn.click(); } catch { break; }
      await new Promise(r => setTimeout(r, waitMs));
      const postAbort = isStaleSessionOrAborted();
      if (postAbort) {
        return { ok: false, reasonCode: postAbort, aborted: true, stepIndex: link.stepIndex, loadOlderAttempts: attempts };
      }
      container = resolveActiveConversationContainer(doc, expectedSessionId, winObj);
      if (!container) {
        return { ok: false, reasonCode: 'message_not_in_dom', stepIndex: link.stepIndex, loadOlderAttempts: attempts };
      }
      const containerSessionId = normalizeSessionId(
        container.getAttribute?.('data-cascade-id') || container.getAttribute?.('data-session-id')
      );
      if (expectedSessionId && containerSessionId && !areSessionIdsEqual(containerSessionId, expectedSessionId)) {
        return { ok: false, reasonCode: 'session_mismatch', aborted: true, stepIndex: link.stepIndex, loadOlderAttempts: attempts };
      }
      hit = findNativeMessageElementForStep(container, link.stepIndex, expectedSessionId);
    }

    const finalAbort = isStaleSessionOrAborted();
    if (finalAbort) {
      return { ok: false, reasonCode: finalAbort, aborted: true, stepIndex: link.stepIndex, loadOlderAttempts: attempts };
    }

    if (!hit.element) {
      return { ok: false, reasonCode: 'message_not_in_dom', stepIndex: link.stepIndex, loadOlderAttempts: attempts };
    }

    applyNativeMessageHighlight(doc, hit.element, link.stepIndex, opts.highlightDurationMs);
    return {
      ok: true,
      reasonCode: null,
      stepIndex: link.stepIndex,
      element: hit.element,
      loadOlderAttempts: attempts
    };
  }

  function getDeltaReasonText(copy, comparison) {
    if (!comparison) return copy.reasonNoSample;
    switch (comparison.reasonCode) {
      case 'no_sample': return copy.reasonNoSample;
      case 'first_turn': return copy.reasonFirstTurn;
      case 'session_changed': return copy.reasonSessionChanged;
      case 'model_switched': return copy.reasonModelSwitched;
      case 'window_changed': return copy.reasonWindowChanged;
      case 'source_mismatch': return copy.reasonSourceMismatch;
      case 'missing_tokens': return copy.reasonMissingTokens;
      default: return copy.reasonMissingTokens;
    }
  }

  function getSourceBadgeText(copy, basis) {
    if (basis === 'reported') return copy.sourceReported;
    if (basis === 'estimated') return copy.sourceEstimated;
    return copy.sourceUnavailable;
  }

  function getJumpReasonText(copy, reasonCode) {
    switch (reasonCode) {
      case 'no_record': return copy.jumpReasonNoRecord;
      case 'subagent_record': return copy.jumpReasonSubagent;
      case 'session_mismatch': return copy.jumpReasonSessionMismatch;
      case 'missing_step_index': return copy.jumpReasonMissingStep;
      case 'message_not_in_dom': return copy.jumpReasonNotInDom;
      default: return copy.jumpReasonNotInDom;
    }
  }

  function buildRenderSignature(detail, lang, showRecentTurns) {
    const turnsSig = showRecentTurns
      ? (detail.recentTurns || []).map(it => [
        it.record.callId,
        it.record.stepIndex ?? '',
        it.record.usedTokens ?? '',
        it.record.basis,
        it.record.cacheReadTokens ?? '',
        it.comparison.comparable ? it.comparison.delta : it.comparison.reasonCode,
        it.linkability.linkable ? '1' : it.linkability.reasonCode
      ].join(':')).join('|')
      : 'hidden';
    return [
      lang,
      detail.sessionId || '',
      detail.sessionTitle || '',
      detail.modelDisplay || '',
      detail.usedTokens ?? '',
      detail.usedSource,
      detail.limitTokens ?? '',
      detail.limitSource,
      detail.remainingTokens ?? '',
      detail.cacheReadTokens ?? '',
      detail.cacheReadSource,
      detail.latestComparison.comparable ? detail.latestComparison.delta : detail.latestComparison.reasonCode,
      detail.latestLinkability.linkable ? detail.latestLinkability.stepIndex : detail.latestLinkability.reasonCode,
      turnsSig
    ].join('||');
  }

  const RIGHT_PANE_INTERACTION_STYLE_ID = 'ag-rp-session-interaction-style';
  const RIGHT_PANE_INTERACTION_CSS = `
    .ag-rp-jump-btn,
    .ag-rp-row-jump {
      transform: translate3d(0, 0, 0);
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 110ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ag-rp-jump-btn:active:not(:disabled):not(.is-disabled),
    .ag-rp-row-jump:active:not(:disabled):not(.is-disabled) {
      transform: translate3d(0, 0, 0) scale(0.97);
    }
    .ag-rp-turn-row {
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-rp-jump-btn,
      .ag-rp-row-jump,
      .ag-rp-turn-row {
        transition: none !important;
      }
      .ag-rp-jump-btn:active:not(:disabled):not(.is-disabled),
      .ag-rp-row-jump:active:not(:disabled):not(.is-disabled) {
        transform: none !important;
      }
    }
  `;

  function ensureRightPaneInteractionStyle(doc) {
    if (!doc || !doc.head || typeof doc.getElementById !== 'function') return;
    const existing = doc.getElementById(RIGHT_PANE_INTERACTION_STYLE_ID);
    if (existing) {
      if (existing.textContent !== RIGHT_PANE_INTERACTION_CSS) {
        existing.textContent = RIGHT_PANE_INTERACTION_CSS;
      }
      return;
    }
    const style = doc.createElement('style');
    style.id = RIGHT_PANE_INTERACTION_STYLE_ID;
    style.setAttribute?.('data-ag-ws-owned', 'true');
    style.textContent = RIGHT_PANE_INTERACTION_CSS;
    doc.head.appendChild(style);
  }

  function setTextIfDiff(node, text) {
    if (!node) return;
    const next = String(text ?? '');
    if (node.textContent !== next) node.textContent = next;
  }

  function setAttrIfDiff(node, name, val) {
    if (!node || typeof node.setAttribute !== 'function') return;
    const next = String(val ?? '');
    if (node.getAttribute?.(name) !== next) node.setAttribute(name, next);
  }

  function setClassIfDiff(node, cls) {
    if (!node) return;
    const next = String(cls || '');
    if (node.className !== next) node.className = next;
  }

  function insertChildSafe(parent, child, ref) {
    if (!parent || !child) return;
    if (typeof parent.insertBefore === 'function') {
      parent.insertBefore(child, ref || null);
    } else if (typeof parent.appendChild === 'function') {
      parent.appendChild(child);
    }
  }

  function renderRightPaneSessionCard(container, detail, opts = {}) {
    if (!container || !detail) return { rendered: false, skipped: true };
    const doc = opts.document || container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return { rendered: false, skipped: true };

    const lang = opts.lang || 'zh-CN';
    const showRecentTurns = opts.showRecentTurns !== false;
    const sig = buildRenderSignature(detail, lang, showRecentTurns);
    if (!opts.force && container.getAttribute?.('data-ag-rp-sig') === sig) {
      pruneDisconnectedFlashEl();
      return { rendered: false, skipped: true, signature: sig };
    }
    container.setAttribute?.('data-ag-rp-sig', sig);
    ensureRightPaneInteractionStyle(doc);

    const copy = getRightPaneSessionCopy(lang);
    const makeEl = (tag, className, text) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.textContent = String(text);
      return node;
    };

    const existingCard = !opts.force
      ? (Array.from(container.children || []).find(ch => ch?.__agRpRefs) || null)
      : null;

    let card = existingCard;
    let refs = existingCard ? existingCard.__agRpRefs : null;

    if (!card || !refs) {
      card = makeEl('div', 'ag-rp-session-card');

      const head = makeEl('div', 'ag-rp-head');
      const titleWrap = makeEl('div', 'ag-rp-head-left');
      const sectionTitleEl = makeEl('span', 'ag-rp-section-title', copy.sectionTitle);
      const sessChip = makeEl('span', 'ag-rp-session-chip', '');
      sessChip.setAttribute('data-testid', 'ag-rp-session-id');
      titleWrap.appendChild(sectionTitleEl);
      titleWrap.appendChild(sessChip);
      head.appendChild(titleWrap);

      const headRight = makeEl('div', 'ag-rp-head-right');
      headRight.style.display = 'inline-flex';
      headRight.style.alignItems = 'center';
      headRight.style.gap = '6px';
      headRight.style.flexShrink = '0';

      const srcBadge = makeEl('span', 'ag-rp-source-badge', '');
      headRight.appendChild(srcBadge);
      head.appendChild(headRight);
      card.appendChild(head);

      const grid = makeEl('div', 'ag-rp-metrics-grid');
      const metrics = {};
      for (const keyName of ['used', 'limit', 'remaining', 'cache-read']) {
        const cell = makeEl('div', 'ag-rp-metric-cell');
        cell.setAttribute('data-ag-rp-metric', keyName);
        const labelEl = makeEl('div', 'ag-rp-metric-label', '');
        const valEl = makeEl('div', 'ag-rp-metric-val', '');
        const subEl = makeEl('div', 'ag-rp-metric-sub', '');
        cell.appendChild(labelEl);
        cell.appendChild(valEl);
        cell.appendChild(subEl);
        grid.appendChild(cell);
        metrics[keyName] = { cell, labelEl, valEl, subEl };
      }
      card.appendChild(grid);

      const deltaBar = makeEl('div', 'ag-rp-delta-bar');
      const deltaInfo = makeEl('div', 'ag-rp-delta-info');
      const deltaLabelEl = makeEl('span', 'ag-rp-delta-label', copy.latestDeltaLabel);
      const deltaStatusEl = makeEl('span', 'ag-rp-delta-val', '');
      deltaInfo.appendChild(deltaLabelEl);
      deltaInfo.appendChild(deltaStatusEl);
      deltaBar.appendChild(deltaInfo);

      const feedbackBox = makeEl('div', 'ag-rp-jump-feedback');
      feedbackBox.setAttribute('role', 'status');
      feedbackBox.setAttribute('aria-live', 'polite');
      feedbackBox.hidden = true;

      const latestJumpBtn = makeEl('button', 'ag-rp-jump-btn', '');
      latestJumpBtn.type = 'button';
      latestJumpBtn.setAttribute('data-testid', 'ag-rp-jump-latest');
      latestJumpBtn.addEventListener('click', () => {
        const st = card.__agRpState;
        if (st && typeof st.triggerJump === 'function') {
          void st.triggerJump(st.detail.latestRecord, st.detail.latestLinkability);
        }
      });
      deltaBar.appendChild(latestJumpBtn);
      card.appendChild(deltaBar);
      card.appendChild(feedbackBox);

      refs = {
        sectionTitleEl,
        sessChip,
        headRight,
        compactBtn: null,
        exportBtn: null,
        srcBadge,
        metrics,
        deltaBar,
        deltaLabelEl,
        deltaStatusEl,
        feedbackBox,
        latestJumpBtn,
        turnsWrap: null,
        turnsHdr: null,
        turnsEmpty: null,
        turnsList: null,
        turnRowsMap: new Map(),
        jumpSeq: 0,
        lastSessionId: null
      };
      card.__agRpRefs = refs;
    }

    const nextNormSessionId = normalizeSessionIdForCompare(detail.sessionId);
    if (refs.lastSessionId !== null && refs.lastSessionId !== nextNormSessionId) {
      refs.jumpSeq += 1;
      if (refs.feedbackBox) refs.feedbackBox.hidden = true;
      clearNativeMessageHighlight();
    } else {
      pruneDisconnectedFlashEl();
    }
    refs.lastSessionId = nextNormSessionId;

    const triggerJump = async (rec, linkInfo) => {
      const fb = refs.feedbackBox;
      const curCopy = card.__agRpState?.copy || copy;
      const curOpts = card.__agRpState?.opts || opts;
      const curDetail = card.__agRpState?.detail || detail;
      const targetSessionId = normalizeSessionId(curDetail.sessionId);
      const targetSessionKey = normalizeSessionIdForCompare(curDetail.sessionId);
      const jumpSeq = ++refs.jumpSeq;
      const isJumpStillCurrent = () => {
        if (refs.jumpSeq !== jumpSeq) return false;
        if (card.isConnected === false) return false;
        const latestSessionKey = normalizeSessionIdForCompare(card.__agRpState?.detail?.sessionId);
        if (targetSessionKey !== latestSessionKey) return false;
        return true;
      };
      if (!linkInfo?.linkable) {
        if (!isJumpStillCurrent()) return;
        fb.hidden = false;
        setClassIfDiff(fb, 'ag-rp-jump-feedback is-warn');
        setTextIfDiff(fb, getJumpReasonText(curCopy, linkInfo?.reasonCode));
        return;
      }
      const jumpFn = typeof curOpts.onJumpToMessage === 'function'
        ? curOpts.onJumpToMessage
        : (r) => locateAndJumpToNativeMessage(r, {
          document: curOpts.hostDocument || (typeof document !== 'undefined' ? document : doc),
          activeSessionId: targetSessionId,
          getActiveSessionId: () => normalizeSessionId(card.__agRpState?.detail?.sessionId),
          shouldAbort: () => !isJumpStillCurrent()
        });
      const res = await jumpFn(rec, curDetail, { jumpSeq, targetSessionId, isCurrent: isJumpStillCurrent });
      if (!isJumpStillCurrent()) return;
      const latestCopy = card.__agRpState?.copy || curCopy;
      fb.hidden = false;
      if (res && res.ok) {
        setClassIfDiff(fb, 'ag-rp-jump-feedback is-ok');
        setTextIfDiff(fb, formatCopy(latestCopy.jumpSuccess, { step: res.stepIndex ?? linkInfo.stepIndex }));
      } else {
        setClassIfDiff(fb, 'ag-rp-jump-feedback is-warn');
        setTextIfDiff(fb, getJumpReasonText(latestCopy, res?.reasonCode || 'message_not_in_dom'));
      }
    };

    card.__agRpState = { detail, opts, copy, triggerJump };

    setAttrIfDiff(card, 'data-ag-rp-session-id', detail.sessionId || '');
    setAttrIfDiff(card, 'data-ag-rp-used-source', detail.usedSource);
    setTextIfDiff(refs.sectionTitleEl, copy.sectionTitle);
    const sessText = detail.sessionTitle
      ? (detail.shortSessionId ? `${detail.sessionTitle} · ${detail.shortSessionId}` : detail.sessionTitle)
      : (detail.shortSessionId || copy.noActiveSession);
    setTextIfDiff(refs.sessChip, sessText);
    const sessTitle = detail.sessionId || sessText;
    if (refs.sessChip.title !== sessTitle) refs.sessChip.title = sessTitle;

    if (typeof opts.onSwitchCompactMode === 'function') {
      if (!refs.compactBtn) {
        const compactBtn = makeEl('button', 'ag-rp-jump-btn ag-rp-compact-btn', copy.compactModeBtn || '精简模式');
        compactBtn.type = 'button';
        compactBtn.setAttribute('data-testid', 'ag-rp-switch-compact');
        compactBtn.addEventListener('click', () => {
          try { card.__agRpState?.opts?.onSwitchCompactMode?.(); } catch { }
        });
        refs.compactBtn = compactBtn;
        insertChildSafe(refs.headRight, compactBtn, refs.exportBtn || refs.srcBadge);
      }
      setTextIfDiff(refs.compactBtn, copy.compactModeBtn || '精简模式');
      const compactTitle = copy.compactModeTitle || copy.compactModeBtn || '精简模式';
      if (refs.compactBtn.title !== compactTitle) refs.compactBtn.title = compactTitle;
    } else if (refs.compactBtn) {
      refs.compactBtn.remove();
      refs.compactBtn = null;
    }

    if (detail.sessionId) {
      if (!refs.exportBtn) {
        const exportBtn = makeEl('button', 'ag-rp-jump-btn ag-rp-export-btn', copy.exportBtn || '导出会话');
        exportBtn.type = 'button';
        exportBtn.setAttribute('data-testid', 'ag-rp-export-session');
        exportBtn.addEventListener('click', () => {
          const st = card.__agRpState;
          const d = st?.detail || detail;
          const o = st?.opts || opts;
          if (typeof o.onExportSession === 'function') {
            o.onExportSession({ sessionId: d.sessionId, sessionTitle: d.sessionTitle || '' });
          } else if (typeof globalThis !== 'undefined' && typeof globalThis.AGSessionExport?.openExportModal === 'function') {
            globalThis.AGSessionExport.openExportModal({ sessionId: d.sessionId, sessionTitle: d.sessionTitle || '' });
          }
        });
        refs.exportBtn = exportBtn;
        insertChildSafe(refs.headRight, exportBtn, refs.srcBadge);
      }
      setTextIfDiff(refs.exportBtn, copy.exportBtn || '导出会话');
      const exportTitle = copy.exportTitle || copy.exportBtn || '导出会话';
      if (refs.exportBtn.title !== exportTitle) refs.exportBtn.title = exportTitle;
    } else if (refs.exportBtn) {
      refs.exportBtn.remove();
      refs.exportBtn = null;
    }

    setClassIfDiff(refs.srcBadge, `ag-rp-source-badge is-${detail.usedSource}`);
    setAttrIfDiff(refs.srcBadge, 'data-ag-rp-source', detail.usedSource);
    setTextIfDiff(refs.srcBadge, getSourceBadgeText(copy, detail.usedSource));

    const updateMetric = (keyName, label, value, sub) => {
      const m = refs.metrics[keyName];
      setTextIfDiff(m.labelEl, label);
      setTextIfDiff(m.valEl, value);
      setTextIfDiff(m.subEl, sub || '');
      m.subEl.hidden = !sub;
    };
    const pctStr = detail.usedPct !== null ? `${detail.usedPct.toFixed(1)}%` : getSourceBadgeText(copy, detail.usedSource);
    updateMetric('used', copy.usedLabel, formatCompactTokens(detail.usedTokens), `${getSourceBadgeText(copy, detail.usedSource)} · ${pctStr}`);
    const limitSub = detail.limitSource === 'host_window'
      ? copy.limitSourceHost
      : (detail.limitSource === 'configured_cap' ? copy.limitSourcePref : copy.sourceUnavailable);
    updateMetric('limit', copy.limitLabel, formatCompactTokens(detail.limitTokens), limitSub);
    updateMetric('remaining', copy.remainingLabel, formatCompactTokens(detail.remainingTokens), detail.modelDisplay || '—');
    const cacheVal = detail.cacheReadTokens !== null ? formatCompactTokens(detail.cacheReadTokens) : '—';
    const cacheSub = detail.cacheReadTokens !== null
      ? getSourceBadgeText(copy, detail.cacheReadSource)
      : copy.cacheNone;
    updateMetric('cache-read', copy.cacheReadLabel, cacheVal, cacheSub);

    setAttrIfDiff(refs.deltaBar, 'data-ag-rp-comparable', detail.latestComparison.comparable ? 'true' : 'false');
    setTextIfDiff(refs.deltaLabelEl, copy.latestDeltaLabel);
    if (detail.latestComparison.comparable) {
      const valCls = detail.latestComparison.isCompactionDrop
        ? 'ag-rp-delta-val is-drop'
        : (detail.latestComparison.delta > 0 ? 'ag-rp-delta-val is-up' : 'ag-rp-delta-val is-flat');
      const deltaTxt = detail.latestComparison.delta === 0
        ? copy.deltaFlat
        : (detail.latestComparison.isCompactionDrop
          ? `${formatSignedDeltaTokens(detail.latestComparison.delta)} · ${copy.deltaCompactionDrop}`
          : formatSignedDeltaTokens(detail.latestComparison.delta));
      setClassIfDiff(refs.deltaStatusEl, valCls);
      setAttrIfDiff(refs.deltaStatusEl, 'data-testid', 'ag-rp-latest-delta');
      refs.deltaStatusEl.removeAttribute?.('data-reason-code');
      setTextIfDiff(refs.deltaStatusEl, deltaTxt);
    } else {
      setClassIfDiff(refs.deltaStatusEl, 'ag-rp-delta-reason');
      setAttrIfDiff(refs.deltaStatusEl, 'data-testid', 'ag-rp-latest-delta-reason');
      setAttrIfDiff(refs.deltaStatusEl, 'data-reason-code', detail.latestComparison.reasonCode || 'unknown');
      setTextIfDiff(refs.deltaStatusEl, getDeltaReasonText(copy, detail.latestComparison));
    }

    const latestLinkable = Boolean(detail.latestLinkability.linkable);
    setClassIfDiff(refs.latestJumpBtn, `ag-rp-jump-btn${latestLinkable ? '' : ' is-disabled'}`);
    setTextIfDiff(refs.latestJumpBtn, latestLinkable ? copy.jumpBtn : copy.jumpUnavailableBtn);
    setAttrIfDiff(refs.latestJumpBtn, 'data-linkable', latestLinkable ? 'true' : 'false');
    if (latestLinkable) {
      refs.latestJumpBtn.removeAttribute?.('aria-disabled');
    } else {
      setAttrIfDiff(refs.latestJumpBtn, 'aria-disabled', 'true');
    }
    const latestJumpTitle = latestLinkable ? '' : getJumpReasonText(copy, detail.latestLinkability.reasonCode);
    if (refs.latestJumpBtn.title !== latestJumpTitle) refs.latestJumpBtn.title = latestJumpTitle;

    if (showRecentTurns) {
      if (!refs.turnsWrap) {
        refs.turnsWrap = makeEl('div', 'ag-rp-turns-wrap');
        refs.turnsHdr = makeEl('div', 'ag-rp-turns-hdr', copy.recentTurnsTitle);
        refs.turnsWrap.appendChild(refs.turnsHdr);
        card.appendChild(refs.turnsWrap);
      }
      setTextIfDiff(refs.turnsHdr, copy.recentTurnsTitle);
      const turns = Array.isArray(detail.recentTurns) ? detail.recentTurns : [];
      if (turns.length === 0) {
        if (refs.turnsList) {
          refs.turnsList.remove();
          refs.turnsList = null;
          refs.turnRowsMap.clear();
        }
        if (!refs.turnsEmpty) {
          refs.turnsEmpty = makeEl('div', 'ag-rp-turns-empty', copy.emptyTurnsHint);
          refs.turnsWrap.appendChild(refs.turnsEmpty);
        } else {
          setTextIfDiff(refs.turnsEmpty, copy.emptyTurnsHint);
        }
      } else {
        if (refs.turnsEmpty) {
          refs.turnsEmpty.remove();
          refs.turnsEmpty = null;
        }
        if (!refs.turnsList) {
          refs.turnsList = makeEl('div', 'ag-rp-turns-list');
          refs.turnsWrap.appendChild(refs.turnsList);
        }
        const activeCallIds = new Set();
        const orderedRowNodes = [];
        for (const item of turns) {
          const cid = String(item.record.callId);
          activeCallIds.add(cid);
          let entry = refs.turnRowsMap.get(cid);
          if (!entry) {
            const row = makeEl('div', 'ag-rp-turn-row');
            const left = makeEl('div', 'ag-rp-turn-main');
            const metaLine = makeEl('div', 'ag-rp-turn-meta');
            const stepEl = makeEl('span', 'ag-rp-turn-step', '');
            const srcTagEl = makeEl('span', 'ag-rp-source-tag', '');
            metaLine.appendChild(stepEl);
            metaLine.appendChild(srcTagEl);
            left.appendChild(metaLine);

            const numsLine = makeEl('div', 'ag-rp-turn-nums');
            const usedEl = makeEl('span', 'ag-rp-turn-used', '');
            const deltaEl = makeEl('span', 'ag-rp-turn-delta', '');
            const cacheEl = makeEl('span', 'ag-rp-turn-cache', '');
            numsLine.appendChild(usedEl);
            numsLine.appendChild(deltaEl);
            numsLine.appendChild(cacheEl);
            left.appendChild(numsLine);
            row.appendChild(left);

            const rowJump = makeEl('button', 'ag-rp-row-jump', '');
            rowJump.type = 'button';
            rowJump.addEventListener('click', () => {
              const bound = row.__agRpRowItem;
              if (bound && card.__agRpState?.triggerJump) {
                void card.__agRpState.triggerJump(bound.record, bound.linkability);
              }
            });
            row.appendChild(rowJump);
            entry = { row, stepEl, srcTagEl, usedEl, deltaEl, cacheEl, rowJump };
            refs.turnRowsMap.set(cid, entry);
          }

          entry.row.__agRpRowItem = item;
          setAttrIfDiff(entry.row, 'data-call-id', cid);
          if (item.record.stepIndex !== null) {
            setAttrIfDiff(entry.row, 'data-step-index', String(item.record.stepIndex));
          } else {
            entry.row.removeAttribute?.('data-step-index');
          }

          const stepTxt = item.record.stepIndex !== null
            ? formatCopy(copy.stepPrefix, { step: item.record.stepIndex })
            : copy.stepUnknown;
          const clock = formatRecordClock(item.record.timestamp);
          setTextIfDiff(entry.stepEl, clock ? `${stepTxt} · ${clock}` : stepTxt);
          setClassIfDiff(entry.srcTagEl, `ag-rp-source-tag is-${item.record.basis}`);
          setTextIfDiff(entry.srcTagEl, getSourceBadgeText(copy, item.record.basis));
          setTextIfDiff(entry.usedEl, `${copy.usedLabel} ${formatCompactTokens(item.record.usedTokens)}`);

          if (item.comparison.comparable) {
            const dCls = item.comparison.isCompactionDrop ? 'ag-rp-turn-delta is-drop' : (item.comparison.delta > 0 ? 'ag-rp-turn-delta is-up' : 'ag-rp-turn-delta is-flat');
            const dTxt = item.comparison.delta === 0 ? copy.deltaFlat : formatSignedDeltaTokens(item.comparison.delta);
            setClassIfDiff(entry.deltaEl, dCls);
            setTextIfDiff(entry.deltaEl, dTxt);
          } else {
            setClassIfDiff(entry.deltaEl, 'ag-rp-turn-reason');
            setTextIfDiff(entry.deltaEl, getDeltaReasonText(copy, item.comparison));
          }

          if (item.record.cacheReadTokens !== null) {
            entry.cacheEl.hidden = false;
            setTextIfDiff(entry.cacheEl, `${copy.cacheReadLabel} ${formatCompactTokens(item.record.cacheReadTokens)}`);
          } else {
            entry.cacheEl.hidden = true;
            setTextIfDiff(entry.cacheEl, '');
          }

          const rowLinkable = Boolean(item.linkability.linkable);
          setClassIfDiff(entry.rowJump, `ag-rp-row-jump${rowLinkable ? '' : ' is-disabled'}`);
          setTextIfDiff(entry.rowJump, rowLinkable ? copy.jumpBtn : copy.jumpUnavailableBtn);
          setAttrIfDiff(entry.rowJump, 'data-linkable', rowLinkable ? 'true' : 'false');
          if (rowLinkable) {
            entry.rowJump.removeAttribute?.('aria-disabled');
          } else {
            setAttrIfDiff(entry.rowJump, 'aria-disabled', 'true');
          }
          const rowJumpTitle = rowLinkable ? '' : getJumpReasonText(copy, item.linkability.reasonCode);
          if (entry.rowJump.title !== rowJumpTitle) entry.rowJump.title = rowJumpTitle;

          orderedRowNodes.push(entry.row);
        }
        for (const [oldCid, oldEntry] of Array.from(refs.turnRowsMap.entries())) {
          if (!activeCallIds.has(oldCid)) {
            oldEntry.row.remove();
            refs.turnRowsMap.delete(oldCid);
          }
        }
        for (let i = 0; i < orderedRowNodes.length; i++) {
          const desired = orderedRowNodes[i];
          const curChild = refs.turnsList.children[i] || null;
          if (curChild !== desired) {
            insertChildSafe(refs.turnsList, desired, curChild);
          }
        }
      }
    } else if (refs.turnsWrap) {
      refs.turnsWrap.remove();
      refs.turnsWrap = null;
      refs.turnsHdr = null;
      refs.turnsEmpty = null;
      refs.turnsList = null;
      refs.turnRowsMap.clear();
    }

    if (!existingCard) {
      if (typeof container.replaceChildren === 'function') {
        container.replaceChildren(card);
      } else {
        container.innerHTML = '';
        container.appendChild(card);
      }
    }
    return { rendered: true, skipped: false, patchedInPlace: Boolean(existingCard), signature: sig };
  }

  const NATIVE_ENTRY_STYLE_ID = 'ag-rp-native-entry-icon-style';
  const NATIVE_ENTRY_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><line x1="10.2" y1="2.5" x2="10.2" y2="13.5"/></svg>';
  const NATIVE_ENTRY_CSS = `
    .ag-rp-native-sidebar-icon-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      padding: 0;
      margin: 0;
      flex-shrink: 0;
      border-radius: 6px;
      border: none;
      background: transparent;
      color: var(--ag-host-fg-muted, var(--muted-foreground, rgba(255, 255, 255, 0.62)));
      cursor: pointer;
      transform: translate3d(0, 0, 0);
      transition: background-color 110ms ease, color 110ms ease, transform 110ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ag-rp-native-sidebar-icon-btn:hover {
      background: color-mix(in srgb, var(--ag-host-fg, #ffffff) 8%, transparent);
      color: var(--ag-host-fg, var(--foreground, #f4f4f5));
    }
    .ag-rp-native-sidebar-icon-btn:active:not(:disabled) {
      transform: translate3d(0, 0, 0) scale(0.95);
    }
    .ag-rp-native-sidebar-icon-btn:focus-visible {
      outline: 2px solid var(--ag-host-accent, var(--primary, #3274f6));
      outline-offset: 1px;
    }
    .ag-rp-native-sidebar-icon-btn[data-theme="light"] {
      color: var(--ag-host-fg-muted, var(--muted-foreground, rgba(24, 24, 27, 0.58)));
    }
    .ag-rp-native-sidebar-icon-btn[data-theme="light"]:hover {
      background: color-mix(in srgb, var(--ag-host-fg, #18181b) 6%, transparent);
      color: var(--ag-host-fg, var(--foreground, #18181b));
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-rp-native-sidebar-icon-btn {
        transition: none !important;
      }
      .ag-rp-native-sidebar-icon-btn:active:not(:disabled) {
        transform: none !important;
      }
    }
  `;

  function createNativeContextPopoverBridge(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    let enabled = opts.enabled !== false;
    let disposed = false;
    const timers = new Set();

    const clearTimers = () => {
      for (const id of timers) clearTimeout(id);
      timers.clear();
    };

    const ensureEntryStyle = () => {
      if (!doc || !doc.head) return;
      let st = doc.getElementById?.(NATIVE_ENTRY_STYLE_ID);
      if (!st) {
        st = doc.createElement('style');
        st.id = NATIVE_ENTRY_STYLE_ID;
        st.setAttribute('data-ag-ws-owned', 'true');
        st.textContent = NATIVE_ENTRY_CSS;
        doc.head.appendChild(st);
      } else if (st.textContent !== NATIVE_ENTRY_CSS) {
        st.textContent = NATIVE_ENTRY_CSS;
      }
    };

    const restoreTitleHeaderStyles = () => {
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      doc.querySelectorAll('[data-ag-rp-header-host="true"]').forEach(hdr => {
        try {
          const saved = hdr.__agSavedHeaderStyle;
          if (saved && hdr.style) {
            hdr.style.display = saved.display;
            hdr.style.alignItems = saved.alignItems;
            hdr.style.justifyContent = saved.justifyContent;
            hdr.style.gap = saved.gap;
            hdr.style.width = saved.width;
          }
          delete hdr.__agSavedHeaderStyle;
          hdr.removeAttribute('data-ag-rp-header-host');
        } catch { }
      });
    };

    const removeInjectedButtons = () => {
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      doc.querySelectorAll('[data-ag-rp-native-entry="true"]').forEach(btn => {
        try { btn.remove(); } catch { }
      });
      restoreTitleHeaderStyles();
      doc.querySelectorAll('[data-ag-native-popover-compact="true"]').forEach(node => {
        try { node.remove(); } catch { }
      });
      doc.querySelectorAll('[data-ag-native-replaced="true"]').forEach(node => {
        try {
          node.hidden = false;
          node.removeAttribute('data-ag-native-replaced');
        } catch { }
      });
    };

    const resolveEntryTheme = () => {
      if (typeof opts.getTheme === 'function') {
        return opts.getTheme() === 'light' ? 'light' : 'dark';
      }
      if (opts.theme === 'light' || opts.theme === 'dark') return opts.theme;
      try {
        if (doc?.documentElement?.style?.colorScheme === 'light') return 'light';
        if (doc?.documentElement?.getAttribute?.('data-theme') === 'light') return 'light';
      } catch { }
      return 'dark';
    };

    const resolveEntryMode = () => {
      if (typeof opts.getDisplayMode === 'function') {
        return opts.getDisplayMode() === 'compact' ? 'compact' : 'full';
      }
      return opts.displayMode === 'compact' ? 'compact' : 'full';
    };

    const findTitleHeaderHost = (panel) => {
      if (!panel) return null;
      for (const ch of Array.from(panel.children || [])) {
        if (!ch) continue;
        if (ch.getAttribute?.('data-ag-rp-native-entry') === 'true') continue;
        if (ch.getAttribute?.('data-ag-native-popover-compact') === 'true') continue;
        if (ch.getAttribute?.('data-ag-native-replaced') === 'true') continue;
        const tag = String(ch.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'SVG' || tag === 'BUTTON' || tag === 'STYLE') continue;
        return ch;
      }
      return null;
    };

    const attachBtnToHeaderOrPanel = (panel, btn) => {
      const titleHeader = findTitleHeaderHost(panel);
      if (titleHeader) {
        if (titleHeader.getAttribute?.('data-ag-rp-header-host') !== 'true') {
          titleHeader.__agSavedHeaderStyle = {
            display: titleHeader.style?.display || '',
            alignItems: titleHeader.style?.alignItems || '',
            justifyContent: titleHeader.style?.justifyContent || '',
            gap: titleHeader.style?.gap || '',
            width: titleHeader.style?.width || ''
          };
          titleHeader.setAttribute('data-ag-rp-header-host', 'true');
        }
        if (titleHeader.style) {
          titleHeader.style.display = 'flex';
          titleHeader.style.alignItems = 'center';
          titleHeader.style.justifyContent = 'space-between';
          titleHeader.style.gap = '8px';
          titleHeader.style.width = '100%';
        }
        if (btn.parentElement !== titleHeader) {
          titleHeader.appendChild(btn);
        }
        return;
      }
      if (btn.parentElement !== panel) {
        panel.appendChild(btn);
      }
    };

    let lastClickedIndicator = null;

    const isIndicatorVisible = (ind) => {
      if (!ind || ind.isConnected === false) return false;
      try {
        if (typeof ind.getBoundingClientRect === 'function') {
          const r = ind.getBoundingClientRect();
          if (r && (r.width > 0 || r.height > 0)) return true;
        }
      } catch { }
      return !ind.hidden;
    };

    const resolveTriggerForPanel = (panel) => {
      if (!doc || typeof doc.querySelectorAll !== 'function') return null;
      const allIndicators = Array.from(doc.querySelectorAll('[data-testid="context-usage-indicator"]'));
      if (allIndicators.length === 0) return null;
      const visibleIndicators = allIndicators.filter(isIndicatorVisible);
      const candidates = visibleIndicators.length > 0 ? visibleIndicators : allIndicators;

      const ancestorIds = new Set();
      let cur = panel;
      for (let i = 0; i < 6 && cur && cur !== doc.body; i++) {
        if (cur.id) ancestorIds.add(cur.id);
        cur = cur.parentElement;
      }
      if (ancestorIds.size > 0) {
        const byCtrl = candidates.find(ind => {
          const cid = ind.getAttribute?.('aria-controls');
          return Boolean(cid && ancestorIds.has(cid));
        });
        if (byCtrl) return byCtrl;
      }

      const openIndicators = candidates.filter(ind => (
        ind.getAttribute?.('aria-expanded') === 'true'
        || ind.getAttribute?.('data-state') === 'open'
      ));

      if (lastClickedIndicator && lastClickedIndicator.isConnected && candidates.includes(lastClickedIndicator)) {
        const clickedExplicitClosed = (
          lastClickedIndicator.getAttribute?.('aria-expanded') === 'false'
          || lastClickedIndicator.getAttribute?.('data-state') === 'closed'
        );
        if (!clickedExplicitClosed || openIndicators.length === 0 || openIndicators.includes(lastClickedIndicator)) {
          return lastClickedIndicator;
        }
      }

      if (openIndicators.length === 1) return openIndicators[0];

      const refBox = panel.closest?.('[data-radix-popper-content-wrapper]') || panel;
      const panelRect = typeof refBox?.getBoundingClientRect === 'function' ? refBox.getBoundingClientRect() : null;
      const pool = openIndicators.length > 0 ? openIndicators : candidates;
      if (panelRect && (panelRect.width > 0 || panelRect.height > 0)) {
        const pcx = panelRect.left + panelRect.width * 0.5;
        const pcy = panelRect.top + panelRect.height * 0.5;
        let best = pool[0];
        let bestDist = Infinity;
        for (const ind of pool) {
          const ir = typeof ind.getBoundingClientRect === 'function' ? ind.getBoundingClientRect() : null;
          if (!ir) continue;
          const icx = ir.left + ir.width * 0.5;
          const icy = ir.top + ir.height * 0.5;
          const dy = Math.min(Math.abs(panelRect.top - ir.bottom), Math.abs(panelRect.bottom - ir.top), Math.abs(pcy - icy));
          const dist = Math.hypot(pcx - icx, dy);
          if (dist < bestDist) {
            bestDist = dist;
            best = ind;
          }
        }
        return best;
      }
      return pool[0] || null;
    };

    const mountEntryIntoPanel = () => {
      if (disposed || !enabled || !doc || typeof doc.querySelectorAll !== 'function') return false;
      const panels = Array.from(doc.querySelectorAll('[data-testid="context-usage-panel"]'));
      if (panels.length === 0) return false;
      ensureEntryStyle();
      const copy = getRightPaneSessionCopy(typeof opts.getLang === 'function' ? opts.getLang() : (opts.lang || 'zh-CN'));
      const mode = resolveEntryMode();
      const theme = resolveEntryTheme();
      const tipText = mode === 'compact'
        ? (copy.nativeEntryCompactTip || copy.nativeEntryAria)
        : (copy.nativeEntryFullTip || copy.nativeEntryAria);

      for (const panel of panels) {
        const triggerEl = resolveTriggerForPanel(panel);
        let btn = panel.querySelector?.('[data-ag-rp-native-entry="true"]');
        if (!btn) {
          btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'ag-rp-native-sidebar-icon-btn';
          btn.setAttribute('data-ag-rp-native-entry', 'true');
          btn.setAttribute('data-ag-ws-owned', 'true');
          btn.setAttribute('data-testid', 'ag-context-meter-native-popover-entry');
          btn.innerHTML = NATIVE_ENTRY_SVG;
          btn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            try {
              const matchedTrigger = resolveTriggerForPanel(panel);
              if (
                matchedTrigger
                && (matchedTrigger.getAttribute?.('aria-expanded') === 'true' || matchedTrigger.getAttribute?.('data-state') === 'open')
              ) {
                matchedTrigger.click();
              } else {
                const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
                const KeyEv = win?.KeyboardEvent || (typeof KeyboardEvent === 'function' ? KeyboardEvent : null);
                if (KeyEv) {
                  doc.dispatchEvent?.(new KeyEv('keydown', { key: 'Escape', bubbles: true }));
                }
              }
            } catch { }
            try { opts.onOpenRightPane?.(); } catch { }
          });
        }
        btn.setAttribute('data-theme', theme);
        btn.setAttribute('data-display-mode', mode);
        btn.setAttribute('aria-label', tipText);
        btn.title = tipText;
        attachBtnToHeaderOrPanel(panel, btn);
        try { opts.onRenderCompactIntoPopover?.(panel, { triggerEl }); } catch { }
      }
      return true;
    };

    const scheduleMountAttempts = () => {
      if (disposed || !enabled) return;
      clearTimers();
      if (mountEntryIntoPanel()) return;
      for (const delay of [30, 110, 260]) {
        const tid = setTimeout(() => {
          timers.delete(tid);
          if (mountEntryIntoPanel()) {
            clearTimers();
          }
        }, delay);
        timers.add(tid);
      }
    };

    const onDocClick = (ev) => {
      if (disposed || !enabled) return;
      const target = ev?.target;
      if (!target || typeof target.closest !== 'function') return;
      const ind = target.closest('[data-testid="context-usage-indicator"]');
      if (ind) {
        lastClickedIndicator = ind;
        scheduleMountAttempts();
      }
    };

    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('click', onDocClick, true);
    }

    return {
      setEnabled(next) {
        enabled = Boolean(next);
        if (!enabled) {
          clearTimers();
          removeInjectedButtons();
          pruneDisconnectedFlashEl();
        } else {
          pruneDisconnectedFlashEl();
          mountEntryIntoPanel();
        }
      },
      syncNow() {
        pruneDisconnectedFlashEl();
        if (!enabled || disposed) return false;
        const mounted = mountEntryIntoPanel();
        if (mounted) clearTimers();
        return mounted;
      },
      getPendingTimerCount() {
        return timers.size;
      },
      dispose() {
        disposed = true;
        clearTimers();
        if (doc && typeof doc.removeEventListener === 'function') {
          doc.removeEventListener('click', onDocClick, true);
        }
        removeInjectedButtons();
        clearNativeMessageHighlight();
      }
    };
  }

  return {
    RIGHT_PANE_SESSION_I18N,
    getRightPaneSessionCopy,
    normalizeSessionTurnRecord,
    compareAdjacentTurnRecords,
    assessMessageLinkability,
    computeRightPaneSessionDetail,
    parseSplitPaneSlotsFromLocation,
    resolveActiveConversationContainer,
    findNativeMessageElementForStep,
    locateAndJumpToNativeMessage,
    clearNativeMessageHighlight,
    getActiveNativeFlashElement,
    renderRightPaneSessionCard,
    createNativeContextPopoverBridge,
    formatCompactTokens,
    formatSignedDeltaTokens,
    formatShortSessionId
  };
});
