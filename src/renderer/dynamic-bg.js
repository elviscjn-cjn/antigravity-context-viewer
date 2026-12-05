/**
 * 动态光学背景与迎接界面彩色 Logo 渲染模块 (dynamic-bg.js)
 *
 * 职责：
 * 1. 13 项 dynamicBg* 配置项的默认值、边界夹紧与配置归一化。
 * 2. WebGL 光学渲染引擎：完整保留 IGN 抖动、3 层 Simplex FBM 域扭曲、
 *    四色相位波、开场点阵脉冲平滑融化过渡黑蓝渐变、打字柔光、
 *    深度思考极光、流式回答宝蓝光瀑与消散退场，并提供 Canvas 2D 安全降级。
 * 3. 真实 Antigravity 宿主状态机对接：entrance / typing / thinking / answering / done。
 * 4. 迎接界面矢量网格渐变彩色 Logo 替换与无损恢复。
 * 5. 仅对话主画布与全窗口沉浸穿透范围对齐、深浅主题安全兜底、静默休眠停帧与资源清理。
 * 6. 独立导出设置页分组模板、样式、交互绑定、状态渲染与搜索索引条目，降低共享文件侵入面。
 */
(function (rootScope) {
  'use strict';

  const DYNAMIC_BG_STYLE_TAG_ID = 'ag-dynamic-bg-styles';
  const DYNAMIC_BG_CANVAS_ID = 'ag-dynamic-bg-canvas';
  const DYNAMIC_BG_STORAGE_KEY = 'ag_dynamic_bg_prefs_v1';
  const DYNAMIC_BG_CHANNEL_NAME = 'ag_dynamic_bg_channel';
  const DYNAMIC_BG_IDLE_EPSILON = 0.001;
  const DYNAMIC_BG_MAX_DPR = 1.5;
  const DYNAMIC_BG_AMBIENT_INTERVAL_MS = 40;
  const DYNAMIC_BG_BOUNDS_DEBOUNCE_MS = 180;

  const VALID_SCOPES = Object.freeze(['canvas', 'full']);
  const VALID_SPREADS = Object.freeze(['top', 'wide']);
  const VALID_STATES = Object.freeze(['entrance', 'typing', 'thinking', 'answering', 'done']);

  const DYNAMIC_BG_BOUNDS = Object.freeze({
    dynamicBgIntensity: Object.freeze({ min: 0.4, max: 1.6, step: 0.05, decimals: 2 }),
    dynamicBgSpeed: Object.freeze({ min: 0.4, max: 2.2, step: 0.05, decimals: 2 }),
    dynamicBgSpatialLag: Object.freeze({ min: 0.0, max: 0.55, step: 0.02, decimals: 2 }),
    dynamicBgDepth: Object.freeze({ min: 0.30, max: 0.85, step: 0.02, decimals: 2 }),
    dynamicBgDotPitch: Object.freeze({ min: 5, max: 12, step: 0.5, decimals: 1 }),
    dynamicBgDotGlow: Object.freeze({ min: 0.5, max: 1.8, step: 0.05, decimals: 2 }),
    dynamicBgDotDuration: Object.freeze({ min: 1.0, max: 3.5, step: 0.1, decimals: 1 })
  });

  const DYNAMIC_BG_DEFAULTS = Object.freeze({
    dynamicBgEnabled: false,
    dynamicBgColorLogo: true,
    dynamicBgScope: 'canvas',
    dynamicBgSpread: 'top',
    dynamicBgAmbientTint: true,
    dynamicBgTranslucentBubbles: true,
    dynamicBgIntensity: 1.0,
    dynamicBgSpeed: 1.0,
    dynamicBgSpatialLag: 0.24,
    dynamicBgDepth: 0.56,
    dynamicBgDotPitch: 8.5,
    dynamicBgDotGlow: 1.0,
    dynamicBgDotDuration: 2.0
  });

  const DYNAMIC_BG_KEYS = Object.freeze(Object.keys(DYNAMIC_BG_DEFAULTS));

  /**
   * 简繁英三语兜底词典，所有可见文案不含中英文括号，与 i18n.js 及 20 语 locales 保持一致。
   */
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
      'zh-CN': '在深色主题下随开场、输入、深度思考与流式回答实时呈现液态光幕，关闭或浅色主题下自动停帧还原原生暗底',
      'zh-TW': '在深色主題下隨開場、輸入、深度思考與串流回答即時呈現液態光幕，關閉或淺色主題下自動停幀還原原生暗底',
      en: 'Render reactive liquid optics across welcome, typing, thinking and streaming states in dark theme, automatically pausing and restoring native surfaces when off or in light theme'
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
    })
  });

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
      dynamicBgAmbientTint: typeof src.dynamicBgAmbientTint === 'boolean' ? src.dynamicBgAmbientTint : DYNAMIC_BG_DEFAULTS.dynamicBgAmbientTint,
      dynamicBgTranslucentBubbles: typeof src.dynamicBgTranslucentBubbles === 'boolean' ? src.dynamicBgTranslucentBubbles : DYNAMIC_BG_DEFAULTS.dynamicBgTranslucentBubbles,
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
    if (typeof tFn === 'function') {
      try {
        const res = tFn(key);
        if (res && res !== key) return res;
      } catch { }
    }
    const entry = DYNAMIC_BG_I18N[key];
    if (!entry) return key;
    if (lang === 'zh-TW') return entry['zh-TW'] || entry['zh-CN'] || entry.en;
    if (lang === 'zh-CN' || lang === 'zh') return entry['zh-CN'] || entry.en;
    return entry.en || entry['zh-CN'] || key;
  }

  /* =========================================================================
   * WebGL Vertex & Fragment Shader (1:1 光学参数、IGN 抖动与 3 层 Simplex FBM)
   * ========================================================================= */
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

    // Interleaved Gradient Noise (IGN) 消除深色色带断层
    float ign(vec2 p) {
      vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
      return fract(magic.z * fract(dot(p, magic.xy)));
    }

    // 2D Simplex Noise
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

    // Google 四色相位波 (#1C58F5 -> #118F55 -> #C2871B -> #A32A6F)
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

    void main() {
      vec2 uv = gl_FragCoord.xy / u_res;
      float aspect = u_res.x / max(u_res.y, 1.0);
      vec3 col = u_baseColor;

      // 1. ENTRANCE: 底部半球点阵脉冲在 dotDuration 内平滑融化为黑蓝渐变待机态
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
        float topKeepDark = 1.0 - smoothstep(0.54, 0.90, uv.y);
        float energy = dome * topKeepDark;

        vec3 cEmber   = mix(vec3(0.95, 0.36, 0.19), vec3(0.76, 0.22, 0.10), dist);
        vec3 cMagenta = mix(vec3(0.86, 0.25, 0.58), vec3(0.64, 0.18, 0.62), uv.x);
        vec3 cIndigo  = mix(vec3(0.30, 0.40, 0.96), vec3(0.13, 0.23, 0.72), dist);

        float tMag = smoothstep(0.12, 0.34, n);
        float tInd = smoothstep(0.36, 0.68, n);
        vec3 waveCol = mix(mix(cEmber, cMagenta, tMag), cIndigo, tInd);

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

        vec3 softDome = waveCol * energy * 0.36 * surgeBoost * burstSoftFade;
        vec3 dots = mix(waveCol, vec3(0.92, 0.95, 1.0), 0.30) * pow(energy, 0.78) * dotMask * u_dotGlow * 0.60 * surgeBoost * dotIn * dotOut;

        float steadyIn = smoothstep(0.46, 1.06, n);
        float driftX = 0.035 * sin(u_time * 0.35);
        float driftY = 0.012 * cos(u_time * 0.28);

        vec2 bPos1 = vec2((uv.x - (0.54 + driftX)) * min(aspect * 0.42, 0.76), (uv.y - (-0.06 + driftY)) * 1.50);
        float glowMain = exp(-dot(bPos1, bPos1) * 2.55);

        vec2 bPos2 = vec2((uv.x - (0.38 - driftX * 0.7)) * min(aspect * 0.46, 0.82), (uv.y - (-0.08 - driftY)) * 1.68);
        float glowSub = exp(-dot(bPos2, bPos2) * 3.15) * 0.58;

        float bottomWash = pow(1.0 - smoothstep(0.0, 0.44, uv.y), 2.25) * 0.34;
        float gradField = clamp(glowMain * 0.84 + glowSub * 0.44 + bottomWash, 0.0, 1.0);

        vec3 cAbyss    = vec3(0.039, 0.071, 0.205);
        vec3 cNavy     = vec3(0.078, 0.153, 0.415);
        vec3 cSapphire = vec3(0.145, 0.270, 0.655);
        vec3 steadyCol = mix(cAbyss, cNavy, smoothstep(0.08, 0.60, gradField));
        steadyCol = mix(steadyCol, cSapphire, smoothstep(0.50, 0.98, gradField) * 0.70);
        float steadyBreath = 0.94 + 0.06 * sin(u_time * 0.85);

        vec3 blackBlueLayer = steadyCol * gradField * 0.86 * steadyBreath * steadyIn;

        col += (softDome + dots + blackBlueLayer) * u_wEntrance * u_intensity;
      }

      // 2. TYPING: 丝绒靛蓝呼吸光晕
      if (u_wTyping > 0.001) {
        vec2 p = uv - vec2(0.5, 0.12);
        p.x *= min(aspect * 0.50, 0.95);
        p.y *= 1.42;
        float halo = exp(-dot(p, p) * 5.0);
        float b = 0.90 + 0.10 * sin(u_time * 1.5);
        vec3 tCol = mix(vec3(0.11, 0.20, 0.54), vec3(0.17, 0.30, 0.79), halo);
        col += tCol * halo * 0.42 * b * u_wTyping * u_intensity;
      }

      // 3. THINKING: 3 层 Simplex FBM 域扭曲液态极光 + 从左向右四色相位波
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
        // 底部柔和连续余晖：从顶到底贯穿主会话与输入框/状态行背后，避免中下部硬截断分层
        float continuousWash = mix(0.18, 0.42, smoothstep(0.0, 0.85, uv.y)) * (0.72 + 0.28 * folds);
        float restrained = clamp(max(topDrape + sideSoft, continuousWash), 0.0, 1.0);
        float wide = clamp(max(smoothstep(max(cutoffY - 0.26, 0.02), 0.98, uv.y) * 0.88 + sideSoft * 0.65, continuousWash * 1.18), 0.0, 1.0);
        float mask = mix(restrained, wide, u_wideMode);

        float phase = fract((t / 8.0) - uv.x * u_spatialLag + (q.y - 0.5) * 0.08);
        vec3 c1 = google4Color(phase);
        vec3 c2 = google4Color(phase + 0.12);
        vec3 aurora = mix(c1, c2, folds * 0.5);

        col += aurora * (0.28 + 0.50 * folds) * mask * 0.60 * u_wThinking * u_intensity;
      }

      // 4. ANSWERING: 纯粹深海蓝 -> 宝蓝 -> 顶缘天蓝高光垂落光瀑（整幅连续衔接至底部输入框与状态行背后）
      if (u_wAnswering > 0.001) {
        float t = u_time * u_speed;
        vec2 p = vec2(uv.x * 1.9, uv.y * 1.1 - t * 0.11);
        float wave = fbm3(p + vec2(t * 0.04, 0.0));
        float silk = smoothstep(0.18, 0.88, wave);

        float topMask = mix(0.24, 1.0, smoothstep(0.0, 0.94, uv.y));
        float wideMask = mix(0.34, 1.0, smoothstep(0.0, 0.86, uv.y));
        float mask = mix(topMask, wideMask, u_wideMode);

        vec3 deepBlue = vec3(0.051, 0.145, 0.431);
        vec3 royal    = vec3(0.098, 0.314, 0.902);
        vec3 skyCrest = vec3(0.361, 0.659, 1.000);

        vec3 bCol = mix(deepBlue, royal, silk);
        bCol = mix(bCol, skyCrest, pow(silk, 2.2) * smoothstep(0.72, 1.0, uv.y) * 0.65);

        col += bCol * (0.34 + 0.48 * silk) * mask * 0.72 * u_wAnswering * u_intensity;
      }

      float dither = (ign(gl_FragCoord.xy + fract(u_time) * 19.0) - 0.5) * (1.4 / 255.0);
      col = clamp(col + dither, 0.0, 1.0);
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  /**
   * 同步计算当前主导极光色 (JS 侧直接推导，避免 GPU readback)
   */
  function sampleGoogle4JS(phase) {
    const p = ((phase % 1) + 1) % 1;
    const stops = [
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
/* Antigravity Dynamic Optical Background Runtime Layer */
#${DYNAMIC_BG_CANVAS_ID} {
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
html.ag-dynbg-active #${DYNAMIC_BG_CANVAS_ID} {
  opacity: 1;
}
html.ag-dynbg-active [data-ag-dynbg-ancestor="true"] {
  background-color: transparent !important;
  background-image: none !important;
}
html.ag-dynbg-active [data-ag-dynbg-surface="true"] {
  background-color: transparent !important;
  background-image: none !important;
}
html.ag-dynbg-active [data-ag-dynbg-fade-mask="true"] {
  background-color: transparent !important;
  background-image: none !important;
  opacity: 0 !important;
}
html.ag-dynbg-active [data-ag-dynbg-stage-content="true"] {
  position: relative;
  z-index: 1;
}
html.ag-dynbg-active.ag-dynbg-scope-full [data-ag-dynbg-chrome="sidebar"] {
  background-color: rgba(18, 18, 20, 0.42) !important;
  backdrop-filter: blur(22px) saturate(1.15);
  -webkit-backdrop-filter: blur(22px) saturate(1.15);
}
html.ag-dynbg-active.ag-dynbg-scope-full [data-ag-dynbg-chrome="sidebar"] .bg-sidebar,
html.ag-dynbg-active.ag-dynbg-scope-full [data-ag-dynbg-chrome="sidebar-inner"] {
  background-color: transparent !important;
}
html.ag-dynbg-active.ag-dynbg-scope-full [data-ag-dynbg-chrome="topbar"] {
  background-color: rgba(19, 19, 21, 0.46) !important;
  backdrop-filter: blur(18px) saturate(1.1);
  -webkit-backdrop-filter: blur(18px) saturate(1.1);
}
html.ag-dynbg-active.ag-dynbg-ambient-tint [data-ag-dynbg-header="true"] {
  background-image: linear-gradient(180deg, rgba(var(--ag-aurora-rgb, 44, 107, 255), calc(var(--ag-aurora-alpha, 0) * 0.11)) 0%, rgba(20, 20, 22, 0.22) 100%) !important;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}
html.ag-dynbg-active.ag-dynbg-ambient-tint .surface-composer,
html.ag-dynbg-active.ag-dynbg-ambient-tint [data-testid="composer"] {
  border-color: rgba(var(--ag-aurora-rgb, 44, 107, 255), calc(0.14 + var(--ag-aurora-alpha, 0) * 0.22)) !important;
}
/* 严格区分原生圆角气泡与整行宽外层消息容器，避免外层容器出现矩形暗底 */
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
  background-color: rgba(36, 36, 38, 0.72) !important;
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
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
  animation: agDynbgLogoIdleBreath 5.2s ease-in-out infinite;
}
[data-ag-dynbg-color-logo="true"].is-intro-bloom {
  animation: agDynbgLogoIntroBloom 1.25s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
[data-ag-dynbg-color-logo="true"].is-intro-bloom .ag-dynbg-logo-aura {
  animation: agDynbgLogoAuraPulse 1.25s cubic-bezier(0.22, 1, 0.36, 1) forwards,
             agDynbgLogoIdleBreath 5.2s ease-in-out 1.25s infinite;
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
`;
  }

  /* =========================================================================
   * 宿主 DOM 探测辅助（安全兼容真实 Electron DOM 与单测轻量 Mock DOM）
   * ========================================================================= */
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

  function isExcludedHostNode(node) {
    if (!node || typeof node.closest !== 'function') return false;
    try {
      return Boolean(node.closest(
        '#ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-modal-host, ' +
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

  function resolveChatStageElement(doc, getMainStageEl) {
    if (!doc) return null;
    const isUsableStage = (el) => {
      if (!el || el === doc.body || el === doc.documentElement) return false;
      if (isExcludedHostNode(el)) return false;
      const cls = String(el.className || '');
      if (cls.includes('agy-shell') || cls.includes('agy-inset-shell')) return false;
      if (typeof el.querySelector === 'function' && el.querySelector('[role="navigation"]')) return false;
      if (containsRightPaneContainer(el)) return false;
      const r = safeRect(el);
      return !r || (r.width >= 200 && r.height >= 160);
    };

    if (typeof getMainStageEl === 'function') {
      try {
        const custom = getMainStageEl();
        if (isUsableStage(custom)) return custom;
      } catch { }
    }
    if (typeof doc.querySelector !== 'function') return null;

    // 优先基于真实输入框向上回溯最外层独占主对话画布容器（不含侧边栏、右栏分屏壳与全局壳）
    try {
      const comp = doc.querySelector('#antigravity\\.agentSidePanelInputBox, .surface-composer, [data-testid="composer"], [data-testid="agent-input-box"]');
      if (comp && !isExcludedHostNode(comp)) {
        let cur = comp.parentElement;
        let best = null;
        let hops = 0;
        while (cur && hops < 16 && cur !== doc.body && cur !== doc.documentElement) {
          if (isUsableStage(cur)) {
            const r = safeRect(cur);
            if (!r || (r.width >= 300 && r.height >= 240)) {
              best = cur;
            }
          } else if (
            cur.querySelector?.('[role="navigation"]')
            || String(cur.className || '').includes('agy-inset-shell')
            || containsRightPaneContainer(cur)
          ) {
            break;
          }
          cur = cur.parentElement;
          hops += 1;
        }
        if (best) return best;
      }
    } catch { }

    const selectors = [
      '[data-testid="conversation-view"]',
      '[data-ag-pane-root]',
      '[data-pane-id]',
      'main',
      '#chat-stage'
    ];
    for (const sel of selectors) {
      try {
        const candidates = typeof doc.querySelectorAll === 'function' ? Array.from(doc.querySelectorAll(sel) || []) : [doc.querySelector(sel)];
        for (const el of candidates) {
          if (isUsableStage(el)) return el;
        }
      } catch { }
    }
    return null;
  }

  function findWelcomeLogoElement(doc, stageEl) {
    const scope = stageEl || doc;
    if (!scope || typeof scope.querySelectorAll !== 'function') return null;

    // 优先匹配显式欢迎标志节点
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

    // 启发式匹配：空会话居中欢迎区内的拱门 SVG 或标志图标（排除按钮、输入框、插件自身节点）
    const svgs = Array.from(scope.querySelectorAll('svg') || []);
    let best = null;
    let bestScore = -1;
    const stageRect = safeRect(stageEl);

    for (const svg of svgs) {
      if (!svg || svg.closest?.('[data-ag-dynbg-color-logo="true"], button, form, .surface-composer, [data-testid="composer"], #ag-context-meter, #ag-composer-status-bar, [role="navigation"], header, [role="dialog"]')) {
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
      const msgNodes = scope.querySelectorAll('[data-turn-index], [data-bubble-side], [data-message-author-role], [data-testid="user-message"], [data-testid="assistant-message"]');
      if (msgNodes && msgNodes.length > 0) return false;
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
      const explicit = scope.querySelector('[data-testid*="thinking" i][data-active="true"], [data-thinking-active="true"], .thinking-shimmer');
      if (explicit) return true;
    } catch { }
    return false;
  }

  /* =========================================================================
   * 动态光学背景控制器工厂 (createDynamicBgController)
   * ========================================================================= */
  function createDynamicBgController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const getIsLightTheme = typeof options.getIsLightTheme === 'function' ? options.getIsLightTheme : () => false;
    const getMainStageEl = typeof options.getMainStageEl === 'function' ? options.getMainStageEl : null;

    let cfg = normalizeDynamicBgConfig(options.initialConfig || null);
    let started = false;
    let disposed = false;

    let styleEl = null;
    let canvasEl = null;
    let gl = null;
    let ctx2d = null;
    let glProgram = null;
    let glBuffer = null;
    let glUniforms = {};
    let rendererMode = 'idle'; // 'webgl' | '2d' | 'idle'
    let contextLost = false;

    let activeState = 'done';
    let lastNonEmptySession = false;
    let lastRouteKey = '';
    let chatViewHidden = false;
    let isLightTheme = false;
    let reducedMotionOverride = null;
    let forcedStateForTest = null;

    // 需求 3：新会话首次发言单次播放状态机（正常结束或中止后释放画布还原真实主题底色）
    let armedForFirstTurn = false;
    let playbackPhase = 'idle'; // 'idle' | 'armed' | 'playing' | 'fading' | 'completed'
    let playingRouteKey = '';
    const completedRoutes = new Set();
    let triggerCount = 0;
    const triggerLog = [];
    let hostBaseRgb = [20 / 255, 20 / 255, 21 / 255];
    let hostBaseHex = '#141415';
    let markedFadeMaskEls = [];
    let observedLayoutEls = [];

    let hostSignal = {
      route: '',
      phase: 'idle', // 'idle' | 'waiting' | 'streaming'
      isGenerating: false,
      streamingTps: 0,
      isEmptyWelcome: undefined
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
    let frameCount = 0;
    let fpsFrames = 0;
    let fpsLastMs = nowMsFn();
    let lastFps = 0;
    let pausedReason = 'disabled';

    let lastAmbientUpdateMs = 0;
    let lastAmbientRgb = [-1, -1, -1];
    let lastAmbientAlpha = -1;

    let observedStageEl = null;
    let resizeObserver = null;
    let boundsThrottleTimer = null;
    let lastCanvasBox = { left: -1, top: -1, width: -1, height: -1, dpr: -1 };

    // 原始 DOM 状态留痕，确保关闭/卸载时无损还原
    let markedAncestors = [];
    let markedSurfaceEls = [];
    let markedChromeEls = [];
    let markedHeaderEls = [];
    let markedWelcomeDimEl = null;

    // 彩色 Logo 替换记录
    let replacedOrigLogoEl = null;
    let replacedOrigLogoStyle = null;
    let mountedColorLogoEl = null;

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
        return Boolean(doc && doc.hidden === true);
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
      const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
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

    function captureHostBaseColor(stageEl) {
      if (!doc || typeof win?.getComputedStyle !== 'function') return;
      // 仅在未应用透明覆写时读取当前宿主真实主题底色
      const rootEl = doc.documentElement;
      if (rootEl?.classList?.contains?.('ag-dynbg-active')) return;
      const candidates = [];
      try {
        if (stageEl) {
          let cur = stageEl;
          for (let i = 0; cur && i < 6 && cur !== rootEl; i++) {
            const bg = win.getComputedStyle(cur)?.backgroundColor;
            if (bg) candidates.push(bg);
            cur = cur.parentElement;
          }
        }
        if (doc.body) {
          const bodyBg = win.getComputedStyle(doc.body)?.backgroundColor;
          if (bodyBg) candidates.push(bodyBg);
        }
        const rootCs = win.getComputedStyle(rootEl);
        const varBg = rootCs?.getPropertyValue?.('--background')?.trim();
        if (varBg) candidates.push(varBg);
      } catch { }
      for (const c of candidates) {
        const parsed = parseCssColorToRgb01(c);
        if (parsed) {
          // 忽略浅色（避免过渡帧把白色当作深色底）
          const lum = 0.2126 * parsed.rgb01[0] + 0.7152 * parsed.rgb01[1] + 0.0722 * parsed.rgb01[2];
          if (lum <= 0.35) {
            hostBaseRgb = parsed.rgb01;
            hostBaseHex = parsed.hex;
            return;
          }
        }
      }
    }

    function isVisuallyActive() {
      return Boolean(started && !disposed && cfg.dynamicBgEnabled && !isLightTheme && !chatViewHidden);
    }

    function isCanvasRenderActive() {
      if (!isVisuallyActive()) return false;
      if (forcedStateForTest && VALID_STATES.includes(forcedStateForTest)) {
        return forcedStateForTest !== 'done' || getMaxWeight() > DYNAMIC_BG_IDLE_EPSILON;
      }
      return playbackPhase === 'playing' || playbackPhase === 'fading';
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

    function clearDomSurfaceMarks() {
      for (const el of markedAncestors) {
        try { el?.removeAttribute?.('data-ag-dynbg-ancestor'); } catch { }
      }
      markedAncestors = [];
      for (const el of markedSurfaceEls) {
        try {
          el?.removeAttribute?.('data-ag-dynbg-surface');
          el?.removeAttribute?.('data-ag-dynbg-stage-content');
        } catch { }
      }
      markedSurfaceEls = [];
      for (const el of markedChromeEls) {
        try { el?.removeAttribute?.('data-ag-dynbg-chrome'); } catch { }
      }
      markedChromeEls = [];
      for (const el of markedFadeMaskEls) {
        try { el?.removeAttribute?.('data-ag-dynbg-fade-mask'); } catch { }
      }
      markedFadeMaskEls = [];
      for (const el of markedHeaderEls) {
        try { el?.removeAttribute?.('data-ag-dynbg-header'); } catch { }
      }
      markedHeaderEls = [];
      if (markedWelcomeDimEl) {
        try { markedWelcomeDimEl.removeAttribute?.('data-ag-dynbg-welcome-dim'); } catch { }
        markedWelcomeDimEl = null;
      }
    }

    function clearRootClassesAndVars() {
      const rootEl = doc?.documentElement;
      if (!rootEl) return;
      try {
        rootEl.classList?.remove?.(
          'ag-dynbg-active',
          'ag-dynbg-scope-canvas',
          'ag-dynbg-scope-full',
          'ag-dynbg-ambient-tint',
          'ag-dynbg-translucent-bubbles'
        );
        rootEl.style?.removeProperty?.('--ag-aurora-rgb');
        rootEl.style?.removeProperty?.('--ag-aurora-alpha');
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
      // 额外防御：清理任何可能残留的彩色 Logo 节点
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
      if (mountedColorLogoEl && mountedColorLogoEl.isConnected && replacedOrigLogoEl && replacedOrigLogoEl.isConnected) {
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
      clearDomSurfaceMarks();
      if (!isCanvasRenderActive() || !doc) return;

      if (stageEl) {
        stageEl.setAttribute?.('data-ag-dynbg-surface', 'true');
        stageEl.setAttribute?.('data-ag-dynbg-stage-content', 'true');
        markedSurfaceEls.push(stageEl);

        // 向上透明化到 body 的壳层祖先，使底层 Canvas 顺利透出
        let cur = stageEl.parentElement;
        let hops = 0;
        while (cur && hops < 16 && cur !== doc.body && cur !== doc.documentElement) {
          cur.setAttribute?.('data-ag-dynbg-ancestor', 'true');
          markedAncestors.push(cur);
          cur = cur.parentElement;
          hops += 1;
        }

        // 向下温和扫描主画布内部大面积背景板、输入区外围全宽包装层及滚动区底部实色渐变遮罩；
        // 严格排除输入框本体、弹窗、菜单、代码块、原生气泡与左右侧栏/右栏
        const sRect = safeRect(stageEl);
        if (sRect && sRect.width >= 200 && sRect.height >= 160 && typeof stageEl.querySelectorAll === 'function') {
          try {
            const innerDivs = Array.from(stageEl.querySelectorAll('div, main, section') || []);
            for (const d of innerDivs) {
              if (!d || d === stageEl) continue;
              if (d.closest?.('.surface-composer, .surface-composer-card, #antigravity\\.agentSidePanelInputBox, [data-testid="composer"], [role="dialog"], [role="menu"], [role="listbox"], .settings-modal-container, [data-testid="user-message-bubble"], .agy-user-bubble, pre, code, #ag-context-meter, [data-aux-pane-focus-scope], [data-side-panel-focus-scope]')) {
                continue;
              }
              const r = safeRect(d);
              if (!r) continue;
              const cs = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(d) : null;
              const bg = cs?.backgroundColor || '';
              const bgImg = cs?.backgroundImage || 'none';
              const cls = String(d.className || '');
              const pe = cs?.pointerEvents || '';
              // 1) 滚动区底部实色渐变淡出遮罩（导致蓝底上横贯黑带/纯黑底上灰杠）
              const isFadeMask = (pe === 'none' || cls.includes('pointer-events-none'))
                && bgImg !== 'none'
                && /gradient/i.test(bgImg)
                && r.width >= sRect.width * 0.50
                && r.height > 0 && r.height <= 120;
              if (isFadeMask) {
                d.setAttribute?.('data-ag-dynbg-fade-mask', 'true');
                markedFadeMaskEls.push(d);
                continue;
              }
              // 2) 大面积背景板或包裹底部输入区/状态行的全宽容器（不含输入框卡片本体）
              const isLargeSurface = r.width >= sRect.width * 0.72 && r.height >= sRect.height * 0.45;
              const isComposerOuterWrap = r.width >= sRect.width * 0.72 && r.height >= 40 && r.height <= 260
                && Boolean(d.querySelector?.('#antigravity\\.agentSidePanelInputBox, .surface-composer, [data-testid="agent-input-box"], #ag-composer-status-bar'));
              if ((isLargeSurface || isComposerOuterWrap) && ((bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') || (bgImg && bgImg !== 'none'))) {
                d.setAttribute?.('data-ag-dynbg-surface', 'true');
                markedSurfaceEls.push(d);
              }
            }
          } catch { }
        }

        try {
          const hdrs = stageEl.querySelectorAll?.('header, [data-testid="conversation-header"], .ws-header') || [];
          for (const h of hdrs) {
            h.setAttribute?.('data-ag-dynbg-header', 'true');
            markedHeaderEls.push(h);
          }
        } catch { }
      }

      if (cfg.dynamicBgScope === 'full' && typeof doc.querySelectorAll === 'function') {
        try {
          const sidebars = doc.querySelectorAll('[role="navigation"], [data-testid="sidebar"], aside');
          for (const sb of sidebars) {
            if (
              !sb
              || sb.closest?.('#ag-context-meter, [data-side-panel-focus-scope], [data-aux-pane-focus-scope], [data-om-aux-stage]')
              || sb.querySelector?.('#ag-context-meter, [data-side-panel-focus-scope], [data-aux-pane-focus-scope]')
            ) continue;
            sb.setAttribute?.('data-ag-dynbg-chrome', 'sidebar');
            markedChromeEls.push(sb);
            // 若侧栏外层包装容器自带实色背景，一并透明化以让全窗口极光自然穿透
            let sbParent = sb.parentElement;
            let sbHops = 0;
            while (sbParent && sbHops < 3 && sbParent !== doc.body && !String(sbParent.className || '').includes('agy-inset-shell')) {
              const pr = safeRect(sbParent);
              if (pr && pr.width <= 380) {
                sbParent.setAttribute?.('data-ag-dynbg-chrome', 'sidebar-inner');
                markedChromeEls.push(sbParent);
              }
              sbParent = sbParent.parentElement;
              sbHops += 1;
            }
          }
          const topbars = Array.from(doc.querySelectorAll('[data-testid="titlebar"], .titlebar, .ag-menubar') || []);
          const shellFirst = doc.querySelector?.('.agy-shell > div:first-child');
          if (shellFirst) {
            const sr = safeRect(shellFirst);
            if (sr && sr.height >= 20 && sr.height <= 48 && !topbars.includes(shellFirst)) {
              topbars.push(shellFirst);
            }
          }
          for (const tb of topbars) {
            if (!tb || tb.closest?.('#ag-context-meter')) continue;
            tb.setAttribute?.('data-ag-dynbg-chrome', 'topbar');
            markedChromeEls.push(tb);
          }
        } catch { }
      }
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
        canvasEl = doc.getElementById?.(DYNAMIC_BG_CANVAS_ID) || null;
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
        }
      }
      return true;
    }

    function releaseWebGLResources() {
      if (gl) {
        try {
          if (glBuffer) gl.deleteBuffer?.(glBuffer);
          if (glProgram) gl.deleteProgram?.(glProgram);
        } catch { }
      }
      gl = null;
      glProgram = null;
      glBuffer = null;
      glUniforms = {};
      ctx2d = null;
      rendererMode = 'idle';
    }

    function initWebGLContext() {
      if (!canvasEl || typeof canvasEl.getContext !== 'function') return false;
      try {
        const ctx = canvasEl.getContext('webgl', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: false,
          powerPreference: 'default'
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
          'u_dotPitch', 'u_dotGlow', 'u_dotDuration', 'u_wideMode', 'u_baseColor'
        ];
        for (const name of uNames) {
          uniforms[name] = ctx.getUniformLocation(prog, name);
        }

        gl = ctx;
        glProgram = prog;
        glBuffer = buf;
        glUniforms = uniforms;
        ctx2d = null;
        rendererMode = 'webgl';
        contextLost = false;
        return true;
      } catch {
        return false;
      }
    }

    function initRendererContext() {
      releaseWebGLResources();
      if (!canvasEl) return;
      if (!contextLost && initWebGLContext()) return;
      try {
        const c2d = typeof canvasEl.getContext === 'function' ? canvasEl.getContext('2d') : null;
        if (c2d) {
          ctx2d = c2d;
          rendererMode = '2d';
        }
      } catch {
        ctx2d = null;
        rendererMode = 'idle';
      }
    }

    function onWebGLContextLost(ev) {
      try { ev?.preventDefault?.(); } catch { }
      contextLost = true;
      gl = null;
      glProgram = null;
      glBuffer = null;
      glUniforms = {};
      try {
        ctx2d = canvasEl && typeof canvasEl.getContext === 'function' ? canvasEl.getContext('2d') : null;
        rendererMode = ctx2d ? '2d' : 'idle';
      } catch {
        ctx2d = null;
        rendererMode = 'idle';
      }
    }

    function onWebGLContextRestored() {
      contextLost = false;
      if (!isVisuallyActive()) return;
      initRendererContext();
      syncCanvasBoundsNow(true);
      maybeWakeRaf();
    }

    function bindCanvasContextEvents(el) {
      if (!el || typeof el.addEventListener !== 'function') return;
      el.addEventListener('webglcontextlost', onWebGLContextLost, false);
      el.addEventListener('webglcontextrestored', onWebGLContextRestored, false);
    }

    function releaseActiveCanvasSurface(reason = 'idle_done') {
      stopRaf(reason);
      disconnectResizeObserver();
      clearDomSurfaceMarks();
      clearRootClassesAndVars();
      releaseWebGLResources();
      if (canvasEl) {
        try {
          canvasEl.removeEventListener?.('webglcontextlost', onWebGLContextLost, false);
          canvasEl.removeEventListener?.('webglcontextrestored', onWebGLContextRestored, false);
          canvasEl.remove?.();
        } catch { }
        canvasEl = null;
      }
      lastCanvasBox = { left: -1, top: -1, width: -1, height: -1, dpr: -1 };
    }

    function teardownStyleAndCanvas() {
      releaseActiveCanvasSurface('disabled');
      restoreColorLogo();
      if (styleEl) {
        try { styleEl.remove?.(); } catch { }
        styleEl = null;
      }
    }

    function disconnectResizeObserver() {
      if (boundsThrottleTimer) {
        clearTimeout(boundsThrottleTimer);
        boundsThrottleTimer = null;
      }
      if (resizeObserver) {
        try { resizeObserver.disconnect?.(); } catch { }
        resizeObserver = null;
      }
      observedStageEl = null;
      observedLayoutEls = [];
    }

    function ensureStageResizeObserver(stageEl) {
      if (!isCanvasRenderActive()) {
        disconnectResizeObserver();
        return;
      }
      const layoutEls = [stageEl, stageEl?.parentElement, doc?.querySelector?.('[data-testid="aux-pane-split"]'), doc?.querySelector?.('[role="navigation"]')].filter(Boolean);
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
          scheduleBoundsSync();
        });
        for (const el of layoutEls) {
          try { resizeObserver.observe(el); } catch { }
        }
      } catch {
        resizeObserver = null;
      }
    }

    function scheduleBoundsSync() {
      if (!isCanvasRenderActive()) return;
      if (boundsThrottleTimer) {
        clearTimeout(boundsThrottleTimer);
      }
      boundsThrottleTimer = setTimeout(() => {
        boundsThrottleTimer = null;
        if (!isCanvasRenderActive()) return;
        // 静默休眠且无需绘制时跳过冗余边界回流，待下次状态唤醒时同步
        if (activeState === 'done' && rafId === null && getMaxWeight() <= DYNAMIC_BG_IDLE_EPSILON) {
          return;
        }
        syncCanvasBoundsNow(false);
      }, DYNAMIC_BG_BOUNDS_DEBOUNCE_MS);
    }

    function syncCanvasBoundsNow(force = false) {
      if (!canvasEl || !isCanvasRenderActive()) return;
      const dpr = Math.min(Number(win?.devicePixelRatio) || 1, DYNAMIC_BG_MAX_DPR);
      const vw = Number(win?.innerWidth) || 1280;
      const vh = Number(win?.innerHeight) || 800;

      let left = 0;
      let top = 0;
      let width = vw;
      let height = vh;

      if (cfg.dynamicBgScope === 'canvas') {
        const stageEl = observedStageEl || resolveChatStageElement(doc, getMainStageEl);
        const r = safeRect(stageEl);
        if (r && r.width >= 160 && r.height >= 120) {
          left = Math.max(0, Math.round(r.left));
          top = Math.max(0, Math.round(r.top));
          width = Math.max(1, Math.round(r.width));
          height = Math.max(1, Math.round(r.height));
        }
      }

      const changed = force
        || Math.abs(left - lastCanvasBox.left) >= 2
        || Math.abs(top - lastCanvasBox.top) >= 2
        || Math.abs(width - lastCanvasBox.width) >= 2
        || Math.abs(height - lastCanvasBox.height) >= 2
        || Math.abs(dpr - lastCanvasBox.dpr) >= 0.05;

      if (!changed) return;
      lastCanvasBox = { left, top, width, height, dpr };

      if (canvasEl.style) {
        canvasEl.style.left = `${left}px`;
        canvasEl.style.top = `${top}px`;
        canvasEl.style.width = `${width}px`;
        canvasEl.style.height = `${height}px`;
      }
      canvasEl.width = Math.max(1, Math.floor(width * dpr));
      canvasEl.height = Math.max(1, Math.floor(height * dpr));

      if (rendererMode === 'webgl' && gl) {
        try { gl.viewport(0, 0, canvasEl.width, canvasEl.height); } catch { }
      }
    }

    function syncRootClasses() {
      const rootEl = doc?.documentElement;
      if (!rootEl || !rootEl.classList) return;
      const active = isCanvasRenderActive();
      rootEl.classList.toggle('ag-dynbg-active', active);
      rootEl.classList.toggle('ag-dynbg-scope-canvas', active && cfg.dynamicBgScope === 'canvas');
      rootEl.classList.toggle('ag-dynbg-scope-full', active && cfg.dynamicBgScope === 'full');
      rootEl.classList.toggle('ag-dynbg-ambient-tint', active && cfg.dynamicBgAmbientTint);
      rootEl.classList.toggle('ag-dynbg-translucent-bubbles', active && cfg.dynamicBgTranslucentBubbles);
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
        const msgs = scope.querySelectorAll('[data-testid="user-message"], [data-message-author-role="user"], [data-bubble-side="user"]');
        return msgs ? msgs.length : 0;
      } catch {
        return 0;
      }
    }

    function countAssistantMessagesInStage(stageEl) {
      const scope = stageEl || doc;
      if (!scope || typeof scope.querySelectorAll !== 'function') return 0;
      try {
        const msgs = scope.querySelectorAll('[data-testid="assistant-message"], [data-message-author-role="assistant"], [data-bubble-side="assistant"]');
        return msgs ? msgs.length : 0;
      } catch {
        return 0;
      }
    }

    function computeDesiredState(stageEl) {
      if (forcedStateForTest && VALID_STATES.includes(forcedStateForTest)) {
        return forcedStateForTest;
      }
      if (!isVisuallyActive()) return 'done';

      const phase = String(hostSignal.phase || 'idle');
      const domThinking = detectDomThinkingIndicator(doc, stageEl);
      const isGeneratingNow = phase === 'waiting' || phase === 'streaming' || Boolean(hostSignal.isGenerating) || domThinking;
      const curRoute = String(hostSignal.route || '').trim();
      const isWelcome = !isGeneratingNow && !(curRoute && completedRoutes.has(curRoute)) && detectEmptyWelcomeSession(doc, stageEl, hostSignal);

      // 1. 新会话空欢迎页：标记待触发（若上一轮正在播但用户切回新建会话，立刻收束结束）
      if (isWelcome) {
        if (playbackPhase === 'playing') {
          if (playingRouteKey) completedRoutes.add(playingRouteKey);
          if (triggerLog.length > 0 && !triggerLog[triggerLog.length - 1].endedAtMs) {
            triggerLog[triggerLog.length - 1].endedAtMs = Date.now();
            triggerLog[triggerLog.length - 1].endReason = 'route_left';
          }
          playbackPhase = 'fading';
        }
        armedForFirstTurn = true;
        if (playbackPhase !== 'fading') {
          playbackPhase = 'armed';
        }
        return 'done';
      }

      // 2. 正在首轮播放期间：沿用原有 thinking / answering 节奏；结束后或被中止/切走则平滑退场并释放画布
      if (playbackPhase === 'playing') {
        const switchedToOtherHistory = Boolean(
          curRoute && playingRouteKey && playingRouteKey !== '__new_session__' && curRoute !== playingRouteKey
        );
        if (switchedToOtherHistory) {
          completedRoutes.add(playingRouteKey);
          completedRoutes.add(curRoute);
          if (triggerLog.length > 0 && !triggerLog[triggerLog.length - 1].endedAtMs) {
            triggerLog[triggerLog.length - 1].endedAtMs = Date.now();
            triggerLog[triggerLog.length - 1].endReason = 'route_switched';
          }
          playbackPhase = 'fading';
          return 'done';
        }
        if (curRoute && playingRouteKey === '__new_session__') {
          playingRouteKey = curRoute;
        }
        if (!isGeneratingNow) {
          if (playingRouteKey && playingRouteKey !== '__new_session__') completedRoutes.add(playingRouteKey);
          if (curRoute) completedRoutes.add(curRoute);
          if (triggerLog.length > 0 && !triggerLog[triggerLog.length - 1].endedAtMs) {
            triggerLog[triggerLog.length - 1].endedAtMs = Date.now();
            triggerLog[triggerLog.length - 1].endReason = hostSignal.aborted ? 'aborted' : 'normal_done';
          }
          playbackPhase = 'fading';
          return 'done';
        }
        if (phase === 'streaming') {
          if (domThinking && !(Number(hostSignal.streamingTps) > 0)) return 'thinking';
          return 'answering';
        }
        return 'thinking';
      }

      // 3. 新会话第一次发言触发一次现有动画（历史会话 / 二次发言 / 后续思考 / 后台其他会话信号均不误触发）
      const userMsgCount = countUserMessagesInStage(stageEl);
      const isAlreadyCompletedRoute = Boolean(curRoute && completedRoutes.has(curRoute));
      const hasFirstUserMessageOrExplicitExitWelcome = userMsgCount === 1 || (userMsgCount === 0 && hostSignal.isEmptyWelcome === false && Boolean(curRoute));
      const isFreshFirstTurn = armedForFirstTurn && !isAlreadyCompletedRoute && hasFirstUserMessageOrExplicitExitWelcome;
      if (isGeneratingNow && isFreshFirstTurn) {
        armedForFirstTurn = false;
        playbackPhase = 'playing';
        playingRouteKey = curRoute || '__new_session__';
        triggerCount += 1;
        triggerLog.push({
          seq: triggerCount,
          route: playingRouteKey,
          startedAtMs: Date.now(),
          startedIso: new Date().toISOString(),
          endedAtMs: null,
          endReason: null
        });
        if (phase === 'streaming') {
          if (domThinking && !(Number(hostSignal.streamingTps) > 0)) return 'thinking';
          return 'answering';
        }
        return 'thinking';
      }

      // 4. 已存在历史消息的非空会话：视为历史会话，解除 armed 防止后续思考误触发；
      //    但若刚从欢迎页发出第一条用户消息且尚无助手回复（DOM 先上屏、isGenerating 信号晚数帧到达），保留 armed 等待首轮播放
      const assistantMsgCount = countAssistantMessagesInStage(stageEl);
      const isPendingFirstReplyAfterWelcome = armedForFirstTurn && userMsgCount === 1 && assistantMsgCount === 0 && !isAlreadyCompletedRoute;
      if (userMsgCount >= 1 && !isGeneratingNow && !isPendingFirstReplyAfterWelcome) {
        if (curRoute) completedRoutes.add(curRoute);
        armedForFirstTurn = false;
        if (playbackPhase === 'armed') playbackPhase = 'completed';
      }
      return 'done';
    }

    function transitionState(nextState, opts = {}) {
      if (!VALID_STATES.includes(nextState)) return;
      const prevState = activeState;
      const isRouteChanged = Boolean(opts.routeChanged);
      const shouldPulseEntrance = nextState === 'entrance' && (
        opts.forceEntrancePulse === true
        || (prevState !== 'entrance' && prevState !== 'typing')
        || (isRouteChanged && lastNonEmptySession)
      );

      if (nextState !== 'entrance' && nextState !== 'typing') {
        lastNonEmptySession = true;
      } else if (shouldPulseEntrance) {
        lastNonEmptySession = false;
      }

      activeState = nextState;
      targets.entrance = nextState === 'entrance' ? 1 : 0;
      targets.typing = nextState === 'typing' ? 1 : 0;
      targets.thinking = nextState === 'thinking' ? 1 : 0;
      targets.answering = nextState === 'answering' ? 1 : 0;

      if (shouldPulseEntrance) {
        entranceStartSec = nowMsFn() * 0.001;
      }

      const stageEl = observedStageEl || resolveChatStageElement(doc, getMainStageEl);
      syncWelcomeDimEffect(stageEl);
      const showWelcomeLogo = isVisuallyActive() && cfg.dynamicBgColorLogo && (
        activeState === 'entrance'
        || activeState === 'typing'
        || (playbackPhase === 'armed' && !forcedStateForTest)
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
          syncRootClasses();
          applyDomSurfaceMarks(stageEl);
          ensureStageResizeObserver(stageEl);
          syncCanvasBoundsNow(Boolean(opts.forceBounds) || !canvasEl);
          maybeWakeRaf();
        }
      } else if (activeState === 'done' && getMaxWeight() <= DYNAMIC_BG_IDLE_EPSILON) {
        if (playbackPhase === 'fading') playbackPhase = 'completed';
        releaseActiveCanvasSurface('idle_done');
      }
    }

    function getMaxWeight() {
      return Math.max(weights.entrance, weights.typing, weights.thinking, weights.answering);
    }

    function getMaxTarget() {
      return Math.max(targets.entrance, targets.typing, targets.thinking, targets.answering);
    }

    function maybeWakeRaf() {
      if (!isVisuallyActive()) {
        stopRaf(!cfg.dynamicBgEnabled ? 'disabled' : (isLightTheme ? 'light_theme' : 'view_hidden'));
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
        // 减弱动效下直接落位到目标权重并绘制单帧静态画布，随后停帧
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
      lastFrameMs = nowMsFn();
      scheduleNextRaf();
    }

    function updateAmbientTintVars(nowMs, nowSec) {
      if (!cfg.dynamicBgAmbientTint || !doc?.documentElement?.style) return;
      if (nowMs - lastAmbientUpdateMs < DYNAMIC_BG_AMBIENT_INTERVAL_MS && lastAmbientAlpha >= 0) return;

      let domRGB = [56, 123, 255];
      if (weights.thinking >= weights.answering && weights.thinking > 0.05) {
        domRGB = sampleGoogle4JS((nowSec * cfg.dynamicBgSpeed) / 8.0);
      } else if (weights.entrance > 0.1) {
        const en = Math.min(Math.max((nowSec - entranceStartSec) / Math.max(cfg.dynamicBgDotDuration, 0.8), 0), 1);
        if (en < 0.32) domRGB = [228, 92, 54];
        else if (en < 0.66) domRGB = [188, 66, 148];
        else domRGB = [38, 82, 206];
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

      if (rgbDelta >= 3 || alphaDelta >= 0.015 || lastAmbientAlpha < 0) {
        lastAmbientUpdateMs = nowMs;
        lastAmbientRgb = domRGB;
        lastAmbientAlpha = domAlpha;
        doc.documentElement.style.setProperty('--ag-aurora-rgb', `${domRGB[0]}, ${domRGB[1]}, ${domRGB[2]}`);
        doc.documentElement.style.setProperty('--ag-aurora-alpha', domAlpha.toFixed(3));
      }
    }

    function renderCanvas2DFallback(nowSec) {
      if (!ctx2d || !canvasEl) return;
      const w = canvasEl.width;
      const h = canvasEl.height;
      ctx2d.fillStyle = hostBaseHex || '#141415';
      ctx2d.fillRect(0, 0, w, h);

      const inten = cfg.dynamicBgIntensity;
      if (weights.entrance > 0.002 || weights.typing > 0.002) {
        const wBot = Math.max(weights.entrance, weights.typing);
        const en = Math.min(Math.max((nowSec - entranceStartSec) / Math.max(cfg.dynamicBgDotDuration, 0.8), 0), 1);
        const rgb = (weights.entrance >= weights.typing && en < 0.32)
          ? '228, 92, 54'
          : ((weights.entrance >= weights.typing && en < 0.66) ? '188, 66, 148' : '38, 82, 206');
        const g = ctx2d.createRadialGradient(w * 0.5, h * 0.96, 10, w * 0.5, h * 0.96, Math.max(w, h) * 0.65);
        g.addColorStop(0, `rgba(${rgb}, ${Math.min(0.55, wBot * 0.42 * inten).toFixed(3)})`);
        g.addColorStop(1, 'rgba(20, 20, 21, 0)');
        ctx2d.fillStyle = g;
        ctx2d.fillRect(0, 0, w, h);
      }

      if (weights.thinking > 0.002) {
        const rgb = sampleGoogle4JS((nowSec * cfg.dynamicBgSpeed) / 8.0);
        const g = ctx2d.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(0.52, weights.thinking * 0.44 * inten).toFixed(3)})`);
        g.addColorStop(0.68, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(0.22, weights.thinking * 0.16 * inten).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(0.14, weights.thinking * 0.10 * inten).toFixed(3)})`);
        ctx2d.fillStyle = g;
        ctx2d.fillRect(0, 0, w, h);
      }

      if (weights.answering > 0.002) {
        const g = ctx2d.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, `rgba(25, 80, 230, ${Math.min(0.58, weights.answering * 0.48 * inten).toFixed(3)})`);
        g.addColorStop(0.68, `rgba(18, 56, 168, ${Math.min(0.28, weights.answering * 0.22 * inten).toFixed(3)})`);
        g.addColorStop(1, `rgba(13, 37, 110, ${Math.min(0.20, weights.answering * 0.15 * inten).toFixed(3)})`);
        ctx2d.fillStyle = g;
        ctx2d.fillRect(0, 0, w, h);
      }
    }

    function renderSingleFrame(nowMs) {
      if (!canvasEl) return;
      const nowSec = nowMs * 0.001;
      updateAmbientTintVars(nowMs, nowSec);

      if (rendererMode === 'webgl' && gl && glProgram) {
        const dpr = Math.min(Number(win?.devicePixelRatio) || 1, DYNAMIC_BG_MAX_DPR);
        gl.uniform2f(glUniforms.u_res, canvasEl.width, canvasEl.height);
        gl.uniform1f(glUniforms.u_dpr, dpr);
        gl.uniform1f(glUniforms.u_time, nowSec);
        gl.uniform1f(glUniforms.u_entranceT, Math.max(0, nowSec - entranceStartSec));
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
          gl.uniform3f(glUniforms.u_baseColor, hostBaseRgb[0], hostBaseRgb[1], hostBaseRgb[2]);
        }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else if (ctx2d) {
        renderCanvas2DFallback(nowSec);
      }
      frameCount += 1;
    }

    function onAnimationFrame(nowMs) {
      rafId = null;
      if (disposed || !isVisuallyActive()) {
        stopRaf(!cfg.dynamicBgEnabled ? 'disabled' : (isLightTheme ? 'light_theme' : 'view_hidden'));
        return;
      }
      if (isDocumentHiddenNow()) {
        stopRaf('document_hidden');
        return;
      }

      const dt = Math.min(Math.max((nowMs - lastFrameMs) / 1000, 0), 0.05);
      lastFrameMs = nowMs;

      // done 态约 1.2s-1.8s 内平滑淡出归零 (fadeOutRate=2.6)
      const fadeOutRate = activeState === 'done' ? 2.6 : 5.8;
      for (const k of ['entrance', 'typing', 'thinking', 'answering']) {
        const tgt = targets[k];
        const rate = tgt > weights[k] ? 6.2 : fadeOutRate;
        weights[k] += (tgt - weights[k]) * (1 - Math.exp(-rate * dt));
        if (Math.abs(tgt - weights[k]) < DYNAMIC_BG_IDLE_EPSILON) {
          weights[k] = tgt;
        }
      }

      renderSingleFrame(nowMs);

      fpsFrames += 1;
      if (nowMs - fpsLastMs >= 500) {
        lastFps = Math.round((fpsFrames * 1000) / Math.max(1, nowMs - fpsLastMs));
        fpsFrames = 0;
        fpsLastMs = nowMs;
      }

      // 关键退场与节能逻辑：done 态全部权重归零后停止 rAF、释放画布并还原被覆盖的宿主底色样式
      if (activeState === 'done' && getMaxTarget() <= DYNAMIC_BG_IDLE_EPSILON && getMaxWeight() <= DYNAMIC_BG_IDLE_EPSILON) {
        if (playbackPhase === 'fading') playbackPhase = 'completed';
        releaseActiveCanvasSurface('idle_done');
        return;
      }

      scheduleNextRaf();
    }

    function handleVisibilityChange() {
      if (disposed) return;
      if (isDocumentHiddenNow()) {
        stopRaf('document_hidden');
      } else if (isVisuallyActive()) {
        maybeWakeRaf();
      }
    }

    function handleWindowResize() {
      if (!isVisuallyActive()) return;
      scheduleBoundsSync();
    }

    function handleComposerInputEvent(ev) {
      if (!isVisuallyActive()) return;
      if (activeState !== 'entrance' && activeState !== 'typing') return;
      const target = ev?.target;
      if (target && isExcludedHostNode(target)) return;
      const stageEl = observedStageEl || resolveChatStageElement(doc, getMainStageEl);
      const hasInput = detectComposerInputText(doc, stageEl);
      if (hasInput && activeState === 'entrance') {
        transitionState('typing');
      } else if (!hasInput && activeState === 'typing') {
        // 从打字聚焦回落黑蓝渐变静谧态，不重播开场点阵脉冲
        transitionState('entrance', { forceEntrancePulse: false });
      }
    }

    let listenersAttached = false;
    function attachGlobalListeners() {
      if (listenersAttached) return;
      listenersAttached = true;
      doc?.addEventListener?.('visibilitychange', handleVisibilityChange);
      doc?.addEventListener?.('input', handleComposerInputEvent, true);
      doc?.addEventListener?.('compositionend', handleComposerInputEvent, true);
      win?.addEventListener?.('resize', handleWindowResize);
      win?.addEventListener?.('pagehide', handleVisibilityChange);
    }

    function detachGlobalListeners() {
      if (!listenersAttached) return;
      listenersAttached = false;
      doc?.removeEventListener?.('visibilitychange', handleVisibilityChange);
      doc?.removeEventListener?.('input', handleComposerInputEvent, true);
      doc?.removeEventListener?.('compositionend', handleComposerInputEvent, true);
      win?.removeEventListener?.('resize', handleWindowResize);
      win?.removeEventListener?.('pagehide', handleVisibilityChange);
    }

    function syncLifecycle(opts = {}) {
      if (disposed) return;
      try { isLightTheme = Boolean(getIsLightTheme()); } catch { isLightTheme = false; }

      if (!isVisuallyActive()) {
        if (playbackPhase === 'playing' || playbackPhase === 'fading') {
          if (playingRouteKey && playingRouteKey !== '__new_session__') completedRoutes.add(playingRouteKey);
          if (triggerLog.length > 0 && !triggerLog[triggerLog.length - 1].endedAtMs) {
            triggerLog[triggerLog.length - 1].endedAtMs = Date.now();
            triggerLog[triggerLog.length - 1].endReason = isLightTheme ? 'light_theme' : 'hidden_or_disabled';
          }
          playbackPhase = 'completed';
          armedForFirstTurn = false;
        }
        teardownStyleAndCanvas();
        if (!cfg.dynamicBgEnabled) {
          detachGlobalListeners();
        }
        return;
      }

      attachGlobalListeners();
      const stageEl = resolveChatStageElement(doc, getMainStageEl);
      captureHostBaseColor(stageEl);

      const desired = computeDesiredState(stageEl);
      transitionState(desired, opts);
    }

    function start() {
      if (disposed || started) return;
      started = true;
      if (cfg.dynamicBgEnabled) {
        syncLifecycle({ forceBounds: true, forceEntrancePulse: true });
      }
    }

    function setConfig(nextRaw) {
      const prevEnabled = cfg.dynamicBgEnabled;
      const prevPitch = cfg.dynamicBgDotPitch;
      const prevGlow = cfg.dynamicBgDotGlow;
      const prevDur = cfg.dynamicBgDotDuration;

      cfg = normalizeDynamicBgConfig(nextRaw);
      if (disposed || !started) return { ...cfg };

      if (!cfg.dynamicBgEnabled) {
        activeState = 'done';
        targets.entrance = 0;
        targets.typing = 0;
        targets.thinking = 0;
        targets.answering = 0;
        weights.entrance = 0;
        weights.typing = 0;
        weights.thinking = 0;
        weights.answering = 0;
        teardownStyleAndCanvas();
        detachGlobalListeners();
        return { ...cfg };
      }

      const justEnabled = !prevEnabled && cfg.dynamicBgEnabled;
      const dotParamChanged = (
        cfg.dynamicBgDotPitch !== prevPitch
        || cfg.dynamicBgDotGlow !== prevGlow
        || cfg.dynamicBgDotDuration !== prevDur
      );

      syncLifecycle({
        forceBounds: true,
        forceEntrancePulse: justEnabled || (dotParamChanged && activeState === 'entrance')
      });
      if (dotParamChanged && activeState === 'entrance') {
        entranceStartSec = nowMsFn() * 0.001;
        maybeWakeRaf();
      }
      return { ...cfg };
    }

    function updateHostSignal(nextSig = {}) {
      if (!nextSig || typeof nextSig !== 'object') return activeState;
      const prevRoute = lastRouteKey;
      const nextRoute = typeof nextSig.route === 'string' ? nextSig.route : hostSignal.route;
      const routeChanged = nextRoute !== prevRoute;
      lastRouteKey = nextRoute;

      hostSignal = {
        route: nextRoute,
        phase: nextSig.phase || hostSignal.phase || 'idle',
        isGenerating: typeof nextSig.isGenerating === 'boolean' ? nextSig.isGenerating : hostSignal.isGenerating,
        streamingTps: Number.isFinite(Number(nextSig.streamingTps)) ? Number(nextSig.streamingTps) : hostSignal.streamingTps,
        isEmptyWelcome: typeof nextSig.isEmptyWelcome === 'boolean' ? nextSig.isEmptyWelcome : nextSig.isEmptyWelcome,
        aborted: Boolean(nextSig.aborted)
      };

      if (disposed || !started || !cfg.dynamicBgEnabled) return activeState;
      if (!isVisuallyActive()) return activeState;

      const stageEl = resolveChatStageElement(doc, getMainStageEl);
      if (isCanvasRenderActive() && stageEl !== observedStageEl) {
        applyDomSurfaceMarks(stageEl);
        ensureStageResizeObserver(stageEl);
        syncCanvasBoundsNow(true);
      }
      const desired = computeDesiredState(stageEl);
      transitionState(desired, { routeChanged });
      return activeState;
    }

    function notifyThemeChange() {
      if (disposed || !started) return;
      if (!cfg.dynamicBgEnabled) return;
      syncLifecycle({ forceBounds: true });
    }

    function setChatViewHidden(hidden) {
      const nextHidden = Boolean(hidden);
      if (nextHidden === chatViewHidden) return;
      chatViewHidden = nextHidden;
      if (disposed || !started || !cfg.dynamicBgEnabled) return;
      syncLifecycle({ forceBounds: !nextHidden });
    }

    function syncTargets() {
      if (disposed || !started || !cfg.dynamicBgEnabled) return 0;
      syncLifecycle({ forceBounds: true });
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
        transitionState(st, { forceEntrancePulse: st === 'entrance' && typeof opts.entranceElapsedSec !== 'number', forceBounds: true });
        if (opts.snapWeights === true) {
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
      return {
        enabled: cfg.dynamicBgEnabled,
        started,
        disposed,
        rafActive: rafId !== null,
        frameCount,
        lastFps,
        rendererMode,
        activeState,
        playbackPhase,
        armedForFirstTurn,
        triggerCount,
        triggerLog: triggerLog.map((x) => ({ ...x })),
        hostBaseHex,
        weights: { ...weights },
        targets: { ...targets },
        scope: cfg.dynamicBgScope,
        spread: cfg.dynamicBgSpread,
        isLightTheme,
        chatViewHidden,
        colorLogoMounted: Boolean(mountedColorLogoEl && mountedColorLogoEl.isConnected),
        pausedReason,
        canvasMounted: Boolean(canvasEl && canvasEl.isConnected)
      };
    }

    function resetMetrics() {
      frameCount = 0;
      fpsFrames = 0;
      lastFps = 0;
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      started = false;
      detachGlobalListeners();
      teardownStyleAndCanvas();
    }

    return {
      start,
      dispose,
      setConfig,
      getConfig: () => ({ ...cfg }),
      updateHostSignal,
      notifyThemeChange,
      setChatViewHidden,
      syncTargets,
      getMetrics,
      resetMetrics,
      setStateForTest,
      setReducedMotionForTest,
      simulateContextLostForTest,
      simulateContextRestoredForTest
    };
  }

  /* =========================================================================
   * 设置页分组 CSS / HTML / 事件初始化 / 渲染与搜索索引（外观与语言子页）
   * ========================================================================= */
  function buildDynamicBgSettingsCss() {
    return `
