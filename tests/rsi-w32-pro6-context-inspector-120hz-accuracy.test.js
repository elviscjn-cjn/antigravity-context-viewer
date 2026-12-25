'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const METRICS_SPEC_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-metrics-spec.js'), 'utf8');
const BREAKDOWN_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'ctx-breakdown.js'), 'utf8');
const INSPECTOR_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-inspector.js'), 'utf8');

function createInspectorMockEnv({ screenX = 100, screenY = 80, visibilityState = 'visible', withMetricsSpec = true } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let computedStyleCalls = 0;
  let replaceChildrenCalls = 0;
  let nextIntervalId = 1;
  const activeIntervals = new Map();
  let nextRafId = 1;
  const activeRafs = new Map();

  class MockEl {
    constructor(tag, doc) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.children = [];
      this.parentElement = null;
      this.attributes = new Map();
      this.style = {
        setProperty(k, v) { this[k] = v; }
      };
      this._className = '';
      this._textContent = '';
      this.title = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.hidden = false;
      this.isConnected = true;
      this.listeners = new Map();
      this.classList = {
        add: (...cls) => {
          const s = new Set(String(this._className || '').split(/\s+/).filter(Boolean));
          cls.forEach((c) => s.add(c));
          this._className = [...s].join(' ');
        },
        remove: (...cls) => {
          const s = new Set(String(this._className || '').split(/\s+/).filter(Boolean));
          cls.forEach((c) => s.delete(c));
          this._className = [...s].join(' ');
        },
        contains: (c) => String(this._className || '').split(/\s+/).includes(c)
      };
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); }
    get textContent() {
      if (!this.children.length) return this._textContent;
      return this.children.map((c) => c.textContent ?? c.nodeValue ?? '').join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (!child) return child;
      if (child._isFrag) {
        for (const c of child.children.slice()) this.appendChild(c);
        return child;
      }
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }
    replaceChildren(...nodes) {
      replaceChildrenCalls += 1;
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    getRootNode() {
      return this.ownerDocument;
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    querySelectorAll(sel) {
      const out = [];
      const match = (el) => {
        if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
        if (sel.startsWith('#')) return el.id === sel.slice(1);
        const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) {
          const val = el.getAttribute(m[1]);
          return m[2] !== undefined ? val === m[2] : val !== null;
        }
        return el.tagName === sel.toUpperCase();
      };
      const walk = (node) => {
        for (const c of node.children || []) {
          if (c instanceof MockEl) {
            if (match(c)) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const win = {
    screenX,
    screenY,
    addEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      list.push(fn);
      winListeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const type = typeof ev === 'string' ? ev : ev?.type;
      for (const fn of (winListeners.get(type) || []).slice()) {
        fn(typeof ev === 'string' ? { type } : ev);
      }
    },
    getListenerCount(type) {
      return (winListeners.get(type) || []).length;
    },
    getComputedStyle() {
      computedStyleCalls += 1;
      return { display: 'block', visibility: 'visible' };
    },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      activeRafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      activeRafs.delete(id);
    }
  };

  const doc = {
    visibilityState,
    hidden: visibilityState === 'hidden',
    defaultView: win,
    head: null,
    body: null,
    createElement(tag) { return new MockEl(tag, doc); },
    createTextNode(txt) { return { nodeValue: String(txt ?? ''), textContent: String(txt ?? ''), parentElement: null }; },
    createDocumentFragment() {
      return {
        _isFrag: true,
        children: [],
        appendChild(c) { this.children.push(c); return c; },
        replaceChildren(...nodes) { this.children = []; nodes.forEach((n) => this.appendChild(n)); }
      };
    },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null;
    },
    addEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const type = typeof ev === 'string' ? ev : ev?.type;
      for (const fn of (docListeners.get(type) || []).slice()) {
        fn(typeof ev === 'string' ? { type } : ev);
      }
    },
    getListenerCount(type) {
      return (docListeners.get(type) || []).length;
    }
  };
  doc.head = new MockEl('head', doc);
  doc.body = new MockEl('body', doc);

  const fakeSetInterval = (fn, ms) => {
    const id = nextIntervalId++;
    activeIntervals.set(id, { fn, ms });
    return id;
  };
  const fakeClearInterval = (id) => {
    activeIntervals.delete(id);
  };

  const sandbox = {
    console,
    Date,
    setTimeout,
    clearTimeout,
    setInterval: fakeSetInterval,
    clearInterval: fakeClearInterval,
    document: doc,
    window: win,
    navigator: { clipboard: { writeText() {} } }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  if (withMetricsSpec) {
    vm.runInContext(METRICS_SPEC_SRC, sandbox, { filename: 'meter-metrics-spec.js' });
  }
  vm.runInContext(BREAKDOWN_SRC, sandbox, { filename: 'ctx-breakdown.js' });
  vm.runInContext(
    `${INSPECTOR_SRC}\n;globalThis.__exports = { omCtxIsWindowHidden, omCtxBuildSnapshot, omCtxAggregateTurnSeries, omCtxComputeTurnCacheHitRate, renderContextInspectorInto };`,
    sandbox,
    { filename: 'context-inspector.js' }
  );

  return {
    doc,
    win,
    api: sandbox.__exports,
    getComputedStyleCalls: () => computedStyleCalls,
    getReplaceChildrenCalls: () => replaceChildrenCalls,
    getActiveIntervalCount: () => activeIntervals.size,
    tickIntervals: () => {
      for (const entry of Array.from(activeIntervals.values())) {
        entry.fn();
      }
    }
  };
}

test('R32-10.1: Windows -30000 offscreen minimization pauses 1Hz timer, avoids getComputedStyle reflow, defers update, and flushes once on focus/resize/visibilitychange', () => {
  const env = createInspectorMockEnv({ screenX: 120, screenY: 80, visibilityState: 'visible' });

  let curParent = env.doc.body;
  for (let i = 0; i < 16; i += 1) {
    const wrap = env.doc.createElement('div');
    curParent.appendChild(wrap);
    curParent = wrap;
  }
  const container = env.doc.createElement('div');
  curParent.appendChild(container);

  const baseTs = Date.now() - 10000;
  const makePayload = (stepCount) => ({
    route: 'conv-r32-10',
    latest: { actual: stepCount * 10000, budget: 200000, timestamp: baseTs },
    timeline: {
      turns: [
        {
          turnIndex: 1,
          preview: `Step ${stepCount}`,
          calls: Array.from({ length: stepCount }, (_, idx) => ({
            stepIndex: idx + 1,
            inputTokens: 4000,
            cacheReadTokens: 6000,
            outputTokens: 500,
            timestamp: baseTs + idx * 1000
          }))
        }
      ]
    }
  });

  const ctrl = env.api.renderContextInspectorInto(container, makePayload(1), { lang: 'en', active: true });
  assert.equal(ctrl.getState().renderCount, 1);
  assert.equal(ctrl.getState().timerActive, true);
  assert.equal(ctrl.getState().motionPaused, false);
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);
  assert.equal(env.getActiveIntervalCount(), 1);

  env.win.screenX = -29999;
  env.win.screenY = -29999;
  assert.equal(env.api.omCtxIsWindowHidden(env.doc, env.win), false);
  ctrl.update(makePayload(2));
  assert.equal(ctrl.getState().renderCount, 2);
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);

  env.win.screenX = -32000;
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrl.getState().motionPaused, true);
  assert.equal(ctrl.getState().timerActive, false);
  assert.equal(env.getActiveIntervalCount(), 0);

  const styleCallsBeforeHidden = env.getComputedStyleCalls();
  const replaceCallsBeforeHidden = env.getReplaceChildrenCalls();
  ctrl.update(makePayload(3));
  ctrl.update(makePayload(4));
  ctrl.update(makePayload(5));
  assert.equal(ctrl.getState().renderCount, 2);
  assert.equal(ctrl.getState().pendingRenderOnVisible, true);
  assert.equal(env.getReplaceChildrenCalls(), replaceCallsBeforeHidden);
  assert.equal(env.getComputedStyleCalls(), styleCallsBeforeHidden);

  env.win.screenX = 160;
  env.win.screenY = 90;
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(ctrl.getState().renderCount, 3);
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);
  assert.equal(ctrl.getState().motionPaused, false);
  assert.equal(ctrl.getState().timerActive, true);
  assert.equal(env.getActiveIntervalCount(), 1);
  assert.equal(container.querySelectorAll('[data-om-timeline-bar]').length, 5);

  env.win.dispatchEvent({ type: 'resize' });
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(ctrl.getState().renderCount, 3);

  env.win.screenY = -30000;
  const styleBeforeTick = env.getComputedStyleCalls();
  env.tickIntervals();
  assert.equal(env.getComputedStyleCalls(), styleBeforeTick);
  assert.equal(ctrl.getState().timerActive, false);
  assert.equal(ctrl.getState().motionPaused, true);

  ctrl.setLang('zh-CN');
  assert.equal(ctrl.getState().renderCount, 3);
  assert.equal(ctrl.getState().pendingRenderOnVisible, true);

  env.win.screenY = 40;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(ctrl.getState().renderCount, 4);
  assert.equal(ctrl.getState().lang, 'zh-CN');
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);
  assert.equal(ctrl.getState().timerActive, true);

  env.doc.visibilityState = 'hidden';
  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getState().timerActive, false);
  assert.equal(ctrl.getState().motionPaused, true);

  ctrl.setActive(false);
  ctrl.setActive(true);
  assert.equal(ctrl.getState().renderCount, 4);
  assert.equal(ctrl.getState().pendingRenderOnVisible, true);

  env.doc.visibilityState = 'visible';
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getState().renderCount, 5);
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);
  assert.equal(ctrl.getState().timerActive, true);

  ctrl.cleanup();
  assert.equal(env.getActiveIntervalCount(), 0);
  assert.equal(env.doc.getListenerCount('visibilitychange'), 0);
  assert.equal(env.win.getListenerCount('focus'), 0);
  assert.equal(env.win.getListenerCount('blur'), 0);
  assert.equal(env.win.getListenerCount('resize'), 0);
});

