// =========================================================================
// 模块 1: 0 级主题跟随、面板与菜单统一背景色、热力图 5 档色阶与自定义颜色选取器
// =========================================================================
const COLOR_SLOTS = {
  panelBg: '--ag-custom-panel-bg',
  ringUsed: '--ag-custom-ring-used',
  ringTrack: '--ag-custom-ring-track',
  contextText: '--ag-custom-context-text',
  speedText: '--ag-custom-speed',
  tokenTotal: '--ag-custom-token-total',
  tokenAccent: '--ag-custom-token-accent',
  monthAccent: '--ag-custom-month-accent',
  heatLow: '--ag-custom-heat-low',
  heatHigh: '--ag-custom-heat-high',
  heatLvl0: '--ag-custom-heat-lvl-0',
  heatLvl1: '--ag-custom-heat-lvl-1',
  heatLvl2: '--ag-custom-heat-lvl-2',
  heatLvl3: '--ag-custom-heat-lvl-3',
  heatLvl4: '--ag-custom-heat-lvl-4',
  poolGem7d: '--ag-custom-pool-gem7d',
  poolGem5h: '--ag-custom-pool-gem5h',
  poolShared7d: '--ag-custom-pool-shared7d',
  poolShared5h: '--ag-custom-pool-shared5h',
  fxGlow: '--ag-custom-fx-glow',
  fxPulse: '--ag-custom-fx-pulse'
};
const COLOR_STORAGE_KEY = 'ag_custom_colors_v1';
const HEAT_PRESET_STORAGE_KEY = 'ag_heat_preset_v1';
const POOL_SLOT_TO_PALETTE = {
  poolGem7d: 'gemini-7d',
  poolGem5h: 'gemini-5h',
  poolShared7d: 'shared-7d',
  poolShared5h: 'shared-5h'
};
const customColors = {
  panelBg: '',
  ringUsed: '',
  ringTrack: '',
  contextText: '',
  speedText: '',
  tokenTotal: '',
  tokenAccent: '',
  monthAccent: '',
  heatLow: '',
  heatHigh: '',
  heatLvl0: '',
  heatLvl1: '',
  heatLvl2: '',
  heatLvl3: '',
  heatLvl4: '',
  poolGem7d: '',
  poolGem5h: '',
  poolShared7d: '',
  poolShared5h: '',
  fxGlow: '',
  fxPulse: ''
};
let heatPreset = 'blue';

const HEAT_PRESETS = {
  purple: {
    dark: ['#27272a', '#c084fc', '#9053f8', '#652ab7', '#4c1d95'], // HEAT_PRESETS purple dark palette
    light: ['#e4e4e7', '#e9d5ff', '#c084fc', '#9333ea', '#6b21a8'] // HEAT_PRESETS purple light palette
  },
  yellow: {
    dark: ['#27272a', '#fde047', '#eab308', '#ca8a04', '#92400e'],
    light: ['#e4e4e7', '#fef08a', '#facc15', '#ca8a04', '#854d0e']
  },
  green: {
    dark: ['#27272a', '#86efac', '#22c55e', '#15803d', '#166534'],
    light: ['#e4e4e7', '#bbf7d0', '#4ade80', '#16a34a', '#14532d']
  },
  blue: {
    dark: ['#27272a', '#93c5fd', '#3b82f6', '#1d4ed8', '#1e40af'],
    light: ['#e4e4e7', '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a']
  },
  red: {
    dark: ['#27272a', '#fca5a5', '#f87171', '#dc2626', '#991b1b'],
    light: ['#e4e4e7', '#fecaca', '#f87171', '#dc2626', '#7f1d1d']
  }
};

let customColorsUserEditSeq = 0;
let customColorsPersistTimer = null;

function syncColorsToLocalStorageCache() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(COLOR_STORAGE_KEY, JSON.stringify({ ...customColors, heatPreset }));
      localStorage.setItem(HEAT_PRESET_STORAGE_KEY, heatPreset);
      localStorage.removeItem('ag_om_profile_hm_levels_v1');
      // 同步 4 个额度池自定义色到独立本地键，避免重启换端口后额度池配色丢失
      const poolOverrides = {};
      for (const [slotKey, paletteId] of Object.entries(POOL_SLOT_TO_PALETTE)) {
        const hex = normalizeHex(customColors[slotKey]);
        if (hex) poolOverrides[paletteId] = hex.toUpperCase();
      }
      if (Object.keys(poolOverrides).length > 0) {
        localStorage.setItem('ag-quota-pool-colors', JSON.stringify(poolOverrides));
      }
    }
  } catch { }
}

function flushPersistCustomColorsToHost() {
  if (customColorsPersistTimer) {
    clearTimeout(customColorsPersistTimer);
    customColorsPersistTimer = null;
  }
  const snapshotColors = { ...customColors };
  const snapshotPreset = heatPreset;
  try {
    if (typeof window !== 'undefined' && window.__AGContextMeterSettings && typeof window.__AGContextMeterSettings === 'object') {
      if (!window.__AGContextMeterSettings.uiPreferences || typeof window.__AGContextMeterSettings.uiPreferences !== 'object') {
        window.__AGContextMeterSettings.uiPreferences = {};
      }
      window.__AGContextMeterSettings.uiPreferences.customColors = snapshotColors;
      window.__AGContextMeterSettings.uiPreferences.heatPreset = snapshotPreset;
    }
  } catch { }
  try {
    if (typeof saveSettingsPayloadBridge === 'function') {
      void saveSettingsPayloadBridge({
        uiPreferences: {
          customColors: snapshotColors,
          heatPreset: snapshotPreset
        }
      });
    }
  } catch { }
}

try {
  // 优先读取宿主启动注入的硬盘持久化配置，防止 Antigravity 冷重启换随机端口后 localStorage 丢失导致回退蓝色
  const bootUiPrefs = (typeof window !== 'undefined' && window.__AGContextMeterSettings?.uiPreferences)
    || (typeof globalThis !== 'undefined' && globalThis.__AGContextMeterSettings?.uiPreferences)
    || null;
  let hydratedFromBoot = false;
  if (bootUiPrefs && typeof bootUiPrefs === 'object') {
    if (bootUiPrefs.customColors && typeof bootUiPrefs.customColors === 'object') {
      for (const k of Object.keys(COLOR_SLOTS)) {
        if (typeof bootUiPrefs.customColors[k] === 'string') customColors[k] = bootUiPrefs.customColors[k];
      }
      hydratedFromBoot = true;
    }
    if (typeof bootUiPrefs.heatPreset === 'string' && HEAT_PRESETS[bootUiPrefs.heatPreset]) {
      heatPreset = bootUiPrefs.heatPreset;
      hydratedFromBoot = true;
    }
  }
  if (!hydratedFromBoot) {
    const rawColors = typeof localStorage !== 'undefined' && localStorage.getItem(COLOR_STORAGE_KEY);
    if (rawColors) {
      const parsed = JSON.parse(rawColors);
      for (const k of Object.keys(COLOR_SLOTS)) {
        if (typeof parsed?.[k] === 'string') customColors[k] = parsed[k];
      }
      if (typeof parsed?.heatPreset === 'string' && HEAT_PRESETS[parsed.heatPreset]) {
        heatPreset = parsed.heatPreset;
      }
    }
    const savedPreset = typeof localStorage !== 'undefined' && localStorage.getItem(HEAT_PRESET_STORAGE_KEY);
    if (savedPreset && HEAT_PRESETS[savedPreset]) heatPreset = savedPreset;
  }
  // 兼容个人用量主页旧简化版保存的 5 档自定义色阶（仅当主配置无任何热力图自定义色时迁入）
  const hasMainHeatCustom = Boolean(
    customColors.heatLow || customColors.heatHigh ||
    customColors.heatLvl0 || customColors.heatLvl1 || customColors.heatLvl2 || customColors.heatLvl3 || customColors.heatLvl4
  );
  if (!hasMainHeatCustom && typeof localStorage !== 'undefined') {
    const legacyProfileLvls = localStorage.getItem('ag_om_profile_hm_levels_v1');
    if (legacyProfileLvls) {
      const arr = JSON.parse(legacyProfileLvls);
      if (Array.isArray(arr) && arr.length === 5 && arr.every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) {
        for (let i = 0; i < 5; i++) customColors[`heatLvl${i}`] = arr[i];
        localStorage.setItem(COLOR_STORAGE_KEY, JSON.stringify({ ...customColors, heatPreset }));
      }
    }
  }
} catch { }

function saveCustomColors(opts = {}) {
  customColorsUserEditSeq += 1;
  syncColorsToLocalStorageCache();
  if (opts && opts.persist === false) return;
  if (opts && opts.immediate === true) {
    flushPersistCustomColorsToHost();
    return;
  }
  if (customColorsPersistTimer) clearTimeout(customColorsPersistTimer);
  customColorsPersistTimer = setTimeout(() => {
    customColorsPersistTimer = null;
    flushPersistCustomColorsToHost();
  }, 150);
}

function restoreAppearancePreferences(prefs) {
  if (!prefs || typeof prefs !== 'object') return;
  if (typeof omHmRestoreHeatThresholdConfig === 'function') {
    omHmRestoreHeatThresholdConfig(prefs.heatThresholdConfig);
  }
  const allowOverwriteColors = customColorsUserEditSeq === 0;
  let colorsChanged = false;
  if (allowOverwriteColors) {
    if (prefs.customColors && typeof prefs.customColors === 'object') {
      for (const key of Object.keys(COLOR_SLOTS)) customColors[key] = normalizeHex(prefs.customColors[key]) || '';
      colorsChanged = true;
    }
    if (typeof prefs.heatPreset === 'string' && HEAT_PRESETS[prefs.heatPreset]) {
      heatPreset = prefs.heatPreset;
      colorsChanged = true;
    }
  }
  if (prefs.profileMonthPrefs && typeof prefs.profileMonthPrefs === 'object') {
    try {
      if (typeof localStorage !== 'undefined' && typeof OM_PROFILE_MONTH_PREFS_KEY === 'string') {
        const existingMonth = localStorage.getItem(OM_PROFILE_MONTH_PREFS_KEY);
        if (!existingMonth) {
          localStorage.setItem(OM_PROFILE_MONTH_PREFS_KEY, JSON.stringify(prefs.profileMonthPrefs));
        }
      }
    } catch { }
  }
  if (typeof omQuotaRestoreThresholdConfig === 'function') {
    omQuotaRestoreThresholdConfig(prefs.quotaHeatThresholdConfig);
  }
  if (colorsChanged) {
    syncColorsToLocalStorageCache();
    applyCustomColors();
  }
  if (['auto', 'light', 'dark'].includes(prefs.themeMode) && prefs.themeMode !== currentThemeMode) {
    currentThemeMode = prefs.themeMode;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('ag_theme_mode', currentThemeMode);
    } catch { }
    applyTheme();
  }
}

// 色彩空间转换与格式化工具（HEX <-> RGB <-> HSV <-> HSL）
const _COLOR_LRU_MISS = Symbol('color_lru_miss');
function _createColorLruCache(maxSize = 512) {
  const limit = Math.max(16, Number(maxSize) || 512);
  const store = new Map();
  return {
    get(key) {
      if (!store.has(key)) return _COLOR_LRU_MISS;
      const val = store.get(key);
      store.delete(key);
      store.set(key, val);
      return val;
    },
    set(key, val) {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= limit) {
        const oldestKey = store.keys().next().value;
        store.delete(oldestKey);
      }
      store.set(key, val);
      return val;
    },
    clear() {
      store.clear();
    },
    get size() {
      return store.size;
    }
  };
}

const _lruNormalizeHex = _createColorLruCache(1024);
const _lruHexToRgb = _createColorLruCache(1024);
const _lruSrgbLuminance = _createColorLruCache(1024);
const _lruContrastRatio = _createColorLruCache(1024);
const _lruInterpolateHex = _createColorLruCache(512);
const _lruSolveContrast = _createColorLruCache(1024);
const _lruAccentTokens = _createColorLruCache(512);
const _lruPoolDeriveLight = _createColorLruCache(512);
const _lruPoolRamp = _createColorLruCache(512);

function clampNum(n, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));
}

function rgbToHex(r, g, b) {
  const to2 = v => clampNum(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

function _hexToRgbReadonly(hexStr) {
  if (!hexStr || typeof hexStr !== 'string') return null;
  const useCache = hexStr.length <= 64;
  if (useCache) {
    const hit = _lruHexToRgb.get(hexStr);
    if (hit !== _COLOR_LRU_MISS) return hit;
  }
  const clean = hexStr.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(clean)) {
    return useCache ? _lruHexToRgb.set(hexStr, null) : null;
  }
  const full = clean.length === 3 ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2] : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) {
    return useCache ? _lruHexToRgb.set(hexStr, null) : null;
  }
  const frozen = Object.freeze({ r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 });
  return useCache ? _lruHexToRgb.set(hexStr, frozen) : frozen;
}

function hexToRgb(hexStr) {
  const hit = _hexToRgbReadonly(hexStr);
  return hit ? { r: hit.r, g: hit.g, b: hit.b } : null;
}

function hslToRgb(h, s, l) {
  const hn = ((Number(h) % 360) + 360) % 360;
  const sn = clampNum(Number(s), 0, 100) / 100;
  const ln = clampNum(Number(l), 0, 100) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r1 = 0, g1 = 0, b1 = 0;
  if (hn < 60) { r1 = c; g1 = x; }
  else if (hn < 120) { r1 = x; g1 = c; }
  else if (hn < 180) { g1 = c; b1 = x; }
  else if (hn < 240) { g1 = x; b1 = c; }
  else if (hn < 300) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255)
  };
}

function splitTopLevelCssArgs(expr) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function evalColorMixSrgb(input) {
  const m = String(input || '').trim().match(/^color-mix\(\s*in\s+srgb\s*,\s*([\s\S]+)\)$/i);
  if (!m) return null;
  const args = splitTopLevelCssArgs(m[1]);
  if (args.length !== 2) return null;
  const parseStop = (part) => {
    const pctMatch = part.match(/\s+([\d.]+)%\s*$/);
    const pct = pctMatch ? Number(pctMatch[1]) : null;
    const colorExpr = pctMatch ? part.slice(0, pctMatch.index).trim() : part.trim();
    const hex = normalizeHex(colorExpr);
    const rgb = hex ? hexToRgb(hex) : null;
    return rgb ? { rgb, pct } : null;
  };
  const s1 = parseStop(args[0]);
  const s2 = parseStop(args[1]);
  if (!s1 || !s2) return null;
  let w1 = s1.pct;
  let w2 = s2.pct;
  if (w1 == null && w2 == null) { w1 = 50; w2 = 50; }
  else if (w1 != null && w2 == null) { w2 = 100 - w1; }
  else if (w1 == null && w2 != null) { w1 = 100 - w2; }
  const sum = w1 + w2;
  if (!Number.isFinite(sum) || sum <= 0) return null;
  const p1 = w1 / sum;
  const p2 = w2 / sum;
  return rgbToHex(
    s1.rgb.r * p1 + s2.rgb.r * p2,
    s1.rgb.g * p1 + s2.rgb.g * p2,
    s1.rgb.b * p1 + s2.rgb.b * p2
  );
}

function parseCssHueDeg(rawHue) {
  const s = String(rawHue || '').trim().toLowerCase();
  if (!s || s === 'none') return 0;
  const m = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(deg|rad|grad|turn)?$/);
  if (!m) return NaN;
  const val = Number(m[1]);
  const unit = m[2] || 'deg';
  if (unit === 'rad') return (val * 180) / Math.PI;
  if (unit === 'grad') return val * 0.9;
  if (unit === 'turn') return val * 360;
  return val;
}

function parseCssAlpha(rawAlpha) {
  if (rawAlpha === undefined || rawAlpha === null || String(rawAlpha).trim() === '') return 1;
  const s = String(rawAlpha).trim().toLowerCase();
  if (s === 'none') return 0;
  if (s.endsWith('%')) {
    const p = Number(s.slice(0, -1));
    return Number.isFinite(p) ? p / 100 : NaN;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function oklchToRgb(rawL, rawC, rawH) {
  const lStr = String(rawL || '').trim().toLowerCase();
  const cStr = String(rawC || '').trim().toLowerCase();
  const hStr = String(rawH || '').trim().toLowerCase();
  const L = lStr === 'none'
    ? 0
    : (lStr.endsWith('%') ? Number(lStr.slice(0, -1)) / 100 : Number(lStr));
  const C = cStr === 'none'
    ? 0
    : (cStr.endsWith('%') ? (Number(cStr.slice(0, -1)) / 100) * 0.4 : Number(cStr));
  if (!Number.isFinite(L) || !Number.isFinite(C)) return null;
  let a = 0;
  let b = 0;
  if (hStr && hStr !== 'none' && C > 0) {
    const hDeg = parseCssHueDeg(hStr);
    if (!Number.isFinite(hDeg)) return null;
    const hRad = (hDeg * Math.PI) / 180;
    a = C * Math.cos(hRad);
    b = C * Math.sin(hRad);
  }
  return oklabToRgb(L, a, b);
}

function oklabToRgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;
  const rLin = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  const gLin = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  const bLin = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3;
  const toSrgb255 = (lin) => {
    const cl = clampNum(lin, 0, 1);
    const gamma = cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
    return clampNum(Math.round(gamma * 255), 0, 255);
  };
  return {
    r: toSrgb255(rLin),
    g: toSrgb255(gLin),
    b: toSrgb255(bLin)
  };
}

function _normalizeHexUncached(input) {
  const s = input.trim();
  if (!s || /^transparent$/i.test(s)) return null;
  if (s.startsWith('#')) {
    const cleanHex = s.slice(1);
    if (/^[0-9a-fA-F]{4}$/.test(cleanHex)) {
      const a = parseInt(cleanHex[3] + cleanHex[3], 16) / 255;
      if (a <= 0.01) return null;
      return `#${cleanHex[0]}${cleanHex[0]}${cleanHex[1]}${cleanHex[1]}${cleanHex[2]}${cleanHex[2]}`.toLowerCase();
    }
    if (/^[0-9a-fA-F]{8}$/.test(cleanHex)) {
      const a = parseInt(cleanHex.slice(6, 8), 16) / 255;
      if (a <= 0.01) return null;
      return `#${cleanHex.slice(0, 6)}`.toLowerCase();
    }
  }
  const direct = _hexToRgbReadonly(s);
  if (direct) return rgbToHex(direct.r, direct.g, direct.b);
  if (/^color-mix\(/i.test(s)) {
    const mixed = evalColorMixSrgb(s);
    if (mixed) return mixed;
  }
  const mColorSrgb = s.match(/^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i);
  if (mColorSrgb) {
    const alpha = parseCssAlpha(mColorSrgb[4]);
    if (Number.isNaN(alpha) || alpha <= 0.01) return null;
    return rgbToHex(Number(mColorSrgb[1]) * 255, Number(mColorSrgb[2]) * 255, Number(mColorSrgb[3]) * 255);
  }
  const mRgb = s.match(/rgba?\(\s*([+-]?\d+(?:\.\d+)?%?)\s*[,\s]\s*([+-]?\d+(?:\.\d+)?%?)\s*[,\s]\s*([+-]?\d+(?:\.\d+)?%?)(?:\s*[,/]\s*([^\s)]+))?\s*\)/i);
  if (mRgb) {
    const alpha = parseCssAlpha(mRgb[4]);
    if (Number.isNaN(alpha) || alpha <= 0.01) return null;
    const toCh = (raw) => (raw.endsWith('%') ? (Number(raw.slice(0, -1)) / 100) * 255 : Number(raw));
    return rgbToHex(toCh(mRgb[1]), toCh(mRgb[2]), toCh(mRgb[3]));
  }
  const mHsl = s.match(/hsla?\(\s*([^\s,/]+)\s*(?:,|\s)\s*([+-]?[\d.]+)%?\s*(?:,|\s)\s*([+-]?[\d.]+)%?(?:\s*[,/]\s*([^\s)]+))?\s*\)/i);
  if (mHsl) {
    const alpha = parseCssAlpha(mHsl[4]);
    if (Number.isNaN(alpha) || alpha <= 0.01) return null;
    const hueDeg = parseCssHueDeg(mHsl[1]);
    if (!Number.isFinite(hueDeg)) return null;
    const rgb = hslToRgb(hueDeg, Number(mHsl[2]), Number(mHsl[3]));
    return rgbToHex(rgb.r, rgb.g, rgb.b);
  }
  const lab = s.match(/^oklab\(\s*([^\s/]+)\s+([^\s/]+)\s+([^\s/)]+)(?:\s*\/\s*([^\s)]+))?\s*\)$/i);
  if (lab) {
    if (!(parseCssAlpha(lab[4]) > 0.01)) return null;
    const channels = lab.slice(1, 4).map((value, i) => value.endsWith('%') && value.length > 1
      ? Number(value.slice(0, -1)) * (i === 0 ? 0.01 : 0.004) : Number(value));
    if (!channels.every(Number.isFinite)) return null;
    const rgb = oklabToRgb(...channels);
    return rgbToHex(rgb.r, rgb.g, rgb.b);
  }
  const mOklch = s.match(/oklch\(\s*([^\s,/]+)\s+([^\s,/]+)\s+([^\s,/)]+)(?:\s*\/\s*([^\s)]+))?\s*\)/i);
  if (mOklch) {
    const alpha = parseCssAlpha(mOklch[4]);
    if (Number.isNaN(alpha) || alpha <= 0.01) return null;
    const rgb = oklchToRgb(mOklch[1], mOklch[2], mOklch[3]);
    if (!rgb) return null;
    return rgbToHex(rgb.r, rgb.g, rgb.b);
  }
  return null;
}

function normalizeHex(input) {
  if (!input || typeof input !== 'string') return null;
  if (input.length > 256) return _normalizeHexUncached(input);
  const hit = _lruNormalizeHex.get(input);
  if (hit !== _COLOR_LRU_MISS) return hit;
  return _lruNormalizeHex.set(input, _normalizeHexUncached(input));
}

function rgbToHsv(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h: Math.round(h), s: Math.round(s), v: Math.round(v) };
}

function hsvToRgb(h, s, v) {
  const hn = ((Number(h) % 360) + 360) % 360;
  const sn = clampNum(Number(s), 0, 100) / 100;
  const vn = clampNum(Number(v), 0, 100) / 100;
  const c = vn * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = vn - c;
  let r1 = 0, g1 = 0, b1 = 0;
  if (hn < 60) { r1 = c; g1 = x; }
  else if (hn < 120) { r1 = x; g1 = c; }
  else if (hn < 180) { g1 = c; b1 = x; }
  else if (hn < 240) { g1 = x; b1 = c; }
  else if (hn < 300) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255)
  };
}

function rgbToHsl(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0, s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function interpolateHex(hexA, hexB, t) {
  const ratio = clampNum(t, 0, 1);
  const useCache = typeof hexA === 'string' && typeof hexB === 'string' && hexA.length <= 32 && hexB.length <= 32;
  const cacheKey = useCache ? `${hexA}\0${hexB}\0${ratio}` : '';
  if (useCache) {
    const hit = _lruInterpolateHex.get(cacheKey);
    if (hit !== _COLOR_LRU_MISS) return hit;
  }
  const a = _hexToRgbReadonly(hexA) || { r: 39, g: 39, b: 42 };
  const b = _hexToRgbReadonly(hexB) || { r: 50, g: 116, b: 246 };
  const out = rgbToHex(
    a.r + (b.r - a.r) * ratio,
    a.g + (b.g - a.g) * ratio,
    a.b + (b.b - a.b) * ratio
  );
  return useCache ? _lruInterpolateHex.set(cacheKey, out) : out;
}

let currentThemeMode = 'auto';
try {
  currentThemeMode = (typeof localStorage !== 'undefined' && localStorage.getItem('ag_theme_mode')) || 'auto';
} catch { }

function parseRgbLuminance(colorStr) {
  if (!colorStr || typeof colorStr !== 'string') return null;
  const rgb = _hexToRgbReadonly(normalizeHex(colorStr));
  if (rgb) return (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
  return null;
}

let cachedHostThemeSeeds = { dark: null, light: null };
let cachedObservedHostPolarity = { dark: null, light: null };
let pendingHostThemeFlip = null;
const EMPTY_HOST_SEEDS_SIG = JSON.stringify({ d: null, l: null });
let lastAppliedHostSeedsSig = EMPTY_HOST_SEEDS_SIG;
let hostThemeFilesSig = '';

function hasMeaningfulHostThemeSeeds(seeds) {
  if (!seeds || typeof seeds !== 'object') return false;
  return Boolean(
    seeds.background
    || seeds.foreground
    || seeds.foregroundOverride
    || seeds.primary
    || seeds.card
    || seeds.sidebar
    || seeds.border
    || seeds.cardBorder
  );
}

function clearPendingHostThemeFlipIfMatched(targetTheme) {
  if (!pendingHostThemeFlip) return;
  if (!targetTheme || pendingHostThemeFlip.target === targetTheme || Date.now() >= pendingHostThemeFlip.untilMs) {
    pendingHostThemeFlip = null;
  }
}

function isAwaitingHostPolarityFlip(targetTheme, opts = {}) {
  if (typeof opts?._awaitingHostPolarityFlip === 'boolean') return opts._awaitingHostPolarityFlip;
  const resolvedTarget = (targetTheme === 'light' || targetTheme === 'dark') ? targetTheme : resolveTheme();
  let sysTheme = resolvedTarget;
  try { sysTheme = getSystemTheme(); } catch { return false; }
  if (sysTheme === resolvedTarget) {
    clearPendingHostThemeFlipIfMatched(resolvedTarget);
    return false;
  }
  const hasPendingFlipWindow = Boolean(
    pendingHostThemeFlip
    && pendingHostThemeFlip.target === resolvedTarget
    && Date.now() < pendingHostThemeFlip.untilMs
  );
  if (pendingHostThemeFlip && Date.now() >= pendingHostThemeFlip.untilMs) {
    pendingHostThemeFlip = null;
  }
  if (opts?.deferHeavy || hasPendingFlipWindow) return true;
  try {
    if (typeof isHostThemeWorkDeferredNow === 'function' && isHostThemeWorkDeferredNow()) return true;
  } catch { }
  return false;
}

function recordObservedHostSurfacePolarity(toneKey, fields) {
  if (toneKey !== 'light' && toneKey !== 'dark') return;
  const prev = cachedObservedHostPolarity[toneKey];
  cachedObservedHostPolarity[toneKey] = {
    bg: fields.bg || prev?.bg || '',
    fg: fields.fg || '',
    card: fields.card || '',
    border: fields.border || '',
    accent: prev?.accent || '',
    observed: true
  };
}

function recordObservedHostAccentPolarity(toneKey, accentHex) {
  if (toneKey !== 'light' && toneKey !== 'dark') return;
  const norm = normalizeHex(accentHex);
  if (!norm) return;
  const prev = cachedObservedHostPolarity[toneKey];
  cachedObservedHostPolarity[toneKey] = {
    bg: prev?.bg || '',
    fg: prev?.fg || '',
    card: prev?.card || '',
    border: prev?.border || '',
    accent: norm,
    observed: Boolean(prev?.observed)
  };
}

const THEME_TOKEN_CACHE_SCHEMA_VER = 1;
const THEME_TOKEN_STORAGE_KEY = 'ag_theme_token_cache_v1';
const THEME_TOKEN_L1_MAX = 64;
const THEME_TOKEN_L2_MAX = 48;

// Built-in catalog of all 17 official Antigravity themes (21 mode variants) for O(1) warm pre-caching.
const BUILTIN_HOST_THEME_PRESETS = Object.freeze([
  { id: 'stock-dark', mode: 'dark', seeds: { background: '#181818' } },
  { id: 'stock-light', mode: 'light', seeds: { background: '#ffffff' } },
  { id: 'default-dark', mode: 'dark', seeds: { background: '#181818', foreground: '#ececef' } },
  { id: 'default-dark-zinc', mode: 'dark', seeds: { background: '#181818', foreground: '#f4f4f5' } },
  { id: 'default-light', mode: 'light', seeds: { background: '#ffffff', foreground: '#18181b' } },
  { id: 'default-light-ink', mode: 'light', seeds: { background: '#ffffff', foreground: '#1c1d22' } },
  { id: 'legacy-dark', mode: 'dark', seeds: { background: '#1e1e1e', foreground: '#d4d4d4', card: '#252526', border: '#3c3c3c' } },
  { id: 'legacy-light', mode: 'light', seeds: { background: '#f8f9fa', foreground: '#212529', card: '#eef1f4', border: '#dee2e6' } },
  { id: 'catppuccin-dark', mode: 'dark', seeds: { background: '#1e1e2e', foreground: '#cdd6f4', card: '#313244', border: '#45475a' } },
  { id: 'catppuccin-light', mode: 'light', seeds: { background: '#eff1f5', foreground: '#4c4f69', card: '#e6e9ef', border: '#ccd0da' } },
  { id: 'everforest-dark', mode: 'dark', seeds: { background: '#2d353b', foreground: '#d3c6aa', card: '#343f44', border: '#475258' } },
  { id: 'everforest-light', mode: 'light', seeds: { background: '#fdf6e3', foreground: '#5c6a72', card: '#f4f0d9', border: '#e0dcc7' } },
  { id: 'gruvbox-material-dark', mode: 'dark', seeds: { background: '#282828', foreground: '#d4be98', card: '#32302f', border: '#504945' } },
  { id: 'gruvbox-material-light', mode: 'light', seeds: { background: '#fbf1c7', foreground: '#654735', card: '#f2e5bc', border: '#d5c4a1' } },
  { id: 'one-light', mode: 'light', seeds: { background: '#fafafa', foreground: '#383a42', card: '#f0f0f1', border: '#dbdbdc' } },
  { id: 'solarized-light', mode: 'light', seeds: { background: '#fdf6e3', foreground: '#657b83', card: '#eee8d5', border: '#d3cbb7' } },
  { id: 'dracula', mode: 'dark', seeds: { background: '#282a36', foreground: '#f8f8f2', card: '#343746', border: '#44475a' } },
  { id: 'monokai', mode: 'dark', seeds: { background: '#272822', foreground: '#f8f8f2', card: '#34352d', border: '#49483e' } },
  { id: 'nord', mode: 'dark', seeds: { background: '#2e3440', foreground: '#d8dee9', card: '#3b4252', border: '#4c566a88' } },
  { id: 'one-dark-pro', mode: 'dark', seeds: { background: '#282c34', foreground: '#abb2bf', card: '#2f343f', border: '#3e4451' } },
  { id: 'solarized-dark', mode: 'dark', seeds: { background: '#002b36', foreground: '#93a1a1', card: '#073642', border: '#586e75' } },
  { id: 'tokyo-night', mode: 'dark', seeds: { background: '#1a1b26', foreground: '#c0caf5', card: '#24283b', border: '#414868' } },
  { id: 'vesper', mode: 'dark', seeds: { background: '#101010', foreground: '#ffffff', card: '#1c1c1c', border: '#2a2a2a' } }
]);

const _themeSurfaceTokenL1 = _createColorLruCache(THEME_TOKEN_L1_MAX);
let _themeTokenL2Loaded = false;
let _themeTokenL2SurfaceMap = new Map();
let _themeTokenL2AccentMap = new Map();
let _themeTokenL2PersistTimer = null;
const _themeTokenSwrQueuedKeys = new Set();
const _themeTokenCacheStats = {
  l1Hits: 0,
  l2Hits: 0,
  misses: 0,
  swrChecks: 0,
  swrRefreshes: 0,
  accentL1Hits: 0,
  accentL2Hits: 0,
  accentMisses: 0,
  persistWrites: 0
};

function _isValidCachedSurfaceTokens(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const reqHex = ['bg', 'rawHostBg', 'fg', 'card', 'surface', 'inset', 'elevated', 'popoverBg', 'rowBg', 'controlBorder', 'secondary', 'muted', 'placeholder'];
  for (let i = 0; i < reqHex.length; i++) {
    if (typeof obj[reqHex[i]] !== 'string' || !/^#[0-9a-f]{6}$/i.test(obj[reqHex[i]])) return false;
  }
  return typeof obj.border === 'string' && obj.border.length >= 4;
}

function _isValidCachedAccentTokens(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const reqHex = ['accent', 'fg', 'border', 'knob', 'text', 'softBg', 'onSoft'];
  for (let i = 0; i < reqHex.length; i++) {
    if (typeof obj[reqHex[i]] !== 'string' || !/^#[0-9a-f]{6}$/i.test(obj[reqHex[i]])) return false;
  }
  return Number.isFinite(obj.lum);
}

function _ensureThemeTokenL2Loaded() {
  if (_themeTokenL2Loaded) return;
  _themeTokenL2Loaded = true;
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(THEME_TOKEN_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== THEME_TOKEN_CACHE_SCHEMA_VER) return;
    if (Array.isArray(parsed.surfaces)) {
      for (const pair of parsed.surfaces) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        const [k, val] = pair;
        if (typeof k === 'string' && _isValidCachedSurfaceTokens(val)) {
          _themeTokenL2SurfaceMap.set(k, Object.freeze({ ...val }));
        }
      }
    }
    if (Array.isArray(parsed.accents)) {
      for (const pair of parsed.accents) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        const [k, val] = pair;
        if (typeof k === 'string' && _isValidCachedAccentTokens(val)) {
          _themeTokenL2AccentMap.set(k, Object.freeze({ ...val }));
        }
      }
    }
  } catch { }
}

function _persistThemeTokenL2Now() {
  _themeTokenL2PersistTimer = null;
  try {
    if (typeof localStorage === 'undefined') return;
    const payload = {
      v: THEME_TOKEN_CACHE_SCHEMA_VER,
      surfaces: Array.from(_themeTokenL2SurfaceMap.entries()).slice(-THEME_TOKEN_L2_MAX),
      accents: Array.from(_themeTokenL2AccentMap.entries()).slice(-THEME_TOKEN_L2_MAX)
    };
    localStorage.setItem(THEME_TOKEN_STORAGE_KEY, JSON.stringify(payload));
    _themeTokenCacheStats.persistWrites += 1;
  } catch { }
}

function _scheduleThemeTokenL2Persist() {
  if (typeof localStorage === 'undefined') return;
  if (_themeTokenL2PersistTimer != null) return;
  if (typeof setTimeout === 'function') {
    _themeTokenL2PersistTimer = setTimeout(_persistThemeTokenL2Now, 120);
  } else {
    _persistThemeTokenL2Now();
  }
}

function _putThemeSurfaceTokenL2(key, frozenTokens) {
  _ensureThemeTokenL2Loaded();
  if (_themeTokenL2SurfaceMap.has(key)) _themeTokenL2SurfaceMap.delete(key);
  else if (_themeTokenL2SurfaceMap.size >= THEME_TOKEN_L2_MAX) {
    const oldest = _themeTokenL2SurfaceMap.keys().next().value;
    _themeTokenL2SurfaceMap.delete(oldest);
  }
  _themeTokenL2SurfaceMap.set(key, frozenTokens);
  _scheduleThemeTokenL2Persist();
}

function _putThemeAccentTokenL2(key, frozenTokens) {
  _ensureThemeTokenL2Loaded();
  if (_themeTokenL2AccentMap.has(key)) _themeTokenL2AccentMap.delete(key);
  else if (_themeTokenL2AccentMap.size >= THEME_TOKEN_L2_MAX) {
    const oldest = _themeTokenL2AccentMap.keys().next().value;
    _themeTokenL2AccentMap.delete(oldest);
  }
  _themeTokenL2AccentMap.set(key, frozenTokens);
  _scheduleThemeTokenL2Persist();
}

function _getThemeSurfaceTokenL2(key) {
  _ensureThemeTokenL2Loaded();
  if (!_themeTokenL2SurfaceMap.has(key)) return _COLOR_LRU_MISS;
  const val = _themeTokenL2SurfaceMap.get(key);
  _themeTokenL2SurfaceMap.delete(key);
  _themeTokenL2SurfaceMap.set(key, val);
  return val;
}

function _getThemeAccentTokenL2(key) {
  _ensureThemeTokenL2Loaded();
  if (!_themeTokenL2AccentMap.has(key)) return _COLOR_LRU_MISS;
  const val = _themeTokenL2AccentMap.get(key);
  _themeTokenL2AccentMap.delete(key);
  _themeTokenL2AccentMap.set(key, val);
  return val;
}

function getThemeTokenCacheStats() {
  return {
    ..._themeTokenCacheStats,
    l1SurfaceSize: _themeSurfaceTokenL1.size,
    l2SurfaceSize: _themeTokenL2SurfaceMap.size,
    l1AccentSize: _lruAccentTokens.size,
    l2AccentSize: _themeTokenL2AccentMap.size,
    themeFilesSig: hostThemeFilesSig
  };
}

function resetThemeTokenCacheForTest(opts = {}) {
  _themeSurfaceTokenL1.clear();
  _lruAccentTokens.clear();
  _lruSolveContrast.clear();
  _themeTokenSwrQueuedKeys.clear();
  cachedObservedHostPolarity = { dark: null, light: null };
  pendingHostThemeFlip = null;
  if (_themeTokenL2PersistTimer != null) {
    try { clearTimeout(_themeTokenL2PersistTimer); } catch { }
    _themeTokenL2PersistTimer = null;
  }
  if (!opts.keepL2Memory) {
    _themeTokenL2SurfaceMap.clear();
    _themeTokenL2AccentMap.clear();
    _themeTokenL2Loaded = false;
  }
  if (opts.clearStorage) {
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(THEME_TOKEN_STORAGE_KEY); } catch { }
  }
  if (!opts.keepStats) {
    for (const k of Object.keys(_themeTokenCacheStats)) _themeTokenCacheStats[k] = 0;
  }
}

