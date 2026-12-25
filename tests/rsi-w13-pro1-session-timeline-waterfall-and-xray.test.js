'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const kernelXray = require('../src/renderer/kernel-xray.js');

function createTestEnv(opts = {}) {
  const storage = new Map(Object.entries(opts.storage || {}));
  const localStorage = {
    getItem: (k) => (storage.has(String(k)) ? storage.get(String(k)) : null),
    setItem: (k, v) => { storage.set(String(k), String(v)); },
    removeItem: (k) => { storage.delete(String(k)); },
    clear: () => { storage.clear(); }
  };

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

  function makeCanvasCtx(log) {
    const record = (op, args) => { log.push({ op, args }); };
    return {
      setTransform() {},
      clearRect() {},
      save() {},
      restore() {},
      beginPath() {},
      closePath() {},
      moveTo(x, y) { record('moveTo', [x, y]); },
      lineTo(x, y) { record('lineTo', [x, y]); },
      bezierCurveTo(a, b, c, d, e, f) { record('bezierCurveTo', [a, b, c, d, e, f]); },
      arc(x, y, r) { record('arc', [x, y, r]); },
      rect(x, y, w, h) { record('rect', [x, y, w, h]); },
      roundRect(x, y, w, h) { record('roundRect', [x, y, w, h]); },
      clip() {},
      fill() {},
      stroke() { record('stroke', []); },
      fillRect(x, y, w, h) { record('fillRect', [x, y, w, h]); },
      strokeRect() {},
      setLineDash() {},
      fillText(t, x, y) { record('fillText', [t, x, y]); },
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
    constructor(tag, doc) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.nodeType = 1;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._className = '';
      this.classList = new MockClassList(this);
      this.style = {
        _props: new Map(),
        cssText: '',
        height: '',
        width: '',
        transform: '',
        cursor: '',
        backgroundColor: '',
        setProperty(k, v) { this._props.set(k, String(v)); },
        removeProperty(k) { this._props.delete(k); },
        getPropertyValue(k) { return this._props.get(k) || ''; }
      };
      this._textContent = '';
      this.title = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.clientWidth = 800;
      this.clientHeight = 320;
      this.offsetWidth = 180;
      this.offsetHeight = 28;
      this.offsetLeft = 2;
      this.width = 0;
      this.height = 0;
      this._drawLog = [];
      this._ctx2d = makeCanvasCtx(this._drawLog);
    }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() {
      const p = this.parentElement || this.parentNode;
      if (!p) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._fromStr(v); }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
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
      const h = parseInt(this.style.height, 10) || (this.tagName === 'CANVAS' ? 232 : 240);
      return { left: 0, top: 0, width: this.clientWidth || 800, height: h };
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
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      const pos = this.children.indexOf(ref);
      child.parentElement = this;
      child.parentNode = this;
      if (pos >= 0) this.children.splice(pos, 0, child);
      else this.children.push(child);
      return child;
    }
    replaceChildren(...kids) {
      for (const c of this.children) { c.parentElement = null; c.parentNode = null; }
      this.children = [];
      for (const k of kids) this.appendChild(k);
    }
    remove() {
      const p = this.parentElement || this.parentNode;
      if (!p) return;
      const idx = p.children.indexOf(this);
      if (idx >= 0) p.children.splice(idx, 1);
      this.parentElement = null;
      this.parentNode = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) {
          return p.slice(1).split('.').filter(Boolean).every((c) => this.classList.contains(c));
        }
        if (/^[a-z0-9-]+$/i.test(p)) return this.tagName === p.toUpperCase();
        const m = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) {
          const val = this.getAttribute(m[1]);
          return m[2] !== undefined ? val === m[2] : val !== null;
        }
        return false;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement || cur.parentNode;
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
    dispatch(type, ev = {}) {
      const evt = { type, target: this, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of (this._listeners.get(type) || []).slice()) fn(evt);
    }
    click() { this.dispatch('click', { button: 0 }); }
  }

  let qsaCalls = 0;
  let nowVal = 1000;
  let rafSeq = 0;
  const rafMap = new Map();
  const winListeners = new Map();
  const docListeners = new Map();

  const win = {
    devicePixelRatio: 1,
    localStorage,
    performance: { now: () => nowVal },
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafMap.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafMap.delete(id); },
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
    dispatchEvent(ev) {
      const type = typeof ev === 'string' ? ev : ev.type;
      const evt = typeof ev === 'string' ? { type } : ev;
      for (const fn of (winListeners.get(type) || []).slice()) fn(evt);
    },
    flushRaf(stepMs = 300) {
      nowVal += stepMs;
      const list = Array.from(rafMap.entries());
      rafMap.clear();
      for (const [, cb] of list) cb(nowVal);
      return list.length;
    },
    getListenerCount: () => Array.from(winListeners.values()).reduce((s, a) => s + a.length, 0)
  };

  const doc = {
    nodeType: 9,
    visibilityState: 'visible',
    activeElement: null,
    defaultView: win,
    head: null,
    body: null,
    createElement: (t) => new MockEl(t, doc),
    createElementNS: (_ns, t) => new MockEl(t, doc),
    createDocumentFragment: () => ({ nodeType: 11, children: [], appendChild(c) { this.children.push(c); return c; } }),
    getElementById: (id) => doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null,
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => {
      qsaCalls += 1;
      return doc.body.querySelectorAll(sel);
    },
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
    getQsaCalls: () => qsaCalls,
    resetQsaCalls: () => { qsaCalls = 0; },
    getListenerCount: () => Array.from(docListeners.values()).reduce((s, a) => s + a.length, 0)
  };
  doc.head = new MockEl('head', doc);
  doc.body = new MockEl('body', doc);

  return { doc, win, localStorage };
}

