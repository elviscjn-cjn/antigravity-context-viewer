'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const AGModelSpeedCompare = require('../src/renderer/model-speed-compare');

const ROOT = path.resolve(__dirname, '..');
const QUOTA_BOARD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-board.js'), 'utf8');
const SPEED_COMPARE_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'model-speed-compare.js'), 'utf8');

function createInteractiveDomEnv(opts = {}) {
  let nowMs = Number(opts.startMs) || 1000;
  let nextRafId = 1;
  let nextTimerId = 1;
  let nextIntervalId = 1;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const intervalQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const resizeObservers = [];
  const stats = {
    rafScheduled: 0,
    rafCanceled: 0,
    intervalScheduled: 0,
    intervalCanceled: 0,
    getComputedStyleCalls: 0,
    rectCalls: 0,
    rectCallsByEl: new WeakMap()
  };

  function validateCssSelectorOrThrow(sel) {
    const str = String(sel || '');
    const attrPattern = /\[([^\]=]+)="([^"]*)"\]/g;
    let remaining = str;
    let m;
    while ((m = attrPattern.exec(str)) !== null) {
      remaining = remaining.replace(m[0], '');
    }
    if (/["'\\]/.test(remaining)) {
      const err = new SyntaxError(`Invalid CSS selector: ${str}`);
      throw err;
    }
    let brackets = 0;
    let parens = 0;
    for (let i = 0; i < str.length; i += 1) {
      const ch = str[i];
      if (ch === '[') brackets += 1;
      else if (ch === ']') brackets -= 1;
      else if (ch === '(') parens += 1;
      else if (ch === ')') parens -= 1;
      if (brackets < 0 || parens < 0) {
        throw new SyntaxError(`Unbalanced selector: ${str}`);
      }
    }
    if (brackets !== 0 || parens !== 0) {
      throw new SyntaxError(`Unclosed selector: ${str}`);
    }
  }

  function decodeHtmlEntities(raw) {
    return String(raw || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function parseHtmlFragment(html, ownerDoc) {
    const roots = [];
    const stack = [];
    const tokenRe = /<\/?([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(['input', 'br', 'hr', 'img', 'path', 'line', 'circle', 'rect', 'stop']);
    let match;
    while ((match = tokenRe.exec(String(html || ''))) !== null) {
      const full = match[0];
      if (match[3] !== undefined) {
        const text = decodeHtmlEntities(match[3]);
        if (stack.length > 0 && text) {
          stack[stack.length - 1]._text += text;
        }
        continue;
      }
      const tagName = match[1];
      const attrPart = match[2] || '';
      const isClose = full.startsWith('</');
      const isSelfClose = full.endsWith('/>') || voidTags.has(tagName.toLowerCase());
      if (isClose) {
        for (let i = stack.length - 1; i >= 0; i -= 1) {
          if (stack[i].tagName.toLowerCase() === tagName.toLowerCase()) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const node = makeEl(tagName, ownerDoc);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrPart)) !== null) {
        const k = am[1];
        const rawVal = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
        const val = decodeHtmlEntities(rawVal);
        if (k === 'style') {
          for (const part of val.split(';')) {
            const idx = part.indexOf(':');
            if (idx > 0) {
              const prop = part.slice(0, idx).trim();
              const pval = part.slice(idx + 1).trim();
              node.style.setProperty(prop, pval);
            }
          }
        } else {
          node.setAttribute(k, val);
        }
      }
      if (stack.length > 0) {
        stack[stack.length - 1].appendChild(node);
      } else {
        roots.push(node);
      }
      if (!isSelfClose) {
        stack.push(node);
      }
    }
    return roots;
  }

  function makeStyleObj() {
    const props = new Map();
    return new Proxy({
      cssText: '',
      setProperty(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        props.set(key, val);
        this[key] = val;
        const camel = key.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (camel !== key) this[camel] = val;
      },
      getPropertyValue(k) {
        return props.has(String(k)) ? props.get(String(k)) : (this[k] || '');
      },
      removeProperty(k) {
        props.delete(String(k));
        delete this[k];
      }
    }, {
      set(target, prop, value) {
        target[prop] = value;
        if (typeof prop === 'string') props.set(prop, String(value ?? ''));
        return true;
      }
    });
  }

  function propagateConnect(node, connected) {
    node.isConnected = connected;
    for (const ch of node.children || []) {
      propagateConnect(ch, connected);
    }
  }

  function matchSimpleSelector(node, sel) {
    const s = String(sel || '').trim();
    if (!s) return false;
    if (s.startsWith('#')) return node.id === s.slice(1);
    if (s.startsWith('.')) {
      return s.slice(1).split('.').every((cls) => node.classList.contains(cls));
    }
    const attrMatch = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (attrMatch) {
      const attrName = attrMatch[1];
      if (attrMatch[2] === undefined) {
        if (attrName === 'hidden') return node.hidden === true || node.hasAttribute('hidden');
        return node.hasAttribute(attrName);
      }
      return node.getAttribute(attrName) === attrMatch[2];
    }
    const tagCls = s.match(/^([a-zA-Z0-9-]+)((?:\.[a-zA-Z0-9_-]+)+)$/);
    if (tagCls) {
      return node.tagName.toLowerCase() === tagCls[1].toLowerCase()
        && tagCls[2].slice(1).split('.').every((cls) => node.classList.contains(cls));
    }
    return node.tagName.toLowerCase() === s.toLowerCase();
  }

  function makeEl(tag, ownerDoc) {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const children = [];
    const style = makeStyleObj();
    let customRect = null;

    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: ownerDoc,
      parentNode: null,
      get parentElement() { return this.parentNode; },
      children,
      style,
      dataset: {},
      hidden: false,
      disabled: false,
      isConnected: false,
      value: '',
      title: '',
      type: '',
      clientWidth: 820,
      clientHeight: 360,
      _text: '',
      _html: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const val = String(v || '');
        attrs.set('id', val);
        if (val) ownerDoc._byId.set(val, el);
      },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        for (const tok of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(tok);
      },
      classList: {
        add(...cs) { for (const c of cs) if (c) classSet.add(c); },
        remove(...cs) { for (const c of cs) classSet.delete(c); },
        contains(c) { return classSet.has(c); },
        toggle(c, force) {
          if (force === undefined) {
            if (classSet.has(c)) { classSet.delete(c); return false; }
            classSet.add(c);
            return true;
          }
          if (force) classSet.add(c); else classSet.delete(c);
          return Boolean(force);
        }
      },
      get firstChild() { return children[0] || null; },
      get textContent() {
        if (!children.length) return el._text;
        return el._text + children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el._text = String(v ?? '');
        for (const c of children) {
          c.parentNode = null;
          propagateConnect(c, false);
        }
        children.length = 0;
      },
      get innerHTML() { return el._html; },
      set innerHTML(v) {
        el._html = String(v ?? '');
        for (const c of children) {
          c.parentNode = null;
          propagateConnect(c, false);
        }
        children.length = 0;
        el._text = '';
        const parsed = parseHtmlFragment(el._html, ownerDoc);
        for (const n of parsed) el.appendChild(n);
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id' && val) ownerDoc._byId.set(val, el);
        if (key === 'class') el.className = val;
        if (key === 'hidden') el.hidden = true;
        if (key === 'value') el.value = val;
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'hidden' && el.hidden) return attrs.has('hidden') ? attrs.get('hidden') : '';
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        const key = String(k);
        if (key === 'hidden' && el.hidden) return true;
        return attrs.has(key);
      },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key === 'hidden') el.hidden = false;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== el) {
          child.parentNode.removeChild(child);
        }
        child.parentNode = el;
        children.push(child);
        propagateConnect(child, el.isConnected);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
          propagateConnect(child, false);
        }
        return child;
      },
      replaceChildren(...nodes) {
        for (const c of children.slice()) el.removeChild(c);
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentNode) el.parentNode.removeChild(el);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const event = {
          type: ev.type,
          target: ev.target || el,
          stopped: false,
          defaultPrevented: false,
          stopPropagation() { this.stopped = true; },
          preventDefault() { this.defaultPrevented = true; },
          ...ev
        };
        const list = listeners.get(event.type);
        if (list) for (const fn of Array.from(list)) fn(event);
        if (!event.stopped && event.bubbles !== false && el.parentNode && typeof el.parentNode.dispatchEvent === 'function') {
          el.parentNode.dispatchEvent(event);
        }
        return event;
      },
      click() {
        return el.dispatchEvent({ type: 'click' });
      },
      focus() { ownerDoc.activeElement = el; },
      blur() {},
      contains(target) {
        if (!target) return false;
        if (target === el) return true;
        return children.some((c) => c.contains?.(target));
      },
      matches(sel) {
        validateCssSelectorOrThrow(sel);
        const parts = String(sel || '').split(',').map((p) => p.trim()).filter(Boolean);
        return parts.some((p) => matchSimpleSelector(el, p));
      },
      closest(sel) {
        validateCssSelectorOrThrow(sel);
        const parts = String(sel || '').split(',').map((p) => p.trim()).filter(Boolean);
        let cur = el;
        while (cur) {
          if (parts.some((p) => matchSimpleSelector(cur, p))) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        validateCssSelectorOrThrow(sel);
        const results = [];
        const groups = String(sel || '').split(',').map((p) => p.trim()).filter(Boolean);
        const matchesChain = (node, chain) => {
          const parts = chain.split(/\s+/).filter(Boolean);
          if (!parts.length) return false;
          if (!matchSimpleSelector(node, parts[parts.length - 1])) return false;
          let cur = node.parentElement;
          for (let idx = parts.length - 2; idx >= 0; idx -= 1) {
            while (cur && !matchSimpleSelector(cur, parts[idx])) {
              cur = cur.parentElement;
            }
            if (!cur) return false;
            cur = cur.parentElement;
          }
          return true;
        };
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (groups.some((g) => matchesChain(ch, g))) results.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return results;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      setMockRect(rect) {
        customRect = rect;
      },
      getBoundingClientRect() {
        stats.rectCalls += 1;
        stats.rectCallsByEl.set(el, (stats.rectCallsByEl.get(el) || 0) + 1);
        if (customRect) return { ...customRect };
        return { left: 0, top: 0, right: 820, bottom: 360, width: 820, height: 360 };
      }
    };
    return el;
  }

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = new Set();
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe(target) {
      this.targets.add(target);
    }
    disconnect() {
      this.disconnected = true;
      this.targets.clear();
    }
    trigger() {
      if (!this.disconnected) this._cb([]);
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    _byId: new Map(),
    createElement(tag) { return makeEl(tag, doc); },
    createElementNS(_ns, tag) { return makeEl(tag, doc); },
    getElementById(id) { return doc._byId.get(String(id)) || null; },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };

  doc.documentElement = makeEl('html', doc);
  doc.documentElement.isConnected = true;
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 860,
    performance: { now: () => nowMs },
    ResizeObserver: MockResizeObserver,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle(el) {
      stats.getComputedStyleCalls += 1;
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        backgroundColor: 'rgb(24, 24, 28)',
        getPropertyValue: () => ''
      };
    },
    requestAnimationFrame(cb) {
      stats.rafScheduled += 1;
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafQueue.delete(id)) stats.rafCanceled += 1;
    },
    setTimeout(cb, delay) {
      const id = nextTimerId++;
      timerQueue.set(id, { cb, at: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      timerQueue.delete(id);
    },
    setInterval(cb, delay) {
      stats.intervalScheduled += 1;
      const id = nextIntervalId++;
      const step = Math.max(1, Number(delay) || 16);
      intervalQueue.set(id, { cb, step, nextAt: nowMs + step });
      return id;
    },
    clearInterval(id) {
      if (intervalQueue.delete(id)) stats.intervalCanceled += 1;
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };
  doc.defaultView = win;

  function stepClock(deltaMs, frameStepMs = 16) {
    const end = nowMs + deltaMs;
    while (nowMs < end) {
      nowMs = Math.min(end, nowMs + frameStepMs);
      for (const [id, item] of Array.from(timerQueue.entries())) {
        if (item.at <= nowMs) {
          timerQueue.delete(id);
          item.cb();
        }
      }
      for (const [id, item] of Array.from(intervalQueue.entries())) {
        if (!intervalQueue.has(id)) continue;
        if (item.nextAt <= nowMs) {
          item.nextAt = nowMs + item.step;
          item.cb();
        }
      }
      const pending = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of pending) cb(nowMs);
    }
  }

  function triggerResizeObservers() {
    for (const ro of resizeObservers) ro.trigger();
  }

  function setDocVisibility(state) {
    doc.visibilityState = state;
    doc.hidden = state === 'hidden';
    doc.dispatchEvent({ type: 'visibilitychange' });
  }

  return {
    doc,
    win,
    rafQueue,
    timerQueue,
    intervalQueue,
    resizeObservers,
    stats,
    stepClock,
    triggerResizeObservers,
    setDocVisibility,
    getNow: () => nowMs
  };
}