function _surfaceTokensEqual(a, b) {
  if (!a || !b) return false;
  const keys = ['bg', 'rawHostBg', 'themedBg', 'fg', 'card', 'panelCard', 'surface', 'panelSurface', 'inset', 'panelInset', 'elevated', 'panelElevated', 'popoverBg', 'rowBg', 'border', 'controlBorder', 'secondary', 'muted', 'placeholder'];
  for (let i = 0; i < keys.length; i++) {
    if (a[keys[i]] !== b[keys[i]]) return false;
  }
  return true;
}

function _scheduleThemeTokenSwrCheck(tokenKey, computeArgs, cachedTokens) {
  if (_themeTokenSwrQueuedKeys.has(tokenKey)) return;
  _themeTokenSwrQueuedKeys.add(tokenKey);
  const runCheck = () => {
    _themeTokenSwrQueuedKeys.delete(tokenKey);
    if (typeof state !== 'undefined' && state?.disposed) return;
    if (typeof isThemeTransitionActive !== 'undefined' && isThemeTransitionActive) {
      if (typeof setTimeout === 'function') setTimeout(() => _scheduleThemeTokenSwrCheck(tokenKey, computeArgs, cachedTokens), 250);
      return;
    }
    _themeTokenCacheStats.swrChecks += 1;
    const fresh = _computeHostThemeSurfaceTokensUncached(computeArgs);
    if (!_surfaceTokensEqual(fresh, cachedTokens)) {
      _themeTokenCacheStats.swrRefreshes += 1;
      _themeSurfaceTokenL1.set(tokenKey, fresh);
      _putThemeSurfaceTokenL2(tokenKey, fresh);
      _persistThemeTokenL2Now();
      // Only push refreshed tokens to DOM if the user is STILL on the same polarity;
      // never overwrite an active opposite-polarity theme when an idle SWR check finishes late.
      try {
        const activeLightNow = resolveTheme() === 'light';
        if (activeLightNow === Boolean(computeArgs.light)) {
          const s = syncHostThemeSurfaceCssVars(activeLightNow, { suppressEvent: true });
          if (s.changed) {
            lastCommittedTokenSig = s.tokenSig;
            syncHostAccentCssVar({ force: true, _surfaceTokens: s });
            syncFspRootToneClassesFast(activeLightNow);
            const activeThemeNow = activeLightNow ? 'light' : 'dark';
            const paletteSig = buildPaletteEventSig(s.tokenSig, lastAppliedHostAccentSig, activeThemeNow);
            dispatchHostThemePaletteChangeOnce({
              sig: paletteSig,
              tokenSig: s.tokenSig,
              tokens: s,
              isLight: activeLightNow,
              activeTheme: activeThemeNow
            });
            notifyFspThemeOnly(activeThemeNow, paletteSig, { tokens: s });
          }
        }
      } catch { }
    }
  };
  try {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(runCheck, { timeout: 600 });
    } else if (typeof setTimeout === 'function') {
      setTimeout(runCheck, 250);
    }
  } catch { }
}

function normalizeThemeBorder(value) {
  const color = normalizeHex(value);
  if (!color) return null;
  const raw = value.trim();
  if (/^#(?:[\da-f]{4}|[\da-f]{8})$/i.test(raw)) return raw.toLowerCase();
  const alpha = raw.match(/(?:\/|^(?:rgba?|hsla?)\([^,]+,[^,]+,[^,]+,)\s*([+\d.]+%?)\s*\)$/i);
  const opacity = parseCssAlpha(alpha?.[1]);
  return opacity < 1 ? color + Math.round(opacity * 255).toString(16).padStart(2, '0') : color;
}

function normalizeIncomingSeedDict(rawBag) {
  if (!rawBag || typeof rawBag !== 'object') return null;
  const pick = (v) => (typeof v === 'string' ? normalizeHex(v) : null);
  const fgOverride = pick(rawBag.foregroundOverride);
  const fgBase = pick(rawBag.foreground);
  return {
    preset: typeof rawBag.preset === 'string' && rawBag.preset.trim() ? rawBag.preset.trim() : null,
    background: pick(rawBag.background),
    backgroundSource: rawBag.backgroundSource === 'app_storage' ? 'app_storage' : null,
    foreground: fgOverride || fgBase || null,
    foregroundOverride: fgOverride,
    primary: pick(rawBag.primary),
    primaryForegroundOverride: pick(rawBag.primaryForegroundOverride),
    card: pick(rawBag.card),
    sidebar: pick(rawBag.sidebar),
    border: normalizeThemeBorder(rawBag.border),
    cardBorder: normalizeThemeBorder(rawBag.cardBorder)
  };
}

try {
  const bootThemeCfg = (typeof window !== 'undefined' && (window.__AGHostThemeConfig || window.__AGContextMeterSettings?.hostThemeConfig))
    || (typeof globalThis !== 'undefined' && (globalThis.__AGHostThemeConfig || globalThis.__AGContextMeterSettings?.hostThemeConfig))
    || null;
  if (bootThemeCfg && typeof bootThemeCfg === 'object') {
    cachedHostThemeSeeds = {
      dark: normalizeIncomingSeedDict(bootThemeCfg.seedsDark),
      light: normalizeIncomingSeedDict(bootThemeCfg.seedsLight)
    };
    lastAppliedHostSeedsSig = JSON.stringify({ d: cachedHostThemeSeeds.dark, l: cachedHostThemeSeeds.light });
  }
} catch { }

function isColorMatchingThemeTone(hexColor, isLight) {
  const norm = normalizeHex(hexColor);
  if (!norm) return false;
  const lum = parseRgbLuminance(norm);
  if (lum == null) return true;
  return isLight ? lum > 0.45 : lum <= 0.55;
}

function getActiveHostThemeSeeds(isLight) {
  try {
    const liveGlobal = (typeof window !== 'undefined' && window.__AGHostThemeConfig)
      || (typeof globalThis !== 'undefined' && globalThis.__AGHostThemeConfig)
      || null;
    if (liveGlobal && typeof liveGlobal === 'object') {
      const rawSide = isLight ? liveGlobal.seedsLight : liveGlobal.seedsDark;
      const parsedSide = normalizeIncomingSeedDict(rawSide);
      if (parsedSide) {
        if (isLight) cachedHostThemeSeeds.light = parsedSide;
        else cachedHostThemeSeeds.dark = parsedSide;
      }
    }
  } catch { }
  return isLight ? cachedHostThemeSeeds.light : cachedHostThemeSeeds.dark;
}

function isStockHostSurface(hex) {
  const rgb = _hexToRgbReadonly(hex);
  if (!rgb) return false;
  const lo = Math.min(rgb.r, rgb.g, rgb.b);
  const hi = Math.max(rgb.r, rgb.g, rgb.b);
  return hi - lo <= 4 && (hi <= 30 || lo >= 250);
}

const _HOST_STYLE_SNAP_KEYS = Object.freeze([
  '--background', '--editor-background', '--vscode-editor-background',
  '--sidebar', '--vscode-sideBar-background', '--vscode-panel-background', '--vscode-editorWidget-background',
  '--foreground', '--editor-foreground', '--vscode-foreground',
  '--card', '--card-border', '--border', '--vscode-editorWidget-border', '--vscode-panel-border',
  '--ag-accent-override', '--primary', '--color-primary',
  '--accent', '--color-accent', '--vscode-button-background', '--vscode-focusBorder',
  '--brand-accent', '--vscode-textLink-foreground', '--ring'
]);

function _snapshotComputedStyleOnce(node) {
  if (!node || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return null;
  try {
    const cs = window.getComputedStyle(node);
    if (!cs) return null;
    const map = Object.create(null);
    for (let i = 0; i < _HOST_STYLE_SNAP_KEYS.length; i++) {
      const k = _HOST_STYLE_SNAP_KEYS[i];
      map[k] = cs.getPropertyValue?.(k) || '';
    }
    const backgroundColor = cs.backgroundColor || '';
    const color = cs.color || '';
    return {
      backgroundColor,
      color,
      getPropertyValue(k) {
        return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : (cs.getPropertyValue?.(k) || '');
      }
    };
  } catch {
    return null;
  }
}

function _readHostRootStylePair() {
  const docEl = typeof document !== 'undefined' ? (document.documentElement || null) : null;
  const bodyEl = typeof document !== 'undefined' ? (document.body || null) : null;
  let csDocCache = undefined;
  let csBodyCache = undefined;
  return {
    docEl,
    bodyEl,
    get csDoc() {
      if (csDocCache === undefined) csDocCache = _snapshotComputedStyleOnce(docEl);
      return csDocCache;
    },
    get csBody() {
      if (csBodyCache === undefined) csBodyCache = _snapshotComputedStyleOnce(bodyEl);
      return csBodyCache;
    }
  };
}

// 帧级宿主主题采样缓存：同一渲染帧内复用宿主样式计算结果，消除写后同步 getComputedStyle 风暴
const _hostThemeProbeCache = {
  dirty: true,
  fastSig: '',
  expiresAtMs: 0,
  rafClearId: null,
  csDoc: null,
  csBody: null,
  systemTheme: null,
  zeroBg: Object.create(null),
  surfaceRaw: Object.create(null),
  hostAccent: Object.create(null)
};
let _hostThemeSeedsRefToken = 0;
let _internalRootStyleWriteDepth = 0;
let _lastHostInlineStyleSig = '';
let _lastAppliedFullThemeSig = '';
let _themeObserverRafId = null;
let _headStyleRafId = null;
let _themeModePersistTimer = null;
let _themeModePersistSeq = 0;

function invalidateHostThemeProbeCache() {
  _hostThemeProbeCache.dirty = true;
  _hostThemeProbeCache.fastSig = '';
  _hostThemeProbeCache.expiresAtMs = 0;
  _hostThemeProbeCache.csDoc = null;
  _hostThemeProbeCache.csBody = null;
  _hostThemeProbeCache.systemTheme = null;
  _hostThemeProbeCache.zeroBg = Object.create(null);
  _hostThemeProbeCache.surfaceRaw = Object.create(null);
  _hostThemeProbeCache.hostAccent = Object.create(null);
}

function readFastInlineThemeSig() {
  try {
    const docEl = typeof document !== 'undefined' ? document.documentElement : null;
    const bodyEl = typeof document !== 'undefined' ? document.body : null;
    const ds = docEl?.style;
    const bs = bodyEl?.style;
    const g = (st, prop) => (st?.getPropertyValue ? (st.getPropertyValue(prop) || '') : '');
    const liveGlobal = (typeof window !== 'undefined' && window.__AGHostThemeConfig)
      || (typeof globalThis !== 'undefined' && globalThis.__AGHostThemeConfig)
      || null;
    const liveStamp = liveGlobal
      ? `${liveGlobal.mode || ''}:${liveGlobal.accentLight || ''}:${liveGlobal.accentDark || ''}:${liveGlobal.seedsDark?.background || ''}:${liveGlobal.seedsLight?.background || ''}`
      : '';
    return [
      currentThemeMode,
      _hostThemeSeedsRefToken,
      liveStamp,
      cachedHostThemeConfigAccent.light || '',
      cachedHostThemeConfigAccent.dark || '',
      docEl?.getAttribute?.('data-theme') || '',
      docEl?.getAttribute?.('data-agy-theme') || '',
      docEl?.className || '',
      ds?.colorScheme || '',
      g(ds, '--background'),
      g(ds, '--editor-background'),
      g(ds, '--vscode-editor-background'),
      g(ds, '--foreground'),
      g(ds, '--editor-foreground'),
      g(ds, '--card'),
      g(ds, '--card-border'),
      g(ds, '--border'),
      g(ds, '--sidebar'),
      g(ds, '--ag-accent-override'),
      g(ds, '--primary'),
      g(ds, '--color-primary'),
      g(ds, '--accent'),
      g(ds, '--color-accent'),
      g(ds, '--vscode-button-background'),
      g(ds, '--vscode-focusBorder'),
      g(ds, '--brand-accent'),
      g(ds, '--vscode-textLink-foreground'),
      g(ds, '--ring'),
      g(ds, 'background-color'),
      bodyEl?.getAttribute?.('data-theme') || '',
      bodyEl?.getAttribute?.('data-agy-theme') || '',
      bodyEl?.className || '',
      g(bs, '--background'),
      g(bs, '--foreground'),
      g(bs, '--primary'),
      g(bs, '--border'),
      g(bs, 'background-color')
    ].join('\x1f');
  } catch {
    return '';
  }
}

function ensureHostThemeFrameCache() {
  const now = Date.now();
  const sig = readFastInlineThemeSig();
  if (!_hostThemeProbeCache.dirty && _hostThemeProbeCache.fastSig === sig && now <= _hostThemeProbeCache.expiresAtMs) {
    return _hostThemeProbeCache;
  }
  _hostThemeProbeCache.dirty = false;
  _hostThemeProbeCache.fastSig = sig;
  _hostThemeProbeCache.expiresAtMs = now + 16;
  _hostThemeProbeCache.systemTheme = null;
  _hostThemeProbeCache.zeroBg = Object.create(null);
  _hostThemeProbeCache.surfaceRaw = Object.create(null);
  _hostThemeProbeCache.hostAccent = Object.create(null);
  _hostThemeProbeCache.csDoc = null;
  _hostThemeProbeCache.csBody = null;
  try {
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function' && typeof document !== 'undefined') {
      const docEl = document.documentElement;
      const bodyEl = document.body;
      _hostThemeProbeCache.csDoc = docEl ? window.getComputedStyle(docEl) : null;
      _hostThemeProbeCache.csBody = bodyEl ? window.getComputedStyle(bodyEl) : null;
    }
  } catch { }
  if (_hostThemeProbeCache.rafClearId == null) {
    _hostThemeProbeCache.rafClearId = 'microtask';
    Promise.resolve().then(() => {
      _hostThemeProbeCache.rafClearId = null;
      invalidateHostThemeProbeCache();
    });
  }
  return _hostThemeProbeCache;
}

function primeHostThemeProbeFrameCache(isLightHint) {
  const fc = ensureHostThemeFrameCache();
  try {
    const isLight = typeof isLightHint === 'boolean' ? isLightHint : (resolveTheme() === 'light');
    getHostZeroLevelBg(isLight, { ignoreCustom: true });
    resolveHostAccentColor();
  } catch { }
  return fc;
}

function getHostZeroLevelBg(isLight, opts = {}) {
  if (!opts?.ignoreCustom) {
    const userPanelBg = normalizeHex(customColors.panelBg);
    if (userPanelBg) return userPanelBg;
  }
  const useFrameCache = !opts?._awaitingHostPolarityFlip && !opts?.chatCanvasBg;
  const lightKey = isLight ? '1' : '0';
  const frameCache = ensureHostThemeFrameCache();
  if (useFrameCache && frameCache.zeroBg[lightKey] !== undefined) {
    return frameCache.zeroBg[lightKey];
  }
  const cacheAndReturn = (val) => {
    if (useFrameCache) frameCache.zeroBg[lightKey] = val;
    return val;
  };
  const fallback = isLight ? '#ffffff' : '#181818';
  const themeSeeds = opts?._seeds !== undefined ? opts._seeds : getActiveHostThemeSeeds(Boolean(isLight));
  const seedBg = themeSeeds?.background && isColorMatchingThemeTone(themeSeeds.background, Boolean(isLight))
    ? themeSeeds.background : null;
  if (seedBg && themeSeeds.backgroundSource !== 'app_storage') return cacheAndReturn(seedBg);
  if (opts?._awaitingHostPolarityFlip) {
    const obsBg = normalizeHex(cachedObservedHostPolarity?.[isLight ? 'light' : 'dark']?.bg || '');
    if (obsBg && isColorMatchingThemeTone(obsBg, Boolean(isLight))) return obsBg;
    if (seedBg) return seedBg;
    if (themeSeeds?.sidebar && isColorMatchingThemeTone(themeSeeds.sidebar, Boolean(isLight))) {
      return themeSeeds.sidebar;
    }
    return fallback;
  }
  try {
    if (typeof document !== 'undefined') {
      const pair = opts?._stylePair || null;
      const docEl = pair ? pair.docEl : document.documentElement;
      const bodyEl = pair ? pair.bodyEl : document.body;
      // Fast inline-first check avoids forced getComputedStyle recalc when host writes --background inline.
      const inlineCandidates = [
        docEl?.style?.getPropertyValue?.('--background')?.trim(),
        bodyEl?.style?.getPropertyValue?.('--background')?.trim()
      ].filter(Boolean);
      let neutralBg = null;
      for (const raw of inlineCandidates) {
        const norm = normalizeHex(raw);
        if (!norm || !isColorMatchingThemeTone(norm, Boolean(isLight))) continue;
        if (!isStockHostSurface(norm)) return cacheAndReturn(norm);
        neutralBg ||= norm;
      }
      if (pair || (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function')) {
        const csDoc = pair ? pair.csDoc : frameCache.csDoc;
        const csBody = pair ? pair.csBody : frameCache.csBody;
        const varCandidates = [
          csDoc?.getPropertyValue?.('--background')?.trim(),
          csBody?.getPropertyValue?.('--background')?.trim(),
          csDoc?.getPropertyValue?.('--editor-background')?.trim(),
          csDoc?.getPropertyValue?.('--vscode-editor-background')?.trim(),
          csBody?.backgroundColor?.trim(),
          csDoc?.backgroundColor?.trim()
        ].filter(Boolean);
        for (const raw of varCandidates) {
          const norm = normalizeHex(raw);
          if (!norm || !isColorMatchingThemeTone(norm, Boolean(isLight))) continue;
          if (!isStockHostSurface(norm)) return cacheAndReturn(norm);
          neutralBg ||= norm;
        }
        const liveChatBg = normalizeHex(opts?.chatCanvasBg);
        if (liveChatBg && !isStockHostSurface(liveChatBg) && isColorMatchingThemeTone(liveChatBg, Boolean(isLight))) {
          return cacheAndReturn(liveChatBg);
        }
        if (neutralBg) return cacheAndReturn(neutralBg);
        // 向上沿宿主祖先链查找非透明真实背景色（复用已知 body/doc 样式并限制最大深度避免重排风暴）
        let cur = (typeof host !== 'undefined' && host?.parentElement) || bodyEl;
        let hops = 0;
        while (cur && hops < 12) {
          const stCur = cur === bodyEl ? csBody : (cur === docEl ? csDoc : window.getComputedStyle(cur));
          const bgRaw = stCur?.backgroundColor?.trim();
          const norm = normalizeHex(bgRaw);
          if (norm && isColorMatchingThemeTone(norm, Boolean(isLight))) {
            return cacheAndReturn(norm);
          }
          cur = cur.parentElement;
          hops++;
        }
        for (const extraVar of ['--sidebar', '--vscode-sideBar-background', '--vscode-panel-background', '--vscode-editorWidget-background']) {
          const extra = normalizeHex(csDoc?.getPropertyValue?.(extraVar));
          if (!seedBg && extra && isColorMatchingThemeTone(extra, Boolean(isLight))) return cacheAndReturn(extra);
        }
      }
    }
  } catch { }
  const liveChatFallback = normalizeHex(opts?.chatCanvasBg);
  if (liveChatFallback && !isStockHostSurface(liveChatFallback) && isColorMatchingThemeTone(liveChatFallback, Boolean(isLight))) {
    return cacheAndReturn(liveChatFallback);
  }
  if (seedBg) return cacheAndReturn(seedBg);
  if (themeSeeds?.sidebar && isColorMatchingThemeTone(themeSeeds.sidebar, Boolean(isLight))) {
    return cacheAndReturn(themeSeeds.sidebar);
  }
  return cacheAndReturn(fallback);
}

function prefersDarkPanelInk(bg) {
  return computeContrastRatio(bg, '#000000') >= computeContrastRatio(bg, '#ffffff');
}

function solveContrastColor(preferredHex, targetAnchorHex, surfaces, minRatio = 4.5) {
  const safePref = normalizeHex(preferredHex);
  const primaryAnchor = normalizeHex(targetAnchorHex) || '#ffffff';
  if (!safePref) return primaryAnchor;
  const rawList = Array.isArray(surfaces) ? surfaces : [surfaces];
  const surfaceSet = new Set();
  for (let i = 0; i < rawList.length; i++) {
    const norm = normalizeHex(rawList[i]);
    if (norm) surfaceSet.add(norm);
  }
  if (surfaceSet.size === 0) return safePref;
  const surfaceList = Array.from(surfaceSet);
  const sortedKeyPart = surfaceList.length > 1 ? surfaceList.slice().sort().join(',') : surfaceList[0];
  const cacheKey = `${safePref}|${primaryAnchor}|${minRatio}|${sortedKeyPart}`;
  const hit = _lruSolveContrast.get(cacheKey);
  if (hit !== _COLOR_LRU_MISS) return hit;

  const worstRatio = (hex) => {
    let min = Infinity;
    for (let i = 0; i < surfaceList.length; i++) {
      const r = computeContrastRatio(hex, surfaceList[i]);
      if (r < min) min = r;
    }
    return min;
  };
  if (worstRatio(safePref) >= minRatio) return _lruSolveContrast.set(cacheKey, safePref);
  const trySolveToward = (anchorHex) => {
    const anchor = normalizeHex(anchorHex);
    if (!anchor) return null;
    if (worstRatio(anchor) < minRatio) return null;
    let lo = 0;
    let hi = 1;
    let best = anchor;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const cand = interpolateHex(safePref, anchor, mid);
      if (worstRatio(cand) >= minRatio) {
        best = cand;
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return best;
  };
  const primarySolved = trySolveToward(primaryAnchor);
  if (primarySolved) return _lruSolveContrast.set(cacheKey, primarySolved);
  const altAnchor = primaryAnchor === '#ffffff' ? '#000000' : '#ffffff';
  const altSolved = trySolveToward(altAnchor);
  if (altSolved) return _lruSolveContrast.set(cacheKey, altSolved);
  // Choose whichever pole yields the maximum worst-case contrast across all surfaces.
  const poleResult = worstRatio('#ffffff') >= worstRatio('#000000') ? '#ffffff' : '#000000';
  return _lruSolveContrast.set(cacheKey, poleResult);
}

function computeHexChroma(hexColor) {
  const rgb = hexToRgb(normalizeHex(hexColor));
  if (!rgb) return 0;
  return Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);
}

function _computeHostThemeSurfaceTokensUncached(args) {
  const { rawHostBg, customPanelBg, effectiveBg, fgInput, cardInput, borderInput, seedBgMatchesRaw, hasSeedPanelSurface } = args;
  let fg = fgInput;
  let card = cardInput;
  let border = borderInput;
  // The host background is also used outside the panel. Keep it intact when
  // choosing legible text, cards and dividers for a user-selected surface.
  const overridden = effectiveBg !== rawHostBg;
  const paper = prefersDarkPanelInk(effectiveBg);
  const ink = paper ? '#000000' : '#ffffff';
  const readable = (preferred, bg) => {
    if (preferred && computeContrastRatio(preferred, bg) >= 4.5
        && (!customPanelBg || prefersDarkPanelInk(preferred) !== paper)) return preferred;
    const base = paper ? '#18181b' : '#ececef';
    return computeContrastRatio(base, bg) >= 4.5 ? base : ink;
  };
  fg = readable(fg, effectiveBg);
  const bgLum = parseRgbLuminance(effectiveBg);
  const bgChroma = computeHexChroma(effectiveBg);
  // Only pure neutral near-white canvases (chroma <= 6 && lum > 0.96) use crisp white elevation;
  // tinted light themes (e.g. Gruvbox Material Light #f9f5d7, Solarized Light #faf4e5, Everforest Light #f8f0dc,
  // or third-party pastel themes) preserve 80-86% of their canvas hue/warmth without stark white bleaching.
  const isNeutralNearWhite = paper && bgChroma <= 6 && bgLum != null && bgLum > 0.96;
  const isTintedLight = paper && !isNeutralNearWhite;
  const hostCardWasBleached = Boolean(
    isTintedLight && card && bgChroma > 10 && computeHexChroma(card) <= 4 && (parseRgbLuminance(card) || 0) > 0.96
  );
  if (overridden || !card || hostCardWasBleached || computeContrastRatio(card, fg) < 4.5) {
    const tinted = isTintedLight
      ? interpolateHex(effectiveBg, fg, 0.03)
      : interpolateHex(effectiveBg, ink, paper ? 0.025 : 0.04);
    card = computeContrastRatio(tinted, fg) >= 4.5 ? tinted : effectiveBg;
  }
  const pickReadableSurface = (candidate, fallback) =>
    candidate && computeContrastRatio(candidate, fg) >= 4.5 ? candidate : fallback;
  // Chroma-aware & three-zone luminance surface stratification (zero theme-name hardcoding):
  // - deep dark (L < 0.045): lift surfaces gently above dark canvas
  // - mid-dark / haze-slate trap (L >= 0.045): cap white lift to avoid washed-out gray popovers
  // - neutral near-white light (chroma <= 6 && lum > 0.96): crisp white elevation with subtle cool inset
  // - tinted / warm light (chroma > 6 or non-stock paper): hue-preserving elevation (<=18% white lift) & fg-tinted inset/rows
  const bgRelLum = computeSrgbRelativeLuminance(effectiveBg);
  const isMidDarkTrap = !paper && bgRelLum >= 0.045;
  const surface = pickReadableSurface(
    interpolateHex(card, fg, isTintedLight ? 0.035 : (paper ? 0.04 : (isMidDarkTrap ? 0.035 : 0.06))),
    card
  );
  const insetRaw = paper
    ? (isNeutralNearWhite
      ? interpolateHex(effectiveBg, '#000000', 0.035)
      : interpolateHex(effectiveBg, fg, 0.055))
    : (bgLum != null && bgLum < 0.05
      ? interpolateHex(effectiveBg, '#ffffff', 0.04)
      : interpolateHex(effectiveBg, '#000000', 0.18));
  const inset = pickReadableSurface(insetRaw, effectiveBg);
  const elevatedRaw = paper
    ? (isNeutralNearWhite ? '#ffffff' : interpolateHex(effectiveBg, '#ffffff', 0.16))
    : (isMidDarkTrap ? interpolateHex(card, '#000000', 0.06) : interpolateHex(card, '#ffffff', 0.045));
  const elevated = pickReadableSurface(elevatedRaw, card);
  // Dedicated opaque popover and inner row surfaces for floating menus/pickers
  const popoverRaw = paper
    ? (bgChroma <= 4 ? '#ffffff' : interpolateHex(effectiveBg, '#ffffff', 0.18))
    : (isMidDarkTrap
      ? interpolateHex(effectiveBg, '#000000', 0.14)
      : interpolateHex(card, '#ffffff', bgRelLum < 0.01 ? 0.07 : 0.045));
  const popoverBg = pickReadableSurface(popoverRaw, card);
  const rowRaw = paper
    ? (isNeutralNearWhite
      ? interpolateHex(popoverBg, '#000000', 0.045)
      : interpolateHex(effectiveBg, fg, 0.065))
    : interpolateHex(popoverBg, '#ffffff', 0.055);
  const rowBg = pickReadableSurface(rowRaw, popoverBg);

  const allSurfaces = [effectiveBg, card, surface, inset, elevated, popoverBg, rowBg];
  fg = solveContrastColor(fg, ink, allSurfaces, 4.65);

  if (overridden || !border) border = interpolateHex(effectiveBg, fg, paper ? 0.14 : 0.16);
  const controlBorder = solveContrastColor(
    interpolateHex(effectiveBg, fg, paper ? 0.36 : 0.38),
    ink,
    [effectiveBg, card, surface, elevated, popoverBg, rowBg],
    3.15
  );
  const secondaryColor = solveContrastColor(
    interpolateHex(fg, effectiveBg, 0.16),
    ink,
    allSurfaces,
    4.7
  );
  const mutedColor = solveContrastColor(
    interpolateHex(fg, effectiveBg, 0.28),
    ink,
    allSurfaces,
    4.6
  );
  const placeholderColor = solveContrastColor(
    interpolateHex(fg, effectiveBg, 0.34),
    ink,
    [effectiveBg, card, surface, inset, elevated, popoverBg, rowBg],
    4.6
  );

  // Neutral root colors are ordinary fallbacks. They must not mask an opaque
  // conversation canvas or replace the default settings surface.
  const themedBg = seedBgMatchesRaw || !isStockHostSurface(rawHostBg) ? rawHostBg : '';
  const hasThemedPanel = Boolean(themedBg || customPanelBg || hasSeedPanelSurface);
  const panelCard = hasThemedPanel ? card : '';
  const panelSurface = hasThemedPanel ? surface : '';
  const panelInset = hasThemedPanel ? inset : '';
  const panelElevated = hasThemedPanel ? elevated : '';
  return Object.freeze({
    bg: effectiveBg,
    rawHostBg,
    themedBg,
    fg,
    card,
    panelCard,
    surface,
    panelSurface,
    inset,
    panelInset,
    elevated,
    panelElevated,
    popoverBg,
    rowBg,
    border,
    controlBorder,
    secondary: secondaryColor,
    muted: mutedColor,
    placeholder: placeholderColor
  });
}

function _finalizeSurfaceTokens(baseTokens, seedBgMatchesRaw, hasSeedPanelSurface, customPanelBg, cacheHit = false) {
  const rawHostBg = baseTokens.rawHostBg;
  const themedBg = seedBgMatchesRaw || !isStockHostSurface(rawHostBg) ? rawHostBg : '';
  const hasThemedPanel = Boolean(themedBg || customPanelBg || hasSeedPanelSurface);
  return {
    ...baseTokens,
    themedBg,
    panelCard: hasThemedPanel ? baseTokens.card : '',
    panelSurface: hasThemedPanel ? baseTokens.surface : '',
    panelInset: hasThemedPanel ? baseTokens.inset : '',
    panelElevated: hasThemedPanel ? baseTokens.elevated : '',
    cacheHit: Boolean(cacheHit)
  };
}

function warmBuiltinThemeTokenCache() {
  for (let i = 0; i < BUILTIN_HOST_THEME_PRESETS.length; i++) {
    const item = BUILTIN_HOST_THEME_PRESETS[i];
    const light = item.mode === 'light';
    const rawHostBg = normalizeHex(item.seeds.background) || (light ? '#ffffff' : '#181818');
    const fgInput = normalizeHex(item.seeds.foreground) || '';
    const cardInput = normalizeHex(item.seeds.card) || '';
    const borderInput = normalizeThemeBorder(item.seeds.border) || '';
    const borderVariants = borderInput ? [borderInput, ''] : [''];
    for (let b = 0; b < borderVariants.length; b++) {
      const bVal = borderVariants[b];
      const key = `v${THEME_TOKEN_CACHE_SCHEMA_VER}|${light ? 'L' : 'D'}|${rawHostBg}||${fgInput}|${cardInput}|${bVal}`;
      if (_themeSurfaceTokenL1.get(key) !== _COLOR_LRU_MISS) continue;
      const computed = _computeHostThemeSurfaceTokensUncached({
        light, rawHostBg, customPanelBg: '', effectiveBg: rawHostBg,
        fgInput, cardInput, borderInput: bVal || null,
        seedBgMatchesRaw: !isStockHostSurface(rawHostBg),
        hasSeedPanelSurface: Boolean(cardInput)
      });
      _themeSurfaceTokenL1.set(key, computed);
    }
  }
}

try {
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof requestIdleCallback === 'function') {
    requestIdleCallback(() => {
      try {
        if (typeof state === 'undefined' || !state?.disposed) warmBuiltinThemeTokenCache();
      } catch { }
    }, { timeout: 2000 });
  }
} catch { }

function resolveHostThemeSurfaceTokens(isLight, opts = {}) {
  const light = Boolean(isLight);
  const toneKey = light ? 'light' : 'dark';
  const targetTheme = toneKey;
  const awaitingFlip = isAwaitingHostPolarityFlip(targetTheme, opts);
  const seeds = getActiveHostThemeSeeds(light);
  const stylePair = opts?._stylePair || _readHostRootStylePair();
  const rawHostBg = getHostZeroLevelBg(light, {
    ignoreCustom: true,
    chatCanvasBg: opts?.chatCanvasBg,
    _seeds: seeds,
    _stylePair: stylePair,
    _awaitingHostPolarityFlip: awaitingFlip
  });
  const customPanelBg = normalizeHex(customColors.panelBg) || '';
  const effectiveBg = customPanelBg || rawHostBg;
  const observedSide = awaitingFlip ? cachedObservedHostPolarity?.[toneKey] : null;
  let fg = normalizeHex(seeds?.foregroundOverride || seeds?.foreground || '') || '';
  let card = normalizeHex(seeds?.card || seeds?.sidebar || '') || '';
  let border = seeds?.cardBorder || seeds?.border || '';
  if (awaitingFlip) {
    // Host DOM is still on the previous polarity while an async theme flip is in flight:
    // reuse previously observed same-polarity DOM tokens instead of letting opposite-polarity
    // --foreground / --border (e.g. dark #3a3a40) pollute the target theme.
    if (!fg && observedSide?.fg) fg = observedSide.fg;
    if (!card && observedSide?.card && isColorMatchingThemeTone(observedSide.card, light)) card = observedSide.card;
    if (!border && observedSide?.border) border = observedSide.border;
  } else {
    // Fast inline-style lookup before triggering lazy getComputedStyle snapshot.
    try {
      const docStyle = stylePair.docEl?.style;
      const bodyStyle = stylePair.bodyEl?.style;
      if (!fg) {
        for (const cand of [docStyle?.getPropertyValue?.('--foreground'), bodyStyle?.getPropertyValue?.('--foreground')]) {
          const n = normalizeHex(String(cand || '').trim());
          if (n) { fg = n; break; }
        }
      }
      if (!card) {
        for (const cand of [docStyle?.getPropertyValue?.('--card'), bodyStyle?.getPropertyValue?.('--card'), docStyle?.getPropertyValue?.('--sidebar')]) {
          const n = normalizeHex(String(cand || '').trim());
          if (n && isColorMatchingThemeTone(n, light)) { card = n; break; }
        }
      }
      if (!border) {
        for (const cand of [docStyle?.getPropertyValue?.('--card-border'), docStyle?.getPropertyValue?.('--border'), bodyStyle?.getPropertyValue?.('--border')]) {
          const n = normalizeThemeBorder(cand);
          if (!n) continue;
          const alpha = n.length === 9 ? parseInt(n.slice(-2), 16) / 255
            : n.length === 5 ? parseInt(n.slice(-1), 16) / 15 : 1;
          const line = interpolateHex(effectiveBg, normalizeHex(n), alpha);
          if (computeContrastRatio(line, effectiveBg) >= 1.1) { border = n; break; }
        }
      }
    } catch { }
    try {
      if ((!fg || !card || !border) && (stylePair.csDoc || stylePair.csBody)) {
        const csRoot = stylePair.csDoc || stylePair.csBody;
        const csBody = stylePair.csBody;
        if (!fg) {
          for (const cand of [
            csRoot?.getPropertyValue?.('--foreground'),
            csBody?.getPropertyValue?.('--foreground'),
            csRoot?.getPropertyValue?.('--editor-foreground'),
            csRoot?.getPropertyValue?.('--vscode-foreground'),
            csBody?.color
          ]) {
            const n = normalizeHex(String(cand || '').trim());
            if (n) { fg = n; break; }
          }
        }
        if (!card) {
          for (const cand of [
            csRoot?.getPropertyValue?.('--card'),
            csBody?.getPropertyValue?.('--card'),
            csRoot?.getPropertyValue?.('--sidebar'),
            csRoot?.getPropertyValue?.('--vscode-editorWidget-background'),
            csRoot?.getPropertyValue?.('--vscode-panel-background')
          ]) {
            const n = normalizeHex(String(cand || '').trim());
            if (n && isColorMatchingThemeTone(n, light)) { card = n; break; }
          }
        }
        if (!border) {
          for (const cand of [
            csRoot?.getPropertyValue?.('--card-border'),
            csRoot?.getPropertyValue?.('--border'),
            csBody?.getPropertyValue?.('--border'),
            csRoot?.getPropertyValue?.('--vscode-editorWidget-border'),
            csRoot?.getPropertyValue?.('--vscode-panel-border')
          ]) {
            const n = normalizeThemeBorder(cand);
            if (!n) continue;
            // Composite the actual line over this panel. The host may have the
            // opposite theme, e.g. a translucent white line on white.
            const alpha = n.length === 9 ? parseInt(n.slice(-2), 16) / 255
              : n.length === 5 ? parseInt(n.slice(-1), 16) / 15 : 1;
            const line = interpolateHex(effectiveBg, normalizeHex(n), alpha);
            if (computeContrastRatio(line, effectiveBg) >= 1.1) { border = n; break; }
          }
        }
      }
    } catch { }
    if (!customPanelBg && !opts?._skipObservedRecord) {
      try {
        if (getSystemTheme() === targetTheme) {
          recordObservedHostSurfacePolarity(toneKey, { bg: rawHostBg, fg, card, border });
        }
      } catch { }
    }
  }

  const seedBgMatchesRaw = Boolean(seeds?.background === rawHostBg && seeds.backgroundSource !== 'app_storage');
  const hasSeedPanelSurface = Boolean(seeds?.card || seeds?.sidebar);
  const tokenKey = `v${THEME_TOKEN_CACHE_SCHEMA_VER}|${light ? 'L' : 'D'}|${rawHostBg}|${customPanelBg}|${fg}|${card}|${border}`;
  const computeArgs = {
    light,
    rawHostBg,
    customPanelBg,
    effectiveBg,
    fgInput: fg,
    cardInput: card,
    borderInput: border || null,
    seedBgMatchesRaw,
    hasSeedPanelSurface
  };

  if (!opts.bypassCache) {
    const l1Hit = _themeSurfaceTokenL1.get(tokenKey);
    if (l1Hit !== _COLOR_LRU_MISS) {
      _themeTokenCacheStats.l1Hits += 1;
      return _finalizeSurfaceTokens(l1Hit, seedBgMatchesRaw, hasSeedPanelSurface, customPanelBg, true);
    }
    const l2Hit = _getThemeSurfaceTokenL2(tokenKey);
    if (l2Hit !== _COLOR_LRU_MISS) {
      _themeTokenCacheStats.l2Hits += 1;
      _themeSurfaceTokenL1.set(tokenKey, l2Hit);
      _scheduleThemeTokenSwrCheck(tokenKey, computeArgs, l2Hit);
      return _finalizeSurfaceTokens(l2Hit, seedBgMatchesRaw, hasSeedPanelSurface, customPanelBg, true);
    }
  }

  _themeTokenCacheStats.misses += 1;
  const computed = _computeHostThemeSurfaceTokensUncached(computeArgs);
  _themeSurfaceTokenL1.set(tokenKey, computed);
  _putThemeSurfaceTokenL2(tokenKey, computed);
  return _finalizeSurfaceTokens(computed, seedBgMatchesRaw, hasSeedPanelSurface, customPanelBg, false);
}

function syncHostThemeSurfaceCssVars(isLightOverride, opts = {}) {
  const isLight = typeof isLightOverride === 'boolean' ? isLightOverride : (resolveTheme() === 'light');
  const tokens = opts?._precomputedTokens || resolveHostThemeSurfaceTokens(isLight, opts);
  const vars = {
    '--ag-host-bg': tokens.rawHostBg,
    '--ag-host-theme-bg': tokens.themedBg,
    '--ag-host-fg': tokens.fg,
    '--ag-host-fg-secondary': tokens.secondary,
    '--ag-host-fg-muted': tokens.muted,
    '--ag-host-placeholder': tokens.placeholder,
    '--ag-host-card': tokens.card,
    '--ag-panel-card': tokens.panelCard,
    '--ag-host-surface': tokens.surface,
    '--ag-panel-surface': tokens.panelSurface,
    '--ag-host-surface-inset': tokens.inset,
    '--ag-panel-inset': tokens.panelInset,
    '--ag-host-surface-elevated': tokens.elevated,
    '--ag-panel-elevated': tokens.panelElevated,
    '--ag-panel-popover-bg': tokens.popoverBg,
    '--ag-panel-popover-fg': customColors.panelBg ? tokens.fg : '',
    '--ag-panel-popover-fg-secondary': customColors.panelBg ? tokens.secondary : '',
    '--ag-panel-popover-fg-muted': customColors.panelBg ? tokens.muted : '',
    '--ag-panel-row-bg': tokens.rowBg,
    '--ag-host-border': tokens.border,
    '--ag-host-control-border': tokens.controlBorder
  };
  const popoverTone = prefersDarkPanelInk(tokens.popoverBg) ? 'light' : 'dark';
  const tokenSig = `${isLight ? 'L' : 'D'}|${popoverTone}|${tokens.rawHostBg}|${tokens.bg}|${tokens.fg}|${tokens.card}|${tokens.surface}|${tokens.inset}|${tokens.elevated}|${tokens.popoverBg}|${tokens.rowBg}|${tokens.border}|${tokens.controlBorder}`;
  let changed = false;
  const docEl = typeof document !== 'undefined' ? document.documentElement : null;
  _internalRootStyleWriteDepth += 1;
  try {
    for (const node of [host, docEl]) {
      if (!node?.style?.setProperty) continue;
      try {
        for (const [key, value] of Object.entries(vars)) {
          if (node.style.getPropertyValue?.(key) === value) continue;
          if (value) node.style.setProperty(key, value);
          else node.style.removeProperty?.(key);
          changed = true;
        }
      } catch { /* A detached node must not block the other surface. */ }
    }
  } finally {
    _internalRootStyleWriteDepth = Math.max(0, _internalRootStyleWriteDepth - 1);
  }
  try {
    if (docEl?.setAttribute && docEl.getAttribute?.('data-ag-popover-tone') !== popoverTone) {
      docEl.setAttribute('data-ag-popover-tone', popoverTone);
      changed = true;
    }
    const openToast = typeof document !== 'undefined' ? document.getElementById?.('ag-global-feedback-toast') : null;
    if (openToast?.setAttribute && openToast.getAttribute?.('data-theme') !== popoverTone) {
      openToast.setAttribute('data-theme', popoverTone);
    }
  } catch { /* Non-fatal in minimal test stubs. */ }
  if (!opts.suppressEvent && changed) {
    dispatchHostThemePaletteChangeOnce({
      tokenSig,
      tokens,
      isLight,
      activeTheme: isLight ? 'light' : 'dark',
      deferHeavy: Boolean(opts.deferHeavy),
      force: Boolean(opts.forceEvent)
    });
  }
  return { ...tokens, changed, tokenSig, popoverTone };
}

function getSystemTheme() {
  const frameCache = ensureHostThemeFrameCache();
  if (frameCache.systemTheme) return frameCache.systemTheme;
  const finish = (val) => {
    frameCache.systemTheme = val;
    return val;
  };
  try {
    const body = document.body;
    const doc = document.documentElement;
    const attrTheme = String(
      doc?.getAttribute?.('data-theme')
      || doc?.getAttribute?.('data-agy-theme')
      || body?.getAttribute?.('data-theme')
      || body?.getAttribute?.('data-agy-theme')
      || ''
    ).trim().toLowerCase();
    if (attrTheme === 'light') return finish('light');
    if (attrTheme === 'dark') return finish('dark');
    if (body?.classList?.contains('theme-light') || body?.classList?.contains('light') || doc?.classList?.contains('light') || body?.classList?.contains('vscode-light')) return finish('light');
    if (body?.classList?.contains('theme-dark') || body?.classList?.contains('dark') || doc?.classList?.contains('dark') || body?.classList?.contains('vscode-dark')) return finish('dark');
    if (doc?.style?.colorScheme === 'light') return finish('light');
    if (doc?.style?.colorScheme === 'dark') return finish('dark');
    const cs = frameCache.csBody || frameCache.csDoc;
    if (cs) {
      const bgVar = cs.getPropertyValue('--background') || cs.backgroundColor;
      const lum = parseRgbLuminance(bgVar);
      if (lum != null) return finish(lum > 0.55 ? 'light' : 'dark');
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      if (window.matchMedia('(prefers-color-scheme: light)').matches) return finish('light');
    }
  } catch { }
  return finish('dark');
}

let optimisticAutoTarget = null;

function resolveTheme() {
  if (currentThemeMode === 'light') return 'light';
  if (currentThemeMode === 'dark') return 'dark';
  const hostEff = getSystemTheme();
  if (optimisticAutoTarget) {
    if (hostEff === optimisticAutoTarget.eff || Date.now() >= optimisticAutoTarget.untilMs) {
      optimisticAutoTarget = null;
    } else {
      return optimisticAutoTarget.eff;
    }
  }
  return hostEff;
}

function getPresetHeatmapScale(themeOverride) {
  const isLight = themeOverride === 'light'
    ? true
    : (themeOverride === 'dark' ? false : resolveTheme() === 'light');
  const presetObj = HEAT_PRESETS[heatPreset] || HEAT_PRESETS.blue;
  return (isLight ? presetObj.light : presetObj.dark).slice();
}

function getBaseHeatmapScale(themeOverride) {
  const base = getPresetHeatmapScale(themeOverride);
  const lowCustom = normalizeHex(customColors.heatLow);
  const highCustom = normalizeHex(customColors.heatHigh);
  if (lowCustom || highCustom) {
    const c0 = lowCustom || base[0];
    const c4 = highCustom || base[4];
    return [
      c0,
      interpolateHex(c0, c4, 0.25),
      interpolateHex(c0, c4, 0.5),
      interpolateHex(c0, c4, 0.75),
      c4
    ];
  }
  return base;
}

function getEffectiveHeatmapScale(themeOverride) {
  const scale = getBaseHeatmapScale(themeOverride);
  for (let i = 0; i < 5; i++) {
    const lvlCustom = normalizeHex(customColors[`heatLvl${i}`]);
    if (lvlCustom) scale[i] = lvlCustom;
  }
  return scale;
}

function getDefaultSlotColor(slotKey) {
  const isLight = resolveTheme() === 'light';
  const presetScale = getPresetHeatmapScale();
  const baseScale = getBaseHeatmapScale();
  switch (slotKey) {
    case 'panelBg': return getHostZeroLevelBg(isLight, { ignoreCustom: true });
    case 'ringUsed': return isLight ? '#18181b' : '#e6e6eb';
    case 'ringTrack': return isLight ? '#b8b8c2' : '#52525b';
    case 'contextText': return isLight ? '#18181b' : '#ececef';
    case 'speedText': return isLight ? '#0284c7' : '#38bdf8';
    case 'tokenTotal': return resolvePreferredHostAccentColor(isLight ? 'light' : 'dark') || (isLight ? '#1d4ed8' : '#60a5fa');
    case 'tokenAccent': return resolvePreferredHostAccentColor(isLight ? 'light' : 'dark') || (isLight ? '#2563eb' : '#60a5fa');
    case 'monthAccent': {
      const effScale = getEffectiveHeatmapScale();
      return effScale[isLight ? 3 : 2] || effScale[2] || effScale[4] || resolvePreferredHostAccentColor(isLight ? 'light' : 'dark') || (isLight ? '#2563eb' : '#3b82f6');
    }
    case 'heatLow': return presetScale[0];
    case 'heatHigh': return presetScale[4];
    case 'heatLvl0': return baseScale[0];
    case 'heatLvl1': return baseScale[1];
    case 'heatLvl2': return baseScale[2];
    case 'heatLvl3': return baseScale[3];
    case 'heatLvl4': return baseScale[4];
    case 'poolGem7d': return '#3CC999';
    case 'poolGem5h': return '#43C0D0';
    case 'poolShared7d': return '#DF7348';
    case 'poolShared5h': return '#C46C4A';
    case 'fxGlow': return resolvePreferredHostAccentColor(isLight ? 'light' : 'dark') || (isLight ? '#0ea5a4' : '#22e09b');
    case 'fxPulse': return resolvePreferredHostAccentColor(isLight ? 'light' : 'dark') || (isLight ? '#2563eb' : '#3b82f6');
    default: return resolvePreferredHostAccentColor(isLight ? 'light' : 'dark') || '#3274f6';
  }
}

function getEffectiveSlotColor(slotKey) {
  return normalizeHex(customColors[slotKey]) || getDefaultSlotColor(slotKey);
}

function applyHeatmapPalette() {
  const scale = getEffectiveHeatmapScale();
  let rootEl = null;
  try { rootEl = typeof document !== 'undefined' ? document.documentElement : null; } catch { }
  _internalRootStyleWriteDepth += 1;
  try {
    for (let i = 0; i < 5; i++) {
      const hKey = `--ag-heat-lvl-${i}`;
      try { if (host.style.getPropertyValue?.(hKey) !== scale[i]) host.style.setProperty(hKey, scale[i]); } catch { }
      try { if (rootEl?.style && rootEl.style.getPropertyValue?.(hKey) !== scale[i]) rootEl.style.setProperty(hKey, scale[i]); } catch { }
      const legEl = el(`heat-leg-${i}`);
      if (legEl) {
        legEl.style.background = scale[i];
        legEl.style.setProperty('--swatch-color', scale[i]);
        legEl.setAttribute('data-custom', String(Boolean(customColors[`heatLvl${i}`])));
      }
    }
  } finally {
    _internalRootStyleWriteDepth = Math.max(0, _internalRootStyleWriteDepth - 1);
  }
  const hasCustomHeat = Boolean(
    customColors.heatLow || customColors.heatHigh ||
    customColors.heatLvl0 || customColors.heatLvl1 || customColors.heatLvl2 || customColors.heatLvl3 || customColors.heatLvl4
  );
  try {
    const group = el('heat-preset-group');
    if (group?.querySelectorAll) {
      const isLightNow = resolveTheme() === 'light';
      const btns = group.querySelectorAll('[data-heat-preset]');
      for (const btn of btns) {
        const pName = btn.getAttribute('data-heat-preset');
        btn.setAttribute('data-active', String(!hasCustomHeat && pName === heatPreset));
        const pDef = HEAT_PRESETS[pName];
        const previewScale = pDef ? (isLightNow ? pDef.light : pDef.dark) : null;
        if (previewScale && btn.querySelectorAll) {
          const dots = btn.querySelectorAll('.heat-preset-dots i');
          for (let di = 0; di < dots.length && di < previewScale.length; di++) {
            dots[di].style.background = previewScale[di];
          }
        }
      }
    }
  } catch { }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('ag-heatmap-palette-change', {
        detail: { scale: scale.slice(), heatPreset, hasCustomHeat }
      }));
    }
  } catch { }
}