function loadTraceSandbox(env) {
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    document: env.doc,
    window: env.win,
    localStorage: env.localStorage,
    performance: env.win.performance,
    requestAnimationFrame: env.win.requestAnimationFrame,
    cancelAnimationFrame: env.win.cancelAnimationFrame,
    __AGKernelXray: kernelXray,
    require,
    __dirname: path.join(ROOT, 'src/renderer')
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const src = fs.readFileSync(path.join(ROOT, 'src/renderer/execution-trace.js'), 'utf8');
  vm.runInContext(src, sandbox);
  return sandbox;
}

function buildRealisticSessionPayload() {
  const base = 1766000000000;
  return {
    modelLabel: 'Gemini Neon',
    turns: [
      { turnIndex: 1, title: 'Inspect architecture', timestamp: base },
      { turnIndex: 2, title: 'Parallel edits & checks', timestamp: base + 62000 }
    ],
    executionTrace: {
      totalSpanSec: 180,
      nodes: [
        { id: 'ev-t1-ttft', turnIndex: 1, stepIndex: 1, category: 'ttft', label: 'TTFT Cold Start', startMs: base, endMs: base + 2200, durationSec: 2.2, ttftMs: 2200, tokens: 1200, status: 'ok', summary: 'Initial cold start wait' },
        { id: 'ev-t1-think', turnIndex: 1, stepIndex: 2, category: 'thinking', label: 'Deep Reasoning', startMs: base + 2200, endMs: base + 14200, durationSec: 12.0, inputTokens: 24000, cacheReadTokens: 16000, outputTokens: 2200, tokens: 42200, costUsd: 0.082, status: 'ok', summary: 'Planning multi-lane architecture' },
        { id: 'ev-t1-read1', turnIndex: 1, stepIndex: 3, category: 'file_read', label: 'read_file', filePath: 'src/renderer/execution-trace.js', startMs: base + 14500, endMs: base + 20500, durationSec: 6.0, tokens: 4500, status: 'ok', summary: 'Read execution-trace.js' },
        { id: 'ev-t1-read2', turnIndex: 1, stepIndex: 4, category: 'file_read', label: 'read_file', filePath: 'src/renderer/kernel-xray.js', startMs: base + 15000, endMs: base + 21000, durationSec: 6.0, tokens: 3800, status: 'ok', summary: 'Read kernel-xray.js' },
        { id: 'ev-t1-cmd', turnIndex: 1, stepIndex: 5, category: 'command', label: 'run_command', command: 'npm test', argsSummary: 'npm test', outputSummary: 'PASS 100%', exitCode: 0, startMs: base + 22000, endMs: base + 36000, durationSec: 14.0, tokens: 1600, status: 'ok', summary: 'Run baseline tests' },
        { id: 'ev-t2-sub1', turnIndex: 2, stepIndex: 6, category: 'subagent', label: 'Subagent Alpha', agentRole: 'subagent', startMs: base + 65000, endMs: base + 105000, durationSec: 40.0, tokens: 28000, costUsd: 0.045, status: 'ok', summary: 'Parallel worker 1' },
        { id: 'ev-t2-sub2', turnIndex: 2, stepIndex: 7, category: 'subagent', label: 'Subagent Beta', agentRole: 'subagent', startMs: base + 67000, endMs: base + 101000, durationSec: 34.0, tokens: 22000, costUsd: 0.036, status: 'ok', summary: 'Parallel worker 2' },
        { id: 'ev-t2-edit', turnIndex: 2, stepIndex: 8, category: 'file_edit', label: 'edit_file', filePath: 'src/renderer/execution-trace.js', addLines: 140, delLines: 22, diffPreview: '+const a = 1;\n-const a = 0;', startMs: base + 110000, endMs: base + 132000, durationSec: 22.0, tokens: 6400, status: 'ok', summary: 'Update trace renderer' },
        { id: 'ev-t2-err', turnIndex: 2, stepIndex: 9, category: 'rate_limit', label: '429 Retry', httpStatus: 429, retryCount: 2, startMs: base + 140000, endMs: base + 165000, durationSec: 25.0, tokens: 500, status: 'error', summary: 'Rate limit backoff' }
      ]
    },
    contextChangeEvents: [
      { id: 'ev-compact-1', type: 'compact', timestamp: base + 135000, turnIndex: 2, stepIndex: 8, freedTokens: 128000 }
    ]
  };
}

