'use strict';
/**
 * Issue #516 专项回归与基准测试：
 * 1. 3 个各含 1,800 步历史长会话 A/B/C 来回切换（A->B->C->A->B->C）秒切热缓存耗时 (<5ms) 与冷计算 100% 深度一致；
 * 2. 零脏读失效矩阵：追加第 1,801 步 transcript、账本写入新记录、.pb 文件变化、内存修订号/预算/配置变更、lite/mode 隔离与 LRU 驱逐；
 * 3. 嵌套结构不可变防污染校验 + collectSessionTimelineAsync 主线程热缓存前置命中校验；
 * 4. compact-right-pane 与 full-session-panel 隐藏态切换零多余 DOM 重建、展开单帧精准渲染与等价签名去重校验。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const collector = require('../lib/meter-collector');
const core = require('../lib/meter-core');
const compactMod = require('../src/renderer/compact-right-pane.js');

const FSP_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'full-session-panel.js'), 'utf8');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/**
 * 构造含指定步数的真实长会话 transcript.jsonl 与 .pb 轨迹文件。
 */
function buildLargeSessionFixture(agDir, cid, stepCount, seedOffset = 0) {
  const logDir = path.join(agDir, 'brain', cid, '.system_generated', 'logs');
  const convDir = path.join(agDir, 'conversations');
  fs.mkdirSync(logDir, { recursive: true });
  fs.mkdirSync(convDir, { recursive: true });

  const trPath = path.join(logDir, 'transcript.jsonl');
  const pbPath = path.join(convDir, `${cid}.pb`);
  const baseMs = Date.UTC(2026, 11, 20, 8, 0, 0) + seedOffset * 3_600_000;
  const lines = [];

  for (let s = 0; s < stepCount; s++) {
    const tsIso = new Date(baseMs + s * 1000).toISOString();
    const mod = s % 4;
    if (mod === 0) {
      lines.push(JSON.stringify({
        step_index: s,
        type: 'USER_INPUT',
        source: 'USER_EXPLICIT',
        created_at: tsIso,
        content: `会话 ${cid.slice(0, 8)} 第 ${Math.floor(s / 4) + 1} 轮用户问题：核查长会话切换性能 #${s}`
      }));
    } else if (mod === 1) {
      lines.push(JSON.stringify({
        step_index: s,
        callId: `${cid}-call-${s}`,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: tsIso,
        model: 'gemini-4-neon',
        input_tokens: 1800 + (s % 120) * 10 + seedOffset * 50,
        cache_read_tokens: 12000 + s * 4,
        output_tokens: 240 + (s % 40),
        thinking_output_tokens: 60 + (s % 15),
        content: `助手第 ${s} 步响应：正在检查索引与缓存命中。`,
        tool_calls: [{ name: 'read_file', args: { Path: `src/mod-${s % 12}.js` }, status: 'completed' }]
      }));
    } else if (mod === 2) {
      lines.push(JSON.stringify({
        step_index: s,
        type: 'TOOL_RESULT',
        status: 'DONE',
        created_at: tsIso,
        content: `读取 src/mod-${s % 12}.js 完成，大小 ${(s % 20 + 1) * 512}B`
      }));
    } else {
      lines.push(JSON.stringify({
        step_index: s,
        callId: `${cid}-call-${s}`,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: tsIso,
        model: 'gemini-4-neon',
        input_tokens: 1500 + (s % 80) * 8 + seedOffset * 40,
        cache_read_tokens: 12400 + s * 4,
        output_tokens: 190 + (s % 30),
        content: `第 ${s} 步汇总结论已生成。`
      }));
    }
  }

  fs.writeFileSync(trPath, `${lines.join('\n')}\n`, 'utf8');
  fs.writeFileSync(pbPath, Buffer.from(`PB-MOCK-${cid}-${stepCount}`, 'utf8'));
  return { trPath, pbPath, baseMs };
}

/**
 * 可审计轻量化 MockDOM（用于统计 compact-right-pane 真实 DOM 重建与布局读取次数）。
 */
