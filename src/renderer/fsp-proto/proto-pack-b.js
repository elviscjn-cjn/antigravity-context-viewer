(function (root) {
  'use strict';
  const __AGFspPlaceFixedTip = root.__AGFspPlaceFixedTip;
  const __AGFspScrollGuard = root.__AGFspScrollGuard || { capture: () => null, restore: () => {} };

  const FF = '"Google Sans Flex","Google Sans",system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif';
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const round = Math.round;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const isReducedMotion = () => {
    try { return Boolean(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (_) { return false; }
  };

  function bezier(p1x, p1y, p2x, p2y) {
    const cx = 3 * p1x, bx = 3 * (p2x - p1x) - cx, ax = 1 - cx - bx;
    const cy = 3 * p1y, by = 3 * (p2y - p1y) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t;
    const sy = (t) => ((ay * t + by) * t + cy) * t;
    const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (p) => {
      if (p <= 0) return 0;
      if (p >= 1) return 1;
      let t = p;
      for (let i = 0; i < 8; i++) {
        const e = sx(t) - p, d = dx(t);
        if (Math.abs(e) < 1e-6 || Math.abs(d) < 1e-6) break;
        t = clamp(t - e / d, 0, 1);
      }
      return sy(t);
    };
  }
  const EASE = bezier(0.23, 1, 0.32, 1);
  const lerpBox = (a, b, e) => ({
    x: a.x + (b.x - a.x) * e,
    y: a.y + (b.y - a.y) * e,
    w: a.w + (b.w - a.w) * e,
    h: a.h + (b.h - a.h) * e
  });
  function niceStep(raw) {
    if (!(raw > 0)) return 1000;
    const p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }
  function niceCeil(v) {
    if (!(v > 0)) return 1;
    const e = Math.pow(10, Math.floor(Math.log10(v))), q = e / 40;
    return Math.ceil(v / q - 1e-9) * q;
  }

  const PROTO_B_I18N = {
    'zh-CN': {
      'b.common.clear': '清除',
      'b.common.clearFilter': '清除筛选',
      'b.common.zoom': '缩放到区间',
      'b.common.zoomShort': '缩放',
      'b.common.unzoom': '复原全程',
      'b.common.reset': '复原',
      'b.common.fold': '折叠为摘要条',
      'b.common.unfold': '展开',
      'b.common.fs': '全屏展开',
      'b.common.fsDeep': '全屏深潜',
      'b.common.unfs': '退出全屏',
      'b.common.unfsDeep': '退出全屏深潜',
      'b.common.refresh': '刷新',
      'b.common.all': '全部',
      'b.common.none': '—',
      'b.c04.title': '执行轨迹',
      'b.c04.view.lanes': '时间泳道',
      'b.c04.view.lanesShort': '泳道',
      'b.c04.view.kernel': '内核透视',
      'b.c04.view.kernelShort': '透视',
      'b.c04.view.tree': '调用树',
      'b.c04.view.treeShort': '调用树',
      'b.c04.lane.inj': '输入与暗装注入',
      'b.c04.lane.injM': '输入注入',
      'b.c04.lane.injS': '注入',
      'b.c04.lane.model': '模型思考与输出',
      'b.c04.lane.modelM': '模型输出',
      'b.c04.lane.modelS': '模型',
      'b.c04.lane.tool': '工具与安全审查',
      'b.c04.lane.toolM': '工具审查',
      'b.c04.lane.toolS': '工具',
      'b.c04.lane.sub': '子代理与后台任务',
      'b.c04.lane.subM': '子代理',
      'b.c04.lane.subS': '子代理',
      'b.c04.layer.1': '钩子与暗装注入',
      'b.c04.layer.1s': '注入',
      'b.c04.layer.2': '装填上下文与首包',
      'b.c04.layer.2s': '首包',
      'b.c04.layer.3': '原生思考流',
      'b.c04.layer.3s': '思考',
      'b.c04.layer.4': '正文流与工具决策',
      'b.c04.layer.4s': '正文',
      'b.c04.layer.5': 'PreToolUse 安全审查',
      'b.c04.layer.5s': '审查',
      'b.c04.layer.6': '工具执行与回包',
      'b.c04.layer.6s': '执行',
      'b.c04.layer.7': '子代理与后台任务',
      'b.c04.layer.7s': '子代理',
      'b.c04.kind.hook': '钩子注入',
      'b.c04.kind.rule': '规则暗装',
      'b.c04.kind.skill': 'Skill 暗装',
      'b.c04.kind.mem': '记忆读取',
      'b.c04.kind.backoff': '限流退避',
      'b.c04.kind.ttft': 'TTFT 首包等待',
      'b.c04.kind.think': '原生思考流',
      'b.c04.kind.text': '正文流',
      'b.c04.kind.safeL': '本地白名单审查',
      'b.c04.kind.safeC': '云端串行审查',
      'b.c04.kind.exec': '工具执行',
      'b.c04.kind.sub': '子代理',
      'b.c04.kind.bg': '后台任务',
      'b.c04.idle': '空闲 · 等待首条提示词',
      'b.c04.turnN': '第 {n} 轮',
      'b.c04.segsCount': '{n} 段',
      'b.c04.callsCount': '{n} 次模型调用',
      'b.c04.stall': '卡点',
      'b.c04.emptyTitle': '新会话还没有执行记录',
      'b.c04.emptyDesc': '发送首条提示词后，这里按毫秒绘制钩子注入、首包等待、思考与正文流、安全审查和工具执行四条泳道.',
      'b.c04.ledgerTitle': '步骤原子流水',
      'b.c04.drawerTitle': '内核解剖',
      'b.c04.searchPh': '搜索步骤 / 工具',
      'b.c04.col.seg': '段',
      'b.c04.col.start': '起始',
      'b.c04.col.layer': '层',
      'b.c04.col.step': '步骤',
      'b.c04.col.dur': '耗时',
      'b.c04.col.vol': '体积',
      'b.c04.phaseSplit': '阶段耗时拆分',
      'b.c04.protoVol': '协议与体积',
      'b.c04.stallAttr': '卡顿归因',
      'b.c04.noMatch': '没有匹配的执行段',
      'b.c04.noSeg': '暂无执行段',
      'b.c04.untriggered': '本轮未触发',
      'b.c04.now': '现在',
      'b.c04.parallel': '并行',
      'b.c04.running': '运行中',
      'b.c04.slow': '慢',
      'b.c05.title': 'Token 与费用',
      'b.c05.reqUnit': '次请求',
      'b.c05.reqUnitShort': '次',
      'b.c05.unpriced': '未定价',
      'b.c05.cacheSave': '缓存省',
      'b.c05.rewriteBadge': '缓存重写 {m}×',
      'b.c05.view.comp': '构成拆解',
      'b.c05.view.compShort': '构成',
      'b.c05.view.model': '模型对比',
      'b.c05.view.modelShort': '模型',
      'b.c05.dim.fresh': '新增输入',
      'b.c05.dim.freshS': '新增',
      'b.c05.dim.cache_write': '缓存写入',
      'b.c05.dim.cache_writeS': '写缓存',
      'b.c05.dim.cache': '缓存读取',
      'b.c05.dim.cacheS': '读缓存',
      'b.c05.dim.out': '常规输出',
      'b.c05.dim.outS': '输出',
      'b.c05.dim.thinking': '思考推理',
      'b.c05.dim.thinkingS': '思考',
      'b.c05.tbl.tokTitle': '五维账单拆解',
      'b.c05.tbl.modelTitle': '模型用量与缓存命中',
      'b.c05.tbl.topTitle': '高消耗请求排行',
      'b.c05.col.cat': '类别',
      'b.c05.col.tok': 'Token',
      'b.c05.col.pct': '占比',
      'b.c05.col.rate': '$/M',
      'b.c05.col.cost': '费用',
      'b.c05.col.model': '模型',
      'b.c05.col.reqs': '请求',
      'b.c05.col.hit': '命中率',
      'b.c05.col.reqCost': '单次费用',
      'b.c05.col.dimCost': '该维费用',
      'b.c05.emptyTitle': '本会话还没有请求记录',
      'b.c05.emptyDesc': '发起首轮对话后，这里会自动展示逐次请求五维 Token 与估算费用.',
      'b.c05.noTokRows': '本会话还没有请求 · 暂无 Token 账单',
      'b.c05.noModelRows': '暂无模型用量',
      'b.c05.noModelMatch': '当前筛选下没有该模型的请求',
      'b.c05.noTopRows': '当前作用范围内没有请求',
      'b.c05.lowHit': '低命中',
      'b.c06.title': '耗时与速度',
      'b.c06.tab.p': '阶段',
      'b.c06.tab.tool': '工具',
      'b.c06.tab.hist': '请求',
      'b.c06.ph.ttft': '首字延迟',
      'b.c06.ph.ttftFull': '首字等待 TTFT',
      'b.c06.ph.ttftShort': '首字',
      'b.c06.ph.out': '模型生成',
      'b.c06.ph.outFull': '正文与思考生成',
      'b.c06.ph.outShort': '生成',
      'b.c06.ph.tool': '工具执行',
      'b.c06.ph.toolShort': '工具',
      'b.c06.slowTtft': '慢首字',
      'b.c06.allStack': '全部堆叠',
      'b.c06.wfTitle': '逐请求三阶段耗时',
      'b.c06.wfSoloTitle': '{ph}单维耗时',
      'b.c06.distTitle': '首字延迟分布',
      'b.c06.distSub': 'TTFT 14 桶',
      'b.c06.speedTitle': '生成速度',
      'b.c06.speedSub': 'tok/s 趋势',
      'b.c06.noSample': '暂无耗时样本',
      'b.c06.emptyTitle': '暂无请求耗时',
      'b.c06.emptyDesc': '发送首个请求后在此显示三阶段耗时瀑布',
      'b.c06.toolAggTitle': '工具耗时聚合',
      'b.c06.reqDetailTitle': '请求耗时明细',
      'b.c06.col.phase': '阶段',
      'b.c06.col.avg': '均值',
      'b.c06.col.p50': 'P50',
      'b.c06.col.p95': 'P95',
      'b.c06.col.max': '峰值',
      'b.c06.col.speed': '速度',
      'b.c06.col.min': '最低',
      'b.c06.col.tool': '工具',
      'b.c06.col.count': '次数',
      'b.c06.col.total': '总耗时',
      'b.c06.col.mean': '均耗时',
      'b.c06.col.longest': '最长',
      'b.c06.col.dur': '总耗时',
      'b.c06.col.tpsWide': '速度 tok/s',
      'b.c06.noTools': '暂无工具调用',
      'b.c06.noReqs': '暂无请求',
      'b.c06.lv0': '高速',
      'b.c06.lv1': '常速',
      'b.c06.lv2': '偏慢',
      'b.c06.lv3': '掉速',
      'b.c08.title': '上下文事件',
      'b.c08.axisAuto': '自适应',
      'b.c08.axisFull': '全量轴',
      'b.c08.axis97': '97%',
      'b.c08.evUnit': '事件',
      'b.c08.compactUnit': '压缩',
      'b.c08.short.0': '压缩',
      'b.c08.short.1': '暗装注入',
      'b.c08.short.2': '断缓',
      'b.c08.short.3': '重试',
      'b.c08.short.4': '裁剪',
      'b.c08.short.5': '错误',
      'b.c08.short.6': '切换模型',
      'b.c08.short.7': '其他',
      'b.c08.cat.0': '上下文压缩',
      'b.c08.cat.1': '暗装与技能注入',
      'b.c08.cat.2': '前缀断缓重读',
      'b.c08.cat.3': '限流退避重试',
      'b.c08.cat.4': '静默裁剪清理',
      'b.c08.cat.5': '工具或请求错误',
      'b.c08.cat.6': '模型切换',
      'b.c08.cat.7': '其他异动',
      'b.c08.adv.0': '检查长工具输出和历史对话',
      'b.c08.adv.1': '检查 Skill 是否按需加载',
      'b.c08.adv.2': '检查中途切换模型或 TTL 过期',
      'b.c08.adv.3': '检查限流与重试间隔',
      'b.c08.adv.4': '检查被裁剪的历史工具结果',
      'b.c08.adv.5': '检查请求错误和重试记录',
      'b.c08.adv.6': '对照切换前后的请求记录',
      'b.c08.adv.7': '对照相邻步骤和请求记录',
      'b.c08.streamTitle': '事件时间流',
      'b.c08.diagTitle': '类型影响与诊断',
      'b.c08.clickLoc': '点击事件定位',
      'b.c08.clickCat': '点击类别筛选',
      'b.c08.col.step': '步骤',
      'b.c08.col.req': '请求',
      'b.c08.col.time': '时刻',
      'b.c08.col.summary': '事件摘要',
      'b.c08.col.delta': 'Token 变化',
      'b.c08.col.cat': '事件类别',
      'b.c08.col.count': '次数',
      'b.c08.col.impact': '累计影响',
      'b.c08.col.diag': '根因诊断建议',
      'b.c08.levelLabel': '上下文水位',
      'b.c08.compactLine': '自动压缩线 · 97%',
      'b.c08.calmSummary': '基线稳定 · 0 次异动',
      'b.c08.waitFirst': '等待首次请求 · 上下文脉冲轨就绪',
      'b.c08.noDiag': '当前上下文运行稳定，暂无异常诊断项',
      'b.c08.noData': '暂无会话数据',
      'b.c08.noRangeEv': '区间内无事件',
      'b.c08.noEvents': '当前会话运行平稳 · 暂无断缓或压缩事件',
      'b.c08.release': '释放 ',
      'b.c08.reread': '重读 '
    },
    'en': {
      'b.common.clear': 'Clear',
      'b.common.clearFilter': 'Clear filter',
      'b.common.zoom': 'Zoom to range',
      'b.common.zoomShort': 'Zoom',
      'b.common.unzoom': 'Reset range',
      'b.common.reset': 'Reset',
      'b.common.fold': 'Fold to summary bar',
      'b.common.unfold': 'Expand',
      'b.common.fs': 'Fullscreen',
      'b.common.fsDeep': 'Fullscreen inspect',
      'b.common.unfs': 'Exit fullscreen',
      'b.common.unfsDeep': 'Exit fullscreen',
      'b.common.refresh': 'Refresh',
      'b.common.all': 'All',
      'b.common.none': '—',
      'b.c04.title': 'Execution Trace',
      'b.c04.view.lanes': 'Timeline',
      'b.c04.view.lanesShort': 'Lanes',
      'b.c04.view.kernel': 'Kernel X-Ray',
      'b.c04.view.kernelShort': 'X-Ray',
      'b.c04.view.tree': 'Call Tree',
      'b.c04.view.treeShort': 'Tree',
      'b.c04.lane.inj': 'Input & Injection',
      'b.c04.lane.injM': 'Injection',
      'b.c04.lane.injS': 'Inject',
      'b.c04.lane.model': 'Model Think & Output',
      'b.c04.lane.modelM': 'Model',
      'b.c04.lane.modelS': 'Model',
      'b.c04.lane.tool': 'Tools & Safety Check',
      'b.c04.lane.toolM': 'Tools',
      'b.c04.lane.toolS': 'Tool',
      'b.c04.lane.sub': 'Subagents & Background',
      'b.c04.lane.subM': 'Subagent',
      'b.c04.lane.subS': 'Sub',
      'b.c04.layer.1': 'Hooks & Injection',
      'b.c04.layer.1s': 'Inject',
      'b.c04.layer.2': 'Context Upload & TTFT',
      'b.c04.layer.2s': 'TTFT',
      'b.c04.layer.3': 'Thinking Stream',
      'b.c04.layer.3s': 'Think',
      'b.c04.layer.4': 'Text & Tool Call',
      'b.c04.layer.4s': 'Text',
      'b.c04.layer.5': 'PreToolUse Safety',
      'b.c04.layer.5s': 'Review',
      'b.c04.layer.6': 'Tool Execution',
      'b.c04.layer.6s': 'Exec',
      'b.c04.layer.7': 'Subagent & Background',
      'b.c04.layer.7s': 'Sub',
      'b.c04.kind.hook': 'Hook Inject',
      'b.c04.kind.rule': 'Rule Inject',
      'b.c04.kind.skill': 'Skill Inject',
      'b.c04.kind.mem': 'Memory Read',
      'b.c04.kind.backoff': 'Rate Backoff',
      'b.c04.kind.ttft': 'TTFT Wait',
      'b.c04.kind.think': 'Thinking',
      'b.c04.kind.text': 'Text Stream',
      'b.c04.kind.safeL': 'Local Allowlist',
      'b.c04.kind.safeC': 'Cloud Review',
      'b.c04.kind.exec': 'Tool Exec',
      'b.c04.kind.sub': 'Subagent',
      'b.c04.kind.bg': 'Background',
      'b.c04.idle': 'Idle · Waiting for prompt',
      'b.c04.turnN': 'Turn {n}',
      'b.c04.segsCount': '{n} segs',
      'b.c04.callsCount': '{n} model calls',
      'b.c04.stall': 'Stall',
      'b.c04.emptyTitle': 'No execution trace yet',
      'b.c04.emptyDesc': 'Send a prompt to plot millisecond lanes for injections, TTFT, thinking/output, safety review, and tools.',
      'b.c04.ledgerTitle': 'Atomic Step Ledger',
      'b.c04.drawerTitle': 'Kernel Anatomy',
      'b.c04.searchPh': 'Filter step / tool',
      'b.c04.col.seg': 'Seg',
      'b.c04.col.start': 'Start',
      'b.c04.col.layer': 'Layer',
      'b.c04.col.step': 'Step',
      'b.c04.col.dur': 'Dur',
      'b.c04.col.vol': 'Size',
      'b.c04.phaseSplit': 'Phase Breakdown',
      'b.c04.protoVol': 'Protocol & Volume',
      'b.c04.stallAttr': 'Bottleneck Attribution',
      'b.c04.noMatch': 'No matching segments',
      'b.c04.noSeg': 'No segments',
      'b.c04.untriggered': 'Not triggered',
      'b.c04.now': 'Now',
      'b.c04.parallel': 'Par',
      'b.c04.running': 'Running',
      'b.c04.slow': 'Slow',
      'b.c05.title': 'Tokens & Cost',
      'b.c05.reqUnit': 'reqs',
      'b.c05.reqUnitShort': 'reqs',
      'b.c05.unpriced': 'Unpriced',
      'b.c05.cacheSave': 'Cache saved',
      'b.c05.rewriteBadge': 'Rewrite {m}×',
      'b.c05.view.comp': 'Breakdown',
      'b.c05.view.compShort': 'Dims',
      'b.c05.view.model': 'Models',
      'b.c05.view.modelShort': 'Model',
      'b.c05.dim.fresh': 'Fresh Input',
      'b.c05.dim.freshS': 'Fresh',
      'b.c05.dim.cache_write': 'Cache Write',
      'b.c05.dim.cache_writeS': 'Write',
      'b.c05.dim.cache': 'Cache Read',
      'b.c05.dim.cacheS': 'Cache',
      'b.c05.dim.out': 'Output',
      'b.c05.dim.outS': 'Out',
      'b.c05.dim.thinking': 'Thinking',
      'b.c05.dim.thinkingS': 'Think',
      'b.c05.tbl.tokTitle': '5-Dim Token Breakdown',
      'b.c05.tbl.modelTitle': 'Model Routing & Cache',
      'b.c05.tbl.topTitle': 'Top Cost Requests',
      'b.c05.col.cat': 'Category',
      'b.c05.col.tok': 'Tokens',
      'b.c05.col.pct': 'Share',
      'b.c05.col.rate': '$/M',
      'b.c05.col.cost': 'Cost',
      'b.c05.col.model': 'Model',
      'b.c05.col.reqs': 'Reqs',
      'b.c05.col.hit': 'Hit %',
      'b.c05.col.reqCost': 'Req Cost',
      'b.c05.col.dimCost': 'Dim Cost',
      'b.c05.emptyTitle': 'No requests recorded yet',
      'b.c05.emptyDesc': 'Start a turn to see per-request 5-dim token bars and estimated cost.',
      'b.c05.noTokRows': 'No requests yet',
      'b.c05.noModelRows': 'No model usage',
      'b.c05.noModelMatch': 'No requests for selected model',
      'b.c05.noTopRows': 'No requests in current scope',
      'b.c05.lowHit': 'Low hit',
      'b.c06.title': 'Timing & Speed',
      'b.c06.tab.p': 'Phase',
      'b.c06.tab.tool': 'Tools',
      'b.c06.tab.hist': 'Reqs',
      'b.c06.ph.ttft': 'TTFT',
      'b.c06.ph.ttftFull': 'TTFT Wait',
      'b.c06.ph.ttftShort': 'TTFT',
      'b.c06.ph.out': 'Generation',
      'b.c06.ph.outFull': 'Text & Think Gen',
      'b.c06.ph.outShort': 'Gen',
      'b.c06.ph.tool': 'Tool Exec',
      'b.c06.ph.toolShort': 'Tool',
      'b.c06.slowTtft': 'Slow TTFT',
      'b.c06.allStack': 'All Phases',
      'b.c06.wfTitle': '3-Phase Request Waterfall',
      'b.c06.wfSoloTitle': '{ph} Solo Duration',
      'b.c06.distTitle': 'TTFT Distribution',
      'b.c06.distSub': '14 Bins',
      'b.c06.speedTitle': 'Output Speed',
      'b.c06.speedSub': 'tok/s Trend',
      'b.c06.noSample': 'No timing samples',
      'b.c06.emptyTitle': 'No timing data',
      'b.c06.emptyDesc': 'Send a request to see the 3-phase timing waterfall',
      'b.c06.toolAggTitle': 'Tool Latency Breakdown',
      'b.c06.reqDetailTitle': 'Request Latency Detail',
      'b.c06.col.phase': 'Phase',
      'b.c06.col.avg': 'Avg',
      'b.c06.col.p50': 'P50',
      'b.c06.col.p95': 'P95',
      'b.c06.col.max': 'Max',
      'b.c06.col.speed': 'Speed',
      'b.c06.col.min': 'Min',
      'b.c06.col.tool': 'Tool',
      'b.c06.col.count': 'Calls',
      'b.c06.col.total': 'Total',
      'b.c06.col.mean': 'Avg',
      'b.c06.col.longest': 'Max',
      'b.c06.col.dur': 'Total',
      'b.c06.col.tpsWide': 'Speed tok/s',
      'b.c06.noTools': 'No tool calls',
      'b.c06.noReqs': 'No requests',
      'b.c06.lv0': 'Fast',
      'b.c06.lv1': 'Normal',
      'b.c06.lv2': 'Slow',
      'b.c06.lv3': 'Drop',
      'b.c08.title': 'Context Events',
      'b.c08.axisAuto': 'Auto',
      'b.c08.axisFull': 'Full Axis',
      'b.c08.axis97': '97%',
      'b.c08.evUnit': 'events',
      'b.c08.compactUnit': 'compact',
      'b.c08.short.0': 'Compact',
      'b.c08.short.1': 'Inject',
      'b.c08.short.2': 'Break',
      'b.c08.short.3': 'Retry',
      'b.c08.short.4': 'Trim',
      'b.c08.short.5': 'Error',
      'b.c08.short.6': 'Switch',
      'b.c08.short.7': 'Other',
      'b.c08.cat.0': 'Context Compaction',
      'b.c08.cat.1': 'Implicit & Skill Injection',
      'b.c08.cat.2': 'Prefix Cache Break',
      'b.c08.cat.3': 'Rate-Limit Retry',
      'b.c08.cat.4': 'Silent Pruning',
      'b.c08.cat.5': 'Tool or Request Error',
      'b.c08.cat.6': 'Model Switch',
      'b.c08.cat.7': 'Other Anomaly',
      'b.c08.adv.0': 'Inspect large tool outputs & long history',
      'b.c08.adv.1': 'Verify on-demand Skill loading',
      'b.c08.adv.2': 'Check mid-session model switch or TTL expiry',
      'b.c08.adv.3': 'Check rate limits and backoff intervals',
      'b.c08.adv.4': 'Inspect pruned tool outputs',
      'b.c08.adv.5': 'Inspect request error & retry logs',
      'b.c08.adv.6': 'Compare requests before/after switch',
      'b.c08.adv.7': 'Compare adjacent steps and requests',
      'b.c08.streamTitle': 'Event Timeline',
      'b.c08.diagTitle': 'Category Impact & Diagnostics',
      'b.c08.clickLoc': 'Click to locate',
      'b.c08.clickCat': 'Click to filter',
      'b.c08.col.step': 'Step',
      'b.c08.col.req': 'Req',
      'b.c08.col.time': 'Time',
      'b.c08.col.summary': 'Summary',
      'b.c08.col.delta': 'Delta',
      'b.c08.col.cat': 'Category',
      'b.c08.col.count': 'Count',
      'b.c08.col.impact': 'Impact',
      'b.c08.col.diag': 'Diagnostic Hint',
      'b.c08.levelLabel': 'Context Level',
      'b.c08.compactLine': 'Auto-Compact · 97%',
      'b.c08.calmSummary': 'Stable Baseline · 0 Events',
      'b.c08.waitFirst': 'Waiting for first request · Pulse rail ready',
      'b.c08.noDiag': 'Context is stable with no anomalies',
      'b.c08.noData': 'No session data yet',
      'b.c08.noRangeEv': 'No events in range',
      'b.c08.noEvents': 'Steady baseline · No cache breaks or compactions',
      'b.c08.release': 'Freed ',
      'b.c08.reread': 'Reread '
    },
    'zh-TW': {
      'b.common.clear': '清除',
      'b.common.clearFilter': '清除篩選',
      'b.common.zoom': '縮放到區間',
      'b.common.zoomShort': '縮放',
      'b.common.unzoom': '復原全程',
      'b.common.reset': '復原',
      'b.common.fold': '摺疊為摘要條',
      'b.common.unfold': '展開',
      'b.common.fs': '全螢幕展開',
      'b.common.fsDeep': '全螢幕深潛',
      'b.common.unfs': '退出全螢幕',
      'b.common.unfsDeep': '退出全螢幕深潛',
      'b.common.refresh': '重新整理',
      'b.common.all': '全部',
      'b.common.none': '—',
      'b.c04.title': '執行軌跡',
      'b.c04.view.lanes': '時間泳道',
      'b.c04.view.lanesShort': '泳道',
      'b.c04.view.kernel': '核心透視',
      'b.c04.view.kernelShort': '透視',
      'b.c04.view.tree': '呼叫樹',
      'b.c04.view.treeShort': '呼叫樹',
      'b.c04.lane.inj': '輸入與暗裝注入',
      'b.c04.lane.injM': '輸入注入',
      'b.c04.lane.injS': '注入',
      'b.c04.lane.model': '模型思考與輸出',
      'b.c04.lane.modelM': '模型輸出',
      'b.c04.lane.modelS': '模型',
      'b.c04.lane.tool': '工具與安全審查',
      'b.c04.lane.toolM': '工具審查',
      'b.c04.lane.toolS': '工具',
      'b.c04.lane.sub': '子代理與背景任務',
      'b.c04.lane.subM': '子代理',
      'b.c04.lane.subS': '子代理',
      'b.c04.layer.1': '鉤子與暗裝注入',
      'b.c04.layer.1s': '注入',
      'b.c04.layer.2': '裝填上下文與首包',
      'b.c04.layer.2s': '首包',
      'b.c04.layer.3': '原生思考流',
      'b.c04.layer.3s': '思考',
      'b.c04.layer.4': '正文流與工具決策',
      'b.c04.layer.4s': '正文',
      'b.c04.layer.5': 'PreToolUse 安全審查',
      'b.c04.layer.5s': '審查',
      'b.c04.layer.6': '工具執行與回包',
      'b.c04.layer.6s': '執行',
      'b.c04.layer.7': '子代理與背景任務',
      'b.c04.layer.7s': '子代理',
      'b.c04.kind.hook': '鉤子注入',
      'b.c04.kind.rule': '規則暗裝',
      'b.c04.kind.skill': 'Skill 暗裝',
      'b.c04.kind.mem': '記憶讀取',
      'b.c04.kind.backoff': '限流退避',
      'b.c04.kind.ttft': 'TTFT 首包等待',
      'b.c04.kind.think': '原生思考流',
      'b.c04.kind.text': '正文流',
      'b.c04.kind.safeL': '本地白名單審查',
      'b.c04.kind.safeC': '雲端串列審查',
      'b.c04.kind.exec': '工具執行',
      'b.c04.kind.sub': '子代理',
      'b.c04.kind.bg': '背景任務',
      'b.c04.idle': '閒置 · 等待首條提示詞',
      'b.c04.turnN': '第 {n} 輪',
      'b.c04.segsCount': '{n} 段',
      'b.c04.callsCount': '{n} 次模型呼叫',
      'b.c04.stall': '卡點',
      'b.c04.emptyTitle': '新工作階段尚未有執行紀錄',
      'b.c04.emptyDesc': '送出首條提示詞後，此處會以毫秒繪製注入、首包等待、思考與正文流、安全審查與工具執行四條泳道.',
      'b.c04.ledgerTitle': '步驟原子流水',
      'b.c04.drawerTitle': '核心解剖',
      'b.c04.searchPh': '搜尋步驟 / 工具',
      'b.c04.col.seg': '段',
      'b.c04.col.start': '起始',
      'b.c04.col.layer': '層',
      'b.c04.col.step': '步驟',
      'b.c04.col.dur': '耗時',
      'b.c04.col.vol': '體積',
      'b.c04.phaseSplit': '階段耗時拆分',
      'b.c04.protoVol': '協議與體積',
      'b.c04.stallAttr': '卡頓歸因',
      'b.c04.noMatch': '沒有符合的執行段',
      'b.c04.noSeg': '暫無執行段',
      'b.c04.untriggered': '本輪未觸發',
      'b.c04.now': '現在',
      'b.c04.parallel': '平行',
      'b.c04.running': '執行中',
      'b.c04.slow': '慢',
      'b.c05.title': 'Token 與費用',
      'b.c05.reqUnit': '次請求',
      'b.c05.reqUnitShort': '次',
      'b.c05.unpriced': '未定價',
      'b.c05.cacheSave': '快取省',
      'b.c05.rewriteBadge': '快取重寫 {m}×',
      'b.c05.view.comp': '構成拆解',
      'b.c05.view.compShort': '構成',
      'b.c05.view.model': '模型對比',
      'b.c05.view.modelShort': '模型',
      'b.c05.dim.fresh': '新增輸入',
      'b.c05.dim.freshS': '新增',
      'b.c05.dim.cache_write': '快取寫入',
      'b.c05.dim.cache_writeS': '寫快取',
      'b.c05.dim.cache': '快取讀取',
      'b.c05.dim.cacheS': '讀快取',
      'b.c05.dim.out': '常規輸出',
      'b.c05.dim.outS': '輸出',
      'b.c05.dim.thinking': '思考推理',
      'b.c05.dim.thinkingS': '思考',
      'b.c05.tbl.tokTitle': '五維帳單拆解',
      'b.c05.tbl.modelTitle': '模型用量與快取命中',
      'b.c05.tbl.topTitle': '高消耗請求排行',
      'b.c05.col.cat': '類別',
      'b.c05.col.tok': 'Token',
      'b.c05.col.pct': '占比',
      'b.c05.col.rate': '$/M',
      'b.c05.col.cost': '費用',
      'b.c05.col.model': '模型',
      'b.c05.col.reqs': '請求',
      'b.c05.col.hit': '命中率',
      'b.c05.col.reqCost': '單次費用',
      'b.c05.col.dimCost': '該維費用',
      'b.c05.emptyTitle': '本工作階段尚無請求紀錄',
      'b.c05.emptyDesc': '發起首輪對話後，此處會自動顯示逐次請求五維 Token 與估算費用.',
      'b.c05.noTokRows': '本工作階段尚無請求 · 暫無 Token 帳單',
      'b.c05.noModelRows': '暫無模型用量',
      'b.c05.noModelMatch': '目前篩選下沒有該模型的請求',
      'b.c05.noTopRows': '目前作用範圍內沒有請求',
      'b.c05.lowHit': '低命中',
      'b.c06.title': '耗時與速度',
      'b.c06.tab.p': '階段',
      'b.c06.tab.tool': '工具',
      'b.c06.tab.hist': '請求',
      'b.c06.ph.ttft': '首字延遲',
      'b.c06.ph.ttftFull': '首字等待 TTFT',
      'b.c06.ph.ttftShort': '首字',
      'b.c06.ph.out': '模型生成',
      'b.c06.ph.outFull': '正文與思考生成',
      'b.c06.ph.outShort': '生成',
      'b.c06.ph.tool': '工具執行',
      'b.c06.ph.toolShort': '工具',
      'b.c06.slowTtft': '慢首字',
      'b.c06.allStack': '全部堆疊',
      'b.c06.wfTitle': '逐請求三階段耗時',
      'b.c06.wfSoloTitle': '{ph}單維耗時',
      'b.c06.distTitle': '首字延遲分佈',
      'b.c06.distSub': 'TTFT 14 桶',
      'b.c06.speedTitle': '生成速度',
      'b.c06.speedSub': 'tok/s 趨勢',
      'b.c06.noSample': '暫無耗時樣本',
      'b.c06.emptyTitle': '暫無請求耗時',
      'b.c06.emptyDesc': '送出首個請求後在此顯示三階段耗時瀑布',
      'b.c06.toolAggTitle': '工具耗時聚合',
      'b.c06.reqDetailTitle': '請求耗時明細',
      'b.c06.col.phase': '階段',
      'b.c06.col.avg': '均值',
      'b.c06.col.p50': 'P50',
      'b.c06.col.p95': 'P95',
      'b.c06.col.max': '峰值',
      'b.c06.col.speed': '速度',
      'b.c06.col.min': '最低',
      'b.c06.col.tool': '工具',
      'b.c06.col.count': '次數',
      'b.c06.col.total': '總耗時',
      'b.c06.col.mean': '均耗時',
      'b.c06.col.longest': '最長',
      'b.c06.col.dur': '總耗時',
      'b.c06.col.tpsWide': '速度 tok/s',
      'b.c06.noTools': '暫無工具呼叫',
      'b.c06.noReqs': '暫無請求',
      'b.c06.lv0': '高速',
      'b.c06.lv1': '常速',
      'b.c06.lv2': '偏慢',
      'b.c06.lv3': '掉速',
      'b.c08.title': '上下文事件',
      'b.c08.axisAuto': '自適應',
      'b.c08.axisFull': '全量軸',
      'b.c08.axis97': '97%',
      'b.c08.evUnit': '事件',
      'b.c08.compactUnit': '壓縮',
      'b.c08.short.0': '壓縮',
      'b.c08.short.1': '暗裝注入',
      'b.c08.short.2': '斷緩',
      'b.c08.short.3': '重試',
      'b.c08.short.4': '裁剪',
      'b.c08.short.5': '錯誤',
      'b.c08.short.6': '切換模型',
      'b.c08.short.7': '其他',
      'b.c08.cat.0': '上下文壓縮',
      'b.c08.cat.1': '暗裝與技能注入',
      'b.c08.cat.2': '前綴斷緩重讀',
      'b.c08.cat.3': '限流退避重試',
      'b.c08.cat.4': '靜默裁剪清理',
      'b.c08.cat.5': '工具或請求錯誤',
      'b.c08.cat.6': '模型切換',
      'b.c08.cat.7': '其他異動',
      'b.c08.adv.0': '檢查長工具輸出與歷史對話',
      'b.c08.adv.1': '檢查 Skill 是否按需載入',
      'b.c08.adv.2': '檢查中途切換模型或 TTL 過期',
      'b.c08.adv.3': '檢查限流與重試間隔',
      'b.c08.adv.4': '檢查被裁剪的歷史工具結果',
      'b.c08.adv.5': '檢查請求錯誤與重試紀錄',
      'b.c08.adv.6': '對照切換前後的請求紀錄',
      'b.c08.adv.7': '對照相鄰步驟與請求紀錄',
      'b.c08.streamTitle': '事件時間流',
      'b.c08.diagTitle': '類型影響與診斷',
      'b.c08.clickLoc': '點擊事件定位',
      'b.c08.clickCat': '點擊類別篩選',
      'b.c08.col.step': '步驟',
      'b.c08.col.req': '請求',
      'b.c08.col.time': '時刻',
      'b.c08.col.summary': '事件摘要',
      'b.c08.col.delta': 'Token 變化',
      'b.c08.col.cat': '事件類別',
      'b.c08.col.count': '次數',
      'b.c08.col.impact': '累計影響',
      'b.c08.col.diag': '根因診斷建議',
      'b.c08.levelLabel': '上下文水位',
      'b.c08.compactLine': '自動壓縮線 · 97%',
      'b.c08.calmSummary': '基線穩定 · 0 次異動',
      'b.c08.waitFirst': '等待首次請求 · 上下文脈衝軌就緒',
      'b.c08.noDiag': '目前上下文運行穩定，暫無異常診斷項',
      'b.c08.noData': '暫無工作階段資料',
      'b.c08.noRangeEv': '區間內無事件',
      'b.c08.noEvents': '目前工作階段運行平穩 · 暫無斷緩或壓縮事件',
      'b.c08.release': '釋放 ',
      'b.c08.reread': '重讀 '
    }
  };

  let currentLang = 'zh-CN';
  function normalizeLang(lang) {
    const s = String(lang || '').trim().toLowerCase();
    if (!s) return 'zh-CN';
    if (s.startsWith('en')) return 'en';
    if (s.includes('tw') || s.includes('hk') || s.includes('hant')) return 'zh-TW';
    return 'zh-CN';
  }
  function setLang(lang) { currentLang = normalizeLang(lang); return currentLang; }
  function getLang(opts) {
    if (opts && opts.lang) return normalizeLang(opts.lang);
    if (root && root.__AG_LANG) return normalizeLang(root.__AG_LANG);
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) {
      return normalizeLang(document.documentElement.lang);
    }
    return currentLang;
  }
  function tx(key, fallback, vars, opts) {
    let raw = null;
    if (opts && typeof opts.tx === 'function') {
      try {
        const hostVal = opts.tx(key, fallback, vars);
        if (typeof hostVal === 'string' && hostVal && hostVal !== key) raw = hostVal;
      } catch (_) {  }
    }
    if (raw == null) {
      const lang = getLang(opts);
      const dict = PROTO_B_I18N[lang] || PROTO_B_I18N['zh-CN'];
      raw = dict[key] ?? PROTO_B_I18N['zh-CN'][key] ?? fallback ?? key;
    }
    if (!vars || typeof vars !== 'object') return String(raw);
    return String(raw).replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''));
  }

  function detectTheme(el, opts) {
    if (opts && (opts.theme === 'light' || opts.theme === 'dark')) return opts.theme;
    if (el && typeof el.closest === 'function') {
      if (el.classList.contains('th-light') || el.closest('.th-light,[data-theme="light"],.fsp-light')) return 'light';
      if (el.classList.contains('th-dark') || el.closest('.th-dark,[data-theme="dark"],.fsp-dark')) return 'dark';
    }
    if (typeof document !== 'undefined') {
      const b = document.body, d = document.documentElement;
      if ((b && (b.classList.contains('th-light') || b.classList.contains('light') || b.dataset.theme === 'light'))
        || (d && (d.classList.contains('th-light') || d.dataset.theme === 'light'))) return 'light';
    }
    return 'dark';
  }
  function applyCardTheme(el, th) {
    const isLight = th === 'light';
    if (el.classList.contains('th-light') !== isLight) el.classList.toggle('th-light', isLight);
    if (el.classList.contains('th-dark') !== !isLight) el.classList.toggle('th-dark', !isLight);
  }
  function measureContainer(el, opts, defW, defH) {
    const ow = Number(opts && (opts.width ?? opts.w));
    const oh = Number(opts && (opts.height ?? opts.h));
    const rect = el && typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    const w = Number.isFinite(ow) && ow > 0 ? ow : Math.round((rect && rect.width) || (el && el.clientWidth) || defW);
    const h = Number.isFinite(oh) && oh > 0 ? oh : Math.round((rect && rect.height) || (el && el.clientHeight) || defH);
    return { w: Math.max(260, w), h: Math.max(40, h) };
  }

  function updateScrollFade(sc) {
    if (!sc) return;
    const rem = sc.scrollHeight - (sc.scrollTop + sc.clientHeight);
    let hasHiddenRow = rem > 9;
    if (!hasHiddenRow && rem > 2) {
      const sr = sc.getBoundingClientRect();
      const rows = sc.querySelectorAll('tbody tr');
      const lastTr = rows.length ? rows[rows.length - 1] : null;
      if (lastTr && lastTr.getBoundingClientRect().bottom > sr.bottom + 2) hasHiddenRow = true;
    }
    sc.classList.toggle('has-more-bot', hasHiddenRow);
  }
  function syncScrollFades(rootEl, selector) {
    if (!rootEl) return;
    rootEl.querySelectorAll(selector).forEach((sc) => {
      updateScrollFade(sc);
      if (!sc._agpFadeBound) {
        sc._agpFadeBound = true;
        sc.addEventListener('scroll', () => updateScrollFade(sc), { passive: true });
      }
    });
  }

  function setCardHtmlKeepRz(el, html, cardId) {
    if (!el) return false;
    if (el._fspLastHtml === html && el.children && el.children.length > 0) {
      return false;
    }
    const scrollSnap = __AGFspScrollGuard.capture(el, { includeRoot: false });
    const preservedRz = [];
    if (el.children) {
      for (let i = 0; i < el.children.length; i++) {
        const ch = el.children[i];
        if (ch && ch.classList && ch.classList.contains('fsp-rz')) preservedRz.push(ch);
      }
    }
    el._fspLastHtml = html;
    el.innerHTML = html;
    preservedRz.forEach((rz) => el.appendChild(rz));
    const hd = el.querySelector(':scope > .hd, :scope > .sumb, :scope > .fsp-sumb, :scope > button.summary');
    if (hd) {
      hd.classList.add('fsp-h');
      if (cardId) hd.setAttribute('data-fsp-drag', cardId);
      const ttl = hd.querySelector('.st, .ttl, h2, b');
      if (ttl) ttl.classList.add('fsp-t');
    }
    el.querySelectorAll('canvas[data-fsp-v]').forEach((cv) => {
      cv.setAttribute('data-fsp-proto', '1');
    });
    __AGFspScrollGuard.restore(el, scrollSnap);
    return true;
  }

  function resolveLedgerSpanSec(data) {
    const asc = Array.isArray(data && data.asc) && data.asc.length
      ? data.asc
      : (Array.isArray(data && data.requests) ? data.requests : []);
    let minRel = 0;
    for (let i = 0; i < asc.length; i++) {
      const rel = Number(asc[i] && asc[i].relSec);
      if (Number.isFinite(rel) && rel < minRel) minRel = rel;
    }
    const span = Math.abs(minRel);
    return span >= 10 ? Math.min(3600, Math.max(30, span)) : 90;
  }

  function createTipEl(cls, anchorEl, opts) {
    if (typeof document === 'undefined') return null;
    const rootNode = anchorEl && typeof anchorEl.getRootNode === 'function' ? anchorEl.getRootNode() : null;
    const mountParent = (rootNode && rootNode !== document && typeof rootNode.appendChild === 'function')
      ? rootNode
      : document.body;
    if (!mountParent) return null;
    const el = document.createElement('div');
    el.className = `agp-b-tip ${cls} th-dark`;
    el.setAttribute('role', 'tooltip');
    el.setAttribute('aria-hidden', 'true');
    if (!opts || opts.hidden !== false) {
      el.hidden = true;
    }
    mountParent.appendChild(el);
    return el;
  }

  function unpackInput(liveData, options) {
    const opts = Object.assign({}, options || {});
    if (liveData && typeof liveData === 'object' && liveData.ledger && typeof liveData.ledger === 'object') {
      if (opts.theme == null && liveData.theme) opts.theme = liveData.theme;
      if (opts.lang == null && liveData.lang) opts.lang = liveData.lang;
      if (opts.width == null && (liveData.width || liveData.w)) opts.width = liveData.width || liveData.w;
      if (opts.height == null && (liveData.height || liveData.h)) opts.height = liveData.height || liveData.h;
      return { data: liveData.ledger, raw: liveData, opts };
    }
    return { data: liveData || {}, raw: liveData || {}, opts };
  }

  function attachResizeObserver(el, onResize) {
    if (typeof ResizeObserver === 'undefined' || !el) return null;
    let lastW = 0, lastH = 0, raf = 0;
    const ro = new ResizeObserver((entries) => {
      const e = entries && entries[0];
      if (!e) return;
      const w = Math.round(e.contentRect.width), h = Math.round(e.contentRect.height);
      if (!w || !h || (Math.abs(w - lastW) <= 1 && Math.abs(h - lastH) <= 1)) return;
      lastW = w; lastH = h;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { raf = 0; onResize(w, h); });
    });
    ro.observe(el);
    return {
      disconnect() {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        ro.disconnect();
      }
    };
  }

  function tierOf04(w, h) {
    if (h < 64) return 'XS';
    if (w >= 1000 && h >= 440) return 'FS';
    if (w >= 880 && h >= 300) return 'XL';
    if (w >= 560) return 'M';
    if (h >= 340) return 'L';
    if (w < 372) return 'C';
    return 'S';
  }

  const C04_LANES = [
    { k: 'inj',   lk: 'b.c04.lane.inj',   mk: 'b.c04.lane.injM',   sk: 'b.c04.lane.injS' },
    { k: 'model', lk: 'b.c04.lane.model', mk: 'b.c04.lane.modelM', sk: 'b.c04.lane.modelS' },
    { k: 'tool',  lk: 'b.c04.lane.tool',  mk: 'b.c04.lane.toolM',  sk: 'b.c04.lane.toolS' },
    { k: 'sub',   lk: 'b.c04.lane.sub',   mk: 'b.c04.lane.subM',   sk: 'b.c04.lane.subS' }
  ];
  const C04_LANE_IX = { inj: 0, model: 1, tool: 2, sub: 3 };
  const C04_KINDS = {
    hook:    { lk: 'b.c04.kind.hook',    lane: 'inj',   L: 1, v: '--c-sys' },
    rule:    { lk: 'b.c04.kind.rule',    lane: 'inj',   L: 1, v: '--c-mem' },
    skill:   { lk: 'b.c04.kind.skill',   lane: 'inj',   L: 1, v: '--c-skill' },
    mem:     { lk: 'b.c04.kind.mem',     lane: 'inj',   L: 1, v: '--c-unacc' },
    backoff: { lk: 'b.c04.kind.backoff', lane: 'model', L: 2, v: '--lv4' },
    ttft:    { lk: 'b.c04.kind.ttft',    lane: 'model', L: 2, v: '--t3' },
    think:   { lk: 'b.c04.kind.think',   lane: 'model', L: 3, v: '--lv1', hf: 1 },
    text:    { lk: 'b.c04.kind.text',    lane: 'model', L: 4, v: '--lv1' },
    safeL:   { lk: 'b.c04.kind.safeL',   lane: 'tool',  L: 5, v: '--ok' },
    safeC:   { lk: 'b.c04.kind.safeC',   lane: 'tool',  L: 5, v: '--lv3' },
    exec:    { lk: 'b.c04.kind.exec',    lane: 'tool',  L: 6, v: '--c-stool' },
    sub:     { lk: 'b.c04.kind.sub',     lane: 'sub',   L: 7, v: '--c-mcp' },
    bg:      { lk: 'b.c04.kind.bg',      lane: 'sub',   L: 7, v: '--c-skill' }
  };
  const C04_LAYERS = [
    { n: 1, lk: 'b.c04.layer.1', sk: 'b.c04.layer.1s', v: '--c-sys',   d: 'UserPromptSubmit / PostToolUse 钩子、规则、Skill 与记忆在发请求前被暗装进上下文' },
    { n: 2, lk: 'b.c04.layer.2', sk: 'b.c04.layer.2s', v: '--t3',      d: '整包上传上下文、缓存匹配、排队与 429 限流退避，直到首个 token 到达' },
    { n: 3, lk: 'b.c04.layer.3', sk: 'b.c04.layer.3s', v: '--lv1', hf: 1, d: '模型原生思考 token 流，客户端只显示“正在思考”' },
    { n: 4, lk: 'b.c04.layer.4', sk: 'b.c04.layer.4s', v: '--lv1',     d: '正文 token 流与 tool_use 调用决策' },
    { n: 5, lk: 'b.c04.layer.5', sk: 'b.c04.layer.5s', v: '--lv3',     d: '先走本地白名单 agy_tool_safety，未命中再升级云端串行审查 sir_flash_lite' },
    { n: 6, lk: 'b.c04.layer.6', sk: 'b.c04.layer.6s', v: '--c-stool', d: '工具真实执行与回包写回上下文' },
    { n: 7, lk: 'b.c04.layer.7', sk: 'b.c04.layer.7s', v: '--c-mcp',   d: '与主循环并行的子代理与后台命令' }
  ];
  const C04_LOCAL_TOOLS = new Set(['read_file', 'view_file', 'grep_search', 'search_files', 'find_by_name', 'list_dir']);
  const C04_IC = {
    fold: '<svg viewBox="0 0 16 16"><path d="M5.5 2.5 8 5l2.5-2.5M5.5 13.5 8 11l2.5 2.5M3 8h10"/></svg>',
    unfold: '<svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg>',
    fs: '<svg viewBox="0 0 16 16"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/></svg>',
    fsx: '<svg viewBox="0 0 16 16"><path d="M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5"/></svg>',
    zoom: '<svg viewBox="0 0 12 12"><circle cx="5" cy="5" r="3.6"/><path d="M7.7 7.7 10.6 10.6M3.4 5h3.2M5 3.4v3.2"/></svg>',
    unzoom: '<svg viewBox="0 0 12 12"><circle cx="5" cy="5" r="3.6"/><path d="M7.7 7.7 10.6 10.6M3.4 5h3.2"/></svg>',
    search: '<svg viewBox="0 0 12 12"><circle cx="5" cy="5" r="3.6"/><path d="M7.7 7.7 10.6 10.6"/></svg>',
    x: '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-linecap="round"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5"/></svg>',
    chev: '<svg viewBox="0 0 10 10"><path d="M3.5 2 6.5 5 3.5 8"/></svg>'
  };

  function adaptCard04Data(data) {
    if (data && Array.isArray(data.segs)) {
      const segs = data.segs.map((s, idx) => {
        const k = C04_KINDS[s.kind] ? s.kind : 'exec';
        return Object.assign({}, s, {
          id: s.id != null ? s.id : idx + 1,
          kind: k,
          lane: s.lane || C04_KINDS[k].lane,
          L: s.L || C04_KINDS[k].L,
          s: Math.round(Number(s.s) || 0),
          d: Math.max(1, Math.round(Number(s.d) || 1))
        });
      });
      const now = Number(data.now) || (segs.length ? Math.max(...segs.map((s) => s.s + s.d)) : 0);
      const liveSeg = data.lv && data.lv.seg ? data.lv.seg : (segs.find((s) => s.live) || null);
      const S = Object.assign({ turn: 1, status: liveSeg ? 'live' : (segs.length ? 'ready' : 'idle') }, data.S || {});
      return { segs, now, lv: liveSeg ? { seg: liveSeg } : null, S, modelMain: data.modelMain || 'gemini-3.1-pro-high', spanSec: resolveLedgerSpanSec(data) };
    }

    const asc = Array.isArray(data && data.asc) && data.asc.length
      ? data.asc.slice()
      : (Array.isArray(data && data.requests) ? data.requests.slice().reverse() : []);
    const rawSteps = Array.isArray(data && data.steps) ? data.steps.slice() : [];
    const injItems = Array.isArray(data && data.contextStructure && data.contextStructure.injectedItems)
      ? data.contextStructure.injectedItems
      : [];
    const segs = [];
    let id = 0;
    const add = (kind, s, d, o) => {
      const k = C04_KINDS[kind] ? kind : 'exec';
      const seg = Object.assign({}, o || {}, {
        id: ++id,
        kind: k,
        lane: C04_KINDS[k].lane,
        L: C04_KINDS[k].L,
        s: Math.max(0, Math.round(s)),
        d: Math.max(1, Math.round(d))
      });
      segs.push(seg);
      return seg;
    };

    if (!asc.length && !rawSteps.length) {
      return { segs: [], now: 0, lv: null, S: { turn: 1, status: 'idle' }, modelMain: '—', spanSec: 90 };
    }

    let t = 0;
    const byCat = { rule: [], skill: [], hook: [], mem: [] };
    injItems.forEach((it) => {
      const cat = String(it.category || it.kind || '').toLowerCase();
      if (cat.includes('skill')) byCat.skill.push(it);
      else if (cat.includes('rule')) byCat.rule.push(it);
      else if (cat.includes('mem')) byCat.mem.push(it);
      else byCat.hook.push(it);
    });
    const addInjGroup = (kind, arr, label) => {
      if (!arr.length) return;
      const tok = sum(arr.map((x) => Math.max(0, Number(x.tokens || 0))));
      const dur = kind === 'hook' ? 28 : (kind === 'skill' ? 12 : 8);
      add(kind, t, dur, { g: 0, name: `${label} · ${arr.length} 项`, tok });
      t += dur + 8;
    };
    addInjGroup('hook', byCat.hook, '钩子与工具定义');
    addInjGroup('rule', byCat.rule, '规则暗装');
    addInjGroup('skill', byCat.skill, 'Skill 暗装');
    addInjGroup('mem', byCat.mem, '记忆文件');
    if (t > 0) t += 30;

    const stepsByReq = new Map();
    const unlinkedSteps = [];
    rawSteps.forEach((st) => {
      if (!st || st.lane === 'model') return;
      if (st.reqNum != null) {
        if (!stepsByReq.has(st.reqNum)) stepsByReq.set(st.reqNum, []);
        stepsByReq.get(st.reqNum).push(st);
      } else {
        unlinkedSteps.push(st);
      }
    });

    const latestModel = (asc.length && (asc[asc.length - 1].model || asc[asc.length - 1].modelShort)) || 'gemini-3.1-pro-high';
    const maxTurn = Math.max(1, ...asc.map((r) => Number(r.turnIndex || 1)));
    let hasWarn = false;

    const targetReqs = asc.length > 24 ? asc.slice(-24) : asc;
    targetReqs.forEach((r, idx) => {
      const g = idx + 1;
      const reqSteps = (stepsByReq.get(r.n) || []).slice().sort((a, b) => (a.startMs || 0) - (b.startMs || 0));
      const parSteps = reqSteps.filter((st) => st.lane === 'subagent' || st.lane === 'background');
      const toolSteps = reqSteps.filter((st) => st.lane !== 'subagent' && st.lane !== 'background');

      parSteps.forEach((ps, pi) => {
        const pd = Math.max(200, Math.round((Number(ps.durationSec) || 1.2) * 1000));
        add(ps.lane === 'subagent' ? 'sub' : 'bg', t + 40 + pi * 80, pd, {
          g,
          par: 1,
          name: ps.summary || ps.opName || (ps.lane === 'subagent' ? '子代理任务' : '后台任务'),
          model: r.agentName && r.agentName !== 'main' ? r.agentName : r.model,
          tok: Number(ps.tokens || 0) || undefined,
          live: Boolean(ps.isRunning)
        });
      });

      if (r.retryCount > 0) {
        hasWarn = true;
        for (let rk = 0; rk < Math.min(3, r.retryCount); rk++) {
          const bd = 2000 * Math.pow(2, rk);
          add('backoff', t, bd, {
            g,
            name: `HTTP 429 限流退避 · 第 ${rk + 1} 次`,
            note: r.retryReason || `指数退避 ${2 * Math.pow(2, rk)}s 后重试`
          });
          t += bd + 20;
        }
      }

      const ttftMs = Math.max(80, Math.round((Number(r.ttftSec) || 0.8) * 1000));
      const rawFresh = Math.max(0, Number(r.freshInputTokens ?? r.fresh ?? r.neu ?? r.newInputTokens ?? 0));
      const cacheRead = Math.max(0, Number(r.cacheReadTokens ?? r.cache ?? r.read ?? 0));
      const cacheWrite = Math.max(0, Number(r.cacheWriteTokens ?? r.wr ?? r.unc ?? r.cacheCreationInputTokens ?? 0));
      const fresh = r.freshInputIncludesCacheWrite ? Math.max(0, rawFresh - cacheWrite) : rawFresh;
      const totalInput = fresh + cacheRead + cacheWrite;
      const explicitCtx = Number(r.contextTokens ?? r.ctx ?? r.inp ?? 0);
      const ttftCtx = explicitCtx > 0 ? explicitCtx : totalInput;
      const hitRatio = r.cacheHitPct != null
        ? clamp(Number(r.cacheHitPct) / 100, 0, 1)
        : (r.hit != null
          ? clamp(Number(r.hit) > 1 ? Number(r.hit) / 100 : Number(r.hit), 0, 1)
          : (totalInput > 0 ? clamp(cacheRead / totalInput, 0, 1) : 0.85));
      if (ttftMs > 3000 || hitRatio < 0.5) hasWarn = true;
      add('ttft', t, ttftMs, {
        g,
        name: hitRatio < 0.5 ? 'TTFT 首包等待 · 缓存失效' : 'TTFT 首包等待',
        ctx: ttftCtx,
        hit: hitRatio,
        model: r.model
      });
      t += ttftMs + 16;

      const modelMs = Math.max(220, Math.round((Number(r.modelDurationSec) || 1.6) * 1000));
      const genMs = Math.max(120, modelMs - ttftMs);
      const outTok = Math.max(0, Number(r.outputTokens || 0));
      const thinkTok = Math.max(0, Number(r.thinkingTokens || 0));
      const regTok = Math.max(0, Number(r.regularOutputTokens ?? (outTok - thinkTok)));
      const thinkRatio = outTok > 0 ? clamp(thinkTok / outTok, 0, 0.85) : 0;
      const thinkMs = thinkTok > 0 ? Math.max(100, Math.round(genMs * Math.max(0.2, thinkRatio))) : 0;
      const textMs = Math.max(90, genMs - thinkMs);

      if (thinkMs > 0) {
        add('think', t, thinkMs, { g, name: '原生思考流', tok: thinkTok, model: r.model });
        t += thinkMs + 14;
      }
      const primaryTool = toolSteps[0] ? (toolSteps[0].opName || 'tool') : '';
      add('text', t, textMs, {
        g,
        name: primaryTool ? `正文流 · tool_use ${primaryTool}` : '正文流 · 最终回复',
        tok: regTok || outTok,
        tool: primaryTool || undefined,
        model: r.model,
        live: Boolean(r.isStreaming && !toolSteps.length)
      });
      t += textMs + 16;

      toolSteps.forEach((ts) => {
        const op = String(ts.opName || ts.lane || 'tool');
        const isLocal = C04_LOCAL_TOOLS.has(op.toLowerCase());
        add('safeL', t, 7, { g, name: 'agy_tool_safety 本地白名单', tool: op, hitL: isLocal });
        t += 12;
        if (!isLocal && Number(ts.durationSec || 0) >= 0.6) {
          add('safeC', t, 280, { g, name: 'sir_flash_lite 云端串行审查', tool: op });
          t += 295;
        }
        const exMs = Math.max(30, Math.round((Number(ts.durationSec) || 0.25) * 1000));
        if (exMs > 3000) hasWarn = true;
        add('exec', t, exMs, {
          g,
          name: ts.summary ? `${op} · ${ts.summary}` : op,
          tool: op,
          tok: Number(ts.tokens || 0) || undefined,
          live: Boolean(ts.isRunning)
        });
        t += exMs + 24;
      });
      t += 48;
    });

    if (!targetReqs.length && unlinkedSteps.length) {
      unlinkedSteps.slice(-24).forEach((ts, idx) => {
        const exMs = Math.max(40, Math.round((Number(ts.durationSec) || 0.3) * 1000));
        const op = String(ts.opName || ts.lane || 'tool');
        add(ts.lane === 'subagent' ? 'sub' : (ts.lane === 'background' ? 'bg' : 'exec'), t, exMs, {
          g: idx + 1,
          name: ts.summary ? `${op} · ${ts.summary}` : op,
          tool: op,
          par: ts.lane === 'subagent' || ts.lane === 'background' ? 1 : 0,
          live: Boolean(ts.isRunning)
        });
        t += exMs + 24;
      });
    }

    segs.sort((a, b) => a.s - b.s || a.id - b.id);
    const now = segs.length ? Math.max(...segs.map((s) => s.s + s.d)) : 0;
    const liveSeg = segs.find((s) => s.live) || (data && data.isLiveStreaming && segs.length ? segs[segs.length - 1] : null);
    if (liveSeg && data && data.isLiveStreaming) liveSeg.live = true;
    return {
      segs,
      now,
      lv: liveSeg ? { seg: liveSeg } : null,
      S: {
        turn: maxTurn,
        status: liveSeg ? 'live' : (hasWarn ? 'warn' : (segs.length ? 'ready' : 'idle')),
        live: Boolean(liveSeg)
      },
      modelMain: latestModel,
      spanSec: resolveLedgerSpanSec(data)
    };
  }

  function c04Tk(v) {
    const a = Math.abs(Number(v) || 0);
    return a >= 1e6 ? (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M'
      : a >= 1e3 ? (v / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K'
      : String(Math.round(v || 0));
  }
  function c04Fd(ms) { return ms < 1000 ? Math.round(ms) + 'ms' : ms < 10000 ? (ms / 1000).toFixed(2) + 's' : (ms / 1000).toFixed(1) + 's'; }
  function c04FdS(ms) { return ms < 1000 ? Math.round(ms) + 'ms' : (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + 's'; }
  function c04Fo(ms) { return '+' + (ms / 1000).toFixed(2) + 's'; }
  function c04Fb(b) { return b >= 1024 ? (b / 1024).toFixed(1) + 'KB' : Math.round(b) + 'B'; }
  function c04PctS(v) { return (v * 100).toFixed(v >= 0.1 ? 0 : 1).replace(/\.0$/, '') + '%'; }
  function c04Tag(l, c) { return c ? `<span class="tg" style="--c:var(${c})">${l}</span>` : `<span class="tg q">${l}</span>`; }
  function c04SlowSeg(s) {
    return (s.kind === 'safeC' && s.d > 2000) || (s.kind === 'ttft' && s.d > 3000) || s.kind === 'backoff' || (s.kind === 'exec' && s.d > 3000);
  }
  function c04RgbOf(hex) {
    const h = String(hex || '#338CED').replace('#', '');
    if (h.length !== 3 && h.length !== 6) return [51, 140, 237];
    const v = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function c04Lum(hex) {
    const [r, g, b] = c04RgbOf(hex).map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function mountCard04(container, liveData, options) {
    if (!container) return null;
    const { data, opts } = unpackInput(liveData, options);
    if (container._agpB04) {
      container._agpB04.update(liveData, options);
      return container._agpB04;
    }

    const tFn = (k, fb, vars) => tx(k, fb, vars, inst.opts);
    const sz = measureContainer(container, opts, 960, 380);
    const initState = opts.initialState || {};
    const inst = {
      el: container,
      opts,
      D: adaptCard04Data(data),
      th: detectTheme(container, opts),
      w: sz.w,
      h: sz.h,
      tier: null,
      st: {
        view: initState.view || 'lanes',
        layer: initState.layer || null,
        range: initState.range || null,
        zoom: initState.zoom || null,
        sel: initState.sel != null ? initState.sel : null,
        q: initState.q || '',
        open: null,
        hov: null,
        brush: null,
        scrollSel: false
      },
      pg: null,
      bg: null,
      pill: null,
      raf: 0,
      snap: null,
      fade: null,
      al: new Map(),
      lp: 0,
      hz: null,
      ptr: false,
      zoomAnim: null,
      tipEl: createTipEl('agp-b-tip-04', container),
      ro: null,
      destroyed: false
    };

    const segs = () => inst.D.segs;
    const segById = (id) => inst.D.segs.find((s) => s.id === id) || null;
    const liveSeg = () => (inst.D.lv ? inst.D.lv.seg : null);
    const wall = () => inst.D.now || 0;
    const calls = () => (segs().length ? Math.max(0, ...segs().map((s) => s.g || 0)) : 0);
    const kv = (s) => (C04_KINDS[s.kind] ? C04_KINDS[s.kind].v : '--c-stool');
    const hfC = (s) => (C04_KINDS[s.kind] && C04_KINDS[s.kind].hf ? 'hf' : '');
    const kindLabel = (k) => (C04_KINDS[k] ? tFn(C04_KINDS[k].lk, k) : k);
    const layerLabel = (n) => tFn(C04_LAYERS[n - 1].lk, 'L' + n);
    const layerShort = (n) => tFn(C04_LAYERS[n - 1].sk, 'L' + n);
    const laneLabel = (ln, mode) => tFn(mode === 'l' ? ln.lk : mode === 'm' ? ln.mk : ln.sk, ln.k);
    const dotCls = () => {
      const s = inst.D.S.status;
      return inst.D.lv ? 'live' : s === 'warn' ? 'warn' : s === 'idle' && !segs().length ? 'idle' : '';
    };
    const matchQ = (s) => {
      if (!inst.st.q) return true;
      const q = inst.st.q.toLowerCase();
      return (`${s.name || ''} ${kindLabel(s.kind)} ${s.tool || ''} L${s.L}`).toLowerCase().includes(q);
    };
    const inRange = (s) => !inst.st.range || inst.st.range.ids.includes(s.id);
    const rowOk = (s) => inRange(s) && matchQ(s) && (!inst.st.layer || s.L === inst.st.layer);
    const showChips = (t) => (t === 'L' || t === 'XL' || t === 'FS') && inst.st.view !== 'kernel' && segs().length > 0;

    function layerStats() {
      const W = wall() || 1;
      return C04_LAYERS.map((Ly) => {
        const ss = segs().filter((s) => s.L === Ly.n);
        const tot = sum(ss.map((s) => s.d));
        return Object.assign({}, Ly, { l: layerLabel(Ly.n), s: layerShort(Ly.n), tot, cnt: ss.length, share: tot / W, ss });
      });
    }
    function stallOf() {
      const W = wall() || 1;
      const by = (k) => sum(segs().filter((s) => s.kind === k).map((s) => s.d));
      const cand = [
        ['safeC', tFn('b.c04.kind.safeC', '云端审查').replace('串行', '')],
        ['ttft', '首包等待'],
        ['backoff', tFn('b.c04.kind.backoff', '限流退避')]
      ].map(([k, l]) => ({ k, l, v: by(k), share: by(k) / W })).sort((a, b) => b.v - a.v);
      return cand[0].v ? cand[0] : null;
    }

    const VIEWS = [
      ['lanes', 'b.c04.view.lanes', 'b.c04.view.lanesShort', '时间泳道：四泳道毫秒级甘特'],
      ['kernel', 'b.c04.view.kernel', 'b.c04.view.kernelShort', '内核透视：7 层状态机逐层耗时与当前卡点'],
      ['tree', 'b.c04.view.tree', 'b.c04.view.treeShort', '调用树：按步骤展开每个阶段']
    ];

    function headHTML(t) {
      const w = inst.w, short = w < 560;
      let lk = '', zc = '';
      if (inst.st.range || inst.st.layer) {
        const Ly = inst.st.layer ? C04_LAYERS[inst.st.layer - 1] : null;
        const dot = Ly ? `<i style="--c:var(${Ly.v})"></i>` : '';
        const n = inst.st.range ? inst.st.range.ids.length : 0;
        const span = inst.st.range ? inst.st.range.t1 - inst.st.range.t0 : 0;
        let body;
        if (inst.st.range && Ly) body = w >= 520 ? `已选 ${n} 段 · L${Ly.n} ${layerShort(Ly.n)}` : w < 372 ? '2' : '已筛 2 项';
        else if (inst.st.range) body = w >= 520 ? `已选 ${n} 段 · ${c04FdS(span)}` : w < 372 ? `${n}` : `${n} 段`;
        else body = w < 372 ? dot : `${dot}L${Ly.n} ${layerShort(Ly.n)}`;
        lk = `<button class="lk" data-a="clr" aria-label="${esc(tFn('b.common.clearFilter', '清除筛选'))}" title="${esc(tFn('b.common.clearFilter', '清除筛选'))}">${body}${w >= 640 ? `<span>· ${esc(tFn('b.common.clear', '清除'))}</span>` : ''}<em>×</em></button>`;
      }
      if (inst.st.view === 'lanes') {
        if (inst.st.zoom) {
          zc = `<button class="zc" data-a="unzoom" aria-label="${esc(tFn('b.common.unzoom', '复原全程'))}" title="${esc(tFn('b.common.unzoom', '复原全程'))}">${C04_IC.unzoom}${w >= 560 ? esc(tFn('b.common.unzoom', '复原全程')) : ''}</button>`;
        } else if (inst.st.range) {
          zc = `<button class="zc" data-a="zoom" aria-label="${esc(tFn('b.common.zoom', '缩放到区间'))}" title="${esc(tFn('b.common.zoom', '缩放到区间'))}">${C04_IC.zoom}${w >= 560 ? esc(tFn('b.common.zoom', '缩放到区间')) : ''}</button>`;
        }
      }
      const vw = `<div class="vw" role="group" aria-label="视图切换"><span class="vw-ind" aria-hidden="true"></span>` +
        VIEWS.map(([k, lk2, sk2, d]) => `<button data-vw="${k}" aria-pressed="${inst.st.view === k}" title="${esc(d)}">${esc(short ? tFn(sk2, k) : tFn(lk2, k))}</button>`).join('') + `</div>`;
      const hideTier = w < 560 && (lk || zc);
      return `<div class="hd"><span class="st"><i class="dot ${dotCls()}"></i>${esc(tFn('b.c04.title', '执行轨迹'))}</span>${hideTier ? '' : `<span class="tier">${t}</span>`}${vw}<span class="sp-f"></span>${zc}${lk}` +
        `<button class="ib" data-a="fold" aria-label="${esc(tFn('b.common.fold', '折叠为摘要条'))}" title="${esc(tFn('b.common.fold', '折叠为摘要条'))}">${C04_IC.fold}</button>` +
        `<button class="ib" data-a="fs" aria-label="${esc(t === 'FS' ? tFn('b.common.unfsDeep', '退出全屏深潜') : tFn('b.common.fsDeep', '全屏深潜'))}" title="${esc(t === 'FS' ? tFn('b.common.unfsDeep', '退出全屏深潜') : tFn('b.common.fsDeep', '全屏深潜'))}">${t === 'FS' ? C04_IC.fsx : C04_IC.fs}</button></div>`;
    }

    function liveLabel(s, w) {
      const el = c04Fd(s.d), W = w >= 560, M = w >= 400;
      switch (s.kind) {
        case 'safeC': return W ? `PreToolUse 云端安全审查 <b>sir_flash_lite</b> · ${esc(s.tool || '')} · 已等待 <b>${el}</b>` : M ? `云端审查 <b>sir_flash_lite</b> · 已等待 <b>${el}</b>` : `云端审查 · 已等待 <b>${el}</b>`;
        case 'ttft': return W ? `装填上下文 <b>${c04Tk(s.ctx)}</b> · 缓存命中 ${c04PctS(s.hit || 0)} · 等待首字 TTFT · 已等待 <b>${el}</b>` : M ? `装填 ${c04Tk(s.ctx)} · 等待首字 · <b>${el}</b>` : `等待首字 · <b>${el}</b>`;
        case 'think': return `原生思考流 · 已吐 <b>${Math.round(s.d * 0.26)}</b> tok · ${el}`;
        case 'text': return W ? `正文流 · 正在生成 tool_use <b>${esc(s.tool || '')}</b> · ${el}` : `正文流 · ${el}`;
        case 'safeL': return W ? `PreToolUse 本地白名单 <b>agy_tool_safety</b> · ${el}` : `本地白名单 · ${el}`;
        case 'exec': return W ? `工具执行 <b>${esc(s.name)}</b> · 已运行 <b>${el}</b>` : `执行 ${esc(s.tool || '')} · <b>${el}</b>`;
        case 'hook': return `PostToolUse 钩子注入 · ${el}`;
        case 'backoff': return `HTTP 429 限流退避 · 已等待 <b>${el}</b>`;
        default: return `${esc(kindLabel(s.kind))} · ${el}`;
      }
    }

    function xrHTML() {
      const w = inst.w, P = segs(), L = liveSeg(), turn = inst.D.S.turn || 1;
      if (!P.length) return `<div class="xr"><i class="pz id"></i><span class="xr-m">${esc(tFn('b.c04.idle', '空闲 · 等待首条提示词'))}</span><span class="xr-r">${esc(tFn('b.c04.turnN', '第 {n} 轮', { n: turn }))}</span></div>`;
      if (L) {
        const Ly = C04_LAYERS[L.L - 1];
        return `<div class="xr" data-live="1"><i class="pz"></i><span class="ly" style="--c:var(${Ly.v})">L${L.L}</span><span class="xr-m">${liveLabel(L, w)}</span><span class="xr-r">${w >= 400 ? '本轮 ' : ''}${c04FdS(wall())}</span></div>`;
      }
      const st = stallOf(), hot = st && st.share > 0.25;
      return `<div class="xr"><i class="pz ${hot ? 'wa' : 'ok'}"></i><span class="xr-m">${w >= 400 ? `${esc(tFn('b.c04.turnN', '第 {n} 轮', { n: turn }))} · ` : ''}<b>${c04FdS(wall())}</b> · ${esc(tFn('b.c04.segsCount', '{n} 段', { n: P.length }))}${st ? ` · ${esc(tFn('b.c04.stall', '卡点'))} <b class="${hot ? 'wa' : ''}">${esc(st.l)} ${c04PctS(st.share)}</b>` : ''}</span><span class="xr-r">${w >= 560 ? esc(tFn('b.c04.callsCount', '{n} 次模型调用', { n: calls() })) : ''}</span></div>`;
    }

    function chipsHTML() {
      return `<div class="lg${inst.st.layer ? ' lock' : ''}" role="group" aria-label="7 层内核筛选">` + layerStats().map((Ly) =>
        `<button class="lgi" data-ly="${Ly.n}" aria-pressed="${inst.st.layer === Ly.n}" title="只看 L${Ly.n} ${esc(Ly.l)}"><i class="${Ly.hf ? 'hf' : ''}" style="--c:var(${Ly.v})"></i>L${Ly.n} ${esc(Ly.s)}${Ly.cnt ? `<b>${c04FdS(Ly.tot)}</b>` : ''}</button>`
      ).join('') + `</div>`;
    }

    function mainH(t) {
      if (t !== 'XL' && t !== 'FS') return 0;
      const rest = inst.h - 2 - 32 - 23 - (showChips(t) ? 24 : 0);
      return t === 'FS' ? round(clamp(rest * 0.45, 190, 250)) : round(clamp(rest * 0.47, 118, 160));
    }

    function kernelHTML(avail) {
      const S = layerStats(), L = liveSeg(), w = inst.w, wide = w >= 560, chain = avail >= 196;
      const mx = Math.max(...S.map((x) => x.share), 0.0001);
      const st = stallOf(), hotN = !L && st && st.share > 0.2 ? (st.k === 'safeC' ? 5 : 2) : 0;
      const rowH = clamp(Math.floor((avail - 14 - (chain ? 26 : 0)) / 7) - 2, 15, 24);
      const knW = w < 372 ? 100 : w < 560 ? 118 : 132;
      const det = (Ly) => {
        const ss = Ly.ss, tok = sum(ss.map((s) => s.tok || 0));
        if (Ly.n === 1) return `${ss.length} 次注入 · +${c04Tk(tok)} tok`;
        if (Ly.n === 2) {
          const tt = ss.filter((s) => s.kind === 'ttft'), nb = ss.filter((s) => s.kind === 'backoff').length, ms = tt.filter((s) => (s.hit ?? 1) < 0.5).length;
          return `首包均值 ${c04Fd(sum(tt.map((s) => s.d)) / Math.max(1, tt.length))}${nb ? ` · 退避 ${nb} 次` : ''}${ms ? ` · 断缓 ${ms}` : ''}`;
        }
        if (Ly.n === 3) return `${c04Tk(tok)} tok 思考`;
        if (Ly.n === 4) return `${c04Tk(tok)} tok · ${ss.filter((s) => s.tool).length} 次工具决策`;
        if (Ly.n === 5) {
          const l = ss.filter((s) => s.kind === 'safeL'), cc = ss.filter((s) => s.kind === 'safeC');
          return `本地 ${l.length}×${round(sum(l.map((s) => s.d)) / Math.max(1, l.length))}ms · 云端 ${cc.length}×${c04Fd(sum(cc.map((s) => s.d)) / Math.max(1, cc.length))}`;
        }
        if (Ly.n === 6) return `${ss.length} 次 · 回包 ${c04Fb(sum(ss.map((s) => s.outB || 0)))}`;
        return `并行 ${ss.length} 个${ss.some((s) => s.live) ? ' · ' + tFn('b.c04.running', '运行中') : ''}`;
      };
      const ch = chain ? `<div class="kc" aria-label="7 层内核状态机">` + S.map((Ly, i) =>
        `${i ? '<em></em>' : ''}<span class="${L && L.L === Ly.n ? 'on' : Ly.n === hotN ? 'hot' : Ly.cnt ? 'dn' : ''}" title="L${Ly.n} ${esc(Ly.l)}：${esc(Ly.d)}">L${Ly.n}${w >= 400 ? ' ' + esc(Ly.s) : ''}</span>`
      ).join('') + `</div>` : '';
      const rows = S.map((Ly) => {
        const now = L && L.L === Ly.n, hot = Ly.n === hotN;
        return `<button class="kr${wide ? ' w' : ''}${now ? ' now' : ''}${hot ? ' hot' : ''}" data-ly="${Ly.n}" aria-pressed="${inst.st.layer === Ly.n}" title="L${Ly.n} ${esc(Ly.l)}：${esc(Ly.d)}">` +
          `<span class="kl" style="--c:var(${Ly.v})">L${Ly.n}</span><span class="kn-n">${esc(Ly.l)}</span><span class="kt"><i class="${Ly.hf ? 'hf' : ''}" style="width:${Math.max(Ly.cnt ? 2 : 0, Ly.share / mx * 100).toFixed(1)}%;--c:var(${Ly.v})"></i></span>` +
          `${wide ? `<span class="kx">${Ly.cnt ? esc(det(Ly)) : esc(tFn('b.c04.untriggered', '本轮未触发'))}</span>` : ''}<b>${Ly.cnt ? c04FdS(Ly.tot) : '—'}</b><span class="kp">${now ? esc(tFn('b.c04.now', '现在')) : Ly.cnt ? c04PctS(Ly.share) : ''}</span></button>`;
      }).join('');
      return `<div class="kn" style="--kr-h:${rowH}px;--kn-w:${knW}px">${ch}<div class="krs${inst.st.layer ? ' lock' : ''}" role="group" aria-label="7 层内核逐层耗时">${rows}</div></div>`;
    }

    function defaultOpen() {
      const s = inst.st.sel != null ? segById(inst.st.sel) : null, L = liveSeg();
      return new Set([s ? s.g : L ? L.g : calls()]);
    }

    function treeHTML() {
      if (!inst.st.open) inst.st.open = defaultOpen();
      const W = wall() || 1, w = inst.w, tbw = w < 372 ? 54 : w < 560 ? 78 : w < 900 ? 150 : 220;
      const pos = (s, e) => `left:${(s / W * 100).toFixed(2)}%;width:max(2px,${((e - s) / W * 100).toFixed(2)}%)`;
      let h = `<div class="tn root"><span></span><span class="nm"><span>${esc(tFn('b.c04.turnN', '第 {n} 轮', { n: inst.D.S.turn || 1 }))} · 用户提示词</span><small>${calls()} 步 · ${segs().length} 段</small></span><span class="tb2"><i style="left:0;width:100%;--c:var(--t3)"></i></span><b>${c04FdS(W)}</b></div>`;
      for (let g = 0; g <= calls(); g++) {
        const all = segs().filter((s) => s.g === g);
        if (!all.length) continue;
        const main = all.filter((s) => !s.par), base = main.length ? main : all;
        const s0 = Math.min(...base.map((s) => s.s)), e0 = Math.max(...base.map((s) => s.s + s.d)), dur = e0 - s0;
        const tool = main.find((s) => s.kind === 'exec');
        const nm = g === 0 ? '装填 · 暗装注入' : `S${g} · ${tool ? tool.tool : main.some((s) => s.kind === 'text') ? '最终回复' : '进行中'}`;
        const open = inst.st.open.has(g), slowG = main.some(c04SlowSeg), dimG = !all.some(rowOk);
        h += `<div class="tn g${dimG ? ' dim' : ''}" data-g="${g}"><button class="tw" data-tg="${g}" aria-expanded="${open}">${C04_IC.chev}</button>` +
          `<span class="nm"><span>${esc(nm)}</span>${main.some((s) => s.live) ? `<small style="color:var(--live)">${esc(tFn('b.c04.running', '运行中'))}</small>` : slowG ? `<small class="wa">${esc(tFn('b.c04.slow', '慢'))}</small>` : ''}</span>` +
          `<span class="tb2"><i style="${pos(s0, e0)};--c:var(--t2)"></i></span><b class="${slowG ? 'wa' : ''}">${c04FdS(dur)}</b></div>`;
        if (open) {
          all.forEach((s) => {
            h += `<div class="tn c${inst.st.sel === s.id ? ' sel' : ''}${rowOk(s) ? '' : ' dim'}" data-sid="${s.id}" tabindex="0" role="button" aria-pressed="${inst.st.sel === s.id}" style="--ind:16px">` +
              `<span></span><span class="nm"><i class="${hfC(s)}" style="--c:var(${kv(s)})"></i><span>${esc(s.name)}</span>${s.par ? `<span class="pr">${esc(tFn('b.c04.parallel', '并行'))}</span>` : ''}</span>` +
              `<span class="tb2"><i style="${pos(s.s, s.s + s.d)};--c:var(${kv(s)})"></i></span><b class="${c04SlowSeg(s) ? 'wa' : ''}">${c04Fd(s.d)}${s.live ? '…' : ''}</b></div>`;
          });
        }
      }
      return `<div class="tv" style="--tb-w:${tbw}px" role="tree" aria-label="${esc(tFn('b.c04.view.tree', '调用树'))}">${h}</div>`;
    }

    function mainHTML(t) {
      const fh = mainH(t), st = fh ? ` style="height:${fh}px"` : '', P = segs();
      const emp = P.length ? '' : `<div class="emp-o"><b>${esc(tFn('b.c04.emptyTitle', '新会话还没有执行记录'))}</b><p>${esc(tFn('b.c04.emptyDesc', '发送首条提示词后，这里按毫秒绘制四条泳道.'))}</p></div>`;
      let body = '';
      if (inst.st.view === 'lanes') body = `<canvas data-fsp-v="trace" data-tr="1"${inst.ptr ? ' class="pf"' : ''} tabindex="0" aria-label="执行轨迹时间泳道"></canvas>`;
      else if (P.length && inst.st.view === 'kernel') body = kernelHTML(fh || (inst.h - 2 - 32 - 23));
      else if (P.length) body = treeHTML();
      return `<div class="tr-w${fh ? ' fix' : ''}"${st}>${body}${emp}</div>`;
    }

    function hasTextSel04() {
      try {
        const s = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null;
        return Boolean(s && !s.isCollapsed && String(s).trim().length > 0);
      } catch (_) {
        return false;
      }
    }

    function notifySel04() {
      if (inst.opts.hostManaged && typeof inst.opts.onFilterChange === 'function' && inst.st.sel == null) {
        inst.opts.onFilterChange({ sel: null });
      }
    }

    function focusSeg() {
      const s = inst.st.sel != null ? segById(inst.st.sel) : null;
      if (s) return { s, auto: '' };
      if (inst.st.rangeInspect && inst.st.range && Array.isArray(inst.st.range.ids) && inst.st.range.ids.length) {
        const idSet = new Set(inst.st.range.ids);
        const ranged = segs().filter((x) => idSet.has(x.id));
        if (ranged.length) {
          return { s: ranged.reduce((a, b) => (b.kind !== 'text' && b.d > a.d ? b : a), ranged[0]), auto: '' };
        }
      }
      return { s: null, auto: '' };
    }
    function sizeCell(s) {
      if (s.kind === 'ttft') return `${c04Tk(s.ctx)} · ${c04PctS(s.hit || 0)}`;
      if (s.outB && s.inB) return `${c04Fb(s.inB)} → ${c04Fb(s.outB)}`;
      if (s.tok) return `+${c04Tk(s.tok)} tok`;
      if (s.outB) return c04Fb(s.outB);
      return '<span class="mu">—</span>';
    }
    function attribution(s, gs) {
      const tot = sum(gs.map((x) => x.d)) || 1;
      if (s.par) return { hot: false, h: `${s.kind === 'sub' ? '子代理' : '后台任务'} <b>${esc(s.name)}</b> 与主循环并行运行 ${c04Fd(s.d)}${s.live ? '，仍在运行' : ''}，不阻塞主代理的模型调用.` };
      if (s.g === 0) return { hot: false, h: `发请求前共暗装 <b>+${c04Tk(sum(gs.map((x) => x.tok || 0)))} tok</b>，耗时只有 ${c04Fd(tot)}，但这些 token 会随每一步整包重新上传.` };
      if (tot < 1200) return { hot: false, h: `本步 ${c04Fd(tot)} 内完成，没有明显卡点.` };
      const by = (k) => sum(gs.filter((x) => x.kind === k).map((x) => x.d));
      const cand = ['safeC', 'ttft', 'backoff', 'exec', 'think'].map((k) => ({ k, v: by(k) })).sort((a, b) => b.v - a.v)[0];
      const p = c04PctS(cand.v / tot);
      const tt = gs.find((x) => x.kind === 'ttft'), ex = gs.find((x) => x.kind === 'exec');
      switch (cand.k) {
        case 'safeC': return { hot: true, h: `云端串行审查 <b>sir_flash_lite</b> 占本步 <b>${p}</b>. ${esc(ex ? ex.tool : '该工具')} 未命中本地白名单 agy_tool_safety（约 7ms），被升级为云端审查. 把多次调用合并成一次批量调用，可把多次审查降为 1 次.` };
        case 'ttft': return { hot: cand.v / tot > 0.4, h: `首包等待占本步 <b>${p}</b>. 装填 ${c04Tk(tt ? tt.ctx : 0)} 上下文${tt && (tt.hit ?? 1) < 0.5 ? `，缓存几乎全部失效（命中 ${c04PctS(tt.hit)}），整包重新计算` : `，缓存命中 ${c04PctS(tt ? (tt.hit ?? 0.9) : 0.9)}`}.` };
        case 'backoff': return { hot: true, h: `HTTP 429 限流退避占本步 <b>${p}</b>，按 2s → 4s 指数退避后重试. 属于服务端配额，不是本地问题.` };
        case 'exec': return { hot: false, h: `工具真实执行占本步 <b>${p}</b>，耗时来自命令本身（${esc(ex ? ex.name : '')}），审查与模型都不是瓶颈.` };
        default: return { hot: false, h: `原生思考流占本步 <b>${p}</b>，属于模型推理本身的耗时.` };
      }
    }

    function drawerHTML() {
      const allSegs = segs();
      const laneSummaryRows = C04_LANES.map((ln) => {
        const ls = allSegs.filter((x) => x.lane === ln.k);
        const totD = sum(ls.map((x) => x.d || 0));
        return `<tr><td class="l c-n">${esc(laneLabel(ln, 'm'))}</td><td class="c-v">${ls.length}</td><td>${totD > 0 ? c04FdS(totD) : '—'}</td></tr>`;
      }).join('');
      const laneTblHtml = `<table class="fsp-tbl fsp-c04-lanesum"><thead><tr><th class="l">${esc(tFn('b.c04.col.layer', '层'))}</th><th>${esc(tFn('b.c06.col.count', '次数'))}</th><th>${esc(tFn('b.c04.col.dur', '耗时'))}</th></tr></thead><tbody>${laneSummaryRows}</tbody></table>`;
      const { s, auto } = focusSeg();
      if (!s) return `<div class="pane fsp-pane"><div class="phdr">${esc(tFn('b.c04.drawerTitle', '内核解剖'))}<span>—</span></div><div class="dw">${laneTblHtml}<p class="mu" style="font-size:10.5px;padding-top:8px">${esc(tFn('b.c04.noSeg', '暂无执行段'))}</p></div></div>`;
      const Ly = C04_LAYERS[s.L - 1];
      const gs = s.par ? [s] : segs().filter((x) => x.g === s.g && !x.par);
      const gt = sum(gs.map((x) => x.d)) || 1;
      const g0 = Math.min(...gs.map((x) => x.s)), g1 = Math.max(...gs.map((x) => x.s + x.d));
      const tt = gs.find((x) => x.kind === 'ttft'), sl = gs.find((x) => x.kind === 'safeL'), sc = gs.find((x) => x.kind === 'safeC'), ex = gs.find((x) => x.kind === 'exec');
      const th = gs.find((x) => x.kind === 'think'), txSeg = gs.find((x) => x.kind === 'text');
      const injG = sum(gs.filter((x) => x.L === 1).map((x) => x.tok || 0));
      const injT = sum(segs().filter((x) => x.L === 1).map((x) => x.tok || 0));
      const kvs = [];
      if (tt) kvs.push(['上下文装填', `${c04Tk(tt.ctx)} · 缓存命中 ${c04PctS(tt.hit || 0)}`, (tt.hit ?? 1) < 0.5]);
      kvs.push(['钩子暗装注入', `${injG ? '+' + c04Tk(injG) + ' tok' : '本步无'} · 本轮共 +${c04Tk(injT)} tok`, false]);
      if (sl) kvs.push(['审查路径', sl.hitL ? `本地白名单命中 · ${c04Fd(sl.d)}` : `本地未命中 ${c04Fd(sl.d)} → 云端 ${sc ? c04Fd(sc.d) + (sc.live ? '…' : '') : '待审'}`, Boolean(sc && sc.d > 2000)]);
      if (ex && (ex.inB || ex.outB)) kvs.push(['工具入参 / 回包', `${c04Fb(ex.inB || 0)} → ${c04Fb(ex.outB || 0)}`, false]);
      if (th || txSeg) kvs.push(['输出 Token', `思考 ${th ? (th.tok || 0) : 0} · 正文 ${txSeg ? (txSeg.tok || 0) : 0}`, false]);
      kvs.push(['模型', s.model || (s.par && s.kind === 'bg' ? '本地进程' : inst.D.modelMain), false]);
      const at = attribution(s, gs);
      return `<div class="pane fsp-pane" data-c04-inspector="1"><div class="phdr">${esc(tFn('b.c04.drawerTitle', '内核解剖'))}<span>${esc(s.par ? s.name : s.g === 0 ? '发请求前' : `S${s.g}`)} · 段 #${s.id}</span></div><div class="dw">` +
        laneTblHtml +
        `<div class="dw-h"><b>${esc(s.name)}</b>${c04Tag(`L${s.L} ${layerShort(s.L)}`, Ly.v)}<strong class="${c04SlowSeg(s) ? 'wa' : ''}">${c04Fd(s.d)}${s.live ? '…' : ''}</strong></div>` +
        `<div class="dw-s">${c04Fo(s.s)} → ${c04Fo(s.s + s.d)} · ${esc(tFn('b.c04.turnN', '第 {n} 轮', { n: inst.D.S.turn || 1 }))}${auto ? ' · ' + auto : ''}</div>` +
        `<div class="dw-t"><span>${esc(tFn('b.c04.phaseSplit', '阶段耗时拆分'))}${s.par ? '' : ` · ${s.g === 0 ? '暗装注入' : 'S' + s.g}`}</span><span>${c04Fd(g1 - g0)}</span></div>` +
        `<div class="ph">${gs.map((x) => `<i class="${hfC(x)}${x.id === s.id ? ' on' : ''}" style="flex:${Math.max(1, x.d)} 1 0;--c:var(${kv(x)})" title="${esc(kindLabel(x.kind))} ${c04Fd(x.d)}"></i>`).join('')}</div>` +
        `<div class="pr2">${gs.map((x) => `<span class="${x.id === s.id ? 'on' : ''}"><i class="${hfC(x)}" style="--c:var(${kv(x)})"></i>${esc(kindLabel(x.kind))}</span><b class="${c04SlowSeg(x) ? 'wa' : ''}">${c04Fd(x.d)}${x.live ? '…' : ''}</b><em>${c04PctS(x.d / gt)}</em>`).join('')}</div>` +
        `<div class="dw-t"><span>${esc(tFn('b.c04.protoVol', '协议与体积'))}</span></div><div class="kv">${kvs.map(([k, v, w2]) => `<span>${esc(k)}</span><b class="${w2 ? 'wa' : ''}">${esc(v)}</b>`).join('')}</div>` +
        `<div class="dw-t"><span>${esc(tFn('b.c04.stallAttr', '卡顿归因'))}</span></div><div class="at${at.hot ? ' hot' : ''}">${at.h}</div></div></div>`;
    }

    function ledgerHTML() {
      const rows = segs().filter(rowOk), L = liveSeg();
      const body = rows.length ? rows.map((s) => {
        const Ly = C04_LAYERS[s.L - 1];
        return `<tr class="r${inst.st.sel === s.id ? ' sel' : ''}${s.live && inst.st.sel !== s.id ? ' lv' : ''}" data-sid="${s.id}" tabindex="0" aria-selected="${inst.st.sel === s.id}">` +
          `<td class="l c-n"><span class="sk ${hfC(s)}" style="--c:var(${kv(s)})"></span>#${s.id}</td><td>${c04Fo(s.s)}</td><td class="l">${c04Tag('L' + s.L, Ly.v)}</td>` +
          `<td class="l ev">${esc(s.name)}</td><td class="c-v">${s.live ? `<span style="color:var(--live)">${c04Fd(s.d)}…</span>` : c04SlowSeg(s) ? `<span class="wa">${c04Fd(s.d)}</span>` : c04Fd(s.d)}</td><td>${sizeCell(s)}</td></tr>`;
      }).join('') : `<tr class="none"><td colspan="6">${esc(segs().length ? tFn('b.c04.noMatch', '没有匹配的执行段') : tFn('b.c04.noSeg', '暂无执行段'))}</td></tr>`;
      const sub = inst.st.range ? `已选 ${inst.st.range.ids.length} 段 · 显示 ${rows.length}` : `本轮 ${segs().length} 段${rows.length !== segs().length ? ` · 显示 ${rows.length}` : ''}${L ? ' · 实时追加' : ''}`;
      const left = `<div class="pane fsp-pane"><div class="phdr">${esc(tFn('b.c04.ledgerTitle', '步骤原子流水'))}<span>${esc(sub)}</span><span class="sp-f"></span>` +
        `<span class="srch">${C04_IC.search}<input data-q type="text" value="${esc(inst.st.q)}" placeholder="${esc(tFn('b.c04.searchPh', '搜索步骤 / 工具'))}" aria-label="${esc(tFn('b.c04.searchPh', '搜索步骤 / 工具'))}" spellcheck="false" autocomplete="off"><button class="sx" data-a="qx" aria-label="${esc(tFn('b.common.clear', '清除'))}" title="${esc(tFn('b.common.clear', '清除'))}"${inst.st.q ? '' : ' hidden'}>${C04_IC.x}</button></span></div>` +
        `<div class="tb"><table><thead><tr><th class="l">${esc(tFn('b.c04.col.seg', '段'))}</th><th>${esc(tFn('b.c04.col.start', '起始'))}</th><th class="l">${esc(tFn('b.c04.col.layer', '层'))}</th><th class="l">${esc(tFn('b.c04.col.step', '步骤'))}</th><th>${esc(tFn('b.c04.col.dur', '耗时'))}</th><th>${esc(tFn('b.c04.col.vol', '体积'))}</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
      const hasInspector = Boolean(focusSeg().s);
      return hasInspector ? `<div class="ldg fsp-split2">${left}${drawerHTML()}</div>` : `<div class="ldg">${left}</div>`;
    }

    function xsHTML() {
      const P = segs(), n = P.length, L = liveSeg(), S = layerStats().filter((x) => x.n < 7 && x.tot), tot = sum(S.map((x) => x.tot)) || 1, st = stallOf();
      const bars = S.map((x) => `<i style="width:${(x.tot / tot * 100).toFixed(2)}%;--c:var(${x.v})"></i>`).join('');
      const txt = !n ? '暂无执行 · 发送提示词后开始记录' : L ? `<b class="lv">${esc(kindLabel(L.kind))} ${c04Fd(L.d)}</b><span>·</span>本轮 ${c04FdS(wall())}`
        : `<b>${c04FdS(wall())}</b><span>·</span>${n} 段${st && inst.w >= 400 ? `<span>·</span>${esc(tFn('b.c04.stall', '卡点'))} <b class="${st.share > 0.25 ? 'wa' : ''}">${esc(st.l)} ${c04PctS(st.share)}</b>` : ''}`;
      return `<span class="st"><i class="dot ${dotCls()}"></i>${esc(tFn('b.c04.title', '执行轨迹'))}</span>${n ? `<span class="xs-sp" aria-hidden="true">${bars}</span>` : ''}<span class="xs-m">${txt}</span>` +
        `<span class="sp-f"></span><button class="ib" data-a="unfold" aria-label="${esc(tFn('b.common.unfold', '展开'))}" title="${esc(tFn('b.common.unfold', '展开'))}">${C04_IC.unfold}</button>`;
    }

    const SNAP_MS = 160, FADE_MS = 150, EMPTY_FADE_MS = 140, ALPHA_TAU = 42, ZOOM_MS = 200;

    function laneDims(W, H) {
      const x0 = W >= 880 ? 106 : W >= 560 ? 66 : 46, AXH = 15, pw = Math.max(40, W - x0 - 10);
      const laneH = Math.floor((H - AXH - 7) / 4);
      const bh = clamp(round(laneH * (laneH > 40 ? 0.5 : 0.58)), 6, 24);
      const pad = Math.floor((laneH - bh) / 2);
      return { x0, pw, AXH, laneH, bh, pad, lab: W >= 880 ? 'l' : W >= 560 ? 'm' : 's' };
    }
    function targetTimeRange() {
      if (inst.st.zoom) return [inst.st.zoom.t0, inst.st.zoom.t1];
      return [0, Math.max(1, wall()) * (inst.D.lv ? 1.05 : 1.015)];
    }
    function curTimeRange(now) {
      const tgt = targetTimeRange();
      if (!inst.zoomAnim || isReducedMotion()) { inst.zoomAnim = null; return tgt; }
      const p = (now - inst.zoomAnim.t0) / ZOOM_MS;
      if (p >= 1) { inst.zoomAnim = null; return tgt; }
      const e = EASE(clamp(p, 0, 1));
      return [
        inst.zoomAnim.from[0] + (tgt[0] - inst.zoomAnim.from[0]) * e,
        inst.zoomAnim.from[1] + (tgt[1] - inst.zoomAnim.from[1]) * e
      ];
    }
    function fmtTick04(t, step) {
      const s = t / 1000;
      return step < 1000 ? s.toFixed(1) + 's' : s < 60 ? round(s) + 's' : `${Math.floor(s / 60)}:${String(round(s % 60)).padStart(2, '0')}`;
    }
    function envOf04(bars, S) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      S.forEach((k) => { const b = bars[k]; x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x + b.w); y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y + b.h); });
      return { x0, x1, y0, y1 };
    }
    function closure04(bars, init) {
      const S = new Set(init);
      if (!S.size) return null;
      for (let it = 0; it < 40; it++) {
        const e = envOf04(bars, S); let add = false;
        bars.forEach((b, k) => { if (!S.has(k) && b.x <= e.x1 && b.x + b.w >= e.x0 && b.y < e.y1 && b.y + b.h > e.y0) { S.add(k); add = true; } });
        if (!add) break;
      }
      return S;
    }
    function rangeBoxOf04(bars, S) {
      const e = envOf04(bars, S); let gl = Infinity, gr = Infinity, gt = Infinity, gb = Infinity;
      bars.forEach((b, k) => {
        if (S.has(k)) return;
        const vy = b.y < e.y1 + 3 && b.y + b.h > e.y0 - 3, hx = b.x < e.x1 + 3 && b.x + b.w > e.x0 - 3;
        if (vy && b.x + b.w <= e.x0) gl = Math.min(gl, e.x0 - b.x - b.w);
        if (vy && b.x >= e.x1) gr = Math.min(gr, b.x - e.x1);
        if (hx && b.y + b.h <= e.y0) gt = Math.min(gt, e.y0 - b.y - b.h);
        if (hx && b.y >= e.y1) gb = Math.min(gb, b.y - e.y1);
      });
      const pl = Math.min(1.5, gl / 2), pr = Math.min(1.5, gr / 2), pt = Math.min(1.5, gt / 2), pb = Math.min(1.5, gb / 2);
      return { x: e.x0 - pl, y: e.y0 - pt, w: e.x1 - e.x0 + pl + pr, h: e.y1 - e.y0 + pt + pb };
    }
    function marqueeRect04(G, B) {
      const xl = G.x0, xr = G.x0 + G.pw, yt = G.top0, yb = G.bot;
      const ax = clamp(B.xa, xl, xr), bx = clamp(B.xb, xl, xr), ay = clamp(B.ya, yt, yb), by = clamp(B.yb, yt, yb);
      return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
    }
    function brushInit04(G, B) {
      if (B.mode === 'new') {
        const m = marqueeRect04(G, B), S = new Set();
        G.bars.forEach((b, k) => { if (b.x < m.x + m.w && b.x + b.w > m.x && b.topY < m.y + m.h && b.botY > m.y) S.add(k); });
        return S;
      }
      const a = Math.min(B.xa, B.xb), b = Math.max(B.xa, B.xb), S = new Set();
      const l0 = clamp(Math.floor((Math.min(B.ya, B.yb) - G.top0) / G.laneH), 0, 3);
      const l1 = clamp(Math.floor((Math.max(B.ya, B.yb) - G.top0) / G.laneH), 0, 3);
      G.bars.forEach((r, k) => { if (r.lane >= l0 && r.lane <= l1 && r.x + r.w >= a && r.x <= b) S.add(k); });
      if (!S.size && G.bars.length) {
        let best = 0, bd = Infinity;
        G.bars.forEach((r, k) => { if (r.lane < l0 || r.lane > l1) return; const d = Math.abs(r.x + r.w / 2 - (a + b) / 2); if (d < bd) { bd = d; best = k; } });
        S.add(best);
      }
      return S;
    }
    function shortLab04(s) {
      const map = {
        hook: String(s.name || '').startsWith('Post') ? 'Post 钩子' : '钩子',
        rule: '规则', skill: 'Skill', mem: '记忆', backoff: '429 退避',
        ttft: (s.hit ?? 1) < 0.5 ? 'TTFT 断缓' : 'TTFT',
        think: '思考', text: '正文', safeL: '本地', safeC: '云端审查',
        exec: s.tool || '工具',
        sub: String(s.name || '').includes('审查员') ? '子代理 · 审查员' : '子代理',
        bg: String(s.name || '').includes('build') ? '后台构建' : '后台任务'
      };
      return map[s.kind] || s.kind;
    }

    function kick04() {
      if (inst.raf || inst.destroyed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { inst.pausedByHidden = true; return; }
      if (!inst.el.isConnected || (inst.el.clientWidth === 0 && inst.el.clientHeight === 0)) return;
      inst.raf = requestAnimationFrame((now) => {
        inst.raf = 0;
        if (inst.destroyed) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { inst.pausedByHidden = true; return; }
        if (inst.zoomAnim) {
          drawLanes(now);
          if (inst.zoomAnim) kick04();
          return;
        }
        if (inst.pg && paintLanes(now)) kick04();
      });
    }

    function drawLanes(now = performance.now()) {
      const cv = inst.el.querySelector('canvas[data-fsp-v="trace"]');
      inst.pg = null;
      if (!cv) return;
      const shared = inst.sharedCss;
      const dpr = window.devicePixelRatio || 1;
      let W = 0, H = 0;
      if (shared && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW; H = cv._fspCssH;
      } else {
        W = cv.clientWidth; H = cv.clientHeight;
        if (W > 0 && H > 0) { cv._fspCssW = W; cv._fspCssH = H; }
      }
      if (!W || !H) return;
      const PW = round(W * dpr), PH = round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const bg = inst.bg || (inst.bg = document.createElement('canvas'));
      if (bg.width !== PW || bg.height !== PH) { bg.width = PW; bg.height = PH; }
      const x = bg.getContext('2d');
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, W, H);
      const cs = shared ? null : getComputedStyle(inst.el), g = (k) => (shared ? shared.get(k) : cs.getPropertyValue(k).trim());
      const { x0, pw, AXH, laneH, bh, pad, lab } = laneDims(W, H), top0 = AXH + 3, bot = top0 + 4 * laneH;
      const spanSec = inst.D.spanSec || 90;
      cv._axisLeft = x0;
      cv._brush = { kind: 'time', x0, pw, t0: -spanSec, t1: 0 };
      cv._hit = null;
      const [T0, T1] = curTimeRange(now);
      const X = (t) => x0 + (t - T0) / Math.max(1, T1 - T0) * pw;
      const P = segs();
      const hline = (y, col, a = 1) => {
        x.strokeStyle = col; x.globalAlpha = a; x.lineWidth = 1;
        x.beginPath(); x.moveTo(x0, y + 0.5); x.lineTo(x0 + pw, y + 0.5); x.stroke(); x.globalAlpha = 1;
      };
      x.font = `400 ${lab === 'l' ? 10 : 9.5}px ${FF}`; x.textAlign = 'right'; x.textBaseline = 'middle';
      C04_LANES.forEach((ln, i) => {
        const y = top0 + i * laneH;
        if (i % 2 === 0) { x.fillStyle = g('--hover'); x.fillRect(x0, y, pw, laneH); }
        hline(y, g('--line'));
        x.fillStyle = g('--t2');
        x.fillText(laneLabel(ln, lab), x0 - 7, y + laneH / 2 + 0.5);
      });
      hline(bot, g('--line-2'));
      const G = inst.pg = {
        W, H, dpr, cv, ctx: cv.getContext('2d'), x0, pw, AXH, top0, laneH, bh, pad, bot, T0, T1,
        bars: [], idx: new Map(), selBox: null, hoverBox: null, rangeBox: null, drawBox: null,
        rubber: null, readout: null, rk: null, rkSet: null, liveK: null, sk: -1, hk: -1, nowX: null, liveLab: null,
        col: { sel: g('--sel'), t1: g('--t1'), t2: g('--t2'), live: g('--live'), raise: g('--raise'), line2: g('--line-2') }
      };
      const L = liveSeg();
      let liveLab = null;
      if (L && wall() >= T0 && wall() <= T1) {
        const xn = round(X(wall())) + 0.5; G.nowX = xn;
        const tx2 = `● ${kindLabel(L.kind)} ${c04Fd(L.d)}`;
        x.font = `450 9.5px ${FF}`;
        const tw = x.measureText(tx2).width;
        const lx = clamp(xn - 4 - tw, x0, x0 + pw - tw);
        liveLab = G.liveLab = { tx: tx2, x: lx, w: tw };
      }
      const span = Math.max(1, T1 - T0);
      const STEPS = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000];
      const step = STEPS.find((s) => s >= span / Math.max(2, pw / 62)) || 60000;
      x.font = `400 9.5px ${FF}`; x.textAlign = 'center'; x.textBaseline = 'middle';
      for (let t = Math.ceil(T0 / step) * step; t <= T1; t += step) {
        const xx = round(X(t)) + 0.5;
        x.strokeStyle = g('--line'); x.beginPath(); x.moveTo(xx, top0); x.lineTo(xx, bot); x.stroke();
        const lb = fmtTick04(t, step), tw = x.measureText(lb).width;
        if (xx - tw / 2 < x0 - 2 && t > T0) continue;
        if (xx + tw / 2 > x0 + pw + 4) continue;
        if (liveLab && xx + tw / 2 > liveLab.x - 6 && xx - tw / 2 < liveLab.x + liveLab.w + 6) continue;
        x.fillStyle = g('--t3'); x.fillText(lb, Math.max(x0 + tw / 2, xx), AXH / 2 + 1);
      }
      if (!P.length) { if (paintLanes(now)) kick04(); return; }

      const bars = [], xMax = x0 + pw;
      C04_LANES.forEach((ln, li) => {
        const list = P.filter((s) => s.lane === ln.k && s.s + s.d >= T0 && s.s <= T1).sort((a, b) => a.s - b.s);
        const y = top0 + li * laneH + pad;
        let prevR = -Infinity;
        list.forEach((s) => {
          const bx = Math.max(round(X(Math.max(s.s, T0))), prevR + 1);
          const xe = round(X(Math.min(s.s + s.d, T1)));
          if (bx > xMax - 2) return;
          const w = Math.min(Math.max(2, xe - bx), xMax - bx);
          bars.push({ x: bx, y, w, h: bh, topY: y, botY: y + bh, lane: li, s });
          prevR = bx + w;
        });
      });
      bars.sort((a, b) => a.s.s - b.s.s || a.lane - b.lane);
      bars.forEach((b, k) => { b.k = k; });
      const COL = Object.fromEntries(Object.entries(C04_KINDS).map(([k, v]) => [k, g(v.v)]));
      const T1c = G.col.t1;
      x.font = `400 9.5px ${FF}`;
      bars.forEach((b) => {
        const s = b.s, K = C04_KINDS[s.kind];
        b.col = COL[s.kind]; b.hfA = K && K.hf ? 0.5 : 1; b.lab = null;
        if (b.w >= 40 && b.h >= 12) {
          let t1 = `${shortLab04(s)} ${c04FdS(s.d)}`;
          if (x.measureText(t1).width > b.w - 8) t1 = c04FdS(s.d);
          if (x.measureText(t1).width <= b.w - 8) {
            b.lab = t1;
            b.labCol = K && K.hf ? T1c : c04Lum(b.col) > 0.3 ? '#0C0D10' : '#FFFFFF';
          }
        }
      });
      G.bars = bars;
      G.idx = new Map(bars.map((b, k) => [b.s.id, k]));
      let RS = null;
      if (inst.st.range) {
        const init = new Set();
        inst.st.range.ids.forEach((id) => { if (G.idx.has(id)) init.add(G.idx.get(id)); });
        RS = init.size ? closure04(bars, init) : null;
      }
      G.rkSet = RS; G.rk = RS ? [...RS].sort((a, b) => a - b) : null;
      G.rangeBox = RS ? rangeBoxOf04(bars, RS) : null;
      if (paintLanes(now) || inst.zoomAnim) kick04();
    }

    function paintLanes(now = performance.now()) {
      const G = inst.pg; if (!G) return false;
      const x = G.ctx, col = G.col, bars = G.bars;
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1;
      x.clearRect(0, 0, G.cv.width, G.cv.height);
      x.drawImage(inst.bg, 0, 0);
      x.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
      if (!bars.length) return false;
      let more = false;
      const RM = isReducedMotion();
      const B = inst.st.brush && inst.st.brush.moved ? inst.st.brush : null;
      const live = B ? brushInit04(G, B) : null;
      G.liveK = live ? [...live].sort((a, b) => a - b) : null;
      const RS = live || G.rkSet;
      const hk = G.hk = !B && inst.st.hov != null && inst.st.hov < bars.length ? inst.st.hov : -1;
      const sk = G.sk = inst.st.sel != null && G.idx.has(inst.st.sel) ? G.idx.get(inst.st.sel) : -1;
      const outline = (b) => (b ? { x: b.x - 0.5, y: b.y - 0.5, w: b.w + 1, h: b.h + 1 } : null);
      G.selBox = outline(bars[sk]); G.hoverBox = outline(bars[hk]);

      let rub = null, box = null, boxA = 1;
      G.rubber = null; G.readout = null;
      if (B && B.mode === 'new') {
        rub = G.rubber = marqueeRect04(G, B);
      } else if (B) {
        const a = clamp(Math.min(B.xa, B.xb), G.x0, G.x0 + G.pw), b = clamp(Math.max(B.xa, B.xb), G.x0, G.x0 + G.pw);
        let ry, rh;
        if (B.vy) { ry = B.vy[0]; rh = B.vy[1]; }
        else {
          const l0 = clamp(Math.floor((Math.min(B.ya, B.yb) - G.top0) / G.laneH), 0, 3);
          const l1 = clamp(Math.floor((Math.max(B.ya, B.yb) - G.top0) / G.laneH), 0, 3);
          ry = G.top0 + l0 * G.laneH + 1.5; rh = (l1 - l0 + 1) * G.laneH - 3;
        }
        rub = G.rubber = { x: a, y: ry, w: b - a, h: rh };
      } else if (G.rangeBox) {
        box = G.rangeBox;
        if (inst.snap) {
          const p = (now - inst.snap.t0) / SNAP_MS;
          if (p >= 1 || RM) inst.snap = null;
          else { box = lerpBox(inst.snap.from, G.rangeBox, EASE(p)); more = true; }
        }
      } else if (inst.fade) {
        const p = (now - inst.fade.t0) / (inst.fade.dur || FADE_MS);
        if (p >= 1 || RM) inst.fade = null;
        else { box = inst.fade.box; boxA = 1 - EASE(p); more = true; }
      }
      G.drawBox = G.rangeBox && !B ? box : null;

      const dk = inst.th !== 'light';
      if (rub) { x.globalAlpha = dk ? 0.055 : 0.045; x.fillStyle = col.t1; x.beginPath(); x.roundRect(rub.x, rub.y, rub.w, rub.h, 2); x.fill(); }
      else if (box) { x.globalAlpha = boxA; x.fillStyle = col.sel; x.beginPath(); x.roundRect(box.x, box.y, box.w, box.h, 3); x.fill(); }
      x.globalAlpha = 1;

      const dt = inst.lp ? Math.min(80, Math.max(0, now - inst.lp)) : 1e3; inst.lp = now;
      const kk = RM ? 1 : 1 - Math.exp(-dt / ALPHA_TAU);
      const breath = RM ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(Date.now() / 480));
      x.font = `400 9.5px ${FF}`; x.textAlign = 'left'; x.textBaseline = 'middle';
      for (let k = 0; k < bars.length; k++) {
        const b = bars[k], s = b.s; let a = 1;
        if (RS && !RS.has(k) && k !== sk) a = 0.22;
        if (inst.st.layer && s.L !== inst.st.layer && k !== sk) a = Math.min(a, 0.16);
        if (inst.st.q && !matchQ(s) && k !== sk) a = Math.min(a, 0.22);
        if (hk >= 0 && k !== hk && k !== sk && a === 1) a = 0.72;
        let cur = inst.al.get(s.id);
        if (cur === undefined || Math.abs(cur - a) < 0.004) cur = a;
        else { cur += (a - cur) * kk; if (Math.abs(cur - a) < 0.004) cur = a; else more = true; }
        inst.al.set(s.id, cur);
        const fa = s.live ? cur * breath : cur;
        x.globalAlpha = fa * b.hfA; x.fillStyle = b.col;
        if (b.w >= 4) { x.beginPath(); x.roundRect(b.x, b.y, b.w, b.h, 1.5); x.fill(); }
        else x.fillRect(b.x, b.y, b.w, b.h);
        if (b.lab) { x.globalAlpha = fa; x.fillStyle = b.labCol; x.fillText(b.lab, b.x + 4, b.y + b.h / 2 + 0.5); }
      }
      x.globalAlpha = 1;

      if (G.nowX != null) {
        x.strokeStyle = col.live; x.lineWidth = 1; x.globalAlpha = 0.85;
        x.setLineDash([3, 2]); x.beginPath(); x.moveTo(G.nowX, G.top0); x.lineTo(G.nowX, G.bot); x.stroke(); x.setLineDash([]); x.globalAlpha = 1;
        x.font = `450 9.5px ${FF}`; x.fillStyle = col.live; x.fillText(G.liveLab.tx, G.liveLab.x, G.AXH / 2 + 1);
      }

      if (rub) {
        x.strokeStyle = col.t1; x.lineWidth = 1;
        if (B.mode !== 'new') {
          x.globalAlpha = 0.5;
          x.beginPath(); x.moveTo(rub.x, G.top0); x.lineTo(rub.x, G.bot); x.moveTo(rub.x + rub.w, G.top0); x.lineTo(rub.x + rub.w, G.bot); x.stroke();
        }
        x.globalAlpha = dk ? 0.52 : 0.45;
        x.beginPath(); x.roundRect(rub.x, rub.y, rub.w, rub.h, 2); x.stroke();
        const span = Math.max(1, G.T1 - G.T0);
        const tA = G.T0 + (rub.x - G.x0) / G.pw * span, tB = G.T0 + (rub.x + rub.w - G.x0) / G.pw * span, d = tB - tA;
        const f = (v) => (v / 1000).toFixed(d < 2000 ? 2 : 1) + 's';
        const txt = `${f(tA)} – ${f(tB)} · Δ${f(d)}`;
        x.font = `450 9.5px ${FF}`;
        const tw = x.measureText(txt).width, pw2 = Math.ceil(tw) + 10, ph = 14;
        const px = clamp(rub.x + rub.w / 2 - pw2 / 2, G.x0, G.x0 + G.pw - pw2), py = Math.max(1, rub.y - ph - 2);
        x.globalAlpha = 1; x.fillStyle = col.raise; x.beginPath(); x.roundRect(px, py, pw2, ph, 4); x.fill(); x.strokeStyle = col.line2; x.stroke();
        x.fillStyle = col.t1; x.textAlign = 'center'; x.fillText(txt, px + pw2 / 2, py + ph / 2 + 0.5); x.textAlign = 'left';
        G.readout = { txt, t0: tA, t1: tB, x: px, y: py, w: pw2, h: ph };
      } else if (box) {
        x.globalAlpha = boxA; x.strokeStyle = col.t2; x.lineWidth = 1;
        x.beginPath(); x.roundRect(box.x, box.y, box.w, box.h, 3); x.stroke();
        if (G.rangeBox) {
          const hh = Math.max(4, Math.min(12, round(box.h) - 4)), hy = round(box.y + box.h / 2 - hh / 2);
          x.fillStyle = col.t1;
          x.globalAlpha = boxA * (inst.hz === 'L' ? 1 : 0.6); x.beginPath(); x.roundRect(round(box.x) - 1, hy, 2, hh, 1); x.fill();
          x.globalAlpha = boxA * (inst.hz === 'R' ? 1 : 0.6); x.beginPath(); x.roundRect(round(box.x + box.w) - 1, hy, 2, hh, 1); x.fill();
        }
        x.globalAlpha = 1;
      }

      x.strokeStyle = col.t1; x.lineWidth = 1;
      if (G.hoverBox && hk !== sk) { const s = G.hoverBox; x.beginPath(); x.roundRect(s.x, s.y, s.w, s.h, 2); x.globalAlpha = 0.55; x.stroke(); x.globalAlpha = 1; }
      if (G.selBox) { const s = G.selBox; x.beginPath(); x.roundRect(s.x, s.y, s.w, s.h, 2); x.stroke(); }
      return more;
    }

    function zoneAt04(G, xx, yy) {
      const r = G && G.rangeBox; if (!r) return null;
      if (yy < r.y - 4 || yy > r.y + r.h + 4) return null;
      const tol = Math.max(2, Math.min(5, r.w / 3));
      if (Math.abs(xx - r.x) <= tol) return 'L';
      if (Math.abs(xx - r.x - r.w) <= tol) return 'R';
      if (xx > r.x && xx < r.x + r.w && yy >= r.y && yy <= r.y + r.h) return 'M';
      return null;
    }
    function barAt04(clientX, clientY) {
      const cv = inst.el.querySelector('canvas[data-fsp-v="trace"]'), G = inst.pg;
      if (!cv || !G || !G.bars.length) return -1;
      const r = cv.getBoundingClientRect();
      const xx = (clientX - r.left) * (G.W / Math.max(1, r.width));
      const yy = (clientY - r.top) * (G.H / Math.max(1, r.height));
      const li = Math.floor((yy - G.top0) / G.laneH);
      if (li < 0 || li > 3) return -1;
      let best = -1, bd = Infinity;
      G.bars.forEach((b, k) => {
        if (b.lane !== li) return;
        const d = xx < b.x ? b.x - xx : xx > b.x + b.w ? xx - b.x - b.w : 0;
        if (d < bd) { bd = d; best = k; }
      });
      return bd <= 4 ? best : -1;
    }
    function canvasX04(G, rect, clientX) { return (clientX - rect.left) * (G.W / Math.max(1, rect.width)); }
    function fadeRange04() {
      const G = inst.pg, b = G && (G.drawBox || G.rangeBox);
      inst.snap = null;
      if (b && !inst.st.zoom) inst.fade = { box: Object.assign({}, b), t0: performance.now() };
    }
    function setRange04(ids) {
      const ss = ids.map(segById).filter(Boolean);
      if (!ss.length) { inst.st.range = null; return; }
      inst.st.range = { ids: ss.map((s) => s.id).sort((a, b) => a - b), t0: Math.min(...ss.map((s) => s.s)), t1: Math.max(...ss.map((s) => s.s + s.d)) };
    }
    function zoomIn04() {
      if (!inst.st.range) return;
      const prev = inst.pg ? [inst.pg.T0, inst.pg.T1] : targetTimeRange();
      const sp = Math.max(100, inst.st.range.t1 - inst.st.range.t0), p = Math.max(60, sp * 0.06);
      inst.st.zoom = { t0: Math.max(0, inst.st.range.t0 - p), t1: inst.st.range.t1 + p };
      inst.zoomAnim = { from: prev, t0: performance.now() };
    }
    function zoomOut04() {
      const prev = inst.pg ? [inst.pg.T0, inst.pg.T1] : targetTimeRange();
      inst.st.zoom = null;
      inst.zoomAnim = { from: prev, t0: performance.now() };
    }

    function showTip04(b, px, r) {
      if (!inst.tipEl) return;
      inst.tipEl.classList.toggle('th-light', inst.th === 'light');
      inst.tipEl.classList.toggle('th-dark', inst.th !== 'light');
      const s = b.s, K = C04_KINDS[s.kind], rows = [];
      rows.push(['起止', `${c04Fo(s.s)} → ${c04Fo(s.s + s.d)}`]);
      if (s.kind === 'ttft') { rows.push(['装填上下文', c04Tk(s.ctx)]); rows.push(['缓存命中', c04PctS(s.hit || 0), (s.hit ?? 1) < 0.5 ? 'wa' : 'ok']); }
      if (s.kind === 'safeL') rows.push(['本地白名单', s.hitL ? '命中 · 直接放行' : '未命中 · 升级云端', s.hitL ? 'ok' : 'wa']);
      if (s.kind === 'safeC') rows.push(['审查方式', '云端串行 · 阻塞工具执行', s.d > 2000 ? 'wa' : '']);
      if (s.inB) rows.push(['入参 / 回包', `${c04Fb(s.inB)} → ${c04Fb(s.outB || 0)}`]);
      if (s.tok) rows.push([s.L === 1 ? '暗装注入' : '生成 Token', `${s.L === 1 ? '+' : ''}${Number(s.tok).toLocaleString('en')} tok`]);
      if (s.note) rows.push(['说明', s.note, 'wa']);
      inst.tipEl.innerHTML = `<div class="tp-h" style="--c:var(${K.v})"><i class="${K.hf ? 'hf' : ''}"></i><em>${esc(s.name)}</em><span>L${s.L} ${esc(layerShort(s.L))}</span></div>` +
        `<div class="tp-m">${s.par ? '并行任务' : s.g === 0 ? '发请求前' : `S${s.g}`} · 段 #${s.id} · ${esc(laneLabel(C04_LANES[C04_LANE_IX[s.lane]], 'l'))}</div>` +
        `<div class="tp-v">${c04Fd(s.d)}${s.live ? '<small>正在运行</small>' : c04SlowSeg(s) ? '<small>慢段</small>' : ''}</div>` +
        rows.map(([k, v, cl]) => `<div class="tp-r">${esc(k)}<b class="${cl || ''}">${esc(v)}</b></div>`).join('') +
        `<div class="tp-d">点击锁定该段，按住任意方向拖出矩形框选步骤，已锁定区间可拖边缘微调或按住框内平移.</div>`;
      inst.tipEl.hidden = false;
      inst.tipEl.setAttribute('aria-hidden', 'false');
      if (__AGFspPlaceFixedTip) {
        __AGFspPlaceFixedTip(inst.tipEl, {
          mode: 'anchor-center',
          anchorEl: inst.el,
          clientX: px,
          rect: r,
          gapY: 10,
          pad: 8,
          fallbackW: 252,
          fallbackH: 160
        });
      } else {
        const w = inst.tipEl.offsetWidth || 252, h = inst.tipEl.offsetHeight || 160;
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const X = clamp(px - w / 2, 8, Math.max(8, vw - w - 8));
        let Y = r.top - h - 10; if (Y < 8) Y = r.bottom + 10;
        Y = clamp(Y, 8, Math.max(8, vh - h - 8));
        inst.tipEl.style.transform = `translate3d(${round(X)}px,${round(Y)}px,0)`;
      }
      inst.tipEl.classList.add('show');
    }
    function hideTip04() {
      if (!inst.tipEl) return;
      inst.tipEl.classList.remove('show');
      inst.tipEl.setAttribute('aria-hidden', 'true');
      inst.tipEl.hidden = true;
    }

    function placePill04() {
      const vw = inst.el.querySelector('.vw');
      if (!vw) { inst.pill = null; return; }
      const ind = vw.querySelector('.vw-ind'), b = vw.querySelector('button[aria-pressed="true"]');
      if (!ind || !b) return;
      const xx = b.offsetLeft, w = b.offsetWidth, prev = inst.pill;
      ind.style.width = w + 'px';
      ind.style.transition = 'none';
      const slide = prev && prev.v !== inst.st.view && !isReducedMotion();
      ind.style.transform = `translate3d(${slide ? prev.x : xx}px,0,0)`;
      void ind.offsetWidth;
      ind.style.transition = '';
      if (slide) ind.style.transform = `translate3d(${xx}px,0,0)`;
      inst.pill = { x: xx, w, v: inst.st.view };
    }

    let isComposingQ = false;

    function render() {
      if (inst.destroyed) return;
      const t = inst.opts.tier || tierOf04(inst.w, inst.h);
      const changed = inst.tier && inst.tier !== t;
      const sc = [...inst.el.querySelectorAll('.tb,.tv,.dw')].map((e) => [e.className.split(' ')[0], e.scrollTop]);
      const rootNode = typeof inst.el.getRootNode === 'function' ? inst.el.getRootNode() : document;
      const a = (rootNode && rootNode.activeElement) || document.activeElement;
      const activeSearchInput = inst.el.querySelector('input[data-q]');
      const preserveSearchInput = Boolean(
        activeSearchInput
        && activeSearchInput.isConnected
        && (t === 'XL' || t === 'FS')
        && inst.tier === t
        && (isComposingQ || a === activeSearchInput)
      );
      let fk = null;
      if (a && inst.el.contains(a) && !preserveSearchInput) {
        const at = ['data-a', 'data-vw', 'data-ly', 'data-sid', 'data-tg', 'data-q', 'data-tr'].find((k) => a.hasAttribute(k));
        if (at) fk = { sel: at === 'data-tr' ? 'canvas[data-fsp-v="trace"]' : at === 'data-q' ? 'input[data-q]' : `${a.tagName.toLowerCase()}[${at}="${a.getAttribute(at)}"]`, caret: at === 'data-q' ? a.selectionStart : null };
      }
      inst.tier = t;
      inst.el.classList.remove('t-XS', 't-C', 't-S', 't-L', 't-M', 't-XL', 't-FS', 'swap');
      inst.el.classList.add('fsp-card', 'card', `t-${t}`);
      applyCardTheme(inst.el, inst.th);
      inst.el.setAttribute('data-fsp-id', 'execution-trace');
      inst.el.setAttribute('data-tier', t);

      if (preserveSearchInput) {
        const ldgEl = inst.el.querySelector('.ldg');
        const oldPane = ldgEl && ldgEl.firstElementChild;
        if (ldgEl && oldPane && oldPane.contains(activeSearchInput)) {
          const tmp = document.createElement('div');
          tmp.innerHTML = ledgerHTML();
          const nextLdg = tmp.firstElementChild;
          if (nextLdg) {
            ldgEl.className = nextLdg.className;
            const nextPane = nextLdg.firstElementChild;
            if (nextPane) {
              const oldSub = oldPane.querySelector('.phdr > span');
              const nextSub = nextPane.querySelector('.phdr > span');
              if (oldSub && nextSub) oldSub.textContent = nextSub.textContent;
              const qxBtn = oldPane.querySelector('button[data-a="qx"]');
              if (qxBtn) qxBtn.hidden = !inst.st.q;
              if (!isComposingQ && !inst.st.q && activeSearchInput.value) {
                activeSearchInput.value = '';
              }
              const oldTb = oldPane.querySelector('.tb');
              const nextTb = nextPane.querySelector('.tb');
              if (oldTb && nextTb) oldTb.replaceWith(nextTb);
            }
            const oldInsp = ldgEl.querySelector('[data-c04-inspector]');
            const nextInsp = nextLdg.querySelector('[data-c04-inspector]');
            if (oldInsp && nextInsp) oldInsp.replaceWith(nextInsp);
            else if (oldInsp && !nextInsp) oldInsp.remove();
            else if (!oldInsp && nextInsp) ldgEl.appendChild(nextInsp);
          }
          sc.forEach(([k, v]) => { const e = inst.el.querySelector('.' + k); if (e && v) e.scrollTop = v; });
          if (inst.st.view === 'lanes') drawLanes(); else inst.pg = null;
          placePill04();
          syncScrollFades(inst.el, '.tb');
          return;
        }
      }

      const oldCv = inst.el.querySelector('canvas[data-fsp-v="trace"]');
      const html = t === 'XS'
        ? xsHTML()
        : headHTML(t) + xrHTML() + (showChips(t) ? chipsHTML() : '') + mainHTML(t) + (t === 'XL' || t === 'FS' ? ledgerHTML() : '');
      setCardHtmlKeepRz(inst.el, html, 'execution-trace');
      if (oldCv) {
        const nc = inst.el.querySelector('canvas[data-fsp-v="trace"]');
        if (nc && nc !== oldCv) { oldCv.className = nc.className; oldCv.style.cursor = ''; oldCv.setAttribute('data-fsp-proto', '1'); nc.replaceWith(oldCv); }
      }
      sc.forEach(([k, v]) => { const e = inst.el.querySelector('.' + k); if (e && v) e.scrollTop = v; });
      if (changed) { void inst.el.offsetWidth; inst.el.classList.add('swap'); }
      if (inst.st.view === 'lanes' && t !== 'XS') drawLanes(); else inst.pg = null;
      placePill04();
      syncScrollFades(inst.el, '.tb');
      if (inst.st.scrollSel) {
        const r = inst.el.querySelector('tr.r.sel, .tn.c.sel'), box = r && r.closest('.tb,.tv');
        if (r && box) {
          const top = r.offsetTop - (r.closest('table') ? 24 : 0);
          if (top < box.scrollTop || top + r.offsetHeight > box.scrollTop + box.clientHeight) {
            box.scrollTop = Math.max(0, top - box.clientHeight / 2);
          }
        }
        inst.st.scrollSel = false;
      }
      if (fk) {
        const e = inst.el.querySelector(fk.sel);
        if (e) { e.focus({ preventScroll: true }); if (fk.caret != null && e.setSelectionRange) e.setSelectionRange(fk.caret, fk.caret); }
      }
    }

    function redraw04() { if (inst.pg && paintLanes()) kick04(); }

    const onElPointerMove = (e) => {
      if (inst.st.brush) return;
      const cv = e.target.closest && e.target.closest('canvas[data-fsp-v="trace"]');
      if (cv && inst.pg) {
        const rc = cv.getBoundingClientRect();
        const z = zoneAt04(inst.pg, canvasX04(inst.pg, rc, e.clientX), (e.clientY - rc.top) * (inst.pg.H / Math.max(1, rc.height)));
        const k = barAt04(e.clientX, e.clientY);
        cv._hit = k >= 0 ? `step:${inst.pg.bars[k].s.id}` : null;
        const cur = z === 'L' || z === 'R' ? 'ew-resize' : (k >= 0 ? 'pointer' : 'grab');
        if (cv.style.cursor !== cur) cv.style.cursor = cur;
        if (inst.hz !== z) { inst.hz = z; redraw04(); }
        if (k >= 0) {
          if (inst.st.hov !== k) { inst.st.hov = k; redraw04(); }
          showTip04(inst.pg.bars[k], e.clientX, rc);
          return;
        }
      }
      if (inst.st.hov != null) { inst.st.hov = null; hideTip04(); redraw04(); }
      if (!cv && inst.hz) { inst.hz = null; redraw04(); }
    };
    const resetBrush04 = (expectedPid) => {
      const B = inst.st.brush;
      if (!B) return;
      if (expectedPid != null && B.pid !== expectedPid) return;
      try { B.el.releasePointerCapture(B.pid); } catch (_) {}
      B.el.style.cursor = '';
      hideTip04();
      inst.st.hov = null;
      inst.st.brush = null;
      render();
    };
    const onElPointerLeave = () => {
      if (inst.st.brush) return;
      if (inst.st.hov != null) { inst.st.hov = null; hideTip04(); redraw04(); }
      if (inst.hz) { inst.hz = null; redraw04(); }
    };
    const onElLostPointerCapture = (e) => {
      resetBrush04(e && e.pointerId != null ? e.pointerId : null);
    };
    const onWinBlur04 = () => {
      resetBrush04(null);
    };
    const onElPointerDown = (e) => {
      if (e.button !== 0) return;
      const cv = e.target.closest && e.target.closest('canvas[data-fsp-v="trace"]');
      if (!cv || !inst.pg || !inst.pg.bars.length || inst.st.brush) return;
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      inst.ptr = true; cv.classList.add('pf'); cv.focus({ preventScroll: true });
      const G = inst.pg, rc = cv.getBoundingClientRect();
      const xx = canvasX04(G, rc, e.clientX), yy = (e.clientY - rc.top) * (G.H / Math.max(1, rc.height));
      const z = zoneAt04(G, xx, yy), r = G.rangeBox;
      const B = { pid: e.pointerId, el: cv, rect: rc, mode: 'new', x0: xx, xa: xx, xb: xx, ya: yy, yb: yy, vy: null, moved: false, cx: e.clientX, cy: e.clientY };
      if (z && r) {
        Object.assign(B, { mode: z, ya: r.y + 2, yb: r.y + r.h - 2, vy: [r.y, r.h], ox: [r.x, r.x + r.w] });
        if (z === 'L') { B.xa = r.x + r.w; B.xb = B.edge = r.x; }
        else if (z === 'R') { B.xa = r.x; B.xb = B.edge = r.x + r.w; }
        else { B.xa = r.x; B.xb = r.x + r.w; }
        cv.style.cursor = z === 'M' ? 'grabbing' : 'ew-resize';
      }
      inst.st.brush = B; hideTip04(); inst.st.hov = null; inst.snap = null;
    };
    const onWinPointerMove = (e) => {
      const B = inst.st.brush;
      if (!B || e.pointerId !== B.pid || !inst.pg) return;
      if (e.isTrusted !== false && e.pointerType === 'mouse' && e.buttons === 0) {
        resetBrush04(e.pointerId);
        return;
      }
      const G = inst.pg, r = B.rect, now = performance.now();
      const xx = canvasX04(G, r, e.clientX), yy = (e.clientY - r.top) * (G.H / Math.max(1, r.height));
      if (B.mode === 'new') { B.xb = xx; B.yb = yy; if (!B.moved && Math.hypot(xx - B.xa, yy - B.ya) > 3) B.moved = true; }
      else {
        const d = xx - B.x0; if (!B.moved && Math.abs(d) > 2) B.moved = true;
        if (B.mode === 'M') { const dd = clamp(d, G.x0 - B.ox[0], G.x0 + G.pw - B.ox[1]); B.xa = B.ox[0] + dd; B.xb = B.ox[1] + dd; }
        else B.xb = B.edge + d;
      }
      if (!B.moved) return;
      if (paintLanes(now)) kick04();
    };
    const endBrush04 = (e) => {
      const B = inst.st.brush;
      if (!B || e.pointerId !== B.pid) return;
      try { B.el.releasePointerCapture(B.pid); } catch (_) {}
      B.el.style.cursor = '';
      hideTip04(); inst.st.hov = null;
      const G = inst.pg;
      if (!G || e.type === 'pointercancel') { inst.st.brush = null; render(); return; }
      if (B.moved) {
        const from = G.rubber ? Object.assign({}, G.rubber) : null;
        const S = closure04(G.bars, brushInit04(G, B)), ks = S ? [...S] : [];
        inst.st.brush = null; setRange04(ks.map((k) => G.bars[k].s.id)); inst.st.zoom = null;
        inst.st.rangeInspect = Boolean(inst.st.range && inst.st.range.ids && inst.st.range.ids.length);
        const now = performance.now();
        inst.snap = from && inst.st.range && !isReducedMotion() ? { from, t0: now } : null;
        inst.fade = from && !inst.st.range && !isReducedMotion() ? { box: from, t0: now, dur: EMPTY_FADE_MS } : null;
        if (typeof inst.opts.onFilter === 'function') inst.opts.onFilter({ card: 'execution-trace', range: inst.st.range });
      } else {
        inst.st.brush = null;
        const k = barAt04(B.cx, B.cy);
        if (B.mode === 'L' || B.mode === 'R') { redraw04(); return; }
        if (k >= 0) {
          const n = G.bars[k].s.id;
          inst.st.sel = inst.st.sel === n ? null : n;
          if (inst.st.sel == null) {
            inst.st.rangeInspect = false;
            B.el._hit = null;
          } else {
            B.el._hit = `step:${n}`;
          }
          inst.st.scrollSel = true;
          if (typeof inst.opts.onSelect === 'function') inst.opts.onSelect({ card: 'execution-trace', segId: inst.st.sel });
          notifySel04();
        } else if (inst.st.range && B.mode === 'new') {
          fadeRange04(); inst.st.range = null; inst.st.rangeInspect = false;
        } else { redraw04(); return; }
      }
      render();
    };
    const act04 = (target) => {
      const a = target.closest('[data-a]'), vw = target.closest('[data-vw]'), ly = target.closest('[data-ly]'), tg = target.closest('[data-tg]'), gr = target.closest('.tn.g'), sid = target.closest('[data-sid]');
      if (a) {
        const k = a.dataset.a;
        if (k === 'fold' && typeof inst.opts.onFold === 'function') { inst.opts.onFold(true); return; }
        if (k === 'unfold' && typeof inst.opts.onFold === 'function') { inst.opts.onFold(false); return; }
        if (k === 'fs' && typeof inst.opts.onFullscreen === 'function') { inst.opts.onFullscreen(inst.tier !== 'FS'); return; }
        if (k === 'clr') { if (inst.st.range) fadeRange04(); inst.st.range = null; inst.st.rangeInspect = false; inst.st.layer = null; inst.st.zoom = null; render(); }
        else if (k === 'zoom') { zoomIn04(); render(); }
        else if (k === 'unzoom') { zoomOut04(); render(); }
        else if (k === 'qx') { inst.st.q = ''; render(); const inp = inst.el.querySelector('input[data-q]'); if (inp) inp.focus(); }
        return;
      }
      if (vw) { if (inst.st.view !== vw.dataset.vw) { inst.st.view = vw.dataset.vw; hideTip04(); inst.st.hov = null; render(); } return; }
      if (ly) { const n = +ly.dataset.ly; inst.st.layer = inst.st.layer === n ? null : n; render(); return; }
      if (tg || gr) {
        const g2 = +(tg || gr).dataset[tg ? 'tg' : 'g'];
        if (!inst.st.open) inst.st.open = defaultOpen();
        inst.st.open.has(g2) ? inst.st.open.delete(g2) : inst.st.open.add(g2);
        render(); return;
      }
      if (sid) {
        const n = +sid.dataset.sid;
        inst.st.sel = inst.st.sel === n ? null : n;
        if (inst.st.sel == null) inst.st.rangeInspect = false;
        inst.st.scrollSel = true;
        if (typeof inst.opts.onSelect === 'function') inst.opts.onSelect({ card: 'execution-trace', segId: inst.st.sel });
        notifySel04();
        render();
      }
    };
    const onElClick = (e) => {
      if (e.target.closest('canvas[data-fsp-v="trace"]') || e.target.closest('input') || e.target.closest('[data-c04-inspector], .dw')) return;
      if (hasTextSel04()) return;
      act04(e.target);
    };
    const onElCompositionStart = (e) => {
      if (e.target && e.target.matches && e.target.matches('input[data-q]')) {
        isComposingQ = true;
      }
    };
    const onElCompositionEnd = (e) => {
      if (e.target && e.target.matches && e.target.matches('input[data-q]')) {
        isComposingQ = false;
        inst.st.q = e.target.value.trim();
        render();
      }
    };
    const onElInput = (e) => {
      if (e.target && e.target.matches && e.target.matches('input[data-q]')) {
        if (e.isComposing || isComposingQ) return;
        inst.st.q = e.target.value.trim();
        render();
      }
    };
    const onElKeyDown = (e) => {
      if (inst.ptr) { inst.ptr = false; inst.el.querySelectorAll('canvas.pf').forEach((v) => v.classList.remove('pf')); }
      if (e.target.matches && e.target.matches('input[data-q]')) {
        if (e.isComposing || e.keyCode === 229 || isComposingQ) return;
        if (e.key === 'Escape' && inst.st.q) {
          e.preventDefault();
          e.target.value = '';
          inst.st.q = '';
          render();
        }
        return;
      }
      if (e.target.closest && e.target.closest('.tw[data-tg], [data-c04-inspector], .dw')) return;
      const row = e.target.closest && e.target.closest('tr.r, .tn.c');
      const cv = e.target.closest && e.target.closest('canvas[data-fsp-v="trace"]');
      if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); act04(row); return; }
      if (row && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        const allR = [...row.parentElement.querySelectorAll(row.tagName === 'TR' ? 'tr.r' : '.tn.c')], i = allR.indexOf(row);
        const nx = allR[i + (e.key === 'ArrowDown' ? 1 : -1)];
        if (nx) nx.focus();
        return;
      }
      if (cv && (e.key === 'Enter' || e.key === ' ')) {
        const G = inst.pg; if (!G || !G.bars.length) return;
        e.preventDefault();
        e.stopPropagation();
        if (inst.st.sel != null) {
          inst.st.sel = null;
          inst.st.rangeInspect = false;
        } else {
          const idx = inst.st.hov != null && G.bars[inst.st.hov] ? inst.st.hov : G.bars.length - 1;
          inst.st.sel = G.bars[idx].s.id;
          inst.st.scrollSel = true;
        }
        if (typeof inst.opts.onSelect === 'function') inst.opts.onSelect({ card: 'execution-trace', segId: inst.st.sel });
        notifySel04();
        render();
        return;
      }
      if (cv && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
        const G = inst.pg; if (!G || !G.bars.length) return;
        e.preventDefault();
        const n = G.bars.length, k0 = G.sk >= 0 ? G.sk : n - 1;
        let k = k0;
        if (e.key === 'Home') k = 0; else if (e.key === 'End') k = n - 1;
        else if (e.key === 'ArrowLeft') k = Math.max(0, k0 - (G.sk >= 0 ? 1 : 0));
        else if (e.key === 'ArrowRight') k = Math.min(n - 1, k0 + (G.sk >= 0 ? 1 : 0));
        else {
          const b0 = G.bars[k0], li = clamp(b0.lane + (e.key === 'ArrowDown' ? 1 : -1), 0, 3), cx = b0.x + b0.w / 2; let bd = Infinity;
          G.bars.forEach((b, j) => { if (b.lane === li) { const d = Math.abs(b.x + b.w / 2 - cx); if (d < bd) { bd = d; k = j; } } });
        }
        inst.st.sel = G.bars[k].s.id; inst.st.scrollSel = true; render();
        return;
      }
      if (e.key === 'Escape') {
        hideTip04();
        if (inst.st.brush) { const B = inst.st.brush; try { B.el.releasePointerCapture(B.pid); } catch (_) {} inst.st.brush = null; redraw04(); return; }
        if (inst.st.sel != null) { inst.st.sel = null; inst.st.rangeInspect = false; notifySel04(); }
        else if (inst.st.zoom) zoomOut04();
        else if (inst.st.range) { fadeRange04(); inst.st.range = null; inst.st.rangeInspect = false; }
        else if (inst.st.layer) inst.st.layer = null;
        else return;
        e.preventDefault();
        e.stopPropagation();
        render();
      }
    };

    inst.el.addEventListener('pointermove', onElPointerMove);
    inst.el.addEventListener('pointerleave', onElPointerLeave);
    inst.el.addEventListener('pointerdown', onElPointerDown);
    inst.el.addEventListener('lostpointercapture', onElLostPointerCapture);
    inst.el.addEventListener('click', onElClick);
    inst.el.addEventListener('compositionstart', onElCompositionStart);
    inst.el.addEventListener('compositionend', onElCompositionEnd);
    inst.el.addEventListener('input', onElInput);
    inst.el.addEventListener('keydown', onElKeyDown);
    window?.addEventListener?.('pointermove', onWinPointerMove);
    window.addEventListener('pointerup', endBrush04);
    window.addEventListener('pointercancel', endBrush04);
    window?.addEventListener?.('blur', onWinBlur04);

    if (!opts.disableResizeObserver) {
      inst.ro = attachResizeObserver(inst.el, (nw, nh) => {
        if (opts.width || opts.w) return;
        inst.w = nw; inst.h = nh; render();
      });
    }

    render();

    const handle = {
      id: 'execution-trace',
      update(nextData, nextOpts) {
        const u = unpackInput(nextData, nextOpts);
        inst.opts = Object.assign({}, inst.opts, u.opts);
        inst.D = adaptCard04Data(u.data);
        inst.th = detectTheme(inst.el, inst.opts);
        const s2 = measureContainer(inst.el, inst.opts, inst.w, inst.h);
        inst.w = s2.w; inst.h = s2.h;
        render();
      },
      tickLive(pulse) {
        const G = inst.pg;
        if (!G || !G.cv || !G.ctx || inst.destroyed || inst.st.brush) return;
        const p = Number.isFinite(pulse) ? pulse : 0.5;
        const x = G.ctx;
        const fx = clamp(G.x0 + G.pw - 3.5, G.x0 + G.pw * 0.88, G.W - 3.5);
        const fy = G.top0 + G.laneH * 1.5;
        x.save();
        x.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
        x.clearRect(fx - 5, fy - 5, 10, 10);
        if (inst.bg) x.drawImage(inst.bg, (fx - 5) * G.dpr, (fy - 5) * G.dpr, 10 * G.dpr, 10 * G.dpr, fx - 5, fy - 5, 10, 10);
        x.fillStyle = G.col.live || '#338CED';
        x.globalAlpha = 0.28 + 0.55 * p;
        x.beginPath(); x.arc(fx, fy, 1.8 + 1.4 * p, 0, Math.PI * 2); x.fill();
        x.globalAlpha = 1;
        x.beginPath(); x.arc(fx, fy, 1.6, 0, Math.PI * 2); x.fill();
        x.restore();
      },
      resize(w, h) {
        inst.w = Math.max(260, round(w));
        inst.h = Math.max(40, round(h));
        if (inst.opts) { inst.opts.width = inst.w; inst.opts.height = inst.h; inst.opts.w = inst.w; inst.opts.h = inst.h; }
        render();
      },
      setTheme(th) { inst.th = th === 'light' ? 'light' : 'dark'; render(); },
      redrawTheme(th, sharedCss) {
        if (inst.destroyed) return;
        inst.th = th === 'light' ? 'light' : 'dark';
        applyCardTheme(inst.el, inst.th);
        inst.sharedCss = sharedCss || null;
        try { drawLanes(); } finally { inst.sharedCss = null; }
      },
      setState(patch) { Object.assign(inst.st, patch || {}); render(); },
      getState() { return Object.assign({}, inst.st, { tier: inst.tier, w: inst.w, h: inst.h }); },
      getGeo() { return inst.pg; },
      destroy() {
        inst.destroyed = true;
        if (inst.raf) { cancelAnimationFrame(inst.raf); inst.raf = 0; }
        if (inst.ro) { inst.ro.disconnect(); inst.ro = null; }
        inst.el.removeEventListener('pointermove', onElPointerMove);
        inst.el.removeEventListener('pointerleave', onElPointerLeave);
        inst.el.removeEventListener('pointerdown', onElPointerDown);
        inst.el.removeEventListener('lostpointercapture', onElLostPointerCapture);
        inst.el.removeEventListener('click', onElClick);
        inst.el.removeEventListener('compositionstart', onElCompositionStart);
        inst.el.removeEventListener('compositionend', onElCompositionEnd);
        inst.el.removeEventListener('input', onElInput);
        inst.el.removeEventListener('keydown', onElKeyDown);
        window?.removeEventListener?.('pointermove', onWinPointerMove);
        window.removeEventListener('pointerup', endBrush04);
        window.removeEventListener('pointercancel', endBrush04);
        window?.removeEventListener?.('blur', onWinBlur04);
        if (inst.tipEl && inst.tipEl.parentNode) inst.tipEl.parentNode.removeChild(inst.tipEl);
        delete inst.el._agpB04;
      }
    };
    container._agpB04 = handle;
    return handle;
  }

  function tierOf05(w, h) {
    if (h < 64) return 'XS';
    if (w >= 1000 && h >= 440) return 'FS';
    if (w >= 880 && h >= 300) return 'XL';
    if (w >= 560) return 'M';
    if (h >= 400) return 'L';
    if (w < 372) return 'C';
    return 'S';
  }
  const C05_PLOT_H = { C: 74, S: 86, L: 124, M: 100, XL: 88, FS: 236 };
  const C05_DIMS = [
    { k: 'fresh',       lk: 'b.c05.dim.fresh',       sk: 'b.c05.dim.freshS',       v: '--k-fresh', tok: 'fresh', c: 'fresh' },
    { k: 'cache_write', lk: 'b.c05.dim.cache_write', sk: 'b.c05.dim.cache_writeS', v: '--k-cw',    tok: 'cw',    c: 'cw' },
    { k: 'cache',       lk: 'b.c05.dim.cache',       sk: 'b.c05.dim.cacheS',       v: '--k-cache', tok: 'cr',    c: 'cr' },
    { k: 'out',         lk: 'b.c05.dim.out',         sk: 'b.c05.dim.outS',         v: '--k-out',   tok: 'reg',   c: 'reg' },
    { k: 'thinking',    lk: 'b.c05.dim.thinking',    sk: 'b.c05.dim.thinkingS',    v: '--k-think', tok: 'think', c: 'think' }
  ];
  const C05_DIM = Object.fromEntries(C05_DIMS.map((d) => [d.k, d]));
  const C05_STACK = ['cache', 'fresh', 'cache_write', 'out', 'thinking'];
  const C05_MODEL_PAL = {
    dark:  ['#5F8DE8', '#3E9E8F', '#C9973F', '#46AD72', '#D4726A', '#38A3C7'],
    light: ['#2E74D6', '#21917E', '#B45309', '#2F945A', '#C25D55', '#2389AD']
  };
  const C05_ICON = {
    fs: '<svg viewBox="0 0 16 16"><path d="M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3"/></svg>',
    unfs: '<svg viewBox="0 0 16 16"><path d="M6 3v3H3M13 6h-3V3M10 13v-3h3M3 10h3v3"/></svg>',
    open: '<svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg>',
    zoom: '<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2L13.5 13.5M5.2 7h3.6M7 5.2v3.6"/></svg>',
    reset: '<svg viewBox="0 0 16 16"><path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M3.5 3.2v2.4h2.4"/></svg>'
  };

  function c05ShortModel(name) {
    const s = String(name || 'Unknown').trim();
    if (/opus\s*5\.5/i.test(s)) return 'Opus 5.5';
    if (/gpt-6\.3/i.test(s)) return 'GPT-6.3';
    if (/neon\s*xhigh/i.test(s)) return 'Neon XHigh';
    if (/deepseek\s*v4\.1/i.test(s)) return 'V4.1';
    if (s.length <= 12) return s;
    return s.replace(/^Claude\s+/i, '').replace(/^Gemini\s+/i, '').replace(/^DeepSeek\s+/i, '').slice(0, 14);
  }

  function adaptCard05Data(data) {
    const rawList = Array.isArray(data && data.reqs)
      ? data.reqs
      : (Array.isArray(data && data.asc) && data.asc.length
        ? data.asc
        : (Array.isArray(data && data.requests) ? data.requests.slice().reverse() : []));
    const reqs = rawList.map((r, idx) => {
      const n = Number(r.n) || (idx + 1);
      const model = String(r.model || r.modelLabel || 'Unknown').trim() || 'Unknown';
      const short = String(r.short || r.modelShort || c05ShortModel(model));
      const isProtoShape = r.fresh != null && r.cr != null && r.out != null;
      const cw = Math.max(0, Math.round(Number(isProtoShape ? (r.cw || 0) : (r.cacheWriteTokens || 0))));
      const cr = Math.max(0, Math.round(Number(isProtoShape ? r.cr : (r.cacheReadTokens || 0))));
      const fresh = Math.max(0, Math.round(Number(
        isProtoShape ? r.fresh
          : (r.uncachedFreshTokens != null ? r.uncachedFreshTokens
            : (r.freshInputIncludesCacheWrite ? Math.max(0, Number(r.freshInputTokens || 0) - cw) : Number(r.freshInputTokens || 0)))
      )));
      const out = Math.max(0, Math.round(Number(isProtoShape ? r.out : (r.outputTokens || 0))));
      const think = Math.min(out, Math.max(0, Math.round(Number(isProtoShape ? (r.think || 0) : (r.thinkingTokens || 0)))));
      const reg = Math.max(0, Math.round(Number(isProtoShape ? (r.reg ?? (out - think)) : (r.regularOutputTokens ?? (out - think)))));
      const total = Math.max(0, fresh + cw + cr + out);
      const inTot = fresh + cw + cr;
      const hit = r.hit != null ? Number(r.hit)
        : (r.cacheHitPct != null ? Number(r.cacheHitPct) : (inTot > 0 ? cr / inTot * 100 : null));
      let c = null, cost = null, save = null;
      if (isProtoShape) {
        cost = r.cost != null ? Number(r.cost) : null;
        c = r.c ? Object.assign({}, r.c) : null;
        save = r.save != null ? Number(r.save) : null;
      } else if (r.isPriced && r.costUSD != null && Number.isFinite(Number(r.costUSD))) {
        cost = Number(r.costUSD);
        c = {
          fresh: Number(r.uncachedFreshCostUSD ?? r.freshInputCostUSD ?? 0) || 0,
          cw: Number(r.cacheWriteCostUSD ?? 0) || 0,
          cr: Number(r.cacheReadCostUSD ?? 0) || 0,
          reg: Number(r.regularOutputCostUSD ?? 0) || 0,
          think: Number(r.thinkingCostUSD ?? 0) || 0
        };
        save = Number(r.cacheSavingsUSD ?? 0) || 0;
      }
      const relSec = Number.isFinite(Number(r.relSec)) ? Number(r.relSec) : -(rawList.length - 1 - idx) * 6;
      const tps = Number(r.tps ?? r.streamingTps ?? 0) || (out > 0 ? Math.min(180, Math.max(24, out / 12)) : 0);
      const durSec = Math.max(0.4, Number(r.totalDurationSec ?? r.modelDurationSec ?? r.durationSec ?? 2.2));
      const agentRole = r.agentRole === 'subagent' ? 'subagent' : 'main';
      const agentName = agentRole === 'subagent'
        ? String(r.agentName || r.subagentRole || r.subagentType || 'subagent').trim()
        : 'main';
      const agentKey = `${agentRole}:${agentName}`;
      return {
        n, model, short, agentKey,
        cold: Boolean(r.cold),
        compacted: Number(r.compacted || r.compactedFrom || 0),
        spike: Boolean(r.spike || r.cacheRewriteSpike),
        cacheBreak: Boolean(r.cacheBreak),
        ctx: Number(r.ctx || r.contextTokens || inTot),
        relSec, tps, durSec,
        fresh, cw, cr, out, think, reg, total, hit, cost, c, save
      };
    });
    return { reqs, spanSec: resolveLedgerSpanSec(data) };
  }

  function c05FK(v) {
    if (v == null) return '—';
    if (v < 1000) return String(round(v));
    if (v < 99950) return (v / 1e3).toFixed(1) + 'K';
    if (v < 999500) return round(v / 1e3) + 'K';
    if (v < 9.995e6) return (v / 1e6).toFixed(2) + 'M';
    if (v < 9.995e8) return (v / 1e6).toFixed(1) + 'M';
    return (v / 1e9).toFixed(2) + 'B';
  }
  function c05FUSD(v, unpricedTxt) {
    if (v == null) return unpricedTxt || '未定价';
    if (v >= 100) return '$' + v.toFixed(0);
    if (v >= 1) return '$' + v.toFixed(2);
    if (v >= 0.001) return '$' + v.toFixed(3);
    return v > 0 ? '<$0.001' : '$0';
  }
  const c05FRate = (v) => (v == null ? '—' : '$' + (v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3)));
  const c05FPct = (v) => (v == null ? '—' : v >= 99.95 ? '100%' : v.toFixed(1) + '%');
  const c05FPct0 = (v) => (v == null ? '—' : round(v) + '%');
  const c05LvOf = (h) => (h == null ? 3 : h >= 80 ? 1 : h >= 60 ? 2 : h >= 40 ? 3 : 4);

  function mountCard05(container, liveData, options) {
    if (!container) return null;
    const { data, opts } = unpackInput(liveData, options);
    if (container._agpB05) {
      container._agpB05.update(liveData, options);
      return container._agpB05;
    }

    const tFn = (k, fb, vars) => tx(k, fb, vars, inst.opts);
    const sz = measureContainer(container, opts, 960, 380);
    const initState = opts.initialState || {};
    const inst = {
      el: container,
      opts,
      D: adaptCard05Data(data),
      th: detectTheme(container, opts),
      w: sz.w,
      h: sz.h,
      tier: null,
      st: {
        view: initState.view || 'comp',
        range: initState.range || null,
        zoom: initState.zoom || null,
        model: initState.model || null,
        tok: initState.tok || null,
        hovTok: null,
        sel: initState.sel != null ? initState.sel : null,
        hov: null,
        brush: null,
        sort: { t: { c: null, d: -1 }, m: { c: null, d: -1 }, top: { c: null, d: -1 } }
      },
      EFF: null,
      modelColors: new Map(),
      bg: null,
      pg: null,
      raf: 0,
      snap: null,
      fade: null,
      morph: null,
      lastBars: null,
      prevTok: undefined,
      prevModel: undefined,
      noMorph: false,
      al: new Map(),
      lp: 0,
      hz: null,
      tipEl: createTipEl('agp-b-tip-05', container),
      tipOn: false,
      ro: null,
      destroyed: false
    };

    function dimLabel(k, short) {
      const d = C05_DIM[k];
      return d ? tFn(short ? d.sk : d.lk, k) : k;
    }
    function modelColorOf(modelName) {
      const pal = inst.th === 'light' ? C05_MODEL_PAL.light : C05_MODEL_PAL.dark;
      if (!inst.modelColors.has(modelName)) {
        inst.modelColors.set(modelName, inst.modelColors.size);
      }
      return pal[inst.modelColors.get(modelName) % pal.length];
    }

    function rewriteAlert(rs) {
      let peak = 0, tot = 0; const sp = [];
      const seenAgent = new Set();
      for (const r of rs) {
        peak = Math.max(peak, r.ctx || (r.fresh + r.cw + r.cr));
        tot += r.cw;
        const aKey = r.agentKey || 'main:main';
        const isFirst = !seenAgent.has(aKey);
        seenAgent.add(aKey);
        const isSpike = Boolean(
          r.spike || (
            !isFirst && !r.cold && !r.cacheBreak && !(r.compacted > 0)
            && r.cw >= 18000 && r.cw > Math.max(r.fresh * 2, 18000)
          )
        );
        if (isSpike) sp.push(r);
      }
      const mult = peak ? tot / peak : 0;
      const multS = mult.toFixed(1);
      return {
        peak, tot, mult, multS,
        spikes: sp, spikeTok: sp.reduce((a, r) => a + r.cw, 0),
        warn: (peak >= 25000 && tot >= 60000 && mult >= 2.2) || sp.length >= 2
      };
    }

    function matchNoRange(r) { return !inst.st.model || r.model === inst.st.model; }
    function matchReq(r) {
      return (!inst.st.range || (r.n >= inst.st.range.a && r.n <= inst.st.range.b)) && matchNoRange(r);
    }

    function computeStats(rs) {
      const E = {
        n: rs.length, fresh: 0, cw: 0, cr: 0, out: 0, think: 0, reg: 0, total: 0,
        c: { fresh: 0, cw: 0, cr: 0, reg: 0, think: 0 },
        pt: { fresh: 0, cw: 0, cr: 0, reg: 0, think: 0 },
        cost: 0, save: 0, priced: 0, unpriced: 0, rs
      };
      const bm = new Map();
      for (const r of rs) {
        E.fresh += r.fresh; E.cw += r.cw; E.cr += r.cr; E.out += r.out; E.think += r.think; E.reg += r.reg; E.total += r.total;
        if (r.cost != null) {
          E.priced++; E.cost += r.cost; E.save += (r.save || 0);
          if (r.c) { for (const k in E.c) E.c[k] += (r.c[k] || 0); }
          E.pt.fresh += r.fresh; E.pt.cw += r.cw; E.pt.cr += r.cr; E.pt.reg += r.reg; E.pt.think += r.think;
        } else E.unpriced++;
        let m = bm.get(r.model);
        if (!m) bm.set(r.model, m = { model: r.model, short: r.short, n: 0, fresh: 0, cw: 0, cr: 0, out: 0, total: 0, cost: 0, priced: 0, unpriced: 0 });
        m.n++; m.fresh += r.fresh; m.cw += r.cw; m.cr += r.cr; m.out += r.out; m.total += r.total;
        if (r.cost != null) { m.cost += r.cost; m.priced++; } else m.unpriced++;
      }
      const inTot = E.fresh + E.cw + E.cr;
      E.hit = inTot ? E.cr / inTot * 100 : null;
      E.hasPrice = E.priced > 0;
      E.savePct = E.hasPrice && E.cost + E.save > 0 ? round(E.save / (E.cost + E.save) * 100) : null;
      E.models = [...bm.values()].map((m) => Object.assign({}, m, {
        hit: m.fresh + m.cw + m.cr ? m.cr / (m.fresh + m.cw + m.cr) * 100 : null,
        share: E.total ? m.total / E.total * 100 : 0,
        costV: m.priced ? m.cost : null
      })).sort((a, b) => b.total - a.total);
      E.alert = rewriteAlert(rs);
      E.dims = C05_DIMS.filter((d) => d.k !== 'cache_write' || E.cw > 0 || inst.st.tok === 'cache_write').map((d, i) => {
        const tok = E[d.tok], pt = E.pt[d.c];
        return Object.assign({}, d, {
          l: dimLabel(d.k, false), s: dimLabel(d.k, true), ord: i, tok,
          pct: E.total ? tok / E.total * 100 : 0,
          cost: E.hasPrice ? E.c[d.c] : null,
          rate: pt > 0 ? E.c[d.c] / pt * 1e6 : null
        });
      });
      return E;
    }
    const eff = () => inst.EFF || (inst.EFF = computeStats(inst.D.reqs.filter(matchReq)));
    const costCell = (E, v) => (!E.n ? '—' : v == null ? `<span class="mu">${esc(tFn('b.c05.unpriced', '未定价'))}</span>` : c05FUSD(v, tFn('b.c05.unpriced', '未定价')));

    function rwTip(A) {
      return tFn(
        'fsp.tok.cacheRewriteTip',
        '中段工具集或动态指令变动导致 {n} 次非首轮请求重算写缓存 (累计 {tok} · 峰值上下文 {ratio}x，按 1.25x 计费)',
        { n: A.spikes.length, tok: c05FK(A.tot), ratio: A.multS }
      );
    }
    const rwBadge = (A, cls = '') => {
      const badgeLabel = tFn('fsp.tok.cacheRewriteBadge', '写缓存倍增 {ratio}x', { ratio: A.multS });
      const tipText = rwTip(A);
      return `<span class="rw ${cls}" data-testid="fsp-cache-rewrite-badge" title="${esc(tipText)}" data-tip="${esc(tipText)}" aria-label="${esc(badgeLabel)}"><i></i>${esc(badgeLabel)}</span>`;
    };

    function scopeLabel(E, short) {
      const p = [];
      if (inst.st.range) p.push(inst.st.range.a === inst.st.range.b ? `R${inst.st.range.a}` : short ? `R${inst.st.range.a}–${inst.st.range.b}` : `R${inst.st.range.a}–R${inst.st.range.b}`);
      if (inst.st.model) {
        const hit = inst.D.reqs.find((r) => r.model === inst.st.model);
        p.push(hit ? hit.short : c05ShortModel(inst.st.model));
      }
      if (inst.st.tok) p.push(short ? `仅${dimLabel(inst.st.tok, true)}` : `仅看 ${dimLabel(inst.st.tok, false)}`);
      p.push(`${E.n} ${short ? tFn('b.c05.reqUnitShort', '次') : tFn('b.c05.reqUnit', '次请求')}`);
      return p.join(' · ');
    }

    function metaHTML(t, E) {
      const unp = tFn('b.c05.unpriced', '未定价');
      if (!E.n) return '<span class="cm"><b class="mu">—</b></span>';
      if (!E.hasPrice) return `<span class="cm"><b class="mu">${esc(unp)}</b>${t === 'C' ? '' : `<span>· ${c05FK(E.total)}</span>`}</span>`;
      const cost = '≈' + c05FUSD(E.cost, unp);
      if (t === 'C') return `<span class="cm"><b>${cost}</b></span>`;
      if (t === 'S') return `<span class="cm"><b>${cost}</b><span>· -${E.savePct ?? 0}%</span></span>`;
      const up = E.unpriced && (t === 'M' || t === 'XL' || t === 'FS')
        ? `<span class="up" data-tip="${E.unpriced} 次请求来自未定价模型\n总费用仅合计已定价的 ${E.priced} 次请求\n单价分母只用已定价 Token, 不被稀释">+${E.unpriced} 次${esc(unp)}</span>`
        : '';
      return `<span class="cm"><b>${cost}</b><span>· ${esc(tFn('b.c05.cacheSave', '缓存省'))} <i>≈${c05FUSD(E.save, unp)}</i></span>${up}</span>`;
    }

    function pillHTML(t) {
      const short = t === 'C';
      return `<div class="vw" role="group" aria-label="视图切换"><span class="vw-ind"></span>` +
        [['comp', short ? tFn('b.c05.view.compShort', '构成') : tFn('b.c05.view.comp', '构成拆解')],
         ['model', short ? tFn('b.c05.view.modelShort', '模型') : tFn('b.c05.view.model', '模型对比')]
        ].map(([k, l]) => `<button data-a="view" data-v="${k}" aria-pressed="${inst.st.view === k}">${esc(l)}</button>`).join('') + `</div>`;
    }

    function hdHTML(t, E) {
      const short = t === 'C' || t === 'S';
      const filt = inst.st.range || inst.st.model || inst.st.tok;
      const lkDot = inst.st.tok
        ? `<i class="lk-d" style="--c:var(${C05_DIM[inst.st.tok].v})"></i>`
        : (inst.st.model ? `<i class="lk-d" style="--c:${modelColorOf(inst.st.model)}"></i>` : '');
      const chip = filt
        ? `<button class="lk" data-a="clr" aria-label="${esc(tFn('b.common.clearFilter', '清除筛选'))}">${lkDot}<span class="lk-t">${esc(scopeLabel(E, short))}</span><em>×</em></button>`
        : `<span class="sc"><span>${E.n} ${esc(tFn('b.c05.reqUnit', '次请求'))}</span></span>`;
      const badge = E.alert.warn && (t === 'M' || t === 'XL' || t === 'FS') ? rwBadge(E.alert) : '';
      const pill = short ? pillHTML(t) : '';
      const fs = t === 'FS'
        ? `<button class="ib" data-a="fs" aria-label="${esc(tFn('b.common.unfs', '退出全屏'))}">${C05_ICON.unfs}</button>`
        : `<button class="ib" data-a="fs" aria-label="${esc(tFn('b.common.fs', '全屏展开'))}">${C05_ICON.fs}</button>`;
      return `<span class="ttl">${esc(tFn('b.c05.title', 'Token 与费用'))}</span>${chip}<span class="sp-f"></span>${badge}${metaHTML(t, E)}${pill}${fs}`;
    }

    function dimBtnTip(E, d) {
      const costTxt = !E.n ? '—' : d.cost == null ? tFn('b.c05.unpriced', '未定价') : c05FUSD(d.cost);
      if (inst.st.tok === d.k) return `当前单维视图 · ${d.l}\n${c05FK(d.tok)} Token (${c05FPct(d.pct)}) · 费用 ${costTxt}\n再次点击或点「全部」切回五维堆叠`;
      return `点击切换「${d.l}」单维柱状图\n${c05FK(d.tok)} Token (${c05FPct(d.pct)}) · 费用 ${costTxt}`;
    }

    function barHTML(E) {
      if (!E.n || !E.total) return '<div class="fsp-bar emp" aria-label="暂无构成"></div>';
      return `<div class="fsp-bar" role="group" aria-label="五维构成">${E.dims.map((d) =>
        `<button type="button" class="sg" style="--c:var(${d.v});flex:${Math.max(0.6, d.pct).toFixed(2)} 1 0" data-f="tok:${d.k}" data-fsp-dim="token-breakdown:${d.k}" aria-pressed="${inst.st.tok === d.k}" aria-label="${esc(d.l)} ${c05FPct(d.pct)}" data-tip="${esc(dimBtnTip(E, d))}"></button>`
      ).join('')}</div>`;
    }

    function cmpHTML(t, E) {
      let s = barHTML(E);
      if ((t === 'M' || t === 'XL' || t === 'FS') && E.n) {
        const compact = t === 'M';
        const allBtn = `<button type="button" class="lgd-all" data-a="all-tok" aria-pressed="${!inst.st.tok}" data-tip="${inst.st.tok ? '点击一键切回全部五维堆叠视图' : '当前为全部五维堆叠视图'}">${esc(tFn('b.common.all', '全部'))}</button>`;
        const items = E.dims.map((d) =>
          `<button type="button" class="lgd-b" data-f="tok:${d.k}" data-fsp-dim="token-breakdown:${d.k}" aria-pressed="${inst.st.tok === d.k}" style="--c:var(${d.v})" data-tip="${esc(dimBtnTip(E, d))}"><i></i><span>${esc(compact ? d.s : d.l)}</span>${compact ? '' : `<em>${c05FPct(d.pct)}</em>`}</button>`
        ).join('');
        s += `<div class="lgd${inst.st.tok ? ' has-sel' : ''}" role="group" aria-label="维度视图切换">${allBtn}${items}</div>`;
      }
      if (E.alert.warn && (t === 'C' || t === 'S' || t === 'L')) s += rwBadge(E.alert);
      if (inst.st.zoom) s += `<button class="zc" data-a="unzoom">${C05_ICON.reset}${esc(tFn('b.common.reset', '复原'))}</button>`;
      else if (inst.st.range && inst.st.range.b > inst.st.range.a) s += `<button class="zc" data-a="zoom">${C05_ICON.zoom}${esc(t === 'C' ? tFn('b.common.zoomShort', '缩放') : tFn('b.common.zoom', '缩放到区间'))}</button>`;
      return s;
    }

    function sortRows(tid, rows, cols) {
      const s = inst.st.sort[tid]; if (!s || !s.c) return rows;
      const col = cols.find((q) => q.c === s.c); if (!col) return rows;
      const key = col.key || ((r) => r[s.c]);
      return rows.slice().sort((a, b) => {
        const x = key(a), y = key(b);
        if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
        return (typeof x === 'string' ? x.localeCompare(y, 'zh') : x - y) * s.d;
      });
    }
    function tableHTML(tid, cols, rows, rowFn, emptyTxt) {
      const s = inst.st.sort[tid];
      const head = cols.map((col) => {
        const on = s.c === col.c;
        const focCls = col.foc ? ` class="dim-th" style="--c:var(${C05_DIM[col.foc].v})"` : '';
        const dot = col.foc && col.dot !== false ? '<span class="thd"></span>' : '';
        return `<th${focCls}${on ? ` aria-sort="${s.d > 0 ? 'ascending' : 'descending'}"` : ''}><button data-a="sort" data-t="${tid}" data-c="${col.c}" aria-label="按${esc(col.l)}排序">${dot}${esc(col.l)}<i>${on && s.d > 0 ? '↑' : '↓'}</i></button></th>`;
      }).join('');
      const cg = '<colgroup>' + cols.map((col) => (col.w ? `<col style="width:${col.w}px">` : '<col>')).join('') + '</colgroup>';
      const body = rows.length ? sortRows(tid, rows, cols).map(rowFn).join('') : `<tr class="none"><td colspan="${cols.length}">${esc(emptyTxt)}</td></tr>`;
      return `<table data-tbl="${tid}">${cg}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
    }

    function tblTok(t, E) {
      const rich = !(t === 'C' || t === 'S'), m = t === 'M';
      const cols = [
        { c: 'ord', l: tFn('b.c05.col.cat', '类别'), key: (r) => r.ord },
        { c: 'tok', l: tFn('b.c05.col.tok', 'Token'), w: m ? 52 : 56 },
        { c: 'pct', l: tFn('b.c05.col.pct', '占比'), w: m ? 46 : 50 }
      ];
      if (rich) cols.push({ c: 'rate', l: tFn('b.c05.col.rate', '$/M'), w: m ? 52 : 56 });
      cols.push({ c: 'cost', l: tFn('b.c05.col.cost', '费用'), w: m ? 58 : 62 });
      if (!rich) { cols[1].w = 54; cols[2].w = 48; cols[3].w = 60; }
      const A = E.alert;
      return tableHTML('t', cols, E.n ? E.dims : [], (d) => {
        const on = inst.st.tok === d.k, hl = inst.st.hovTok === d.k && !on, wr = d.k === 'cache_write' && A.warn;
        return `<tr class="r${on ? ' sel' : ''}${hl ? ' hl' : ''}${wr ? ' wr' : ''}" style="--c:var(${d.v})" tabindex="0" data-f="tok:${d.k}" data-fsp-f="tok:${d.k}" aria-pressed="${on}" aria-selected="${on ? 'true' : 'false'}">` +
          `<td class="c-n"><span class="dt" style="--c:var(${d.v})"></span>${esc(d.l)}${wr ? `<span class="rw sm" data-tip="${esc(rwTip(A))}">${A.multS}×</span>` : ''}</td>` +
          `<td class="c-v">${c05FK(d.tok)}</td><td>${c05FPct(d.pct)}</td>${rich ? `<td>${!E.n ? '—' : d.rate == null ? `<span class="mu">${esc(tFn('b.c05.unpriced', '未定价'))}</span>` : c05FRate(d.rate)}</td>` : ''}<td class="c-v">${costCell(E, d.cost)}</td></tr>`;
      }, tFn('b.c05.noTokRows', '本会话还没有请求 · 暂无 Token 账单'));
    }

    function tblModel(t, E) {
      const rich = !(t === 'C' || t === 'S'), m = t === 'M';
      const cols = [{ c: 'model', l: tFn('b.c05.col.model', '模型'), key: (r) => r.model }];
      if (rich) cols.push({ c: 'n', l: tFn('b.c05.col.reqs', '请求'), w: m ? 34 : 40 });
      cols.push(
        { c: 'total', l: tFn('b.c05.col.tok', 'Token'), w: m ? 50 : 56 },
        { c: 'hit', l: tFn('b.c05.col.hit', '命中率'), w: m ? 48 : 54 },
        { c: 'costV', l: tFn('b.c05.col.cost', '费用'), w: m ? 54 : 62 }
      );
      const baseReqs = inst.st.model ? inst.D.reqs.filter((r) => (!inst.st.range || (r.n >= inst.st.range.a && r.n <= inst.st.range.b))) : E.rs;
      const rows = inst.st.model ? computeStats(baseReqs).models : E.models;
      return tableHTML('m', cols, rows, (r) => {
        const on = inst.st.model === r.model, nm = rich ? r.model : r.short;
        const mc = modelColorOf(r.model);
        const unp = tFn('b.c05.unpriced', '未定价');
        const cost = r.costV == null ? `<span class="mu">${esc(unp)}</span>` : c05FUSD(r.costV, unp) + (r.unpriced ? '<span class="mu">*</span>' : '');
        const dotHtml = on ? `<span class="mdt" style="--mc:${mc}"></span>` : '';
        return `<tr class="r${on ? ' sel' : ''}" style="--mc:${mc}" tabindex="0" data-f="model:${esc(r.model)}" data-fsp-f="model:${esc(r.model)}" aria-pressed="${on}" aria-selected="${on ? 'true' : 'false'}" title="${esc(r.model)} · 点击按该模型独立显色">` +
          `<td class="c-n">${dotHtml}${esc(nm)}</td>${rich ? `<td>${r.n}</td>` : ''}<td class="c-v">${c05FK(r.total)}</td>` +
          `<td><span class="hp" style="--c:var(--lv${c05LvOf(r.hit)})">${c05FPct(r.hit)}</span></td><td class="c-v">${cost}</td></tr>`;
      }, inst.st.model ? tFn('b.c05.noModelMatch', '当前筛选下没有该模型的请求') : tFn('b.c05.noModelRows', '暂无模型用量'));
    }

    function topCols() {
      const dk = inst.st.tok, d = dk ? C05_DIM[dk] : null;
      const c2 = dk === 'cache_write'
        ? { c: 'cw', l: dimLabel('cache_write', false), foc: 'cache_write' }
        : { c: 'fresh', l: dimLabel('fresh', false), foc: dk === 'fresh' ? 'fresh' : null };
      const c3 = { c: 'cr', l: dk === 'cache' ? dimLabel('cache', false) : dimLabel('cache', true), foc: dk === 'cache' ? 'cache' : null };
      const c4 = dk === 'thinking'
        ? { c: 'think', l: dimLabel('thinking', false), foc: 'thinking' }
        : dk === 'out'
          ? { c: 'reg', l: dimLabel('out', false), foc: 'out' }
          : { c: 'out', l: dimLabel('out', true) };
      const c5 = d
        ? { c: 'dimCost', l: tFn('b.c05.col.dimCost', '该维费用'), w: 66, key: (r) => (r.c ? r.c[d.c] : null), foc: dk, dot: false }
        : { c: 'cost', l: tFn('b.c05.col.reqCost', '单次费用'), w: 66 };
      return [{ c: 'n', l: 'R#', w: 102 }, c2, c3, c4, c5];
    }
    function topRows(t, E) {
      const lim = t === 'FS' ? 30 : Math.max(14, Math.ceil(inst.h / 20));
      const d = inst.st.tok ? C05_DIM[inst.st.tok] : null;
      return E.rs.slice().sort((a, b) => {
        if (d) {
          const ca = a.c ? a.c[d.c] : -1, cb = b.c ? b.c[d.c] : -1;
          return (cb - ca) || (b[d.tok] - a[d.tok]) || (b.total - a.total);
        }
        return ((b.cost ?? -1) - (a.cost ?? -1)) || (b.total - a.total);
      }).slice(0, lim);
    }
    function tblTop(t, E, rows) {
      const cols = topCols(), dk = inst.st.tok, d = dk ? C05_DIM[dk] : null;
      const hiStyle = d ? ` style="--c:var(${d.v})"` : '';
      const unp = tFn('b.c05.unpriced', '未定价');
      return tableHTML('top', cols, rows, (r) => {
        const on = inst.st.sel === r.n, lo = r.hit != null && r.hit < 60;
        const v2 = dk === 'cache_write' ? r.cw : r.fresh;
        const v3 = r.cr;
        const v4 = dk === 'thinking' ? r.think : dk === 'out' ? r.reg : r.out;
        const dc = d ? (r.c ? r.c[d.c] : null) : r.cost;
        const cls2 = dk === 'cache_write' || dk === 'fresh' ? ` class="dim-hi"${hiStyle}` : '';
        const cls3 = dk === 'cache' ? ` class="dim-hi"${hiStyle}` : '';
        const cls4 = dk === 'thinking' || dk === 'out' ? ` class="dim-hi"${hiStyle}` : '';
        const cls5 = d ? ` class="c-v dim-hi"${hiStyle}` : ' class="c-v"';
        return `<tr class="r${on ? ' sel' : ''}${lo ? ' wr' : ''}" tabindex="0" data-f="req:${r.n}" data-fsp-f="req:${r.n}" aria-pressed="${on}" aria-selected="${on ? 'true' : 'false'}">` +
          `<td class="c-n">R${r.n}${lo ? `<span class="lo" title="缓存命中 ${c05FPct(r.hit)}">${esc(tFn('b.c05.lowHit', '低命中'))} ${c05FPct0(r.hit)}</span>` : ''}</td>` +
          `<td${cls2}>${c05FK(v2)}</td><td${cls3}>${c05FK(v3)}</td><td${cls4}>${c05FK(v4)}</td><td${cls5}>${dc == null ? `<span class="mu">${esc(unp)}</span>` : c05FUSD(dc, unp)}</td></tr>`;
      }, tFn('b.c05.noTopRows', '当前作用范围内没有请求'));
    }

    function tblsHTML(t, E) {
      const phT = `<div class="phdr">${esc(tFn('b.c05.tbl.tokTitle', '五维账单拆解'))}<span>${c05FK(E.total)} Token · ${E.n} ${esc(tFn('b.c05.reqUnitShort', '次'))}</span></div>`;
      const phM = `<div class="phdr">${esc(tFn('b.c05.tbl.modelTitle', '模型用量与缓存命中'))}<span>${E.models.length} 个模型 · 命中 ${c05FPct(E.hit)}</span></div>`;
      if (t === 'C' || t === 'S') return `<div class="pane fsp-pane"><div class="tb">${inst.st.view === 'model' ? tblModel(t, E) : tblTok(t, E)}</div></div>`;
      if (t === 'L') return `<div class="pane fsp-pane"><div class="tb">${tblTok(t, E)}${tblModel(t, E)}</div></div>`;
      if (t === 'M') return `<div class="pane fsp-pane">${phT}<div class="tb">${tblTok(t, E)}</div></div><div class="pane fsp-pane">${phM}<div class="tb">${tblModel(t, E)}</div></div>`;
      const rows = topRows(t, E);
      const phTop = `<div class="phdr">${esc(tFn('b.c05.tbl.topTitle', '高消耗请求排行'))}<span>Top ${rows.length} / ${E.n} · 按${esc(inst.st.tok ? dimLabel(inst.st.tok, false) + '费用' : tFn('b.c05.col.reqCost', '单次费用'))}</span></div>`;
      if (t === 'XL') return `<div class="pane fsp-pane"><div class="tb">${tblTok(t, E)}${tblModel(t, E)}</div></div><div class="pane fsp-pane">${phTop}<div class="tb">${tblTop(t, E, rows)}</div></div>`;
      return `<div class="pane fsp-pane">${phT}<div class="tb">${tblTok(t, E)}</div></div><div class="pane fsp-pane">${phM}<div class="tb">${tblModel(t, E)}</div></div><div class="pane fsp-pane">${phTop}<div class="tb">${tblTop(t, E, rows)}</div></div>`;
    }

    function syncTokHl() {
      const barFoc = inst.st.tok || inst.st.hovTok;
      const hovOther = inst.st.hovTok && inst.st.hovTok !== inst.st.tok ? inst.st.hovTok : null;
      inst.el.querySelectorAll('.fsp-bar').forEach((b) => b.classList.toggle('foc', Boolean(barFoc)));
      inst.el.querySelectorAll('.sg').forEach((s) => {
        const k = s.dataset.f.slice(4);
        s.classList.toggle('on', k === (inst.st.tok || inst.st.hovTok));
        s.classList.toggle('hl', hovOther === k);
      });
      inst.el.querySelectorAll('.lgd').forEach((lg) => lg.classList.toggle('has-sel', Boolean(inst.st.tok)));
      inst.el.querySelectorAll('.lgd-b').forEach((btn) => {
        const k = btn.dataset.f.slice(4);
        btn.classList.toggle('hl', hovOther === k);
      });
      inst.el.querySelectorAll('tr[data-f^="tok:"]').forEach((tr) => {
        const k = tr.dataset.f.slice(4);
        tr.classList.toggle('hl', hovOther === k);
      });
      inst.el.querySelectorAll('tbody').forEach((tb) => {
        if (tb.querySelector('tr[data-f^="tok:"]')) tb.classList.toggle('foc', Boolean(barFoc));
        else if (tb.querySelector('tr[data-f^="model:"]')) tb.classList.toggle('foc', Boolean(inst.st.model));
      });
    }

    const SNAP_MS = 160, FADE_MS = 150, EMPTY_FADE_MS = 140, MORPH_MS = 220, ALPHA_TAU = 42;

    function visibleReqs() {
      const base = inst.D.reqs.filter(matchNoRange);
      if (!inst.st.zoom) return base;
      return base.filter((r) => r.n >= inst.st.zoom.a && r.n <= inst.st.zoom.b);
    }
    function closure05(bars, init) {
      if (!init || !init.size) return null;
      let k0 = Infinity, k1 = -Infinity;
      init.forEach((k) => { if (k < k0) k0 = k; if (k > k1) k1 = k; });
      const S = new Set();
      for (let k = k0; k <= k1; k++) S.add(k);
      return S;
    }
    function rangeBoxOf05(bars, set) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      set.forEach((k) => {
        const b = bars[k];
        x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x + b.w);
        y0 = Math.min(y0, b.topY); y1 = Math.max(y1, b.botY);
      });
      let gl = Infinity, gr = Infinity;
      bars.forEach((b, k) => {
        if (set.has(k)) return;
        if (b.x + b.w <= x0) gl = Math.min(gl, x0 - (b.x + b.w));
        if (b.x >= x1) gr = Math.min(gr, b.x - x1);
      });
      const pl = Math.min(1.5, gl / 2), pr = Math.min(1.5, gr / 2);
      return { x: x0 - pl, y: y0 - 0.5, w: (x1 - x0) + pl + pr, h: (y1 - y0) + 1 };
    }
    function marqueeRect05(G, B) {
      const xl = G.x0, xr = G.x0 + G.pw, yt = G.top0, yb = G.bot;
      const ax = clamp(B.xa, xl, xr), bx = clamp(B.xb, xl, xr), ay = clamp(B.ya, yt, yb), by = clamp(B.yb, yt, yb);
      return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
    }
    function brushInit05(G, B) {
      const S = new Set();
      if (B.mode === 'new') {
        const m = marqueeRect05(G, B);
        G.bars.forEach((b, k) => {
          if (b.x < m.x + m.w && b.x + b.w > m.x && b.topY < m.y + m.h && b.botY > m.y) S.add(k);
        });
        return S;
      }
      const a = Math.min(B.xa, B.xb), b = Math.max(B.xa, B.xb);
      G.bars.forEach((r, k) => { if (r.x + r.w >= a && r.x <= b) S.add(k); });
      if (!S.size && G.bars.length) {
        let best = 0, bd = Infinity, mid = (a + b) / 2;
        G.bars.forEach((r, k) => { const d = Math.abs(r.x + r.w / 2 - mid); if (d < bd) { bd = d; best = k; } });
        S.add(best);
      }
      return S;
    }

    function kick05() {
      if (inst.raf || inst.destroyed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { inst.pausedByHidden = true; return; }
      if (!inst.el.isConnected || (inst.el.clientWidth === 0 && inst.el.clientHeight === 0)) return;
      inst.raf = requestAnimationFrame((now) => {
        inst.raf = 0;
        if (inst.destroyed) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { inst.pausedByHidden = true; return; }
        if (inst.pg && paintChart05(now)) kick05();
      });
    }

    function drawScope05() {
      const cv = inst.el.querySelector('canvas[data-fsp-v="scope"]');
      inst.scG = null;
      if (!cv || inst.tier === 'XS') return;
      const shared = inst.sharedCss;
      const dpr = window.devicePixelRatio || 1;
      let W = 0, H = 0;
      if (shared && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW; H = cv._fspCssH;
      } else {
        W = cv.clientWidth; H = cv.clientHeight;
        if (W > 0 && H > 0) { cv._fspCssW = W; cv._fspCssH = H; }
      }
      if (!W || !H) return;
      const PW = round(W * dpr), PH = round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const scBg = inst.scBg || (inst.scBg = document.createElement('canvas'));
      if (scBg.width !== PW || scBg.height !== PH) { scBg.width = PW; scBg.height = PH; }
      const x = scBg.getContext('2d');
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, W, H);
      const cs = shared ? null : getComputedStyle(inst.el), g = (k) => (shared ? shared.get(k) : cs.getPropertyValue(k).trim());
      const x0 = 40, pw = Math.max(24, W - x0 - 6);
      const spanSec = inst.D.spanSec || 90;
      const channels = [
        { label: 'tok/s', col: g('--lv1') || '#338CED' },
        { label: 'hit%', col: g('--lv2') || '#00A888' },
        { label: '$/min', col: g('--lv3') || '#E0A028' }
      ];
      cv._scopeTri = true;
      cv._scopeChannels = channels.map((c) => c.label);
      cv._axisLeft = x0;
      cv._brush = { kind: 'time', x0, pw, t0: -spanSec, t1: 0 };
      cv._hit = null;

      const list = visibleReqs();
      const chH = H / 3;
      const tpsArr = list.map((r) => Math.max(0, Number(r.tps || 0)));
      const hitArr = list.map((r) => Math.max(0, Math.min(100, Number(r.hit ?? 0))));
      const cpmArr = list.map((r) => {
        const c = r.cost != null ? r.cost : ((r.total || 0) * 0.0000015);
        return Math.max(0.01, (c / Math.max(0.4, r.durSec || 2)) * 60);
      });
      const maxTps = Math.max(60, ...tpsArr);
      const maxCpm = Math.max(0.15, ...cpmArr);
      const series = [
        tpsArr.map((v) => clamp(v / maxTps, 0.08, 1)),
        hitArr.map((v) => clamp(v / 100, 0.08, 1)),
        cpmArr.map((v) => clamp(v / maxCpm, 0.14, 1))
      ];
      const ends = [];
      x.font = `400 8.5px ${FF}`;
      x.textAlign = 'right';
      x.textBaseline = 'middle';
      channels.forEach((ch, ci) => {
        const yTop = ci * chH + 2;
        const yBot = (ci + 1) * chH - 2;
        const bandH = Math.max(8, yBot - yTop);
        if (ci > 0) {
          x.strokeStyle = g('--line');
          x.lineWidth = 1;
          x.beginPath(); x.moveTo(x0, round(ci * chH) + 0.5); x.lineTo(x0 + pw, round(ci * chH) + 0.5); x.stroke();
        }
        x.fillStyle = ch.col;
        x.fillText(ch.label, x0 - 6, yTop + bandH * 0.5);
        const vals = series[ci];
        if (!vals.length) {
          x.strokeStyle = ch.col; x.globalAlpha = 0.45; x.lineWidth = 1.25;
          x.beginPath(); x.moveTo(x0, yTop + bandH * 0.5); x.lineTo(x0 + pw, yTop + bandH * 0.5); x.stroke();
          x.globalAlpha = 1;
          ends.push({ x: x0 + pw - 3, y: yTop + bandH * 0.5, col: ch.col });
          return;
        }
        const pts = vals.map((u, idx) => {
          const px = vals.length === 1 ? x0 + pw * 0.5 : x0 + (idx / (vals.length - 1)) * (pw - 4);
          const py = yBot - u * (bandH - 2);
          return [px, py];
        });
        x.beginPath();
        x.moveTo(pts[0][0], yBot);
        pts.forEach((p) => x.lineTo(p[0], p[1]));
        x.lineTo(pts[pts.length - 1][0], yBot);
        x.closePath();
        x.fillStyle = ch.col;
        x.globalAlpha = 0.16;
        x.fill();
        x.globalAlpha = 0.95;
        x.strokeStyle = ch.col;
        x.lineWidth = 1.5;
        x.lineJoin = 'round';
        x.beginPath();
        pts.forEach((p, idx) => (idx ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
        x.stroke();
        x.globalAlpha = 1;
        const lastP = pts[pts.length - 1];
        ends.push({ x: clamp(lastP[0], x0 + pw * 0.88, W - 3.5), y: lastP[1], col: ch.col });
      });
      const ctx = cv.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, PW, PH);
      ctx.drawImage(scBg, 0, 0);
      inst.scG = { W, H, dpr, cv, ctx, x0, pw, ends };
    }

    function drawChart05() {
      if (inst.raf) { cancelAnimationFrame(inst.raf); inst.raf = 0; }
      const cv = inst.tier === 'XS'
        ? inst.el.querySelector('canvas[data-fsp-v="scope"]')
        : inst.el.querySelector('canvas[data-fsp-v="tokbars"]');
      const prevBars = inst.lastBars;
      const prevModeKey = `${inst.prevTok || ''}|${inst.prevModel || ''}`;
      inst.pg = null;
      if (!cv) return;
      const shared = inst.sharedCss;
      const dpr = window.devicePixelRatio || 1;
      let W = 0, H = 0;
      if (shared && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW; H = cv._fspCssH;
      } else {
        W = cv.clientWidth; H = cv.clientHeight;
        if (W > 0 && H > 0) { cv._fspCssW = W; cv._fspCssH = H; }
      }
      if (!W || !H) return;
      const PW = round(W * dpr), PH = round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const bg = inst.bg || (inst.bg = document.createElement('canvas'));
      if (bg.width !== PW || bg.height !== PH) { bg.width = PW; bg.height = PH; }
      const x = bg.getContext('2d');
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, W, H);

      const cs = shared ? null : getComputedStyle(inst.el), g = (k) => (shared ? shared.get(k) : cs.getPropertyValue(k).trim());
      const list = visibleReqs();
      const tok = inst.st.tok, dim = tok ? C05_DIM[tok] : null;
      const soloModel = !dim && inst.st.model ? inst.st.model : null;
      const soloModelCol = soloModel ? modelColorOf(soloModel) : null;
      const valOf = (r) => (dim ? r[dim.tok] : r.total);
      const curModeKey = `${tok || ''}|${inst.st.model || ''}`;

      if (inst.tier === 'XS') {
        const N = list.length;
        if (!N) return;
        const peak = Math.max(0, ...list.map(valOf)), yMax = peak > 0 ? peak / 0.90 : 1000;
        const cols = Object.fromEntries(C05_DIMS.map((d) => [d.k, g(d.v)]));
        const padX = 2, pw = Math.max(10, W - padX * 2), bot = H - 2, plotH = H - 4;
        const step = pw / N;
        let prevR = -Infinity;
        for (let k = 0; k < N; k++) {
          const r = list[k];
          const bx = Math.max(round(padX + k * step), prevR + 1);
          if (bx > W - padX - 1) break;
          const nx = k < N - 1 ? round(padX + (k + 1) * step) : W - padX;
          const bw = Math.min(8, Math.max(1, nx - bx - 1));
          if (dim || soloModel) {
            const val = valOf(r);
            const colFill = dim ? cols[dim.k] : soloModelCol;
            if (val > 0) {
              const th = Math.max(2, round(val / yMax * plotH));
              x.globalAlpha = 1; x.fillStyle = colFill; x.fillRect(bx, bot - th, bw, th);
            } else {
              x.globalAlpha = 0.22; x.fillStyle = colFill; x.fillRect(bx, bot - 1, bw, 1);
            }
          } else {
            const th = Math.max(2, round(r.total / yMax * plotH));
            let acc = 0, prevPy = bot;
            x.globalAlpha = 1;
            for (const dk of C05_STACK) {
              const val = r[C05_DIM[dk].tok]; if (!(val > 0)) continue;
              acc += val;
              const py = bot - round(acc / r.total * th);
              const sh = prevPy - py;
              if (sh > 0) { x.fillStyle = cols[dk]; x.fillRect(bx, py, bw, sh); prevPy = py; }
            }
          }
          prevR = bx + bw;
        }
        x.globalAlpha = 1;
        const ctx = cv.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, PW, PH); ctx.drawImage(bg, 0, 0);
        return;
      }

      const peak = list.length ? Math.max(...list.map(valOf)) : 0;
      const yMax = peak > 0 ? peak / 0.90 : (dim ? 1000 : 100000);
      x.font = `400 9.5px ${FF}`;
      const yLabelMax = c05FK(yMax);
      const ax = clamp(Math.ceil(x.measureText(yLabelMax).width) + 12, 32, 44);
      const mr = 8, x0 = ax, pw = Math.max(20, W - x0 - mr);
      const top0 = H >= 110 ? 10 : 6, axBot = H >= 110 ? 19 : 17;
      const bot = H - axBot, plotH = Math.max(24, bot - top0);

      const tickCount = plotH >= 150 ? 4 : plotH >= 80 ? 3 : 2;
      const stepY = niceStep(yMax / (tickCount + 0.35));
      x.textAlign = 'right'; x.textBaseline = 'middle';
      const yOf = (v) => bot - (v / yMax) * plotH;
      for (let v = stepY; v <= yMax * 0.996; v += stepY) {
        const yy = round(yOf(v)) + 0.5;
        if (yy < top0 + 1) continue;
        x.strokeStyle = g('--line'); x.lineWidth = 1;
        x.beginPath(); x.moveTo(x0, yy); x.lineTo(x0 + pw, yy); x.stroke();
        x.fillStyle = g('--t3'); x.fillText(c05FK(v), x0 - 6, yy);
      }
      x.strokeStyle = g('--line-2'); x.lineWidth = 1;
      x.beginPath(); x.moveTo(x0, bot + 0.5); x.lineTo(x0 + pw, bot + 0.5); x.stroke();
      x.fillStyle = g('--t3'); x.fillText('0', x0 - 6, bot);

      const dimCols = Object.fromEntries(C05_DIMS.map((d) => [d.k, g(d.v)]));
      const G = inst.pg = {
        W, H, dpr, cv, ctx: cv.getContext('2d'), x0, pw, top0, bot, plotH, yMax, peak, dim: tok, soloModel,
        peakRatio: peak > 0 ? round(peak / yMax * plotH) / plotH : 0,
        bars: [], idx: new Map(), selBox: null, hoverBox: null, rangeBox: null, drawBox: null,
        rubber: null, readout: null, rk: null, rkSet: null, liveK: null, sk: -1, hk: -1,
        col: { sel: g('--sel'), t1: g('--t1'), t2: g('--t2'), t3: g('--t3'), warn: g('--warn'), raise: g('--raise'), line2: g('--line-2') }
      };

      if (!list.length) {
        inst.morph = null; inst.prevTok = tok; inst.prevModel = inst.st.model; inst.noMorph = false; inst.lastBars = null;
        if (paintChart05()) kick05();
        return;
      }

      const N = list.length, slot = pw / N, bars = [];
      const sparse = slot > 28;
      let prevR = -Infinity;
      for (let k = 0; k < N; k++) {
        const r = list[k];
        let bx, bw;
        if (sparse) {
          bw = Math.min(24, Math.max(4, Math.floor(slot * 0.56)));
          bx = round(x0 + (k + 0.5) * slot - bw / 2);
          if (bx <= prevR) bx = prevR + 1;
        } else {
          bx = Math.max(round(x0 + k * slot), prevR + 1);
          const nx = k < N - 1 ? round(x0 + (k + 1) * slot) : x0 + pw;
          const gap = slot >= 7 ? Math.max(2, round(slot * 0.22)) : 1;
          bw = Math.min(24, Math.max(1, nx - bx - gap));
        }
        if (bx >= x0 + pw) break;
        if (bx + bw > x0 + pw) bw = Math.max(1, x0 + pw - bx);
        prevR = bx + bw;

        let totalH, topY, zero = false;
        const segs = [];
        if (dim || soloModel) {
          const val = valOf(r);
          const colFill = dim ? dimCols[dim.k] : soloModelCol;
          const segKey = dim ? dim.k : 'model';
          if (!(val > 0)) {
            zero = true; totalH = 1; topY = bot - 1;
            segs.push({ k: segKey, y: topY, h: 1, val: 0, col: colFill, zero: true });
          } else {
            totalH = Math.max(2, round((val / yMax) * plotH));
            topY = bot - totalH;
            segs.push({ k: segKey, y: topY, h: totalH, val, col: colFill, zero: false });
          }
        } else {
          totalH = Math.max(3, round((r.total / yMax) * plotH));
          topY = bot - totalH;
          let acc = 0, prevPy = bot;
          for (const dk of C05_STACK) {
            const val = r[C05_DIM[dk].tok];
            if (!(val > 0)) continue;
            acc += val;
            const py = bot - round((acc / r.total) * totalH);
            const sh = prevPy - py;
            if (sh > 0) { segs.push({ k: dk, y: py, h: sh, val, col: dimCols[dk] }); prevPy = py; }
          }
          if (segs.length && segs[segs.length - 1].y > topY) {
            const topSeg = segs[segs.length - 1];
            topSeg.h += topSeg.y - topY; topSeg.y = topY;
          }
        }
        bars.push({
          k: bars.length, x: bx, y: topY, w: bw, h: totalH, topY, botY: bot,
          targetTopY: topY, targetH: totalH, targetSegs: segs, zero, r, n: r.n, segs
        });
      }
      G.bars = bars;
      G.idx = new Map(bars.map((b, k) => [b.n, k]));
      cv._tokbarsYMax = yMax;
      cv._tokbarsSolo = tok || null;
      cv._brush = { kind: 'req', x0, pw, st: Math.max(1, slot), per: 1 };
      cv._hit = null;

      if (!inst.noMorph && !isReducedMotion() && inst.prevTok !== undefined && prevModeKey !== curModeKey && prevBars && prevBars.size && bars.length) {
        inst.morph = { t0: performance.now(), dur: MORPH_MS, from: prevBars };
      } else {
        inst.morph = null;
      }
      inst.noMorph = false;
      inst.prevTok = tok;
      inst.prevModel = inst.st.model;

      x.font = `400 9.5px ${FF}`; x.textAlign = 'center'; x.textBaseline = 'top'; x.fillStyle = g('--t3');
      const maxLabels = Math.max(2, Math.floor(pw / 46));
      const stepIdx = Math.max(1, Math.ceil(bars.length / maxLabels));
      let lastLabR = -Infinity;
      const putXLab = (b, force) => {
        const lb = 'R' + b.n, tw = x.measureText(lb).width;
        const cx = clamp(b.x + b.w / 2, x0 + tw / 2, x0 + pw - tw / 2);
        if (!force && cx - tw / 2 < lastLabR + 10) return;
        if (force && cx - tw / 2 < lastLabR + 6) return;
        x.fillText(lb, cx, bot + (axBot >= 19 ? 5 : 4.5));
        lastLabR = cx + tw / 2;
      };
      for (let k = 0; k < bars.length; k += stepIdx) putXLab(bars[k], false);
      if (bars.length > 1) putXLab(bars[bars.length - 1], true);

      const alertSet = new Set(eff().alert.spikes.map((r) => r.n));
      if (alertSet.size) {
        x.fillStyle = g('--warn');
        for (const b of bars) { if (alertSet.has(b.n)) x.fillRect(b.x, bot + 1, Math.max(2, b.w), 2); }
      }

      let RS = null;
      if (inst.st.range) {
        const init = new Set();
        bars.forEach((b, k) => { if (b.n >= inst.st.range.a && b.n <= inst.st.range.b) init.add(k); });
        RS = init.size ? closure05(bars, init) : null;
      }
      G.rkSet = RS; G.rk = RS ? [...RS].sort((a, b) => a - b) : null;
      G.rangeBox = RS ? rangeBoxOf05(bars, RS) : null;
      if (paintChart05()) kick05();
    }

    function paintChart05(now = performance.now()) {
      const G = inst.pg; if (!G) return false;
      const x = G.ctx, col = G.col, bars = G.bars, RM = isReducedMotion();
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1;
      x.clearRect(0, 0, G.cv.width, G.cv.height);
      x.drawImage(inst.bg, 0, 0);
      x.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
      if (!bars.length) return false;

      let more = false, morphE = 1;
      if (inst.morph) {
        const p = (now - inst.morph.t0) / inst.morph.dur;
        if (p >= 1 || RM) {
          for (let k = 0; k < bars.length; k++) {
            const b = bars[k];
            b.h = b.targetH; b.y = b.targetTopY; b.topY = b.targetTopY; b.segs = b.targetSegs;
          }
          G.rangeBox = G.rkSet ? rangeBoxOf05(bars, G.rkSet) : null;
          inst.morph = null;
        } else {
          morphE = EASE(clamp(p, 0, 1));
          more = true;
          for (let k = 0; k < bars.length; k++) {
            const b = bars[k];
            const pr = inst.morph.from.get(b.n);
            const fh = pr ? pr.h : 2;
            const ch = Math.max(1, fh + (b.targetH - fh) * morphE);
            const cTop = b.botY - ch;
            b.h = ch; b.y = cTop; b.topY = cTop;
            if (G.dim || G.soloModel) {
              b.segs = [Object.assign({}, b.targetSegs[0], { y: cTop, h: ch })];
            } else {
              const ratio = b.targetH > 0 ? ch / b.targetH : 1;
              const mSegs = [];
              let prevPy = b.botY;
              for (let si = 0; si < b.targetSegs.length; si++) {
                const ts = b.targetSegs[si];
                const isLast = si === b.targetSegs.length - 1;
                const ny = isLast ? cTop : b.botY - (b.botY - ts.y) * ratio;
                const nh = Math.max(0, prevPy - ny);
                if (nh > 0) { mSegs.push(Object.assign({}, ts, { y: ny, h: nh })); prevPy = ny; }
              }
              b.segs = mSegs;
            }
          }
          if (G.rkSet) G.rangeBox = rangeBoxOf05(bars, G.rkSet);
        }
      }

      const B = inst.st.brush && inst.st.brush.moved ? inst.st.brush : null;
      const live = B ? brushInit05(G, B) : null;
      G.liveK = live ? [...live].sort((a, b) => a - b) : null;
      const RS = live || G.rkSet;
      const hk = G.hk = !B && inst.st.hov != null && inst.st.hov < bars.length ? inst.st.hov : -1;
      const sk = G.sk = inst.st.sel != null && G.idx.has(inst.st.sel) ? G.idx.get(inst.st.sel) : -1;
      const outline = (b) => (b ? { x: b.x - 0.5, y: b.topY - 0.5, w: b.w + 1, h: b.h + 1 } : null);
      G.selBox = outline(bars[sk]); G.hoverBox = outline(bars[hk]);

      let rub = null, box = null, boxA = 1;
      G.rubber = null; G.readout = null;
      if (B && B.mode === 'new') {
        rub = G.rubber = marqueeRect05(G, B);
      } else if (B) {
        const a = clamp(Math.min(B.xa, B.xb), G.x0, G.x0 + G.pw), b = clamp(Math.max(B.xa, B.xb), G.x0, G.x0 + G.pw);
        const ry = B.vy ? B.vy[0] : G.top0, rh = B.vy ? B.vy[1] : G.plotH;
        rub = G.rubber = { x: a, y: ry, w: b - a, h: rh };
      } else if (G.rangeBox) {
        box = G.rangeBox;
        if (inst.snap) {
          const p = (now - inst.snap.t0) / SNAP_MS;
          if (p >= 1 || RM) inst.snap = null;
          else { box = lerpBox(inst.snap.from, G.rangeBox, EASE(p)); more = true; }
        }
      } else if (inst.fade) {
        const p = (now - inst.fade.t0) / (inst.fade.dur || FADE_MS);
        if (p >= 1 || RM) inst.fade = null;
        else { box = inst.fade.box; boxA = 1 - EASE(p); more = true; }
      }
      G.drawBox = G.rangeBox && !B ? box : null;

      const dk = inst.th !== 'light';
      if (rub) { x.globalAlpha = dk ? 0.055 : 0.045; x.fillStyle = col.t1; x.beginPath(); x.roundRect(rub.x, rub.y, rub.w, rub.h, 2); x.fill(); }
      else if (box) { x.globalAlpha = boxA; x.fillStyle = col.sel; x.beginPath(); x.roundRect(box.x, box.y, box.w, box.h, 3); x.fill(); }
      x.globalAlpha = 1;

      const dt = inst.lp ? Math.min(80, Math.max(0, now - inst.lp)) : 1e3; inst.lp = now;
      const kk = RM ? 1 : 1 - Math.exp(-dt / ALPHA_TAU);
      const dimHoverFocus = (!G.dim && !G.soloModel) ? inst.st.hovTok : null;

      for (let k = 0; k < bars.length; k++) {
        const b = bars[k];
        let targetA = 1;
        if (RS && !RS.has(k) && k !== sk) targetA = 0.22;
        if (hk >= 0 && k !== hk && k !== sk && targetA === 1) targetA = 0.78;
        let cur = inst.al.get(b.n);
        if (cur === undefined || Math.abs(cur - targetA) < 0.004) cur = targetA;
        else { cur += (targetA - cur) * kk; if (Math.abs(cur - targetA) < 0.004) cur = targetA; else more = true; }
        inst.al.set(b.n, cur);

        const segs = b.segs, lastIdx = segs.length - 1;
        if ((G.dim || G.soloModel) && b.zero) {
          const sg = segs[0];
          const zA = inst.morph ? (1 - 0.78 * morphE) : 0.22;
          x.globalAlpha = cur * zA; x.fillStyle = sg.col; x.fillRect(b.x, sg.y, b.w, sg.h);
          continue;
        }
        for (let si = 0; si <= lastIdx; si++) {
          const sg = segs[si];
          const dimA = dimHoverFocus && sg.k !== dimHoverFocus ? 0.18 : 1;
          x.globalAlpha = cur * dimA;
          x.fillStyle = sg.col;
          if (si === lastIdx && b.w >= 4 && sg.h >= 2) {
            x.beginPath(); x.roundRect(b.x, sg.y, b.w, sg.h, [1.5, 1.5, 0, 0]); x.fill();
          } else {
            x.fillRect(b.x, sg.y, b.w, sg.h);
          }
        }
      }
      x.globalAlpha = 1;

      if (rub) {
        x.strokeStyle = col.t1; x.lineWidth = 1;
        if (B.mode !== 'new') {
          x.globalAlpha = 0.48;
          x.beginPath(); x.moveTo(rub.x, G.top0); x.lineTo(rub.x, G.bot); x.moveTo(rub.x + rub.w, G.top0); x.lineTo(rub.x + rub.w, G.bot); x.stroke();
        }
        x.globalAlpha = dk ? 0.52 : 0.45;
        x.beginPath(); x.roundRect(rub.x, rub.y, rub.w, rub.h, 2); x.stroke();
        let txt = '0 次命中';
        if (live && live.size) {
          const ks = G.liveK, a = bars[ks[0]].n, b2 = bars[ks[ks.length - 1]].n;
          const rngTxt = a === b2 ? `R${a}` : `R${a}–R${b2}`;
          if (G.dim) {
            const d = C05_DIM[G.dim];
            let tokSum = 0, costSum = 0, priced = 0;
            for (const ki of ks) { const rr = bars[ki].r; tokSum += rr[d.tok]; if (rr.c != null) { costSum += rr.c[d.c]; priced++; } }
            txt = `${rngTxt} · ${ks.length} 次 · ${dimLabel(d.k, true)} ${c05FK(tokSum)}${priced ? ' · ' + c05FUSD(costSum) : ''}`;
          } else {
            let costSum = 0, priced = 0;
            for (const ki of ks) { const rr = bars[ki].r; if (rr.cost != null) { costSum += rr.cost; priced++; } }
            txt = `${rngTxt} · ${ks.length} 次${priced ? ' · ≈' + c05FUSD(costSum) : ''}`;
          }
        }
        x.font = `450 9.5px ${FF}`;
        const tw = x.measureText(txt).width, pw2 = Math.ceil(tw) + 10, ph = 14;
        const px = clamp(rub.x + rub.w / 2 - pw2 / 2, G.x0, G.x0 + G.pw - pw2);
        const py = rub.y - ph - 3 >= 1 ? rub.y - ph - 3 : Math.min(G.bot - ph - 2, rub.y + 3);
        x.globalAlpha = 1; x.fillStyle = col.raise; x.beginPath(); x.roundRect(px, py, pw2, ph, 4); x.fill(); x.strokeStyle = col.line2; x.stroke();
        x.fillStyle = col.t1; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, px + pw2 / 2, py + ph / 2 + 0.5);
        G.readout = { txt, x: px, y: py, w: pw2, h: ph };
      } else if (box) {
        x.globalAlpha = boxA; x.strokeStyle = col.t2; x.lineWidth = 1;
        x.beginPath(); x.roundRect(box.x, box.y, box.w, box.h, 3); x.stroke();
        if (G.rangeBox) {
          const hh = Math.max(6, Math.min(14, round(box.h) - 6)), hy = round(box.y + box.h / 2 - hh / 2);
          x.fillStyle = col.t1;
          x.globalAlpha = boxA * (inst.hz === 'L' ? 1 : 0.6); x.beginPath(); x.roundRect(round(box.x) - 1, hy, 2, hh, 1); x.fill();
          x.globalAlpha = boxA * (inst.hz === 'R' ? 1 : 0.6); x.beginPath(); x.roundRect(round(box.x + box.w) - 1, hy, 2, hh, 1); x.fill();
        }
        x.globalAlpha = 1;
      }

      x.strokeStyle = col.t1; x.lineWidth = 1;
      if (G.hoverBox && hk !== sk) { const s = G.hoverBox; x.globalAlpha = 0.58; x.beginPath(); x.roundRect(s.x, s.y, s.w, s.h, 2); x.stroke(); x.globalAlpha = 1; }
      if (G.selBox) { const s = G.selBox; x.beginPath(); x.roundRect(s.x, s.y, s.w, s.h, 2); x.stroke(); }

      inst.lastBars = new Map(bars.map((b) => [b.n, { h: b.h, topY: b.topY, botY: b.botY }]));
      return more;
    }

    function zoneAt05(G, xx, yy) {
      const r = G && G.rangeBox; if (!r) return null;
      if (yy < r.y - 4 || yy > r.y + r.h + 4) return null;
      const tol = Math.max(2, Math.min(5, r.w / 3));
      if (Math.abs(xx - r.x) <= tol) return 'L';
      if (Math.abs(xx - (r.x + r.w)) <= tol) return 'R';
      if (xx > r.x && xx < r.x + r.w && yy >= r.y && yy <= r.y + r.h) return 'M';
      return null;
    }
    function barAt05(G, xx, yy) {
      if (!G || !G.bars.length) return -1;
      for (let k = 0; k < G.bars.length; k++) {
        const b = G.bars[k];
        const hitTop = b.zero ? Math.min(b.topY - 1, b.botY - 6) : b.topY - 1;
        if (xx >= b.x - 0.5 && xx <= b.x + b.w + 0.5 && yy >= hitTop && yy <= b.botY + 1) return k;
      }
      return -1;
    }
    function cvPt05(G, rect, cx, cy) {
      return [(cx - rect.left) * (G.W / Math.max(1, rect.width)), (cy - rect.top) * (G.H / Math.max(1, rect.height))];
    }
    function clearRange05() {
      if (!inst.st.range && !inst.st.zoom) return;
      const G = inst.pg;
      if (G && (G.drawBox || G.rangeBox)) inst.fade = { box: Object.assign({}, G.drawBox || G.rangeBox), t0: performance.now(), dur: FADE_MS };
      inst.snap = null; inst.st.range = null; inst.st.zoom = null;
      render();
    }
    function barTipText05(r) {
      const unp = tFn('b.c05.unpriced', '未定价');
      if (inst.st.tok) {
        const d = C05_DIM[inst.st.tok], v = r[d.tok];
        const pct = r.total > 0 ? v / r.total * 100 : 0;
        const dc = r.c ? r.c[d.c] : null;
        const lines = [
          `R${r.n} · ${r.model}`,
          `${dimLabel(d.k, false)} ${c05FK(v)} (${c05FPct(pct)}) · ${dc == null ? unp : c05FUSD(dc, unp)}${inst.st.tok === 'cache_write' && r.spike ? ' · 断缓重写' : ''}`,
          `该轮总计 ${c05FK(r.total)} Token · 总费用 ${r.cost == null ? unp : c05FUSD(r.cost, unp)}`
        ];
        if (r.hit != null) lines.push(`缓存命中 ${c05FPct(r.hit)} · 输出合计 ${c05FK(r.out)}`);
        return lines.join('\n');
      }
      const lines = [`R${r.n} · ${r.model}`, `总计 ${c05FK(r.total)} Token · 费用 ${r.cost == null ? unp : c05FUSD(r.cost, unp)}`];
      lines.push(`读缓存 ${c05FK(r.cr)} (${c05FPct(r.hit)}) · 新增 ${c05FK(r.fresh)}`);
      if (r.cw > 0) lines.push(`缓存写入 ${c05FK(r.cw)}${r.spike ? ' · 断缓重写尖峰' : ''}`);
      lines.push(`输出 ${c05FK(r.reg)} · 思考 ${c05FK(r.think)}`);
      return lines.join('\n');
    }

    function showTip05(txt, cx, cy, anchorEl) {
      if (!inst.tipEl || !txt || (inst.st.brush && inst.st.brush.moved)) { hideTip05(); return; }
      inst.tipEl.classList.toggle('th-light', inst.th === 'light');
      inst.tipEl.classList.toggle('th-dark', inst.th !== 'light');
      inst.tipEl.textContent = txt;
      inst.tipEl.hidden = false;
      inst.tipEl.classList.add('on');
      inst.tipEl.setAttribute('aria-hidden', 'false');
      inst.tipOn = true;
      let baseTopY = cy - 10;
      const cmpEl = anchorEl && anchorEl.closest ? anchorEl.closest('.cmp') : null;
      if (cmpEl) baseTopY = Math.min(baseTopY, cmpEl.getBoundingClientRect().top - 24);
      if (__AGFspPlaceFixedTip) {
        __AGFspPlaceFixedTip(inst.tipEl, {
          mode: 'cursor',
          anchorEl: anchorEl || inst.el,
          clientX: cx,
          clientY: cy,
          baseTopY,
          preferAbove: true,
          gapX: 12,
          belowGapY: 14,
          pad: 8,
          maxWidthCap: 280,
          fallbackW: 220,
          fallbackH: 64
        });
      } else {
        const r = inst.tipEl.getBoundingClientRect();
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const lx = clamp(cx + 12, 8, Math.max(8, vw - r.width - 8));
        const ly = baseTopY - r.height >= 8
          ? clamp(baseTopY - r.height, 8, Math.max(8, vh - r.height - 8))
          : clamp(cy + 14, 8, Math.max(8, vh - r.height - 8));
        inst.tipEl.style.transform = `translate3d(${round(lx)}px,${round(ly)}px,0)`;
      }
    }
    function hideTip05() {
      if (!inst.tipEl) return;
      inst.tipOn = false;
      inst.tipEl.classList.remove('on');
      inst.tipEl.setAttribute('aria-hidden', 'true');
      inst.tipEl.hidden = true;
    }

    function bindCanvas05() {
      const cv = inst.el.querySelector('canvas[data-fsp-v="tokbars"]');
      if (!cv || inst.tier === 'XS' || cv._agp05Bound) return;
      cv._agp05Bound = true;
      cv.addEventListener('mousemove', (e) => {
        const G = inst.pg; if (!G || !G.bars.length) return;
        const rect = cv.getBoundingClientRect(), [xx, yy] = cvPt05(G, rect, e.clientX, e.clientY);
        const hk = barAt05(G, xx, yy);
        cv._hit = hk >= 0 ? `req:${G.bars[hk].n}` : null;
      });
      cv.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !inst.pg || !inst.pg.bars.length) return;
        const G = inst.pg, rect = cv.getBoundingClientRect(), [xx, yy] = cvPt05(G, rect, e.clientX, e.clientY);
        if (xx < G.x0 - 4 || xx > G.x0 + G.pw + 4 || yy < G.top0 - 4 || yy > G.bot + 4) return;
        hideTip05();
        try { cv.setPointerCapture(e.pointerId); } catch (_) {}
        const z = zoneAt05(G, xx, yy);
        let mode = 'new', xa = xx, xb = xx, ya = yy, yb = yy, vy = null, spanW = 0, anchorOff = 0;
        if ((z === 'L' || z === 'R') && G.rangeBox) {
          mode = z; const R = G.rangeBox; xa = z === 'L' ? R.x + R.w : R.x; xb = xx; vy = [R.y, R.h];
        } else if (z === 'M' && G.rangeBox) {
          mode = 'move'; const R = G.rangeBox; xa = R.x; xb = R.x + R.w; spanW = R.w; anchorOff = xx - R.x; vy = [R.y, R.h];
        }
        inst.st.brush = { pid: e.pointerId, el: cv, rect, mode, x0: xx, y0: yy, xa, xb, ya, yb, vy, spanW, anchorOff, moved: false };
        inst.snap = null; inst.fade = null;
      });
      const cancelBrush05 = (expectedPid) => {
        const B = inst.st.brush;
        if (!B) return;
        if (expectedPid != null && B.pid !== expectedPid) return;
        inst.st.brush = null;
        document.body.classList.remove('agp-b-dragging');
        try { B.el.releasePointerCapture(B.pid); } catch (_) {}
        if (paintChart05()) kick05();
      };
      inst._cancelBrush05 = () => cancelBrush05(null);
      cv.addEventListener('pointermove', (e) => {
        const G = inst.pg; if (!G || !G.bars.length) return;
        const B = inst.st.brush;
        if (B && B.pid === e.pointerId) {
          if (e.isTrusted !== false && e.pointerType === 'mouse' && e.buttons === 0) {
            cancelBrush05(e.pointerId);
            return;
          }
          const [xx, yy] = cvPt05(G, B.rect, e.clientX, e.clientY);
          if (!B.moved) {
            if (Math.hypot(xx - B.x0, yy - B.y0) <= 3) return;
            B.moved = true;
            document.body.style.setProperty('--agp-b-drag-cur', B.mode === 'L' || B.mode === 'R' ? 'ew-resize' : 'grabbing');
            document.body.classList.add('agp-b-dragging');
          }
          if (B.mode === 'new') { B.xb = xx; B.yb = yy; }
          else if (B.mode === 'L' || B.mode === 'R') { B.xb = clamp(xx, G.x0, G.x0 + G.pw); }
          else if (B.mode === 'move') {
            const nx = clamp(xx - B.anchorOff, G.x0, G.x0 + G.pw - B.spanW);
            B.xa = nx; B.xb = nx + B.spanW;
          }
          if (paintChart05()) kick05();
          return;
        }
        const rect = cv.getBoundingClientRect(), [xx, yy] = cvPt05(G, rect, e.clientX, e.clientY);
        const z = zoneAt05(G, xx, yy), oldHz = inst.hz;
        inst.hz = z;
        let hk = -1, cur = 'default';
        if (z === 'L' || z === 'R') cur = 'ew-resize';
        else if (z === 'M') { hk = barAt05(G, xx, yy); cur = hk >= 0 ? 'pointer' : 'grab'; }
        else if (xx >= G.x0 && xx <= G.x0 + G.pw && yy >= G.top0 && yy <= G.bot) {
          hk = barAt05(G, xx, yy); cur = hk >= 0 ? 'pointer' : 'grab';
        }
        if (cv.style.cursor !== cur) cv.style.cursor = cur;
        const prevH = inst.st.hov != null ? inst.st.hov : -1;
        if (hk !== prevH || oldHz !== inst.hz) {
          inst.st.hov = hk >= 0 ? hk : null;
          if (paintChart05()) kick05();
        }
        if (hk >= 0) showTip05(barTipText05(G.bars[hk].r), e.clientX, e.clientY, null);
        else hideTip05();
      });
      const finishBrush = (e) => {
        const B = inst.st.brush; if (!B || B.pid !== e.pointerId) return;
        inst.st.brush = null;
        document.body.classList.remove('agp-b-dragging');
        try { cv.releasePointerCapture(e.pointerId); } catch (_) {}
        const G = inst.pg; if (!G || !G.bars.length) return;
        if (!B.moved) {
          const [xx, yy] = cvPt05(G, B.rect, e.clientX, e.clientY);
          const hk = barAt05(G, xx, yy);
          if (hk >= 0) { const n = G.bars[hk].n; inst.st.sel = inst.st.sel === n ? null : n; render(); }
          else if (inst.st.range) clearRange05();
          return;
        }
        const fromBox = G.rubber ? Object.assign({}, G.rubber) : null;
        const hit = brushInit05(G, B);
        if (hit.size) {
          const clo = closure05(G.bars, hit), ks = [...clo].sort((a, b) => a - b);
          inst.st.range = { a: G.bars[ks[0]].n, b: G.bars[ks[ks.length - 1]].n };
          if (fromBox) inst.snap = { from: fromBox, t0: performance.now() };
          render();
        } else {
          if (fromBox) inst.fade = { box: fromBox, t0: performance.now(), dur: EMPTY_FADE_MS };
          if (paintChart05()) kick05();
        }
      };
      cv.addEventListener('pointerup', finishBrush);
      cv.addEventListener('pointercancel', (e) => cancelBrush05(e.pointerId));
      cv.addEventListener('lostpointercapture', (e) => cancelBrush05(e.pointerId));
      cv.addEventListener('pointerleave', () => {
        if (inst.st.brush) return;
        hideTip05();
        if (inst.st.hov != null || inst.hz) { inst.st.hov = null; inst.hz = null; if (paintChart05()) kick05(); }
      });
      cv.addEventListener('keydown', (e) => {
        const G = inst.pg; if (!G || !G.bars.length) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (inst.st.range || inst.st.zoom) clearRange05();
          else if (inst.st.sel != null) { inst.st.sel = null; render(); }
          else if (inst.st.tok) setTok(null, { instant: true });
          else if (inst.st.model) { inst.st.model = null; render(); }
          return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          if (inst.st.sel != null) {
            inst.st.sel = null;
          } else {
            const idx = inst.st.hov != null && G.bars[inst.st.hov] ? inst.st.hov : G.bars.length - 1;
            inst.st.sel = G.bars[idx].n;
          }
          render();
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const idx = inst.st.sel != null && G.idx.has(inst.st.sel) ? G.idx.get(inst.st.sel) : (e.key === 'ArrowRight' ? -1 : G.bars.length);
          const next = clamp(idx + (e.key === 'ArrowRight' ? 1 : -1), 0, G.bars.length - 1);
          inst.st.sel = G.bars[next].n; render();
        }
      });
    }

    function syncPill05(instant) {
      const vw = inst.el.querySelector('.vw'); if (!vw) return;
      const ind = vw.querySelector('.vw-ind'), btn = vw.querySelector('button[aria-pressed="true"]');
      if (!ind || !btn) return;
      if (instant) ind.style.transition = 'none';
      ind.style.width = btn.offsetWidth + 'px';
      ind.style.transform = `translate3d(${btn.offsetLeft}px,0,0)`;
      if (instant) { void ind.offsetWidth; ind.style.transition = ''; }
    }

    function setTok(next, opts2 = {}) {
      const target = next && C05_DIM[next] ? next : null;
      if (inst.st.tok === target) return;
      inst.st.tok = target; inst.st.hovTok = null; hideTip05();
      if (inst.st.sort.top.c && !topCols().some((col) => col.c === inst.st.sort.top.c)) inst.st.sort.top.c = null;
      if (opts2.instant) inst.noMorph = true;
      render();
    }

    function render(firstPill = false) {
      if (inst.destroyed) return;
      inst.EFF = null;
      const E = eff();
      const t = inst.opts.tier || tierOf05(inst.w, inst.h);
      inst.tier = t;
      inst.el.classList.remove('t-XS', 't-C', 't-S', 't-L', 't-M', 't-XL', 't-FS');
      inst.el.classList.add('fsp-card', 'card', `t-${t}`);
      applyCardTheme(inst.el, inst.th);
      inst.el.setAttribute('data-fsp-id', 'token-breakdown');
      inst.el.setAttribute('data-tier', t);

      if (t === 'XS') {
        const unp = tFn('b.c05.unpriced', '未定价');
        const sm = !E.n ? '暂无请求' : !E.hasPrice ? `${esc(unp)} <span>· ${c05FK(E.total)}</span>` : `≈${c05FUSD(E.cost, unp)} <span>· ${c05FK(E.total)}</span>`;
        setCardHtmlKeepRz(inst.el, `<div class="sumb"><span class="ttl">${esc(tFn('b.c05.title', 'Token 与费用'))}</span><canvas data-fsp-v="scope"></canvas><span class="sm">${sm}</span>${E.alert.warn ? rwBadge(E.alert) : ''}<button class="ib" data-a="open" aria-label="${esc(tFn('b.common.unfold', '展开'))}">${C05_ICON.open}</button></div>`, 'token-breakdown');
        drawChart05();
        return;
      }
      const scopeH = t === 'FS' ? 76 : (t === 'C' || t === 'S' ? 60 : 64);
      const ph = Math.max(46, (C05_PLOT_H[t] || 88) - (t === 'FS' ? 72 : 18));
      const tblCls = t === 'FS' ? 'tbls fsp-split3' : ((t === 'M' || t === 'XL') ? 'tbls fsp-split2' : 'tbls');
      const emp = !E.n ? `<div class="emp-o${ph < 84 ? ' row1' : ''}"><b>${esc(tFn('b.c05.emptyTitle', '本会话还没有请求记录'))}</b><p>${esc(tFn('b.c05.emptyDesc', '发起首轮对话后，这里会自动展示逐次请求五维 Token 与估算费用.'))}</p></div>` : '';
      setCardHtmlKeepRz(inst.el, `<div class="hd">${hdHTML(t, E)}</div>` +
        `<div class="pl-scope" style="height:${scopeH}px"><canvas data-fsp-v="scope" tabindex="0" aria-label="三通道实时示波器"></canvas></div>` +
        `<div class="pl" style="height:${ph}px"><canvas data-fsp-v="tokbars" tabindex="0" aria-label="逐次请求五维堆叠脉冲柱状图"></canvas>${emp}</div>` +
        `<div class="cmp">${cmpHTML(t, E)}</div>` +
        `<div class="${tblCls}">${tblsHTML(t, E)}</div>`, 'token-breakdown');
      syncPill05(firstPill);
      syncTokHl();
      syncScrollFades(inst.el, '.tb');
      drawScope05();
      drawChart05();
      bindCanvas05();
    }

    const onAct05 = (target, fromKey) => {
      if (inst.opts.hostManaged && target && target.closest && target.closest('[data-fsp-dim],[data-fsp-f]')) return;
      const el = target.closest('[data-a],[data-f]'); if (!el || !inst.el.contains(el)) return;
      if (el.dataset.a) {
        const a = el.dataset.a;
        if (a === 'view') {
          inst.st.view = el.dataset.v;
          const vw = inst.el.querySelector('.vw');
          if (vw) {
            vw.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === inst.st.view)));
            syncPill05(false);
          }
          const tb = inst.el.querySelector('.tbls');
          if (tb && (inst.tier === 'C' || inst.tier === 'S')) { tb.innerHTML = tblsHTML(inst.tier, eff()); syncTokHl(); syncScrollFades(inst.el, '.tb'); }
          return;
        }
        if (a === 'all-tok') { setTok(null, { instant: fromKey }); return; }
        if (a === 'clr') {
          inst.st.model = null;
          if (inst.st.tok) { inst.st.tok = null; if (inst.st.sort.top.c && !topCols().some((col) => col.c === inst.st.sort.top.c)) inst.st.sort.top.c = null; }
          inst.st.hovTok = null; hideTip05();
          if (fromKey) inst.noMorph = true;
          if (inst.st.range || inst.st.zoom) clearRange05();
          else render();
          return;
        }
        if (a === 'zoom' && inst.st.range) { inst.st.zoom = { a: inst.st.range.a, b: inst.st.range.b }; render(); return; }
        if (a === 'unzoom') { inst.st.zoom = null; render(); return; }
        if (a === 'fs' && typeof inst.opts.onFullscreen === 'function') { inst.opts.onFullscreen(inst.tier !== 'FS'); return; }
        if (a === 'open' && typeof inst.opts.onFold === 'function') { inst.opts.onFold(false); return; }
        if (a === 'sort') {
          const tid = el.dataset.t, col = el.dataset.c, s = inst.st.sort[tid];
          if (s.c === col) s.d = -s.d; else { s.c = col; s.d = col === 'model' || col === 'ord' ? 1 : -1; }
          render(); return;
        }
      }
      if (el.dataset.f) {
        const i = el.dataset.f.indexOf(':'), k = el.dataset.f.slice(0, i), v = el.dataset.f.slice(i + 1);
        if (k === 'tok') setTok(inst.st.tok === v ? null : v, { instant: fromKey });
        else if (k === 'model') { inst.st.model = inst.st.model === v ? null : v; inst.st.zoom = null; render(); }
        else if (k === 'req') { const n = Number(v); inst.st.sel = inst.st.sel === n ? null : n; render(); }
      }
    };
    const onElClick = (e) => onAct05(e.target, e.detail === 0);
    const onElKeyDown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const tag = String(e.target && e.target.tagName || '').toUpperCase();
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
        const tr = e.target.closest('tr[data-f]');
        if (tr) {
          if (inst.opts.hostManaged && tr.closest('[data-fsp-dim],[data-fsp-f]')) return;
          e.preventDefault(); e.stopPropagation(); onAct05(tr, true);
        }
      } else if (e.key === 'Escape') {
        if (inst.st.range || inst.st.zoom) { e.preventDefault(); e.stopPropagation(); clearRange05(); }
        else if (inst.st.tok) { e.preventDefault(); e.stopPropagation(); setTok(null, { instant: true }); }
        else if (inst.st.model || inst.st.sel != null) { e.preventDefault(); e.stopPropagation(); inst.st.model = null; inst.st.sel = null; render(); }
      }
    };
    const onElPointerOver = (e) => {
      if (inst.st.brush && inst.st.brush.moved) return;
      const tipEl = e.target.closest('[data-tip]');
      if (tipEl) showTip05(tipEl.dataset.tip, e.clientX, e.clientY, tipEl);
      const fEl = e.target.closest('[data-f^="tok:"]');
      const k = fEl ? fEl.dataset.f.slice(4) : null;
      if (k !== inst.st.hovTok) { inst.st.hovTok = k; syncTokHl(); if (inst.pg && paintChart05()) kick05(); }
    };
    const onElPointerMove = (e) => {
      if (inst.st.brush && inst.st.brush.moved) return;
      const tipEl = e.target.closest('[data-tip]');
      if (tipEl) showTip05(tipEl.dataset.tip, e.clientX, e.clientY, tipEl);
    };
    const onElPointerOut = (e) => {
      if (e.target.closest('[data-tip]') && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('[data-tip]'))) hideTip05();
      if (e.target.closest('[data-f^="tok:"]') && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('[data-f^="tok:"]'))) {
        if (inst.st.hovTok) { inst.st.hovTok = null; syncTokHl(); if (inst.pg && paintChart05()) kick05(); }
      }
    };

    const onWinBlur05 = () => { if (typeof inst._cancelBrush05 === 'function') inst._cancelBrush05(); };
    inst.el.addEventListener('click', onElClick);
    inst.el.addEventListener('keydown', onElKeyDown);
    inst.el.addEventListener('pointerover', onElPointerOver);
    inst.el.addEventListener('pointermove', onElPointerMove);
    inst.el.addEventListener('pointerout', onElPointerOut);
    window?.addEventListener?.('blur', onWinBlur05);

    if (!opts.disableResizeObserver) {
      inst.ro = attachResizeObserver(inst.el, (nw, nh) => {
        if (opts.width || opts.w) return;
        inst.w = nw; inst.h = nh; render(true);
      });
    }

    render(true);

    const handle = {
      id: 'token-breakdown',
      update(nextData, nextOpts) {
        const u = unpackInput(nextData, nextOpts);
        inst.opts = Object.assign({}, inst.opts, u.opts);
        inst.D = adaptCard05Data(u.data);
        inst.th = detectTheme(inst.el, inst.opts);
        if (inst.opts.hostManaged && typeof inst.opts.dimFocus === 'string') {
          const nextDim = inst.opts.dimFocus && C05_DIM[inst.opts.dimFocus] ? inst.opts.dimFocus : null;
          inst.st.tok = nextDim;
        }
        const s2 = measureContainer(inst.el, inst.opts, inst.w, inst.h);
        inst.w = s2.w; inst.h = s2.h;
        inst.noMorph = true;
        render(true);
      },
      tickLive(pulse) {
        if (inst.destroyed) return;
        const p = Number.isFinite(pulse) ? pulse : 0.5;
        const S = inst.scG;
        if (S && S.cv && S.ctx && S.ends && S.ends.length) {
          const x = S.ctx;
          x.save();
          x.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
          S.ends.forEach((pt) => {
            const rx = clamp(pt.x, S.x0 + S.pw * 0.88, S.W - 3.5);
            const ry = pt.y;
            x.clearRect(rx - 5, ry - 5, 10, 10);
            if (inst.scBg) x.drawImage(inst.scBg, (rx - 5) * S.dpr, (ry - 5) * S.dpr, 10 * S.dpr, 10 * S.dpr, rx - 5, ry - 5, 10, 10);
            x.fillStyle = pt.col;
            x.globalAlpha = 0.25 + 0.55 * p;
            x.beginPath(); x.arc(rx, ry, 1.8 + 1.4 * p, 0, Math.PI * 2); x.fill();
            x.globalAlpha = 1;
            x.beginPath(); x.arc(rx, ry, 1.5, 0, Math.PI * 2); x.fill();
          });
          x.restore();
        }
      },
      resize(w, h) {
        inst.w = Math.max(260, round(w));
        inst.h = Math.max(40, round(h));
        if (inst.opts) { inst.opts.width = inst.w; inst.opts.height = inst.h; inst.opts.w = inst.w; inst.opts.h = inst.h; }
        render(true);
      },
      setTheme(th) { inst.th = th === 'light' ? 'light' : 'dark'; render(true); },
      redrawTheme(th, sharedCss) {
        if (inst.destroyed) return;
        inst.th = th === 'light' ? 'light' : 'dark';
        applyCardTheme(inst.el, inst.th);
        try {
          const rows = inst.el.querySelectorAll('tr[data-f^="model:"]');
          for (let i = 0; i < rows.length; i++) {
            const mName = String(rows[i].dataset.f || '').slice(6);
            if (!mName) continue;
            const mc = modelColorOf(mName);
            rows[i].style.setProperty('--mc', mc);
            const dot = rows[i].querySelector('.mdt');
            if (dot) dot.style.setProperty('--mc', mc);
          }
          if (inst.st.model) {
            const lkDot = inst.el.querySelector('.lk .lk-d');
            if (lkDot) lkDot.style.setProperty('--c', modelColorOf(inst.st.model));
          }
        } catch { }
        inst.noMorph = true;
        inst.sharedCss = sharedCss || null;
        try {
          if (inst.tier !== 'XS') drawScope05();
          drawChart05();
        } finally {
          inst.sharedCss = null;
        }
      },
      setState(patch) { Object.assign(inst.st, patch || {}); render(true); },
      getState() { return Object.assign({}, inst.st, { tier: inst.tier, w: inst.w, h: inst.h }); },
      getGeo() { return inst.pg; },
      destroy() {
        inst.destroyed = true;
        if (inst.raf) { cancelAnimationFrame(inst.raf); inst.raf = 0; }
        if (inst.ro) { inst.ro.disconnect(); inst.ro = null; }
        inst.el.removeEventListener('click', onElClick);
        inst.el.removeEventListener('keydown', onElKeyDown);
        inst.el.removeEventListener('pointerover', onElPointerOver);
        inst.el.removeEventListener('pointermove', onElPointerMove);
        inst.el.removeEventListener('pointerout', onElPointerOut);
        window?.removeEventListener?.('blur', onWinBlur05);
        if (typeof inst._cancelBrush05 === 'function') inst._cancelBrush05();
        if (inst.tipEl && inst.tipEl.parentNode) inst.tipEl.parentNode.removeChild(inst.tipEl);
        delete inst.el._agpB05;
      }
    };
    container._agpB05 = handle;
    return handle;
  }

  function tierOf06(w, h) {
    if (h < 64) return 'XS';
    if (w >= 1000 && h >= 440) return 'FS';
    if (w >= 880 && h >= 300) return 'XL';
    if (w >= 560) return 'M';
    if (h >= 340) return 'L';
    if (w < 372) return 'C';
    return 'S';
  }
  const C06_OPS = {
    command: '终端命令', run_command: '终端命令', background: '后台命令',
    view_file: '读取文件', read_file: '读取文件', file: '文件操作',
    edit_file: '编辑文件', write_file: '写入文件', apply_edits: '批量编辑',
    grep_search: '代码检索', search_files: '代码检索', search: '代码检索', batch_search: '批量检索',
    subagent: '子代理', browser: '浏览器操作',
    mcp: 'MCP · github.create_pull_request_review_comment'
  };
  const C06_ICON = {
    x: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2L2 8"/></svg>',
    refresh: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.75"/><path d="M13.4 2.6v3.2h-3.2"/></svg>',
    fs: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.8 6V2.8H6M10 2.8h3.2V6M13.2 10v3.2H10M6 13.2H2.8V10"/></svg>',
    exitfs: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2.8V6H2.8M13.2 6H10V2.8M10 13.2V10h3.2M2.8 10H6v3.2"/></svg>',
    expand: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6.5l4 4 4-4"/></svg>',
    zoom: '<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="5" cy="5" r="3.4"/><path d="M7.6 7.6L10.5 10.5M3.6 5h2.8M5 3.6v2.8"/></svg>',
    unzoom: '<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="5" cy="5" r="3.4"/><path d="M7.6 7.6L10.5 10.5M3.6 5h2.8"/></svg>'
  };

  function c06OpLabel(op) {
    const k = String(op || 'tool').trim();
    return C06_OPS[k] || C06_OPS[k.toLowerCase()] || k;
  }

  function adaptCard06Data(data) {
    if (data && Array.isArray(data.reqs)) {
      const reqs = data.reqs.map((r, i) => {
        const ttft = r.ttftSec != null ? Number(r.ttftSec) : null;
        const model = r.modelDurationSec != null ? Number(r.modelDurationSec) : null;
        const out = r.outSec != null ? Number(r.outSec) : (model != null && ttft != null ? Math.max(0, model - ttft) : 0);
        const tool = Number(r.toolDurationSec || 0);
        const total = r.totalDurationSec != null ? Number(r.totalDurationSec) : ((model || 0) + tool);
        return Object.assign({}, r, {
          n: Number(r.n) || (i + 1),
          ttftSec: ttft, modelDurationSec: model, outSec: +out.toFixed(2),
          toolDurationSec: +tool.toFixed(2), totalDurationSec: +total.toFixed(2),
          tps: r.tps != null ? Number(r.tps) : null,
          steps: Array.isArray(r.steps) ? r.steps : [],
          toolDurEstimated: Boolean(r.toolDurEstimated)
        });
      });
      return { reqs, rs: reqs.slice().reverse(), est: Boolean(data.est) };
    }
    const asc = Array.isArray(data && data.asc) && data.asc.length
      ? data.asc
      : (Array.isArray(data && data.requests) ? data.requests.slice().reverse() : []);
    const rawSteps = Array.isArray(data && data.steps) ? data.steps : [];
    const stepsByReq = new Map();
    rawSteps.forEach((st) => {
      if (!st || st.lane === 'model' || st.reqNum == null) return;
      const op = String(st.opName || st.lane || 'tool').trim();
      const d = Math.max(0, Number(st.durationSec || 0));
      if (!stepsByReq.has(st.reqNum)) stepsByReq.set(st.reqNum, []);
      stepsByReq.get(st.reqNum).push({ op, d });
    });
    const reqs = asc.map((r, idx) => {
      const n = Number(r.n) || (idx + 1);
      const ttft = r.ttftSec != null && Number.isFinite(Number(r.ttftSec)) ? Number(r.ttftSec) : null;
      const model = r.modelDurationSec != null && Number.isFinite(Number(r.modelDurationSec))
        ? Number(r.modelDurationSec)
        : (ttft != null && r.streamingSec != null ? ttft + Number(r.streamingSec) : null);
      const out = model != null && ttft != null ? Math.max(0, model - ttft) : (r.streamingSec != null ? Number(r.streamingSec) : null);
      const tool = Math.max(0, Number(r.toolDurationSec || 0));
      const total = r.totalDurationSec != null && Number.isFinite(Number(r.totalDurationSec))
        ? Number(r.totalDurationSec)
        : ((model || 0) + tool);
      return {
        n, ttftSec: ttft, modelDurationSec: model,
        outSec: out != null ? +out.toFixed(2) : null,
        toolDurationSec: +tool.toFixed(2),
        totalDurationSec: +total.toFixed(2),
        tps: r.tps != null && Number.isFinite(Number(r.tps)) ? Number(r.tps) : null,
        outputTokens: Number(r.outputTokens || 0),
        steps: stepsByReq.get(n) || [],
        toolDurEstimated: Boolean(r.toolDurEstimated || (data && data.toolExecEstimated))
      };
    });
    return { reqs, rs: reqs.slice().reverse(), est: Boolean(data && data.toolExecEstimated) };
  }

  function c06Fd(s, est) {
    if (s == null || !isFinite(s)) return '—';
    const p = est ? '~' : '';
    if (s >= 600) return `${p}${Math.floor(s / 60)}m${String(round(s % 60)).padStart(2, '0')}s`;
    return `${p}${s >= 100 ? round(s) : s.toFixed(1)}s`;
  }
  const c06Ft = (v) => (v == null || !isFinite(v) ? '—' : String(round(v)));
  const c06LvOf = (v) => (v >= 240 ? 0 : v >= 160 ? 1 : v >= 80 ? 2 : 3);
  function c06FmtTick(t) { if (t === 0) return '0'; if (t < 1) return t.toFixed(1) + 's'; if (t >= 60 && t % 60 === 0) return t / 60 + 'm'; return t + 's'; }

  function mountCard06(container, liveData, options) {
    if (!container) return null;
    const { data, opts } = unpackInput(liveData, options);
    if (container._agpB06) {
      container._agpB06.update(liveData, options);
      return container._agpB06;
    }

    const tFn = (k, fb, vars) => tx(k, fb, vars, inst.opts);
    const sz = measureContainer(container, opts, 960, 380);
    const initState = opts.initialState || {};
    const inst = {
      el: container,
      opts,
      D: adaptCard06Data(data),
      th: detectTheme(container, opts),
      w: sz.w,
      h: sz.h,
      tier: null,
      L: null,
      E: null,
      metaF: '',
      metaS: '',
      st: {
        tab: initState.tab || 'p',
        filter: initState.filter || null,
        zoom: Boolean(initState.zoom),
        sel: initState.sel != null ? initState.sel : null,
        fv: 0,
        brush: null,
        hov: null,
        sort: { p: null, tool: { col: 'total', dir: -1 }, hist: { col: 'n', dir: -1 } }
      },
      wfBg: null, wfG: null, wfAl: new Map(), wfLp: 0, wfSnap: null, wfFade: null,
      spBg: null, spG: null, spSnap: null, spFade: null,
      raf: 0,
      tipEl: createTipEl('agp-b-tip-06', container, { hidden: true }),
      ro: null,
      destroyed: false
    };

    const SNAP_MS = 160, FADE_MS = 140, ALPHA_TAU = 42;
    const phName = (k) => (k === 'ttft' ? tFn('b.c06.ph.ttft', '首字延迟') : k === 'out' ? tFn('b.c06.ph.out', '模型生成') : tFn('b.c06.ph.tool', '工具执行'));
    const lvName = (i) => tFn(`b.c06.lv${i}`, ['高速', '常速', '偏慢', '掉速'][i]);

    function matchSet() {
      const f = inst.st.filter, D = inst.D;
      if (!f) return null;
      if (f.k === 'range') return new Set(D.rs.filter((r) => r.n >= f.a && r.n <= f.b).map((r) => r.n));
      if (f.k === 'tool') return new Set(D.rs.filter((r) => r.steps.some((x) => x.op === f.v)).map((r) => r.n));
      if (f.k === 'flag') return new Set(D.rs.filter((r) => (r.ttftSec || 0) > 6).map((r) => r.n));
      if (f.k === 'bin') return new Set(f.ids || []);
      return null;
    }
    function calcStats(arr) {
      const v = arr.filter((x) => x != null && isFinite(x) && x >= 0).sort((a, b) => a - b);
      if (!v.length) return null;
      return { n: v.length, avg: sum(v) / v.length, p50: v[Math.floor(v.length * 0.5)], p95: v[Math.min(v.length - 1, Math.floor(v.length * 0.95))], max: v[v.length - 1], min: v[0] };
    }
    function eff() {
      const D = inst.D, M = matchSet(), rs = M ? D.rs.filter((r) => M.has(r.n)) : D.rs, f = inst.st.filter;
      const outOf = (r) => (r.modelDurationSec != null && r.ttftSec != null ? Math.max(0, r.modelDurationSec - r.ttftSec) : (r.outSec != null ? r.outSec : null));
      const sa = sum(rs.map((r) => r.ttftSec || 0));
      const sb = sum(rs.map((r) => outOf(r) || 0));
      const sc = sum(rs.map((r) => r.toolDurationSec || 0));
      const g = new Map();
      rs.forEach((r) => r.steps.forEach((s) => {
        if (f && f.k === 'tool' && s.op !== f.v) return;
        const o = g.get(s.op) || { op: s.op, l: c06OpLabel(s.op), count: 0, durCount: 0, total: 0, max: 0 };
        o.count++; if (s.d > 0) { o.durCount++; o.total += s.d; o.max = Math.max(o.max, s.d); }
        g.set(s.op, o);
      }));
      const tools = [...g.values()].map((o) => Object.assign({}, o, { avg: o.durCount ? o.total / o.durCount : null }));
      return {
        rs, M, sa, sb, sc, est: D.est, tools, outOf,
        tt: calcStats(rs.map((r) => r.ttftSec)),
        out: calcStats(rs.map(outOf)),
        tool: calcStats(rs.map((r) => r.toolDurationSec).filter((v) => v > 0)),
        sp: calcStats(rs.map((r) => r.tps).filter((v) => v > 0 && v <= 1500))
      };
    }

    function lay(t) {
      const iw = inst.w - 2;
      switch (t) {
        case 'C': return { single: 44, tbl: 'tab3', meta: 'c' };
        case 'S': return { single: 44, tbl: 'tab3', meta: 's' };
        case 'L': return iw >= 640 && inst.h >= 210 ? { dual: 56, wrap: 82, tbl: 'ptab2', meta: 's' } : { single: 74, tbl: 'ptab2', meta: 's' };
        case 'M': return { single: 58, tbl: 'split', meta: 's' };
        case 'XL': return { dual: 64, wrap: 90, tbl: 'full', meta: 's' };
        default: return { dual: 120, wrap: 148, tbl: 'full', meta: 's' };
      }
    }
    function tabList() {
      const m = inst.L && inst.L.tbl;
      if (m === 'tab3') return [['p', tFn('b.c06.tab.p', '阶段')], ['tool', tFn('b.c06.tab.tool', '工具')], ['hist', tFn('b.c06.tab.hist', '请求')]];
      if (m === 'ptab2' || m === 'split') return [['tool', tFn('b.c06.tab.tool', '工具')], ['hist', tFn('b.c06.tab.hist', '请求')]];
      return null;
    }
    function curTab() {
      const L = tabList(); if (!L) return null;
      return L.some((x) => x[0] === inst.st.tab) ? inst.st.tab : L[0][0];
    }
    function chipText(f, E, short) {
      const n = E.rs.length;
      if (f.k === 'range') return short ? `R${f.a}–${f.b} · ${n}` : `R${f.a}–R${f.b} · ${n} 次请求`;
      if (f.k === 'tool') { const l = c06OpLabel(f.v); return short ? `${l.length > 6 ? l.slice(0, 6) + '…' : l} · ${n}` : `${l} · ${n} 次请求`; }
      if (f.k === 'flag') return short ? `${tFn('b.c06.slowTtft', '慢首字')} · ${n}` : `${tFn('b.c06.slowTtft', '慢首字')} · ${n} 次请求`;
      if (f.k === 'bin') return short ? `${f.lab} · ${n}` : `首字 ${f.lab} · ${n} 次请求`;
      if (f.k === 'phase') return short ? phName(f.v) : `阶段 · ${phName(f.v)}`;
      return '';
    }
    function metaHTML(E, short) {
      if (!E.rs.length || !E.tt) return E.rs.length && E.sp ? `<b>${c06Ft(E.sp.p50)}</b> tok/s` : '<span class="mu">—</span>';
      const t = c06Fd(E.tt.p50), s = E.sp ? c06Ft(E.sp.p50) : '—';
      return short ? `<b>${t}·${s}</b>t/s` : `P50 <b>${t}</b> · <b>${s}</b> tok/s`;
    }
    function headHTML(E) {
      const f = inst.st.filter, D = inst.D, tabs = tabList();
      let h = `<span class="ttl">${esc(tFn('b.c06.title', '耗时与速度'))}</span>`;
      if (f) {
        const full = chipText(f, E, false), short = chipText(f, E, true);
        h += `<span class="fc" role="group" aria-label="当前筛选"><span class="fct" data-full="${esc(full)}" data-short="${esc(short)}">${esc(full)}</span><button class="fcx" data-act="clear" aria-label="${esc(tFn('b.common.clearFilter', '清除筛选'))}" title="${esc(tFn('b.common.clearFilter', '清除筛选'))}">${C06_ICON.x}</button></span>`;
      }
      if (f && f.k === 'range' && D.rs.length > 1) {
        h += `<button class="zc" data-act="zoom" aria-pressed="${inst.st.zoom}" title="${esc(inst.st.zoom ? tFn('b.common.reset', '复原') : tFn('b.common.zoom', '缩放到区间'))}">${inst.st.zoom ? C06_ICON.unzoom : C06_ICON.zoom}<span>${esc(inst.st.zoom ? tFn('b.common.reset', '复原') : tFn('b.common.zoom', '缩放到区间'))}</span></button>`;
      }
      h += '<span class="sp-f"></span>';
      inst.metaF = metaHTML(E, false); inst.metaS = metaHTML(E, true);
      h += `<span class="meta${f ? ' flt' : ''}" title="首字延迟 P50 · 生成速度 P50">${inst.L.meta === 'c' ? inst.metaS : inst.metaF}</span>`;
      if (tabs) {
        const cur = curTab();
        h += `<div class="fsp-tabs" role="tablist" aria-label="台账视图"><i class="ind" aria-hidden="true"></i>${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === cur}">${esc(l)}</button>`).join('')}</div>`;
      }
      h += `<button class="ib rf" data-act="refresh" aria-label="${esc(tFn('b.common.refresh', '刷新'))}" title="${esc(tFn('b.common.refresh', '刷新'))}">${C06_ICON.refresh}</button>`;
      h += `<button class="ib" data-act="fs" aria-label="${esc(inst.tier === 'FS' ? tFn('b.common.unfs', '退出全屏') : tFn('b.common.fs', '全屏展开'))}" title="${esc(inst.tier === 'FS' ? tFn('b.common.unfs', '退出全屏') : tFn('b.common.fs', '全屏展开'))}">${inst.tier === 'FS' ? C06_ICON.exitfs : C06_ICON.fs}</button>`;
      return h;
    }
    function tbHTML(E) {
      const tot = E.sa + E.sb + E.sc;
      if (!(tot > 0)) return `<div class="fsp-tb emp"><i></i><span>${esc(tFn('b.c06.noSample', '暂无耗时样本'))}</span></div>`;
      const wide = inst.w - 2 >= 600, ph = inst.st.filter && inst.st.filter.k === 'phase' ? inst.st.filter.v : null;
      const segs = [
        ['ttft', wide ? tFn('b.c06.ph.ttftFull', '首字等待 TTFT') : tFn('b.c06.ph.ttftShort', '首字'), E.sa, '--c-ttft', false],
        ['out', wide ? tFn('b.c06.ph.outFull', '正文与思考生成') : tFn('b.c06.ph.outShort', '生成'), E.sb, '--c-out', false],
        ['tool', wide ? tFn('b.c06.ph.tool', '工具执行') : tFn('b.c06.ph.toolShort', '工具'), E.sc, '--c-tool', E.est]
      ].filter((s) => s[2] > 0);
      return `<div class="fsp-tb${ph ? ' has-on' : ''}" role="group" aria-label="三阶段总耗时占比">${segs.map(([k, l, v, col, est]) => {
        const p = v / tot * 100, lab = p < 5 ? '' : p < 13 ? `<b>${round(p)}%</b>` : `${esc(l)}<b>${round(p)}%</b>`;
        return `<button class="tbs${ph === k ? ' on' : ''}" data-ph="${k}" data-fsp-dim="timing-speed:${k}" style="flex:${p.toFixed(3)} 1 0;--c:var(${col})" aria-pressed="${ph === k}" title="${esc(l)} ${c06Fd(v, est)} · ${p.toFixed(1)}%"><i></i><span>${lab}</span></button>`;
      }).join('')}</div>`;
    }
    function chartHTML() {
      const L = inst.L, D = inst.D;
      if (!D.rs.length) {
        const h = L.dual ? L.wrap : L.single + 8;
        return `<div class="cw emp" style="height:${Math.max(48, h)}px"><div class="emp-o"><span><b>${esc(tFn('b.c06.emptyTitle', '暂无请求耗时'))}</b><em>${esc(tFn('b.c06.emptyDesc', '发送首个请求后在此显示三阶段耗时瀑布'))}</em></span></div></div>`;
      }
      const hasSlow = D.rs.some((r) => (r.ttftSec || 0) > 6);
      const ph = inst.st.filter && inst.st.filter.k === 'phase' ? inst.st.filter.v : null;
      const slowOn = inst.st.filter && inst.st.filter.k === 'flag' && inst.st.filter.v === 'slow_ttft';
      const lg = `<button type="button" class="lgd" data-ph="ttft" data-fsp-dim="timing-speed:ttft" aria-pressed="${ph === 'ttft'}" title="点击单独显示首字延迟纯色条"><i style="--c:var(--c-ttft)"></i>${esc(tFn('b.c06.ph.ttftShort', '首字'))}</button>` +
        `<button type="button" class="lgd" data-ph="out" data-fsp-dim="timing-speed:out" aria-pressed="${ph === 'out'}" title="点击单独显示模型生成耗时纯色条"><i style="--c:var(--c-out)"></i>${esc(tFn('b.c06.ph.outShort', '生成'))}</button>` +
        `<button type="button" class="lgd" data-ph="tool" data-fsp-dim="timing-speed:tool" aria-pressed="${ph === 'tool'}" title="点击单独显示工具执行耗时纯色条"><i style="--c:var(--c-tool)"></i>${esc(tFn('b.c06.ph.toolShort', '工具'))}</button>` +
        (hasSlow ? `<button type="button" class="lgd" data-act="slow" aria-pressed="${Boolean(slowOn)}" title="筛选慢首字 (>6s) 请求"><i style="--c:var(--c-slow)"></i>${esc(tFn('b.c06.slowTtft', '慢首字'))}</button>` : '') +
        (ph ? `<button type="button" class="lgd" data-act="clear" aria-pressed="false" title="恢复三阶段全量堆叠">${esc(tFn('b.c06.allStack', '全部堆叠'))}</button>` : '');
      const wfTitle = ph ? tFn('b.c06.wfSoloTitle', '{ph}单维耗时', { ph: phName(ph) }) : tFn('b.c06.wfTitle', '逐请求三阶段耗时');
      const wf = (h) => `<canvas data-fsp-v="wfall" tabindex="0" aria-label="逐请求三阶段耗时瀑布图" style="height:${h}px"></canvas>`;
      if (L.dual) {
        return `<div class="cw fsp-split2 fsp-eq" style="height:${L.wrap}px"><div class="chw"><div class="chc"><span><b>${esc(wfTitle)}</b>P50 / P95${lg}</span></div>${wf(L.dual)}</div>` +
          `<div class="chw"><div class="chc g2"><span><b>${esc(tFn('b.c06.distTitle', '首字延迟分布'))}</b>${esc(tFn('b.c06.distSub', 'TTFT 14 桶'))}</span><span><b>${esc(tFn('b.c06.speedTitle', '生成速度'))}</b>${esc(tFn('b.c06.speedSub', 'tok/s 趋势'))}</span></div><canvas data-fsp-v="spdist" tabindex="0" aria-label="首字延迟分布直方图与生成速度趋势曲线" style="height:${L.dual}px"></canvas></div></div>`;
      }
      return `<div class="cw" style="height:${L.single + 8}px">${wf(L.single)}</div>`;
    }

    function th06(t, col, label, cls = '') {
      const s = inst.st.sort[t], on = s && s.col === col;
      const fspSortAttr = t === 'hist' ? ` data-fsp-sort="time_hist:${col}"` : '';
      return `<th class="${cls}"${on ? ` aria-sort="${s.dir < 0 ? 'descending' : 'ascending'}"` : ''}><button class="sob" data-sort="${t}:${col}"${fspSortAttr}>${esc(label)}<i>${on ? (s.dir < 0 ? '▾' : '▴') : ''}</i></button></th>`;
    }
    function sortBy06(list, s, key) {
      if (!s) return list;
      const k = key || ((r) => r[s.col]);
      return list.slice().sort((a, b) => ((k(a, s.col) ?? -1) - (k(b, s.col) ?? -1)) * s.dir || 0);
    }
    function tP(E) {
      const narrow = inst.w < 560, ph = inst.st.filter && inst.st.filter.k === 'phase' ? inst.st.filter.v : null;
      let rows = [
        { k: 'ttft', l: narrow ? '首字 TTFT' : '首字延迟 TTFT', s: E.tt, col: '--c-ttft', est: false },
        { k: 'out', l: tFn('b.c06.ph.out', '模型生成'), s: E.out, col: '--c-out', est: false },
        { k: 'tool', l: tFn('b.c06.ph.tool', '工具执行'), s: E.tool, col: '--c-tool', est: E.est }
      ];
      const so = inst.st.sort.p;
      if (so) rows = so.col === 'name' ? (so.dir < 0 ? rows.slice().reverse() : rows) : sortBy06(rows, so, (r, col) => (r.s ? r.s[col] : null));
      const sp = E.sp;
      return `<table class="fsp-tbl" data-t="p"><colgroup><col style="width:34%"><col><col><col><col></colgroup><thead><tr>${th06('p', 'name', tFn('b.c06.col.phase', '阶段'), 'l')}${th06('p', 'avg', tFn('b.c06.col.avg', '均值'))}${th06('p', 'p50', tFn('b.c06.col.p50', 'P50'))}${th06('p', 'p95', tFn('b.c06.col.p95', 'P95'))}${th06('p', 'max', tFn('b.c06.col.max', '峰值'))}</tr></thead><tbody>` +
        rows.map((r) => `<tr class="r${ph === r.k ? ' on' : ''}" data-ph="${r.k}" tabindex="0" aria-selected="${ph === r.k ? 'true' : 'false'}"><td class="nm c1"><i class="sk" style="--c:var(${r.col})"></i>${esc(r.l)}</td><td>${c06Fd(r.s && r.s.avg, r.est)}</td><td class="c1">${c06Fd(r.s && r.s.p50, r.est)}</td><td>${c06Fd(r.s && r.s.p95, r.est)}</td><td>${c06Fd(r.s && r.s.max, r.est)}</td></tr>`).join('') +
        `<tr class="sh"><th class="l">${esc(tFn('b.c06.col.speed', '速度'))}</th><th>${esc(tFn('b.c06.col.avg', '均值'))}</th><th>${esc(tFn('b.c06.col.p50', 'P50'))}</th><th>${esc(tFn('b.c06.col.p95', 'P95'))}</th><th>${esc(tFn('b.c06.col.min', '最低'))}</th></tr>` +
        `<tr class="r${ph === 'out' ? ' on' : ''}" data-ph="out" tabindex="0" aria-selected="${ph === 'out' ? 'true' : 'false'}"><td class="nm c1"><i class="sk" style="--c:var(--lv1)"></i>${narrow ? '速度 tok/s' : '生成速度 tok/s'}</td><td>${c06Ft(sp && sp.avg)}</td><td class="c1">${c06Ft(sp && sp.p50)}</td><td>${c06Ft(sp && sp.p95)}</td><td class="${sp && sp.min < 80 ? 'fsp-bad' : sp && sp.min < 160 ? 'fsp-wa' : ''}">${c06Ft(sp && sp.min)}</td></tr></tbody></table>`;
    }
    function tTool(E) {
      const f = inst.st.filter, list = sortBy06(E.tools, inst.st.sort.tool, (o, col) => (col === 'l' ? null : o[col]));
      const body = list.length ? list.map((o) => `<tr class="r${f && f.k === 'tool' && f.v === o.op ? ' on' : ''}" data-tool="${esc(o.op)}" tabindex="0" aria-selected="${f && f.k === 'tool' && f.v === o.op ? 'true' : 'false'}"><td class="nm c1" title="${esc(o.l)}">${esc(o.l)}</td><td>${o.count}</td><td class="c1">${c06Fd(o.total, E.est)}</td><td>${c06Fd(o.avg, E.est)}</td><td>${c06Fd(o.max, E.est)}</td></tr>`).join('')
        : `<tr class="fsp-emp"><td colspan="5">${esc(tFn('b.c06.noTools', '暂无工具调用'))}</td></tr>`;
      return `<table class="fsp-tbl" data-t="tool"><colgroup><col style="width:34%"><col style="width:13%"><col><col><col></colgroup><thead><tr><th class="l">${esc(tFn('b.c06.col.tool', '工具'))}</th>${th06('tool', 'count', tFn('b.c06.col.count', '次数'))}${th06('tool', 'total', tFn('b.c06.col.total', '总耗时'))}${th06('tool', 'avg', tFn('b.c06.col.mean', '均耗时'))}${th06('tool', 'max', tFn('b.c06.col.longest', '最长'))}</tr></thead><tbody>${body}</tbody></table>`;
    }
    function tHist(E) {
      const all = inst.tier === 'XL' || inst.tier === 'FS';
      const key = (r, col) => (col === 'out' ? E.outOf(r) : col === 'ttft' ? r.ttftSec : col === 'tool' ? r.toolDurationSec : col === 'dur' ? r.totalDurationSec : r[col]);
      let list = sortBy06(E.rs, inst.st.sort.hist, key);
      if (!all) list = list.slice(0, 45);
      const body = list.length ? list.map((r) => {
        const slow = (r.ttftSec || 0) > 6, lv = r.tps != null ? c06LvOf(r.tps) : 1;
        return `<tr class="r${slow ? ' fsp-warnrow' : ''}${inst.st.sel === r.n ? ' sel' : ''}" data-req="${r.n}" tabindex="0" aria-selected="${inst.st.sel === r.n ? 'true' : 'false'}"><td class="nm c1">R${r.n}</td><td class="${slow ? 'fsp-slow' : ''}">${c06Fd(r.ttftSec)}</td><td>${c06Fd(E.outOf(r))}</td><td>${r.toolDurationSec > 0 ? c06Fd(r.toolDurationSec, r.toolDurEstimated) : '—'}</td><td class="c1">${c06Fd(r.totalDurationSec)}</td><td class="${lv === 3 ? 'fsp-bad' : lv === 2 ? 'fsp-wa' : ''}">${c06Ft(r.tps)}</td></tr>`;
      }).join('') : `<tr class="fsp-emp"><td colspan="6">${esc(tFn('b.c06.noReqs', '暂无请求'))}</td></tr>`;
      return `<table class="fsp-tbl" data-t="hist"><colgroup><col style="width:15%"><col><col><col><col><col></colgroup><thead><tr>${th06('hist', 'n', 'R#', 'l')}${th06('hist', 'ttft', tFn('b.c06.ph.ttftShort', '首字'))}${th06('hist', 'out', tFn('b.c06.ph.outShort', '生成'))}${th06('hist', 'tool', tFn('b.c06.ph.toolShort', '工具'))}${th06('hist', 'dur', tFn('b.c06.col.dur', '总耗时'))}${th06('hist', 'tps', all ? tFn('b.c06.col.tpsWide', '速度 tok/s') : tFn('b.c06.col.speed', '速度'))}</tr></thead><tbody>${body}</tbody></table>`;
    }
    const tabTable = (E, k) => (k === 'p' ? tP(E) : k === 'tool' ? tTool(E) : tHist(E));
    function tablesHTML(E) {
      const m = inst.L.tbl, cur = curTab();
      if (m === 'tab3') return `<div class="tz2"><div class="tbs-sc" data-tabzone="1">${tabTable(E, cur)}</div></div>`;
      if (m === 'ptab2') return `<div class="tz2"><div class="tbs-fix">${tP(E)}</div><div class="tbs-sc" data-tabzone="1">${tabTable(E, cur)}</div></div>`;
      if (m === 'split') return `<div class="tz2 fsp-split2"><div class="pane fsp-pane"><div class="tbs-sc">${tP(E)}</div></div><div class="pane fsp-pane"><div class="tbs-sc" data-tabzone="1">${tabTable(E, cur)}</div></div></div>`;
      return `<div class="tz2 fsp-split2"><div class="pane fsp-pane"><div class="tbs-sc">${tP(E)}<div class="phd"><b>${esc(tFn('b.c06.toolAggTitle', '工具耗时聚合'))}</b><span>${E.tools.length} 类工具</span></div>${tTool(E)}</div></div>` +
        `<div class="pane fsp-pane"><div class="phd"><b>${esc(tFn('b.c06.reqDetailTitle', '请求耗时明细'))}</b><span>${E.rs.length} 次请求${E.rs.some((r) => (r.ttftSec || 0) > 6) ? ` · <span class="fsp-slow" style="color:var(--c-slow)">${E.rs.filter((r) => (r.ttftSec || 0) > 6).length} 次${esc(tFn('b.c06.slowTtft', '慢首字'))}</span>` : ''}</span></div><div class="tbs-sc">${tHist(E)}</div></div></div>`;
    }
    function xsHTML(E) {
      const D = inst.D, sm = !E.rs.length ? '<span class="mu">—</span>' : E.tt ? `P50 <b>${c06Fd(E.tt.p50)}</b> · <b>${E.sp ? c06Ft(E.sp.p50) : '—'}</b> t/s` : '—';
      return `<div class="fsp-sumb"><span class="ttl">${esc(tFn('b.c06.title', '耗时与速度'))}</span>${D.rs.length ? '<canvas data-fsp-v="wfall" data-mini="1" aria-label="迷你三阶段耗时瀑布" style="height:24px"></canvas>' : '<span class="sp-f mu">暂无请求</span>'}<span class="meta">${sm}</span><button class="ib" data-act="expand" aria-label="${esc(tFn('b.common.unfold', '展开'))}">${C06_ICON.expand}</button></div>`;
    }

    function readCols06() {
      const shared = inst.sharedCss;
      const cs = shared ? null : getComputedStyle(inst.el), g = (k) => (shared ? shared.get(k) : cs.getPropertyValue(k).trim());
      return {
        t1: g('--t1'), t2: g('--t2'), t3: g('--t3'), line: g('--line'), line2: g('--line-2'),
        track: g('--track'), hover: g('--hover'), sel: g('--sel'), card: g('--card'),
        warn: g('--warn'), bad: g('--bad'), ok: g('--ok'),
        ttft: g('--c-ttft'), out: g('--c-out'), tool: g('--c-tool'), slow: g('--c-slow'),
        lv: [g('--lv1'), g('--lv2'), g('--lv3'), g('--lv4')]
      };
    }
    function clipMarquee06(xl, xr, yt, yb, B) {
      const ax = clamp(B.xa, xl, xr), bx = clamp(B.xb, xl, xr), ay = clamp(B.ya, yt, yb), by = clamp(B.yb, yt, yb);
      return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
    }
    function drawMarquee06(x, box, isDark, t1, a = 1, rad = 2) {
      if (!box || box.w < 0.5 || box.h < 0.5) return;
      x.save();
      x.globalAlpha = a * (isDark ? 0.055 : 0.045); x.fillStyle = t1;
      x.beginPath(); x.roundRect(box.x, box.y, box.w, box.h, rad); x.fill();
      x.globalAlpha = a * (isDark ? 0.52 : 0.45); x.strokeStyle = t1; x.lineWidth = 1;
      x.beginPath(); x.roundRect(round(box.x) + 0.5, round(box.y) + 0.5, Math.max(1, round(box.w) - 1), Math.max(1, round(box.h) - 1), rad); x.stroke();
      x.restore();
    }
    function kick06() {
      if (inst.raf || inst.destroyed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { inst.pausedByHidden = true; return; }
      if (!inst.el.isConnected || (inst.el.clientWidth === 0 && inst.el.clientHeight === 0)) return;
      inst.raf = requestAnimationFrame((now) => {
        inst.raf = 0;
        if (inst.destroyed) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { inst.pausedByHidden = true; return; }
        let more = false;
        if (inst.wfG && paintWfall(now)) more = true;
        if (inst.spG && paintSpdist(now)) more = true;
        if (more) kick06();
      });
    }

    function drawWfall() {
      const cv = inst.el.querySelector('canvas[data-fsp-v="wfall"]');
      inst.wfG = null; if (!cv) return;
      const dpr = window.devicePixelRatio || 1;
      let W = 0, H = 0;
      if (inst.sharedCss && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW; H = cv._fspCssH;
      } else {
        const rc = cv.getBoundingClientRect();
        W = rc.width || cv.clientWidth; H = rc.height || cv.clientHeight;
        if (W > 0 && H > 0) { cv._fspCssW = W; cv._fspCssH = H; }
      }
      if (!W || !H) return;
      const PW = round(W * dpr), PH = round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const bg = inst.wfBg || (inst.wfBg = document.createElement('canvas'));
      if (bg.width !== PW || bg.height !== PH) { bg.width = PW; bg.height = PH; }
      const x = bg.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
      const col = readCols06(), sm = cv.dataset.mini === '1';
      const D = inst.D, f = inst.st.filter, M = matchSet();
      const basePool = (inst.st.zoom && f && f.k === 'range') ? D.rs.filter((r) => r.n >= f.a && r.n <= f.b) : D.rs;
      const topH = sm ? 1 : 12, botPad = 1, plotH = Math.max(8, H - topH - botPad);
      const maxRows = sm ? 3 : clamp(Math.floor(plotH / 10), 4, 18);
      const list = basePool.slice(0, maxRows).reverse();
      const LW = sm ? 2 : 30, RP = sm ? 4 : 10, pw = Math.max(24, W - LW - RP);
      const phLock = !sm && f && f.k === 'phase' ? f.v : null;
      const reqMetricDur = (r) => {
        if (phLock === 'ttft') return r.ttftSec || 0;
        if (phLock === 'out') return Math.max(0, (r.modelDurationSec || 0) - (r.ttftSec || 0));
        if (phLock === 'tool') return r.toolDurationSec || 0;
        return r.totalDurationSec || 0;
      };
      const refDurs = basePool.slice(0, 60).map(reqMetricDur).filter((v) => v > 0).sort((a, b) => a - b);
      const p50 = refDurs.length ? refDurs[Math.floor(refDurs.length * 0.5)] : null;
      const p95 = refDurs.length ? refDurs[Math.min(refDurs.length - 1, Math.floor(refDurs.length * 0.95))] : null;
      const maxDur = list.length ? Math.max(0, ...list.map(reqMetricDur)) : 5;
      const minAxisFloor = phLock ? 1 : 5;
      const softCapped = Boolean(p95 && maxDur > p95 * 3.5);
      const axisCap = softCapped ? niceCeil(Math.max(minAxisFloor, p95 * 1.6)) : niceCeil(Math.max(minAxisFloor, maxDur) * 1.08);
      const X = (sec) => LW + clamp(sec / axisCap, 0, 1) * pw;

      if (!sm) {
        const stepCandidates = [0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120];
        const step = stepCandidates.find((s) => axisCap / s <= Math.max(3, Math.floor(pw / 54))) || Math.ceil(axisCap / 4);
        x.font = `400 9.5px ${FF}`; x.textBaseline = 'middle';
        const refZones = [], tickZones = [];
        const drawRef = (val, lab, strokeCol) => {
          if (val == null || val <= 0 || val > axisCap) return;
          const xx = round(X(val)) + 0.5;
          x.save(); x.strokeStyle = strokeCol; x.setLineDash([2, 2]); x.lineWidth = 1;
          x.beginPath(); x.moveTo(xx, topH); x.lineTo(xx, H - botPad); x.stroke(); x.restore();
          const tw = x.measureText(lab).width;
          const pLeft = clamp(xx - tw / 2, LW, W - tw - 2), pRight = pLeft + tw;
          if (pLeft < LW - 2 || pRight > W - 1) return;
          if (refZones.some(([l, r]) => pLeft < r + 14 && pRight > l - 14)) return;
          x.fillStyle = strokeCol; x.textAlign = 'left'; x.fillText(lab, pLeft, topH / 2);
          refZones.push([pLeft, pRight]);
        };
        drawRef(p95, `P95 ${c06Fd(p95)}`, col.warn);
        drawRef(p50, `P50 ${c06Fd(p50)}`, col.t2);
        for (let t = 0; t <= axisCap + 1e-6; t += step) {
          const xx = round(X(t)) + 0.5;
          x.strokeStyle = col.line; x.lineWidth = 1;
          x.beginPath(); x.moveTo(xx, topH); x.lineTo(xx, H - botPad); x.stroke();
          const lb = c06FmtTick(t), tw = x.measureText(lb).width;
          const tLeft = t === 0 ? LW : xx - tw / 2, tRight = tLeft + tw;
          if (tLeft < LW - 2 || tRight > W - 2) continue;
          if (refZones.some(([pL, pR]) => tLeft < pR + 14 && tRight > pL - 14)) continue;
          if (tickZones.some(([l, r]) => tLeft < r + 8 && tRight > l - 8)) continue;
          x.fillStyle = col.t3; x.textAlign = 'left'; x.fillText(lb, tLeft, topH / 2);
          tickZones.push([tLeft, tRight]);
        }
      }

      const n = list.length, rh = n ? plotH / n : plotH, rows = [];
      list.forEach((r, i) => {
        const rowTop = round(topH + i * rh), nextTop = round(topH + (i + 1) * rh);
        const rowH = Math.max(4, nextTop - rowTop), gapY = rowH >= 10 ? 2 : 1;
        const barY = rowTop + gapY, barH = Math.max(2, rowH - gapY * 2);
        const fullDur = reqMetricDur(r), capped = softCapped && fullDur > axisCap, dispDur = capped ? axisCap : fullDur;
        let segA = null, segB = null, segC = null, totalW = 2, isZero = false;
        if (phLock) {
          if (fullDur <= 0) { isZero = true; totalW = 2; }
          else {
            totalW = Math.max(3, Math.min(pw, round((dispDur / axisCap) * pw)));
            if (phLock === 'ttft') segA = { x: LW, w: totalW };
            else if (phLock === 'out') segB = { x: LW, w: totalW };
            else if (phLock === 'tool') segC = { x: LW, w: totalW };
          }
        } else {
          const scale = fullDur > 0 ? (dispDur / fullDur) : 0;
          const ttS = (r.ttftSec || 0) * scale;
          const outS = Math.max(0, (r.modelDurationSec || 0) - (r.ttftSec || 0)) * scale;
          const tlS = (r.toolDurationSec || 0) * scale;
          const wTot = Math.max(3, round((dispDur / axisCap) * pw));
          const wA = ttS > 0 ? Math.max(1, round((ttS / Math.max(dispDur, 1e-6)) * wTot)) : 0;
          const wB = outS > 0 ? Math.max(1, round((outS / Math.max(dispDur, 1e-6)) * wTot)) : 0;
          const wC = tlS > 0 ? Math.max(1, wTot - wA - wB) : 0;
          totalW = Math.max(3, Math.min(pw, wA + wB + wC));
          segA = wA > 0 ? { x: LW, w: Math.min(wA, totalW) } : null;
          const bxB = LW + (segA ? segA.w : 0);
          segB = wB > 0 ? { x: bxB, w: Math.min(wB, Math.max(0, LW + totalW - bxB)) } : null;
          const bxC = bxB + (segB ? segB.w : 0);
          segC = wC > 0 ? { x: bxC, w: Math.max(0, LW + totalW - bxC) } : null;
        }
        rows.push({ idx: i, reqNum: r.n, r, rowTop, rowH, barY, barH, barX: LW, segA, segB, segC, totalW, isZero, capped, fullDur, capLab: capped ? c06Fd(fullDur) : '' });
        if (!sm && i % 2 === 0) { x.fillStyle = col.hover; x.fillRect(LW, rowTop, pw, rowH); }
      });

      if (!sm && n > 0) {
        const cyOf = (i) => rows[i].rowTop + rows[i].rowH / 2 + 0.5;
        const picked = [];
        if (n <= 6 && rh >= 10) { for (let i = 0; i < n; i++) picked.push(i); }
        else {
          const minGap = 12, step = Math.max(1, Math.ceil(minGap / Math.max(4, rh)));
          picked.push(0);
          for (let i = 1; i < n - 1; i++) {
            const isSlow = (rows[i].r.ttftSec || 0) > 6, isStep = (i % step === 0);
            if (!isSlow && !isStep) continue;
            const cy = cyOf(i), prevCy = cyOf(picked[picked.length - 1]);
            if (cy - prevCy >= minGap) picked.push(i);
            else if (isSlow && picked.length > 1) {
              const prevIdx = picked[picked.length - 1];
              if ((rows[prevIdx].r.ttftSec || 0) <= 6 && cy - cyOf(picked[picked.length - 2]) >= minGap) picked[picked.length - 1] = i;
            }
          }
          if (n > 1) {
            const lastIdx = n - 1, cyLast = cyOf(lastIdx);
            while (picked.length > 1 && cyLast - cyOf(picked[picked.length - 1]) < minGap) picked.pop();
            if (cyLast - cyOf(picked[picked.length - 1]) >= minGap) picked.push(lastIdx);
          }
        }
        x.font = `400 9.5px ${FF}`; x.textAlign = 'right'; x.textBaseline = 'middle';
        picked.forEach((i) => {
          const o = rows[i], isSlow = (o.r.ttftSec || 0) > 6;
          x.fillStyle = isSlow ? col.slow : col.t3;
          x.fillText(`R${o.reqNum}`, LW - 5, cyOf(i));
        });
      }

      const matchedIdx = [];
      if (f && f.k !== 'phase') rows.forEach((row, i) => { if (M && M.has(row.reqNum)) matchedIdx.push(i); });
      const envOf = (idxs) => {
        if (!idxs.length) return null;
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        idxs.forEach((i) => { const o = rows[i]; x0 = Math.min(x0, o.barX); x1 = Math.max(x1, o.barX + o.totalW); y0 = Math.min(y0, o.rowTop); y1 = Math.max(y1, o.rowTop + o.rowH); });
        return { x: Math.max(LW - 1, x0 - 1), y: Math.max(topH - 1, y0 - 1), w: Math.min(pw + 2, x1 - x0 + 2), h: Math.min(plotH + 2, y1 - y0 + 2) };
      };
      inst.wfG = {
        W, H, dpr, cv, ctx: cv.getContext('2d'), sm, col, LW, pw, topH, botY: H - botPad, plotH,
        rows, rh: +rh.toFixed(2), p50, p95, axisCap, softCapped,
        matchedSet: matchedIdx.length ? new Set(matchedIdx) : null,
        rangeBox: envOf(matchedIdx), drawBox: null, hoverBox: null, selBox: null, rubber: null
      };
      cv._wfallXMax = axisCap;
      cv._wfallSolo = phLock || null;
      cv._brush = sm ? null : { kind: 'wfallRows', topH, rh, rows: list.length, reqNums: list.map((r) => r.n) };
      cv._hit = null;
      if (paintWfall()) kick06();
    }

    function paintWfall(now = performance.now()) {
      const G = inst.wfG; if (!G) return false;
      const x = G.ctx, col = G.col, rows = G.rows, isDark = inst.th !== 'light', RM = isReducedMotion();
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1;
      x.clearRect(0, 0, G.cv.width, G.cv.height); x.drawImage(inst.wfBg, 0, 0);
      x.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
      if (!rows.length) return false;
      let more = false;
      const B = inst.st.brush && inst.st.brush.kind === 'wfall' && inst.st.brush.moved ? inst.st.brush : null;
      let rub = null, liveSet = null;
      if (B) {
        rub = G.rubber = clipMarquee06(G.LW, G.LW + G.pw, G.topH, G.botY, B);
        const hits = [];
        rows.forEach((o, i) => { if (o.barX < rub.x + rub.w && o.barX + o.totalW > rub.x && o.rowTop < rub.y + rub.h && o.rowTop + o.rowH > rub.y) hits.push(i); });
        liveSet = new Set(hits); B.hits = hits;
      } else G.rubber = null;

      const activeSet = liveSet || G.matchedSet;
      const phFilter = inst.st.filter && inst.st.filter.k === 'phase' ? inst.st.filter.v : null;
      const phHover = inst.st.hov && inst.st.hov.kind === 'phase' ? inst.st.hov.v : null;
      const hiPhase = phHover || phFilter;
      const dt = inst.wfLp ? Math.min(80, Math.max(0, now - inst.wfLp)) : 1e3; inst.wfLp = now;
      const kk = RM ? 1 : 1 - Math.exp(-dt / ALPHA_TAU);

      let box = null, boxA = 1;
      if (!B && G.rangeBox) {
        box = G.rangeBox;
        if (inst.wfSnap) {
          const p = (now - inst.wfSnap.t0) / SNAP_MS;
          if (p >= 1 || RM) inst.wfSnap = null;
          else { box = lerpBox(inst.wfSnap.from, G.rangeBox, EASE(p)); more = true; }
        }
      } else if (!B && inst.wfFade) {
        const p = (now - inst.wfFade.t0) / FADE_MS;
        if (p >= 1 || RM) inst.wfFade = null;
        else { box = inst.wfFade.box; boxA = 1 - EASE(p); more = true; }
      }
      G.drawBox = box;
      if (box) { x.save(); x.globalAlpha = boxA; x.fillStyle = col.sel; x.beginPath(); x.roundRect(box.x, box.y, box.w, box.h, 2); x.fill(); x.restore(); }

      const hovReq = !B && inst.st.hov && inst.st.hov.kind === 'wfall' ? inst.st.hov.reqNum : null;
      const selReq = inst.st.sel;
      let hoverBox = null, selBox = null;
      x.font = `450 9.5px ${FF}`; x.textAlign = 'right'; x.textBaseline = 'middle';
      for (let i = 0; i < rows.length; i++) {
        const o = rows[i];
        const targetA = activeSet ? (activeSet.has(i) || o.reqNum === selReq ? 1 : 0.22) : 1;
        const prevA = inst.wfAl.has(o.reqNum) ? inst.wfAl.get(o.reqNum) : targetA;
        const curA = Math.abs(targetA - prevA) < 0.01 ? targetA : prevA + (targetA - prevA) * kk;
        inst.wfAl.set(o.reqNum, curA);
        if (curA !== targetA) more = true;
        if (o.isZero) {
          x.globalAlpha = curA * 0.45; x.fillStyle = col.line2; x.fillRect(o.barX, o.barY, 2, o.barH);
        } else {
          const drawSeg = (seg, color, phaseKey) => {
            if (!seg || seg.w <= 0) return;
            const pDim = !phFilter && hiPhase && hiPhase !== phaseKey ? 0.28 : 1;
            x.globalAlpha = curA * pDim; x.fillStyle = color; x.fillRect(seg.x, o.barY, seg.w, o.barH);
          };
          drawSeg(o.segA, (o.r.ttftSec || 0) > 6 ? col.slow : col.ttft, 'ttft');
          drawSeg(o.segB, col.out, 'out');
          drawSeg(o.segC, col.tool, 'tool');
        }
        x.globalAlpha = 1;
        if (o.capped && !G.sm) {
          const rx = o.barX + o.totalW, sr = rx - 5, cy = o.barY + o.barH / 2;
          x.save();
          x.strokeStyle = col.card; x.lineWidth = 2.2;
          x.beginPath(); x.moveTo(sr - 8, o.barY + o.barH + 1); x.lineTo(sr - 4, o.barY - 1); x.moveTo(sr - 4, o.barY + o.barH + 1); x.lineTo(sr, o.barY - 1); x.stroke();
          x.strokeStyle = col.t1; x.lineWidth = 1;
          x.beginPath(); x.moveTo(sr - 8, o.barY + o.barH); x.lineTo(sr - 4, o.barY); x.moveTo(sr - 4, o.barY + o.barH); x.lineTo(sr, o.barY); x.stroke();
          x.fillStyle = col.card; const tw = x.measureText(o.capLab).width;
          x.globalAlpha = 0.88; x.fillRect(sr - 13 - tw, o.rowTop, tw + 4, o.rowH);
          x.globalAlpha = 1; x.fillStyle = col.t1; x.fillText(o.capLab, sr - 11, cy + 0.5);
          x.restore();
        }
        if (o.reqNum === hovReq) hoverBox = { x: o.barX - 0.5, y: o.rowTop - 0.5, w: o.totalW + 1, h: o.rowH + 1 };
        if (o.reqNum === selReq) selBox = { x: o.barX - 0.5, y: o.rowTop - 0.5, w: o.totalW + 1, h: o.rowH + 1 };
      }
      G.hoverBox = hoverBox; G.selBox = selBox;
      if (rub) drawMarquee06(x, rub, isDark, col.t1, 1, 2);
      else if (box) {
        x.save(); x.globalAlpha = boxA * (isDark ? 0.56 : 0.48); x.strokeStyle = col.t1; x.lineWidth = 1;
        x.beginPath(); x.roundRect(round(box.x) + 0.5, round(box.y) + 0.5, Math.max(1, round(box.w) - 1), Math.max(1, round(box.h) - 1), 2); x.stroke(); x.restore();
      }
      const drawRowBox = (b, a) => {
        if (!b || G.sm) return;
        x.save(); x.globalAlpha = a; x.strokeStyle = col.t1; x.lineWidth = 1;
        x.beginPath(); x.roundRect(b.x, b.y, b.w, b.h, 2); x.stroke(); x.restore();
      };
      if (selBox) drawRowBox(selBox, isDark ? 0.78 : 0.72);
      if (hoverBox && (!selBox || hovReq !== selReq)) drawRowBox(hoverBox, isDark ? 0.52 : 0.45);
      return more;
    }

    function drawSpdist() {
      const cv = inst.el.querySelector('canvas[data-fsp-v="spdist"]');
      inst.spG = null; if (!cv) return;
      const dpr = window.devicePixelRatio || 1;
      let W = 0, H = 0;
      if (inst.sharedCss && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW; H = cv._fspCssH;
      } else {
        const rc = cv.getBoundingClientRect();
        W = rc.width || cv.clientWidth; H = rc.height || cv.clientHeight;
        if (W > 0 && H > 0) { cv._fspCssW = W; cv._fspCssH = H; }
      }
      if (!W || !H) return;
      const PW = round(W * dpr), PH = round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const bg = inst.spBg || (inst.spBg = document.createElement('canvas'));
      if (bg.width !== PW || bg.height !== PH) { bg.width = PW; bg.height = PH; }
      const x = bg.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
      const col = readCols06(), D = inst.D, f = inst.st.filter, M = matchSet();
      const basePool = (inst.st.zoom && f && f.k === 'range') ? D.rs.filter((r) => r.n >= f.a && r.n <= f.b) : D.rs;
      const mid = Math.floor(W * 0.46), rx0 = mid + 8, rW = Math.max(24, W - rx0 - 6);
      const topY = 8, botY = H - 14, plotH = Math.max(16, botY - topY);

      x.strokeStyle = col.line; x.lineWidth = 1;
      x.beginPath(); x.moveTo(mid + 4.5, 2); x.lineTo(mid + 4.5, H - 2); x.stroke();

      const B = 14, mxT = 10, bw = mid / B, bins = [];
      const ttReqs = basePool.filter((r) => r.ttftSec != null && r.ttftSec >= 0);
      const buckets = Array.from({ length: B }, () => []);
      ttReqs.forEach((r) => { const bi = clamp(Math.floor((r.ttftSec / mxT) * B), 0, B - 1); buckets[bi].push(r); });
      const maxCnt = Math.max(1, ...buckets.map((b) => b.length));
      x.strokeStyle = col.line; x.beginPath(); x.moveTo(0, botY + 0.5); x.lineTo(mid, botY + 0.5); x.stroke();
      if (!ttReqs.length) {
        x.font = `400 10px ${FF}`; x.fillStyle = col.t3; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText('暂无首字延迟采样', mid / 2, H / 2);
      } else {
        for (let i = 0; i < B; i++) {
          const bx = round(i * bw), nextX = round((i + 1) * bw), w = Math.max(2, nextX - bx - 1);
          const cnt = buckets[i].length, hh = cnt > 0 ? Math.max(3, round((cnt / maxCnt) * (plotH * 0.90))) : 0;
          const by = botY - hh, t0 = +(i * mxT / B).toFixed(1), t1 = +((i + 1) * mxT / B).toFixed(1);
          bins.push({
            idx: i, x: bx, y: by, w, h: hh, topY: by, botY, count: cnt, t0, t1,
            slow: t0 >= 6 || (t1 > 6 && buckets[i].some((r) => (r.ttftSec || 0) > 6)),
            reqs: buckets[i].map((r) => r.n), label: i === B - 1 ? `${t0}s+` : `${t0}–${t1}s`
          });
        }
        const x6 = round((6 / mxT) * mid) + 0.5;
        x.save(); x.strokeStyle = col.slow; x.globalAlpha = 0.65; x.setLineDash([2, 2]);
        x.beginPath(); x.moveTo(x6, topY); x.lineTo(x6, botY); x.stroke(); x.restore();
        x.font = `400 9px ${FF}`; x.fillStyle = col.t3; x.textBaseline = 'bottom';
        x.textAlign = 'left'; x.fillText('0s', 0, H);
        x.fillStyle = col.slow; x.textAlign = 'center'; x.fillText('6s', x6, H);
        x.fillStyle = col.t3; x.textAlign = 'right'; x.fillText('10s+', mid, H);
      }

      const spReqs = basePool.filter((r) => r.tps > 0 && r.tps <= 1500).slice(0, 40).reverse();
      const axW = 28, sx0 = rx0 + axW, sW = Math.max(20, W - sx0 - 6), pts = [];
      let yMin = 0, yMax = 300;
      if (spReqs.length) {
        const vals = spReqs.map((r) => r.tps);
        let lo = Infinity, hi = -Infinity;
        for (let vi = 0; vi < vals.length; vi++) {
          if (vals[vi] < lo) lo = vals[vi];
          if (vals[vi] > hi) hi = vals[vi];
        }
        if (hi - lo < 10) { lo = Math.max(0, lo - 5); hi += 5; }
        yMin = Math.max(0, Math.floor(lo * 0.92)); yMax = Math.ceil(hi * 1.08);
        if (yMax <= yMin) yMax = yMin + 10;
        const Y = (v) => botY - clamp((v - yMin) / (yMax - yMin), 0, 1) * plotH;
        x.font = `400 9px ${FF}`; x.textAlign = 'right'; x.textBaseline = 'middle';
        [yMax, round((yMin + yMax) / 2), yMin].forEach((v, idx) => {
          const yy = round(Y(v)) + 0.5;
          x.strokeStyle = idx === 2 ? col.line2 : col.line; x.lineWidth = 1;
          x.beginPath(); x.moveTo(sx0, yy); x.lineTo(sx0 + sW, yy); x.stroke();
          x.fillStyle = col.t3; x.fillText(String(v), sx0 - 4, clamp(yy, 6, botY));
        });
        spReqs.forEach((r, i) => {
          const px = spReqs.length === 1 ? round(sx0 + sW / 2) : round(sx0 + (i / (spReqs.length - 1)) * sW);
          const py = round(Y(r.tps)), lv = c06LvOf(r.tps);
          pts.push({ idx: i, x: px, y: py, reqNum: r.n, r, tps: r.tps, lv, col: col.lv[lv] });
        });
        x.font = `400 9px ${FF}`; x.fillStyle = col.t3; x.textBaseline = 'bottom';
        x.textAlign = 'left'; x.fillText(`R${spReqs[0].n}`, sx0, H);
        if (spReqs.length > 1) { x.textAlign = 'right'; x.fillText(`R${spReqs[spReqs.length - 1].n}`, sx0 + sW, H); }
      } else {
        x.font = `400 10px ${FF}`; x.fillStyle = col.t3; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText('暂无速度采样', rx0 + rW / 2, H / 2);
      }

      const matchedPts = [];
      if (f && f.k !== 'phase' && pts.length) pts.forEach((p, i) => { if (M && M.has(p.reqNum)) matchedPts.push(i); });
      const envPts = (idxs) => {
        if (!idxs.length) return null;
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        idxs.forEach((i) => { const p = pts[i]; x0 = Math.min(x0, p.x - 4); x1 = Math.max(x1, p.x + 4); y0 = Math.min(y0, p.y - 4); y1 = Math.max(y1, p.y + 4); });
        const ex0 = Math.max(sx0 - 2, x0), ex1 = Math.min(sx0 + sW + 2, x1), ey0 = Math.max(topY - 2, y0), ey1 = Math.min(botY, y1);
        return { x: ex0, y: ey0, w: Math.max(10, ex1 - ex0), h: Math.max(10, ey1 - ey0) };
      };
      inst.spG = {
        W, H, dpr, cv, ctx: cv.getContext('2d'), col, mid, rx0, sx0, sW, topY, botY, plotH,
        bins, pts, yMin, yMax, matchedSet: matchedPts.length ? new Set(matchedPts) : null,
        rangeBox: envPts(matchedPts), drawBox: null, hoverBinBox: null, rubber: null
      };
      cv._brush = pts.length >= 2 ? { kind: 'spdist', x0: sx0, pw: sW, spReqs: pts.map((p) => p.reqNum) } : null;
      cv._hit = null;
      if (paintSpdist()) kick06();
    }

    function paintSpdist(now = performance.now()) {
      const G = inst.spG; if (!G) return false;
      const x = G.ctx, col = G.col, isDark = inst.th !== 'light', f = inst.st.filter, RM = isReducedMotion();
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1;
      x.clearRect(0, 0, G.cv.width, G.cv.height); x.drawImage(inst.spBg, 0, 0);
      x.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
      let more = false;
      const B = inst.st.brush && inst.st.brush.kind === 'spdist' && inst.st.brush.moved ? inst.st.brush : null;
      let rub = null, liveSet = null;
      if (B) {
        rub = G.rubber = clipMarquee06(G.sx0, G.sx0 + G.sW, G.topY, G.botY, B);
        const hits = [];
        G.pts.forEach((p, i) => { if (p.x + 3 >= rub.x && p.x - 3 <= rub.x + rub.w && p.y + 3 >= rub.y && p.y - 3 <= rub.y + rub.h) hits.push(i); });
        liveSet = new Set(hits); B.hits = hits;
      } else G.rubber = null;

      const hovBin = !B && inst.st.hov && inst.st.hov.kind === 'bin' ? inst.st.hov.idx : -1;
      const selBin = f && f.k === 'bin' ? f.idx : -1;
      G.hoverBinBox = null;
      G.bins.forEach((b) => {
        if (!b.count) return;
        const isSlowF = f && f.k === 'flag' && b.slow;
        const dim = (f && f.k === 'bin' && b.idx !== selBin) || (f && f.k === 'flag' && !b.slow);
        x.globalAlpha = dim ? 0.25 : 0.92;
        x.fillStyle = b.slow ? col.slow : col.ttft;
        x.fillRect(b.x, b.topY, b.w, b.h);
        x.globalAlpha = 1;
        const bb = { x: b.x - 0.5, y: b.topY - 0.5, w: b.w + 1, h: b.h + 1 };
        if (b.idx === hovBin) G.hoverBinBox = bb;
        if (b.idx === selBin || isSlowF || b.idx === hovBin) {
          x.save(); x.strokeStyle = col.t1; x.globalAlpha = (b.idx === selBin || isSlowF) ? (isDark ? 0.78 : 0.7) : (isDark ? 0.54 : 0.45);
          x.lineWidth = 1; x.strokeRect(bb.x, bb.y, bb.w, bb.h); x.restore();
        }
      });

      let box = null, boxA = 1;
      if (!B && G.rangeBox) {
        box = G.rangeBox;
        if (inst.spSnap) {
          const p = (now - inst.spSnap.t0) / SNAP_MS;
          if (p >= 1 || RM) inst.spSnap = null;
          else { box = lerpBox(inst.spSnap.from, G.rangeBox, EASE(p)); more = true; }
        }
      } else if (!B && inst.spFade) {
        const p = (now - inst.spFade.t0) / FADE_MS;
        if (p >= 1 || RM) inst.spFade = null;
        else { box = inst.spFade.box; boxA = 1 - EASE(p); more = true; }
      }
      G.drawBox = box;
      if (box) { x.save(); x.globalAlpha = boxA; x.fillStyle = col.sel; x.beginPath(); x.roundRect(box.x, box.y, box.w, box.h, 2); x.fill(); x.restore(); }

      const pts = G.pts, activeSet = liveSet || G.matchedSet;
      if (pts.length === 1) {
        const p = pts[0];
        x.save(); x.strokeStyle = col.line2; x.setLineDash([3, 3]); x.beginPath(); x.moveTo(G.sx0, p.y + 0.5); x.lineTo(G.sx0 + G.sW, p.y + 0.5); x.stroke(); x.restore();
        x.fillStyle = p.col; x.beginPath(); x.arc(p.x, p.y, 3.5, 0, Math.PI * 2); x.fill();
        x.font = `450 10px ${FF}`; x.fillStyle = col.t1; x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText(`${p.tps} tok/s`, p.x + 8, p.y);
      } else if (pts.length > 1) {
        x.lineWidth = 1.5; x.lineJoin = 'round'; x.lineCap = 'round';
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          const dim = activeSet && !activeSet.has(i) && !activeSet.has(i - 1);
          x.globalAlpha = dim ? 0.22 : 0.92; x.strokeStyle = b.col;
          x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke();
        }
        const hovPt = !B && inst.st.hov && inst.st.hov.kind === 'sp' ? inst.st.hov.reqNum : null;
        pts.forEach((p, i) => {
          const inHit = !activeSet || activeSet.has(i);
          const isFocus = p.reqNum === hovPt || p.reqNum === inst.st.sel;
          x.globalAlpha = inHit || isFocus ? 1 : 0.22; x.fillStyle = p.col;
          x.beginPath(); x.arc(p.x, p.y, isFocus ? 3.2 : (activeSet && activeSet.has(i) ? 2.4 : 1.7), 0, Math.PI * 2); x.fill();
          if (isFocus) { x.strokeStyle = col.t1; x.lineWidth = 1; x.beginPath(); x.arc(p.x, p.y, 5.2, 0, Math.PI * 2); x.stroke(); }
        });
        x.globalAlpha = 1;
      }
      if (rub) drawMarquee06(x, rub, isDark, col.t1, 1, 2);
      else if (box) {
        x.save(); x.globalAlpha = boxA * (isDark ? 0.56 : 0.48); x.strokeStyle = col.t1; x.lineWidth = 1;
        x.beginPath(); x.roundRect(round(box.x) + 0.5, round(box.y) + 0.5, Math.max(1, round(box.w) - 1), Math.max(1, round(box.h) - 1), 2); x.stroke(); x.restore();
      }
      return more;
    }

    function showTip06(ev, html) {
      if (!inst.tipEl) return;
      inst.tipEl.classList.toggle('th-light', inst.th === 'light');
      inst.tipEl.classList.toggle('th-dark', inst.th !== 'light');
      inst.tipEl.innerHTML = html;
      inst.tipEl.hidden = false;
      inst.tipEl.setAttribute('aria-hidden', 'false');
      if (__AGFspPlaceFixedTip) {
        __AGFspPlaceFixedTip(inst.tipEl, {
          mode: 'cursor',
          anchorEl: inst.el,
          clientX: ev.clientX,
          clientY: ev.clientY,
          gapX: 12,
          gapY: 12,
          pad: 8,
          maxWidthCap: 250,
          fallbackW: 210,
          fallbackH: 110
        });
      } else {
        const r = inst.tipEl.getBoundingClientRect();
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        let xx = ev.clientX + 12, yy = ev.clientY + 12;
        if (xx + r.width > vw - 8) xx = ev.clientX - r.width - 12;
        if (yy + r.height > vh - 8) yy = ev.clientY - r.height - 12;
        xx = clamp(xx, 8, Math.max(8, vw - r.width - 8));
        yy = clamp(yy, 8, Math.max(8, vh - r.height - 8));
        inst.tipEl.style.transform = `translate3d(${round(xx)}px,${round(yy)}px,0)`;
      }
    }
    function hideTip06() { if (inst.tipEl && !inst.tipEl.hidden) { inst.tipEl.hidden = true; inst.tipEl.setAttribute('aria-hidden', 'true'); } }
    function reqTip06(r, capped) {
      const out = Math.max(0, (r.modelDurationSec || 0) - (r.ttftSec || 0)), lv = r.tps != null ? c06LvOf(r.tps) : 1, isSlow = (r.ttftSec || 0) > 6;
      return `<b>R${r.n} · ${c06Fd(r.totalDurationSec)}${capped ? ' (已折断)' : ''}</b>` +
        `<div class="tr2"><span><i style="--c:var(${isSlow ? '--c-slow' : '--c-ttft'})"></i>${esc(tFn('b.c06.ph.ttft', '首字延迟'))}</span><em${isSlow ? ' class="slow"' : ''}>${c06Fd(r.ttftSec)}${isSlow ? ' · 慢' : ''}</em></div>` +
        `<div class="tr2"><span><i style="--c:var(--c-out)"></i>${esc(tFn('b.c06.ph.out', '模型生成'))}</span><em>${c06Fd(out)}</em></div>` +
        `<div class="tr2"><span><i style="--c:var(--c-tool)"></i>${esc(tFn('b.c06.ph.tool', '工具执行'))}</span><em>${r.toolDurationSec > 0 ? c06Fd(r.toolDurationSec, r.toolDurEstimated) : '—'}</em></div>` +
        `<div class="tr2"><span><i style="--c:var(--lv${lv + 1})"></i>${esc(tFn('b.c06.speedTitle', '生成速度'))}</span><em>${c06Ft(r.tps)} tok/s · ${esc(lvName(lv))}</em></div>` +
        `<div class="hint">单击锁定请求 · 拖拽框选多轮区间</div>`;
    }
    function posInd06(instant) {
      const wrap = inst.el.querySelector('.fsp-tabs'); if (!wrap) return;
      const ind = wrap.querySelector('.ind'), on = wrap.querySelector('button[aria-selected="true"]');
      if (!ind || !on) return;
      if (instant) ind.style.transition = 'none';
      ind.style.width = on.offsetWidth + 'px';
      ind.style.transform = `translate3d(${on.offsetLeft}px,0,0)`;
      if (instant) { void ind.offsetWidth; ind.style.transition = ''; }
    }
    function fitHead06() {
      const hd = inst.el.querySelector('.hd'); if (!hd) return;
      const meta = hd.querySelector('.meta'), fct = hd.querySelector('.fct'), zc = hd.querySelector('.zc'), fc = hd.querySelector('.fc');
      if (meta) { meta.hidden = false; meta.innerHTML = inst.L.meta === 'c' ? inst.metaS : inst.metaF; }
      if (fct) fct.textContent = fct.dataset.full;
      if (zc) zc.classList.remove('ico');
      if (fc) fc.style.maxWidth = '';
      if (hd.scrollWidth <= hd.clientWidth) return;
      if (meta && inst.L.meta !== 'c') meta.innerHTML = inst.metaS;
      if (hd.scrollWidth <= hd.clientWidth) return;
      if (fct) fct.textContent = fct.dataset.short;
      if (hd.scrollWidth <= hd.clientWidth) return;
      if (zc) zc.classList.add('ico');
      if (hd.scrollWidth <= hd.clientWidth) return;
      if (meta) meta.hidden = true;
      if (hd.scrollWidth <= hd.clientWidth) return;
      if (fc) { const ex = hd.scrollWidth - hd.clientWidth; fc.style.maxWidth = Math.max(46, fc.offsetWidth - ex - 4) + 'px'; }
    }
    function setFilter06(f, o2 = {}) {
      const cur = inst.st.filter;
      const same = cur && f && cur.k === f.k && cur.v === f.v && cur.a === f.a && cur.b === f.b && cur.idx === f.idx;
      inst.st.filter = same && !o2.force ? null : f;
      if (!inst.st.filter || inst.st.filter.k !== 'range') inst.st.zoom = false;
      if (inst.st.filter && inst.st.filter.k === 'phase') {
        inst.st.sort.hist = { col: inst.st.filter.v === 'out' ? 'tps' : inst.st.filter.v, dir: -1 };
      }
      inst.st.fv++;
      render();
    }
    function clearFilter06() {
      if (!inst.st.filter && inst.st.sel == null && !inst.st.zoom) return;
      const now = performance.now();
      if (inst.wfG && inst.wfG.drawBox) inst.wfFade = { box: Object.assign({}, inst.wfG.drawBox), t0: now };
      if (inst.spG && inst.spG.drawBox) inst.spFade = { box: Object.assign({}, inst.spG.drawBox), t0: now };
      inst.wfSnap = null; inst.spSnap = null;
      inst.st.filter = null; inst.st.zoom = false; inst.st.sel = null; inst.st.fv++;
      render();
    }
    function selectReq06(n) {
      inst.st.sel = inst.st.sel === n ? null : n;
      inst.el.querySelectorAll('tr[data-req]').forEach((tr) => {
        const on = Number(tr.dataset.req) === inst.st.sel;
        tr.classList.toggle('sel', on);
        tr.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      if (inst.wfG) paintWfall();
      if (inst.spG) paintSpdist();
    }
    function hoverPhase06(ph) {
      const cur = inst.st.hov && inst.st.hov.kind === 'phase' ? inst.st.hov.v : null;
      if (cur === ph) return;
      inst.st.hov = ph ? { kind: 'phase', v: ph } : null;
      inst.el.querySelectorAll('.tbs[data-ph]').forEach((el) => el.classList.toggle('hl', el.dataset.ph === ph));
      inst.el.querySelectorAll('table[data-t="p"] tr[data-ph]').forEach((el) => el.classList.toggle('hl', el.dataset.ph === ph));
      if (inst.wfG) paintWfall();
    }
    function cvPt06(cv, ev) {
      const r = cv.getBoundingClientRect();
      return [(ev.clientX - r.left) * (cv.clientWidth / Math.max(1, r.width)), (ev.clientY - r.top) * (cv.clientHeight / Math.max(1, r.height))];
    }
    function startDrag06(cv) {
      if (typeof inst._cancelDrag06 === 'function') inst._cancelDrag06();
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('blur', onCancel);
        cv.removeEventListener('lostpointercapture', onCancel);
        document.body.classList.remove('agp-b-dragging');
        inst._cancelDrag06 = null;
      };
      const onCancel = () => {
        const B = inst.st.brush;
        cleanup();
        inst.st.brush = null;
        if (B && B.pid != null) {
          try { cv.releasePointerCapture(B.pid); } catch (_) {}
        }
        if (B) {
          if (B.kind === 'wfall') paintWfall(); else paintSpdist();
        }
      };
      const onMove = (ev) => {
        const B = inst.st.brush; if (!B) return;
        if (ev.isTrusted !== false && ev.pointerType === 'mouse' && ev.buttons === 0) {
          onCancel();
          return;
        }
        const [mx, my] = cvPt06(cv, ev); B.xb = mx; B.yb = my;
        if (!B.moved) {
          if (Math.hypot(mx - B.xa, my - B.ya) <= 3) return;
          B.moved = true; hideTip06(); inst.st.hov = null;
          document.body.style.setProperty('--agp-b-drag-cur', 'grabbing');
          document.body.classList.add('agp-b-dragging');
        }
        if (B.kind === 'wfall') paintWfall(); else paintSpdist();
      };
      const onUp = () => {
        const B = inst.st.brush;
        cleanup();
        inst.st.brush = null;
        if (B && B.pid != null) {
          try { cv.releasePointerCapture(B.pid); } catch (_) {}
        }
        if (!B) return;
        if (!B.moved) { if (B.hitReq != null) selectReq06(B.hitReq); return; }
        const G = B.kind === 'wfall' ? inst.wfG : inst.spG;
        const from = G && G.rubber ? Object.assign({}, G.rubber) : null;
        const hits = B.hits || [], now = performance.now();
        if (!hits.length) {
          if (from) { if (B.kind === 'wfall') inst.wfFade = { box: from, t0: now }; else inst.spFade = { box: from, t0: now }; kick06(); }
          return;
        }
        const reqNums = B.kind === 'wfall' ? hits.map((i) => G.rows[i].reqNum) : hits.map((i) => G.pts[i].reqNum);
        const a = Math.min(...reqNums), b = Math.max(...reqNums);
        if (from && !isReducedMotion()) {
          if (B.kind === 'wfall') inst.wfSnap = { from, t0: now }; else inst.spSnap = { from, t0: now };
        }
        setFilter06({ k: 'range', a, b }, { force: true });
      };
      inst._cancelDrag06 = onCancel;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('blur', onCancel);
      cv.addEventListener('lostpointercapture', onCancel);
    }

    function bindCanvases06() {
      const wf = inst.el.querySelector('canvas[data-fsp-v="wfall"]');
      if (wf && !wf._agp06Bound) {
        wf._agp06Bound = true;
        if (wf.dataset.mini === '1') {
          wf.onclick = () => { if (typeof inst.opts.onFold === 'function') inst.opts.onFold(false); };
        } else {
          wf.onmousemove = (ev) => {
            if (inst.st.brush) return;
            const G = inst.wfG; if (!G || !G.rows.length) return;
            const [mx, my] = cvPt06(wf, ev);
            const inPlot = mx >= G.LW && mx <= G.LW + G.pw && my >= G.topH && my <= G.botY;
            const hit = inPlot ? G.rows.find((o) => my >= o.rowTop && my <= o.rowTop + o.rowH) : null;
            wf._hit = hit ? `req:${hit.reqNum}` : null;
            wf.style.cursor = wf._hit ? 'pointer' : (inPlot ? 'grab' : 'default');
          };
          wf.onpointermove = (ev) => {
            if (inst.st.brush) return;
            const G = inst.wfG; if (!G || !G.rows.length) return;
            const [mx, my] = cvPt06(wf, ev);
            const inPlot = mx >= G.LW && mx <= G.LW + G.pw && my >= G.topH && my <= G.botY;
            const hit = inPlot ? G.rows.find((o) => my >= o.rowTop && my <= o.rowTop + o.rowH) : null;
            if (hit && mx <= hit.barX + hit.totalW + 6) {
              wf.style.cursor = 'pointer';
              if (!inst.st.hov || inst.st.hov.kind !== 'wfall' || inst.st.hov.reqNum !== hit.reqNum) { inst.st.hov = { kind: 'wfall', reqNum: hit.reqNum }; paintWfall(); }
              showTip06(ev, reqTip06(hit.r, hit.capped));
            } else {
              wf.style.cursor = inPlot ? 'grab' : 'default';
              if (inst.st.hov && inst.st.hov.kind === 'wfall') { inst.st.hov = null; paintWfall(); }
              hideTip06();
            }
          };
          wf.onpointerleave = () => { if (!inst.st.brush) { if (inst.st.hov && inst.st.hov.kind === 'wfall') { inst.st.hov = null; paintWfall(); } hideTip06(); } };
          wf.onpointerdown = (ev) => {
            if (ev.button !== 0) return;
            const G = inst.wfG; if (!G || !G.rows.length) return;
            ev.preventDefault();
            const [mx, my] = cvPt06(wf, ev);
            if (mx < G.LW - 2 || my < G.topH - 2 || my > G.botY + 2) return;
            const hit = G.rows.find((o) => my >= o.rowTop && my <= o.rowTop + o.rowH);
            try { wf.setPointerCapture(ev.pointerId); } catch (_) {}
            inst.st.brush = { kind: 'wfall', pid: ev.pointerId, cv: wf, xa: mx, ya: my, xb: mx, yb: my, moved: false, hitReq: hit ? hit.reqNum : null, hits: [] };
            startDrag06(wf);
          };
        }
      }
      const sp = inst.el.querySelector('canvas[data-fsp-v="spdist"]');
      if (sp && !sp._agp06Bound) {
        sp._agp06Bound = true;
        sp.onmousemove = (ev) => {
          if (inst.st.brush) return;
          const G = inst.spG; if (!G) return;
          const [mx, my] = cvPt06(sp, ev);
          if (mx <= G.mid + 2) {
            const b = G.bins.find((o) => o.count > 0 && mx >= o.x - 1 && mx <= o.x + o.w + 1 && my >= G.topY && my <= G.botY + 2);
            sp._hit = b ? (b.slow ? 'flag:slow_ttft' : (b.reqs.length ? `req:${b.reqs[0]}` : null)) : null;
            sp.style.cursor = sp._hit ? 'pointer' : 'default';
            return;
          }
          const inRight = mx >= G.sx0 - 2 && mx <= G.sx0 + G.sW + 2 && my >= G.topY - 2 && my <= G.botY + 2;
          let best = null, bd = 18;
          if (inRight) G.pts.forEach((p) => { const d = Math.hypot(p.x - mx, p.y - my); if (d < bd) { bd = d; best = p; } });
          if (!best && inRight && G.pts.length) {
            let bestDx = 14;
            G.pts.forEach((p) => { const dx = Math.abs(p.x - mx); if (dx < bestDx) { bestDx = dx; best = p; } });
          }
          sp._hit = best ? `req:${best.reqNum}` : null;
          sp.style.cursor = sp._hit ? 'pointer' : (inRight && G.pts.length > 1 ? 'grab' : 'default');
        };
        sp.onpointermove = (ev) => {
          if (inst.st.brush) return;
          const G = inst.spG; if (!G) return;
          const [mx, my] = cvPt06(sp, ev);
          if (mx <= G.mid + 2) {
            const b = G.bins.find((o) => o.count > 0 && mx >= o.x - 1 && mx <= o.x + o.w + 1 && my >= G.topY && my <= G.botY + 2);
            sp.style.cursor = b ? 'pointer' : 'default';
            if (b) {
              if (!inst.st.hov || inst.st.hov.kind !== 'bin' || inst.st.hov.idx !== b.idx) { inst.st.hov = { kind: 'bin', idx: b.idx }; paintSpdist(); }
              showTip06(ev, `<b>首字延迟 ${b.label}</b><div class="tr2"><span>请求数</span><em${b.slow ? ' class="slow"' : ''}>${b.count} 次</em></div><div class="hint">${b.slow ? '单击筛选慢首字 (>6s)' : '单击筛选该桶请求'}</div>`);
            } else { if (inst.st.hov) { inst.st.hov = null; paintSpdist(); } hideTip06(); }
            return;
          }
          const inRight = mx >= G.sx0 - 2 && mx <= G.sx0 + G.sW + 2 && my >= G.topY - 2 && my <= G.botY + 2;
          let best = null, bd = 14;
          if (inRight) G.pts.forEach((p) => { const d = Math.hypot(p.x - mx, p.y - my); if (d < bd) { bd = d; best = p; } });
          if (best) {
            sp.style.cursor = 'pointer';
            if (!inst.st.hov || inst.st.hov.kind !== 'sp' || inst.st.hov.reqNum !== best.reqNum) { inst.st.hov = { kind: 'sp', reqNum: best.reqNum }; paintSpdist(); }
            showTip06(ev, reqTip06(best.r, false));
          } else {
            sp.style.cursor = inRight && G.pts.length > 1 ? 'grab' : 'default';
            if (inst.st.hov) { inst.st.hov = null; paintSpdist(); }
            hideTip06();
          }
        };
        sp.onpointerleave = () => { if (!inst.st.brush) { if (inst.st.hov) { inst.st.hov = null; paintSpdist(); } hideTip06(); } };
        sp.onpointerdown = (ev) => {
          if (ev.button !== 0) return;
          const G = inst.spG; if (!G) return;
          ev.preventDefault();
          const [mx, my] = cvPt06(sp, ev);
          if (mx <= G.mid + 2) {
            const b = G.bins.find((o) => o.count > 0 && mx >= o.x - 1 && mx <= o.x + o.w + 1 && my >= G.topY && my <= G.botY + 2);
            if (!b) return;
            if (b.slow) setFilter06({ k: 'flag', v: 'slow_ttft' });
            else if (b.reqs.length === 1) selectReq06(b.reqs[0]);
            else setFilter06({ k: 'bin', idx: b.idx, lab: b.label, ids: b.reqs });
            return;
          }
          if (mx < G.sx0 - 4 || !G.pts.length) return;
          let best = null, bd = 14;
          G.pts.forEach((p) => { const d = Math.hypot(p.x - mx, p.y - my); if (d < bd) { bd = d; best = p; } });
          if (G.pts.length === 1) { if (best) selectReq06(best.reqNum); return; }
          try { sp.setPointerCapture(ev.pointerId); } catch (_) {}
          inst.st.brush = { kind: 'spdist', pid: ev.pointerId, cv: sp, xa: mx, ya: my, xb: mx, yb: my, moved: false, hitReq: best ? best.reqNum : null, hits: [] };
          startDrag06(sp);
        };
      }
    }

    function render() {
      if (inst.destroyed) return;
      const t = inst.opts.tier || tierOf06(inst.w, inst.h);
      inst.tier = t;
      inst.L = t === 'XS' ? null : lay(t);
      const E = inst.E = eff();
      inst.el.classList.remove('t-XS', 't-C', 't-S', 't-L', 't-M', 't-XL', 't-FS');
      inst.el.classList.add('fsp-card', 'card', `t-${t}`);
      applyCardTheme(inst.el, inst.th);
      inst.el.setAttribute('data-fsp-id', 'timing-speed');
      inst.el.setAttribute('data-tier', t);
      setCardHtmlKeepRz(inst.el, t === 'XS' ? xsHTML(E) : `<div class="hd">${headHTML(E)}</div>${tbHTML(E)}${chartHTML()}${tablesHTML(E)}`, 'timing-speed');
      posInd06(true);
      fitHead06();
      syncScrollFades(inst.el, '.tbs-sc');
      drawWfall();
      drawSpdist();
      bindCanvases06();
    }

    const onElClick = (ev) => {
      const t = ev.target;
      if (inst.opts.hostManaged && t && t.closest && t.closest('[data-fsp-dim]')) return;
      const actBtn = t.closest('[data-act]');
      if (actBtn) {
        const a = actBtn.dataset.act;
        if (a === 'clear') clearFilter06();
        else if (a === 'slow') setFilter06({ k: 'flag', v: 'slow_ttft' });
        else if (a === 'zoom' && inst.st.filter && inst.st.filter.k === 'range') { inst.st.zoom = !inst.st.zoom; inst.st.fv++; render(); }
        else if (a === 'expand' && typeof inst.opts.onFold === 'function') inst.opts.onFold(false);
        else if (a === 'fs' && typeof inst.opts.onFullscreen === 'function') inst.opts.onFullscreen(inst.tier !== 'FS');
        else if (a === 'refresh') {
          actBtn.classList.remove('spin'); void actBtn.offsetWidth; actBtn.classList.add('spin');
          setTimeout(() => actBtn.classList.remove('spin'), 560);
          if (typeof inst.opts.onRefresh === 'function') inst.opts.onRefresh();
          if (inst.wfG) drawWfall();
          if (inst.spG) drawSpdist();
        }
        return;
      }
      const tabBtn = t.closest('.fsp-tabs button[data-tab]');
      if (tabBtn) {
        const k = tabBtn.dataset.tab;
        if (inst.st.tab === k) return;
        inst.st.tab = k;
        const cur = curTab();
        inst.el.querySelectorAll('.fsp-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === cur)));
        posInd06(false);
        const tz = inst.el.querySelector('[data-tabzone]');
        if (tz) { tz.innerHTML = tabTable(inst.E, cur); tz.scrollTop = 0; syncScrollFades(inst.el, '.tbs-sc'); }
        return;
      }
      const sortBtn = t.closest('[data-sort]');
      if (sortBtn) {
        const [tbl, col] = sortBtn.dataset.sort.split(':');
        const cur = inst.st.sort[tbl];
        inst.st.sort[tbl] = cur && cur.col === col ? { col, dir: -cur.dir } : { col, dir: -1 };
        render(); return;
      }
      const phEl = t.closest('[data-ph]'); if (phEl) { setFilter06({ k: 'phase', v: phEl.dataset.ph }); return; }
      const tlEl = t.closest('tr[data-tool]'); if (tlEl) { setFilter06({ k: 'tool', v: tlEl.dataset.tool }); return; }
      const rqEl = t.closest('tr[data-req]'); if (rqEl) { selectReq06(Number(rqEl.dataset.req)); return; }
    };
    const onElOver = (ev) => { if (!inst.st.brush) { const p = ev.target.closest('[data-ph]'); if (p) hoverPhase06(p.dataset.ph); } };
    const onElOut = (ev) => {
      if (!inst.st.brush) {
        const p = ev.target.closest('[data-ph]');
        if (p && (!ev.relatedTarget || !ev.relatedTarget.closest || !ev.relatedTarget.closest('[data-ph]'))) hoverPhase06(null);
      }
    };
    const onElKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        if (inst.st.filter || inst.st.sel != null || inst.st.zoom) {
          ev.preventDefault();
          ev.stopPropagation();
          clearFilter06();
        }
        return;
      }
      const tr = ev.target.closest('tr.r');
      if (tr && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); ev.stopPropagation(); tr.click(); return; }
      const cv = ev.target.closest('canvas[data-fsp-v]');
      if (cv && (ev.key === 'Enter' || ev.key === ' ')) {
        const G = cv.dataset.fspV === 'wfall' ? inst.wfG : inst.spG;
        const nums = G && (G.rows ? G.rows.map((o) => o.reqNum) : G.pts ? G.pts.map((p) => p.reqNum) : []);
        if (!nums || !nums.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (inst.st.sel != null) selectReq06(inst.st.sel);
        else selectReq06(nums[nums.length - 1]);
        return;
      }
      if (cv && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(ev.key)) {
        ev.preventDefault();
        const G = cv.dataset.fspV === 'wfall' ? inst.wfG : inst.spG;
        const nums = G && (G.rows ? G.rows.map((o) => o.reqNum) : G.pts ? G.pts.map((p) => p.reqNum) : []);
        if (!nums || !nums.length) return;
        const idx = nums.indexOf(inst.st.sel), d = (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') ? 1 : -1;
        selectReq06(idx < 0 ? nums[nums.length - 1] : nums[clamp(idx + d, 0, nums.length - 1)]);
      }
    };

    inst.el.addEventListener('click', onElClick);
    inst.el.addEventListener('pointerover', onElOver);
    inst.el.addEventListener('pointerout', onElOut);
    inst.el.addEventListener('keydown', onElKeyDown);

    if (!opts.disableResizeObserver) {
      inst.ro = attachResizeObserver(inst.el, (nw, nh) => {
        if (opts.width || opts.w) return;
        inst.w = nw; inst.h = nh; render();
      });
    }

    render();

    const handle = {
      id: 'timing-speed',
      update(nextData, nextOpts) {
        const u = unpackInput(nextData, nextOpts);
        inst.opts = Object.assign({}, inst.opts, u.opts);
        inst.D = adaptCard06Data(u.data);
        inst.th = detectTheme(inst.el, inst.opts);
        if (inst.opts.hostManaged && typeof inst.opts.dimFocus === 'string') {
          const df = inst.opts.dimFocus;
          if (df === 'ttft' || df === 'out' || df === 'tool') inst.st.filter = { k: 'phase', v: df };
          else if (inst.st.filter && inst.st.filter.k === 'phase') inst.st.filter = null;
        }
        const s2 = measureContainer(inst.el, inst.opts, inst.w, inst.h);
        inst.w = s2.w; inst.h = s2.h;
        render();
      },
      tickLive(pulse) {
        if (inst.destroyed || inst.st.brush) return;
        const p = Number.isFinite(pulse) ? pulse : 0.5;
        const W = inst.wfG;
        if (W && W.cv && W.ctx && W.rows.length) {
          const last = W.rows[W.rows.length - 1];
          const fx = clamp(last.barX + last.totalW + 2, W.LW + 4, W.W - 4);
          const fy = last.barY + last.barH * 0.5;
          const x = W.ctx;
          x.save();
          x.setTransform(W.dpr, 0, 0, W.dpr, 0, 0);
          x.clearRect(fx - 4, fy - 4, 8, 8);
          if (inst.wfBg) x.drawImage(inst.wfBg, (fx - 4) * W.dpr, (fy - 4) * W.dpr, 8 * W.dpr, 8 * W.dpr, fx - 4, fy - 4, 8, 8);
          x.fillStyle = W.col.out || '#338CED';
          x.globalAlpha = 0.28 + 0.55 * p;
          x.beginPath(); x.arc(fx, fy, 1.5 + 1.3 * p, 0, Math.PI * 2); x.fill();
          x.restore();
        }
        const S = inst.spG;
        if (S && S.cv && S.ctx && S.pts.length) {
          const lp = S.pts[S.pts.length - 1];
          const x = S.ctx;
          x.save();
          x.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
          x.fillStyle = lp.col || '#338CED';
          x.globalAlpha = 0.2 + 0.55 * p;
          x.beginPath(); x.arc(lp.x, lp.y, 2 + 1.4 * p, 0, Math.PI * 2); x.fill();
          x.restore();
        }
      },
      resize(w, h) {
        inst.w = Math.max(260, round(w));
        inst.h = Math.max(40, round(h));
        if (inst.opts) { inst.opts.width = inst.w; inst.opts.height = inst.h; inst.opts.w = inst.w; inst.opts.h = inst.h; }
        render();
      },
      setTheme(th) { inst.th = th === 'light' ? 'light' : 'dark'; render(); },
      redrawTheme(th, sharedCss) {
        if (inst.destroyed) return;
        inst.th = th === 'light' ? 'light' : 'dark';
        applyCardTheme(inst.el, inst.th);
        inst.sharedCss = sharedCss || null;
        try {
          drawWfall();
          drawSpdist();
        } finally {
          inst.sharedCss = null;
        }
      },
      setState(patch) { Object.assign(inst.st, patch || {}); render(); },
      getState() { return Object.assign({}, inst.st, { tier: inst.tier, w: inst.w, h: inst.h }); },
      getGeo() { return { wfall: inst.wfG, spdist: inst.spG }; },
      destroy() {
        inst.destroyed = true;
        if (typeof inst._cancelDrag06 === 'function') inst._cancelDrag06();
        if (inst.raf) { cancelAnimationFrame(inst.raf); inst.raf = 0; }
        if (inst.ro) { inst.ro.disconnect(); inst.ro = null; }
        inst.el.removeEventListener('click', onElClick);
        inst.el.removeEventListener('pointerover', onElOver);
        inst.el.removeEventListener('pointerout', onElOut);
        inst.el.removeEventListener('keydown', onElKeyDown);
        if (inst.tipEl && inst.tipEl.parentNode) inst.tipEl.parentNode.removeChild(inst.tipEl);
        delete inst.el._agpB06;
      }
    };
    container._agpB06 = handle;
    return handle;
  }

  function tierOf08(w, h) {
    if (h < 64) return 'XS';
    if (w < 560) return h >= 340 ? 'L' : w < 372 ? 'C' : 'S';
    if (w >= 1000 && h >= 440) return 'FS';
    if (w >= 880 && h >= 300) return 'XL';
    return 'M';
  }
  const C08_PLOT_H = { XS: 24, C: 44, S: 44, L: 74, M: 58, XL: 74, FS: 132 };
  const C08_KINDS = ['compaction', 'injection', 'cache_break', 'retry', 'trim', 'error', 'switch', 'other'];
  const C08_PALETTES = [
    ['#FF8376', '#B1BE62', '#E7AF50', '#F2945F', '#51B9A7', '#F36B79', '#83A6EA', '#A7ADBA'],
    ['#BF392C', '#697A24', '#A95508', '#BB5119', '#1B8173', '#CE354B', '#426DC5', '#626E83']
  ];
  const C08_ICONS = {
    reload: 'M17.4 6.4A7.6 7.6 0 1 0 19.5 14M18 2.5V8h-5.5',
    expand: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
    shrink: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
    zoom: 'M20 20l-5-5M7 10h6M10 7v6M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
    wave: 'M1 17h5v-6h5V5h4v11h4V9h4',
    list: 'M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h12',
    sum: 'M4 5v14h16M9 14v-4m5 4V5m5 9v-2',
    down: 'M5 9l7 7 7-7'
  };
  const c08Ico = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${C08_ICONS[k]}"/></svg>`;
  const c08Btn = (k, title) => `<button class="ib" data-act="${k}" title="${esc(title)}" aria-label="${esc(title)}">${c08Ico(k)}</button>`;
  const c08K = (n) => (Number(n || 0) / 1000).toFixed(1) + 'K';
  const c08Delta = (e) => e.deltaTokens || -e.tokensSaved || 0;
  const c08Change = (e) => {
    const d = c08Delta(e);
    return d ? (d > 0 ? '+' : '-') + c08K(Math.abs(d)) : '—';
  };
  function c08Normalize(t, s) {
    for (const a of [t || '', s || '']) {
      const i = [
        /compact/i,
        /inject|skill|rule|mcp/i,
        /cache|prefix.break/i,
        /retry|backoff/i,
        /trim|drop|prune|truncat|shrink/i,
        /err|fail|abort|interrupt|fatal/i,
        /switch|model|agent|route|mode|handoff/i
      ].findIndex((re) => re.test(a));
      if (i >= 0) return i;
    }
    return 7;
  }

  function adaptCard08Data(data) {
    const contextLimit = Number(data && data.contextLimit) > 0 ? Number(data.contextLimit) : 256000;
    const compactThreshold = Number(data && data.compactThreshold) > 0 ? Number(data.compactThreshold) : Math.round(contextLimit * 0.97);
    const rawAsc = Array.isArray(data && data.asc) && data.asc.length
      ? data.asc
      : (Array.isArray(data && data.requests) ? data.requests.slice().reverse() : []);
    const asc = rawAsc
      .map((r, idx) => ({
        stepIndex: Number.isInteger(r.stepIndex) ? r.stepIndex : (Number(r.n) || (idx + 1)),
        contextTokens: Math.max(0, Math.round(Number(r.contextTokens ?? r.freshInputTokens ?? 0))),
        reqNum: Number(r.n) || (idx + 1),
        timestampMs: Number(r.timestampMs || 0)
      }))
      .sort((a, b) => a.stepIndex - b.stepIndex);

    const stepTimeMap = new Map();
    const rawSteps = Array.isArray(data && data.steps) ? data.steps : [];
    rawSteps.forEach((st) => {
      if (!st) return;
      const sid = Number.isInteger(st.stepId) ? st.stepId : (Number.isInteger(st.stepIndex) ? st.stepIndex : null);
      if (sid != null && Number(st.startMs) > 0) stepTimeMap.set(sid, Number(st.startMs));
    });
    asc.forEach((r) => {
      if (!stepTimeMap.has(r.stepIndex) && r.timestampMs > 0) stepTimeMap.set(r.stepIndex, r.timestampMs);
    });

    const rawEvents = Array.isArray(data && data.events) ? data.events : [];
    const events = rawEvents.map((ev, idx) => {
      const i = Number.isInteger(ev.i) && ev.i >= 0 && ev.i < 8 ? ev.i : c08Normalize(ev.type, ev.summary);
      const stepIndex = Number.isInteger(ev.stepIndex) ? ev.stepIndex : (ev.stepIndex != null && Number.isFinite(Number(ev.stepIndex)) ? Number(ev.stepIndex) : null);
      const deltaTokens = Number(ev.deltaTokens || 0);
      const tokensSaved = Number(ev.tokensSaved || 0) || ((i === 0 || i === 4) && deltaTokens < 0 ? -deltaTokens : 0);
      const reqNum = ev.reqNum != null ? ev.reqNum : (stepIndex == null ? null : (asc.findIndex((r) => r.stepIndex >= stepIndex) + 1) || null);
      const rawSummary = String(ev.summary || '').trim();
      const summaryNeedsLocale = ev.summaryNeedsLocale != null
        ? Boolean(ev.summaryNeedsLocale)
        : (!rawSummary || rawSummary === ev.type || /[a-z0-9]+_[a-z0-9]+/i.test(rawSummary) || /^model\s+\d+$/i.test(rawSummary) || /unknown_drop/i.test(rawSummary) || C08_KINDS.includes(rawSummary));
      return {
        id: ev.id != null ? ev.id : idx,
        stepIndex,
        reqNum,
        type: C08_KINDS[i],
        i,
        deltaTokens,
        tokensSaved,
        summary: rawSummary,
        fromModel: ev.fromModel || '',
        toModel: ev.toModel || '',
        timestampMs: Number(ev.timestampMs || 0),
        summaryNeedsLocale
      };
    }).sort((a, b) => (b.stepIndex ?? -1) - (a.stepIndex ?? -1));

    return { events, asc, steps: rawSteps, stepTimeMap, contextLimit, compactThreshold };
  }

  function mountCard08(container, liveData, options) {
    if (!container) return null;
    const { data, opts } = unpackInput(liveData, options);
    if (container._agpB08) {
      container._agpB08.update(liveData, options);
      return container._agpB08;
    }

    const tFn = (k, fb, vars) => tx(k, fb, vars, inst.opts);
    const sz = measureContainer(container, opts, 960, 380);
    const initState = opts.initialState || {};
    const inst = {
      el: container,
      opts,
      ld: adaptCard08Data(data),
      th: detectTheme(container, opts),
      w: sz.w,
      h: sz.h,
      t: null,
      mini: false,
      split: false,
      rich: false,
      full: Boolean(initState.full),
      evMode: initState.evMode || (opts.cardView === 'bars' ? 'bars' : 'pulse'),
      type: initState.type != null ? initState.type : null,
      range: initState.range || null,
      zoom: initState.zoom || null,
      box: null,
      pin: initState.pin != null ? initState.pin : null,
      drag: null,
      reproject: false,
      sort: [[0, -1], [1, -1]],
      match: [],
      cv: null,
      fx: null,
      rect: null,
      tip: null,
      badge: null,
      pal: null,
      ro: null,
      destroyed: false
    };

    const colors = () => C08_PALETTES[inst.th === 'light' ? 1 : 0];
    const shortOf = (i) => tFn(`b.c08.short.${i}`, ['压缩', '暗装注入', '断缓', '重试', '裁剪', '错误', '切换模型', '其他'][i]);
    const titleOf = (i) => tFn(`b.c08.cat.${i}`, ['上下文压缩', '暗装与技能注入', '前缀断缓重读', '限流退避重试', '静默裁剪清理', '工具或请求错误', '模型切换', '其他异动'][i]);
    const adviceOf = (i) => tFn(`b.c08.adv.${i}`, '');
    const dot08 = (i) => `<i class="dot" style="--c:${colors()[i]}"></i>`;
    const seg08 = (a, n) => '<i class="ind"></i>' + a.map((v, i) => `<button data-index="${i}" aria-pressed="${n === i}">${esc(v)}</button>`).join('');
    const impact08 = (i, n) => (n ? ([0, 4].includes(i) ? tFn('b.c08.release', '释放 ') : i === 2 ? tFn('b.c08.reread', '重读 ') : '+') + c08K(n) : '0K');
    function summaryOf(e) {
      if (!e.summaryNeedsLocale && e.summary) return e.summary;
      if (e.i === 6 && (e.fromModel || e.toModel)) return `${shortOf(6)} · ${[e.fromModel, e.toModel].filter(Boolean).join(' → ')}`;
      return titleOf(e.i);
    }
    function timeOf(e) {
      const ms = e.timestampMs || (e.stepIndex != null ? inst.ld.stepTimeMap.get(e.stepIndex) : 0);
      if (!ms) return '—';
      try { return new Date(ms).toISOString().slice(11, 19); } catch (_) { return '—'; }
    }
    function slide08(el, n) {
      if (!el) return;
      const buttons = [...el.querySelectorAll('button')];
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === n)));
      const b = buttons[n], ind = el.querySelector('.ind');
      if (!b || !ind) return;
      ind.style.width = b.offsetWidth + 'px';
      ind.style.height = b.offsetHeight + 'px';
      ind.style.transform = `translate3d(${b.offsetLeft}px,${b.offsetTop}px,0)`;
    }
    function isMatched08(e) {
      const s = e.stepIndex ?? 1;
      return (inst.type == null || e.i === inst.type) && (!inst.range || (s >= inst.range[0] && s <= inst.range[1]));
    }
    function group08(es) {
      return C08_KINDS.map((type, i) => {
        const members = es.filter((e) => e.type === type);
        return { i, type, count: members.length, total: members.reduce((s, e) => s + (e.tokensSaved > 0 ? e.tokensSaved : Math.abs(e.deltaTokens || 0)), 0) };
      }).filter((g) => g.count);
    }

    function table08(right) {
      const { match, rich, split, ld, sort, t } = inst;
      const groups = group08(match), k = right ? 1 : 0, [key, dir] = sort[k];
      const dataRows = right ? groups : match.slice(0, split ? undefined : rich ? 16 : 8);
      const cols = right
        ? [tFn('b.c08.col.cat', '事件类别'), tFn('b.c08.col.count', '次数'), tFn('b.c08.col.impact', '累计影响'), tFn('b.c08.col.diag', '根因诊断建议')]
        : rich
          ? [tFn('b.c08.col.step', '步骤'), tFn('b.c08.col.req', '请求'), tFn('b.c08.col.time', '时刻'), tFn('b.c08.col.summary', '事件摘要'), tFn('b.c08.col.delta', 'Token 变化')]
          : [tFn('b.c08.col.step', '步骤'), tFn('b.c08.col.summary', '事件摘要'), tFn('b.c08.col.delta', 'Token 变化')];
      const keys = right ? ['cat', 'count', 'impact', 'diag'] : rich ? ['step', 'req', 'time', 'ev', 'delta'] : ['step', 'ev', 'delta'];
      const widths = right ? [t === 'FS' ? 119 : 108, 63, 91, 0] : rich ? [56, 46, 65, 0, 83] : [54, 0, 85];
      const values = (e) => right
        ? [titleOf(e.i), e.count, e.total, adviceOf(e.i)]
        : rich
          ? [e.stepIndex ?? -1, e.reqNum ?? -1, timeOf(e), summaryOf(e), c08Delta(e)]
          : [e.stepIndex ?? -1, summaryOf(e), c08Delta(e)];
      const rows = dataRows.map((e) => ({ e, v: values(e) })).sort((a, b) => {
        const x = a.v[key], y = b.v[key];
        return (typeof x === 'string' ? x.localeCompare(y, 'zh') : x - y) * dir || (right ? b.e.total - a.e.total : 0);
      });
      const num = (j) => (right ? (j === 1 || j === 2) : j === cols.length - 1);
      const heading = split
        ? `<div class="ph">${c08Ico(right ? 'sum' : 'list')}<b>${esc(right ? tFn('b.c08.diagTitle', '类型影响与诊断') : tFn('b.c08.streamTitle', '事件时间流'))}</b><span>${right ? `${groups.length} 类` : `${match.length} 条`}</span><i class="fill"></i><span>${esc(right ? tFn('b.c08.clickCat', '点击类别筛选') : tFn('b.c08.clickLoc', '点击事件定位'))}</span></div>`
        : '';
      const head = cols.map((v, j) => `<th class="${num(j) ? 'num' : ''}" aria-sort="${j === key ? (dir === 1 ? 'ascending' : 'descending') : 'none'}"><button data-fsp-sort="${right ? 'ev_sum' : 'ev'}:${keys[j]}" data-col="${j}">${esc(v)}${j === key ? (dir === 1 ? ' ↑' : ' ↓') : ''}</button></th>`).join('');
      const max = Math.max(1, ...groups.map((g) => g.count));
      const body = rows.map(({ e }) => {
        const i = e.i, warn = [2, 3, 5].includes(i), name = right ? titleOf(i) : summaryOf(e);
        const act = right || e.stepIndex == null ? 'ev:' + e.type : 'step:' + e.stepIndex;
        const main = `<td class="name" title="${esc(name)}">${dot08(i)}${esc(name)}</td>`;
        const cells = right
          ? `${main}<td class="count">${e.count}<i style="--c:${colors()[i]};width:${round(32 * e.count / max)}px"></i></td>`
          : `<td>${e.stepIndex == null ? '—' : 'S' + e.stepIndex}</td>${rich ? `<td>${e.reqNum ? 'R' + e.reqNum : '—'}</td><td>${timeOf(e)}</td>` : ''}${main}`;
        const isSel08 = !right ? inst.pin === e.id : inst.type === i;
        return `<tr tabindex="0" data-fsp-f="${act}" data-i="${i}" ${right ? '' : 'data-id="' + e.id + '"'} aria-selected="${isSel08 ? 'true' : 'false'}" class="${warn ? 'fsp-warnrow ' : ''}${!right && inst.pin === e.id ? 'on' : ''}">${cells}<td class="num ${i === 0 ? 'loss' : i === 2 ? 'reread' : ''}">${right ? impact08(i, e.total) : c08Change(e)}</td>${right ? `<td>${esc(adviceOf(i))}</td>` : ''}</tr>`;
      }).join('');
      const tbl = `<table class="fsp-tbl ${right ? 'totals' : rich ? 'fsp-li4' : 'fsp-li'}" data-table="${right ? 'ev_sum' : 'ev'}"><colgroup>${widths.map((n) => (n ? `<col style="width:${n}px">` : '<col>')).join('')}</colgroup><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
      const empTxt = right
        ? tFn('b.c08.noDiag', '当前上下文运行稳定，暂无异常诊断项')
        : !ld.asc.length
          ? tFn('b.c08.noData', '暂无会话数据')
          : inst.range
            ? tFn('b.c08.noRangeEv', '区间内无事件')
            : tFn('b.c08.noEvents', '当前会话运行平稳 · 暂无断缓或压缩事件');
      return `<section class="fsp-pane">${heading}<div class="fsp-bd">${dataRows.length ? tbl : `<div class="fsp-emp">${esc(empTxt)}${!right && inst.range ? `<button data-act="clear">${esc(tFn('b.common.clearFilter', '清除筛选'))}</button>` : ''}</div>`}</div></section>`;
    }

    function tables08() {
      const ldg = inst.el.querySelector('.ledger');
      if (!ldg) return;
      const nextHtml = table08(false) + (inst.split ? table08(true) : '');
      if (ldg._fspLastHtml === nextHtml && ldg.firstChild) return;
      const sc08 = __AGFspScrollGuard.capture(ldg, { includeRoot: false });
      ldg._fspLastHtml = nextHtml;
      ldg.innerHTML = nextHtml;
      __AGFspScrollGuard.restore(ldg, sc08);
      syncScrollFades(inst.el, '.fsp-bd');
    }

    function ctxOf(cv, w, h) {
      const d = window.devicePixelRatio || 1;
      const pw = round(w * d), ph = round(h * d);
      if (cv.width !== pw || cv.height !== ph) {
        cv.width = pw; cv.height = ph;
      }
      const ctx = cv.getContext('2d');
      ctx.setTransform(cv.width / w, 0, 0, cv.height / h, 0, 0);
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      ctx.clearRect(0, 0, w, h);
      return ctx;
    }
    function geometry08() {
      const { cv, mini, ld, zoom, full } = inst;
      let w = 0, h = 0;
      if (inst.themeOnly && cv._fspCssW > 0 && cv._fspCssH > 0) {
        w = cv._fspCssW; h = cv._fspCssH;
      } else {
        w = cv.clientWidth; h = cv.clientHeight;
        if (w > 0 && h > 0) { cv._fspCssW = w; cv._fspCssH = h; }
      }
      const geoKey = `${zoom ? `${zoom[0]}-${zoom[1]}` : ''}|${full ? 1 : 0}|${mini ? 1 : 0}|${w}|${h}`;
      if (cv._geo && cv._geoLd === ld && cv._geoKey === geoKey) {
        return cv._geo;
      }
      let maxStep = 4;
      for (let i = 0; i < ld.asc.length; i++) if (ld.asc[i].stepIndex > maxStep) maxStep = ld.asc[i].stepIndex;
      for (let i = 0; i < ld.steps.length; i++) { const sid = Number(ld.steps[i].stepId || 0); if (sid > maxStep) maxStep = sid; }
      for (let i = 0; i < ld.events.length; i++) { const esi = ld.events[i].stepIndex || 0; if (esi > maxStep) maxStep = esi; }
      const [lo, hi] = zoom || [1, maxStep];
      const inView = (s) => s >= lo && s <= hi;
      const events = ld.events.filter((e) => inView(e.stepIndex ?? 1));
      const asc = ld.asc.filter((r) => inView(r.stepIndex));
      if (!asc.length && ld.asc.length) {
        const lastBefore = ld.asc.slice().reverse().find((r) => r.stepIndex <= lo) || ld.asc[0];
        asc.push(Object.assign({}, lastBefore, { stepIndex: lo }));
      }
      let peak = 1, low = Infinity;
      for (let i = 0; i < asc.length; i++) {
        const ct = asc[i].contextTokens;
        if (ct > peak) peak = ct;
        if (ct < low) low = ct;
      }
      if (!Number.isFinite(low)) low = peak;
      const fixed = full || peak >= 0.85 * ld.compactThreshold || events.some((e) => !e.i);
      const min = !fixed && low / peak > 0.38 ? Math.floor(low * 0.78) : 0;
      const max = fixed ? ld.contextLimit : min + Math.ceil((peak - min) * 1.12 / 100) * 100;
      const wide = w >= 535 && !mini, left = mini ? 4 : wide ? 42 : 6, right = w - (mini ? 4 : 7);
      const base = h - (mini ? 3 : h >= 60 ? 17 : 12), top = mini ? 3 : h >= 60 ? 7 : 4;
      const X = (s) => (hi === lo ? round((left + right) / 2) : round(left + (s - lo) / Math.max(1, hi - lo) * (right - left)));
      const Y = (n) => base - round(clamp((n - min) / Math.max(1, max - min), 0, 1) * (base - top));
      const points = asc.map((r) => ({ x: X(r.stepIndex), y: Y(r.contextTokens), s: r.stepIndex, n: r.contextTokens }));
      const segments = [];
      for (let j = 0; j < points.length; j++) {
        const a = points[j], b = points[j + 1] || a;
        segments.push({ x: a.x, y: a.y - 1, w: Math.max(1, b.x - a.x), h: 2, s: a.s, end: b.s });
        if (a.y !== b.y) segments.push({ x: b.x - 1, y: Math.min(a.y, b.y), w: 2, h: Math.abs(a.y - b.y), s: b.s, end: b.s });
      }
      const markers = [], r = mini ? 2 : h >= 60 ? 3 : 2, gap = mini ? 6 : 7;
      for (const ev of events.slice().reverse()) {
        const s = ev.stepIndex ?? 1, cx = X(s), drop = !ev.i;
        let x = cx, lane = 0;
        if (!drop) {
          for (let p = 0; p < markers.length + 1; p++) {
            const off = Math.ceil(p / 2) * (p % 2 ? -1 : 1) * (2 * r + 2);
            x = clamp(cx + off, r + 1, w - r - 1);
            lane = [0, 1, 2].find((l) => !markers.some((m) => Math.abs(m.cx - x) < (m.lane === -1 ? 7 : 2 * r + 1) && (m.lane === l || m.lane === -1)));
            if (lane != null) break;
          }
        }
        const cy = drop ? (mini ? 5 : 7) : base - (mini ? 2 : 4) - (lane || 0) * gap;
        const topY = drop ? 3 : cy - r, botY = drop ? base : cy + r, half = drop ? (mini ? 2 : 4.5) : r;
        markers.push({ kind: drop ? 'compaction' : 'dot', lane: drop ? -1 : lane, ev, s, cx: x, cy, x: round(x - half), y: topY, w: round(2 * half), h: botY - topY, topY, botY });
      }
      cv._geoLd = ld;
      cv._geoKey = geoKey;
      return cv._geo = { w, h, base, top, left, right, wide, peak, max, min, fixed, lo, hi, points, segments, markers, X, Y, threshold: Y(ld.compactThreshold) };
    }
    const ln08 = (ctx, x, y, u, v, col, width = 1) => { ctx.strokeStyle = col; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(u, v); ctx.stroke(); };
    const cir08 = (ctx, x, y, r, color, stroke, width = 1) => {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      if (color) { ctx.fillStyle = color; ctx.fill(); }
      if (stroke) { ctx.lineWidth = width; ctx.strokeStyle = stroke; ctx.stroke(); }
    };
    const lab08 = (ctx, s, x, y, color, align = 'left') => { ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(s, x, y); };

    function plot08() {
      const { mini, cv, ld } = inst;
      if (!cv) return;
      if (!inst.themeOnly || !(cv._fspCssW > 0 && cv._fspCssH > 0)) {
        if (!cv.clientWidth || !cv.clientHeight) return;
      }
      const g = geometry08();
      const { w, h, left, right, base, wide, points, markers, fixed, Y, threshold, lo, hi } = g;
      const shared = inst.sharedCss;
      const ctx = ctxOf(cv, w, h), style = shared ? null : getComputedStyle(cv);
      const color = (k) => (shared ? shared.get('--' + k) : style.getPropertyValue('--' + k).trim());
      const ink = color('ink'), mute = color('t2'), fresh = color('fresh'), bg = color('card'), drop = color('drop'), grid = color('line-2'), ok = color('ok');
      inst.pal = { ink, mute, fresh, bg, drop, grid, ok };
      if (!mini) {
        const ov = inst.el.querySelector('.overlay');
        if (ov) inst.fx = ctxOf(ov, w, h);
      }
      ctx.font = (h >= 60 ? '10' : '9') + 'px ' + FF;
      cv.setAttribute('aria-disabled', String(!ld.asc.length));
      cv._evMode = inst.evMode || 'pulse';
      cv._brush = mini ? null : { kind: 'step', w, mx: Math.max(1, hi), maxStep: Math.max(1, hi), sMin: lo, sMax: hi };
      cv._hit = null;

      if (!ld.asc.length) {
        if (!mini) {
          ln08(ctx, left, base + 0.5, right, base + 0.5, grid, 1);
          ctx.setLineDash([4, 4]);
          ln08(ctx, left, g.top + 8.5, right, g.top + 8.5, drop + '66', 1);
          ctx.setLineDash([]);
          if (wide) {
            lab08(ctx, '97%', left - 8, g.top + 11, drop, 'right');
            lab08(ctx, '0', left - 8, base + 3, mute, 'right');
          }
          lab08(ctx, tFn('b.c08.waitFirst', '等待首次请求 · 上下文脉冲轨就绪'), (left + right) / 2, (g.top + base) / 2 + 4, mute, 'center');
        } else {
          ln08(ctx, 0, h / 2, w, h / 2, grid);
        }
        return;
      }

      if (!mini) {
        const n = h > 100 ? 4 : 2;
        for (let j = 0; j < n; j++) {
          const v = g.min + (g.max - g.min) * j / n, y = Y(v);
          ln08(ctx, left, y + 0.5, right, y + 0.5, grid, 0.7);
          if (wide) lab08(ctx, (j === 0 && g.min ? '// ' : '') + (v ? round(v / 1000) + 'K' : '0'), left - 8, y + 3, mute, 'right');
        }
        if (wide) lab08(ctx, fixed ? '97%' : round(g.max / 1000) + 'K', left - 8, (fixed ? threshold : g.top) + 3, fixed ? drop : mute, 'right');
        if (fixed) {
          ctx.setLineDash([4, 4]); ln08(ctx, left, threshold + 0.5, right, threshold + 0.5, drop + 'ad'); ctx.setLineDash([]);
          if (!wide) lab08(ctx, '97%', 0, 10, drop);
        }
        const ticks = h >= 60 ? (wide && w > 800 ? 6 : 2) : 1;
        for (let k = 0; k <= ticks; k++) {
          if (hi - lo < ticks && k && k < ticks) continue;
          const s = round(lo + (hi - lo) * k / ticks);
          if (k && k < ticks) ln08(ctx, g.X(s), g.top, g.X(s), base, grid, 0.5);
          if (k === 0 || lo !== hi) lab08(ctx, 'S' + s, k === 0 ? left : k === ticks ? right : g.X(s), h - 2, mute, !k ? 'left' : k === ticks ? 'right' : 'center');
        }
      }

      ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        const p = points[i]; ctx.lineTo(p.x, points[i - 1].y); ctx.lineTo(p.x, p.y);
      }
      ctx.lineJoin = 'round'; ctx.strokeStyle = fresh; ctx.lineWidth = mini ? 1.1 : h < 60 ? 1.3 : 1.65; ctx.stroke();
      const last = points[points.length - 1];
      ctx.lineTo(last.x, base); ctx.lineTo(left, base); ctx.closePath(); ctx.fillStyle = fresh + '18'; ctx.fill();
      cir08(ctx, last.x, last.y, mini ? 1.7 : h >= 60 ? 3 : 2.2, fresh, bg);

      if (!markers.length && !mini) {
        const maxTicks = Math.max(4, Math.floor((right - left) / 14));
        const stepP = Math.max(1, Math.ceil(points.length / maxTicks));
        ctx.save();
        for (let i = 0; i < points.length; i += stepP) {
          const p = points[i];
          ctx.globalAlpha = 0.45;
          ln08(ctx, p.x + 0.5, base - 5, p.x + 0.5, base, fresh, 1);
          ctx.globalAlpha = 0.72;
          cir08(ctx, p.x + 0.5, base - 5, 1.5, fresh, null);
        }
        ctx.restore();
      }

      if (inst.evMode === 'bars' && !mini) {
        const palColsBars = colors();
        const byStep = new Map();
        for (const m of markers) {
          const arr = byStep.get(m.s) || [];
          arr.push(m.ev.i);
          byStep.set(m.s, arr);
        }
        const maxCntB = Math.max(1, ...[...byStep.values()].map((a) => a.length));
        const plotH08 = Math.max(12, base - g.top - 4);
        byStep.forEach((idxs, s) => {
          const cx = g.X(s);
          const bh = Math.max(6, round((idxs.length / maxCntB) * plotH08 * 0.72));
          ctx.fillStyle = palColsBars[idxs[0]] || fresh;
          ctx.globalAlpha = 0.85;
          ctx.fillRect(cx - 3, base - bh, 6, bh);
        });
        ctx.globalAlpha = 1;
      }

      const labels = [], palCols = colors();
      for (const m of markers) {
        const { ev, cx, cy, topY, botY } = m, col = palCols[ev.i];
        if (!isMatched08(ev)) ctx.globalAlpha = 0.22;
        if (m.kind === 'dot') {
          cir08(ctx, cx, cy, (mini ? 1.6 : m.w / 2) + 0.6, bg, null);
          cir08(ctx, cx, cy, mini ? 1.6 : m.w / 2, col, bg, mini ? 0.6 : 1);
        } else {
          const after = points.findIndex((p) => p.s === m.s), before = points[after - 1], y = (points[after] && points[after].y) ?? base;
          ln08(ctx, cx, topY, cx, botY, bg, 3.2);
          ln08(ctx, cx, topY, cx, botY, col + '99', 1);
          ln08(ctx, cx, (before && before.y) ?? topY, cx, y, col, mini ? 1 : 2);
          const a = m.w / 2;
          ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(cx - a, topY); ctx.lineTo(cx + a, topY); ctx.lineTo(cx, topY + a + 1); ctx.fill();
          if (!mini) {
            cir08(ctx, cx, y, 2.2, col, bg);
            const txt = c08Change(ev), tw = Math.ceil(ctx.measureText(txt).width) + 9;
            const x = cx + tw + 8 < right ? cx + 6 : cx - 6 - tw;
            const b = clamp(round((((before && before.y) || topY) + y) / 2), 10, base - 9);
            const yTop08 = b - 7;
            const overlaps08 = labels.some((l) => !(x + tw + 4 <= l.x || x >= l.x + l.w + 4) && Math.abs(yTop08 - l.y) < 16);
            if (x >= left && !overlaps08) {
              ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x, yTop08, tw, 14, 4); ctx.fill();
              ctx.fillStyle = col + '17'; ctx.fill();
              lab08(ctx, txt, x + tw / 2, b + 3, col, 'center');
              labels.push({ x, y: yTop08, w: tw, h: 14 });
            }
          }
        }
        ctx.globalAlpha = 1;
      }
      g.labels = labels;
      if (!mini) {
        if (!inst.themeOnly) {
          const read = inst.el.querySelector('.read');
          if (read) {
            const rightInfo = fixed
              ? `<i class="scale"></i><strong>${esc(tFn('b.c08.compactLine', "Auto-Compact · 97%"))}</strong>`
              : (!ld.events.length ? `<span class="calm">${esc(tFn('b.c08.calmSummary', "Stable Baseline · 0 Events"))}</span>` : esc(tFn('b.c08.axisAuto', "Auto")));
            read.innerHTML = `<span class="wave">${c08Ico('wave')}</span>${esc(tFn('b.c08.levelLabel', "Context Level"))} <b>${c08K(last.n)}</b> / ${c08K(ld.contextLimit)}<i class="fill"></i>${rightInfo}`;
          }
        }
        if (inst.range && !inst.zoom && inst.box) {
          if (inst.reproject) {
            const items = g.markers.concat(g.segments).filter((m) => m.s >= inst.range[0] && (m.end ?? m.s) <= inst.range[1]);
            if (items.length) inst.box = envelope08(items);
            inst.reproject = false;
          }
          showBox08(inst.box);
        }
        highlight08();
      }
    }

    function nearest08(g, x, y) {
      let d = 121.01, res = null;
      for (const m of g.markers) {
        const dy = m.lane === -1 ? y - clamp(y, m.topY, m.botY) : y - m.cy;
        const q = (x - m.cx) * (x - m.cx) + dy * dy;
        if (q < d) { res = m; d = q; }
      }
      return res;
    }
    const outline08 = (m) => ({ x: m.x - 0.5, y: m.topY - 0.5, w: m.w + 1, h: m.h + 1 });
    function ring08(ctx, m, pal) {
      const b = outline08(m);
      if (m.lane !== -1) cir08(ctx, m.cx, m.cy, b.w / 2, null, pal.ink);
      else { ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 2); ctx.strokeStyle = pal.ink; ctx.lineWidth = 1; ctx.stroke(); }
    }
    function highlight08(m = null) {
      const g = inst.cv && inst.cv._geo;
      if (!g || !inst.fx || !inst.pal || !inst.tip) return;
      const pin = g.markers.find((a) => a.ev.id === inst.pin);
      inst.fx.clearRect(0, 0, g.w, g.h);
      if (pin && pin !== m) ring08(inst.fx, pin, inst.pal);
      inst.tip.hidden = !m;
      if (!m) return;
      inst.fx.setLineDash([2, 3]); ln08(inst.fx, m.cx, 2, m.cx, g.base, inst.pal.ink + '77'); inst.fx.setLineDash([]);
      ring08(inst.fx, m, inst.pal);
      const e = m.ev, s = summaryOf(e);
      inst.tip.dataset.eventId = e.id;
      inst.tip.innerHTML = `<small>${e.stepIndex == null ? '—' : 'S' + m.s}　${e.reqNum ? 'R' + e.reqNum : '—'}　${esc(s !== titleOf(e.i) ? titleOf(e.i) : timeOf(e))}</small><div>${dot08(e.i)}　${esc(s.slice(0, 34))}${s.length > 34 ? '…' : ''}　${e.i === 2 && !s.endsWith('重读') ? '重读 ' : ''}${c08Change(e)}</div>`;
      const x = m.cx + 12;
      inst.tip.style.left = clamp(x + inst.tip.offsetWidth <= g.w ? x : m.cx - inst.tip.offsetWidth - 12, 0, Math.max(0, g.w - inst.tip.offsetWidth)) + 'px';
      inst.tip.style.top = clamp(m.cy - inst.tip.offsetHeight - 13, 0, Math.max(0, g.h - inst.tip.offsetHeight)) + 'px';
    }
    function locate08(m, scroll = false) {
      if (!m) return;
      if (m.ev.stepIndex == null) { inst.type = inst.type === m.ev.i ? null : m.ev.i; inst.pin = null; render(); return; }
      const nextPin = inst.pin === m.ev.id ? null : m.ev.id;
      inst.pin = nextPin;
      inst.el.querySelectorAll('tr[data-id]').forEach((r) => {
        const on = nextPin != null && Number(r.dataset.id) === nextPin;
        r.classList.toggle('on', on);
        r.setAttribute('aria-selected', on ? 'true' : 'false');
        if (scroll && on && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' });
      });
      if (nextPin == null) {
        highlight08(null);
        if (inst.tip) inst.tip.hidden = true;
      } else {
        highlight08(m);
      }
    }
    function showBox08(b) {
      if (!inst.rect) return;
      inst.rect.hidden = false;
      inst.rect.style.transform = `translate3d(${b.x}px,${b.y}px,0)`;
      inst.rect.style.width = b.w + 'px';
      inst.rect.style.height = b.h + 'px';
    }
    function envelope08(hits) {
      let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity, s = Infinity, t = -Infinity;
      for (const a of hits) {
        x = Math.min(x, a.x); y = Math.min(y, a.y); r = Math.max(r, a.x + a.w); b = Math.max(b, a.y + a.h);
        s = Math.min(s, a.s); t = Math.max(t, a.end ?? a.s);
      }
      return { x: x - 1.5, y: y - 1.5, w: r - x + 3, h: b - y + 3, s, t };
    }
    function brush08(x, y) {
      const { drag, fx, pal, badge } = inst, g = inst.cv._geo;
      const l = Math.min(drag.x, x), r = Math.max(drag.x, x), t = Math.min(drag.y, y), b = Math.max(drag.y, y);
      const raw = { x: l, y: t, w: Math.max(1, r - l), h: Math.max(1, b - t) };
      const hits = [];
      fx.clearRect(0, 0, g.w, g.h); fx.beginPath();
      const overlaps = (m) => m.x < r && m.x + m.w > l && m.y < b && m.y + m.h > t;
      for (const a of g.segments) {
        if (!overlaps(a)) continue;
        hits.push(a);
        if (a.h === 2) { fx.moveTo(a.x, a.y + 1); fx.lineTo(a.x + a.w, a.y + 1); }
        else { fx.moveTo(a.x + 1, a.y); fx.lineTo(a.x + 1, a.y + a.h); }
      }
      fx.lineWidth = 1.5; fx.strokeStyle = pal.ink; fx.stroke();
      for (const m of g.markers) if (overlaps(m)) { hits.push(m); ring08(fx, m, pal); }
      showBox08(raw);
      const snap = hits.length ? envelope08(hits) : null;
      drag.raw = raw; drag.snap = snap;
      badge.hidden = !snap;
      if (snap) {
        badge.textContent = `S${snap.s}–S${snap.t}`;
        badge.style.transform = `translate3d(${clamp(l, 0, Math.max(0, g.w - 92))}px,${Math.max(0, t - 20)}px,0)`;
      }
    }
    function release08() {
      const { raw, snap } = inst.drag;
      inst.badge.hidden = true;
      if (!snap) { render(); return; }
      inst.range = [snap.s, snap.t]; inst.box = snap; inst.pin = null;
      if (inst.zoom) { inst.zoom = null; inst.reproject = true; }
      render();
      if (!isReducedMotion() && inst.rect && inst.rect.animate && snap === inst.box) {
        inst.rect.animate([
          { transform: `translate3d(${raw.x}px,${raw.y}px,0) scale(${raw.w / Math.max(1, snap.w)},${raw.h / Math.max(1, snap.h)})`, transformOrigin: '0 0' },
          { transform: `translate3d(${snap.x}px,${snap.y}px,0) scale(1,1)`, transformOrigin: '0 0' }
        ], { duration: 150, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
      }
    }
    function listen08() {
      const cv = inst.cv, g = cv && cv._geo;
      if (!cv || !g) return;
      let hot = null;
      const pos = (e) => {
        const b = (inst.drag && inst.drag.bounds) || cv.getBoundingClientRect();
        return [clamp(round((e.clientX - b.left) * g.w / Math.max(1, b.width)), 0, g.w), clamp(round((e.clientY - b.top) * g.h / Math.max(1, b.height)), 0, g.h)];
      };
      cv.onmousemove = (e) => {
        if (inst.drag) return;
        const [x, y] = pos(e);
        const m = nearest08(g, x, y);
        cv._hit = m ? (m.ev.stepIndex != null ? `step:${m.ev.stepIndex}` : `ev:${m.ev.type}`) : null;
        cv.style.cursor = m ? 'pointer' : 'grab';
      };
      cv.onpointerdown = (e) => {
        if (inst.drag || e.button || !e.isPrimary) return;
        const [x, y] = pos(e);
        try { cv.setPointerCapture(e.pointerId); } catch (_) {}
        inst.drag = { x, y, id: e.pointerId, bounds: cv.getBoundingClientRect() }; hot = null; highlight08();
      };
      const cancelDrag08 = () => {
        if (!inst.drag) return;
        const pid = inst.drag.id;
        inst.drag = null;
        document.body.classList.remove('agp-b-dragging');
        if (pid != null) { try { cv.releasePointerCapture(pid); } catch (_) {} }
        render();
      };
      inst._cancelDrag08 = cancelDrag08;
      cv.onpointermove = (e) => {
        const d = inst.drag;
        if (d && e.pointerId !== d.id) return;
        if (d && e.isTrusted !== false && e.pointerType === 'mouse' && e.buttons === 0) {
          cancelDrag08();
          return;
        }
        const [x, y] = pos(e);
        if (!d) {
          const m = nearest08(g, x, y);
          if (hot !== m) { hot = m; cv.style.cursor = m ? 'pointer' : 'grab'; highlight08(m); }
          return;
        }
        if (!d.raw) {
          if (Math.hypot(x - d.x, y - d.y) <= 3) return;
          document.body.style.setProperty('--agp-b-drag-cur', 'grabbing');
          document.body.classList.add('agp-b-dragging');
        }
        brush08(x, y);
      };
      cv.onpointerup = (e) => {
        const d = inst.drag; if (!d || d.id !== e.pointerId) return;
        const [x, y] = pos(e);
        if (d.raw || Math.hypot(x - d.x, y - d.y) > 3) { brush08(x, y); release08(); }
        else {
          const m = nearest08(g, x, y);
          if (m) locate08(m, true);
          else {
            inst.pin = null;
            highlight08(null);
            if (inst.tip) inst.tip.hidden = true;
            inst.el.querySelectorAll('tr.on').forEach((r) => {
              r.classList.remove('on');
              r.setAttribute('aria-selected', 'false');
            });
          }
        }
        inst.drag = null; document.body.classList.remove('agp-b-dragging');
      };
      cv.onpointercancel = cancelDrag08;
      cv.addEventListener('lostpointercapture', cancelDrag08);
      cv.onpointerleave = () => { if (!inst.drag) { hot = null; highlight08(); } };
      cv.onkeydown = (e) => {
        const a = g.markers; if (!a.length) return;
        if (e.key === 'Escape' && inst.pin != null) {
          e.preventDefault();
          e.stopPropagation();
          inst.pin = null;
          highlight08(null);
          if (inst.tip) inst.tip.hidden = true;
          inst.el.querySelectorAll('tr[data-id]').forEach((r) => { r.classList.remove('on'); r.setAttribute('aria-selected', 'false'); });
          return;
        }
        if (e.key.startsWith('Arrow')) {
          e.preventDefault();
          const d = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1;
          hot = a[(a.indexOf(hot) + (hot ? d : d === 1 ? 1 : 0) + a.length) % a.length];
          highlight08(hot);
        }
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); locate08(hot || a[0], true); }
      };
      cv.onblur = () => { if (!inst.drag) { hot = null; highlight08(); } };
    }

    function header08() {
      const { match, w, t, range, type, zoom, full } = inst;
      const gs = group08(match), count = `${match.length} ${tFn('b.c08.evUnit', '事件')}`;
      const compact = (gs.find((g) => g.i === 0) || {}).count || 0;
      const compactText = match.length ? `${count} · ${compact} ${tFn('b.c08.compactUnit', '压缩')}` : count;
      if (inst.mini) return `<button class="summary fsp-sumb" data-act="open"><b>${esc(tFn('b.c08.title', '上下文事件'))}</b><canvas class="fsp-mini" data-fsp-v="evline"></canvas>${esc(compactText)}${c08Ico('down')}</button>`;
      const has = range || type != null;
      const text = (range ? 'S' + range.join('–S') + ' · ' : '') + (type == null ? count : `${type === 2 ? '断缓重读' : shortOf(type)} · ${match.length} 次`);
      const chips = has ? `<div class="filter"><button class="chip" data-act="clear" title="${esc(tFn('b.common.clearFilter', '清除筛选'))} · ${esc(text)}"><i>${esc(text)}</i><span>×</span></button>${range ? `<button class="zc" data-act="zoom">${c08Ico('zoom')}${esc(zoom ? tFn('b.common.unzoom', '复原全程') : tFn('b.common.zoom', '缩放到区间'))}</button>` : ''}</div>` : '';
      const compactLinks = t === 'C', sub = w < 880 && !compactLinks, below = has && sub;
      const links = `<div class="links${sub ? ' sub' : ''}">${compactLinks ? (!match.length ? esc(count) : `<button class="type-picker" data-act="types" aria-expanded="false" title="按类型筛选">${esc(compactText)}${c08Ico('down')}</button>`) : gs.map(({ i, count: cnt, type: tp }) => `<button data-fsp-f="ev:${tp}" title="${esc(titleOf(i))}" aria-pressed="${inst.type === i}">${dot08(i)}${esc(shortOf(i))} <b>${cnt}</b></button>`).join('') || esc(count)}</div>`;
      const expand = t === 'FS' ? c08Btn('shrink', tFn('b.common.unfs', '退出全屏')) : c08Btn('expand', tFn('b.common.fs', '全屏展开'));
      const evMode = inst.evMode || 'pulse';
      const modeSw = `<div role="group" aria-label="视图" class="seg evmode"><button type="button" data-fsp-vsw="context-events:pulse" aria-pressed="${evMode === 'pulse'}">●</button><button type="button" data-fsp-vsw="context-events:bars" aria-pressed="${evMode === 'bars'}">▮</button></div>`;
      return `<div class="hd"><h2>${esc(tFn('b.c08.title', '上下文事件'))}</h2>${below ? '' : chips}<i class="fill"></i>${sub || (has && compactLinks) ? '' : links}` +
        `${modeSw}<div role="group" aria-label="纵轴" class="seg axis fsp-tabs">${seg08([tFn('b.c08.axisAuto', '自适应'), t === 'C' ? tFn('b.c08.axis97', '97%') : tFn('b.c08.axisFull', '全量轴')], Number(full))}</div>${c08Btn('reload', tFn('b.common.refresh', '刷新'))}${expand}</div>` +
        `${below ? '<div class="extra">' + chips + '</div>' : ''}${sub && !below ? links : ''}` +
        `${compactLinks && !has && gs.length ? `<div class="type-popup" hidden>${gs.map((g) => `<button data-fsp-f="ev:${g.type}">${dot08(g.i)}${esc(titleOf(g.i))}<b>${g.count}</b></button>`).join('')}</div>` : ''}`;
    }

    function render() {
      if (inst.destroyed) return;
      const t = inst.t = inst.opts.tier || tierOf08(inst.w, inst.h);
      inst.mini = t === 'XS'; inst.split = t === 'XL' || t === 'FS'; inst.rich = inst.split || t === 'L' || t === 'M';
      inst.match = inst.ld.events.filter(isMatched08);
      inst.el.classList.remove('t-XS', 't-C', 't-S', 't-L', 't-M', 't-XL', 't-FS');
      inst.el.classList.add('fsp-card', 'card', `t-${t}`);
      applyCardTheme(inst.el, inst.th);
      inst.el.setAttribute('data-fsp-id', 'context-events');
      inst.el.setAttribute('data-tier', t);
      setCardHtmlKeepRz(inst.el, header08() + (inst.mini ? '' : `${inst.split && inst.ld.asc.length ? '<div class="read"></div>' : ''}` +
        `<div class="plot" style="height:${C08_PLOT_H[t] || 74}px">` +
        `<canvas data-fsp-v="evline" tabindex="0" aria-label="上下文水位脉冲时间轴"></canvas>` +
        `<canvas class="overlay" aria-hidden="true"></canvas>` +
        `<div class="box" hidden></div><div class="badge" hidden></div><div class="tip" role="status" hidden></div></div>` +
        `<div class="ledger ${inst.split ? 'fsp-split2' : ''}"></div>`), 'context-events');
      inst.cv = inst.el.querySelector('canvas[data-fsp-v="evline"]');
      inst.rect = inst.el.querySelector('.box');
      inst.tip = inst.el.querySelector('.tip');
      inst.badge = inst.el.querySelector('.badge');
      if (!inst.mini) {
        slide08(inst.el.querySelector('.axis'), Number(inst.full));
        tables08();
      }
      plot08();
      if (!inst.mini && inst.ld.asc.length) listen08();
    }

    const onElClick = (e) => {
      if (inst.opts.hostManaged && e.target && e.target.closest && e.target.closest('[data-fsp-vsw]')) return;
      const vsw = e.target && e.target.closest && e.target.closest('[data-fsp-vsw]');
      if (vsw) {
        const nextMode = String(vsw.dataset.fspVsw || '').endsWith(':bars') ? 'bars' : 'pulse';
        if (inst.evMode !== nextMode) { inst.evMode = nextMode; render(); }
        return;
      }
      const a = e.target.closest('button,tr[data-fsp-f]'); if (!a) return;
      const { act, index, fspF, col, id } = a.dataset;
      if (act === 'types') {
        const menu = inst.el.querySelector('.type-popup');
        if (!menu) return;
        menu.hidden = !menu.hidden; a.setAttribute('aria-expanded', String(!menu.hidden));
        return;
      }
      if (index != null) {
        inst.full = Boolean(Number(index)); slide08(a.parentElement, Number(index));
        inst.reproject = Boolean(inst.range);
        plot08();
        if (inst.range && !inst.zoom && inst.cv && inst.cv._geo) {
          const g = inst.cv._geo;
          const items = g.markers.concat(g.segments).filter((m) => m.s >= inst.range[0] && (m.end ?? m.s) <= inst.range[1]);
          if (items.length) showBox08(inst.box = envelope08(items));
        }
        return;
      }
      if (col != null) {
        const right = a.closest('.totals') ? 1 : 0, old = inst.sort[right];
        inst.sort[right] = [Number(col), old[0] === Number(col) ? -old[1] : -1];
        tables08(); return;
      }
      if (fspF && fspF.startsWith('step:')) {
        const evId = Number(id);
        const m = inst.cv && inst.cv._geo && inst.cv._geo.markers.find((mk) => mk.ev.id === evId);
        if (m) locate08(m);
        else if (Number.isFinite(evId)) {
          const nextPin = inst.pin === evId ? null : evId;
          inst.pin = nextPin;
          inst.el.querySelectorAll('tr[data-id]').forEach((r) => {
            const on = nextPin != null && Number(r.dataset.id) === nextPin;
            r.classList.toggle('on', on);
            r.setAttribute('aria-selected', on ? 'true' : 'false');
          });
          if (nextPin == null) {
            highlight08(null);
            if (inst.tip) inst.tip.hidden = true;
          }
        }
        return;
      }
      if (fspF && fspF.startsWith('ev:')) {
        const idx = C08_KINDS.indexOf(fspF.slice(3));
        inst.type = inst.type === idx ? null : idx; inst.pin = null; render(); return;
      }
      if (act === 'clear') { inst.range = null; inst.type = null; inst.zoom = null; inst.box = null; inst.pin = null; render(); return; }
      if (act === 'zoom') { inst.zoom = inst.zoom ? null : inst.range; inst.pin = null; render(); return; }
      if (act === 'expand' && typeof inst.opts.onFullscreen === 'function') { inst.opts.onFullscreen(true); return; }
      if (act === 'shrink' && typeof inst.opts.onFullscreen === 'function') { inst.opts.onFullscreen(false); return; }
      if (act === 'open' && typeof inst.opts.onFold === 'function') { inst.opts.onFold(false); return; }
      if (act === 'reload') {
        if (typeof inst.opts.onRefresh === 'function') inst.opts.onRefresh();
        render();
      }
    };
    const onElKeyDown = (e) => {
      if (e.key === 'Escape') {
        const menu = inst.el.querySelector('.type-popup:not([hidden])');
        if (menu) { e.preventDefault(); e.stopPropagation(); menu.hidden = true; const p = inst.el.querySelector('.type-picker'); if (p) p.setAttribute('aria-expanded', 'false'); return; }
        if (inst.range || inst.type != null || inst.zoom || inst.box || inst.pin != null) {
          e.preventDefault();
          e.stopPropagation();
          inst.range = null; inst.type = null; inst.zoom = null; inst.box = null; inst.pin = null;
          if (inst.tip) inst.tip.hidden = true;
          render();
        }
        return;
      }
      const r = e.target.closest('tbody tr');
      if (!r) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); r.click(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const nx = e.key === 'ArrowDown' ? r.nextElementSibling : r.previousElementSibling; if (nx) nx.focus(); }
    };

    const onWinBlur08 = () => { if (typeof inst._cancelDrag08 === 'function') inst._cancelDrag08(); };
    inst.el.addEventListener('click', onElClick);
    inst.el.addEventListener('keydown', onElKeyDown);
    window?.addEventListener?.('blur', onWinBlur08);

    if (!opts.disableResizeObserver) {
      inst.ro = attachResizeObserver(inst.el, (nw, nh) => {
        if (opts.width || opts.w) return;
        inst.w = nw; inst.h = nh; render();
      });
    }

    render();

    const handle = {
      id: 'context-events',
      update(nextData, nextOpts) {
        const u = unpackInput(nextData, nextOpts);
        inst.opts = Object.assign({}, inst.opts, u.opts);
        inst.ld = adaptCard08Data(u.data);
        inst.th = detectTheme(inst.el, inst.opts);
        if (inst.opts.hostManaged && typeof inst.opts.cardView === 'string') {
          inst.evMode = inst.opts.cardView === 'bars' ? 'bars' : 'pulse';
        }
        const s2 = measureContainer(inst.el, inst.opts, inst.w, inst.h);
        inst.w = s2.w; inst.h = s2.h;
        render();
      },
      tickLive(pulse) {
        const cv = inst.cv, g = cv && cv._geo;
        if (!cv || !g || !g.points || !g.points.length || inst.destroyed || inst.drag) return;
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        const p = Number.isFinite(pulse) ? pulse : 0.5;
        const last = g.points[g.points.length - 1];
        const col = (inst.pal && inst.pal.fresh) || '#338CED';
        ctx.save();
        ctx.setTransform(cv.width / Math.max(1, g.w), 0, 0, cv.height / Math.max(1, g.h), 0, 0);
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.25 + 0.55 * p;
        ctx.beginPath(); ctx.arc(last.x, last.y, 2.2 + 1.5 * p, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      },
      resize(w, h) {
        inst.w = Math.max(260, round(w));
        inst.h = Math.max(40, round(h));
        if (inst.opts) { inst.opts.width = inst.w; inst.opts.height = inst.h; inst.opts.w = inst.w; inst.opts.h = inst.h; }
        render();
      },
      setTheme(th) { inst.th = th === 'light' ? 'light' : 'dark'; render(); },
      redrawTheme(th, sharedCss) {
        if (inst.destroyed) return;
        inst.th = th === 'light' ? 'light' : 'dark';
        applyCardTheme(inst.el, inst.th);
        inst.sharedCss = sharedCss || null;
        inst.themeOnly = true;
        try { plot08(); } finally { inst.sharedCss = null; inst.themeOnly = false; }
      },
      setState(patch) { Object.assign(inst, patch || {}); render(); },
      getState() { return { tier: inst.t, w: inst.w, h: inst.h, full: inst.full, type: inst.type, range: inst.range, zoom: inst.zoom, pin: inst.pin }; },
      getGeo() { return inst.cv ? inst.cv._geo : null; },
      destroy() {
        inst.destroyed = true;
        if (inst.ro) { inst.ro.disconnect(); inst.ro = null; }
        inst.el.removeEventListener('click', onElClick);
        inst.el.removeEventListener('keydown', onElKeyDown);
        window?.removeEventListener?.('blur', onWinBlur08);
        if (typeof inst._cancelDrag08 === 'function') inst._cancelDrag08();
        delete inst.el._agpB08;
      }
    };
    container._agpB08 = handle;
    return handle;
  }

  const PACK_B = {
    version: '1.0.0',
    PROTO_B_I18N,
    tx,
    setLang,
    getLang,
    detectTheme,
    tierOf04,
    tierOf05,
    tierOf06,
    tierOf08,
    mountCard04,
    mountCard05,
    mountCard06,
    mountCard08,
    cards: {
      'execution-trace': mountCard04,
      'token-breakdown': mountCard05,
      'timing-speed': mountCard06,
      'context-events': mountCard08
    }
  };

  if (root) root.__AGProtoPackB = PACK_B;
  if (typeof module !== 'undefined' && module.exports) module.exports = PACK_B;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
