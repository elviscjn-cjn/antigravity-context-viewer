(function initProtoPackC(rootScope) {
  'use strict';
  const __AGFspPlaceFixedTip = rootScope.__AGFspPlaceFixedTip;
  const __AGFspScrollGuard = rootScope.__AGFspScrollGuard || { capture: () => null, restore: () => {} };

  const PROTO_C_I18N = {
    'zh-CN': {
      'c07.title': '上下文解剖',
      'c07.base': '底座',
      'c07.netSession': '净会话',
      'c07.heavyBadge': '底座偏重 {pct}%',
      'c07.heavyShort': '偏重 {pct}%',
      'c07.viz.flame': '分段条',
      'c07.viz.treemap': '空间格',
      'c07.viz.bars': '分类榜',
      'c07.viz.sankey': '流向图',
      'c07.viz.radial': '占比环',
      'c07.cat.system': '系统提示',
      'c07.cat.tools': '工具定义',
      'c07.cat.rules': '规则与记忆',
      'c07.cat.skills': '技能注入',
      'c07.cat.dialogue': '对话往来',
      'c07.cat.toolResults': '工具回包',
      'c07.cat.files': '读取文件',
      'c07.cat.thinking': '思考推理',
      'c07.catShort.system': '系统',
      'c07.catShort.tools': '工具',
      'c07.catShort.rules': '规则',
      'c07.catShort.skills': '技能',
      'c07.catShort.dialogue': '对话',
      'c07.catShort.toolResults': '回包',
      'c07.catShort.files': '文件',
      'c07.catShort.thinking': '思考',
      'c07.resident': '常驻底座',
      'c07.dynamic': '动态会话',
      'c07.dynamicGrow': '动态增长',
      'c07.freeSpace': '剩余可用',
      'c07.toCompact': '距压缩线',
      'c07.compactLine': '压缩线 (97%)',
      'c07.used': '已用',
      'c07.allContext': '全部上下文',
      'c07.upLevel': '返回上一级',
      'c07.otherBucket': '其余{cat} (+{n})',
      'c07.tbl.cat': '8 分类汇总',
      'c07.tbl.growth': '增长来源排行',
      'c07.tbl.inj': '受控注入项',
      'c07.col.cat': '类别',
      'c07.col.tok': 'Token',
      'c07.col.pct': '占比',
      'c07.col.attr': '属性',
      'c07.col.step': '步骤',
      'c07.col.req': '请求',
      'c07.col.src': '来源 / 操作',
      'c07.col.net': '净增',
      'c07.col.scope': '作用域',
      'c07.col.injName': '注入项名称',
      'c07.empty': '暂无上下文占用数据',
      'c07.copy': '复制',
      'c07.copied': '已复制',
      'c07.readonlyNote': '只读纯文本 · 零本地路径泄露',
      'c07.hint.treemap': '点击任意空间格逐级下钻细分 · 右键或 Esc 返回上一级',
      'c07.foot.treemap': '嵌套空间格 · 单击分类框下钻条目 · 拖拽 2D 选框批量汇总',
      'c09.title': '文件雷达',
      'c09.viz.tree': '目录树',
      'c09.viz.treemap': '文件版图',
      'c09.viz.bars': '热度条',
      'c09.viz.matrix': '时序矩阵',
      'c09.dim.all': '全部维度',
      'c09.dim.write': '写入',
      'c09.dim.read': '读取',
      'c09.dim.added': '新增行',
      'c09.dim.removed': '删除行',
      'c09.allTested': '已全测 · {n} 文件',
      'c09.untestedSummary': '{u} 未测 · {n} 文件',
      'c09.failedSummary': '{u} 未测 · {f} 失败 · {n} 文件',
      'c09.status.tested_ok': '已测通过',
      'c09.status.untested': '未跑测试',
      'c09.status.tested_fail': '测试失败',
      'c09.status.read_only': '只读参考',
      'c09.tbl.changed': '文件活动与测试闭环',
      'c09.tbl.reads': '读取与检索行级流水',
      'c09.empty': '本会话暂无触达本地文件',
      'c09.foldAll': '折叠全部',
      'c09.expandAll': '展开全部',
      'c09.sortActivity': '按活跃',
      'c09.sortChurn': '按改动',
      'c10.title': '命令审计',
      'c10.viz.gantt': '甘特轴',
      'c10.viz.stream': '终端流',
      'c10.viz.butterfly': '双翼条',
      'c10.viz.treemap': '分类格',
      'c10.viz.bars': '脉冲柱',
      'c10.dim.exec': '执行',
      'c10.dim.review': '云端审查',
      'c10.dim.completed': '完成',
      'c10.dim.failed': '失败',
      'c10.dim.background': '守护',
      'c10.dim.unknown': '未知',
      'c10.dim.all': '全部堆叠',
      'c10.tbl.recent': '最近命令执行流水',
      'c10.tbl.prog': '程序首词聚合统计',
      'c10.tbl.fail': '失败命令快速定位',
      'c10.empty': '当前会话尚未执行任何终端命令',
      'c10.noFail': '当前范围无失败命令',
      'c12.title': '技术信息与附件',
      'c12.titleAlt': '诊断与全局浓缩',
      'c12.viz.classic': '极简波形',
      'c12.viz.digest': '全局浓缩',
      'c12.viz.hybrid': '浓缩+诊断',
      'c12.viz.pipeline': '链路拓扑',
      'c12.viz.triage': '瓶颈归因',
      'c12.pane.pipe': '采集管线',
      'c12.pane.fields': 'API 字段覆盖率',
      'c12.pane.att': '会话附件',
      'c12.prec.exact': '精确',
      'c12.prec.estimated': '估算',
      'c12.prec.missing': '缺失',
      'c12.readable': '可读',
      'c12.unreadable': '不可读',
      'c12.expand': '展开',
      'c12.collapse': '收起',
      'c12.drawer.rangeTitle': '框选区间诊断明细',
      'c12.drawer.spikes': '超 16.7ms 帧预算尖峰',
      'c12.drawer.reqs': '区间关联请求',
      'c12.drawer.steps': '区间原子步骤耗时明细',
      'c12.drawer.backRange': '← 返回区间汇总',
      'c12.drawer.clearRange': '清除框选 ×',
      'c12.drawer.openRange': '展开抽屉明细 ›',
      'c12.drawer.openedRange': '明细已展开',
      'c12.drawer.crumbRange': '框选区间',
      'c12.drawer.iso': '隔离',
      'c12.drawer.all': '全部'
    },
    'en': {
      'c07.title': 'Context Inspector',
      'c07.base': 'Base',
      'c07.netSession': 'Net Session',
      'c07.heavyBadge': 'Heavy Base {pct}%',
      'c07.heavyShort': 'Base {pct}%',
      'c07.viz.flame': 'Bars',
      'c07.viz.treemap': 'Treemap',
      'c07.viz.bars': 'Ranked',
      'c07.viz.sankey': 'Flow',
      'c07.viz.radial': 'Ring',
      'c07.cat.system': 'System Prompt',
      'c07.cat.tools': 'Tool Schemas',
      'c07.cat.rules': 'Rules & Memory',
      'c07.cat.skills': 'Skills',
      'c07.cat.dialogue': 'Dialogue',
      'c07.cat.toolResults': 'Tool Output',
      'c07.cat.files': 'Files Read',
      'c07.cat.thinking': 'Thinking',
      'c07.catShort.system': 'Sys',
      'c07.catShort.tools': 'Tools',
      'c07.catShort.rules': 'Rules',
      'c07.catShort.skills': 'Skills',
      'c07.catShort.dialogue': 'Chat',
      'c07.catShort.toolResults': 'Output',
      'c07.catShort.files': 'Files',
      'c07.catShort.thinking': 'Think',
      'c07.resident': 'Resident Base',
      'c07.dynamic': 'Dynamic Session',
      'c07.dynamicGrow': 'Dynamic Growth',
      'c07.freeSpace': 'Available',
      'c07.toCompact': 'To Compact',
      'c07.compactLine': 'Compact (97%)',
      'c07.used': 'Used',
      'c07.allContext': 'All Context',
      'c07.upLevel': 'Up One Level',
      'c07.otherBucket': 'Other {cat} (+{n})',
      'c07.tbl.cat': 'Category Summary',
      'c07.tbl.growth': 'Growth Sources',
      'c07.tbl.inj': 'Injected Items',
      'c07.col.cat': 'Category',
      'c07.col.tok': 'Tokens',
      'c07.col.pct': 'Share',
      'c07.col.attr': 'Type',
      'c07.col.step': 'Step',
      'c07.col.req': 'Req',
      'c07.col.src': 'Source / Op',
      'c07.col.net': 'Delta',
      'c07.col.scope': 'Scope',
      'c07.col.injName': 'Injected Item',
      'c07.empty': 'No context usage data yet',
      'c07.copy': 'Copy',
      'c07.copied': 'Copied',
      'c07.readonlyNote': 'Read-only plain text · No local path leak',
      'c07.hint.treemap': 'Click tile to drill down · Right-click or Esc to go up',
      'c07.foot.treemap': 'Nested treemap · Click category to drill down · Drag 2D box to sum',
      'c09.title': 'File Radar',
      'c09.viz.tree': 'Tree',
      'c09.viz.treemap': 'Map',
      'c09.viz.bars': 'Hotspots',
      'c09.viz.matrix': 'Matrix',
      'c09.dim.all': 'All',
      'c09.dim.write': 'Writes',
      'c09.dim.read': 'Reads',
      'c09.dim.added': 'Added',
      'c09.dim.removed': 'Removed',
      'c09.allTested': 'All Tested · {n}',
      'c09.untestedSummary': '{u} Untested · {n}',
      'c09.failedSummary': '{u} Untested · {f} Failed · {n}',
      'c09.status.tested_ok': 'Tested OK',
      'c09.status.untested': 'Untested',
      'c09.status.tested_fail': 'Test Failed',
      'c09.status.read_only': 'Read-only',
      'c09.tbl.changed': 'File Activity & Tests',
      'c09.tbl.reads': 'Read & Search Log',
      'c09.empty': 'No local files touched in this session',
      'c09.foldAll': 'Collapse All',
      'c09.expandAll': 'Expand All',
      'c09.sortActivity': 'Activity',
      'c09.sortChurn': 'Churn',
      'c10.title': 'Command Audit',
      'c10.viz.gantt': 'Gantt',
      'c10.viz.stream': 'Stream',
      'c10.viz.butterfly': 'Wings',
      'c10.viz.treemap': 'Groups',
      'c10.viz.bars': 'Pulse',
      'c10.dim.exec': 'Exec',
      'c10.dim.review': 'Review',
      'c10.dim.completed': 'OK',
      'c10.dim.failed': 'Failed',
      'c10.dim.background': 'Daemon',
      'c10.dim.unknown': 'Unknown',
      'c10.dim.all': 'Stacked',
      'c10.tbl.recent': 'Recent Commands',
      'c10.tbl.prog': 'Program Stats',
      'c10.tbl.fail': 'Failed Commands',
      'c10.empty': 'No commands executed in this session',
      'c10.noFail': 'No failed commands in current scope',
      'c12.title': 'Tech & Attachments',
      'c12.titleAlt': 'Diagnostics & Digest',
      'c12.viz.classic': 'Wave',
      'c12.viz.digest': 'Digest',
      'c12.viz.hybrid': 'Hybrid',
      'c12.viz.pipeline': 'Pipeline',
      'c12.viz.triage': 'Triage',
      'c12.pane.pipe': 'Collector Pipeline',
      'c12.pane.fields': 'API Field Coverage',
      'c12.pane.att': 'Attachments',
      'c12.prec.exact': 'Exact',
      'c12.prec.estimated': 'Est.',
      'c12.prec.missing': 'Missing',
      'c12.readable': 'Readable',
      'c12.unreadable': 'Unreadable',
      'c12.expand': 'Expand',
      'c12.collapse': 'Collapse',
      'c12.drawer.rangeTitle': 'Brushed Window Diagnostics',
      'c12.drawer.spikes': 'Spikes > 16.7ms Budget',
      'c12.drawer.reqs': 'Linked Requests',
      'c12.drawer.steps': 'Atomic Steps in Window',
      'c12.drawer.backRange': '← Back to Window',
      'c12.drawer.clearRange': 'Clear ×',
      'c12.drawer.openRange': 'Open Drawer ›',
      'c12.drawer.openedRange': 'Drawer Open',
      'c12.drawer.crumbRange': 'Brushed Window',
      'c12.drawer.iso': 'Isolate',
      'c12.drawer.all': 'All'
    },
    'zh-TW': {
      'c07.title': '上下文解剖',
      'c07.base': '底座',
      'c07.netSession': '淨會話',
      'c07.heavyBadge': '底座偏重 {pct}%',
      'c07.heavyShort': '偏重 {pct}%',
      'c07.viz.flame': '分段條',
      'c07.viz.treemap': '空間格',
      'c07.viz.bars': '分類榜',
      'c07.viz.sankey': '流向圖',
      'c07.viz.radial': '佔比環',
      'c07.cat.system': '系統提示',
      'c07.cat.tools': '工具定義',
      'c07.cat.rules': '規則與記憶',
      'c07.cat.skills': '技能注入',
      'c07.cat.dialogue': '對話往來',
      'c07.cat.toolResults': '工具回包',
      'c07.cat.files': '讀取檔案',
      'c07.cat.thinking': '思考推理',
      'c07.catShort.system': '系統',
      'c07.catShort.tools': '工具',
      'c07.catShort.rules': '規則',
      'c07.catShort.skills': '技能',
      'c07.catShort.dialogue': '對話',
      'c07.catShort.toolResults': '回包',
      'c07.catShort.files': '檔案',
      'c07.catShort.thinking': '思考',
      'c07.resident': '常駐底座',
      'c07.dynamic': '動態會話',
      'c07.dynamicGrow': '動態增長',
      'c07.freeSpace': '剩餘可用',
      'c07.toCompact': '距壓縮線',
      'c07.compactLine': '壓縮線 (97%)',
      'c07.used': '已用',
      'c07.allContext': '全部上下文',
      'c07.upLevel': '返回上一層',
      'c07.otherBucket': '其餘{cat} (+{n})',
      'c07.tbl.cat': '8 分類彙總',
      'c07.tbl.growth': '增長來源排行',
      'c07.tbl.inj': '受控注入項',
      'c07.col.cat': '類別',
      'c07.col.tok': 'Token',
      'c07.col.pct': '佔比',
      'c07.col.attr': '屬性',
      'c07.col.step': '步驟',
      'c07.col.req': '請求',
      'c07.col.src': '來源 / 操作',
      'c07.col.net': '淨增',
      'c07.col.scope': '作用域',
      'c07.col.injName': '注入項名稱',
      'c07.empty': '暫無上下文佔用資料',
      'c07.copy': '複製',
      'c07.copied': '已複製',
      'c07.readonlyNote': '唯讀純文字 · 零本機路徑洩漏',
      'c07.hint.treemap': '點擊任意空間格逐級下鑽細分 · 右鍵或 Esc 返回上一層',
      'c07.foot.treemap': '巢狀空間格 · 單擊分類框下鑽條目 · 拖曳 2D 選框批次彙總',
      'c09.title': '檔案雷達',
      'c09.viz.tree': '目錄樹',
      'c09.viz.treemap': '檔案版圖',
      'c09.viz.bars': '熱度條',
      'c09.viz.matrix': '時序矩陣',
      'c09.dim.all': '全部維度',
      'c09.dim.write': '寫入',
      'c09.dim.read': '讀取',
      'c09.dim.added': '新增行',
      'c09.dim.removed': '刪除行',
      'c09.allTested': '已全測 · {n} 檔案',
      'c09.untestedSummary': '{u} 未測 · {n} 檔案',
      'c09.failedSummary': '{u} 未測 · {f} 失敗 · {n} 檔案',
      'c09.status.tested_ok': '已測通過',
      'c09.status.untested': '未跑測試',
      'c09.status.tested_fail': '測試失敗',
      'c09.status.read_only': '唯讀參考',
      'c09.tbl.changed': '檔案活動與測試閉環',
      'c09.tbl.reads': '讀取與檢索行級流水',
      'c09.empty': '本會話暫無觸達本機檔案',
      'c09.foldAll': '摺疊全部',
      'c09.expandAll': '展開全部',
      'c09.sortActivity': '按活躍',
      'c09.sortChurn': '按改動',
      'c10.title': '命令審計',
      'c10.viz.gantt': '甘特軸',
      'c10.viz.stream': '終端流',
      'c10.viz.butterfly': '雙翼條',
      'c10.viz.treemap': '分類格',
      'c10.viz.bars': '脈衝柱',
      'c10.dim.exec': '執行',
      'c10.dim.review': '雲端審查',
      'c10.dim.completed': '完成',
      'c10.dim.failed': '失敗',
      'c10.dim.background': '守護',
      'c10.dim.unknown': '未知',
      'c10.dim.all': '全部堆疊',
      'c10.tbl.recent': '最近命令執行流水',
      'c10.tbl.prog': '程式首詞聚合統計',
      'c10.tbl.fail': '失敗命令快速定位',
      'c10.empty': '目前會話尚未執行任何終端命令',
      'c10.noFail': '目前範圍無失敗命令',
      'c12.title': '技術資訊與附件',
      'c12.titleAlt': '診斷與全域濃縮',
      'c12.viz.classic': '極簡波形',
      'c12.viz.digest': '全域濃縮',
      'c12.viz.hybrid': '濃縮+診斷',
      'c12.viz.pipeline': '鏈路拓撲',
      'c12.viz.triage': '瓶頸歸因',
      'c12.pane.pipe': '採集管線',
      'c12.pane.fields': 'API 欄位覆蓋率',
      'c12.pane.att': '會話附件',
      'c12.prec.exact': '精確',
      'c12.prec.estimated': '估算',
      'c12.prec.missing': '缺失',
      'c12.readable': '可讀',
      'c12.unreadable': '不可讀',
      'c12.expand': '展開',
      'c12.collapse': '收起',
      'c12.drawer.rangeTitle': '框選區間診斷明細',
      'c12.drawer.spikes': '超 16.7ms 幀預算尖峰',
      'c12.drawer.reqs': '區間關聯請求',
      'c12.drawer.steps': '區間原子步驟耗時明細',
      'c12.drawer.backRange': '← 返回區間彙總',
      'c12.drawer.clearRange': '清除框選 ×',
      'c12.drawer.openRange': '展開抽屜明細 ›',
      'c12.drawer.openedRange': '明細已展開',
      'c12.drawer.crumbRange': '框選區間',
      'c12.drawer.iso': '隔離',
      'c12.drawer.all': '全部'
    }
  };

  const SANS_FF = '"Google Sans Flex","Google Sans",system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif';
  const MONO_FF = 'ui-monospace,"Cascadia Mono","JetBrains Mono","SFMono-Regular",Menlo,Consolas,monospace';

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function sumArr(a) { let s = 0; for (let i = 0; i < a.length; i++) s += (Number(a[i]) || 0); return s; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function fmtInt(v) { return Math.round(Number(v) || 0).toLocaleString('en-US'); }
  function kTok(t) {
    const n = Number(t) || 0;
    if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
    return String(Math.round(n));
  }
  function kNum(k) {
    const n = Number(k) || 0;
    return (Math.abs(n - Math.round(n)) < 1e-6 ? String(Math.round(n)) : n.toFixed(1)) + 'K';
  }
  function kInt(k) { return Math.round(Number(k) || 0) + 'K'; }
  function fmtDur(sec) {
    if (sec === null || sec === undefined || !Number.isFinite(Number(sec))) return '—';
    const v = Number(sec);
    if (v >= 60) {
      const m = Math.floor(v / 60);
      const r = v - m * 60;
      return `${m}m${r.toFixed(0).padStart(2, '0')}s`;
    }
    if (v >= 10) return `${v.toFixed(1)}s`;
    return `${v.toFixed(2)}s`;
  }
  function fmtReview(sec) {
    const v = Number(sec);
    if (!Number.isFinite(v) || v <= 0) return '7ms';
    if (v < 0.1) return `${Math.round(v * 1000)}ms`;
    return `${v.toFixed(2)}s`;
  }
  function fmtTickSec(sec) {
    if (sec >= 60) {
      const m = sec / 60;
      return Number.isInteger(m) ? `${m}m` : `${m.toFixed(1)}m`;
    }
    if (sec < 1) return sec < 0.1 ? `${Math.round(sec * 1000)}ms` : `${sec.toFixed(1)}s`;
    if (sec < 10 && Math.abs(sec - Math.round(sec)) >= 0.05) return `${sec.toFixed(1)}s`;
    return `${Math.round(sec)}s`;
  }
  function msStr(v) { return (Number(v) || 0).toFixed(1) + 'ms'; }
  function pctStr(v) { return (Number(v) || 0).toFixed(1) + '%'; }

  function tierOf(w, h) {
    if (h < 64) return 'XS';
    if (w >= 1000 && h >= 440) return 'FS';
    if (w >= 880 && h >= 300) return 'XL';
    if (w >= 560) return 'M';
    if (h >= 340) return 'L';
    if (w < 372) return 'C';
    return 'S';
  }

  function formatTemplate(str, vars) {
    if (!vars) return str;
    return String(str).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
  }

  function makeTx(opts) {
    const langRaw = (opts && opts.lang) || 'zh-CN';
    const lang = PROTO_C_I18N[langRaw] ? langRaw : (String(langRaw).startsWith('en') ? 'en' : (String(langRaw).includes('TW') || String(langRaw).includes('HK') ? 'zh-TW' : 'zh-CN'));
    const dict = PROTO_C_I18N[lang] || PROTO_C_I18N['zh-CN'];
    const extTx = opts && typeof opts.tx === 'function' ? opts.tx : null;
    return function tx(key, fallback, vars) {
      const fb = dict[key] !== undefined ? dict[key] : (fallback !== undefined ? fallback : key);
      let out = fb;
      if (extTx) {
        try {
          const res = extTx(key, fb, vars);
          if (res !== undefined && res !== null && res !== '' && res !== key) out = String(res);
        } catch (_) {  }
      }
      return formatTemplate(out, vars);
    };
  }

  function applyTierAndThemeC(el, t, theme) {
    if (!el || !el.classList) return;
    const cl = el.classList;
    const wantTier = `t-${t}`;
    const wantTheme = `th-${theme}`;
    const dropTheme = theme === 'light' ? 'th-dark' : 'th-light';
    if (!cl.contains('card')) cl.add('card');
    if (!cl.contains('fsp-card')) cl.add('fsp-card');
    const tiers = ['t-XS', 't-C', 't-S', 't-L', 't-M', 't-XL', 't-FS'];
    for (let i = 0; i < tiers.length; i++) {
      if (tiers[i] !== wantTier && cl.contains(tiers[i])) cl.remove(tiers[i]);
    }
    if (!cl.contains(wantTier)) cl.add(wantTier);
    if (cl.contains(dropTheme)) cl.remove(dropTheme);
    if (!cl.contains(wantTheme)) cl.add(wantTheme);
  }

  function setCardHtmlKeepRzC(el, html, cardId) {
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
    const hd = el.querySelector(':scope > .hd, :scope > .fsp-sumb, :scope > .t12-shell > .t12-main > .hd');
    if (hd) {
      hd.classList.add('fsp-h');
      if (cardId) hd.setAttribute('data-fsp-drag', cardId);
      const ttl = hd.querySelector('.ttl, .st-t, h2, .st');
      if (ttl) ttl.classList.add('fsp-t');
    }
    el.querySelectorAll('canvas[data-fsp-v]').forEach((cv) => {
      cv.setAttribute('data-fsp-proto', '1');
    });
    __AGFspScrollGuard.restore(el, scrollSnap);
    return true;
  }

  function detectTheme(el, opts) {
    if (opts && (opts.theme === 'light' || opts.theme === 'dark')) return opts.theme;
    if (el && el.closest && el.closest('.th-light, .fsp-light, [data-theme="light"]')) return 'light';
    if (typeof document !== 'undefined' && document.body && document.body.classList.contains('th-light')) return 'light';
    return 'dark';
  }

  function parseHex(hexStr) {
    const raw = String(hexStr || '').trim();
    const m6 = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(raw);
    if (m6) {
      const n = parseInt(m6[1], 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    const m3 = /^#([0-9a-f]{3})(?:[0-9a-f])?$/i.exec(raw);
    if (m3) {
      return [
        parseInt(m3[1][0] + m3[1][0], 16),
        parseInt(m3[1][1] + m3[1][1], 16),
        parseInt(m3[1][2] + m3[1][2], 16)
      ];
    }
    const mr = /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)/i.exec(raw);
    if (mr) {
      const clamp = v => Math.max(0, Math.min(255, Math.round(Number(v) || 0)));
      return [clamp(mr[1]), clamp(mr[2]), clamp(mr[3])];
    }
    const ms = /^color\(\s*srgb\s+([-+]?[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?%?)\s+([-+]?[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?%?)\s+([-+]?[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?%?)/i.exec(raw);
    if (ms) {
      const ch = tok => {
        const v = tok.endsWith('%') ? parseFloat(tok) / 100 : parseFloat(tok);
        return Math.max(0, Math.min(255, Math.round((Number.isFinite(v) ? v : 0) * 255)));
      };
      return [ch(ms[1]), ch(ms[2]), ch(ms[3])];
    }
    const mo = /^oklab\(\s*([-+]?[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?%?)\s+([-+]?[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?%?)\s+([-+]?[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?%?)/i.exec(raw);
    if (mo) {
      const ch = (tok, i) => tok.endsWith('%') ? parseFloat(tok) * (i === 0 ? 0.01 : 0.004) : parseFloat(tok);
      const L = ch(mo[1], 0), a = ch(mo[2], 1), b = ch(mo[3], 2);
      if (Number.isFinite(L) && Number.isFinite(a) && Number.isFinite(b)) {
        const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
        const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
        const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
        const l3 = l_ * l_ * l_, m3 = m_ * m_ * m_, s3 = s_ * s_ * s_;
        const to255 = lin => {
          const cl = Math.max(0, Math.min(1, lin));
          const g = cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
          return Math.max(0, Math.min(255, Math.round(g * 255)));
        };
        return [
          to255(+4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
          to255(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
          to255(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3)
        ];
      }
    }
    const ml = /^oklch\(\s*([-+]?[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?%?)\s+([-+]?[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?%?)\s+([^\s/)]+)/i.exec(raw);
    if (ml) {
      const L = ml[1].endsWith('%') ? parseFloat(ml[1]) * 0.01 : parseFloat(ml[1]);
      const C = ml[2].endsWith('%') ? parseFloat(ml[2]) * 0.004 : parseFloat(ml[2]);
      const hTok = ml[3].toLowerCase();
      let hDeg = 0;
      if (hTok !== 'none') {
        if (hTok.endsWith('rad')) hDeg = parseFloat(hTok) * (180 / Math.PI);
        else if (hTok.endsWith('grad')) hDeg = parseFloat(hTok) * 0.9;
        else if (hTok.endsWith('turn')) hDeg = parseFloat(hTok) * 360;
        else hDeg = parseFloat(hTok);
      }
      if (Number.isFinite(L) && Number.isFinite(C) && Number.isFinite(hDeg)) {
        const rad = (hDeg * Math.PI) / 180;
        return parseHex(`oklab(${L} ${C * Math.cos(rad)} ${C * Math.sin(rad)})`);
      }
    }
    return [128, 128, 136];
  }
  function mixHex(cHex, bgHex, alpha) {
    const a = parseHex(cHex), b = parseHex(bgHex);
    return `rgb(${Math.round(a[0] * alpha + b[0] * (1 - alpha))},${Math.round(a[1] * alpha + b[1] * (1 - alpha))},${Math.round(a[2] * alpha + b[2] * (1 - alpha))})`;
  }
  function hexRgba(cHex, alpha) {
    const [r, g, b] = parseHex(cHex);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function rrect(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, rr);
    else ctx.rect(x, y, w, h);
  }

  function fillHatch(ctx, x, y, w, h, strokeStyle, step = 8) {
    if (w < 2 || h < 2) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let d = -h; d < w + h; d += step) {
      ctx.moveTo(x + d, y + h);
      ctx.lineTo(x + d + h, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function fitCandidates(ctx, candidates, maxW) {
    if (maxW <= 4) return null;
    for (let i = 0; i < candidates.length; i++) {
      const s = candidates[i];
      if (!s) continue;
      const tw = ctx.measureText(s).width;
      if (tw <= maxW) return { text: s, tw };
    }
    return null;
  }

  function ellipsize(ctx, text, maxW) {
    if (!text || maxW < 20) return null;
    const s = String(text);
    const full = ctx.measureText(s).width;
    if (full <= maxW) return { text: s, tw: full };
    const ell = '…', ew = ctx.measureText(ell).width;
    let lo = 1, hi = s.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(s.slice(0, mid)).width + ew <= maxW) lo = mid;
      else hi = mid - 1;
    }
    if (lo < 2) return null;
    const out = s.slice(0, lo) + ell;
    return { text: out, tw: ctx.measureText(out).width };
  }

  function fitCanvasText(ctx, text, maxW) {
    const r = ellipsize(ctx, text, maxW);
    return r ? r.text : '';
  }

  function boxesOverlap(a, b, pad = 1) {
    return !(a.x + a.w + pad <= b.x || b.x + b.w + pad <= a.x || a.y + a.h + pad <= b.y || b.y + b.h + pad <= a.y);
  }

  function drawTrackedText(ctx, G, text, x, y, align, fontPx, color, clipBox, allowOverlap) {
    if (!text) return false;
    const tw = ctx.measureText(text).width;
    const lx = align === 'center' ? x - tw / 2 : (align === 'right' ? x - tw : x);
    const ly = y - fontPx / 2;
    const box = { x: lx, y: ly, w: tw, h: fontPx, text };
    if (clipBox) {
      if (box.x < clipBox.x - 1 || box.x + box.w > clipBox.x + clipBox.w + 1 || box.y < clipBox.y - 1 || box.y + box.h > clipBox.y + clipBox.h + 1) {
        return false;
      }
    }
    if (!allowOverlap && G && G.labelBoxes) {
      for (let i = 0; i < G.labelBoxes.length; i++) {
        if (boxesOverlap(box, G.labelBoxes[i], 1.5)) return false;
      }
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    if (G && G.labelBoxes) G.labelBoxes.push(box);
    return true;
  }

  function squarifyLayout(nodes, rx, ry, rw, rh, gapPx = 1) {
    const out = [];
    const valid = nodes.filter(n => (Number(n.tokens ?? n.weight) || 0) > 0).map(n => ({ ...n, _val: Number(n.tokens ?? n.weight) || 0 }));
    if (!valid.length || rw < 2 || rh < 2) return out;
    const total = sumArr(valid.map(n => n._val));
    const areaScale = (rw * rh) / total;
    const items = valid.map(n => ({ ...n, area: n._val * areaScale })).sort((a, b) => b.area - a.area);
    let x = rx, y = ry, w = rw, h = rh;
    const worstRatio = (row, side) => {
      if (!row.length || side <= 0) return Infinity;
      let s = 0, mx = 0, mn = Infinity;
      for (let i = 0; i < row.length; i++) {
        const a = row[i].area;
        s += a;
        if (a > mx) mx = a;
        if (a < mn) mn = a;
      }
      if (s <= 0 || mn <= 0) return Infinity;
      const s2 = s * s, side2 = side * side;
      return Math.max((side2 * mx) / s2, s2 / (side2 * mn));
    };
    let idx = 0;
    while (idx < items.length && w > 0.5 && h > 0.5) {
      const horiz = w >= h;
      const side = Math.min(w, h);
      const row = [items[idx++]];
      while (idx < items.length) {
        const next = items[idx];
        if (worstRatio(row.concat(next), side) <= worstRatio(row, side)) {
          row.push(next);
          idx++;
        } else break;
      }
      const rowArea = sumArr(row.map(r => r.area));
      const thick = side > 0 ? rowArea / side : 0;
      if (horiz) {
        let cy = y;
        row.forEach((it, i) => {
          const rh0 = i === row.length - 1 ? (y + h - cy) : (thick > 0 ? it.area / thick : 0);
          out.push({ ...it, x: Math.round(x), y: Math.round(cy), w: Math.max(1, Math.round(x + thick) - Math.round(x)), h: Math.max(1, Math.round(cy + rh0) - Math.round(cy)) });
          cy += rh0;
        });
        x += thick;
        w = Math.max(0, w - thick);
      } else {
        let cx = x;
        row.forEach((it, i) => {
          const rw0 = i === row.length - 1 ? (x + w - cx) : (thick > 0 ? it.area / thick : 0);
          out.push({ ...it, x: Math.round(cx), y: Math.round(y), w: Math.max(1, Math.round(cx + rw0) - Math.round(cx)), h: Math.max(1, Math.round(y + thick) - Math.round(y)) });
          cx += rw0;
        });
        y += thick;
        h = Math.max(0, h - thick);
      }
    }
    if (gapPx > 0) {
      out.forEach(b => {
        const gx = b.w >= gapPx * 4 + 2 ? gapPx : 0;
        const gy = b.h >= gapPx * 4 + 2 ? gapPx : 0;
        b.x += gx; b.y += gy;
        b.w = Math.max(1, b.w - gx * 2);
        b.h = Math.max(1, b.h - gy * 2);
      });
    }
    return out;
  }

  function alignScrollTablesToWholeRows(rootEl) {
    if (!rootEl) return;
    const tbs = rootEl.querySelectorAll('.tb');
    tbs.forEach(tb => {
      tb.style.height = '';
      tb.style.maxHeight = '';
      tb.style.flex = '';
    });
    tbs.forEach(tb => {
      const ch = tb.clientHeight;
      if (ch < 36 || tb.scrollHeight <= ch + 2) return;
      const rows = tb.querySelectorAll('tbody tr');
      if (rows.length < 2) return;
      const tbTop = tb.getBoundingClientRect().top;
      let fitH = 0;
      for (let i = 0; i < rows.length; i++) {
        const relBot = Math.floor(rows[i].getBoundingClientRect().bottom - tbTop);
        if (relBot <= ch + 1) fitH = relBot;
        else break;
      }
      if (fitH >= 36 && fitH < ch) {
        tb.style.flex = '0 0 auto';
        tb.style.height = `${fitH}px`;
        tb.style.maxHeight = `${fitH}px`;
      }
    });
  }

  function placeSlidingInd(wrapEl, indSel, immediate) {
    if (!wrapEl) return;
    const ind = wrapEl.querySelector(indSel);
    const btn = wrapEl.querySelector('button[aria-pressed="true"]');
    if (!ind || !btn) return;
    const x = btn.offsetLeft;
    const w = btn.offsetWidth;
    if (immediate) ind.style.transition = 'none';
    ind.style.width = `${w}px`;
    ind.style.transform = `translate3d(${x}px,0,0)`;
    if (immediate) {
      void ind.offsetWidth;
      ind.style.transition = '';
    }
  }

  function ensureTipEl(ownerEl) {
    const rootNode = ownerEl && ownerEl.getRootNode ? ownerEl.getRootNode() : document;
    const host = rootNode && rootNode.body ? rootNode.body : (rootNode instanceof ShadowRoot ? rootNode : document.body);
    if (!host) return null;
    let tip = host.querySelector('.fsp-pc-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'fsp-pc-tip';
      tip.setAttribute('role', 'tooltip');
      tip.setAttribute('aria-hidden', 'true');
      tip.hidden = true;
      host.appendChild(tip);
    }
    return tip;
  }
  function showPcTip(ownerEl, x, y, html, theme) {
    const tip = ensureTipEl(ownerEl);
    if (!tip) return;
    tip.hidden = false;
    tip.className = `fsp-pc-tip show th-${theme === 'light' ? 'light' : 'dark'}`;
    tip.innerHTML = html;
    tip.setAttribute('aria-hidden', 'false');
    if (__AGFspPlaceFixedTip) {
      __AGFspPlaceFixedTip(tip, {
        mode: 'cursor',
        anchorEl: ownerEl,
        clientX: x,
        clientY: y,
        gapX: 14,
        gapY: 14,
        pad: 8,
        fallbackW: 264,
        fallbackH: 110
      });
      return;
    }
    const tw = tip.offsetWidth || 264;
    const th = tip.offsetHeight || 110;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const lx = clamp(x + 14 + tw > vw - 8 ? x - tw - 14 : x + 14, 8, Math.max(8, vw - tw - 8));
    const ly = clamp(y + 14 + th > vh - 8 ? y - th - 14 : y + 14, 8, Math.max(8, vh - th - 8));
    tip.style.transform = `translate3d(${Math.round(lx)}px,${Math.round(ly)}px,0)`;
  }
  function hidePcTip(ownerEl) {
    const tip = ensureTipEl(ownerEl);
    if (!tip) return;
    tip.classList.remove('show');
    tip.setAttribute('aria-hidden', 'true');
    tip.hidden = true;
  }

  function bindThrottledCanvasHover(cv, handler) {
    if (!cv || typeof handler !== 'function') return null;
    if (cv._agpHoverCtrl) {
      cv._agpHoverCtrl.setHandler(handler);
      cv._agpHoverCtrl.invalidateRect();
      return cv._agpHoverCtrl;
    }
    const ownerWin = (cv.ownerDocument && cv.ownerDocument.defaultView) || (typeof window !== 'undefined' ? window : null);
    let currentHandler = handler;
    let rafId = null;
    let pendingClientX = 0;
    let pendingClientY = 0;
    let cachedRect = null;
    let cachedAt = 0;

    const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
    const readRect = () => {
      const ts = nowMs();
      if (!cachedRect || (ts - cachedAt) > 250) {
        cachedRect = cv.getBoundingClientRect();
        cachedAt = ts;
      }
      return cachedRect;
    };
    const cancelPending = () => {
      if (rafId === null) return;
      const id = rafId;
      rafId = null;
      const caf = (ownerWin && typeof ownerWin.cancelAnimationFrame === 'function')
        ? ownerWin.cancelAnimationFrame.bind(ownerWin)
        : (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
      if (caf) {
        try { caf(id); } catch { }
      }
    };
    const flush = () => {
      rafId = null;
      const r = readRect();
      if (!r) return;
      currentHandler(pendingClientX - r.left, pendingClientY - r.top, r);
    };
    const onMove = (ev) => {
      pendingClientX = ev.clientX;
      pendingClientY = ev.clientY;
      if (rafId !== null) return;
      const raf = (ownerWin && typeof ownerWin.requestAnimationFrame === 'function')
        ? ownerWin.requestAnimationFrame.bind(ownerWin)
        : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (raf) {
        rafId = raf(flush);
      } else {
        flush();
      }
    };
    const onEnter = () => {
      cachedRect = null;
      cachedAt = 0;
    };
    const onLeave = () => {
      cancelPending();
      cachedRect = null;
      cachedAt = 0;
    };
    const onCommitPoint = (ev) => {
      if (!ev || typeof ev.clientX !== 'number' || typeof ev.clientY !== 'number') return;
      pendingClientX = ev.clientX;
      pendingClientY = ev.clientY;
      cancelPending();
      flush();
    };

    cv.addEventListener('mousemove', onMove);
    cv.addEventListener('mouseenter', onEnter);
    cv.addEventListener('mouseleave', onLeave);
    cv.addEventListener('mousedown', onCommitPoint);

    const ctrl = {
      setHandler(fn) { currentHandler = fn; },
      invalidateRect() { cachedRect = null; cachedAt = 0; },
      dispose() {
        cancelPending();
        cachedRect = null;
        cachedAt = 0;
        cv.removeEventListener('mousemove', onMove);
        cv.removeEventListener('mouseenter', onEnter);
        cv.removeEventListener('mouseleave', onLeave);
        cv.removeEventListener('mousedown', onCommitPoint);
        if (cv._agpHoverCtrl === ctrl) cv._agpHoverCtrl = null;
      }
    };
    cv._agpHoverCtrl = ctrl;
    return ctrl;
  }

  const C07_CATS = [
    { key: 'system', res: true },
    { key: 'tools', res: true },
    { key: 'rules', res: true },
    { key: 'skills', res: true },
    { key: 'dialogue', res: false },
    { key: 'toolResults', res: false },
    { key: 'files', res: false },
    { key: 'thinking', res: false }
  ];
  const C07_CAT_MAP = Object.fromEntries(C07_CATS.map(c => [c.key, c]));
  const C07_VIZ_ORDER = ['flame', 'treemap', 'bars', 'sankey', 'radial'];
  const c07Cvar = k => `var(--k-${String(k || 'system').toLowerCase()})`;

  function shortEntityName(name) {
    return String(name || '').replace(/\/SKILL\.md$/i, '').replace(/\.md$/i, '').replace(/\.test\.js$/i, '.test');
  }

  function compactTreemapEntries(entries, areaW, areaH, catKey, opts) {
    const list = (entries || []).filter(e => (Number(e.tokens) || 0) > 0).slice().sort((a, b) => b.tokens - a.tokens);
    if (!list.length) return [];
    const totalArea = Math.max(1, areaW * areaH);
    const totalTok = Math.max(1, sumArr(list.map(e => e.tokens)));
    const minAreaPx = (opts && opts.minAreaPx) || 960;
    const minShare = (opts && opts.minShare) || 0;
    const capByArea = Math.max(2, Math.floor(totalArea / Math.max(1200, minAreaPx * 1.45)));
    const maxVisible = clamp((opts && opts.maxVisible) ? Math.min(opts.maxVisible, capByArea) : capByArea, 1, 12);
    const tx = (opts && opts.tx) || ((_, fb) => fb);
    const catShort = tx(`c07.catShort.${catKey}`, catKey);

    if (list.length <= 1) return list;
    const kept = [];
    const rest = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const share = it.tokens / totalTok;
      const estArea = share * totalArea;
      const allowSlot = kept.length < Math.max(1, maxVisible - 1);
      const passShare = !minShare || share >= minShare;
      if ((allowSlot && estArea >= minAreaPx && passShare) || (kept.length === 0 && estArea >= minAreaPx * 0.45)) {
        kept.push(it);
      } else {
        rest.push(it);
      }
    }
    if (rest.length === 1 && kept.length < maxVisible) {
      const only = rest[0];
      if ((only.tokens / totalTok) * totalArea >= minAreaPx * 0.65 && (!minShare || (only.tokens / totalTok) >= minShare)) {
        kept.push(only);
        return kept;
      }
    }
    if (!rest.length) return kept;
    const buildAgg = (restArr) => {
      const aggTok = sumArr(restArr.map(x => x.tokens));
      const aggName = tx('c07.otherBucket', `其余${catShort} (+${restArr.length})`, { cat: catShort, n: restArr.length });
      const k0Vals = restArr.map(x => x.k0).filter(v => Number.isFinite(v));
      const k1Vals = restArr.map(x => x.k1).filter(v => Number.isFinite(v));
      return {
        uid: `agg_${catKey}_${(opts && opts.depthTag) || '0'}_${restArr.length}`,
        isAggBucket: true,
        drillType: 'agg',
        group: C07_CAT_MAP[catKey] && C07_CAT_MAP[catKey].res ? 'res' : 'dyn',
        cat: catKey,
        name: aggName,
        short: aggName,
        tokens: aggTok,
        members: restArr,
        childCount: restArr.length,
        k0: k0Vals.length ? Math.min(...k0Vals) : 0,
        k1: k1Vals.length ? Math.max(...k1Vals) : 0,
        sub: `${restArr.length} 项零碎条目已按最小像素面积阈值聚合 · 点击下钻细分`
      };
    };
    kept.push(buildAgg(rest));
    return kept;
  }

  function buildC07SubBlocks(node) {
    if (Array.isArray(node.subBlocks) && node.subBlocks.length) return node.subBlocks;
    const tok = Math.max(1, Number(node.tokens) || 1);
    const specs = node.cat === 'skills'
      ? [{ name: '核心规范与指令段', short: '核心规范', w: 42 }, { name: '反例与验收清单段', short: '验收清单', w: 28 }, { name: '示例片段段', short: '示例片段', w: 20 }, { name: 'Frontmatter 元数据', short: '元数据头', w: 10 }]
      : node.cat === 'tools'
        ? [{ name: '核心 Tool Schema 参数定义', short: 'Tool Schema', w: 44 }, { name: '响应结构与枚举约束', short: '枚举约束', w: 34 }, { name: 'Server 说明与路由头', short: 'Server 说明', w: 22 }]
        : node.cat === 'rules'
          ? [{ name: '核心行为约束细则', short: '行为约束', w: 45 }, { name: '工程与验收规则段', short: '工程规则', w: 35 }, { name: '作用域元数据头', short: '作用域头', w: 20 }]
          : [{ name: '主体内容载荷', short: '主体载荷', w: 54 }, { name: '上下文片段与引用', short: '上下文引用', w: 32 }, { name: '元信息与协议头', short: '元信息头', w: 14 }];
    const tw = sumArr(specs.map(s => s.w));
    let acc = 0;
    return specs.map((sp, i) => {
      const v = i === specs.length - 1 ? Math.max(1, tok - acc) : Math.max(1, Math.round(tok * sp.w / tw));
      acc += v;
      return {
        uid: `${node.uid}_sub_${i}`,
        parentUid: node.uid,
        group: node.group,
        cat: node.cat,
        name: sp.name,
        short: sp.short,
        sub: `${node.name} · 内部构成`,
        tokens: v,
        itemId: node.itemId || null,
        stepIndex: node.stepIndex || 0,
        drillType: 'leaf'
      };
    });
  }

  function normalizeLiveData07(liveData, tx) {
    const raw = liveData || {};
    const cs = raw.contextStructure || raw.breakdown || {};
    const limit = Math.max(16000, Number(raw.contextLimit || raw.contextBudget || cs.limit || 200000));
    const est = Boolean(cs.isEstimated || raw.isEstimated || raw.source === 'local_estimate');

    const catMap = {};
    if (Array.isArray(cs.items) && cs.items.length) {
      cs.items.forEach(it => {
        const k = it.key || it.category;
        if (C07_CAT_MAP[k]) catMap[k] = Math.max(0, Math.round(Number(it.tokens ?? it.val ?? 0)));
      });
    } else if (raw.cats && typeof raw.cats === 'object') {
      Object.keys(C07_CAT_MAP).forEach(k => {
        const v = Number(raw.cats[k]) || 0;
        catMap[k] = v > 0 && v < 1000 && limit >= 50000 ? Math.round(v * 1000) : Math.round(v);
      });
    }

    const rawInj = Array.isArray(cs.injectedItems) ? cs.injectedItems : (Array.isArray(raw.injectedItems) ? raw.injectedItems : (Array.isArray(raw.inj) ? raw.inj : []));
    const rawGrowth = Array.isArray(cs.growthTop) ? cs.growthTop : (Array.isArray(raw.growth) ? raw.growth : (Array.isArray(raw.growthSources) ? raw.growthSources : []));

    if (sumArr(Object.values(catMap)) <= 0 && (rawInj.length || rawGrowth.length)) {
      rawInj.forEach(x => {
        const ck = C07_CAT_MAP[x.category] ? x.category : (x.kind === 'mcpTools' || x.kind === 'mcpInstructions' ? 'tools' : (x.kind === 'memoryFiles' ? 'rules' : (x.kind === 'system' ? 'system' : 'skills')));
        catMap[ck] = (catMap[ck] || 0) + Math.max(0, Math.round(Number(x.tokens) || 0));
      });
      rawGrowth.forEach(g => {
        const ck = C07_CAT_MAP[g.category] ? g.category : 'dialogue';
        catMap[ck] = (catMap[ck] || 0) + Math.max(0, Math.round(Number(g.addedTokens ?? g.tokens) || 0));
      });
    }

    const catSum = sumArr(C07_CATS.map(c => catMap[c.key] || 0));
    const used = Math.max(0, Math.round(Number(raw.contextUsed ?? raw.used ?? catSum)));
    const usedEff = used > 0 ? Math.max(used, catSum) : 0;

    if (usedEff > 0 && catSum === 0) {
      const weights = { system: 0.10, tools: 0.16, rules: 0.08, skills: 0.16, dialogue: 0.14, toolResults: 0.16, files: 0.12, thinking: 0.08 };
      let acc = 0;
      C07_CATS.forEach((c, idx) => {
        const v = idx === C07_CATS.length - 1 ? Math.max(0, usedEff - acc) : Math.round(usedEff * weights[c.key]);
        catMap[c.key] = v;
        acc += v;
      });
    }

    const items = C07_CATS.map(c => {
      const val = catMap[c.key] || 0;
      return {
        key: c.key,
        res: c.res,
        nm: tx(`c07.cat.${c.key}`, c.key),
        sh: tx(`c07.catShort.${c.key}`, c.key),
        val,
        pct: usedEff > 0 ? (val / usedEff) * 100 : 0
      };
    });

    const residentTokens = sumArr(items.filter(x => x.res).map(x => x.val));
    const dynamicTokens = sumArr(items.filter(x => !x.res).map(x => x.val));
    const finalUsed = Math.max(usedEff, residentTokens + dynamicTokens);

    const inj = rawInj.map((x, idx) => {
      const ck = C07_CAT_MAP[x.category] ? x.category : (x.kind === 'mcpTools' || x.kind === 'mcpInstructions' ? 'tools' : (x.kind === 'memoryFiles' ? 'rules' : (x.kind === 'system' ? 'system' : 'skills')));
      return {
        idx,
        kind: x.kind || ck,
        category: ck,
        name: String(x.name || `${ck}-${idx + 1}`),
        itemId: x.itemId || x.id || null,
        scope: x.scope || (ck === 'tools' ? 'mcp' : 'user'),
        stepIndex: Number(x.stepIndex) || 0,
        tokens: Math.max(0, Math.round(Number(x.tokens) || 0)),
        isEstimated: Boolean(x.isEstimated || est),
        previewText: x.previewText || x.content || null
      };
    });

    const growth = rawGrowth.map((g, idx) => {
      const ck = C07_CAT_MAP[g.category] ? g.category : 'dialogue';
      const tok = Math.max(0, Math.round(Number(g.addedTokens ?? g.tokens) || 0));
      return {
        stepIndex: Number(g.stepIndex) || (idx + 1),
        reqNum: Number(g.reqNum) || Math.max(1, Math.ceil((idx + 1) / 2)),
        opName: String(g.opName || g.op || tx(`c07.catShort.${ck}`, ck)),
        label: String(g.label || g.target || g.name || ''),
        category: ck,
        addedTokens: tok,
        isEstimated: Boolean(g.isEstimated || est)
      };
    });

    const allResNodes = [];
    const allDynNodes = [];
    const segs = [];
    let cursorK = 0;

    items.filter(it => it.res && it.val > 0).forEach(it => {
      const matching = inj.filter(x => x.category === it.key && x.tokens > 0);
      if (matching.length) {
        const subTot = sumArr(matching.map(x => x.tokens));
        matching.forEach((x, i) => {
          const k0 = cursorK;
          const scaledTok = subTot > 0 ? Math.max(1, Math.round((x.tokens / subTot) * it.val)) : x.tokens;
          const k1 = k0 + scaledTok / 1000;
          x.k0 = k0; x.k1 = k1;
          segs.push({ k0, k1, cat: it.key });
          cursorK = k1;
          const node = {
            uid: `r_${it.key}_${i}_${x.idx}`,
            group: 'res',
            cat: it.key,
            name: x.name,
            short: shortEntityName(x.name),
            tokens: x.tokens,
            k0, k1,
            itemId: x.itemId,
            scope: x.scope,
            stepIndex: x.stepIndex,
            sub: `${tx('c07.resident', '常驻底座')} · ${x.scope}`
          };
          node.subBlocks = buildC07SubBlocks(node);
          allResNodes.push(node);
        });
      } else {
        const k0 = cursorK, k1 = k0 + it.val / 1000;
        segs.push({ k0, k1, cat: it.key });
        cursorK = k1;
        const node = {
          uid: `r_${it.key}_base`,
          group: 'res',
          cat: it.key,
          name: it.nm,
          short: it.sh,
          tokens: it.val,
          k0, k1,
          itemId: null,
          scope: 'system',
          stepIndex: 0,
          sub: tx('c07.resident', '常驻底座')
        };
        node.subBlocks = buildC07SubBlocks(node);
        allResNodes.push(node);
      }
    });

    items.filter(it => !it.res && it.val > 0).forEach(it => {
      const matching = growth.filter(g => g.category === it.key && g.addedTokens > 0);
      if (matching.length) {
        const subTot = sumArr(matching.map(g => g.addedTokens));
        matching.forEach((g, i) => {
          const k0 = cursorK;
          const scaledTok = subTot > 0 ? Math.max(1, Math.round((g.addedTokens / subTot) * it.val)) : g.addedTokens;
          const k1 = k0 + scaledTok / 1000;
          g.k0 = k0; g.k1 = k1;
          segs.push({ k0, k1, cat: it.key });
          cursorK = k1;
          const nm = g.label ? `S${g.stepIndex} ${g.opName} ${g.label}` : `S${g.stepIndex} ${g.opName}`;
          const sh = g.label ? `S${g.stepIndex} ${shortEntityName(g.label)}` : `S${g.stepIndex} ${g.opName}`;
          const node = {
            uid: `g_${g.stepIndex}_${i}`,
            group: 'dyn',
            cat: it.key,
            name: nm,
            short: sh,
            tokens: g.addedTokens,
            k0, k1,
            stepIndex: g.stepIndex,
            reqNum: g.reqNum,
            sub: `S${g.stepIndex} · R${g.reqNum} · ${g.opName}`
          };
          node.subBlocks = buildC07SubBlocks(node);
          allDynNodes.push(node);
        });
      } else {
        const k0 = cursorK, k1 = k0 + it.val / 1000;
        segs.push({ k0, k1, cat: it.key });
        cursorK = k1;
        const node = {
          uid: `g_${it.key}_agg`,
          group: 'dyn',
          cat: it.key,
          name: it.nm,
          short: it.sh,
          tokens: it.val,
          k0, k1,
          stepIndex: 0,
          sub: tx('c07.dynamic', '动态会话')
        };
        node.subBlocks = buildC07SubBlocks(node);
        allDynNodes.push(node);
      }
    });

    const catEntries = {};
    const entryByUid = {};
    allResNodes.concat(allDynNodes).forEach(n => { entryByUid[n.uid] = n; });
    C07_CATS.forEach(c => {
      catEntries[c.key] = (c.res ? allResNodes : allDynNodes).filter(n => n.cat === c.key).sort((a, b) => b.tokens - a.tokens);
    });

    const catTopMap = {};
    C07_CATS.forEach(c => {
      const top = (catEntries[c.key] || [])[0];
      if (top) catTopMap[c.key] = { name: top.name, short: top.short, tokens: top.tokens, prefix: c.res ? '' : '+' };
    });

    const catOrder = Object.fromEntries(C07_CATS.map((c, i) => [c.key, i]));
    const flameTop = allResNodes.concat(allDynNodes).sort((a, b) => b.tokens - a.tokens).slice(0, 12);
    flameTop.sort((a, b) => (catOrder[a.cat] - catOrder[b.cat]) || (b.tokens - a.tokens));

    const eff = Math.max(residentTokens, finalUsed, 1);
    const su = (residentTokens / eff) * 100;
    const sw = (residentTokens / limit) * 100;
    const heavy = residentTokens >= 30000 && (sw >= 18 || (finalUsed >= 45000 && su >= 40));
    const topRes = allResNodes.slice().sort((a, b) => b.tokens - a.tokens).slice(0, 3);

    const srcDefs = [
      { key: 'kernel', name: '内核系统', sh: '内核', group: 'res', colorCat: 'system', matchRes: x => x.cat === 'system' },
      { key: 'userGlobal', name: '用户全局规则与技能', sh: '全局规则', group: 'res', colorCat: 'skills', matchRes: x => (x.cat === 'rules' || x.cat === 'skills') && x.scope !== 'workspace' },
      { key: 'wsMcp', name: '工作区与 MCP', sh: '工作区MCP', group: 'res', colorCat: 'tools', matchRes: x => x.cat === 'tools' || ((x.cat === 'rules' || x.cat === 'skills') && x.scope === 'workspace') },
      { key: 'convThink', name: '对话与思考', sh: '对话思考', group: 'dyn', colorCat: 'dialogue', matchDyn: x => x.cat === 'dialogue' || x.cat === 'thinking' },
      { key: 'toolFileIo', name: '工具与文件回包', sh: '工具文件', group: 'dyn', colorCat: 'toolResults', matchDyn: x => x.cat === 'toolResults' || x.cat === 'files' }
    ];
    const sankeySources = srcDefs.map(sd => {
      const byCat = {};
      let tok = 0;
      if (sd.matchRes) {
        allResNodes.filter(sd.matchRes).forEach(x => { tok += x.tokens; byCat[x.cat] = (byCat[x.cat] || 0) + x.tokens; });
      } else {
        allDynNodes.filter(sd.matchDyn).forEach(x => { tok += x.tokens; byCat[x.cat] = (byCat[x.cat] || 0) + x.tokens; });
      }
      return { ...sd, tokens: tok, pctUsed: finalUsed ? (tok / finalUsed) * 100 : 0, byCat, cats: Object.keys(byCat) };
    }).filter(s => s.tokens > 0);

    return {
      limit,
      used: finalUsed,
      est,
      limitK: Math.max(16, Math.round(limit / 1000)),
      usedK: finalUsed / 1000,
      threshK: Math.round(limit * 0.97) / 1000,
      items,
      residentTokens,
      dynamicTokens,
      segs,
      growth,
      inj,
      allResNodes,
      allDynNodes,
      catEntries,
      entryByUid,
      catTopMap,
      flameTop,
      sankeySources,
      ballast: { tokens: residentTokens, net: Math.max(0, finalUsed - residentTokens), su, sw, heavy, top: topRes, badgePct: Math.round(sw >= 18 ? sw : su) }
    };
  }

  function c07PaletteOf(cardEl, theme) {
    const sharedCss = arguments.length >= 3 ? arguments[2] : null;
    const cs = sharedCss ? null : getComputedStyle(cardEl);
    const g = k => (sharedCss ? sharedCss.get(k) : cs.getPropertyValue(k).trim());
    const isLight = theme === 'light';
    const rawCard = g('--card');
    const usableColor = s => Boolean(s) && !/var\(|color-mix\(/i.test(s);
    const isTransparentBg = bg => !bg || bg === 'transparent' || /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0(?:\.0+)?\s*\)$/i.test(bg);
    const findComputedCardBg = (startEl) => {
      let cur = startEl;
      for (let hops = 0; cur && hops < 6; hops++) {
        try {
          const bg = (cur === startEl && cs ? cs : getComputedStyle(cur)).backgroundColor;
          if (!isTransparentBg(bg) && usableColor(bg)) return bg;
        } catch { }
        cur = cur.parentElement;
      }
      return '';
    };
    const cardBg = usableColor(rawCard) ? rawCard : (findComputedCardBg(cardEl) || (isLight ? '#FCFCFD' : '#151517'));
    const catCol = {}, catTint = {}, catSubTint = {}, catBorder = {};
    C07_CATS.forEach(c => {
      const col = g('--k-' + c.key.toLowerCase()) || '#6F7C91';
      catCol[c.key] = col;
      catTint[c.key] = mixHex(col, cardBg, isLight ? 0.17 : 0.27);
      catSubTint[c.key] = mixHex(col, cardBg, isLight ? 0.11 : 0.16);
      catBorder[c.key] = g('--line-2') || 'rgba(255,255,255,0.11)';
    });
    return {
      isLight,
      card: cardBg,
      raise: g('--raise') || (isLight ? '#FFFFFF' : '#1D1D21'),
      line: g('--line') || 'rgba(255,255,255,0.065)',
      line2: g('--line-2') || 'rgba(255,255,255,0.11)',
      t1: g('--t1') || (isLight ? '#1C1D22' : '#ECECEF'),
      t2: g('--t2') || (isLight ? '#555863' : '#A6A7AE'),
      t3: g('--t3') || (isLight ? '#686C77' : '#6F7079'),
      ink: g('--ink') || (isLight ? '#1C1D22' : '#ECECEF'),
      warn: g('--warn') || '#E0A028',
      bad: g('--bad') || '#E5534B',
      free: g('--free') || 'rgba(255,255,255,0.045)',
      rbFill: g('--rb-fill') || 'rgba(244,244,246,0.07)',
      rbLine: g('--rb-line') || 'rgba(244,244,246,0.85)',
      grpResBg: g('--grp-res-bg') || 'rgba(255,255,255,0.028)',
      grpDynBg: g('--grp-dyn-bg') || 'rgba(255,255,255,0.018)',
      hatch: g('--hatch') || 'rgba(255,255,255,0.055)',
      barResFill: g('--bar-res-fill') || 'rgba(235,237,242,0.13)',
      barDynFill: g('--bar-dyn-fill') || 'rgba(235,237,242,0.068)',
      catCol, catTint, catSubTint, catBorder,
      bodyFont: SANS_FF
    };
  }

  function fillCushionSurface(ctx, P, x, y, w, h, baseColor, radius, strength = 1) {
    if (w < 1.5 || h < 1.5) return;
    rrect(ctx, x, y, w, h, radius);
    ctx.fillStyle = baseColor;
    ctx.fill();
    if (w >= 6 && h >= 6) {
      const grad = ctx.createLinearGradient(x, y, x + w * 0.88, y + h);
      const hiA = (P.isLight ? 0.36 : 0.088) * strength;
      const loA = (P.isLight ? 0.055 : 0.165) * strength;
      grad.addColorStop(0, `rgba(255,255,255,${hiA.toFixed(3)})`);
      grad.addColorStop(0.46, 'rgba(255,255,255,0)');
      grad.addColorStop(1, `rgba(0,0,0,${loA.toFixed(3)})`);
      rrect(ctx, x, y, w, h, radius);
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }

  function relaxLabelY(centers, minY, maxY, minGap) {
    const n = centers.length;
    if (!n) return [];
    const ys = centers.map(v => clamp(v, minY, maxY));
    const effGap = n > 1 ? Math.min(minGap, Math.max(0, (maxY - minY) / (n - 1))) : minGap;
    for (let pass = 0; pass < 8; pass++) {
      for (let i = 1; i < n; i++) if (ys[i] - ys[i - 1] < effGap) ys[i] = ys[i - 1] + effGap;
      if (ys[n - 1] > maxY) { const sh = ys[n - 1] - maxY; for (let i = 0; i < n; i++) ys[i] -= sh; }
      for (let i = n - 2; i >= 0; i--) if (ys[i + 1] - ys[i] < effGap) ys[i] = ys[i + 1] - effGap;
      if (ys[0] < minY) { const sh = minY - ys[0]; for (let i = 0; i < n; i++) ys[i] += sh; }
    }
    return ys.map(v => clamp(v, minY, maxY));
  }

  const C07_ICO = {
    rf: '<svg viewBox="0 0 16 16"><path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.75"/><path d="M13.4 2.6v3.2h-3.2"/></svg>',
    fs: '<svg viewBox="0 0 16 16"><path d="M2.8 6V2.8H6M10 2.8h3.2V6M13.2 10v3.2H10M6 13.2H2.8V10"/></svg>',
    ex: '<svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg>',
    x: '<svg viewBox="0 0 16 16"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>',
    file: '<svg class="fico" viewBox="0 0 12 12"><path d="M3 1.5h4l2.5 2.5v6.5H3z"/><path d="M7 1.5V4h2.5"/></svg>'
  };

  function mountCard07(containerEl, liveData, opts) {
    if (!containerEl) return null;
    const options = Object.assign({}, opts || {});
    const tx = makeTx(options);
    const el = containerEl;
    if (!el.id) el.id = 'fsp-card-context-inspector';
    el.dataset.fspId = 'context-inspector';

    const state = {
      theme: detectTheme(el, options),
      viz: C07_VIZ_ORDER.includes(options.cardView || options.initialView) ? (options.cardView || options.initialView) : 'treemap',
      tab: 'g',
      f: null,
      pv: null,
      selRow: null,
      tmPath: [],
      sort: { g: { col: 'net', dir: -1 }, i: { col: 'tok', dir: -1 }, c: { col: 'ord', dir: 1 } },
      hov: null,
      brush: null,
      rot: 0,
      D: normalizeLiveData07(liveData, tx),
      mg: null
    };

    const ap = () => (state.D && state.D.est ? '~' : '');
    const limLab = () => Math.round(state.D.limit / 1000) + 'K';

    function getSize() {
      const optW = Number(options.width || options.w);
      const optH = Number(options.height || options.h);
      if (optW > 0 && optH > 0) return { w: Math.round(optW), h: Math.round(optH) };
      const r = el.getBoundingClientRect();
      return {
        w: Math.round(optW || r.width || options.initialWidth || 960),
        h: Math.round(optH || r.height || options.initialHeight || 480)
      };
    }

    function syncHostDrill07(pathArr) {
      if (!Array.isArray(pathArr) || !pathArr.length) {
        state.tmPath = [];
        if (state.f && state.f.k === 'cat') state.f = null;
        return;
      }
      const D = state.D;
      const next = [];
      const lv0 = pathArr[0];
      if (lv0) next.push({ level: 'group', key: lv0 === 'res' || lv0 === 'resident' ? 'res' : 'dyn' });
      const lv1 = pathArr[1];
      if (lv1 && C07_CAT_MAP[lv1]) {
        next.push({ level: 'cat', key: lv1 });
        state.f = { k: 'cat', v: lv1 };
      } else {
        if (state.f && state.f.k === 'cat') state.f = null;
      }
      const lv2 = pathArr[2];
      if (lv2 && lv1 && C07_CAT_MAP[lv1]) {
        const list = D.catEntries[lv1] || [];
        const matchedEntry = list.find(e => e.uid === lv2 || e.name === lv2) || list[0];
        if (matchedEntry) next.push({ level: 'item', uid: matchedEntry.uid });
      }
      state.tmPath = next;
    }

    function attachMemCanvasMeta(cv, x0, y0, pw, ph) {
      if (!cv) return;
      const D = state.D;
      const cols = 25, rows = 8, nCells = cols * rows;
      const limitK = Math.max(1, Math.round(D.limit / 1000));
      const unit = Math.max(1, Math.round(limitK / nCells));
      cv._ctxViewMode = state.viz;
      cv._brush = { kind: 'mem', cols, rows, unit, limitK, nCells, x0, y0, pw: Math.max(20, pw), ph: Math.max(16, ph) };
      cv._hit = null;
      cv._hitShift = null;
      cv._hitMemCell = null;
      cv._wizDrillNext = null;
      bindThrottledCanvasHover(cv, (mx, my, r) => {
        const b = cv._brush;
        if (!b) return;
        const c = clamp(Math.floor(((mx - b.x0) / Math.max(1, b.pw)) * b.cols), 0, b.cols - 1);
        const rr = clamp(Math.floor(((my - b.y0) / Math.max(1, b.ph)) * b.rows), 0, b.rows - 1);
        const idx = clamp(rr * b.cols + c, 0, b.nCells - 1);
        const k1 = idx * b.unit, k2 = Math.min(b.limitK, (idx + 1) * b.unit);
        let catKey = null;
        let drillNext = null;
        const curDepth = state.tmPath.length;
        if (state.viz === 'treemap' && state.mg && state.mg.kind === 'treemap') {
          const px = mx * (state.mg.W / Math.max(1, r.width));
          const py = my * (state.mg.H / Math.max(1, r.height));
          const hitB = state.mg.rects.find(bx => px >= bx.x && px <= bx.x + bx.w && py >= bx.y && py <= bx.y + bx.h);
          if (hitB) {
            catKey = hitB.cat || null;
            if (curDepth === 0) {
              drillNext = [hitB.group === 'dyn' ? 'dyn' : 'res'];
            } else if (curDepth === 1) {
              const grpKey = state.tmPath[0].key;
              const targetCat = hitB.cat || (state.D.items.find(it => (it.res ? 'res' : 'dyn') === grpKey && it.val > 0)?.key) || 'system';
              drillNext = [grpKey, targetCat];
              catKey = targetCat;
            } else if (curDepth === 2) {
              const grpKey = state.tmPath[0].key, ck = state.tmPath[1].key;
              const firstUid = hitB.uid || (state.D.catEntries[ck] && state.D.catEntries[ck][0] && state.D.catEntries[ck][0].uid) || 'entry_0';
              drillNext = [grpKey, ck, firstUid];
              catKey = ck;
            }
          }
        }
        if (!catKey) {
          let accK = 0;
          for (const it of state.D.items) {
            const lenK = it.val / 1000;
            if (k1 >= accK && k1 < accK + lenK) { catKey = it.key; break; }
            accK += lenK;
          }
          if (!catKey && state.D.items.length) catKey = state.D.items[0].key;
        }
        cv._hit = catKey ? `cat:${catKey}` : null;
        cv._hitShift = `mrange:${k1}-${k2}`;
        cv._hitMemCell = { idx, catKey: catKey || 'system', k1, k2 };
        cv._wizDrillNext = drillNext;
        cv.style.cursor = cv._hit ? 'pointer' : 'grab';
      });
    }

    function hitFor(f, o) {
      if (!f) return true;
      if (f.k === 'cat') return (o.category || o.cat) === f.v;
      if (f.k === 'cset') return f.cats.has(o.category || o.cat);
      if (f.k === 'mrange') return o.k0 != null && o.k0 < f.k1 - 1e-9 && o.k1 > f.k0 + 1e-9;
      if (f.k === 'tset') {
        if (o.stepIndex && f.steps.has(o.stepIndex)) return true;
        if (o.itemId && f.itemIds.has(o.itemId)) return true;
        if (o.name && f.names.has(o.name)) return true;
        if (o.k0 != null) {
          for (let i = 0; i < f.spans.length; i++) {
            const sp = f.spans[i];
            if (o.k0 < sp[1] - 1e-9 && o.k1 > sp[0] + 1e-9) return true;
          }
        }
        return false;
      }
      return true;
    }

    function sliceComp(k0, k1) {
      const m = {};
      let usedIn = 0;
      state.D.segs.forEach(s => {
        const a = Math.max(k0, s.k0), b = Math.min(k1, s.k1);
        if (b > a) { m[s.cat] = (m[s.cat] || 0) + (b - a); usedIn += b - a; }
      });
      return { m, usedIn };
    }

    function resolveTreemapView() {
      const D = state.D, path = state.tmPath || [];
      if (!path.length || !D.used) return { mode: 'root', depth: 0, scopeTokens: D.used || 1 };
      const last = path[path.length - 1];
      if (last.level === 'agg' && Array.isArray(last.members)) {
        return { mode: 'agg', depth: path.length, catKey: last.catKey, label: last.label, members: last.members, scopeTokens: Math.max(1, sumArr(last.members.map(m => m.tokens))) };
      }
      if (last.level === 'item') {
        const entry = D.entryByUid[last.uid];
        if (entry) return { mode: 'item', depth: path.length, entry, catKey: entry.cat, scopeTokens: Math.max(1, entry.tokens) };
      }
      if (last.level === 'cat' && C07_CAT_MAP[last.key]) {
        const it = D.items.find(x => x.key === last.key);
        return { mode: 'cat', depth: path.length, catKey: last.key, scopeTokens: Math.max(1, it ? it.val : 1) };
      }
      if (last.level === 'group') {
        const isRes = last.key === 'res';
        return { mode: 'group', depth: path.length, groupKey: last.key, isRes, scopeTokens: Math.max(1, isRes ? D.residentTokens : D.dynamicTokens) };
      }
      return { mode: 'root', depth: 0, scopeTokens: D.used || 1 };
    }

    function treemapCrumbHTML(t) {
      const D = state.D, path = state.tmPath || [];
      const nar = t === 'C' || t === 'S';
      if (!D.used) {
        return `<div class="tm-crumb" data-testid="fsp-wiztree-crumb"><div class="tm-crumb-trail"><span class="tm-node fsp-wz-node cur" data-fsp-wz-lv="0"><span>${esc(tx('c07.allContext', '全部上下文'))}</span><em>(0)</em></span></div><div class="tm-crumb-r"><span>${esc(tx('c07.empty', '暂无上下文占用数据'))}</span></div></div>`;
      }
      const nodes = [{ depth: 0, label: nar ? '全部' : tx('c07.allContext', '全部上下文'), tok: D.used, col: 'var(--t1)' }];
      let childCnt = 8, childUnit = '类';
      for (let i = 0; i < path.length; i++) {
        const stp = path[i];
        if (stp.level === 'group') {
          const isRes = stp.key === 'res';
          nodes.push({ depth: i + 1, label: isRes ? tx('c07.resident', '常驻底座') : tx('c07.dynamicGrow', '动态增长'), tok: isRes ? D.residentTokens : D.dynamicTokens, col: isRes ? 'var(--t2)' : 'var(--k-dialogue)' });
          childCnt = D.items.filter(x => x.res === isRes && x.val > 0).length;
          childUnit = '个分类';
        } else if (stp.level === 'cat' && C07_CAT_MAP[stp.key]) {
          const it = D.items.find(x => x.key === stp.key);
          nodes.push({ depth: i + 1, label: nar ? tx(`c07.catShort.${stp.key}`, stp.key) : tx(`c07.cat.${stp.key}`, stp.key), tok: it ? it.val : 0, col: c07Cvar(stp.key) });
          childCnt = (D.catEntries[stp.key] || []).length;
          childUnit = '个条目';
        } else if (stp.level === 'agg') {
          nodes.push({ depth: i + 1, label: stp.label || '其余汇总', tok: sumArr((stp.members || []).map(x => x.tokens)), col: c07Cvar(stp.catKey) });
          childCnt = (stp.members || []).length;
          childUnit = '个细项';
        } else if (stp.level === 'item') {
          const entry = D.entryByUid[stp.uid];
          if (entry) {
            nodes.push({ depth: i + 1, label: nar ? entry.short : entry.name, tok: entry.tokens, col: c07Cvar(entry.cat) });
            childCnt = (entry.subBlocks || []).length;
            childUnit = '个构成块';
          }
        }
      }
      const trail = nodes.map((nd, idx) => {
        const isLast = idx === nodes.length - 1;
        const sep = idx > 0 ? '<span class="tm-sep" aria-hidden="true">›</span>' : '';
        const dot = idx > 0 ? `<i style="--c:${nd.col}"></i>` : '';
        const tokStr = `(${ap()}${kTok(nd.tok)})`;
        if (isLast) return `${sep}<span class="tm-node fsp-wz-node cur" data-fsp-wz-lv="${nd.depth}">${dot}<span>${esc(nd.label)}</span><em>${tokStr}</em></span>`;
        return `${sep}<button type="button" class="tm-node fsp-wz-node" data-tm-depth="${nd.depth}" data-fsp-wz-lv="${nd.depth}">${dot}<span>${esc(nd.label)}</span>${nar ? '' : `<em>${tokStr}</em>`}</button>`;
      }).join('');
      const right = path.length > 0
        ? `<span class="tm-cnt">${childCnt} ${childUnit}</span><button type="button" class="tm-up" data-tm-up="1" data-fsp-wz-up="1">↑ ${esc(nar ? '上级' : tx('c07.upLevel', '返回上一级'))}</button>`
        : `<span class="tm-hint-long">${esc(tx('c07.hint.treemap', '点击任意空间格逐级下钻细分 · 右键或 Esc 返回上一级'))}</span><span class="tm-hint-short">点击空间格逐级下钻</span>`;
      return `<div class="tm-crumb" data-testid="fsp-wiztree-crumb" role="navigation"><div class="tm-crumb-trail">${trail}</div><div class="tm-crumb-r">${right}</div></div>`;
    }

    function vizSwHTML(compact) {
      const btns = C07_VIZ_ORDER.map(vid => {
        const lbl = tx(`c07.viz.${vid}`, vid);
        return `<button type="button" role="tab" data-viz="${vid}" data-fsp-vsw="context-inspector:${vid}" aria-pressed="${state.viz === vid}">${esc(compact ? lbl.slice(0, 2) : lbl)}</button>`;
      }).join('');
      return `<div class="viz-sw fsp-vseg${compact ? ' compact' : ''}" role="tablist"><i class="viz-ind fsp-vseg-ind"></i>${btns}</div>`;
    }

    function chipHTML(t) {
      const f = state.f;
      if (!f) return '';
      const D = state.D;
      const nar = t === 'C' || t === 'S';
      if (f.k === 'cat') {
        const it = D.items.find(x => x.key === f.v);
        return `<button type="button" class="lk" data-a="clr"><i style="--c:${c07Cvar(f.v)}"></i><span>${esc(nar ? it.sh : it.nm)} · ${ap()}${kTok(it.val)}</span><em>×</em></button>`;
      }
      if (f.k === 'cset' || f.k === 'tset') {
        const lab = nar ? `${f.shortLabel || f.label} ${ap()}${kTok(f.tokens)}` : `${f.label} · ${ap()}${kTok(f.tokens)}`;
        return `<button type="button" class="lk" data-a="clr"><span>${esc(lab)}</span><em>×</em></button>`;
      }
      return `<button type="button" class="lk" data-a="clr"><span>${kNum(f.k0)}–${kNum(f.k1)}</span><em>×</em></button>`;
    }

    function hdHTML(t) {
      const D = state.D, B = D.ballast, nar = t === 'C' || t === 'S';
      const dotCls = !D.used ? 'idle' : (B.heavy ? 'warn' : '');
      let h = `<div class="hd"><span class="st-ttl"><i class="dot ${dotCls}"></i><span class="ttl">${esc(tx('c07.title', '上下文解剖'))}</span></span>${chipHTML(t)}<span class="sp-f"></span>`;
      if (!D.used) h += `<span class="meta">0 / ${limLab()}</span>`;
      else if (nar) h += `<span class="meta"><b>${ap()}${kTok(D.used)}</b> / ${limLab()}</span>`;
      else if (t === 'M') h += `<span class="meta"><b>${ap()}${kTok(D.used)}</b> · ${esc(tx('c07.base', '底座'))} ${ap()}${kTok(B.tokens)} (${Math.round(B.su)}%)</span>`;
      else h += `<span class="meta"><b>${ap()}${kTok(D.used)}</b> / ${limLab()} · ${esc(tx('c07.base', '底座'))} <b>${ap()}${kTok(B.tokens)}</b> (${Math.round(B.su)}%) · ${esc(tx('c07.netSession', '净会话'))} <b>${ap()}${kTok(B.net)}</b></span>`;
      if (B.heavy) {
        const fullB = tx('c07.heavyBadge', `底座偏重 ${B.badgePct}%`, { pct: B.badgePct });
        const shB = tx('c07.heavyShort', `偏重 ${B.badgePct}%`, { pct: B.badgePct });
        h += `<span class="fsp-wa" data-testid="fsp-ballast-heavy-badge" data-tipb="1" data-short="${esc(shB)}">${esc(fullB)}</span>`;
      }
      if (t === 'M' || t === 'XL' || t === 'FS') h += vizSwHTML(t === 'M');
      if (nar && D.used) {
        h += `<div class="vw" role="tablist"><i class="vw-ind"></i><button type="button" role="tab" data-tab="g" aria-pressed="${state.tab === 'g'}">增长</button><button type="button" role="tab" data-tab="i" aria-pressed="${state.tab === 'i'}">注入</button></div>`;
      }
      h += `<button type="button" class="ib rf" data-a="rf" data-fsp-rf="context-inspector" data-fsp-act="rescan" aria-label="刷新"><span style="display:grid;transform:rotate(${state.rot}deg);transition:transform 540ms var(--ease)">${C07_ICO.rf}</span></button>`;
      h += `<button type="button" class="ib" data-a="fs" aria-label="最大化">${C07_ICO.fs}</button></div>`;
      return h;
    }

    function catbarHTML(t) {
      const D = state.D, f = state.f, full = t === 'XL' || t === 'FS';
      const sl = f && f.k === 'mrange' ? sliceComp(f.k0, f.k1) : null;
      let h = `<div class="fsp-catbar${f && (f.k === 'cat' || f.k === 'cset') ? ' lock' : ''}" role="group">`;
      if (D.est) h += '<span class="cb-tag est">估算</span>';
      D.items.forEach((it, i) => {
        if (i === 4) h += '<span class="cb-sep" aria-hidden="true"></span>';
        const v = sl ? Math.round((sl.m[it.key] || 0) * 1000) : it.val;
        const on = !!(f && ((f.k === 'cat' && f.v === it.key) || (f.k === 'cset' && f.cats.has(it.key))));
        h += `<button type="button" class="cat" data-cat="${it.key}" aria-pressed="${on}" style="--c:${c07Cvar(it.key)}"><i></i>${esc(full ? it.nm : it.sh)}<b>${ap()}${kTok(v)}</b></button>`;
      });
      return h + '</div>';
    }

    function barsHTML(t) {
      const D = state.D, f = state.f;
      if (!D.used) return `<div class="bars-wrap"><canvas data-fsp-v="memmap" hidden></canvas><div class="bars-emp">${esc(tx('c07.empty', '暂无上下文占用数据'))}</div></div>`;
      const usedPct = (D.used / D.limit * 100).toFixed(1);
      const left = Math.max(0, (D.threshK - D.usedK) * 1000);
      const activeCat = f && f.k === 'cat' ? f.v : null;
      const maxVal = Math.max(1, ...D.items.map(x => x.val));
      const railSegs = D.items.map(it => `<span class="bars-rail-seg${activeCat && activeCat !== it.key ? ' dim' : ''}" style="width:${(it.val / D.limit * 100).toFixed(3)}%;background:${c07Cvar(it.key)}"></span>`).join('');
      const renderCol = (isRes) => {
        const rows = D.items.filter(x => x.res === isRes).sort((a, b) => b.val - a.val);
        const tot = isRes ? D.residentTokens : D.dynamicTokens;
        const share = (tot / Math.max(1, D.used) * 100).toFixed(1);
        const list = rows.map(it => {
          const sel = activeCat === it.key, dim = activeCat && !sel;
          const bw = Math.max(3, it.val / maxVal * 100);
          const top = D.catTopMap[it.key];
          const topTxt = top ? `${esc(top.short)} <em>${top.prefix}${ap()}${kTok(top.tokens)}</em>` : '';
          return `<button type="button" class="bar-row${sel ? ' sel' : ''}${dim ? ' dim' : ''}" data-bar-cat="${it.key}" aria-pressed="${sel}">
            <span class="bar-nm"><i style="--c:${c07Cvar(it.key)}"></i>${esc(t === 'L' ? it.sh : it.nm)}</span>
            <span class="bar-track"><span class="bar-fill" style="width:${bw.toFixed(1)}%;--c:${c07Cvar(it.key)}"></span></span>
            <span class="bar-top">${topTxt}</span>
            <span class="bar-tok">${ap()}${kTok(it.val)}</span>
            <span class="bar-pct">${it.pct.toFixed(1)}%</span>
          </button>`;
        }).join('');
        return `<div class="bars-col"><div class="bars-ch"><b>${esc(isRes ? tx('c07.resident', '常驻底座') : tx('c07.dynamicGrow', '动态增长'))} · ${ap()}${kTok(tot)}</b><span>${share}%</span></div><div class="bars-list">${list}</div></div>`;
      };
      return `<div class="bars-wrap" data-proto-viz="bars"><canvas data-fsp-v="memmap" hidden></canvas>
        <div class="bars-cap">
          <div class="bars-cap-row"><span class="bars-cap-l">${esc(tx('c07.base', '底座'))} <b>${ap()}${kTok(D.residentTokens)}</b> + ${esc(tx('c07.dynamic', '动态会话'))} <b>${ap()}${kTok(D.dynamicTokens)}</b> = <b>${ap()}${kTok(D.used)}</b> <em>(${usedPct}% / ${limLab()})</em></span><span class="bars-cap-r">${esc(tx('c07.toCompact', '距压缩线'))} <b class="${left < 40000 ? 'wa' : ''}">${kTok(left)}</b></span></div>
          <div class="bars-rail">${railSegs}<i class="bars-rail-th" style="left:97%"></i></div>
        </div>
        <div class="bars-cols">${renderCol(true)}${renderCol(false)}</div>
      </div>`;
    }

    function radialHTML(t) {
      const D = state.D, f = state.f;
      if (!D.used) return `<div class="rad-wrap"><canvas data-fsp-v="memmap" hidden></canvas><div class="rad-emp">${esc(tx('c07.empty', '暂无上下文占用数据'))}</div></div>`;
      const activeCat = f && f.k === 'cat' ? f.v : null;
      const maxVal = Math.max(1, ...D.items.map(x => x.val));
      const compactNm = t === 'C' || t === 'S' || t === 'L';
      const renderWing = isRes => {
        const rows = D.items.filter(x => x.res === isRes).sort((a, b) => b.val - a.val);
        const tot = isRes ? D.residentTokens : D.dynamicTokens;
        const pct = (tot / Math.max(1, D.used) * 100).toFixed(1);
        const list = rows.map(it => {
          const sel = activeCat === it.key, dim = activeCat && !sel;
          const bw = Math.max(4, it.val / maxVal * 100);
          const top = D.catTopMap[it.key];
          return `<button type="button" class="rad-row${sel ? ' sel' : ''}${dim ? ' dim' : ''}" data-rad-cat="${it.key}" aria-pressed="${sel}">
            <span class="rad-nm"><i style="--c:${c07Cvar(it.key)}"></i>${esc(compactNm ? it.sh : it.nm)}</span>
            <span class="rad-tk"><span class="rad-fl" style="width:${bw.toFixed(1)}%;--c:${c07Cvar(it.key)}"></span></span>
            <span class="rad-sub">${top ? `${esc(top.short)} <em>${top.prefix}${ap()}${kTok(top.tokens)}</em>` : ''}</span>
            <span class="rad-val">${ap()}${kTok(it.val)}</span>
          </button>`;
        }).join('');
        return `<div class="rad-wing"><div class="rad-wh"><b>${esc(isRes ? tx('c07.resident', '常驻底座') : tx('c07.dynamicGrow', '动态增长'))}</b><span>${ap()}${kTok(tot)} · ${pct}%</span></div><div class="rad-list">${list}</div></div>`;
      };
      return `<div class="rad-wrap" data-proto-viz="radial">${renderWing(true)}<div class="rad-mid"><canvas data-fsp-v="memmap" data-proto-viz="radial" tabindex="0"></canvas></div>${renderWing(false)}</div>`;
    }

    function thSort(tbl, col, lab, cls) {
      const s = state.sort[tbl], on = s.col === col;
      return `<th class="${cls || ''}"><button type="button" class="srt" data-sort="${tbl}:${col}">${esc(lab)}<i>${on ? (s.dir > 0 ? '↑' : '↓') : ''}</i></button></th>`;
    }
    function sortList(list, tbl, getter) {
      const { col, dir } = state.sort[tbl];
      return list.slice().sort((a, b) => {
        const va = getter(a, col), vb = getter(b, col);
        if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb), 'zh-CN') * dir;
        return (va - vb) * dir;
      });
    }

    function tblCatHTML() {
      const D = state.D, f = state.f;
      const sl = f && f.k === 'mrange' ? sliceComp(f.k0, f.k1) : null;
      const list = D.items.map((it, idx) => {
        const v = sl ? Math.round((sl.m[it.key] || 0) * 1000) : it.val;
        const denom = sl ? Math.max(1, Math.round(sl.usedIn * 1000)) : Math.max(1, D.used);
        return { ...it, ord: idx, v, p: (v / denom) * 100 };
      });
      const rows = sortList(list, 'c', (it, col) => ({ ord: it.ord, nm: it.nm, tok: it.v, pct: it.p, attr: it.res ? 0 : 1 }[col] ?? it.ord));
      let body = rows.map(it => {
        const sel = f && f.k === 'cat' && f.v === it.key;
        return `<tr class="r${sel ? ' sel' : ''}" tabindex="0" data-cat-row="${it.key}" aria-selected="${sel ? 'true' : 'false'}">
          <td class="l c-n"><i class="cdot" style="--c:${c07Cvar(it.key)}"></i>${esc(it.nm)}</td>
          <td class="c-v">${ap()}${kTok(it.v)}</td>
          <td>${it.p.toFixed(1)}%</td>
          <td><span class="attr${it.res ? ' res' : ''}">${esc(it.res ? tx('c07.resident', '常驻底座') : tx('c07.dynamicGrow', '动态增长'))}</span></td>
        </tr>`;
      }).join('');
      const resSum = sl ? sumArr(list.filter(x => x.res).map(x => x.v)) : D.residentTokens;
      const dynSum = sl ? sumArr(list.filter(x => !x.res).map(x => x.v)) : D.dynamicTokens;
      const tot = Math.max(1, resSum + dynSum);
      body += `<tr class="sum"><td class="l">${esc(tx('c07.resident', '常驻底座'))}合计</td><td><b>${ap()}${kTok(resSum)}</b></td><td>${(resSum / tot * 100).toFixed(0)}%</td><td>4 类</td></tr>`;
      body += `<tr class="sum"><td class="l">${esc(tx('c07.dynamicGrow', '动态增长'))}合计</td><td><b>${ap()}${kTok(dynSum)}</b></td><td>${(dynSum / tot * 100).toFixed(0)}%</td><td>4 类</td></tr>`;
      return `<table class="fsp-tbl" data-fsp-tbl="src_cat"><colgroup><col><col style="width:54px"><col style="width:44px"><col style="width:76px"></colgroup><thead><tr>${thSort('c', 'nm', tx('c07.col.cat', '类别'), 'l')}${thSort('c', 'tok', tx('c07.col.tok', 'Token'))}${thSort('c', 'pct', tx('c07.col.pct', '占比'))}${thSort('c', 'attr', tx('c07.col.attr', '属性'))}</tr></thead><tbody>${body}</tbody></table>`;
    }

    function tblGrowthHTML(t) {
      const nar = t === 'C' || t === 'S', D = state.D, f = state.f;
      const rows = sortList(D.growth.filter(g => hitFor(f, g)), 'g', (g, col) => ({ step: g.stepIndex, req: g.reqNum, src: g.opName + ' ' + g.label, cat: g.category, net: g.addedTokens }[col] ?? g.addedTokens));
      const shown = rows.slice(0, t === 'FS' ? 40 : t === 'XL' ? 24 : 10);
      const cols = nar ? '<colgroup><col style="width:40px"><col><col style="width:62px"></colgroup>' : '<colgroup><col style="width:42px"><col style="width:40px"><col><col style="width:64px"><col style="width:64px"></colgroup>';
      const hd = nar
        ? `<tr>${thSort('g', 'step', tx('c07.col.step', '步骤'), 'l')}${thSort('g', 'src', tx('c07.col.src', '来源 / 操作'), 'l')}${thSort('g', 'net', tx('c07.col.net', '净增'))}</tr>`
        : `<tr>${thSort('g', 'step', tx('c07.col.step', '步骤'), 'l')}${thSort('g', 'req', tx('c07.col.req', '请求'), 'l')}${thSort('g', 'src', tx('c07.col.src', '来源 / 操作'), 'l')}${thSort('g', 'cat', tx('c07.col.cat', '类别'), 'l')}${thSort('g', 'net', tx('c07.col.net', '净增'))}</tr>`;
      let body = '';
      if (!shown.length) body = `<tr class="none"><td colspan="${nar ? 3 : 5}">当前筛选无命中增长步骤</td></tr>`;
      else shown.forEach(g => {
        const sel = state.selRow && state.selRow.t === 'g' && state.selRow.id === g.stepIndex;
        const tk = (g.isEstimated || D.est ? '~' : '') + '+' + kTok(g.addedTokens);
        const opTrim = String(g.opName || '').trim();
        const lbTrim = String(g.label || '').trim().replace(new RegExp(`^${opTrim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+`, 'i'), '');
        const srcTxt = opTrim && lbTrim && opTrim !== lbTrim
          ? `<span class="op">${esc(opTrim)}</span> <span class="mu">${esc(lbTrim)}</span>`
          : `<span class="op">${esc(opTrim || lbTrim)}</span>`;
        if (nar) body += `<tr class="r${sel ? ' sel' : ''}" tabindex="0" data-gstep="${g.stepIndex}" aria-selected="${sel ? 'true' : 'false'}"><td class="l c-n">S${g.stepIndex}</td><td class="l">${srcTxt}</td><td class="c-v">${tk}</td></tr>`;
        else body += `<tr class="r${sel ? ' sel' : ''}" tabindex="0" data-gstep="${g.stepIndex}" aria-selected="${sel ? 'true' : 'false'}"><td class="l c-n">S${g.stepIndex}</td><td class="l">R${g.reqNum}</td><td class="l" title="${esc(g.opName + ' ' + g.label)}">${srcTxt}</td><td class="l"><i class="cdot" style="--c:${c07Cvar(g.category)}"></i>${esc(tx(`c07.catShort.${g.category}`, g.category))}</td><td class="c-v">${tk}</td></tr>`;
      });
      return `<table class="fsp-tbl" data-fsp-tbl="src_g">${cols}<thead>${hd}</thead><tbody>${body}</tbody></table>`;
    }

    function pvBoxHTML(x) {
      const text = x.previewText || `# ${x.name}\n- scope: ${x.scope}\n- category: ${x.category}\n- tokens: ${kTok(x.tokens)}\n- 只读安全预览（零本地绝对路径泄露）`;
      const lines = String(text).split(/\r?\n/).slice(0, 60);
      const rows = lines.map((ln, idx) => `<div class="ln"><i>${idx + 1}</i><span>${esc(ln)}</span></div>`).join('');
      return `<div class="pv" dir="ltr"><div class="pv-h"><b title="${esc(x.name)}">${esc(x.name)}</b><span class="pv-m">${lines.length} 行 · ${ap()}${kTok(x.tokens)}</span><button type="button" class="pv-b" data-a="copy-pv" data-id="${esc(x.itemId || x.name)}">${esc(tx('c07.copy', '复制'))}</button><button type="button" class="ib sm" data-a="close-pv">${C07_ICO.x}</button></div><pre>${rows}</pre><div class="pv-f"><code>${esc(x.itemId || 'readonly_ref')}</code><span>${esc(tx('c07.readonlyNote', '只读纯文本 · 零本地路径泄露'))}</span></div></div>`;
    }

    function tblInjHTML(t) {
      const nar = t === 'C' || t === 'S', D = state.D, f = state.f;
      const rows = sortList(D.inj.filter(x => hitFor(f, x)), 'i', (x, col) => ({ scope: x.scope, name: x.name, step: x.stepIndex, tok: x.tokens }[col] ?? x.tokens));
      const cols = nar ? '<colgroup><col style="width:66px"><col><col style="width:60px"></colgroup>' : '<colgroup><col style="width:68px"><col><col style="width:46px"><col style="width:62px"></colgroup>';
      const hd = nar
        ? `<tr>${thSort('i', 'scope', tx('c07.col.scope', '作用域'), 'l')}${thSort('i', 'name', tx('c07.col.injName', '注入项名称'), 'l')}${thSort('i', 'tok', tx('c07.col.tok', 'Token'))}</tr>`
        : `<tr>${thSort('i', 'scope', tx('c07.col.scope', '作用域'), 'l')}${thSort('i', 'name', tx('c07.col.injName', '注入项名称'), 'l')}${thSort('i', 'step', tx('c07.col.step', '步骤'))}${thSort('i', 'tok', tx('c07.col.tok', 'Token'))}</tr>`;
      let body = '';
      if (!rows.length) body = `<tr class="none"><td colspan="${nar ? 3 : 4}">当前筛选无命中注入项</td></tr>`;
      else rows.forEach(x => {
        const keyId = x.itemId || `idx_${x.idx}`;
        const open = state.pv === keyId;
        const tk = (x.isEstimated || D.est ? '~' : '') + kTok(x.tokens);
        const stp = x.stepIndex === 0 ? '开场' : 'S' + x.stepIndex;
        const scCls = ['user', 'workspace', 'mcp', 'event'].includes(x.scope) ? `s-${x.scope}` : 's-user';
        const nmCell = `<td class="l nm" title="${esc(x.name)}">${x.itemId ? C07_ICO.file : `<i class="cdot" style="--c:${c07Cvar(x.category)}"></i>`}${esc(x.name)}</td>`;
        if (nar) body += `<tr class="r fsp-inj-clickable${open ? ' open sel' : ''}" tabindex="0" data-iidx="${x.idx}" data-inj="${esc(keyId)}" aria-expanded="${open ? 'true' : 'false'}" aria-selected="${open ? 'true' : 'false'}"><td class="l"><span class="fsp-inj-scope ${scCls}">${esc(x.scope)}</span></td>${nmCell}<td class="c-v">${tk}</td></tr>`;
        else body += `<tr class="r fsp-inj-clickable${open ? ' open sel' : ''}" tabindex="0" data-iidx="${x.idx}" data-inj="${esc(keyId)}" aria-expanded="${open ? 'true' : 'false'}" aria-selected="${open ? 'true' : 'false'}"><td class="l"><span class="fsp-inj-scope ${scCls}">${esc(x.scope)}</span></td>${nmCell}<td>${stp}</td><td class="c-v">${tk}</td></tr>`;
        if (open) body += `<tr class="pv-row"><td colspan="${nar ? 3 : 4}">${pvBoxHTML(x)}</td></tr>`;
      });
      return `<table class="fsp-tbl" data-fsp-tbl="src_i">${cols}<thead>${hd}</thead><tbody>${body}</tbody></table>`;
    }

    function drawTreemapView(cv, t, w, h) {
      const D = state.D, P = c07PaletteOf(el, state.theme, state.sharedCss);
      const tall = t === 'FS' || (t === 'XL' && h >= 440);
      const nar = t === 'C' || t === 'S';
      const H = tall ? 182 : (t === 'XL' ? 138 : (t === 'M' || t === 'L' ? 116 : 84));
      if (!state.sharedCss || cv.style.height !== (H + 'px')) cv.style.height = H + 'px';
      let W;
      if (state.sharedCss && cv._fspCssW > 0) {
        W = cv._fspCssW;
      } else {
        W = Math.max(140, Math.round(cv.clientWidth || (w - 22)));
        cv._fspCssW = W;
      }
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const PW = Math.round(W * dpr), PH = Math.round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) {
        cv.width = PW;
        cv.height = PH;
      }
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, PW, PH);

      const padX = 2, pw = Math.max(60, W - padX * 2);
      const capTextH = nar ? 11 : 13;
      const railY = capTextH + 2, railH = 6;
      const tmY = railY + railH + 5, tmH = Math.max(36, H - tmY - 2);
      const grpHdrH = nar ? 14 : 17;
      const view = resolveTreemapView();
      const groups = [], rects = [];
      let totalRenderedSubBoxes = 0;
      let aggregatedBuckets = 0;
      let minBoxAreaPx = Infinity;

      const buildNestedCats = (catItems, bx, by, bw0, bh0) => {
        const catNodes = catItems.filter(it => it.val > 0).map(it => {
          const entries = D.catEntries[it.key] || [];
          return {
            uid: `cat_${it.key}`, drillType: 'cat', group: it.res ? 'res' : 'dyn', res: it.res,
            cat: it.key, name: it.nm, short: it.sh, tokens: it.val,
            childCount: entries.length, rawChildren: entries
          };
        });
        const laid = squarifyLayout(catNodes, bx, by, bw0, bh0, 1);
        laid.forEach(cb => {
          const hdrH = cb.h >= 34 ? (tall ? 16 : 15) : (cb.h >= 22 ? 13 : 0);
          cb.hdrH = hdrH;
          const padIn = 2;
          const ix = cb.x + padIn, iy = cb.y + hdrH + (hdrH ? 1 : padIn);
          const iw = cb.w - padIn * 2, ih = cb.h - hdrH - (hdrH ? 3 : padIn * 2);
          if (iw >= 32 && ih >= 22 && cb.rawChildren.length) {
            const compacted = compactTreemapEntries(cb.rawChildren, iw, ih, cb.cat, {
              minAreaPx: 980,
              maxVisible: Math.min(7, Math.max(2, Math.floor((iw * ih) / 1450))),
              tx,
              depthTag: `r_${cb.cat}`
            });
            cb.children = squarifyLayout(compacted, ix, iy, iw, ih, 0.8).map(ch => ({ ...ch, parentCat: cb.cat }));
            cb.children.forEach(ch => {
              totalRenderedSubBoxes++;
              if (ch.isAggBucket) aggregatedBuckets++;
              minBoxAreaPx = Math.min(minBoxAreaPx, ch.w * ch.h);
            });
          } else {
            cb.children = [];
            minBoxAreaPx = Math.min(minBoxAreaPx, cb.w * cb.h);
          }
        });
        return laid;
      };

      if (D.used > 0) {
        if (view.mode === 'root') {
          const gap = pw >= 360 ? 6 : 4, innerW = pw - gap;
          const rawResRatio = D.residentTokens / Math.max(1, D.used);
          const minW = Math.min(Math.round(innerW * 0.42), pw >= 500 ? 110 : 72);
          const resW = clamp(Math.round(innerW * rawResRatio), minW, innerW - minW);
          const dynW = innerW - resW;
          const gRes = { key: 'res', title: tx('c07.resident', '常驻底座'), tokens: D.residentTokens, pctUsed: rawResRatio * 100, x: padX, y: tmY, w: resW, h: tmH, hdrRect: { x: padX, y: tmY, w: resW, h: grpHdrH }, bx: padX + 3, by: tmY + grpHdrH, bw: Math.max(4, resW - 6), bh: Math.max(4, tmH - grpHdrH - 3) };
          const gDyn = { key: 'dyn', title: tx('c07.dynamicGrow', '动态增长'), tokens: D.dynamicTokens, pctUsed: (1 - rawResRatio) * 100, x: padX + resW + gap, y: tmY, w: dynW, h: tmH, hdrRect: { x: padX + resW + gap, y: tmY, w: dynW, h: grpHdrH }, bx: padX + resW + gap + 3, by: tmY + grpHdrH, bw: Math.max(4, dynW - 6), bh: Math.max(4, tmH - grpHdrH - 3) };
          groups.push(gRes, gDyn);
          rects.push(
            ...buildNestedCats(D.items.filter(x => x.res), gRes.bx, gRes.by, gRes.bw, gRes.bh),
            ...buildNestedCats(D.items.filter(x => !x.res), gDyn.bx, gDyn.by, gDyn.bw, gDyn.bh)
          );
        } else if (view.mode === 'group') {
          const isRes = view.isRes, tot = isRes ? D.residentTokens : D.dynamicTokens;
          const grp = { key: view.groupKey, title: isRes ? tx('c07.resident', '常驻底座') : tx('c07.dynamicGrow', '动态增长'), tokens: tot, pctUsed: tot / Math.max(1, D.used) * 100, x: padX, y: tmY, w: pw, h: tmH, bx: padX + 3, by: tmY + grpHdrH, bw: Math.max(4, pw - 6), bh: Math.max(4, tmH - grpHdrH - 3) };
          groups.push(grp);
          rects.push(...buildNestedCats(D.items.filter(x => x.res === isRes), grp.bx, grp.by, grp.bw, grp.bh));
        } else if (view.mode === 'cat' || view.mode === 'agg') {
          const rawList = view.mode === 'cat' ? (D.catEntries[view.catKey] || []) : (view.members || []);
          let compacted = compactTreemapEntries(rawList, pw, tmH, view.catKey, {
            minAreaPx: 2600,
            minShare: 0.032,
            maxVisible: 8,
            tx,
            depthTag: `d${view.depth}`
          });
          let laid = squarifyLayout(compacted, padX, tmY, pw, tmH, 1.5);
          const tinySingles = laid.filter(b => !b.isAggBucket && (b.w < 76 || b.h < 40));
          if (tinySingles.length > 0 && compacted.length > 2) {
            const tinyUids = new Set(tinySingles.map(b => b.uid));
            const keepItems = compacted.filter(x => !x.isAggBucket && !tinyUids.has(x.uid));
            const existingAgg = compacted.find(x => x.isAggBucket);
            const mergedRest = (existingAgg ? existingAgg.members : []).concat(compacted.filter(x => tinyUids.has(x.uid)));
            if (mergedRest.length) {
              const catShort = tx(`c07.catShort.${view.catKey}`, view.catKey);
              const aggName = tx('c07.otherBucket', `其余${catShort} (+${mergedRest.length})`, { cat: catShort, n: mergedRest.length });
              keepItems.push({
                uid: `agg_${view.catKey}_d${view.depth}_${mergedRest.length}`,
                isAggBucket: true, drillType: 'agg',
                group: C07_CAT_MAP[view.catKey] && C07_CAT_MAP[view.catKey].res ? 'res' : 'dyn',
                cat: view.catKey, name: aggName, short: aggName,
                tokens: sumArr(mergedRest.map(x => x.tokens)), members: mergedRest, childCount: mergedRest.length,
                sub: `${mergedRest.length} 项细碎条目已聚合 · 点击继续下钻`
              });
              laid = squarifyLayout(keepItems, padX, tmY, pw, tmH, 1.5);
            }
          }
          laid.forEach(eb => {
            eb.drillType = eb.isAggBucket ? 'agg' : 'item';
            eb.hdrH = 0;
            eb.children = [];
            totalRenderedSubBoxes++;
            if (eb.isAggBucket) aggregatedBuckets++;
            minBoxAreaPx = Math.min(minBoxAreaPx, eb.w * eb.h);
          });
          rects.push(...laid);
        } else if (view.mode === 'item' && view.entry) {
          const subs = (view.entry.subBlocks || []).map(sb => ({ ...sb, drillType: 'leaf' }));
          const laid = squarifyLayout(subs, padX, tmY, pw, tmH, 2);
          laid.forEach(lb => { lb.hdrH = 0; lb.children = []; totalRenderedSubBoxes++; minBoxAreaPx = Math.min(minBoxAreaPx, lb.w * lb.h); });
          rects.push(...laid);
        }
      }

      const G = { kind: 'treemap', view, cv, W, H, dpr, padX, pw, capTextH, railY, railH, tmY, tmH, grpHdrH, groups, rects, pal: P, labelBoxes: [] };
      cv._geo = G;
      cv._treemapStats = { totalRenderedSubBoxes, aggregatedBuckets, minBoxAreaPx: Number.isFinite(minBoxAreaPx) ? Math.round(minBoxAreaPx) : 0, depth: view.depth };
      state.mg = G;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const leftTok = Math.max(0, (D.threshK - D.usedK) * 1000);
      const usedPct = D.used ? (D.used / D.limit * 100).toFixed(1) : '0.0';
      ctx.font = `400 ${capTextH >= 13 ? 10 : 9.5}px ${P.bodyFont}`;
      const leftCap = pw >= 420
        ? `${tx('c07.used', '已用')} ${ap()}${kTok(D.used)} / ${limLab()} (${usedPct}%) · ${tx('c07.freeSpace', '剩余可用')} ${kTok(Math.max(0, D.limit - D.used))}`
        : `${tx('c07.used', '已用')} ${ap()}${kTok(D.used)} / ${limLab()} (${usedPct}%)`;
      const rightCap = `${tx('c07.toCompact', '距压缩线')} ${kTok(leftTok)} (97%)`;
      drawTrackedText(ctx, G, leftCap, padX, capTextH / 2, 'left', 10, P.t2, { x: 0, y: 0, w: W, h: capTextH + 2 });
      drawTrackedText(ctx, G, rightCap, padX + pw, capTextH / 2, 'right', 10, leftTok < 40000 && D.used > 0 ? P.warn : P.t3, { x: 0, y: 0, w: W, h: capTextH + 2 });

      rrect(ctx, padX, railY, pw, railH, 3);
      ctx.fillStyle = P.free;
      ctx.fill();
      if (D.used > 0) {
        let cx = padX;
        D.items.forEach(it => {
          const sw = pw * (it.val / D.limit);
          if (sw < 0.5) return;
          ctx.fillStyle = P.catCol[it.key];
          ctx.fillRect(cx, railY, Math.max(1, sw - 0.6), railH);
          cx += sw;
        });
      }
      const thX = Math.round(padX + pw * (D.threshK / D.limitK)) + 0.5;
      ctx.strokeStyle = P.bad;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(thX, railY - 1);
      ctx.lineTo(thX, railY + railH + 1);
      ctx.stroke();

      if (!D.used) {
        rrect(ctx, padX, tmY, pw, tmH, 6);
        ctx.fillStyle = P.free;
        ctx.fill();
        fillHatch(ctx, padX, tmY, pw, tmH, P.hatch, 9);
        ctx.font = `400 11px ${P.bodyFont}`;
        drawTrackedText(ctx, G, `${tx('c07.empty', '暂无上下文占用数据')} · ${limLab()}`, padX + pw / 2, tmY + tmH / 2, 'center', 11, P.t3);
        ctx.restore();
        return;
      }

      groups.forEach(g => {
        rrect(ctx, g.x + 0.5, g.y + 0.5, g.w - 1, g.h - 1, 6);
        ctx.fillStyle = g.key === 'res' ? P.grpResBg : P.grpDynBg;
        ctx.fill();
        ctx.strokeStyle = P.line2;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.font = `450 ${grpHdrH >= 17 ? 10 : 9.5}px ${P.bodyFont}`;
        const fit = fitCandidates(ctx, [`${g.title} · ${ap()}${kTok(g.tokens)} (${g.pctUsed.toFixed(1)}%)`, `${g.title} ${ap()}${kTok(g.tokens)}`, `${ap()}${kTok(g.tokens)}`], g.w - 14);
        if (fit) drawTrackedText(ctx, G, fit.text, g.x + 6, g.y + grpHdrH / 2 + 0.5, 'left', 10, P.t2, { x: g.x + 2, y: g.y, w: g.w - 4, h: grpHdrH });
      });

      const activeCat = state.f && state.f.k === 'cat' ? state.f.v : null;
      const scopeDenom = Math.max(1, view.scopeTokens || D.used);
      const innerBorder = P.isLight ? 'rgba(17,19,28,0.14)' : 'rgba(255,255,255,0.13)';
      const innerHi = P.isLight ? 'rgba(255,255,255,0.48)' : 'rgba(255,255,255,0.065)';

      rects.forEach(b => {
        const dim = activeCat && view.mode === 'root' && b.cat !== activeCat;
        ctx.save();
        ctx.globalAlpha = dim ? 0.25 : 1;
        fillCushionSurface(ctx, P, b.x + 0.5, b.y + 0.5, Math.max(1, b.w - 1), Math.max(1, b.h - 1), P.catTint[b.cat], 4, 1);
        ctx.strokeStyle = activeCat === b.cat ? P.ink : P.catBorder[b.cat];
        ctx.lineWidth = activeCat === b.cat ? 1.3 : 1;
        rrect(ctx, b.x + 0.5, b.y + 0.5, Math.max(1, b.w - 1), Math.max(1, b.h - 1), 4);
        ctx.stroke();
        if (b.h >= 12 && b.w >= 6) {
          ctx.fillStyle = P.catCol[b.cat];
          ctx.fillRect(b.x + 1.5, b.y + 1, Math.max(0, b.w - 3), 2);
        }

        const tkTxt = `${ap()}${kTok(b.tokens)}`;
        const pctScope = (b.tokens / scopeDenom * 100).toFixed(1);

        if (b.children && b.children.length > 0 && b.hdrH > 0) {
          const hdrClip = { x: b.x + 2, y: b.y + 1, w: Math.max(0, b.w - 4), h: b.hdrH };
          if (b.w >= 42) {
            const fpx = b.hdrH >= 16 ? 10 : 9.5;
            ctx.font = `450 ${fpx}px ${P.bodyFont}`;
            const fit = fitCandidates(ctx, [`${b.name} ${tkTxt} (${pctScope}%)`, `${b.name} ${tkTxt}`, `${b.short} ${tkTxt}`, b.short], b.w - 14) || ellipsize(ctx, `${b.short} ${tkTxt}`, b.w - 12);
            if (fit) drawTrackedText(ctx, G, fit.text, b.x + 5, b.y + b.hdrH / 2 + 1, 'left', fpx, P.t1, hdrClip);
          }
          b.children.forEach(ch => {
            if (ch.w < 4 || ch.h < 4) return;
            fillCushionSurface(ctx, P, ch.x, ch.y, ch.w, ch.h, P.catSubTint[b.cat], 2.5, 1.12);
            rrect(ctx, ch.x + 0.5, ch.y + 0.5, Math.max(1, ch.w - 1), Math.max(1, ch.h - 1), 2.5);
            ctx.strokeStyle = ch.isAggBucket ? hexRgba(P.catCol[b.cat], 0.55) : innerBorder;
            ctx.lineWidth = ch.isAggBucket ? 1 : 0.85;
            if (ch.isAggBucket) ctx.setLineDash([3, 2]);
            ctx.stroke();
            ctx.setLineDash([]);
            if (ch.w >= 8 && ch.h >= 6) {
              ctx.fillStyle = innerHi;
              ctx.fillRect(ch.x + 1, ch.y + 1, ch.w - 2, 1);
            }
            const chClip = { x: ch.x + 2, y: ch.y + 1, w: Math.max(0, ch.w - 4), h: Math.max(0, ch.h - 2) };
            const chTk = `${ap()}${kTok(ch.tokens)}`;
            if (ch.w >= 54 && ch.h >= 27) {
              ctx.font = `450 9px ${P.bodyFont}`;
              const nmFit = fitCandidates(ctx, [ch.short, ch.name], ch.w - 7) || ellipsize(ctx, ch.short, ch.w - 7);
              if (nmFit) drawTrackedText(ctx, G, nmFit.text, ch.x + 3.5, ch.y + 8.5, 'left', 9, P.t1, chClip);
              ctx.font = `400 8.5px ${P.bodyFont}`;
              const tkFit = fitCandidates(ctx, [chTk], ch.w - 7);
              if (tkFit) drawTrackedText(ctx, G, tkFit.text, ch.x + 3.5, ch.y + 19.5, 'left', 8.5, P.t2, chClip);
            } else if (ch.w >= 34 && ch.h >= 13) {
              ctx.font = `400 8.5px ${P.bodyFont}`;
              const oneFit = fitCandidates(ctx, [`${ch.short} ${chTk}`, ch.short, chTk], ch.w - 6) || ellipsize(ctx, ch.short, ch.w - 6);
              if (oneFit) drawTrackedText(ctx, G, oneFit.text, ch.x + 3, ch.y + ch.h / 2 + 0.5, 'left', 8.5, P.t2, chClip);
            }
          });
        } else {
          const clipB = { x: b.x + 2, y: b.y + 2, w: Math.max(0, b.w - 4), h: Math.max(0, b.h - 4) };
          if (b.w >= 86 && b.h >= 40) {
            ctx.fillStyle = P.catCol[b.cat];
            ctx.fillRect(b.x + 7, b.y + 11, 6, 6);
            ctx.font = `450 10.5px ${P.bodyFont}`;
            const nmFit = fitCandidates(ctx, [b.name, b.short], b.w - 22) || ellipsize(ctx, b.name, b.w - 22);
            if (nmFit) drawTrackedText(ctx, G, nmFit.text, b.x + 16, b.y + 14, 'left', 10.5, P.t1, clipB);
            ctx.font = `450 10px ${P.bodyFont}`;
            const subFit = fitCandidates(ctx, [`${tkTxt} · ${pctScope}%`, tkTxt], b.w - 14);
            if (subFit) drawTrackedText(ctx, G, subFit.text, b.x + 7, b.y + 28, 'left', 10, P.t2, clipB);
          } else if (b.w >= 44 && b.h >= 24) {
            ctx.font = `450 9.5px ${P.bodyFont}`;
            const nmFit = fitCandidates(ctx, [b.short, b.name], b.w - 9) || ellipsize(ctx, b.short, b.w - 9);
            if (nmFit) drawTrackedText(ctx, G, nmFit.text, b.x + 4, b.y + 10, 'left', 9.5, P.t1, clipB);
            ctx.font = `400 9px ${P.bodyFont}`;
            const tkFit = fitCandidates(ctx, [tkTxt], b.w - 9);
            if (tkFit) drawTrackedText(ctx, G, tkFit.text, b.x + 4, b.y + 21, 'left', 9, P.t2, clipB);
          } else if (b.w >= 30 && b.h >= 14) {
            ctx.font = `450 9px ${P.bodyFont}`;
            const fit = fitCandidates(ctx, [`${b.short} ${tkTxt}`, b.short, tkTxt], b.w - 6) || ellipsize(ctx, b.short, b.w - 6);
            if (fit) drawTrackedText(ctx, G, fit.text, b.x + 3, b.y + b.h / 2 + 0.5, 'left', 9, P.t1, clipB);
          }
        }
        ctx.restore();
      });

      if (state.hov && state.hov.kind === 'treemap' && state.hov.block) {
        const hb = state.hov.block;
        ctx.strokeStyle = P.ink;
        ctx.lineWidth = 1.4;
        rrect(ctx, hb.x - 0.5, hb.y - 0.5, hb.w + 1, hb.h + 1, 4);
        ctx.stroke();
      }
      ctx.restore();
      attachMemCanvasMeta(cv, padX, tmY, pw, tmH);
    }

    function drawFlameView(cv, t, w, h) {
      const D = state.D, P = c07PaletteOf(el, state.theme, state.sharedCss);
      const tall = t === 'FS' || (t === 'XL' && h >= 440);
      const nar = t === 'C' || t === 'S';
      const H = tall ? 148 : (t === 'XL' ? 116 : (t === 'M' || t === 'L' ? 100 : 76));
      if (!state.sharedCss || cv.style.height !== (H + 'px')) cv.style.height = H + 'px';
      let W;
      if (state.sharedCss && cv._fspCssW > 0) W = cv._fspCssW;
      else { W = Math.max(120, Math.round(cv.clientWidth || (w - 22))); cv._fspCssW = W; }
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const PW = Math.round(W * dpr), PH = Math.round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const ctx = cv.getContext('2d'); if (!ctx) return;

      const padX = 2, pw = Math.max(60, W - padX * 2);
      const axisH = nar ? 0 : (tall ? 17 : 15);
      const l1Y = axisH + 2, l1H = tall ? 26 : 21;
      const connH = tall ? 10 : 7, l2Y = l1Y + l1H + connH, l2H = tall ? 32 : 25;
      const l3Y = l2Y + l2H + 4, l3H = Math.max(18, H - l3Y - 3);
      const threshX = padX + pw * (D.threshK / D.limitK);
      const l2Blocks = [], l3Blocks = [];
      const G = { kind: 'flame', cv, W, H, padX, pw, l2Blocks, l3Blocks, labelBoxes: [] };
      cv._geo = G; state.mg = G;

      ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      if (axisH > 0) {
        ctx.font = `400 10px ${P.bodyFont}`;
        const ticks = D.limitK <= 240 ? [0, 50, 100, 150] : [0, 200, 400, 600];
        ticks.forEach((tk, idx) => drawTrackedText(ctx, G, kInt(tk), padX + (tk / D.limitK) * pw, axisH / 2 + 0.5, idx === 0 ? 'left' : 'center', 10, P.t3, { x: 0, y: 0, w: W, h: axisH }));
        drawTrackedText(ctx, G, `${kInt(D.threshK)} ${tx('c07.compactLine', '压缩线 (97%)')}`, Math.min(W - 2, threshX - 3), axisH / 2 + 0.5, 'right', 10, P.bad, { x: 0, y: 0, w: W, h: axisH });
      }
      if (!D.used) {
        rrect(ctx, padX, l1Y, pw, H - l1Y - 4, 5); ctx.fillStyle = P.free; ctx.fill();
        fillHatch(ctx, padX, l1Y, pw, H - l1Y - 4, P.hatch, 9);
        ctx.restore(); return;
      }
      const resW = Math.max(4, Math.round(pw * (D.residentTokens / D.limit)));
      const dynW = Math.max(4, Math.round(pw * (D.dynamicTokens / D.limit)));
      const usedW = Math.min(pw, resW + dynW), freeW = Math.max(0, pw - usedW);
      rrect(ctx, padX + 0.5, l1Y + 0.5, Math.max(2, resW - 1), l1H - 1, 4); ctx.fillStyle = P.barResFill; ctx.fill(); ctx.strokeStyle = P.line2; ctx.stroke();
      ctx.fillStyle = P.t2; ctx.fillRect(padX + 1, l1Y + 4, 2, Math.max(2, l1H - 8));
      ctx.font = `450 10px ${P.bodyFont}`;
      const rFit = fitCandidates(ctx, [`${tx('c07.resident', '常驻底座')} ${ap()}${kTok(D.residentTokens)}`, `${ap()}${kTok(D.residentTokens)}`], resW - 12);
      if (rFit) drawTrackedText(ctx, G, rFit.text, padX + 7, l1Y + l1H / 2 + 0.5, 'left', 10, P.t1);

      rrect(ctx, padX + resW + 1.5, l1Y + 0.5, Math.max(2, dynW - 2), l1H - 1, 4); ctx.fillStyle = P.barDynFill; ctx.fill(); ctx.strokeStyle = P.line2; ctx.stroke();
      const dFit = fitCandidates(ctx, [`${tx('c07.dynamic', '动态会话')} ${ap()}${kTok(D.dynamicTokens)}`, `${ap()}${kTok(D.dynamicTokens)}`], dynW - 10);
      if (dFit) drawTrackedText(ctx, G, dFit.text, padX + resW + 6, l1Y + l1H / 2 + 0.5, 'left', 10, P.t1);

      if (freeW >= 4) {
        rrect(ctx, padX + usedW + 1.5, l1Y + 0.5, Math.max(1, freeW - 2), l1H - 1, 4); ctx.fillStyle = P.free; ctx.fill();
        fillHatch(ctx, padX + usedW + 2, l1Y + 1, Math.max(0, freeW - 3), l1H - 2, P.hatch, 8);
        ctx.strokeStyle = P.line; ctx.stroke();
        const leftStr = kTok(Math.max(0, (D.threshK - D.usedK) * 1000));
        const fFit = fitCandidates(ctx, [`${tx('c07.freeSpace', '剩余可用')} ${kTok(Math.max(0, D.limit - D.used))} (${tx('c07.toCompact', '距压缩线')} ${leftStr})`, `${tx('c07.freeSpace', '剩余可用')} ${kTok(Math.max(0, D.limit - D.used))}`], Math.min(freeW - 10, threshX - padX - usedW - 10));
        if (fFit) drawTrackedText(ctx, G, fFit.text, padX + usedW + 7, l1Y + l1H / 2 + 0.5, 'left', 10, P.t2);
      }
      ctx.save(); ctx.strokeStyle = P.bad; ctx.setLineDash([3, 2]); ctx.lineWidth = 1.25; ctx.beginPath(); ctx.moveTo(Math.round(threshX) + 0.5, l1Y - 1); ctx.lineTo(Math.round(threshX) + 0.5, l1Y + l1H + 1); ctx.stroke(); ctx.restore();

      const gGap = 5, usableW = pw - gGap;
      const rTotW = Math.max(24, Math.round(usableW * (D.residentTokens / Math.max(1, D.used))));
      const dTotW = Math.max(24, usableW - rTotW);
      const layGrp = (arr, sx, tw) => {
        const tv = Math.max(1, sumArr(arr.map(x => x.val)));
        let cx = sx;
        arr.forEach((it, idx) => {
          const bw = idx === arr.length - 1 ? Math.max(2, sx + tw - cx) : Math.max(2, Math.round(tw * it.val / tv));
          l2Blocks.push({ layer: 2, cat: it.key, name: it.nm, sh: it.sh, tokens: it.val, x: cx, y: l2Y, w: Math.max(2, bw - (idx === arr.length - 1 ? 0 : 2)), h: l2H });
          cx += bw;
        });
      };
      layGrp(D.items.filter(x => x.res), padX, rTotW);
      layGrp(D.items.filter(x => !x.res), padX + rTotW + gGap, dTotW);

      const activeCat = state.f && state.f.k === 'cat' ? state.f.v : null;
      l2Blocks.forEach(b => {
        ctx.save(); ctx.globalAlpha = activeCat && b.cat !== activeCat ? 0.25 : 1;
        rrect(ctx, b.x + 0.5, b.y + 0.5, Math.max(1, b.w - 1), Math.max(1, b.h - 1), 4);
        ctx.fillStyle = P.catTint[b.cat]; ctx.fill();
        ctx.strokeStyle = activeCat === b.cat ? P.ink : P.catBorder[b.cat]; ctx.stroke();
        ctx.fillStyle = P.catCol[b.cat]; ctx.fillRect(b.x + 1, b.y + 1, Math.max(0, b.w - 2), 2.5);
        ctx.font = `450 10px ${P.bodyFont}`;
        const fit = fitCandidates(ctx, [`${b.name} ${ap()}${kTok(b.tokens)}`, `${b.sh} ${ap()}${kTok(b.tokens)}`, `${ap()}${kTok(b.tokens)}`], b.w - 8);
        if (fit) drawTrackedText(ctx, G, fit.text, b.x + b.w / 2, b.y + b.h / 2 + 1.5, 'center', 10, P.t1, b);
        ctx.restore();
      });

      const src3 = activeCat ? (D.catEntries[activeCat] || []).slice(0, 12) : D.flameTop;
      const tot3 = Math.max(1, sumArr(src3.map(x => x.tokens)));
      let cx3 = padX;
      src3.forEach((it, idx) => {
        const bw = idx === src3.length - 1 ? Math.max(2, padX + pw - cx3) : Math.max(2, Math.round(pw * it.tokens / tot3));
        const b = { layer: 3, cat: it.cat, name: it.name, short: it.short, tokens: it.tokens, itemId: it.itemId, x: cx3, y: l3Y, w: Math.max(2, bw - (idx === src3.length - 1 ? 0 : 2)), h: l3H };
        l3Blocks.push(b);
        cx3 += bw;
        ctx.save();
        rrect(ctx, b.x + 0.5, b.y + 0.5, Math.max(1, b.w - 1), Math.max(1, b.h - 1), 3.5);
        ctx.fillStyle = P.catSubTint[b.cat]; ctx.fill(); ctx.strokeStyle = P.line2; ctx.stroke();
        ctx.fillStyle = P.catCol[b.cat]; ctx.fillRect(b.x + 1, b.y + 3, 2, Math.max(2, b.h - 6));
        ctx.font = `450 9.5px ${P.bodyFont}`;
        const fit = fitCandidates(ctx, [`${b.short} ${ap()}${kTok(b.tokens)}`, b.short], b.w - 9) || ellipsize(ctx, b.short, b.w - 9);
        if (fit) drawTrackedText(ctx, G, fit.text, b.x + 6, b.y + b.h / 2 + 0.5, 'left', 9.5, P.t1, b);
        ctx.restore();
      });
      ctx.restore();
    }

    function drawSankeyView(cv, t, w, h) {
      const D = state.D, P = c07PaletteOf(el, state.theme, state.sharedCss);
      const tall = t === 'FS' || (t === 'XL' && h >= 440);
      const H = tall ? 156 : (t === 'XL' ? 126 : 108);
      if (!state.sharedCss || cv.style.height !== (H + 'px')) cv.style.height = H + 'px';
      let W;
      if (state.sharedCss && cv._fspCssW > 0) W = cv._fspCssW;
      else { W = Math.max(160, Math.round(cv.clientWidth || (w - 22))); cv._fspCssW = W; }
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const PW = Math.round(W * dpr), PH = Math.round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const ctx = cv.getContext('2d'); if (!ctx) return;
      const G = { kind: 'sankey', cv, W, H, rightNodes: [], labelBoxes: [] };
      cv._geo = G; state.mg = G;

      ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      if (!D.used) { ctx.restore(); return; }
      const py0 = 18, py1 = H - 4, ph = Math.max(36, py1 - py0);
      const sideW = W >= 600 ? Math.min(180, Math.round(W * 0.22)) : Math.min(96, Math.round(W * 0.24));
      const nodeW = 6, midW = W >= 600 ? 116 : 76;
      const lx = sideW + 4, mx = Math.round((W - midW) / 2), rx = W - sideW - 4 - nodeW;
      ctx.font = `400 10px ${P.bodyFont}`;
      drawTrackedText(ctx, G, '注入来源', 2, 9, 'left', 10, P.t3);
      drawTrackedText(ctx, G, '底座 / 动态', mx + midW / 2, 9, 'center', 10, P.t3);
      drawTrackedText(ctx, G, '8 类计量', W - 2, 9, 'right', 10, P.t3);

      const resMidH = Math.max(14, Math.round((ph - 6) * (D.residentTokens / Math.max(1, D.used))));
      const dynMidH = Math.max(14, ph - 6 - resMidH);
      const mRes = { x: mx, y: py0, w: midW, h: resMidH, tokens: D.residentTokens };
      const mDyn = { x: mx, y: py0 + resMidH + 6, w: midW, h: dynMidH, tokens: D.dynamicTokens };

      let cyL = py0;
      const leftNodes = D.sankeySources.map((s, i) => {
        if (i > 0 && D.sankeySources[i - 1].group !== s.group) cyL += 5;
        const nh = Math.max(5, Math.round((ph - 20) * (s.tokens / Math.max(1, D.used))));
        const nd = { ...s, x: lx, y: cyL, w: nodeW, h: nh };
        cyL += nh + 3;
        return nd;
      });
      let cyR = py0;
      const activeCats = D.items.filter(it => it.val > 0);
      const rightNodes = activeCats.map((it, i) => {
        if (i > 0 && activeCats[i - 1].res !== it.res) cyR += 5;
        const nh = Math.max(4, Math.round((ph - 24) * (it.val / Math.max(1, D.used))));
        const nd = { cat: it.key, name: it.nm, sh: it.sh, group: it.res ? 'res' : 'dyn', tokens: it.val, x: rx, y: cyR, w: nodeW, h: nh };
        cyR += nh + 2.5;
        return nd;
      });
      G.rightNodes = rightNodes;

      const drawBand = (x0, y0a, y0b, x1, y1a, y1b, col) => {
        const cpx = (x0 + x1) / 2;
        ctx.beginPath(); ctx.moveTo(x0, y0a); ctx.bezierCurveTo(cpx, y0a, cpx, y1a, x1, y1a);
        ctx.lineTo(x1, y1b); ctx.bezierCurveTo(cpx, y1b, cpx, y0b, x0, y0b); ctx.closePath();
        ctx.fillStyle = hexRgba(col, P.isLight ? 0.22 : 0.27); ctx.fill();
      };
      const inCur = { res: mRes.y, dyn: mDyn.y };
      leftNodes.forEach(ln => {
        const tgt = ln.group === 'res' ? mRes : mDyn;
        const bh = tgt.h * (ln.tokens / Math.max(1, tgt.tokens));
        drawBand(ln.x + ln.w, ln.y, ln.y + ln.h, tgt.x, inCur[ln.group], inCur[ln.group] + bh, P.catCol[ln.colorCat]);
        inCur[ln.group] += bh;
      });
      const outCur = { res: mRes.y, dyn: mDyn.y };
      rightNodes.forEach(rn => {
        const src = rn.group === 'res' ? mRes : mDyn;
        const bh = src.h * (rn.tokens / Math.max(1, src.tokens));
        drawBand(src.x + src.w, outCur[rn.group], outCur[rn.group] + bh, rn.x, rn.y, rn.y + rn.h, P.catCol[rn.cat]);
        outCur[rn.group] += bh;
      });

      [mRes, mDyn].forEach((mn, idx) => {
        rrect(ctx, mn.x + 0.5, mn.y + 0.5, mn.w - 1, mn.h - 1, 5);
        ctx.fillStyle = idx === 0 ? P.barResFill : P.barDynFill; ctx.fill(); ctx.strokeStyle = P.line2; ctx.stroke();
        ctx.font = `450 9.5px ${P.bodyFont}`;
        drawTrackedText(ctx, G, `${idx === 0 ? tx('c07.resident', '常驻底座') : tx('c07.dynamic', '动态会话')} ${ap()}${kTok(mn.tokens)}`, mn.x + mn.w / 2, mn.y + mn.h / 2, 'center', 9.5, P.t1, mn);
      });
      const lYs = relaxLabelY(leftNodes.map(n => n.y + n.h / 2), py0 + 6, py1 - 6, 15);
      leftNodes.forEach((ln, idx) => {
        rrect(ctx, ln.x, ln.y, ln.w, ln.h, 2); ctx.fillStyle = P.catCol[ln.colorCat]; ctx.fill();
        ctx.font = `400 9.5px ${P.bodyFont}`;
        const fit = fitCandidates(ctx, [`${ln.name} ${ap()}${kTok(ln.tokens)}`, `${ln.sh} ${ap()}${kTok(ln.tokens)}`], ln.x - 8);
        if (fit) drawTrackedText(ctx, G, fit.text, ln.x - 5, lYs[idx], 'right', 9.5, P.t2);
      });
      const rYs = relaxLabelY(rightNodes.map(n => n.y + n.h / 2), py0 + 6, py1 - 6, 12);
      rightNodes.forEach((rn, idx) => {
        rrect(ctx, rn.x, rn.y, rn.w, rn.h, 2); ctx.fillStyle = P.catCol[rn.cat]; ctx.fill();
        ctx.font = `400 9.5px ${P.bodyFont}`;
        const fit = fitCandidates(ctx, [`${rn.name} ${ap()}${kTok(rn.tokens)}`, `${rn.sh} ${ap()}${kTok(rn.tokens)}`], W - (rn.x + rn.w + 8));
        if (fit) drawTrackedText(ctx, G, fit.text, rn.x + rn.w + 5, rYs[idx], 'left', 9.5, P.t2);
      });
      ctx.restore();
    }

    function drawRadialView(cv, t, h) {
      const D = state.D, P = c07PaletteOf(el, state.theme, state.sharedCss);
      const tall = t === 'FS' || (t === 'XL' && h >= 440);
      const W = tall ? 154 : (t === 'XL' ? 128 : 104), H = tall ? 142 : (t === 'XL' ? 114 : 98);
      if (!state.sharedCss || cv.style.width !== (W + 'px')) cv.style.width = W + 'px';
      if (!state.sharedCss || cv.style.height !== (H + 'px')) cv.style.height = H + 'px';
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const PW = Math.round(W * dpr), PH = Math.round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const ctx = cv.getContext('2d'); if (!ctx) return;
      const cx = W / 2, cy = H / 2, maxR = Math.min(W, H) / 2 - 5;
      const outW = 3.5, rOut = maxR - outW / 2, inW = tall ? 14 : 11, rIn = rOut - outW / 2 - 6 - inW / 2;
      const G = { kind: 'radial', cv, W, H, cx, cy, rIn, inW, arcs: [], labelBoxes: [] };
      cv._geo = G; state.mg = G;

      ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const startA = -Math.PI / 2, fullA = Math.PI * 2;
      ctx.beginPath(); ctx.arc(cx, cy, rOut, 0, fullA); ctx.strokeStyle = P.free; ctx.lineWidth = outW; ctx.stroke();
      if (D.used > 0) {
        const resA = fullA * clamp(D.residentTokens / D.limit, 0, 1);
        const dynA = fullA * clamp(D.dynamicTokens / D.limit, 0, 1);
        ctx.beginPath(); ctx.arc(cx, cy, rOut, startA, startA + resA); ctx.strokeStyle = P.t2; ctx.lineWidth = outW; ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, rOut, startA + resA, startA + Math.min(fullA, resA + dynA)); ctx.strokeStyle = P.isLight ? 'rgba(28,29,34,0.34)' : 'rgba(236,236,239,0.42)'; ctx.lineWidth = outW; ctx.stroke();
      }
      const thA = startA + fullA * (D.threshK / D.limitK);
      ctx.strokeStyle = P.bad; ctx.lineWidth = 1.6; ctx.beginPath();
      ctx.moveTo(cx + Math.cos(thA) * (rOut - 4), cy + Math.sin(thA) * (rOut - 4));
      ctx.lineTo(cx + Math.cos(thA) * (rOut + 4), cy + Math.sin(thA) * (rOut + 4));
      ctx.stroke();

      const activeItems = D.items.filter(it => it.val > 0);
      let ang = startA + 0.03;
      const usableA = Math.max(0.5, fullA - activeItems.length * 0.03);
      const activeCat = state.f && state.f.k === 'cat' ? state.f.v : null;
      activeItems.forEach(it => {
        const sp = Math.max(0.03, usableA * (it.val / Math.max(1, D.used)));
        G.arcs.push({ cat: it.key, a0: ang, a1: ang + sp });
        ctx.save(); ctx.globalAlpha = activeCat && activeCat !== it.key ? 0.25 : 1;
        ctx.beginPath(); ctx.arc(cx, cy, rIn, ang, ang + sp); ctx.strokeStyle = P.catCol[it.key]; ctx.lineWidth = inW; ctx.stroke();
        ctx.restore();
        ang += sp + 0.03;
      });
      ctx.font = `450 ${tall ? 14 : 11.5}px ${P.bodyFont}`;
      drawTrackedText(ctx, G, `${ap()}${kTok(D.used)}`, cx, cy - 8, 'center', 13, P.t1);
      ctx.font = `400 9.5px ${P.bodyFont}`;
      drawTrackedText(ctx, G, `${(D.used / D.limit * 100).toFixed(1)}% / ${limLab()}`, cx, cy + 7, 'center', 9.5, P.t2);
      ctx.restore();
    }

    function render() {
      const { w, h } = getSize();
      const t = options.tier || tierOf(w, h);
      const D = state.D, B = D.ballast;
      applyTierAndThemeC(el, t, state.theme);
      el.dataset.tier = t;
      el.dataset.viz = state.viz;

      if (t === 'XS') {
        const badge = B.heavy ? `<span class="fsp-wa">${esc(tx('c07.heavyShort', `偏重 ${B.badgePct}%`, { pct: B.badgePct }))}</span>` : '';
        setCardHtmlKeepRzC(el, `<div class="fsp-sumb"><span class="ttl">${esc(tx('c07.title', '上下文解剖'))}</span><canvas class="fsp-mini" data-fsp-v="memmap"></canvas><div class="xs-m"><b>${ap()}${kTok(D.used)}</b><span>/ ${limLab()}</span><span>· ${esc(tx('c07.base', '底座'))} ${Math.round(B.su)}%</span></div>${badge}<span class="sp-f"></span><button type="button" class="ib" data-a="fs">${C07_ICO.ex}</button></div>`, 'context-inspector');
        const miniCv = el.querySelector('canvas[data-fsp-v="memmap"]');
        if (miniCv) attachMemCanvasMeta(miniCv, 0, 0, miniCv.clientWidth || 60, miniCv.clientHeight || 16);
        return;
      }

      let html = hdHTML(t);
      if (t === 'C' || t === 'S' || t === 'L') html += `<div class="viz-bar"><span class="viz-bar-lbl"><b>${esc(tx(`c07.viz.${state.viz}`, state.viz))}</b></span>${vizSwHTML(true)}</div>`;
      if ((t === 'L' || t === 'M' || t === 'XL' || t === 'FS') && D.used) html += catbarHTML(t);

      if (state.viz === 'bars') html += barsHTML(t);
      else if (state.viz === 'radial') html += radialHTML(t);
      else if (state.viz === 'treemap') html += `<div class="mm v-treemap">${treemapCrumbHTML(t)}<canvas data-fsp-v="memmap" data-proto-viz="treemap" tabindex="0"></canvas></div>`;
      else html += `<div class="mm v-${state.viz}"><canvas data-fsp-v="memmap" data-proto-viz="${state.viz}" tabindex="0"></canvas></div>`;

      if (t === 'L' || t === 'XL' || t === 'FS') {
        const left = Math.max(0, (D.threshK - D.usedK) * 1000);
        html += `<div class="mm-f"><span>${esc(tx('c07.used', '已用'))} <b>${ap()}${kTok(D.used)}</b> · ${(D.used / D.limit * 100).toFixed(1)}%</span><span><i class="fr"></i>${esc(tx('c07.freeSpace', '剩余可用'))} <b>${kTok(Math.max(0, D.limit - D.used))}</b></span><span><i class="th"></i>${esc(tx('c07.toCompact', '距压缩线'))} <b class="${left < 40000 ? 'wa' : ''}">${kTok(left)}</b></span><span class="hint">${esc(tx('c07.foot.treemap', '嵌套空间格 · 单击分类框下钻条目 · 拖拽 2D 选框批量汇总'))}</span></div>`;
      }

      if (!D.used) {
        html += `<div class="bd"><div class="emp"><b>${esc(tx('c07.empty', '暂无上下文占用数据'))}</b></div></div>`;
      } else {
        const gN = D.growth.filter(g => hitFor(state.f, g)).length;
        const iN = D.inj.filter(x => hitFor(state.f, x)).length;
        const gSub = state.f ? `命中 ${gN} / ${D.growth.length} 步` : `共 ${D.growth.length} 步`;
        const iSub = state.f ? `命中 ${iN} / ${D.inj.length} 项` : `共 ${D.inj.length} 项 · 点名称预览`;
        if (t === 'C' || t === 'S') {
          html += `<div class="bd"><div class="pane fsp-pane"><div class="tb">${state.tab === 'g' ? tblGrowthHTML(t) : tblInjHTML(t)}</div></div></div>`;
        } else if (t === 'L' || t === 'M') {
          html += `<div class="bd"><div class="pane fsp-pane"><div class="tb"><div class="sec">${esc(tx('c07.tbl.growth', '增长来源排行'))}<span>${gSub}</span></div>${tblGrowthHTML(t)}<div class="hr"></div><div class="sec">${esc(tx('c07.tbl.inj', '受控注入项'))}<span>${iSub}</span></div>${tblInjHTML(t)}</div></div></div>`;
        } else {
          html += `<div class="bd fsp-split3">
            <div class="pane fsp-pane cat3"><div class="phdr">${esc(tx('c07.tbl.cat', '8 分类汇总'))}<span>${esc(tx('c07.resident', '常驻底座'))} + ${esc(tx('c07.dynamic', '动态会话'))}</span></div><div class="tb">${tblCatHTML()}</div></div>
            <div class="pane fsp-pane g3"><div class="phdr">${esc(tx('c07.tbl.growth', '增长来源排行'))}<span>${gSub}</span></div><div class="tb">${tblGrowthHTML(t)}</div></div>
            <div class="pane fsp-pane i3"><div class="phdr">${esc(tx('c07.tbl.inj', '受控注入项'))}<span>${iSub}</span></div><div class="tb">${tblInjHTML(t)}</div></div>
          </div>`;
        }
      }

      setCardHtmlKeepRzC(el, html, 'context-inspector');
      placeSlidingInd(el.querySelector('.vw'), '.vw-ind', true);
      placeSlidingInd(el.querySelector('.viz-sw'), '.viz-ind', true);

      const cv = el.querySelector('canvas[data-fsp-v="memmap"]');
      if (cv) {
        if (!cv.hidden) {
          if (state.viz === 'treemap') drawTreemapView(cv, t, w, h);
          else if (state.viz === 'flame') { drawFlameView(cv, t, w, h); attachMemCanvasMeta(cv, 2, 18, Math.max(40, (cv.clientWidth || w - 24) - 4), Math.max(24, (cv.clientHeight || 100) - 22)); }
          else if (state.viz === 'sankey') { drawSankeyView(cv, t, w, h); attachMemCanvasMeta(cv, 2, 10, Math.max(40, (cv.clientWidth || w - 24) - 4), Math.max(24, (cv.clientHeight || 120) - 18)); }
          else if (state.viz === 'radial') { drawRadialView(cv, t, h); attachMemCanvasMeta(cv, 2, 2, Math.max(40, cv.clientWidth || 120), Math.max(40, cv.clientHeight || 110)); }
        } else {
          attachMemCanvasMeta(cv, 2, 2, Math.max(80, w - 24), 100);
        }
      }
      alignScrollTablesToWholeRows(el);
    }

    function toggleCat(key) {
      if (state.viz === 'treemap') {
        const last = state.tmPath[state.tmPath.length - 1];
        if (last && last.level === 'cat' && last.key === key) {
          state.tmPath = [];
          state.f = null;
        } else {
          state.tmPath = [{ level: 'group', key: C07_CAT_MAP[key].res ? 'res' : 'dyn' }, { level: 'cat', key }];
          state.f = { k: 'cat', v: key };
        }
      } else {
        state.f = (state.f && state.f.k === 'cat' && state.f.v === key) ? null : { k: 'cat', v: key };
      }
      render();
    }

    const hasTextSel07 = () => {
      try {
        const s = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null;
        return Boolean(s && !s.isCollapsed && String(s).trim().length > 0);
      } catch (_) { return false; }
    };

    const onClick = e => {
      if (options.hostManaged && e.target && e.target.closest && e.target.closest('[data-fsp-vsw],[data-fsp-wz-up],[data-fsp-wz-lv],[data-fsp-rf]')) return;
      if (options.hostManaged && e.target && e.target.closest && e.target.closest('canvas[data-fsp-v="memmap"]')) return;
      if (e.target && e.target.closest && e.target.closest('.pv') && !e.target.closest('[data-a="close-pv"], [data-a="copy-pv"]')) return;
      const vBtn = e.target.closest('button[data-viz]');
      if (vBtn) { state.viz = vBtn.dataset.viz; render(); return; }
      const tBtn = e.target.closest('button[data-tab]');
      if (tBtn) { state.tab = tBtn.dataset.tab; render(); return; }
      const actBtn = e.target.closest('[data-a]');
      if (actBtn) {
        const act = actBtn.dataset.a;
        if (act === 'clr') { state.f = null; state.tmPath = []; state.selRow = null; render(); return; }
        if (act === 'close-pv') { state.pv = null; render(); return; }
        if (act === 'copy-pv') {
          const id = actBtn.dataset.id;
          const x = state.D.inj.find(it => (it.itemId || it.name) === id);
          if (x && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(x.previewText || x.name).catch(() => {});
          actBtn.textContent = tx('c07.copied', '已复制');
          setTimeout(() => { if (actBtn.isConnected) actBtn.textContent = tx('c07.copy', '复制'); }, 900);
          return;
        }
        if (act === 'rf') { state.rot += 360; render(); if (options.onRefresh) options.onRefresh(); return; }
        if (act === 'fs' && options.onMaximize) { options.onMaximize(); return; }
      }
      if (hasTextSel07()) return;
      const catBtn = e.target.closest('button[data-cat], button[data-bar-cat], button[data-rad-cat], tr[data-cat-row]');
      if (catBtn) { toggleCat(catBtn.dataset.cat || catBtn.dataset.barCat || catBtn.dataset.radCat || catBtn.dataset.catRow); return; }
      const depthBtn = e.target.closest('button[data-tm-depth]');
      if (depthBtn) {
        const d = Number(depthBtn.dataset.tmDepth) || 0;
        state.tmPath = state.tmPath.slice(0, d);
        if (!state.tmPath.length) state.f = null;
        render(); return;
      }
      if (e.target.closest('button[data-tm-up]')) {
        state.tmPath = state.tmPath.slice(0, -1);
        if (!state.tmPath.length) state.f = null;
        render(); return;
      }
      const sortBtn = e.target.closest('button[data-sort]');
      if (sortBtn) {
        const [tbl, col] = sortBtn.dataset.sort.split(':');
        if (state.sort[tbl].col === col) state.sort[tbl].dir *= -1;
        else state.sort[tbl] = { col, dir: col === 'nm' || col === 'src' || col === 'name' ? 1 : -1 };
        render(); return;
      }
      const gRow = e.target.closest('tr[data-gstep]');
      if (gRow) {
        const stepId = Number(gRow.dataset.gstep);
        state.selRow = (state.selRow && state.selRow.t === 'g' && state.selRow.id === stepId) ? null : { t: 'g', id: stepId };
        render(); return;
      }
      const injRow = e.target.closest('tr[data-inj]');
      if (injRow) {
        const k = injRow.dataset.inj;
        state.pv = state.pv === k ? null : k;
        render(); return;
      }
      const cv = e.target.closest('canvas[data-fsp-v="memmap"]');
      if (cv && state.mg) {
        const r = cv.getBoundingClientRect();
        const px = (e.clientX - r.left) * (state.mg.W / Math.max(1, r.width));
        const py = (e.clientY - r.top) * (state.mg.H / Math.max(1, r.height));
        if (state.mg.kind === 'treemap') {
          for (let i = state.mg.rects.length - 1; i >= 0; i--) {
            const b = state.mg.rects[i];
            if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
              if (b.children && b.children.length) {
                for (let j = b.children.length - 1; j >= 0; j--) {
                  const ch = b.children[j];
                  if (px >= ch.x && px <= ch.x + ch.w && py >= ch.y && py <= ch.y + ch.h && ch.isAggBucket) {
                    state.tmPath = [{ level: 'group', key: b.group }, { level: 'cat', key: b.cat }, { level: 'agg', catKey: b.cat, label: ch.name, members: ch.members }];
                    state.f = { k: 'cat', v: b.cat };
                    render(); return;
                  }
                }
              }
              if (b.drillType === 'cat') {
                state.tmPath = [{ level: 'group', key: b.group }, { level: 'cat', key: b.cat }];
                state.f = { k: 'cat', v: b.cat };
                render(); return;
              }
              if (b.drillType === 'agg') {
                state.tmPath = state.tmPath.concat([{ level: 'agg', catKey: b.cat, label: b.name, members: b.members }]);
                render(); return;
              }
              if (b.drillType === 'leaf') {
                if (state.tmPath.length > 0 && state.tmPath[state.tmPath.length - 1].level === 'item') {
                  state.tmPath = state.tmPath.slice(0, -1);
                  if (!state.tmPath.length) state.f = null;
                  render(); return;
                }
              }
              if (b.drillType === 'item') {
                const last = state.tmPath[state.tmPath.length - 1];
                if (last && last.level === 'item' && last.uid === b.uid) {
                  state.tmPath = state.tmPath.slice(0, -1);
                } else {
                  state.tmPath = state.tmPath.concat([{ level: 'item', uid: b.uid }]);
                }
                render(); return;
              }
            }
          }
        } else if (state.mg.kind === 'flame') {
          const hit = state.mg.l2Blocks.find(b => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
          if (hit) { toggleCat(hit.cat); return; }
        } else if (state.mg.kind === 'radial') {
          const dx = px - state.mg.cx, dy = py - state.mg.cy;
          let ang = Math.atan2(dy, dx);
          if (ang < -Math.PI / 2) ang += Math.PI * 2;
          const hit = state.mg.arcs.find(a => ang >= a.a0 && ang <= a.a1);
          if (hit) { toggleCat(hit.cat); return; }
        }
      }
    };

    const onKeyDown = e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target && e.target.closest && e.target.closest('.pv pre')) return;
      if (e.key === 'Escape') {
        if (state.pv != null) state.pv = null;
        else if (state.selRow != null) state.selRow = null;
        else if (state.tmPath.length > 0) {
          state.tmPath = state.tmPath.slice(0, -1);
          if (!state.tmPath.length) state.f = null;
        } else if (state.f != null) state.f = null;
        else return;
        e.preventDefault();
        e.stopPropagation();
        render();
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tag = String(e.target && e.target.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
      const row = e.target.closest && e.target.closest('tr[data-cat-row], tr[data-gstep], tr[data-inj]');
      if (row) {
        e.preventDefault();
        e.stopPropagation();
        row.click();
        return;
      }
      const cv = e.target.closest && e.target.closest('canvas[data-fsp-v="memmap"]');
      if (cv && state.viz === 'treemap' && state.tmPath.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        state.tmPath = state.tmPath.slice(0, -1);
        if (!state.tmPath.length) state.f = null;
        render();
      }
    };

    const onContextMenu = e => {
      if (state.viz === 'treemap' && state.tmPath.length > 0 && e.target.closest('.v-treemap')) {
        e.preventDefault();
        state.tmPath = state.tmPath.slice(0, -1);
        if (!state.tmPath.length) state.f = null;
        render();
      }
    };

    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKeyDown);
    el.addEventListener('contextmenu', onContextMenu);
    const ro = (!options.disableResizeObserver && typeof ResizeObserver !== 'undefined') ? new ResizeObserver(() => render()) : null;
    if (ro) ro.observe(el);
    render();

    return {
      update(nextData, nextOpts) {
        if (nextOpts && typeof nextOpts === 'object') Object.assign(options, nextOpts);
        state.D = normalizeLiveData07(nextData, tx);
        state.theme = detectTheme(el, options);
        if (options.hostManaged) {
          if (C07_VIZ_ORDER.includes(options.cardView)) state.viz = options.cardView;
          if (Array.isArray(options.ctxDrillPath)) syncHostDrill07(options.ctxDrillPath);
        }
        render();
      },
      tickLive(pulse) {
        const cv = el.querySelector('canvas[data-fsp-v="memmap"]');
        if (!cv || cv.hidden || !cv.width || !cv.height) return;
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        const W = cv.width / dpr, H = cv.height / dpr;
        const p = Number.isFinite(pulse) ? pulse : 0.5;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#338CED';
        ctx.globalAlpha = 0.25 + 0.55 * p;
        ctx.beginPath(); ctx.arc(Math.max(4, W - 5), Math.max(4, H - 5), 1.6 + 1.2 * p, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      },
      setView(v) { if (C07_VIZ_ORDER.includes(v)) { state.viz = v; render(); } },
      setTheme(th) { state.theme = th === 'light' ? 'light' : 'dark'; render(); },
      redrawTheme(th, sharedCss) {
        state.theme = th === 'light' ? 'light' : 'dark';
        const t = el.dataset.tier || options.tier || 'L';
        applyTierAndThemeC(el, t, state.theme);
        const cv = el.querySelector('canvas[data-fsp-v="memmap"]');
        if (!cv || cv.hidden) return;
        const { w, h } = getSize();
        state.sharedCss = sharedCss || null;
        try {
          if (state.viz === 'treemap') drawTreemapView(cv, t, w, h);
          else if (state.viz === 'flame') drawFlameView(cv, t, w, h);
          else if (state.viz === 'sankey') drawSankeyView(cv, t, w, h);
          else if (state.viz === 'radial') drawRadialView(cv, t, h);
        } finally {
          state.sharedCss = null;
        }
      },
      drillTo(path) { state.tmPath = Array.isArray(path) ? path : []; render(); },
      resize(w, h) {
        if (Number.isFinite(Number(w)) && Number(w) > 0) options.width = Math.round(Number(w));
        if (Number.isFinite(Number(h)) && Number(h) > 0) options.height = Math.round(Number(h));
        render();
      },
      getState() { return { viz: state.viz, theme: state.theme, tmPath: state.tmPath, f: state.f, selRow: state.selRow, pv: state.pv, treemapStats: el.querySelector('canvas[data-fsp-v="memmap"]')?._treemapStats || null }; },
      destroy() {
        const cv = el.querySelector('canvas[data-fsp-v="memmap"]');
        if (cv && cv._agpHoverCtrl) cv._agpHoverCtrl.dispose();
        el.removeEventListener('click', onClick);
        el.removeEventListener('keydown', onKeyDown);
        el.removeEventListener('contextmenu', onContextMenu);
        if (ro) ro.disconnect();
        hidePcTip(el);
      }
    };
  }

  const C09_VIZ_ORDER = ['tree', 'treemap', 'bars', 'matrix'];
  const C09_ICO = {
    refresh: '<svg viewBox="0 0 16 16"><path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.65"/><path d="M13.5 2.7v2.9h-2.9"/></svg>',
    fs: '<svg viewBox="0 0 16 16"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/></svg>',
    code: '<svg viewBox="0 0 16 16"><path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5"/></svg>',
    folder: '<svg class="ft-dir-ico" viewBox="0 0 16 16"><path d="M2 4.3A1.3 1.3 0 0 1 3.3 3h3l1.3 1.5h5.1A1.3 1.3 0 0 1 14 5.8v5.9a1.3 1.3 0 0 1-1.3 1.3H3.3A1.3 1.3 0 0 1 2 11.7z"/></svg>',
    chev: '<svg viewBox="0 0 16 16"><path d="M4.5 6.2L8 9.8l3.5-3.6"/></svg>'
  };

  function c09ExtVar(basename) {
    const b = String(basename || '').toLowerCase();
    if (b.endsWith('.js') || b.endsWith('.mjs') || b.endsWith('.ts')) return 'var(--ext-js)';
    if (b.endsWith('.css') || b.endsWith('.scss')) return 'var(--ext-css)';
    if (b.endsWith('.json')) return 'var(--ext-json)';
    if (b.endsWith('.html')) return 'var(--ext-html)';
    if (b.endsWith('.md')) return 'var(--ext-md)';
    return 'var(--t3)';
  }
  function c09NormalizePath(raw) {
    let s = String(raw || '').trim().replace(/\\/g, '/').replace(/\/+/g, '/');
    if (s.startsWith('./') && s.length > 2) s = s.slice(2);
    return s;
  }
  function c09DirOf(p) {
    const s = c09NormalizePath(p);
    const i = s.lastIndexOf('/');
    return i >= 0 ? s.slice(0, i + 1) : './';
  }
  function c09DisambiguateFiles(files) {
    const byBase = new Map();
    files.forEach((f) => {
      const list = byBase.get(f.basename) || [];
      list.push(f);
      byBase.set(f.basename, list);
    });
    byBase.forEach((group, base) => {
      if (group.length <= 1) {
        group[0].displayName = base;
        group[0].hasDupName = false;
        return;
      }
      const segLists = group.map((f) => c09NormalizePath(f.path).split('/').filter(Boolean));
      const maxLen = Math.max(1, ...segLists.map((s) => s.length));
      const labels = new Array(group.length).fill('');
      for (let depth = 2; depth <= maxLen; depth += 1) {
        const count = new Map();
        const cand = segLists.map((segs, idx) => {
          if (segs.length <= 1) return `./${group[idx].basename}`;
          return segs.slice(-Math.min(depth, segs.length)).join('/');
        });
        cand.forEach((c) => count.set(c, (count.get(c) || 0) + 1));
        for (let idx = 0; idx < group.length; idx += 1) {
          if (!labels[idx] && count.get(cand[idx]) === 1) labels[idx] = cand[idx];
        }
        if (labels.every(Boolean)) break;
      }
      for (let idx = 0; idx < group.length; idx += 1) {
        group[idx].displayName = labels[idx] || group[idx].path;
        group[idx].hasDupName = true;
      }
    });
  }
  function c09FileWeight(f) {
    const raw = Math.max(14, (f.addedLines || 0) * 1.15 + (f.removedLines || 0) * 1.15 + (f.writeCount || 0) * 32 + (f.readCount || 0) * 16 + (f.searchCount || 0) * 12);
    return Math.pow(raw, 0.78);
  }

  function normalizeLiveData09(liveData) {
    const raw = liveData || {};
    const rawFiles = Array.isArray(raw.files) ? raw.files : [];
    let minStep = Infinity, maxStep = 1, totW = 0, totR = 0, totS = 0;

    const files = rawFiles.map((f, idx) => {
      const p = c09NormalizePath(f.path || f.filePath || f.basename || `file-${idx + 1}`);
      const basename = f.basename || p.split('/').pop() || p;
      const writeCount = Math.max(0, Number(f.writeCount ?? (f.primaryKind === 'write' ? 1 : 0)) || 0);
      const readCount = Math.max(0, Number(f.readCount ?? (f.primaryKind === 'read' ? 1 : 0)) || 0);
      const searchCount = Math.max(0, Number(f.searchCount ?? (f.primaryKind === 'search' ? 1 : 0)) || 0);
      const addedLines = Math.max(0, Number(f.addedLines) || 0);
      const removedLines = Math.max(0, Number(f.removedLines) || 0);
      const primaryKind = f.primaryKind || (writeCount > 0 ? 'write' : (readCount > 0 ? 'read' : 'search'));
      const testStatus = ['tested_ok', 'untested', 'tested_fail', 'read_only'].includes(f.testStatus)
        ? f.testStatus
        : (writeCount > 0 ? 'untested' : 'read_only');
      const ops = Array.isArray(f.operations) && f.operations.length
        ? f.operations.map(o => ({ kind: o.kind || primaryKind, stepIndex: Number(o.stepIndex) || 1 }))
        : [{ kind: primaryKind, stepIndex: Number(f.lastStepIndex) || (idx * 3 + 2) }];
      ops.forEach(o => {
        if (o.stepIndex < minStep) minStep = o.stepIndex;
        if (o.stepIndex > maxStep) maxStep = o.stepIndex;
      });
      totW += writeCount; totR += readCount; totS += searchCount;
      return {
        path: p,
        fileKey: p,
        basename,
        displayName: basename,
        hasDupName: false,
        writeCount,
        readCount,
        searchCount,
        totalCount: Math.max(1, writeCount + readCount + searchCount),
        addedLines,
        removedLines,
        primaryKind,
        testStatus,
        lastStepIndex: Number(f.lastStepIndex) || ops[ops.length - 1].stepIndex,
        operations: ops,
        preview: f.preview || null
      };
    });
    c09DisambiguateFiles(files);

    const filesByPath = new Map(files.map((f) => [f.path, f]));
    const uniqueByBase = new Map();
    const baseCounts = new Map();
    files.forEach((f) => {
      baseCounts.set(f.basename, (baseCounts.get(f.basename) || 0) + 1);
      uniqueByBase.set(f.basename, f);
    });

    const rawLogs = Array.isArray(raw.readSearchLogs) ? raw.readSearchLogs : [];
    const readSearchLogs = rawLogs.map((x, idx) => {
      const rawPath = c09NormalizePath(x.path || x.filePath || x.target || '');
      const bn = x.basename || (rawPath ? rawPath.split('/').pop() : '') || rawPath;
      let resolvedPath = rawPath || bn;
      if (!filesByPath.has(resolvedPath) && bn && baseCounts.get(bn) === 1) {
        resolvedPath = uniqueByBase.get(bn).path;
      }
      const matchedFile = filesByPath.get(resolvedPath) || null;
      const stp = Number(x.stepIndex) || (idx + 1);
      if (stp < minStep) minStep = stp;
      if (stp > maxStep) maxStep = stp;
      const rawTarget = String(x.target || bn);
      const displayTarget = matchedFile && matchedFile.hasDupName && rawTarget === matchedFile.basename
        ? matchedFile.displayName
        : rawTarget;
      return {
        stepIndex: stp,
        reqNum: Number(x.reqNum) || Math.max(1, Math.ceil(stp / 3)),
        kind: x.kind === 'search' ? 'search' : 'read',
        target: displayTarget,
        basename: bn,
        path: resolvedPath,
        fileKey: resolvedPath,
        rangeOrDetail: String(x.rangeOrDetail || x.shortRange || 'L1–L120'),
        shortRange: String(x.shortRange || x.rangeOrDetail || 'L1–L120'),
        tokens: Math.max(0, Number(x.tokens) || 0)
      };
    });

    if (!Number.isFinite(minStep)) minStep = 1;
    if (maxStep < minStep) maxStep = minStep + 1;
    return { files, filesByPath, readSearchLogs, minStep, maxStep, totals: { w: totW, r: totR, s: totS } };
  }

  function c09GroupByDir(files) {
    const map = new Map();
    files.forEach(f => {
      const dir = c09DirOf(f.path);
      let g = map.get(dir);
      if (!g) {
        g = { dir, displayDir: dir === './' ? './ 根目录' : dir, shortDir: dir === './' ? '根目录' : dir.replace(/\/$/, ''), files: [], fileKeys: [], fileNames: [], totalAdd: 0, totalDel: 0, totalW: 0, totalOps: 0, untested: 0, failed: 0, weight: 0 };
        map.set(dir, g);
      }
      g.files.push(f);
      g.fileKeys.push(f.path);
      g.fileNames.push(f.path);
      g.totalAdd += f.addedLines;
      g.totalDel += f.removedLines;
      g.totalW += f.writeCount;
      g.totalOps += f.totalCount;
      if (f.testStatus === 'untested') g.untested++;
      else if (f.testStatus === 'tested_fail') g.failed++;
      g.weight += c09FileWeight(f);
    });
    const list = Array.from(map.values());
    list.forEach(g => g.files.sort((a, b) => (b.writeCount > 0) - (a.writeCount > 0) || (b.addedLines + b.removedLines) - (a.addedLines + a.removedLines) || b.totalCount - a.totalCount));
    list.sort((a, b) => (b.totalW > 0) - (a.totalW > 0) || (b.totalAdd + b.totalDel + b.totalOps * 10) - (a.totalAdd + a.totalDel + a.totalOps * 10));
    return list;
  }

  function mountCard09(containerEl, liveData, opts) {
    if (!containerEl) return null;
    const options = Object.assign({}, opts || {});
    const tx = makeTx(options);
    const el = containerEl;
    if (!el.id) el.id = 'fsp-card-file-radar';
    el.dataset.fspId = 'file-radar';

    const normView09 = (v) => (v === 'fmatrix' ? 'matrix' : (C09_VIZ_ORDER.includes(v) ? v : null));
    const state = {
      theme: detectTheme(el, options),
      viz: normView09(options.cardView || options.initialView) || (options.hostManaged ? 'matrix' : 'tree'),
      barDim: options.dimFocus || 'all',
      barSort: 'activity',
      tab: 'change',
      onlyAlert: false,
      selFile: null,
      fset: null,
      pvOpen: false,
      collapsedDirs: new Set(),
      sortC: { col: 'ops', dir: 'desc' },
      sortR: { col: 'step', dir: 'desc' },
      D: normalizeLiveData09(liveData),
      tmGeo: null,
      fmGeo: null
    };

    const STATUS_CLS = { tested_ok: 'ok', untested: 'wa', tested_fail: 'bad', read_only: 'ro' };
    const STATUS_RANK = { tested_fail: 0, untested: 1, tested_ok: 2, read_only: 3 };

    function getSize() {
      const r = el.getBoundingClientRect();
      return {
        w: Math.round(Number(options.width || options.w) || r.width || options.initialWidth || 960),
        h: Math.round(Number(options.height || options.h) || r.height || options.initialHeight || 480)
      };
    }
    function activeFileSet() {
      if (state.fset && state.fset.size) return state.fset;
      if (state.selFile) return new Set([state.selFile]);
      return null;
    }
    function findFileByKey(key) {
      if (!key) return null;
      const norm = c09NormalizePath(key);
      if (state.D.filesByPath && state.D.filesByPath.has(norm)) return state.D.filesByPath.get(norm);
      const exact = state.D.files.find(x => x.path === norm || x.path === key);
      if (exact) return exact;
      const byBase = state.D.files.filter(x => x.basename === key);
      return byBase.length === 1 ? byBase[0] : null;
    }
    function matchesFileSet(fs, f) {
      if (!fs) return true;
      return fs.has(f.path);
    }
    function matchesLogFileSet(fs, x) {
      if (!fs) return true;
      if (x.fileKey && fs.has(x.fileKey)) return true;
      if (x.path && fs.has(x.path)) return true;
      return false;
    }
    function testSummary() {
      let untested = 0, failed = 0;
      state.D.files.forEach(f => {
        if (f.testStatus === 'untested') untested++;
        else if (f.testStatus === 'tested_fail') failed++;
      });
      return { total: state.D.files.length, untested, failed };
    }
    function filteredFiles() {
      const fs = activeFileSet();
      const list = state.D.files.filter(f => {
        if (fs && !matchesFileSet(fs, f)) return false;
        if (state.onlyAlert && f.testStatus !== 'untested' && f.testStatus !== 'tested_fail') return false;
        return true;
      });
      const { col, dir } = state.sortC, mul = dir === 'asc' ? 1 : -1;
      list.sort((a, b) => {
        let d = 0;
        if (col === 'name') d = a.basename.localeCompare(b.basename) || a.path.localeCompare(b.path);
        else if (col === 'add') d = a.addedLines - b.addedLines;
        else if (col === 'del') d = a.removedLines - b.removedLines;
        else if (col === 'status') d = STATUS_RANK[a.testStatus] - STATUS_RANK[b.testStatus];
        else d = (a.writeCount * 3 + a.totalCount) - (b.writeCount * 3 + b.totalCount);
        return d * mul || a.basename.localeCompare(b.basename) || a.path.localeCompare(b.path);
      });
      return list;
    }
    function filteredLogs() {
      const fs = activeFileSet();
      const list = state.D.readSearchLogs.filter(x => matchesLogFileSet(fs, x));
      const { col, dir } = state.sortR, mul = dir === 'asc' ? 1 : -1;
      list.sort((a, b) => {
        let d = 0;
        if (col === 'req') d = a.reqNum - b.reqNum;
        else if (col === 'kind') d = a.kind.localeCompare(b.kind);
        else if (col === 'target') d = a.target.localeCompare(b.target);
        else if (col === 'tok') d = a.tokens - b.tokens;
        else d = a.stepIndex - b.stepIndex;
        return d * mul || (b.stepIndex - a.stepIndex);
      });
      return list;
    }

    function vizHeight(t, h, hasPv) {
      if (h >= 460) return hasPv ? 168 : 254;
      if (t === 'XL') return hasPv ? 104 : 150;
      if (t === 'M') return hasPv ? 68 : 102;
      if (t === 'L') return hasPv ? 88 : 132;
      return hasPv ? 56 : 86;
    }

    function sparkHTML(f) {
      const buckets = new Array(8).fill('');
      const span = Math.max(1, state.D.maxStep - state.D.minStep + 1);
      (f.operations || []).forEach(o => {
        const bi = clamp(Math.floor(((o.stepIndex - state.D.minStep) / span) * 8), 0, 7);
        if (o.kind === 'write') buckets[bi] = 'sw';
        else if (o.kind === 'read' && buckets[bi] !== 'sw') buckets[bi] = 'sr';
        else if (o.kind === 'search' && !buckets[bi]) buckets[bi] = 'ss';
      });
      return `<span class="ft-spark">${buckets.map(cls => `<i${cls ? ` class="${cls}"` : ''}></i>`).join('')}</span>`;
    }

    function treeHTML(t, w) {
      const files = state.D.files;
      if (!files.length) return `<div class="viz-empty"><div class="viz-empty-box">${esc(tx('c09.empty', '本会话暂无触达本地文件'))}</div></div>`;
      const groups = c09GroupByDir(files);
      const fs = activeFileSet();
      const maxChurn = Math.max(1, ...files.map(f => f.addedLines + f.removedLines));
      const twoCol = w >= 560 && groups.length >= 2 && files.length >= 4;
      const showOps = t !== 'C';
      const showSpark = t === 'XL' || t === 'FS';

      const renderGrp = g => {
        const folded = state.collapsedDirs.has(g.dir);
        const alBadge = (g.untested ? `<span class="ft-dir-al wa">${g.untested} 未测</span>` : '') + (g.failed ? `<span class="ft-dir-al bad">${g.failed} 失败</span>` : '');
        const diffStat = (g.totalAdd || g.totalDel) ? `<span class="c-add">+${g.totalAdd}</span><span class="c-del">-${g.totalDel}</span>` : '';
        const rowsHtml = g.files.map(f => {
          const isSel = fs ? fs.has(f.path) : false;
          const isDim = (fs && !isSel) || (state.onlyAlert && f.testStatus !== 'untested' && f.testStatus !== 'tested_fail');
          const cls = `ft-row${f.testStatus === 'untested' ? ' is-warn' : ''}${f.testStatus === 'tested_fail' ? ' is-bad' : ''}${isSel ? ' is-sel' : ''}${isDim ? ' is-dim' : ''}`;
          const churn = f.addedLines + f.removedLines;
          let barHtml = '';
          if (churn > 0) {
            const sc = Math.max(0.16, Math.min(1, churn / maxChurn));
            barHtml = `<span class="ft-diff-bar">${f.addedLines ? `<i class="ba" style="width:${(f.addedLines / churn * sc * 100).toFixed(1)}%"></i>` : ''}${f.removedLines ? `<i class="bd" style="width:${(f.removedLines / churn * sc * 100).toFixed(1)}%"></i>` : ''}</span>`;
          } else {
            barHtml = `<span class="ft-diff-bar"><i class="br" style="width:${clamp((f.readCount + f.searchCount) * 14, 14, 48)}%"></i></span>`;
          }
          const diffNum = churn > 0 ? `<span class="ft-diff-n"><span class="c-add">+${f.addedLines}</span><span class="c-del">-${f.removedLines}</span></span>` : '<span class="ft-diff-n c-mu">只读</span>';
          const opsHtml = showOps ? `<span class="ft-ops">${f.writeCount ? `<span class="cw">写${f.writeCount}</span>` : ''}${f.readCount ? `<span class="cr">读${f.readCount}</span>` : ''}${!f.writeCount && !f.readCount && f.searchCount ? `<span class="cs">搜${f.searchCount}</span>` : ''}</span>` : '';
          const stCls = STATUS_CLS[f.testStatus] || 'ro';
          const stTxt = f.testStatus === 'untested' ? '未测' : (f.testStatus === 'tested_fail' ? '失败' : '');
          return `<button type="button" class="${cls}" data-tree-file="${esc(f.path)}" aria-pressed="${isSel}" title="${esc(f.path)}">
            <i class="ft-ext" style="--ext:${c09ExtVar(f.basename)}"></i>
            <span class="ft-fn">${esc(f.basename)}</span>
            <span class="ft-st ${stCls}"><i></i>${stTxt}</span>
            ${opsHtml}${diffNum}${barHtml}${showSpark ? sparkHTML(f) : ''}
          </button>`;
        }).join('');
        const isDirSel = Boolean(state.fset && state.fset.size === g.fileKeys.length && g.fileKeys.every(fk => state.fset.has(fk)));
        return `<section class="ft-grp${folded ? ' is-fold' : ''}" data-dir="${esc(g.dir)}"><div class="ft-dir"><button type="button" class="ft-fold" data-tree-fold="${esc(g.dir)}" aria-expanded="${!folded}">${C09_ICO.chev}</button><button type="button" class="ft-dir-btn" data-tree-dir="${esc(g.dir)}" aria-pressed="${isDirSel ? 'true' : 'false'}">${C09_ICO.folder}<span class="ft-dir-name">${esc(g.displayDir)}</span></button>${alBadge}<span class="ft-dir-stat">${g.files.length}文件${diffStat ? ` · ${diffStat}` : ''}</span></div><div class="ft-list">${rowsHtml}</div></section>`;
      };

      if (twoCol) {
        const left = [], right = []; let lh = 0, rh = 0;
        groups.forEach(g => {
          const est = 26 + (state.collapsedDirs.has(g.dir) ? 0 : g.files.length * 21);
          if (lh <= rh) { left.push(g); lh += est; } else { right.push(g); rh += est; }
        });
        return `<div class="ft-wrap"><div class="ft-cols two"><div class="ft-col">${left.map(renderGrp).join('')}</div><div class="ft-col">${right.map(renderGrp).join('')}</div></div></div>`;
      }
      return `<div class="ft-wrap"><div class="ft-cols"><div class="ft-col">${groups.map(renderGrp).join('')}</div></div></div>`;
    }

    function barsHTML(t) {
      const files = state.D.files;
      if (!files.length) return `<div class="viz-empty"><div class="viz-empty-box">${esc(tx('c09.empty', '本会话暂无触达本地文件'))}</div></div>`;
      const dim = state.barDim;
      const fs = activeFileSet();
      const valOf = f => {
        if (dim === 'write') return f.writeCount;
        if (dim === 'read') return f.readCount;
        if (dim === 'added') return f.addedLines;
        if (dim === 'removed') return f.removedLines;
        return state.barSort === 'churn' ? (f.addedLines + f.removedLines + f.writeCount * 4) : (f.writeCount * 1.45 + f.readCount + f.searchCount * 0.85);
      };
      const list = files.slice().sort((a, b) => valOf(b) - valOf(a) || a.basename.localeCompare(b.basename) || a.path.localeCompare(b.path));
      const maxVal = Math.max(0.01, ...list.map(valOf));
      const showCnt = t === 'M' || t === 'XL' || t === 'FS', showAl = t === 'XL' || t === 'FS';

      const rows = list.map(f => {
        const isSel = fs ? fs.has(f.path) : false;
        const isDim = (fs && !isSel) || (state.onlyAlert && f.testStatus !== 'untested' && f.testStatus !== 'tested_fail');
        const stCls = STATUS_CLS[f.testStatus] || 'ro';
        const v = valOf(f);
        const pct = v > 0 ? clamp((v / maxVal) * 90, 6, 90) : 0;
        let segHtml = '';
        if (dim === 'write') segHtml = pct ? `<i class="fb-seg w" style="width:${pct.toFixed(1)}%"></i>` : '';
        else if (dim === 'read') segHtml = pct ? `<i class="fb-seg r" style="width:${pct.toFixed(1)}%"></i>` : '';
        else if (dim === 'added') segHtml = pct ? `<i class="fb-seg a" style="width:${pct.toFixed(1)}%"></i>` : '';
        else if (dim === 'removed') segHtml = pct ? `<i class="fb-seg d" style="width:${pct.toFixed(1)}%"></i>` : '';
        else {
          const wr = f.writeCount * 1.45, rr = f.readCount, sr = f.searchCount * 0.85, sTot = Math.max(0.01, wr + rr + sr);
          segHtml = `${f.writeCount ? `<i class="fb-seg w" style="width:${(wr / sTot * pct).toFixed(1)}%"></i>` : ''}${f.readCount ? `<i class="fb-seg r" style="width:${(rr / sTot * pct).toFixed(1)}%"></i>` : ''}${f.searchCount ? `<i class="fb-seg s" style="width:${(sr / sTot * pct).toFixed(1)}%"></i>` : ''}`;
        }
        const dir = c09DirOf(f.path);
        const diffHtml = (f.addedLines || f.removedLines) ? `<span class="fb-diff"><span class="c-add">+${f.addedLines}</span> <span class="c-del">-${f.removedLines}</span></span>` : '<span class="fb-diff c-mu">只读</span>';
        const cntParts = []; if (f.writeCount) cntParts.push(`写${f.writeCount}`); if (f.readCount) cntParts.push(`读${f.readCount}`); if (f.searchCount && cntParts.length < 2) cntParts.push(`搜${f.searchCount}`);
        return `<div class="fb-row${f.testStatus === 'untested' ? ' is-warn' : ''}${f.testStatus === 'tested_fail' ? ' is-bad' : ''}${isSel ? ' is-sel' : ''}${isDim ? ' is-dim' : ''}" data-bar-file="${esc(f.path)}" tabindex="0" role="button" aria-pressed="${isSel ? 'true' : 'false'}" title="${esc(f.path)}">
          <div class="fb-name-col"><i class="fb-dot ${stCls}"></i><span class="fb-path">${dir !== './' ? `<span class="fb-dir">${esc(dir)}</span>` : ''}<span class="fb-fn">${esc(f.basename)}</span></span></div>
          <div class="fb-track">${segHtml}</div>
          <div class="fb-nums">${diffHtml}${showCnt ? `<span class="fb-cnt">${cntParts.join(' · ') || '—'}</span>` : ''}${showAl ? `<span class="fb-al ${stCls}">${esc(tx(`c09.status.${f.testStatus}`, f.testStatus).slice(0, 2))}</span>` : ''}</div>
        </div>`;
      }).join('');
      return `<div class="fb-wrap"><div class="fb-list">${rows}</div></div>`;
    }

    function drawTreemapCanvas(cv) {
      let W, H;
      if (state.sharedCss && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW; H = cv._fspCssH;
      } else {
        W = cv.clientWidth || 600; H = cv.clientHeight || 160;
        cv._fspCssW = W; cv._fspCssH = H;
      }
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const PW = Math.round(W * dpr), PH = Math.round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const ctx = cv.getContext('2d'); if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const shared = state.sharedCss;
      const cs = shared ? null : getComputedStyle(el), g = k => (shared ? shared.get(k) : cs.getPropertyValue(k).trim());
      const dark = state.theme !== 'light';
      const files = state.D.files;
      const padX = 7, padY = 5;
      if (!files.length) {
        ctx.font = `400 11px ${SANS_FF}`; ctx.fillStyle = g('--t3'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(tx('c09.empty', '本会话暂无触达本地文件'), W / 2, H / 2);
        state.tmGeo = { tiles: [] }; return;
      }
      const groups = c09GroupByDir(files);
      const rawDirs = squarifyLayout(groups.map(grp => ({ grp, weight: grp.weight + 16 })), padX, padY, W - padX * 2, H - padY * 2, 2);
      const tiles = [];
      const fs = activeFileSet();
      rawDirs.forEach(rd => {
        const grp = rd.grp;
        const hdrH = rd.w >= 58 && rd.h >= 36 ? 16 : 0;
        rrect(ctx, rd.x + 0.5, rd.y + 0.5, Math.max(2, rd.w - 1), Math.max(2, rd.h - 1), 6);
        ctx.fillStyle = g('--dir-bg'); ctx.fill();
        ctx.strokeStyle = g('--dir-bd'); ctx.lineWidth = 1; ctx.stroke();
        if (hdrH) {
          ctx.font = `450 9.5px ${SANS_FF}`; ctx.fillStyle = g('--t2'); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillText(fitCanvasText(ctx, grp.shortDir, rd.w - 14), rd.x + 6, rd.y + hdrH / 2 + 0.5);
        }
        const subTiles = squarifyLayout(grp.files.map(f => ({ f, weight: c09FileWeight(f) })), rd.x + 3, rd.y + hdrH + 2, Math.max(4, rd.w - 6), Math.max(4, rd.h - hdrH - 5), 1.5);
        subTiles.forEach(st => {
          const f = st.f;
          const isW = f.writeCount > 0, isR = !isW && f.readCount > 0;
          const rgb = isW ? (dark ? '95,141,232' : '75,123,224') : (isR ? (dark ? '62,158,143' : '44,141,126') : (dark ? '212,155,56' : '184,129,30'));
          const dim = fs && !fs.has(f.path);
          ctx.save(); ctx.globalAlpha = dim ? 0.28 : 1;
          rrect(ctx, st.x, st.y, st.w, st.h, st.w >= 14 && st.h >= 14 ? 4 : 2);
          ctx.fillStyle = `rgba(${rgb},${dark ? 0.20 : 0.14})`; ctx.fill();
          ctx.strokeStyle = fs && fs.has(f.path) ? g('--ink') : `rgba(${rgb},0.42)`; ctx.lineWidth = 1; ctx.stroke();
          if (st.w >= 46 && st.h >= 18) {
            ctx.font = `450 9.5px ${SANS_FF}`; ctx.fillStyle = g('--t1'); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
            ctx.fillText(fitCanvasText(ctx, f.displayName, st.w - 8), st.x + 4, st.y + 3.5);
            if (st.w >= 54 && st.h >= 30) {
              ctx.font = `400 9px ${SANS_FF}`; ctx.fillStyle = g('--t2');
              const sub = (f.addedLines || f.removedLines) ? `+${f.addedLines} -${f.removedLines}` : `读${f.readCount}`;
              ctx.fillText(fitCanvasText(ctx, sub, st.w - 8), st.x + 4, st.y + 15.5);
            }
          }
          ctx.restore();
          tiles.push({ ...st, path: f.path, fileKey: f.path, basename: f.basename, displayName: f.displayName, file: f });
        });
      });
      state.tmGeo = { W, H, tiles };
      cv._geo = state.tmGeo;
    }

    function drawMatrixCanvas(cv, t) {
      let W, H;
      if (state.sharedCss && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW; H = cv._fspCssH;
      } else {
        W = cv.clientWidth || 600; H = cv.clientHeight || 120;
        cv._fspCssW = W; cv._fspCssH = H;
      }
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const PW = Math.round(W * dpr), PH = Math.round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const ctx = cv.getContext('2d'); if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const shared = state.sharedCss;
      const cs = shared ? null : getComputedStyle(el), g = k => (shared ? shared.get(k) : cs.getPropertyValue(k).trim());
      const files = state.D.files;
      const RW = 54, LW = 38, plotW = Math.max(24, W - LW - RW - 6);
      const rows = t === 'FS' ? 10 : (t === 'XL' || t === 'M' || t === 'L' ? 7 : 5);
      const top0 = 5, bot = H - (t === 'FS' || t === 'XL' ? 16 : 5), plotH = Math.max(18, bot - top0);

      const rxStart = W - RW;
      ctx.strokeStyle = g('--line'); ctx.beginPath(); ctx.moveTo(rxStart + 0.5, 4); ctx.lineTo(rxStart + 0.5, H - 4); ctx.stroke();
      const sumIt = [{ k: 'W', v: state.D.totals.w, c: g('--c-write') }, { k: 'R', v: state.D.totals.r, c: g('--c-read') }, { k: 'S', v: state.D.totals.s, c: g('--c-search') }];
      const rStep = Math.min(18, Math.max(13, (H - 10) / 3)), sTop = Math.round((H - rStep * 3) / 2);
      ctx.font = `400 10px ${SANS_FF}`; ctx.textBaseline = 'middle';
      sumIt.forEach((it, i) => {
        const cy = Math.round(sTop + i * rStep + rStep / 2);
        ctx.fillStyle = it.c; rrect(ctx, rxStart + 7, cy - 3, 6, 6, 1.5); ctx.fill();
        ctx.fillStyle = g('--t3'); ctx.textAlign = 'left'; ctx.fillText(it.k, rxStart + 16, cy + 0.5);
        ctx.fillStyle = it.v > 0 ? g('--t1') : g('--t3'); ctx.textAlign = 'right'; ctx.fillText(String(it.v), W - 7, cy + 0.5);
      });

      if (!files.length) {
        ctx.font = `400 11px ${SANS_FF}`; ctx.fillStyle = g('--t3'); ctx.textAlign = 'center';
        ctx.fillText(tx('c09.empty', '本会话暂无触达本地文件'), LW + plotW / 2, top0 + plotH / 2);
        state.fmGeo = { cells: [] }; return;
      }

      const cols = Math.min(files.length, Math.max(1, Math.floor(plotW / 14)));
      const visFiles = files.slice(0, cols);
      const slotW = plotW / cols, drawCellW = slotW <= 30 ? Math.max(8, Math.floor(slotW - 2)) : Math.min(slotW - 4, Math.max(26, Math.min(slotW * 0.68, 58)));
      const rh = plotH / rows, drawCellH = Math.max(4, Math.floor(rh - 2));
      const offX = (slotW - drawCellW) * 0.5, offY = (rh - drawCellH) * 0.5;
      const span = Math.max(1, state.D.maxStep - state.D.minStep + 1);

      ctx.font = `400 9.5px ${SANS_FF}`; ctx.fillStyle = g('--t3'); ctx.textAlign = 'right';
      ctx.fillText(`S${state.D.minStep}`, LW - 7, Math.round(top0 + rh * 0.5));
      ctx.fillText(`S${state.D.maxStep}`, LW - 7, Math.round(bot - rh * 0.5));

      ctx.fillStyle = g('--cell-empty');
      for (let fi = 0; fi < cols; fi++) {
        const cx = Math.round(LW + fi * slotW + offX);
        for (let bi = 0; bi < rows; bi++) {
          const cy = Math.round(top0 + bi * rh + offY);
          rrect(ctx, cx, cy, drawCellW, drawCellH, 2); ctx.fill();
        }
      }

      const cells = [];
      const fs = activeFileSet();
      visFiles.forEach((f, fi) => {
        const cx = Math.round(LW + fi * slotW + offX);
        const byRow = new Map();
        (f.operations || []).forEach(o => {
          const bi = clamp(Math.floor(((o.stepIndex - state.D.minStep) / span) * rows), 0, rows - 1);
          const cur = byRow.get(bi) || { w: 0, r: 0, s: 0 };
          if (o.kind === 'write') cur.w++; else if (o.kind === 'read') cur.r++; else cur.s++;
          byRow.set(bi, cur);
        });
        byRow.forEach((cnt, bi) => {
          const cy = Math.round(top0 + bi * rh + offY);
          const col = cnt.w > 0 ? g('--c-write') : (cnt.r > 0 ? g('--c-read') : g('--c-search'));
          const dim = fs && !fs.has(f.path);
          ctx.save(); ctx.globalAlpha = dim ? 0.22 : clamp(0.45 + (cnt.w + cnt.r + cnt.s) * 0.18, 0.45, 1);
          ctx.fillStyle = col; rrect(ctx, cx, cy, drawCellW, drawCellH, 2); ctx.fill();
          if (cnt.w > 0 && cnt.r > 0 && drawCellH >= 5) { ctx.fillStyle = g('--c-read'); ctx.fillRect(cx + 1, cy + drawCellH - 1.5, Math.max(1, drawCellW - 2), 1.5); }
          ctx.restore();
          const hostFn = (options.hostManaged && !f.hasDupName) ? f.basename : f.path;
          cells.push({ fi, bi, x: cx, y: cy, w: drawCellW, h: drawCellH, path: f.path, fileKey: f.path, basename: f.basename, displayName: f.displayName, fn: hostFn });
        });
        if ((t === 'FS' || t === 'XL') && slotW >= 40) {
          ctx.font = `400 9.5px ${SANS_FF}`; ctx.fillStyle = g('--t3'); ctx.textAlign = 'center';
          const axisLabel = f.displayName.replace(/\.(js|ts|css|json|md|html)$/, '');
          ctx.fillText(fitCanvasText(ctx, axisLabel, slotW - 4), Math.round(LW + fi * slotW + slotW / 2), H - 7);
        }
      });
      state.fmGeo = { W, H, cells };
      cv._geo = state.fmGeo;
      cv._fileViewMode = state.viz === 'matrix' ? 'fmatrix' : state.viz;
      cv._brush = {
        kind: 'fmat',
        cols,
        rows,
        slotW,
        ph: plotH,
        x0: LW,
        y0: top0,
        pw: plotW,
        activeCells: cells,
        fileKeys: visFiles.map(f => f.path),
        fileNames: visFiles.map(f => (options.hostManaged && !f.hasDupName) ? f.basename : f.path)
      };
      cv._hit = null;
      cv._hitFmatCell = null;
      bindThrottledCanvasHover(cv, (mx, my) => {
        const b = cv._brush;
        if (!b || !Array.isArray(b.activeCells)) return;
        const hit = b.activeCells.find(c => mx >= c.x && mx <= c.x + c.w && my >= c.y && my <= c.y + c.h);
        if (hit) {
          const fk = hit.fn || hit.fileKey;
          cv._hit = `file:${fk}`;
          cv._hitFmatCell = { file: fk, fileKey: hit.fileKey, basename: hit.basename, bi: hit.bi };
          cv.style.cursor = 'pointer';
        } else {
          cv._hit = null;
          cv._hitFmatCell = null;
          cv.style.cursor = (mx >= b.x0 && mx <= b.x0 + b.pw && my >= b.y0 && my <= b.y0 + b.ph) ? 'grab' : 'default';
        }
      });
    }

    function mountCodePreview() {
      const slot = el.querySelector('[data-testid="fsp-codeview-lines"]');
      if (!slot || !state.selFile) return;
      const f = findFileByKey(state.selFile);
      if (!f) return;
      const rawLines = (f.preview && Array.isArray(f.preview.lines)) ? f.preview.lines : [
        `// ${f.path}`,
        `// 变更统计: +${f.addedLines} / -${f.removedLines} · 写${f.writeCount} 读${f.readCount} 搜${f.searchCount}`,
        `export function inspectFileRadarEntry() {`,
        `  return { path: ${JSON.stringify(f.path)}, file: ${JSON.stringify(f.basename)}, status: ${JSON.stringify(f.testStatus)} };`,
        `}`
      ];
      const startLn = (f.preview && f.preview.startLine) || 1;
      const hlSet = new Set((f.preview && f.preview.hlLines) || [startLn + 2]);
      slot.textContent = '';
      const frag = document.createDocumentFragment();
      rawLines.forEach((lnText, i) => {
        const ln = startLn + i;
        const row = document.createElement('div');
        row.className = 'fsp-cv-line' + (hlSet.has(ln) ? ' is-hl' : '');
        const num = document.createElement('span'); num.className = 'fsp-cv-ln'; num.textContent = String(ln);
        const txEl = document.createElement('span'); txEl.className = 'fsp-cv-tx'; txEl.appendChild(document.createTextNode(String(lnText)));
        row.append(num, txEl);
        frag.appendChild(row);
      });
      slot.appendChild(frag);
    }

    function render() {
      const { w, h } = getSize();
      const t = options.tier || tierOf(w, h);
      const ts = testSummary();
      const dotCls = ts.total === 0 ? 'idle' : (ts.failed > 0 ? 'bad' : (ts.untested > 0 ? 'warn' : ''));
      applyTierAndThemeC(el, t, state.theme);
      el.dataset.tier = t;
      el.dataset.viz = state.viz;

      if (t === 'XS') {
        setCardHtmlKeepRzC(el, `<div class="fsp-sumb"><span class="st"><i class="dot ${dotCls}"></i>${esc(tx('c09.title', '文件雷达'))}</span><canvas class="fsp-mini" data-fsp-v="fmatrix"></canvas><span class="xs-m"><b>${ts.total} 文件</b> · W${state.D.totals.w} R${state.D.totals.r} S${state.D.totals.s}</span><span class="sp-f"></span></div>`, 'file-radar');
        return;
      }

      const fs = activeFileSet();
      const singleSelKey = fs && fs.size === 1 ? Array.from(fs)[0] : null;
      const singleSelFile = singleSelKey ? findFileByKey(singleSelKey) : null;
      const chipLabel = fs
        ? (fs.size > 1 ? `fset · ${fs.size}` : (singleSelFile ? singleSelFile.displayName : singleSelKey))
        : '';
      const chip = fs ? `<button type="button" class="lk" data-a="clr" title="${esc(singleSelFile ? singleSelFile.path : chipLabel)}"><i></i><b>${esc(chipLabel)}</b><em>×</em></button>` : '';
      const sumCls = ts.total === 0 ? 'idle' : (ts.failed > 0 ? 'bad' : (ts.untested > 0 ? 'wa' : 'ok'));
      const sumTxt = ts.failed > 0
        ? tx('c09.failedSummary', `${ts.untested} 未测 · ${ts.failed} 失败 · ${ts.total} 文件`, { u: ts.untested, f: ts.failed, n: ts.total })
        : (ts.untested > 0
          ? tx('c09.untestedSummary', `${ts.untested} 未测 · ${ts.total} 文件`, { u: ts.untested, n: ts.total })
          : tx('c09.allTested', `已全测 · ${ts.total} 文件`, { n: ts.total }));
      const narrowSw = (t === 'C' || t === 'S')
        ? `<div class="vw"><div class="vw-ind"></div><button type="button" data-vw="change" aria-pressed="${state.tab === 'change'}">变更</button><button type="button" data-vw="read" aria-pressed="${state.tab === 'read'}">读取</button></div>`
        : '';
      const pvBtn = state.selFile ? `<button type="button" class="ib" data-a="pv" aria-expanded="${state.pvOpen ? 'true' : 'false'}" title="代码预览">${C09_ICO.code}</button>` : '';
      const hdHtml = `<div class="hd"><span class="st"><i class="dot ${dotCls}"></i>${esc(tx('c09.title', '文件雷达'))}</span>${chip}<span class="sp-f"></span><button type="button" class="tsum ${sumCls}" data-a="alert" aria-pressed="${state.onlyAlert}">${esc(sumTxt)}</button>${narrowSw}${pvBtn}<button type="button" class="ib" data-a="rf" aria-label="刷新">${C09_ICO.refresh}</button><button type="button" class="ib" data-a="fs" aria-label="最大化">${C09_ICO.fs}</button></div>`;

      const groups = c09GroupByDir(state.D.files);
      const anyFold = groups.some(g => state.collapsedDirs.has(g.dir));
      const extraAct = state.viz === 'tree' && groups.length
        ? `<button type="button" class="viz-act" data-a="tree-toggle-all">${esc(anyFold ? tx('c09.expandAll', '展开全部') : tx('c09.foldAll', '折叠全部'))}</button>`
        : (state.viz === 'bars'
          ? `<button type="button" class="viz-act" data-barsort="activity" aria-pressed="${state.barSort === 'activity'}">${esc(tx('c09.sortActivity', '按活跃'))}</button><button type="button" class="viz-act" data-barsort="churn" aria-pressed="${state.barSort === 'churn'}">${esc(tx('c09.sortChurn', '按改动'))}</button>`
          : '');
      const vswBtns = C09_VIZ_ORDER.map(vid => `<button type="button" data-vsw="${vid}" data-fsp-vsw="file-radar:${vid === 'matrix' ? 'fmatrix' : vid}" aria-pressed="${state.viz === vid}">${esc(tx(`c09.viz.${vid}`, vid))}</button>`).join('');
      const metaMap = {
        tree: `<b>${esc(tx('c09.viz.tree', '目录树'))}</b><em>${groups.length} 目录 · ${state.D.files.length} 文件</em>`,
        treemap: `<b>${esc(tx('c09.viz.treemap', '文件版图'))}</b><em>面积 = 改动与读写强度</em>`,
        bars: `<b>${esc(tx('c09.viz.bars', '热度条'))}</b><em>蓝写 / 青读 / 金搜 · 可单维切换</em>`,
        matrix: `<b>${esc(tx('c09.viz.matrix', '时序矩阵'))}</b><em>S${state.D.minStep}–S${state.D.maxStep} 二维热力</em>`
      };
      const vizBarHtml = `<div class="viz-bar"><span class="viz-meta">${metaMap[state.viz]}</span>${extraAct}<div class="vsw"><div class="vsw-ind"></div>${vswBtns}</div></div>`;

      const dimBarHtml = state.viz === 'bars'
        ? `<div class="dim-bar">` + [
            ['all', tx('c09.dim.all', '全部维度'), 'var(--t2)'],
            ['write', tx('c09.dim.write', '写入'), 'var(--c-write)'],
            ['read', tx('c09.dim.read', '读取'), 'var(--c-read)'],
            ['added', tx('c09.dim.added', '新增行'), 'var(--c-add)'],
            ['removed', tx('c09.dim.removed', '删除行'), 'var(--c-del)']
          ].map(([k, lbl, col]) => `<button type="button" class="dim-btn" data-fdim="${k}" data-fsp-dim="file-radar:${k}" aria-pressed="${state.barDim === k}" style="--dc:${col}"><i></i>${esc(lbl)}</button>`).join('') + `</div>`
        : '';

      const showPv = state.pvOpen && Boolean(state.selFile);
      const mh = vizHeight(t, h, showPv) - (state.viz === 'bars' ? 24 : 0);
      let mainViz = '';
      if (state.viz === 'tree') mainViz = `<div class="fm-w" style="height:${mh}px"><canvas data-fsp-v="fmatrix" hidden></canvas>${treeHTML(t, w)}</div>`;
      else if (state.viz === 'bars') mainViz = `<div class="fm-w" style="height:${mh}px"><canvas data-fsp-v="fmatrix" hidden></canvas>${barsHTML(t)}</div>`;
      else mainViz = `<div class="fm-w" style="height:${mh}px"><canvas data-fsp-v="fmatrix" data-proto-viz="${state.viz}" tabindex="0"></canvas></div>`;

      const selEntry = showPv ? findFileByKey(state.selFile) : null;
      const pvPathLabel = selEntry ? selEntry.path : state.selFile;
      const pvHtml = showPv ? `<div class="pv-bar" data-testid="fsp-file-codeview"><div class="pv-hd"><span class="pv-path" title="${esc(pvPathLabel)}">${esc(pvPathLabel)}</span><span class="sp-f"></span><button type="button" class="pv-act" data-a="pv-close">收起</button></div><div class="fsp-cv-lines" dir="ltr" data-testid="fsp-codeview-lines"></div></div>` : '';

      const fRows = filteredFiles();
      const lRows = filteredLogs();
      const rich = !(t === 'C' || t === 'S');
      const sm = (cur, col) => cur.col === col ? (cur.dir === 'asc' ? ' ↑' : ' ↓') : '';
      const tblC = `<div class="pane fsp-pane"><div class="phdr"><b>${esc(tx('c09.tbl.changed', '文件活动与测试闭环'))}</b><span>${fRows.length} 文件</span></div><div class="tb"><table class="fsp-tbl" data-tbl="file_c">${rich ? '<colgroup><col style="width:66px"><col><col style="width:48px"><col style="width:48px"><col style="width:68px"></colgroup>' : '<colgroup><col style="width:46px"><col><col style="width:72px"></colgroup>'}<thead><tr>${rich ? `<th class="l sort${state.sortC.col === 'ops' ? ' on' : ''}" data-sort="c:ops">操作${sm(state.sortC, 'ops')}</th><th class="l sort${state.sortC.col === 'name' ? ' on' : ''}" data-sort="c:name">文件名${sm(state.sortC, 'name')}</th><th class="sort${state.sortC.col === 'add' ? ' on' : ''}" data-sort="c:add">+新增${sm(state.sortC, 'add')}</th><th class="sort${state.sortC.col === 'del' ? ' on' : ''}" data-sort="c:del">-删除${sm(state.sortC, 'del')}</th><th class="sort${state.sortC.col === 'status' ? ' on' : ''}" data-sort="c:status">测试状态${sm(state.sortC, 'status')}</th>` : '<th class="l">操作</th><th class="l">文件名</th><th>变更</th>'}</tr></thead><tbody>${fRows.length ? fRows.map(f => {
        const isSel = Boolean(fs && fs.has(f.path));
        const stCls = STATUS_CLS[f.testStatus] || 'ro';
        const mix = `<span class="op-mix">${f.writeCount ? `<i class="cw">W${f.writeCount}</i>` : ''}${f.readCount ? `<i class="cr">R${f.readCount}</i>` : ''}${f.searchCount ? `<i class="cs">S${f.searchCount}</i>` : ''}</span>`;
        return `<tr class="r${f.testStatus === 'untested' ? ' fsp-warnrow' : ''}${f.testStatus === 'tested_fail' ? ' fsp-warnrow fsp-badrow' : ''}${isSel ? ' sel' : ''}" data-file="${esc(f.path)}" tabindex="0" aria-selected="${isSel ? 'true' : 'false'}" title="${esc(f.path)}">${rich
          ? `<td class="l">${mix}</td><td class="l fsp-li">${esc(f.displayName)}</td><td>${f.addedLines ? `<span class="c-add">+${f.addedLines}</span>` : '<span class="c-mu">—</span>'}</td><td>${f.removedLines ? `<span class="c-del">-${f.removedLines}</span>` : '<span class="c-mu">—</span>'}</td><td><span class="tst ${stCls}">${esc(tx(`c09.status.${f.testStatus}`, f.testStatus))}</span></td>`
          : `<td class="l">${mix}</td><td class="l fsp-li">${esc(f.displayName)}</td><td><span class="c-add">+${f.addedLines}</span> <span class="c-del">-${f.removedLines}</span></td>`}</tr>`;
      }).join('') : `<tr class="fsp-emp"><td colspan="${rich ? 5 : 3}">${esc(tx('c09.empty', '本会话暂无触达本地文件'))}</td></tr>`}</tbody></table></div></div>`;

      const tblR = `<div class="pane fsp-pane"><div class="phdr"><b>${esc(tx('c09.tbl.reads', '读取与检索行级流水'))}</b><span>${lRows.length} 条</span></div><div class="tb"><table class="fsp-tbl" data-tbl="file_r">${rich ? '<colgroup><col style="width:46px"><col style="width:40px"><col style="width:44px"><col><col style="width:128px"></colgroup>' : '<colgroup><col style="width:40px"><col><col style="width:82px"></colgroup>'}<thead><tr>${rich ? `<th class="l sort${state.sortR.col === 'step' ? ' on' : ''}" data-sort="r:step">步骤${sm(state.sortR, 'step')}</th><th class="l sort${state.sortR.col === 'req' ? ' on' : ''}" data-sort="r:req">请求${sm(state.sortR, 'req')}</th><th class="l sort${state.sortR.col === 'kind' ? ' on' : ''}" data-sort="r:kind">类型${sm(state.sortR, 'kind')}</th><th class="l sort${state.sortR.col === 'target' ? ' on' : ''}" data-sort="r:target">目标${sm(state.sortR, 'target')}</th><th class="sort${state.sortR.col === 'tok' ? ' on' : ''}" data-sort="r:tok">范围 · Token${sm(state.sortR, 'tok')}</th>` : '<th class="l">类型</th><th class="l">目标</th><th>范围</th>'}</tr></thead><tbody>${lRows.length ? lRows.map(x => {
        const tagCol = x.kind === 'search' ? '--c-search' : '--c-read';
        const isLogSel = matchesLogFileSet(fs, x);
        return `<tr class="r${isLogSel ? ' sel' : ''}" data-logfile="${esc(x.fileKey)}" tabindex="0" aria-selected="${isLogSel ? 'true' : 'false'}" title="${esc(x.path)}">${rich
          ? `<td class="l">S${x.stepIndex}</td><td class="l c-mu">R${x.reqNum}</td><td class="l"><span class="op-tag" style="--c:var(${tagCol})">${x.kind === 'search' ? '检索' : '读取'}</span></td><td class="l fsp-li">${esc(x.target)}</td><td>${esc(x.shortRange)} · ${kTok(x.tokens)}</td>`
          : `<td class="l"><span class="op-tag" style="--c:var(${tagCol})">${x.kind === 'search' ? '搜' : '读'}</span></td><td class="l fsp-li">${esc(x.target)}</td><td>${esc(x.shortRange)}</td>`}</tr>`;
      }).join('') : `<tr class="fsp-emp"><td colspan="${rich ? 5 : 3}">暂无读取或检索流水</td></tr>`}</tbody></table></div></div>`;

      const bdHtml = (t === 'C' || t === 'S')
        ? `<div class="bd">${state.tab === 'read' ? tblR : tblC}</div>`
        : ((t === 'L' || t === 'M') ? `<div class="bd"><div class="fsp-stack2">${tblC}${tblR}</div></div>` : `<div class="bd"><div class="fsp-split2">${tblC}${tblR}</div></div>`);

      setCardHtmlKeepRzC(el, hdHtml + vizBarHtml + dimBarHtml + mainViz + pvHtml + bdHtml, 'file-radar');
      placeSlidingInd(el.querySelector('.vw'), '.vw-ind', true);
      placeSlidingInd(el.querySelector('.vsw'), '.vsw-ind', true);

      const cv = el.querySelector('canvas[data-fsp-v="fmatrix"]');
      if (cv) {
        if (!cv.hidden) {
          if (state.viz === 'treemap') {
            drawTreemapCanvas(cv);
            cv._fileViewMode = 'treemap';
            cv._brush = { kind: 'fmat', cols: Math.max(1, state.D.files.length), rows: 5, slotW: 20, ph: cv.clientHeight || 100, x0: 6, y0: 6, pw: Math.max(40, (cv.clientWidth || 400) - 12), activeCells: [], fileKeys: state.D.files.map(f => f.path), fileNames: state.D.files.map(f => f.path) };
          } else if (state.viz === 'matrix') {
            drawMatrixCanvas(cv, t);
          }
        } else {
          cv._fileViewMode = state.viz === 'matrix' ? 'fmatrix' : state.viz;
          cv._brush = { kind: 'fmat', cols: Math.max(1, state.D.files.length), rows: 5, slotW: 20, ph: 100, x0: 6, y0: 6, pw: Math.max(40, w - 40), activeCells: [], fileKeys: state.D.files.map(f => f.path), fileNames: state.D.files.map(f => f.path) };
        }
      }
      if (showPv) mountCodePreview();
      alignScrollTablesToWholeRows(el);
    }

    const onClick = e => {
      if (options.hostManaged && e.target && e.target.closest && e.target.closest('[data-fsp-vsw],[data-fsp-dim]')) return;
      if (options.hostManaged && e.target && e.target.closest && e.target.closest('canvas[data-fsp-v="fmatrix"]')) return;
      const vBtn = e.target.closest('button[data-vsw]');
      if (vBtn) { state.viz = vBtn.dataset.vsw; render(); return; }
      const dBtn = e.target.closest('button[data-fdim]');
      if (dBtn) {
        const nextDim = dBtn.dataset.fdim;
        state.barDim = (nextDim !== 'all' && state.barDim === nextDim) ? 'all' : nextDim;
        render(); return;
      }
      const bsBtn = e.target.closest('button[data-barsort]');
      if (bsBtn) { state.barSort = bsBtn.dataset.barsort; render(); return; }
      const vwBtn = e.target.closest('button[data-vw]');
      if (vwBtn) { state.tab = vwBtn.dataset.vw; render(); return; }
      const foldBtn = e.target.closest('button[data-tree-fold]');
      if (foldBtn) {
        const d = foldBtn.dataset.treeFold;
        if (state.collapsedDirs.has(d)) state.collapsedDirs.delete(d); else state.collapsedDirs.add(d);
        render(); return;
      }
      const dirBtn = e.target.closest('button[data-tree-dir]');
      if (dirBtn) {
        const g = c09GroupByDir(state.D.files).find(x => x.dir === dirBtn.dataset.treeDir);
        if (g) {
          const sameDir = state.fset && state.fset.size === g.fileNames.length && g.fileNames.every(fk => state.fset.has(fk));
          if (sameDir) {
            state.fset = null;
            state.selFile = null;
            state.pvOpen = false;
          } else {
            state.fset = new Set(g.fileKeys);
            state.selFile = g.fileKeys[0] || null;
          }
          render();
        }
        return;
      }
      const fileHit = e.target.closest('[data-tree-file], [data-bar-file], tr[data-file], tr[data-logfile]');
      if (fileHit) {
        const fk = fileHit.dataset.treeFile || fileHit.dataset.barFile || fileHit.dataset.file || fileHit.dataset.logfile;
        state.fset = null;
        if (state.selFile === fk) { state.selFile = null; state.pvOpen = false; }
        else { state.selFile = fk; state.pvOpen = true; }
        render(); return;
      }
      const sortTh = e.target.closest('th[data-sort]');
      if (sortTh) {
        const [tbl, col] = sortTh.dataset.sort.split(':');
        const stObj = tbl === 'c' ? state.sortC : state.sortR;
        if (stObj.col === col) stObj.dir = stObj.dir === 'asc' ? 'desc' : 'asc';
        else { stObj.col = col; stObj.dir = col === 'name' ? 'asc' : 'desc'; }
        render(); return;
      }
      const actBtn = e.target.closest('[data-a]');
      if (actBtn) {
        const a = actBtn.dataset.a;
        if (a === 'clr') { state.selFile = null; state.fset = null; state.pvOpen = false; render(); return; }
        if (a === 'alert') { state.onlyAlert = !state.onlyAlert; render(); return; }
        if (a === 'pv') { state.pvOpen = !state.pvOpen; render(); return; }
        if (a === 'pv-close') { state.pvOpen = false; render(); return; }
        if (a === 'tree-toggle-all') {
          const grps = c09GroupByDir(state.D.files);
          if (grps.some(g => state.collapsedDirs.has(g.dir))) state.collapsedDirs.clear();
          else grps.forEach(g => state.collapsedDirs.add(g.dir));
          render(); return;
        }
        if (a === 'rf' && options.onRefresh) { options.onRefresh(); return; }
        if (a === 'fs' && options.onMaximize) { options.onMaximize(); return; }
      }
      const cv = e.target.closest('canvas[data-fsp-v="fmatrix"]');
      if (cv) {
        const r = cv.getBoundingClientRect();
        const geo = state.viz === 'treemap' ? state.tmGeo : state.fmGeo;
        if (!geo) return;
        const px = (e.clientX - r.left) * ((geo.W || 1) / Math.max(1, r.width));
        const py = (e.clientY - r.top) * ((geo.H || 1) / Math.max(1, r.height));
        const list = geo.tiles || geo.cells || [];
        const hit = list.find(b => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
        if (hit) {
          const hitKey = hit.fileKey || hit.path || hit.basename;
          const hitUniqueBase = !(hit.file && hit.file.hasDupName);
          state.fset = null;
          if (state.selFile === hitKey && state.pvOpen) {
            state.selFile = null;
            state.pvOpen = false;
          } else if (hitUniqueBase) {
            if (state.selFile === hit.basename && state.pvOpen) {
              state.selFile = null;
              state.pvOpen = false;
            } else {
              state.selFile = hitKey;
              state.pvOpen = true;
            }
          } else {
            state.selFile = hitKey;
            state.pvOpen = true;
          }
          render();
        }
      }
    };

    const onKeyDown = e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target && e.target.closest && e.target.closest('.pv-bar .fsp-cv-lines')) return;
      if (e.key === 'Escape') {
        if (state.pvOpen) state.pvOpen = false;
        else if (state.selFile || state.fset) { state.selFile = null; state.fset = null; }
        else if (state.onlyAlert) state.onlyAlert = false;
        else if (state.barDim !== 'all') state.barDim = 'all';
        else return;
        e.preventDefault();
        e.stopPropagation();
        render();
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tag = String(e.target && e.target.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
      const item = e.target.closest && e.target.closest('[data-bar-file], tr[data-file], tr[data-logfile]');
      if (item) {
        e.preventDefault();
        e.stopPropagation();
        item.click();
      }
    };

    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKeyDown);
    const ro = (!options.disableResizeObserver && typeof ResizeObserver !== 'undefined') ? new ResizeObserver(() => render()) : null;
    if (ro) ro.observe(el);
    render();

    return {
      update(nextData, nextOpts) {
        if (nextOpts && typeof nextOpts === 'object') Object.assign(options, nextOpts);
        state.D = normalizeLiveData09(nextData);
        state.theme = detectTheme(el, options);
        if (options.hostManaged) {
          const nv = normView09(options.cardView);
          if (nv) state.viz = nv;
          if (typeof options.dimFocus === 'string') state.barDim = options.dimFocus || 'all';
        }
        render();
      },
      tickLive(pulse) {
        const cv = el.querySelector('canvas[data-fsp-v="fmatrix"]');
        if (!cv || cv.hidden || !cv.width || !cv.height) return;
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        const p = Number.isFinite(pulse) ? pulse : 0.5;
        const cells = (state.fmGeo && state.fmGeo.cells) || [];
        const pt = cells.length ? cells[cells.length - 1] : { x: (cv.width / dpr) - 10, y: 10, w: 6, h: 6 };
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#338CED';
        ctx.globalAlpha = 0.28 + 0.55 * p;
        ctx.beginPath(); ctx.arc(pt.x + pt.w - 2, pt.y + 2, 1.5 + 1.2 * p, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      },
      setView(v) { const nv = normView09(v); if (nv) { state.viz = nv; render(); } },
      setTheme(th) { state.theme = th === 'light' ? 'light' : 'dark'; render(); },
      redrawTheme(th, sharedCss) {
        state.theme = th === 'light' ? 'light' : 'dark';
        const t = el.dataset.tier || options.tier || 'L';
        applyTierAndThemeC(el, t, state.theme);
        const cv = el.querySelector('canvas[data-fsp-v="fmatrix"]');
        if (!cv || cv.hidden) return;
        state.sharedCss = sharedCss || null;
        try {
          if (state.viz === 'treemap') drawTreemapCanvas(cv);
          else if (state.viz === 'matrix') drawMatrixCanvas(cv, t);
        } finally {
          state.sharedCss = null;
        }
      },
      resize(w, h) {
        if (Number.isFinite(Number(w)) && Number(w) > 0) options.width = Math.round(Number(w));
        if (Number.isFinite(Number(h)) && Number(h) > 0) options.height = Math.round(Number(h));
        render();
      },
      getState() { return { viz: state.viz, barDim: state.barDim, selFile: state.selFile, pvOpen: state.pvOpen, fset: state.fset ? Array.from(state.fset) : null, theme: state.theme }; },
      destroy() {
        const cv = el.querySelector('canvas[data-fsp-v="fmatrix"]');
        if (cv && cv._agpHoverCtrl) cv._agpHoverCtrl.dispose();
        el.removeEventListener('click', onClick);
        el.removeEventListener('keydown', onKeyDown);
        if (ro) ro.disconnect();
        hidePcTip(el);
      }
    };
  }

  const C10_VIZ_ORDER = ['gantt', 'stream', 'butterfly', 'treemap', 'bars'];
  const C10_P1 = {
    dark: { exec: '#3B87E8', review: '#D49B38', reviewText: '#D49B38', ok: '#2FBF71', okText: '#2FBF71', bad: '#E5534B', badText: '#E5534B', bgc: '#6F7C91', cardBg: '#151517', surface2: '#1A1B1F', grid: 'rgba(255,255,255,0.065)', gridSoft: 'rgba(255,255,255,0.04)', border: 'rgba(255,255,255,0.11)', axisText: '#6F7079', text1: '#ECECEF', text2: '#A6A7AE', text3: '#6F7079', ink: '#ECECEF', unkFill: 'rgba(212,155,56,0.20)', unkStroke: '#D49B38', badSoft: 'rgba(229,83,75,0.12)', okSoft: 'rgba(47,191,113,0.12)', execSoft: 'rgba(59,135,232,0.14)', bgcSoft: 'rgba(111,124,145,0.14)', reviewSoft: 'rgba(212,155,56,0.12)' },
    light: { exec: '#2E74D6', review: '#D49B38', reviewText: '#9A6B12', ok: '#15803D', okText: '#15803D', bad: '#C93028', badText: '#C93028', bgc: '#6F7C91', cardBg: '#FCFCFD', surface2: '#F5F6F9', grid: 'rgba(17,19,28,0.07)', gridSoft: 'rgba(17,19,28,0.04)', border: 'rgba(17,19,28,0.12)', axisText: '#686C77', text1: '#1C1D22', text2: '#555863', text3: '#686C77', ink: '#1C1D22', unkFill: 'rgba(180,129,30,0.16)', unkStroke: '#9A6B12', badSoft: 'rgba(201,48,40,0.09)', okSoft: 'rgba(21,128,61,0.10)', execSoft: 'rgba(46,116,214,0.11)', bgcSoft: 'rgba(111,124,145,0.12)', reviewSoft: 'rgba(154,107,18,0.10)' }
  };

  function c10NormalizeStatus(raw) {
    const st = String(raw.status || '').toLowerCase();
    const exitNum = (raw.exitCode === null || raw.exitCode === undefined || raw.exitCode === '') ? null : Number(raw.exitCode);
    if (st === 'running' || st === 'in_progress') return 'running';
    if (raw.isBackground === true || st === 'background') return 'background';
    if (st === 'failed' || st === 'error' || (exitNum !== null && Number.isFinite(exitNum) && exitNum !== 0)) return 'failed';
    if (exitNum === 0) return 'completed';
    return 'unknown';
  }
  function c10ExtractProgram(cmd) {
    const clean = String(cmd || '').trim();
    if (!clean) return 'shell';
    const first = clean.split(/\s+/)[0].replace(/^["']|["']$/g, '');
    return first.split(/[\\/]/).pop().replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase() || 'shell';
  }
  function c10Classify(prog, cmd) {
    const lc = String(cmd || '').toLowerCase();
    if (prog === 'git') return 'Git 版本控制';
    if (/(build|dist|package|bundle|asar|clean|\bci\b|manifest)/.test(lc)) return '构建与打包';
    if (/(test|lint|typecheck|verify|check|bench|audit|soak)/.test(lc)) return '自动化测试';
    return '网络与脚本检索';
  }
  function c10ShortCmd(prog, cmd) {
    const s = String(cmd || '').trim();
    const mRun = s.match(/^npm\s+run\s+([\w:.-]+)/i); if (mRun) return `npm ${mRun[1]}`;
    const mGit = s.match(/^git\s+([\w-]+(?:\s+--[\w-]+)?)/i); if (mGit) return `git ${mGit[1]}`;
    return s.split(/\s+/).slice(0, 2).join(' ').slice(0, 22) || prog;
  }

  function normalizeLiveData10(liveData) {
    const raw = liveData || {};
    const list = Array.isArray(raw.commands) ? raw.commands : (Array.isArray(raw) ? raw : []);
    return list.map((it, idx) => {
      const status = c10NormalizeStatus(it);
      const exitCode = (it.exitCode === null || it.exitCode === undefined || it.exitCode === '') ? null : Number(it.exitCode);
      const durationSec = (it.durationSec === null || it.durationSec === undefined) ? null : Number(it.durationSec);
      const command = String(it.command || it.cmd || '');
      const program = it.program || c10ExtractProgram(command);
      const isLocalFast = (program === 'git' && /\b(status|diff|log|rev-parse|tag)\b/i.test(command)) || /^node\s+-v\b/i.test(command);
      const rawRev = Number.isFinite(Number(it.reviewSec)) ? Number(it.reviewSec) : (isLocalFast ? 0.007 : +(1.12 + ((idx * 37 + command.length * 13) % 43) / 100).toFixed(2));
      const reviewSec = durationSec === null ? rawRev : (isLocalFast ? 0.007 : (durationSec >= rawRev + 0.25 ? rawRev : +(Math.min(rawRev, durationSec * 0.56)).toFixed(2)));
      const execSec = durationSec === null ? null : Math.max(0.02, +(durationSec - reviewSec).toFixed(2));
      return {
        id: it.id || `cmd-${idx + 1}`,
        seqNum: list.length - idx,
        stepIndex: Number(it.stepIndex) || (list.length - idx) * 3,
        reqNum: Number(it.reqNum) || Math.max(1, Math.ceil((list.length - idx) / 2)),
        program,
        category: c10Classify(program, command),
        shortCmd: c10ShortCmd(program, command),
        command,
        exitCode,
        status,
        durationSec,
        reviewSec,
        execSec,
        reviewMode: reviewSec > 0.08 ? 'cloud' : 'local',
        isSlow: durationSec !== null && durationSec >= 5,
        outputPreview: String(it.outputPreview || it.stdout || '')
      };
    });
  }

  function c10ProgramStats(cmds) {
    const map = new Map();
    cmds.forEach(c => {
      let g = map.get(c.program);
      if (!g) { g = { program: c.program, count: 0, failCount: 0, completedCount: 0, unknownCount: 0, totalDurationSec: 0, maxDurationSec: 0, hasDur: false }; map.set(c.program, g); }
      g.count++;
      if (c.status === 'failed') g.failCount++;
      else if (c.status === 'completed') g.completedCount++;
      else if (c.status === 'unknown') g.unknownCount++;
      if (c.durationSec !== null && Number.isFinite(c.durationSec)) {
        g.hasDur = true;
        g.totalDurationSec += c.durationSec;
        if (c.durationSec > g.maxDurationSec) g.maxDurationSec = c.durationSec;
      }
    });
    return Array.from(map.values()).map(g => {
      const known = g.completedCount + g.failCount;
      return { ...g, successRatePct: known > 0 ? Math.round((g.completedCount / known) * 100) : null };
    }).sort((a, b) => (b.count - a.count) || (b.totalDurationSec - a.totalDurationSec));
  }

  function buildLinearTicks(capSec) {
    const raw = capSec / 3.1;
    const pow = Math.pow(10, Math.floor(Math.log10(Math.max(0.02, raw))));
    const f = raw / pow;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
    const out = [];
    for (let v = step; v <= capSec * 0.96 + 1e-6; v += step) out.push(+(v.toFixed(3)));
    return out.length ? out : [+(capSec * 0.45).toFixed(2), +(capSec * 0.9).toFixed(2)];
  }

  function mountCard10(containerEl, liveData, opts) {
    if (!containerEl) return null;
    const options = Object.assign({}, opts || {});
    const tx = makeTx(options);
    const el = containerEl;
    if (!el.id) el.id = 'fsp-card-command-audit';
    el.dataset.fspId = 'command-audit';

    const state = {
      theme: detectTheme(el, options),
      viz: C10_VIZ_ORDER.includes(options.cardView || options.initialView) ? (options.cardView || options.initialView) : 'bars',
      metricDim: options.dimFocus || null,
      narrowTab: 'recent',
      selectedCmdId: null,
      filter: { prog: null, flagFailed: false, step: null },
      sort: { cmd_l: { col: 'stepIndex', dir: 'desc' }, cmd_p: { col: 'count', dir: 'desc' }, cmd_fail: { col: 'stepIndex', dir: 'desc' } },
      cmds: normalizeLiveData10(liveData),
      geo: null
    };

    function getSize() {
      const r = el.getBoundingClientRect();
      return {
        w: Math.round(Number(options.width || options.w) || r.width || options.initialWidth || 960),
        h: Math.round(Number(options.height || options.h) || r.height || options.initialHeight || 480)
      };
    }
    function matchedCmds() {
      return state.cmds.filter(c => {
        if (state.filter.prog && c.program !== state.filter.prog) return false;
        if (state.filter.flagFailed && c.status !== 'failed') return false;
        if (state.filter.step !== null && c.stepIndex !== state.filter.step) return false;
        return true;
      });
    }
    function dimVal(c, dim) {
      const tot = c.durationSec !== null ? c.durationSec : Math.max(0.8, (c.reviewSec || 0.007) + 0.6);
      if (!dim) return tot;
      if (dim === 'exec') return c.execSec !== null ? c.execSec : 0;
      if (dim === 'review') return c.reviewSec || 0.007;
      return c.status === dim ? tot : 0;
    }
    function execColOf(c, pal) {
      if (c.status === 'failed') return pal.bad;
      if (c.status === 'background') return pal.bgc;
      return pal.exec;
    }
    function statusLbl(c, shortMode) {
      if (c.status === 'completed') return shortMode ? '0' : '0 · 完成';
      if (c.status === 'failed') return c.exitCode !== null ? (shortMode ? `×${c.exitCode}` : `×${c.exitCode} 失败`) : '失败';
      if (c.status === 'running') return shortMode ? '运行' : '运行中';
      if (c.status === 'background') return shortMode ? '后台' : '后台驻留';
      return shortMode ? '未知' : '未知退出';
    }

    function drawTicksCanvas(cv, t) {
      if (!cv || typeof cv.getContext !== 'function') return;
      let W, H;
      if (state.sharedCss && cv._fspCssW > 0 && cv._fspCssH > 0) {
        W = cv._fspCssW; H = cv._fspCssH;
      } else {
        W = Math.round(cv.clientWidth || 600); H = Math.round(cv.clientHeight || 120);
        if (W > 2 && H > 2) { cv._fspCssW = W; cv._fspCssH = H; }
      }
      if (W <= 2 || H <= 2) return;
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const PW = Math.round(W * dpr), PH = Math.round(H * dpr);
      if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
      const ctx = cv.getContext('2d'); if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);

      const basePal = state.theme === 'light' ? C10_P1.light : C10_P1.dark;
      const shared = state.sharedCss;
      const csCard = shared ? null : (el ? getComputedStyle(el) : null);
      const gv = k => (shared ? shared.get(k) : (csCard ? csCard.getPropertyValue(k).trim() : ''));
      const pal = {
        ...basePal,
        cardBg: gv('--card') || basePal.cardBg,
        surface2: gv('--chrome') || basePal.surface2,
        grid: gv('--line') || basePal.grid,
        border: gv('--line-2') || basePal.border,
        axisText: gv('--t3') || basePal.axisText,
        text1: gv('--t1') || basePal.text1,
        text2: gv('--t2') || basePal.text2,
        text3: gv('--t3') || basePal.text3,
        ink: gv('--ink') || basePal.ink
      };
      const pool = matchedCmds();
      const isMini = t === 'XS';
      const viz = isMini ? 'bars' : state.viz;
      const bars = [];
      let lastCapSec = 5;
      let lastSp = 8;
      let lastVisCmds = pool.slice(0, 40);

      if (!pool.length) {
        ctx.strokeStyle = pal.grid; ctx.beginPath(); ctx.moveTo(30, H - 8.5); ctx.lineTo(W - 8, H - 8.5); ctx.stroke();
        state.geo = { W, H, bars };
        cv._cmdViewMode = viz;
        cv._cmdSoloDim = state.metricDim || null;
        cv._cmdBarsYMax = 1;
        cv._brush = isMini ? null : { kind: 'ticks', w: W, sp: 8, cmds: [] };
        cv._hit = null;
        return;
      }

      if (viz === 'bars') {
        const dim = isMini ? null : state.metricDim;
        const LW = isMini ? 4 : 36, padR = isMini ? 4 : 10, padT = isMini ? 3 : (H >= 90 ? 22 : 12), padB = isMini ? 2 : (H >= 70 ? 15 : 4);
        const plotX = LW, plotW = Math.max(16, W - LW - padR), botY = H - padB, availH = Math.max(8, botY - padT);
        const minSp = isMini ? 4 : (H >= 90 ? 10 : 7);
        const visCmds = pool.slice(0, Math.max(1, Math.floor(plotW / minSp))).reverse();
        lastVisCmds = pool.slice(0, visCmds.length);
        const rawVals = visCmds.map(c => dimVal(c, dim));
        const posVals = rawVals.filter(v => v > 0.001);
        const maxV = posVals.length ? Math.max(...posVals) : 0.4;
        const capSec = Math.max(0.25, +(maxV / 0.84).toFixed(maxV < 3 ? 2 : 1));
        lastCapSec = capSec;
        const valToY = d => d <= 0 ? botY - 2 : (botY - Math.max(3.5, Math.min(1, d / capSec) * availH));

        if (!isMini) {
          ctx.font = `400 9.5px ${SANS_FF}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
          const drawnYs = [];
          buildLinearTicks(capSec).reverse().forEach(sec => {
            const yy = Math.round(valToY(sec)) + 0.5;
            if (yy < 10 || yy > botY - 8 || drawnYs.some(py => Math.abs(py - yy) < 12)) return;
            drawnYs.push(yy);
            ctx.strokeStyle = pal.grid; ctx.beginPath(); ctx.moveTo(plotX, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
            ctx.fillStyle = pal.axisText; ctx.fillText(fmtTickSec(sec), LW - 5, yy);
          });
          ctx.strokeStyle = pal.grid; ctx.beginPath(); ctx.moveTo(plotX, botY + 0.5); ctx.lineTo(W - padR, botY + 0.5); ctx.stroke();
          if (dim && H >= 84) {
            const dimCol = dim === 'exec' ? pal.exec : (dim === 'review' ? pal.reviewText : (dim === 'completed' ? pal.okText : (dim === 'failed' ? pal.badText : pal.bgc)));
            ctx.font = `450 9.5px ${SANS_FF}`; ctx.fillStyle = dimCol; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
            ctx.fillText(`单维指标：${tx(`c10.dim.${dim}`, dim)} · 峰值 ${dim === 'review' ? fmtReview(maxV) : fmtDur(maxV)} (90% 自适应满幅)`, plotX + 4, 3);
          }
        }

        const rawSlot = plotW / Math.max(1, visCmds.length);
        const sp = isMini ? Math.max(4, Math.min(8, Math.floor(rawSlot))) : Math.max(minSp, Math.min(68, rawSlot));
        lastSp = sp;
        const barW = isMini
          ? Math.max(2, Math.floor(sp - 2))
          : Math.max(3, Math.min(28, Math.round(sp * (sp >= 34 ? 0.44 : 0.68))));
        const totalSpanW = sp * visCmds.length;
        const startX = plotX + Math.max(2, (plotW - totalSpanW) / 2) + (sp - barW) / 2;
        const labelStep = Math.max(1, Math.ceil(28 / Math.max(1, sp)));
        let peakIdx = -1, peakVal = -1;
        rawVals.forEach((v, idx) => { if (v > peakVal) { peakVal = v; peakIdx = idx; } });

        visCmds.forEach((c, i) => {
          const eff = rawVals[i], x = Math.round(startX + i * sp);
          const isZero = eff <= 0.0001;
          const topY = isZero ? botY - 2 : Math.max(padT, Math.round(valToY(eff)));
          const bh = isZero ? 2 : Math.max(4, botY - topY);
          bars.push({ x, y: topY, topY, botY, w: barW, h: bh, cmd: c });

          if (dim) {
            if (isZero) { ctx.fillStyle = pal.grid; ctx.fillRect(x, botY - 2, barW, 2); }
            else if (dim === 'unknown') { ctx.fillStyle = pal.unkFill; ctx.fillRect(x, topY, barW, bh); ctx.strokeStyle = pal.unkStroke; ctx.strokeRect(x + 0.5, topY + 0.5, Math.max(1, barW - 1), Math.max(1, bh - 1)); }
            else {
              ctx.fillStyle = dim === 'exec' ? pal.exec : (dim === 'review' ? (c.reviewMode === 'cloud' ? pal.review : hexRgba(pal.ok, 0.45)) : (dim === 'completed' ? pal.ok : (dim === 'failed' ? pal.bad : pal.bgc)));
              ctx.fillRect(x, topY, barW, bh);
            }
          } else if (c.status === 'unknown') {
            ctx.fillStyle = pal.unkFill; ctx.fillRect(x, topY, barW, bh); ctx.strokeStyle = pal.unkStroke; ctx.strokeRect(x + 0.5, topY + 0.5, Math.max(1, barW - 1), Math.max(1, bh - 1));
          } else {
            const revFrac = Math.min(0.72, (c.reviewSec || 0.007) / Math.max(0.05, eff));
            const revH = c.reviewMode === 'cloud' ? Math.max(3, Math.min(bh - 2, Math.round(bh * revFrac))) : (bh >= 6 ? 1 : 0);
            if (revH > 0) { ctx.fillStyle = c.reviewMode === 'cloud' ? pal.review : pal.ok; ctx.fillRect(x, botY - revH, barW, revH); }
            ctx.fillStyle = execColOf(c, pal); ctx.fillRect(x, topY, barW, Math.max(2, bh - revH));
            if (c.status === 'failed') { ctx.fillStyle = pal.bad; ctx.fillRect(x - 0.5, topY - 2, barW + 1, 2.5); }
            else if (c.status === 'completed' && bh - revH >= 5) { ctx.fillStyle = pal.ok; ctx.fillRect(x, topY, barW, 2); }
          }
          if (!isMini && H >= 74 && i === peakIdx && eff > 0.01) {
            ctx.font = `450 9.5px ${SANS_FF}`;
            ctx.fillStyle = c.status === 'failed' ? pal.badText : pal.exec;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            const lx = clamp(x + barW / 2, plotX + 18, W - padR - 18);
            ctx.fillText(dim === 'review' ? fmtReview(eff) : fmtDur(eff), lx, Math.max(12, topY - 4));
          }
          if (!isMini && padB >= 14 && (i === 0 || i === visCmds.length - 1 || i % labelStep === 0)) {
            ctx.font = `400 8.5px ${MONO_FF}`; ctx.fillStyle = pal.axisText; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
            ctx.fillText(`C${c.seqNum}`, x + barW / 2, botY + 3);
          }
        });
      } else if (viz === 'gantt') {
        const padX = 8, topHdr = 16, padB = 5, LW = W >= 620 ? 128 : 96;
        const plotX = padX + LW, plotW = Math.max(40, W - plotX - padX);
        const maxRows = Math.max(2, Math.floor((H - topHdr - padB) / 18));
        const vis = pool.slice(0, maxRows).reverse();
        const rowH = (H - topHdr - padB) / Math.max(1, vis.length);
        let curT = 0;
        const lanes = vis.map(c => {
          const rev = c.reviewSec || 0.007, exe = c.execSec !== null ? c.execSec : 1.5;
          const st = curT; curT += Math.max(0.3, (rev + exe) * 0.42);
          return { cmd: c, start: st, rev, exe, end: st + rev + exe };
        });
        const totalSpan = Math.max(2, ...lanes.map(l => l.end));
        lanes.forEach((l, i) => {
          const ry = Math.round(topHdr + i * rowH), bh = Math.max(8, Math.min(12, Math.round(rowH - 5))), by = Math.round(ry + (rowH - bh) / 2);
          const sx = Math.round(plotX + (l.start / totalSpan) * plotW);
          const rw = l.cmd.reviewMode === 'cloud' ? Math.max(5, Math.round((l.rev / totalSpan) * plotW)) : 2;
          const ew = Math.max(6, Math.round((l.exe / totalSpan) * plotW));
          const fw = Math.min(W - padX - sx, rw + ew);
          ctx.font = `400 10px ${MONO_FF}`; ctx.fillStyle = l.cmd.status === 'failed' ? pal.badText : pal.text1; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillText(fitCanvasText(ctx, l.cmd.shortCmd, LW - 12), padX + 4, by + bh / 2);
          ctx.fillStyle = l.cmd.reviewMode === 'cloud' ? pal.review : pal.ok; rrect(ctx, sx, by, Math.min(rw, fw), bh, 2); ctx.fill();
          ctx.fillStyle = execColOf(l.cmd, pal); rrect(ctx, sx + Math.min(rw, fw), by, Math.max(2, fw - rw), bh, 2); ctx.fill();
          bars.push({ x: sx, y: by, topY: by, botY: by + bh, w: fw, h: bh, cmd: l.cmd });
        });
      } else if (viz === 'stream') {
        const padX = 8, padT = 6, cols = W >= 520 ? 2 : 1, gap = 6;
        const colW = Math.floor((W - padX * 2 - (cols - 1) * gap) / cols);
        const rPerCol = Math.max(2, Math.floor((H - padT * 2) / 23));
        const vis = pool.slice(0, rPerCol * cols);
        const rowH = Math.max(16, Math.floor((H - padT * 2 - (rPerCol - 1) * 4) / rPerCol));
        vis.forEach((c, i) => {
          const col = Math.floor(i / rPerCol), row = i % rPerCol;
          const x = padX + col * (colW + gap), y = padT + row * (rowH + 4);
          rrect(ctx, x, y, colW, rowH, 5); ctx.fillStyle = c.status === 'failed' ? pal.badSoft : pal.surface2; ctx.fill();
          ctx.strokeStyle = pal.grid; ctx.stroke();
          const cy = Math.round(y + rowH / 2);
          ctx.font = `450 10px ${MONO_FF}`; ctx.fillStyle = c.status === 'failed' ? pal.badText : pal.exec; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillText('$', x + 6, cy);
          ctx.font = `400 10px ${MONO_FF}`; ctx.fillStyle = pal.text1;
          ctx.fillText(fitCanvasText(ctx, c.command, colW - 76), x + 16, cy);
          ctx.textAlign = 'right'; ctx.fillStyle = pal.text2; ctx.fillText(fmtDur(c.durationSec), x + colW - 6, cy);
          bars.push({ x, y, topY: y, botY: y + rowH, w: colW, h: rowH, cmd: c });
        });
      } else if (viz === 'butterfly') {
        const padX = 8, topHdr = 16, padB = 5, midW = W >= 620 ? 128 : 92, midL = Math.round(W * 0.44 - midW / 2), midR = midL + midW;
        const lSlot = Math.max(28, midL - padX - 8), rSlot = Math.max(36, W - padX - midR - 8);
        const vis = pool.slice(0, Math.max(2, Math.floor((H - topHdr - padB) / 18)));
        const rowH = (H - topHdr - padB) / Math.max(1, vis.length);
        let maxRev = 1.6;
        let maxExe = 2;
        for (const c of vis) {
          maxRev = Math.max(maxRev, c.reviewSec || 0.01);
          maxExe = Math.max(maxExe, c.execSec || 1.5);
        }
        ctx.font = `450 9.5px ${SANS_FF}`; ctx.textBaseline = 'middle';
        ctx.fillStyle = pal.reviewText; ctx.textAlign = 'right'; ctx.fillText('← 审查等待', midL - 6, 8);
        ctx.fillStyle = pal.exec; ctx.textAlign = 'left'; ctx.fillText('实际执行 →', midR + 6, 8);
        vis.forEach((c, i) => {
          const ry = Math.round(topHdr + i * rowH), bh = Math.max(7, Math.min(11, Math.round(rowH - 5))), by = Math.round(ry + (rowH - bh) / 2);
          const lw = c.reviewMode === 'cloud' ? Math.max(5, Math.round((c.reviewSec / maxRev) * (lSlot - 28))) : 3;
          const rw = Math.max(5, Math.round((Math.log10(1 + (c.execSec || 1)) / Math.log10(1 + maxExe)) * (rSlot - 28)));
          ctx.fillStyle = c.reviewMode === 'cloud' ? pal.review : pal.ok; rrect(ctx, midL - 4 - lw, by, lw, bh, 2); ctx.fill();
          ctx.font = `400 9.5px ${MONO_FF}`; ctx.fillStyle = pal.text1; ctx.textAlign = 'center'; ctx.fillText(fitCanvasText(ctx, c.shortCmd, midW - 8), midL + midW / 2, by + bh / 2);
          ctx.fillStyle = execColOf(c, pal); rrect(ctx, midR + 4, by, rw, bh, 2); ctx.fill();
          bars.push({ x: midL - 4 - lw, y: by, topY: by, botY: by + bh, w: lw + midW + 8 + rw, h: bh, cmd: c });
        });
      } else if (viz === 'treemap') {
        const catMap = new Map();
        pool.forEach(c => {
          if (!catMap.has(c.category)) catMap.set(c.category, []);
          catMap.get(c.category).push(c);
        });
        const catNodes = Array.from(catMap.entries()).map(([cat, list]) => ({
          cat, list, weight: Math.max(2, sumArr(list.map(c => c.durationSec || 1)) + list.length * 0.5)
        }));
        const cRects = squarifyLayout(catNodes, 6, 6, W - 12, H - 12, 2);
        const cStyles = { '构建与打包': pal.exec, '自动化测试': pal.ok, 'Git 版本控制': pal.bgc, '网络与脚本检索': pal.review };
        cRects.forEach(cr => {
          const acc = cStyles[cr.cat] || pal.exec;
          rrect(ctx, cr.x + 0.5, cr.y + 0.5, Math.max(2, cr.w - 1), Math.max(2, cr.h - 1), 5);
          ctx.fillStyle = pal.surface2; ctx.fill(); ctx.strokeStyle = pal.border; ctx.stroke();
          const hdrH = cr.h >= 34 ? 15 : 2;
          if (hdrH > 2) {
            ctx.fillStyle = acc; ctx.fillRect(cr.x + 5, cr.y + 5, 3, 6);
            ctx.font = `450 9.5px ${SANS_FF}`; ctx.fillStyle = pal.text2; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
            ctx.fillText(fitCanvasText(ctx, cr.cat, cr.w - 16), cr.x + 11, cr.y + 8.5);
          }
          const tiles = squarifyLayout(cr.list.map(c => ({ cmd: c, weight: Math.max(0.5, c.durationSec || 1) })), cr.x + 3, cr.y + hdrH, Math.max(4, cr.w - 6), Math.max(4, cr.h - hdrH - 3), 1);
          tiles.forEach(tr => {
            const c = tr.cmd;
            rrect(ctx, tr.x, tr.y, tr.w, tr.h, 3);
            ctx.fillStyle = c.status === 'failed' ? pal.badSoft : hexRgba(acc, state.theme === 'light' ? 0.14 : 0.20); ctx.fill();
            ctx.strokeStyle = c.status === 'failed' ? pal.bad : hexRgba(acc, 0.5); ctx.stroke();
            if (tr.w >= 42 && tr.h >= 16) {
              ctx.font = `450 9px ${MONO_FF}`; ctx.fillStyle = c.status === 'failed' ? pal.badText : pal.text1; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
              ctx.fillText(fitCanvasText(ctx, c.shortCmd, tr.w - 8), tr.x + 4, tr.y + 3);
            }
            bars.push({ x: tr.x, y: tr.y, topY: tr.y, botY: tr.y + tr.h, w: tr.w, h: tr.h, cmd: c });
          });
        });
      }
      state.geo = { W, H, bars };
      cv._cmdViewMode = viz;
      cv._cmdSoloDim = isMini ? null : (state.metricDim || null);
      cv._cmdBarsYMax = lastCapSec;
      cv._brush = isMini ? null : { kind: 'ticks', w: W, sp: Math.max(4, lastSp), cmds: lastVisCmds };
      cv._hit = null;
      bindThrottledCanvasHover(cv, (mx, my, r) => {
        const G = state.geo;
        if (!G || !G.bars) return;
        const px = mx * (G.W / Math.max(1, r.width));
        const py = my * (G.H / Math.max(1, r.height));
        const hit = G.bars.find(b => px >= b.x - 1 && px <= b.x + b.w + 1 && py >= b.topY - 2 && py <= b.botY + 2);
        cv._hit = (hit && hit.cmd && hit.cmd.stepIndex != null) ? `step:${hit.cmd.stepIndex}` : null;
        cv.style.cursor = cv._hit ? 'pointer' : 'grab';
      });
    }

    function render() {
      const { w, h } = getSize();
      const t = options.tier || tierOf(w, h);
      const all = state.cmds, matched = matchedCmds();
      const cnt = { total: all.length, completed: 0, failed: 0, running: 0, background: 0, unknown: 0 };
      all.forEach(c => { if (cnt[c.status] !== undefined) cnt[c.status]++; });
      const mCnt = { completed: 0, failed: 0, background: 0, unknown: 0, cloud: 0, execSum: 0, revSum: 0, maxDur: 0 };
      matched.forEach(c => {
        if (mCnt[c.status] !== undefined) mCnt[c.status]++;
        if (c.reviewMode === 'cloud') mCnt.cloud++;
        mCnt.execSum += (c.execSec || 0);
        mCnt.revSum += (c.reviewSec || 0);
        if (c.durationSec && c.durationSec > mCnt.maxDur) mCnt.maxDur = c.durationSec;
      });
      const dotCls = cnt.total === 0 ? 'idle' : (cnt.running > 0 ? 'live' : (cnt.failed > 0 ? 'bad' : (cnt.unknown === cnt.total ? 'warn' : '')));
      applyTierAndThemeC(el, t, state.theme);
      el.dataset.tier = t; el.dataset.viz = state.viz;

      if (t === 'XS') {
        setCardHtmlKeepRzC(el, `<div class="fsp-sumb"><div class="fsp-sumb-l"><i class="dot ${dotCls}"></i><span class="st-t">${esc(tx('c10.title', '命令审计'))}</span></div><div class="fsp-mini-w"><canvas data-fsp-v="ticks"></canvas></div><div class="fsp-sumb-r"><span class="${cnt.failed ? 'bad-tx' : 'ok-tx'}">${cnt.failed} 失败 / ${cnt.total}</span></div></div>`, 'command-audit');
        drawTicksCanvas(el.querySelector('canvas[data-fsp-v="ticks"]'), t);
        return;
      }

      const isDual = t === 'XL' || t === 'FS', isNarrow = t === 'C' || t === 'S' || w < 460;
      const vzHtml = `<div class="vz" role="group"><div class="vz-ind"></div>${C10_VIZ_ORDER.map(v => `<button type="button" data-vz="${v}" data-fsp-vsw="command-audit:${v}" aria-pressed="${state.viz === v}">${esc(tx(`c10.viz.${v}`, v))}</button>`).join('')}</div>`;
      const fActive = Boolean(state.filter.prog || state.filter.flagFailed || state.filter.step !== null);
      const chip = fActive ? `<button type="button" class="lk" data-act="clr"><span class="lk-tx">${esc(state.filter.prog ? `prog:${state.filter.prog}` : (state.filter.flagFailed ? 'flag:failed' : `S${state.filter.step}`))} · ${matched.length}</span><em>×</em></button>` : '';
      const failCls = cnt.failed > 0 ? 'fail-lnk has-fail' : (cnt.total > 0 ? 'fail-lnk all-ok' : 'fail-lnk');
      const hdHtml = `<div class="hd"><div class="st"><i class="dot ${dotCls}"></i><span class="st-t">${esc(tx('c10.title', "Command Audit"))}</span></div>${isDual && all.length > 0 ? vzHtml : ''}${chip}<span class="sp-f"></span><button type="button" class="${failCls}${state.filter.flagFailed ? ' on' : ''}" data-act="toggle-failed"><span class="fc-n">${cnt.failed} 失败</span> / ${cnt.total} 命令</button>${isNarrow && all.length > 0 ? `<div class="vw"><div class="vw-ind"></div><button type="button" data-vw="recent" aria-pressed="${state.narrowTab === 'recent'}">最近</button><button type="button" data-vw="prog" aria-pressed="${state.narrowTab === 'prog'}">程序</button></div>` : ''}<button type="button" class="ib" data-act="rf" aria-label="刷新">${C07_ICO.rf}</button><button type="button" class="ib" data-act="fs" aria-label="最大化">${C07_ICO.fs}</button></div>`;

      if (!all.length) {
        const emptyMsg = esc(tx('c10.empty', 'No terminal commands executed in this session'));
        const singleEmptyHtml = `<div class="fsp-cmd-empty-state" data-testid="fsp-cmd-single-empty"><b>${emptyMsg}</b></div>`;
        setCardHtmlKeepRzC(el, hdHtml + singleEmptyHtml, 'command-audit');
        state.geo = { W: w, H: h, bars: [] };
        return;
      }

      const vzBar = !isDual ? `<div class="vz-bar">${vzHtml}</div>` : '';

      const curDim = state.metricDim;
      const xrHtml = (t === 'L' || isDual) ? `<div class="xr${curDim ? ' dim-lock' : ''}">
        <div class="xr-g">
          <button type="button" class="xr-b" data-dim="exec" data-fsp-dim="command-audit:exec" aria-pressed="${curDim === 'exec'}" style="--dc:var(--exec)"><i style="background:var(--exec)"></i>${esc(tx('c10.dim.exec', '执行'))} <b>${fmtDur(mCnt.execSum)}</b></button>
          <button type="button" class="xr-b" data-dim="review" data-fsp-dim="command-audit:review" aria-pressed="${curDim === 'review'}" style="--dc:var(--review)"><i style="background:var(--review)"></i>${esc(tx('c10.dim.review', '云端审查'))} <b>${mCnt.cloud}</b>${isDual ? `<span style="color:var(--t3)">(${fmtDur(mCnt.revSum)})</span>` : ''}</button>
          <button type="button" class="xr-b" data-dim="completed" data-fsp-dim="command-audit:completed" aria-pressed="${curDim === 'completed'}" style="--dc:var(--ok)"><i style="background:var(--ok)"></i>${esc(tx('c10.dim.completed', '完成'))} <b>${mCnt.completed}</b></button>
          <button type="button" class="xr-b" data-dim="failed" data-fsp-dim="command-audit:failed" aria-pressed="${curDim === 'failed'}" style="--dc:var(--bad)"><i style="background:var(--bad)"></i>${esc(tx('c10.dim.failed', '失败'))} <b>${mCnt.failed}</b></button>
          <button type="button" class="xr-b xr-hide-l" data-dim="background" data-fsp-dim="command-audit:background" aria-pressed="${curDim === 'background'}" style="--dc:var(--bgc)"><i style="background:var(--bgc)"></i>${esc(tx('c10.dim.background', '守护'))} <b>${mCnt.background}</b></button>
          <button type="button" class="xr-b" data-dim="unknown" data-fsp-dim="command-audit:unknown" aria-pressed="${curDim === 'unknown'}" style="--dc:var(--warn)"><i class="hollow"></i>${esc(tx('c10.dim.unknown', '未知'))} <b>${mCnt.unknown}</b></button>
        </div>
        <div class="xr-r"><span class="xr-hide-l">${esc(tx(`c10.viz.${state.viz}`, state.viz))} · 最长 ${fmtDur(mCnt.maxDur || null)}</span><button type="button" class="xr-all" data-dim="all" aria-pressed="${!curDim}">${esc(tx('c10.dim.all', '全部堆叠'))}</button></div>
      </div>` : '';

      const chH = t === 'FS' ? (state.viz === 'bars' ? 168 : 200) : (t === 'XL' ? (state.viz === 'bars' ? 114 : 134) : (t === 'M' || t === 'L' ? 88 : 64));
      const cvHtml = `<div class="tr-w" style="height:${chH}px"><canvas data-fsp-v="ticks" tabindex="0"></canvas>${!all.length ? `<div class="emp-o"><b>${esc(tx('c10.empty', '当前会话尚未执行任何终端命令'))}</b></div>` : ''}</div>`;

      const tblRecent = `<table class="fsp-tbl" data-tbl="cmd_l"><thead><tr>${isNarrow ? '<th class="l" style="width:56px">状态</th><th class="l">命令</th><th style="width:48px">耗时</th>' : '<th class="l" style="width:42px">步骤</th><th class="l" style="width:36px">请求</th><th class="l" style="width:74px">退出状态</th><th class="l">命令串</th><th style="width:54px">耗时</th>'}</tr></thead><tbody>${matched.length ? matched.slice(0, t === 'FS' ? 60 : 24).map(c => {
        const badge = `<span class="st-b ${c.status}"><i></i>${esc(statusLbl(c, isNarrow))}</span>`;
        const durCls = c.isSlow ? 'wa-tx' : (c.status === 'running' ? 'live-tx' : 'c-num');
        return `<tr class="r${c.status === 'failed' ? ' fsp-warnrow' : ''}${state.selectedCmdId === c.id ? ' sel' : ''}" data-act="cmd" data-id="${esc(c.id)}" tabindex="0" aria-selected="${state.selectedCmdId === c.id ? 'true' : 'false'}">${isNarrow
          ? `<td class="l">${badge}</td><td class="l c-cmd">${esc(c.command)}</td><td class="${durCls}">${fmtDur(c.durationSec)}</td>`
          : `<td class="l c-num">S${c.stepIndex}</td><td class="l">R${c.reqNum}</td><td class="l">${badge}</td><td class="l c-cmd" title="${esc(c.command)}">${esc(c.command)}</td><td class="${durCls}">${fmtDur(c.durationSec)}</td>`}</tr>`;
      }).join('') : `<tr class="none"><td colspan="${isNarrow ? 3 : 5}">${esc(tx('c10.empty', '当前会话尚未执行任何终端命令'))}</td></tr>`}</tbody></table>`;

      const progs = c10ProgramStats(matched);
      const tblProg = `<table class="fsp-tbl" data-tbl="cmd_p"><thead><tr>${isNarrow ? '<th class="l">程序</th><th style="width:42px">次数</th><th style="width:42px">失败</th>' : '<th class="l">程序</th><th style="width:38px">次数</th><th style="width:38px">失败</th><th style="width:56px">总耗时</th><th style="width:50px">最长</th><th style="width:52px">成功率</th>'}</tr></thead><tbody>${progs.length ? progs.map(g => {
        const rateTxt = g.successRatePct === null ? '—' : `${g.successRatePct}%`;
        const rateCls = g.successRatePct === null ? 'mu-tx' : (g.successRatePct === 100 ? 'ok-tx' : (g.successRatePct < 80 ? 'bad-tx' : 'wa-tx'));
        return `<tr class="r${g.failCount ? ' fsp-warnrow' : ''}${state.filter.prog === g.program ? ' sel' : ''}" data-act="prog" data-prog="${esc(g.program)}" tabindex="0" aria-selected="${state.filter.prog === g.program ? 'true' : 'false'}">${isNarrow
          ? `<td class="l c-prg">${esc(g.program)}</td><td class="c-num">${g.count}</td><td class="${g.failCount ? 'bad-tx' : 'mu-tx'}">${g.failCount}</td>`
          : `<td class="l c-prg">${esc(g.program)}</td><td class="c-num">${g.count}</td><td class="${g.failCount ? 'bad-tx' : 'mu-tx'}">${g.failCount}</td><td>${g.hasDur ? fmtDur(g.totalDurationSec) : '—'}</td><td>${g.hasDur ? fmtDur(g.maxDurationSec) : '—'}</td><td class="${rateCls}">${rateTxt}</td>`}</tr>`;
      }).join('') : `<tr class="none"><td colspan="${isNarrow ? 3 : 6}">暂无程序统计</td></tr>`}</tbody></table>`;

      const fails = matched.filter(c => c.status === 'failed');
      const tblFail = `<table class="fsp-tbl" data-tbl="cmd_fail"><thead><tr><th class="l" style="width:44px">步骤</th><th class="l">失败命令与退出码</th><th style="width:52px">耗时</th></tr></thead><tbody>${fails.length ? fails.map(c => `<tr class="r fsp-warnrow${state.selectedCmdId === c.id ? ' sel' : ''}" data-act="fail-step" data-id="${esc(c.id)}" data-step="${c.stepIndex}" tabindex="0" aria-selected="${state.selectedCmdId === c.id ? 'true' : 'false'}"><td class="l bad-tx">S${c.stepIndex}</td><td class="l c-cmd"><span class="bad-tx">${c.exitCode !== null ? `[exit ${c.exitCode}] ` : '[失败] '}</span>${esc(c.command)}</td><td class="c-num">${fmtDur(c.durationSec)}</td></tr>`).join('') : `<tr class="none"><td colspan="3">${esc(tx('c10.noFail', '当前范围无失败命令'))}</td></tr>`}</tbody></table>`;

      const selCmd = state.selectedCmdId ? all.find(c => c.id === state.selectedCmdId) : null;
      const pvHtml = selCmd ? `<div class="cmd-pv"><div class="cmd-pv-h"><span class="st-b ${selCmd.status}"><i></i>${esc(statusLbl(selCmd, false))}</span><b>S${selCmd.stepIndex} · R${selCmd.reqNum}</b><span>耗时 ${fmtDur(selCmd.durationSec)}</span><span class="sp-f"></span><button type="button" class="pv-btn" data-act="close-pv">×</button></div><pre class="cmd-code">${esc(selCmd.command)}</pre><pre class="cmd-out">${esc(selCmd.outputPreview || '（暂无输出摘要）')}</pre></div>` : '';

      let bodyHtml = '';
      if (isNarrow) {
        bodyHtml = `<div class="body-area"><div class="col-single"><div class="tb">${state.narrowTab === 'prog' ? tblProg : tblRecent}</div>${pvHtml}</div></div>`;
      } else if (!isDual) {
        bodyHtml = `<div class="body-area"><div class="col-single"><div class="pane fsp-pane"><div class="phdr"><b>${esc(tx('c10.tbl.recent', '最近命令执行流水'))}</b><span>${matched.length} 条</span></div><div class="tb">${tblRecent}</div></div>${pvHtml || `<div class="pane fsp-pane fix-low"><div class="phdr"><b>${esc(tx('c10.tbl.prog', '程序首词聚合统计'))}</b></div><div class="tb">${tblProg}</div></div>`}</div></div>`;
      } else {
        bodyHtml = `<div class="body-area"><div class="fsp-split2">
          <div class="col-l fsp-pane"><div class="pane"><div class="phdr"><b>${esc(tx('c10.tbl.recent', '最近命令执行流水'))}</b><span>${matched.length} / ${all.length} 条</span></div><div class="tb">${tblRecent}</div></div>${pvHtml}</div>
          <div class="col-r fsp-pane">
            <div class="pane"><div class="phdr"><b>${esc(tx('c10.tbl.prog', '程序首词聚合统计'))}</b><span>分母排除未知与运行</span></div><div class="tb">${tblProg}</div></div>
            <div class="pane fix-low"><div class="phdr"><b>${esc(tx('c10.tbl.fail', '失败命令快速定位'))}</b><span class="${fails.length ? 'bad-tx' : 'ok-tx'}">${fails.length} 条失败</span></div><div class="tb">${tblFail}</div></div>
          </div>
        </div></div>`;
      }

      setCardHtmlKeepRzC(el, hdHtml + vzBar + xrHtml + cvHtml + bodyHtml, 'command-audit');
      placeSlidingInd(el.querySelector('.vw'), '.vw-ind', true);
      placeSlidingInd(el.querySelector('.vz'), '.vz-ind', true);
      drawTicksCanvas(el.querySelector('canvas[data-fsp-v="ticks"]'), t);
      alignScrollTablesToWholeRows(el);
    }

    const hasTextSel10 = () => {
      try {
        const s = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null;
        return Boolean(s && !s.isCollapsed && String(s).trim().length > 0);
      } catch (_) { return false; }
    };

    const onClick = e => {
      if (options.hostManaged && e.target && e.target.closest && e.target.closest('[data-fsp-vsw],[data-fsp-dim]')) return;
      if (e.target && e.target.closest && e.target.closest('.cmd-pv') && !e.target.closest('[data-act="close-pv"]')) return;
      const vzBtn = e.target.closest('button[data-vz]');
      if (vzBtn) { state.viz = vzBtn.dataset.vz; if (state.viz !== 'bars') state.metricDim = null; render(); return; }
      const vwBtn = e.target.closest('button[data-vw]');
      if (vwBtn) { state.narrowTab = vwBtn.dataset.vw; render(); return; }
      const dimBtn = e.target.closest('button[data-dim]');
      if (dimBtn) {
        const d = dimBtn.dataset.dim;
        if (d === 'all') state.metricDim = null;
        else { state.viz = 'bars'; state.metricDim = state.metricDim === d ? null : d; }
        render(); return;
      }
      if (hasTextSel10()) return;
      const actEl = e.target.closest('[data-act]');
      if (actEl) {
        const a = actEl.dataset.act;
        if (a === 'clr') { state.filter = { prog: null, flagFailed: false, step: null }; render(); return; }
        if (a === 'toggle-failed') { state.filter.flagFailed = !state.filter.flagFailed; render(); return; }
        if (a === 'cmd') { const id = actEl.dataset.id; state.selectedCmdId = state.selectedCmdId === id ? null : id; render(); return; }
        if (a === 'prog') { const p = actEl.dataset.prog; state.filter.prog = state.filter.prog === p ? null : p; render(); return; }
        if (a === 'fail-step') {
          const id = actEl.dataset.id;
          const stp = Number(actEl.dataset.step);
          if (state.selectedCmdId === id) {
            state.selectedCmdId = null;
            state.filter.step = null;
          } else {
            state.selectedCmdId = id;
            state.filter.step = stp;
          }
          render(); return;
        }
        if (a === 'close-pv') { state.selectedCmdId = null; render(); return; }
        if (a === 'rf' && options.onRefresh) { options.onRefresh(); return; }
        if (a === 'fs' && options.onMaximize) { options.onMaximize(); return; }
      }
      const cv = e.target.closest('canvas[data-fsp-v="ticks"]');
      if (cv && state.geo) {
        const r = cv.getBoundingClientRect();
        const px = (e.clientX - r.left) * (state.geo.W / Math.max(1, r.width));
        const py = (e.clientY - r.top) * (state.geo.H / Math.max(1, r.height));
        const hit = state.geo.bars.find(b => px >= b.x - 1 && px <= b.x + b.w + 1 && py >= b.topY - 2 && py <= b.botY + 2);
        if (hit && hit.cmd) { state.selectedCmdId = state.selectedCmdId === hit.cmd.id ? null : hit.cmd.id; render(); }
      }
    };

    const onKeyDown = e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target && e.target.closest && e.target.closest('.cmd-pv pre')) return;
      if (e.key === 'Escape') {
        if (state.selectedCmdId != null) {
          state.selectedCmdId = null;
          state.filter.step = null;
        } else if (state.filter.prog || state.filter.flagFailed || state.filter.step != null) {
          state.filter = { prog: null, flagFailed: false, step: null };
        } else if (state.metricDim != null) {
          state.metricDim = null;
        } else return;
        e.preventDefault();
        e.stopPropagation();
        render();
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tag = String(e.target && e.target.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
      const row = e.target.closest && e.target.closest('tr[data-act]');
      if (row) {
        e.preventDefault();
        e.stopPropagation();
        row.click();
        return;
      }
      const cv = e.target.closest && e.target.closest('canvas[data-fsp-v="ticks"]');
      if (cv && state.geo && state.geo.bars && state.geo.bars.length) {
        e.preventDefault();
        e.stopPropagation();
        if (state.selectedCmdId != null) state.selectedCmdId = null;
        else state.selectedCmdId = state.geo.bars[state.geo.bars.length - 1].cmd.id;
        render();
      }
    };

    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKeyDown);
    const ro = (!options.disableResizeObserver && typeof ResizeObserver !== 'undefined') ? new ResizeObserver(() => render()) : null;
    if (ro) ro.observe(el);
    render();

    return {
      update(nextData, nextOpts) {
        if (nextOpts && typeof nextOpts === 'object') Object.assign(options, nextOpts);
        state.cmds = normalizeLiveData10(nextData);
        state.theme = detectTheme(el, options);
        if (options.hostManaged) {
          if (C10_VIZ_ORDER.includes(options.cardView)) state.viz = options.cardView;
          if (typeof options.dimFocus === 'string') {
            state.metricDim = options.dimFocus || null;
            if (state.metricDim) state.viz = 'bars';
          }
        }
        render();
      },
      tickLive(pulse) {
        const cv = el.querySelector('canvas[data-fsp-v="ticks"]');
        if (!cv || !state.geo || !state.geo.bars || !state.geo.bars.length) return;
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        const p = Number.isFinite(pulse) ? pulse : 0.5;
        const b = state.geo.bars[state.geo.bars.length - 1];
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#338CED';
        ctx.globalAlpha = 0.25 + 0.55 * p;
        ctx.beginPath(); ctx.arc(b.x + b.w * 0.5, Math.max(4, b.topY - 2), 1.6 + 1.2 * p, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      },
      setView(v) { if (C10_VIZ_ORDER.includes(v)) { state.viz = v; render(); } },
      setMetricDim(d) { state.metricDim = d === 'all' ? null : d; if (state.metricDim) state.viz = 'bars'; render(); },
      setTheme(th) { state.theme = th === 'light' ? 'light' : 'dark'; render(); },
      redrawTheme(th, sharedCss) {
        state.theme = th === 'light' ? 'light' : 'dark';
        const t = el.dataset.tier || options.tier || 'L';
        applyTierAndThemeC(el, t, state.theme);
        const cv = el.querySelector('canvas[data-fsp-v="ticks"]');
        if (!cv) return;
        state.sharedCss = sharedCss || null;
        try { drawTicksCanvas(cv, t); } finally { state.sharedCss = null; }
      },
      resize(w, h) {
        if (Number.isFinite(Number(w)) && Number(w) > 0) options.width = Math.round(Number(w));
        if (Number.isFinite(Number(h)) && Number(h) > 0) options.height = Math.round(Number(h));
        render();
      },
      getState() { return { viz: state.viz, metricDim: state.metricDim, selectedCmdId: state.selectedCmdId, filter: { ...state.filter }, theme: state.theme }; },
      destroy() {
        const cv = el.querySelector('canvas[data-fsp-v="ticks"]');
        if (cv && cv._agpHoverCtrl) cv._agpHoverCtrl.dispose();
        el.removeEventListener('click', onClick);
        el.removeEventListener('keydown', onKeyDown);
        if (ro) ro.disconnect();
        hidePcTip(el);
      }
    };
  }

  const C12_VIZ_ORDER = ['classic', 'digest', 'hybrid', 'pipeline', 'triage'];
  const C12_PATHS = {
    refresh: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
    full: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
    close: 'M6 6l12 12M6 18L18 6',
    pipe: 'M3 3h18v7H3zM3 14h18v7H3zM6 6h1m-1 11h1',
    field: 'M4 4h16v16H4zM4 9h16M10 9v11',
    att: 'M20 11L11 20A6 6 0 0 1 3 12L13 2a4 4 0 0 1 6 6L9 18a2 2 0 0 1-3-3l9-9',
    img: 'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M15 8h1',
    pdf: 'M6 2h8l5 5v15H6zM14 2v6h5M9 13h7m-7 4h5',
    movie: 'M2 5h14v14H2zM16 10l6-4v12l-6-4',
    code: 'M8 6l-6 6 6 6M16 6l6 6-6 6M14 3l-4 18',
    layers: 'M12 3L3 8l9 5 9-5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5',
    coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM9.5 15c.6.8 1.5 1.2 2.5 1.2 1.6 0 2.5-.8 2.5-2s-.9-1.8-2.5-2.2-2.5-.9-2.5-2.1.9-2 2.5-2c1 0 1.8.4 2.4 1.1M12 6.5v11',
    zap: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
    shield: 'M12 3l8 3.5v5.5c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6.5L12 3z',
    cpu: 'M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
    alert: 'M12 4L3 20h18L12 4zM12 10v4.5M12 17.5h.01',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
    iso: 'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M8 8h8v8H8z'
  };

  function c12Svg(key) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${C12_PATHS[key] || C12_PATHS.pipe}"/></svg>`;
  }

  function normalizeLiveData12(liveData) {
    const raw = liveData || {};
    const now = Date.now();
    const refreshSeq = Number(raw.refreshSeq) || 1268;
    const rawReqs = Array.isArray(raw.requests) ? raw.requests : [];
    const requests = rawReqs.length ? rawReqs.map((r, i) => ({
      n: Number(r.n) || (i + 1),
      contextTokens: Number(r.contextTokens) || 0,
      freshInputTokens: Number(r.freshInputTokens) || 0,
      cacheWriteTokens: Number(r.cacheWriteTokens) || 0,
      cacheReadTokens: Number(r.cacheReadTokens) || 0,
      cacheHitPct: Number(r.cacheHitPct) || 0,
      outputTokens: Number(r.outputTokens) || 0,
      thinkingTokens: Number(r.thinkingTokens) || 0,
      ttftSec: Number(r.ttftSec) || 1.2,
      tps: Number(r.tps) || 80,
      costUSD: Number(r.costUSD) || 0.03,
      totalDurationSec: Number(r.totalDurationSec) || 3.4,
      cacheBreak: r.cacheBreak != null ? r.cacheBreak : null,
      stepIndex: Number(r.stepIndex) || (i * 3 + 1),
      stepCount: Number(r.stepCount) || 3
    })) : Array.from({ length: 42 }, (_, j) => {
      const n = j + 1, x = Math.abs(Math.sin(n * 23.719) * 154.31) % 1;
      const fresh = Math.round(800 + 9500 * x), read = 12500 + n * 1215, write = 340 + n * 33;
      return { n, contextTokens: fresh + read + write, freshInputTokens: fresh, cacheWriteTokens: write, cacheReadTokens: read, cacheHitPct: 100 * read / (read + write + fresh), outputTokens: Math.round(120 + x * 340), thinkingTokens: Math.round(900 * x), ttftSec: +(0.49 + 2.3 * x).toFixed(2), tps: 62 + Math.round(x * 43), costUSD: +(0.023 + 0.049 * x).toFixed(4), totalDurationSec: +(1.8 + x * 3.5).toFixed(2), cacheBreak: (n % 9 === 0) ? 1 : null, stepIndex: 1 + 3 * j, stepCount: 3 };
    });

    const rawIpc = Array.isArray(raw.ipcLatencySamples) ? raw.ipcLatencySamples : [];
    const rawRen = Array.isArray(raw.renderLatencySamples) ? raw.renderLatencySamples : (Array.isArray(raw.liveTelemetrySamples) ? raw.liveTelemetrySamples : []);
    let samples = [];
    if (rawIpc.length) {
      rawIpc.slice(-60).forEach((s, i) => {
        const tsMs = Number(s.tsMs) || (now - (rawIpc.length - 1 - i) * 1500);
        const rIdx = Math.min(requests.length - 1, Math.floor((i / Math.max(1, rawIpc.length)) * requests.length));
        samples.push({ tsMs, latencyMs: Number(s.latencyMs) || 2.2, seq: Number(s.seq) || (refreshSeq - 60 + i), lane: 0, reqNum: Number(s.reqNum) || requests[rIdx].n });
        const ren = rawRen[i];
        samples.push({ tsMs: tsMs + 20, latencyMs: ren ? (Number(ren.latencyMs) || 3.4) : (2.1 + (i % 7) * 1.4), seq: Number(s.seq) || (refreshSeq - 60 + i), lane: 1, reqNum: Number(s.reqNum) || requests[rIdx].n });
      });
    } else {
      const spikesIpc = { 5: 7.1, 11: 13.2, 18: 8, 23: 9.2, 31: 19.4, 39: 10.6, 44: 23.8, 45: 16, 52: 9.4, 59: 2.4 };
      const spikesRen = { 9: 8, 20: 11.2, 24: 17.4, 32: 12, 44: 9.5, 45: 18.6, 54: 11.7, 59: 4.1 };
      for (let i = 0; i < 60; i++) {
        const ts = now - (59 - i) * 1525;
        const ipc = spikesIpc[i] !== undefined ? spikesIpc[i] : +(1.6 + (Math.abs(Math.sin((i + 1) * 23.719) * 154.31) % 1) * 3.5).toFixed(2);
        const ren = spikesRen[i] !== undefined ? spikesRen[i] : +(2.1 + (Math.abs(Math.sin((7 * i + 21) * 23.719) * 154.31) % 1) * 4.0).toFixed(2);
        const rNum = requests[Math.min(requests.length - 1, Math.floor((i / 60) * requests.length))].n;
        samples.push({ tsMs: ts - 20, latencyMs: ipc, seq: refreshSeq - 59 + i, lane: 0, reqNum: rNum });
        samples.push({ tsMs: ts, latencyMs: ren, seq: refreshSeq - 59 + i, lane: 1, reqNum: rNum });
      }
    }
    samples = samples.slice(-120);
    const clock = samples.length ? samples[samples.length - 1].tsMs : now;
    const lastIpc = samples.filter(s => s.lane === 0).slice(-1)[0];
    const lastRen = samples.filter(s => s.lane === 1).slice(-1)[0];

    const fieldCoverage = (Array.isArray(raw.fieldCoverage) && raw.fieldCoverage.length)
      ? raw.fieldCoverage
      : ['promptTokenCount', 'cachedContentTokens', 'candidatesTokens', 'thoughtsTokenCount', 'firstTokenLatencyMs', 'contextCategoryMap'].map((fieldName, i) => {
          const coveredCount = [requests.length, requests.length, requests.length, Math.max(0, requests.length - 3), Math.max(0, requests.length - 6), 0][i];
          const totalCount = Math.max(1, requests.length);
          return { fieldName, coveredCount, totalCount, coveragePct: (coveredCount / totalCount) * 100, precision: ['exact', 'exact', 'exact', 'estimated', 'estimated', 'missing'][i] };
        });

    const attachments = (Array.isArray(raw.attachments) && raw.attachments.length)
      ? raw.attachments.map(a => ({
          name: String(a.name || 'attachment'),
          icon: a.icon || (/\.(png|jpg|jpeg|webp)$/i.test(a.name || '') ? 'img' : (/\.pdf$/i.test(a.name || '') ? 'pdf' : (/\.(mp4|mov|webm)$/i.test(a.name || '') ? 'movie' : 'code'))),
          tokens: Number(a.tokens) || 0,
          reqNum: a.reqNum != null ? Number(a.reqNum) : null,
          unreadable: a.readable === false || a.status === 'unreadable' || Boolean(a.error)
        }))
      : [
          { name: 'layout.png', icon: 'img', tokens: 1480, reqNum: 32, unreadable: false },
          { name: 'design.pdf', icon: 'pdf', tokens: 5824, reqNum: 35, unreadable: false },
          { name: 'trace.mp4', icon: 'movie', tokens: 9210, reqNum: 38, unreadable: true },
          { name: 'index.ts', icon: 'code', tokens: 824, reqNum: 41, unreadable: false }
        ];

    return {
      refreshSeq,
      requests,
      stepsCount: Number(raw.stepsCount || (Array.isArray(raw.steps) ? raw.steps.length : 157)),
      samples,
      clock,
      latency: lastIpc ? lastIpc.latencyMs : 2.4,
      frameMs: lastRen ? lastRen.latencyMs : 4.1,
      fieldCoverage,
      attachments,
      contextUsed: Number(raw.contextUsed) || 112600,
      contextLimit: Number(raw.contextLimit) || 200000
    };
  }

  function mountCard12(containerEl, liveData, opts) {
    if (!containerEl) return null;
    const options = Object.assign({}, opts || {});
    const tx = makeTx(options);
    const el = containerEl;
    if (!el.id) el.id = 'fsp-card-tech-drawer';
    el.dataset.fspId = 'tech-drawer';

    const initH = Number(options.height || options.h || 0);
    const state = {
      theme: detectTheme(el, options),
      viz: C12_VIZ_ORDER.includes(options.cardView || options.initialView) ? (options.cardView || options.initialView) : 'classic',
      expanded: initH ? initH > 72 : true,
      node: options.initialNode || null,
      history: [],
      range: null,
      isolated: false,
      beat: 0,
      D: normalizeLiveData12(liveData),
      plotGeo: null,
      brushing: false,
      drag: null
    };

    function getSize() {
      const r = el.getBoundingClientRect();
      return {
        w: Math.round(Number(options.width || options.w) || r.width || options.initialWidth || 1060),
        h: Math.round(Number(options.height || options.h) || r.height || options.initialHeight || 520)
      };
    }

    function buildRangeStats(items) {
      const sorted = items.slice().sort((a, b) => a.tsMs - b.tsMs || a.lane - b.lane);
      if (!sorted.length) return null;
      const from = Math.min(...sorted.map(b => b.t)), to = Math.max(...sorted.map(b => b.t));
      const ipcPts = sorted.filter(b => b.lane === 0), renPts = sorted.filter(b => b.lane === 1);
      const avg = arr => arr.length ? sumArr(arr.map(b => b.latencyMs)) / arr.length : 0;
      const peak = arr => arr.length ? Math.max(...arr.map(b => b.latencyMs)) : 0;
      const spikes = sorted.filter(b => b.latencyMs > 16.7);
      const reqIds = Array.from(new Set(sorted.map(b => b.reqNum))).sort((a, b) => a - b);
      return { ids: sorted.map(b => b.seq * 2 + b.lane), from, to, spanSec: Math.max(0.1, to - from), items: sorted, ipcPts, renPts, ipcAvg: avg(ipcPts), ipcPeak: peak(ipcPts), renAvg: avg(renPts), renPeak: peak(renPts), spikes, reqIds };
    }

    function drawHeartbeat(hbCv, hbOpts = null) {
      if (!hbCv) return;
      const d = Math.max(1, window.devicePixelRatio || 1);
      const fastReuse = Boolean(state.sharedCss || hbOpts?.liveTick);
      let cssW, cssH;
      if (fastReuse && hbCv._fspCssW > 0 && hbCv._fspCssH > 0) {
        cssW = hbCv._fspCssW; cssH = hbCv._fspCssH;
      } else {
        const r = hbCv.getBoundingClientRect();
        cssW = r.width || 70; cssH = r.height || 18;
        hbCv._fspCssW = cssW; hbCv._fspCssH = cssH;
      }
      const w = Math.round(cssW * d), h = Math.round(cssH * d);
      if (!w || !h) return;
      if (hbCv.width !== w || hbCv.height !== h) { hbCv.width = w; hbCv.height = h; }
      const ctx = hbCv.getContext('2d'); if (!ctx) return;
      const shared = state.sharedCss;
      let col;
      if (hbOpts?.liveTick && state.cachedSeaCol) {
        col = state.cachedSeaCol;
      } else {
        col = (shared ? shared.get('--sea') : getComputedStyle(el).getPropertyValue('--sea').trim()) || '#51C4AE';
        state.cachedSeaCol = col;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1.25 * d; ctx.strokeStyle = col; ctx.lineJoin = 'round'; ctx.beginPath();
      for (let x = 0; x <= w; x++) {
        const t = (x / w + state.beat) % 1;
        const amp = (m, s) => Math.exp(-(((t - m) / s) ** 2));
        const y = 0.56 - 0.12 * amp(0.23, 0.048) + 0.14 * amp(0.35, 0.025) - 0.49 * amp(0.41, 0.023) + 0.35 * amp(0.475, 0.027) - 0.17 * amp(0.69, 0.05);
        ctx.lineTo(x, y * h);
      }
      ctx.stroke();
    }

    function drawPlot(cv) {
      if (!cv) return;
      const d = Math.max(1, window.devicePixelRatio || 1);
      let cssW, cssH;
      if (state.sharedCss && cv._fspCssW > 0 && cv._fspCssH > 0) {
        cssW = cv._fspCssW; cssH = cv._fspCssH;
      } else {
        const r = cv.getBoundingClientRect();
        cssW = r.width || 600; cssH = r.height || 110;
        cv._fspCssW = cssW; cv._fspCssH = cssH;
      }
      const w = Math.round(cssW * d), h = Math.round(cssH * d);
      if (!w || !h) return;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const ctx = cv.getContext('2d'); if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const shared = state.sharedCss;
      const cs = shared ? null : getComputedStyle(el);
      const C = Object.fromEntries(['ink', 'card', 'soft', 'sea', 'amber', 'red', 'line', 'line-2', 'edge', 'wash'].map(k => [k, shared ? shared.get('--' + k) : cs.getPropertyValue('--' + k).trim()]));

      const base = document.createElement('canvas'); base.width = w; base.height = h;
      const g = base.getContext('2d');
      const maxVal = Math.max(20, ...state.D.samples.map(a => a.latencyMs)) * 1.18;
      const L = Math.round(46 * d), R = w - Math.round(16 * d), B = h - Math.round(18 * d), T = Math.round(11 * d);
      const X = t => Math.round(L + (R - L) * (1 + t / 90));
      const Y = v => Math.round(B - (v / maxVal) * (B - T));

      g.font = `${10 * d}px ${SANS_FF}`; g.textBaseline = 'middle';
      const line = (x0, y0, x1, y1, col) => { g.beginPath(); g.strokeStyle = col; g.moveTo(x0 + 0.5, y0 + 0.5); g.lineTo(x1 + 0.5, y1 + 0.5); g.stroke(); };
      [-90, -75, -60, -45, -30, -15, 0].forEach(tSec => {
        if (w / d < 480 && tSec % 30) return;
        const xx = X(tSec); line(xx, T, xx, B, C.line); g.textAlign = 'center'; g.fillStyle = C.soft; g.fillText(`${tSec}s`, xx, B + 11 * d);
      });
      g.textAlign = 'right';
      [0, 8, 16.7, 24, 32].forEach(v => {
        if (v > maxVal || (h / d < 96 && v !== 0 && v !== 16.7)) return;
        const yy = Y(v), budget = v === 16.7;
        if (budget) { g.setLineDash([4 * d, 4 * d]); g.globalAlpha = 0.68; }
        line(L, yy, R, yy, budget ? C.red : C['line-2']);
        g.setLineDash([]); g.globalAlpha = 1;
        g.fillStyle = budget ? C.red : C.soft; g.fillText(v ? `${v} ms` : '0', L - 7 * d, yy);
      });

      const dot = (pen, x, y, rad, col) => { pen.beginPath(); pen.fillStyle = col; pen.arc(x, y, rad, 0, Math.PI * 2); pen.fill(); };
      const points = [];
      [1, 0].forEach(lane => {
        const col = lane ? C.amber : C.sea;
        const items = state.D.samples.filter(a => a.lane === lane).map(a => {
          const t = Math.max(-90, (a.tsMs - state.D.clock) / 1000);
          const x = X(t), y = Y(a.latencyMs);
          return { ...a, x, y, t, topY: y - 2 * d, botY: y + 2 * d };
        });
        points.push(...items);
        if (!items.length) return;
        g.beginPath(); g.lineJoin = 'round'; g.lineCap = 'round';
        items.forEach((b, i) => (i ? g.lineTo(b.x, b.y) : g.moveTo(b.x, b.y)));
        g.strokeStyle = col; g.lineWidth = 1.45 * d; g.stroke();
        g.lineTo(R, B); g.lineTo(L, B); g.closePath(); g.fillStyle = col; g.globalAlpha = lane ? 0.045 : 0.075; g.fill(); g.globalAlpha = 1;
        items.forEach(b => {
          if (b.latencyMs > 16.7 || b === items[items.length - 1]) {
            dot(g, b.x, b.y, d * 3, C.card);
            dot(g, b.x, b.y, d * 2.1, b.latencyMs > 16.7 ? C.red : col);
          }
        });
      });
      points.sort((a, b) => a.tsMs - b.tsMs);

      const paint = (box, hits = []) => {
        ctx.clearRect(0, 0, w, h); ctx.drawImage(base, 0, 0);
        if (!box) return;
        ctx.save();
        rrect(ctx, box.x, box.y, box.w, box.h, 3 * d);
        ctx.fillStyle = C.wash; ctx.fill();
        ctx.strokeStyle = C.edge; ctx.lineWidth = Math.max(1, d * 0.85); ctx.stroke();
        hits.forEach(b => dot(ctx, b.x, b.y, 1.9 * d, C.ink));
        ctx.restore();
      };
      const pg = { cv, w, h, d, left: L, right: R, top: T, bottom: B, points, paint, base };
      cv._geo = pg;
      cv._brush = { kind: 'time', x0: L / d, pw: Math.max(24, (R - L) / d), t0: -90, t1: 0 };
      cv._hit = null;
      state.plotGeo = pg;

      if (state.range) {
        const hits = points.filter(b => state.range.ids.includes(b.seq * 2 + b.lane));
        if (hits.length) {
          const pad = 4 * d;
          const xs = hits.map(b => b.x), ys = hits.map(b => b.y);
          paint({ x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 }, hits);
          return;
        }
      }
      paint();
    }

    function fitDrawerFold(drEl) {
      if (!drEl || drEl.hidden) return;
      const db = drEl.querySelector('.db');
      if (!db || db.scrollTop > 1) return;
      db.style.marginBottom = '';
      const fold = drEl.getBoundingClientRect().bottom;
      if (!fold) return;
      const rows = Array.from(db.querySelectorAll('tbody tr, .compare, .diag-item'));
      const straddle = rows.find(r => { const b = r.getBoundingClientRect(); return b.height > 0 && b.top < fold - 1 && b.bottom > fold + 1; });
      if (!straddle) return;
      const shown = rows.filter(r => { const b = r.getBoundingClientRect(); return b.height > 0 && b.bottom <= fold + 1; });
      if (!shown.length) return;
      const gap = Math.floor(fold - shown[shown.length - 1].getBoundingClientRect().bottom);
      if (gap > 0 && gap < 80) db.style.marginBottom = `${gap}px`;
    }

    function c12NodeLabel(node) {
      if (!node) return '';
      const [k, v] = String(node).split(':');
      if (k === 'trange') return tx('c12.drawer.crumbRange', '框选区间');
      if (k === 'req') return `请求 R${v}`;
      if (k === 'step') return `步骤 S${v}`;
      if (k === 'flag') return '断缓归因';
      if (k === 'dim') return ({ ctx: '上下文水位', cost: 'Token 与账单', speed: '响应与速度', files: '字段覆盖率', cmd: '采集管线', link: '附件校验' }[v] || '全局浓缩');
      if (k === 'node') return ({ renderer: '渲染层', ipc: '本地 IPC', ls: '内核进程', gateway: 'CloudCode 网关', safety: '安全审查', mcp: 'MCP 服务' }[v] || '链路节点');
      return String(node);
    }

    function drawerBodyHTML() {
      const node = state.node;
      if (!node) return '';
      const [k, v] = String(node).split(':');
      const D = state.D;
      const backRange = (state.range && k !== 'trange')
        ? `<div class="range-back-bar"><span>框选区间 ${state.range.from.toFixed(1)}s ~ ${state.range.to.toFixed(1)}s（${state.range.items.length} 点）生效中</span><button type="button" data-dact="back-range">${esc(tx('c12.drawer.backRange', '← 返回区间汇总'))}</button></div>`
        : '';

      if (k === 'trange') {
        const rg = state.range;
        if (!rg) return `<div class="subtitle">在左侧 90s 采集延迟波形上按住拖动框选区间即可联动详情</div>`;
        const reqs = rg.reqIds.map(n => D.requests.find(r => r.n === n)).filter(Boolean);
        const stepNames = ['读取源码', '执行命令', '修改文件', '运行测试'];
        const stepTargets = ['full-session-panel.js', 'node --check', 'full-session-panel.js', 'node --test'];
        const allSteps = [];
        reqs.forEach(r => {
          for (let i = 0; i < r.stepCount; i++) {
            const sn = r.stepIndex + i;
            allSteps.push({ sn, reqNum: r.n, op: stepNames[i % 4], target: stepTargets[i % 4], durMs: Math.round(120 + ((sn * 73) % 620)) });
          }
        });
        const reqSpan = rg.reqIds.length > 1 ? `R${rg.reqIds[0]}–R${rg.reqIds[rg.reqIds.length - 1]}` : (rg.reqIds.length ? `R${rg.reqIds[0]}` : '—');
        return `<div class="fsp-dt"><b>${esc(tx('c12.drawer.rangeTitle', '框选区间诊断明细'))}</b></div>
          <div class="flex" style="margin-bottom:4px"><span class="muted">${rg.from.toFixed(1)}s ~ ${rg.to.toFixed(1)}s（跨度 ${rg.spanSec.toFixed(1)}s） · ${rg.items.length} 点</span><button type="button" class="pill sp" data-dact="clear-range">${esc(tx('c12.drawer.clearRange', '清除框选 ×'))}</button></div>
          <div class="kv">
            <div><span>采样点数</span><strong>${rg.items.length} 点 (${rg.ipcPts.length}/${rg.renPts.length})</strong></div>
            <div><span>超预算尖峰</span><strong>${rg.spikes.length ? `${rg.spikes.length} 次 (>16.7ms)` : '0 次'}</strong></div>
            <div><span>IPC 均/峰</span><strong>${msStr(rg.ipcAvg)} / ${msStr(rg.ipcPeak)}</strong></div>
            <div><span>渲染均/峰</span><strong>${msStr(rg.renAvg)} / ${msStr(rg.renPeak)}</strong></div>
            <button type="button" data-fsp-f="${reqs[0] ? `req:${reqs[0].n}` : ''}"><span>关联请求</span><strong>${reqs.length} 笔 (${reqSpan})</strong></button>
            <div><span>原子步骤</span><strong>${allSteps.length} 步</strong></div>
          </div>
          <div class="item tr-sec">${c12Svg('alert')}${esc(tx('c12.drawer.spikes', '超 16.7ms 帧预算尖峰'))}<small>${rg.spikes.length} 次</small></div>
          ${rg.spikes.length ? `<table class="fsp-tbl" data-fsp-table="dr_tr_spikes"><thead><tr><th>时刻</th><th>通道</th><th>峰值</th><th>超预算</th><th>请求</th></tr></thead><tbody>${rg.spikes.map(b => `<tr class="fsp-warnrow" data-fsp-f="req:${b.reqNum}" tabindex="0"><td>${b.t.toFixed(1)}s</td><td><span class="tag ${b.lane ? 'fsp-wa' : 'sea'}">${b.lane ? '渲染' : 'IPC'}</span></td><td><span class="fsp-bad">${msStr(b.latencyMs)}</span></td><td>+${msStr(b.latencyMs - 16.7)}</td><td>R${b.reqNum}</td></tr>`).join('')}</tbody></table>` : `<div class="fsp-code">该框选窗口内全部采样均在 16.7ms 帧预算内运行.</div>`}
          <div class="item tr-sec">${c12Svg('layers')}${esc(tx('c12.drawer.reqs', '区间关联请求'))}<small>${reqs.length} 笔</small></div>
          <table class="fsp-tbl" data-fsp-table="dr_tr_reqs"><thead><tr><th>请求</th><th>上下文</th><th>TTFT</th><th>总耗时</th><th>步骤</th></tr></thead><tbody>${reqs.slice(0, 4).map(r => `<tr data-fsp-f="req:${r.n}" tabindex="0"><td>R${r.n}</td><td>${fmtInt(r.contextTokens)}</td><td>${r.ttftSec.toFixed(2)}s</td><td>${r.totalDurationSec.toFixed(2)}s</td><td>S${r.stepIndex}–S${r.stepIndex + r.stepCount - 1}</td></tr>`).join('')}</tbody></table>
          <div class="item tr-sec">${c12Svg('clock')}${esc(tx('c12.drawer.steps', '区间原子步骤耗时明细'))}<small>${allSteps.length} 步</small></div>
          <table class="fsp-tbl" data-fsp-table="dr_tr_steps"><thead><tr><th>步骤</th><th>请求</th><th>操作与目标</th><th>耗时</th></tr></thead><tbody>${allSteps.slice(0, 5).map(s => `<tr data-fsp-f="req:${s.reqNum}" tabindex="0"><td>S${s.sn}</td><td>R${s.reqNum}</td><td>${esc(s.op)}<span class="dr-step-sub">${esc(s.target)}</span></td><td>${s.durMs} ms</td></tr>`).join('')}</tbody></table>`;
      }

      if (k === 'req') {
        const r = D.requests.find(x => x.n === Number(v)) || D.requests[D.requests.length - 1];
        return `<div class="fsp-dt"><b>请求 R${r.n}</b></div>${backRange}
          <div class="subtitle">主代理 · S${r.stepIndex} – S${r.stepIndex + r.stepCount - 1}</div>
          <div class="kv">
            <div>上下文<strong>${fmtInt(r.contextTokens)}</strong></div>
            <div>纯新增<strong>${fmtInt(r.freshInputTokens)}</strong></div>
            <div>写缓存<strong>${fmtInt(r.cacheWriteTokens)}</strong></div>
            <div>读缓存<strong>${fmtInt(r.cacheReadTokens)}</strong></div>
            <div>命中率<strong>${pctStr(r.cacheHitPct)}</strong></div>
            <div>常规输出<strong>${fmtInt(r.outputTokens)}</strong></div>
            <div>思考<strong>${fmtInt(r.thinkingTokens)}</strong></div>
            <div>TTFT<strong>${r.ttftSec.toFixed(2)} s</strong></div>
            <div>速度<strong>${r.tps} t/s</strong></div>
            <div>费用<strong>$${r.costUSD.toFixed(4)}</strong></div>
          </div>`;
      }

      return `<div class="fsp-dt"><b>诊断节点 · ${esc(node)}</b></div>${backRange}
        <div class="fsp-code">当前已选中诊断节点 ${esc(node)} · 采集序列 #${D.refreshSeq} · IPC ${msStr(D.latency)} · 渲染 ${msStr(D.frameMs)}</div>`;
    }

    function altViewHTML() {
      const D = state.D;
      const badCnt = D.attachments.filter(a => a.unreadable).length;
      const usedPct = (D.contextUsed / Math.max(1, D.contextLimit) * 100).toFixed(1);
      if (state.viz === 'digest') {
        const cards = [
          ['dim:ctx', 'layers', '上下文水位', `${kTok(D.contextUsed)} / ${kTok(D.contextLimit)}`, `${usedPct}%`, 'ok', '底座与动态构成', '健康余量'],
          ['dim:cost', 'coin', 'Token 与账单', `${D.requests.length} 轮`, '85.7% 命中', 'ok', '前缀缓存复用良好', '低断缓损耗'],
          ['dim:speed', 'zap', '响应与生成速度', `${Math.round(D.requests[D.requests.length - 1]?.tps || 85)} tok/s`, 'P50', 'ok', '流式输出稳定', '流畅'],
          ['dim:files', 'code', 'API 字段覆盖', `${D.fieldCoverage.filter(f => f.precision === 'exact').length} 精确`, `${D.fieldCoverage.length} 项`, 'wa', '实时核对字段完整度', '只读'],
          ['dim:cmd', 'shield', '采集管线 IPC', msStr(D.latency), `#${D.refreshSeq}`, D.latency > 16.7 ? 'wa' : 'ok', '宿主 DB 只读连接', '60 fps'],
          ['dim:link', 'cpu', '会话附件校验', `${D.attachments.length - badCnt} / ${D.attachments.length} 可读`, badCnt ? `${badCnt} 异常` : '正常', badCnt ? 'bad' : 'ok', '多媒体与文档 Token', badCnt ? '需重扫' : '已核验']
        ];
        return `<div class="alt-wrap"><div class="alt-bar"><span class="alt-score"><span class="dot${badCnt ? ' bad' : ''}"></span>健康度 ${badCnt ? 94 : 98}</span><span class="alt-sep"></span><span class="alt-kv"><strong>${D.requests.length} 轮</strong> 请求</span><span class="alt-sep"></span><span class="alt-kv">IPC <strong>${msStr(D.latency)}</strong> · 渲染 <strong>${msStr(D.frameMs)}</strong></span></div><div class="dig-grid" data-testid="fsp-tech-digest-grid">${cards.map(([f, ic, ttl, val, badge, st, sl, sr]) => `<button type="button" class="dig-cell${state.node === f ? ' is-sel' : ''}" data-fsp-f="${f}" aria-expanded="${state.node === f ? 'true' : 'false'}"><div class="dig-top"><span class="dig-lbl">${c12Svg(ic)}${esc(ttl)}</span><span class="tag fsp-${st}">${esc(badge)}</span></div><div class="dig-val"><strong>${esc(val)}</strong></div><div class="mbar"><i style="width:${st === 'ok' ? 76 : 48}%;background:var(--${st === 'bad' ? 'red' : (st === 'wa' ? 'amber' : 'sea')})"></i></div><div class="dig-sub"><span>${esc(sl)}</span><span>${esc(sr)}</span></div></button>`).join('')}</div></div>`;
      }
      if (state.viz === 'hybrid') {
        const kpis = [['上下文', kTok(D.contextUsed), `${usedPct}%`, 'dim:ctx'], ['请求数', `${D.requests.length} R`, `${D.stepsCount} S`, 'req:' + D.requests.length], ['IPC 延迟', msStr(D.latency), '预算 16.7ms', 'node:ipc'], ['渲染帧', msStr(D.frameMs), '60 fps', 'node:renderer'], ['字段覆盖', `${D.fieldCoverage.length} 项`, '3 精确', 'dim:files'], ['附件状态', `${D.attachments.length - badCnt}/${D.attachments.length}`, badCnt ? '1 异常' : '全部可读', 'req:38']];
        return `<div class="alt-wrap"><div class="hyb-strip">${kpis.map(([k, v, s, to]) => `<button type="button" class="hyb-kpi${state.node === to ? ' is-sel' : ''}" data-fsp-f="${to}" aria-expanded="${state.node === to ? 'true' : 'false'}"><small>${esc(k)}</small><strong>${esc(v)}</strong><em>${esc(s)}</em></button>`).join('')}</div><div class="hyb-cols"><div class="hyb-pane"><div class="item">${c12Svg('alert')}诊断重点<small>${badCnt ? 2 : 1} 项</small></div><div class="diag-list"><button type="button" class="diag-item${state.node === 'req:38' ? ' is-sel' : ''}" data-fsp-f="req:38" aria-expanded="${state.node === 'req:38' ? 'true' : 'false'}"><span class="dot ${badCnt ? 'bad' : ''}"></span><div class="diag-item-main"><b>${badCnt ? '存在不可读附件需重扫' : '所有附件均可读取'}</b><small>点击在右侧抽屉核查对应请求与采样</small></div><span class="tag ${badCnt ? 'fsp-bad' : 'fsp-ok'}">${badCnt ? '异常' : '正常'}</span></button></div></div><div class="hyb-pane"><div class="item">${c12Svg('pipe')}采集管线状态<small>#${D.refreshSeq}</small></div><div class="note"><span class="dot"></span>宿主 DB 只读通道连通正常 · Shadow DOM 60 fps</div></div></div></div>`;
      }
      if (state.viz === 'pipeline') {
        const nodes = [['renderer', '客户端渲染层', msStr(D.frameMs), '60 fps', 'ok'], ['ipc', '本地 IPC', msStr(D.latency), `#${D.refreshSeq}`, D.latency > 16.7 ? 'wa' : 'ok'], ['ls', 'language_server', '18.2ms', '宿主 DB', 'ok'], ['gateway', 'CloudCode 网关', '85.7%', 'HTTP/2', 'ok'], ['safety', '工具安全审查', '本地直通', '0 阻断', 'ok'], ['mcp', 'MCP 与子代理', '在线', `${D.attachments.length} 附件`, badCnt ? 'wa' : 'ok']];
        return `<div class="alt-wrap" data-testid="fsp-tech-pipeline"><div class="pip-rail">${nodes.map(([id, nm, val, sub, st]) => `<button type="button" class="pip-node${state.node === `node:${id}` ? ' is-sel' : ''}" data-fsp-f="node:${id}" aria-expanded="${state.node === `node:${id}` ? 'true' : 'false'}"><div class="pip-n-hd"><span class="dot${st === 'wa' ? ' wa' : ''}"></span>${esc(nm)}</div><div class="pip-n-val">${esc(val)}</div><div class="pip-n-sub">${esc(sub)}</div></button>`).join('')}</div></div>`;
      }
      return `<div class="alt-wrap" data-testid="fsp-tech-triage"><div class="tri-cols"><div class="tri-col"><div class="tri-hd"><b>空间归因 Top 3</b><small>${kTok(D.contextUsed)}</small></div><div class="tri-list"><button type="button" class="tri-row${state.node === 'dim:ctx' ? ' is-sel' : ''}" data-fsp-f="dim:ctx" aria-expanded="${state.node === 'dim:ctx' ? 'true' : 'false'}"><div class="tri-r-top"><span class="tri-rank">01</span><span class="tri-name">系统提示与规则底座</span><span class="tri-num">34.0%</span></div><div class="mbar"><i style="width:68%;background:var(--amber)"></i></div></button></div></div><div class="tri-col"><div class="tri-hd"><b>耗时归因 Top 3</b><small>IPC ${msStr(D.latency)}</small></div><div class="tri-list"><button type="button" class="tri-row${state.node === 'req:38' ? ' is-sel' : ''}" data-fsp-f="req:38" aria-expanded="${state.node === 'req:38' ? 'true' : 'false'}"><div class="tri-r-top"><span class="tri-rank">01</span><span class="tri-name">采集延迟与工具链路</span><span class="tri-num">${msStr(D.latency)}</span></div><div class="mbar"><i style="width:52%;background:var(--sea)"></i></div></button></div></div><div class="tri-col"><div class="tri-hd"><b>成本与附件 Top 3</b><small>${D.attachments.length} 项</small></div><div class="tri-list"><button type="button" class="tri-row${state.node === 'req:38' ? ' is-sel' : ''}" data-fsp-f="req:38" aria-expanded="${state.node === 'req:38' ? 'true' : 'false'}"><div class="tri-r-top"><span class="tri-rank">01</span><span class="tri-name">会话附件核验</span><span class="tri-num">${badCnt ? `${badCnt} 异常` : '全部可读'}</span></div><div class="mbar"><i style="width:40%;background:var(--${badCnt ? 'red' : 'ok'})"></i></div></button></div></div></div></div>`;
    }

    function render() {
      const { w, h } = getSize();
      const t = options.tier || tierOf(w, h);
      const D = state.D;
      const badAtt = D.attachments.filter(a => a.unreadable).length;
      const overLat = D.latency > 16.7 || D.frameMs > 16.7;
      applyTierAndThemeC(el, t, state.theme);
      el.dataset.tier = t; el.dataset.viz = state.viz;
      if (options.hostManaged) {
        state.expanded = t === 'FS' || h > 72;
      }

      const openDr = Boolean(state.node);
      const drMode = w >= 920 ? 'dock' : (w >= 600 ? 'float' : 'sheet');
      const vizSwHtml = `<div class="viz-sw" role="group"><span class="ind"></span>${C12_VIZ_ORDER.map(v => `<button type="button" data-viz="${v}" data-fsp-vsw="tech-drawer:${v}" aria-pressed="${state.viz === v}">${esc(tx(`c12.viz.${v}`, v))}</button>`).join('')}</div>`;
      const sumTxt = openDr
        ? (badAtt ? `${badAtt} 异常 · ${msStr(D.latency)}` : msStr(D.latency))
        : (badAtt ? `${badAtt} 附件异常 · ${msStr(D.latency)}` : `宿主 DB · ${msStr(D.latency)}`);
      const hdHtml = `<div class="hd"><span class="dot${badAtt ? ' bad' : (overLat ? ' wa' : '')}"></span><h2>${esc(state.viz === 'classic' ? tx('c12.title', '技术信息与附件') : tx('c12.titleAlt', '诊断与全局浓缩'))}</h2>${vizSwHtml}<span class="summary"><canvas class="fsp-hb" data-fsp-v="hb" aria-hidden="true"></canvas><span>${esc(sumTxt)}</span></span><button type="button" class="ib" data-a="rf" aria-label="刷新">${c12Svg('refresh')}</button><button type="button" class="pill fsp-lk" data-a="exp" data-fsp-techexp="${state.expanded ? '0' : '1'}">${esc(state.expanded ? tx('c12.collapse', '收起') : tx('c12.expand', '展开'))}</button><button type="button" class="ib" data-a="fs" aria-label="最大化">${c12Svg('full')}</button></div>`;

      const hostDg = options.ipcDiagnostics || null;
      const rg = state.range || (hostDg ? {
        from: hostDg.t1 ?? -60,
        to: hostDg.t2 ?? 0,
        items: { length: hostDg.sampleCount || 0 },
        ipcAvg: hostDg.ipcStat ? hostDg.ipcStat.avg : 0,
        renPeak: hostDg.renStat ? hostDg.renStat.max : 0,
        spikes: hostDg.spikes || []
      } : null);
      const rangeOpen = state.node === 'trange:selection' || Boolean(options.hostRangeDrawerOpen);
      const rangeBarHtml = rg ? `<div class="range-bar" data-testid="fsp-ipc-brush-diagbar">
        <span class="range-bar-win"><span class="range-bar-dot"></span>${Number(rg.from).toFixed(1)}s ~ ${Number(rg.to).toFixed(1)}s · ${rg.items.length} 点</span>
        <span class="range-bar-sep">·</span><span class="range-bar-kv">IPC 均<strong>${msStr(rg.ipcAvg)}</strong></span>
        <span class="range-bar-sep">·</span><span class="range-bar-kv">渲染峰<strong>${msStr(rg.renPeak)}</strong></span>
        <span class="range-bar-sep">·</span><span class="range-bar-kv">超 16.7ms 预算<strong class="${rg.spikes.length ? 'fsp-bad' : 'fsp-ok'}">${rg.spikes.length} 次</strong></span>
        <span class="range-bar-act"><button type="button" class="range-bar-open${rangeOpen ? ' is-active' : ''}" data-a="open-range" aria-expanded="${rangeOpen ? 'true' : 'false'}">${esc(rangeOpen ? tx('c12.drawer.openedRange', '明细已展开') : tx('c12.drawer.openRange', '展开抽屉明细 ›'))}</button><button type="button" class="range-bar-clear" data-a="clear-range" data-fsp-act="clearipcbrush">${c12Svg('close')}</button></span>
      </div>` : '';

      const overBudgetTotal = D.samples.filter(s => s.latencyMs > 16.7).length;
      const mainAvailW = (openDr && drMode === 'dock') ? Math.max(320, w - clamp(Math.round(w * 0.34), 320, 420)) : w;
      const cols = (w >= 960 || mainAvailW >= 620) ? 3 : (mainAvailW >= 480 ? 2 : 1);
      const readableCnt = D.attachments.length - badAtt;
      const attTotTok = sumArr(D.attachments.filter(a => !a.unreadable).map(a => a.tokens));

      const pipePaneInner = `<div class="item">${c12Svg('pipe')}${esc(tx('c12.pane.pipe', '采集管线'))}<small>#${D.refreshSeq}</small></div>
        <table class="fsp-tbl" data-fsp-table="tech_src"><thead><tr><th>模块</th><th>来源</th><th>状态</th><th>耗时</th></tr></thead><tbody>
          <tr><td>数据来源</td><td>宿主 DB</td><td><span class="ok">${esc(tx('c12.prec.exact', '精确'))}</span></td><td>${msStr(D.latency)}</td></tr>
          <tr><td>采集器 IPC</td><td>#${D.refreshSeq}</td><td><span class="ok">正常</span></td><td>${msStr(D.latency)}</td></tr>
          <tr><td>Shadow DOM</td><td>帧预算</td><td><span class="ok">正常</span></td><td>16.7ms</td></tr>
        </tbody></table>
        <div class="note"><span class="dot"></span>宿主 DB · ${D.requests.length} R / ${D.stepsCount} S · 60 fps</div>`;

      const fieldsPaneHtml = `<div class="fsp-pane">
        <div class="item">${c12Svg('field')}${esc(tx('c12.pane.fields', 'API 字段覆盖率'))}<small>${D.fieldCoverage.length} 项</small></div>
        <table class="fsp-tbl" data-fsp-table="tech_fld"><thead><tr><th>字段</th><th>笔数</th><th>覆盖率</th><th>精度</th></tr></thead><tbody>${D.fieldCoverage.map(fc => {
          const pCls = fc.precision === 'exact' ? 'fsp-ok' : (fc.precision === 'estimated' ? 'fsp-wa' : 'muted');
          const pLbl = tx(`c12.prec.${fc.precision}`, fc.precision);
          const barCol = fc.precision === 'estimated' ? 'amber' : 'sea';
          return `<tr><td>${esc(fc.fieldName)}</td><td>${fc.coveredCount}/${fc.totalCount}</td><td><span class="track"><i style="width:${clamp(fc.coveragePct, 0, 100).toFixed(1)}%;background:var(--${barCol})"></i></span>${pctStr(fc.coveragePct)}</td><td><span class="tag ${pCls}">${esc(pLbl)}</span></td></tr>`;
        }).join('')}</tbody></table>
      </div>`;

      const attPaneHtml = `<div class="fsp-pane">
        <div class="item">${c12Svg('att')}${esc(tx('c12.pane.att', '会话附件'))}<small>${readableCnt} / ${D.attachments.length} ${esc(tx('c12.readable', '可读'))}</small></div>
        <table class="fsp-tbl" data-fsp-table="tech_att"><thead><tr><th>附件</th><th>状态</th><th>Token</th><th>请求</th></tr></thead><tbody>${D.attachments.slice(0, 20).map(a => `<tr class="${a.unreadable ? 'fsp-warnrow' : ''}${a.reqNum && state.node === `req:${a.reqNum}` ? ' sel' : ''}"${a.reqNum ? ` data-fsp-f="req:${a.reqNum}" tabindex="0" aria-selected="${state.node === `req:${a.reqNum}` ? 'true' : 'false'}"` : ''}><td><span class="bar">${c12Svg(a.icon)}${esc(a.name)}</span></td><td><span class="${a.unreadable ? 'fsp-bad' : 'fsp-ok'}">${esc(a.unreadable ? tx('c12.unreadable', '不可读') : tx('c12.readable', '可读'))}</span></td><td>${a.unreadable ? '—' : fmtInt(a.tokens)}</td><td>${a.reqNum ? `R${a.reqNum}` : '—'}</td></tr>`).join('')}</tbody></table>
        <div class="note">${badAtt ? `<span class="fsp-bad">${badAtt} 项附件读取异常</span>` : `<span class="ok">附件均可读取</span>`}<span class="sp">${fmtInt(attTotTok)} Token</span></div>
      </div>`;

      const ledgersInner = cols === 2
        ? `<div class="fsp-pane">${pipePaneInner}${fieldsPaneHtml}</div>${attPaneHtml}`
        : `<div class="fsp-pane">${pipePaneInner}</div>${fieldsPaneHtml}${attPaneHtml}`;

      const lastReq = D.requests[D.requests.length - 1];
      const lastReqKey = `req:${lastReq ? lastReq.n : 38}`;
      const footHtml = `<div class="foot flex"><span class="muted">90s 采集窗口 · ${overBudgetTotal ? `${overBudgetTotal} 次超预算` : '全部达标'}</span><span class="sp"></span><button type="button" data-fsp-f="flag:cache_break" aria-expanded="${state.node === 'flag:cache_break' ? 'true' : 'false'}">断缓归因 ›</button><button type="button" data-fsp-f="${lastReqKey}" aria-expanded="${state.node === lastReqKey ? 'true' : 'false'}">请求 R${lastReq ? lastReq.n : 38} ›</button></div>`;

      const classicBody = `<div class="chart">
          <div class="metrics"><b>采集延迟</b><span class="legend flex"><i class="sea"></i>IPC <strong>${msStr(D.latency)}</strong></span><span class="legend flex"><i class="wa"></i>渲染 <strong>${msStr(D.frameMs)}</strong></span>${overBudgetTotal ? `<span class="fsp-bad">${overBudgetTotal} 次超预算</span>` : ''}<span class="muted sp">90s · 预算 16.7ms</span></div>
          <div class="plot"><canvas data-fsp-v="ipclat" tabindex="0" aria-label="90 秒采集延迟与渲染耗时波形"></canvas><div class="hint" hidden></div></div>
          ${rangeBarHtml}
        </div>
        <div class="ledgers fsp-split${cols}">${ledgersInner}</div>${footHtml}`;

      const useExtDrawer = Boolean(options.drawerEl || options.externalDrawer);
      const crumbLbl = c12NodeLabel(state.node);
      const innerDrHtml = useExtDrawer ? '' : `<div id="fsp-drawer-backdrop"${!(openDr && drMode === 'float') ? ' hidden' : ''}></div><aside id="fsp-drawer" class="fsp-drawer fsp-${drMode}${openDr ? ' fsp-on' : ''}"${!openDr ? ' hidden' : ''}><div class="dhead"><button type="button" class="fsp-dback" data-dact="back"${!state.history.length ? ' hidden' : ''}>← 返回</button><div class="fsp-dcrumb"><button type="button" data-dact="close">${esc(tx('c12.drawer.all', '全部'))}</button><span>›</span><span>${esc(crumbLbl)}</span></div><button type="button" class="iso sp" data-dact="iso" aria-pressed="${state.isolated}">${c12Svg('iso')}${esc(tx('c12.drawer.iso', '隔离'))}</button><button type="button" class="ib" data-dact="close" aria-label="关闭">${c12Svg('close')}</button></div><div class="db">${openDr ? drawerBodyHTML() : ''}</div></aside>`;

      setCardHtmlKeepRzC(el, `<div class="t12-shell"><div class="t12-main${openDr ? ' is-drawer-open' : ''}">${hdHtml}<div class="bd"${!state.expanded ? ' hidden' : ''}>${state.viz === 'classic' ? classicBody : `<canvas data-fsp-v="ipclat" hidden></canvas>${altViewHTML()}`}</div></div>${innerDrHtml}</div>`, 'tech-drawer');

      placeSlidingInd(el.querySelector('.viz-sw'), '.ind', true);
      const hbCv = el.querySelector('canvas.fsp-hb');
      if (hbCv) { hbCv._brush = null; hbCv._hit = null; hbCv.style.cursor = 'default'; drawHeartbeat(hbCv); }
      const ipclatCv = el.querySelector('canvas[data-fsp-v="ipclat"]');
      if (ipclatCv && !ipclatCv.hidden && state.expanded) {
        drawPlot(ipclatCv);
        bindPlotEvents(ipclatCv);
      }

      const drTarget = options.drawerEl || el.querySelector('#fsp-drawer');
      if (useExtDrawer && drTarget) {
        drTarget.hidden = !openDr;
        if (openDr) {
          drTarget.innerHTML = `<div class="dhead"><div class="fsp-dcrumb"><button type="button" data-dact="close">${esc(tx('c12.drawer.all', '全部'))}</button><span>›</span><span>${esc(crumbLbl)}</span></div><button type="button" class="ib sp" data-dact="close">${c12Svg('close')}</button></div><div class="db">${drawerBodyHTML()}</div>`;
          drTarget.querySelectorAll('[data-dact="close"]').forEach(b => { b.onclick = () => { state.node = null; render(); }; });
        }
      }
      fitDrawerFold(drTarget);
    }

    function selectRange(t0, t1) {
      if (state.viz !== 'classic') { state.viz = 'classic'; render(); }
      const pg = state.plotGeo;
      if (!pg) return null;
      const lo = Math.min(t0, t1), hi = Math.max(t0, t1);
      const matched = pg.points.filter(b => b.t >= lo - 0.05 && b.t <= hi + 0.05);
      state.range = matched.length ? buildRangeStats(matched) : null;
      if (state.range) state.node = 'trange:selection';
      render();
      if (options.onOpenDrawer && state.node) options.onOpenDrawer(state.node, state.range);
      return state.range;
    }

    let activePlotCleanup = null;

    function bindPlotEvents(cv) {
      if (typeof activePlotCleanup === 'function') {
        try { activePlotCleanup(); } catch (_) {}
        activePlotCleanup = null;
      }
      const ownerWin = (cv.ownerDocument && cv.ownerDocument.defaultView) || (typeof window !== 'undefined' ? window : null);
      let start = null, rect = null, dragging = false, hit = [], box = null, sawButtonsOnDown = false, blurBound = false;
      const getLocal = e => {
        const r = rect || cv.getBoundingClientRect();
        return { x: (e.clientX - r.left) * cv.width / Math.max(1, r.width), y: (e.clientY - r.top) * cv.height / Math.max(1, r.height) };
      };
      const unbindBlur = () => {
        if (!blurBound) return;
        blurBound = false;
        if (ownerWin && typeof ownerWin.removeEventListener === 'function') {
          try { ownerWin.removeEventListener('blur', onWinBlur); } catch (_) {}
        }
      };
      const repaintIdle = () => {
        const pg = state.plotGeo;
        if (!pg || typeof pg.paint !== 'function') return;
        if (state.range && Array.isArray(state.range.ids)) {
          const prevHits = pg.points.filter(b => state.range.ids.includes(b.seq * 2 + b.lane));
          if (prevHits.length) {
            const pad = 4 * pg.d;
            const xs = prevHits.map(b => b.x), ys = prevHits.map(b => b.y);
            pg.paint({ x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 }, prevHits);
            return;
          }
        }
        pg.paint(null, []);
      };
      const finishDrag = (commit) => {
        if (!start) return;
        const pid = start.id;
        const wasDrag = dragging;
        const pickedHits = hit;
        start = null;
        dragging = false;
        rect = null;
        hit = [];
        box = null;
        sawButtonsOnDown = false;
        unbindBlur();
        try { if (typeof cv.hasPointerCapture === 'function' && cv.hasPointerCapture(pid)) cv.releasePointerCapture(pid); } catch (_) {}
        if (commit && wasDrag) {
          state.range = pickedHits.length ? buildRangeStats(pickedHits) : null;
          state.node = state.range ? 'trange:selection' : null;
          render();
          if (options.onOpenDrawer && state.node) options.onOpenDrawer(state.node, state.range);
        } else if (wasDrag) {
          repaintIdle();
        }
      };
      const onWinBlur = () => {
        finishDrag(false);
      };
      cv.onpointerdown = e => {
        if (e.button !== 0 || !state.plotGeo) return;
        rect = cv.getBoundingClientRect();
        const pt = getLocal(e), pg = state.plotGeo;
        start = { x: clamp(pt.x, pg.left, pg.right), y: clamp(pt.y, pg.top, pg.bottom), id: e.pointerId, pt };
        dragging = false; hit = []; box = null;
        sawButtonsOnDown = Boolean(typeof e.buttons === 'number' && (e.buttons & 1));
        if (!blurBound && ownerWin && typeof ownerWin.addEventListener === 'function') {
          try { ownerWin.addEventListener('blur', onWinBlur); blurBound = true; } catch (_) {}
        }
        try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      };
      cv.onpointermove = e => {
        if (!start || !state.plotGeo) return;
        if (e.pointerId !== undefined && start.id !== undefined && e.pointerId !== start.id) return;
        const isRealMouseReleased = typeof e.buttons === 'number'
          && e.buttons === 0
          && (!e.pointerType || e.pointerType === 'mouse')
          && (sawButtonsOnDown || e.isTrusted === true);
        if (isRealMouseReleased) {
          finishDrag(false);
          return;
        }
        const pt = getLocal(e), pg = state.plotGeo;
        if (!dragging && Math.hypot(pt.x - start.pt.x, pt.y - start.pt.y) > 3 * pg.d) dragging = true;
        if (!dragging) return;
        const x = clamp(pt.x, pg.left, pg.right), y = clamp(pt.y, pg.top, pg.bottom);
        box = { x: Math.min(start.x, x), y: Math.min(start.y, y), w: Math.abs(start.x - x), h: Math.abs(start.y - y) };
        hit = pg.points.filter(p => p.x + 2 * pg.d >= box.x && p.x - 2 * pg.d <= box.x + box.w);
        pg.paint(box, hit);
      };
      cv.onpointerup = e => {
        if (!start || e.pointerId !== start.id) return;
        finishDrag(true);
      };
      cv.onpointercancel = e => {
        if (!start) return;
        if (e && e.pointerId !== undefined && start.id !== undefined && e.pointerId !== start.id) return;
        finishDrag(false);
      };
      cv.onlostpointercapture = () => {
        finishDrag(false);
      };
      activePlotCleanup = () => {
        finishDrag(false);
        unbindBlur();
        cv.onpointerdown = null;
        cv.onpointermove = null;
        cv.onpointerup = null;
        cv.onpointercancel = null;
        cv.onlostpointercapture = null;
      };
    }

    const onClick = e => {
      if (options.hostManaged && e.target && e.target.closest && e.target.closest('[data-fsp-vsw],[data-fsp-techexp],[data-fsp-act="clearipcbrush"],[data-fsp-f]')) return;
      const vBtn = e.target.closest('button[data-viz]');
      if (vBtn) { state.viz = vBtn.dataset.viz; render(); return; }
      const fNode = e.target.closest('[data-fsp-f]');
      if (fNode && fNode.dataset.fspF) {
        const inDrawer = Boolean(fNode.closest('#fsp-drawer'));
        const nextNode = fNode.dataset.fspF;
        if (!inDrawer && state.node === nextNode) {
          state.node = null;
          state.history = [];
          render();
          if (options.onOpenDrawer) options.onOpenDrawer(null, state.range);
          return;
        }
        if (state.node && state.node !== nextNode) state.history.push(state.node);
        state.node = nextNode;
        render();
        if (options.onOpenDrawer) options.onOpenDrawer(state.node, state.range);
        return;
      }
      const dAct = e.target.closest('[data-dact]');
      if (dAct) {
        const a = dAct.dataset.dact;
        if (a === 'close') { state.node = null; state.history = []; render(); if (options.onOpenDrawer) options.onOpenDrawer(null, state.range); return; }
        if (a === 'back') { state.node = state.history.pop() || null; render(); return; }
        if (a === 'iso') { state.isolated = !state.isolated; render(); return; }
        if (a === 'back-range') { state.node = 'trange:selection'; render(); return; }
        if (a === 'clear-range') { state.range = null; if (state.node === 'trange:selection') state.node = null; render(); return; }
      }
      if (e.target.id === 'fsp-drawer-backdrop') { state.node = null; state.history = []; render(); if (options.onOpenDrawer) options.onOpenDrawer(null, state.range); return; }
      const actBtn = e.target.closest('[data-a]');
      if (actBtn) {
        const a = actBtn.dataset.a;
        if (a === 'exp') { state.expanded = !state.expanded; render(); return; }
        if (a === 'open-range') {
          const isRangeOpen = state.node === 'trange:selection' || Boolean(options.hostRangeDrawerOpen);
          if (isRangeOpen) {
            state.node = null;
            state.history = [];
            render();
            if (options.onOpenDrawer) options.onOpenDrawer(null, state.range);
          } else {
            state.node = 'trange:selection';
            render();
            if (options.onOpenDrawer) options.onOpenDrawer(state.node, state.range);
          }
          return;
        }
        if (a === 'clear-range') { state.range = null; if (state.node === 'trange:selection') state.node = null; render(); return; }
        if (a === 'rf') { state.D.refreshSeq += 1; render(); if (options.onRefresh) options.onRefresh(); return; }
        if (a === 'fs' && options.onMaximize) { options.onMaximize(); return; }
      }
    };

    const onKeyDown = e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') {
        if (state.node) {
          e.preventDefault();
          e.stopPropagation();
          state.node = null;
          state.history = [];
          render();
          if (options.onOpenDrawer) options.onOpenDrawer(null, state.range);
          return;
        }
        if (state.range) {
          e.preventDefault();
          e.stopPropagation();
          state.range = null;
          render();
        }
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tag = String(e.target && e.target.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
      const fRow = e.target.closest && e.target.closest('tr[data-fsp-f]');
      if (fRow) {
        e.preventDefault();
        e.stopPropagation();
        fRow.click();
        return;
      }
      const cv = e.target.closest && e.target.closest('canvas[data-fsp-v="ipclat"]');
      if (cv && state.range) {
        e.preventDefault();
        e.stopPropagation();
        const isRangeOpen = state.node === 'trange:selection' || Boolean(options.hostRangeDrawerOpen);
        if (isRangeOpen) {
          state.node = null;
          state.history = [];
          render();
          if (options.onOpenDrawer) options.onOpenDrawer(null, state.range);
        } else {
          state.node = 'trange:selection';
          render();
          if (options.onOpenDrawer) options.onOpenDrawer(state.node, state.range);
        }
      }
    };

    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKeyDown);
    const ro = (!options.disableResizeObserver && typeof ResizeObserver !== 'undefined') ? new ResizeObserver(() => render()) : null;
    if (ro) ro.observe(el);
    render();

    return {
      update(nextData, nextOpts) {
        if (nextOpts && typeof nextOpts === 'object') Object.assign(options, nextOpts);
        state.D = normalizeLiveData12(nextData);
        state.theme = detectTheme(el, options);
        if (options.hostManaged) {
          if (C12_VIZ_ORDER.includes(options.cardView)) state.viz = options.cardView;
          if (!options.ipcDiagnostics) state.range = null;
        }
        render();
      },
      tickLive(pulse) {
        state.beat = (state.beat + 0.045) % 1;
        const hbCv = el.querySelector('canvas.fsp-hb');
        if (hbCv) drawHeartbeat(hbCv);
        const pg = state.plotGeo;
        if (pg && pg.cv && !pg.cv.hidden && pg.points && pg.points.length) {
          const ctx = pg.cv.getContext('2d');
          if (!ctx) return;
          const p = Number.isFinite(pulse) ? pulse : 0.5;
          const last = pg.points[pg.points.length - 1];
          ctx.save();
          ctx.fillStyle = '#51C4AE';
          ctx.globalAlpha = 0.25 + 0.55 * p;
          ctx.beginPath(); ctx.arc(last.x, last.y, (1.8 + 1.5 * p) * pg.d, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      },
      setView(v) { if (C12_VIZ_ORDER.includes(v)) { state.viz = v; render(); } },
      setTheme(th) { state.theme = th === 'light' ? 'light' : 'dark'; render(); },
      redrawTheme(th, sharedCss) {
        state.theme = th === 'light' ? 'light' : 'dark';
        const t = el.dataset.tier || options.tier || 'L';
        applyTierAndThemeC(el, t, state.theme);
        state.sharedCss = sharedCss || null;
        try {
          const hbCv = el.querySelector('canvas.fsp-hb');
          if (hbCv) drawHeartbeat(hbCv);
          const ipclatCv = el.querySelector('canvas[data-fsp-v="ipclat"]');
          if (ipclatCv && !ipclatCv.hidden && state.expanded) drawPlot(ipclatCv);
        } finally {
          state.sharedCss = null;
        }
      },
      selectRange,
      openNode(node) { state.node = node; render(); },
      closeDrawer() { state.node = null; render(); },
      resize(w, h) {
        if (Number.isFinite(Number(w)) && Number(w) > 0) options.width = Math.round(Number(w));
        if (Number.isFinite(Number(h)) && Number(h) > 0) options.height = Math.round(Number(h));
        render();
      },
      getState() { return { viz: state.viz, node: state.node, range: state.range ? { from: state.range.from, to: state.range.to, count: state.range.items.length, spikes: state.range.spikes.length } : null, theme: state.theme }; },
      destroy() {
        if (typeof activePlotCleanup === 'function') {
          try { activePlotCleanup(); } catch (_) {}
          activePlotCleanup = null;
        }
        el.removeEventListener('click', onClick);
        el.removeEventListener('keydown', onKeyDown);
        if (ro) ro.disconnect();
      }
    };
  }

  const ProtoPackC = {
    version: '1.0.0',
    PROTO_C_I18N,
    mountCard07,
    mountCard09,
    mountCard10,
    mountCard12,
    cards: {
      'context-inspector': mountCard07,
      'file-radar': mountCard09,
      'command-audit': mountCard10,
      'tech-drawer': mountCard12
    },
    helpers: {
      tierOf,
      compactTreemapEntries,
      normalizeLiveData07,
      normalizeLiveData09,
      normalizeLiveData10,
      normalizeLiveData12
    }
  };

  if (typeof globalThis !== 'undefined') globalThis.__AGProtoPackC = ProtoPackC;
  if (typeof window !== 'undefined') window.__AGProtoPackC = ProtoPackC;
  if (typeof module !== 'undefined' && module.exports) module.exports = ProtoPackC;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
