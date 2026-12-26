'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const HEATMAP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'heatmap.js'), 'utf8');
const fxMod = require(path.join(ROOT, 'src', 'renderer', 'typing-prediction-fx.js'));
const stepTranslator = require(path.join(ROOT, 'lib', 'meter-step-translator.js'));
const workStepsMod = require(path.join(ROOT, 'src', 'renderer', 'work-steps-translator.js'));

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scanOrdinaryCommentsLexical(src, opts = {}) {
  const allowDirectives = opts.allowDirectives !== false;
  const SLASH = 47;
  const STAR = 42;
  const BACKSLASH = 92;
  const NEWLINE = 10;
  const SQUOTE = 39;
  const DQUOTE = 34;
  const BACKTICK = 96;
  const DOLLAR = 36;
  const LBRACE = 123;
  const RBRACE = 125;

  const htmlOpen = String.fromCharCode(60, 33, 45, 45);
  const htmlClose = String.fromCharCode(45, 45, 62);
  const blockOpen = String.fromCharCode(47, 42);
  const blockClose = String.fromCharCode(42, 47);

  const isAllowedDirective = (txt) => {
    if (!allowDirectives) return false;
    return /@(?:ag-ide-exclude-(?:start|end)|INSERT_[A-Z0-9_]+)/i.test(txt);
  };

  const hits = [];
  let i = 0;
  let line = 1;
  const len = src.length;
  let prevTokenType = 'start';
  let prevWord = '';
  const templateBraceStack = [];
  const regexPrefixWords = new Set([
    'return', 'throw', 'case', 'delete', 'void', 'typeof',
    'instanceof', 'in', 'of', 'new', 'yield', 'await', 'else', 'do'
  ]);
  const canStartRegex = () => (
    prevTokenType === 'start'
    || prevTokenType === 'punct'
    || (prevTokenType === 'word' && regexPrefixWords.has(prevWord))
  );

  const scanTemplateChunk = (chunk, startLine) => {
    let pos = 0;
    while (pos < chunk.length) {
      const hIdx = chunk.indexOf(htmlOpen, pos);
      if (hIdx === -1) break;
      const hEnd = chunk.indexOf(htmlClose, hIdx + 4);
      const raw = hEnd >= 0 ? chunk.slice(hIdx, hEnd + 3) : chunk.slice(hIdx, hIdx + 48);
      if (!isAllowedDirective(raw)) {
        const nlCount = (chunk.slice(0, hIdx).match(/\n/g) || []).length;
        hits.push({ line: startLine + nlCount, kind: 'template_html', text: raw.slice(0, 80) });
      }
      pos = hEnd >= 0 ? hEnd + 3 : chunk.length;
    }
    pos = 0;
    while (pos < chunk.length) {
      const cIdx = chunk.indexOf(blockOpen, pos);
      if (cIdx === -1) break;
      const cEnd = chunk.indexOf(blockClose, cIdx + 2);
      const raw = cEnd >= 0 ? chunk.slice(cIdx, cEnd + 2) : chunk.slice(cIdx, cIdx + 48);
      if (!isAllowedDirective(raw)) {
        const nlCount = (chunk.slice(0, cIdx).match(/\n/g) || []).length;
        hits.push({ line: startLine + nlCount, kind: 'template_css', text: raw.slice(0, 80) });
      }
      pos = cEnd >= 0 ? cEnd + 2 : chunk.length;
    }
  };

  const readTemplateSegment = () => {
    const chunkStart = i;
    const chunkStartLine = line;
    while (i < len) {
      const code = src.charCodeAt(i);
      if (code === BACKSLASH) {
        if (i + 1 < len && src.charCodeAt(i + 1) === NEWLINE) line += 1;
        i += 2;
        continue;
      }
      if (code === NEWLINE) {
        line += 1;
        i += 1;
        continue;
      }
      if (code === BACKTICK) {
        scanTemplateChunk(src.slice(chunkStart, i), chunkStartLine);
        i += 1;
        prevTokenType = 'value';
        prevWord = '';
        return;
      }
      if (code === DOLLAR && i + 1 < len && src.charCodeAt(i + 1) === LBRACE) {
        scanTemplateChunk(src.slice(chunkStart, i), chunkStartLine);
        i += 2;
        templateBraceStack.push(0);
        prevTokenType = 'punct';
        prevWord = '';
        return;
      }
      i += 1;
    }
  };

  while (i < len) {
    const c = src.charCodeAt(i);
    if (c === NEWLINE) { line += 1; i += 1; continue; }
    if (c === 32 || c === 9 || c === 13) { i += 1; continue; }
    if (c === SQUOTE || c === DQUOTE) {
      const q = c;
      i += 1;
      while (i < len) {
        const sc = src.charCodeAt(i);
        if (sc === BACKSLASH) {
          if (i + 1 < len && src.charCodeAt(i + 1) === NEWLINE) line += 1;
          i += 2;
          continue;
        }
        if (sc === NEWLINE) line += 1;
        i += 1;
        if (sc === q) break;
      }
      prevTokenType = 'value';
      prevWord = '';
      continue;
    }
    if (c === BACKTICK) {
      i += 1;
      readTemplateSegment();
      continue;
    }
    if (c === LBRACE) {
      if (templateBraceStack.length > 0) templateBraceStack[templateBraceStack.length - 1] += 1;
      i += 1;
      prevTokenType = 'punct';
      prevWord = '';
      continue;
    }
    if (c === RBRACE) {
      if (templateBraceStack.length > 0 && templateBraceStack[templateBraceStack.length - 1] === 0) {
        templateBraceStack.pop();
        i += 1;
        readTemplateSegment();
        continue;
      }
      if (templateBraceStack.length > 0) templateBraceStack[templateBraceStack.length - 1] -= 1;
      i += 1;
      prevTokenType = 'punct';
      prevWord = '';
      continue;
    }
    if (c === SLASH && i + 1 < len && src.charCodeAt(i + 1) === SLASH) {
      const start = i;
      i += 2;
      while (i < len && src.charCodeAt(i) !== NEWLINE) i += 1;
      const raw = src.slice(start, i);
      if (!isAllowedDirective(raw)) {
        hits.push({ line, kind: 'line', text: raw.slice(0, 80) });
      }
      continue;
    }
    if (c === SLASH && i + 1 < len && src.charCodeAt(i + 1) === STAR) {
      const start = i;
      const startLine = line;
      i += 2;
      while (i < len) {
        if (src.charCodeAt(i) === NEWLINE) line += 1;
        if (src.charCodeAt(i) === STAR && i + 1 < len && src.charCodeAt(i + 1) === SLASH) {
          i += 2;
          break;
        }
        i += 1;
      }
      const raw = src.slice(start, i);
      if (!isAllowedDirective(raw)) {
        hits.push({ line: startLine, kind: 'block', text: raw.slice(0, 80) });
      }
      continue;
    }
    if (c === SLASH && canStartRegex()) {
      i += 1;
      let inClass = false;
      while (i < len) {
        const rc = src.charCodeAt(i);
        if (rc === BACKSLASH) {
          i += 2;
          continue;
        }
        if (rc === 91) {
          inClass = true;
          i += 1;
          continue;
        }
        if (rc === 93) {
          inClass = false;
          i += 1;
          continue;
        }
        if (rc === SLASH && !inClass) {
          i += 1;
          while (i < len && /[a-z]/i.test(src[i])) i += 1;
          break;
        }
        if (rc === NEWLINE) {
          line += 1;
          i += 1;
          break;
        }
        i += 1;
      }
      prevTokenType = 'value';
      prevWord = '';
      continue;
    }
    if (/[A-Za-z0-9_$]/.test(src[i])) {
      const start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/.test(src[i])) i += 1;
      prevWord = src.slice(start, i);
      prevTokenType = 'word';
      continue;
    }
    prevTokenType = (c === 41 || c === 93) ? 'value' : 'punct';
    prevWord = '';
    i += 1;
  }

  return hits;
}