function createInstrumentedCompactDom() {
  const counters = {
    createElement: 0,
    replaceChildren: 0,
    getBoundingClientRect: 0
  };
  const docListeners = new Map();

  class MockClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    add(...cls) { cls.forEach((c) => this._set.add(c)); this._el._className = [...this._set].join(' '); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._el._className = [...this._set].join(' '); }
    toggle(c, force) {
      const on = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (on) this._set.add(c); else this._set.delete(c);
      this._el._className = [...this._set].join(' ');
      return on;
    }
    contains(c) { return this._set.has(c); }
    _fromStr(s) { this._set = new Set(String(s || '').split(/\s+/).filter(Boolean)); }
  }

  class MockNode {
    constructor(tag, doc) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.parentElement = null;
      this.children = [];
      this.attributes = new Map();
      this.style = {
        _vars: new Map(),
        setProperty(k, v) { this._vars.set(k, String(v)); },
        getPropertyValue(k) { return this._vars.get(k) || ''; }
      };
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this._className = '';
      this.classList = new MockClassList(this);
      this._textContent = '';
      this.title = '';
      this._listeners = new Map();
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._fromStr(v); }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get childElementCount() { return this.children.filter((c) => c instanceof MockNode).length; }
    get lastElementChild() {
      const els = this.children.filter((c) => c instanceof MockNode);
      return els.length ? els[els.length - 1] : null;
    }
    getBoundingClientRect() {
      counters.getBoundingClientRect += 1;
      return this.hidden ? { left: 0, top: 0, width: 0, height: 0 } : { left: 0, top: 0, width: 340, height: 600 };
    }
    getClientRects() { return this.hidden ? [] : [{ width: 340, height: 600 }]; }
    get textContent() {
      if (!this.children.length) return this._textContent;
      return this.children.map((c) => c.textContent ?? c.nodeValue ?? '').join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    set innerHTML(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._textContent; }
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
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = this;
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
      if (pos >= 0) this.children.splice(pos, 0, child);
      else this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      counters.replaceChildren += 1;
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    replaceChild(nextNode, oldNode) {
      counters.replaceChildren += 1;
      const idx = this.children.indexOf(oldNode);
      if (idx < 0) return oldNode;
      oldNode.parentElement = null;
      nextNode.parentElement = this;
      this.children[idx] = nextNode;
      return oldNode;
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) return this.classList.contains(p.slice(1));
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
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (c instanceof MockNode) {
            if (c.matches(sel)) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
    click() {
      for (const fn of (this._listeners.get('click') || [])) {
        fn({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {} });
      }
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    head: null,
    body: null,
    activeElement: null,
    _docListeners: docListeners,
    createElement(tag) {
      counters.createElement += 1;
      return new MockNode(tag, doc);
    },
    createElementNS(_ns, tag) {
      counters.createElement += 1;
      return new MockNode(tag, doc);
    },
    createTextNode(txt) { return { nodeValue: String(txt ?? ''), textContent: String(txt ?? '') }; },
    createDocumentFragment() {
      const frag = { _isFrag: true, children: [], appendChild(c) { this.children.push(c); return c; } };
      return frag;
    },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null;
    },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchVisibilityChange() {
      for (const fn of (docListeners.get('visibilitychange') || [])) fn({ type: 'visibilitychange' });
    }
  };
  doc.head = new MockNode('head', doc);
  doc.body = new MockNode('body', doc);

  const overviewPanel = new MockNode('aside', doc);
  overviewPanel.setAttribute('data-testid', 'overview-panel');
  const scrollContainer = new MockNode('div', doc);
  scrollContainer.className = 'overflow-y-auto';
  const taskCard = new MockNode('div', doc);
  taskCard.setAttribute('data-testid', 'overview-panel-row-tasks');
  scrollContainer.appendChild(taskCard);
  overviewPanel.appendChild(scrollContainer);
  doc.body.appendChild(overviewPanel);

  // 初始夹具搭建完成后清零计数，仅审计业务渲染开销
  counters.createElement = 0;
  counters.replaceChildren = 0;
  counters.getBoundingClientRect = 0;

  return { doc, overviewPanel, scrollContainer, counters };
}

/**
 * 构造用于 full-session-panel 控制器验证的轻量化沙箱 DOM（零真实浏览器依赖，毫秒级运行）。
 */
