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
  const activeResizeObservers = new Set();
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
    const drawLog = [];
    let clipStack = [{ x: -1e9, y: -1e9, w: 2e9, h: 2e9 }];
    let lastRect = null;
    const ctxObj = {
      _drawLog: drawLog,
      setTransform() {},
      translate() {},
      clearRect() { drawLog.length = 0; },
      save() { clipStack.push({ ...clipStack[clipStack.length - 1] }); },
      restore() { if (clipStack.length > 1) clipStack.pop(); },
      beginPath() { lastRect = null; },
      closePath() {},
      moveTo() {},
      lineTo() {},
      bezierCurveTo() {},
      arc() {},
      rect(x, y, w, h) { lastRect = { x, y, w, h }; },
      roundRect(x, y, w, h) { lastRect = { x, y, w, h }; },
      clip() {
        if (lastRect) {
          const cur = clipStack[clipStack.length - 1];
          const nx1 = Math.max(cur.x, lastRect.x);
          const ny1 = Math.max(cur.y, lastRect.y);
          const nx2 = Math.min(cur.x + cur.w, lastRect.x + lastRect.w);
          const ny2 = Math.min(cur.y + cur.h, lastRect.y + lastRect.h);
          clipStack[clipStack.length - 1] = { x: nx1, y: ny1, w: Math.max(0, nx2 - nx1), h: Math.max(0, ny2 - ny1) };
        }
      },
      fill() {},
      stroke() {},
      fillRect() {},
      strokeRect() {},
      setLineDash() {},
      fillText(txt, x, y) {
        const str = String(txt ?? '');
        const w = ctxObj.measureText(str).width;
        drawLog.push({
          text: str,
          x,
          y,
          width: w,
          font: ctxObj.font,
          clip: { ...clipStack[clipStack.length - 1] }
        });
      },
      drawImage() {},
      measureText(t) {
        const s = String(t || '');
        let w = 0;
        for (let i = 0; i < s.length; i += 1) {
          const code = s.charCodeAt(i);
          w += code > 0x2e7f ? 10.4 : (code === 32 ? 3.1 : 6.2);
        }
        return { width: w };
      },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textBaseline: 'top',
      textAlign: 'left'
    };
    return ctxObj;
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
        background: '',
        transform: '',
        cssText: '',
        setProperty(k, v) { this._props.set(k, String(v)); this[k] = String(v); },
        removeProperty(k) { this._props.delete(k); delete this[k]; },
        getPropertyValue(k) { return this._props.get(k) || ''; }
      };
      this._textContent = '';
      this.title = '';
      this.placeholder = '';
      this.type = '';
      this.tabIndex = 0;
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.scrollHeight = 2000;
      this.clientWidth = opts.clientWidth !== undefined ? opts.clientWidth : 680;
      this.clientHeight = opts.clientHeight !== undefined ? opts.clientHeight : 520;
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
      return this._textContent + this.children.map((c) => c.textContent ?? c.nodeValue ?? '').join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this._attrs.set(key, val);
      if (key === 'class') this.className = val;
      if (key === 'tabindex') this.tabIndex = Number(val);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return this._attrs.has(String(k)) ? this._attrs.get(String(k)) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    getRootNode() { return this.ownerDocument; }
    getContext(kind) { return kind === '2d' ? this._ctx2d : null; }
    getBoundingClientRect() {
      if (typeof this._rectOverride === 'function') return this._rectOverride();
      if (this._rectOverride) return { left: 0, top: 0, ...this._rectOverride };
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
    }
    setPointerCapture() {}
    releasePointerCapture() {}
    focus() { this.ownerDocument.activeElement = this; }
    blur() {
      if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null;
      this.dispatchEvent({ type: 'blur' });
    }
    setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; }
    scrollIntoView() {}
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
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
      this._textContent = '';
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
    matchesSingle(p) {
      let rem = p;
      const attrRe = /\[([^\]=^]+)(?:(\^=|=)"([^"]*)")?\]/g;
      let m;
      while ((m = attrRe.exec(p)) !== null) {
        const val = this.getAttribute(m[1]);
        if (val == null) return false;
        if (m[2] === '=' && val !== m[3]) return false;
        if (m[2] === '^=' && !String(val).startsWith(m[3])) return false;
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
    }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
        const tokens = part.split(/\s+/).filter(Boolean);
        if (!tokens.length) return false;
        if (!this.matchesSingle(tokens[tokens.length - 1])) return false;
        let cur = this.parentNode;
        for (let i = tokens.length - 2; i >= 0; i -= 1) {
          let hit = false;
          while (cur) {
            if (cur instanceof MockEl && cur.matchesSingle(tokens[i])) {
              hit = true;
              cur = cur.parentNode;
              break;
            }
            cur = cur.parentNode;
          }
          if (!hit) return false;
        }
        return true;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur instanceof MockEl && cur.matches(sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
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
    listenerCount() {
      let total = 0;
      for (const arr of this._listeners.values()) total += arr.length;
      return total;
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
        evt.currentTarget = cur;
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

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = new Set();
      this.disconnected = false;
      activeResizeObservers.add(this);
    }
    observe(el) {
      if (!this.disconnected && el) this.targets.add(el);
    }
    unobserve(el) {
      this.targets.delete(el);
    }
    disconnect() {
      this.disconnected = true;
      this.targets.clear();
      activeResizeObservers.delete(this);
    }
    trigger() {
      if (this.disconnected) return;
      const entries = Array.from(this.targets).map((t) => ({
        target: t,
        contentRect: typeof t.getBoundingClientRect === 'function' ? t.getBoundingClientRect() : { width: 0, height: 0 }
      }));
      this._cb(entries, this);
    }
  }

  const win = {
    devicePixelRatio: 1,
    ResizeObserver: MockResizeObserver,
    localStorage: { getItem: () => null, setItem: () => {} },
    setTimeout,
    clearTimeout,
    performance: { now: () => nowVal },
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    flushRaf(stepMs = 16) {
      nowVal += stepMs;
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(nowVal);
    },
    triggerResizeObservers() {
      for (const ro of Array.from(activeResizeObservers)) ro.trigger();
    },
    getActiveResizeObserverCount() {
      return activeResizeObservers.size;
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
    },
    winListenerCount() {
      let n = 0;
      for (const arr of winListeners.values()) n += arr.length;
      return n;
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
    },
    docListenerCount() {
      let n = 0;
      for (const arr of docListeners.values()) n += arr.length;
      return n;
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
    setTimeout,
    clearTimeout,
    ResizeObserver: env.win.ResizeObserver,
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

function loadCollabSandbox(env) {
  const elMap = new Map();
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    ResizeObserver: env.win.ResizeObserver,
    document: env.doc,
    window: env.win,
    currentPanelLanguage: 'zh-CN',
    state: { collabSelectedAgent: null, collabSelectedReceiptId: null },
    el: (id) => elMap.get(id) || env.doc.getElementById(id),
    t: (k) => I18N_RUNTIME.__AG_T_FOR_LANG__(sandbox.currentPanelLanguage || 'zh-CN', k),
    short: (n) => {
      const v = Number(n || 0);
      return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v);
    },
    ...I18N_RUNTIME
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'agent-collab-hub.js'), 'utf8'),
    sandbox,
    { filename: 'agent-collab-hub.js' }
  );
  return { sandbox, elMap };
}