function createHeatmapParitySandbox(initialDailyMap = {}) {
  const byId = new Map();
  class MiniEl {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = String(tag || 'div').toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attrs = new Map();
      this.listeners = new Map();
      this.addListenerCount = 0;
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; }
      };
      this.className = '';
      this.textContent = '';
      this.innerHTML = '';
      this.hidden = false;
      this.offsetWidth = 180;
      this.offsetHeight = 60;
      this._rect = { left: 20, top: 30, width: 700, height: 120 };
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) {
      const s = String(v || '');
      this.attrs.set('id', s);
      if (s) byId.set(s, this);
    }
    get parentElement() { return this.parentNode; }
    get childElementCount() { return this.children.length; }
    get isConnected() { return true; }
    getRootNode() { return doc; }
    setAttribute(k, v) {
      this.attrs.set(String(k), String(v));
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; }
    removeAttribute(k) { this.attrs.delete(String(k)); }
    appendChild(ch) {
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    replaceChildren(...nodes) {
      for (const prev of this.children) prev.parentNode = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    addEventListener(type, fn) {
      this.addListenerCount += 1;
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatchBubbling(type, extra = {}) {
      const ev = { type, target: this, ...extra };
      let cur = this;
      while (cur) {
        for (const fn of (cur.listeners.get(type) || []).slice()) fn.call(cur, ev);
        cur = cur.parentNode;
      }
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (sel === '.heat-cell' && String(cur.className || '').split(/\s+/).includes('heat-cell')) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    getBoundingClientRect() { return { ...this._rect }; }
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {}
  };
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    createElement: (tag) => new MiniEl(tag),
    addEventListener() {},
    removeEventListener() {}
  };

  for (const id of ['h-scroll-box', 'h-grid-cols', 'h-months', 'h-monthly-box', 'heat-leg-0', 'heat-leg-1', 'heat-leg-2', 'heat-leg-3', 'heat-leg-4']) {
    const node = doc.createElement('div');
    node.id = id;
  }
  byId.get('h-scroll-box').appendChild(byId.get('h-grid-cols'));
  byId.get('h-scroll-box').appendChild(byId.get('h-months'));

  const heatPop = doc.createElement('div');
  const heatPopDate = doc.createElement('div');
  const heatPopVal = doc.createElement('div');
  const heatPopDet = doc.createElement('div');
  heatPop.appendChild(heatPopDate);
  heatPop.appendChild(heatPopVal);
  heatPop.appendChild(heatPopDet);

  const today = new Date(2026, 11, 26);
  const winStart = new Date(2025, 11, 21);
  const pad2 = (n) => String(n).padStart(2, '0');
  const formatLocalYmd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const addDays = (d, delta) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);

  const sandbox = {
    window: win,
    document: doc,
    currentPanelLanguage: 'en',
    activeHeatView: 'daily',
    activeTokenSource: 'all',
    activeTokenAccountFilter: 'all',
    activeCostModel: 'gemini-3.1-pro',
    activeCostMode: 'hybrid',
    heatPageOffset: 0,
    heatMonthOffset: 0,
    customColors: {},
    state: { csiSelectedDate: null },
    heatPop,
    heatPopDate,
    heatPopVal,
    heatPopDet,
    hidePopover: () => { heatPop.hidden = true; },
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    fmtYi: (v) => String(Math.round(Number(v) || 0)),
    formatUsdMetricDisplay: (v) => `$${Number(v || 0).toFixed(2)}`,
    formatLocalYmd,
    addDays,
    computeTimelineWindow: () => ({
      winStart,
      winEnd: today,
      today,
      totalDays: 371,
      firstStr: '2026-01-01'
    }),
    getEffectiveHeatmapScale: () => ['#1e222a', '#234b3c', '#2b6cb0', '#4c8bf5', '#7fb3ff'],
    getContinuousHeatColor: () => '#4c8bf5',
    getLvl: () => 2,
    resolveEffectiveTheme: () => 'dark',
    getDailyModelCost: () => ({ costUSD: 0 }),
    calculateIntervalCost: () => ({ totalUSD: 0, dailyAverageUSD: 0, activeDays: 0 }),
    updateSummaryBar: () => {},
    syncTokenHistoryFromHost: async () => {},
    ANTIGRAVITY_TOKEN_DATA: {
      dailyMap: initialDailyMap,
      entries: []
    }
  };
  vm.runInNewContext(
    `${HEATMAP_SRC}\nthis.__exports = { computeDailyMapSig, omHmComputeObjMapFastSig, resolveHeatDailyPromptTokens, renderHeatmapGrid };`,
    sandbox,
    { filename: 'heatmap.js' }
  );
  return { sandbox, byId, heatPop, heatPopVal, heatPopDet, exports: sandbox.__exports };
}