function createInstrumentedFspSandbox() {
  const counters = {
    createElement: 0,
    innerHtmlWrites: 0,
    layoutReads: 0
  };

  class FspMockClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    add(...cls) { cls.forEach((c) => this._set.add(c)); this._el._className = [...this._set].join(' '); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._el._className = [...this._set].join(' '); }
    toggle(c, force) {
      const on = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (on) this._set.add(c); else this._set.delete(c);
      this._el._className = [...this._set].join(' ');
      return on;
    }
    contains(c) { return this._set.has(c); }
    _fromStr(s) { this._set = new Set(String(s || '').split(/\s+/).filter(Boolean)); }
  }

  class FspMockEl {
    constructor(tag = 'div', id = '') {
      this.tagName = String(tag).toUpperCase();
      this.attributes = new Map();
      if (id) this.attributes.set('id', id);
      this.parentElement = null;
      this.children = [];
      this.hidden = false;
      this.isConnected = true;
      this._className = '';
      this.classList = new FspMockClassList(this);
      this._textContent = '';
      this._innerHTML = '';
      this.value = '';
      this.scrollTop = 0;
      this.style = {
        display: '',
        visibility: '',
        opacity: '',
        _vars: new Map(),
        setProperty(k, v) { this._vars.set(k, String(v)); },
        getPropertyValue(k) { return this._vars.get(k) || ''; },
        removeProperty(k) { this._vars.delete(k); }
      };
      this.dataset = {};
      this._listeners = new Map();
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._fromStr(v); }
    get clientWidth() { counters.layoutReads += 1; return this.hidden ? 0 : 960; }
    get clientHeight() { counters.layoutReads += 1; return this.hidden ? 0 : 720; }
    get offsetWidth() { counters.layoutReads += 1; return this.hidden ? 0 : 960; }
    get offsetHeight() { counters.layoutReads += 1; return this.hidden ? 0 : 40; }
    getBoundingClientRect() {
      counters.layoutReads += 1;
      return this.hidden ? { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 } : { left: 0, top: 0, width: 960, height: 720, right: 960, bottom: 720 };
    }
    get textContent() { return this._textContent; }
    set textContent(v) { this._textContent = String(v ?? ''); }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      counters.innerHtmlWrites += 1;
      this._innerHTML = String(v ?? '');
      this.children = [];
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (!child) return child;
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child) { return this.appendChild(child); }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) return this.classList.contains(p.slice(1));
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
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (c instanceof FspMockEl) {
            if (c.matches(sel)) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
    getContext() {
      return {
        setTransform() {}, clearRect() {}, fillRect() {}, strokeRect() {},
        beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {},
        fill() {}, stroke() {}, save() {}, restore() {}, clip() {},
        measureText: (t) => ({ width: String(t || '').length * 6 }),
        fillText() {}, strokeText() {}, setLineDash() {},
        createLinearGradient: () => ({ addColorStop() {} })
      };
    }
  }

  const hostEl = new FspMockEl('div', 'ag-context-meter-host');
  const panelEl = new FspMockEl('div', 'panel');
  const paneEl = new FspMockEl('div', 'pane-ctx-session');
  const fspRoot = new FspMockEl('div', 'fsp-root');
  const fspTopChrome = new FspMockEl('div', 'fsp-topchrome');
  const fspPbar = new FspMockEl('div', 'fsp-pbar');
  const fspGuide = new FspMockEl('div', 'fsp-guide');
  const fspFsbar = new FspMockEl('div', 'fsp-fsbar');
  const fspFbar = new FspMockEl('div', 'fsp-fbar');
  const fspStage = new FspMockEl('div', 'fsp-stage');
  const fspGrid = new FspMockEl('div', 'fsp-grid');
  const fspDrawer = new FspMockEl('div', 'fsp-drawer');
  const fspQbox = new FspMockEl('div', 'fsp-qbox');
  const fspQ = new FspMockEl('input', 'fsp-q');
  const fspQpop = new FspMockEl('div', 'fsp-qpop');
  const fspCustPop = new FspMockEl('div', 'fsp-custpop');
  const fspTip = new FspMockEl('div', 'fsp-tip');

  fspTopChrome.appendChild(fspPbar);
  fspTopChrome.appendChild(fspGuide);
  fspTopChrome.appendChild(fspFsbar);
  fspTopChrome.appendChild(fspFbar);
  fspQbox.appendChild(fspQ);
  fspTopChrome.appendChild(fspQbox);
  fspStage.appendChild(fspGrid);
  fspStage.appendChild(fspDrawer);
  fspRoot.appendChild(fspTopChrome);
  fspRoot.appendChild(fspStage);
  fspRoot.appendChild(fspQpop);
  fspRoot.appendChild(fspCustPop);
  fspRoot.appendChild(fspTip);
  paneEl.appendChild(fspRoot);
  panelEl.appendChild(paneEl);
  hostEl.appendChild(panelEl);

  const byId = new Map([
    ['ag-context-meter-host', hostEl],
    ['panel', panelEl],
    ['pane-ctx-session', paneEl],
    ['fsp-root', fspRoot],
    ['fsp-topchrome', fspTopChrome],
    ['fsp-pbar', fspPbar],
    ['fsp-guide', fspGuide],
    ['fsp-fsbar', fspFsbar],
    ['fsp-fbar', fspFbar],
    ['fsp-stage', fspStage],
    ['fsp-grid', fspGrid],
    ['fsp-drawer', fspDrawer],
    ['fsp-qbox', fspQbox],
    ['fsp-q', fspQ],
    ['fsp-qpop', fspQpop],
    ['fsp-custpop', fspCustPop],
    ['fsp-tip', fspTip]
  ]);

  const shadowRoot = {
    host: hostEl,
    querySelector(sel) {
      if (typeof sel === 'string' && sel.startsWith('#') && !sel.includes(' ')) {
        return byId.get(sel.slice(1)) || null;
      }
      return panelEl.querySelector(sel);
    },
    querySelectorAll(sel) { return panelEl.querySelectorAll(sel); },
    getElementById(id) { return byId.get(id) || null; },
    appendChild(child) { return panelEl.appendChild(child); }
  };

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    head: new FspMockEl('head'),
    body: new FspMockEl('body'),
    documentElement: new FspMockEl('html'),
    createElement(tag) {
      counters.createElement += 1;
      return new FspMockEl(tag);
    },
    createElementNS(_ns, tag) {
      counters.createElement += 1;
      return new FspMockEl(tag);
    },
    createTextNode(t) { return { nodeValue: String(t ?? ''), textContent: String(t ?? '') }; },
    getElementById(id) { return byId.get(id) || null; },
    querySelector(sel) { return shadowRoot.querySelector(sel); },
    querySelectorAll(sel) { return shadowRoot.querySelectorAll(sel); },
    addEventListener() {},
    removeEventListener() {}
  };

  let rafSeq = 0;
  const ctx = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    WeakSet,
    WeakMap,
    JSON,
    RegExp,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    performance,
    document: doc,
    window: {
      innerWidth: 1440,
      innerHeight: 900,
      devicePixelRatio: 1,
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ getPropertyValue: () => '', paddingTop: '0', paddingBottom: '0', marginBottom: '0' })
    },
    getComputedStyle: () => ({ getPropertyValue: () => '', paddingTop: '0', paddingBottom: '0', marginBottom: '0' }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    requestAnimationFrame: () => ++rafSeq,
    cancelAnimationFrame() {},
    setTimeout,
    clearTimeout,
    __AGContextMeterCore: core,
    ...core
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(FSP_SRC, ctx, { filename: 'full-session-panel.js' });

  const ctrl = ctx.__AGFullSessionPanel.createFullSessionPanelController({
    getShadowRoot: () => shadowRoot,
    getHostEl: () => hostEl,
    getPanelEl: () => panelEl,
    getCore: () => core,
    getLang: () => 'zh-CN',
    isLightTheme: () => false
  });

  // 归零夹具搭建期计数
  counters.createElement = 0;
  counters.innerHtmlWrites = 0;
  counters.layoutReads = 0;

  return { ctrl, doc, hostEl, panelEl, paneEl, fspRoot, counters };
}