function buildMultiTurnTracePayload({
  route = 'sess-w45-turns',
  totalSpanSec = 10800,
  turnCount = 45,
  stepsPerTurn = 4,
  widerTurnIndex = 33,
  widerExtraRatio = 0.035
}) {
  const baseMs = 1766000000000;
  const weights = Array.from({ length: turnCount }, (_, idx) => (idx + 1 === widerTurnIndex ? 1 + widerExtraRatio : 1));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const totalMs = totalSpanSec * 1000;
  const nodes = [];
  let cursorMs = 0;
  let stepSeq = 1;

  for (let t = 0; t < turnCount; t += 1) {
    const turnIndex = t + 1;
    const slotMs = (weights[t] / weightSum) * totalMs;
    const turnGapMs = Math.min(200, slotMs * 0.02);
    const turnSpanMs = Math.max(40, slotMs - turnGapMs);
    const perStepMs = turnSpanMs / Math.max(1, stepsPerTurn);
    for (let s = 0; s < stepsPerTurn; s += 1) {
      const startRel = cursorMs + s * perStepMs;
      const durMs = s === stepsPerTurn - 1
        ? Math.max(20, turnSpanMs - s * perStepMs)
        : Math.max(20, perStepMs * 0.85);
      const startMs = Math.round(baseMs + startRel);
      const endMs = Math.max(startMs + 10, Math.round(baseMs + startRel + durMs));
      nodes.push({
        id: `t${turnIndex}-s${s + 1}`,
        turnIndex,
        stepIndex: stepSeq++,
        category: s === 0 ? 'thinking' : (s === 1 ? 'file_read' : (s === 2 ? 'command' : 'assistant')),
        label: s === 0 ? 'Model Thinking' : (s === 1 ? 'read_file' : (s === 2 ? 'run_command' : 'Assistant Output')),
        filePath: s === 1 ? `src/mod_${turnIndex % 12}.js` : '',
        startMs,
        endMs,
        durationSec: Number(((endMs - startMs) / 1000).toFixed(3)),
        inputTokens: 1600 + turnIndex * 10,
        cacheReadTokens: 15000,
        outputTokens: 260,
        tokens: 16860 + turnIndex * 10,
        costUsd: 0.0045,
        status: 'ok',
        summary: `Turn ${turnIndex} step ${s + 1}`
      });
    }
    cursorMs += slotMs;
  }

  return {
    route,
    modelLabel: 'Gemini Carbon',
    turns: Array.from({ length: turnCount }, (_, i) => ({
      turnIndex: i + 1,
      title: `Wave Task #${i + 1}`
    })),
    executionTrace: {
      totalSpanSec,
      nodes
    },
    contextChangeEvents: []
  };
}

