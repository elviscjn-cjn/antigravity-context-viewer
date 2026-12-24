'use strict';
/**
 * 渲染层与 Sidecar 面板严格国际化静态校验工具 (scripts/check-i18n-strict.js)
 *
 * 检查范围：
 * 1. 代码与模板中引用的 i18n 键必须存在于主词典（PANEL_I18N + 17 个扩展语言包）或 sidecar-i18n.json；
 * 2. src/renderer/template.html 中的可见文本及可翻译属性必须带有 data-i18n* 标记；
 * 3. src/renderer 与 sidecars/panel 中不得存在仅判断 en / zh-TW / zh-CN 的三语言硬编码分支；
 * 4. src/renderer 与 sidecars/panel 业务代码中不得存在未国际化的写死中文界面文案。
 *
 * 所有例外必须逐条登记在清单中并注明原因，不得整文件跳过。
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

const REGISTERED_DICT_CONSTANTS = {
  'src/renderer/i18n.js': ['PANEL_I18N', 'BACKEND_EXACT_TRANSLATIONS', 'PANEL_LANGUAGES', 'EXTRA_PHRASE_MAP', 'EXTRA_COUNTRY_LOCALES'],
  'src/renderer/context-settings-ui.js': ['LOCAL_EXTRA_I18N', 'SEARCH_EXTRA_COPY', 'REL_AGE_OFFLINE_DICT'],
  'src/renderer/insights-and-views.js': ['INSIGHTS_I18N'],
  'src/renderer/heatmap.js': ['OM_PROFILE_HM_I18N', 'OM_ACTIVITY_SUBVIEW_I18N', 'OM_ACTIVITY_SUBVIEW_CATALOG', 'OM_PROFILE_MONTH_I18N_FALLBACK'],
  'src/renderer/status-pill.js': ['UI_COPY', 'STATUS_LABELS'],
  'src/renderer/aux-quick-switch.js': ['AUX_QS_I18N'],
  'src/renderer/morph-indicator-toolbar.js': ['MTB_I18N'],
  'src/renderer/agent-collab-hub.js': ['OM_COLLAB_I18N'],
  'src/renderer/context-inspector.js': ['OM_CTX_I18N'],
  'src/renderer/execution-trace.js': ['OM_TRACE_I18N'],
  'src/renderer/preset-board-upgrades.js': ['PRESET_UPGRADE_I18N'],
  'src/renderer/req-sort-dropdown.js': ['REQ_SORT_I18N'],
  'src/renderer/requests-table.js': ['RT_FALLBACK_I18N'],
  'src/renderer/next-prompt-alignment.js': ['NEXT_PROMPT_ALIGN_I18N'],
  'src/renderer/sidebar-account.js': ['SIDEBAR_QUOTA_I18N'],
  'src/renderer/sidebar-quick-pin.js': ['QUICK_PIN_COPY'],
  'src/renderer/right-pane-session.js': ['RIGHT_PANE_SESSION_I18N'],
  'src/renderer/session-export.js': ['SESSION_EXPORT_I18N'],
  'src/renderer/context-menu-hub.js': ['CONTEXT_MENU_I18N'],
  'src/renderer/aux-file-tabs.js': ['AUX_FILE_TABS_I18N'],
  'src/renderer/composer-drafts.js': ['COMPOSER_DRAFTS_I18N'],
  'src/renderer/sidebar-status.js': ['SIDEBAR_STATUS_I18N'],
  'src/renderer/code-block-collapse.js': ['CODE_COLLAPSE_I18N'],
  'src/renderer/compact-right-pane.js': ['COMPACT_I18N'],
  'src/renderer/main.js': ['SESSION_FOUR_VIEWS_I18N', 'COUNTRY_OPTIONS', 'CURRENCY_OPTIONS', 'SWARM_NATIVE_ZH'],
  'src/renderer/model-speed-compare.js': ['SPEED_COMPARE_I18N'],
  'src/renderer/plan-page-redesign.js': ['PLAN_REDESIGN_I18N'],
  'src/renderer/host-settings.js': ['AC_UPGRADE_I18N'],
  'src/renderer/work-steps-translator.js': ['ACTION_PREFIX_MAP', 'FIXED_SUMMARY_CLAUSE_MAP', 'SUBAGENT_TYPE_MAP', 'WORK_STEPS_ZH_DICT'],
  'src/renderer/session-batch-manager.js': ['SESSION_BATCH_I18N'],
  'src/renderer/command-palette-and-nav.js': ['CMD_PALETTE_I18N']
};

/**
 * 逐条登记的三语言分支例外清单（不得整文件跳过）
 */