function makeFspSessionInput(cid, latestStep, totalTokens, updatedAt) {
  const calls = [
    {
      callId: `${cid}-c1`,
      stepIndex: latestStep - 2,
      turnIndex: 1,
      timestamp: updatedAt - 12000,
      model: 'gemini-4-neon',
      modelLabel: 'Gemini 4 Neon',
      inputTokens: Math.round(totalTokens * 0.2),
      cacheReadTokens: Math.round(totalTokens * 0.7),
      outputTokens: Math.round(totalTokens * 0.1),
      thinkingTokens: 320,
      contextWindowTokens: totalTokens,
      ttftSec: 0.4,
      streamingSec: 1.1,
      durationSec: 1.5,
      status: 'completed'
    },
    {
      callId: `${cid}-c2`,
      stepIndex: latestStep,
      turnIndex: 2,
      timestamp: updatedAt,
      model: 'gemini-4-neon',
      modelLabel: 'Gemini 4 Neon',
      inputTokens: Math.round(totalTokens * 0.25),
      cacheReadTokens: Math.round(totalTokens * 0.65),
      outputTokens: Math.round(totalTokens * 0.1),
      thinkingTokens: 410,
      contextWindowTokens: totalTokens,
      ttftSec: 0.35,
      streamingSec: 0.9,
      durationSec: 1.25,
      status: 'completed'
    }
  ];
  return {
    cascadeId: cid,
    conversationId: cid,
    route: cid,
    sessionTitle: `长会话 ${cid}`,
    latestStep,
    totalTokens,
    updatedAt,
    contextUsed: totalTokens,
    contextBudget: 200000,
    calls,
    latest: {
      actual: totalTokens,
      budget: 200000,
      serviceLimit: 200000,
      percent: Number(((totalTokens / 200000) * 100).toFixed(1)),
      model: 'gemini-4-neon',
      status: 'reported'
    },
    scan: {
      cascadeId: cid,
      steps: latestStep,
      userMessages: 2,
      assistantMessages: 2
    },
    timeline: {
      cascadeId: cid,
      latestStep,
      totalTokens,
      updatedAt,
      turns: [
        { turnIndex: 1, stepIndex: latestStep - 3, preview: `任务 ${cid} 第一轮`, calls: [calls[0]] },
        { turnIndex: 2, stepIndex: latestStep - 1, preview: `任务 ${cid} 第二轮`, calls: [calls[1]] }
      ],
      executionTrace: {
        nodes: [
          { id: `${cid}-n1`, stepIndex: latestStep - 2, category: 'model', label: 'llm_call', status: 'completed', durationSec: 1.5 },
          { id: `${cid}-n2`, stepIndex: latestStep, category: 'model', label: 'llm_call', status: 'completed', durationSec: 1.25 }
        ]
      }
    }
  };
}

