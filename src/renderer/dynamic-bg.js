(function (rootScope) {
  'use strict';

  const DYNAMIC_BG_STYLE_TAG_ID = 'ag-dynamic-bg-styles';
  const DYNAMIC_BG_CANVAS_ID = 'ag-dynamic-bg-canvas';
  const DYNAMIC_BG_STORAGE_KEY = 'ag_dynamic_bg_prefs_v1';
  const DYNAMIC_BG_CHANNEL_NAME = 'ag_dynamic_bg_channel';
  const DYNAMIC_BG_IDLE_EPSILON = 0.001;
  const DYNAMIC_BG_MAX_DPR = 1.5;
  const DYNAMIC_BG_AMBIENT_INTERVAL_MS = 180;
  const DYNAMIC_BG_BOUNDS_DEBOUNCE_MS = 48;
  const DYNAMIC_BG_BOUNDS_CHASE_MAX_MS = 380;
  const MAX_STAGE_ANCESTOR_HOPS = 40;

  const VALID_SCOPES = Object.freeze(['canvas', 'full']);
  const VALID_SPREADS = Object.freeze(['top', 'wide']);
  const VALID_PERF_POLICIES = Object.freeze(['balanced', 'eco', 'ultra']);
  const VALID_THINKING_MODES = Object.freeze(['first', 'every']);
  const VALID_DOT_TRIGGERS = Object.freeze(['cold_and_new', 'cold_only']);
  const VALID_THINKING_DURATION_MODES = Object.freeze(['until_thinking_end', 'until_answer_end', 'fixed_seconds']);
  const VALID_STATES = Object.freeze(['entrance', 'typing', 'thinking', 'answering', 'done']);
  const DYNAMIC_BG_LIVE_POLL_MS = 350;
  const DYNAMIC_BG_ENTRANCE_SETTLE_PAD_SEC = 1.05;
  const DYNAMIC_BG_TYPING_IDLE_SLEEP_MS = 12000;
  const DYNAMIC_BG_FADE_OUT_RATE = 10.0;
  const DYNAMIC_BG_FADE_DONE_EPSILON = 0.008;
  const DYNAMIC_BG_THINKING_FRAME_INTERVAL_MS = 56;
  const DYNAMIC_BG_ECO_THINKING_FRAME_INTERVAL_MS = 84;
  const DYNAMIC_BG_TYPING_BURST_FRAME_INTERVAL_MS = 112;
  const DYNAMIC_BG_TYPING_BURST_DEBOUNCE_MS = 480;
  const DYNAMIC_BG_THINKING_ACTIVE_ATTR = 'data-ag-thinking-active';
  const DYNAMIC_BG_TYPING_BURST_ATTR = 'data-ag-typing-burst';
  const DYNAMIC_BG_MAX_SESSION_STATES = 24;

  const DYNAMIC_BG_BOUNDS = Object.freeze({
    dynamicBgIntensity: Object.freeze({ min: 0.4, max: 1.6, step: 0.05, decimals: 2 }),
    dynamicBgSpeed: Object.freeze({ min: 0.4, max: 2.2, step: 0.05, decimals: 2 }),
    dynamicBgSpatialLag: Object.freeze({ min: 0.0, max: 0.55, step: 0.02, decimals: 2 }),
    dynamicBgDepth: Object.freeze({ min: 0.30, max: 0.85, step: 0.02, decimals: 2 }),
    dynamicBgDotPitch: Object.freeze({ min: 5, max: 12, step: 0.5, decimals: 1 }),
    dynamicBgDotGlow: Object.freeze({ min: 0.5, max: 1.8, step: 0.05, decimals: 2 }),
    dynamicBgDotDuration: Object.freeze({ min: 1.0, max: 3.5, step: 0.1, decimals: 1 }),
    dynamicBgThinkingDurationSec: Object.freeze({ min: 3, max: 120, step: 1, decimals: 0 })
  });

  const DYNAMIC_BG_DEFAULTS = Object.freeze({
    dynamicBgEnabled: false,
    dynamicBgColorLogo: true,
    dynamicBgScope: 'canvas',
    dynamicBgSpread: 'top',
    dynamicBgPerfPolicy: 'balanced',
    dynamicBgDotTrigger: 'cold_and_new',
    dynamicBgThinkingMode: 'first',
    dynamicBgThinkingDurationMode: 'until_thinking_end',
    dynamicBgThinkingDurationSec: 15,
    dynamicBgAmbientTint: true,
    dynamicBgTranslucentBubbles: true,
    dynamicBgKeepInSettings: true,
    dynamicBgIntensity: 1.0,
    dynamicBgSpeed: 1.0,
    dynamicBgSpatialLag: 0.24,
    dynamicBgDepth: 0.56,
    dynamicBgDotPitch: 8.5,
    dynamicBgDotGlow: 1.0,
    dynamicBgDotDuration: 2.0
  });

  const DYNAMIC_BG_KEYS = Object.freeze(Object.keys(DYNAMIC_BG_DEFAULTS));

  const DYNAMIC_BG_I18N = Object.freeze({
    'dynamicBg.group.title': Object.freeze({
      'zh-CN': '动态光学背景',
      'zh-TW': '動態光學背景',
      en: 'Dynamic Optical Background'
    }),
    'dynamicBg.enabled.title': Object.freeze({
      'zh-CN': '启用动态光学背景',
      'zh-TW': '啟用動態光學背景',
      en: 'Enable dynamic optical background'
    }),
    'dynamicBg.enabled.desc': Object.freeze({
      'zh-CN': '在深浅主题及跟随系统下随开场、输入、深度思考与流式回答实时呈现液态光幕，关闭后自动停帧还原原生界面',
      'zh-TW': '在深淺主題及跟隨系統下隨開場、輸入、深度思考與串流回答即時呈現液態光幕，關閉後自動停幀還原原生介面',
      en: 'Render reactive liquid optics across welcome, typing, thinking and streaming states in dark, light and system themes, automatically pausing and restoring native surfaces when off'
    }),
    'dynamicBg.colorLogo.title': Object.freeze({
      'zh-CN': '迎接界面彩色 Logo',
      'zh-TW': '迎接介面彩色 Logo',
      en: 'Full-color welcome Logo'
    }),
    'dynamicBg.colorLogo.desc': Object.freeze({
      'zh-CN': '在空会话欢迎页显示官方彩色网格渐变拱门 Logo 与柔和入场绽放，关闭后立即还原原生灰色标志',
      'zh-TW': '在空會話歡迎頁顯示官方彩色網格漸層拱門 Logo 與柔和入場綻放，關閉後立即還原原生灰色標誌',
      en: 'Display the full-color mesh-gradient arch Logo with a soft entrance bloom on the empty welcome view, restoring the native monochrome mark when turned off'
    }),
    'dynamicBg.scope.title': Object.freeze({
      'zh-CN': '背景挂载范围',
      'zh-TW': '背景掛載範圍',
      en: 'Background mount scope'
    }),
    'dynamicBg.scope.desc': Object.freeze({
      'zh-CN': '选择仅在对话主画布后方渲染，或铺满窗口底层并为侧栏与顶栏施加克制半透毛玻璃',
      'zh-TW': '選擇僅在對話主畫布後方渲染，或鋪滿視窗底層並為側欄與頂欄施加克制半透毛玻璃',
      en: 'Render strictly behind the chat canvas or span the full window beneath subtle frosted sidebars and titlebars'
    }),
    'dynamicBg.scope.canvas': Object.freeze({
      'zh-CN': '仅对话主画布',
      'zh-TW': '僅對話主畫布',
      en: 'Chat Canvas Only'
    }),
    'dynamicBg.scope.full': Object.freeze({
      'zh-CN': '全窗口沉浸穿透',
      'zh-TW': '全視窗沉浸穿透',
      en: 'Full Window'
    }),
    'dynamicBg.spread.title': Object.freeze({
      'zh-CN': '光幕扩散模式',
      'zh-TW': '光幕擴散模式',
      en: 'Aurora spread mode'
    }),
    'dynamicBg.spread.desc': Object.freeze({
      'zh-CN': '控制思考极光与流式光瀑停留在顶部克制区域，或向画面中下部宽屏环绕扩散',
      'zh-TW': '控制思考極光與串流光瀑停留在頂部克制區域，或向畫面中下部寬螢幕環繞擴散',
      en: 'Keep thinking aurora and answer waterfall restrained near the top edge or expand softly across the wider canvas'
    }),
    'dynamicBg.spread.top': Object.freeze({
      'zh-CN': '顶部克制光幕',
      'zh-TW': '頂部克制光幕',
      en: 'Restrained Top'
    }),
    'dynamicBg.spread.wide': Object.freeze({
      'zh-CN': '宽屏环绕扩散',
      'zh-TW': '寬螢幕環繞擴散',
      en: 'Wide Immersion'
    }),
    'dynamicBg.dotTrigger.title': Object.freeze({
      'zh-CN': '开场点阵触发',
      'zh-TW': '開場點陣觸發',
      en: 'Opening dots trigger'
    }),
    'dynamicBg.dotTrigger.desc': Object.freeze({
      'zh-CN': '选择仅在客户端冷启动时播放一次开场点阵，或在每次主动新建会话时也播放，历史会话与切回均不触发',
      'zh-TW': '選擇僅在用戶端冷啟動時播放一次開場點陣，或在每次主動新建工作階段時也播放，歷史工作階段與切回均不觸發',
      en: 'Play the opening dot wave only on client cold start or also on every new conversation without replaying on history or tab switches'
    }),
    'dynamicBg.dotTrigger.coldOnly': Object.freeze({
      'zh-CN': '仅客户端冷启动',
      'zh-TW': '僅用戶端冷啟動',
      en: 'Cold Start Only'
    }),
    'dynamicBg.dotTrigger.coldAndNew': Object.freeze({
      'zh-CN': '冷启动 + 每次新建会话',
      'zh-TW': '冷啟動 + 每次新建工作階段',
      en: 'Cold Start + Every New Chat'
    }),
    'dynamicBg.thinkingMode.title': Object.freeze({
      'zh-CN': '思考动画触发方式',
      'zh-TW': '思考動畫觸發方式',
      en: 'Thinking animation trigger'
    }),
    'dynamicBg.thinkingMode.desc': Object.freeze({
      'zh-CN': '选择仅在每个会话首次思考时呈现光幕，或在每轮思考期间均呈现，切走再切回仍会无缝恢复进行中的思考画面',
      'zh-TW': '選擇僅在每個工作階段首次思考時呈現光幕，或在每輪思考期間均呈現，切走再切回仍會無縫恢復進行中的思考畫面',
      en: 'Choose whether aurora triggers only on the first thinking turn per session or on every thinking turn, seamlessly restoring when switching back mid-turn'
    }),
    'dynamicBg.thinkingMode.first': Object.freeze({
      'zh-CN': '仅每个会话首次思考',
      'zh-TW': '僅每個工作階段首次思考',
      en: 'First Thinking Per Session'
    }),
    'dynamicBg.thinkingMode.every': Object.freeze({
      'zh-CN': '每次思考',
      'zh-TW': '每次思考',
      en: 'Every Thinking Turn'
    }),
    'dynamicBg.thinkingDuration.title': Object.freeze({
      'zh-CN': '思考极光持续时间',
      'zh-TW': '思考極光持續時間',
      en: 'Thinking aurora duration'
    }),
    'dynamicBg.thinkingDuration.desc': Object.freeze({
      'zh-CN': '控制思考极光的退场时机，可在进入回答时淡出、持续保留至整轮回答结束，或按限定秒数平滑退场',
      'zh-TW': '控制思考極光的退場時機，可在進入回答時淡出、持續保留至整輪回答結束，或按限定秒數平滑退場',
      en: 'Choose whether thinking aurora fades out when answering begins, stays until the full reply ends, or fades after a fixed duration'
    }),
    'dynamicBg.thinkingDuration.untilThinkingEnd': Object.freeze({
      'zh-CN': '直至思考结束',
      'zh-TW': '直至思考結束',
      en: 'Until Thinking Ends'
    }),
    'dynamicBg.thinkingDuration.untilAnswerEnd': Object.freeze({
      'zh-CN': '直至回答结束',
      'zh-TW': '直至回答結束',
      en: 'Until Answer Ends'
    }),
    'dynamicBg.thinkingDuration.fixedSeconds': Object.freeze({
      'zh-CN': '限定时长',
      'zh-TW': '限定時長',
      en: 'Fixed Duration'
    }),
    'dynamicBg.thinkingDurationSec.title': Object.freeze({
      'zh-CN': '极光限定时长',
      'zh-TW': '極光限定時長',
      en: 'Fixed aurora duration'
    }),
    'dynamicBg.thinkingDurationSec.desc': Object.freeze({
      'zh-CN': '设定思考极光最长停留秒数，范围 3 至 120 秒，若本轮提前结束则同步平滑淡出',
      'zh-TW': '設定思考極光最長停留秒數，範圍 3 至 120 秒，若本輪提前結束則同步平滑淡出',
      en: 'Maximum stay duration for thinking aurora from 3 to 120 seconds, fading out early if the turn finishes sooner'
    }),
    'dynamicBg.thinkingDurationSec.disabledHint': Object.freeze({
      'zh-CN': '需将上方思考极光持续时间设为限定时长',
      'zh-TW': '需將上方思考極光持續時間設為限定時長',
      en: 'Set Thinking aurora duration above to Fixed Duration'
    }),
    'dynamicBg.preview.title': Object.freeze({
      'zh-CN': '实时效果预览',
      'zh-TW': '即時效果預覽',
      en: 'Live Optical Preview'
    }),
    'dynamicBg.preview.entrance': Object.freeze({
      'zh-CN': '开场点阵',
      'zh-TW': '開場點陣',
      en: 'Opening Dots'
    }),
    'dynamicBg.preview.thinking': Object.freeze({
      'zh-CN': '思考',
      'zh-TW': '思考',
      en: 'Thinking'
    }),
    'dynamicBg.preview.answering': Object.freeze({
      'zh-CN': '流式回答',
      'zh-TW': '串流回答',
      en: 'Streaming'
    }),
    'dynamicBg.preview.themeAuto': Object.freeze({
      'zh-CN': '跟随主题',
      'zh-TW': '跟隨主題',
      en: 'Auto Theme'
    }),
    'dynamicBg.preview.themeDark': Object.freeze({
      'zh-CN': '深色',
      'zh-TW': '深色',
      en: 'Dark'
    }),
    'dynamicBg.preview.themeLight': Object.freeze({
      'zh-CN': '浅色',
      'zh-TW': '淺色',
      en: 'Light'
    }),
    'dynamicBg.ambientTint.title': Object.freeze({
      'zh-CN': '环境玻璃染色',
      'zh-TW': '環境玻璃染色',
      en: 'Ambient glass tint'
    }),
    'dynamicBg.ambientTint.desc': Object.freeze({
      'zh-CN': '将当前极光主色同步映射到顶栏、激活标签与输入框边缘，形成柔和环境光反射',
      'zh-TW': '將目前極光主色同步映射到頂欄、啟用分頁與輸入框邊緣，形成柔和環境光反射',
      en: 'Reflect the live dominant aurora hue onto headers, active tabs and composer borders'
    }),
    'dynamicBg.translucentBubbles.title': Object.freeze({
      'zh-CN': '用户气泡半透毛玻璃',
      'zh-TW': '使用者氣泡半透毛玻璃',
      en: 'Translucent user bubbles'
    }),
    'dynamicBg.translucentBubbles.desc': Object.freeze({
      'zh-CN': '为对话中的用户消息气泡应用柔和半透毛玻璃背景，透出后方光学渐变层次',
      'zh-TW': '為對話中的使用者訊息氣泡套用柔和半透毛玻璃背景，透出後方光學漸層層次',
      en: 'Apply subtle frosted translucency to user message bubbles so optical layers breathe behind them'
    }),
    'dynamicBg.keepInSettings.title': Object.freeze({
      'zh-CN': '打开设置时保持动态背景',
      'zh-TW': '開啟設定時保持動態背景',
      en: 'Keep dynamic background in settings'
    }),
    'dynamicBg.keepInSettings.desc': Object.freeze({
      'zh-CN': '打开设置页时思考与生成动画继续在背景运行',
      'zh-TW': '開啟設定頁時思考與生成動畫繼續在背景執行',
      en: 'Keep thinking and generation animations running behind Settings'
    }),
    'dynamicBg.advanced.title': Object.freeze({
      'zh-CN': '光学与点阵精调参数',
      'zh-TW': '光學與點陣精調參數',
      en: 'Fine optical and halftone tuning'
    }),
    'dynamicBg.advanced.desc': Object.freeze({
      'zh-CN': '展开微调氛围亮度、极光流速、色波相位差、垂落纵深及开场点阵细节',
      'zh-TW': '展開微調氛圍亮度、極光流速、色波相位差、垂落縱深及開場點陣細節',
      en: 'Expand to adjust luminance, aurora speed, wave phase lag, drape depth and opening halftone details'
    }),
    'dynamicBg.advanced.expand': Object.freeze({
      'zh-CN': '展开精调',
      'zh-TW': '展開精調',
      en: 'Expand'
    }),
    'dynamicBg.advanced.collapse': Object.freeze({
      'zh-CN': '收起精调',
      'zh-TW': '收起精調',
      en: 'Collapse'
    }),
    'dynamicBg.intensity.title': Object.freeze({
      'zh-CN': '整体氛围亮度',
      'zh-TW': '整體氛圍亮度',
      en: 'Overall luminance'
    }),
    'dynamicBg.intensity.desc': Object.freeze({
      'zh-CN': '控制所有状态下的光幕与渐变整体亮度倍率，范围 0.40 至 1.60 倍',
      'zh-TW': '控制所有狀態下的光幕與漸層整體亮度倍率，範圍 0.40 至 1.60 倍',
      en: 'Global brightness multiplier across all optical states from 0.40x to 1.60x'
    }),
    'dynamicBg.speed.title': Object.freeze({
      'zh-CN': '思考极光流速',
      'zh-TW': '思考極光流速',
      en: 'Aurora flow speed'
    }),
    'dynamicBg.speed.desc': Object.freeze({
      'zh-CN': '调节深度思考极光与流式光瀑的流动速率，范围 0.40 至 2.20 倍',
      'zh-TW': '調節深度思考極光與串流光瀑的流動速率，範圍 0.40 至 2.20 倍',
      en: 'Flow speed multiplier for thinking aurora and answer waterfall from 0.40x to 2.20x'
    }),
    'dynamicBg.spatialLag.title': Object.freeze({
      'zh-CN': '色波相位差',
      'zh-TW': '色波相位差',
      en: 'Chromatic wave lag'
    }),
    'dynamicBg.spatialLag.desc': Object.freeze({
      'zh-CN': '控制四色极光自左向右传播的色彩跨度与相位差，范围 0.00 至 0.55',
      'zh-TW': '控制四色極光自左向右傳播的色彩跨度與相位差，範圍 0.00 至 0.55',
      en: 'Horizontal phase lag for the left-to-right four-color thinking wave from 0.00 to 0.55'
    }),
    'dynamicBg.depth.title': Object.freeze({
      'zh-CN': '极光垂落纵深',
      'zh-TW': '極光垂落縱深',
      en: 'Aurora drape depth'
    }),
    'dynamicBg.depth.desc': Object.freeze({
      'zh-CN': '调节顶部液态极光向下延伸覆盖画布的纵向比例，范围 30% 至 85%',
      'zh-TW': '調節頂部液態極光向下延伸覆蓋畫布的縱向比例，範圍 30% 至 85%',
      en: 'Vertical coverage depth of the top liquid aurora drape from 30% to 85%'
    }),
    'dynamicBg.dotPitch.title': Object.freeze({
      'zh-CN': '开场点阵间距',
      'zh-TW': '開場點陣間距',
      en: 'Opening dot pitch'
    }),
    'dynamicBg.dotPitch.desc': Object.freeze({
      'zh-CN': '控制空会话开场脉冲点阵的网格间距，范围 5.0 至 12.0 像素',
      'zh-TW': '控制空會話開場脈衝點陣的網格間距，範圍 5.0 至 12.0 像素',
      en: 'Grid spacing of the empty-session opening halftone dots from 5.0 to 12.0 px'
    }),
    'dynamicBg.dotGlow.title': Object.freeze({
      'zh-CN': '开场点阵亮度',
      'zh-TW': '開場點陣亮度',
      en: 'Opening dot glow'
    }),
    'dynamicBg.dotGlow.desc': Object.freeze({
      'zh-CN': '控制空会话开场半球点阵粒子的辉光强度，范围 0.50 至 1.80 倍',
      'zh-TW': '控制空會話開場半球點陣粒子的輝光強度，範圍 0.50 至 1.80 倍',
      en: 'Glow intensity multiplier for the opening halftone particles from 0.50x to 1.80x'
    }),
    'dynamicBg.dotDuration.title': Object.freeze({
      'zh-CN': '粒子融化淡出时长',
      'zh-TW': '粒子融化淡出時長',
      en: 'Particle melt duration'
    }),
    'dynamicBg.dotDuration.desc': Object.freeze({
      'zh-CN': '控制开场点阵从涌现到柔化融回黑蓝渐变的持续时间，范围 1.0 至 3.5 秒',
      'zh-TW': '控制開場點陣從湧現到柔化融回黑藍漸層的持續時間，範圍 1.0 至 3.5 秒',
      en: 'Duration for opening halftone dots to melt smoothly into the black-blue gradient from 1.0s to 3.5s'
    }),
    'dynamicBg.reset.title': Object.freeze({
      'zh-CN': '恢复默认光学参数',
      'zh-TW': '還原預設光學參數',
      en: 'Reset optical parameters'
    }),
    'dynamicBg.reset.desc': Object.freeze({
      'zh-CN': '将动态光学背景的全部显示与精调滑块还原为出厂默认值',
      'zh-TW': '將動態光學背景的全部顯示與精調滑桿還原為出廠預設值',
      en: 'Restore all dynamic optical background switches and fine tuning sliders to defaults'
    }),
    'dynamicBg.reset.btn': Object.freeze({
      'zh-CN': '恢复默认',
      'zh-TW': '還原預設',
      en: 'Reset Defaults'
    }),
    'dynamicBg.reset.done': Object.freeze({
      'zh-CN': '已恢复动态光学背景默认参数',
      'zh-TW': '已還原動態光學背景預設參數',
      en: 'Dynamic optical background defaults restored'
    }),
    'dynamicBg.params.title': Object.freeze({
      'zh-CN': '动态背景显示与高级参数',
      'zh-TW': '動態背景顯示與進階參數',
      en: 'Dynamic background display and advanced options'
    }),
    'dynamicBg.params.desc': Object.freeze({
      'zh-CN': '总开关关闭时自动收起范围、思考模式与光学滑块，开启后立即展开',
      'zh-TW': '總開關關閉時自動收起範圍、思考模式與光學滑桿，開啟後立即展開',
      en: 'Collapsed while disabled, expands automatically once dynamic background is enabled'
    }),
    'dynamicBg.params.expand': Object.freeze({
      'zh-CN': '展开背景高级参数',
      'zh-TW': '展開背景進階參數',
      en: 'Expand Background Options'
    }),
    'dynamicBg.params.collapse': Object.freeze({
      'zh-CN': '收起背景高级参数',
      'zh-TW': '收起背景進階參數',
      en: 'Collapse Background Options'
    }),
    'dynamicBg.perfPolicy.title': Object.freeze({
      'zh-CN': '\u6e32\u67d3\u80fd\u6548\u7b56\u7565',
      'zh-TW': '\u6e32\u67d3\u80fd\u6548\u7b56\u7565',
      en: 'Render efficiency policy'
    }),
    'dynamicBg.perfPolicy.desc': Object.freeze({
      'zh-CN': '\u5747\u8861\u7701\u7535\u5bf9\u70b9\u9635\u4fdd\u6301\u9510\u5229\u5e76\u5bf9\u4f4e\u9891\u6781\u5149\u542f\u7528\u786c\u4ef6\u5e73\u6ed1\u7f29\u653e\uff0c\u8d85\u4f4e\u529f\u8017\u8fdb\u4e00\u6b65\u964d\u4f4e\u5e27\u7387\u4e0e\u663e\u5b58\uff0c\u539f\u751f\u9ad8\u5237\u4fdd\u6301\u6ee1\u5206\u8fa8\u7387\u6e32\u67d3',
      'zh-TW': '\u5747\u8861\u7701\u96fb\u5c0d\u9ede\u9663\u4fdd\u6301\u92b3\u5229\u4e26\u5c0d\u4f4e\u983b\u6975\u5149\u555f\u7528\u786c\u9ad4\u5e73\u6ed1\u7e2e\u653e\uff0c\u8d85\u4f4e\u529f\u8017\u9032\u4e00\u6b65\u964d\u4f4e\u5e40\u7387\u8207\u986f\u5b58\uff0c\u539f\u751f\u9ad8\u5237\u4fdd\u6301\u6eff\u89e3\u6790\u5ea6\u6e32\u67d3',
      en: 'Balanced keeps opening dots crisp while hardware-upsampling low-frequency aurora, Eco lowers frame rate and VRAM further, and Native High-Refresh renders at full resolution'
    }),
    'dynamicBg.perfPolicy.balanced': Object.freeze({
      'zh-CN': '\u5747\u8861\u7701\u7535',
      'zh-TW': '\u5747\u8861\u7701\u96fb',
      en: 'Balanced'
    }),
    'dynamicBg.perfPolicy.eco': Object.freeze({
      'zh-CN': '\u8d85\u4f4e\u529f\u8017',
      'zh-TW': '\u8d85\u4f4e\u529f\u8017',
      en: 'Eco Power'
    }),
    'dynamicBg.perfPolicy.ultra': Object.freeze({
      'zh-CN': '\u539f\u751f\u9ad8\u5237',
      'zh-TW': '\u539f\u751f\u9ad8\u5237',
      en: 'Native High-Refresh'
    })
  });

  const LITE_MODE_PAUSED_FALLBACK = Object.freeze({
    'zh-CN': '已由轻量省内存模式暂停（关闭轻量模式后自动恢复原有偏好）',
    'zh-TW': '已由輕量省記憶體模式暫停（關閉輕量模式後自動恢復原有偏好）',
    en: 'Paused by Lite Low-Memory Mode (restores your saved preference when turned off)'
  });

  function resolveLiteModePausedText(lang = 'zh-CN', tFn = null, overrideText = '') {
    if (typeof overrideText === 'string' && overrideText.trim()) return overrideText;
    const key = 'ns.liteMode.pausedByLite';
    const viaI18n = resolveText(key, lang, tFn);
    if (viaI18n && viaI18n !== key) return viaI18n;
    const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    const norm = (g && typeof g.__AG_NORMALIZE_PANEL_LANG__ === 'function')
      ? g.__AG_NORMALIZE_PANEL_LANG__(lang)
      : String(lang || 'zh-CN');
    if (Object.prototype.hasOwnProperty.call(LITE_MODE_PAUSED_FALLBACK, norm)) {
      return LITE_MODE_PAUSED_FALLBACK[norm];
    }
    if (g && typeof g.__AG_TR__ === 'function') {
      return g.__AG_TR__(norm, LITE_MODE_PAUSED_FALLBACK['zh-CN'], LITE_MODE_PAUSED_FALLBACK['zh-TW'], LITE_MODE_PAUSED_FALLBACK.en);
    }
    return /^zh/i.test(norm) ? LITE_MODE_PAUSED_FALLBACK['zh-CN'] : LITE_MODE_PAUSED_FALLBACK.en;
  }

  function resolveEffectiveDprForPolicy(rawDprVal, policy, stateName, curWeights) {
    const rawDpr = Math.max(0.5, Number(rawDprVal) || 1);
    if (policy === 'ultra') {
      return Math.min(rawDpr, DYNAMIC_BG_MAX_DPR);
    }
    const hasEntranceDots = stateName === 'entrance' || (Number(curWeights?.entrance) || 0) > 0.02;
    if (policy === 'eco') {
      return hasEntranceDots ? Math.min(rawDpr, 1.0) : 0.45;
    }
    if (hasEntranceDots) {
      return Math.min(rawDpr, 1.25);
    }
    return Math.max(0.5, Math.min(rawDpr * 0.55, 0.75));
  }

  function clampNum(val, min, max, fallback, decimals = null) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const clamped = Math.min(max, Math.max(min, n));
    if (decimals !== null) {
      const f = Math.pow(10, decimals);
      return Math.round(clamped * f) / f;
    }
    return clamped;
  }

  function normalizeDynamicBgConfig(raw) {
    const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    return {
      dynamicBgEnabled: typeof src.dynamicBgEnabled === 'boolean' ? src.dynamicBgEnabled : DYNAMIC_BG_DEFAULTS.dynamicBgEnabled,
      dynamicBgColorLogo: typeof src.dynamicBgColorLogo === 'boolean' ? src.dynamicBgColorLogo : DYNAMIC_BG_DEFAULTS.dynamicBgColorLogo,
      dynamicBgScope: VALID_SCOPES.includes(src.dynamicBgScope) ? src.dynamicBgScope : DYNAMIC_BG_DEFAULTS.dynamicBgScope,
      dynamicBgSpread: VALID_SPREADS.includes(src.dynamicBgSpread) ? src.dynamicBgSpread : DYNAMIC_BG_DEFAULTS.dynamicBgSpread,
      dynamicBgPerfPolicy: VALID_PERF_POLICIES.includes(src.dynamicBgPerfPolicy) ? src.dynamicBgPerfPolicy : DYNAMIC_BG_DEFAULTS.dynamicBgPerfPolicy,
      dynamicBgDotTrigger: VALID_DOT_TRIGGERS.includes(src.dynamicBgDotTrigger) ? src.dynamicBgDotTrigger : DYNAMIC_BG_DEFAULTS.dynamicBgDotTrigger,
      dynamicBgThinkingMode: VALID_THINKING_MODES.includes(src.dynamicBgThinkingMode) ? src.dynamicBgThinkingMode : DYNAMIC_BG_DEFAULTS.dynamicBgThinkingMode,
      dynamicBgThinkingDurationMode: VALID_THINKING_DURATION_MODES.includes(src.dynamicBgThinkingDurationMode) ? src.dynamicBgThinkingDurationMode : DYNAMIC_BG_DEFAULTS.dynamicBgThinkingDurationMode,
      dynamicBgThinkingDurationSec: clampNum(src.dynamicBgThinkingDurationSec, DYNAMIC_BG_BOUNDS.dynamicBgThinkingDurationSec.min, DYNAMIC_BG_BOUNDS.dynamicBgThinkingDurationSec.max, DYNAMIC_BG_DEFAULTS.dynamicBgThinkingDurationSec, DYNAMIC_BG_BOUNDS.dynamicBgThinkingDurationSec.decimals),
      dynamicBgAmbientTint: typeof src.dynamicBgAmbientTint === 'boolean' ? src.dynamicBgAmbientTint : DYNAMIC_BG_DEFAULTS.dynamicBgAmbientTint,
      dynamicBgTranslucentBubbles: typeof src.dynamicBgTranslucentBubbles === 'boolean' ? src.dynamicBgTranslucentBubbles : DYNAMIC_BG_DEFAULTS.dynamicBgTranslucentBubbles,
      dynamicBgKeepInSettings: typeof src.dynamicBgKeepInSettings === 'boolean' ? src.dynamicBgKeepInSettings : DYNAMIC_BG_DEFAULTS.dynamicBgKeepInSettings,
      dynamicBgIntensity: clampNum(src.dynamicBgIntensity, DYNAMIC_BG_BOUNDS.dynamicBgIntensity.min, DYNAMIC_BG_BOUNDS.dynamicBgIntensity.max, DYNAMIC_BG_DEFAULTS.dynamicBgIntensity, DYNAMIC_BG_BOUNDS.dynamicBgIntensity.decimals),
      dynamicBgSpeed: clampNum(src.dynamicBgSpeed, DYNAMIC_BG_BOUNDS.dynamicBgSpeed.min, DYNAMIC_BG_BOUNDS.dynamicBgSpeed.max, DYNAMIC_BG_DEFAULTS.dynamicBgSpeed, DYNAMIC_BG_BOUNDS.dynamicBgSpeed.decimals),
      dynamicBgSpatialLag: clampNum(src.dynamicBgSpatialLag, DYNAMIC_BG_BOUNDS.dynamicBgSpatialLag.min, DYNAMIC_BG_BOUNDS.dynamicBgSpatialLag.max, DYNAMIC_BG_DEFAULTS.dynamicBgSpatialLag, DYNAMIC_BG_BOUNDS.dynamicBgSpatialLag.decimals),
      dynamicBgDepth: clampNum(src.dynamicBgDepth, DYNAMIC_BG_BOUNDS.dynamicBgDepth.min, DYNAMIC_BG_BOUNDS.dynamicBgDepth.max, DYNAMIC_BG_DEFAULTS.dynamicBgDepth, DYNAMIC_BG_BOUNDS.dynamicBgDepth.decimals),
      dynamicBgDotPitch: clampNum(src.dynamicBgDotPitch, DYNAMIC_BG_BOUNDS.dynamicBgDotPitch.min, DYNAMIC_BG_BOUNDS.dynamicBgDotPitch.max, DYNAMIC_BG_DEFAULTS.dynamicBgDotPitch, DYNAMIC_BG_BOUNDS.dynamicBgDotPitch.decimals),
      dynamicBgDotGlow: clampNum(src.dynamicBgDotGlow, DYNAMIC_BG_BOUNDS.dynamicBgDotGlow.min, DYNAMIC_BG_BOUNDS.dynamicBgDotGlow.max, DYNAMIC_BG_DEFAULTS.dynamicBgDotGlow, DYNAMIC_BG_BOUNDS.dynamicBgDotGlow.decimals),
      dynamicBgDotDuration: clampNum(src.dynamicBgDotDuration, DYNAMIC_BG_BOUNDS.dynamicBgDotDuration.min, DYNAMIC_BG_BOUNDS.dynamicBgDotDuration.max, DYNAMIC_BG_DEFAULTS.dynamicBgDotDuration, DYNAMIC_BG_BOUNDS.dynamicBgDotDuration.decimals)
    };
  }

  function createDefaultDynamicBgConfig() {
    return normalizeDynamicBgConfig(DYNAMIC_BG_DEFAULTS);
  }

  function resolveText(key, lang = 'zh-CN', tFn = null) {
    const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    const norm = (g && typeof g.__AG_NORMALIZE_PANEL_LANG__ === 'function')
      ? g.__AG_NORMALIZE_PANEL_LANG__(lang)
      : String(lang || 'zh-CN');
    if (g && typeof g.__AG_T_FOR_LANG__ === 'function' && norm !== 'zh-CN' && norm !== 'zh-TW' && norm !== 'en') {
      try {
        const loc = g.__AG_T_FOR_LANG__(norm, key);
        if (loc && loc !== key) return String(loc);
      } catch { }
    }
    if (typeof tFn === 'function') {
      try {
        const res = tFn(key);
        if (res && res !== key) return res;
      } catch { }
    }
    const entry = DYNAMIC_BG_I18N[key];
    if (!entry) return key;
    if (norm === 'zh-TW') return entry['zh-TW'] || entry['zh-CN'] || entry.en;
    if (norm === 'zh-CN' || norm === 'zh') return entry['zh-CN'] || entry.en;
    if (norm === 'en') return entry.en || entry['zh-CN'] || key;
    if (g && typeof g.__AG_TR__ === 'function') {
      return g.__AG_TR__(norm, entry['zh-CN'], entry['zh-TW'], entry.en);
    }
    return entry.en || entry['zh-CN'] || key;
  }

  const VERT_SRC = `
    attribute vec2 a_pos;
    void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
  `;

  const FRAG_SRC = `
    precision highp float;
    uniform vec2  u_res;
    uniform float u_dpr;
    uniform float u_time;
    uniform float u_entranceT;
    uniform float u_wEntrance;
    uniform float u_wTyping;
    uniform float u_wThinking;
    uniform float u_wAnswering;
    uniform float u_intensity;
    uniform float u_speed;
    uniform float u_spatialLag;
    uniform float u_auroraDepth;
    uniform float u_dotPitch;
    uniform float u_dotGlow;
    uniform float u_dotDuration;
    uniform float u_wideMode;
    uniform vec3  u_baseColor;
    uniform vec3  u_lightBaseColor;
    uniform float u_isLight;

    float ign(vec2 p) {
      vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
      return fract(magic.z * fract(dot(p, magic.xy)));
    }

    vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
    vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
    vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

    float snoise(vec2 v) {
      const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
      vec2 i  = floor(v + dot(v, C.yy));
      vec2 x0 = v - i + dot(i, C.xx);
      vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
      vec4 x12 = x0.xyxy + C.xxzz;
      x12.xy -= i1;
      i = mod289(i);
      vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
      vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
      m = m * m; m = m * m;
      vec3 x = 2.0 * fract(p * C.www) - 1.0;
      vec3 h = abs(x) - 0.5;
      vec3 ox = floor(x + 0.5);
      vec3 a0 = x - ox;
      m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
      vec3 g;
      g.x = a0.x * x0.x + h.x * x0.y;
      g.yz = a0.yz * x12.xz + h.yz * x12.yw;
      return 130.0 * dot(m, g);
    }

    float fbm3(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      mat2 r = mat2(0.80, -0.60, 0.60, 0.80);
      for (int i = 0; i < 3; i++) {
        v += a * (snoise(p) * 0.5 + 0.5);
        p = r * p * 2.03 + vec2(3.1, 1.7);
        a *= 0.5;
      }
      return v;
    }

    vec3 google4Color(float phase) {
      float p = fract(phase);
      vec3 cBlue    = vec3(0.110, 0.345, 0.960);
      vec3 cGreen   = vec3(0.068, 0.560, 0.335);
      vec3 cAmber   = vec3(0.760, 0.530, 0.105);
      vec3 cMagenta = vec3(0.640, 0.165, 0.435);
      if (p < 0.25)      return mix(cBlue,    cGreen,   smoothstep(0.00, 0.25, p));
      else if (p < 0.50) return mix(cGreen,   cAmber,   smoothstep(0.25, 0.50, p));
      else if (p < 0.75) return mix(cAmber,   cMagenta, smoothstep(0.50, 0.75, p));
      else               return mix(cMagenta, cBlue,    smoothstep(0.75, 1.00, p));
    }

    vec3 google4ColorLight(float phase) {
      float p = fract(phase);
      vec3 cBlue    = vec3(0.665, 0.830, 1.000);
      vec3 cMint    = vec3(0.625, 0.945, 0.825);
      vec3 cAmber   = vec3(1.000, 0.915, 0.655);
      vec3 cBlossom = vec3(0.968, 0.735, 0.905);
      if (p < 0.25)      return mix(cBlue,    cMint,    smoothstep(0.00, 0.25, p));
      else if (p < 0.50) return mix(cMint,    cAmber,   smoothstep(0.25, 0.50, p));
      else if (p < 0.75) return mix(cAmber,   cBlossom, smoothstep(0.50, 0.75, p));
      else               return mix(cBlossom, cBlue,    smoothstep(0.75, 1.00, p));
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / u_res;
      float aspect = u_res.x / max(u_res.y, 1.0);
      vec3 colDark = u_baseColor;
      vec3 colLight = u_lightBaseColor;

      if (u_wEntrance > 0.001) {
        float et = max(u_entranceT, 0.0);
        float dur = max(u_dotDuration, 0.8);
        float n = et / dur;

        vec2 origin = vec2(0.5, 0.12);
        vec2 dVec = uv - origin;
        dVec.x *= min(aspect * 0.56, 1.05);
        float dist = length(dVec);

        float expand = smoothstep(0.0, 0.55, n);
        float rad = mix(0.24, 0.86, expand);
        float dome = exp(-pow(dist / max(rad, 0.16), 1.85) * 2.15);
        float topKeepClean = 1.0 - smoothstep(0.54, 0.90, uv.y);
        float energy = dome * topKeepClean;

        float surgeBoost = 1.0 + 0.36 * sin(clamp(n / 0.62, 0.0, 1.0) * 3.14159);
        float dotIn = smoothstep(0.0, 0.12, n);
        float meltStart = 0.50 - clamp(dist * 0.16, 0.0, 0.16);
        float meltEnd   = 1.06 - clamp(dist * 0.10, 0.0, 0.10);
        float dotOut = 1.0 - smoothstep(meltStart, meltEnd, n);
        float burstSoftFade = 1.0 - smoothstep(0.56, 1.10, n);

        float pitchPx = u_dotPitch * u_dpr;
        vec2 cell = mod(gl_FragCoord.xy, pitchPx) - pitchPx * 0.5;
        float ripple = 0.84 + 0.16 * sin(dist * 9.5 - u_time * 1.8);
        float dotR = mix(0.42, 1.18, clamp(energy * surgeBoost * ripple, 0.0, 1.0)) * u_dpr;
        float edgeBlur = mix(1.45, 0.45, dotOut) * u_dpr;
        float dotMask = 1.0 - smoothstep(dotR - edgeBlur, dotR + edgeBlur, length(cell));

        float steadyIn = smoothstep(0.46, 1.06, n);
        float driftX = 0.035 * sin(u_time * 0.35);
        float driftY = 0.012 * cos(u_time * 0.28);

        vec2 bPos1 = vec2((uv.x - (0.54 + driftX)) * min(aspect * 0.42, 0.76), (uv.y - (-0.06 + driftY)) * 1.50);
        float glowMain = exp(-dot(bPos1, bPos1) * 2.55);

        vec2 bPos2 = vec2((uv.x - (0.38 - driftX * 0.7)) * min(aspect * 0.46, 0.82), (uv.y - (-0.08 - driftY)) * 1.68);
        float glowSub = exp(-dot(bPos2, bPos2) * 3.15) * 0.58;

        float bottomWash = pow(1.0 - smoothstep(0.0, 0.44, uv.y), 2.25) * 0.34;
        float gradField = clamp(glowMain * 0.84 + glowSub * 0.44 + bottomWash, 0.0, 1.0);
        float steadyBreath = 0.94 + 0.06 * sin(u_time * 0.85);

        if (u_isLight < 0.999) {
          vec3 cEmber   = mix(vec3(0.95, 0.36, 0.19), vec3(0.76, 0.22, 0.10), dist);
          vec3 cMagenta = mix(vec3(0.86, 0.25, 0.58), vec3(0.64, 0.18, 0.62), uv.x);
          vec3 cIndigo  = mix(vec3(0.30, 0.40, 0.96), vec3(0.13, 0.23, 0.72), dist);

          float tMag = smoothstep(0.12, 0.34, n);
          float tInd = smoothstep(0.36, 0.68, n);
          vec3 waveCol = mix(mix(cEmber, cMagenta, tMag), cIndigo, tInd);

          vec3 softDome = waveCol * energy * 0.36 * surgeBoost * burstSoftFade;
          vec3 dots = mix(waveCol, vec3(0.92, 0.95, 1.0), 0.30) * pow(energy, 0.78) * dotMask * u_dotGlow * 0.60 * surgeBoost * dotIn * dotOut;

          vec3 cAbyss    = vec3(0.039, 0.071, 0.205);
          vec3 cNavy     = vec3(0.078, 0.153, 0.415);
          vec3 cSapphire = vec3(0.145, 0.270, 0.655);
          vec3 steadyCol = mix(cAbyss, cNavy, smoothstep(0.08, 0.60, gradField));
          steadyCol = mix(steadyCol, cSapphire, smoothstep(0.50, 0.98, gradField) * 0.70);

          vec3 blackBlueLayer = steadyCol * gradField * 0.86 * steadyBreath * steadyIn;
          colDark += (softDome + dots + blackBlueLayer) * u_wEntrance * u_intensity;
        }

        if (u_isLight > 0.001) {
          vec3 cLime = mix(vec3(0.83, 0.96, 0.44), vec3(0.66, 0.93, 0.50), dist);
          vec3 cMint = mix(vec3(0.22, 0.85, 0.54), vec3(0.38, 0.91, 0.68), uv.x);
          vec3 cSky  = mix(vec3(0.45, 0.76, 1.00), vec3(0.68, 0.86, 1.00), dist);

          float tMint = smoothstep(0.05, 0.28, n);
          float tSky  = smoothstep(0.42, 0.78, n);
          vec3 burstCol = mix(mix(cLime, cMint, tMint), cSky, tSky);
          burstCol = mix(burstCol, vec3(0.80, 0.95, 0.44), smoothstep(0.18, 0.62, dist) * (1.0 - tSky) * 0.58);

          float washAmt = clamp(energy * 0.62 * surgeBoost * burstSoftFade * u_wEntrance * u_intensity, 0.0, 0.84);
          colLight = mix(colLight, burstCol, washAmt);

          vec3 dotTint = mix(burstCol * 0.90, vec3(0.98, 1.00, 0.96), smoothstep(0.26, 0.76, energy));
          float dotAmt = clamp(pow(energy, 0.72) * dotMask * u_dotGlow * 0.72 * surgeBoost * dotIn * dotOut * u_wEntrance * u_intensity, 0.0, 0.90);
          colLight = mix(colLight, dotTint, dotAmt);

          vec3 cIce   = vec3(0.918, 0.958, 1.000);
          vec3 cBaby  = vec3(0.788, 0.892, 1.000);
          vec3 cAzure = vec3(0.670, 0.822, 1.000);
          vec3 steadyLight = mix(cIce, cBaby, smoothstep(0.08, 0.60, gradField));
          steadyLight = mix(steadyLight, cAzure, smoothstep(0.50, 0.98, gradField) * 0.76);

          float steadyAmt = clamp(gradField * 0.88 * steadyBreath * steadyIn * u_wEntrance * u_intensity, 0.0, 0.92);
          colLight = mix(colLight, steadyLight, steadyAmt);
        }
      }

      if (u_wTyping > 0.001) {
        vec2 p = uv - vec2(0.5, 0.12);
        p.x *= min(aspect * 0.50, 0.95);
        p.y *= 1.42;
        float halo = exp(-dot(p, p) * 5.0);
        float b = 0.90 + 0.10 * sin(u_time * 1.5);
        if (u_isLight < 0.999) {
          vec3 tCol = mix(vec3(0.11, 0.20, 0.54), vec3(0.17, 0.30, 0.79), halo);
          colDark += tCol * halo * 0.42 * b * u_wTyping * u_intensity;
        }
        if (u_isLight > 0.001) {
          vec3 tLight = mix(vec3(0.84, 0.92, 1.00), vec3(0.65, 0.82, 1.00), halo);
          colLight = mix(colLight, tLight, clamp(halo * 0.78 * b * u_wTyping * u_intensity, 0.0, 0.85));
        }
      }

      if (u_wThinking > 0.001) {
        float t = u_time * u_speed;
        vec2 p = vec2(uv.x * 2.1, uv.y * 1.05);

        vec2 q = vec2(
          fbm3(p + vec2(t * 0.07, t * 0.03)),
          fbm3(p + vec2(4.2, 1.8) - vec2(t * 0.05, -t * 0.04))
        );
        float ribbon1 = fbm3(p + 1.35 * q + vec2(t * 0.04, t * 0.05));
        float ribbon2 = fbm3(p * 1.4 - 0.95 * q + vec2(-t * 0.03, t * 0.06));
        float folds = smoothstep(0.20, 0.85, ribbon1 * 0.65 + ribbon2 * 0.35);

        float cutoffY = 1.0 - u_auroraDepth;
        float topDrape = smoothstep(cutoffY, 1.0, uv.y + (q.x - 0.5) * 0.14);
        float sideSoft = (1.0 - smoothstep(0.0, 0.42, uv.x) * smoothstep(0.0, 0.42, 1.0 - uv.x)) * smoothstep(cutoffY - 0.12, 0.92, uv.y) * 0.32;
        float phase = fract((t / 8.0) - uv.x * u_spatialLag + (q.y - 0.5) * 0.08);

        if (u_isLight < 0.999) {
          float continuousWash = mix(0.18, 0.42, smoothstep(0.0, 0.85, uv.y)) * (0.72 + 0.28 * folds);
          float restrained = clamp(max(topDrape + sideSoft, continuousWash), 0.0, 1.0);
          float wide = clamp(max(smoothstep(max(cutoffY - 0.26, 0.02), 0.98, uv.y) * 0.88 + sideSoft * 0.65, continuousWash * 1.18), 0.0, 1.0);
          float mask = mix(restrained, wide, u_wideMode);
          vec3 c1 = google4Color(phase);
          vec3 c2 = google4Color(phase + 0.12);
          vec3 aurora = mix(c1, c2, folds * 0.5);
          colDark += aurora * (0.28 + 0.50 * folds) * mask * 0.60 * u_wThinking * u_intensity;
        }
        if (u_isLight > 0.001) {
          float restrainedL = clamp(topDrape + sideSoft, 0.0, 1.0);
          float wideL = clamp(smoothstep(max(cutoffY - 0.26, 0.02), 0.98, uv.y) * 0.88 + sideSoft * 0.65, 0.0, 1.0);
          float maskL = mix(restrainedL, wideL, u_wideMode);
          vec3 l1 = google4ColorLight(phase);
          vec3 l2 = google4ColorLight(phase + 0.12);
          vec3 auroraL = mix(l1, l2, folds * 0.52);
          float washL = clamp((0.36 + 0.48 * folds) * maskL * 0.76 * u_wThinking * u_intensity, 0.0, 0.86);
          colLight = mix(colLight, auroraL, washL);
        }
      }

      if (u_wAnswering > 0.001) {
        float t = u_time * u_speed;
        vec2 p = vec2(uv.x * 1.9, uv.y * 1.1 - t * 0.11);
        float wave = fbm3(p + vec2(t * 0.04, 0.0));
        float silk = smoothstep(0.18, 0.88, wave);

        if (u_isLight < 0.999) {
          float topMask = mix(0.24, 1.0, smoothstep(0.0, 0.94, uv.y));
          float wideMask = mix(0.34, 1.0, smoothstep(0.0, 0.86, uv.y));
          float mask = mix(topMask, wideMask, u_wideMode);
          vec3 deepBlue = vec3(0.051, 0.145, 0.431);
          vec3 royal    = vec3(0.098, 0.314, 0.902);
          vec3 skyCrest = vec3(0.361, 0.659, 1.000);
          vec3 bCol = mix(deepBlue, royal, silk);
          bCol = mix(bCol, skyCrest, pow(silk, 2.2) * smoothstep(0.72, 1.0, uv.y) * 0.65);
          colDark += bCol * (0.34 + 0.48 * silk) * mask * 0.72 * u_wAnswering * u_intensity;
        }
        if (u_isLight > 0.001) {
          float topMaskL = smoothstep(0.42, 1.0, uv.y);
          float wideMaskL = smoothstep(0.22, 1.0, uv.y);
          float maskL = mix(topMaskL, wideMaskL, u_wideMode);
          vec3 lIce  = vec3(0.840, 0.928, 1.000);
          vec3 lSky  = vec3(0.665, 0.842, 1.000);
          vec3 lAqua = vec3(0.680, 0.935, 0.985);
          vec3 bColL = mix(lIce, lSky, silk);
          bColL = mix(bColL, lAqua, pow(silk, 1.8) * smoothstep(0.65, 1.0, uv.y) * 0.58);
          float washA = clamp((0.40 + 0.46 * silk) * maskL * 0.78 * u_wAnswering * u_intensity, 0.0, 0.86);
          colLight = mix(colLight, bColL, washA);
        }
      }

      vec3 col = mix(colDark, colLight, u_isLight);
      float dither = (ign(gl_FragCoord.xy + fract(u_time) * 19.0) - 0.5) * (1.4 / 255.0);
      col = clamp(col + dither, 0.0, 1.0);
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const DEFAULT_DARK_BASE_RGB = Object.freeze([20 / 255, 20 / 255, 21 / 255]);
  const DEFAULT_LIGHT_BASE_RGB = Object.freeze([0.9882, 0.9882, 0.9922]);

  function sampleGoogle4JS(phase, isLight = false) {
    const p = ((phase % 1) + 1) % 1;
    const stops = isLight
      ? [
        [66, 148, 255],
        [34, 198, 134],
        [245, 168, 36],
        [232, 96, 178],
        [66, 148, 255]
      ]
      : [
        [28, 88, 245],
        [17, 143, 85],
        [194, 135, 27],
        [163, 42, 111],
        [28, 88, 245]
      ];
    const idx = Math.floor(p * 4);
    const f = (p * 4) - idx;
    const s = f * f * (3 - 2 * f);
    const a = stops[idx];
    const b = stops[idx + 1];
    return [
      Math.round(a[0] + (b[0] - a[0]) * s),
      Math.round(a[1] + (b[1] - a[1]) * s),
      Math.round(a[2] + (b[2] - a[2]) * s)
    ];
  }

  function renderDynamicBg2D(ctx2d, canvasEl, params) {
    if (!ctx2d || !canvasEl) return;
    const w = canvasEl.width;
    const h = canvasEl.height;
    const {
      nowSec = 0,
      entranceElapsedSec = 0,
      weights = { entrance: 0, typing: 0, thinking: 0, answering: 0 },
      cfg = DYNAMIC_BG_DEFAULTS,
      isLight = false,
      darkBaseHex = '#141415',
      lightBaseHex = '#fcfcfd'
    } = params || {};

    ctx2d.fillStyle = isLight ? (lightBaseHex || '#fcfcfd') : (darkBaseHex || '#141415');
    ctx2d.fillRect(0, 0, w, h);

    const inten = Number(cfg.dynamicBgIntensity) || 1.0;
    const dotDur = Math.max(Number(cfg.dynamicBgDotDuration) || 2.0, 0.8);
    const speed = Number(cfg.dynamicBgSpeed) || 1.0;
    const depth = Number(cfg.dynamicBgDepth) || 0.56;

    if (weights.entrance > 0.002 || weights.typing > 0.002) {
      const wBot = Math.max(weights.entrance, weights.typing);
      const en = Math.min(Math.max(entranceElapsedSec / dotDur, 0), 1);
      let rgb = isLight ? '120, 178, 255' : '38, 82, 206';
      if (weights.entrance >= weights.typing) {
        if (isLight) {
          if (en < 0.34) rgb = '102, 224, 134';
          else if (en < 0.68) rgb = '68, 198, 228';
          else rgb = '138, 192, 255';
        } else {
          if (en < 0.32) rgb = '228, 92, 54';
          else if (en < 0.66) rgb = '188, 66, 148';
          else rgb = '38, 82, 206';
        }
      } else if (isLight) {
        rgb = '148, 198, 255';
      }
      const g = ctx2d.createRadialGradient(w * 0.5, h * 0.96, 8, w * 0.5, h * 0.96, Math.max(w, h) * 0.65);
      const peakA = Math.min(isLight ? 0.44 : 0.55, wBot * (isLight ? 0.36 : 0.42) * inten);
      g.addColorStop(0, `rgba(${rgb}, ${peakA.toFixed(3)})`);
      g.addColorStop(1, isLight ? 'rgba(252, 252, 253, 0)' : 'rgba(20, 20, 21, 0)');
      ctx2d.fillStyle = g;
      ctx2d.fillRect(0, 0, w, h);
    }

    if (weights.thinking > 0.002) {
      const rgb = sampleGoogle4JS((nowSec * speed) / 8.0, isLight);
      const reachH = Math.max(h * 0.35, h * Math.min(1, depth + (cfg.dynamicBgSpread === 'wide' ? 0.25 : 0.08)));
      const g = ctx2d.createLinearGradient(0, 0, 0, isLight ? reachH : h);
      if (isLight) {
        g.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(0.32, weights.thinking * 0.28 * inten).toFixed(3)})`);
        g.addColorStop(0.65, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(0.14, weights.thinking * 0.11 * inten).toFixed(3)})`);
        g.addColorStop(1, 'rgba(252, 252, 253, 0)');
      } else {
        g.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(0.52, weights.thinking * 0.44 * inten).toFixed(3)})`);
        g.addColorStop(0.68, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(0.22, weights.thinking * 0.16 * inten).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(0.14, weights.thinking * 0.10 * inten).toFixed(3)})`);
      }
      ctx2d.fillStyle = g;
      ctx2d.fillRect(0, 0, w, h);
    }

    if (weights.answering > 0.002) {
      const g = ctx2d.createLinearGradient(0, 0, 0, h);
      if (isLight) {
        g.addColorStop(0, `rgba(130, 194, 255, ${Math.min(0.38, weights.answering * 0.34 * inten).toFixed(3)})`);
        g.addColorStop(0.58, `rgba(168, 224, 252, ${Math.min(0.18, weights.answering * 0.15 * inten).toFixed(3)})`);
        g.addColorStop(1, 'rgba(252, 252, 253, 0)');
      } else {
        g.addColorStop(0, `rgba(25, 80, 230, ${Math.min(0.58, weights.answering * 0.48 * inten).toFixed(3)})`);
        g.addColorStop(0.68, `rgba(18, 56, 168, ${Math.min(0.28, weights.answering * 0.22 * inten).toFixed(3)})`);
        g.addColorStop(1, `rgba(13, 37, 110, ${Math.min(0.20, weights.answering * 0.15 * inten).toFixed(3)})`);
      }
      ctx2d.fillStyle = g;
      ctx2d.fillRect(0, 0, w, h);
    }
  }

  function buildDynamicBgFallbackCss(params) {
    const {
      nowSec = 0,
      entranceElapsedSec = 0,
      weights = { entrance: 0, typing: 0, thinking: 0, answering: 0 },
      cfg = DYNAMIC_BG_DEFAULTS,
      isLight = false,
      darkBaseHex = '#141415',
      lightBaseHex = '#fcfcfd'
    } = params || {};
    const baseHex = isLight ? (lightBaseHex || '#fcfcfd') : (darkBaseHex || '#141415');
    const inten = Number(cfg.dynamicBgIntensity) || 1.0;
    const dotDur = Math.max(Number(cfg.dynamicBgDotDuration) || 2.0, 0.8);
    const speed = Number(cfg.dynamicBgSpeed) || 1.0;
    const layers = [];

    if (weights.answering > 0.002) {
      const topA = Math.min(isLight ? 0.38 : 0.56, weights.answering * (isLight ? 0.34 : 0.46) * inten).toFixed(3);
      const midA = Math.min(isLight ? 0.18 : 0.28, weights.answering * (isLight ? 0.15 : 0.22) * inten).toFixed(3);
      const topRgb = isLight ? '130, 194, 255' : '25, 80, 230';
      const midRgb = isLight ? '168, 224, 252' : '18, 56, 168';
      layers.push(`linear-gradient(180deg, rgba(${topRgb}, ${topA}) 0%, rgba(${midRgb}, ${midA}) 62%, rgba(${midRgb}, 0) 100%)`);
    }

    if (weights.thinking > 0.002) {
      const rgb = sampleGoogle4JS((nowSec * speed) / 8.0, isLight);
      const topA = Math.min(isLight ? 0.32 : 0.50, weights.thinking * (isLight ? 0.28 : 0.42) * inten).toFixed(3);
      const midA = Math.min(isLight ? 0.14 : 0.22, weights.thinking * (isLight ? 0.11 : 0.16) * inten).toFixed(3);
      const reachPct = Math.round(Math.min(100, Math.max(45, ((Number(cfg.dynamicBgDepth) || 0.56) + (cfg.dynamicBgSpread === 'wide' ? 0.25 : 0.08)) * 100)));
      layers.push(`linear-gradient(180deg, rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${topA}) 0%, rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${midA}) ${Math.round(reachPct * 0.65)}%, rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0) ${reachPct}%)`);
    }

    if (weights.entrance > 0.002 || weights.typing > 0.002) {
      const wBot = Math.max(weights.entrance, weights.typing);
      const en = Math.min(Math.max(entranceElapsedSec / dotDur, 0), 1);
      let rgb = isLight ? '120, 178, 255' : '38, 82, 206';
      if (weights.entrance >= weights.typing) {
        if (isLight) {
          if (en < 0.34) rgb = '102, 224, 134';
          else if (en < 0.68) rgb = '68, 198, 228';
          else rgb = '138, 192, 255';
        } else {
          if (en < 0.32) rgb = '228, 92, 54';
          else if (en < 0.66) rgb = '188, 66, 148';
          else rgb = '38, 82, 206';
        }
      } else if (isLight) {
        rgb = '148, 198, 255';
      }
      const peakA = Math.min(isLight ? 0.44 : 0.55, wBot * (isLight ? 0.36 : 0.42) * inten).toFixed(3);
      layers.push(`radial-gradient(ellipse at 50% 96%, rgba(${rgb}, ${peakA}) 0%, rgba(${rgb}, 0) 68%)`);
    }

    return {
      baseHex,
      backgroundImage: layers.length > 0 ? layers.join(', ') : 'none'
    };
  }

  function createDynamicBgSurfaceEngine(canvasEl, engineOpts = {}) {
    const doc = engineOpts?.document || canvasEl?.ownerDocument || null;
    const fallbackHostEl = engineOpts?.fallbackHostEl || null;
    let gl = null;
    let glProgram = null;
    let glBuffer = null;
    let glUniforms = {};
    let ctx2d = null;
    let ctx2dCanvas = null;
    let fallbackCanvasEl = null;
    let cssFallbackActive = false;
    let mode = 'idle';
    let contextLost = false;

    const clearCssFallback = () => {
      if (!cssFallbackActive) return;
      cssFallbackActive = false;
      if (canvasEl?.style) {
        try {
          canvasEl.style.backgroundImage = '';
          canvasEl.style.backgroundColor = '';
        } catch { }
      }
      try { canvasEl?.removeAttribute?.('data-ag-dynbg-css-fallback'); } catch { }
    };

    const syncFallbackCanvasLayout = () => {
      if (!fallbackCanvasEl || !canvasEl) return;
      if (fallbackCanvasEl.width !== canvasEl.width) fallbackCanvasEl.width = canvasEl.width;
      if (fallbackCanvasEl.height !== canvasEl.height) fallbackCanvasEl.height = canvasEl.height;
      if (fallbackCanvasEl.style && canvasEl.style) {
        const isPreview = Boolean(canvasEl.classList?.contains?.('ag-dbg-preview-canvas'));
        if (isPreview) {
          fallbackCanvasEl.style.position = 'absolute';
          fallbackCanvasEl.style.inset = '0';
          fallbackCanvasEl.style.width = '100%';
          fallbackCanvasEl.style.height = '100%';
          fallbackCanvasEl.style.pointerEvents = 'none';
          fallbackCanvasEl.style.display = 'block';
        } else {
          fallbackCanvasEl.style.position = 'fixed';
          fallbackCanvasEl.style.pointerEvents = 'none';
          fallbackCanvasEl.style.zIndex = '0';
          fallbackCanvasEl.style.display = 'block';
          if (canvasEl.style.left) fallbackCanvasEl.style.left = canvasEl.style.left;
          if (canvasEl.style.top) fallbackCanvasEl.style.top = canvasEl.style.top;
          if (canvasEl.style.width) fallbackCanvasEl.style.width = canvasEl.style.width;
          if (canvasEl.style.height) fallbackCanvasEl.style.height = canvasEl.style.height;
          if ((fallbackCanvasEl.style.clipPath || '') !== (canvasEl.style.clipPath || '')) {
            fallbackCanvasEl.style.clipPath = canvasEl.style.clipPath || '';
          }
        }
      }
    };

    const removeFallbackCanvas = () => {
      if (fallbackCanvasEl) {
        try {
          fallbackCanvasEl.width = 0;
          fallbackCanvasEl.height = 0;
        } catch { }
        try { fallbackCanvasEl.remove?.(); } catch { }
        fallbackCanvasEl = null;
      }
      if (canvasEl?.style && canvasEl.style.visibility === 'hidden') {
        try { canvasEl.style.visibility = ''; } catch { }
      }
    };

    const activateFallbackSurface = () => {
      ctx2d = null;
      ctx2dCanvas = null;
      clearCssFallback();
      removeFallbackCanvas();

      if (canvasEl && typeof canvasEl.getContext === 'function') {
        try {
          const direct2d = canvasEl.getContext('2d');
          if (direct2d) {
            ctx2d = direct2d;
            ctx2dCanvas = canvasEl;
            mode = '2d';
            return mode;
          }
        } catch { }
      }

      const hostParent = canvasEl?.parentElement || fallbackHostEl || doc?.body || null;
      if (doc && typeof doc.createElement === 'function' && hostParent) {
        try {
          const fb = doc.createElement('canvas');
          fb.setAttribute?.('data-ag-dynamic-bg', 'true');
          fb.setAttribute?.('data-ag-dynamic-bg-fallback', '2d');
          fb.setAttribute?.('aria-hidden', 'true');
          if (canvasEl?.classList?.contains?.('ag-dbg-preview-canvas')) {
            fb.className = 'ag-dbg-preview-canvas ag-dbg-preview-canvas-fallback';
          }
          const fbCtx = typeof fb.getContext === 'function' ? fb.getContext('2d') : null;
          if (fbCtx) {
            fallbackCanvasEl = fb;
            syncFallbackCanvasLayout();
            if (canvasEl && canvasEl.parentElement === hostParent && typeof hostParent.insertBefore === 'function') {
              hostParent.insertBefore(fb, canvasEl);
            } else if (typeof hostParent.appendChild === 'function') {
              hostParent.appendChild(fb);
            }
            if (canvasEl?.style) {
              canvasEl.style.visibility = 'hidden';
            }
            ctx2d = fbCtx;
            ctx2dCanvas = fb;
            mode = '2d';
            return mode;
          }
        } catch {
          removeFallbackCanvas();
        }
      }

      if (canvasEl?.style) {
        cssFallbackActive = true;
        try { canvasEl.setAttribute?.('data-ag-dynbg-css-fallback', 'true'); } catch { }
        mode = 'css';
        return mode;
      }

      mode = 'idle';
      return mode;
    };

    const release = (opts = {}) => {
      const shouldLoseContext = opts?.loseContext !== false;
      if (gl) {
        try {
          if (glBuffer) gl.deleteBuffer?.(glBuffer);
          if (glProgram) gl.deleteProgram?.(glProgram);
        } catch { }
        if (shouldLoseContext && !contextLost) {
          try {
            const isLost = typeof gl.isContextLost === 'function' ? gl.isContextLost() : false;
            if (!isLost && typeof gl.getExtension === 'function') {
              gl.getExtension('WEBGL_lose_context')?.loseContext?.();
            }
          } catch { }
        }
      }
      gl = null;
      glProgram = null;
      glBuffer = null;
      glUniforms = {};
      ctx2d = null;
      ctx2dCanvas = null;
      removeFallbackCanvas();
      clearCssFallback();
      mode = 'idle';
    };

    const initWebGL = () => {
      if (!canvasEl || typeof canvasEl.getContext !== 'function') return false;
      try {
        const ctx = canvasEl.getContext('webgl', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: false,
          powerPreference: 'low-power'
        });
        if (!ctx) return false;

        const compile = (type, src) => {
          const sh = ctx.createShader(type);
          if (!sh) return null;
          ctx.shaderSource(sh, src);
          ctx.compileShader(sh);
          if (!ctx.getShaderParameter(sh, ctx.COMPILE_STATUS)) {
            ctx.deleteShader?.(sh);
            return null;
          }
          return sh;
        };

        const vs = compile(ctx.VERTEX_SHADER, VERT_SRC);
        const fs = compile(ctx.FRAGMENT_SHADER, FRAG_SRC);
        if (!vs || !fs) {
          if (vs) ctx.deleteShader?.(vs);
          if (fs) ctx.deleteShader?.(fs);
          return false;
        }

        const prog = ctx.createProgram();
        ctx.attachShader(prog, vs);
        ctx.attachShader(prog, fs);
        ctx.linkProgram(prog);
        ctx.deleteShader?.(vs);
        ctx.deleteShader?.(fs);
        if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) {
          ctx.deleteProgram?.(prog);
          return false;
        }

        ctx.useProgram(prog);
        const buf = ctx.createBuffer();
        ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
        ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), ctx.STATIC_DRAW);
        const loc = ctx.getAttribLocation(prog, 'a_pos');
        if (loc >= 0) {
          ctx.enableVertexAttribArray(loc);
          ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);
        }

        const uniforms = {};
        const uNames = [
          'u_res', 'u_dpr', 'u_time', 'u_entranceT',
          'u_wEntrance', 'u_wTyping', 'u_wThinking', 'u_wAnswering',
          'u_intensity', 'u_speed', 'u_spatialLag', 'u_auroraDepth',
          'u_dotPitch', 'u_dotGlow', 'u_dotDuration', 'u_wideMode',
          'u_baseColor', 'u_lightBaseColor', 'u_isLight'
        ];
        for (const name of uNames) {
          uniforms[name] = ctx.getUniformLocation(prog, name);
        }

        gl = ctx;
        glProgram = prog;
        glBuffer = buf;
        glUniforms = uniforms;
        ctx2d = null;
        ctx2dCanvas = null;
        removeFallbackCanvas();
        clearCssFallback();
        mode = 'webgl';
        contextLost = false;
        return true;
      } catch {
        return false;
      }
    };

    const init = () => {
      release({ loseContext: false });
      if (!canvasEl) return mode;
      if (!contextLost && initWebGL()) return mode;
      return activateFallbackSurface();
    };

    const handleContextLost = (ev) => {
      try { ev?.preventDefault?.(); } catch { }
      contextLost = true;
      gl = null;
      glProgram = null;
      glBuffer = null;
      glUniforms = {};
      return activateFallbackSurface();
    };

    const handleContextRestored = () => {
      contextLost = false;
      return init();
    };

    const syncViewport = () => {
      if (mode === 'webgl' && gl && canvasEl) {
        try { gl.viewport(0, 0, canvasEl.width, canvasEl.height); } catch { }
      } else if (fallbackCanvasEl) {
        syncFallbackCanvasLayout();
      }
    };

    const renderFrame = (frameParams) => {
      if (!canvasEl) return false;
      const {
        dpr = 1,
        nowSec = 0,
        entranceElapsedSec = 0,
        weights = { entrance: 0, typing: 0, thinking: 0, answering: 0 },
        cfg = DYNAMIC_BG_DEFAULTS,
        darkBaseRgb = DEFAULT_DARK_BASE_RGB,
        lightBaseRgb = DEFAULT_LIGHT_BASE_RGB,
        darkBaseHex = '#141415',
        lightBaseHex = '#fcfcfd',
        themeMix = 0
      } = frameParams || {};

      if (mode === 'webgl' && gl && glProgram) {
        gl.uniform2f(glUniforms.u_res, canvasEl.width, canvasEl.height);
        gl.uniform1f(glUniforms.u_dpr, dpr);
        gl.uniform1f(glUniforms.u_time, nowSec);
        gl.uniform1f(glUniforms.u_entranceT, Math.max(0, entranceElapsedSec));
        gl.uniform1f(glUniforms.u_wEntrance, weights.entrance);
        gl.uniform1f(glUniforms.u_wTyping, weights.typing);
        gl.uniform1f(glUniforms.u_wThinking, weights.thinking);
        gl.uniform1f(glUniforms.u_wAnswering, weights.answering);
        gl.uniform1f(glUniforms.u_intensity, cfg.dynamicBgIntensity);
        gl.uniform1f(glUniforms.u_speed, cfg.dynamicBgSpeed);
        gl.uniform1f(glUniforms.u_spatialLag, cfg.dynamicBgSpatialLag);
        gl.uniform1f(glUniforms.u_auroraDepth, cfg.dynamicBgDepth);
        gl.uniform1f(glUniforms.u_dotPitch, cfg.dynamicBgDotPitch);
        gl.uniform1f(glUniforms.u_dotGlow, cfg.dynamicBgDotGlow);
        gl.uniform1f(glUniforms.u_dotDuration, cfg.dynamicBgDotDuration);
        gl.uniform1f(glUniforms.u_wideMode, cfg.dynamicBgSpread === 'wide' ? 1.0 : 0.0);
        if (glUniforms.u_baseColor && typeof gl.uniform3f === 'function') {
          gl.uniform3f(glUniforms.u_baseColor, darkBaseRgb[0], darkBaseRgb[1], darkBaseRgb[2]);
        }
        if (glUniforms.u_lightBaseColor && typeof gl.uniform3f === 'function') {
          gl.uniform3f(glUniforms.u_lightBaseColor, lightBaseRgb[0], lightBaseRgb[1], lightBaseRgb[2]);
        }
        if (glUniforms.u_isLight) {
          gl.uniform1f(glUniforms.u_isLight, themeMix);
        }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        return true;
      }
      if (ctx2d && ctx2dCanvas) {
        if (fallbackCanvasEl) {
          syncFallbackCanvasLayout();
        }
        renderDynamicBg2D(ctx2d, ctx2dCanvas, {
          nowSec,
          entranceElapsedSec,
          weights,
          cfg,
          isLight: themeMix >= 0.5,
          darkBaseHex,
          lightBaseHex
        });
        return true;
      }
      if (mode === 'css' && cssFallbackActive && canvasEl?.style) {
        const cssBg = buildDynamicBgFallbackCss({
          nowSec,
          entranceElapsedSec,
          weights,
          cfg,
          isLight: themeMix >= 0.5,
          darkBaseHex,
          lightBaseHex
        });
        canvasEl.style.backgroundColor = cssBg.baseHex;
        canvasEl.style.backgroundImage = cssBg.backgroundImage;
        return true;
      }
      return false;
    };

    return {
      init,
      release,
      syncViewport,
      renderFrame,
      handleContextLost,
      handleContextRestored,
      getMode: () => mode,
      isContextLost: () => contextLost,
      getFallbackCanvas: () => fallbackCanvasEl
    };
  }

  function buildColorLogoMarkup() {
    return (
      '<span class="ag-dynbg-logo-aura" aria-hidden="true"></span>' +
      '<svg class="ag-dynbg-logo-svg" viewBox="0 0 100 100" fill="none" aria-label="Antigravity Color Logo">' +
        '<defs>' +
          '<clipPath id="agDynbgArchClip">' +
            '<path d="M50 13C61 13 66 25 72 44C77 60 82 72 87 79C90 83 87 88 82 86C74 83 68 72 62 62C58 55 54 52 50 52C46 52 42 55 38 62C32 72 26 83 18 86C13 88 10 83 13 79C18 72 23 60 28 44C34 25 39 13 50 13Z"/>' +
          '</clipPath>' +
          '<filter id="agDynbgMeshBlur" x="-40%" y="-40%" width="180%" height="180%">' +
            '<feGaussianBlur stdDeviation="11.5"/>' +
          '</filter>' +
        '</defs>' +
        '<g clip-path="url(#agDynbgArchClip)">' +
          '<rect x="0" y="0" width="100" height="100" fill="#2684FF"/>' +
          '<g filter="url(#agDynbgMeshBlur)">' +
            '<ellipse cx="64" cy="27" rx="22" ry="20" fill="#EA4335"/>' +
            '<circle cx="58" cy="20" r="14" fill="#F05A28"/>' +
            '<ellipse cx="45" cy="21" rx="16" ry="14" fill="#FBBC05"/>' +
            '<ellipse cx="32" cy="41" rx="18" ry="20" fill="#34A853"/>' +
            '<circle cx="26" cy="59" r="14" fill="#22A6B3" opacity="0.72"/>' +
            '<ellipse cx="66" cy="48" rx="15" ry="12" fill="#9B5DE5" opacity="0.42"/>' +
            '<ellipse cx="50" cy="64" rx="28" ry="22" fill="#2684FF"/>' +
            '<circle cx="18" cy="82" r="16" fill="#1E88FF"/>' +
            '<circle cx="82" cy="82" r="16" fill="#2684FF"/>' +
          '</g>' +
        '</g>' +
      '</svg>'
    );
  }

  function buildRuntimeStylesCss() {
    return `
#${DYNAMIC_BG_CANVAS_ID},
canvas[data-ag-dynamic-bg-fallback="2d"] {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none !important;
  z-index: 0;
  display: block;
  opacity: 0;
  transition: opacity 220ms ease;
}
html.ag-dynbg-active:not(.browser-hole-ancestor):not([data-ag-browser-hole-active="true"]),
html.ag-dynbg-active:not([data-ag-browser-hole-active="true"]) body:not(.browser-hole-ancestor) {
  background-color: var(--background, #141415);
}
html.ag-dynbg-active.ag-dynbg-light:not(.browser-hole-ancestor):not([data-ag-browser-hole-active="true"]),
html.ag-dynbg-active.ag-dynbg-light:not([data-ag-browser-hole-active="true"]) body:not(.browser-hole-ancestor) {
  background-color: var(--background, #fcfcfd);
}
html.ag-dynbg-active.browser-hole-ancestor,
html.ag-dynbg-active body.browser-hole-ancestor,
html.ag-dynbg-active .browser-hole-ancestor,
html.ag-dynbg-active[data-ag-browser-hole-active="true"],
html.ag-dynbg-active[data-ag-browser-hole-active="true"] body,
html.ag-dynbg-active [data-ag-browser-hole-anc="true"],
html.ag-dynbg-active [data-browser-hole]:not([data-browser-hole="false"]) {
  background-color: transparent !important;
  background-image: none !important;
}
html.ag-dynbg-active #${DYNAMIC_BG_CANVAS_ID},
html.ag-dynbg-active canvas[data-ag-dynamic-bg-fallback="2d"] {
  opacity: 1;
}
html.ag-dynbg-active [data-ag-dynbg-ancestor="true"] {
  background-color: transparent !important;
  background-image: none !important;
}
html.ag-dynbg-active [data-ag-dynbg-surface="true"],
html.ag-dynbg-active [data-ag-dynbg-stage-content="true"] [data-testid="autoscroll-viewport"],
html.ag-dynbg-active [data-ag-dynbg-stage-content="true"] [data-testid="message-list"] {
  background-color: transparent !important;
  background-image: none !important;
}
html.ag-dynbg-active [data-ag-dynbg-fade-mask="true"],
html.ag-dynbg-active [data-testid="conversation-view"] div.pointer-events-none.bottom-0[style*="linear-gradient"],
html.ag-dynbg-active [data-ag-dynbg-surface="true"] div.pointer-events-none.bottom-0[style*="linear-gradient"],
html.ag-dynbg-active [data-testid="conversation-view"] div.pointer-events-none[style*="linear-gradient"][style*="--background"],
html.ag-dynbg-active [data-ag-dynbg-surface="true"] div.pointer-events-none[style*="linear-gradient"][style*="--background"] {
  background-color: transparent !important;
  background-image: none !important;
  background: transparent !important;
  opacity: 0 !important;
}
html.ag-dynbg-active [data-ag-dynbg-stage-content="true"] {
  z-index: 1;
}
html.ag-dynbg-active [data-ag-dynbg-stage-static="true"] {
  position: relative;
}
html.ag-dynbg-active [data-ag-dynbg-sidebar-static="true"] {
  position: relative;
}
[data-ag-dynbg-chrome="right-sidebar"],
[data-ag-dynbg-chrome="topbar"],
[data-ag-dynbg-chrome="composer"] {
  transition: background-color 420ms ease;
}
[data-ag-dynbg-chrome="sidebar"] {
  transition: background-color 420ms ease;
}
[data-ag-dynbg-chrome="sidebar"]::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  border-radius: inherit;
  opacity: 0;
  transition: opacity 420ms ease;
}
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] {
  z-index: 1;
  background-color: transparent !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"]::before {
  opacity: 1;
  background-color: rgba(18, 18, 22, 0.20);
  backdrop-filter: blur(14px) saturate(1.22);
  -webkit-backdrop-filter: blur(14px) saturate(1.22);
}
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"],
html.ag-dynbg-active.ag-dynbg-scope-full [data-ag-dynbg-chrome="right-sidebar"] {
  background-color: transparent !important;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] .bg-sidebar:not([data-index]):not([data-testid="section-header"]):not([data-testid="pinned-section-header"]):not([data-testid="bottom-sticky-shelves"]),
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"] .bg-sidebar,
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"] [data-side-panel-body],
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"] .bg-background,
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"] .bg-card,
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"] .bg-popover,
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"] [class*="bg-[var(--"],
html.ag-dynbg-active.ag-dynbg-scope-full [data-ag-dynbg-chrome="right-sidebar"] [data-side-panel-body],
html.ag-dynbg-active.ag-dynbg-scope-full [data-ag-dynbg-chrome="right-sidebar"] .bg-background,
html.ag-dynbg-active.ag-dynbg-scope-full [data-ag-dynbg-chrome="right-sidebar"] .bg-sidebar,
html.ag-dynbg-active.ag-dynbg-scope-full [data-ag-dynbg-chrome="right-sidebar"] [class*="bg-[var(--"],
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="topbar"] [class*="shell-canvas"],
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar-inner"] {
  background-color: transparent !important;
}
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-list-sidebar"] {
  -webkit-mask-image: none !important;
  mask-image: none !important;
}
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-list-sidebar"] [data-index].bg-sidebar,
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-list-sidebar"] [data-testid="section-header"],
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-list-sidebar"] [data-testid="pinned-section-header"],
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="bottom-sticky-shelves"] {
  background-color: rgba(22, 23, 28, 0.95) !important;
  background-color: color-mix(in srgb, var(--sidebar, #18181b) 92%, rgba(22, 23, 28, 0.95)) !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"] [class*="bg-surface"],
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"] [class*="bg-muted"] {
  background-color: rgba(24, 24, 28, 0.34) !important;
}
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"] [class*="bg-surface"],
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"] [class*="bg-muted"] {
  background-color: rgba(255, 255, 255, 0.40) !important;
}
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="topbar"] {
  background-color: rgba(18, 18, 22, 0.18) !important;
  backdrop-filter: blur(12px) saturate(1.18);
  -webkit-backdrop-filter: blur(12px) saturate(1.18);
}
html.ag-dynbg-active.ag-dynbg-light [data-ag-dynbg-chrome="composer-outer"],
html.ag-dynbg-active.ag-dynbg-light [data-ag-has-csb="true"] {
  background-color: transparent !important;
  background-image: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  box-shadow: none !important;
}
html.ag-dynbg-active [data-ag-dynbg-chrome="composer"] {
  overflow: visible !important;
  background-clip: padding-box !important;
  contain: style;
}
html.ag-dynbg-active [data-ag-dynbg-chrome="composer"]:focus-within,
html.ag-dynbg-active [data-ag-dynbg-chrome="composer-outer"]:focus-within,
html.ag-dynbg-active .surface-composer:focus-within {
  z-index: 30;
}
html.ag-dynbg-active.ag-dynbg-light [data-ag-dynbg-chrome="composer"],
html.ag-dynbg-active.ag-dynbg-light .surface-composer-card:not([data-ag-dynbg-chrome="composer-outer"]):not([data-ag-has-csb="true"]),
html.ag-dynbg-active.ag-dynbg-light .surface-composer:not([data-ag-dynbg-chrome="composer-outer"]):not([data-ag-has-csb="true"]) {
  background-color: rgba(255, 255, 255, 0.84) !important;
  backdrop-filter: blur(8px) saturate(1.12) !important;
  -webkit-backdrop-filter: blur(8px) saturate(1.12) !important;
  overflow: visible !important;
  background-clip: padding-box !important;
}
html.ag-dynbg-active.ag-dynbg-light [data-ag-dynbg-chrome="composer"] > form[data-ag-dynbg-inner-clear="true"],
html.ag-dynbg-active.ag-dynbg-light [data-ag-dynbg-chrome="composer"] > div[data-ag-dynbg-inner-clear="true"]:not([data-mention-menu]):not([role="listbox"]):not([role="menu"]) {
  background-color: transparent !important;
  border-radius: inherit;
}
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] {
  background-color: transparent !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"]::before {
  opacity: 1;
  background-color: rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(14px) saturate(1.26);
  -webkit-backdrop-filter: blur(14px) saturate(1.26);
}
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-list-sidebar"] [data-index].bg-sidebar,
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-list-sidebar"] [data-testid="section-header"],
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-list-sidebar"] [data-testid="pinned-section-header"],
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="bottom-sticky-shelves"] {
  background-color: rgba(246, 249, 252, 0.96) !important;
  background-color: color-mix(in srgb, var(--sidebar, #f4f6f8) 92%, rgba(255, 255, 255, 0.96)) !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-full-immersive [data-ag-dynbg-chrome="right-sidebar"],
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-scope-full [data-ag-dynbg-chrome="right-sidebar"] {
  background-color: transparent !important;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-full-immersive [data-ag-dynbg-chrome="topbar"] {
  background-color: rgba(255, 255, 255, 0.20) !important;
  backdrop-filter: blur(12px) saturate(1.22);
  -webkit-backdrop-filter: blur(12px) saturate(1.22);
}
[data-ag-dynbg-glass] {
  transition: background-color 320ms ease, border-color 320ms ease, box-shadow 320ms ease;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-ag-dynbg-glass="chip"],
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="toggle-aux-sidebar"],
html.ag-dynbg-active.ag-dynbg-thinking [data-testid*="toggle-side-panel" i],
html.ag-dynbg-active.ag-dynbg-thinking [data-testid*="toggle-aux-pane" i],
html.ag-dynbg-active.ag-dynbg-thinking [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-row-sidebar"][aria-current="page"],
html.ag-dynbg-active.ag-dynbg-thinking [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-row-sidebar"][data-active="true"],
html.ag-dynbg-active.ag-dynbg-thinking [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-row-sidebar"][aria-selected="true"] {
  background-color: rgba(255, 255, 255, 0.09) !important;
  background-image: none !important;
  border-color: rgba(255, 255, 255, 0.14) !important;
  backdrop-filter: blur(14px) saturate(1.26) !important;
  -webkit-backdrop-filter: blur(14px) saturate(1.26) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08) !important;
}
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-ag-dynbg-glass="chip"],
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-testid="toggle-aux-sidebar"],
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-testid*="toggle-side-panel" i],
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-testid*="toggle-aux-pane" i],
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-row-sidebar"][aria-current="page"],
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-row-sidebar"][data-active="true"],
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-row-sidebar"][aria-selected="true"] {
  background-color: rgba(255, 255, 255, 0.44) !important;
  background-image: none !important;
  border-color: rgba(15, 23, 42, 0.09) !important;
  backdrop-filter: blur(14px) saturate(1.28) !important;
  -webkit-backdrop-filter: blur(14px) saturate(1.28) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65) !important;
}
html.ag-dynbg-active [data-ag-dynbg-glass="aux-toggle-wrap"],
html.ag-dynbg-active [data-ag-dynbg-wco-bar="true"],
html.ag-dynbg-active [data-testid="window-controls-reserve"],
html.ag-dynbg-active [data-testid="custom-window-controls"],
html.ag-dynbg-active [data-ag-top-ctrl-wrap="true"],
html.ag-dynbg-active [data-side-panel-strip] {
  background: transparent !important;
  background-color: transparent !important;
  background-image: none !important;
  border-color: transparent !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  transition: none !important;
}
html.ag-dynbg-active [data-ag-dynbg-wco-bar="true"] > div:not(:hover),
html.ag-dynbg-active [data-ag-dynbg-wco-bar="true"] button:not(:hover):not(:active),
html.ag-dynbg-active [data-ag-dynbg-wco-bar="true"] [role="button"]:not(:hover):not(:active),
html.ag-dynbg-active [data-testid="custom-window-controls"] button:not(:hover):not(:active):not(:focus-visible),
html.ag-dynbg-active [data-testid="custom-window-controls"] [role="button"]:not(:hover):not(:active):not(:focus-visible),
html.ag-dynbg-active [data-testid="toggle-maximize-pane"]:not(:hover):not(:active):not(:focus-visible),
html.ag-dynbg-active [data-testid="toggle-aux-sidebar"]:not(:hover):not(:active):not(:focus-visible) {
  background: transparent !important;
  background-color: transparent !important;
  background-image: none !important;
  border-color: transparent !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"] {
  --row-bg: transparent !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:hover,
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:focus-within {
  background-color: rgba(255, 255, 255, 0.11) !important;
  background-image: none !important;
  border-color: rgba(255, 255, 255, 0.16) !important;
  backdrop-filter: blur(14px) saturate(1.28) !important;
  -webkit-backdrop-filter: blur(14px) saturate(1.28) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.10), 0 1px 8px rgba(0, 0, 0, 0.12) !important;
}
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-testid="conversation-row-sidebar"]:hover,
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-testid="conversation-row-sidebar"]:focus-within {
  background-color: rgba(255, 255, 255, 0.52) !important;
  background-image: none !important;
  border-color: rgba(15, 23, 42, 0.10) !important;
  backdrop-filter: blur(14px) saturate(1.30) !important;
  -webkit-backdrop-filter: blur(14px) saturate(1.30) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.72), 0 1px 8px rgba(15, 23, 42, 0.06) !important;
}
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-row-sidebar"],
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-row-sidebar"]:hover,
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-row-sidebar"]:focus-within,
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-full-immersive [data-ag-dynbg-chrome="sidebar"] [data-testid="conversation-row-sidebar"][data-ag-dynbg-glass="chip"] {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"] .agy-row-actions,
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"] .agy-row-actions::before,
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"] .agy-row-actions::after,
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"][data-pinned="true"] .agy-row-actions,
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:hover .agy-row-actions,
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:focus-within .agy-row-actions,
html.ag-dynbg-active.ag-dynbg-full-immersive [data-testid="conversation-row-sidebar"] .agy-row-actions,
html.ag-dynbg-active.ag-dynbg-full-immersive [data-testid="conversation-row-sidebar"][data-pinned="true"] .agy-row-actions,
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"] [class*="bg-gradient-to-l"],
html.ag-dynbg-active.ag-dynbg-full-immersive [data-testid="conversation-row-sidebar"] [class*="bg-gradient-to-l"] {
  background: transparent !important;
  background-color: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
  -webkit-mask-image: none !important;
  mask-image: none !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"][data-pinned="true"]:not(:hover):not(:focus-within) .agy-row-actions,
html.ag-dynbg-active.ag-dynbg-full-immersive [data-testid="conversation-row-sidebar"][data-pinned="true"]:not(:hover):not(:focus-within) .agy-row-actions {
  opacity: 0 !important;
  pointer-events: none !important;
  padding-left: 0 !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:hover [data-ag-row-time="true"],
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:focus-within [data-ag-row-time="true"],
html.ag-dynbg-active.ag-dynbg-full-immersive [data-testid="conversation-row-sidebar"]:hover [data-ag-row-time="true"],
html.ag-dynbg-active.ag-dynbg-full-immersive [data-testid="conversation-row-sidebar"]:focus-within [data-ag-row-time="true"] {
  opacity: 0 !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:hover .agy-row-actions,
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:focus-within .agy-row-actions {
  opacity: 1 !important;
  visibility: visible !important;
  pointer-events: auto !important;
  z-index: 6 !important;
  color: rgba(248, 250, 252, 0.94) !important;
}
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-testid="conversation-row-sidebar"]:hover .agy-row-actions,
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-testid="conversation-row-sidebar"]:focus-within .agy-row-actions {
  color: rgba(15, 23, 42, 0.88) !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"] .agy-row-actions button {
  background-color: transparent !important;
  opacity: 1 !important;
  visibility: visible !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"] .agy-row-actions button:hover {
  background-color: rgba(255, 255, 255, 0.16) !important;
  backdrop-filter: blur(8px) !important;
  -webkit-backdrop-filter: blur(8px) !important;
}
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-testid="conversation-row-sidebar"] .agy-row-actions button:hover {
  background-color: rgba(15, 23, 42, 0.08) !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:hover [data-testid="conversation-title"],
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:hover span.truncate,
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:focus-within [data-testid="conversation-title"],
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"]:focus-within span.truncate {
  padding-right: 76px !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"][data-pinned="true"]:not(:hover):not(:focus-within) [data-testid="conversation-title"],
html.ag-dynbg-active.ag-dynbg-thinking [data-testid="conversation-row-sidebar"][data-pinned="true"]:not(:hover):not(:focus-within) span.truncate {
  padding-right: 22px !important;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-ag-dynbg-glass="chip-subtle"] {
  background-color: rgba(255, 255, 255, 0.07) !important;
  border-color: rgba(255, 255, 255, 0.12) !important;
  backdrop-filter: blur(12px) saturate(1.24) !important;
  -webkit-backdrop-filter: blur(12px) saturate(1.24) !important;
}
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-ag-dynbg-glass="chip-subtle"] {
  background-color: rgba(255, 255, 255, 0.38) !important;
  border-color: rgba(15, 23, 42, 0.08) !important;
  backdrop-filter: blur(12px) saturate(1.26) !important;
  -webkit-backdrop-filter: blur(12px) saturate(1.26) !important;
}
html.ag-dynbg-active [data-ag-dynbg-glass="bubble"] {
  contain: layout style;
}
html.ag-dynbg-active.ag-dynbg-thinking [data-ag-dynbg-glass="bubble"] {
  contain: layout style;
  background-color: rgba(28, 30, 38, 0.42) !important;
  border: 1px solid rgba(255, 255, 255, 0.12) !important;
  backdrop-filter: blur(18px) saturate(1.28) !important;
  -webkit-backdrop-filter: blur(18px) saturate(1.28) !important;
}
html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light [data-ag-dynbg-glass="bubble"] {
  contain: layout style;
  background-color: rgba(255, 255, 255, 0.50) !important;
  border: 1px solid rgba(15, 23, 42, 0.08) !important;
  backdrop-filter: blur(18px) saturate(1.28) !important;
  -webkit-backdrop-filter: blur(18px) saturate(1.28) !important;
}
html.ag-dynbg-active [data-ag-dynbg-header="true"] {
  background-color: transparent !important;
  border-bottom-color: rgba(255, 255, 255, 0.05) !important;
}
html.ag-dynbg-active.ag-dynbg-light [data-ag-dynbg-header="true"] {
  background-color: transparent !important;
  border-bottom-color: rgba(15, 23, 42, 0.06) !important;
}
html.ag-dynbg-active:not(.ag-dynbg-ambient-tint) [data-ag-dynbg-header="true"],
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-header="true"] {
  background-image: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html.ag-dynbg-active [data-ag-dynbg-header="true"] .bg-background:not(button):not([role="button"]):not(input):not([data-ag-dynbg-glass]),
html.ag-dynbg-active [data-ag-dynbg-header="true"] .bg-sidebar:not(button):not([role="button"]):not(input):not([data-ag-dynbg-glass]),
html.ag-dynbg-active [data-ag-dynbg-header="true"] .bg-muted:not(button):not([role="button"]):not(input):not([data-ag-dynbg-glass]),
html.ag-dynbg-active [data-ag-dynbg-header="true"] .bg-card:not(button):not([role="button"]):not(input):not([data-ag-dynbg-glass]),
html.ag-dynbg-active [data-ag-dynbg-header="true"] .bg-secondary:not(button):not([role="button"]):not(input):not([data-ag-dynbg-glass]),
html.ag-dynbg-active [data-ag-dynbg-header="true"] [class*="bg-surface"]:not(button):not([role="button"]):not(input):not([data-ag-dynbg-glass]),
html.ag-dynbg-active [data-ag-dynbg-header="true"] [class*="bg-[var(--"]:not(button):not([role="button"]):not(input):not([data-ag-dynbg-glass]),
html.ag-dynbg-active [data-ag-dynbg-header="true"] [class*="shell-canvas"]:not(button):not([role="button"]):not([data-ag-dynbg-glass]),
html.ag-dynbg-active [data-ag-dynbg-chrome="topbar"] [class*="@container/titlebar"] {
  background-color: transparent !important;
  background-image: none !important;
}
html.ag-dynbg-active.ag-dynbg-ambient-tint:not(.ag-dynbg-full-immersive) [data-ag-dynbg-header="true"] {
  background-color: transparent !important;
  background-image: linear-gradient(180deg, rgba(var(--ag-aurora-rgb, 44, 107, 255), calc(var(--ag-aurora-alpha, 0) * 0.11)) 0%, rgba(20, 20, 22, 0.16) 100%) !important;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-ambient-tint:not(.ag-dynbg-full-immersive) [data-ag-dynbg-header="true"] {
  background-color: transparent !important;
  background-image: linear-gradient(180deg, rgba(var(--ag-aurora-rgb, 66, 148, 255), calc(var(--ag-aurora-alpha, 0) * 0.13)) 0%, rgba(255, 255, 255, 0.30) 100%) !important;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}
html.ag-dynbg-active [data-ag-dynbg-glass="title-pill"] {
  background-color: rgba(255, 255, 255, 0.06) !important;
  background-image: none !important;
  border: 1px solid rgba(255, 255, 255, 0.10) !important;
  backdrop-filter: blur(12px) saturate(1.22) !important;
  -webkit-backdrop-filter: blur(12px) saturate(1.22) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06) !important;
}
html.ag-dynbg-active [data-ag-dynbg-glass="title-pill"]:hover,
html.ag-dynbg-active [data-ag-dynbg-glass="title-pill"]:focus-within {
  background-color: rgba(255, 255, 255, 0.10) !important;
  border-color: rgba(255, 255, 255, 0.16) !important;
}
html.ag-dynbg-active.ag-dynbg-light [data-ag-dynbg-glass="title-pill"] {
  background-color: rgba(255, 255, 255, 0.46) !important;
  background-image: none !important;
  border: 1px solid rgba(15, 23, 42, 0.08) !important;
  backdrop-filter: blur(12px) saturate(1.24) !important;
  -webkit-backdrop-filter: blur(12px) saturate(1.24) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65) !important;
}
html.ag-dynbg-active.ag-dynbg-light [data-ag-dynbg-glass="title-pill"]:hover,
html.ag-dynbg-active.ag-dynbg-light [data-ag-dynbg-glass="title-pill"]:focus-within {
  background-color: rgba(255, 255, 255, 0.60) !important;
  border-color: rgba(15, 23, 42, 0.12) !important;
}
html.ag-dynbg-active.ag-dynbg-full-immersive [data-ag-dynbg-chrome="topbar"] [data-ag-dynbg-glass="title-pill"] {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html.ag-dynbg-active.ag-dynbg-ambient-tint .surface-composer,
html.ag-dynbg-active.ag-dynbg-ambient-tint [data-testid="composer"] {
  border-color: rgba(var(--ag-aurora-rgb, 44, 107, 255), calc(0.14 + var(--ag-aurora-alpha, 0) * 0.22)) !important;
}
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-ambient-tint .surface-composer,
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-ambient-tint [data-testid="composer"] {
  border-color: rgba(var(--ag-aurora-rgb, 66, 148, 255), calc(0.14 + var(--ag-aurora-alpha, 0) * 0.24)) !important;
}
html.ag-dynbg-active [data-testid="user-message"],
html.ag-dynbg-active [data-testid="user-input-step"] {
  background-color: transparent !important;
  background-image: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html.ag-dynbg-active.ag-dynbg-translucent-bubbles [data-testid="user-message-bubble"],
html.ag-dynbg-active.ag-dynbg-translucent-bubbles .agy-user-bubble,
html.ag-dynbg-active.ag-dynbg-translucent-bubbles [data-bubble-side="user"]:not([data-testid="user-message"]),
html.ag-dynbg-active.ag-dynbg-translucent-bubbles [data-message-author-role="user"] > div:not([data-testid="user-message"]) {
  contain: layout style;
  background-color: rgba(28, 30, 38, 0.44) !important;
  backdrop-filter: blur(16px) saturate(1.26);
  -webkit-backdrop-filter: blur(16px) saturate(1.26);
}
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-translucent-bubbles [data-testid="user-message-bubble"],
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-translucent-bubbles .agy-user-bubble,
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-translucent-bubbles [data-bubble-side="user"]:not([data-testid="user-message"]),
html.ag-dynbg-active.ag-dynbg-light.ag-dynbg-translucent-bubbles [data-message-author-role="user"] > div:not([data-testid="user-message"]) {
  contain: layout style;
  background-color: rgba(255, 255, 255, 0.50) !important;
  backdrop-filter: blur(16px) saturate(1.26);
  -webkit-backdrop-filter: blur(16px) saturate(1.26);
}
html.ag-dynbg-light [data-ag-dynbg-color-logo="true"] .ag-dynbg-logo-aura {
  opacity: 0.34;
}
html.ag-dynbg-light [data-ag-dynbg-color-logo="true"] .ag-dynbg-logo-svg {
  filter: drop-shadow(0 8px 18px rgba(38, 132, 255, 0.18));
}
html.ag-dynbg-active [data-ag-dynbg-welcome-dim="true"] {
  opacity: 0.34 !important;
  transform: scale(0.97) translateY(-4px);
  transition: opacity 360ms ease, transform 360ms cubic-bezier(0.22, 1, 0.36, 1);
}
[data-ag-dynbg-color-logo="true"] {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  flex-shrink: 0;
  transition: transform 360ms cubic-bezier(0.22, 1, 0.36, 1), filter 380ms ease;
}
[data-ag-dynbg-color-logo="true"] .ag-dynbg-logo-aura {
  position: absolute;
  inset: -14px;
  border-radius: 50%;
  background: radial-gradient(
    circle at 50% 42%,
    rgba(234, 67, 53, 0.24) 0%,
    rgba(251, 188, 5, 0.16) 28%,
    rgba(52, 168, 83, 0.14) 52%,
    rgba(43, 130, 255, 0.24) 72%,
    transparent 100%
  );
  filter: blur(18px);
  opacity: 0.55;
  pointer-events: none;
  animation: none;
}
[data-ag-dynbg-color-logo="true"].is-intro-bloom {
  animation: agDynbgLogoIntroBloom 1.25s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
[data-ag-dynbg-color-logo="true"].is-intro-bloom .ag-dynbg-logo-aura {
  animation: agDynbgLogoAuraPulse 1.25s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
html.ag-page-hidden [data-ag-dynbg-color-logo="true"],
html.ag-page-hidden [data-ag-dynbg-color-logo="true"] .ag-dynbg-logo-aura,
html[data-ag-idle-sleep="true"] [data-ag-dynbg-color-logo="true"],
html[data-ag-idle-sleep="true"] [data-ag-dynbg-color-logo="true"] .ag-dynbg-logo-aura {
  animation: none !important;
}
[data-ag-dynbg-color-logo="true"] .ag-dynbg-logo-svg {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  filter: drop-shadow(0 8px 22px rgba(38, 132, 255, 0.22));
}
@keyframes agDynbgLogoIntroBloom {
  0% { transform: scale(0.92); filter: brightness(0.92); }
  45% { transform: scale(1.03); filter: brightness(1.08); }
  100% { transform: scale(1); filter: brightness(1); }
}
@keyframes agDynbgLogoAuraPulse {
  0% { opacity: 0.18; transform: scale(0.84); }
  42% { opacity: 0.92; transform: scale(1.16); }
  100% { opacity: 0.55; transform: scale(1); }
}
@keyframes agDynbgLogoIdleBreath {
  0%, 100% { opacity: 0.48; transform: scale(0.98); }
  50% { opacity: 0.68; transform: scale(1.05); }
}
@media (prefers-reduced-motion: reduce) {
  [data-ag-dynbg-color-logo="true"],
  [data-ag-dynbg-color-logo="true"] .ag-dynbg-logo-aura {
    animation: none !important;
  }
}
html[data-ag-thinking-active="true"] [data-ag-dynbg-glass="chip"]:not([role="dialog"]):not([aria-modal="true"]),
html[data-ag-thinking-active="true"] [data-ag-dynbg-glass="chip-subtle"]:not([role="dialog"]):not([aria-modal="true"]),
html[data-ag-thinking-active="true"] [data-ag-dynbg-glass="title-pill"]:not([role="dialog"]):not([aria-modal="true"]) {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  background-color: rgba(28, 30, 38, 0.92) !important;
}
html[data-ag-thinking-active="true"].ag-dynbg-light [data-ag-dynbg-glass="chip"]:not([role="dialog"]):not([aria-modal="true"]),
html[data-ag-thinking-active="true"].ag-dynbg-light [data-ag-dynbg-glass="chip-subtle"]:not([role="dialog"]):not([aria-modal="true"]),
html[data-ag-thinking-active="true"].ag-dynbg-light [data-ag-dynbg-glass="title-pill"]:not([role="dialog"]):not([aria-modal="true"]) {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  background-color: rgba(248, 250, 252, 0.94) !important;
}
html.ag-dynbg-active[data-ag-thinking-active="true"] [data-ag-dynbg-glass="bubble"],
html.ag-dynbg-active[data-ag-thinking-active="true"].ag-dynbg-thinking [data-ag-dynbg-glass="bubble"],
html.ag-dynbg-active[data-ag-thinking-active="true"].ag-dynbg-translucent-bubbles [data-testid="user-message-bubble"],
html.ag-dynbg-active[data-ag-thinking-active="true"].ag-dynbg-translucent-bubbles .agy-user-bubble,
html.ag-dynbg-active[data-ag-thinking-active="true"].ag-dynbg-translucent-bubbles [data-bubble-side="user"]:not([data-testid="user-message"]),
html.ag-dynbg-active[data-ag-thinking-active="true"].ag-dynbg-translucent-bubbles [data-message-author-role="user"] > div:not([data-testid="user-message"]) {
  backdrop-filter: blur(9px) saturate(1.18) !important;
  -webkit-backdrop-filter: blur(9px) saturate(1.18) !important;
}
html.ag-dynbg-active[data-ag-typing-burst="true"] [data-ag-dynbg-glass="bubble"],
html.ag-dynbg-active[data-ag-typing-burst="true"].ag-dynbg-thinking [data-ag-dynbg-glass="bubble"],
html.ag-dynbg-active[data-ag-typing-burst="true"].ag-dynbg-translucent-bubbles [data-testid="user-message-bubble"],
html.ag-dynbg-active[data-ag-typing-burst="true"].ag-dynbg-translucent-bubbles .agy-user-bubble,
html.ag-dynbg-active[data-ag-typing-burst="true"].ag-dynbg-translucent-bubbles [data-bubble-side="user"]:not([data-testid="user-message"]),
html.ag-dynbg-active[data-ag-typing-burst="true"].ag-dynbg-translucent-bubbles [data-message-author-role="user"] > div:not([data-testid="user-message"]),
html.ag-dynbg-active[data-ag-typing-burst="true"] [data-ag-dynbg-glass="chip"]:not([role="dialog"]):not([aria-modal="true"]),
html.ag-dynbg-active[data-ag-typing-burst="true"] [data-ag-dynbg-glass="chip-subtle"]:not([role="dialog"]):not([aria-modal="true"]),
html.ag-dynbg-active[data-ag-typing-burst="true"] [data-ag-dynbg-glass="title-pill"]:not([role="dialog"]):not([aria-modal="true"]) {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  background-color: rgba(24, 27, 36, 0.86) !important;
}
html.ag-dynbg-active.ag-dynbg-light[data-ag-typing-burst="true"] [data-ag-dynbg-glass="bubble"],
html.ag-dynbg-active.ag-dynbg-light[data-ag-typing-burst="true"].ag-dynbg-thinking [data-ag-dynbg-glass="bubble"],
html.ag-dynbg-active.ag-dynbg-light[data-ag-typing-burst="true"].ag-dynbg-translucent-bubbles [data-testid="user-message-bubble"],
html.ag-dynbg-active.ag-dynbg-light[data-ag-typing-burst="true"].ag-dynbg-translucent-bubbles .agy-user-bubble,
html.ag-dynbg-active.ag-dynbg-light[data-ag-typing-burst="true"].ag-dynbg-translucent-bubbles [data-bubble-side="user"]:not([data-testid="user-message"]),
html.ag-dynbg-active.ag-dynbg-light[data-ag-typing-burst="true"].ag-dynbg-translucent-bubbles [data-message-author-role="user"] > div:not([data-testid="user-message"]),
html.ag-dynbg-active.ag-dynbg-light[data-ag-typing-burst="true"] [data-ag-dynbg-glass="chip"]:not([role="dialog"]):not([aria-modal="true"]),
html.ag-dynbg-active.ag-dynbg-light[data-ag-typing-burst="true"] [data-ag-dynbg-glass="chip-subtle"]:not([role="dialog"]):not([aria-modal="true"]),
html.ag-dynbg-active.ag-dynbg-light[data-ag-typing-burst="true"] [data-ag-dynbg-glass="title-pill"]:not([role="dialog"]):not([aria-modal="true"]) {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  background-color: rgba(250, 252, 255, 0.90) !important;
}
`;
  }

  function safeRect(node) {
    try {
      if (!node || typeof node.getBoundingClientRect !== 'function') return null;
      const r = node.getBoundingClientRect();
      if (!r || !Number.isFinite(r.width) || !Number.isFinite(r.height)) return null;
      return r;
    } catch {
      return null;
    }
  }

  const MESSAGE_SUBTREE_TESTIDS = new Set([
    'message-list',
    'autoscroll-viewport',
    'agent-response',
    'assistant-message',
    'cascade-message'
  ]);

  const SURFACE_PRUNE_TESTIDS = new Set([
    'message-list',
    'autoscroll-viewport',
    'agent-response',
    'assistant-message',
    'cascade-message',
    'composer',
    'user-message-bubble'
  ]);

  const SURFACE_PRUNE_ROLES = new Set([
    'dialog',
    'menu',
    'listbox'
  ]);

  const STAGE_COMPOSER_SELECTOR = '#antigravity\\.agentSidePanelInputBox, .surface-composer, [data-testid="composer"], [data-testid="agent-input-box"]';
  const STAGE_EXPLICIT_VIEW_SELECTORS = [
    '[data-testid="conversation-view"]',
    '[data-ag-pane-root]',
    '[data-pane-id]',
    '.agy-home',
    'main',
    '#chat-stage'
  ];
  const STAGE_TOKEN_ATTRS = [
    'data-pane-id',
    'data-ag-pane-root',
    'data-cascade-id',
    'data-conversation-id',
    'data-session-id',
    'data-tab-id',
    'id'
  ];

  function isMessageSubtreeContainer(node) {
    if (!node) return false;
    if (typeof node.getAttribute === 'function') {
      const tid = String(node.getAttribute('data-testid') || '').trim().toLowerCase();
      if (tid && MESSAGE_SUBTREE_TESTIDS.has(tid)) return true;
    }
    if (node.classList?.contains?.('markdown-body')) return true;
    const cls = String(node.className || '');
    if (cls && /\bmarkdown-body\b/.test(cls)) return true;
    return false;
  }

  function isInsideMessageSubtree(node, stopAt) {
    let cur = node;
    let guard = 0;
    while (cur && cur !== stopAt && guard < 48) {
      if (isMessageSubtreeContainer(cur)) return true;
      cur = cur.parentElement;
      guard += 1;
    }
    return false;
  }

  function isSurfaceScanPrunedSubtree(node) {
    if (!node) return true;
    if (isMessageSubtreeContainer(node)) return true;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'PRE' || tag === 'CODE' || tag === 'SVG' || tag === 'CANVAS' || tag === 'STYLE' || tag === 'SCRIPT') {
      return true;
    }
    const id = String(node.id || '');
    if (id === 'ag-context-meter' || id === 'antigravity.agentSidePanelInputBox') return true;
    if (typeof node.getAttribute === 'function') {
      const tid = String(node.getAttribute('data-testid') || '').trim().toLowerCase();
      if (tid && SURFACE_PRUNE_TESTIDS.has(tid)) return true;
      const role = String(node.getAttribute('role') || '').trim().toLowerCase();
      if (role && SURFACE_PRUNE_ROLES.has(role)) return true;
      if (node.hasAttribute?.('data-aux-pane-focus-scope') || node.hasAttribute?.('data-side-panel-focus-scope')) {
        return true;
      }
    }
    if (
      node.classList?.contains?.('surface-composer')
      || node.classList?.contains?.('surface-composer-card')
      || node.classList?.contains?.('settings-modal-container')
      || node.classList?.contains?.('agy-user-bubble')
    ) {
      return true;
    }
    return false;
  }

  function resolveStageWindowRef(doc, win) {
    if (win) return win;
    if (doc?.defaultView) return doc.defaultView;
    return typeof window !== 'undefined' ? window : null;
  }

  function normalizeFocusToken(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';
    try {
      return decodeURIComponent(text).trim();
    } catch {
      return text;
    }
  }

  function extractFocusedLocationInfo(doc, win) {
    const targetWin = resolveStageWindowRef(doc, win);
    const searchCandidates = [];
    const pathCandidates = [];
    const loc = targetWin?.location || doc?.location || null;
    if (loc) {
      if (typeof loc.search === 'string' && loc.search) searchCandidates.push(loc.search);
      if (typeof loc.hash === 'string' && loc.hash) {
        const qIdx = loc.hash.indexOf('?');
        if (qIdx >= 0) searchCandidates.push(loc.hash.slice(qIdx));
        pathCandidates.push(loc.hash);
      }
      if (typeof loc.pathname === 'string' && loc.pathname) pathCandidates.push(loc.pathname);
      if (typeof loc.href === 'string' && loc.href) {
        const qIdx = loc.href.indexOf('?');
        if (qIdx >= 0) searchCandidates.push(loc.href.slice(qIdx));
        pathCandidates.push(loc.href);
      }
    }
    if (typeof doc?.URL === 'string' && doc.URL) {
      const qIdx = doc.URL.indexOf('?');
      if (qIdx >= 0) searchCandidates.push(doc.URL.slice(qIdx));
      pathCandidates.push(doc.URL);
    }

    let focusedToken = '';
    for (const rawSearch of searchCandidates) {
      if (!rawSearch) continue;
      const cleaned = rawSearch.split('#')[0];
      try {
        const sp = new URLSearchParams(cleaned.startsWith('?') ? cleaned.slice(1) : cleaned);
        const val = normalizeFocusToken(sp.get('focused'));
        if (val) {
          focusedToken = val;
          break;
        }
      } catch {
        const m = cleaned.match(/(?:^|[?&])focused=([^&#]+)/);
        if (m && m[1]) {
          focusedToken = normalizeFocusToken(m[1]);
          break;
        }
      }
    }

    let slots = [];
    for (const rawPath of pathCandidates) {
      const m = String(rawPath || '').match(/\/c\/([^/?#]+)/i);
      if (m && m[1]) {
        const seg = normalizeFocusToken(m[1]);
        if (seg.includes('+')) {
          slots = seg.split('+').map(normalizeFocusToken).filter(Boolean);
        } else if (seg) {
          slots = [seg];
        }
        if (slots.length > 0) break;
      }
    }
    const focusedIndex = focusedToken && slots.length > 1 ? slots.indexOf(focusedToken) : -1;
    return { focusedToken, slots, focusedIndex };
  }

  function resolveDeepActiveElement(doc) {
    let cur = doc?.activeElement || null;
    let depth = 0;
    while (cur && cur.shadowRoot && cur.shadowRoot.activeElement && depth < 12) {
      cur = cur.shadowRoot.activeElement;
      depth += 1;
    }
    return cur;
  }

  function elementContainsTarget(ancestor, target) {
    if (!ancestor || !target) return false;
    if (ancestor === target) return true;
    if (typeof ancestor.contains === 'function') {
      try {
        if (ancestor.contains(target)) return true;
      } catch { }
    }
    let cur = target.parentElement;
    let guard = 0;
    while (cur && guard < 48) {
      if (cur === ancestor) return true;
      cur = cur.parentElement;
      guard += 1;
    }
    return false;
  }

  function isElementVisibleForStage(el, win, minWidth, minHeight) {
    if (!el || el.hidden === true) return false;
    if (typeof el.getAttribute === 'function' && el.getAttribute('aria-hidden') === 'true') return false;
    const inlineDisplay = String(el.style?.display || '').trim().toLowerCase();
    if (inlineDisplay === 'none') return false;
    const inlineVis = String(el.style?.visibility || '').trim().toLowerCase();
    if (inlineVis === 'hidden') return false;
    if (typeof win?.getComputedStyle === 'function') {
      try {
        const cs = win.getComputedStyle(el);
        if (cs) {
          if (cs.display === 'none' || cs.visibility === 'hidden') return false;
          if (cs.opacity !== undefined && cs.opacity !== '' && Number.parseFloat(String(cs.opacity)) <= 0.01) return false;
        }
      } catch { }
    }
    const r = safeRect(el);
    if (!r) return true;
    return r.width >= minWidth && r.height >= minHeight;
  }

  function hasExplicitFocusedAttr(node) {
    if (!node || typeof node.getAttribute !== 'function') return false;
    if (node.closest?.('[data-ag-ws-owned="true"]')) return false;
    return (
      node.getAttribute('data-focused') === 'true'
      || node.getAttribute('data-pane-active') === 'true'
      || node.getAttribute('data-active-pane') === 'true'
    );
  }

  function nodeMatchesFocusedToken(node, focusedToken) {
    if (!node || !focusedToken) return false;
    if (typeof node.getAttribute === 'function') {
      for (const attr of STAGE_TOKEN_ATTRS) {
        const val = normalizeFocusToken(node.getAttribute(attr));
        if (val && val === focusedToken) return true;
      }
    }
    if (focusedToken === '_new' && node.classList?.contains?.('agy-home')) return true;
    return false;
  }

  function isExcludedHostNode(node) {
    if (!node || typeof node.closest !== 'function') return false;
    try {
      return Boolean(node.closest(
        '#ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-csb-float-host, #ag-context-meter-modal-host, ' +
        '[role="dialog"], .settings-modal-container, [role="navigation"], [data-testid="sidebar"], ' +
        '[data-side-panel-focus-scope], [data-aux-pane-focus-scope], [data-ag-ws-owned="true"], ' +
        '[data-om-aux-stage], header, nav'
      ));
    } catch {
      return false;
    }
  }

  function containsRightPaneContainer(el) {
    if (!el) return false;
    try {
      if (el.getAttribute?.('data-testid') === 'aux-pane-split') return true;
      if (typeof el.querySelector === 'function') {
        return Boolean(el.querySelector(
          '[data-aux-pane-focus-scope], [data-side-panel-focus-scope], [data-om-aux-stage], #ag-context-meter'
        ));
      }
    } catch { }
    return false;
  }

  const FORK_BANNER_TEXT_RE = /(?:分支自|Forked\s+from|Branched\s+from|派生自|來自會話|来自会话)/i;
  const FORK_BANNER_ATTR_RE = /(?:fork|branch|sub-?header|session-?banner|thread-?banner|parent-?conv)/i;

  function isVisibleBrowserHoleNode(hole, win) {
    if (!hole || hole.hidden || hole.getAttribute?.('aria-hidden') === 'true') return null;
    try {
      if (typeof win?.getComputedStyle === 'function') {
        const cs = win.getComputedStyle(hole);
        if (cs) {
          if (cs.display === 'none' || cs.visibility === 'hidden') return null;
          if (cs.opacity !== undefined && cs.opacity !== '' && Number.parseFloat(String(cs.opacity)) <= 0.01) return null;
        }
      }
    } catch { }
    const hr = safeRect(hole);
    if (!hr || hr.width < 40 || hr.height < 40) return null;
    return hr;
  }

  function hasRealVisibleBrowserHole(doc, win) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return false;
    try {
      const holes = doc.querySelectorAll('[data-browser-hole]:not([data-browser-hole="false"])') || [];
      for (const hole of holes) {
        if (isVisibleBrowserHoleNode(hole, win)) return true;
      }
      const ancestors = doc.querySelectorAll('.browser-hole-ancestor') || [];
      for (const anc of ancestors) {
        if (!anc || anc.hidden || anc.getAttribute?.('aria-hidden') === 'true') continue;
        return true;
      }
    } catch { }
    return false;
  }

  function containsStageConversationContent(el) {
    if (!el || typeof el.querySelector !== 'function') return false;
    try {
      return Boolean(el.querySelector(
        '[data-turn-index], [data-bubble-side], [data-message-author-role], '
        + '[data-testid="user-message"], [data-testid="user-input-step"], [data-testid="user-message-bubble"], '
        + '[data-testid="assistant-message"], [data-testid="agent-response"], '
        + '.surface-composer, [data-testid="composer"], #antigravity\\.agentSidePanelInputBox'
      ));
    } catch {
      return false;
    }
  }

  function isForkBannerLikeElement(el, stageEl) {
    if (!el || el === stageEl) return false;
    if (stageEl && typeof el.contains === 'function' && el.contains(stageEl)) return false;
    if (containsStageConversationContent(el)) return false;
    const cls = String(el.className || '');
    const tid = String(el.getAttribute?.('data-testid') || '').toLowerCase();
    const aria = String(el.getAttribute?.('aria-label') || '');
    if (FORK_BANNER_ATTR_RE.test(tid) || FORK_BANNER_ATTR_RE.test(cls) || FORK_BANNER_TEXT_RE.test(aria)) {
      const r = safeRect(el);
      return !r || (r.height >= 14 && r.height <= 72 && r.width >= 120);
    }
    const rawTxt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
    if (rawTxt.length > 0 && rawTxt.length <= 240 && FORK_BANNER_TEXT_RE.test(rawTxt)) {
      const r = safeRect(el);
      return !r || (r.height >= 14 && r.height <= 72 && r.width >= 120);
    }
    return false;
  }

  function findStageAssociatedHeaders(doc, stageEl) {
    const headers = [];
    const wrappers = [];
    if (!doc) return { headers, wrappers };
    const seenH = new Set();
    const seenW = new Set();
    const stageRect = safeRect(stageEl);

    const isVerticalSidebarShell = (node) => {
      if (!node || !node.classList?.contains?.('bg-sidebar')) return false;
      if (node.matches?.('[role="navigation"], [data-testid="sidebar"], aside')) return true;
      if (node.querySelector?.('[role="navigation"], [data-testid="sidebar"], [data-testid="conversation-row-sidebar"]')) return true;
      const nr = safeRect(node);
      if (!nr) return false;
      if (nr.height > 120) return true;
      if (stageRect && nr.left + nr.width <= stageRect.left + 8) return true;
      return false;
    };

    const isExcludedForMainHeader = (el) => {
      if (!el || el === doc.body || el === doc.documentElement) return true;
      if (el.closest?.(
        '#ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-csb-float-host, #ag-context-meter-modal-host, '
        + '[role="dialog"], .settings-modal-container, [role="navigation"], [data-testid="sidebar"], aside, '
        + '[data-side-panel-focus-scope], [data-aux-pane-focus-scope], [data-om-aux-stage], [data-side-panel-body], [data-browser-hole]'
      )) {
        return true;
      }
      let cur = el;
      let sbHops = 0;
      while (cur && sbHops < 6 && cur !== doc.body && cur !== doc.documentElement) {
        if (isVerticalSidebarShell(cur)) return true;
        cur = cur.parentElement;
        sbHops += 1;
      }
      if (isInsideMessageSubtree(el, stageEl)) return true;
      if (containsRightPaneContainer(el)) return true;
      return false;
    };

    const isHorizontallyAlignedWithStage = (r) => {
      if (!r || !stageRect || stageRect.width < 120) return true;
      if (r.width < Math.max(120, stageRect.width * 0.45)) return false;
      const overlapLeft = Math.max(r.left, stageRect.left);
      const overlapRight = Math.min(r.left + r.width, stageRect.left + stageRect.width);
      const horizOverlap = overlapRight - overlapLeft;
      return horizOverlap >= Math.min(r.width, stageRect.width) * 0.45
        || Math.abs(r.left - stageRect.left) <= 48;
    };

    const isExplicitHeaderEl = (el) => {
      if (!el) return false;
      const cls = String(el.className || '');
      const tid = String(el.getAttribute?.('data-testid') || '').toLowerCase();
      const tag = String(el.tagName || '').toUpperCase();
      return cls.includes('@container/titlebar')
        || cls.includes('conv-header')
        || cls.includes('ws-header')
        || tid === 'conversation-header'
        || tid === 'titlebar'
        || tag === 'HEADER'
        || Boolean(el.querySelector?.('[class*="@container/titlebar"], [data-testid="conversation-header"], [data-testid="pane-titlebar-toolbar"]'));
    };

    const pushWrapper = (el) => {
      if (!el || seenW.has(el) || el === stageEl || isExcludedForMainHeader(el)) return;
      if (stageEl && typeof el.contains === 'function' && el.contains(stageEl)) return;
      if (containsStageConversationContent(el)) return;
      const pr = safeRect(el);
      if (pr && (pr.height > 160 || pr.height < 14 || pr.width < 120)) return;
      seenW.add(el);
      wrappers.push(el);
    };

    const pushHeader = (el, opts = {}) => {
      if (!el || seenH.has(el) || el === stageEl || isExcludedForMainHeader(el)) return;
      if (stageEl && typeof el.contains === 'function' && el.contains(stageEl)) return;
      if (containsStageConversationContent(el)) return;
      const r = safeRect(el);
      if (r) {
        if (r.height < 14 || r.height > 96 || r.width < 120) return;
        if (opts.requireStageAlign && !isHorizontallyAlignedWithStage(r)) return;
      }
      seenH.add(el);
      headers.push(el);
      let p = el.parentElement;
      let hops = 0;
      while (p && hops < 3 && p !== doc.body && p !== doc.documentElement && p !== stageEl) {
        if (isExcludedForMainHeader(p)) break;
        if (stageEl && typeof p.contains === 'function' && p.contains(stageEl)) break;
        if (containsStageConversationContent(p)) break;
        const pr = safeRect(p);
        if (pr && (pr.height > 160 || pr.height < 14)) break;
        pushWrapper(p);
        p = p.parentElement;
        hops += 1;
      }
    };

    const isStageTopStrip = (el, currentStackTop) => {
      if (!el || el === stageEl || isExcludedForMainHeader(el)) return false;
      if (stageEl && typeof el.contains === 'function' && el.contains(stageEl)) return false;
      if (containsStageConversationContent(el)) return false;
      const r = safeRect(el);
      if (!r || !stageRect || stageRect.width < 120) return false;
      if (r.height < 14 || r.height > 72) return false;
      if (!isHorizontallyAlignedWithStage(r)) return false;
      if (r.top < -2 || r.top > stageRect.top + 8) return false;
      if ((stageRect.top - r.top) > 160) return false;
      const gapToStack = currentStackTop - (r.top + r.height);
      return gapToStack <= 36 && r.top < currentStackTop + 8;
    };

    try {
      let sharedStackTop = stageRect ? stageRect.top : Infinity;

      const collectSiblingChainAbove = (anchorEl, maxSteps = 8) => {
        if (!anchorEl) return;
        let prev = anchorEl.previousElementSibling;
        let guard = 0;
        while (prev && guard < maxSteps) {
          if (!isExcludedForMainHeader(prev) && !containsStageConversationContent(prev)) {
            const pr = safeRect(prev);
            const explicitHdr = isExplicitHeaderEl(prev);
            const forkLike = isForkBannerLikeElement(prev, stageEl);
            const topStrip = isStageTopStrip(prev, sharedStackTop);

            if (explicitHdr || forkLike || topStrip) {
              const innerTitlebar = prev.querySelector?.('[class*="@container/titlebar"], [data-testid="conversation-header"]');
              if (innerTitlebar && innerTitlebar !== prev) pushHeader(innerTitlebar);
              if (pr && pr.height > 72 && pr.height <= 160 && prev.children && prev.children.length > 1) {
                let pushedChild = false;
                for (const ch of Array.from(prev.children)) {
                  const cr = safeRect(ch);
                  if (
                    isExplicitHeaderEl(ch)
                    || isForkBannerLikeElement(ch, stageEl)
                    || (cr && cr.height >= 14 && cr.height <= 72 && isHorizontallyAlignedWithStage(cr))
                  ) {
                    pushHeader(ch);
                    pushedChild = true;
                  }
                }
                if (pushedChild) {
                  pushWrapper(prev);
                } else {
                  pushHeader(prev);
                }
              } else {
                pushHeader(prev);
              }
              if (pr && pr.top >= -2) {
                sharedStackTop = Math.min(sharedStackTop, Math.max(0, pr.top));
              }
            } else if (
              pr
              && stageRect
              && pr.height > 72
              && pr.height <= 160
              && pr.top >= -2
              && (stageRect.top - pr.top) <= 160
              && (sharedStackTop - (pr.top + pr.height)) <= 36
              && isHorizontallyAlignedWithStage(pr)
              && prev.children
              && prev.children.length > 0
            ) {
              let matchedAnyChild = false;
              for (const ch of Array.from(prev.children)) {
                const cr = safeRect(ch);
                if (
                  isExplicitHeaderEl(ch)
                  || isForkBannerLikeElement(ch, stageEl)
                  || (cr && cr.height >= 14 && cr.height <= 72 && isHorizontallyAlignedWithStage(cr))
                ) {
                  pushHeader(ch);
                  matchedAnyChild = true;
                }
              }
              if (matchedAnyChild) {
                pushWrapper(prev);
                sharedStackTop = Math.min(sharedStackTop, Math.max(0, pr.top));
              }
            }
          }
          prev = prev.previousElementSibling;
          guard += 1;
        }
      };

      if (stageEl) {
        const inner = stageEl.querySelectorAll?.('[class*="@container/titlebar"], [data-testid="conversation-header"], .conv-header, .ws-header, header') || [];
        for (const h of inner) pushHeader(h);

        if (stageEl.children && stageEl.children.length > 0) {
          const maxInnerInspect = Math.min(stageEl.children.length, 4);
          for (let idx = 0; idx < maxInnerInspect; idx += 1) {
            const ch = stageEl.children[idx];
            if (!ch || isExcludedForMainHeader(ch)) continue;
            const cr = safeRect(ch);
            if (stageRect && cr && cr.top > stageRect.top + 88) continue;
            if (isForkBannerLikeElement(ch, stageEl)) {
              pushHeader(ch);
            }
          }
        }

        collectSiblingChainAbove(stageEl, 8);

        let anc = stageEl.parentElement;
        let ancHops = 0;
        while (anc && ancHops < 3 && anc !== doc.body && anc !== doc.documentElement) {
          const ancCls = String(anc.className || '');
          if (
            ancCls.includes('agy-shell')
            || ancCls.includes('agy-inset-shell')
            || containsRightPaneContainer(anc)
            || Boolean(anc.querySelector?.('[role="navigation"]'))
          ) {
            break;
          }
          if (ancHops === 0) {
            const siblingHdrs = anc.querySelectorAll?.('[class*="@container/titlebar"], [data-testid="conversation-header"], .conv-header') || [];
            for (const sh of siblingHdrs) pushHeader(sh, { requireStageAlign: true });
          }
          collectSiblingChainAbove(anc, 6);
          anc = anc.parentElement;
          ancHops += 1;
        }
      }

      if (typeof doc.querySelectorAll === 'function') {
        const globalPaneHeaders = doc.querySelectorAll('[class*="@container/titlebar"], [data-testid="conversation-header"], .conv-header') || [];
        for (const gh of globalPaneHeaders) pushHeader(gh, { requireStageAlign: true });
      }
    } catch { }

    return { headers, wrappers };
  }

  function hasAssociatedForkBanner(doc, stageEl) {
    if (!doc) return false;
    try {
      const assoc = findStageAssociatedHeaders(doc, stageEl);
      for (const h of assoc.headers) {
        if (isForkBannerLikeElement(h, stageEl)) return true;
      }
      for (const w of assoc.wrappers) {
        if (isForkBannerLikeElement(w, stageEl)) return true;
      }
    } catch { }
    return false;
  }

  function resolveChatStageElement(doc, getMainStageEl, win) {
    if (!doc) return null;
    const targetWin = resolveStageWindowRef(doc, win);
    const isUsableStage = (el) => {
      if (!el || el === doc.body || el === doc.documentElement) return false;
      if (isExcludedHostNode(el)) return false;
      const cls = String(el.className || '');
      if (cls.includes('agy-shell') || cls.includes('agy-inset-shell')) return false;
      if (typeof el.querySelector === 'function' && el.querySelector('[role="navigation"]')) return false;
      if (containsRightPaneContainer(el)) return false;
      return isElementVisibleForStage(el, targetWin, 200, 160);
    };

    if (typeof getMainStageEl === 'function') {
      try {
        const custom = getMainStageEl();
        if (isUsableStage(custom)) return custom;
      } catch { }
    }
    if (typeof doc.querySelector !== 'function') return null;

    const queryAllSafe = (sel) => {
      try {
        if (typeof doc.querySelectorAll === 'function') {
          return Array.from(doc.querySelectorAll(sel) || []).filter(Boolean);
        }
        const one = doc.querySelector(sel);
        return one ? [one] : [];
      } catch {
        return [];
      }
    };

    const rawComposers = queryAllSafe(STAGE_COMPOSER_SELECTOR).filter((comp) => (
      comp
      && !isExcludedHostNode(comp)
      && isElementVisibleForStage(comp, targetWin, 1, 1)
    ));
    const distinctComposers = rawComposers.filter((comp) => (
      !rawComposers.some((other) => other !== comp && elementContainsTarget(comp, other))
    ));

    const explicitViewPool = [];
    for (const sel of STAGE_EXPLICIT_VIEW_SELECTORS) {
      for (const el of queryAllSafe(sel)) {
        if (!explicitViewPool.includes(el) && isUsableStage(el)) {
          explicitViewPool.push(el);
        }
      }
    }
    const leafExplicitViews = explicitViewPool.filter((view) => (
      !explicitViewPool.some((other) => other !== view && elementContainsTarget(view, other))
    ));

    const containsMultiplePanes = (el) => {
      if (!el) return false;
      if (distinctComposers.length > 1) {
        let compHits = 0;
        for (const c of distinctComposers) {
          if (elementContainsTarget(el, c)) {
            compHits += 1;
            if (compHits > 1) return true;
          }
        }
      }
      if (leafExplicitViews.length > 1) {
        let viewHits = 0;
        for (const v of leafExplicitViews) {
          if (elementContainsTarget(el, v)) {
            viewHits += 1;
            if (viewHits > 1) return true;
          }
        }
      }
      return false;
    };

    const resolveStageFromComposer = (comp) => {
      let cur = comp.parentElement;
      let best = null;
      let hops = 0;
      while (cur && hops < MAX_STAGE_ANCESTOR_HOPS && cur !== doc.body && cur !== doc.documentElement) {
        if (containsMultiplePanes(cur)) break;
        if (isUsableStage(cur)) {
          const r = safeRect(cur);
          if (!r || (r.width >= 300 && r.height >= 240)) {
            best = cur;
          }
        } else if (
          cur.querySelector?.('[role="navigation"]')
          || String(cur.className || '').includes('agy-inset-shell')
          || String(cur.className || '').includes('agy-shell')
          || containsRightPaneContainer(cur)
        ) {
          break;
        }
        cur = cur.parentElement;
        hops += 1;
      }
      if (best) return best;
      let fallback = comp.parentElement;
      let fbHops = 0;
      while (fallback && fbHops < MAX_STAGE_ANCESTOR_HOPS && fallback !== doc.body && fallback !== doc.documentElement) {
        if (containsMultiplePanes(fallback)) break;
        if (isUsableStage(fallback)) return fallback;
        fallback = fallback.parentElement;
        fbHops += 1;
      }
      return null;
    };

    const candidateStages = [];
    const addCandidate = (el) => {
      if (!el || candidateStages.includes(el) || containsMultiplePanes(el) || !isUsableStage(el)) return;
      candidateStages.push(el);
    };

    for (const comp of distinctComposers) {
      addCandidate(resolveStageFromComposer(comp));
    }
    for (const view of leafExplicitViews) {
      const covered = candidateStages.some((st) => elementContainsTarget(st, view) || elementContainsTarget(view, st));
      if (!covered) addCandidate(view);
    }
    if (candidateStages.length === 0) {
      for (const el of explicitViewPool) {
        addCandidate(el);
      }
    }

    if (candidateStages.length === 0) return null;
    if (candidateStages.length === 1) return candidateStages[0];

    const activeEl = resolveDeepActiveElement(doc);
    const hasValidActiveEl = Boolean(
      activeEl
      && activeEl !== doc.body
      && activeEl !== doc.documentElement
      && !isExcludedHostNode(activeEl)
    );
    const locInfo = extractFocusedLocationInfo(doc, targetWin);

    const isExclusiveAncestorOf = (anc, stage) => (
      Boolean(anc && anc !== doc.body && anc !== doc.documentElement)
      && !containsMultiplePanes(anc)
      && !candidateStages.some((other) => other !== stage && elementContainsTarget(anc, other))
    );

    const stageMatchesActiveElement = (stage) => {
      if (!hasValidActiveEl) return false;
      if (elementContainsTarget(stage, activeEl)) return true;
      let anc = stage.parentElement;
      let hops = 0;
      while (anc && hops < 6 && isExclusiveAncestorOf(anc, stage)) {
        if (elementContainsTarget(anc, activeEl)) return true;
        anc = anc.parentElement;
        hops += 1;
      }
      return false;
    };

    const stageHasFocusedMarker = (stage) => {
      if (hasExplicitFocusedAttr(stage)) return true;
      try {
        if (typeof stage.querySelector === 'function') {
          const innerFocused = stage.querySelector('[data-focused="true"], [data-pane-active="true"], [data-active-pane="true"]');
          if (innerFocused && !innerFocused.closest?.('[data-ag-ws-owned="true"]')) return true;
        }
      } catch { }
      let anc = stage.parentElement;
      let hops = 0;
      while (anc && hops < 6 && isExclusiveAncestorOf(anc, stage)) {
        if (hasExplicitFocusedAttr(anc)) return true;
        anc = anc.parentElement;
        hops += 1;
      }
      return false;
    };

    const stageMatchesUrlFocus = (stage) => {
      if (!locInfo.focusedToken) return false;
      if (nodeMatchesFocusedToken(stage, locInfo.focusedToken)) return true;
      try {
        if (typeof stage.querySelectorAll === 'function') {
          const tagged = stage.querySelectorAll('[data-pane-id], [data-ag-pane-root], [data-cascade-id], [data-conversation-id], [data-session-id], [data-tab-id], .agy-home');
          for (const node of tagged || []) {
            if (nodeMatchesFocusedToken(node, locInfo.focusedToken)) return true;
          }
        }
      } catch { }
      let anc = stage.parentElement;
      let hops = 0;
      while (anc && hops < 6 && isExclusiveAncestorOf(anc, stage)) {
        if (nodeMatchesFocusedToken(anc, locInfo.focusedToken)) return true;
        anc = anc.parentElement;
        hops += 1;
      }
      return false;
    };

    let orderedByLeft = candidateStages;
    if (locInfo.focusedIndex >= 0 && locInfo.focusedIndex < candidateStages.length) {
      orderedByLeft = candidateStages.slice().sort((a, b) => {
        const ra = safeRect(a);
        const rb = safeRect(b);
        const la = ra ? ra.left : 0;
        const lb = rb ? rb.left : 0;
        return la - lb;
      });
    }

    let bestStage = candidateStages[0];
    let bestScore = -1;
    for (let idx = 0; idx < candidateStages.length; idx += 1) {
      const stage = candidateStages[idx];
      let score = 0;
      if (stageMatchesActiveElement(stage)) score += 1000;
      if (stageHasFocusedMarker(stage)) score += 500;
      if (stageMatchesUrlFocus(stage)) score += 300;
      else if (locInfo.focusedIndex >= 0 && orderedByLeft[locInfo.focusedIndex] === stage) score += 260;
      if (detectDomThinkingIndicator(doc, stage)) score += 200;
      if (score > bestScore) {
        bestScore = score;
        bestStage = stage;
      }
    }

    return bestStage;
  }

  function findWelcomeLogoElement(doc, stageEl) {
    const scope = stageEl || doc;
    if (!scope || typeof scope.querySelectorAll !== 'function') return null;

    const explicitSelectors = [
      '[data-testid="welcome-logo"]',
      '[data-testid="empty-state-logo"]',
      '[data-ag-welcome-logo]'
    ];
    for (const sel of explicitSelectors) {
      try {
        const hit = scope.querySelector(sel);
        if (hit && !hit.hasAttribute?.('data-ag-dynbg-color-logo')) return hit;
      } catch { }
    }

    const svgs = Array.from(scope.querySelectorAll('svg') || []);
    let best = null;
    let bestScore = -1;
    const stageRect = safeRect(stageEl);

    for (const svg of svgs) {
      if (!svg || svg.closest?.('[data-ag-dynbg-color-logo="true"], button, form, .surface-composer, [data-testid="composer"], #ag-context-meter, #composer-status-bar, .ag-csb-pane-clone, #ag-composer-status-bar, [role="navigation"], header, [role="dialog"]')) {
        continue;
      }
      const r = safeRect(svg);
      const w = r ? r.width : Number(svg.getAttribute?.('width') || 0);
      const h = r ? r.height : Number(svg.getAttribute?.('height') || 0);
      if (w < 32 || w > 140 || h < 32 || h > 140) continue;
      if (Math.abs(w - h) > Math.max(w, h) * 0.35) continue;

      let score = 10;
      const aria = String(svg.getAttribute?.('aria-label') || '').toLowerCase();
      if (aria.includes('antigravity') || aria.includes('logo')) score += 40;
      const vb = String(svg.getAttribute?.('viewBox') || '').trim();
      if (vb === '0 0 180 180' || vb === '0 0 100 100') score += 30;
      const pathCount = svg.querySelectorAll ? svg.querySelectorAll('path').length : 0;
      if (pathCount >= 1 && pathCount <= 6) score += 15;
      if (stageRect && r && stageRect.width > 0 && stageRect.height > 0) {
        const cx = (r.left + r.width * 0.5 - stageRect.left) / stageRect.width;
        const cy = (r.top + r.height * 0.5 - stageRect.top) / stageRect.height;
        if (cx > 0.3 && cx < 0.7 && cy > 0.12 && cy < 0.72) score += 25;
      }
      if (score > bestScore) {
        bestScore = score;
        best = svg;
      }
    }
    return bestScore >= 25 ? best : null;
  }

  function detectComposerInputText(doc, stageEl) {
    const scope = stageEl || doc;
    if (!scope || typeof scope.querySelectorAll !== 'function') return false;
    const editors = Array.from(scope.querySelectorAll('[contenteditable="true"], textarea') || []);
    for (const ed of editors) {
      if (!ed || isExcludedHostNode(ed)) continue;
      if (ed.closest?.('[role="dialog"], .settings-modal-container')) continue;
      const raw = ed.tagName === 'TEXTAREA' || ed.tagName === 'INPUT'
        ? String(ed.value || '')
        : String(ed.textContent || '');
      const cleaned = raw.replace(/\u200B/g, '').trim();
      if (cleaned.length > 0) return true;
    }
    return false;
  }

  function detectEmptyWelcomeSession(doc, stageEl, hostSignal) {
    if (hostSignal && typeof hostSignal.isEmptyWelcome === 'boolean') {
      return hostSignal.isEmptyWelcome;
    }
    const scope = stageEl || doc;
    if (!scope || typeof scope.querySelectorAll !== 'function') return false;
    try {
      const msgNodes = scope.querySelectorAll(
        '[data-turn-index], [data-bubble-side], [data-message-author-role], ' +
        '[data-testid="user-message"], [data-testid="user-input-step"], [data-testid="user-message-bubble"], [data-testid="assistant-message"], ' +
        '[data-testid="agent-response"], [data-testid="worked-for-collapsible"], ' +
        '[data-testid="thinking-collapsible-trigger"], [data-testid="load-older-messages-button"]'
      );
      if (msgNodes && msgNodes.length > 0) return false;
    } catch { }
    if (hasAssociatedForkBanner(doc, stageEl)) return false;

    const routeStr = String(hostSignal?.route || '').trim();
    const isWelcomeRootRoute = !routeStr
      || routeStr === '/'
      || routeStr === 'default'
      || /^\/[?#]/.test(routeStr)
      || /^#\/?(?:[?]|$)/.test(routeStr);
    if (!isWelcomeRootRoute) return false;
    try {
      if (scope.querySelector?.('[data-ag-dynbg-color-logo="true"], [data-ag-dynbg-orig-logo="true"]')) {
        return true;
      }
    } catch { }
    if (findWelcomeLogoElement(doc, stageEl)) return true;
    try {
      const hasComposer = Boolean(scope.querySelector?.('.surface-composer, #antigravity\\.agentSidePanelInputBox, [data-testid="agent-input-box"], [data-testid="composer"], [contenteditable="true"], textarea'));
      if (hasComposer) return true;
    } catch { }
    return false;
  }

  function detectDomThinkingIndicator(doc, stageEl) {
    const scope = stageEl || doc;
    if (!scope || typeof scope.querySelector !== 'function') return false;
    try {
      const activeTriggerShimmer = scope.querySelector(
        '[data-testid="thinking-collapsible-trigger"] .animate-shimmer-text, ' +
        '[data-testid="thinking-collapsible-trigger"] .animate-pulse, ' +
        '[data-testid="thinking-collapsible-trigger"][data-active="true"], ' +
        '[data-testid*="thinking" i][data-active="true"], ' +
        '[data-thinking-active="true"], ' +
        '.thinking-shimmer, ' +
        '[data-testid="thinking-indicator"]:not([data-complete="true"])'
      );
      if (activeTriggerShimmer) return true;
      if (typeof scope.querySelectorAll === 'function') {
        const shimmers = scope.querySelectorAll('.animate-shimmer-text');
        for (const el of shimmers) {
          if (!el || isExcludedHostNode(el)) continue;
          if (el.closest?.('.surface-composer, [data-testid="composer"], #ag-context-meter')) continue;
          const txt = String(el.textContent || '').trim();
          if (/^(Thought for|已思考|思考完成)/i.test(txt)) continue;
          if (/^(Thinking|思考|正在思考|思考中|推理中|正在推理|正在分析|Reasoning|Analyzing|Working|Planning)/i.test(txt) || el.closest?.('[data-testid="thinking-collapsible-trigger"]')) {
            return true;
          }
        }
      }
    } catch { }
    return false;
  }

  function createDynamicBgController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const getIsLightTheme = typeof options.getIsLightTheme === 'function' ? options.getIsLightTheme : () => false;
    const getMainStageEl = typeof options.getMainStageEl === 'function' ? options.getMainStageEl : null;
    const getLiveHostSignal = typeof options.getLiveHostSignal === 'function' ? options.getLiveHostSignal : null;

    let cfg = normalizeDynamicBgConfig(options.initialConfig || null);
    let started = false;
    let disposed = false;
    let liteModeSuspended = Boolean(doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true');
    let liteModeListenersBound = false;

    let styleEl = null;
    let canvasEl = null;
    let surfaceEngine = null;
    let rendererMode = 'idle';

    let activeState = 'done';
    let lastRouteKey = '';
    let chatViewHidden = false;
    let isLightTheme = false;
    try { isLightTheme = Boolean(getIsLightTheme()); } catch { isLightTheme = false; }
    let themeMix = isLightTheme ? 1.0 : 0.0;
    let reducedMotionOverride = null;
    let forcedStateForTest = null;

    let coldStartHandled = false;
    let inEmptyWelcomeSession = false;
    let entranceSettled = false;
    let entranceTriggerCount = 0;
    const entranceLog = [];
    let lastNewSessionTs = -1e9;

    const sessionStates = new Map();
    const PENDING_NEW_ROUTE = '__pending_new_session__';
    let playbackPhase = 'idle';
    let resumeFastFade = false;
    let triggerCount = 0;
    const triggerLog = [];

    let hostBaseRgb = Array.from(DEFAULT_DARK_BASE_RGB);
    let hostBaseHex = '#141415';
    let hostLightBaseRgb = Array.from(DEFAULT_LIGHT_BASE_RGB);
    let hostLightBaseHex = '#fcfcfd';
    let markedFadeMaskEls = [];
    let observedLayoutEls = [];

    let hostSignal = {
      route: '',
      phase: 'idle',
      isGenerating: false,
      streamingTps: 0,
      isEmptyWelcome: undefined,
      isThinking: undefined,
      aborted: false,
      newSession: false
    };

    const weights = { entrance: 0, typing: 0, thinking: 0, answering: 0 };
    const targets = { entrance: 0, typing: 0, thinking: 0, answering: 0 };

    const nowMsFn = () => (
      typeof win?.performance?.now === 'function'
        ? win.performance.now()
        : (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())
    );

    let entranceStartSec = nowMsFn() * 0.001;
    let lastFrameMs = nowMsFn();
    let rafId = null;
    let livePollTimer = null;
    let durationExpiryTimer = null;
    let colorSchemeMql = null;
    let frameCount = 0;
    let throttledSkippedFrames = 0;
    let fpsFrames = 0;
    let fpsLastMs = nowMsFn();
    let lastFps = 0;
    let pausedReason = 'disabled';
    let canvasNeedsPaint = false;
    let hasPaintedSinceMount = false;
    let typingIdleSettled = false;
    let lastTypingActivityMs = 0;
    let blurHiddenCheckTimer = null;

    let lastAmbientUpdateMs = 0;
    let lastAmbientRgb = [-1, -1, -1];
    let lastAmbientAlpha = -1;
    let ambientWriteCount = 0;

    let typingBurstActive = false;
    let imeComposingActive = false;
    let typingBurstTimer = null;
    let typingBurstExpiresAtMs = 0;

    let observedStageEl = null;
    let resizeObserver = null;
    let resizeBatchRafId = null;
    let resizeBatchPending = false;
    let notifyBoundsRafId = null;
    let notifyBoundsPending = false;
    let boundsThrottleTimer = null;
    let boundsChaseRafId = null;
    let boundsChaseDeadlineMs = 0;
    let boundsChaseStableFrames = 0;
    let lastBufferResizeMs = -1e9;
    let lastCanvasBox = { left: -1, top: -1, width: -1, height: -1, dpr: -1 };

    let markedAncestors = [];
    let markedSurfaceEls = [];
    let markedStageContentEls = [];
    let markedChromeEls = [];
    let markedGlassEls = [];
    let markedWcoBarEls = [];
    let markedHasCsbEls = [];
    let markedInnerClearEls = [];
    let markedTopCtrlWrapEls = [];
    let nativeOpaqueGlassEls = new WeakSet();
    let markedHeaderEls = [];
    let markedWelcomeDimEl = null;

    let replacedOrigLogoEl = null;
    let replacedOrigLogoStyle = null;
    let mountedColorLogoEl = null;

    function pruneSessionStatesIfNeeded(protectedKey = '') {
      if (sessionStates.size <= DYNAMIC_BG_MAX_SESSION_STATES) return;
      for (const [key, st] of sessionStates.entries()) {
        if (sessionStates.size <= DYNAMIC_BG_MAX_SESSION_STATES) break;
        if (key === protectedKey || key === PENDING_NEW_ROUTE) continue;
        if (!st || (!st.activeRoundAnimating && !st.roundInProgress)) {
          sessionStates.delete(key);
        }
      }
    }

    function getOrCreateSessionState(routeKey) {
      const k = String(routeKey || '').trim() || PENDING_NEW_ROUTE;
      let st = sessionStates.get(k);
      if (!st) {
        st = {
          thinkingStartedCount: 0,
          activeRoundAnimating: false,
          roundInProgress: false,
          roundStartedAtMs: 0,
          roundExpiredByTimer: false,
          lastPhase: 'idle'
        };
        sessionStates.set(k, st);
        pruneSessionStatesIfNeeded(k);
      }
      return st;
    }

    function migratePendingSessionState(realRoute) {
      const r = String(realRoute || '').trim();
      if (!r || !sessionStates.has(PENDING_NEW_ROUTE)) return;
      const pending = sessionStates.get(PENDING_NEW_ROUTE);
      sessionStates.delete(PENDING_NEW_ROUTE);
      const existing = sessionStates.get(r);
      if (!existing) {
        sessionStates.set(r, pending);
      } else {
        existing.thinkingStartedCount = Math.max(existing.thinkingStartedCount, pending.thinkingStartedCount);
        existing.activeRoundAnimating = existing.activeRoundAnimating || pending.activeRoundAnimating;
        existing.roundInProgress = existing.roundInProgress || pending.roundInProgress;
        existing.roundExpiredByTimer = existing.roundExpiredByTimer || pending.roundExpiredByTimer;
        if (pending.roundStartedAtMs > 0 && (!existing.roundStartedAtMs || pending.roundStartedAtMs < existing.roundStartedAtMs)) {
          existing.roundStartedAtMs = pending.roundStartedAtMs;
        }
        if (pending.lastPhase && pending.lastPhase !== 'idle') existing.lastPhase = pending.lastPhase;
      }
    }

    function closeTriggerLogEntry(sessKey, endReason) {
      for (let i = triggerLog.length - 1; i >= 0; i--) {
        if ((triggerLog[i].route === sessKey || triggerLog[i].route === PENDING_NEW_ROUTE) && !triggerLog[i].endedAtMs) {
          triggerLog[i].route = sessKey;
          triggerLog[i].endedAtMs = Date.now();
          triggerLog[i].endedMonoMs = nowMsFn();
          triggerLog[i].endReason = endReason;
          break;
        }
      }
    }

    function clearDurationExpiryTimer() {
      if (durationExpiryTimer !== null) {
        try { clearTimeout(durationExpiryTimer); } catch { }
        durationExpiryTimer = null;
      }
    }

    function getFixedDurationRemainingMs(sess, nowMs = nowMsFn()) {
      if (!sess || !sess.activeRoundAnimating || cfg.dynamicBgThinkingDurationMode !== 'fixed_seconds') {
        return null;
      }
      const limitMs = Math.max(3, Number(cfg.dynamicBgThinkingDurationSec) || 15) * 1000;
      const started = Number(sess.roundStartedAtMs || 0);
      if (!started) return limitMs;
      return Math.max(0, limitMs - Math.max(0, nowMs - started));
    }

    function expireActiveFixedDurationIfNeeded(sessKey, sess, nowMs = nowMsFn()) {
      if (!sess || !sess.activeRoundAnimating || cfg.dynamicBgThinkingDurationMode !== 'fixed_seconds') {
        return false;
      }
      const rem = getFixedDurationRemainingMs(sess, nowMs);
      if (rem !== null && rem <= 0) {
        sess.activeRoundAnimating = false;
        sess.roundExpiredByTimer = true;
        closeTriggerLogEntry(sessKey, 'duration_expired');
        clearDurationExpiryTimer();
        playbackPhase = 'fading';
        return true;
      }
      return false;
    }

    function syncDurationExpiryTimerForForeground() {
      clearDurationExpiryTimer();
      if (disposed || !isVisuallyActive() || isDocumentHiddenNow() || cfg.dynamicBgThinkingDurationMode !== 'fixed_seconds') return;
      const curSessKey = String(hostSignal.route || '').trim() || PENDING_NEW_ROUTE;
      const sess = sessionStates.get(curSessKey);
      if (!sess || !sess.activeRoundAnimating) return;
      const rem = getFixedDurationRemainingMs(sess, nowMsFn());
      if (rem === null) return;
      if (rem <= 0) {
        if (expireActiveFixedDurationIfNeeded(curSessKey, sess, nowMsFn())) {
          transitionState('done', { pulseEntrance: false });
        }
        return;
      }
      durationExpiryTimer = setTimeout(() => {
        durationExpiryTimer = null;
        if (disposed || !isVisuallyActive() || isDocumentHiddenNow()) return;
        const k = String(hostSignal.route || '').trim() || PENDING_NEW_ROUTE;
        const s = sessionStates.get(k);
        if (s && expireActiveFixedDurationIfNeeded(k, s, nowMsFn())) {
          transitionState('done', { pulseEntrance: false });
        }
      }, Math.min(rem + 25, 2147483647));
    }

    function hasAnyActiveAnimatingSession() {
      for (const st of sessionStates.values()) {
        if (st && st.activeRoundAnimating) return true;
      }
      return false;
    }

    function isReducedMotionNow() {
      if (typeof reducedMotionOverride === 'boolean') return reducedMotionOverride;
      try {
        if (typeof win?.matchMedia === 'function') {
          return Boolean(win.matchMedia('(prefers-reduced-motion: reduce)').matches);
        }
      } catch { }
      return false;
    }

    function isDocumentHiddenNow() {
      try {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        if (win) {
          const sx = Number(win.screenX);
          const sy = Number(win.screenY);
          if ((Number.isFinite(sx) && sx <= -30000) || (Number.isFinite(sy) && sy <= -30000)) return true;
        }
        return false;
      } catch {
        return false;
      }
    }

    function parseCssColorToRgb01(raw) {
      const s = String(raw || '').trim();
      if (!s || s === 'transparent' || s === 'rgba(0, 0, 0, 0)') return null;
      const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
      if (hex) {
        const h = hex[1].length === 3
          ? hex[1].split('').map((c) => c + c).join('')
          : hex[1];
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        return { rgb01: [r / 255, g / 255, b / 255], hex: `#${h.toLowerCase()}` };
      }
      const m = /^rgba?\(\s*([\d.]+)\s*(?:,\s*|\s+)([\d.]+)\s*(?:,\s*|\s+)([\d.]+)(?:\s*(?:,|\/)\s*([\d.]+))?\s*\)$/i.exec(s);
      if (m) {
        const a = m[4] === undefined ? 1 : Number(m[4]);
        if (a <= 0.05) return null;
        const r = Math.max(0, Math.min(255, Math.round(Number(m[1]))));
        const g = Math.max(0, Math.min(255, Math.round(Number(m[2]))));
        const b = Math.max(0, Math.min(255, Math.round(Number(m[3]))));
        const toHex = (n) => n.toString(16).padStart(2, '0');
        return { rgb01: [r / 255, g / 255, b / 255], hex: `#${toHex(r)}${toHex(g)}${toHex(b)}` };
      }
      return null;
    }

    function captureHostBaseColor(stageEl, opts = {}) {
      if (!doc || typeof win?.getComputedStyle !== 'function') return;
      const rootEl = doc.documentElement;
      const dynBgActive = Boolean(rootEl?.classList?.contains?.('ag-dynbg-active'));
      if (dynBgActive && opts?.allowWhileActive !== true) return;
      const candidates = [];
      try {
        if (!dynBgActive && stageEl) {
          let cur = stageEl;
          for (let i = 0; cur && i < 6 && cur !== rootEl; i++) {
            const bg = win.getComputedStyle(cur)?.backgroundColor;
            if (bg) candidates.push(bg);
            cur = cur.parentElement;
          }
        }
        const rootCs = win.getComputedStyle(rootEl);
        const rootVarCandidates = [];
        for (const varName of ['--background', '--editor-background', '--vscode-editor-background', '--ag-host-bg']) {
          const varBg = rootCs?.getPropertyValue?.(varName)?.trim();
          if (varBg) rootVarCandidates.push(varBg);
        }
        const isBrowserHole = Boolean(
          rootEl?.classList?.contains?.('browser-hole-ancestor')
          || rootEl?.getAttribute?.('data-ag-browser-hole-active') === 'true'
          || doc.body?.classList?.contains?.('browser-hole-ancestor')
        );
        if (dynBgActive) {
          candidates.push(...rootVarCandidates);
          if (doc.body && !isBrowserHole) {
            const bodyBg = win.getComputedStyle(doc.body)?.backgroundColor;
            if (bodyBg) candidates.push(bodyBg);
          }
        } else {
          if (doc.body) {
            const bodyBg = win.getComputedStyle(doc.body)?.backgroundColor;
            if (bodyBg) candidates.push(bodyBg);
          }
          candidates.push(...rootVarCandidates);
        }
      } catch { }
      for (const c of candidates) {
        const parsed = parseCssColorToRgb01(c);
        if (!parsed) continue;
        const lum = 0.2126 * parsed.rgb01[0] + 0.7152 * parsed.rgb01[1] + 0.0722 * parsed.rgb01[2];
        if (!isLightTheme && lum <= 0.35) {
          hostBaseRgb = parsed.rgb01;
          hostBaseHex = parsed.hex;
          return;
        }
        if (isLightTheme && lum >= 0.78) {
          hostLightBaseRgb = parsed.rgb01;
          hostLightBaseHex = parsed.hex;
          return;
        }
      }
    }

    function isLiteModeSuspended() {
      if (liteModeSuspended) return true;
      try {
        return doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true';
      } catch {
        return false;
      }
    }

    function isVisuallyActive() {
      return Boolean(started && !disposed && cfg.dynamicBgEnabled && !chatViewHidden && !isLiteModeSuspended());
    }

    function isFullImmersiveThinkingNow() {
      if (!isVisuallyActive() || cfg.dynamicBgScope !== 'full') return false;
      if (activeState === 'thinking') return true;
      if (
        activeState === 'answering'
        && (cfg.dynamicBgThinkingDurationMode === 'until_answer_end' || cfg.dynamicBgThinkingDurationMode === 'fixed_seconds')
      ) {
        return true;
      }
      return false;
    }

    function isCanvasRenderActive() {
      if (!isVisuallyActive()) return false;
      if (forcedStateForTest && VALID_STATES.includes(forcedStateForTest)) {
        return forcedStateForTest !== 'done' || getMaxWeight() > DYNAMIC_BG_IDLE_EPSILON;
      }
      if (activeState === 'entrance' || activeState === 'typing' || activeState === 'thinking' || activeState === 'answering') {
        return true;
      }
      return getMaxWeight() > DYNAMIC_BG_IDLE_EPSILON;
    }

    function stopRaf(reason = 'idle') {
      if (rafId !== null) {
        try {
          if (typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(rafId);
          else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
        } catch { }
        rafId = null;
      }
      pausedReason = reason;
    }

    function scheduleNextRaf() {
      if (rafId !== null || disposed) return;
      const reqFn = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (!reqFn) return;
      pausedReason = '';
      rafId = reqFn(onAnimationFrame);
    }

    function stopLivePollTimer() {
      if (livePollTimer !== null) {
        try { clearInterval(livePollTimer); } catch { }
        livePollTimer = null;
      }
    }

    function ensureLivePollTimer() {
      if (disposed || !getLiveHostSignal || !isVisuallyActive() || isDocumentHiddenNow() || !hasAnyActiveAnimatingSession()) {
        stopLivePollTimer();
        return;
      }
      if (livePollTimer !== null) return;
      livePollTimer = setInterval(() => {
        if (disposed || !isVisuallyActive() || isDocumentHiddenNow()) {
          stopLivePollTimer();
          return;
        }
        refreshFromLiveHostSignal('live_poll');
      }, DYNAMIC_BG_LIVE_POLL_MS);
    }

    function setDomAttrIfChanged(el, attrName, nextValue) {
      if (!el) return;
      try {
        if (el.getAttribute?.(attrName) !== nextValue) {
          el.setAttribute?.(attrName, nextValue);
        }
      } catch { }
    }

    function removeDomAttrIfPresent(el, attrName) {
      if (!el) return;
      try {
        const hasAttr = typeof el.hasAttribute === 'function'
          ? el.hasAttribute(attrName)
          : (el.getAttribute?.(attrName) !== null && el.getAttribute?.(attrName) !== undefined);
        if (hasAttr) {
          el.removeAttribute?.(attrName);
        }
      } catch { }
    }

    function clearDomSurfaceMarks() {
      for (const el of markedAncestors) {
        removeDomAttrIfPresent(el, 'data-ag-dynbg-ancestor');
      }
      markedAncestors = [];
      for (const el of markedSurfaceEls) {
        removeDomAttrIfPresent(el, 'data-ag-dynbg-surface');
        removeDomAttrIfPresent(el, 'data-ag-dynbg-stage-content');
        removeDomAttrIfPresent(el, 'data-ag-dynbg-stage-static');
      }
      markedSurfaceEls = [];
      for (const el of markedStageContentEls) {
        removeDomAttrIfPresent(el, 'data-ag-dynbg-stage-content');
        removeDomAttrIfPresent(el, 'data-ag-dynbg-stage-static');
      }
      markedStageContentEls = [];
      for (const el of markedChromeEls) {
        removeDomAttrIfPresent(el, 'data-ag-dynbg-chrome');
        removeDomAttrIfPresent(el, 'data-ag-dynbg-sidebar-static');
      }
      markedChromeEls = [];
      for (const el of markedGlassEls) {
        removeDomAttrIfPresent(el, 'data-ag-dynbg-glass');
      }
      markedGlassEls = [];
      for (const el of markedWcoBarEls) {
        removeDomAttrIfPresent(el, 'data-ag-dynbg-wco-bar');
      }
      markedWcoBarEls = [];
      for (const el of markedHasCsbEls) {
        removeDomAttrIfPresent(el, 'data-ag-has-csb');
      }
      markedHasCsbEls = [];
      for (const el of markedInnerClearEls) {
        removeDomAttrIfPresent(el, 'data-ag-dynbg-inner-clear');
      }
      markedInnerClearEls = [];
      for (const el of markedTopCtrlWrapEls) {
        removeDomAttrIfPresent(el, 'data-ag-top-ctrl-wrap');
      }
      markedTopCtrlWrapEls = [];
      nativeOpaqueGlassEls = new WeakSet();
      for (const el of markedFadeMaskEls) {
        removeDomAttrIfPresent(el, 'data-ag-dynbg-fade-mask');
      }
      markedFadeMaskEls = [];
      for (const el of markedHeaderEls) {
        removeDomAttrIfPresent(el, 'data-ag-dynbg-header');
      }
      markedHeaderEls = [];
      if (markedWelcomeDimEl) {
        removeDomAttrIfPresent(markedWelcomeDimEl, 'data-ag-dynbg-welcome-dim');
        markedWelcomeDimEl = null;
      }
    }

    function clearRootClassesAndVars() {
      const rootEl = doc?.documentElement;
      if (!rootEl) return;
      const wasActive = Boolean(rootEl.classList?.contains?.('ag-dynbg-active'));
      try {
        rootEl.classList?.remove?.(
          'ag-dynbg-active',
          'ag-dynbg-thinking',
          'ag-dynbg-light',
          'ag-dynbg-scope-canvas',
          'ag-dynbg-scope-full',
          'ag-dynbg-full-immersive',
          'ag-dynbg-ambient-tint',
          'ag-dynbg-translucent-bubbles'
        );
        if (wasActive && typeof win?.dispatchEvent === 'function' && typeof win?.CustomEvent === 'function') {
          win.dispatchEvent(new win.CustomEvent('ag-dynbg-active-changed', { detail: { active: false } }));
        }
        const dynHostTargets = new Set();
        for (const hostId of [
          'ag-theme-tri-switch-host',
          'ag-session-status-pill-host',
          'ag-om-main-capsule-host',
          'ag-classic-topbar-strip-host',
          'ag-context-meter',
          'ag-context-meter-radial-host'
        ]) {
          try {
            const el = doc?.getElementById?.(hostId);
            if (el) dynHostTargets.add(el);
          } catch { }
        }
        try {
          const auxHosts = doc?.querySelectorAll?.('[data-dock="aux"][data-dynbg-active], [data-ag-context-meter-host="true"]');
          if (auxHosts) for (const el of auxHosts) dynHostTargets.add(el);
        } catch { }
        for (const el of dynHostTargets) {
          try {
            el?.removeAttribute?.('data-dynbg-thinking');
            el?.removeAttribute?.('data-dynbg-active');
            el?.removeAttribute?.('data-dynbg-scope');
          } catch { }
        }
        rootEl.style?.removeProperty?.('--ag-aurora-rgb');
        rootEl.style?.removeProperty?.('--ag-aurora-alpha');
        removeDomAttrIfPresent(rootEl, DYNAMIC_BG_TYPING_BURST_ATTR);
      } catch { }
      lastAmbientRgb = [-1, -1, -1];
      lastAmbientAlpha = -1;
    }

    function restoreColorLogo() {
      if (mountedColorLogoEl) {
        try { mountedColorLogoEl.remove?.(); } catch { }
        mountedColorLogoEl = null;
      }
      if (replacedOrigLogoEl) {
        try {
          if (replacedOrigLogoStyle && replacedOrigLogoEl.style) {
            replacedOrigLogoEl.style.display = replacedOrigLogoStyle.display;
            replacedOrigLogoEl.style.visibility = replacedOrigLogoStyle.visibility;
            replacedOrigLogoEl.style.opacity = replacedOrigLogoStyle.opacity;
          }
          replacedOrigLogoEl.removeAttribute?.('data-ag-dynbg-orig-logo');
        } catch { }
        replacedOrigLogoEl = null;
        replacedOrigLogoStyle = null;
      }
      try {
        if (doc && typeof doc.querySelectorAll === 'function') {
          doc.querySelectorAll('[data-ag-dynbg-color-logo="true"]').forEach((n) => {
            try { n.remove?.(); } catch { }
          });
        }
      } catch { }
    }

    function syncColorLogo(stageEl, triggerBloom = false) {
      if (!isVisuallyActive() || !cfg.dynamicBgColorLogo) {
        restoreColorLogo();
        return;
      }
      const mountedInStage = !stageEl || elementContainsTarget(stageEl, mountedColorLogoEl);
      if (mountedColorLogoEl && mountedColorLogoEl.isConnected && replacedOrigLogoEl && replacedOrigLogoEl.isConnected && mountedInStage) {
        if (triggerBloom && !isReducedMotionNow()) {
          mountedColorLogoEl.classList?.remove?.('is-intro-bloom');
          try {
            if (typeof win?.requestAnimationFrame === 'function') {
              win.requestAnimationFrame(() => mountedColorLogoEl?.classList?.add?.('is-intro-bloom'));
            } else {
              mountedColorLogoEl.classList?.add?.('is-intro-bloom');
            }
          } catch { }
        }
        return;
      }

      restoreColorLogo();
      const origLogo = findWelcomeLogoElement(doc, stageEl);
      if (!origLogo || !origLogo.parentElement) return;

      const r = safeRect(origLogo);
      const w = (r && r.width >= 24 && r.width <= 140) ? Math.round(r.width) : 72;
      const h = (r && r.height >= 24 && r.height <= 140) ? Math.round(r.height) : 72;

      const wrap = doc.createElement('span');
      wrap.setAttribute('data-ag-dynbg-color-logo', 'true');
      wrap.setAttribute('data-ag-dynamic-bg', 'true');
      if (triggerBloom && !isReducedMotionNow()) {
        wrap.className = 'is-intro-bloom';
      }
      wrap.style.width = `${w}px`;
      wrap.style.height = `${h}px`;
      wrap.innerHTML = buildColorLogoMarkup();

      replacedOrigLogoEl = origLogo;
      replacedOrigLogoStyle = {
        display: origLogo.style ? origLogo.style.display : '',
        visibility: origLogo.style ? origLogo.style.visibility : '',
        opacity: origLogo.style ? origLogo.style.opacity : ''
      };
      origLogo.setAttribute?.('data-ag-dynbg-orig-logo', 'true');
      if (origLogo.style) origLogo.style.display = 'none';

      origLogo.parentElement.insertBefore(wrap, origLogo);
      mountedColorLogoEl = wrap;
    }

    function applyDomSurfaceMarks(stageEl) {
      if (!isCanvasRenderActive() || !doc) {
        clearDomSurfaceMarks();
        return;
      }

      const fullImmersive = isFullImmersiveThinkingNow();
      const nextAncestors = new Set();
      const nextSurfaces = new Set();
      const nextStageContent = new Set();
      const nextStageStatic = new Set();
      const nextFadeMasks = new Set();
      const nextHeaders = new Set();
      const nextChromes = new Map();
      const nextSidebarStatic = new Set();
      const nextGlass = new Map();
      const nextWcoBars = new Set();
      const nextHasCsb = new Set();
      const staleHasCsb = new Set();
      const nextInnerClear = new Set();
      const staleInnerClear = new Set();
      const nextTopCtrlWraps = new Set();
      const rectSampleCache = new WeakMap();
      const styleSampleCache = new WeakMap();
      const readRectOnce = (node) => {
        if (!node || (typeof node !== 'object' && typeof node !== 'function')) return null;
        if (rectSampleCache.has(node)) return rectSampleCache.get(node);
        const r = safeRect(node);
        rectSampleCache.set(node, r);
        return r;
      };
      const readComputedStyleOnce = (node) => {
        if (!node || typeof win?.getComputedStyle !== 'function') return null;
        if (styleSampleCache.has(node)) {
          const cached = styleSampleCache.get(node);
          if (cached.threw) throw cached.err;
          return cached.value;
        }
        try {
          const cs = win.getComputedStyle(node);
          styleSampleCache.set(node, { value: cs, threw: false, err: null });
          return cs;
        } catch (err) {
          styleSampleCache.set(node, { value: null, threw: true, err });
          throw err;
        }
      };
      const isThinkingGlassNow = (
        activeState === 'thinking'
        || activeState === 'answering'
        || weights.thinking > 0.08
        || weights.answering > 0.08
        || fullImmersive
      );
      const hasOpaqueBgColor = (el) => {
        if (!el || typeof win?.getComputedStyle !== 'function') return false;
        try {
          const bg = String(readComputedStyleOnce(el)?.backgroundColor || '').trim().toLowerCase();
          if (!bg || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') return false;
          const m = bg.match(/^rgba?\(([^)]+)\)$/);
          if (!m) return true;
          const parts = m[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean);
          const alpha = parts.length >= 4 ? parseFloat(parts[3]) : 1;
          return Number.isFinite(alpha) && alpha > 0.08;
        } catch {
          return false;
        }
      };

      if (stageEl) {
        nextSurfaces.add(stageEl);
        nextStageContent.add(stageEl);

        let cur = stageEl.parentElement;
        let hops = 0;
        while (cur && hops < MAX_STAGE_ANCESTOR_HOPS && cur !== doc.body && cur !== doc.documentElement) {
          nextAncestors.add(cur);
          cur = cur.parentElement;
          hops += 1;
        }

        try {
          const shellAnchors = new Set();
          if (typeof stageEl.closest === 'function') {
            const nearestShell = stageEl.closest('.agy-shell, .agy-inset-shell');
            if (nearestShell && nearestShell !== stageEl && nearestShell !== doc.body && nearestShell !== doc.documentElement) {
              shellAnchors.add(nearestShell);
            }
          }
          if (typeof doc.querySelectorAll === 'function') {
            const shells = doc.querySelectorAll('.agy-shell, .agy-inset-shell');
            for (const sh of shells || []) {
              if (!sh || sh === stageEl || sh === doc.body || sh === doc.documentElement) continue;
              let containsStage = false;
              if (typeof sh.contains === 'function') {
                containsStage = sh.contains(stageEl);
              } else {
                let probe = stageEl.parentElement;
                let probeDepth = 0;
                while (probe && probeDepth < MAX_STAGE_ANCESTOR_HOPS * 3 && probe !== doc.body && probe !== doc.documentElement) {
                  if (probe === sh) {
                    containsStage = true;
                    break;
                  }
                  probe = probe.parentElement;
                  probeDepth += 1;
                }
              }
              if (containsStage) shellAnchors.add(sh);
            }
          }
          for (const sh of shellAnchors) {
            let walk = sh;
            let guard = 0;
            while (walk && guard < MAX_STAGE_ANCESTOR_HOPS && walk !== doc.body && walk !== doc.documentElement) {
              nextAncestors.add(walk);
              walk = walk.parentElement;
              guard += 1;
            }
          }
        } catch { }

        const sRect = readRectOnce(stageEl);
        if (sRect && sRect.width >= 200 && sRect.height >= 160 && stageEl.children && stageEl.children.length > 0) {
          try {
            const scanStack = [];
            const rootChildren = Array.from(stageEl.children);
            for (let idx = rootChildren.length - 1; idx >= 0; idx -= 1) {
              scanStack.push(rootChildren[idx]);
            }
            while (scanStack.length > 0) {
              const d = scanStack.pop();
              if (!d || d === stageEl) continue;
              if (isSurfaceScanPrunedSubtree(d)) continue;
              const tag = String(d.tagName || '').toUpperCase();
              if (tag === 'DIV' || tag === 'MAIN' || tag === 'SECTION') {
                const r = readRectOnce(d);
                if (r) {
                  const cs = typeof win?.getComputedStyle === 'function' ? readComputedStyleOnce(d) : null;
                  const bg = cs?.backgroundColor || '';
                  const bgImg = cs?.backgroundImage || 'none';
                  const inlineBg = `${String(d.style?.background || '')} ${String(d.style?.backgroundImage || '')} ${String(d.getAttribute?.('style') || '')}`;
                  const hasGradient = (bgImg !== 'none' && /gradient/i.test(bgImg)) || /linear-gradient|radial-gradient/i.test(inlineBg);
                  const cls = String(d.className || '');
                  const pe = cs?.pointerEvents || '';
                  const isFadeMask = (pe === 'none' || cls.includes('pointer-events-none'))
                    && hasGradient
                    && r.width >= sRect.width * 0.45
                    && r.height > 0 && r.height <= 160;
                  if (isFadeMask) {
                    nextFadeMasks.add(d);
                    continue;
                  }
                  const isLargeSurface = r.width >= sRect.width * 0.72 && r.height >= sRect.height * 0.45;
                  const compRad = parseFloat(String(cs?.borderTopLeftRadius || cs?.borderRadius || '0'));
                  const isSquareOuterBox = !(Number.isFinite(compRad) && compRad >= 6);
                  const isComposerOuterWrap = isSquareOuterBox
                    && r.width >= sRect.width * 0.35 && r.height >= 40 && r.height <= 300
                    && Boolean(d.querySelector?.('#antigravity\\.agentSidePanelInputBox, .surface-composer, [data-testid="agent-input-box"], [data-testid="composer"], #composer-status-bar, .ag-csb-pane-clone, #ag-composer-status-bar'))
                    && !d.matches?.('.surface-composer-card');
                  const alreadyMarkedSurface = d.getAttribute?.('data-ag-dynbg-surface') === 'true';
                  if ((isLargeSurface || isComposerOuterWrap) && (alreadyMarkedSurface || (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') || (bgImg && bgImg !== 'none'))) {
                    nextSurfaces.add(d);
                  }
                }
              }
              if (d.children && d.children.length > 0) {
                const subChildren = Array.from(d.children);
                for (let idx = subChildren.length - 1; idx >= 0; idx -= 1) {
                  scanStack.push(subChildren[idx]);
                }
              }
            }
          } catch { }
        }

        try {
          const hdrs = stageEl.querySelectorAll?.('header, [data-testid="conversation-header"], .ws-header') || [];
          for (const h of hdrs) {
            nextHeaders.add(h);
          }
        } catch { }
      }

      try {
        const assoc = findStageAssociatedHeaders(doc, stageEl);
        for (const h of assoc.headers) {
          nextHeaders.add(h);
          const hRect = readRectOnce(h);
          if (h.children && h.children.length > 0) {
            for (const ch of Array.from(h.children)) {
              if (!ch || ch.matches?.('button, a, input, [role="button"], [role="combobox"], [role="searchbox"], [data-ag-dynbg-glass]')) continue;
              if (ch.closest?.('#ag-context-meter, #ag-om-main-capsule-host, #ag-classic-topbar-strip-host, #ag-session-status-pill-host, #ag-theme-tri-switch-host, [data-ag-ws-owned]')) continue;
              const cr = readRectOnce(ch);
              const wideEnough = !hRect || !cr || cr.width >= hRect.width * 0.45;
              if (wideEnough && (ch.getAttribute?.('data-ag-dynbg-surface') === 'true' || hasOpaqueBgColor(ch))) {
                nextSurfaces.add(ch);
              }
            }
          }
          const leftGroup = h.firstElementChild;
          const pillCandidates = [];
          if (leftGroup && leftGroup.getAttribute?.('data-testid') !== 'pane-titlebar-toolbar') {
            if (leftGroup.matches?.('button, [role="button"], [role="combobox"], [role="searchbox"]')) {
              pillCandidates.push(leftGroup);
            }
            const subPills = leftGroup.querySelectorAll?.('button, [role="button"], [role="combobox"], [role="searchbox"]') || [];
            for (const sp of subPills) pillCandidates.push(sp);
          }
          const explicitTitlePills = h.querySelectorAll?.('[data-testid*="conversation-title" i], [data-testid*="titlebar-search" i], [data-testid*="header-search" i]') || [];
          for (const ep of explicitTitlePills) pillCandidates.push(ep);

          for (const cand of pillCandidates) {
            if (!cand || cand.closest?.('[data-testid="pane-titlebar-toolbar"], #ag-context-meter, #ag-om-main-capsule-host, #ag-classic-topbar-strip-host, #ag-session-status-pill-host, #ag-theme-tri-switch-host, [data-ag-ws-owned]')) {
              continue;
            }
            const cr = readRectOnce(cand);
            if (cr && (cr.width < 72 || cr.width > 680 || cr.height < 18 || cr.height > 46)) continue;
            const cCls = String(cand.className || '');
            const hasBgToken = /\bbg-(?:muted|secondary|accent|card|surface|zinc|neutral|slate|white|black)\b|bg-\[/.test(cCls);
            const alreadyTitlePill = cand.getAttribute?.('data-ag-dynbg-glass') === 'title-pill';
            if (alreadyTitlePill || hasBgToken || hasOpaqueBgColor(cand)) {
              nextGlass.set(cand, 'title-pill');
            }
          }
        }
        for (const w of assoc.wrappers) {
          nextSurfaces.add(w);
        }
      } catch { }

      if (fullImmersive && typeof doc.querySelectorAll === 'function') {
        try {
          const sidebars = doc.querySelectorAll('[role="navigation"], [data-testid="sidebar"], aside, .bg-sidebar');
          for (const sb of sidebars) {
            if (
              !sb
              || sb.closest?.('#ag-context-meter, [data-side-panel-focus-scope], [data-aux-pane-focus-scope], [data-om-aux-stage], [data-side-panel-body], [data-testid="conversation-list-sidebar"], [data-testid="bottom-sticky-shelves"]')
              || sb.querySelector?.('#ag-context-meter, [data-side-panel-focus-scope], [data-aux-pane-focus-scope]')
            ) continue;
            const sbr = readRectOnce(sb);
            if (sbr && (sbr.width < 60 || sbr.height < 120)) continue;
            const hasMarkedParentSidebar = (() => {
              let p = sb.parentElement;
              while (p) {
                if (nextChromes.get(p) === 'sidebar') return true;
                p = p.parentElement;
              }
              return false;
            })();
            if (hasMarkedParentSidebar) {
              nextChromes.set(sb, 'sidebar-inner');
              continue;
            }
            nextChromes.set(sb, 'sidebar');
            let sbParent = sb.parentElement;
            let sbHops = 0;
            while (sbParent && sbHops < 3 && sbParent !== doc.body && !String(sbParent.className || '').includes('agy-inset-shell')) {
              const pr = readRectOnce(sbParent);
              if (!pr || pr.width <= 420) {
                if (!nextChromes.has(sbParent)) nextChromes.set(sbParent, 'sidebar-inner');
              }
              sbParent = sbParent.parentElement;
              sbHops += 1;
            }
          }

          const rightSidebars = doc.querySelectorAll('[data-aux-pane-focus-scope], [data-side-panel-focus-scope], [data-om-aux-stage], [data-side-panel-body], [data-testid="right-sidebar"]');
          for (const rsb of rightSidebars) {
            if (!rsb || rsb.closest?.('[role="dialog"], .settings-modal-container')) continue;
            const rr = readRectOnce(rsb);
            if (rr && (rr.width < 40 || rr.height < 80)) continue;
            const hasMarkedParentRight = (() => {
              let p = rsb.parentElement;
              while (p) {
                if (nextChromes.get(p) === 'right-sidebar') return true;
                p = p.parentElement;
              }
              return false;
            })();
            if (hasMarkedParentRight) {
              nextChromes.set(rsb, 'sidebar-inner');
              continue;
            }
            nextChromes.set(rsb, 'right-sidebar');
          }

          const topbars = Array.from(doc.querySelectorAll('[data-testid="titlebar"], [data-testid="title-menu-bar"], [data-testid="conversation-header"], [class*="@container/titlebar"], .conv-header, .titlebar, .ag-menubar, [class*="shell-canvas"]') || []);
          const shellFirst = doc.querySelector?.('.agy-shell > div:first-child');
          if (shellFirst) {
            const sr = readRectOnce(shellFirst);
            if (sr && sr.height >= 20 && sr.height <= 48 && !topbars.includes(shellFirst)) {
              topbars.push(shellFirst);
            }
          }
          for (const tb of topbars) {
            if (!tb || tb.closest?.('#ag-context-meter, [role="dialog"], .settings-modal-container, [role="navigation"], [data-testid="sidebar"], aside, .bg-sidebar, [data-aux-pane-focus-scope], [data-side-panel-focus-scope], [data-om-aux-stage], [data-side-panel-body]')) continue;
            const tr = readRectOnce(tb);
            if (tr && (tr.height < 18 || tr.height > 64 || tr.top > 52)) continue;
            const hasMarkedParentTop = (() => {
              let p = tb.parentElement;
              while (p) {
                if (nextChromes.get(p) === 'topbar') return true;
                p = p.parentElement;
              }
              return false;
            })();
            if (hasMarkedParentTop) {
              nextChromes.set(tb, 'sidebar-inner');
              continue;
            }
            nextChromes.set(tb, 'topbar');
          }

        } catch { }
      }

      if (typeof doc.querySelectorAll === 'function') {
        try {
          const getRadiusPx = (el) => {
            if (!el || typeof win?.getComputedStyle !== 'function') return NaN;
            try {
              const cs = readComputedStyleOnce(el);
              if (!cs) return NaN;
              const raw = String(cs.borderTopLeftRadius || cs.borderRadius || '').trim();
              if (!raw) return NaN;
              const v = parseFloat(raw);
              return Number.isFinite(v) ? v : NaN;
            } catch {
              return NaN;
            }
          };
          const containsStatusBar = (el) => Boolean(el?.querySelector?.('#composer-status-bar, .ag-csb-pane-clone'));
          const findInnerRoundedCard = (rootComp) => {
            if (!rootComp || typeof rootComp.querySelectorAll !== 'function') return null;
            const candidates = Array.from(rootComp.querySelectorAll('.surface-composer-card, form, div') || []);
            for (const ch of candidates) {
              if (!ch || ch === rootComp || containsStatusBar(ch)) continue;
              if (ch.closest?.('#composer-status-bar, .ag-csb-pane-clone, #ag-context-meter')) continue;
              const hasEditor = Boolean(ch.querySelector?.('[contenteditable="true"], textarea, [data-lexical-editor="true"]'));
              if (!hasEditor) continue;
              const rad = getRadiusPx(ch);
              if (ch.classList?.contains?.('surface-composer-card') || (Number.isFinite(rad) && rad >= 6)) {
                return ch;
              }
            }
            return null;
          };
          const DYN_TOOL_CARD_TESTID_RE = /(?:ask|question|elicitation|approval|permission|tool-call)/i;
          const DYN_QA_BTN_RE = /^(?:跳过|继续|提交|取消|Skip|Continue|Submit|Dismiss|Cancel|Next|Back|Previous)(?:\s*[↵↩⏎→←])?$/i;
          const DYN_MAIN_CHROME_RE = /\b(?:Orchestrator|Gemini|Claude|GPT|Planning|Fast|Auto)\b/i;
          const isToolCardComposer = (node) => {
            if (!node || node.nodeType !== 1) return false;
            try {
              let scan = node;
              let depth = 0;
              while (scan && scan.nodeType === 1 && depth < 14 && scan !== doc.body && scan !== doc.documentElement) {
                const tid = String(scan.getAttribute?.('data-testid') || '').trim().toLowerCase();
                if (tid === 'conversation-view') break;
                if (
                  tid === 'agent-response'
                  || tid === 'assistant-message'
                  || tid === 'user-message'
                  || tid === 'user-input-step'
                  || (tid && DYN_TOOL_CARD_TESTID_RE.test(tid))
                  || scan.getAttribute?.('data-turn-index') !== null
                  || scan.getAttribute?.('data-message-id') !== null
                  || scan.getAttribute?.('data-bubble-side') !== null
                  || scan.getAttribute?.('data-message-author-role') !== null
                ) {
                  return true;
                }
                scan = scan.parentElement;
                depth += 1;
              }
              let cur = node;
              let hops = 0;
              while (cur && cur.nodeType === 1 && hops < 8 && cur !== doc.body && cur !== doc.documentElement) {
                const tid = String(cur.getAttribute?.('data-testid') || '').trim().toLowerCase();
                if (tid === 'conversation-view' || tid === 'autoscroll-viewport') break;
                const btns = Array.from(cur.querySelectorAll?.('button') || []);
                const hasMainChrome = btns.some(b => {
                  const btid = String(b.getAttribute?.('data-testid') || '').trim().toLowerCase();
                  return btid === 'send-button' || btid.includes('model') || btid.includes('mode-selector');
                }) || btns.filter(b => DYN_MAIN_CHROME_RE.test(String(b.textContent || ''))).length >= 2;
                if (!hasMainChrome && typeof cur.querySelectorAll === 'function') {
                  const radios = cur.querySelectorAll('[role="radio"], [role="checkbox"], input[type="radio"], input[type="checkbox"]');
                  if (radios && radios.length >= 2) return true;
                  const hasQaBtn = btns.some(b => DYN_QA_BTN_RE.test(String(b.textContent || '').replace(/\s+/g, ' ').trim()));
                  if (hasQaBtn) {
                    if ((radios && radios.length >= 1) || cur.querySelector?.('[role="radiogroup"], [role="option"], [data-option-index]')) return true;
                    const badgeEls = Array.from(cur.querySelectorAll('span, div, button') || []);
                    const numberedBadges = new Set();
                    for (const el of badgeEls) {
                      if (el.children && el.children.length > 0) continue;
                      const txt = String(el.textContent || '').trim();
                      if (/^[1-9]$/.test(txt)) numberedBadges.add(txt);
                    }
                    if (numberedBadges.size >= 2) return true;
                  }
                }
                cur = cur.parentElement;
                hops += 1;
              }
            } catch { }
            return false;
          };
          const collectSafeInnerClearChildren = (cardEl) => {
            if (!cardEl || !cardEl.children) return;
            for (const ch of Array.from(cardEl.children)) {
              if (!ch || ch.nodeType !== 1) continue;
              const roleAttr = String(ch.getAttribute?.('role') || '').toLowerCase();
              if (ch.hasAttribute?.('data-mention-menu') || roleAttr === 'listbox' || roleAttr === 'menu') {
                if (ch.getAttribute?.('data-ag-dynbg-inner-clear') === 'true') {
                  staleInnerClear.add(ch);
                }
                continue;
              }
              const tag = String(ch.tagName || '').toUpperCase();
              if (tag !== 'FORM' && tag !== 'DIV') continue;
              let hasDecor = Boolean(ch.querySelector?.(':scope > canvas, :scope > img'));
              if (!hasDecor && typeof win?.getComputedStyle === 'function') {
                try {
                  const bgImg = String(readComputedStyleOnce(ch)?.backgroundImage || '');
                  if (bgImg && bgImg !== 'none') hasDecor = true;
                } catch { }
              }
              if (!hasDecor && (tag === 'FORM' || ch.querySelector?.('[contenteditable="true"], textarea, [data-lexical-editor="true"]'))) {
                nextInnerClear.add(ch);
              } else if (ch.getAttribute?.('data-ag-dynbg-inner-clear') === 'true') {
                staleInnerClear.add(ch);
              }
            }
          };
          const composers = doc.querySelectorAll('.surface-composer, .surface-composer-card, [data-testid="composer"], [data-testid="agent-input-box"], #antigravity\\.agentSidePanelInputBox');
          for (const comp of composers) {
            if (!comp || isInsideMessageSubtree(comp) || comp.closest?.('#ag-context-meter, [role="dialog"], .settings-modal-container')) continue;
            if (isToolCardComposer(comp)) continue;
            const rad = getRadiusPx(comp);
            const hasStatusBarInside = containsStatusBar(comp);
            const innerCard = (hasStatusBarInside || (Number.isFinite(rad) && rad < 4))
              ? findInnerRoundedCard(comp)
              : null;
            if (hasStatusBarInside) {
              nextHasCsb.add(comp);
            } else if (comp.getAttribute?.('data-ag-has-csb') === 'true') {
              staleHasCsb.add(comp);
            }
            if (hasStatusBarInside || innerCard) {
              nextChromes.set(comp, 'composer-outer');
              nextSurfaces.add(comp);
              if (innerCard) {
                nextChromes.set(innerCard, 'composer');
                collectSafeInnerClearChildren(innerCard);
              }
            } else if (!Number.isFinite(rad) || rad >= 4) {
              nextChromes.set(comp, 'composer');
              collectSafeInnerClearChildren(comp);
            } else {
              nextChromes.set(comp, 'composer-outer');
              nextSurfaces.add(comp);
            }
            let wrap = comp.parentElement;
            let wrapHops = 0;
            while (wrap && wrapHops < 3 && wrap !== doc.body && wrap !== doc.documentElement && wrap !== stageEl) {
              if (wrap.querySelector?.('[data-turn-index], [data-bubble-side], [data-testid="user-message"], [data-testid="assistant-message"]')) break;
              const wr = readRectOnce(wrap);
              const wRad = getRadiusPx(wrap);
              const wSquare = !Number.isFinite(wRad) || wRad < 6;
              if (wSquare && (!wr || wr.height <= 320) && containsStatusBar(wrap)) {
                nextSurfaces.add(wrap);
                if (!nextChromes.has(wrap)) nextChromes.set(wrap, 'composer-outer');
              }
              wrap = wrap.parentElement;
              wrapHops += 1;
            }
          }
        } catch { }
      }

      if (typeof doc.querySelectorAll === 'function') {
        try {
          const vpW = Number(win?.innerWidth || doc.documentElement?.clientWidth || 0);
          const isInTopRightZone = (r, maxRightSpan = 420, maxTop = 56, maxH = 64) => {
            if (!r || r.width <= 0 || r.height <= 0 || r.height > maxH || r.top > maxTop) return false;
            return vpW <= 0 || r.right >= vpW - maxRightSpan;
          };
          const isButtonLikeEl = (el) => {
            if (!el) return false;
            const tag = String(el.tagName || '').toUpperCase();
            if (tag === 'BUTTON' || tag === 'A') return true;
            return el.getAttribute?.('role') === 'button';
          };
          const getWrapRadiusPx = (el) => {
            if (!el || typeof win?.getComputedStyle !== 'function') return 0;
            try {
              const cs = readComputedStyleOnce(el);
              const v = parseFloat(String(cs?.borderTopLeftRadius || cs?.borderRadius || '0'));
              return Number.isFinite(v) ? v : 0;
            } catch {
              return 0;
            }
          };

          const wcoCandidates = doc.querySelectorAll(
            '[data-testid*="window-control" i], [class*="window-control" i], '
            + '[aria-label*="Minimize" i], [aria-label*="Maximize" i], [aria-label*="Restore" i], [aria-label*="Close" i], '
            + '[aria-label*="最小化"], [aria-label*="最大化"], [aria-label*="还原"], [aria-label*="關閉"], [aria-label*="关闭"]'
          );
          for (const node of wcoCandidates) {
            if (!node || node.closest?.('#ag-context-meter, [role="dialog"], .settings-modal-container, [data-testid="conversation-row-sidebar"], [role="navigation"], aside, .bg-sidebar')) continue;
            const nr = readRectOnce(node);
            if (!isInTopRightZone(nr, 260, 56, 56)) continue;
            const isExplicitWcoContainer = !isButtonLikeEl(node) && nr.width <= 220 && nr.height <= 56;
            if (isExplicitWcoContainer) {
              nextWcoBars.add(node);
            }
            let cur = node.parentElement;
            let hops = 0;
            while (cur && hops < 3 && cur !== doc.body && cur !== doc.documentElement && cur !== stageEl) {
              const cr = readRectOnce(cur);
              if (cr && cr.width <= 220 && cr.height <= 56 && isInTopRightZone(cr, 260, 56, 56)) {
                nextWcoBars.add(cur);
              } else {
                break;
              }
              cur = cur.parentElement;
              hops += 1;
            }
          }
          if (vpW > 0) {
            const topDivs = doc.querySelectorAll('header div, [data-testid="titlebar"] div, [data-testid="title-menu-bar"] div, .agy-shell > div:first-child div, body > div > div');
            for (const d of topDivs) {
              if (!d || nextWcoBars.has(d) || isButtonLikeEl(d) || isInsideMessageSubtree(d)) continue;
              if (d.closest?.('#ag-context-meter, [role="dialog"], .settings-modal-container')) continue;
              const dr = readRectOnce(d);
              if (!dr || dr.top > 8 || dr.right < vpW - 4 || dr.width < 72 || dr.width > 220 || dr.height < 24 || dr.height > 56) continue;
              const btnCnt = d.querySelectorAll?.('button, [role="button"]')?.length || 0;
              if (btnCnt >= 2 && btnCnt <= 4) {
                nextWcoBars.add(d);
              }
            }
          }

          const collectTopRightButtonWrappers = (btn) => {
            if (!btn || btn.closest?.('#ag-context-meter, [role="dialog"], .settings-modal-container, [role="navigation"], aside, .bg-sidebar')) return;
            let p = btn.parentElement;
            let hops = 0;
            while (p && hops < 2 && p !== doc.body && p !== doc.documentElement && p !== stageEl) {
              if (isButtonLikeEl(p) || nextWcoBars.has(p) || nextChromes.get(p) === 'topbar') break;
              const pr = readRectOnce(p);
              if (!pr || pr.width > 360 || pr.height > 64 || !isInTopRightZone(pr, 420, 56, 64)) break;
              const rad = getWrapRadiusPx(p);
              if (rad < 10) {
                const alreadyWrap = p.getAttribute?.('data-ag-dynbg-glass') === 'aux-toggle-wrap';
                if (alreadyWrap || hasOpaqueBgColor(p) || p === btn.parentElement) {
                  if (!nextGlass.has(p)) nextGlass.set(p, 'aux-toggle-wrap');
                }
              }
              p = p.parentElement;
              hops += 1;
            }
          };
          const explicitAuxBtns = doc.querySelectorAll('[data-testid="toggle-aux-sidebar"], [data-testid="toggle-maximize-pane"], [data-testid="window-controls-reserve"], [data-testid*="toggle-side-panel" i], [data-testid*="toggle-aux-pane" i]');
          for (const ab of explicitAuxBtns) {
            if (ab?.parentElement?.tagName === 'DIV') {
              nextTopCtrlWraps.add(ab.parentElement);
            }
            collectTopRightButtonWrappers(ab);
          }
          const topRightBtns = doc.querySelectorAll('button, [role="button"]');
          for (const b of topRightBtns) {
            if (!b || isInsideMessageSubtree(b) || b.closest?.('#ag-context-meter, #ag-om-main-capsule-host, #ag-classic-topbar-strip-host, #ag-session-status-pill-host, #ag-theme-tri-switch-host, [role="dialog"], [role="navigation"], aside, .bg-sidebar')) continue;
            const br = readRectOnce(b);
            if (!isInTopRightZone(br, 420, 56, 56)) continue;
            if (br.width > 240 || br.height < 16) continue;
            collectTopRightButtonWrappers(b);
          }
        } catch { }
      }

      if (isThinkingGlassNow && typeof doc.querySelectorAll === 'function') {
        try {
          const sidebarRoots = new Set();
          for (const [chromeEl, chromeRole] of nextChromes.entries()) {
            if (chromeRole === 'sidebar') sidebarRoots.add(chromeEl);
          }
          if (sidebarRoots.size === 0) {
            const fallbackSidebars = doc.querySelectorAll('[role="navigation"], [data-testid="sidebar"], aside, .bg-sidebar');
            for (const sb of fallbackSidebars) {
              if (!sb || sb.closest?.('#ag-context-meter, [data-side-panel-focus-scope], [data-aux-pane-focus-scope], [data-om-aux-stage], [data-side-panel-body]')) continue;
              sidebarRoots.add(sb);
            }
          }
          const isNodeHoveredNow = (el) => {
            try {
              return Boolean(el && typeof el.matches === 'function' && el.matches(':hover'));
            } catch {
              return false;
            }
          };
          const hasStaticActiveBgClass = (el) => {
            const tokens = String(el?.className || '').split(/\s+/).filter(Boolean);
            for (const tk of tokens) {
              if (tk.includes(':')) continue;
              if (
                tk === 'bg-sidebar-accent'
                || tk === 'bg-accent'
                || tk === 'bg-secondary'
                || tk === 'bg-muted'
                || tk === 'bg-surface-active'
                || tk === 'bg-surface-selected'
                || /^bg-\[var\(--(?:sidebar-accent|accent|secondary|muted|surface-active)/i.test(tk)
              ) {
                return true;
              }
            }
            return false;
          };
          const parseCompositeRouteRawSlots = (raw) => {
            const str = String(raw || '').trim();
            if (!str || str === '/' || str === 'default') return [];
            const cleaned = str.replace(/^#/, '').split(/[?#]/)[0].trim();
            if (!cleaned || cleaned === '/' || cleaned === 'default') return [];
            let segment = cleaned;
            const convMatch = cleaned.match(/(?:^|\/)c\/([^/?#]+)/i);
            if (convMatch && convMatch[1]) {
              segment = convMatch[1];
            } else if (cleaned.includes('/')) {
              const parts = cleaned.split('/').filter(Boolean);
              segment = parts.length > 0 ? parts[parts.length - 1] : '';
            }
            const decodedSegment = normalizeFocusToken(segment);
            if (!decodedSegment || decodedSegment === '/' || decodedSegment === 'default') return [];
            const slots = [];
            for (const piece of decodedSegment.split('+')) {
              const tok = normalizeFocusToken(piece);
              if (!tok || tok === '/' || tok === 'default' || tok === '__pending_new_session__') continue;
              slots.push(tok);
            }
            return slots;
          };
          const isPaneNodeVisibleReadOnly = (el) => {
            if (!el || el.hidden === true) return false;
            if (typeof el.getAttribute === 'function' && el.getAttribute('aria-hidden') === 'true') return false;
            const inlineDisplay = String(el.style?.display || '').trim().toLowerCase();
            if (inlineDisplay === 'none') return false;
            const inlineVis = String(el.style?.visibility || '').trim().toLowerCase();
            if (inlineVis === 'hidden') return false;
            if (typeof win?.getComputedStyle === 'function') {
              try {
                const cs = readComputedStyleOnce(el);
                if (cs) {
                  if (cs.display === 'none' || cs.visibility === 'hidden') return false;
                  if (cs.opacity !== undefined && cs.opacity !== '' && Number.parseFloat(String(cs.opacity)) <= 0.01) return false;
                }
              } catch { }
            }
            const r = readRectOnce(el);
            if (!r) return true;
            return r.width >= 1 && r.height >= 1;
          };
          const activeRouteTokenSet = (() => {
            const rawRouteSlots = parseCompositeRouteRawSlots(hostSignal.route);
            const routeNamedSlots = rawRouteSlots.filter((tok) => tok !== '_new');
            const locInfo = extractFocusedLocationInfo(doc, win);
            const rawLocSlots = [];
            for (const s of (locInfo.slots || [])) {
              for (const sub of parseCompositeRouteRawSlots(s)) {
                rawLocSlots.push(sub);
              }
            }
            const locNamedSlots = rawLocSlots.filter((tok) => tok !== '_new');

            let orderedSlots = [];
            if (rawRouteSlots.length > 1) {
              orderedSlots = rawRouteSlots.slice();
              if (rawLocSlots.length > 1 && routeNamedSlots.some((tok) => locNamedSlots.includes(tok))) {
                for (const tok of rawLocSlots) {
                  if (!orderedSlots.includes(tok)) orderedSlots.push(tok);
                }
              }
            } else if (routeNamedSlots.length === 1) {
              if (rawLocSlots.length > 1 && locNamedSlots.includes(routeNamedSlots[0])) {
                orderedSlots = rawLocSlots.slice();
              } else {
                orderedSlots = routeNamedSlots.slice();
              }
            } else {
              orderedSlots = rawLocSlots.slice();
            }
            if (orderedSlots.length === 0) return new Set();

            let taggedStageNodes = [];
            let leafConversationViews = [];
            try {
              const rawTagged = Array.from(doc.querySelectorAll(
                '[data-pane-id], [data-ag-pane-root], [data-cascade-id], [data-conversation-id], [data-session-id], [data-tab-id]'
              ) || []);
              taggedStageNodes = rawTagged.filter((node) => (
                node
                && !isExcludedHostNode(node)
                && !node.closest?.('[role="navigation"], [data-testid="sidebar"], aside, .bg-sidebar, [data-testid="conversation-row-sidebar"]')
              ));
              if (orderedSlots.length > 1) {
                const rawViews = Array.from(doc.querySelectorAll('[data-testid="conversation-view"]') || []).filter((node) => (
                  node
                  && !isExcludedHostNode(node)
                  && !node.closest?.('[role="navigation"], [data-testid="sidebar"], aside, .bg-sidebar')
                ));
                leafConversationViews = rawViews.filter((view) => (
                  !rawViews.some((other) => other !== view && elementContainsTarget(view, other))
                ));
              }
            } catch { }

            const visibleTokens = new Set();
            for (let idx = 0; idx < orderedSlots.length; idx += 1) {
              const tok = orderedSlots[idx];
              if (!tok || tok === '_new') continue;
              const explicitPanes = taggedStageNodes.filter((node) => nodeMatchesFocusedToken(node, tok));
              if (explicitPanes.length > 0) {
                if (explicitPanes.some((pane) => isPaneNodeVisibleReadOnly(pane))) {
                  visibleTokens.add(tok);
                }
                continue;
              }
              if (orderedSlots.length > 1 && leafConversationViews.length === orderedSlots.length) {
                if (isPaneNodeVisibleReadOnly(leafConversationViews[idx])) {
                  visibleTokens.add(tok);
                }
                continue;
              }
              visibleTokens.add(tok);
            }
            return visibleTokens;
          })();
          const ROW_CONV_TOKEN_ATTRS = ['data-conversation-id', 'data-cascade-id', 'data-session-id', 'data-thread-id', 'data-pane-id'];
          const hasMatchingActiveRouteAttr = (targetEl) => {
            if (!targetEl || activeRouteTokenSet.size === 0 || typeof targetEl.getAttribute !== 'function') return false;
            for (const attr of ROW_CONV_TOKEN_ATTRS) {
              const val = normalizeFocusToken(targetEl.getAttribute(attr));
              if (val && activeRouteTokenSet.has(val)) return true;
            }
            return false;
          };
          const isSidebarConversationRowSelected = (rowEl) => {
            if (!rowEl) return false;
            if (
              rowEl.getAttribute?.('aria-current') === 'page'
              || rowEl.getAttribute?.('data-active') === 'true'
              || rowEl.getAttribute?.('aria-selected') === 'true'
            ) {
              return true;
            }
            if (hasMatchingActiveRouteAttr(rowEl)) return true;
            const linkEl = rowEl.querySelector?.('a[href]');
            if (linkEl) {
              if (
                linkEl.getAttribute?.('aria-current') === 'page'
                || linkEl.getAttribute?.('data-active') === 'true'
                || linkEl.getAttribute?.('aria-selected') === 'true'
              ) {
                return true;
              }
              if (hasMatchingActiveRouteAttr(linkEl)) return true;
              if (activeRouteTokenSet.size > 0) {
                const href = String(linkEl.getAttribute?.('href') || '').trim();
                if (href) {
                  for (const hTok of parseCompositeRouteRawSlots(href)) {
                    if (hTok && hTok !== '_new' && activeRouteTokenSet.has(hTok)) {
                      return true;
                    }
                  }
                }
              }
            }
            return hasStaticActiveBgClass(rowEl);
          };

          for (const chromeEl of sidebarRoots) {
            const sbTargets = chromeEl.querySelectorAll?.('button, a, [role="button"], [data-testid="conversation-row-sidebar"]') || [];
            for (const node of sbTargets) {
              if (!node || node.closest?.('[role="dialog"], .settings-modal-container, .ag-sb-filter-wrap, [data-ag-sidebar-filter="bar"]')) continue;
              if (node.classList?.contains?.('ag-sb-filter-chip')) continue;
              let insideConversationRow = false;
              let rowAncestor = node.parentElement;
              while (rowAncestor && rowAncestor !== chromeEl) {
                if (rowAncestor.getAttribute?.('data-testid') === 'conversation-row-sidebar') {
                  insideConversationRow = true;
                  break;
                }
                rowAncestor = rowAncestor.parentElement;
              }
              if (insideConversationRow) continue;
              const nr = readRectOnce(node);
              if (nr && (nr.width < 18 || nr.height < 18)) continue;

              if (node.getAttribute?.('data-testid') === 'conversation-row-sidebar') {
                if (isSidebarConversationRowSelected(node)) {
                  nextGlass.set(node, 'chip');
                }
                continue;
              }

              const isSelectedNav = Boolean(
                node.getAttribute?.('aria-current') === 'page'
                || node.getAttribute?.('data-active') === 'true'
                || node.getAttribute?.('aria-selected') === 'true'
              );
              const txt = String(node.textContent || '').trim();
              const isNewChatBtn = /^(?:new\s+(?:chat|conversation|session)|\+?\s*新建会话|\+?\s*新對話)$/i.test(txt)
                || Boolean(node.getAttribute?.('data-testid') && /new.*(?:chat|conv|session)/i.test(node.getAttribute('data-testid')));
              const alreadyOwnGlass = node.getAttribute?.('data-ag-dynbg-glass') === 'chip';
              let isNativeOpaque = nativeOpaqueGlassEls.has(node);
              if (!isNativeOpaque && !alreadyOwnGlass && !isNodeHoveredNow(node) && hasOpaqueBgColor(node)) {
                nativeOpaqueGlassEls.add(node);
                isNativeOpaque = true;
              }
              if (isSelectedNav || isNewChatBtn || hasStaticActiveBgClass(node) || isNativeOpaque) {
                nextGlass.set(node, 'chip');
              }
            }
          }

          const headerContainers = new Set();
          const addSafeHeaderContainer = (el) => {
            if (!el || el === doc.body || el === doc.documentElement) return;
            if (el.closest?.('#ag-context-meter, [role="dialog"], [role="navigation"], [data-testid="sidebar"], aside, .bg-sidebar')) return;
            const r = readRectOnce(el);
            if (r && (r.height > 96 || r.height < 16)) return;
            headerContainers.add(el);
          };
          for (const h of nextHeaders) addSafeHeaderContainer(h);
          for (const [chromeEl, chromeRole] of nextChromes.entries()) {
            if (chromeRole === 'topbar') addSafeHeaderContainer(chromeEl);
          }
          const extraHeaders = doc.querySelectorAll('[data-testid="titlebar"], [data-testid="title-menu-bar"], [data-testid="conversation-header"], .conv-header, [class*="@container/titlebar"], header, .agy-shell > div:first-child');
          for (const eh of extraHeaders) addSafeHeaderContainer(eh);
          for (const capId of ['ag-om-main-capsule-host', 'ag-classic-topbar-strip-host']) {
            const capEl = doc.getElementById?.(capId);
            if (capEl?.parentElement) addSafeHeaderContainer(capEl.parentElement);
            if (capEl?.parentElement?.parentElement) addSafeHeaderContainer(capEl.parentElement.parentElement);
          }
          if (stageEl?.previousElementSibling) {
            addSafeHeaderContainer(stageEl.previousElementSibling);
          }
          const auxToggleBtns = doc.querySelectorAll('[data-testid="toggle-aux-sidebar"], [data-testid*="toggle-side-panel" i], [data-testid*="toggle-aux-pane" i]');
          for (const atb of auxToggleBtns) {
            if (!atb || atb.closest?.('#ag-context-meter, [role="dialog"]')) continue;
            nextGlass.set(atb, 'chip');
            const p1 = atb.parentElement;
            if (p1 && p1 !== doc.body && p1 !== doc.documentElement) {
              const pr1 = readRectOnce(p1);
              if (!pr1 || (pr1.width <= 120 && pr1.height <= 64)) {
                if (!nextGlass.has(p1)) nextGlass.set(p1, 'aux-toggle-wrap');
              }
              addSafeHeaderContainer(p1);
              if (p1.parentElement) addSafeHeaderContainer(p1.parentElement);
            }
          }
          const isInsideNextWcoBar = (el) => {
            let cur = el;
            while (cur && cur !== doc.body && cur !== doc.documentElement) {
              if (nextWcoBars.has(cur)) return true;
              cur = cur.parentElement;
            }
            return false;
          };
          for (const hc of headerContainers) {
            const hdrBtns = hc.querySelectorAll?.('button, [role="button"], [role="tab"], a') || [];
            for (const btn of hdrBtns) {
              if (!btn || isInsideNextWcoBar(btn) || btn.closest?.('#ag-context-meter, #ag-om-main-capsule-host, #ag-classic-topbar-strip-host, #ag-session-status-pill-host, #ag-theme-tri-switch-host, [data-testid="app-update-button"], [data-testid="manual-update-button"], [role="dialog"], [role="navigation"], [data-testid="sidebar"], aside, .bg-sidebar, [data-testid="conversation-row-sidebar"]')) continue;
              if (nextGlass.has(btn)) continue;
              const br = readRectOnce(btn);
              if (br && (br.width < 16 || br.height < 16 || br.width > 260)) continue;
              const isTopRightAction = Boolean(br && win?.innerWidth && br.right >= win.innerWidth - 380 && br.top <= 96);
              const alreadyOwnBtnGlass = btn.hasAttribute?.('data-ag-dynbg-glass');
              let isBtnNativeOpaque = nativeOpaqueGlassEls.has(btn);
              if (!isBtnNativeOpaque && !alreadyOwnBtnGlass && !isNodeHoveredNow(btn) && hasOpaqueBgColor(btn)) {
                nativeOpaqueGlassEls.add(btn);
                isBtnNativeOpaque = true;
              }
              if (isTopRightAction && br.width <= 140 && br.height <= 42) {
                nextGlass.set(btn, isBtnNativeOpaque ? 'chip' : 'chip-subtle');
              } else if (isBtnNativeOpaque) {
                nextGlass.set(btn, 'chip');
              }
            }
          }

          if (stageEl && typeof stageEl.querySelectorAll === 'function') {
            const userStepNodes = stageEl.querySelectorAll('[data-testid="user-input-step"], [data-testid="user-message"], [data-message-author-role="user"]');
            for (const step of userStepNodes) {
              if (!step || isInsideMessageSubtree(step, stageEl)) continue;
              const innerCards = step.querySelectorAll?.('div') || [];
              for (const card of innerCards) {
                if (!card || isInsideMessageSubtree(card, step) || card.closest?.('.surface-composer, .surface-composer-card, [data-testid="composer"], pre, code, button')) continue;
                const cr = readRectOnce(card);
                if (cr && (cr.width < 48 || cr.height < 24)) continue;
                if (hasOpaqueBgColor(card)) {
                  nextGlass.set(card, 'bubble');
                  break;
                }
              }
            }
          }
        } catch { }
      }

      for (const el of nextStageContent) {
        let needsStaticRel = false;
        try {
          const posNow = typeof win?.getComputedStyle === 'function' ? String(readComputedStyleOnce(el)?.position || '').trim().toLowerCase() : '';
          needsStaticRel = !posNow || posNow === 'static';
        } catch {
          needsStaticRel = false;
        }
        if (needsStaticRel) {
          nextStageStatic.add(el);
        }
      }
      for (const [el, role] of nextChromes.entries()) {
        if (role !== 'sidebar') continue;
        let needsSidebarStaticRel = false;
        try {
          const pos = typeof win?.getComputedStyle === 'function' ? readComputedStyleOnce(el)?.position : '';
          if (!pos || pos === 'static') needsSidebarStaticRel = true;
        } catch {
          needsSidebarStaticRel = true;
        }
        if (needsSidebarStaticRel) {
          nextSidebarStatic.add(el);
        }
      }

      for (const el of markedAncestors) {
        if (!nextAncestors.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-ancestor');
        }
      }
      for (const el of nextAncestors) {
        setDomAttrIfChanged(el, 'data-ag-dynbg-ancestor', 'true');
      }
      markedAncestors = Array.from(nextAncestors);

      for (const el of markedSurfaceEls) {
        if (!nextSurfaces.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-surface');
        }
        if (!nextStageContent.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-stage-content');
          removeDomAttrIfPresent(el, 'data-ag-dynbg-stage-static');
        }
      }
      for (const el of markedStageContentEls) {
        if (!nextStageContent.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-stage-content');
          removeDomAttrIfPresent(el, 'data-ag-dynbg-stage-static');
        }
      }
      for (const el of nextSurfaces) {
        setDomAttrIfChanged(el, 'data-ag-dynbg-surface', 'true');
      }
      for (const el of nextStageContent) {
        setDomAttrIfChanged(el, 'data-ag-dynbg-stage-content', 'true');
        if (nextStageStatic.has(el)) {
          setDomAttrIfChanged(el, 'data-ag-dynbg-stage-static', 'true');
        } else {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-stage-static');
        }
      }
      markedSurfaceEls = Array.from(nextSurfaces);
      markedStageContentEls = Array.from(nextStageContent);

      for (const el of markedFadeMaskEls) {
        if (!nextFadeMasks.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-fade-mask');
        }
      }
      for (const el of nextFadeMasks) {
        setDomAttrIfChanged(el, 'data-ag-dynbg-fade-mask', 'true');
      }
      markedFadeMaskEls = Array.from(nextFadeMasks);

      for (const el of markedHeaderEls) {
        if (!nextHeaders.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-header');
        }
      }
      for (const el of nextHeaders) {
        setDomAttrIfChanged(el, 'data-ag-dynbg-header', 'true');
      }
      markedHeaderEls = Array.from(nextHeaders);

      for (const el of markedChromeEls) {
        if (!nextChromes.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-chrome');
          removeDomAttrIfPresent(el, 'data-ag-dynbg-sidebar-static');
        }
      }
      for (const [el, role] of nextChromes.entries()) {
        setDomAttrIfChanged(el, 'data-ag-dynbg-chrome', role);
        if (role === 'sidebar' && nextSidebarStatic.has(el)) {
          setDomAttrIfChanged(el, 'data-ag-dynbg-sidebar-static', 'true');
        } else {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-sidebar-static');
        }
      }
      markedChromeEls = Array.from(nextChromes.keys());

      for (const el of markedGlassEls) {
        if (!nextGlass.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-glass');
        }
      }
      for (const [el, kind] of nextGlass.entries()) {
        setDomAttrIfChanged(el, 'data-ag-dynbg-glass', kind);
      }
      markedGlassEls = Array.from(nextGlass.keys());

      for (const el of markedWcoBarEls) {
        if (!nextWcoBars.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-wco-bar');
        }
      }
      for (const el of nextWcoBars) {
        setDomAttrIfChanged(el, 'data-ag-dynbg-wco-bar', 'true');
      }
      markedWcoBarEls = Array.from(nextWcoBars);

      for (const el of markedHasCsbEls) {
        if (!nextHasCsb.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-has-csb');
        }
      }
      for (const el of staleHasCsb) {
        if (!nextHasCsb.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-has-csb');
        }
      }
      for (const el of nextHasCsb) {
        setDomAttrIfChanged(el, 'data-ag-has-csb', 'true');
      }
      markedHasCsbEls = Array.from(nextHasCsb);

      for (const el of markedInnerClearEls) {
        if (!nextInnerClear.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-inner-clear');
        }
      }
      for (const el of staleInnerClear) {
        if (!nextInnerClear.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-dynbg-inner-clear');
        }
      }
      for (const el of nextInnerClear) {
        setDomAttrIfChanged(el, 'data-ag-dynbg-inner-clear', 'true');
      }
      markedInnerClearEls = Array.from(nextInnerClear);

      for (const el of markedTopCtrlWrapEls) {
        if (!nextTopCtrlWraps.has(el)) {
          removeDomAttrIfPresent(el, 'data-ag-top-ctrl-wrap');
        }
      }
      for (const el of nextTopCtrlWraps) {
        setDomAttrIfChanged(el, 'data-ag-top-ctrl-wrap', 'true');
      }
      markedTopCtrlWrapEls = Array.from(nextTopCtrlWraps);
    }

    function syncWelcomeDimEffect(stageEl) {
      if (markedWelcomeDimEl) {
        try { markedWelcomeDimEl.removeAttribute?.('data-ag-dynbg-welcome-dim'); } catch { }
        markedWelcomeDimEl = null;
      }
      if (!isVisuallyActive() || activeState !== 'typing' || !stageEl) return;
      try {
        const heading = stageEl.querySelector?.('h1, [data-testid="welcome-heading"], .w-center');
        if (heading && !heading.closest?.('form, .surface-composer, [data-testid="composer"]')) {
          heading.setAttribute?.('data-ag-dynbg-welcome-dim', 'true');
          markedWelcomeDimEl = heading;
        }
      } catch { }
    }

    function ensureStyleOnly() {
      if (!doc || !doc.head) return false;
      if (!styleEl || !styleEl.isConnected) {
        styleEl = doc.getElementById?.(DYNAMIC_BG_STYLE_TAG_ID) || null;
        if (!styleEl) {
          styleEl = doc.createElement('style');
          styleEl.id = DYNAMIC_BG_STYLE_TAG_ID;
          styleEl.setAttribute('data-ag-dynamic-bg', 'true');
          styleEl.textContent = buildRuntimeStylesCss();
          doc.head.appendChild(styleEl);
        }
      }
      return true;
    }

    function ensureStyleAndCanvas() {
      if (!doc || !doc.head || !doc.body) return false;
      ensureStyleOnly();
      if (!canvasEl || !canvasEl.isConnected) {
        const existingCanvas = doc.getElementById?.(DYNAMIC_BG_CANVAS_ID) || null;
        if (existingCanvas && !surfaceEngine) {
          try {
            existingCanvas.width = 0;
            existingCanvas.height = 0;
            existingCanvas.remove?.();
          } catch { }
          canvasEl = null;
        } else {
          canvasEl = existingCanvas;
        }
        if (!canvasEl) {
          canvasEl = doc.createElement('canvas');
          canvasEl.id = DYNAMIC_BG_CANVAS_ID;
          canvasEl.setAttribute('data-ag-dynamic-bg', 'true');
          canvasEl.setAttribute('aria-hidden', 'true');
          if (doc.body.firstChild) {
            doc.body.insertBefore(canvasEl, doc.body.firstChild);
          } else {
            doc.body.appendChild(canvasEl);
          }
          bindCanvasContextEvents(canvasEl);
          initRendererContext();
          hasPaintedSinceMount = false;
          canvasNeedsPaint = true;
        }
      }
      return true;
    }

    function releaseWebGLResources(opts = {}) {
      try { surfaceEngine?.release?.(opts); } catch { }
      surfaceEngine = null;
      rendererMode = 'idle';
    }

    function initRendererContext() {
      releaseWebGLResources({ loseContext: false });
      if (!canvasEl) return;
      surfaceEngine = createDynamicBgSurfaceEngine(canvasEl, {
        document: doc,
        fallbackHostEl: canvasEl.parentElement || doc?.body || null
      });
      rendererMode = surfaceEngine.init();
    }

    function onWebGLContextLost(ev) {
      if (surfaceEngine) {
        rendererMode = surfaceEngine.handleContextLost(ev);
      } else {
        rendererMode = 'idle';
      }
      canvasNeedsPaint = true;
      if (isCanvasRenderActive() && !isDocumentHiddenNow()) {
        surfaceEngine?.syncViewport?.();
        renderSingleFrame(nowMsFn());
      }
    }

    function onWebGLContextRestored() {
      if (disposed || !isVisuallyActive() || !canvasEl) return;
      if (surfaceEngine) {
        rendererMode = surfaceEngine.handleContextRestored();
      } else {
        initRendererContext();
      }
      canvasNeedsPaint = true;
      syncCanvasBoundsNow(true);
      surfaceEngine?.syncViewport?.();
      if (canvasNeedsPaint && isCanvasRenderActive() && !isDocumentHiddenNow()) {
        renderSingleFrame(nowMsFn());
      }
      maybeWakeRaf();
    }

    function bindCanvasContextEvents(el) {
      if (!el || typeof el.addEventListener !== 'function') return;
      el.addEventListener('webglcontextlost', onWebGLContextLost, false);
      el.addEventListener('webglcontextrestored', onWebGLContextRestored, false);
    }

    function clearTypingBurstTimer() {
      if (typingBurstTimer !== null) {
        try {
          if (typeof win?.clearTimeout === 'function') win.clearTimeout(typingBurstTimer);
          else clearTimeout(typingBurstTimer);
        } catch { }
        typingBurstTimer = null;
      }
    }

    function clearTypingBurstState(opts = {}) {
      clearTypingBurstTimer();
      const wasBurst = typingBurstActive;
      typingBurstActive = false;
      imeComposingActive = false;
      typingBurstExpiresAtMs = 0;
      removeDomAttrIfPresent(doc?.documentElement, DYNAMIC_BG_TYPING_BURST_ATTR);
      if (wasBurst && opts.wakeRaf === true && !disposed && isVisuallyActive() && isCanvasRenderActive() && !isDocumentHiddenNow()) {
        maybeWakeRaf();
      }
    }

    function releaseActiveCanvasSurface(reason = 'idle_done') {
      stopRaf(reason);
      clearDurationExpiryTimer();
      clearTypingBurstState({ wakeRaf: false });
      disconnectResizeObserver();
      clearDomSurfaceMarks();
      clearRootClassesAndVars();
      if (canvasEl) {
        try {
          canvasEl.removeEventListener?.('webglcontextlost', onWebGLContextLost, false);
          canvasEl.removeEventListener?.('webglcontextrestored', onWebGLContextRestored, false);
        } catch { }
      }
      releaseWebGLResources({ loseContext: true });
      if (canvasEl) {
        try {
          canvasEl.width = 0;
          canvasEl.height = 0;
        } catch { }
        try {
          canvasEl.remove?.();
        } catch { }
        canvasEl = null;
      }
      canvasNeedsPaint = false;
      hasPaintedSinceMount = false;
      lastCanvasBox = { left: -1, top: -1, width: -1, height: -1, dpr: -1 };
    }

    function teardownStyleAndCanvas() {
      stopLivePollTimer();
      releaseActiveCanvasSurface('disabled');
      restoreColorLogo();
      if (styleEl) {
        try { styleEl.remove?.(); } catch { }
        styleEl = null;
      }
    }

    function cancelResizeBatchRaf() {
      resizeBatchPending = false;
      if (resizeBatchRafId !== null) {
        try {
          if (typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(resizeBatchRafId);
          else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(resizeBatchRafId);
          else clearTimeout(resizeBatchRafId);
        } catch { }
        resizeBatchRafId = null;
      }
    }

    function cancelNotifyBoundsRaf() {
      notifyBoundsPending = false;
      if (notifyBoundsRafId !== null) {
        try {
          if (typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(notifyBoundsRafId);
          else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(notifyBoundsRafId);
          else clearTimeout(notifyBoundsRafId);
        } catch { }
        notifyBoundsRafId = null;
      }
    }

    function stopBoundsChase() {
      if (boundsChaseRafId !== null) {
        try {
          if (typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(boundsChaseRafId);
          else clearTimeout(boundsChaseRafId);
        } catch { }
        boundsChaseRafId = null;
      }
      boundsChaseDeadlineMs = 0;
      boundsChaseStableFrames = 0;
    }

    function disconnectResizeObserver() {
      cancelResizeBatchRaf();
      cancelNotifyBoundsRaf();
      if (boundsThrottleTimer) {
        clearTimeout(boundsThrottleTimer);
        boundsThrottleTimer = null;
      }
      stopBoundsChase();
      if (resizeObserver) {
        try { resizeObserver.disconnect?.(); } catch { }
        resizeObserver = null;
      }
      observedStageEl = null;
      observedLayoutEls = [];
    }

    function onStageResizeObserved() {
      if (disposed || isDocumentHiddenNow() || !isCanvasRenderActive()) return;
      if (resizeBatchRafId !== null) {
        resizeBatchPending = true;
        return;
      }
      handleLiveLayoutBoundsChange(true);
      const reqFn = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (reqFn) {
        resizeBatchRafId = reqFn(() => {
          resizeBatchRafId = null;
          if (!resizeBatchPending) return;
          resizeBatchPending = false;
          if (disposed || isDocumentHiddenNow() || !isCanvasRenderActive()) return;
          handleLiveLayoutBoundsChange(true);
        });
      }
    }

    function ensureStageResizeObserver(stageEl) {
      if (!isCanvasRenderActive() || isDocumentHiddenNow()) {
        disconnectResizeObserver();
        return;
      }
      const rawLayoutEls = [
        stageEl,
        stageEl?.parentElement,
        stageEl?.parentElement?.parentElement,
        doc?.querySelector?.('[data-testid="sidebar-split"]'),
        doc?.querySelector?.('[data-testid="sidebar-split"]')?.firstElementChild,
        doc?.querySelector?.('[data-testid="aux-pane-split"]'),
        doc?.querySelector?.('[role="navigation"]'),
        doc?.querySelector?.('aside#host-sidebar, [data-testid="sidebar"], [data-sidebar], .bg-sidebar')
      ];
      const layoutEls = [];
      for (const el of rawLayoutEls) {
        if (el && el !== doc?.body && el !== doc?.documentElement && !layoutEls.includes(el)) {
          layoutEls.push(el);
        }
      }
      const sameEls = observedStageEl === stageEl && resizeObserver
        && layoutEls.length === observedLayoutEls.length
        && layoutEls.every((el, idx) => el === observedLayoutEls[idx]);
      if (sameEls) return;
      disconnectResizeObserver();
      observedStageEl = stageEl || null;
      observedLayoutEls = layoutEls;
      const RO = win?.ResizeObserver || (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);
      if (!RO || !observedStageEl) return;
      try {
        resizeObserver = new RO(() => {
          onStageResizeObserved();
        });
        for (const el of layoutEls) {
          try { resizeObserver.observe(el); } catch { }
        }
      } catch {
        resizeObserver = null;
      }
    }

    function startBoundsTransitionChase(durationMs = DYNAMIC_BG_BOUNDS_CHASE_MAX_MS) {
      if (disposed || !isCanvasRenderActive() || isDocumentHiddenNow()) return;
      const now = nowMsFn();
      boundsChaseDeadlineMs = Math.max(boundsChaseDeadlineMs, now + durationMs);
      boundsChaseStableFrames = 0;
      if (boundsChaseRafId !== null) return;
      const scheduleChase = (cb) => (
        typeof win?.requestAnimationFrame === 'function'
          ? win.requestAnimationFrame(cb)
          : setTimeout(() => cb(nowMsFn()), 16)
      );
      const step = () => {
        boundsChaseRafId = null;
        if (disposed || !isCanvasRenderActive() || isDocumentHiddenNow()) {
          stopBoundsChase();
          return;
        }
        const changed = syncCanvasBoundsNow(false, { allowDeferredBufferResize: true });
        if (changed) {
          boundsChaseStableFrames = 0;
        } else {
          boundsChaseStableFrames += 1;
        }
        if (boundsChaseStableFrames >= 4 || nowMsFn() >= boundsChaseDeadlineMs) {
          syncCanvasBoundsNow(false, { allowDeferredBufferResize: false });
          stopBoundsChase();
          return;
        }
        boundsChaseRafId = scheduleChase(step);
      };
      boundsChaseRafId = scheduleChase(step);
    }

    function handleLiveLayoutBoundsChange(chaseTransition = false) {
      if (isDocumentHiddenNow() || !isCanvasRenderActive()) return;
      if (activeState === 'done' && rafId === null && getMaxWeight() <= DYNAMIC_BG_IDLE_EPSILON) {
        return;
      }
      syncCanvasBoundsNow(false, { allowDeferredBufferResize: true });
      if (chaseTransition) {
        startBoundsTransitionChase(DYNAMIC_BG_BOUNDS_CHASE_MAX_MS);
      }
      if (boundsThrottleTimer) {
        clearTimeout(boundsThrottleTimer);
      }
      boundsThrottleTimer = setTimeout(() => {
        boundsThrottleTimer = null;
        if (isDocumentHiddenNow() || !isCanvasRenderActive()) return;
        if (activeState === 'done' && rafId === null && getMaxWeight() <= DYNAMIC_BG_IDLE_EPSILON) {
          return;
        }
        syncCanvasBoundsNow(false, { allowDeferredBufferResize: false });
        if (activeState === 'entrance' && entranceSettled && rafId === null && canvasNeedsPaint) {
          renderSingleFrame(nowMsFn());
        }
      }, DYNAMIC_BG_BOUNDS_DEBOUNCE_MS);
    }

    function scheduleBoundsSync() {
      handleLiveLayoutBoundsChange(false);
    }

    function performLayoutBoundsNotify() {
      if (disposed || !started || !cfg.dynamicBgEnabled || isDocumentHiddenNow()) return false;
      if (!isCanvasRenderActive()) return false;
      const curStage = resolveChatStageElement(doc, getMainStageEl, win);
      const hasDetachedObservedEl = observedLayoutEls.some((el) => el && el.isConnected === false);
      if (curStage && (curStage !== observedStageEl || hasDetachedObservedEl)) {
        applyDomSurfaceMarks(curStage);
        ensureStageResizeObserver(curStage);
      }
      handleLiveLayoutBoundsChange(true);
      return true;
    }

    function notifyLayoutBoundsChanged() {
      if (disposed || !started || !cfg.dynamicBgEnabled || isDocumentHiddenNow()) return false;
      if (!isCanvasRenderActive()) return false;
      if (notifyBoundsRafId !== null) {
        notifyBoundsPending = true;
        return true;
      }
      performLayoutBoundsNotify();
      const reqFn = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (reqFn) {
        notifyBoundsRafId = reqFn(() => {
          notifyBoundsRafId = null;
          if (!notifyBoundsPending) return;
          notifyBoundsPending = false;
          performLayoutBoundsNotify();
        });
      }
      return true;
    }

    function getCurrentRenderDpr() {
      return resolveEffectiveDprForPolicy(win?.devicePixelRatio, cfg.dynamicBgPerfPolicy, activeState, weights);
    }

    function syncCanvasBoundsNow(force = false, opts = {}) {
      if (!canvasEl || !isCanvasRenderActive()) return false;
      if (isDocumentHiddenNow()) {
        canvasNeedsPaint = true;
        return false;
      }
      const dpr = getCurrentRenderDpr();
      const vw = Number(win?.innerWidth) || 1280;
      const vh = Number(win?.innerHeight) || 800;

      let left = 0;
      let top = 0;
      let width = vw;
      let height = vh;

      const useFullViewport = isFullImmersiveThinkingNow();
      if (!useFullViewport) {
        const liveStage = resolveChatStageElement(doc, getMainStageEl, win);
        const stageEl = (liveStage && liveStage.isConnected !== false) ? liveStage : observedStageEl;
        if (stageEl && stageEl !== observedStageEl) {
          applyDomSurfaceMarks(stageEl);
          ensureStageResizeObserver(stageEl);
        }
        const r = safeRect(stageEl);
        if (r && r.width >= 160 && r.height >= 120) {
          let mergedTop = r.top;
          try {
            const assoc = findStageAssociatedHeaders(doc, stageEl);
            const headerRects = [];
            for (const h of assoc.headers) {
              const hr = safeRect(h);
              if (!hr || hr.width < 120 || hr.height < 14 || hr.height > 96) continue;
              if (hr.top < -2 || hr.top >= r.top + 4) continue;
              const overlapLeft = Math.max(hr.left, r.left);
              const overlapRight = Math.min(hr.left + hr.width, r.left + r.width);
              const horizOverlap = overlapRight - overlapLeft;
              const widthAligned = (Math.abs(hr.left - r.left) <= 48 && Math.abs(hr.width - r.width) <= 96)
                || (hr.width >= r.width * 0.45 && horizOverlap >= Math.min(hr.width, r.width) * 0.45);
              if (!widthAligned) continue;
              headerRects.push({
                top: Math.max(0, hr.top),
                bottom: hr.top + hr.height,
                height: hr.height
              });
            }
            headerRects.sort((a, b) => (b.bottom - a.bottom) || (b.top - a.top));
            let progressed = true;
            while (progressed) {
              progressed = false;
              for (const hr of headerRects) {
                if (hr.top >= mergedTop) continue;
                const gapToMerged = mergedTop - hr.bottom;
                const totalStackHeight = r.top - hr.top;
                if (gapToMerged <= 36 && totalStackHeight <= 160) {
                  mergedTop = Math.min(mergedTop, hr.top);
                  progressed = true;
                }
              }
            }
            if (mergedTop > 0 && mergedTop <= 6 && r.top <= 160) {
              mergedTop = 0;
            }
          } catch { }
          const rawLeft = Math.max(0, Math.floor(r.left));
          const rawTop = Math.max(0, Math.floor(mergedTop));
          const rawRight = Math.min(vw, Math.ceil(r.left + r.width));
          const rawBottom = Math.min(vh, Math.ceil(r.top + r.height));
          left = rawLeft <= 2 ? 0 : rawLeft;
          top = rawTop <= 2 ? 0 : rawTop;
          const snappedRight = (vw - rawRight) <= 2 ? vw : rawRight;
          const snappedBottom = (vh - rawBottom) <= 2 ? vh : rawBottom;
          width = Math.max(1, snappedRight - left);
          height = Math.max(1, snappedBottom - top);
        }
      }

      const targetW = Math.max(1, Math.floor(width * dpr));
      const targetH = Math.max(1, Math.floor(height * dpr));
      const boxChanged = Math.abs(left - lastCanvasBox.left) >= 1
        || Math.abs(top - lastCanvasBox.top) >= 1
        || Math.abs(width - lastCanvasBox.width) >= 1
        || Math.abs(height - lastCanvasBox.height) >= 1
        || Math.abs(dpr - lastCanvasBox.dpr) >= 0.01;
      const bufferNeedsResize = canvasEl.width !== targetW || canvasEl.height !== targetH;

      let clipPathChanged = false;
      if (canvasEl.style) {
        let nextClipPath = '';
        try {
          const holes = doc?.querySelectorAll?.('[data-browser-hole]:not([data-browser-hole="false"])') || [];
          for (const hole of holes) {
            const hr = isVisibleBrowserHoleNode(hole, win);
            if (!hr) continue;
            const hl = Math.max(0, Math.floor(hr.left - left));
            const ht = Math.max(0, Math.floor(hr.top - top));
            const hRight = Math.min(width, Math.ceil(hr.left + hr.width - left));
            const hBottom = Math.min(height, Math.ceil(hr.top + hr.height - top));
            if (hRight > hl && hBottom > ht) {
              nextClipPath = `polygon(evenodd, 0px 0px, ${width}px 0px, ${width}px ${height}px, 0px ${height}px, 0px 0px, ${hl}px ${ht}px, ${hRight}px ${ht}px, ${hRight}px ${hBottom}px, ${hl}px ${hBottom}px, ${hl}px ${ht}px)`;
              break;
            }
          }
        } catch { }
        if ((canvasEl.style.clipPath || '') !== nextClipPath) {
          canvasEl.style.clipPath = nextClipPath;
          clipPathChanged = true;
          surfaceEngine?.syncViewport?.();
        }
      }

      if (!force && !boxChanged && !bufferNeedsResize) return clipPathChanged;
      const prevWidth = lastCanvasBox.width;
      const prevHeight = lastCanvasBox.height;
      lastCanvasBox = { left, top, width, height, dpr };

      if (canvasEl.style) {
        const nextLeft = `${left}px`;
        const nextTop = `${top}px`;
        const nextWidth = `${width}px`;
        const nextHeight = `${height}px`;
        if (canvasEl.style.left !== nextLeft) canvasEl.style.left = nextLeft;
        if (canvasEl.style.top !== nextTop) canvasEl.style.top = nextTop;
        if (canvasEl.style.width !== nextWidth) canvasEl.style.width = nextWidth;
        if (canvasEl.style.height !== nextHeight) canvasEl.style.height = nextHeight;
      }

      if (bufferNeedsResize) {
        const now = nowMsFn();
        const isLargeJump = prevWidth <= 0
          || prevHeight <= 0
          || Math.abs(width - prevWidth) >= 80
          || Math.abs(height - prevHeight) >= 80;
        const canResizeNow = force
          || !opts.allowDeferredBufferResize
          || isLargeJump
          || (now - lastBufferResizeMs) >= DYNAMIC_BG_BOUNDS_DEBOUNCE_MS;
        if (canResizeNow) {
          lastBufferResizeMs = now;
          canvasEl.width = targetW;
          canvasEl.height = targetH;
          canvasNeedsPaint = true;
          surfaceEngine?.syncViewport?.();
          if (opts.skipImmediateRender !== true) {
            renderSingleFrame(now);
          }
        }
        return true;
      }
      if (boxChanged) {
        surfaceEngine?.syncViewport?.();
      }
      return boxChanged;
    }

    function syncRootClasses() {
      const rootEl = doc?.documentElement;
      if (!rootEl || !rootEl.classList) return;
      const active = isCanvasRenderActive();
      const fullImmersive = isFullImmersiveThinkingNow();
      const thinkingNow = active && (
        activeState === 'thinking'
        || activeState === 'answering'
        || weights.thinking > 0.08
        || weights.answering > 0.08
        || fullImmersive
      );
      const prevActive = Boolean(rootEl.classList.contains('ag-dynbg-active'));
      if (rootEl.getAttribute?.('data-ag-browser-hole-active') === 'true' && !hasRealVisibleBrowserHole(doc, win)) {
        try { rootEl.removeAttribute?.('data-ag-browser-hole-active'); } catch { }
      }
      rootEl.classList.toggle('ag-dynbg-active', active);
      rootEl.classList.toggle('ag-dynbg-thinking', thinkingNow);
      if (prevActive !== active) {
        try {
          if (typeof win?.dispatchEvent === 'function' && typeof win?.CustomEvent === 'function') {
            win.dispatchEvent(new win.CustomEvent('ag-dynbg-active-changed', { detail: { active } }));
          }
        } catch { }
      }
      rootEl.classList.toggle('ag-dynbg-light', Boolean(isLightTheme));
      rootEl.classList.toggle('ag-dynbg-scope-canvas', active && !fullImmersive);
      rootEl.classList.toggle('ag-dynbg-scope-full', active && cfg.dynamicBgScope === 'full');
      rootEl.classList.toggle('ag-dynbg-full-immersive', active && fullImmersive);
      rootEl.classList.toggle('ag-dynbg-ambient-tint', active && cfg.dynamicBgAmbientTint);
      rootEl.classList.toggle('ag-dynbg-translucent-bubbles', active && cfg.dynamicBgTranslucentBubbles);
      const dynHostTargets = new Set();
      for (const hostId of [
        'ag-theme-tri-switch-host',
        'ag-session-status-pill-host',
        'ag-om-main-capsule-host',
        'ag-classic-topbar-strip-host',
        'ag-context-meter',
        'ag-context-meter-radial-host'
      ]) {
        try {
          const el = doc?.getElementById?.(hostId);
          if (el) dynHostTargets.add(el);
        } catch { }
      }
      try {
        const extraHosts = doc?.querySelectorAll?.('[data-dock="aux"], [data-ag-context-meter-host="true"]');
        if (extraHosts) for (const el of extraHosts) dynHostTargets.add(el);
      } catch { }
      for (const el of dynHostTargets) {
        try {
          if (!el) continue;
          if (thinkingNow) {
            if (el.getAttribute('data-dynbg-thinking') !== 'true') el.setAttribute('data-dynbg-thinking', 'true');
          } else if (el.hasAttribute('data-dynbg-thinking')) {
            el.removeAttribute('data-dynbg-thinking');
          }
          if (active) {
            if (el.getAttribute('data-dynbg-active') !== 'true') el.setAttribute('data-dynbg-active', 'true');
            const scopeVal = (fullImmersive || cfg.dynamicBgScope === 'full') ? 'full' : 'canvas';
            if (el.getAttribute('data-dynbg-scope') !== scopeVal) el.setAttribute('data-dynbg-scope', scopeVal);
          } else {
            if (el.hasAttribute('data-dynbg-active')) el.removeAttribute('data-dynbg-active');
            if (el.hasAttribute('data-dynbg-scope')) el.removeAttribute('data-dynbg-scope');
          }
        } catch { }
      }
      if (!active || !cfg.dynamicBgAmbientTint) {
        try {
          rootEl.style?.removeProperty?.('--ag-aurora-rgb');
          rootEl.style?.removeProperty?.('--ag-aurora-alpha');
        } catch { }
      }
    }

    function countUserMessagesInStage(stageEl) {
      const scope = stageEl || doc;
      if (!scope || typeof scope.querySelectorAll !== 'function') return 0;
      try {
        const msgs = scope.querySelectorAll(
          '[data-testid="user-message"], [data-testid="user-input-step"], [data-testid="user-message-bubble"], '
          + '[data-message-author-role="user"], [data-bubble-side="user"], [data-turn-index]'
        );
        return msgs ? msgs.length : 0;
      } catch {
        return 0;
      }
    }

    function computeDesiredState(stageEl, opts = {}) {
      if (forcedStateForTest && VALID_STATES.includes(forcedStateForTest)) {
        return { state: forcedStateForTest, pulseEntrance: forcedStateForTest === 'entrance' && opts.forceEntrancePulse === true };
      }
      if (!isVisuallyActive()) return { state: 'done', pulseEntrance: false };

      const phase = String(hostSignal.phase || 'idle');
      const domThinking = detectDomThinkingIndicator(doc, stageEl);
      const curRoute = String(hostSignal.route || '').trim();
      const userMsgCount = countUserMessagesInStage(stageEl);
      const hasForkBanner = hasAssociatedForkBanner(doc, stageEl);
      const isEmptyWelcomeNow = detectEmptyWelcomeSession(doc, stageEl, hostSignal);

      const rawGenerating = phase === 'waiting' || phase === 'streaming' || Boolean(hostSignal.isGenerating) || domThinking || hostSignal.isThinking === true;
      const hasForegroundEvidence = userMsgCount > 0
        || hostSignal.isEmptyWelcome === false
        || Boolean(domThinking)
        || hasForkBanner
        || Boolean(curRoute && !isEmptyWelcomeNow)
        || (!isEmptyWelcomeNow && (hostSignal.isThinking === true || phase === 'waiting'));
      const isGeneratingNow = rawGenerating && hasForegroundEvidence && !hostSignal.aborted && !hostSignal.failed;
      const isPureThinking = isGeneratingNow && (
        hostSignal.isThinking === true
        || domThinking
        || phase === 'waiting'
        || (phase !== 'streaming' && Boolean(hostSignal.isGenerating))
      );
      const isAnsweringNow = isGeneratingNow && !isPureThinking;

      const isWelcome = !isGeneratingNow && isEmptyWelcomeNow;

      if (isWelcome) {
        const nowTs = nowMsFn();
        const isColdStart = !coldStartHandled;
        const explicitNew = Boolean(opts.explicitNewSession || hostSignal.newSession) && (nowTs - lastNewSessionTs > 450);
        const allowNewSessionDot = cfg.dynamicBgDotTrigger !== 'cold_only';
        const shouldStartEntrance = isColdStart || (explicitNew && allowNewSessionDot);

        if (shouldStartEntrance) {
          const reason = isColdStart ? 'cold_start' : 'new_session';
          coldStartHandled = true;
          inEmptyWelcomeSession = true;
          entranceSettled = false;
          lastNewSessionTs = nowTs;
          entranceTriggerCount += 1;
          entranceLog.push({
            seq: entranceTriggerCount,
            reason,
            route: curRoute || '__welcome__',
            ts: nowTs
          });
        } else {
          coldStartHandled = true;
          inEmptyWelcomeSession = true;
          const settleDurSec = Math.max(cfg.dynamicBgDotDuration, 0.8) + DYNAMIC_BG_ENTRANCE_SETTLE_PAD_SEC;
          if (explicitNew && !allowNewSessionDot) {
            lastNewSessionTs = nowTs;
            entranceStartSec = (nowTs * 0.001) - (settleDurSec + 0.5);
            entranceSettled = false;
          } else if (!opts.forceEntrancePulse && (nowTs - lastNewSessionTs) > settleDurSec * 1000) {
            entranceSettled = true;
          }
        }
        playbackPhase = 'armed';
        const hasTyping = detectComposerInputText(doc, stageEl);
        if (hasTyping) {
          return { state: 'typing', pulseEntrance: false };
        }
        return { state: 'entrance', pulseEntrance: shouldStartEntrance };
      }

      coldStartHandled = true;
      inEmptyWelcomeSession = false;
      entranceSettled = false;

      if (curRoute) {
        migratePendingSessionState(curRoute);
      }
      const sessKey = curRoute || PENDING_NEW_ROUTE;
      const sess = getOrCreateSessionState(sessKey);

      if (isPureThinking) {
        if (sess.activeRoundAnimating) {
          if (expireActiveFixedDurationIfNeeded(sessKey, sess, nowMsFn())) {
            sess.lastPhase = 'thinking';
            return { state: 'done', pulseEntrance: false };
          }
          playbackPhase = 'playing';
          sess.lastPhase = 'thinking';
          return {
            state: 'thinking',
            pulseEntrance: false,
            isResume: Boolean(opts.resumeFromReturn || opts.routeChanged || activeState !== 'thinking')
          };
        }
        if (sess.roundInProgress && sess.roundExpiredByTimer) {
          sess.lastPhase = 'thinking';
          playbackPhase = 'completed';
          return { state: 'done', pulseEntrance: false };
        }
        sess.roundInProgress = true;
        sess.roundExpiredByTimer = false;
        const allowStart = cfg.dynamicBgThinkingMode === 'every' || sess.thinkingStartedCount === 0;
        if (allowStart) {
          sess.thinkingStartedCount += 1;
          sess.activeRoundAnimating = true;
          sess.roundStartedAtMs = nowMsFn();
          sess.lastPhase = 'thinking';
          playbackPhase = 'playing';
          triggerCount += 1;
          triggerLog.push({
            seq: triggerCount,
            route: sessKey,
            mode: cfg.dynamicBgThinkingMode,
            durationMode: cfg.dynamicBgThinkingDurationMode,
            durationSec: cfg.dynamicBgThinkingDurationSec,
            startedAtMs: Date.now(),
            startedMonoMs: sess.roundStartedAtMs,
            startedIso: new Date().toISOString(),
            endedAtMs: null,
            endedMonoMs: null,
            endReason: null
          });
          return { state: 'thinking', pulseEntrance: false, isResume: false };
        }
        sess.lastPhase = 'thinking';
        playbackPhase = 'completed';
        return { state: 'done', pulseEntrance: false };
      }

      if (isAnsweringNow) {
        sess.roundInProgress = true;
        sess.lastPhase = 'answering';
        if (sess.activeRoundAnimating) {
          if (cfg.dynamicBgThinkingDurationMode === 'until_thinking_end') {
            sess.activeRoundAnimating = false;
            closeTriggerLogEntry(sessKey, 'thinking_ended');
            clearDurationExpiryTimer();
            playbackPhase = 'fading';
            return {
              state: 'done',
              pulseEntrance: false,
              instantClear: Boolean(opts.routeChanged && !opts.keepFadeOnRouteSwitch)
            };
          }
          if (cfg.dynamicBgThinkingDurationMode === 'fixed_seconds') {
            if (expireActiveFixedDurationIfNeeded(sessKey, sess, nowMsFn())) {
              return { state: 'done', pulseEntrance: false };
            }
            playbackPhase = 'playing';
            return {
              state: 'answering',
              pulseEntrance: false,
              isResume: Boolean(opts.resumeFromReturn || opts.routeChanged || (activeState !== 'answering' && activeState !== 'thinking'))
            };
          }
          playbackPhase = 'playing';
          return {
            state: 'answering',
            pulseEntrance: false,
            isResume: Boolean(opts.resumeFromReturn || opts.routeChanged || (activeState !== 'answering' && activeState !== 'thinking'))
          };
        }
        return { state: 'done', pulseEntrance: false };
      }

      sess.roundInProgress = false;
      sess.roundExpiredByTimer = false;
      if (sess.activeRoundAnimating) {
        sess.activeRoundAnimating = false;
        sess.lastPhase = 'idle';
        closeTriggerLogEntry(sessKey, hostSignal.aborted ? 'aborted' : (hostSignal.failed ? 'failed' : 'normal_done'));
        clearDurationExpiryTimer();
        playbackPhase = 'fading';
      } else {
        sess.lastPhase = 'idle';
        playbackPhase = 'idle';
      }
      pruneSessionStatesIfNeeded(sessKey);
      return {
        state: 'done',
        pulseEntrance: false,
        instantClear: Boolean(opts.routeChanged && !opts.keepFadeOnRouteSwitch)
      };
    }

    function transitionState(nextState, opts = {}) {
      if (!VALID_STATES.includes(nextState)) return;
      const prevFullImmersive = isFullImmersiveThinkingNow();
      const shouldPulseEntrance = nextState === 'entrance' && Boolean(opts.forceEntrancePulse || opts.pulseEntrance);

      activeState = nextState;
      targets.entrance = nextState === 'entrance' ? 1 : 0;
      targets.typing = nextState === 'typing' ? 1 : 0;
      targets.thinking = nextState === 'thinking' ? 1 : 0;
      targets.answering = nextState === 'answering' ? 1 : 0;

      if (shouldPulseEntrance) {
        entranceStartSec = nowMsFn() * 0.001;
        entranceSettled = false;
      }
      if (nextState === 'typing') {
        lastTypingActivityMs = nowMsFn();
        typingIdleSettled = false;
      } else {
        typingIdleSettled = false;
      }

      resumeFastFade = Boolean((nextState === 'thinking' || nextState === 'answering') && opts.isResume);

      if (nextState === 'done' && opts.instantClear) {
        weights.entrance = 0;
        weights.typing = 0;
        weights.thinking = 0;
        weights.answering = 0;
      }

      const liveStage = resolveChatStageElement(doc, getMainStageEl, win);
      const stageEl = (liveStage && liveStage.isConnected !== false) ? liveStage : observedStageEl;
      syncWelcomeDimEffect(stageEl);

      const showWelcomeLogo = isVisuallyActive() && cfg.dynamicBgColorLogo && (
        activeState === 'entrance'
        || activeState === 'typing'
      );
      if (showWelcomeLogo) {
        ensureStyleOnly();
        syncColorLogo(stageEl, shouldPulseEntrance || opts.forceLogoBloom === true);
      } else {
        restoreColorLogo();
      }

      if (isCanvasRenderActive()) {
        captureHostBaseColor(stageEl);
        if (ensureStyleAndCanvas()) {
          const scopeChanged = prevFullImmersive !== isFullImmersiveThinkingNow();
          syncCanvasBoundsNow(Boolean(opts.forceBounds) || scopeChanged);
          if (!hasPaintedSinceMount || canvasNeedsPaint) {
            renderSingleFrame(nowMsFn());
          }
          syncRootClasses();
          applyDomSurfaceMarks(stageEl);
          ensureStageResizeObserver(stageEl);
          maybeWakeRaf();
        }
      } else if (activeState === 'done' && getMaxWeight() <= DYNAMIC_BG_IDLE_EPSILON) {
        if (playbackPhase === 'fading') playbackPhase = 'completed';
        releaseActiveCanvasSurface('idle_done');
      } else {
        syncRootClasses();
      }
      syncDurationExpiryTimerForForeground();
      ensureLivePollTimer();
    }

    function getMaxWeight() {
      return Math.max(weights.entrance, weights.typing, weights.thinking, weights.answering);
    }

    function getMaxTarget() {
      return Math.max(targets.entrance, targets.typing, targets.thinking, targets.answering);
    }

    function isThemeMixSettled() {
      const tgtTheme = isLightTheme ? 1.0 : 0.0;
      return Math.abs(tgtTheme - themeMix) <= 0.002;
    }

    function areWeightsSettled() {
      return (
        Math.abs(targets.entrance - weights.entrance) <= DYNAMIC_BG_IDLE_EPSILON
        && Math.abs(targets.typing - weights.typing) <= DYNAMIC_BG_IDLE_EPSILON
        && Math.abs(targets.thinking - weights.thinking) <= DYNAMIC_BG_IDLE_EPSILON
        && Math.abs(targets.answering - weights.answering) <= DYNAMIC_BG_IDLE_EPSILON
      );
    }

    function maybeWakeRaf() {
      if (!isVisuallyActive()) {
        stopRaf(!cfg.dynamicBgEnabled ? 'disabled' : 'view_hidden');
        return;
      }
      if (isDocumentHiddenNow()) {
        stopRaf('document_hidden');
        return;
      }
      if (activeState === 'done' && getMaxTarget() <= DYNAMIC_BG_IDLE_EPSILON && getMaxWeight() <= DYNAMIC_BG_IDLE_EPSILON) {
        if (playbackPhase === 'fading') playbackPhase = 'completed';
        releaseActiveCanvasSurface('idle_done');
        return;
      }
      if (isReducedMotionNow()) {
        themeMix = isLightTheme ? 1.0 : 0.0;
        weights.entrance = targets.entrance;
        weights.typing = targets.typing;
        weights.thinking = targets.thinking;
        weights.answering = targets.answering;
        if (activeState === 'done' && getMaxWeight() <= DYNAMIC_BG_IDLE_EPSILON) {
          if (playbackPhase === 'fading') playbackPhase = 'completed';
          releaseActiveCanvasSurface('idle_done');
          return;
        }
        renderSingleFrame(nowMsFn());
        stopRaf('reduced_motion_static');
        return;
      }
      if (activeState === 'entrance' && entranceSettled && isThemeMixSettled() && areWeightsSettled() && !forcedStateForTest) {
        if (canvasNeedsPaint) {
          renderSingleFrame(nowMsFn());
        }
        stopRaf('entrance_settled');
        return;
      }
      if (activeState === 'typing' && typingIdleSettled && isThemeMixSettled() && areWeightsSettled() && !forcedStateForTest) {
        if (canvasNeedsPaint) {
          renderSingleFrame(nowMsFn());
        }
        stopRaf('typing_idle');
        return;
      }
      lastFrameMs = nowMsFn();
      scheduleNextRaf();
    }

    function updateAmbientTintVars(nowMs, nowSec) {
      if (typingBurstActive) return;
      if (!cfg.dynamicBgAmbientTint || !doc?.documentElement?.style) return;
      if (nowMs - lastAmbientUpdateMs < DYNAMIC_BG_AMBIENT_INTERVAL_MS && lastAmbientAlpha >= 0) return;

      const lightNow = themeMix >= 0.5;
      let domRGB = lightNow ? [68, 152, 255] : [56, 123, 255];
      if (weights.thinking >= weights.answering && weights.thinking > 0.05) {
        domRGB = sampleGoogle4JS((nowSec * cfg.dynamicBgSpeed) / 8.0, lightNow);
      } else if (weights.entrance > 0.1) {
        const en = Math.min(Math.max((nowSec - entranceStartSec) / Math.max(cfg.dynamicBgDotDuration, 0.8), 0), 1);
        if (lightNow) {
          if (en < 0.36) domRGB = [46, 204, 128];
          else if (en < 0.68) domRGB = [68, 186, 232];
          else domRGB = [82, 154, 252];
        } else {
          if (en < 0.32) domRGB = [228, 92, 54];
          else if (en < 0.66) domRGB = [188, 66, 148];
          else domRGB = [38, 82, 206];
        }
      }
      const domAlpha = Math.max(
        weights.thinking,
        weights.answering,
        weights.entrance * 0.7,
        weights.typing * 0.5
      ) * cfg.dynamicBgIntensity;

      const rgbDelta = Math.abs(domRGB[0] - lastAmbientRgb[0])
        + Math.abs(domRGB[1] - lastAmbientRgb[1])
        + Math.abs(domRGB[2] - lastAmbientRgb[2]);
      const alphaDelta = Math.abs(domAlpha - lastAmbientAlpha);

      if (rgbDelta >= 5 || alphaDelta >= 0.025 || lastAmbientAlpha < 0) {
        lastAmbientUpdateMs = nowMs;
        lastAmbientRgb = domRGB;
        lastAmbientAlpha = domAlpha;
        doc.documentElement.style.setProperty('--ag-aurora-rgb', `${domRGB[0]}, ${domRGB[1]}, ${domRGB[2]}`);
        doc.documentElement.style.setProperty('--ag-aurora-alpha', domAlpha.toFixed(3));
        ambientWriteCount += 1;
      }
    }

    function renderSingleFrame(nowMs) {
      if (!canvasEl || !surfaceEngine || isDocumentHiddenNow()) {
        if (canvasEl) canvasNeedsPaint = true;
        return;
      }
      const nextDpr = getCurrentRenderDpr();
      if (lastCanvasBox.width > 0 && Math.abs(nextDpr - lastCanvasBox.dpr) >= 0.01) {
        syncCanvasBoundsNow(true, { skipImmediateRender: true });
      }
      const nowSec = nowMs * 0.001;
      updateAmbientTintVars(nowMs, nowSec);
      const dpr = getCurrentRenderDpr();
      surfaceEngine.renderFrame({
        dpr,
        nowSec,
        entranceElapsedSec: Math.max(0, nowSec - entranceStartSec),
        weights,
        cfg,
        darkBaseRgb: hostBaseRgb,
        lightBaseRgb: hostLightBaseRgb,
        darkBaseHex: hostBaseHex,
        lightBaseHex: hostLightBaseHex,
        themeMix
      });
      canvasNeedsPaint = false;
      hasPaintedSinceMount = true;
      frameCount += 1;
    }

    function isThinkingThrottleActive() {
      if (activeState === 'thinking' || activeState === 'answering') return true;
      try {
        return doc?.documentElement?.getAttribute?.(DYNAMIC_BG_THINKING_ACTIVE_ATTR) === 'true';
      } catch {
        return false;
      }
    }

    function getTargetFrameIntervalMs() {
      if (typingBurstActive) return DYNAMIC_BG_TYPING_BURST_FRAME_INTERVAL_MS;
      if (isThinkingThrottleActive()) {
        return cfg.dynamicBgPerfPolicy === 'eco'
          ? DYNAMIC_BG_ECO_THINKING_FRAME_INTERVAL_MS
          : DYNAMIC_BG_THINKING_FRAME_INTERVAL_MS;
      }
      return 15;
    }

    function onAnimationFrame(nowMs) {
      rafId = null;
      if (disposed || !isVisuallyActive()) {
        stopRaf(!cfg.dynamicBgEnabled ? 'disabled' : 'view_hidden');
        return;
      }
      if (isDocumentHiddenNow()) {
        stopRaf('document_hidden');
        return;
      }

      if (typingBurstActive && typingBurstExpiresAtMs > 0 && nowMs >= typingBurstExpiresAtMs) {
        clearTypingBurstState({ wakeRaf: false });
      }

      if (!forcedStateForTest && cfg.dynamicBgThinkingDurationMode === 'fixed_seconds' && (activeState === 'thinking' || activeState === 'answering')) {
        const curSessKey = String(hostSignal.route || '').trim() || PENDING_NEW_ROUTE;
        const curSess = sessionStates.get(curSessKey);
        if (curSess && expireActiveFixedDurationIfNeeded(curSessKey, curSess, nowMs)) {
          activeState = 'done';
          targets.entrance = 0;
          targets.typing = 0;
          targets.thinking = 0;
          targets.answering = 0;
          syncRootClasses();
        }
      }

      const thinkingThrottled = isThinkingThrottleActive();
      const minFrameIntervalMs = getTargetFrameIntervalMs();
      const frameDeltaMs = nowMs - lastFrameMs;
      if (hasPaintedSinceMount && !canvasNeedsPaint && frameDeltaMs >= 0 && frameDeltaMs < minFrameIntervalMs) {
        throttledSkippedFrames += 1;
        scheduleNextRaf();
        return;
      }

      const maxDtSec = (typingBurstActive || thinkingThrottled) ? 0.14 : 0.05;
      const dt = Math.min(Math.max(frameDeltaMs / 1000, 0), maxDtSec);
      lastFrameMs = nowMs;

      const tgtTheme = isLightTheme ? 1.0 : 0.0;
      themeMix += (tgtTheme - themeMix) * (1 - Math.exp(-9.0 * dt));
      if (Math.abs(tgtTheme - themeMix) < 0.001) themeMix = tgtTheme;

      const fadeOutRate = activeState === 'done' ? DYNAMIC_BG_FADE_OUT_RATE : 5.8;
      const fadeInRate = resumeFastFade ? 14.0 : 6.2;
      const snapEps = activeState === 'done' ? DYNAMIC_BG_FADE_DONE_EPSILON : DYNAMIC_BG_IDLE_EPSILON;
      for (const k of ['entrance', 'typing', 'thinking', 'answering']) {
        const tgt = targets[k];
        const rate = tgt > weights[k] ? fadeInRate : fadeOutRate;
        weights[k] += (tgt - weights[k]) * (1 - Math.exp(-rate * dt));
        if (Math.abs(tgt - weights[k]) < snapEps) {
          weights[k] = tgt;
        }
      }
      if (resumeFastFade && Math.abs(targets.thinking - weights.thinking) <= DYNAMIC_BG_IDLE_EPSILON && Math.abs(targets.answering - weights.answering) <= DYNAMIC_BG_IDLE_EPSILON) {
        resumeFastFade = false;
      }

      renderSingleFrame(nowMs);

      fpsFrames += 1;
      if (nowMs - fpsLastMs >= 500) {
        lastFps = Math.round((fpsFrames * 1000) / Math.max(1, nowMs - fpsLastMs));
        fpsFrames = 0;
        fpsLastMs = nowMs;
      }

      if (activeState === 'done' && getMaxTarget() <= DYNAMIC_BG_IDLE_EPSILON && getMaxWeight() <= DYNAMIC_BG_IDLE_EPSILON) {
        if (playbackPhase === 'fading') playbackPhase = 'completed';
        releaseActiveCanvasSurface('idle_done');
        return;
      }

      if (activeState === 'entrance' && !forcedStateForTest) {
        const elapsed = (nowMs * 0.001) - entranceStartSec;
        const settleAt = Math.max(cfg.dynamicBgDotDuration, 0.8) + DYNAMIC_BG_ENTRANCE_SETTLE_PAD_SEC;
        if (elapsed >= settleAt && isThemeMixSettled() && areWeightsSettled()) {
          entranceSettled = true;
          stopRaf('entrance_settled');
          return;
        }
      }

      if (activeState === 'typing' && !forcedStateForTest) {
        if (lastTypingActivityMs <= 0) lastTypingActivityMs = nowMs;
        if ((nowMs - lastTypingActivityMs) >= DYNAMIC_BG_TYPING_IDLE_SLEEP_MS && isThemeMixSettled() && areWeightsSettled()) {
          typingIdleSettled = true;
          stopRaf('typing_idle');
          return;
        }
      }

      scheduleNextRaf();
    }

    function refreshFromLiveHostSignal(reason = 'restore') {
      if (disposed || !started || !cfg.dynamicBgEnabled || !getLiveHostSignal) return activeState;
      try {
        const live = getLiveHostSignal();
        if (live && typeof live === 'object') {
          return updateHostSignal(live, { resumeFromReturn: reason !== 'live_poll' });
        }
      } catch { }
      return activeState;
    }

    function handleVisibilityChange() {
      if (disposed) return;
      if (isDocumentHiddenNow()) {
        stopRaf('document_hidden');
        clearTypingBurstState({ wakeRaf: false });
        cancelResizeBatchRaf();
        cancelNotifyBoundsRaf();
        stopBoundsChase();
        clearDurationExpiryTimer();
        if (boundsThrottleTimer) {
          clearTimeout(boundsThrottleTimer);
          boundsThrottleTimer = null;
        }
        stopLivePollTimer();
      } else if (isVisuallyActive()) {
        lastFrameMs = nowMsFn();
        if (getLiveHostSignal) {
          refreshFromLiveHostSignal('visibility_restore');
        } else {
          syncLifecycle({ resumeFromReturn: true, forceBounds: true });
        }
      }
    }

    function handleWindowFocus() {
      if (disposed || !isVisuallyActive() || isDocumentHiddenNow()) return;
      if (getLiveHostSignal) {
        refreshFromLiveHostSignal('window_focus');
      } else if (activeState === 'thinking' || hasAnyActiveAnimatingSession()) {
        syncLifecycle({ resumeFromReturn: true });
      }
    }

    function handleWindowResize() {
      if (!isVisuallyActive()) return;
      handleLiveLayoutBoundsChange(true);
    }

    function handleLayoutTransitionEvent(ev) {
      if (!isCanvasRenderActive()) return;
      const prop = String(ev?.propertyName || '').toLowerCase();
      if (prop && prop !== 'width' && prop !== 'max-width' && prop !== 'min-width' && prop !== 'flex-basis' && prop !== 'transform' && prop !== 'margin-left' && prop !== 'left' && prop !== 'padding-left') {
        return;
      }
      const tgt = ev?.target;
      if (!tgt || tgt.nodeType !== 1) return;
      if (tgt.closest?.('#ag-context-meter, [data-ag-dynamic-bg="true"]')) return;
      const isLayoutRelated = Boolean(
        tgt === observedStageEl
        || (observedStageEl && (tgt.contains?.(observedStageEl) || observedStageEl.contains?.(tgt)))
        || tgt.matches?.('[data-testid="sidebar-split"], [data-testid="sidebar"], [data-sidebar], [role="navigation"], aside, .bg-sidebar, [data-testid="aux-pane-split"]')
        || tgt.parentElement?.getAttribute?.('data-testid') === 'sidebar-split'
      );
      if (!isLayoutRelated) return;
      handleLiveLayoutBoundsChange(ev?.type === 'transitionstart' || ev?.type === 'transitionrun');
    }

    function handleSidebarToggleHotkeyOrClick(ev) {
      if (isDocumentHiddenNow() || !isCanvasRenderActive()) return;
      if (ev?.type === 'keydown') {
        const tgt = ev?.target;
        const tag = String(tgt?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tgt?.isContentEditable) return;
        const key = String(ev.key || '').toLowerCase();
        if (key === 'b' && (ev.ctrlKey || ev.metaKey) && !ev.altKey) {
          startBoundsTransitionChase(DYNAMIC_BG_BOUNDS_CHASE_MAX_MS);
        }
        return;
      }
      const btn = ev?.target?.closest?.('button, [role="button"]');
      if (!btn || btn.closest?.('#ag-context-meter')) return;
      const hint = `${btn.getAttribute?.('aria-label') || ''} ${btn.getAttribute?.('title') || ''} ${btn.getAttribute?.('data-testid') || ''}`.toLowerCase();
      if (/customize-sidebar/.test(hint)) return;
      if (/sidebar|侧边栏|側邊欄|toggle-left|nav-toggle|aux-sidebar/.test(hint)) {
        startBoundsTransitionChase(DYNAMIC_BG_BOUNDS_CHASE_MAX_MS);
      }
    }

    function handleSystemColorSchemeChange() {
      if (disposed || !started || !cfg.dynamicBgEnabled) return;
      notifyThemeChange();
    }

    function clearBlurHiddenCheckTimer() {
      if (blurHiddenCheckTimer !== null) {
        try { clearTimeout(blurHiddenCheckTimer); } catch { }
        blurHiddenCheckTimer = null;
      }
    }

    function handleWindowBlur() {
      if (disposed) return;
      handleVisibilityChange();
      clearBlurHiddenCheckTimer();
      if (!isVisuallyActive() || isDocumentHiddenNow()) return;
      try {
        blurHiddenCheckTimer = setTimeout(() => {
          blurHiddenCheckTimer = null;
          if (!disposed) handleVisibilityChange();
        }, 80);
      } catch { }
    }

    function handleStageFocusChange(ev) {
      if (disposed || !isVisuallyActive() || isDocumentHiddenNow()) return;
      const target = ev?.target;
      if (target && isExcludedHostNode(target)) return;
      const nextStage = resolveChatStageElement(doc, getMainStageEl, win);
      if (!nextStage || nextStage === observedStageEl) return;
      if (forcedStateForTest) {
        captureHostBaseColor(nextStage, { allowWhileActive: true });
        if (isCanvasRenderActive()) {
          applyDomSurfaceMarks(nextStage);
          ensureStageResizeObserver(nextStage);
          syncWelcomeDimEffect(nextStage);
          const showWelcomeLogo = cfg.dynamicBgColorLogo && (activeState === 'entrance' || activeState === 'typing');
          if (showWelcomeLogo) {
            syncColorLogo(nextStage, false);
          }
          syncCanvasBoundsNow(true);
        }
        return;
      }
      syncLifecycle({ forceBounds: true });
    }

    const PURE_MODIFIER_KEYS = new Set([
      'Shift', 'Control', 'Alt', 'Meta',
      'CapsLock', 'NumLock', 'ScrollLock',
      'Fn', 'FnLock', 'Hyper', 'Super', 'Symbol', 'SymbolLock', 'OS'
    ]);

    function isComposerTextInputTarget(target) {
      if (!target || typeof target !== 'object') return false;
      if (isExcludedHostNode(target)) return false;
      if (target.closest?.('[role="dialog"], .settings-modal-container, #ag-context-meter')) return false;
      const tag = String(target.tagName || '').toUpperCase();
      if (tag === 'TEXTAREA') return true;
      if (tag === 'INPUT') {
        const inpType = String(target.getAttribute?.('type') || target.type || 'text').toLowerCase();
        return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file'].includes(inpType);
      }
      if (target.isContentEditable === true) return true;
      const ce = String(target.getAttribute?.('contenteditable') || '').toLowerCase();
      if (ce === 'true' || (ce === '' && target.hasAttribute?.('contenteditable')) || ce === 'plaintext-only') return true;
      if (target.getAttribute?.('data-lexical-editor') === 'true' || target.getAttribute?.('role') === 'textbox') return true;
      if (target.closest?.('[contenteditable="true"], [data-lexical-editor="true"], .surface-composer, .surface-composer-card, [data-testid="composer"], [data-testid="agent-input-box"], #antigravity\\.agentSidePanelInputBox')) {
        if (tag === 'BUTTON' || target.closest?.('button, [role="button"]')) return false;
        return true;
      }
      return false;
    }

    function isEffectiveTypingKeydown(ev) {
      if (!ev) return false;
      if (ev.isComposing === true || ev.keyCode === 229 || ev.key === 'Process') return true;
      const key = String(ev.key || '');
      if (PURE_MODIFIER_KEYS.has(key)) return false;
      if (key === 'Escape' || key === 'Tab' || /^F(?:[1-9]|1[0-2])$/.test(key)) return false;
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
        const low = key.toLowerCase();
        if (low !== 'v' && low !== 'x' && low !== 'z' && low !== 'y' && low !== 'backspace') {
          return false;
        }
      }
      return true;
    }

    function activateTypingBurst() {
      if (disposed || !isVisuallyActive()) return;
      const now = nowMsFn();
      typingBurstActive = true;
      typingBurstExpiresAtMs = now + DYNAMIC_BG_TYPING_BURST_DEBOUNCE_MS;
      if (doc?.documentElement) {
        setDomAttrIfChanged(doc.documentElement, DYNAMIC_BG_TYPING_BURST_ATTR, 'true');
      }
      clearTypingBurstTimer();
      const setTimer = typeof win?.setTimeout === 'function' ? win.setTimeout.bind(win) : setTimeout;
      typingBurstTimer = setTimer(() => {
        typingBurstTimer = null;
        clearTypingBurstState({ wakeRaf: true });
      }, DYNAMIC_BG_TYPING_BURST_DEBOUNCE_MS);
    }

    function handleComposerInputEvent(ev) {
      if (!isVisuallyActive()) return;
      const evType = String(ev?.type || '');
      const target = ev?.target;
      if (target && isExcludedHostNode(target)) return;

      const candidateTarget = target || doc?.activeElement || null;
      if (evType === 'keydown') {
        if (isComposerTextInputTarget(candidateTarget) && isEffectiveTypingKeydown(ev)) {
          activateTypingBurst();
        }
        return;
      }
      if (evType === 'compositionstart' || evType === 'compositionupdate') {
        if (!candidateTarget || isComposerTextInputTarget(candidateTarget)) {
          imeComposingActive = true;
          activateTypingBurst();
        }
        if (evType === 'compositionstart') return;
      } else if (evType === 'compositionend') {
        if (!candidateTarget || isComposerTextInputTarget(candidateTarget)) {
          imeComposingActive = false;
          activateTypingBurst();
        }
      } else if (evType === 'input') {
        if (!candidateTarget || isComposerTextInputTarget(candidateTarget)) {
          activateTypingBurst();
        }
      }

      if (activeState !== 'entrance' && activeState !== 'typing') return;
      const liveStage = resolveChatStageElement(doc, getMainStageEl, win);
      const stageEl = (liveStage && liveStage.isConnected !== false) ? liveStage : observedStageEl;
      if (stageEl && stageEl !== observedStageEl && isCanvasRenderActive()) {
        applyDomSurfaceMarks(stageEl);
        ensureStageResizeObserver(stageEl);
        syncCanvasBoundsNow(true);
        if (cfg.dynamicBgColorLogo) syncColorLogo(stageEl, false);
      }
      const hasInput = detectComposerInputText(doc, stageEl);
      if (hasInput) {
        lastTypingActivityMs = nowMsFn();
        const wasIdle = typingIdleSettled;
        typingIdleSettled = false;
        if (activeState === 'entrance') {
          transitionState('typing');
        } else if (wasIdle) {
          maybeWakeRaf();
        }
      } else if (!hasInput && activeState === 'typing') {
        typingIdleSettled = false;
        transitionState('entrance', { forceEntrancePulse: false });
      }
    }

    let listenersAttached = false;
    function attachGlobalListeners() {
      if (listenersAttached) return;
      listenersAttached = true;
      doc?.addEventListener?.('visibilitychange', handleVisibilityChange);
      doc?.addEventListener?.('focusin', handleStageFocusChange, true);
      doc?.addEventListener?.('keydown', handleComposerInputEvent, true);
      doc?.addEventListener?.('input', handleComposerInputEvent, true);
      doc?.addEventListener?.('compositionstart', handleComposerInputEvent, true);
      doc?.addEventListener?.('compositionupdate', handleComposerInputEvent, true);
      doc?.addEventListener?.('compositionend', handleComposerInputEvent, true);
      doc?.addEventListener?.('transitionrun', handleLayoutTransitionEvent, true);
      doc?.addEventListener?.('transitionstart', handleLayoutTransitionEvent, true);
      doc?.addEventListener?.('transitionend', handleLayoutTransitionEvent, true);
      doc?.addEventListener?.('click', handleSidebarToggleHotkeyOrClick, true);
      doc?.addEventListener?.('keydown', handleSidebarToggleHotkeyOrClick, true);
      win?.addEventListener?.('resize', handleWindowResize);
      win?.addEventListener?.('focus', handleWindowFocus);
      win?.addEventListener?.('blur', handleWindowBlur);
      win?.addEventListener?.('pagehide', handleVisibilityChange);
      try {
        if (typeof win?.matchMedia === 'function') {
          colorSchemeMql = win.matchMedia('(prefers-color-scheme: light)');
          colorSchemeMql?.addEventListener?.('change', handleSystemColorSchemeChange);
        }
      } catch {
        colorSchemeMql = null;
      }
    }

    function detachGlobalListeners() {
      if (!listenersAttached) return;
      listenersAttached = false;
      clearBlurHiddenCheckTimer();
      clearTypingBurstState({ wakeRaf: false });
      doc?.removeEventListener?.('visibilitychange', handleVisibilityChange);
      doc?.removeEventListener?.('focusin', handleStageFocusChange, true);
      doc?.removeEventListener?.('keydown', handleComposerInputEvent, true);
      doc?.removeEventListener?.('input', handleComposerInputEvent, true);
      doc?.removeEventListener?.('compositionstart', handleComposerInputEvent, true);
      doc?.removeEventListener?.('compositionupdate', handleComposerInputEvent, true);
      doc?.removeEventListener?.('compositionend', handleComposerInputEvent, true);
      doc?.removeEventListener?.('transitionrun', handleLayoutTransitionEvent, true);
      doc?.removeEventListener?.('transitionstart', handleLayoutTransitionEvent, true);
      doc?.removeEventListener?.('transitionend', handleLayoutTransitionEvent, true);
      doc?.removeEventListener?.('click', handleSidebarToggleHotkeyOrClick, true);
      doc?.removeEventListener?.('keydown', handleSidebarToggleHotkeyOrClick, true);
      win?.removeEventListener?.('resize', handleWindowResize);
      win?.removeEventListener?.('focus', handleWindowFocus);
      win?.removeEventListener?.('blur', handleWindowBlur);
      win?.removeEventListener?.('pagehide', handleVisibilityChange);
      try { colorSchemeMql?.removeEventListener?.('change', handleSystemColorSchemeChange); } catch { }
      colorSchemeMql = null;
      stopLivePollTimer();
    }

    let syncLifecycleInFlight = false;
    let pendingSyncLifecycleOpts = null;
    function syncLifecycle(opts = {}) {
      if (disposed) return;
      if (syncLifecycleInFlight) {
        pendingSyncLifecycleOpts = pendingSyncLifecycleOpts ? { ...pendingSyncLifecycleOpts, ...opts } : { ...opts };
        return;
      }
      syncLifecycleInFlight = true;
      let runOpts = opts;
      let passCount = 0;
      try {
        while (!disposed && passCount < 2) {
          passCount += 1;
          pendingSyncLifecycleOpts = null;
          const prevLight = isLightTheme;
          try { isLightTheme = Boolean(getIsLightTheme()); } catch { isLightTheme = false; }
          const themeFlipped = prevLight !== isLightTheme;

          if (!isVisuallyActive()) {
            stopLivePollTimer();
            if (!cfg.dynamicBgEnabled) {
              teardownStyleAndCanvas();
              detachGlobalListeners();
            } else {
              releaseActiveCanvasSurface('view_hidden');
              restoreColorLogo();
            }
          } else {
            attachGlobalListeners();
            const stageEl = resolveChatStageElement(doc, getMainStageEl, win);
            captureHostBaseColor(stageEl);

            const decision = computeDesiredState(stageEl, runOpts);
            transitionState(decision.state, {
              ...runOpts,
              pulseEntrance: decision.pulseEntrance,
              isResume: decision.isResume,
              instantClear: decision.instantClear,
              restoreNativeForAnswer: decision.restoreNativeForAnswer
            });

            if (themeFlipped && isCanvasRenderActive()) {
              syncRootClasses();
              maybeWakeRaf();
            }
          }
          if (!pendingSyncLifecycleOpts) break;
          runOpts = pendingSyncLifecycleOpts;
        }
      } finally {
        pendingSyncLifecycleOpts = null;
        syncLifecycleInFlight = false;
      }
    }

    function cleanupOrphanDynamicBgCanvas() {
      try {
        const orphan = doc?.getElementById?.(DYNAMIC_BG_CANVAS_ID);
        if (orphan) {
          try {
            orphan.width = 0;
            orphan.height = 0;
          } catch { }
          try { orphan.remove?.(); } catch { }
        }
      } catch { }
    }

    function onLiteModeChange(ev) {
      if (disposed) return;
      const next = (ev && ev.detail && typeof ev.detail.enabled === 'boolean')
        ? ev.detail.enabled
        : (doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true');
      setLiteModeSuspended(next);
    }

    function bindLiteModeListeners() {
      if (liteModeListenersBound || disposed) return;
      liteModeListenersBound = true;
      try { win?.addEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
      try { doc?.addEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
    }

    function unbindLiteModeListeners() {
      if (!liteModeListenersBound) return;
      liteModeListenersBound = false;
      try { win?.removeEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
      try { doc?.removeEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
    }

    function setLiteModeSuspended(suspended) {
      const next = Boolean(suspended);
      const changed = next !== liteModeSuspended;
      liteModeSuspended = next;
      if (disposed) return liteModeSuspended;
      if (next) {
        activeState = 'done';
        targets.entrance = 0;
        targets.typing = 0;
        targets.thinking = 0;
        targets.answering = 0;
        weights.entrance = 0;
        weights.typing = 0;
        weights.thinking = 0;
        weights.answering = 0;
        stopLivePollTimer();
        clearDurationExpiryTimer();
        teardownStyleAndCanvas();
        cleanupOrphanDynamicBgCanvas();
        detachGlobalListeners();
        pausedReason = 'lite_mode';
        return true;
      }
      if (changed && started && cfg.dynamicBgEnabled) {
        if (getLiveHostSignal) {
          try {
            const live = getLiveHostSignal();
            if (live && typeof live === 'object') {
              hostSignal = { ...hostSignal, ...live };
              if (typeof live.route === 'string') lastRouteKey = live.route.trim();
            }
          } catch { }
        }
        syncLifecycle({ forceBounds: true, resumeFromReturn: true });
      }
      return false;
    }

    function start() {
      if (disposed || started) return;
      started = true;
      liteModeSuspended = Boolean(doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true');
      bindLiteModeListeners();
      try { isLightTheme = Boolean(getIsLightTheme()); } catch { isLightTheme = false; }
      themeMix = isLightTheme ? 1.0 : 0.0;
      if (cfg.dynamicBgEnabled && !isLiteModeSuspended()) {
        if (getLiveHostSignal) {
          try {
            const live = getLiveHostSignal();
            if (live && typeof live === 'object') {
              hostSignal = { ...hostSignal, ...live };
              if (typeof live.route === 'string') lastRouteKey = live.route.trim();
            }
          } catch { }
        }
        syncLifecycle({ forceBounds: true });
      } else {
        cleanupOrphanDynamicBgCanvas();
        pausedReason = isLiteModeSuspended() ? 'lite_mode' : 'disabled';
      }
    }

    function setConfig(nextRaw) {
      const prevEnabled = cfg.dynamicBgEnabled;
      const prevPitch = cfg.dynamicBgDotPitch;
      const prevGlow = cfg.dynamicBgDotGlow;
      const prevDur = cfg.dynamicBgDotDuration;
      const prevScope = cfg.dynamicBgScope;
      const prevPerfPolicy = cfg.dynamicBgPerfPolicy;

      cfg = normalizeDynamicBgConfig(nextRaw);
      if (disposed || !started) return { ...cfg };

      if (!cfg.dynamicBgEnabled || isLiteModeSuspended()) {
        activeState = 'done';
        targets.entrance = 0;
        targets.typing = 0;
        targets.thinking = 0;
        targets.answering = 0;
        weights.entrance = 0;
        weights.typing = 0;
        weights.thinking = 0;
        weights.answering = 0;
        inEmptyWelcomeSession = false;
        entranceSettled = false;
        teardownStyleAndCanvas();
        cleanupOrphanDynamicBgCanvas();
        detachGlobalListeners();
        pausedReason = isLiteModeSuspended() ? 'lite_mode' : 'disabled';
        return { ...cfg };
      }

      const justEnabled = !prevEnabled && cfg.dynamicBgEnabled;
      const dotParamChanged = (
        cfg.dynamicBgDotPitch !== prevPitch
        || cfg.dynamicBgDotGlow !== prevGlow
        || cfg.dynamicBgDotDuration !== prevDur
      );
      const perfPolicyChanged = prevPerfPolicy !== cfg.dynamicBgPerfPolicy;
      if (justEnabled) {
        coldStartHandled = false;
        inEmptyWelcomeSession = false;
        entranceSettled = false;
      }

      syncLifecycle({
        forceBounds: true,
        forceEntrancePulse: (dotParamChanged && activeState === 'entrance')
      });
      if (dotParamChanged && activeState === 'entrance') {
        entranceStartSec = nowMsFn() * 0.001;
        entranceSettled = false;
        maybeWakeRaf();
      } else if ((prevScope !== cfg.dynamicBgScope || perfPolicyChanged) && isCanvasRenderActive()) {
        const liveStage = resolveChatStageElement(doc, getMainStageEl, win);
        const stageEl = (liveStage && liveStage.isConnected !== false) ? liveStage : observedStageEl;
        syncRootClasses();
        applyDomSurfaceMarks(stageEl);
        syncCanvasBoundsNow(true);
      }
      return { ...cfg };
    }

    function updateHostSignal(nextSig = {}, internalOpts = {}) {
      if (!nextSig || typeof nextSig !== 'object') return activeState;
      const sigRoute = typeof nextSig.route === 'string' ? nextSig.route.trim() : '';

      if (nextSig.isBackground === true || (nextSig.foregroundRoute && sigRoute && sigRoute !== String(nextSig.foregroundRoute).trim())) {
        if (sigRoute && !nextSig.isGenerating && (nextSig.phase === 'idle' || nextSig.aborted || nextSig.failed)) {
          const bgSess = sessionStates.get(sigRoute);
          if (bgSess) {
            bgSess.activeRoundAnimating = false;
            bgSess.roundInProgress = false;
            bgSess.roundExpiredByTimer = false;
            bgSess.lastPhase = 'idle';
            closeTriggerLogEntry(sigRoute, nextSig.aborted ? 'aborted' : (nextSig.failed ? 'failed' : 'background_done'));
          }
          pruneSessionStatesIfNeeded(String(hostSignal.route || '').trim());
          ensureLivePollTimer();
        }
        return activeState;
      }

      const prevRoute = lastRouteKey;
      const nextRoute = typeof nextSig.route === 'string' ? sigRoute : hostSignal.route;
      const routeChanged = nextRoute !== prevRoute;
      lastRouteKey = nextRoute;

      hostSignal = {
        route: nextRoute,
        phase: nextSig.phase !== undefined ? (nextSig.phase || 'idle') : (routeChanged ? 'idle' : (hostSignal.phase || 'idle')),
        isGenerating: typeof nextSig.isGenerating === 'boolean' ? nextSig.isGenerating : (routeChanged ? false : hostSignal.isGenerating),
        streamingTps: Number.isFinite(Number(nextSig.streamingTps)) ? Number(nextSig.streamingTps) : (routeChanged ? 0 : hostSignal.streamingTps),
        isEmptyWelcome: typeof nextSig.isEmptyWelcome === 'boolean' ? nextSig.isEmptyWelcome : undefined,
        isThinking: typeof nextSig.isThinking === 'boolean' ? nextSig.isThinking : undefined,
        aborted: Boolean(nextSig.aborted),
        failed: Boolean(nextSig.failed),
        newSession: Boolean(nextSig.newSession)
      };

      if (disposed || !started || !cfg.dynamicBgEnabled) return activeState;
      if (!isVisuallyActive()) return activeState;

      const stageEl = resolveChatStageElement(doc, getMainStageEl, win);
      if (isCanvasRenderActive() && stageEl !== observedStageEl) {
        applyDomSurfaceMarks(stageEl);
        ensureStageResizeObserver(stageEl);
        syncCanvasBoundsNow(true);
      }
      const decision = computeDesiredState(stageEl, {
        routeChanged,
        explicitNewSession: Boolean(nextSig.newSession),
        resumeFromReturn: Boolean(internalOpts.resumeFromReturn)
      });
      transitionState(decision.state, {
        routeChanged,
        pulseEntrance: decision.pulseEntrance,
        isResume: decision.isResume,
        instantClear: decision.instantClear,
        restoreNativeForAnswer: decision.restoreNativeForAnswer
      });
      return activeState;
    }

    function notifyNewSession() {
      if (disposed || !started || !cfg.dynamicBgEnabled) return activeState;
      return updateHostSignal({
        route: '',
        phase: 'idle',
        isGenerating: false,
        streamingTps: 0,
        isEmptyWelcome: true,
        newSession: true
      });
    }

    function notifyThemeChange() {
      if (disposed || !started) return;
      let nextLight = isLightTheme;
      try { nextLight = Boolean(getIsLightTheme()); } catch { nextLight = false; }
      const themeFlipped = nextLight !== isLightTheme;
      if (!cfg.dynamicBgEnabled || !isVisuallyActive()) {
        isLightTheme = nextLight;
        themeMix = isLightTheme ? 1.0 : 0.0;
        return;
      }
      if (!isCanvasRenderActive()) {
        isLightTheme = nextLight;
        themeMix = isLightTheme ? 1.0 : 0.0;
        return;
      }
      const prevDarkHex = hostBaseHex;
      const prevLightHex = hostLightBaseHex;
      isLightTheme = nextLight;
      const liveStage = resolveChatStageElement(doc, getMainStageEl, win);
      const stageEl = (liveStage && liveStage.isConnected !== false) ? liveStage : observedStageEl;
      captureHostBaseColor(stageEl, { allowWhileActive: true });
      const baseColorChanged = hostBaseHex !== prevDarkHex || hostLightBaseHex !== prevLightHex;
      if (!themeFlipped && !baseColorChanged) {
        return;
      }
      canvasNeedsPaint = true;
      if (canvasEl && canvasEl.isConnected) {
        syncRootClasses();
        applyDomSurfaceMarks(stageEl);
        maybeWakeRaf();
      } else {
        syncLifecycle({ forceBounds: true });
      }
    }

    function setChatViewHidden(hidden) {
      const nextHidden = Boolean(hidden);
      if (nextHidden === chatViewHidden) return;
      chatViewHidden = nextHidden;
      if (disposed || !started || !cfg.dynamicBgEnabled) return;
      if (nextHidden) {
        syncLifecycle({ forceBounds: false });
      } else if (getLiveHostSignal) {
        refreshFromLiveHostSignal('view_return');
      } else {
        syncLifecycle({ forceBounds: true, resumeFromReturn: true });
      }
    }

    function syncTargets() {
      if (disposed || !started || !cfg.dynamicBgEnabled) return 0;
      if (isVisuallyActive() && activeState === 'entrance' && entranceSettled && canvasEl && canvasEl.isConnected && !canvasNeedsPaint) {
        const curStage = resolveChatStageElement(doc, getMainStageEl, win);
        let nextLight = isLightTheme;
        try { nextLight = Boolean(getIsLightTheme()); } catch { nextLight = isLightTheme; }
        if (curStage === observedStageEl && nextLight === isLightTheme && detectEmptyWelcomeSession(doc, curStage, hostSignal)) {
          syncCanvasBoundsNow(false);
          return 1;
        }
      }
      syncLifecycle({ forceBounds: false });
      return canvasEl ? 1 : 0;
    }

    function setStateForTest(st, opts = {}) {
      if (st === null || st === undefined) {
        forcedStateForTest = null;
        if (isVisuallyActive()) syncLifecycle();
        return activeState;
      }
      if (!VALID_STATES.includes(st)) return activeState;
      forcedStateForTest = st;
      if (isVisuallyActive()) {
        if (typeof opts.entranceElapsedSec === 'number') {
          entranceStartSec = (nowMsFn() * 0.001) - opts.entranceElapsedSec;
        }
        entranceSettled = false;
        transitionState(st, { forceEntrancePulse: st === 'entrance' && typeof opts.entranceElapsedSec !== 'number', forceBounds: true });
        if (opts.snapWeights === true) {
          themeMix = isLightTheme ? 1.0 : 0.0;
          weights.entrance = targets.entrance;
          weights.typing = targets.typing;
          weights.thinking = targets.thinking;
          weights.answering = targets.answering;
          if (st === 'done') {
            releaseActiveCanvasSurface('idle_done');
          } else {
            renderSingleFrame(nowMsFn());
          }
        }
      }
      return activeState;
    }

    function setReducedMotionForTest(val) {
      reducedMotionOverride = typeof val === 'boolean' ? val : null;
      if (isVisuallyActive()) maybeWakeRaf();
    }

    function simulateContextLostForTest() {
      onWebGLContextLost({ preventDefault: () => { } });
      return rendererMode;
    }

    function simulateContextRestoredForTest() {
      onWebGLContextRestored();
      return rendererMode;
    }

    function getMetrics() {
      const curSessKey = String(hostSignal.route || '').trim() || PENDING_NEW_ROUTE;
      const curSess = sessionStates.get(curSessKey) || null;
      const remainingMs = getFixedDurationRemainingMs(curSess, nowMsFn());
      return {
        enabled: cfg.dynamicBgEnabled,
        perfPolicy: cfg.dynamicBgPerfPolicy,
        started,
        disposed,
        rafActive: rafId !== null,
        typingBurstActive,
        canvasPixelArea: canvasEl ? (canvasEl.width * canvasEl.height) : 0,
        ambientWriteCount,
        sessionStateCount: sessionStates.size,
        boundsChaseActive: boundsChaseRafId !== null,
        resizeBatchActive: resizeBatchRafId !== null,
        boundsThrottleActive: boundsThrottleTimer !== null,
        durationExpiryTimerActive: durationExpiryTimer !== null,
        livePollActive: livePollTimer !== null,
        documentHidden: isDocumentHiddenNow(),
        frameCount,
        throttledSkippedFrames,
        thinkingThrottled: isThinkingThrottleActive(),
        targetFrameIntervalMs: getTargetFrameIntervalMs(),
        lastFps,
        rendererMode,
        activeState,
        playbackPhase,
        armedForFirstTurn: inEmptyWelcomeSession,
        dotTrigger: cfg.dynamicBgDotTrigger,
        entranceTriggerCount,
        entranceSettled,
        entranceLog: entranceLog.map((x) => ({ ...x })),
        thinkingMode: cfg.dynamicBgThinkingMode,
        thinkingDurationMode: cfg.dynamicBgThinkingDurationMode,
        thinkingDurationSec: cfg.dynamicBgThinkingDurationSec,
        activeRoundStartedAtMs: curSess?.activeRoundAnimating ? Number(curSess.roundStartedAtMs || 0) : 0,
        activeRoundRemainingMs: remainingMs,
        triggerCount,
        triggerLog: triggerLog.map((x) => ({ ...x })),
        activeSessionAnimating: Boolean(curSess?.activeRoundAnimating),
        fullImmersiveActive: isFullImmersiveThinkingNow(),
        hostBaseHex,
        hostLightBaseHex,
        themeMix,
        weights: { ...weights },
        targets: { ...targets },
        scope: cfg.dynamicBgScope,
        spread: cfg.dynamicBgSpread,
        isLightTheme,
        chatViewHidden,
        liteModeSuspended: isLiteModeSuspended(),
        colorLogoMounted: Boolean(mountedColorLogoEl && mountedColorLogoEl.isConnected),
        pausedReason,
        canvasMounted: Boolean(canvasEl && canvasEl.isConnected)
      };
    }

    function resetMetrics() {
      frameCount = 0;
      throttledSkippedFrames = 0;
      fpsFrames = 0;
      lastFps = 0;
      ambientWriteCount = 0;
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      started = false;
      unbindLiteModeListeners();
      detachGlobalListeners();
      teardownStyleAndCanvas();
      cleanupOrphanDynamicBgCanvas();
      sessionStates.clear();
    }

    return {
      start,
      dispose,
      setConfig,
      getConfig: () => ({ ...cfg }),
      updateHostSignal,
      notifyNewSession,
      notifyThemeChange,
      notifyLayoutBoundsChanged,
      setChatViewHidden,
      setLiteModeSuspended,
      syncTargets,
      getMetrics,
      resetMetrics,
      setStateForTest,
      setReducedMotionForTest,
      simulateContextLostForTest,
      simulateContextRestoredForTest
    };
  }

  const activeDynamicBgPreviewByDoc = new WeakMap();
  let lastActiveDynamicBgPreview = null;

  function disposeStaleDynamicBgPreviewForDoc(doc, currentSec = null, forceDispose = false) {
    const entry = doc ? activeDynamicBgPreviewByDoc.get(doc) : lastActiveDynamicBgPreview;
    if (!entry || !entry.ctrl) return;
    const isDifferentSec = currentSec ? entry.sec !== currentSec : false;
    const isDetached = entry.sec?.isConnected === false || entry.cardEl?.isConnected === false;
    if (forceDispose || isDifferentSec || isDetached) {
      try { entry.ctrl.dispose(); } catch { }
      if (doc && activeDynamicBgPreviewByDoc.get(doc) === entry) {
        activeDynamicBgPreviewByDoc.delete(doc);
      }
      if (lastActiveDynamicBgPreview === entry) {
        lastActiveDynamicBgPreview = null;
      }
    }
  }

  function createDynamicBgPreviewController(root, opts = {}) {
    const sec = findInRoot(root, 'ag-ns-sec-dynamic-bg');
    const advBody = findInRoot(root, 'ag-dbg-advanced-body');
    const cardEl = findInRoot(root, 'ag-dbg-preview-card');
    const canvasEl = findInRoot(root, 'ag-dbg-preview-canvas');
    const stageEl = findInRoot(root, 'ag-dbg-preview-stage');
    if (!sec || !advBody || !cardEl || !canvasEl) return null;

    const doc = opts.document || cardEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (sec.__agDbgPreviewCtrl) {
      try { sec.__agDbgPreviewCtrl.dispose(); } catch { }
      sec.__agDbgPreviewCtrl = null;
    }
    disposeStaleDynamicBgPreviewForDoc(doc, sec, true);

    const win = opts.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const nowMsFn = typeof opts.nowMs === 'function'
      ? opts.nowMs
      : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
    const rafFn = typeof opts.requestAnimationFrame === 'function'
      ? opts.requestAnimationFrame
      : (cb) => (win && typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame(cb) : setTimeout(() => cb(nowMsFn()), 16));
    const cafFn = typeof opts.cancelAnimationFrame === 'function'
      ? opts.cancelAnimationFrame
      : (id) => {
        if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id);
        else clearTimeout(id);
      };

    let cfg = normalizeDynamicBgConfig(opts.initialConfig);
    let previewMode = 'thinking';
    let themeMode = 'auto';
    let hostIsLight = Boolean(opts.isLightTheme);
    let currentLang = opts.lang || 'zh-CN';
    let currentTFn = typeof opts.t === 'function' ? opts.t : null;
    let isIntersecting = true;
    let disposed = false;
    let wasConnected = cardEl.isConnected !== false;
    let rafId = null;
    let pausedReason = 'collapsed';
    let frameCount = 0;
    let lastFrameMs = 0;
    let entranceStartSec = nowMsFn() * 0.001;
    let thinkingCycleStartSec = nowMsFn() * 0.001;
    let previewStagePhase = 'thinking';
    let themeMix = hostIsLight ? 1.0 : 0.0;
    let weights = { entrance: 0, typing: 0, thinking: 1, answering: 0 };
    let surfaceEngine = null;
    let io = null;
    let mo = null;
    let detachMo = null;
    const boundButtonListeners = [];
    const statusBadgeEl = findInRoot(root, 'ag-dbg-preview-status');

    const resolveEffectiveLight = () => {
      if (themeMode === 'light') return true;
      if (themeMode === 'dark') return false;
      return hostIsLight;
    };

    const isDocumentHiddenNow = () => {
      try {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        if (win) {
          const sx = Number(win.screenX);
          const sy = Number(win.screenY);
          if ((Number.isFinite(sx) && sx <= -30000) || (Number.isFinite(sy) && sy <= -30000)) return true;
        }
        return false;
      } catch {
        return false;
      }
    };

    const isContainerHiddenNow = () => {
      if (advBody.hidden || sec.hidden) return true;
      if (cardEl.isConnected === false) return true;
      if (typeof cardEl.getBoundingClientRect === 'function') {
        try {
          const r = cardEl.getBoundingClientRect();
          if (r && r.width === 0 && r.height === 0 && win && typeof win.getComputedStyle === 'function') {
            const cs = win.getComputedStyle(cardEl);
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return true;
            const advCs = win.getComputedStyle(advBody);
            if (advCs && advCs.display === 'none') return true;
            const secCs = win.getComputedStyle(sec);
            if (secCs && secCs.display === 'none') return true;
          }
        } catch { }
      }
      return false;
    };

    const canRunNow = () => {
      if (disposed) return { ok: false, reason: 'disposed' };
      if (doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true') return { ok: false, reason: 'lite_mode' };
      if (advBody.hidden) return { ok: false, reason: 'collapsed' };
      if (sec.hidden) return { ok: false, reason: 'section_hidden' };
      if (cardEl.isConnected === false) return { ok: false, reason: 'disconnected' };
      if (!isIntersecting) return { ok: false, reason: 'out_of_viewport' };
      if (isDocumentHiddenNow()) return { ok: false, reason: 'document_hidden' };
      if (isContainerHiddenNow()) return { ok: false, reason: 'not_visible' };
      return { ok: true, reason: '' };
    };

    const syncStageAttrs = () => {
      const effLight = resolveEffectiveLight();
      stageEl?.setAttribute?.('data-preview-theme', effLight ? 'light' : 'dark');
      stageEl?.setAttribute?.('data-preview-mode', previewMode);
      stageEl?.setAttribute?.('data-dot-trigger', cfg.dynamicBgDotTrigger);
      stageEl?.setAttribute?.('data-thinking-duration-mode', cfg.dynamicBgThinkingDurationMode);
      stageEl?.setAttribute?.('data-thinking-duration-sec', String(cfg.dynamicBgThinkingDurationSec));
      const modeBtns = cardEl.querySelectorAll ? Array.from(cardEl.querySelectorAll('[data-ag-dbg-pv-mode]')) : [];
      for (const b of modeBtns) {
        const active = b.getAttribute('data-ag-dbg-pv-mode') === previewMode;
        b.classList?.toggle?.('is-active', active);
        b.setAttribute?.('aria-pressed', active ? 'true' : 'false');
      }
      const themeBtns = cardEl.querySelectorAll ? Array.from(cardEl.querySelectorAll('[data-ag-dbg-pv-theme]')) : [];
      for (const b of themeBtns) {
        const active = b.getAttribute('data-ag-dbg-pv-theme') === themeMode;
        b.classList?.toggle?.('is-active', active);
        b.setAttribute?.('aria-pressed', active ? 'true' : 'false');
      }
      if (statusBadgeEl) {
        let label = '';
        if (previewMode === 'entrance') {
          label = cfg.dynamicBgDotTrigger === 'cold_only'
            ? resolveText('dynamicBg.dotTrigger.coldOnly', currentLang, currentTFn)
            : resolveText('dynamicBg.dotTrigger.coldAndNew', currentLang, currentTFn);
        } else if (previewMode === 'thinking') {
          if (cfg.dynamicBgThinkingDurationMode === 'until_answer_end') {
            label = resolveText('dynamicBg.thinkingDuration.untilAnswerEnd', currentLang, currentTFn);
          } else if (cfg.dynamicBgThinkingDurationMode === 'fixed_seconds') {
            label = `${resolveText('dynamicBg.thinkingDuration.fixedSeconds', currentLang, currentTFn)} · ${cfg.dynamicBgThinkingDurationSec}s`;
          } else {
            label = resolveText('dynamicBg.thinkingDuration.untilThinkingEnd', currentLang, currentTFn);
          }
        } else {
          label = resolveText('dynamicBg.preview.answering', currentLang, currentTFn);
        }
        statusBadgeEl.textContent = label;
      }
    };

    const computePreviewTargets = (nowSec) => {
      if (previewMode === 'entrance') {
        const cycleDur = Math.max(cfg.dynamicBgDotDuration, 0.8) + 1.45;
        const entElapsed = Math.max(0, nowSec - entranceStartSec);
        if (cfg.dynamicBgDotTrigger === 'cold_only') {
          previewStagePhase = entElapsed >= Math.max(cfg.dynamicBgDotDuration, 0.8) + 0.9 ? 'entrance_steady' : 'entrance_pulse';
        } else {
          previewStagePhase = 'entrance_loop';
        }
        return { entrance: 1, typing: 0, thinking: 0, answering: 0 };
      }
      if (previewMode === 'answering') {
        previewStagePhase = 'answering';
        return { entrance: 0, typing: 0, thinking: 0, answering: 1 };
      }
      const durMode = cfg.dynamicBgThinkingDurationMode;
      const elapsed = Math.max(0, nowSec - thinkingCycleStartSec);
      if (durMode === 'until_answer_end') {
        const cycleTotal = 6.8;
        const t = elapsed % cycleTotal;
        if (t < 2.6) {
          previewStagePhase = 'thinking';
          return { entrance: 0, typing: 0, thinking: 1, answering: 0 };
        }
        if (t < 5.4) {
          previewStagePhase = 'answering_hold';
          return { entrance: 0, typing: 0, thinking: 0, answering: 1 };
        }
        previewStagePhase = 'fading_done';
        return { entrance: 0, typing: 0, thinking: 0, answering: 0 };
      }
      if (durMode === 'fixed_seconds') {
        const secVal = Math.max(3, Number(cfg.dynamicBgThinkingDurationSec) || 15);
        const demoHold = secVal <= 6 ? secVal : Math.min(6.0, 2.2 + ((secVal - 6) / 114) * 3.8);
        const cycleTotal = demoHold + 1.4;
        const t = elapsed % cycleTotal;
        if (t < demoHold) {
          previewStagePhase = 'fixed_hold';
          return { entrance: 0, typing: 0, thinking: 1, answering: 0 };
        }
        previewStagePhase = 'fixed_expired';
        return { entrance: 0, typing: 0, thinking: 0, answering: 0 };
      }
      const cycleTotal = 4.6;
      const t = elapsed % cycleTotal;
      if (t < 3.1) {
        previewStagePhase = 'thinking';
        return { entrance: 0, typing: 0, thinking: 1, answering: 0 };
      }
      previewStagePhase = 'thinking_ended_fade';
      return { entrance: 0, typing: 0, thinking: 0, answering: 0 };
    };

    const syncCanvasSize = () => {
      const rect = safeRect(stageEl || canvasEl);
      const cssW = Math.max(220, Math.round(rect?.width || 440));
      const cssH = Math.max(96, Math.round(rect?.height || 132));
      const dpr = resolveEffectiveDprForPolicy(win?.devicePixelRatio, cfg.dynamicBgPerfPolicy, previewMode, weights);
      const pw = Math.max(1, Math.round(cssW * dpr));
      const ph = Math.max(1, Math.round(cssH * dpr));
      if (canvasEl.width !== pw || canvasEl.height !== ph) {
        canvasEl.width = pw;
        canvasEl.height = ph;
        surfaceEngine?.syncViewport?.();
      }
      return dpr;
    };

    const releasePreviewCanvasBuffer = () => {
      try {
        if (canvasEl.width !== 0) canvasEl.width = 0;
        if (canvasEl.height !== 0) canvasEl.height = 0;
        const fb = surfaceEngine?.getFallbackCanvas?.();
        if (fb) {
          fb.width = 0;
          fb.height = 0;
        }
      } catch { }
    };

    const ensureEngine = () => {
      if (!surfaceEngine) {
        surfaceEngine = createDynamicBgSurfaceEngine(canvasEl, {
          document: doc,
          fallbackHostEl: stageEl || cardEl
        });
        surfaceEngine.init();
      } else if (surfaceEngine.getMode() === 'idle' && !surfaceEngine.isContextLost?.()) {
        surfaceEngine.init();
      }
    };

    const stopRaf = (reason = 'paused') => {
      if (rafId !== null) {
        try { cafFn(rafId); } catch { }
        rafId = null;
      }
      pausedReason = reason;
      if (
        reason === 'collapsed'
        || reason === 'section_hidden'
        || reason === 'not_visible'
        || reason === 'disconnected'
        || reason === 'document_hidden'
        || reason === 'disposed'
      ) {
        releasePreviewCanvasBuffer();
      }
    };

    const renderPreviewFrame = (nowMs) => {
      ensureEngine();
      const dpr = syncCanvasSize();
      const nowSec = nowMs * 0.001;
      const cycleDur = Math.max(cfg.dynamicBgDotDuration, 0.8) + 1.45;
      let entElapsed = Math.max(0, nowSec - entranceStartSec);
      if (previewMode === 'entrance' && cfg.dynamicBgDotTrigger !== 'cold_only' && entElapsed > cycleDur) {
        entranceStartSec = nowSec;
        entElapsed = 0;
      }
      const rendered = surfaceEngine.renderFrame({
        dpr,
        nowSec,
        entranceElapsedSec: entElapsed,
        weights,
        cfg,
        darkBaseRgb: DEFAULT_DARK_BASE_RGB,
        lightBaseRgb: DEFAULT_LIGHT_BASE_RGB,
        darkBaseHex: '#141415',
        lightBaseHex: '#fcfcfd',
        themeMix
      });
      if (rendered) frameCount += 1;
    };

    const checkDisconnectedAndDispose = (forceOnDisconnected = false) => {
      if (disposed) return true;
      if (cardEl.isConnected === true) {
        wasConnected = true;
        return false;
      }
      if (cardEl.isConnected === false && (wasConnected || forceOnDisconnected)) {
        dispose();
        return true;
      }
      return false;
    };

    const onFrame = (nowMs) => {
      rafId = null;
      if (checkDisconnectedAndDispose(true)) return;
      const check = canRunNow();
      if (!check.ok) {
        stopRaf(check.reason);
        return;
      }
      const previewThinkingThrottle = previewMode === 'thinking'
        || previewMode === 'answering'
        || doc?.documentElement?.getAttribute?.(DYNAMIC_BG_THINKING_ACTIVE_ATTR) === 'true';
      const minPreviewIntervalMs = previewThinkingThrottle
        ? (cfg.dynamicBgPerfPolicy === 'eco' ? DYNAMIC_BG_ECO_THINKING_FRAME_INTERVAL_MS : DYNAMIC_BG_THINKING_FRAME_INTERVAL_MS)
        : 15;
      const frameDeltaMs = nowMs - lastFrameMs;
      if (frameCount > 0 && frameDeltaMs >= 0 && frameDeltaMs < minPreviewIntervalMs) {
        rafId = rafFn(onFrame);
        return;
      }

      const dt = Math.min(Math.max(frameDeltaMs / 1000, 0), previewThinkingThrottle ? 0.12 : 0.05);
      lastFrameMs = nowMs;

      const tgtLight = resolveEffectiveLight() ? 1.0 : 0.0;
      themeMix += (tgtLight - themeMix) * (1 - Math.exp(-10.0 * dt));
      if (Math.abs(tgtLight - themeMix) < 0.002) themeMix = tgtLight;

      const tgts = computePreviewTargets(nowMs * 0.001);
      for (const k of ['entrance', 'typing', 'thinking', 'answering']) {
        const rate = tgts[k] < weights[k] ? 10.0 : 9.0;
        weights[k] += (tgts[k] - weights[k]) * (1 - Math.exp(-rate * dt));
        if (Math.abs(tgts[k] - weights[k]) < 0.002) weights[k] = tgts[k];
      }

      renderPreviewFrame(nowMs);
      rafId = rafFn(onFrame);
    };

    const syncVisibility = () => {
      if (checkDisconnectedAndDispose(false)) return false;
      const check = canRunNow();
      if (!check.ok) {
        stopRaf(check.reason);
        return false;
      }
      pausedReason = '';
      if (rafId === null) {
        lastFrameMs = nowMsFn();
        renderPreviewFrame(lastFrameMs);
        rafId = rafFn(onFrame);
      }
      return true;
    };

    const setMode = (nextMode) => {
      if (checkDisconnectedAndDispose(false)) return;
      if (nextMode !== 'entrance' && nextMode !== 'thinking' && nextMode !== 'answering') return;
      previewMode = nextMode;
      const nowSec = nowMsFn() * 0.001;
      if (nextMode === 'entrance') {
        entranceStartSec = nowSec;
      } else if (nextMode === 'thinking') {
        thinkingCycleStartSec = nowSec;
      }
      syncStageAttrs();
      if (canRunNow().ok) {
        renderPreviewFrame(nowMsFn());
        syncVisibility();
      }
    };

    const setLocale = (lang, tFn = null) => {
      if (checkDisconnectedAndDispose(false)) return;
      if (lang) currentLang = lang;
      if (typeof tFn === 'function') currentTFn = tFn;
      syncStageAttrs();
    };

    const setThemeMode = (nextTheme) => {
      if (checkDisconnectedAndDispose(false)) return;
      if (nextTheme !== 'auto' && nextTheme !== 'dark' && nextTheme !== 'light') return;
      themeMode = nextTheme;
      syncStageAttrs();
      if (canRunNow().ok) {
        renderPreviewFrame(nowMsFn());
        syncVisibility();
      }
    };

    const setHostLightTheme = (isLight) => {
      if (checkDisconnectedAndDispose(false)) return;
      hostIsLight = Boolean(isLight);
      syncStageAttrs();
      if (canRunNow().ok) {
        renderPreviewFrame(nowMsFn());
      }
    };

    const setConfig = (nextRaw) => {
      if (checkDisconnectedAndDispose(false)) return;
      const prevPitch = cfg.dynamicBgDotPitch;
      const prevGlow = cfg.dynamicBgDotGlow;
      const prevDur = cfg.dynamicBgDotDuration;
      const prevDotTrigger = cfg.dynamicBgDotTrigger;
      const prevDurMode = cfg.dynamicBgThinkingDurationMode;
      const prevDurSec = cfg.dynamicBgThinkingDurationSec;
      cfg = normalizeDynamicBgConfig(nextRaw);
      const dotChanged = (
        cfg.dynamicBgDotPitch !== prevPitch
        || cfg.dynamicBgDotGlow !== prevGlow
        || cfg.dynamicBgDotDuration !== prevDur
        || cfg.dynamicBgDotTrigger !== prevDotTrigger
      );
      const durChanged = (
        cfg.dynamicBgThinkingDurationMode !== prevDurMode
        || cfg.dynamicBgThinkingDurationSec !== prevDurSec
      );
      if (dotChanged && previewMode === 'entrance') {
        entranceStartSec = nowMsFn() * 0.001;
      }
      if (durChanged && previewMode === 'thinking') {
        thinkingCycleStartSec = nowMsFn() * 0.001;
      }
      syncStageAttrs();
      if (canRunNow().ok) {
        renderPreviewFrame(nowMsFn());
        syncVisibility();
      }
    };

    const onWebGLContextLost = (ev) => {
      if (disposed) return;
      if (checkDisconnectedAndDispose(true)) return;
      if (surfaceEngine) {
        surfaceEngine.handleContextLost(ev);
        surfaceEngine.syncViewport();
        if (canRunNow().ok) {
          renderPreviewFrame(nowMsFn());
        }
      }
    };

    const onWebGLContextRestored = () => {
      if (disposed) return;
      if (checkDisconnectedAndDispose(true)) return;
      if (surfaceEngine) {
        surfaceEngine.handleContextRestored();
        syncCanvasSize();
        surfaceEngine.syncViewport();
        if (canRunNow().ok) {
          renderPreviewFrame(nowMsFn());
          syncVisibility();
        }
      }
    };

    canvasEl.addEventListener?.('webglcontextlost', onWebGLContextLost, false);
    canvasEl.addEventListener?.('webglcontextrestored', onWebGLContextRestored, false);

    const onVisibilityChange = () => {
      if (checkDisconnectedAndDispose(true)) return;
      syncVisibility();
    };
    doc?.addEventListener?.('visibilitychange', onVisibilityChange);
    win?.addEventListener?.('focus', onVisibilityChange);
    win?.addEventListener?.('resize', onVisibilityChange);
    win?.addEventListener?.('blur', onVisibilityChange);
    win?.addEventListener?.('pagehide', onVisibilityChange);

    const IO = opts.IntersectionObserver || (typeof win?.IntersectionObserver === 'function' ? win.IntersectionObserver : null);
    if (IO) {
      try {
        io = new IO((entries) => {
          if (checkDisconnectedAndDispose(true)) return;
          const hit = Array.isArray(entries) && entries.length > 0 ? entries[entries.length - 1] : null;
          if (hit) {
            isIntersecting = Boolean(hit.isIntersecting && (hit.intersectionRatio === undefined || hit.intersectionRatio > 0));
            syncVisibility();
          }
        }, { threshold: 0.02 });
        io.observe(cardEl);
      } catch { io = null; }
    }

    const MO = opts.MutationObserver || (typeof win?.MutationObserver === 'function' ? win.MutationObserver : null);
    if (MO) {
      try {
        mo = new MO(() => {
          if (checkDisconnectedAndDispose(true)) return;
          syncVisibility();
        });
        mo.observe(advBody, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
        mo.observe(sec, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
      } catch { mo = null; }

      try {
        const detachTargets = new Set();
        if (sec.parentElement) detachTargets.add(sec.parentElement);
        if (root && root.parentElement) detachTargets.add(root.parentElement);
        if (detachTargets.size > 0) {
          detachMo = new MO(() => {
            checkDisconnectedAndDispose(true);
          });
          for (const parentNode of detachTargets) {
            detachMo.observe(parentNode, { childList: true });
          }
        }
      } catch { detachMo = null; }
    }

    const modeBtns = cardEl.querySelectorAll ? Array.from(cardEl.querySelectorAll('[data-ag-dbg-pv-mode]')) : [];
    for (const btn of modeBtns) {
      const onClick = () => {
        setMode(btn.getAttribute('data-ag-dbg-pv-mode'));
      };
      btn.addEventListener?.('click', onClick);
      boundButtonListeners.push([btn, onClick]);
    }
    const themeBtns = cardEl.querySelectorAll ? Array.from(cardEl.querySelectorAll('[data-ag-dbg-pv-theme]')) : [];
    for (const btn of themeBtns) {
      const onClick = () => {
        setThemeMode(btn.getAttribute('data-ag-dbg-pv-theme'));
      };
      btn.addEventListener?.('click', onClick);
      boundButtonListeners.push([btn, onClick]);
    }

    let registryEntry = null;

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      stopRaf('disposed');
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      win?.removeEventListener?.('focus', onVisibilityChange);
      win?.removeEventListener?.('resize', onVisibilityChange);
      win?.removeEventListener?.('blur', onVisibilityChange);
      win?.removeEventListener?.('pagehide', onVisibilityChange);
      try {
        canvasEl.removeEventListener?.('webglcontextlost', onWebGLContextLost, false);
        canvasEl.removeEventListener?.('webglcontextrestored', onWebGLContextRestored, false);
      } catch { }
      for (const [btn, fn] of boundButtonListeners) {
        try { btn.removeEventListener?.('click', fn); } catch { }
      }
      boundButtonListeners.length = 0;
      try { io?.disconnect?.(); } catch { }
      try { mo?.disconnect?.(); } catch { }
      try { detachMo?.disconnect?.(); } catch { }
      io = null;
      mo = null;
      detachMo = null;
      try { surfaceEngine?.release?.({ loseContext: true }); } catch { }
      surfaceEngine = null;
      releasePreviewCanvasBuffer();
      if (sec.__agDbgPreviewCtrl === controller) {
        sec.__agDbgPreviewCtrl = null;
      }
      if (doc && registryEntry && activeDynamicBgPreviewByDoc.get(doc) === registryEntry) {
        activeDynamicBgPreviewByDoc.delete(doc);
      }
      if (lastActiveDynamicBgPreview === registryEntry) {
        lastActiveDynamicBgPreview = null;
      }
    };

    const controller = {
      setConfig,
      setMode,
      setThemeMode,
      setHostLightTheme,
      setLocale,
      syncVisibility,
      setIntersectingForTest: (val) => { isIntersecting = Boolean(val); syncVisibility(); },
      getMetrics: () => ({
        disposed,
        rafActive: rafId !== null,
        pausedReason,
        frameCount,
        previewMode,
        previewStagePhase,
        perfPolicy: cfg.dynamicBgPerfPolicy,
        canvasPixelArea: canvasEl ? (canvasEl.width * canvasEl.height) : 0,
        dotTrigger: cfg.dynamicBgDotTrigger,
        thinkingDurationMode: cfg.dynamicBgThinkingDurationMode,
        thinkingDurationSec: cfg.dynamicBgThinkingDurationSec,
        themeMode,
        effectiveLight: resolveEffectiveLight(),
        rendererMode: surfaceEngine ? surfaceEngine.getMode() : 'idle',
        contextLost: Boolean(surfaceEngine?.isContextLost?.()),
        isIntersecting
      }),
      dispose
    };

    registryEntry = { ctrl: controller, sec, cardEl };
    if (doc) activeDynamicBgPreviewByDoc.set(doc, registryEntry);
    lastActiveDynamicBgPreview = registryEntry;
    sec.__agDbgPreviewCtrl = controller;

    syncStageAttrs();
    syncVisibility();

    return controller;
  }

  function buildDynamicBgSettingsCss() {
    return `
.ag-dbg-range-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 196px;
}
.ag-dbg-range {
  -webkit-appearance: none;
  appearance: none;
  width: 136px;
  height: 5px;
  border-radius: 999px;
  outline: none;
  background: linear-gradient(
    to right,
    var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6))) 0%,
    var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6))) var(--ag-range-pct, 50%),
    var(--ag-range-track-bg, var(--ag-ns-bg-seg-track, rgba(128, 136, 152, 0.24))) var(--ag-range-pct, 50%),
    var(--ag-range-track-bg, var(--ag-ns-bg-seg-track, rgba(128, 136, 152, 0.24))) 100%
  );
  accent-color: var(--ag-ns-accent, var(--primary, #3274f6));
  cursor: pointer;
}
.ag-dbg-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6)));
  border: 2px solid var(--ag-ns-bg-content, #ffffff);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
  cursor: pointer;
  transform: scale(1);
  transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 150ms ease;
}
.ag-dbg-range:not(:disabled):hover::-webkit-slider-thumb,
.ag-dbg-range:not(:disabled):focus-visible::-webkit-slider-thumb {
  will-change: transform, box-shadow;
  transform: scale(1.18);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6))) 26%, transparent), 0 2px 6px rgba(0, 0, 0, 0.35);
}
.ag-dbg-range:not(:disabled):active::-webkit-slider-thumb {
  transform: scale(1.08);
  box-shadow: 0 0 0 5px color-mix(in srgb, var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6))) 34%, transparent), 0 1px 4px rgba(0, 0, 0, 0.38);
}
@media (prefers-reduced-motion: reduce) {
  .ag-dbg-range::-webkit-slider-thumb {
    transition: none !important;
    transform: none !important;
  }
}
.ag-dbg-range:disabled {
  opacity: 0.45;
  filter: grayscale(0.9);
  cursor: not-allowed;
}
.ag-dbg-val {
  min-width: 48px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--ag-ns-text-secondary);
}
.ag-ns-row.is-sub-disabled .ag-dbg-val {
  opacity: 0.6;
}
.ag-dbg-row-disabled {
  opacity: 0.48;
  pointer-events: none;
}
.ag-dbg-preview-card {
  position: sticky;
  top: 8px;
  z-index: 4;
  margin: 4px 0 12px;
  padding: 10px 12px 12px;
  border-radius: 12px;
  border: 1px solid var(--ag-ns-border-card, rgba(128, 134, 148, 0.22));
  background: var(--ag-ns-bg-content, rgba(24, 26, 32, 0.96));
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.14);
}
.ag-dbg-preview-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 9px;
}
.ag-dbg-preview-title {
  font-size: 12px;
  font-weight: 450;
  color: var(--ag-ns-text-primary);
}
.ag-dbg-preview-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.ag-dbg-pv-group {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 8px;
  background: var(--ag-ns-bg-seg-track, rgba(127, 134, 148, 0.14));
  border: 1px solid var(--ag-ns-border-control, rgba(127, 134, 148, 0.16));
  gap: 2px;
}
.ag-dbg-pv-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--ag-ns-text-secondary);
  font-size: 11px;
  font-weight: 400;
  line-height: 1;
  padding: 5px 8px;
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition: background-color 160ms ease, color 160ms ease;
}
.ag-dbg-pv-btn:hover {
  color: var(--ag-ns-text-primary);
}
.ag-dbg-pv-btn.is-active {
  background: var(--ag-ns-bg-seg-active, rgba(255, 255, 255, 0.14));
  color: var(--ag-ns-text-primary);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.14);
}
.ag-dbg-pv-btn:focus {
  outline: none;
}
.ag-dbg-pv-btn:focus-visible {
  outline: 2px solid var(--ag-ns-accent, #3274f6);
  outline-offset: -2px;
}
.ag-dbg-pv-reset {
  padding: 5px 9px;
  font-size: 11px;
  border-radius: 7px;
  min-height: 0;
}
.ag-dbg-preview-stage {
  position: relative;
  width: 100%;
  height: 132px;
  border-radius: 9px;
  overflow: hidden;
  border: 1px solid rgba(128, 136, 152, 0.22);
  background: #141415;
}
.ag-dbg-preview-stage[data-preview-theme="light"] {
  background: #fcfcfd;
}
.ag-dbg-preview-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}
.ag-dbg-preview-mock-ui {
  position: relative;
  z-index: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 10px 12px;
  pointer-events: none;
}
.ag-dbg-preview-mock-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.ag-dbg-preview-mock-pill {
  height: 7px;
  width: 68px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.22);
}
.ag-dbg-preview-stage[data-preview-theme="light"] .ag-dbg-preview-mock-pill {
  background: rgba(24, 34, 52, 0.14);
}
.ag-dbg-preview-status {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 400;
  line-height: 1.3;
  color: rgba(244, 247, 255, 0.88);
  background: rgba(16, 18, 26, 0.44);
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  max-width: 68%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ag-dbg-preview-stage[data-preview-theme="light"] .ag-dbg-preview-status {
  color: rgba(22, 32, 48, 0.84);
  background: rgba(255, 255, 255, 0.68);
  border-color: rgba(24, 34, 52, 0.12);
}
.ag-dbg-preview-mock-bubble {
  align-self: flex-end;
  width: 44%;
  height: 22px;
  border-radius: 10px;
  background: rgba(36, 38, 44, 0.56);
  border: 1px solid rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(8px);
}
.ag-dbg-preview-stage[data-preview-theme="light"] .ag-dbg-preview-mock-bubble {
  background: rgba(255, 255, 255, 0.72);
  border-color: rgba(24, 34, 52, 0.08);
}
.ag-dbg-preview-mock-composer {
  width: 78%;
  align-self: center;
  height: 24px;
  border-radius: 8px;
  background: rgba(24, 26, 30, 0.58);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(8px);
}
.ag-dbg-preview-stage[data-preview-theme="light"] .ag-dbg-preview-mock-composer {
  background: rgba(255, 255, 255, 0.78);
  border-color: rgba(24, 34, 52, 0.1);
}
`;
  }

  function buildDynamicBgSettingsHtml(tFn = null) {
    const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    const activeLang = (g && typeof g.__AG_PANEL_LANG__ === 'string') ? g.__AG_PANEL_LANG__ : 'zh-CN';
    const tr = (k) => resolveText(k, activeLang, tFn);
    return `
  <div id="ag-ns-sec-dynamic-bg" class="ag-ns-group" data-section-id="dynamic-bg-card" data-ag-ns-subpage="appearance" data-ag-ns-flat-tab="visual" hidden>
    <h2 class="ag-ns-group-title" data-i18n="dynamicBg.group.title">${tr('dynamicBg.group.title')}</h2>
    <div class="ag-ns-card">
      <div id="ag-dbg-lite-pause-banner" class="ag-ns-lite-paused-banner" data-ag-lite-paused-banner="dynamicBg" data-i18n="ns.liteMode.pausedByLite" role="status" hidden>${resolveLiteModePausedText(activeLang, tFn)}</div>
      <div id="ag-dbg-row-enabled" class="ag-ns-row is-switch-row" data-ag-dbg-switch-row="dynamicBgEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgEnabled" class="ag-ns-row-title" data-i18n="dynamicBg.enabled.title">${tr('dynamicBg.enabled.title')}</div>
          <div id="ag-dbg-desc-dynamicBgEnabled" class="ag-ns-row-desc" data-i18n="dynamicBg.enabled.desc">${tr('dynamicBg.enabled.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-dbg-sw-dynamicBgEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-dbg-switch="dynamicBgEnabled" aria-labelledby="ag-dbg-title-dynamicBgEnabled" aria-describedby="ag-dbg-desc-dynamicBgEnabled"></button>
        </div>
      </div>

      <div id="ag-dbg-row-color-logo" class="ag-ns-row is-switch-row" data-ag-dbg-switch-row="dynamicBgColorLogo">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgColorLogo" class="ag-ns-row-title" data-i18n="dynamicBg.colorLogo.title">${tr('dynamicBg.colorLogo.title')}</div>
          <div id="ag-dbg-desc-dynamicBgColorLogo" class="ag-ns-row-desc" data-i18n="dynamicBg.colorLogo.desc">${tr('dynamicBg.colorLogo.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-dbg-sw-dynamicBgColorLogo" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-dbg-switch="dynamicBgColorLogo" aria-labelledby="ag-dbg-title-dynamicBgColorLogo" aria-describedby="ag-dbg-desc-dynamicBgColorLogo"></button>
        </div>
      </div>

      <div id="ag-dbg-row-params-toggle" class="ag-ns-collapse-toggle-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="dynamicBg.params.title">${tr('dynamicBg.params.title')}</div>
          <div class="ag-ns-row-desc" data-i18n="dynamicBg.params.desc">${tr('dynamicBg.params.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-dbg-toggle-params" class="ag-ns-btn" aria-expanded="false" aria-controls="ag-dbg-params-body" data-label-expand="${tr('dynamicBg.params.expand')}" data-label-collapse="${tr('dynamicBg.params.collapse')}">
            <span id="ag-dbg-toggle-params-label" data-i18n="dynamicBg.params.expand">${tr('dynamicBg.params.expand')}</span>
            <svg class="ag-ns-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
      </div>

      <div id="ag-dbg-params-body" class="ag-dbg-params-body" hidden>
      <div id="ag-dbg-row-scope" class="ag-ns-row" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgScope" class="ag-ns-row-title" data-i18n="dynamicBg.scope.title">${tr('dynamicBg.scope.title')}</div>
          <div id="ag-dbg-desc-dynamicBgScope" class="ag-ns-row-desc" data-i18n="dynamicBg.scope.desc">${tr('dynamicBg.scope.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" data-ag-dbg-seg="dynamicBgScope" aria-labelledby="ag-dbg-title-dynamicBgScope">
            <button type="button" id="ag-dbg-scope-canvas" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="canvas" data-i18n="dynamicBg.scope.canvas">${tr('dynamicBg.scope.canvas')}</button>
            <button type="button" id="ag-dbg-scope-full" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="full" data-i18n="dynamicBg.scope.full">${tr('dynamicBg.scope.full')}</button>
          </div>
        </div>
      </div>

      <div id="ag-dbg-row-spread" class="ag-ns-row" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgSpread" class="ag-ns-row-title" data-i18n="dynamicBg.spread.title">${tr('dynamicBg.spread.title')}</div>
          <div id="ag-dbg-desc-dynamicBgSpread" class="ag-ns-row-desc" data-i18n="dynamicBg.spread.desc">${tr('dynamicBg.spread.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" data-ag-dbg-seg="dynamicBgSpread" aria-labelledby="ag-dbg-title-dynamicBgSpread">
            <button type="button" id="ag-dbg-spread-top" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="top" data-i18n="dynamicBg.spread.top">${tr('dynamicBg.spread.top')}</button>
            <button type="button" id="ag-dbg-spread-wide" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="wide" data-i18n="dynamicBg.spread.wide">${tr('dynamicBg.spread.wide')}</button>
          </div>
        </div>
      </div>

      <div id="ag-dbg-row-perf-policy" class="ag-ns-row" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgPerfPolicy" class="ag-ns-row-title" data-i18n="dynamicBg.perfPolicy.title">${tr('dynamicBg.perfPolicy.title')}</div>
          <div id="ag-dbg-desc-dynamicBgPerfPolicy" class="ag-ns-row-desc" data-i18n="dynamicBg.perfPolicy.desc">${tr('dynamicBg.perfPolicy.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" data-ag-dbg-seg="dynamicBgPerfPolicy" aria-labelledby="ag-dbg-title-dynamicBgPerfPolicy">
            <button type="button" id="ag-dbg-perf-balanced" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="balanced" data-i18n="dynamicBg.perfPolicy.balanced">${tr('dynamicBg.perfPolicy.balanced')}</button>
            <button type="button" id="ag-dbg-perf-eco" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="eco" data-i18n="dynamicBg.perfPolicy.eco">${tr('dynamicBg.perfPolicy.eco')}</button>
            <button type="button" id="ag-dbg-perf-ultra" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="ultra" data-i18n="dynamicBg.perfPolicy.ultra">${tr('dynamicBg.perfPolicy.ultra')}</button>
          </div>
        </div>
      </div>

      <div id="ag-dbg-row-dot-trigger" class="ag-ns-row" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgDotTrigger" class="ag-ns-row-title" data-i18n="dynamicBg.dotTrigger.title">${tr('dynamicBg.dotTrigger.title')}</div>
          <div id="ag-dbg-desc-dynamicBgDotTrigger" class="ag-ns-row-desc" data-i18n="dynamicBg.dotTrigger.desc">${tr('dynamicBg.dotTrigger.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" data-ag-dbg-seg="dynamicBgDotTrigger" aria-labelledby="ag-dbg-title-dynamicBgDotTrigger">
            <button type="button" id="ag-dbg-dot-trigger-cold-only" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="cold_only" data-i18n="dynamicBg.dotTrigger.coldOnly">${tr('dynamicBg.dotTrigger.coldOnly')}</button>
            <button type="button" id="ag-dbg-dot-trigger-cold-and-new" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="cold_and_new" data-i18n="dynamicBg.dotTrigger.coldAndNew">${tr('dynamicBg.dotTrigger.coldAndNew')}</button>
          </div>
        </div>
      </div>

      <div id="ag-dbg-row-thinking-mode" class="ag-ns-row" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgThinkingMode" class="ag-ns-row-title" data-i18n="dynamicBg.thinkingMode.title">${tr('dynamicBg.thinkingMode.title')}</div>
          <div id="ag-dbg-desc-dynamicBgThinkingMode" class="ag-ns-row-desc" data-i18n="dynamicBg.thinkingMode.desc">${tr('dynamicBg.thinkingMode.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" data-ag-dbg-seg="dynamicBgThinkingMode" aria-labelledby="ag-dbg-title-dynamicBgThinkingMode">
            <button type="button" id="ag-dbg-thinking-first" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="first" data-i18n="dynamicBg.thinkingMode.first">${tr('dynamicBg.thinkingMode.first')}</button>
            <button type="button" id="ag-dbg-thinking-every" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="every" data-i18n="dynamicBg.thinkingMode.every">${tr('dynamicBg.thinkingMode.every')}</button>
          </div>
        </div>
      </div>

      <div id="ag-dbg-row-thinking-duration-mode" class="ag-ns-row" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgThinkingDurationMode" class="ag-ns-row-title" data-i18n="dynamicBg.thinkingDuration.title">${tr('dynamicBg.thinkingDuration.title')}</div>
          <div id="ag-dbg-desc-dynamicBgThinkingDurationMode" class="ag-ns-row-desc" data-i18n="dynamicBg.thinkingDuration.desc">${tr('dynamicBg.thinkingDuration.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" data-ag-dbg-seg="dynamicBgThinkingDurationMode" aria-labelledby="ag-dbg-title-dynamicBgThinkingDurationMode">
            <button type="button" id="ag-dbg-duration-until-thinking-end" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="until_thinking_end" data-i18n="dynamicBg.thinkingDuration.untilThinkingEnd">${tr('dynamicBg.thinkingDuration.untilThinkingEnd')}</button>
            <button type="button" id="ag-dbg-duration-until-answer-end" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="until_answer_end" data-i18n="dynamicBg.thinkingDuration.untilAnswerEnd">${tr('dynamicBg.thinkingDuration.untilAnswerEnd')}</button>
            <button type="button" id="ag-dbg-duration-fixed-seconds" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="fixed_seconds" data-i18n="dynamicBg.thinkingDuration.fixedSeconds">${tr('dynamicBg.thinkingDuration.fixedSeconds')}</button>
          </div>
        </div>
      </div>

      <div id="ag-dbg-row-thinking-duration-sec" class="ag-ns-row" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgThinkingDurationSec" class="ag-ns-row-title" data-i18n="dynamicBg.thinkingDurationSec.title">${tr('dynamicBg.thinkingDurationSec.title')}</div>
          <div id="ag-dbg-desc-dynamicBgThinkingDurationSec" class="ag-ns-row-desc" data-i18n="dynamicBg.thinkingDurationSec.desc">${tr('dynamicBg.thinkingDurationSec.desc')}</div>
        </div>
        <div class="ag-ns-control ag-dbg-range-wrap">
          <input type="range" id="ag-dbg-sl-dynamicBgThinkingDurationSec" class="ag-dbg-range" data-ag-dbg-slider="dynamicBgThinkingDurationSec" min="3" max="120" step="1" value="15" />
          <span id="ag-dbg-val-dynamicBgThinkingDurationSec" class="ag-dbg-val">15s</span>
        </div>
      </div>

      <div id="ag-dbg-row-ambient-tint" class="ag-ns-row is-switch-row" data-ag-dbg-switch-row="dynamicBgAmbientTint" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgAmbientTint" class="ag-ns-row-title" data-i18n="dynamicBg.ambientTint.title">${tr('dynamicBg.ambientTint.title')}</div>
          <div id="ag-dbg-desc-dynamicBgAmbientTint" class="ag-ns-row-desc" data-i18n="dynamicBg.ambientTint.desc">${tr('dynamicBg.ambientTint.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-dbg-sw-dynamicBgAmbientTint" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-dbg-switch="dynamicBgAmbientTint" aria-labelledby="ag-dbg-title-dynamicBgAmbientTint" aria-describedby="ag-dbg-desc-dynamicBgAmbientTint"></button>
        </div>
      </div>

      <div id="ag-dbg-row-translucent-bubbles" class="ag-ns-row is-switch-row" data-ag-dbg-switch-row="dynamicBgTranslucentBubbles" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgTranslucentBubbles" class="ag-ns-row-title" data-i18n="dynamicBg.translucentBubbles.title">${tr('dynamicBg.translucentBubbles.title')}</div>
          <div id="ag-dbg-desc-dynamicBgTranslucentBubbles" class="ag-ns-row-desc" data-i18n="dynamicBg.translucentBubbles.desc">${tr('dynamicBg.translucentBubbles.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-dbg-sw-dynamicBgTranslucentBubbles" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-dbg-switch="dynamicBgTranslucentBubbles" aria-labelledby="ag-dbg-title-dynamicBgTranslucentBubbles" aria-describedby="ag-dbg-desc-dynamicBgTranslucentBubbles"></button>
        </div>
      </div>

      <div id="ag-dbg-row-keep-in-settings" class="ag-ns-row is-switch-row" data-ag-dbg-switch-row="dynamicBgKeepInSettings" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgKeepInSettings" class="ag-ns-row-title" data-i18n="dynamicBg.keepInSettings.title">${tr('dynamicBg.keepInSettings.title')}</div>
          <div id="ag-dbg-desc-dynamicBgKeepInSettings" class="ag-ns-row-desc" data-i18n="dynamicBg.keepInSettings.desc">${tr('dynamicBg.keepInSettings.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-dbg-sw-dynamicBgKeepInSettings" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-dbg-switch="dynamicBgKeepInSettings" aria-labelledby="ag-dbg-title-dynamicBgKeepInSettings" aria-describedby="ag-dbg-desc-dynamicBgKeepInSettings"></button>
        </div>
      </div>

      <div id="ag-dbg-row-advanced-toggle" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="dynamicBg.advanced.title">${tr('dynamicBg.advanced.title')}</div>
          <div class="ag-ns-row-desc" data-i18n="dynamicBg.advanced.desc">${tr('dynamicBg.advanced.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-dbg-toggle-advanced" class="ag-ns-btn" aria-expanded="false" aria-controls="ag-dbg-advanced-body" data-label-expand="${tr('dynamicBg.advanced.expand')}" data-label-collapse="${tr('dynamicBg.advanced.collapse')}">
            <span id="ag-dbg-toggle-advanced-label" data-i18n="dynamicBg.advanced.expand">${tr('dynamicBg.advanced.expand')}</span>
            <svg class="ag-ns-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
      </div>

      <div id="ag-dbg-advanced-body" class="ag-ns-collapse-body" hidden>
        <div id="ag-dbg-preview-card" class="ag-dbg-preview-card" data-ag-dbg-preview="true">
          <div class="ag-dbg-preview-bar">
            <span class="ag-dbg-preview-title" data-i18n="dynamicBg.preview.title">${tr('dynamicBg.preview.title')}</span>
            <div class="ag-dbg-preview-controls">
              <div class="ag-dbg-pv-group" role="group" aria-label="${tr('dynamicBg.preview.title')}">
                <button type="button" id="ag-dbg-pv-mode-entrance" class="ag-dbg-pv-btn" data-ag-dbg-pv-mode="entrance" aria-pressed="false" data-i18n="dynamicBg.preview.entrance">${tr('dynamicBg.preview.entrance')}</button>
                <button type="button" id="ag-dbg-pv-mode-thinking" class="ag-dbg-pv-btn is-active" data-ag-dbg-pv-mode="thinking" aria-pressed="true" data-i18n="dynamicBg.preview.thinking">${tr('dynamicBg.preview.thinking')}</button>
                <button type="button" id="ag-dbg-pv-mode-answering" class="ag-dbg-pv-btn" data-ag-dbg-pv-mode="answering" aria-pressed="false" data-i18n="dynamicBg.preview.answering">${tr('dynamicBg.preview.answering')}</button>
              </div>
              <div class="ag-dbg-pv-group" role="group">
                <button type="button" id="ag-dbg-pv-theme-auto" class="ag-dbg-pv-btn is-active" data-ag-dbg-pv-theme="auto" aria-pressed="true" data-i18n="dynamicBg.preview.themeAuto">${tr('dynamicBg.preview.themeAuto')}</button>
                <button type="button" id="ag-dbg-pv-theme-dark" class="ag-dbg-pv-btn" data-ag-dbg-pv-theme="dark" aria-pressed="false" data-i18n="dynamicBg.preview.themeDark">${tr('dynamicBg.preview.themeDark')}</button>
                <button type="button" id="ag-dbg-pv-theme-light" class="ag-dbg-pv-btn" data-ag-dbg-pv-theme="light" aria-pressed="false" data-i18n="dynamicBg.preview.themeLight">${tr('dynamicBg.preview.themeLight')}</button>
              </div>
              <button type="button" id="ag-dbg-preview-reset" class="ag-ns-btn ag-dbg-pv-reset" data-i18n="dynamicBg.reset.btn">${tr('dynamicBg.reset.btn')}</button>
            </div>
          </div>
          <div id="ag-dbg-preview-stage" class="ag-dbg-preview-stage" data-preview-theme="dark" data-preview-mode="thinking">
            <canvas id="ag-dbg-preview-canvas" class="ag-dbg-preview-canvas" aria-hidden="true"></canvas>
            <div class="ag-dbg-preview-mock-ui" aria-hidden="true">
              <div class="ag-dbg-preview-mock-top"><span class="ag-dbg-preview-mock-pill"></span><span id="ag-dbg-preview-status" class="ag-dbg-preview-status"></span></div>
              <div class="ag-dbg-preview-mock-bubble"></div>
              <div class="ag-dbg-preview-mock-composer"></div>
            </div>
          </div>
        </div>

        <div id="ag-dbg-row-intensity" class="ag-ns-row" data-ag-dbg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="dynamicBg.intensity.title">${tr('dynamicBg.intensity.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="dynamicBg.intensity.desc">${tr('dynamicBg.intensity.desc')}</div>
          </div>
          <div class="ag-ns-control ag-dbg-range-wrap">
            <input type="range" id="ag-dbg-sl-dynamicBgIntensity" class="ag-dbg-range" data-ag-dbg-slider="dynamicBgIntensity" min="0.4" max="1.6" step="0.05" value="1.0" />
            <span id="ag-dbg-val-dynamicBgIntensity" class="ag-dbg-val">1.00x</span>
          </div>
        </div>

        <div id="ag-dbg-row-speed" class="ag-ns-row" data-ag-dbg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="dynamicBg.speed.title">${tr('dynamicBg.speed.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="dynamicBg.speed.desc">${tr('dynamicBg.speed.desc')}</div>
          </div>
          <div class="ag-ns-control ag-dbg-range-wrap">
            <input type="range" id="ag-dbg-sl-dynamicBgSpeed" class="ag-dbg-range" data-ag-dbg-slider="dynamicBgSpeed" min="0.4" max="2.2" step="0.05" value="1.0" />
            <span id="ag-dbg-val-dynamicBgSpeed" class="ag-dbg-val">1.00x</span>
          </div>
        </div>

        <div id="ag-dbg-row-spatial-lag" class="ag-ns-row" data-ag-dbg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="dynamicBg.spatialLag.title">${tr('dynamicBg.spatialLag.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="dynamicBg.spatialLag.desc">${tr('dynamicBg.spatialLag.desc')}</div>
          </div>
          <div class="ag-ns-control ag-dbg-range-wrap">
            <input type="range" id="ag-dbg-sl-dynamicBgSpatialLag" class="ag-dbg-range" data-ag-dbg-slider="dynamicBgSpatialLag" min="0" max="0.55" step="0.02" value="0.24" />
            <span id="ag-dbg-val-dynamicBgSpatialLag" class="ag-dbg-val">0.24</span>
          </div>
        </div>

        <div id="ag-dbg-row-depth" class="ag-ns-row" data-ag-dbg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="dynamicBg.depth.title">${tr('dynamicBg.depth.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="dynamicBg.depth.desc">${tr('dynamicBg.depth.desc')}</div>
          </div>
          <div class="ag-ns-control ag-dbg-range-wrap">
            <input type="range" id="ag-dbg-sl-dynamicBgDepth" class="ag-dbg-range" data-ag-dbg-slider="dynamicBgDepth" min="0.3" max="0.85" step="0.02" value="0.56" />
            <span id="ag-dbg-val-dynamicBgDepth" class="ag-dbg-val">56%</span>
          </div>
        </div>

        <div id="ag-dbg-row-dot-pitch" class="ag-ns-row" data-ag-dbg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="dynamicBg.dotPitch.title">${tr('dynamicBg.dotPitch.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="dynamicBg.dotPitch.desc">${tr('dynamicBg.dotPitch.desc')}</div>
          </div>
          <div class="ag-ns-control ag-dbg-range-wrap">
            <input type="range" id="ag-dbg-sl-dynamicBgDotPitch" class="ag-dbg-range" data-ag-dbg-slider="dynamicBgDotPitch" min="5" max="12" step="0.5" value="8.5" />
            <span id="ag-dbg-val-dynamicBgDotPitch" class="ag-dbg-val">8.5px</span>
          </div>
        </div>

        <div id="ag-dbg-row-dot-glow" class="ag-ns-row" data-ag-dbg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="dynamicBg.dotGlow.title">${tr('dynamicBg.dotGlow.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="dynamicBg.dotGlow.desc">${tr('dynamicBg.dotGlow.desc')}</div>
          </div>
          <div class="ag-ns-control ag-dbg-range-wrap">
            <input type="range" id="ag-dbg-sl-dynamicBgDotGlow" class="ag-dbg-range" data-ag-dbg-slider="dynamicBgDotGlow" min="0.5" max="1.8" step="0.05" value="1.0" />
            <span id="ag-dbg-val-dynamicBgDotGlow" class="ag-dbg-val">1.00x</span>
          </div>
        </div>

        <div id="ag-dbg-row-dot-duration" class="ag-ns-row" data-ag-dbg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="dynamicBg.dotDuration.title">${tr('dynamicBg.dotDuration.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="dynamicBg.dotDuration.desc">${tr('dynamicBg.dotDuration.desc')}</div>
          </div>
          <div class="ag-ns-control ag-dbg-range-wrap">
            <input type="range" id="ag-dbg-sl-dynamicBgDotDuration" class="ag-dbg-range" data-ag-dbg-slider="dynamicBgDotDuration" min="1.0" max="3.5" step="0.1" value="2.0" />
            <span id="ag-dbg-val-dynamicBgDotDuration" class="ag-dbg-val">2.0s</span>
          </div>
        </div>

        <div id="ag-dbg-row-reset" class="ag-ns-row" data-ag-dbg-subcontrol-row="true" style="padding:12px 0 4px;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="dynamicBg.reset.title">${tr('dynamicBg.reset.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="dynamicBg.reset.desc">${tr('dynamicBg.reset.desc')}</div>
          </div>
          <div class="ag-ns-control">
            <button type="button" id="ag-dbg-btn-reset" class="ag-ns-btn" data-i18n="dynamicBg.reset.btn">${tr('dynamicBg.reset.btn')}</button>
          </div>
        </div>
      </div>
      </div>
    </div>
  </div>`;
  }

  function findInRoot(root, id) {
    if (!root || !id) return null;
    if (typeof root.getElementById === 'function') {
      const hit = root.getElementById(id);
      if (hit) return hit;
    }
    return root.querySelector ? root.querySelector('#' + id) : null;
  }

  function initDynamicBgSettings(root, handlers = {}) {
    const sec = findInRoot(root, 'ag-ns-sec-dynamic-bg');
    if (!sec) return;
    const ownerDoc = handlers.document || sec.ownerDocument || (typeof document !== 'undefined' ? document : null);
    disposeStaleDynamicBgPreviewForDoc(ownerDoc, sec, false);
    if (sec.__agDbgInitialized) {
      if (sec.__agDbgPreviewCtrl && sec.__agDbgPreviewCtrl.getMetrics?.()?.disposed) {
        sec.__agDbgPreviewCtrl = createDynamicBgPreviewController(root, {
          document: ownerDoc,
          window: handlers.window,
          initialConfig: sec.__agDbgLastCfg || handlers.initialConfig,
          isLightTheme: Boolean(handlers.isLightTheme)
        });
      }
      return;
    }
    sec.__agDbgInitialized = true;

    const onPatch = typeof handlers.onPatch === 'function' ? handlers.onPatch : () => { };
    const onReset = typeof handlers.onReset === 'function' ? handlers.onReset : () => { };

    const switchKeys = ['dynamicBgEnabled', 'dynamicBgColorLogo', 'dynamicBgAmbientTint', 'dynamicBgTranslucentBubbles', 'dynamicBgKeepInSettings'];
    const switchBtns = {};
    const toggleSwitch = (key) => {
      const btn = switchBtns[key];
      if (!btn || btn.disabled) return;
      const nextVal = btn.getAttribute('aria-checked') !== 'true';
      onPatch({ [key]: nextVal });
    };

    for (const key of switchKeys) {
      const btn = findInRoot(root, `ag-dbg-sw-${key}`);
      switchBtns[key] = btn;
      btn?.addEventListener?.('click', (e) => {
        e.stopPropagation?.();
        toggleSwitch(key);
      });
    }

    const swRows = sec.querySelectorAll ? Array.from(sec.querySelectorAll('[data-ag-dbg-switch-row]')) : [];
    for (const rowEl of swRows) {
      rowEl.addEventListener?.('click', (e) => {
        if (e?.target?.closest?.('button, input, select')) return;
        const key = rowEl.getAttribute('data-ag-dbg-switch-row');
        if (key) toggleSwitch(key);
      });
    }

    const segGroups = sec.querySelectorAll ? Array.from(sec.querySelectorAll('[data-ag-dbg-seg]')) : [];
    for (const grp of segGroups) {
      const key = grp.getAttribute('data-ag-dbg-seg');
      if (!key || !grp.querySelectorAll) continue;
      for (const btn of grp.querySelectorAll('button[data-val]')) {
        btn.addEventListener?.('click', () => {
          if (btn.disabled) return;
          const val = btn.getAttribute('data-val');
          if (val) {
            if (sec.__agDbgLastCfg) {
              sec.__agDbgLastCfg = normalizeDynamicBgConfig({ ...sec.__agDbgLastCfg, [key]: val });
              sec.__agDbgPreviewCtrl?.setConfig?.(sec.__agDbgLastCfg);
            }
            onPatch({ [key]: val });
          }
        });
      }
    }

    const previewCtrl = createDynamicBgPreviewController(root, {
      document: ownerDoc,
      window: handlers.window,
      initialConfig: handlers.initialConfig,
      isLightTheme: Boolean(handlers.isLightTheme)
    });
    if (previewCtrl) {
      sec.__agDbgPreviewCtrl = previewCtrl;
    }

    const paramsBtn = findInRoot(root, 'ag-dbg-toggle-params');
    const paramsBody = findInRoot(root, 'ag-dbg-params-body');
    const paramsLbl = findInRoot(root, 'ag-dbg-toggle-params-label');
    if (paramsBtn && paramsBody) {
      paramsBtn.addEventListener?.('click', () => {
        const nextOpen = Boolean(paramsBody.hidden);
        sec.__agDbgParamsManualOpen = nextOpen;
        paramsBody.hidden = !nextOpen;
        paramsBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        if (paramsLbl) {
          const expTxt = paramsBtn.getAttribute('data-label-expand') || 'Expand Background Options';
          const colTxt = paramsBtn.getAttribute('data-label-collapse') || 'Collapse Background Options';
          paramsLbl.textContent = nextOpen ? colTxt : expTxt;
        }
        sec.__agDbgPreviewCtrl?.syncVisibility?.();
      });
    }

    const advBtn = findInRoot(root, 'ag-dbg-toggle-advanced');
    const advBody = findInRoot(root, 'ag-dbg-advanced-body');
    const advLbl = findInRoot(root, 'ag-dbg-toggle-advanced-label');
    if (advBtn && advBody) {
      advBtn.addEventListener?.('click', () => {
        const nextOpen = Boolean(advBody.hidden);
        advBody.hidden = !nextOpen;
        advBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        if (advLbl) {
          const expTxt = advBtn.getAttribute('data-label-expand') || '展开精调';
          const colTxt = advBtn.getAttribute('data-label-collapse') || '收起精调';
          advLbl.textContent = nextOpen ? colTxt : expTxt;
        }
        sec.__agDbgPreviewCtrl?.syncVisibility?.();
      });
    }

    const sliders = sec.querySelectorAll ? Array.from(sec.querySelectorAll('input[data-ag-dbg-slider]')) : [];
    for (const inp of sliders) {
      const handleInput = () => {
        if (inp.disabled) return;
        const key = inp.getAttribute('data-ag-dbg-slider');
        if (key) {
          const val = Number(inp.value);
          if (sec.__agDbgLastCfg) {
            sec.__agDbgLastCfg = normalizeDynamicBgConfig({ ...sec.__agDbgLastCfg, [key]: val });
            sec.__agDbgPreviewCtrl?.setConfig?.(sec.__agDbgLastCfg);
          }
          onPatch({ [key]: val });
        }
      };
      inp.addEventListener?.('input', handleInput);
      inp.addEventListener?.('change', handleInput);
    }

    const resetBtn = findInRoot(root, 'ag-dbg-btn-reset');
    resetBtn?.addEventListener?.('click', () => {
      if (resetBtn.disabled) return;
      onReset();
    });
    const pvResetBtn = findInRoot(root, 'ag-dbg-preview-reset');
    pvResetBtn?.addEventListener?.('click', () => {
      if (pvResetBtn.disabled) return;
      onReset();
    });
    const enhanceFn = (typeof enhanceRangeSliders === 'function' && enhanceRangeSliders)
      || globalThis?.enhanceRangeSliders
      || null;
    if (enhanceFn) {
      try { enhanceFn(sec); } catch { }
    }
  }

  function renderDynamicBgSettings(root, rawConfig, opts = {}) {
    const sec = findInRoot(root, 'ag-ns-sec-dynamic-bg');
    if (!sec) return;
    const cfg = normalizeDynamicBgConfig(rawConfig);
    const disabledSubs = !cfg.dynamicBgEnabled;
    const tFn = typeof opts.t === 'function' ? opts.t : null;
    const lang = opts.lang || 'zh-CN';
    const litePaused = Boolean(
      opts.litePerformanceMode === true
      || sec.ownerDocument?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true'
    );
    const liteBanner = findInRoot(root, 'ag-dbg-lite-pause-banner');
    if (liteBanner) {
      liteBanner.hidden = !litePaused;
      const pauseTxt = resolveLiteModePausedText(lang, tFn, opts.litePausedText);
      if (pauseTxt && liteBanner.textContent !== pauseTxt) {
        liteBanner.textContent = pauseTxt;
      }
    }
    sec.setAttribute?.('data-ag-paused-by-lite', litePaused ? 'true' : 'false');

    const setSwitch = (btn, on, disabled = false) => {
      if (!btn) return;
      btn.classList?.toggle?.('is-on', Boolean(on));
      btn.setAttribute?.('aria-checked', on ? 'true' : 'false');
      btn.disabled = Boolean(disabled);
    };

    setSwitch(findInRoot(root, 'ag-dbg-sw-dynamicBgEnabled'), cfg.dynamicBgEnabled, false);
    setSwitch(findInRoot(root, 'ag-dbg-sw-dynamicBgColorLogo'), cfg.dynamicBgColorLogo, false);
    setSwitch(findInRoot(root, 'ag-dbg-sw-dynamicBgAmbientTint'), cfg.dynamicBgAmbientTint, disabledSubs);
    setSwitch(findInRoot(root, 'ag-dbg-sw-dynamicBgTranslucentBubbles'), cfg.dynamicBgTranslucentBubbles, disabledSubs);
    setSwitch(findInRoot(root, 'ag-dbg-sw-dynamicBgKeepInSettings'), cfg.dynamicBgKeepInSettings, disabledSubs);

    const subRows = sec.querySelectorAll ? Array.from(sec.querySelectorAll('[data-ag-dbg-subcontrol-row]')) : [];
    for (const row of subRows) {
      row.classList?.toggle?.('ag-dbg-row-disabled', disabledSubs);
      row.setAttribute?.('aria-disabled', disabledSubs ? 'true' : 'false');
    }

    for (const segKey of ['dynamicBgScope', 'dynamicBgSpread', 'dynamicBgPerfPolicy', 'dynamicBgDotTrigger', 'dynamicBgThinkingMode', 'dynamicBgThinkingDurationMode']) {
      const grp = sec.querySelector?.(`[data-ag-dbg-seg="${segKey}"]`);
      if (grp && grp.querySelectorAll) {
        for (const btn of grp.querySelectorAll('button[data-val]')) {
          const active = btn.getAttribute('data-val') === cfg[segKey];
          btn.classList?.toggle?.('is-active', active);
          btn.setAttribute?.('aria-checked', active ? 'true' : 'false');
          btn.disabled = disabledSubs;
        }
      }
    }

    const perfPolicyRow = findInRoot(root, 'ag-dbg-row-perf-policy');
    if (perfPolicyRow && perfPolicyRow.querySelectorAll) {
      for (const el of perfPolicyRow.querySelectorAll('[data-i18n]')) {
        const i18nKey = el.getAttribute('data-i18n');
        if (i18nKey) {
          el.textContent = resolveText(i18nKey, lang, tFn);
        }
      }
    }

    const durSecRow = findInRoot(root, 'ag-dbg-row-thinking-duration-sec');
    const durSecDisabled = disabledSubs || cfg.dynamicBgThinkingDurationMode !== 'fixed_seconds';
    const durSecHint = resolveText('dynamicBg.thinkingDurationSec.disabledHint', lang, tFn);
    if (durSecRow) {
      durSecRow.hidden = false;
      durSecRow.classList?.toggle?.('is-sub-disabled', durSecDisabled);
      durSecRow.setAttribute?.('aria-disabled', durSecDisabled ? 'true' : 'false');
      if (durSecDisabled) {
        durSecRow.title = durSecHint;
        durSecRow.setAttribute?.('data-disabled-hint', durSecHint);
      } else {
        durSecRow.removeAttribute?.('title');
        durSecRow.removeAttribute?.('data-disabled-hint');
      }
    }

    const sliderSpecs = [
      { key: 'dynamicBgThinkingDurationSec', fmt: (v) => `${Math.round(Number(v))}s` },
      { key: 'dynamicBgIntensity', fmt: (v) => `${Number(v).toFixed(2)}x` },
      { key: 'dynamicBgSpeed', fmt: (v) => `${Number(v).toFixed(2)}x` },
      { key: 'dynamicBgSpatialLag', fmt: (v) => Number(v).toFixed(2) },
      { key: 'dynamicBgDepth', fmt: (v) => `${Math.round(Number(v) * 100)}%` },
      { key: 'dynamicBgDotPitch', fmt: (v) => `${Number(v).toFixed(1)}px` },
      { key: 'dynamicBgDotGlow', fmt: (v) => `${Number(v).toFixed(2)}x` },
      { key: 'dynamicBgDotDuration', fmt: (v) => `${Number(v).toFixed(1)}s` }
    ];
    for (const sp of sliderSpecs) {
      const inp = findInRoot(root, `ag-dbg-sl-${sp.key}`);
      const valEl = findInRoot(root, `ag-dbg-val-${sp.key}`);
      const sliderDisabled = sp.key === 'dynamicBgThinkingDurationSec' ? durSecDisabled : disabledSubs;
      if (inp) {
        inp.value = String(cfg[sp.key]);
        inp.disabled = sliderDisabled;
        if (sp.key === 'dynamicBgThinkingDurationSec') {
          if (sliderDisabled) {
            inp.title = durSecHint;
            inp.setAttribute?.('data-disabled-hint', durSecHint);
          } else {
            inp.removeAttribute?.('title');
            inp.removeAttribute?.('data-disabled-hint');
          }
        }
      }
      if (valEl) valEl.textContent = sp.fmt(cfg[sp.key]);
    }
    const enhanceFn = (typeof enhanceRangeSliders === 'function' && enhanceRangeSliders)
      || globalThis?.enhanceRangeSliders
      || null;
    if (enhanceFn) {
      try { enhanceFn(sec); } catch { }
    }

    const resetBtn = findInRoot(root, 'ag-dbg-btn-reset');
    if (resetBtn) resetBtn.disabled = disabledSubs;
    const pvResetBtn = findInRoot(root, 'ag-dbg-preview-reset');
    if (pvResetBtn) pvResetBtn.disabled = disabledSubs;

    sec.__agDbgLastCfg = cfg;
    if (sec.__agDbgPreviewCtrl) {
      if (typeof opts.isLightTheme === 'boolean') {
        sec.__agDbgPreviewCtrl.setHostLightTheme(opts.isLightTheme);
      }
      sec.__agDbgPreviewCtrl.setLocale?.(lang, tFn);
      sec.__agDbgPreviewCtrl.setConfig(cfg);
      sec.__agDbgPreviewCtrl.syncVisibility();
    }

    const paramsToggleRow = findInRoot(root, 'ag-dbg-row-params-toggle');
    const paramsBtn = findInRoot(root, 'ag-dbg-toggle-params');
    const paramsBody = findInRoot(root, 'ag-dbg-params-body');
    const paramsLbl = findInRoot(root, 'ag-dbg-toggle-params-label');
    if (cfg.dynamicBgEnabled && sec.__agDbgPrevEnabled === false) {
      sec.__agDbgParamsManualOpen = false;
    } else if (!cfg.dynamicBgEnabled && sec.__agDbgPrevEnabled === true) {
      sec.__agDbgParamsManualOpen = false;
    }
    sec.__agDbgPrevEnabled = Boolean(cfg.dynamicBgEnabled);
    const showParamsBody = Boolean(cfg.dynamicBgEnabled || sec.__agDbgParamsManualOpen);
    if (paramsToggleRow) paramsToggleRow.hidden = Boolean(cfg.dynamicBgEnabled);
    if (paramsBody) paramsBody.hidden = !showParamsBody;
    if (paramsBtn) {
      const pExpTxt = resolveText('dynamicBg.params.expand', lang, tFn);
      const pColTxt = resolveText('dynamicBg.params.collapse', lang, tFn);
      paramsBtn.setAttribute('data-label-expand', pExpTxt);
      paramsBtn.setAttribute('data-label-collapse', pColTxt);
      paramsBtn.setAttribute('aria-expanded', showParamsBody ? 'true' : 'false');
      if (paramsLbl) paramsLbl.textContent = showParamsBody ? pColTxt : pExpTxt;
    }

    const advBtn = findInRoot(root, 'ag-dbg-toggle-advanced');
    const advBody = findInRoot(root, 'ag-dbg-advanced-body');
    const advLbl = findInRoot(root, 'ag-dbg-toggle-advanced-label');
    if (advBtn) {
      const expTxt = resolveText('dynamicBg.advanced.expand', lang, tFn);
      const colTxt = resolveText('dynamicBg.advanced.collapse', lang, tFn);
      advBtn.setAttribute('data-label-expand', expTxt);
      advBtn.setAttribute('data-label-collapse', colTxt);
      if (advLbl) advLbl.textContent = (advBody && !advBody.hidden) ? colTxt : expTxt;
    }
  }

  function buildDynamicBgSearchEntries(opts = {}) {
    const tx = typeof opts.tx === 'function' ? opts.tx : (k, fb) => fb || k;
    const sectionTitle = opts.sectionTitle || tx('dynamicBg.group.title', '动态光学背景');
    return [
      {
        id: 'dynamicBg.enabled',
        label: tx('dynamicBg.enabled.title', '启用动态光学背景'),
        description: tx('dynamicBg.enabled.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-enabled',
        keywords: ['dynamic background', 'optical background', 'aurora', 'webgl', '动态光学背景', '动态背景', '极光', '开场动画']
      },
      {
        id: 'dynamicBg.colorLogo',
        label: tx('dynamicBg.colorLogo.title', '迎接界面彩色 Logo'),
        description: tx('dynamicBg.colorLogo.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-color-logo',
        keywords: ['color logo', 'welcome logo', 'arch logo', '彩色 Logo', '迎接界面', '拱门标志']
      },
      {
        id: 'dynamicBg.scope',
        label: tx('dynamicBg.scope.title', '背景挂载范围'),
        description: tx('dynamicBg.scope.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-scope',
        keywords: ['mount scope', 'chat canvas', 'full window', '背景挂载范围', '仅对话主画布', '全窗口沉浸穿透']
      },
      {
        id: 'dynamicBg.spread',
        label: tx('dynamicBg.spread.title', '光幕扩散模式'),
        description: tx('dynamicBg.spread.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-spread',
        keywords: ['spread mode', 'top curtain', 'wide spread', '光幕扩散模式', '顶部克制光幕', '宽屏环绕扩散']
      },
      {
        id: 'dynamicBg.perfPolicy',
        label: tx('dynamicBg.perfPolicy.title', '\u6e32\u67d3\u80fd\u6548\u7b56\u7565'),
        description: tx('dynamicBg.perfPolicy.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-perf-policy',
        keywords: ['perf policy', 'power saving', 'eco', 'balanced', 'high refresh', 'vram', 'gpu', '\u6e32\u67d3\u80fd\u6548\u7b56\u7565', '\u5747\u8861\u7701\u7535', '\u8d85\u4f4e\u529f\u8017', '\u539f\u751f\u9ad8\u5237']
      },
      {
        id: 'dynamicBg.dotTrigger',
        label: tx('dynamicBg.dotTrigger.title', '开场点阵触发'),
        description: tx('dynamicBg.dotTrigger.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-dot-trigger',
        keywords: ['dot trigger', 'cold start', 'new chat', '开场点阵触发', '仅客户端冷启动', '每次新建会话']
      },
      {
        id: 'dynamicBg.thinkingMode',
        label: tx('dynamicBg.thinkingMode.title', '思考动画触发方式'),
        description: tx('dynamicBg.thinkingMode.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-thinking-mode',
        keywords: ['thinking mode', 'first thinking', 'every thinking', '思考动画触发方式', '仅每个会话首次思考', '每次思考']
      },
      {
        id: 'dynamicBg.thinkingDurationMode',
        label: tx('dynamicBg.thinkingDuration.title', '思考极光持续时间'),
        description: tx('dynamicBg.thinkingDuration.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-thinking-duration-mode',
        keywords: ['aurora duration', 'until thinking ends', 'until answer ends', 'fixed duration', '思考极光持续时间', '直至思考结束', '直至回答结束', '限定时长']
      },
      {
        id: 'dynamicBg.thinkingDurationSec',
        label: tx('dynamicBg.thinkingDurationSec.title', '极光限定时长'),
        description: tx('dynamicBg.thinkingDurationSec.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-thinking-duration-sec',
        keywords: ['aurora seconds', 'fixed seconds', '极光限定时长', '限定时长', '秒数']
      },
      {
        id: 'dynamicBg.ambientTint',
        label: tx('dynamicBg.ambientTint.title', '环境玻璃染色'),
        description: tx('dynamicBg.ambientTint.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-ambient-tint',
        keywords: ['ambient tint', 'glass reflection', '环境玻璃染色', '环境染色']
      },
      {
        id: 'dynamicBg.translucentBubbles',
        label: tx('dynamicBg.translucentBubbles.title', '用户气泡半透毛玻璃'),
        description: tx('dynamicBg.translucentBubbles.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-translucent-bubbles',
        keywords: ['translucent bubbles', 'frosted bubble', '用户气泡', '半透毛玻璃']
      },
      {
        id: 'dynamicBg.keepInSettings',
        label: tx('dynamicBg.keepInSettings.title', '打开设置时保持动态背景'),
        description: tx('dynamicBg.keepInSettings.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-keep-in-settings',
        keywords: ['keep in settings', 'settings background', '打开设置时保持动态背景', '设置页动画', '思考动画常驻']
      },
      {
        id: 'dynamicBg.advanced',
        label: tx('dynamicBg.advanced.title', '光学与点阵精调参数'),
        description: tx('dynamicBg.advanced.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-advanced-toggle',
        expandTarget: 'dbg-advanced',
        keywords: ['optical tuning', 'advanced dynamic bg', '精调参数', '光学参数']
      },
      {
        id: 'dynamicBg.intensity',
        label: tx('dynamicBg.intensity.title', '整体氛围亮度'),
        description: tx('dynamicBg.intensity.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-intensity',
        expandTarget: 'dbg-advanced',
        keywords: ['intensity', 'luminance', '整体氛围亮度', '氛围亮度']
      },
      {
        id: 'dynamicBg.speed',
        label: tx('dynamicBg.speed.title', '思考极光流速'),
        description: tx('dynamicBg.speed.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-speed',
        expandTarget: 'dbg-advanced',
        keywords: ['aurora speed', 'flow speed', '思考极光流速', '极光流速']
      },
      {
        id: 'dynamicBg.spatialLag',
        label: tx('dynamicBg.spatialLag.title', '色波相位差'),
        description: tx('dynamicBg.spatialLag.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-spatial-lag',
        expandTarget: 'dbg-advanced',
        keywords: ['spatial lag', 'phase lag', '色波相位差', '相位差']
      },
      {
        id: 'dynamicBg.depth',
        label: tx('dynamicBg.depth.title', '极光垂落纵深'),
        description: tx('dynamicBg.depth.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-depth',
        expandTarget: 'dbg-advanced',
        keywords: ['aurora depth', 'drape depth', '极光垂落纵深', '纵深']
      },
      {
        id: 'dynamicBg.dotPitch',
        label: tx('dynamicBg.dotPitch.title', '开场点阵间距'),
        description: tx('dynamicBg.dotPitch.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-dot-pitch',
        expandTarget: 'dbg-advanced',
        keywords: ['dot pitch', 'halftone spacing', '开场点阵间距', '点阵间距']
      },
      {
        id: 'dynamicBg.dotGlow',
        label: tx('dynamicBg.dotGlow.title', '开场点阵亮度'),
        description: tx('dynamicBg.dotGlow.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-dot-glow',
        expandTarget: 'dbg-advanced',
        keywords: ['dot glow', 'particle brightness', '开场点阵亮度', '点阵亮度']
      },
      {
        id: 'dynamicBg.dotDuration',
        label: tx('dynamicBg.dotDuration.title', '粒子融化淡出时长'),
        description: tx('dynamicBg.dotDuration.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-dot-duration',
        expandTarget: 'dbg-advanced',
        keywords: ['dot duration', 'melt duration', '粒子融化淡出时长', '融化时长']
      },
      {
        id: 'dynamicBg.reset',
        label: tx('dynamicBg.reset.title', '恢复默认光学参数'),
        description: tx('dynamicBg.reset.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-dbg-row-reset',
        expandTarget: 'dbg-advanced',
        keywords: ['reset dynamic bg', '恢复默认', '重置光学参数']
      }
    ];
  }

  const exportedApi = Object.freeze({
    DYNAMIC_BG_STYLE_TAG_ID,
    DYNAMIC_BG_CANVAS_ID,
    DYNAMIC_BG_STORAGE_KEY,
    DYNAMIC_BG_CHANNEL_NAME,
    DYNAMIC_BG_IDLE_EPSILON,
    DYNAMIC_BG_MAX_DPR,
    DYNAMIC_BG_AMBIENT_INTERVAL_MS,
    DYNAMIC_BG_THINKING_FRAME_INTERVAL_MS,
    DYNAMIC_BG_ECO_THINKING_FRAME_INTERVAL_MS,
    DYNAMIC_BG_TYPING_BURST_FRAME_INTERVAL_MS,
    DYNAMIC_BG_TYPING_BURST_DEBOUNCE_MS,
    DYNAMIC_BG_DEFAULTS,
    DYNAMIC_BG_BOUNDS,
    DYNAMIC_BG_KEYS,
    DYNAMIC_BG_I18N,
    VALID_SCOPES,
    VALID_SPREADS,
    VALID_PERF_POLICIES,
    VALID_DOT_TRIGGERS,
    VALID_THINKING_MODES,
    VALID_THINKING_DURATION_MODES,
    VALID_STATES,
    VERT_SRC,
    FRAG_SRC,
    sampleGoogle4JS,
    resolveEffectiveDprForPolicy,
    createDynamicBgSurfaceEngine,
    createDynamicBgPreviewController,
    normalizeDynamicBgConfig,
    createDefaultDynamicBgConfig,
    createDynamicBgController,
    resolveChatStageElement,
    findStageAssociatedHeaders,
    buildDynamicBgSettingsCss,
    buildDynamicBgSettingsHtml,
    initDynamicBgSettings,
    renderDynamicBgSettings,
    buildDynamicBgSearchEntries
  });

  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGDynamicBg = exportedApi;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
