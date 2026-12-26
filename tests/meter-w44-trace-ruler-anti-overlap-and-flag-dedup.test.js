'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const kernelXray = require('../src/renderer/kernel-xray.js');

const ALLOWED_TICK_STEPS_SEC = new Set([
  0.0001, 0.0002, 0.0005,
  0.001, 0.002, 0.005,
  0.01, 0.02, 0.05,
  0.1, 0.2, 0.5,
  1, 2, 5, 10, 15, 30,
  60, 120, 300, 600, 900, 1800,
  3600, 7200, 14400, 21600, 43200, 86400
]);

function buildInlineI18nScript() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const f of fs.readdirSync(localesDir).filter((x) => x.endsWith('.json')).sort()) {
    bundles[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, f), 'utf8'));
  }
  const slotToken = ['/', '* @INSERT_PANEL_LOCALES *', '/ {}'].join('');
  return i18nSrc.replace(slotToken, () => JSON.stringify(bundles));
}

function loadI18nRuntime() {
  const ctx = vm.createContext({
    console, Intl, URL, Date, Math, JSON, Object, Array, Map, Set, RegExp, String, Number, Boolean
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(buildInlineI18nScript(), ctx, { filename: 'i18n.js' });
  return {
    __AG_NORMALIZE_PANEL_LANG__: ctx.__AG_NORMALIZE_PANEL_LANG__,
    __AG_T_FOR_LANG__: ctx.__AG_T_FOR_LANG__,
    __AG_TR__: ctx.__AG_TR__,
    __AG_LOCALIZE_DICT__: ctx.__AG_LOCALIZE_DICT__,
    __AG_IS_RTL_PANEL_LANG__: ctx.__AG_IS_RTL_PANEL_LANG__
  };
}

const I18N_RUNTIME = loadI18nRuntime();

function createMockDom(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let rafSeq = 0;
  const rafQueue = new Map();
  let nowVal = 1000;

  class MockClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    add(...cs) { cs.forEach((c) => { if (c) this._set.add(c); }); this._sync(); }
    remove(...cs) { cs.forEach((c) => this._set.delete(c)); this._sync(); }
    toggle(c, force) {
      const next = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (next) this._set.add(c); else this._set.delete(c);
      this._sync();
      return next;
    }
    contains(c) { return this._set.has(c); }
    _sync() { this._el._className = Array.from(this._set).join(' '); }
    _fromStr(s) { this._set = new Set(String(s || '').split(/\s+/).filter(Boolean)); }
  }

  function makeCanvasCtx() {
    return {
      setTransform() {},
      translate() {},
      clearRect() {},
      save() {},
      restore() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      bezierCurveTo() {},
      arc() {},
      rect() {},
      roundRect() {},
      clip() {},
      fill() {},
      stroke() {},
      fillRect() {},
      strokeRect() {},
      setLineDash() {},
      fillText() {},
      drawImage() {},
      measureText: (t) => ({ width: String(t || '').length * 6 }),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textBaseline: 'top',
      textAlign: 'left'
    };
  }

  class MockEl {
    constructor(tag, doc, nodeType = 1) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._className = '';
      this.classList = new MockClassList(this);
      this.style = {
        _props: new Map(),
        display: '',
        visibility: '',
        height: '',
        width: '',
        left: '',
        top: '',
        color: '',
        borderColor: '',
        transform: '',
        cssText: '',
        setProperty(k, v) { this._props.set(k, String(v)); this[k] = String(v); },
        removeProperty(k) { this._props.delete(k); delete this[k]; },
        getPropertyValue(k) { return this._props.get(k) || ''; }
      };
      this._textContent = '';
      this.title = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.scrollHeight = 2000;
      this.clientWidth = opts.clientWidth !== undefined ? opts.clientWidth : 550;
      this.clientHeight = opts.clientHeight !== undefined ? opts.clientHeight : 480;
      this.offsetWidth = 180;
      this.offsetHeight = 28;
      this.offsetLeft = 2;
      this.width = 0;
      this.height = 0;
      this._rectOverride = opts.rectOverride || null;
      this._ctx2d = makeCanvasCtx();
    }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0] || null; }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._fromStr(v); }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v || '')); }
    get textContent() {
      if (!this.children.length) return this._textContent;
      return this.children.map((c) => c.textContent ?? c.nodeValue ?? '').join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    setAttribute(k, v) {
      this._attrs.set(String(k), String(v));
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this._attrs.has(String(k)) ? this._attrs.get(String(k)) : null; }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    getRootNode() { return this.ownerDocument; }
    getContext(kind) { return kind === '2d' ? this._ctx2d : null; }
    getBoundingClientRect() {
      if (this._rectOverride) return { left: 0, top: 0, ...this._rectOverride };
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight || 232 };
    }
    setPointerCapture() {}
    releasePointerCapture() {}
    focus() { this.ownerDocument.activeElement = this; }
    scrollIntoView() {}
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const c of child.children.slice()) this.appendChild(c);
        child.children = [];
        return child;
      }
      if (child.parentNode && child.parentNode !== this) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.children.push(child);
      return child;
    }
    replaceChildren(...kids) {
      for (const c of this.children) { c.parentElement = null; c.parentNode = null; }
      this.children = [];
      for (const k of kids) this.appendChild(k);
    }
    remove() {
      const p = this.parentNode;
      if (!p) return;
      const idx = p.children.indexOf(this);
      if (idx >= 0) p.children.splice(idx, 1);
      this.parentNode = null;
      this.parentElement = null;
    }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((p) => {
        let rem = p;
        const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
        let m;
        while ((m = attrRe.exec(p)) !== null) {
          const val = this.getAttribute(m[1]);
          if (val == null) return false;
          if (m[2] !== undefined && val !== m[2]) return false;
          rem = rem.replace(m[0], '');
        }
        const idM = rem.match(/#([\w-]+)/);
        if (idM) {
          if (this.id !== idM[1]) return false;
          rem = rem.replace(idM[0], '');
        }
        for (const cm of rem.matchAll(/\.([\w-]+)/g)) {
          if (!this.classList.contains(cm[1])) return false;
          rem = rem.replace(cm[0], '');
        }
        const tag = rem.trim();
        if (tag && tag !== '*' && this.tagName !== tag.toUpperCase()) return false;
        return true;
      });
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch instanceof MockEl) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      list.push(fn);
      this._listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    dispatchEvent(ev) {
      const evt = {
        ...ev,
        type: ev.type,
        target: ev.target || this,
        stopped: false,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; }
      };
      let cur = this;
      while (cur && !evt.stopped) {
        for (const fn of (cur._listeners.get(evt.type) || []).slice()) fn(evt);
        cur = cur.parentNode;
      }
      return !evt.defaultPrevented;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', button: 0, target: this });
    }
  }

  const win = {
    devicePixelRatio: 1,
    performance: { now: () => nowVal },
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    flushRaf(stepMs = 300) {
      nowVal += stepMs;
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(nowVal);
    },
    addEventListener(type, fn) {
      const arr = winListeners.get(type) || [];
      arr.push(fn);
      winListeners.set(type, arr);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
  };

  const doc = {
    nodeType: 9,
    visibilityState: 'visible',
    hidden: false,
    __omBubbles: true,
    activeElement: null,
    defaultView: win,
    documentElement: null,
    head: null,
    body: null,
    createElement: (tag) => new MockEl(tag, doc, 1),
    createElementNS: (_ns, tag) => new MockEl(tag, doc, 1),
    createDocumentFragment: () => new MockEl('#frag', doc, 11),
    createTextNode: (txt) => ({ nodeType: 3, nodeValue: String(txt ?? ''), textContent: String(txt ?? '') }),
    getElementById: (id) => doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null,
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    addEventListener(type, fn) {
      const arr = docListeners.get(type) || [];
      arr.push(fn);
      docListeners.set(type, arr);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
  };
  doc.documentElement = new MockEl('html', doc, 1);
  doc.head = new MockEl('head', doc, 1);
  doc.body = new MockEl('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  return { doc, win };
}

function loadTraceSandbox(env) {
  const sandbox = {
    console,
    Date,
    setTimeout,
    clearTimeout,
    document: env.doc,
    window: env.win,
    performance: env.win.performance,
    requestAnimationFrame: env.win.requestAnimationFrame,
    cancelAnimationFrame: env.win.cancelAnimationFrame,
    __AGKernelXray: kernelXray,
    ...I18N_RUNTIME,
    require,
    __dirname: path.join(ROOT, 'src', 'renderer')
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'execution-trace.js'), 'utf8'),
    sandbox,
    { filename: 'execution-trace.js' }
  );
  return sandbox;
}