function syncSwatchAndResetButtons() {
  for (const key of Object.keys(COLOR_SLOTS)) {
    const val = customColors[key];
    const eff = getEffectiveSlotColor(key);
    const inputEl = el(`color-${key}`);
    if (inputEl) inputEl.value = eff;
    const swatchEl = el(`swatch-${key}`);
    if (swatchEl) {
      swatchEl.style.setProperty('--swatch-color', eff);
      swatchEl.style.background = eff;
    }
    const resetBtn = el(`reset-${key}`);
    if (resetBtn) {
      resetBtn.setAttribute('data-mode', val ? 'custom' : 'auto');
      if (key.startsWith('heatLvl')) {
        resetBtn.textContent = val ? t('colors.btn.restore') : t('colors.btn.preset');
      } else if (key === 'heatLow' || key === 'heatHigh') {
        resetBtn.textContent = val ? t('colors.btn.restorePreset') : t('colors.btn.preset');
      } else if (key === 'monthAccent') {
        resetBtn.textContent = val ? t('profile.month.colorFollowShort') : t('profile.month.colorFollowHeat');
      } else {
        resetBtn.textContent = val ? t('colors.btn.restoreDefault') : t('cp.followTheme');
      }
    }
  }
  const resetHeatLvlsBtn = el('reset-heat-lvls');
  if (resetHeatLvlsBtn) {
    const anyHeatLvl = Boolean(
      customColors.heatLvl0 || customColors.heatLvl1 || customColors.heatLvl2 || customColors.heatLvl3 || customColors.heatLvl4 ||
      customColors.heatLow || customColors.heatHigh
    );
    resetHeatLvlsBtn.setAttribute('data-mode', anyHeatLvl ? 'custom' : 'auto');
  }
  // 面板 A 中的镜像色块按钮同步
  const mirrorMap = {
    'swatch-panelBg-tokens': 'panelBg',
    'swatch-tokenTotal-tokens': 'tokenTotal',
    'swatch-tokenAccent-tokens': 'tokenAccent'
  };
  for (const [id, slot] of Object.entries(mirrorMap)) {
    const sw = el(id);
    if (sw) {
      const eff = getEffectiveSlotColor(slot);
      sw.style.setProperty('--swatch-color', eff);
      sw.style.background = eff;
    }
  }
  const resetBgTokens = el('reset-panelBg-tokens');
  if (resetBgTokens) {
    const hasBg = Boolean(customColors.panelBg);
    resetBgTokens.setAttribute('data-mode', hasBg ? 'custom' : 'auto');
    resetBgTokens.textContent = hasBg ? t('colors.btn.restoreDefault') : t('cp.followTheme');
  }
}

function getContinuousScaleStops() {
  const scale = getEffectiveHeatmapScale();
  return [scale[1], scale[2], scale[3], scale[4]].filter(Boolean);
}

function getContinuousHeatColor(value, modeOrAnchor = 'heat') {
  const v = Number(value) || 0;
  if (v <= 0) return null;
  const core = globalThis.__AGContextMeterCore || {};
  let resp = 0;
  if (typeof modeOrAnchor === 'string') {
    resp = typeof core.computeColorScaleResponse === 'function'
      ? core.computeColorScaleResponse(v, modeOrAnchor)
      : (typeof core.computeMixedScaleResponse === 'function' ? core.computeMixedScaleResponse(v, 100e6) : 0.5);
  } else {
    const anchor = Number(modeOrAnchor) || 100e6;
    resp = typeof core.computeMixedScaleResponse === 'function'
      ? core.computeMixedScaleResponse(v, anchor)
      : Math.max(0, Math.min(1, Math.pow(Math.min(v, anchor) / anchor, 0.42)));
    try {
      if (typeof syncHostSettingsThemeAttrs === 'function') syncHostSettingsThemeAttrs();
    } catch {}
  }
  const stops = getContinuousScaleStops();
  if (typeof core.interpolateScaleColorHsl === 'function') {
    return core.interpolateScaleColorHsl(resp, stops);
  }
  return stops[stops.length - 1] || '#3274f6';
}

let __chartsReady = false;

function refreshActiveChartViews() {
  if (!__chartsReady) return;
  if (activeHeatView === 'daily' && typeof renderHeatmapGrid === 'function') renderHeatmapGrid(true);
  else if (activeHeatView === 'weekly' && typeof renderHeatmapWeekly === 'function') renderHeatmapWeekly();
  else if (activeHeatView === 'monthly' && typeof renderHeatmapMonthly === 'function') renderHeatmapMonthly(true);
  else if (activeHeatView === 'yearly' && typeof renderHeatmapYearly === 'function') renderHeatmapYearly();
  else if (activeHeatView === 'cum' && typeof renderHeatmapCum === 'function') renderHeatmapCum();
  const modelViewEl = el('model-usage-view');
  if (modelViewEl && modelViewEl.style && modelViewEl.style.display === 'block' && typeof renderModelUsageView === 'function') {
    renderModelUsageView();
  }
}

function applyCustomColors() {
  primeHostThemeProbeFrameCache();
  const rootStyle = typeof document !== 'undefined' ? document.documentElement?.style : null;
  const prevPanelTone = host?.getAttribute?.('data-panel-tone') || '';
  _internalRootStyleWriteDepth += 1;
  try {
    for (const [key, cssVar] of Object.entries(COLOR_SLOTS)) {
      if (POOL_SLOT_TO_PALETTE[key]) continue;
      const val = customColors[key];
      for (const st of [host?.style, rootStyle]) {
        if (!st) continue;
        if (val) {
          if (st.getPropertyValue?.(cssVar) !== val) st.setProperty?.(cssVar, val);
        } else if (st.removeProperty) {
          if (st.getPropertyValue?.(cssVar)) st.removeProperty(cssVar);
        } else {
          st.setProperty?.(cssVar, '');
        }
      }
    }
    if (customColors.panelBg) {
      try {
        if (typeof document !== 'undefined' && document.documentElement?.style?.setProperty) {
          document.documentElement.style.setProperty('--ag-custom-panel-bg', customColors.panelBg);
        }
      } catch { }
      const surfaceBg = normalizeHex(customColors.panelBg);
      if (surfaceBg) host.setAttribute('data-panel-tone', prefersDarkPanelInk(surfaceBg) ? 'light' : 'dark');
    } else {
      try {
        if (typeof document !== 'undefined' && document.documentElement?.style?.removeProperty) {
          document.documentElement.style.removeProperty('--ag-custom-panel-bg');
        }
      } catch { }
      host.removeAttribute('data-panel-tone');
    }
  } finally {
    _internalRootStyleWriteDepth = Math.max(0, _internalRootStyleWriteDepth - 1);
  }
  const nextPanelTone = host?.getAttribute?.('data-panel-tone') || '';
  const toneChanged = nextPanelTone !== prevPanelTone;
  const surface = syncHostThemeSurfaceCssVars(undefined, { suppressEvent: true });
  const prevAccentSig = lastAppliedHostAccentSig;
  syncHostAccentCssVar({ force: Boolean(surface.changed || toneChanged), _surfaceTokens: surface });
  const accentChanged = lastAppliedHostAccentSig !== prevAccentSig;
  const activeTheme = resolveTheme();
  syncFspRootToneClassesFast(activeTheme === 'light');
  const paletteSig = buildPaletteEventSig(surface.tokenSig, lastAppliedHostAccentSig, activeTheme);
  const anyChanged = Boolean(surface.changed || accentChanged || toneChanged);
  const dispatched = dispatchHostThemePaletteChangeOnce({
    sig: paletteSig,
    tokenSig: surface.tokenSig,
    tokens: surface,
    isLight: activeTheme === 'light',
    activeTheme,
    force: anyChanged
  });
  applyHeatmapPalette();
  syncSwatchAndResetButtons();
  refreshActiveChartViews();
  try {
    if (typeof syncQuotaBoardSurfaceTheme === 'function') syncQuotaBoardSurfaceTheme();
  } catch { }
  try {
    if (typeof syncClassicTopbarHostAppearance === 'function') syncClassicTopbarHostAppearance();
  } catch { }
  try {
    if (typeof syncHostSettingsUi === 'function') syncHostSettingsUi();
  } catch { }
  notifyFspThemeOnly(activeTheme, paletteSig, { tokens: surface, force: anyChanged && !dispatched });
  try {
    if (typeof reqTableInstances !== 'undefined' && reqTableInstances?.size) {
      for (const h of reqTableInstances) h?.update?.({ force: false });
    }
  } catch { }
  try {
    if (typeof planPageRedesignCtrl !== 'undefined' && planPageRedesignCtrl?.syncPlanRedesignUi && typeof ANTIGRAVITY_TOKEN_DATA !== 'undefined' && ANTIGRAVITY_TOKEN_DATA?.planStatus) {
      planPageRedesignCtrl.syncPlanRedesignUi(ANTIGRAVITY_TOKEN_DATA.planStatus, { skipPriceAnimation: true });
    }
  } catch { }
}

