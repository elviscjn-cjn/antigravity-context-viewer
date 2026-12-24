'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const AGModelSpeedCompare = require('../src/renderer/model-speed-compare');

const ROOT = path.resolve(__dirname, '..');
const SPEED_COMPARE_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'model-speed-compare.js'), 'utf8');

function createDomEnv(opts = {}) {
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
    rectCallsByEl: new WeakMap(),
    innerHtmlWritesByEl: new WeakMap(),
    offsetReadsByEl: new WeakMap()
  };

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
        if (stack.length > 0 && text) stack[stack.length - 1]._text += text;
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
            if (idx > 0) node.style.setProperty(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
          }
        } else {
          node.setAttribute(k, val);
        }
      }
      if (stack.length > 0) stack[stack.length - 1].appendChild(node);
      else roots.push(node);
      if (!isSelfClose) stack.push(node);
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
    for (const ch of node.children || []) propagateConnect(ch, connected);
  }

  function matchSimpleSelector(node, sel) {
    const s = String(sel || '').trim();
    if (!s) return false;
    if (s.startsWith('#')) return node.id === s.slice(1);
    if (s.startsWith('.')) return s.slice(1).split('.').every((cls) => node.classList.contains(cls));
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

  function matchesSelector(node, selector) {
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const chain = part.split(/\s+/).filter(Boolean);
      if (chain.length === 1) {
        if (matchSimpleSelector(node, chain[0])) return true;
        continue;
      }
      if (!matchSimpleSelector(node, chain[chain.length - 1])) continue;
      let cur = node.parentNode;
      let idx = chain.length - 2;
      while (cur && idx >= 0) {
        if (matchSimpleSelector(cur, chain[idx])) idx -= 1;
        cur = cur.parentNode;
      }
      if (idx < 0) return true;
    }
    return false;
  }

  function makeEl(tag, ownerDoc) {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const children = [];
    const style = makeStyleObj();
    const capturedPointers = new Set();
    let customRect = null;
    let mockOffsetWidth = 224;
    let mockOffsetHeight = 72;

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
      scrollWidth: 820,
      scrollLeft: 0,
      _text: '',
      _html: '',
      captureLog: [],
      releaseLog: [],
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
      get offsetWidth() {
        stats.offsetReadsByEl.set(el, (stats.offsetReadsByEl.get(el) || 0) + 1);
        return mockOffsetWidth;
      },
      set offsetWidth(v) { mockOffsetWidth = Number(v) || 0; },
      get offsetHeight() {
        stats.offsetReadsByEl.set(el, (stats.offsetReadsByEl.get(el) || 0) + 1);
        return mockOffsetHeight;
      },
      set offsetHeight(v) { mockOffsetHeight = Number(v) || 0; },
      get textContent() {
        if (!children.length) return el._text;
        return el._text + children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        children.length = 0;
        el._text = String(v ?? '');
        el._html = el._text;
      },
      get innerHTML() { return el._html; },
      set innerHTML(v) {
        stats.innerHtmlWritesByEl.set(el, (stats.innerHtmlWritesByEl.get(el) || 0) + 1);
        for (const ch of children) {
          ch.parentNode = null;
          propagateConnect(ch, false);
        }
        children.length = 0;
        el._text = '';
        el._html = String(v ?? '');
        const parsed = parseHtmlFragment(el._html, ownerDoc);
        for (const p of parsed) el.appendChild(p);
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        attrs.set(key, val);
        if (key === 'id' && val) ownerDoc._byId.set(val, el);
        if (key === 'class') el.className = val;
        if (key === 'hidden') el.hidden = true;
        if (key === 'value') el.value = val;
        if (key === 'viewBox') {
          const nums = val.split(/\s+/).map(Number);
          if (nums.length === 4 && nums.every(Number.isFinite)) {
            el.viewBox = { baseVal: { x: nums[0], y: nums[1], width: nums[2], height: nums[3] } };
          }
        }
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className || null;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key === 'hidden') el.hidden = false;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== el) child.parentNode.removeChild(child);
        child.parentNode = el;
        children.push(child);
        if (el.isConnected) propagateConnect(child, true);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = el;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        if (el.isConnected) propagateConnect(child, true);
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
      remove() { if (el.parentNode) el.parentNode.removeChild(el); },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const res = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (matchesSelector(ch, sel)) res.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return res;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const e = ev && typeof ev === 'object' ? ev : { type: String(ev || '') };
        if (!e.target) e.target = el;
        if (typeof e.preventDefault !== 'function') e.preventDefault = () => {};
        if (typeof e.stopPropagation !== 'function') e.stopPropagation = () => {};
        const set = listeners.get(e.type);
        if (set) {
          for (const fn of Array.from(set)) fn(e);
        }
        return true;
      },
      setPointerCapture(pid) {
        capturedPointers.add(pid);
        el.captureLog.push(pid);
      },
      releasePointerCapture(pid) {
        capturedPointers.delete(pid);
        el.releaseLog.push(pid);
      },
      hasPointerCapture(pid) {
        return capturedPointers.has(pid);
      },
      setRect(r) { customRect = r; },
      getBoundingClientRect() {
        stats.rectCallsByEl.set(el, (stats.rectCallsByEl.get(el) || 0) + 1);
        if (customRect) return { ...customRect };
        const w = el.viewBox?.baseVal?.width || el.clientWidth || 820;
        const h = el.viewBox?.baseVal?.height || el.clientHeight || 260;
        return { left: 20, top: 40, right: 20 + w, bottom: 40 + h, width: w, height: h };
      },
      focus() {}
    };
    return el;
  }

  function addMapListener(map, type, fn) {
    if (!map.has(type)) map.set(type, new Set());
    map.get(type).add(fn);
  }
  function removeMapListener(map, type, fn) {
    map.get(type)?.delete(fn);
  }
  function countMapListeners(map, type) {
    if (type) return map.get(type)?.size || 0;
    let total = 0;
    for (const s of map.values()) total += s.size;
    return total;
  }
  function dispatchMapEvent(map, ev) {
    const e = ev && typeof ev === 'object' ? ev : { type: String(ev || '') };
    const set = map.get(e.type);
    if (set) {
      for (const fn of Array.from(set)) fn(e);
    }
  }

  const doc = {
    _byId: new Map(),
    visibilityState: 'visible',
    hidden: false,
    head: null,
    body: null,
    createElement(tag) { return makeEl(tag, doc); },
    getElementById(id) { return doc._byId.get(id) || null; },
    addEventListener(type, fn) { addMapListener(docListeners, type, fn); },
    removeEventListener(type, fn) { removeMapListener(docListeners, type, fn); },
    dispatchEvent(ev) { dispatchMapEvent(docListeners, ev); }
  };
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.head.isConnected = true;
  doc.body.isConnected = true;

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      resizeObservers.push(this);
    }
    observe(t) { this.targets.add(t); }
    unobserve(t) { this.targets.delete(t); }
    disconnect() { this.targets.clear(); }
  }

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    performance: { now: () => nowMs },
    ResizeObserver: MockResizeObserver,
    getComputedStyle(el) {
      return {
        display: el.style.display || 'block',
        visibility: el.style.visibility || 'visible',
        opacity: el.style.opacity || '1'
      };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      stats.rafScheduled += 1;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafQueue.delete(id)) stats.rafCanceled += 1;
    },
    setTimeout(cb, delay = 0) {
      const id = nextTimerId++;
      timerQueue.set(id, { cb, at: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) { timerQueue.delete(id); },
    setInterval(cb, delay = 16) {
      const id = nextIntervalId++;
      stats.intervalScheduled += 1;
      const ms = Math.max(1, Number(delay) || 16);
      intervalQueue.set(id, { cb, delay: ms, nextAt: nowMs + ms });
      return id;
    },
    clearInterval(id) {
      if (intervalQueue.delete(id)) stats.intervalCanceled += 1;
    },
    addEventListener(type, fn) { addMapListener(winListeners, type, fn); },
    removeEventListener(type, fn) { removeMapListener(winListeners, type, fn); },
    dispatchEvent(ev) { dispatchMapEvent(winListeners, ev); }
  };

  function flushRaf(stepMs = 16) {
    nowMs += stepMs;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(nowMs);
    return entries.length;
  }

  function advanceTimeAndRunIntervals(deltaMs) {
    nowMs += deltaMs;
    for (const item of Array.from(intervalQueue.values())) {
      if (nowMs >= item.nextAt) {
        item.nextAt = nowMs + item.delay;
        item.cb();
      }
    }
  }

  function stepClock(totalMs, frameMs = 16) {
    const end = nowMs + totalMs;
    let rafRuns = 0;
    let intervalRuns = 0;
    while (nowMs < end) {
      nowMs = Math.min(end, nowMs + frameMs);
      const rafEntries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of rafEntries) {
        rafRuns += 1;
        cb(nowMs);
      }
      for (const item of Array.from(intervalQueue.values())) {
        if (nowMs >= item.nextAt) {
          item.nextAt = nowMs + item.delay;
          intervalRuns += 1;
          item.cb();
        }
      }
    }
    return { rafRuns, intervalRuns };
  }

  return {
    doc,
    win,
    stats,
    rafQueue,
    intervalQueue,
    flushRaf,
    advanceTimeAndRunIntervals,
    stepClock,
    getNow: () => nowMs,
    getWinListenerCount: (type) => countMapListeners(winListeners, type),
    getDocListenerCount: (type) => countMapListeners(docListeners, type),
    getRectCalls: (el) => stats.rectCallsByEl.get(el) || 0,
    getInnerHtmlWrites: (el) => stats.innerHtmlWritesByEl.get(el) || 0,
    getOffsetReads: (el) => stats.offsetReadsByEl.get(el) || 0
  };
}