test('1. 真实数据渲染与 R13-08 全节点滚动哈希增量刷新：中间节点变更必触发重绘，等价快照零重建', () => {
  const env = createTestEnv();
  const sb = loadTraceSandbox(env);
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const payload = buildRealisticSessionPayload();
  const handle = sb.renderExecutionTraceInto(host, payload, { lang: 'zh-CN', active: true });
  const st0 = handle.getState();

  assert.equal(st0.turnsCount, 2);
  assert.equal(st0.eventsCount, 10);
  assert.equal(st0.renderCount, 1);

  handle.update(JSON.parse(JSON.stringify(payload)), { lang: 'zh-CN', active: true });
  assert.equal(handle.getState().renderCount, 1);

  const mutated = JSON.parse(JSON.stringify(payload));
  mutated.executionTrace.nodes[3].status = 'error';
  mutated.executionTrace.nodes[3].durationSec = 9.5;
  handle.update(mutated, { lang: 'zh-CN', active: true });
  assert.equal(handle.getState().renderCount, 2);

  handle.cleanup();
  assert.equal(env.win.getListenerCount(), 0);
  assert.equal(env.doc.getListenerCount(), 0);
});

test('2. 双 Canvas 2D 自由矩形反向磁吸框选、偏好事件同步与 >=10000x 深潜缩放', () => {
  const env = createTestEnv({ storage: { ag_timeline_magnetic_snap_enabled: 'true' } });
  const sb = loadTraceSandbox(env);
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const handle = sb.renderExecutionTraceInto(host, buildRealisticSessionPayload(), { lang: 'zh-CN', active: true });
  const canvas = host.querySelector('[data-om-tl-canvas="true"]');
  assert.ok(canvas);

  canvas.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 600, clientY: 152 });
  env.win.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 60, clientY: 126, altKey: false });
  env.win.flushRaf(16);
  env.win.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 60, clientY: 126, altKey: false });
  env.win.flushRaf(200);

  const afterSel = handle.getState();
  assert.ok(afterSel.sel2DCount >= 2);
  assert.deepEqual(Array.from(afterSel.sel2DTracks), [2]);

  const floatBar = host.querySelector('[data-om-tl-float-bar="true"]');
  assert.equal(floatBar.classList.contains('is-visible'), true);

  env.localStorage.setItem('ag_timeline_magnetic_snap_enabled', 'false');
  env.win.dispatchEvent({ type: 'ag-timeline-prefs-change' });
  assert.equal(handle.getState().snapEnabled, false);

  for (let i = 0; i < 16; i += 1) {
    canvas.dispatch('wheel', { deltaY: -1200, clientX: 200 });
    env.win.flushRaf(300);
  }
  const zoomed = handle.getState();
  assert.ok(zoomed.zoom >= 10000);
  assert.ok((zoomed.viewEndMs - zoomed.viewStartMs) <= 20);
  const ticks = sb.omTraceComputeTicks(zoomed.viewStartMs, zoomed.viewEndMs, 800);
  assert.ok(ticks.stepMs <= 2);

  host.querySelector('[data-om-tl-zoom-reset="true"]').click();
  env.win.flushRaf(300);
  assert.equal(handle.getState().zoom, 1);

  host.querySelector('[data-om-tl-float-clear="true"]').click();
  env.win.flushRaf(200);
  assert.equal(handle.getState().sel2DCount, 0);

  handle.cleanup();
});