function loadQuotaBoardInEnv(env, extra = {}) {
  const openColorPickerCalls = [];
  const sandbox = {
    document: env.doc,
    window: env.win,
    globalThis: null,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    Date,
    RegExp,
    Promise,
    performance: env.win.performance,
    ResizeObserver: env.win.ResizeObserver,
    requestAnimationFrame: (cb) => env.win.requestAnimationFrame(cb),
    cancelAnimationFrame: (id) => env.win.cancelAnimationFrame(id),
    setTimeout: (cb, ms) => env.win.setTimeout(cb, ms),
    clearTimeout: (id) => env.win.clearTimeout(id),
    __AGContextMeterCore: core,
    currentPanelLanguage: 'en',
    t: (k) => k,
    resolveTheme: () => 'dark',
    openColorPicker: (slotKey, anchor, title) => openColorPickerCalls.push({ slotKey, anchor, title }),
    formatCountdownMsCompact: () => '1h 20m',
    formatQuotaWindowTitle: (b) => String(b?.windowKey || '5h'),
    ...extra
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    QUOTA_BOARD_SRC + '\nthis.__exports = { qbIsDocumentHidden, buildQuotaBoardItemsFromView, createQuotaBoardController, QUOTA_BOARD_MOTION_CSS };',
    sandbox
  );
  return { ...sandbox.__exports, openColorPickerCalls };
}