function buildLargeSquadPayload({
  sessionId = 'sess-w45-64-agents',
  subagentCount = 63,
  rev = 1
} = {}) {
  const baseTs = 1766100000000 + rev * 1000;
  const subagents = Array.from({ length: subagentCount }, (_, i) => {
    const idx = i + 1;
    const status = idx % 5 === 0 ? 'running' : (idx % 7 === 0 ? 'pending' : 'completed');
    const inp = 4200 + idx * 110 + rev * 10;
    const cw = 1800 + (idx % 9) * 200;
    const cr = 12000 + idx * 300;
    const out = 1100 + idx * 45;
    return {
      id: `sub-agent-${idx}`,
      childCid: `cid-worker-${idx}`,
      role: idx % 3 === 0 ? 'verifier' : (idx % 2 === 0 ? 'researcher' : 'implementer'),
      title: `Worker #${String(idx).padStart(2, '0')}`,
      type: 'self',
      modelLabel: idx % 2 === 0 ? 'Gemini Carbon' : 'Gemini Flash',
      status,
      totalTokens: inp + cw + cr + out,
      inputTokens: inp,
      cacheWriteTokens: cw,
      cacheReadTokens: cr,
      outputTokens: out,
      turnCount: 2 + (idx % 6),
      callCount: 5 + (idx % 11),
      messageCount: 3 + (idx % 8),
      sentCount: 2 + (idx % 4),
      receivedCount: 1 + (idx % 4),
      durationSec: 12.5 + (idx % 25),
      avgStreamTps: 68.4 + (idx % 15),
      contextPct: Math.min(96, 18 + idx),
      parentStepIndex: idx * 2,
      confidence: 'exact',
      lastMessageAtMs: baseTs + idx * 250,
      updatedAtMs: baseTs + idx * 250,
      modelBreakdown: [
        { modelLabel: idx % 2 === 0 ? 'Gemini Carbon' : 'Gemini Flash', totalTokens: inp + cw + cr + out, callCount: 5 + (idx % 11) }
      ]
    };
  });

  const delegatedTasks = Array.from({ length: 80 }, (_, i) => {
    const targetIdx = (i % subagentCount) + 1;
    return {
      id: `task-${i + 1}`,
      childCid: `cid-worker-${targetIdx}`,
      role: subagents[targetIdx - 1].role,
      type: i % 2 === 0 ? 'audit' : 'patch',
      status: i % 4 === 0 ? 'in_progress' : (i % 5 === 0 ? 'pending' : 'completed'),
      summary: `Shard work item #${i + 1} rev-${rev}`,
      updatedAtMs: baseTs + i * 100
    };
  });

  const collaborationTimeline = Array.from({ length: 120 }, (_, i) => {
    const targetIdx = (i % subagentCount) + 1;
    return {
      id: `ev-${i + 1}`,
      stepIndex: i + 1,
      kind: i % 2 === 0 ? 'delegate' : 'report',
      role: subagents[targetIdx - 1].role,
      childCid: `cid-worker-${targetIdx}`,
      status: i % 6 === 0 ? 'running' : 'completed',
      totalTokens: 2400 + (i % 15) * 150,
      durationSec: 2.4 + (i % 7),
      timestamp: baseTs + i * 120,
      detail: `Cross event #${i + 1} for worker-${targetIdx} rev-${rev}`
    };
  });

  const interactionReceipts = Array.from({ length: 90 }, (_, i) => {
    const targetIdx = (i % subagentCount) + 1;
    const outbound = i % 2 === 0;
    return {
      id: `rcpt-${i + 1}`,
      stepIndex: i + 1,
      kind: outbound ? 'delegate' : (i % 3 === 0 ? 'message' : 'report'),
      status: 'completed',
      fromAgent: outbound ? 'main' : subagents[targetIdx - 1].role,
      toAgent: outbound ? subagents[targetIdx - 1].role : 'main',
      fromAgentId: outbound ? 'main' : `cid-worker-${targetIdx}`,
      toAgentId: outbound ? `cid-worker-${targetIdx}` : 'main',
      timestamp: baseTs + i * 140,
      summary: `Receipt #${i + 1} worker-${targetIdx}`,
      detail: `Payload body #${i + 1} rev-${rev}`
    };
  });

  return {
    sessionId,
    route: sessionId,
    sessionTitle: `Astro 64-Agent Formation Rev ${rev}`,
    latest: { actual: 92000, budget: 200000, modelLabel: 'Gemini Carbon' },
    agentCollabHub: {
      swarmId: sessionId,
      mainAgent: {
        title: 'Coordinator Prime',
        status: 'running',
        modelLabel: 'Gemini Carbon',
        totalTokens: 165000,
        inputTokens: 42000,
        cacheWriteTokens: 18000,
        cacheReadTokens: 92000,
        outputTokens: 13000,
        turnCount: 18,
        callCount: 64,
        messageCount: 90,
        durationSec: 420,
        avgStreamTps: 82.5,
        updatedAtMs: baseTs
      },
      subagents,
      delegatedTasks,
      collaborationTimeline,
      interactionReceipts
    }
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

test('W45-1 Turn Clips 像素宽度适配三级矩阵：1~3 位轮次号与多语前缀下 full / compact(T33) / none 严格分级、45 轮与 120 轮零半截残字及窄块悬停浮窗完整详情', () => {
  const env = createMockDom({ clientWidth: 550, clientHeight: 520 });
  const sb = loadTraceSandbox(env);

  const turnSamples = [
    { turn: 7, durationMs: 4200, modelShort: 'Gemini Carbon', totalTokens: 18200 },
    { turn: 33, durationMs: 240000, modelShort: 'Gemini Carbon', totalTokens: 46500 },
    { turn: 120, durationMs: 18500, modelShort: 'Gemini Flash', totalTokens: 29400 }
  ];
  const copyVariants = [
    { tlTurnPrefix: 'Turn' },
    { tlTurnPrefix: '轮次' },
    { tlTurnPrefix: 'ターン' },
    { tlTurnPrefix: 'Runde' }
  ];

  for (const sample of turnSamples) {
    const digits = String(sample.turn).length;
    for (const copyObj of copyVariants) {
      for (let w = 3; w <= 240; w += 1) {
        const fit = sb.omTraceResolveTurnClipLabelFit(w, sample, copyObj, null);
        assert.equal(fit.digits, digits);
        assert.ok(fit.compactLabelMinPx >= 18 + digits * 7);
        assert.ok(fit.fullLabelMinPx > fit.compactLabelMinPx);

        if (w < fit.compactLabelMinPx) {
          assert.equal(fit.mode, 'none');
          assert.equal(fit.text, '');
          assert.equal(fit.subText, '');
        } else if (w < fit.fullLabelMinPx) {
          assert.equal(fit.mode, 'compact');
          assert.equal(fit.text, `T${sample.turn}`);
          assert.ok(fit.padLeft >= 5);
          assert.ok(fit.padLeft + fit.textPx + fit.padRight <= w);
        } else {
          assert.ok(fit.mode === 'full' || fit.mode === 'full_rich');
          assert.ok(fit.text.startsWith(`${copyObj.tlTurnPrefix} ${sample.turn}`));
          assert.ok(fit.padLeft >= 10, `width=${w} full 模式左侧余量必须 >= 10px，实际 ${fit.padLeft}`);
          assert.ok(fit.padRight >= 10, `width=${w} full 模式右侧余量必须 >= 10px，实际 ${fit.padRight}`);
          assert.ok(fit.padLeft + fit.textPx + fit.padRight <= w);
        }
      }
    }
  }

  const fit385 = sb.omTraceResolveTurnClipLabelFit(38.5, { turn: 33, durationMs: 240000 }, { tlTurnPrefix: 'Turn' }, null);
  assert.equal(fit385.mode, 'compact');
  assert.equal(fit385.text, 'T33');

  const hostNarrow = env.doc.createElement('div');
  env.doc.body.appendChild(hostNarrow);
  const payload45 = buildMultiTurnTracePayload({
    route: 'sess-w45-45turns',
    totalSpanSec: 10800,
    turnCount: 45,
    stepsPerTurn: 4,
    widerTurnIndex: 33,
    widerExtraRatio: 0.05
  });
  const ctrl45 = sb.renderExecutionTraceInto(hostNarrow, payload45, { lang: 'en', theme: 'dark', active: true });
  const state45Narrow = ctrl45.getState();
  assert.equal(state45Narrow.turnClipBoxes.length, 45);
  for (const box of state45Narrow.turnClipBoxes) {
    assert.equal(box.labelMode, 'none', `550px 画布下 45 轮窄块 w=${box.w.toFixed(2)} 不得画残字`);
    assert.equal(box.labelText, '');
  }

  const fgCanvasNarrow = hostNarrow.querySelector('.om-tl-main-canvas');
  assert.ok(fgCanvasNarrow);
  fgCanvasNarrow._rectOverride = { width: 550, height: 232 };
  const clip33 = state45Narrow.turnClipBoxes.find((c) => c.turn === 33);
  assert.ok(clip33);
  fgCanvasNarrow.dispatchEvent({
    type: 'pointermove',
    clientX: clip33.x + clip33.w / 2,
    clientY: clip33.y + clip33.h / 2
  });
  env.win.flushRaf(16);
  const hoverTip = hostNarrow.querySelector('[data-om-tl-hover-tip="true"]');
  assert.ok(hoverTip);
  assert.equal(hoverTip.hidden, false, '悬停在无内嵌文字的窄 Turn Clip 色块上时必须展示轮次详情浮窗');
  assert.ok(hoverTip.textContent.includes('T33') && hoverTip.textContent.includes('Turn #33'));

  const payload120 = buildMultiTurnTracePayload({
    route: 'sess-w45-120turns',
    totalSpanSec: 14400,
    turnCount: 120,
    stepsPerTurn: 3,
    widerTurnIndex: 108,
    widerExtraRatio: 0.08
  });
  ctrl45.update(payload120, { lang: 'en', theme: 'dark', active: true });
  const state120 = ctrl45.getState();
  assert.equal(state120.turnClipBoxes.length, 120);
  for (const box of state120.turnClipBoxes) {
    assert.equal(box.labelMode, 'none');
    assert.equal(box.labelText, '');
  }
  ctrl45.cleanup();

  const wideEnv = createMockDom({ clientWidth: 1780, clientHeight: 520 });
  const wideSb = loadTraceSandbox(wideEnv);
  const hostWide = wideEnv.doc.createElement('div');
  wideEnv.doc.body.appendChild(hostWide);
  const ctrlWide = wideSb.renderExecutionTraceInto(hostWide, payload45, { lang: 'en', theme: 'dark', active: true });
  const stateWide = ctrlWide.getState();
  assert.equal(stateWide.turnClipBoxes.length, 45);
  for (const box of stateWide.turnClipBoxes) {
    assert.equal(box.labelMode, 'compact');
    assert.equal(box.labelText, `T${box.turn}`);
    assert.equal(box.labelText.startsWith('Turn '), false);
  }
  ctrlWide.cleanup();
});

test('W45-2 agent-collab-hub 64 代理编队 FNV-1a 快照签名短路 (< 1.5ms)、节点与滚动位置稳定、多语种与主题穿透重绘', () => {
  const env = createMockDom({ clientWidth: 960, clientHeight: 680 });
  const { sandbox, elMap } = loadCollabSandbox(env);
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const payload64 = buildLargeSquadPayload({ sessionId: 'sess-perf-64', subagentCount: 63, rev: 1 });
  const ctrl = sandbox.renderAgentCollabInto(host, payload64, {
    lang: 'zh-CN',
    theme: 'dark',
    initialSubTab: 'members',
    active: true
  });

  const scrollRoot = host.querySelector('[data-om-view-scroll="collab"]');
  assert.ok(scrollRoot);
  const cardsBefore = host.querySelectorAll('.om-collab-node');
  assert.equal(cardsBefore.length, 64);

  cardsBefore[12].click();
  assert.equal(ctrl.getState().selectedAgentId, 'cid-worker-12');
  const cardsAfterSelect = host.querySelectorAll('.om-collab-node');
  scrollRoot.scrollTop = 275;

  const boardTab = host.querySelector('[data-om-collab-subtab="board"]');
  boardTab.click();
  const crossList = host.querySelector('[data-om-collab-cross-body="true"] .om-collab-list');
  assert.ok(crossList);
  crossList.scrollTop = 96;

  const membersTab = host.querySelector('[data-om-collab-subtab="members"]');
  membersTab.click();
  scrollRoot.scrollTop = 275;
  const stableCards = host.querySelectorAll('.om-collab-node');
  assert.equal(stableCards.length, 64);
  assert.equal(cardsAfterSelect.length, 64);

  const clonedPollPayload = JSON.parse(JSON.stringify(payload64));
  for (let w = 0; w < 3; w += 1) {
    ctrl.update(clonedPollPayload, { lang: 'zh-CN', theme: 'dark', active: true });
  }

  const renderBefore = ctrl.getState().renderCount;
  const skipBefore = ctrl.getState().skipCount;
  const iterations = 40;
  const t0 = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    ctrl.update(clonedPollPayload, { lang: 'zh-CN', theme: 'dark', active: true });
  }
  const avgMs = (performance.now() - t0) / iterations;
  assert.ok(avgMs < 1.5, `64 代理编队重复轮询平均耗时必须 < 1.5ms，实际 ${avgMs.toFixed(4)}ms`);
  assert.equal(ctrl.getState().renderCount, renderBefore, '幂等短路期间 renderCount 不得增长');
  assert.equal(ctrl.getState().skipCount, skipBefore + iterations);
  assert.equal(scrollRoot.scrollTop, 275, '幂等短路期间滚动位置必须 100% 保持');

  const cardsAfterPolls = host.querySelectorAll('.om-collab-node');
  assert.equal(cardsAfterPolls.length, 64);
  for (let i = 0; i < 64; i += 1) {
    assert.strictEqual(cardsAfterPolls[i], stableCards[i], `卡片节点 #${i} 引用必须保持恒等稳定`);
  }

  for (const lang of ['zh-CN', 'en', 'ja', 'ko', 'de', 'fr', 'ar']) {
    const prevRenders = ctrl.getState().renderCount;
    ctrl.update(clonedPollPayload, { lang, theme: 'dark', active: true });
    if (lang !== 'zh-CN') {
      assert.ok(ctrl.getState().renderCount > prevRenders, `切换语言到 ${lang} 必须穿透短路立即重绘`);
    }
    host.querySelector('[data-om-collab-subtab="overview"]').click();
    const bannerTitle = host.querySelector('.om-collab-banner-title')?.textContent || '';
    assert.ok(bannerTitle.length > 0);
    if (lang !== 'zh-CN' && lang !== 'zh-TW') {
      assert.equal(/[\u4e00-\u9fff]/.test(bannerTitle), false, `语种 ${lang} 标题不得残留中文: ${bannerTitle}`);
    }
  }

  const beforeThemeRenders = ctrl.getState().renderCount;
  ctrl.update(clonedPollPayload, { lang: 'en', theme: 'light', active: true });
  assert.equal(ctrl.getState().renderCount, beforeThemeRenders + 1, '切换主题必须穿透短路立即重绘');
  assert.equal(scrollRoot.getAttribute('data-om-theme'), 'light');

  const tsMutated = JSON.parse(JSON.stringify(payload64));
  tsMutated.agentCollabHub.subagents[25].lastMessageAtMs += 5000;
  const beforeTsRenders = ctrl.getState().renderCount;
  ctrl.update(tsMutated, { lang: 'en', theme: 'light', active: true });
  assert.equal(ctrl.getState().renderCount, beforeTsRenders + 1, '子代理时间戳变更必须触发更新');

  const msgMutated = JSON.parse(JSON.stringify(tsMutated));
  msgMutated.agentCollabHub.subagents[25].messageCount += 1;
  ctrl.update(msgMutated, { lang: 'en', theme: 'light', active: true });
  assert.equal(ctrl.getState().renderCount, beforeTsRenders + 2, '子代理消息数变更必须触发更新');

  for (const wid of [
    'ctx-collab-count-pill',
    'ctx-collab-summary-strip',
    'ctx-collab-empty',
    'ctx-collab-workspace',
    'ctx-collab-topology-list',
    'ctx-collab-swimlane',
    'ctx-collab-tasks',
    'ctx-collab-receipt-stream',
    'ctx-collab-receipt-detail'
  ]) {
    const n = env.doc.createElement('div');
    n.id = wid;
    env.doc.body.appendChild(n);
    elMap.set(wid, n);
  }
  sandbox.renderAgentCollabHubWidget(payload64);
  const widgetTopo = elMap.get('ctx-collab-topology-list');
  const firstWidgetCard = widgetTopo.children[0];
  assert.ok(firstWidgetCard);
  assert.equal(firstWidgetCard.listenerCount(), 0, '小组件卡片必须采用容器事件委托，单卡监听器数 === 0');
  const wt0 = performance.now();
  for (let k = 0; k < 30; k += 1) {
    sandbox.renderAgentCollabHubWidget(clonedPollPayload);
  }
  const wAvgMs = (performance.now() - wt0) / 30;
  assert.ok(wAvgMs < 1.5, `小组件 64 代理重复轮询均耗时必须 < 1.5ms，实际 ${wAvgMs.toFixed(4)}ms`);
  assert.strictEqual(widgetTopo.children[0], firstWidgetCard);

  ctrl.cleanup();
});

test('W45-3 agent-collab-hub 0x0 隐藏跳过与 ResizeObserver 自动补绘、纯容器级事件委托(子节点 0 监听器)、有界缓存与会话切换/销毁清理', () => {
  const env = createMockDom({ clientWidth: 0, clientHeight: 0 });
  const { sandbox } = loadCollabSandbox(env);

  let hostRect = { width: 0, height: 0 };
  const host = env.doc.createElement('div');
  host._rectOverride = () => ({ left: 0, top: 0, ...hostRect });
  env.doc.body.appendChild(host);

  const payloadRev1 = buildLargeSquadPayload({ sessionId: 'sess-alpha', subagentCount: 60, rev: 1 });
  const ctrl = sandbox.renderAgentCollabInto(host, payloadRev1, {
    lang: 'zh-CN',
    theme: 'dark',
    initialSubTab: 'members',
    active: true
  });

  assert.equal(ctrl.getState().renderCount, 0, '0x0 容器首次挂载必须惰性跳过重型渲染');
  assert.equal(ctrl.getState().pendingRenderOnVisible, true);
  assert.equal(ctrl.getState().hiddenSkipCount, 1);
  assert.equal(ctrl.getState().hasResizeObserver, true);
  assert.equal(host.querySelectorAll('.om-collab-node').length, 0);

  const payloadRev2 = buildLargeSquadPayload({ sessionId: 'sess-alpha', subagentCount: 60, rev: 2 });
  ctrl.update(payloadRev2, { lang: 'zh-CN', theme: 'dark', active: true });
  assert.equal(ctrl.getState().renderCount, 0, '0x0 容器在后台轮询期间仍应继续跳过重型渲染');
  assert.equal(ctrl.getState().hiddenSkipCount, 2);

  hostRect = { width: 880, height: 600 };
  env.win.triggerResizeObservers();

  assert.equal(ctrl.getState().renderCount, 1, 'ResizeObserver 监测到非零尺寸后必须自动补绘');
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);
  assert.equal(ctrl.getState().motionPaused, false);
  assert.equal(host.querySelectorAll('.om-collab-node').length, 61);

  host.querySelector('[data-om-collab-subtab="board"]').click();
  host.querySelector('[data-om-collab-subtab="members"]').click();

  const delegatedTargets = [
    ...host.querySelectorAll('.om-collab-subtab'),
    ...host.querySelectorAll('.om-collab-node'),
    ...host.querySelectorAll('.om-collab-graph-chip'),
    ...host.querySelectorAll('.om-collab-graph-root'),
    ...host.querySelectorAll('[data-om-task-filter]'),
    ...host.querySelectorAll('[data-om-event-filter]'),
    ...host.querySelectorAll('[data-om-cross-sort]'),
    ...host.querySelectorAll('[data-om-collab-event-row]')
  ];
  assert.ok(delegatedTargets.length > 150);
  for (const node of delegatedTargets) {
    assert.equal(
      node.listenerCount(),
      0,
      `容器事件委托模式下子节点 <${node.tagName} class="${node.className}"> 不得绑定独立闭包监听器`
    );
  }

  const worker8Card = host.querySelector('[data-om-collab-node="cid-worker-8"]');
  assert.ok(worker8Card);
  const innerTitle = worker8Card.querySelector('.om-collab-node-title');
  assert.ok(innerTitle);
  innerTitle.click();
  assert.equal(ctrl.getState().selectedAgentId, 'cid-worker-8', '点击卡片深层子元素必须通过事件委托选中代理');
  assert.ok(host.querySelector('[data-om-collab-inspector="cid-worker-8"]'));

  const closeBtn = host.querySelector('[data-om-collab-inspector-close="true"]');
  assert.equal(closeBtn.listenerCount(), 0);
  closeBtn.click();
  assert.equal(ctrl.getState().selectedAgentId, null);

  const worker5Card = host.querySelector('[data-om-collab-node="cid-worker-5"]');
  worker5Card.dispatchEvent({ type: 'keydown', key: 'Enter', target: worker5Card });
  assert.equal(ctrl.getState().selectedAgentId, 'cid-worker-5');

  host.querySelector('[data-om-collab-subtab="board"]').click();
  const firstEventRow = host.querySelector('[data-om-collab-event-row]');
  assert.ok(firstEventRow);
  firstEventRow.click();
  assert.ok(ctrl.getState().selectedEventId);

  for (let r = 3; r <= 14; r += 1) {
    ctrl.update(buildLargeSquadPayload({ sessionId: 'sess-alpha', subagentCount: 60, rev: r }), {
      lang: 'zh-CN',
      theme: 'dark',
      active: true
    });
    assert.ok(ctrl.getState().cacheSize <= 8, `有界快照缓存容量不得超过 8，实际 ${ctrl.getState().cacheSize}`);
  }

  const scrollRoot = host.querySelector('[data-om-view-scroll="collab"]');
  scrollRoot.scrollTop = 190;
  const sessionBetaPayload = buildLargeSquadPayload({ sessionId: 'sess-beta', subagentCount: 12, rev: 1 });
  ctrl.update(sessionBetaPayload, { lang: 'zh-CN', theme: 'dark', active: true });
  assert.equal(ctrl.getState().sessionKey, 'sess-beta');
  assert.equal(ctrl.getState().selectedAgentId, null, '切换会话时必须重置旧会话选中的子代理');
  assert.equal(ctrl.getState().selectedEventId, null, '切换会话时必须重置旧会话选中的事件');
  assert.equal(ctrl.getState().cacheSize, 1, '切换会话时必须清理旧会话缓存条目');
  assert.equal(scrollRoot.scrollTop, 0);

  assert.equal(env.win.getActiveResizeObserverCount(), 1);
  ctrl.cleanup();
  assert.equal(env.win.getActiveResizeObserverCount(), 0, '销毁面板时必须断开 ResizeObserver');
  assert.equal(ctrl.getState().hasResizeObserver, false);
  assert.equal(ctrl.getState().cacheSize, 0, '销毁面板时必须清空有界缓存');
  assert.equal(scrollRoot.listenerCount(), 0, '销毁面板时必须移除容器级委托监听器');
  assert.equal(env.doc.docListenerCount(), 0);
  assert.equal(env.win.winListenerCount(), 0);
});