test('3. 因果调用树右侧逐行对齐瀑布流色块、琥珀色因果连接线、悬停两行浮窗与工作台布局切换', () => {
  const env = createTestEnv();
  const sb = loadTraceSandbox(env);
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const handle = sb.renderExecutionTraceInto(host, buildRealisticSessionPayload(), { lang: 'zh-CN', active: true });
  const st0 = handle.getState();
  assert.equal(st0.waterfallRowCount, 12);
  assert.ok(st0.waterfallLinkCount >= 6);

  const wfCanvas = host.querySelector('[data-om-tl-waterfall-canvas="true"]');
  assert.ok(wfCanvas);
  assert.equal(wfCanvas.style.height, `${st0.waterfallRowCount * 26}px`);
  assert.ok(wfCanvas._drawLog.some((d) => d.op === 'bezierCurveTo'));
  assert.ok(wfCanvas._drawLog.some((d) => d.op === 'roundRect'));

  wfCanvas.dispatch('pointermove', { clientX: 120, clientY: 26 * 2 + 12 });
  env.win.flushRaf(16);
  const wfTip = host.querySelector('[data-om-tl-wf-tooltip="true"]');
  assert.equal(wfTip.hidden, false);
  assert.ok(wfTip.textContent.includes('Turn #1'));
  assert.ok(wfTip.textContent.includes('tok'));

  wfCanvas.dispatch('pointerleave');
  assert.equal(wfTip.hidden, true);

  host.querySelector('[data-om-tl-links-toggle="true"]').click();
  assert.equal(handle.getState().causalLinksEnabled, false);
  assert.equal(handle.getState().waterfallLinkCount, 0);

  host.querySelector('[data-om-tl-layout="tree"]').click();
  assert.equal(host.querySelector('[data-om-tl-workbench="true"]').getAttribute('data-layout'), 'tree');
  host.querySelector('[data-om-tl-layout="log"]').click();
  assert.equal(host.querySelector('[data-om-tl-workbench="true"]').getAttribute('data-layout'), 'log');
  host.querySelector('[data-om-tl-layout="split"]').click();
  assert.equal(host.querySelector('[data-om-tl-workbench="true"]').getAttribute('data-layout'), 'split');

  handle.cleanup();
});