function makeQuotaSampleView(nowMs) {
  return {
    accountScopeKey: 'acct_perf_001',
    currentModel: { poolKey: 'shared_gemini_main' },
    pools: [
      {
        poolKey: 'shared_gemini_main',
        models: ['gemini-4-neon-high'],
        buckets: [
          { bucketId: 'gemini_weekly', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.82, hasResetTime: true, resetAtMs: nowMs + 86400000 },
          { bucketId: 'gemini_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.64, hasResetTime: true, resetAtMs: nowMs + 7200000 }
        ]
      }
    ]
  };
}

function makeSpeedRecordsWithModels(modelSpecs, includeAgentSessions = false) {
  const records = [];
  let seq = 0;
  for (const sp of modelSpecs) {
    const count = sp.count || 12;
    for (let i = 0; i < count; i += 1) {
      const tps = Number((sp.tps * (1 + ((i % 3) - 1) * 0.05)).toFixed(1));
      const ttft = Number((sp.ttft * (1 + ((i % 3) - 1) * 0.05)).toFixed(2));
      const outTok = 400 + (i % 3) * 150;
      const streamingSec = Number((outTok / tps).toFixed(3));
      const durationSec = Number((ttft + streamingSec).toFixed(3));
      const sessionIdx = Math.floor(i / 4);
      records.push({
        callId: `rec-${++seq}`,
        source: 'desktop',
        accountScopeKey: 'acct_main',
        cascadeId: includeAgentSessions ? `sess-${sp.key}-${sessionIdx}` : undefined,
        stepIndex: includeAgentSessions ? ((i % 4) + 1) : undefined,
        model: sp.name,
        modelKey: sp.key,
        modelLabel: sp.name,
        effort: sp.effort || 'High',
        date: `2026-12-${String(1 + (i % 10)).padStart(2, '0')}`,
        timestamp: Date.parse(`2026-12-${String(1 + (i % 10)).padStart(2, '0')}T09:${String(i).padStart(2, '0')}:00Z`),
        inputTokens: 1600,
        cacheReadTokens: 2000,
        outputTokens: outTok,
        responseTokens: outTok,
        thinkingTokens: 80,
        ttftSec: ttft,
        streamingSec,
        durationSec,
        streamingTps: tps,
        tps: Number((outTok / durationSec).toFixed(1)),
        costUSD: 0.002,
        isPriced: true
      });
    }
  }
  return records;
}

test('R3-09: qbIsDocumentHidden detects disconnected root, deep collapsed/hidden ancestors, and zero-rect hidden state', () => {
  const env = createInteractiveDomEnv();
  const qb = loadQuotaBoardInEnv(env);

  const chain = [];
  let parent = env.doc.body;
  for (let i = 0; i < 9; i += 1) {
    const wrap = env.doc.createElement('div');
    parent.appendChild(wrap);
    chain.push(wrap);
    parent = wrap;
  }
  const boardEl = env.doc.createElement('div');
  parent.appendChild(boardEl);

  assert.equal(qb.qbIsDocumentHidden(boardEl), false);

  env.setDocVisibility('hidden');
  assert.equal(qb.qbIsDocumentHidden(boardEl), true);
  env.setDocVisibility('visible');
  assert.equal(qb.qbIsDocumentHidden(boardEl), false);

  chain[0].setAttribute('data-collapsed', 'true');
  assert.equal(qb.qbIsDocumentHidden(boardEl), true);
  chain[0].removeAttribute('data-collapsed');
  assert.equal(qb.qbIsDocumentHidden(boardEl), false);

  chain[1].setAttribute('aria-hidden', 'true');
  assert.equal(qb.qbIsDocumentHidden(boardEl), true);
  chain[1].removeAttribute('aria-hidden');
  assert.equal(qb.qbIsDocumentHidden(boardEl), false);

  chain[0].setAttribute('hidden', '');
  assert.equal(qb.qbIsDocumentHidden(boardEl), true);
  chain[0].removeAttribute('hidden');
  assert.equal(qb.qbIsDocumentHidden(boardEl), false);

  boardEl.setMockRect({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
  assert.equal(qb.qbIsDocumentHidden(boardEl), true);
  boardEl.setMockRect({ left: 0, top: 0, right: 420, bottom: 180, width: 420, height: 180 });
  assert.equal(qb.qbIsDocumentHidden(boardEl), false);

  boardEl.remove();
  assert.equal(boardEl.isConnected, false);
  assert.equal(qb.qbIsDocumentHidden(boardEl), true);
});

test('R3-09: startPendingNetworkScan and tickLiveCountdowns stop rAF idle spin when panel collapses or hides, and resume on visible', async () => {
  const env = createInteractiveDomEnv();
  const qb = loadQuotaBoardInEnv(env);

  const panelWrap = env.doc.createElement('section');
  const boardEl = env.doc.createElement('div');
  panelWrap.appendChild(boardEl);
  env.doc.body.appendChild(panelWrap);

  const nowMs = Date.UTC(2026, 11, 22, 10, 0, 0);
  const spec = qb.buildQuotaBoardItemsFromView(makeQuotaSampleView(nowMs), nowMs, {});
  const ctrl = qb.createQuotaBoardController(boardEl, {});
  ctrl.syncStatic(spec.items, { forceStatic: true });

  const runId = ctrl.beginManualRefreshCycle(1, spec.items);
  env.stepClock(1400, 16);
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(ctrl.getDebugState().phase, 'scan');
  assert.equal(ctrl.getDebugState().activeRafCount, 1);
  assert.equal(env.rafQueue.size, 1);

  panelWrap.setAttribute('data-collapsed', 'true');
  assert.equal(ctrl.tickLiveCountdowns(nowMs + 1000), false);
  assert.equal(ctrl.getDebugState().activeRafCount, 0);
  assert.equal(ctrl.getDebugState().scanPausedByHidden, true);
  assert.equal(env.rafQueue.size, 0);

  const rafBeforeCollapsedIdle = env.stats.rafScheduled;
  env.stepClock(600, 16);
  assert.equal(env.stats.rafScheduled, rafBeforeCollapsedIdle);
  assert.equal(env.rafQueue.size, 0);

  panelWrap.removeAttribute('data-collapsed');
  assert.equal(ctrl.tickLiveCountdowns(nowMs + 2000), true);
  assert.equal(ctrl.getDebugState().scanPausedByHidden, false);
  assert.equal(ctrl.getDebugState().activeRafCount, 1);
  assert.equal(env.rafQueue.size, 1);

  env.setDocVisibility('hidden');
  assert.equal(ctrl.getDebugState().activeRafCount, 0);
  assert.equal(ctrl.getDebugState().scanPausedByHidden, true);
  assert.equal(env.rafQueue.size, 0);
  const rafBeforeHiddenTab = env.stats.rafScheduled;
  env.stepClock(480, 16);
  assert.equal(env.stats.rafScheduled, rafBeforeHiddenTab);

  env.setDocVisibility('visible');
  assert.equal(ctrl.getDebugState().scanPausedByHidden, false);
  assert.equal(ctrl.getDebugState().activeRafCount, 1);
  assert.equal(env.rafQueue.size, 1);

  boardEl.setMockRect({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
  env.triggerResizeObservers();
  assert.equal(ctrl.getDebugState().activeRafCount, 0);
  assert.equal(ctrl.getDebugState().scanPausedByHidden, true);
  assert.equal(env.rafQueue.size, 0);

  boardEl.setMockRect({ left: 0, top: 0, right: 420, bottom: 180, width: 420, height: 180 });
  env.triggerResizeObservers();
  assert.equal(ctrl.getDebugState().scanPausedByHidden, false);
  assert.equal(ctrl.getDebugState().activeRafCount, 1);

  ctrl.abortManualRefreshCycle(spec.items);
  assert.equal(ctrl.getDebugState().activeRafCount, 0);
  assert.equal(env.rafQueue.size, 0);

  ctrl.destroy();
  assert.equal(env.resizeObservers.every((ro) => ro.disconnected), true);
  assert.ok(runId > 0);
});

test('R3-09: colorDot removes pointerdown pickedByPointer lock so keyboard click after pointer drag-out works, and .row-top sets min-width: 0', () => {
  assert.equal(/\bpickedByPointer\b/.test(QUOTA_BOARD_SRC), false);

  const env = createInteractiveDomEnv();
  const qb = loadQuotaBoardInEnv(env);
  const boardEl = env.doc.createElement('div');
  env.doc.body.appendChild(boardEl);

  const nowMs = Date.UTC(2026, 11, 22, 10, 0, 0);
  const spec = qb.buildQuotaBoardItemsFromView(makeQuotaSampleView(nowMs), nowMs, {});
  const ctrl = qb.createQuotaBoardController(boardEl, {});
  ctrl.syncStatic(spec.items, { forceStatic: true });

  const dot = boardEl.querySelector('.row-color-dot');
  assert.ok(dot);
  dot.dispatchEvent({ type: 'pointerdown' });
  assert.equal(qb.openColorPickerCalls.length, 0);

  dot.click();
  assert.equal(qb.openColorPickerCalls.length, 1);

  dot.click();
  assert.equal(qb.openColorPickerCalls.length, 2);

  const rowTop = boardEl.querySelector('.row-top');
  assert.ok(rowTop);
  assert.equal(rowTop.style.minWidth, '0');
  assert.match(ctrl.getMotionStylesCss(), /\.quota-row\s+\.row-top\s*\{[^}]*min-width\s*:\s*0/);

  ctrl.destroy();
});

test('R3-10: isViewportOrPanelHidden detects ancestors deeper than 6 levels and stops race rAF and watchdog timers', () => {
  const env = createInteractiveDomEnv();
  const ancestors = [];
  let parent = env.doc.body;
  for (let i = 0; i < 9; i += 1) {
    const div = env.doc.createElement('div');
    parent.appendChild(div);
    ancestors.push(div);
    parent = div;
  }
  const containerEl = env.doc.createElement('div');
  parent.appendChild(containerEl);

  const records = makeSpeedRecordsWithModels([
    { name: 'Gemini 4 Neon (High)', key: 'gemini-4-neon', tps: 180, ttft: 1.8 },
    { name: 'Claude Sonnet 4.6 (High)', key: 'claude-sonnet-4.6', tps: 140, ttft: 1.2 }
  ]);

  const cmp = AGModelSpeedCompare.mount(containerEl, {
    document: env.doc,
    window: env.win,
    records,
    lang: 'en',
    theme: 'dark'
  });

  cmp.setView('crossover');
  env.stepClock(64, 16);
  cmp.toggleWaterfallRace();
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, true);
  assert.equal(cmp.getActiveDiagnostics().hasWfRaf, true);
  assert.equal(cmp.getActiveDiagnostics().hasWfWatchdog, true);
  assert.equal(env.rafQueue.size, 1);
  assert.equal(env.intervalQueue.size, 1);

  ancestors[0].setAttribute('data-collapsed', 'true');
  env.stepClock(144, 16);
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfRaf, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfWatchdog, false);
  assert.equal(cmp.getActiveDiagnostics().pausedByVisibility, true);
  assert.equal(env.rafQueue.size, 0);
  assert.equal(env.intervalQueue.size, 0);

  ancestors[0].removeAttribute('data-collapsed');
  cmp.toggleWaterfallRace();
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, true);

  ancestors[1].setAttribute('aria-hidden', 'true');
  env.triggerResizeObservers();
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfRaf, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfWatchdog, false);
  assert.equal(env.rafQueue.size, 0);
  assert.equal(env.intervalQueue.size, 0);

  ancestors[1].removeAttribute('aria-hidden');
  cmp.toggleWaterfallRace();
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, true);

  ancestors[0].setAttribute('hidden', '');
  env.stepClock(144, 16);
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfWatchdog, false);

  cmp.destroy();
  assert.equal(env.rafQueue.size, 0);
  assert.equal(env.intervalQueue.size, 0);
});