function buildSampleRecords(specs) {
  const out = [];
  let seq = 0;
  for (const sp of specs) {
    const count = sp.count || 6;
    for (let i = 0; i < count; i += 1) {
      seq += 1;
      const day = String(1 + (i % 6)).padStart(2, '0');
      const rec = {
        callId: `w11-pro3-${seq}`,
        source: 'desktop',
        accountScopeKey: 'acct_main',
        model: sp.name,
        effort: sp.effort || 'High',
        date: `2026-12-${day}`,
        timestamp: Date.parse(`2026-12-${day}T10:${String(i).padStart(2, '0')}:00Z`),
        inputTokens: 1200,
        outputTokens: 600,
        ttftSec: sp.ttft != null ? sp.ttft : 1.0
      };
      if (sp.streamingTps !== undefined) rec.streamingTps = sp.streamingTps;
      if (sp.tps !== undefined) rec.tps = sp.tps;
      if (sp.costUSD !== undefined) {
        rec.costUSD = sp.costUSD;
        rec.isPriced = true;
      }
      out.push(rec);
    }
  }
  return out;
}

test('R11-05: parseRecordDateAndHour always buckets by local timezone date whenever valid timestamp or created_at exists', () => {
  const ts = Date.parse('2026-12-15T18:30:00Z');
  const expectedLocalDate = AGModelSpeedCompare.formatLocalYmd(new Date(ts));
  const wrongDate = AGModelSpeedCompare.addDaysYmd(expectedLocalDate, -1);

  const normalizedTs = AGModelSpeedCompare.normalizeSpeedCallRecord({
    callId: 'tz-ts-1',
    source: 'desktop',
    model: 'Gemini 4 Neon (High)',
    timestamp: ts,
    date: wrongDate,
    outputTokens: 400,
    ttftSec: 0.9,
    streamingTps: 140,
    tps: 100
  });
  assert.equal(normalizedTs.date, expectedLocalDate);
  assert.equal(normalizedTs.hour, new Date(ts).getHours());

  const normalizedCreatedAt = AGModelSpeedCompare.normalizeSpeedCallRecord({
    callId: 'tz-created-1',
    source: 'desktop',
    model: 'Gemini 4 Neon (High)',
    created_at: '2026-12-15T18:30:00Z',
    date: wrongDate,
    outputTokens: 400,
    ttftSec: 0.9,
    streamingTps: 140,
    tps: 100
  });
  assert.equal(normalizedCreatedAt.date, expectedLocalDate);
  assert.equal(normalizedCreatedAt.hour, new Date(ts).getHours());

  const normalizedFallback = AGModelSpeedCompare.normalizeSpeedCallRecord({
    callId: 'tz-fallback-1',
    source: 'desktop',
    model: 'Gemini 4 Neon (High)',
    date: '2026-12-10',
    hour: 7,
    outputTokens: 400,
    ttftSec: 0.9,
    streamingTps: 140,
    tps: 100
  });
  assert.equal(normalizedFallback.timestamp, null);
  assert.equal(normalizedFallback.date, '2026-12-10');
  assert.equal(normalizedFallback.hour, 7);
});