.ag-dbg-range-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 196px;
}
.ag-dbg-range {
  width: 136px;
  accent-color: var(--ag-ns-accent, var(--primary, #3274f6));
  cursor: pointer;
}
.ag-dbg-range:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ag-dbg-val {
  min-width: 48px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--ag-ns-text-secondary);
}
.ag-dbg-row-disabled {
  opacity: 0.48;
  pointer-events: none;
}
`;
  }

  function buildDynamicBgSettingsHtml(tFn = null) {
    const tr = (k) => resolveText(k, 'zh-CN', tFn);
    return `
  <div id="ag-ns-sec-dynamic-bg" class="ag-ns-group" data-section-id="dynamic-bg-card" data-ag-ns-subpage="appearance" hidden>
    <h2 class="ag-ns-group-title" data-i18n="dynamicBg.group.title">${tr('dynamicBg.group.title')}</h2>
    <div class="ag-ns-card">
      <div id="ag-dbg-row-enabled" class="ag-ns-row is-switch-row" data-ag-dbg-switch-row="dynamicBgEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgEnabled" class="ag-ns-row-title" data-i18n="dynamicBg.enabled.title">${tr('dynamicBg.enabled.title')}</div>
          <div id="ag-dbg-desc-dynamicBgEnabled" class="ag-ns-row-desc" data-i18n="dynamicBg.enabled.desc">${tr('dynamicBg.enabled.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-dbg-sw-dynamicBgEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-dbg-switch="dynamicBgEnabled" aria-labelledby="ag-dbg-title-dynamicBgEnabled" aria-describedby="ag-dbg-desc-dynamicBgEnabled"></button>
        </div>
      </div>

      <div id="ag-dbg-row-color-logo" class="ag-ns-row is-switch-row" data-ag-dbg-switch-row="dynamicBgColorLogo" data-ag-dbg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-dbg-title-dynamicBgColorLogo" class="ag-ns-row-title" data-i18n="dynamicBg.colorLogo.title">${tr('dynamicBg.colorLogo.title')}</div>
          <div id="ag-dbg-desc-dynamicBgColorLogo" class="ag-ns-row-desc" data-i18n="dynamicBg.colorLogo.desc">${tr('dynamicBg.colorLogo.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-dbg-sw-dynamicBgColorLogo" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-dbg-switch="dynamicBgColorLogo" aria-labelledby="ag-dbg-title-dynamicBgColorLogo" aria-describedby="ag-dbg-desc-dynamicBgColorLogo"></button>
        </div>
      </div>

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
    if (!sec || sec.__agDbgInitialized) return;
    sec.__agDbgInitialized = true;

    const onPatch = typeof handlers.onPatch === 'function' ? handlers.onPatch : () => { };
    const onReset = typeof handlers.onReset === 'function' ? handlers.onReset : () => { };

    const switchKeys = ['dynamicBgEnabled', 'dynamicBgColorLogo', 'dynamicBgAmbientTint', 'dynamicBgTranslucentBubbles'];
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
          if (val) onPatch({ [key]: val });
        });
      }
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
      });
    }

    const sliders = sec.querySelectorAll ? Array.from(sec.querySelectorAll('input[data-ag-dbg-slider]')) : [];
    for (const inp of sliders) {
      const handleInput = () => {
        if (inp.disabled) return;
        const key = inp.getAttribute('data-ag-dbg-slider');
        if (key) onPatch({ [key]: Number(inp.value) });
      };
      inp.addEventListener?.('input', handleInput);
      inp.addEventListener?.('change', handleInput);
    }

    const resetBtn = findInRoot(root, 'ag-dbg-btn-reset');
    resetBtn?.addEventListener?.('click', () => {
      if (resetBtn.disabled) return;
      onReset();
    });
  }

  function renderDynamicBgSettings(root, rawConfig, opts = {}) {
    const sec = findInRoot(root, 'ag-ns-sec-dynamic-bg');
    if (!sec) return;
    const cfg = normalizeDynamicBgConfig(rawConfig);
    const disabledSubs = !cfg.dynamicBgEnabled;
    const tFn = typeof opts.t === 'function' ? opts.t : null;
    const lang = opts.lang || 'zh-CN';

    const setSwitch = (btn, on, disabled = false) => {
      if (!btn) return;
      btn.classList?.toggle?.('is-on', Boolean(on));
      btn.setAttribute?.('aria-checked', on ? 'true' : 'false');
      btn.disabled = Boolean(disabled);
    };

    setSwitch(findInRoot(root, 'ag-dbg-sw-dynamicBgEnabled'), cfg.dynamicBgEnabled, false);
    setSwitch(findInRoot(root, 'ag-dbg-sw-dynamicBgColorLogo'), cfg.dynamicBgColorLogo, disabledSubs);
    setSwitch(findInRoot(root, 'ag-dbg-sw-dynamicBgAmbientTint'), cfg.dynamicBgAmbientTint, disabledSubs);
    setSwitch(findInRoot(root, 'ag-dbg-sw-dynamicBgTranslucentBubbles'), cfg.dynamicBgTranslucentBubbles, disabledSubs);

    const subRows = sec.querySelectorAll ? Array.from(sec.querySelectorAll('[data-ag-dbg-subcontrol-row]')) : [];
    for (const row of subRows) {
      row.classList?.toggle?.('ag-dbg-row-disabled', disabledSubs);
      row.setAttribute?.('aria-disabled', disabledSubs ? 'true' : 'false');
    }

    for (const segKey of ['dynamicBgScope', 'dynamicBgSpread']) {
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

    const sliderSpecs = [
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
      if (inp) {
        inp.value = String(cfg[sp.key]);
        inp.disabled = disabledSubs;
      }
      if (valEl) valEl.textContent = sp.fmt(cfg[sp.key]);
    }

    const resetBtn = findInRoot(root, 'ag-dbg-btn-reset');
    if (resetBtn) resetBtn.disabled = disabledSubs;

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
    DYNAMIC_BG_DEFAULTS,
    DYNAMIC_BG_BOUNDS,
    DYNAMIC_BG_KEYS,
    DYNAMIC_BG_I18N,
    VALID_SCOPES,
    VALID_SPREADS,
    VALID_STATES,
    VERT_SRC,
    FRAG_SRC,
    sampleGoogle4JS,
    normalizeDynamicBgConfig,
    createDefaultDynamicBgConfig,
    createDynamicBgController,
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