function createSplitFxLiteEnv() {
  let now = 2000;
  let rafSeq = 1;
  const rafQueue = new Map();
  const moInstances = [];
  const docListeners = new Map();
  const winListeners = new Map();
  const rectCounter = { count: 0 };

  function matchSingle(el, rawSel) {
    const sel = String(rawSel || '').trim();
    if (!sel) return false;
    let rest = sel;
    const tagM = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
    if (tagM) {
      if (el.tagName !== tagM[0].toUpperCase()) return false;
      rest = rest.slice(tagM[0].length);
    }
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    while ((m = attrRe.exec(rest)) !== null) {
      const actual = el.getAttribute(m[1].trim());
      if (m[2] === undefined) {
        if (actual === null) return false;
      } else if (actual !== m[2]) {
        return false;
      }
    }
    rest = rest.replace(attrRe, '');
    for (const idTok of (rest.match(/#[a-zA-Z0-9_\\.-]+/g) || [])) {
      if (el.id !== idTok.slice(1).replace(/\\/g, '')) return false;
    }
    rest = rest.replace(/#[a-zA-Z0-9_\\.-]+/g, '');
    for (const clsTok of (rest.match(/\.[a-zA-Z0-9_-]+/g) || [])) {
      if (!el.classList.contains(clsTok.slice(1))) return false;
    }
    return true;
  }

  function matchesSel(el, sel) {
    return String(sel || '').split(',').some((p) => matchSingle(el, p));
  }

  function makeText(v, doc) {
    return {
      nodeType: 3,
      nodeValue: String(v ?? ''),
      ownerDocument: doc,
      parentElement: null,
      get textContent() { return this.nodeValue; },
      set textContent(next) { this.nodeValue = String(next ?? ''); }
    };
  }

  function makeEl(tag, doc) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const styleMap = new Map();
    const style = new Proxy({}, {
      get(_t, p) {
        if (p === 'setProperty') return (k, v) => styleMap.set(String(k), String(v));
        if (p === 'getPropertyValue') return (k) => styleMap.get(String(k)) || '';
        if (p === 'removeProperty') return (k) => styleMap.delete(String(k));
        return styleMap.get(String(p)) || '';
      },
      set(_t, p, v) { styleMap.set(String(p), String(v)); return true; }
    });
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: doc,
      parentElement: null,
      childNodes: [],
      hidden: false,
      disabled: false,
      readOnly: false,
      scrollTop: 0,
      scrollLeft: 0,
      width: 0,
      height: 0,
      _rect: { left: 80, top: 400, width: 600, height: 42, right: 680, bottom: 442 },
      _computedStyle: {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        position: 'relative',
        fontSize: '15px',
        lineHeight: '22px',
        paddingLeft: '8px',
        paddingTop: '8px'
      },
      style,
      get children() { return el.childNodes.filter((n) => n.nodeType === 1); },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const next = force === undefined ? !classes.has(c) : Boolean(force);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        }
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      get textContent() { return el.childNodes.map((c) => c.textContent).join(''); },
      set textContent(v) {
        el.childNodes = [];
        const s = String(v ?? '');
        if (s) {
          const tn = makeText(s, doc);
          tn.parentElement = el;
          el.childNodes.push(tn);
        }
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) {
        if (k === 'class') return el.className || null;
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove?.();
        ch.parentElement = el;
        el.childNodes.push(ch);
        return ch;
      },
      remove() {
        if (!el.parentElement) return;
        const idx = el.parentElement.childNodes.indexOf(el);
        if (idx >= 0) el.parentElement.childNodes.splice(idx, 1);
        el.parentElement = null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      getBoundingClientRect() {
        rectCounter.count += 1;
        return { ...el._rect };
      },
      matches(sel) { return matchesSel(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchesSel(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (matchesSel(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const e = ev || { type: '' };
        if (!e.target) e.target = el;
        const set = listeners.get(e.type);
        if (set) for (const fn of Array.from(set)) fn(e);
        return true;
      }
    };
    if (el.tagName === 'CANVAS') {
      const ctx2d = {
        globalCompositeOperation: 'source-over',
        globalAlpha: 1,
        fillStyle: '#000',
        shadowColor: 'transparent',
        shadowBlur: 0,
        filter: 'none',
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        translate() {},
        scale() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        arc() {},
        rect() {},
        roundRect() {},
        fill() {},
        fillRect() {},
        createRadialGradient() { return { addColorStop() {} }; },
        createLinearGradient() { return { addColorStop() {} }; }
      };
      el.getContext = (k) => (k === '2d' ? ctx2d : null);
    }
    return el;
  }

  class MockMO {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
      this._disconnected = false;
      moInstances.push(this);
    }
    observe(target, opts) { this._targets.push({ target, opts }); }
    disconnect() { this._disconnected = true; }
    emit(records) { if (!this._disconnected) this._cb(records, this); }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return makeEl(tag, doc); },
    createTextNode(v) { return makeText(v, doc); },
    createRange() {
      return {
        startContainer: null,
        startOffset: 0,
        endContainer: null,
        endOffset: 0,
        collapsed: true,
        setStart(n, o) { this.startContainer = n; this.startOffset = o; },
        setEnd(n, o) { this.endContainer = n; this.endOffset = o; },
        collapse() { this.collapsed = true; },
        getClientRects() { return []; },
        getBoundingClientRect() { return { left: 96, top: 408, width: 0, height: 20, right: 96, bottom: 428 }; }
      };
    },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev?.type) || [])) fn(ev);
    },
    getSelection() { return { rangeCount: 0, getRangeAt() { return null; } }; }
  };
  doc.documentElement = makeEl('html', doc);
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    devicePixelRatio: 1,
    innerWidth: 1600,
    innerHeight: 900,
    screenX: 100,
    screenY: 80,
    performance: { now: () => now },
    MutationObserver: MockMO,
    getComputedStyle(el) { return el?._computedStyle || { display: 'block', visibility: 'visible', opacity: '1' }; },
    getSelection() { return doc.getSelection(); },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev?.type) || [])) fn(ev);
    }
  };
  doc.defaultView = win;

  const advanceTime = (ms) => { now += ms; };
  const flushRaf = (stepMs = 16) => {
    now += stepMs;
    const batch = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of batch) cb(now);
    return batch.length;
  };
  const createDeepLeaf = (root, depth) => {
    let cur = root;
    const tags = ['div', 'section', 'article', 'pre', 'span'];
    for (let i = 0; i < depth; i += 1) {
      const ch = doc.createElement(tags[i % tags.length]);
      cur.appendChild(ch);
      cur = ch;
    }
    const tn = doc.createTextNode('chunk');
    cur.appendChild(tn);
    return { leafEl: cur, leafText: tn };
  };

  return { doc, win, moInstances, rectCounter, advanceTime, flushRaf, createDeepLeaf };
}