test('R11-05: renderArena guards empty rows and pool.length < 2 before reading anchor.m without throwing TypeError', () => {
  const fnIdx = SPEED_COMPARE_SRC.indexOf('function renderArena(rows)');
  assert.ok(fnIdx >= 0);
  const fnSlice = SPEED_COMPARE_SRC.slice(fnIdx, fnIdx + 1800);
  const rowsGuardIdx = fnSlice.indexOf('!rows.length');
  const poolGuardIdx = fnSlice.indexOf('pool.length < 2');
  const anchorReadIdx = fnSlice.indexOf('anchor.m');
  assert.ok(rowsGuardIdx >= 0 && rowsGuardIdx < anchorReadIdx);
  assert.ok(poolGuardIdx >= 0 && poolGuardIdx < anchorReadIdx);

  const env = createDomEnv();
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const singleModelRecords = buildSampleRecords([
    { name: 'Gemini 4 Neon (High)', streamingTps: 160, tps: 110, ttft: 1.1 }
  ]);
  const cmp = AGModelSpeedCompare.mount(host, {
    document: env.doc,
    window: env.win,
    records: singleModelRecords,
    lang: 'en',
    theme: 'dark'
  });

  assert.doesNotThrow(() => cmp.setView('matrix'));
  assert.ok(host.querySelector('.ag-spd-empty'));
  assert.equal(host.querySelector('[data-spd-dumb-base]'), null);

  const twoUnpricedRecords = buildSampleRecords([
    { name: 'Gemini 4 Neon (High)', streamingTps: 160, tps: 110, ttft: 1.1 },
    { name: 'Claude Sonnet 4.6 (High)', streamingTps: 130, tps: 95, ttft: 1.2 }
  ]);
  cmp.update({ records: twoUnpricedRecords, force: true });
  cmp.applyPreset('all');
  assert.doesNotThrow(() => cmp.setView('matrix'));
  assert.ok(host.querySelector('[data-spd-dumb-base]'));
  const costBtn = Array.from(host.querySelectorAll('[data-spd-act="set-opt"]'))
    .find((el) => el.getAttribute('data-key') === 'matrixRule' && el.getAttribute('data-val') === 'cost');
  assert.ok(costBtn);
  assert.doesNotThrow(() => {
    host.querySelector('.ag-spd-root').dispatchEvent({ type: 'click', target: costBtn });
  });
  assert.ok(host.querySelector('[data-msc-arena-body] .ag-spd-empty'));
  assert.equal(host.querySelector('[data-spd-dumb-base]'), null);

  const tpsBtn = Array.from(host.querySelectorAll('[data-spd-act="set-opt"]'))
    .find((el) => el.getAttribute('data-key') === 'matrixRule' && el.getAttribute('data-val') === 'tps');
  assert.ok(tpsBtn);
  assert.doesNotThrow(() => {
    host.querySelector('.ag-spd-root').dispatchEvent({ type: 'click', target: tpsBtn });
  });
  assert.ok(host.querySelector('[data-spd-dumb-base]'));

  assert.doesNotThrow(() => {
    cmp.update({ records: [], force: true });
    cmp.setView('matrix');
  });
  assert.ok(host.querySelector('.ag-spd-empty'));

  cmp.destroy();
  assert.equal(cmp.getActiveDiagnostics().activeGlobalListeners, 0);
  assert.equal(env.getWinListenerCount(), 0);
  assert.equal(env.getDocListenerCount(), 0);
});

