(function (rootScope) {
  'use strict';

  const COMPOSER_GLOW_PAD_CSS = 128;
  const COMPOSER_GLOW_EDGE_FADE_CSS = 48;
  const COMPOSER_GLOW_MAX_DPR = 1.5;
  const COMPOSER_GLOW_IDLE_RECLAIM_MS = 1500;
  const COMPOSER_GLOW_INPUT_GEO_THROTTLE_MS = 120;
  const COMPOSER_GLOW_STYLE_TAG_ID = 'ag-composer-glow-styles';
  const COMPOSER_GLOW_STORAGE_KEY = 'ag_composer_glow_prefs_v1';
  const COMPOSER_GLOW_SEND_DEDUPE_MS = 360;
  const COMPOSER_GLOW_LAYOUT_PULSE_MS = 360;
  const COMPOSER_GLOW_IME_GRACE_MS = 70;
  const COMPOSER_GLOW_SEND_DURATION_MS = 860;
  const COMPOSER_GLOW_IDLE_EPSILON = 0.001;
  const COMPOSER_GLOW_MIN_FRAME_INTERVAL_MS = 33;
  const COMPOSER_GLOW_THINKING_QUIET_INTERVAL_MS = 56;
  const COMPOSER_GLOW_THINKING_TYPING_GRACE_MS = 600;
  const COMPOSER_GLOW_THINKING_TYPING_PULSE_THRESHOLD = 0.04;
  const COMPOSER_GLOW_THINKING_ACTIVE_ATTR = 'data-ag-thinking-active';
  const COMPOSER_GLOW_THINKING_IDLE_TIMEOUT_MS = 12000;
  const COMPOSER_GLOW_STANDALONE_PAGE_IDS = Object.freeze([
    'ag-context-insights-page',
    'ag-profile-home-page',
    'ag-community-lounge-page',
    'ag-cm-host-settings-page',
    'ag-cm-host-accounts-page'
  ]);
  const COMPOSER_GLOW_STANDALONE_PAGE_SELECTORS = [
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
  let composerGlowThinkingSourceSeq = 0;

  function syncDocThinkingActiveSource(doc, sourceKey, active) {
    try {
      const rootEl = doc?.documentElement;
      if (!rootEl || typeof rootEl.setAttribute !== 'function') return false;
      let sources = rootEl.__agThinkingActiveSources;
      if (!(sources instanceof Set)) {
        sources = new Set();
        rootEl.__agThinkingActiveSources = sources;
      }
      if (active) {
        sources.add(sourceKey);
        if (rootEl.getAttribute?.(COMPOSER_GLOW_THINKING_ACTIVE_ATTR) !== 'true') {
          rootEl.setAttribute(COMPOSER_GLOW_THINKING_ACTIVE_ATTR, 'true');
        }
        return true;
      }
      sources.delete(sourceKey);
      if (sources.size === 0) {
        rootEl.removeAttribute?.(COMPOSER_GLOW_THINKING_ACTIVE_ATTR);
      }
      return sources.size > 0;
    } catch {
      return false;
    }
  }

  function isThinkingSignalActive(signal) {
    if (typeof signal === 'boolean') return signal;
    if (!signal || typeof signal !== 'object') return false;
    if (signal.aborted === true || signal.failed === true) return false;
    if (signal.thinking === true || signal.isThinking === true) return true;
    if (signal.generating === true || signal.isGenerating === true) return true;
    if (signal.streaming === true || signal.isStreaming === true) return true;
    const phase = String(signal.phase || signal.streamState || signal.state || signal.status || '').trim().toLowerCase();
    return phase === 'thinking' || phase === 'generating' || phase === 'streaming' || phase === 'waiting';
  }

  function isNodeDisplayedNoLayout(node) {
    if (!node || node.isConnected === false || node.hidden === true) return false;
    if (node.getAttribute?.('aria-hidden') === 'true') return false;
    const disp = String(node.style?.display || '').trim().toLowerCase();
    const vis = String(node.style?.visibility || '').trim().toLowerCase();
    if (disp === 'none' || vis === 'hidden') return false;
    return true;
  }

  function detectStandalonePageActiveFast(doc) {
    if (!doc) return false;
    try {
      const rootEl = doc.documentElement;
      const bodyEl = doc.body;
      if (rootEl?.getAttribute?.('data-ag-standalone-page') === 'true') return true;
      if (rootEl?.getAttribute?.('data-om-fullpage-active') === 'true') return true;
      if (bodyEl?.getAttribute?.('data-ag-standalone-page') === 'true') return true;
      if (bodyEl?.getAttribute?.('data-om-fullpage-active') === 'true') return true;
      if (typeof doc.getElementById === 'function') {
        for (let i = 0; i < COMPOSER_GLOW_STANDALONE_PAGE_IDS.length; i += 1) {
          const el = doc.getElementById(COMPOSER_GLOW_STANDALONE_PAGE_IDS[i]);
          if (el && isNodeDisplayedNoLayout(el)) return true;
        }
      }
    } catch { }
    return false;
  }

  function detectStandalonePageActiveNoLayout(doc) {
    if (!doc) return false;
    if (detectStandalonePageActiveFast(doc)) return true;
    try {
      if (typeof doc.querySelectorAll !== 'function') return false;
      const nodes = doc.querySelectorAll(COMPOSER_GLOW_STANDALONE_PAGE_SELECTORS);
      if (!nodes) return false;
      for (let i = 0; i < nodes.length; i += 1) {
        if (isNodeDisplayedNoLayout(nodes[i])) return true;
      }
    } catch { }
    return false;
  }

  function detectDomThinkingActiveNoLayout(doc) {
    if (!doc) return false;
    try {
      if (doc.documentElement?.classList?.contains?.('ag-dynbg-thinking')) return true;
      if (typeof doc.querySelectorAll !== 'function') return false;
      const activeNodes = doc.querySelectorAll(
        '[data-testid="thinking-collapsible-trigger"] .animate-shimmer-text, [data-ag-stream-state="thinking"], [data-ag-stream-state="streaming"], [data-ag-stream-state="generating"], [data-testid="stop-button"]'
      );
      if (!activeNodes) return false;
      for (let i = 0; i < activeNodes.length; i += 1) {
        const node = activeNodes[i];
        if (!isNodeDisplayedNoLayout(node)) continue;
        if (node.disabled === true) continue;
        return true;
      }
    } catch { }
    return false;
  }

  const VALID_STYLES = Object.freeze(['comet', 'ring', 'breathe']);
  const VALID_TRIGGERS = Object.freeze(['on-send', 'has-text', 'on-focus', 'always']);
  const VALID_PRESETS = Object.freeze(['video', 'cool', 'sparkle', 'founders-gold', 'custom']);
  const WEIGHT_KEYS = Object.freeze(['blue', 'green', 'yellow', 'red']);

  const COMPOSER_GLOW_PRESETS = Object.freeze({
    video: Object.freeze({ blue: 54, green: 18, yellow: 9, red: 19 }),
    cool: Object.freeze({ blue: 62, green: 16, yellow: 7, red: 15 }),
    sparkle: Object.freeze({ blue: 46, green: 20, yellow: 14, red: 20 }),
    'founders-gold': Object.freeze({ blue: 0, green: 8, yellow: 74, red: 18 })
  });

  const COMPOSER_GLOW_BOUNDS = Object.freeze({
    periodSec: Object.freeze({ min: 0.8, max: 16.0, step: 0.1 }),
    arcRatio: Object.freeze({ min: 0.15, max: 0.85, step: 0.01 }),
    lineWidth: Object.freeze({ min: 1.0, max: 4.0, step: 0.1 }),
    glowIntensity: Object.freeze({ min: 0.0, max: 2.0, step: 0.02 }),
    brightness: Object.freeze({ min: 0.5, max: 2.2, step: 0.05 }),
    sharpness: Object.freeze({ min: 0.0, max: 1.0, step: 0.05 }),
    weight: Object.freeze({ min: 0, max: 100, step: 1 })
  });

  const COMPOSER_GLOW_DEFAULTS = Object.freeze({
    enabled: false,
    disableHalo: false,
    style: 'comet',
    trigger: 'has-text',
    typingPulse: true,
    colorPreset: 'video',
    weights: Object.freeze({ blue: 54, green: 18, yellow: 9, red: 19 }),
    periodSec: 3.8,
    arcRatio: 0.74,
    lineWidth: 1.7,
    glowIntensity: 0.92,
    brightness: 1.35,
    sharpness: 0.72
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

  function normalizeComposerGlowWeights(rawWeights) {
    const src = (rawWeights && typeof rawWeights === 'object' && !Array.isArray(rawWeights)) ? rawWeights : null;
    const cleaned = { blue: 0, green: 0, yellow: 0, red: 0 };
    let sum = 0;
    let hasInvalid = false;

    if (src) {
      for (const k of WEIGHT_KEYS) {
        const v = Number(src[k]);
        if (!Number.isFinite(v) || v < 0) {
          hasInvalid = true;
          cleaned[k] = 0;
        } else {
          const clamped = Math.min(COMPOSER_GLOW_BOUNDS.weight.max, Math.max(0, v));
          cleaned[k] = Math.round(clamped * 100) / 100;
          sum += cleaned[k];
        }
      }
    } else {
      hasInvalid = true;
    }

    let usedFallback = false;
    let effective = cleaned;
    if (!Number.isFinite(sum) || sum <= 0) {
      usedFallback = true;
      effective = { ...COMPOSER_GLOW_PRESETS.video };
      sum = effective.blue + effective.green + effective.yellow + effective.red;
    }

    const fractions = {
      blue: effective.blue / sum,
      green: effective.green / sum,
      yellow: effective.yellow / sum,
      red: effective.red / sum
    };

    const rawPcts = WEIGHT_KEYS.map((k) => {
      const exact = fractions[k] * 100;
      const floorVal = Math.floor(exact);
      return { key: k, floorVal, rem: exact - floorVal };
    });
    let remTotal = 100 - rawPcts.reduce((acc, item) => acc + item.floorVal, 0);
    const sortedByRem = rawPcts.slice().sort((a, b) => b.rem - a.rem);
    for (let i = 0; i < sortedByRem.length && remTotal > 0; i += 1) {
      sortedByRem[i].floorVal += 1;
      remTotal -= 1;
    }
    const percents = {};
    for (const item of rawPcts) {
      percents[item.key] = item.floorVal;
    }

    return {
      weights: { ...effective },
      fractions,
      percents,
      total: sum,
      usedFallback,
      hadInvalidInput: hasInvalid
    };
  }

  function matchColorPreset(weightsObj) {
    if (!weightsObj || typeof weightsObj !== 'object') return 'custom';
    for (const presetKey of ['video', 'cool', 'sparkle', 'founders-gold']) {
      const target = COMPOSER_GLOW_PRESETS[presetKey];
      if (
        Math.abs(Number(weightsObj.blue) - target.blue) < 0.01 &&
        Math.abs(Number(weightsObj.green) - target.green) < 0.01 &&
        Math.abs(Number(weightsObj.yellow) - target.yellow) < 0.01 &&
        Math.abs(Number(weightsObj.red) - target.red) < 0.01
      ) {
        return presetKey;
      }
    }
    return 'custom';
  }

  function normalizeComposerGlowConfig(raw) {
    const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const enabled = typeof src.enabled === 'boolean' ? src.enabled : COMPOSER_GLOW_DEFAULTS.enabled;
    const disableHalo = typeof src.disableHalo === 'boolean' ? src.disableHalo : COMPOSER_GLOW_DEFAULTS.disableHalo;
    const style = VALID_STYLES.includes(src.style) ? src.style : COMPOSER_GLOW_DEFAULTS.style;
    const trigger = VALID_TRIGGERS.includes(src.trigger) ? src.trigger : COMPOSER_GLOW_DEFAULTS.trigger;
    const typingPulse = typeof src.typingPulse === 'boolean' ? src.typingPulse : COMPOSER_GLOW_DEFAULTS.typingPulse;

    let colorPreset = VALID_PRESETS.includes(src.colorPreset) ? src.colorPreset : COMPOSER_GLOW_DEFAULTS.colorPreset;
    let rawWeights = (src.weights && typeof src.weights === 'object' && !Array.isArray(src.weights)) ? src.weights : null;

    if (!rawWeights && colorPreset !== 'custom' && COMPOSER_GLOW_PRESETS[colorPreset]) {
      rawWeights = { ...COMPOSER_GLOW_PRESETS[colorPreset] };
    }

    const normW = normalizeComposerGlowWeights(rawWeights || COMPOSER_GLOW_DEFAULTS.weights);
    const weights = normW.weights;

    if (normW.usedFallback) {
      colorPreset = 'video';
    } else if (colorPreset !== 'custom') {
      const matched = matchColorPreset(weights);
      if (matched !== colorPreset) {
        colorPreset = matched;
      }
    }

    const periodSec = clampNum(
      src.periodSec,
      COMPOSER_GLOW_BOUNDS.periodSec.min,
      COMPOSER_GLOW_BOUNDS.periodSec.max,
      COMPOSER_GLOW_DEFAULTS.periodSec,
      1
    );
    const arcRatio = clampNum(
      src.arcRatio,
      COMPOSER_GLOW_BOUNDS.arcRatio.min,
      COMPOSER_GLOW_BOUNDS.arcRatio.max,
      COMPOSER_GLOW_DEFAULTS.arcRatio,
      2
    );
    const lineWidth = clampNum(
      src.lineWidth,
      COMPOSER_GLOW_BOUNDS.lineWidth.min,
      COMPOSER_GLOW_BOUNDS.lineWidth.max,
      COMPOSER_GLOW_DEFAULTS.lineWidth,
      1
    );
    const glowIntensity = clampNum(
      src.glowIntensity,
      COMPOSER_GLOW_BOUNDS.glowIntensity.min,
      COMPOSER_GLOW_BOUNDS.glowIntensity.max,
      COMPOSER_GLOW_DEFAULTS.glowIntensity,
      2
    );
    const brightness = clampNum(
      src.brightness,
      COMPOSER_GLOW_BOUNDS.brightness.min,
      COMPOSER_GLOW_BOUNDS.brightness.max,
      COMPOSER_GLOW_DEFAULTS.brightness,
      2
    );
    const sharpness = clampNum(
      src.sharpness,
      COMPOSER_GLOW_BOUNDS.sharpness.min,
      COMPOSER_GLOW_BOUNDS.sharpness.max,
      COMPOSER_GLOW_DEFAULTS.sharpness,
      2
    );

    return {
      enabled,
      disableHalo,
      style,
      trigger,
      typingPulse,
      colorPreset,
      weights: {
        blue: weights.blue,
        green: weights.green,
        yellow: weights.yellow,
        red: weights.red
      },
      periodSec,
      arcRatio,
      lineWidth,
      glowIntensity,
      brightness,
      sharpness
    };
  }

  function createDefaultComposerGlowConfig() {
    return normalizeComposerGlowConfig(COMPOSER_GLOW_DEFAULTS);
  }

  function computeComposerGlowOpticalProfile(rawCfg, isLight = false) {
    const cfg = normalizeComposerGlowConfig(rawCfg);
    const sharp = cfg.sharpness;
    const bright = cfg.brightness;
    const effHalo = cfg.disableHalo ? 0 : cfg.glowIntensity;
    const coreHalfCss = Math.min(2.4, Math.max(0.38, cfg.lineWidth * (0.68 + (0.40 - 0.68) * sharp)));
    const aaEdgeCss = 1.65 + (0.34 - 1.65) * sharp;
    const rimSpreadCss = 3.4 + (0.95 - 3.4) * sharp;
    const sharpSpreadScale = 1.55 + (0.34 - 1.55) * sharp;
    const haloRatio = effHalo / 0.92;
    const ratioClamped = Math.min(1, Math.max(0, haloRatio));
    const hiBoost = Math.max(1, Math.min(haloRatio, 1.35));
    const tightSpreadCss = effHalo > 0.001 ? (3.2 + (8.0 - 3.2) * ratioClamped) * hiBoost * sharpSpreadScale : 0;
    const wideSpreadCss = effHalo > 0.001 ? (7.2 + (22.0 - 7.2) * ratioClamped) * hiBoost * sharpSpreadScale : 0;
    const innerSpreadCss = 2.6 + (0.72 - 2.6) * sharp;
    const cssLineWidthPx = Math.min(4.2, Math.max(1.0, Math.round(cfg.lineWidth * (1.16 - sharp * 0.30) * 100) / 100));
    const cssRingBrightness = Math.min(1.85, Math.max(0.60, Math.round((0.82 + bright * 0.42) * 100) / 100));
    const cssRingSaturate = Math.min(1.65, Math.max(1.0, Math.round((1.05 + Math.max(0, bright - 0.8) * 0.35) * 100) / 100));
    const cssHaloBlurPx = effHalo <= 0.001
      ? 0
      : (isLight
        ? Math.max(1.8, Math.min(18, Math.round(((2.8 + effHalo * 7.6) * (1.42 - sharp * 1.04)) * 10) / 10))
        : Math.max(1.2, Math.min(5.2, Math.round(((1.8 + effHalo * 1.15) * (1.36 - sharp * 0.52)) * 10) / 10)));
    const cssHaloInsetPx = effHalo <= 0.001
      ? 0
      : (isLight
        ? Math.max(2.0, Math.min(11, Math.round(((2.8 + effHalo * 4.4) * (1.30 - sharp * 0.85)) * 10) / 10))
        : Math.max(1.5, Math.min(2.6, Math.round((2.0 * (1.12 - sharp * 0.20)) * 10) / 10)));
    const cssHaloOpacity = effHalo <= 0.001
      ? 0
      : (isLight
        ? Math.min(0.92, Math.max(0.06, Math.round((0.30 * effHalo * (0.72 + bright * 0.24) * (1.14 - sharp * 0.34)) * 100) / 100))
        : Math.min(0.38, Math.max(0.04, Math.round((0.16 * effHalo * (0.76 + bright * 0.20) * (1.12 - sharp * 0.28)) * 100) / 100)));
    const cssBreatheMinPx = isLight ? 11 : 2;
    const cssBreatheMaxPx = isLight ? 15 : 4;
    return {
      brightness: bright,
      sharpness: sharp,
      effHalo,
      coreHalfCss,
      aaEdgeCss,
      rimSpreadCss,
      tightSpreadCss,
      wideSpreadCss,
      innerSpreadCss,
      cssLineWidthPx,
      cssRingBrightness,
      cssRingSaturate,
      cssHaloBlurPx,
      cssHaloInsetPx,
      cssHaloOpacity,
      cssBreatheMinPx,
      cssBreatheMaxPx
    };
  }

  function buildSpectrumGradientCss(rawWeights, colorPreset = '') {
    if (colorPreset === 'founders-gold') {
      return 'linear-gradient(90deg, #A86B14 0%, #D89624 22%, #F5C451 48%, #FFF2C2 68%, #E5AA36 86%, #A86B14 100%)';
    }
    const norm = normalizeComposerGlowWeights(rawWeights);
    const f = norm.fractions;
    const pR = Math.round(f.red * 1000) / 10;
    const pY = Math.round((f.red + f.yellow) * 1000) / 10;
    const pG = Math.round((f.red + f.yellow + f.green) * 1000) / 10;
    const blueMid = Math.min(100, Math.round((pG + f.blue * 55) * 10) / 10);
    return `linear-gradient(90deg, #EA4335 0%, #EA4335 ${Math.max(0, pR - 1.5)}%, #FBBC05 ${pY}%, #34A853 ${pG}%, #4285F4 ${Math.min(100, pG + 4)}%, #5D9BFF ${blueMid}%, #4285F4 100%)`;
  }

  function buildConicFallbackGradientCss(rawWeights, colorPreset = '') {
    if (colorPreset === 'founders-gold') {
      return 'conic-gradient(from var(--ag-cg-angle), #A86B14 0%, #D89624 18%, #F5C451 40%, #FFF4CE 56%, #F5C451 74%, #C7841C 90%, #A86B14 100%)';
    }
    const norm = normalizeComposerGlowWeights(rawWeights);
    const f = norm.fractions;
    const pR = Math.max(0, Math.min(100, f.red * 100));
    const pY = Math.max(pR, Math.min(100, (f.red + f.yellow) * 100));
    const pG = Math.max(pY, Math.min(100, (f.red + f.yellow + f.green) * 100));
    const pBMid = Math.min(98, pG + f.blue * 55);
    const pBEnd = Math.min(99, pG + f.blue * 92);
    return `conic-gradient(from var(--ag-cg-angle), #EA4335 0%, #EA4335 ${Math.max(0, pR - 2).toFixed(1)}%, #FBBC05 ${pY.toFixed(1)}%, #34A853 ${pG.toFixed(1)}%, #4285F4 ${Math.min(99, pG + 4).toFixed(1)}%, #5D9BFF ${pBMid.toFixed(1)}%, #4285F4 ${pBEnd.toFixed(1)}%, #EA4335 100%)`;
  }

  const VERT_SRC = `
    attribute vec2 aPos;
    void main() {
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FRAG_SRC = `
    precision highp float;

    uniform vec2  uResolution;
    uniform vec2  uBoxSize;
    uniform float uDpr;
    uniform float uRadius;
    uniform float uPhase;
    uniform float uArcFrac;
    uniform float uMode;
    uniform float uCoreWidth;
    uniform float uBloomIntensity;
    uniform float uBrightness;
    uniform float uSharpness;
    uniform float uVisibility;
    uniform float uIsLight;
    uniform float uReducedMotion;
    uniform float uEdgeFadeCss;
    uniform float uFoundersGold;
    uniform vec4  uWeights;

    const float PI = 3.14159265359;

    float sdRoundedBox(vec2 p, vec2 b, float r) {
      vec2 q = abs(p) - (b - vec2(r));
      return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    }

    float boxArcParam(vec2 p, vec2 b, float r) {
      float hx = max(0.001, b.x - r);
      float hy = max(0.001, b.y - r);
      float qArc = 0.5 * PI * r;
      float perim = 4.0 * hx + 4.0 * hy + 2.0 * PI * r;
      float s = 0.0;

      if (p.y < -hy && abs(p.x) <= hx) {
        s = p.x + hx;
      } else if (p.x > hx && p.y < -hy) {
        float a = atan(p.y + hy, p.x - hx);
        s = 2.0 * hx + r * (a + 0.5 * PI);
      } else if (p.x > hx && abs(p.y) <= hy) {
        s = 2.0 * hx + qArc + (p.y + hy);
      } else if (p.x > hx && p.y > hy) {
        float a = atan(p.y - hy, p.x - hx);
        s = 2.0 * hx + qArc + 2.0 * hy + r * a;
      } else if (p.y > hy && abs(p.x) <= hx) {
        s = 2.0 * hx + 2.0 * qArc + 2.0 * hy + (hx - p.x);
      } else if (p.x < -hx && p.y > hy) {
        float a = atan(p.y - hy, p.x + hx);
        s = 4.0 * hx + 2.0 * qArc + 2.0 * hy + r * (a - 0.5 * PI);
      } else if (p.x < -hx && abs(p.y) <= hy) {
        s = 4.0 * hx + 3.0 * qArc + 2.0 * hy + (hy - p.y);
      } else if (p.x < -hx && p.y < -hy) {
        float a = atan(p.y + hy, p.x + hx);
        s = 4.0 * hx + 3.0 * qArc + 4.0 * hy + r * (a + PI);
      } else {
        float dy = hy - abs(p.y);
        float dx = hx - abs(p.x);
        if (dy < dx) {
          s = (p.y < 0.0)
            ? (p.x + hx)
            : (2.0 * hx + 2.0 * qArc + 2.0 * hy + (hx - p.x));
        } else {
          s = (p.x > 0.0)
            ? (2.0 * hx + qArc + (p.y + hy))
            : (4.0 * hx + 3.0 * qArc + 2.0 * hy + (hy - p.y));
        }
      }
      return fract(s / perim);
    }

    vec3 toLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
    vec3 toSRGB(vec3 c)   { return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2)); }

    float circDist(float u, float b) {
      return fract(u - b + 0.5) - 0.5;
    }

    vec3 sampleGooglePeriodic(float u) {
      vec3 cRed    = toLinear(vec3(0.918, 0.263, 0.208));
      vec3 cYellow = toLinear(vec3(0.984, 0.737, 0.020));
      vec3 cGreen  = toLinear(vec3(0.204, 0.659, 0.325));
      vec3 cBlue   = toLinear(vec3(0.259, 0.522, 0.957));
      vec3 cBlueHi = toLinear(vec3(0.365, 0.608, 1.000));

      float wB = max(0.0, uWeights.x);
      float wG = max(0.0, uWeights.y);
      float wY = max(0.0, uWeights.z);
      float wR = max(0.0, uWeights.w);

      float b0 = 0.0;
      float b1 = wR;
      float b2 = wR + wY;
      float b3 = wR + wY + wG;

      float h0 = max(0.0005, min(wB, wR) * 0.44);
      float h1 = max(0.0005, min(wR, wY) * 0.44);
      float h2 = max(0.0005, min(wY, wG) * 0.44);
      float h3 = max(0.0005, min(wG, wB) * 0.44);

      float s0 = smoothstep(-h0, h0, circDist(u, b0));
      float s1 = smoothstep(-h1, h1, circDist(u, b1));
      float s2 = smoothstep(-h2, h2, circDist(u, b2));
      float s3 = smoothstep(-h3, h3, circDist(u, b3));

      float mRed    = wR > 0.0001 ? s0 * (1.0 - s1) : 0.0;
      float mYellow = wY > 0.0001 ? s1 * (1.0 - s2) : 0.0;
      float mGreen  = wG > 0.0001 ? s2 * (1.0 - s3) : 0.0;
      float mBlue   = clamp(1.0 - mRed - mYellow - mGreen, 0.0, 1.0);

      float blueCenter = fract(b3 + wB * 0.5);
      float blueLift = exp(-pow(circDist(u, blueCenter) / max(0.08, wB * 0.34), 2.0));
      vec3 blueTone = mix(cBlue, cBlueHi, 0.45 * blueLift);

      return mRed * cRed + mYellow * cYellow + mGreen * cGreen + mBlue * blueTone;
    }

    vec3 sampleFoundersGoldPeriodic(float u) {
      vec3 cBronze    = toLinear(vec3(0.659, 0.420, 0.078));
      vec3 cAmber     = toLinear(vec3(0.847, 0.588, 0.141));
      vec3 cGold      = toLinear(vec3(0.961, 0.769, 0.318));
      vec3 cChampagne = toLinear(vec3(1.000, 0.949, 0.784));
      float wave = 0.5 + 0.5 * cos(u * 2.0 * PI);
      float sheen = exp(-pow(circDist(u, 0.25) / 0.14, 2.0));
      vec3 baseGold = mix(cBronze, cAmber, smoothstep(0.05, 0.55, wave));
      baseGold = mix(baseGold, cGold, smoothstep(0.35, 0.92, wave));
      return mix(baseGold, cChampagne, 0.62 * sheen);
    }

    float smoothCometEnvelope(float s, float center, float arcFrac) {
      float halfArc = clamp(arcFrac * 0.5, 0.075, 0.5);
      float delta = abs(circDist(s, center));
      float feather = max(0.14, halfArc * 0.46);
      float edge = max(0.02, halfArc - feather * 0.25);
      return 1.0 - smoothstep(edge - feather * 0.75, min(0.5, edge + feather * 0.45), delta);
    }

    vec4 evalBorderLight(float s) {
      float env = 0.0;
      float colorU = fract(s - uPhase);

      if (uReducedMotion > 0.5) {
        env = 0.72;
        colorU = fract(s - uPhase);
      } else if (uMode < 0.5) {
        env = smoothCometEnvelope(s, uPhase, uArcFrac);
        colorU = fract(s - uPhase + 0.5);
      } else if (uMode < 1.5) {
        env = 0.80 + 0.20 * cos(circDist(s, uPhase) * 2.0 * PI);
        colorU = fract(s - uPhase);
      } else {
        float breathWave = 0.54 + 0.32 * (0.5 + 0.5 * sin(uPhase * 2.0 * PI));
        float ringShimmer = 0.90 + 0.10 * cos(circDist(s, uPhase) * 2.0 * PI);
        env = clamp(breathWave * ringShimmer, 0.0, 1.0);
        colorU = fract(s - uPhase * 0.5);
      }

      vec3 col = uFoundersGold > 0.5 ? sampleFoundersGoldPeriodic(colorU) : sampleGooglePeriodic(colorU);
      return vec4(col * env, env);
    }

    vec4 sampleDiffusedLight(float s, float outerSdfCss, float sharpNorm) {
      float tangScale = mix(1.05, 0.44, sharpNorm);
      float sigma = (0.005 + max(outerSdfCss, 0.0) * 0.00145) * tangScale;
      vec4 acc = vec4(0.0);
      float wSum = 0.0;

      for (int i = -4; i <= 4; i++) {
        float fi = float(i);
        float w = exp(-0.5 * (fi * fi) / (1.85 * 1.85));
        float offset = fi * sigma * 0.62;
        acc += evalBorderLight(fract(s + offset)) * w;
        wSum += w;
      }
      return acc / wSum;
    }

    float triDither(vec2 uv) {
      float n1 = fract(sin(dot(uv, vec2(12.9898, 78.233))) * 43758.5453);
      float n2 = fract(sin(dot(uv, vec2(39.3468, 11.135))) * 24634.6345);
      return (n1 - n2) / 255.0;
    }

    void main() {
      vec2 fragPx = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
      vec2 p = fragPx - uResolution * 0.5;
      vec2 halfBox = uBoxSize * 0.5;
      float safeR = clamp(uRadius, 1.0, max(1.0, min(halfBox.x, halfBox.y) - 1.0));

      float dPx = sdRoundedBox(p, halfBox, safeR);
      float dCss = dPx / uDpr;
      if (dCss < -18.0) {
        gl_FragColor = vec4(0.0);
        return;
      }
      float s = boxArcParam(p, halfBox, safeR);

      float edgeDistCss = min(
        min(fragPx.x, uResolution.x - fragPx.x),
        min(fragPx.y, uResolution.y - fragPx.y)
      ) / uDpr;
      float edgeFadeWidth = max(12.0, uEdgeFadeCss);
      float canvasEdgeFade = smoothstep(0.0, edgeFadeWidth, edgeDistCss);

      if (uVisibility <= 0.001 || canvasEdgeFade <= 0.001) {
        gl_FragColor = vec4(0.0);
        return;
      }

      float sharpNorm = clamp(uSharpness, 0.0, 1.0);
      float bright = clamp(uBrightness, 0.5, 2.2);

      vec4 sharp = evalBorderLight(s);
      float haloGain = max(0.0, uBloomIntensity);
      vec4 diffused = haloGain > 0.001 ? sampleDiffusedLight(s, dCss, sharpNorm) : sharp;

      float absD = abs(dCss);

      float baseLineCss = uCoreWidth / uDpr;
      float coreHalf = clamp(baseLineCss * mix(0.68, 0.40, sharpNorm), 0.38, 2.4);
      float aaEdge = max(0.58 / uDpr, mix(1.65, 0.34, sharpNorm));
      float core = 1.0 - smoothstep(max(0.0, coreHalf - aaEdge * 0.35), coreHalf + aaEdge, absD);

      float rimSpread = mix(3.4, 0.95, sharpNorm);
      float rimInnerSpread = mix(1.4, 0.45, sharpNorm);
      float rim = (dCss >= 0.0)
        ? exp(-dCss / rimSpread) * canvasEdgeFade
        : exp(dCss / rimInnerSpread) * (uIsLight > 0.5 ? 0.14 : 0.22);
      rim *= (0.42 + 0.16 * sharpNorm);

      float tightHalo = 0.0;
      float wideBloom = 0.0;
      float wideGain = 0.0;
      if (haloGain > 0.001) {
        float haloRatio = haloGain / 0.92;
        float ratioClamped = clamp(haloRatio, 0.0, 1.0);
        float hiBoost = max(1.0, min(haloRatio, 1.35));
        float sharpSpreadScale = mix(1.55, 0.34, sharpNorm);
        float tightSpread = mix(3.2, 8.0, ratioClamped) * hiBoost * sharpSpreadScale;
        float innerSpread = mix(2.6, 0.72, sharpNorm);
        float wideSpread = mix(7.2, 22.0, ratioClamped) * hiBoost * sharpSpreadScale;
        float outerLimit = mix(38.0, 114.0, ratioClamped) * hiBoost * mix(1.15, 0.55, sharpNorm);

        tightHalo = (dCss >= 0.0)
          ? exp(-dCss / tightSpread) * canvasEdgeFade
          : exp(dCss / innerSpread) * (uIsLight > 0.5 ? 0.05 : 0.10) * mix(1.0, 0.25, sharpNorm);

        float sdfOuterWindow = pow(clamp(1.0 - max(dCss, 0.0) / max(8.0, outerLimit), 0.0, 1.0), 2.15);
        wideBloom = (dCss >= 0.0)
          ? exp(-dCss / wideSpread) * sdfOuterWindow * canvasEdgeFade
          : 0.0;

        wideGain = pow(ratioClamped, 1.45) * max(1.0, haloRatio) * 0.92 * mix(1.28, 0.20, sharpNorm);
      }

      float whiteMix = mix(0.10, 0.035, clamp((bright - 1.0) / 1.2, 0.0, 1.0)) * core;
      vec3 coreLin = mix(sharp.rgb, vec3(sharp.a), whiteMix);

      if (uIsLight < 0.5) {
        float nearEdge = 1.0 - smoothstep(0.0, 12.0, max(0.0, dCss));
        float coreGain = (1.35 + 0.22 * sharpNorm) * bright;
        float rimGain = 0.54 * bright * (0.72 + 0.28 * clamp(haloGain, 0.0, 1.0));
        float haloBrightMod = mix(0.84, 1.16, clamp((bright - 0.5) / 1.7, 0.0, 1.0));
        vec3 lightLin =
          coreLin      * (core * coreGain) +
          sharp.rgb    * (rim * rimGain) +
          diffused.rgb * nearEdge * (tightHalo * 0.14 * haloGain * haloBrightMod + wideBloom * 0.035 * wideGain);

        lightLin *= uVisibility;

        float lumMax = max(lightLin.r, max(lightLin.g, lightLin.b));
        float mappedMax = lumMax / (1.0 + lumMax * 0.20);
        vec3 mapped = lumMax > 0.00001 ? lightLin * (mappedMax / lumMax) : vec3(0.0);
        float peakMapped = mappedMax;
        float edgeSmooth = canvasEdgeFade * canvasEdgeFade;
        float lowTail = smoothstep(0.0008, 0.012, peakMapped);
        float ditherMask = smoothstep(0.002, 0.018, peakMapped) * edgeSmooth;
        vec3 srgb = clamp(toSRGB(mapped) * edgeSmooth * lowTail + triDither(gl_FragCoord.xy) * ditherMask, 0.0, 1.0);
        float alpha = max(srgb.r, max(srgb.g, srgb.b));
        if (alpha <= 0.0015) {
          gl_FragColor = vec4(0.0);
          return;
        }
        gl_FragColor = vec4(srgb / alpha, alpha);
      } else {
        float tightW = tightHalo * 0.26 * haloGain;
        float wideW = wideBloom * 0.12 * wideGain;
        float coreAlphaGain = clamp(0.76 + 0.22 * bright + 0.06 * sharpNorm, 0.60, 1.0);
        float rimAlpha = rim * 0.30 * clamp(bright * 0.85, 0.45, 1.35);
        float alpha = clamp(
          ((core * coreAlphaGain + rimAlpha) * sharp.a + (tightW + wideW) * diffused.a) * uVisibility,
          0.0, 1.0
        );
        if (alpha <= 0.0015) {
          gl_FragColor = vec4(0.0);
          return;
        }
        float coreWeight = (core * (1.05 + 0.20 * bright) + rim * 0.42 * bright);
        float haloMix = tightHalo * 0.40 * haloGain + wideBloom * 0.24 * wideGain;
        vec3 colLin = (sharp.rgb * coreWeight + diffused.rgb * haloMix)
          / max(0.001, coreWeight * sharp.a + haloMix * diffused.a);
        vec3 vividLin = mix(colLin, pow(max(colLin, vec3(0.0)), vec3(0.92)), clamp((bright - 0.8) * 0.32, 0.0, 0.38));
        vec3 srgb = toSRGB(vividLin) + triDither(gl_FragCoord.xy) * smoothstep(0.003, 0.03, alpha);
        gl_FragColor = vec4(clamp(srgb, 0.0, 1.0), alpha);
      }
    }
  `;

  function ensureGlobalGlowStyles(doc) {
    if (!doc || !doc.head) return;
    if (doc.getElementById(COMPOSER_GLOW_STYLE_TAG_ID)) return;
    const style = doc.createElement('style');
    style.id = COMPOSER_GLOW_STYLE_TAG_ID;
    style.textContent = `
      @property --ag-cg-angle {
        syntax: "<angle>";
        inherits: false;
        initial-value: 0deg;
      }
      @keyframes ag-cg-spin {
        to { --ag-cg-angle: 360deg; }
      }
      @keyframes ag-cg-breathe-pulse {
        0%, 100% { filter: blur(var(--ag-cg-breathe-min, 11px)) brightness(0.88); }
        50% { filter: blur(var(--ag-cg-breathe-max, 15px)) brightness(1.12); }
      }
      .ag-composer-glow-canvas {
        position: fixed !important;
        pointer-events: none !important;
        user-select: none !important;
        margin: 0 !important;
        padding: 0 !important;
        border: 0 !important;
        background: transparent !important;
        z-index: var(--ag-cg-z-index, 15) !important;
        mix-blend-mode: normal;
        transform: translate3d(0, 0, 0);
        backface-visibility: hidden;
      }
      .ag-composer-glow-canvas[data-theme="light"] {
        mix-blend-mode: normal;
      }
      .ag-composer-glow-fallback {
        position: fixed !important;
        pointer-events: none !important;
        user-select: none !important;
        box-sizing: border-box !important;
        z-index: var(--ag-cg-z-index, 15) !important;
        overflow: visible !important;
        transform: translate3d(0, 0, 0);
        backface-visibility: hidden;
      }
      .ag-composer-glow-fallback[data-anim-state="running"] {
        will-change: opacity;
      }
      .ag-composer-glow-fallback-ring,
      .ag-composer-glow-fallback-halo {
        position: absolute;
        inset: 0;
        pointer-events: none;
        border-radius: inherit;
        box-sizing: border-box;
      }
      .ag-composer-glow-fallback-ring {
        padding: var(--ag-cg-line-width, 1.6px);
        background: var(--ag-cg-conic);
        filter: brightness(var(--ag-cg-ring-brightness, 1.38)) saturate(var(--ag-cg-ring-saturate, 1.24));
        -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
        -webkit-mask-composite: xor;
        mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
        mask-composite: exclude;
      }
      .ag-composer-glow-fallback-halo {
        inset: calc(0px - var(--ag-cg-halo-outset, var(--ag-cg-halo-inset, 5px)));
        padding: calc(var(--ag-cg-halo-outset, var(--ag-cg-halo-inset, 5px)) + 2px);
        border-radius: calc(var(--ag-cg-radius, 16px) + var(--ag-cg-halo-outset, var(--ag-cg-halo-inset, 5px)));
        background: var(--ag-cg-conic);
        filter: blur(var(--ag-cg-halo-blur, 6px)) brightness(var(--ag-cg-ring-brightness, 1.25)) saturate(var(--ag-cg-ring-saturate, 1.18));
        opacity: var(--ag-cg-halo-opacity, 0.46);
        -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
        -webkit-mask-composite: xor;
        mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
        mask-composite: exclude;
      }
      .ag-composer-glow-fallback[data-theme="dark"] .ag-composer-glow-fallback-ring,
      .ag-composer-glow-fallback[data-theme="dark"] .ag-composer-glow-fallback-halo {
        mix-blend-mode: normal;
      }
      .ag-composer-glow-fallback[data-theme="light"] .ag-composer-glow-fallback-ring,
      .ag-composer-glow-fallback[data-theme="light"] .ag-composer-glow-fallback-halo {
        mix-blend-mode: normal;
      }
      .ag-composer-glow-fallback[data-anim-state="running"] .ag-composer-glow-fallback-ring,
      .ag-composer-glow-fallback[data-anim-state="running"] .ag-composer-glow-fallback-halo {
        animation: ag-cg-spin var(--ag-cg-period, 3.8s) linear infinite;
      }
      .ag-composer-glow-fallback[data-anim-state="running"][data-style="breathe"] .ag-composer-glow-fallback-halo {
        animation: ag-cg-spin var(--ag-cg-period, 3.8s) linear infinite, ag-cg-breathe-pulse var(--ag-cg-period, 3.8s) ease-in-out infinite;
      }
      .ag-composer-glow-fallback[data-anim-state="paused"] .ag-composer-glow-fallback-ring,
      .ag-composer-glow-fallback[data-anim-state="paused"] .ag-composer-glow-fallback-halo,
      .ag-composer-glow-fallback[data-reduced-motion="true"] .ag-composer-glow-fallback-ring,
      .ag-composer-glow-fallback[data-reduced-motion="true"] .ag-composer-glow-fallback-halo,
      html.ag-page-hidden .ag-composer-glow-fallback .ag-composer-glow-fallback-ring,
      html.ag-page-hidden .ag-composer-glow-fallback .ag-composer-glow-fallback-halo,
      html[data-ag-idle-sleep="true"] .ag-composer-glow-fallback .ag-composer-glow-fallback-ring,
      html[data-ag-idle-sleep="true"] .ag-composer-glow-fallback .ag-composer-glow-fallback-halo {
        animation: none !important;
        will-change: auto !important;
      }
      html.ag-page-hidden .ag-composer-glow-fallback,
      html[data-ag-idle-sleep="true"] .ag-composer-glow-fallback {
        will-change: auto !important;
      }
    `;
    doc.head.appendChild(style);
  }

  function setFallbackHaloStyle(el, opt, isLight) {
    if (!el || !opt) return;
    const outsetPx = opt.effHalo <= 0.001 ? 0 : opt.cssHaloInsetPx;
    el.style.setProperty('--ag-cg-halo-inset', `${outsetPx.toFixed(1)}px`);
    el.style.setProperty('--ag-cg-halo-outset', `${outsetPx.toFixed(1)}px`);
    el.style.setProperty('--ag-cg-halo-opacity', opt.effHalo <= 0.001 ? '0' : opt.cssHaloOpacity.toFixed(2));
    el.style.setProperty('--ag-cg-halo-blur', `${opt.cssHaloBlurPx.toFixed(1)}px`);
    el.style.setProperty('--ag-cg-breathe-min', `${opt.cssBreatheMinPx ?? (isLight ? 11 : 2)}px`);
    el.style.setProperty('--ag-cg-breathe-max', `${opt.cssBreatheMaxPx ?? (isLight ? 15 : 4)}px`);
  }

  function removeGlobalGlowStyles(doc) {
    try {
      doc?.getElementById?.(COMPOSER_GLOW_STYLE_TAG_ID)?.remove?.();
    } catch { }
  }

  const CG_TOOL_CARD_TESTID_RE = /(?:ask|question|elicitation|approval|permission|tool-call)/i;
  const CG_TOOL_CARD_ACTION_BTN_RE = /^(?:\u8df3\u8fc7|\u7ee7\u7eed|\u63d0\u4ea4|\u53d6\u6d88|Skip|Continue|Submit|Dismiss|Cancel|Next|Back|Previous)(?:\s*[↵↩⏎→←])?$/i;
  const CG_MAIN_COMPOSER_CHROME_RE = /\b(?:Orchestrator|Gemini|Claude|GPT|Planning|Fast|Auto)\b/i;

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
        if (txt && CG_MAIN_COMPOSER_CHROME_RE.test(txt)) {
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
          || (tid && CG_TOOL_CARD_TESTID_RE.test(tid))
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
        if (curTid === 'conversation-view' || curTid === 'autoscroll-viewport') break;
        if (!hasMainComposerToolbarChrome(cur) && typeof cur.querySelectorAll === 'function') {
          const choiceInputs = cur.querySelectorAll('[role="radio"], [role="checkbox"], input[type="radio"], input[type="checkbox"]');
          if (choiceInputs && choiceInputs.length >= 2) return true;
          const btns = Array.from(cur.querySelectorAll('button') || []);
          const hasQaActionBtn = btns.some(b => CG_TOOL_CARD_ACTION_BTN_RE.test(String(b.textContent || '').replace(/\s+/g, ' ').trim()));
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

  function isExcludedContainer(node) {
    if (!node) return true;
    try {
      if (node.closest?.(
        '#ag-context-meter, header, [role="dialog"], .settings-modal-container, [data-testid="settings-sidebar"], [data-testid="sidebar"], [role="navigation"], [data-ag-ws-owned="true"], [data-testid="side-question-tab-conversation"], [data-side-question], [data-testid*="browser" i], [data-testid*="terminal" i], [data-testid*="review" i]'
      )) {
        return true;
      }
      if (isInlineConversationToolCardInput(node)) return true;
      if (node.getAttribute?.('data-testid') === 'conversation-view') return true;
      if (node.querySelectorAll && node.querySelectorAll('[data-turn-index], [data-bubble-side]').length > 0) return true;
    } catch { }
    return false;
  }

  function findEditorInShell(shell) {
    if (!shell || typeof shell.querySelector !== 'function') return null;
    return (
      shell.querySelector('[data-lexical-editor="true"][contenteditable="true"]') ||
      shell.querySelector('[contenteditable="true"]') ||
      shell.querySelector('textarea') ||
      null
    );
  }

  function findSendButtonInShell(shell) {
    if (!shell || typeof shell.querySelector !== 'function') return null;
    return (
      shell.querySelector('button[data-testid="send-button"]') ||
      shell.querySelector('button[aria-label*="Send" i]') ||
      shell.querySelector('button[aria-label*="发送"]') ||
      shell.querySelector('button[aria-label*="發送"]') ||
      shell.querySelector('button[data-testid*="send" i]') ||
      shell.querySelector('button.send-button') ||
      shell.querySelector('button[type="submit"]') ||
      null
    );
  }

  function hasNonEmptyComposerContent(shell, editorHint = null, inputEvent = null) {
    if (!shell) return false;
    const editor = (editorHint && editorHint.isConnected !== false && (editorHint === shell || shell.contains?.(editorHint)))
      ? editorHint
      : findEditorInShell(shell);
    if (editor) {
      if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
        const val = String(editor.value || '').replace(/[\u200b-\u200d\ufeff]/g, '').trim();
        if (val.length > 0) return true;
      } else {
        const inputType = typeof inputEvent?.inputType === 'string' ? inputEvent.inputType : '';
        const isNonDeleteInput = Boolean(inputType) && inputType !== 'deleteContentBackward' && !inputType.startsWith('delete');
        if (isNonDeleteInput && typeof inputEvent.data === 'string') {
          if (inputEvent.data.replace(/[\u200b-\u200d\ufeff]/g, '').trim().length > 0) return true;
        }
        const firstNode = editor.firstChild || editor.firstElementChild || (editor.children && editor.children[0]) || null;
        if (firstNode) {
          if (firstNode.nodeType === 3) {
            if (String(firstNode.nodeValue || '').replace(/[\u200b-\u200d\ufeff]/g, '').trim().length > 0) {
              return true;
            }
          } else if (isNonDeleteInput && firstNode.tagName !== 'BR') {
            const innerFirst = firstNode.firstChild || firstNode.firstElementChild || (firstNode.children && firstNode.children[0]) || null;
            if (innerFirst && innerFirst.tagName !== 'BR') return true;
          }
        }
        const txt = String(editor.textContent || '').replace(/[\u200b-\u200d\ufeff]/g, '').trim();
        if (txt.length > 0) return true;
        const hasEditorChildren = typeof editor.childElementCount === 'number'
          ? editor.childElementCount > 0
          : Boolean(editor.children && editor.children.length > 0);
        if (hasEditorChildren && editor.querySelector?.('[data-lexical-decorator], img, [data-mention], [data-chip]')) return true;
      }
    }
    if (shell.querySelector?.('[data-testid*="attachment" i], [data-attachment-id], .composer-attachment')) {
      return true;
    }
    return false;
  }

  function isSendButtonDisabled(btn) {
    if (!btn) return false;
    if (btn.disabled === true) return true;
    if (String(btn.getAttribute?.('aria-disabled') || '').toLowerCase() === 'true') return true;
    if (btn.hasAttribute?.('disabled')) return true;
    return false;
  }

  function getCachedComputedStyle(el, win, styleCache) {
    if (!el || !win || typeof win.getComputedStyle !== 'function') return null;
    if (styleCache && styleCache.has(el)) return styleCache.get(el);
    let cs = null;
    try {
      cs = win.getComputedStyle(el) || null;
    } catch {
      cs = null;
    }
    if (styleCache) styleCache.set(el, cs);
    return cs;
  }

  function parseBorderRadiusPx(el, win, styleCache = null) {
    if (!el || !win || typeof win.getComputedStyle !== 'function') return 16;
    try {
      const cs = getCachedComputedStyle(el, win, styleCache);
      const raw = cs?.borderTopLeftRadius || cs?.borderRadius || '';
      const parsed = parseFloat(String(raw).split(/\s+/)[0]);
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.max(4, Math.min(40, parsed));
      }
    } catch { }
    return 16;
  }

  function hasVisibleBoxSurface(el, win, styleCache = null) {
    if (!el || !win || typeof win.getComputedStyle !== 'function') return false;
    try {
      const cs = getCachedComputedStyle(el, win, styleCache);
      if (!cs) return false;
      const rad = parseFloat(String(cs.borderTopLeftRadius || cs.borderRadius || '0'));
      const bg = String(cs.backgroundColor || '').trim();
      const bw = parseFloat(String(cs.borderTopWidth || '0'));
      const shadow = String(cs.boxShadow || '').trim();
      const backdrop = String(cs.backdropFilter || cs.webkitBackdropFilter || '').trim();
      const hasBg = Boolean(bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)');
      const hasBorder = Number.isFinite(bw) && bw > 0;
      const hasShadow = Boolean(shadow && shadow !== 'none');
      const hasBackdrop = Boolean(backdrop && backdrop !== 'none');
      return (Number.isFinite(rad) && rad >= 4 && (hasBg || hasBorder || hasShadow || hasBackdrop));
    } catch {
      return false;
    }
  }

  function hasOuterRoundedSurface(el, win, styleCache = null) {
    if (!el || !win || typeof win.getComputedStyle !== 'function') return false;
    try {
      if (el.querySelector?.('#composer-status-bar, .ag-csb-pane-clone')) return false;
      const cs = getCachedComputedStyle(el, win, styleCache);
      if (!cs) return false;
      const rad = parseFloat(String(cs.borderTopLeftRadius || cs.borderRadius || '0'));
      return Number.isFinite(rad) && rad >= 6;
    } catch {
      return false;
    }
  }

  function resolveComposerVisualShell(rawHost, win, styleCache = null) {
    if (!rawHost) return null;
    const cache = styleCache || new WeakMap();
    const isVisibleComposerCard = (node) => Boolean(
      node
      && node.nodeType === 1
      && !isExcludedContainer(node)
      && findEditorInShell(node)
      && (hasOuterRoundedSurface(node, win, cache) || hasVisibleBoxSurface(node, win, cache))
    );
    if (rawHost.classList?.contains?.('surface-composer-card') && isVisibleComposerCard(rawHost)) {
      return rawHost;
    }
    const outerCard = rawHost.closest?.('.surface-composer-card');
    if (outerCard && outerCard !== rawHost && isVisibleComposerCard(outerCard)) {
      return outerCard;
    }
    const innerCard = rawHost.querySelector?.('.surface-composer-card');
    if (innerCard && innerCard !== rawHost && isVisibleComposerCard(innerCard)) {
      return innerCard;
    }
    if (rawHost.classList?.contains?.('surface-composer') && hasOuterRoundedSurface(rawHost, win, cache)) {
      return rawHost;
    }
    const outerSurface = rawHost.closest?.('.surface-composer');
    if (outerSurface && outerSurface !== rawHost && !isExcludedContainer(outerSurface) && hasOuterRoundedSurface(outerSurface, win, cache)) {
      return outerSurface;
    }
    if (hasOuterRoundedSurface(rawHost, win, cache) || (hasVisibleBoxSurface(rawHost, win, cache) && !rawHost.querySelector?.('#composer-status-bar, .ag-csb-pane-clone'))) {
      return rawHost;
    }
    let cur = rawHost;
    for (let depth = 0; depth < 2; depth += 1) {
      const kids = Array.from(cur.children || []).filter((ch) => (
        ch && ch.nodeType === 1 && ch.id !== 'composer-status-bar' && !ch.classList?.contains?.('ag-csb-pane-clone')
      ));
      const matched = kids.find((ch) => Boolean(findEditorInShell(ch) && ch.querySelector?.('button')));
      if (!matched) break;
      cur = matched;
      if (hasOuterRoundedSurface(cur, win, cache) || hasVisibleBoxSurface(cur, win, cache)) return cur;
    }
    return cur || rawHost;
  }

  function isElementVisiblyRendered(el, win, styleCache = null, rectOut = null) {
    if (!el || el.isConnected === false) return false;
    if (el.hidden === true || el.getAttribute?.('aria-hidden') === 'true') return false;
    try {
      const cs = getCachedComputedStyle(el, win, styleCache);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0)) {
        return false;
      }
      if (typeof el.getBoundingClientRect === 'function') {
        const r = el.getBoundingClientRect();
        if (rectOut && typeof rectOut === 'object') rectOut.rect = r;
        if (!r || r.width < 120 || r.height < 28) return false;
        const vw = Number(win?.innerWidth || 0);
        const vh = Number(win?.innerHeight || 0);
        if (vw > 0 && vh > 0) {
          if (r.right <= 0 || r.left >= vw || r.bottom <= 0 || r.top >= vh) return false;
        }
      }
    } catch { }
    return true;
  }

  function discoverComposerShells(doc, win, opts = {}) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    const rawCandidates = [];
    const pushCandidate = (node) => {
      if (!node || node.nodeType !== 1 || isExcludedContainer(node)) return;
      if (!findEditorInShell(node)) return;
      if (!rawCandidates.includes(node)) rawCandidates.push(node);
    };

    const statusBars = [];
    try {
      const primaryBar = doc.getElementById?.('composer-status-bar');
      if (primaryBar && primaryBar.isConnected) statusBars.push(primaryBar);
      for (const clone of Array.from(doc.querySelectorAll('.ag-csb-pane-clone') || [])) {
        if (clone && clone.isConnected && !statusBars.includes(clone)) statusBars.push(clone);
      }
    } catch { }

    for (const bar of statusBars) {
      let sib = bar.previousElementSibling;
      let hops = 0;
      while (sib && hops < 3) {
        if (findEditorInShell(sib)) {
          pushCandidate(sib);
          break;
        }
        sib = sib.previousElementSibling;
        hops += 1;
      }
      if (hops >= 3 && bar.parentElement) {
        const near = bar.parentElement.querySelector?.('.surface-composer, form, [data-testid="composer"]');
        if (near) pushCandidate(near);
      }
    }

    if (typeof opts.getExtraComposers === 'function') {
      try {
        const extra = opts.getExtraComposers() || [];
        for (const item of extra) pushCandidate(item);
      } catch { }
    }
    try {
      const explicit = Array.from(doc.querySelectorAll('.surface-composer, [data-testid="composer"], form') || []);
      for (const el of explicit) {
        if (el.tagName === 'FORM') {
          if (findEditorInShell(el) && (el.querySelector?.('button') || findSendButtonInShell(el))) {
            pushCandidate(el);
          }
        } else {
          pushCandidate(el);
        }
      }
    } catch { }

    const styleCache = new WeakMap();
    const resolved = [];
    for (const raw of rawCandidates) {
      const visual = resolveComposerVisualShell(raw, win, styleCache);
      if (!visual || isExcludedContainer(visual)) continue;
      if (!isElementVisiblyRendered(visual, win, styleCache)) continue;
      if (!resolved.includes(visual)) resolved.push(visual);
    }

    return resolved.filter((item) => {
      const hasValidOuterAncestor = resolved.some((other) => (
        other !== item
        && typeof other.contains === 'function'
        && other.contains(item)
        && hasOuterRoundedSurface(other, win, styleCache)
      ));
      if (hasValidOuterAncestor) return false;
      if (!hasOuterRoundedSurface(item, win, styleCache)) {
        const hasInner = resolved.some((other) => other !== item && typeof item.contains === 'function' && item.contains(other));
        if (hasInner) return false;
      }
      return true;
    });
  }

  function detectSendKeyFromText(text) {
    const raw = String(text || '');
    if (!raw) return null;
    if (/(?:ctrl|cmd|⌘|meta)\s*\+\s*(?:enter|return)/i.test(raw)) return 'ctrl-enter';
    if (/(?:press\s+enter\s+to\s+send|按\s*enter\s*发送|按\s*enter\s*發送|\(\s*enter\s*\)|\(\s*return\s*\)|send\s+message\s+enter)/i.test(raw)) {
      return 'enter';
    }
    return null;
  }

  function detectHostSendKeyFromStorage(win) {
    try {
      const ls = win?.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (!ls || typeof ls.length !== 'number') return null;
      for (let i = 0; i < ls.length; i += 1) {
        const k = String(ls.key(i) || '');
        if (!/(?:send|submit|enter|composer|shortcut|message)/i.test(k)) continue;
        const raw = String(ls.getItem(k) || '').trim();
        if (!raw) continue;
        if (/ctrl.?enter|cmd.?enter|mod.?enter/i.test(raw)) return 'ctrl-enter';
        if (/(?:sendOnEnter|enterToSend|sendWithEnter)["']?\s*[:=]\s*false/i.test(raw)) return 'ctrl-enter';
        if (/(?:sendOnEnter|enterToSend|sendWithEnter)["']?\s*[:=]\s*true/i.test(raw)) return 'enter';
      }
    } catch { }
    return null;
  }

  function resolveHostSendKeyMode(shell, doc, win, cachedPref = null) {
    if (cachedPref === 'enter' || cachedPref === 'ctrl-enter') {
      const sendBtnNow = findSendButtonInShell(shell);
      const fromBtnNow = sendBtnNow
        ? detectSendKeyFromText(`${sendBtnNow.getAttribute?.('aria-label') || ''} ${sendBtnNow.getAttribute?.('title') || ''} ${sendBtnNow.getAttribute?.('data-shortcut') || ''}`)
        : null;
      if (fromBtnNow) return fromBtnNow;
      return cachedPref;
    }

    if (shell) {
      const explicitAttr = String(shell.getAttribute?.('data-send-key') || '').trim().toLowerCase();
      if (explicitAttr === 'ctrl-enter' || explicitAttr === 'cmd-enter') return 'ctrl-enter';
      if (explicitAttr === 'enter') return 'enter';

      const sendBtn = findSendButtonInShell(shell);
      if (sendBtn) {
        const btnHint = detectSendKeyFromText(
          `${sendBtn.getAttribute?.('aria-label') || ''} ${sendBtn.getAttribute?.('title') || ''} ${sendBtn.getAttribute?.('data-shortcut') || ''}`
        );
        if (btnHint) return btnHint;
      }

      const editor = findEditorInShell(shell);
      if (editor) {
        const edHint = detectSendKeyFromText(
          `${editor.getAttribute?.('placeholder') || ''} ${editor.getAttribute?.('aria-placeholder') || ''} ${editor.getAttribute?.('aria-description') || ''}`
        );
        if (edHint) return edHint;
      }
    }

    const fromStorage = detectHostSendKeyFromStorage(win);
    if (fromStorage) return fromStorage;
    return 'enter';
  }

  function detectSendKeyFromNativeSettingsDom(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    try {
      const modal = doc.querySelector('.settings-modal-container, [role="dialog"]');
      if (!modal) return null;
      const btns = Array.from(modal.querySelectorAll('button, [role="radio"]') || []);
      let enterBtn = null;
      let ctrlBtn = null;
      for (const b of btns) {
        const txt = String(b.textContent || '').trim();
        if (/^(?:Enter|Return)$/i.test(txt)) enterBtn = b;
        else if (/^(?:Ctrl\+Enter|Cmd\+Enter|⌘\+Enter)$/i.test(txt)) ctrlBtn = b;
      }
      if (!enterBtn || !ctrlBtn) return null;
      const isBtnSelected = (b) => {
        if (b.getAttribute?.('aria-checked') === 'true' || b.getAttribute?.('aria-pressed') === 'true' || b.getAttribute?.('data-state') === 'on' || b.getAttribute?.('data-active') === 'true') {
          return true;
        }
        const cls = String(b.className || '');
        return /\b(bg-background|bg-card|bg-secondary|bg-primary|is-active|active|selected|shadow)\b/.test(cls) && !/\btext-muted\b/.test(cls);
      };
      if (isBtnSelected(ctrlBtn) && !isBtnSelected(enterBtn)) return 'ctrl-enter';
      if (isBtnSelected(enterBtn) && !isBtnSelected(ctrlBtn)) return 'enter';
    } catch { }
    return null;
  }

  function shouldTriggerKeyboardSend(event, sendKeyMode) {
    if (!event) return false;
    if (event.key !== 'Enter') return false;
    if (event.isComposing === true || event.keyCode === 229) return false;
    if (event.shiftKey === true || event.altKey === true) return false;
    if (sendKeyMode === 'ctrl-enter') {
      return Boolean(event.ctrlKey || event.metaKey);
    }
    return !event.ctrlKey && !event.metaKey;
  }

  const COMPOSER_GLOW_DEFAULT_Z_INDEX = 15;
  const COMPOSER_GLOW_MAX_Z_INDEX = 19;

  function canHostFixedOverlay(el, win) {
    if (!el || el.isConnected === false || typeof el.appendChild !== 'function') return false;
    try {
      const cs = win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(el) : null;
      if (!cs) return true;
      const isNone = (v) => !v || v === 'none' || v === 'auto';
      if (!isNone(cs.transform)) return false;
      if (!isNone(cs.perspective)) return false;
      if (!isNone(cs.filter)) return false;
      if (!isNone(cs.backdropFilter)) return false;
      if (cs.contain && /(?:layout|paint|strict|content)/i.test(String(cs.contain))) return false;
      if (cs.willChange && /(?:transform|filter|perspective|backdrop-filter)/i.test(String(cs.willChange))) return false;
      return true;
    } catch {
      return false;
    }
  }

  function resolveGlowMountRoot(shell, doc, win) {
    try {
      const z0 = shell?.closest?.('div.relative.z-0');
      if (z0 && canHostFixedOverlay(z0, win)) return { root: z0, inSheetContext: true };
    } catch { }
    return { root: doc?.body || doc?.documentElement || null, inSheetContext: false };
  }

  function computeComposerOuterZInRoot(shell, mountRoot, win) {
    if (!shell || !mountRoot || !win || typeof win.getComputedStyle !== 'function') return 0;
    let outerZ = 0;
    try {
      let cur = shell;
      let steps = 0;
      while (cur && cur !== mountRoot && steps < 32) {
        const cs = win.getComputedStyle(cur);
        const pos = String(cs?.position || 'static');
        const parsedZ = parseInt(cs?.zIndex || '', 10);
        if (pos !== 'static' && Number.isFinite(parsedZ)) {
          outerZ = parsedZ;
        } else if (
          cs?.isolation === 'isolate' ||
          (cs?.opacity != null && cs.opacity !== '' && Number(cs.opacity) < 1) ||
          (cs?.transform && cs.transform !== 'none')
        ) {
          outerZ = 0;
        }
        cur = cur.parentElement;
        steps += 1;
      }
    } catch { }
    return outerZ;
  }

  function createComposerGlowInstance(shell, controllerCtx) {
    const { doc, win, getConfig, getIsLightTheme, getReducedMotion, getHostSendKeyPref, onWake, onLayoutPulse, onFrameDrawn, getCanvasContextFactory } = controllerCtx;
    const getNowMs = typeof controllerCtx.getNowMs === 'function'
      ? controllerCtx.getNowMs
      : () => (typeof win?.performance?.now === 'function' ? win.performance.now() : (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    const isControllerBlocking = typeof controllerCtx.isControllerBlocking === 'function' ? controllerCtx.isControllerBlocking : () => false;

    let disposed = false;
    let engine = 'webgl';
    let gl = null;
    let glProgram = null;
    let glBuffer = null;
    let glVertShader = null;
    let glFragShader = null;
    let uniforms = null;

    let canvas = null;
    let fallbackEl = null;
    let fallbackRingEl = null;
    let fallbackHaloEl = null;

    let resizeObserver = null;
    let resizeSyncRafId = null;
    let resizeSyncPending = false;
    let idleReclaimTimerId = null;
    let inputGeoRafId = null;
    let inputGeoTimerId = null;
    const observedLayoutNodes = new Set();
    let editorMutationObserver = null;
    let observedEditor = null;

    const instState = {
      phase: 0.36,
      visibility: 0,
      typingPulse: 0,
      lastTypingInputAt: 0,
      pendingInputGeoCheck: false,
      vramReclaimed: false,
      isFocused: false,
      hasText: false,
      sendActive: false,
      sendStartMs: 0,
      sendStartPhase: 0,
      lastSendTriggerAt: 0,
      imeComposing: false,
      imeEndedAt: 0,
      rect: { left: 0, top: 0, width: 0, height: 0, radius: 16 },
      lastIntRect: { left: NaN, top: NaN, width: NaN, height: NaN, radius: NaN, dpr: NaN },
      dpr: 1,
      dirtyStaticFrame: true,
      geometryDirty: true,
      lastGeoSyncAt: 0,
      lastStackSyncAt: 0,
      mountedRoot: null,
      mountedRootInlineTransform: '',
      lastStyleLeft: '',
      lastStyleTop: '',
      lastStyleW: '',
      lastStyleH: '',
      lastFallbackLeft: '',
      lastFallbackTop: '',
      lastFallbackW: '',
      lastFallbackH: '',
      lastFallbackRadius: '',
      lastFallbackDisplay: '',
      lastFallbackOpacity: '',
      contextLost: false,
      hasClearedWhileIdle: true,
      drawCount: 0,
      styleWriteCount: 0
    };

    function ensureMountedInRoot() {
      const resolved = resolveGlowMountRoot(shell, doc, win);
      const targetRoot = resolved.root;
      if (targetRoot && typeof targetRoot.appendChild === 'function') {
        if (canvas && (canvas.parentElement || canvas.parentNode) !== targetRoot) {
          targetRoot.appendChild(canvas);
        }
        if (fallbackEl && (fallbackEl.parentElement || fallbackEl.parentNode) !== targetRoot) {
          targetRoot.appendChild(fallbackEl);
        }
      }
      return resolved;
    }

    function createRenderNodes() {
      canvas = doc.createElement('canvas');
      canvas.className = 'ag-composer-glow-canvas';
      canvas.setAttribute('data-ag-composer-glow', 'webgl');
      canvas.setAttribute('data-ag-ws-owned', 'true');
      canvas.setAttribute('data-ag-plugin-i18n', 'true');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.display = 'none';

      fallbackEl = doc.createElement('div');
      fallbackEl.className = 'ag-composer-glow-fallback';
      fallbackEl.setAttribute('data-ag-composer-glow', 'css-fallback');
      fallbackEl.setAttribute('data-ag-ws-owned', 'true');
      fallbackEl.setAttribute('data-ag-plugin-i18n', 'true');
      fallbackEl.setAttribute('data-anim-state', 'paused');
      fallbackEl.setAttribute('aria-hidden', 'true');
      fallbackEl.style.display = 'none';

      fallbackRingEl = doc.createElement('div');
      fallbackRingEl.className = 'ag-composer-glow-fallback-ring';
      fallbackHaloEl = doc.createElement('div');
      fallbackHaloEl.className = 'ag-composer-glow-fallback-halo';
      fallbackEl.appendChild(fallbackHaloEl);
      fallbackEl.appendChild(fallbackRingEl);

      ensureMountedInRoot();
      syncStackingZIndex();

      canvas.addEventListener('webglcontextlost', onContextLost, false);
      canvas.addEventListener('webglcontextrestored', onContextRestored, false);
    }

    function releaseWebGLObjects(opts = {}) {
      const shouldLoseContext = Boolean(opts && opts.loseContext);
      if (gl) {
        try {
          if (glBuffer) gl.deleteBuffer?.(glBuffer);
          if (glVertShader) gl.deleteShader?.(glVertShader);
          if (glFragShader) gl.deleteShader?.(glFragShader);
          if (glProgram) gl.deleteProgram?.(glProgram);
        } catch { }
        if (shouldLoseContext && !instState.contextLost) {
          try {
            const isLost = typeof gl.isContextLost === 'function' ? gl.isContextLost() : false;
            if (!isLost && typeof gl.getExtension === 'function') {
              gl.getExtension('WEBGL_lose_context')?.loseContext?.();
            }
          } catch { }
        }
      }
      glBuffer = null;
      glVertShader = null;
      glFragShader = null;
      glProgram = null;
      uniforms = null;
    }

    function initWebGL() {
      if (!canvas) return false;
      try {
        const opts = {
          alpha: true,
          antialias: false,
          premultipliedAlpha: false,
          powerPreference: 'low-power'
        };
        const factory = typeof getCanvasContextFactory === 'function' ? getCanvasContextFactory() : null;
        gl = typeof factory === 'function'
          ? factory(canvas, 'webgl', opts)
          : (typeof canvas.getContext === 'function' ? canvas.getContext('webgl', opts) : null);
        if (!gl || (typeof gl.isContextLost === 'function' && gl.isContextLost())) {
          gl = null;
          return false;
        }

        const compile = (type, src) => {
          const sh = gl.createShader(type);
          if (!sh) return null;
          gl.shaderSource(sh, src);
          gl.compileShader(sh);
          if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
            gl.deleteShader(sh);
            return null;
          }
          return sh;
        };

        glVertShader = compile(gl.VERTEX_SHADER, VERT_SRC);
        glFragShader = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
        if (!glVertShader || !glFragShader) {
          releaseWebGLObjects();
          gl = null;
          return false;
        }

        glProgram = gl.createProgram();
        gl.attachShader(glProgram, glVertShader);
        gl.attachShader(glProgram, glFragShader);
        gl.linkProgram(glProgram);
        if (!gl.getProgramParameter(glProgram, gl.LINK_STATUS)) {
          releaseWebGLObjects();
          gl = null;
          return false;
        }

        gl.useProgram(glProgram);
        glBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, glBuffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
          gl.STATIC_DRAW
        );
        const aPos = gl.getAttribLocation(glProgram, 'aPos');
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

        uniforms = {
          uResolution: gl.getUniformLocation(glProgram, 'uResolution'),
          uBoxSize: gl.getUniformLocation(glProgram, 'uBoxSize'),
          uDpr: gl.getUniformLocation(glProgram, 'uDpr'),
          uRadius: gl.getUniformLocation(glProgram, 'uRadius'),
          uPhase: gl.getUniformLocation(glProgram, 'uPhase'),
          uArcFrac: gl.getUniformLocation(glProgram, 'uArcFrac'),
          uMode: gl.getUniformLocation(glProgram, 'uMode'),
          uCoreWidth: gl.getUniformLocation(glProgram, 'uCoreWidth'),
          uBloomIntensity: gl.getUniformLocation(glProgram, 'uBloomIntensity'),
          uBrightness: gl.getUniformLocation(glProgram, 'uBrightness'),
          uSharpness: gl.getUniformLocation(glProgram, 'uSharpness'),
          uVisibility: gl.getUniformLocation(glProgram, 'uVisibility'),
          uIsLight: gl.getUniformLocation(glProgram, 'uIsLight'),
          uReducedMotion: gl.getUniformLocation(glProgram, 'uReducedMotion'),
          uEdgeFadeCss: gl.getUniformLocation(glProgram, 'uEdgeFadeCss'),
          uFoundersGold: gl.getUniformLocation(glProgram, 'uFoundersGold'),
          uWeights: gl.getUniformLocation(glProgram, 'uWeights')
        };

        return true;
      } catch {
        releaseWebGLObjects();
        gl = null;
        return false;
      }
    }

    function switchToFallback() {
      cancelResizeSyncRaf();
      engine = 'css-fallback';
      if (canvas) canvas.style.display = 'none';
      instState.dirtyStaticFrame = true;
      syncFallbackStyles();
    }

    function switchToWebGL() {
      cancelResizeSyncRaf();
      engine = 'webgl';
      if (fallbackEl) {
        fallbackEl.style.display = 'none';
        fallbackEl.setAttribute('data-anim-state', 'paused');
      }
      instState.dirtyStaticFrame = true;
    }

    function onContextLost(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      instState.contextLost = true;
      releaseWebGLObjects({ loseContext: false });
      gl = null;
      switchToFallback();
      onWake('webglcontextlost');
    }

    function onContextRestored() {
      instState.contextLost = false;
      if (disposed) return;
      if (initWebGL()) {
        switchToWebGL();
        syncGeometry();
        onWake('webglcontextrestored');
      } else {
        switchToFallback();
      }
    }

    let lastThemeAttr = '';
    function syncThemeAttr() {
      const theme = getIsLightTheme() ? 'light' : 'dark';
      if (theme === lastThemeAttr) return;
      lastThemeAttr = theme;
      if (canvas && canvas.getAttribute?.('data-theme') !== theme) {
        canvas.setAttribute('data-theme', theme);
      }
      if (fallbackEl && fallbackEl.getAttribute?.('data-theme') !== theme) {
        fallbackEl.setAttribute('data-theme', theme);
      }
    }

    function syncFallbackStyles() {
      if (!fallbackEl) return;
      const cfg = getConfig();
      const reduced = getReducedMotion();
      const isLight = getIsLightTheme();
      const r = instState.rect;
      const visible = engine === 'css-fallback' && cfg.enabled && instState.visibility > COMPOSER_GLOW_IDLE_EPSILON && r.width > 0 && r.height > 0;

      syncThemeAttr();
      fallbackEl.setAttribute('data-style', cfg.style);
      fallbackEl.setAttribute('data-reduced-motion', reduced ? 'true' : 'false');

      if (!visible) {
        if (instState.lastFallbackDisplay !== 'none') {
          fallbackEl.style.display = 'none';
          instState.lastFallbackDisplay = 'none';
        }
        if (instState.lastFallbackOpacity !== '0') {
          fallbackEl.style.opacity = '0';
          instState.lastFallbackOpacity = '0';
        }
        if (fallbackEl.getAttribute?.('data-anim-state') !== 'paused') {
          fallbackEl.setAttribute('data-anim-state', 'paused');
        }
        return;
      }

      const conic = buildConicFallbackGradientCss(cfg.weights, cfg.colorPreset);
      const effectivePeriod = instState.sendActive ? Math.max(0.55, cfg.periodSec / 3.2) : cfg.periodSec;
      const opt = computeComposerGlowOpticalProfile(cfg, isLight);
      const effHalo = opt.effHalo;

      const nextDisplay = 'block';
      const nextLeft = `${Math.round(r.left)}px`;
      const nextTop = `${Math.round(r.top)}px`;
      const nextW = `${Math.round(r.width)}px`;
      const nextH = `${Math.round(r.height)}px`;
      const nextRadius = `${Math.round(r.radius)}px`;
      const nextOpacity = String(Math.round(Math.max(0, Math.min(1, instState.visibility)) * 1000) / 1000);

      if (instState.lastFallbackDisplay !== nextDisplay) { fallbackEl.style.display = nextDisplay; instState.lastFallbackDisplay = nextDisplay; }
      if (instState.lastFallbackLeft !== nextLeft) { fallbackEl.style.left = nextLeft; instState.lastFallbackLeft = nextLeft; instState.styleWriteCount += 1; }
      if (instState.lastFallbackTop !== nextTop) { fallbackEl.style.top = nextTop; instState.lastFallbackTop = nextTop; instState.styleWriteCount += 1; }
      if (instState.lastFallbackW !== nextW) { fallbackEl.style.width = nextW; instState.lastFallbackW = nextW; instState.styleWriteCount += 1; }
      if (instState.lastFallbackH !== nextH) { fallbackEl.style.height = nextH; instState.lastFallbackH = nextH; instState.styleWriteCount += 1; }
      if (instState.lastFallbackRadius !== nextRadius) { fallbackEl.style.borderRadius = nextRadius; instState.lastFallbackRadius = nextRadius; instState.styleWriteCount += 1; }
      if (instState.lastFallbackOpacity !== nextOpacity) { fallbackEl.style.opacity = nextOpacity; instState.lastFallbackOpacity = nextOpacity; }
      fallbackEl.style.setProperty('--ag-cg-conic', conic);
      fallbackEl.style.setProperty('--ag-cg-radius', nextRadius);
      fallbackEl.style.setProperty('--ag-cg-line-width', `${opt.cssLineWidthPx}px`);
      fallbackEl.style.setProperty('--ag-cg-ring-brightness', opt.cssRingBrightness.toFixed(2));
      fallbackEl.style.setProperty('--ag-cg-ring-saturate', opt.cssRingSaturate.toFixed(2));
      fallbackEl.style.setProperty('--ag-cg-period', `${effectivePeriod.toFixed(2)}s`);
      setFallbackHaloStyle(fallbackEl, opt, isLight);
      if (fallbackHaloEl) {
        const nextHaloDisp = effHalo <= 0.001 ? 'none' : '';
        if (fallbackHaloEl.style.display !== nextHaloDisp) fallbackHaloEl.style.display = nextHaloDisp;
      }
      const nextAnimState = reduced ? 'paused' : 'running';
      if (fallbackEl.getAttribute?.('data-anim-state') !== nextAnimState) {
        fallbackEl.setAttribute('data-anim-state', nextAnimState);
      }
    }

    function syncStackingZIndex(forceStack = false, nowMsHint = null) {
      const now = Number.isFinite(nowMsHint) ? nowMsHint : getNowMs();
      const mounted = Boolean(
        (!canvas || (canvas.parentElement || canvas.parentNode))
        && (!fallbackEl || (fallbackEl.parentElement || fallbackEl.parentNode))
      );
      if (!forceStack && mounted && instState.lastStackSyncAt > 0 && (now - instState.lastStackSyncAt) < 4000) {
        return;
      }
      instState.lastStackSyncAt = now;
      const { root, inSheetContext } = ensureMountedInRoot();
      instState.mountedRoot = root || null;
      instState.mountedRootInlineTransform = String(root?.style?.transform || '');
      let targetZ = COMPOSER_GLOW_DEFAULT_Z_INDEX;
      if (inSheetContext && root) {
        const composerOuterZ = computeComposerOuterZInRoot(shell, root, win);
        if (composerOuterZ >= targetZ) {
          targetZ = Math.min(COMPOSER_GLOW_MAX_Z_INDEX, composerOuterZ + 1);
        }
      }
      const zStr = String(targetZ);
      if (canvas?.style?.setProperty) canvas.style.setProperty('--ag-cg-z-index', zStr);
      if (fallbackEl?.style?.setProperty) fallbackEl.style.setProperty('--ag-cg-z-index', zStr);
    }

    function syncGeometry(forceMeasure = false, nowMsHint = null, allowStackCache = false) {
      if (disposed || !shell || shell.isConnected === false) return false;
      const cfg = getConfig();
      const targetVisNow = computeTargetVisibilityRaw(cfg);
      if (!forceMeasure && instState.visibility <= COMPOSER_GLOW_IDLE_EPSILON && targetVisNow <= COMPOSER_GLOW_IDLE_EPSILON && !instState.sendActive) {
        instState.geometryDirty = true;
        return false;
      }
      const now = Number.isFinite(nowMsHint) ? nowMsHint : getNowMs();
      const wasDirty = instState.geometryDirty;
      syncStackingZIndex(!allowStackCache ? true : (instState.lastStackSyncAt <= 0), now);
      const geoStyleCache = new WeakMap();
      const rectBox = { rect: null };
      if (!isElementVisiblyRendered(shell, win, geoStyleCache, rectBox)) {
        instState.rect = { left: 0, top: 0, width: 0, height: 0, radius: 16 };
        instState.lastIntRect = { left: 0, top: 0, width: 0, height: 0, radius: 16, dpr: 0 };
        instState.geometryDirty = false;
        instState.lastGeoSyncAt = now;
        hideLayersImmediate();
        return false;
      }
      const bcr = rectBox.rect || shell.getBoundingClientRect();
      const intLeft = Math.round(bcr.left);
      const intTop = Math.round(bcr.top);
      const intWidth = Math.round(bcr.width);
      const intHeight = Math.round(bcr.height);
      const needRadius = wasDirty || instState.rect.width <= 0 || intWidth !== instState.lastIntRect.width || intHeight !== instState.lastIntRect.height;
      const radius = needRadius ? parseBorderRadiusPx(shell, win, geoStyleCache) : instState.rect.radius;
      const intRadius = Math.round(radius);
      const dpr = Math.max(1, Math.min(Number(win?.devicePixelRatio) || 1, COMPOSER_GLOW_MAX_DPR));
      const sameIntGeometry = (
        intLeft === instState.lastIntRect.left
        && intTop === instState.lastIntRect.top
        && intWidth === instState.lastIntRect.width
        && intHeight === instState.lastIntRect.height
        && intRadius === instState.lastIntRect.radius
        && Math.abs(dpr - instState.lastIntRect.dpr) <= 0.01
      );
      instState.rect = {
        left: intLeft,
        top: intTop,
        width: intWidth,
        height: intHeight,
        radius: intRadius
      };
      instState.dpr = dpr;
      instState.geometryDirty = false;
      instState.lastGeoSyncAt = now;

      if (sameIntGeometry && intWidth > 0 && intHeight > 0) {
        const expectedPw = Math.max(1, Math.round((intWidth + COMPOSER_GLOW_PAD_CSS * 2) * dpr));
        const expectedPh = Math.max(1, Math.round((intHeight + COMPOSER_GLOW_PAD_CSS * 2) * dpr));
        const canvasReady = canvas
          ? (canvas.width === expectedPw && canvas.height === expectedPh)
          : Boolean(fallbackEl && instState.lastFallbackW === `${intWidth}px` && instState.lastFallbackH === `${intHeight}px`);
        if (canvasReady) {
          instState.vramReclaimed = false;
          return false;
        }
      }

      instState.lastIntRect = {
        left: intLeft,
        top: intTop,
        width: intWidth,
        height: intHeight,
        radius: intRadius,
        dpr
      };

      if (canvas && intWidth > 0 && intHeight > 0) {
        cancelIdleReclaimTimer();
        const cssW = intWidth + COMPOSER_GLOW_PAD_CSS * 2;
        const cssH = intHeight + COMPOSER_GLOW_PAD_CSS * 2;
        const nextLeft = `${intLeft - COMPOSER_GLOW_PAD_CSS}px`;
        const nextTop = `${intTop - COMPOSER_GLOW_PAD_CSS}px`;
        const nextW = `${cssW}px`;
        const nextH = `${cssH}px`;
        if (instState.lastStyleLeft !== nextLeft) { canvas.style.left = nextLeft; instState.lastStyleLeft = nextLeft; instState.styleWriteCount += 1; }
        if (instState.lastStyleTop !== nextTop) { canvas.style.top = nextTop; instState.lastStyleTop = nextTop; instState.styleWriteCount += 1; }
        if (instState.lastStyleW !== nextW) { canvas.style.width = nextW; instState.lastStyleW = nextW; instState.styleWriteCount += 1; }
        if (instState.lastStyleH !== nextH) { canvas.style.height = nextH; instState.lastStyleH = nextH; instState.styleWriteCount += 1; }

        const pw = Math.max(1, Math.round(cssW * dpr));
        const ph = Math.max(1, Math.round(cssH * dpr));
        let canvasBufferCleared = false;
        if (canvas.width !== pw || canvas.height !== ph) {
          canvas.width = pw;
          canvas.height = ph;
          canvasBufferCleared = true;
        }
        instState.vramReclaimed = false;
        if (engine === 'webgl' && gl) {
          gl.viewport(0, 0, pw, ph);
        }
        if (canvasBufferCleared && engine === 'webgl' && instState.visibility > COMPOSER_GLOW_IDLE_EPSILON) {
          instState.dirtyStaticFrame = true;
        }
      }

      if (!sameIntGeometry) {
        instState.dirtyStaticFrame = true;
      }
      if (engine === 'css-fallback') {
        syncFallbackStyles();
      }
      return true;
    }

    function isVisibleOrActivating() {
      if (disposed || !shell || shell.isConnected === false) return false;
      const cfg = getConfig();
      if (!cfg.enabled) return false;
      return Boolean(
        instState.sendActive
        || instState.visibility > COMPOSER_GLOW_IDLE_EPSILON
        || computeTargetVisibilityRaw(cfg) > COMPOSER_GLOW_IDLE_EPSILON
      );
    }

    function syncLayoutPositionFast(nowMsHint = null) {
      if (!isVisibleOrActivating()) {
        instState.geometryDirty = true;
        return false;
      }
      const prevLeft = instState.rect.left;
      const prevTop = instState.rect.top;
      const prevW = instState.rect.width;
      const prevH = instState.rect.height;
      const prevCanvasW = canvas ? canvas.width : 0;
      const prevCanvasH = canvas ? canvas.height : 0;
      const ok = syncGeometry(false, nowMsHint, true);
      if (!ok) return false;
      const sizeResized = canvas && (canvas.width !== prevCanvasW || canvas.height !== prevCanvasH);
      if (sizeResized && engine === 'webgl' && instState.visibility > COMPOSER_GLOW_IDLE_EPSILON) {
        const ts = Number.isFinite(nowMsHint) ? nowMsHint : getNowMs();
        stepAndRender(ts, 0);
      }
      return (
        Math.abs(instState.rect.left - prevLeft) > 0.25 ||
        Math.abs(instState.rect.top - prevTop) > 0.25 ||
        Math.abs(instState.rect.width - prevW) > 0.25 ||
        Math.abs(instState.rect.height - prevH) > 0.25
      );
    }

    function computeTargetVisibilityRaw(cfg) {
      if (!cfg.enabled) return 0;
      if (instState.sendActive) return 1;
      switch (cfg.trigger) {
        case 'always': return 1;
        case 'on-focus': return instState.isFocused ? 1 : 0;
        case 'has-text': return instState.hasText ? 1 : 0;
        case 'on-send': return 0;
        default: return instState.hasText ? 1 : 0;
      }
    }

    function cancelIdleReclaimTimer() {
      if (idleReclaimTimerId !== null) {
        try {
          (win?.clearTimeout || clearTimeout)(idleReclaimTimerId);
        } catch { }
        idleReclaimTimerId = null;
      }
    }

    function reclaimIdleCanvasVram() {
      idleReclaimTimerId = null;
      if (disposed || !canvas) return false;
      const blockedOrHidden = isInstanceWindowHiddenOrMinimized() || isControllerBlocking();
      if (isVisibleOrActivating() && !blockedOrHidden) return false;
      if (canvas.width === 1 && canvas.height === 1 && instState.geometryDirty) {
        instState.vramReclaimed = true;
        return false;
      }
      if (canvas.width <= 1 && canvas.height <= 1) {
        instState.geometryDirty = true;
        instState.lastIntRect.width = 0;
        instState.lastIntRect.height = 0;
        return false;
      }
      canvas.width = 1;
      canvas.height = 1;
      instState.geometryDirty = true;
      instState.lastIntRect.width = 0;
      instState.lastIntRect.height = 0;
      instState.vramReclaimed = true;
      if (engine === 'webgl' && gl) {
        try {
          gl.viewport(0, 0, 1, 1);
        } catch { }
      }
      return true;
    }

    function scheduleIdleReclaimTimer() {
      if (disposed || !canvas) return;
      if (!getConfig().enabled) {
        cancelIdleReclaimTimer();
        reclaimIdleCanvasVram();
        return;
      }
      if (canvas.width <= 1 && canvas.height <= 1 && instState.geometryDirty) return;
      if (idleReclaimTimerId !== null) return;
      const setTimeoutFn = win?.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
      if (typeof setTimeoutFn !== 'function') return;
      idleReclaimTimerId = setTimeoutFn(() => {
        reclaimIdleCanvasVram();
      }, COMPOSER_GLOW_IDLE_RECLAIM_MS);
      if (idleReclaimTimerId && typeof idleReclaimTimerId.unref === 'function') {
        idleReclaimTimerId.unref();
      }
    }

    function hideLayersImmediate() {
      instState.pendingInputGeoCheck = false;
      cancelInputGeoSync();
      if (canvas) {
        if (engine === 'webgl' && gl && !instState.hasClearedWhileIdle) {
          try {
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
          } catch { }
          instState.hasClearedWhileIdle = true;
        }
        canvas.style.display = 'none';
      }
      if (fallbackEl) {
        if (instState.lastFallbackDisplay !== 'none') {
          fallbackEl.style.display = 'none';
          instState.lastFallbackDisplay = 'none';
        }
        if (instState.lastFallbackOpacity !== '0') {
          fallbackEl.style.opacity = '0';
          instState.lastFallbackOpacity = '0';
        }
        fallbackEl.setAttribute('data-anim-state', 'paused');
      }
      scheduleIdleReclaimTimer();
    }

    function computeTargetVisibility() {
      const cfg = getConfig();
      if (!cfg.enabled) return 0;
      if (!instState.geometryDirty && (instState.rect.width <= 0 || instState.rect.height <= 0)) return 0;
      return computeTargetVisibilityRaw(cfg);
    }

    function refreshDomInputState(triggerPulse = false, opts = null) {
      const prevFocused = instState.isFocused;
      const prevHasText = instState.hasText;
      const activeEl = doc.activeElement;
      const fromInputEvent = opts && typeof opts === 'object' ? opts.fromInputEvent : null;
      const deferGeometrySync = Boolean(opts && opts.deferGeometrySync);
      const editorTarget = fromInputEvent?.target;
      const editorHint = (
        editorTarget
        && editorTarget.nodeType === 1
        && (editorTarget.tagName === 'TEXTAREA' || editorTarget.tagName === 'INPUT' || editorTarget.getAttribute?.('contenteditable') === 'true' || editorTarget.getAttribute?.('data-lexical-editor') === 'true')
      ) ? editorTarget : observedEditor;
      instState.isFocused = Boolean(activeEl && activeEl !== doc.body && typeof shell.contains === 'function' && shell.contains(activeEl));
      instState.hasText = hasNonEmptyComposerContent(shell, editorHint, fromInputEvent);
      if (triggerPulse && getConfig().typingPulse && instState.hasText) {
        instState.typingPulse = Math.min(1, instState.typingPulse + 0.5);
      }
      if (prevFocused !== instState.isFocused || prevHasText !== instState.hasText || triggerPulse) {
        instState.dirtyStaticFrame = true;
        if (computeTargetVisibilityRaw(getConfig()) > COMPOSER_GLOW_IDLE_EPSILON) {
          cancelIdleReclaimTimer();
          if (!landmarksBound) {
            rebindLayoutResizeObservers();
          }
          if (instState.geometryDirty && !deferGeometrySync) {
            syncGeometry(true);
          }
        }
        onWake('input_state_change');
      }
    }

    function triggerSendBurst(nowMs) {
      const cfg = getConfig();
      if (!cfg.enabled) return false;
      const ts = Number.isFinite(nowMs) ? nowMs : (typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (instState.lastSendTriggerAt > 0 && (ts - instState.lastSendTriggerAt) < COMPOSER_GLOW_SEND_DEDUPE_MS) {
        return false;
      }
      instState.lastSendTriggerAt = ts;
      cancelIdleReclaimTimer();
      if (getReducedMotion()) {
        instState.dirtyStaticFrame = true;
        onWake('send_reduced');
        return true;
      }
      instState.sendActive = true;
      instState.sendStartMs = Number.isFinite(nowMs) ? nowMs : getNowMs();
      instState.sendStartPhase = instState.phase;
      instState.visibility = Math.max(instState.visibility, 0.35);
      instState.dirtyStaticFrame = true;
      if (!landmarksBound) {
        rebindLayoutResizeObservers();
      }
      onWake('send_burst');
      return true;
    }

    function onFocusIn() {
      cancelIdleReclaimTimer();
      instState.isFocused = true;
      instState.dirtyStaticFrame = true;
      if (instState.geometryDirty) {
        syncGeometry(false);
      }
      if (!landmarksBound && isVisibleOrActivating()) {
        rebindLayoutResizeObservers();
      }
      onWake('focusin');
    }

    function onFocusOut() {
      instState.imeComposing = false;
      Promise.resolve().then(() => {
        if (disposed) return;
        refreshDomInputState(false);
      });
    }

    let inputRecheckTimer = null;
    let lastInputGeoSyncAt = 0;

    function cancelInputGeoSync() {
      if (inputGeoTimerId !== null) {
        try {
          (win?.clearTimeout || clearTimeout)(inputGeoTimerId);
        } catch { }
        inputGeoTimerId = null;
      }
      if (inputGeoRafId !== null) {
        try {
          (win?.cancelAnimationFrame || cancelAnimationFrame)(inputGeoRafId);
        } catch { }
        inputGeoRafId = null;
      }
    }

    function flushPendingInputGeoSync(nowMsHint = null) {
      if (disposed || !instState.pendingInputGeoCheck) return false;
      if (!getConfig().enabled || !isVisibleOrActivating()) {
        instState.pendingInputGeoCheck = false;
        instState.geometryDirty = true;
        cancelInputGeoSync();
        return false;
      }
      const ts = Number.isFinite(nowMsHint) ? nowMsHint : getNowMs();
      const forceFull = instState.geometryDirty;
      instState.pendingInputGeoCheck = false;
      lastInputGeoSyncAt = ts;
      cancelInputGeoSync();
      return syncGeometry(forceFull, ts, !forceFull);
    }

    function scheduleInputGeoSync(nowMs) {
      if (disposed || !getConfig().enabled) return;
      if (!isVisibleOrActivating()) {
        instState.geometryDirty = true;
        instState.pendingInputGeoCheck = false;
        cancelInputGeoSync();
        return;
      }
      const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      const queueRaf = () => {
        if (disposed || !instState.pendingInputGeoCheck || inputGeoRafId !== null) return;
        if (!rafFn) return;
        inputGeoRafId = rafFn((frameTs) => {
          inputGeoRafId = null;
          if (disposed || !instState.pendingInputGeoCheck) return;
          flushPendingInputGeoSync(Number.isFinite(frameTs) ? frameTs : getNowMs());
        });
      };
      const elapsed = nowMs - lastInputGeoSyncAt;
      if (instState.geometryDirty || lastInputGeoSyncAt <= 0 || elapsed >= COMPOSER_GLOW_INPUT_GEO_THROTTLE_MS) {
        if (inputGeoTimerId !== null) {
          try {
            (win?.clearTimeout || clearTimeout)(inputGeoTimerId);
          } catch { }
          inputGeoTimerId = null;
        }
        queueRaf();
        return;
      }
      if (inputGeoTimerId === null && inputGeoRafId === null) {
        const setTimeoutFn = win?.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
        if (typeof setTimeoutFn === 'function') {
          inputGeoTimerId = setTimeoutFn(() => {
            inputGeoTimerId = null;
            if (disposed || !getConfig().enabled || !instState.pendingInputGeoCheck) return;
            queueRaf();
          }, COMPOSER_GLOW_INPUT_GEO_THROTTLE_MS);
          if (inputGeoTimerId && typeof inputGeoTimerId.unref === 'function') {
            inputGeoTimerId.unref();
          }
        } else {
          queueRaf();
        }
      }
    }

    function onInput(e) {
      const cfg = getConfig();
      if (disposed || !cfg.enabled) return;
      const now = getNowMs();
      instState.lastTypingInputAt = now;
      instState.pendingInputGeoCheck = true;
      refreshDomInputState(true, { fromInputEvent: e, deferGeometrySync: true });
      scheduleInputGeoSync(now);
    }

    function onCompositionStart() {
      instState.imeComposing = true;
    }

    function onCompositionEnd() {
      instState.imeComposing = false;
      instState.imeEndedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }

    function isNativeCompletionPopupOpenForGlow(editorEl) {
      if (!doc || typeof doc.querySelectorAll !== 'function') return false;
      const isVisiblePopupNode = (node) => {
        if (!node || node.isConnected === false || node.hidden === true) return false;
        if (node.getAttribute?.('aria-hidden') === 'true') return false;
        if (node.closest?.('#ag-context-meter, [data-ag-ws-owned="true"]')) return false;
        const disp = String(node.style?.display || '').trim().toLowerCase();
        const vis = String(node.style?.visibility || '').trim().toLowerCase();
        return disp !== 'none' && vis !== 'hidden';
      };
      try {
        for (const item of Array.from(doc.querySelectorAll('[role="option"][id^="typeahead-item-"]') || [])) {
          if (isVisiblePopupNode(item)) return true;
        }
        for (const menu of Array.from(doc.querySelectorAll('[data-mention-menu], [data-lexical-typeahead-menu]') || [])) {
          if (isVisiblePopupNode(menu)) return true;
        }
        const ariaEl = editorEl?.closest?.('[role="combobox"], [contenteditable="true"], textarea') || editorEl;
        if (ariaEl?.getAttribute?.('aria-expanded') === 'true') return true;
        const activeDesc = String(ariaEl?.getAttribute?.('aria-activedescendant') || '').trim();
        if (activeDesc) {
          const activeNode = typeof doc.getElementById === 'function' ? doc.getElementById(activeDesc) : null;
          if (!activeNode || isVisiblePopupNode(activeNode)) return true;
        }
        const controlsId = String(ariaEl?.getAttribute?.('aria-controls') || '').trim();
        if (controlsId && typeof doc.getElementById === 'function') {
          const ctrlEl = doc.getElementById(controlsId);
          if (ctrlEl && isVisiblePopupNode(ctrlEl) && ctrlEl.querySelector?.('[role="option"], [role="menuitem"]')) {
            return true;
          }
        }
        if (shell && typeof shell.querySelectorAll === 'function') {
          for (const pop of Array.from(shell.querySelectorAll('[role="listbox"], [role="menu"]') || [])) {
            if (isVisiblePopupNode(pop) && pop.querySelector?.('[role="option"], [role="menuitem"]')) {
              return true;
            }
          }
        }
      } catch { }
      return false;
    }

    function onKeyDown(e) {
      if (disposed) return;
      if (e.key !== 'Enter') return;
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (instState.imeComposing || e.isComposing === true || e.keyCode === 229 || (nowMs - instState.imeEndedAt < COMPOSER_GLOW_IME_GRACE_MS)) {
        return;
      }
      const sendKeyMode = resolveHostSendKeyMode(shell, doc, win, getHostSendKeyPref());
      if (!shouldTriggerKeyboardSend(e, sendKeyMode)) return;
      const editorEl = e.target?.closest?.('[data-lexical-editor="true"], [contenteditable="true"], textarea') || findEditorInShell(shell);
      if (isNativeCompletionPopupOpenForGlow(editorEl)) return;
      const sendBtn = findSendButtonInShell(shell);
      if (sendBtn && isSendButtonDisabled(sendBtn)) return;
      if (!hasNonEmptyComposerContent(shell, editorEl)) return;
      triggerSendBurst(nowMs);
    }

    function onClickCapture(e) {
      if (disposed) return;
      const btn = e?.target?.closest?.('button');
      if (!btn || !shell.contains?.(btn)) return;
      const sendBtn = findSendButtonInShell(shell);
      const isSendTarget = btn === sendBtn
        || btn.getAttribute?.('data-testid') === 'send-button'
        || /send|发送|發送/i.test(`${btn.getAttribute?.('aria-label') || ''} ${btn.getAttribute?.('title') || ''}`)
        || btn.getAttribute?.('type') === 'submit';
      if (!isSendTarget) return;
      if (isSendButtonDisabled(btn)) return;
      if (!hasNonEmptyComposerContent(shell)) return;
      triggerSendBurst();
    }

    function onSubmitCapture() {
      if (disposed) return;
      const sendBtn = findSendButtonInShell(shell);
      if (sendBtn && isSendButtonDisabled(sendBtn)) return;
      if (!hasNonEmptyComposerContent(shell)) return;
      triggerSendBurst();
    }

    function rebindEditorObserver() {
      const cfg = getConfig();
      if (!cfg.enabled) {
        instState.imeComposing = false;
        try { editorMutationObserver?.disconnect?.(); } catch { }
        editorMutationObserver = null;
        observedEditor = null;
        return;
      }
      const ed = findEditorInShell(shell);
      if (ed === observedEditor && editorMutationObserver) return;
      instState.imeComposing = false;
      try { editorMutationObserver?.disconnect?.(); } catch { }
      editorMutationObserver = null;
      observedEditor = ed;
      if (ed && typeof MutationObserver === 'function') {
        editorMutationObserver = new MutationObserver(() => {
          if (disposed || !getConfig().enabled) return;
          if (!inputRecheckTimer) {
            const setTimeoutFn = win?.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
            if (typeof setTimeoutFn === 'function') {
              inputRecheckTimer = setTimeoutFn(() => {
                inputRecheckTimer = null;
                if (disposed || !getConfig().enabled) return;
                refreshDomInputState(false);
              }, 120);
            }
          }
        });
        try {
          editorMutationObserver.observe(ed, { childList: true, subtree: true });
        } catch { }
      }
    }

    function needsTick() {
      if (disposed) return false;
      const cfg = getConfig();
      if (!cfg.enabled) return false;
      if (!instState.geometryDirty && (instState.rect.width <= 0 || instState.rect.height <= 0)) return false;

      const targetVis = computeTargetVisibility();
      const reduced = getReducedMotion();

      if (reduced) {
        if (Math.abs(instState.visibility - targetVis) > COMPOSER_GLOW_IDLE_EPSILON) return true;
        if (instState.dirtyStaticFrame && targetVis > COMPOSER_GLOW_IDLE_EPSILON) return true;
        return false;
      }

      if (instState.sendActive) return true;
      if (targetVis > COMPOSER_GLOW_IDLE_EPSILON) return true;
      if (instState.visibility > COMPOSER_GLOW_IDLE_EPSILON) return true;
      return false;
    }

    let cachedNormWeightsKey = '';
    let cachedNormWeightsFractions = null;
    function getCachedNormWeights(weights) {
      const k = `${weights?.blue ?? ''}|${weights?.green ?? ''}|${weights?.yellow ?? ''}|${weights?.red ?? ''}`;
      if (cachedNormWeightsFractions && cachedNormWeightsKey === k) {
        return cachedNormWeightsFractions;
      }
      cachedNormWeightsKey = k;
      cachedNormWeightsFractions = normalizeComposerGlowWeights(weights).fractions;
      return cachedNormWeightsFractions;
    }

    function isTypingOrSendActive(nowMs = null) {
      if (instState.sendActive) return true;
      if (instState.typingPulse > COMPOSER_GLOW_THINKING_TYPING_PULSE_THRESHOLD) return true;
      const ts = Number.isFinite(nowMs) ? nowMs : getNowMs();
      if (instState.lastTypingInputAt > 0 && (ts - instState.lastTypingInputAt) <= COMPOSER_GLOW_THINKING_TYPING_GRACE_MS) {
        return true;
      }
      return false;
    }

    function isActiveBurstOrTransition() {
      if (instState.sendActive) return true;
      if (instState.typingPulse > 0.02) return true;
      const targetVis = computeTargetVisibility();
      if (targetVis <= COMPOSER_GLOW_IDLE_EPSILON) {
        return instState.visibility > COMPOSER_GLOW_IDLE_EPSILON;
      }
      return Math.abs(instState.visibility - targetVis) > 0.015;
    }

    function stepAndRender(nowMs, dtSec) {
      if (disposed) return false;
      const cfg = getConfig();
      const reduced = getReducedMotion();
      if (instState.pendingInputGeoCheck) {
        if (instState.geometryDirty || lastInputGeoSyncAt <= 0 || (nowMs - lastInputGeoSyncAt) >= COMPOSER_GLOW_INPUT_GEO_THROTTLE_MS) {
          flushPendingInputGeoSync(nowMs);
        }
      } else if (instState.geometryDirty && (computeTargetVisibilityRaw(cfg) > COMPOSER_GLOW_IDLE_EPSILON || instState.visibility > COMPOSER_GLOW_IDLE_EPSILON || instState.sendActive)) {
        syncGeometry(true, nowMs, false);
      }
      const curRootTransform = String(instState.mountedRoot?.style?.transform || '');
      const rootTransformChanged = curRootTransform !== instState.mountedRootInlineTransform;
      if (rootTransformChanged) {
        instState.mountedRootInlineTransform = curRootTransform;
        syncStackingZIndex(true, nowMs);
      }
      const targetVis = computeTargetVisibility();

      if (!cfg.enabled || instState.rect.width <= 0 || instState.rect.height <= 0) {
        instState.visibility = 0;
        instState.sendActive = false;
        hideLayersImmediate();
        return false;
      }

      const visSpeed = targetVis > instState.visibility ? 6.2 : 4.2;
      if (reduced) {
        const reducedStep = 1 - Math.exp(-10.0 * dtSec);
        instState.visibility += (targetVis - instState.visibility) * reducedStep;
        if (Math.abs(instState.visibility - targetVis) <= COMPOSER_GLOW_IDLE_EPSILON) {
          instState.visibility = targetVis;
        }
      } else {
        const smoothStep = 1 - Math.exp(-visSpeed * dtSec);
        instState.visibility += (targetVis - instState.visibility) * smoothStep;
      }

      instState.typingPulse = Math.max(0, instState.typingPulse - dtSec * 2.0);

      let arcFrac = cfg.arcRatio;
      const coreW = cfg.lineWidth;
      const baseBloom = cfg.disableHalo ? 0 : cfg.glowIntensity;
      let bloomInt = baseBloom * (1 + (cfg.typingPulse ? instState.typingPulse * 0.22 : 0));
      let vis = instState.visibility;

      if (instState.sendActive && !reduced) {
        const p = Math.min(1, Math.max(0, (nowMs - instState.sendStartMs) / COMPOSER_GLOW_SEND_DURATION_MS));
        const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        instState.phase = (instState.sendStartPhase + eased * 1.0) % 1;
        const swell = Math.sin(p * Math.PI);
        arcFrac = Math.min(0.98, arcFrac + swell * 0.24);
        bloomInt *= (1 + swell * 0.36);
        if (p >= 1) {
          instState.sendActive = false;
          const postTarget = computeTargetVisibility();
          if (postTarget <= COMPOSER_GLOW_IDLE_EPSILON) {
            instState.visibility = 0.08;
            vis = instState.visibility;
          }
        } else {
          const postTarget = cfg.trigger === 'on-send' ? 0 : (cfg.trigger === 'always' ? 1 : (cfg.trigger === 'on-focus' ? (instState.isFocused ? 1 : 0) : (instState.hasText ? 1 : 0)));
          if (postTarget <= COMPOSER_GLOW_IDLE_EPSILON && p > 0.78) {
            vis = Math.max(0, 1 - (p - 0.78) / 0.22);
            instState.visibility = vis;
          } else {
            vis = 1.0;
            instState.visibility = 1.0;
          }
        }
      } else if (!reduced) {
        const speedBoost = 1 + (cfg.typingPulse ? instState.typingPulse * 0.45 : 0);
        instState.phase = (instState.phase + (dtSec * speedBoost) / cfg.periodSec) % 1;
      }

      if (vis <= COMPOSER_GLOW_IDLE_EPSILON && targetVis <= COMPOSER_GLOW_IDLE_EPSILON && !instState.sendActive) {
        instState.visibility = 0;
        hideLayersImmediate();
        return false;
      }

      syncThemeAttr();
      cancelIdleReclaimTimer();

      if (engine === 'webgl' && gl && uniforms && canvas) {
        if (fallbackEl) {
          if (fallbackEl.style.display !== 'none') fallbackEl.style.display = 'none';
          if (fallbackEl.getAttribute?.('data-anim-state') !== 'paused') {
            fallbackEl.setAttribute('data-anim-state', 'paused');
          }
        }
        if (canvas.style.display !== 'block') {
          canvas.style.display = 'block';
        }
        const dpr = instState.dpr;
        const cssW = instState.rect.width + COMPOSER_GLOW_PAD_CSS * 2;
        const cssH = instState.rect.height + COMPOSER_GLOW_PAD_CSS * 2;
        const normW = getCachedNormWeights(cfg.weights);
        const modeVal = cfg.style === 'comet' ? 0.0 : (cfg.style === 'ring' ? 1.0 : 2.0);

        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(uniforms.uResolution, cssW * dpr, cssH * dpr);
        gl.uniform2f(uniforms.uBoxSize, instState.rect.width * dpr, instState.rect.height * dpr);
        gl.uniform1f(uniforms.uDpr, dpr);
        gl.uniform1f(uniforms.uRadius, instState.rect.radius * dpr);
        gl.uniform1f(uniforms.uPhase, instState.phase);
        gl.uniform1f(uniforms.uArcFrac, arcFrac);
        gl.uniform1f(uniforms.uMode, modeVal);
        gl.uniform1f(uniforms.uCoreWidth, coreW * dpr);
        gl.uniform1f(uniforms.uBloomIntensity, bloomInt);
        if (uniforms.uBrightness) gl.uniform1f(uniforms.uBrightness, cfg.brightness);
        if (uniforms.uSharpness) gl.uniform1f(uniforms.uSharpness, cfg.sharpness);
        gl.uniform1f(uniforms.uVisibility, vis);
        gl.uniform1f(uniforms.uIsLight, getIsLightTheme() ? 1.0 : 0.0);
        gl.uniform1f(uniforms.uReducedMotion, reduced ? 1.0 : 0.0);
        if (uniforms.uEdgeFadeCss) gl.uniform1f(uniforms.uEdgeFadeCss, COMPOSER_GLOW_EDGE_FADE_CSS);
        if (uniforms.uFoundersGold) gl.uniform1f(uniforms.uFoundersGold, cfg.colorPreset === 'founders-gold' ? 1.0 : 0.0);
        gl.uniform4f(uniforms.uWeights, normW.blue, normW.green, normW.yellow, normW.red);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        instState.hasClearedWhileIdle = false;
        instState.dirtyStaticFrame = false;
        instState.drawCount += 1;
        onFrameDrawn();
        return true;
      }

      if (canvas) canvas.style.display = 'none';
      syncFallbackStyles();
      instState.dirtyStaticFrame = false;
      return true;
    }

    function markDirtyAndSync() {
      cancelIdleReclaimTimer();
      instState.dirtyStaticFrame = true;
      instState.geometryDirty = true;
      rebindEditorObserver();
      rebindLayoutResizeObservers();
      syncGeometry(false);
      syncThemeAttr();
      if (engine === 'css-fallback') syncFallbackStyles();
    }

    function cancelResizeSyncRaf() {
      resizeSyncPending = false;
      if (resizeSyncRafId !== null) {
        try {
          (win?.cancelAnimationFrame || cancelAnimationFrame)(resizeSyncRafId);
        } catch { }
        resizeSyncRafId = null;
      }
    }

    function cancelInputRecheckTimer() {
      if (inputRecheckTimer) {
        try {
          (win?.clearTimeout || clearTimeout)(inputRecheckTimer);
        } catch { }
        inputRecheckTimer = null;
      }
      cancelInputGeoSync();
    }

    function forceStopAndHide() {
      cancelInputRecheckTimer();
      cancelResizeSyncRaf();
      instState.imeComposing = false;
      instState.sendActive = false;
      instState.visibility = 0;
      hideLayersImmediate();
    }

    function pauseForIdleSleep() {
      cancelResizeSyncRaf();
      if (fallbackEl && fallbackEl.getAttribute?.('data-anim-state') !== 'paused') {
        fallbackEl.setAttribute('data-anim-state', 'paused');
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      instState.imeComposing = false;
      instState.pendingInputGeoCheck = false;
      cancelIdleReclaimTimer();
      cancelInputRecheckTimer();
      cancelResizeSyncRaf();
      try { resizeObserver?.disconnect?.(); } catch { }
      try { editorMutationObserver?.disconnect?.(); } catch { }
      observedLayoutNodes.clear();
      resizeObserver = null;
      editorMutationObserver = null;
      observedEditor = null;

      try {
        shell.removeEventListener('focusin', onFocusIn, true);
        shell.removeEventListener('focusout', onFocusOut, true);
        shell.removeEventListener('input', onInput, true);
        shell.removeEventListener('compositionstart', onCompositionStart, true);
        shell.removeEventListener('compositionend', onCompositionEnd, true);
        shell.removeEventListener('keydown', onKeyDown, true);
        shell.removeEventListener('click', onClickCapture, true);
        shell.removeEventListener('submit', onSubmitCapture, true);
      } catch { }

      if (canvas) {
        try {
          canvas.removeEventListener('webglcontextlost', onContextLost, false);
          canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
        } catch { }
      }
      releaseWebGLObjects({ loseContext: true });
      gl = null;
      if (canvas) {
        try {
          canvas.width = 0;
          canvas.height = 0;
        } catch { }
      }
      try { canvas?.remove?.(); } catch { }
      try { fallbackEl?.remove?.(); } catch { }
      canvas = null;
      fallbackEl = null;
      fallbackRingEl = null;
      fallbackHaloEl = null;
    }

    createRenderNodes();
    if (initWebGL()) {
      switchToWebGL();
    } else {
      switchToFallback();
    }

    shell.addEventListener('focusin', onFocusIn, true);
    shell.addEventListener('focusout', onFocusOut, true);
    shell.addEventListener('input', onInput, true);
    shell.addEventListener('compositionstart', onCompositionStart, true);
    shell.addEventListener('compositionend', onCompositionEnd, true);
    shell.addEventListener('keydown', onKeyDown, true);
    shell.addEventListener('click', onClickCapture, true);
    shell.addEventListener('submit', onSubmitCapture, true);

    let landmarksBound = false;

    function isInstanceWindowHiddenOrMinimized() {
      try {
        if (doc?.hidden === true || doc?.visibilityState === 'hidden') return true;
        if (win) {
          const sx = Number(win.screenX);
          const sy = Number(win.screenY);
          if ((Number.isFinite(sx) && sx <= -30000) || (Number.isFinite(sy) && sy <= -30000)) return true;
          const sl = Number(win.screenLeft);
          const st = Number(win.screenTop);
          if ((Number.isFinite(sl) && sl <= -30000) || (Number.isFinite(st) && st <= -30000)) return true;
        }
        return false;
      } catch {
        return false;
      }
    }

    function isMessageStreamViewportNode(node) {
      if (!node || node.nodeType !== 1) return false;
      const tid = typeof node.getAttribute === 'function' ? node.getAttribute('data-testid') : null;
      if (
        tid === 'autoscroll-viewport'
        || tid === 'chat-scroll-viewport'
        || tid === 'messages-scroll'
        || tid === 'chat-viewport'
        || tid === 'message-list'
        || tid === 'conversation-messages'
        || tid === 'chat-messages'
        || tid === 'agent-response'
        || tid === 'assistant-message'
        || tid === 'user-message'
        || tid === 'user-input-step'
      ) {
        return true;
      }
      if (typeof node.getAttribute === 'function' && node.getAttribute('data-ag-chat-viewport') === 'true') {
        return true;
      }
      if (
        typeof node.hasAttribute === 'function'
        && (node.hasAttribute('data-markdown-root') || node.hasAttribute('data-turn-index') || node.hasAttribute('data-bubble-side'))
      ) {
        return true;
      }
      const cls = node.classList;
      if (
        cls?.contains?.('ag-chat-scroll-viewport')
        || cls?.contains?.('chat-scroll-viewport')
        || cls?.contains?.('conversation-scroll-viewport')
        || cls?.contains?.('markdown-body')
        || cls?.contains?.('prose')
      ) {
        return true;
      }
      return false;
    }

    function isSiblingMessageStreamWrapper(node) {
      if (!node || node.nodeType !== 1) return false;
      if (isMessageStreamViewportNode(node)) return true;
      const tid = typeof node.getAttribute === 'function' ? String(node.getAttribute('data-testid') || '') : '';
      const role = typeof node.getAttribute === 'function' ? String(node.getAttribute('role') || '') : '';
      const tag = String(node.tagName || '').toUpperCase();
      const cls = node.classList;
      if (
        tag === 'ASIDE'
        || role === 'navigation'
        || role === 'complementary'
        || tid === 'sidebar'
        || tid === 'conversation-header'
        || cls?.contains?.('split-view-view')
        || cls?.contains?.('part')
        || cls?.contains?.('monaco-workbench')
        || cls?.contains?.('surface-composer')
      ) {
        return false;
      }
      if (typeof node.querySelector === 'function') {
        if (node.querySelector('.surface-composer, #composer-status-bar, [data-testid="composer"]')) {
          return false;
        }
        if (
          node.querySelector(
            '[data-testid="autoscroll-viewport"], [data-testid="chat-scroll-viewport"], [data-testid="messages-scroll"], [data-testid="chat-viewport"], [data-testid="message-list"], [data-testid="conversation-messages"], [data-testid="chat-messages"], [data-ag-chat-viewport="true"], .ag-chat-scroll-viewport, .chat-scroll-viewport, .conversation-scroll-viewport'
          )
        ) {
          return true;
        }
      }
      return false;
    }

    function observeLayoutNode(node) {
      if (!resizeObserver || !node || observedLayoutNodes.has(node) || observedLayoutNodes.size >= 56) return;
      if (node.nodeType !== 1) return;
      if (node.getAttribute?.('data-ag-composer-glow')) return;
      if (isMessageStreamViewportNode(node)) return;
      const tag = String(node.tagName || '').toUpperCase();
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'HEAD' || tag === 'CANVAS') return;
      try {
        resizeObserver.observe(node);
        observedLayoutNodes.add(node);
      } catch { }
    }

    function disconnectLayoutResizeObserver() {
      try { resizeObserver?.disconnect?.(); } catch { }
      observedLayoutNodes.clear();
      landmarksBound = false;
      resizeObserver = null;
    }

    function ensureLayoutResizeObserver() {
      if (disposed || resizeObserver) return resizeObserver;
      const ResizeObserverCtor = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
      if (typeof ResizeObserverCtor !== 'function') return null;
      resizeObserver = new ResizeObserverCtor(() => {
        if (disposed) return;
        if (!getConfig().enabled || isInstanceWindowHiddenOrMinimized() || detectStandalonePageActiveFast(doc)) return;
        if (!isVisibleOrActivating()) {
          instState.geometryDirty = true;
          return;
        }
        if (resizeSyncRafId !== null) {
          resizeSyncPending = true;
          return;
        }
        runCoalescedResizeSync();
        const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
        if (rafFn) {
          resizeSyncRafId = rafFn(() => {
            resizeSyncRafId = null;
            if (!resizeSyncPending) return;
            resizeSyncPending = false;
            runCoalescedResizeSync();
          });
        }
      });
      return resizeObserver;
    }

    function rebindLayoutResizeObservers() {
      if (disposed) return;
      if (!getConfig().enabled) {
        disconnectLayoutResizeObserver();
        return;
      }
      if (!isVisibleOrActivating()) {
        return;
      }
      if (!ensureLayoutResizeObserver()) return;
      observeLayoutNode(shell);

      let prevAnc = shell;
      let anc = shell.parentElement;
      for (let depth = 0; anc && depth < 16 && anc !== doc.body && anc !== doc.documentElement; depth += 1) {
        observeLayoutNode(anc);
        const kids = anc.children;
        if (kids && kids.length > 1 && kids.length <= 12) {
          for (let i = 0; i < kids.length; i += 1) {
            const sib = kids[i];
            if (sib && sib !== prevAnc && !isSiblingMessageStreamWrapper(sib)) {
              observeLayoutNode(sib);
            }
          }
        }
        prevAnc = anc;
        anc = anc.parentElement;
      }
      try {
        const landmarks = doc.querySelectorAll
          ? doc.querySelectorAll('[data-testid="sidebar"], [data-testid*="panel"], [data-testid*="fork" i], [data-testid="conversation-header"], [class*="@container/titlebar"], aside, [role="navigation"], [role="complementary"], .monaco-workbench, .monaco-workbench .part, .split-view-view')
          : (doc.querySelector ? [doc.querySelector('[data-testid="sidebar"], aside, [role="navigation"]')].filter(Boolean) : []);
        for (let i = 0; i < landmarks.length && i < 24; i += 1) {
          observeLayoutNode(landmarks[i]);
        }
        landmarksBound = true;
      } catch { }
    }

    function runCoalescedResizeSync() {
      if (disposed) return;
      if (!getConfig().enabled || isInstanceWindowHiddenOrMinimized() || detectStandalonePageActiveFast(doc)) return;
      instState.geometryDirty = true;
      if (!isVisibleOrActivating()) {
        return;
      }
      rebindEditorObserver();
      rebindLayoutResizeObservers();
      syncLayoutPositionFast();
      if (typeof onLayoutPulse === 'function') {
        onLayoutPulse('resize_observer');
      } else {
        onWake('resize_observer');
      }
    }

    rebindEditorObserver();
    syncGeometry(true);
    refreshDomInputState(false);
    rebindLayoutResizeObservers();

    return {
      shell,
      syncGeometry,
      syncLayoutPositionFast,
      isVisibleOrActivating,
      rebindLayoutResizeObservers,
      syncThemeAttr,
      markDirtyAndSync,
      refreshDomInputState,
      rebindEditorObserver,
      needsTick,
      isTypingOrSendActive,
      isActiveBurstOrTransition,
      cancelIdleReclaimTimer,
      stepAndRender,
      forceStopAndHide,
      pauseForIdleSleep,
      triggerSendBurst,
      simulateContextLost: () => onContextLost({ preventDefault() { } }),
      simulateContextRestored: () => onContextRestored(),
      getEngine: () => engine,
      getCanvas: () => canvas,
      getFallbackEl: () => fallbackEl,
      getDebugState: () => ({
        engine,
        contextLost: instState.contextLost,
        visibility: Math.round(instState.visibility * 10000) / 10000,
        phase: Math.round(instState.phase * 10000) / 10000,
        typingPulse: Math.round(instState.typingPulse * 10000) / 10000,
        lastTypingInputAt: instState.lastTypingInputAt,
        pendingInputGeoCheck: instState.pendingInputGeoCheck,
        vramReclaimed: instState.vramReclaimed,
        idleReclaimTimerActive: idleReclaimTimerId !== null,
        isFocused: instState.isFocused,
        hasText: instState.hasText,
        sendActive: instState.sendActive,
        imeComposing: instState.imeComposing,
        drawCount: instState.drawCount,
        styleWriteCount: instState.styleWriteCount,
        resizeSyncPending: resizeSyncRafId !== null,
        rect: { ...instState.rect },
        dpr: instState.dpr,
        canvasWidth: canvas?.width || 0,
        canvasHeight: canvas?.height || 0,
        canvasDisplay: canvas?.style?.display || 'none',
        fallbackDisplay: fallbackEl?.style?.display || 'none',
        fallbackAnimState: fallbackEl?.getAttribute?.('data-anim-state') || 'paused',
        theme: canvas?.getAttribute?.('data-theme') || 'dark'
      }),
      dispose
    };
  }

  function createComposerGlowController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const getIsLightThemeFn = typeof options.getIsLightTheme === 'function' ? options.getIsLightTheme : () => false;
    const getExtraComposers = typeof options.getExtraComposers === 'function' ? options.getExtraComposers : null;
    const canvasContextFactory = typeof options.canvasContextFactory === 'function' ? options.canvasContextFactory : null;
    const watchDocumentMutations = options.watchDocumentMutations !== false;

    let disposed = false;
    let started = false;
    let config = normalizeComposerGlowConfig(options.initialConfig || COMPOSER_GLOW_DEFAULTS);
    let hostOverlayHidden = false;
    let chatViewHidden = false;
    let liteModeSuspended = Boolean(doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true');
    let hostSendKeyPref = null;
    let reducedMotionOverride = null;
    let reducedMotionMql = null;
    let reducedMotionActive = false;

    const instances = new Map();
    let rafId = null;
    let layoutPulseRafId = null;
    let layoutPulseUntilMs = 0;
    let rootResizeRafId = null;
    let throttleTimerId = null;
    let idleSleepTimerId = null;
    let blurCheckTimerId = null;
    let thinkingIdleTimerId = null;
    let thinkingActive = false;
    const thinkingSourceKey = `composer-glow-${++composerGlowThinkingSourceSeq}`;
    let idleSleeping = false;
    let lastFrameMs = 0;
    let lastDrawMs = 0;
    let lastRawRafMs = 0;
    let lastActiveMs = 0;
    let lastUserInteractionMs = 0;
    let lastPointerWakeMs = 0;
    let highRefreshDetected = false;
    let docObserver = null;
    let rootResizeObserver = null;
    let syncTargetsScheduled = false;
    let globalListenersAttached = false;
    const COMPOSER_GLOW_ACTIVE_INTERVAL_MS = COMPOSER_GLOW_MIN_FRAME_INTERVAL_MS;
    const COMPOSER_GLOW_STEADY_INTERVAL_MS = 50;
    const COMPOSER_GLOW_IDLE_INTERVAL_MS = 84;
    const COMPOSER_GLOW_DEEP_SLEEP_MS = 30000;
    const IDLE_SLEEP_ATTR = 'data-ag-idle-sleep';
    const getNowMs = () => (typeof win?.performance?.now === 'function' ? win.performance.now() : (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    const clearThinkingIdleTimer = () => {
      if (thinkingIdleTimerId !== null) {
        try {
          (win?.clearTimeout || clearTimeout)(thinkingIdleTimerId);
        } catch { }
        thinkingIdleTimerId = null;
      }
    };
    const setThinkingActive = (nextActive) => {
      const next = Boolean(nextActive);
      if (disposed) {
        clearThinkingIdleTimer();
        thinkingActive = false;
        syncDocThinkingActiveSource(doc, thinkingSourceKey, false);
        return false;
      }
      if (next) {
        thinkingActive = true;
        syncDocThinkingActiveSource(doc, thinkingSourceKey, true);
        clearThinkingIdleTimer();
        const setTimeoutFn = win?.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
        if (typeof setTimeoutFn === 'function') {
          thinkingIdleTimerId = setTimeoutFn(() => {
            thinkingIdleTimerId = null;
            if (disposed) return;
            thinkingActive = false;
            syncDocThinkingActiveSource(doc, thinkingSourceKey, false);
          }, COMPOSER_GLOW_THINKING_IDLE_TIMEOUT_MS);
        }
        return true;
      }
      clearThinkingIdleTimer();
      thinkingActive = false;
      syncDocThinkingActiveSource(doc, thinkingSourceKey, false);
      return false;
    };
    const updateHostSignal = (signal) => {
      if (disposed) return false;
      return setThinkingActive(isThinkingSignalActive(signal));
    };
    const syncDomThinkingSignal = () => {
      if (disposed || !doc) return;
      if (detectDomThinkingActiveNoLayout(doc)) {
        setThinkingActive(true);
      } else if (thinkingActive && !doc.documentElement?.classList?.contains?.('ag-dynbg-thinking')) {
        if (!doc.querySelector?.('[data-ag-stream-state="thinking"], [data-ag-stream-state="streaming"], [data-ag-stream-state="generating"]')) {
          return;
        }
      }
    };
    const syncIdleSleepAttr = (sleeping) => {
      try {
        const rootEl = doc?.documentElement;
        if (!rootEl || typeof rootEl.setAttribute !== 'function') return;
        const nextVal = sleeping ? 'true' : 'false';
        if (rootEl.getAttribute?.(IDLE_SLEEP_ATTR) !== nextVal) {
          rootEl.setAttribute(IDLE_SLEEP_ATTR, nextVal);
        }
      } catch { }
    };
    const clearBlurCheckTimer = () => {
      if (blurCheckTimerId !== null) {
        try {
          (win?.clearTimeout || clearTimeout)(blurCheckTimerId);
        } catch { }
        blurCheckTimerId = null;
      }
    };
    const clearIdleSleepTimer = () => {
      if (idleSleepTimerId !== null) {
        try {
          (win?.clearTimeout || clearTimeout)(idleSleepTimerId);
        } catch { }
        idleSleepTimerId = null;
      }
    };
    const enterIdleSleep = () => {
      clearIdleSleepTimer();
      clearBlurCheckTimer();
      idleSleeping = true;
      syncIdleSleepAttr(true);
      cancelLoop();
      for (const inst of instances.values()) {
        inst.pauseForIdleSleep?.();
      }
    };
    const scheduleIdleSleepTimer = (delayMs = COMPOSER_GLOW_DEEP_SLEEP_MS) => {
      clearIdleSleepTimer();
      if (disposed || !config.enabled || isDocumentHidden()) return;
      const setTimeoutFn = win?.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
      if (typeof setTimeoutFn !== 'function') return;
      const scheduledAt = getNowMs();
      const waitMs = Math.max(50, Math.round(Number(delayMs) || COMPOSER_GLOW_DEEP_SLEEP_MS));
      idleSleepTimerId = setTimeoutFn(() => {
        idleSleepTimerId = null;
        if (disposed) return;
        if (isDocumentHidden()) {
          enterIdleSleep();
          return;
        }
        const nowTs = getNowMs();
        if (anyInstanceActiveBurst()) {
          lastUserInteractionMs = nowTs;
          lastActiveMs = nowTs;
          if (nowTs > scheduledAt) scheduleIdleSleepTimer(COMPOSER_GLOW_DEEP_SLEEP_MS);
          return;
        }
        const elapsed = nowTs - lastUserInteractionMs;
        if (elapsed < COMPOSER_GLOW_DEEP_SLEEP_MS - 50) {
          if (nowTs > scheduledAt) {
            scheduleIdleSleepTimer(COMPOSER_GLOW_DEEP_SLEEP_MS - elapsed);
          }
          return;
        }
        enterIdleSleep();
      }, waitMs);
    };
    const touchUserInteraction = (tsNow = null) => {
      const ts = Number.isFinite(tsNow) ? tsNow : getNowMs();
      lastUserInteractionMs = ts;
      lastActiveMs = ts;
      idleSleeping = false;
      syncIdleSleepAttr(false);
      if (config.enabled) {
        scheduleIdleSleepTimer(COMPOSER_GLOW_DEEP_SLEEP_MS);
      }
    };
    const hasNativeSetTimeout = (() => {
      try {
        const fn = win?.setTimeout;
        return typeof fn === 'function' && /\[native code\]/.test(Function.prototype.toString.call(fn));
      } catch {
        return false;
      }
    })();
    function useSteadyThrottleTimer() {
      return Boolean(highRefreshDetected || hasNativeSetTimeout);
    }

    const metrics = {
      rafCallbackCount: 0,
      drawCount: 0,
      skippedFramesCount: 0,
      wakeCount: 0,
      lastWakeReason: '',
      frameIntervalsMs: [],
      startedAtMs: Date.now()
    };

    function isDocumentHidden() {
      try {
        if (doc?.hidden === true || doc?.visibilityState === 'hidden') return true;
        if (win) {
          const sx = Number(win.screenX);
          const sy = Number(win.screenY);
          if ((Number.isFinite(sx) && sx <= -30000) || (Number.isFinite(sy) && sy <= -30000)) return true;
          const sl = Number(win.screenLeft);
          const st = Number(win.screenTop);
          if ((Number.isFinite(sl) && sl <= -30000) || (Number.isFinite(st) && st <= -30000)) return true;
        }
        return false;
      } catch {
        return false;
      }
    }

    function getReducedMotion() {
      if (typeof reducedMotionOverride === 'boolean') return reducedMotionOverride;
      return Boolean(reducedMotionActive);
    }

    function isLiteModeSuspended() {
      if (liteModeSuspended) return true;
      try {
        return doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true';
      } catch {
        return false;
      }
    }

    function isEffectivelyEnabled() {
      return Boolean(config.enabled && !isLiteModeSuspended());
    }

    function isStandalonePageBlocking() {
      return detectStandalonePageActiveNoLayout(doc);
    }

    function isHostOverlayBlocking() {
      if (isLiteModeSuspended() || chatViewHidden || isStandalonePageBlocking()) return true;
      return Boolean(hostOverlayHidden && !(config.enabled && config.trigger === 'always'));
    }

    function cancelLayoutPulse() {
      layoutPulseUntilMs = 0;
      if (layoutPulseRafId !== null) {
        try {
          (win?.cancelAnimationFrame || cancelAnimationFrame)(layoutPulseRafId);
        } catch { }
        layoutPulseRafId = null;
      }
    }

    function cancelLoop() {
      cancelLayoutPulse();
      if (rootResizeRafId !== null) {
        try {
          (win?.cancelAnimationFrame || cancelAnimationFrame)(rootResizeRafId);
        } catch { }
        rootResizeRafId = null;
      }
      if (throttleTimerId !== null) {
        try {
          (win?.clearTimeout || clearTimeout)(throttleTimerId);
        } catch { }
        throttleTimerId = null;
      }
      if (rafId !== null) {
        try {
          (win?.cancelAnimationFrame || cancelAnimationFrame)(rafId);
        } catch { }
        rafId = null;
      }
      lastFrameMs = 0;
      lastDrawMs = 0;
    }

    function anyInstanceNeedsTick() {
      if (disposed || !isEffectivelyEnabled() || isHostOverlayBlocking() || isDocumentHidden() || instances.size === 0) {
        return false;
      }
      for (const inst of instances.values()) {
        if (inst.needsTick()) return true;
      }
      return false;
    }

    function anyInstanceTypingOrSendActive(nowMs = null) {
      const ts = Number.isFinite(nowMs) ? nowMs : getNowMs();
      for (const inst of instances.values()) {
        if (typeof inst.isTypingOrSendActive === 'function' && inst.isTypingOrSendActive(ts)) return true;
      }
      return false;
    }

    function isThinkingQuietMode(nowMs = null) {
      const thinkingAttrActive = doc?.documentElement?.getAttribute?.(COMPOSER_GLOW_THINKING_ACTIVE_ATTR) === 'true';
      if (!thinkingAttrActive) return false;
      return !anyInstanceTypingOrSendActive(nowMs);
    }

    function anyInstanceActiveBurst() {
      for (const inst of instances.values()) {
        if (typeof inst.isActiveBurstOrTransition === 'function' && inst.isActiveBurstOrTransition()) return true;
      }
      return false;
    }

    function onAnimationFrame(nowMs) {
      rafId = null;
      if (disposed) return;
      metrics.rafCallbackCount += 1;

      if (!isEffectivelyEnabled() || isHostOverlayBlocking() || isDocumentHidden()) {
        cancelLoop();
        for (const inst of instances.values()) inst.forceStopAndHide();
        lastFrameMs = 0;
        lastDrawMs = 0;
        return;
      }

      const ts = Number.isFinite(nowMs) ? nowMs : getNowMs();
      if (lastRawRafMs > 0) {
        const rawDelta = ts - lastRawRafMs;
        if (rawDelta > 0 && rawDelta < 10) highRefreshDetected = true;
      }
      lastRawRafMs = ts;
      const isBurst = anyInstanceActiveBurst();
      const anyTypingOrSend = anyInstanceTypingOrSendActive(ts);
      const isThinkingQuiet = isThinkingQuietMode(ts);
      if (lastUserInteractionMs <= 0) lastUserInteractionMs = ts;
      if (isBurst || lastActiveMs <= 0) {
        lastActiveMs = ts;
        if (isBurst) lastUserInteractionMs = ts;
      }
      const isDeepIdle = !isBurst && (ts - lastActiveMs) >= 10000;
      const isDeepSleep = idleSleeping || (!isBurst && (ts - lastUserInteractionMs) >= COMPOSER_GLOW_DEEP_SLEEP_MS);
      const effectiveMinIntervalMs = isThinkingQuiet
        ? COMPOSER_GLOW_THINKING_QUIET_INTERVAL_MS
        : COMPOSER_GLOW_MIN_FRAME_INTERVAL_MS;
      const baseIntervalMs = anyTypingOrSend
        ? COMPOSER_GLOW_ACTIVE_INTERVAL_MS
        : (isThinkingQuiet
          ? (isDeepIdle ? COMPOSER_GLOW_IDLE_INTERVAL_MS : COMPOSER_GLOW_THINKING_QUIET_INTERVAL_MS)
          : (isBurst
            ? COMPOSER_GLOW_ACTIVE_INTERVAL_MS
            : (isDeepIdle ? COMPOSER_GLOW_IDLE_INTERVAL_MS : COMPOSER_GLOW_STEADY_INTERVAL_MS)));
      const targetIntervalMs = Math.max(effectiveMinIntervalMs, baseIntervalMs);
      if (lastDrawMs > 0 && (ts - lastDrawMs) >= 0 && (ts - lastDrawMs) < targetIntervalMs) {
        metrics.skippedFramesCount += 1;
        if (isDeepSleep) {
          enterIdleSleep();
        } else if (anyInstanceNeedsTick()) {
          const preferTimer = useSteadyThrottleTimer() && !anyTypingOrSend && (!isBurst || isThinkingQuiet);
          const remainMs = preferTimer ? Math.max(1, Math.round(targetIntervalMs - (ts - lastDrawMs)) + 2) : 0;
          scheduleNextFrame(remainMs);
        }
        return;
      }

      let dtSec = 0.033;
      if (lastFrameMs > 0) {
        const deltaMs = ts - lastFrameMs;
        if (deltaMs > 0 && deltaMs < 1000) {
          metrics.frameIntervalsMs.push(Math.round(deltaMs * 100) / 100);
          if (metrics.frameIntervalsMs.length > 180) metrics.frameIntervalsMs.shift();
        }
        dtSec = Math.min(0.15, Math.max(0.001, deltaMs / 1000));
      }
      lastFrameMs = ts;
      lastDrawMs = ts;

      for (const inst of instances.values()) {
        inst.stepAndRender(ts, dtSec);
      }

      const nextBurst = anyInstanceActiveBurst();
      const nextTypingOrSend = anyInstanceTypingOrSendActive(ts);
      const nextThinkingQuiet = isThinkingQuietMode(ts);
      const shouldSleepStatic = idleSleeping || (!nextBurst && (ts - lastUserInteractionMs) >= COMPOSER_GLOW_DEEP_SLEEP_MS);
      if (anyInstanceNeedsTick() && !shouldSleepStatic) {
        const nextIntervalMs = nextTypingOrSend
          ? COMPOSER_GLOW_ACTIVE_INTERVAL_MS
          : (nextThinkingQuiet
            ? (isDeepIdle ? COMPOSER_GLOW_IDLE_INTERVAL_MS : COMPOSER_GLOW_THINKING_QUIET_INTERVAL_MS)
            : (nextBurst
              ? COMPOSER_GLOW_ACTIVE_INTERVAL_MS
              : (isDeepIdle ? COMPOSER_GLOW_IDLE_INTERVAL_MS : COMPOSER_GLOW_STEADY_INTERVAL_MS)));
        const nextDelay = (!useSteadyThrottleTimer() || nextTypingOrSend || (nextBurst && !nextThinkingQuiet))
          ? 0
          : Math.max(COMPOSER_GLOW_MIN_FRAME_INTERVAL_MS, nextIntervalMs + 2);
        scheduleNextFrame(nextDelay);
      } else {
        if (shouldSleepStatic) {
          enterIdleSleep();
        } else {
          lastFrameMs = 0;
          lastDrawMs = 0;
        }
      }
    }

    function scheduleNextFrame(delayMs = 0) {
      if (disposed || rafId !== null || throttleTimerId !== null) return;
      const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (!rafFn) return;
      const setTimeoutFn = win?.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
      if (delayMs > 4 && typeof setTimeoutFn === 'function') {
        throttleTimerId = setTimeoutFn(() => {
          throttleTimerId = null;
          if (disposed || rafId !== null || !anyInstanceNeedsTick()) return;
          rafId = rafFn(onAnimationFrame);
        }, delayMs);
        return;
      }
      rafId = rafFn(onAnimationFrame);
    }

    function wake(reason = 'wake') {
      if (disposed) return;
      metrics.wakeCount += 1;
      metrics.lastWakeReason = String(reason || '');
      if (isDocumentHidden()) {
        enterIdleSleep();
        for (const inst of instances.values()) inst.forceStopAndHide();
        return;
      }
      if (reason !== 'sync_targets') {
        touchUserInteraction();
      }
      if (!isEffectivelyEnabled() || isHostOverlayBlocking()) {
        cancelLoop();
        for (const inst of instances.values()) inst.forceStopAndHide();
        return;
      }
      for (const inst of instances.values()) {
        if (typeof inst.isVisibleOrActivating === 'function' && inst.isVisibleOrActivating()) {
          inst.cancelIdleReclaimTimer?.();
        }
      }
      if (!idleSleeping && anyInstanceNeedsTick()) {
        if (throttleTimerId !== null && anyInstanceTypingOrSendActive(getNowMs())) {
          try {
            (win?.clearTimeout || clearTimeout)(throttleTimerId);
          } catch { }
          throttleTimerId = null;
        }
        scheduleNextFrame();
      }
    }

    function anyInstanceVisibleForLayoutFollow() {
      if (disposed || !isEffectivelyEnabled() || isHostOverlayBlocking() || isDocumentHidden() || instances.size === 0) {
        return false;
      }
      for (const inst of instances.values()) {
        if (typeof inst.isVisibleOrActivating === 'function' && inst.isVisibleOrActivating()) return true;
      }
      return false;
    }

    function onLayoutPulseFrame(nowMs) {
      layoutPulseRafId = null;
      if (disposed || !anyInstanceVisibleForLayoutFollow()) {
        layoutPulseUntilMs = 0;
        return;
      }
      const ts = Number.isFinite(nowMs) ? nowMs : getNowMs();
      let anyMoved = false;
      for (const inst of instances.values()) {
        if (inst.syncLayoutPositionFast(ts)) {
          anyMoved = true;
        }
      }
      if (anyMoved && (getReducedMotion() || idleSleeping)) {
        wake('layout_pulse_moved');
      }
      if (ts < layoutPulseUntilMs && anyInstanceVisibleForLayoutFollow()) {
        const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
        if (rafFn) {
          layoutPulseRafId = rafFn(onLayoutPulseFrame);
        } else {
          layoutPulseUntilMs = 0;
        }
      } else {
        layoutPulseUntilMs = 0;
      }
    }

    function startLayoutFollowPulse(reason = 'layout_pulse') {
      if (disposed || !anyInstanceVisibleForLayoutFollow()) return;
      const now = getNowMs();
      for (const inst of instances.values()) {
        inst.syncLayoutPositionFast(now);
      }
      layoutPulseUntilMs = Math.max(layoutPulseUntilMs, now + COMPOSER_GLOW_LAYOUT_PULSE_MS);
      if (idleSleeping || rafId === null) {
        wake(reason);
      }
      if (layoutPulseRafId === null) {
        const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
        if (rafFn) {
          layoutPulseRafId = rafFn(onLayoutPulseFrame);
        }
      }
    }

    function isTargetInsideAnyComposerShell(target) {
      if (!target || instances.size === 0) return false;
      for (const shell of instances.keys()) {
        if (target === shell || (typeof shell.contains === 'function' && shell.contains(target))) {
          return true;
        }
      }
      return false;
    }

    function onWorkspaceTransitionStart(e) {
      if (disposed || !anyInstanceVisibleForLayoutFollow()) return;
      const target = e?.target;
      if (!target || target?.getAttribute?.('data-ag-composer-glow')) return;
      if (isTargetInsideAnyComposerShell(target)) return;
      const prop = typeof e?.propertyName === 'string' ? e.propertyName.trim() : '';
      if (prop && !/^(?:width|min-width|max-width|height|min-height|max-height|flex|flex-basis|grid-template-columns|grid-template-rows|transform|translate|left|right|top|bottom|inset|margin|margin-left|margin-right|padding)$/i.test(prop)) {
        return;
      }
      startLayoutFollowPulse('workspace_transition');
    }

    function onUserActivityWake(e) {
      if (!isEffectivelyEnabled()) return;
      if (disposed || isDocumentHidden()) return;
      const evType = String(e?.type || '');
      if (evType === 'keydown' && e?.repeat) return;
      touchUserInteraction();
      if (isHostOverlayBlocking()) return;
      if (rafId === null && throttleTimerId === null && anyInstanceNeedsTick()) {
        scheduleNextFrame();
      }
      if (evType === 'pointerdown' || evType === 'click') {
        const target = e?.target;
        if (!target?.getAttribute?.('data-ag-composer-glow') && !isTargetInsideAnyComposerShell(target)) {
          startLayoutFollowPulse('workspace_pointer');
        }
      } else if (evType === 'keydown' && (e?.ctrlKey || e?.metaKey || e?.altKey)) {
        startLayoutFollowPulse('workspace_shortcut');
      }
    }

    function onPointerActivityWake() {
      if (!isEffectivelyEnabled()) return;
      if (disposed || isDocumentHidden()) return;
      const now = getNowMs();
      if (!idleSleeping && (now - lastPointerWakeMs) < 500) return;
      lastPointerWakeMs = now;
      touchUserInteraction(now);
      if (isHostOverlayBlocking()) return;
      if (rafId === null && throttleTimerId === null && anyInstanceNeedsTick()) {
        scheduleNextFrame();
      }
    }

    function disposeAllInstancesForSuspend() {
      clearIdleSleepTimer();
      clearBlurCheckTimer();
      clearThinkingIdleTimer();
      cancelLoop();
      for (const inst of instances.values()) {
        try { inst.dispose(); } catch { }
      }
      instances.clear();
      try {
        doc?.querySelectorAll?.('[data-ag-composer-glow]')?.forEach?.((node) => {
          try {
            if (node.tagName === 'CANVAS') {
              node.width = 0;
              node.height = 0;
            }
            node.remove?.();
          } catch { }
        });
      } catch { }
    }

    function syncTargets() {
      syncTargetsScheduled = false;
      if (disposed || !doc) return 0;

      if (isLiteModeSuspended()) {
        disposeAllInstancesForSuspend();
        detachGlobalListeners();
        disconnectRuntimeObservers();
        removeGlobalGlowStyles(doc);
        return 0;
      }

      if (!config.enabled && instances.size === 0) {
        return 0;
      }

      const domSendPref = detectSendKeyFromNativeSettingsDom(doc);
      if (domSendPref) hostSendKeyPref = domSendPref;
      syncDomThinkingSignal();

      const blockedByOverlay = isHostOverlayBlocking();
      const foundShells = blockedByOverlay ? [] : discoverComposerShells(doc, win, { getExtraComposers });
      const foundSet = new Set(foundShells);

      for (const [shell, inst] of Array.from(instances.entries())) {
        if (!foundSet.has(shell) || shell.isConnected === false) {
          inst.dispose();
          instances.delete(shell);
        }
      }

      if (foundShells.length > 0 && config.enabled) {
        ensureGlobalGlowStyles(doc);
      }

      for (const shell of foundShells) {
        if (!instances.has(shell)) {
          const inst = createComposerGlowInstance(shell, {
            doc,
            win,
            getConfig: () => config,
            getIsLightTheme: () => Boolean(getIsLightThemeFn()),
            getReducedMotion,
            getHostSendKeyPref: () => hostSendKeyPref,
            getNowMs,
            isControllerBlocking: () => isHostOverlayBlocking() || isDocumentHidden(),
            onWake: wake,
            onLayoutPulse: startLayoutFollowPulse,
            onFrameDrawn: () => { metrics.drawCount += 1; },
            getCanvasContextFactory: () => canvasContextFactory
          });
          instances.set(shell, inst);
        } else {
          const existing = instances.get(shell);
          existing.rebindLayoutResizeObservers?.();
          existing.syncGeometry();
          existing.rebindEditorObserver();
          existing.refreshDomInputState(false);
        }
      }

      if (instances.size === 0 || !config.enabled || isHostOverlayBlocking() || isDocumentHidden()) {
        cancelLoop();
        for (const inst of instances.values()) inst.forceStopAndHide();
      } else {
        wake('sync_targets');
      }
      return instances.size;
    }

    function scheduleSyncTargets() {
      if (disposed || syncTargetsScheduled) return;
      syncTargetsScheduled = true;
      Promise.resolve().then(() => {
        if (!disposed) syncTargets();
      });
    }

    const CAPTURE_PASSIVE_SCROLL_OPTS = { capture: true, passive: true };

    function doesElementContainAnyComposerShell(el) {
      if (!el || instances.size === 0) return false;
      for (const shell of instances.keys()) {
        if (el === shell || (typeof el.contains === 'function' && el.contains(shell))) {
          return true;
        }
      }
      return false;
    }

    function onWindowResizeOrScroll(ev) {
      if (disposed || instances.size === 0 || !isEffectivelyEnabled() || isHostOverlayBlocking() || isDocumentHidden()) return;
      if (ev && ev.type === 'scroll') {
        const scrollTarget = ev.target;
        const isElementTarget = Boolean(
          scrollTarget
          && scrollTarget !== doc
          && scrollTarget !== win
          && (scrollTarget.nodeType === 1 || typeof scrollTarget.tagName === 'string')
        );
        if (isElementTarget && !doesElementContainAnyComposerShell(scrollTarget)) {
          return;
        }
      }
      let anyVisibleGeometryChanged = false;
      for (const inst of instances.values()) {
        if (!inst.isVisibleOrActivating()) {
          inst.syncGeometry(false);
          continue;
        }
        if (inst.syncGeometry(false)) {
          anyVisibleGeometryChanged = true;
        }
      }
      if (anyVisibleGeometryChanged) {
        startLayoutFollowPulse('viewport_change');
        wake('viewport_change');
      }
    }

    let wasDocumentHidden = isDocumentHidden();

    function onVisibilityChange() {
      if (disposed) return;
      const hiddenNow = isDocumentHidden();
      wasDocumentHidden = hiddenNow;
      if (hiddenNow) {
        enterIdleSleep();
        for (const inst of instances.values()) inst.forceStopAndHide();
      } else {
        touchUserInteraction();
        if (!config.enabled) {
          clearBlurCheckTimer();
          cancelLoop();
          return;
        }
        syncTargets();
        for (const inst of instances.values()) inst.markDirtyAndSync();
        wake('visibility_visible');
      }
    }

    function onWindowResizeVisibilityCheck() {
      if (disposed) return;
      const hiddenNow = isDocumentHidden();
      if (hiddenNow || hiddenNow !== wasDocumentHidden) {
        onVisibilityChange();
      }
    }

    function onNativeSettingsClickCapture(e) {
      if (disposed) return;
      const btn = e?.target?.closest?.('button, [role="radio"]');
      if (!btn || !btn.closest?.('.settings-modal-container, [role="dialog"]')) return;
      const txt = String(btn.textContent || '').trim();
      if (/^(?:Ctrl\+Enter|Cmd\+Enter|⌘\+Enter)$/i.test(txt)) {
        hostSendKeyPref = 'ctrl-enter';
      } else if (/^(?:Enter|Return)$/i.test(txt)) {
        hostSendKeyPref = 'enter';
      }
    }

    function onReducedMotionChange(ev) {
      reducedMotionActive = Boolean(ev?.matches);
      if (disposed || !config.enabled) return;
      for (const inst of instances.values()) {
        inst.markDirtyAndSync();
      }
      wake('reduced_motion_change');
    }

    function onWinBlurHiddenCheck() {
      onVisibilityChange();
      clearBlurCheckTimer();
      if (disposed || !config.enabled || isDocumentHidden()) return;
      const setTimeoutFn = win?.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
      if (typeof setTimeoutFn === 'function') {
        blurCheckTimerId = setTimeoutFn(() => {
          blurCheckTimerId = null;
          onVisibilityChange();
        }, 80);
      }
    }

    function attachGlobalListeners() {
      if (disposed || !started || globalListenersAttached || !doc || !win) return;
      globalListenersAttached = true;
      win.addEventListener?.('resize', onWindowResizeOrScroll, { passive: true });
      win.addEventListener?.('resize', onWindowResizeVisibilityCheck, { passive: true });
      win.addEventListener?.('focus', onVisibilityChange);
      win.addEventListener?.('blur', onWinBlurHiddenCheck);
      win.addEventListener?.('scroll', onWindowResizeOrScroll, CAPTURE_PASSIVE_SCROLL_OPTS);
      doc.addEventListener?.('visibilitychange', onVisibilityChange);
      doc.addEventListener?.('click', onNativeSettingsClickCapture, true);
      doc.addEventListener?.('click', onUserActivityWake, true);
      doc.addEventListener?.('keydown', onUserActivityWake, true);
      doc.addEventListener?.('pointerdown', onUserActivityWake, true);
      doc.addEventListener?.('focusin', onUserActivityWake, true);
      doc.addEventListener?.('pointermove', onPointerActivityWake, { passive: true });
      doc.addEventListener?.('transitionrun', onWorkspaceTransitionStart, true);
      doc.addEventListener?.('transitionstart', onWorkspaceTransitionStart, true);
    }

    function detachGlobalListeners() {
      if (!globalListenersAttached) return;
      globalListenersAttached = false;
      try {
        win?.removeEventListener?.('resize', onWindowResizeOrScroll);
        win?.removeEventListener?.('resize', onWindowResizeVisibilityCheck);
        win?.removeEventListener?.('focus', onVisibilityChange);
        win?.removeEventListener?.('blur', onWinBlurHiddenCheck);
        win?.removeEventListener?.('scroll', onWindowResizeOrScroll, CAPTURE_PASSIVE_SCROLL_OPTS);
        doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
        doc?.removeEventListener?.('click', onNativeSettingsClickCapture, true);
        doc?.removeEventListener?.('click', onUserActivityWake, true);
        doc?.removeEventListener?.('keydown', onUserActivityWake, true);
        doc?.removeEventListener?.('pointerdown', onUserActivityWake, true);
        doc?.removeEventListener?.('focusin', onUserActivityWake, true);
        doc?.removeEventListener?.('pointermove', onPointerActivityWake);
        doc?.removeEventListener?.('transitionrun', onWorkspaceTransitionStart, true);
        doc?.removeEventListener?.('transitionstart', onWorkspaceTransitionStart, true);
      } catch { }
    }

    function disconnectRuntimeObservers() {
      try { docObserver?.disconnect?.(); } catch { }
      try { rootResizeObserver?.disconnect?.(); } catch { }
      docObserver = null;
      rootResizeObserver = null;
    }

    let attachRuntimeObservers = null;

    function setLiteModeSuspended(suspended) {
      const next = Boolean(suspended);
      const changed = next !== liteModeSuspended;
      liteModeSuspended = next;
      if (disposed) return liteModeSuspended;
      if (next) {
        disposeAllInstancesForSuspend();
        detachGlobalListeners();
        disconnectRuntimeObservers();
        removeGlobalGlowStyles(doc);
        return true;
      }
      if (changed && started && config.enabled) {
        ensureGlobalGlowStyles(doc);
        attachGlobalListeners();
        if (typeof attachRuntimeObservers === 'function') {
          attachRuntimeObservers();
        }
        syncTargets();
        if (!isDocumentHidden()) {
          touchUserInteraction();
        }
        for (const inst of instances.values()) inst.markDirtyAndSync();
        wake('lite_mode_restored');
      }
      return false;
    }

    function setConfig(nextRaw) {
      config = normalizeComposerGlowConfig(nextRaw);
      if (isLiteModeSuspended()) {
        disposeAllInstancesForSuspend();
        detachGlobalListeners();
        disconnectRuntimeObservers();
        removeGlobalGlowStyles(doc);
        return { ...config, weights: { ...config.weights } };
      }
      if (!config.enabled) {
        clearIdleSleepTimer();
        clearBlurCheckTimer();
        cancelLoop();
        detachGlobalListeners();
        disconnectRuntimeObservers();
        for (const inst of instances.values()) {
          inst.forceStopAndHide();
          inst.rebindEditorObserver();
          inst.rebindLayoutResizeObservers?.();
        }
      } else if (isHostOverlayBlocking()) {
        clearIdleSleepTimer();
        clearBlurCheckTimer();
        cancelLoop();
        if (started) {
          attachGlobalListeners();
          if (typeof attachRuntimeObservers === 'function') {
            attachRuntimeObservers();
          }
        }
        for (const inst of instances.values()) {
          inst.forceStopAndHide();
          inst.rebindEditorObserver();
        }
      } else {
        ensureGlobalGlowStyles(doc);
        if (started) {
          attachGlobalListeners();
          if (typeof attachRuntimeObservers === 'function') {
            attachRuntimeObservers();
          }
        }
        if (instances.size === 0) {
          syncTargets();
        }
        if (!isDocumentHidden()) {
          touchUserInteraction();
        }
        for (const inst of instances.values()) inst.markDirtyAndSync();
        wake('config_update');
      }
      return { ...config, weights: { ...config.weights } };
    }

    function setHostOverlayHidden(hidden) {
      const next = Boolean(hidden);
      if (next === hostOverlayHidden) return;
      hostOverlayHidden = next;
      if (isHostOverlayBlocking()) {
        cancelLoop();
        for (const inst of instances.values()) inst.forceStopAndHide();
      } else {
        syncTargets();
        for (const inst of instances.values()) inst.markDirtyAndSync();
        wake(hostOverlayHidden ? 'overlay_always_on' : 'overlay_restored');
      }
    }

    function setChatViewHidden(hidden) {
      const next = Boolean(hidden);
      if (next === chatViewHidden) return;
      chatViewHidden = next;
      if (isHostOverlayBlocking()) {
        cancelLoop();
        for (const inst of instances.values()) inst.forceStopAndHide();
      } else {
        syncTargets();
        for (const inst of instances.values()) inst.markDirtyAndSync();
        wake('chat_view_restored');
      }
    }

    function notifyThemeChange() {
      if (disposed) return;
      for (const inst of instances.values()) {
        inst.markDirtyAndSync();
      }
      wake('theme_change');
    }

    const enforceWindowSingleton = options.singleton === true
      || (options.singleton !== false && options.watchDocumentMutations !== false);
    let apiRef = null;

    function start() {
      if (disposed || started || !doc || !win) return;
      if (enforceWindowSingleton) {
        try {
          const prevCtrl = win.__agComposerGlowActiveCtrl;
          if (prevCtrl && prevCtrl !== apiRef && typeof prevCtrl.dispose === 'function') {
            prevCtrl.dispose();
          }
          const orphans = doc.querySelectorAll?.('[data-ag-composer-glow]');
          if (orphans && typeof orphans.forEach === 'function') {
            orphans.forEach((node) => node?.remove?.());
          } else if (orphans && orphans.length) {
            for (let i = 0; i < orphans.length; i += 1) orphans[i]?.remove?.();
          }
        } catch { }
      }
      started = true;
      if (enforceWindowSingleton) {
        try { win.__agComposerGlowActiveCtrl = apiRef; } catch { }
      }
      liteModeSuspended = Boolean(doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true');
      if (isEffectivelyEnabled()) ensureGlobalGlowStyles(doc);

      if (typeof win.matchMedia === 'function') {
        try {
          reducedMotionMql = win.matchMedia('(prefers-reduced-motion: reduce)');
          reducedMotionActive = Boolean(reducedMotionMql?.matches);
          if (typeof reducedMotionMql?.addEventListener === 'function') {
            reducedMotionMql.addEventListener('change', onReducedMotionChange);
          } else if (typeof reducedMotionMql?.addListener === 'function') {
            reducedMotionMql.addListener(onReducedMotionChange);
          }
        } catch { }
      }

      const CG_PLUGIN_OWN_ROOT_IDS = new Set([
        'ag-context-meter',
        'context-meter-root',
        'ag-meter-root',
        'ag-context-meter-panel',
        'ag-community-lounge-page',
        'ag-context-insights-page',
        'ag-profile-home-page',
        'ag-compact-right-pane-root',
        'ag-sidebar-account-host',
        'ag-sidebar-account-popover-host',
        'ag-sidebar-quota-portal-host',
        'ag-context-meter-radial-host',
        'ag-context-meter-csb-float-host',
        'ag-context-meter-modal-host',
        'ag-ns-root'
      ]);

      function isPluginOwnedMutationNode(node) {
        if (!node) return false;
        let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
        let guard = 0;
        while (cur && guard < 18) {
          if (cur.nodeType === 1) {
            const id = cur.id;
            if (id && (CG_PLUGIN_OWN_ROOT_IDS.has(id) || id.startsWith('ag-cm-host-') || id.startsWith('ag-sidebar-account-') || id.startsWith('ag-sidebar-quota-'))) {
              return true;
            }
            if (typeof cur.getAttribute === 'function') {
              if (cur.getAttribute('data-ag-composer-glow') !== null) return true;
              if (cur.getAttribute('data-ag-meter-ui') === 'true') return true;
              if (cur.getAttribute('data-ag-plugin-i18n') === 'true') return true;
              if (cur.getAttribute('data-ag-ws-owned') === 'true') return true;
              if (cur.getAttribute('data-ag-code-collapse-bar') === 'true') return true;
              if (cur.getAttribute('data-ag-media-gallery') !== null) return true;
              if (cur.getAttribute('data-ag-media-lightbox') !== null) return true;
              if (cur.getAttribute('data-ag-typing-fx') !== null) return true;
              if (cur.getAttribute('data-ag-dynbg') !== null) return true;
            }
          }
          cur = cur.parentElement || cur.parentNode;
          guard += 1;
        }
        return false;
      }

      function allCachedShellsConnected() {
        if (instances.size === 0) return false;
        for (const sh of instances.keys()) {
          if (!sh || sh.isConnected === false) return false;
        }
        return true;
      }

      function getMessageBranchKind(node) {
        if (!node) return null;
        let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
        let guard = 0;
        while (cur && guard < 48) {
          if (cur.nodeType === 1) {
            if (
              instances.has(cur)
              || cur.id === 'composer-status-bar'
              || cur.classList?.contains?.('surface-composer')
              || cur.classList?.contains?.('ag-csb-pane-clone')
            ) {
              return 'composer';
            }
            const tid = typeof cur.getAttribute === 'function' ? cur.getAttribute('data-testid') : null;
            if (tid === 'composer') {
              return 'composer';
            }
            if (
              tid === 'agent-response'
              || tid === 'assistant-message'
              || tid === 'user-message'
              || tid === 'user-input-step'
              || tid === 'autoscroll-viewport'
              || tid === 'chat-scroll-viewport'
              || tid === 'messages-scroll'
              || tid === 'chat-viewport'
              || tid === 'message-list'
              || tid === 'conversation-messages'
              || tid === 'chat-messages'
            ) {
              return 'stream';
            }
            if (
              typeof cur.hasAttribute === 'function'
              && (cur.hasAttribute('data-markdown-root') || cur.hasAttribute('data-turn-index') || cur.hasAttribute('data-bubble-side'))
            ) {
              return 'stream';
            }
            if (
              cur.classList?.contains?.('markdown-body')
              || cur.classList?.contains?.('prose')
              || cur.classList?.contains?.('ag-chat-scroll-viewport')
              || cur.classList?.contains?.('chat-scroll-viewport')
              || cur.classList?.contains?.('conversation-scroll-viewport')
            ) {
              return 'stream';
            }
            if (typeof cur.className === 'string' && cur.className.includes('prose') && /(?:^|\s)prose(?:-[^\s]+)?(?:\s|$)/.test(cur.className)) {
              return 'stream';
            }
            if (tid === 'conversation-view') {
              return 'conversation';
            }
          }
          cur = cur.parentElement || cur.parentNode;
          guard += 1;
        }
        return null;
      }

      function isIrrelevantMessageBranch(node) {
        const kind = getMessageBranchKind(node);
        return kind === 'stream' || kind === 'conversation';
      }

      function nodeMayContainComposer(node) {
        if (!node || node.nodeType !== 1) return false;
        if (isPluginOwnedMutationNode(node)) return false;
        if (node.id === 'composer-status-bar' || node.classList?.contains?.('surface-composer') || node.classList?.contains?.('ag-csb-pane-clone')) {
          return true;
        }
        const tag = node.tagName;
        if (tag === 'FORM' || tag === 'TEXTAREA') return true;
        if (typeof node.getAttribute === 'function' && (node.getAttribute('contenteditable') === 'true' || node.getAttribute('data-testid') === 'composer')) {
          return true;
        }
        const hasKids = (typeof node.childElementCount === 'number' ? node.childElementCount > 0 : (node.children && node.children.length > 0));
        if (hasKids && typeof node.querySelector === 'function') {
          return Boolean(node.querySelector('.surface-composer, #composer-status-bar, .ag-csb-pane-clone, [data-testid="composer"], [contenteditable="true"], textarea, form'));
        }
        return false;
      }

      attachRuntimeObservers = () => {
        if (disposed || !config.enabled) return;
        const RootResizeObserverCtor = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
        if (!rootResizeObserver && typeof RootResizeObserverCtor === 'function' && doc.documentElement) {
          rootResizeObserver = new RootResizeObserverCtor(() => {
            if (disposed || !config.enabled || isDocumentHidden() || isHostOverlayBlocking()) return;
            if (rootResizeRafId !== null) return;
            const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
            if (rafFn) {
              rootResizeRafId = rafFn(() => {
                rootResizeRafId = null;
                if (!disposed) onWindowResizeOrScroll();
              });
            } else {
              onWindowResizeOrScroll();
            }
          });
          try { rootResizeObserver.observe(doc.documentElement); } catch { }
        }
        if (!docObserver && watchDocumentMutations && typeof MutationObserver === 'function' && (doc.body || doc.documentElement)) {
          docObserver = new MutationObserver((mutations) => {
            if (disposed || !config.enabled || isDocumentHidden() || detectStandalonePageActiveFast(doc)) return;
            const shellsHealthy = allCachedShellsConnected();
            let externalLayoutMutated = false;
            for (const m of mutations || []) {
              const target = m?.target;
              if (!target || isPluginOwnedMutationNode(target)) continue;
              const added = Array.from(m?.addedNodes || []);
              const removed = Array.from(m?.removedNodes || []);
              const changed = added.length && removed.length ? added.concat(removed) : (added.length ? added : removed);
              if (changed.length > 0 && changed.every((n) => isPluginOwnedMutationNode(n))) continue;
              if (shellsHealthy) {
                const branchKind = getMessageBranchKind(target);
                if (branchKind === 'stream') {
                  continue;
                }
                if (branchKind === 'conversation' && !changed.some(nodeMayContainComposer)) {
                  continue;
                }
              }
              if (!isTargetInsideAnyComposerShell(target)) {
                externalLayoutMutated = true;
              }
              scheduleSyncTargets();
              if (externalLayoutMutated) {
                startLayoutFollowPulse('dom_layout_mutation');
              }
              return;
            }
          });
          try {
            docObserver.observe(doc.body || doc.documentElement, { childList: true, subtree: true });
          } catch { }
        }
      };

      if (isEffectivelyEnabled()) {
        attachGlobalListeners();
        attachRuntimeObservers();
        if (isDocumentHidden()) {
          enterIdleSleep();
        } else {
          touchUserInteraction();
        }
      } else {
        clearIdleSleepTimer();
        clearBlurCheckTimer();
      }

      syncTargets();
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      started = false;
      try {
        if (win && win.__agComposerGlowActiveCtrl === apiRef) {
          win.__agComposerGlowActiveCtrl = null;
        }
      } catch { }
      clearIdleSleepTimer();
      clearBlurCheckTimer();
      clearThinkingIdleTimer();
      thinkingActive = false;
      syncDocThinkingActiveSource(doc, thinkingSourceKey, false);
      idleSleeping = false;
      try { doc?.documentElement?.removeAttribute?.(IDLE_SLEEP_ATTR); } catch { }
      cancelLoop();

      for (const inst of instances.values()) {
        inst.dispose();
      }
      instances.clear();

      try { docObserver?.disconnect?.(); } catch { }
      try { rootResizeObserver?.disconnect?.(); } catch { }
      docObserver = null;
      rootResizeObserver = null;

      detachGlobalListeners();

      if (reducedMotionMql) {
        try {
          if (typeof reducedMotionMql.removeEventListener === 'function') {
            reducedMotionMql.removeEventListener('change', onReducedMotionChange);
          } else if (typeof reducedMotionMql.removeListener === 'function') {
            reducedMotionMql.removeListener(onReducedMotionChange);
          }
        } catch { }
        reducedMotionMql = null;
      }

      removeGlobalGlowStyles(doc);
    }

    function getMetrics() {
      const intervals = metrics.frameIntervalsMs.slice();
      const sorted = intervals.slice().sort((a, b) => a - b);
      const avgMs = intervals.length ? Math.round((intervals.reduce((a, b) => a + b, 0) / intervals.length) * 100) / 100 : 0;
      const p50Ms = sorted.length ? sorted[Math.floor(sorted.length * 0.5)] : 0;
      const p95Ms = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
      return {
        rafRunning: rafId !== null || throttleTimerId !== null || layoutPulseRafId !== null || rootResizeRafId !== null,
        layoutPulseActive: layoutPulseRafId !== null,
        rootResizeRafActive: rootResizeRafId !== null,
        idleTimerActive: idleSleepTimerId !== null,
        blurTimerActive: blurCheckTimerId !== null,
        globalListenersAttached: Boolean(globalListenersAttached),
        idleSleeping: Boolean(idleSleeping),
        thinkingActive: Boolean(thinkingActive),
        thinkingQuietActive: isThinkingQuietMode(getNowMs()),
        standalonePageActive: isStandalonePageBlocking(),
        maxDpr: COMPOSER_GLOW_MAX_DPR,
        idleReclaimMs: COMPOSER_GLOW_IDLE_RECLAIM_MS,
        minFrameIntervalMs: COMPOSER_GLOW_MIN_FRAME_INTERVAL_MS,
        thinkingQuietIntervalMs: COMPOSER_GLOW_THINKING_QUIET_INTERVAL_MS,
        effectiveMinFrameIntervalMs: isThinkingQuietMode(getNowMs()) ? COMPOSER_GLOW_THINKING_QUIET_INTERVAL_MS : COMPOSER_GLOW_MIN_FRAME_INTERVAL_MS,
        skippedFramesCount: metrics.skippedFramesCount,
        rafCallbackCount: metrics.rafCallbackCount,
        drawCount: metrics.drawCount,
        wakeCount: metrics.wakeCount,
        lastWakeReason: metrics.lastWakeReason,
        avgFrameIntervalMs: avgMs,
        p50FrameIntervalMs: p50Ms,
        p95FrameIntervalMs: p95Ms,
        sampleCount: intervals.length,
        activeInstanceCount: instances.size,
        hostOverlayHidden,
        liteModeSuspended: isLiteModeSuspended(),
        documentHidden: isDocumentHidden(),
        reducedMotion: getReducedMotion(),
        hostSendKeyMode: hostSendKeyPref || 'auto-enter',
        config: { ...config, weights: { ...config.weights } },
        instances: Array.from(instances.values()).map((inst) => inst.getDebugState())
      };
    }

    function resetMetrics() {
      metrics.rafCallbackCount = 0;
      metrics.drawCount = 0;
      metrics.skippedFramesCount = 0;
      metrics.wakeCount = 0;
      metrics.frameIntervalsMs = [];
      metrics.startedAtMs = Date.now();
    }

    apiRef = {
      start,
      dispose,
      syncTargets,
      setConfig,
      getConfig: () => ({ ...config, weights: { ...config.weights } }),
      setHostOverlayHidden,
      setChatViewHidden,
      setLiteModeSuspended,
      setThinkingActive,
      updateHostSignal,
      notifyThemeChange,
      wake,
      getMetrics,
      resetMetrics,
      setHostSendKeyModeForTest: (mode) => {
        hostSendKeyPref = (mode === 'ctrl-enter' || mode === 'enter') ? mode : null;
      },
      setReducedMotionForTest: (val) => {
        reducedMotionOverride = typeof val === 'boolean' ? val : null;
        for (const inst of instances.values()) inst.markDirtyAndSync();
        wake('reduced_motion_test');
      },
      simulateContextLostForTest: () => {
        for (const inst of instances.values()) inst.simulateContextLost();
      },
      simulateContextRestoredForTest: () => {
        for (const inst of instances.values()) inst.simulateContextRestored();
      },
      triggerSendBurstForTest: () => {
        let triggered = false;
        for (const inst of instances.values()) {
          if (inst.triggerSendBurst()) triggered = true;
        }
        return triggered;
      },
      getInstanceCount: () => instances.size,
      getInstancesForTest: () => Array.from(instances.values())
    };
    return apiRef;
  }

  function createComposerGlowPreview(stageEl, shellEl, options = {}) {
    const doc = options.document || stageEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const win = options.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const padCss = Number.isFinite(Number(options.padCss)) ? Number(options.padCss) : 52;
    const edgeFadeCss = Number.isFinite(Number(options.edgeFadeCss)) ? Number(options.edgeFadeCss) : 24;
    const canvasContextFactory = typeof options.canvasContextFactory === 'function' ? options.canvasContextFactory : null;

    let disposed = false;
    let active = false;
    let contextLost = false;
    let isLightTheme = Boolean(options.isLightTheme);
    let config = normalizeComposerGlowConfig(options.initialConfig || COMPOSER_GLOW_DEFAULTS);
    let engine = 'webgl';
    let gl = null;
    let glProgram = null;
    let glBuffer = null;
    let glVertShader = null;
    let glFragShader = null;
    let uniforms = null;
    let canvas = null;
    let fallbackEl = null;
    let fallbackRingEl = null;
    let fallbackHaloEl = null;
    let rafId = null;
    let resizeRafId = null;
    let lastFrameMs = 0;
    let lastDrawMs = 0;
    let resizeObserver = null;
    let reducedMotionMql = null;
    let reducedMotionActive = false;

    const pState = {
      phase: 0.36,
      visibility: 0,
      sendActive: false,
      sendStartMs: 0,
      sendStartPhase: 0,
      width: 0,
      height: 0,
      left: 0,
      top: 0,
      radius: 18,
      dpr: 1,
      lastIntWidth: NaN,
      lastIntHeight: NaN,
      lastIntLeft: NaN,
      lastIntTop: NaN,
      lastIntRadius: NaN,
      lastDpr: NaN,
      dirtyStaticFrame: true,
      rafCallbackCount: 0,
      drawCount: 0
    };

    function isDocHidden() {
      try {
        return Boolean(doc?.hidden === true || doc?.visibilityState === 'hidden');
      } catch {
        return false;
      }
    }

    function releaseGL(opts = {}) {
      const shouldLoseContext = Boolean(opts && opts.loseContext);
      if (gl) {
        try {
          if (glBuffer) gl.deleteBuffer?.(glBuffer);
          if (glVertShader) gl.deleteShader?.(glVertShader);
          if (glFragShader) gl.deleteShader?.(glFragShader);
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
      glBuffer = null;
      glVertShader = null;
      glFragShader = null;
      glProgram = null;
      uniforms = null;
    }

    function initGL() {
      if (!canvas) return false;
      try {
        const opts = { alpha: true, antialias: false, premultipliedAlpha: false, powerPreference: 'low-power' };
        gl = canvasContextFactory
          ? canvasContextFactory(canvas, 'webgl', opts)
          : (typeof canvas.getContext === 'function' ? canvas.getContext('webgl', opts) : null);
        if (!gl || (typeof gl.isContextLost === 'function' && gl.isContextLost())) {
          gl = null;
          return false;
        }
        const compile = (type, src) => {
          const sh = gl.createShader(type);
          if (!sh) return null;
          gl.shaderSource(sh, src);
          gl.compileShader(sh);
          if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
            gl.deleteShader(sh);
            return null;
          }
          return sh;
        };
        glVertShader = compile(gl.VERTEX_SHADER, VERT_SRC);
        glFragShader = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
        if (!glVertShader || !glFragShader) {
          releaseGL();
          gl = null;
          return false;
        }
        glProgram = gl.createProgram();
        gl.attachShader(glProgram, glVertShader);
        gl.attachShader(glProgram, glFragShader);
        gl.linkProgram(glProgram);
        if (!gl.getProgramParameter(glProgram, gl.LINK_STATUS)) {
          releaseGL();
          gl = null;
          return false;
        }
        gl.useProgram(glProgram);
        glBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, glBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
        const aPos = gl.getAttribLocation(glProgram, 'aPos');
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
        uniforms = {
          uResolution: gl.getUniformLocation(glProgram, 'uResolution'),
          uBoxSize: gl.getUniformLocation(glProgram, 'uBoxSize'),
          uDpr: gl.getUniformLocation(glProgram, 'uDpr'),
          uRadius: gl.getUniformLocation(glProgram, 'uRadius'),
          uPhase: gl.getUniformLocation(glProgram, 'uPhase'),
          uArcFrac: gl.getUniformLocation(glProgram, 'uArcFrac'),
          uMode: gl.getUniformLocation(glProgram, 'uMode'),
          uCoreWidth: gl.getUniformLocation(glProgram, 'uCoreWidth'),
          uBloomIntensity: gl.getUniformLocation(glProgram, 'uBloomIntensity'),
          uBrightness: gl.getUniformLocation(glProgram, 'uBrightness'),
          uSharpness: gl.getUniformLocation(glProgram, 'uSharpness'),
          uVisibility: gl.getUniformLocation(glProgram, 'uVisibility'),
          uIsLight: gl.getUniformLocation(glProgram, 'uIsLight'),
          uReducedMotion: gl.getUniformLocation(glProgram, 'uReducedMotion'),
          uEdgeFadeCss: gl.getUniformLocation(glProgram, 'uEdgeFadeCss'),
          uFoundersGold: gl.getUniformLocation(glProgram, 'uFoundersGold'),
          uWeights: gl.getUniformLocation(glProgram, 'uWeights')
        };
        contextLost = false;
        return true;
      } catch {
        releaseGL({ loseContext: false });
        gl = null;
        return false;
      }
    }

    function cancelLoop() {
      if (resizeRafId !== null) {
        try { (win?.cancelAnimationFrame || cancelAnimationFrame)(resizeRafId); } catch { }
        resizeRafId = null;
      }
      if (rafId !== null) {
        try { (win?.cancelAnimationFrame || cancelAnimationFrame)(rafId); } catch { }
        rafId = null;
      }
      lastFrameMs = 0;
      lastDrawMs = 0;
    }

    function hideImmediate() {
      if (canvas) {
        if (engine === 'webgl' && gl) {
          try { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } catch { }
        }
        canvas.style.display = 'none';
      }
      if (fallbackEl) {
        fallbackEl.style.display = 'none';
        fallbackEl.setAttribute('data-anim-state', 'paused');
      }
    }

    function syncFallback() {
      if (!fallbackEl) return;
      const visible = engine === 'css-fallback' && active && config.enabled && pState.visibility > COMPOSER_GLOW_IDLE_EPSILON && pState.width > 0 && pState.height > 0;
      fallbackEl.setAttribute('data-theme', isLightTheme ? 'light' : 'dark');
      fallbackEl.setAttribute('data-style', config.style);
      fallbackEl.setAttribute('data-reduced-motion', reducedMotionActive ? 'true' : 'false');
      if (!visible) {
        fallbackEl.style.display = 'none';
        fallbackEl.setAttribute('data-anim-state', 'paused');
        return;
      }
      const conic = buildConicFallbackGradientCss(config.weights, config.colorPreset);
      const effPeriod = pState.sendActive ? Math.max(0.55, config.periodSec / 3.2) : config.periodSec;
      const opt = computeComposerGlowOpticalProfile(config, isLightTheme);
      const effHalo = opt.effHalo;
      fallbackEl.style.display = 'block';
      fallbackEl.style.left = `${pState.left}px`;
      fallbackEl.style.top = `${pState.top}px`;
      fallbackEl.style.width = `${pState.width}px`;
      fallbackEl.style.height = `${pState.height}px`;
      fallbackEl.style.borderRadius = `${pState.radius}px`;
      fallbackEl.style.opacity = String(Math.max(0, Math.min(1, pState.visibility)));
      fallbackEl.style.setProperty('--ag-cg-conic', conic);
      fallbackEl.style.setProperty('--ag-cg-radius', `${pState.radius}px`);
      fallbackEl.style.setProperty('--ag-cg-line-width', `${opt.cssLineWidthPx}px`);
      fallbackEl.style.setProperty('--ag-cg-ring-brightness', opt.cssRingBrightness.toFixed(2));
      fallbackEl.style.setProperty('--ag-cg-ring-saturate', opt.cssRingSaturate.toFixed(2));
      fallbackEl.style.setProperty('--ag-cg-period', `${effPeriod.toFixed(2)}s`);
      setFallbackHaloStyle(fallbackEl, opt, isLightTheme);
      if (fallbackHaloEl) fallbackHaloEl.style.display = effHalo <= 0.001 ? 'none' : '';
      fallbackEl.setAttribute('data-anim-state', reducedMotionActive ? 'paused' : 'running');
    }

    function syncGeometry() {
      if (disposed || !stageEl || !shellEl) return false;
      const stageRect = typeof stageEl.getBoundingClientRect === 'function' ? stageEl.getBoundingClientRect() : null;
      const shellRect = typeof shellEl.getBoundingClientRect === 'function' ? shellEl.getBoundingClientRect() : null;
      const w = Math.round((shellRect && shellRect.width > 20) ? shellRect.width : (shellEl.offsetWidth || 0));
      const h = Math.round((shellRect && shellRect.height > 20) ? shellRect.height : (shellEl.offsetHeight || 0));
      if (w < 20 || h < 20) return false;
      const left = Math.round((stageRect && shellRect && stageRect.width > 0) ? (shellRect.left - stageRect.left) : (shellEl.offsetLeft || 0));
      const top = Math.round((stageRect && shellRect && stageRect.height > 0) ? (shellRect.top - stageRect.top) : (shellEl.offsetTop || 0));
      const radius = Math.round(parseBorderRadiusPx(shellEl, win));
      const dpr = Math.max(1, Math.min(Number(win?.devicePixelRatio) || 1, COMPOSER_GLOW_MAX_DPR));
      const sameInt = (
        w === pState.lastIntWidth
        && h === pState.lastIntHeight
        && left === pState.lastIntLeft
        && top === pState.lastIntTop
        && radius === pState.lastIntRadius
        && Math.abs(dpr - pState.lastDpr) <= 0.01
      );
      pState.width = w;
      pState.height = h;
      pState.left = left;
      pState.top = top;
      pState.radius = radius;
      pState.dpr = dpr;

      if (sameInt) {
        const expectedPw = Math.max(1, Math.round((w + padCss * 2) * dpr));
        const expectedPh = Math.max(1, Math.round((h + padCss * 2) * dpr));
        if (!canvas || (canvas.width === expectedPw && canvas.height === expectedPh)) {
          return true;
        }
      }

      pState.lastIntWidth = w;
      pState.lastIntHeight = h;
      pState.lastIntLeft = left;
      pState.lastIntTop = top;
      pState.lastIntRadius = radius;
      pState.lastDpr = dpr;

      if (canvas) {
        const cssW = w + padCss * 2;
        const cssH = h + padCss * 2;
        const nextLeft = `${left - padCss}px`;
        const nextTop = `${top - padCss}px`;
        const nextW = `${cssW}px`;
        const nextH = `${cssH}px`;
        if (canvas.style.left !== nextLeft) canvas.style.left = nextLeft;
        if (canvas.style.top !== nextTop) canvas.style.top = nextTop;
        if (canvas.style.width !== nextW) canvas.style.width = nextW;
        if (canvas.style.height !== nextH) canvas.style.height = nextH;
        const pw = Math.max(1, Math.round(cssW * dpr));
        const ph = Math.max(1, Math.round(cssH * dpr));
        if (canvas.width !== pw || canvas.height !== ph) {
          canvas.width = pw;
          canvas.height = ph;
        }
        if (engine === 'webgl' && gl) gl.viewport(0, 0, pw, ph);
      }
      pState.dirtyStaticFrame = true;
      if (engine === 'css-fallback') syncFallback();
      return true;
    }

    function needsTick() {
      if (disposed || !active || !config.enabled || isDocHidden()) return false;
      if (reducedMotionActive) {
        return pState.dirtyStaticFrame || pState.visibility < 0.999;
      }
      return true;
    }

    function onFrame(nowMs) {
      rafId = null;
      if (disposed) return;
      pState.rafCallbackCount += 1;
      if (!active || !config.enabled || isDocHidden()) {
        pState.visibility = 0;
        pState.sendActive = false;
        hideImmediate();
        lastFrameMs = 0;
        lastDrawMs = 0;
        return;
      }
      if (pState.width < 20 || pState.height < 20) {
        lastFrameMs = 0;
        lastDrawMs = 0;
        return;
      }
      const ts = Number.isFinite(nowMs) ? nowMs : (typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (lastDrawMs > 0 && (ts - lastDrawMs) >= 0 && (ts - lastDrawMs) < COMPOSER_GLOW_MIN_FRAME_INTERVAL_MS) {
        if (needsTick()) scheduleNext();
        return;
      }
      const dtSec = lastFrameMs > 0 ? Math.min(0.1, Math.max(0.001, (ts - lastFrameMs) / 1000)) : 0.033;
      lastFrameMs = ts;
      lastDrawMs = ts;

      pState.visibility = reducedMotionActive ? 1 : Math.min(1, pState.visibility + (1 - pState.visibility) * Math.min(1, dtSec * 8.0) + 0.02);
      let arcFrac = config.arcRatio;
      const baseBloom = config.disableHalo ? 0 : config.glowIntensity;
      let bloomInt = baseBloom;

      if (pState.sendActive && !reducedMotionActive) {
        const p = Math.min(1, Math.max(0, (ts - pState.sendStartMs) / COMPOSER_GLOW_SEND_DURATION_MS));
        const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        pState.phase = (pState.sendStartPhase + eased * 1.0) % 1;
        const swell = Math.sin(p * Math.PI);
        arcFrac = Math.min(0.98, arcFrac + swell * 0.24);
        bloomInt *= (1 + swell * 0.36);
        if (p >= 1) pState.sendActive = false;
      } else if (!reducedMotionActive) {
        pState.phase = (pState.phase + dtSec / config.periodSec) % 1;
      }

      if (engine === 'webgl' && gl && uniforms && canvas) {
        if (fallbackEl) {
          fallbackEl.style.display = 'none';
          fallbackEl.setAttribute('data-anim-state', 'paused');
        }
        canvas.setAttribute('data-theme', isLightTheme ? 'light' : 'dark');
        canvas.style.display = 'block';
        const dpr = pState.dpr;
        const cssW = pState.width + padCss * 2;
        const cssH = pState.height + padCss * 2;
        const normW = normalizeComposerGlowWeights(config.weights).fractions;
        const modeVal = config.style === 'comet' ? 0.0 : (config.style === 'ring' ? 1.0 : 2.0);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(uniforms.uResolution, cssW * dpr, cssH * dpr);
        gl.uniform2f(uniforms.uBoxSize, pState.width * dpr, pState.height * dpr);
        gl.uniform1f(uniforms.uDpr, dpr);
        gl.uniform1f(uniforms.uRadius, pState.radius * dpr);
        gl.uniform1f(uniforms.uPhase, pState.phase);
        gl.uniform1f(uniforms.uArcFrac, arcFrac);
        gl.uniform1f(uniforms.uMode, modeVal);
        gl.uniform1f(uniforms.uCoreWidth, config.lineWidth * dpr);
        gl.uniform1f(uniforms.uBloomIntensity, bloomInt);
        if (uniforms.uBrightness) gl.uniform1f(uniforms.uBrightness, config.brightness);
        if (uniforms.uSharpness) gl.uniform1f(uniforms.uSharpness, config.sharpness);
        gl.uniform1f(uniforms.uVisibility, pState.visibility);
        gl.uniform1f(uniforms.uIsLight, isLightTheme ? 1.0 : 0.0);
        gl.uniform1f(uniforms.uReducedMotion, reducedMotionActive ? 1.0 : 0.0);
        if (uniforms.uEdgeFadeCss) gl.uniform1f(uniforms.uEdgeFadeCss, edgeFadeCss);
        if (uniforms.uFoundersGold) gl.uniform1f(uniforms.uFoundersGold, config.colorPreset === 'founders-gold' ? 1.0 : 0.0);
        gl.uniform4f(uniforms.uWeights, normW.blue, normW.green, normW.yellow, normW.red);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        pState.drawCount += 1;
        pState.dirtyStaticFrame = false;
      } else {
        if (canvas) canvas.style.display = 'none';
        syncFallback();
        pState.dirtyStaticFrame = false;
      }

      if (needsTick()) {
        scheduleNext();
      } else {
        lastFrameMs = 0;
      }
    }

    function scheduleNext() {
      if (disposed || rafId !== null) return;
      const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (!rafFn) return;
      rafId = rafFn(onFrame);
    }

    function wake() {
      if (disposed) return;
      if (!active || !config.enabled || isDocHidden()) {
        cancelLoop();
        pState.visibility = 0;
        pState.sendActive = false;
        hideImmediate();
        return;
      }
      if (needsTick()) scheduleNext();
    }

    function onContextLost(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      contextLost = true;
      releaseGL({ loseContext: false });
      gl = null;
      engine = 'css-fallback';
      if (canvas) canvas.style.display = 'none';
      pState.dirtyStaticFrame = true;
      syncFallback();
    }

    function onContextRestored() {
      contextLost = false;
      if (disposed) return;
      if (initGL()) {
        engine = 'webgl';
        if (fallbackEl) {
          fallbackEl.style.display = 'none';
          fallbackEl.setAttribute('data-anim-state', 'paused');
        }
        syncGeometry();
        wake();
      }
    }

    function onVisibilityChange() {
      if (isDocHidden()) {
        cancelLoop();
        hideImmediate();
      } else {
        pState.dirtyStaticFrame = true;
        wake();
      }
    }

    function onReducedChange(ev) {
      reducedMotionActive = Boolean(ev?.matches);
      pState.dirtyStaticFrame = true;
      wake();
    }

    if (doc && stageEl && shellEl) {
      ensureGlobalGlowStyles(doc);
      canvas = doc.createElement('canvas');
      canvas.className = 'ag-cg-preview-canvas';
      canvas.setAttribute('data-ag-cg-preview', 'webgl');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.display = 'none';

      fallbackEl = doc.createElement('div');
      fallbackEl.className = 'ag-cg-preview-fallback';
      fallbackEl.setAttribute('data-ag-cg-preview', 'css-fallback');
      fallbackEl.setAttribute('data-anim-state', 'paused');
      fallbackEl.setAttribute('aria-hidden', 'true');
      fallbackEl.style.display = 'none';

      fallbackRingEl = doc.createElement('div');
      fallbackRingEl.className = 'ag-composer-glow-fallback-ring';
      fallbackHaloEl = doc.createElement('div');
      fallbackHaloEl.className = 'ag-composer-glow-fallback-halo';
      fallbackEl.appendChild(fallbackHaloEl);
      fallbackEl.appendChild(fallbackRingEl);

      stageEl.appendChild(canvas);
      stageEl.appendChild(fallbackEl);

      canvas.addEventListener('webglcontextlost', onContextLost, false);
      canvas.addEventListener('webglcontextrestored', onContextRestored, false);

      if (initGL()) {
        engine = 'webgl';
      } else {
        engine = 'css-fallback';
      }

      if (typeof win?.matchMedia === 'function') {
        try {
          reducedMotionMql = win.matchMedia('(prefers-reduced-motion: reduce)');
          reducedMotionActive = Boolean(reducedMotionMql?.matches);
          if (typeof reducedMotionMql?.addEventListener === 'function') {
            reducedMotionMql.addEventListener('change', onReducedChange);
          } else if (typeof reducedMotionMql?.addListener === 'function') {
            reducedMotionMql.addListener(onReducedChange);
          }
        } catch { }
      }
      doc.addEventListener?.('visibilitychange', onVisibilityChange);
      const PreviewROCtor = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
      if (typeof PreviewROCtor === 'function') {
        resizeObserver = new PreviewROCtor(() => {
          if (disposed || !active || !config.enabled || isDocHidden()) return;
          if (resizeRafId !== null) return;
          const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
          if (rafFn) {
            resizeRafId = rafFn(() => {
              resizeRafId = null;
              if (!disposed && active && config.enabled && !isDocHidden()) {
                syncGeometry();
                wake();
              }
            });
          } else {
            syncGeometry();
            wake();
          }
        });
        try {
          resizeObserver.observe(stageEl);
          resizeObserver.observe(shellEl);
        } catch { }
      }
    }

    return {
      setConfig(nextRaw) {
        config = normalizeComposerGlowConfig(nextRaw);
        pState.dirtyStaticFrame = true;
        if (engine === 'css-fallback') syncFallback();
        wake();
      },
      setIsLightTheme(nextLight) {
        const next = Boolean(nextLight);
        if (next === isLightTheme) return;
        isLightTheme = next;
        pState.dirtyStaticFrame = true;
        if (engine === 'css-fallback') syncFallback();
        wake();
      },
      setActive(nextActive) {
        const next = Boolean(nextActive);
        if (next === active) {
          if (active) wake();
          return;
        }
        active = next;
        if (!active) {
          cancelLoop();
          pState.visibility = 0;
          pState.sendActive = false;
          hideImmediate();
        } else {
          pState.visibility = 1;
          pState.dirtyStaticFrame = true;
          syncGeometry();
          wake();
        }
      },
      triggerSendBurst() {
        if (disposed || !active || !config.enabled) return false;
        const ts = typeof performance !== 'undefined' ? performance.now() : Date.now();
        pState.sendActive = true;
        pState.sendStartMs = ts;
        pState.sendStartPhase = pState.phase;
        pState.dirtyStaticFrame = true;
        wake();
        return true;
      },
      syncGeometry,
      getMetrics: () => ({
        active,
        engine,
        rafRunning: rafId !== null,
        rafCallbackCount: pState.rafCallbackCount,
        drawCount: pState.drawCount,
        visibility: pState.visibility,
        width: pState.width,
        height: pState.height,
        disableHalo: config.disableHalo,
        glowIntensity: config.glowIntensity,
        brightness: config.brightness,
        sharpness: config.sharpness
      }),
      dispose() {
        if (disposed) return;
        disposed = true;
        active = false;
        cancelLoop();
        try { resizeObserver?.disconnect?.(); } catch { }
        resizeObserver = null;
        try { doc?.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
        if (reducedMotionMql) {
          try {
            if (typeof reducedMotionMql.removeEventListener === 'function') {
              reducedMotionMql.removeEventListener('change', onReducedChange);
            } else if (typeof reducedMotionMql.removeListener === 'function') {
              reducedMotionMql.removeListener(onReducedChange);
            }
          } catch { }
          reducedMotionMql = null;
        }
        if (canvas) {
          try {
            canvas.removeEventListener('webglcontextlost', onContextLost, false);
            canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
          } catch { }
        }
        releaseGL({ loseContext: true });
        gl = null;
        try { canvas?.remove?.(); } catch { }
        try { fallbackEl?.remove?.(); } catch { }
        canvas = null;
        fallbackEl = null;
        fallbackRingEl = null;
        fallbackHaloEl = null;
      }
    };
  }

  const exported = {
    COMPOSER_GLOW_PAD_CSS,
    COMPOSER_GLOW_EDGE_FADE_CSS,
    COMPOSER_GLOW_MAX_DPR,
    COMPOSER_GLOW_IDLE_RECLAIM_MS,
    COMPOSER_GLOW_INPUT_GEO_THROTTLE_MS,
    COMPOSER_GLOW_LAYOUT_PULSE_MS,
    COMPOSER_GLOW_MIN_FRAME_INTERVAL_MS,
    COMPOSER_GLOW_THINKING_QUIET_INTERVAL_MS,
    COMPOSER_GLOW_THINKING_TYPING_GRACE_MS,
    COMPOSER_GLOW_THINKING_TYPING_PULSE_THRESHOLD,
    COMPOSER_GLOW_THINKING_ACTIVE_ATTR,
    COMPOSER_GLOW_THINKING_IDLE_TIMEOUT_MS,
    COMPOSER_GLOW_STORAGE_KEY,
    COMPOSER_GLOW_PRESETS,
    COMPOSER_GLOW_BOUNDS,
    COMPOSER_GLOW_DEFAULTS,
    VERT_SRC,
    FRAG_SRC,
    normalizeComposerGlowWeights,
    normalizeComposerGlowConfig,
    createDefaultComposerGlowConfig,
    computeComposerGlowOpticalProfile,
    matchColorPreset,
    buildSpectrumGradientCss,
    buildConicFallbackGradientCss,
    shouldTriggerKeyboardSend,
    resolveHostSendKeyMode,
    discoverComposerShells,
    createComposerGlowController,
    createComposerGlowPreview
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGComposerGlow = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