function poolRgbToHsl(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}
function poolHslToRgb(h, s, l) {
  const hn = ((h % 360) + 360) % 360 / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  if (sn === 0) { const v = Math.round(ln * 255); return { r: v, g: v, b: v }; }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const f = (t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return { r: Math.round(f(hn + 1 / 3) * 255), g: Math.round(f(hn) * 255), b: Math.round(f(hn - 1 / 3) * 255) };
}
function poolHex(rgb) {
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(rgb.r)}${h(rgb.g)}${h(rgb.b)}`.toUpperCase();
}
function poolDeriveLight(hex) {
  if (typeof hex === 'string' && hex.length <= 32) {
    const hit = _lruPoolDeriveLight.get(hex);
    if (hit !== _COLOR_LRU_MISS) return hit;
  }
  const rgb = _hexToRgbReadonly(hex);
  if (!rgb) return hex;
  const hsl = poolRgbToHsl(rgb.r, rgb.g, rgb.b);
  const drop = 5 + 0.30 * Math.max(0, hsl.l - 22);
  const out = poolHex(poolHslToRgb(hsl.h, Math.min(90, hsl.s * 1.02), Math.max(18, Math.min(92, hsl.l - drop))));
  if (typeof hex === 'string' && hex.length <= 32) _lruPoolDeriveLight.set(hex, out);
  return out;
}
function buildPoolRampInput(hex) {
  if (typeof hex === 'string' && hex.length <= 32) {
    const hit = _lruPoolRamp.get(hex);
    if (hit !== _COLOR_LRU_MISS) return hit ? hit.slice() : null;
  }
  const rgb = _hexToRgbReadonly(hex);
  if (!rgb) {
    if (typeof hex === 'string' && hex.length <= 32) _lruPoolRamp.set(hex, null);
    return null;
  }
  const hsl = poolRgbToHsl(rgb.r, rgb.g, rgb.b);
  const steps = [];
  for (let i = 0; i < 9; i += 1) {
    const lightness = 88 - (i * (88 - 38)) / 8;
    steps.push(poolHex(poolHslToRgb(hsl.h, Math.max(35, Math.min(88, hsl.s)), lightness)));
  }
  const frozen = Object.freeze(steps);
  if (typeof hex === 'string' && hex.length <= 32) _lruPoolRamp.set(hex, frozen);
  return frozen.slice();
}
function paintPoolRowPreview(paletteId, hex) {
  try {
    const host = document.getElementById('ag-context-meter');
    const sr = host && host.shadowRoot;
    if (!sr) return;
    const row = sr.querySelector(`#panel-quota .quota-row[data-row-id="${paletteId}"]`);
    if (!row) return;
    const ramp = buildPoolRampInput(hex);
    if (!ramp) return;
    const panelToneAttr = host.getAttribute('data-panel-tone');
    const inlineTone = (host.style?.getPropertyValue?.('--ag-surface-tone') || '').trim();
    const isLight = panelToneAttr === 'light'
      || document.documentElement.getAttribute('data-theme') === 'light'
      || inlineTone === 'light'
      || (!panelToneAttr && !inlineTone && typeof getComputedStyle === 'function' && (getComputedStyle(host).getPropertyValue('--ag-surface-tone') || '').trim() === 'light');
    const top = ramp[8];
    const pctText = row.querySelector('.row-pct') ? row.querySelector('.row-pct').textContent : '';
    const pct = parseFloat(pctText);
    const step = Number.isFinite(pct) ? Math.ceil(pct / 10) : 10;
    const uniformBase = ramp[Math.max(0, Math.min(8, step - 2))];
    const colorMode = (() => {
      const board = sr.getElementById('quota-main-board');
      return board ? (board.getAttribute('data-color-mode') || 'uniform') : 'uniform';
    })();
    const fills = [...row.querySelectorAll('.seg-fill')];
    fills.forEach((f, i) => {
      const w = f.style.width;
      const op = f.style.opacity;
      if (w === '0%' || op === '0') return;
      const seg = Math.min(8, Math.floor(i / 2));
      const base = colorMode === 'progressive' ? ramp[seg] : uniformBase;
      f.style.backgroundColor = isLight ? poolDeriveLight(base) : base;
    });
    const dotColor = isLight ? poolDeriveLight(uniformBase) : uniformBase;
    const dot = row.querySelector('.row-color-dot');
    if (dot) dot.style.backgroundColor = dotColor;
    row.querySelectorAll('svg [stroke]').forEach((n) => {
      const s = n.getAttribute('stroke');
      if (s && s !== 'none' && s !== 'currentColor') n.setAttribute('stroke', dotColor);
    });
  } catch { }
}
const POOL_DEFAULT_HEX = {
  'gemini-7d': '#3CC999',
  'gemini-5h': '#43C0D0',
  'shared-7d': '#DF7348',
  'shared-5h': '#C46C4A'
};

function setCustomColor(key, value) {
  if (!Object.prototype.hasOwnProperty.call(COLOR_SLOTS, key)) return;
  const raw = value ? String(value).trim() : '';
  const norm = raw ? (normalizeHex(raw) || raw) : '';
  customColors[key] = norm;
  if (key === 'heatLow' && norm) customColors.heatLvl0 = '';
  if (key === 'heatHigh' && norm) customColors.heatLvl4 = '';
  const poolPaletteId = POOL_SLOT_TO_PALETTE[key];
  saveCustomColors();
  if (!poolPaletteId) {
    applyCustomColors();
  }
  if (poolPaletteId) {
    try {
      const storageKey = 'ag-quota-pool-colors';
      const raw = localStorage.getItem(storageKey);
      const overrides = raw ? (JSON.parse(raw) || {}) : {};
      const hex = normalizeHex(customColors[key]);
      if (hex) overrides[poolPaletteId] = hex.toUpperCase();
      else delete overrides[poolPaletteId];
      localStorage.setItem(storageKey, JSON.stringify(overrides));
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('ag-quota-pool-color-change', { detail: { paletteId: poolPaletteId, hex: hex || '' } }));
      }
      paintPoolRowPreview(poolPaletteId, hex || POOL_DEFAULT_HEX[poolPaletteId] || '#3CC999');
    } catch { }
  }
}

function setHeatPreset(presetName) {
  if (!HEAT_PRESETS[presetName]) return;
  heatPreset = presetName;
  customColors.heatLow = '';
  customColors.heatHigh = '';
  for (let i = 0; i < 5; i++) {
    customColors[`heatLvl${i}`] = '';
  }
  saveCustomColors({ immediate: true });
  applyCustomColors();
}

function resetHeatmapLevels() {
  customColors.heatLow = '';
  customColors.heatHigh = '';
  for (let i = 0; i < 5; i++) {
    customColors[`heatLvl${i}`] = '';
    try {
      if (typeof syncHostSettingsThemeAttrs === 'function') syncHostSettingsThemeAttrs();
    } catch {}
  }
  saveCustomColors({ immediate: true });
  applyCustomColors();
}

function resetCustomColors() {
  for (const key of Object.keys(COLOR_SLOTS)) customColors[key] = '';
  heatPreset = 'blue';
  saveCustomColors({ immediate: true });
  applyCustomColors();
}

let cachedHostThemeConfigAccent = { light: null, dark: null };
try {
  const bootAcc = (typeof window !== 'undefined' && (window.__AGHostThemeConfig || window.__AGContextMeterSettings?.hostThemeConfig))
    || (typeof globalThis !== 'undefined' && (globalThis.__AGHostThemeConfig || globalThis.__AGContextMeterSettings?.hostThemeConfig))
    || null;
  if (bootAcc && typeof bootAcc === 'object') {
    cachedHostThemeConfigAccent = {
      light: normalizeHex(bootAcc.accentLight || bootAcc.seedsLight?.primary || '') || null,
      dark: normalizeHex(bootAcc.accentDark || bootAcc.seedsDark?.primary || '') || null
    };
  }
} catch { }
let lastAppliedHostAccentSig = '';
let hostThemeReadSequence = 0;

function computeSrgbRelativeLuminance(hex) {
  const useCache = typeof hex === 'string' && hex.length <= 32;
  if (useCache) {
    const hit = _lruSrgbLuminance.get(hex);
    if (hit !== _COLOR_LRU_MISS) return hit;
  }
  const rgb = _hexToRgbReadonly(hex);
  if (!rgb) return useCache ? _lruSrgbLuminance.set(hex, 0.5) : 0.5;
  const toLinear = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
  return useCache ? _lruSrgbLuminance.set(hex, lum) : lum;
}

function computeContrastRatio(hexA, hexB) {
  const useCache = typeof hexA === 'string' && typeof hexB === 'string' && hexA.length <= 32 && hexB.length <= 32;
  const cacheKey = useCache ? (hexA <= hexB ? `${hexA}\0${hexB}` : `${hexB}\0${hexA}`) : '';
  if (useCache) {
    const hit = _lruContrastRatio.get(cacheKey);
    if (hit !== _COLOR_LRU_MISS) return hit;
  }
  const la = computeSrgbRelativeLuminance(hexA);
  const lb = computeSrgbRelativeLuminance(hexB);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  const ratio = (hi + 0.05) / (lo + 0.05);
  return useCache ? _lruContrastRatio.set(cacheKey, ratio) : ratio;
}

function computeAccentContrastTokens(accentHex, activeTheme = 'dark', panel = {}) {
  const safeAccent = normalizeHex(accentHex) || '#3274f6';
  const isLight = activeTheme === 'light';
  const p = panel && typeof panel === 'object' ? panel : {};
  const surfaceBg = normalizeHex(p.bg) || (isLight ? '#ffffff' : '#181818');
  const pFg = normalizeHex(p.fg) || '';
  const pCard = normalizeHex(p.card) || '';
  const pSurface = normalizeHex(p.surface) || '';
  const pElevated = normalizeHex(p.elevated) || '';
  const pPopoverBg = normalizeHex(p.popoverBg) || '';
  const pRowBg = normalizeHex(p.rowBg) || '';
  const pOnAccent = p.onAccent ? String(p.onAccent) : '';
  const cacheKey = `${safeAccent}|${isLight ? 1 : 0}|${surfaceBg}|${pFg}|${pCard}|${pSurface}|${pElevated}|${pPopoverBg}|${pRowBg}|${pOnAccent}`;
  const cached = _lruAccentTokens.get(cacheKey);
  if (cached !== _COLOR_LRU_MISS) {
    _themeTokenCacheStats.accentL1Hits += 1;
    return { ...cached };
  }
  const l2Cached = _getThemeAccentTokenL2(cacheKey);
  if (l2Cached !== _COLOR_LRU_MISS) {
    _themeTokenCacheStats.accentL2Hits += 1;
    _lruAccentTokens.set(cacheKey, l2Cached);
    return { ...l2Cached };
  }
  _themeTokenCacheStats.accentMisses += 1;

  const lum = computeSrgbRelativeLuminance(safeAccent);
  const whiteContrast = computeContrastRatio(safeAccent, '#ffffff');
  const darkContrast = computeContrastRatio(safeAccent, '#111114');
  // 按 WCAG AA >= 4.5:1 对比度为强调色底选配前景色（白/深灰）
  const fg = p.onAccent && computeContrastRatio(p.onAccent, safeAccent) >= 4.5
    ? p.onAccent : whiteContrast >= 4.5 ? '#ffffff' : darkContrast >= 4.5 ? '#111114' : '#000000';
  const knob = lum > 0.68 ? '#18181b' : '#ffffff';

  const paper = prefersDarkPanelInk(surfaceBg);
  const anchor = pFg || (paper ? '#111114' : '#ffffff');
  const pole = paper ? '#000000' : '#ffffff';
  const surfaceList = [surfaceBg, pCard, pSurface, pElevated, pPopoverBg, pRowBg].filter(Boolean);

  // 选中胶囊/药丸专用实色软底：与承载面（popover/card/bg）混合，避免低透明叠加导致串色
  const softBase = pPopoverBg || pCard || surfaceBg;
  const softBg = interpolateHex(softBase, safeAccent, paper ? 0.14 : 0.22);

  // 强调描边：在全部宿主表面与软底周围保持 >= 3.2:1 非文本对比度（解决白底荧光黄/暗底深蓝隐身）
  const border = solveContrastColor(safeAccent, pole, surfaceList, 3.2);

  // 软底前景色：保证在 softBg、popoverBg、card 与 bg 上均 >= 4.8:1
  const onSoftPreferred = computeContrastRatio(safeAccent, softBg) >= 4.8
    ? safeAccent
    : interpolateHex(safeAccent, anchor, 0.35);
  const onSoft = solveContrastColor(onSoftPreferred, pole, [softBg, ...surfaceList], 4.8);

  // 文字与徽标前景色：优先保留原强调色（若已在 bg 与 card 上满足 WCAG AA >= 4.5:1），否则沿高对比方向二分收敛
  const textSurfaces = [surfaceBg, pCard].filter(Boolean);
  const textColor = solveContrastColor(safeAccent, anchor, textSurfaces, 4.5);

  const frozen = Object.freeze({ accent: safeAccent, fg, border, knob, text: textColor, softBg, onSoft, lum });
  _lruAccentTokens.set(cacheKey, frozen);
  _putThemeAccentTokenL2(cacheKey, frozen);
  return { ...frozen };
}

const HOST_PRIMARY_ACCENT_VARS = ['--ag-accent-override', '--primary', '--color-primary'];
const HOST_SECONDARY_ACCENT_VARS = [
  '--accent', '--color-accent', '--vscode-button-background', '--vscode-focusBorder',
  '--brand-accent', '--vscode-textLink-foreground', '--ring'
];

function resolveHostAccentColor(opts = {}) {
  const activeTheme = resolveTheme();
  const useFrameCache = !opts?._stylePair && !opts?.skipDomScan;
  const frameCache = ensureHostThemeFrameCache();
  if (useFrameCache && frameCache.hostAccent[activeTheme] !== undefined) {
    return frameCache.hostAccent[activeTheme];
  }
  const cacheAccent = (hex) => {
    if (useFrameCache) frameCache.hostAccent[activeTheme] = hex;
    return hex;
  };
  const resolveRawColor = (raw, varName = '') => {
    const str = String(raw || '').trim();
    if (!str || /^transparent$/i.test(str) || str === 'rgba(0, 0, 0, 0)') return '';
    return normalizeHex(str) || resolveCssColorToHex(str, 'color', frameCache.csDoc) || (varName ? resolveCssColorToHex(`var(${varName})`, 'color', frameCache.csDoc) : '');
  };
  const isValidHex = (hex) => Boolean(hex && /^#[0-9a-f]{6}$/i.test(hex));
  const isNeutralPure = (hex) => {
    if (!isValidHex(hex)) return true;
    const h = hex.toLowerCase();
    return h === '#000000' || h === '#ffffff';
  };
  try {
    if (typeof document !== 'undefined') {
      // 1. 最高优先级：Antigravity 外观设置实时写入 document.documentElement.style 的 --primary（原样保留极浅/极暗色如 #FEFDFF）
      const inlinePrimary = document.documentElement?.style?.getPropertyValue?.('--primary')
        || document.body?.style?.getPropertyValue?.('--primary')
        || '';
      const inlineHex = resolveRawColor(inlinePrimary, '--primary');
      if (isValidHex(inlineHex)) return cacheAccent(inlineHex);

      // 2. 读取宿主根元素与原生设置容器的权威 CSS 变量（复用当帧 computedStyle / _stylePair，零重复整窗重算）
      if (opts?._stylePair || frameCache.csDoc || frameCache.csBody || typeof getComputedStyle === 'function') {
        const pair = opts?._stylePair || null;
        const probeStyles = [
          pair ? pair.csDoc : frameCache.csDoc,
          pair ? pair.csBody : frameCache.csBody
        ].filter(Boolean);
        let modalStyleQueried = false;
        const appendModalStyleIfPresent = () => {
          if (modalStyleQueried || opts?.skipDomScan || typeof getComputedStyle !== 'function') return;
          modalStyleQueried = true;
          const modalNode = typeof document.querySelector === 'function'
            ? document.querySelector('.settings-modal-container, [role="dialog"]')
            : null;
          if (modalNode && !modalNode.closest?.('#ag-context-meter, #ag-cm-host-settings-page')) {
            const ms = getComputedStyle(modalNode);
            if (ms) probeStyles.push(ms);
          }
        };

        for (const st of probeStyles) {
          for (const vName of HOST_PRIMARY_ACCENT_VARS) {
            const raw = st?.getPropertyValue?.(vName) || '';
            const hex = resolveRawColor(raw, vName);
            if (isValidHex(hex)) return cacheAccent(hex);
          }
        }
        appendModalStyleIfPresent();
        if (probeStyles.length > 2) {
          const modalSt = probeStyles[probeStyles.length - 1];
          for (const vName of HOST_PRIMARY_ACCENT_VARS) {
            const raw = modalSt?.getPropertyValue?.(vName) || '';
            const hex = resolveRawColor(raw, vName);
            if (isValidHex(hex)) return cacheAccent(hex);
          }
        }

        // 3. 若宿主 ~/.gemini/config/config.json 已读到当前明暗主题的自定义强调色种子，优先于通用回退
        const cfgSeed = activeTheme === 'light' ? cachedHostThemeConfigAccent.light : cachedHostThemeConfigAccent.dark;
        const cfgHex = resolveRawColor(cfgSeed);
        if (isValidHex(cfgHex)) return cacheAccent(cfgHex);

        // 4. 次级宿主变量兜底
        for (const st of probeStyles) {
          for (const vName of HOST_SECONDARY_ACCENT_VARS) {
            const raw = st?.getPropertyValue?.(vName) || '';
            const hex = resolveRawColor(raw, vName);
            if (isValidHex(hex) && !isNeutralPure(hex)) return cacheAccent(hex);
          }
        }

        // 5. 兜底从宿主原生可见的选中态开关提取强调色（lightOnly/快切路径跳过全树 querySelectorAll + 限制上限避免样式风暴）
        if (!opts?.skipDomScan && typeof getComputedStyle === 'function' && typeof document.querySelectorAll === 'function') {
          const nativeToggles = document.querySelectorAll('button[role="switch"][aria-checked="true"], [role="switch"][aria-checked="true"], input[type="checkbox"]:checked, [data-testid*="settings"] button[aria-pressed="true"], .settings-modal-container button[aria-checked="true"]');
          let inspected = 0;
          for (const node of Array.from(nativeToggles || [])) {
            if (!node || node.id?.startsWith?.('ag-') || node.closest?.('#ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-csb-float-host, #ag-cm-host-settings-page, #ag-cm-host-accounts-page, #ag-sidebar-account-host')) continue;
            if (++inspected > 12) break;
            const st = getComputedStyle(node);
            const hex = resolveRawColor(st?.backgroundColor || '');
            if (isValidHex(hex)) return cacheAccent(hex);
            const child = node.firstElementChild;
            if (child) {
              const cst = getComputedStyle(child);
              const cHex = resolveRawColor(cst?.backgroundColor || '');
              if (isValidHex(cHex)) return cacheAccent(cHex);
            }
          }
        }
      }
    }
  } catch { }
  const cfgFallback = activeTheme === 'light' ? cachedHostThemeConfigAccent.light : cachedHostThemeConfigAccent.dark;
  const cfgFallbackHex = normalizeHex(cfgFallback || '');
  if (cfgFallbackHex) return cacheAccent(cfgFallbackHex);
  return cacheAccent('#3274f6');
}

function resolvePreferredHostAccentColor(activeTheme, opts = {}) {
  const targetTheme = (activeTheme === 'light' || activeTheme === 'dark') ? activeTheme : resolveTheme();
  const toneKey = targetTheme === 'light' ? 'light' : 'dark';
  const awaitingFlip = isAwaitingHostPolarityFlip(targetTheme, opts);
  if (awaitingFlip || opts?.preferCachedAccent) {
    if (!awaitingFlip && typeof document !== 'undefined') {
      const inlinePrimary = document.documentElement?.style?.getPropertyValue?.('--primary')
        || document.body?.style?.getPropertyValue?.('--primary')
        || '';
      const inlineHex = normalizeHex(String(inlinePrimary || '').trim());
      if (inlineHex && /^#[0-9a-f]{6}$/i.test(inlineHex)) return inlineHex;
    }
    const cachedTargetAccent = normalizeHex(
      cachedHostThemeConfigAccent?.[toneKey]
      || cachedHostThemeSeeds?.[toneKey]?.primary
      || cachedObservedHostPolarity?.[toneKey]?.accent
      || ''
    );
    if (cachedTargetAccent) return cachedTargetAccent;
  }
  const resolved = resolveHostAccentColor({ _stylePair: opts?._stylePair, skipDomScan: Boolean(opts?.skipDomScan) });
  if (!awaitingFlip) {
    try {
      if (getSystemTheme() === targetTheme) {
        recordObservedHostAccentPolarity(toneKey, resolved);
      }
    } catch { }
  }
  return resolved;
}

function syncHostAccentCssVar(opts = {}) {
  const activeTheme = resolveTheme();
  const accent = opts?._precomputedAccent || resolvePreferredHostAccentColor(activeTheme, {
    _stylePair: opts?._stylePair,
    skipDomScan: Boolean(opts?.lightOnly),
    deferHeavy: Boolean(opts?.lightOnly),
    ...(typeof opts?._awaitingHostPolarityFlip === 'boolean' ? { _awaitingHostPolarityFlip: opts._awaitingHostPolarityFlip } : {})
  });
  if (opts?._precomputedAccent && !opts?._awaitingHostPolarityFlip) {
    try {
      if (getSystemTheme() === activeTheme && !isAwaitingHostPolarityFlip(activeTheme, { deferHeavy: Boolean(opts?.lightOnly) })) {
        recordObservedHostAccentPolarity(activeTheme === 'light' ? 'light' : 'dark', accent);
      }
    } catch { }
  }
  const preSurf = opts?._surfaceTokens || null;
  const surface = key => normalizeHex(host?.style?.getPropertyValue?.(key));
  const surfaceBg = preSurf ? (normalizeHex(customColors.panelBg) || preSurf.rawHostBg) : (surface('--ag-custom-panel-bg') || surface('--ag-host-bg'));
  const surfaceFg = preSurf ? preSurf.fg : surface('--ag-host-fg');
  const surfaceCard = preSurf ? preSurf.card : surface('--ag-host-card');
  const surfacePopover = preSurf ? preSurf.popoverBg : surface('--ag-panel-popover-bg');
  const surfaceRow = preSurf ? preSurf.rowBg : surface('--ag-panel-row-bg');
  const surfaceElevated = preSurf ? preSurf.elevated : surface('--ag-host-surface-elevated');
  const surfaceLayer = preSurf ? preSurf.surface : surface('--ag-host-surface');
  const tokens = computeAccentContrastTokens(accent, host?.getAttribute?.('data-panel-tone') || activeTheme, {
    bg: surfaceBg,
    fg: surfaceFg,
    card: surfaceCard,
    surface: surfaceLayer,
    elevated: surfaceElevated,
    popoverBg: surfacePopover,
    rowBg: surfaceRow,
    onAccent: getActiveHostThemeSeeds(activeTheme === 'light')?.primaryForegroundOverride
  });
  const sig = [
    activeTheme, customColors.panelBg, surfaceBg, surfaceFg, surfaceCard, surfacePopover, surfaceRow,
    tokens.accent, tokens.fg, tokens.border, tokens.knob, tokens.text, tokens.softBg, tokens.onSoft
  ].join('|');
  if (!opts.force && sig === lastAppliedHostAccentSig) return tokens.accent;
  lastAppliedHostAccentSig = sig;
  const accentVars = {
    '--ag-host-accent': tokens.accent,
    '--ag-accent': tokens.accent,
    '--ag-host-accent-fg': tokens.fg,
    '--ag-host-accent-border': tokens.border,
    '--ag-host-accent-knob': tokens.knob,
    '--ag-host-accent-text': tokens.text,
    '--ag-host-accent-soft-bg': tokens.softBg,
    '--ag-host-accent-on-soft': tokens.onSoft
  };
  try {
    _internalRootStyleWriteDepth += 1;
    try {
      for (const node of [host, typeof document !== 'undefined' ? document.documentElement : null]) {
        if (!node?.style?.setProperty) continue;
        for (const [k, v] of Object.entries(accentVars)) {
          if (node.style.getPropertyValue?.(k) === v) continue;
          node.style.setProperty(k, v);
        }
      }
    } finally {
      _internalRootStyleWriteDepth = Math.max(0, _internalRootStyleWriteDepth - 1);
    }
    if (!opts.lightOnly) {
      if (typeof syncHostSettingsThemeAttrs === 'function') {
        syncHostSettingsThemeAttrs();
      }
      if (typeof hostSettingsCtrl?.syncThemeToPageHost === 'function') {
        hostSettingsCtrl.syncThemeToPageHost();
      }
      if (typeof sidebarAccountCtrl?.syncTheme === 'function') {
        sidebarAccountCtrl.syncTheme();
      }
      if (typeof modalTopHost !== 'undefined' && modalTopHost && typeof syncHostSettingsThemeAttrs === 'function') {
        syncHostSettingsThemeAttrs(modalTopHost);
      }
      mediaLightboxCtrl?.setTheme?.();
    }
  } catch { }
  return tokens.accent;
}

function mergeHostThemeConfigSeeds(res) {
  if (!res || typeof res !== 'object') {
    return { seedsChanged: false, accentChanged: false, changed: false };
  }
  const hasDarkSeeds = Object.prototype.hasOwnProperty.call(res, 'seedsDark');
  const hasLightSeeds = Object.prototype.hasOwnProperty.call(res, 'seedsLight');
  const hasDarkAccent = Object.prototype.hasOwnProperty.call(res, 'accentDark');
  const hasLightAccent = Object.prototype.hasOwnProperty.call(res, 'accentLight');
  let filesSigChanged = false;
  if (typeof res.themeFilesSig === 'string' && res.themeFilesSig !== hostThemeFilesSig) {
    filesSigChanged = Boolean(hostThemeFilesSig);
    hostThemeFilesSig = res.themeFilesSig;
    _themeTokenSwrQueuedKeys.clear();
  }
  const nextSeedsDark = hasDarkSeeds ? normalizeIncomingSeedDict(res.seedsDark) : cachedHostThemeSeeds.dark;
  const nextSeedsLight = hasLightSeeds ? normalizeIncomingSeedDict(res.seedsLight) : cachedHostThemeSeeds.light;
  const nextLight = (hasLightAccent || hasLightSeeds)
    ? (normalizeHex(res.accentLight || nextSeedsLight?.primary || '') || null)
    : cachedHostThemeConfigAccent.light;
  const nextDark = (hasDarkAccent || hasDarkSeeds)
    ? (normalizeHex(res.accentDark || nextSeedsDark?.primary || '') || null)
    : cachedHostThemeConfigAccent.dark;
  const darkSideChanged = nextDark !== cachedHostThemeConfigAccent.dark || JSON.stringify(nextSeedsDark) !== JSON.stringify(cachedHostThemeSeeds.dark);
  const lightSideChanged = nextLight !== cachedHostThemeConfigAccent.light || JSON.stringify(nextSeedsLight) !== JSON.stringify(cachedHostThemeSeeds.light);
  const seedsSig = JSON.stringify({ d: nextSeedsDark, l: nextSeedsLight });
  const accentChanged = nextLight !== cachedHostThemeConfigAccent.light || nextDark !== cachedHostThemeConfigAccent.dark;
  const seedsChanged = seedsSig !== lastAppliedHostSeedsSig;
  cachedHostThemeConfigAccent = { light: nextLight, dark: nextDark };
  cachedHostThemeSeeds = { dark: nextSeedsDark, light: nextSeedsLight };
  lastAppliedHostSeedsSig = seedsSig;
  _hostThemeSeedsRefToken += 1;
  invalidateHostThemeProbeCache();
  if (filesSigChanged) {
    cachedObservedHostPolarity = { dark: null, light: null };
  } else {
    if (darkSideChanged) cachedObservedHostPolarity.dark = null;
    if (lightSideChanged) cachedObservedHostPolarity.light = null;
  }
  try {
    if (typeof window !== 'undefined') {
      const prevGlobal = (window.__AGHostThemeConfig && typeof window.__AGHostThemeConfig === 'object')
        ? window.__AGHostThemeConfig
        : {};
      const mergedGlobal = { ...prevGlobal, ...res };
      if (!hasDarkSeeds && Object.prototype.hasOwnProperty.call(prevGlobal, 'seedsDark')) {
        mergedGlobal.seedsDark = prevGlobal.seedsDark;
      }
      if (!hasLightSeeds && Object.prototype.hasOwnProperty.call(prevGlobal, 'seedsLight')) {
        mergedGlobal.seedsLight = prevGlobal.seedsLight;
      }
      if (!hasDarkAccent && !hasDarkSeeds && Object.prototype.hasOwnProperty.call(prevGlobal, 'accentDark')) {
        mergedGlobal.accentDark = prevGlobal.accentDark;
      }
      if (!hasLightAccent && !hasLightSeeds && Object.prototype.hasOwnProperty.call(prevGlobal, 'accentLight')) {
        mergedGlobal.accentLight = prevGlobal.accentLight;
      }
      window.__AGHostThemeConfig = mergedGlobal;
    }
  } catch { }
  return { seedsChanged, accentChanged, changed: Boolean(seedsChanged || accentChanged) };
}

const HOST_THEME_UI_WATCHDOG_MS = 420;
const HOST_THEME_RPC_HARD_TIMEOUT_MS = 3000;
const HOST_THEME_BURST_WINDOW_MS = 140;
const HOST_THEME_BURST_COALESCE_MS = 130;
let hostThemeWriteInFlight = null;
let hostThemeWriteActiveMode = null;
let hostThemeWriteActiveResolvers = null;
let hostThemeWriteStartedAt = 0;
let hostThemeWriteWatchdogTimer = null;
let hostThemeWriteWatchdogTriggered = false;
let hostThemeWriteBurstTimer = null;
let hostThemeWriteBurstStartedAt = 0;
let lastThemeSwitchClickAt = 0;
let hostThemeWriteQueued = null;
let burstConfirmedMode = null;
let burstConfirmedAt = 0;
let themeTransitionStartedAt = 0;
let desiredHostThemeMode = null;
let desiredHostThemeEff = null;
let atomicHostSyncHold = null;
const hostThemeRpcStats = {
  totalWrites: 0,
  coalescedSkips: 0,
  idempotentSkips: 0,
  watchdogReleases: 0,
  rpcHardTimeouts: 0,
  maxConcurrent: 0,
  activeConcurrent: 0
};

function getHostThemeRpcHardTimeoutMs() {
  try {
    const override = typeof window !== 'undefined' ? Number(window.__AG_HOST_THEME_RPC_HARD_TIMEOUT_MS) : NaN;
    if (Number.isFinite(override) && override >= 100) return override;
  } catch { }
  return HOST_THEME_RPC_HARD_TIMEOUT_MS;
}

function expectedEffForThemeMode(m) {
  if (m === 'light' || m === 'dark') return m;
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark';
    }
  } catch { }
  return getSystemTheme();
}

function isHostThemeWriteInFlightNow() {
  return Boolean(hostThemeWriteInFlight || hostThemeWriteQueued || hostThemeWriteBurstTimer != null || inFlightHostThemeWriteCount > 0);
}

function isStaleHostPolarityDuringReconcile(hostEff) {
  if (hostEff !== 'light' && hostEff !== 'dark') return false;
  if (desiredHostThemeEff !== 'light' && desiredHostThemeEff !== 'dark') return false;
  if (hostEff === desiredHostThemeEff) return false;
  if (hostThemeWriteInFlight || hostThemeWriteQueued || hostThemeWriteBurstTimer != null || atomicHostSyncHold != null) {
    return true;
  }
  if (pendingHostThemeFlip && pendingHostThemeFlip.target === desiredHostThemeEff && Date.now() < pendingHostThemeFlip.untilMs) {
    return true;
  }
  return false;
}

function prewarmTargetThemeTokensInMemory(targetEff) {
  try {
    const eff = targetEff === 'light' ? 'light' : 'dark';
    const isLight = eff === 'light';
    resolveHostThemeSurfaceTokens(isLight, {
      _awaitingHostPolarityFlip: true,
      _skipObservedRecord: true
    });
    resolvePreferredHostAccentColor(eff, {
      skipDomScan: true,
      deferHeavy: true,
      _awaitingHostPolarityFlip: true
    });
    const fspCtrl = getExistingFullSessionPanelCtrl();
    if (fspCtrl && typeof fspCtrl.captureVisibleCardIds === 'function') {
      const visIds = fspCtrl.captureVisibleCardIds();
      if (Array.isArray(visIds) && visIds.length > 0) {
        prewarmedFspVisibleCardIds = { ids: visIds, at: Date.now() };
      }
    }
  } catch { }
}
let prewarmedFspVisibleCardIds = null;

function getHostThemeRpcStats() {
  return { ...hostThemeRpcStats };
}

function resetHostThemeRpcQueueForTest() {
  if (hostThemeWriteWatchdogTimer != null) { try { clearTimeout(hostThemeWriteWatchdogTimer); } catch { } hostThemeWriteWatchdogTimer = null; }
  if (hostThemeWriteBurstTimer != null) { try { clearTimeout(hostThemeWriteBurstTimer); } catch { } hostThemeWriteBurstTimer = null; }
  hostThemeWriteInFlight = null;
  hostThemeWriteActiveMode = null;
  hostThemeWriteActiveResolvers = null;
  hostThemeWriteStartedAt = 0;
  hostThemeWriteWatchdogTriggered = false;
  hostThemeWriteBurstStartedAt = 0;
  lastThemeSwitchClickAt = 0;
  hostThemeWriteQueued = null;
  burstConfirmedMode = null;
  burstConfirmedAt = 0;
  optimisticAutoTarget = null;
  pendingHostThemeFlip = null;
  desiredHostThemeMode = null;
  desiredHostThemeEff = null;
  atomicHostSyncHold = null;
  isThemeTransitionActive = false;
  themeTransitionStartedAt = 0;
  inFlightHostThemeWriteCount = 0;
  for (const k of Object.keys(hostThemeRpcStats)) hostThemeRpcStats[k] = 0;
}