test('R11-05: renderRace uses pickRate with E2E fallback for external models and watchdog threshold >= 80ms prevents 60Hz double redraw', () => {
  const env = createDomEnv();
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const externalOnlyE2e = buildSampleRecords([
    { name: 'DeepSeek V4 Pro (High)', streamingTps: null, tps: 72, ttft: 0.85 },
    { name: 'External Llama 4 (High)', streamingTps: null, tps: 54, ttft: 0.65 }
  ]);
  const cmp = AGModelSpeedCompare.mount(host, {
    document: env.doc,
    window: env.win,
    records: externalOnlyE2e,
    lang: 'en',
    theme: 'dark'
  });

  const readRaceLegendTip = (idx) => {
    const btn = host.querySelectorAll('[data-spd-legend] [data-series]')[idx];
    assert.ok(btn);
    host.querySelector('[data-spd-workspace]').dispatchEvent({ type: 'mouseover', target: btn, clientX: 120, clientY: 120 });
    return host.querySelector('[data-spd-tooltip]').textContent;
  };

  cmp.setView('crossover');
  assert.equal(host.querySelector('.ag-spd-empty'), null);
  assert.equal(host.querySelectorAll('[data-places] [data-row]').length, 2);
  const extStreamTips = [readRaceLegendTip(0), readRaceLegendTip(1)].join(' | ');
  assert.ok(extStreamTips.includes('72.0 tok/s'));
  assert.ok(extStreamTips.includes('54.0 tok/s'));

  cmp.setRateMode('e2e');
  assert.equal(host.querySelector('.ag-spd-empty'), null);
  const extE2eTips = [readRaceLegendTip(0), readRaceLegendTip(1)].join(' | ');
  assert.ok(extE2eTips.includes('72.0 tok/s'));
  assert.ok(extE2eTips.includes('54.0 tok/s'));

  const dualRateRecords = buildSampleRecords([
    { name: 'Gemini 4 Neon (High)', streamingTps: 180, tps: 92, ttft: 1.5 },
    { name: 'Claude Sonnet 4.6 (High)', streamingTps: 120, tps: 68, ttft: 0.9 }
  ]);
  cmp.update({ records: dualRateRecords, force: true });
  cmp.applyPreset('all');
  cmp.setRateMode('e2e');
  const dualE2eTips = [readRaceLegendTip(0), readRaceLegendTip(1)].join(' | ');
  assert.ok(dualE2eTips.includes('92.0 tok/s'));
  assert.ok(dualE2eTips.includes('68.0 tok/s'));

  cmp.setRateMode('streaming');
  const dualStreamTips = [readRaceLegendTip(0), readRaceLegendTip(1)].join(' | ');
  assert.ok(dualStreamTips.includes('180.0 tok/s'));
  assert.ok(dualStreamTips.includes('120.0 tok/s'));

  cmp.toggleWaterfallRace();
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, true);
  assert.equal(env.rafQueue.size, 1);
  assert.equal(env.intervalQueue.size, 1);

  const rangeInput = host.querySelector('[data-range-key="crossTokens"]');
  assert.ok(rangeInput);
  let valueWrites = 0;
  let curVal = rangeInput.value;
  Object.defineProperty(rangeInput, 'value', {
    get() { return curVal; },
    set(v) {
      valueWrites += 1;
      curVal = String(v);
    },
    configurable: true
  });

  const stepRes = env.stepClock(320, 16);
  assert.equal(stepRes.rafRuns, 20);
  assert.equal(valueWrites, 20);

  const writesAfterRaf = valueWrites;
  const tokensAfterRaf = cmp.getState().crossTokens;
  env.advanceTimeAndRunIntervals(50);
  assert.equal(valueWrites, writesAfterRaf);
  assert.equal(cmp.getState().crossTokens, tokensAfterRaf);

  env.advanceTimeAndRunIntervals(40);
  assert.equal(valueWrites, writesAfterRaf + 1);
  assert.ok(cmp.getState().crossTokens > tokensAfterRaf);

  cmp.destroy();
  assert.equal(env.rafQueue.size, 0);
  assert.equal(env.intervalQueue.size, 0);
  assert.equal(cmp.getActiveDiagnostics().activeGlobalListeners, 0);
});

