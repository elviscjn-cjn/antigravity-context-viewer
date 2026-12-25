(function initProtoPackD(rootScope) {
  'use strict';
  const __AGFspPlaceFixedTip = rootScope.__AGFspPlaceFixedTip;
  const __AGFspScrollGuard = rootScope.__AGFspScrollGuard || { capture: () => null, restore: () => {} };

  const PROTO_D_I18N = Object.freeze({
    'zh-CN': {
      'c11.title': '子代理协作',
      'c11.mainAgent': 'main',
      'c11.mainTag': '主',
      'c11.unpriced': '未定价',
      'c11.agentUnit': '代理',
      'c11.reqUnit': '请求',
      'c11.toolUnit': '工具',
      'c11.viz.squad': '工位编队',
      'c11.viz.squadFull': '方案 A · 官方 Swarm 机器人工位编队舱 + 并发时间轴',
      'c11.viz.topology': '拓扑网络',
      'c11.viz.topologyFull': '方案 B · 主脑→子代理动态粒子拓扑网络 + 遥测台账',
      'c11.viz.lanes': '领航泳道',
      'c11.viz.lanesFull': '方案 C · 小机器人领航增强型并发泳道舱',
      'c11.viz.board': '状态看板',
      'c11.viz.boardFull': '方案 D · Swarm 三态编队看板 + 吞吐效能对比双翼条',
      'c11.viz.switchAria': '切换展示方案',
      'c11.anim.on': '实时流转',
      'c11.anim.off': '已暂停',
      'c11.anim.tip': '切换小机器人眨眼扫描与粒子流转演示',
      'c11.act.refreshAria': '刷新子代理协作状态',
      'c11.act.refreshTip': '刷新协作状态',
      'c11.act.fsEnterAria': '全屏展开',
      'c11.act.fsEnterTip': '全屏深潜',
      'c11.act.fsExitAria': '退出全屏',
      'c11.act.fsExitTip': '返回宽屏',
      'c11.act.xsExpandAria': '展开全屏',
      'c11.act.xsExpandTip': '展开至全屏视图',
      'c11.act.clearFilterTip': '点击清除当前筛选',
      'c11.filter.agentReqs': '{label} · {n} 请求',
      'c11.filter.agentsRange': '{n} 代理 · {range}',
      'c11.filter.agentsOnly': '{n} 代理筛选',
      'c11.meta.subZero': '子代理 $0.00',
      'c11.meta.subUnpriced': '子代理 未定价',
      'c11.meta.subUnpricedShort': '未定价',
      'c11.meta.subHasUnpriced': '含未定价子代理',
      'c11.meta.subMixed': '子代理 ≈${cost} + 未定价',
      'c11.meta.subMixedShort': '≈${cost}+',
      'c11.meta.subCost': '子代理 ≈${cost}',
      'c11.meta.subCostShort': '≈${cost}',
      'c11.col.agent': '代理',
      'c11.col.status': '状态',
      'c11.col.modelTier': '模型·档位',
      'c11.col.model': '模型',
      'c11.col.req': '请求',
      'c11.col.tools': '工具',
      'c11.col.totalTok': '总 Token',
      'c11.col.tok': 'Token',
      'c11.col.hit': '命中',
      'c11.col.speed': '速率',
      'c11.col.dur': '耗时',
      'c11.col.cost': '费用',
      'c11.col.share': '占比',
      'c11.col.act': '活跃',
      'c11.st.tbl.running': '运转',
      'c11.st.tbl.waiting': '待命',
      'c11.st.tbl.blocked': '受阻',
      'c11.st.tbl.idle': '空闲',
      'c11.st.tbl.completed': '交付',
      'c11.st.dock.working': '运转中',
      'c11.st.dock.waiting': '待命汇合',
      'c11.st.dock.blocked': '受阻重试',
      'c11.st.dock.done': '已交付',
      'c11.st.tip.running': '运行中',
      'c11.st.tip.idle': '待命',
      'c11.st.tip.completed': '已完成',
      'c11.role.coordinator': '主脑指挥官',
      'c11.role.research': '代码审计员',
      'c11.role.worker': '执行工程师',
      'c11.role.helper': '快速轻骑兵',
      'c11.dock.input': '输入',
      'c11.dock.cache': '缓存',
      'c11.dock.output': '输出',
      'c11.dock.speed': '速率',
      'c11.dock.tools': '工具',
      'c11.dock.cost': '费用',
      'c11.dock.briefTitle': '当前委派任务简报 · {step}',
      'c11.dock.receiptTitle': '最终返回报告与回执摘要',
      'c11.dock.recentDur': '最近 {req} · 耗时 {dur}',
      'c11.topo.soloLoop': '单主代理独立闭环 · 0 委派',
      'c11.topo.selMainAria': '选中主脑 {label}',
      'c11.topo.selSubAria': '选中子代理 {label}',
      'c11.topo.reqTools': '请求 / 工具',
      'c11.topo.spdDur': '速率 / 耗时',
      'c11.topo.estCost': '估算费用',
      'c11.topo.inShort': '入',
      'c11.topo.cacheShort': '缓',
      'c11.topo.outShort': '出',
      'c11.topo.briefTag': '简报 ',
      'c11.topo.receiptTag': '回执 ',
      'c11.lanes.canvasAria': '小机器人领航并发泳道 2D 墨色拉框画布',
      'c11.lanes.axisLabel': '领航并发泳道 · 2D 墨色拉框',
      'c11.board.colMain': '主脑调度',
      'c11.board.colWorking': '运转中 Working',
      'c11.board.colDone': '已交付 Done',
      'c11.board.emptyCol': '当前无代理',
      'c11.board.wingsTitle': '吞吐效能对比双翼条',
      'c11.board.wingsLegend': '左 Token 量 ｜ 右 tok/s 速率',
      'c11.board.tokTip': 'Token 消耗量',
      'c11.board.spdTip': '生成速度 tok/s',
      'c11.multi.canvasAria': '多轨代理并发活跃波形总览画布',
      'c11.multi.axisHint': '并发波形 · 2D 框选',
      'c11.multi.pagerText': '轨 {from}-{to}/{total} (+{more} 其余)',
      'c11.multi.prevLanesAria': '上一批代理轨道',
      'c11.multi.nextLanesAria': '下一批代理轨道',
      'c11.multi.dragReadout': '{n} 代理 · {tA} ~ {tB}',
      'c11.share.tokenTip': '按 Token 占比 {pct}%（含未定价模型退化核算）',
      'c11.share.costTip': '按费用占比 {pct}%',
      'c11.tbl.agTitle': '{label} · {role} · {tools} 次工具调用',
      'c11.tbl.tokTitle': '入 {inTok} / 缓 {caTok} / 出 {outTok}',
      'c11.tip.recent': '最近 {req}',
      'c11.tip.reqsCost': '次请求 · {cost}',
      'c11.tip.status': '运行状态',
      'c11.tip.cacheHit': '缓存命中率',
      'c11.tip.durTok': '总耗时 / Token',
      'c11.fallback.mainTask': '协调主会话与子代理并发任务，汇总全链路遥测结果',
      'c11.fallback.subTask': '执行主代理委派的专项任务并返回结构化结果',
      'c11.fallback.receipt': '已完成 {reqs} 次请求 · 累计 {tok} Token · {tools} 次工具调用',
      'c11.fallback.waitBubble': '等待首轮模型请求...'
    },
    en: {
      'c11.title': 'Subagent Collab',
      'c11.mainAgent': 'main',
      'c11.mainTag': 'Main',
      'c11.unpriced': 'Unpriced',
      'c11.agentUnit': 'agents',
      'c11.reqUnit': 'reqs',
      'c11.toolUnit': 'tools',
      'c11.viz.squad': 'Squad Deck',
      'c11.viz.squadFull': 'View A · Official Swarm Bot Squad Deck + Concurrent Timeline',
      'c11.viz.topology': 'Topology',
      'c11.viz.topologyFull': 'View B · Coordinator to Subagent Particle Topology + Telemetry',
      'c11.viz.lanes': 'Pilot Lanes',
      'c11.viz.lanesFull': 'View C · Bot-Piloted Concurrent Lanes with 2D Ink Marquee',
      'c11.viz.board': 'Status Board',
      'c11.viz.boardFull': 'View D · Swarm 3-State Board + Throughput Comparison Wings',
      'c11.viz.switchAria': 'Switch visualization mode',
      'c11.anim.on': 'Live Flow',
      'c11.anim.off': 'Paused',
      'c11.anim.tip': 'Toggle bot micro-motion and topology particle flow',
      'c11.act.refreshAria': 'Refresh subagent collaboration status',
      'c11.act.refreshTip': 'Refresh status',
      'c11.act.fsEnterAria': 'Expand full screen',
      'c11.act.fsEnterTip': 'Full screen',
      'c11.act.fsExitAria': 'Exit full screen',
      'c11.act.fsExitTip': 'Exit full screen',
      'c11.act.xsExpandAria': 'Expand full screen',
      'c11.act.xsExpandTip': 'Expand to full view',
      'c11.act.clearFilterTip': 'Click to clear current filter',
      'c11.filter.agentReqs': '{label} · {n} reqs',
      'c11.filter.agentsRange': '{n} agents · {range}',
      'c11.filter.agentsOnly': '{n} agents filtered',
      'c11.meta.subZero': 'Subagents $0.00',
      'c11.meta.subUnpriced': 'Subagents Unpriced',
      'c11.meta.subUnpricedShort': 'Unpriced',
      'c11.meta.subHasUnpriced': 'Unpriced subagents',
      'c11.meta.subMixed': 'Subagents ≈${cost} + Unpriced',
      'c11.meta.subMixedShort': '≈${cost}+',
      'c11.meta.subCost': 'Subagents ≈${cost}',
      'c11.meta.subCostShort': '≈${cost}',
      'c11.col.agent': 'Agent',
      'c11.col.status': 'Status',
      'c11.col.modelTier': 'Model·Tier',
      'c11.col.model': 'Model',
      'c11.col.req': 'Reqs',
      'c11.col.tools': 'Tools',
      'c11.col.totalTok': 'Tokens',
      'c11.col.tok': 'Tokens',
      'c11.col.hit': 'Hit',
      'c11.col.speed': 'Speed',
      'c11.col.dur': 'Dur',
      'c11.col.cost': 'Cost',
      'c11.col.share': 'Share',
      'c11.col.act': 'Activity',
      'c11.st.tbl.running': 'Live',
      'c11.st.tbl.waiting': 'Wait',
      'c11.st.tbl.blocked': 'Block',
      'c11.st.tbl.idle': 'Idle',
      'c11.st.tbl.completed': 'Done',
      'c11.st.dock.working': 'Working',
      'c11.st.dock.waiting': 'Waiting',
      'c11.st.dock.blocked': 'Blocked',
      'c11.st.dock.done': 'Done',
      'c11.st.tip.running': 'Running',
      'c11.st.tip.idle': 'Idle',
      'c11.st.tip.completed': 'Completed',
      'c11.role.coordinator': 'Coordinator',
      'c11.role.research': 'Auditor',
      'c11.role.worker': 'Engineer',
      'c11.role.helper': 'Helper',
      'c11.dock.input': 'In',
      'c11.dock.cache': 'Cache',
      'c11.dock.output': 'Out',
      'c11.dock.speed': 'Speed',
      'c11.dock.tools': 'Tools',
      'c11.dock.cost': 'Cost',
      'c11.dock.briefTitle': 'Delegated Task Brief · {step}',
      'c11.dock.receiptTitle': 'Return Report & Receipt Summary',
      'c11.dock.recentDur': 'Latest {req} · Dur {dur}',
      'c11.topo.soloLoop': 'Solo Main Agent Loop · 0 Delegations',
      'c11.topo.selMainAria': 'Select coordinator {label}',
      'c11.topo.selSubAria': 'Select subagent {label}',
      'c11.topo.reqTools': 'Reqs / Tools',
      'c11.topo.spdDur': 'Speed / Dur',
      'c11.topo.estCost': 'Est. Cost',
      'c11.topo.inShort': 'In',
      'c11.topo.cacheShort': 'Cache',
      'c11.topo.outShort': 'Out',
      'c11.topo.briefTag': 'Brief ',
      'c11.topo.receiptTag': 'Receipt ',
      'c11.lanes.canvasAria': 'Bot-piloted concurrent lanes 2D ink marquee canvas',
      'c11.lanes.axisLabel': 'Pilot Lanes · 2D Ink Marquee',
      'c11.board.colMain': 'Coordinator',
      'c11.board.colWorking': 'Working',
      'c11.board.colDone': 'Done',
      'c11.board.emptyCol': 'No agents',
      'c11.board.wingsTitle': 'Throughput & Efficiency Wings',
      'c11.board.wingsLegend': 'Left Tokens | Right tok/s',
      'c11.board.tokTip': 'Token Volume',
      'c11.board.spdTip': 'Generation Speed tok/s',
      'c11.multi.canvasAria': 'Multi-lane concurrent activity waveform canvas',
      'c11.multi.axisHint': 'Waveforms · 2D Brush',
      'c11.multi.pagerText': 'Lanes {from}-{to}/{total} (+{more})',
      'c11.multi.prevLanesAria': 'Previous agent lanes',
      'c11.multi.nextLanesAria': 'Next agent lanes',
      'c11.multi.dragReadout': '{n} agents · {tA} ~ {tB}',
      'c11.share.tokenTip': 'Token share {pct}% (unpriced fallback)',
      'c11.share.costTip': 'Cost share {pct}%',
      'c11.tbl.agTitle': '{label} · {role} · {tools} tool calls',
      'c11.tbl.tokTitle': 'In {inTok} / Cache {caTok} / Out {outTok}',
      'c11.tip.recent': 'Latest {req}',
      'c11.tip.reqsCost': 'reqs · {cost}',
      'c11.tip.status': 'Status',
      'c11.tip.cacheHit': 'Cache Hit',
      'c11.tip.durTok': 'Duration / Tokens',
      'c11.fallback.mainTask': 'Coordinate main session and concurrent subagent execution',
      'c11.fallback.subTask': 'Execute delegated subagent task and return structured receipt',
      'c11.fallback.receipt': 'Completed {reqs} reqs · {tok} tokens · {tools} tool calls',
      'c11.fallback.waitBubble': 'Waiting for first request...'
    },
    'zh-TW': {
      'c11.title': '子代理協作',
      'c11.mainAgent': 'main',
      'c11.mainTag': '主',
      'c11.unpriced': '未定價',
      'c11.agentUnit': '代理',
      'c11.reqUnit': '請求',
      'c11.toolUnit': '工具',
      'c11.viz.squad': '工位編隊',
      'c11.viz.squadFull': '方案 A · 官方 Swarm 機器人工位編隊艙 + 並發時間軸',
      'c11.viz.topology': '拓撲網路',
      'c11.viz.topologyFull': '方案 B · 主腦→子代理動態粒子拓撲網路 + 遙測台帳',
      'c11.viz.lanes': '領航泳道',
      'c11.viz.lanesFull': '方案 C · 小機器人領航增強型並發泳道艙',
      'c11.viz.board': '狀態看板',
      'c11.viz.boardFull': '方案 D · Swarm 三態編隊看板 + 吞吐效能對比雙翼條',
      'c11.viz.switchAria': '切換展示方案',
      'c11.anim.on': '即時流轉',
      'c11.anim.off': '已暫停',
      'c11.anim.tip': '切換小機器人眨眼掃描與粒子流轉演示',
      'c11.act.refreshAria': '重新整理子代理協作狀態',
      'c11.act.refreshTip': '重新整理協作狀態',
      'c11.act.fsEnterAria': '全螢幕展開',
      'c11.act.fsEnterTip': '全螢幕深潛',
      'c11.act.fsExitAria': '離開全螢幕',
      'c11.act.fsExitTip': '返回寬螢幕',
      'c11.act.xsExpandAria': '展開全螢幕',
      'c11.act.xsExpandTip': '展開至全螢幕檢視',
      'c11.act.clearFilterTip': '點擊清除目前篩選',
      'c11.filter.agentReqs': '{label} · {n} 請求',
      'c11.filter.agentsRange': '{n} 代理 · {range}',
      'c11.filter.agentsOnly': '{n} 代理篩選',
      'c11.meta.subZero': '子代理 $0.00',
      'c11.meta.subUnpriced': '子代理 未定價',
      'c11.meta.subUnpricedShort': '未定價',
      'c11.meta.subHasUnpriced': '含未定價子代理',
      'c11.meta.subMixed': '子代理 ≈${cost} + 未定價',
      'c11.meta.subMixedShort': '≈${cost}+',
      'c11.meta.subCost': '子代理 ≈${cost}',
      'c11.meta.subCostShort': '≈${cost}',
      'c11.col.agent': '代理',
      'c11.col.status': '狀態',
      'c11.col.modelTier': '模型·檔位',
      'c11.col.model': '模型',
      'c11.col.req': '請求',
      'c11.col.tools': '工具',
      'c11.col.totalTok': '總 Token',
      'c11.col.tok': 'Token',
      'c11.col.hit': '命中',
      'c11.col.speed': '速率',
      'c11.col.dur': '耗時',
      'c11.col.cost': '費用',
      'c11.col.share': '佔比',
      'c11.col.act': '活躍',
      'c11.st.tbl.running': '運轉',
      'c11.st.tbl.waiting': '待命',
      'c11.st.tbl.blocked': '受阻',
      'c11.st.tbl.idle': '閒置',
      'c11.st.tbl.completed': '交付',
      'c11.st.dock.working': '運轉中',
      'c11.st.dock.waiting': '待命匯合',
      'c11.st.dock.blocked': '受阻重試',
      'c11.st.dock.done': '已交付',
      'c11.st.tip.running': '執行中',
      'c11.st.tip.idle': '待命',
      'c11.st.tip.completed': '已完成',
      'c11.role.coordinator': '主腦指揮官',
      'c11.role.research': '程式碼稽核員',
      'c11.role.worker': '執行工程師',
      'c11.role.helper': '快速輕騎兵',
      'c11.dock.input': '輸入',
      'c11.dock.cache': '快取',
      'c11.dock.output': '輸出',
      'c11.dock.speed': '速率',
      'c11.dock.tools': '工具',
      'c11.dock.cost': '費用',
      'c11.dock.briefTitle': '目前委派任務簡報 · {step}',
      'c11.dock.receiptTitle': '最終返回報告與回執摘要',
      'c11.dock.recentDur': '最近 {req} · 耗時 {dur}',
      'c11.topo.soloLoop': '單主代理獨立閉環 · 0 委派',
      'c11.topo.selMainAria': '選取主腦 {label}',
      'c11.topo.selSubAria': '選取子代理 {label}',
      'c11.topo.reqTools': '請求 / 工具',
      'c11.topo.spdDur': '速率 / 耗時',
      'c11.topo.estCost': '估算費用',
      'c11.topo.inShort': '入',
      'c11.topo.cacheShort': '快',
      'c11.topo.outShort': '出',
      'c11.topo.briefTag': '簡報 ',
      'c11.topo.receiptTag': '回執 ',
      'c11.lanes.canvasAria': '小機器人領航並發泳道 2D 墨色拉框畫布',
      'c11.lanes.axisLabel': '領航並發泳道 · 2D 墨色拉框',
      'c11.board.colMain': '主腦調度',
      'c11.board.colWorking': '運轉中 Working',
      'c11.board.colDone': '已交付 Done',
      'c11.board.emptyCol': '目前無代理',
      'c11.board.wingsTitle': '吞吐效能對比雙翼條',
      'c11.board.wingsLegend': '左 Token 量 ｜ 右 tok/s 速率',
      'c11.board.tokTip': 'Token 消耗量',
      'c11.board.spdTip': '生成速度 tok/s',
      'c11.multi.canvasAria': '多軌代理並發活躍波形總覽畫布',
      'c11.multi.axisHint': '並發波形 · 2D 框選',
      'c11.multi.pagerText': '軌 {from}-{to}/{total} (+{more} 其餘)',
      'c11.multi.prevLanesAria': '上一批代理軌道',
      'c11.multi.nextLanesAria': '下一批代理軌道',
      'c11.multi.dragReadout': '{n} 代理 · {tA} ~ {tB}',
      'c11.share.tokenTip': '按 Token 佔比 {pct}%（含未定價模型退化核算）',
      'c11.share.costTip': '按費用佔比 {pct}%',
      'c11.tbl.agTitle': '{label} · {role} · {tools} 次工具呼叫',
      'c11.tbl.tokTitle': '入 {inTok} / 快 {caTok} / 出 {outTok}',
      'c11.tip.recent': '最近 {req}',
      'c11.tip.reqsCost': '次請求 · {cost}',
      'c11.tip.status': '執行狀態',
      'c11.tip.cacheHit': '快取命中率',
      'c11.tip.durTok': '總耗時 / Token',
      'c11.fallback.mainTask': '協調主工作階段與子代理並發任務，彙整全鏈路遙測結果',
      'c11.fallback.subTask': '執行主代理委派的專項任務並返回結構化結果',
      'c11.fallback.receipt': '已完成 {reqs} 次請求 · 累計 {tok} Token · {tools} 次工具呼叫',
      'c11.fallback.waitBubble': '等待首輪模型請求...'
    }
  });

  function createTranslator(txFn, langHint) {
    const rawLang = String(
      langHint
      || (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang)
      || 'zh-CN'
    );
    const normLang = /^zh-(tw|hk|mo|hant)/i.test(rawLang)
      ? 'zh-TW'
      : (/^en/i.test(rawLang) ? 'en' : 'zh-CN');
    const dict = PROTO_D_I18N[normLang] || PROTO_D_I18N['zh-CN'];
    const zhDict = PROTO_D_I18N['zh-CN'];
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
        out = out.replace(/\{(\w+)\}/g, (_, k) => (
          vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''
        ));
      }
      return out;
    };
  }

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sum = (a) => a.reduce((x, y) => x + y, 0);

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      '\'': '&#39;'
    }[c]));
  }

  function fmtTok(n) {
    if (n == null || !Number.isFinite(n)) return '—';
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'K';
    return String(Math.round(n));
  }

  function fmtDur(sec) {
    if (sec == null || !Number.isFinite(sec)) return '—';
    if (sec >= 60) {
      const m = Math.floor(sec / 60);
      const s = Math.round(sec % 60);
      return `${m}m${String(s).padStart(2, '0')}s`;
    }
    return sec >= 10 ? sec.toFixed(1) + 's' : sec.toFixed(2) + 's';
  }

  function fmtRelSec(sec) {
    const neg = sec < 0;
    const a = Math.abs(Math.round(sec));
    const m = Math.floor(a / 60);
    const s = a % 60;
    if (m === 0) return `${neg ? '-' : ''}${s}s`;
    return `${neg ? '-' : ''}${m}m${String(s).padStart(2, '0')}s`;
  }

  function fmtCost(usd, pricedCount, reqCount, t) {
    if (reqCount === 0) return '—';
    if (pricedCount === 0 || usd == null) return t('c11.unpriced');
    return '$' + usd.toFixed(2);
  }

  function tierOf(w, h) {
    if (h < 64) return 'XS';
    if (w >= 960 && h >= 440) return 'FS';
    if (w >= 880 && h >= 300) return 'XL';
    if (w >= 560) return 'M';
    if (h >= 340) return 'L';
    if (w < 372) return 'C';
    return 'S';
  }

  function agentColorVar(idx, isMain, unpricedOnly) {
    if (isMain) return '--ag-main';
    if (unpricedOnly) return '--ag-unp';
    const m = idx % 3;
    if (m === 1) return '--ag-odd';
    if (m === 2) return '--ag-even';
    return '--ag-alt';
  }

  function hexAlpha(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return hex;
    const v = parseInt(m[1], 16);
    return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
  }

  function easeOutQuintic(t) {
    const u = clamp(t, 0, 1);
    return 1 - Math.pow(1 - u, 4.2);
  }

  function detectTheme(el, optTheme) {
    if (optTheme === 'light' || optTheme === 'dark') return optTheme;
    if (!el) return 'dark';
    const lightSel = '.th-light, .fsp-light, [data-theme="light"], [data-panel-tone="light"]';
    if (el.matches && el.matches(lightSel)) return 'light';
    if (el.closest && el.closest(lightSel)) return 'light';
    const root = el.getRootNode && el.getRootNode();
    if (root && root.host) {
      const dt = root.host.getAttribute('data-theme');
      const pt = root.host.getAttribute('data-panel-tone');
      if (pt === 'light' || (dt === 'light' && pt !== 'dark')) return 'light';
    }
    if (typeof document !== 'undefined' && document.body && document.body.classList.contains('th-light')) {
      return 'light';
    }
    return 'dark';
  }

  function readPalette(el, themeHint, sharedCss) {
    const cs = (!sharedCss && typeof getComputedStyle === 'function') ? getComputedStyle(el) : null;
    const g = (k) => (sharedCss ? sharedCss.get(k) : (cs ? cs.getPropertyValue(k).trim() : ''));
    const isLight = detectTheme(el, themeHint) === 'light';
    return {
      isLight,
      card: g('--card') || (isLight ? '#FCFCFD' : '#151517'),
      line: g('--line') || (isLight ? 'rgba(17,19,28,.07)' : 'rgba(255,255,255,.065)'),
      line2: g('--line-2') || (isLight ? 'rgba(17,19,28,.12)' : 'rgba(255,255,255,.11)'),
      track: g('--track') || (isLight ? 'rgba(17,19,28,.055)' : 'rgba(255,255,255,.055)'),
      t1: g('--t1') || (isLight ? '#1C1D22' : '#ECECEF'),
      t2: g('--t2') || (isLight ? '#5C5F68' : '#A6A7AE'),
      t3: g('--t3') || (isLight ? '#959AA3' : '#6F7079'),
      ink: g('--ink') || (isLight ? '#1C1D22' : '#ECECEF'),
      live: g('--live') || (isLight ? '#2563EB' : '#338CED'),
      ok: g('--ok') || (isLight ? '#15803D' : '#2FBF71'),
      warn: g('--warn') || (isLight ? '#B45309' : '#E0A028'),
      mqFill: g('--mq-fill') || (isLight ? 'rgba(28,29,34,0.045)' : 'rgba(236,236,239,0.055)'),
      mqStroke: g('--mq-stroke') || (isLight ? 'rgba(28,29,34,0.45)' : 'rgba(236,236,239,0.52)'),
      colors: {
        '--ag-main': g('--ag-main') || (isLight ? '#5B8DEF' : '#5F8DE8'),
        '--ag-odd': g('--ag-odd') || (isLight ? '#768735' : '#7E8F3C'),
        '--ag-even': g('--ag-even') || (isLight ? '#2E8C7E' : '#3E9E8F'),
        '--ag-alt': g('--ag-alt') || (isLight ? '#2889AD' : '#38A3C7'),
        '--ag-unp': g('--ag-unp') || (isLight ? '#B87D22' : '#C9973F')
      },
      font: g('--ff') || '"Google Sans Flex","Google Sans",system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif'
    };
  }

  function ensureTipEl(anchorEl) {
    if (typeof document === 'undefined') return null;
    const root = anchorEl && anchorEl.getRootNode ? anchorEl.getRootNode() : document;
    const parent = (root && root !== document && root.appendChild) ? root : document.body;
    let tip = (root && root.getElementById ? root.getElementById('fsp-pd-tip') : null)
      || (root && root.querySelector ? root.querySelector('#fsp-pd-tip') : null)
      || document.getElementById('fsp-pd-tip');
    if (!tip && parent) {
      tip = document.createElement('div');
      tip.id = 'fsp-pd-tip';
      tip.className = 'fsp-pd-tip';
      tip.setAttribute('role', 'tooltip');
      tip.setAttribute('aria-hidden', 'true');
      tip.hidden = true;
      parent.appendChild(tip);
    }
    return tip;
  }

  const SVG_REFRESH = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72"/><path d="M13.5 2.8v2.7h-2.7"/></svg>';
  const SVG_EXPAND = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.8 2.8h3.4v3.4M6.2 13.2H2.8V9.8M13.2 2.8 9.2 6.8M2.8 13.2l4-4"/></svg>';
  const SVG_SHRINK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 6.2H9.8V2.8M2.8 9.8h3.4v3.4M9.8 6.2l3.4-3.4M6.2 9.8l-3.4 3.4"/></svg>';

  function botSVG(roleType, state, accentVar, size, opts) {
    const sz = size == null ? 28 : size;
    const o = opts || {};
    const st = state || 'done';
    const role = roleType || 'worker';
    const col = accentVar ? `var(${accentVar})` : 'var(--ag-main)';
    const tipCol = st === 'blocked' ? 'var(--bad)' : (st === 'waiting' ? 'var(--warn)' : col);
    const showOrbit = st === 'working' && sz >= 24 && !o.noOrbit;
    const showDoneBadge = st === 'done' && sz >= 22 && !o.noBadge;
    const showWarnBadge = st === 'blocked' && sz >= 22 && !o.noBadge;

    let headAndAnt = '';
    let eyes = '';
    if (role === 'coordinator') {
      headAndAnt = `
      <path d="M13 12.2 L10.8 6.6 M23 12.2 L25.2 6.6" stroke="${col}" stroke-width="1.5" stroke-linecap="round"/>
      <g class="bot-tip">
        <circle cx="10.4" cy="5.8" r="1.5" fill="${tipCol}"/>
        <circle cx="25.6" cy="5.8" r="1.5" fill="${tipCol}"/>
      </g>
      <path d="M4.2 17.6 v5.2 M31.8 17.6 v5.2" stroke="var(--t2)" stroke-width="1.5" stroke-linecap="round"/>
      <rect x="6.5" y="12.2" width="23" height="16.4" rx="5.4" fill="color-mix(in srgb,${col} 10%,var(--card))" stroke="currentColor" stroke-width="1.5"/>
      <rect x="9.6" y="15.4" width="16.8" height="10" rx="3" fill="none" stroke="color-mix(in srgb,${col} 35%,var(--line-2))" stroke-width="1"/>`;
      eyes = `
      <rect x="12.4" y="18.6" width="3.2" height="3.6" rx="1.4" fill="${col}"/>
      <rect x="20.4" y="18.6" width="3.2" height="3.6" rx="1.4" fill="${col}"/>`;
    } else if (role === 'research') {
      headAndAnt = `
      <path d="M18 12.8 V7.2 M15.6 7.2 h4.8" stroke="${col}" stroke-width="1.5" stroke-linecap="round"/>
      <g class="bot-tip"><circle cx="18" cy="5.6" r="1.45" fill="${tipCol}"/></g>
      <rect x="7.4" y="12.8" width="21.2" height="15.8" rx="5.2" fill="color-mix(in srgb,${col} 10%,var(--card))" stroke="currentColor" stroke-width="1.5"/>`;
      eyes = `
      <circle cx="14.5" cy="20.7" r="3" fill="none" stroke="${col}" stroke-width="1.5"/>
      <circle cx="14.5" cy="20.7" r="1" fill="${col}"/>
      <circle cx="22.6" cy="20.7" r="1.85" fill="none" stroke="${col}" stroke-width="1.5"/>`;
    } else if (role === 'helper') {
      headAndAnt = `
      <path d="M17.4 13.6 L19.6 9.8 L16.8 9.4 L19.8 5.2" stroke="${col}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      <g class="bot-tip"><circle cx="20.2" cy="4.8" r="1.35" fill="${tipCol}"/></g>
      <rect x="8.6" y="13.6" width="18.8" height="14.8" rx="5.4" fill="color-mix(in srgb,${col} 10%,var(--card))" stroke="currentColor" stroke-width="1.5"/>`;
      eyes = `
      <circle cx="14.6" cy="21" r="1.65" fill="${col}"/>
      <circle cx="21.4" cy="21" r="1.65" fill="${col}"/>`;
    } else {
      headAndAnt = `
      <path d="M18 12.8 V7.6" stroke="${col}" stroke-width="1.5" stroke-linecap="round"/>
      <g class="bot-tip"><circle cx="18" cy="5.8" r="1.8" fill="none" stroke="${tipCol}" stroke-width="1.5"/></g>
      <rect x="7.4" y="12.8" width="21.2" height="15.8" rx="5.2" fill="color-mix(in srgb,${col} 10%,var(--card))" stroke="currentColor" stroke-width="1.5"/>`;
      eyes = `
      <path d="M12.2 18.6 l2.8 2.1 l-2.8 2.1 M18.6 22.8 h4.4" stroke="${col}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    }

    const orbit = showOrbit
      ? `<circle class="bot-orbit" cx="18" cy="18.5" r="15.8" fill="none" stroke="${col}" stroke-opacity=".42" stroke-width="1.1" stroke-dasharray="6 4 2 4" stroke-linecap="round"/>`
      : '';
    const doneBadge = showDoneBadge
      ? '<g class="bot-done-badge"><circle cx="29.5" cy="28.5" r="4.2" fill="var(--ok)" stroke="var(--card)" stroke-width="1.4"/><path d="M27.7 28.5 l1.3 1.3 l2.4-2.5" stroke="#fff" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></g>'
      : '';
    const warnBadge = showWarnBadge
      ? '<g class="bot-warn-badge"><circle cx="29.5" cy="28.5" r="4.2" fill="var(--bad)" stroke="var(--card)" stroke-width="1.4"/><path d="M29.5 26.7 v2.1 M29.5 30.3 v.2" stroke="#fff" stroke-width="1.35" stroke-linecap="round"/></g>'
      : '';

    return `<svg class="bot-svg" data-role="${role}" data-st="${st}" width="${sz}" height="${sz}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${orbit}<g class="bot-body">${headAndAnt}<g class="bot-eyes">${eyes}</g></g>${doneBadge}${warnBadge}</svg>`;
  }

  function inferRoleType(name, roleStr, isMain) {
    if (isMain) return 'coordinator';
    const s = `${name || ''} ${roleStr || ''}`.toLowerCase();
    if (/\u63a2\u7d22|\u5ba1\u8ba1|\u7814\u7a76|\u89c6\u89c9|\u5b89\u5168|\u5ba1\u67e5|explore|research|audit|review|inspect/.test(s)) return 'research';
    if (/\u538b\u6d4b|\u5355\u6d4b|\u8f7b\u9a91|\u52a9\u624b|\u5feb\u901f|helper|fast|flash|bench|test/.test(s)) return 'helper';
    return 'worker';
  }

  function extractTierTag(modelStr, priced) {
    const s = String(modelStr || '');
    if (!priced || /local|ollama|selfhost|vllm/i.test(s)) return 'Local';
    if (/xhigh/i.test(s)) return 'XHigh';
    if (/high/i.test(s)) return 'High';
    if (/med|medium/i.test(s)) return 'Med';
    if (/low/i.test(s)) return 'Low';
    if (/flash|lite|mini|haiku|fast/i.test(s)) return 'Fast';
    return 'High';
  }

  function compactModelName(modelStr) {
    const s = String(modelStr || '—').trim();
    if (s.length <= 14) return s;
    return s
      .replace(/^Gemini\s+/i, 'Gemini ')
      .replace(/Claude\s+([\d.]+)\s+Sonnet.*/i, 'Sonnet $1')
      .replace(/Claude\s+([\d.]+)\s+Opus.*/i, 'Opus $1')
      .replace(/DeepSeek\s+V?([\d.]+)\s*Flash/i, 'DS-V$1F')
      .replace(/DeepSeek\s+V?([\d.]+)\s*Pro/i, 'DS-V$1P')
      .replace(/\s*\((XHigh|High|Medium|Med|Low)\)/i, '')
      .slice(0, 14);
  }

  function normalizeLiveData11(liveData, t) {
    const tr = typeof t === 'function' ? t : createTranslator();
    const ld = liveData && typeof liveData === 'object' ? liveData : {};

    if (Array.isArray(ld.agentOrder) && ld.hubByAgent && Array.isArray(ld.requests)) {
      const reqs = ld.requests.map((r, i) => ({
        n: Number(r.n != null ? r.n : (i + 1)),
        agentName: String(r.agentName || 'main'),
        isMain: Boolean(r.isMain || r.agentName === 'main'),
        model: String(r.model || r.modelShort || '—'),
        modelShort: String(r.modelShort || compactModelName(r.model)),
        relSec: Number(r.relSec != null ? r.relSec : -(ld.winSec || 240) * 0.5),
        totalDurationSec: Math.max(0.1, Number(r.totalDurationSec ?? r.dur ?? 1.2)),
        freshInputTokens: Math.max(0, Number(r.freshInputTokens ?? 0)),
        cacheWriteTokens: Math.max(0, Number(r.cacheWriteTokens ?? 0)),
        cacheReadTokens: Math.max(0, Number(r.cacheReadTokens ?? 0)),
        outputTokens: Math.max(0, Number(r.outputTokens ?? 0)),
        totalTokens: Math.max(0, Number(
          r.totalTokens
          ?? ((r.freshInputTokens || 0) + (r.cacheWriteTokens || 0) + (r.cacheReadTokens || 0) + (r.outputTokens || 0))
        )),
        costUSD: r.costUSD != null && Number.isFinite(Number(r.costUSD)) ? Number(r.costUSD) : null,
        priced: r.priced !== undefined ? Boolean(r.priced) : (r.isPriced !== undefined ? Boolean(r.isPriced) : (r.costUSD != null)),
        isStreaming: Boolean(r.isStreaming)
      }));
      const hubCopy = {};
      ld.agentOrder.forEach((nm, idx) => {
        const h = ld.hubByAgent[nm] || {};
        const isMain = Boolean(h.isMain || nm === 'main');
        const unp = h.colorVar === '--ag-unp';
        hubCopy[nm] = Object.assign({
          name: nm,
          label: h.label || nm,
          role: h.role || tr(`c11.role.${h.roleType || (isMain ? 'coordinator' : 'worker')}`),
          roleType: h.roleType || inferRoleType(nm, h.role, isMain),
          isMain,
          model: h.model || h.modelShort || '—',
          modelShort: h.modelShort || compactModelName(h.model),
          tierTag: h.tierTag || extractTierTag(h.model, !unp),
          baseStatus: h.baseStatus || h.status || 'completed',
          colorVar: h.colorVar || agentColorVar(idx, isMain, unp),
          tokPerSec: Number(h.tokPerSec || 84),
          toolCalls: Number(h.toolCalls || 0),
          progressPct: h.progressPct != null ? Number(h.progressPct) : (h.baseStatus === 'completed' ? 100 : 72),
          dispatchStep: h.dispatchStep || `S${String(idx + 1).padStart(2, '0')}`,
          liveBubble: h.liveBubble || h.taskTitle || '',
          span: Array.isArray(h.span) ? h.span : [-200, -2],
          taskTitle: h.taskTitle || '',
          taskStatus: h.taskStatus || h.baseStatus || 'completed',
          receipt: h.receipt || ''
        }, h);
      });
      return {
        winSec: Math.max(30, Number(ld.winSec || ld.timelineWindowSec || 240)),
        isLiveStreaming: Boolean(ld.isLiveStreaming),
        agentOrder: [...ld.agentOrder],
        hubByAgent: hubCopy,
        requests: reqs
      };
    }

    const rawReqsSrc = Array.isArray(ld.asc) && ld.asc.length
      ? ld.asc
      : (Array.isArray(ld.requests) && ld.requests.length
        ? [...ld.requests].sort((a, b) => (a.n || 0) - (b.n || 0))
        : (Array.isArray(ld.calls) ? ld.calls : []));
    const rawSteps = Array.isArray(ld.steps) ? ld.steps : [];
    const rawAgents = Array.isArray(ld.agents) ? ld.agents : [];
    const fleetSubs = Array.isArray(ld.agentFleetSummary && ld.agentFleetSummary.subagents)
      ? ld.agentFleetSummary.subagents
      : [];
    const delegatedTasks = Array.isArray(ld.agentFleetSummary && ld.agentFleetSummary.delegatedTasks)
      ? ld.agentFleetSummary.delegatedTasks
      : (Array.isArray(ld.taskList) ? ld.taskList : []);

    let maxTsMs = 0;
    let minRelSec = 0;
    rawReqsSrc.forEach((r) => {
      const ts = Number(r.timestampMs || r.ts || 0);
      if (ts > maxTsMs) maxTsMs = ts;
      if (r.relSec != null && Number.isFinite(Number(r.relSec)) && Number(r.relSec) < minRelSec) {
        minRelSec = Number(r.relSec);
      }
    });
    if (!maxTsMs) maxTsMs = Date.now();

    let minComputedRel = minRelSec;
    const rawReqs = rawReqsSrc.map((r, idx) => {
      const isMain = r.isMain !== undefined
        ? Boolean(r.isMain)
        : (r.agentRole ? r.agentRole !== 'subagent' : (!r.agentName || r.agentName === 'main'));
      const agentName = String(r.agentName || (isMain ? 'main' : `subagent-${idx + 1}`));
      const cw = Math.max(0, Number(r.cacheWriteTokens ?? r.cacheCreationInputTokens ?? 0));
      const rawFresh = Math.max(0, Number(r.freshInputTokens ?? r.inputTokens ?? 0));
      const freshIn = r.uncachedFreshTokens != null
        ? Math.max(0, Number(r.uncachedFreshTokens))
        : (r.freshInputIncludesCacheWrite ? Math.max(0, rawFresh - cw) : rawFresh);
      const cacheRead = Math.max(0, Number(r.cacheReadTokens ?? r.cacheTokens ?? 0));
      const output = Math.max(0, Number(r.outputTokens ?? 0));
      const totalTokens = Math.max(0, Number(r.totalTokens ?? (freshIn + cw + cacheRead + output)));
      const dur = Math.max(0.2, Number(r.totalDurationSec ?? r.modelDurationSec ?? r.durationSec ?? 1.4));
      let relSec;
      if (r.relSec != null && Number.isFinite(Number(r.relSec))) {
        relSec = Number(r.relSec);
      } else if (Number(r.timestampMs || r.ts || 0) > 0) {
        relSec = (Number(r.timestampMs || r.ts) - maxTsMs) / 1000;
      } else {
        relSec = -(rawReqsSrc.length - idx) * 8;
      }
      if (relSec - dur < minComputedRel) minComputedRel = relSec - dur;
      const priced = r.isPriced !== undefined
        ? Boolean(r.isPriced)
        : (r.priced !== undefined ? Boolean(r.priced) : (r.costUSD != null && Number.isFinite(Number(r.costUSD))));
      const costUSD = priced && r.costUSD != null && Number.isFinite(Number(r.costUSD))
        ? Number(r.costUSD)
        : null;
      const model = String(r.model || r.modelShort || '—');
      const modelShort = String(r.modelShort || compactModelName(model));
      return {
        n: Number(r.n != null ? r.n : (idx + 1)),
        agentName,
        isMain,
        model,
        modelShort,
        relSec: +relSec.toFixed(2),
        totalDurationSec: +dur.toFixed(2),
        freshInputTokens: freshIn,
        cacheWriteTokens: cw,
        cacheReadTokens: cacheRead,
        outputTokens: output,
        totalTokens,
        costUSD,
        priced,
        tps: r.tps != null && Number.isFinite(Number(r.tps)) ? Number(r.tps) : null,
        isFailed: Boolean(r.isFailed || r.status === 'failed'),
        isStreaming: Boolean(r.isStreaming),
        stepIndex: r.stepIndex != null ? Number(r.stepIndex) : null
      };
    });

    const winSec = Math.max(
      60,
      Number(ld.winSec || ld.timelineWindowSec || Math.ceil(Math.abs(minComputedRel) / 30) * 30 || 240)
    );

    const orderSet = new Set();
    const agentMetaMap = new Map();
    rawAgents.forEach((a) => {
      if (!a || !a.name) return;
      orderSet.add(String(a.name));
      agentMetaMap.set(String(a.name), a);
    });
    fleetSubs.forEach((s) => {
      const nm = String((s && (s.name || s.role || s.agentId)) || '').trim();
      if (!nm) return;
      orderSet.add(nm);
      if (!agentMetaMap.has(nm)) agentMetaMap.set(nm, s);
    });
    rawReqs.forEach((r) => orderSet.add(r.agentName));
    if (!orderSet.size) orderSet.add('main');

    const agentOrder = Array.from(orderSet).sort((a, b) => {
      if (a === 'main') return -1;
      if (b === 'main') return 1;
      return 0;
    });

    const hubByAgent = {};
    agentOrder.forEach((nm, idx) => {
      const meta = agentMetaMap.get(nm) || {};
      const fleetMeta = fleetSubs.find((s) => s && (s.name === nm || s.agentId === nm || s.role === nm)) || {};
      const subReqs = rawReqs.filter((r) => r.agentName === nm);
      const reqNums = new Set(subReqs.map((r) => r.n));
      const isMain = Boolean(meta.isMain || nm === 'main');

      let toolCalls = Number(meta.toolCalls ?? fleetMeta.toolCalls ?? 0);
      if (!toolCalls && rawSteps.length) {
        for (let si = 0; si < rawSteps.length; si++) {
          const st = rawSteps[si];
          if (st.lane !== 'model' && st.lane !== 'subagent' && ((st.reqNum != null && reqNums.has(st.reqNum)) || (isMain && agentOrder.length === 1))) {
            toolCalls++;
          }
        }
      }

      const lastReq = subReqs[subReqs.length - 1] || null;
      const model = String(meta.model || fleetMeta.model || (lastReq && lastReq.model) || meta.modelShort || '—');
      const modelShort = String(meta.modelShort || (lastReq && lastReq.modelShort) || compactModelName(model));
      const hasPriced = subReqs.some((r) => r.priced && r.costUSD != null);
      const isUnpricedOnly = subReqs.length > 0 && !hasPriced;
      const hasFail = subReqs.some((r) => r.isFailed) || String(meta.status || '').toLowerCase() === 'blocked';
      const isRunning = subReqs.some((r) => r.isStreaming)
        || String(meta.status || '').toLowerCase() === 'running'
        || String(meta.status || '').toLowerCase() === 'working'
        || (isMain && Boolean(ld.isLiveStreaming));
      const isWaiting = String(meta.status || '').toLowerCase() === 'waiting';
      const baseStatus = hasFail ? 'blocked' : (isRunning ? 'running' : (isWaiting ? 'waiting' : (subReqs.length > 0 ? 'completed' : 'waiting')));

      const tpsArr = subReqs.map((r) => r.tps).filter((v) => v != null && v > 0);
      const totOut = sum(subReqs.map((r) => r.outputTokens));
      const totDur = sum(subReqs.map((r) => r.totalDurationSec));
      const tokPerSec = Number(meta.tokPerSec || fleetMeta.tokPerSec || (
        tpsArr.length
          ? Math.round(sum(tpsArr) / tpsArr.length)
          : (totDur > 0 && totOut > 0 ? Math.round(totOut / Math.max(0.4, totDur * 0.55)) : 0)
      ));

      const minSpan = subReqs.length ? Math.min(...subReqs.map((r) => r.relSec - r.totalDurationSec)) : -winSec * 0.6;
      const maxSpan = subReqs.length ? Math.max(...subReqs.map((r) => r.relSec)) : -4;
      const roleType = meta.roleType || fleetMeta.roleType || inferRoleType(nm, meta.role || fleetMeta.role, isMain);
      const role = meta.role || fleetMeta.role || tr(`c11.role.${roleType}`);
      const firstStep = subReqs.length && subReqs[0].stepIndex != null
        ? `S${String(subReqs[0].stepIndex).padStart(2, '0')}`
        : `S${String(idx + 1).padStart(2, '0')}`;
      const matchedTask = delegatedTasks.find((tk) => tk && (tk.agentName === nm || tk.owner === nm))
        || (isMain ? delegatedTasks[0] : delegatedTasks[idx])
        || null;
      const taskTitle = String(
        meta.taskTitle
        || fleetMeta.taskTitle
        || (matchedTask && (matchedTask.title || matchedTask.summary))
        || (isMain ? tr('c11.fallback.mainTask') : tr('c11.fallback.subTask'))
      );
      const receipt = String(
        meta.receipt
        || fleetMeta.receipt
        || tr('c11.fallback.receipt', {
          reqs: subReqs.length,
          tok: fmtTok(sum(subReqs.map((r) => r.totalTokens))),
          tools: toolCalls
        })
      );
      const liveBubble = String(
        meta.liveBubble
        || fleetMeta.liveBubble
        || (subReqs.length > 0 ? taskTitle : tr('c11.fallback.waitBubble'))
      );

      hubByAgent[nm] = {
        name: nm,
        label: String(meta.label || (isMain ? tr('c11.mainAgent') : nm)),
        role,
        roleType,
        isMain,
        model,
        modelShort,
        tierTag: String(meta.tierTag || extractTierTag(model, !isUnpricedOnly)),
        baseStatus,
        colorVar: meta.colorVar || agentColorVar(idx, isMain, isUnpricedOnly),
        tokPerSec,
        toolCalls,
        progressPct: meta.progressPct != null
          ? clamp(Number(meta.progressPct), 0, 100)
          : (baseStatus === 'completed' ? 100 : (baseStatus === 'running' ? 72 : (baseStatus === 'blocked' ? 48 : 30))),
        dispatchStep: String(meta.dispatchStep || firstStep),
        liveBubble,
        span: Array.isArray(meta.span) ? meta.span : [clamp(minSpan, -winSec, -2), clamp(maxSpan, -winSec + 2, -0.5)],
        taskTitle,
        taskStatus: meta.taskStatus || (baseStatus === 'running' ? 'in_progress' : baseStatus),
        receipt
      };
    });

    rawReqs.sort((a, b) => a.relSec - b.relSec);
    rawReqs.forEach((r, i) => { if (!r.n) r.n = i + 1; });

    return {
      winSec,
      isLiveStreaming: Boolean(ld.isLiveStreaming || rawReqs.some((r) => r.isStreaming)),
      agentOrder,
      hubByAgent,
      requests: rawReqs
    };
  }

  function computeAgentLedger(D, filter) {
    const tr = filter && filter.trange ? filter.trange : null;
    const matchedReqs = tr
      ? D.requests.filter((r) => {
        const rEnd = r.relSec;
        const rStart = rEnd - Math.max(0.5, r.totalDurationSec);
        return rEnd >= tr[0] && rStart <= tr[1];
      })
      : D.requests;

    const byName = new Map();
    D.agentOrder.forEach((nm) => byName.set(nm, []));
    matchedReqs.forEach((r) => {
      if (!byName.has(r.agentName)) byName.set(r.agentName, []);
      byName.get(r.agentName).push(r);
    });

    let totalCostUSD = 0;
    let totalPriced = 0;
    let totalTokens = 0;
    let subagentCostUSD = 0;
    let subagentPriced = 0;
    let subagentUnpriced = 0;

    matchedReqs.forEach((r) => {
      totalTokens += r.totalTokens;
      if (r.priced && r.costUSD != null) {
        totalCostUSD += r.costUSD;
        totalPriced++;
        if (!r.isMain) {
          subagentCostUSD += r.costUSD;
          subagentPriced++;
        }
      } else if (!r.isMain) {
        subagentUnpriced++;
      }
    });

    const buckets = 32;
    const winSec = D.winSec;
    const stepSec = winSec / buckets;

    const agents = D.agentOrder.map((nm, idx) => {
      const hub = D.hubByAgent[nm];
      const sub = byName.get(nm) || [];
      const reqCount = sub.length;
      let aIn = 0;
      let aCw = 0;
      let aCa = 0;
      let aOut = 0;
      let aTot = 0;
      let aDur = 0;
      let aCost = 0;
      let aPriced = 0;
      let aUnpriced = 0;
      let maxReqNum = null;
      sub.forEach((r) => {
        aIn += r.freshInputTokens;
        aCw += r.cacheWriteTokens;
        aCa += r.cacheReadTokens;
        aOut += r.outputTokens;
        aTot += r.totalTokens;
        aDur += r.totalDurationSec;
        if (r.priced && r.costUSD != null) { aCost += r.costUSD; aPriced++; }
        else aUnpriced++;
        if (maxReqNum == null || r.n > maxReqNum) maxReqNum = r.n;
      });
      const denom = aIn + aCw + aCa;
      const cacheHitPct = denom > 0 ? Math.round((aCa / denom) * 100) : null;
      const isRunning = sub.some((r) => r.isStreaming) || (!tr && hub.baseStatus === 'running');
      const isBlocked = !tr && hub.baseStatus === 'blocked';
      const isWaiting = !tr && hub.baseStatus === 'waiting';
      const isUnpricedOnly = reqCount > 0 && aPriced === 0;
      const botState = isBlocked ? 'blocked' : (isRunning ? 'working' : (isWaiting ? 'waiting' : (reqCount === 0 ? 'waiting' : 'done')));
      const statusKey = isBlocked ? 'blocked' : (isRunning ? 'running' : (isWaiting ? 'waiting' : (reqCount === 0 ? 'idle' : 'completed')));
      const fullCount = D.requests.filter((r) => r.agentName === nm).length;
      const scaleRatio = fullCount > 0 ? reqCount / fullCount : 0;
      const toolCallsScaled = reqCount > 0 ? Math.max(1, Math.round((hub.toolCalls || 0) * scaleRatio)) : 0;

      let sharePct = 0;
      let shareBasis = 'cost';
      if (reqCount === 0) {
        sharePct = 0;
      } else if (!isUnpricedOnly && totalCostUSD > 0 && subagentUnpriced === 0) {
        sharePct = (aCost / totalCostUSD) * 100;
        shareBasis = 'cost';
      } else {
        sharePct = isUnpricedOnly || totalCostUSD <= 0
          ? (aTot / Math.max(1, totalTokens)) * 100
          : (aCost / totalCostUSD) * 100;
        shareBasis = (isUnpricedOnly || totalCostUSD <= 0) ? 'token' : 'cost';
      }

      const fullReqs = D.requests.filter((r) => r.agentName === nm);
      const wave = new Array(buckets).fill(0);
      for (let b = 0; b < buckets; b++) {
        const tA = -winSec + b * stepSec;
        const tB = tA + stepSec;
        let cnt = 0;
        for (let k = 0; k < fullReqs.length; k++) {
          const rq = fullReqs[k];
          const rEnd = rq.relSec;
          const rStart = rEnd - Math.max(1.2, rq.totalDurationSec);
          if (rEnd >= tA && rStart <= tB) cnt++;
        }
        wave[b] = cnt;
      }

      return {
        idx,
        name: nm,
        label: hub.label,
        role: hub.role,
        roleType: hub.roleType,
        isMain: hub.isMain,
        model: hub.model,
        modelShort: hub.modelShort,
        tierTag: hub.tierTag,
        colorVar: hub.colorVar,
        reqCount,
        totalTokens: aTot,
        freshInputTokens: aIn,
        cacheWriteTokens: aCw,
        cacheReadTokens: aCa,
        outputTokens: aOut,
        cacheHitPct,
        durationSec: aDur,
        tokPerSec: hub.tokPerSec,
        toolCalls: toolCallsScaled,
        progressPct: hub.progressPct,
        dispatchStep: hub.dispatchStep,
        liveBubble: hub.liveBubble,
        span: hub.span,
        costUSD: aPriced > 0 ? aCost : null,
        pricedCount: aPriced,
        unpricedCount: aUnpriced,
        isUnpricedOnly,
        sharePct: reqCount > 0 ? clamp(sharePct, 3, 100) : 0,
        shareRawPct: reqCount > 0 ? Math.round(sharePct) : 0,
        shareBasis,
        status: statusKey,
        botState,
        recentReq: maxReqNum != null ? `R${maxReqNum}` : '—',
        taskTitle: hub.taskTitle,
        taskStatus: hub.taskStatus,
        receipt: hub.receipt,
        wave
      };
    });

    const subagentCount = agents.filter((a) => !a.isMain).length;
    return {
      agents,
      matchedReqCount: matchedReqs.length,
      totalReqCount: D.requests.length,
      totalTokens,
      totalCostUSD,
      totalPriced,
      subagentCount,
      subagentCostUSD,
      subagentPriced,
      subagentUnpriced,
      hasRunning: agents.some((a) => a.status === 'running')
    };
  }

  const VALID_VIZ = ['squad', 'topology', 'lanes', 'board'];

  function mountCard11(cardEl, liveData, uiState) {
    if (!cardEl) throw new Error('mountCard11 requires a valid cardEl');
    if (cardEl._agpD11 && typeof cardEl._agpD11.destroy === 'function') {
      cardEl._agpD11.destroy();
    }

    if (!cardEl.id) cardEl.id = 'fsp-card-agent-collab';
    const opts = uiState && typeof uiState === 'object' ? Object.assign({}, uiState) : {};
    let t = createTranslator(opts.tx, opts.lang);
    const tipEl = ensureTipEl(cardEl);

    const initFilter = opts.filter && typeof opts.filter === 'object'
      ? {
        agent: opts.filter.agent || null,
        agents: Array.isArray(opts.filter.agents) ? [...opts.filter.agents] : null,
        trange: Array.isArray(opts.filter.trange) && opts.filter.trange.length === 2 ? [...opts.filter.trange] : null
      }
      : { agent: null, agents: null, trange: null };

    const st = {
      hostEl: cardEl,
      cardEl: null,
      opts,
      theme: detectTheme(cardEl, opts.theme),
      viz: VALID_VIZ.includes(opts.cardView || opts.viz || opts.initialView) ? (opts.cardView || opts.viz || opts.initialView) : 'squad',
      animOn: opts.anim !== undefined ? Boolean(opts.anim) : true,
      freeze: Boolean(opts.freeze),
      isFullscreen: Boolean(opts.isFullscreen || opts.forceTier === 'FS' || opts.tier === 'FS'),
      livePulse: 0.5,
      filter: initFilter,
      laneOffset: 0,
      D: normalizeLiveData11(liveData, t),
      ledger: null,
      w: 980,
      h: 560,
      iw: 978,
      tier: 'FS',
      multiH: 113,
      pal: null,
      agCanvas: null,
      drawLanesOverlay: null,
      agAnim: { hoverLane: -1, drag: null, locked: null, snap: null, fade: null, rafId: 0, lastPaintMs: 0 },
      lastDragPerf: null,
      destroyed: false
    };

    const q = (sel, root) => (root || st.cardEl || cardEl).querySelector(sel);
    const qa = (sel, root) => Array.from((root || st.cardEl || cardEl).querySelectorAll(sel));

    const hasAnyFilter = () => Boolean(
      st.filter.agent
      || (st.filter.agents && st.filter.agents.length)
      || st.filter.trange
    );

    const isAgentActive = (agName) => {
      if (st.filter.agent) return agName === st.filter.agent;
      if (st.filter.agents && st.filter.agents.length) return st.filter.agents.includes(agName);
      return true;
    };

    const getFocusAgent = (ledger) => {
      if (st.filter.agent) {
        const f = ledger.agents.find((a) => a.name === st.filter.agent);
        if (f) return f;
      }
      if (st.filter.agents && st.filter.agents.length) {
        const f = ledger.agents.find((a) => a.name === st.filter.agents[0]);
        if (f) return f;
      }
      return ledger.agents.find((a) => a.botState === 'working' && !a.isMain) || ledger.agents[0];
    };

    const notifyFilterChange = () => {
      if (typeof st.opts.onFilterChange === 'function') {
        st.opts.onFilterChange(JSON.parse(JSON.stringify(st.filter)));
      }
    };

    const measureHost = () => {
      const r = cardEl.getBoundingClientRect ? cardEl.getBoundingClientRect() : { width: 0, height: 0 };
      const w = Math.max(200, Math.round(Number(st.opts.width || st.opts.w || r.width || cardEl.clientWidth || 980)));
      const h = Math.max(32, Math.round(Number(st.opts.height || st.opts.h || r.height || cardEl.clientHeight || 560)));
      st.w = w;
      st.h = h;
      st.iw = Math.max(200, w - 2);
      const forced = st.opts.forceTier || st.opts.tier;
      st.tier = (forced === 'FS' || forced === 'XS') ? forced : tierOf(w, h);
      st.isFullscreen = st.tier === 'FS' || Boolean(st.opts.isFullscreen);
    };

    function buildVizSwitcherHtml(activeViz, animOn, compact) {
      const modes = [
        { id: 'squad', name: t('c11.viz.squad'), full: t('c11.viz.squadFull') },
        { id: 'topology', name: t('c11.viz.topology'), full: t('c11.viz.topologyFull') },
        { id: 'lanes', name: t('c11.viz.lanes'), full: t('c11.viz.lanesFull') },
        { id: 'board', name: t('c11.viz.board'), full: t('c11.viz.boardFull') }
      ];
      const btns = modes.map((m) => (
        `<button type="button" data-card-viz="${m.id}" data-fsp-vsw="agent-collab:${m.id}" aria-pressed="${m.id === activeViz ? 'true' : 'false'}" title="${escHtml(m.full)}">${escHtml(m.name)}</button>`
      )).join('');
      const animBtn = compact
        ? ''
        : `<button type="button" class="anim-btn" data-act="toggle-anim" aria-pressed="${animOn ? 'true' : 'false'}" title="${escHtml(t('c11.anim.tip'))}"><i></i><span>${escHtml(animOn ? t('c11.anim.on') : t('c11.anim.off'))}</span></button>`;
      return `<div class="viz-seg" role="group" aria-label="${escHtml(t('c11.viz.switchAria'))}"><span class="viz-ind fsp-vseg-ind"></span>${btns}</div>${animBtn}`;
    }

    function buildDetailDockHtml(ag) {
      if (!ag) return '';
      const costTxt = fmtCost(ag.costUSD, ag.pricedCount, ag.reqCount, t);
      const stCls = ag.botState === 'working' ? 'ru' : (ag.botState === 'blocked' ? 'wa' : 'ok');
      const stLbl = ag.botState === 'working'
        ? t('c11.st.dock.working')
        : (ag.botState === 'waiting'
          ? t('c11.st.dock.waiting')
          : (ag.botState === 'blocked' ? t('c11.st.dock.blocked') : t('c11.st.dock.done')));
      return `<div class="detail-dock" data-focus-ag="${escHtml(ag.name)}">
    <div class="dd-row1">
      <span class="dd-who">${botSVG(ag.roleType, ag.botState, ag.colorVar, 20, { noOrbit: true, noBadge: true })}<span>${escHtml(ag.label)}</span></span>
      <span class="dd-badge">${escHtml(ag.model)}</span>
      <span class="dd-tag ${stCls}">${escHtml(stLbl)} · ${ag.progressPct}%</span>
      <div class="dd-kpis">
        <span>${escHtml(t('c11.dock.input'))} <b>${fmtTok(ag.freshInputTokens)}</b></span>
        <span>${escHtml(t('c11.dock.cache'))} <b>${fmtTok(ag.cacheReadTokens)}</b> (${ag.cacheHitPct ?? 0}%)</span>
        <span>${escHtml(t('c11.dock.output'))} <b>${fmtTok(ag.outputTokens)}</b></span>
        <span>${escHtml(t('c11.dock.speed'))} <b>${ag.tokPerSec} tok/s</b></span>
        <span>${escHtml(t('c11.dock.tools'))} <b>${ag.toolCalls}</b></span>
        <span>${escHtml(t('c11.dock.cost'))} <b>${escHtml(costTxt)}</b></span>
      </div>
    </div>
    <div class="dd-row2">
      <div class="dd-box" title="${escHtml(ag.taskTitle)}">
        <div class="dd-box-hd"><span>${escHtml(t('c11.dock.briefTitle', { step: ag.dispatchStep }))}</span><span>${escHtml(ag.liveBubble)}</span></div>
        <div class="dd-box-tx">${escHtml(ag.taskTitle)}</div>
      </div>
      <div class="dd-box" title="${escHtml(ag.receipt)}">
        <div class="dd-box-hd"><span>${escHtml(t('c11.dock.receiptTitle'))}</span><span>${escHtml(t('c11.dock.recentDur', { req: ag.recentReq, dur: fmtDur(ag.durationSec) }))}</span></div>
        <div class="dd-box-tx">${escHtml(ag.receipt)}</div>
      </div>
    </div>
  </div>`;
    }

    function buildSquadDeckHtml(ledger, tier, iw) {
      const filterActive = hasAnyFilter();
      const ags = ledger.agents;
      const maxCols = iw >= 860 ? 5 : (iw >= 560 ? 3 : 2);
      const cols = Math.min(maxCols, Math.max(1, ags.length));
      const isMultiRow = ags.length > maxCols;
      const deckCls = isMultiRow ? 'sq-deck sq-multi-row' : 'sq-deck';

      const items = ags.map((ag) => {
        const active = isAgentActive(ag.name);
        const isSel = st.filter.agent === ag.name || (st.filter.agents && st.filter.agents.includes(ag.name));
        const cls = ['sq-pod', filterActive && !active ? 'dim' : ''].filter(Boolean).join(' ');
        const costTxt = fmtCost(ag.costUSD, ag.pricedCount, ag.reqCount, t);
        const botSz = isMultiRow ? 22 : 26;
        return `<button type="button" class="${cls}" style="--c:var(${ag.colorVar})" aria-pressed="${isSel ? 'true' : 'false'}" data-fsp-f="agent:${escHtml(ag.name)}" data-ag="${escHtml(ag.name)}">
      <div class="sq-head">
        <span class="sq-av">${botSVG(ag.roleType, ag.botState, ag.colorVar, botSz)}</span>
        <div class="sq-id">
          <div class="sq-nm-r"><span class="sq-nm">${escHtml(ag.label)}</span></div>
          <div class="sq-mod"><span>${escHtml(ag.modelShort)}</span><em>${escHtml(ag.tierTag)}</em></div>
        </div>
      </div>
      <div class="sq-stat"><span><b>${fmtTok(ag.totalTokens)}</b> · ${ag.tokPerSec}t/s</span><span>${fmtDur(ag.durationSec)} · ${escHtml(costTxt)}</span></div>
      <div class="sq-prog"><i style="width:${ag.progressPct}%"></i></div>
      <div class="sq-bub" title="${escHtml(ag.liveBubble)}">${escHtml(ag.liveBubble)}</div>
    </button>`;
      }).join('');
      return `<div class="${deckCls}" style="--sq-cols:${cols}">${items}</div>`;
    }

    function buildTopologyHtml(ledger, tier, focusAg) {
      const ags = ledger.agents;
      const mainAg = ags.find((a) => a.isMain) || ags[0];
      const subs = ags.filter((a) => a.name !== mainAg.name);
      const filterActive = hasAnyFilter();
      const W = 584;
      const H = subs.length > 5 ? Math.max(216, subs.length * 38 + 22) : 216;
      const mx = 104;
      const my = H / 2;

      let edgesSvg = '';
      let nodesSvg = '';
      const mSel = st.filter.agent === mainAg.name;
      const mDim = filterActive && !isAgentActive(mainAg.name);

      if (subs.length === 0) {
        edgesSvg = `<path class="topo-edge active" style="--c:var(${mainAg.colorVar})" d="M 184 ${my} C 260 ${my - 30}, 340 ${my + 30}, 430 ${my}"/>
      <rect class="topo-pill-bg" x="242" y="${my - 10}" width="136" height="20" rx="10"/>
      <text class="topo-pill-tx" x="310" y="${my + 3}" text-anchor="middle">${escHtml(t('c11.topo.soloLoop'))}</text>`;
      } else {
        const gap = (H - 22) / Math.max(1, subs.length);
        subs.forEach((ag, i) => {
          const sy = Math.round(11 + gap * (i + 0.5));
          const sx = 412;
          const x1 = mx + 74;
          const d = `M ${x1} ${my} C ${x1 + 78} ${my}, ${sx - 106} ${sy}, ${sx} ${sy}`;
          const isSel = st.filter.agent === ag.name || (st.filter.agents && st.filter.agents.includes(ag.name));
          const isDim = filterActive && !isAgentActive(ag.name);
          const isAct = ag.botState === 'working';
          const eCls = ['topo-edge', isAct ? 'active' : '', isSel ? 'sel' : '', isDim ? 'dim' : ''].filter(Boolean).join(' ');
          const tMid = i % 2 === 0 ? 0.56 : 0.44;
          const midX = Math.round(x1 + (sx - x1) * tMid);
          const midY = Math.round(my + (sy - my) * (i % 2 === 0 ? 0.78 : 0.62));
          const pillTxt = `${ag.dispatchStep} · ${fmtTok(ag.totalTokens)} · ${fmtDur(ag.durationSec)}`;
          const ptColor = `var(${ag.colorVar})`;
          const particles = (isAct || ag.botState === 'waiting') ? `
        <circle class="topo-pt fwd" r="3.1" fill="${ptColor}" style="offset-path:path('${d}');animation-delay:${-(0.65 + i * 0.45).toFixed(2)}s"/>
        <circle class="topo-pt fwd" r="1.9" fill="${ptColor}" fill-opacity=".48" style="offset-path:path('${d}');animation-delay:${-(0.52 + i * 0.45).toFixed(2)}s"/>
        <circle class="topo-pt rev" r="2.5" fill="var(--ok)" style="offset-path:path('${d}');animation-delay:${-(1.15 + i * 0.55).toFixed(2)}s"/>` : '';
          edgesSvg += `<g>
        <path class="${eCls}" style="--c:${ptColor}" d="${d}"/>
        ${particles}
        <rect class="topo-pill-bg" x="${midX - 52}" y="${midY - 8.5}" width="104" height="17" rx="8.5"/>
        <text class="topo-pill-tx" x="${midX}" y="${midY + 3}" text-anchor="middle">${escHtml(pillTxt)}</text>
      </g>`;

          const nCls = ['topo-node', isSel ? 'sel' : '', isDim ? 'dim' : ''].filter(Boolean).join(' ');
          nodesSvg += `<g class="${nCls}" data-ag="${escHtml(ag.name)}" tabindex="0" role="button" aria-pressed="${isSel ? 'true' : 'false'}" aria-label="${escHtml(t('c11.topo.selSubAria', { label: ag.label }))}">
        <rect class="topo-node-bg" x="${sx}" y="${sy - 17}" width="160" height="34" rx="8"/>
        <g transform="translate(${sx + 5},${sy - 13})">${botSVG(ag.roleType, ag.botState, ag.colorVar, 26)}</g>
        <text x="${sx + 36}" y="${sy - 2}" fill="var(--t1)" font-size="10.5" font-weight="450">${escHtml(ag.label.slice(0, 8))}</text>
        <text x="${sx + 36}" y="${sy + 10.5}" fill="var(--t3)" font-size="9.5">${escHtml(ag.modelShort)} · ${ag.tokPerSec}t/s</text>
      </g>`;
        });
      }

      const mainNodeSvg = `<g class="topo-node${mSel ? ' sel' : ''}${mDim ? ' dim' : ''}" data-ag="${escHtml(mainAg.name)}" tabindex="0" role="button" aria-pressed="${mSel ? 'true' : 'false'}" aria-label="${escHtml(t('c11.topo.selMainAria', { label: mainAg.label }))}">
    <rect class="topo-node-bg" x="14" y="${my - 36}" width="164" height="72" rx="11"/>
    <g transform="translate(22,${my - 20})">${botSVG('coordinator', mainAg.botState, mainAg.colorVar, 40)}</g>
    <text x="68" y="${my - 11}" fill="var(--t1)" font-size="11.5" font-weight="450">${escHtml(mainAg.label)}</text>
    <text x="68" y="${my + 3}" fill="var(--t2)" font-size="9.5">${escHtml(mainAg.modelShort)}</text>
    <text x="68" y="${my + 17}" fill="var(--t3)" font-size="9.5">${mainAg.reqCount}R · ${fmtTok(mainAg.totalTokens)} · ${mainAg.tokPerSec}t/s</text>
  </g>`;

      const fa = focusAg || mainAg;
      const fTot = Math.max(1, fa.freshInputTokens + fa.cacheReadTokens + fa.outputTokens);
      const pIn = ((fa.freshInputTokens / fTot) * 100).toFixed(1);
      const pCa = ((fa.cacheReadTokens / fTot) * 100).toFixed(1);
      const pOut = ((fa.outputTokens / fTot) * 100).toFixed(1);
      const showInsp = tier === 'FS' || tier === 'XL';

      const inspHtml = showInsp ? `<div class="topo-insp">
    <div class="ti-hd">
      <span class="sq-av" style="--c:var(${fa.colorVar})">${botSVG(fa.roleType, fa.botState, fa.colorVar, 26)}</span>
      <div class="ti-meta">
        <div class="ti-nm"><span>${escHtml(fa.label)}</span><span class="dd-badge">${escHtml(fa.role)}</span></div>
        <div class="ti-sub">${escHtml(fa.model)} · ${escHtml(fa.recentReq)} · ${escHtml(fa.dispatchStep)}</div>
      </div>
    </div>
    <div class="ti-grid">
      <div class="ti-kv"><span>${escHtml(t('c11.topo.reqTools'))}</span><b>${fa.reqCount}R · ${fa.toolCalls} ${escHtml(t('c11.toolUnit'))}</b></div>
      <div class="ti-kv"><span>${escHtml(t('c11.topo.spdDur'))}</span><b>${fa.tokPerSec}t/s · ${fmtDur(fa.durationSec)}</b></div>
      <div class="ti-kv"><span>${escHtml(t('c11.topo.estCost'))}</span><b>${escHtml(fmtCost(fa.costUSD, fa.pricedCount, fa.reqCount, t))}</b></div>
    </div>
    <div class="ti-split">
      <div class="ti-sbar"><i style="width:${pIn}%;background:var(--ag-main)"></i><i style="width:${pCa}%;background:var(--ag-even)"></i><i style="width:${pOut}%;background:var(--ag-alt)"></i></div>
      <div class="ti-sleg"><span>${escHtml(t('c11.topo.inShort'))} <b>${fmtTok(fa.freshInputTokens)}</b></span><span>${escHtml(t('c11.topo.cacheShort'))} <b>${fmtTok(fa.cacheReadTokens)}</b> (${fa.cacheHitPct ?? 0}%)</span><span>${escHtml(t('c11.topo.outShort'))} <b>${fmtTok(fa.outputTokens)}</b></span></div>
    </div>
    <div class="ti-note">
      <div title="${escHtml(fa.taskTitle)}"><span>${escHtml(t('c11.topo.briefTag'))}</span>${escHtml(fa.taskTitle)}</div>
      <div title="${escHtml(fa.receipt)}"><span>${escHtml(t('c11.topo.receiptTag'))}</span>${escHtml(fa.receipt)}</div>
    </div>
  </div>` : '';

      return `<div class="topo-wrap">
    <div class="topo-graph"><svg class="topo-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${edgesSvg}${mainNodeSvg}${nodesSvg}</svg></div>
    ${inspHtml}
  </div>`;
    }

    function buildLanesHtml(ledger, D) {
      const filterActive = hasAnyFilter();
      const visAgs = ledger.agents;
      const winSec = D.winSec;
      const rowsHtml = visAgs.map((ag) => {
        const isSel = st.filter.agent === ag.name || (st.filter.agents && st.filter.agents.includes(ag.name));
        const isDim = filterActive && !isAgentActive(ag.name);
        const cls = ['lane-row', isSel ? 'sel' : '', isDim ? 'dim' : ''].filter(Boolean).join(' ');
        const sp = ag.span || [-winSec * 0.8, -4];
        const leftPct = clamp(((sp[0] + winSec) / winSec) * 100, 1.5, 80);
        const rightPct = clamp(((sp[1] + winSec) / winSec) * 100, leftPct + 12, 92.5);
        const widthPct = Math.max(12, rightPct - leftPct);
        const pilotHtml = ag.botState === 'working'
          ? `<span class="lane-pilot moving" style="left:${rightPct.toFixed(1)}%;--c:var(${ag.colorVar})">${botSVG(ag.roleType, 'working', ag.colorVar, 20, { noOrbit: true })}</span>`
          : '';
        return `<div class="${cls}" data-ag="${escHtml(ag.name)}" tabindex="0" role="button" aria-pressed="${isSel ? 'true' : 'false'}">
      <div class="lane-hd">
        ${botSVG(ag.roleType, ag.botState, ag.colorVar, 24, { noOrbit: true })}
        <div class="lane-hd-tx">
          <div class="lane-hd-nm">${escHtml(ag.label)}</div>
          <div class="lane-hd-sub">${escHtml(ag.modelShort)} · ${ag.tokPerSec}t/s</div>
        </div>
      </div>
      <div class="lane-trk">
        <div class="lane-bar" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;--c:var(${ag.colorVar})">
          <span>${ag.reqCount}R · ${fmtTok(ag.totalTokens)}</span><small>${fmtDur(ag.durationSec)}</small>
        </div>
        ${pilotHtml}
      </div>
    </div>`;
      }).join('');

      const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => (
        `<span>${f === 1 ? '0s' : fmtRelSec(-winSec * (1 - f))}</span>`
      )).join('');
      return `<div class="lanes-wrap">
    <div class="lanes-body">
      ${rowsHtml}
      <canvas class="lanes-cv" data-fsp-v="aglanes" tabindex="0" aria-label="${escHtml(t('c11.lanes.canvasAria'))}"></canvas>
    </div>
    <div class="lanes-axis"><div class="lanes-axis-l">${escHtml(t('c11.lanes.axisLabel'))}</div><div class="lanes-axis-r">${ticks}</div></div>
  </div>`;
    }

    function buildBoardHtml(ledger, tier) {
      const filterActive = hasAnyFilter();
      const coords = ledger.agents.filter((a) => a.isMain);
      const working = ledger.agents.filter((a) => !a.isMain && (a.botState === 'working' || a.botState === 'waiting' || a.botState === 'blocked'));
      const done = ledger.agents.filter((a) => !a.isMain && a.botState === 'done');

      const renderChip = (ag) => {
        const isSel = st.filter.agent === ag.name || (st.filter.agents && st.filter.agents.includes(ag.name));
        const isDim = filterActive && !isAgentActive(ag.name);
        const cls = ['b-chip', isDim ? 'dim' : ''].filter(Boolean).join(' ');
        return `<button type="button" class="${cls}" aria-pressed="${isSel ? 'true' : 'false'}" data-ag="${escHtml(ag.name)}">
      ${botSVG(ag.roleType, ag.botState, ag.colorVar, 24)}
      <div class="b-chip-tx">
        <div class="b-chip-nm">${escHtml(ag.label)}</div>
        <div class="b-chip-sub">${escHtml(ag.modelShort)} · ${fmtDur(ag.durationSec)} · ${ag.toolCalls}${escHtml(t('c11.toolUnit'))}</div>
      </div>
    </button>`;
      };

      const colHtml = (title, dotCol, list) => `<div class="b-col">
    <div class="b-col-hd"><span><i style="background:${dotCol}"></i>${escHtml(title)}</span><b>${list.length}</b></div>
    <div class="b-col-list">${list.length ? list.map(renderChip).join('') : `<div class="b-empty">${escHtml(t('c11.board.emptyCol'))}</div>`}</div>
  </div>`;

      const maxTok = Math.max(1, ...ledger.agents.map((a) => a.totalTokens));
      const maxSpd = Math.max(1, ...ledger.agents.map((a) => a.tokPerSec));
      const wingsHtml = ledger.agents.map((ag) => {
        const isSel = st.filter.agent === ag.name || (st.filter.agents && st.filter.agents.includes(ag.name));
        const isDim = filterActive && !isAgentActive(ag.name);
        const tokW = clamp((ag.totalTokens / maxTok) * 100, 6, 100).toFixed(1);
        const spdW = clamp((ag.tokPerSec / maxSpd) * 100, 8, 100).toFixed(1);
        const cls = ['bw-row', isSel ? 'sel' : '', isDim ? 'dim' : ''].filter(Boolean).join(' ');
        return `<div class="${cls}" data-ag="${escHtml(ag.name)}" tabindex="0" role="button" aria-pressed="${isSel ? 'true' : 'false'}">
      <div class="bw-top">
        <span class="bw-nm"><i style="--c:var(${ag.colorVar})"></i>${escHtml(ag.label)}</span>
        <span class="bw-val">${fmtTok(ag.totalTokens)}<small>· ${ag.tokPerSec} tok/s · ${ag.toolCalls} ${escHtml(t('c11.toolUnit'))}</small></span>
      </div>
      <div class="bw-bars">
        <div class="bw-trk tok" title="${escHtml(t('c11.board.tokTip'))}"><i style="width:${tokW}%;--c:var(${ag.colorVar})"></i></div>
        <div class="bw-trk spd" title="${escHtml(t('c11.board.spdTip'))}"><i style="width:${spdW}%;--c:var(${ag.colorVar})"></i></div>
      </div>
    </div>`;
      }).join('');

      const showWings = tier === 'FS' || tier === 'XL' || tier === 'M';
      return `<div class="board-wrap">
    <div class="board-cols">
      ${colHtml(t('c11.board.colMain'), 'var(--ag-main)', coords)}
      ${colHtml(t('c11.board.colWorking'), 'var(--live)', working)}
      ${colHtml(t('c11.board.colDone'), 'var(--ok)', done)}
    </div>
    ${showWings ? `<div class="board-wings">
      <div class="bw-hd"><b>${escHtml(t('c11.board.wingsTitle'))}</b><span>${escHtml(t('c11.board.wingsLegend'))}</span></div>
      <div class="bw-list">${wingsHtml}</div>
    </div>` : ''}
  </div>`;
    }

    function buildFilterChipHtml(ledger) {
      if (!hasAnyFilter()) return '';
      let label = '';
      let colorVar = '--ink';
      if (st.filter.agent && !st.filter.trange) {
        const ag = ledger.agents.find((a) => a.name === st.filter.agent);
        label = ag ? t('c11.filter.agentReqs', { label: ag.label, n: ag.reqCount }) : st.filter.agent;
        if (ag) colorVar = ag.colorVar;
      } else if (st.filter.trange) {
        const tStr = `${fmtRelSec(st.filter.trange[0])} ~ ${fmtRelSec(st.filter.trange[1])}`;
        if (st.filter.agent) {
          const ag = ledger.agents.find((a) => a.name === st.filter.agent);
          label = `${ag ? ag.label : st.filter.agent} · ${tStr}`;
          if (ag) colorVar = ag.colorVar;
        } else if (st.filter.agents && st.filter.agents.length) {
          label = t('c11.filter.agentsRange', { n: st.filter.agents.length, range: tStr });
        } else {
          label = tStr;
        }
      } else if (st.filter.agents && st.filter.agents.length) {
        label = t('c11.filter.agentsOnly', { n: st.filter.agents.length });
      }
      return `<button type="button" class="fchip" data-act="clear-filter" title="${escHtml(t('c11.act.clearFilterTip'))}" style="--c:var(${colorVar})"><i></i><span class="ftx">${escHtml(label)}</span><em aria-hidden="true">×</em></button>`;
    }

    function buildMetaHtml(ledger, tier) {
      const nAg = ledger.agents.length;
      const compact = tier === 'C';
      let subCostStr = '';
      if (ledger.subagentCount === 0) {
        subCostStr = compact ? '$0.00' : t('c11.meta.subZero');
      } else if (ledger.subagentPriced === 0 && ledger.subagentUnpriced > 0) {
        subCostStr = compact ? t('c11.meta.subUnpricedShort') : t('c11.meta.subUnpriced');
      } else if (ledger.subagentUnpriced > 0) {
        const cost = ledger.subagentCostUSD.toFixed(2);
        subCostStr = compact ? t('c11.meta.subMixedShort', { cost }) : t('c11.meta.subMixed', { cost });
      } else {
        const cost = ledger.subagentCostUSD.toFixed(2);
        subCostStr = compact ? t('c11.meta.subCostShort', { cost }) : t('c11.meta.subCost', { cost });
      }
      return `<b>${nAg}</b> ${escHtml(t('c11.agentUnit'))} <span class="mu">·</span> <span>${escHtml(subCostStr)}</span>`;
    }

    function buildTableHtml(ledger, tier, iw) {
      const isNarrow = iw < 470;
      const showShare = !isNarrow && iw >= 560;
      const showSpeed = !isNarrow && iw >= 840;
      const sparkW = isNarrow ? (tier === 'C' ? 42 : 50) : (iw >= 860 ? 58 : 44);
      const tblCls = isNarrow ? 'fsp-tbl fsp-ag-narrow' : 'fsp-tbl fsp-ag';

      let colgroup = '';
      let thead = '';
      if (isNarrow) {
        colgroup = `<colgroup><col><col style="width:48px"><col style="width:50px"><col style="width:52px"><col style="width:${sparkW + 16}px"></colgroup>`;
        thead = `<thead><tr><th class="l">${escHtml(t('c11.col.agent'))}</th><th class="l">${escHtml(t('c11.col.status'))}</th><th>${escHtml(t('c11.col.tok'))}</th><th>${escHtml(t('c11.col.cost'))}</th><th>${escHtml(t('c11.col.act'))}</th></tr></thead>`;
      } else if (showShare && showSpeed) {
        colgroup = `<colgroup><col><col style="width:52px"><col style="width:88px"><col style="width:36px"><col style="width:38px"><col style="width:54px"><col style="width:40px"><col style="width:58px"><col style="width:46px"><col style="width:50px"><col style="width:70px"><col style="width:${sparkW + 14}px"></colgroup>`;
        thead = `<thead><tr><th class="l">${escHtml(t('c11.col.agent'))}</th><th class="l">${escHtml(t('c11.col.status'))}</th><th class="l">${escHtml(t('c11.col.modelTier'))}</th><th>${escHtml(t('c11.col.req'))}</th><th>${escHtml(t('c11.col.tools'))}</th><th>${escHtml(t('c11.col.totalTok'))}</th><th>${escHtml(t('c11.col.hit'))}</th><th>${escHtml(t('c11.col.speed'))}</th><th>${escHtml(t('c11.col.dur'))}</th><th>${escHtml(t('c11.col.cost'))}</th><th>${escHtml(t('c11.col.share'))}</th><th>${escHtml(t('c11.col.act'))}</th></tr></thead>`;
      } else if (showShare) {
        colgroup = `<colgroup><col><col style="width:52px"><col style="width:74px"><col style="width:40px"><col style="width:54px"><col style="width:42px"><col style="width:48px"><col style="width:52px"><col style="width:52px"><col style="width:${sparkW + 16}px"></colgroup>`;
        thead = `<thead><tr><th class="l">${escHtml(t('c11.col.agent'))}</th><th class="l">${escHtml(t('c11.col.status'))}</th><th class="l">${escHtml(t('c11.col.model'))}</th><th>${escHtml(t('c11.col.req'))}</th><th>${escHtml(t('c11.col.totalTok'))}</th><th>${escHtml(t('c11.col.hit'))}</th><th>${escHtml(t('c11.col.dur'))}</th><th>${escHtml(t('c11.col.cost'))}</th><th>${escHtml(t('c11.col.share'))}</th><th>${escHtml(t('c11.col.act'))}</th></tr></thead>`;
      } else {
        colgroup = `<colgroup><col><col style="width:50px"><col style="width:76px"><col style="width:38px"><col style="width:52px"><col style="width:42px"><col style="width:46px"><col style="width:52px"><col style="width:${sparkW + 16}px"></colgroup>`;
        thead = `<thead><tr><th class="l">${escHtml(t('c11.col.agent'))}</th><th class="l">${escHtml(t('c11.col.status'))}</th><th class="l">${escHtml(t('c11.col.model'))}</th><th>${escHtml(t('c11.col.req'))}</th><th>${escHtml(t('c11.col.totalTok'))}</th><th>${escHtml(t('c11.col.hit'))}</th><th>${escHtml(t('c11.col.dur'))}</th><th>${escHtml(t('c11.col.cost'))}</th><th>${escHtml(t('c11.col.act'))}</th></tr></thead>`;
      }

      const filterActive = hasAnyFilter();
      const rows = ledger.agents.map((ag, idx) => {
        const active = isAgentActive(ag.name);
        const isSel = st.filter.agent === ag.name || (st.filter.agents && st.filter.agents.includes(ag.name));
        const trCls = [isSel ? 'sel' : '', filterActive && !active ? 'dim' : ''].filter(Boolean).join(' ');
        const stCls = ag.status === 'running' ? 'ru' : (ag.status === 'blocked' || ag.status === 'waiting' ? 'wa' : (ag.status === 'idle' ? 'id' : 'ok'));
        const stTxt = ag.status === 'running'
          ? t('c11.st.tbl.running')
          : (ag.status === 'waiting'
            ? t('c11.st.tbl.waiting')
            : (ag.status === 'blocked'
              ? t('c11.st.tbl.blocked')
              : (ag.status === 'idle' ? t('c11.st.tbl.idle') : t('c11.st.tbl.completed'))));
        const costTxt = fmtCost(ag.costUSD, ag.pricedCount, ag.reqCount, t);
        const costCls = ag.isUnpricedOnly ? 'c-unp' : (ag.reqCount === 0 ? 'c-mu' : 'c-num');
        const hitTxt = ag.cacheHitPct != null ? `${ag.cacheHitPct}%` : '—';
        const durTxt = ag.reqCount > 0 ? fmtDur(ag.durationSec) : '—';
        const tokTxt = ag.reqCount > 0 ? fmtTok(ag.totalTokens) : '—';
        const mainTag = ag.isMain ? `<span class="ag-main-tag">${escHtml(t('c11.mainTag'))}</span>` : '';
        const botMini = botSVG(ag.roleType, ag.botState, ag.colorVar, 18, { noOrbit: true, noBadge: true });
        const agCell = `<td class="l" title="${escHtml(t('c11.tbl.agTitle', { label: ag.label, role: ag.role, tools: ag.toolCalls }))}"><div class="ag-nm">${botMini}<span class="ag-tx">${escHtml(ag.label)}</span>${mainTag}</div></td>`;
        const stCell = `<td class="l"><span class="st-pill ${stCls}"><i></i>${escHtml(stTxt)}</span></td>`;
        const spCell = `<td class="sp-cell"><canvas class="fsp-ags" data-fsp-v="ag${idx}" data-ag-name="${escHtml(ag.name)}" width="${sparkW}" height="14" style="width:${sparkW}px;height:14px"></canvas></td>`;

        if (isNarrow) {
          return `<tr class="${trCls}" tabindex="0" role="button" aria-pressed="${isSel ? 'true' : 'false'}" data-fsp-f="agent:${escHtml(ag.name)}" data-ag="${escHtml(ag.name)}">${agCell}${stCell}<td>${tokTxt}</td><td class="${costCls}" data-col="cost">${escHtml(costTxt)}</td>${spCell}</tr>`;
        }
        const shareTitle = ag.shareBasis === 'token'
          ? t('c11.share.tokenTip', { pct: ag.shareRawPct })
          : t('c11.share.costTip', { pct: ag.shareRawPct });
        const sharePctHtml = iw >= 840 ? `<span class="sh-pct">${ag.shareRawPct}%</span>` : '';
        const shareCell = showShare
          ? `<td title="${escHtml(shareTitle)}"><div class="sh-wrap"><span class="sh-trk"><i style="width:${ag.sharePct.toFixed(1)}%;--c:var(${ag.colorVar})"></i></span>${sharePctHtml}</div></td>`
          : '';
        const spdCell = showSpeed ? `<td>${ag.tokPerSec}t/s</td>` : '';
        const toolCell = (showShare && showSpeed) ? `<td>${ag.toolCalls}</td>` : '';
        const tokTitle = t('c11.tbl.tokTitle', {
          inTok: fmtTok(ag.freshInputTokens),
          caTok: fmtTok(ag.cacheReadTokens),
          outTok: fmtTok(ag.outputTokens)
        });
        return `<tr class="${trCls}" tabindex="0" role="button" aria-pressed="${isSel ? 'true' : 'false'}" data-fsp-f="agent:${escHtml(ag.name)}" data-ag="${escHtml(ag.name)}">${agCell}${stCell}<td class="l" title="${escHtml(ag.model)}">${escHtml(ag.modelShort)}</td><td class="c-num">${ag.reqCount}</td>${toolCell}<td title="${escHtml(tokTitle)}">${tokTxt}</td><td>${hitTxt}</td>${spdCell}<td>${durTxt}</td><td class="${costCls}" data-col="cost">${escHtml(costTxt)}</td>${shareCell}${spCell}</tr>`;
      }).join('');

      return `<table class="${tblCls}" data-table-id="agent">${colgroup}${thead}<tbody>${rows}</tbody></table>`;
    }

    function buildVizZoneHtml() {
      const focusAg = getFocusAgent(st.ledger);
      if (st.viz === 'squad') {
        const showMulti = st.tier === 'FS' || st.tier === 'XL';
        const isMultiRow = st.ledger.agents.length > (st.iw >= 860 ? 5 : (st.iw >= 560 ? 3 : 2));
        const multiH = st.tier === 'FS' ? (isMultiRow ? 98 : 114) : 88;
        st.multiH = multiH - 1;
        const deckHtml = buildSquadDeckHtml(st.ledger, st.tier, st.iw);
        const multiHtml = showMulti
          ? `<div class="ag-multi-w" style="height:${multiH}px"><canvas data-fsp-v="agmulti" tabindex="0" aria-label="${escHtml(t('c11.multi.canvasAria'))}"></canvas><div class="lane-pager" hidden></div></div>`
          : '';
        return `<div class="viz-stage" data-viz-stage="squad">${deckHtml}${multiHtml}</div>`;
      }
      if (st.viz === 'topology') {
        return `<div class="viz-stage" data-viz-stage="topology">${buildTopologyHtml(st.ledger, st.tier, focusAg)}</div>`;
      }
      if (st.viz === 'lanes') {
        return `<div class="viz-stage" data-viz-stage="lanes">${buildLanesHtml(st.ledger, st.D)}</div>`;
      }
      return `<div class="viz-stage" data-viz-stage="board">${buildBoardHtml(st.ledger, st.tier)}</div>`;
    }

    function syncVizIndicator() {
      if (!st.cardEl) return;
      const seg = q('.viz-seg', st.cardEl);
      if (!seg) return;
      const ind = q('.viz-ind', seg);
      const act = q('button[aria-pressed="true"]', seg);
      if (!ind || !act) return;
      ind.style.width = `${act.offsetWidth}px`;
      ind.style.transform = `translate3d(${act.offsetLeft}px,0,0)`;
    }

    function alignScrollViewports() {
      if (!st.cardEl || st.tier === 'XS') return;
      const tblW = q('.ag-tbl-w', st.cardEl);
      if (!tblW) return;
      tblW.style.maxHeight = '';
      if (tblW.scrollHeight > tblW.clientHeight + 1) {
        const wr = tblW.getBoundingClientRect();
        const trs = qa('tbody tr', tblW);
        let lastFull = null;
        let hasClipped = false;
        for (let i = 0; i < trs.length; i++) {
          const r = trs[i].getBoundingClientRect();
          if (r.bottom <= wr.bottom + 0.5) {
            lastFull = r;
          } else if (r.top < wr.bottom - 0.5) {
            hasClipped = true;
            break;
          } else {
            break;
          }
        }
        if (hasClipped && lastFull) {
          const snapH = Math.ceil(lastFull.bottom - wr.top);
          if (snapH >= 36) tblW.style.maxHeight = `${snapH}px`;
        }
      }
    }

    function showLaneTip(ln, clientX, clientY) {
      if (!ln || !tipEl) return;
      const ag = ln.ag;
      const hitTxt = ag.cacheHitPct != null ? `${ag.cacheHitPct}%` : '—';
      const costTxt = fmtCost(ag.costUSD, ag.pricedCount, ag.reqCount, t);
      const stTxt = ag.status === 'running'
        ? t('c11.st.tip.running')
        : (ag.status === 'idle' ? t('c11.st.tip.idle') : t('c11.st.tip.completed'));
      const stCls = ag.status === 'running' ? 'ru' : (ag.isUnpricedOnly ? 'wa' : 'ok');

      tipEl.className = `fsp-pd-tip ${st.theme === 'light' ? 'th-light' : 'th-dark'} show`;
      tipEl.hidden = false;
      tipEl.setAttribute('aria-hidden', 'false');
      tipEl.innerHTML = `
    <div class="tp-h"><i style="--c:${ln.color}"></i><em>${escHtml(ag.label)}</em><span>${escHtml(ag.role)}</span></div>
    <div class="tp-m">${escHtml(ag.model)} · ${escHtml(t('c11.tip.recent', { req: ag.recentReq }))}</div>
    <div class="tp-v">${ag.reqCount} <small>${escHtml(t('c11.tip.reqsCost', { cost: costTxt }))}</small></div>
    <div class="tp-r"><span>${escHtml(t('c11.tip.status'))}</span><b class="${stCls}">${escHtml(stTxt)}</b></div>
    <div class="tp-r"><span>${escHtml(t('c11.tip.cacheHit'))}</span><b>${hitTxt}</b></div>
    <div class="tp-r"><span>${escHtml(t('c11.tip.durTok'))}</span><b>${fmtDur(ag.durationSec)} · ${fmtTok(ag.totalTokens)}</b></div>
    <div class="tp-d">${escHtml(ag.taskTitle)}</div>
  `;

      if (__AGFspPlaceFixedTip) {
        __AGFspPlaceFixedTip(tipEl, {
          mode: 'cursor',
          anchorEl: st.cardEl,
          clientX,
          clientY,
          gapX: 14,
          gapY: 12,
          pad: 8,
          fallbackW: 248,
          fallbackH: 156
        });
        return;
      }
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const tw = tipEl.offsetWidth || 248;
      const th = tipEl.offsetHeight || 156;
      const rawLx = clientX + 14 + tw > vw - 8 ? clientX - tw - 14 : clientX + 14;
      const rawLy = clientY + 12 + th > vh - 8 ? clientY - th - 12 : clientY + 12;
      const lx = clamp(rawLx, 8, Math.max(8, vw - tw - 8));
      const ly = clamp(rawLy, 8, Math.max(8, vh - th - 8));
      tipEl.style.transform = `translate3d(${Math.round(lx)}px,${Math.round(ly)}px,0)`;
    }

    function hideTip() {
      if (!tipEl) return;
      tipEl.classList.remove('show');
      tipEl.setAttribute('aria-hidden', 'true');
      tipEl.hidden = true;
    }

    function drawAllRowSparks() {
      if (!st.cardEl) return;
      const pal = readPalette(st.cardEl, st.theme, st.sharedCss);
      st.pal = pal;
      const dpr = Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const sparks = qa('canvas.fsp-ags', st.cardEl);
      sparks.forEach((cv) => {
        cv._brush = null;
        cv._hit = null;
        const agName = cv.getAttribute('data-ag-name');
        const ag = st.ledger.agents.find((a) => a.name === agName) || st.ledger.agents[0];
        let cssW, cssH;
        if (st.sharedCss && cv._fspCssW > 0 && cv._fspCssH > 0) {
          cssW = cv._fspCssW; cssH = cv._fspCssH;
        } else {
          cssW = parseFloat(cv.style.width) || (cv.getBoundingClientRect ? cv.getBoundingClientRect().width : 0) || 52;
          cssH = parseFloat(cv.style.height) || (cv.getBoundingClientRect ? cv.getBoundingClientRect().height : 0) || 14;
          cv._fspCssW = cssW; cv._fspCssH = cssH;
        }
        const bw = Math.max(1, Math.round(cssW * dpr));
        const bh = Math.max(1, Math.round(cssH * dpr));
        if (cv.width !== bw || cv.height !== bh) {
          cv.width = bw;
          cv.height = bh;
        }
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const wave = ag ? ag.wave : [];
        const maxV = Math.max(1, ...wave);
        const col = ag ? (pal.colors[ag.colorVar] || pal.t2) : pal.t3;
        const padX = 2;
        const padY = 2;
        const uw = Math.max(4, cssW - padX * 2);
        const uh = Math.max(4, cssH - padY * 2);
        const baseY = cssH - padY;

        ctx.strokeStyle = pal.line;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padX, baseY - 0.5);
        ctx.lineTo(cssW - padX, baseY - 0.5);
        ctx.stroke();

        if (!wave.length || !ag || ag.reqCount === 0) return;

        const pts = wave.map((v, i) => ({
          x: padX + (wave.length === 1 ? uw : (i / (wave.length - 1)) * uw),
          y: baseY - (v / maxV) * uh,
          v
        }));

        const grad = ctx.createLinearGradient(0, padY, 0, baseY);
        grad.addColorStop(0, hexAlpha(col, pal.isLight ? 0.28 : 0.34));
        grad.addColorStop(1, hexAlpha(col, 0.02));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, baseY);
        pts.forEach((p) => ctx.lineTo(p.x, p.y));
        ctx.lineTo(pts[pts.length - 1].x, baseY);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = col;
        ctx.lineWidth = 1.15;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();

        let lastIdx = pts.length - 1;
        while (lastIdx > 0 && pts[lastIdx].v === 0) lastIdx--;
        const ep = pts[lastIdx];
        ctx.fillStyle = ag.status === 'running' ? pal.live : col;
        ctx.beginPath();
        ctx.arc(ep.x, ep.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    function bindLanesBrush(cv) {
      if (!cv) return;
      const setupSize = () => {
        const r = cv.getBoundingClientRect();
        const dpr = Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
        const W = Math.max(120, Math.round(r.width));
        const H = Math.max(40, Math.round(r.height));
        if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
          cv.width = Math.round(W * dpr);
          cv.height = Math.round(H * dpr);
        }
        const hdEl = q('.lane-hd', st.cardEl);
        const x0 = hdEl ? Math.round(hdEl.getBoundingClientRect().width) : 188;
        cv._geo = { W, H, dpr, x0, pw: Math.max(40, W - x0), winSec: st.D.winSec };
      };
      setupSize();

      let drag = null;
      const drawBox = (box) => {
        setupSize();
        const g = cv._geo;
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        ctx.clearRect(0, 0, g.W, g.H);
        const p = readPalette(st.cardEl, st.theme, st.sharedCss);
        if (box && box.w >= 3 && box.h >= 3) {
          ctx.fillStyle = p.mqFill;
          ctx.strokeStyle = p.mqStroke;
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, 3);
          else ctx.rect(box.x, box.y, box.w, box.h);
          ctx.fill();
          ctx.stroke();
        } else if (st.filter.trange) {
          const tx0 = g.x0 + ((st.filter.trange[0] + g.winSec) / g.winSec) * g.pw;
          const tx1 = g.x0 + ((st.filter.trange[1] + g.winSec) / g.winSec) * g.pw;
          ctx.fillStyle = p.mqFill;
          ctx.strokeStyle = p.mqStroke;
          ctx.lineWidth = 1;
          ctx.beginPath();
          const rw = Math.max(4, Math.round(tx1 - tx0) - 1);
          if (ctx.roundRect) ctx.roundRect(Math.round(tx0) + 0.5, 1.5, rw, g.H - 3, 3);
          else ctx.rect(Math.round(tx0) + 0.5, 1.5, rw, g.H - 3);
          ctx.fill();
          ctx.stroke();
        }
      };
      st.drawLanesOverlay = () => drawBox(null);
      drawBox(null);

      cv.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        setupSize();
        const r = cv.getBoundingClientRect();
        const g = cv._geo;
        const lx = (e.clientX - r.left) * (g.W / Math.max(1, r.width));
        const ly = (e.clientY - r.top) * (g.H / Math.max(1, r.height));
        if (lx < g.x0) {
          const rows = qa('.lane-row', st.cardEl);
          for (let i = 0; i < rows.length; i++) {
            const rr = rows[i].getBoundingClientRect();
            if (e.clientY >= rr.top && e.clientY <= rr.bottom) {
              const nm = rows[i].getAttribute('data-ag');
              if (nm) toggleAgentFilter(nm);
              return;
            }
          }
          return;
        }
        e.preventDefault();
        try { cv.setPointerCapture(e.pointerId); } catch (_) {}
        drag = { id: e.pointerId, r, x0: lx, y0: ly, x1: lx, y1: ly, active: false };
      });

      const cancelDrag = (expectedPid) => {
        if (!drag) return;
        if (expectedPid != null && drag.id !== expectedPid) return;
        const pid = drag.id;
        drag = null;
        try { cv.releasePointerCapture(pid); } catch (_) {}
        drawBox(null);
      };
      st._cancelLanesDrag = () => cancelDrag(null);

      cv.addEventListener('pointermove', (e) => {
        if (!drag || drag.id !== e.pointerId) return;
        if (e.isTrusted !== false && e.pointerType === 'mouse' && e.buttons === 0) {
          cancelDrag(e.pointerId);
          return;
        }
        const g = cv._geo;
        const lx = clamp((e.clientX - drag.r.left) * (g.W / Math.max(1, drag.r.width)), g.x0, g.W);
        const ly = clamp((e.clientY - drag.r.top) * (g.H / Math.max(1, drag.r.height)), 0, g.H);
        if (!drag.active && Math.hypot(lx - drag.x0, ly - drag.y0) > 4) drag.active = true;
        if (drag.active) {
          drag.x1 = lx;
          drag.y1 = ly;
          drawBox({
            x: Math.min(drag.x0, drag.x1),
            y: Math.min(drag.y0, drag.y1),
            w: Math.abs(drag.x1 - drag.x0),
            h: Math.abs(drag.y1 - drag.y0)
          });
        }
      });

      const end = (e) => {
        if (!drag || drag.id !== e.pointerId) return;
        const d = drag;
        drag = null;
        try { cv.releasePointerCapture(e.pointerId); } catch (_) {}
        const g = cv._geo;
        if (!d.active) {
          const rows = qa('.lane-row', st.cardEl);
          for (let i = 0; i < rows.length; i++) {
            const rr = rows[i].getBoundingClientRect();
            if (e.clientY >= rr.top && e.clientY <= rr.bottom) {
              const nm = rows[i].getAttribute('data-ag');
              if (nm) toggleAgentFilter(nm);
              return;
            }
          }
          return;
        }
        const rx = Math.min(d.x0, d.x1);
        const rw = Math.abs(d.x1 - d.x0);
        const ry = Math.min(d.y0, d.y1);
        const rh = Math.abs(d.y1 - d.y0);
        const t0 = clamp(-g.winSec + ((rx - g.x0) / g.pw) * g.winSec, -g.winSec, 0);
        const t1 = clamp(-g.winSec + ((rx + rw - g.x0) / g.pw) * g.winSec, -g.winSec, 0);
        const hitNames = [];
        const baseTop = d.r.top;
        qa('.lane-row', st.cardEl).forEach((rowEl) => {
          const rr = rowEl.getBoundingClientRect();
          const yA = rr.top - baseTop;
          const yB = rr.bottom - baseTop;
          if (yB >= ry && yA <= ry + rh) {
            const nm = rowEl.getAttribute('data-ag');
            if (nm) hitNames.push(nm);
          }
        });
        if (t1 - t0 >= 2 && hitNames.length) applyBrushFilter(t0, t1, hitNames);
        else drawBox(null);
      };
      cv.addEventListener('pointerup', end);
      cv.addEventListener('pointercancel', (e) => cancelDrag(e.pointerId));
      cv.addEventListener('lostpointercapture', (e) => cancelDrag(e.pointerId));
    }

    function shiftLaneOffset(delta) {
      if (!st.agCanvas || !st.agCanvas._geo) return;
      const total = st.ledger.agents.length;
      const vis = st.agCanvas._geo.visCount || total;
      const maxOff = Math.max(0, total - vis);
      const next = clamp((st.laneOffset || 0) + delta, 0, maxOff);
      if (next === st.laneOffset) return;
      st.laneOffset = next;
      buildAgMulti(st.agCanvas);
      paintAgMulti(st.agCanvas);
    }

    function buildAgMulti(cv, buildOpts = {}) {
      if (!cv || !st.cardEl) return;
      const themeOnly = Boolean(buildOpts && buildOpts.themeOnly);
      const pal = readPalette(st.cardEl, st.theme, st.sharedCss);
      st.pal = pal;
      let W, H;
      if (themeOnly && cv._geo && cv._geo.W > 0 && cv._geo.H > 0) {
        W = cv._geo.W;
        H = cv._geo.H;
      } else {
        const rect = cv.getBoundingClientRect();
        const parentH = cv.parentElement ? cv.parentElement.clientHeight : 0;
        W = Math.max(200, Math.round(rect.width || st.iw));
        H = Math.max(56, Math.round(rect.height || parentH || st.multiH || 95));
      }
      const dpr = Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const bw = Math.round(W * dpr);
      const bh = Math.round(H * dpr);
      if (cv.width !== bw || cv.height !== bh) {
        cv.width = bw;
        cv.height = bh;
      }
      const mainCtx = cv.getContext('2d');

      const ags = st.ledger.agents;
      const topPad = 4;
      const botPad = 16;
      const plotH = Math.max(16, H - topPad - botPad);

      const minLaneH = 14;
      const maxCap = Math.max(1, Math.floor(plotH / minLaneH));
      const visCount = Math.min(ags.length, maxCap);
      const maxOff = Math.max(0, ags.length - visCount);
      st.laneOffset = clamp(st.laneOffset || 0, 0, maxOff);
      const visAgs = ags.slice(st.laneOffset, st.laneOffset + visCount);
      const overflowCount = ags.length - visCount;

      if (!themeOnly) {
        const pagerEl = q('.lane-pager', st.cardEl);
        if (pagerEl) {
          if (overflowCount > 0) {
            const from = st.laneOffset + 1;
            const to = st.laneOffset + visCount;
            pagerEl.hidden = false;
            pagerEl.innerHTML = `<span>${escHtml(t('c11.multi.pagerText', { from, to, total: ags.length, more: overflowCount }))}</span><button type="button" data-lane-dir="-1" aria-label="${escHtml(t('c11.multi.prevLanesAria'))}" ${st.laneOffset <= 0 ? 'disabled' : ''}>▲</button><button type="button" data-lane-dir="1" aria-label="${escHtml(t('c11.multi.nextLanesAria'))}" ${st.laneOffset >= maxOff ? 'disabled' : ''}>▼</button>`;
          } else {
            pagerEl.hidden = true;
            pagerEl.innerHTML = '';
          }
        }
      }

      if (!cv._bgCanvas) cv._bgCanvas = document.createElement('canvas');
      const bg = cv._bgCanvas;
      if (bg.width !== bw || bg.height !== bh) {
        bg.width = bw;
        bg.height = bh;
      }
      const bctx = bg.getContext('2d');
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.clearRect(0, 0, W, H);

      bctx.font = `400 10.5px ${pal.font}`;
      let maxLblW = 54;
      visAgs.forEach((ag) => {
        const tw = bctx.measureText(ag.label).width;
        if (tw > maxLblW) maxLblW = tw;
      });
      const x0 = Math.round(clamp(maxLblW + 46, 98, Math.min(168, W * 0.26)));
      const rightPad = 10;
      const pw = Math.max(60, W - x0 - rightPad);
      const plotBot = topPad + plotH;

      const rawLh = visCount === 1 ? Math.min(plotH, 76) : plotH / visCount;
      const startY = visCount === 1 ? topPad + Math.round((plotH - rawLh) / 2) : topPad;
      const winSec = st.D.winSec;
      const buckets = 32;
      const stepSec = winSec / buckets;

      const lanes = visAgs.map((ag, li) => {
        const y0 = Math.round(startY + li * rawLh);
        const nextY = li === visCount - 1
          ? Math.round(startY + visCount * rawLh)
          : Math.round(startY + (li + 1) * rawLh);
        const h = Math.max(minLaneH, nextY - y0);
        const botY = y0 + h;
        const wave = ag.wave;
        const maxVal = Math.max(1, ...wave);
        const innerTop = y0 + 2;
        const innerBot = botY - 2;
        const usableH = Math.max(6, innerBot - innerTop);
        const pts = wave.map((v, bi) => {
          const frac = buckets === 1 ? 1 : bi / (buckets - 1);
          const x = x0 + frac * pw;
          const y = innerBot - (v / maxVal) * (usableH * 0.86);
          const t0 = -winSec + bi * stepSec;
          const t1 = t0 + stepSec;
          return { x, y, v, t0, t1, bi };
        });
        const col = pal.colors[ag.colorVar] || pal.t2;
        let fillGrad = null;
        if (mainCtx) {
          fillGrad = mainCtx.createLinearGradient(0, innerTop, 0, innerBot);
          fillGrad.addColorStop(0, hexAlpha(col, pal.isLight ? 0.26 : 0.34));
          fillGrad.addColorStop(1, hexAlpha(col, 0.02));
        }
        return {
          li,
          ag,
          name: ag.name,
          label: ag.label,
          color: col,
          fillGrad,
          y0,
          h,
          topY: y0,
          botY,
          innerTop,
          innerBot,
          maxVal,
          pts
        };
      });

      lanes.forEach((ln, li) => {
        if (li % 2 === 1) {
          bctx.fillStyle = pal.isLight ? 'rgba(17,19,28,0.018)' : 'rgba(255,255,255,0.016)';
          bctx.fillRect(0, ln.y0, W, ln.h);
        }
        bctx.strokeStyle = pal.line;
        bctx.lineWidth = 1;
        bctx.beginPath();
        bctx.moveTo(0, ln.botY - 0.5);
        bctx.lineTo(W, ln.botY - 0.5);
        bctx.stroke();

        const cy = ln.y0 + ln.h / 2;
        bctx.fillStyle = ln.color;
        bctx.fillRect(10, Math.round(cy - 4.5), 2.5, 9);

        bctx.font = `${ln.ag.isMain ? 450 : 400} 10.5px ${pal.font}`;
        bctx.fillStyle = ln.ag.isMain ? pal.t1 : pal.t2;
        bctx.textBaseline = 'middle';
        bctx.textAlign = 'left';
        const maxTextW = x0 - 46;
        let dispName = ln.label;
        if (bctx.measureText(dispName).width > maxTextW) {
          while (dispName.length > 2 && bctx.measureText(dispName + '…').width > maxTextW) {
            dispName = dispName.slice(0, -1);
          }
          dispName += '…';
        }
        bctx.fillText(dispName, 17, cy + 0.5);

        bctx.font = `400 10px ${pal.font}`;
        bctx.fillStyle = pal.t3;
        bctx.textAlign = 'right';
        bctx.fillText(`${ln.ag.reqCount}R`, x0 - 8, cy + 0.5);
      });

      bctx.strokeStyle = pal.line;
      bctx.lineWidth = 1;
      bctx.beginPath();
      bctx.moveTo(x0 - 0.5, topPad);
      bctx.lineTo(x0 - 0.5, plotBot);
      bctx.stroke();

      const tickCount = 4;
      bctx.font = `400 9.5px ${pal.font}`;
      bctx.textBaseline = 'bottom';
      for (let i = 0; i <= tickCount; i++) {
        const frac = i / tickCount;
        const tx = Math.round(x0 + frac * pw);
        if (i > 0 && i < tickCount) {
          bctx.strokeStyle = pal.line;
          bctx.setLineDash([2, 3]);
          bctx.beginPath();
          bctx.moveTo(tx + 0.5, topPad);
          bctx.lineTo(tx + 0.5, plotBot);
          bctx.stroke();
          bctx.setLineDash([]);
        }
        const sec = -winSec * (1 - frac);
        const lbl = i === tickCount ? '0s' : fmtRelSec(sec);
        bctx.fillStyle = pal.t3;
        bctx.textAlign = i === 0 ? 'left' : (i === tickCount ? 'right' : 'center');
        if (overflowCount > 0 && i === tickCount) continue;
        bctx.fillText(lbl, tx, H - 2);
      }
      const hintMaxW = Math.max(0, x0 - 16);
      if (hintMaxW >= 36) {
        bctx.fillStyle = pal.t3;
        bctx.textAlign = 'left';
        let hintTxt = String(t('c11.multi.axisHint') || '');
        if (bctx.measureText(hintTxt).width > hintMaxW) {
          while (hintTxt.length > 2 && bctx.measureText(hintTxt + '…').width > hintMaxW) {
            hintTxt = hintTxt.slice(0, -1);
          }
          hintTxt += '…';
        }
        bctx.fillText(hintTxt, 10, H - 2);
      }

      cv._geo = {
        W,
        H,
        dpr,
        x0,
        pw,
        rightPad,
        topPad,
        plotBot,
        winSec,
        buckets,
        visCount,
        totalCount: ags.length,
        minLaneHActual: lanes.length ? Math.min(...lanes.map((l) => l.h)) : 0,
        lanes,
        range: st.agAnim.locked ? st.agAnim.locked.geoRange : null
      };
      cv._axisLeft = x0;
      cv._brush = { kind: 'time', x0, pw, t0: -winSec, t1: 0 };
      cv._hit = null;
    }

    function hitTest2DBox(geo, rx, ry, rw, rh) {
      const x1 = rx;
      const x2 = rx + rw;
      const y1 = ry;
      const y2 = ry + rh;

      const hitLanes = [];
      let minBucketX = Infinity;
      let maxBucketX = -Infinity;
      let tMin = Infinity;
      let tMax = -Infinity;

      geo.lanes.forEach((ln) => {
        if (ln.botY < y1 || ln.topY > y2) return;
        const hitPts = [];
        for (let i = 0; i < ln.pts.length; i++) {
          const p = ln.pts[i];
          if (p.x >= x1 - 2 && p.x <= x2 + 2) {
            if (p.v > 0 && ln.innerBot >= y1 && p.y <= y2) {
              hitPts.push(p);
            }
          }
        }
        if (hitPts.length > 0) {
          hitLanes.push({ ln, hitPts });
          hitPts.forEach((p) => {
            if (p.x < minBucketX) minBucketX = p.x;
            if (p.x > maxBucketX) maxBucketX = p.x;
            if (p.t0 < tMin) tMin = p.t0;
            if (p.t1 > tMax) tMax = p.t1;
          });
        }
      });

      if (!hitLanes.length) {
        return { hitLanes: [], count: 0, targetBox: null, t0: null, t1: null };
      }

      const firstLn = hitLanes[0].ln;
      const lastLn = hitLanes[hitLanes.length - 1].ln;
      const padX = 2.5;
      const bx1 = clamp(Math.round(minBucketX - padX) + 0.5, geo.x0 + 0.5, geo.x0 + geo.pw - 4);
      const bx2 = clamp(Math.round(maxBucketX + padX) - 0.5, bx1 + 4, geo.x0 + geo.pw - 0.5);
      const by1 = firstLn.y0 + 0.5;
      const by2 = lastLn.botY - 0.5;
      const targetBox = { x: bx1, y: by1, w: Math.max(4, bx2 - bx1), h: Math.max(12, by2 - by1) };

      const hitSet = new Set(hitLanes.map((h) => h.ln.name));
      const overlapOutside = geo.lanes.filter((l) => {
        if (hitSet.has(l.name)) return false;
        return !(l.botY <= by1 || l.y0 >= by2);
      }).length;

      return {
        hitLanes,
        count: hitLanes.length,
        agentNames: hitLanes.map((h) => h.ln.name),
        t0: clamp(tMin, -geo.winSec, 0),
        t1: clamp(tMax, -geo.winSec, 0),
        targetBox,
        overlapOutside
      };
    }

    function paintAgMulti(cv) {
      if (!cv || !cv._geo || !cv._bgCanvas || st.destroyed) return;
      const tStart = performance.now();
      const geo = cv._geo;
      const pal = st.pal;
      const anim = st.agAnim;
      const ctx = cv.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(geo.dpr, 0, 0, geo.dpr, 0, 0);
      ctx.clearRect(0, 0, geo.W, geo.H);
      ctx.drawImage(cv._bgCanvas, 0, 0, geo.W, geo.H);

      const now = performance.now();
      let needNextFrame = false;
      let box = null;
      let boxAlpha = 1;
      let activeDragHit = null;

      if (anim.drag && anim.drag.active) {
        const d = anim.drag;
        const rx = Math.min(d.x0, d.x1);
        const ry = Math.min(d.y0, d.y1);
        const rw = Math.abs(d.x1 - d.x0);
        const rh = Math.abs(d.y1 - d.y0);
        box = { x: rx, y: ry, w: rw, h: rh };
        activeDragHit = hitTest2DBox(geo, rx, ry, rw, rh);
      } else if (anim.snap) {
        const sn = anim.snap;
        const dur = st.freeze ? 1 : 150;
        const p = clamp((now - sn.startMs) / dur, 0, 1);
        const e = easeOutQuintic(p);
        box = {
          x: sn.from.x + (sn.to.x - sn.from.x) * e,
          y: sn.from.y + (sn.to.y - sn.from.y) * e,
          w: sn.from.w + (sn.to.w - sn.from.w) * e,
          h: sn.from.h + (sn.to.h - sn.from.h) * e
        };
        if (p < 1) {
          needNextFrame = true;
        } else {
          anim.locked = { box: sn.to, geoRange: sn.geoRange };
          geo.range = sn.geoRange;
          anim.snap = null;
          box = anim.locked.box;
        }
      } else if (anim.fade) {
        const fd = anim.fade;
        const dur = st.freeze ? 1 : 140;
        const p = clamp((now - fd.startMs) / dur, 0, 1);
        boxAlpha = 1 - easeOutQuintic(p);
        box = fd.box;
        if (p < 1) {
          needNextFrame = true;
        } else {
          anim.fade = null;
          box = null;
        }
      } else if (anim.locked) {
        box = anim.locked.box;
      }

      const trX = st.filter.trange
        ? [
          geo.x0 + ((st.filter.trange[0] + geo.winSec) / geo.winSec) * geo.pw,
          geo.x0 + ((st.filter.trange[1] + geo.winSec) / geo.winSec) * geo.pw
        ]
        : null;

      const hasFilter = hasAnyFilter();
      const dragHitNames = activeDragHit ? new Set(activeDragHit.agentNames) : null;

      geo.lanes.forEach((ln, li) => {
        const isHitByDrag = dragHitNames ? dragHitNames.has(ln.name) : true;
        const isHitByFilter = hasFilter ? isAgentActive(ln.name) : true;
        const laneDim = (dragHitNames && dragHitNames.size > 0 && !isHitByDrag) || (!dragHitNames && hasFilter && !isHitByFilter);
        const alphaScale = laneDim ? 0.24 : 1;

        const pts = ln.pts;
        if (!pts.length) return;

        ctx.save();
        ctx.globalAlpha = alphaScale;

        ctx.fillStyle = ln.fillGrad || hexAlpha(ln.color, 0.16);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, ln.innerBot);
        for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.lineTo(pts[pts.length - 1].x, ln.innerBot);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = ln.color;
        ctx.lineWidth = laneDim ? 1 : 1.3;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
          else ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();

        if (activeDragHit && isHitByDrag) {
          const hitItem = activeDragHit.hitLanes.find((h) => h.ln.name === ln.name);
          if (hitItem && hitItem.hitPts.length) {
            ctx.fillStyle = ln.color;
            hitItem.hitPts.forEach((hp) => {
              ctx.beginPath();
              ctx.arc(hp.x, hp.y, 2, 0, Math.PI * 2);
              ctx.fill();
            });
          }
        }

        let epIdx = pts.length - 1;
        while (epIdx > 0 && pts[epIdx].v === 0) epIdx--;
        const ep = pts[epIdx];
        const epCol = ln.ag.status === 'running' ? pal.live : ln.color;
        const baseR = ln.h >= 20 ? 2.4 : 2.0;
        if (st.animOn && !st.freeze && (ln.ag.status === 'running' || li === 0)) {
          const pulseVal = clamp(Number(st.livePulse || 0), 0, 1);
          ctx.save();
          ctx.globalAlpha = alphaScale * (0.10 + pulseVal * 0.26);
          ctx.fillStyle = epCol;
          ctx.beginPath();
          ctx.arc(ep.x, ep.y, baseR + 1.1 + pulseVal * 2.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = epCol;
        ctx.beginPath();
        ctx.arc(ep.x, ep.y, baseR, 0, Math.PI * 2);
        ctx.fill();

        if (st.filter.agent === ln.name || (st.filter.agents && st.filter.agents.includes(ln.name))) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = pal.ink;
          ctx.fillRect(0, ln.y0 + 1, 2, ln.h - 2);
        }
        ctx.restore();

        if (!anim.drag && anim.hoverLane === li) {
          ctx.save();
          ctx.fillStyle = pal.isLight ? 'rgba(28,29,34,0.032)' : 'rgba(236,236,239,0.036)';
          ctx.fillRect(0, ln.y0, geo.W, ln.h);
          ctx.fillStyle = pal.ink;
          ctx.fillRect(0, ln.y0 + 1, 2, ln.h - 2);
          ctx.strokeStyle = pal.mqStroke;
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(0.5, ln.y0 + 0.5, geo.W - 1, ln.h - 1, 3);
          else ctx.rect(0.5, ln.y0 + 0.5, geo.W - 1, ln.h - 1);
          ctx.stroke();
          ctx.restore();
        }
      });

      if (trX && !box) {
        ctx.save();
        ctx.fillStyle = pal.mqFill;
        ctx.fillRect(trX[0], geo.topPad, Math.max(2, trX[1] - trX[0]), geo.plotBot - geo.topPad);
        ctx.strokeStyle = pal.mqStroke;
        ctx.lineWidth = 1;
        ctx.strokeRect(
          Math.round(trX[0]) + 0.5,
          geo.topPad + 0.5,
          Math.max(2, Math.round(trX[1] - trX[0]) - 1),
          geo.plotBot - geo.topPad - 1
        );
        ctx.restore();
      }

      if (box && box.w >= 2 && box.h >= 2 && boxAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = boxAlpha;
        ctx.fillStyle = pal.mqFill;
        ctx.strokeStyle = pal.mqStroke;
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, 3);
        else ctx.rect(box.x, box.y, box.w, box.h);
        ctx.fill();
        ctx.stroke();

        if (anim.drag && anim.drag.active && box.w >= 14) {
          const tA = -geo.winSec + ((box.x - geo.x0) / geo.pw) * geo.winSec;
          const tB = -geo.winSec + ((box.x + box.w - geo.x0) / geo.pw) * geo.winSec;
          const hitCnt = activeDragHit ? activeDragHit.count : 0;
          const rd = t('c11.multi.dragReadout', { n: hitCnt, tA: fmtRelSec(tA), tB: fmtRelSec(tB) });
          ctx.font = `450 9.5px ${pal.font}`;
          if (st._rdText !== rd) {
            st._rdText = rd;
            st._rdW = ctx.measureText(rd).width;
          }
          const tw = st._rdW;
          const pillW = tw + 10;
          const pillH = 15;
          const px = clamp(box.x + (box.w - pillW) / 2, geo.x0 + 2, geo.W - pillW - 4);
          const py = box.y >= pillH + 4 ? box.y - pillH - 2 : box.y + 3;
          ctx.fillStyle = pal.card;
          ctx.strokeStyle = pal.line2;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(px, py, pillW, pillH, 4);
          else ctx.rect(px, py, pillW, pillH);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = pal.t1;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(rd, px + 5, py + pillH / 2 + 0.5);
        }
        ctx.restore();
      }

      anim.lastPaintMs = performance.now() - tStart;
      if (needNextFrame && typeof requestAnimationFrame === 'function') {
        cancelAnimationFrame(anim.rafId);
        anim.rafId = requestAnimationFrame(() => paintAgMulti(cv));
      }
    }

    function bindAgMultiEvents(cv) {
      const anim = st.agAnim;

      const getLocal = (e, cachedRect) => {
        const r = cachedRect || cv.getBoundingClientRect();
        const geo = cv._geo;
        return {
          x: (e.clientX - r.left) * (geo.W / Math.max(1, r.width)),
          y: (e.clientY - r.top) * (geo.H / Math.max(1, r.height))
        };
      };

      const laneAtY = (y) => {
        const geo = cv._geo;
        if (!geo) return -1;
        for (let i = 0; i < geo.lanes.length; i++) {
          const ln = geo.lanes[i];
          if (y >= ln.y0 && y < ln.botY) return i;
        }
        return -1;
      };

      cv.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const geo = cv._geo;
        if (!geo) return;
        e.preventDefault();
        const rect = cv.getBoundingClientRect();
        const p = getLocal(e, rect);
        const inPlot = p.x >= geo.x0 && p.x <= geo.x0 + geo.pw && p.y >= geo.topPad && p.y <= geo.plotBot;

        try { cv.setPointerCapture(e.pointerId); } catch (_) {}
        hideTip();

        anim.drag = {
          pointerId: e.pointerId,
          rect,
          rawX0: p.x,
          rawY0: p.y,
          x0: clamp(p.x, geo.x0, geo.x0 + geo.pw),
          y0: clamp(p.y, geo.topPad, geo.plotBot),
          x1: clamp(p.x, geo.x0, geo.x0 + geo.pw),
          y1: clamp(p.y, geo.topPad, geo.plotBot),
          inPlot,
          active: false,
          frameTimes: []
        };
        anim.snap = null;
        anim.fade = null;
      });

      cv.addEventListener('pointermove', (e) => {
        const geo = cv._geo;
        if (!geo) return;

        if (anim.drag && anim.drag.pointerId === e.pointerId) {
          if (e.isTrusted !== false && e.pointerType === 'mouse' && e.buttons === 0) {
            finishDrag(e, true);
            return;
          }
          const d = anim.drag;
          const p = getLocal(e, d.rect);
          const dist = Math.hypot(p.x - d.rawX0, p.y - d.rawY0);
          if (!d.active && d.inPlot && dist > 3) {
            d.active = true;
            cv.style.cursor = 'grabbing';
          }
          if (d.active) {
            d.x1 = clamp(p.x, geo.x0, geo.x0 + geo.pw);
            d.y1 = clamp(p.y, geo.topPad, geo.plotBot);
            paintAgMulti(cv);
            if (d.frameTimes.length < 240) d.frameTimes.push(anim.lastPaintMs);
          }
          return;
        }

        const p = getLocal(e);
        const li = laneAtY(p.y);
        const inPlot = p.x >= geo.x0 && p.x <= geo.x0 + geo.pw && p.y >= geo.topPad && p.y <= geo.plotBot;
        if (li >= 0) {
          cv.style.cursor = 'pointer';
          cv._hit = 'agent:' + geo.lanes[li].name;
          if (anim.hoverLane !== li) {
            anim.hoverLane = li;
            paintAgMulti(cv);
          }
          showLaneTip(geo.lanes[li], e.clientX, e.clientY);
        } else {
          cv.style.cursor = inPlot ? 'grab' : 'default';
          cv._hit = null;
          if (anim.hoverLane !== -1) {
            anim.hoverLane = -1;
            paintAgMulti(cv);
          }
          hideTip();
        }
      });

      const finishDrag = (e, cancelled) => {
        if (!anim.drag || anim.drag.pointerId !== e.pointerId) return;
        const d = anim.drag;
        anim.drag = null;
        cv.style.cursor = 'grab';
        try { cv.releasePointerCapture(e.pointerId); } catch (_) {}

        const geo = cv._geo;
        if (!geo || cancelled) {
          paintAgMulti(cv);
          return;
        }

        if (!d.active) {
          const li = laneAtY(d.rawY0);
          if (li >= 0) {
            anim.locked = null;
            geo.range = null;
            toggleAgentFilter(geo.lanes[li].name);
          } else if (hasAnyFilter() || anim.locked) {
            if (anim.locked) {
              anim.fade = { box: anim.locked.box, startMs: performance.now() };
              anim.locked = null;
              geo.range = null;
            }
            clearFilter();
          }
          return;
        }

        const rx = Math.min(d.x0, d.x1);
        const ry = Math.min(d.y0, d.y1);
        const rw = Math.abs(d.x1 - d.x0);
        const rh = Math.abs(d.y1 - d.y0);
        const fromBox = { x: rx, y: ry, w: rw, h: rh };
        const hit = hitTest2DBox(geo, rx, ry, rw, rh);

        st.lastDragPerf = {
          samples: d.frameTimes.length,
          avgMs: d.frameTimes.length ? +(sum(d.frameTimes) / d.frameTimes.length).toFixed(4) : 0,
          maxMs: d.frameTimes.length ? +Math.max(...d.frameTimes).toFixed(4) : 0
        };

        if (hit.count >= 1 && hit.targetBox && (hit.t1 - hit.t0) >= 0.5) {
          const geoRange = {
            n: hit.count,
            agentNames: hit.agentNames,
            t0: +hit.t0.toFixed(1),
            t1: +hit.t1.toFixed(1),
            box: hit.targetBox,
            overlapOutside: hit.overlapOutside
          };
          anim.snap = {
            from: fromBox,
            to: hit.targetBox,
            startMs: performance.now(),
            geoRange
          };
          anim.locked = null;
          geo.range = geoRange;
          applyBrushFilter(hit.t0, hit.t1, hit.agentNames);
          paintAgMulti(cv);
        } else {
          anim.fade = { box: fromBox, startMs: performance.now() };
          anim.locked = null;
          geo.range = null;
          paintAgMulti(cv);
        }
      };

      cv.addEventListener('pointerup', (e) => finishDrag(e, false));
      cv.addEventListener('pointercancel', (e) => finishDrag(e, true));
      cv.addEventListener('lostpointercapture', (e) => finishDrag(e, true));

      cv.addEventListener('pointerleave', () => {
        if (anim.drag && anim.drag.active) return;
        if (anim.hoverLane !== -1) {
          anim.hoverLane = -1;
          paintAgMulti(cv);
        }
        hideTip();
      });

      cv.addEventListener('wheel', (e) => {
        const geo = cv._geo;
        if (!geo || geo.totalCount <= geo.visCount) return;
        e.preventDefault();
        shiftLaneOffset(e.deltaY > 0 ? 1 : -1);
      }, { passive: false });

      cv.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (anim.drag && anim.drag.active) {
            anim.drag = null;
            paintAgMulti(cv);
          } else if (hasAnyFilter() || anim.locked) {
            if (anim.locked) {
              anim.fade = { box: anim.locked.box, startMs: performance.now() };
              anim.locked = null;
              if (cv._geo) cv._geo.range = null;
            }
            clearFilter();
          }
        }
      });
    }

    const onWinBlur11 = () => {
      if (st.agAnim.drag) {
        const pid = st.agAnim.drag.pointerId;
        st.agAnim.drag = null;
        if (st.agCanvas) {
          st.agCanvas.style.cursor = 'grab';
          if (pid != null) { try { st.agCanvas.releasePointerCapture(pid); } catch (_) {} }
          paintAgMulti(st.agCanvas);
        }
      }
      if (typeof st._cancelLanesDrag === 'function') st._cancelLanesDrag();
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('blur', onWinBlur11);
    }

    function clearFilter() {
      st.filter.agent = null;
      st.filter.agents = null;
      st.filter.trange = null;
      st.agAnim.locked = null;
      st.agAnim.snap = null;
      st.agAnim.fade = null;
      syncCard(false);
      notifyFilterChange();
    }

    function toggleAgentFilter(name) {
      if (st.filter.agent === name) {
        st.filter.agent = null;
        st.filter.agents = null;
      } else {
        st.filter.agent = name;
        st.filter.agents = null;
      }
      syncCard(false);
      notifyFilterChange();
    }

    function applyBrushFilter(t0, t1, hitAgentNames) {
      st.filter.trange = [t0, t1];
      if (hitAgentNames && hitAgentNames.length === 1) {
        st.filter.agent = hitAgentNames[0];
        st.filter.agents = [...hitAgentNames];
      } else if (hitAgentNames && hitAgentNames.length > 1) {
        st.filter.agent = null;
        st.filter.agents = [...hitAgentNames];
      } else {
        st.filter.agent = null;
        st.filter.agents = null;
      }
      syncCard(false);
      notifyFilterChange();
    }

    function wireInteractiveParts() {
      const cv = q('canvas[data-fsp-v="agmulti"]', st.cardEl);
      if (cv) {
        st.agCanvas = cv;
        bindAgMultiEvents(cv);
        buildAgMulti(cv);
        paintAgMulti(cv);
      } else {
        st.agCanvas = null;
      }
      const lcv = q('canvas[data-fsp-v="aglanes"]', st.cardEl);
      if (lcv) bindLanesBrush(lcv);
      else st.drawLanesOverlay = null;
    }

    function syncCard(rebuildCanvasBg) {
      if (!st.cardEl || st.destroyed) return;
      st.ledger = computeAgentLedger(st.D, st.filter);
      if (st.tier === 'XS') {
        const m = q('.xs-m', st.cardEl);
        if (m) {
          const subTxt = st.ledger.subagentCount === 0
            ? t('c11.meta.subZero')
            : (st.ledger.subagentPriced > 0
              ? t('c11.meta.subCost', { cost: st.ledger.subagentCostUSD.toFixed(2) })
              : t('c11.meta.subHasUnpriced'));
          m.innerHTML = `<b>${st.ledger.agents.length} ${escHtml(t('c11.agentUnit'))}</b><span>·</span><b>${st.ledger.matchedReqCount} ${escHtml(t('c11.reqUnit'))}</b><span>·</span><span class="xs-sub">${escHtml(subTxt)}</span>`;
        }
        drawAllRowSparks();
        return;
      }

      const sc11Sync = __AGFspScrollGuard.capture(st.cardEl, { includeRoot: false });
      const chipSlot = q('.fchip-slot', st.cardEl);
      if (chipSlot) {
        const nextChipHtml = buildFilterChipHtml(st.ledger);
        if (chipSlot.innerHTML !== nextChipHtml) chipSlot.innerHTML = nextChipHtml;
      }
      const metaEl = q('.meta', st.cardEl);
      if (metaEl) {
        const nextMetaHtml = buildMetaHtml(st.ledger, st.tier);
        if (metaEl.innerHTML !== nextMetaHtml) metaEl.innerHTML = nextMetaHtml;
      }
      const tblW = q('.ag-tbl-w', st.cardEl);
      if (tblW) {
        const nextTblHtml = buildTableHtml(st.ledger, st.tier, st.iw);
        if (tblW._fspLastHtml !== nextTblHtml) {
          tblW._fspLastHtml = nextTblHtml;
          tblW.innerHTML = nextTblHtml;
        }
      }

      const focusAg = getFocusAgent(st.ledger);
      const oldDock = q('.detail-dock', st.cardEl);
      if (oldDock) {
        const nextDockHtml = buildDetailDockHtml(focusAg);
        if (st._lastDockHtml !== nextDockHtml) {
          st._lastDockHtml = nextDockHtml;
          oldDock.outerHTML = nextDockHtml;
        }
      }

      if (st.viz === 'squad') {
        const oldDeck = q('.sq-deck', st.cardEl);
        if (oldDeck) {
          const nextDeckHtml = buildSquadDeckHtml(st.ledger, st.tier, st.iw);
          if (st._lastDeckHtml !== nextDeckHtml) {
            st._lastDeckHtml = nextDeckHtml;
            oldDeck.outerHTML = nextDeckHtml;
          }
        }
        if (st.agCanvas) {
          if (rebuildCanvasBg) buildAgMulti(st.agCanvas);
          paintAgMulti(st.agCanvas);
        }
      } else {
        const oldStage = q('.viz-stage', st.cardEl);
        if (oldStage) {
          const nextStageHtml = buildVizZoneHtml();
          if (st._lastStageHtml !== nextStageHtml) {
            st._lastStageHtml = nextStageHtml;
            oldStage.outerHTML = nextStageHtml;
            wireInteractiveParts();
          }
        }
      }

      drawAllRowSparks();
      alignScrollViewports();
      __AGFspScrollGuard.restore(st.cardEl, sc11Sync);
    }

    function render() {
      if (st.destroyed) return;
      hideTip();
      measureHost();
      st.theme = detectTheme(cardEl, st.opts.theme);
      cardEl.classList.toggle('th-light', st.theme === 'light');
      cardEl.classList.toggle('th-dark', st.theme !== 'light');
      st.ledger = computeAgentLedger(st.D, st.filter);

      const frozenCls = st.freeze ? ' frozen' : '';
      const pausedCls = st.animOn ? '' : ' paused';
      const savedRz = Array.from(cardEl.querySelectorAll(':scope > .fsp-rz'));
      const sc11Render = __AGFspScrollGuard.capture(cardEl, { includeRoot: false });

      if (st.tier === 'XS') {
        const dotCls = st.ledger.hasRunning ? 'live' : (st.ledger.subagentUnpriced > 0 ? 'warn' : '');
        const mainAg = st.ledger.agents[0];
        const subTxt = st.ledger.subagentCount === 0
          ? t('c11.meta.subZero')
          : (st.ledger.subagentPriced > 0
            ? t('c11.meta.subCost', { cost: st.ledger.subagentCostUSD.toFixed(2) })
            : t('c11.meta.subHasUnpriced'));
        cardEl.innerHTML = `<section class="card t-XS${pausedCls}${frozenCls}" data-tier="XS" data-viz="${st.viz}">
      <div class="st"><i class="dot ${dotCls}"></i>${botSVG('coordinator', (mainAg && mainAg.botState) || 'working', '--ag-main', 18, { noOrbit: true, noBadge: true })}<span>${escHtml(t('c11.title'))}</span></div>
      <span class="xs-mini-w"><canvas class="fsp-ags fsp-mini" data-fsp-v="ag0" data-ag-name="${escHtml((mainAg && mainAg.name) || 'main')}" width="54" height="16" style="width:54px;height:16px"></canvas></span>
      <div class="xs-m"><b>${st.ledger.agents.length} ${escHtml(t('c11.agentUnit'))}</b><span>·</span><b>${st.ledger.matchedReqCount} ${escHtml(t('c11.reqUnit'))}</b><span>·</span><span class="xs-sub">${escHtml(subTxt)}</span></div>
      <button type="button" class="ib" data-act="toggle-fs" aria-label="${escHtml(t('c11.act.xsExpandAria'))}" title="${escHtml(t('c11.act.xsExpandTip'))}">${SVG_EXPAND}</button>
    </section>`;
        st.cardEl = cardEl.firstElementChild;
        savedRz.forEach((r) => cardEl.appendChild(r));
        drawAllRowSparks();
        return;
      }

      const dotCls = st.ledger.hasRunning ? 'live' : (st.ledger.subagentUnpriced > 0 ? 'warn' : '');
      const hdHasSwitcher = st.iw >= 580;
      const showSubbar = !hdHasSwitcher;
      const showDetailDock = st.tier === 'FS' || st.tier === 'XL';
      const focusAg = getFocusAgent(st.ledger);

      cardEl.innerHTML = `<section class="card t-${st.tier}${pausedCls}${frozenCls}" data-tier="${st.tier}" data-viz="${st.viz}">
    <div class="hd fsp-h">
      <div class="st"><i class="dot ${dotCls}"></i><span class="fsp-t">${escHtml(t('c11.title'))}</span></div>
      <div class="fchip-slot">${buildFilterChipHtml(st.ledger)}</div>
      <div class="sp-f"></div>
      ${hdHasSwitcher ? buildVizSwitcherHtml(st.viz, st.animOn, st.iw < 760) : ''}
      ${st.iw >= 780 || !hdHasSwitcher ? `<div class="meta">${buildMetaHtml(st.ledger, st.tier)}</div>` : ''}
      <button type="button" class="ib" data-act="refresh" data-a="rf" data-fsp-rf="agent-collab" aria-label="${escHtml(t('c11.act.refreshAria'))}" title="${escHtml(t('c11.act.refreshTip'))}">${SVG_REFRESH}</button>
      <button type="button" class="ib" data-act="toggle-fs" aria-label="${escHtml(st.isFullscreen ? t('c11.act.fsExitAria') : t('c11.act.fsEnterAria'))}" title="${escHtml(st.isFullscreen ? t('c11.act.fsExitTip') : t('c11.act.fsEnterTip'))}">${st.isFullscreen ? SVG_SHRINK : SVG_EXPAND}</button>
    </div>
    ${showSubbar ? `<div class="viz-subbar">${buildVizSwitcherHtml(st.viz, st.animOn, st.iw < 380)}</div>` : ''}
    ${buildVizZoneHtml()}
    <div class="ag-body">
      <div class="ag-tbl-w">${buildTableHtml(st.ledger, st.tier, st.iw)}</div>
      ${showDetailDock ? buildDetailDockHtml(focusAg) : ''}
    </div>
  </section>`;

      st.cardEl = cardEl.firstElementChild;
      savedRz.forEach((r) => cardEl.appendChild(r));
      st._lastDockHtml = '';
      st._lastDeckHtml = '';
      st._lastStageHtml = '';
      wireInteractiveParts();
      syncVizIndicator();
      drawAllRowSparks();
      alignScrollViewports();
      __AGFspScrollGuard.restore(cardEl, sc11Render);
    }

    const onCardClick = (e) => {
      const vizBtn = e.target.closest('button[data-card-viz]');
      if (vizBtn) {
        const nextViz = vizBtn.getAttribute('data-card-viz');
        if (nextViz && VALID_VIZ.includes(nextViz) && nextViz !== st.viz) {
          st.viz = nextViz;
          render();
          if (typeof st.opts.onVizChange === 'function') st.opts.onVizChange(nextViz);
        }
        return;
      }
      const animBtn = e.target.closest('[data-act="toggle-anim"]');
      if (animBtn) {
        st.animOn = !st.animOn;
        if (st.cardEl) st.cardEl.classList.toggle('paused', !st.animOn);
        animBtn.setAttribute('aria-pressed', st.animOn ? 'true' : 'false');
        const sp = animBtn.querySelector('span');
        if (sp) sp.textContent = st.animOn ? t('c11.anim.on') : t('c11.anim.off');
        return;
      }
      const clearBtn = e.target.closest('[data-act="clear-filter"]');
      if (clearBtn) {
        clearFilter();
        return;
      }
      const refBtn = e.target.closest('[data-act="refresh"]');
      if (refBtn) {
        refBtn.classList.remove('spin');
        void refBtn.offsetWidth;
        refBtn.classList.add('spin');
        setTimeout(() => refBtn.classList.remove('spin'), 560);
        syncCard(true);
        if (typeof st.opts.onRefresh === 'function') st.opts.onRefresh();
        return;
      }
      const fsBtn = e.target.closest('[data-act="toggle-fs"]');
      if (fsBtn) {
        if (st.tier === 'XS' && typeof st.opts.onFold === 'function') {
          st.opts.onFold(false);
          return;
        }
        const nextFs = !st.isFullscreen;
        st.isFullscreen = nextFs;
        if (typeof st.opts.onFullscreen === 'function') st.opts.onFullscreen(nextFs);
        else if (typeof st.opts.onToggleFullscreen === 'function') st.opts.onToggleFullscreen(nextFs);
        else if (typeof st.opts.onMaximize === 'function') st.opts.onMaximize(nextFs);
        else render();
        return;
      }
      const pagerBtn = e.target.closest('[data-lane-dir]');
      if (pagerBtn) {
        const dir = Number(pagerBtn.getAttribute('data-lane-dir')) || 0;
        shiftLaneOffset(dir);
        return;
      }
      const agEl = e.target.closest('[data-ag]');
      if (agEl) {
        const nm = agEl.getAttribute('data-ag');
        if (nm) toggleAgentFilter(nm);
      }
    };

    const onCardKeyDown = (e) => {
      if (e.key === 'Escape' && hasAnyFilter()) {
        e.preventDefault();
        e.stopPropagation();
        clearFilter();
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tag = String(e.target && e.target.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
      const el = e.target.closest('[data-ag]');
      if (el && String(el.tagName || '').toUpperCase() !== 'BUTTON') {
        e.preventDefault();
        e.stopPropagation();
        const nm = el.getAttribute('data-ag');
        if (nm) toggleAgentFilter(nm);
      }
    };

    cardEl.addEventListener('click', onCardClick);
    cardEl.addEventListener('keydown', onCardKeyDown);

    let ro = null;
    if (!st.opts.disableResizeObserver && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (st.opts.width || st.opts.w) return;
        const r = cardEl.getBoundingClientRect();
        const nw = Math.round(r.width);
        const nh = Math.round(r.height);
        if (nw >= 200 && nh >= 40 && (Math.abs(nw - st.w) >= 2 || Math.abs(nh - st.h) >= 2)) {
          render();
        }
      });
      ro.observe(cardEl);
    }

    render();

    const handle = {
      id: 'agent-collab',
      update(nextLiveData, nextUiState) {
        if (nextUiState && typeof nextUiState === 'object') {
          Object.assign(st.opts, nextUiState);
          if (nextUiState.tx || nextUiState.lang) {
            t = createTranslator(st.opts.tx, st.opts.lang);
          }
          if ((nextUiState.cardView || nextUiState.viz) && VALID_VIZ.includes(nextUiState.cardView || nextUiState.viz)) {
            st.viz = nextUiState.cardView || nextUiState.viz;
          }
          if (nextUiState.theme) st.theme = detectTheme(cardEl, nextUiState.theme);
          if (nextUiState.anim !== undefined) st.animOn = Boolean(nextUiState.anim);
          if (nextUiState.freeze !== undefined) st.freeze = Boolean(nextUiState.freeze);
          if (nextUiState.isFullscreen !== undefined) st.isFullscreen = Boolean(nextUiState.isFullscreen);
        }
        if (nextLiveData !== undefined) {
          st.D = normalizeLiveData11(nextLiveData, t);
        }
        render();
      },
      tickLive(pulse) {
        if (st.destroyed || !st.animOn || st.freeze) return;
        st.livePulse = Number(pulse || 0);
        if (st.agCanvas && st.agCanvas._geo && !(st.agAnim.drag && st.agAnim.drag.active)) {
          paintAgMulti(st.agCanvas);
        }
      },
      resize(w, h) {
        if (w != null) st.opts.width = w;
        if (h != null) st.opts.height = h;
        render();
      },
      setView(v) {
        if (VALID_VIZ.includes(v)) {
          st.viz = v;
          render();
        }
      },
      setTheme(th) {
        st.opts.theme = th === 'light' ? 'light' : 'dark';
        st.theme = st.opts.theme;
        render();
      },
      redrawTheme(th, sharedCss) {
        if (st.destroyed) return;
        st.opts.theme = th === 'light' ? 'light' : 'dark';
        st.theme = st.opts.theme;
        const isL = st.theme === 'light';
        if (cardEl.classList.contains('th-light') !== isL) cardEl.classList.toggle('th-light', isL);
        if (cardEl.classList.contains('th-dark') !== !isL) cardEl.classList.toggle('th-dark', !isL);
        st.sharedCss = sharedCss || null;
        try {
          drawAllRowSparks();
          if (st.agCanvas && !st.agCanvas.hidden && st.agCanvas._geo) {
            buildAgMulti(st.agCanvas, { themeOnly: true });
            paintAgMulti(st.agCanvas);
          }
        } finally {
          st.sharedCss = null;
        }
      },
      setAnim(on) {
        st.animOn = Boolean(on);
        if (st.cardEl) {
          st.cardEl.classList.toggle('paused', !st.animOn);
          const ab = q('[data-act="toggle-anim"]', st.cardEl);
          if (ab) {
            ab.setAttribute('aria-pressed', st.animOn ? 'true' : 'false');
            const sp = ab.querySelector('span');
            if (sp) sp.textContent = st.animOn ? t('c11.anim.on') : t('c11.anim.off');
          }
        }
      },
      setFilter(nextFilter) {
        st.filter = {
          agent: (nextFilter && nextFilter.agent) || null,
          agents: nextFilter && Array.isArray(nextFilter.agents) ? [...nextFilter.agents] : null,
          trange: nextFilter && Array.isArray(nextFilter.trange) && nextFilter.trange.length === 2 ? [...nextFilter.trange] : null
        };
        syncCard(false);
      },
      clearFilter,
      getState() {
        return {
          viz: st.viz,
          tier: st.tier,
          theme: st.theme,
          animOn: st.animOn,
          w: st.w,
          h: st.h,
          filter: JSON.parse(JSON.stringify(st.filter)),
          agentCount: st.ledger ? st.ledger.agents.length : 0,
          matchedReqCount: st.ledger ? st.ledger.matchedReqCount : 0,
          totalReqCount: st.ledger ? st.ledger.totalReqCount : 0,
          subagentCostUSD: st.ledger ? +st.ledger.subagentCostUSD.toFixed(2) : 0
        };
      },
      getGeo() {
        if (!st.agCanvas || !st.agCanvas._geo) return null;
        const g = st.agCanvas._geo;
        return {
          W: g.W,
          H: g.H,
          visCount: g.visCount,
          totalCount: g.totalCount,
          minLaneH: g.minLaneHActual,
          lanes: g.lanes.map((l) => ({ name: l.name, y0: l.y0, h: l.h, botY: l.botY, reqCount: l.ag.reqCount })),
          range: g.range || null,
          lastPaintMs: +st.agAnim.lastPaintMs.toFixed(4),
          lastDragPerf: st.lastDragPerf || null
        };
      },
      check() {
        const issues = [];
        const card = st.cardEl;
        if (!card) return ['missing cardEl'];
        if (card.scrollWidth > card.clientWidth + 2) {
          issues.push(`horizontal overflow: ${card.scrollWidth} > ${card.clientWidth}`);
        }
        const wideTbl = q('table.fsp-ag', card);
        if (wideTbl) {
          const rows = qa('tbody tr', wideTbl);
          const col3Sum = rows.reduce((acc, tr) => acc + (parseInt((tr.children[3] && tr.children[3].textContent) || '0', 10) || 0), 0);
          if (col3Sum !== st.ledger.matchedReqCount) {
            issues.push(`table.fsp-ag children[3] sum=${col3Sum} !== matchedReqCount=${st.ledger.matchedReqCount}`);
          }
        }
        qa('canvas.fsp-ags', card).forEach((sp, si) => {
          const pe = getComputedStyle(sp).pointerEvents;
          if (pe !== 'none') issues.push(`spark[${si}] pointerEvents=${pe}`);
          if (sp._brush !== null) issues.push(`spark[${si}] _brush !== null`);
          if (sp._hit !== null) issues.push(`spark[${si}] _hit !== null`);
        });
        const agCv = q('canvas[data-fsp-v="agmulti"]', card);
        if (agCv && agCv._geo && agCv._geo.minLaneHActual < 14) {
          issues.push(`agmulti minLaneH=${agCv._geo.minLaneHActual} < 14`);
        }
        if (!card.querySelector('.bot-svg')) {
          issues.push('missing bot-svg');
        }
        return issues;
      },
      destroy() {
        st.destroyed = true;
        if (st.agAnim.rafId && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(st.agAnim.rafId);
        }
        if (ro) { ro.disconnect(); ro = null; }
        cardEl.removeEventListener('click', onCardClick);
        cardEl.removeEventListener('keydown', onCardKeyDown);
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          window.removeEventListener('blur', onWinBlur11);
        }
        onWinBlur11();
        hideTip();
        delete cardEl._agpD11;
      }
    };

    cardEl._agpD11 = handle;
    return handle;
  }

  const ProtoPackD = Object.freeze({
    version: '1.0.0',
    PROTO_D_I18N,
    createTranslator,
    tierOf,
    botSVG,
    normalizeLiveData11,
    computeAgentLedger,
    mountCard11,
    cards: {
      'agent-collab': mountCard11
    }
  });

  if (typeof globalThis !== 'undefined') globalThis.__AGProtoPackD = ProtoPackD;
  if (typeof window !== 'undefined') window.__AGProtoPackD = ProtoPackD;
  if (rootScope && typeof rootScope === 'object') rootScope.__AGProtoPackD = ProtoPackD;
  if (typeof module !== 'undefined' && module.exports) module.exports = ProtoPackD;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