test('W52-3.1 heatmap: 键序无关对称签名完整覆盖 input/output/cacheRead/cacheWrite/steps/calls，零 per-cell 监听下悬停总分严格闭合且稳态 < 1.5ms', () => {
  const mapA = {
    '2026-12-24': { input: 12000, cacheWrite: 48000, cache: 70000, output: 10000, total: 140000, steps: 4, calls: 7 },
    '2026-12-25': { input: 30000, cacheWrite: 90000, cacheRead: 60000, output: 20000, total: 200000, steps: 6, calls: 11 },
    '2026-12-26': { input: 100000, cacheWrite: 60000, freshInputIncludesCacheWrite: true, cache: 50000, output: 15000, total: 165000, steps: 5, calls: 9 }
  };
  const mapB = {
    '2026-12-26': { ...mapA['2026-12-26'] },
    '2026-12-24': { ...mapA['2026-12-24'] },
    '2026-12-25': { ...mapA['2026-12-25'] }
  };

  const env = createHeatmapParitySandbox(mapA);
  const { computeDailyMapSig, omHmComputeObjMapFastSig, resolveHeatDailyPromptTokens, renderHeatmapGrid } = env.exports;

  const sigA = computeDailyMapSig();
  const objSigA = omHmComputeObjMapFastSig(mapA);
  env.sandbox.ANTIGRAVITY_TOKEN_DATA.dailyMap = mapB;
  assert.equal(computeDailyMapSig(), sigA);
  assert.equal(omHmComputeObjMapFastSig(mapB), objSigA);

  const probeMutations = [
    ['input', 12500],
    ['output', 10500],
    ['cache', 70500],
    ['cacheWrite', 48500],
    ['steps', 5],
    ['calls', 8]
  ];
  for (const [field, nextVal] of probeMutations) {
    const prevVal = mapB['2026-12-24'][field];
    mapB['2026-12-24'][field] = nextVal;
    assert.notEqual(computeDailyMapSig(), sigA, `computeDailyMapSig must detect ${field} change`);
    assert.notEqual(omHmComputeObjMapFastSig(mapB), objSigA, `omHmComputeObjMapFastSig must detect ${field} change`);
    mapB['2026-12-24'][field] = prevVal;
    assert.equal(computeDailyMapSig(), sigA);
  }

  mapB['2026-12-25'].cacheRead = 65000;
  assert.notEqual(computeDailyMapSig(), sigA);
  assert.notEqual(omHmComputeObjMapFastSig(mapB), objSigA);
  mapB['2026-12-25'].cacheRead = 60000;

  assert.equal(resolveHeatDailyPromptTokens(mapB['2026-12-24']), 60000);
  assert.equal(resolveHeatDailyPromptTokens(mapB['2026-12-26']), 100000);

  renderHeatmapGrid(true);
  const colsBox = env.byId.get('h-grid-cols');
  const allCells = colsBox.children.flatMap((c) => c.children);
  assert.equal(allCells.reduce((s, c) => s + c.addListenerCount, 0), 0);

  const cell24 = allCells.find((c) => c.getAttribute('data-date') === '2026-12-24');
  assert.ok(cell24);
  cell24.dispatchBubbling('mouseover');
  assert.equal(env.heatPopVal.textContent, '140000 Tokens');
  const m24 = Object.fromEntries(
    Array.from(env.heatPopDet.innerHTML.matchAll(/<span class="pop-det-val">(Prompt|Output|Cache):\s*(\d+)<\/span>/g))
      .map((m) => [m[1], Number(m[2])])
  );
  assert.equal(m24.Prompt, 60000);
  assert.equal(m24.Output, 10000);
  assert.equal(m24.Cache, 70000);
  assert.equal(m24.Prompt + m24.Output + m24.Cache, 140000);

  const cell26 = allCells.find((c) => c.getAttribute('data-date') === '2026-12-26');
  assert.ok(cell26);
  cell26.dispatchBubbling('mouseover');
  assert.equal(env.heatPopVal.textContent, '165000 Tokens');
  const m26 = Object.fromEntries(
    Array.from(env.heatPopDet.innerHTML.matchAll(/<span class="pop-det-val">(Prompt|Output|Cache):\s*(\d+)<\/span>/g))
      .map((m) => [m[1], Number(m[2])])
  );
  assert.equal(m26.Prompt, 100000);
  assert.equal(m26.Output, 15000);
  assert.equal(m26.Cache, 50000);
  assert.equal(m26.Prompt + m26.Output + m26.Cache, 165000);

  const bigEntries = Array.from({ length: 20000 }, (_, i) => ({
    ts: Date.UTC(2026, 11, 26) - (i % 360) * 86400000,
    tokens: 50000 + (i % 500),
    costUSD: 0.01
  }));
  env.sandbox.ANTIGRAVITY_TOKEN_DATA.entries = bigEntries;
  renderHeatmapGrid(true);
  const t0 = performance.now();
  for (let i = 0; i < 20; i += 1) {
    renderHeatmapGrid(false);
  }
  const avgMs = (performance.now() - t0) / 20;
  assert.ok(avgMs < 1.5, `steady renderHeatmapGrid avg ${avgMs.toFixed(3)}ms must be < 1.5ms`);
});