test('4. 全界面原处二次点击 Toggle 关闭规范（Turn、拐点、瀑布流、调用树、分析卡、文件热点、分类胶囊与偏好控制）', () => {
  const env = createTestEnv({ storage: { ag_second_click_toggle_dismiss_enabled: 'true' } });
  const sb = loadTraceSandbox(env);
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const handle = sb.renderExecutionTraceInto(host, buildRealisticSessionPayload(), { lang: 'zh-CN', active: true });

  const turn1Btn = host.querySelector('[data-om-tl-turn-pill="1"]');
  turn1Btn.click();
  env.win.flushRaf(300);
  assert.equal(handle.getState().activeTurnJump, 1);
  assert.ok(handle.getState().zoom > 1.5);

  host.querySelector('[data-om-tl-turn-pill="1"]').click();
  env.win.flushRaf(300);
  assert.equal(handle.getState().activeTurnJump, null);
  assert.equal(handle.getState().zoom, 1);

  const msBtn = host.querySelector('[data-om-tl-milestone-pill]');
  const msId = msBtn.getAttribute('data-om-tl-milestone-pill');
  msBtn.click();
  env.win.flushRaf(300);
  assert.equal(handle.getState().activeMilestoneId, msId);
  assert.equal(handle.getState().drawerOpen, true);

  host.querySelector(`[data-om-tl-milestone-pill="${msId}"]`).click();
  env.win.flushRaf(300);
  assert.equal(handle.getState().activeMilestoneId, null);
  assert.equal(handle.getState().drawerOpen, false);

  const wfCanvas = host.querySelector('[data-om-tl-waterfall-canvas="true"]');
  wfCanvas.dispatch('click', { clientX: 80, clientY: 26 * 2 + 10 });
  assert.equal(handle.getState().drawerOpen, true);
  assert.ok(handle.getState().selectedEventId);
  const pickedId = handle.getState().selectedEventId;

  wfCanvas.dispatch('click', { clientX: 80, clientY: 26 * 2 + 10 });
  assert.equal(handle.getState().drawerOpen, false);
  assert.equal(handle.getState().selectedEventId, null);

  host.querySelector(`[data-om-tl-wf-ev="${pickedId}"]`).click();
  assert.equal(handle.getState().drawerOpen, true);
  host.querySelector(`[data-om-tl-wf-ev="${pickedId}"]`).click();
  assert.equal(handle.getState().drawerOpen, false);

  const cardEvBtn = host.querySelector('[data-om-tl-card-ev]');
  const cardEvId = cardEvBtn.getAttribute('data-om-tl-card-ev');
  cardEvBtn.click();
  assert.equal(handle.getState().drawerOpen, true);
  host.querySelector(`[data-om-tl-card-ev="${cardEvId}"]`).click();
  assert.equal(handle.getState().drawerOpen, false);

  const fileRow = host.querySelector('[data-om-tl-focus-file]');
  const fp = fileRow.getAttribute('data-om-tl-focus-file');
  fileRow.click();
  assert.equal(handle.getState().focusedFilePath, fp);
  host.querySelector(`[data-om-tl-focus-file="${fp}"]`).click();
  assert.equal(handle.getState().focusedFilePath, null);

  host.querySelector('[data-om-tl-cat="file"]').click();
  assert.equal(handle.getState().catFilter, 'file');
  host.querySelector('[data-om-tl-cat="file"]').click();
  assert.equal(handle.getState().catFilter, 'all');

  env.localStorage.setItem('ag_second_click_toggle_dismiss_enabled', 'false');
  env.win.dispatchEvent({ type: 'ag-timeline-prefs-change' });
  assert.equal(handle.getState().secondClickDismiss, false);
  host.querySelector(`[data-om-tl-wf-ev="${pickedId}"]`).click();
  assert.equal(handle.getState().drawerOpen, true);
  host.querySelector(`[data-om-tl-wf-ev="${pickedId}"]`).click();
  assert.equal(handle.getState().drawerOpen, true);

  handle.cleanup();
});

