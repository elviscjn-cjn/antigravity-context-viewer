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
const metricsSpec = require('../lib/meter-metrics-spec.js');

function makeDomShim() {
  class El {
    constructor(tag, doc) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.children = [];
      this.parentElement = null;
      this.attributes = new Map();
      this.style = { setProperty(k, v) { this[k] = v; } };
      this._className = '';
      this._textContent = '';
      this.title = '';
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
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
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
    dispatch(type, ev = {}) {
      for (const fn of (this.listeners.get(type) || []).slice()) {
        fn({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...ev });
      }
    }
    click() {
      this.dispatch('click', { detail: 1 });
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
          if (c instanceof El) {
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

  const doc = {
    head: null,
    body: null,
    createElement(tag) { return new El(tag, doc); },
    createTextNode(txt) { return { nodeValue: String(txt ?? ''), textContent: String(txt ?? ''), parentElement: null }; },
    createDocumentFragment() {
      return {
        _isFrag: true,
        children: [],
        appendChild(c) { this.children.push(c); return c; },
        replaceChildren(...nodes) { this.children = []; nodes.forEach((n) => this.appendChild(n)); }
      };
    },
    getElementById(id) { return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null; }
  };
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  return doc;
}

function loadContextInspectorVm({ withMetricsSpec = true, withBreakdown = true } = {}) {
  const doc = makeDomShim();
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    document: doc,
    navigator: { clipboard: { writeText() {} } }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  if (withMetricsSpec) {
    vm.runInContext(METRICS_SPEC_SRC, sandbox, { filename: 'meter-metrics-spec.js' });
  }
  if (withBreakdown) {
    vm.runInContext(BREAKDOWN_SRC, sandbox, { filename: 'ctx-breakdown.js' });
  }
  vm.runInContext(
    `${INSPECTOR_SRC}\n;globalThis.__exports = { omCtxBuildSnapshot, omCtxAggregateTurnSeries, omCtxResolveContextTokens, omCtxComputeTurnCacheHitRate, renderContextInspectorInto };`,
    sandbox,
    { filename: 'context-inspector.js' }
  );
  return { doc, sandbox, api: sandbox.__exports };
}

test('1. Subagent filtering: main(100k) -> subagent(12k) -> main(105k) produces 2 main stepPoints with [100000, 5000] deltas and preserves subagentCount', () => {
  const { api } = loadContextInspectorVm({ withMetricsSpec: true });

  const snap = api.omCtxBuildSnapshot({
    timeline: {
      agentCollabHub: {
        subagents: [{ id: 'sub-1', name: 'researcher' }]
      },
      turns: [
        {
          turnIndex: 1,
          preview: 'Main turn 1',
          calls: [
            { stepIndex: 1, agentRole: 'main', inputTokens: 100000, cacheReadTokens: 0, outputTokens: 500 },
            { stepIndex: 2, agentRole: 'subagent', inputTokens: 12000, cacheReadTokens: 0, outputTokens: 200 }
          ]
        },
        {
          turnIndex: 2,
          preview: 'Main turn 2',
          calls: [
            { stepIndex: 3, agentRole: 'main', inputTokens: 5000, cacheReadTokens: 100000, outputTokens: 600 }
          ]
        }
      ]
    }
  });

  assert.equal(snap.stepPoints.length, 2, 'subagent calls must be excluded from main stepPoints');
  assert.deepEqual(
    snap.stepPoints.map((p) => p.deltaTokens),
    [100000, 5000],
    'deltaTokens must reflect clean main-session context growth without subagent swings'
  );
  assert.deepEqual(
    snap.stepPoints.map((p) => p.actualTokens),
    [100000, 105000]
  );
  assert.equal(snap.subagentCount, 1, 'subagentCount from agentCollabHub must be preserved');

  // Fallback src.calls branch must also exclude subagent entries
  const snapFromCalls = api.omCtxBuildSnapshot({
    calls: [
      { stepIndex: 1, turnIndex: 1, inputTokens: 100000 },
      { stepIndex: 2, turnIndex: 1, agentRole: 'subagent', inputTokens: 12000 },
      { stepIndex: 3, turnIndex: 2, inputTokens: 105000 }
    ]
  });
  assert.equal(snapFromCalls.stepPoints.length, 2);
  assert.deepEqual(snapFromCalls.stepPoints.map((p) => p.deltaTokens), [100000, 5000]);
});

test('2. Step vs Turn cache parity: cacheWriteTokens included in denominator (40%) and missing telemetry returns null (rendered as —)', () => {
  const { doc, api } = loadContextInspectorVm({ withMetricsSpec: true });

  const payload = {
    timeline: {
      turns: [
        {
          turnIndex: 1,
          preview: 'Turn 1 cache write',
          calls: [
            {
              stepIndex: 1,
              inputTokens: 10000,
              cacheWriteTokens: 50000,
              cacheReadTokens: 40000,
              outputTokens: 1000
            }
          ]
        },
        {
          turnIndex: 2,
          preview: 'Turn 2 missing telemetry',
          calls: [
            {
              stepIndex: 2
            }
          ]
        }
      ]
    }
  };

  const snap = api.omCtxBuildSnapshot(payload);
  assert.equal(snap.stepPoints.length, 2);
  assert.equal(snap.stepPoints[0].cacheHitPct, 40, 'Step mode Turn 1 must be 40% (40k / (10k + 50k + 40k))');
  assert.equal(snap.stepPoints[1].cacheHitPct, null, 'Step mode Turn 2 missing telemetry must be null');

  const turnSeries = api.omCtxAggregateTurnSeries(snap.stepPoints, snap.events);
  assert.equal(turnSeries.length, 2);
  assert.equal(turnSeries[0].cacheWriteTokens, 50000, 'Turn mode must sum cacheWriteTokens');
  assert.equal(turnSeries[0].cacheHitPct, 40, 'Turn mode Turn 1 must match Step mode (40%, not 80%)');
  assert.equal(turnSeries[1].cacheHitPct, null, 'Turn mode Turn 2 missing telemetry must be null (not 0%)');

  // Verify DOM rendering in Turn mode via segmented button toggle
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  api.renderContextInspectorInto(container, payload, { lang: 'en', active: true });

  const turnBtn = container.querySelectorAll('.om-ctx-seg-btn').find((b) => b.textContent === 'Turn');
  assert.ok(turnBtn, 'Turn segmented button should exist');
  turnBtn.click();

  const bars = container.querySelectorAll('[data-om-timeline-bar]');
  assert.equal(bars.length, 2);
  assert.match(bars[0].title, /Cache Hit 40%/, 'Turn 1 bar tooltip must show 40%');
  assert.match(bars[1].title, /Cache Hit —$/, 'Turn 2 bar tooltip must show — without trailing % or 0%');
  assert.doesNotMatch(bars[1].title, /0%|—%/);

  // Selected step detail card for Turn 2 (default latest) must display —
  const stepFields = container.querySelector('.om-ctx-step-fields');
  assert.ok(stepFields);
  assert.match(stepFields.textContent, /Cache Hit —/);
});

test('3. Post-compaction precedence: prefers postCompactEstimate (32000) over stale actual (185000) and stale db.used (185000)', () => {
  const { doc, api } = loadContextInspectorVm({ withMetricsSpec: true, withBreakdown: true });

  const payload = {
    latest: {
      compacted: true,
      postCompactEstimate: 32000,
      actual: 185000,
      budget: 200000
    },
    dbContext: {
      usedTokens: 185000,
      maxTokens: 200000,
      groups: [
        { label: 'Messages', tokens: 150000, children: [] },
        { label: 'System prompt', tokens: 35000, children: [] }
      ]
    },
    timeline: {
      turns: [
        {
          turnIndex: 1,
          preview: 'After compaction',
          calls: [
            { stepIndex: 1, inputTokens: 10000, cacheWriteTokens: 50000, cacheReadTokens: 40000, outputTokens: 2000 }
          ]
        }
      ]
    }
  };

  const snap = api.omCtxBuildSnapshot(payload);
  assert.equal(snap.usedTokens, 32000, 'omCtxBuildSnapshot must use postCompactEstimate when compacted is true');
  assert.equal(snap.budgetTokens, 200000);
  assert.equal(snap.isPostCompact, true);
  assert.equal(snap.dbContextIsStalePreCompact, true);

  const container = doc.createElement('div');
  doc.body.appendChild(container);
  api.renderContextInspectorInto(container, payload, { lang: 'en', active: true });

  const readout = container.querySelector('.om-readout');
  assert.ok(readout, 'header readout must render');
  assert.match(readout.textContent, /32\.0k \/ 200\.0k/i, 'header readout must show 32.0k / 200.0k and ignore stale db.used 185k');
  assert.doesNotMatch(readout.textContent, /185/);

  // Verify token breakdown track includes snap.cacheWrite alongside cacheRead, freshIn, and outputTok
  const cacheTrack = container.querySelectorAll('.om-scale').find((el) => el.getAttribute('data-track') === 'cache');
  assert.ok(cacheTrack, 'cache breakdown track must exist');
  assert.equal(cacheTrack.children.length, 4, 'token breakdown track must include cacheRead, cacheWrite, freshIn, and output');
  const marks = cacheTrack.children;
  assert.match(marks[0].title, /40,000/);
  assert.match(marks[1].title, /50,000/, 'cacheWrite segment must display 50,000 tokens');
  assert.match(marks[2].title, /10,000/);
  assert.match(marks[3].title, /2,000/);
});

test('4. Shared spec helper resolveSessionContextTokens & minimal-harness local fallback parity', () => {
  // Direct unit check on lib/meter-metrics-spec.js
  const compacted = metricsSpec.resolveSessionContextTokens({
    latest: { compacted: true, postCompactEstimate: 32000, actual: 185000, budget: 200000 },
    dbContext: { usedTokens: 185000, maxTokens: 512000 }
  });
  assert.equal(compacted.usedTokens, 32000);
  assert.equal(compacted.budgetTokens, 200000);
  assert.equal(compacted.isPostCompact, true);
  assert.equal(compacted.dbContextIsStalePreCompact, true);

  const normal = metricsSpec.resolveSessionContextTokens({
    latest: { actual: 90000, budget: 200000 },
    dbContext: { usedTokens: 120000, maxTokens: 512000 }
  });
  assert.equal(normal.usedTokens, 90000);
  assert.equal(normal.budgetTokens, 200000);
  assert.equal(normal.isPostCompact, false);

  const dbFallback = metricsSpec.resolveSessionContextTokens({
    dbContextView: { used: 320900, max: 512000 }
  });
  assert.equal(dbFallback.usedTokens, 320900);
  assert.equal(dbFallback.budgetTokens, 512000);

  // Verify safe local fallback inside context-inspector.js when globalThis.__AGMetricsSpec is absent
  const { api: fallbackApi } = loadContextInspectorVm({ withMetricsSpec: false });
  const fbSnap = fallbackApi.omCtxBuildSnapshot({
    latest: { compacted: true, postCompactEstimate: 32000, actual: 185000, budget: 200000 },
    dbContext: { usedTokens: 185000, maxTokens: 200000 },
    timeline: {
      turns: [
        {
          turnIndex: 1,
          calls: [{ stepIndex: 1, inputTokens: 10000, cacheWriteTokens: 50000, cacheReadTokens: 40000 }]
        },
        {
          turnIndex: 2,
          calls: [{ stepIndex: 2 }]
        }
      ]
    }
  });
  assert.equal(fbSnap.usedTokens, 32000);
  assert.equal(fbSnap.stepPoints[0].cacheHitPct, 40);
  assert.equal(fbSnap.stepPoints[1].cacheHitPct, null);
  const fbTurns = fallbackApi.omCtxAggregateTurnSeries(fbSnap.stepPoints, fbSnap.events);
  assert.equal(fbTurns[0].cacheHitPct, 40);
  assert.equal(fbTurns[1].cacheHitPct, null);
});