test('W52-3.2 typing-prediction-fx: 双栏 60 层深层流式零重排过滤、动态右栏挂载/卸载自动刷新缓存与轻量模式共存休眠', async () => {
  const env = createSplitFxLiteEnv();
  const splitShell = env.doc.createElement('div');
  splitShell.id = 'w52-split-shell';
  env.doc.body.appendChild(splitShell);

  const leftConv = env.doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  const leftViewport = env.doc.createElement('div');
  leftViewport.setAttribute('data-testid', 'autoscroll-viewport');
  leftConv.appendChild(leftViewport);
  splitShell.appendChild(leftConv);

  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'combobox');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('aria-label', 'Left input');
  const p = env.doc.createElement('p');
  p.appendChild(env.doc.createTextNode(''));
  editor.appendChild(p);
  splitShell.appendChild(editor);

  const rightConv = env.doc.createElement('div');
  rightConv.setAttribute('data-testid', 'conversation-view');
  splitShell.appendChild(rightConv);
  const deep60 = env.createDeepLeaf(rightConv, 60);

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();

  const sess = ctrl.getSessionForTest(editor);
  assert.ok(sess);
  ctrl.setInlinePrediction(editor, { text: '保留左栏预测建议', mode: 'followup', source: 'w52' });
  assert.equal(sess.ghostOverlayEl.hidden, false);

  const mo = env.moInstances.find((m) => m._targets.some((t) => t.target === splitShell));
  assert.ok(mo);

  const rectBefore = env.rectCounter.count;
  mo.emit([
    { type: 'childList', target: deep60.leafEl, addedNodes: [deep60.leafText], removedNodes: [] },
    { type: 'characterData', target: deep60.leafText }
  ]);
  await sleep(60);
  env.flushRaf(16);

  let st = sess.getStateForTest();
  assert.equal(st.cachedChatFlowRootCount, 3);
  assert.equal(st.metrics.chatFlowSkippedMutations, 2);
  assert.equal(st.metrics.siblingLayoutTriggers, 0);
  assert.equal(env.rectCounter.count, rectBefore);
  assert.equal(sess.ghostOverlayEl.hidden, false);

  env.advanceTime(200);
  rightConv.remove();
  const nextRightConv = env.doc.createElement('div');
  nextRightConv.setAttribute('data-testid', 'conversation-view');
  splitShell.appendChild(nextRightConv);
  const deep54 = env.createDeepLeaf(nextRightConv, 54);

  mo.emit([{ type: 'characterData', target: deep54.leafText }]);
  st = sess.getStateForTest();
  assert.equal(st.cachedChatFlowRootCount, 3);
  assert.equal(st.metrics.chatFlowSkippedMutations, 3);
  assert.equal(st.metrics.siblingLayoutTriggers, 0);
  assert.equal(env.rectCounter.count, rectBefore);

  env.doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
  env.win.dispatchEvent({ type: 'ag-lite-mode-change', detail: { enabled: true } });
  assert.equal(ctrl.getMetrics().liteModeSuspended, true);
  assert.equal(ctrl.isGloballyPaused(), true);
  assert.equal(sess.canvasEl, null);
  assert.equal(sess.ghostOverlayEl.hidden, false);

  const framesInLite = ctrl.getMetrics().totalFrames;
  env.flushRaf(16);
  assert.equal(ctrl.getMetrics().totalFrames, framesInLite);

  env.doc.documentElement.removeAttribute('data-ag-lite-mode');
  env.win.dispatchEvent({ type: 'ag-lite-mode-change', detail: { enabled: false } });
  assert.equal(ctrl.getMetrics().liteModeSuspended, false);

  ctrl.dispose();
});