function isHostThemeWorkDeferredNow() {
  const nowMs = Date.now();
  if (isThemeTransitionActive && themeTransitionStartedAt > 0 && (nowMs - themeTransitionStartedAt) >= HOST_THEME_UI_WATCHDOG_MS) {
    isThemeTransitionActive = false;
    themeTransitionStartedAt = 0;
    atomicHostSyncHold = null;
    if (!hostThemeWriteWatchdogTriggered) {
      hostThemeWriteWatchdogTriggered = true;
      hostThemeRpcStats.watchdogReleases += 1;
    }
    try { document.documentElement?.removeAttribute?.('data-ag-theme-transitioning'); } catch { }
    try { if (typeof menuBarThemeSwitch !== 'undefined') menuBarThemeSwitch?.setSyncing?.(false); } catch { }
    try { if (typeof el === 'function') el('fsp-root')?.removeAttribute?.('data-theme-syncing'); } catch { }
    try { if (typeof compactRightPaneCtrl !== 'undefined') compactRightPaneCtrl?.setSyncing?.(false); } catch { }
  }
  if (atomicHostSyncHold && atomicHostSyncHold.startedAt > 0 && (nowMs - atomicHostSyncHold.startedAt) >= HOST_THEME_UI_WATCHDOG_MS) {
    atomicHostSyncHold = null;
  }
  // Keep coalescing deferred heavy work while a fast RPC or burst timer is still inside the short UI window (<420ms),
  // but NEVER let a slow (>420ms) or hung RPC freeze UI updates — and NEVER release the true single-flight RPC lock here!
  const rpcWithinUiWindow = Boolean(
    inFlightHostThemeWriteCount > 0
    && hostThemeWriteStartedAt > 0
    && (nowMs - hostThemeWriteStartedAt) < HOST_THEME_UI_WATCHDOG_MS
  );
  const burstWithinUiWindow = Boolean(
    hostThemeWriteBurstTimer != null
    && hostThemeWriteBurstStartedAt > 0
    && (nowMs - hostThemeWriteBurstStartedAt) < HOST_THEME_UI_WATCHDOG_MS
  );
  return Boolean(isThemeTransitionActive || atomicHostSyncHold != null || deferredThemeHeavyWorkTimer != null || rpcWithinUiWindow || burstWithinUiWindow);
}

/**
 * 为左上角三态主题开关提供 O(1) L1/L2 目标极性令牌快照（0 DOM 写入、0 宿主探针）。
 */
function getCachedTargetThemeTokensForSwitch(targetEff) {
  try {
    const isLight = targetEff === 'light';
    const targetTheme = isLight ? 'light' : 'dark';
    let hostMismatch = false;
    try { hostMismatch = getSystemTheme() !== targetTheme; } catch { }
    const tokens = resolveHostThemeSurfaceTokens(isLight, {
      _awaitingHostPolarityFlip: hostMismatch,
      _skipObservedRecord: true
    });
    const toneKey = targetTheme;
    const cachedAccent = normalizeHex(
      cachedHostThemeConfigAccent?.[toneKey]
      || cachedHostThemeSeeds?.[toneKey]?.primary
      || cachedObservedHostPolarity?.[toneKey]?.accent
      || ''
    );
    const accent = cachedAccent || resolveHostAccentColor({ skipDomScan: true });
    return {
      bg: tokens.bg,
      rawHostBg: tokens.rawHostBg,
      surface: tokens.surface || tokens.card || tokens.bg,
      card: tokens.card,
      fg: tokens.fg,
      border: tokens.border,
      accent: accent || null
    };
  } catch {
    return null;
  }
}

/**
 * 同步会话悬浮 Tab 栏（对话 | 上下文解剖 | 完整工作台）的极性与 --om-st-bg，
 * 直接绑定到 L1/L2 目标表面令牌，杜绝等待 Electron 宿主翻完 --background / --ag-host-chat-bg。
 */
function syncSessionTabsThemeTokensFast(surfaceTokens, isLight, activeThemeOverride = null) {
  try {
    if (typeof sessionTabsHostEl === 'undefined' || !sessionTabsHostEl) return;
    const activeTheme = (activeThemeOverride === 'light' || activeThemeOverride === 'dark')
      ? activeThemeOverride
      : (isLight ? 'light' : 'dark');
    if (sessionTabsHostEl.getAttribute?.('data-theme') !== activeTheme) {
      sessionTabsHostEl.setAttribute?.('data-theme', activeTheme);
    }
    const panelTone = host?.getAttribute?.('data-panel-tone') || (isLight ? 'light' : '');
    if (panelTone) {
      if (sessionTabsHostEl.getAttribute?.('data-panel-tone') !== panelTone) {
        sessionTabsHostEl.setAttribute?.('data-panel-tone', panelTone);
      }
    } else {
      sessionTabsHostEl.removeAttribute?.('data-panel-tone');
    }
    const resolvedTokens = surfaceTokens || resolveHostThemeSurfaceTokens(isLight);
    const baseHex = normalizeHex(customColors.panelBg)
      || normalizeHex(resolvedTokens?.bg || resolvedTokens?.themedBg || resolvedTokens?.rawHostBg)
      || (isLight ? '#ffffff' : '#18181b');
    const bgExpr = `color-mix(in srgb, ${baseHex} ${isLight ? '94%' : '92%'}, transparent)`;
    if (sessionTabsHostEl.style?.setProperty && sessionTabsHostEl.style.getPropertyValue?.('--om-st-bg') !== bgExpr) {
      sessionTabsHostEl.style.setProperty('--om-st-bg', bgExpr);
    }
  } catch { }
}

function applyHostThemeConfigSnapshot(res) {
  if (!res || typeof res !== 'object' || res.ok === false) return false;
  if (res.conversationWidth !== undefined) {
    try {
      const explicitWidth = res.hasExplicitConversationWidth === false ? null : res.conversationWidth;
      mediaLightboxCtrl?.setConfig?.({ conversationWidth: explicitWidth });
    } catch { }
  }
  const { seedsChanged, accentChanged } = mergeHostThemeConfigSeeds(res);
  if (isHostThemeWorkDeferredNow()) {
    if (accentChanged || seedsChanged) {
      pendingThemeFanout = true;
      return true;
    }
    return false;
  }
  const surface = syncHostThemeSurfaceCssVars(undefined, { suppressEvent: true });
  if (!accentChanged && !seedsChanged && !surface.changed) return false;
  lastCommittedTokenSig = surface.tokenSig;
  syncHostAccentCssVar({ force: true, _surfaceTokens: surface });
  const activeTheme = resolveTheme();
  syncFspRootToneClassesFast(activeTheme === 'light');
  const paletteSig = buildPaletteEventSig(surface.tokenSig, lastAppliedHostAccentSig, activeTheme);
  try { fanoutThemeToAllSurfaces(activeTheme, { skipAccentSync: true }); } catch { }
  dispatchHostThemePaletteChangeOnce({
    sig: paletteSig,
    tokenSig: surface.tokenSig,
    tokens: surface,
    isLight: activeTheme === 'light',
    activeTheme
  });
  notifyFspThemeOnly(activeTheme, paletteSig, { tokens: surface });
  return true;
}

async function refreshHostAccentFromConfigBridge() {
  const request = ++hostThemeReadSequence;
  try {
    const res = await invokeHostThemeBridge({ action: 'get' });
    if (state.disposed || request !== hostThemeReadSequence) return;
    if (res?.ok) applyHostThemeConfigSnapshot(res);
    else if (!isHostThemeWorkDeferredNow()) {
      const s = syncHostThemeSurfaceCssVars(undefined, { suppressEvent: true });
      if (s.changed) {
        lastCommittedTokenSig = s.tokenSig;
        syncHostAccentCssVar({ force: true, _surfaceTokens: s });
        const activeTheme = resolveTheme();
        syncFspRootToneClassesFast(activeTheme === 'light');
        const paletteSig = buildPaletteEventSig(s.tokenSig, lastAppliedHostAccentSig, activeTheme);
        dispatchHostThemePaletteChangeOnce({ sig: paletteSig, tokenSig: s.tokenSig, tokens: s, isLight: activeTheme === 'light', activeTheme });
        notifyFspThemeOnly(activeTheme, paletteSig, { tokens: s });
      }
    }
  } catch { }
}

const PRE_TAKEOVER_THEME_KEY = 'ag_pre_takeover_host_theme';
const LAST_APPLIED_HOST_THEME_KEY = 'ag_last_applied_host_theme';
let preTakeoverHostThemeMode = null;
let lastAppliedHostThemeMode = null;
let themeSyncSeq = 0;
let themeTxSeq = 0;
let activeThemeTxId = 0;
let lastCommittedTokenSig = '';
let lastDispatchedPaletteSig = '';
let lastFspRefreshedPaletteSig = '';
let pendingPaletteEventDetail = null;
let themeSwitchingClassRaf = null;
let themeSwitchingClassTimer = null;
let themeSwitchingClassSeq = 0;
let themeSyncDebounceTimer = null;
let suppressHostThemeObserverUntil = 0;
let isThemeTransitionActive = false;
let inFlightHostThemeWriteCount = 0;
let pendingThemeFanout = false;
let pendingObserverCommitAfterTransition = false;
let deferredPanelThemeDirty = false;
let deferredFspThemeDirty = false;
let deferredQuotaThemeDirty = false;
let deferredSettingsThemeDirty = false;
let deferredThemeHeavyWorkTimer = null;
let deferredThemeFrame2Raf = null;
let deferredThemeFrame3Timer = null;
let optimisticFspThemeRaf = null;
let optimisticFspThemeSeq = 0;
let deferredThemeSeq = 0;
let lastAppliedThemeSig = '';
let lastObservedHostThemeSig = '';
let overlaySyncDebounceTimer = null;

function clearInstantThemeSwitchFrame() {
  ++themeSwitchingClassSeq;
  if (themeSwitchingClassRaf != null && typeof cancelAnimationFrame === 'function') {
    try { cancelAnimationFrame(themeSwitchingClassRaf); } catch { }
    themeSwitchingClassRaf = null;
  }
  if (themeSwitchingClassTimer != null) {
    try { clearTimeout(themeSwitchingClassTimer); } catch { }
    themeSwitchingClassTimer = null;
  }
  try {
    const docEl = typeof document !== 'undefined' ? document.documentElement : null;
    docEl?.classList?.remove?.('ag-theme-switching');
    host?.classList?.remove?.('ag-theme-switching');
  } catch { }
}

function beginInstantThemeSwitchFrame() {
  try {
    const docEl = typeof document !== 'undefined' ? document.documentElement : null;
    docEl?.classList?.add?.('ag-theme-switching');
    host?.classList?.add?.('ag-theme-switching');
    const mySeq = ++themeSwitchingClassSeq;
    const finish = () => {
      if (mySeq !== themeSwitchingClassSeq) return;
      themeSwitchingClassRaf = null;
      if (themeSwitchingClassTimer != null) {
        try { clearTimeout(themeSwitchingClassTimer); } catch { }
        themeSwitchingClassTimer = null;
      }
      try { docEl?.classList?.remove?.('ag-theme-switching'); } catch { }
      try { host?.classList?.remove?.('ag-theme-switching'); } catch { }
    };
    if (themeSwitchingClassRaf != null && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(themeSwitchingClassRaf); } catch { }
      themeSwitchingClassRaf = null;
    }
    if (themeSwitchingClassTimer != null) {
      try { clearTimeout(themeSwitchingClassTimer); } catch { }
      themeSwitchingClassTimer = null;
    }
    if (typeof requestAnimationFrame === 'function') {
      themeSwitchingClassRaf = requestAnimationFrame(() => {
        themeSwitchingClassRaf = requestAnimationFrame(finish);
      });
      if (typeof setTimeout === 'function') {
        themeSwitchingClassTimer = setTimeout(finish, 120);
      }
    } else {
      finish();
    }
  } catch { }
}

function buildPaletteEventSig(tokenSig, accentSig, activeTheme) {
  const resolvedTheme = (activeTheme === 'light' || activeTheme === 'dark') ? activeTheme : resolveTheme();
  const panelTone = host?.getAttribute?.('data-panel-tone') || '';
  return `${tokenSig || lastCommittedTokenSig}|${accentSig || lastAppliedHostAccentSig || ''}|${resolvedTheme}|${panelTone}`;
}

function dispatchHostThemePaletteChangeOnce(detail = {}) {
  if (typeof window === 'undefined' || typeof CustomEvent !== 'function') return false;
  const activeTheme = (detail.activeTheme === 'light' || detail.activeTheme === 'dark')
    ? detail.activeTheme
    : resolveTheme();
  const sig = String(detail.sig || buildPaletteEventSig(detail.tokenSig, lastAppliedHostAccentSig, activeTheme));
  if (!detail.force && sig && sig === lastDispatchedPaletteSig) return false;
  lastDispatchedPaletteSig = sig;
  try {
    window.dispatchEvent?.(new CustomEvent('ag-host-theme-palette-change', {
      detail: {
        txId: activeThemeTxId,
        theme: activeTheme,
        isLight: typeof detail.isLight === 'boolean' ? detail.isLight : (activeTheme === 'light'),
        tokenSig: sig,
        tokens: detail.tokens || null,
        visibleCardIds: Array.isArray(detail.visibleCardIds) ? detail.visibleCardIds : null,
        deferHeavy: Boolean(detail.deferHeavy),
        pureThemeFlip: detail.pureThemeFlip !== false
      }
    }));
    return true;
  } catch {
    return false;
  }
}

function isFspSyncedToPaletteSig(fspCtrl, sig) {
  if (!sig) return false;
  if (fspCtrl && typeof fspCtrl.getLastThemeRefreshSig === 'function') {
    const actualSig = fspCtrl.getLastThemeRefreshSig() || '';
    if (actualSig) return actualSig === sig;
  }
  return sig === lastFspRefreshedPaletteSig;
}

function notifyFspThemeOnly(activeTheme, paletteSig, opts = {}) {
  try {
    const fspCtrl = getExistingFullSessionPanelCtrl();
    if (!fspCtrl) return false;
    if (!isFspVisibleForThemeRedraw(fspCtrl)) {
      deferredFspThemeDirty = true;
      return false;
    }
    const sig = String(paletteSig || buildPaletteEventSig(lastCommittedTokenSig, lastAppliedHostAccentSig, activeTheme));
    if (!opts.force && sig && !deferredFspThemeDirty && isFspSyncedToPaletteSig(fspCtrl, sig)) {
      lastFspRefreshedPaletteSig = sig;
      deferredFspThemeDirty = false;
      return false;
    }
    lastFspRefreshedPaletteSig = sig;
    deferredFspThemeDirty = false;
    if (typeof fspCtrl.refreshThemeOnly === 'function') {
      fspCtrl.refreshThemeOnly({
        theme: activeTheme,
        isLight: activeTheme === 'light',
        tokenSig: sig,
        tokens: opts.tokens || null,
        visibleCardIds: Array.isArray(opts.visibleCardIds) ? opts.visibleCardIds : null,
        txId: activeThemeTxId
      });
    } else {
      fspCtrl.refreshI18nAndTheme?.();
    }
    return true;
  } catch {
    return false;
  }
}

function syncFspRootToneClassesFast(isLight) {
  try {
    if (typeof el !== 'function') return;
    const fspRootEl = el('fsp-root');
    if (!fspRootEl || !fspRootEl.classList) return;
    const panelTone = host?.getAttribute?.('data-panel-tone');
    const effLight = panelTone === 'dark' ? false : (panelTone === 'light' ? true : Boolean(isLight));
    const rootHasLight = fspRootEl.classList.contains('th-light');
    const rootHasDark = fspRootEl.classList.contains('th-dark');
    if (rootHasLight !== effLight) fspRootEl.classList.toggle('th-light', effLight);
    if (rootHasDark !== !effLight) fspRootEl.classList.toggle('th-dark', !effLight);
    if (typeof fspRootEl.querySelectorAll === 'function') {
      const cards = fspRootEl.querySelectorAll('.fsp-card');
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        if (!c || !c.classList) continue;
        if (c.classList.contains('th-light') !== effLight) c.classList.toggle('th-light', effLight);
        if (c.classList.contains('th-dark') !== !effLight) c.classList.toggle('th-dark', !effLight);
      }
    }
  } catch { }
}

function isPanelContainerVisibleNow(node) {
  if (!node) return false;
  if (node.isConnected === false) return false;
  if (node.hidden === true || node.getAttribute?.('aria-hidden') === 'true') return false;
  const disp = node.style?.display;
  if (disp === 'none') return false;
  if (node.classList?.contains?.('hidden')) return false;
  return true;
}

function getExistingFullSessionPanelCtrl() {
  // Never lazily instantiate the 31k-line FSP controller during a background theme switch when never opened
  if (typeof fullSessionPanelCtrl !== 'undefined') return fullSessionPanelCtrl;
  if (typeof getFullSessionPanelCtrl === 'function') return getFullSessionPanelCtrl();
  return null;
}

function isMainPanelVisibleForThemeRedraw() {
  if (typeof el !== 'function') return true;
  const panelNode = el('panel');
  if (!panelNode) return true; // Unit-test sandboxes without #panel keep synchronous redraw semantics
  if (typeof panelOpen !== 'undefined' && !panelOpen) return false;
  return isPanelContainerVisibleNow(panelNode);
}

function isFspVisibleForThemeRedraw(ctrl) {
  if (!ctrl) return false;
  if (typeof ctrl.isOpen === 'function') return Boolean(ctrl.isOpen());
  const rootEl = typeof ctrl.getRootElement === 'function' ? ctrl.getRootElement() : null;
  if (rootEl) return isPanelContainerVisibleNow(rootEl);
  if (typeof el === 'function') {
    const panelNode = el('panel');
    if (panelNode && !isPanelContainerVisibleNow(panelNode)) return false;
    const fspNode = el('fsp-root');
    if (fspNode) return isPanelContainerVisibleNow(fspNode);
  }
  return true;
}

function isQuotaPanelVisibleForThemeRedraw() {
  if (typeof el !== 'function') return true;
  const panelQuota = el('panel-quota');
  if (panelQuota) return isPanelContainerVisibleNow(panelQuota);
  const legacyBoard = el('quota-board');
  if (legacyBoard) return isPanelContainerVisibleNow(legacyBoard);
  return isMainPanelVisibleForThemeRedraw();
}

function cancelOptimisticFspThemeRaf() {
  optimisticFspThemeSeq += 1;
  if (optimisticFspThemeRaf != null) {
    if (typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(optimisticFspThemeRaf); } catch { }
    } else {
      try { clearTimeout(optimisticFspThemeRaf); } catch { }
    }
    optimisticFspThemeRaf = null;
  }
}

function cancelDeferredThemeSubQueues() {
  cancelOptimisticFspThemeRaf();
  if (deferredThemeFrame2Raf != null) {
    if (typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(deferredThemeFrame2Raf); } catch { }
    } else {
      try { clearTimeout(deferredThemeFrame2Raf); } catch { }
    }
    deferredThemeFrame2Raf = null;
  }
  if (deferredThemeFrame3Timer != null) {
    try { clearTimeout(deferredThemeFrame3Timer); } catch { }
    deferredThemeFrame3Timer = null;
  }
}

function fanoutThemeToAllSurfaces(activeThemeOverride, opts = {}) {
  const activeTheme = (activeThemeOverride === 'light' || activeThemeOverride === 'dark')
    ? activeThemeOverride
    : resolveTheme();
  const isLight = activeTheme === 'light';
  try {
    if (host?.getAttribute?.('data-theme') !== activeTheme) {
      host.setAttribute('data-theme', activeTheme);
    }
  } catch { }
  try {
    const showcaseEl = typeof document !== 'undefined' && typeof document.getElementById === 'function'
      ? document.getElementById('ag-dual-mode-showcase-overlay')
      : null;
    if (showcaseEl && showcaseEl.getAttribute?.('data-theme') !== activeTheme) {
      showcaseEl.setAttribute('data-theme', activeTheme);
    }
  } catch { }
  try {
    if (typeof syncHostChatCanvasBg === 'function') syncHostChatCanvasBg(isLight);
  } catch { }
  try {
    if (typeof syncHostSettingsThemeAttrs === 'function') syncHostSettingsThemeAttrs();
  } catch { }
  try {
    if (typeof syncClassicTopbarHostAppearance === 'function') syncClassicTopbarHostAppearance();
  } catch { }
  try {
    if (typeof syncQuotaBoardSurfaceTheme === 'function') syncQuotaBoardSurfaceTheme();
  } catch { }
  try {
    if (typeof sessionTabsHostEl !== 'undefined' && sessionTabsHostEl) {
      sessionTabsHostEl.setAttribute?.('data-theme', activeTheme);
      syncSessionTabsThemeTokensFast(opts?.surfaceTokens || null, isLight, activeTheme);
    }
  } catch { }
  try {
    if (typeof sessionViewHandles !== 'undefined' && sessionViewHandles) {
      sessionViewHandles.context?.setTheme?.(activeTheme);
      sessionViewHandles.stream?.setTheme?.(activeTheme);
    }
  } catch { }
  try {
    if (typeof sidebarStatusCtrl !== 'undefined' && sidebarStatusCtrl) {
      sidebarStatusCtrl.setTheme?.(activeTheme, opts.atomicCommit ? { lightOnly: true } : undefined);
    }
  } catch { }
  try {
    if (typeof contextMenuHubCtrl !== 'undefined' && contextMenuHubCtrl) {
      contextMenuHubCtrl.setTheme?.(activeTheme);
    }
  } catch { }
  try {
    if (typeof mediaLightboxCtrl !== 'undefined' && mediaLightboxCtrl) {
      mediaLightboxCtrl.setTheme?.(activeTheme);
    }
  } catch { }
  try {
    if (typeof sessionExportCtrl !== 'undefined' && sessionExportCtrl) {
      sessionExportCtrl.setTheme?.(activeTheme);
      sessionExportCtrl.syncAccent?.();
    }
  } catch { }
  try {
    if (typeof sessionStatusPillCtrl !== 'undefined' && sessionStatusPillCtrl?.host?.isConnected) {
      const pillTone = (typeof document !== 'undefined' && document.documentElement?.getAttribute?.('data-ag-popover-tone'))
        || host?.getAttribute?.('data-panel-tone')
        || activeTheme;
      sessionStatusPillCtrl.sync?.({ theme: pillTone });
    }
  } catch { }
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      const pageTone = host?.getAttribute?.('data-panel-tone') || activeTheme;
      for (const pageId of ['ag-context-insights-page', 'ag-profile-home-page']) {
        const pg = document.getElementById(pageId);
        if (pg && pg.getAttribute?.('data-ag-page-theme') !== pageTone) {
          pg.setAttribute?.('data-ag-page-theme', pageTone);
        }
      }
    }
  } catch { }
  try {
    if (typeof sidebarAccountCtrl?.syncTheme === 'function') sidebarAccountCtrl.syncTheme();
  } catch { }
  try {
    if (typeof compactRightPaneCtrl !== 'undefined' && compactRightPaneCtrl && typeof compactRightPaneCtrl.setTheme === 'function') {
      compactRightPaneCtrl.setTheme(activeTheme);
    }
  } catch { }
  try {
    if (typeof compactTopbarCtrl !== 'undefined' && compactTopbarCtrl && typeof compactTopbarCtrl.setTheme === 'function') {
      compactTopbarCtrl.setTheme(activeTheme);
    }
  } catch { }
  if (!opts.skipSwarmPush) {
    try { if (typeof pushThemeToNativeSwarmFrame === 'function') pushThemeToNativeSwarmFrame({ isDark: !isLight }); } catch { }
  }
}

function flushDeferredThemeHeavyWork() {
  if (deferredThemeHeavyWorkTimer) {
    clearTimeout(deferredThemeHeavyWorkTimer);
    deferredThemeHeavyWorkTimer = null;
  }
  if (typeof headStyleDebounceTimer !== 'undefined' && headStyleDebounceTimer) {
    try { clearTimeout(headStyleDebounceTimer); } catch { }
    headStyleDebounceTimer = null;
  }
  cancelDeferredThemeSubQueues();
  if (typeof state !== 'undefined' && state?.disposed) return;
  const runSeq = ++deferredThemeSeq;
  const activeTheme = resolveTheme();
  const isLight = activeTheme === 'light';
  const stylePair = _readHostRootStylePair();
  const preAccentHex = resolvePreferredHostAccentColor(activeTheme, { _stylePair: stylePair, skipDomScan: true });
  let chatCanvasBg = '';
  try { if (typeof syncHostChatCanvasBg === 'function') chatCanvasBg = syncHostChatCanvasBg(isLight) || ''; } catch { }
  const chatHex = (!customColors.panelBg && chatCanvasBg) ? normalizeHex(chatCanvasBg) : '';
  const surfaceSync = syncHostThemeSurfaceCssVars(isLight, {
    suppressEvent: true,
    _stylePair: stylePair,
    ...(chatHex ? { chatCanvasBg: chatHex } : {})
  });
  try { if (typeof syncObservedHeadHostColors === 'function') syncObservedHeadHostColors(stylePair); } catch { }
  lastCommittedTokenSig = surfaceSync.tokenSig;
  const needsFanout = Boolean(pendingThemeFanout || pendingObserverCommitAfterTransition || surfaceSync.changed || pendingPaletteEventDetail);
  pendingThemeFanout = false;
  pendingObserverCommitAfterTransition = false;
  pendingPaletteEventDetail = null;

  // Frame 1 (immediate): lightweight shell & active controller fanout only (no synchronous FSP heavy work)
  try { syncHostAccentCssVar({ force: needsFanout, _precomputedAccent: preAccentHex, _surfaceTokens: surfaceSync }); } catch { }
  if (needsFanout) {
    try { fanoutThemeToAllSurfaces(activeTheme, { surfaceTokens: surfaceSync }); } catch { }
  }
  const paletteSig = buildPaletteEventSig(surfaceSync.tokenSig, lastAppliedHostAccentSig, activeTheme);

  // Frame 2 (next rAF): single coalesced palette event + redraw ONLY currently visible panels/charts; mark hidden panels dirty (0ms hidden cost)
  const runFrame2 = () => {
    deferredThemeFrame2Raf = null;
    if (runSeq !== deferredThemeSeq || (typeof state !== 'undefined' && state?.disposed)) return;
    if (needsFanout) {
      dispatchHostThemePaletteChangeOnce({
        sig: paletteSig,
        tokenSig: surfaceSync.tokenSig,
        tokens: surfaceSync,
        isLight,
        activeTheme,
        deferHeavy: false,
        pureThemeFlip: true
      });
    }
    if (isMainPanelVisibleForThemeRedraw()) {
      const hadDirtyPanel = deferredPanelThemeDirty;
      deferredPanelThemeDirty = false;
      if (needsFanout || hadDirtyPanel) {
        try { applyHeatmapPalette(); } catch { }
        try { syncSwatchAndResetButtons(); } catch { }
        try { refreshActiveChartViews(); } catch { }
      }
    } else {
      deferredPanelThemeDirty = true;
      // Still update lightweight CSS heatmap variables on :root without forcing hidden canvas/DOM redraw
      if (needsFanout) {
        try { applyHeatmapPalette(); } catch { }
      }
    }
    notifyFspThemeOnly(activeTheme, paletteSig, { tokens: surfaceSync });
    try {
      const quotaVisible = isQuotaPanelVisibleForThemeRedraw();
      if (quotaVisible && typeof renderQuotaBoard === 'function' && typeof lastComputedQuotaView !== 'undefined' && lastComputedQuotaView && !quotaBoardCtrl?.isAnimating?.()) {
        deferredQuotaThemeDirty = false;
        renderQuotaBoard(Date.now(), { animate: false, forceStatic: true });
      } else if (!quotaVisible) {
        deferredQuotaThemeDirty = true;
      }
    } catch { }
    try {
      const settingsVisible = typeof hostSettingsModalOpen === 'undefined' ? true : Boolean(hostSettingsModalOpen);
      if (settingsVisible && typeof syncHostSettingsUi === 'function') {
        deferredSettingsThemeDirty = false;
        syncHostSettingsUi();
      } else if (!settingsVisible) {
        deferredSettingsThemeDirty = true;
      }
    } catch { }
  };

  // Frame 3 (idle / +48ms): native titlebar overlay IPC + topbar switch final palette settle
  const runFrame3 = () => {
    deferredThemeFrame3Timer = null;
    if (runSeq !== deferredThemeSeq || (typeof state !== 'undefined' && state?.disposed)) return;
    try { syncNativeOverlayTheme(); } catch { }
    try {
      if (typeof sidebarStatusCtrl !== 'undefined' && sidebarStatusCtrl) {
        sidebarStatusCtrl.setTheme?.(resolveTheme());
      }
    } catch { }
    try {
      if (typeof menuBarThemeSwitch !== 'undefined' && menuBarThemeSwitch?.host?.isConnected && !menuBarThemeSwitch.isBusy?.()) {
        const targetMode = (typeof themeTransitionTargetMode !== 'undefined' && themeTransitionTargetMode) || currentThemeMode;
        const eff = resolveTheme();
        menuBarThemeSwitch.sync?.(targetMode, eff);
        menuBarThemeSwitch.refreshPalette?.(true, eff);
      }
    } catch { }
  };

  if (typeof requestAnimationFrame === 'function') {
    deferredThemeFrame2Raf = requestAnimationFrame(runFrame2);
    deferredThemeFrame3Timer = setTimeout(runFrame3, 48);
  } else {
    runFrame2();
    runFrame3();
  }
}

function scheduleDeferredThemeHeavyWork(delayMs = 35) {
  if (deferredThemeHeavyWorkTimer) clearTimeout(deferredThemeHeavyWorkTimer);
  deferredThemeHeavyWorkTimer = setTimeout(() => {
    deferredThemeHeavyWorkTimer = null;
    if (typeof state !== 'undefined' && state?.disposed) return;
    if (isHostThemeWorkDeferredNow()) {
      // Keep coalescing alive while transition/write is active (bounded by HOST_THEME_WRITE_WATCHDOG_MS)
      scheduleDeferredThemeHeavyWork(35);
      return;
    }
    flushDeferredThemeHeavyWork();
  }, Math.max(0, Number(delayMs) || 0));
}
let lastThemeSyncState = {
  ok: true,
  mode: currentThemeMode,
  hostMode: null,
  source: 'init',
  error: null,
  seq: 0,
  updatedAtMs: 0
};
try {
  if (typeof localStorage !== 'undefined') {
    const savedPre = localStorage.getItem(PRE_TAKEOVER_THEME_KEY);
    if (['auto', 'light', 'dark'].includes(savedPre)) preTakeoverHostThemeMode = savedPre;
    const savedApplied = localStorage.getItem(LAST_APPLIED_HOST_THEME_KEY);
    if (['light', 'dark'].includes(savedApplied)) lastAppliedHostThemeMode = savedApplied;
  }
} catch { }

function persistThemeTakeoverMeta() {
  try {
    if (typeof localStorage === 'undefined') return;
    if (preTakeoverHostThemeMode) localStorage.setItem(PRE_TAKEOVER_THEME_KEY, preTakeoverHostThemeMode);
    else localStorage.removeItem(PRE_TAKEOVER_THEME_KEY);
    if (lastAppliedHostThemeMode) localStorage.setItem(LAST_APPLIED_HOST_THEME_KEY, lastAppliedHostThemeMode);
    else localStorage.removeItem(LAST_APPLIED_HOST_THEME_KEY);
  } catch { }
}

