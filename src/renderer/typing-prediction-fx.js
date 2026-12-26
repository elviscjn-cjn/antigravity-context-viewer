(function (rootScope) {
  'use strict';

  const TYPING_PREDICTION_FX_STYLE_TAG_ID = 'ag-typing-fx-styles';
  const TYPING_PREDICTION_FX_STORAGE_KEY = 'ag_typing_prediction_fx_prefs_v1';
  const TYPING_PREDICTION_FX_IDLE_EPSILON = 0.001;
  const TYPING_PREDICTION_FX_IME_GRACE_MS = 70;
  const TYPING_PREDICTION_FX_REVEAL_MS = 220;
  const TYPING_PREDICTION_FX_SWEEP_MS = 270;
  const TYPING_PREDICTION_FX_ACCEPT_WINDOW_MS = 180;
  const TYPING_PREDICTION_FX_MAX_BLUR = 20;
  const TYPING_PREDICTION_FX_CANVAS_PAD = 48;
  const TYPING_PREDICTION_FX_MAX_DPR = 1.5;
  const TYPING_PREDICTION_FX_CANVAS_RECLAIM_DELAY_MS = 1800;
  const TYPING_PREDICTION_FX_CHAT_FLOW_MAX_ANCESTOR_DEPTH = 48;
  const TYPING_PREDICTION_FX_CHAT_FLOW_CACHE_TTL_MS = 1200;
  const TYPING_PREDICTION_FX_CHAT_FLOW_FORCE_REFRESH_MIN_MS = 150;
  const TYPING_PREDICTION_FX_OFFSCREEN_MINIMIZE_THRESHOLD = -30000;
  const TYPING_PREDICTION_FX_STANDALONE_PAGE_SELECTORS = [
    '#ag-context-insights-page',
    '#ag-profile-home-page',
    '#ag-community-lounge-page',
    '[data-ag-community-page="true"]',
    '#ag-cm-host-settings-page',
    '#ag-cm-host-accounts-page',
    '[data-om-fullpage-active="true"]',
    '[data-om-context-insights="true"]',
    '[data-om-profile-home="true"]'
  ].join(',');
  const BASE_SPREAD_DEG = 18;
  const BASE_PARTICLE_COUNT = 38;
  const BASE_REVEAL_SOFTNESS = 0.72;

  function isWindowOffscreenMinimized(win) {
    if (!win) return false;
    try {
      const sx = Number(win.screenX);
      const sy = Number(win.screenY);
      if (Number.isFinite(sx) && sx <= TYPING_PREDICTION_FX_OFFSCREEN_MINIMIZE_THRESHOLD) return true;
      if (Number.isFinite(sy) && sy <= TYPING_PREDICTION_FX_OFFSCREEN_MINIMIZE_THRESHOLD) return true;
      return false;
    } catch {
      return false;
    }
  }

  function isStandalonePageDisplayedNoLayout(node) {
    if (!node || node.isConnected === false || node.hidden === true) return false;
    if (node.getAttribute?.('aria-hidden') === 'true') return false;
    const disp = String(node.style?.display || '').trim().toLowerCase();
    const vis = String(node.style?.visibility || '').trim().toLowerCase();
    if (disp === 'none' || vis === 'hidden') return false;
    return true;
  }

  function detectStandalonePageActiveNoLayout(doc) {
    if (!doc) return false;
    try {
      const rootEl = doc.documentElement;
      const bodyEl = doc.body;
      if (rootEl?.getAttribute?.('data-ag-standalone-page') === 'true') return true;
      if (rootEl?.getAttribute?.('data-om-fullpage-active') === 'true') return true;
      if (bodyEl?.getAttribute?.('data-ag-standalone-page') === 'true') return true;
      if (bodyEl?.getAttribute?.('data-om-fullpage-active') === 'true') return true;
      if (typeof doc.querySelectorAll !== 'function') return false;
      const nodes = doc.querySelectorAll(TYPING_PREDICTION_FX_STANDALONE_PAGE_SELECTORS);
      if (!nodes) return false;
      for (let i = 0; i < nodes.length; i += 1) {
        if (isStandalonePageDisplayedNoLayout(nodes[i])) return true;
      }
    } catch { }
    return false;
  }

  function isHostDocumentOrWindowPaused(doc, win) {
    try {
      if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
    } catch { }
    if (isWindowOffscreenMinimized(win)) return true;
    if (detectStandalonePageActiveNoLayout(doc)) return true;
    return false;
  }

  const PREDICTION_EFFORTS = Object.freeze(['none', 'minimal', 'low', 'medium', 'high', 'xhigh']);
  const VALID_TRIGGER_MODES = Object.freeze(['always-focus', 'prediction-only']);
  const VALID_PREDICT_BACKENDS = Object.freeze(['host_account', 'external_models', 'custom_endpoint', 'local_only']);

  const TYPING_PREDICTION_FX_BOUNDS = Object.freeze({
    beamRange: Object.freeze({ min: 100, max: 420, step: 5 }),
    beamSpread: Object.freeze({ min: 0.5, max: 2.0, step: 0.05 }),
    beamAlpha: Object.freeze({ min: 0.15, max: 1.0, step: 0.01 }),
    particleDensity: Object.freeze({ min: 0, max: 2.0, step: 0.05 }),
    ghostOpacity: Object.freeze({ min: 0.35, max: 0.95, step: 0.01 })
  });

  const TYPING_PREDICTION_FX_DEFAULTS = Object.freeze({
    enabled: false,
    predictEnabled: false,
    triggerMode: 'always-focus',
    palette: 'starlight',
    beamRange: 250,
    beamSpread: 1.0,
    beamAlpha: 0.78,
    particleDensity: 1.0,
    ghostOpacity: 0.78,
    acceptSweep: true,
    predictBackend: 'host_account',
    predictExternalModel: 'auto',
    predictCustomBaseUrl: '',
    predictCustomModel: '',
    predictMaxTokens: 96,
    predictInlineMaxTokens: 64,
    predictReasoningEffort: '',
    predictCustomApiKey: '',
    predictStrictIsolation: true
  });

  const PALETTE_CATEGORIES = Object.freeze(['classic', 'vendor', 'spectrum']);

  const TYPING_PREDICTION_FX_PALETTES = Object.freeze([
    Object.freeze({
      id: 'starlight',
      alias: 'periwinkle-mist',
      category: 'classic',
      nameKey: 'typingPredictionFx.palette.starlight',
      swatch: 'linear-gradient(135deg, #FFFFFF 0%, #8FA8FF 55%, #6382FF 100%)',
      hexStops: Object.freeze(['#FFFFFF', '#8FA8FF', '#6382FF', '#A5B4FC']),
      isMulti: false,
      dark: Object.freeze({
        core: '#FFFFFF',
        glow: 'rgba(143, 168, 255, 0.95)',
        haloRGB: '224, 232, 255',
        ghostRGB: '212, 224, 255',
        ghostGlow: '0 0 12px rgba(143, 168, 255, 0.30)',
        cones: Object.freeze([
          Object.freeze({ rgb: '143, 168, 255', weight: 1 }),
          Object.freeze({ rgb: '99, 130, 255', weight: 0.75 })
        ]),
        particles: Object.freeze(['255,255,255', '143,168,255', '165,180,252', '99,130,255'])
      }),
      light: Object.freeze({
        core: '#4F6BFF',
        glow: 'rgba(79, 107, 255, 0.55)',
        haloRGB: '99, 130, 255',
        ghostRGB: '79, 107, 255',
        ghostGlow: '0 0 8px rgba(79, 107, 255, 0.14)',
        cones: Object.freeze([
          Object.freeze({ rgb: '79, 107, 255', weight: 1 }),
          Object.freeze({ rgb: '129, 140, 248', weight: 0.7 })
        ]),
        particles: Object.freeze(['79,107,255', '99,130,255', '165,180,252'])
      })
    }),
    Object.freeze({
      id: 'google',
      alias: 'google-prism',
      category: 'classic',
      nameKey: 'typingPredictionFx.palette.google',
      swatch: 'conic-gradient(from 30deg, #4285F4 0% 48%, #34A853 48% 68%, #FBBC05 68% 80%, #EA4335 80% 100%)',
      hexStops: Object.freeze(['#4285F4', '#34A853', '#FBBC05', '#EA4335']),
      isMulti: true,
      dark: Object.freeze({
        core: '#FFFFFF',
        glow: 'rgba(102, 157, 246, 0.92)',
        haloRGB: '235, 242, 255',
        ghostRGB: '226, 234, 248',
        ghostGlow: '0 0 12px rgba(66, 133, 244, 0.28)',
        slices: Object.freeze([
          Object.freeze({ rgb: '66, 133, 244', yOffset: -0.34, span: 0.58, alpha: 1.05 }),
          Object.freeze({ rgb: '52, 168, 83', yOffset: 0.04, span: 0.36, alpha: 0.80 }),
          Object.freeze({ rgb: '251, 188, 5', yOffset: 0.22, span: 0.24, alpha: 0.65 }),
          Object.freeze({ rgb: '234, 67, 53', yOffset: 0.40, span: 0.34, alpha: 0.78 })
        ]),
        particles: Object.freeze(['66,133,244', '66,133,244', '52,168,83', '251,188,5', '234,67,53', '255,255,255'])
      }),
      light: Object.freeze({
        core: '#4285F4',
        glow: 'rgba(66, 133, 244, 0.62)',
        haloRGB: '66, 133, 244',
        ghostRGB: '38, 102, 214',
        ghostGlow: '0 0 9px rgba(66, 133, 244, 0.22)',
        slices: Object.freeze([
          Object.freeze({ rgb: '66, 133, 244', yOffset: -0.36, span: 0.56, alpha: 1.12 }),
          Object.freeze({ rgb: '52, 168, 83', yOffset: -0.02, span: 0.42, alpha: 1.02 }),
          Object.freeze({ rgb: '245, 166, 0', yOffset: 0.20, span: 0.34, alpha: 0.92 }),
          Object.freeze({ rgb: '234, 67, 53', yOffset: 0.40, span: 0.42, alpha: 1.04 })
        ]),
        particles: Object.freeze(['66,133,244', '52,168,83', '245,166,0', '234,67,53'])
      })
    }),
    Object.freeze({
      id: 'silver',
      alias: 'minimal-silver',
      category: 'classic',
      nameKey: 'typingPredictionFx.palette.silver',
      swatch: 'linear-gradient(135deg, #FFFFFF 0%, #D4D4D8 55%, #A1A1AA 100%)',
      hexStops: Object.freeze(['#FFFFFF', '#D4D4D8', '#A1A1AA']),
      isMulti: false,
      dark: Object.freeze({
        core: '#FFFFFF',
        glow: 'rgba(244, 244, 245, 0.90)',
        haloRGB: '255, 255, 255',
        ghostRGB: '228, 228, 231',
        ghostGlow: '0 0 11px rgba(255, 255, 255, 0.22)',
        cones: Object.freeze([
          Object.freeze({ rgb: '212, 212, 216', weight: 1 }),
          Object.freeze({ rgb: '161, 161, 170', weight: 0.7 })
        ]),
        particles: Object.freeze(['255,255,255', '228,228,231', '161,161,170'])
      }),
      light: Object.freeze({
        core: '#52525B',
        glow: 'rgba(82, 82, 91, 0.45)',
        haloRGB: '113, 113, 122',
        ghostRGB: '82, 82, 91',
        ghostGlow: '0 0 7px rgba(82, 82, 91, 0.14)',
        cones: Object.freeze([
          Object.freeze({ rgb: '82, 82, 91', weight: 0.95 }),
          Object.freeze({ rgb: '161, 161, 170', weight: 0.7 })
        ]),
        particles: Object.freeze(['82,82,91', '113,113,122', '161,161,170'])
      })
    }),
    Object.freeze({
      id: 'mint',
      alias: 'mint-neon',
      category: 'classic',
      nameKey: 'typingPredictionFx.palette.mint',
      swatch: 'linear-gradient(135deg, #A7F3D0 0%, #34D399 55%, #10B981 100%)',
      hexStops: Object.freeze(['#6EE7B7', '#34D399', '#10B981']),
      isMulti: false,
      dark: Object.freeze({
        core: '#ECFDF5',
        glow: 'rgba(52, 211, 153, 0.94)',
        haloRGB: '167, 243, 208',
        ghostRGB: '167, 243, 208',
        ghostGlow: '0 0 12px rgba(52, 211, 153, 0.28)',
        cones: Object.freeze([
          Object.freeze({ rgb: '52, 211, 153', weight: 1 }),
          Object.freeze({ rgb: '16, 185, 129', weight: 0.75 })
        ]),
        particles: Object.freeze(['236,253,245', '110,231,183', '52,211,153', '16,185,129'])
      }),
      light: Object.freeze({
        core: '#059669',
        glow: 'rgba(16, 185, 129, 0.52)',
        haloRGB: '16, 185, 129',
        ghostRGB: '5, 150, 105',
        ghostGlow: '0 0 8px rgba(16, 185, 129, 0.14)',
        cones: Object.freeze([
          Object.freeze({ rgb: '16, 185, 129', weight: 1 }),
          Object.freeze({ rgb: '52, 211, 153', weight: 0.7 })
        ]),
        particles: Object.freeze(['5,150,105', '16,185,129', '52,211,153'])
      })
    }),

    Object.freeze({
      id: 'claude',
      alias: 'claude-terracotta',
      aliases: Object.freeze(['claude-terracotta', 'cc']),
      category: 'vendor',
      nameKey: 'typingPredictionFx.palette.claude',
      swatch: 'linear-gradient(135deg, #FFF5EE 0%, #E8926F 45%, #D97757 100%)',
      hexStops: Object.freeze(['#FFF5EE', '#D97757', '#E8926F', '#C25E3E']),
      isMulti: false,
      dark: Object.freeze({
        core: '#FFF5EE',
        glow: 'rgba(217, 119, 87, 0.95)',
        haloRGB: '255, 226, 208',
        ghostRGB: '245, 200, 180',
        ghostGlow: '0 0 12px rgba(217, 119, 87, 0.30)',
        cones: Object.freeze([
          Object.freeze({ rgb: '217, 119, 87', weight: 1 }),
          Object.freeze({ rgb: '232, 146, 111', weight: 0.75 })
        ]),
        particles: Object.freeze(['255,245,238', '232,146,111', '217,119,87', '194,94,62'])
      }),
      light: Object.freeze({
        core: '#C25E3E',
        glow: 'rgba(217, 119, 87, 0.52)',
        haloRGB: '217, 119, 87',
        ghostRGB: '180, 83, 56',
        ghostGlow: '0 0 8px rgba(217, 119, 87, 0.15)',
        cones: Object.freeze([
          Object.freeze({ rgb: '217, 119, 87', weight: 1 }),
          Object.freeze({ rgb: '232, 146, 111', weight: 0.7 })
        ]),
        particles: Object.freeze(['194,94,62', '217,119,87', '232,146,111'])
      })
    }),
    Object.freeze({
      id: 'gpt',
      alias: 'gpt-pure-white',
      aliases: Object.freeze(['gpt-pure-white', 'codex']),
      category: 'vendor',
      nameKey: 'typingPredictionFx.palette.gpt',
      swatch: 'linear-gradient(135deg, #FFFFFF 0%, #F4F4F5 68%, #10A37F 100%)',
      hexStops: Object.freeze(['#FFFFFF', '#F4F4F5', '#E4E4E7', '#10A37F']),
      isMulti: false,
      dark: Object.freeze({
        core: '#FFFFFF',
        glow: 'rgba(255, 255, 255, 0.95)',
        haloRGB: '255, 255, 255',
        ghostRGB: '244, 244, 245',
        ghostGlow: '0 0 11px rgba(255, 255, 255, 0.24)',
        cones: Object.freeze([
          Object.freeze({ rgb: '244, 244, 245', weight: 1 }),
          Object.freeze({ rgb: '228, 228, 231', weight: 0.7 })
        ]),
        particles: Object.freeze(['255,255,255', '244,244,245', '228,228,231', '255,255,255', '16,163,127'])
      }),
      light: Object.freeze({
        core: '#27272A',
        glow: 'rgba(39, 39, 42, 0.42)',
        haloRGB: '63, 63, 70',
        ghostRGB: '63, 63, 70',
        ghostGlow: '0 0 7px rgba(16, 163, 127, 0.14)',
        cones: Object.freeze([
          Object.freeze({ rgb: '63, 63, 70', weight: 0.9 }),
          Object.freeze({ rgb: '16, 163, 127', weight: 0.35 })
        ]),
        particles: Object.freeze(['39,39,42', '82,82,91', '113,113,122', '16,163,127'])
      })
    }),
    Object.freeze({
      id: 'deepseek',
      alias: 'deepseek-blue',
      aliases: Object.freeze(['deepseek-blue', 'harness']),
      category: 'vendor',
      nameKey: 'typingPredictionFx.palette.deepseek',
      swatch: 'linear-gradient(135deg, #EFF6FF 0%, #4D6BFE 55%, #2563EB 100%)',
      hexStops: Object.freeze(['#EFF6FF', '#4D6BFE', '#2563EB', '#38BDF8']),
      isMulti: false,
      dark: Object.freeze({
        core: '#EFF6FF',
        glow: 'rgba(77, 107, 254, 0.96)',
        haloRGB: '191, 219, 254',
        ghostRGB: '165, 195, 255',
        ghostGlow: '0 0 12px rgba(77, 107, 254, 0.32)',
        cones: Object.freeze([
          Object.freeze({ rgb: '77, 107, 254', weight: 1 }),
          Object.freeze({ rgb: '56, 189, 248', weight: 0.65 })
        ]),
        particles: Object.freeze(['239,246,255', '77,107,254', '56,189,248', '37,99,235'])
      }),
      light: Object.freeze({
        core: '#2563EB',
        glow: 'rgba(77, 107, 254, 0.55)',
        haloRGB: '77, 107, 254',
        ghostRGB: '37, 99, 235',
        ghostGlow: '0 0 8px rgba(77, 107, 254, 0.15)',
        cones: Object.freeze([
          Object.freeze({ rgb: '77, 107, 254', weight: 1 }),
          Object.freeze({ rgb: '56, 189, 248', weight: 0.6 })
        ]),
        particles: Object.freeze(['37,99,235', '77,107,254', '56,189,248'])
      })
    }),

    Object.freeze({
      id: 'aurora',
      alias: 'aurora-cyan-violet',
      category: 'spectrum',
      nameKey: 'typingPredictionFx.palette.aurora',
      swatch: 'linear-gradient(135deg, #22D3EE 0%, #818CF8 52%, #C084FC 100%)',
      hexStops: Object.freeze(['#22D3EE', '#818CF8', '#C084FC']),
      isMulti: true,
      dark: Object.freeze({
        core: '#FFFFFF',
        glow: 'rgba(129, 140, 248, 0.94)',
        haloRGB: '215, 240, 255',
        ghostRGB: '206, 224, 255',
        ghostGlow: '0 0 12px rgba(129, 140, 248, 0.30)',
        slices: Object.freeze([
          Object.freeze({ rgb: '34, 211, 238', yOffset: -0.36, span: 0.52, alpha: 0.95 }),
          Object.freeze({ rgb: '129, 140, 248', yOffset: 0.00, span: 0.52, alpha: 0.95 }),
          Object.freeze({ rgb: '192, 132, 252', yOffset: 0.36, span: 0.52, alpha: 0.92 })
        ]),
        particles: Object.freeze(['34,211,238', '129,140,248', '192,132,252', '255,255,255'])
      }),
      light: Object.freeze({
        core: '#6366F1',
        glow: 'rgba(129, 140, 248, 0.55)',
        haloRGB: '129, 140, 248',
        ghostRGB: '99, 102, 241',
        ghostGlow: '0 0 8px rgba(129, 140, 248, 0.14)',
        slices: Object.freeze([
          Object.freeze({ rgb: '6, 182, 212', yOffset: -0.36, span: 0.52, alpha: 0.88 }),
          Object.freeze({ rgb: '99, 102, 241', yOffset: 0.00, span: 0.52, alpha: 0.90 }),
          Object.freeze({ rgb: '168, 85, 247', yOffset: 0.36, span: 0.52, alpha: 0.85 })
        ]),
        particles: Object.freeze(['6,182,212', '99,102,241', '168,85,247'])
      })
    }),
    Object.freeze({
      id: 'sunset',
      alias: 'sunset-molten-gold',
      category: 'spectrum',
      nameKey: 'typingPredictionFx.palette.sunset',
      swatch: 'linear-gradient(135deg, #FDE047 0%, #FB923C 50%, #F43F5E 100%)',
      hexStops: Object.freeze(['#FDE047', '#FB923C', '#F43F5E']),
      isMulti: true,
      dark: Object.freeze({
        core: '#FFFBEB',
        glow: 'rgba(251, 146, 60, 0.95)',
        haloRGB: '254, 240, 199',
        ghostRGB: '253, 210, 175',
        ghostGlow: '0 0 12px rgba(251, 146, 60, 0.30)',
        slices: Object.freeze([
          Object.freeze({ rgb: '253, 224, 71', yOffset: -0.35, span: 0.48, alpha: 0.88 }),
          Object.freeze({ rgb: '251, 146, 60', yOffset: 0.00, span: 0.54, alpha: 0.98 }),
          Object.freeze({ rgb: '244, 63, 94', yOffset: 0.36, span: 0.50, alpha: 0.90 })
        ]),
        particles: Object.freeze(['253,224,71', '251,146,60', '244,63,94', '255,255,255'])
      }),
      light: Object.freeze({
        core: '#EA580C',
        glow: 'rgba(251, 146, 60, 0.54)',
        haloRGB: '249, 115, 22',
        ghostRGB: '194, 65, 12',
        ghostGlow: '0 0 8px rgba(249, 115, 22, 0.14)',
        slices: Object.freeze([
          Object.freeze({ rgb: '234, 179, 8', yOffset: -0.35, span: 0.48, alpha: 0.78 }),
          Object.freeze({ rgb: '249, 115, 22', yOffset: 0.00, span: 0.54, alpha: 0.90 }),
          Object.freeze({ rgb: '225, 29, 72', yOffset: 0.36, span: 0.50, alpha: 0.82 })
        ]),
        particles: Object.freeze(['217,119,6', '234,88,12', '225,29,72'])
      })
    }),
    Object.freeze({
      id: 'gold',
      alias: 'iridescent-gold',
      category: 'spectrum',
      nameKey: 'typingPredictionFx.palette.gold',
      swatch: 'linear-gradient(135deg, #F5B7B1 0%, #FDE68A 38%, #D8B4FE 72%, #6EE7B7 100%)',
      hexStops: Object.freeze(['#F5B7B1', '#FDE68A', '#D8B4FE', '#6EE7B7']),
      isMulti: true,
      dark: Object.freeze({
        core: '#FFFDF7',
        glow: 'rgba(253, 230, 138, 0.92)',
        haloRGB: '255, 245, 220',
        ghostRGB: '248, 232, 212',
        ghostGlow: '0 0 12px rgba(253, 230, 138, 0.28)',
        slices: Object.freeze([
          Object.freeze({ rgb: '245, 183, 177', yOffset: -0.38, span: 0.44, alpha: 0.88 }),
          Object.freeze({ rgb: '253, 230, 138', yOffset: -0.10, span: 0.48, alpha: 0.95 }),
          Object.freeze({ rgb: '216, 180, 254', yOffset: 0.16, span: 0.44, alpha: 0.86 }),
          Object.freeze({ rgb: '110, 231, 183', yOffset: 0.38, span: 0.40, alpha: 0.80 })
        ]),
        particles: Object.freeze(['245,183,177', '253,230,138', '216,180,254', '110,231,183', '255,255,255'])
      }),
      light: Object.freeze({
        core: '#B45309',
        glow: 'rgba(217, 119, 6, 0.48)',
        haloRGB: '217, 119, 6',
        ghostRGB: '146, 94, 48',
        ghostGlow: '0 0 8px rgba(217, 119, 6, 0.14)',
        slices: Object.freeze([
          Object.freeze({ rgb: '225, 120, 115', yOffset: -0.38, span: 0.44, alpha: 0.80 }),
          Object.freeze({ rgb: '217, 155, 38', yOffset: -0.10, span: 0.48, alpha: 0.85 }),
          Object.freeze({ rgb: '168, 85, 247', yOffset: 0.16, span: 0.44, alpha: 0.72 }),
          Object.freeze({ rgb: '16, 185, 129', yOffset: 0.38, span: 0.40, alpha: 0.72 })
        ]),
        particles: Object.freeze(['225,120,115', '217,155,38', '168,85,247', '16,185,129'])
      })
    }),
    Object.freeze({
      id: 'cyber',
      alias: 'cyber-neon',
      category: 'spectrum',
      nameKey: 'typingPredictionFx.palette.cyber',
      swatch: 'linear-gradient(135deg, #FF3B9A 0%, #A855F7 52%, #38BDF8 100%)',
      hexStops: Object.freeze(['#FF3B9A', '#A855F7', '#38BDF8']),
      isMulti: true,
      dark: Object.freeze({
        core: '#FFFFFF',
        glow: 'rgba(255, 59, 154, 0.94)',
        haloRGB: '255, 200, 232',
        ghostRGB: '242, 204, 248',
        ghostGlow: '0 0 12px rgba(255, 59, 154, 0.30)',
        slices: Object.freeze([
          Object.freeze({ rgb: '255, 59, 154', yOffset: -0.36, span: 0.52, alpha: 0.96 }),
          Object.freeze({ rgb: '168, 85, 247', yOffset: 0.00, span: 0.52, alpha: 0.94 }),
          Object.freeze({ rgb: '56, 189, 248', yOffset: 0.36, span: 0.52, alpha: 0.94 })
        ]),
        particles: Object.freeze(['255,59,154', '168,85,247', '56,189,248', '255,255,255'])
      }),
      light: Object.freeze({
        core: '#DB2777',
        glow: 'rgba(219, 39, 119, 0.52)',
        haloRGB: '219, 39, 119',
        ghostRGB: '157, 23, 125',
        ghostGlow: '0 0 8px rgba(219, 39, 119, 0.14)',
        slices: Object.freeze([
          Object.freeze({ rgb: '219, 39, 119', yOffset: -0.36, span: 0.52, alpha: 0.88 }),
          Object.freeze({ rgb: '147, 51, 234', yOffset: 0.00, span: 0.52, alpha: 0.86 }),
          Object.freeze({ rgb: '2, 132, 199', yOffset: 0.36, span: 0.52, alpha: 0.86 })
        ]),
        particles: Object.freeze(['219,39,119', '147,51,234', '2,132,199'])
      })
    }),
    Object.freeze({
      id: 'sakura',
      alias: 'sakura-blush',
      category: 'spectrum',
      nameKey: 'typingPredictionFx.palette.sakura',
      swatch: 'linear-gradient(135deg, #F472B6 0%, #FDA4AF 52%, #FDE68A 100%)',
      hexStops: Object.freeze(['#F472B6', '#FDA4AF', '#FDE68A']),
      isMulti: true,
      dark: Object.freeze({
        core: '#FFF5F9',
        glow: 'rgba(244, 114, 182, 0.92)',
        haloRGB: '255, 224, 238',
        ghostRGB: '252, 214, 230',
        ghostGlow: '0 0 12px rgba(244, 114, 182, 0.28)',
        slices: Object.freeze([
          Object.freeze({ rgb: '244, 114, 182', yOffset: -0.34, span: 0.52, alpha: 0.95 }),
          Object.freeze({ rgb: '253, 164, 175', yOffset: 0.02, span: 0.52, alpha: 0.92 }),
          Object.freeze({ rgb: '253, 230, 138', yOffset: 0.36, span: 0.46, alpha: 0.84 })
        ]),
        particles: Object.freeze(['244,114,182', '253,164,175', '253,230,138', '255,255,255'])
      }),
      light: Object.freeze({
        core: '#EC4899',
        glow: 'rgba(236, 72, 153, 0.48)',
        haloRGB: '244, 114, 182',
        ghostRGB: '190, 24, 93',
        ghostGlow: '0 0 8px rgba(236, 72, 153, 0.14)',
        slices: Object.freeze([
          Object.freeze({ rgb: '236, 72, 153', yOffset: -0.34, span: 0.52, alpha: 0.85 }),
          Object.freeze({ rgb: '244, 63, 94', yOffset: 0.02, span: 0.48, alpha: 0.78 }),
          Object.freeze({ rgb: '217, 119, 6', yOffset: 0.36, span: 0.44, alpha: 0.72 })
        ]),
        particles: Object.freeze(['236,72,153', '244,63,94', '217,119,6'])
      })
    })
  ]);

  const VALID_PALETTE_IDS = Object.freeze(TYPING_PREDICTION_FX_PALETTES.map((p) => p.id));
  const PALETTE_BY_ID = new Map();
  const PALETTE_ALIAS_MAP = new Map();
  for (const pal of TYPING_PREDICTION_FX_PALETTES) {
    PALETTE_BY_ID.set(pal.id, pal);
    if (pal.alias) PALETTE_ALIAS_MAP.set(String(pal.alias).toLowerCase(), pal.id);
    if (Array.isArray(pal.aliases)) {
      for (const a of pal.aliases) {
        if (a) PALETTE_ALIAS_MAP.set(String(a).toLowerCase(), pal.id);
      }
    }
  }

  const TYPING_PREDICTION_FX_I18N = Object.freeze({
    'typingPredictionFx.group.title': Object.freeze({
      'zh-CN': '打字预测光效',
      'zh-TW': '打字預測光效',
      en: 'Typing Prediction Glow'
    }),
    'typingPredictionFx.enabled.title': Object.freeze({
      'zh-CN': '启用打字预测光效',
      'zh-TW': '啟用打字預測光效',
      en: 'Enable typing prediction glow'
    }),
    'typingPredictionFx.enabled.desc': Object.freeze({
      'zh-CN': '在聊天输入框光标处渲染体积探照光束、漂浮星尘与预测字渐隐增强，关闭后立即停帧并保留当前参数',
      'zh-TW': '在聊天輸入框游標處渲染體積探照光束、漂浮星塵與預測字漸隱增強，關閉後立即停幀並保留目前參數',
      en: 'Render volumetric searchlight cursor, stardust and inline prediction glow inside the composer; turning off pauses frames while keeping parameters'
    }),
    'typingPredictionFx.predictEnabled.title': Object.freeze({
      'zh-CN': '启用智能续写预测',
      'zh-TW': '啟用智慧續寫預測',
      en: 'Enable smart typing prediction'
    }),
    'typingPredictionFx.predictEnabled.desc': Object.freeze({
      'zh-CN': '打字停顿或聚焦空框时在光标处显示灰色续写与追问建议，按 Tab 无损采纳且可单独搭配光效开关',
      'zh-TW': '打字停頓或聚焦空框時在游標處顯示灰色續寫與追問建議，按 Tab 無損採納且可單獨搭配光效開關',
      en: 'Show inline gray completions while pausing or focusing an empty composer, accept losslessly with Tab, and combine freely with beam glow'
    }),
    'typingPredictionFx.predictBackend.title': Object.freeze({
      'zh-CN': '预测推理后端',
      'zh-TW': '預測推理後端',
      en: 'Prediction inference backend'
    }),
    'typingPredictionFx.predictBackend.desc': Object.freeze({
      'zh-CN': '选择实时续写与空框预测的推理通道，支持复用模型提供方、本地 Ollama 或纯本地零请求补全',
      'zh-TW': '選擇即時續寫與空框預測的推理通道，支援複用模型提供方、本機 Ollama 或純本機零請求補全',
      en: 'Choose the backend for inline completion and next-prompt prediction, including Model Providers, local Ollama or zero-request local mode'
    }),
    'typingPredictionFx.predictBackend.hostAccount': Object.freeze({
      'zh-CN': '当前主账号',
      'zh-TW': '目前主帳號',
      en: 'Host Account'
    }),
    'typingPredictionFx.predictBackend.externalModels': Object.freeze({
      'zh-CN': '模型提供方',
      'zh-TW': '模型提供方',
      en: 'Model Providers'
    }),
    'typingPredictionFx.predictBackend.customEndpoint': Object.freeze({
      'zh-CN': '自定义端点 / Ollama',
      'zh-TW': '自訂端點 / Ollama',
      en: 'Custom Endpoint / Ollama'
    }),
    'typingPredictionFx.predictBackend.localOnly': Object.freeze({
      'zh-CN': '仅本地补全',
      'zh-TW': '僅本機補全',
      en: 'Local Only · 0 Requests'
    }),
    'typingPredictionFx.predictExternalModel.title': Object.freeze({
      'zh-CN': '指定预测模型',
      'zh-TW': '指定預測模型',
      en: 'Prediction model'
    }),
    'typingPredictionFx.predictExternalModel.desc': Object.freeze({
      'zh-CN': '复用已录入的模型提供方轻量模型，无需开启全局槽位替换',
      'zh-TW': '複用已錄入的模型提供方輕量模型，無需開啟全域槽位替換',
      en: 'Reuse a lightweight model configured in Model Providers without enabling global slot replacement'
    }),
    'typingPredictionFx.predictExternalModel.auto': Object.freeze({
      'zh-CN': '自动优选轻量模型',
      'zh-TW': '自動優選輕量模型',
      en: 'Auto-pick lightweight model'
    }),
    'typingPredictionFx.predictExternalModel.emptyHint': Object.freeze({
      'zh-CN': '当前尚未配置可用模型提供方，可前往模型提供方页面添加',
      'zh-TW': '目前尚未設定可用模型提供方，可前往模型提供方頁面新增',
      en: 'No configured model providers found yet. Add one in Model Providers'
    }),
    'typingPredictionFx.predictExternalModel.openModelsBtn': Object.freeze({
      'zh-CN': '前往模型提供方',
      'zh-TW': '前往模型提供方',
      en: 'Open Model Providers'
    }),
    'typingPredictionFx.predictCustomEndpoint.title': Object.freeze({
      'zh-CN': '自定义端点与本地 Ollama',
      'zh-TW': '自訂端點與本機 Ollama',
      en: 'Custom endpoint and local Ollama'
    }),
    'typingPredictionFx.predictCustomEndpoint.desc': Object.freeze({
      'zh-CN': '填写 OpenAI Chat Completions 兼容地址与模型名，本机 Ollama 与 LM Studio 可留空 API Key 离线运行',
      'zh-TW': '填寫 OpenAI Chat Completions 相容位址與模型名稱，本機 Ollama 與 LM Studio 可留空 API Key 離線執行',
      en: 'Enter an OpenAI Chat Completions compatible URL and model ID; leave API Key empty for local Ollama or LM Studio'
    }),
    'typingPredictionFx.predictCustomEndpoint.baseUrlLabel': Object.freeze({
      'zh-CN': 'Base URL',
      'zh-TW': 'Base URL',
      en: 'Base URL'
    }),
    'typingPredictionFx.predictCustomEndpoint.modelLabel': Object.freeze({
      'zh-CN': 'Model ID',
      'zh-TW': 'Model ID',
      en: 'Model ID'
    }),
    'typingPredictionFx.predictCustomEndpoint.apiKeyLabel': Object.freeze({
      'zh-CN': 'API Key',
      'zh-TW': 'API Key',
      en: 'API Key'
    }),
    'typingPredictionFx.predictCustomEndpoint.apiKeyPlaceholder': Object.freeze({
      'zh-CN': '本地 Ollama / LM Studio 可留空',
      'zh-TW': '本機 Ollama / LM Studio 可留空',
      en: 'Optional for local Ollama / LM Studio'
    }),
    'typingPredictionFx.generation.title': Object.freeze({ 'zh-CN': '高级预测参数', 'zh-TW': '進階預測參數', en: 'Advanced prediction settings' }),
    'typingPredictionFx.generation.effort': Object.freeze({ 'zh-CN': '推理强度', 'zh-TW': '推理強度', en: 'Reasoning effort' }),
    'typingPredictionFx.generation.default': Object.freeze({ 'zh-CN': '模型默认', 'zh-TW': '模型預設值', en: 'Model default' }),
    'typingPredictionFx.generation.next': Object.freeze({ 'zh-CN': '下一句预测 Token 上限', 'zh-TW': '下一句預測 Token 上限', en: 'Next message token limit' }),
    'typingPredictionFx.generation.inline': Object.freeze({ 'zh-CN': '实时补全 Token 上限', 'zh-TW': '即時補全 Token 上限', en: 'Inline completion token limit' }),
    'typingPredictionFx.generation.truncated': Object.freeze({ 'zh-CN': '模型在生成建议前已达到输出上限。请提高对应的 Token 上限或降低推理强度。', 'zh-TW': '模型已達輸出上限，未產生建議。請提高對應的 Token 上限或降低推理強度。', en: 'The model reached the output limit before producing a suggestion. Raise the token limit or lower the reasoning effort.' }),
    'typingPredictionFx.predictStrictIsolation.title': Object.freeze({
      'zh-CN': '严格隔离主账号',
      'zh-TW': '嚴格隔離主帳號',
      en: 'Strict host account isolation'
    }),
    'typingPredictionFx.predictStrictIsolation.desc': Object.freeze({
      'zh-CN': '外部接口超时或失败时直接静默弃权，禁止回退调用 CloudCode 或主账号模型，零风控零主号额度消耗',
      'zh-TW': '外部介面逾時或失敗時直接靜默棄權，禁止回退呼叫 CloudCode 或主帳號模型，零風控零主號額度消耗',
      en: 'Abstain silently if the external endpoint fails or times out without ever falling back to CloudCode or your host account'
    }),
    'typingPredictionFx.triggerMode.title': Object.freeze({
      'zh-CN': '光束触发模式',
      'zh-TW': '光束觸發模式',
      en: 'Beam trigger mode'
    }),
    'typingPredictionFx.triggerMode.desc': Object.freeze({
      'zh-CN': '控制光束在聚焦输入时常显或仅在出现原生预测字时点亮',
      'zh-TW': '控制光束在聚焦輸入時常顯或僅於出現原生預測字時點亮',
      en: 'Choose whether the beam lights up on focus or only when native inline predictions appear'
    }),
    'typingPredictionFx.triggerMode.alwaysFocus': Object.freeze({
      'zh-CN': '打字即亮',
      'zh-TW': '打字即亮',
      en: 'On Typing'
    }),
    'typingPredictionFx.triggerMode.predictionOnly': Object.freeze({
      'zh-CN': '仅预测字时亮',
      'zh-TW': '僅預測字時亮',
      en: 'Prediction Only'
    }),
    'typingPredictionFx.palette.title': Object.freeze({
      'zh-CN': '光束色板',
      'zh-TW': '光束色板',
      en: 'Beam palette'
    }),
    'typingPredictionFx.palette.desc': Object.freeze({
      'zh-CN': '12 套精选光束与星尘配色，自动适配深浅双主题并即时生效',
      'zh-TW': '12 套精選光束與星塵配色，自動適配深淺雙主題並即時生效',
      en: '12 curated beam and stardust palettes adapted for dark and light themes in real time'
    }),
    'typingPredictionFx.paletteCat.classic': Object.freeze({
      'zh-CN': '经典',
      'zh-TW': '經典',
      en: 'Classic'
    }),
    'typingPredictionFx.paletteCat.vendor': Object.freeze({
      'zh-CN': '智能体与工具',
      'zh-TW': '智慧體與工具',
      en: 'Tools & Harnesses'
    }),
    'typingPredictionFx.paletteCat.spectrum': Object.freeze({
      'zh-CN': '组合光谱',
      'zh-TW': '組合光譜',
      en: 'Spectrum'
    }),
    'typingPredictionFx.palette.starlight': Object.freeze({
      'zh-CN': '星雾蓝白',
      'zh-TW': '星霧藍白',
      en: 'Starlight Blue'
    }),
    'typingPredictionFx.palette.google': Object.freeze({
      'zh-CN': 'Google',
      'zh-TW': 'Google',
      en: 'Google'
    }),
    'typingPredictionFx.palette.silver': Object.freeze({
      'zh-CN': '极简银白',
      'zh-TW': '極簡銀白',
      en: 'Minimal Silver'
    }),
    'typingPredictionFx.palette.mint': Object.freeze({
      'zh-CN': '薄荷霓虹',
      'zh-TW': '薄荷霓虹',
      en: 'Mint Neon'
    }),
    'typingPredictionFx.palette.claude': Object.freeze({
      'zh-CN': 'CC',
      'zh-TW': 'CC',
      en: 'CC'
    }),
    'typingPredictionFx.palette.gpt': Object.freeze({
      'zh-CN': 'Codex',
      'zh-TW': 'Codex',
      en: 'Codex'
    }),
    'typingPredictionFx.palette.deepseek': Object.freeze({
      'zh-CN': 'Harness',
      'zh-TW': 'Harness',
      en: 'Harness'
    }),
    'typingPredictionFx.palette.aurora': Object.freeze({
      'zh-CN': '极光青紫',
      'zh-TW': '極光青紫',
      en: 'Aurora Cyan Violet'
    }),
    'typingPredictionFx.palette.sunset': Object.freeze({
      'zh-CN': '日落熔金',
      'zh-TW': '日落熔金',
      en: 'Sunset Molten Gold'
    }),
    'typingPredictionFx.palette.gold': Object.freeze({
      'zh-CN': '流光彩金',
      'zh-TW': '流光彩金',
      en: 'Iridescent Gold'
    }),
    'typingPredictionFx.palette.cyber': Object.freeze({
      'zh-CN': '赛博霓虹',
      'zh-TW': '賽博霓虹',
      en: 'Cyber Neon'
    }),
    'typingPredictionFx.palette.sakura': Object.freeze({
      'zh-CN': '樱落微粉',
      'zh-TW': '櫻落微粉',
      en: 'Sakura Blush'
    }),
    'typingPredictionFx.advanced.title': Object.freeze({
      'zh-CN': '高级光学参数',
      'zh-TW': '進階光學參數',
      en: 'Advanced optical parameters'
    }),
    'typingPredictionFx.advanced.desc': Object.freeze({
      'zh-CN': '展开调节光束射程、光锥扩散、光束亮度、星尘密度、预测字不透明度与采纳扫光',
      'zh-TW': '展開調節光束射程、光錐擴散、光束亮度、星塵密度、預測字不透明度與採納掃光',
      en: 'Expand to tune beam range, spread, brightness, stardust density, prediction opacity and accept sweep'
    }),
    'typingPredictionFx.advanced.expand': Object.freeze({
      'zh-CN': '展开参数',
      'zh-TW': '展開參數',
      en: 'Expand'
    }),
    'typingPredictionFx.advanced.collapse': Object.freeze({
      'zh-CN': '收起参数',
      'zh-TW': '收起參數',
      en: 'Collapse'
    }),
    'typingPredictionFx.beamRange.title': Object.freeze({
      'zh-CN': '光束射程',
      'zh-TW': '光束射程',
      en: 'Beam range'
    }),
    'typingPredictionFx.beamRange.desc': Object.freeze({
      'zh-CN': '探照光束从光标向右投射的距离，范围 100 至 420 像素',
      'zh-TW': '探照光束從游標向右投射的距離，範圍 100 至 420 像素',
      en: 'Forward projection reach of the searchlight beam from 100 to 420 px'
    }),
    'typingPredictionFx.beamSpread.title': Object.freeze({
      'zh-CN': '光锥扩散',
      'zh-TW': '光錐擴散',
      en: 'Beam spread'
    }),
    'typingPredictionFx.beamSpread.desc': Object.freeze({
      'zh-CN': '光锥垂直展开角度倍率，范围 0.50 至 2.00 倍',
      'zh-TW': '光錐垂直展開角度倍率，範圍 0.50 至 2.00 倍',
      en: 'Vertical cone spread multiplier from 0.50x to 2.00x'
    }),
    'typingPredictionFx.beamAlpha.title': Object.freeze({
      'zh-CN': '光束亮度',
      'zh-TW': '光束亮度',
      en: 'Beam brightness'
    }),
    'typingPredictionFx.beamAlpha.desc': Object.freeze({
      'zh-CN': '控制光束与光标光晕强度，范围 0.15 至 1.00',
      'zh-TW': '控制光束與游標光暈強度，範圍 0.15 至 1.00',
      en: 'Control overall searchlight and cursor halo luminance from 0.15 to 1.00'
    }),
    'typingPredictionFx.particleDensity.title': Object.freeze({
      'zh-CN': '星尘密度',
      'zh-TW': '星塵密度',
      en: 'Stardust density'
    }),
    'typingPredictionFx.particleDensity.desc': Object.freeze({
      'zh-CN': '光锥内漂浮微粒数量倍率，设为 0 关闭星尘，范围 0.00 至 2.00 倍',
      'zh-TW': '光錐內漂浮微粒數量倍率，設為 0 關閉星塵，範圍 0.00 至 2.00 倍',
      en: 'Multiplier for floating stardust particles inside the cone from 0.00x to 2.00x'
    }),
    'typingPredictionFx.ghostOpacity.title': Object.freeze({
      'zh-CN': '预测字不透明度',
      'zh-TW': '預測字不透明度',
      en: 'Prediction opacity'
    }),
    'typingPredictionFx.ghostOpacity.desc': Object.freeze({
      'zh-CN': '原生预测字在光束近场的最高显影不透明度，范围 0.35 至 0.95',
      'zh-TW': '原生預測字在光束近場的最高顯影不透明度，範圍 0.35 至 0.95',
      en: 'Peak visibility opacity of native inline predictions near the cursor from 0.35 to 0.95'
    }),
    'typingPredictionFx.acceptSweep.title': Object.freeze({
      'zh-CN': '采纳扫光动效',
      'zh-TW': '採納掃光動效',
      en: 'Accept crystallization sweep'
    }),
    'typingPredictionFx.acceptSweep.desc': Object.freeze({
      'zh-CN': '按下 Tab 或右方向键采纳真实预测字时触发从左到右的一次性晶化扫光',
      'zh-TW': '按下 Tab 或右方向鍵採納真實預測字時觸發由左至右的一次性晶化掃光',
      en: 'Trigger a one-shot left-to-right light sweep when accepting a native prediction with Tab or Right Arrow'
    }),
    'typingPredictionFx.reset.title': Object.freeze({
      'zh-CN': '恢复默认参数',
      'zh-TW': '恢復預設參數',
      en: 'Reset defaults'
    }),
    'typingPredictionFx.reset.desc': Object.freeze({
      'zh-CN': '仅将打字预测光效各项参数恢复为初始默认值，不影响其他设置',
      'zh-TW': '僅將打字預測光效各項參數恢復為初始預設值，不影響其他設定',
      en: 'Restore only typing prediction glow parameters to defaults without changing other settings'
    }),
    'typingPredictionFx.reset.btn': Object.freeze({
      'zh-CN': '恢复默认参数',
      'zh-TW': '恢復預設參數',
      en: 'Reset to Defaults'
    }),
    'typingPredictionFx.reset.done': Object.freeze({
      'zh-CN': '已恢复打字预测光效默认参数',
      'zh-TW': '已恢復打字預測光效預設參數',
      en: 'Typing prediction glow defaults restored'
    }),
    'typingPredictionFx.params.title': Object.freeze({
      'zh-CN': '光效与色板参数',
      'zh-TW': '光效與色板參數',
      en: 'Glow and palette parameters'
    }),
    'typingPredictionFx.params.desc': Object.freeze({
      'zh-CN': '两个总开关均关闭时自动收起详细参数，开启任一开关后立即展开',
      'zh-TW': '兩個總開關均關閉時自動收起詳細參數，開啟任一開關後立即展開',
      en: 'Collapsed while both switches are off, expands automatically once enabled'
    }),
    'typingPredictionFx.params.expand': Object.freeze({
      'zh-CN': '展开光效参数预览',
      'zh-TW': '展開光效參數預覽',
      en: 'Preview Glow Parameters'
    }),
    'typingPredictionFx.params.collapse': Object.freeze({
      'zh-CN': '收起光效参数预览',
      'zh-TW': '收起光效參數預覽',
      en: 'Hide Glow Parameters'
    }),
    'typingPredictionFx.preview.title': Object.freeze({
      'zh-CN': '实时效果预览',
      'zh-TW': '即時效果預覽',
      en: 'Live Optical Preview'
    }),
    'typingPredictionFx.preview.themeAuto': Object.freeze({
      'zh-CN': '跟随主题',
      'zh-TW': '跟隨主題',
      en: 'Auto Theme'
    }),
    'typingPredictionFx.preview.themeDark': Object.freeze({
      'zh-CN': '深色',
      'zh-TW': '深色',
      en: 'Dark'
    }),
    'typingPredictionFx.preview.themeLight': Object.freeze({
      'zh-CN': '浅色',
      'zh-TW': '淺色',
      en: 'Light'
    }),
    'typingPredictionFx.preview.demoTyped': Object.freeze({
      'zh-CN': '请帮我总结本轮',
      'zh-TW': '請幫我總結本輪',
      en: 'Summarize this turn'
    }),
    'typingPredictionFx.preview.demoGhost': Object.freeze({
      'zh-CN': '上下文占用趋势并给出优化建议',
      'zh-TW': '上下文佔用趨勢並給出優化建議',
      en: ' context usage and suggest optimizations'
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

  function resolvePaletteId(rawPalette) {
    if (typeof rawPalette !== 'string') return TYPING_PREDICTION_FX_DEFAULTS.palette;
    const key = rawPalette.trim().toLowerCase();
    if (PALETTE_BY_ID.has(key)) return key;
    if (PALETTE_ALIAS_MAP.has(key)) return PALETTE_ALIAS_MAP.get(key);
    return TYPING_PREDICTION_FX_DEFAULTS.palette;
  }

  function resolveTypingPredictionPalette(paletteId) {
    return PALETTE_BY_ID.get(resolvePaletteId(paletteId)) || TYPING_PREDICTION_FX_PALETTES[0];
  }

  function normalizeTypingPredictionFxConfig(raw) {
    const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const enabled = typeof src.enabled === 'boolean' ? src.enabled : TYPING_PREDICTION_FX_DEFAULTS.enabled;
    const predictEnabled = typeof src.predictEnabled === 'boolean' ? src.predictEnabled : TYPING_PREDICTION_FX_DEFAULTS.predictEnabled;
    const triggerMode = VALID_TRIGGER_MODES.includes(src.triggerMode)
      ? src.triggerMode
      : TYPING_PREDICTION_FX_DEFAULTS.triggerMode;
    const palette = resolvePaletteId(src.palette);
    const beamRange = clampNum(
      src.beamRange,
      TYPING_PREDICTION_FX_BOUNDS.beamRange.min,
      TYPING_PREDICTION_FX_BOUNDS.beamRange.max,
      TYPING_PREDICTION_FX_DEFAULTS.beamRange,
      0
    );
    const beamSpread = clampNum(
      src.beamSpread,
      TYPING_PREDICTION_FX_BOUNDS.beamSpread.min,
      TYPING_PREDICTION_FX_BOUNDS.beamSpread.max,
      TYPING_PREDICTION_FX_DEFAULTS.beamSpread,
      2
    );
    const beamAlpha = clampNum(
      src.beamAlpha,
      TYPING_PREDICTION_FX_BOUNDS.beamAlpha.min,
      TYPING_PREDICTION_FX_BOUNDS.beamAlpha.max,
      TYPING_PREDICTION_FX_DEFAULTS.beamAlpha,
      2
    );
    const particleDensity = clampNum(
      src.particleDensity,
      TYPING_PREDICTION_FX_BOUNDS.particleDensity.min,
      TYPING_PREDICTION_FX_BOUNDS.particleDensity.max,
      TYPING_PREDICTION_FX_DEFAULTS.particleDensity,
      2
    );
    const ghostOpacity = clampNum(
      src.ghostOpacity,
      TYPING_PREDICTION_FX_BOUNDS.ghostOpacity.min,
      TYPING_PREDICTION_FX_BOUNDS.ghostOpacity.max,
      TYPING_PREDICTION_FX_DEFAULTS.ghostOpacity,
      2
    );
    const acceptSweep = typeof src.acceptSweep === 'boolean'
      ? src.acceptSweep
      : TYPING_PREDICTION_FX_DEFAULTS.acceptSweep;
    const rawBackend = typeof src.predictBackend === 'string' ? src.predictBackend.trim() : '';
    const predictBackend = VALID_PREDICT_BACKENDS.includes(rawBackend)
      ? rawBackend
      : TYPING_PREDICTION_FX_DEFAULTS.predictBackend;
    const rawExtModel = typeof src.predictExternalModel === 'string'
      ? src.predictExternalModel.trim().slice(0, 200)
      : '';
    const predictExternalModel = rawExtModel || TYPING_PREDICTION_FX_DEFAULTS.predictExternalModel;
    const predictCustomBaseUrl = typeof src.predictCustomBaseUrl === 'string'
      ? src.predictCustomBaseUrl.trim().replace(/\/+$/, '').slice(0, 512)
      : '';
    const predictCustomModel = typeof src.predictCustomModel === 'string'
      ? src.predictCustomModel.trim().slice(0, 160)
      : '';
    const predictCustomApiKey = typeof src.predictCustomApiKey === 'string'
      ? src.predictCustomApiKey.trim().slice(0, 512)
      : '';
    const limit = (value, fallback) =>
      Number.isInteger(value) && value > 0 && value <= 4096 ? value : fallback;
    const predictStrictIsolation = typeof src.predictStrictIsolation === 'boolean'
      ? src.predictStrictIsolation
      : TYPING_PREDICTION_FX_DEFAULTS.predictStrictIsolation;

    return {
      enabled,
      predictEnabled,
      triggerMode,
      palette,
      beamRange,
      beamSpread,
      beamAlpha,
      particleDensity,
      ghostOpacity,
      acceptSweep,
      predictBackend,
      predictExternalModel,
      predictCustomBaseUrl,
      predictCustomModel,
      predictCustomApiKey,
      predictMaxTokens: limit(src.predictMaxTokens, 96),
      predictInlineMaxTokens: limit(src.predictInlineMaxTokens, 64),
      predictReasoningEffort: PREDICTION_EFFORTS.includes(src.predictReasoningEffort) ? src.predictReasoningEffort : '',
      predictStrictIsolation
    };
  }

  function stripTypingPredictionFxSecrets(cfg) {
    const norm = normalizeTypingPredictionFxConfig(cfg);
    const copy = { ...norm };
    delete copy.predictCustomApiKey;
    return copy;
  }

  function createDefaultTypingPredictionFxConfig() {
    return normalizeTypingPredictionFxConfig(TYPING_PREDICTION_FX_DEFAULTS);
  }

  function resolveText(key, lang, tFn) {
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
        const hit = tFn(key);
        if (hit && hit !== key) return String(hit);
      } catch { }
    }
    const entry = TYPING_PREDICTION_FX_I18N[key];
    if (!entry) return key;
    if (norm === 'zh-CN' || norm === 'zh-TW' || norm === 'en') {
      return entry[norm] || entry.en || entry['zh-CN'] || key;
    }
    if (g && typeof g.__AG_TR__ === 'function') {
      return g.__AG_TR__(norm, entry['zh-CN'], entry['zh-TW'], entry.en);
    }
    return entry.en || entry['zh-CN'] || key;
  }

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

  function buildRuntimeStylesText() {
    const pad = TYPING_PREDICTION_FX_CANVAS_PAD;
    return `
      .ag-tfx-host-relative {
        position: relative !important;
      }
      .ag-typing-fx-layer[data-ag-typing-fx="layer"] {
        position: absolute;
        left: 0;
        top: 0;
        width: 0;
        height: 0;
        pointer-events: none !important;
        user-select: none !important;
        z-index: 44;
        overflow: visible;
        contain: layout style;
      }
      .ag-typing-fx-canvas[data-ag-typing-fx="canvas"] {
        position: absolute;
        left: -${pad}px;
        top: -${pad}px;
        width: calc(100% + ${pad * 2}px);
        height: calc(100% + ${pad * 2}px);
        display: block;
        pointer-events: none !important;
      }
      @keyframes ag-tfx-ghost-micro-in {
        from {
          opacity: 0;
          transform: translate3d(1.5px, 0px, 0px);
        }
        to {
          opacity: var(--ag-tfx-ghost-opacity, 0.78);
          transform: translate3d(0px, 0px, 0px);
        }
      }
      .ag-typing-fx-ghost-overlay[data-ag-typing-fx="ghost-overlay"] {
        position: absolute;
        left: 0;
        top: 0;
        width: 100%;
        box-sizing: border-box;
        pointer-events: none !important;
        user-select: none !important;
        overflow: hidden;
        white-space: pre-wrap;
        word-break: break-word;
        overflow-wrap: anywhere;
        background: transparent !important;
        border: none !important;
        box-shadow: none !important;
        color: var(--ag-tfx-inline-ghost-color, rgba(164, 170, 182, 0.84));
        will-change: transform, opacity;
        backface-visibility: hidden;
        transform: translate3d(0px, 0px, 0px);
        opacity: var(--ag-tfx-ghost-opacity, 0.78);
        animation: ag-tfx-ghost-micro-in 125ms cubic-bezier(0.22, 1, 0.36, 1) both;
        transition: opacity 125ms cubic-bezier(0.22, 1, 0.36, 1), transform 125ms cubic-bezier(0.22, 1, 0.36, 1);
        z-index: 2;
      }
      .ag-typing-fx-ghost-overlay[data-ag-tfx-instant-hide="true"] {
        opacity: 0 !important;
        transform: translate3d(0px, 0px, 0px) !important;
        animation: none !important;
        transition: none !important;
      }
      .ag-typing-fx-ghost-overlay[hidden] {
        display: none !important;
      }
      .ag-typing-fx-ghost-text[data-ag-typing-fx="ghost-text"] {
        display: inline;
        font: inherit;
        line-height: inherit;
        letter-spacing: inherit;
        color: inherit;
        background: transparent !important;
      }
      .ag-typing-fx-ghost-tab[data-ag-typing-fx="ghost-tab"] {
        display: inline-flex;
        align-items: center;
        margin-left: 6px;
        padding: 0 5px;
        border-radius: 4px;
        border: 1px solid currentColor;
        font-size: 0.72em;
        line-height: 1.35;
        vertical-align: 1px;
        opacity: 0.64;
        white-space: nowrap;
        text-indent: 0 !important;
      }
      .ag-typing-fx-ghost-tab[hidden] {
        display: none !important;
      }
      .ag-tfx-has-followup > p.pointer-events-none.absolute,
      .ag-tfx-has-followup [class*="placeholder" i]:not([data-ag-typing-fx]),
      .ag-tfx-has-followup [data-placeholder]:not([data-ag-typing-fx])::before {
        opacity: 0 !important;
        visibility: hidden !important;
      }
      [data-ag-typing-fx-ghost="true"] {
        background: transparent !important;
        border: none !important;
        box-shadow: none !important;
        opacity: var(--ag-tfx-ghost-opacity, 0.78) !important;
        text-shadow: var(--ag-tfx-ghost-glow, none);
        -webkit-mask-image: linear-gradient(
          to right,
          rgba(0, 0, 0, 1) 0px,
          rgba(0, 0, 0, 1) calc(var(--ag-tfx-cx, 8px) + var(--ag-tfx-beam-len, 250px) * 0.22),
          rgba(0, 0, 0, 0.76) calc(var(--ag-tfx-cx, 8px) + var(--ag-tfx-beam-len, 250px) * 0.56),
          rgba(0, 0, 0, 0.42) calc(var(--ag-tfx-cx, 8px) + var(--ag-tfx-beam-len, 250px) * 0.94),
          rgba(0, 0, 0, 0.28) 100%
        );
        mask-image: linear-gradient(
          to right,
          rgba(0, 0, 0, 1) 0px,
          rgba(0, 0, 0, 1) calc(var(--ag-tfx-cx, 8px) + var(--ag-tfx-beam-len, 250px) * 0.22),
          rgba(0, 0, 0, 0.76) calc(var(--ag-tfx-cx, 8px) + var(--ag-tfx-beam-len, 250px) * 0.56),
          rgba(0, 0, 0, 0.42) calc(var(--ag-tfx-cx, 8px) + var(--ag-tfx-beam-len, 250px) * 0.94),
          rgba(0, 0, 0, 0.28) 100%
        );
        transition: opacity 130ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      @media (prefers-reduced-motion: reduce) {
        .ag-typing-fx-ghost-overlay[data-ag-typing-fx="ghost-overlay"] {
          animation: none !important;
          transition: none !important;
          transform: none !important;
        }
        [data-ag-typing-fx-ghost="true"] {
          -webkit-mask-image: none !important;
          mask-image: none !important;
          transition: none !important;
        }
      }
    `;
  }

  function ensureRuntimeStyleTag(doc) {
    if (!doc || typeof doc.createElement !== 'function') return null;
    let tag = typeof doc.getElementById === 'function' ? doc.getElementById(TYPING_PREDICTION_FX_STYLE_TAG_ID) : null;
    if (tag) return tag;
    tag = doc.createElement('style');
    tag.id = TYPING_PREDICTION_FX_STYLE_TAG_ID;
    tag.setAttribute?.('data-ag-typing-fx', 'styles');
    tag.textContent = buildRuntimeStylesText();
    const head = doc.head || doc.documentElement || doc.body;
    head?.appendChild?.(tag);
    return tag;
  }

  function detectIsLightTheme(doc, win) {
    try {
      const htmlEl = doc?.documentElement;
      const bodyEl = doc?.body;
      if (win && typeof win.getComputedStyle === 'function' && bodyEl) {
        const bg = String(win.getComputedStyle(bodyEl).backgroundColor || '');
        const m = bg.match(/rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*([\d.]+))?/i);
        if (m) {
          const alpha = m[4] === undefined ? 1 : Number(m[4]);
          if (Number.isFinite(alpha) && alpha > 0.1) {
            const lum = (Number(m[1]) * 0.299 + Number(m[2]) * 0.587 + Number(m[3]) * 0.114);
            return lum > 140;
          }
        }
      }
      const htmlTheme = String(htmlEl?.getAttribute?.('data-theme') || '').toLowerCase();
      if (htmlTheme === 'light') return true;
      if (htmlTheme === 'dark') return false;
      const cls = `${htmlEl?.className || ''} ${bodyEl?.className || ''}`.toLowerCase();
      if (/\b(ag-dynbg-light|light|light-theme|theme-light|vscode-light)\b/.test(cls)) return true;
      if (/\b(dark|dark-theme|theme-dark|vscode-dark)\b/.test(cls)) return false;
      if (win && typeof win.matchMedia === 'function') {
        return Boolean(win.matchMedia('(prefers-color-scheme: light)')?.matches);
      }
    } catch { }
    return false;
  }

  function detectReducedMotion(win) {
    try {
      if (win && typeof win.matchMedia === 'function') {
        return Boolean(win.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
      }
    } catch { }
    return false;
  }

  function parseCssPx(val, fallback) {
    const n = parseFloat(val);
    return Number.isFinite(n) ? n : fallback;
  }

  const TFX_TOOL_CARD_TESTID_RE = /(?:ask|question|elicitation|approval|permission|tool-call)/i;
  const TFX_TOOL_CARD_ACTION_BTN_RE = /^(?:\u8df3\u8fc7|\u7ee7\u7eed|\u63d0\u4ea4|\u53d6\u6d88|Skip|Continue|Submit|Dismiss|Cancel|Next|Back|Previous)(?:\s*[↵↩⏎→←])?$/i;
  const TFX_MAIN_COMPOSER_CHROME_RE = /\b(?:Orchestrator|Gemini|Claude|GPT|Planning|Fast|Auto)\b/i;

  function hasMainComposerToolbarChrome(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return false;
    try {
      const btns = Array.from(container.querySelectorAll('button') || []);
      let modelHits = 0;
      for (const b of btns) {
        const tid = String(b.getAttribute?.('data-testid') || '').trim().toLowerCase();
        const aria = String(b.getAttribute?.('aria-label') || '').trim();
        if (
          tid === 'send-button'
          || tid.includes('model')
          || tid.includes('mode-selector')
          || /send|\u53d1\u9001|\u767c\u9001/i.test(aria)
        ) {
          return true;
        }
        const txt = String(b.textContent || '').trim();
        if (txt && TFX_MAIN_COMPOSER_CHROME_RE.test(txt)) {
          modelHits += 1;
          if (modelHits >= 2) return true;
        }
      }
    } catch { }
    return false;
  }

  function isInlineConversationToolCardInput(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      const ownerDoc = node.ownerDocument || (typeof document !== 'undefined' ? document : null);
      let scan = node;
      let depth = 0;
      while (scan && scan.nodeType === 1 && depth < 14) {
        const tid = String(scan.getAttribute?.('data-testid') || '').trim().toLowerCase();
        if (tid === 'conversation-view' || scan === ownerDoc?.body || scan === ownerDoc?.documentElement) break;
        if (
          tid === 'agent-response'
          || tid === 'assistant-message'
          || tid === 'user-message'
          || tid === 'user-input-step'
          || (tid && tid !== 'side-question-tab-conversation' && TFX_TOOL_CARD_TESTID_RE.test(tid))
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
      while (cur && cur.nodeType === 1 && hops < 8) {
        if (cur === ownerDoc?.body || cur === ownerDoc?.documentElement) break;
        const curTid = String(cur.getAttribute?.('data-testid') || '').trim().toLowerCase();
        if (curTid === 'conversation-view' || curTid === 'autoscroll-viewport' || curTid === 'side-question-tab-conversation') break;
        if (!hasMainComposerToolbarChrome(cur) && typeof cur.querySelectorAll === 'function') {
          const choiceInputs = cur.querySelectorAll('[role="radio"], [role="checkbox"], input[type="radio"], input[type="checkbox"]');
          if (choiceInputs && choiceInputs.length >= 2) return true;
          const btns = Array.from(cur.querySelectorAll('button') || []);
          const hasQaActionBtn = btns.some(b => TFX_TOOL_CARD_ACTION_BTN_RE.test(String(b.textContent || '').replace(/\s+/g, ' ').trim()));
          if (hasQaActionBtn) {
            if (choiceInputs && choiceInputs.length >= 1) return true;
            if (cur.querySelector?.('[role="radiogroup"], [role="option"], [data-option-index]')) return true;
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
  }

  const rectReadCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  const FRAME_READ_EPOCH_WINDOW_MS = 8;
  let frameReadEpoch = 1;
  let frameBucketTimeMs = -Infinity;
  let frameBucketWin = null;
  const frameGeometryStats = {
    domRectReads: 0,
    domRectCacheHits: 0,
    mirrorInvalidations: 0,
    epochAdvances: 0
  };

  function resolveFrameClockMs(win) {
    if (win?.performance && typeof win.performance.now === 'function') {
      return win.performance.now();
    }
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function bumpFrameReadEpoch(win = null) {
    frameReadEpoch += 1;
    frameGeometryStats.epochAdvances += 1;
    if (win) {
      frameBucketWin = win;
      frameBucketTimeMs = resolveFrameClockMs(win);
    } else {
      frameBucketTimeMs = -Infinity;
    }
    return frameReadEpoch;
  }

  function resolveCurrentFrameReadEpoch(win) {
    const now = resolveFrameClockMs(win);
    if (win !== frameBucketWin || !Number.isFinite(frameBucketTimeMs) || Math.abs(now - frameBucketTimeMs) >= FRAME_READ_EPOCH_WINDOW_MS) {
      frameReadEpoch += 1;
      frameGeometryStats.epochAdvances += 1;
      frameBucketWin = win;
      frameBucketTimeMs = now;
    }
    return frameReadEpoch;
  }

  function getCachedBoundingClientRect(node, win = null) {
    if (!node || typeof node.getBoundingClientRect !== 'function') return null;
    const epoch = resolveCurrentFrameReadEpoch(win);
    if (rectReadCache && typeof node === 'object') {
      const cached = rectReadCache.get(node);
      if (cached && cached.epoch === epoch) {
        frameGeometryStats.domRectCacheHits += 1;
        return cached.rect;
      }
    }
    frameGeometryStats.domRectReads += 1;
    const rect = node.getBoundingClientRect();
    if (rectReadCache && typeof node === 'object' && rect) {
      rectReadCache.set(node, { epoch, rect });
    }
    return rect;
  }

  function invalidateCachedRect(node) {
    if (rectReadCache && node && typeof node === 'object') {
      rectReadCache.delete(node);
    }
  }

  function invalidateMirrorRectCache(mirrorState) {
    if (!mirrorState) return;
    frameGeometryStats.mirrorInvalidations += 1;
    invalidateCachedRect(mirrorState.mirrorEl);
    invalidateCachedRect(mirrorState.anchorEl);
  }

  function getFrameGeometryStatsForTest() {
    return {
      frameReadEpoch,
      ...frameGeometryStats
    };
  }

  function resetFrameGeometryStatsForTest() {
    frameGeometryStats.domRectReads = 0;
    frameGeometryStats.domRectCacheHits = 0;
    frameGeometryStats.mirrorInvalidations = 0;
    frameGeometryStats.epochAdvances = 0;
  }

  function isUsableEditorElement(el, win) {
    if (!el || el.nodeType !== 1) return false;
    if (el.disabled || el.readOnly) return false;
    if (el.getAttribute?.('data-ag-typing-fx') || el.closest?.('[data-ag-typing-fx]')) return false;
    if (el.closest?.('#ag-context-meter, #ag-cm-host-settings-page, #ag-cm-host-composer-glow-page, [data-ag-hs-page]')) {
      return false;
    }
    if (isInlineConversationToolCardInput(el)) return false;
    const rect = getCachedBoundingClientRect(el, win);
    if (!rect || rect.width < 40 || rect.height < 16) return false;
    if (win && typeof win.getComputedStyle === 'function') {
      try {
        const st = win.getComputedStyle(el);
        if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
      } catch { }
    }
    return true;
  }

  function discoverTypingEditors(doc, win, extraEditors = []) {
    const out = [];
    const seen = new Set();
    const pushIfValid = (el) => {
      if (!el || seen.has(el)) return;
      if (!isUsableEditorElement(el, win)) return;
      seen.add(el);
      out.push(el);
    };

    if (Array.isArray(extraEditors)) {
      for (const item of extraEditors) {
        if (!item) continue;
        if (item.matches?.('[data-lexical-editor="true"][contenteditable="true"], [contenteditable="true"], textarea')) {
          pushIfValid(item);
        } else if (typeof item.querySelector === 'function') {
          pushIfValid(
            item.querySelector('div[data-lexical-editor="true"][contenteditable="true"]')
            || item.querySelector('[contenteditable="true"][role="combobox"]')
            || item.querySelector('[contenteditable="true"]')
            || item.querySelector('textarea')
          );
        }
      }
    }

    if (doc && typeof doc.querySelectorAll === 'function') {
      const lexicalNodes = doc.querySelectorAll('div[data-lexical-editor="true"][contenteditable="true"]');
      for (const node of lexicalNodes) pushIfValid(node);

      if (out.length === 0) {
        const comboNodes = doc.querySelectorAll('[contenteditable="true"][role="combobox"], [contenteditable="true"][aria-label="Message input"]');
        for (const node of comboNodes) pushIfValid(node);
      }

      if (out.length === 0) {
        const composerBoxes = doc.querySelectorAll('.surface-composer, [data-testid="agent-input-box"], #antigravity\\.agentSidePanelInputBox');
        for (const box of composerBoxes) {
          const ed = box.querySelector?.('[contenteditable="true"], textarea');
          if (ed) pushIfValid(ed);
        }
      }
    }
    return out;
  }

  function isTextAreaElement(el) {
    return Boolean(el && String(el.tagName || '').toUpperCase() === 'TEXTAREA');
  }

  function getEditorPlainText(editorEl) {
    if (!editorEl) return '';
    if (isTextAreaElement(editorEl)) return String(editorEl.value || '');
    return String(editorEl.textContent || '').replace(/\u200B/g, '');
  }

  const typographyCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  const TYPOGRAPHY_CACHE_TTL_MS = 1000;

  function readEditorTypography(editorEl, win) {
    const now = resolveFrameClockMs(win);
    if (typographyCache && editorEl && typeof editorEl === 'object') {
      const cached = typographyCache.get(editorEl);
      if (cached && cached.win === win && (now - cached.at) < TYPOGRAPHY_CACHE_TTL_MS) {
        return cached.value;
      }
    }
    let fontSize = 16;
    let lineHeight = 24;
    let paddingLeft = 8;
    let paddingTop = 8;
    let paddingRight = 8;
    let paddingBottom = 8;
    let borderLeft = 0;
    let borderTop = 0;
    let fontFamily = '';
    let fontSizeCss = '';
    let fontWeight = '400';
    let lineHeightCss = '';
    let letterSpacing = '0';
    let paddingCss = '';
    let borderCss = '0';
    if (win && typeof win.getComputedStyle === 'function' && editorEl) {
      try {
        const cs = win.getComputedStyle(editorEl);
        if (cs) {
          fontSize = parseCssPx(cs.fontSize, 16);
          const parsedLh = parseCssPx(cs.lineHeight, NaN);
          lineHeight = Number.isFinite(parsedLh) ? parsedLh : Math.round(fontSize * 1.5);
          paddingLeft = parseCssPx(cs.paddingLeft, 8);
          paddingTop = parseCssPx(cs.paddingTop, 8);
          paddingRight = parseCssPx(cs.paddingRight, 8);
          paddingBottom = parseCssPx(cs.paddingBottom, 8);
          borderLeft = parseCssPx(cs.borderLeftWidth, 0);
          borderTop = parseCssPx(cs.borderTopWidth, 0);
          fontFamily = cs.fontFamily || '';
          fontSizeCss = cs.fontSize || `${fontSize}px`;
          fontWeight = cs.fontWeight || '400';
          lineHeightCss = cs.lineHeight || `${lineHeight}px`;
          letterSpacing = cs.letterSpacing || '0';
          paddingCss = cs.padding || `${paddingTop}px ${paddingRight}px ${paddingBottom}px ${paddingLeft}px`;
          borderCss = cs.border || '0';
        }
      } catch { }
    }
    const value = {
      fontSize,
      lineHeight,
      paddingLeft,
      paddingTop,
      paddingRight,
      paddingBottom,
      borderLeft,
      borderTop,
      fontFamily,
      fontSizeCss: fontSizeCss || `${fontSize}px`,
      fontWeight,
      lineHeightCss: lineHeightCss || `${lineHeight}px`,
      letterSpacing,
      paddingCss: paddingCss || `${paddingTop}px ${paddingRight}px ${paddingBottom}px ${paddingLeft}px`,
      borderCss
    };
    if (typographyCache && editorEl && typeof editorEl === 'object') {
      typographyCache.set(editorEl, { win, at: now, value });
    }
    return value;
  }

  const BLOCK_TAG_SET = new Set(['P', 'DIV', 'LI', 'BLOCKQUOTE', 'PRE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
  const INLINE_TAG_SET = new Set(['BR', 'SPAN', 'A', 'STRONG', 'EM', 'B', 'I', 'U', 'S', 'CODE', 'SMALL', 'MARK', 'SUB', 'SUP', 'LABEL']);

  function isBlockLikeElement(el, editorEl, win) {
    if (!el || el.nodeType !== 1 || el === editorEl) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (INLINE_TAG_SET.has(tag)) return false;
    if (BLOCK_TAG_SET.has(tag)) return true;
    if (win && typeof win.getComputedStyle === 'function') {
      try {
        const disp = String(win.getComputedStyle(el)?.display || '').toLowerCase();
        if (disp === 'block' || disp === 'list-item' || disp === 'flex' || disp === 'grid') return true;
      } catch { }
    }
    return false;
  }

  function findEnclosingBlock(node, editorEl, win) {
    let cur = node && node.nodeType === 1 ? node : node?.parentElement || null;
    while (cur && cur !== editorEl) {
      if (isBlockLikeElement(cur, editorEl, win)) return cur;
      cur = cur.parentElement || null;
    }
    return null;
  }

  function resolveBlockContentLeft(node, editorEl, overlayRect, typo, scrollLeft, win) {
    const blockEl = findEnclosingBlock(node, editorEl, win);
    if (blockEl && typeof blockEl.getBoundingClientRect === 'function') {
      const br = getCachedBoundingClientRect(blockEl, win);
      if (br && (br.width > 0 || br.height > 0 || br.left !== 0)) {
        return br.left - overlayRect.left;
      }
    }
    return (typo.borderLeft || 0) + typo.paddingLeft - scrollLeft;
  }

  function resolveNodeLineHeight(node, editorEl, typo, win) {
    const targetEl = findEnclosingBlock(node, editorEl, win) || (node?.nodeType === 1 ? node : node?.parentElement) || editorEl;
    if (targetEl && win && typeof win.getComputedStyle === 'function') {
      try {
        const cs = win.getComputedStyle(targetEl);
        const parsed = parseCssPx(cs?.lineHeight, NaN);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      } catch { }
    }
    return typo.lineHeight;
  }

  function findDeepestFirstContentNode(node) {
    if (!node) return null;
    if (node.nodeType === 3) {
      return String(node.nodeValue || '').length > 0 ? node : null;
    }
    if (node.nodeType === 1 && String(node.tagName || '').toUpperCase() === 'BR') {
      return node;
    }
    const kids = node.childNodes || node.children || [];
    for (let i = 0; i < kids.length; i++) {
      const hit = findDeepestFirstContentNode(kids[i]);
      if (hit) return hit;
    }
    return null;
  }

  function findPreviousSiblingInBlock(node, stopEl) {
    let cur = node;
    while (cur && cur !== stopEl) {
      const parent = cur.parentElement;
      if (!parent) return null;
      const kids = parent.childNodes || parent.children || [];
      let idx = -1;
      for (let i = 0; i < kids.length; i++) {
        if (kids[i] === cur) { idx = i; break; }
      }
      if (idx > 0) return kids[idx - 1];
      if (parent === stopEl) return null;
      cur = parent;
    }
    return null;
  }

  function findDeepestLastTextNode(node) {
    if (!node) return null;
    if (node.nodeType === 3) {
      return String(node.nodeValue || '').length > 0 ? node : null;
    }
    const kids = node.childNodes || node.children || [];
    for (let i = kids.length - 1; i >= 0; i--) {
      const hit = findDeepestLastTextNode(kids[i]);
      if (hit) return hit;
    }
    return null;
  }

  function pickValidClientRect(rectList) {
    if (!rectList || !rectList.length) return null;
    for (let i = rectList.length - 1; i >= 0; i--) {
      const r = rectList[i];
      if (!r) continue;
      if ((Number(r.height) > 0) || (Number(r.width) > 0) || (Number(r.left) !== 0) || (Number(r.top) !== 0)) {
        return r;
      }
    }
    return null;
  }

  function isCaretAtEditorEnd(editorEl, sel) {
    if (!editorEl) return false;
    if (isTextAreaElement(editorEl)) {
      const len = String(editorEl.value || '').length;
      const start = editorEl.selectionStart ?? len;
      const end = editorEl.selectionEnd ?? len;
      return start === len && end === len;
    }
    if (!sel || !sel.rangeCount) return true;
    try {
      const r = sel.getRangeAt(0);
      if (!r || !r.collapsed) return false;
      const fullText = getEditorPlainText(editorEl);
      if (!fullText.length) return true;
      if (typeof editorEl.ownerDocument?.createRange === 'function') {
        const tailRange = editorEl.ownerDocument.createRange();
        tailRange.selectNodeContents(editorEl);
        tailRange.setStart(r.endContainer, r.endOffset);
        const afterText = String(tailRange.toString() || '').replace(/[\u200B\r\n]/g, '');
        return afterText.length === 0;
      }
    } catch { }
    return true;
  }

  function measureTextAreaCaret(editorEl, overlayRect, win, doc, mirrorState) {
    const typo = readEditorTypography(editorEl, win);
    const val = String(editorEl.value || '');
    const selStart = Number.isFinite(editorEl.selectionStart) ? editorEl.selectionStart : val.length;
    const selEnd = Number.isFinite(editorEl.selectionEnd) ? editorEl.selectionEnd : val.length;
    const atTextEnd = selStart === val.length && selEnd === val.length;
    const scrollLeft = Number(editorEl.scrollLeft) || 0;
    const scrollTop = Number(editorEl.scrollTop) || 0;

    if (doc && typeof doc.createElement === 'function' && doc.body) {
      try {
        const stateHolder = mirrorState || {};
        let mirror = stateHolder.mirrorEl || null;
        let beforeText = stateHolder.beforeTextNode || null;
        let anchor = stateHolder.anchorEl || null;
        let mirrorMutated = false;
        if (!mirror || !mirror.isConnected) {
          mirror = doc.createElement('div');
          mirror.setAttribute('data-ag-typing-fx', 'mirror');
          mirror.setAttribute('aria-hidden', 'true');
          mirror.style.position = 'fixed';
          mirror.style.left = '-99999px';
          mirror.style.top = '0';
          mirror.style.visibility = 'hidden';
          mirror.style.pointerEvents = 'none';
          mirror.style.whiteSpace = 'pre-wrap';
          mirror.style.wordBreak = 'break-word';
          mirror.style.overflowWrap = 'anywhere';
          mirror.style.boxSizing = 'border-box';
          beforeText = doc.createTextNode('');
          anchor = doc.createElement('span');
          anchor.textContent = '\u200B';
          mirror.appendChild(beforeText);
          mirror.appendChild(anchor);
          doc.body.appendChild(mirror);
          stateHolder.mirrorEl = mirror;
          stateHolder.beforeTextNode = beforeText;
          stateHolder.anchorEl = anchor;
          stateHolder.lastStyleKey = '';
          stateHolder.lastBeforeText = null;
          mirrorMutated = true;
        }
        const styleKey = `${overlayRect.width}|${typo.fontFamily}|${typo.fontSizeCss}|${typo.fontWeight}|${typo.lineHeightCss}|${typo.letterSpacing}|${typo.paddingCss}|${typo.borderCss}`;
        if (stateHolder.lastStyleKey !== styleKey) {
          stateHolder.lastStyleKey = styleKey;
          mirror.style.width = `${overlayRect.width}px`;
          mirror.style.boxSizing = 'border-box';
          mirror.style.fontFamily = typo.fontFamily;
          mirror.style.fontSize = typo.fontSizeCss;
          mirror.style.fontWeight = typo.fontWeight;
          mirror.style.lineHeight = typo.lineHeightCss;
          mirror.style.letterSpacing = typo.letterSpacing;
          mirror.style.padding = typo.paddingCss;
          mirror.style.border = typo.borderCss;
          mirrorMutated = true;
        }
        const sliceBefore = val.slice(0, selStart);
        if (stateHolder.lastBeforeText !== sliceBefore) {
          stateHolder.lastBeforeText = sliceBefore;
          if (beforeText && beforeText.parentElement === mirror && anchor && anchor.parentElement === mirror) {
            beforeText.nodeValue = sliceBefore;
          } else {
            mirror.textContent = '';
            beforeText = doc.createTextNode(sliceBefore);
            anchor = doc.createElement('span');
            anchor.textContent = '\u200B';
            mirror.appendChild(beforeText);
            mirror.appendChild(anchor);
            stateHolder.beforeTextNode = beforeText;
            stateHolder.anchorEl = anchor;
          }
          mirrorMutated = true;
        }
        if (mirrorMutated) {
          invalidateMirrorRectCache(stateHolder);
        }
        const mRect = getCachedBoundingClientRect(mirror, win);
        const aRect = getCachedBoundingClientRect(anchor, win);
        if (aRect && mRect && (aRect.height > 0 || aRect.left !== 0 || aRect.top !== 0)) {
          const x = (aRect.left - mRect.left) - scrollLeft;
          const y = ((aRect.top + aRect.bottom) / 2 - mRect.top) - scrollTop;
          const h = clampNum(aRect.height || typo.fontSize * 1.25, 14, 30, typo.fontSize * 1.25);
          const visibleInViewport = y >= -h && y <= overlayRect.height + h && x >= -4 && x <= overlayRect.width + 4;
          return { x, y, h, source: 'textarea-mirror', visibleInViewport, atTextEnd };
        }
      } catch { }
    }

    const lines = val.slice(0, selStart).split('\n');
    const lineIdx = Math.max(0, lines.length - 1);
    const colChars = lines[lineIdx].length;
    const x = typo.paddingLeft + colChars * (typo.fontSize * 0.55) - scrollLeft;
    const y = typo.paddingTop + lineIdx * typo.lineHeight + typo.lineHeight * 0.5 - scrollTop;
    const h = clampNum(typo.fontSize * 1.25, 14, 30, 20);
    const visibleInViewport = y >= -h && y <= overlayRect.height + h;
    return { x, y, h, source: 'textarea-fallback', visibleInViewport, atTextEnd };
  }

  function measureCaretInEditor(editorEl, overlayRect, win, doc, mirrorState = null) {
    if (!editorEl || !overlayRect || !overlayRect.width || !overlayRect.height) return null;
    if (isTextAreaElement(editorEl)) {
      return measureTextAreaCaret(editorEl, overlayRect, win, doc, mirrorState);
    }

    const typo = readEditorTypography(editorEl, win);
    const defaultH = clampNum(typo.fontSize * 1.25, 14, 30, 20);
    const scrollLeft = Number(editorEl.scrollLeft) || 0;
    const scrollTop = Number(editorEl.scrollTop) || 0;
    const sel = win && typeof win.getSelection === 'function' ? win.getSelection() : null;
    const atTextEnd = isCaretAtEditorEnd(editorEl, sel);

    const finalize = (x, y, h, source) => {
      const clampedH = clampNum(h, 14, 30, defaultH);
      const visibleInViewport = y >= -clampedH && y <= overlayRect.height + clampedH && x >= -8 && x <= overlayRect.width + 8;
      return {
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        h: Math.round(clampedH * 100) / 100,
        source,
        visibleInViewport,
        atTextEnd
      };
    };

    const rectMetrics = (r) => {
      const top = Number(r.top);
      const h = Number(r.height) > 0 ? Number(r.height) : defaultH;
      const bottom = Number.isFinite(Number(r.bottom)) && Number(r.bottom) > top
        ? Number(r.bottom)
        : (top + h);
      const left = Number(r.left);
      const right = Number.isFinite(Number(r.right))
        ? Number(r.right)
        : (left + Number(r.width || 0));
      return {
        left: left - overlayRect.left,
        right: right - overlayRect.left,
        top: top - overlayRect.top,
        bottom: bottom - overlayRect.top,
        centerY: (top + bottom) / 2 - overlayRect.top,
        h
      };
    };

    const measureCharAt = (textNode, charIdx, edge, source) => {
      if (!textNode || textNode.nodeType !== 3 || typeof doc?.createRange !== 'function') return null;
      const str = String(textNode.nodeValue || '');
      if (charIdx < 0 || charIdx >= str.length) return null;
      const rng = doc.createRange();
      rng.setStart(textNode, charIdx);
      rng.setEnd(textNode, charIdx + 1);
      const r = pickValidClientRect(rng.getClientRects?.());
      if (!r) return null;
      const m = rectMetrics(r);
      return finalize(edge === 'left' ? m.left : m.right, m.centerY, m.h, source);
    };

    const measureAfterNewlinesInText = (textNode, endOffset, source) => {
      const str = String(textNode?.nodeValue || '');
      const safeEnd = Math.min(Math.max(0, endOffset), str.length);
      let nlCount = 0;
      let cursor = safeEnd - 1;
      while (cursor >= 0 && str[cursor] === '\n') {
        nlCount += 1;
        cursor -= 1;
      }
      if (nlCount <= 0) return null;
      const lineH = resolveNodeLineHeight(textNode, editorEl, typo, win);
      const blockLeft = resolveBlockContentLeft(textNode, editorEl, overlayRect, typo, scrollLeft, win);

      if (cursor >= 0) {
        const anchor = measureCharAt(textNode, cursor, 'right', source);
        if (anchor) {
          return finalize(blockLeft, anchor.y + lineH * nlCount, anchor.h, source);
        }
      }

      const blockStop = findEnclosingBlock(textNode, editorEl, win) || editorEl;
      let prevNode = findPreviousSiblingInBlock(textNode, blockStop);
      let extraNl = nlCount;
      while (prevNode) {
        if (prevNode.nodeType === 1 && String(prevNode.tagName || '').toUpperCase() === 'BR') {
          if (typeof prevNode.getBoundingClientRect === 'function') {
            const br = getCachedBoundingClientRect(prevNode, win);
            if (br && (br.height > 0 || br.width > 0)) {
              const bm = rectMetrics(br);
              return finalize(blockLeft, bm.centerY + lineH * extraNl, bm.h, source);
            }
          }
          extraNl += 1;
          prevNode = findPreviousSiblingInBlock(prevNode, blockStop);
          continue;
        }
        const prevText = findDeepestLastTextNode(prevNode);
        if (prevText) {
          const pStr = String(prevText.nodeValue || '');
          let pCur = pStr.length - 1;
          while (pCur >= 0 && pStr[pCur] === '\n') {
            extraNl += 1;
            pCur -= 1;
          }
          if (pCur >= 0) {
            const anchor = measureCharAt(prevText, pCur, 'right', source);
            if (anchor) {
              return finalize(blockLeft, anchor.y + lineH * extraNl, anchor.h, source);
            }
          }
        }
        prevNode = findPreviousSiblingInBlock(prevNode, blockStop);
      }

      if (blockStop && blockStop !== editorEl && typeof blockStop.getBoundingClientRect === 'function') {
        const br = getCachedBoundingClientRect(blockStop, win);
        if (br && br.height > 0) {
          let padT = 0;
          let bdT = 0;
          if (win && typeof win.getComputedStyle === 'function') {
            try {
              const cs = win.getComputedStyle(blockStop);
              if (cs) {
                padT = parseCssPx(cs.paddingTop, 0);
                bdT = parseCssPx(cs.borderTopWidth, 0);
              }
            } catch { }
          }
          return finalize(blockLeft, br.top + padT + bdT - overlayRect.top + lineH * (0.5 + extraNl), Math.min(defaultH, lineH), source);
        }
      }
      return finalize(blockLeft, (typo.borderTop || 0) + typo.paddingTop - scrollTop + lineH * (0.5 + extraNl), defaultH, source);
    };

    const measureNodeStart = (node, sourcePrefix) => {
      if (!node) return null;
      if (node.nodeType === 1 && String(node.tagName || '').toUpperCase() === 'BR') {
        if (typeof node.getBoundingClientRect === 'function') {
          const r = getCachedBoundingClientRect(node, win);
          if (r && (r.height > 0 || r.width > 0)) {
            const m = rectMetrics(r);
            return finalize(m.left, m.centerY, m.h, `${sourcePrefix}-br-rect`);
          }
        }
        return null;
      }
      if (node.nodeType === 3) {
        const s = String(node.nodeValue || '');
        if (s.length > 0 && s[0] !== '\n') {
          return measureCharAt(node, 0, 'left', `${sourcePrefix}-char-range`);
        }
        return null;
      }
      if (node.nodeType === 1) {
        const first = findDeepestFirstContentNode(node);
        if (first) {
          if (first.nodeType === 3) {
            const s = String(first.nodeValue || '');
            if (s.length > 0 && s[0] !== '\n') {
              const hit = measureCharAt(first, 0, 'left', `${sourcePrefix}-child-text-range`);
              if (hit) return hit;
            }
          } else if (first.nodeType === 1 && String(first.tagName || '').toUpperCase() === 'BR') {
            if (typeof first.getBoundingClientRect === 'function') {
              const br = getCachedBoundingClientRect(first, win);
              if (br && (br.height > 0 || br.width > 0)) {
                const m = rectMetrics(br);
                return finalize(m.left, m.centerY, m.h, `${sourcePrefix}-child-br-rect`);
              }
            }
          }
        }
        if (typeof node.getBoundingClientRect === 'function') {
          const cr = getCachedBoundingClientRect(node, win);
          if (cr && cr.height > 0) {
            const lineH = Math.min(cr.height, resolveNodeLineHeight(node, editorEl, typo, win));
            let padL = 0;
            let bdL = 0;
            let padT = 0;
            let bdT = 0;
            if (win && typeof win.getComputedStyle === 'function') {
              try {
                const cs = win.getComputedStyle(node);
                if (cs) {
                  padL = parseCssPx(cs.paddingLeft, 0);
                  bdL = parseCssPx(cs.borderLeftWidth, 0);
                  padT = parseCssPx(cs.paddingTop, 0);
                  bdT = parseCssPx(cs.borderTopWidth, 0);
                }
              } catch { }
            }
            return finalize(
              cr.left + padL + bdL - overlayRect.left,
              cr.top + padT + bdT + lineH * 0.5 - overlayRect.top,
              Math.min(defaultH, lineH),
              `${sourcePrefix}-block-rect`
            );
          }
        }
      }
      return null;
    };

    if (sel && sel.rangeCount > 0) {
      try {
        const rawRange = sel.getRangeAt(0);
        const anchorInside = rawRange && (
          rawRange.startContainer === editorEl
          || editorEl.contains?.(rawRange.startContainer)
        );
        if (anchorInside) {
          let caretRange = rawRange;
          if (!rawRange.collapsed && sel.focusNode && (sel.focusNode === editorEl || editorEl.contains?.(sel.focusNode)) && typeof doc?.createRange === 'function') {
            caretRange = doc.createRange();
            caretRange.setStart(sel.focusNode, Math.max(0, Number(sel.focusOffset) || 0));
            caretRange.collapse(true);
          }

          const container = caretRange.startContainer;
          const offset = Number(caretRange.startOffset) || 0;

          const directRects = typeof caretRange.getClientRects === 'function' ? caretRange.getClientRects() : null;
          const directRect = pickValidClientRect(directRects);
          if (directRect) {
            const m = rectMetrics(directRect);
            return finalize(m.left, m.centerY, m.h, 'selection-client-rect');
          }

          if (container && container.nodeType === 3) {
            const textVal = String(container.nodeValue || '');
            const safeOffset = Math.min(Math.max(0, offset), textVal.length);
            if (safeOffset > 0) {
              if (textVal[safeOffset - 1] === '\n') {
                if (safeOffset < textVal.length && textVal[safeOffset] !== '\n') {
                  const nextHit = measureCharAt(container, safeOffset, 'left', 'next-char-range');
                  if (nextHit) return nextHit;
                }
                const nlHit = measureAfterNewlinesInText(container, safeOffset, 'newline-text-offset');
                if (nlHit) return nlHit;
              } else {
                const prevHit = measureCharAt(container, safeOffset - 1, 'right', 'prev-char-range');
                if (prevHit) return prevHit;
              }
            } else {
              if (textVal.length > 0 && textVal[0] !== '\n') {
                const headHit = measureCharAt(container, 0, 'left', 'next-char-range');
                if (headHit) return headHit;
              }
              const blockStop = findEnclosingBlock(container, editorEl, win) || editorEl;
              const prevSib = findPreviousSiblingInBlock(container, blockStop);
              if (prevSib) {
                if (prevSib.nodeType === 1 && String(prevSib.tagName || '').toUpperCase() === 'BR') {
                  if (typeof prevSib.getBoundingClientRect === 'function') {
                    const pr = getCachedBoundingClientRect(prevSib, win);
                    if (pr && (pr.height > 0 || pr.width > 0)) {
                      const pm = rectMetrics(pr);
                      const lineH = resolveNodeLineHeight(container, editorEl, typo, win);
                      const blockLeft = resolveBlockContentLeft(container, editorEl, overlayRect, typo, scrollLeft, win);
                      return finalize(blockLeft, pm.centerY + lineH, pm.h, 'prev-br-newline-offset');
                    }
                  }
                } else {
                  const prevLastText = findDeepestLastTextNode(prevSib);
                  if (prevLastText) {
                    const pStr = String(prevLastText.nodeValue || '');
                    if (pStr.endsWith('\n')) {
                      const nlHit = measureAfterNewlinesInText(prevLastText, pStr.length, 'prev-sibling-newline-offset');
                      if (nlHit) return nlHit;
                    } else if (pStr.length > 0) {
                      const hit = measureCharAt(prevLastText, pStr.length - 1, 'right', 'prev-sibling-text-range');
                      if (hit) return hit;
                    }
                  }
                }
              }
              if (blockStop && blockStop !== editorEl && typeof blockStop.getBoundingClientRect === 'function') {
                const cr = getCachedBoundingClientRect(blockStop, win);
                if (cr && cr.height > 0) {
                  const lineH = Math.min(cr.height, resolveNodeLineHeight(blockStop, editorEl, typo, win));
                  const blockLeft = resolveBlockContentLeft(blockStop, editorEl, overlayRect, typo, scrollLeft, win);
                  return finalize(blockLeft, cr.top + lineH * 0.5 - overlayRect.top, Math.min(defaultH, lineH), 'block-element-rect');
                }
              }
            }
          }

          if (container && container.nodeType === 1) {
            const kids = container.childNodes || container.children || [];
            const prevChild = offset > 0 ? kids[offset - 1] : null;
            const nextChild = offset < kids.length ? kids[offset] : null;

            if (nextChild && isBlockLikeElement(nextChild, editorEl, win)) {
              const blockHit = measureNodeStart(nextChild, 'next');
              if (blockHit) return blockHit;
            }

            if (prevChild && prevChild.nodeType === 1 && String(prevChild.tagName || '').toUpperCase() === 'BR') {
              if (nextChild) {
                const nextHit = measureNodeStart(nextChild, 'next');
                if (nextHit) return nextHit;
              }
              if (typeof prevChild.getBoundingClientRect === 'function') {
                const pr = getCachedBoundingClientRect(prevChild, win);
                if (pr && (pr.height > 0 || pr.width > 0)) {
                  const pm = rectMetrics(pr);
                  const blockLeft = resolveBlockContentLeft(container, editorEl, overlayRect, typo, scrollLeft, win);
                  const prevPrev = offset >= 2 ? kids[offset - 2] : null;
                  const prevPrevIsBr = Boolean(prevPrev && prevPrev.nodeType === 1 && String(prevPrev.tagName || '').toUpperCase() === 'BR');
                  const brAtLineStart = offset === 1 || prevPrevIsBr || pm.left <= blockLeft + 2;
                  if (brAtLineStart) {
                    return finalize(pm.left, pm.centerY, pm.h, 'br-element-rect');
                  }
                  const lineH = resolveNodeLineHeight(container, editorEl, typo, win);
                  return finalize(blockLeft, pm.centerY + lineH, pm.h, 'br-newline-offset');
                }
              }
            }

            if (prevChild) {
              const lastText = findDeepestLastTextNode(prevChild);
              if (lastText) {
                const lStr = String(lastText.nodeValue || '');
                if (lStr.endsWith('\n')) {
                  if (nextChild) {
                    const nextHit = measureNodeStart(nextChild, 'next');
                    if (nextHit) return nextHit;
                  }
                  const nlHit = measureAfterNewlinesInText(lastText, lStr.length, 'prev-child-newline-offset');
                  if (nlHit) return nlHit;
                } else if (lStr.length > 0) {
                  const cHit = measureCharAt(lastText, lStr.length - 1, 'right', 'prev-child-text-range');
                  if (cHit) return cHit;
                }
              }
              if (typeof prevChild.getBoundingClientRect === 'function') {
                const pr = getCachedBoundingClientRect(prevChild, win);
                if (pr && (pr.height > 0 || pr.width > 0)) {
                  const pm = rectMetrics(pr);
                  return finalize(pm.right, pm.centerY, pm.h, 'prev-element-rect');
                }
              }
            }

            if (offset === 0 && nextChild) {
              const isSingleBrPlaceholder = kids.length === 1
                && nextChild.nodeType === 1
                && String(nextChild.tagName || '').toUpperCase() === 'BR';
              if (!isSingleBrPlaceholder) {
                const startHit = measureNodeStart(nextChild, 'start');
                if (startHit) return startHit;
              }
            }

            if (container !== editorEl && typeof container.getBoundingClientRect === 'function') {
              const cr = getCachedBoundingClientRect(container, win);
              if (cr && cr.height > 0) {
                const lineH = Math.min(cr.height, resolveNodeLineHeight(container, editorEl, typo, win));
                const blockLeft = resolveBlockContentLeft(container, editorEl, overlayRect, typo, scrollLeft, win);
                return finalize(
                  blockLeft,
                  cr.top + lineH * 0.5 - overlayRect.top,
                  Math.min(defaultH, lineH),
                  'block-element-rect'
                );
              }
            }
          }
        }
      } catch { }
    }

    const x = (typo.borderLeft || 0) + typo.paddingLeft - scrollLeft;
    const y = (typo.borderTop || 0) + typo.paddingTop + typo.lineHeight * 0.5 - scrollTop;
    return finalize(x, y, defaultH, 'padding-lineheight-fallback');
  }

  const NATIVE_PREDICTION_SELECTORS = [
    '[data-lexical-typeahead]',
    '[data-typeahead]',
    '[data-inline-completion]',
    '[data-ghost-text]',
    '[data-autocomplete-suggestion]',
    '[data-prediction]',
    '[data-suggestion-ghost]'
  ].join(',');

  const NATIVE_PREDICTION_CLASS_RE = /\b(?:ghost[-_]?text|inline[-_]?completion|typeahead[-_]?ghost|autocomplete[-_]?ghost|prediction[-_]?text|suggestion[-_]?ghost)\b/i;
  const PLACEHOLDER_HINT_RE = /\bplaceholder\b/i;

  function isLikelyPlaceholderNode(el, editorEl) {
    if (!el || el.nodeType !== 1) return true;
    const cls = String(el.className || '');
    if (PLACEHOLDER_HINT_RE.test(cls)) return true;
    if (el.getAttribute?.('data-placeholder') != null) return true;
    const editorEmpty = getEditorPlainText(editorEl).trim().length === 0;
    if (editorEmpty && !editorEl.contains?.(el) && String(el.tagName || '').toUpperCase() === 'P') {
      if (/\bpointer-events-none\b/.test(cls) && /\babsolute\b/.test(cls)) {
        return true;
      }
    }
    return false;
  }

  function detectNativePrediction(editorEl, containerEl, win) {
    const found = [];
    const seen = new Set();
    const scopeRoot = containerEl || editorEl?.parentElement || editorEl;
    if (!scopeRoot) {
      return { hasPrediction: false, text: '', nodes: [], rect: null };
    }

    const pushCandidate = (el) => {
      if (!el || el.nodeType !== 1 || seen.has(el) || el === editorEl) return;
      if (el.getAttribute?.('data-ag-typing-fx') || el.closest?.('[data-ag-typing-fx]')) return;
      if (isLikelyPlaceholderNode(el, editorEl)) return;
      const txt = String(el.textContent || '').replace(/\u200B/g, '');
      if (!txt.trim()) return;
      if (win && typeof win.getComputedStyle === 'function') {
        try {
          const st = win.getComputedStyle(el);
          if (st && (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0)) return;
        } catch { }
      }
      seen.add(el);
      found.push(el);
    };

    const scopeOwnerDoc = scopeRoot.ownerDocument || editorEl?.ownerDocument || null;
    const scopeTid = scopeRoot.getAttribute?.('data-testid');
    const isOversizedScope = Boolean(
      scopeRoot === scopeOwnerDoc?.body
      || scopeRoot === scopeOwnerDoc?.documentElement
      || scopeTid === 'conversation-view'
      || scopeTid === 'message-list'
    );

    if (isOversizedScope) {
      const siblings = scopeRoot.children || [];
      const limit = Math.min(siblings.length, 32);
      for (let i = 0; i < limit; i += 1) {
        const el = siblings[i];
        if (!el || el === editorEl) continue;
        const tid = el.getAttribute?.('data-testid');
        if (tid === 'message-list' || tid === 'agent-response' || tid === 'user-message' || tid === 'cascade-message' || tid === 'conversation-view') continue;
        if (el.matches?.(NATIVE_PREDICTION_SELECTORS) || NATIVE_PREDICTION_CLASS_RE.test(String(el.className || ''))) {
          pushCandidate(el);
        }
      }
    } else if (typeof scopeRoot.querySelectorAll === 'function') {
      try {
        const explicit = scopeRoot.querySelectorAll(NATIVE_PREDICTION_SELECTORS);
        for (const node of explicit) pushCandidate(node);
      } catch { }

      if (found.length === 0) {
        try {
          const allEls = scopeRoot.querySelectorAll('span, div, p');
          for (const el of allEls) {
            const cls = String(el.className || '');
            if (NATIVE_PREDICTION_CLASS_RE.test(cls)) {
              pushCandidate(el);
            }
          }
        } catch { }
      }

      if (found.length === 0 && editorEl && typeof editorEl.querySelectorAll === 'function') {
        const editorText = getEditorPlainText(editorEl).trim();
        if (editorText.length > 0) {
          try {
            const decs = editorEl.querySelectorAll('[contenteditable="false"], [data-lexical-decorator="true"]');
            for (const dec of decs) {
              if (dec.querySelector?.('button, svg, img')) continue;
              const cls = String(dec.className || '');
              if (/\b(mention|chip|pill|badge|tag|attachment)\b/i.test(cls)) continue;
              if (win && typeof win.getComputedStyle === 'function') {
                const st = win.getComputedStyle(dec);
                const op = parseFloat(st?.opacity);
                const bg = String(st?.backgroundColor || '');
                const hasOpaqueBg = bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)';
                if (hasOpaqueBg) continue;
                if (Number.isFinite(op) && op < 0.78) {
                  pushCandidate(dec);
                }
              }
            }
          } catch { }
        }
      }
    }

    if (found.length === 0) {
      return { hasPrediction: false, text: '', nodes: [], rect: null };
    }
    const text = found.map((n) => String(n.textContent || '').replace(/\u200B/g, '')).join('');
    const firstRect = getCachedBoundingClientRect(found[0], win);
    return {
      hasPrediction: text.trim().length > 0,
      text,
      nodes: found,
      rect: firstRect
    };
  }

  function clearNativePredictionMaskOnNodes(nodes, instant = false) {
    if (!nodes) return;
    for (const node of nodes) {
      try {
        if (instant && node.style && typeof node.style.setProperty === 'function') {
          node.style.setProperty('transition', 'none');
        }
        node.removeAttribute?.('data-ag-typing-fx-ghost');
        if (node.style && typeof node.style.removeProperty === 'function') {
          node.style.removeProperty('--ag-tfx-cx');
          node.style.removeProperty('--ag-tfx-cy');
          node.style.removeProperty('--ag-tfx-beam-len');
          node.style.removeProperty('--ag-tfx-beam-ry');
          node.style.removeProperty('--ag-tfx-soft-scale');
          node.style.removeProperty('--ag-tfx-soft-mid');
          node.style.removeProperty('--ag-tfx-soft-far');
          node.style.removeProperty('--ag-tfx-ghost-opacity');
          node.style.removeProperty('--ag-tfx-ghost-glow');
          if (instant && node.getAttribute?.('data-ag-tfx-instant-hide') !== 'true') {
            node.style.removeProperty('transition');
          }
        }
      } catch { }
    }
  }

  

  function createStardustParticle(x, y, speedMul = 1, pal = null) {
    const list = pal?.particles && pal.particles.length ? pal.particles : ['255,255,255'];
    const color = list[Math.floor(Math.random() * list.length)];
    return {
      x,
      y,
      vx: (0.24 + Math.random() * 0.50) * speedMul,
      vy: -0.04 + (Math.random() - 0.5) * 0.18,
      r: 0.52 + Math.random() * 0.58,
      alpha: 0.24 + Math.random() * 0.56,
      phase: Math.random() * Math.PI * 2,
      twinkle: 0.028 + Math.random() * 0.038,
      life: 0,
      maxLife: 56 + Math.random() * 84,
      color
    };
  }

  function resolvePrimaryBeamRgb(palDef, pal) {
    if (palDef?.isMulti && Array.isArray(pal?.slices) && pal.slices.length > 0) {
      return pal.slices[0].rgb || pal.haloRGB || '143, 168, 255';
    }
    if (Array.isArray(pal?.cones) && pal.cones.length > 0) {
      return pal.cones[0].rgb || pal.haloRGB || '143, 168, 255';
    }
    return pal?.haloRGB || '143, 168, 255';
  }

  function drawSoftGaussianLobe(ctx2d, centerX, centerY, rx, ry, rgb, peakAlpha) {
    if (!ctx2d || rx <= 0.5 || ry <= 0.5 || peakAlpha <= 0.002) return;
    ctx2d.save();
    ctx2d.translate(centerX, centerY);
    ctx2d.scale(rx, ry);
    const grad = ctx2d.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0.0, `rgba(${rgb}, ${Math.min(1, peakAlpha).toFixed(3)})`);
    grad.addColorStop(0.22, `rgba(${rgb}, ${Math.min(1, peakAlpha * 0.72).toFixed(3)})`);
    grad.addColorStop(0.46, `rgba(${rgb}, ${Math.min(1, peakAlpha * 0.35).toFixed(3)})`);
    grad.addColorStop(0.70, `rgba(${rgb}, ${Math.min(1, peakAlpha * 0.11).toFixed(3)})`);
    grad.addColorStop(0.88, `rgba(${rgb}, ${Math.min(1, peakAlpha * 0.024).toFixed(3)})`);
    grad.addColorStop(1.0, `rgba(${rgb}, 0)`);
    ctx2d.fillStyle = grad;
    ctx2d.beginPath();
    ctx2d.arc(0, 0, 1, 0, Math.PI * 2);
    ctx2d.fill();
    ctx2d.restore();
  }

  function renderTypingPredictionBeamFrame(ctx2d, params) {
    if (!ctx2d || !params) return;
    const {
      cfg,
      palDef,
      pal,
      isDark = true,
      cx = 16,
      cy = 20,
      ch = 20,
      overlayW = 360,
      overlayH = 44,
      pad = TYPING_PREDICTION_FX_CANVAS_PAD,
      beamAlpha = 1,
      lineAlpha = 0,
      keystrokeEnergy = 0,
      revealProgress = 1,
      hasPrediction = false,
      particles = null,
      sweepAnim = null,
      now = 0,
      reducedMotion = false,
      active = true,
      spawnAmbientParticles = true,
      lineYOverride = null
    } = params;

    ctx2d.clearRect(-pad, -pad, overlayW + pad * 2, overlayH + pad * 2);
    if (!cfg || !pal || overlayW <= 0 || overlayH <= 0) return;

    const ghostBoost = hasPrediction ? (0.86 + 0.18 * revealProgress) : 0.62;
    const range = cfg.beamRange * (0.94 + 0.08 * keystrokeEnergy);
    const spreadDeg = BASE_SPREAD_DEG * cfg.beamSpread;
    const halfRad = ((spreadDeg * Math.PI) / 180) * 0.5;
    const brightnessScale = clampNum(cfg.beamAlpha / 0.78, 0.18, 1.38, 1.0);
    const intensity = brightnessScale * ghostBoost * (1 + 0.18 * keystrokeEnergy) * beamAlpha;
    const themeScale = isDark ? 1.0 : 0.46;

    const lineY = Number.isFinite(lineYOverride)
      ? lineYOverride
      : Math.min(overlayH - 2, Math.max(cy + ch * 0.68, overlayH - 3));
    const maxSafeTopRy = Math.max(12, cy + pad - 6);
    const maxSafeBotRy = Math.max(12, (overlayH + pad) - cy - 6);
    const maxSoftRy = Math.min(maxSafeTopRy, maxSafeBotRy, Math.max(ch * 1.1, (lineY - cy) * 1.12));

    ctx2d.save();
    ctx2d.globalCompositeOperation = isDark ? 'lighter' : 'source-over';

    if (beamAlpha > TYPING_PREDICTION_FX_IDLE_EPSILON) {
      const haloRx = Math.min(cx + pad - 6, Math.max(24, ch * 1.48));
      const haloRy = Math.min(maxSoftRy, ch * 1.24);
      const haloAlphaMul = (!isDark && palDef?.isMulti) ? 0.10 : 0.25;
      drawSoftGaussianLobe(ctx2d, cx + 2, cy, Math.max(16, haloRx), Math.max(12, haloRy), pal.haloRGB, haloAlphaMul * intensity * themeScale);

      if (!reducedMotion) {
        const fullSpreadY = Math.tan(halfRad) * range;
        const baseHalfH = ch * 0.58;
        const clampRy = (r) => Math.max(10, Math.min(r, maxSoftRy));
        const maxRightSpace = Math.max(40, (overlayW + pad - 6) - cx);
        const effRange = Math.min(range, maxRightSpace * 1.06);

        if (palDef?.isMulti && Array.isArray(pal.slices) && pal.slices.length > 0) {
          const sliceOrder = isDark
            ? pal.slices
            : [
                { rgb: '37, 99, 235',  xFrac: 0.10, yOffset: -0.14, rxMul: 0.20, alpha: 0.92 },
                { rgb: '234, 67, 53',  xFrac: 0.28, yOffset: 0.12,  rxMul: 0.22, alpha: 1.08 },
                { rgb: '245, 130, 0',  xFrac: 0.48, yOffset: -0.10, rxMul: 0.24, alpha: 1.05 },
                { rgb: '16, 163, 74',  xFrac: 0.68, yOffset: 0.10,  rxMul: 0.24, alpha: 0.98 }
              ];
          for (const s of sliceOrder) {
            const bandAlpha = Number(s.alpha) || 0.8;
            if (!isDark && typeof s.xFrac === 'number') {
              const yDrift = (s.yOffset || 0) * Math.min(ch * 0.42, maxSoftRy * 0.34);
              drawSoftGaussianLobe(
                ctx2d,
                cx + effRange * s.xFrac,
                cy + yDrift,
                Math.max(26, effRange * s.rxMul),
                clampRy(baseHalfH * 1.06 + fullSpreadY * 0.32),
                s.rgb,
                Math.min(0.46, 0.34 * intensity * bandAlpha)
              );
            } else {
              const yDriftNear = (s.yOffset || 0) * Math.min(ch * 0.42, maxSoftRy * 0.32);
              const yDriftMid = (s.yOffset || 0) * Math.min(fullSpreadY * 0.46 + ch * 0.36, maxSoftRy * 0.50);
              const yDriftFar = (s.yOffset || 0) * Math.min(fullSpreadY * 0.62 + ch * 0.42, maxSoftRy * 0.56);

              drawSoftGaussianLobe(
                ctx2d,
                cx + effRange * 0.16,
                cy + yDriftNear,
                Math.min(effRange * 0.24, cx + pad - 5),
                clampRy(baseHalfH * 0.92 + fullSpreadY * 0.22),
                s.rgb,
                0.165 * intensity * bandAlpha * themeScale
              );
              drawSoftGaussianLobe(
                ctx2d,
                cx + effRange * 0.42,
                cy + yDriftMid,
                effRange * 0.40,
                clampRy(baseHalfH * 1.04 + fullSpreadY * 0.44),
                s.rgb,
                0.112 * intensity * bandAlpha * themeScale
              );
              drawSoftGaussianLobe(
                ctx2d,
                cx + effRange * 0.68,
                cy + yDriftFar,
                effRange * 0.36,
                clampRy(baseHalfH * 1.08 + fullSpreadY * 0.54),
                s.rgb,
                0.048 * intensity * bandAlpha * themeScale
              );
            }
          }
          if (isDark) {
            drawSoftGaussianLobe(
              ctx2d,
              cx + effRange * 0.13,
              cy,
              Math.min(effRange * 0.20, cx + pad - 5),
              clampRy(baseHalfH * 0.80),
              pal.haloRGB,
              0.17 * intensity * themeScale
            );
          }
        } else if (Array.isArray(pal.cones) && pal.cones.length > 0) {
          const c0 = pal.cones[0];
          const c1 = pal.cones[1] || c0;
          const w0 = Number(c0.weight) || 1;
          const w1 = Number(c1.weight) || 0.75;

          drawSoftGaussianLobe(
            ctx2d,
            cx + effRange * 0.44,
            cy,
            effRange * 0.52,
            clampRy(baseHalfH * 1.08 + fullSpreadY * 0.58),
            c0.rgb,
            0.165 * intensity * w0 * themeScale
          );
          drawSoftGaussianLobe(
            ctx2d,
            cx + effRange * 0.70,
            cy,
            effRange * 0.34,
            clampRy(baseHalfH * 1.12 + fullSpreadY * 0.64),
            c0.rgb,
            0.056 * intensity * w0 * themeScale
          );
          drawSoftGaussianLobe(
            ctx2d,
            cx + effRange * 0.26,
            cy,
            Math.min(effRange * 0.33, cx + pad - 5 + effRange * 0.16),
            clampRy(baseHalfH * 0.92 + fullSpreadY * 0.34),
            c1.rgb,
            0.185 * intensity * w1 * themeScale
          );
          drawSoftGaussianLobe(
            ctx2d,
            cx + effRange * 0.12,
            cy,
            Math.min(effRange * 0.19, cx + pad - 5),
            clampRy(baseHalfH * 0.76),
            pal.haloRGB,
            0.20 * intensity * themeScale
          );
        }
      }
    }

    const allowAmbientSpawn = spawnAmbientParticles !== false;
    if (!reducedMotion && Array.isArray(particles)) {
      const targetParticleCount = (active && allowAmbientSpawn) ? Math.round(BASE_PARTICLE_COUNT * cfg.particleDensity) : 0;
      if (targetParticleCount > 0) {
        while (particles.length < targetParticleCount) {
          const p = createStardustParticle(
            cx + Math.random() * (range * 0.66),
            cy + (Math.random() - 0.5) * ch * 0.96,
            1,
            pal
          );
          p.life = Math.random() * p.maxLife * 0.7;
          particles.push(p);
        }
      }
      if (particles.length > 0) {
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.x += p.vx;
          p.y += p.vy;
          p.life += (active && allowAmbientSpawn) ? 1 : 3.5;
          p.phase += p.twinkle;

          const dx = p.x - cx;
          const dy = p.y - cy;
          const maxY = Math.min(maxSoftRy * 0.88, ch * 0.52 + Math.max(0, dx) * Math.tan(halfRad * 1.05));

          if (p.life >= p.maxLife || dx > range || dx < -4 || Math.abs(dy) > maxY * 1.25 || (!active && beamAlpha < 0.04)) {
            particles.splice(i, 1);
            continue;
          }

          const distFade = Math.max(0, 1 - dx / range);
          const edgeFade = Math.max(0, 1 - Math.abs(dy) / (maxY * 1.15));
          const lifeFade = Math.sin((p.life / p.maxLife) * Math.PI);
          const twinkle = 0.52 + 0.48 * Math.sin(p.phase);
          const a = Math.min(0.88, p.alpha * distFade * edgeFade * lifeFade * twinkle * intensity * (isDark ? 0.92 : 0.68));

          if (a > 0.02) {
            ctx2d.fillStyle = `rgba(${p.color}, ${a.toFixed(3)})`;
            ctx2d.beginPath();
            ctx2d.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx2d.fill();
          }
        }
      }
    }

    if (lineAlpha > TYPING_PREDICTION_FX_IDLE_EPSILON) {
      const primaryRgb = resolvePrimaryBeamRgb(palDef, pal);
      const lineSpan = Math.max(88, Math.min(range * 1.02, Math.max(88, overlayW - cx - 4)));
      const lineStartX = Math.max(2, cx - 10);
      const lineEndX = Math.min(overlayW - 2, cx + lineSpan);
      const actualSpan = lineEndX - lineStartX;
      if (actualSpan > 16) {
        const yCrisp = Math.round(lineY) + 0.5;
        const peakStop = clampNum((cx - lineStartX + actualSpan * 0.16) / actualSpan, 0.12, 0.36, 0.20);
        const linePower = brightnessScale * lineAlpha * (isDark ? 0.62 : 0.46);

        const softGrad = ctx2d.createLinearGradient(lineStartX, yCrisp, lineEndX, yCrisp);
        if (palDef?.isMulti) {
          const mMul = isDark ? 0.26 : 0.62;
          softGrad.addColorStop(0.0, 'rgba(37, 99, 235, 0)');
          softGrad.addColorStop(peakStop, `rgba(37, 99, 235, ${Math.min(0.65, linePower * mMul).toFixed(3)})`);
          softGrad.addColorStop(Math.min(0.54, peakStop + 0.20), `rgba(234, 67, 53, ${Math.min(0.65, linePower * mMul * 1.05).toFixed(3)})`);
          softGrad.addColorStop(Math.min(0.76, peakStop + 0.42), `rgba(245, 130, 0, ${Math.min(0.60, linePower * mMul * 0.95).toFixed(3)})`);
          softGrad.addColorStop(Math.min(0.92, peakStop + 0.60), `rgba(16, 163, 74, ${Math.min(0.55, linePower * mMul * 0.80).toFixed(3)})`);
          softGrad.addColorStop(1.0, 'rgba(16, 163, 74, 0)');
        } else {
          softGrad.addColorStop(0.0, `rgba(${primaryRgb}, 0)`);
          softGrad.addColorStop(peakStop, `rgba(${primaryRgb}, ${(linePower * 0.24).toFixed(3)})`);
          softGrad.addColorStop(Math.min(0.92, peakStop + 0.34), `rgba(${primaryRgb}, ${(linePower * 0.09).toFixed(3)})`);
          softGrad.addColorStop(1.0, `rgba(${primaryRgb}, 0)`);
        }
        ctx2d.fillStyle = softGrad;
        ctx2d.fillRect(lineStartX, yCrisp - 1.5, actualSpan, 3);

        const crispGrad = ctx2d.createLinearGradient(lineStartX, yCrisp, lineEndX, yCrisp);
        if (palDef?.isMulti) {
          const boost = isDark ? 1.05 : 1.95;
          crispGrad.addColorStop(0.0, 'rgba(37, 99, 235, 0)');
          crispGrad.addColorStop(Math.max(0.05, peakStop * 0.55), `rgba(37, 99, 235, ${Math.min(0.92, linePower * 0.80 * boost).toFixed(3)})`);
          crispGrad.addColorStop(peakStop, `rgba(37, 99, 235, ${Math.min(0.96, linePower * 1.05 * boost).toFixed(3)})`);
          crispGrad.addColorStop(Math.min(0.54, peakStop + 0.20), `rgba(234, 67, 53, ${Math.min(0.96, linePower * 1.02 * boost).toFixed(3)})`);
          crispGrad.addColorStop(Math.min(0.76, peakStop + 0.42), `rgba(245, 130, 0, ${Math.min(0.92, linePower * 0.90 * boost).toFixed(3)})`);
          crispGrad.addColorStop(Math.min(0.92, peakStop + 0.60), `rgba(16, 163, 74, ${Math.min(0.86, linePower * 0.72 * boost).toFixed(3)})`);
          crispGrad.addColorStop(1.0, 'rgba(16, 163, 74, 0)');
        } else {
          crispGrad.addColorStop(0.0, `rgba(${primaryRgb}, 0)`);
          crispGrad.addColorStop(Math.max(0.05, peakStop * 0.55), `rgba(${primaryRgb}, ${(linePower * 0.68).toFixed(3)})`);
          crispGrad.addColorStop(peakStop, `rgba(${isDark ? pal.haloRGB : primaryRgb}, ${Math.min(0.88, linePower * 1.05).toFixed(3)})`);
          crispGrad.addColorStop(Math.min(0.86, peakStop + 0.28), `rgba(${primaryRgb}, ${(linePower * 0.44).toFixed(3)})`);
          crispGrad.addColorStop(Math.min(0.95, peakStop + 0.56), `rgba(${primaryRgb}, ${(linePower * 0.14).toFixed(3)})`);
          crispGrad.addColorStop(1.0, `rgba(${primaryRgb}, 0)`);
        }
        ctx2d.fillStyle = crispGrad;
        ctx2d.fillRect(lineStartX, yCrisp - 0.5, actualSpan, 1);
      }
    }

    if (!reducedMotion && sweepAnim) {
      const t = (now - sweepAnim.startTime) / sweepAnim.duration;
      if (t >= 0 && t < 1) {
        const ease = 1 - Math.pow(1 - t, 3);
        const sx = sweepAnim.startX + (sweepAnim.endX - sweepAnim.startX) * ease;
        const a = Math.sin(t * Math.PI) * 0.68 * themeScale;
        drawSoftGaussianLobe(ctx2d, sx, sweepAnim.y, 26, Math.max(12, sweepAnim.h * 0.72), pal.haloRGB, a);
      }
    }

    ctx2d.restore();

    if (beamAlpha > TYPING_PREDICTION_FX_IDLE_EPSILON) {
      ctx2d.save();
      const breathe = reducedMotion ? 0.92 : (0.86 + 0.14 * Math.sin(now * 0.0042));
      ctx2d.globalAlpha = Math.min(1, (breathe + keystrokeEnergy * 0.18) * beamAlpha * Math.min(1.08, brightnessScale));
      ctx2d.shadowColor = pal.glow;
      ctx2d.shadowBlur = isDark ? 12 : 7;
      ctx2d.fillStyle = pal.core;

      const barW = 1.9;
      const barH = Math.max(ch, 18);
      ctx2d.beginPath();
      if (typeof ctx2d.roundRect === 'function') {
        ctx2d.roundRect(cx - barW / 2, cy - barH / 2, barW, barH, 1);
      } else {
        ctx2d.rect(cx - barW / 2, cy - barH / 2, barW, barH);
      }
      ctx2d.fill();
      ctx2d.restore();
    }
  }

  function createEditorSession(editorEl, ctxDeps) {
    const { doc, win, getConfig, getThemeDark, getReducedMotion, isGloballyPaused, onFrameRendered } = ctxDeps;
    const isHostPaused = typeof ctxDeps.isHostPaused === 'function' ? ctxDeps.isHostPaused : () => false;
    const isLiteModeSuspended = typeof ctxDeps.isLiteModeSuspended === 'function'
      ? ctxDeps.isLiteModeSuspended
      : () => Boolean(doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true');
    const hostParent = editorEl.parentElement || doc.body;
    const mirrorState = { mirrorEl: null };

    const layerEl = doc.createElement('div');
    layerEl.className = 'ag-typing-fx-layer';
    layerEl.setAttribute('data-ag-typing-fx', 'layer');
    layerEl.setAttribute('aria-hidden', 'true');
    layerEl.style.pointerEvents = 'none';

    let canvasEl = null;
    let ctx2d = null;

    const ghostOverlayEl = doc.createElement('div');
    ghostOverlayEl.className = 'ag-typing-fx-ghost-overlay';
    ghostOverlayEl.setAttribute('data-ag-typing-fx', 'ghost-overlay');
    ghostOverlayEl.setAttribute('aria-hidden', 'true');
    ghostOverlayEl.hidden = true;
    const ghostTextEl = doc.createElement('span');
    ghostTextEl.className = 'ag-typing-fx-ghost-text';
    ghostTextEl.setAttribute('data-ag-typing-fx', 'ghost-text');
    const ghostTabEl = doc.createElement('span');
    ghostTabEl.className = 'ag-typing-fx-ghost-tab';
    ghostTabEl.setAttribute('data-ag-typing-fx', 'ghost-tab');
    ghostTabEl.textContent = 'Tab';
    ghostTabEl.hidden = true;
    ghostOverlayEl.appendChild(ghostTextEl);
    ghostOverlayEl.appendChild(ghostTabEl);
    layerEl.appendChild(ghostOverlayEl);

    function ensureCanvasAttached() {
      if (isLiteModeSuspended() || !getConfig().enabled) return null;
      if (canvasEl && canvasEl.isConnected !== false && canvasEl.parentNode === layerEl) return canvasEl;
      if (!canvasEl) {
        canvasEl = doc.createElement('canvas');
        canvasEl.className = 'ag-typing-fx-canvas';
        canvasEl.setAttribute('data-ag-typing-fx', 'canvas');
        canvasEl.setAttribute('aria-hidden', 'true');
        canvasEl.style.pointerEvents = 'none';
      }
      if (canvasEl.parentNode !== layerEl) {
        if (layerEl.firstChild && typeof layerEl.insertBefore === 'function') {
          layerEl.insertBefore(canvasEl, layerEl.firstChild);
        } else {
          layerEl.appendChild(canvasEl);
        }
      }
      if (!ctx2d && typeof canvasEl.getContext === 'function') {
        ctx2d = canvasEl.getContext('2d');
      }
      return canvasEl;
    }

    function detachAndZeroCanvas() {
      if (canvasEl) {
        try {
          canvasEl.width = 0;
          canvasEl.height = 0;
        } catch { }
        try { canvasEl.remove?.(); } catch { }
        canvasEl = null;
      }
      ctx2d = null;
    }

    let addedHostRelativeClass = false;
    try {
      if (hostParent && hostParent !== doc.body && hostParent !== doc.documentElement) {
        const hostPos = (win && typeof win.getComputedStyle === 'function')
          ? String(win.getComputedStyle(hostParent)?.position || '').trim().toLowerCase()
          : '';
        if (!hostPos || hostPos === 'static') {
          hostParent.classList?.add?.('ag-tfx-host-relative');
          addedHostRelativeClass = true;
        }
      }
    } catch { }
    hostParent.appendChild(layerEl);
    ensureCanvasAttached();

    let disposed = false;
    let isFocused = (doc.activeElement === editorEl) || Boolean(editorEl.contains?.(doc.activeElement));
    let isComposing = false;
    let lastCompositionEndAt = 0;
    let currentPrediction = { hasPrediction: false, text: '', nodes: [], rect: null };
    let externalPrediction = { hasPrediction: false, text: '', mode: '', source: '' };
    let maskedNodes = new Set();
    let pendingAccept = null;

    const targetPos = { x: 8, y: 20, h: 20 };
    const renderPos = { x: 8, y: 20, h: 20 };
    let lastCaretMeasure = null;
    let lastLineY = 20;
    let caretVisibleInViewport = true;

    let beamAlpha = 0;
    let lineAlpha = 0;
    let revealProgress = 0;
    let revealStart = 0;
    let keystrokeEnergy = 0;
    let sweepAnim = null;
    let rafId = null;
    let canvasReclaimTimerId = null;
    let canvasBufferDirty = false;
    let canvasReclaimed = false;
    let staticReducedFrameDrawn = false;
    let overlayW = 0;
    let overlayH = 0;
    let lastDpr = 1;
    let origEditorMinHeight = '';
    let naturalEditorHeight = 0;
    let appliedEditorMinHeight = 0;
    let origHostParentMaxHeight = '';
    let origHostParentOverflowY = '';
    let hostParentClipRelaxed = false;
    const particles = [];

    const metrics = {
      framesRendered: 0,
      idleFrames: 0,
      rafRunning: false,
      sweepsTriggered: 0,
      imeSuppressedCount: 0,
      chatFlowSkippedMutations: 0,
      siblingLayoutTriggers: 0,
      caretSyncCount: 0,
      canvasReclaimCount: 0,
      lastDpr: 1,
      lastCanvasWidth: 0,
      lastCanvasHeight: 0
    };

    const nowMs = () => {
      if (win?.performance && typeof win.performance.now === 'function') return win.performance.now();
      return Date.now();
    };

    const scheduleRaf = (fn) => {
      if (win && typeof win.requestAnimationFrame === 'function') return win.requestAnimationFrame(fn);
      return setTimeout(() => fn(nowMs()), 16);
    };

    const cancelRaf = (id) => {
      if (id === null || id === undefined) return;
      if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id);
      else clearTimeout(id);
    };

    const setTimer = (fn, ms) => (
      win && typeof win.setTimeout === 'function' ? win.setTimeout(fn, ms) : setTimeout(fn, ms)
    );

    const clearTimer = (id) => {
      if (id === null || id === undefined) return;
      if (win && typeof win.clearTimeout === 'function') win.clearTimeout(id);
      else clearTimeout(id);
    };

    function cancelCanvasReclaimTimer() {
      if (canvasReclaimTimerId !== null) {
        clearTimer(canvasReclaimTimerId);
        canvasReclaimTimerId = null;
      }
    }

    function reclaimOffscreenCanvasBuffer() {
      canvasReclaimTimerId = null;
      if (disposed || isFocused || rafId !== null) return;
      if (!canvasEl) {
        canvasBufferDirty = true;
        canvasReclaimed = true;
        metrics.lastCanvasWidth = 0;
        metrics.lastCanvasHeight = 0;
        return;
      }
      if (
        beamAlpha > TYPING_PREDICTION_FX_IDLE_EPSILON
        || lineAlpha > TYPING_PREDICTION_FX_IDLE_EPSILON
        || particles.length > 0
        || sweepAnim !== null
      ) {
        return;
      }
      if (canvasEl.width !== 1 || canvasEl.height !== 1) {
        canvasEl.width = 1;
        canvasEl.height = 1;
      }
      canvasBufferDirty = true;
      canvasReclaimed = true;
      metrics.lastCanvasWidth = 1;
      metrics.lastCanvasHeight = 1;
      metrics.canvasReclaimCount += 1;
    }

    function scheduleCanvasReclaimIfIdle() {
      if (disposed || isFocused || rafId !== null) return;
      if (!canvasEl) return;
      if (canvasReclaimed && canvasEl.width === 1 && canvasEl.height === 1) return;
      if (
        beamAlpha > TYPING_PREDICTION_FX_IDLE_EPSILON
        || lineAlpha > TYPING_PREDICTION_FX_IDLE_EPSILON
        || particles.length > 0
        || sweepAnim !== null
      ) {
        return;
      }
      cancelCanvasReclaimTimer();
      canvasReclaimTimerId = setTimer(reclaimOffscreenCanvasBuffer, TYPING_PREDICTION_FX_CANVAS_RECLAIM_DELAY_MS);
    }

    function getThemePalette() {
      const cfg = getConfig();
      const palDef = resolveTypingPredictionPalette(cfg.palette);
      const isDark = getThemeDark();
      return { def: palDef, theme: isDark ? palDef.dark : palDef.light, isDark };
    }

    function resolveClipShellElement() {
      try {
        const containsStatusBar = (node) => Boolean(node?.querySelector?.('#composer-status-bar, .ag-csb-pane-clone'));
        const getRad = (node) => {
          if (!node || !win || typeof win.getComputedStyle !== 'function') return 0;
          const cs = win.getComputedStyle(node);
          const v = parseFloat(String(cs?.borderTopLeftRadius || cs?.borderRadius || '0'));
          return Number.isFinite(v) ? v : 0;
        };
        const comp = editorEl.closest?.('.surface-composer-card, .surface-composer, [data-testid="composer"], [data-testid="agent-input-box"]');
        if (comp && !containsStatusBar(comp) && getRad(comp) >= 4) {
          return comp;
        }
        let cur = editorEl.parentElement;
        let best = null;
        let hops = 0;
        while (cur && hops < 5 && cur !== doc.body && cur !== doc.documentElement) {
          if (containsStatusBar(cur)) break;
          if (getRad(cur) >= 6) best = cur;
          cur = cur.parentElement;
          hops += 1;
        }
        return best || comp || editorEl;
      } catch {
        return editorEl;
      }
    }

    let lastLayerStyleKey = '';
    function readLayerGeometrySnapshot() {
      if (disposed || !editorEl.isConnected) return null;
      const edRect = getCachedBoundingClientRect(editorEl, win);
      if (!edRect || edRect.width <= 0 || edRect.height <= 0) return null;
      let needHostRelative = false;
      try {
        if (hostParent && hostParent !== doc.body && hostParent !== doc.documentElement && win && typeof win.getComputedStyle === 'function') {
          const hpPos = String(win.getComputedStyle(hostParent)?.position || '').trim().toLowerCase();
          if (!hpPos || hpPos === 'static') {
            needHostRelative = true;
          }
        }
      } catch { }
      const offsetRef = (!needHostRelative && layerEl.offsetParent && typeof layerEl.offsetParent.getBoundingClientRect === 'function')
        ? layerEl.offsetParent
        : hostParent;
      const parentRect = (offsetRef && typeof offsetRef.getBoundingClientRect === 'function')
        ? getCachedBoundingClientRect(offsetRef, win)
        : { left: 0, top: 0 };
      const refCs = (offsetRef && win && typeof win.getComputedStyle === 'function')
        ? win.getComputedStyle(offsetRef)
        : null;
      const refBorderLeft = parseCssPx(refCs?.borderLeftWidth, 0);
      const refBorderTop = parseCssPx(refCs?.borderTopWidth, 0);

      const relLeft = edRect.left - ((parentRect?.left || 0) + refBorderLeft);
      const relTop = edRect.top - ((parentRect?.top || 0) + refBorderTop);

      let clipVal = '';
      try {
        const clipShell = resolveClipShellElement();
        const shellRect = (clipShell && typeof clipShell.getBoundingClientRect === 'function')
          ? getCachedBoundingClientRect(clipShell, win)
          : null;
        if (shellRect && shellRect.width > 0 && shellRect.height > 0) {
          const sCs = (win && typeof win.getComputedStyle === 'function') ? win.getComputedStyle(clipShell) : null;
          const bt = Math.max(1, parseCssPx(sCs?.borderTopWidth, 0));
          const br = Math.max(1, parseCssPx(sCs?.borderRightWidth, 0));
          const bb = Math.max(1, parseCssPx(sCs?.borderBottomWidth, 0));
          const bl = Math.max(1, parseCssPx(sCs?.borderLeftWidth, 0));
          const rawRad = parseCssPx(sCs?.borderTopLeftRadius || sCs?.borderRadius, 0);
          const innerRad = Math.max(0, rawRad - Math.max(bt, bl));
          const clipTop = (shellRect.top + bt) - edRect.top;
          const clipRight = edRect.right - (shellRect.right - br);
          const clipBottom = edRect.bottom - (shellRect.bottom - bb);
          const clipLeft = (shellRect.left + bl) - edRect.left;
          clipVal = `inset(${clipTop.toFixed(1)}px ${clipRight.toFixed(1)}px ${clipBottom.toFixed(1)}px ${clipLeft.toFixed(1)}px round ${innerRad.toFixed(1)}px)`;
        }
      } catch { }

      const nextStyleKey = `${relLeft.toFixed(1)}|${relTop.toFixed(1)}|${edRect.width.toFixed(1)}|${edRect.height.toFixed(1)}|${clipVal}`;
      const pad = TYPING_PREDICTION_FX_CANVAS_PAD;
      const rawDpr = Number(win?.devicePixelRatio) || 1;
      const dpr = Math.min(Math.max(rawDpr, 1), TYPING_PREDICTION_FX_MAX_DPR);
      const w = Math.max(1, Math.round((edRect.width + pad * 2) * dpr));
      const h = Math.max(1, Math.round((edRect.height + pad * 2) * dpr));

      return {
        edRect,
        needHostRelative,
        relLeft,
        relTop,
        clipVal,
        nextStyleKey,
        pad,
        dpr,
        canvasW: w,
        canvasH: h
      };
    }

    function applyLayerGeometryPatch(snap) {
      if (!snap || disposed) return null;
      const { edRect, needHostRelative, relLeft, relTop, clipVal, nextStyleKey, pad, dpr, canvasW: w, canvasH: h } = snap;
      if (needHostRelative && hostParent) {
        hostParent.classList?.add?.('ag-tfx-host-relative');
        addedHostRelativeClass = true;
      }
      if (nextStyleKey !== lastLayerStyleKey) {
        lastLayerStyleKey = nextStyleKey;
        layerEl.style.left = `${relLeft}px`;
        layerEl.style.top = `${relTop}px`;
        layerEl.style.width = `${edRect.width}px`;
        layerEl.style.height = `${edRect.height}px`;
        if (clipVal) {
          layerEl.style.clipPath = clipVal;
          layerEl.style.webkitClipPath = clipVal;
        }
      }

      overlayW = edRect.width;
      overlayH = edRect.height;
      const dprChanged = dpr !== lastDpr;
      lastDpr = dpr;
      metrics.lastDpr = dpr;

      if (isLiteModeSuspended() || !getConfig().enabled) {
        if (canvasEl) {
          detachAndZeroCanvas();
        }
        canvasBufferDirty = true;
        canvasReclaimed = true;
        metrics.lastCanvasWidth = 0;
        metrics.lastCanvasHeight = 0;
        return edRect;
      }

      const activeCanvas = ensureCanvasAttached();
      if (!activeCanvas) {
        metrics.lastCanvasWidth = 0;
        metrics.lastCanvasHeight = 0;
        return edRect;
      }

      metrics.lastCanvasWidth = w;
      metrics.lastCanvasHeight = h;

      if (canvasBufferDirty || activeCanvas.width !== w || activeCanvas.height !== h || dprChanged) {
        if (activeCanvas.width !== w || activeCanvas.height !== h) {
          activeCanvas.width = w;
          activeCanvas.height = h;
        }
        if (ctx2d && typeof ctx2d.setTransform === 'function') {
          ctx2d.setTransform(dpr, 0, 0, dpr, pad * dpr, pad * dpr);
        }
        canvasBufferDirty = false;
        canvasReclaimed = false;
      }
      return edRect;
    }

    function syncLayerGeometry() {
      const snap = readLayerGeometrySnapshot();
      return snap ? applyLayerGeometryPatch(snap) : null;
    }

    function shouldEmitBeam() {
      const cfg = getConfig();
      if (!cfg.enabled) return false;
      if (isGloballyPaused()) return false;
      if (!isFocused) return false;
      if (!caretVisibleInViewport) return false;
      if (cfg.triggerMode === 'prediction-only') {
        return !isComposing && currentPrediction.hasPrediction;
      }
      return true;
    }

    let lastAppliedGhostTop = 0;
    const cachedMaskNodeOffsets = typeof WeakMap === 'function' ? new WeakMap() : null;

    function preReadNativeMaskNodeOffsets(nodes, edRect) {
      if (!cachedMaskNodeOffsets || !nodes || !edRect) return;
      for (const node of nodes) {
        if (!node || node === ghostOverlayEl) continue;
        const nodeRect = getCachedBoundingClientRect(node, win);
        if (nodeRect) {
          cachedMaskNodeOffsets.set(node, {
            dx: nodeRect.left - edRect.left,
            dy: nodeRect.top - edRect.top
          });
        }
      }
    }

    function clearAllMaskedNodes(instant = false) {
      if (maskedNodes.size === 0) return;
      clearNativePredictionMaskOnNodes(maskedNodes, instant);
      maskedNodes.clear();
    }

    function syncPredictionMaskVars(instantClear = false) {
      const cfg = getConfig();
      const activePred = !disposed && cfg.enabled && !isGloballyPaused() && !isComposing && currentPrediction.hasPrediction;
      if (!activePred) {
        clearAllMaskedNodes(instantClear);
        return;
      }
      const nextSet = new Set(currentPrediction.nodes);
      for (const prevNode of Array.from(maskedNodes)) {
        if (!nextSet.has(prevNode)) {
          clearNativePredictionMaskOnNodes([prevNode], instantClear);
          maskedNodes.delete(prevNode);
        }
      }
      const { theme } = getThemePalette();
      const spreadDeg = BASE_SPREAD_DEG * cfg.beamSpread;
      const effLen = Math.max(52, cfg.beamRange * Math.max(0.24, revealProgress || 1));
      const ry = Math.max(38, Math.tan(((spreadDeg * Math.PI) / 180) * 0.5) * effLen * (0.95 + BASE_REVEAL_SOFTNESS * 0.45));
      const softScale = (0.92 + BASE_REVEAL_SOFTNESS * 0.30).toFixed(2);
      const softMid = Math.round(28 + (1 - BASE_REVEAL_SOFTNESS) * 26);
      const softFar = Math.round(64 + (1 - BASE_REVEAL_SOFTNESS) * 22);
      const reduced = getReducedMotion();

      for (const node of nextSet) {
        maskedNodes.add(node);
        let relX = targetPos.x;
        let relY = targetPos.y;
        if (node === ghostOverlayEl) {
          relX = targetPos.x;
          relY = targetPos.y - lastAppliedGhostTop;
        } else {
          let offsetPair = cachedMaskNodeOffsets ? cachedMaskNodeOffsets.get(node) : null;
          if (!offsetPair) {
            const nodeRect = getCachedBoundingClientRect(node, win);
            const edRect = getCachedBoundingClientRect(editorEl, win);
            if (nodeRect && edRect) {
              offsetPair = { dx: nodeRect.left - edRect.left, dy: nodeRect.top - edRect.top };
              if (cachedMaskNodeOffsets) cachedMaskNodeOffsets.set(node, offsetPair);
            }
          }
          if (offsetPair) {
            relX = targetPos.x - offsetPair.dx;
            relY = targetPos.y - offsetPair.dy;
          }
        }
        try {
          node.setAttribute?.('data-ag-typing-fx-ghost', 'true');
          if (node.style && typeof node.style.setProperty === 'function') {
            node.style.setProperty('--ag-tfx-cx', `${relX.toFixed(1)}px`);
            node.style.setProperty('--ag-tfx-cy', `${relY.toFixed(1)}px`);
            node.style.setProperty('--ag-tfx-beam-len', `${effLen.toFixed(1)}px`);
            node.style.setProperty('--ag-tfx-beam-ry', `${ry.toFixed(1)}px`);
            node.style.setProperty('--ag-tfx-soft-scale', softScale);
            node.style.setProperty('--ag-tfx-soft-mid', `${softMid}%`);
            node.style.setProperty('--ag-tfx-soft-far', `${softFar}%`);
            node.style.setProperty('--ag-tfx-ghost-opacity', String(cfg.ghostOpacity.toFixed(2)));
            node.style.setProperty('--ag-tfx-ghost-glow', reduced ? 'none' : theme.ghostGlow);
          }
        } catch { }
      }
    }

    function createStardust(x, y, speedMul = 1, themePal = null) {
      return createStardustParticle(x, y, speedMul, themePal || getThemePalette().theme);
    }

    function spawnKeystrokeSparks() {
      const cfg = getConfig();
      if (!cfg.enabled || cfg.particleDensity <= 0 || getReducedMotion() || !shouldEmitBeam()) return;
      const { theme } = getThemePalette();
      const sparkCount = Math.max(1, Math.round(3 * Math.min(cfg.particleDensity, 1.5)));
      for (let i = 0; i < sparkCount; i++) {
        particles.push(createStardust(
          renderPos.x + 2,
          renderPos.y + (Math.random() - 0.5) * renderPos.h * 0.8,
          1.65,
          theme
        ));
      }
    }

    function triggerCrystallizeSweep(startX, endX, y, h) {
      const cfg = getConfig();
      if (!cfg.enabled || !cfg.acceptSweep || getReducedMotion()) return false;
      const resolvedEndX = Math.max(startX + 46, endX);
      sweepAnim = {
        startX,
        endX: resolvedEndX,
        y,
        h,
        startTime: nowMs(),
        duration: TYPING_PREDICTION_FX_SWEEP_MS
      };
      metrics.sweepsTriggered += 1;
      keystrokeEnergy = 1.0;
      if (cfg.particleDensity > 0) {
        const { theme } = getThemePalette();
        const burstCount = Math.max(4, Math.round(16 * Math.min(cfg.particleDensity, 1.5)));
        for (let i = 0; i < burstCount; i++) {
          particles.push(createStardust(
            startX + Math.random() * Math.min(200, Math.max(40, resolvedEndX - startX)),
            y + (Math.random() - 0.5) * h * 0.9,
            1.5 + Math.random() * 1.4,
            theme
          ));
        }
      }
      ensureLoopRunning();
      return true;
    }

    function restoreEditorMinHeight() {
      let changed = false;
      try {
        if (editorEl.getAttribute?.('data-ag-tfx-expanded') === 'true' || appliedEditorMinHeight > 0) {
          const hasSharedOrig = editorEl.hasAttribute?.('data-ag-orig-inline-min-height');
          const origMinH = hasSharedOrig
            ? (editorEl.getAttribute?.('data-ag-orig-inline-min-height') ?? '')
            : origEditorMinHeight;
          if (editorEl.style) {
            if (origMinH) {
              if (typeof editorEl.style.setProperty === 'function') editorEl.style.setProperty('min-height', origMinH);
              else editorEl.style.minHeight = origMinH;
            } else if (typeof editorEl.style.removeProperty === 'function') {
              editorEl.style.removeProperty('min-height');
            } else {
              editorEl.style.minHeight = '';
            }
          }
          editorEl.removeAttribute?.('data-ag-tfx-expanded');
          if (editorEl.getAttribute?.('data-ag-np-expanded') !== 'true') {
            editorEl.removeAttribute?.('data-ag-orig-inline-min-height');
          }
          appliedEditorMinHeight = 0;
          naturalEditorHeight = 0;
          invalidateCachedRect(editorEl);
          changed = true;
        }
        if (hostParentClipRelaxed && hostParent?.style) {
          if (origHostParentMaxHeight) hostParent.style.maxHeight = origHostParentMaxHeight;
          else if (typeof hostParent.style.removeProperty === 'function') hostParent.style.removeProperty('max-height');
          else hostParent.style.maxHeight = '';
          hostParentClipRelaxed = false;
          invalidateCachedRect(hostParent);
          changed = true;
        }
      } catch { }
      return changed;
    }

    let lastGhostStateKey = '';
    let lastGhostMeasureKey = '';
    let cachedGhostContentH = 0;

    function isHostVoiceInputActive() {
      try {
        const composerRoot = editorEl.closest?.('.surface-composer-card, .surface-composer, [data-testid="composer"], [data-testid="agent-input-box"]') || hostParent;
        if (!composerRoot || typeof composerRoot.querySelector !== 'function') return false;
        const cTid = composerRoot.getAttribute?.('data-testid');
        if (
          composerRoot === doc?.body
          || composerRoot === doc?.documentElement
          || cTid === 'conversation-view'
          || cTid === 'message-list'
        ) {
          return false;
        }
        const activeRecordingNode = composerRoot.querySelector(
          '[data-state="listening"], [data-state="recording"], [data-recording="true"], button[aria-pressed="true"][aria-label*="\u8BED\u97F3"], button[aria-pressed="true"][aria-label*="voice" i], button[aria-pressed="true"][title*="Dictate" i]'
        );
        return Boolean(activeRecordingNode);
      } catch {
        return false;
      }
    }

    function dropStaleFollowup() {
      if (!externalPrediction.hasPrediction) return false;
      if (isHostVoiceInputActive()) {
        externalPrediction = { hasPrediction: false, text: '', mode: '', source: '' };
        return true;
      }
      if (externalPrediction.mode !== 'followup') return false;
      const draft = rootScope.AGTypingPredictor?.readEditorText?.(editorEl) ?? getEditorPlainText(editorEl);
      if (!draft.trim()) return false;
      externalPrediction = { hasPrediction: false, text: '', mode: '', source: '' };
      return true;
    }

    function instantHideGhostOverlay() {
      ghostOverlayEl.setAttribute?.('data-ag-tfx-instant-hide', 'true');
      ghostOverlayEl.style.transition = 'none';
      ghostOverlayEl.style.animation = 'none';
      ghostOverlayEl.style.opacity = '0';
      ghostOverlayEl.style.transform = 'translate3d(0px, 0px, 0px)';
      if (!ghostOverlayEl.hidden) ghostOverlayEl.hidden = true;
      if (ghostTextEl.textContent !== '') ghostTextEl.textContent = '';
      if (!ghostTabEl.hidden) ghostTabEl.hidden = true;
      if (hostParent.classList?.contains?.('ag-tfx-has-followup')) {
        hostParent.classList.remove('ag-tfx-has-followup');
      }
      const restored = restoreEditorMinHeight();
      lastGhostStateKey = '';
      lastGhostMeasureKey = '';
      cachedGhostContentH = 0;
      if (restored) syncLayerGeometry();
    }

    function syncGhostOverlayLayout(preReadTypo = null, instantHide = false) {
      const cfg = getConfig();
      const droppedByVoiceOrDraft = dropStaleFollowup();
      const isFollowupEmpty = externalPrediction.mode === 'followup';
      const canShowExt = Boolean(
        !disposed
        && cfg.predictEnabled
        && !isComposing
        && (caretVisibleInViewport || isFollowupEmpty)
        && externalPrediction.hasPrediction
        && externalPrediction.text
      );
      if (!canShowExt) {
        if (instantHide || droppedByVoiceOrDraft || isComposing) {
          instantHideGhostOverlay();
          return;
        }
        if (!ghostOverlayEl.hidden) ghostOverlayEl.hidden = true;
        if (ghostTextEl.textContent !== '') ghostTextEl.textContent = '';
        if (!ghostTabEl.hidden) ghostTabEl.hidden = true;
        ghostOverlayEl.style.opacity = '0';
        ghostOverlayEl.style.transform = 'translate3d(0px, 0px, 0px)';
        if (hostParent.classList?.contains?.('ag-tfx-has-followup')) {
          hostParent.classList.remove('ag-tfx-has-followup');
        }
        const restored = restoreEditorMinHeight();
        lastGhostStateKey = '';
        lastGhostMeasureKey = '';
        cachedGhostContentH = 0;
        if (restored) syncLayerGeometry();
        return;
      }

      const typo = preReadTypo || readEditorTypography(editorEl, win);
      const lineHeight = typo.lineHeight || Math.round(typo.fontSize * 1.5);
      const padLeft = typo.paddingLeft + (typo.borderLeft || 0);
      const padRight = typo.paddingRight;
      const { theme, isDark } = getThemePalette();
      const reduced = getReducedMotion();

      const fallbackTop = Math.max(0, (typo.paddingTop || 0) + (typo.borderTop || 0));
      const lineTop = isFollowupEmpty && !isFocused
        ? fallbackTop
        : Math.max(0, targetPos.y - lineHeight * 0.5);
      const indentPx = isFollowupEmpty && !isFocused
        ? 0
        : Math.max(0, targetPos.x - padLeft);
      const maxMultiLineH = Math.round(lineHeight * 6);
      const inlineColor = cfg.enabled
        ? `rgba(${theme.ghostRGB}, ${isDark ? '0.92' : '0.88'})`
        : (isDark ? 'rgba(154, 154, 154, 0.90)' : 'rgba(118, 118, 118, 0.90)');
      const opacityStr = String(cfg.ghostOpacity.toFixed(2));
      const nextKey = `${externalPrediction.text}|${lineTop.toFixed(1)}|${indentPx.toFixed(1)}|${overlayW.toFixed(1)}|${appliedEditorMinHeight}|${inlineColor}|${opacityStr}|${isFollowupEmpty ? 1 : 0}|${reduced ? 1 : 0}`;
      if (nextKey === lastGhostStateKey && !ghostOverlayEl.hidden) {
        return;
      }

      const alreadyExpanded = editorEl.getAttribute?.('data-ag-tfx-expanded') === 'true';
      const preWriteMeasuredH = Math.ceil(
        overlayH
        || getCachedBoundingClientRect(editorEl, win)?.height
        || (lineHeight + (typo.paddingTop || 0) + (typo.paddingBottom || 0))
      );

      lastAppliedGhostTop = lineTop;
      ghostOverlayEl.removeAttribute?.('data-ag-tfx-instant-hide');
      ghostOverlayEl.style.fontFamily = typo.fontFamily || '';
      ghostOverlayEl.style.fontSize = typo.fontSizeCss || `${typo.fontSize}px`;
      ghostOverlayEl.style.fontWeight = typo.fontWeight || '400';
      ghostOverlayEl.style.lineHeight = typo.lineHeightCss || `${lineHeight}px`;
      ghostOverlayEl.style.letterSpacing = typo.letterSpacing || '0';
      ghostOverlayEl.style.paddingLeft = `${padLeft}px`;
      ghostOverlayEl.style.paddingRight = `${padRight}px`;
      ghostOverlayEl.style.top = `${lineTop.toFixed(2)}px`;
      ghostOverlayEl.style.left = '0px';
      ghostOverlayEl.style.width = overlayW > 0 ? `${overlayW.toFixed(2)}px` : '100%';
      ghostOverlayEl.style.maxHeight = `${maxMultiLineH}px`;
      ghostOverlayEl.style.textIndent = `${indentPx.toFixed(2)}px`;
      ghostOverlayEl.style.transform = reduced ? 'none' : 'translate3d(0px, 0px, 0px)';
      ghostOverlayEl.style.opacity = opacityStr;
      ghostOverlayEl.style.animation = reduced ? 'none' : '';
      ghostOverlayEl.style.transition = reduced ? 'none' : '';
      ghostOverlayEl.style.setProperty('--ag-tfx-inline-ghost-color', inlineColor);
      ghostOverlayEl.style.setProperty('--ag-tfx-ghost-opacity', opacityStr);
      if (ghostTextEl.textContent !== externalPrediction.text) {
        ghostTextEl.textContent = externalPrediction.text;
      }
      if (ghostTabEl.hidden) ghostTabEl.hidden = false;
      if (ghostOverlayEl.hidden) ghostOverlayEl.hidden = false;

      const measureKey = `${externalPrediction.text}|${Math.round(indentPx)}|${Math.round(overlayW)}|${typo.fontSize}`;
      if (measureKey !== lastGhostMeasureKey || cachedGhostContentH <= 0) {
        cachedGhostContentH = Math.ceil(Number(ghostOverlayEl.scrollHeight) || lineHeight);
        lastGhostMeasureKey = measureKey;
      }
      const ghostContentH = cachedGhostContentH;
      const maxEditorH = Math.round(lineHeight * 6 + (typo.paddingTop || 0) + (typo.paddingBottom || 0) + 4);
      const neededEditorH = Math.min(
        maxEditorH,
        Math.ceil(lineTop + ghostContentH + (typo.paddingBottom || 4) + 2)
      );
      if (!alreadyExpanded) {
        const curInlineMinH = typeof editorEl.style?.getPropertyValue === 'function'
          ? String(editorEl.style.getPropertyValue('min-height') || '').trim()
          : String(editorEl.style?.minHeight || '').trim();
        origEditorMinHeight = editorEl.hasAttribute?.('data-ag-orig-inline-min-height')
          ? String(editorEl.getAttribute('data-ag-orig-inline-min-height') || '')
          : curInlineMinH;
        naturalEditorHeight = preWriteMeasuredH;
      }
      const baseNaturalH = naturalEditorHeight > 0 ? naturalEditorHeight : preWriteMeasuredH;

      if (neededEditorH > baseNaturalH + 2 && ghostContentH > lineHeight + 2) {
        if (Math.abs(neededEditorH - appliedEditorMinHeight) > 1) {
          if (!editorEl.hasAttribute?.('data-ag-orig-inline-min-height')) {
            editorEl.setAttribute?.('data-ag-orig-inline-min-height', origEditorMinHeight);
          }
          if (editorEl.style) editorEl.style.minHeight = `${neededEditorH}px`;
          editorEl.setAttribute?.('data-ag-tfx-expanded', 'true');
          appliedEditorMinHeight = neededEditorH;
          invalidateCachedRect(editorEl);
          try {
            if (hostParent && hostParent !== doc.body && hostParent !== doc.documentElement && typeof win?.getComputedStyle === 'function') {
              const pcs = win.getComputedStyle(hostParent);
              const pMaxH = parseFloat(pcs?.maxHeight || '');
              const needsRelaxMaxH = Number.isFinite(pMaxH) && pMaxH > 0 && pMaxH < neededEditorH + 8;
              if (needsRelaxMaxH) {
                if (!hostParentClipRelaxed) {
                  origHostParentMaxHeight = hostParent.style?.maxHeight || '';
                  hostParentClipRelaxed = true;
                }
                if (hostParent.style) {
                  hostParent.style.maxHeight = `${Math.max(neededEditorH + 16, maxEditorH + 16)}px`;
                  invalidateCachedRect(hostParent);
                }
              }
            }
          } catch { }
          syncLayerGeometry();
        }
      } else if (alreadyExpanded) {
        restoreEditorMinHeight();
        syncLayerGeometry();
      }

      const finalMaxH = Math.min(
        maxMultiLineH,
        Math.max(lineHeight, (overlayH || neededEditorH) - lineTop, ghostContentH + 4)
      );
      ghostOverlayEl.style.maxHeight = `${finalMaxH.toFixed(2)}px`;
      lastGhostStateKey = `${externalPrediction.text}|${lineTop.toFixed(1)}|${indentPx.toFixed(1)}|${overlayW.toFixed(1)}|${appliedEditorMinHeight}|${inlineColor}|${opacityStr}|${isFollowupEmpty ? 1 : 0}|${reduced ? 1 : 0}`;

      const hasFollowupCls = Boolean(hostParent.classList?.contains?.('ag-tfx-has-followup'));
      if (isFollowupEmpty && !hasFollowupCls) {
        hostParent.classList?.add?.('ag-tfx-has-followup');
      } else if (!isFollowupEmpty && hasFollowupCls) {
        hostParent.classList?.remove?.('ag-tfx-has-followup');
      }
    }

    function readPredictionCandidateSnapshot(edRectForMask = null) {
      if (disposed || isComposing) {
        return { suppressed: true, nextPred: { hasPrediction: false, text: '', nodes: [], rect: null } };
      }
      const cfg = getConfig();
      const dropped = dropStaleFollowup();
      const useExternal = Boolean(cfg.predictEnabled && externalPrediction.hasPrediction && externalPrediction.text);
      const nextPred = useExternal
        ? {
          hasPrediction: true,
          text: externalPrediction.text,
          nodes: [ghostOverlayEl],
          rect: null
        }
        : detectNativePrediction(editorEl, hostParent, win);
      if (!useExternal && nextPred.hasPrediction && edRectForMask) {
        preReadNativeMaskNodeOffsets(nextPred.nodes, edRectForMask);
      }
      return { suppressed: false, dropped, nextPred };
    }

    function commitPredictionCandidateSnapshot(predSnap, preReadTypo = null, instantHide = false) {
      if (!predSnap || predSnap.suppressed) {
        if (currentPrediction.hasPrediction) {
          currentPrediction = { hasPrediction: false, text: '', nodes: [], rect: null };
          revealProgress = 0;
          clearAllMaskedNodes(true);
        }
        syncGhostOverlayLayout(preReadTypo, true);
        return;
      }
      const prevText = currentPrediction.text;
      const nextPred = predSnap.nextPred;
      currentPrediction = nextPred;
      if (nextPred.hasPrediction) {
        if (nextPred.text !== prevText) {
          revealProgress = 0;
          revealStart = nowMs();
          keystrokeEnergy = Math.min(1, keystrokeEnergy + 0.24);
        }
      } else {
        revealProgress = 0;
      }
      syncGhostOverlayLayout(preReadTypo, instantHide || Boolean(predSnap.dropped));
      syncPredictionMaskVars(instantHide || Boolean(predSnap.dropped));
    }

    function refreshPredictionState(instantHide = false) {
      const edRect = (!disposed && !isComposing && editorEl.isConnected)
        ? getCachedBoundingClientRect(editorEl, win)
        : null;
      const typo = (!disposed && !isComposing) ? readEditorTypography(editorEl, win) : null;
      const predSnap = readPredictionCandidateSnapshot(edRect);
      commitPredictionCandidateSnapshot(predSnap, typo, instantHide);
    }

    function syncEditorFrameState(snap = false, alsoRefreshPrediction = false, instantHide = false) {
      if (disposed) return null;
      if (isHostPaused()) {
        stopLoop();
        scheduleCanvasReclaimIfIdle();
        return null;
      }
      if (isFocused) {
        cancelCanvasReclaimTimer();
      }
      metrics.caretSyncCount += 1;
      const layerSnap = readLayerGeometrySnapshot();
      if (!layerSnap) {
        if (alsoRefreshPrediction) refreshPredictionState(instantHide);
        return null;
      }
      const typo = readEditorTypography(editorEl, win);
      const measured = measureCaretInEditor(editorEl, layerSnap.edRect, win, doc, mirrorState);
      const predSnap = alsoRefreshPrediction ? readPredictionCandidateSnapshot(layerSnap.edRect) : null;
      if (!alsoRefreshPrediction && currentPrediction.hasPrediction && currentPrediction.nodes.length > 0) {
        preReadNativeMaskNodeOffsets(currentPrediction.nodes, layerSnap.edRect);
      }

      if (measured) {
        lastCaretMeasure = measured;
        caretVisibleInViewport = measured.visibleInViewport;
        const lineJumped = Math.abs(measured.y - lastLineY) > 10;
        lastLineY = measured.y;
        targetPos.x = measured.x;
        targetPos.y = measured.y;
        targetPos.h = measured.h;
        if (snap || lineJumped || beamAlpha <= TYPING_PREDICTION_FX_IDLE_EPSILON) {
          renderPos.x = measured.x;
          renderPos.y = measured.y;
          renderPos.h = measured.h;
        }
      }

      applyLayerGeometryPatch(layerSnap);
      if (!measured) {
        if (predSnap) commitPredictionCandidateSnapshot(predSnap, typo, instantHide);
        return null;
      }
      if (predSnap) {
        commitPredictionCandidateSnapshot(predSnap, typo, instantHide);
      } else {
        syncGhostOverlayLayout(typo, instantHide);
        syncPredictionMaskVars(instantHide);
      }
      if (getReducedMotion()) {
        staticReducedFrameDrawn = false;
      }
      const nextSteadySig = `${targetPos.x.toFixed(1)}|${targetPos.y.toFixed(1)}|${targetPos.h.toFixed(1)}|${caretVisibleInViewport ? 1 : 0}|${currentPrediction.hasPrediction ? 1 : 0}|${isFocused ? 1 : 0}`;
      if (
        steadyStaticSig
        && steadyStaticSig === nextSteadySig
        && rafId === null
        && !sweepAnim
        && particles.length === 0
        && keystrokeEnergy === 0
        && beamAlpha >= 0.995
        && !getReducedMotion()
      ) {
        return measured;
      }
      steadyStaticSig = '';
      ensureLoopRunning();
      return measured;
    }

    function measureAndSyncCaret(snap = false) {
      return syncEditorFrameState(snap, false, false);
    }

    function clearCanvas() {
      if (!ctx2d || !canvasEl) return;
      const pad = TYPING_PREDICTION_FX_CANVAS_PAD;
      ctx2d.clearRect(-pad, -pad, (overlayW || canvasEl.width || 1) + pad * 2, (overlayH || canvasEl.height || 1) + pad * 2);
    }

    function schedulePostKeyMeasure() {
      if (disposed || !isFocused || isGloballyPaused() || getReducedMotion()) return;
      scheduleCaretSync({ refresh: true });
    }

    function stopLoop() {
      if (rafId !== null) {
        cancelRaf(rafId);
        rafId = null;
      }
      metrics.rafRunning = false;
    }

    function drawStaticReducedFrame() {
      if (!ctx2d || disposed) return;
      clearCanvas();
      if (!shouldEmitBeam()) return;
      const cfg = getConfig();
      const { def: activeDef, theme: pal, isDark } = getThemePalette();
      renderTypingPredictionBeamFrame(ctx2d, {
        cfg,
        palDef: activeDef,
        pal,
        isDark,
        cx: targetPos.x,
        cy: targetPos.y,
        ch: targetPos.h,
        overlayW,
        overlayH,
        pad: TYPING_PREDICTION_FX_CANVAS_PAD,
        beamAlpha: 1,
        lineAlpha: currentPrediction.hasPrediction ? 1 : 0,
        keystrokeEnergy: 0,
        revealProgress: 1,
        hasPrediction: currentPrediction.hasPrediction,
        particles: null,
        sweepAnim: null,
        now: nowMs(),
        reducedMotion: true,
        active: true
      });
    }

    const TYPING_FX_MIN_FRAME_MS = 15;
    const TYPING_FX_IDLE_SETTLE_MS = 2500;
    let lastRenderedFrameMs = 0;
    let lastInteractiveAtMs = nowMs();
    let steadyStaticSig = '';

    function markInteractiveActivity() {
      cancelCanvasReclaimTimer();
      lastInteractiveAtMs = nowMs();
      steadyStaticSig = '';
    }

    function renderFrame(now) {
      rafId = null;
      if (disposed) {
        metrics.rafRunning = false;
        return;
      }
      if (isGloballyPaused()) {
        beamAlpha = 0;
        lineAlpha = 0;
        particles.length = 0;
        sweepAnim = null;
        clearCanvas();
        metrics.rafRunning = false;
        scheduleCanvasReclaimIfIdle();
        return;
      }
      bumpFrameReadEpoch(win);

      const cfg = getConfig();
      const reduced = getReducedMotion();
      const active = shouldEmitBeam();

      if (reduced) {
        particles.length = 0;
        sweepAnim = null;
        beamAlpha = active ? 1 : 0;
        lineAlpha = (active && currentPrediction.hasPrediction) ? 1 : 0;
        if (active) {
          cancelCanvasReclaimTimer();
          if (canvasBufferDirty) syncLayerGeometry();
        }
        if (!staticReducedFrameDrawn) {
          drawStaticReducedFrame();
          staticReducedFrameDrawn = true;
          metrics.framesRendered += 1;
          onFrameRendered?.(false);
        }
        metrics.rafRunning = false;
        if (!active) scheduleCanvasReclaimIfIdle();
        return;
      }

      if (lastRenderedFrameMs > 0 && (now - lastRenderedFrameMs) >= 0 && (now - lastRenderedFrameMs) < TYPING_FX_MIN_FRAME_MS) {
        metrics.rafRunning = true;
        rafId = scheduleRaf(renderFrame);
        return;
      }
      lastRenderedFrameMs = now;

      const hasWork = active || sweepAnim !== null;
      const targetAlpha = hasWork ? 1 : 0;
      const targetLineAlpha = (active && currentPrediction.hasPrediction) ? 1 : 0;
      if (hasWork) {
        beamAlpha += (targetAlpha - beamAlpha) * 0.24;
      } else {
        beamAlpha *= 0.74;
      }
      if (targetLineAlpha > lineAlpha) {
        lineAlpha += (targetLineAlpha - lineAlpha) * 0.24;
      } else {
        lineAlpha *= 0.76;
      }
      if (Math.abs(targetAlpha - beamAlpha) < TYPING_PREDICTION_FX_IDLE_EPSILON) {
        beamAlpha = targetAlpha;
      }
      if (Math.abs(targetLineAlpha - lineAlpha) < TYPING_PREDICTION_FX_IDLE_EPSILON) {
        lineAlpha = targetLineAlpha;
      }

      if (!hasWork && beamAlpha <= TYPING_PREDICTION_FX_IDLE_EPSILON && lineAlpha <= TYPING_PREDICTION_FX_IDLE_EPSILON && particles.length === 0) {
        beamAlpha = 0;
        lineAlpha = 0;
        clearCanvas();
        metrics.rafRunning = false;
        scheduleCanvasReclaimIfIdle();
        return;
      }

      if (!hasWork) {
        metrics.idleFrames += 1;
      }
      metrics.framesRendered += 1;
      onFrameRendered?.(!hasWork);

      renderPos.x += (targetPos.x - renderPos.x) * 0.42;
      renderPos.y += (targetPos.y - renderPos.y) * 0.42;
      renderPos.h += (targetPos.h - renderPos.h) * 0.42;
      if (Math.abs(targetPos.x - renderPos.x) < 0.25) renderPos.x = targetPos.x;
      if (Math.abs(targetPos.y - renderPos.y) < 0.25) renderPos.y = targetPos.y;
      if (Math.abs(targetPos.h - renderPos.h) < 0.25) renderPos.h = targetPos.h;

      if (currentPrediction.hasPrediction && revealProgress < 1) {
        const t = Math.min(1, Math.max(0, (now - revealStart) / TYPING_PREDICTION_FX_REVEAL_MS));
        revealProgress = 1 - Math.pow(1 - t, 3);
        syncPredictionMaskVars();
      }

      keystrokeEnergy *= 0.90;
      if (keystrokeEnergy < 0.004) keystrokeEnergy = 0;

      if (sweepAnim && (now - sweepAnim.startTime) >= sweepAnim.duration) {
        sweepAnim = null;
      }

      const spawnAmbientParticles = Boolean(
        active
        && cfg.particleDensity > 0
        && (
          (now - lastInteractiveAtMs) < TYPING_FX_IDLE_SETTLE_MS
          || keystrokeEnergy > 0
          || sweepAnim !== null
          || (currentPrediction.hasPrediction && revealProgress < 0.995)
        )
      );

      if (canvasBufferDirty) {
        syncLayerGeometry();
      }

      if (ctx2d && overlayW > 0 && overlayH > 0) {
        const { def: activeDef, theme: pal, isDark } = getThemePalette();
        renderTypingPredictionBeamFrame(ctx2d, {
          cfg,
          palDef: activeDef,
          pal,
          isDark,
          cx: renderPos.x,
          cy: renderPos.y,
          ch: renderPos.h,
          overlayW,
          overlayH,
          pad: TYPING_PREDICTION_FX_CANVAS_PAD,
          beamAlpha,
          lineAlpha,
          keystrokeEnergy,
          revealProgress,
          hasPrediction: currentPrediction.hasPrediction,
          particles,
          sweepAnim,
          now,
          reducedMotion: false,
          active,
          spawnAmbientParticles
        });
      }

      const isSteadyStatic = Boolean(
        active
        && !spawnAmbientParticles
        && !sweepAnim
        && particles.length === 0
        && keystrokeEnergy === 0
        && beamAlpha === targetAlpha
        && lineAlpha === targetLineAlpha
        && renderPos.x === targetPos.x
        && renderPos.y === targetPos.y
        && renderPos.h === targetPos.h
        && (!currentPrediction.hasPrediction || revealProgress >= 0.995)
      );
      if (isSteadyStatic) {
        steadyStaticSig = `${targetPos.x.toFixed(1)}|${targetPos.y.toFixed(1)}|${targetPos.h.toFixed(1)}|${caretVisibleInViewport ? 1 : 0}|${currentPrediction.hasPrediction ? 1 : 0}|${isFocused ? 1 : 0}`;
        metrics.rafRunning = false;
        return;
      }
      steadyStaticSig = '';

      if (hasWork || beamAlpha > TYPING_PREDICTION_FX_IDLE_EPSILON || lineAlpha > TYPING_PREDICTION_FX_IDLE_EPSILON || particles.length > 0) {
        metrics.rafRunning = true;
        rafId = scheduleRaf(renderFrame);
      } else {
        beamAlpha = 0;
        lineAlpha = 0;
        clearCanvas();
        metrics.rafRunning = false;
        scheduleCanvasReclaimIfIdle();
      }
    }

    function ensureLoopRunning() {
      if (disposed) return;
      if (isGloballyPaused()) {
        stopLoop();
        clearCanvas();
        scheduleCanvasReclaimIfIdle();
        return;
      }
      const reduced = getReducedMotion();
      const active = shouldEmitBeam();
      if (reduced) {
        stopLoop();
        particles.length = 0;
        sweepAnim = null;
        beamAlpha = active ? 1 : 0;
        lineAlpha = (active && currentPrediction.hasPrediction) ? 1 : 0;
        if (active) {
          cancelCanvasReclaimTimer();
          if (canvasBufferDirty) syncLayerGeometry();
        }
        if (!staticReducedFrameDrawn) {
          drawStaticReducedFrame();
          staticReducedFrameDrawn = true;
          metrics.framesRendered += 1;
          onFrameRendered?.(false);
        }
        if (!active) scheduleCanvasReclaimIfIdle();
        return;
      }
      if (!active && beamAlpha <= TYPING_PREDICTION_FX_IDLE_EPSILON && particles.length === 0 && !sweepAnim) {
        stopLoop();
        clearCanvas();
        scheduleCanvasReclaimIfIdle();
        return;
      }
      cancelCanvasReclaimTimer();
      if (canvasBufferDirty) syncLayerGeometry();
      if (rafId === null) {
        metrics.rafRunning = true;
        rafId = scheduleRaf(renderFrame);
      }
    }

    function checkPendingAcceptance() {
      if (!pendingAccept) return;
      const elapsed = nowMs() - pendingAccept.ts;
      if (elapsed > TYPING_PREDICTION_FX_ACCEPT_WINDOW_MS) {
        pendingAccept = null;
        return;
      }
      const nextTextLen = getEditorPlainText(editorEl).length;
      const grew = nextTextLen > pendingAccept.prevTextLen;
      const caretAdvanced = targetPos.x > pendingAccept.startX + 4;
      const predConsumed = !currentPrediction.hasPrediction || currentPrediction.text.length < pendingAccept.predText.length;
      if (grew || (caretAdvanced && predConsumed)) {
        const snap = pendingAccept;
        pendingAccept = null;
        triggerCrystallizeSweep(snap.startX, targetPos.x, snap.startY, snap.startH);
      }
    }

    let lastObservedChildCount = editorEl.childNodes ? editorEl.childNodes.length : 0;
    let lastObservedScrollSig = `${Number(editorEl.scrollTop) || 0}:${Number(editorEl.scrollLeft) || 0}`;

    const onFocus = () => {
      isFocused = true;
      cancelCanvasReclaimTimer();
      syncEditorFrameState(true, true, false);
    };

    const onBlur = () => {
      isFocused = false;
      isComposing = false;
      pendingAccept = null;
      cancelCaretSyncRaf();
      const keepFollowupGhost = Boolean(
        externalPrediction.hasPrediction
        && externalPrediction.mode === 'followup'
        && getEditorPlainText(editorEl).trim() === ''
      );
      if (keepFollowupGhost) {
        syncGhostOverlayLayout(null, false);
      } else if (externalPrediction.hasPrediction) {
        externalPrediction = { hasPrediction: false, text: '', mode: '', source: '' };
        syncGhostOverlayLayout(null, true);
      } else {
        restoreEditorMinHeight();
      }
      syncPredictionMaskVars(true);
      if (getReducedMotion()) {
        staticReducedFrameDrawn = false;
      }
      ensureLoopRunning();
    };

    const onCompositionStart = () => {
      isComposing = true;
      pendingAccept = null;
      metrics.imeSuppressedCount += 1;
      if (externalPrediction.hasPrediction) {
        externalPrediction = { hasPrediction: false, text: '', mode: '', source: '' };
      }
      instantHideGhostOverlay();
      clearAllMaskedNodes(true);
      syncEditorFrameState(false, true, true);
    };

    const onCompositionUpdate = () => {
      isComposing = true;
      measureAndSyncCaret(false);
    };

    const onCompositionEnd = () => {
      isComposing = false;
      lastCompositionEndAt = nowMs();
      markInteractiveActivity();
      keystrokeEnergy = Math.min(1, keystrokeEnergy + 0.42);
      syncEditorFrameState(false, true, false);
      spawnKeystrokeSparks();
      ensureLoopRunning();
    };

    let caretSyncRafId = null;
    let caretSyncPendingForce = false;
    let caretSyncPendingRefresh = false;
    let caretSyncPendingAccept = false;
    let caretSyncPendingSparks = false;
    let inputCoalescedInFrame = false;

    function cancelCaretSyncRaf() {
      if (caretSyncRafId !== null) {
        cancelRaf(caretSyncRafId);
        caretSyncRafId = null;
      }
      caretSyncPendingForce = false;
      caretSyncPendingRefresh = false;
      caretSyncPendingAccept = false;
      caretSyncPendingSparks = false;
      inputCoalescedInFrame = false;
    }

    function scheduleCaretSync(opts = {}) {
      if (disposed || !getConfig().enabled || isGloballyPaused()) return;
      if (opts.force) caretSyncPendingForce = true;
      if (opts.refresh) caretSyncPendingRefresh = true;
      if (opts.accept) caretSyncPendingAccept = true;
      if (opts.sparks) caretSyncPendingSparks = true;
      if (caretSyncRafId !== null) return;
      caretSyncRafId = scheduleRaf(() => {
        const force = caretSyncPendingForce;
        const needRefresh = caretSyncPendingRefresh;
        const needAccept = caretSyncPendingAccept;
        const needSparks = caretSyncPendingSparks;
        caretSyncRafId = null;
        caretSyncPendingForce = false;
        caretSyncPendingRefresh = false;
        caretSyncPendingAccept = false;
        caretSyncPendingSparks = false;
        inputCoalescedInFrame = false;
        if (disposed || !getConfig().enabled || isGloballyPaused()) return;
        lastObservedChildCount = editorEl.childNodes ? editorEl.childNodes.length : 0;
        lastObservedScrollSig = `${Number(editorEl.scrollTop) || 0}:${Number(editorEl.scrollLeft) || 0}`;
        bumpFrameReadEpoch(win);
        syncEditorFrameState(force, needRefresh, false);
        if (needSparks && !isComposing) spawnKeystrokeSparks();
        if (needAccept) checkPendingAcceptance();
      });
    }

    const onInput = () => {
      if (disposed || !getConfig().enabled) return;
      if (isGloballyPaused()) {
        stopLoop();
        clearCanvas();
        return;
      }
      markInteractiveActivity();
      if (!isComposing) {
        keystrokeEnergy = Math.min(1, keystrokeEnergy + 0.50);
      }
      inputCoalescedInFrame = true;
      scheduleCaretSync({ refresh: true, accept: true, sparks: !isComposing });
      ensureLoopRunning();
    };

    const onKeyDown = (e) => {
      if (disposed || !getConfig().enabled) return;
      markInteractiveActivity();
      const now = nowMs();
      const inIme = Boolean(e?.isComposing || e?.keyCode === 229 || isComposing || (now - lastCompositionEndAt < TYPING_PREDICTION_FX_IME_GRACE_MS));
      if (inIme) {
        metrics.imeSuppressedCount += 1;
        return;
      }
      const key = e?.key;
      if (key === 'Enter' || key === 'Backspace' || key === 'Delete' || key === 'Home' || key === 'End' || (typeof key === 'string' && key.startsWith('Arrow'))) {
        schedulePostKeyMeasure();
      }
      if (!currentPrediction.hasPrediction) return;
      const cfg = getConfig();
      if (!cfg.enabled || !cfg.acceptSweep) return;
      const isTabAccept = key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
      const isArrowAccept = key === 'ArrowRight' && Boolean(lastCaretMeasure?.atTextEnd !== false);
      if (isTabAccept || isArrowAccept) {
        pendingAccept = {
          startX: targetPos.x,
          startY: targetPos.y,
          startH: targetPos.h,
          prevTextLen: getEditorPlainText(editorEl).length,
          predText: currentPrediction.text,
          ts: now
        };
      }
    };

    const onScrollEvent = () => {
      if (disposed || !getConfig().enabled) return;
      lastObservedScrollSig = `${Number(editorEl.scrollTop) || 0}:${Number(editorEl.scrollLeft) || 0}`;
      bumpFrameReadEpoch(win);
      syncEditorFrameState(false, true, false);
    };

    const onCaretEvent = () => {
      if (disposed || !getConfig().enabled) return;
      if (caretSyncRafId !== null || inputCoalescedInFrame) {
        scheduleCaretSync({ refresh: true, accept: true });
        return;
      }
      syncEditorFrameState(false, true, false);
      checkPendingAcceptance();
    };

    const onSelectionChange = () => {
      if (disposed || !getConfig().enabled || isGloballyPaused()) return;
      if (!isFocused && doc.activeElement !== editorEl && !editorEl.contains?.(doc.activeElement)) return;
      scheduleCaretSync({});
    };

    editorEl.addEventListener?.('focus', onFocus);
    editorEl.addEventListener?.('blur', onBlur);
    editorEl.addEventListener?.('compositionstart', onCompositionStart);
    editorEl.addEventListener?.('compositionupdate', onCompositionUpdate);
    editorEl.addEventListener?.('compositionend', onCompositionEnd);
    editorEl.addEventListener?.('input', onInput);
    editorEl.addEventListener?.('keydown', onKeyDown);
    editorEl.addEventListener?.('keyup', onCaretEvent);
    editorEl.addEventListener?.('click', onCaretEvent);
    editorEl.addEventListener?.('scroll', onScrollEvent, { passive: true });
    doc.addEventListener?.('selectionchange', onSelectionChange);

    let resizeObserver = null;
    if (win && typeof win.ResizeObserver === 'function') {
      try {
        resizeObserver = new win.ResizeObserver(() => {
          if (disposed || !getConfig().enabled || isGloballyPaused()) return;
          if (doc?.documentElement?.getAttribute?.('data-pane-resizing') === 'true') return;
          bumpFrameReadEpoch(win);
          measureAndSyncCaret(true);
        });
        resizeObserver.observe(editorEl);
      } catch {
        resizeObserver = null;
      }
    }

    let mutationObserver = null;
    let moPendingTimer = null;
    let cachedChatFlowRoots = [];
    let cachedChatFlowRootSet = new Set();
    let cachedChatFlowRootsRefreshedAt = -1;
    let lastForcedChatFlowRefreshAt = -1;
    if (win && typeof win.MutationObserver === 'function' && hostParent) {
      const TFX_CHAT_FLOW_ROOT_SELECTOR = '[data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-testid="message-list"]';
      const TFX_CHAT_FLOW_ROOT_TESTIDS = new Set([
        'conversation-view',
        'autoscroll-viewport',
        'message-list'
      ]);
      const TFX_CHAT_FLOW_TESTIDS = new Set([
        'conversation-view',
        'message-list',
        'agent-response',
        'user-message',
        'user-input-step',
        'cascade-message',
        'assistant-message',
        'autoscroll-viewport',
        'tool-call-card',
        'tool-result-card',
        'thinking-block'
      ]);
      const TFX_CHAT_FLOW_CLASS_RE = /(?:^|\s)(?:markdown-body|prose|prose-[^\s]+|md-code-surface)(?:\s|$)/;
      const hostParentTid = hostParent.getAttribute?.('data-testid');
      const hostParentIsLargeContainer = Boolean(
        hostParent === doc?.body
        || hostParent === doc?.documentElement
        || hostParentTid === 'conversation-view'
      );
      const doesNodeContainEditorFast = (container) => {
        if (!container || !editorEl) return false;
        if (container === editorEl) return true;
        let p = editorEl.parentElement || editorEl.parentNode;
        let guard = 0;
        while (p && guard < 64) {
          if (p === container) return true;
          if (p === hostParent) return hostParent === container;
          p = p.parentElement || p.parentNode;
          guard += 1;
        }
        return Boolean(container.contains?.(editorEl));
      };
      const isChatFlowClassContainerFast = (node) => {
        if (!node || node.nodeType !== 1) return false;
        const cl = node.classList;
        if (cl && typeof cl.contains === 'function') {
          if (cl.contains('markdown-body') || cl.contains('prose') || cl.contains('md-code-surface')) {
            return true;
          }
        }
        const cn = typeof node.className === 'string' ? node.className : '';
        if (cn && (cn.indexOf('markdown-body') !== -1 || cn.indexOf('prose') !== -1 || cn.indexOf('md-code-surface') !== -1)) {
          return TFX_CHAT_FLOW_CLASS_RE.test(cn);
        }
        return false;
      };
      const registerChatFlowRoot = (node) => {
        if (!node || node.nodeType !== 1 || node.isConnected === false) return;
        if (node === hostParent || node === editorEl) return;
        if (doesNodeContainEditorFast(node)) return;
        if (!cachedChatFlowRootSet.has(node)) {
          cachedChatFlowRootSet.add(node);
          cachedChatFlowRoots.push(node);
        }
      };
      const refreshChatFlowRootsCache = (force = false) => {
        const now = nowMs();
        let hasDisconnected = false;
        if (cachedChatFlowRoots.length > 0) {
          for (let i = 0; i < cachedChatFlowRoots.length; i += 1) {
            const root = cachedChatFlowRoots[i];
            if (!root || root.isConnected === false) {
              hasDisconnected = true;
              break;
            }
          }
        }
        if (force && !hasDisconnected && lastForcedChatFlowRefreshAt >= 0 && (now - lastForcedChatFlowRefreshAt) < TYPING_PREDICTION_FX_CHAT_FLOW_FORCE_REFRESH_MIN_MS) {
          return cachedChatFlowRoots;
        }
        const ttlExpired = cachedChatFlowRootsRefreshedAt < 0 || (now - cachedChatFlowRootsRefreshedAt) >= TYPING_PREDICTION_FX_CHAT_FLOW_CACHE_TTL_MS;
        if (!force && !hasDisconnected && cachedChatFlowRootsRefreshedAt >= 0 && !ttlExpired) {
          return cachedChatFlowRoots;
        }
        cachedChatFlowRootsRefreshedAt = now;
        if (force) lastForcedChatFlowRefreshAt = now;
        const nextList = [];
        const nextSet = new Set();
        const addRoot = (node) => {
          if (!node || node.nodeType !== 1 || node.isConnected === false) return;
          if (node === hostParent || node === editorEl) return;
          if (doesNodeContainEditorFast(node)) return;
          if (!nextSet.has(node)) {
            nextSet.add(node);
            nextList.push(node);
          }
        };
        try {
          if (typeof doc?.querySelectorAll === 'function') {
            const found = doc.querySelectorAll(TFX_CHAT_FLOW_ROOT_SELECTOR);
            if (found && found.length > 0) {
              for (let i = 0; i < found.length; i += 1) {
                addRoot(found[i]);
              }
            }
          } else if (typeof doc?.querySelector === 'function') {
            addRoot(doc.querySelector('[data-testid="conversation-view"]'));
            addRoot(doc.querySelector('[data-testid="autoscroll-viewport"]'));
            addRoot(doc.querySelector('[data-testid="message-list"]'));
          }
        } catch { }
        cachedChatFlowRoots = nextList;
        cachedChatFlowRootSet = nextSet;
        return cachedChatFlowRoots;
      };
      const isOwnTypingFxNodeFast = (node) => {
        if (!node) return false;
        if (node === layerEl || node === canvasEl || node === ghostOverlayEl || node === ghostTextEl || node === ghostTabEl) return true;
        let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
        for (let step = 0; step < 8 && cur && cur.nodeType === 1; step += 1) {
          if (cur === layerEl) return true;
          if (cur === hostParent || cur === editorEl) return false;
          if (cur.getAttribute?.('data-ag-typing-fx')) return true;
          cur = cur.parentElement;
        }
        return false;
      };
      const isChatMessageNodeFast = (node) => {
        if (!node || node.nodeType !== 1) return false;
        if (node === editorEl || doesNodeContainEditorFast(node)) return false;
        const tid = node.getAttribute?.('data-testid');
        if (tid && TFX_CHAT_FLOW_TESTIDS.has(tid)) {
          if (TFX_CHAT_FLOW_ROOT_TESTIDS.has(tid)) registerChatFlowRoot(node);
          return true;
        }
        if (isChatFlowClassContainerFast(node)) return true;
        return false;
      };
      const isChatMessageTargetOutsideEditorFast = (tgt) => {
        if (!tgt) return false;
        const el = tgt.nodeType === 1 ? tgt : (tgt.parentElement || tgt.parentNode);
        if (!el || el.nodeType !== 1) return false;
        if (el === editorEl || el === hostParent || doesNodeContainEditorFast(el)) return false;
        if (cachedChatFlowRootSet.has(el)) return true;
        for (let i = 0; i < cachedChatFlowRoots.length; i += 1) {
          const root = cachedChatFlowRoots[i];
          if (root && root.isConnected !== false && root !== hostParent && root.contains?.(el)) {
            return true;
          }
        }
        const directTid = el.getAttribute?.('data-testid');
        if (directTid && TFX_CHAT_FLOW_TESTIDS.has(directTid)) {
          if (TFX_CHAT_FLOW_ROOT_TESTIDS.has(directTid)) registerChatFlowRoot(el);
          return true;
        }
        if (isChatFlowClassContainerFast(el)) {
          return true;
        }
        let cur = el.parentElement;
        let hitBoundary = false;
        for (let step = 0; step < TYPING_PREDICTION_FX_CHAT_FLOW_MAX_ANCESTOR_DEPTH && cur && cur.nodeType === 1; step += 1) {
          if (cur === hostParent || cur === editorEl || cur === doc?.body || cur === doc?.documentElement) {
            hitBoundary = true;
            break;
          }
          if (cachedChatFlowRootSet.has(cur)) return true;
          const tid = cur.getAttribute?.('data-testid');
          if (tid && TFX_CHAT_FLOW_TESTIDS.has(tid) && !doesNodeContainEditorFast(cur)) {
            if (TFX_CHAT_FLOW_ROOT_TESTIDS.has(tid)) registerChatFlowRoot(cur);
            return true;
          }
          if (isChatFlowClassContainerFast(cur) && !doesNodeContainEditorFast(cur)) {
            return true;
          }
          cur = cur.parentElement;
        }
        if (!hitBoundary && cur && cur.nodeType === 1) {
          const refreshed = refreshChatFlowRootsCache(true);
          for (let i = 0; i < refreshed.length; i += 1) {
            const root = refreshed[i];
            if (root && root.isConnected !== false && root !== hostParent && root.contains?.(el)) {
              return true;
            }
          }
        }
        return false;
      };

      try {
        mutationObserver = new win.MutationObserver((records) => {
          const curCfg = getConfig();
          if (disposed || (!curCfg.enabled && !curCfg.predictEnabled) || !editorEl.isConnected || !records || records.length === 0) return;
          if (doc?.hidden === true || doc?.visibilityState === 'hidden' || isWindowOffscreenMinimized(win)) return;
          refreshChatFlowRootsCache(false);
          let hasEditorOrVoiceChange = false;
          let hasSiblingLayoutChange = false;
          let lastSkippedChatTarget = null;
          for (let i = 0; i < records.length; i += 1) {
            const rec = records[i];
            const tgt = rec?.target;
            if (!tgt) continue;
            if (tgt === lastSkippedChatTarget) {
              metrics.chatFlowSkippedMutations += 1;
              continue;
            }
            if (isOwnTypingFxNodeFast(tgt)) continue;
            if (tgt === editorEl || editorEl.contains?.(tgt)) {
              hasEditorOrVoiceChange = true;
              continue;
            }
            if (isChatMessageTargetOutsideEditorFast(tgt)) {
              lastSkippedChatTarget = tgt;
              metrics.chatFlowSkippedMutations += 1;
              continue;
            }
            if (hostParentIsLargeContainer && tgt === hostParent && rec.type === 'childList') {
              const added = rec.addedNodes;
              const removed = rec.removedNodes;
              const addedLen = added ? added.length : 0;
              const removedLen = removed ? removed.length : 0;
              let onlyChatOrOwn = addedLen > 0 || removedLen > 0;
              for (let j = 0; j < addedLen; j += 1) {
                const n = added[j];
                if (!isOwnTypingFxNodeFast(n) && !isChatMessageNodeFast(n)) { onlyChatOrOwn = false; break; }
              }
              if (onlyChatOrOwn) {
                for (let j = 0; j < removedLen; j += 1) {
                  const n = removed[j];
                  if (!isOwnTypingFxNodeFast(n) && !isChatMessageNodeFast(n)) { onlyChatOrOwn = false; break; }
                }
              }
              if (onlyChatOrOwn) {
                metrics.chatFlowSkippedMutations += 1;
                continue;
              }
            }
            if (rec.type === 'attributes' && tgt === hostParent && rec.attributeName === 'class') continue;
            hasEditorOrVoiceChange = true;
            hasSiblingLayoutChange = true;
            metrics.siblingLayoutTriggers += 1;
            break;
          }
          if (!hasEditorOrVoiceChange && !hasSiblingLayoutChange) return;
          if (isHostPaused()) return;
          if (hasEditorOrVoiceChange && dropStaleFollowup()) {
            instantHideGhostOverlay();
            refreshPredictionState(true);
          }
          if (!getConfig().enabled || !hasSiblingLayoutChange || moPendingTimer !== null) return;
          moPendingTimer = setTimeout(() => {
            moPendingTimer = null;
            if (disposed || !editorEl.isConnected || !getConfig().enabled || isGloballyPaused()) return;
            scheduleCaretSync({ refresh: true, accept: true });
          }, 48);
        });
        mutationObserver.observe(hostParent, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
      } catch {
        mutationObserver = null;
      }
    }

    syncEditorFrameState(true, true, false);

    return {
      editorEl,
      layerEl,
      get canvasEl() { return canvasEl; },
      ghostOverlayEl,
      suspendCanvasForLiteMode() {
        if (disposed) return;
        beamAlpha = 0;
        lineAlpha = 0;
        particles.length = 0;
        sweepAnim = null;
        pendingAccept = null;
        staticReducedFrameDrawn = false;
        clearAllMaskedNodes(true);
        stopLoop();
        cancelCaretSyncRaf();
        cancelCanvasReclaimTimer();
        detachAndZeroCanvas();
        canvasBufferDirty = true;
        canvasReclaimed = true;
        metrics.lastCanvasWidth = 0;
        metrics.lastCanvasHeight = 0;
      },
      resumeCanvasFromLiteMode() {
        if (disposed) return;
        if (!isLiteModeSuspended() && getConfig().enabled) {
          canvasBufferDirty = true;
          ensureCanvasAttached();
          syncEditorFrameState(false, true, false);
          ensureLoopRunning();
        }
      },
      setExternalPrediction(pred) {
        if (disposed) return;
        const txt = pred && typeof pred.text === 'string' ? pred.text : '';
        if (!txt) {
          const hadPred = externalPrediction.hasPrediction;
          externalPrediction = { hasPrediction: false, text: '', mode: '', source: '' };
          instantHideGhostOverlay();
          if (hadPred || getConfig().enabled) {
            refreshPredictionState(true);
            if (getConfig().enabled) ensureLoopRunning();
          }
          return;
        }
        externalPrediction = {
          hasPrediction: true,
          text: txt,
          mode: String(pred.mode || 'inline'),
          source: String(pred.source || '')
        };
        syncEditorFrameState(false, true, false);
        ensureLoopRunning();
      },
      getCaretSnapshot() {
        return { x: targetPos.x, y: targetPos.y, h: targetPos.h };
      },
      triggerExternalAcceptSweep(beforeCaret, afterCaret, text) {
        if (disposed) return false;
        const measured = measureAndSyncCaret(false);
        const startX = Number.isFinite(beforeCaret?.x) ? beforeCaret.x : targetPos.x;
        const startY = Number.isFinite(beforeCaret?.y) ? beforeCaret.y : targetPos.y;
        const startH = Number.isFinite(beforeCaret?.h) ? beforeCaret.h : targetPos.h;
        const estWidth = Math.max(52, Math.min(260, String(text || '').length * 10));
        const endX = Number.isFinite(afterCaret?.x) && afterCaret.x > startX + 8
          ? afterCaret.x
          : (measured && measured.x > startX + 8 ? measured.x : startX + estWidth);
        return triggerCrystallizeSweep(startX, endX, startY, startH);
      },
      refresh(resetParticles = false) {
        if (disposed) return;
        if (resetParticles) particles.length = 0;
        staticReducedFrameDrawn = false;
        syncEditorFrameState(false, true, false);
        ensureLoopRunning();
      },
      pauseImmediate() {
        if (disposed) return;
        isComposing = false;
        pendingAccept = null;
        clearAllMaskedNodes(true);
        if (getReducedMotion()) {
          staticReducedFrameDrawn = false;
          stopLoop();
          clearCanvas();
          return;
        }
        ensureLoopRunning();
      },
      forceStopWhenHidden() {
        if (disposed) return;
        isComposing = false;
        beamAlpha = 0;
        lineAlpha = 0;
        particles.length = 0;
        sweepAnim = null;
        pendingAccept = null;
        staticReducedFrameDrawn = false;
        clearAllMaskedNodes(true);
        restoreEditorMinHeight();
        syncGhostOverlayLayout(null, true);
        stopLoop();
        cancelCaretSyncRaf();
        clearCanvas();
        scheduleCanvasReclaimIfIdle();
      },
      getStateForTest() {
        return {
          isFocused,
          isComposing,
          caretVisibleInViewport,
          targetPos: { ...targetPos },
          renderPos: { ...renderPos },
          lastCaretMeasure: lastCaretMeasure ? { ...lastCaretMeasure } : null,
          hasPrediction: currentPrediction.hasPrediction,
          predictionText: currentPrediction.text,
          beamAlpha,
          lineAlpha,
          canvasPad: TYPING_PREDICTION_FX_CANVAS_PAD,
          maxBlurRadius: TYPING_PREDICTION_FX_MAX_BLUR,
          particleCount: particles.length,
          sweepActive: sweepAnim !== null,
          rafRunning: metrics.rafRunning,
          caretSyncPending: caretSyncRafId !== null,
          inputCoalescedInFrame,
          canvasBufferDirty,
          canvasReclaimed,
          canvasReclaimTimerPending: canvasReclaimTimerId !== null,
          lastDpr,
          overlayW,
          overlayH,
          cachedChatFlowRootCount: cachedChatFlowRoots.length,
          metrics: { ...metrics }
        };
      },
      resetMetrics() {
        metrics.framesRendered = 0;
        metrics.idleFrames = 0;
        metrics.sweepsTriggered = 0;
        metrics.imeSuppressedCount = 0;
        metrics.chatFlowSkippedMutations = 0;
        metrics.siblingLayoutTriggers = 0;
        metrics.caretSyncCount = 0;
        metrics.canvasReclaimCount = 0;
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        isComposing = false;
        stopLoop();
        cancelCaretSyncRaf();
        cancelCanvasReclaimTimer();
        particles.length = 0;
        sweepAnim = null;
        pendingAccept = null;
        externalPrediction = { hasPrediction: false, text: '', mode: '', source: '' };
        restoreEditorMinHeight();
        hostParent.classList?.remove?.('ag-tfx-has-followup');
        clearAllMaskedNodes();
        try { editorEl.removeEventListener?.('focus', onFocus); } catch { }
        try { editorEl.removeEventListener?.('blur', onBlur); } catch { }
        try { editorEl.removeEventListener?.('compositionstart', onCompositionStart); } catch { }
        try { editorEl.removeEventListener?.('compositionupdate', onCompositionUpdate); } catch { }
        try { editorEl.removeEventListener?.('compositionend', onCompositionEnd); } catch { }
        try { editorEl.removeEventListener?.('input', onInput); } catch { }
        try { editorEl.removeEventListener?.('keydown', onKeyDown); } catch { }
        try { editorEl.removeEventListener?.('keyup', onCaretEvent); } catch { }
        try { editorEl.removeEventListener?.('click', onCaretEvent); } catch { }
        try { editorEl.removeEventListener?.('scroll', onScrollEvent); } catch { }
        try { doc.removeEventListener?.('selectionchange', onSelectionChange); } catch { }
        try { resizeObserver?.disconnect?.(); } catch { }
        resizeObserver = null;
        try { mutationObserver?.disconnect?.(); } catch { }
        mutationObserver = null;
        cachedChatFlowRoots = [];
        cachedChatFlowRootSet.clear();
        cachedChatFlowRootsRefreshedAt = -1;
        lastForcedChatFlowRefreshAt = -1;
        if (moPendingTimer !== null) {
          clearTimeout(moPendingTimer);
          moPendingTimer = null;
        }
        try { layerEl.remove?.(); } catch { }
        detachAndZeroCanvas();
        try {
          if (addedHostRelativeClass && hostParent && !hostParent.querySelector?.('.ag-typing-fx-layer')) {
            hostParent.classList?.remove?.('ag-tfx-host-relative');
          }
        } catch { }
        try { mirrorState.mirrorEl?.remove?.(); } catch { }
        mirrorState.mirrorEl = null;
      }
    };
  }

  function createTypingPredictionFxController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const getIsLightThemeFn = typeof options.getIsLightTheme === 'function' ? options.getIsLightTheme : null;
    const getExtraEditorsFn = typeof options.getExtraEditors === 'function' ? options.getExtraEditors : null;

    let config = normalizeTypingPredictionFxConfig(options.initialConfig);
    let started = false;
    let disposed = false;
    let chatViewHidden = false;
    let hostOverlayHidden = false;
    let liteModeSuspended = Boolean(doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true');
    let liteModeListenersBound = false;
    let isDarkTheme = getIsLightThemeFn ? !getIsLightThemeFn() : !detectIsLightTheme(doc, win);
    let reducedMotionOverride = null;
    let reducedMotion = detectReducedMotion(win);
    let styleTag = null;
    const sessions = new Map();

    const aggMetrics = {
      totalFrames: 0,
      idleFrames: 0
    };

    const getReducedMotion = () => (reducedMotionOverride !== null ? reducedMotionOverride : reducedMotion);
    const getThemeDark = () => isDarkTheme;
    const getConfig = () => config;
    const isLiteModeSuspended = () => Boolean(liteModeSuspended || doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true');
    const isBothDisabled = () => !config.enabled && !config.predictEnabled;
    const isHostPaused = () => Boolean(chatViewHidden || hostOverlayHidden || isHostDocumentOrWindowPaused(doc, win));
    const isGloballyPaused = () => Boolean(disposed || !started || !config.enabled || isLiteModeSuspended() || isHostPaused());

    function disposeAllSessions() {
      for (const sess of sessions.values()) {
        sess.dispose();
      }
      sessions.clear();
      try {
        if (styleTag) styleTag.remove?.();
      } catch { }
      styleTag = null;
    }

    function syncTargets() {
      if (disposed || !started || !doc) return 0;
      if (isBothDisabled() || (isLiteModeSuspended() && !config.predictEnabled)) {
        disposeAllSessions();
        return 0;
      }
      const nextDark = getIsLightThemeFn ? !getIsLightThemeFn() : !detectIsLightTheme(doc, win);
      if (nextDark !== isDarkTheme) {
        isDarkTheme = nextDark;
      }
      const extras = getExtraEditorsFn ? (getExtraEditorsFn() || []) : [];
      const editors = discoverTypingEditors(doc, win, extras);
      const nextSet = new Set(editors);

      for (const [ed, sess] of Array.from(sessions.entries())) {
        if (!nextSet.has(ed) || !ed.isConnected) {
          sess.dispose();
          sessions.delete(ed);
        }
      }

      if ((config.enabled || config.predictEnabled) && !styleTag) {
        styleTag = ensureRuntimeStyleTag(doc);
      }

      for (const ed of editors) {
        if (!sessions.has(ed)) {
          const sess = createEditorSession(ed, {
            doc,
            win,
            getConfig,
            getThemeDark,
            getReducedMotion,
            isGloballyPaused,
            isHostPaused,
            isLiteModeSuspended,
            onFrameRendered: (wasIdle) => {
              aggMetrics.totalFrames += 1;
              if (wasIdle) aggMetrics.idleFrames += 1;
            }
          });
          sessions.set(ed, sess);
        }
      }
      return sessions.size;
    }

    const onVisibilityChange = () => {
      if (disposed || isBothDisabled() || sessions.size === 0) return;
      const paused = isHostPaused();
      for (const sess of sessions.values()) {
        if (paused) sess.forceStopWhenHidden();
        else sess.refresh(false);
      }
    };

    const onWindowBlur = () => {
      if (disposed || isBothDisabled() || sessions.size === 0) return;
      if (isHostPaused()) {
        for (const sess of sessions.values()) {
          sess.forceStopWhenHidden();
        }
      }
    };

    const onWindowFocus = () => {
      if (disposed || isBothDisabled() || sessions.size === 0) return;
      if (isHostPaused()) {
        for (const sess of sessions.values()) {
          sess.forceStopWhenHidden();
        }
        return;
      }
      bumpFrameReadEpoch(win);
      for (const sess of sessions.values()) {
        sess.refresh(false);
      }
    };

    const onWindowResize = () => {
      if (disposed || isBothDisabled() || sessions.size === 0) return;
      if (isHostPaused()) {
        for (const sess of sessions.values()) {
          sess.forceStopWhenHidden();
        }
        return;
      }
      bumpFrameReadEpoch(win);
      for (const sess of sessions.values()) {
        sess.refresh(false);
      }
    };

    let motionMql = null;
    const onMotionChange = (e) => {
      reducedMotion = Boolean(e?.matches);
      if (disposed || isBothDisabled() || sessions.size === 0) return;
      for (const sess of sessions.values()) {
        sess.refresh(true);
      }
    };

    const onLiteModeChange = (ev) => {
      if (disposed) return;
      const next = (ev && ev.detail && typeof ev.detail.enabled === 'boolean')
        ? ev.detail.enabled
        : (doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true');
      setLiteModeSuspended(next);
    };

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
        if (!config.predictEnabled) {
          disposeAllSessions();
        } else {
          for (const sess of sessions.values()) {
            sess.suspendCanvasForLiteMode?.();
          }
        }
        try {
          doc?.querySelectorAll?.('canvas[data-ag-typing-fx="canvas"]')?.forEach?.((node) => {
            try {
              node.width = 0;
              node.height = 0;
              node.remove?.();
            } catch { }
          });
        } catch { }
        return true;
      }
      if (changed && started && !isBothDisabled()) {
        if (!styleTag) styleTag = ensureRuntimeStyleTag(doc);
        syncTargets();
        for (const sess of sessions.values()) {
          if (config.enabled) sess.resumeCanvasFromLiteMode?.();
        }
      }
      return false;
    }

    function start() {
      if (disposed || started) return;
      started = true;
      liteModeSuspended = Boolean(doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true');
      bindLiteModeListeners();
      isDarkTheme = getIsLightThemeFn ? !getIsLightThemeFn() : !detectIsLightTheme(doc, win);
      reducedMotion = detectReducedMotion(win);
      if (!isBothDisabled() && (!isLiteModeSuspended() || config.predictEnabled)) {
        styleTag = ensureRuntimeStyleTag(doc);
      }
      doc?.addEventListener?.('visibilitychange', onVisibilityChange);
      win?.addEventListener?.('focus', onWindowFocus);
      win?.addEventListener?.('blur', onWindowBlur);
      win?.addEventListener?.('resize', onWindowResize, { passive: true });
      if (win && typeof win.matchMedia === 'function') {
        try {
          motionMql = win.matchMedia('(prefers-reduced-motion: reduce)');
          if (typeof motionMql?.addEventListener === 'function') {
            motionMql.addEventListener('change', onMotionChange);
          } else if (typeof motionMql?.addListener === 'function') {
            motionMql.addListener(onMotionChange);
          }
        } catch {
          motionMql = null;
        }
      }
      syncTargets();
    }

    function setConfig(nextRaw) {
      const prevPalette = config.palette;
      const prevEnabled = config.enabled;
      const prevPredict = config.predictEnabled;
      config = normalizeTypingPredictionFxConfig(nextRaw);
      const paletteChanged = prevPalette !== config.palette;
      if (isBothDisabled() || (isLiteModeSuspended() && !config.predictEnabled)) {
        disposeAllSessions();
        return { ...config };
      }
      if (started && !disposed) {
        if (!styleTag) styleTag = ensureRuntimeStyleTag(doc);
        syncTargets();
      }
      for (const sess of sessions.values()) {
        if (isLiteModeSuspended()) {
          sess.suspendCanvasForLiteMode?.();
        } else if (!config.enabled) {
          sess.forceStopWhenHidden();
        } else {
          sess.resumeCanvasFromLiteMode?.();
          sess.refresh(paletteChanged || !prevEnabled || prevPredict !== config.predictEnabled);
        }
      }
      return { ...config };
    }

    function setInlinePrediction(editorEl, pred) {
      if (disposed || !started) return false;
      if (editorEl && !sessions.has(editorEl)) {
        syncTargets();
      }
      const sess = editorEl ? sessions.get(editorEl) : sessions.values().next().value;
      if (!sess) return false;
      sess.setExternalPrediction(pred);
      return true;
    }

    function clearInlinePrediction(editorEl = null) {
      if (editorEl) {
        sessions.get(editorEl)?.setExternalPrediction?.(null);
        return;
      }
      for (const sess of sessions.values()) {
        sess.setExternalPrediction(null);
      }
    }

    function getCaretSnapshot(editorEl = null) {
      const sess = editorEl ? sessions.get(editorEl) : sessions.values().next().value;
      return sess?.getCaretSnapshot?.() || null;
    }

    function triggerAcceptSweep(editorEl, beforeCaret, afterCaret, text) {
      const sess = editorEl ? sessions.get(editorEl) : sessions.values().next().value;
      return Boolean(sess?.triggerExternalAcceptSweep?.(beforeCaret, afterCaret, text));
    }

    function mount() {
      if (disposed) {
        disposed = false;
      }
      start();
    }

    function notifyThemeChange() {
      isDarkTheme = getIsLightThemeFn ? !getIsLightThemeFn() : !detectIsLightTheme(doc, win);
      for (const sess of sessions.values()) {
        sess.refresh(true);
      }
    }

    function setChatViewHidden(hidden) {
      chatViewHidden = Boolean(hidden);
      for (const sess of sessions.values()) {
        if (chatViewHidden) sess.forceStopWhenHidden();
        else sess.refresh(false);
      }
    }

    function setHostOverlayHidden(hidden) {
      hostOverlayHidden = Boolean(hidden);
      for (const sess of sessions.values()) {
        if (hostOverlayHidden) sess.forceStopWhenHidden();
        else sess.refresh(false);
      }
    }

    function getMetrics() {
      let activeRafCount = 0;
      let sweepsTriggered = 0;
      let imeSuppressedCount = 0;
      let sessionFrames = 0;
      let sessionIdleFrames = 0;
      for (const sess of sessions.values()) {
        const st = sess.getStateForTest();
        if (st.rafRunning) activeRafCount += 1;
        sweepsTriggered += st.metrics.sweepsTriggered;
        imeSuppressedCount += st.metrics.imeSuppressedCount;
        sessionFrames += st.metrics.framesRendered;
        sessionIdleFrames += st.metrics.idleFrames;
      }
      return {
        started,
        disposed,
        sessionCount: sessions.size,
        activeRafCount,
        totalFrames: aggMetrics.totalFrames,
        idleFrames: aggMetrics.idleFrames,
        sessionFrames,
        sessionIdleFrames,
        sweepsTriggered,
        imeSuppressedCount,
        isDarkTheme,
        reducedMotion: getReducedMotion(),
        liteModeSuspended: isLiteModeSuspended(),
        globallyPaused: isGloballyPaused()
      };
    }

    function resetMetrics() {
      aggMetrics.totalFrames = 0;
      aggMetrics.idleFrames = 0;
      for (const sess of sessions.values()) {
        sess.resetMetrics();
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      started = false;
      unbindLiteModeListeners();
      try { doc?.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { win?.removeEventListener?.('focus', onWindowFocus); } catch { }
      try { win?.removeEventListener?.('blur', onWindowBlur); } catch { }
      try { win?.removeEventListener?.('resize', onWindowResize); } catch { }
      if (motionMql) {
        try {
          if (typeof motionMql.removeEventListener === 'function') {
            motionMql.removeEventListener('change', onMotionChange);
          } else if (typeof motionMql.removeListener === 'function') {
            motionMql.removeListener(onMotionChange);
          }
        } catch { }
        motionMql = null;
      }
      for (const sess of sessions.values()) {
        sess.dispose();
      }
      sessions.clear();
      try {
        if (styleTag) styleTag.remove?.();
        const orphanStyle = doc?.getElementById?.(TYPING_PREDICTION_FX_STYLE_TAG_ID);
        if (orphanStyle) orphanStyle.remove?.();
      } catch { }
      styleTag = null;
      try {
        doc?.querySelectorAll?.('[data-ag-typing-fx]').forEach((node) => {
          try { node.remove?.(); } catch { }
        });
      } catch { }
    }

    return {
      start,
      mount,
      dispose,
      setConfig,
      getConfig: () => ({ ...config }),
      syncTargets,
      notifyThemeChange,
      setChatViewHidden,
      setHostOverlayHidden,
      setLiteModeSuspended,
      isGloballyPaused,
      setInlinePrediction,
      clearInlinePrediction,
      getCaretSnapshot,
      triggerAcceptSweep,
      getMetrics,
      resetMetrics,
      setReducedMotionForTest(val) {
        reducedMotionOverride = (val === null || val === undefined) ? null : Boolean(val);
        for (const sess of sessions.values()) sess.refresh(true);
      },
      getSessionForTest(editorEl) {
        if (editorEl) return sessions.get(editorEl) || null;
        return sessions.values().next().value || null;
      }
    };
  }

  const activeTypingPreviewByDoc = new WeakMap();
  const activeTypingSettingsByDoc = new WeakMap();
  let lastActiveTypingPreview = null;
  let lastActiveTypingSettings = null;

  function disposeStaleTypingSettingsForDoc(doc, currentSec = null, forceDispose = false) {
    const entry = doc ? activeTypingSettingsByDoc.get(doc) : lastActiveTypingSettings;
    if (!entry) return;
    const isDifferentSec = currentSec ? entry.sec !== currentSec : false;
    const isDetached = entry.sec?.isConnected === false;
    if (forceDispose || isDifferentSec || isDetached) {
      try { entry.dispose?.(); } catch { }
      if (doc && activeTypingSettingsByDoc.get(doc) === entry) {
        activeTypingSettingsByDoc.delete(doc);
      }
      if (lastActiveTypingSettings === entry) {
        lastActiveTypingSettings = null;
      }
    }
  }

  function disposeStaleTypingPreviewForDoc(doc, currentSec = null, forceDispose = false) {
    const entry = doc ? activeTypingPreviewByDoc.get(doc) : lastActiveTypingPreview;
    if (!entry || !entry.ctrl) {
      disposeStaleTypingSettingsForDoc(doc, currentSec, forceDispose);
      return;
    }
    const isDifferentSec = currentSec ? entry.sec !== currentSec : false;
    const isDetached = entry.sec?.isConnected === false || entry.cardEl?.isConnected === false;
    if (forceDispose || isDifferentSec || isDetached) {
      try { entry.sec?.__agTfxClearDebounceTimers?.(); } catch { }
      try { entry.ctrl.dispose(); } catch { }
      if (doc && activeTypingPreviewByDoc.get(doc) === entry) {
        activeTypingPreviewByDoc.delete(doc);
      }
      if (lastActiveTypingPreview === entry) {
        lastActiveTypingPreview = null;
      }
    }
    disposeStaleTypingSettingsForDoc(doc, currentSec, forceDispose);
  }

  function createTypingPredictionPreviewController(root, opts = {}) {
    const sec = findInRoot(root, 'ag-ns-sec-typing-fx');
    const advBody = findInRoot(root, 'ag-tfx-advanced-body');
    const cardEl = findInRoot(root, 'ag-tfx-preview-card');
    const stageEl = findInRoot(root, 'ag-tfx-preview-stage');
    const editorBoxEl = findInRoot(root, 'ag-tfx-preview-editor');
    const canvasEl = findInRoot(root, 'ag-tfx-preview-canvas');
    const typedEl = findInRoot(root, 'ag-tfx-preview-typed');
    const ghostEl = findInRoot(root, 'ag-tfx-preview-ghost');
    const tabEl = findInRoot(root, 'ag-tfx-preview-tab');
    if (!sec || !advBody || !cardEl || !stageEl || !canvasEl) return null;

    const doc = opts.document || cardEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (sec.__agTfxPreviewCtrl) {
      try { sec.__agTfxPreviewCtrl.dispose(); } catch { }
      sec.__agTfxPreviewCtrl = null;
    }
    disposeStaleTypingPreviewForDoc(doc, sec, true);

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

    const ctx2d = typeof canvasEl.getContext === 'function' ? canvasEl.getContext('2d') : null;
    let cfg = normalizeTypingPredictionFxConfig(opts.initialConfig);
    let themeMode = 'auto';
    let hostIsLight = Boolean(opts.isLightTheme);
    let lang = opts.lang || 'zh-CN';
    let tFn = typeof opts.t === 'function' ? opts.t : null;
    let isIntersecting = true;
    let disposed = false;
    let wasConnected = cardEl.isConnected !== false;
    let rafId = null;
    let pausedReason = 'collapsed';
    let frameCount = 0;
    let cycleStartMs = nowMsFn();
    let particles = [];
    let sweepAnim = null;
    let sweepFiredInCycle = false;
    let lineAlpha = 0;
    let beamAlpha = 1;
    let prevTypedLen = 0;
    let keystrokeEnergy = 0;
    let io = null;
    let mo = null;
    let detachMo = null;
    const boundThemeListeners = [];

    const resolveEffectiveDark = () => {
      if (themeMode === 'light') return false;
      if (themeMode === 'dark') return true;
      return !hostIsLight;
    };

    const isDocumentHiddenNow = () => {
      try {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        if (isWindowOffscreenMinimized(win)) return true;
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
      const isDark = resolveEffectiveDark();
      stageEl?.setAttribute?.('data-preview-theme', isDark ? 'dark' : 'light');
      const btns = cardEl.querySelectorAll ? Array.from(cardEl.querySelectorAll('[data-ag-tfx-pv-theme]')) : [];
      for (const b of btns) {
        const active = b.getAttribute('data-ag-tfx-pv-theme') === themeMode;
        b.classList?.toggle?.('is-active', active);
        b.setAttribute?.('aria-pressed', active ? 'true' : 'false');
      }
    };

    const stopRaf = (reason = 'paused') => {
      if (rafId !== null) {
        try { cafFn(rafId); } catch { }
        rafId = null;
      }
      pausedReason = reason;
    };

    const measurePreviewBox = () => {
      const targetBox = editorBoxEl || stageEl;
      let w = 420;
      let h = 54;
      try {
        const r = getCachedBoundingClientRect(targetBox, win);
        if (r && r.width > 40) w = Math.round(r.width);
        if (r && r.height > 28) h = Math.round(r.height);
      } catch { }
      const pad = TYPING_PREDICTION_FX_CANVAS_PAD;
      const dpr = Math.min(Math.max(Number(win?.devicePixelRatio) || 1, 1), TYPING_PREDICTION_FX_MAX_DPR);
      const pw = Math.max(1, Math.round((w + pad * 2) * dpr));
      const ph = Math.max(1, Math.round((h + pad * 2) * dpr));
      if (canvasEl.width !== pw || canvasEl.height !== ph) {
        canvasEl.width = pw;
        canvasEl.height = ph;
      }
      if (ctx2d && typeof ctx2d.setTransform === 'function') {
        ctx2d.setTransform(dpr, 0, 0, dpr, pad * dpr, pad * dpr);
      }
      return { w, h, pad };
    };

    const renderPreviewFrame = (nowMs) => {
      const { w, h, pad } = measurePreviewBox();
      const isDark = resolveEffectiveDark();
      const palDef = resolveTypingPredictionPalette(cfg.palette);
      const pal = isDark ? palDef.dark : palDef.light;
      const demoTyped = resolveText('typingPredictionFx.preview.demoTyped', lang, tFn);
      const demoGhost = resolveText('typingPredictionFx.preview.demoGhost', lang, tFn);

      const CYCLE_MS = 6400;
      let elapsed = nowMs - cycleStartMs;
      if (elapsed >= CYCLE_MS || elapsed < 0) {
        cycleStartMs = nowMs;
        elapsed = 0;
        sweepFiredInCycle = false;
        sweepAnim = null;
        prevTypedLen = 0;
      }

      let typedCount = demoTyped.length;
      let hasPred = false;
      let revealProg = 0;
      let showAccepted = false;

      if (elapsed < 1300) {
        const frac = elapsed / 1300;
        typedCount = Math.max(1, Math.min(demoTyped.length, Math.ceil(frac * demoTyped.length)));
        hasPred = false;
      } else if (elapsed < 4300) {
        typedCount = demoTyped.length;
        hasPred = true;
        revealProg = Math.min(1, (elapsed - 1300) / TYPING_PREDICTION_FX_REVEAL_MS);
        revealProg = 1 - Math.pow(1 - revealProg, 3);
      } else if (elapsed < 5250) {
        typedCount = demoTyped.length;
        hasPred = false;
        showAccepted = true;
        if (cfg.acceptSweep && !sweepFiredInCycle) {
          sweepFiredInCycle = true;
          const approxStartX = Math.min(w * 0.42, 16 + typedCount * 12);
          sweepAnim = {
            startX: approxStartX,
            endX: Math.min(w - 18, approxStartX + Math.min(200, cfg.beamRange * 0.72)),
            y: 23,
            h: 20,
            startTime: nowMs,
            duration: TYPING_PREDICTION_FX_SWEEP_MS
          };
          keystrokeEnergy = 0.85;
        }
      } else {
        typedCount = demoTyped.length;
        hasPred = false;
        showAccepted = true;
      }

      if (typedCount > prevTypedLen) {
        keystrokeEnergy = Math.min(1, keystrokeEnergy + 0.36);
        prevTypedLen = typedCount;
      }
      keystrokeEnergy *= 0.90;
      if (keystrokeEnergy < 0.004) keystrokeEnergy = 0;
      if (sweepAnim && (nowMs - sweepAnim.startTime) >= sweepAnim.duration) {
        sweepAnim = null;
      }

      const shownTypedText = showAccepted ? (demoTyped + demoGhost.slice(0, Math.min(8, demoGhost.length))) : demoTyped.slice(0, typedCount);
      const typedChanged = Boolean(typedEl && typedEl.textContent !== shownTypedText);
      if (typedChanged) {
        typedEl.textContent = shownTypedText;
        invalidateCachedRect(typedEl);
      }
      if (ghostEl) {
        const ghostText = hasPred ? demoGhost : '';
        if (ghostEl.textContent !== ghostText) ghostEl.textContent = ghostText;
        ghostEl.style.opacity = hasPred ? String((cfg.ghostOpacity * Math.max(0.15, revealProg)).toFixed(2)) : '0';
        ghostEl.style.color = `rgba(${pal.ghostRGB}, ${isDark ? '0.90' : '0.84'})`;
        ghostEl.style.textShadow = pal.ghostGlow || 'none';
      }
      if (tabEl) {
        tabEl.hidden = !hasPred;
      }

      let cx = 16 + shownTypedText.length * 10.5;
      let cy = Math.round(h * 0.42);
      const ch = 19;
      try {
        const boxRect = getCachedBoundingClientRect(editorBoxEl, win);
        const typedRect = getCachedBoundingClientRect(typedEl, win);
        if (boxRect && typedRect && typedRect.width > 0) {
          cx = Math.max(14, Math.min(w - 24, (typedRect.right - boxRect.left) + 1));
          cy = Math.max(14, Math.min(h - 14, (typedRect.top - boxRect.top) + typedRect.height * 0.5));
        } else {
          cx = Math.max(18, Math.min(w - 36, cx));
        }
      } catch {
        cx = Math.max(18, Math.min(w - 36, cx));
      }

      const beamActive = cfg.triggerMode === 'prediction-only' ? (hasPred || sweepAnim !== null) : true;
      const tgtBeam = beamActive ? 1 : 0;
      const tgtLine = hasPred ? 1 : 0;
      beamAlpha += (tgtBeam - beamAlpha) * 0.24;
      lineAlpha += (tgtLine - lineAlpha) * (tgtLine > lineAlpha ? 0.24 : 0.22);
      if (Math.abs(tgtBeam - beamAlpha) < 0.002) beamAlpha = tgtBeam;
      if (Math.abs(tgtLine - lineAlpha) < 0.002) lineAlpha = tgtLine;

      if (ctx2d) {
        renderTypingPredictionBeamFrame(ctx2d, {
          cfg,
          palDef,
          pal,
          isDark,
          cx,
          cy,
          ch,
          overlayW: w,
          overlayH: h,
          pad,
          beamAlpha,
          lineAlpha,
          keystrokeEnergy,
          revealProgress: revealProg,
          hasPrediction: hasPred,
          particles,
          sweepAnim,
          now: nowMs,
          reducedMotion: false,
          active: beamActive,
          lineYOverride: Math.min(h - 4, cy + ch * 0.54)
        });
      }
      frameCount += 1;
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
        renderPreviewFrame(nowMsFn());
        rafId = rafFn(onFrame);
      }
      return true;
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

    const setLocale = (nextLang, nextTFn) => {
      if (checkDisconnectedAndDispose(false)) return;
      if (nextLang) lang = nextLang;
      if (typeof nextTFn === 'function') tFn = nextTFn;
    };

    const setConfig = (nextRaw) => {
      if (checkDisconnectedAndDispose(false)) return;
      const prevPalette = cfg.palette;
      const prevSweep = cfg.acceptSweep;
      cfg = normalizeTypingPredictionFxConfig(nextRaw);
      if (prevPalette !== cfg.palette) {
        particles = [];
      }
      const elapsed = nowMsFn() - cycleStartMs;
      if (prevSweep !== cfg.acceptSweep && cfg.acceptSweep) {
        cycleStartMs = nowMsFn() - 4250;
        sweepFiredInCycle = false;
      } else if (elapsed < 1300 || elapsed > 4300) {
        cycleStartMs = nowMsFn() - 1800;
      }
      if (canRunNow().ok) {
        renderPreviewFrame(nowMsFn());
        syncVisibility();
      }
    };

    const onVisibilityChange = () => {
      if (checkDisconnectedAndDispose(true)) return;
      syncVisibility();
    };
    const onWindowWakeOrResize = () => {
      if (checkDisconnectedAndDispose(true)) return;
      bumpFrameReadEpoch(win);
      invalidateCachedRect(editorBoxEl);
      invalidateCachedRect(stageEl);
      invalidateCachedRect(typedEl);
      syncVisibility();
    };
    const onWindowBlur = () => {
      if (checkDisconnectedAndDispose(true)) return;
      syncVisibility();
    };
    doc?.addEventListener?.('visibilitychange', onVisibilityChange);
    win?.addEventListener?.('focus', onWindowWakeOrResize);
    win?.addEventListener?.('blur', onWindowBlur);
    win?.addEventListener?.('resize', onWindowWakeOrResize, { passive: true });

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

    const themeBtns = cardEl.querySelectorAll ? Array.from(cardEl.querySelectorAll('[data-ag-tfx-pv-theme]')) : [];
    for (const btn of themeBtns) {
      const onClick = () => {
        setThemeMode(btn.getAttribute('data-ag-tfx-pv-theme'));
      };
      btn.addEventListener?.('click', onClick);
      boundThemeListeners.push([btn, onClick]);
    }

    let registryEntry = null;

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      stopRaf('disposed');
      particles = [];
      sweepAnim = null;
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      win?.removeEventListener?.('focus', onWindowWakeOrResize);
      win?.removeEventListener?.('blur', onWindowBlur);
      win?.removeEventListener?.('resize', onWindowWakeOrResize);
      for (const [btn, fn] of boundThemeListeners) {
        try { btn.removeEventListener?.('click', fn); } catch { }
      }
      boundThemeListeners.length = 0;
      try { io?.disconnect?.(); } catch { }
      try { mo?.disconnect?.(); } catch { }
      try { detachMo?.disconnect?.(); } catch { }
      io = null;
      mo = null;
      detachMo = null;
      try { sec.__agTfxClearDebounceTimers?.(); } catch { }
      if (sec.__agTfxPreviewCtrl === controller) {
        sec.__agTfxPreviewCtrl = null;
      }
      if (doc && registryEntry && activeTypingPreviewByDoc.get(doc) === registryEntry) {
        activeTypingPreviewByDoc.delete(doc);
      }
      if (lastActiveTypingPreview === registryEntry) {
        lastActiveTypingPreview = null;
      }
    };

    const controller = {
      setConfig,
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
        themeMode,
        effectiveDark: resolveEffectiveDark(),
        isIntersecting,
        lineAlpha,
        beamAlpha
      }),
      dispose
    };

    registryEntry = { ctrl: controller, sec, cardEl };
    if (doc) activeTypingPreviewByDoc.set(doc, registryEntry);
    lastActiveTypingPreview = registryEntry;
    sec.__agTfxPreviewCtrl = controller;

    syncStageAttrs();
    syncVisibility();

    return controller;
  }

  function buildTypingPredictionSettingsCss() {
    const pad = TYPING_PREDICTION_FX_CANVAS_PAD;
    return `
.ag-tfx-palette-groups {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  margin-top: 8px;
}
.ag-tfx-palette-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ag-tfx-palette-cat {
  font-size: 11px;
  font-weight: 450;
  color: var(--ag-ns-text-muted);
  letter-spacing: 0.02em;
}
.ag-tfx-palette-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ag-tfx-palette-pill {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-btn);
  color: var(--ag-ns-text-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 400;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
.ag-tfx-palette-pill:hover:not(:disabled) {
  background: var(--ag-ns-bg-btn-hover);
  color: var(--ag-ns-text-primary);
}
.ag-tfx-palette-pill.is-active {
  border-color: var(--ag-ns-accent, var(--primary, #3274f6));
  background: color-mix(in srgb, var(--ag-ns-accent, var(--primary, #3274f6)) 14%, transparent);
  color: var(--ag-ns-text-primary);
  font-weight: 450;
}
.ag-tfx-palette-pill:focus-visible {
  outline: 2px solid var(--ag-ns-accent, var(--primary, #3274f6));
  outline-offset: 2px;
}
.ag-tfx-palette-pill:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ag-tfx-swatch {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex: none;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.22);
}
.ag-tfx-range-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 196px;
}
.ag-tfx-range {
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
.ag-tfx-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6)));
  border: 2px solid var(--ag-ns-bg-content, #ffffff);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
  cursor: pointer;
  will-change: transform, box-shadow;
  transform: scale(1);
  transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 150ms ease;
}
.ag-tfx-range:not(:disabled):hover::-webkit-slider-thumb,
.ag-tfx-range:not(:disabled):focus-visible::-webkit-slider-thumb {
  transform: scale(1.18);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6))) 26%, transparent), 0 2px 6px rgba(0, 0, 0, 0.35);
}
.ag-tfx-range:not(:disabled):active::-webkit-slider-thumb {
  transform: scale(1.08);
  box-shadow: 0 0 0 5px color-mix(in srgb, var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6))) 34%, transparent), 0 1px 4px rgba(0, 0, 0, 0.38);
}
@media (prefers-reduced-motion: reduce) {
  .ag-tfx-range::-webkit-slider-thumb {
    transition: none !important;
    transform: none !important;
  }
}
.ag-tfx-range:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ag-tfx-val {
  min-width: 48px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--ag-ns-text-secondary);
}
.ag-tfx-row-disabled {
  opacity: 0.48;
  pointer-events: none;
}
.ag-tfx-preview-card {
  position: sticky;
  top: 8px;
  z-index: 4;
  margin: 4px 0 12px;
  padding: 10px 12px 12px;
  border-radius: 12px;
  border: 1px solid var(--ag-ns-border-card, rgba(128, 134, 148, 0.22));
  background: var(--ag-ns-bg-content, rgba(28, 30, 36, 0.98));
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.14);
}
.ag-tfx-preview-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 9px;
}
.ag-tfx-preview-title {
  font-size: 12px;
  font-weight: 450;
  color: var(--ag-ns-text-primary);
}
.ag-tfx-preview-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.ag-tfx-pv-group {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 8px;
  background: var(--ag-ns-bg-seg-track, rgba(127, 134, 148, 0.14));
  border: 1px solid var(--ag-ns-border-control, rgba(127, 134, 148, 0.16));
  gap: 2px;
}
.ag-tfx-pv-btn {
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
.ag-tfx-pv-btn:hover {
  color: var(--ag-ns-text-primary);
}
.ag-tfx-pv-btn.is-active {
  background: var(--ag-ns-bg-seg-active, rgba(255, 255, 255, 0.14));
  color: var(--ag-ns-text-primary);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.14);
}
.ag-tfx-pv-btn:focus {
  outline: none;
}
.ag-tfx-pv-btn:focus-visible {
  outline: 2px solid var(--ag-ns-accent, var(--primary, #3274f6));
  outline-offset: -2px;
}
.ag-tfx-pv-reset {
  padding: 5px 9px;
  font-size: 11px;
  border-radius: 7px;
  min-height: 0;
}
.ag-tfx-preview-stage {
  position: relative;
  border-radius: 10px;
  padding: 12px 14px 10px;
  background: #17181c;
  border: 1px solid rgba(255, 255, 255, 0.10);
  overflow: hidden;
}
.ag-tfx-preview-stage[data-preview-theme="light"] {
  background: #ffffff;
  border-color: rgba(15, 23, 42, 0.12);
}
.ag-tfx-preview-editor {
  position: relative;
  min-height: 50px;
  padding: 10px 6px 14px;
  font-size: 13px;
  line-height: 20px;
  white-space: nowrap;
  overflow: visible;
  color: #f3f5f8;
}
.ag-tfx-preview-stage[data-preview-theme="light"] .ag-tfx-preview-editor {
  color: #182030;
}
.ag-tfx-preview-canvas {
  position: absolute;
  left: -${pad}px;
  top: -${pad}px;
  width: calc(100% + ${pad * 2}px);
  height: calc(100% + ${pad * 2}px);
  pointer-events: none;
  z-index: 3;
}
.ag-tfx-preview-line {
  position: relative;
  z-index: 2;
  display: inline-flex;
  align-items: baseline;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ag-tfx-preview-typed {
  color: inherit;
}
.ag-tfx-preview-ghost {
  transition: opacity 210ms cubic-bezier(0.22, 1, 0.36, 1);
  background: transparent;
}
.ag-tfx-preview-tab {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid currentColor;
  font-size: 10px;
  line-height: 1.4;
  opacity: 0.60;
}
.ag-tfx-preview-tab[hidden] {
  display: none;
}
.ag-tfx-preview-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
.ag-tfx-preview-stage[data-preview-theme="light"] .ag-tfx-preview-toolbar {
  border-top-color: rgba(15, 23, 42, 0.06);
}
.ag-tfx-preview-tb-dots {
  display: inline-flex;
  gap: 6px;
}
.ag-tfx-preview-tb-pill {
  width: 34px;
  height: 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.10);
}
.ag-tfx-preview-stage[data-preview-theme="light"] .ag-tfx-preview-tb-pill {
  background: rgba(15, 23, 42, 0.08);
}
.ag-tfx-preview-tb-send {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.16);
}
.ag-tfx-preview-stage[data-preview-theme="light"] .ag-tfx-preview-tb-send {
  background: rgba(15, 23, 42, 0.12);
}
.ag-tfx-backend-panel {
  border-top: 1px solid var(--ag-ns-border-row, rgba(127, 134, 148, 0.14));
  overflow: visible;
}
.ag-ns-row[hidden] {
  display: none !important;
}
.ag-tfx-backend-panel[hidden] {
  display: none !important;
}
.ag-tfx-select {
  min-width: 176px;
  max-width: 240px;
  height: 30px;
  padding: 0 26px 0 10px;
  border-radius: 8px;
  border: 1px solid var(--ag-ns-border-control, rgba(127, 134, 148, 0.24));
  background: var(--ag-ns-bg-control, rgba(127, 134, 148, 0.10));
  color: var(--ag-ns-text-primary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 400;
  line-height: 28px;
  cursor: pointer;
  outline: none;
  transition: border-color 140ms ease, background-color 140ms ease;
}
.ag-tfx-select.is-enhanced {
  display: none !important;
}
.ag-tfx-select:hover:not(:disabled) {
  border-color: var(--ag-ns-border-hover, rgba(127, 134, 148, 0.42));
}
.ag-tfx-select:focus,
.ag-tfx-select:focus-visible {
  outline: none;
  box-shadow: none;
  border-color: var(--ag-ns-border-focus, var(--ag-ns-accent, rgba(127, 134, 148, 0.45)));
}
.ag-ns-dd-wrap[data-dd-for="ag-tfx-sel-predictBackend"] {
  min-width: 184px;
}
.ag-ns-dd-wrap[data-dd-for="ag-tfx-sel-predictExternalModel"] {
  min-width: 220px;
  max-width: 280px;
}
.ag-tfx-generation {
  width: 100%;
  margin-top: 8px;
}
.ag-tfx-generation > summary {
  cursor: pointer;
  color: var(--ag-ns-text-primary);
  font-size: 12px;
}
.ag-tfx-generation .ag-tfx-select {
  width: 100%;
  min-width: 0;
}
.ag-tfx-field-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 10px;
  width: 100%;
  margin-top: 8px;
}
.ag-tfx-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.ag-tfx-field-label {
  font-size: 11px;
  font-weight: 400;
  color: var(--ag-ns-text-secondary);
  line-height: 1.3;
}
.ag-ns-input.ag-tfx-input,
.ag-tfx-input {
  width: 100%;
  max-width: none;
  box-sizing: border-box;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--ag-ns-border-control, rgba(127, 134, 148, 0.24));
  background: var(--ag-ns-bg-input, rgba(127, 134, 148, 0.10));
  color: var(--ag-ns-text-primary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 400;
  line-height: 28px;
  outline: none;
  transition: border-color 140ms ease, background-color 140ms ease;
}
.ag-ns-input.ag-tfx-input::placeholder,
.ag-tfx-input::placeholder {
  color: var(--ag-ns-text-muted, rgba(148, 163, 184, 0.72));
}
.ag-ns-input.ag-tfx-input:focus,
.ag-ns-input.ag-tfx-input:focus-visible,
.ag-tfx-input:focus,
.ag-tfx-input:focus-visible {
  outline: none;
  box-shadow: none;
  border-color: var(--ag-ns-border-focus, rgba(127, 134, 148, 0.38));
}
.ag-tfx-ext-empty-hint {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
  font-size: 11px;
  font-weight: 400;
  color: var(--ag-ns-text-secondary);
}
.ag-tfx-ext-empty-hint[hidden] {
  display: none !important;
}
.ag-tfx-link-btn {
  padding: 3px 9px;
  font-size: 11px;
  font-weight: 400;
  min-height: 0;
  border-radius: 6px;
}
.ag-tfx-diag-error {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 8px;
  padding: 6px 10px;
  border-radius: 7px;
  border: 1px solid rgba(239, 68, 68, 0.28);
  background: rgba(239, 68, 68, 0.08);
  color: var(--ag-ns-danger, #f87171);
  font-size: 11.5px;
  line-height: 1.4;
  word-break: break-word;
}
.ag-tfx-diag-error[hidden] {
  display: none !important;
}
.ag-tfx-diag-error-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
  flex-shrink: 0;
}
.ag-tfx-diag-error-text {
  min-width: 0;
  flex: 1 1 auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
}
[data-theme="light"] .ag-tfx-diag-error,
.ag-ns-page[data-theme="light"] .ag-tfx-diag-error {
  border-color: rgba(220, 38, 38, 0.24);
  background: rgba(220, 38, 38, 0.06);
  color: #b91c1c;
}
`;
  }

  function buildTypingPredictionSettingsHtml(tFn = null) {
    const tr = (k) => resolveText(k, 'zh-CN', tFn);
    const catMeta = [
      { id: 'classic', key: 'typingPredictionFx.paletteCat.classic' },
      { id: 'vendor', key: 'typingPredictionFx.paletteCat.vendor' },
      { id: 'spectrum', key: 'typingPredictionFx.paletteCat.spectrum' }
    ];
    const groupsHtml = catMeta.map((cat) => {
      const pills = TYPING_PREDICTION_FX_PALETTES
        .filter((p) => p.category === cat.id)
        .map((p) => {
          const isDef = p.id === TYPING_PREDICTION_FX_DEFAULTS.palette;
          return `<button type="button" id="ag-tfx-pal-${p.id}" class="ag-tfx-palette-pill${isDef ? ' is-active' : ''}" role="radio" aria-checked="${isDef ? 'true' : 'false'}" data-ag-tfx-palette="${p.id}"><span class="ag-tfx-swatch" style="background:${p.swatch}" aria-hidden="true"></span><span data-i18n="${p.nameKey}">${tr(p.nameKey)}</span></button>`;
        })
        .join('');
      return `<div class="ag-tfx-palette-group"><div class="ag-tfx-palette-cat" data-i18n="${cat.key}">${tr(cat.key)}</div><div class="ag-tfx-palette-grid" role="radiogroup">${pills}</div></div>`;
    }).join('');

    return `
  <div id="ag-ns-sec-typing-fx" class="ag-ns-group" data-section-id="typing-prediction-fx-card" data-ag-ns-subpage="appearance" data-ag-ns-flat-tab="visual" hidden>
    <h2 class="ag-ns-group-title" data-i18n="typingPredictionFx.group.title">${tr('typingPredictionFx.group.title')}</h2>
    <div class="ag-ns-card">
      <div id="ag-tfx-lite-pause-banner" class="ag-ns-lite-paused-banner" data-ag-lite-paused-banner="typingFx" data-i18n="ns.liteMode.pausedByLite" role="status" hidden>${resolveLiteModePausedText('zh-CN', tFn)}</div>
      <div id="ag-tfx-row-enabled" class="ag-ns-row is-switch-row" data-ag-tfx-switch-row="enabled">
        <div class="ag-ns-row-text">
          <div id="ag-tfx-title-enabled" class="ag-ns-row-title" data-i18n="typingPredictionFx.enabled.title">${tr('typingPredictionFx.enabled.title')}</div>
          <div id="ag-tfx-desc-enabled" class="ag-ns-row-desc" data-i18n="typingPredictionFx.enabled.desc">${tr('typingPredictionFx.enabled.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-tfx-sw-enabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-tfx-switch="enabled" aria-labelledby="ag-tfx-title-enabled" aria-describedby="ag-tfx-desc-enabled"></button>
        </div>
      </div>

      <div id="ag-tfx-row-predict-enabled" class="ag-ns-row is-switch-row" data-ag-tfx-switch-row="predictEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-tfx-title-predictEnabled" class="ag-ns-row-title" data-i18n="typingPredictionFx.predictEnabled.title">${tr('typingPredictionFx.predictEnabled.title')}</div>
          <div id="ag-tfx-desc-predictEnabled" class="ag-ns-row-desc" data-i18n="typingPredictionFx.predictEnabled.desc">${tr('typingPredictionFx.predictEnabled.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-tfx-sw-predictEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-tfx-switch="predictEnabled" aria-labelledby="ag-tfx-title-predictEnabled" aria-describedby="ag-tfx-desc-predictEnabled"></button>
        </div>
      </div>

      <div id="ag-tfx-predict-backend-panel" class="ag-tfx-backend-panel" hidden>
        <div id="ag-tfx-row-predict-backend" class="ag-ns-row">
          <div class="ag-ns-row-text">
            <div id="ag-tfx-title-predictBackend" class="ag-ns-row-title" data-i18n="typingPredictionFx.predictBackend.title">${tr('typingPredictionFx.predictBackend.title')}</div>
            <div id="ag-tfx-desc-predictBackend" class="ag-ns-row-desc" data-i18n="typingPredictionFx.predictBackend.desc">${tr('typingPredictionFx.predictBackend.desc')}</div>
          </div>
          <div class="ag-ns-control">
            <select id="ag-tfx-sel-predictBackend" class="ag-ns-select ag-tfx-select" data-ag-tfx-select="predictBackend" aria-labelledby="ag-tfx-title-predictBackend" aria-describedby="ag-tfx-desc-predictBackend">
              <option value="host_account" data-i18n="typingPredictionFx.predictBackend.hostAccount">${tr('typingPredictionFx.predictBackend.hostAccount')}</option>
              <option value="external_models" data-i18n="typingPredictionFx.predictBackend.externalModels">${tr('typingPredictionFx.predictBackend.externalModels')}</option>
              <option value="custom_endpoint" data-i18n="typingPredictionFx.predictBackend.customEndpoint">${tr('typingPredictionFx.predictBackend.customEndpoint')}</option>
              <option value="local_only" data-i18n="typingPredictionFx.predictBackend.localOnly">${tr('typingPredictionFx.predictBackend.localOnly')}</option>
            </select>
          </div>
        </div>

        <div id="ag-tfx-row-predict-ext-model" class="ag-ns-row" hidden>
          <div class="ag-ns-row-text">
            <div id="ag-tfx-title-predictExternalModel" class="ag-ns-row-title" data-i18n="typingPredictionFx.predictExternalModel.title">${tr('typingPredictionFx.predictExternalModel.title')}</div>
            <div id="ag-tfx-desc-predictExternalModel" class="ag-ns-row-desc" data-i18n="typingPredictionFx.predictExternalModel.desc">${tr('typingPredictionFx.predictExternalModel.desc')}</div>
            <div id="ag-tfx-ext-models-empty-hint" class="ag-tfx-ext-empty-hint" hidden>
              <span data-i18n="typingPredictionFx.predictExternalModel.emptyHint">${tr('typingPredictionFx.predictExternalModel.emptyHint')}</span>
              <button type="button" id="ag-tfx-btn-open-models-page" class="ag-ns-btn ag-tfx-link-btn" data-i18n="typingPredictionFx.predictExternalModel.openModelsBtn">${tr('typingPredictionFx.predictExternalModel.openModelsBtn')}</button>
            </div>
          </div>
          <div class="ag-ns-control">
            <select id="ag-tfx-sel-predictExternalModel" class="ag-ns-select ag-tfx-select" data-ag-tfx-select="predictExternalModel" aria-labelledby="ag-tfx-title-predictExternalModel" aria-describedby="ag-tfx-desc-predictExternalModel">
              <option value="auto" data-i18n="typingPredictionFx.predictExternalModel.auto">${tr('typingPredictionFx.predictExternalModel.auto')}</option>
            </select>
          </div>
        </div>

        <div id="ag-tfx-row-predict-custom-endpoint" class="ag-ns-row ag-ns-row-stack" hidden>
          <div class="ag-ns-row-text">
            <div id="ag-tfx-title-predictCustomEndpoint" class="ag-ns-row-title" data-i18n="typingPredictionFx.predictCustomEndpoint.title">${tr('typingPredictionFx.predictCustomEndpoint.title')}</div>
            <div id="ag-tfx-desc-predictCustomEndpoint" class="ag-ns-row-desc" data-i18n="typingPredictionFx.predictCustomEndpoint.desc">${tr('typingPredictionFx.predictCustomEndpoint.desc')}</div>
          </div>
          <div class="ag-tfx-field-grid">
            <label class="ag-tfx-field">
              <span class="ag-tfx-field-label" data-i18n="typingPredictionFx.predictCustomEndpoint.baseUrlLabel">${tr('typingPredictionFx.predictCustomEndpoint.baseUrlLabel')}</span>
              <input type="text" id="ag-tfx-inp-predictCustomBaseUrl" class="ag-ns-input ag-tfx-input" data-ag-tfx-input="predictCustomBaseUrl" autocomplete="off" spellcheck="false" placeholder="http://127.0.0.1:11434/v1" />
            </label>
            <label class="ag-tfx-field">
              <span class="ag-tfx-field-label" data-i18n="typingPredictionFx.predictCustomEndpoint.modelLabel">${tr('typingPredictionFx.predictCustomEndpoint.modelLabel')}</span>
              <input type="text" id="ag-tfx-inp-predictCustomModel" class="ag-ns-input ag-tfx-input" data-ag-tfx-input="predictCustomModel" autocomplete="off" spellcheck="false" placeholder="qwen2.5-coder:1.5b / deepseek-chat" />
            </label>
            <label class="ag-tfx-field">
              <span class="ag-tfx-field-label" data-i18n="typingPredictionFx.predictCustomEndpoint.apiKeyLabel">${tr('typingPredictionFx.predictCustomEndpoint.apiKeyLabel')}</span>
              <input type="password" id="ag-tfx-inp-predictCustomApiKey" class="ag-ns-input ag-tfx-input" data-ag-tfx-input="predictCustomApiKey" autocomplete="off" spellcheck="false" data-i18n-placeholder="typingPredictionFx.predictCustomEndpoint.apiKeyPlaceholder" placeholder="${tr('typingPredictionFx.predictCustomEndpoint.apiKeyPlaceholder')}" />
            </label>
          </div>
          <details id="ag-tfx-generation" class="ag-tfx-generation">
            <summary data-i18n="typingPredictionFx.generation.title">${tr('typingPredictionFx.generation.title')}</summary>
            <div class="ag-tfx-field-grid">
              <div class="ag-tfx-field">
                <label class="ag-tfx-field-label" for="ag-tfx-effort" data-i18n="typingPredictionFx.generation.effort">${tr('typingPredictionFx.generation.effort')}</label>
                <select id="ag-tfx-effort" class="ag-ns-select ag-tfx-select">
                  <option value="" data-i18n="typingPredictionFx.generation.default">${tr('typingPredictionFx.generation.default')}</option>
                  ${PREDICTION_EFFORTS.map(e => `<option value="${e}">${e}</option>`).join('')}
                </select>
              </div>
              <label class="ag-tfx-field">
                <span class="ag-tfx-field-label" data-i18n="typingPredictionFx.generation.next">${tr('typingPredictionFx.generation.next')}</span>
                <input type="number" min="1" max="4096" step="1" id="ag-tfx-inp-predictMaxTokens" class="ag-ns-input ag-tfx-input" />
              </label>
              <label class="ag-tfx-field">
                <span class="ag-tfx-field-label" data-i18n="typingPredictionFx.generation.inline">${tr('typingPredictionFx.generation.inline')}</span>
                <input type="number" min="1" max="4096" step="1" id="ag-tfx-inp-predictInlineMaxTokens" class="ag-ns-input ag-tfx-input" />
              </label>
            </div>
          </details>
        </div>

        <div id="ag-tfx-row-predict-strict-isolation" class="ag-ns-row is-switch-row" data-ag-tfx-switch-row="predictStrictIsolation" hidden>
          <div class="ag-ns-row-text">
            <div id="ag-tfx-title-predictStrictIsolation" class="ag-ns-row-title" data-i18n="typingPredictionFx.predictStrictIsolation.title">${tr('typingPredictionFx.predictStrictIsolation.title')}</div>
            <div id="ag-tfx-desc-predictStrictIsolation" class="ag-ns-row-desc" data-i18n="typingPredictionFx.predictStrictIsolation.desc">${tr('typingPredictionFx.predictStrictIsolation.desc')}</div>
          </div>
          <div class="ag-ns-control">
            <button type="button" id="ag-tfx-sw-predictStrictIsolation" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-tfx-switch="predictStrictIsolation" aria-labelledby="ag-tfx-title-predictStrictIsolation" aria-describedby="ag-tfx-desc-predictStrictIsolation"></button>
          </div>
        </div>

        <div id="ag-tfx-predict-diag-error" class="ag-tfx-diag-error" role="status" aria-live="polite" hidden>
          <span class="ag-tfx-diag-error-dot" aria-hidden="true"></span>
          <span id="ag-tfx-predict-diag-error-text" class="ag-tfx-diag-error-text"></span>
        </div>
      </div>

      <div id="ag-tfx-row-params-toggle" class="ag-ns-collapse-toggle-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="typingPredictionFx.params.title">${tr('typingPredictionFx.params.title')}</div>
          <div class="ag-ns-row-desc" data-i18n="typingPredictionFx.params.desc">${tr('typingPredictionFx.params.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-tfx-toggle-params" class="ag-ns-btn" aria-expanded="false" aria-controls="ag-tfx-params-body" data-label-expand="${tr('typingPredictionFx.params.expand')}" data-label-collapse="${tr('typingPredictionFx.params.collapse')}">
            <span id="ag-tfx-toggle-params-label" data-i18n="typingPredictionFx.params.expand">${tr('typingPredictionFx.params.expand')}</span>
            <svg class="ag-ns-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
      </div>

      <div id="ag-tfx-params-body" class="ag-tfx-params-body" hidden>
      <div id="ag-tfx-row-trigger-mode" class="ag-ns-row" data-ag-tfx-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-tfx-title-triggerMode" class="ag-ns-row-title" data-i18n="typingPredictionFx.triggerMode.title">${tr('typingPredictionFx.triggerMode.title')}</div>
          <div id="ag-tfx-desc-triggerMode" class="ag-ns-row-desc" data-i18n="typingPredictionFx.triggerMode.desc">${tr('typingPredictionFx.triggerMode.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" data-ag-tfx-seg="triggerMode" aria-labelledby="ag-tfx-title-triggerMode">
            <button type="button" id="ag-tfx-trigger-always-focus" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="always-focus" data-i18n="typingPredictionFx.triggerMode.alwaysFocus">${tr('typingPredictionFx.triggerMode.alwaysFocus')}</button>
            <button type="button" id="ag-tfx-trigger-prediction-only" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="prediction-only" data-i18n="typingPredictionFx.triggerMode.predictionOnly">${tr('typingPredictionFx.triggerMode.predictionOnly')}</button>
          </div>
        </div>
      </div>

      <div id="ag-tfx-row-palette" class="ag-ns-row ag-ns-row-stack" data-ag-tfx-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-tfx-title-palette" class="ag-ns-row-title" data-i18n="typingPredictionFx.palette.title">${tr('typingPredictionFx.palette.title')}</div>
          <div id="ag-tfx-desc-palette" class="ag-ns-row-desc" data-i18n="typingPredictionFx.palette.desc">${tr('typingPredictionFx.palette.desc')}</div>
        </div>
        <div id="ag-tfx-palette-groups" class="ag-tfx-palette-groups">${groupsHtml}</div>
      </div>

      <div id="ag-tfx-row-advanced-toggle" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="typingPredictionFx.advanced.title">${tr('typingPredictionFx.advanced.title')}</div>
          <div class="ag-ns-row-desc" data-i18n="typingPredictionFx.advanced.desc">${tr('typingPredictionFx.advanced.desc')}</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-tfx-toggle-advanced" class="ag-ns-btn" aria-expanded="false" aria-controls="ag-tfx-advanced-body" data-label-expand="${tr('typingPredictionFx.advanced.expand')}" data-label-collapse="${tr('typingPredictionFx.advanced.collapse')}">
            <span id="ag-tfx-toggle-advanced-label" data-i18n="typingPredictionFx.advanced.expand">${tr('typingPredictionFx.advanced.expand')}</span>
            <svg class="ag-ns-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
      </div>

      <div id="ag-tfx-advanced-body" class="ag-ns-collapse-body" hidden>
        <div id="ag-tfx-preview-card" class="ag-tfx-preview-card" data-ag-tfx-preview="true">
          <div class="ag-tfx-preview-bar">
            <span class="ag-tfx-preview-title" data-i18n="typingPredictionFx.preview.title">${tr('typingPredictionFx.preview.title')}</span>
            <div class="ag-tfx-preview-controls">
              <div class="ag-tfx-pv-group" role="group" aria-label="${tr('typingPredictionFx.preview.title')}">
                <button type="button" id="ag-tfx-pv-theme-auto" class="ag-tfx-pv-btn is-active" data-ag-tfx-pv-theme="auto" aria-pressed="true" data-i18n="typingPredictionFx.preview.themeAuto">${tr('typingPredictionFx.preview.themeAuto')}</button>
                <button type="button" id="ag-tfx-pv-theme-dark" class="ag-tfx-pv-btn" data-ag-tfx-pv-theme="dark" aria-pressed="false" data-i18n="typingPredictionFx.preview.themeDark">${tr('typingPredictionFx.preview.themeDark')}</button>
                <button type="button" id="ag-tfx-pv-theme-light" class="ag-tfx-pv-btn" data-ag-tfx-pv-theme="light" aria-pressed="false" data-i18n="typingPredictionFx.preview.themeLight">${tr('typingPredictionFx.preview.themeLight')}</button>
              </div>
              <button type="button" id="ag-tfx-preview-reset" class="ag-ns-btn ag-tfx-pv-reset" data-i18n="typingPredictionFx.reset.btn">${tr('typingPredictionFx.reset.btn')}</button>
            </div>
          </div>
          <div id="ag-tfx-preview-stage" class="ag-tfx-preview-stage" data-preview-theme="dark">
            <div id="ag-tfx-preview-editor" class="ag-tfx-preview-editor">
              <canvas id="ag-tfx-preview-canvas" class="ag-tfx-preview-canvas" aria-hidden="true"></canvas>
              <div class="ag-tfx-preview-line">
                <span id="ag-tfx-preview-typed" class="ag-tfx-preview-typed">${tr('typingPredictionFx.preview.demoTyped')}</span><span id="ag-tfx-preview-ghost" class="ag-tfx-preview-ghost">${tr('typingPredictionFx.preview.demoGhost')}</span><span id="ag-tfx-preview-tab" class="ag-tfx-preview-tab">Tab</span>
              </div>
            </div>
            <div class="ag-tfx-preview-toolbar" aria-hidden="true">
              <span class="ag-tfx-preview-tb-dots"><span class="ag-tfx-preview-tb-pill"></span><span class="ag-tfx-preview-tb-pill"></span></span>
              <span class="ag-tfx-preview-tb-send"></span>
            </div>
          </div>
        </div>

        <div id="ag-tfx-row-beam-range" class="ag-ns-row" data-ag-tfx-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="typingPredictionFx.beamRange.title">${tr('typingPredictionFx.beamRange.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="typingPredictionFx.beamRange.desc">${tr('typingPredictionFx.beamRange.desc')}</div>
          </div>
          <div class="ag-ns-control ag-tfx-range-wrap">
            <input type="range" id="ag-tfx-sl-beamRange" class="ag-tfx-range" data-ag-tfx-slider="beamRange" min="100" max="420" step="5" value="250" />
            <span id="ag-tfx-val-beamRange" class="ag-tfx-val">250px</span>
          </div>
        </div>

        <div id="ag-tfx-row-beam-spread" class="ag-ns-row" data-ag-tfx-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="typingPredictionFx.beamSpread.title">${tr('typingPredictionFx.beamSpread.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="typingPredictionFx.beamSpread.desc">${tr('typingPredictionFx.beamSpread.desc')}</div>
          </div>
          <div class="ag-ns-control ag-tfx-range-wrap">
            <input type="range" id="ag-tfx-sl-beamSpread" class="ag-tfx-range" data-ag-tfx-slider="beamSpread" min="0.5" max="2.0" step="0.05" value="1.0" />
            <span id="ag-tfx-val-beamSpread" class="ag-tfx-val">1.00x</span>
          </div>
        </div>

        <div id="ag-tfx-row-beam-alpha" class="ag-ns-row" data-ag-tfx-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="typingPredictionFx.beamAlpha.title">${tr('typingPredictionFx.beamAlpha.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="typingPredictionFx.beamAlpha.desc">${tr('typingPredictionFx.beamAlpha.desc')}</div>
          </div>
          <div class="ag-ns-control ag-tfx-range-wrap">
            <input type="range" id="ag-tfx-sl-beamAlpha" class="ag-tfx-range" data-ag-tfx-slider="beamAlpha" min="0.15" max="1.0" step="0.01" value="0.78" />
            <span id="ag-tfx-val-beamAlpha" class="ag-tfx-val">0.78</span>
          </div>
        </div>

        <div id="ag-tfx-row-particle-density" class="ag-ns-row" data-ag-tfx-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="typingPredictionFx.particleDensity.title">${tr('typingPredictionFx.particleDensity.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="typingPredictionFx.particleDensity.desc">${tr('typingPredictionFx.particleDensity.desc')}</div>
          </div>
          <div class="ag-ns-control ag-tfx-range-wrap">
            <input type="range" id="ag-tfx-sl-particleDensity" class="ag-tfx-range" data-ag-tfx-slider="particleDensity" min="0" max="2.0" step="0.05" value="1.0" />
            <span id="ag-tfx-val-particleDensity" class="ag-tfx-val">1.00x</span>
          </div>
        </div>

        <div id="ag-tfx-row-ghost-opacity" class="ag-ns-row" data-ag-tfx-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="typingPredictionFx.ghostOpacity.title">${tr('typingPredictionFx.ghostOpacity.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="typingPredictionFx.ghostOpacity.desc">${tr('typingPredictionFx.ghostOpacity.desc')}</div>
          </div>
          <div class="ag-ns-control ag-tfx-range-wrap">
            <input type="range" id="ag-tfx-sl-ghostOpacity" class="ag-tfx-range" data-ag-tfx-slider="ghostOpacity" min="0.35" max="0.95" step="0.01" value="0.78" />
            <span id="ag-tfx-val-ghostOpacity" class="ag-tfx-val">0.78</span>
          </div>
        </div>

        <div id="ag-tfx-row-accept-sweep" class="ag-ns-row is-switch-row" data-ag-tfx-switch-row="acceptSweep" data-ag-tfx-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div id="ag-tfx-title-acceptSweep" class="ag-ns-row-title" data-i18n="typingPredictionFx.acceptSweep.title">${tr('typingPredictionFx.acceptSweep.title')}</div>
            <div id="ag-tfx-desc-acceptSweep" class="ag-ns-row-desc" data-i18n="typingPredictionFx.acceptSweep.desc">${tr('typingPredictionFx.acceptSweep.desc')}</div>
          </div>
          <div class="ag-ns-control">
            <button type="button" id="ag-tfx-sw-acceptSweep" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-tfx-switch="acceptSweep" aria-labelledby="ag-tfx-title-acceptSweep" aria-describedby="ag-tfx-desc-acceptSweep"></button>
          </div>
        </div>

        <div id="ag-tfx-row-reset" class="ag-ns-row" data-ag-tfx-subcontrol-row="true" style="padding:12px 0 4px;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="typingPredictionFx.reset.title">${tr('typingPredictionFx.reset.title')}</div>
            <div class="ag-ns-row-desc" data-i18n="typingPredictionFx.reset.desc">${tr('typingPredictionFx.reset.desc')}</div>
          </div>
          <div class="ag-ns-control">
            <button type="button" id="ag-tfx-btn-reset" class="ag-ns-btn" data-i18n="typingPredictionFx.reset.btn">${tr('typingPredictionFx.reset.btn')}</button>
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

  function initTypingPredictionSettings(root, handlers = {}) {
    const sec = findInRoot(root, 'ag-ns-sec-typing-fx');
    if (!sec) return;
    const ownerDoc = handlers.document || sec.ownerDocument || (typeof document !== 'undefined' ? document : null);
    disposeStaleTypingPreviewForDoc(ownerDoc, sec, false);
    if (sec.__agTfxInitialized) {
      if (sec.__agTfxPreviewCtrl && sec.__agTfxPreviewCtrl.getMetrics?.()?.disposed) {
        sec.__agTfxPreviewCtrl = createTypingPredictionPreviewController(root, {
          document: ownerDoc,
          window: handlers.window,
          initialConfig: sec.__agTfxLastCfg || handlers.initialConfig,
          isLightTheme: Boolean(handlers.isLightTheme)
        });
      }
      return {
        dispose: () => sec.__agTfxDisposeSettings?.(),
        clearDebounceTimers: () => sec.__agTfxClearDebounceTimers?.()
      };
    }
    sec.__agTfxInitialized = true;

    const settingsWin = handlers.window || ownerDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const setTimerFn = (settingsWin && typeof settingsWin.setTimeout === 'function')
      ? settingsWin.setTimeout.bind(settingsWin)
      : setTimeout;
    const clearTimerFn = (settingsWin && typeof settingsWin.clearTimeout === 'function')
      ? settingsWin.clearTimeout.bind(settingsWin)
      : clearTimeout;
    const customInputDebounceTimers = new Map();
    const clearTimerForKey = (key) => {
      const existing = customInputDebounceTimers.get(key);
      if (existing != null) {
        try { clearTimerFn(existing); } catch { }
        customInputDebounceTimers.delete(key);
      }
    };
    const clearCustomInputDebounceTimers = () => {
      for (const timerId of customInputDebounceTimers.values()) {
        try { clearTimerFn(timerId); } catch { }
      }
      customInputDebounceTimers.clear();
    };
    sec.__agTfxClearDebounceTimers = clearCustomInputDebounceTimers;
    let settingsDetachMo = null;
    let settingsEntry = null;
    let settingsDisposed = false;
    const disposeSettings = () => {
      clearCustomInputDebounceTimers();
      if (settingsDisposed) return;
      settingsDisposed = true;
      try { settingsDetachMo?.disconnect?.(); } catch { }
      settingsDetachMo = null;
      if (sec.__agTfxPreviewCtrl && !sec.__agTfxPreviewCtrl.getMetrics?.()?.disposed) {
        try { sec.__agTfxPreviewCtrl.dispose(); } catch { }
      }
      if (ownerDoc && settingsEntry && activeTypingSettingsByDoc.get(ownerDoc) === settingsEntry) {
        activeTypingSettingsByDoc.delete(ownerDoc);
      }
      if (lastActiveTypingSettings === settingsEntry) {
        lastActiveTypingSettings = null;
      }
    };
    sec.__agTfxDisposeSettings = disposeSettings;
    settingsEntry = { sec, dispose: disposeSettings };
    if (ownerDoc) activeTypingSettingsByDoc.set(ownerDoc, settingsEntry);
    lastActiveTypingSettings = settingsEntry;

    const onPatch = typeof handlers.onPatch === 'function' ? handlers.onPatch : () => { };
    const onReset = typeof handlers.onReset === 'function' ? handlers.onReset : () => { };

    const toggleSwitch = (btn, key) => {
      if (!btn || btn.disabled) return;
      const nextVal = btn.getAttribute('aria-checked') !== 'true';
      onPatch({ [key]: nextVal });
    };

    const swEnabled = findInRoot(root, 'ag-tfx-sw-enabled');
    const swPredictEnabled = findInRoot(root, 'ag-tfx-sw-predictEnabled');
    const swAcceptSweep = findInRoot(root, 'ag-tfx-sw-acceptSweep');
    const swStrictIsolation = findInRoot(root, 'ag-tfx-sw-predictStrictIsolation');
    swEnabled?.addEventListener?.('click', (e) => {
      e.stopPropagation?.();
      toggleSwitch(swEnabled, 'enabled');
    });
    swPredictEnabled?.addEventListener?.('click', (e) => {
      e.stopPropagation?.();
      toggleSwitch(swPredictEnabled, 'predictEnabled');
    });
    swAcceptSweep?.addEventListener?.('click', (e) => {
      e.stopPropagation?.();
      toggleSwitch(swAcceptSweep, 'acceptSweep');
    });
    swStrictIsolation?.addEventListener?.('click', (e) => {
      e.stopPropagation?.();
      toggleSwitch(swStrictIsolation, 'predictStrictIsolation');
    });

    const swRows = sec.querySelectorAll ? Array.from(sec.querySelectorAll('[data-ag-tfx-switch-row]')) : [];
    for (const rowEl of swRows) {
      rowEl.addEventListener?.('click', (e) => {
        if (e?.target?.closest?.('button, input, select')) return;
        const key = rowEl.getAttribute('data-ag-tfx-switch-row');
        const targetBtn = key === 'enabled'
          ? swEnabled
          : (key === 'predictEnabled'
            ? swPredictEnabled
            : (key === 'predictStrictIsolation' ? swStrictIsolation : swAcceptSweep));
        toggleSwitch(targetBtn, key);
      });
    }

    const loadExternalModelsFn = typeof handlers.loadExternalModels === 'function' ? handlers.loadExternalModels : null;
    sec.__agTfxLoadExternalModels = loadExternalModelsFn;

    const extractExternalModelItems = (payload) => {
      const providers = Array.isArray(payload)
        ? payload
        : (Array.isArray(payload?.config?.providers)
          ? payload.config.providers
          : (Array.isArray(payload?.providers) ? payload.providers : []));
      const items = [];
      const seen = new Set();
      for (const p of providers) {
        if (!p || typeof p !== 'object' || p.enabled === false) continue;
        const pid = String(p.id || '').trim();
        if (!pid) continue;
        const pName = String(p.name || pid).trim();
        const models = Array.isArray(p.models) ? p.models : [];
        for (const m of models) {
          if (!m || typeof m !== 'object' || m.enabled === false) continue;
          const mid = String(m.upstreamId || m.id || '').trim();
          if (!mid) continue;
          const val = `${pid}::${mid}`;
          if (seen.has(val)) continue;
          seen.add(val);
          const mLabel = String(m.label || mid).trim();
          items.push({ value: val, label: `${pName} · ${mLabel}` });
        }
      }
      return items;
    };

    sec.__agTfxTriggerLoadModels = () => {
      if (!loadExternalModelsFn || sec.__agTfxLoadingModels || sec.isConnected === false) return;
      sec.__agTfxLoadingModels = true;
      Promise.resolve()
        .then(() => loadExternalModelsFn())
        .then((res) => {
          if (sec.isConnected === false) return;
          sec.__agTfxExternalModelsLoaded = true;
          sec.__agTfxExternalModelsList = extractExternalModelItems(res);
          if (sec.__agTfxLastCfg && sec.isConnected !== false) {
            renderTypingPredictionSettings(root, sec.__agTfxLastCfg, sec.__agTfxLastRenderOpts || {});
          }
        })
        .catch(() => {
          if (sec.isConnected === false) return;
          sec.__agTfxExternalModelsLoaded = true;
          if (!Array.isArray(sec.__agTfxExternalModelsList)) sec.__agTfxExternalModelsList = [];
        })
        .finally(() => {
          sec.__agTfxLoadingModels = false;
        });
    };

    const selPredictBackend = findInRoot(root, 'ag-tfx-sel-predictBackend');
    selPredictBackend?.addEventListener?.('change', () => {
      const nextBackend = String(selPredictBackend.value || 'host_account').trim();
      if (nextBackend === 'external_models') {
        sec.__agTfxTriggerLoadModels?.();
      }
      onPatch({ predictBackend: nextBackend });
    });

    const selPredictExtModel = findInRoot(root, 'ag-tfx-sel-predictExternalModel');
    selPredictExtModel?.addEventListener?.('change', () => {
      const nextModel = String(selPredictExtModel.value || 'auto').trim() || 'auto';
      onPatch({ predictExternalModel: nextModel });
    });

    const openModelsBtn = findInRoot(root, 'ag-tfx-btn-open-models-page');
    openModelsBtn?.addEventListener?.('click', () => {
      if (typeof handlers.onOpenModelsPage === 'function') {
        handlers.onOpenModelsPage();
      } else {
        const navBtn = (typeof document !== 'undefined' && document.getElementById)
          ? document.getElementById('ag-cm-host-settings-models-nav')
          : null;
        navBtn?.click?.();
      }
    });

    const effort = findInRoot(root, 'ag-tfx-effort');
    effort?.addEventListener?.('change', () => onPatch({ predictReasoningEffort: effort.value }));
    for (const key of ['predictMaxTokens', 'predictInlineMaxTokens']) {
      const input = findInRoot(root, 'ag-tfx-inp-' + key);
      input?.addEventListener?.('change', () => {
        if (input.value && !input.checkValidity()) {
          input.reportValidity();
          input.value = String(sec.__agTfxLastCfg?.[key] ?? TYPING_PREDICTION_FX_DEFAULTS[key]);
          return;
        }
        const value = input.value ? Number(input.value) : TYPING_PREDICTION_FX_DEFAULTS[key];
        input.value = String(value);
        onPatch({ [key]: value });
      });
    }

    const textInputDefs = [
      { id: 'ag-tfx-inp-predictCustomBaseUrl', key: 'predictCustomBaseUrl' },
      { id: 'ag-tfx-inp-predictCustomModel', key: 'predictCustomModel' },
      { id: 'ag-tfx-inp-predictCustomApiKey', key: 'predictCustomApiKey' }
    ];
    for (const def of textInputDefs) {
      const inp = findInRoot(root, def.id);
      if (!inp) continue;
      const emitVal = () => {
        clearTimerForKey(def.key);
        onPatch({ [def.key]: String(inp.value || '') });
      };
      inp.addEventListener?.('input', () => {
        clearTimerForKey(def.key);
        const timerId = setTimerFn(() => {
          customInputDebounceTimers.delete(def.key);
          if (settingsDisposed || sec.isConnected === false) return;
          onPatch({ [def.key]: String(inp.value || '') });
        }, 220);
        customInputDebounceTimers.set(def.key, timerId);
      });
      inp.addEventListener?.('change', emitVal);
    }

    const segGroup = sec.querySelector?.('[data-ag-tfx-seg="triggerMode"]');
    if (segGroup && segGroup.querySelectorAll) {
      for (const btn of segGroup.querySelectorAll('button[data-val]')) {
        btn.addEventListener?.('click', () => {
          if (btn.disabled) return;
          const val = btn.getAttribute('data-val');
          if (val) onPatch({ triggerMode: val });
        });
      }
    }

    const previewCtrl = createTypingPredictionPreviewController(root, {
      document: ownerDoc,
      window: handlers.window,
      initialConfig: handlers.initialConfig,
      isLightTheme: Boolean(handlers.isLightTheme)
    });
    if (previewCtrl) {
      sec.__agTfxPreviewCtrl = previewCtrl;
    } else {
      const SettingsMO = (typeof settingsWin?.MutationObserver === 'function' ? settingsWin.MutationObserver : null)
        || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (SettingsMO) {
        try {
          const detachTargets = new Set();
          if (sec.parentElement) detachTargets.add(sec.parentElement);
          if (root && root.parentElement) detachTargets.add(root.parentElement);
          if (detachTargets.size > 0) {
            settingsDetachMo = new SettingsMO(() => {
              if (sec.isConnected === false) {
                disposeSettings();
              }
            });
            for (const parentNode of detachTargets) {
              settingsDetachMo.observe(parentNode, { childList: true });
            }
          }
        } catch {
          settingsDetachMo = null;
        }
      }
    }

    const palBtns = sec.querySelectorAll ? Array.from(sec.querySelectorAll('[data-ag-tfx-palette]')) : [];
    for (const btn of palBtns) {
      btn.addEventListener?.('click', () => {
        if (btn.disabled) return;
        const palId = btn.getAttribute('data-ag-tfx-palette');
        if (palId) {
          if (sec.__agTfxLastCfg) {
            sec.__agTfxLastCfg = normalizeTypingPredictionFxConfig({ ...sec.__agTfxLastCfg, palette: palId });
            sec.__agTfxPreviewCtrl?.setConfig?.(sec.__agTfxLastCfg);
          }
          onPatch({ palette: palId });
        }
      });
    }

    const paramsBtn = findInRoot(root, 'ag-tfx-toggle-params');
    const paramsBody = findInRoot(root, 'ag-tfx-params-body');
    const paramsLbl = findInRoot(root, 'ag-tfx-toggle-params-label');
    if (paramsBtn && paramsBody) {
      paramsBtn.addEventListener?.('click', () => {
        const nextOpen = Boolean(paramsBody.hidden);
        sec.__agTfxParamsManualOpen = nextOpen;
        paramsBody.hidden = !nextOpen;
        paramsBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        if (paramsLbl) {
          const expTxt = paramsBtn.getAttribute('data-label-expand') || 'Preview Glow Parameters';
          const colTxt = paramsBtn.getAttribute('data-label-collapse') || 'Hide Glow Parameters';
          paramsLbl.textContent = nextOpen ? colTxt : expTxt;
        }
        sec.__agTfxPreviewCtrl?.syncVisibility?.();
      });
    }

    const advBtn = findInRoot(root, 'ag-tfx-toggle-advanced');
    const advBody = findInRoot(root, 'ag-tfx-advanced-body');
    const advLbl = findInRoot(root, 'ag-tfx-toggle-advanced-label');
    if (advBtn && advBody) {
      advBtn.addEventListener?.('click', () => {
        const nextOpen = Boolean(advBody.hidden);
        advBody.hidden = !nextOpen;
        advBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        if (advLbl) {
          const expTxt = advBtn.getAttribute('data-label-expand') || '展开参数';
          const colTxt = advBtn.getAttribute('data-label-collapse') || '收起参数';
          advLbl.textContent = nextOpen ? colTxt : expTxt;
        }
        sec.__agTfxPreviewCtrl?.syncVisibility?.();
      });
    }

    const sliders = sec.querySelectorAll ? Array.from(sec.querySelectorAll('input[data-ag-tfx-slider]')) : [];
    for (const inp of sliders) {
      const handleInput = () => {
        if (inp.disabled) return;
        const key = inp.getAttribute('data-ag-tfx-slider');
        if (key) {
          const val = Number(inp.value);
          if (sec.__agTfxLastCfg) {
            sec.__agTfxLastCfg = normalizeTypingPredictionFxConfig({ ...sec.__agTfxLastCfg, [key]: val });
            sec.__agTfxPreviewCtrl?.setConfig?.(sec.__agTfxLastCfg);
          }
          onPatch({ [key]: val });
        }
      };
      inp.addEventListener?.('input', handleInput);
      inp.addEventListener?.('change', handleInput);
    }

    const resetBtn = findInRoot(root, 'ag-tfx-btn-reset');
    resetBtn?.addEventListener?.('click', () => {
      if (resetBtn.disabled) return;
      onReset();
    });
    const pvResetBtn = findInRoot(root, 'ag-tfx-preview-reset');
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
    return {
      dispose: disposeSettings,
      clearDebounceTimers: clearCustomInputDebounceTimers
    };
  }

  function renderTypingPredictionSettings(root, rawConfig, opts = {}) {
    const sec = findInRoot(root, 'ag-ns-sec-typing-fx');
    if (!sec) return;
    const cfg = normalizeTypingPredictionFxConfig(rawConfig);
    const disabledSubs = !cfg.enabled;
    const tFn = typeof opts.t === 'function' ? opts.t : null;
    const lang = opts.lang || 'zh-CN';
    const litePaused = Boolean(
      opts.litePerformanceMode === true
      || sec.ownerDocument?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true'
    );
    const liteBanner = findInRoot(root, 'ag-tfx-lite-pause-banner');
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

    setSwitch(findInRoot(root, 'ag-tfx-sw-enabled'), cfg.enabled, false);
    setSwitch(findInRoot(root, 'ag-tfx-sw-predictEnabled'), cfg.predictEnabled, false);
    setSwitch(findInRoot(root, 'ag-tfx-sw-acceptSweep'), cfg.acceptSweep, disabledSubs);
    setSwitch(findInRoot(root, 'ag-tfx-sw-predictStrictIsolation'), cfg.predictStrictIsolation, false);

    sec.__agTfxLastRenderOpts = opts;
    if (Array.isArray(opts.externalModelsList)) {
      sec.__agTfxExternalModelsLoaded = true;
      sec.__agTfxExternalModelsList = opts.externalModelsList.slice();
    }

    const backendPanel = findInRoot(root, 'ag-tfx-predict-backend-panel');
    const predictionActive = cfg.predictEnabled || opts.nextPromptEnabled === true;
    if (backendPanel) backendPanel.hidden = !predictionActive;

    const enhanceSelectFn = typeof opts.enhanceSelect === 'function' ? opts.enhanceSelect : null;

    const selPredictBackend = findInRoot(root, 'ag-tfx-sel-predictBackend');
    if (selPredictBackend) {
      selPredictBackend.value = cfg.predictBackend;
      const optMap = [
        ['host_account', 'typingPredictionFx.predictBackend.hostAccount'],
        ['external_models', 'typingPredictionFx.predictBackend.externalModels'],
        ['custom_endpoint', 'typingPredictionFx.predictBackend.customEndpoint'],
        ['local_only', 'typingPredictionFx.predictBackend.localOnly']
      ];
      const optsList = selPredictBackend.querySelectorAll ? Array.from(selPredictBackend.querySelectorAll('option')) : [];
      for (const [val, i18nKey] of optMap) {
        const optEl = optsList.find((o) => o.value === val || o.getAttribute?.('value') === val);
        if (optEl) optEl.textContent = resolveText(i18nKey, lang, tFn);
      }
      if (enhanceSelectFn) enhanceSelectFn(selPredictBackend);
      if (selPredictBackend._agNsDdCtrl) {
        if (selPredictBackend._agNsDdCtrl.trigger) {
          selPredictBackend._agNsDdCtrl.trigger.disabled = Boolean(selPredictBackend.disabled);
        }
        selPredictBackend._agNsDdCtrl.sync?.();
      }
    }

    const isExtModels = cfg.predictBackend === 'external_models';
    const isCustomEp = cfg.predictBackend === 'custom_endpoint';
    const showStrictIsolation = isExtModels || isCustomEp;

    const rowExtModel = findInRoot(root, 'ag-tfx-row-predict-ext-model');
    if (rowExtModel) rowExtModel.hidden = !isExtModels;
    const rowCustomEp = findInRoot(root, 'ag-tfx-row-predict-custom-endpoint');
    if (rowCustomEp) rowCustomEp.hidden = !isCustomEp;
    const rowStrictIso = findInRoot(root, 'ag-tfx-row-predict-strict-isolation');
    if (rowStrictIso) rowStrictIso.hidden = !showStrictIsolation;

    if (cfg.predictEnabled && isExtModels && !sec.__agTfxExternalModelsLoaded && typeof sec.__agTfxTriggerLoadModels === 'function') {
      sec.__agTfxTriggerLoadModels();
    }

    const selExtModel = findInRoot(root, 'ag-tfx-sel-predictExternalModel');
    const emptyHintEl = findInRoot(root, 'ag-tfx-ext-models-empty-hint');
    if (selExtModel) {
      const ownerDoc = selExtModel.ownerDocument || (root && typeof root.createElement === 'function' ? root : (typeof document !== 'undefined' ? document : null));
      const modelItems = Array.isArray(sec.__agTfxExternalModelsList) ? sec.__agTfxExternalModelsList : [];
      const autoLabel = resolveText('typingPredictionFx.predictExternalModel.auto', lang, tFn);
      const desired = [{ value: 'auto', label: autoLabel }, ...modelItems];
      const savedVal = cfg.predictExternalModel || 'auto';
      if (savedVal !== 'auto' && !desired.some((it) => it.value === savedVal)) {
        desired.push({ value: savedVal, label: savedVal });
      }
      const sig = desired.map((it) => `${it.value}=${it.label}`).join('|');
      if (selExtModel.__agTfxOptSig !== sig && ownerDoc && typeof ownerDoc.createElement === 'function') {
        if ('textContent' in selExtModel) selExtModel.textContent = '';
        else if (Array.isArray(selExtModel.childNodes)) selExtModel.childNodes.length = 0;
        for (const item of desired) {
          const o = ownerDoc.createElement('option');
          o.value = item.value;
          o.setAttribute?.('value', item.value);
          o.textContent = item.label;
          selExtModel.appendChild?.(o);
        }
        selExtModel.__agTfxOptSig = sig;
      }
      selExtModel.value = savedVal;
      if (enhanceSelectFn) enhanceSelectFn(selExtModel);
      if (selExtModel._agNsDdCtrl) {
        if (selExtModel._agNsDdCtrl.trigger) {
          selExtModel._agNsDdCtrl.trigger.disabled = Boolean(selExtModel.disabled);
        }
        selExtModel._agNsDdCtrl.sync?.();
      }
      if (emptyHintEl) {
        emptyHintEl.hidden = !(sec.__agTfxExternalModelsLoaded && modelItems.length === 0);
      }
    }

    const activeElNow = (root && root.activeElement)
      || (sec.ownerDocument && sec.ownerDocument.activeElement)
      || (typeof document !== 'undefined' ? document.activeElement : null);
    const syncTextInput = (id, val, placeholderKey) => {
      const inp = findInRoot(root, id);
      if (!inp) return;
      if (activeElNow !== inp) {
        inp.value = String(val || '');
      }
      if (placeholderKey) {
        const ph = resolveText(placeholderKey, lang, tFn);
        if (ph) inp.setAttribute?.('placeholder', ph);
      }
    };
    syncTextInput('ag-tfx-inp-predictCustomBaseUrl', cfg.predictCustomBaseUrl, '');
    syncTextInput('ag-tfx-inp-predictCustomModel', cfg.predictCustomModel, '');
    syncTextInput('ag-tfx-inp-predictCustomApiKey', cfg.predictCustomApiKey, 'typingPredictionFx.predictCustomEndpoint.apiKeyPlaceholder');

    const generation = findInRoot(root, 'ag-tfx-generation');
    if (generation) generation.hidden = !isCustomEp || /:generateContent(?:[?#]|$)/i.test(cfg.predictCustomBaseUrl);
    const effort = findInRoot(root, 'ag-tfx-effort');
    if (effort) {
      effort.value = cfg.predictReasoningEffort;
      if (enhanceSelectFn) enhanceSelectFn(effort);
      effort._agNsDdCtrl?.sync?.();
    }
    syncTextInput('ag-tfx-inp-predictMaxTokens', cfg.predictMaxTokens);
    syncTextInput('ag-tfx-inp-predictInlineMaxTokens', cfg.predictInlineMaxTokens);

    const diagErrBox = findInRoot(root, 'ag-tfx-predict-diag-error');
    const diagErrText = findInRoot(root, 'ag-tfx-predict-diag-error-text');
    if (diagErrBox && diagErrText) {
      let diag = (opts && opts.predictorDiagnostics && typeof opts.predictorDiagnostics === 'object')
        ? opts.predictorDiagnostics
        : null;
      if (!diag) {
        try {
          if (typeof globalThis !== 'undefined' && typeof globalThis.__AGContextMeter?.typingPredictor?.getDiagnostics === 'function') {
            diag = globalThis.__AGContextMeter.typingPredictor.getDiagnostics();
          }
        } catch { }
      }
      let failureReason = '';
      if (cfg.predictEnabled && cfg.predictBackend !== 'local_only' && diag && typeof diag === 'object') {
        const directReason = typeof diag.lastFailureReason === 'string' ? diag.lastFailureReason.trim() : '';
        if (directReason) {
          failureReason = directReason;
        } else {
          const errCnt = Number(diag.metrics?.aiErrorCount) || 0;
          const okCnt = Number(diag.metrics?.aiSuccessCount) || 0;
          if (errCnt > 0 && okCnt === 0 && Array.isArray(diag.recentLogs)) {
            for (let i = diag.recentLogs.length - 1; i >= 0; i--) {
              const entry = diag.recentLogs[i];
              if (entry && entry.stage === 'failed' && entry.reason) {
                failureReason = String(entry.reason).trim();
                break;
              }
            }
            if (!failureReason) failureReason = 'request_failed';
          }
        }
      }
      if (isCustomEp && predictionActive && (failureReason === 'prediction_output_limit'
          || (opts.nextPromptEnabled && opts.nextPromptReason === 'prediction_output_limit'))) {
        diagErrText.textContent = resolveText('typingPredictionFx.generation.truncated', lang, tFn);
        diagErrBox.hidden = false;
      } else if (failureReason) {
        diagErrText.textContent = `AI Error: ${failureReason}`;
        diagErrBox.hidden = false;
      } else {
        diagErrText.textContent = '';
        diagErrBox.hidden = true;
      }
    }

    const subRows = sec.querySelectorAll ? Array.from(sec.querySelectorAll('[data-ag-tfx-subcontrol-row]')) : [];
    for (const row of subRows) {
      row.classList?.toggle?.('ag-tfx-row-disabled', disabledSubs);
      row.setAttribute?.('aria-disabled', disabledSubs ? 'true' : 'false');
    }

    const segGroup = sec.querySelector?.('[data-ag-tfx-seg="triggerMode"]');
    if (segGroup && segGroup.querySelectorAll) {
      for (const btn of segGroup.querySelectorAll('button[data-val]')) {
        const active = btn.getAttribute('data-val') === cfg.triggerMode;
        btn.classList?.toggle?.('is-active', active);
        btn.setAttribute?.('aria-checked', active ? 'true' : 'false');
        btn.disabled = disabledSubs;
      }
    }

    const palBtns = sec.querySelectorAll ? Array.from(sec.querySelectorAll('[data-ag-tfx-palette]')) : [];
    for (const btn of palBtns) {
      const active = btn.getAttribute('data-ag-tfx-palette') === cfg.palette;
      btn.classList?.toggle?.('is-active', active);
      btn.setAttribute?.('aria-checked', active ? 'true' : 'false');
      btn.disabled = disabledSubs;
    }

    const sliderSpecs = [
      { key: 'beamRange', fmt: (v) => `${Math.round(v)}px` },
      { key: 'beamSpread', fmt: (v) => `${Number(v).toFixed(2)}x` },
      { key: 'beamAlpha', fmt: (v) => Number(v).toFixed(2) },
      { key: 'particleDensity', fmt: (v) => `${Number(v).toFixed(2)}x` },
      { key: 'ghostOpacity', fmt: (v) => Number(v).toFixed(2) }
    ];
    for (const sp of sliderSpecs) {
      const inp = findInRoot(root, `ag-tfx-sl-${sp.key}`);
      const valEl = findInRoot(root, `ag-tfx-val-${sp.key}`);
      if (inp) {
        inp.value = String(cfg[sp.key]);
        inp.disabled = disabledSubs;
      }
      if (valEl) valEl.textContent = sp.fmt(cfg[sp.key]);
    }
    const enhanceFn = (typeof enhanceRangeSliders === 'function' && enhanceRangeSliders)
      || globalThis?.enhanceRangeSliders
      || null;
    if (enhanceFn) {
      try { enhanceFn(sec); } catch { }
    }

    const resetBtn = findInRoot(root, 'ag-tfx-btn-reset');
    if (resetBtn) resetBtn.disabled = disabledSubs;
    const pvResetBtn = findInRoot(root, 'ag-tfx-preview-reset');
    if (pvResetBtn) pvResetBtn.disabled = disabledSubs;

    sec.__agTfxLastCfg = cfg;
    if (sec.__agTfxPreviewCtrl) {
      sec.__agTfxPreviewCtrl.setLocale(lang, tFn);
      if (typeof opts.isLightTheme === 'boolean') {
        sec.__agTfxPreviewCtrl.setHostLightTheme(opts.isLightTheme);
      }
      sec.__agTfxPreviewCtrl.setConfig(cfg);
      sec.__agTfxPreviewCtrl.syncVisibility();
    }

    const anyMasterOn = Boolean(cfg.enabled || cfg.predictEnabled);
    const paramsToggleRow = findInRoot(root, 'ag-tfx-row-params-toggle');
    const paramsBtn = findInRoot(root, 'ag-tfx-toggle-params');
    const paramsBody = findInRoot(root, 'ag-tfx-params-body');
    const paramsLbl = findInRoot(root, 'ag-tfx-toggle-params-label');
    if (anyMasterOn && sec.__agTfxPrevAnyOn === false) {
      sec.__agTfxParamsManualOpen = false;
    } else if (!anyMasterOn && sec.__agTfxPrevAnyOn === true) {
      sec.__agTfxParamsManualOpen = false;
    }
    sec.__agTfxPrevAnyOn = anyMasterOn;
    const showParamsBody = anyMasterOn || Boolean(sec.__agTfxParamsManualOpen);
    if (paramsToggleRow) paramsToggleRow.hidden = anyMasterOn;
    if (paramsBody) paramsBody.hidden = !showParamsBody;
    if (paramsBtn) {
      const pExpTxt = resolveText('typingPredictionFx.params.expand', lang, tFn);
      const pColTxt = resolveText('typingPredictionFx.params.collapse', lang, tFn);
      paramsBtn.setAttribute('data-label-expand', pExpTxt);
      paramsBtn.setAttribute('data-label-collapse', pColTxt);
      paramsBtn.setAttribute('aria-expanded', showParamsBody ? 'true' : 'false');
      if (paramsLbl) paramsLbl.textContent = showParamsBody ? pColTxt : pExpTxt;
    }

    const advBtn = findInRoot(root, 'ag-tfx-toggle-advanced');
    const advBody = findInRoot(root, 'ag-tfx-advanced-body');
    const advLbl = findInRoot(root, 'ag-tfx-toggle-advanced-label');
    if (advBtn) {
      const expTxt = resolveText('typingPredictionFx.advanced.expand', lang, tFn);
      const colTxt = resolveText('typingPredictionFx.advanced.collapse', lang, tFn);
      advBtn.setAttribute('data-label-expand', expTxt);
      advBtn.setAttribute('data-label-collapse', colTxt);
      if (advLbl) advLbl.textContent = (advBody && !advBody.hidden) ? colTxt : expTxt;
    }
  }

  function buildTypingPredictionSearchEntries(opts = {}) {
    const tx = typeof opts.tx === 'function' ? opts.tx : (k, fb) => fb || k;
    const sectionTitle = opts.sectionTitle || tx('typingPredictionFx.group.title', '打字预测光效');
    return [
      {
        id: 'typingPredictionFx.enabled',
        label: tx('typingPredictionFx.enabled.title', '启用打字预测光效'),
        description: tx('typingPredictionFx.enabled.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-enabled',
        keywords: ['typing prediction', 'searchlight', 'cursor beam', 'stardust', '打字预测', '探照光束', '星尘', '光标']
      },
      {
        id: 'typingPredictionFx.predictEnabled',
        label: tx('typingPredictionFx.predictEnabled.title', '启用智能续写预测'),
        description: tx('typingPredictionFx.predictEnabled.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-predict-enabled',
        keywords: ['smart typing prediction', 'inline completion', 'typeahead', 'ghost text', 'tab accept', '智能续写预测', '打字续写', '预测字', '追问预测', 'tab 采纳']
      },
      {
        id: 'typingPredictionFx.predictBackend',
        label: tx('typingPredictionFx.predictBackend.title', '预测推理后端'),
        description: tx('typingPredictionFx.predictBackend.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-predict-backend',
        keywords: ['ollama', 'lm studio', 'deepseek', 'openai', 'predict backend', 'strict isolation', 'local only', '预测后端', '推理后端', '本地补全', '主账号隔离', '自定义端点']
      },
      {
        id: 'typingPredictionFx.predictExternalModel',
        label: tx('typingPredictionFx.predictExternalModel.title', 'External model'),
        description: tx('typingPredictionFx.predictExternalModel.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-predict-ext-model',
        keywords: ['external model', 'model providers', 'typeahead model', tx('typingPredictionFx.predictBackend.externalModels', '')]
      },
      {
        id: 'typingPredictionFx.predictCustomEndpoint',
        label: tx('typingPredictionFx.predictCustomEndpoint.title', 'Custom OpenAI-compatible endpoint'),
        description: tx('typingPredictionFx.predictCustomEndpoint.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-predict-custom-endpoint',
        keywords: ['custom endpoint', 'openai compatible', 'ollama', 'lm studio', 'vllm', 'base url', 'reasoning_effort', 'max_tokens',
          tx('typingPredictionFx.generation.title', ''), tx('typingPredictionFx.generation.effort', ''), tx('typingPredictionFx.predictBackend.customEndpoint', '')]
      },
      {
        id: 'typingPredictionFx.predictStrictIsolation',
        label: tx('typingPredictionFx.predictStrictIsolation.title', 'Strict primary account isolation'),
        description: tx('typingPredictionFx.predictStrictIsolation.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-predict-strict-isolation',
        keywords: ['strict isolation', 'account isolation', 'no fallback', 'privacy', tx('typingPredictionFx.predictStrictIsolation.desc', '')]
      },
      {
        id: 'typingPredictionFx.triggerMode',
        label: tx('typingPredictionFx.triggerMode.title', '光束触发模式'),
        description: tx('typingPredictionFx.triggerMode.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-trigger-mode',
        keywords: ['trigger mode', 'always focus', 'prediction only', '打字即亮', '仅预测字时亮']
      },
      {
        id: 'typingPredictionFx.palette',
        label: tx('typingPredictionFx.palette.title', '光束色板'),
        description: tx('typingPredictionFx.palette.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-palette',
        keywords: ['palette', 'starlight', 'google', 'cc', 'codex', 'harness', 'tools & harnesses', 'claude', 'deepseek', 'aurora', 'sakura', '光束色板', '星雾蓝白', '智能体与工具']
      },
      {
        id: 'typingPredictionFx.advanced',
        label: tx('typingPredictionFx.advanced.title', '高级光学参数'),
        description: tx('typingPredictionFx.advanced.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-advanced-toggle',
        expandTarget: 'tfx-advanced',
        keywords: ['advanced optics', 'beam params', '高级光学参数', '打字预测参数']
      },
      {
        id: 'typingPredictionFx.beamRange',
        label: tx('typingPredictionFx.beamRange.title', '光束射程'),
        description: tx('typingPredictionFx.beamRange.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-beam-range',
        expandTarget: 'tfx-advanced',
        keywords: ['beam range', '光束射程', '射程']
      },
      {
        id: 'typingPredictionFx.beamSpread',
        label: tx('typingPredictionFx.beamSpread.title', '光锥扩散'),
        description: tx('typingPredictionFx.beamSpread.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-beam-spread',
        expandTarget: 'tfx-advanced',
        keywords: ['beam spread', '光锥扩散', '扩散角度']
      },
      {
        id: 'typingPredictionFx.beamAlpha',
        label: tx('typingPredictionFx.beamAlpha.title', '光束亮度'),
        description: tx('typingPredictionFx.beamAlpha.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-beam-alpha',
        expandTarget: 'tfx-advanced',
        keywords: ['beam alpha', 'beam brightness', '光束亮度', '亮度']
      },
      {
        id: 'typingPredictionFx.particleDensity',
        label: tx('typingPredictionFx.particleDensity.title', '星尘密度'),
        description: tx('typingPredictionFx.particleDensity.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-particle-density',
        expandTarget: 'tfx-advanced',
        keywords: ['particle density', 'stardust', '星尘密度', '粒子']
      },
      {
        id: 'typingPredictionFx.ghostOpacity',
        label: tx('typingPredictionFx.ghostOpacity.title', '预测字不透明度'),
        description: tx('typingPredictionFx.ghostOpacity.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-ghost-opacity',
        expandTarget: 'tfx-advanced',
        keywords: ['ghost opacity', 'prediction opacity', '预测字不透明度', '透明度']
      },
      {
        id: 'typingPredictionFx.acceptSweep',
        label: tx('typingPredictionFx.acceptSweep.title', '采纳扫光动效'),
        description: tx('typingPredictionFx.acceptSweep.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-accept-sweep',
        expandTarget: 'tfx-advanced',
        keywords: ['accept sweep', 'tab accept', '晶化扫光', '采纳扫光']
      },
      {
        id: 'typingPredictionFx.reset',
        label: tx('typingPredictionFx.reset.title', '恢复默认参数'),
        description: tx('typingPredictionFx.reset.desc', ''),
        sectionTitle,
        page: 'settings',
        subpage: 'appearance',
        targetId: 'ag-tfx-row-reset',
        expandTarget: 'tfx-advanced',
        keywords: ['reset typing prediction', '恢复默认', '重置打字预测']
      }
    ];
  }

  const exportedApi = Object.freeze({
    TYPING_PREDICTION_FX_STYLE_TAG_ID,
    TYPING_PREDICTION_FX_STORAGE_KEY,
    TYPING_PREDICTION_FX_IDLE_EPSILON,
    TYPING_PREDICTION_FX_IME_GRACE_MS,
    TYPING_PREDICTION_FX_MAX_BLUR,
    TYPING_PREDICTION_FX_CANVAS_PAD,
    TYPING_PREDICTION_FX_MAX_DPR,
    TYPING_PREDICTION_FX_CANVAS_RECLAIM_DELAY_MS,
    TYPING_PREDICTION_FX_DEFAULTS,
    TYPING_PREDICTION_FX_BOUNDS,
    TYPING_PREDICTION_FX_PALETTES,
    TYPING_PREDICTION_FX_I18N,
    VALID_TRIGGER_MODES,
    VALID_PREDICT_BACKENDS,
    VALID_PALETTE_IDS,
    PALETTE_CATEGORIES,
    normalizeTypingPredictionFxConfig,
    stripTypingPredictionFxSecrets,
    createDefaultTypingPredictionFxConfig,
    resolveTypingPredictionPalette,
    renderTypingPredictionBeamFrame,
    createTypingPredictionPreviewController,
    discoverTypingEditors,
    measureCaretInEditor,
    detectNativePrediction,
    bumpFrameReadEpoch,
    getFrameGeometryStatsForTest,
    resetFrameGeometryStatsForTest,
    createTypingPredictionFxController,
    buildTypingPredictionSettingsCss,
    buildTypingPredictionSettingsHtml,
    initTypingPredictionSettings,
    renderTypingPredictionSettings,
    buildTypingPredictionSearchEntries
  });

  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGTypingPredictionFx = exportedApi;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