test('R3-10: 120ms visibility cache eliminates layout thrashing during race and invalidates immediately on ResizeObserver and visibilitychange', () => {
  const env = createInteractiveDomEnv();
  const outerPanel = env.doc.createElement('div');
  const containerEl = env.doc.createElement('div');
  outerPanel.appendChild(containerEl);
  env.doc.body.appendChild(outerPanel);

  const records = makeSpeedRecordsWithModels([
    { name: 'Gemini 4 Neon (High)', key: 'gemini-4-neon', tps: 185, ttft: 2.1 },
    { name: 'Gemini 4 Carbon (High)', key: 'gemini-4-carbon', tps: 125, ttft: 1.0 }
  ]);

  const cmp = AGModelSpeedCompare.mount(containerEl, {
    document: env.doc,
    window: env.win,
    records,
    lang: 'en',
    theme: 'dark'
  });

  cmp.setView('crossover');
  const wsEl = containerEl.querySelector('[data-spd-workspace]');
  assert.ok(wsEl);

  cmp.toggleWaterfallRace();
  const computedBefore = env.stats.getComputedStyleCalls;
  const wsRectsBefore = env.stats.rectCallsByEl.get(wsEl) || 0;

  env.stepClock(500, 16);

  const computedDelta = env.stats.getComputedStyleCalls - computedBefore;
  const wsRectsDelta = (env.stats.rectCallsByEl.get(wsEl) || 0) - wsRectsBefore;

  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, true);
  assert.ok(wsRectsDelta <= 6, `expected <= 6 wsEl rect reads in 500ms race, got ${wsRectsDelta}`);
  assert.ok(computedDelta <= 12, `expected <= 12 getComputedStyle calls in 500ms race, got ${computedDelta}`);

  outerPanel.setAttribute('data-collapsed', 'true');
  env.triggerResizeObservers();
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfRaf, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfWatchdog, false);

  outerPanel.removeAttribute('data-collapsed');
  cmp.toggleWaterfallRace();
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, true);

  env.setDocVisibility('hidden');
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfRaf, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfWatchdog, false);

  cmp.destroy();
});