const THREE_LANG_ALLOWLIST = [
  {
    file: 'src/renderer/i18n.js',
    pattern: /PANEL_I18N|BACKEND_EXACT_TRANSLATIONS|normalizePanelLanguage|tForLang|translateBackendText|localizeDictForLang|translateUiPhrase|formatDurationForLang|isRtlPanelLanguage|getPanelDateLocale|currentPanelLanguage\s*(?:===|!==)|lang\s*(?:===|!==)|norm\s*(?:===|!==)|code\s*(?:===|!==)/,
    reason: 'i18n 核心运行时的底层语言解析、基础三语词典查表与 17 扩展语回退派发'
  },
  {
    file: 'src/renderer/insights-and-views.js',
    pattern: /if \(lang !== 'zh-CN' && lang !== 'zh-TW'\)/,
    reason: '非中文语言下通过 Intl.DisplayNames 将地区代码本地化为当前语言名称的分支'
  },
  {
    file: 'src/renderer/compact-right-pane.js',
    pattern: /norm\s*===\s*'zh-TW'\s*\?\s*['"][萬億]['"]/,
    reason: '中文大数紧凑单位（万/亿 vs 萬/億）属于 CJK 数字进位规则，非文案漏翻'
  },
  {
    file: 'src/renderer/main.js',
    pattern: /const wantChinese = targetLang === 'zh-CN'/,
    reason: '客户端宿主界面汉化模块仅提供中/英切换开关，判断目标语言是否为简体中文'
  },
  {
    file: 'src/renderer/main.js',
    pattern: /const ptsSep = \(currentPanelLanguage === 'zh-CN'/,
    reason: 'CJK 无空格拼接与西文空格拼接的排版分隔符规则'
  },
  {
    file: 'src/renderer/host-settings.js',
    pattern: /if \(lang === 'zh-CN' \|\| lang === 'zh-TW' \|\| lang === 'en'\)/,
    reason: 'AC_UPGRADE_I18N 查表函数在基础三语直接取值、其余 17 语走 __AG_TR__ 翻译的派发分支'
  },
  {
    file: 'src/renderer/quota-board.js',
    pattern: /:\s*\(currentPanelLanguage === 'en' \? en : \(currentPanelLanguage === 'zh-TW' \? zhTw : zhCn\)\)\)/,
    reason: 'quota-board 内部 tr() 辅助函数在 __AG_TR__ 不可用时的离线兜底'
  },
  {
    file: 'src/renderer/dropdown.js',
    pattern: /if \(currentPanelLanguage === '(?:zh-CN|zh-TW|en)'\)/,
    reason: '区域/货币名称下拉项优先按当前语言取 label/labelTw/labelEn 并经由 Intl.DisplayNames 本地化'
  }
];

/**
 * 逐条登记的写死中文例外清单（仅允许宿主 DOM 检测词、搜索别名、内部识别正则、技术数据表与语言自称）
 */
const HARDCODED_ZH_ALLOWLIST = [
  {
    file: 'src/renderer/host-settings.js',
    pattern: /\['(?:preferences|agent|system|projects|account)',\s*\/\^\(\?:|const\s+SIDEBAR_ENV_BTN_RE\s*=/,
    reason: '识别宿主客户端设置侧栏分组小标题与环境按钮的多语种 DOM 探测正则'
  },
  {
    file: 'src/renderer/usage-billing-center.js',
    pattern: /\\bfree\\b\|gratis\|individual_free\|免费/,
    reason: '识别后端套餐档位文本是否为免费档的内部匹配正则'
  },
  {
    file: 'src/renderer/aux-quick-switch.js',
    pattern: /if\s*\(\/\\b(?:swarm|browser|terminal|review)\\b/,
    reason: '识别宿主客户端辅助栏页签标题的中英文匹配正则'
  },
  {
    file: 'src/renderer/compact-right-pane.js',
    pattern: /unitWan|unitYi|unitMatch|bareCacheRe|deferred|5H\|7D|labelTxt|切换概览面板|插件\|外掛|最小化\|最大化|toggle-sidebar\|sidebar-toggle/,
    reason: '中文数字单位解析、行内裸缓存文本匹配正则、宿主按钮与概览分组标题的 DOM 识别匹配正则'
  },
  {
    file: 'src/renderer/command-palette-and-nav.js',
    pattern: /keywords:\s*\[/,
    reason: '命令面板跨语种模糊搜索匹配关键词别名表，展示标题全部经由 CMD_PALETTE_I18N 与 __AG_LOCALIZE_DICT__ 本地化为 21 种语言'
  },
  {
    file: 'src/renderer/composer-glow.js',
    pattern: /aria-label\*=|press\\s\+enter\\s\+to\\s\+send|\/send\|发送\|發送\/i/,
    reason: '定位宿主客户端输入框与发送按钮的 DOM 选择器及属性匹配正则'
  },
  {
    file: 'src/renderer/composer-drafts.js',
    pattern: /SEND_BTN_LABEL_RE/,
    reason: '识别宿主聊天输入框原生发送按钮的多语种 DOM 探测正则'
  },
  {
    file: 'src/renderer/execution-trace.js',
    pattern: /if\s*\((?:raw|s)\s*===\s*'/,
    reason: '将后端历史轨迹中的中文节点类型名称归一化映射到多语言词典键'
  },
  {
    file: 'src/renderer/model-speed-compare.js',
    pattern: /\/.*[\u4e00-\u9fff].*\//,
    reason: '按正则匹配历史样本中的中文备注标识'
  },
  {
    file: 'src/renderer/turn-branch.js',
    pattern: /querySelector|aria-label=/,
    reason: '查找宿主客户端消息行内原生按钮（复制、派生分支、更多操作）的 DOM 选择器'
  },
  {
    file: 'src/renderer/context-menu-hub.js',
    pattern: /EXTERNAL_BROWSER_BTN_RE/,
    reason: '识别宿主侧栏网页预览「在外部浏览器中打开」原生按钮的中英文探测正则'
  },
  {
    file: 'src/renderer/quota-board.js',
    pattern: /cleanUpstream !== '未知'|trimmed === '未知'|tr\(|'剩余 |'剩餘 /,
    reason: '过滤后端占位值“未知”以及调用 tr()/__AG_TR__ 多语言短语映射的源文案参数'
  },
  {
    file: 'src/renderer/ctx-breakdown.js',
    pattern: /label:\s*\{\s*'zh-CN':/,
    reason: '上下文拆解分类表，渲染时通过 __AG_TR__ 映射到 21 种语言并在 check-locales.js 注册短语'
  },
  {
    file: 'src/renderer/typing-predictor.js',
    pattern: /PREFIX_LABEL_RE|HEADER_ONLY_RE|META_OR_REFUSAL_RE|ASSISTANT_PERSONA_LEAK_RE|'请帮我|'帮我|'检查一下|'运行单元|'继续执行|'请直接|'请解释|'把上面|'确认一下|'把报错|'先不要|'验证一下/,
    reason: '预测文本清洗正则与中文输入语境下的本地续写候选语料'
  },
  {
    file: 'src/renderer/context-budget-engine.js',
    pattern: /formulaNote\s*=|policyNote\s*=|vendor:\s*'其他'|errorMessage:\s*dispatched\.errorMessage/,
    reason: '预算引擎共享模块输出的协议说明/厂商键，渲染层展示时全部经由 translateBackendText 或 formatVendorLabel 本地化'
  },
  {
    file: 'src/renderer/context-settings-ui.js',
    pattern: /keywords:|<option value="(?:zh-(?:CN|TW)|ja)">|data-i18n|ag-ns-|\b(?:zh|tw)\s*:|trLocal\(|^\s*'[^']*'[,]?$|labels\.\w+|lbls\.\w+|tx\(|BRAND_ALIASES|kw:\s*\[|data-label-expand|data-label-collapse|status\.radial|resolvePlan|low\.includes\(|raw === '未知'|^\s*[a-zA-Z0-9_]+:\s*'|'panel language'|'简体中文'/,
    reason: '设置搜索索引别名、20 语语言自称关键词、trLocal(__AG_TR__) 短语源、外层已本地化 labels 对象的离线兜底及 data-i18n 占位文本'
  },
  {
    file: 'src/renderer/dashboard-grid.js',
    pattern: /upg\.formatCopy\(/,
    reason: '优先使用多语言模块 formatCopy 后的离线兜底值'
  },
  {
    file: 'src/renderer/ui-feedback.js',
    pattern: /\/\[\\u4e00-\\u9fff\]\/\.test\(opts\.errorPrefix\)/,
    reason: '按前缀是否为中文选择全角或半角冒号排版分隔符'
  },
  {
    file: 'src/renderer/dynamic-bg.js',
    pattern: /'zh-CN':|'zh-TW':|tx\(|querySelector|aria-label|keywords:|data-label-expand|data-label-collapse|\/.*[\u4e00-\u9fff].*\//,
    reason: '内置主题参数三语源词典（通过 tx() 映射 20 语）、设置搜索关键词及宿主 DOM 匹配正则'
  },
  {
    file: 'src/renderer/typing-prediction-fx.js',
    pattern: /'zh-CN':|'zh-TW':|tx\(|keywords:|data-label-expand|data-label-collapse/,
    reason: '光效预设三语源词典（通过 tx() 映射 20 语）与设置搜索关键词'
  },
  {
    file: 'src/renderer/execution-trace.js',
    pattern: /if\s*\((?:raw|s)\s*===\s*'|s\.match\(/,
    reason: '将后端历史轨迹中的中文节点类型名称归一化映射到多语言词典键'
  },
  {
    file: 'src/renderer/host-transport.js',
    pattern: /error:\s*'当前 IDE 宿主模式不支持该桌面端专属功能'/,
    reason: '传输层标准错误消息，UI 展示时经由 translateBackendText 本地化'
  },
  {
    file: 'src/renderer/insights-and-views.js',
    pattern: /\/.*[\u4e00-\u9fff].*\/|querySelector|aria-label\*=|copy\.\w+\s*\|\||copyText\.\w+\s*\|\||locale === 'zh-CN'/,
    reason: '宿主 DOM 匹配正则、宿主按钮 aria-label 选择器、CJK 月份后缀规则与已本地化 copy 对象的离线兜底'
  },
  {
    file: 'src/renderer/next-prompt-particles.js',
    pattern: /const re = |const hasCJK = /,
    reason: '粒子分词与 CJK 字符检测正则'
  },
  {
    file: 'src/renderer/host-settings-nav-align.js',
    pattern: /\/browser\|浏览器\|瀏覽器\/i/,
    reason: '宿主原生设置导航栏按钮识别正则'
  },
  {
    file: 'src/renderer/next-prompt.js',
    pattern: /\/Ask anything\||NEXT_PROMPT_PURE_TIMESTAMP_RE|NEXT_PROMPT_SR_PREFIX_RE|NEXT_PROMPT_NOISE_BUTTON_RE/,
    reason: '宿主原生输入框占位及对话消息 DOM 噪声/时间戳/屏幕阅读器前缀识别正则'
  },
  {
    file: 'src/renderer/sidebar-status.js',
    pattern: /\/归档\|歸檔\|archive/,
    reason: '宿主侧栏右键菜单归档/删除项识别正则'
  },
  {
    file: 'src/renderer/plan-page-redesign.js',
    pattern: /^\['[A-Z]{2,4}',|raw === '未知'|\/.*[\u4e00-\u9fff].*\/|item\.code === 'AUTO'/,
    reason: '国家/地区与货币元数据表、周期/倍率正则识别及标准协议键值拼接'
  },
  {
    file: 'src/renderer/dropdown.js',
    pattern: /label:\s*'|labelTw:\s*'|regionName|currencyName|'未知'|'月付'|'年付'|'免费\/赠送'|'随套餐赠送\/免费'|'随套餐包含'|'其他周期'|'正常付费订阅'|aliases:\s*\[|未在当前会话中获取/,
    reason: '地区/货币下拉元数据表与后端存储协议枚举值（渲染前经由 localizeRegionDisplayValue / localizeBillingCycleLabel 本地化）'
  },
  {
    file: 'src/renderer/sidebar-account.js',
    pattern: /querySelector|aria-label|test\(|includes\(|match\(|replace\(|t\(['"][^'"]+['"]\)\s*\|\|/,
    reason: '宿主侧栏原生节点 DOM 匹配词及 t() 查表后的离线兜底'
  },
  {
    file: 'src/renderer/host-settings.js',
    pattern: /querySelector|aria-label|test\(|includes\(|match\(|textContent|SETTINGS_CATEGORY_LABEL_RE|nonSettingsActionRe|SETTINGS_MODAL_LABEL_RE|NON_SETTINGS_DIALOG_LABEL_RE|SEARCH_INPUT_HINT_RE|ns\.settings\.aria/,
    reason: '宿主原生设置导航栏与弹窗识别正则及 ns.settings.aria 兜底'
  },
  {
    file: 'src/renderer/sidebar-quick-pin.js',
    pattern: /querySelector|aria-label|test\(|includes\(|match\(|timeRe/,
    reason: '识别宿主侧边栏固定会话、时间戳与操作按钮的 DOM 匹配词'
  },
  {
    file: 'src/renderer/right-pane-session.js',
    pattern: /querySelector|aria-label|test\(|includes\(|match\(|copy\.\w+\s*\|\|/,
    reason: '识别宿主右侧栏按钮的 DOM 匹配词及已本地化 copy 对象的离线兜底'
  },
  {
    file: 'src/renderer/session-export.js',
    pattern: /querySelector|aria-label|test\(|includes\(|match\(|txt === '打开 IDE'/,
    reason: '识别宿主对话导出目标节点、原生按钮文本与文件名清理正则'
  },
  {
    file: 'src/renderer/turn-branch.js',
    pattern: /querySelector|aria-label=|new Error\('/,
    reason: '查找宿主原生消息行按钮的 DOM 选择器及经由 translateBackendText 本地化的内部错误消息'
  },
  {
    file: 'src/renderer/i18n.js',
    pattern: /localizeBillingCycleLabel|localizeAcquisitionSource|translateBackendText|formatPlanTierName|formatVendorLabel|formatSubscriptionSecondaryConversion|localizeRegionDisplayValue|localizeCostPeriodTag|=== '月付'|=== '年付'|=== '免费\/赠送'|=== '随套餐包含'|=== '单次'|=== '其他周期'|=== '未知'|s\.includes\(|trimmed\.match\(|trimmed ===|modRaw ===|return `|return options\.short|^\s*\? [`']|^\s*: [`']|cleanVal =|targetName =|perMo =|raw\.includes\(|s === 'Free'|vendor === '其他'/,
    reason: 'i18n.js 核心语言映射与后端错误正则翻译函数'
  },
  {
    file: 'src/renderer/main.js',
    pattern: /\/.*[\u4e00-\u9fff].*\/|querySelector|aria-label[\*^]?=|'自定义扩展'|'插件市场'|'已安装'|'自定义扩展与技能'|打开 IDE|安装 IDE|对话历史|對話歷史|HOST_COMPACTING|getAttribute\(|textContent\.includes\(|=== '未知'|!== '未知'|startsWith\('未知'\)|'中国大陆'|'中国香港'|'中国台湾'|'免费\/赠送'|'月付'|'正常付费订阅'|'其他'|'极低'|'低思考'|'中等'|'高思考'|'超高'|'最高'|'反重力'|'简体中文'|t\(['"][^'"]+['"]\)\s*\|\||translateBackendText\(|txt\.includes\(|blockTxt\.includes\(|'当前 IDE 宿主模式不支持该桌面端专属功能'|'独立看板服务未就绪'|conclusion:|groupB:|country:\s*ANTIGRAVITY_TOKEN_DATA|subscriptionRegion:\s*ANTIGRAVITY_TOKEN_DATA|region:\s*ANTIGRAVITY_TOKEN_DATA|countryText =|regText =/,
    reason: '宿主 DOM 匹配词、内部协议键值（未知/月付/其他/品牌名）、经由 translateBackendText 本地化的错误文本、t() 兜底及内部诊断常量'
  }
];

/**
 * template.html 逐条登记的可见文本例外清单
 */
const TEMPLATE_ALLOWLIST = [
  { id: 'btn-client-lang-zh-CN', text: '简体中文', reason: '客户端语言切换按钮的语言自称' },
  { id: 'btn-client-lang-en', text: 'English', reason: '客户端语言切换按钮的语言自称' },
  { id: 'overflow-speed-val', text: '-- tok/s', reason: '未获取到速率前的纯技术单位占位' },
  { id: 'overflow-cli-val', text: 'agy', reason: 'CLI 命令品牌名' },
  { id: 'plan-summary-text', text: 'Pro · ...', reason: '初始化前占位，渲染时由 JS 动态填充' },
  { id: 'p-det-currency', text: 'USD', reason: '隐藏的货币代码初始占位（display:none）' },
  { id: 'direct-currency-label', text: 'USD', reason: 'ISO 货币代码初始占位，渲染时由 JS 动态更新' },
  { id: 'select-custom-currency-dropdown-label', text: 'USD', reason: 'ISO 货币代码初始占位，渲染时由 JS 动态更新' },
  { id: 'plan-mult-val', text: '1x', reason: '纯倍数数值初始占位' },
  { id: 'ref-cost-input-tok', text: '0 tok', reason: '纯计数技术单位初始占位' },
  { id: 'ref-cost-cache-tok', text: '0 tok', reason: '纯计数技术单位初始占位' },
  { id: 'ref-cost-output-tok', text: '0 tok', reason: '纯计数技术单位初始占位' },
  { id: 'model-period-7d', text: '7d', reason: '通用短周期缩写' },
  { id: 'model-period-30d', text: '30d', reason: '通用短周期缩写' },
  { id: 'h-sum-tokens', text: '-- Tokens', reason: '纯 Token 计数技术单位初始占位' },
  { id: 'heat-pop-val', text: '0 Tokens', reason: '纯 Token 计数技术单位初始占位' },
  { id: 'csb-quota-text-5h', text: '5h —', reason: '5h 额度窗口纯技术缩写初始占位' },
  { id: 'csb-quota-text-7d', text: '7d —', reason: '7d 额度窗口纯技术缩写初始占位' },
  { classMatch: 'ctx-input-unit', text: 'tokens', reason: 'Token 技术单位' },
  { text: '&gt;_', reason: 'CLI 终端提示符图标字符' },
  { text: 'HEX', reason: '色彩空间技术缩写' },
  { text: 'RGB', reason: '色彩空间技术缩写' },
  { text: 'HSL', reason: '色彩空间技术缩写' },
  { text: '($0.75/M)', reason: '参考单价技术数值初始占位' },
  { text: '($0.075/M)', reason: '参考单价技术数值初始占位' },
  { text: '($3.75/M)', reason: '参考单价技术数值初始占位' }
];

function stripCommentsAndCollectLines(code) {
  const lines = code.split('\n');
  const out = [];
  let inBlock = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (inBlock) {
      const end = line.indexOf('*/');
      if (end >= 0) {
        inBlock = false;
        line = line.slice(end + 2);
      } else {
        out.push('');
        continue;
      }
    }
    while (true) {
      const s = line.indexOf('/*');
      if (s < 0) break;
      const e = line.indexOf('*/', s + 2);
      if (e >= 0) {
        line = line.slice(0, s) + line.slice(e + 2);
      } else {
        line = line.slice(0, s);
        inBlock = true;
        break;
      }
    }
    line = line.replace(/(^|[^:\\])\/\/.*$/, '$1');
    out.push(line);
  }
  return out;
}

function findConstLineRanges(code, constNames) {
  const ranges = [];
  for (const name of (constNames || [])) {
    let idx = code.indexOf(`const ${name} =`);
    if (idx === -1) idx = code.indexOf(`var ${name} =`);
    if (idx === -1) continue;
    const openObj = code.indexOf('{', idx);
    const openArr = code.indexOf('[', idx);
    let start = openObj;
    let openCh = '{';
    let closeCh = '}';
    if (openArr >= 0 && (openObj === -1 || openArr < openObj)) {
      start = openArr;
      openCh = '[';
      closeCh = ']';
    }
    if (start === -1) continue;
    let i = start;
    let depth = 0;
    let inStr = false;
    let q = '';
    let esc = false;
    for (; i < code.length; i++) {
      const ch = code[i];
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (ch === q) inStr = false;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') { inStr = true; q = ch; continue; }
      if (ch === '/' && code[i + 1] === '/') {
        const nl = code.indexOf('\n', i);
        if (nl === -1) break;
        i = nl;
        continue;
      }
      if (ch === '/' && code[i + 1] === '*') {
        const end = code.indexOf('*/', i + 2);
        if (end === -1) break;
        i = end + 1;
        continue;
      }
      if (ch === openCh) depth++;
      else if (ch === closeCh) {
        depth--;
        if (depth === 0) break;
      }
    }
    const startLine = code.slice(0, start).split('\n').length;
    const endLine = code.slice(0, i + 1).split('\n').length;
    ranges.push([startLine, endLine, name]);
  }
  return ranges;
}

function loadDictionaries(rootDir = ROOT) {
  const i18nSrc = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(rootDir, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const lf of fs.readdirSync(localesDir).filter(f => f.endsWith('.json')).sort()) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const ctx = vm.createContext({
    console, Intl, URL, Date, Math, JSON, Object, Array, Map, Set, RegExp, String, Number, Boolean
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(
    i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles))
      + '\nglobalThis.__PANEL_I18N__ = PANEL_I18N;',
    ctx
  );
  const panelKeys = new Set(Object.keys(ctx.__PANEL_I18N__ || {}));
  const sidecarDicts = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'sidecars', 'panel', 'sidecar-i18n.json'), 'utf8')
  );
  return { panelKeys, bundles, sidecarDicts };
}

function listTargetJsFiles(rootDir = ROOT) {
  const rendererDir = path.join(rootDir, 'src', 'renderer');
  const sidecarDir = path.join(rootDir, 'sidecars', 'panel');
  const files = [];
  for (const f of fs.readdirSync(rendererDir).filter(x => x.endsWith('.js')).sort()) {
    files.push(`src/renderer/${f}`);
  }
  for (const f of fs.readdirSync(sidecarDir).filter(x => /\.(js|mjs)$/.test(x)).sort()) {
    files.push(`sidecars/panel/${f}`);
  }
  return files;
}

function isPurePunctuationOrSymbol(txt) {
  return /^[\d\s.,:%/+\-–—×·•|()\[\]{}?!@#&*=~<>▲▼◀▶▸▾←→↑↓✓✕✔✖⚡ℹ$€¥£₩₽₺₫฿₴₹◔💬📈💾🧾◎‹›⋮↻📋✎✨🌐🌏💎🔥🧠🎯📊📌⚙️🔌🔒🔓🚀🛡️📦]+$/.test(txt);
}

function checkUnknownI18nKeys(dicts, rootDir = ROOT) {
  const violations = [];
  const files = listTargetJsFiles(rootDir);
  const localeNames = Object.keys(dicts.bundles).sort();
  const sidecarLangs = Object.keys(dicts.sidecarDicts).sort();

  for (const rel of files) {
    const code = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    const cleanLines = stripCommentsAndCollectLines(code);
    const isSidecar = rel.startsWith('sidecars/panel/');

    cleanLines.forEach((line, idx) => {
      if (!line.trim()) return;
      const re = /(?:^|[^A-Za-z0-9_.$])(?:t|tForLang|sidecarT)\s*\(\s*(?:[^,'"]+,\s*)?['"]([a-zA-Z0-9_.-]+)['"]/g;
      for (const m of line.matchAll(re)) {
        const key = m[1];
        if (!key.includes('.')) continue;
        if (isSidecar) {
          for (const lang of sidecarLangs) {
            if (!dicts.sidecarDicts[lang] || !Object.prototype.hasOwnProperty.call(dicts.sidecarDicts[lang], key)) {
              violations.push({ file: rel, line: idx + 1, key, detail: `sidecar-i18n.json[${lang}] 缺少键 ${key}` });
              break;
            }
          }
        } else {
          if (!dicts.panelKeys.has(key)) {
            violations.push({ file: rel, line: idx + 1, key, detail: `PANEL_I18N 中不存在键 ${key}` });
          } else {
            for (const lang of localeNames) {
              if (!Object.prototype.hasOwnProperty.call(dicts.bundles[lang], key)) {
                violations.push({ file: rel, line: idx + 1, key, detail: `${lang}.json 中缺少键 ${key}` });
                break;
              }
            }
          }
        }
      }
    });
  }

  // 检查 template.html 与 sidecar-ui.html 中的 data-i18n* 键
  const htmlTargets = [
    { rel: 'src/renderer/template.html', isSidecar: false },
    { rel: 'sidecars/panel/sidecar-ui.html', isSidecar: true }
  ];
  for (const ht of htmlTargets) {
    const lines = fs.readFileSync(path.join(rootDir, ht.rel), 'utf8').split('\n');
    lines.forEach((line, idx) => {
      for (const m of line.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)) {
        const key = m[1];
        if (ht.isSidecar) {
          for (const lang of sidecarLangs) {
            if (!dicts.sidecarDicts[lang] || !Object.prototype.hasOwnProperty.call(dicts.sidecarDicts[lang], key)) {
              violations.push({ file: ht.rel, line: idx + 1, key, detail: `sidecar-i18n.json[${lang}] 缺少模板键 ${key}` });
              break;
            }
          }
        } else if (!dicts.panelKeys.has(key)) {
          violations.push({ file: ht.rel, line: idx + 1, key, detail: `PANEL_I18N 中不存在模板键 ${key}` });
        }
      }
    });
  }

  return violations;
}

function checkTemplateUntranslated(rootDir = ROOT) {
  const rel = 'src/renderer/template.html';
  const raw = fs.readFileSync(path.join(rootDir, rel), 'utf8');
  const violations = [];
  // 去掉 HTML 注释但保留换行符以维持行号准确
  const noComments = raw.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ''));

  const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const SKIP_TAGS = new Set(['style', 'script', 'svg', 'code']);

  const stack = [];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let match;
  while ((match = tokenRe.exec(noComments)) !== null) {
    const offset = match.index;
    const lineNo = noComments.slice(0, offset).split('\n').length;

    if (match[5] !== undefined) {
      // 文本节点
      const txt = match[5].replace(/\s+/g, ' ').trim();
      if (!txt || isPurePunctuationOrSymbol(txt)) continue;
      if (stack.some(s => SKIP_TAGS.has(s.tag))) continue;
      if (stack.some(s => s.hasI18n)) continue;
      const top = stack[stack.length - 1] || { tag: 'root', id: '', cls: '', attrs: '' };
      const DYNAMIC_LOCALIZED_SELECTS = new Set([
        'ag-ns-sel-panelLanguage',
        'direct-country-select',
        'direct-currency-select',
        'select-direct-country',
        'select-direct-currency',
        'select-custom-region-preset',
        'select-custom-currency'
      ]);
      if (top.tag === 'option' && stack.some(s => s.tag === 'select' && (s.hasI18n || DYNAMIC_LOCALIZED_SELECTS.has(s.id)))) {
        continue;
      }
      const allowed = TEMPLATE_ALLOWLIST.some(rule => {
        if (rule.id && top.id !== rule.id) return false;
        if (rule.classMatch && !top.cls.includes(rule.classMatch)) return false;
        if (rule.text && txt !== rule.text) return false;
        return true;
      });
      if (!allowed) {
        violations.push({
          file: rel,
          line: lineNo,
          tag: top.tag,
          id: top.id || '',
          text: txt.slice(0, 100),
          detail: `<${top.tag}${top.id ? '#' + top.id : ''}> 存在可见文本但缺少 data-i18n 标记`
        });
      }
    } else {
      const isClose = match[1] === '/';
      const tag = match[2].toLowerCase();
      const attrs = match[3] || '';
      const selfClose = match[4] === '/' || VOID_TAGS.has(tag);

      if (isClose) {
        for (let k = stack.length - 1; k >= 0; k--) {
          if (stack[k].tag === tag) {
            stack.splice(k);
            break;
          }
        }
        continue;
      }

      const idMatch = attrs.match(/\bid="([^"]*)"/);
      const clsMatch = attrs.match(/\bclass="([^"]*)"/);
      const id = idMatch ? idMatch[1] : '';
      const cls = clsMatch ? clsMatch[1] : '';
      const hasI18n = /\bdata-i18n(?:=""|="[^"]+"|-html="[^"]+")/.test(attrs);

      // 检查含中文的可翻译属性（title/placeholder/aria-label/data-tooltip）是否漏标 data-i18n-*
      if (!stack.some(s => SKIP_TAGS.has(s.tag)) && !SKIP_TAGS.has(tag)) {
        const attrPairs = [
          ['title', ['data-i18n-title']],
          ['placeholder', ['data-i18n-placeholder']],
          ['aria-label', ['data-i18n-aria', 'data-i18n-aria-label']],
          ['data-tooltip', ['data-i18n-tooltip']]
        ];
        for (const [attrName, i18nAttrs] of attrPairs) {
          const am = attrs.match(new RegExp(`\\b${attrName}="([^"]+)"`));
          if (!am) continue;
          const val = am[1].trim();
          if (!val || isPurePunctuationOrSymbol(val)) continue;
          const hasI18nAttr = i18nAttrs.some(a => new RegExp(`\\b${a}="[^"]+"`).test(attrs));
          if (/[\u4e00-\u9fff]/.test(val) && !hasI18nAttr) {
            violations.push({
              file: rel,
              line: lineNo,
              tag,
              id,
              text: `${attrName}="${val.slice(0, 80)}"`,
              detail: `<${tag}${id ? '#' + id : ''}> 的 ${attrName} 含中文但缺少 ${i18nAttrs[0]}`
            });
          }
        }
      }

      if (!selfClose) {
        stack.push({ tag, id, cls, attrs, hasI18n });
      }
    }
  }

  return violations;
}

function checkThreeLanguageBranches(rootDir = ROOT) {
  const violations = [];
  const files = listTargetJsFiles(rootDir);
  const threeLangRe = /\b(?:currentPanelLanguage|panelLang|panelLanguage|lang|activeLang|curLang|targetLang|effectiveLang|resolvedLang|st\.lang|langCode|uiLang)\s*(?:===|!==|==|!=)\s*['"](?:en|zh-TW|zh-CN)['"]|\bisEn(?:[A-Z0-9_]|$)|\bisTw(?:[A-Z0-9_]|$)|\bisZhTw\b|\bisZhCn\b/;

  for (const rel of files) {
    const code = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    const ranges = findConstLineRanges(code, REGISTERED_DICT_CONSTANTS[rel]);
    const inDict = (ln) => ranges.some(([s, e]) => ln >= s && ln <= e);
    const cleanLines = stripCommentsAndCollectLines(code);

    cleanLines.forEach((line, idx) => {
      const ln = idx + 1;
      const trimmed = line.trim();
      if (!trimmed || inDict(ln)) return;
      if (/^\s*console\.(log|warn|error|debug|info)\b/.test(trimmed)) return;
      if (!threeLangRe.test(trimmed)) return;

      const allowed = THREE_LANG_ALLOWLIST.some(r => r.file === rel && r.pattern.test(trimmed));
      if (!allowed) {
        violations.push({
          file: rel,
          line: ln,
          text: trimmed.slice(0, 140),
          detail: '存在仅判断 en / zh-TW / zh-CN 的语言分支'
        });
      }
    });
  }

  return violations;
}

function checkHardcodedChineseUi(rootDir = ROOT) {
  const violations = [];
  const files = listTargetJsFiles(rootDir);

  for (const rel of files) {
    const code = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    const ranges = findConstLineRanges(code, REGISTERED_DICT_CONSTANTS[rel]);
    const inDict = (ln) => ranges.some(([s, e]) => ln >= s && ln <= e);
    const cleanLines = stripCommentsAndCollectLines(code);

    cleanLines.forEach((line, idx) => {
      const ln = idx + 1;
      const trimmed = line.trim();
      if (!trimmed || inDict(ln)) return;
      if (/^<!--[\s\S]*-->$/.test(trimmed)) return;
      if (!/[\u4e00-\u9fff]/.test(trimmed)) return;
      if (/^\s*console\.(log|warn|error|debug|info)\b/.test(trimmed)) return;
      if (/__AG_TR__\s*\(/.test(trimmed)) return;
      if (rel === 'src/renderer/i18n.js') {
        // i18n.js 内部除已注册常量外的中文映射函数逐条核验
        if (/translateBackendText|formatDurationForLang|BACKEND_REGEX_RULES|BACKEND_PREFIX|zh-CN|zh-TW|简体中文|繁體中文/.test(trimmed)) return;
      }

      const allowed = HARDCODED_ZH_ALLOWLIST.some(r => r.file === rel && r.pattern.test(trimmed));
      if (!allowed) {
        violations.push({
          file: rel,
          line: ln,
          text: trimmed.slice(0, 140),
          detail: '业务代码中存在未国际化的写死中文字符串'
        });
      }
    });
  }

  return violations;
}

function runStrictI18nAudit(options = {}) {
  const rootDir = options && options.rootDir ? path.resolve(options.rootDir) : ROOT;
  const dicts = loadDictionaries(rootDir);
  const unknownKeys = checkUnknownI18nKeys(dicts, rootDir);
  const templateUntranslated = checkTemplateUntranslated(rootDir);
  const threeLangBranches = checkThreeLanguageBranches(rootDir);
  const hardcodedChineseUi = checkHardcodedChineseUi(rootDir);

  const totalViolations = unknownKeys.length + templateUntranslated.length + threeLangBranches.length + hardcodedChineseUi.length;
  return {
    ok: totalViolations === 0,
    totalViolations,
    unknownKeys,
    templateUntranslated,
    threeLangBranches,
    hardcodedChineseUi,
    allowlists: {
      threeLang: THREE_LANG_ALLOWLIST.map(({ file, reason }) => ({ file, reason })),
      hardcodedZh: HARDCODED_ZH_ALLOWLIST.map(({ file, reason }) => ({ file, reason })),
      template: TEMPLATE_ALLOWLIST
    }
  };
}

if (require.main === module) {
  const report = runStrictI18nAudit();
  console.log(`Strict i18n audit: ok=${report.ok}, totalViolations=${report.totalViolations}`);
  console.log(`  unknownKeys: ${report.unknownKeys.length}`);
  console.log(`  templateUntranslated: ${report.templateUntranslated.length}`);
  console.log(`  threeLangBranches: ${report.threeLangBranches.length}`);
  console.log(`  hardcodedChineseUi: ${report.hardcodedChineseUi.length}`);
  const showSample = (label, arr, limit = 15) => {
    if (!arr.length) return;
    console.log(`\n--- ${label} (showing ${Math.min(arr.length, limit)}/${arr.length}) ---`);
    arr.slice(0, limit).forEach(v => {
      console.log(`  ${v.file}:${v.line} | ${v.detail} | ${v.text || v.key || ''}`);
    });
  };
  showSample('unknownKeys', report.unknownKeys, 30);
  showSample('templateUntranslated', report.templateUntranslated, 30);
  showSample('threeLangBranches', report.threeLangBranches, 30);
  showSample('hardcodedChineseUi', report.hardcodedChineseUi, 30);
  if (!report.ok) process.exit(1);
}

module.exports = {
  runStrictI18nAudit,
  THREE_LANG_ALLOWLIST,
  HARDCODED_ZH_ALLOWLIST,
  TEMPLATE_ALLOWLIST
};