async function invokeHostThemeBridge(payload = {}) {
  try {
    if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.hostTheme === 'function') {
      return await window.contextMeterAPI.hostTheme(payload);
    }
    if (
      typeof hasLiveHttpBridge === 'function'
      && hasLiveHttpBridge()
      && typeof postLiveHttpEndpoint === 'function'
      && (typeof hasLiveRouteCapability !== 'function' || hasLiveRouteCapability('/host-theme'))
    ) {
      return await postLiveHttpEndpoint('/host-theme', payload);
    }
    return { ok: false, unsupported: true, error: 'host_theme_bridge_unavailable' };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

/**
 * 单飞 + 最新胜出（Single-Flight Latest-Wins）宿主主题 RPC 写入器：
 * - 任意时刻至多 1 个 { action: 'set' } 在途（慢 RPC 400–1500ms 绝不提前释放锁引发双发风暴）；
 * - 极速连点突发窗口内（<140ms）自动用尾沿合并定时器（130ms）将中间态折叠并仅保留最后一个期望模式；
 * - 终态与本轮已确认/在途模式一致且宿主极性匹配时 0 额外 RPC；
 * - UI 过渡释放（<=420ms）与底层 RPC 硬超时（默认 3000ms）完全解耦：UI 永不卡死，慢 RPC 也保持 maxConcurrent===1。
 */
function enqueueSingleFlightHostThemeWrite(targetMode, opts = {}) {
  const callBridgeSet = (m) => (m === 'auto'
    ? invokeHostThemeBridge({ action: 'set', mode: 'auto' })
    : invokeHostThemeBridge({ action: 'set', mode: m }));

  const clearWatchdog = () => {
    if (hostThemeWriteWatchdogTimer != null) {
      try { clearTimeout(hostThemeWriteWatchdogTimer); } catch { }
      hostThemeWriteWatchdogTimer = null;
    }
  };

  const supersedeQueued = () => {
    if (!hostThemeWriteQueued) return;
    const prev = hostThemeWriteQueued;
    hostThemeWriteQueued = null;
    hostThemeRpcStats.coalescedSkips += 1;
    for (const r of prev.resolvers) {
      try { r({ ok: true, stale: true, coalesced: true, mode: prev.mode }); } catch { }
    }
  };

  const scheduleBurstDrain = (delayOverrideMs = null) => {
    if (hostThemeWriteBurstTimer != null) {
      try { clearTimeout(hostThemeWriteBurstTimer); } catch { }
      hostThemeWriteBurstTimer = null;
    }
    if (typeof setTimeout !== 'function') return;
    const delayMs = Number.isFinite(delayOverrideMs) ? Math.max(0, delayOverrideMs) : HOST_THEME_BURST_COALESCE_MS;
    hostThemeWriteBurstStartedAt = Date.now();
    hostThemeWriteBurstTimer = setTimeout(() => {
      hostThemeWriteBurstTimer = null;
      hostThemeWriteBurstStartedAt = 0;
      if (hostThemeWriteInFlight || !hostThemeWriteQueued) return;
      const next = hostThemeWriteQueued;
      hostThemeWriteQueued = null;
      const burstFresh = burstConfirmedMode != null && (Date.now() - burstConfirmedAt) < 1000;
      if (burstFresh && next.mode === burstConfirmedMode && getSystemTheme() === expectedEffForThemeMode(next.mode)) {
        hostThemeRpcStats.idempotentSkips += 1;
        for (const r of next.resolvers) { try { r({ ok: true, idempotent: true, mode: next.mode }); } catch { } }
        return;
      }
      void runLoop(next.mode, next.resolvers);
    }, delayMs);
  };

  const runLoop = (initialMode, initialResolvers) => {
    const startOne = async (modeToWrite, resolvers) => {
      const flightResolvers = Array.isArray(resolvers) ? resolvers.slice() : [];
      hostThemeWriteActiveMode = modeToWrite;
      hostThemeWriteActiveResolvers = flightResolvers;
      hostThemeWriteStartedAt = Date.now();
      hostThemeWriteWatchdogTriggered = false;
      inFlightHostThemeWriteCount = 1;
      hostThemeRpcStats.totalWrites += 1;
      hostThemeRpcStats.activeConcurrent += 1;
      if (hostThemeRpcStats.activeConcurrent > hostThemeRpcStats.maxConcurrent) {
        hostThemeRpcStats.maxConcurrent = hostThemeRpcStats.activeConcurrent;
      }
      let res = null;
      let settled = false;
      const finalizeOne = () => {
        if (settled) return;
        settled = true;
        clearWatchdog();
        hostThemeRpcStats.activeConcurrent = Math.max(0, hostThemeRpcStats.activeConcurrent - 1);
        inFlightHostThemeWriteCount = 0;
        hostThemeWriteStartedAt = 0;
        if (hostThemeWriteActiveResolvers === flightResolvers) {
          hostThemeWriteActiveResolvers = null;
        }
      };
      try {
        if (typeof setTimeout === 'function') {
          const hardTimeoutMs = getHostThemeRpcHardTimeoutMs();
          res = await new Promise((resolveRpc) => {
            hostThemeWriteWatchdogTimer = setTimeout(() => {
              hostThemeWriteWatchdogTimer = null;
              if (settled) return;
              hostThemeRpcStats.rpcHardTimeouts += 1;
              if (!hostThemeWriteWatchdogTriggered) {
                hostThemeWriteWatchdogTriggered = true;
                hostThemeRpcStats.watchdogReleases += 1;
              }
              finalizeOne();
              try { scheduleDeferredThemeHeavyWork(0); } catch { }
              resolveRpc({ ok: false, timeout: true, error: 'host_theme_write_timeout', mode: modeToWrite });
            }, hardTimeoutMs);
            Promise.resolve()
              .then(() => callBridgeSet(modeToWrite))
              .then((r) => {
                if (settled) {
                  // A dead-socket RPC resolved past the hard timeout: reconcile once ONLY if user moved on and lane is idle.
                  if (r?.ok && !(typeof state !== 'undefined' && state?.disposed)) {
                    const desiredNow = desiredHostThemeMode || currentThemeMode;
                    if (desiredNow && desiredNow !== modeToWrite && !hostThemeWriteInFlight && !hostThemeWriteQueued) {
                      setTimeout(() => {
                        if (typeof state !== 'undefined' && state?.disposed) return;
                        const stillDesired = desiredHostThemeMode || currentThemeMode;
                        if (stillDesired === desiredNow && !hostThemeWriteInFlight && !hostThemeWriteQueued) {
                          void enqueueSingleFlightHostThemeWrite(desiredNow, { bypassBurstCoalesce: true });
                        }
                      }, 20);
                    }
                  }
                  return;
                }
                finalizeOne();
                resolveRpc(r);
              })
              .catch((err) => {
                if (settled) return;
                finalizeOne();
                resolveRpc({ ok: false, error: err?.message || String(err) });
              });
          });
        } else {
          res = await callBridgeSet(modeToWrite);
          finalizeOne();
        }
      } finally {
        finalizeOne();
      }
      if (res?.ok && !res?.timeout) {
        burstConfirmedMode = modeToWrite;
        burstConfirmedAt = Date.now();
      } else {
        burstConfirmedMode = null;
        burstConfirmedAt = 0;
      }
      for (const r of flightResolvers) {
        try { r(res); } catch { }
      }
      return res;
    };

    const loopPromise = (async () => {
      let curMode = initialMode;
      let curResolvers = initialResolvers;
      let lastRes = null;
      try {
        while (curMode) {
          lastRes = await startOne(curMode, curResolvers);
          if (hostThemeWriteQueued) {
            if (lastRes?.ok && !lastRes?.timeout && hostThemeWriteQueued.mode === burstConfirmedMode) {
              const dupNext = hostThemeWriteQueued;
              hostThemeWriteQueued = null;
              hostThemeRpcStats.idempotentSkips += 1;
              for (const r of dupNext.resolvers) { try { r({ ...lastRes, idempotent: true }); } catch { } }
              curMode = null;
              curResolvers = [];
              continue;
            }
            // If rapid spam-clicking is still actively happening, defer draining via remaining burst window
            // so N-click bursts ALWAYS coalesce to <=2 RPCs while single rapid reversals recover quickly.
            const sinceLastClick = lastThemeSwitchClickAt > 0 ? (Date.now() - lastThemeSwitchClickAt) : Infinity;
            if (sinceLastClick < HOST_THEME_BURST_WINDOW_MS && typeof setTimeout === 'function') {
              const remainingDelay = Math.max(15, HOST_THEME_BURST_COALESCE_MS - sinceLastClick);
              curMode = null;
              curResolvers = [];
              scheduleBurstDrain(remainingDelay);
            } else {
              const next = hostThemeWriteQueued;
              hostThemeWriteQueued = null;
              curMode = next.mode;
              curResolvers = next.resolvers;
            }
          } else {
            curMode = null;
            curResolvers = [];
          }
        }
      } finally {
        if (hostThemeWriteInFlight === loopPromise) {
          hostThemeWriteInFlight = null;
          hostThemeWriteActiveMode = null;
          hostThemeWriteActiveResolvers = null;
        }
      }
      return lastRes;
    })();
    hostThemeWriteInFlight = loopPromise;
    return loopPromise;
  };

  return new Promise((resolve) => {
    const nowMs = Date.now();
    const isRapidBurst = !opts.bypassBurstCoalesce && lastThemeSwitchClickAt > 0 && (nowMs - lastThemeSwitchClickAt) < HOST_THEME_BURST_WINDOW_MS;
    lastThemeSwitchClickAt = nowMs;

    if (hostThemeWriteInFlight) {
      if (hostThemeWriteActiveMode === targetMode && Array.isArray(hostThemeWriteActiveResolvers)) {
        supersedeQueued();
        hostThemeRpcStats.idempotentSkips += 1;
        hostThemeWriteActiveResolvers.push((res) => resolve(res ? { ...res, coalesced: true } : res));
        return;
      }
      supersedeQueued();
      hostThemeWriteQueued = { mode: targetMode, resolvers: [resolve] };
      return;
    }

    if (isRapidBurst && typeof setTimeout === 'function') {
      supersedeQueued();
      hostThemeWriteQueued = { mode: targetMode, resolvers: [resolve] };
      scheduleBurstDrain();
      return;
    }

    burstConfirmedMode = null;
    burstConfirmedAt = 0;
    if (hostThemeWriteBurstTimer != null) {
      try { clearTimeout(hostThemeWriteBurstTimer); } catch { }
      hostThemeWriteBurstTimer = null;
      hostThemeWriteBurstStartedAt = 0;
    }
    supersedeQueued();
    void runLoop(targetMode, [resolve]);
  });
}

function getThemeSyncState() {
  return {
    ...lastThemeSyncState,
    themeMode: currentThemeMode,
    activeTheme: resolveTheme(),
    preTakeoverHostThemeMode,
    lastAppliedHostThemeMode
  };
}

/**
 * 同帧同步左上角三态明暗开关的滑块位置与调色板。
 */
function syncMenuBarThemeSwitchNow(explicitEffective = null) {
  try {
    if (typeof menuBarThemeSwitch !== 'undefined' && menuBarThemeSwitch?.host?.isConnected) {
      const targetMode = (typeof themeTransitionTargetMode !== 'undefined' && themeTransitionTargetMode) || currentThemeMode;
      const eff = explicitEffective || resolveTheme();
      menuBarThemeSwitch.sync?.(targetMode, eff);
      menuBarThemeSwitch.refreshPalette?.(true, eff);
    }
  } catch { }
}

/**
 * 宿主主题异步翻转后补做一次短延时校准，确保宿主类名切完后滑块与轨道调色板完全一致。
 */
function scheduleMenuBarThemeSwitchPostSync(expectedSeq) {
  const run = () => {
    if (expectedSeq != null && expectedSeq !== themeSyncSeq) return;
    if (typeof state !== 'undefined' && state?.disposed) return;
    syncMenuBarThemeSwitchNow();
  };
  try {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    }
  } catch { }
  try {
    setTimeout(run, 80);
  } catch { }
}

function commitPluginThemeAtomically(opts = {}) {
  atomicHostSyncHold = null;
  if (typeof themeTransitionTargetMode !== 'undefined') themeTransitionTargetMode = null;
  isThemeTransitionActive = false;
  themeTransitionStartedAt = 0;
  try { document.documentElement?.removeAttribute?.('data-ag-theme-transitioning'); } catch { }
  try { if (typeof menuBarThemeSwitch !== 'undefined') menuBarThemeSwitch?.setSyncing?.(false); } catch { }
  try { if (typeof el === 'function') el('fsp-root')?.removeAttribute?.('data-theme-syncing'); } catch { }
  try { if (typeof compactRightPaneCtrl !== 'undefined') compactRightPaneCtrl?.setSyncing?.(false); } catch { }
  const activeMode = opts?.targetMode || desiredHostThemeMode || currentThemeMode;
  if (['auto', 'light', 'dark'].includes(activeMode) && currentThemeMode !== activeMode) {
    currentThemeMode = activeMode;
  }
  const targetEff = (opts?.targetEff === 'light' || opts?.targetEff === 'dark')
    ? opts.targetEff
    : resolveTheme();
  let hostEffNow = targetEff;
  try { hostEffNow = getSystemTheme(); } catch { }
  if (hostEffNow === targetEff) {
    clearPendingHostThemeFlipIfMatched(targetEff);
    if (optimisticAutoTarget && optimisticAutoTarget.eff === targetEff) optimisticAutoTarget = null;
  } else {
    pendingHostThemeFlip = { target: targetEff, untilMs: Math.max(pendingHostThemeFlip?.untilMs || 0, Date.now() + 900) };
    if (currentThemeMode === 'auto') {
      optimisticAutoTarget = { eff: targetEff, untilMs: Math.max(optimisticAutoTarget?.untilMs || 0, Date.now() + 600) };
    }
  }
  applyTheme({ deferHeavy: false, atomicCommit: true, effectiveOverride: targetEff });
}

/**
 * 全插件统一主题模式切换入口：
 * - 显式 light/dark：由插件主导，同步写入整个 Antigravity 客户端（JetboxWriteState）并记录接管前模式；
 * - 切回 auto（跟随宿主）：仅当宿主当前值仍等于插件上次主动覆盖值时恢复接管前模式，保留用户后续在原生外观页的修改。
 */
async function setPluginThemeMode(mode, opts = {}) {
  if (!['auto', 'light', 'dark'].includes(mode)) {
    return { ok: false, error: 'invalid_theme_mode', mode: currentThemeMode };
  }
  try {
    if (typeof hostSettingsCtrl !== 'undefined') hostSettingsCtrl?.noteThemeFlip?.();
  } catch { }
  const source = opts.source || 'user';
  const shouldPersist = opts.persist !== false;
  const shouldSyncHost = opts.syncHost !== false;
  const debounceMs = Number.isFinite(Number(opts.debounceMs)) ? Math.max(0, Number(opts.debounceMs)) : 0;
  const holdPluginDomForHostSync = Boolean(
    opts.atomicWithHost
    || (atomicHostSyncHold && atomicHostSyncHold.mode === mode && source === 'menubar')
  );
  const explicitDeferHeavy = Boolean(opts.deferHeavy || isThemeTransitionActive);
  const fastSet = Boolean(opts.fastSet || source === 'menubar');
  const hasHostThemeBridge = Boolean(
    (typeof window !== 'undefined' && typeof window.contextMeterAPI?.hostTheme === 'function')
    || (typeof hasLiveHttpBridge === 'function' && hasLiveHttpBridge())
  );
  const coalesceSyncWrite = Boolean(shouldSyncHost && hasHostThemeBridge && debounceMs === 0 && (mode === 'light' || mode === 'dark'));
  const deferHeavy = Boolean(explicitDeferHeavy || coalesceSyncWrite);
  const prevMode = currentThemeMode;
  currentThemeMode = mode;
  // Invalidate any earlier in-flight bridge get() snapshot so it cannot clobber or double-fire after this switch
  ++hostThemeReadSequence;
  invalidateHostThemeProbeCache();
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem('ag_theme_mode', mode);
  } catch { }
  // For menubar "Follow System" (hostFollowSystem), compute OS polarity immediately at t=0ms
  // and keep a bounded optimistic window (600ms or until host DOM actually flips) so neither
  // fast sysRes.ok return nor deferred flush snaps the UI back to the stale host polarity.
  optimisticAutoTarget = null;
  if (mode === 'auto' && opts.hostFollowSystem === true) {
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        const osEff = window.matchMedia('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark';
        optimisticAutoTarget = { eff: osEff, untilMs: Date.now() + 600 };
      }
    } catch { }
  }
  const expectedFlipTarget = (mode === 'light' || mode === 'dark') ? mode : (optimisticAutoTarget?.eff || expectedEffForThemeMode(mode));
  if (shouldSyncHost || source === 'menubar') {
    desiredHostThemeMode = mode;
    desiredHostThemeEff = expectedFlipTarget;
  }
  if (shouldSyncHost && expectedFlipTarget) {
    try {
      if (getSystemTheme() !== expectedFlipTarget) {
        pendingHostThemeFlip = { target: expectedFlipTarget, untilMs: Date.now() + 1500 };
      } else {
        clearPendingHostThemeFlipIfMatched(expectedFlipTarget);
      }
    } catch { }
  } else if (!shouldSyncHost) {
    pendingHostThemeFlip = null;
  }
  if (!holdPluginDomForHostSync) {
    applyTheme({ deferHeavy });
    if (source !== 'menubar') {
      syncMenuBarThemeSwitchNow();
    }
    if (!deferHeavy && typeof renderQuotaBoard === 'function' && typeof lastComputedQuotaView !== 'undefined' && lastComputedQuotaView && !quotaBoardCtrl?.isAnimating?.()) {
      try { renderQuotaBoard(Date.now(), { animate: false, forceStatic: true }); } catch { }
    }
    if (!deferHeavy && typeof syncHostSettingsUi === 'function') {
      try { syncHostSettingsUi(); } catch { }
    }
    if (!deferHeavy && typeof sidebarAccountCtrl !== 'undefined' && typeof sidebarAccountCtrl?.syncTheme === 'function') {
      try { sidebarAccountCtrl.syncTheme(); } catch { }
    }
  }
  if (shouldPersist && typeof saveSettingsPayloadBridge === 'function') {
    // 主题模式点击当帧已乐观应用 CSS 变量与 data-theme，落盘桥接放入异步任务避免阻塞点击帧
    const persistSeq = ++_themeModePersistSeq;
    const persistMode = mode;
    if (_themeModePersistTimer) {
      try { clearTimeout(_themeModePersistTimer); } catch { }
      _themeModePersistTimer = null;
    }
    const flushPersist = () => {
      _themeModePersistTimer = null;
      if (persistSeq !== _themeModePersistSeq || (typeof state !== 'undefined' && state?.disposed)) return;
      try { void saveSettingsPayloadBridge({ themeMode: persistMode }); } catch { }
    };
    if (typeof setTimeout === 'function') {
      _themeModePersistTimer = setTimeout(flushPersist, 0);
    } else {
      Promise.resolve().then(flushPersist);
    }
  }
  if (!shouldSyncHost) {
    lastThemeSyncState = { ok: true, mode, hostMode: null, source, error: null, seq: themeSyncSeq, updatedAtMs: Date.now() };
    return { ok: true, mode, localOnly: true };
  }

  const mySeq = ++themeSyncSeq;
  if (themeSyncDebounceTimer) {
    clearTimeout(themeSyncDebounceTimer);
    themeSyncDebounceTimer = null;
  }

  const syncPostWriteUi = (syncDefer) => {
    if (syncDefer) return;
    if (typeof renderQuotaBoard === 'function' && typeof lastComputedQuotaView !== 'undefined' && lastComputedQuotaView && !quotaBoardCtrl?.isAnimating?.()) {
      try { renderQuotaBoard(Date.now(), { animate: false, forceStatic: true }); } catch { }
    }
    if (typeof syncHostSettingsUi === 'function') {
      try { syncHostSettingsUi(); } catch { }
    }
    if (typeof sidebarAccountCtrl !== 'undefined' && typeof sidebarAccountCtrl?.syncTheme === 'function') {
      try { sidebarAccountCtrl.syncTheme(); } catch { }
    }
  };

  const executeSync = async () => {
    if (mySeq !== themeSyncSeq) return { ok: true, stale: true, mode };
    // 菜单栏三态开关明确点击目标模式时走直写通道：省去前置串行 get 往返，使滑块一动即刻发往宿主换色
    if (fastSet && (mode === 'light' || mode === 'dark')) {
      if (!lastAppliedHostThemeMode && !preTakeoverHostThemeMode) {
        preTakeoverHostThemeMode = opts.hostBeforeMode || 'auto';
      }
      suppressHostThemeObserverUntil = Date.now() + 900;
      const writeRes = await enqueueSingleFlightHostThemeWrite(mode, { seq: mySeq });
      if (mySeq !== themeSyncSeq || writeRes?.stale) return { ok: true, stale: true, mode };
      ++hostThemeReadSequence;
      if (writeRes?.ok) {
        lastAppliedHostThemeMode = mode;
        persistThemeTakeoverMeta();
        suppressHostThemeObserverUntil = Date.now() + 700;
        try {
          if (getSystemTheme() !== mode) pendingHostThemeFlip = { target: mode, untilMs: Date.now() + 350 };
          else pendingHostThemeFlip = null;
        } catch { }
        lastThemeSyncState = { ok: true, mode, hostMode: writeRes.mode || mode, source, fastSet: true, error: null, seq: mySeq, updatedAtMs: Date.now() };
        const { changed: seedsUpdated } = mergeHostThemeConfigSeeds(writeRes);
        if (atomicHostSyncHold && atomicHostSyncHold.mode === mode) {
          return lastThemeSyncState;
        }
        const keepDeferred = Boolean(isThemeTransitionActive || opts.deferHeavy);
        if (keepDeferred) {
          if (seedsUpdated || resolveTheme() !== lastAppliedThemeSig.split('|')[0]) {
            applyTheme({ deferHeavy: true });
          }
        } else {
          // Single-pass final commit (merges any seeds returned by writeRes with the t=0 deferred pass -> strictly 1 event)
          applyTheme({ deferHeavy: false });
          syncPostWriteUi(false);
        }
        if (source !== 'menubar') {
          syncMenuBarThemeSwitchNow();
          scheduleMenuBarThemeSwitchPostSync(mySeq);
        }
        return lastThemeSyncState;
      }
      if (writeRes?.unsupported || writeRes?.timeout) {
        pendingHostThemeFlip = null;
        lastThemeSyncState = {
          ok: false,
          ...(writeRes?.unsupported ? { unsupported: true } : { timeout: true }),
          mode,
          hostMode: null,
          source,
          error: writeRes.error || (writeRes?.timeout ? 'host_theme_write_timeout' : 'host_theme_bridge_unavailable'),
          seq: mySeq,
          updatedAtMs: Date.now()
        };
        if (coalesceSyncWrite && !isThemeTransitionActive && !opts.deferHeavy && !atomicHostSyncHold) {
          applyTheme({ deferHeavy: false });
          syncPostWriteUi(false);
        }
        return lastThemeSyncState;
      }
    }
    if (fastSet && mode === 'auto' && opts.hostFollowSystem === true) {
      suppressHostThemeObserverUntil = Date.now() + 900;
      const sysRes = await enqueueSingleFlightHostThemeWrite('auto', { seq: mySeq });
      if (mySeq !== themeSyncSeq || sysRes?.stale) return { ok: true, stale: true, mode };
      ++hostThemeReadSequence;
      if (sysRes?.ok) {
        lastAppliedHostThemeMode = null;
        preTakeoverHostThemeMode = null;
        persistThemeTakeoverMeta();
        suppressHostThemeObserverUntil = Date.now() + 700;
        try {
          const autoTargetEff = optimisticAutoTarget?.eff || resolveTheme();
          if (getSystemTheme() !== autoTargetEff) pendingHostThemeFlip = { target: autoTargetEff, untilMs: Date.now() + 350 };
          else pendingHostThemeFlip = null;
        } catch { }
        mergeHostThemeConfigSeeds(sysRes);
        lastThemeSyncState = { ok: true, mode: 'auto', hostMode: 'auto', restoredHost: false, source, fastSet: true, error: null, seq: mySeq, updatedAtMs: Date.now() };
        if (atomicHostSyncHold && atomicHostSyncHold.mode === 'auto') {
          return lastThemeSyncState;
        }
        applyTheme({ deferHeavy: Boolean(isThemeTransitionActive || opts.deferHeavy || deferredThemeHeavyWorkTimer != null) });
        if (source !== 'menubar') {
          syncMenuBarThemeSwitchNow();
          scheduleMenuBarThemeSwitchPostSync(mySeq);
        }
        for (const delayMs of [140, 420, 950]) {
          setTimeout(() => {
            if (mySeq !== themeSyncSeq || currentThemeMode !== 'auto' || state?.disposed) return;
            if (atomicHostSyncHold || isStaleHostPolarityDuringReconcile(getSystemTheme())) return;
            try { applyTheme({ deferHeavy: Boolean(isThemeTransitionActive || deferredThemeHeavyWorkTimer != null) }); } catch { }
          }, delayMs);
        }
        return lastThemeSyncState;
      }
      if (sysRes?.unsupported || sysRes?.timeout) {
        optimisticAutoTarget = null;
        pendingHostThemeFlip = null;
        lastThemeSyncState = {
          ok: false,
          ...(sysRes?.unsupported ? { unsupported: true } : { timeout: true }),
          mode,
          hostMode: null,
          source,
          error: sysRes.error || (sysRes?.timeout ? 'host_theme_write_timeout' : 'host_theme_bridge_unavailable'),
          seq: mySeq,
          updatedAtMs: Date.now()
        };
        if (sysRes?.unsupported && !isThemeTransitionActive && !opts.deferHeavy && !atomicHostSyncHold) {
          applyTheme({ deferHeavy: false });
        }
        return lastThemeSyncState;
      }
    }
    const readRes = await invokeHostThemeBridge({ action: 'get' });
    if (mySeq !== themeSyncSeq) return { ok: true, stale: true, mode };
    if (readRes?.unsupported) {
      pendingHostThemeFlip = null;
      lastThemeSyncState = { ok: false, unsupported: true, mode, hostMode: null, source, error: readRes.error || 'host_theme_bridge_unavailable', seq: mySeq, updatedAtMs: Date.now() };
      if (coalesceSyncWrite && !isThemeTransitionActive && !opts.deferHeavy) {
        applyTheme({ deferHeavy: false });
        syncPostWriteUi(false);
      }
      return lastThemeSyncState;
    }
    if (readRes?.ok) mergeHostThemeConfigSeeds(readRes);
    const currentHostMode = readRes?.ok && ['auto', 'light', 'dark'].includes(readRes.mode)
      ? readRes.mode
      : null;

    if (mode === 'light' || mode === 'dark') {
      // 首次从 auto 接管时记录接管前宿主模式（不覆写已有的接管前记录）
      if (!lastAppliedHostThemeMode && !preTakeoverHostThemeMode) {
        preTakeoverHostThemeMode = currentHostMode || 'auto';
      }
      // 幂等判等：宿主已等于目标模式时仅更新状态不重复写 RPC
      if (currentHostMode === mode) {
        lastAppliedHostThemeMode = mode;
        persistThemeTakeoverMeta();
        suppressHostThemeObserverUntil = Date.now() + 500;
        lastThemeSyncState = { ok: true, mode, hostMode: currentHostMode, source, idempotent: true, error: null, seq: mySeq, updatedAtMs: Date.now() };
        const keepDeferred = Boolean(isThemeTransitionActive || opts.deferHeavy);
        applyTheme({ deferHeavy: keepDeferred });
        syncPostWriteUi(keepDeferred);
        if (source !== 'menubar') {
          syncMenuBarThemeSwitchNow();
          scheduleMenuBarThemeSwitchPostSync(mySeq);
        }
        return lastThemeSyncState;
      }
      suppressHostThemeObserverUntil = Date.now() + 900;
      const writeRes = await enqueueSingleFlightHostThemeWrite(mode, { seq: mySeq });
      if (mySeq !== themeSyncSeq || writeRes?.stale) return { ok: true, stale: true, mode };
      ++hostThemeReadSequence;
      if (writeRes?.ok) {
        lastAppliedHostThemeMode = mode;
        persistThemeTakeoverMeta();
        suppressHostThemeObserverUntil = Date.now() + 700;
        try {
          if (getSystemTheme() !== mode) pendingHostThemeFlip = { target: mode, untilMs: Date.now() + 350 };
          else pendingHostThemeFlip = null;
        } catch { }
        mergeHostThemeConfigSeeds(writeRes);
        lastThemeSyncState = { ok: true, mode, hostMode: writeRes.mode || mode, source, error: null, seq: mySeq, updatedAtMs: Date.now() };
        const keepDeferred = Boolean(isThemeTransitionActive || opts.deferHeavy);
        applyTheme({ deferHeavy: keepDeferred });
        syncPostWriteUi(keepDeferred);
        if (source !== 'menubar') {
          syncMenuBarThemeSwitchNow();
          scheduleMenuBarThemeSwitchPostSync(mySeq);
        }
        return lastThemeSyncState;
      }
      pendingHostThemeFlip = null;
      // 写入失败：回读宿主当前实际值并记录真实失败反馈，不伪报成功
      const rb = await invokeHostThemeBridge({ action: 'get' });
      if (mySeq !== themeSyncSeq) return { ok: true, stale: true, mode };
      const rbMode = rb?.ok && ['auto', 'light', 'dark'].includes(rb.mode) ? rb.mode : currentHostMode;
      lastThemeSyncState = {
        ok: false,
        mode,
        prevMode,
        hostMode: rbMode,
        source,
        error: writeRes?.error || 'host_theme_write_failed',
        seq: mySeq,
        updatedAtMs: Date.now()
      };
      if (coalesceSyncWrite && !isThemeTransitionActive && !opts.deferHeavy) {
        applyTheme({ deferHeavy: false });
        syncPostWriteUi(false);
      }
      if (typeof showNativeSettingsToast === 'function' && typeof t === 'function') {
        try { showNativeSettingsToast(t('theme.syncFailed', { err: lastThemeSyncState.error })); } catch { }
      }
      if (typeof syncHostSettingsUi === 'function') { try { syncHostSettingsUi(); } catch { } }
      return lastThemeSyncState;
    }

    // 切回跟随宿主 (auto)
    let restoredHost = false;
    let finalHostMode = currentHostMode;
    // 菜单行「跟随系统」紧接着就会把宿主写成跟随系统：此时再先还原接管前模式会让宿主连换两次主题（两段整窗卡顿 + 一次错色闪烁）
    if (opts.hostFollowSystem !== true && lastAppliedHostThemeMode && currentHostMode === lastAppliedHostThemeMode && preTakeoverHostThemeMode && preTakeoverHostThemeMode !== currentHostMode) {
      suppressHostThemeObserverUntil = Date.now() + 900;
      const restoreRes = await enqueueSingleFlightHostThemeWrite(preTakeoverHostThemeMode, { seq: mySeq });
      if (mySeq !== themeSyncSeq || restoreRes?.stale) return { ok: true, stale: true, mode };
      ++hostThemeReadSequence;
      if (restoreRes?.ok) {
        restoredHost = true;
        finalHostMode = restoreRes.mode || preTakeoverHostThemeMode;
        suppressHostThemeObserverUntil = Date.now() + 700;
        mergeHostThemeConfigSeeds(restoreRes);
      } else {
        const rb = await invokeHostThemeBridge({ action: 'get' });
        if (mySeq !== themeSyncSeq) return { ok: true, stale: true, mode };
        finalHostMode = rb?.ok ? rb.mode : currentHostMode;
        lastThemeSyncState = {
          ok: false,
          mode: 'auto',
          hostMode: finalHostMode,
          source,
          error: restoreRes?.error || 'host_theme_restore_failed',
          seq: mySeq,
          updatedAtMs: Date.now()
        };
        applyTheme();
        return lastThemeSyncState;
      }
    }
    // 菜单行三态控件的「跟随系统」：直接使用宿主自己的跟随系统设置（THEME_MODE_INHERIT），客户端与插件一起随系统变色
    if (opts.hostFollowSystem === true && finalHostMode !== 'auto') {
      suppressHostThemeObserverUntil = Date.now() + 900;
      const sysRes = await enqueueSingleFlightHostThemeWrite('auto', { seq: mySeq });
      if (mySeq !== themeSyncSeq || sysRes?.stale) return { ok: true, stale: true, mode };
      ++hostThemeReadSequence;
      if (sysRes?.ok) {
        finalHostMode = 'auto';
        suppressHostThemeObserverUntil = Date.now() + 700;
        mergeHostThemeConfigSeeds(sysRes);
      } else {
        lastThemeSyncState = { ok: false, mode: 'auto', hostMode: finalHostMode, source, error: sysRes?.error || 'host_theme_follow_system_failed', seq: mySeq, updatedAtMs: Date.now() };
        applyTheme();
        if (typeof showNativeSettingsToast === 'function' && typeof t === 'function') {
          try { showNativeSettingsToast(t('theme.syncFailed', { err: lastThemeSyncState.error })); } catch { }
        }
        return lastThemeSyncState;
      }
    }
    // 无论是否需要还原（若用户已手动改过宿主则保留用户选择），释放插件主动接管状态
    lastAppliedHostThemeMode = null;
    preTakeoverHostThemeMode = null;
    persistThemeTakeoverMeta();
    lastThemeSyncState = {
      ok: true,
      mode: 'auto',
      hostMode: finalHostMode,
      restoredHost,
      source,
      error: null,
      seq: mySeq,
      updatedAtMs: Date.now()
    };
    applyTheme();
    if (source !== 'menubar') {
      syncMenuBarThemeSwitchNow();
      scheduleMenuBarThemeSwitchPostSync(mySeq);
    }
    // 宿主写入后异步换主题类名；补几次校对，确保插件落到宿主最终的明暗
    for (const delayMs of [160, 480, 1100, 2400]) {
      setTimeout(() => {
        if (mySeq !== themeSyncSeq || currentThemeMode !== 'auto' || state?.disposed) return;
        try { applyTheme(); } catch { }
      }, delayMs);
    }
    if (typeof syncHostSettingsUi === 'function') { try { syncHostSettingsUi(); } catch { } }
    return lastThemeSyncState;
  };

  if (debounceMs > 0) {
    return new Promise((resolve) => {
      themeSyncDebounceTimer = setTimeout(() => {
        themeSyncDebounceTimer = null;
        void executeSync().then(resolve);
      }, debounceMs);
    });
  }
  return executeSync();
}