test('W52-3.3 translator: Single-Flight 锚点丢失零串污染、越界硬拒绝、全丢降级救回与深层 WeakMap 禁用容器缓存命中', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w52-translator-'));
  const cacheFile = path.join(tmpDir, 'work-steps-i18n-cache.json');
  stepTranslator.clearWorkStepsTranslationCacheForTest();

  try {
    const fooText = 'Audit foo.js and inspect alpha.ts carefully';
    const barText = 'Audit bar.js and inspect beta.ts carefully';
    const sameFooResPromise = stepTranslator.translateWorkStepsBatchAsync(
      { texts: [fooText], targetLang: 'zh-CN' },
      {
        cacheFilePath: cacheFile,
        diskFlushDebounceMs: 10,
        transportFn: async ({ channel, maskedTexts }) => {
          if (channel !== 'gtx') return { ok: false, error: 'gtx_only' };
          await sleep(20);
          return {
            ok: true,
            translations: maskedTexts.map(() => '仔细审计 ACVTK0X 实现细节')
          };
        }
      }
    );
    const sameFooWaitingPromise = stepTranslator.translateWorkStepsBatchAsync(
      { texts: [fooText], targetLang: 'zh-CN' },
      {
        cacheFilePath: cacheFile,
        diskFlushDebounceMs: 10,
        transportFn: async () => ({ ok: false, error: 'must_coalesce' })
      }
    );
    const barWaitingPromise = stepTranslator.translateWorkStepsBatchAsync(
      { texts: [barText], targetLang: 'zh-CN' },
      {
        cacheFilePath: cacheFile,
        diskFlushDebounceMs: 10,
        transportFn: async () => ({ ok: false, error: 'must_coalesce' })
      }
    );

    const [resFooA, resFooB, resBar] = await Promise.all([
      sameFooResPromise,
      sameFooWaitingPromise,
      barWaitingPromise
    ]);
    assert.equal(resFooA.ok, true);
    assert.equal(resFooA.translations[fooText], '仔细审计 foo.js 实现细节');
    assert.equal(resFooB.ok, true);
    assert.equal(resFooB.translations[fooText], '仔细审计 foo.js 实现细节');
    assert.equal(resBar.ok, false);
    assert.equal(resBar.translations[barText], undefined);
    assert.equal(JSON.stringify(resBar.translations).includes('foo.js'), false);
    assert.equal(stepTranslator.getWorkStepsTranslatorCacheStats().templateSize, 0);

    stepTranslator.clearWorkStepsTranslationCacheForTest();
    const oobRes = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: ['Verify lib/meter-proxy.js carefully'], targetLang: 'zh-CN' },
      {
        disableDiskCache: true,
        transportFn: async ({ channel, maskedTexts }) => (
          channel === 'gtx'
            ? { ok: true, translations: maskedTexts.map(() => '验证 ACVTK0X 与越界 ACVTK8X') }
            : { ok: false, error: 'stop' }
        )
      }
    );
    assert.equal(oobRes.ok, false);
    assert.equal(stepTranslator.getWorkStepsTranslatorCacheStats().l1Size, 0);

    stepTranslator.clearWorkStepsTranslationCacheForTest();
    const partialRescuedChannels = [];
    const rescuedText = 'Inspect core.js and verify helper.ts thoroughly';
    const rescued = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [rescuedText], targetLang: 'zh-CN' },
      {
        disableDiskCache: true,
        transportFn: async ({ channel, maskedTexts }) => {
          partialRescuedChannels.push(channel);
          if (channel === 'gtx') {
            return { ok: true, translations: maskedTexts.map(() => '检查 ACVTK0X 并彻底验证') };
          }
          if (channel === 'external_model') {
            return { ok: true, model: 'gpt-4o-mini', translations: maskedTexts.map(() => '彻底检查 ACVTK0X 并验证 ACVTK1X') };
          }
          return { ok: false };
        }
      }
    );
    assert.deepEqual(partialRescuedChannels, ['gtx', 'external_model']);
    assert.equal(rescued.ok, true);
    assert.equal(rescued.translations[rescuedText], '彻底检查 core.js 并验证 helper.ts');
    assert.equal(stepTranslator.getWorkStepsTranslatorCacheStats().templateSize, 1);

    let closestCalls = 0;
    const observers = [];
    class MiniNode {
      constructor(nodeType, tagName, nodeValue = '') {
        this.nodeType = nodeType;
        this.tagName = tagName ? String(tagName).toUpperCase() : null;
        this.nodeValue = nodeValue;
        this.childNodes = [];
        this.children = [];
        this.parentElement = null;
        this.parentNode = null;
        this.attrs = new Map();
        this.isConnected = true;
        this.isContentEditable = false;
        this.className = '';
        this.id = '';
      }
      setAttribute(k, v) {
        this.attrs.set(k, String(v));
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
      }
      getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
      hasAttribute(k) { return this.attrs.has(k); }
      removeAttribute(k) { this.attrs.delete(k); }
      appendChild(ch) {
        ch.parentNode = this;
        ch.parentElement = this.nodeType === 1 ? this : this.parentElement;
        this.childNodes.push(ch);
        if (ch.nodeType === 1) this.children.push(ch);
        return ch;
      }
      closest() {
        closestCalls += 1;
        return null;
      }
    }

    const body = new MiniNode(1, 'BODY');
    const doc = {
      body,
      documentElement: body,
      hidden: false,
      visibilityState: 'visible',
      createElement: (t) => new MiniNode(1, t),
      createTextNode: (v) => new MiniNode(3, null, v),
      addEventListener() {},
      removeEventListener() {}
    };
    const win = {
      __AGY_I18N_STATE__: { enabled: true },
      location: { href: 'http://127.0.0.1/c/w52-session' },
      requestAnimationFrame: (fn) => setTimeout(fn, 0),
      cancelAnimationFrame: (id) => clearTimeout(id)
    };
    class FakeMO {
      constructor(cb) { this.cb = cb; this.active = false; observers.push(this); }
      observe() { this.active = true; }
      disconnect() { this.active = false; }
    }

    const prevMO = global.MutationObserver;
    global.MutationObserver = FakeMO;
    try {
      const ctrl = workStepsMod.createWorkStepsTranslatorController({
        document: doc,
        window: win,
        enabled: true,
        forceActiveForTest: true,
        microBatchDelayMs: 5,
        streamDebounceMs: 25,
        translateBatch: async ({ texts }) => {
          const translations = {};
          for (const t of texts) translations[t] = `译:${t}`;
          return { ok: true, translations };
        }
      });
      ctrl.start();

      const scope = doc.createElement('div');
      scope.setAttribute('data-testid', 'agent-response');
      const mdRoot = doc.createElement('div');
      mdRoot.className = 'markdown-body';
      let deepHost = mdRoot;
      for (let d = 0; d < 52; d += 1) {
        const inner = doc.createElement('div');
        deepHost.appendChild(inner);
        deepHost = inner;
      }
      const mdTextA = doc.createTextNode('Deep markdown stream A');
      const mdTextB = doc.createTextNode('Deep markdown stream B');
      deepHost.appendChild(mdTextA);
      deepHost.appendChild(mdTextB);
      scope.appendChild(mdRoot);
      body.appendChild(scope);

      const evalsBefore = ctrl.getStats().forbiddenEvalCount;
      for (let i = 1; i <= 25; i += 1) {
        mdTextA.nodeValue = `Deep markdown stream A ${i}`;
        mdTextB.nodeValue = `Deep markdown stream B ${i}`;
        for (const ob of observers) {
          if (ob.active) {
            ob.cb([
              { type: 'characterData', target: mdTextA },
              { type: 'characterData', target: mdTextB }
            ]);
          }
        }
      }
      await sleep(50);

      assert.equal(closestCalls, 0);
      assert.equal(ctrl.getStats().forbiddenEvalCount - evalsBefore, 1);
      assert.equal(mdTextA.nodeValue, 'Deep markdown stream A 25');
      assert.equal(mdTextB.nodeValue, 'Deep markdown stream B 25');

      ctrl.dispose();
    } finally {
      global.MutationObserver = prevMO;
    }
  } finally {
    stepTranslator.clearWorkStepsTranslationCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W52-3.4 lexical zero ordinary comments gate across all touched and new W52-3 files', () => {
  const files = [
    'src/renderer/heatmap.js',
    'src/renderer/typing-prediction-fx.js',
    'lib/meter-step-translator.js',
    'src/renderer/work-steps-translator.js',
    'tests/rsi-w30-pro6-cachewrite-telemetry-accuracy.test.js',
    'tests/rsi-w27-pro3-typing-fx-120hz-splitpane.test.js',
    'tests/rsi-w8-pro3-predict-translator.test.js',
    'tests/meter-w52-heatmap-splitfx-translator-parity.test.js'
  ];
  for (const rel of files) {
    const abs = path.join(ROOT, rel);
    const src = fs.readFileSync(abs, 'utf8');
    const hits = scanOrdinaryCommentsLexical(src, { allowDirectives: true });
    assert.deepEqual(hits, [], `${rel} must contain 0 ordinary comments, found: ${JSON.stringify(hits.slice(0, 5))}`);
  }
});
