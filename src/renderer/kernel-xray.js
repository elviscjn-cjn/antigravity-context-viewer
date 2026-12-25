'use strict';
(function (rootFactory) {
  const api = rootFactory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.__AGKernelXray = api;
  }
})(function () {
  'use strict';

  const CHAT_BADGE_ATTR = 'data-ag-kernel-xray-badge';
  const CHAT_BADGE_STYLE_ID = 'ag-kx-chat-badge-style';
  const CHAT_BADGE_CLASS = 'ag-kx-chat-micro-badge';

  const LAYER_DEFS = Object.freeze([
    Object.freeze({ id: 'l1_hooks', code: 'L1', index: 1, nameKey: 'kernelXray.l1Name', shortKey: 'kernelXray.l1Short', color: '#7E8DA3' }),
    Object.freeze({ id: 'l2_context', code: 'L2', index: 2, nameKey: 'kernelXray.l2Name', shortKey: 'kernelXray.l2Short', color: '#3B82F6' }),
    Object.freeze({ id: 'l3_wait', code: 'L3', index: 3, nameKey: 'kernelXray.l3Name', shortKey: 'kernelXray.l3Short', color: '#D99126' }),
    Object.freeze({ id: 'l4_stream', code: 'L4', index: 4, nameKey: 'kernelXray.l4Name', shortKey: 'kernelXray.l4Short', color: '#D56C9E' }),
    Object.freeze({ id: 'l5_safety', code: 'L5', index: 5, nameKey: 'kernelXray.l5Name', shortKey: 'kernelXray.l5Short', color: '#C96A2B' }),
    Object.freeze({ id: 'l6_tools', code: 'L6', index: 6, nameKey: 'kernelXray.l6Name', shortKey: 'kernelXray.l6Short', color: '#16A37F' }),
    Object.freeze({ id: 'l7_loop', code: 'L7', index: 7, nameKey: 'kernelXray.l7Name', shortKey: 'kernelXray.l7Short', color: '#6B8E3A' })
  ]);

  const LOCAL_ALLOWLIST_TOOLS = new Set([
    'read_file',
    'view_file',
    'view_file_outline',
    'view_code_item',
    'list_dir',
    'find_by_name',
    'grep_search',
    'search_files',
    'glob',
    'batch_search',
    'quick_outline',
    'read_slices',
    'read_resource',
    'list_resources',
    'command_status',
    'manage_task',
    'update_steps'
  ]);

  const CLOUD_REVIEW_TOOLS = new Set([
    'write_file',
    'write_to_file',
    'edit_file',
    'replace_file_content',
    'multi_replace_file_content',
    'apply_edits',
    'run_command',
    'run_checks',
    'send_command_input',
    'call_mcp_tool',
    'delete_file',
    'remove_file',
    'invoke_subagent',
    'run_workflow',
    'browser_subagent',
    'open_browser_url',
    'click_browser_pixel',
    'search_web',
    'read_url_content'
  ]);

  const FALLBACK_EN = Object.freeze({
    'kernelXray.viewTimeline': 'Timeline',
    'kernelXray.viewXray': 'Kernel X-Ray',
    'kernelXray.viewSwitchAria': 'Switch execution trace view',
    'kernelXray.title': '7-Layer Kernel X-Ray',
    'kernelXray.running': 'Running',
    'kernelXray.ready': 'Ready',
    'kernelXray.bottleneck': 'Bottleneck',
    'kernelXray.expandAria': 'Toggle 7-layer kernel X-Ray details',
    'kernelXray.allLayers': 'All layers',
    'kernelXray.filterHint': 'Click any layer to filter steps below',
    'kernelXray.emptyTitle': 'No kernel telemetry for this turn yet',
    'kernelXray.emptyDesc': 'Start a turn or tool call to inspect the L1-L7 runtime pipeline live',
    'kernelXray.l1Name': 'Pre-send Hooks & Hidden Injections',
    'kernelXray.l1Short': 'Injections',
    'kernelXray.l2Name': 'Context Assembly & Cache Gate',
    'kernelXray.l2Short': 'Context & Cache',
    'kernelXray.l3Name': 'First-Byte Wait & Rate Backoff',
    'kernelXray.l3Short': 'TTFT & Backoff',
    'kernelXray.l4Name': 'Thinking & Output Stream Split',
    'kernelXray.l4Short': 'Stream Split',
    'kernelXray.l5Name': 'Tool Safety Review Gate',
    'kernelXray.l5Short': 'Safety Gate',
    'kernelXray.l6Name': 'Atomic Tool Execution',
    'kernelXray.l6Short': 'Tool Exec',
    'kernelXray.l7Name': 'Subagents & Post-step Loop',
    'kernelXray.l7Short': 'Loop & Agents',
    'kernelXray.injTitle': 'L1 Hidden Injection Inventory',
    'kernelXray.injRules': 'System rules',
    'kernelXray.injMemory': 'Global memory',
    'kernelXray.injSkills': 'Active skills',
    'kernelXray.injEphemeral': 'Ephemeral & MCP prompt',
    'kernelXray.injEmpty': 'No extra hidden injections detected in this turn',
    'kernelXray.injSummary': '{tok} injected · {count} items',
    'kernelXray.ctxPacked': 'Packed {tok}',
    'kernelXray.ctxCacheHit': 'Cache hit {pct}%',
    'kernelXray.ctxCacheRebuild': 'Cache rebuild {tok}',
    'kernelXray.ctxCompacted': 'Compacted · freed {tok}',
    'kernelXray.ctxNoCompact': 'No compaction',
    'kernelXray.waitTtft': 'TTFT {dur}',
    'kernelXray.waitRateLimit': 'Rate backoff {dur} ({n} retries)',
    'kernelXray.waitWaitingFirst': 'Waiting TTFT',
    'kernelXray.waitClean': 'No rate-limit backoff',
    'kernelXray.streamTitle': 'Stream Split & Cache Signals',
    'kernelXray.streamThinking': 'Thinking',
    'kernelXray.streamOutput': 'Output',
    'kernelXray.streamEffort': 'Effort {level}',
    'kernelXray.streamRate': '{tps} tok/s',
    'kernelXray.streamShare': 'Think {thinkPct}% · Out {outPct}%',
    'kernelXray.safetyTitle': 'L5 Tool Safety Gate Comparison',
    'kernelXray.safetyLocalTitle': 'Local Allowlist Fast Path',
    'kernelXray.safetyLocalDesc': 'Read-only tools pass locally (~7ms)',
    'kernelXray.safetyCloudTitle': 'Cloud Safety Review Gate',
    'kernelXray.safetyCloudDesc': 'Write/shell/MCP escalated review (1.1-1.5s)',
    'kernelXray.safetyCountCalls': '{n} calls',
    'kernelXray.safetyAvg': 'Avg {dur}',
    'kernelXray.safetyMeasured': 'Measured gap',
    'kernelXray.safetyAttributed': 'Attributed',
    'kernelXray.safetyBadgeLocal': 'Local pass',
    'kernelXray.safetyBadgeCloud': 'Cloud review',
    'kernelXray.stepsTitle': 'L6-L7 Atomic Tool Steps & Loop Stream',
    'kernelXray.colStep': 'Step',
    'kernelXray.colGate': 'Safety Gate',
    'kernelXray.colTool': 'Atomic Action',
    'kernelXray.colSafetyDur': 'Gate Time',
    'kernelXray.colExecDur': 'Exec Time',
    'kernelXray.colDelta': 'Return Delta',
    'kernelXray.colStatus': 'Status',
    'kernelXray.statusRunning': 'Running',
    'kernelXray.statusDone': 'Done',
    'kernelXray.statusError': 'Error',
    'kernelXray.stepsEmpty': 'No atomic tool steps match the active filter',
    'kernelXray.loopTitle': 'L7 Subagents & Post-Step Loop',
    'kernelXray.loopRounds': '{n} loops',
    'kernelXray.loopAddedCtx': '+{tok} tool return',
    'kernelXray.loopSubagents': 'Subagents {running} active / {total} total',
    'kernelXray.loopNoSubagents': 'Single-agent loop',
    'kernelXray.chatBadgeCtxWait': '· L2 packed {tok} ({pct}% cache) · TTFT',
    'kernelXray.chatBadgeRateLimit': '· L3 rate backoff {dur} (retry {n})',
    'kernelXray.chatBadgeStream': '· L4 thinking {tps} tok/s ({effort})',
    'kernelXray.chatBadgeSafety': '· L5 safety review {dur}',
    'kernelXray.chatBadgeTool': '· L6 {tool} {dur}',
    'kernelXray.chatBadgeLoop': '· L7 loop #{n} · {running} subagents',
    'kernelXray.chatBadgeHooks': '· L1 hooks & injections {tok}',
    'kernelXray.readyLine': '{dur} · cache {cachePct}% · safety {safetyDur} · {tools} tools',
    'kernelXray.compactStepsHeader': 'Turn atomic steps ({n})',
    'kernelXray.barTitle': '7-Layer Time Share'
  });

  const NATIVE_RUNNING_TEXT_RE = /^(?:\u6b63\u5728\u8fd0\u884c|\u6b63\u5728\u57f7\u884c|\u8fd0\u884c\u4e2d|\u57f7\u884c\u4e2d|running|working|generating)(?:[\s.\u2026]{0,4})$/i;
  const NATIVE_RUNNING_SUBSTR_RE = /(?:\u6b63\u5728\u8fd0\u884c|\u6b63\u5728\u57f7\u884c|\u8fd0\u884c\u4e2d|\u57f7\u884c\u4e2d|running|working|generating)/i;

  function resolveLang(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang);
    }
    const raw = String(lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN') || 'zh-CN');
    return raw;
  }

  function applyVars(tpl, vars) {
    let out = String(tpl ?? '');
    if (!vars || typeof vars !== 'object') return out;
    return out.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
  }

  function kxT(lang, key, vars = null) {
    const norm = resolveLang(lang);
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function') {
      const translated = globalThis.__AG_T_FOR_LANG__(norm, key, vars);
      if (translated && translated !== key) return translated;
    }
    if (typeof tForLang === 'function') {
      const translated = tForLang(norm, key, vars);
      if (translated && translated !== key) return translated;
    }
    const fallback = FALLBACK_EN[key] || key;
    return applyVars(fallback, vars);
  }

  function toNum(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function toPos(v) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function formatTokCompact(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) return '0';
    if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 1 : 2)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}K`;
    return String(Math.round(v));
  }

  function formatDurCompact(ms) {
    const v = Number(ms);
    if (!Number.isFinite(v) || v <= 0) return '0ms';
    if (v < 1000) return `${Math.round(v)}ms`;
    const sec = v / 1000;
    if (sec < 60) return `${sec.toFixed(sec < 10 ? 1 : 0)}s`;
    const mins = Math.floor(sec / 60);
    const rem = Math.round(sec % 60);
    return rem > 0 ? `${mins}m${rem}s` : `${mins}m`;
  }

  function classifySafetyGate(toolName, explicitGate) {
    if (explicitGate === 'local_allowlist' || explicitGate === 'local') return 'local_allowlist';
    if (explicitGate === 'cloud_review' || explicitGate === 'cloud') return 'cloud_review';
    const clean = String(toolName || '').trim().toLowerCase();
    if (!clean) return 'local_allowlist';
    if (LOCAL_ALLOWLIST_TOOLS.has(clean)) return 'local_allowlist';
    if (CLOUD_REVIEW_TOOLS.has(clean)) return 'cloud_review';
    if (clean.startsWith('mcp_') || clean.includes('mcp') || clean.startsWith('browser_') || clean.startsWith('write') || clean.startsWith('edit') || clean.startsWith('run_') || clean.startsWith('delete') || clean.startsWith('apply_')) {
      return 'cloud_review';
    }
    if (clean.startsWith('read_') || clean.startsWith('view_') || clean.startsWith('list_') || clean.startsWith('find_') || clean.startsWith('grep') || clean.startsWith('get_')) {
      return 'local_allowlist';
    }
    return 'cloud_review';
  }

  function detectToolKind(toolName) {
    const clean = String(toolName || '').trim().toLowerCase();
    if (!clean) return 'tool';
    if (clean.includes('read') || clean.includes('view_file')) return 'read';
    if (clean.includes('edit') || clean.includes('write') || clean.includes('replace') || clean.includes('apply_edits')) return 'write';
    if (clean.includes('command') || clean.includes('check') || clean.includes('terminal') || clean.includes('shell')) return 'shell';
    if (clean.includes('browser') || clean.includes('click') || clean.includes('navigate')) return 'browser';
    if (clean.includes('grep') || clean.includes('search') || clean.includes('find') || clean.includes('glob') || clean.includes('list_dir')) return 'search';
    if (clean.includes('mcp')) return 'mcp';
    if (clean.includes('subagent') || clean.includes('swarm') || clean.includes('workflow')) return 'subagent';
    return 'tool';
  }

  function formatToolTarget(rawTool) {
    if (!rawTool || typeof rawTool !== 'object') return '';
    const args = rawTool.args && typeof rawTool.args === 'object' ? rawTool.args : null;
    const rawFile = rawTool.filePath || rawTool.path || rawTool.targetFile || args?.Path || args?.path || args?.TargetFile || args?.AbsolutePath || '';
    const startLineRaw = rawTool.startLine ?? args?.StartLine ?? args?.startLine ?? null;
    const endLineRaw = rawTool.endLine ?? args?.EndLine ?? args?.endLine ?? null;
    const startLine = startLineRaw != null && Number.isFinite(Number(startLineRaw)) && Number(startLineRaw) >= 0 ? Math.round(Number(startLineRaw)) : null;
    const endLine = endLineRaw != null && Number.isFinite(Number(endLineRaw)) && Number(endLineRaw) >= 0 ? Math.round(Number(endLineRaw)) : null;
    if (typeof rawFile === 'string' && rawFile.trim()) {
      const normalized = rawFile.trim().replace(/\\/g, '/');
      const parts = normalized.split('/');
      const shortName = parts.length > 2 ? `${parts[parts.length - 2]}/${parts[parts.length - 1]}` : normalized;
      const clipped = shortName.length > 88 ? `…${shortName.slice(-87)}` : shortName;
      if (startLine != null && endLine != null) {
        return `${clipped}:L${startLine}-L${Math.max(startLine, endLine)}`;
      }
      if (startLine != null) {
        return `${clipped}:L${startLine}`;
      }
      return clipped;
    }
    const cmd = rawTool.command || args?.CommandLine || args?.command || '';
    if (typeof cmd === 'string' && cmd.trim()) return cmd.trim().slice(0, 88);
    const query = rawTool.query || args?.Query || args?.pattern || args?.Pattern || '';
    if (typeof query === 'string' && query.trim()) return query.trim().slice(0, 72);
    const url = rawTool.url || args?.Url || '';
    if (typeof url === 'string' && url.trim()) return url.trim().slice(0, 72);
    const fallback = rawTool.target || rawTool.summary || rawTool.argsSummary || (typeof rawTool.args === 'string' ? rawTool.args : '');
    return (typeof fallback === 'string' ? fallback : '').trim().slice(0, 88);
  }

  function detectThinkingEffort(modelName, callObj, liveSignal) {
    const direct = liveSignal?.thinkingEffort || liveSignal?.reasoningEffort || callObj?.thinkingEffort || callObj?.reasoningEffort || callObj?.effort || '';
    if (direct) return String(direct);
    const m = String(modelName || '').toLowerCase();
    if (m.includes('xhigh')) return 'XHigh';
    if (m.includes('high')) return 'High';
    if (m.includes('medium') || m.includes('med')) return 'Medium';
    if (m.includes('low')) return 'Low';
    if (m.includes('minimal')) return 'Minimal';
    return 'Auto';
  }

  function classifyInjectionKind(rawKey, rawLabel) {
    const k = String(rawKey || '').toLowerCase();
    const lbl = String(rawLabel || '').toLowerCase();
    if (k.includes('skill') || lbl.includes('skill')) return 'skills';
    if (k.includes('memory') || lbl.includes('memory') || lbl.includes('global.md') || lbl.includes('soul.md')) return 'memory';
    if (k.includes('rule') || k.includes('injection') || lbl.includes('agents.md') || lbl.includes('claude.md') || lbl.includes('rule') || lbl.includes('hook')) return 'rules';
    if (k.includes('system') || k.includes('mcp') || k.includes('ephemeral') || k.includes('prompt')) return 'ephemeral';
    return null;
  }

  function extractHiddenInjections(sessionData, packedTokens) {
    const src = sessionData && typeof sessionData === 'object' ? sessionData : {};
    const byKind = { rules: 0, memory: 0, skills: 0, ephemeral: 0 };
    const items = [];
    const seenKeys = new Set();

    const pushItem = (kind, label, tokens, source) => {
      const tok = Math.round(toPos(tokens));
      if (!(tok > 0) || !kind) return;
      const cleanLabel = String(label || kind).trim();
      const dedupKey = `${kind}::${cleanLabel.toLowerCase()}`;
      if (seenKeys.has(dedupKey)) return;
      seenKeys.add(dedupKey);
      byKind[kind] = (byKind[kind] || 0) + tok;
      items.push({ kind, label: cleanLabel, tokens: tok, source: source || 'breakdown' });
    };

    const explicit = src.hiddenInjections || src.injections || src.l1Injections || null;
    if (Array.isArray(explicit) && explicit.length) {
      for (const it of explicit) {
        if (!it) continue;
        const kind = classifyInjectionKind(it.kind || it.category, it.label || it.name) || 'rules';
        pushItem(kind, it.label || it.name || kind, it.tokens ?? it.value ?? 0, 'explicit');
      }
    }

    if (!items.length && Array.isArray(src.rows) && src.rows.length) {
      for (const row of src.rows) {
        if (!row) continue;
        const rowKind = classifyInjectionKind(row.key, row.label);
        if (!rowKind) continue;
        const children = Array.isArray(row.children) ? row.children : [];
        let childSum = 0;
        for (const ch of children) {
          const ct = Math.round(toPos(ch?.displayTokens ?? ch?.tokens ?? 0));
          if (ct > 0) {
            const cKind = classifyInjectionKind(ch.key || row.key, ch.label || ch.name || row.label) || rowKind;
            pushItem(cKind, ch.label || ch.name || row.label, ct, ch.source || row.source || 'compact_row');
            childSum += ct;
          }
        }
        const rem = Math.round(toPos(row.tokens) - childSum);
        if (rem > 0) {
          pushItem(rowKind, row.label || row.key, rem, row.source || 'compact_row');
        }
      }
    }

    if (!items.length) {
      const dbGroups = Array.isArray(src.dbContext?.groups)
        ? src.dbContext.groups
        : (Array.isArray(src.timeline?.contextFromDb?.groups) ? src.timeline.contextFromDb.groups : []);
      for (const g of dbGroups) {
        if (!g) continue;
        const gKind = classifyInjectionKind(g.key || g.id || g.category, g.name || g.label);
        if (!gKind) continue;
        const subItems = Array.isArray(g.items) ? g.items : [];
        let subSum = 0;
        for (const si of subItems) {
          const st = Math.round(toPos(si?.tokens ?? si?.estimatedTokens ?? 0));
          if (st > 0) {
            const sKind = classifyInjectionKind(si.category || g.key, si.name || si.label) || gKind;
            pushItem(sKind, si.name || si.label || g.name, st, 'host_db');
            subSum += st;
          }
        }
        const rem = Math.round(toPos(g.tokens ?? g.totalTokens ?? 0) - subSum);
        if (rem > 0) {
          pushItem(gKind, g.name || g.label || g.key, rem, 'host_db');
        }
      }
    }

    if (!items.length) {
      const bdItems = Array.isArray(src.breakdown?.items)
        ? src.breakdown.items
        : (Array.isArray(src.timeline?.breakdown?.items) ? src.timeline.breakdown.items : []);
      for (const it of bdItems) {
        if (!it) continue;
        const iKind = classifyInjectionKind(it.key || it.category || it.id, it.label || it.name);
        if (!iKind) continue;
        const entries = Array.isArray(it.entries) ? it.entries : [];
        let entSum = 0;
        for (const ent of entries) {
          const et = Math.round(toPos(ent?.tokens ?? ent?.median ?? 0));
          if (et > 0) {
            const eKind = classifyInjectionKind(ent.category || it.key, ent.label || ent.name) || iKind;
            pushItem(eKind, ent.label || ent.name || it.label, et, 'breakdown');
            entSum += et;
          }
        }
        const rem = Math.round(toPos(it.median ?? it.tokens ?? 0) - entSum);
        if (rem > 0) {
          pushItem(iKind, it.label || it.name || it.key, rem, 'breakdown');
        }
      }
    }

    const totalTokens = byKind.rules + byKind.memory + byKind.skills + byKind.ephemeral;
    const denom = Math.max(1, toPos(packedTokens) || totalTokens);
    items.sort((a, b) => b.tokens - a.tokens);
    const enrichedItems = items.slice(0, 12).map((it) => ({
      ...it,
      pct: Number(((it.tokens / denom) * 100).toFixed(1))
    }));

    return {
      totalTokens,
      breakdownByKind: byKind,
      items: enrichedItems
    };
  }

  function extractCallsAndTrace(sessionData) {
    const src = sessionData && typeof sessionData === 'object' ? sessionData : {};
    const tl = src.timeline || src.sessionTimeline || src.tl || null;
    const rawCalls = Array.isArray(src.sessionCalls) && src.sessionCalls.length
      ? src.sessionCalls
      : (Array.isArray(src.calls) && src.calls.length
        ? src.calls
        : (Array.isArray(src.requests) && src.requests.length
          ? src.requests
          : (Array.isArray(tl?.calls) ? tl.calls : [])));
    const traceNodes = Array.isArray(src.executionTrace?.nodes) && src.executionTrace.nodes.length
      ? src.executionTrace.nodes
      : (Array.isArray(tl?.executionTrace?.nodes) ? tl.executionTrace.nodes : []);
    const turns = Array.isArray(src.turns) && src.turns.length
      ? src.turns
      : (Array.isArray(tl?.turns) ? tl.turns : []);
    return { tl, calls: rawCalls.filter(Boolean), traceNodes: traceNodes.filter(Boolean), turns: turns.filter(Boolean) };
  }

  function extractCurrentTurnAtomicSteps(calls, traceNodes, liveSignal, nowMs) {
    const steps = [];
    const seenIds = new Set();

    const latestTurnIdx = (() => {
      let maxT = 0;
      for (const c of calls) {
        const ti = Number(c?.turnIndex || 0);
        if (ti > maxT) maxT = ti;
      }
      for (const n of traceNodes) {
        const ti = Number(n?.turnIndex || 0);
        if (ti > maxT) maxT = ti;
      }
      return maxT;
    })();

    const relevantCalls = latestTurnIdx > 0
      ? calls.filter((c) => Number(c?.turnIndex || latestTurnIdx) === latestTurnIdx)
      : calls.slice(-6);

    const addStep = (raw, prevEndMs) => {
      if (!raw) return null;
      const toolName = String(raw.name || raw.toolName || raw.label || raw.program || '').trim();
      if (!toolName) return null;
      const id = String(raw.id || `${toolName}-${raw.stepIndex ?? steps.length}-${steps.length}`);
      if (seenIds.has(id)) return null;
      seenIds.add(id);

      const safetyGate = classifySafetyGate(toolName, raw.safetyGate || raw.gateType);
      const startMs = toPos(raw.startMs ?? raw.startedAtMs);
      const rawEndMs = toPos(raw.endMs ?? raw.endedAtMs);
      const endMs = rawEndMs > 0 && startMs > 0 ? Math.max(startMs, rawEndMs) : rawEndMs;
      const explicitExecMs = raw.durationMs != null
        ? Math.max(0, toNum(raw.durationMs, 0))
        : (raw.durationSec != null ? Math.max(0, Math.round(toNum(raw.durationSec, 0) * 1000)) : (startMs && endMs >= startMs ? endMs - startMs : 0));
      const statusRaw = String(raw.status || '').toLowerCase();
      const status = statusRaw === 'running' || statusRaw === 'active' || statusRaw === 'pending'
        ? 'running'
        : ((statusRaw === 'error' || statusRaw === 'failed' || (raw.exitCode != null && Number.isFinite(Number(raw.exitCode)) && Number(raw.exitCode) !== 0)) ? 'error' : 'ok');

      const execMs = status === 'running' && startMs > 0 && explicitExecMs <= 0
        ? Math.max(0, Math.round(nowMs - startMs))
        : Math.max(0, Math.round(explicitExecMs));

      let safetyMs = 0;
      let safetySource = 'attributed';
      if (raw.safetyReviewMs != null && Number.isFinite(Number(raw.safetyReviewMs)) && Number(raw.safetyReviewMs) >= 0) {
        safetyMs = Math.round(Number(raw.safetyReviewMs));
        safetySource = 'measured';
      } else if (safetyGate === 'cloud_review' && prevEndMs > 0 && startMs > prevEndMs) {
        const gap = startMs - prevEndMs;
        if (gap >= 600 && gap <= 3500) {
          safetyMs = Math.round(gap);
          safetySource = 'measured';
        } else {
          safetyMs = 1250;
          safetySource = 'attributed';
        }
      } else {
        safetyMs = safetyGate === 'local_allowlist' ? 7 : 1250;
        safetySource = 'attributed';
      }

      const outStr = String(raw.outputSummary || raw.output || '');
      const resultTokens = Math.round(
        toPos(raw.resultTokens ?? raw.returnTokens ?? raw.outputTokens)
        || (outStr ? Math.ceil(outStr.length / 3.6) : 0)
      );

      const step = {
        id,
        stepIndex: raw.stepIndex ?? (steps.length + 1),
        turnIndex: raw.turnIndex ?? (latestTurnIdx || 1),
        toolName,
        kind: detectToolKind(toolName),
        target: formatToolTarget(raw) || toolName,
        durationMs: execMs,
        status,
        safetyGate,
        safetyMs,
        safetySource,
        resultTokens,
        startMs: startMs || null,
        endMs: endMs || null
      };
      steps.push(step);
      return step;
    };

    let prevEndMs = 0;
    for (const c of relevantCalls) {
      const tcs = Array.isArray(c?.toolCalls) ? c.toolCalls : [];
      for (const tc of tcs) {
        const st = addStep({ ...tc, stepIndex: tc?.stepIndex ?? c?.stepIndex, turnIndex: c?.turnIndex }, prevEndMs);
        if (st?.endMs) prevEndMs = st.endMs;
      }
      if (!tcs.length && c?.endedAtMs) prevEndMs = toPos(c.endedAtMs);
    }

    if (!steps.length && traceNodes.length) {
      const toolNodes = traceNodes.filter((n) => {
        const cat = String(n?.category || n?.lane || '').toLowerCase();
        if (latestTurnIdx > 0 && Number(n?.turnIndex || latestTurnIdx) !== latestTurnIdx) return false;
        return cat === 'tool' || cat === 'command';
      });
      for (const tn of toolNodes) {
        const st = addStep(tn, prevEndMs);
        if (st?.endMs) prevEndMs = st.endMs;
      }
    }

    if (liveSignal && typeof liveSignal === 'object') {
      const liveToolName = String(liveSignal.activeToolName || liveSignal.toolName || '').trim();
      if (liveToolName) {
        const alreadyRunning = steps.find((s) => s.toolName === liveToolName && s.status === 'running');
        if (!alreadyRunning) {
          addStep({
            id: `live-tool-${liveToolName}`,
            stepIndex: liveSignal.stepIndex ?? (steps.length + 1),
            turnIndex: latestTurnIdx || 1,
            name: liveToolName,
            args: liveSignal.activeToolArgs || liveSignal.toolArgs || '',
            target: liveSignal.activeToolTarget || '',
            startMs: liveSignal.activeToolStartMs || liveSignal.startedAtMs || nowMs,
            durationMs: liveSignal.activeToolElapsedMs ?? (liveSignal.activeToolStartMs ? Math.max(0, nowMs - liveSignal.activeToolStartMs) : 0),
            safetyReviewMs: liveSignal.safetyReviewMs,
            safetyGate: liveSignal.safetyGateType,
            status: liveSignal.phase === 'safety_review' || liveSignal.phase === 'tool_exec' ? 'running' : 'ok'
          }, prevEndMs);
        }
      }
    }

    return { steps, latestTurnIdx, relevantCalls };
  }

  function extractSubagents(sessionData, traceNodes, liveSignal) {
    const out = [];
    const seen = new Set();
    const pushAgent = (a, idx) => {
      if (!a) return;
      const id = String(a.id || a.conversationId || a.callId || `sub-${idx}`);
      if (seen.has(id)) return;
      seen.add(id);
      const stRaw = String(a.status || a.state || 'done').toLowerCase();
      const status = (stRaw === 'running' || stRaw === 'working' || stRaw === 'active' || stRaw === 'streaming')
        ? 'running'
        : ((stRaw === 'error' || stRaw === 'failed') ? 'error' : 'done');
      out.push({
        id,
        role: String(a.role || a.label || a.name || a.typeName || 'subagent'),
        model: String(a.model || a.modelLabel || ''),
        status,
        elapsedMs: Math.round(toPos(a.elapsedMs ?? (toPos(a.durationSec) * 1000)))
      });
    };

    const liveList = Array.isArray(liveSignal?.subagents) ? liveSignal.subagents : [];
    liveList.forEach(pushAgent);

    const collab = sessionData?.agentCollabHub || sessionData?.agentFleetSummary || sessionData?.timeline?.agentCollabHub || null;
    if (Array.isArray(collab?.subagents)) {
      collab.subagents.forEach(pushAgent);
    } else if (Array.isArray(collab?.agents)) {
      collab.agents.filter((a) => a && a.role !== 'main' && !a.isPrimary).forEach(pushAgent);
    }

    if (!out.length && Array.isArray(traceNodes)) {
      traceNodes.filter((n) => n && (n.isSubcall || n.agentRole === 'subagent' || n.category === 'subagent')).forEach((n, idx) => {
        pushAgent({
          id: n.id || `trace-sub-${idx}`,
          role: n.label || 'subagent',
          model: n.modelLabel || '',
          status: n.status === 'error' ? 'error' : (n.status === 'running' ? 'running' : 'done'),
          durationSec: n.durationSec
        }, idx);
      });
    }
    return out;
  }

  function resolveActiveLayerFromSignal(liveSignal, contextCache, waitRateLimit, streamSplit, safetyAudit, atomicSteps, loopSummary, isRunning) {
    if (!isRunning) return null;
    const phase = String(liveSignal?.phase || '').toLowerCase();
    if (phase === 'hooks' || phase === 'l1' || phase === 'inject') return 'l1_hooks';
    if (phase === 'context' || phase === 'l2' || phase === 'cache' || phase === 'compacting') return 'l2_context';
    if (phase === 'ttft' || phase === 'waiting' || phase === 'rate_limit' || phase === 'backoff' || phase === 'l3') return 'l3_wait';
    if (phase === 'thinking' || phase === 'output' || phase === 'streaming' || phase === 'l4') return 'l4_stream';
    if (phase === 'safety_review' || phase === 'safety' || phase === 'l5') return 'l5_safety';
    if (phase === 'tool_exec' || phase === 'tool' || phase === 'l6') return 'l6_tools';
    if (phase === 'subagent_loop' || phase === 'subagent' || phase === 'loop' || phase === 'l7') return 'l7_loop';

    if (waitRateLimit.rateLimitActive) return 'l3_wait';
    if (loopSummary.subagentRunning > 0) return 'l7_loop';
    if (atomicSteps.some((s) => s.status === 'running')) return 'l6_tools';
    if (streamSplit.thinkingTokens > 0 || streamSplit.outputTokens > 0) return 'l4_stream';
    if (waitRateLimit.ttftMs > 0 || contextCache.packedTokens > 0) return 'l3_wait';
    return 'l2_context';
  }

  function buildKernelXraySnapshot(sessionData = {}, liveSignal = null) {
    const src = sessionData && typeof sessionData === 'object' ? sessionData : {};
    const sig = liveSignal && typeof liveSignal === 'object' ? liveSignal : (src.liveSignal && typeof src.liveSignal === 'object' ? src.liveSignal : {});
    const lang = resolveLang(sig.lang || src.lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN'));
    const nowMs = toPos(sig.nowMs ?? src.nowMs) || Date.now();

    const { tl, calls, traceNodes, turns } = extractCallsAndTrace(src);
    const activeCall = src.activeCall || (calls.length ? calls[calls.length - 1] : null);
    const prevCall = calls.length >= 2 ? calls[calls.length - 2] : null;
    const latest = src.latest || {};
    const modelLabel = String(
      sig.modelLabel
      || src.modelLabel
      || src.modelDisplay
      || src.model
      || activeCall?.actualModel
      || activeCall?.model
      || latest?.model
      || ''
    ).trim();

    const isRunning = Boolean(
      sig.isRunning === true
      || sig.isStreaming === true
      || sig.active === true
      || (sig.phase && sig.phase !== 'idle' && sig.phase !== 'done')
      || src.isStreaming === true
      || src.isRunning === true
      || String(src.scan?.cascadeStatus || '').toUpperCase().includes('RUNNING')
      || String(activeCall?.status || '').toLowerCase() === 'streaming'
      || String(activeCall?.status || '').toLowerCase() === 'running'
    );

    const cacheReadTokens = Math.round(toPos(
      sig.cacheReadTokens
      ?? activeCall?.cacheReadTokens
      ?? activeCall?.cacheTokens
      ?? src.cacheSummary?.cacheReadTokens
      ?? src.cacheWarmth?._input?.cacheReadTokens
      ?? latest?.cacheReadTokens
    ));
    const cacheWriteTokens = Math.round(toPos(
      sig.cacheWriteTokens
      ?? activeCall?.cacheWriteTokens
      ?? activeCall?.cacheCreationTokens
      ?? src.cacheSummary?.cacheWriteTokens
      ?? src.cacheWarmth?._input?.cacheWriteTokens
      ?? latest?.cacheWriteTokens
    ));
    const freshInputTokens = Math.round(toPos(
      sig.inputTokens
      ?? activeCall?.inputTokens
      ?? latest?.inputTokens
    ));
    const packedTokens = Math.round(toPos(
      sig.packedTokens
      ?? src.usedTokens
      ?? src.contextUsed
      ?? activeCall?.contextWindowTokens
      ?? activeCall?.contextTokens
      ?? latest?.actual
      ?? (cacheReadTokens + cacheWriteTokens + freshInputTokens)
    ));
    const limitTokens = Math.round(toPos(
      sig.limitTokens
      ?? src.limitTokens
      ?? src.contextBudget
      ?? activeCall?.windowTokens
      ?? latest?.budget
      ?? latest?.serviceLimit
    ));
    const usedPct = limitTokens > 0 && packedTokens > 0
      ? Number(Math.min(100, (packedTokens / limitTokens) * 100).toFixed(1))
      : null;

    const rawChangeEvents = Array.isArray(src.contextChangeEvents)
      ? src.contextChangeEvents
      : (Array.isArray(src.contextEvents)
        ? src.contextEvents
        : (Array.isArray(tl?.contextChangeEvents) ? tl.contextChangeEvents : []));
    const latestCompactEv = rawChangeEvents.slice().reverse().find((ev) => String(ev?.type || ev?.kind || '').toLowerCase().includes('compact')) || null;
    const compactionTriggered = Boolean(
      sig.compactionTriggered === true
      || (latestCompactEv && (!activeCall?.stepIndex || !latestCompactEv.stepIndex || Math.abs(Number(latestCompactEv.stepIndex) - Number(activeCall.stepIndex)) <= 2))
    );
    const compactionFreedTokens = Math.round(toPos(
      sig.compactionFreedTokens
      ?? latestCompactEv?.freedTokens
      ?? latestCompactEv?.releasedTokens
      ?? (latestCompactEv?.beforeTokens && latestCompactEv?.afterTokens ? Math.max(0, latestCompactEv.beforeTokens - latestCompactEv.afterTokens) : 0)
    ));

    const cacheDenom = cacheReadTokens + cacheWriteTokens + freshInputTokens;
    let cacheHitPct = null;
    if (sig.cacheHitPct != null && Number.isFinite(Number(sig.cacheHitPct))) {
      cacheHitPct = Math.max(0, Math.min(100, Math.round(Number(sig.cacheHitPct))));
    } else if (cacheDenom > 0 && (cacheReadTokens > 0 || cacheWriteTokens > 0)) {
      cacheHitPct = Math.round((cacheReadTokens / cacheDenom) * 100);
    } else if (packedTokens > 0 && cacheReadTokens > 0) {
      cacheHitPct = Math.min(100, Math.round((cacheReadTokens / packedTokens) * 100));
    } else if (src.cacheSummary?.hitRatePct != null && Number.isFinite(Number(src.cacheSummary.hitRatePct))) {
      cacheHitPct = Math.round(Number(src.cacheSummary.hitRatePct));
    } else {
      cacheHitPct = 0;
    }

    const cacheRebuildTokens = cacheWriteTokens > 0
      ? cacheWriteTokens
      : (packedTokens > 0 && cacheHitPct < 50 ? Math.max(0, packedTokens - cacheReadTokens) : 0);

    const cacheStatus = compactionTriggered
      ? 'compacted_rebuild'
      : (cacheHitPct >= 70 ? 'cache_hit' : (cacheRebuildTokens > 0 ? 'cache_miss_rebuild' : 'partial_rebuild'));

    const contextCache = {
      packedTokens,
      limitTokens,
      usedPct,
      cacheHitPct,
      cacheReadTokens,
      cacheWriteTokens,
      cacheRebuildTokens,
      compactionTriggered,
      compactionFreedTokens,
      status: cacheStatus
    };

    const injections = extractHiddenInjections(src, packedTokens);
    const l1DurationMs = Math.round(
      toPos(sig.hookDurationMs ?? src.hookDurationMs)
      || (injections.totalTokens > 0 ? Math.min(95, Math.max(14, Math.round(12 + injections.items.length * 4))) : (packedTokens > 0 ? 15 : 0))
    );
    const l2DurationMs = Math.round(
      toPos(sig.contextAssembleMs ?? src.contextAssembleMs)
      || (compactionTriggered ? 420 : (packedTokens > 0 ? Math.min(260, Math.max(24, Math.round(packedTokens / 4000))) : 0))
    );

    const statusCode = Number(sig.httpStatus ?? activeCall?.httpStatus ?? activeCall?.statusCode ?? 0) || null;
    const rateLimitBackoffMs = Math.round(toPos(
      sig.rateLimitBackoffMs
      ?? activeCall?.rateLimitBackoffMs
      ?? activeCall?.backoffMs
      ?? (statusCode === 429 ? (sig.ttftElapsedMs || 2400) : 0)
    ));
    const retryCount = Math.round(toPos(
      sig.rateLimitRetryCount
      ?? sig.retryCount
      ?? activeCall?.retryCount
      ?? (rateLimitBackoffMs > 0 || statusCode === 429 ? 1 : 0)
    ));
    const rateLimitActive = Boolean(
      sig.rateLimitActive === true
      || sig.phase === 'rate_limit'
      || statusCode === 429
      || rateLimitBackoffMs > 0
      || retryCount > 0
    );
    const ttftMs = Math.round(toPos(
      sig.ttftMs
      ?? sig.ttftElapsedMs
      ?? activeCall?.ttftMs
      ?? (toPos(activeCall?.ttftSec) * 1000)
      ?? (toPos(src.timingSummary?.avgTtftSec) * 1000)
      ?? (toPos(turns[turns.length - 1]?.ttftSec) * 1000)
    ));
    const waitKind = rateLimitActive ? 'rate_limit' : (ttftMs > 0 ? 'ttft' : 'idle');
    const l3DurationMs = ttftMs + rateLimitBackoffMs;
    const waitRateLimit = {
      ttftMs,
      rateLimitBackoffMs,
      retryCount,
      rateLimitActive,
      waitKind,
      statusCode
    };

    const thinkingTokens = Math.round(toPos(
      sig.thinkingTokens
      ?? activeCall?.thinkingTokens
      ?? activeCall?.reasoningTokens
      ?? latest?.thinkingTokens
      ?? traceNodes.filter((n) => n?.category === 'thinking').reduce((s, n) => s + toPos(n.tokens), 0)
    ));
    const outputTokens = Math.round(toPos(
      sig.outputTokens
      ?? activeCall?.outputTokens
      ?? latest?.outputTokens
      ?? traceNodes.filter((n) => n?.category === 'assistant').reduce((s, n) => s + toPos(n.outputTokens ?? n.tokens), 0)
    ));
    const callTotalMs = Math.round(toPos(
      activeCall?.durationMs
      ?? (toPos(activeCall?.durationSec) * 1000)
      ?? (toPos(turns[turns.length - 1]?.durationSec) * 1000)
    ));
    const rawStreamBudgetMs = Math.max(0, callTotalMs - ttftMs);
    let thinkingMs = Math.round(toPos(
      sig.thinkingMs
      ?? activeCall?.thinkingMs
      ?? (toPos(activeCall?.thinkingSec) * 1000)
      ?? traceNodes.filter((n) => n?.category === 'thinking').reduce((s, n) => s + Math.round(toPos(n.durationSec) * 1000), 0)
    ));
    let outputMs = Math.round(toPos(
      sig.outputMs
      ?? activeCall?.outputMs
      ?? (toPos(activeCall?.outputSec) * 1000)
      ?? (toPos(activeCall?.streamingSec) * 1000)
    ));
    if (thinkingMs === 0 && outputMs === 0 && rawStreamBudgetMs > 0) {
      const tokTot = thinkingTokens + outputTokens;
      if (tokTot > 0 && thinkingTokens > 0) {
        thinkingMs = Math.round(rawStreamBudgetMs * (thinkingTokens / tokTot));
        outputMs = Math.max(0, rawStreamBudgetMs - thinkingMs);
      } else {
        outputMs = rawStreamBudgetMs;
      }
    } else if (thinkingMs > 0 && outputMs === 0 && outputTokens > 0 && rawStreamBudgetMs > thinkingMs) {
      outputMs = rawStreamBudgetMs - thinkingMs;
    }

    const baseTps = toPos(sig.thinkingTps ?? sig.tps ?? activeCall?.streamingTps ?? activeCall?.tps ?? turns[turns.length - 1]?.tps);
    const thinkingTps = Math.round(
      toPos(sig.thinkingTps)
      || (thinkingTokens > 0 && thinkingMs > 0 ? (thinkingTokens / (thinkingMs / 1000)) : baseTps)
    );
    const outputTps = Math.round(
      toPos(sig.outputTps)
      || (outputTokens > 0 && outputMs > 0 ? (outputTokens / (outputMs / 1000)) : baseTps)
    );
    const streamSumMs = thinkingMs + outputMs;
    const thinkingSharePct = streamSumMs > 0 ? Math.round((thinkingMs / streamSumMs) * 100) : (thinkingTokens > 0 ? 100 : 0);
    const outputSharePct = streamSumMs > 0 ? Math.max(0, 100 - thinkingSharePct) : (outputTokens > 0 ? 100 : 0);
    const thinkingEffort = detectThinkingEffort(modelLabel, activeCall, sig);
    const l4DurationMs = streamSumMs;
    const streamSplit = {
      thinkingTokens,
      outputTokens,
      thinkingTps,
      outputTps,
      thinkingEffort,
      thinkingMs,
      outputMs,
      thinkingSharePct,
      outputSharePct
    };

    const { steps: atomicSteps, relevantCalls } = extractCurrentTurnAtomicSteps(calls, traceNodes, sig, nowMs);
    let localAllowlistCount = 0;
    let localAllowlistMs = 0;
    let cloudReviewCount = 0;
    let cloudReviewMs = 0;
    const safetyItems = [];
    for (const st of atomicSteps) {
      if (st.safetyGate === 'local_allowlist') {
        localAllowlistCount += 1;
        localAllowlistMs += st.safetyMs;
      } else {
        cloudReviewCount += 1;
        cloudReviewMs += st.safetyMs;
      }
      safetyItems.push({
        id: st.id,
        toolName: st.toolName,
        gate: st.safetyGate,
        durationMs: st.safetyMs,
        source: st.safetySource
      });
    }
    const totalSafetyMs = localAllowlistMs + cloudReviewMs;
    const l5DurationMs = totalSafetyMs;
    const l6DurationMs = atomicSteps.reduce((acc, st) => acc + Math.max(0, st.durationMs || 0), 0);

    const subagents = extractSubagents(src, traceNodes, sig);
    const subagentRunning = subagents.filter((a) => a.status === 'running').length;
    const subagentDone = subagents.filter((a) => a.status === 'done').length;
    const loopCount = Math.max(
      Math.round(toPos(sig.loopCount)),
      relevantCalls.length > 1 ? relevantCalls.length : (atomicSteps.length > 0 ? Math.max(1, relevantCalls.length) : 0)
    );
    const stepReturnSum = atomicSteps.reduce((acc, st) => acc + toPos(st.resultTokens), 0);
    const ctxDeltaFromPrev = (activeCall && prevCall && toPos(activeCall.contextWindowTokens) > toPos(prevCall.contextWindowTokens))
      ? Math.round(toPos(activeCall.contextWindowTokens) - toPos(prevCall.contextWindowTokens))
      : 0;
    const toolReturnAddedTokens = Math.round(
      toPos(sig.toolReturnAddedTokens)
      || stepReturnSum
      || (atomicSteps.length > 0 ? ctxDeltaFromPrev : 0)
    );
    const subagentElapsedMax = subagents.reduce((mx, a) => Math.max(mx, toPos(a.elapsedMs)), 0);
    const l7DurationMs = Math.round(
      toPos(sig.loopDurationMs)
      || subagentElapsedMax
      || (loopCount > 0 ? Math.min(360, loopCount * 45) : 0)
    );
    const loopSummary = {
      toolReturnAddedTokens,
      loopCount,
      subagentTotal: subagents.length,
      subagentRunning,
      subagentDone,
      subagents
    };

    const totalLayerMs = Math.max(0, l1DurationMs + l2DurationMs + l3DurationMs + l4DurationMs + l5DurationMs + l6DurationMs + l7DurationMs);
    const startedAtMsSafe = toPos(sig.startedAtMs);
    const elapsedMs = Math.max(0, Math.round(
      toPos(sig.elapsedMs)
      || (isRunning && startedAtMsSafe > 0 && nowMs >= startedAtMsSafe ? Math.max(totalLayerMs, nowMs - startedAtMsSafe) : totalLayerMs)
    ));

    const safetyAudit = {
      localAllowlistCount,
      localAllowlistMs,
      localAvgMs: localAllowlistCount > 0 ? Math.round(localAllowlistMs / localAllowlistCount) : 7,
      cloudReviewCount,
      cloudReviewMs,
      cloudAvgMs: cloudReviewCount > 0 ? Math.round(cloudReviewMs / cloudReviewCount) : 0,
      totalSafetyMs,
      ratioPct: totalLayerMs > 0 ? Number(((totalSafetyMs / totalLayerMs) * 100).toFixed(1)) : 0,
      items: safetyItems
    };

    const activeLayerId = resolveActiveLayerFromSignal(
      sig, contextCache, waitRateLimit, streamSplit, safetyAudit, atomicSteps, loopSummary, isRunning
    );
    const activeLayerIdx = activeLayerId
      ? (LAYER_DEFS.find((d) => d.id === activeLayerId)?.index || 2)
      : 0;

    const rawDurations = [l1DurationMs, l2DurationMs, l3DurationMs, l4DurationMs, l5DurationMs, l6DurationMs, l7DurationMs];
    const hasAnyData = packedTokens > 0 || injections.totalTokens > 0 || atomicSteps.length > 0 || totalLayerMs > 0 || isRunning;

    const buildLayerStatus = (idx, durMs) => {
      if (isRunning) {
        if (idx < activeLayerIdx) return 'done';
        if (idx === activeLayerIdx) {
          if (idx === 3 && rateLimitActive) return 'warn';
          return 'active';
        }
        return 'pending';
      }
      if (idx === 3 && rateLimitActive) return 'warn';
      if (idx === 6 && atomicSteps.some((s) => s.status === 'error')) return 'error';
      return durMs > 0 ? 'done' : 'idle';
    };

    const layerHeadlines = [
      injections.totalTokens > 0
        ? kxT(lang, 'kernelXray.injSummary', { tok: formatTokCompact(injections.totalTokens), count: injections.items.length })
        : kxT(lang, 'kernelXray.injEmpty'),
      packedTokens > 0
        ? `${kxT(lang, 'kernelXray.ctxPacked', { tok: formatTokCompact(packedTokens) })} · ${kxT(lang, 'kernelXray.ctxCacheHit', { pct: cacheHitPct })}`
        : kxT(lang, 'kernelXray.ctxNoCompact'),
      rateLimitActive
        ? kxT(lang, 'kernelXray.waitRateLimit', { dur: formatDurCompact(rateLimitBackoffMs), n: retryCount })
        : (ttftMs > 0 ? kxT(lang, 'kernelXray.waitTtft', { dur: formatDurCompact(ttftMs) }) : kxT(lang, 'kernelXray.waitClean')),
      (thinkingTps > 0 || outputTps > 0)
        ? `${kxT(lang, 'kernelXray.streamRate', { tps: thinkingTps || outputTps })} · ${kxT(lang, 'kernelXray.streamEffort', { level: thinkingEffort })}`
        : kxT(lang, 'kernelXray.streamShare', { thinkPct: thinkingSharePct, outPct: outputSharePct }),
      cloudReviewCount > 0
        ? `${kxT(lang, 'kernelXray.safetyBadgeCloud')} ${formatDurCompact(cloudReviewMs)} (${cloudReviewCount})`
        : (localAllowlistCount > 0
          ? `${kxT(lang, 'kernelXray.safetyBadgeLocal')} ${formatDurCompact(localAllowlistMs)} (${localAllowlistCount})`
          : kxT(lang, 'kernelXray.safetyLocalDesc')),
      atomicSteps.length > 0
        ? `${atomicSteps[atomicSteps.length - 1].toolName} · ${kxT(lang, 'kernelXray.safetyCountCalls', { n: atomicSteps.length })}`
        : kxT(lang, 'kernelXray.stepsEmpty'),
      subagents.length > 0
        ? kxT(lang, 'kernelXray.loopSubagents', { running: subagentRunning, total: subagents.length })
        : (loopCount > 0
          ? `${kxT(lang, 'kernelXray.loopRounds', { n: loopCount })} · ${kxT(lang, 'kernelXray.loopAddedCtx', { tok: formatTokCompact(toolReturnAddedTokens) })}`
          : kxT(lang, 'kernelXray.loopNoSubagents'))
    ];

    const layerDetails = [
      `${kxT(lang, 'kernelXray.injRules')} ${formatTokCompact(injections.breakdownByKind.rules)} · ${kxT(lang, 'kernelXray.injMemory')} ${formatTokCompact(injections.breakdownByKind.memory)} · ${kxT(lang, 'kernelXray.injSkills')} ${formatTokCompact(injections.breakdownByKind.skills)}`,
      compactionTriggered
        ? kxT(lang, 'kernelXray.ctxCompacted', { tok: formatTokCompact(compactionFreedTokens) })
        : (cacheRebuildTokens > 0 ? kxT(lang, 'kernelXray.ctxCacheRebuild', { tok: formatTokCompact(cacheRebuildTokens) }) : kxT(lang, 'kernelXray.ctxNoCompact')),
      `${kxT(lang, 'kernelXray.waitTtft', { dur: formatDurCompact(ttftMs) })} · ${rateLimitActive ? kxT(lang, 'kernelXray.waitRateLimit', { dur: formatDurCompact(rateLimitBackoffMs), n: retryCount }) : kxT(lang, 'kernelXray.waitClean')}`,
      `${kxT(lang, 'kernelXray.streamShare', { thinkPct: thinkingSharePct, outPct: outputSharePct })} · ${formatTokCompact(thinkingTokens)} / ${formatTokCompact(outputTokens)}`,
      `${kxT(lang, 'kernelXray.safetyBadgeLocal')} ${localAllowlistCount} (${formatDurCompact(localAllowlistMs)}) · ${kxT(lang, 'kernelXray.safetyBadgeCloud')} ${cloudReviewCount} (${formatDurCompact(cloudReviewMs)})`,
      atomicSteps.length > 0 ? atomicSteps[atomicSteps.length - 1].target : kxT(lang, 'kernelXray.stepsEmpty'),
      `${kxT(lang, 'kernelXray.loopRounds', { n: loopCount })} · ${kxT(lang, 'kernelXray.loopAddedCtx', { tok: formatTokCompact(toolReturnAddedTokens) })}`
    ];

    const denomMs = Math.max(1, totalLayerMs);
    let bottleneckLayerCode = null;
    let maxDur = 0;

    const layers = LAYER_DEFS.map((def, i) => {
      const durMs = rawDurations[i];
      if (durMs > maxDur) {
        maxDur = durMs;
        bottleneckLayerCode = def.code;
      }
      const sharePct = totalLayerMs > 0 ? Number(((durMs / denomMs) * 100).toFixed(1)) : 0;
      return {
        id: def.id,
        code: def.code,
        index: def.index,
        name: kxT(lang, def.nameKey),
        shortName: kxT(lang, def.shortKey),
        color: def.color,
        status: buildLayerStatus(def.index, durMs),
        durationMs: durMs,
        sharePct,
        headline: layerHeadlines[i],
        detailLine: layerDetails[i]
      };
    });

    const activeLayerObj = layers.find((l) => l.id === activeLayerId) || null;
    const activeLayerCode = activeLayerObj ? activeLayerObj.code : (bottleneckLayerCode || 'L1');
    const activeActionText = activeLayerObj
      ? `${activeLayerObj.shortName} · ${activeLayerObj.headline}`
      : (hasAnyData
        ? kxT(lang, 'kernelXray.readyLine', {
          dur: formatDurCompact(elapsedMs),
          cachePct: cacheHitPct,
          safetyDur: formatDurCompact(totalSafetyMs),
          tools: atomicSteps.length
        })
        : kxT(lang, 'kernelXray.emptyTitle'));

    let chatMicroBadgeText = '';
    if (isRunning) {
      if (activeLayerId === 'l1_hooks') {
        chatMicroBadgeText = kxT(lang, 'kernelXray.chatBadgeHooks', { tok: formatTokCompact(injections.totalTokens) });
      } else if (activeLayerId === 'l2_context' || (activeLayerId === 'l3_wait' && !rateLimitActive)) {
        chatMicroBadgeText = kxT(lang, 'kernelXray.chatBadgeCtxWait', { tok: formatTokCompact(packedTokens), pct: cacheHitPct });
      } else if (activeLayerId === 'l3_wait' && rateLimitActive) {
        chatMicroBadgeText = kxT(lang, 'kernelXray.chatBadgeRateLimit', { dur: formatDurCompact(rateLimitBackoffMs || elapsedMs), n: Math.max(1, retryCount) });
      } else if (activeLayerId === 'l4_stream') {
        chatMicroBadgeText = kxT(lang, 'kernelXray.chatBadgeStream', { tps: thinkingTps || outputTps || 0, effort: thinkingEffort });
      } else if (activeLayerId === 'l5_safety') {
        const curSafetyMs = toPos(sig.safetyReviewMs) || (cloudReviewMs > 0 ? cloudReviewMs : 1200);
        chatMicroBadgeText = kxT(lang, 'kernelXray.chatBadgeSafety', { dur: formatDurCompact(curSafetyMs) });
      } else if (activeLayerId === 'l6_tools') {
        const curStep = atomicSteps.find((s) => s.status === 'running') || atomicSteps[atomicSteps.length - 1] || null;
        chatMicroBadgeText = kxT(lang, 'kernelXray.chatBadgeTool', {
          tool: curStep?.toolName || String(sig.activeToolName || 'tool'),
          dur: formatDurCompact(curStep?.durationMs || elapsedMs)
        });
      } else if (activeLayerId === 'l7_loop') {
        chatMicroBadgeText = kxT(lang, 'kernelXray.chatBadgeLoop', { n: Math.max(1, loopCount), running: subagentRunning });
      }
    }

    const readySummaryText = kxT(lang, 'kernelXray.readyLine', {
      dur: formatDurCompact(elapsedMs),
      cachePct: cacheHitPct,
      safetyDur: formatDurCompact(totalSafetyMs),
      tools: atomicSteps.length
    });

    return {
      schemaVersion: 1,
      lang,
      sessionId: String(src.sessionId || src.route || ''),
      modelLabel,
      hasAnyData,
      isRunning,
      activeLayerId,
      activeLayerCode,
      activeActionText,
      elapsedMs,
      totalLayerMs,
      bottleneckLayerCode,
      layers,
      injections,
      contextCache,
      waitRateLimit,
      streamSplit,
      safetyAudit,
      atomicSteps,
      loopSummary,
      chatMicroBadgeText,
      readySummaryText,
      generatedAtMs: nowMs
    };
  }

  function computeKernelXraySignature(snap) {
    if (!snap || typeof snap !== 'object') return 'empty';
    const layerSig = Array.isArray(snap.layers)
      ? snap.layers.map((l) => `${l.code}:${l.status}:${l.durationMs}:${l.sharePct}`).join(',')
      : '';
    const steps = Array.isArray(snap.atomicSteps) ? snap.atomicSteps : [];
    const stepsSig = steps.length
      ? `${steps.length}:${steps.map((s) => `${s.id}@${s.status}@${s.durationMs}@${s.safetyMs}@${s.resultTokens}`).join(';')}`
      : '0';
    const subs = Array.isArray(snap.loopSummary?.subagents) ? snap.loopSummary.subagents : [];
    const subSig = subs.map((a) => `${a.id}:${a.status}:${a.elapsedMs}`).join(',');
    const inj = snap.injections || {};
    const injSig = `${inj.totalTokens || 0}:${Array.isArray(inj.items) ? inj.items.map((i) => `${i.kind}:${i.label}:${i.tokens}`).join(',') : ''}`;
    const ctx = snap.contextCache || {};
    const wait = snap.waitRateLimit || {};
    const stream = snap.streamSplit || {};
    return [
      snap.lang || '',
      snap.sessionId || '',
      snap.modelLabel || '',
      snap.hasAnyData ? '1' : '0',
      snap.isRunning ? '1' : '0',
      snap.activeLayerId || '',
      snap.bottleneckLayerCode || '',
      snap.elapsedMs || 0,
      snap.totalLayerMs || 0,
      ctx.packedTokens || 0,
      ctx.cacheHitPct || 0,
      ctx.compactionTriggered ? '1' : '0',
      ctx.compactionFreedTokens || 0,
      wait.ttftMs || 0,
      wait.rateLimitBackoffMs || 0,
      wait.retryCount || 0,
      stream.thinkingTokens || 0,
      stream.outputTokens || 0,
      stream.thinkingTps || 0,
      stream.outputTps || 0,
      stream.thinkingEffort || '',
      layerSig,
      injSig,
      stepsSig,
      `${snap.loopSummary?.loopCount || 0}:${snap.loopSummary?.toolReturnAddedTokens || 0}:${subSig}`
    ].join('|');
  }

  const chatBadgeSyncCache = new WeakMap();
  const EMPTY_SCAN_COOLDOWN_MS = 1800;
  const SPLIT_PANE_ID_ATTRS = Object.freeze([
    'data-ag-cascade-id',
    'data-cascade-id',
    'data-session-id',
    'data-conversation-id'
  ]);
  const STREAMING_CONTENT_TAGS = new Set([
    'PRE',
    'CODE',
    'KBD',
    'SAMP',
    'TABLE',
    'TBODY',
    'THEAD',
    'TFOOT',
    'TR',
    'TD',
    'TH',
    'BLOCKQUOTE',
    'UL',
    'OL',
    'LI',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'TEXTAREA',
    'SVG',
    'PATH',
    'CANVAS',
    'MATH'
  ]);
  const STREAMING_CONTENT_CLASS_RE = /(?:^|[\s_-])(?:markdown(?:-body|-content)?|prose|hljs|prism|shiki|monaco|cm-editor|cm-content|cm-line|code-?block|code-editor|syntax-highlight|katex|mermaid)(?:$|[\s_-])/i;
  const STREAMING_CONTENT_TESTID_RE = /(?:code-?block|markdown|message-content|thinking-content|reasoning-content)/i;

  function ensureChatBadgeStyle(doc) {
    if (!doc || typeof doc.createElement !== 'function') return;
    if (doc.getElementById?.(CHAT_BADGE_STYLE_ID)) return;
    const head = doc.head || doc.documentElement || doc.body;
    if (!head || typeof head.appendChild !== 'function') return;
    const style = doc.createElement('style');
    style.id = CHAT_BADGE_STYLE_ID;
    style.setAttribute('data-ag-plugin-owned', 'true');
    style.textContent = `
      .${CHAT_BADGE_CLASS} {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-left: 6px;
        font: inherit;
        font-size: 0.92em;
        font-weight: 400;
        line-height: inherit;
        color: currentColor;
        opacity: 0.68;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        vertical-align: baseline;
        pointer-events: none;
        user-select: none;
        transform: translate3d(0, 0, 0);
        transition: opacity 160ms cubic-bezier(0.22, 1, 0.36, 1), transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .${CHAT_BADGE_CLASS}[data-kx-motion-paused="true"] {
        animation-play-state: paused !important;
        transition: none !important;
      }
      @media (prefers-reduced-motion: reduce) {
        .${CHAT_BADGE_CLASS} {
          animation: none !important;
          transition: none !important;
        }
      }
    `;
    head.appendChild(style);
  }

  function isInsidePluginOwnedTree(el) {
    let cur = el;
    while (cur) {
      if (typeof cur.getAttribute === 'function') {
        if (cur.getAttribute('data-ag-plugin-owned') === 'true') return true;
        if (cur.getAttribute(CHAT_BADGE_ATTR) === 'true') return true;
        const id = cur.getAttribute('id') || cur.id || '';
        if (id === 'ag-compact-right-pane-root' || id === 'ag-context-meter-host') return true;
        const cls = String(cur.className || '');
        if (cls.includes('om-trace-root') || cls.includes('ag-cp-kx-wrap')) return true;
      }
      cur = cur.parentElement || cur.parentNode || null;
    }
    return false;
  }

  function isInsideStreamingContent(node) {
    let cur = node && node.nodeType === 1 ? node : (node?.parentElement || node?.parentNode || null);
    while (cur) {
      if (cur.nodeType === 1) {
        const tag = String(cur.tagName || '').toUpperCase();
        if (STREAMING_CONTENT_TAGS.has(tag)) return true;
        if (typeof cur.getAttribute === 'function') {
          if (cur.getAttribute('contenteditable') === 'true') return true;
          const role = String(cur.getAttribute('role') || '').toLowerCase();
          if (role === 'textbox' || role === 'code') return true;
          const testId = String(cur.getAttribute('data-testid') || '');
          if (testId && STREAMING_CONTENT_TESTID_RE.test(testId)) return true;
        }
        const cls = String(cur.className || '');
        if (cls && STREAMING_CONTENT_CLASS_RE.test(cls)) return true;
      }
      cur = cur.parentElement || cur.parentNode || null;
    }
    return false;
  }

  function extractOwnLabelText(el) {
    if (!el) return '';
    const rawChildren = el.childNodes && typeof el.childNodes.length === 'number'
      ? Array.from(el.childNodes)
      : (el.children && typeof el.children.length === 'number' ? Array.from(el.children) : []);
    let hasElementNonBadgeChild = false;
    let directText = '';
    for (const ch of rawChildren) {
      if (!ch) continue;
      if (ch.nodeType === 3 || (ch.tagName === undefined && typeof ch.nodeValue === 'string')) {
        directText += String(ch.nodeValue ?? ch.textContent ?? '');
      } else if (typeof ch.getAttribute === 'function' && ch.getAttribute(CHAT_BADGE_ATTR) === 'true') {
        continue;
      } else if (ch.tagName) {
        hasElementNonBadgeChild = true;
      }
    }
    if (!hasElementNonBadgeChild) {
      const candidate = (directText || String(el.textContent || '')).trim();
      return candidate;
    }
    return '';
  }

  function isNodeConnectedSafe(node) {
    if (!node) return false;
    return node.isConnected === undefined ? true : node.isConnected === true;
  }

  function isNodeContainedIn(ancestor, target) {
    if (!ancestor || !target) return false;
    if (ancestor === target) return true;
    if (typeof ancestor.contains === 'function') {
      try {
        return Boolean(ancestor.contains(target));
      } catch { }
    }
    let cur = target;
    while (cur) {
      if (cur === ancestor) return true;
      cur = cur.parentElement || cur.parentNode || null;
    }
    return false;
  }

  function normalizeSessionIdValue(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    const qIdx = str.indexOf('?');
    if (qIdx >= 0) {
      const searchPart = str.slice(qIdx + 1).split('#')[0];
      const focusedMatch = searchPart.match(/(?:^|&)focused=([^&]+)/);
      if (focusedMatch && focusedMatch[1]) {
        try {
          return decodeURIComponent(focusedMatch[1]).trim();
        } catch {
          return focusedMatch[1].trim();
        }
      }
    }
    const cleanPath = str.split('?')[0].split('#')[0].trim();
    const routeMatch = cleanPath.match(/\/c\/([^/]+)/);
    const candidate = routeMatch ? routeMatch[1] : cleanPath;
    if (!candidate || candidate.includes('+')) return '';
    return candidate;
  }

  function extractRouteSplitInfo(doc, opts) {
    const loc = opts?.window?.location || doc?.defaultView?.location || (typeof window !== 'undefined' ? window.location : null);
    if (!loc) return { paneIds: [], focusedId: '' };
    const pathname = String(loc.pathname || '');
    const search = String(loc.search || '');
    const paneIds = [];
    const routeMatch = pathname.match(/\/c\/([^/?#]+)/);
    if (routeMatch && routeMatch[1]) {
      for (const part of routeMatch[1].split('+')) {
        const clean = String(part || '').trim();
        if (clean) paneIds.push(clean);
      }
    }
    let focusedId = '';
    const focusedMatch = search.match(/(?:^\?|&)focused=([^&#]+)/);
    if (focusedMatch && focusedMatch[1]) {
      try {
        focusedId = decodeURIComponent(focusedMatch[1]).trim();
      } catch {
        focusedId = focusedMatch[1].trim();
      }
    }
    return { paneIds, focusedId };
  }

  function readSingleElementSessionId(el) {
    if (!el || typeof el.getAttribute !== 'function') return '';
    for (const attr of SPLIT_PANE_ID_ATTRS) {
      const val = normalizeSessionIdValue(el.getAttribute(attr));
      if (val) return val;
    }
    return '';
  }

  function readExplicitPaneSessionId(pane, allPanes) {
    if (!pane) return '';
    const ownId = readSingleElementSessionId(pane);
    if (ownId) return ownId;
    let cur = pane.parentElement || pane.parentNode || null;
    for (let depth = 0; depth < 6 && cur; depth += 1) {
      if (cur.nodeType === 1) {
        const wrapsOther = Array.isArray(allPanes) && allPanes.some((other) => other && other !== pane && isNodeContainedIn(cur, other));
        if (wrapsOther) break;
        const ancId = readSingleElementSessionId(cur);
        if (ancId) return ancId;
      }
      cur = cur.parentElement || cur.parentNode || null;
    }
    return '';
  }

  function isPaneFocused(pane, allPanes, doc) {
    if (!pane || typeof pane.getAttribute !== 'function') return false;
    if (pane.getAttribute('data-focused') === 'true' || pane.getAttribute('data-active') === 'true') return true;
    let cur = pane.parentElement || pane.parentNode || null;
    for (let depth = 0; depth < 6 && cur; depth += 1) {
      if (cur.nodeType === 1) {
        const wrapsOther = Array.isArray(allPanes) && allPanes.some((other) => other && other !== pane && isNodeContainedIn(cur, other));
        if (wrapsOther) break;
        if (typeof cur.getAttribute === 'function' && (cur.getAttribute('data-focused') === 'true' || cur.getAttribute('data-active') === 'true')) {
          return true;
        }
      }
      cur = cur.parentElement || cur.parentNode || null;
    }
    const activeEl = doc?.activeElement || null;
    if (activeEl && isNodeContainedIn(pane, activeEl)) {
      const alsoInOther = Array.isArray(allPanes) && allPanes.some((other) => other && other !== pane && isNodeContainedIn(other, activeEl));
      if (!alsoInOther) return true;
    }
    return false;
  }

  function listVisibleChatPanes(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    const selectors = [
      '[data-testid="conversation-view"]',
      '[data-testid="chat-pane"]',
      '[data-pane-id]'
    ];
    for (const sel of selectors) {
      let raw = [];
      try {
        raw = Array.from(doc.querySelectorAll(sel) || []);
      } catch {
        raw = [];
      }
      const visible = raw.filter((el) => el && el.nodeType === 1 && el.hidden !== true && isNodeConnectedSafe(el) && !isInsidePluginOwnedTree(el));
      if (visible.length > 0) {
        return visible.filter((cand) => !visible.some((other) => other !== cand && isNodeContainedIn(cand, other)));
      }
    }
    return [];
  }

  function resolveChatBadgeScope(doc, snap, opts = {}) {
    const requestedSessionId = normalizeSessionIdValue(
      opts?.sessionId || snap?.sessionId || snap?.conversationId || snap?.cascadeId || ''
    );
    const routeInfo = extractRouteSplitInfo(doc, opts);
    const explicitScope = opts?.container || opts?.scopeEl || opts?.paneEl || snap?.container || snap?.scopeEl || snap?.paneEl || null;
    if (explicitScope && isNodeConnectedSafe(explicitScope) && explicitScope.hidden !== true) {
      const explicitSid = requestedSessionId || readExplicitPaneSessionId(explicitScope, [explicitScope]);
      return {
        root: explicitScope,
        isolated: true,
        multiPane: false,
        sessionId: explicitSid,
        requestedSessionId,
        routeFocusedId: routeInfo.focusedId,
        unmatchedSession: false
      };
    }

    const panes = listVisibleChatPanes(doc);
    if (panes.length === 0) {
      return {
        root: doc,
        isolated: false,
        multiPane: false,
        sessionId: requestedSessionId,
        requestedSessionId,
        routeFocusedId: routeInfo.focusedId,
        unmatchedSession: false
      };
    }

    const paneMeta = panes.map((pane, idx) => {
      const explicitSid = readExplicitPaneSessionId(pane, panes);
      const slotSid = (!explicitSid && routeInfo.paneIds.length === panes.length) ? routeInfo.paneIds[idx] : '';
      return {
        pane,
        sessionId: explicitSid || slotSid || ''
      };
    });

    if (panes.length === 1) {
      const only = paneMeta[0];
      if (requestedSessionId && only.sessionId && only.sessionId !== requestedSessionId) {
        return {
          root: null,
          isolated: true,
          multiPane: false,
          sessionId: requestedSessionId,
          requestedSessionId,
          routeFocusedId: routeInfo.focusedId,
          unmatchedSession: true
        };
      }
      return {
        root: only.pane,
        isolated: true,
        multiPane: false,
        sessionId: requestedSessionId || only.sessionId,
        requestedSessionId,
        routeFocusedId: routeInfo.focusedId,
        unmatchedSession: false
      };
    }

    if (requestedSessionId) {
      const bySession = paneMeta.find((item) => item.sessionId === requestedSessionId);
      if (bySession) {
        return {
          root: bySession.pane,
          isolated: true,
          multiPane: true,
          sessionId: requestedSessionId,
          requestedSessionId,
          routeFocusedId: routeInfo.focusedId,
          unmatchedSession: false
        };
      }
      const anyExplicitSid = paneMeta.some((item) => Boolean(item.sessionId));
      if (anyExplicitSid) {
        return {
          root: null,
          isolated: true,
          multiPane: true,
          sessionId: requestedSessionId,
          requestedSessionId,
          routeFocusedId: routeInfo.focusedId,
          unmatchedSession: true
        };
      }
    }

    if (routeInfo.focusedId) {
      const byRouteFocus = paneMeta.find((item) => item.sessionId === routeInfo.focusedId);
      if (byRouteFocus) {
        return {
          root: byRouteFocus.pane,
          isolated: true,
          multiPane: true,
          sessionId: byRouteFocus.sessionId,
          requestedSessionId,
          routeFocusedId: routeInfo.focusedId,
          unmatchedSession: false
        };
      }
    }

    const byDomFocus = paneMeta.find((item) => isPaneFocused(item.pane, panes, doc));
    if (byDomFocus) {
      return {
        root: byDomFocus.pane,
        isolated: true,
        multiPane: true,
        sessionId: byDomFocus.sessionId || requestedSessionId,
        requestedSessionId,
        routeFocusedId: routeInfo.focusedId,
        unmatchedSession: false
      };
    }

    return {
      root: null,
      isolated: true,
      multiPane: true,
      sessionId: requestedSessionId,
      requestedSessionId,
      routeFocusedId: routeInfo.focusedId,
      unmatchedSession: true
    };
  }

  function isBadgeAdjacentToTarget(target, badge) {
    if (!target || !badge) return false;
    if (target.nextSibling === badge) return true;
    const targetParent = target.parentElement || target.parentNode || null;
    const badgeParent = badge.parentElement || badge.parentNode || null;
    if (badgeParent && badgeParent === target) return true;
    if (targetParent && badgeParent && targetParent === badgeParent) return true;
    return false;
  }

  function isValidCachedBadgeEntry(entry, scopeRoot = null) {
    if (!entry || !entry.target || !entry.badge) return false;
    if (!isNodeConnectedSafe(entry.target) || !isNodeConnectedSafe(entry.badge)) return false;
    if (isInsidePluginOwnedTree(entry.target) || isInsideStreamingContent(entry.target)) return false;
    if (scopeRoot && scopeRoot.nodeType === 1 && !isNodeContainedIn(scopeRoot, entry.target)) return false;
    if (!isBadgeAdjacentToTarget(entry.target, entry.badge)) return false;
    const ownText = extractOwnLabelText(entry.target);
    if (!ownText || ownText.length > 28) return false;
    return NATIVE_RUNNING_TEXT_RE.test(ownText);
  }

  function isNonChatUiRegion(node) {
    let cur = node;
    while (cur) {
      const tag = String(cur.tagName || '').toUpperCase();
      if (tag === 'HEAD' || tag === 'STYLE' || tag === 'SCRIPT' || tag === 'NAV' || tag === 'HEADER' || tag === 'FOOTER' || tag === 'ASIDE' || tag === 'TITLE') {
        return true;
      }
      if (typeof cur.getAttribute === 'function') {
        const role = String(cur.getAttribute('role') || '').toLowerCase();
        if (role === 'menubar' || role === 'menu' || role === 'toolbar' || role === 'navigation' || role === 'dialog') {
          return true;
        }
        const testId = String(cur.getAttribute('data-testid') || '').toLowerCase();
        if (testId && (testId.includes('sidebar') || testId.includes('settings') || testId.includes('titlebar') || testId.includes('toolbar') || testId.includes('menu'))) {
          return true;
        }
      }
      cur = cur.parentElement || cur.parentNode || null;
    }
    return false;
  }

  function isStreamingContentMutation(mutation) {
    const tgt = mutation?.target || null;
    if (tgt && isInsideStreamingContent(tgt)) return true;
    if (mutation?.type === 'characterData') {
      const parent = tgt?.parentElement || tgt?.parentNode || null;
      if (parent && isInsideStreamingContent(parent)) return true;
      const txt = parent ? extractOwnLabelText(parent) : String(tgt?.nodeValue ?? tgt?.textContent ?? '').trim();
      if (!txt || txt.length > 28 || !NATIVE_RUNNING_TEXT_RE.test(txt)) return true;
      return false;
    }
    const added = mutation?.addedNodes;
    const removed = mutation?.removedNodes;
    if (added && added.length > 0 && (!removed || removed.length === 0)) {
      let allStreamingContent = true;
      for (let i = 0; i < added.length; i += 1) {
        const an = added[i];
        if (!an) continue;
        if (an.nodeType === 3) {
          const txt = String(an.nodeValue ?? an.textContent ?? '').trim();
          if (txt && txt.length <= 28 && NATIVE_RUNNING_TEXT_RE.test(txt)) {
            allStreamingContent = false;
            break;
          }
          continue;
        }
        if (an.nodeType === 1) {
          if (isInsideStreamingContent(an)) continue;
          allStreamingContent = false;
          break;
        }
      }
      if (allStreamingContent) return true;
    }
    return false;
  }

  function mutationTouchesRunningTarget(mutation, cachedEntries) {
    const tgt = mutation?.target || null;
    if (tgt && Array.isArray(cachedEntries) && cachedEntries.length > 0) {
      for (const entry of cachedEntries) {
        if (!entry || !entry.target) continue;
        if (tgt === entry.target || tgt === (entry.target.parentElement || entry.target.parentNode)) {
          return true;
        }
        if (typeof entry.target.contains === 'function' && entry.target.contains(tgt)) {
          return true;
        }
      }
    }
    const removed = mutation?.removedNodes;
    if (removed && removed.length > 0 && Array.isArray(cachedEntries) && cachedEntries.length > 0) {
      for (let i = 0; i < removed.length; i += 1) {
        const rn = removed[i];
        for (const entry of cachedEntries) {
          if (!entry) continue;
          if (rn === entry.target || rn === entry.badge || (typeof rn?.contains === 'function' && (rn.contains(entry.target) || rn.contains(entry.badge)))) {
            return true;
          }
        }
      }
    }
    if (tgt && isInsideStreamingContent(tgt)) return false;
    const added = mutation?.addedNodes;
    if (added && added.length > 0) {
      for (let i = 0; i < added.length; i += 1) {
        const an = added[i];
        if (!an || isInsidePluginOwnedTree(an) || isInsideStreamingContent(an)) continue;
        if (an.nodeType === 3) {
          const txt = String(an.nodeValue ?? an.textContent ?? '').trim();
          if (txt && txt.length <= 28 && NATIVE_RUNNING_TEXT_RE.test(txt)) return true;
          continue;
        }
        if (an.nodeType === 1) {
          const own = extractOwnLabelText(an);
          if (own && own.length <= 28 && NATIVE_RUNNING_TEXT_RE.test(own)) return true;
          const full = String(an.textContent || '').trim();
          if (full && full.length <= 120 && NATIVE_RUNNING_SUBSTR_RE.test(full)) {
            return true;
          }
        }
      }
    }
    if (mutation?.type === 'characterData' && tgt) {
      const parent = tgt.parentElement || tgt.parentNode || null;
      if (parent && isInsideStreamingContent(parent)) return false;
      const txt = parent ? extractOwnLabelText(parent) : String(tgt.nodeValue ?? tgt.textContent ?? '').trim();
      if (txt && txt.length <= 28 && NATIVE_RUNNING_TEXT_RE.test(txt)) return true;
    }
    return false;
  }

  function clearChatRunningBadges(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return 0;
    const cached = chatBadgeSyncCache.get(doc) || null;
    let removed = 0;
    const removedSet = new Set();
    if (cached && Array.isArray(cached.badges) && cached.badges.length > 0) {
      for (const node of cached.badges) {
        if (!node || removedSet.has(node)) continue;
        removedSet.add(node);
        if (isNodeConnectedSafe(node)) {
          try {
            node.remove?.();
            removed += 1;
          } catch { }
        }
      }
    }
    const existing = Array.from(doc.querySelectorAll(`[${CHAT_BADGE_ATTR}="true"]`) || []);
    for (const node of existing) {
      if (removedSet.has(node)) continue;
      removedSet.add(node);
      try {
        node.remove?.();
        removed += 1;
      } catch { }
    }
    try { chatBadgeSyncCache.delete(doc); } catch { }
    return removed;
  }

  function isCachedScopeStillValid(cached, doc, explicitScope, requestedSessionId, routeFocusedId) {
    if (!cached) return false;
    if (explicitScope && cached.scopeRoot !== explicitScope) return false;
    if (requestedSessionId !== cached.requestedSessionId) return false;
    if (routeFocusedId !== cached.routeFocusedId) return false;
    if (cached.scopeRoot && cached.scopeRoot !== doc) {
      if (!isNodeConnectedSafe(cached.scopeRoot) || cached.scopeRoot.hidden === true) return false;
      if (cached.multiPane && !requestedSessionId && !routeFocusedId && !isPaneFocused(cached.scopeRoot, null, doc)) {
        return false;
      }
    }
    return true;
  }

  function syncChatRunningBadge(doc, snap, opts = {}) {
    if (!doc || typeof doc.querySelectorAll !== 'function') {
      return { mounted: 0, cleared: 0, text: '', skipped: false, cacheHit: false, negativeCacheHit: false };
    }
    const isHidden = doc.visibilityState === 'hidden';
    const cached = chatBadgeSyncCache.get(doc) || null;
    const nowMs = Number.isFinite(Number(opts?.nowMs))
      ? Number(opts.nowMs)
      : (typeof opts?.now === 'function' ? Number(opts.now()) : Date.now());
    const cooldownMs = Number.isFinite(Number(opts?.emptyScanCooldownMs)) && Number(opts.emptyScanCooldownMs) >= 0
      ? Number(opts.emptyScanCooldownMs)
      : EMPTY_SCAN_COOLDOWN_MS;
    const forceScan = Boolean(opts?.forceScan);

    if (!snap || !snap.isRunning || !snap.chatMicroBadgeText) {
      if (cached && cached.idleCleared && (!cached.badges || cached.badges.length === 0)) {
        return { mounted: 0, cleared: 0, text: '', skipped: true, cacheHit: true, negativeCacheHit: false };
      }
      const cleared = clearChatRunningBadges(doc);
      chatBadgeSyncCache.set(doc, {
        idleCleared: true,
        sig: '',
        badges: [],
        entries: [],
        scopeRoot: null,
        sessionId: '',
        requestedSessionId: '',
        routeFocusedId: '',
        multiPane: false,
        emptyScanAt: 0,
        emptyScanCooldownMs: cooldownMs
      });
      return { mounted: 0, cleared, text: '', skipped: false, cacheHit: false, negativeCacheHit: false };
    }

    const text = String(snap.chatMicroBadgeText).trim();
    const layerCode = snap.activeLayerCode || 'L2';
    const requestedSessionId = normalizeSessionIdValue(
      opts?.sessionId || snap?.sessionId || snap?.conversationId || snap?.cascadeId || ''
    );
    const routeInfo = extractRouteSplitInfo(doc, opts);
    const explicitScope = opts?.container || opts?.scopeEl || opts?.paneEl || snap?.container || snap?.scopeEl || snap?.paneEl || null;
    const sig = `${requestedSessionId}|${routeInfo.focusedId}|${layerCode}|${text}|${isHidden ? 'hidden' : 'visible'}`;

    if (
      !forceScan
      && cached
      && !cached.idleCleared
      && isCachedScopeStillValid(cached, doc, explicitScope, requestedSessionId, routeInfo.focusedId)
    ) {
      if (Array.isArray(cached.entries) && cached.entries.length > 0) {
        const validEntries = cached.entries.filter((entry) => isValidCachedBadgeEntry(entry, cached.scopeRoot));
        if (validEntries.length === cached.entries.length) {
          if (cached.sig === sig) {
            return { mounted: validEntries.length, cleared: 0, text, skipped: true, cacheHit: true, negativeCacheHit: false };
          }
          if (isHidden) {
            for (const entry of validEntries) {
              try {
                entry.badge.removeAttribute?.('aria-live');
                entry.badge.setAttribute?.('data-kx-motion-paused', 'true');
              } catch { }
            }
            cached.sig = sig;
            return { mounted: validEntries.length, cleared: 0, text, skipped: true, cacheHit: true, negativeCacheHit: false };
          }
          for (const entry of validEntries) {
            const b = entry.badge;
            if (b.textContent !== text) b.textContent = text;
            b.setAttribute?.('data-kx-layer', layerCode);
            b.removeAttribute?.('aria-live');
            b.removeAttribute?.('data-kx-motion-paused');
          }
          cached.sig = sig;
          return { mounted: validEntries.length, cleared: 0, text, skipped: false, cacheHit: true, negativeCacheHit: false };
        }
      } else if (
        Array.isArray(cached.entries)
        && cached.entries.length === 0
        && Number(cached.emptyScanAt) > 0
        && (nowMs - cached.emptyScanAt) < cooldownMs
      ) {
        cached.sig = sig;
        return { mounted: 0, cleared: 0, text, skipped: true, cacheHit: true, negativeCacheHit: true };
      }
    }

    if (isHidden && cached && Array.isArray(cached.badges) && cached.badges.length > 0) {
      for (const b of cached.badges) {
        try {
          b?.removeAttribute?.('aria-live');
          b?.setAttribute?.('data-kx-motion-paused', 'true');
        } catch { }
      }
      cached.sig = sig;
      return { mounted: cached.badges.length, cleared: 0, text, skipped: true, cacheHit: true, negativeCacheHit: false };
    }

    const scope = resolveChatBadgeScope(doc, snap, opts);
    if (!scope.root || scope.unmatchedSession) {
      let cleared = 0;
      const strayBadges = Array.from(doc.querySelectorAll(`[${CHAT_BADGE_ATTR}="true"]`) || []);
      for (const b of strayBadges) {
        try {
          b.remove?.();
          cleared += 1;
        } catch { }
      }
      chatBadgeSyncCache.set(doc, {
        idleCleared: false,
        sig,
        badges: [],
        entries: [],
        scopeRoot: null,
        sessionId: scope.sessionId,
        requestedSessionId: scope.requestedSessionId,
        routeFocusedId: scope.routeFocusedId,
        multiPane: scope.multiPane,
        emptyScanAt: nowMs,
        emptyScanCooldownMs: cooldownMs
      });
      return { mounted: 0, cleared, text, skipped: false, cacheHit: false, negativeCacheHit: false, unmatchedScope: true };
    }

    ensureChatBadgeStyle(doc);
    const candidates = Array.from(scope.root.querySelectorAll('span, div, p, status, small') || []);
    const matchedTargets = [];
    for (const el of candidates) {
      if (!el || isInsidePluginOwnedTree(el) || isInsideStreamingContent(el)) continue;
      const ownText = extractOwnLabelText(el);
      if (!ownText || ownText.length > 28) continue;
      if (!NATIVE_RUNNING_TEXT_RE.test(ownText)) continue;
      matchedTargets.push(el);
    }

    const leafTargets = matchedTargets.filter((cand) => !matchedTargets.some((other) => other !== cand && typeof cand.contains === 'function' && cand.contains(other)));
    const targets = scope.isolated ? leafTargets.slice(-1) : leafTargets.slice(-2);
    const activeBadgeSet = new Set();
    const entries = [];
    let mounted = 0;

    for (const target of targets) {
      const parent = target.parentElement || target.parentNode;
      let badge = null;
      if (target.nextSibling && typeof target.nextSibling.getAttribute === 'function' && target.nextSibling.getAttribute(CHAT_BADGE_ATTR) === 'true') {
        badge = target.nextSibling;
      } else if (parent && typeof parent.querySelector === 'function') {
        const sibBadge = parent.querySelector(`[${CHAT_BADGE_ATTR}="true"]`);
        if (sibBadge && (sibBadge.parentElement === parent || sibBadge.parentNode === parent)) {
          badge = sibBadge;
        }
      }
      if (!badge && typeof doc.createElement === 'function') {
        badge = doc.createElement('span');
        badge.className = CHAT_BADGE_CLASS;
        badge.setAttribute(CHAT_BADGE_ATTR, 'true');
        badge.setAttribute('data-ag-plugin-owned', 'true');
        if (parent && typeof parent.insertBefore === 'function') {
          parent.insertBefore(badge, target.nextSibling || null);
        } else if (typeof target.appendChild === 'function') {
          target.appendChild(badge);
        }
      }
      if (badge) {
        if (badge.textContent !== text) badge.textContent = text;
        badge.setAttribute('data-kx-layer', layerCode);
        badge.removeAttribute?.('aria-live');
        if (scope.sessionId) badge.setAttribute?.('data-kx-session-id', scope.sessionId);
        else badge.removeAttribute?.('data-kx-session-id');
        if (isHidden) badge.setAttribute('data-kx-motion-paused', 'true');
        else badge.removeAttribute?.('data-kx-motion-paused');
        activeBadgeSet.add(badge);
        entries.push({ target, badge });
        mounted += 1;
      }
    }

    let cleared = 0;
    const allBadges = Array.from(doc.querySelectorAll(`[${CHAT_BADGE_ATTR}="true"]`) || []);
    for (const b of allBadges) {
      if (!activeBadgeSet.has(b)) {
        try {
          b.remove?.();
          cleared += 1;
        } catch { }
      }
    }
    chatBadgeSyncCache.set(doc, {
      idleCleared: false,
      sig,
      badges: Array.from(activeBadgeSet),
      entries,
      scopeRoot: scope.root,
      sessionId: scope.sessionId,
      requestedSessionId: scope.requestedSessionId,
      routeFocusedId: scope.routeFocusedId,
      multiPane: scope.multiPane,
      emptyScanAt: entries.length === 0 ? nowMs : 0,
      emptyScanCooldownMs: cooldownMs
    });
    return { mounted, cleared, text, skipped: false, cacheHit: false, negativeCacheHit: false };
  }

  function installChatRunningBadgeObserver(doc, getSnapshotFn, opts = {}) {
    if (!doc || !doc.body || typeof getSnapshotFn !== 'function') {
      return { syncNow: () => ({ mounted: 0, cleared: 0, text: '' }), dispose: () => {} };
    }
    const ObserverCtor = opts.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
    const defaultCooldownMs = Number.isFinite(Number(opts?.emptyScanCooldownMs)) && Number(opts.emptyScanCooldownMs) >= 0
      ? Number(opts.emptyScanCooldownMs)
      : EMPTY_SCAN_COOLDOWN_MS;
    const readNowMs = () => (
      typeof opts?.now === 'function'
        ? Number(opts.now())
        : (Number.isFinite(Number(opts?.nowMs)) ? Number(opts.nowMs) : Date.now())
    );
    let disposed = false;
    let timer = null;
    let observer = null;
    let pendingForceScan = false;

    const syncNow = (syncOpts = null) => {
      if (disposed) return { mounted: 0, cleared: 0, text: '' };
      try {
        return syncChatRunningBadge(doc, getSnapshotFn(), {
          ...opts,
          nowMs: readNowMs(),
          ...(syncOpts || {})
        });
      } catch {
        return { mounted: 0, cleared: 0, text: '' };
      }
    };

    const scheduleSync = (forceScan = false) => {
      if (forceScan) pendingForceScan = true;
      if (disposed || timer != null || doc.visibilityState === 'hidden') return;
      timer = setTimeout(() => {
        timer = null;
        const useForce = pendingForceScan;
        pendingForceScan = false;
        if (!disposed && doc.visibilityState !== 'hidden') syncNow({ forceScan: useForce });
      }, Number(opts.debounceMs) > 0 ? Number(opts.debounceMs) : 120);
    };

    const onVisibilityChange = () => {
      if (disposed) return;
      if (doc.visibilityState === 'hidden') {
        if (timer != null) {
          try { clearTimeout(timer); } catch { }
          timer = null;
        }
        pendingForceScan = false;
        const cached = chatBadgeSyncCache.get(doc) || null;
        const badges = cached && Array.isArray(cached.badges) && cached.badges.length > 0
          ? cached.badges
          : Array.from(doc.querySelectorAll?.(`[${CHAT_BADGE_ATTR}="true"]`) || []);
        for (const b of badges) {
          try { b?.setAttribute?.('data-kx-motion-paused', 'true'); } catch { }
        }
      } else {
        const cached = chatBadgeSyncCache.get(doc) || null;
        const badges = cached && Array.isArray(cached.badges) && cached.badges.length > 0
          ? cached.badges
          : Array.from(doc.querySelectorAll?.(`[${CHAT_BADGE_ATTR}="true"]`) || []);
        for (const b of badges) {
          try { b?.removeAttribute?.('data-kx-motion-paused'); } catch { }
        }
        syncNow({ forceScan: true });
      }
    };

    try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }

    if (ObserverCtor) {
      try {
        observer = new ObserverCtor((mutations) => {
          if (disposed || doc.visibilityState === 'hidden') return;
          const cached = chatBadgeSyncCache.get(doc) || null;
          const hasValidCache = Boolean(
            cached
            && !cached.idleCleared
            && Array.isArray(cached.entries)
            && cached.entries.length > 0
            && cached.entries.every((entry) => isValidCachedBadgeEntry(entry, cached.scopeRoot))
          );
          const isIdleCached = Boolean(cached && cached.idleCleared);
          const nowMs = readNowMs();
          const activeCooldownMs = Number.isFinite(Number(cached?.emptyScanCooldownMs))
            ? Number(cached.emptyScanCooldownMs)
            : defaultCooldownMs;
          const inNegativeCooldown = Boolean(
            cached
            && !cached.idleCleared
            && Array.isArray(cached.entries)
            && cached.entries.length === 0
            && Number(cached.emptyScanAt) > 0
            && (nowMs - cached.emptyScanAt) < activeCooldownMs
          );
          for (const m of mutations || []) {
            const tgt = m?.target;
            if (tgt && (isInsidePluginOwnedTree(tgt) || isNonChatUiRegion(tgt))) continue;
            if (!hasValidCache && isStreamingContentMutation(m)) continue;
            if (hasValidCache) {
              if (!mutationTouchesRunningTarget(m, cached.entries)) continue;
              scheduleSync(false);
              break;
            }
            if (isIdleCached) {
              if (!mutationTouchesRunningTarget(m, null)) continue;
              const curSnap = getSnapshotFn();
              if (!curSnap || !curSnap.isRunning || !curSnap.chatMicroBadgeText) continue;
              scheduleSync(true);
              break;
            }
            if (inNegativeCooldown) {
              if (!mutationTouchesRunningTarget(m, null)) continue;
              cached.emptyScanAt = 0;
              scheduleSync(true);
              break;
            }
            if (m?.type === 'characterData' && !mutationTouchesRunningTarget(m, null)) continue;
            scheduleSync(false);
            break;
          }
        });
        observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
      } catch {
        observer = null;
      }
    }

    syncNow();

    return {
      syncNow,
      dispose: () => {
        if (disposed) return;
        disposed = true;
        if (timer != null) {
          try { clearTimeout(timer); } catch { }
          timer = null;
        }
        pendingForceScan = false;
        try { doc.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
        if (observer) {
          try { observer.disconnect(); } catch { }
          observer = null;
        }
        clearChatRunningBadges(doc);
      }
    };
  }

  return {
    LAYER_DEFS,
    LOCAL_ALLOWLIST_TOOLS,
    CLOUD_REVIEW_TOOLS,
    CHAT_BADGE_ATTR,
    CHAT_BADGE_CLASS,
    EMPTY_SCAN_COOLDOWN_MS,
    kxT,
    formatTokCompact,
    formatDurCompact,
    classifySafetyGate,
    detectToolKind,
    formatToolTarget,
    computeKernelXraySignature,
    buildKernelXraySnapshot,
    isInsideStreamingContent,
    resolveChatBadgeScope,
    syncChatRunningBadge,
    clearChatRunningBadges,
    installChatRunningBadgeObserver
  };
});