test('R32-11.1: inputIncludesCache === true prevents double counting across fallback totals, step actualTokens, deltas, and cacheHitPct', () => {
  for (const withMetricsSpec of [true, false]) {
    const env = createInspectorMockEnv({ withMetricsSpec });
    const snap = env.api.omCtxBuildSnapshot({
      timeline: {
        turns: [
          {
            turnIndex: 1,
            preview: 'Turn 1 inclusive cache',
            calls: [
              {
                stepIndex: 1,
                inputTokens: 100000,
                cacheWriteTokens: 20000,
                cacheReadTokens: 60000,
                outputTokens: 5000,
                inputIncludesCache: true
              },
              {
                stepIndex: 2,
                inputTokens: 120000,
                cacheWriteTokens: 0,
                cacheReadTokens: 96000,
                outputTokens: 4000,
                inputIncludesCache: true
              }
            ]
          }
        ]
      }
    });

    assert.equal(snap.freshIn, 44000);
    assert.equal(snap.cacheWrite, 20000);
    assert.equal(snap.cacheRead, 156000);
    assert.equal(snap.outputTok, 9000);
    assert.equal(snap.totalTok, 229000);
    assert.equal(snap.cacheHitPct, 70.9);

    assert.equal(snap.stepPoints.length, 2);
    assert.equal(snap.stepPoints[0].inputTokens, 20000);
    assert.equal(snap.stepPoints[0].cacheWriteTokens, 20000);
    assert.equal(snap.stepPoints[0].cacheReadTokens, 60000);
    assert.equal(snap.stepPoints[0].actualTokens, 100000);
    assert.equal(snap.stepPoints[0].deltaTokens, 100000);
    assert.equal(snap.stepPoints[0].cacheHitPct, 60);

    assert.equal(snap.stepPoints[1].inputTokens, 24000);
    assert.equal(snap.stepPoints[1].cacheWriteTokens, 0);
    assert.equal(snap.stepPoints[1].cacheReadTokens, 96000);
    assert.equal(snap.stepPoints[1].actualTokens, 120000);
    assert.equal(snap.stepPoints[1].deltaTokens, 20000);
    assert.equal(snap.stepPoints[1].cacheHitPct, 80);

    const turnSeries = env.api.omCtxAggregateTurnSeries(snap.stepPoints, snap.events);
    assert.equal(turnSeries.length, 1);
    assert.equal(turnSeries[0].inputTokens, 44000);
    assert.equal(turnSeries[0].cacheWriteTokens, 20000);
    assert.equal(turnSeries[0].cacheReadTokens, 156000);
    assert.equal(turnSeries[0].cacheHitPct, 70.9);
  }
});