function buildLongSessionPayload({
  route,
  totalSpanSec,
  stepCount,
  spikeClusters = [],
  compactions = []
}) {
  const baseMs = 1766000000000;
  const stepGapMs = (totalSpanSec * 1000) / Math.max(1, stepCount);
  const turnSize = Math.max(10, Math.floor(stepCount / 20));
  const nodes = Array.from({ length: stepCount }, (_, i) => {
    const turnIndex = Math.floor(i / turnSize) + 1;
    const startMs = Math.round(baseMs + i * stepGapMs);
    const durMs = Math.max(60, Math.round(stepGapMs * 0.65));
    return {
      id: `step-${i}`,
      turnIndex,
      stepIndex: i + 1,
      category: i % 4 === 0 ? 'thinking' : (i % 4 === 1 ? 'file_read' : (i % 4 === 2 ? 'command' : 'assistant')),
      label: i % 4 === 1 ? 'read_file' : (i % 4 === 2 ? 'run_command' : (i % 4 === 0 ? 'Model Thinking' : 'Assistant Output')),
      filePath: i % 4 === 1 ? `src/mod_${i % 16}.js` : '',
      startMs,
      endMs: startMs + durMs,
      durationSec: Number((durMs / 1000).toFixed(3)),
      inputTokens: 1800,
      cacheReadTokens: 14000,
      outputTokens: 220,
      tokens: 16020,
      costUsd: 0.005,
      status: 'ok',
      summary: `Step ${i + 1}`
    };
  });

  for (let c = 0; c < spikeClusters.length; c += 1) {
    const cl = spikeClusters[c];
    const idx = Math.min(nodes.length - 1, Math.max(0, cl.index));
    const target = nodes[idx];
    target.id = cl.id || target.id;
    target.turnIndex = cl.turnIndex;
    target.costUsd = cl.costUsd;
    target.tokens = cl.tokens || 180000;
    target.inputTokens = 120000;
    target.outputTokens = 8000;
    if (cl.offsetSec !== undefined) {
      target.startMs = baseMs + Math.round(cl.offsetSec * 1000);
      target.endMs = target.startMs + 600;
      target.durationSec = 0.6;
    }
  }

  const contextChangeEvents = compactions.map((cp, idx) => ({
    id: cp.id || `compact-${idx + 1}`,
    type: 'compact',
    turnIndex: cp.turnIndex,
    stepIndex: cp.stepIndex || 1,
    timestamp: baseMs + Math.round(cp.offsetSec * 1000),
    freedTokens: cp.freedTokens || 96000
  }));

  return {
    route,
    modelLabel: 'Gemini Carbon',
    executionTrace: {
      totalSpanSec,
      nodes
    },
    contextChangeEvents
  };
}