function applyTheme(opts = {}) {
  invalidateHostThemeProbeCache();
  const activeTheme = (opts?.effectiveOverride === 'light' || opts?.effectiveOverride === 'dark')
    ? opts.effectiveOverride
    : resolveTheme();
  const isLight = activeTheme === 'light';
  const deferHeavy = Boolean(opts?.deferHeavy || isThemeTransitionActive);
  const sig = `${activeTheme}|${currentThemeMode}`;
  const hadPrevAppliedTheme = Boolean(lastAppliedThemeSig);
  const themeChanged = sig !== lastAppliedThemeSig;
  lastAppliedThemeSig = sig;
  activeThemeTxId = ++themeTxSeq;
  cancelOptimisticFspThemeRaf();
  if (typeof headStyleDebounceTimer !== 'undefined' && headStyleDebounceTimer) {
    try { clearTimeout(headStyleDebounceTimer); } catch { }
    headStyleDebounceTimer = null;
  }
  // Phase 0 (READ-ONLY): capture host root styles & accent BEFORE any DOM attribute/style write
  // so zero write-then-read forced synchronous style recalculations occur on the click path.
  const stylePair = _readHostRootStylePair();
  const toneKey = isLight ? 'light' : 'dark';
  const awaitingHostFlip = isAwaitingHostPolarityFlip(activeTheme, { deferHeavy });
  const preAccentHex = resolvePreferredHostAccentColor(activeTheme, {
    _stylePair: stylePair,
    skipDomScan: Boolean(deferHeavy || opts?.atomicCommit),
    preferCachedAccent: Boolean(opts?.atomicCommit),
    deferHeavy,
    _awaitingHostPolarityFlip: awaitingHostFlip
  });
  let chatCanvasBg = '';
  try { if (typeof syncHostChatCanvasBg === 'function') chatCanvasBg = syncHostChatCanvasBg(isLight) || ''; } catch { }
  const chatHex = (!customColors.panelBg && chatCanvasBg) ? normalizeHex(chatCanvasBg) : '';
  const effectiveChatBg = (chatHex && !isStockHostSurface(chatHex) && isColorMatchingThemeTone(chatHex, isLight)) ? chatHex : '';
  const precomputedTokens = resolveHostThemeSurfaceTokens(isLight, {
    _stylePair: stylePair,
    _awaitingHostPolarityFlip: awaitingHostFlip,
    ...(effectiveChatBg ? { chatCanvasBg: effectiveChatBg } : {})
  });

  // Phase 1 (SINGLE ATOMIC BATCH WRITE): apply host data-theme, final surface CSS vars, accent CSS vars & FSP tone class together.
  if (host.getAttribute?.('data-theme') !== activeTheme) {
    host.setAttribute('data-theme', activeTheme);
  }
  const surfaceSync = syncHostThemeSurfaceCssVars(isLight, {
    suppressEvent: true,
    _stylePair: stylePair,
    _precomputedTokens: precomputedTokens
  });
  const surfaceChanged = Boolean(surfaceSync.changed);
  const tokenChanged = surfaceChanged || surfaceSync.tokenSig !== lastCommittedTokenSig;
  lastCommittedTokenSig = surfaceSync.tokenSig;
  if (hadPrevAppliedTheme && (themeChanged || tokenChanged)) {
    beginInstantThemeSwitchFrame();
  }
  const btns = [el('theme-toggle'), el('theme-toggle-tokens')].filter(Boolean);
  const THEME_ICON_AUTO_LIGHT = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"></circle><path d="M8 2.5v11"></path><path d="M8 5.2l2.8 2.8M8 8.2l2.2 2.2"></path></svg>';
  const THEME_ICON_AUTO_DARK = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"></circle><path d="M8 2.5v11"></path><path d="M8 5.2L5.2 8M8 8.2l-2.2 2.2"></path></svg>';
  const THEME_ICON_SUN = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="3.2"></circle><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.15 1.15M11.25 11.25l1.15 1.15M12.4 3.6l-1.15 1.15M4.75 11.25 3.6 12.4"></path></svg>';
  const THEME_ICON_MOON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.2 10.1A5.6 5.6 0 0 1 5.9 2.8a5.6 5.6 0 1 0 7.3 7.3Z"></path></svg>';
  btns.forEach(btn => {
    if (currentThemeMode === 'auto') {
      btn.innerHTML = isLight ? THEME_ICON_AUTO_LIGHT : THEME_ICON_AUTO_DARK;
      btn.title = t('theme.autoTitle', { mode: isLight ? t('theme.light') : t('theme.dark') });
    } else if (currentThemeMode === 'light') {
      btn.innerHTML = THEME_ICON_SUN;
      btn.title = t('theme.lightTitle');
    } else {
      btn.innerHTML = THEME_ICON_MOON;
      btn.title = t('theme.darkTitle');
    }
  });
  if (deferHeavy) {
    // Mark explicit fanout dirty flag so flushDeferredThemeHeavyWork ALWAYS completes single-pass fanout
    // even when surfaceSync.changed is false on the deferred pass.
    pendingThemeFanout = true;
    pendingPaletteEventDetail = { activeTheme, isLight, tokenSig: surfaceSync.tokenSig, tokens: surfaceSync };
    // Light-only accent CSS var write using pre-read accent & surface tokens (0 getComputedStyle!) + instant FSP root class flip
    try {
      syncHostAccentCssVar({
        force: Boolean(tokenChanged || themeChanged),
        lightOnly: true,
        _precomputedAccent: preAccentHex,
        _surfaceTokens: surfaceSync,
        _awaitingHostPolarityFlip: awaitingHostFlip
      });
    } catch { }
    syncFspRootToneClassesFast(isLight);
    // Immediately sync ALL lightweight visible floating bars & chrome at t=0ms (0ms lag on orb / capsule / session tabs / sidebar status / topbar switch)
    try {
      const panelTone = host.getAttribute?.('data-panel-tone') || (isLight ? 'light' : '');
      const lightChromeNodes = [
        typeof radialHost !== 'undefined' ? radialHost : null,
        typeof csbFloatHost !== 'undefined' ? csbFloatHost : null,
        typeof mainCapsuleHostEl !== 'undefined' ? mainCapsuleHostEl : null,
        typeof classicTopbarHostEl !== 'undefined' ? classicTopbarHostEl : null,
        typeof sessionTabsHostEl !== 'undefined' ? sessionTabsHostEl : null,
        typeof document !== 'undefined' ? document.getElementById?.('ag-dual-mode-showcase-overlay') : null
      ].filter(Boolean);
      for (const n of lightChromeNodes) {
        if (n.getAttribute?.('data-theme') !== activeTheme) n.setAttribute?.('data-theme', activeTheme);
        if (panelTone) {
          if (n.getAttribute?.('data-panel-tone') !== panelTone) n.setAttribute?.('data-panel-tone', panelTone);
        } else {
          n.removeAttribute?.('data-panel-tone');
        }
      }
    } catch { }
    syncSessionTabsThemeTokensFast(surfaceSync, isLight, activeTheme);
    try {
      if (typeof sidebarStatusCtrl !== 'undefined' && sidebarStatusCtrl) {
        sidebarStatusCtrl.setTheme?.(activeTheme, { lightOnly: true });
      }
    } catch { }
    try {
      if (typeof sessionStatusPillCtrl !== 'undefined' && sessionStatusPillCtrl?.host?.isConnected) {
        const pillTone = surfaceSync.popoverTone || host?.getAttribute?.('data-panel-tone') || activeTheme;
        sessionStatusPillCtrl.sync?.({ theme: pillTone });
      }
    } catch { }
    try {
      if (typeof menuBarThemeSwitch !== 'undefined' && menuBarThemeSwitch?.host?.isConnected) {
        const targetMode = (typeof themeTransitionTargetMode !== 'undefined' && themeTransitionTargetMode) || currentThemeMode;
        if (!menuBarThemeSwitch.isBusy?.()) menuBarThemeSwitch.sync?.(targetMode, activeTheme);
        menuBarThemeSwitch.refreshPalette?.(true, activeTheme);
      }
    } catch { }
    try { if (typeof pushThemeToNativeSwarmFrame === 'function') pushThemeToNativeSwarmFrame({ isDark: !isLight }); } catch { }
    // Optimistically repaint visible Full Workbench <canvas> charts on the next frame (~16ms)
    // when target-polarity palette tokens are already warm, eliminating the 260-350ms two-stage
    // tear during slow desktop RPCs while staying <1ms on the click path and deduplicating via
    // isFspSyncedToPaletteSig when flushDeferredThemeHeavyWork() settles.
    const hasWarmSeeds = hasMeaningfulHostThemeSeeds(cachedHostThemeSeeds?.[toneKey]);
    const hasWarmObserved = Boolean(cachedObservedHostPolarity?.[toneKey]?.observed);
    const hasWarmTargetTokens = awaitingHostFlip
      ? Boolean(hasWarmSeeds || cachedHostThemeConfigAccent?.[toneKey] || hasWarmObserved)
      : Boolean(surfaceSync.cacheHit || hasWarmSeeds || hasWarmObserved);
    const fspCtrlForOpt = getExistingFullSessionPanelCtrl();
    if (
      hasWarmTargetTokens
      && typeof requestAnimationFrame === 'function'
      && isFspVisibleForThemeRedraw(fspCtrlForOpt)
    ) {
      const optimisticPaletteSig = buildPaletteEventSig(surfaceSync.tokenSig, lastAppliedHostAccentSig, activeTheme);
      if (!isFspSyncedToPaletteSig(fspCtrlForOpt, optimisticPaletteSig) || deferredFspThemeDirty) {
        const optSeq = ++optimisticFspThemeSeq;
        const optTheme = activeTheme;
        const optTokens = surfaceSync;
        optimisticFspThemeRaf = requestAnimationFrame(() => {
          optimisticFspThemeRaf = null;
          if (optSeq !== optimisticFspThemeSeq || (typeof state !== 'undefined' && state?.disposed)) return;
          notifyFspThemeOnly(optTheme, optimisticPaletteSig, { tokens: optTokens });
        });
      }
    }
    scheduleDeferredThemeHeavyWork(60);
    return;
  }
  // Cancel any stale deferred heavy timer/sub-queue before executing synchronous commit
  if (deferredThemeHeavyWorkTimer) {
    clearTimeout(deferredThemeHeavyWorkTimer);
    deferredThemeHeavyWorkTimer = null;
  }
  cancelDeferredThemeSubQueues();
  deferredThemeSeq += 1;
  // Step 2: Update accent contrast tokens against freshly computed surface tokens (zero post-write style recalc)
  const needsFanout = Boolean(tokenChanged || surfaceSync.changed || themeChanged || pendingThemeFanout || opts?.forceFanout);
  const fullThemeSig = `${activeTheme}|${currentThemeMode}|${surfaceSync.rawHostBg}|${customColors.panelBg || ''}`;
  _lastAppliedFullThemeSig = fullThemeSig;
  syncHostAccentCssVar({
    force: needsFanout,
    _precomputedAccent: preAccentHex,
    _surfaceTokens: surfaceSync,
    _awaitingHostPolarityFlip: awaitingHostFlip
  });
  // Step 3: Single-source-of-truth fanout to all child hosts & controllers
  const hadPendingFanout = Boolean(pendingThemeFanout || pendingObserverCommitAfterTransition || pendingPaletteEventDetail || opts?.forceFanout);
  pendingThemeFanout = false;
  pendingObserverCommitAfterTransition = false;
  pendingPaletteEventDetail = null;
  const atomicVisibleCardIds = (
    opts?.atomicCommit
    && prewarmedFspVisibleCardIds
    && (Date.now() - prewarmedFspVisibleCardIds.at) < 1200
  ) ? prewarmedFspVisibleCardIds.ids : null;
  if (opts?.atomicCommit) prewarmedFspVisibleCardIds = null;
  syncFspRootToneClassesFast(isLight);
  if (needsFanout || hadPendingFanout || opts?.atomicCommit) {
    fanoutThemeToAllSurfaces(activeTheme, { surfaceTokens: surfaceSync, atomicCommit: Boolean(opts?.atomicCommit) });
  }
  if (!opts?.atomicCommit) {
    try { if (typeof syncObservedHeadHostColors === 'function') syncObservedHeadHostColors(stylePair); } catch { }
  }
  const paletteSig = buildPaletteEventSig(surfaceSync.tokenSig, lastAppliedHostAccentSig, activeTheme);
  if (tokenChanged || themeChanged || hadPendingFanout) {
    dispatchHostThemePaletteChangeOnce({
      sig: paletteSig,
      tokenSig: surfaceSync.tokenSig,
      tokens: surfaceSync,
      visibleCardIds: atomicVisibleCardIds,
      isLight,
      activeTheme,
      deferHeavy: false,
      pureThemeFlip: true
    });
  }
  if (opts?.atomicCommit) {
    // Keep the atomic composite frame lean: update lightweight CSS heatmap vars synchronously and
    // defer color-picker swatch sync / hidden charts / native overlay IPC to Frame 2/3.
    deferredPanelThemeDirty = true;
    applyHeatmapPalette();
    // menuBarThemeSwitch already precomputed target stops at t=0ms via getTargetTokens;
    // defer post-commit palette polish to Frame 3 (scheduleDeferredThemeHeavyWork) so we avoid
    // a post-write getComputedStyle recalc inside the atomic composite frame.
    notifyFspThemeOnly(activeTheme, paletteSig, { tokens: surfaceSync, visibleCardIds: atomicVisibleCardIds });
    try { if (typeof applyOrbPositionToDom === 'function') applyOrbPositionToDom({ force: true }); } catch { }
    if (!isQuotaPanelVisibleForThemeRedraw()) deferredQuotaThemeDirty = true;
    const settingsVisibleNow = typeof hostSettingsModalOpen === 'undefined' ? false : Boolean(hostSettingsModalOpen);
    if (!settingsVisibleNow) deferredSettingsThemeDirty = true;
    return;
  }
  applyHeatmapPalette();
  syncSwatchAndResetButtons();
  if (themeChanged) refreshActiveChartViews();
  try {
    if (typeof menuBarThemeSwitch !== 'undefined' && menuBarThemeSwitch?.host?.isConnected && !menuBarThemeSwitch.isBusy?.()) {
      const targetMode = (typeof themeTransitionTargetMode !== 'undefined' && themeTransitionTargetMode) || currentThemeMode;
      menuBarThemeSwitch.sync?.(targetMode, activeTheme);
      menuBarThemeSwitch.refreshPalette?.(true, activeTheme);
    }
  } catch { }
  notifyFspThemeOnly(activeTheme, paletteSig, { tokens: surfaceSync });
  try { if (typeof applyOrbPositionToDom === 'function') applyOrbPositionToDom({ force: true }); } catch { }
  syncNativeOverlayTheme();
}

let lastSyncedOverlayKey = '';
let overlayColorProbeEl = null;
const _overlayCssColorCache = new Map();
const MAX_OVERLAY_CSS_COLOR_CACHE = 96;
let _overlayDomProbeCount = 0;

function expandOverlayCssVars(expr, varStyleSource, depth = 0, seen = null) {
  if (!expr || typeof expr !== 'string' || depth > 6 || !/var\s*\(/i.test(expr)) return expr;
  const source = varStyleSource
    || (typeof window?.getComputedStyle === 'function' && typeof document !== 'undefined' && document.documentElement
      ? window.getComputedStyle(document.documentElement)
      : null);
  if (!source || typeof source.getPropertyValue !== 'function') return expr;
  const visited = seen || new Set();
  let out = '';
  let i = 0;
  while (i < expr.length) {
    const idx = expr.slice(i).search(/var\s*\(/i);
    if (idx < 0) { out += expr.slice(i); break; }
    const start = i + idx;
    out += expr.slice(i, start);
    const openParen = expr.indexOf('(', start);
    let d = 1;
    let j = openParen + 1;
    while (j < expr.length && d > 0) {
      if (expr[j] === '(') d += 1;
      else if (expr[j] === ')') d -= 1;
      j += 1;
    }
    if (d !== 0) { out += expr.slice(start); break; }
    const body = expr.slice(openParen + 1, j - 1);
    let commaAt = -1;
    let bd = 0;
    for (let k = 0; k < body.length; k++) {
      if (body[k] === '(') bd += 1;
      else if (body[k] === ')') bd -= 1;
      else if (body[k] === ',' && bd === 0) { commaAt = k; break; }
    }
    const varName = (commaAt >= 0 ? body.slice(0, commaAt) : body).trim();
    const fallback = commaAt >= 0 ? body.slice(commaAt + 1).trim() : '';
    let replacement = '';
    if (/^--[a-zA-Z0-9_-]+$/.test(varName) && !visited.has(varName)) {
      const val = String(source.getPropertyValue(varName) || '').trim();
      if (val) {
        const nextSeen = new Set(visited);
        nextSeen.add(varName);
        replacement = expandOverlayCssVars(val, source, depth + 1, nextSeen);
      }
    }
    if (!replacement && fallback) {
      replacement = expandOverlayCssVars(fallback, source, depth + 1, visited);
    }
    out += replacement || expr.slice(start, j);
    i = j;
  }
  return out;
}

function resolveCssColorToHex(cssExpr, prop = 'color', varStyleSource = null) {
  if (!cssExpr || typeof cssExpr !== 'string') return '';
  const trimmed = cssExpr.trim();
  if (!trimmed || trimmed === 'transparent' || trimmed === 'rgba(0, 0, 0, 0)') return '';
  const direct = normalizeHex(trimmed);
  if (direct) return direct;
  // Pure-JS recursive var(--foo, fallback) expansion using already-sampled computed style (0 DOM probes)
  const expanded = /var\s*\(/i.test(trimmed)
    ? expandOverlayCssVars(trimmed, varStyleSource).trim()
    : trimmed;
  if (!expanded || expanded === 'transparent' || expanded === 'rgba(0, 0, 0, 0)') return '';
  const hexFromExpanded = normalizeHex(expanded);
  if (hexFromExpanded) return hexFromExpanded;
  // Never cache unexpanded dynamic var()/currentColor expressions across theme changes!
  const isDynamic = /\bvar\s*\(|\bcurrentcolor\b/i.test(expanded);
  const cacheKey = isDynamic ? '' : `${prop}|${expanded}`;
  if (cacheKey && _overlayCssColorCache.has(cacheKey)) {
    return _overlayCssColorCache.get(cacheKey) || '';
  }
  try {
    if (typeof document === 'undefined' || !document.body || typeof window?.getComputedStyle !== 'function') return '';
    _overlayDomProbeCount += 1;
    if (!overlayColorProbeEl) {
      overlayColorProbeEl = document.createElement('div');
      if (overlayColorProbeEl.style) {
        overlayColorProbeEl.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;z-index:-1;';
      }
      overlayColorProbeEl.setAttribute?.('aria-hidden', 'true');
    }
    if (!overlayColorProbeEl.isConnected && typeof document.body.appendChild === 'function') {
      document.body.appendChild(overlayColorProbeEl);
    }
    if (!overlayColorProbeEl.style) return '';
    overlayColorProbeEl.style[prop] = '';
    overlayColorProbeEl.style[prop] = expanded;
    const computed = window.getComputedStyle(overlayColorProbeEl)?.[prop] || '';
    const out = normalizeHex(computed) || '';
    if (cacheKey) {
      if (_overlayCssColorCache.size >= MAX_OVERLAY_CSS_COLOR_CACHE) {
        _overlayCssColorCache.delete(_overlayCssColorCache.keys().next().value);
      }
      _overlayCssColorCache.set(cacheKey, out);
    }
    return out;
  } catch {
    return '';
  }
}

function isElementVisibleForOverlay(node, computedStyle) {
  if (!node) return false;
  if (node.hidden === true || node.getAttribute?.('aria-hidden') === 'true') return false;
  if (computedStyle) {
    if (computedStyle.display === 'none' || computedStyle.visibility === 'hidden') return false;
    if (computedStyle.opacity !== undefined && computedStyle.opacity !== '' && Number.parseFloat(String(computedStyle.opacity)) <= 0.01) {
      return false;
    }
  }
  try {
    if (typeof node.getBoundingClientRect === 'function') {
      const rect = node.getBoundingClientRect();
      if (rect && (rect.width <= 0 || rect.height <= 0)) return false;
    }
  } catch { }
  return true;
}

function isOpaqueTitlebarColorCandidate(raw) {
  if (!raw || typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || /^transparent$/i.test(s) || /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0(?:\.0+)?\s*\)$/i.test(s)) return false;
  if (/^#[0-9a-f]{4}$/i.test(s)) {
    return (parseInt(s[4] + s[4], 16) / 255) >= 0.92;
  }
  if (/^#[0-9a-f]{8}$/i.test(s)) {
    return (parseInt(s.slice(7, 9), 16) / 255) >= 0.92;
  }
  const mRgba = s.match(/rgba?\(\s*[^,\/\s)]+\s*[,\s]\s*[^,\/\s)]+\s*[,\s]\s*[^,\/\s)]+\s*[,\/]\s*([^\s)]+)\s*\)/i);
  if (mRgba) {
    const a = parseCssAlpha(mRgba[1]);
    return Number.isFinite(a) && a >= 0.92;
  }
  const mHsla = s.match(/hsla?\(\s*[^,\/\s)]+\s*[,\s]\s*[^,\/\s)]+\s*[,\s]\s*[^,\/\s)]+\s*[,\/]\s*([^\s)]+)\s*\)/i);
  if (mHsla) {
    const a = parseCssAlpha(mHsla[1]);
    return Number.isFinite(a) && a >= 0.92;
  }
  const mColorSrgb = s.match(/^color\(\s*srgb\s+[\d.]+\s+[\d.]+\s+[\d.]+\s*\/\s*([\d.]+%?)\s*\)$/i);
  if (mColorSrgb) {
    const a = parseCssAlpha(mColorSrgb[1]);
    return Number.isFinite(a) && a >= 0.92;
  }
  return true;
}

function resolveNativeTitlebarOverlayColors() {
  let nativeStyleRef = null;
  const pickHex = (candidates, prop = 'color', requireOpaque = false) => {
    for (const raw of candidates) {
      if (!raw || typeof raw !== 'string') continue;
      const tVal = raw.trim();
      if (!tVal || tVal === 'transparent' || tVal === 'rgba(0, 0, 0, 0)') continue;
      if (requireOpaque && !isOpaqueTitlebarColorCandidate(tVal)) continue;
      const hex = normalizeHex(tVal) || resolveCssColorToHex(tVal, prop, nativeStyleRef);
      if (hex) return hex;
    }
    return '';
  };
  // 严格读取宿主系统主题判断深浅色兜底值，避免插件自身切换主题时污染原生窗口控制按钮
  const hostIsLight = getSystemTheme() === 'light';
  try {
    const frameCache = ensureHostThemeFrameCache();
    const nativeStyle = frameCache.csDoc || (typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null);
    nativeStyleRef = nativeStyle;
    const bodyStyle = frameCache.csBody || (typeof getComputedStyle === 'function' && document.body ? getComputedStyle(document.body) : null);
    const menuBarNode = typeof document.querySelector === 'function'
      ? document.querySelector('[data-testid="title-menu-bar"]')
      : null;
    const menuBarStyle = menuBarNode && typeof getComputedStyle === 'function' ? getComputedStyle(menuBarNode) : null;
    const hasVisibleMenuBar = isElementVisibleForOverlay(menuBarNode, menuBarStyle);
    const titlebarNode = typeof document.querySelector === 'function'
      ? document.querySelector('[class*="@container/titlebar"]')
      : null;
    const titlebarStyle = titlebarNode && typeof getComputedStyle === 'function' ? getComputedStyle(titlebarNode) : null;
    const hasVisibleTitlebar = isElementVisibleForOverlay(titlebarNode, titlebarStyle);
    const barNode = hasVisibleTitlebar
      ? titlebarNode
      : (typeof document.querySelector === 'function'
        ? document.querySelector('header, nav, .titlebar')
        : null);
    const barStyle = barNode && typeof getComputedStyle === 'function'
      ? (barNode === titlebarNode ? titlebarStyle : getComputedStyle(barNode))
      : null;
    const sidebarVarRaw = nativeStyle?.getPropertyValue?.('--sidebar') || '';
    const secFgVarRaw = nativeStyle?.getPropertyValue?.('--secondary-foreground') || '';
    const rootBgVarRaw = nativeStyle?.getPropertyValue?.('--background') || '';
    const hostChatBgRaw = nativeStyle?.getPropertyValue?.('--ag-host-chat-bg') || '';
    const auxPanelOpen = document?.documentElement?.getAttribute?.('data-ag-aux-panel-open') === 'true'
      || document?.documentElement?.getAttribute?.('data-ag-browser-pane-open') === 'true';

    // 无独立可见菜单栏的现代一体化顶栏窗口：优先读取主聊天底色 --ag-host-chat-bg、可见 @container/titlebar 真实不透明底色与 --background，
    // 避免更黑的 --vscode-titleBar-activeBackground / --sidebar 覆盖出右上角异色黑补丁块
    let bg = '';
    if (!hasVisibleMenuBar) {
      bg = pickHex([
        hostChatBgRaw,
        hasVisibleTitlebar ? titlebarStyle?.backgroundColor : '',
        rootBgVarRaw,
        rootBgVarRaw ? 'var(--background)' : '',
        isElementVisibleForOverlay(barNode, barStyle) ? barStyle?.backgroundColor : '',
        bodyStyle?.backgroundColor,
        nativeStyle?.getPropertyValue?.('--vscode-titleBar-activeBackground'),
        sidebarVarRaw,
        sidebarVarRaw ? 'var(--sidebar)' : ''
      ], 'backgroundColor', true);
    } else {
      const hostChatBgVarRaw = auxPanelOpen ? hostChatBgRaw : '';
      bg = pickHex([
        hostChatBgVarRaw,
        menuBarStyle?.backgroundColor,
        nativeStyle?.getPropertyValue?.('--vscode-titleBar-activeBackground'),
        sidebarVarRaw,
        sidebarVarRaw ? 'var(--sidebar)' : '',
        hasVisibleTitlebar ? titlebarStyle?.backgroundColor : '',
        barStyle?.backgroundColor,
        rootBgVarRaw,
        bodyStyle?.backgroundColor
      ], 'backgroundColor', true);
    }
    bg = bg || (hostIsLight ? '#fafafa' : '#18181a');

    const fg = pickHex([
      nativeStyle?.getPropertyValue?.('--vscode-titleBar-activeForeground'),
      secFgVarRaw,
      secFgVarRaw ? 'var(--secondary-foreground)' : '',
      hasVisibleMenuBar ? menuBarStyle?.color : '',
      hasVisibleTitlebar ? titlebarStyle?.color : '',
      barStyle?.color,
      nativeStyle?.getPropertyValue?.('--foreground'),
      bodyStyle?.color
    ], 'color') || (hostIsLight ? '#383a42' : '#fafafa');
    return { bg, fg, hasVisibleMenuBar };
  } catch {
    return { bg: hostIsLight ? '#fafafa' : '#18181a', fg: hostIsLight ? '#383a42' : '#fafafa', hasVisibleMenuBar: false };
  }
}

function syncNativeOverlayTheme() {
  try {
    if (typeof window === 'undefined') return;
    // 兜底同步首次模式引导模态弹窗的主题属性
    try {
      const showcaseEl = typeof document !== 'undefined' && typeof document.getElementById === 'function'
        ? document.getElementById('ag-dual-mode-showcase-overlay')
        : null;
      if (showcaseEl) {
        const showcaseTheme = resolveTheme() === 'light' ? 'light' : 'dark';
        if (showcaseEl.getAttribute?.('data-theme') !== showcaseTheme) {
          showcaseEl.setAttribute('data-theme', showcaseTheme);
        }
      }
    } catch { }
    const { bg, fg, hasVisibleMenuBar } = resolveNativeTitlebarOverlayColors();
    if (!/^#[0-9a-f]{6}$/i.test(bg) || !/^#[0-9a-f]{6}$/i.test(fg)) return;
    const dynBgActive = Boolean(document?.documentElement?.classList?.contains?.('ag-dynbg-active'));
    const hasModernImmersiveTitlebar = Boolean(
      typeof window.contextMeterAPI?.syncOverlay === 'function'
      || (typeof document !== 'undefined' && typeof document.querySelector === 'function' && Boolean(
        document.querySelector(
          '[class*="@container/titlebar"], [data-testid="conversation-header"], .agy-shell, .agy-inset-shell, '
          + '[data-testid="window-controls-reserve"], [data-testid="custom-window-controls"], [data-testid="conversation-view"]'
        )
      ))
    );
    const seamlessImmersiveTitlebar = !hasVisibleMenuBar && hasModernImmersiveTitlebar;
    const baseOverlayBg = dynBgActive ? '#00000000' : bg;
    const overlayBg = seamlessImmersiveTitlebar ? '#00000000' : baseOverlayBg;
    if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(overlayBg)) return;
    const hostIsDark = getSystemTheme() !== 'light';
    const overlayKey = `${overlayBg}|${bg}|${fg}|30|${hostIsDark ? 'dark' : 'light'}|${dynBgActive ? 1 : 0}|${seamlessImmersiveTitlebar ? 1 : 0}`;
    if (overlayKey === lastSyncedOverlayKey) return;
    lastSyncedOverlayKey = overlayKey;
    const hasCustomControls = Boolean(window.electronNative?.customWindowControls);
    if (typeof window.contextMeterAPI?.syncOverlay === 'function') {
      void window.contextMeterAPI.syncOverlay({ color: overlayBg, frameColor: bg, symbolColor: fg, height: 30, heightCssPx: 30, isDark: hostIsDark, customWindowControls: hasCustomControls });
    } else if (!hasCustomControls && typeof window.electronNative?.setTitleBarOverlay === 'function') {
      void window.electronNative.setTitleBarOverlay({ color: overlayBg, symbolColor: fg, height: 30 });
    }
  } catch { }
}

function cycleTheme() {
  const nextMode = currentThemeMode === 'auto'
    ? 'light'
    : (currentThemeMode === 'light' ? 'dark' : 'auto');
  void setPluginThemeMode(nextMode, { persist: true, syncHost: true, source: 'cycleTheme', debounceMs: 80 });
}