test('R11-06: bindReadoutBar and onKdeMove coalesce into single rAF, cache rects across pointermove, invalidate on scroll/resize, and showTooltip avoids forced reflow', () => {
  const env = createDomEnv();
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const records = buildSampleRecords([
    { name: 'Gemini 4 Neon (High)', streamingTps: 185, tps: 112, ttft: 1.4, costUSD: 0.025, count: 10 },
    { name: 'Claude Sonnet 4.6 (High)', streamingTps: 132, tps: 88, ttft: 0.9, costUSD: 0.032, count: 10 }
  ]);
  const cmp = AGModelSpeedCompare.mount(host, {
    document: env.doc,
    window: env.win,
    records,
    lang: 'en',
    theme: 'dark'
  });

  const barEl = host.querySelector('[data-spd-readout-bar]');
  const tooltipEl = host.querySelector('[data-spd-tooltip]');
  assert.ok(barEl);
  assert.ok(tooltipEl);
  barEl.setRect({ left: 100, top: 200, right: 300, bottom: 216, width: 200, height: 16 });

  const rectBeforeEnter = env.getRectCalls(barEl);
  barEl.dispatchEvent({ type: 'pointerenter' });
  assert.equal(env.getRectCalls(barEl), rectBeforeEnter + 1);

  const rectAfterEnter = env.getRectCalls(barEl);
  const writesBeforeBurst = env.getInnerHtmlWrites(tooltipEl);
  const readsBeforeBurst = env.getOffsetReads(tooltipEl);

  for (let i = 0; i < 20; i += 1) {
    barEl.dispatchEvent({ type: 'pointermove', clientX: 150 + i * 2, clientY: 208 });
  }
  assert.equal(env.rafQueue.size, 1);
  assert.equal(env.getRectCalls(barEl), rectAfterEnter);
  assert.equal(env.getInnerHtmlWrites(tooltipEl), writesBeforeBurst + 1);
  assert.equal(env.getOffsetReads(tooltipEl), readsBeforeBurst + 2);

  env.flushRaf(16);
  assert.equal(env.getRectCalls(barEl), rectAfterEnter);
  assert.equal(env.getInnerHtmlWrites(tooltipEl), writesBeforeBurst + 2);
  assert.equal(env.getOffsetReads(tooltipEl), readsBeforeBurst + 2);

  const writesAfterFirst = env.getInnerHtmlWrites(tooltipEl);
  const readsAfterFirst = env.getOffsetReads(tooltipEl);

  barEl.dispatchEvent({ type: 'pointermove', clientX: 188, clientY: 208 });
  env.flushRaf(16);
  assert.equal(env.getInnerHtmlWrites(tooltipEl), writesAfterFirst);
  assert.equal(env.getOffsetReads(tooltipEl), readsAfterFirst);

  for (let i = 1; i <= 6; i += 1) {
    barEl.dispatchEvent({ type: 'pointermove', clientX: 188 + i, clientY: 208 });
    env.flushRaf(16);
  }
  assert.equal(env.getRectCalls(barEl), rectAfterEnter);
  assert.equal(env.getOffsetReads(tooltipEl), readsAfterFirst);

  env.doc.dispatchEvent({ type: 'scroll' });
  barEl.dispatchEvent({ type: 'pointermove', clientX: 196, clientY: 208 });
  env.flushRaf(16);
  assert.equal(env.getRectCalls(barEl), rectAfterEnter + 1);

  barEl.dispatchEvent({ type: 'pointermove', clientX: 198, clientY: 208 });
  env.flushRaf(16);
  assert.equal(env.getRectCalls(barEl), rectAfterEnter + 1);

  const readsBeforeResize = env.getOffsetReads(tooltipEl);
  env.win.dispatchEvent({ type: 'resize' });
  barEl.dispatchEvent({ type: 'pointermove', clientX: 200, clientY: 208 });
  env.flushRaf(16);
  assert.equal(env.getRectCalls(barEl), rectAfterEnter + 2);
  assert.equal(env.getOffsetReads(tooltipEl), readsBeforeResize + 2);

  barEl.dispatchEvent({ type: 'pointerleave' });
  assert.equal(env.rafQueue.size, 0);

  cmp.setView('matrix');
  const kdeSvg = host.querySelector('[data-msc-kde-svg]');
  assert.ok(kdeSvg);
  kdeSvg.setRect({ left: 40, top: 120, right: 860, bottom: 420, width: 820, height: 300 });

  const svgRectBeforeEnter = env.getRectCalls(kdeSvg);
  kdeSvg.dispatchEvent({ type: 'pointerenter' });
  assert.equal(env.getRectCalls(kdeSvg), svgRectBeforeEnter + 1);

  const svgRectAfterEnter = env.getRectCalls(kdeSvg);
  const kdeWritesBeforeBurst = env.getInnerHtmlWrites(tooltipEl);
  for (let i = 0; i < 15; i += 1) {
    kdeSvg.dispatchEvent({ type: 'pointermove', clientX: 300 + i * 2, clientY: 210 });
  }
  assert.equal(env.rafQueue.size, 1);
  assert.equal(env.getInnerHtmlWrites(tooltipEl), kdeWritesBeforeBurst + 1);
  env.flushRaf(16);
  assert.equal(env.getInnerHtmlWrites(tooltipEl), kdeWritesBeforeBurst + 2);
  assert.equal(env.getRectCalls(kdeSvg), svgRectAfterEnter);

  const readsAfterKdeFirst = env.getOffsetReads(tooltipEl);
  for (let i = 1; i <= 5; i += 1) {
    kdeSvg.dispatchEvent({ type: 'pointermove', clientX: 330 + i * 2, clientY: 210 });
    env.flushRaf(16);
  }
  assert.equal(env.getRectCalls(kdeSvg), svgRectAfterEnter);
  assert.equal(env.getOffsetReads(tooltipEl), readsAfterKdeFirst);

  env.doc.dispatchEvent({ type: 'scroll' });
  kdeSvg.dispatchEvent({ type: 'pointermove', clientX: 350, clientY: 210 });
  env.flushRaf(16);
  assert.equal(env.getRectCalls(kdeSvg), svgRectAfterEnter + 1);

  kdeSvg.dispatchEvent({ type: 'pointermove', clientX: 360, clientY: 210 });
  assert.equal(env.rafQueue.size, 1);
  kdeSvg.dispatchEvent({ type: 'pointerleave' });
  assert.equal(env.rafQueue.size, 0);

  cmp.destroy();
  assert.equal(env.rafQueue.size, 0);
  assert.equal(cmp.getActiveDiagnostics().activeGlobalListeners, 0);
  assert.equal(env.getWinListenerCount(), 0);
  assert.equal(env.getDocListenerCount(), 0);
});