test('W45-4 真实 Chromium E2E：45 轮(第 33 轮+1px 微差)/120 轮 Turn Clips 零半截残字与窄块悬停浮窗 + 64 代理编队 < 1.5ms 短路、多语切换与 0x0 ResizeObserver 自动补绘', { timeout: 60000 }, async (t) => {
  const browserBin = findBrowserExecutable();
  if (!browserBin) {
    t.skip('未检测到本机 Chromium/Chrome/Edge 可执行文件');
    return;
  }

  const i18nScript = buildInlineI18nScript();
  const xrayScript = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'kernel-xray.js'), 'utf8');
  const traceScript = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'execution-trace.js'), 'utf8');
  const collabScript = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'agent-collab-hub.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>W45 Trace Turn Clips & Collab Hub Perf E2E</title>
<style>
  html, body {
    margin: 0;
    padding: 0;
    background: #141519;
    color: #eceef4;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  #trace-host {
    width: 682px;
    height: 620px;
  }
  #collab-host {
    width: 920px;
    height: 620px;
  }
  #collab-zero-host {
    width: 0px;
    height: 0px;
    overflow: hidden;
  }
</style>
</head>
<body>
  <div id="trace-host"></div>
  <div id="collab-host"></div>
  <div id="collab-zero-host"></div>
  <script>
    (function () {
      const proto = CanvasRenderingContext2D.prototype;
      const origSave = proto.save;
      const origRestore = proto.restore;
      const origBeginPath = proto.beginPath;
      const origRect = proto.rect;
      const origRoundRect = proto.roundRect;
      const origClip = proto.clip;
      const origClearRect = proto.clearRect;
      const origFillText = proto.fillText;
      const stateByCtx = new WeakMap();
      function ensureCtxRec(ctx) {
        let rec = stateByCtx.get(ctx);
        if (!rec) {
          rec = { stack: [{ x: -1e9, y: -1e9, w: 2e9, h: 2e9 }], pendingRect: null, texts: [] };
          stateByCtx.set(ctx, rec);
        }
        return rec;
      }
      proto.save = function () {
        const rec = ensureCtxRec(this);
        rec.stack.push(Object.assign({}, rec.stack[rec.stack.length - 1]));
        return origSave.apply(this, arguments);
      };
      proto.restore = function () {
        const rec = ensureCtxRec(this);
        if (rec.stack.length > 1) rec.stack.pop();
        return origRestore.apply(this, arguments);
      };
      proto.beginPath = function () {
        const rec = ensureCtxRec(this);
        rec.pendingRect = null;
        return origBeginPath.apply(this, arguments);
      };
      proto.rect = function (x, y, w, h) {
        const rec = ensureCtxRec(this);
        rec.pendingRect = { x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
        return origRect.apply(this, arguments);
      };
      if (typeof origRoundRect === 'function') {
        proto.roundRect = function (x, y, w, h) {
          const rec = ensureCtxRec(this);
          rec.pendingRect = { x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
          return origRoundRect.apply(this, arguments);
        };
      }
      proto.clip = function () {
        const rec = ensureCtxRec(this);
        if (rec.pendingRect) {
          const cur = rec.stack[rec.stack.length - 1];
          const x1 = Math.max(cur.x, rec.pendingRect.x);
          const y1 = Math.max(cur.y, rec.pendingRect.y);
          const x2 = Math.min(cur.x + cur.w, rec.pendingRect.x + rec.pendingRect.w);
          const y2 = Math.min(cur.y + cur.h, rec.pendingRect.y + rec.pendingRect.h);
          rec.stack[rec.stack.length - 1] = { x: x1, y: y1, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1) };
        }
        return origClip.apply(this, arguments);
      };
      proto.clearRect = function () {
        const rec = ensureCtxRec(this);
        rec.texts.length = 0;
        return origClearRect.apply(this, arguments);
      };
      proto.fillText = function (text, x, y) {
        const rec = ensureCtxRec(this);
        const str = String(text == null ? '' : text);
        const measuredW = this.measureText(str).width;
        const clipBox = rec.stack[rec.stack.length - 1];
        rec.texts.push({
          text: str,
          x: Number(x),
          y: Number(y),
          width: measuredW,
          clipLeft: clipBox.x,
          clipRight: clipBox.x + clipBox.w,
          clipTop: clipBox.y,
          clipBottom: clipBox.y + clipBox.h
        });
        return origFillText.apply(this, arguments);
      };
      window.__w45GetCanvasTexts = function (canvasEl) {
        if (!canvasEl) return [];
        const ctx = canvasEl.getContext('2d');
        const rec = stateByCtx.get(ctx);
        return rec ? rec.texts.slice() : [];
      };
    })();
  </script>
  <script src="/i18n.js"></script>
  <script src="/kernel-xray.js"></script>
  <script src="/execution-trace.js"></script>
  <script src="/agent-collab-hub.js"></script>
  <script>
    window.__w45BuildTurnsPayload = function (cfg) {
      const baseMs = 1766000000000;
      const turnCount = cfg.turnCount;
      const stepsPerTurn = cfg.stepsPerTurn || 4;
      const totalMs = cfg.totalSpanSec * 1000;
      const weights = [];
      let wSum = 0;
      for (let i = 0; i < turnCount; i += 1) {
        const w = (i + 1 === cfg.widerTurnIndex) ? (1 + (cfg.widerExtraRatio || 0.04)) : 1;
        weights.push(w);
        wSum += w;
      }
      const nodes = [];
      let cursor = 0;
      let stepSeq = 1;
      for (let t = 0; t < turnCount; t += 1) {
        const turnIndex = t + 1;
        const slot = (weights[t] / wSum) * totalMs;
        const span = Math.max(40, slot - Math.min(180, slot * 0.02));
        const perStep = span / stepsPerTurn;
        for (let s = 0; s < stepsPerTurn; s += 1) {
          const stMs = Math.round(baseMs + cursor + s * perStep);
          const dur = s === stepsPerTurn - 1 ? Math.max(20, span - s * perStep) : Math.max(20, perStep * 0.85);
          const edMs = Math.max(stMs + 10, Math.round(stMs + dur));
          nodes.push({
            id: 'e2e-t' + turnIndex + '-s' + (s + 1),
            turnIndex: turnIndex,
            stepIndex: stepSeq++,
            category: s === 0 ? 'thinking' : (s === 1 ? 'file_read' : (s === 2 ? 'command' : 'assistant')),
            label: s === 0 ? 'Model Thinking' : (s === 1 ? 'read_file' : (s === 2 ? 'run_command' : 'Assistant Output')),
            filePath: s === 1 ? ('src/f_' + (turnIndex % 10) + '.js') : '',
            startMs: stMs,
            endMs: edMs,
            durationSec: Number(((edMs - stMs) / 1000).toFixed(3)),
            inputTokens: 1800,
            cacheReadTokens: 14000,
            outputTokens: 250,
            tokens: 16050,
            costUsd: 0.005,
            status: 'ok',
            summary: 'Turn ' + turnIndex + ' step ' + (s + 1)
          });
        }
        cursor += slot;
      }
      return {
        route: cfg.route,
        modelLabel: 'Gemini Carbon',
        executionTrace: { totalSpanSec: cfg.totalSpanSec, nodes: nodes },
        contextChangeEvents: []
      };
    };

    window.__w45BuildSquadPayload = function (subCount, rev) {
      const baseTs = 1766100000000 + rev * 1000;
      const subagents = [];
      for (let i = 1; i <= subCount; i += 1) {
        subagents.push({
          id: 'sub-' + i,
          childCid: 'cid-e2e-' + i,
          role: i % 2 === 0 ? 'researcher' : 'implementer',
          title: 'Agent #' + i,
          status: i % 4 === 0 ? 'running' : 'completed',
          modelLabel: 'Gemini Carbon',
          totalTokens: 18000 + i * 250 + rev * 10,
          inputTokens: 5000 + i * 50,
          cacheWriteTokens: 2000,
          cacheReadTokens: 9000 + i * 150,
          outputTokens: 2000 + i * 50,
          turnCount: 3,
          callCount: 7,
          messageCount: 4,
          durationSec: 22,
          lastMessageAtMs: baseTs + i * 100
        });
      }
      const cross = [];
      const tasks = [];
      const receipts = [];
      for (let k = 1; k <= 70; k += 1) {
        const tid = 'cid-e2e-' + ((k % subCount) + 1);
        cross.push({ stepIndex: k, kind: k % 2 === 0 ? 'delegate' : 'report', role: 'researcher', childCid: tid, status: 'completed', totalTokens: 1500, detail: 'Cross ' + k });
        tasks.push({ id: 'tk-' + k, childCid: tid, role: 'researcher', type: 'impl', status: k % 3 === 0 ? 'in_progress' : 'completed', summary: 'Task ' + k });
        receipts.push({ id: 'rc-' + k, stepIndex: k, kind: 'report', status: 'completed', fromAgent: 'researcher', toAgent: 'main', fromAgentId: tid, toAgentId: 'main', summary: 'Receipt ' + k, detail: 'Detail ' + k });
      }
      return {
        sessionId: 'e2e-squad-64',
        sessionTitle: 'E2E 64-Agent Squad',
        latest: { actual: 88000, budget: 200000, modelLabel: 'Gemini Carbon' },
        agentCollabHub: {
          mainAgent: {
            title: 'Main Coordinator',
            status: 'running',
            modelLabel: 'Gemini Carbon',
            totalTokens: 120000,
            inputTokens: 30000,
            cacheWriteTokens: 15000,
            cacheReadTokens: 65000,
            outputTokens: 10000,
            turnCount: 14,
            callCount: 52
          },
          subagents: subagents,
          delegatedTasks: tasks,
          collaborationTimeline: cross,
          interactionReceipts: receipts
        }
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
    if (req.url === '/agent-collab-hub.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(collabScript);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const cdpPort = 24600 + Math.floor(Math.random() * 4000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w45-e2e-'));
  const chromeProc = spawn(browserBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1980,960',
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

    const waitDeadline = Date.now() + 8000;
    while (Date.now() < waitDeadline) {
      const ready = await cdp.evaluate(`typeof window.renderExecutionTraceInto === 'function' && typeof window.renderAgentCollabInto === 'function'`);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    const traceCheckResult = await cdp.evaluate(`(async () => {
      const host = document.getElementById('trace-host');
      const payload45 = window.__w45BuildTurnsPayload({
        route: 'e2e-45turns-3h',
        totalSpanSec: 10800,
        turnCount: 45,
        stepsPerTurn: 4,
        widerTurnIndex: 33,
        widerExtraRatio: 0.045
      });
      const payload120 = window.__w45BuildTurnsPayload({
        route: 'e2e-120turns-4h',
        totalSpanSec: 14400,
        turnCount: 120,
        stepsPerTurn: 3,
        widerTurnIndex: 108,
        widerExtraRatio: 0.06
      });

      const widths = [682, 1180, 1620, 1900, 2600];
      const reports = [];
      let ctrl = null;

      for (const w of widths) {
        host.style.width = w + 'px';
        if (!ctrl) {
          ctrl = window.renderExecutionTraceInto(host, payload45, { lang: 'en', theme: 'dark', active: true });
        } else {
          ctrl.update(payload45, { lang: 'en', theme: 'dark', active: true, force: true });
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const st = ctrl.getState();
        const boxes = st.turnClipBoxes || [];
        const clippedViolations = [];
        for (const b of boxes) {
          if (b.labelMode !== 'none' && b.labelText) {
            const canvas = document.createElement('canvas');
            const mctx = canvas.getContext('2d');
            mctx.font = '500 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            const realW = mctx.measureText(b.labelText).width;
            if (b.padLeft + realW > b.w - 2) {
              clippedViolations.push({ turn: b.turn, text: b.labelText, realW, boxW: b.w, padLeft: b.padLeft });
            }
            if (/^Turn\\s+\\d+$/.test(b.labelText) && String(b.turn) !== b.labelText.replace(/^Turn\\s+/, '')) {
              clippedViolations.push({ turn: b.turn, text: b.labelText, mismatch: true });
            }
          }
        }
        reports.push({
          hostWidth: w,
          turnCount: boxes.length,
          modes: Array.from(new Set(boxes.map((x) => x.labelMode))),
          sample33: boxes.find((x) => x.turn === 33),
          clippedViolations
        });
      }

      host.style.width = '682px';
      ctrl.update(payload45, { lang: 'en', theme: 'dark', active: true, force: true });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const fgCanvas = host.querySelector('canvas');
      const rect = fgCanvas.getBoundingClientRect();
      const clip33 = ctrl.getState().turnClipBoxes.find((x) => x.turn === 33);
      fgCanvas.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        clientX: rect.left + clip33.x + clip33.w / 2,
        clientY: rect.top + clip33.y + clip33.h / 2
      }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const tip = host.querySelector('[data-om-tl-hover-tip="true"]');
      const hoverTipVisible = Boolean(tip && !tip.hidden);
      const hoverTipText = tip ? tip.textContent : '';

      host.style.width = '980px';
      ctrl.update(payload120, { lang: 'en', theme: 'dark', active: true, force: true });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const boxes120 = ctrl.getState().turnClipBoxes || [];
      const violations120 = boxes120.filter((b) => b.labelMode !== 'none' && (b.padLeft + b.textPx > b.w - 2));

      ctrl.cleanup();
      return { reports, hoverTipVisible, hoverTipText, count120: boxes120.length, violations120 };
    })()`);

    for (const rep of traceCheckResult.reports) {
      assert.equal(rep.turnCount, 45);
      assert.deepEqual(rep.clippedViolations, [], `宽度 ${rep.hostWidth}px 下 Turn Clips 必须零半截裁剪`);
      if (rep.hostWidth === 682) {
        assert.deepEqual(rep.modes, ['none']);
      }
      if (rep.hostWidth === 1900) {
        assert.equal(rep.sample33.labelMode, 'compact');
        assert.equal(rep.sample33.labelText, 'T33');
      }
    }
    assert.equal(traceCheckResult.hoverTipVisible, true, '真实 Chromium 下窄色块悬停必须弹出轮次详情浮窗');
    assert.ok(traceCheckResult.hoverTipText.includes('Turn #33'));
    assert.equal(traceCheckResult.count120, 120);
    assert.deepEqual(traceCheckResult.violations120, []);

    const collabPerfResult = await cdp.evaluate(`(async () => {
      const host = document.getElementById('collab-host');
      const payload = window.__w45BuildSquadPayload(63, 1);
      const ctrl = window.renderAgentCollabInto(host, payload, {
        lang: 'zh-CN',
        theme: 'dark',
        initialSubTab: 'members',
        active: true
      });
      const scrollRoot = host.querySelector('[data-om-view-scroll="collab"]');
      scrollRoot.scrollTop = 165;
      const beforeCards = Array.from(host.querySelectorAll('.om-collab-node'));

      const pollCopy = JSON.parse(JSON.stringify(payload));
      for (let w = 0; w < 3; w += 1) ctrl.update(pollCopy, { lang: 'zh-CN', theme: 'dark', active: true });
      const rBefore = ctrl.getState().renderCount;
      const sBefore = ctrl.getState().skipCount;
      const loops = 30;
      const t0 = performance.now();
      for (let i = 0; i < loops; i += 1) {
        ctrl.update(pollCopy, { lang: 'zh-CN', theme: 'dark', active: true });
      }
      const avgPollMs = (performance.now() - t0) / loops;
      const afterCards = Array.from(host.querySelectorAll('.om-collab-node'));
      const sameNodeRefs = beforeCards.length === 64
        && afterCards.length === 64
        && beforeCards.every((el, idx) => el === afterCards[idx]);
      const preservedScrollTop = scrollRoot.scrollTop;
      const renderDelta = ctrl.getState().renderCount - rBefore;
      const skipDelta = ctrl.getState().skipCount - sBefore;

      ctrl.update(pollCopy, { lang: 'en', theme: 'dark', active: true });
      host.querySelector('[data-om-collab-subtab="overview"]').click();
      const enTitle = host.querySelector('.om-collab-banner-title').textContent;

      ctrl.update(pollCopy, { lang: 'ja', theme: 'light', active: true });
      const jaTitle = host.querySelector('.om-collab-banner-title').textContent;
      const lightThemeAttr = scrollRoot.getAttribute('data-om-theme');
      ctrl.cleanup();

      const zeroHost = document.getElementById('collab-zero-host');
      const zeroCtrl = window.renderAgentCollabInto(zeroHost, payload, {
        lang: 'en',
        theme: 'dark',
        initialSubTab: 'members',
        active: true
      });
      const zeroInitialRenders = zeroCtrl.getState().renderCount;
      const zeroHiddenSkips = zeroCtrl.getState().hiddenSkipCount;

      zeroHost.style.width = '760px';
      zeroHost.style.height = '520px';
      await new Promise((r) => setTimeout(r, 120));
      const restoredRenders = zeroCtrl.getState().renderCount;
      const restoredCardCount = zeroHost.querySelectorAll('.om-collab-node').length;
      zeroCtrl.cleanup();

      return {
        avgPollMs,
        sameNodeRefs,
        preservedScrollTop,
        renderDelta,
        skipDelta,
        enTitle,
        jaTitle,
        lightThemeAttr,
        zeroInitialRenders,
        zeroHiddenSkips,
        restoredRenders,
        restoredCardCount
      };
    })()`);

    assert.ok(collabPerfResult.avgPollMs < 1.5, `真实 Chromium 64 代理重复轮询均耗时必须 < 1.5ms，实际 ${collabPerfResult.avgPollMs.toFixed(4)}ms`);
    assert.equal(collabPerfResult.sameNodeRefs, true);
    assert.equal(collabPerfResult.preservedScrollTop, 165);
    assert.equal(collabPerfResult.renderDelta, 0);
    assert.equal(collabPerfResult.skipDelta, 30);
    assert.equal(collabPerfResult.enTitle, 'Multi-Agent Squad');
    assert.equal(/[\u4e00-\u9fff]/.test(collabPerfResult.jaTitle) && collabPerfResult.jaTitle === '多 Agent 编队', false);
    assert.equal(collabPerfResult.lightThemeAttr, 'light');
    assert.equal(collabPerfResult.zeroInitialRenders, 0, '真实 Chromium 0x0 宿主初始应跳过重型渲染');
    assert.equal(collabPerfResult.zeroHiddenSkips, 1);
    assert.equal(collabPerfResult.restoredRenders, 1, '真实 Chromium ResizeObserver 恢复尺寸后必须自动补绘');
    assert.equal(collabPerfResult.restoredCardCount, 64);
    assert.deepEqual(cdp.exceptions, [], '真实 Chromium 全程必须零未捕获异常');
  } finally {
    if (cdp) cdp.close();
    try { chromeProc.kill(); } catch {}
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
});

test('W45-5 词法扫描 0 普通注释红线门禁：execution-trace.js、agent-collab-hub.js 与新建测试文件普通注释数 === 0', () => {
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

  const collabCode = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'agent-collab-hub.js'), 'utf8');
  const collabComments = scanJsAndMarkupOrdinaryComments(collabCode, false);
  assert.equal(
    collabComments.length,
    0,
    `agent-collab-hub.js 普通注释数必须 === 0，实际检出: ${JSON.stringify(collabComments)}`
  );
});