let themeObserver = null;
let headStyleObserver = null;
let cachedThemeConvView = null;
let headStyleDebounceTimer = null;
let syncObservedHeadHostColors = null;
let accentPollTimer = null;
let overlayMediaCleanup = null;
const overlaySyncTimers = [];
try {
  if (typeof MutationObserver !== 'undefined' && document.body) {
    const isPluginOwnedStyleNode = (node) => {
      if (!node || typeof node !== 'object') return false;
      const elNode = node.nodeType === 3 ? node.parentElement : node;
      if (!elNode || elNode === document.documentElement || elNode === document.body || elNode === document.head) return false;
      const id = String(elNode.id || '');
      if (id.startsWith('ag-') || id.startsWith('acv-')) return true;
      if (elNode.hasAttribute?.('data-ag-ws-owned') || elNode.hasAttribute?.('data-ag-theme-tri-switch')) return true;
      try {
        const attrs = elNode.attributes;
        if (attrs && typeof attrs.length === 'number') {
          for (let i = 0; i < attrs.length; i += 1) {
            if (String(attrs[i]?.name || '').startsWith('data-ag-')) return true;
          }
        }
      } catch { }
      return false;
    };
    const stripInternalInlineStyle = (cssText) => String(cssText || '')
      .split(';')
      .map(seg => seg.trim())
      .filter(seg => seg && !seg.startsWith('--ag-') && !seg.startsWith('--acv-'))
      .join(';');
    const readHostInlineStyleSig = () => {
      const de = document.documentElement;
      const bd = document.body;
      return `${stripInternalInlineStyle(de?.getAttribute?.('style') || de?.style?.cssText || '')}|${stripInternalInlineStyle(bd?.getAttribute?.('style') || bd?.style?.cssText || '')}`;
    };
    const stripInternalThemeObserverClasses = (rawClassName) => String(rawClassName || '')
      .split(/\s+/)
      .filter((cls) => cls
        && cls !== 'ag-theme-switching'
        && !cls.startsWith('ag-dynbg-')
        && cls !== 'ag-page-hidden'
        && cls !== 'agp-b-dragging'
        && cls !== 'ag-mp-native-probing')
      .join(' ');
    const readHostThemeAttrSig = () => {
      const de = document.documentElement;
      const bd = document.body;
      return `${stripInternalThemeObserverClasses(de?.className)}|${de?.getAttribute?.('data-theme') || ''}|${de?.getAttribute?.('data-agy-theme') || ''}|${stripInternalThemeObserverClasses(bd?.className)}|${bd?.getAttribute?.('data-theme') || ''}|${bd?.getAttribute?.('data-agy-theme') || ''}`;
    };
    lastObservedHostThemeSig = readHostThemeAttrSig();
    _lastHostInlineStyleSig = readHostInlineStyleSig();
    let lastObservedDynBgActive = Boolean(document.documentElement?.classList?.contains?.('ag-dynbg-active'));
    const flushThemeObserverMutation = () => {
      _themeObserverRafId = null;
      if (state.disposed) return;
      const nextDynBgActive = Boolean(document.documentElement?.classList?.contains?.('ag-dynbg-active'));
      if (nextDynBgActive !== lastObservedDynBgActive) {
        lastObservedDynBgActive = nextDynBgActive;
        syncNativeOverlayTheme();
      }
      const nextSig = readHostThemeAttrSig();
      // 普通 style 抖动（滚动、弹窗、过渡属性）未改变宿主主题类名/属性时直接跳过，杜绝高频 getComputedStyle 同步重排
      if (nextSig === lastObservedHostThemeSig) return;
      lastObservedHostThemeSig = nextSig;
      invalidateHostThemeProbeCache();
      if (burstConfirmedMode != null && !hostThemeWriteInFlight) {
        let expectedBurstEff = burstConfirmedMode;
        if (expectedBurstEff === 'auto') {
          try { expectedBurstEff = window.matchMedia?.('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark'; } catch { expectedBurstEff = null; }
        }
        if (!expectedBurstEff || getSystemTheme() !== expectedBurstEff) {
          burstConfirmedMode = null;
          burstConfirmedAt = 0;
        }
      }
      if (optimisticAutoTarget && getSystemTheme() === optimisticAutoTarget.eff) {
        optimisticAutoTarget = null;
      }
      const observedHostEff = getSystemTheme();
      if (pendingHostThemeFlip && observedHostEff === pendingHostThemeFlip.target) {
        pendingHostThemeFlip = null;
      }
      // Strict Anti-Inversion Guard: when a stale in-flight RPC briefly flips host DOM to the opposite
      // of user's latest desired polarity while reconciliation is pending, NEVER flip plugin to stale polarity!
      if (isStaleHostPolarityDuringReconcile(observedHostEff)) {
        return;
      }
      if (atomicHostSyncHold != null) {
        return;
      }
      if (isHostThemeWorkDeferredNow()) {
        // Coalesce mid-transition attribute mutations into ONE post-transition commit (avoids 3-5 redundant passes)
        pendingObserverCommitAfterTransition = true;
        if (currentThemeMode === 'auto') applyTheme({ deferHeavy: true });
        return;
      }
      const activeThemeNow = resolveTheme();
      if (currentThemeMode === 'auto') {
        syncHostAccentCssVar();
        applyTheme();
        return;
      }
      let hostMatchesActive = false;
      try { hostMatchesActive = getSystemTheme() === activeThemeNow; } catch { }
      if (hostMatchesActive) {
        const stylePairNow = _readHostRootStylePair();
        const surfaceNow = syncHostThemeSurfaceCssVars(activeThemeNow === 'light', { suppressEvent: true, _stylePair: stylePairNow });
        const prevAccentSigNow = lastAppliedHostAccentSig;
        syncHostAccentCssVar({ force: surfaceNow.changed, _stylePair: stylePairNow, _surfaceTokens: surfaceNow });
        const accentChangedNow = lastAppliedHostAccentSig !== prevAccentSigNow;
        if (surfaceNow.changed || accentChangedNow) {
          lastCommittedTokenSig = surfaceNow.tokenSig;
          syncFspRootToneClassesFast(activeThemeNow === 'light');
          const paletteSigNow = buildPaletteEventSig(surfaceNow.tokenSig, lastAppliedHostAccentSig, activeThemeNow);
          dispatchHostThemePaletteChangeOnce({
            sig: paletteSigNow,
            tokenSig: surfaceNow.tokenSig,
            tokens: surfaceNow,
            isLight: activeThemeNow === 'light',
            activeTheme: activeThemeNow
          });
          notifyFspThemeOnly(activeThemeNow, paletteSigNow, { tokens: surfaceNow });
          try { if (typeof syncObservedHeadHostColors === 'function') syncObservedHeadHostColors(stylePairNow); } catch { }
        }
      } else {
        syncHostAccentCssVar();
      }
      if (Date.now() < suppressHostThemeObserverUntil) return;
      if (overlaySyncDebounceTimer) clearTimeout(overlaySyncDebounceTimer);
      overlaySyncDebounceTimer = setTimeout(() => {
        overlaySyncDebounceTimer = null;
        if (!state.disposed) syncNativeOverlayTheme();
      }, 60);
    };
    const isInThemeConversationViewFast = (node) => {
      if (!node || node === document.documentElement || node === document.body || node === document.head) return false;
      const elNode = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
      if (!elNode || elNode.nodeType !== 1 || elNode === document.documentElement || elNode === document.body || elNode === document.head) return false;
      if (cachedThemeConvView && cachedThemeConvView.isConnected) {
        if (elNode === cachedThemeConvView || cachedThemeConvView.contains?.(elNode)) return true;
      }
      let cur = elNode;
      for (let step = 0; step < 16 && cur && cur.nodeType === 1; step += 1) {
        if (cur === document.body || cur === document.documentElement || cur === document.head) return false;
        if (cur.getAttribute?.('data-testid') === 'conversation-view') {
          cachedThemeConvView = cur;
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    };
    const isAllRecordsInConversationView = (records) => {
      if (!Array.isArray(records) || records.length === 0) return false;
      const firstTarget = records[0]?.target;
      if (firstTarget === document.documentElement || firstTarget === document.body || firstTarget === document.head) {
        return false;
      }
      if (!cachedThemeConvView || !cachedThemeConvView.isConnected) {
        cachedThemeConvView = document.querySelector?.('[data-testid="conversation-view"]') || null;
      }
      for (let i = 0; i < records.length; i += 1) {
        if (!isInThemeConversationViewFast(records[i]?.target)) return false;
      }
      return true;
    };
    themeObserver = new MutationObserver((records) => {
      if (state.disposed) return;
      // 聊天消息子树 O(1) 免疫：整批突变均位于 conversation-view 内时直接跳过
      if (isAllRecordsInConversationView(records)) return;
      if (Array.isArray(records) && records.length > 0) {
        let allPluginOwned = true;
        for (let i = 0; i < records.length; i += 1) {
          if (!isPluginOwnedStyleNode(records[i]?.target)) { allPluginOwned = false; break; }
        }
        if (allPluginOwned) return;
      }
      flushThemeObserverMutation();
    });
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-agy-theme'] });
    if (document.documentElement) {
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-agy-theme'] });
    }
    if (document.head) {
      // A change of preset need not change the light/dark attribute. Re-read
      // the bridge only when a host color actually changes, never on our own
      // --ag-* writes or unrelated style mutations.
      const readHostColors = (stylePair) => {
        const keys = ['--background', '--editor-background', '--vscode-editor-background',
          '--foreground', '--editor-foreground', '--card', '--card-border', '--border', '--sidebar',
          ...HOST_PRIMARY_ACCENT_VARS, ...HOST_SECONDARY_ACCENT_VARS];
        if (stylePair) {
          return [stylePair.csDoc, stylePair.csBody].filter(Boolean).map(cs => {
            try { return [cs.backgroundColor, cs.color, ...keys.map(key => cs.getPropertyValue(key))].join('|'); }
            catch { return ''; }
          }).join('|');
        }
        const fc = ensureHostThemeFrameCache();
        return [fc.csDoc, fc.csBody].filter(Boolean).map(cs => {
          try {
            return [cs.backgroundColor, cs.color, ...keys.map(key => cs.getPropertyValue(key))].join('|');
          } catch { return ''; }
        }).join('|');
      };
      const isOnlyPluginOwnedHeadMutation = (records) => {
        if (!Array.isArray(records) || records.length === 0) return false;
        for (let i = 0; i < records.length; i += 1) {
          const rec = records[i];
          if (!rec) continue;
          if (rec.type === 'childList') {
            const added = rec.addedNodes;
            const removed = rec.removedNodes;
            const addedLen = added ? added.length : 0;
            const removedLen = removed ? removed.length : 0;
            if (addedLen === 0 && removedLen === 0) continue;
            for (let a = 0; a < addedLen; a += 1) {
              if (!isPluginOwnedStyleNode(added[a])) return false;
            }
            for (let d = 0; d < removedLen; d += 1) {
              if (!isPluginOwnedStyleNode(removed[d])) return false;
            }
          } else if (rec.type === 'characterData') {
            if (!isPluginOwnedStyleNode(rec.target)) return false;
          } else if (rec.type === 'attributes') {
            if (isPluginOwnedStyleNode(rec.target)) continue;
            if (rec.target === document.documentElement || rec.target === document.body) {
              if (rec.attributeName === 'style') {
                if (_internalRootStyleWriteDepth > 0) continue;
                const nextInlineSig = readHostInlineStyleSig();
                if (nextInlineSig === _lastHostInlineStyleSig) continue;
                _lastHostInlineStyleSig = nextInlineSig;
                return false;
              }
              if (rec.attributeName === 'class') {
                if (rec.oldValue != null && stripInternalThemeObserverClasses(rec.target.className) === stripInternalThemeObserverClasses(rec.oldValue)) continue;
                const nextClassSig = readHostThemeAttrSig();
                if (nextClassSig === lastObservedHostThemeSig) continue;
                return false;
              }
            }
            return false;
          } else {
            return false;
          }
        }
        return true;
      };
      let lastColors = readHostColors();
      syncObservedHeadHostColors = (stylePair) => {
        try { lastColors = readHostColors(stylePair); } catch { }
      };
      const scheduleHeadStyleCheck = () => {
        _headStyleRafId = null;
        if (state.disposed || atomicHostSyncHold != null) return;
        if (isHostThemeWorkDeferredNow()) {
          pendingObserverCommitAfterTransition = true;
          return;
        }
        if (headStyleDebounceTimer) clearTimeout(headStyleDebounceTimer);
        headStyleDebounceTimer = setTimeout(() => {
          headStyleDebounceTimer = null;
          if (state.disposed) return;
          if (atomicHostSyncHold != null) return;
          if (isHostThemeWorkDeferredNow()) {
            pendingObserverCommitAfterTransition = true;
            return;
          }
          try {
            if (isStaleHostPolarityDuringReconcile(getSystemTheme())) return;
          } catch { }
          invalidateHostThemeProbeCache();
          const stylePair = _readHostRootStylePair();
          const nextColors = readHostColors(stylePair);
          if (nextColors === lastColors) return;
          lastColors = nextColors;
          const activeTheme = resolveTheme();
          try {
            if (getSystemTheme() === activeTheme) clearPendingHostThemeFlipIfMatched(activeTheme);
          } catch { }
          const surfaceSync = syncHostThemeSurfaceCssVars(undefined, { suppressEvent: true, _stylePair: stylePair });
          const prevAccentSig = lastAppliedHostAccentSig;
          syncHostAccentCssVar({ force: surfaceSync.changed, _stylePair: stylePair, _surfaceTokens: surfaceSync });
          const accentChanged = lastAppliedHostAccentSig !== prevAccentSig;
          const tokenUnchanged = !surfaceSync.changed && surfaceSync.tokenSig === lastCommittedTokenSig;
          if (tokenUnchanged && !accentChanged && Date.now() < suppressHostThemeObserverUntil) {
            return;
          }
          lastCommittedTokenSig = surfaceSync.tokenSig;
          if (surfaceSync.changed || accentChanged) {
            syncFspRootToneClassesFast(activeTheme === 'light');
            const paletteSig = buildPaletteEventSig(surfaceSync.tokenSig, lastAppliedHostAccentSig, activeTheme);
            dispatchHostThemePaletteChangeOnce({
              sig: paletteSig,
              tokenSig: surfaceSync.tokenSig,
              tokens: surfaceSync,
              isLight: activeTheme === 'light',
              activeTheme
            });
            notifyFspThemeOnly(activeTheme, paletteSig, { tokens: surfaceSync });
          }
          if (Date.now() >= suppressHostThemeObserverUntil) {
            void refreshHostAccentFromConfigBridge();
          }
        }, 120);
      };
      headStyleObserver = new MutationObserver((records) => {
        if (state.disposed) return;
        // 聊天消息子树 O(1) 免疫：绝不为 conversation-view 内部节点调度主题样式重测
        if (isAllRecordsInConversationView(records)) return;
        if (isOnlyPluginOwnedHeadMutation(records)) return;
        if (isThemeTransitionActive) {
          pendingObserverCommitAfterTransition = true;
          return;
        }
        if (typeof requestAnimationFrame === 'function') {
          if (_headStyleRafId != null) return;
          _headStyleRafId = requestAnimationFrame(scheduleHeadStyleCheck);
        } else {
          scheduleHeadStyleCheck();
        }
      });
      headStyleObserver.observe(document.head, {
        childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'disabled', 'media']
      });
      for (const target of [document.documentElement, document.body]) {
        if (!target) continue;
        headStyleObserver.observe(target, { attributes: true, attributeFilter: ['class', 'style'], attributeOldValue: true });
      }
    }
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mqlDark = window.matchMedia('(prefers-color-scheme: dark)');
    const onSchemeChange = () => {
      if (state.disposed) return;
      if (currentThemeMode === 'auto') {
        applyTheme();
        try {
          if (typeof menuBarThemeSwitch !== 'undefined' && menuBarThemeSwitch?.host?.isConnected) {
            menuBarThemeSwitch.refreshPalette?.(true);
          }
        } catch { }
      } else {
        syncNativeOverlayTheme();
      }
    };
    if (typeof mqlDark?.addEventListener === 'function') {
      mqlDark.addEventListener('change', onSchemeChange);
      overlayMediaCleanup = () => { try { mqlDark.removeEventListener('change', onSchemeChange); } catch { } };
    } else if (typeof mqlDark?.addListener === 'function') {
      mqlDark.addListener(onSchemeChange);
      overlayMediaCleanup = () => { try { mqlDark.removeListener(onSchemeChange); } catch { } };
    }
  }
  for (const delayMs of [80, 600, 1800]) {
    const tid = setTimeout(() => {
      if (!state.disposed && !isHostThemeWorkDeferredNow() && Date.now() >= suppressHostThemeObserverUntil) {
        syncNativeOverlayTheme();
        syncHostAccentCssVar();
      }
    }, delayMs);
    overlaySyncTimers.push(tid);
  }
  // 首次加载同步宿主 config.json 强调色种子；窗口聚焦或可见时静默校对（无变更跳过 DOM 写入，不额外轮询）
  const initCfgTid = setTimeout(() => {
    if (state.disposed) return;
    if (isHostThemeWorkDeferredNow() || Date.now() < suppressHostThemeObserverUntil) {
      // Cold-start switch happened within <160ms: if no seeds have arrived yet, schedule one deferred catch-up after suppression window
      if (!cachedHostThemeSeeds.dark && !cachedHostThemeSeeds.light) {
        const retryWait = Math.max(120, suppressHostThemeObserverUntil - Date.now() + 80);
        const retryTid = setTimeout(() => {
          if (state.disposed || isHostThemeWorkDeferredNow() || Date.now() < suppressHostThemeObserverUntil) return;
          if (!cachedHostThemeSeeds.dark && !cachedHostThemeSeeds.light) {
            void refreshHostAccentFromConfigBridge();
          }
        }, retryWait);
        overlaySyncTimers.push(retryTid);
      }
      return;
    }
    void refreshHostAccentFromConfigBridge();
  }, 160);
  overlaySyncTimers.push(initCfgTid);
  const onWindowFocusAccentSync = () => {
    if (state.disposed) return;
    syncHostAccentCssVar();
    void refreshHostAccentFromConfigBridge();
  };
  const onDocVisibilityAccentSync = () => {
    if (state.disposed || document?.visibilityState === 'hidden') return;
    syncHostAccentCssVar();
    void refreshHostAccentFromConfigBridge();
  };
  const onDynBgActiveChanged = () => {
    if (state.disposed) return;
    syncNativeOverlayTheme();
  };
  const onHostThemeConfigUpdated = (ev) => {
    if (state.disposed) return;
    const payload = ev?.detail || (typeof window !== 'undefined' ? window.__AGHostThemeConfig : null);
    if (payload) {
      ++hostThemeReadSequence;
      applyHostThemeConfigSnapshot(payload);
      if (currentThemeMode === 'auto') applyTheme();
    }
  };
  try { window.addEventListener?.('focus', onWindowFocusAccentSync); } catch { }
  try { window.addEventListener?.('ag-dynbg-active-changed', onDynBgActiveChanged); } catch { }
  try { window.addEventListener?.('ag-host-theme-config-updated', onHostThemeConfigUpdated); } catch { }
  try { document.addEventListener?.('visibilitychange', onDocVisibilityAccentSync); } catch { }
  if (typeof activeDisposers?.add === 'function') {
    activeDisposers.add(() => {
      if (themeSyncDebounceTimer) { clearTimeout(themeSyncDebounceTimer); themeSyncDebounceTimer = null; }
      if (deferredThemeHeavyWorkTimer) { clearTimeout(deferredThemeHeavyWorkTimer); deferredThemeHeavyWorkTimer = null; }
      if (hostThemeWriteWatchdogTimer != null) { clearTimeout(hostThemeWriteWatchdogTimer); hostThemeWriteWatchdogTimer = null; }
      if (hostThemeWriteBurstTimer != null) { clearTimeout(hostThemeWriteBurstTimer); hostThemeWriteBurstTimer = null; }
      pendingHostThemeFlip = null;
      cancelDeferredThemeSubQueues();
      clearInstantThemeSwitchFrame();
      if (_themeTokenL2PersistTimer != null) { clearTimeout(_themeTokenL2PersistTimer); _themeTokenL2PersistTimer = null; }
      if (headStyleDebounceTimer) { clearTimeout(headStyleDebounceTimer); headStyleDebounceTimer = null; }
      if (_themeModePersistTimer) { clearTimeout(_themeModePersistTimer); _themeModePersistTimer = null; }
      if (_themeObserverRafId != null && typeof cancelAnimationFrame === 'function') {
        try { cancelAnimationFrame(_themeObserverRafId); } catch { }
        _themeObserverRafId = null;
      }
      if (_headStyleRafId != null && typeof cancelAnimationFrame === 'function') {
        try { cancelAnimationFrame(_headStyleRafId); } catch { }
        _headStyleRafId = null;
      }
      if (_hostThemeProbeCache.rafClearId != null && typeof cancelAnimationFrame === 'function') {
        try { cancelAnimationFrame(_hostThemeProbeCache.rafClearId); } catch { }
        _hostThemeProbeCache.rafClearId = null;
      }
      invalidateHostThemeProbeCache();
      try { window.removeEventListener?.('focus', onWindowFocusAccentSync); } catch { }
      try { window.removeEventListener?.('ag-dynbg-active-changed', onDynBgActiveChanged); } catch { }
      try { window.removeEventListener?.('ag-host-theme-config-updated', onHostThemeConfigUpdated); } catch { }
      try { document.removeEventListener?.('visibilitychange', onDocVisibilityAccentSync); } catch { }
      try { themeObserver?.disconnect?.(); } catch { }
      themeObserver = null;
      try { headStyleObserver?.disconnect?.(); } catch { }
      headStyleObserver = null;
      cachedThemeConvView = null;
      for (const tid of overlaySyncTimers) clearTimeout(tid);
      overlaySyncTimers.length = 0;
      if (overlayMediaCleanup) { overlayMediaCleanup(); overlayMediaCleanup = null; }
      try { overlayColorProbeEl?.remove?.(); } catch { }
      overlayColorProbeEl = null;
    });
  }
} catch { }

applyTheme();
applyCustomColors();

// =========================================================================
// 自定义「颜色选取器」面板交互逻辑（吸管 + 预设圆点 + SV主色区 + 色相条 + HEX/RGB/HSL）
// =========================================================================
let activePickerSlot = null;
let activePickerAnchor = null;
let cpHsv = { h: 217, s: 80, v: 96 };

function syncPickerUiFromHsv(skipInputId = '', exactRgb = null) {
  const rgb = exactRgb || hsvToRgb(cpHsv.h, cpHsv.s, cpHsv.v);
  const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);

  const svArea = el('cp-sv-area');
  const svThumb = el('cp-sv-thumb');
  const hueThumb = el('cp-hue-thumb');
  const sidePreview = el('cp-side-preview');
  if (svArea) svArea.style.backgroundColor = `hsl(${cpHsv.h}, 100%, 50%)`;
  if (svThumb) {
    svThumb.style.left = `${cpHsv.s}%`;
    svThumb.style.top = `${100 - cpHsv.v}%`;
  }
  if (hueThumb) {
    hueThumb.style.left = `${(cpHsv.h / 360) * 100}%`;
  }
  if (sidePreview) {
    sidePreview.style.background = hex;
  }

  const inHex = el('cp-input-hex');
  const inRgb = el('cp-input-rgb');
  const inHsl = el('cp-input-hsl');
  if (inHex && skipInputId !== 'cp-input-hex') inHex.value = hex;
  if (inRgb && skipInputId !== 'cp-input-rgb') inRgb.value = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
  if (inHsl && skipInputId !== 'cp-input-hsl') inHsl.value = `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
  return hex;
}

function applyPickerHex(hexStr, skipInputId = '') {
  const norm = normalizeHex(hexStr);
  if (!norm) return false;
  const rgb = hexToRgb(norm);
  if (!rgb) return false;
  cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  const appliedHex = syncPickerUiFromHsv(skipInputId, rgb);
  if (activePickerSlot) {
    setCustomColor(activePickerSlot, appliedHex);
  }
  return true;
}

let pickerOpVersion = 0;

function positionColorPickerPopover() {
  const pop = el('color-picker-popover');
  if (!pop || pop.hidden) return;
  try {
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    const popW = 304;
    const popH = pop.offsetHeight > 0 ? pop.offsetHeight : 340;
    let minLeft = 12;
    if (typeof document.querySelector === 'function') {
      const navEl = document.querySelector('div[role="navigation"]');
      if (navEl?.getBoundingClientRect) {
        const nr = navEl.getBoundingClientRect();
        if (nr.width > 0 && nr.left <= 8 && nr.right < vw - 320) {
          minLeft = Math.ceil(nr.right + 12);
        }
      }
    }
    const snapPx = typeof snapToDevicePixel === 'function' ? snapToDevicePixel : Math.round;
    let left = snapPx((vw - popW) / 2);
    let top = 90;
    if (activePickerAnchor?.getBoundingClientRect) {
      const ar = activePickerAnchor.getBoundingClientRect();
      if (ar.width > 0 || ar.height > 0) {
        left = snapPx(ar.right - popW);
        top = snapPx(ar.bottom + 6);
        if (top + popH > vh - 12 && ar.top > popH + 12) {
          top = snapPx(ar.top - popH - 6);
        }
      }
    }
    left = snapPx(Math.max(minLeft, Math.min(vw - popW - 12, left)));
    top = snapPx(Math.max(42, Math.min(vh - popH - 12, top)));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  } catch { }
}

function openColorPicker(slotKey, anchorEl = null, labelText = '') {
  if (!Object.prototype.hasOwnProperty.call(COLOR_SLOTS, slotKey)) return;
  const pop = el('color-picker-popover');
  if (!pop) return;
  if (typeof ensureColorPickerTopLayer === 'function') {
    try { ensureColorPickerTopLayer(); } catch { }
  }

  // 额度看板等面板会创建自己的 z 层级；调色板必须始终位于这些面板之上。
  // 在 shadow root 中移到最后一个子节点，并抬到最高层，避免被额度面板盖住。
  try {
    if (pop.parentNode && typeof pop.parentNode.appendChild === 'function' && pop.parentNode.lastElementChild !== pop) {
      pop.parentNode.appendChild(pop);
    }
    if (pop.style) pop.style.zIndex = '2147483647';
  } catch { }

  const op = ++pickerOpVersion;
  activePickerSlot = slotKey;
  activePickerAnchor = anchorEl;

  const lbl = el('cp-target-name');
  if (lbl) lbl.textContent = labelText ? `· ${labelText}` : `· ${slotKey}`;
  const cpResetBtn = el('cp-reset-slot');
  if (cpResetBtn) {
    cpResetBtn.textContent = slotKey === 'monthAccent'
      ? t('profile.month.colorFollowHeat')
      : (slotKey.startsWith('heat') ? t('colors.resetLevel') : t('colors.followTheme'));
  }
  const startHex = getEffectiveSlotColor(slotKey);
  const rgb = hexToRgb(startHex) || { r: 50, g: 116, b: 246 };
  cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  syncPickerUiFromHsv();

  pop.setAttribute?.('data-closing', 'false');
  pop.classList?.remove?.('is-closing');
  pop.classList?.add?.('is-opening');
  pop.hidden = false;
  positionColorPickerPopover();

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      if (pickerOpVersion === op) {
        pop.classList?.remove?.('is-opening');
      }
    });
  } else {
    pop.classList?.remove?.('is-opening');
  }
}

function closeColorPicker(immediate = false) {
  const pop = el('color-picker-popover');
  const isMock = !pop?.classList || typeof pop.classList.add !== 'function' || typeof pop.animate !== 'function';
  const isClosing = pop?.classList ? pop.classList.contains('is-closing') : pop?.getAttribute('data-closing') === 'true';
  if (!pop || pop.hidden || isClosing) {
    activePickerSlot = null;
    activePickerAnchor = null;
    return;
  }
  const op = ++pickerOpVersion;
  activePickerSlot = null;
  activePickerAnchor = null;

  const isImmediate = typeof immediate === 'boolean' ? immediate : false;
  if (isImmediate || isMock || (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)) {
    pop.setAttribute?.('data-closing', 'false');
    pop.classList?.remove?.('is-opening', 'is-closing');
    pop.hidden = true;
    return;
  }

  pop.setAttribute?.('data-closing', 'true');
  pop.classList?.add?.('is-closing');
  setTimeout(() => {
    if (pickerOpVersion === op) {
      pop.setAttribute?.('data-closing', 'false');
      pop.classList?.remove?.('is-opening', 'is-closing');
      pop.hidden = true;
    }
  }, 130);
}

const getHeatLvlLabel = (idx) => t(`colors.lvl${idx}`);

// 绑定所有颜色色块与恢复按钮事件
for (const key of Object.keys(COLOR_SLOTS)) {
  const inputEl = el(`color-${key}`);
  const resetBtn = el(`reset-${key}`);
  const swatchBtn = el(`swatch-${key}`);
  inputEl?.addEventListener('input', e => setCustomColor(key, e.target?.value || ''));
  inputEl?.addEventListener('change', e => setCustomColor(key, e.target?.value || ''));
  resetBtn?.addEventListener('click', () => {
    setCustomColor(key, '');
    if (activePickerSlot === key) {
      const eff = getEffectiveSlotColor(key);
      const rgb = hexToRgb(eff) || { r: 50, g: 116, b: 246 };
      cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      syncPickerUiFromHsv();
    }
  });
  swatchBtn?.addEventListener('click', e => {
    e?.stopPropagation?.();
    openColorPicker(key, swatchBtn, swatchBtn.getAttribute('data-color-label') || key);
  });
}

// 热力图右下角「少 ▢▢▢▢▢ 多」5 个小色块图例直接点击弹出颜色选取器单独调色
for (let i = 0; i < 5; i++) {
  const legBtn = el(`heat-leg-${i}`);
  const slotKey = `heatLvl${i}`;
  legBtn?.addEventListener('click', e => {
    e?.stopPropagation?.();
    toggleTokenColorsDrawer(true);
    const swatchBtn = el(`swatch-${slotKey}`) || legBtn;
    openColorPicker(slotKey, swatchBtn, getHeatLvlLabel(i));
  });
}
el('reset-heat-lvls')?.addEventListener('click', () => {
  resetHeatmapLevels();
  if (activePickerSlot?.startsWith('heat')) {
    const eff = getEffectiveSlotColor(activePickerSlot);
    const rgb = hexToRgb(eff) || { r: 50, g: 116, b: 246 };
    cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    syncPickerUiFromHsv();
  }
});

// 面板 A 镜像色块与预设按钮事件
['swatch-panelBg-tokens', 'swatch-tokenTotal-tokens', 'swatch-tokenAccent-tokens'].forEach(id => {
  const btn = el(id);
  btn?.addEventListener('click', e => {
    e?.stopPropagation?.();
    const slot = btn.getAttribute('data-color-slot');
    if (slot) openColorPicker(slot, btn, btn.getAttribute('data-color-label') || slot);
  });
});
el('reset-panelBg-tokens')?.addEventListener('click', () => setCustomColor('panelBg', ''));
el('reset-all-colors')?.addEventListener('click', () => { resetCustomColors(); closeColorPicker(); });
el('reset-all-colors-tokens')?.addEventListener('click', () => { resetCustomColors(); closeColorPicker(); });

try {
  const presetGroup = el('heat-preset-group');
  if (presetGroup?.querySelectorAll) {
    for (const btn of presetGroup.querySelectorAll('[data-heat-preset]')) {
      btn.addEventListener('click', () => {
        const p = btn.getAttribute('data-heat-preset');
        if (p) setHeatPreset(p);
      });
    }
  }
} catch { }

// 颜色选取器内部控件绑定（SV 拖拽、Hue 拖拽、预设圆点、吸管、HEX/RGB/HSL 输入与复制）
el('cp-close')?.addEventListener('click', () => closeColorPicker(false));
el('cp-reset-slot')?.addEventListener('click', () => {
  if (activePickerSlot) {
    setCustomColor(activePickerSlot, '');
    const eff = getEffectiveSlotColor(activePickerSlot);
    const rgb = hexToRgb(eff) || { r: 50, g: 116, b: 246 };
    cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    syncPickerUiFromHsv();
  }
});

try {
  const presetsWrap = el('cp-presets');
  if (presetsWrap?.querySelectorAll) {
    for (const dot of presetsWrap.querySelectorAll('[data-cp-hex]')) {
      dot.addEventListener('click', () => {
        const hex = dot.getAttribute('data-cp-hex');
        if (hex) applyPickerHex(hex);
      });
    }
  }
} catch { }

el('cp-eyedropper')?.addEventListener('click', async () => {
  const statusEl = el('cp-status-msg');
  try {
    if (typeof window !== 'undefined' && typeof window.EyeDropper === 'function') {
      const dropper = new window.EyeDropper();
      const res = await dropper.open();
      if (res?.sRGBHex) {
        applyPickerHex(res.sRGBHex);
        if (statusEl) statusEl.textContent = t('colors.eyedropperPicked', { hex: res.sRGBHex.toUpperCase() });
      }
    } else {
      el('cp-input-hex')?.focus?.();
      if (statusEl) statusEl.textContent = t('colors.eyedropperUnsupported');
    }
  } catch { }
});

el('cp-input-hex')?.addEventListener('input', e => {
  const raw = e.target?.value || '';
  const norm = normalizeHex(raw);
  if (norm) {
    applyPickerHex(norm, 'cp-input-hex');
    const statusEl = el('cp-status-msg');
    if (statusEl) statusEl.textContent = t('colors.appliedHex', { hex: norm.toUpperCase() });
  }
});
el('cp-input-hex')?.addEventListener('change', e => {
  const raw = e.target?.value || '';
  const norm = normalizeHex(raw);
  if (norm) applyPickerHex(norm);
});

el('cp-input-rgb')?.addEventListener('input', e => {
  const norm = normalizeHex(e.target?.value || '');
  if (norm) applyPickerHex(norm, 'cp-input-rgb');
});
el('cp-input-hsl')?.addEventListener('input', e => {
  const norm = normalizeHex(e.target?.value || '');
  if (norm) applyPickerHex(norm, 'cp-input-hsl');
});

function copyPickerText(inputId, label) {
  const input = el(inputId);
  const val = input?.value || '';
  if (!val) return;
  try {
    navigator?.clipboard?.writeText?.(val);
  } catch { }
  const statusEl = el('cp-status-msg');
  if (statusEl) statusEl.textContent = t('colors.copied', { label, val });
}
el('cp-copy-hex')?.addEventListener('click', () => copyPickerText('cp-input-hex', 'HEX'));
el('cp-copy-rgb')?.addEventListener('click', () => copyPickerText('cp-input-rgb', 'RGB'));
el('cp-copy-hsl')?.addEventListener('click', () => copyPickerText('cp-input-hsl', 'HSL'));

const svAreaEl = el('cp-sv-area');
const hueWrapEl = el('cp-hue-wrap');
let draggingSv = false;
let draggingHue = false;

function updateSvFromPointer(e) {
  if (!svAreaEl?.getBoundingClientRect) return;
  const r = svAreaEl.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const s = clampNum(((e.clientX - r.left) / r.width) * 100, 0, 100);
  const v = clampNum(100 - ((e.clientY - r.top) / r.height) * 100, 0, 100);
  cpHsv.s = Math.round(s);
  cpHsv.v = Math.round(v);
  const hex = syncPickerUiFromHsv();
  if (activePickerSlot) setCustomColor(activePickerSlot, hex);
}

function updateHueFromPointer(e) {
  if (!hueWrapEl?.getBoundingClientRect) return;
  const r = hueWrapEl.getBoundingClientRect();
  if (!r.width) return;
  const h = clampNum(((e.clientX - r.left) / r.width) * 360, 0, 360);
  cpHsv.h = Math.round(h);
  const hex = syncPickerUiFromHsv();
  if (activePickerSlot) setCustomColor(activePickerSlot, hex);
}

svAreaEl?.addEventListener('mousedown', e => {
  draggingSv = true;
  updateSvFromPointer(e);
});
hueWrapEl?.addEventListener('mousedown', e => {
  draggingHue = true;
  updateHueFromPointer(e);
});
const onPointerMove = e => {
  if (draggingSv) updateSvFromPointer(e);
  else if (draggingHue) updateHueFromPointer(e);
};
const onPointerUp = () => {
  draggingSv = false;
  draggingHue = false;
};
try {
  window.addEventListener?.('mousemove', onPointerMove);
  window.addEventListener?.('mouseup', onPointerUp);
} catch { }