test('5. 看板小组件 renderExecutionTraceWidget：特殊 nodeId 不崩溃、甘特与分类二次点击 Toggle、键盘 Enter/Space 无障碍', () => {
  const env = createTestEnv();
  const byId = new Map();
  const makeBox = (id) => {
    const node = env.doc.createElement('div');
    node.id = id;
    byId.set(id, node);
    env.doc.body.appendChild(node);
    return node;
  };
  const segWrap = makeBox('ctx-trace-view-segs');
  const catWrap = makeBox('ctx-trace-cat-filters');
  makeBox('ctx-trace-summary-badge');
  const svg = env.doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'ctx-trace-gantt-svg';
  byId.set('ctx-trace-gantt-svg', svg);
  env.doc.body.appendChild(svg);
  const streamEl = makeBox('ctx-trace-stream-list');

  const toolCatBtn = env.doc.createElement('button');
  toolCatBtn.setAttribute('data-trace-cat', 'tool');
  catWrap.appendChild(toolCatBtn);

  const trickyId = 'node["quote\'\\slash]';
  const tl = {
    executionTrace: {
      totalSpanSec: 5,
      nodes: [
        { id: trickyId, category: 'tool', label: 'edit_file', summary: 'special id', stepIndex: 1, turnIndex: 1, durationSec: 1.2, tokens: 300, status: 'ok' }
      ],
      ganttTracks: {
        tool: [{ nodeId: trickyId, label: 'edit_file', stepIndex: 1, turnIndex: 1, startOffsetSec: 0.5, durationSec: 1.2, status: 'ok', summary: 'special id' }]
      }
    }
  };

  const widgetState = { traceMode: 'duration', traceCatFilter: 'all', traceSearchQuery: '', traceSelectedNodeId: null, sessionTimeline: tl };
  const sandbox = {
    console,
    document: env.doc,
    window: env.win,
    localStorage: env.localStorage,
    state: widgetState,
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    short: (n) => String(n),
    createSvgEl: (tag, attrs) => {
      const n = env.doc.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, String(v));
      return n;
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/renderer/execution-trace.js'), 'utf8'), sandbox);

  sandbox.initExecutionTraceControls();
  sandbox.renderExecutionTraceWidget(tl);

  const rect = svg.querySelector('[data-trace-node-id]');
  assert.ok(rect);
  assert.doesNotThrow(() => rect.click());
  assert.equal(widgetState.traceSelectedNodeId, trickyId);

  const rect2 = svg.querySelector('[data-trace-node-id]');
  rect2.click();
  assert.equal(widgetState.traceSelectedNodeId, null);

  const row = streamEl.querySelector('[data-trace-row-id]');
  assert.equal(row.getAttribute('tabindex'), '0');
  assert.equal(row.getAttribute('role'), 'button');
  assert.equal(row.getAttribute('aria-expanded'), 'false');
  row.dispatch('keydown', { key: 'Enter' });
  assert.equal(widgetState.traceSelectedNodeId, trickyId);
  streamEl.querySelector('[data-trace-row-id]').dispatch('keydown', { key: ' ' });
  assert.equal(widgetState.traceSelectedNodeId, null);

  catWrap.dispatch('click', { target: toolCatBtn });
  assert.equal(widgetState.traceCatFilter, 'tool');
  catWrap.dispatch('click', { target: toolCatBtn });
  assert.equal(widgetState.traceCatFilter, 'all');
  assert.ok(segWrap);
});

test('6. R13-07 P0 kernel-xray #516 流式期 O(1) 缓存命中零全文档 querySelectorAll 扫描与观测器过滤', () => {
  const env = createTestEnv();
  const { doc } = env;

  const chatRow = doc.createElement('div');
  const runLabel = doc.createElement('span');
  runLabel.textContent = 'Running';
  chatRow.appendChild(runLabel);
  doc.body.appendChild(chatRow);

  const streamTextBox = doc.createElement('div');
  const streamTextNode = { nodeType: 3, nodeValue: 'token 1', textContent: 'token 1', parentElement: streamTextBox, parentNode: streamTextBox };
  streamTextBox.children.push(streamTextNode);
  doc.body.appendChild(streamTextBox);

  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'settings-sidebar');
  const sideItem = doc.createElement('div');
  sidebar.appendChild(sideItem);
  doc.body.appendChild(sidebar);

  const pluginEl = doc.createElement('div');
  pluginEl.setAttribute('data-ag-plugin-owned', 'true');
  doc.body.appendChild(pluginEl);

  const snap0 = kernelXray.buildKernelXraySnapshot({ lang: 'en', contextUsed: 80000, contextBudget: 200000 }, { isRunning: true, phase: 'thinking', thinkingTps: 45 });
  const r0 = kernelXray.syncChatRunningBadge(doc, snap0);
  assert.equal(r0.mounted, 1);
  assert.equal(r0.cacheHit, false);

  const qsaBaseline = doc.getQsaCalls();
  for (let i = 1; i <= 20; i += 1) {
    const snapN = kernelXray.buildKernelXraySnapshot(
      { lang: 'en', contextUsed: 80000 + i * 500, contextBudget: 200000 },
      { isRunning: true, phase: i % 2 === 0 ? 'tool_exec' : 'thinking', thinkingTps: 45 + i, activeToolName: 'read_file', activeToolElapsedMs: i * 40 }
    );
    const res = kernelXray.syncChatRunningBadge(doc, snapN);
    assert.equal(res.mounted, 1);
    assert.equal(res.cacheHit, true);
  }
  assert.equal(doc.getQsaCalls(), qsaBaseline);
  const badge = chatRow.querySelector(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`);
  assert.ok(badge && badge.textContent.includes('read_file'));

  let observerCb = null;
  class FakeMO {
    constructor(cb) { observerCb = cb; }
    observe() {}
    disconnect() {}
  }
  let syncSchedules = 0;
  const origSetTimeout = global.setTimeout;
  global.setTimeout = (fn, ms) => {
    syncSchedules += 1;
    return origSetTimeout(fn, ms);
  };
  try {
    const obs = kernelXray.installChatRunningBadgeObserver(doc, () => snap0, { MutationObserver: FakeMO, debounceMs: 500 });
    assert.ok(observerCb);

    observerCb([
      { type: 'childList', target: pluginEl, addedNodes: [], removedNodes: [] },
      { type: 'childList', target: sideItem, addedNodes: [], removedNodes: [] },
      { type: 'characterData', target: streamTextNode, addedNodes: [], removedNodes: [] }
    ]);
    assert.equal(syncSchedules, 0);

    observerCb([
      { type: 'childList', target: chatRow, addedNodes: [], removedNodes: [runLabel] }
    ]);
    assert.equal(syncSchedules, 1);
    obs.dispose();
  } finally {
    global.setTimeout = origSetTimeout;
  }

  runLabel.remove();
  const snapAfterDetach = kernelXray.buildKernelXraySnapshot({ lang: 'en', contextUsed: 90000, contextBudget: 200000 }, { isRunning: true, phase: 'thinking', thinkingTps: 60 });
  const rDetached = kernelXray.syncChatRunningBadge(doc, snapAfterDetach);
  assert.equal(rDetached.cacheHit, false);
  assert.equal(rDetached.mounted, 0);
});

test('7. 源码静态红线门禁：零禁用名称、零 Emoji、零空闲 infinite 动画、零重字重、零亮紫硬编码', () => {
  const files = ['src/renderer/execution-trace.js', 'src/renderer/kernel-xray.js'];
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{FE0F}]/u;
  const brightPurpleRe = /#(?:9333ea|a855f7|c084fc|7c3aed|8b5cf6|d946ef|e879f9|a21caf|6d28d9|5b21b6|7e22ce)\b/i;
  const heavyFwRe = /font-weight\s*[:=]\s*['"]?(?:[6-9]\d\d|bold)/i;

  for (const rel of files) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/\bPro\s+Max\b/i.test(src), false);
    assert.equal(emojiRe.test(src), false);
    assert.equal(brightPurpleRe.test(src), false);
    assert.equal(heavyFwRe.test(src), false);
    assert.equal(/\binfinite\b/i.test(src), false);
  }
});