test('R3-10: renderAgent resolves rows via querySelectorAll Map without selector injection SyntaxError on hostile model IDs', () => {
  assert.equal(SPEED_COMPARE_SRC.includes('host.querySelector(`[data-agent-row="${r.m.id}"]`)'), false);
  assert.match(SPEED_COMPARE_SRC, /querySelectorAll\(\s*['"]\[data-agent-row\]['"]\s*\)/);

  const env = createInteractiveDomEnv();
  const containerEl = env.doc.createElement('div');
  env.doc.body.appendChild(containerEl);

  const hostileSpecs = [
    { id: 'custom/"gpt-4o"(v2)\\alpha[1]', family: 'Custom GPT-4o', familySlug: 'custom-gpt-4o', tps: 190, ttft: 1.5, count: 16 },
    { id: "ext/'claude-4'(pro)\\beta]", family: 'External Claude 4', familySlug: 'ext-claude-4', tps: 150, ttft: 1.1, count: 16 }
  ];
  const records = [];
  let seq = 0;
  for (const sp of hostileSpecs) {
    for (let i = 0; i < sp.count; i += 1) {
      const outTok = 450;
      const streamingSec = Number((outTok / sp.tps).toFixed(3));
      const durationSec = Number((sp.ttft + streamingSec).toFixed(3));
      records.push({
        callId: `hostile-${++seq}`,
        source: 'desktop',
        accountScopeKey: 'acct_main',
        cascadeId: `sess-${sp.familySlug}-${Math.floor(i / 4)}`,
        stepIndex: (i % 4) + 1,
        id: sp.id,
        family: sp.family,
        familySlug: sp.familySlug,
        tierKey: 'high',
        date: `2026-12-${String(1 + (i % 10)).padStart(2, '0')}`,
        timestamp: Date.parse(`2026-12-${String(1 + (i % 10)).padStart(2, '0')}T09:${String(i).padStart(2, '0')}:00Z`),
        inputTokens: 1600,
        cacheReadTokens: 2000,
        outputTokens: outTok,
        responseTokens: outTok,
        thinkingTokens: 80,
        ttftSec: sp.ttft,
        streamingSec,
        durationSec,
        streamingTps: sp.tps,
        tps: Number((outTok / durationSec).toFixed(1)),
        costUSD: 0.002,
        isPriced: true
      });
    }
  }

  const cmp = AGModelSpeedCompare.mount(containerEl, {
    document: env.doc,
    window: env.win,
    records,
    lang: 'en',
    theme: 'dark'
  });

  assert.doesNotThrow(() => cmp.setView('agent'));

  const agentRows = containerEl.querySelectorAll('[data-agent-row]');
  assert.equal(agentRows.length, 2);

  const rowIds = agentRows.map((el) => el.getAttribute('data-agent-row'));
  assert.ok(rowIds.some((id) => id.includes('"') && id.includes('(') && id.includes('\\')));
  assert.ok(rowIds.some((id) => id.includes("'") && id.includes(')') && id.includes(']')));

  for (const rowEl of agentRows) {
    const sessText = rowEl.querySelector('[data-ag-cell="sessions"]').textContent;
    assert.notEqual(sessText, '—');
    assert.notEqual(rowEl.style.display, 'none');
  }

  const slider = containerEl.querySelector('[data-range-key="agentMin"]');
  assert.ok(slider);
  slider.value = '10';
  slider.dispatchEvent({ type: 'input', bubbles: true });
  for (const rowEl of agentRows) {
    assert.equal(rowEl.style.display, 'none');
  }

  slider.value = '2';
  slider.dispatchEvent({ type: 'input', bubbles: true });
  for (const rowEl of agentRows) {
    assert.notEqual(rowEl.style.display, 'none');
  }

  cmp.destroy();
});