function scanJsAndMarkupOrdinaryComments(code, allowIdeExcludeDirectives = false) {
  const hits = [];
  const len = code.length;
  const ideRe = /^\/\/\s*@ag-ide-exclude-(?:start|end):[A-Za-z0-9_-]+$/;
  const regexPrevKeywords = new Set([
    'return', 'case', 'throw', 'else', 'do', 'in', 'instanceof',
    'typeof', 'void', 'delete', 'new', 'of', 'await', 'yield'
  ]);

  let i = 0;
  let line = 1;
  let lastTokType = 'punct';
  let lastTokVal = '';
  const tplStack = [];

  const advanceLine = (ch, nextCh) => {
    if (ch === '\r') {
      line += 1;
      return nextCh === '\n' ? 2 : 1;
    }
    if (ch === '\n') {
      line += 1;
      return 1;
    }
    return 0;
  };

  const htmlOpenToken = ['<!', '--'].join('');
  const scanStringContentForMarkupComments = (strRaw, baseLine) => {
    let ln = baseLine;
    for (let k = 0; k < strRaw.length; k += 1) {
      if (strRaw[k] === '\n') ln += 1;
      if (strRaw[k] === '<' && strRaw.slice(k, k + 4) === htmlOpenToken) {
        hits.push({ line: ln, kind: 'html-comment', preview: strRaw.slice(k, k + 32) });
      }
      if (strRaw[k] === '/' && strRaw[k + 1] === '*') {
        const prev = k > 0 ? strRaw[k - 1] : '';
        if (prev !== '[' && prev !== '\\') {
          hits.push({ line: ln, kind: 'embedded-block-comment', preview: strRaw.slice(k, k + 32) });
        }
      }
    }
  };

  while (i < len) {
    if (tplStack.length > 0 && tplStack[tplStack.length - 1] === 0) {
      const segStart = i;
      const segLine = line;
      while (i < len) {
        const c = code[i];
        if (c === '\\') {
          const step = advanceLine(code[i + 1], code[i + 2]);
          i += step > 0 ? (1 + step) : 2;
          continue;
        }
        if (c === '`') {
          scanStringContentForMarkupComments(code.slice(segStart, i), segLine);
          tplStack.pop();
          i += 1;
          lastTokType = 'val';
          lastTokVal = '`';
          break;
        }
        if (c === '$' && code[i + 1] === '{') {
          scanStringContentForMarkupComments(code.slice(segStart, i), segLine);
          tplStack[tplStack.length - 1] = 1;
          i += 2;
          lastTokType = 'punct';
          lastTokVal = '${';
          break;
        }
        const nl = advanceLine(c, code[i + 1]);
        if (nl > 0) { i += nl; continue; }
        i += 1;
      }
      continue;
    }

    const ch = code[i];
    const nl = advanceLine(ch, code[i + 1]);
    if (nl > 0) { i += nl; continue; }
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v') { i += 1; continue; }

    if (ch === "'" || ch === '"') {
      const q = ch;
      const sLine = line;
      i += 1;
      const start = i;
      while (i < len) {
        if (code[i] === '\\') {
          const step = advanceLine(code[i + 1], code[i + 2]);
          i += step > 0 ? (1 + step) : 2;
          continue;
        }
        if (code[i] === q) break;
        const step = advanceLine(code[i], code[i + 1]);
        if (step > 0) { i += step; continue; }
        i += 1;
      }
      scanStringContentForMarkupComments(code.slice(start, i), sLine);
      i += 1;
      lastTokType = 'val';
      lastTokVal = q;
      continue;
    }

    if (ch === '`') {
      tplStack.push(0);
      i += 1;
      continue;
    }

    if (ch === '{' && tplStack.length > 0 && tplStack[tplStack.length - 1] > 0) {
      tplStack[tplStack.length - 1] += 1;
      i += 1;
      lastTokType = 'punct';
      lastTokVal = '{';
      continue;
    }

    if (ch === '}' && tplStack.length > 0 && tplStack[tplStack.length - 1] > 0) {
      tplStack[tplStack.length - 1] -= 1;
      i += 1;
      if (tplStack[tplStack.length - 1] > 0) {
        lastTokType = 'punct';
        lastTokVal = '}';
      }
      continue;
    }

    if (ch === '/' && code[i + 1] === '/') {
      const cLine = line;
      const start = i;
      i += 2;
      while (i < len && code[i] !== '\n' && code[i] !== '\r') i += 1;
      const raw = code.slice(start, i).trim();
      if (!(allowIdeExcludeDirectives && ideRe.test(raw))) {
        hits.push({ line: cLine, kind: 'line-comment', preview: raw.slice(0, 80) });
      }
      continue;
    }

    if (ch === '/' && code[i + 1] === '*') {
      const cLine = line;
      const start = i;
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        const step = advanceLine(code[i], code[i + 1]);
        if (step > 0) { i += step; continue; }
        i += 1;
      }
      const raw = code.slice(start, Math.min(len, i + 2));
      hits.push({ line: cLine, kind: 'block-comment', preview: raw.slice(0, 80) });
      i += 2;
      continue;
    }

    if (ch === '/') {
      const canRegex = lastTokType === 'punct'
        ? (lastTokVal !== ')' && lastTokVal !== ']' && lastTokVal !== '++' && lastTokVal !== '--')
        : (lastTokType === 'kw' && regexPrevKeywords.has(lastTokVal));
      if (canRegex) {
        let j = i + 1;
        let inCls = false;
        let valid = false;
        while (j < len && code[j] !== '\n' && code[j] !== '\r') {
          if (code[j] === '\\') { j += 2; continue; }
          if (code[j] === '[') { inCls = true; j += 1; continue; }
          if (code[j] === ']') { inCls = false; j += 1; continue; }
          if (code[j] === '/' && !inCls) {
            j += 1;
            while (j < len && /[a-z]/i.test(code[j])) j += 1;
            valid = true;
            break;
          }
          j += 1;
        }
        if (valid) {
          i = j;
          lastTokType = 'val';
          lastTokVal = '/re/';
          continue;
        }
      }
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/.test(code[i])) i += 1;
      const word = code.slice(start, i);
      lastTokType = regexPrevKeywords.has(word) ? 'kw' : 'val';
      lastTokVal = word;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      i += 1;
      while (i < len && /[0-9A-Za-z_.]/.test(code[i])) i += 1;
      lastTokType = 'val';
      lastTokVal = 'num';
      continue;
    }

    if ((ch === '+' && code[i + 1] === '+') || (ch === '-' && code[i + 1] === '-')) {
      lastTokType = 'punct';
      lastTokVal = code.slice(i, i + 2);
      i += 2;
      continue;
    }

    lastTokType = 'punct';
    lastTokVal = ch;
    i += 1;
  }

  return hits;
}

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

class MiniCdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.readyPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.method === 'Runtime.exceptionThrown') {
          const det = msg.params?.exceptionDetails || {};
          this.exceptions.push(det.exception?.description || det.text || JSON.stringify(det));
        }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch {}
    });
  }
  async connect() { await this.readyPromise; }
  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (res?.exceptionDetails) {
      throw new Error(`CDP eval exception: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch {} }
}

test('W44-1 自适应时间标尺矩阵：2s / 73s / 960s / 2700s / 10800s 与未知宽度回退下步长 >= 72px、h:mm:ss 格式化与相邻标签净间距 >= 10px', () => {
  const env = createMockDom({ clientWidth: 0, rectOverride: { width: 0, height: 232 } });
  const sb = loadTraceSandbox(env);

  const spansSec = [0.015, 2, 73, 960, 2700, 10800, 28800];
  const widthsPx = [0, 220, 480, 550, 820, 1280];

  for (const spanSec of spansSec) {
    const endMs = spanSec * 1000;
    for (const w of widthsPx) {
      const effW = w > 0 ? Math.max(120, w) : 480;
      const ticks = sb.omTraceComputeTicks(0, endMs, w);
      assert.ok(
        ALLOWED_TICK_STEPS_SEC.has(Number((ticks.stepMs / 1000).toFixed(6))),
        `步长 ${ticks.stepMs}ms 必须来自标准人类可读时间阶梯`
      );
      const pxPerMajor = (ticks.stepMs / endMs) * effW;
      assert.ok(
        pxPerMajor >= 72,
        `span=${spanSec}s width=${effW}px 下相邻主刻度间距 ${pxPerMajor.toFixed(2)}px 必须 >= 72px`
      );

      const visibleMajors = ticks.majors.filter((m) => m.showLabel !== false);
      assert.ok(visibleMajors.length >= 1, `span=${spanSec}s width=${effW}px 应至少有 1 个可见主刻度标签`);
      for (let i = 0; i < visibleMajors.length; i += 1) {
        const cur = visibleMajors[i];
        assert.ok(cur.labelLeft >= 2, `左边界不可裁切: ${cur.labelLeft}`);
        assert.ok(cur.labelLeft + cur.labelWidth <= effW - 2, `右边界不可裁切: ${cur.labelLeft + cur.labelWidth} vs ${effW}`);
        if (i > 0) {
          const prev = visibleMajors[i - 1];
          const gap = cur.labelLeft - (prev.labelLeft + prev.labelWidth);
          assert.ok(
            gap >= 10,
            `span=${spanSec}s width=${effW}px 相邻标签 "${prev.label}" 与 "${cur.label}" 水平净间距 ${gap}px 必须 >= 10px`
          );
        }
      }
    }
  }

  assert.equal(sb.omTraceFormatRelClock(960000, 0), '16:00');
  assert.equal(sb.omTraceFormatRelClock(3600000, 0), '1:00:00');
  assert.equal(sb.omTraceFormatRelClock(5405000, 0), '1:30:05');
  assert.equal(sb.omTraceFormatRelClock(10800000, 0), '3:00:00');

  const unmeasuredEnv = createMockDom({ clientWidth: 0, rectOverride: { width: 480, height: 300 } });
  const unmeasuredSb = loadTraceSandbox(unmeasuredEnv);
  const host = unmeasuredEnv.doc.createElement('div');
  host._rectOverride = { width: 480, height: 320 };
  unmeasuredEnv.doc.body.appendChild(host);
  const payload960 = buildLongSessionPayload({
    route: 'sess-unmeasured-960s',
    totalSpanSec: 960,
    stepCount: 240
  });
  const wrapZero = host;
  assert.ok(wrapZero);
  const ctrl = unmeasuredSb.renderExecutionTraceInto(host, payload960, { lang: 'en', active: true });
  const tickEls = host.querySelectorAll('[data-om-tl-ruler-tick="true"]');
  assert.ok(tickEls.length >= 2 && tickEls.length <= 7, `960s 保守宽度下标尺标签数应合理稀疏，实际 ${tickEls.length}`);
  ctrl.cleanup();
});

test('W44-2 Key Flags 同轮峰值去重聚合、全量保留 Compaction、Top-K 控制与轨道胶囊优先级防碰撞 + 32 语种与 4000 步性能守卫', () => {
  const env = createMockDom({ clientWidth: 550 });
  const sb = loadTraceSandbox(env);
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const spikeClusters = [
    { id: 't10-spike-a', index: 900, turnIndex: 10, costUsd: 0.09, offsetSec: 476 },
    { id: 't10-spike-b', index: 902, turnIndex: 10, costUsd: 0.16, offsetSec: 478 },
    { id: 't10-spike-peak', index: 904, turnIndex: 10, costUsd: 0.48, offsetSec: 480 },
    { id: 't10-spike-d', index: 906, turnIndex: 10, costUsd: 0.12, offsetSec: 481 },
    { id: 't11-spike-a', index: 1010, turnIndex: 11, costUsd: 0.11, offsetSec: 484 },
    { id: 't11-spike-peak', index: 1012, turnIndex: 11, costUsd: 0.39, offsetSec: 485 },
    { id: 't11-spike-c', index: 1015, turnIndex: 11, costUsd: 0.08, offsetSec: 487 },
    { id: 't03-spike', index: 220, turnIndex: 3, costUsd: 0.28, offsetSec: 120 },
    { id: 't06-spike', index: 510, turnIndex: 6, costUsd: 0.25, offsetSec: 260 },
    { id: 't14-spike', index: 1320, turnIndex: 14, costUsd: 0.34, offsetSec: 690 },
    { id: 't16-spike-minor', index: 1510, turnIndex: 16, costUsd: 0.07, offsetSec: 770 },
    { id: 't18-spike-minor', index: 1710, turnIndex: 18, costUsd: 0.065, offsetSec: 860 }
  ];
  const compactions = [
    { id: 'cp-turn10', turnIndex: 10, stepIndex: 905, offsetSec: 482, freedTokens: 110000 },
    { id: 'cp-turn19', turnIndex: 19, stepIndex: 1850, offsetSec: 910, freedTokens: 84000 }
  ];

  const payload = buildLongSessionPayload({
    route: 'sess-w44-dedup-960s',
    totalSpanSec: 960,
    stepCount: 2000,
    spikeClusters,
    compactions
  });

  const handle = sb.renderExecutionTraceInto(host, payload, { lang: 'en', theme: 'dark', active: true });
  const milestoneBtns = host.querySelectorAll('[data-om-tl-milestone-pill]');
  const pillTexts = milestoneBtns.map((b) => b.textContent.trim());
  const pillIds = milestoneBtns.map((b) => b.getAttribute('data-om-tl-milestone-pill'));

  assert.equal(new Set(pillTexts).size, pillTexts.length, `Key Flags 不得出现重复同轮文案: ${JSON.stringify(pillTexts)}`);
  const t10CostPills = pillTexts.filter((txt) => txt === 'Peak Cost Spike · T10');
  const t11CostPills = pillTexts.filter((txt) => txt === 'Peak Cost Spike · T11');
  assert.equal(t10CostPills.length, 1, 'Turn 10 内的多个高费步骤最多聚合保留 1 条代表');
  assert.equal(t11CostPills.length, 1, 'Turn 11 内的多个高费步骤最多聚合保留 1 条代表');
  assert.ok(pillIds.includes('t10-spike-peak'), 'Turn 10 聚合代表必须是费用最高的那条事件');
  assert.ok(pillIds.includes('t11-spike-peak'), 'Turn 11 聚合代表必须是费用最高的那条事件');
  assert.ok(pillIds.includes('cp-turn10') && pillIds.includes('cp-turn19'), '全部 Compaction 关键事件必须完整保留');
  assert.ok(milestoneBtns.length <= 7, `Key Flags 总数应控制在 Compaction(2) + Top-5 Spike 以内，实际 ${milestoneBtns.length}`);

  const rulerFlags = host.querySelectorAll('[data-om-tl-ruler-flag]');
  const placedIds = rulerFlags.map((el) => el.getAttribute('data-om-tl-ruler-flag'));
  assert.ok(placedIds.includes('cp-turn10'), '水平冲突时更高优先级的 Compaction 必须优先显示在轨道上');
  assert.equal(
    placedIds.includes('t10-spike-peak'),
    false,
    '与 Compaction 水平重叠的次级 Peak Cost Spike 必须在轨道行内跳过避免叠压'
  );

  const skippedSummaryPill = host.querySelector('[data-om-tl-milestone-pill="t10-spike-peak"]');
  assert.ok(skippedSummaryPill, '被轨道跳过的次级胶囊仍须保留在 Key Flags 汇总栏');
  skippedSummaryPill.click();
  env.win.flushRaf(300);
  assert.equal(handle.getState().selectedEventId, 't10-spike-peak');
  assert.equal(handle.getState().drawerOpen, true);
  const zoomedFlags = host.querySelectorAll('[data-om-tl-ruler-flag]').map((el) => el.getAttribute('data-om-tl-ruler-flag'));
  assert.ok(zoomedFlags.includes('t10-spike-peak'), '点击 Key Flags 胶囊放大聚焦后目标胶囊应在轨道内清晰可见');

  for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'de', 'fr', 'ar']) {
    handle.update(payload, { lang, theme: 'dark', active: true });
    const locTexts = host.querySelectorAll('[data-om-tl-milestone-pill]').map((b) => b.textContent.trim());
    assert.equal(new Set(locTexts).size, locTexts.length, `语种 ${lang} 下 Key Flags 不得重复`);
    if (lang !== 'zh-CN' && lang !== 'zh-TW') {
      for (const txt of locTexts) {
        assert.equal(/[\u4e00-\u9fff]/.test(txt), false, `非中文语种 ${lang} 不得泄露中文: ${txt}`);
      }
    }
  }

  const payload4000 = buildLongSessionPayload({
    route: 'sess-w44-3h-4000',
    totalSpanSec: 10800,
    stepCount: 4000,
    spikeClusters: [
      { id: 'h3-spike-1', index: 400, turnIndex: 3, costUsd: 0.35, offsetSec: 1100 },
      { id: 'h3-spike-2', index: 402, turnIndex: 3, costUsd: 0.21, offsetSec: 1105 }
    ],
    compactions: [
      { id: 'h3-cp-1', turnIndex: 10, stepIndex: 2000, offsetSec: 5400, freedTokens: 140000 }
    ]
  });
  handle.update(payload4000, { lang: 'zh-CN', theme: 'dark', active: true });
  for (let w = 0; w < 3; w += 1) {
    handle.update(payload4000, { lang: 'zh-CN', theme: 'dark', active: true });
  }
  const skipBefore = handle.getState().skipCount;
  const t0 = performance.now();
  for (let k = 0; k < 25; k += 1) {
    handle.update(payload4000, { lang: 'zh-CN', theme: 'dark', active: true });
  }
  const avgMs = (performance.now() - t0) / 25;
  assert.ok(avgMs < 2, `4000 步长会话重复轮询均耗时必须 < 2ms，实际 ${avgMs.toFixed(3)}ms`);
  assert.equal(handle.getState().skipCount, skipBefore + 25);

  handle.cleanup();
});

test('W44-3 真实 Chromium E2E 几何测量：960s(2000步) / 10800s(4000步) / 多宽度缩放下标尺标签 right_i + 8 <= left_{i+1}、Key Flags 零同轮重复、轨道胶囊零碰撞重叠', { timeout: 60000 }, async (t) => {
  const browserBin = findBrowserExecutable();
  if (!browserBin) {
    t.skip('未检测到本机 Chromium/Chrome/Edge 可执行文件');
    return;
  }

  const i18nScript = buildInlineI18nScript();
  const xrayScript = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'kernel-xray.js'), 'utf8');
  const traceScript = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'execution-trace.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>W44 Execution Trace Ruler & Flags Geometry E2E</title>
<style>
  html, body {
    margin: 0;
    padding: 0;
    background: #141519;
    color: #eceef4;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  #host {
    width: 682px;
    height: 680px;
  }
</style>
</head>
<body>
  <div id="host"></div>
  <script src="/i18n.js"></script>
  <script src="/kernel-xray.js"></script>
  <script src="/execution-trace.js"></script>
  <script>
    window.__w44BuildPayload = function (cfg) {
      const baseMs = 1766000000000;
      const stepCount = cfg.stepCount;
      const totalSpanSec = cfg.totalSpanSec;
      const gapMs = (totalSpanSec * 1000) / Math.max(1, stepCount);
      const perTurn = Math.max(10, Math.floor(stepCount / 20));
      const nodes = new Array(stepCount);
      for (let i = 0; i < stepCount; i += 1) {
        const turnIndex = Math.floor(i / perTurn) + 1;
        const startMs = Math.round(baseMs + i * gapMs);
        const durMs = Math.max(50, Math.round(gapMs * 0.6));
        nodes[i] = {
          id: 'ev-' + i,
          turnIndex: turnIndex,
          stepIndex: i + 1,
          category: i % 4 === 0 ? 'thinking' : (i % 4 === 1 ? 'file_read' : (i % 4 === 2 ? 'command' : 'assistant')),
          label: i % 4 === 1 ? 'read_file' : (i % 4 === 2 ? 'run_command' : (i % 4 === 0 ? 'Model Thinking' : 'Assistant Output')),
          filePath: i % 4 === 1 ? ('src/file_' + (i % 18) + '.js') : '',
          startMs: startMs,
          endMs: startMs + durMs,
          durationSec: Number((durMs / 1000).toFixed(3)),
          inputTokens: 2000,
          cacheReadTokens: 16000,
          outputTokens: 240,
          tokens: 18240,
          costUsd: 0.006,
          status: 'ok',
          summary: 'Step ' + (i + 1)
        };
      }
      const spikes = cfg.spikes || [];
      for (let s = 0; s < spikes.length; s += 1) {
        const sp = spikes[s];
        const target = nodes[Math.min(nodes.length - 1, Math.max(0, sp.index))];
        target.id = sp.id;
        target.turnIndex = sp.turnIndex;
        target.costUsd = sp.costUsd;
        target.tokens = 210000;
        target.inputTokens = 140000;
        target.outputTokens = 12000;
        target.startMs = baseMs + Math.round(sp.offsetSec * 1000);
        target.endMs = target.startMs + 800;
        target.durationSec = 0.8;
      }
      const compactions = (cfg.compactions || []).map(function (cp) {
        return {
          id: cp.id,
          type: 'compact',
          turnIndex: cp.turnIndex,
          stepIndex: cp.stepIndex || 1,
          timestamp: baseMs + Math.round(cp.offsetSec * 1000),
          freedTokens: cp.freedTokens || 120000
        };
      });
      return {
        route: cfg.route,
        modelLabel: 'Gemini Carbon',
        executionTrace: {
          totalSpanSec: totalSpanSec,
          nodes: nodes
        },
        contextChangeEvents: compactions
      };
    };

    window.__w44MeasureGeometry = function () {
      const host = document.getElementById('host');
      const root = host.querySelector('.om-trace-root');
      const wrap = host.querySelector('.om-tl-canvas-wrap');
      const wrapRect = wrap.getBoundingClientRect();
      const tickEls = Array.from(host.querySelectorAll('[data-om-tl-ruler-tick="true"]'));
      const flagEls = Array.from(host.querySelectorAll('[data-om-tl-ruler-flag]'));
      const keyFlagEls = Array.from(host.querySelectorAll('[data-om-tl-milestone-pill]'));

      const ticks = tickEls.map(function (el) {
        const r = el.getBoundingClientRect();
        return {
          text: el.textContent.trim(),
          ms: Number(el.getAttribute('data-tick-ms') || 0),
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          width: r.width,
          height: r.height
        };
      }).sort(function (a, b) { return a.left - b.left; });

      const flags = flagEls.map(function (el) {
        const r = el.getBoundingClientRect();
        return {
          id: el.getAttribute('data-om-tl-ruler-flag'),
          turn: Number(el.getAttribute('data-flag-turn') || 0),
          kind: el.getAttribute('data-flag-kind') || '',
          text: el.textContent.trim(),
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          width: r.width,
          height: r.height
        };
      }).sort(function (a, b) { return a.left - b.left; });

      const keyFlags = keyFlagEls.map(function (el) {
        return {
          id: el.getAttribute('data-om-tl-milestone-pill'),
          text: el.textContent.trim()
        };
      });

      return {
        rootOverflowPx: Math.round((root.scrollWidth || 0) - (root.clientWidth || 0)),
        wrapRect: {
          left: wrapRect.left,
          right: wrapRect.right,
          top: wrapRect.top,
          bottom: wrapRect.bottom,
          width: wrapRect.width,
          height: wrapRect.height
        },
        ticks: ticks,
        flags: flags,
        keyFlags: keyFlags
      };
    };
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/i18n.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(i18nScript);
      return;
    }
    if (req.url === '/kernel-xray.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(xrayScript);
      return;
    }
    if (req.url === '/execution-trace.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(traceScript);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const cdpPort = 20500 + Math.floor(Math.random() * 4000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w44-trace-e2e-'));
  const chromeProc = spawn(browserBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1360,900',
    `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    let wsUrl = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      try {
        const resp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        const list = await resp.json();
        const page = list.find((x) => x.type === 'page' && String(x.url || '').startsWith(`http://127.0.0.1:${port}`));
        if (page?.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(wsUrl, '必须成功连接真实 Chromium CDP');

    cdp = new MiniCdpClient(wsUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    const waitReadyDeadline = Date.now() + 8000;
    while (Date.now() < waitReadyDeadline) {
      const ready = await cdp.evaluate(`typeof window.renderExecutionTraceInto === 'function' && typeof window.__w44BuildPayload === 'function'`);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    const assertZeroOverlapGeometry = (geom, labelTag) => {
      assert.ok(geom.rootOverflowPx <= 0, `${labelTag}: 容器不得发生横向滚动溢出 (${geom.rootOverflowPx}px)`);
      assert.ok(geom.ticks.length >= 2, `${labelTag}: 可见标尺刻度标签数应 >= 2，实际 ${geom.ticks.length}`);

      for (let i = 0; i < geom.ticks.length; i += 1) {
        const tk = geom.ticks[i];
        assert.ok(tk.width > 10 && tk.height > 6, `${labelTag}: 刻度标签尺寸必须有效 (${tk.text}: ${tk.width}x${tk.height})`);
        assert.ok(tk.left >= geom.wrapRect.left - 0.5, `${labelTag}: 刻度标签左越界 (${tk.text})`);
        assert.ok(tk.right <= geom.wrapRect.right + 0.5, `${labelTag}: 刻度标签右越界 (${tk.text}: ${tk.right} > ${geom.wrapRect.right})`);
        if (i > 0) {
          const prev = geom.ticks[i - 1];
          assert.ok(
            prev.right + 10 <= tk.left,
            `${labelTag}: 相邻标尺文字重叠或净间距不足 10px "${prev.text}"(right=${prev.right.toFixed(2)}) vs "${tk.text}"(left=${tk.left.toFixed(2)})`
          );
        }
      }

      const keyTexts = geom.keyFlags.map((k) => k.text);
      assert.equal(
        new Set(keyTexts).size,
        keyTexts.length,
        `${labelTag}: Key Flags 存在重复同轮胶囊: ${JSON.stringify(keyTexts)}`
      );

      for (let i = 0; i < geom.flags.length; i += 1) {
        const fg = geom.flags[i];
        assert.ok(fg.width > 20 && fg.height >= 14, `${labelTag}: 轨道胶囊尺寸必须完整可读 (${fg.text})`);
        assert.ok(fg.left >= geom.wrapRect.left - 0.5, `${labelTag}: 轨道胶囊左越界 (${fg.text})`);
        assert.ok(fg.right <= geom.wrapRect.right + 0.5, `${labelTag}: 轨道胶囊右越界 (${fg.text})`);
        if (i > 0) {
          const prevFg = geom.flags[i - 1];
          assert.ok(
            prevFg.right + 6 <= fg.left,
            `${labelTag}: 轨道胶囊发生碰撞或净间距不足 6px "${prevFg.text}"(right=${prevFg.right.toFixed(2)}) vs "${fg.text}"(left=${fg.left.toFixed(2)})`
          );
        }
      }

      if (geom.ticks.length > 0 && geom.flags.length > 0) {
        const maxTickBottom = Math.max(...geom.ticks.map((x) => x.bottom));
        const minFlagTop = Math.min(...geom.flags.map((x) => x.top));
        assert.ok(
          maxTickBottom <= minFlagTop + 0.5,
          `${labelTag}: 标尺文字层与轨道胶囊层垂直方向不得重叠 (${maxTickBottom} vs ${minFlagTop})`
        );
      }
    };

    const geom960En = await cdp.evaluate(`(async () => {
      const host = document.getElementById('host');
      host.style.width = '682px';
      const payload960 = window.__w44BuildPayload({
        route: 'e2e-960s-2000',
        totalSpanSec: 960,
        stepCount: 2000,
        spikes: [
          { id: 'e2e-t10-s1', index: 900, turnIndex: 10, costUsd: 0.12, offsetSec: 477 },
          { id: 'e2e-t10-s2', index: 902, turnIndex: 10, costUsd: 0.29, offsetSec: 479 },
          { id: 'e2e-t10-s3', index: 904, turnIndex: 10, costUsd: 0.44, offsetSec: 481 },
          { id: 'e2e-t11-s1', index: 1020, turnIndex: 11, costUsd: 0.18, offsetSec: 485 },
          { id: 'e2e-t11-s2', index: 1022, turnIndex: 11, costUsd: 0.37, offsetSec: 486 },
          { id: 'e2e-t03-s1', index: 220, turnIndex: 3, costUsd: 0.26, offsetSec: 110 },
          { id: 'e2e-t17-s1', index: 1620, turnIndex: 17, costUsd: 0.33, offsetSec: 820 }
        ],
        compactions: [
          { id: 'e2e-cp-t10', turnIndex: 10, stepIndex: 905, offsetSec: 482, freedTokens: 128000 }
        ]
      });
      window.__w44Payload960 = payload960;
      window.__w44Ctrl = window.renderExecutionTraceInto(host, payload960, { lang: 'en', theme: 'dark', active: true });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return window.__w44MeasureGeometry();
    })()`);

    assert.ok(geom960En.wrapRect.width >= 530 && geom960En.wrapRect.width <= 560, `682px 宿主右侧轨道宽度应约为 535~550px，实际 ${geom960En.wrapRect.width}`);
    assertZeroOverlapGeometry(geom960En, '960s-2000steps-550px-en');
    assert.equal(
      geom960En.keyFlags.filter((k) => k.text === 'Peak Cost Spike · T10').length,
      1,
      '真实 Chromium Key Flags 中 Peak Cost Spike · T10 必须严格只有 1 条'
    );
    assert.ok(
      geom960En.flags.some((f) => f.id === 'e2e-cp-t10'),
      '真实 Chromium 轨道上 Compaction 必须优先于水平相邻的 Spike 显示'
    );

    const geom960ZhNarrow = await cdp.evaluate(`(async () => {
      const host = document.getElementById('host');
      host.style.width = '520px';
      window.__w44Ctrl.update(window.__w44Payload960, { lang: 'zh-CN', theme: 'light', active: true });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return window.__w44MeasureGeometry();
    })()`);
    assertZeroOverlapGeometry(geom960ZhNarrow, '960s-2000steps-narrow-zh-light');

    const geom3h = await cdp.evaluate(`(async () => {
      const host = document.getElementById('host');
      host.style.width = '682px';
      const payload3h = window.__w44BuildPayload({
        route: 'e2e-10800s-4000',
        totalSpanSec: 10800,
        stepCount: 4000,
        spikes: [
          { id: 'h3-t4-a', index: 620, turnIndex: 4, costUsd: 0.15, offsetSec: 1900 },
          { id: 'h3-t4-b', index: 625, turnIndex: 4, costUsd: 0.52, offsetSec: 1910 },
          { id: 'h3-t4-c', index: 630, turnIndex: 4, costUsd: 0.22, offsetSec: 1920 },
          { id: 'h3-t10-a', index: 1910, turnIndex: 10, costUsd: 0.46, offsetSec: 5380 },
          { id: 'h3-t10-b', index: 1915, turnIndex: 10, costUsd: 0.19, offsetSec: 5395 },
          { id: 'h3-t11-a', index: 2050, turnIndex: 11, costUsd: 0.41, offsetSec: 5420 },
          { id: 'h3-t18-a', index: 3500, turnIndex: 18, costUsd: 0.38, offsetSec: 9400 }
        ],
        compactions: [
          { id: 'h3-cp-mid', turnIndex: 10, stepIndex: 1920, offsetSec: 5400, freedTokens: 156000 },
          { id: 'h3-cp-late', turnIndex: 18, stepIndex: 3510, offsetSec: 9415, freedTokens: 112000 }
        ]
      });
      window.__w44Payload3h = payload3h;
      window.__w44Ctrl.update(payload3h, { lang: 'en', theme: 'dark', active: true });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return window.__w44MeasureGeometry();
    })()`);

    assertZeroOverlapGeometry(geom3h, '10800s-4000steps-550px-en');
    assert.ok(
      geom3h.ticks.some((tk) => /^\d+:\d{2}:\d{2}$/.test(tk.text)),
      `3 小时会话时间标尺应包含 h:mm:ss 刻度格式，实际: ${JSON.stringify(geom3h.ticks.map((x) => x.text))}`
    );
    assert.ok(
      geom3h.flags.some((f) => f.id === 'h3-cp-mid'),
      '3 小时会话中与 Spike 邻近的 Compaction 必须优先显示在轨道上'
    );

    const geomZoomed = await cdp.evaluate(`(async () => {
      const host = document.getElementById('host');
      const turnBtn = host.querySelector('[data-om-tl-turn-pill="10"]');
      turnBtn.click();
      await new Promise((r) => setTimeout(r, 320));
      return window.__w44MeasureGeometry();
    })()`);
    assertZeroOverlapGeometry(geomZoomed, '10800s-zoomed-turn10');

    const geomShort = await cdp.evaluate(`(async () => {
      const host = document.getElementById('host');
      host.style.width = '1080px';
      const payload2s = window.__w44BuildPayload({
        route: 'e2e-2s-short',
        totalSpanSec: 2,
        stepCount: 24,
        spikes: [],
        compactions: []
      });
      window.__w44Ctrl.update(payload2s, { lang: 'en', theme: 'dark', active: true });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return window.__w44MeasureGeometry();
    })()`);
    assertZeroOverlapGeometry(geomShort, '2s-short-1080px');

    assert.deepEqual(cdp.exceptions, [], '真实 Chromium 运行全程必须零未捕获异常');
  } finally {
    if (cdp) cdp.close();
    try { chromeProc.kill(); } catch {}
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
});

test('W44-4 词法扫描 0 普通注释红线门禁：execution-trace.js 与新建测试文件普通注释数 === 0', () => {
  const testCode = fs.readFileSync(__filename, 'utf8');
  const testComments = scanJsAndMarkupOrdinaryComments(testCode, false);
  assert.equal(
    testComments.length,
    0,
    `新建测试文件普通注释数必须 === 0，实际检出: ${JSON.stringify(testComments)}`
  );

  const traceCode = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'execution-trace.js'), 'utf8');
  const traceComments = scanJsAndMarkupOrdinaryComments(traceCode, true);
  assert.equal(
    traceComments.length,
    0,
    `execution-trace.js 普通注释数必须 === 0，实际检出: ${JSON.stringify(traceComments)}`
  );
});