test('R32-11.2: cacheCreationTokensIncluded (boolean & numeric) and freshInputIncludesCacheWrite deduct write cache without inflating totals or DOM bars', () => {
  const env = createInspectorMockEnv({ withMetricsSpec: true });
  const payload = {
    timeline: {
      turns: [
        {
          turnIndex: 1,
          preview: 'Boolean cacheCreationTokensIncluded',
          calls: [
            {
              stepIndex: 1,
              inputTokens: 60000,
              cacheWriteTokens: 50000,
              cacheReadTokens: 40000,
              outputTokens: 2000,
              cacheCreationTokensIncluded: true
            }
          ]
        },
        {
          turnIndex: 2,
          preview: 'Numeric cacheCreationTokensIncluded',
          calls: [
            {
              stepIndex: 2,
              inputTokens: 45000,
              cacheWriteTokens: 30000,
              cacheReadTokens: 55000,
              outputTokens: 3000,
              cacheCreationTokensIncluded: 30000
            }
          ]
        }
      ]
    }
  };

  const snap = env.api.omCtxBuildSnapshot(payload);
  assert.equal(snap.freshIn, 25000);
  assert.equal(snap.cacheWrite, 80000);
  assert.equal(snap.cacheRead, 95000);
  assert.equal(snap.outputTok, 5000);
  assert.equal(snap.totalTok, 205000);
  assert.equal(snap.cacheHitPct, 47.5);

  assert.equal(snap.stepPoints[0].inputTokens, 10000);
  assert.equal(snap.stepPoints[0].actualTokens, 100000);
  assert.equal(snap.stepPoints[0].cacheHitPct, 40);

  assert.equal(snap.stepPoints[1].inputTokens, 15000);
  assert.equal(snap.stepPoints[1].actualTokens, 100000);
  assert.equal(snap.stepPoints[1].deltaTokens, 0);
  assert.equal(snap.stepPoints[1].cacheHitPct, 55);

  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);
  const ctrl = env.api.renderContextInspectorInto(host, payload, { lang: 'en', active: true });
  const cacheStrip = host.querySelector('[data-track="cache"]');
  assert.ok(cacheStrip);
  assert.equal(cacheStrip.children.length, 4);
  const freshSeg = cacheStrip.querySelector('[data-track-seg="fresh"]');
  const cwSeg = cacheStrip.querySelector('[data-track-seg="cache-write"]');
  const crSeg = cacheStrip.querySelector('[data-track-seg="cache-read"]');
  assert.ok(freshSeg && cwSeg && crSeg);
  assert.match(freshSeg.title, /25,000/);
  assert.match(cwSeg.title, /80,000/);
  assert.match(crSeg.title, /95,000/);
  ctrl.cleanup();
});

