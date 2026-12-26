  const AGThemeTriSwitch = (function () {
    const TRACK_W = 282;
    const TRACK_H = 118;
    const THUMB_W = 88;
    const THUMB_H = 100;
    const TRAVEL_PX = 176;
    const CANVAS_CSS = 72;
    const DURATION_MS = 200;
    const ZOOM = 0.22;
    const STOPS = { dark: 0, auto: 0.5, light: 1 };
    const ORDER = ['dark', 'auto', 'light'];
    const LITE_MODE_ATTR = 'data-ag-lite-mode';
    const LITE_MODE_EVENT_NAMES = Object.freeze(['ag:lite-mode-changed', 'ag-lite-mode-change']);

    function readDomLiteModeFlag(docObj) {
      if (!docObj) return null;
      try {
        const rootVal = typeof docObj.documentElement?.getAttribute === 'function'
          ? docObj.documentElement.getAttribute(LITE_MODE_ATTR)
          : null;
        const bodyVal = typeof docObj.body?.getAttribute === 'function'
          ? docObj.body.getAttribute(LITE_MODE_ATTR)
          : null;
        if (rootVal === 'true' || bodyVal === 'true') return true;
        if (rootVal === 'false' || bodyVal === 'false') return false;
      } catch { }
      return null;
    }

    function extractLiteModeEventFlag(ev) {
      if (!ev || typeof ev !== 'object') return null;
      const detail = ev.detail;
      if (typeof detail === 'boolean') return detail;
      if (detail && typeof detail === 'object') {
        const keys = ['enabled', 'active', 'liteMode', 'lite', 'litePerformanceMode'];
        for (let i = 0; i < keys.length; i += 1) {
          if (typeof detail[keys[i]] === 'boolean') return detail[keys[i]];
        }
      }
      return null;
    }
    const DAY_GLOW = { c1: [255, 183, 3], c2: [255, 132, 0], core: [255, 245, 214] };
    const NIGHT_GLOW = { c1: [165, 180, 252], c2: [99, 102, 241], core: [255, 255, 255] };
    const FALLBACK_HOST_DARK = {
      surface: [27, 27, 29, 1], bg: [24, 24, 24, 1], fg: [255, 255, 255, 1],
      border: [255, 255, 255, 0.1], accent: [120, 73, 209, 1], isLight: false
    };
    const FALLBACK_HOST_LIGHT = {
      surface: [244, 244, 245, 1], bg: [255, 255, 255, 1], fg: [24, 24, 27, 1],
      border: [0, 0, 0, 0.1], accent: [50, 116, 246, 1], isLight: true
    };
    const FALLBACK_HOST = FALLBACK_HOST_DARK;

    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const lerp = (a, b, t) => a + (b - a) * t;
    const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const lerpRGB = (c0, c1, t) => [0, 1, 2].map(i => Math.round(lerp(c0[i], c1[i], t)));
    const css = (rgb, a = 1) => (a < 1 ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a.toFixed(3)})` : `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`);
    const mixRGB = (a, b, t) => lerpRGB(a, b, clamp(t, 0, 1));
    const relLum = (rgb) => {
      const ch = (v) => { const c = clamp(v, 0, 255) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2]);
    };
    const withLum = (rgb, target) => {
      const cur = relLum(rgb);
      const tgt = clamp(target, 0, 1);
      if (Math.abs(cur - tgt) < 0.004) return [rgb[0], rgb[1], rgb[2]];
      const dir = tgt < cur ? [0, 0, 0] : [255, 255, 255];
      let lo = 0, hi = 1;
      for (let i = 0; i < 14; i++) {
        const t = (lo + hi) / 2;
        const l = relLum(mixRGB(rgb, dir, t));
        if (dir[0] === 0 ? l > tgt : l < tgt) lo = t; else hi = t;
      }
      return mixRGB(rgb, dir, (lo + hi) / 2);
    };
    const tri = (lo, mid, hi, p) => (p <= 0.5 ? lerp(lo, mid, p * 2) : lerp(mid, hi, (p - 0.5) * 2));
    const triRGB = (lo, mid, hi, p) => (p <= 0.5 ? lerpRGB(lo, mid, p * 2) : lerpRGB(mid, hi, (p - 0.5) * 2));

    const PARSED_COLOR_CACHE = new Map();
    const MAX_PARSED_COLOR_CACHE = 128;
    const perfStats = { domProbeCount: 0, cacheHits: 0, pureJsHits: 0 };

    function cacheParsedColor(key, rgba) {
      if (!key) return rgba;
      if (PARSED_COLOR_CACHE.has(key)) PARSED_COLOR_CACHE.delete(key);
      else if (PARSED_COLOR_CACHE.size >= MAX_PARSED_COLOR_CACHE) {
        PARSED_COLOR_CACHE.delete(PARSED_COLOR_CACHE.keys().next().value);
      }
      PARSED_COLOR_CACHE.set(key, rgba ? rgba.slice() : null);
      return rgba ? rgba.slice() : null;
    }

    function parseAlphaToken(aRaw) {
      if (aRaw == null || aRaw === '') return 1;
      const s = String(aRaw).trim();
      const v = s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s);
      return Number.isFinite(v) ? clamp(v, 0, 1) : NaN;
    }

    function parseOklabLightness(rawL) {
      const s = String(rawL || '').trim();
      const v = parseFloat(s);
      if (!Number.isFinite(v)) return NaN;
      return s.endsWith('%') ? v / 100 : v;
    }

    function parseAngleDeg(rawH) {
      const s = String(rawH || '').trim().toLowerCase();
      if (s === 'none') return 0;
      const v = parseFloat(s);
      if (!Number.isFinite(v)) return NaN;
      if (s.endsWith('rad')) return v * (180 / Math.PI);
      if (s.endsWith('grad')) return v * 0.9;
      if (s.endsWith('turn')) return v * 360;
      return v;
    }

    function oklabToRgbArr(L, a, b) {
      const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
      const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
      const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
      const l = l_ * l_ * l_;
      const m = m_ * m_ * m_;
      const s = s_ * s_ * s_;
      const linR = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
      const linG = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
      const linB = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
      const toSrgb = (x) => {
        const c = clamp(x, 0, 1);
        return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
      };
      return [
        clamp(Math.round(toSrgb(linR) * 255), 0, 255),
        clamp(Math.round(toSrgb(linG) * 255), 0, 255),
        clamp(Math.round(toSrgb(linB) * 255), 0, 255)
      ];
    }

    function hslToRgbArr(h, s, l) {
      const hn = ((h % 360) + 360) % 360;
      const sn = clamp(s, 0, 100) / 100;
      const ln = clamp(l, 0, 100) / 100;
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
      return [
        clamp(Math.round((r1 + m) * 255), 0, 255),
        clamp(Math.round((g1 + m) * 255), 0, 255),
        clamp(Math.round((b1 + m) * 255), 0, 255)
      ];
    }

    function parseColor(raw) {
      if (!raw || typeof raw !== 'string') return null;
      const s = raw.trim().toLowerCase();
      if (!s || s === 'transparent' || s === 'none') return null;
      if (s[0] === '#') {
        const hex = s.slice(1);
        const expand = (h) => h.split('').map(c => parseInt(c + c, 16));
        if (hex.length === 3 || hex.length === 4) {
          const v = expand(hex);
          if (v.some(n => !Number.isFinite(n))) return null;
          const a = hex.length === 4 ? v[3] / 255 : 1;
          if (a <= 0.01) return null;
          return [v[0], v[1], v[2], a];
        }
        if (hex.length === 6 || hex.length === 8) {
          const v = [0, 1, 2].map(i => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
          if (v.some(n => !Number.isFinite(n))) return null;
          const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
          if (a <= 0.01) return null;
          return [v[0], v[1], v[2], a];
        }
        return null;
      }
      const srgbMatch = s.match(/^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/);
      if (srgbMatch) {
        const a = srgbMatch[4] == null ? 1 : (srgbMatch[4].slice(-1) === '%' ? parseFloat(srgbMatch[4]) / 100 : parseFloat(srgbMatch[4]));
        if (!Number.isFinite(a) || a <= 0.01) return null;
        return [srgbMatch[1], srgbMatch[2], srgbMatch[3]].map((v) => clamp(Math.round(parseFloat(v) * 255), 0, 255)).concat(clamp(a, 0, 1));
      }
      const rgbMatch = s.match(/^rgba?\(([^)]+)\)$/);
      if (rgbMatch) {
        const parts = rgbMatch[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean);
        const nums = parts.slice(0, 3).map(parseFloat);
        const aRaw = parts[3];
        const a = aRaw == null ? 1 : (aRaw.slice(-1) === '%' ? parseFloat(aRaw) / 100 : parseFloat(aRaw));
        if (nums.some(n => !Number.isFinite(n)) || !Number.isFinite(a) || a <= 0.01) return null;
        return [clamp(Math.round(nums[0]), 0, 255), clamp(Math.round(nums[1]), 0, 255), clamp(Math.round(nums[2]), 0, 255), clamp(a, 0, 1)];
      }
      const hslMatch = s.match(/^hsla?\(([^)]+)\)$/);
      if (hslMatch) {
        const parts = hslMatch[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean);
        if (parts.length < 3) return null;
        const h = parseFloat(parts[0]);
        const sat = parseFloat(parts[1]);
        const lig = parseFloat(parts[2]);
        const aRaw = parts[3];
        const a = aRaw == null ? 1 : (aRaw.slice(-1) === '%' ? parseFloat(aRaw) / 100 : parseFloat(aRaw));
        if (![h, sat, lig, a].every(Number.isFinite) || a <= 0.01) return null;
        const rgb = hslToRgbArr(h, sat, lig);
        return [rgb[0], rgb[1], rgb[2], clamp(a, 0, 1)];
      }
      const oklabMatch = s.match(/^oklab\(\s*([^\s/]+)\s+([^\s/]+)\s+([^\s/)]+)(?:\s*\/\s*([^\s)]+))?\s*\)$/);
      if (oklabMatch) {
        const L = parseOklabLightness(oklabMatch[1]);
        const parseAB = (t) => {
          const st = String(t || '').trim().toLowerCase();
          if (st === 'none') return 0;
          const v = parseFloat(st);
          return st.endsWith('%') ? (v / 100) * 0.4 : v;
        };
        const aCh = parseAB(oklabMatch[2]);
        const bCh = parseAB(oklabMatch[3]);
        const alpha = parseAlphaToken(oklabMatch[4]);
        if (![L, aCh, bCh, alpha].every(Number.isFinite) || alpha <= 0.01) return null;
        const rgb = oklabToRgbArr(L, aCh, bCh);
        return [rgb[0], rgb[1], rgb[2], alpha];
      }
      const oklchMatch = s.match(/^oklch\(\s*([^\s,/]+)\s+([^\s,/]+)\s+([^\s,/)]+)(?:\s*\/\s*([^\s)]+))?\s*\)$/);
      if (oklchMatch) {
        const L = parseOklabLightness(oklchMatch[1]);
        const rawC = String(oklchMatch[2]).trim().toLowerCase();
        const C = rawC === 'none' ? 0 : (rawC.endsWith('%') ? (parseFloat(rawC) / 100) * 0.4 : parseFloat(rawC));
        const H = parseAngleDeg(oklchMatch[3]);
        const alpha = parseAlphaToken(oklchMatch[4]);
        if (![L, C, H, alpha].every(Number.isFinite) || alpha <= 0.01) return null;
        const rad = H * (Math.PI / 180);
        const rgb = oklabToRgbArr(L, C * Math.cos(rad), C * Math.sin(rad));
        return [rgb[0], rgb[1], rgb[2], alpha];
      }
      if (/^color-mix\(\s*in\s+srgb\s*,/i.test(s) && s.endsWith(')')) {
        const inner = s.slice(s.indexOf(',') + 1, -1).trim();
        let depth = 0;
        let splitAt = -1;
        for (let i = 0; i < inner.length; i++) {
          const ch = inner[i];
          if (ch === '(') depth += 1;
          else if (ch === ')') depth -= 1;
          else if (ch === ',' && depth === 0) { splitAt = i; break; }
        }
        if (splitAt > 0) {
          const parsePart = (part) => {
            const pt = part.trim();
            const mTrail = pt.match(/^(.+?)\s+([0-9.]+)%$/);
            const mLead = !mTrail ? pt.match(/^([0-9.]+)%\s+(.+)$/) : null;
            const cExpr = (mTrail ? mTrail[1] : (mLead ? mLead[2] : pt)).trim();
            const pct = mTrail ? parseFloat(mTrail[2]) : (mLead ? parseFloat(mLead[1]) : null);
            const rgba = /^transparent$/i.test(cExpr) ? [0, 0, 0, 0] : parseColor(cExpr);
            return rgba ? { rgba, pct } : null;
          };
          const a = parsePart(inner.slice(0, splitAt));
          const b = parsePart(inner.slice(splitAt + 1));
          if (a && b) {
            let p1 = a.pct;
            let p2 = b.pct;
            if (p1 == null && p2 == null) { p1 = 50; p2 = 50; }
            else if (p1 == null) p1 = Math.max(0, 100 - p2);
            else if (p2 == null) p2 = Math.max(0, 100 - p1);
            const sum = p1 + p2;
            if (sum > 0) {
              const alphaScale = sum < 100 ? sum / 100 : 1;
              const w1 = p1 / sum;
              const w2 = p2 / sum;
              const a1 = a.rgba[3];
              const a2 = b.rgba[3];
              const premulA = w1 * a1 + w2 * a2;
              const outA = clamp(premulA * alphaScale, 0, 1);
              if (outA <= 0.001) return null;
              const r = premulA > 0 ? Math.round((w1 * a1 * a.rgba[0] + w2 * a2 * b.rgba[0]) / premulA) : 0;
              const g = premulA > 0 ? Math.round((w1 * a1 * a.rgba[1] + w2 * a2 * b.rgba[1]) / premulA) : 0;
              const bl = premulA > 0 ? Math.round((w1 * a1 * a.rgba[2] + w2 * a2 * b.rgba[2]) / premulA) : 0;
              return [clamp(r, 0, 255), clamp(g, 0, 255), clamp(bl, 0, 255), outA];
            }
          }
        }
      }
      return null;
    }

    function expandCssVarsPure(expr, readVarFn, depth = 0, seen = null) {
      if (!expr || typeof expr !== 'string' || typeof readVarFn !== 'function' || depth > 6) return expr;
      if (!/var\s*\(/i.test(expr)) return expr;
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
          const val = String(readVarFn(varName) || '').trim();
          if (val) {
            const nextSeen = new Set(visited);
            nextSeen.add(varName);
            replacement = expandCssVarsPure(val, readVarFn, depth + 1, nextSeen);
          }
        }
        if (!replacement && fallback) {
          replacement = expandCssVarsPure(fallback, readVarFn, depth + 1, visited);
        }
        out += replacement || expr.slice(start, j);
        i = j;
      }
      return out;
    }

    function resolveCssColorWithProbe(raw, doc, win, readVarFn = null) {
      if (!raw || typeof raw !== 'string') return null;
      const trimmed = raw.trim();
      if (!trimmed || /^(?:transparent|none|rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0(?:\.0+)?\s*\)|rgb\(\s*0\s+0\s+0\s*\/\s*0%?\s*\))$/i.test(trimmed)) return null;
      const expanded = (typeof readVarFn === 'function' && /var\s*\(/i.test(trimmed))
        ? expandCssVarsPure(trimmed, readVarFn).trim()
        : trimmed;
      if (!expanded || /^(?:transparent|none)$/i.test(expanded)) return null;
      const isDynamic = /\bvar\s*\(|\bcurrentcolor\b/i.test(expanded);
      if (!isDynamic && PARSED_COLOR_CACHE.has(expanded)) {
        perfStats.cacheHits += 1;
        const hit = PARSED_COLOR_CACHE.get(expanded);
        return hit ? hit.slice() : null;
      }
      const direct = parseColor(expanded);
      if (direct) {
        perfStats.pureJsHits += 1;
        return isDynamic ? direct : cacheParsedColor(expanded, direct);
      }
      try {
        if (!doc || !win || typeof win.getComputedStyle !== 'function' || typeof doc.createElement !== 'function') return null;
        const container = doc.body || doc.documentElement;
        if (!container || typeof container.appendChild !== 'function') return null;
        perfStats.domProbeCount += 1;
        let probe = doc.__agTriColorProbe;
        if (!probe || !probe.isConnected) {
          probe = doc.createElement('div');
          probe.setAttribute?.('data-ag-ws-owned', 'true');
          probe.setAttribute?.('aria-hidden', 'true');
          probe.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;z-index:-1;';
          container.appendChild(probe);
          doc.__agTriColorProbe = probe;
        }
        probe.style.color = '';
        probe.style.color = expanded;
        const computed = win.getComputedStyle(probe)?.color || '';
        const parsed = parseColor(computed);
        return isDynamic ? parsed : cacheParsedColor(expanded, parsed);
      } catch {
        return null;
      }
    }

    function inferHostThemeLight(doc, win, opts = {}) {
      const mode = opts?.mode;
      if (mode === 'light') return true;
      if (mode === 'dark') return false;
      const eff = opts?.effective;
      if (eff === 'light') return true;
      if (eff === 'dark') return false;
      try {
        const root = doc?.documentElement;
        const body = doc?.body;
        const attrVals = [
          root?.getAttribute?.('data-theme'),
          root?.getAttribute?.('data-agy-theme'),
          root?.getAttribute?.('data-color-scheme'),
          body?.getAttribute?.('data-theme'),
          body?.getAttribute?.('data-agy-theme'),
          body?.getAttribute?.('data-color-scheme')
        ].map(v => String(v || '').trim().toLowerCase());
        if (attrVals.some(v => v === 'light')) return true;
        if (attrVals.some(v => v === 'dark')) return false;
        if (body?.classList?.contains('theme-light') || body?.classList?.contains('light') || root?.classList?.contains('light') || body?.classList?.contains('vscode-light')) return true;
        if (body?.classList?.contains('theme-dark') || body?.classList?.contains('dark') || root?.classList?.contains('dark') || body?.classList?.contains('vscode-dark')) return false;
        const csScheme = String(root?.style?.colorScheme || body?.style?.colorScheme || '').trim().toLowerCase();
        if (csScheme === 'light') return true;
        if (csScheme === 'dark') return false;
        if (typeof win?.matchMedia === 'function') {
          return Boolean(win.matchMedia('(prefers-color-scheme: light)')?.matches);
        }
      } catch { }
      return null;
    }

    function readHostTokens(hostEl, opts = {}) {
      const doc = opts.document || (hostEl && hostEl.ownerDocument) || (typeof document !== 'undefined' ? document : null);
      const win = opts.window || (doc && doc.defaultView) || (typeof window !== 'undefined' ? window : null);
      const styleOf = (el) => { try { return el && win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(el) : null; } catch { return null; } };
      const rootStyle = styleOf(doc && doc.documentElement);
      const bodyStyle = styleOf(doc && doc.body);
      const readVar = (name) => {
        try {
          const fromRoot = rootStyle?.getPropertyValue?.(name)?.trim() || '';
          if (fromRoot) return fromRoot;
          return bodyStyle?.getPropertyValue?.(name)?.trim() || '';
        } catch { return ''; }
      };
      const pick = (...candidates) => {
        for (const raw of candidates) {
          const parsed = resolveCssColorWithProbe(raw, doc, win, readVar);
          if (parsed && parsed[3] > 0.05) return parsed;
        }
        return null;
      };
      const hintedTargetEff = (opts?.mode === 'light' || opts?.mode === 'dark')
        ? opts.mode
        : ((opts?.effective === 'light' || opts?.effective === 'dark') ? opts.effective : null);
      let cachedTarget = null;
      if (hintedTargetEff && typeof opts?.getTargetTokens === 'function') {
        try { cachedTarget = opts.getTargetTokens(hintedTargetEff) || null; } catch { cachedTarget = null; }
      }
      const parseCachedColor = (val) => (val ? resolveCssColorWithProbe(String(val), doc, win, readVar) : null);
      const cachedSurface = parseCachedColor(cachedTarget?.surface || cachedTarget?.card || cachedTarget?.bg);
      const cachedBg = parseCachedColor(cachedTarget?.bg || cachedTarget?.rawHostBg);
      const cachedFg = parseCachedColor(cachedTarget?.fg);
      const cachedBorder = parseCachedColor(cachedTarget?.border);
      const cachedAccent = parseCachedColor(cachedTarget?.accent);

      let ancestorSurface = null;
      try {
        let cur = hostEl && hostEl.parentElement;
        let depth = 0;
        while (cur && cur !== doc?.body && cur !== doc?.documentElement && depth < 6) {
          const st = styleOf(cur);
          const parsed = parseColor(st?.backgroundColor);
          if (parsed && parsed[3] > 0.05) {
            ancestorSurface = parsed;
            break;
          }
          cur = cur.parentElement;
          depth += 1;
        }
      } catch { }
      const rawSurfaceCandidate = ancestorSurface || pick(readVar('--sidebar'), bodyStyle?.backgroundColor, rootStyle?.backgroundColor, readVar('--background'));
      const rawBgCandidate = pick(bodyStyle?.backgroundColor, rootStyle?.backgroundColor, readVar('--background')) || rawSurfaceCandidate;
      const hintedLight = inferHostThemeLight(doc, win, opts);
      let isLight;
      if (opts?.mode === 'light') {
        isLight = true;
      } else if (opts?.mode === 'dark') {
        isLight = false;
      } else if (opts?.effective === 'light' || opts?.effective === 'dark') {
        isLight = opts.effective === 'light';
      } else if (rawBgCandidate) {
        isLight = relLum(rawBgCandidate) > 0.5;
      } else if (rawSurfaceCandidate) {
        isLight = relLum(rawSurfaceCandidate) > 0.5;
      } else if (hintedLight !== null) {
        isLight = hintedLight;
      } else {
        isLight = false;
      }
      const matchesPolarity = (rgb) => Boolean(rgb && (isLight ? relLum(rgb) > 0.45 : relLum(rgb) <= 0.55));
      const agThemeSurface = pick(readVar('--ag-host-theme-bg'), readVar('--ag-host-bg'));
      const rawSurface = (cachedSurface && matchesPolarity(cachedSurface))
        ? cachedSurface
        : ((rawSurfaceCandidate && matchesPolarity(rawSurfaceCandidate))
          ? rawSurfaceCandidate
          : ((agThemeSurface && matchesPolarity(agThemeSurface)) ? agThemeSurface : rawSurfaceCandidate));
      const rawBg = (cachedBg && matchesPolarity(cachedBg))
        ? cachedBg
        : ((rawBgCandidate && matchesPolarity(rawBgCandidate))
          ? rawBgCandidate
          : ((agThemeSurface && matchesPolarity(agThemeSurface)) ? agThemeSurface : rawBgCandidate));
      const fb = isLight ? FALLBACK_HOST_LIGHT : FALLBACK_HOST_DARK;
      const surface = rawSurface ? rawSurface.slice() : fb.surface.slice();
      const bg = rawBg ? rawBg.slice() : fb.bg.slice();
      const fg = cachedFg || pick(readVar('--foreground'), bodyStyle?.color, rootStyle?.color) || fb.fg.slice();
      const border = cachedBorder || resolveCssColorWithProbe(readVar('--border'), doc, win, readVar) || fb.border.slice();
      const accent = cachedAccent || pick(readVar('--primary'), readVar('--accent'), readVar('--ag-accent')) || fb.accent.slice();
      return { surface, bg, fg, border, accent, isLight };
    }

    function buildStops(t) {
      const surface = t.surface;
      const accent = t.accent;
      const isLight = Boolean(t.isLight);
      const surfaceLum = relLum(surface);
      const alignedSurface = (isLight && surfaceLum <= 0.5)
        ? FALLBACK_HOST_LIGHT.surface
        : (!isLight && surfaceLum > 0.5 ? FALLBACK_HOST_DARK.surface : surface);
      const alignedLum = relLum(alignedSurface);
      const darkBase = surfaceLum <= 0.5 ? surface : FALLBACK_HOST_DARK.surface;
      const lightBase = surfaceLum > 0.5 ? surface : FALLBACK_HOST_LIGHT.surface;
      const lightBaseLum = relLum(lightBase);

      const nightTrack = withLum(darkBase, Math.min(0.014, relLum(darkBase) * 0.65));
      const midTrack = isLight
        ? withLum(alignedSurface, clamp(alignedLum - 0.08, 0.78, 0.87))
        : withLum(alignedSurface, clamp(alignedLum * 0.72, 0.012, 0.032));
      const dayTrack = withLum(lightBase, clamp(lightBaseLum - 0.06, 0.80, 0.89));

      const nightThumb = withLum(nightTrack, 0.062);
      const midThumb = isLight
        ? withLum(midTrack, 0.995)
        : withLum(midTrack, clamp(relLum(midTrack) + 0.042, 0.062, 0.115));
      const dayThumb = withLum(dayTrack, 0.995);

      const glowNightC1 = mixRGB(NIGHT_GLOW.c1, accent, 0.22);
      const glowNightC2 = mixRGB(NIGHT_GLOW.c2, accent, 0.22);
      const glowMidC1 = withLum(accent, isLight ? 0.56 : 0.62);
      const glowMidC2 = [accent[0], accent[1], accent[2]];
      const glowMidCore = withLum(accent, 0.96);
      const glowDayC1 = mixRGB(DAY_GLOW.c1, accent, 0.16);
      const glowDayC2 = mixRGB(DAY_GLOW.c2, accent, 0.16);
      return {
        track: [nightTrack, midTrack, dayTrack],
        thumb: [nightThumb, midThumb, dayThumb],
        glowC1: [glowNightC1, glowMidC1, glowDayC1],
        glowC2: [glowNightC2, glowMidC2, glowDayC2],
        glowCore: [NIGHT_GLOW.core, glowMidCore, DAY_GLOW.core],
        accent: [mixRGB(accent, [108, 140, 255], 0.5), accent, mixRGB(accent, [255, 159, 28], 0.35)],
        rim: [0.09, isLight ? 0.18 : 0.2, 0.2],
        insetDark: [0.68, isLight ? 0.07 : 0.42, 0.06],
        insetLight: [0.05, isLight ? 0.65 : 0.06, 0.78],
        outA: [0.55, isLight ? 0.08 : 0.32, 0.08],
        outB: [0.4, isLight ? 0.05 : 0.2, 0.05],
        thumbAlpha1: [0.88, 0.98, 0.99],
        thumbAlpha2: [0.84, 0.95, 0.97],
        innerHl: [0.26, isLight ? 0.92 : 0.32, 0.95],
        thumbShadow: [0.55, isLight ? 0.12 : 0.32, 0.12]
      };
    }

    function paletteAt(stops, p) {
      const track = triRGB(stops.track[0], stops.track[1], stops.track[2], p);
      const thumb = triRGB(stops.thumb[0], stops.thumb[1], stops.thumb[2], p);
      const rimRgb = relLum(track) < 0.5 ? mixRGB(track, [255, 255, 255], 0.55) : mixRGB(track, [0, 0, 0], 0.3);
      return {
        track,
        thumb,
        thumb2: mixRGB(thumb, track, 0.34),
        border: css(rimRgb, tri(stops.rim[0], stops.rim[1], stops.rim[2], p)),
        shadowIn: `inset 0 4px 12px rgba(0,0,0,${tri(stops.insetDark[0], stops.insetDark[1], stops.insetDark[2], p).toFixed(3)}), inset 0 -2px 6px rgba(255,255,255,${tri(stops.insetLight[0], stops.insetLight[1], stops.insetLight[2], p).toFixed(3)})`,
        shadowOut: `0 16px 38px rgba(0,0,0,${tri(stops.outA[0], stops.outA[1], stops.outA[2], p).toFixed(3)}), 0 2px 6px rgba(0,0,0,${tri(stops.outB[0], stops.outB[1], stops.outB[2], p).toFixed(3)})`,
        thumbAlpha1: tri(stops.thumbAlpha1[0], stops.thumbAlpha1[1], stops.thumbAlpha1[2], p),
        thumbAlpha2: tri(stops.thumbAlpha2[0], stops.thumbAlpha2[1], stops.thumbAlpha2[2], p),
        innerHl: tri(stops.innerHl[0], stops.innerHl[1], stops.innerHl[2], p),
        thumbShadow: `0 10px 26px rgba(0,0,0,${tri(stops.thumbShadow[0], stops.thumbShadow[1], stops.thumbShadow[2], p).toFixed(3)})`,
        glowC1: triRGB(stops.glowC1[0], stops.glowC1[1], stops.glowC1[2], p),
        glowC2: triRGB(stops.glowC2[0], stops.glowC2[1], stops.glowC2[2], p),
        glowCore: triRGB(stops.glowCore[0], stops.glowCore[1], stops.glowCore[2], p),
        accent: triRGB(stops.accent[0], stops.accent[1], stops.accent[2], p),
        dot: lerpRGB([255, 255, 255], [24, 24, 30], clamp((relLum(thumb) - 0.28) / 0.3, 0, 1))
      };
    }

    function generateMoonPoints() {
      const pts = [];
      const step = 3.9;
      for (let gy = -5; gy <= 5; gy++) {
        for (let gx = -5; gx <= 5; gx++) {
          const distOuter = Math.hypot(gx + 0.5, gy - 0.3);
          const distInner = Math.hypot(gx - 2.0, gy + 1.4);
          if (distOuter <= 4.35 && distInner >= 3.45) pts.push({ x: gx * step - 2, y: gy * step + 1, size: 1.42, isStar: false });
        }
      }
      [
        { x: 11.5, y: -12.5, size: 1.35 }, { x: 11.5, y: -16.0, size: 1.05 }, { x: 11.5, y: -9.0, size: 1.05 },
        { x: 8.0, y: -12.5, size: 1.05 }, { x: 15.0, y: -12.5, size: 1.05 }, { x: 3.5, y: -17.5, size: 0.95 }, { x: 18.0, y: -4.5, size: 0.95 }
      ].forEach(s => pts.push({ ...s, isStar: true }));
      return pts;
    }

    function generateSunPoints() {
      const pts = [];
      const step = 3.7;
      for (let gy = -2; gy <= 2; gy++) {
        for (let gx = -2; gx <= 2; gx++) {
          if (Math.abs(gx) === 2 && Math.abs(gy) === 2) continue;
          pts.push({ x: gx * step, y: gy * step, size: 1.38 });
        }
      }
      [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dy]) => {
        for (let k = 1; k <= 3; k++) { const d = 11.8 + k * 3.7; pts.push({ x: dx * d, y: dy * d, size: k === 3 ? 1.05 : 1.28 }); }
      });
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([dx, dy]) => {
        for (let k = 1; k <= 2; k++) { const d = (10.5 + k * 3.6) * 0.7071; pts.push({ x: dx * d, y: dy * d, size: k === 2 ? 1.0 : 1.22 }); }
      });
      return pts;
    }

    function generateMonitorPoints() {
      const pts = [];
      const step = 3.8;
      for (let gx = -4; gx <= 4; gx++) {
        for (let gy = -4; gy <= 1; gy++) {
          const edge = gx === -4 || gx === 4 || gy === -4 || gy === 1;
          if (edge) pts.push({ x: gx * step, y: gy * step - 2, size: 1.38 });
        }
      }
      pts.push({ x: 0, y: 2 * step - 2, size: 1.3 }, { x: 0, y: 3 * step - 2, size: 1.3 });
      for (let gx = -2; gx <= 2; gx++) pts.push({ x: gx * step, y: 3.9 * step - 2, size: 1.3 });
      return pts;
    }

    function pairParticles(fromPts, toPts, seedStart) {
      const sortByAngle = (arr) => arr.slice().sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
      const a = sortByAngle(fromPts);
      const b = sortByAngle(toPts);
      const maxLen = Math.max(a.length, b.length);
      let seed = seedStart;
      const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
      const out = [];
      for (let i = 0; i < maxLen; i++) {
        const m = a[i % a.length];
        const s = b[i % b.length];
        out.push({
          x0: m.x, y0: m.y, size0: m.size, isStar: Boolean(m.isStar), ghost0: i >= a.length,
          x1: s.x, y1: s.y, size1: s.size, ghost1: i >= b.length,
          burstAngle: rand() * Math.PI * 2, burstRadius: 10 + rand() * 20, swirl: (rand() - 0.5) * 2.4,
          phase: rand() * Math.PI * 2, twinkleSpeed: 0.0025 + rand() * 0.003
        });
      }
      return out;
    }

    const MOON = generateMoonPoints();
    const MONITOR = generateMonitorPoints();
    const SUN = generateSunPoints();
    const SEGMENTS = [pairParticles(MOON, MONITOR, 42), pairParticles(MONITOR, SUN, 42)];

    const WASH_HOLE_FEATHER_PX = 10;

    const WASH_HOLE_CORE_RATIO = 0.62;

    function buildWashHoleMask(rect = {}, opts = {}) {
      const width = Number(rect.width);
      const height = Number(rect.height);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return { maskImage: '', webkitMaskImage: '', available: false };
      }
      const left = Number(rect.left) || 0;
      const top = Number(rect.top) || 0;
      const coreRatio = clamp(Number(opts.coreRatio) || WASH_HOLE_CORE_RATIO, 0.2, 0.95);
      const cx = left + width / 2;
      const cy = top + height / 2;
      const atLeastPx = (v) => Math.max(3, Number(v) || 3);
      const rx = atLeastPx(width / 2 - 0.5);
      const ry = atLeastPx(height / 2 - 0.5);
      const innerPct = Number((coreRatio * 100).toFixed(2));
      const image = `radial-gradient(ellipse ${rx.toFixed(2)}px ${ry.toFixed(2)}px at ${cx.toFixed(2)}px ${cy.toFixed(2)}px, transparent 0, transparent ${innerPct}%, #000 100%)`;
      return {
        maskImage: image,
        webkitMaskImage: image,
        available: true,
        centerX: Number(cx.toFixed(2)),
        centerY: Number(cy.toFixed(2)),
        radiusX: Number(rx.toFixed(2)),
        radiusY: Number(ry.toFixed(2)),
        signature: `${width.toFixed(1)}x${height.toFixed(1)}@${left.toFixed(1)},${top.toFixed(1)}`
      };
    }

    function resolveWashBackgroundForTarget(hostEl, targetEff) {
      const fallback = targetEff === 'light' ? '#f7f7f8' : '#181818';
      try {
        const doc = (hostEl && hostEl.ownerDocument) || (typeof document !== 'undefined' ? document : null);
        const win = (doc && doc.defaultView) || (typeof window !== 'undefined' ? window : null);
        if (!doc || !win || typeof win.getComputedStyle !== 'function') return fallback;
        const rootStyle = doc.documentElement ? win.getComputedStyle(doc.documentElement) : null;
        const bodyStyle = doc.body ? win.getComputedStyle(doc.body) : null;
        const hostStyle = hostEl && hostEl !== doc.body && hostEl !== doc.documentElement ? win.getComputedStyle(hostEl) : null;
        const candidates = [
          hostStyle?.backgroundColor,
          rootStyle?.getPropertyValue?.('--sidebar')?.trim(),
          bodyStyle?.backgroundColor,
          rootStyle?.backgroundColor,
          rootStyle?.getPropertyValue?.('--background')?.trim()
        ];
        let base = null;
        for (const raw of candidates) {
          const parsed = parseColor(raw);
          if (parsed && parsed[3] > 0.05) { base = parsed; break; }
        }
        if (!base) return fallback;
        const rgb = withLum(base, targetEff === 'light' ? 0.955 : 0.012);
        return css(rgb);
      } catch {
        return fallback;
      }
    }

    function renderParticles(ctx, p, now, dotRgb, renderOpts = null) {
      const size = CANVAS_CSS;
      ctx.clearRect(0, 0, size, size);
      const seg = p <= 0.5 ? 0 : 1;
      const t = seg === 0 ? clamp(p * 2, 0, 1) : clamp((p - 0.5) * 2, 0, 1);
      const scatter = Math.sin(t * Math.PI);
      const easeT = easeInOutCubic(t);
      const dot = Array.isArray(dotRgb) ? dotRgb : lerpRGB([255, 255, 255], [24, 24, 30], clamp((p - 0.5) * 2, 0, 1));
      const liteModeOn = Boolean(renderOpts && renderOpts.liteMode);
      const nightGlowAlpha = liteModeOn ? 0 : Math.max(0, 1 - p * 1.45);
      const glowKey = nightGlowAlpha > 0.02 ? Math.round(nightGlowAlpha * 20) : 0;
      const cvs = ctx.canvas;
      if (cvs && cvs.__agGlowKey !== glowKey) {
        cvs.__agGlowKey = glowKey;
        const ga = glowKey / 20;
        cvs.style.filter = glowKey ? `drop-shadow(0 0 ${(2.2 * ga).toFixed(2)}px ${css(NIGHT_GLOW.c1, 0.85 * ga)})` : 'none';
      }
      ctx.save();
      const buckets = new Map();
      for (const pt of SEGMENTS[seg]) {
        const bx = lerp(pt.x0, pt.x1, easeT);
        const by = lerp(pt.y0, pt.y1, easeT);
        const angle = pt.burstAngle + pt.swirl * scatter;
        const x = size / 2 + bx + Math.cos(angle) * pt.burstRadius * scatter + Math.cos(now * 0.0022 + pt.phase) * 2.2 * scatter;
        const y = size / 2 + by + Math.sin(angle) * pt.burstRadius * scatter + Math.sin(now * 0.0026 + pt.phase) * 2.2 * scatter;
        const r = lerp(pt.size0, pt.size1, easeT) * (1 - 0.16 * scatter) * 1.3;
        let alpha = 1;
        if (pt.ghost0) alpha *= clamp(t * 2.2, 0, 1);
        if (pt.ghost1) alpha *= clamp((1 - t) * 2.2, 0, 1);
        if (pt.isStar && seg === 0 && t < 0.35) alpha *= lerp(0.58 + 0.42 * Math.sin(now * pt.twinkleSpeed + pt.phase), 1, t / 0.35);
        if (alpha <= 0.02) continue;
        const key = Math.min(20, Math.max(1, Math.round(alpha * 20)));
        let list = buckets.get(key);
        if (!list) { list = []; buckets.set(key, list); }
        list.push(x, y, r);
      }
      const hasRoundRect = typeof ctx.roundRect === 'function';
      for (const [key, list] of buckets) {
        ctx.fillStyle = css(dot, key / 20);
        ctx.beginPath();
        for (let i = 0; i < list.length; i += 3) {
          const x = list[i], y = list[i + 1], r = list[i + 2];
          if (hasRoundRect) ctx.roundRect(x - r, y - r, r * 2, r * 2, r * 0.55);
          else ctx.rect(x - r, y - r, r * 2, r * 2);
        }
        ctx.fill();
      }
      ctx.restore();
    }

    const STYLE = `
      :host { all: initial; display: inline-flex; align-items: center; flex-shrink: 0; margin-left: 2px; -webkit-app-region: no-drag; app-region: no-drag;
        width: ${Math.round(TRACK_W * ZOOM)}px; height: ${Math.round(TRACK_H * ZOOM)}px;
        background: transparent; border: none; contain: none; }
      .wrap { zoom: ${ZOOM}; position: relative; display: inline-flex; user-select: none; touch-action: none; background: transparent; }
      .track { position: relative; width: ${TRACK_W}px; height: ${TRACK_H}px; border-radius: 59px; background: var(--track-bg);
        box-shadow: var(--track-shadow-in), var(--track-shadow-out); border: 1px solid var(--track-border); cursor: pointer; outline: none; box-sizing: border-box;
        transition: background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease; }
      .track::after {
        content: "";
        position: absolute;
        inset: -1px;
        border-radius: 59px;
        pointer-events: none;
        opacity: 0;
        border: 3px solid var(--accent-hex, #338CED);
        transform: scale(0.985);
        transition: opacity 110ms ease, transform 140ms cubic-bezier(.22,1,.36,1);
      }
      :host([data-syncing="true"]) .track::after {
        opacity: 0.76;
        transform: scale(1);
        animation: agTriSyncPulse 0.72s ease-in-out infinite;
      }
      :host([data-syncing="true"]) .body {
        transform: scale(0.96);
      }
      @keyframes agTriSyncPulse {
        0%, 100% { opacity: 0.45; }
        50% { opacity: 0.92; }
      }
      :host([data-dynbg-thinking="true"]) .track,
      :host-context(html.ag-dynbg-active.ag-dynbg-thinking) .track {
        background: rgba(255, 255, 255, 0.09) !important;
        border-color: rgba(255, 255, 255, 0.18) !important;
        backdrop-filter: blur(14px) saturate(1.28);
        -webkit-backdrop-filter: blur(14px) saturate(1.28);
        box-shadow: inset 0 2px 10px rgba(0, 0, 0, 0.24), inset 0 -1px 4px rgba(255, 255, 255, 0.12), 0 6px 20px rgba(0, 0, 0, 0.16) !important;
      }
      :host([data-effective="light"][data-dynbg-thinking="true"]) .track,
      :host-context(html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light) .track {
        background: rgba(255, 255, 255, 0.42) !important;
        border-color: rgba(15, 23, 42, 0.12) !important;
        backdrop-filter: blur(14px) saturate(1.30);
        -webkit-backdrop-filter: blur(14px) saturate(1.30);
        box-shadow: inset 0 2px 8px rgba(15, 23, 42, 0.06), inset 0 -1px 4px rgba(255, 255, 255, 0.72), 0 6px 18px rgba(15, 23, 42, 0.08) !important;
      }
      :host([data-dynbg-thinking="true"]) .body,
      :host-context(html.ag-dynbg-active.ag-dynbg-thinking) .body {
        background: linear-gradient(145deg, rgba(44, 48, 62, 0.56) 0%, rgba(28, 30, 40, 0.48) 100%) !important;
        backdrop-filter: blur(12px) saturate(1.26);
        -webkit-backdrop-filter: blur(12px) saturate(1.26);
      }
      :host([data-effective="light"][data-dynbg-thinking="true"]) .body,
      :host-context(html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light) .body {
        background: linear-gradient(145deg, rgba(255, 255, 255, 0.74) 0%, rgba(244, 247, 252, 0.64) 100%) !important;
        backdrop-filter: blur(12px) saturate(1.28);
        -webkit-backdrop-filter: blur(12px) saturate(1.28);
      }
      :host([data-thinking-active="true"]) .track,
      :host([data-ag-thinking-active="true"]) .track,
      :host([data-dynbg-thinking="true"][data-thinking-active="true"]) .track,
      :host-context(html[data-ag-thinking-active="true"]) .track {
        background: rgba(24, 26, 34, 0.92) !important;
        border-color: rgba(255, 255, 255, 0.16) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        box-shadow: inset 0 2px 10px rgba(0, 0, 0, 0.34), inset 0 -1px 4px rgba(255, 255, 255, 0.10), 0 6px 18px rgba(0, 0, 0, 0.22) !important;
      }
      :host([data-effective="light"][data-thinking-active="true"]) .track,
      :host([data-effective="light"][data-ag-thinking-active="true"]) .track,
      :host([data-effective="light"][data-dynbg-thinking="true"][data-thinking-active="true"]) .track,
      :host-context(html[data-ag-thinking-active="true"].ag-dynbg-light) .track,
      :host-context(html[data-ag-thinking-active="true"]):host([data-effective="light"]) .track {
        background: rgba(246, 248, 252, 0.95) !important;
        border-color: rgba(15, 23, 42, 0.14) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        box-shadow: inset 0 2px 8px rgba(15, 23, 42, 0.08), inset 0 -1px 4px rgba(255, 255, 255, 0.85), 0 6px 16px rgba(15, 23, 42, 0.09) !important;
      }
      :host([data-thinking-active="true"]) .body,
      :host([data-ag-thinking-active="true"]) .body,
      :host([data-dynbg-thinking="true"][data-thinking-active="true"]) .body,
      :host-context(html[data-ag-thinking-active="true"]) .body {
        background: linear-gradient(145deg, rgba(46, 50, 66, 0.96) 0%, rgba(30, 33, 44, 0.94) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      :host([data-effective="light"][data-thinking-active="true"]) .body,
      :host([data-effective="light"][data-ag-thinking-active="true"]) .body,
      :host([data-effective="light"][data-dynbg-thinking="true"][data-thinking-active="true"]) .body,
      :host-context(html[data-ag-thinking-active="true"].ag-dynbg-light) .body,
      :host-context(html[data-ag-thinking-active="true"]):host([data-effective="light"]) .body {
        background: linear-gradient(145deg, rgba(255, 255, 255, 0.98) 0%, rgba(240, 244, 250, 0.95) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      .track:focus-visible, .track:has(:focus-visible) { box-shadow: var(--track-shadow-in), var(--track-shadow-out), 0 0 0 10px var(--accent-hex); }
      .stop-hints { position: absolute; inset: 0; display: grid; grid-template-columns: repeat(3, 1fr); align-items: center; padding: 0 9px; pointer-events: none; z-index: 1; }
      .stop-hint { appearance: none; -webkit-appearance: none; background: transparent; border: none; padding: 0; margin: 0; box-sizing: border-box; font: inherit;
        cursor: pointer; outline: none; pointer-events: auto; display: flex; align-items: center; justify-content: center; width: 100%; height: 100%;
        color: var(--stop-hint-color, rgba(148,163,184,0.72)); opacity: 0.72;
        transition: opacity 180ms cubic-bezier(.22,1,.36,1), transform 150ms cubic-bezier(.22,1.12,.36,1), color 180ms ease; }
      .stop-hint[data-active="true"] { opacity: 0; transform: scale(0.88); }
      .stop-hint svg { width: 42px; height: 42px; display: block; fill: none; stroke: currentColor; stroke-width: 2.1; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
      .track:hover .stop-hint:not([data-active="true"]),
      .stop-hint:hover:not([data-active="true"]) { opacity: 0.92; transform: scale(1.04); }
      .stop-hint:active:not([data-active="true"]),
      .stop-hint[data-pressed="true"]:not([data-active="true"]) { opacity: 0.98; transform: scale(0.91); }
      .stop-hint:focus-visible { outline: none; }
      .anchor { position: absolute; top: 9px; left: 9px; width: ${THUMB_W}px; height: ${THUMB_H}px; z-index: 2; pointer-events: none; background: transparent;
        transform: translate3d(0px, 0, 0); backface-visibility: hidden; }
      .wrap.is-switching .anchor,
      .wrap.is-dragging .anchor,
      :host([data-transitioning="true"]) .anchor,
      .anchor[data-waapi="true"],
      .anchor[data-css-glide="true"] { will-change: transform; }
      .anchor[data-css-glide="true"] { transition: transform 200ms cubic-bezier(0.22, 1.08, 0.36, 1); }
      .wrap.is-dragging .anchor { transition: none !important; }
      .bloom { position: absolute; inset: -8px; border-radius: 40px; pointer-events: none; z-index: 1; opacity: .48; overflow: hidden;
        -webkit-mask-image: radial-gradient(closest-side, rgba(0,0,0,0.95) 56%, rgba(0,0,0,0.42) 78%, transparent 100%);
        mask-image: radial-gradient(closest-side, rgba(0,0,0,0.95) 56%, rgba(0,0,0,0.42) 78%, transparent 100%); }
      .bloom::before { content: ""; position: absolute; inset: -42%;
        background: conic-gradient(from 132deg, transparent 0deg, transparent 130deg, var(--glow-c2) 220deg, var(--glow-c1) 285deg, var(--glow-core) 318deg, var(--glow-c1) 342deg, transparent 360deg); }
      .halo { position: absolute; inset: -3px; border-radius: 35px; z-index: 2; opacity: .78; overflow: hidden;
        -webkit-mask-image: radial-gradient(closest-side, rgba(0,0,0,0.98) 68%, rgba(0,0,0,0.45) 88%, transparent 100%);
        mask-image: radial-gradient(closest-side, rgba(0,0,0,0.98) 68%, rgba(0,0,0,0.45) 88%, transparent 100%); }
      .halo::before { content: ""; position: absolute; inset: -48%;
        background: conic-gradient(from 132deg, transparent 0deg, transparent 155deg, var(--glow-c2) 238deg, var(--glow-c1) 292deg, var(--glow-core) 322deg, var(--glow-c1) 344deg, transparent 360deg); }
      .crisp { position: absolute; inset: -1.5px; border-radius: 33.5px; padding: 2.2px; z-index: 5; pointer-events: none; overflow: hidden;
        -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
      .crisp::before { content: ""; position: absolute; inset: -48%;
        background: conic-gradient(from 132deg, rgba(255,255,255,.08) 0deg, rgba(255,255,255,.08) 195deg, var(--glow-c2) 252deg, var(--glow-c1) 295deg, var(--glow-core) 324deg, #FFFFFF 336deg, var(--glow-c1) 348deg, rgba(255,255,255,.08) 360deg); }
      .body { position: relative; width: 100%; height: 100%; border-radius: 32px; z-index: 3; overflow: hidden; display: flex; align-items: center; justify-content: center;
        background: linear-gradient(145deg, var(--thumb-bg-1) 0%, var(--thumb-bg-2) 100%);
        box-shadow: var(--thumb-shadow), inset 0 1.5px 1px var(--thumb-inner-hl), inset 0 -1.5px 4px rgba(0,0,0,.12);
        transition: transform .18s cubic-bezier(.22,1,.36,1); }
      .wrap.is-dragging .body { transform: scale(.97); }
      .wrap:not(.is-dragging) .track:active .body { transform: scale(.955); }
      .reflect { position: absolute; inset: 0; border-radius: 32px; opacity: .2; pointer-events: none; overflow: hidden; }
      .reflect::before { content: ""; position: absolute; inset: -48%;
        background: conic-gradient(from 132deg, transparent 0deg, transparent 195deg, var(--glow-c1) 310deg, transparent 360deg); }
      .bloom::before, .halo::before, .crisp::before, .reflect::before {
        animation: none;
        will-change: auto;
      }
      :host(:hover) .bloom::before,
      :host(:hover) .halo::before,
      :host(:hover) .crisp::before,
      :host(:hover) .reflect::before,
      .track:hover .bloom::before,
      .track:hover .halo::before,
      .track:hover .crisp::before,
      .track:hover .reflect::before,
      .track:focus-visible .bloom::before,
      .track:focus-visible .halo::before,
      .track:focus-visible .crisp::before,
      .track:focus-visible .reflect::before,
      .track:has(:focus-visible) .bloom::before,
      .track:has(:focus-visible) .halo::before,
      .track:has(:focus-visible) .crisp::before,
      .track:has(:focus-visible) .reflect::before,
      .wrap.is-switching .bloom::before,
      .wrap.is-switching .halo::before,
      .wrap.is-switching .crisp::before,
      .wrap.is-switching .reflect::before,
      .wrap.is-dragging .bloom::before,
      .wrap.is-dragging .halo::before,
      .wrap.is-dragging .crisp::before,
      .wrap.is-dragging .reflect::before,
      :host([data-transitioning="true"]) .bloom::before,
      :host([data-transitioning="true"]) .halo::before,
      :host([data-transitioning="true"]) .crisp::before,
      :host([data-transitioning="true"]) .reflect::before,
      :host([data-syncing="true"]) .bloom::before,
      :host([data-syncing="true"]) .halo::before,
      :host([data-syncing="true"]) .crisp::before,
      :host([data-syncing="true"]) .reflect::before {
        will-change: transform;
        animation: agTriGlowSpin 3.6s linear infinite;
      }
      :host([data-syncing="true"]) .bloom::before,
      :host([data-syncing="true"]) .halo::before,
      :host([data-syncing="true"]) .crisp::before,
      :host([data-syncing="true"]) .reflect::before {
        animation-duration: 0.85s;
      }
      :host([data-page-hidden="true"]) .bloom::before,
      :host([data-page-hidden="true"]) .halo::before,
      :host([data-page-hidden="true"]) .crisp::before,
      :host([data-page-hidden="true"]) .reflect::before,
      :host([data-page-hidden="true"]) .track::after,
      :host([data-suspended="true"]) .bloom::before,
      :host([data-suspended="true"]) .halo::before,
      :host([data-suspended="true"]) .crisp::before,
      :host([data-suspended="true"]) .reflect::before,
      :host([data-suspended="true"]) .track::after {
        animation: none !important;
        animation-play-state: paused !important;
        will-change: auto !important;
      }
      @keyframes agTriGlowSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @media (prefers-reduced-motion: reduce) {
        .bloom::before, .halo::before, .crisp::before, .reflect::before, .track::after { animation: none !important; will-change: auto; }
        .anchor, .anchor[data-css-glide="true"], .track, .track::after, .body, .stop-hint { transition: none !important; transition-duration: 0ms !important; }
        .wrap.is-dragging .body,
        .wrap:not(.is-dragging) .track:active .body,
        .track:hover .stop-hint:not([data-active="true"]),
        .stop-hint:hover:not([data-active="true"]),
        .stop-hint:active:not([data-active="true"]),
        .stop-hint[data-pressed="true"]:not([data-active="true"]),
        .stop-hint[data-active="true"] { transform: none !important; }
      }
      :host([data-reduced-motion="true"]) .bloom::before,
      :host([data-reduced-motion="true"]) .halo::before,
      :host([data-reduced-motion="true"]) .crisp::before,
      :host([data-reduced-motion="true"]) .reflect::before,
      :host([data-reduced-motion="true"]) .track::after { animation: none !important; will-change: auto; }
      :host([data-reduced-motion="true"]) .anchor,
      :host([data-reduced-motion="true"]) .anchor[data-css-glide="true"],
      :host([data-reduced-motion="true"]) .track,
      :host([data-reduced-motion="true"]) .track::after,
      :host([data-reduced-motion="true"]) .body,
      :host([data-reduced-motion="true"]) .stop-hint { transition: none !important; transition-duration: 0ms !important; }
      :host([data-reduced-motion="true"]) .wrap.is-dragging .body,
      :host([data-reduced-motion="true"]) .wrap:not(.is-dragging) .track:active .body,
      :host([data-reduced-motion="true"]) .track:hover .stop-hint:not([data-active="true"]),
      :host([data-reduced-motion="true"]) .stop-hint:hover:not([data-active="true"]),
      :host([data-reduced-motion="true"]) .stop-hint:active:not([data-active="true"]),
      :host([data-reduced-motion="true"]) .stop-hint[data-pressed="true"]:not([data-active="true"]),
      :host([data-reduced-motion="true"]) .stop-hint[data-active="true"] { transform: none !important; }
      :host([data-ag-lite-mode="true"]) .wrap .track,
      :host([data-dynbg-thinking="true"][data-ag-lite-mode="true"]) .wrap .track,
      :host-context(html[data-ag-lite-mode="true"]) .wrap .track,
      :host-context(html.ag-dynbg-active[data-ag-lite-mode="true"]) .wrap .track,
      :host-context(body[data-ag-lite-mode="true"]) .wrap .track {
        background: #1b1d24 !important;
        border-color: rgba(255, 255, 255, 0.22) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        box-shadow: none !important;
      }
      :host([data-effective="light"][data-ag-lite-mode="true"]) .wrap .track,
      :host([data-effective="light"][data-dynbg-thinking="true"][data-ag-lite-mode="true"]) .wrap .track,
      :host-context(html[data-ag-lite-mode="true"].ag-dynbg-light) .wrap .track,
      :host-context(html.ag-dynbg-active.ag-dynbg-light[data-ag-lite-mode="true"]) .wrap .track,
      :host-context(html[data-ag-lite-mode="true"]):host([data-effective="light"]) .wrap .track,
      :host-context(body[data-ag-lite-mode="true"]):host([data-effective="light"]) .wrap .track {
        background: #e4e7ee !important;
        border-color: rgba(15, 23, 42, 0.22) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        box-shadow: none !important;
      }
      :host([data-ag-lite-mode="true"]) .wrap .body,
      :host([data-dynbg-thinking="true"][data-ag-lite-mode="true"]) .wrap .body,
      :host-context(html[data-ag-lite-mode="true"]) .wrap .body,
      :host-context(html.ag-dynbg-active[data-ag-lite-mode="true"]) .wrap .body,
      :host-context(body[data-ag-lite-mode="true"]) .wrap .body {
        background: #2b2f3c !important;
        border: 1px solid rgba(255, 255, 255, 0.24) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        box-shadow: none !important;
      }
      :host([data-effective="light"][data-ag-lite-mode="true"]) .wrap .body,
      :host([data-effective="light"][data-dynbg-thinking="true"][data-ag-lite-mode="true"]) .wrap .body,
      :host-context(html[data-ag-lite-mode="true"].ag-dynbg-light) .wrap .body,
      :host-context(html.ag-dynbg-active.ag-dynbg-light[data-ag-lite-mode="true"]) .wrap .body,
      :host-context(html[data-ag-lite-mode="true"]):host([data-effective="light"]) .wrap .body,
      :host-context(body[data-ag-lite-mode="true"]):host([data-effective="light"]) .wrap .body {
        background: #ffffff !important;
        border: 1px solid rgba(15, 23, 42, 0.22) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        box-shadow: none !important;
      }
      :host([data-ag-lite-mode="true"]) .track:focus-visible,
      :host([data-ag-lite-mode="true"]) .track:has(:focus-visible),
      :host-context(html[data-ag-lite-mode="true"]) .track:focus-visible,
      :host-context(html[data-ag-lite-mode="true"]) .track:has(:focus-visible),
      :host-context(body[data-ag-lite-mode="true"]) .track:focus-visible,
      :host-context(body[data-ag-lite-mode="true"]) .track:has(:focus-visible) {
        box-shadow: 0 0 0 8px var(--accent-hex, #3274f6) !important;
      }
      :host([data-ag-lite-mode="true"]) .bloom,
      :host([data-ag-lite-mode="true"]) .halo,
      :host([data-ag-lite-mode="true"]) .crisp,
      :host([data-ag-lite-mode="true"]) .reflect,
      :host-context(html[data-ag-lite-mode="true"]) .bloom,
      :host-context(html[data-ag-lite-mode="true"]) .halo,
      :host-context(html[data-ag-lite-mode="true"]) .crisp,
      :host-context(html[data-ag-lite-mode="true"]) .reflect,
      :host-context(body[data-ag-lite-mode="true"]) .bloom,
      :host-context(body[data-ag-lite-mode="true"]) .halo,
      :host-context(body[data-ag-lite-mode="true"]) .crisp,
      :host-context(body[data-ag-lite-mode="true"]) .reflect {
        display: none !important;
        animation: none !important;
        will-change: auto !important;
      }
      :host([data-ag-lite-mode="true"]) *,
      :host([data-ag-lite-mode="true"]) *::before,
      :host([data-ag-lite-mode="true"]) *::after,
      :host-context(html[data-ag-lite-mode="true"]) *,
      :host-context(html[data-ag-lite-mode="true"]) *::before,
      :host-context(html[data-ag-lite-mode="true"]) *::after,
      :host-context(body[data-ag-lite-mode="true"]) *,
      :host-context(body[data-ag-lite-mode="true"]) *::before,
      :host-context(body[data-ag-lite-mode="true"]) *::after {
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        animation: none !important;
        animation-play-state: paused !important;
        transition: none !important;
        transition-duration: 0s !important;
        will-change: auto !important;
      }
      :host([data-ag-lite-mode="true"]) canvas,
      :host-context(html[data-ag-lite-mode="true"]) canvas,
      :host-context(body[data-ag-lite-mode="true"]) canvas {
        filter: none !important;
      }
      :host([data-ag-lite-mode="true"]) .wrap.is-dragging .body,
      :host([data-ag-lite-mode="true"]) .wrap:not(.is-dragging) .track:active .body,
      :host([data-ag-lite-mode="true"]) .track:hover .stop-hint:not([data-active="true"]),
      :host([data-ag-lite-mode="true"]) .stop-hint:hover:not([data-active="true"]),
      :host([data-ag-lite-mode="true"]) .stop-hint:active:not([data-active="true"]),
      :host([data-ag-lite-mode="true"]) .stop-hint[data-pressed="true"]:not([data-active="true"]),
      :host([data-ag-lite-mode="true"]) .stop-hint[data-active="true"],
      :host-context(html[data-ag-lite-mode="true"]) .wrap.is-dragging .body,
      :host-context(html[data-ag-lite-mode="true"]) .wrap:not(.is-dragging) .track:active .body,
      :host-context(html[data-ag-lite-mode="true"]) .track:hover .stop-hint:not([data-active="true"]),
      :host-context(html[data-ag-lite-mode="true"]) .stop-hint:hover:not([data-active="true"]),
      :host-context(html[data-ag-lite-mode="true"]) .stop-hint:active:not([data-active="true"]),
      :host-context(html[data-ag-lite-mode="true"]) .stop-hint[data-pressed="true"]:not([data-active="true"]),
      :host-context(html[data-ag-lite-mode="true"]) .stop-hint[data-active="true"],
      :host-context(body[data-ag-lite-mode="true"]) .wrap.is-dragging .body,
      :host-context(body[data-ag-lite-mode="true"]) .wrap:not(.is-dragging) .track:active .body,
      :host-context(body[data-ag-lite-mode="true"]) .track:hover .stop-hint:not([data-active="true"]),
      :host-context(body[data-ag-lite-mode="true"]) .stop-hint:hover:not([data-active="true"]),
      :host-context(body[data-ag-lite-mode="true"]) .stop-hint:active:not([data-active="true"]),
      :host-context(body[data-ag-lite-mode="true"]) .stop-hint[data-pressed="true"]:not([data-active="true"]),
      :host-context(body[data-ag-lite-mode="true"]) .stop-hint[data-active="true"] {
        transform: none !important;
      }
      canvas { position: relative; z-index: 4; width: ${CANVAS_CSS}px; height: ${CANVAS_CSS}px; display: block; }
    `;

    function mount(opts = {}) {
      const doc = opts.document || document;
      const win = opts.window || window;
      const hostEl = doc.createElement('div');
      hostEl.id = 'ag-theme-tri-switch-host';
      hostEl.setAttribute('data-ag-ws-owned', 'true');
      hostEl.setAttribute('data-ag-theme-tri-switch', 'true');
      const sr = hostEl.attachShadow ? hostEl.attachShadow({ mode: 'open' }) : hostEl;
      const st = doc.createElement('style');
      st.textContent = STYLE;
      sr.appendChild(st);
      const wrap = doc.createElement('div');
      wrap.className = 'wrap';
      const track = doc.createElement('div');
      track.className = 'track';
      track.setAttribute('role', 'radiogroup');
      track.setAttribute('tabindex', '-1');
      track.setAttribute('aria-label', opts.labels?.group || 'Theme');
      const stopHints = doc.createElement('div');
      stopHints.className = 'stop-hints';
      stopHints.setAttribute('role', 'presentation');
      const stopHintNodes = {};
      const STOP_HINT_ICONS = {
        dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
        auto: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/><path d="M12 16v4"/></svg>',
        light: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M2 12h2.5M19.5 12H22M4.93 19.07l1.77-1.77M17.3 6.7l1.77-1.77"/></svg>'
      };
      for (const stopKey of ORDER) {
        const hint = doc.createElement('button');
        hint.type = 'button';
        hint.className = 'stop-hint';
        hint.setAttribute('role', 'radio');
        hint.setAttribute('data-stop', stopKey);
        hint.setAttribute('aria-label', opts.labels?.[stopKey] || stopKey);
        hint.setAttribute('aria-checked', 'false');
        hint.setAttribute('tabindex', '-1');
        hint.innerHTML = STOP_HINT_ICONS[stopKey];
        stopHints.appendChild(hint);
        stopHintNodes[stopKey] = hint;
      }
      track.appendChild(stopHints);
      const anchor = doc.createElement('div');
      anchor.className = 'anchor';
      const mk = (cls) => { const n = doc.createElement('div'); n.className = cls; return n; };
      const body = mk('body');
      body.appendChild(mk('reflect'));
      const canvas = doc.createElement('canvas');
      body.appendChild(canvas);
      anchor.append(mk('bloom'), mk('halo'), body, mk('crisp'));
      track.appendChild(anchor);
      wrap.appendChild(track);
      sr.appendChild(wrap);
      const ctx = canvas.getContext && canvas.getContext('2d');
      let lastCanvasDpr = 0;
      const setupCanvas = () => {
        const dpr = Math.min(win.devicePixelRatio || 1, 2.5);
        const targetPx = Math.round(CANVAS_CSS * dpr);
        const changed = lastCanvasDpr !== dpr || canvas.width !== targetPx || canvas.height !== targetPx;
        lastCanvasDpr = dpr;
        if (!changed) return false;
        canvas.width = targetPx;
        canvas.height = targetPx;
        if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return true;
      };
      const shrinkCanvasBuffer = () => {
        if (canvas.width === 1 && canvas.height === 1 && lastCanvasDpr === 0) return false;
        canvas.width = 1;
        canvas.height = 1;
        lastCanvasDpr = 0;
        return true;
      };
      setupCanvas();

      const s = { progress: 0.5, mode: 'auto', animating: false, syncing: false, from: 0.5, to: 0.5, startAt: 0, dragging: false, hasDragged: false, dragX: 0, dragP: 0,
        glowAngle: 132, glowVelocity: 0.22, rafId: 0, pending: null, suspended: false, suspendedAt: 0, applied: false, lastFrameTs: 0, lastCanvasTs: 0, lastAngleWrite: 0,
        stops: null, paletteTimer: 0, paletteRafId: 0, glideTimer: 0, bootTimer: 0, blurHiddenTimer: 0, lastTokenSig: '', schemeSyncTimers: [], hostObserver: null, ancestorObserver: null, selfTransitionObserver: null, mediaCleanup: null,
        domCleanupFns: [], disposed: false, activePointerId: null, activePointerType: '', pressedStopKey: null, pointerHandledAt: -1e9,
        paletteBucket: -1, thumbAnim: null, animElapsedAtSuspend: 0, lastEffective: null,
        pendingSyncMode: null, pendingSyncEffective: null, pendingSchemeRefresh: false,
        liteMode: false, liteModeEventState: null };
      const isWinHiddenNow = () => {
        try {
          if (doc.hidden || doc.visibilityState === 'hidden') return true;
          if (Number(win.screenX) <= -30000 || Number(win.screenY) <= -30000) return true;
        } catch { }
        return false;
      };
      const isHiddenOrSuspended = () => Boolean(s.suspended || isWinHiddenNow());
      const isLiteModeActive = () => {
        const domFlag = readDomLiteModeFlag(doc);
        if (domFlag !== null) return domFlag;
        return s.liteModeEventState === true;
      };
      let canvasPaintSeq = 0;
      const renderParticlesIfVisible = (p, ts, dotRgb) => {
        if (!ctx || isHiddenOrSuspended()) return false;
        setupCanvas();
        renderParticles(ctx, p, ts, dotRgb, { liteMode: isLiteModeActive() });
        canvasPaintSeq += 1;
        return true;
      };
      const syncLiteModeAttr = (ev = null) => {
        if (s.disposed) return false;
        if (ev) {
          const domFlag = readDomLiteModeFlag(doc);
          const evFlag = extractLiteModeEventFlag(ev);
          if (domFlag !== null) {
            s.liteModeEventState = null;
          } else if (evFlag !== null) {
            s.liteModeEventState = evFlag;
          } else {
            s.liteModeEventState = null;
          }
        }
        const prev = s.liteMode;
        const active = isLiteModeActive();
        s.liteMode = active;
        if (active) {
          if (hostEl.getAttribute?.(LITE_MODE_ATTR) !== 'true') {
            hostEl.setAttribute?.(LITE_MODE_ATTR, 'true');
          }
          clearCssGlideState();
          if (canvas) {
            canvas.__agGlowKey = 0;
            if (canvas.style && canvas.style.filter !== 'none') canvas.style.filter = 'none';
          }
          if (s.animating) {
            stopThumbAnimation(s.to);
            if (s.rafId) { try { win.cancelAnimationFrame?.(s.rafId); } catch { } s.rafId = 0; }
            s.animating = false;
            s.progress = s.to;
            setSwitchingState(false);
            if (s.stops) {
              const pal = applySwitchAtProgress(s.progress, { force: true });
              renderParticlesIfVisible(s.progress, now(), pal.dot);
            }
            flushPendingSync();
          }
        } else {
          if (hostEl.hasAttribute?.(LITE_MODE_ATTR)) {
            hostEl.removeAttribute?.(LITE_MODE_ATTR);
          }
          if (prev && canvas) {
            canvas.__agGlowKey = -1;
            if (s.stops && !isHiddenOrSuspended()) {
              const pal = paletteAt(s.stops, s.progress);
              renderParticlesIfVisible(s.progress, now(), pal.dot);
            }
          }
        }
        return active;
      };
      const syncThinkingActiveAttr = () => {
        if (s.disposed) return false;
        let active = false;
        try {
          active = doc.documentElement?.getAttribute?.('data-ag-thinking-active') === 'true';
        } catch { }
        if (active) {
          if (hostEl.getAttribute?.('data-thinking-active') !== 'true') {
            hostEl.setAttribute?.('data-thinking-active', 'true');
          }
        } else if (hostEl.hasAttribute?.('data-thinking-active')) {
          hostEl.removeAttribute?.('data-thinking-active');
        }
        return active;
      };
      const setSwitchingState = (active) => {
        if (active) {
          wrap.classList?.add?.('is-switching');
          hostEl.setAttribute('data-transitioning', 'true');
        } else {
          wrap.classList?.remove?.('is-switching');
          hostEl.removeAttribute('data-transitioning');
        }
      };
      const clearCssGlideState = () => {
        if (s.glideTimer) {
          try { win.clearTimeout?.(s.glideTimer); } catch { }
          s.glideTimer = 0;
        }
        anchor.removeAttribute?.('data-css-glide');
      };
      const now = () => (win.performance || Date).now();
      const reducedMotion = () => { try { return Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches); } catch { return false; } };
      const syncReducedMotionAttr = () => {
        const red = reducedMotion();
        const val = red ? 'true' : 'false';
        if (hostEl.getAttribute?.('data-reduced-motion') !== val) hostEl.setAttribute?.('data-reduced-motion', val);
        return red;
      };
      const systemEffective = () => { try { return win.matchMedia?.('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark'; } catch { return 'dark'; } };
      const effectiveOf = (mode, overrideEffective = null) => {
        if (mode === 'light') return 'light';
        if (mode === 'dark') return 'dark';
        if (overrideEffective === 'light' || overrideEffective === 'dark') return overrideEffective;
        try {
          const fromHost = opts.getEffective?.();
          if (fromHost === 'light' || fromHost === 'dark') return fromHost;
        } catch { }
        return systemEffective();
      };
      const computeCurrentStops = (overrideEffective = null) => {
        const eff = effectiveOf(s.mode, overrideEffective);
        const tokens = readHostTokens(hostEl, {
          document: doc,
          window: win,
          mode: s.mode,
          effective: eff,
          getTargetTokens: opts.getTargetTokens
        });
        const tokenSig = `${eff}|${tokens.isLight ? '1' : '0'}|${tokens.surface.join(',')}|${tokens.bg.join(',')}|${tokens.accent.join(',')}`;
        return { stops: buildStops(tokens), eff, tokenSig };
      };
      const bootStops = computeCurrentStops();
      s.stops = bootStops.stops;
      s.lastTokenSig = bootStops.tokenSig;

      const refreshHostPalette = (force = false, overrideEffective = null) => {
        if ((s.suspended || s.animating || s.dragging) && !force) return;
        try {
          const { stops, eff, tokenSig } = computeCurrentStops(overrideEffective);
          if (!force && tokenSig === s.lastTokenSig && eff === s.lastEffective) return;
          s.stops = stops;
          s.lastTokenSig = tokenSig;
          s.lastEffective = eff;
          if (hostEl.getAttribute('data-effective') !== eff) hostEl.setAttribute('data-effective', eff);
          s.paletteBucket = -1;
          const pal = applySwitchAtProgress(s.progress, { force: true });
          renderParticlesIfVisible(s.progress, now(), pal.dot);
        } catch { }
      };
      const schedulePaletteRefresh = (delayMs = 140, overrideEffective = null) => {
        if (s.paletteTimer || s.disposed || isWinHiddenNow()) return;
        s.paletteTimer = win.setTimeout(() => {
          s.paletteTimer = 0;
          if (s.disposed || isWinHiddenNow()) return;
          if (s.animating || s.dragging) {
            schedulePaletteRefresh(140, overrideEffective);
            return;
          }
          refreshHostPalette(false, overrideEffective);
        }, Math.max(0, Number(delayMs) || 0));
      };
      const scheduleObserverPaletteRefresh = () => {
        if (s.paletteRafId || s.paletteTimer || s.suspended || s.animating || s.dragging || isWinHiddenNow()) return;
        if (typeof win.requestAnimationFrame === 'function') {
          s.paletteRafId = win.requestAnimationFrame(() => {
            s.paletteRafId = 0;
            if (!s.disposed && !isWinHiddenNow()) schedulePaletteRefresh(60);
          });
        } else {
          schedulePaletteRefresh(60);
        }
      };
      const clearSchemeSyncTimers = () => {
        for (const tid of s.schemeSyncTimers) {
          try { win.clearTimeout(tid); } catch { }
        }
        s.schemeSyncTimers.length = 0;
      };
      const runSchemePaletteSync = () => {
        if (s.disposed || s.mode !== 'auto') return;
        if (isHiddenOrSuspended()) {
          s.pendingSchemeRefresh = true;
          clearSchemeSyncTimers();
          return;
        }
        s.pendingSchemeRefresh = false;
        const sysEff = systemEffective();
        refreshHostPalette(true, sysEff);
        clearSchemeSyncTimers();
        for (const delayMs of [160, 420]) {
          const tid = win.setTimeout(() => {
            if (s.disposed || s.mode !== 'auto') return;
            if (isHiddenOrSuspended()) {
              s.pendingSchemeRefresh = true;
              return;
            }
            refreshHostPalette(true, systemEffective());
          }, delayMs);
          s.schemeSyncTimers.push(tid);
        }
      };

      const THUMB_EASING = 'cubic-bezier(.645,.045,.355,1)';
      const readThumbProgress = () => {
        try {
          if (!s.thumbAnim) return s.progress;
          const cs = win.getComputedStyle(anchor);
          const raw = String(cs?.transform || '');
          const m = raw.match(/matrix(?:3d)?\(([^)]+)\)/);
          if (m) {
            const parts = m[1].split(',').map(Number);
            const tx = parts.length >= 16 ? parts[12] : parts[4];
            if (Number.isFinite(tx)) return clamp(tx / TRAVEL_PX, 0, 1);
          }
          if (raw === 'none') return s.progress;
        } catch { }
        return s.progress;
      };
      const stopThumbAnimation = (commitProgress = null) => {
        const anim = s.thumbAnim;
        s.thumbAnim = null;
        if (anim) { try { anim.cancel(); } catch { } }
        anchor.removeAttribute?.('data-waapi');
        if (commitProgress != null) {
          anchor.removeAttribute?.('data-css-glide');
          try { anchor.style.transform = `translate3d(${(clamp(commitProgress, 0, 1) * TRAVEL_PX).toFixed(2)}px, 0, 0)`; } catch { }
        }
      };
      const startThumbAnimation = (fromP, toP, durationMs) => {
        if (!anchor || typeof anchor.animate !== 'function') { stopThumbAnimation(toP); return false; }
        try {
          stopThumbAnimation();
          anchor.removeAttribute?.('data-css-glide');
          anchor.setAttribute?.('data-waapi', 'true');
          const anim = anchor.animate(
            [
              { transform: `translate3d(${(clamp(fromP, 0, 1) * TRAVEL_PX).toFixed(2)}px, 0, 0)` },
              { transform: `translate3d(${(clamp(toP, 0, 1) * TRAVEL_PX).toFixed(2)}px, 0, 0)` }
            ],
            { duration: Math.max(1, Math.round(durationMs)), easing: THUMB_EASING, fill: 'forwards' }
          );
          s.thumbAnim = anim;
          const settle = () => {
            if (s.thumbAnim !== anim) return;
            s.thumbAnim = null;
            anchor.removeAttribute?.('data-waapi');
            try { anim.cancel(); } catch { }
            try { anchor.style.transform = `translate3d(${(clamp(toP, 0, 1) * TRAVEL_PX).toFixed(2)}px, 0, 0)`; } catch { }
          };
          if (typeof anim.finished?.then === 'function') anim.finished.then(settle, () => { });
          else anim.onfinish = settle;
          return true;
        } catch {
          stopThumbAnimation(toP);
          return false;
        }
      };

      const PALETTE_QUANT_STEP = 0.08;
      const applyPaletteAt = (p, force = false) => {
        const clamped = clamp(p, 0, 1);
        const bucket = Math.round(clamped / PALETTE_QUANT_STEP);
        if (!force && bucket === s.paletteBucket) return paletteAt(s.stops, clamped);
        s.paletteBucket = bucket;
        const pal = paletteAt(s.stops, clamped);
        const set = (k, v) => {
          const next = String(v);
          if (hostEl.style.getPropertyValue(k) !== next) hostEl.style.setProperty(k, next);
        };
        set('--glow-c1', css(pal.glowC1));
        set('--glow-c2', css(pal.glowC2));
        set('--glow-core', css(pal.glowCore));
        set('--accent-hex', css(pal.accent));
        set('--track-bg', css(pal.track));
        set('--track-border', pal.border);
        set('--track-shadow-in', pal.shadowIn);
        set('--track-shadow-out', pal.shadowOut);
        set('--thumb-bg-1', css(pal.thumb, pal.thumbAlpha1));
        set('--thumb-bg-2', css(pal.thumb2, pal.thumbAlpha2));
        set('--thumb-inner-hl', `rgba(255,255,255,${pal.innerHl.toFixed(3)})`);
        set('--thumb-shadow', pal.thumbShadow);
        const hintColor = relLum(pal.track) > 0.35 ? 'rgba(24,24,27,0.58)' : 'rgba(226,232,240,0.68)';
        set('--stop-hint-color', hintColor);
        return pal;
      };

      const applySwitchAtProgress = (p, opts = {}) => {
        const pal = applyPaletteAt(p, Boolean(opts.force));
        if (!s.thumbAnim) {
          try { anchor.style.transform = `translate3d(${(clamp(p, 0, 1) * TRAVEL_PX).toFixed(2)}px, 0, 0)`; } catch { }
        }
        return pal;
      };

      const reflectStatic = (mode, overrideEffective = null) => {
        s.mode = mode;
        const idx = ORDER.indexOf(mode);
        track.setAttribute('aria-valuenow', String(Math.max(0, idx)));
        const label = opts.labels?.[mode] || mode;
        track.setAttribute('aria-valuetext', label);
        track.title = `${opts.labels?.group || ''} · ${label}`;
        hostEl.setAttribute('data-mode', mode);
        for (const k of ORDER) {
          const isActive = k === mode;
          const hintEl = stopHintNodes[k];
          if (hintEl) {
            hintEl.setAttribute?.('data-active', isActive ? 'true' : 'false');
            hintEl.setAttribute?.('aria-checked', isActive ? 'true' : 'false');
            hintEl.setAttribute?.('tabindex', isActive ? '0' : '-1');
            hintEl.setAttribute?.('aria-label', opts.labels?.[k] || k);
          }
        }
        const eff = effectiveOf(mode, overrideEffective);
        s.lastEffective = eff;
        hostEl.setAttribute('data-effective', eff);
      };

      const focusOption = (mode) => {
        const btn = stopHintNodes[mode];
        if (!btn || typeof btn.focus !== 'function') return;
        try { btn.focus({ preventScroll: true }); } catch { try { btn.focus(); } catch { } }
      };

      const setPressedStop = (stopKey) => {
        if (s.pressedStopKey === stopKey) return;
        if (s.pressedStopKey && stopHintNodes[s.pressedStopKey]) {
          stopHintNodes[s.pressedStopKey].removeAttribute?.('data-pressed');
        }
        s.pressedStopKey = stopKey;
        if (stopKey && stopHintNodes[stopKey]) {
          stopHintNodes[stopKey].setAttribute?.('data-pressed', 'true');
        }
      };

      const applyResolvedSync = (mode, effective = null) => {
        if (s.disposed || !ORDER.includes(mode)) return;
        const nextEff = effectiveOf(mode, effective);
        if (mode === s.mode) {
          if (nextEff !== s.lastEffective) {
            if (isHiddenOrSuspended()) {
              s.lastEffective = nextEff;
              if (hostEl.getAttribute('data-effective') !== nextEff) hostEl.setAttribute('data-effective', nextEff);
              s.pendingSchemeRefresh = true;
            } else {
              refreshHostPalette(true, nextEff);
            }
          }
          return;
        }
        reflectStatic(mode, nextEff);
        clearCssGlideState();
        if (!syncReducedMotionAttr() && !isLiteModeActive() && !isHiddenOrSuspended()) {
          anchor.setAttribute?.('data-css-glide', 'true');
          if (typeof win.setTimeout === 'function') {
            s.glideTimer = win.setTimeout(() => {
              s.glideTimer = 0;
              anchor.removeAttribute?.('data-css-glide');
            }, DURATION_MS + 40);
          }
        }
        s.progress = STOPS[mode];
        if (isHiddenOrSuspended()) {
          s.paletteBucket = -1;
          applySwitchAtProgress(s.progress, { force: false });
          s.pendingSchemeRefresh = true;
        } else {
          refreshHostPalette(true, nextEff);
        }
      };

      const flushPendingSync = () => {
        if (s.disposed || !s.pendingSyncMode) return false;
        if (s.animating || s.dragging || hostEl.getAttribute('data-transitioning') === 'true') return false;
        const targetMode = s.pendingSyncMode;
        const targetEff = s.pendingSyncEffective;
        s.pendingSyncMode = null;
        s.pendingSyncEffective = null;
        applyResolvedSync(targetMode, targetEff);
        return true;
      };

      const ensureSelfTransitionObserver = () => {
        if (s.selfTransitionObserver || s.disposed || typeof win.MutationObserver !== 'function') return;
        try {
          const obs = new win.MutationObserver(() => {
            if (s.disposed) return;
            if (hostEl.getAttribute('data-transitioning') !== 'true') {
              flushPendingSync();
            }
          });
          obs.observe(hostEl, { attributes: true, attributeFilter: ['data-transitioning'] });
          s.selfTransitionObserver = obs;
        } catch { }
      };

      const frame = (ts) => {
        s.rafId = 0;
        if (s.suspended || !hostEl.isConnected) return;
        s.lastFrameTs = ts;
        let progressDirty = false;
        let finishedTransition = false;
        if (s.animating && !s.dragging) {
          const rawT = clamp((ts - s.startAt) / DURATION_MS, 0, 1);
          const nextProgress = lerp(s.from, s.to, easeInOutCubic(rawT));
          progressDirty = Math.abs(nextProgress - s.progress) > 0.0003;
          s.progress = nextProgress;
          if (rawT >= 1) {
            s.progress = s.to;
            progressDirty = true;
            s.animating = false;
            finishedTransition = true;
            stopThumbAnimation(s.to);
            if (!s.applied && s.pending) { s.applied = true; s.pending(); }
            s.pending = null;
            setSwitchingState(false);
          }
        }
        if (progressDirty || s.dragging) {
          if (s.dragging && s.hasDragged) { try { opts.onDragProgress?.(s.progress, s.mode); } catch { } }
          const isTerminal = !s.animating && !s.dragging;
          const pal = applySwitchAtProgress(s.progress, { force: isTerminal });
          if (ctx && !isHiddenOrSuspended() && (isTerminal || !s.lastCanvasTs || (ts - s.lastCanvasTs) >= 15)) {
            s.lastCanvasTs = ts;
            renderParticlesIfVisible(s.progress, ts, pal.dot);
          }
        }
        if (finishedTransition && s.pendingSyncMode) {
          flushPendingSync();
        }
        if (s.animating || s.dragging) s.rafId = win.requestAnimationFrame(frame);
      };
      const kick = () => { if (!s.rafId && !s.suspended && (s.animating || s.dragging)) s.rafId = win.requestAnimationFrame(frame); };

      const suspend = () => {
        if (s.suspended) return;
        s.suspended = true;
        hostEl.setAttribute('data-suspended', 'true');
        s.suspendedAt = now();
        s.animElapsedAtSuspend = clamp(s.suspendedAt - s.startAt, 0, DURATION_MS);
        if (s.schemeSyncTimers.length > 0 || s.paletteTimer || s.paletteRafId) {
          s.pendingSchemeRefresh = true;
        }
        clearSchemeSyncTimers();
        if (s.paletteRafId) { try { win.cancelAnimationFrame?.(s.paletteRafId); } catch { } s.paletteRafId = 0; }
        if (s.paletteTimer) { try { win.clearTimeout?.(s.paletteTimer); } catch { } s.paletteTimer = 0; }
        if (s.animating) {
          const p = readThumbProgress();
          s.progress = p;
          stopThumbAnimation(p);
        }
        try { win.cancelAnimationFrame?.(s.rafId); } catch { }
        s.rafId = 0;
        shrinkCanvasBuffer();
      };
      const resume = () => {
        if (!s.suspended) return;
        s.suspended = false;
        hostEl.removeAttribute('data-suspended');
        syncThinkingActiveAttr();
        syncLiteModeAttr();
        const pausedMs = Math.max(0, now() - s.suspendedAt);
        if (s.animating) {
          s.startAt += pausedMs;
          startThumbAnimation(s.progress, s.to, Math.max(1, DURATION_MS - clamp(s.animElapsedAtSuspend || 0, 0, DURATION_MS)));
        }
        s.lastFrameTs = 0;
        if (isWinHiddenNow()) {
          shrinkCanvasBuffer();
          s.pendingSchemeRefresh = true;
          return;
        }
        setupCanvas();
        const paintSeqBeforeResume = canvasPaintSeq;
        if (!s.animating && !s.dragging && s.pendingSyncMode) {
          flushPendingSync();
        }
        if (s.pendingSchemeRefresh && s.mode === 'auto') {
          runSchemePaletteSync();
        } else {
          s.pendingSchemeRefresh = false;
          refreshHostPalette(true);
        }
        const pal = applySwitchAtProgress(s.progress);
        if (canvasPaintSeq === paintSeqBeforeResume) {
          renderParticlesIfVisible(s.progress, now(), pal.dot);
        }
        kick();
      };

      const runSceneTransition = (mode) => {
        let result = null;
        try { result = opts.onSelect?.(mode); } catch { }
        if (result && typeof result.then === 'function') {
          result.then(
            () => {
              if (isHiddenOrSuspended()) s.pendingSchemeRefresh = true;
              else refreshHostPalette(true);
            },
            () => {
              if (isHiddenOrSuspended()) s.pendingSchemeRefresh = true;
              else refreshHostPalette(true);
            }
          );
        }
        return result;
      };

      const choose = (mode) => {
        if (s.disposed || !ORDER.includes(mode)) return;
        s.pendingSyncMode = null;
        s.pendingSyncEffective = null;
        const prevEff = s.lastEffective;
        const autoHint = mode === 'auto' ? systemEffective() : null;
        reflectStatic(mode, autoHint);
        const isReduced = syncReducedMotionAttr();
        try {
          const precomputed = computeCurrentStops(autoHint || s.lastEffective);
          s.stops = precomputed.stops;
          s.lastTokenSig = precomputed.tokenSig;
          s.lastEffective = precomputed.eff;
        } catch { }
        if (isReduced || isLiteModeActive()) {
          stopThumbAnimation(STOPS[mode]);
          if (s.rafId) { try { win.cancelAnimationFrame?.(s.rafId); } catch { } s.rafId = 0; }
          setSwitchingState(false);
          s.animating = false;
          s.progress = STOPS[mode];
          s.paletteBucket = -1;
          const pal = applySwitchAtProgress(s.progress, { force: true });
          renderParticlesIfVisible(s.progress, now(), pal.dot);
          runSceneTransition(mode);
          return;
        }
        clearCssGlideState();
        s.from = clamp(s.thumbAnim ? readThumbProgress() : s.progress, 0, 1);
        s.progress = s.from;
        s.to = STOPS[mode];
        if (Math.abs(s.to - s.from) < 0.001 && !s.thumbAnim) {
          setSwitchingState(false);
          s.animating = false;
          s.progress = s.to;
          s.paletteBucket = -1;
          const pal = applySwitchAtProgress(s.progress, { force: true });
          renderParticlesIfVisible(s.progress, now(), pal.dot);
          runSceneTransition(mode);
          return;
        }
        s.startAt = now();
        s.animating = true;
        s.applied = true;
        s.pending = null;
        s.glowVelocity = s.to > s.from ? 2.8 : -2.8;
        setSwitchingState(true);
        s.paletteBucket = -1;
        const waapiStarted = startThumbAnimation(s.from, s.to, DURATION_MS);
        if (!waapiStarted) {
          applySwitchAtProgress(s.to, { force: true });
        } else {
          applyPaletteAt(s.from, true);
        }
        runSceneTransition(mode);
        kick();
        if (mode === 'auto' && s.lastEffective !== prevEff) {
          schedulePaletteRefresh(140, s.lastEffective);
        }
      };
      const nearestMode = (p) => (p < 0.25 ? 'dark' : (p > 0.75 ? 'light' : 'auto'));

      const addDomListener = (target, type, handler, options) => {
        if (!target || typeof target.addEventListener !== 'function') return;
        target.addEventListener(type, handler, options);
        s.domCleanupFns.push(() => {
          try { target.removeEventListener?.(type, handler, options); } catch { }
        });
      };

      const resolveHitStopKey = (e) => {
        const directStop = e?.target?.closest?.('[data-stop]')?.getAttribute?.('data-stop');
        if (directStop && ORDER.includes(directStop)) return directStop;
        const r = track.getBoundingClientRect?.();
        if (r && r.width > 0 && Number.isFinite(e?.clientX)) {
          const ratio = clamp((e.clientX - r.left) / r.width, 0, 1);
          return ratio < 1 / 3 ? 'dark' : (ratio > 2 / 3 ? 'light' : 'auto');
        }
        return null;
      };

      const onTrackPointerDown = (e) => {
        if (s.disposed) return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        anchor.removeAttribute?.('data-css-glide');
        if (s.thumbAnim) {
          const visual = readThumbProgress();
          stopThumbAnimation(visual);
          s.progress = visual;
          s.animating = false;
        }
        s.dragging = true;
        s.hasDragged = false;
        s.dragX = e.clientX;
        s.dragP = s.progress;
        s.activePointerId = e.pointerId ?? null;
        s.activePointerType = e.pointerType || '';
        setPressedStop(resolveHitStopKey(e));
        wrap.classList.add('is-dragging');
        try { track.setPointerCapture(e.pointerId); } catch { }
        kick();
      };
      const onTrackPointerMove = (e) => {
        if (s.disposed || !s.dragging) return;
        const ptrType = e.pointerType || s.activePointerType || '';
        if (e.isTrusted !== false && ptrType !== 'touch' && typeof e.buttons === 'number' && e.buttons === 0) {
          cancelDrag(e);
          return;
        }
        const dx = (e.clientX - s.dragX) / ZOOM;
        if (Math.abs(dx) > 4 / ZOOM * 0.5) {
          s.hasDragged = true;
          setPressedStop(null);
        }
        if (s.hasDragged) {
          const prev = s.progress;
          s.progress = clamp(s.dragP + dx / TRAVEL_PX, 0, 1);
          s.glowAngle = (s.glowAngle + (s.progress - prev) * 180) % 360;
          kick();
        }
      };
      const snapBackCurrentMode = () => {
        if (s.disposed) return;
        const mode = s.mode;
        reflectStatic(mode, s.lastEffective);
        syncReducedMotionAttr();
        if (reducedMotion() || isLiteModeActive()) {
          stopThumbAnimation(STOPS[mode]);
          if (s.rafId) { try { win.cancelAnimationFrame?.(s.rafId); } catch { } s.rafId = 0; }
          setSwitchingState(false);
          s.animating = false;
          s.progress = STOPS[mode];
          s.paletteBucket = -1;
          const pal = applySwitchAtProgress(s.progress, { force: true });
          renderParticlesIfVisible(s.progress, now(), pal.dot);
          flushPendingSync();
          return;
        }
        clearCssGlideState();
        s.from = clamp(readThumbProgress(), 0, 1);
        s.progress = s.from;
        s.to = STOPS[mode];
        if (Math.abs(s.to - s.from) < 0.001 && !s.thumbAnim) {
          setSwitchingState(false);
          s.animating = false;
          s.progress = s.to;
          flushPendingSync();
          return;
        }
        s.startAt = now();
        s.animating = true;
        s.applied = true;
        s.pending = null;
        s.glowVelocity = s.to > s.from ? 2.0 : -2.0;
        setSwitchingState(true);
        s.paletteBucket = -1;
        applyPaletteAt(s.progress, true);
        startThumbAnimation(s.from, s.to, DURATION_MS);
        kick();
      };

      const endDrag = (e) => {
        setPressedStop(null);
        if (s.disposed || !s.dragging) return;
        s.dragging = false;
        s.activePointerId = null;
        s.activePointerType = '';
        s.pointerHandledAt = now();
        wrap.classList.remove('is-dragging');
        try { if (track.hasPointerCapture(e.pointerId)) track.releasePointerCapture(e.pointerId); } catch { }
        if (s.hasDragged) {
          const next = nearestMode(s.progress);
          if (next === s.mode) {
            try { opts.onDragCancel?.(); } catch { }
            snapBackCurrentMode();
            return;
          }
          choose(next);
          return;
        }
        const r = track.getBoundingClientRect();
        const ratio = r.width > 0 ? clamp((e.clientX - r.left) / r.width, 0, 1) : 0.5;
        choose(ratio < 1 / 3 ? 'dark' : (ratio > 2 / 3 ? 'light' : 'auto'));
      };
      const cancelDrag = (e) => {
        setPressedStop(null);
        if (s.disposed || !s.dragging) return;
        const pid = (e && e.pointerId != null) ? e.pointerId : s.activePointerId;
        s.dragging = false;
        s.hasDragged = false;
        s.activePointerId = null;
        s.activePointerType = '';
        wrap.classList.remove('is-dragging');
        try { if (pid != null && track.hasPointerCapture?.(pid)) track.releasePointerCapture(pid); } catch { }
        try { opts.onDragCancel?.(); } catch { }
        snapBackCurrentMode();
      };
      const handleKeyDown = (e, sourceStopKey = null) => {
        if (s.disposed || !e || e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape' && s.dragging) {
          e.preventDefault?.();
          setPressedStop(null);
          s.dragging = false;
          s.hasDragged = false;
          s.activePointerId = null;
          s.activePointerType = '';
          wrap.classList.remove('is-dragging');
          try { opts.onDragCancel?.(); } catch { }
          snapBackCurrentMode();
          focusOption(s.mode);
          return;
        }
        const baseMode = sourceStopKey && ORDER.includes(sourceStopKey) ? sourceStopKey : s.mode;
        const idx = Math.max(0, ORDER.indexOf(baseMode));
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault?.();
          const nextMode = ORDER[(idx - 1 + ORDER.length) % ORDER.length];
          choose(nextMode);
          focusOption(nextMode);
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault?.();
          const nextMode = ORDER[(idx + 1) % ORDER.length];
          choose(nextMode);
          focusOption(nextMode);
        } else if (e.key === 'Home') {
          e.preventDefault?.();
          const firstMode = ORDER[0];
          choose(firstMode);
          focusOption(firstMode);
        } else if (e.key === 'End') {
          e.preventDefault?.();
          const lastMode = ORDER[ORDER.length - 1];
          choose(lastMode);
          focusOption(lastMode);
        } else if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault?.();
          const nextMode = sourceStopKey && sourceStopKey !== s.mode ? sourceStopKey : ORDER[(idx + 1) % ORDER.length];
          choose(nextMode);
          focusOption(nextMode);
        }
      };

      addDomListener(track, 'pointerdown', onTrackPointerDown);
      addDomListener(track, 'pointermove', onTrackPointerMove);
      addDomListener(track, 'pointerup', endDrag);
      addDomListener(track, 'pointercancel', cancelDrag);
      addDomListener(track, 'lostpointercapture', cancelDrag);
      addDomListener(track, 'keydown', (e) => handleKeyDown(e, null));
      for (const stopKey of ORDER) {
        const hintBtn = stopHintNodes[stopKey];
        addDomListener(hintBtn, 'keydown', (e) => {
          if (!e || e.isComposing || e.keyCode === 229) return;
          e.stopPropagation?.();
          handleKeyDown(e, stopKey);
        });
        addDomListener(hintBtn, 'click', (e) => {
          if (s.disposed) return;
          if (now() - s.pointerHandledAt <= 48) return;
          e?.preventDefault?.();
          e?.stopPropagation?.();
          choose(stopKey);
          focusOption(stopKey);
        });
      }

      const initial = opts.getMode?.() || 'auto';
      reflectStatic(initial);
      syncReducedMotionAttr();
      syncThinkingActiveAttr();
      syncLiteModeAttr();
      s.progress = STOPS[initial] ?? 0.5;
      try { s.stops = computeCurrentStops().stops; } catch { }
      const bootPal = applySwitchAtProgress(s.progress, { force: true });
      if (isHiddenOrSuspended()) {
        shrinkCanvasBuffer();
      } else {
        renderParticlesIfVisible(s.progress, now(), bootPal.dot);
      }

      const THEME_OBSERVE_ATTRS = ['class', 'style', 'data-theme', 'data-agy-theme', 'data-color-scheme', 'data-mode'];
      const BODY_OBSERVE_ATTRS = [...THEME_OBSERVE_ATTRS, LITE_MODE_ATTR];
      const DOC_ROOT_OBSERVE_ATTRS = [...THEME_OBSERVE_ATTRS, 'data-ag-thinking-active', LITE_MODE_ATTR];
      const stripInternalHostClasses = (cls) => String(cls || '')
        .split(/\s+/)
        .filter(c => c && !c.startsWith('ag-dynbg-') && c !== 'ag-page-hidden' && c !== 'agp-b-dragging' && c !== 'ag-mp-native-probing')
        .join(' ');
      const stripInternalInlineStyle = (txt) => String(txt || '')
        .split(';')
        .map(seg => seg.trim())
        .filter(seg => seg && !seg.startsWith('--ag-') && !seg.startsWith('--acv-'))
        .join(';');
      const readNodeThemeSig = (el) => {
        if (!el) return '';
        return [
          stripInternalHostClasses(el.className),
          el.getAttribute?.('data-theme') || '',
          el.getAttribute?.('data-agy-theme') || '',
          el.getAttribute?.('data-color-scheme') || '',
          el.getAttribute?.('data-mode') || '',
          stripInternalInlineStyle(el.getAttribute?.('style') || el.style?.cssText || '')
        ].join('|');
      };
      const observeAncestors = () => {
        if (s.disposed) return;
        try {
          s.ancestorObserver?.disconnect?.();
          s.ancestorObserver = null;
          if (!hostEl.parentElement || typeof win.MutationObserver !== 'function') return;
          const observedAncestors = [];
          let cur = hostEl.parentElement;
          let depth = 0;
          while (cur && cur !== doc.body && cur !== doc.documentElement && depth < 6) {
            observedAncestors.push(cur);
            cur = cur.parentElement;
            depth += 1;
          }
          if (observedAncestors.length === 0) return;
          const readAncSig = () => observedAncestors.map(readNodeThemeSig).join('||');
          let lastAncSig = readAncSig();
          const ancObs = new win.MutationObserver(() => {
            if (s.disposed || isWinHiddenNow()) return;
            const nextAncSig = readAncSig();
            if (nextAncSig === lastAncSig) return;
            lastAncSig = nextAncSig;
            scheduleObserverPaletteRefresh();
          });
          for (const anc of observedAncestors) {
            ancObs.observe(anc, { attributes: true, attributeFilter: THEME_OBSERVE_ATTRS });
          }
          s.ancestorObserver = ancObs;
        } catch { }
      };

      try {
        if (typeof win.MutationObserver === 'function') {
          const readHostObsSig = () => `${readNodeThemeSig(doc.documentElement)}||${readNodeThemeSig(doc.body)}`;
          let lastHostObsSig = readHostObsSig();
          s.hostObserver = new win.MutationObserver((records) => {
            if (s.disposed) return;
            syncThinkingActiveAttr();
            syncLiteModeAttr();
            if (isWinHiddenNow()) return;
            if (Array.isArray(records) && records.length > 0) {
              const nextSig = readHostObsSig();
              if (nextSig === lastHostObsSig) return;
              lastHostObsSig = nextSig;
            }
            scheduleObserverPaletteRefresh();
          });
          if (doc.body) s.hostObserver.observe(doc.body, { attributes: true, attributeFilter: BODY_OBSERVE_ATTRS });
          if (doc.documentElement) s.hostObserver.observe(doc.documentElement, { attributes: true, attributeFilter: DOC_ROOT_OBSERVE_ATTRS });
        }
        const mediaCleanups = [];
        if (typeof win.matchMedia === 'function') {
          const mql = win.matchMedia('(prefers-color-scheme: light)');
          const onScheme = () => {
            runSchemePaletteSync();
          };
          if (typeof mql?.addEventListener === 'function') {
            mql.addEventListener('change', onScheme);
            mediaCleanups.push(() => { try { mql.removeEventListener('change', onScheme); } catch { } });
          } else if (typeof mql?.addListener === 'function') {
            mql.addListener(onScheme);
            mediaCleanups.push(() => { try { mql.removeListener(onScheme); } catch { } });
          }
          const rmql = win.matchMedia('(prefers-reduced-motion: reduce)');
          const onReduced = () => {
            if (s.disposed) return;
            const red = syncReducedMotionAttr();
            if (red && s.animating) {
              stopThumbAnimation(s.to);
              if (s.rafId) { try { win.cancelAnimationFrame?.(s.rafId); } catch { } s.rafId = 0; }
              s.animating = false;
              s.progress = s.to;
              setSwitchingState(false);
              const pal = applySwitchAtProgress(s.progress, { force: true });
              renderParticlesIfVisible(s.progress, now(), pal.dot);
              flushPendingSync();
              return;
            }
            schedulePaletteRefresh(60);
            kick();
          };
          if (typeof rmql?.addEventListener === 'function') {
            rmql.addEventListener('change', onReduced);
            mediaCleanups.push(() => { try { rmql.removeEventListener('change', onReduced); } catch { } });
          } else if (typeof rmql?.addListener === 'function') {
            rmql.addListener(onReduced);
            mediaCleanups.push(() => { try { rmql.removeListener(onReduced); } catch { } });
          }
          let dprMql = null;
          const syncCanvasForDpr = () => {
            if (s.disposed || isHiddenOrSuspended()) return;
            if (setupCanvas() && ctx) {
              const pal = paletteAt(s.stops, s.progress);
              renderParticles(ctx, s.progress, now(), pal.dot, { liteMode: isLiteModeActive() });
            }
          };
          const onDprMediaChange = () => {
            if (s.disposed) return;
            syncCanvasForDpr();
            watchDprMedia();
          };
          const watchDprMedia = () => {
            if (dprMql) {
              try { dprMql.removeEventListener?.('change', onDprMediaChange); } catch { }
              try { dprMql.removeListener?.(onDprMediaChange); } catch { }
              dprMql = null;
            }
            if (s.disposed || typeof win.matchMedia !== 'function') return;
            const curDpr = Number(win.devicePixelRatio) || 1;
            try {
              const mq = win.matchMedia(`(resolution: ${curDpr}dppx)`);
              if (mq && (typeof mq.addEventListener === 'function' || typeof mq.addListener === 'function')) {
                dprMql = mq;
                if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onDprMediaChange);
                else mq.addListener(onDprMediaChange);
              }
            } catch { }
          };
          watchDprMedia();
          mediaCleanups.push(() => {
            if (dprMql) {
              try { dprMql.removeEventListener?.('change', onDprMediaChange); } catch { }
              try { dprMql.removeListener?.(onDprMediaChange); } catch { }
              dprMql = null;
            }
          });
        }
        const syncDocHidden = () => {
          if (s.disposed) return;
          try {
            const hiddenNow = isWinHiddenNow();
            const nextVal = hiddenNow ? 'true' : 'false';
            if (hostEl.getAttribute?.('data-page-hidden') !== nextVal) {
              hostEl.setAttribute('data-page-hidden', nextVal);
            }
            if (hiddenNow) {
              if (s.schemeSyncTimers.length > 0 || s.paletteRafId || s.paletteTimer) {
                s.pendingSchemeRefresh = true;
              }
              clearSchemeSyncTimers();
              if (s.paletteRafId) { try { win.cancelAnimationFrame?.(s.paletteRafId); } catch { } s.paletteRafId = 0; }
              if (s.paletteTimer) { try { win.clearTimeout?.(s.paletteTimer); } catch { } s.paletteTimer = 0; }
              clearCssGlideState();
              shrinkCanvasBuffer();
            } else if (!s.suspended) {
              syncThinkingActiveAttr();
              syncLiteModeAttr();
              const canvasRestored = setupCanvas();
              const paintSeqBeforeWake = canvasPaintSeq;
              if (s.pendingSchemeRefresh) {
                s.pendingSchemeRefresh = false;
                if (s.mode === 'auto') {
                  runSchemePaletteSync();
                } else {
                  refreshHostPalette(true);
                }
              }
              if (canvasRestored && canvasPaintSeq === paintSeqBeforeWake) {
                const pal = paletteAt(s.stops, s.progress);
                renderParticlesIfVisible(s.progress, now(), pal.dot);
              }
            }
          } catch { }
        };
        const onResizeSync = () => {
          if (s.disposed) return;
          syncDocHidden();
          if (isHiddenOrSuspended()) return;
          if (setupCanvas() && ctx) {
            const pal = paletteAt(s.stops, s.progress);
            renderParticles(ctx, s.progress, now(), pal.dot, { liteMode: isLiteModeActive() });
          }
        };
        const onBlurCheckHidden = () => {
          if (s.disposed) return;
          if (s.dragging) cancelDrag();
          syncDocHidden();
          if (s.blurHiddenTimer) {
            try { win.clearTimeout(s.blurHiddenTimer); } catch { }
            s.blurHiddenTimer = 0;
          }
          try {
            s.blurHiddenTimer = win.setTimeout(() => {
              s.blurHiddenTimer = 0;
              syncDocHidden();
            }, 80);
          } catch { }
        };
        const onLiteModeEvent = (ev) => {
          syncLiteModeAttr(ev);
        };
        syncDocHidden();
        addDomListener(doc, 'visibilitychange', syncDocHidden);
        addDomListener(win, 'resize', onResizeSync);
        addDomListener(win, 'focus', syncDocHidden);
        addDomListener(win, 'blur', onBlurCheckHidden);
        for (let i = 0; i < LITE_MODE_EVENT_NAMES.length; i += 1) {
          addDomListener(win, LITE_MODE_EVENT_NAMES[i], onLiteModeEvent);
          addDomListener(doc, LITE_MODE_EVENT_NAMES[i], onLiteModeEvent);
        }
        s.mediaCleanup = () => {
          for (const fn of mediaCleanups) {
            try { fn(); } catch { }
          }
          mediaCleanups.length = 0;
        };
      } catch { }
      if (typeof win.setTimeout === 'function') {
        s.bootTimer = win.setTimeout(() => {
          s.bootTimer = 0;
          if (s.disposed) return;
          observeAncestors();
          if (isHiddenOrSuspended()) {
            s.pendingSchemeRefresh = true;
          } else {
            refreshHostPalette(true);
          }
        }, 0);
      }

      const setSyncing = (active, targetEff = null) => {
        if (s.disposed) return;
        const next = Boolean(active);
        if (s.syncing === next && !targetEff) return;
        s.syncing = next;
        if (next) {
          hostEl.setAttribute('data-syncing', 'true');
          track.setAttribute('aria-busy', 'true');
          if (targetEff === 'light' || targetEff === 'dark') {
            hostEl.setAttribute('data-sync-target', targetEff);
          }
        } else {
          hostEl.removeAttribute('data-syncing');
          hostEl.removeAttribute('data-sync-target');
          track.removeAttribute('aria-busy');
        }
      };

      const disposeSwitch = () => {
        if (s.disposed) return;
        s.disposed = true;
        s.syncing = false;
        hostEl.removeAttribute?.('data-syncing');
        hostEl.removeAttribute?.('data-sync-target');
        hostEl.removeAttribute?.('data-thinking-active');
        hostEl.removeAttribute?.(LITE_MODE_ATTR);
        s.liteMode = false;
        s.liteModeEventState = null;
        s.activePointerType = '';
        track.removeAttribute?.('aria-busy');
        shrinkCanvasBuffer();
        s.animating = false;
        s.dragging = false;
        setSwitchingState(false);
        clearCssGlideState();
        setPressedStop(null);
        if (s.activePointerId != null) {
          try { if (track.hasPointerCapture?.(s.activePointerId)) track.releasePointerCapture(s.activePointerId); } catch { }
          s.activePointerId = null;
        }
        try { s.rafId && win.cancelAnimationFrame?.(s.rafId); } catch { }
        s.rafId = 0;
        try { s.paletteRafId && win.cancelAnimationFrame?.(s.paletteRafId); } catch { }
        s.paletteRafId = 0;
        try { stopThumbAnimation(); } catch { }
        try { s.bootTimer && win.clearTimeout?.(s.bootTimer); } catch { }
        s.bootTimer = 0;
        try { s.blurHiddenTimer && win.clearTimeout?.(s.blurHiddenTimer); } catch { }
        s.blurHiddenTimer = 0;
        try { s.paletteTimer && win.clearTimeout?.(s.paletteTimer); } catch { }
        s.paletteTimer = 0;
        try { clearSchemeSyncTimers(); } catch { }
        try { s.hostObserver?.disconnect?.(); } catch { }
        s.hostObserver = null;
        try { s.ancestorObserver?.disconnect?.(); } catch { }
        s.ancestorObserver = null;
        try { s.selfTransitionObserver?.disconnect?.(); } catch { }
        s.selfTransitionObserver = null;
        s.pendingSyncMode = null;
        s.pendingSyncEffective = null;
        s.pendingSchemeRefresh = false;
        try { s.mediaCleanup?.(); } catch { }
        s.mediaCleanup = null;
        for (const fn of s.domCleanupFns) {
          try { fn(); } catch { }
        }
        s.domCleanupFns.length = 0;
        try { hostEl.remove?.(); } catch { }
        try {
          if (doc?.__agTriColorProbe && !doc.querySelector?.('[data-ag-theme-tri-switch]')) {
            doc.__agTriColorProbe.remove?.();
            delete doc.__agTriColorProbe;
          }
        } catch { }
      };

      return {
        host: hostEl,
        sync(mode, effective = null) {
          if (s.disposed || !ORDER.includes(mode)) return;
          const nextEff = effectiveOf(mode, effective);
          const extTransitioning = hostEl.getAttribute('data-transitioning') === 'true';
          if (s.dragging || s.animating || extTransitioning) {
            if (extTransitioning && !s.animating) {
              ensureSelfTransitionObserver();
            }
            if (mode === s.mode) {
              s.pendingSyncMode = null;
              s.pendingSyncEffective = null;
              if (!s.dragging && nextEff !== s.lastEffective) {
                if (isHiddenOrSuspended()) {
                  s.lastEffective = nextEff;
                  if (hostEl.getAttribute('data-effective') !== nextEff) hostEl.setAttribute('data-effective', nextEff);
                  s.pendingSchemeRefresh = true;
                } else {
                  refreshHostPalette(true, nextEff);
                }
              }
            } else {
              s.pendingSyncMode = mode;
              s.pendingSyncEffective = effective;
            }
            return;
          }
          s.pendingSyncMode = null;
          s.pendingSyncEffective = null;
          applyResolvedSync(mode, effective);
        },
        refreshPalette: refreshHostPalette,
        setSyncing,
        choose,
        focusOption,
        suspend,
        resume,
        isBusy: () => s.animating || s.dragging,
        isSyncing: () => Boolean(s.syncing),
        isSuspended: () => Boolean(s.suspended),
        getState: () => ({ mode: s.mode, effective: s.lastEffective || effectiveOf(s.mode), progress: Number(s.progress.toFixed(4)), animating: Boolean(s.animating), syncing: Boolean(s.syncing), dragging: Boolean(s.dragging), suspended: Boolean(s.suspended), thumbAnimating: Boolean(s.thumbAnim), pendingSyncMode: s.pendingSyncMode, pendingSchemeRefresh: Boolean(s.pendingSchemeRefresh), liteMode: Boolean(s.liteMode), disposed: Boolean(s.disposed) }),
        dispose: disposeSwitch,
        destroy: disposeSwitch
      };
    }

    return {
      mount,
      generateMoonPoints,
      generateSunPoints,
      generateMonitorPoints,
      renderParticles,
      parseColor,
      readHostTokens,
      paletteAt,
      buildStops,
      buildWashHoleMask,
      resolveWashBackgroundForTarget,
      WASH_HOLE_FEATHER_PX,
      LITE_MODE_ATTR,
      TRACK_W,
      TRACK_H,
      THUMB_W,
      THUMB_H,
      TRAVEL_PX,
      CANVAS_CSS,
      DURATION_MS,
      ZOOM,
      STOPS,
      ORDER,
      getPerfStats: () => ({ ...perfStats }),
      resetPerfStats: () => { perfStats.domProbeCount = 0; perfStats.cacheHits = 0; perfStats.pureJsHits = 0; }
    };
  })();
  if (typeof window !== 'undefined') window.AGThemeTriSwitch = AGThemeTriSwitch;