test('Issue #516 后端 LRU 热摘要缓存：3 个 1,800 步历史长会话来回切换 <5ms、100% 深度一致且防外部修改污染', async () => {
  collector.clearIncrementalReadCachesForTest();
  collector.clearSessionSummaryCacheForTest();

  const root = makeTempDir('ag-issue516-hot-lru-');
  const agDir = path.join(root, 'antigravity');
  const agCliDir = path.join(root, 'antigravity-cli');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(agCliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const cidA = 'aaaaaaaa-1111-4111-8111-111111111111';
  const cidB = 'bbbbbbbb-2222-4222-8222-222222222222';
  const cidC = 'cccccccc-3333-4333-8333-333333333333';

  try {
    buildLargeSessionFixture(agDir, cidA, 1800, 1);
    buildLargeSessionFixture(agDir, cidB, 1800, 2);
    buildLargeSessionFixture(agDir, cidC, 1800, 3);

    // 给每个会话预置一条持久化账本记录（验证 SQLite/JSON 账本混合合并与冷热一致）
    const recRes = collector.recordModelCalls([
      {
        callId: `${cidA}-ledger-seed`,
        cascadeId: cidA,
        stepIndex: 1799,
        model: 'gemini-4-neon',
        inputTokens: 2100,
        cacheReadTokens: 16000,
        outputTokens: 320,
        totalTokens: 18420,
        timestamp: Date.UTC(2026, 11, 20, 10, 0, 0),
        date: '2026-12-20'
      },
      {
        callId: `${cidB}-ledger-seed`,
        cascadeId: cidB,
        stepIndex: 1799,
        model: 'gemini-4-neon',
        inputTokens: 2200,
        cacheReadTokens: 17000,
        outputTokens: 340,
        totalTokens: 19540,
        timestamp: Date.UTC(2026, 11, 20, 11, 0, 0),
        date: '2026-12-20'
      },
      {
        callId: `${cidC}-ledger-seed`,
        cascadeId: cidC,
        stepIndex: 1799,
        model: 'gemini-4-neon',
        inputTokens: 2300,
        cacheReadTokens: 18000,
        outputTokens: 360,
        totalTokens: 20660,
        timestamp: Date.UTC(2026, 11, 20, 12, 0, 0),
        date: '2026-12-20'
      }
    ], { agDir });
    assert.equal(recRes.ok, true);

    const baseOpts = { agDir, agCliDir, stateDir, skipWsl: true, budgetTokens: 200000 };

    // 第一轮冷计算：A -> B -> C
    const coldSamples = {};
    const coldDurationsMs = [];
    for (const cid of [cidA, cidB, cidC]) {
      const t0 = performance.now();
      const summary = await collector.getSummary(cid, baseOpts);
      const dt = performance.now() - t0;
      coldDurationsMs.push(dt);
      coldSamples[cid] = JSON.parse(JSON.stringify(summary));
      assert.equal(summary.cascadeId, cid);
      assert.equal(summary.totalSteps, 1800, `${cid} 冷计算步数必须精确为 1800`);
      assert.equal(summary.latestStep, 1799);
      assert.ok(summary.sessionCalls.length >= 900, `${cid} 应包含全部模型调用`);
      assert.ok(summary.compositionBreakdown && Array.isArray(summary.compositionBreakdown.items), '完整摘要应包含 compositionBreakdown');
      assert.ok(summary.executionTrace && Array.isArray(summary.executionTrace.nodes), '完整摘要应包含 executionTrace');
      assert.ok(summary.latest && summary.latest.budget === 200000);
    }

    const statsAfterCold = collector.getSessionSummaryHotCacheStats();
    assert.equal(statsAfterCold.size, 3);
    assert.equal(statsAfterCold.misses, 3);
    assert.equal(statsAfterCold.hits, 0);
    assert.ok(statsAfterCold.capacity >= 24 && statsAfterCold.capacity <= 32, `热缓存容量应在 24~32 之间，实际=${statsAfterCold.capacity}`);

    // 第二、三轮连续来回热切：A -> B -> C -> A -> B -> C（全部零重算、单次耗时 < 5ms 且 100% 深度一致）
    const warmDurationsMs = [];
    for (const cid of [cidA, cidB, cidC, cidA, cidB, cidC]) {
      const t0 = performance.now();
      const hotSummary = await collector.getSummary(cid, baseOpts);
      const dt = performance.now() - t0;
      warmDurationsMs.push(dt);
      assert.ok(dt < 5, `1,800 步长会话热切命中必须 < 5ms，实际=${dt.toFixed(3)}ms`);
      assert.deepEqual(JSON.parse(JSON.stringify(hotSummary)), coldSamples[cid], '热缓存命中结果必须与冷计算 100% 深度一致');
    }

    const statsAfterWarm = collector.getSessionSummaryHotCacheStats();
    assert.equal(statsAfterWarm.hits, 6, '6 次连续热切必须全部命中 LRU 缓存');
    assert.equal(statsAfterWarm.misses, 3, '热切期间不得新增任何冷重算');

    // 防外部原地修改污染测试：篡改顶层与尝试修改冻结嵌套数组/对象均不得污染缓存
    const borrowed = await collector.getSummary(cidA, baseOpts);
    borrowed.totalSteps = 999999;
    borrowed.sessionTitle = 'MUTATED_TITLE';
    assert.throws(() => { borrowed.sessionCalls.push({ callId: 'injected' }); }, TypeError, '嵌套 sessionCalls 数组应冻结防篡改');
    assert.throws(() => { borrowed.latest.actual = 0; }, TypeError, '嵌套 latest 对象应冻结防篡改');
    const cleanAgain = await collector.getSummary(cidA, baseOpts);
    assert.equal(cleanAgain.totalSteps, 1800, '外部修改返回顶层字段不得污染热缓存');
    assert.equal(cleanAgain.sessionTitle, coldSamples[cidA].sessionTitle);
    assert.equal(cleanAgain.sessionCalls.length, coldSamples[cidA].sessionCalls.length);

    // 验证 collectSessionTimelineAsync 在主线程前置命中热缓存
    const tl1 = await collector.collectSessionTimelineAsync(cidA, { ...baseOpts, useWorker: false });
    const tl2 = await collector.collectSessionTimelineAsync(cidA, { ...baseOpts, useWorker: false });
    assert.equal(tl1, tl2, 'collectSessionTimelineAsync 应直接命中主线程缓存复用');
    assert.ok(collector.getSessionSummaryHotCacheStats().timelineMainThreadCacheHits >= 1, '应记录主线程前置缓存命中次数');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Issue #516 零脏读失效矩阵：追加 1801 步、账本写入、.pb 变动、配置/预算变更、lite/mode 隔离与 LRU 淘汰', async () => {
  collector.clearIncrementalReadCachesForTest();
  collector.clearSessionSummaryCacheForTest();

  const root = makeTempDir('ag-issue516-invalidation-');
  const agDir = path.join(root, 'antigravity');
  const agCliDir = path.join(root, 'antigravity-cli');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(agCliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const cidA = 'aaaaaaaa-4444-4444-8444-444444444444';
  const cidB = 'bbbbbbbb-5555-4555-8555-555555555555';
  const cidC = 'cccccccc-6666-4666-8666-666666666666';

  try {
    const fixA = buildLargeSessionFixture(agDir, cidA, 1800, 1);
    const fixB = buildLargeSessionFixture(agDir, cidB, 1800, 2);
    const fixC = buildLargeSessionFixture(agDir, cidC, 1800, 3);
    const opts = { agDir, agCliDir, stateDir, skipWsl: true, budgetTokens: 200000 };

    // 预热 A、B、C
    const sA0 = await collector.getSummary(cidA, opts);
    const sB0 = await collector.getSummary(cidB, opts);
    const sC0 = await collector.getSummary(cidC, opts);
    assert.equal(sA0.totalSteps, 1800);
    assert.equal(sB0.totalSteps, 1800);
    assert.equal(sC0.totalSteps, 1800);

    // (1) 会话 A 追加第 1,801 步（step_index=1800）：下一次请求必须立即失效并拿到最新 1,801 步数据
    const step1801Line = JSON.stringify({
      step_index: 1800,
      callId: `${cidA}-call-1800-new`,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: new Date(fixA.baseMs + 1801 * 1000).toISOString(),
      model: 'gemini-4-neon',
      input_tokens: 3333,
      cache_read_tokens: 22222,
      output_tokens: 777,
      content: '第 1801 步新增响应'
    }) + '\n';
    fs.appendFileSync(fixA.trPath, step1801Line, 'utf8');

    const sA1 = await collector.getSummary(cidA, opts);
    assert.equal(sA1.totalSteps, 1801, '追加第 1801 步后必须立即失效重算并拿到 1801 步');
    assert.equal(sA1.latestStep, 1800);
    assert.equal(sA1.sessionCalls.length, sA0.sessionCalls.length + 1);
    assert.equal(sA1.latest.callId, `${cidA}-call-1800-new`);
    assert.equal(sA1.latest.outputTokens, 777);

    // 同时验证 B 和 C 不受 A 文件变更影响，仍直接命中缓存
    const hitsBeforeB = collector.getSessionSummaryHotCacheStats().hits;
    const sBHit = await collector.getSummary(cidB, opts);
    assert.equal(sBHit.totalSteps, 1800);
    assert.equal(collector.getSessionSummaryHotCacheStats().hits, hitsBeforeB + 1, 'A 的文件变化不应误杀 B 的缓存命中');

    // (2) 账本写入会话 B 的新记录（recordModelCalls 触发账本写纪元与会话修订号递增）
    const recB = collector.recordModelCalls([{
      callId: `${cidB}-ledger-new-1801`,
      cascadeId: cidB,
      stepIndex: 1800,
      model: 'gemini-4-neon',
      inputTokens: 4000,
      cacheReadTokens: 25000,
      outputTokens: 888,
      totalTokens: 29888,
      timestamp: fixB.baseMs + 1802 * 1000,
      date: '2026-12-20'
    }], { agDir });
    assert.equal(recB.ok, true);
    assert.equal(recB.changed, true);

    const sB1 = await collector.getSummary(cidB, opts);
    assert.equal(sB1.totalSteps, 1801, '账本写入第 1801 步记录后必须立即失效并反映新步数');
    assert.equal(sB1.sessionCalls.length, sB0.sessionCalls.length + 1);
    assert.ok(sB1.sessionCalls.some((c) => c.callId === `${cidB}-ledger-new-1801`), '最新账本记录必须立即出现在 sessionCalls');

    // (3) 会话 C 的底层 .pb 轨迹文件发生变化 -> 必须立即失效重算
    const invBeforePb = collector.getSessionSummaryHotCacheStats().invalidations;
    fs.writeFileSync(fixC.pbPath, Buffer.from(`PB-MOCK-${cidC}-UPDATED-BYTES-123456`, 'utf8'));
    const sC1 = await collector.getSummary(cidC, opts);
    assert.equal(sC1.cascadeId, cidC);
    assert.ok(collector.getSessionSummaryHotCacheStats().invalidations > invBeforePb, '.pb 文件变化必须触发指纹失配');

    // (4) 预算/配置变更与手动校准修订号变化 -> 必须立即失配并产出新预算占比
    const sCBudget = await collector.getSummary(cidC, { ...opts, budgetTokens: 100000 });
    assert.equal(sCBudget.latest.budget, 100000, 'budgetTokens 变化必须立即重算新预算');
    const invBeforeBump = collector.getSessionSummaryHotCacheStats().invalidations;
    collector.bumpSessionLiveRevision(cidC, { compactionCount: 2, reason: 'manual_calibration' });
    const sCCalibrated = await collector.getSummary(cidC, { ...opts, budgetTokens: 100000 });
    assert.ok(collector.getSessionSummaryHotCacheStats().invalidations > invBeforeBump, '内存实时修订号变化必须立即失效缓存');
    assert.equal(sCCalibrated.latest.compactionCount, 0, '若 transcript 自身 checkpointCount 为 0 仍以真实统计为准，不脏读旧快照');

    // (5) lite 模式与 full 模式严格隔离，不串缓存槽位
    const sCLite = await collector.getSummary(cidC, { ...opts, lite: true });
    assert.equal(sCLite.lite, true);
    assert.equal(sCLite.compositionBreakdown, null);
    assert.equal(sCLite.turns, undefined);
    const sCFullAgain = await collector.getSummary(cidC, opts);
    assert.equal(sCFullAgain.lite, false);
    assert.ok(sCFullAgain.compositionBreakdown !== null, 'lite 模式缓存不得污染 full 模式');

    // (6) 独立 MeterCollector 实例真 LRU 容量淘汰验证（容量设为 2）
    const mc = new collector.MeterCollector({ ...opts, isolated: true, summaryCacheCapacity: 2 });
    await mc.getSummary(cidA); // 缓存: [A]
    await mc.getSummary(cidB); // 缓存: [A, B]
    await mc.getSummary(cidA); // A 命中并晋升 LRU 尾部 -> 缓存: [B, A]
    assert.equal(mc.getSummaryCacheStats().hits, 1);
    await mc.getSummary(cidC); // 超容淘汰最久未用的 B -> 缓存: [A, C]
    assert.equal(mc.getSummaryCacheStats().size, 2);
    const hitsBeforeACheck = mc.getSummaryCacheStats().hits;
    await mc.getSummary(cidA); // A 仍在热缓存中应直接命中
    assert.equal(mc.getSummaryCacheStats().hits, hitsBeforeACheck + 1, '真 LRU 应保留高频切回的 A 并淘汰最久未用的 B');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('compact-right-pane 隐藏态切会话零多余 DOM 重建、展开单帧精准呈现且同态等价去重', () => {
  const { doc, overviewPanel, counters } = createInstrumentedCompactDom();
  const prevMO = global.MutationObserver;
  global.MutationObserver = class MockMO {
    observe() {}
    disconnect() {}
  };

  const makeModels = (sid, latestStep, usedTokens, updatedAt) => {
    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      rpDetail: {
        sessionId: sid,
        usedTokens,
        usedSource: 'reported',
        limitTokens: 200000,
        modelKey: 'gemini-4-neon',
        recentTurns: []
      }
    });
    ctxModel.cascadeId = sid;
    ctxModel.latestStep = latestStep;
    ctxModel.totalTokens = usedTokens;
    ctxModel.updatedAt = updatedAt;

    const qModel = compactMod.buildCompactQuotaModel({
      lang: 'zh-CN',
      accountEmail: 'elvis@example.com',
      quotaView: {
        syncState: 'ok',
        fetchedAtMs: updatedAt,
        planTierName: 'PRO',
        activePool: {
          key: 'gemini',
          title: 'Gemini',
          buckets: [{ windowKey: '5h', remainingFraction: 0.8 }]
        }
      },
      cooldownRemainSec: 0,
      refreshing: false
    });
    return { ctxModel, qModel };
  };

  const ctrl = compactMod.createCompactRightPaneController({ document: doc });
  try {
    // 1) 初始可见态渲染会话 A
    const mA = makeModels('sess-A', 1800, 64000, 1796000100000);
    const rA = ctrl.render(mA.ctxModel, mA.qModel);
    assert.equal(rA.mounted, true);
    assert.equal(rA.rendered, true);
    assert.equal(ctrl.getState().domRebuildCount, 1);
    assert.equal(doc.querySelector('#ag-compact-right-pane-root').getAttribute('data-session-id'), 'sess-A');

    // 2) 可见态重复轮询等价签名（相同 cascadeId + latestStep + totalTokens + updatedAt）：零 DOM 重建与零布局读取
    const cCreateBeforeEq = counters.createElement;
    const cReplaceBeforeEq = counters.replaceChildren;
    const cRectBeforeEq = counters.getBoundingClientRect;
    const mASame = makeModels('sess-A', 1800, 64000, 1796000100000);
    const rSame = ctrl.render(mASame.ctxModel, mASame.qModel);
    assert.equal(rSame.rendered, false);
    assert.equal(rSame.skipped, true);
    assert.equal(ctrl.getState().equivSkipCount, 1);
    assert.equal(counters.createElement, cCreateBeforeEq, '同态等价轮询不得创建任何新 DOM 节点');
    assert.equal(counters.replaceChildren, cReplaceBeforeEq, '同态等价轮询不得触发 replaceChildren 重建');
    assert.equal(counters.getBoundingClientRect, cRectBeforeEq, '同态等价轮询不得触发 getBoundingClientRect 布局读取');

    // 3) 面板隐藏态（例如完整模式下收起/隐藏）连续切会话 B -> C：仅缓存 pendingData，零 DOM 重建与零布局读取
    ctrl.setVisible(false);
    const cCreateBeforeHidden = counters.createElement;
    const cReplaceBeforeHidden = counters.replaceChildren;
    const cRectBeforeHidden = counters.getBoundingClientRect;
    const rebuildBeforeHidden = ctrl.getState().domRebuildCount;

    const mB = makeModels('sess-B', 1800, 88000, 1796000200000);
    const mC = makeModels('sess-C', 1801, 112000, 1796000300000);
    const rHiddenB = ctrl.render(mB.ctxModel, mB.qModel);
    const rHiddenC = ctrl.render(mC.ctxModel, mC.qModel);

    assert.equal(rHiddenB.rendered, false);
    assert.equal(rHiddenB.deferred, true);
    assert.equal(rHiddenC.rendered, false);
    assert.equal(rHiddenC.deferred, true);
    assert.equal(ctrl.getState().hasPendingData, true);
    assert.equal(ctrl.getState().hiddenSkipCount, 2);
    assert.equal(ctrl.getState().domRebuildCount, rebuildBeforeHidden, '隐藏态切换会话必须零 DOM 重建');
    assert.equal(counters.createElement, cCreateBeforeHidden, '隐藏态切换会话不得创建 DOM 节点');
    assert.equal(counters.replaceChildren, cReplaceBeforeHidden, '隐藏态切换会话不得触发 replaceChildren');
    assert.equal(counters.getBoundingClientRect, cRectBeforeHidden, '隐藏态切换会话不得触发任何布局读取');

    // 4) 展开恢复可见：单帧一次性消费 pendingData 并精准呈现最新会话 C
    const rResume = ctrl.setVisible(true);
    assert.equal(rResume.visible, true);
    assert.equal(rResume.rendered, true);
    assert.equal(ctrl.getState().hasPendingData, false);
    assert.equal(ctrl.getState().domRebuildCount, rebuildBeforeHidden + 1, '恢复可见后应仅单帧渲染一次最新会话 C');
    const rootAfter = doc.querySelector('#ag-compact-right-pane-root');
    assert.equal(rootAfter.getAttribute('data-session-id'), 'sess-C');
    assert.match(rootAfter.querySelector('[data-testid="ag-compact-used-pct"]').textContent, /56/);

    // 5) 宿主容器 hidden=true（例如原生概览折叠隐藏）同样零 DOM 重建，取消 hidden 后 resumeVisible 立即呈现
    overviewPanel.hidden = true;
    const rebuildBeforeOvHide = ctrl.getState().domRebuildCount;
    const cCreateBeforeOvHide = counters.createElement;
    const mD = makeModels('sess-D', 1802, 140000, 1796000400000);
    const rOvHide = ctrl.render(mD.ctxModel, mD.qModel);
    assert.equal(rOvHide.rendered, false);
    assert.equal(rOvHide.deferred, true);
    assert.equal(ctrl.getState().domRebuildCount, rebuildBeforeOvHide);
    assert.equal(counters.createElement, cCreateBeforeOvHide);

    overviewPanel.hidden = false;
    const rOvResume = ctrl.resumeVisible();
    assert.equal(rOvResume.rendered, true);
    assert.equal(ctrl.getState().domRebuildCount, rebuildBeforeOvHide + 1);
    assert.equal(doc.querySelector('#ag-compact-right-pane-root').getAttribute('data-session-id'), 'sess-D');
  } finally {
    ctrl.dispose();
    global.MutationObserver = prevMO;
  }
});

test('full-session-panel 隐藏态切会话零多余 DOM 重建、展开单帧精准呈现且同态等价去重', () => {
  const { ctrl, hostEl, panelEl, counters } = createInstrumentedFspSandbox();
  try {
    // 1) 精简模式下（完整面板隐藏未打开）：连续切会话 A -> B -> C，零 ledger 重建、零 DOM 写入、零布局读取
    hostEl.setAttribute('data-display-mode', 'compact');
    panelEl.hidden = true;

    const inputA = makeFspSessionInput('fsp-sess-A', 1800, 50000, 1796000100000);
    const inputB = makeFspSessionInput('fsp-sess-B', 1800, 76000, 1796000200000);
    const inputC = makeFspSessionInput('fsp-sess-C', 1801, 108000, 1796000300000);

    ctrl.updateData(inputA);
    ctrl.updateData(inputB);
    ctrl.updateData(inputC);

    const stHidden = ctrl.getState();
    assert.equal(stHidden.pendingDataDirty, true, '隐藏态更新后必须打脏标记 pendingDataDirty');
    assert.equal(stHidden.hasPendingData, true);
    assert.equal(stHidden.hiddenSkipCount, 3, '隐藏态连续 3 次会话切换必须全部跳过重算与渲染');
    assert.equal(stHidden.ledgerBuildCount, 0, '隐藏态不得执行昂贵的 buildFullSessionLedger');
    assert.equal(stHidden.domRenderCount, 0, '隐藏态不得执行 DOM 渲染');
    assert.equal(stHidden.layoutSeq, 0, '隐藏态不得执行 layout 排布');
    assert.equal(counters.innerHtmlWrites, 0, '隐藏态不得有任何 innerHTML 重建');
    assert.equal(counters.layoutReads, 0, '隐藏态不得有任何布局属性读取');

    // 2) 切换到完整模式展开面板：单帧立即冲刷 pendingData，直接呈现出最新会话 C
    hostEl.setAttribute('data-display-mode', 'full');
    panelEl.hidden = false;
    const resumed = ctrl.resumeVisible();
    assert.equal(resumed, true, '展开后 resumeVisible 必须立即消费挂起数据');

    const stVisible = ctrl.getState();
    assert.equal(stVisible.pendingDataDirty, false);
    assert.equal(stVisible.hasPendingData, false);
    assert.equal(stVisible.ledgerBuildCount, 1, '展开后仅执行 1 次最新会话 C 的账本构建');
    assert.equal(stVisible.domRenderCount, 1, '展开后仅执行 1 次最新会话 C 的单帧渲染');
    assert.equal(stVisible.totals.reqCount, 2, '展开后最新会话 C 的请求数据必须完整呈现');
    assert.equal(stVisible.totals.totalTokens, 216000, '展开后最新会话 C 的总 token 必须准确对应会话 C（而非被跳过丢弃的 A/B）');

    // 3) 可见态重复轮询相同等价签名（相同 cascadeId + latestStep + totalTokens + updatedAt）：跳过全量重算与 DOM 重建
    const htmlWritesBeforeEq = counters.innerHtmlWrites;
    const layoutSeqBeforeEq = stVisible.layoutSeq;
    const ledgerBuildsBeforeEq = stVisible.ledgerBuildCount;
    const domRenderBeforeEq = stVisible.domRenderCount;

    const inputCClone = makeFspSessionInput('fsp-sess-C', 1801, 108000, 1796000300000);
    ctrl.updateData(inputCClone);
    ctrl.updateData(makeFspSessionInput('fsp-sess-C', 1801, 108000, 1796000300000));

    const stAfterEq = ctrl.getState();
    assert.equal(stAfterEq.equivSkipCount, 2, '两次等价轮询必须全部走等价签名短路');
    assert.equal(stAfterEq.ledgerBuildCount, ledgerBuildsBeforeEq, '等价轮询不得重算 ledger');
    assert.equal(stAfterEq.domRenderCount, domRenderBeforeEq, '等价轮询不得触发 DOM 重建');
    assert.equal(stAfterEq.layoutSeq, layoutSeqBeforeEq, '等价轮询不得触发 layout 重排');
    assert.equal(counters.innerHtmlWrites, htmlWritesBeforeEq, '等价轮询不得触发任何 innerHTML 写入');

    // 4) 控制器显式 setVisible(false) 后更新会话 D，再 setVisible(true) 立即刷新到会话 D
    ctrl.setVisible(false);
    const ledgerBeforeHide2 = stAfterEq.ledgerBuildCount;
    const htmlBeforeHide2 = counters.innerHtmlWrites;
    ctrl.updateData(makeFspSessionInput('fsp-sess-D', 1805, 132000, 1796000500000));
    assert.equal(ctrl.getState().ledgerBuildCount, ledgerBeforeHide2);
    assert.equal(counters.innerHtmlWrites, htmlBeforeHide2);
    assert.equal(ctrl.getState().pendingDataDirty, true);

    assert.equal(ctrl.setVisible(true), true);
    assert.equal(ctrl.getState().pendingDataDirty, false);
    assert.equal(ctrl.getState().ledgerBuildCount, ledgerBeforeHide2 + 1);
  } finally {
    ctrl.dispose();
  }
});
