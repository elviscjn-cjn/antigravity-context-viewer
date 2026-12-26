'use strict';
(function (rootScope) {
  const MAX_RECORDS = 300;
  const PAGE_STEP = 100;
  const TOAST_TTL_MS = 3000;
  const LARGE_LIST_ROW_THRESHOLD = 150;
  const VIRTUAL_ROW_HEIGHT = 42;
  const VIRTUAL_OVERSCAN = 10;

  const HIDDEN_COL_ORDER = Object.freeze(['account', 'session', 'output', 'cost']);
  const EXTENDED_SORT_OPTIONS = Object.freeze([
    'time_desc',
    'time_asc',
    'tokens_desc',
    'cost_desc',
    'duration_desc',
    'speed_desc',
    'cache_hit_asc'
  ]);

  function computeResponsiveHiddenCols(widthPx) {
    const w = Number(widthPx);
    if (!Number.isFinite(w) || w <= 0 || w >= 1100) return [];
    if (w >= 960) return ['account'];
    if (w >= 820) return ['account', 'session'];
    if (w >= 720) return ['account', 'session', 'output'];
    return ['account', 'session', 'output', 'cost'];
  }

  function maskAccountEmail(raw) {
    const str = String(raw || '').trim();
    if (!str) return '—';
    const atIdx = str.indexOf('@');
    const local = atIdx > 0 ? str.slice(0, atIdx) : str;
    if (local.length <= 3) return `${local[0] || '*'}***`;
    if (local.length <= 6) return `${local.slice(0, 2)}***${local.slice(-1)}`;
    return `${local.slice(0, 3)}***${local.slice(-3)}`;
  }

  function formatCompactTokens(val) {
    if (val == null || !Number.isFinite(Number(val))) return '—';
    const n = Math.max(0, Number(val));
    if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
    return String(Math.round(n));
  }

  function formatExactInt(val) {
    if (val == null || !Number.isFinite(Number(val))) return '—';
    return Math.round(Math.max(0, Number(val))).toLocaleString('en-US');
  }

  function formatUsd3(usd) {
    if (usd == null || !Number.isFinite(Number(usd))) return '—';
    const v = Math.max(0, Number(usd));
    return `$${v.toFixed(3)}`;
  }

  function formatUsdUnit(perMillion) {
    if (perMillion == null || !Number.isFinite(Number(perMillion))) return '—';
    const v = Math.max(0, Number(perMillion));
    return `$${Number(v.toFixed(4))}/M`;
  }

  const RT_FALLBACK_I18N = Object.freeze({
    'reqTable.filterAria': { 'zh-CN': '状态筛选', 'zh-TW': '狀態篩選', en: 'Status filter' },
    'reqTable.filterAll': { 'zh-CN': '全部', 'zh-TW': '全部', en: 'All' },
    'reqTable.filterSuccess': { 'zh-CN': '成功', 'zh-TW': '成功', en: 'Success' },
    'reqTable.filterError': { 'zh-CN': '异常', 'zh-TW': '異常', en: 'Error' },
    'reqTable.syncPrice': { 'zh-CN': '同步价格', 'zh-TW': '同步價格', en: 'Sync prices' },
    'reqTable.syncing': { 'zh-CN': '同步中…', 'zh-TW': '同步中…', en: 'Syncing…' },
    'reqTable.refresh': { 'zh-CN': '刷新', 'zh-TW': '重新整理', en: 'Refresh' },
    'reqTable.builtinTable': { 'zh-CN': '内置表', 'zh-TW': '內建表', en: 'Built-in table' },
    'reqTable.builtinPricing': { 'zh-CN': '内置参考定价', 'zh-TW': '內建參考定價', en: 'Built-in reference pricing' },
    'reqTable.statusStreaming': { 'zh-CN': '进行中', 'zh-TW': '進行中', en: 'Running' },
    'reqTable.statusPrefix': { 'zh-CN': '状态：{label}', 'zh-TW': '狀態：{label}', en: 'Status: {label}' },
    'reqTable.colTime': { 'zh-CN': '时间', 'zh-TW': '時間', en: 'Time' },
    'reqTable.colSession': { 'zh-CN': '会话', 'zh-TW': '工作階段', en: 'Session' },
    'reqTable.colModel': { 'zh-CN': '模型', 'zh-TW': '模型', en: 'Model' },
    'reqTable.colAccount': { 'zh-CN': '账号', 'zh-TW': '帳號', en: 'Account' },
    'reqTable.colInput': { 'zh-CN': '输入', 'zh-TW': '輸入', en: 'Input' },
    'reqTable.colCacheHit': { 'zh-CN': '缓存命中', 'zh-TW': '快取命中', en: 'Cache hit' },
    'reqTable.colOutput': { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Output' },
    'reqTable.colCost': { 'zh-CN': '费用', 'zh-TW': '費用', en: 'Cost' },
    'reqTable.colDuration': { 'zh-CN': '耗时', 'zh-TW': '耗時', en: 'Duration' },
    'reqTable.emptyFiltered': { 'zh-CN': '当前筛选条件下暂无请求记录', 'zh-TW': '目前篩選條件下暫無請求記錄', en: 'No requests match the current filter' },
    'reqTable.summaryCount': { 'zh-CN': '{n} 条请求', 'zh-TW': '{n} 條請求', en: '{n} requests' },
    'reqTable.summaryTotalTok': { 'zh-CN': '总 Token {val}', 'zh-TW': '總 Token {val}', en: 'Total tokens {val}' },
    'reqTable.summaryAvgHit': { 'zh-CN': '平均缓存命中 {val}', 'zh-TW': '平均快取命中 {val}', en: 'Avg cache hit {val}' },
    'reqTable.summaryTotalCost': { 'zh-CN': '总费用 {val}', 'zh-TW': '總費用 {val}', en: 'Total cost {val}' },
    'reqTable.summaryCacheSaved': { 'zh-CN': '缓存节省 {val}', 'zh-TW': '快取節省 {val}', en: 'Cache saved {val}' },
    'reqTable.secInfo': { 'zh-CN': '请求信息', 'zh-TW': '請求資訊', en: 'Request info' },
    'reqTable.secTokens': { 'zh-CN': 'Token 明细', 'zh-TW': 'Token 明細', en: 'Token breakdown' },
    'reqTable.secTiming': { 'zh-CN': '耗时与速度', 'zh-TW': '耗時與速度', en: 'Timing & speed' },
    'reqTable.secCost': { 'zh-CN': '费用明细', 'zh-TW': '費用明細', en: 'Cost breakdown' },
    'reqTable.copy': { 'zh-CN': '复制', 'zh-TW': '複製', en: 'Copy' },
    'reqTable.copied': { 'zh-CN': '已复制', 'zh-TW': '已複製', en: 'Copied' },
    'reqTable.fullTime': { 'zh-CN': '完整时间', 'zh-TW': '完整時間', en: 'Full timestamp' },
    'reqTable.source': { 'zh-CN': '来源', 'zh-TW': '來源', en: 'Source' },
    'reqTable.sourceDesktop': { 'zh-CN': '桌面端', 'zh-TW': '桌面端', en: 'Desktop' },
    'reqTable.newInput': { 'zh-CN': '新增输入', 'zh-TW': '新增輸入', en: 'New input' },
    'reqTable.cacheWrite': { 'zh-CN': '缓存写入', 'zh-TW': '快取寫入', en: 'Cache write' },
    'reqTable.thinking': { 'zh-CN': '思考', 'zh-TW': '思考', en: 'Thinking' },
    'reqTable.ttft': { 'zh-CN': '首字耗时', 'zh-TW': '首字耗時', en: 'TTFT' },
    'reqTable.streamDur': { 'zh-CN': '流式耗时', 'zh-TW': '串流耗時', en: 'Stream duration' },
    'reqTable.totalDur': { 'zh-CN': '总耗时', 'zh-TW': '總耗時', en: 'Total duration' },
    'reqTable.streamSpeed': { 'zh-CN': '流式速度', 'zh-TW': '串流速度', en: 'Stream speed' },
    'reqTable.e2eSpeed': { 'zh-CN': '端到端速度', 'zh-TW': '端到端速度', en: 'End-to-end speed' },
    'reqTable.priceSource': { 'zh-CN': '价格来源', 'zh-TW': '價格來源', en: 'Pricing source' },
    'reqTable.priceUpdated': { 'zh-CN': '价格更新', 'zh-TW': '價格更新', en: 'Pricing updated' },
    'reqTable.jumpSession': { 'zh-CN': '跳到这个会话', 'zh-TW': '跳到這個工作階段', en: 'Jump to session' },
    'reqTable.requestedDiff': { 'zh-CN': '请求 {model}', 'zh-TW': '請求 {model}', en: 'Requested {model}' },
    'reqTable.inSub': { 'zh-CN': '缓存 {cache} · 新增 {inp}', 'zh-TW': '快取 {cache} · 新增 {inp}', en: 'Cache {cache} · New {inp}' },
    'reqTable.durSub': { 'zh-CN': '首字 {ttft} · {speed}', 'zh-TW': '首字 {ttft} · {speed}', en: 'TTFT {ttft} · {speed}' },
    'reqTable.pagerEmpty': { 'zh-CN': '显示 0 / 共 0 条', 'zh-TW': '顯示 0 / 共 0 條', en: 'Showing 0 of 0' },
    'reqTable.pagerRange': { 'zh-CN': '显示 1-{shown} / 共 {total} 条', 'zh-TW': '顯示 1-{shown} / 共 {total} 條', en: 'Showing 1-{shown} of {total}' },
    'reqTable.pagerRangeCapped': { 'zh-CN': '显示 1-{shown} / 共 {total} 条（最多加载前 {cap} 条）', 'zh-TW': '顯示 1-{shown} / 共 {total} 條（最多載入前 {cap} 條）', en: 'Showing 1-{shown} of {total} (top {cap} rows loaded)' },
    'reqTable.pricingFoot': { 'zh-CN': '价格更新于 {updated} · 来源 {sources}', 'zh-TW': '價格更新於 {updated} · 來源 {sources}', en: 'Prices updated {updated} · Source {sources}' },
    'reqTable.provisionalTimeTip': { 'zh-CN': '{time} · 未获取到原始请求时间，显示为本地记录时间', 'zh-TW': '{time} · 未取得原始請求時間，顯示為本機記錄時間', en: '{time} · Original timestamp unavailable; showing local record time' },
    'reqTable.shortDurTip': { 'zh-CN': '耗时过短，速度不可靠', 'zh-TW': '耗時過短，速度不可靠', en: 'Duration too short for reliable speed' },
    'reqTable.refreshFail': { 'zh-CN': '刷新失败：{err}', 'zh-TW': '重新整理失敗：{err}', en: 'Refresh failed: {err}' },
    'reqTable.refreshAdded': { 'zh-CN': '已刷新 · 新增 {n} 条', 'zh-TW': '已重新整理 · 新增 {n} 條', en: 'Refreshed · {n} new' },
    'reqTable.refreshUpToDate': { 'zh-CN': '已经是最新', 'zh-TW': '已經是最新', en: 'Already up to date' },
    'reqTable.syncFail': { 'zh-CN': '同步价格失败：{err}', 'zh-TW': '同步價格失敗：{err}', en: 'Price sync failed: {err}' },
    'reqTable.syncDone': { 'zh-CN': '价格表已更新', 'zh-TW': '價格表已更新', en: 'Pricing catalog updated' },
    'reqTable.syncUpdatedCount': { 'zh-CN': '价格已同步 · 更新了 {n} 个模型', 'zh-TW': '價格已同步 · 更新了 {n} 個模型', en: 'Prices synced · updated {n} models' },
    'reqTable.export': { 'zh-CN': '导出', 'zh-TW': '匯出', en: 'Export' },
    'reqTable.exporting': { 'zh-CN': '导出中…', 'zh-TW': '匯出中…', en: 'Exporting…' },
    'reqTable.exportCsv': { 'zh-CN': '导出 CSV', 'zh-TW': '匯出 CSV', en: 'Export CSV' },
    'reqTable.exportJson': { 'zh-CN': '导出 JSON', 'zh-TW': '匯出 JSON', en: 'Export JSON' },
    'reqTable.exportOk': { 'zh-CN': '已导出 {n} 条请求（{format}）', 'zh-TW': '已匯出 {n} 筆請求（{format}）', en: 'Exported {n} requests ({format})' },
    'reqTable.exportEmpty': { 'zh-CN': '当前筛选条件下没有可导出的记录', 'zh-TW': '目前篩選條件下沒有可匯出的記錄', en: 'No records match the active filter' },
    'reqTable.exportFail': { 'zh-CN': '导出失败：{err}', 'zh-TW': '匯出失敗：{err}', en: 'Export failed: {err}' },
    'turnHover.reqId': { 'zh-CN': '请求 ID', 'zh-TW': '請求 ID', en: 'Request ID' },
    'turnHover.cacheRead': { 'zh-CN': '缓存读取', 'zh-TW': '快取讀取', en: 'Cache read' },
    'common.unknownError': { 'zh-CN': '未知错误', 'zh-TW': '未知錯誤', en: 'Unknown error' },
    'duration.sec': { 'zh-CN': '{s}秒', 'zh-TW': '{s}秒', en: '{s}s' },
    'duration.minSec': { 'zh-CN': '{m}分{s}秒', 'zh-TW': '{m}分{s}秒', en: '{m}m {s}s' }
  });

  function rtTranslate(lang, key, vars = null) {
    const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    const norm = (g && typeof g.__AG_NORMALIZE_PANEL_LANG__ === 'function')
      ? g.__AG_NORMALIZE_PANEL_LANG__(lang || 'zh-CN')
      : (lang || 'zh-CN');
    if (g && typeof g.__AG_T_FOR_LANG__ === 'function') {
      const hit = g.__AG_T_FOR_LANG__(norm, key, vars);
      if (hit && hit !== key) return String(hit);
    }
    const entry = RT_FALLBACK_I18N[key];
    let text = entry ? (entry[norm] || entry.en || entry['zh-CN'] || key) : key;
    if (vars && typeof vars === 'object') {
      text = String(text).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
    }
    return text;
  }

  function formatDurationShort(sec, lang = 'zh-CN') {
    if (sec == null || !Number.isFinite(Number(sec)) || Number(sec) <= 0) return '—';
    const s = Number(sec);
    if (s >= 60) {
      const m = Math.floor(s / 60);
      const rem = Math.round(s % 60);
      return rtTranslate(lang, 'duration.minSec', { m, s: rem });
    }
    if (s < 10) return rtTranslate(lang, 'duration.sec', { s: Number(s.toFixed(1)) });
    return rtTranslate(lang, 'duration.sec', { s: Math.round(s) });
  }

  function formatPricingUpdatedShort(isoStr, lang = 'zh-CN') {
    if (!isoStr) return rtTranslate(lang, 'reqTable.builtinTable');
    const ts = Date.parse(isoStr);
    if (!Number.isFinite(ts)) return String(isoStr);
    const d = new Date(ts);
    const pad2 = n => String(n).padStart(2, '0');
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getLocalYmd(d) {
    const dt = d instanceof Date ? d : new Date(d);
    return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  }

  function rtFiniteNumOrNull(val) {
    if (val === null || val === undefined || typeof val === 'boolean') return null;
    if (typeof val === 'string' && !val.trim()) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function rtExtractCacheWrite(rec) {
    const raw = rec?.cacheCreationInputTokens
      ?? rec?.cache_creation_input_tokens
      ?? rec?.cache_creation_tokens
      ?? rec?.cacheWriteTokens
      ?? rec?.cacheWriteInputTokens
      ?? rec?.cacheCreationTokens
      ?? rec?.cacheWrite
      ?? null;
    const num = rtFiniteNumOrNull(raw);
    return {
      hasCacheWrite: num !== null,
      cacheWrite: num !== null ? Math.max(0, num) : 0
    };
  }

  function normalizeSourceFilter(rawSource) {
    const s = String(rawSource || 'all').trim().toLowerCase();
    if (s === 'desktop' || s === 'cli' || s === 'ide') return s;
    return 'all';
  }

  function resolveRecordSource(rec) {
    const s = String(rec?.source || '').trim().toLowerCase();
    if (s === 'cli') return 'cli';
    if (s === 'ide') return 'ide';
    return 'desktop';
  }

  function resolveIncludedCacheWriteTokens(rec, cacheWrite) {
    if (!(cacheWrite > 0) || !rec || typeof rec !== 'object') return 0;
    if (rec.cacheCreationTokensIncluded === true || rec.freshInputIncludesCacheWrite === true) {
      return cacheWrite;
    }
    const includedNum = rtFiniteNumOrNull(rec.cacheCreationTokensIncluded);
    if (includedNum !== null && includedNum > 0) {
      return Math.min(cacheWrite, includedNum);
    }
    return 0;
  }

  function resolveNormalizedRequestTokens(rec) {
    const rawInput = Math.max(0, rtFiniteNumOrNull(rec?.inputTokens ?? rec?.input_tokens ?? rec?.input) ?? 0);
    const cacheRead = Math.max(0, rtFiniteNumOrNull(rec?.cacheReadTokens ?? rec?.cache_read_tokens ?? rec?.cacheTokens ?? rec?.cached) ?? 0);
    const { hasCacheWrite, cacheWrite } = rtExtractCacheWrite(rec);
    const outputTokens = Math.max(0, rtFiniteNumOrNull(rec?.outputTokens ?? rec?.output_tokens ?? rec?.output) ?? 0);
    const thinkingTokens = Math.max(0, rtFiniteNumOrNull(rec?.thinkingTokens ?? rec?.thinking_tokens) ?? 0);
    const explicitUncached = rtFiniteNumOrNull(rec?.uncachedInputTokens);
    const includedCacheWrite = resolveIncludedCacheWriteTokens(rec, cacheWrite);

    let netUncachedInput;
    if (explicitUncached !== null && explicitUncached >= 0) {
      netUncachedInput = explicitUncached;
    } else if (rec?.inputIncludesCache === true) {
      netUncachedInput = Math.max(0, rawInput - cacheRead - includedCacheWrite);
    } else if (includedCacheWrite > 0) {
      netUncachedInput = Math.max(0, rawInput - includedCacheWrite);
    } else {
      netUncachedInput = rawInput;
    }

    const totalInput = netUncachedInput + cacheWrite + cacheRead;
    const totalTokens = totalInput + outputTokens;

    return {
      netUncachedInput,
      cacheRead,
      cacheWrite,
      hasCacheWrite,
      outputTokens,
      thinkingTokens,
      totalInput,
      totalTokens
    };
  }

  function rtResolveTimestampMs(rec) {
    const candidates = [rec?.timestampMs, rec?.tsMs, rec?.recordedAtMs, rec?.timestamp];
    for (const c of candidates) {
      const n = rtFiniteNumOrNull(c);
      if (n !== null && n > 0) {
        return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
      }
    }
    const iso = rec?.created_at || rec?.createdAt || rec?.recordedAt || '';
    if (typeof iso === 'string' && iso.trim()) {
      const parsed = Date.parse(iso.trim());
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return NaN;
  }

  function formatTableTime(rec, nowDate = new Date(), lang = 'zh-CN') {
    const rawTs = rtResolveTimestampMs(rec);
    if (!Number.isFinite(rawTs) || rawTs <= 0) {
      return { text: '—', fullText: '—', tooltip: '', isProvisional: false, ts: 0 };
    }
    const d = new Date(rawTs);
    const ymd = getLocalYmd(d);
    const todayYmd = getLocalYmd(nowDate);
    const hhmmss = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
    const mmddhhmm = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const isProv = Boolean(rec?.dateIsProvisional === true || rec?.dateSource === 'provisional');
    const base = ymd === todayYmd ? hhmmss : mmddhhmm;
    const text = isProv ? `≈${base}` : base;
    const fullText = `${ymd} ${hhmmss}`;
    const tooltip = isProv
      ? rtTranslate(lang, 'reqTable.provisionalTimeTip', { time: fullText })
      : fullText;
    return { text, fullText, tooltip, isProvisional: isProv, ts: rawTs };
  }

  function resolveModelDisplay(rec, options = {}) {
    const clean = (v) => {
      const s = String(v || '').trim();
      if (!s || s === 'unattributed' || /^model_placeholder_/i.test(s) || /^unknown$/i.test(s)) return '';
      return s;
    };
    const actual = clean(rec?.modelKey) || clean(rec?.modelExactId) || clean(rec?.model) || '—';

    let effort = clean(rec?.effort);
    if (!effort) {
      const probe = `${rec?.modelLabel || ''} ${rec?.model || ''} ${rec?.requestedModel || ''}`;
      const m = probe.match(/\b(xhigh|high|medium|low|minimal|max)\b/i);
      if (m) {
        const raw = m[1].toLowerCase();
        effort = raw === 'xhigh' ? 'XHigh' : (raw[0].toUpperCase() + raw.slice(1));
      }
    } else {
      const low = effort.toLowerCase();
      effort = low === 'xhigh' ? 'XHigh' : (low[0].toUpperCase() + low.slice(1));
    }

    const reqText = clean(rec?.requestedModel);
    let requestedDiffText = '';
    if (reqText && actual !== '—') {
      const normFn = typeof options.normalizeModelId === 'function' ? options.normalizeModelId : null;
      const stripEffort = (s) => String(s || '')
        .toLowerCase()
        .replace(/\((?:xhigh|high|medium|low|minimal|thinking|max)\)/gi, '')
        .replace(/[\s_]+/g, '-')
        .replace(/-(?:xhigh|high|medium|low|minimal|thinking|max)$/i, '')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
      const nReq = (normFn && normFn(reqText)) || stripEffort(reqText);
      const nAct = (normFn && normFn(actual)) || stripEffort(actual);
      if (nReq && nAct && nReq !== nAct) {
        requestedDiffText = reqText;
      }
    }

    return { actual, effort, requestedDiffText };
  }

  function computeRecordCostDetail(rec, options = {}) {
    const {
      netUncachedInput: inp,
      cacheRead,
      cacheWrite,
      hasCacheWrite,
      outputTokens: outp,
      thinkingTokens: thinking,
      totalTokens
    } = resolveNormalizedRequestTokens(rec);

    const calcFn = typeof options.calculateCost === 'function' ? options.calculateCost : null;
    let calc = null;
    if (calcFn) {
      try {
        calc = calcFn({
          ...rec,
          inputTokens: inp,
          uncachedInputTokens: inp,
          cacheCreationInputTokens: cacheWrite,
          cacheWriteTokens: cacheWrite,
          cacheReadTokens: cacheRead,
          cacheTokens: cacheRead,
          outputTokens: outp,
          thinkingTokens: thinking,
          totalTokens,
          inputIncludesCache: false,
          cacheCreationTokensIncluded: false,
          freshInputIncludesCacheWrite: false
        });
      } catch {
        calc = null;
      }
    }

    const tier = calc?.matchedTier || null;
    const calcCostNum = calc?.isPriced ? rtFiniteNumOrNull(calc.costUSD) : null;
    if (calcCostNum !== null) {
      const inputUnit = rtFiniteNumOrNull(tier?.inputPerMillion) ?? 0;
      const cacheWriteUnit = rtFiniteNumOrNull(tier?.cacheWritePerMillion) ?? inputUnit;
      const cacheUnit = rtFiniteNumOrNull(tier?.cacheReadPerMillion) ?? 0;
      const outputUnit = rtFiniteNumOrNull(tier?.outputPerMillion) ?? 0;
      const inputCost = rtFiniteNumOrNull(calc.inputCostUSD) ?? ((inp * inputUnit) / 1e6);
      const cacheWriteCost = rtFiniteNumOrNull(calc.cacheWriteCostUSD) ?? ((cacheWrite * cacheWriteUnit) / 1e6);
      const cacheCost = rtFiniteNumOrNull(calc.cacheReadCostUSD) ?? ((cacheRead * cacheUnit) / 1e6);
      const outputCost = rtFiniteNumOrNull(calc.outputCostUSD) ?? ((outp * outputUnit) / 1e6);
      const calcSaved = rtFiniteNumOrNull(calc.cacheSavingsUSD);
      const savedUSD = calcSaved !== null
        ? Math.max(0, calcSaved)
        : Math.max(0, (cacheRead * Math.max(0, inputUnit - cacheUnit)) / 1e6);
      return {
        isPriced: true,
        costUSD: Math.max(0, calcCostNum),
        savedUSD,
        inputUnit,
        cacheWriteUnit,
        cacheUnit,
        outputUnit,
        inputCost,
        cacheWriteCost,
        cacheCost,
        outputCost,
        inp,
        cacheRead,
        cacheWrite,
        hasCacheWrite,
        outp,
        thinking
      };
    }

    const recCostNum = rec?.isPriced ? rtFiniteNumOrNull(rec.costUSD) : null;
    if (recCostNum !== null) {
      const recSaved = rtFiniteNumOrNull(rec.cacheSavingsUSD);
      return {
        isPriced: true,
        costUSD: Math.max(0, recCostNum),
        savedUSD: recSaved !== null ? Math.max(0, recSaved) : 0,
        inputUnit: null,
        cacheWriteUnit: null,
        cacheUnit: null,
        outputUnit: null,
        inputCost: null,
        cacheWriteCost: null,
        cacheCost: null,
        outputCost: null,
        inp,
        cacheRead,
        cacheWrite,
        hasCacheWrite,
        outp,
        thinking
      };
    }

    return {
      isPriced: false,
      costUSD: null,
      savedUSD: 0,
      inputUnit: null,
      cacheWriteUnit: null,
      cacheUnit: null,
      outputUnit: null,
      inputCost: null,
      cacheWriteCost: null,
      cacheCost: null,
      outputCost: null,
      inp,
      cacheRead,
      cacheWrite,
      hasCacheWrite,
      outp,
      thinking
    };
  }

  function resolveCacheHitInfo(rec) {
    const { cacheRead, totalInput: totalIn } = resolveNormalizedRequestTokens(rec);
    if (totalIn <= 0) {
      return { known: false, pct: null, text: '—', tone: 'none', isZero: false };
    }
    const rawPct = Math.max(0, Math.min(100, (cacheRead / totalIn) * 100));
    const rounded = Math.round(rawPct);
    const isZero = rawPct <= 0.0001;
    let tone = 'red';
    if (rawPct >= 80) tone = 'green';
    else if (rawPct >= 30) tone = 'yellow';
    return {
      known: true,
      pct: rawPct,
      text: isZero ? '0%' : `${rounded}%`,
      tone,
      isZero
    };
  }

  function resolveSpeedPair(rec, options = {}) {
    const unifiedFn = typeof options.resolveUnifiedSpeed === 'function' ? options.resolveUnifiedSpeed : null;
    let e2e = null;
    let stream = null;
    if (unifiedFn) {
      try {
        e2e = unifiedFn(rec, { mode: 'e2e', decimals: 1, source: 'requests_table', logAnomaly: false });
        stream = unifiedFn(rec, { mode: 'streaming', decimals: 1, source: 'requests_table', logAnomaly: false });
      } catch { }
    }
    const formatUnified = (res, fallbackVal) => {
      const spLang = options.lang || 'zh-CN';
      if (res && typeof res === 'object') {
        if (res.isAnomaly) return { valid: false, tps: null, text: '—', tooltip: res.hoverHint || rtTranslate(spLang, 'reqTable.shortDurTip'), isAnomaly: true };
        if (res.valid && Number.isFinite(Number(res.tps)) && Number(res.tps) > 0) {
          const val = Number(Number(res.tps).toFixed(1));
          return { valid: true, tps: val, text: `${val} tok/s`, tooltip: res.hoverHint || '', isAnomaly: false };
        }
        return { valid: false, tps: null, text: '—', tooltip: res.hoverHint || '', isAnomaly: false };
      }
      if (fallbackVal != null && Number.isFinite(Number(fallbackVal)) && Number(fallbackVal) > 0 && Number(fallbackVal) <= 500) {
        const val = Number(Number(fallbackVal).toFixed(1));
        return { valid: true, tps: val, text: `${val} tok/s`, tooltip: '', isAnomaly: false };
      }
      return { valid: false, tps: null, text: '—', tooltip: '', isAnomaly: false };
    };

    const outp = Math.max(0, Number(rec?.outputTokens ?? 0) || 0);
    const dur = Number(rec?.durationSec);
    const sDur = Number(rec?.streamingSec);
    const fallbackE2e = (outp > 0 && Number.isFinite(dur) && dur >= 0.25) ? (outp / dur) : null;
    const fallbackStream = (outp > 0 && Number.isFinite(sDur) && sDur >= 0.25) ? (outp / sDur) : null;
    return {
      e2e: formatUnified(e2e, fallbackE2e),
      streaming: formatUnified(stream, fallbackStream)
    };
  }

  function resolveRecordStatus(rec, lang = 'zh-CN') {
    const out = String(rec?.outcomeStatus || '').toLowerCase();
    const isStreaming = rec?.status === 'streaming' || out === 'streaming';
    if (isStreaming) return { isError: false, isStreaming: true, label: rtTranslate(lang, 'reqTable.statusStreaming'), cls: 'is-streaming' };
    if (!rec?.error && (!out || out === 'success' || out === 'final')) {
      return { isError: false, isStreaming: false, label: rtTranslate(lang, 'reqTable.filterSuccess'), cls: 'is-ok' };
    }
    return { isError: true, isStreaming: false, label: rtTranslate(lang, 'reqTable.filterError'), cls: 'is-err' };
  }

  function getRecordKey(rec, idx = 0) {
    if (!rec) return `row_${idx}`;
    return String(rec.callId || `${resolveRecordSource(rec)}:${rec.cascadeId || ''}:${rec.stepIndex ?? ''}:${rec.timestamp || idx}`);
  }

  function rtHashInt(hash, num) {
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

  function rtHashStr(hash, str) {
    let h = hash >>> 0;
    if (str == null || str === '') {
      h ^= 1;
      return Math.imul(h, 16777619) >>> 0;
    }
    const s = String(str);
    const len = s.length;
    h ^= len;
    h = Math.imul(h, 16777619) >>> 0;
    if (len <= 64) {
      for (let i = 0; i < len; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      return h;
    }
    for (let i = 0; i < 40; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    for (let i = len - 24; i < len; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h;
  }

  const REQUESTS_TABLE_CSS = `
    :host {
      display: block !important;
      position: static !important;
      width: 100% !important;
      min-width: 0 !important;
      box-sizing: border-box;
      font-family: inherit;
      color: var(--ag-text-primary, #e8e8ed);
    }
    *, *::before, *::after {
      box-sizing: border-box;
    }
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-button { display: none !important; width: 0 !important; height: 0 !important; }
    ::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
    ::-webkit-scrollbar-thumb { background: rgba(160, 160, 175, 0.26); border-radius: 999px; }
    ::-webkit-scrollbar-thumb:hover { background: rgba(160, 160, 175, 0.44); }
    .rt-root {
      display: flex;
      flex-direction: column;
      gap: 10px;
      width: 100%;
      min-width: 0;
      font-family: inherit;
      color: var(--rt-fg, #e8e8ed);
      --rt-fg: var(--ag-host-fg, var(--ag-text-primary, #e8e8ed));
      --rt-muted: var(--ag-host-fg-secondary, var(--ag-text-secondary, #9a9aa6));
      --rt-sub: var(--ag-host-fg-muted, var(--ag-text-muted, #7a7a88));
      --rt-border: var(--ag-host-border, rgba(255, 255, 255, 0.08));
      --rt-border-strong: color-mix(in srgb, var(--rt-fg) 18%, transparent);
      --rt-surface: var(--ag-panel-card, color-mix(in srgb, var(--rt-fg) 3%, transparent));
      --rt-surface-head: var(--ag-panel-surface, var(--ag-host-card, #19191d));
      --rt-surface-hover: color-mix(in srgb, var(--rt-fg) 5%, transparent);
      --rt-surface-expanded: var(--ag-panel-inset, color-mix(in srgb, var(--rt-fg) 4%, transparent));
      --rt-btn-bg: var(--ag-panel-surface, color-mix(in srgb, var(--rt-fg) 5%, transparent));
      --rt-btn-hover: color-mix(in srgb, var(--rt-fg) 10%, transparent);
      --rt-btn-active: color-mix(in srgb, var(--rt-fg) 15%, transparent);
      --rt-pill-active-bg: color-mix(in srgb, var(--rt-fg) 14%, transparent);
      --rt-pill-active-fg: var(--ag-host-fg, #ffffff);
      --rt-green: var(--ag-viz-status-ok, #86C994);
      --rt-yellow: var(--ag-viz-status-warn, #E2B266);
      --rt-red: var(--ag-viz-status-error, #F08A8A);
      --rt-accent: var(--ag-viz-fresh-strong, #8DB0F5);
      --rt-tag-bg: color-mix(in srgb, var(--rt-fg) 7%, transparent);
      --rt-tag-fg: var(--ag-host-fg-secondary, #E4E4E7);
      --rt-toast-bg: var(--ag-panel-elevated, var(--ag-host-card, #232329));
      --rt-toast-ok: var(--ag-viz-status-ok, #86C994);
      --rt-toast-err: var(--ag-viz-status-error, #F08A8A);
    }
    :host([data-theme="light"]:not([data-panel-tone="dark"])) .rt-root,
    :host([data-panel-tone="light"]) .rt-root,
    .rt-root[data-theme="light"]:not([data-panel-tone="dark"]) {
      --rt-fg: var(--ag-host-fg, var(--ag-text-primary, #111827));
      --rt-muted: var(--ag-host-fg-secondary, var(--ag-text-secondary, #4B5563));
      --rt-sub: var(--ag-host-fg-muted, var(--ag-text-muted, #6B7280));
      --rt-border: var(--ag-host-border, rgba(24, 24, 27, 0.09));
      --rt-border-strong: color-mix(in srgb, var(--rt-fg) 18%, transparent);
      --rt-surface: var(--ag-panel-card, #FCFCFD);
      --rt-surface-head: var(--ag-panel-surface, var(--ag-host-card, #F2F2F4));
      --rt-surface-hover: color-mix(in srgb, var(--rt-fg) 4%, transparent);
      --rt-surface-expanded: var(--ag-panel-inset, #F8F8FA);
      --rt-btn-bg: var(--ag-panel-surface, rgba(24, 24, 27, 0.04));
      --rt-btn-hover: color-mix(in srgb, var(--rt-fg) 8%, transparent);
      --rt-btn-active: color-mix(in srgb, var(--rt-fg) 12%, transparent);
      --rt-pill-active-bg: var(--ag-host-fg, #18181b);
      --rt-pill-active-fg: var(--ag-custom-panel-bg, var(--ag-host-bg, #ffffff));
      --rt-green: var(--ag-viz-status-ok, #2F7A40);
      --rt-yellow: var(--ag-viz-status-warn, #946014);
      --rt-red: var(--ag-viz-status-error, #C53030);
      --rt-accent: var(--ag-viz-fresh-strong, #3B6FD8);
      --rt-tag-bg: color-mix(in srgb, var(--rt-fg) 7%, var(--rt-surface));
      --rt-tag-fg: var(--ag-host-fg-secondary, #334155);
      --rt-toast-bg: var(--ag-panel-elevated, var(--ag-host-card, #FCFCFD));
      --rt-toast-ok: var(--ag-viz-status-ok, #2F7A40);
      --rt-toast-err: var(--ag-viz-status-error, #C53030);
    }
    @media (prefers-reduced-motion: reduce) {
      .rt-root * { transition: none !important; animation: none !important; }
    }
    .rt-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .rt-summary {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 12px;
      color: var(--rt-muted);
      font-variant-numeric: tabular-nums;
      min-width: 0;
    }
    .rt-summary strong {
      color: var(--rt-fg);
      font-weight: 450;
    }
    .rt-summary-dot {
      opacity: 0.45;
    }
    .rt-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      flex-shrink: 0;
    }
    .rt-seg {
      display: inline-flex;
      align-items: center;
      padding: 2px;
      border-radius: 8px;
      border: 1px solid var(--rt-border);
      background: var(--rt-btn-bg);
      gap: 2px;
    }
    .rt-seg-btn {
      height: 22px;
      padding: 0 9px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--rt-muted);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 400;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }
    .rt-seg-btn:hover {
      color: var(--rt-fg);
    }
    .rt-seg-btn[aria-pressed="true"],
    .rt-seg-btn.is-active {
      background: var(--rt-pill-active-bg);
      color: var(--rt-pill-active-fg);
    }
    .rt-sort-slot {
      position: relative;
      display: inline-flex;
      align-items: center;
      z-index: 25;
    }
    .rt-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 26px;
      padding: 0 10px;
      border-radius: 7px;
      border: 1px solid var(--rt-border-strong);
      background: var(--rt-btn-bg);
      color: var(--rt-fg);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 400;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 120ms ease, border-color 120ms ease, opacity 120ms ease;
    }
    .rt-btn:hover:not(:disabled) {
      background: var(--rt-btn-hover);
    }
    .rt-btn:active:not(:disabled) {
      background: var(--rt-btn-active);
    }
    .rt-btn:disabled {
      opacity: 0.58;
      cursor: not-allowed;
    }
    .rt-btn-icon {
      width: 28px;
      padding: 0;
    }
    .rt-export-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      z-index: 26;
    }
    .rt-export-caret {
      width: 10px;
      height: 10px;
      opacity: 0.72;
      transition: transform 140ms ease;
    }
    .rt-btn[aria-expanded="true"] .rt-export-caret {
      transform: rotate(180deg);
    }
    .rt-export-menu {
      position: absolute;
      top: calc(100% + 5px);
      right: 0;
      min-width: 132px;
      padding: 4px;
      border-radius: 10px;
      border: 1px solid var(--rt-border-strong);
      background: var(--rt-toast-bg);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.36);
      display: flex;
      flex-direction: column;
      gap: 2px;
      z-index: 85;
    }
    .rt-export-menu[hidden] {
      display: none !important;
    }
    .rt-export-opt {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      min-height: 28px;
      padding: 4px 10px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--rt-fg);
      font-family: inherit;
      font-size: 12px;
      text-align: left;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 110ms ease;
    }
    .rt-export-opt:hover,
    .rt-export-opt:focus-visible {
      background: var(--rt-btn-hover);
      outline: none;
    }
    .rt-refresh-svg {
      width: 13px;
      height: 13px;
      display: block;
    }
    .rt-refresh-svg.is-spinning {
      animation: rtSpin 0.75s linear infinite;
    }
    @keyframes rtSpin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    .rt-toast-bar {
      display: none;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid var(--rt-border-strong);
      background: var(--rt-toast-bg);
      font-size: 12px;
      line-height: 1.35;
      color: var(--rt-fg);
    }
    .rt-toast-bar.is-visible {
      display: flex;
    }
    .rt-toast-bar.is-ok {
      border-color: color-mix(in srgb, var(--ag-viz-status-ok, #2F7A40) 35%, transparent);
      color: var(--rt-toast-ok);
    }
    .rt-toast-bar.is-err {
      border-color: color-mix(in srgb, var(--ag-viz-status-error, #C53030) 40%, transparent);
      color: var(--rt-toast-err);
    }
    .rt-table-scroll {
      position: relative;
      width: 100%;
      max-height: 580px;
      overflow-y: auto;
      overflow-x: hidden;
      border-radius: 10px;
      border: 1px solid var(--rt-border);
      background: var(--rt-surface);
    }
    .rt-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-family: inherit;
      font-size: 12px;
      line-height: 1.3;
    }
    .rt-table thead th {
      position: sticky;
      top: 0;
      z-index: 4;
      height: 34px;
      padding: 0 8px;
      background: var(--rt-surface-head);
      color: var(--rt-muted);
      font-size: 11px;
      font-weight: 400;
      text-align: left;
      border-bottom: 1px solid var(--rt-border);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .rt-table thead th.is-num,
    .rt-table tbody td.is-num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .rt-table thead th[data-col="time"] { width: 10%; }
    .rt-table thead th[data-col="session"] { width: 15%; }
    .rt-table thead th[data-col="model"] { width: 16%; }
    .rt-table thead th[data-col="account"] { width: 9%; }
    .rt-table thead th[data-col="input"] { width: 12%; }
    .rt-table thead th[data-col="cacheHit"] { width: 10%; }
    .rt-table thead th[data-col="output"] { width: 7%; }
    .rt-table thead th[data-col="cost"] { width: 8%; }
    .rt-table thead th[data-col="duration"] { width: 13%; }

    .rt-root[data-hide-account="1"] [data-col="account"] { display: none; }
    .rt-root[data-hide-session="1"] [data-col="session"] { display: none; }
    .rt-root[data-hide-output="1"] [data-col="output"] { display: none; }
    .rt-root[data-hide-cost="1"] [data-col="cost"] { display: none; }

    .rt-root[data-hide-account="1"]:not([data-hide-session="1"]) thead th[data-col="time"] { width: 11%; }
    .rt-root[data-hide-account="1"]:not([data-hide-session="1"]) thead th[data-col="session"] { width: 17%; }
    .rt-root[data-hide-account="1"]:not([data-hide-session="1"]) thead th[data-col="model"] { width: 19%; }
    .rt-root[data-hide-account="1"]:not([data-hide-session="1"]) thead th[data-col="input"] { width: 14%; }
    .rt-root[data-hide-account="1"]:not([data-hide-session="1"]) thead th[data-col="cacheHit"] { width: 11%; }
    .rt-root[data-hide-account="1"]:not([data-hide-session="1"]) thead th[data-col="output"] { width: 7%; }
    .rt-root[data-hide-account="1"]:not([data-hide-session="1"]) thead th[data-col="cost"] { width: 9%; }
    .rt-root[data-hide-account="1"]:not([data-hide-session="1"]) thead th[data-col="duration"] { width: 12%; }

    .rt-root[data-hide-session="1"]:not([data-hide-output="1"]) thead th[data-col="time"] { width: 13%; }
    .rt-root[data-hide-session="1"]:not([data-hide-output="1"]) thead th[data-col="model"] { width: 22%; }
    .rt-root[data-hide-session="1"]:not([data-hide-output="1"]) thead th[data-col="input"] { width: 17%; }
    .rt-root[data-hide-session="1"]:not([data-hide-output="1"]) thead th[data-col="cacheHit"] { width: 13%; }
    .rt-root[data-hide-session="1"]:not([data-hide-output="1"]) thead th[data-col="output"] { width: 9%; }
    .rt-root[data-hide-session="1"]:not([data-hide-output="1"]) thead th[data-col="cost"] { width: 10%; }
    .rt-root[data-hide-session="1"]:not([data-hide-output="1"]) thead th[data-col="duration"] { width: 16%; }

    .rt-root[data-hide-output="1"]:not([data-hide-cost="1"]) thead th[data-col="time"] { width: 14%; }
    .rt-root[data-hide-output="1"]:not([data-hide-cost="1"]) thead th[data-col="model"] { width: 24%; }
    .rt-root[data-hide-output="1"]:not([data-hide-cost="1"]) thead th[data-col="input"] { width: 19%; }
    .rt-root[data-hide-output="1"]:not([data-hide-cost="1"]) thead th[data-col="cacheHit"] { width: 15%; }
    .rt-root[data-hide-output="1"]:not([data-hide-cost="1"]) thead th[data-col="cost"] { width: 11%; }
    .rt-root[data-hide-output="1"]:not([data-hide-cost="1"]) thead th[data-col="duration"] { width: 17%; }

    .rt-root[data-hide-cost="1"] thead th[data-col="time"] { width: 16%; }
    .rt-root[data-hide-cost="1"] thead th[data-col="model"] { width: 25%; }
    .rt-root[data-hide-cost="1"] thead th[data-col="input"] { width: 22%; }
    .rt-root[data-hide-cost="1"] thead th[data-col="cacheHit"] { width: 16%; }
    .rt-root[data-hide-cost="1"] thead th[data-col="duration"] { width: 21%; }

    .rt-row {
      cursor: pointer;
      transition: background-color 110ms ease;
    }
    .rt-table[data-rt-large="true"] .rt-row {
      content-visibility: auto;
      contain-intrinsic-size: 42px;
    }
    .rt-vspacer td {
      padding: 0 !important;
      border: 0 !important;
      background: transparent !important;
      pointer-events: none;
    }
    .rt-row td {
      height: 42px;
      padding: 5px 8px;
      border-bottom: 1px solid var(--rt-border);
      vertical-align: middle;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: inherit;
    }
    .rt-row:hover td {
      background: var(--rt-surface-hover);
    }
    .rt-row.is-expanded td {
      background: var(--rt-surface-expanded);
      border-bottom-color: transparent;
    }
    .rt-row.is-cache-zero td:first-child {
      box-shadow: inset 3px 0 0 var(--rt-red);
    }
    .rt-row.is-error td:first-child {
      color: var(--rt-red);
    }
    .rt-time-cell {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-variant-numeric: tabular-nums;
      max-width: 100%;
    }
    .rt-tag {
      display: inline-flex;
      align-items: center;
      padding: 1px 5px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 400;
      line-height: 1.3;
      background: var(--rt-tag-bg);
      color: var(--rt-tag-fg);
      flex-shrink: 0;
    }
    .rt-tag-cli {
      background: var(--ag-viz-fresh-tint, rgba(91, 141, 239, 0.12));
      color: var(--rt-accent);
    }
    .rt-tag-ide {
      background: color-mix(in srgb, var(--rt-green) 14%, transparent);
      color: var(--rt-green);
    }
    .rt-session-link {
      display: inline-block;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      background: none;
      border: none;
      padding: 0;
      margin: 0;
      color: var(--rt-fg);
      font-family: inherit;
      font-size: 12px;
      text-align: left;
      cursor: pointer;
    }
    .rt-session-link:hover {
      color: var(--rt-accent);
      text-decoration: underline;
    }
    .rt-cell-stack {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }
    .rt-cell-stack.is-right {
      align-items: flex-end;
    }
    .rt-cell-main {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--rt-fg);
    }
    .rt-cell-main-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .rt-cell-sub {
      font-size: 10.5px;
      color: var(--rt-sub);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 100%;
      font-variant-numeric: tabular-nums;
    }
    .rt-muted {
      color: var(--rt-sub);
    }
    .rt-cost-val {
      color: var(--rt-green);
      font-weight: 400;
    }
    .rt-cost-val.is-unpriced {
      color: var(--rt-sub);
      font-weight: 400;
    }
    .rt-cache-cell {
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
      gap: 6px;
      width: 100%;
    }
    .rt-cache-bar {
      display: block;
      width: 36px;
      height: 5px;
      border-radius: 999px;
      background: var(--rt-border-strong);
      overflow: hidden;
      flex-shrink: 0;
    }
    .rt-cache-fill {
      display: block;
      height: 100%;
      border-radius: 999px;
    }
    .rt-cache-fill.is-green { background: var(--rt-green); }
    .rt-cache-fill.is-yellow { background: var(--rt-yellow); }
    .rt-cache-fill.is-red { background: var(--rt-red); }
    .rt-cache-pct {
      min-width: 30px;
      text-align: right;
      font-variant-numeric: tabular-nums;
      font-weight: 400;
    }
    .rt-cache-pct.is-green { color: var(--rt-green); }
    .rt-cache-pct.is-yellow { color: var(--rt-yellow); }
    .rt-cache-pct.is-red { color: var(--rt-red); }

    .rt-detail-row td {
      padding: 10px 14px 12px;
      background: var(--rt-surface-expanded);
      border-bottom: 1px solid var(--rt-border-strong);
      white-space: normal;
      cursor: default;
    }
    .rt-detail-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 10px 16px;
      font-size: 11.5px;
    }
    .rt-detail-section {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--rt-border);
      background: var(--rt-surface);
      min-width: 0;
    }
    .rt-detail-title {
      font-size: 11px;
      font-weight: 450;
      color: var(--rt-muted);
      margin-bottom: 2px;
    }
    .rt-detail-kv {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    .rt-detail-k {
      color: var(--rt-sub);
      flex-shrink: 0;
    }
    .rt-detail-v {
      color: var(--rt-fg);
      font-variant-numeric: tabular-nums;
      text-align: right;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    .rt-detail-id-wrap {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      max-width: 100%;
      min-width: 0;
    }
    .rt-copy-btn {
      padding: 1px 6px;
      border-radius: 4px;
      border: 1px solid var(--rt-border-strong);
      background: var(--rt-btn-bg);
      color: var(--rt-fg);
      font-family: inherit;
      font-size: 10.5px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .rt-copy-btn:hover {
      background: var(--rt-btn-hover);
    }
    .rt-detail-err {
      margin-top: 4px;
      padding: 6px 8px;
      border-radius: 6px;
      background: var(--ag-viz-status-error-tint, #FDECEC);
      border: 1px solid color-mix(in srgb, var(--ag-viz-status-error, #C53030) 30%, transparent);
      color: var(--rt-red);
      font-size: 11px;
      word-break: break-all;
      white-space: pre-wrap;
    }
    .rt-detail-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px solid var(--rt-border);
      flex-wrap: wrap;
    }
    .rt-status-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11.5px;
      font-weight: 400;
    }
    .rt-status-pill.is-ok { color: var(--rt-green); }
    .rt-status-pill.is-err { color: var(--rt-red); }
    .rt-status-pill.is-streaming { color: var(--rt-accent); }
    .rt-empty {
      padding: 36px 16px;
      text-align: center;
      color: var(--rt-sub);
      font-size: 12.5px;
    }
    .rt-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      font-size: 11px;
      color: var(--rt-sub);
      font-variant-numeric: tabular-nums;
      padding: 0 2px;
    }
  `;

  function createRequestsTable(container, options = {}) {
    if (!container) return null;
    const doc = options.document || container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    if (!doc) return null;

    const sortMod = options.sortDropdownMod
      || (typeof rootScope !== 'undefined' ? rootScope.AGReqSortDropdown : null)
      || (typeof window !== 'undefined' ? window.AGReqSortDropdown : null);

    const state = {
      statusFilter: options.initialStatusFilter || 'all',
      sortBy: options.initialSortBy || 'time_desc',
      sourceFilter: normalizeSourceFilter(options.source),
      accountScope: options.accountScope || 'all',
      expandedCallId: null,
      loadedCount: PAGE_STEP,
      scrollTop: 0,
      width: Number(options.initialWidth) || 0,
      hiddenCols: [],
      refreshBusy: false,
      pricingSyncBusy: false,
      exportBusy: false,
      exportMenuOpen: false,
      lang: options.lang || 'zh-CN',
      theme: options.theme || 'dark',
      maxRows: Math.min(MAX_RECORDS, Math.max(1, Number(options.maxRows) || MAX_RECORDS)),
      virtualize: options.virtualize === true,
      pendingRenderOnVisible: false,
      disposed: false
    };

    let toastTimer = null;
    const copyResetTimers = new Set();
    let toastState = null;
    let latestRecords = [];
    let latestRenderedRows = [];
    let latestVisibleKeys = [];
    let latestRenderedMetaSig = '';
    let latestPricingSig = '';
    let latestRowCount = 0;
    let latestTotalMatchCount = 0;
    let latestRenderSig = '';
    let latestVirtualRangeKey = '';
    let filterSortCache = { sig: '', result: null };
    const rowNodeCache = new Map();
    const renderedRecordMap = new Map();
    let activeExpandedTr = null;
    let activeDetailTr = null;
    const perfStats = {
      sortCount: 0,
      sortCacheHits: 0,
      domRebuildCount: 0,
      renderSkipCount: 0,
      hiddenSkipCount: 0,
      incrementalPrependCount: 0,
      rowReuseCount: 0,
      rowCreateCount: 0,
      inPlacePatchCount: 0,
      largeListOptimized: false,
      virtualWindowActive: false,
      virtualWindowRange: [0, 0]
    };

    const hostEl = doc.createElement('div');
    hostEl.className = 'ag-requests-table-host';
    hostEl.setAttribute('data-ag-requests-table', 'true');
    hostEl.setAttribute('data-theme', state.theme);
    container.appendChild(hostEl);

    const shadow = typeof hostEl.attachShadow === 'function'
      ? hostEl.attachShadow({ mode: 'open' })
      : hostEl;

    const styleEl = doc.createElement('style');
    styleEl.textContent = REQUESTS_TABLE_CSS + (typeof AG_UI_FEEDBACK_CSS === 'string' ? ('\n' + AG_UI_FEEDBACK_CSS) : '');
    shadow.appendChild(styleEl);

    const rootEl = doc.createElement('div');
    rootEl.className = 'rt-root';
    rootEl.setAttribute('data-theme', state.theme);
    shadow.appendChild(rootEl);

    const toolbarEl = doc.createElement('div');
    toolbarEl.className = 'rt-toolbar';

    const summaryEl = doc.createElement('div');
    summaryEl.className = 'rt-summary';
    summaryEl.setAttribute('data-rt-summary', 'true');

    const actionsEl = doc.createElement('div');
    actionsEl.className = 'rt-actions';

    const rtT = (key, vars = null) => rtTranslate(state.lang, key, vars);
    const rtIsSecondClickToggleDismissEnabled = () => {
      try {
        const ls = win?.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
        return !ls || ls.getItem('ag_second_click_toggle_dismiss_enabled') !== 'false';
      } catch {
        return true;
      }
    };

    const filterSeg = doc.createElement('div');
    filterSeg.className = 'rt-seg';
    filterSeg.setAttribute('role', 'group');
    filterSeg.setAttribute('aria-label', rtT('reqTable.filterAria'));
    const FILTER_KEYS = [
      ['all', 'reqTable.filterAll'],
      ['success', 'reqTable.filterSuccess'],
      ['error', 'reqTable.filterError']
    ];
    const filterBtns = {};
    for (const [fk, i18nKey] of FILTER_KEYS) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'rt-seg-btn';
      btn.setAttribute('data-rt-filter', fk);
      btn.setAttribute('aria-pressed', state.statusFilter === fk ? 'true' : 'false');
      btn.textContent = rtT(i18nKey);
      btn.addEventListener('click', () => {
        const nextFk = (fk !== 'all' && state.statusFilter === fk && rtIsSecondClickToggleDismissEnabled())
          ? 'all'
          : fk;
        if (state.statusFilter === nextFk) return;
        state.statusFilter = nextFk;
        state.loadedCount = PAGE_STEP;
        syncFilterButtons();
        render({ reuseSortCache: true });
      });
      filterBtns[fk] = btn;
      filterSeg.appendChild(btn);
    }
    if (typeof ensureUiFeedbackStyles === 'function') ensureUiFeedbackStyles(shadow);
    const attachRtGlider = (typeof attachMagneticSegmentedGlider === 'function' && attachMagneticSegmentedGlider)
      || globalThis?.attachMagneticSegmentedGlider
      || null;
    if (attachRtGlider) attachRtGlider(filterSeg, '.rt-seg-btn');

    const sortSlot = doc.createElement('div');
    sortSlot.className = 'rt-sort-slot';
    sortSlot.setAttribute('data-rt-sort-slot', 'true');

    let sortCtrl = null;
    if (sortMod && typeof sortMod.createReqSortDropdownController === 'function') {
      sortCtrl = sortMod.createReqSortDropdownController({
        document: doc,
        lang: state.lang,
        initialSort: state.sortBy,
        options: EXTENDED_SORT_OPTIONS,
        onChange: (nextSort) => {
          if (state.sortBy === nextSort) return;
          state.sortBy = nextSort;
          render({ reuseSortCache: true });
        }
      });
      sortCtrl.mount(sortSlot, shadow);
    }

    const syncPriceBtn = doc.createElement('button');
    syncPriceBtn.type = 'button';
    syncPriceBtn.className = 'rt-btn';
    syncPriceBtn.setAttribute('data-rt-action', 'sync-pricing');
    syncPriceBtn.textContent = rtT('reqTable.syncPrice');

    const exportWrap = doc.createElement('div');
    exportWrap.className = 'rt-export-wrap';
    exportWrap.setAttribute('data-rt-export-wrap', 'true');

    const exportBtn = doc.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'rt-btn';
    exportBtn.setAttribute('data-rt-action', 'export');
    exportBtn.setAttribute('aria-haspopup', 'menu');
    exportBtn.setAttribute('aria-expanded', 'false');
    const exportBtnLabel = doc.createElement('span');
    exportBtnLabel.textContent = rtT('reqTable.export');
    const exportCaret = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    exportCaret.setAttribute('viewBox', '0 0 12 12');
    exportCaret.setAttribute('fill', 'none');
    exportCaret.setAttribute('stroke', 'currentColor');
    exportCaret.setAttribute('stroke-width', '1.6');
    exportCaret.setAttribute('stroke-linecap', 'round');
    exportCaret.setAttribute('stroke-linejoin', 'round');
    exportCaret.setAttribute('class', 'rt-export-caret');
    exportCaret.setAttribute('aria-hidden', 'true');
    const exportCaretPath = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    exportCaretPath.setAttribute('d', 'M3 4.5 6 7.5 9 4.5');
    exportCaret.appendChild(exportCaretPath);
    exportBtn.appendChild(exportBtnLabel);
    exportBtn.appendChild(exportCaret);

    const exportMenu = doc.createElement('div');
    exportMenu.className = 'rt-export-menu';
    exportMenu.setAttribute('role', 'menu');
    exportMenu.setAttribute('data-rt-export-menu', 'true');
    exportMenu.hidden = true;

    const exportCsvBtn = doc.createElement('button');
    exportCsvBtn.type = 'button';
    exportCsvBtn.className = 'rt-export-opt';
    exportCsvBtn.setAttribute('role', 'menuitem');
    exportCsvBtn.setAttribute('data-rt-export', 'csv');
    exportCsvBtn.textContent = rtT('reqTable.exportCsv');

    const exportJsonBtn = doc.createElement('button');
    exportJsonBtn.type = 'button';
    exportJsonBtn.className = 'rt-export-opt';
    exportJsonBtn.setAttribute('role', 'menuitem');
    exportJsonBtn.setAttribute('data-rt-export', 'json');
    exportJsonBtn.textContent = rtT('reqTable.exportJson');

    exportMenu.appendChild(exportCsvBtn);
    exportMenu.appendChild(exportJsonBtn);
    exportWrap.appendChild(exportBtn);
    exportWrap.appendChild(exportMenu);

    const refreshBtn = doc.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'rt-btn rt-btn-icon';
    refreshBtn.setAttribute('data-rt-action', 'refresh');
    refreshBtn.setAttribute('data-ag-refresh-spin', 'true');
    refreshBtn.setAttribute('aria-label', rtT('reqTable.refresh'));
    refreshBtn.title = rtT('reqTable.refresh');
    const refreshSvg = createRefreshSvg(doc);
    refreshBtn.appendChild(refreshSvg);

    actionsEl.appendChild(filterSeg);
    actionsEl.appendChild(sortSlot);
    actionsEl.appendChild(syncPriceBtn);
    actionsEl.appendChild(exportWrap);
    actionsEl.appendChild(refreshBtn);

    toolbarEl.appendChild(summaryEl);
    toolbarEl.appendChild(actionsEl);
    rootEl.appendChild(toolbarEl);

    const toastEl = doc.createElement('div');
    toastEl.className = 'rt-toast-bar';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    toastEl.setAttribute('data-rt-toast', 'true');
    rootEl.appendChild(toastEl);

    const scrollWrap = doc.createElement('div');
    scrollWrap.className = 'rt-table-scroll';
    scrollWrap.setAttribute('data-rt-scroll', 'true');

    const tableEl = doc.createElement('table');
    tableEl.className = 'rt-table';

    const theadEl = doc.createElement('thead');
    const headTr = doc.createElement('tr');
    const COLUMNS = [
      { key: 'time', i18nKey: 'reqTable.colTime', num: false },
      { key: 'session', i18nKey: 'reqTable.colSession', num: false },
      { key: 'model', i18nKey: 'reqTable.colModel', num: false },
      { key: 'account', i18nKey: 'reqTable.colAccount', num: false },
      { key: 'input', i18nKey: 'reqTable.colInput', num: true },
      { key: 'cacheHit', i18nKey: 'reqTable.colCacheHit', num: true },
      { key: 'output', i18nKey: 'reqTable.colOutput', num: true },
      { key: 'cost', i18nKey: 'reqTable.colCost', num: true },
      { key: 'duration', i18nKey: 'reqTable.colDuration', num: true }
    ];
    const colHeadEls = {};
    for (const col of COLUMNS) {
      const th = doc.createElement('th');
      th.setAttribute('data-col', col.key);
      if (col.num) th.className = 'is-num';
      th.textContent = rtT(col.i18nKey);
      colHeadEls[col.key] = th;
      headTr.appendChild(th);
    }
    theadEl.appendChild(headTr);
    tableEl.appendChild(theadEl);

    const tbodyEl = doc.createElement('tbody');
    tbodyEl.setAttribute('data-rt-tbody', 'true');
    tableEl.appendChild(tbodyEl);

    const emptyEl = doc.createElement('div');
    emptyEl.className = 'rt-empty';
    emptyEl.setAttribute('data-rt-empty', 'true');
    emptyEl.style.display = 'none';
    emptyEl.textContent = rtT('reqTable.emptyFiltered');

    function applyStaticLang() {
      const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
      const isRtl = g && typeof g.__AG_IS_RTL_PANEL_LANG__ === 'function' ? g.__AG_IS_RTL_PANEL_LANG__(state.lang) : false;
      rootEl.setAttribute('dir', isRtl ? 'rtl' : 'ltr');
      filterSeg.setAttribute('aria-label', rtT('reqTable.filterAria'));
      for (const [fk, i18nKey] of FILTER_KEYS) {
        if (filterBtns[fk]) filterBtns[fk].textContent = rtT(i18nKey);
      }
      if (!state.pricingSyncBusy) syncPriceBtn.textContent = rtT('reqTable.syncPrice');
      else syncPriceBtn.textContent = rtT('reqTable.syncing');
      exportBtnLabel.textContent = state.exportBusy ? rtT('reqTable.exporting') : rtT('reqTable.export');
      exportCsvBtn.textContent = rtT('reqTable.exportCsv');
      exportJsonBtn.textContent = rtT('reqTable.exportJson');
      refreshBtn.setAttribute('aria-label', rtT('reqTable.refresh'));
      refreshBtn.title = rtT('reqTable.refresh');
      for (const col of COLUMNS) {
        if (colHeadEls[col.key]) colHeadEls[col.key].textContent = rtT(col.i18nKey);
      }
      emptyEl.textContent = rtT('reqTable.emptyFiltered');
    }

    scrollWrap.appendChild(tableEl);
    scrollWrap.appendChild(emptyEl);
    rootEl.appendChild(scrollWrap);

    const footerEl = doc.createElement('div');
    footerEl.className = 'rt-footer';
    const pagerInfoEl = doc.createElement('span');
    pagerInfoEl.setAttribute('data-rt-pager', 'true');
    const pricingFootEl = doc.createElement('span');
    pricingFootEl.setAttribute('data-rt-pricing-footer', 'true');
    footerEl.appendChild(pagerInfoEl);
    footerEl.appendChild(pricingFootEl);
    rootEl.appendChild(footerEl);

    function createRefreshSvg(documentObj) {
      const NS = 'http://www.w3.org/2000/svg';
      const svg = documentObj.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.6');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('class', 'rt-refresh-svg');
      svg.setAttribute('aria-hidden', 'true');
      const p1 = documentObj.createElementNS(NS, 'path');
      p1.setAttribute('d', 'M13.5 8a5.5 5.5 0 1 1-1.35-3.6');
      const p2 = documentObj.createElementNS(NS, 'path');
      p2.setAttribute('d', 'M13.5 2.5v2.8h-2.8');
      svg.appendChild(p1);
      svg.appendChild(p2);
      return svg;
    }

    function showToast(kind, text) {
      if (state.disposed) return;
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      toastState = { kind, text: String(text || '') };
      toastEl.textContent = toastState.text;
      toastEl.className = `rt-toast-bar is-visible${kind === 'ok' ? ' is-ok' : (kind === 'err' ? ' is-err' : '')}`;
      toastTimer = setTimeout(() => {
        toastTimer = null;
        toastState = null;
        if (!state.disposed) {
          toastEl.className = 'rt-toast-bar';
          toastEl.textContent = '';
        }
      }, TOAST_TTL_MS);
    }

    function applyResponsiveWidth(widthPx) {
      const w = Number(widthPx);
      if (Number.isFinite(w) && w > 0) state.width = w;
      const hidden = computeResponsiveHiddenCols(state.width);
      const prevKey = state.hiddenCols.join(',');
      const nextKey = hidden.join(',');
      state.hiddenCols = hidden;
      for (const colKey of HIDDEN_COL_ORDER) {
        if (hidden.includes(colKey)) rootEl.setAttribute(`data-hide-${colKey}`, '1');
        else rootEl.removeAttribute(`data-hide-${colKey}`);
      }
      if (prevKey !== nextKey) {
        const nextColSpan = String(Math.max(1, COLUMNS.length - hidden.length));
        if (state.expandedCallId) {
          const detailTd = tbodyEl.querySelector('tr.rt-detail-row td');
          if (detailTd) detailTd.setAttribute('colspan', nextColSpan);
        }
        const spacerTds = tbodyEl.querySelectorAll ? Array.from(tbodyEl.querySelectorAll('tr.rt-vspacer td')) : [];
        for (const sTd of spacerTds) {
          sTd.setAttribute('colspan', nextColSpan);
        }
      }
      return hidden;
    }

    function measureWidth(allowDomRead = true) {
      const extW = typeof options.getResponsiveWidth === 'function' ? Number(options.getResponsiveWidth() || 0) : 0;
      if (extW > 0) {
        applyResponsiveWidth(extW);
        return;
      }
      if (!allowDomRead && resizeObserver && state.width > 0) return;
      const rectW = typeof hostEl.getBoundingClientRect === 'function' ? Number(hostEl.getBoundingClientRect().width || 0) : 0;
      const w = rectW || Number(hostEl.clientWidth || 0) || Number(container.clientWidth || 0) || state.width;
      if (w > 0) applyResponsiveWidth(w);
    }

    let lastObservedZeroSize = false;
    let hasMeasuredNonZero = false;

    function isTableHiddenOrZeroSize() {
      if (doc.hidden === true || doc.visibilityState === 'hidden') return true;
      let cur = hostEl;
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
      if (resizeObserver && hasMeasuredNonZero && !lastObservedZeroSize && !state.pendingRenderOnVisible) {
        return false;
      }
      if (typeof hostEl.getBoundingClientRect === 'function') {
        const rect = hostEl.getBoundingClientRect();
        if (rect) {
          if (Number(rect.width) <= 0 && Number(rect.height) <= 0) {
            lastObservedZeroSize = true;
            return true;
          }
          lastObservedZeroSize = false;
          hasMeasuredNonZero = true;
        }
      }
      if (typeof container.getBoundingClientRect === 'function') {
        const cRect = container.getBoundingClientRect();
        if (cRect) {
          if (Number(cRect.width) <= 0 && Number(cRect.height) <= 0) {
            lastObservedZeroSize = true;
            return true;
          }
          lastObservedZeroSize = false;
          hasMeasuredNonZero = true;
        }
      }
      return false;
    }

    function flushPendingRenderIfVisible() {
      if (state.disposed || !state.pendingRenderOnVisible) return;
      if (isTableHiddenOrZeroSize()) return;
      state.pendingRenderOnVisible = false;
      render({ force: true, preserveScroll: true, skipHiddenCheck: true });
    }

    function onVisibilityChange() {
      if (state.disposed) return;
      if (doc.hidden === true || doc.visibilityState === 'hidden') return;
      flushPendingRenderIfVisible();
    }
    doc.addEventListener?.('visibilitychange', onVisibilityChange);

    let resizeObserver = null;
    const RO = (win && win.ResizeObserver) || (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);
    if (typeof RO === 'function') {
      try {
        resizeObserver = new RO((entries) => {
          if (state.disposed) return;
          const extW = typeof options.getResponsiveWidth === 'function' ? Number(options.getResponsiveWidth() || 0) : 0;
          const rawW = entries?.[0]?.contentRect?.width;
          const rawH = entries?.[0]?.contentRect?.height;
          const entryW = Number(rawW || 0);
          const entryH = Number(rawH || 0);
          if (rawW !== undefined || rawH !== undefined) {
            if (entryW <= 0 && entryH <= 0) {
              lastObservedZeroSize = true;
            } else {
              lastObservedZeroSize = false;
              hasMeasuredNonZero = true;
            }
          }
          if (extW > 0) applyResponsiveWidth(extW);
          else if (entryW > 0) applyResponsiveWidth(entryW);
          else measureWidth(true);
          if (state.pendingRenderOnVisible && (entryW > 0 || entryH > 0 || !isTableHiddenOrZeroSize())) {
            state.pendingRenderOnVisible = false;
            render({ force: true, preserveScroll: true, skipHiddenCheck: true });
          }
        });
        resizeObserver.observe(hostEl);
      } catch { }
    }
    measureWidth(true);

    function getAccountInfo(rec) {
      if (typeof options.resolveAccount === 'function') {
        const res = options.resolveAccount(rec);
        if (res && (res.masked || res.email)) {
          const email = String(res.email || '').trim();
          const masked = String(res.masked || (email ? maskAccountEmail(email) : '—')).trim() || '—';
          return { masked, email };
        }
      }
      const rawEmail = String(rec?.accountEmail || rec?.email || '').trim();
      if (rawEmail) return { masked: maskAccountEmail(rawEmail), email: rawEmail };
      return { masked: '—', email: '' };
    }

    function getSessionTitle(rec) {
      const direct = String(rec?.sessionTitle || rec?.title || '').trim();
      if (direct) return direct;
      if (rec?.cascadeId && typeof options.getSessionTitle === 'function') {
        const t = String(options.getSessionTitle(rec.cascadeId) || '').trim();
        if (t) return t;
      }
      if (rec?.cascadeId) return `#${String(rec.cascadeId).slice(0, 8)}`;
      return '—';
    }

    function getPricingCatalogMeta() {
      const cat = typeof options.getPricingCatalog === 'function' ? options.getPricingCatalog() : null;
      const sources = Array.isArray(cat?.sources) && cat.sources.length
        ? cat.sources.join(' + ')
        : (cat?.source || rtT('reqTable.builtinPricing'));
      const updatedText = formatPricingUpdatedShort(cat?.updatedAt, state.lang);
      const sig = `${cat?.updatedAt || ''}|${cat?.modelCount || 0}|${cat?.customCount || 0}|${sources}`;
      return { sources, updatedText, sig, raw: cat };
    }

    function getRawRecords() {
      if (typeof options.getRecords === 'function') {
        const arr = options.getRecords();
        return Array.isArray(arr) ? arr : [];
      }
      return Array.isArray(latestRecords) ? latestRecords : [];
    }

    function computeRecordsSignature(records) {
      if (!Array.isArray(records) || records.length === 0) return '0';
      const len = records.length;
      let h = 2166136261;
      let tokSum = 0;
      let firstKey = '';
      let lastKey = '';
      let firstTs = 0;
      let lastTs = 0;
      for (let i = 0; i < len; i++) {
        const r = records[i];
        if (!r || typeof r !== 'object') {
          h = Math.imul(h ^ -1, 16777619) >>> 0;
          continue;
        }
        const keyPart = r.callId || r.cascadeId || '';
        const ts = Number(r.timestamp ?? r.tsMs ?? r.timestampMs ?? 0) || 0;
        const inp = Number(r.inputTokens ?? r.input_tokens ?? 0) || 0;
        const cr = Number(r.cacheReadTokens ?? r.cache_read_tokens ?? r.cacheTokens ?? 0) || 0;
        const cw = Number(r.cacheCreationInputTokens ?? r.cache_creation_input_tokens ?? r.cache_creation_tokens ?? r.cacheWriteTokens ?? r.cacheWriteInputTokens ?? r.cacheCreationTokens ?? r.cacheWrite ?? 0) || 0;
        const out = Number(r.outputTokens ?? r.output_tokens ?? 0) || 0;
        const think = Number(r.thinkingTokens ?? r.thinking_tokens ?? 0) || 0;
        tokSum += inp + cr + cw + out;
        if (i === 0) {
          firstKey = String(keyPart || i);
          firstTs = ts;
        }
        if (i === len - 1) {
          lastKey = String(keyPart || i);
          lastTs = ts;
        }
        if (keyPart) {
          const ks = String(keyPart);
          const kl = ks.length;
          h = Math.imul(h ^ kl ^ ks.charCodeAt(0) ^ (ks.charCodeAt(kl - 1) << 8), 16777619) >>> 0;
        }
        const src = r.source;
        if (src) h = Math.imul(h ^ src.charCodeAt(0) ^ (src.length << 8), 16777619) >>> 0;
        const st = r.status;
        if (st) h = Math.imul(h ^ st.charCodeAt(0) ^ (st.charCodeAt(st.length - 1) << 8), 16777619) >>> 0;
        const ost = r.outcomeStatus;
        if (ost) h = Math.imul(h ^ ost.charCodeAt(0) ^ (ost.charCodeAt(ost.length - 1) << 8), 16777619) >>> 0;
        const flags = (r.inputIncludesCache ? 1 : 0) | (r.freshInputIncludesCacheWrite ? 2 : 0) | (r.isPriced ? 4 : 0) | (r.cacheCreationTokensIncluded === true ? 8 : 0);
        const ccNum = typeof r.cacheCreationTokensIncluded === 'number' ? (r.cacheCreationTokensIncluded | 0) : 0;
        const uncached = r.uncachedInputTokens != null ? ((Number(r.uncachedInputTokens) || 0) | 0) : -1;
        const dur = Math.round((Number(r.durationSec) || 0) * 1000) | 0;
        const ttft = Math.round((Number(r.ttftSec) || 0) * 1000) | 0;
        const cost = r.costUSD != null ? (Math.round(Number(r.costUSD) * 100000) | 0) : -1;
        h = Math.imul(h ^ ((r.stepIndex || 0) | 0), 16777619) >>> 0;
        h = Math.imul(h ^ (ts | 0), 16777619) >>> 0;
        h = Math.imul(h ^ (inp | 0) ^ ((cr | 0) << 1), 16777619) >>> 0;
        h = Math.imul(h ^ (cw | 0) ^ ((out | 0) << 1) ^ (think | 0), 16777619) >>> 0;
        h = Math.imul(h ^ uncached ^ flags ^ ccNum, 16777619) >>> 0;
        h = Math.imul(h ^ dur ^ (ttft << 1) ^ cost, 16777619) >>> 0;
        const err = r.error;
        if (err) {
          const es = String(err);
          h = Math.imul(h ^ es.length ^ es.charCodeAt(0) ^ (es.charCodeAt(es.length - 1) << 8), 16777619) >>> 0;
        }
        const mk = r.modelKey || r.model;
        if (mk) {
          const ms = String(mk);
          h = Math.imul(h ^ ms.length ^ ms.charCodeAt(0) ^ (ms.charCodeAt(ms.length - 1) << 8), 16777619) >>> 0;
        }
        const ttl = r.sessionTitle;
        if (ttl) {
          const tls = String(ttl);
          h = Math.imul(h ^ tls.length ^ tls.charCodeAt(0) ^ (tls.charCodeAt(tls.length - 1) << 8), 16777619) >>> 0;
        }
        const ask = r.accountScopeKey;
        if (ask) {
          const as = String(ask);
          h = Math.imul(h ^ as.length ^ as.charCodeAt(0) ^ (as.charCodeAt(as.length - 1) << 8), 16777619) >>> 0;
        }
      }
      return `${len}|${firstKey}|${lastKey}|${firstTs}|${lastTs}|${Math.round(tokSum)}|${h.toString(36)}`;
    }

    function filterAndSort(records, cacheSig = '', allowCache = true) {
      if (allowCache && cacheSig && filterSortCache.sig === cacheSig && filterSortCache.result) {
        perfStats.sortCacheHits += 1;
        return filterSortCache.result;
      }
      perfStats.sortCount += 1;
      const srcFilter = normalizeSourceFilter(state.sourceFilter);
      const acctScope = state.accountScope || 'all';
      const stFilter = state.statusFilter || 'all';

      const acctScopeNorm = String(acctScope || '').trim().toLowerCase();
      const scoped = records.filter((rec) => {
        if (!rec || typeof rec !== 'object') return false;
        const rSrc = resolveRecordSource(rec);
        if (srcFilter !== 'all' && rSrc !== srcFilter) return false;
        const recScopeNorm = String(rec.accountScopeKey || '').trim().toLowerCase();
        if (acctScopeNorm === 'unattributed') {
          if (recScopeNorm) return false;
        } else if (acctScopeNorm && acctScopeNorm !== 'all') {
          if (recScopeNorm !== acctScopeNorm) return false;
        }
        return true;
      });

      const statusFiltered = scoped.filter((rec) => {
        if (stFilter === 'all') return true;
        const st = resolveRecordStatus(rec, state.lang);
        if (stFilter === 'success') return !st.isError;
        if (stFilter === 'error') return st.isError;
        return true;
      });

      const costCache = new Map();
      const getCachedCost = (r) => {
        if (!costCache.has(r)) costCache.set(r, computeRecordCostDetail(r, options));
        return costCache.get(r);
      };

      const sortOpts = {
        resolveTotalTokens: (r) => {
          const c = getCachedCost(r);
          return c.inp + c.cacheWrite + c.cacheRead + c.outp;
        },
        resolveCost: (r) => getCachedCost(r).costUSD ?? 0,
        resolveSpeed: (r) => {
          const sp = resolveSpeedPair(r, { ...options, lang: state.lang });
          return sp.e2e.valid ? { e2eSortValue: sp.e2e.tps, endToEndTps: sp.e2e.tps, hasValidE2e: true } : { hasValidE2e: false, unavailable: true };
        }
      };

      let totalTokens = 0;
      let totalInputAll = 0;
      let totalCacheReadAll = 0;
      let totalCost = 0;
      let totalSaved = 0;
      for (const rec of statusFiltered) {
        const c = getCachedCost(rec);
        totalTokens += (c.inp + c.cacheWrite + c.cacheRead + c.outp);
        totalInputAll += (c.inp + c.cacheWrite + c.cacheRead);
        totalCacheReadAll += c.cacheRead;
        if (c.isPriced && c.costUSD != null) totalCost += c.costUSD;
        totalSaved += c.savedUSD || 0;
      }

      let sorted;
      if (state.sortBy === 'cache_hit_asc') {
        const hitCache = new Map();
        const getHitPct = (r) => {
          if (!hitCache.has(r)) hitCache.set(r, resolveCacheHitInfo(r).pct);
          return hitCache.get(r);
        };
        const isInFlight = (r) => Boolean(r?.isInFlight || r?.status === 'streaming' || r?.status === 'queued' || r?.status === 'pending');
        const getTs = (r) => {
          const t = rtResolveTimestampMs(r);
          return Number.isFinite(t) ? t : 0;
        };
        sorted = statusFiltered.slice().sort((a, b) => {
          const fa = isInFlight(a) ? 1 : 0;
          const fb = isInFlight(b) ? 1 : 0;
          if (fa !== fb) return fb - fa;
          const ca = getHitPct(a);
          const cb = getHitPct(b);
          const va = ca !== null && Number.isFinite(ca);
          const vb = cb !== null && Number.isFinite(cb);
          if (va !== vb) return va ? -1 : 1;
          if (va && vb && Math.abs(ca - cb) > 1e-6) return ca - cb;
          return getTs(b) - getTs(a);
        });
      } else {
        sorted = (sortMod && typeof sortMod.sortRequestRecords === 'function')
          ? sortMod.sortRequestRecords(statusFiltered, state.sortBy, sortOpts)
          : statusFiltered.slice();
      }

      const summaryStats = {
        count: sorted.length,
        totalTokens,
        totalInputAll,
        totalCacheReadAll,
        totalCost,
        totalSaved
      };

      const topRows = sorted.slice(0, state.maxRows);
      const boundedCostCache = new Map();
      for (let i = 0; i < topRows.length; i++) {
        const rec = topRows[i];
        boundedCostCache.set(rec, getCachedCost(rec));
      }
      costCache.clear();

      const out = {
        rows: topRows,
        totalMatchCount: sorted.length,
        summaryStats,
        costCache: boundedCostCache
      };
      if (cacheSig) {
        filterSortCache = { sig: cacheSig, result: out };
      }
      return out;
    }

    function renderSummary(rows, costCache, totalMatchCount = null, summaryStats = null) {
      let count = totalMatchCount != null ? totalMatchCount : rows.length;
      let totalTokens = 0;
      let totalInputAll = 0;
      let totalCacheReadAll = 0;
      let totalCost = 0;
      let totalSaved = 0;

      if (summaryStats && typeof summaryStats === 'object') {
        count = totalMatchCount != null ? totalMatchCount : (summaryStats.count ?? rows.length);
        totalTokens = summaryStats.totalTokens || 0;
        totalInputAll = summaryStats.totalInputAll || 0;
        totalCacheReadAll = summaryStats.totalCacheReadAll || 0;
        totalCost = summaryStats.totalCost || 0;
        totalSaved = summaryStats.totalSaved || 0;
      } else {
        for (const rec of rows) {
          const c = costCache.get(rec) || computeRecordCostDetail(rec, options);
          totalTokens += (c.inp + c.cacheWrite + c.cacheRead + c.outp);
          totalInputAll += (c.inp + c.cacheWrite + c.cacheRead);
          totalCacheReadAll += c.cacheRead;
          if (c.isPriced && c.costUSD != null) totalCost += c.costUSD;
          totalSaved += c.savedUSD || 0;
        }
      }

      const avgHitText = totalInputAll > 0 ? `${Math.round((totalCacheReadAll / totalInputAll) * 100)}%` : '—';
      summaryEl.replaceChildren();
      const items = [
        [rtT('reqTable.summaryCount', { n: count }), true],
        [rtT('reqTable.summaryTotalTok', { val: formatCompactTokens(totalTokens) }), false],
        [rtT('reqTable.summaryAvgHit', { val: avgHitText }), false],
        [rtT('reqTable.summaryTotalCost', { val: formatUsd3(totalCost) }), false],
        [rtT('reqTable.summaryCacheSaved', { val: formatUsd3(totalSaved) }), false]
      ];
      items.forEach(([txt, strong], idx) => {
        if (idx > 0) {
          const dot = doc.createElement('span');
          dot.className = 'rt-summary-dot';
          dot.textContent = '·';
          summaryEl.appendChild(dot);
        }
        const node = doc.createElement(strong ? 'strong' : 'span');
        node.textContent = txt;
        summaryEl.appendChild(node);
      });
    }

    function buildDetailRow(rec, costDetail, speedPair, timeInfo, acctInfo, pricingMeta) {
      const tr = doc.createElement('tr');
      tr.className = 'rt-detail-row';
      tr.setAttribute('data-rt-detail-for', getRecordKey(rec));

      const td = doc.createElement('td');
      td.setAttribute('colspan', String(Math.max(1, COLUMNS.length - state.hiddenCols.length)));

      const grid = doc.createElement('div');
      grid.className = 'rt-detail-grid';

      const makeSection = (title) => {
        const sec = doc.createElement('div');
        sec.className = 'rt-detail-section';
        const h = doc.createElement('div');
        h.className = 'rt-detail-title';
        h.textContent = title;
        sec.appendChild(h);
        return sec;
      };
      const addKv = (sec, key, val, titleAttr = '') => {
        const row = doc.createElement('div');
        row.className = 'rt-detail-kv';
        const k = doc.createElement('span');
        k.className = 'rt-detail-k';
        k.textContent = key;
        const v = doc.createElement('span');
        v.className = 'rt-detail-v';
        v.textContent = val;
        if (titleAttr) v.title = titleAttr;
        row.appendChild(k);
        row.appendChild(v);
        sec.appendChild(row);
        return v;
      };

      const secBase = makeSection(rtT('reqTable.secInfo'));
      const idRow = doc.createElement('div');
      idRow.className = 'rt-detail-kv';
      const idK = doc.createElement('span');
      idK.className = 'rt-detail-k';
      idK.textContent = rtT('turnHover.reqId');
      const idWrap = doc.createElement('span');
      idWrap.className = 'rt-detail-id-wrap';
      const reqIdStr = String(rec?.callId || '—');
      const idVal = doc.createElement('span');
      idVal.className = 'rt-detail-v';
      idVal.textContent = reqIdStr;
      idVal.title = reqIdStr;
      idWrap.appendChild(idVal);
      if (reqIdStr !== '—') {
        const copyBtn = doc.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'rt-copy-btn';
        copyBtn.setAttribute('data-rt-copy-id', reqIdStr);
        copyBtn.textContent = rtT('reqTable.copy');
        idWrap.appendChild(copyBtn);
      }
      idRow.appendChild(idK);
      idRow.appendChild(idWrap);
      secBase.appendChild(idRow);

      addKv(secBase, rtT('reqTable.fullTime'), timeInfo.isProvisional ? `≈${timeInfo.fullText}` : timeInfo.fullText, timeInfo.tooltip);
      const recSource = resolveRecordSource(rec);
      const recSourceLabel = recSource === 'cli' ? 'CLI' : (recSource === 'ide' ? 'IDE' : rtT('reqTable.sourceDesktop'));
      addKv(secBase, rtT('reqTable.source'), recSourceLabel);
      addKv(secBase, rtT('reqTable.colAccount'), acctInfo.masked, acctInfo.email || acctInfo.masked);
      addKv(secBase, rtT('reqTable.colSession'), getSessionTitle(rec), getSessionTitle(rec));
      grid.appendChild(secBase);

      const secTok = makeSection(rtT('reqTable.secTokens'));
      addKv(secTok, rtT('reqTable.newInput'), formatExactInt(costDetail.inp));
      addKv(secTok, rtT('turnHover.cacheRead'), formatExactInt(costDetail.cacheRead));
      addKv(secTok, rtT('reqTable.cacheWrite'), costDetail.hasCacheWrite ? formatExactInt(costDetail.cacheWrite) : '—');
      addKv(secTok, rtT('reqTable.colOutput'), formatExactInt(costDetail.outp));
      if (costDetail.thinking > 0) {
        addKv(secTok, rtT('reqTable.thinking'), formatExactInt(costDetail.thinking));
      }
      grid.appendChild(secTok);

      const secTime = makeSection(rtT('reqTable.secTiming'));
      addKv(secTime, rtT('reqTable.ttft'), formatDurationShort(rec?.ttftSec, state.lang));
      addKv(secTime, rtT('reqTable.streamDur'), formatDurationShort(rec?.streamingSec, state.lang));
      addKv(secTime, rtT('reqTable.totalDur'), formatDurationShort(rec?.durationSec, state.lang));
      addKv(secTime, rtT('reqTable.streamSpeed'), speedPair.streaming.text, speedPair.streaming.tooltip);
      addKv(secTime, rtT('reqTable.e2eSpeed'), speedPair.e2e.text, speedPair.e2e.tooltip);
      grid.appendChild(secTime);

      const secCost = makeSection(rtT('reqTable.secCost'));
      addKv(
        secCost,
        rtT('reqTable.newInput'),
        costDetail.isPriced && costDetail.inputUnit != null
          ? `${formatUsdUnit(costDetail.inputUnit)} · ${formatUsd3(costDetail.inputCost)}`
          : '—'
      );
      if (costDetail.hasCacheWrite && costDetail.cacheWrite > 0) {
        addKv(
          secCost,
          rtT('reqTable.cacheWrite'),
          costDetail.isPriced && costDetail.cacheWriteUnit != null
            ? `${formatUsdUnit(costDetail.cacheWriteUnit)} · ${formatUsd3(costDetail.cacheWriteCost)}`
            : '—'
        );
      }
      addKv(
        secCost,
        rtT('turnHover.cacheRead'),
        costDetail.isPriced && costDetail.cacheUnit != null
          ? `${formatUsdUnit(costDetail.cacheUnit)} · ${formatUsd3(costDetail.cacheCost)}`
          : '—'
      );
      addKv(
        secCost,
        rtT('reqTable.colOutput'),
        costDetail.isPriced && costDetail.outputUnit != null
          ? `${formatUsdUnit(costDetail.outputUnit)} · ${formatUsd3(costDetail.outputCost)}`
          : '—'
      );
      addKv(secCost, rtT('reqTable.priceSource'), pricingMeta.sources);
      addKv(secCost, rtT('reqTable.priceUpdated'), pricingMeta.updatedText);
      grid.appendChild(secCost);

      td.appendChild(grid);

      const statusInfo = resolveRecordStatus(rec, state.lang);
      if (rec?.error) {
        const errBox = doc.createElement('div');
        errBox.className = 'rt-detail-err';
        errBox.setAttribute('data-rt-error-text', 'true');
        errBox.textContent = String(rec.error);
        td.appendChild(errBox);
      }

      const detailFooter = doc.createElement('div');
      detailFooter.className = 'rt-detail-footer';
      const statusPill = doc.createElement('span');
      statusPill.className = `rt-status-pill ${statusInfo.cls}`;
      statusPill.textContent = rtT('reqTable.statusPrefix', { label: statusInfo.label });
      detailFooter.appendChild(statusPill);

      if (rec?.cascadeId) {
        const jumpBtn = doc.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'rt-btn';
        jumpBtn.setAttribute('data-rt-jump-session', String(rec.cascadeId));
        jumpBtn.setAttribute('data-rt-session-title', getSessionTitle(rec));
        jumpBtn.textContent = rtT('reqTable.jumpSession');
        detailFooter.appendChild(jumpBtn);
      }

      td.appendChild(detailFooter);
      tr.appendChild(td);
      return tr;
    }

    let latestPricingMeta = null;
    let latestCostCache = new Map();
    let latestFilterSortSig = '';

    function findAncestorInTbody(startEl, pred) {
      let cur = startEl;
      while (cur && cur !== tbodyEl) {
        if (pred(cur)) return cur;
        cur = cur.parentNode || cur.parentElement || null;
      }
      return null;
    }

    function handleCopyBtnClick(copyBtn) {
      const reqIdStr = copyBtn.getAttribute?.('data-rt-copy-id') || '';
      if (!reqIdStr) return;
      const doCopy = typeof options.copyText === 'function'
        ? () => options.copyText(reqIdStr)
        : () => (win?.navigator?.clipboard?.writeText ? win.navigator.clipboard.writeText(reqIdStr) : Promise.resolve());
      Promise.resolve(doCopy()).then(() => {
        copyBtn.textContent = rtT('reqTable.copied');
        if (copyBtn._rtCopyTimer) {
          clearTimeout(copyBtn._rtCopyTimer);
          copyResetTimers.delete(copyBtn._rtCopyTimer);
          copyBtn._rtCopyTimer = null;
        }
        const copyBtnTimer = setTimeout(() => {
          copyResetTimers.delete(copyBtnTimer);
          if (copyBtn._rtCopyTimer === copyBtnTimer) copyBtn._rtCopyTimer = null;
          if (!state.disposed) copyBtn.textContent = rtT('reqTable.copy');
        }, 1500);
        copyBtn._rtCopyTimer = copyBtnTimer;
        copyResetTimers.add(copyBtnTimer);
      }).catch(() => { });
    }

    function onTbodyClick(ev) {
      if (state.disposed || !ev) return;
      const target = ev.target;
      if (!target) return;
      const copyBtn = findAncestorInTbody(target, (el) => el.getAttribute?.('data-rt-copy-id') != null);
      if (copyBtn) {
        ev.stopPropagation?.();
        handleCopyBtnClick(copyBtn);
        return;
      }
      const jumpBtn = findAncestorInTbody(target, (el) => el.getAttribute?.('data-rt-jump-session') != null);
      if (jumpBtn) {
        ev.stopPropagation?.();
        const cid = jumpBtn.getAttribute('data-rt-jump-session');
        if (cid && typeof options.onOpenSession === 'function') {
          options.onOpenSession({
            cascadeId: cid,
            sessionId: cid,
            title: jumpBtn.getAttribute('data-rt-session-title') || jumpBtn.title || ''
          });
        }
        return;
      }
      const sessLink = findAncestorInTbody(target, (el) => el.getAttribute?.('data-rt-session-link') != null);
      if (sessLink) {
        ev.stopPropagation?.();
        const cid = sessLink.getAttribute('data-rt-session-link');
        if (cid && typeof options.onOpenSession === 'function') {
          options.onOpenSession({
            cascadeId: cid,
            sessionId: cid,
            title: sessLink.title || sessLink.textContent || ''
          });
        }
        return;
      }
      const rowEl = findAncestorInTbody(target, (el) => el.getAttribute?.('data-rt-row-key') != null);
      if (rowEl) {
        const rowKey = rowEl.getAttribute('data-rt-row-key');
        const nextKey = state.expandedCallId === rowKey ? null : rowKey;
        toggleExpandedRowInPlace(nextKey);
      }
    }

    function onTbodyKeyDown(ev) {
      if (state.disposed || !ev || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const target = ev.target;
      if (!target) return;
      const rowEl = findAncestorInTbody(target, (el) => el.getAttribute?.('data-rt-row-key') != null);
      if (!rowEl) return;
      if (target !== rowEl) {
        const interactive = findAncestorInTbody(target, (el) => {
          if (el === rowEl) return false;
          const tg = String(el.tagName || '').toUpperCase();
          return tg === 'BUTTON' || tg === 'A' || tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT';
        });
        if (interactive) return;
      }
      ev.preventDefault?.();
      const rowKey = rowEl.getAttribute('data-rt-row-key');
      const nextKey = state.expandedCallId === rowKey ? null : rowKey;
      toggleExpandedRowInPlace(nextKey);
    }

    tbodyEl.addEventListener('click', onTbodyClick);
    tbodyEl.addEventListener('keydown', onTbodyKeyDown);

    function toggleExpandedRowInPlace(nextRowKey) {
      const targetKey = nextRowKey || null;
      const savedScrollTop = scrollWrap.scrollTop;
      state.expandedCallId = targetKey;

      if (activeDetailTr) {
        activeDetailTr.remove();
        activeDetailTr = null;
      } else {
        const oldDetails = tbodyEl.querySelectorAll ? Array.from(tbodyEl.querySelectorAll('tr.rt-detail-row')) : [];
        for (const oldDet of oldDetails) oldDet.remove();
      }
      if (activeExpandedTr) {
        activeExpandedTr.classList?.remove?.('is-expanded');
        activeExpandedTr.setAttribute?.('aria-expanded', 'false');
        activeExpandedTr = null;
      } else {
        const oldExpandedRows = tbodyEl.querySelectorAll ? Array.from(tbodyEl.querySelectorAll('tr.rt-row.is-expanded')) : [];
        for (const oldRow of oldExpandedRows) {
          oldRow.classList?.remove?.('is-expanded');
          oldRow.setAttribute?.('aria-expanded', 'false');
        }
      }

      let inserted = false;
      if (targetKey) {
        let targetTr = rowNodeCache.get(targetKey)?.tr || null;
        if (!targetTr || targetTr.parentNode !== tbodyEl) {
          const allDataRows = tbodyEl.querySelectorAll ? Array.from(tbodyEl.querySelectorAll('tr.rt-row')) : [];
          targetTr = allDataRows.find((r) => r.getAttribute?.('data-rt-row-key') === targetKey) || null;
        }
        let rec = renderedRecordMap.get(targetKey) || null;
        if (!rec) {
          const recIdx = latestVisibleKeys.indexOf(targetKey);
          rec = recIdx >= 0 ? latestRenderedRows[recIdx] : null;
        }
        if (targetTr && rec) {
          targetTr.classList?.add?.('is-expanded');
          targetTr.setAttribute?.('aria-expanded', 'true');
          const nowDate = new Date();
          const costDetail = latestCostCache.get(rec) || computeRecordCostDetail(rec, options);
          const timeInfo = formatTableTime(rec, nowDate, state.lang);
          const acctInfo = getAccountInfo(rec);
          const speedPair = resolveSpeedPair(rec, { ...options, lang: state.lang });
          const pricingMeta = latestPricingMeta || getPricingCatalogMeta();
          const detailTr = buildDetailRow(rec, costDetail, speedPair, timeInfo, acctInfo, pricingMeta);
          if (targetTr.nextSibling) tbodyEl.insertBefore(detailTr, targetTr.nextSibling);
          else tbodyEl.appendChild(detailTr);
          activeExpandedTr = targetTr;
          activeDetailTr = detailTr;
          inserted = true;
        }
      }

      if (targetKey && !inserted) {
        render({ force: true, preserveScroll: true, reuseSortCache: true });
        return;
      }

      latestRenderedMetaSig = `${state.lang}|${state.theme}|${state.statusFilter}|${state.sortBy}|${state.sourceFilter}|${state.accountScope}|${state.expandedCallId || ''}|${state.hiddenCols.join(',')}`;
      if (latestFilterSortSig) {
        latestRenderSig = `${latestFilterSortSig}\x1f${state.theme}\x1f${state.loadedCount}\x1f${state.expandedCallId || ''}\x1f${state.hiddenCols.join(',')}`;
      }
      if (scrollWrap.scrollTop !== savedScrollTop) scrollWrap.scrollTop = savedScrollTop;
      state.scrollTop = savedScrollTop;
    }

    function buildDataRow(rec, idx, costDetail, pricingMeta, nowDate) {
      const rowKey = getRecordKey(rec, idx);
      const tr = doc.createElement('tr');
      const cacheInfo = resolveCacheHitInfo(rec);
      const statusInfo = resolveRecordStatus(rec, state.lang);
      const isExpanded = state.expandedCallId === rowKey;
      tr.className = `rt-row${cacheInfo.isZero ? ' is-cache-zero' : ''}${statusInfo.isError ? ' is-error' : ''}${isExpanded ? ' is-expanded' : ''}`;
      tr.setAttribute('data-rt-row-key', rowKey);
      tr.setAttribute('tabindex', '0');
      tr.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');

      const timeInfo = formatTableTime(rec, nowDate, state.lang);
      const modelInfo = resolveModelDisplay(rec, options);
      const acctInfo = getAccountInfo(rec);
      const speedPair = resolveSpeedPair(rec, { ...options, lang: state.lang });
      const sessionTitle = getSessionTitle(rec);

      const tdTime = doc.createElement('td');
      tdTime.setAttribute('data-col', 'time');
      if (timeInfo.tooltip) tdTime.title = timeInfo.tooltip;
      const timeWrap = doc.createElement('span');
      timeWrap.className = 'rt-time-cell';
      const timeTxt = doc.createElement('span');
      timeTxt.textContent = timeInfo.text;
      timeWrap.appendChild(timeTxt);
      const recSource = resolveRecordSource(rec);
      if (recSource === 'cli' || recSource === 'ide') {
        const srcTag = doc.createElement('span');
        srcTag.className = `rt-tag rt-tag-${recSource}`;
        srcTag.textContent = recSource === 'cli' ? 'CLI' : 'IDE';
        timeWrap.appendChild(srcTag);
      }
      tdTime.appendChild(timeWrap);
      tr.appendChild(tdTime);

      const tdSession = doc.createElement('td');
      tdSession.setAttribute('data-col', 'session');
      if (rec?.cascadeId) {
        const link = doc.createElement('button');
        link.type = 'button';
        link.className = 'rt-session-link';
        link.setAttribute('data-rt-session-link', String(rec.cascadeId));
        link.textContent = sessionTitle;
        link.title = sessionTitle;
        tdSession.appendChild(link);
      } else {
        tdSession.className = 'rt-muted';
        tdSession.textContent = '—';
      }
      tr.appendChild(tdSession);

      const tdModel = doc.createElement('td');
      tdModel.setAttribute('data-col', 'model');
      const mStack = doc.createElement('div');
      mStack.className = 'rt-cell-stack';
      const mMain = doc.createElement('div');
      mMain.className = 'rt-cell-main';
      const mName = doc.createElement('span');
      mName.className = 'rt-cell-main-text';
      mName.textContent = modelInfo.actual;
      mName.title = modelInfo.actual;
      mMain.appendChild(mName);
      if (modelInfo.effort) {
        const effTag = doc.createElement('span');
        effTag.className = 'rt-tag';
        effTag.textContent = typeof formatEffortZh === 'function' ? formatEffortZh(modelInfo.effort) : modelInfo.effort;
        mMain.appendChild(effTag);
      }
      mStack.appendChild(mMain);
      if (modelInfo.requestedDiffText) {
        const mSub = doc.createElement('div');
        mSub.className = 'rt-cell-sub';
        const reqDiffLabel = rtT('reqTable.requestedDiff', { model: modelInfo.requestedDiffText });
        mSub.textContent = reqDiffLabel;
        mSub.title = reqDiffLabel;
        mStack.appendChild(mSub);
      }
      tdModel.appendChild(mStack);
      tr.appendChild(tdModel);

      const tdAccount = doc.createElement('td');
      tdAccount.setAttribute('data-col', 'account');
      tdAccount.className = acctInfo.masked === '—' ? 'rt-muted' : '';
      tdAccount.textContent = acctInfo.masked;
      if (acctInfo.email) tdAccount.title = acctInfo.email;
      tr.appendChild(tdAccount);

      const tdInput = doc.createElement('td');
      tdInput.setAttribute('data-col', 'input');
      tdInput.className = 'is-num';
      const totalIn = costDetail.inp + costDetail.cacheWrite + costDetail.cacheRead;
      const inStack = doc.createElement('div');
      inStack.className = 'rt-cell-stack is-right';
      const inMain = doc.createElement('div');
      inMain.className = 'rt-cell-main';
      inMain.textContent = formatCompactTokens(totalIn);
      const inSub = doc.createElement('div');
      inSub.className = 'rt-cell-sub';
      inSub.textContent = rtT('reqTable.inSub', { cache: formatCompactTokens(costDetail.cacheRead), inp: formatCompactTokens(costDetail.inp) });
      inStack.appendChild(inMain);
      inStack.appendChild(inSub);
      tdInput.appendChild(inStack);
      tr.appendChild(tdInput);

      const tdCache = doc.createElement('td');
      tdCache.setAttribute('data-col', 'cacheHit');
      tdCache.className = 'is-num';
      const cWrap = doc.createElement('div');
      cWrap.className = 'rt-cache-cell';
      if (cacheInfo.known) {
        const bar = doc.createElement('span');
        bar.className = 'rt-cache-bar';
        const fill = doc.createElement('span');
        fill.className = `rt-cache-fill is-${cacheInfo.tone}`;
        fill.style.width = `${Math.max(0, Math.min(100, cacheInfo.pct))}%`;
        bar.appendChild(fill);
        const pct = doc.createElement('span');
        pct.className = `rt-cache-pct is-${cacheInfo.tone}`;
        pct.textContent = cacheInfo.text;
        cWrap.appendChild(bar);
        cWrap.appendChild(pct);
      } else {
        const pct = doc.createElement('span');
        pct.className = 'rt-muted';
        pct.textContent = '—';
        cWrap.appendChild(pct);
      }
      tdCache.appendChild(cWrap);
      tr.appendChild(tdCache);

      const tdOutput = doc.createElement('td');
      tdOutput.setAttribute('data-col', 'output');
      tdOutput.className = 'is-num';
      tdOutput.textContent = formatCompactTokens(costDetail.outp);
      tr.appendChild(tdOutput);

      const tdCost = doc.createElement('td');
      tdCost.setAttribute('data-col', 'cost');
      tdCost.className = `is-num rt-cost-val${costDetail.isPriced ? '' : ' is-unpriced'}`;
      tdCost.textContent = costDetail.isPriced ? formatUsd3(costDetail.costUSD) : '—';
      tr.appendChild(tdCost);

      const tdDur = doc.createElement('td');
      tdDur.setAttribute('data-col', 'duration');
      tdDur.className = 'is-num';
      const durStack = doc.createElement('div');
      durStack.className = 'rt-cell-stack is-right';
      const durMain = doc.createElement('div');
      durMain.className = 'rt-cell-main';
      durMain.textContent = formatDurationShort(rec?.durationSec, state.lang);
      const durSub = doc.createElement('div');
      durSub.className = 'rt-cell-sub';
      durSub.textContent = rtT('reqTable.durSub', { ttft: formatDurationShort(rec?.ttftSec, state.lang), speed: speedPair.e2e.text });
      if (speedPair.e2e.tooltip) durSub.title = speedPair.e2e.tooltip;
      durStack.appendChild(durMain);
      durStack.appendChild(durSub);
      tdDur.appendChild(durStack);
      tr.appendChild(tdDur);

      const detailTr = isExpanded
        ? buildDetailRow(rec, costDetail, speedPair, timeInfo, acctInfo, pricingMeta)
        : null;

      return { tr, detailTr, rowKey };
    }

    function updateFooter(shownCount, displayCapCount, pricingMeta, totalMatchCount = displayCapCount) {
      const effectiveTotal = Number.isFinite(Number(totalMatchCount)) ? Number(totalMatchCount) : Number(displayCapCount || 0);
      if (effectiveTotal <= 0) {
        pagerInfoEl.textContent = rtT('reqTable.pagerEmpty');
      } else if (effectiveTotal > displayCapCount) {
        pagerInfoEl.textContent = rtT('reqTable.pagerRangeCapped', {
          shown: shownCount,
          total: effectiveTotal,
          cap: displayCapCount
        });
      } else {
        pagerInfoEl.textContent = rtT('reqTable.pagerRange', { shown: shownCount, total: effectiveTotal });
      }
      pricingFootEl.textContent = rtT('reqTable.pricingFoot', { updated: pricingMeta.updatedText, sources: pricingMeta.sources });
    }

    function syncFilterButtons() {
      for (const [fk, btn] of Object.entries(filterBtns)) {
        const active = state.statusFilter === fk;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.classList?.toggle?.('is-active', active);
      }
    }

    function computeRowRenderSignature(rec, costDetail, pricingMeta, todayYmd) {
      const ts = rtResolveTimestampMs(rec);
      const isProv = Boolean(rec?.dateIsProvisional === true || rec?.dateSource === 'provisional');
      const statusInfo = resolveRecordStatus(rec, state.lang);
      const acctInfo = getAccountInfo(rec);
      return [
        state.lang,
        state.theme,
        todayYmd,
        Number.isFinite(ts) ? ts : 0,
        isProv ? 1 : 0,
        resolveRecordSource(rec),
        rec?.cascadeId || '',
        getSessionTitle(rec),
        rec?.modelKey || rec?.modelExactId || rec?.model || '',
        rec?.effort || '',
        rec?.requestedModel || '',
        acctInfo.masked,
        costDetail.inp,
        costDetail.cacheWrite,
        costDetail.cacheRead,
        costDetail.outp,
        costDetail.isPriced ? (costDetail.costUSD == null ? '' : Number(costDetail.costUSD).toFixed(6)) : 'u',
        rec?.durationSec ?? '',
        rec?.ttftSec ?? '',
        rec?.streamingSec ?? '',
        rec?.cacheReadPct ?? '',
        statusInfo.cls,
        rec?.error || '',
        pricingMeta?.sig || ''
      ].join('|');
    }

    function acquireDataRow(rec, idx, costDetail, pricingMeta, nowDate, todayYmd) {
      const rowKey = getRecordKey(rec, idx);
      const rowSig = computeRowRenderSignature(rec, costDetail, pricingMeta, todayYmd);
      const isExpanded = state.expandedCallId === rowKey;
      const cached = rowNodeCache.get(rowKey);
      if (cached && cached.sig === rowSig && cached.tr) {
        const tr = cached.tr;
        tr.classList?.toggle?.('is-expanded', isExpanded);
        tr.setAttribute?.('aria-expanded', isExpanded ? 'true' : 'false');
        perfStats.rowReuseCount += 1;
        let detailTr = null;
        if (isExpanded) {
          const timeInfo = formatTableTime(rec, nowDate, state.lang);
          const acctInfo = getAccountInfo(rec);
          const speedPair = resolveSpeedPair(rec, { ...options, lang: state.lang });
          detailTr = buildDetailRow(rec, costDetail, speedPair, timeInfo, acctInfo, pricingMeta);
        }
        return { tr, detailTr, rowKey, reused: true, sig: rowSig };
      }
      const built = buildDataRow(rec, idx, costDetail, pricingMeta, nowDate);
      rowNodeCache.set(rowKey, { tr: built.tr, sig: rowSig });
      perfStats.rowCreateCount += 1;
      return { ...built, reused: false, sig: rowSig };
    }

    function pruneRowNodeCache(activeKeysSet) {
      const limit = Math.max(state.maxRows + 32, 332);
      if (rowNodeCache.size <= limit) return;
      for (const k of rowNodeCache.keys()) {
        if (!activeKeysSet.has(k)) {
          rowNodeCache.delete(k);
          if (rowNodeCache.size <= limit) break;
        }
      }
    }

    function buildVirtualSpacerRow(heightPx, cls) {
      const tr = doc.createElement('tr');
      tr.className = `rt-vspacer ${cls}`;
      tr.setAttribute('aria-hidden', 'true');
      const td = doc.createElement('td');
      td.setAttribute('colspan', String(Math.max(1, COLUMNS.length - state.hiddenCols.length)));
      td.style.height = `${Math.max(0, Math.round(heightPx))}px`;
      tr.appendChild(td);
      return tr;
    }

    function computeVirtualRange(totalCount, preReadViewportH = null, preReadScrollTop = null) {
      const viewportH = Math.max(240, Number(preReadViewportH != null ? preReadViewportH : (scrollWrap.clientHeight || 580)));
      const top = Math.max(0, Number(preReadScrollTop != null ? preReadScrollTop : (scrollWrap.scrollTop || 0)));
      const start = Math.max(0, Math.floor(top / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN);
      const visibleCnt = Math.ceil(viewportH / VIRTUAL_ROW_HEIGHT) + VIRTUAL_OVERSCAN * 2;
      const end = Math.min(totalCount, start + Math.max(visibleCnt, 24));
      return { start, end };
    }

    function syncRenderedRecordMap(visible, visibleKeys) {
      renderedRecordMap.clear();
      for (let i = 0; i < visible.length; i++) {
        renderedRecordMap.set(visibleKeys[i], visible[i]);
      }
    }

    function restoreScrollIfChanged(savedScrollTop) {
      if (scrollWrap.scrollTop !== savedScrollTop) scrollWrap.scrollTop = savedScrollTop;
      state.scrollTop = savedScrollTop;
    }

    function render(opts = {}) {
      if (state.disposed) return;
      if (!opts.force && !opts.skipHiddenCheck && isTableHiddenOrZeroSize()) {
        state.pendingRenderOnVisible = true;
        perfStats.hiddenSkipCount += 1;
        return;
      }
      state.pendingRenderOnVisible = false;

      const savedScrollTop = opts.preserveScroll !== false ? (scrollWrap.scrollTop || 0) : 0;
      const preReadViewportH = state.virtualize ? (scrollWrap.clientHeight || 580) : 580;

      const raw = getRawRecords();
      const pricingMeta = getPricingCatalogMeta();
      const recordsSig = computeRecordsSignature(raw);
      const filterSortSig = `${recordsSig}\x1f${state.sourceFilter}\x1f${state.accountScope}\x1f${state.statusFilter}\x1f${state.sortBy}\x1f${state.maxRows}\x1f${pricingMeta.sig}\x1f${state.lang}`;
      const metaSig = `${state.lang}|${state.theme}|${state.statusFilter}|${state.sortBy}|${state.sourceFilter}|${state.accountScope}|${state.expandedCallId || ''}|${state.hiddenCols.join(',')}`;
      const renderSig = `${filterSortSig}\x1f${state.theme}\x1f${state.loadedCount}\x1f${state.expandedCallId || ''}\x1f${state.hiddenCols.join(',')}`;

      if (!opts.force && !opts.virtualWindowRefresh && latestRenderSig && renderSig === latestRenderSig) {
        perfStats.renderSkipCount += 1;
        return;
      }

      syncFilterButtons();

      const allowSortCache = !opts.force || Boolean(opts.reuseSortCache);
      const { rows, totalMatchCount, summaryStats, costCache } = filterAndSort(raw, filterSortSig, allowSortCache);
      latestRenderedRows = rows;
      latestCostCache = costCache;
      latestPricingMeta = pricingMeta;
      latestFilterSortSig = filterSortSig;
      latestRowCount = rows.length;
      latestTotalMatchCount = totalMatchCount;
      syncExportButtonState();

      renderSummary(rows, costCache, totalMatchCount, summaryStats);

      const shownCount = Math.min(rows.length, Math.min(state.maxRows, state.loadedCount));
      const visible = rows.slice(0, shownCount);
      const visibleKeys = visible.map((r, i) => getRecordKey(r, i));

      const isLargeList = visible.length > LARGE_LIST_ROW_THRESHOLD;
      perfStats.largeListOptimized = isLargeList;
      if (isLargeList) tableEl.setAttribute('data-rt-large', 'true');
      else tableEl.removeAttribute('data-rt-large');

      updateFooter(shownCount, rows.length, pricingMeta, totalMatchCount);

      if (!visible.length) {
        if (state.refreshBusy && latestVisibleKeys.length > 0 && tbodyEl.children && tbodyEl.children.length > 0) {
          return;
        }
        tbodyEl.replaceChildren();
        renderedRecordMap.clear();
        activeExpandedTr = null;
        activeDetailTr = null;
        emptyEl.style.display = 'block';
        latestVisibleKeys = [];
        latestRenderedMetaSig = metaSig;
        latestPricingSig = pricingMeta.sig;
        latestRenderSig = renderSig;
        latestVirtualRangeKey = '';
        perfStats.virtualWindowActive = false;
        perfStats.virtualWindowRange = [0, 0];
        perfStats.domRebuildCount += 1;
        return;
      }
      emptyEl.style.display = 'none';
      syncRenderedRecordMap(visible, visibleKeys);

      const nowDate = new Date();
      const todayYmd = getLocalYmd(nowDate);
      const useVirtualWindow = Boolean(state.virtualize && isLargeList);
      perfStats.virtualWindowActive = useVirtualWindow;

      if (useVirtualWindow) {
        const { start, end } = computeVirtualRange(visible.length, preReadViewportH, savedScrollTop);
        const rangeKey = `${start}:${end}:${visible.length}`;
        if (!opts.force && opts.virtualWindowRefresh && rangeKey === latestVirtualRangeKey && renderSig === latestRenderSig) {
          perfStats.renderSkipCount += 1;
          return;
        }
        const frag = doc.createDocumentFragment ? doc.createDocumentFragment() : null;
        const targetParent = frag || tbodyEl;
        if (!frag) tbodyEl.replaceChildren();
        activeExpandedTr = null;
        activeDetailTr = null;
        if (start > 0) targetParent.appendChild(buildVirtualSpacerRow(start * VIRTUAL_ROW_HEIGHT, 'is-top'));
        for (let i = start; i < end; i++) {
          const rec = visible[i];
          const costDetail = costCache.get(rec) || computeRecordCostDetail(rec, options);
          const built = acquireDataRow(rec, i, costDetail, pricingMeta, nowDate, todayYmd);
          targetParent.appendChild(built.tr);
          if (built.detailTr) {
            targetParent.appendChild(built.detailTr);
            activeExpandedTr = built.tr;
            activeDetailTr = built.detailTr;
          }
        }
        const tailRemaining = visible.length - end;
        if (tailRemaining > 0) targetParent.appendChild(buildVirtualSpacerRow(tailRemaining * VIRTUAL_ROW_HEIGHT, 'is-bottom'));
        if (frag) tbodyEl.replaceChildren(frag);
        latestVisibleKeys = visibleKeys;
        latestRenderedMetaSig = metaSig;
        latestPricingSig = pricingMeta.sig;
        latestRenderSig = renderSig;
        latestVirtualRangeKey = rangeKey;
        perfStats.virtualWindowRange = [start, end];
        perfStats.domRebuildCount += 1;
        pruneRowNodeCache(new Set(visibleKeys));
        restoreScrollIfChanged(savedScrollTop);
        return;
      }

      perfStats.virtualWindowRange = [0, visible.length];
      latestVirtualRangeKey = '';

      const canAppendPageOnly = metaSig === latestRenderedMetaSig
        && pricingMeta.sig === latestPricingSig
        && latestVisibleKeys.length > 0
        && visibleKeys.length > latestVisibleKeys.length
        && latestVisibleKeys.every((k, i) => visibleKeys[i] === k);
      if (canAppendPageOnly) {
        const frag = doc.createDocumentFragment ? doc.createDocumentFragment() : null;
        const targetParent = frag || tbodyEl;
        for (let i = latestVisibleKeys.length; i < visible.length; i++) {
          const rec = visible[i];
          const costDetail = costCache.get(rec) || computeRecordCostDetail(rec, options);
          const built = acquireDataRow(rec, i, costDetail, pricingMeta, nowDate, todayYmd);
          targetParent.appendChild(built.tr);
          if (built.detailTr) {
            targetParent.appendChild(built.detailTr);
            activeExpandedTr = built.tr;
            activeDetailTr = built.detailTr;
          }
        }
        if (frag) tbodyEl.appendChild(frag);
        latestVisibleKeys = visibleKeys;
        latestRenderSig = renderSig;
        pruneRowNodeCache(new Set(visibleKeys));
        restoreScrollIfChanged(savedScrollTop);
        return;
      }

      const sameKeySequence = metaSig === latestRenderedMetaSig
        && latestVisibleKeys.length === visibleKeys.length
        && latestVisibleKeys.length > 0
        && latestVisibleKeys.every((k, i) => visibleKeys[i] === k);
      if (sameKeySequence) {
        const existingRows = tbodyEl.querySelectorAll ? Array.from(tbodyEl.querySelectorAll('tr.rt-row')) : [];
        if (existingRows.length === visible.length) {
          let patchedAny = false;
          for (let i = 0; i < visible.length; i++) {
            const rec = visible[i];
            const rowKey = visibleKeys[i];
            const costDetail = costCache.get(rec) || computeRecordCostDetail(rec, options);
            const nextSig = computeRowRenderSignature(rec, costDetail, pricingMeta, todayYmd);
            const cached = rowNodeCache.get(rowKey);
            if (cached && cached.sig === nextSig && existingRows[i] === cached.tr) {
              perfStats.rowReuseCount += 1;
              continue;
            }
            const built = buildDataRow(rec, i, costDetail, pricingMeta, nowDate);
            rowNodeCache.set(rowKey, { tr: built.tr, sig: nextSig });
            perfStats.rowCreateCount += 1;
            const oldTr = existingRows[i];
            if (oldTr && oldTr.parentNode === tbodyEl) {
              tbodyEl.insertBefore(built.tr, oldTr);
              oldTr.remove();
              if (built.detailTr) {
                if (activeDetailTr && activeDetailTr.getAttribute?.('data-rt-detail-for') === rowKey) {
                  activeDetailTr.remove();
                } else {
                  const detailRows = tbodyEl.querySelectorAll ? Array.from(tbodyEl.querySelectorAll('tr.rt-detail-row')) : [];
                  const oldDetail = detailRows.find((d) => d.getAttribute?.('data-rt-detail-for') === rowKey) || null;
                  if (oldDetail) oldDetail.remove();
                }
                if (built.tr.nextSibling) tbodyEl.insertBefore(built.detailTr, built.tr.nextSibling);
                else tbodyEl.appendChild(built.detailTr);
                activeExpandedTr = built.tr;
                activeDetailTr = built.detailTr;
              }
            }
            patchedAny = true;
          }
          if (patchedAny) perfStats.inPlacePatchCount += 1;
          else perfStats.renderSkipCount += 1;
          latestPricingSig = pricingMeta.sig;
          latestRenderSig = renderSig;
          restoreScrollIfChanged(savedScrollTop);
          return;
        }
      }

      const canPrependOnly = (!opts.force || opts.incrementalRefresh === true)
        && state.sortBy === 'time_desc'
        && metaSig === latestRenderedMetaSig
        && pricingMeta.sig === latestPricingSig
        && latestVisibleKeys.length > 0
        && visibleKeys.length >= latestVisibleKeys.length;

      if (canPrependOnly) {
        const oldFirstKey = latestVisibleKeys[0];
        const shiftIdx = visibleKeys.indexOf(oldFirstKey);
        if (shiftIdx === 0 && visibleKeys.length === latestVisibleKeys.length && visibleKeys.every((k, i) => k === latestVisibleKeys[i])) {
          latestRenderSig = renderSig;
          perfStats.renderSkipCount += 1;
          return;
        }
        if (shiftIdx > 0) {
          const tailMatch = latestVisibleKeys
            .slice(0, Math.min(latestVisibleKeys.length, visibleKeys.length - shiftIdx))
            .every((k, i) => visibleKeys[shiftIdx + i] === k);
          if (tailMatch) {
            const firstExisting = tbodyEl.firstChild;
            for (let i = 0; i < shiftIdx; i++) {
              const rec = visible[i];
              const costDetail = costCache.get(rec) || computeRecordCostDetail(rec, options);
              const built = acquireDataRow(rec, i, costDetail, pricingMeta, nowDate, todayYmd);
              tbodyEl.insertBefore(built.tr, firstExisting);
              if (built.detailTr) {
                tbodyEl.insertBefore(built.detailTr, firstExisting);
                activeExpandedTr = built.tr;
                activeDetailTr = built.detailTr;
              }
            }
            let currentDataRowCount = latestVisibleKeys.length + shiftIdx;
            while (currentDataRowCount > visible.length) {
              const last = tbodyEl.lastElementChild;
              if (!last) break;
              const isDataRow = last.getAttribute?.('data-rt-row-key') != null;
              if (last === activeDetailTr) activeDetailTr = null;
              if (last === activeExpandedTr) activeExpandedTr = null;
              last.remove();
              if (isDataRow) currentDataRowCount -= 1;
            }
            latestVisibleKeys = visibleKeys;
            latestRenderSig = renderSig;
            perfStats.incrementalPrependCount += 1;
            pruneRowNodeCache(new Set(visibleKeys));
            restoreScrollIfChanged(savedScrollTop);
            return;
          }
        }
      }

      const frag = doc.createDocumentFragment ? doc.createDocumentFragment() : null;
      const targetParent = frag || tbodyEl;
      if (!frag) tbodyEl.replaceChildren();
      activeExpandedTr = null;
      activeDetailTr = null;

      for (let i = 0; i < visible.length; i++) {
        const rec = visible[i];
        const costDetail = costCache.get(rec) || computeRecordCostDetail(rec, options);
        const built = acquireDataRow(rec, i, costDetail, pricingMeta, nowDate, todayYmd);
        targetParent.appendChild(built.tr);
        if (built.detailTr) {
          targetParent.appendChild(built.detailTr);
          activeExpandedTr = built.tr;
          activeDetailTr = built.detailTr;
        }
      }

      if (frag) {
        tbodyEl.replaceChildren(frag);
      }

      latestVisibleKeys = visibleKeys;
      latestRenderedMetaSig = metaSig;
      latestPricingSig = pricingMeta.sig;
      latestRenderSig = renderSig;
      perfStats.domRebuildCount += 1;
      pruneRowNodeCache(new Set(visibleKeys));
      restoreScrollIfChanged(savedScrollTop);
    }

    let scrollRafId = null;

    function flushTableScroll() {
      scrollRafId = null;
      if (state.disposed) return;
      state.scrollTop = scrollWrap.scrollTop || 0;
      const nearBottom = (scrollWrap.scrollTop + scrollWrap.clientHeight) >= (scrollWrap.scrollHeight - 40);
      if (nearBottom && state.loadedCount < Math.min(state.maxRows, latestRowCount)) {
        state.loadedCount = Math.min(state.maxRows, state.loadedCount + PAGE_STEP);
        render({ force: true, preserveScroll: true, reuseSortCache: true });
        return;
      }
      if (state.virtualize && perfStats.virtualWindowActive) {
        render({ virtualWindowRefresh: true, preserveScroll: true, reuseSortCache: true });
      }
    }

    function onTableScroll() {
      if (state.disposed) return;
      state.scrollTop = scrollWrap.scrollTop || 0;
      if (win && typeof win.requestAnimationFrame === 'function') {
        if (scrollRafId != null) return;
        scrollRafId = win.requestAnimationFrame(flushTableScroll);
      } else {
        flushTableScroll();
      }
    }
    try {
      scrollWrap.addEventListener('scroll', onTableScroll, { passive: true });
    } catch {
      scrollWrap.addEventListener('scroll', onTableScroll);
    }

    async function handleRefreshClick() {
      if (state.refreshBusy || state.disposed) return;
      state.refreshBusy = true;
      refreshBtn.disabled = true;
      refreshBtn.removeAttribute('data-refresh-error');
      refreshBtn.setAttribute('aria-busy', 'true');
      refreshBtn.setAttribute('data-ag-fb-loading', 'true');
      refreshBtn.setAttribute('data-ag-fb-has-spinner', 'true');
      refreshBtn.classList?.add?.('ag-fb-loading');
      const useGlobalSpin = typeof globalThis !== 'undefined' && typeof globalThis.__agSpinRefreshIcon === 'function';
      if (!useGlobalSpin) {
        refreshSvg.classList?.add?.('is-spinning');
      }
      const prevKeys = new Set(getRawRecords().map((r, i) => getRecordKey(r, i)));
      let refreshFailed = false;
      const workPromise = (async () => {
        try {
          let res = null;
          if (typeof options.onRefresh === 'function') {
            res = await options.onRefresh();
          }
          if (state.disposed) return res;
          if (res && res.ok === false) {
            refreshFailed = true;
            refreshBtn.setAttribute('data-refresh-error', 'true');
            showToast('err', rtT('reqTable.refreshFail', { err: res.error || rtT('common.unknownError') }));
            return res;
          }
          const nextRecs = getRawRecords();
          let added = 0;
          for (let i = 0; i < nextRecs.length; i++) {
            if (!prevKeys.has(getRecordKey(nextRecs[i], i))) added++;
          }
          if (typeof res?.addedCount === 'number') added = res.addedCount;
          state.refreshBusy = false;
          render({ force: true, preserveScroll: true, incrementalRefresh: true });
          showToast('ok', added > 0 ? rtT('reqTable.refreshAdded', { n: added }) : rtT('reqTable.refreshUpToDate'));
          return res === undefined ? { ok: true } : res;
        } catch (err) {
          refreshFailed = true;
          if (!state.disposed) {
            refreshBtn.setAttribute('data-refresh-error', 'true');
            showToast('err', rtT('reqTable.refreshFail', { err: err?.message || String(err || rtT('common.unknownError')) }));
          }
          return { ok: false, error: err?.message || String(err || '') };
        }
      })();
      const spinPromise = useGlobalSpin ? globalThis.__agSpinRefreshIcon(refreshBtn, workPromise) : null;
      try {
        await workPromise;
      } finally {
        state.refreshBusy = false;
        if (!state.disposed) {
          refreshBtn.disabled = false;
          refreshBtn.removeAttribute('aria-busy');
          refreshBtn.removeAttribute('data-ag-fb-loading');
          refreshBtn.removeAttribute('data-ag-fb-has-spinner');
          refreshBtn.classList?.remove?.('ag-fb-loading');
          if (!useGlobalSpin) {
            refreshSvg.classList?.remove?.('is-spinning');
          }
          if (!refreshFailed) {
            refreshBtn.removeAttribute('data-refresh-error');
          }
        }
      }
      if (spinPromise) {
        try { await spinPromise; } catch { }
      }
    }
    refreshBtn.addEventListener('click', () => { void handleRefreshClick(); });

    async function handleSyncPricingClick() {
      if (state.pricingSyncBusy || state.disposed) return;
      state.pricingSyncBusy = true;
      syncPriceBtn.disabled = true;
      syncPriceBtn.setAttribute('aria-busy', 'true');
      syncPriceBtn.setAttribute('data-ag-fb-loading', 'true');
      syncPriceBtn.classList?.add?.('ag-fb-loading');
      syncPriceBtn.textContent = rtT('reqTable.syncing');
      try {
        let res = null;
        if (typeof options.onSyncPricing === 'function') {
          res = await options.onSyncPricing();
        }
        if (state.disposed) return;
        if (res && res.ok === false) {
          showToast('err', rtT('reqTable.syncFail', { err: res.error || rtT('common.unknownError') }));
        } else {
          const updatedCount = Number(res?.modelCount ?? res?.updatedModels ?? res?.updatedCount ?? 0);
          latestPricingSig = '';
          latestRenderSig = '';
          filterSortCache = { sig: '', result: null };
          render({ force: true, preserveScroll: true });
          const syncDoneMsg = updatedCount > 0
            ? rtT('reqTable.syncUpdatedCount', { n: updatedCount })
            : rtT('reqTable.refreshUpToDate');
          showToast('ok', syncDoneMsg);
        }
      } catch (err) {
        if (!state.disposed) {
          showToast('err', rtT('reqTable.syncFail', { err: err?.message || String(err || rtT('common.unknownError')) }));
        }
      } finally {
        state.pricingSyncBusy = false;
        if (!state.disposed) {
          syncPriceBtn.disabled = false;
          syncPriceBtn.removeAttribute('aria-busy');
          syncPriceBtn.removeAttribute('data-ag-fb-loading');
          syncPriceBtn.classList?.remove?.('ag-fb-loading');
          syncPriceBtn.textContent = rtT('reqTable.syncPrice');
        }
      }
    }
    syncPriceBtn.addEventListener('click', () => { void handleSyncPricingClick(); });

    function setExportMenuOpen(open) {
      const next = Boolean(open) && !state.exportBusy && latestRowCount > 0;
      state.exportMenuOpen = next;
      exportMenu.hidden = !next;
      exportBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
    }

    function syncExportButtonState() {
      const empty = latestRowCount <= 0;
      exportBtn.disabled = state.exportBusy || empty;
      exportBtn.title = empty ? rtT('reqTable.exportEmpty') : rtT('reqTable.export');
      if (empty && state.exportMenuOpen) setExportMenuOpen(false);
    }

    async function handleExportFormat(format) {
      const fmt = format === 'json' ? 'json' : 'csv';
      setExportMenuOpen(false);
      if (state.exportBusy || state.disposed) return;
      if (latestRowCount <= 0) {
        showToast('err', rtT('reqTable.exportEmpty'));
        return;
      }
      state.exportBusy = true;
      exportBtn.disabled = true;
      exportBtn.setAttribute('aria-busy', 'true');
      exportBtnLabel.textContent = rtT('reqTable.exporting');
      try {
        let res = null;
        if (typeof options.onExport === 'function') {
          res = await options.onExport({
            format: fmt,
            status: state.statusFilter || 'all',
            source: normalizeSourceFilter(state.sourceFilter),
            accountScopeKey: state.accountScope || 'all',
            sortBy: state.sortBy || 'time_desc'
          });
        } else {
          res = { ok: false, error: 'export_unavailable' };
        }
        if (state.disposed) return;
        if (res?.canceled) {
          return;
        }
        if (res?.empty || (res?.ok !== false && Number(res?.count) === 0)) {
          showToast('err', rtT('reqTable.exportEmpty'));
        } else if (!res || res.ok === false) {
          showToast('err', rtT('reqTable.exportFail', { err: res?.error || rtT('common.unknownError') }));
        } else {
          const n = Number(res.count || 0);
          showToast('ok', rtT('reqTable.exportOk', { n, format: fmt.toUpperCase() }));
        }
      } catch (err) {
        if (!state.disposed) {
          showToast('err', rtT('reqTable.exportFail', { err: err?.message || String(err || rtT('common.unknownError')) }));
        }
      } finally {
        state.exportBusy = false;
        if (!state.disposed) {
          exportBtn.removeAttribute('aria-busy');
          exportBtnLabel.textContent = rtT('reqTable.export');
          syncExportButtonState();
        }
      }
    }

    exportBtn.addEventListener('click', (ev) => {
      ev.stopPropagation?.();
      if (latestRowCount <= 0) {
        showToast('err', rtT('reqTable.exportEmpty'));
        return;
      }
      setExportMenuOpen(!state.exportMenuOpen);
    });
    exportCsvBtn.addEventListener('click', () => { void handleExportFormat('csv'); });
    exportJsonBtn.addEventListener('click', () => { void handleExportFormat('json'); });

    function onDocumentPointerDown(ev) {
      if (state.disposed || !state.exportMenuOpen) return;
      const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : [];
      if (path.includes(exportWrap) || exportWrap.contains?.(ev?.target)) return;
      setExportMenuOpen(false);
    }
    doc.addEventListener?.('pointerdown', onDocumentPointerDown, true);

    function isHostConnected() {
      if (hostEl.isConnected === false) return false;
      if (hostEl.isConnected === true) return true;
      let cur = hostEl;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement || cur === doc) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }

    function isFocusInsideComponent() {
      const shadowActive = shadow?.activeElement || null;
      if (shadowActive && (shadowActive === rootEl || Boolean(rootEl.contains?.(shadowActive)))) return true;
      const docActive = doc?.activeElement || null;
      if (!docActive) return false;
      return docActive === hostEl || Boolean(hostEl.contains?.(docActive)) || Boolean(rootEl.contains?.(docActive));
    }

    function isNeutralPageFocus(ev) {
      const docActive = doc?.activeElement || null;
      if (
        docActive
        && docActive !== doc.body
        && docActive !== doc.documentElement
      ) {
        return false;
      }
      const target = ev?.target || null;
      if (
        target
        && target !== doc
        && target !== win
        && target !== doc.body
        && target !== doc.documentElement
        && target !== hostEl
        && !hostEl.contains?.(target)
        && !rootEl.contains?.(target)
      ) {
        return false;
      }
      return true;
    }

    const OVERLAY_SELECTORS = [
      'dialog[open]',
      '[role="dialog"]',
      '[role="alertdialog"]',
      '[role="menu"]',
      '[role="listbox"]',
      '[role="combobox"][aria-expanded="true"]',
      '[aria-modal="true"]',
      '.ag-ns-dd-menu',
      '.ag-ns-modal',
      '.ag-modal',
      '.monaco-quick-input-widget',
      '.quick-input-widget',
      '[data-ag-overlay-open="true"]',
      '[data-state="open"]'
    ];

    function isNodeVisibleForOverlay(el) {
      if (!el || el.nodeType !== 1) return false;
      if (el.tagName === 'DIALOG' && el.open !== true && el.getAttribute?.('open') == null) return false;
      let cur = el;
      while (cur && cur.nodeType === 1) {
        if (cur.hidden === true) return false;
        if (cur.getAttribute?.('aria-hidden') === 'true') return false;
        if (cur.style?.display === 'none' || cur.style?.visibility === 'hidden') return false;
        if (typeof win?.getComputedStyle === 'function') {
          try {
            const cs = win.getComputedStyle(cur);
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
          } catch { }
        }
        cur = cur.parentElement || cur.parentNode || cur.host || null;
      }
      return true;
    }

    function hasOpenOverlayInDocument() {
      const queryRoot = typeof doc.querySelectorAll === 'function'
        ? doc
        : (doc.body && typeof doc.body.querySelectorAll === 'function' ? doc.body : null);
      if (!queryRoot) return false;
      const hasVisibleMatch = (nodes) => {
        if (!nodes) return false;
        for (let i = 0; i < nodes.length; i++) {
          const el = nodes[i];
          if (!el || el === hostEl || hostEl.contains?.(el) || rootEl.contains?.(el) || el.contains?.(hostEl)) continue;
          if (isNodeVisibleForOverlay(el)) return true;
        }
        return false;
      };
      try {
        if (hasVisibleMatch(queryRoot.querySelectorAll(OVERLAY_SELECTORS.join(',')))) return true;
      } catch {
        for (let s = 0; s < OVERLAY_SELECTORS.length; s++) {
          try {
            if (hasVisibleMatch(queryRoot.querySelectorAll(OVERLAY_SELECTORS[s]))) return true;
          } catch { }
        }
      }
      try {
        if (hasVisibleMatch(queryRoot.querySelectorAll('[popover]:popover-open'))) return true;
      } catch { }
      return false;
    }

    function isHostActuallyVisible() {
      let cur = hostEl;
      while (cur && cur.nodeType === 1) {
        if (cur.hidden === true) return false;
        if (cur.getAttribute?.('aria-hidden') === 'true') return false;
        if (cur.style?.display === 'none' || cur.style?.visibility === 'hidden') return false;
        if (typeof win?.getComputedStyle === 'function') {
          try {
            const cs = win.getComputedStyle(cur);
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
          } catch { }
        }
        cur = cur.parentElement || cur.parentNode || cur.host || null;
      }
      if (typeof hostEl.getBoundingClientRect === 'function') {
        const rect = hostEl.getBoundingClientRect();
        if (rect && (Number(rect.width) <= 0 || Number(rect.height) <= 0)) return false;
      }
      return true;
    }

    function destroy() {
      if (state.disposed) return;
      state.disposed = true;
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      for (const tid of copyResetTimers) {
        clearTimeout(tid);
      }
      copyResetTimers.clear();
      if (scrollRafId != null) {
        try { win?.cancelAnimationFrame?.(scrollRafId); } catch { }
        scrollRafId = null;
      }
      try { resizeObserver?.disconnect?.(); } catch { }
      try { doc.removeEventListener?.('keydown', onKeyDown, true); } catch { }
      try { doc.removeEventListener?.('pointerdown', onDocumentPointerDown, true); } catch { }
      try { doc.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { scrollWrap.removeEventListener?.('scroll', onTableScroll); } catch { }
      try { tbodyEl.removeEventListener?.('click', onTbodyClick); } catch { }
      try { tbodyEl.removeEventListener?.('keydown', onTbodyKeyDown); } catch { }
      try { sortCtrl?.destroy?.(); } catch { }
      latestRecords = [];
      latestRenderedRows = [];
      latestVisibleKeys = [];
      latestPricingMeta = null;
      filterSortCache = { sig: '', result: null };
      activeExpandedTr = null;
      activeDetailTr = null;
      try { latestCostCache.clear(); } catch { }
      try { renderedRecordMap.clear(); } catch { }
      try { rowNodeCache.clear(); } catch { }
      try { hostEl.remove?.(); } catch { }
    }

    function onKeyDown(ev) {
      if (!ev || ev.key !== 'Escape' || ev.isComposing || ev.keyCode === 229) return;
      if (state.disposed) return;
      if (!isHostConnected()) {
        destroy();
        return;
      }
      if (!state.expandedCallId && !state.exportMenuOpen) return;
      const canHandleEscape = isHostActuallyVisible() && (
        isFocusInsideComponent()
        || (isNeutralPageFocus(ev) && !hasOpenOverlayInDocument())
      );
      if (!canHandleEscape) return;
      ev.preventDefault?.();
      ev.stopPropagation?.();
      ev.stopImmediatePropagation?.();
      if (state.exportMenuOpen) {
        setExportMenuOpen(false);
        exportBtn.focus?.({ preventScroll: true });
        return;
      }
      toggleExpandedRowInPlace(null);
    }
    doc.addEventListener?.('keydown', onKeyDown, true);

    if (Array.isArray(options.initialRecords)) {
      latestRecords = options.initialRecords.slice();
    }
    applyStaticLang();
    if (isTableHiddenOrZeroSize()) {
      state.pendingRenderOnVisible = true;
      perfStats.hiddenSkipCount += 1;
    } else {
      render({ force: true, preserveScroll: false, skipHiddenCheck: true });
    }

    return {
      host: hostEl,
      shadow,
      root: rootEl,
      setLang(nextLang) {
        if (state.disposed || !nextLang) return;
        if (nextLang !== state.lang) {
          state.lang = nextLang;
          sortCtrl?.setLang?.(state.lang);
          applyStaticLang();
          if (isTableHiddenOrZeroSize()) {
            state.pendingRenderOnVisible = true;
            perfStats.hiddenSkipCount += 1;
            return;
          }
          render({ force: true, preserveScroll: true, skipHiddenCheck: true });
        }
      },
      update(next = {}) {
        if (state.disposed) return;
        if (Array.isArray(next.records)) latestRecords = next.records.slice();
        if (next.source !== undefined) state.sourceFilter = normalizeSourceFilter(next.source);
        if (next.accountScope !== undefined) state.accountScope = String(next.accountScope || 'all');
        let themeChanged = false;
        if (next.theme && next.theme !== state.theme) {
          state.theme = next.theme;
          hostEl.setAttribute('data-theme', state.theme);
          rootEl.setAttribute('data-theme', state.theme);
          themeChanged = true;
        }
        let langChanged = false;
        if (next.lang && next.lang !== state.lang) {
          state.lang = next.lang;
          sortCtrl?.setLang?.(state.lang);
          applyStaticLang();
          langChanged = true;
        }
        if (!next.force && isTableHiddenOrZeroSize()) {
          state.pendingRenderOnVisible = true;
          perfStats.hiddenSkipCount += 1;
          return;
        }
        const needFlushPending = state.pendingRenderOnVisible;
        measureWidth(false);
        render({ force: Boolean(next.force) || langChanged || themeChanged || needFlushPending, preserveScroll: true, skipHiddenCheck: true });
      },
      setScope({ source, accountScope } = {}) {
        if (state.disposed) return;
        let changed = false;
        if (source !== undefined) {
          const nextSource = normalizeSourceFilter(source);
          if (nextSource !== state.sourceFilter) {
            state.sourceFilter = nextSource;
            changed = true;
          }
        }
        if (accountScope !== undefined && String(accountScope || 'all') !== state.accountScope) {
          state.accountScope = String(accountScope || 'all');
          changed = true;
        }
        if (changed) {
          state.loadedCount = PAGE_STEP;
          render({ force: !isTableHiddenOrZeroSize(), preserveScroll: false });
        }
      },
      setWidth(w) {
        const res = applyResponsiveWidth(w);
        if (Number(w) > 0 && state.pendingRenderOnVisible) {
          flushPendingRenderIfVisible();
        }
        return res;
      },
      setVirtualize(enabled) {
        if (state.disposed) return;
        const nextVal = Boolean(enabled);
        if (state.virtualize === nextVal) return;
        state.virtualize = nextVal;
        latestVirtualRangeKey = '';
        render({ force: true, preserveScroll: true, reuseSortCache: true });
      },
      setStatusFilter(fk) {
        if (['all', 'success', 'error'].includes(fk)) {
          if (state.statusFilter === fk && latestRenderSig) return;
          state.statusFilter = fk;
          state.loadedCount = PAGE_STEP;
          syncFilterButtons();
          render({ preserveScroll: false, reuseSortCache: true });
        }
      },
      setSortBy(sk) {
        const next = sortMod?.normalizeReqSortKey
          ? sortMod.normalizeReqSortKey(sk, EXTENDED_SORT_OPTIONS)
          : (EXTENDED_SORT_OPTIONS.includes(sk) ? sk : 'time_desc');
        if (state.sortBy === next && latestRenderSig) return;
        state.sortBy = next;
        sortCtrl?.selectValue?.(next, { emit: false, closeAfter: true });
        render({ preserveScroll: true, reuseSortCache: true });
      },
      triggerRefresh: handleRefreshClick,
      triggerSyncPricing: handleSyncPricingClick,
      triggerExport: handleExportFormat,
      loadNextPage() {
        if (state.loadedCount < Math.min(state.maxRows, latestRowCount)) {
          state.loadedCount = Math.min(state.maxRows, state.loadedCount + PAGE_STEP);
          render({ preserveScroll: true, reuseSortCache: true });
        }
      },
      refresh: () => render({ force: true, preserveScroll: true }),
      getState: () => ({
        ...state,
        hiddenCols: state.hiddenCols.slice(),
        renderedCount: latestVisibleKeys.length,
        totalFilteredCount: latestTotalMatchCount,
        sortDropdownState: sortCtrl?.getState?.() || null,
        toast: toastState ? { ...toastState } : null,
        perfStats: { ...perfStats }
      }),
      destroy
    };
  }

  const exported = {
    MAX_RECORDS,
    PAGE_STEP,
    TOAST_TTL_MS,
    LARGE_LIST_ROW_THRESHOLD,
    VIRTUAL_ROW_HEIGHT,
    VIRTUAL_OVERSCAN,
    HIDDEN_COL_ORDER,
    EXTENDED_SORT_OPTIONS,
    REQUESTS_TABLE_CSS,
    computeResponsiveHiddenCols,
    maskAccountEmail,
    normalizeSourceFilter,
    resolveRecordSource,
    resolveNormalizedRequestTokens,
    formatTableTime,
    resolveModelDisplay,
    computeRecordCostDetail,
    resolveCacheHitInfo,
    resolveSpeedPair,
    createRequestsTable
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGRequestsTable = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