test('R11-06: bindDragScrollStrip uses setPointerCapture and self-heals on lostpointercapture, window blur, and buttons === 0', () => {
  const env = createDomEnv();
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const records = buildSampleRecords([
    { name: 'Gemini 4 Neon (High)', streamingTps: 180, tps: 110, ttft: 1.3 },
    { name: 'Claude Sonnet 4.6 (High)', streamingTps: 130, tps: 90, ttft: 1.0 }
  ]);
  const cmp = AGModelSpeedCompare.mount(host, {
    document: env.doc,
    window: env.win,
    records,
    lang: 'en',
    theme: 'dark'
  });

  const stripEl = host.querySelector('[data-spd-chips="true"]');
  assert.ok(stripEl);
  stripEl.scrollWidth = 1600;
  stripEl.clientWidth = 600;
  stripEl.scrollLeft = 40;

  const baseWinCount = env.getWinListenerCount();

  stripEl.dispatchEvent({ type: 'pointerdown', pointerType: 'mouse', button: 0, pointerId: 11, clientX: 200 });
  assert.deepEqual(stripEl.captureLog, [11]);
  assert.equal(env.getWinListenerCount(), baseWinCount + 4);
  env.win.dispatchEvent({ type: 'pointermove', clientX: 120, buttons: 1 });
  assert.equal(stripEl.classList.contains('is-panning'), true);
  assert.equal(stripEl.scrollLeft, 120);

  stripEl.dispatchEvent({ type: 'lostpointercapture', pointerId: 11 });
  assert.equal(stripEl.classList.contains('is-panning'), false);
  assert.equal(env.getWinListenerCount(), baseWinCount);
  env.win.dispatchEvent({ type: 'pointermove', clientX: 40, buttons: 1 });
  assert.equal(stripEl.scrollLeft, 120);

  stripEl.dispatchEvent({ type: 'pointerdown', pointerType: 'mouse', button: 0, pointerId: 22, clientX: 200 });
  assert.equal(stripEl.captureLog[stripEl.captureLog.length - 1], 22);
  env.win.dispatchEvent({ type: 'pointermove', clientX: 150, buttons: 1 });
  assert.equal(stripEl.classList.contains('is-panning'), true);
  assert.equal(stripEl.scrollLeft, 170);

  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(stripEl.classList.contains('is-panning'), false);
  assert.ok(stripEl.releaseLog.includes(22));
  assert.equal(env.getWinListenerCount(), baseWinCount);
  env.win.dispatchEvent({ type: 'pointermove', clientX: 80, buttons: 1 });
  assert.equal(stripEl.scrollLeft, 170);

  stripEl.dispatchEvent({ type: 'pointerdown', pointerType: 'mouse', button: 0, pointerId: 33, clientX: 200 });
  env.win.dispatchEvent({ type: 'pointermove', clientX: 160, buttons: 1 });
  assert.equal(stripEl.classList.contains('is-panning'), true);
  assert.equal(stripEl.scrollLeft, 210);

  env.win.dispatchEvent({ type: 'pointermove', clientX: 20, buttons: 0 });
  assert.equal(stripEl.classList.contains('is-panning'), false);
  assert.ok(stripEl.releaseLog.includes(33));
  assert.equal(env.getWinListenerCount(), baseWinCount);
  assert.equal(stripEl.scrollLeft, 210);

  cmp.destroy();
  assert.equal(cmp.getActiveDiagnostics().activeGlobalListeners, 0);
  assert.equal(env.getWinListenerCount(), 0);
  assert.equal(env.getDocListenerCount(), 0);
});