test('R32-11.3: valid uncachedInputTokens takes precedence, invalid values fall back safely, and negative deductions clamp to >= 0', () => {
  const env = createInspectorMockEnv({ withMetricsSpec: true });

  const snap = env.api.omCtxBuildSnapshot({
    calls: [
      {
        stepIndex: 1,
        turnIndex: 1,
        inputTokens: 100000,
        uncachedInputTokens: 15000,
        cacheWriteTokens: 25000,
        cacheReadTokens: 60000,
        outputTokens: 2000,
        inputIncludesCache: true
      },
      {
        stepIndex: 2,
        turnIndex: 1,
        inputTokens: 50000,
        uncachedInputTokens: 0,
        cacheWriteTokens: 10000,
        cacheReadTokens: 40000,
        outputTokens: 1000,
        inputIncludesCache: true
      },
      {
        stepIndex: 3,
        turnIndex: 2,
        inputTokens: 50000,
        uncachedInputTokens: -20,
        cacheWriteTokens: 20000,
        cacheReadTokens: 45000,
        outputTokens: 500,
        inputIncludesCache: true
      },
      {
        stepIndex: 4,
        turnIndex: 2,
        inputTokens: 80000,
        uncachedInputTokens: '',
        cacheWriteTokens: 30000,
        cacheReadTokens: 20000,
        outputTokens: 500,
        cacheCreationTokensIncluded: true
      }
    ]
  });

  assert.equal(snap.stepPoints[0].inputTokens, 15000);
  assert.equal(snap.stepPoints[0].actualTokens, 100000);
  assert.equal(snap.stepPoints[0].cacheHitPct, 60);

  assert.equal(snap.stepPoints[1].inputTokens, 0);
  assert.equal(snap.stepPoints[1].actualTokens, 50000);
  assert.equal(snap.stepPoints[1].cacheHitPct, 80);

  assert.equal(snap.stepPoints[2].inputTokens, 0);
  assert.equal(snap.stepPoints[2].actualTokens, 65000);
  assert.equal(snap.stepPoints[2].cacheHitPct, 69.2);

  assert.equal(snap.stepPoints[3].inputTokens, 50000);
  assert.equal(snap.stepPoints[3].actualTokens, 100000);
  assert.equal(snap.stepPoints[3].cacheHitPct, 20);

  assert.equal(snap.freshIn, 65000);
  assert.equal(snap.cacheWrite, 85000);
  assert.equal(snap.cacheRead, 165000);
  assert.equal(snap.outputTok, 4000);
  assert.equal(snap.totalTok, 319000);
  assert.equal(snap.cacheHitPct, 52.4);

  const totalsInclusiveSnap = env.api.omCtxBuildSnapshot({
    sessionTokenTotals: {
      inputTokens: 100000,
      cacheWriteTokens: 20000,
      cacheReadTokens: 60000,
      outputTokens: 5000,
      inputIncludesCache: true
    }
  });
  assert.equal(totalsInclusiveSnap.freshIn, 20000);
  assert.equal(totalsInclusiveSnap.totalTok, 105000);
  assert.equal(totalsInclusiveSnap.cacheHitPct, 60);
});

test('R32-10 & R32-11 static contract guard: window visibility listeners, offscreen threshold, and net input resolver', () => {
  assert.match(INSPECTOR_SRC, /OM_CTX_MINIMIZED_SCREEN_COORD\s*=\s*-30000/);
  assert.match(INSPECTOR_SRC, /function omCtxIsWindowHidden\(/);
  assert.match(INSPECTOR_SRC, /ciResolveNetFreshInput\s*=/);
  assert.match(INSPECTOR_SRC, /addEventListener\?\.\('focus',\s*onVisibilityChange\)/);
  assert.match(INSPECTOR_SRC, /addEventListener\?\.\('blur',\s*onVisibilityChange\)/);
  assert.match(INSPECTOR_SRC, /addEventListener\?\.\('resize',\s*onVisibilityChange\)/);
  assert.match(INSPECTOR_SRC, /removeEventListener\?\.\('focus',\s*onVisibilityChange\)/);
  assert.match(INSPECTOR_SRC, /removeEventListener\?\.\('blur',\s*onVisibilityChange\)/);
  assert.match(INSPECTOR_SRC, /removeEventListener\?\.\('resize',\s*onVisibilityChange\)/);
});
