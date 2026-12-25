'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const swarmBridge = require('../lib/swarm-native-bridge');
const auxQuickSwitch = require('../src/renderer/aux-quick-switch');
const hostSettingsNavAlign = require('../src/renderer/host-settings-nav-align');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createInteractiveDom() {
  const docListeners = new Map();

  function parseSelector(sel) {
    const raw = String(sel || '').trim();
    if (!raw) return () => false;
    if (raw.includes(',')) {
      const parts = raw.split(',').map((s) => parseSelector(s));
      return (node) => parts.some((fn) => fn(node));
    }
    if (raw.includes(' ')) {
      const tokens = raw.split(/\s+/).filter(Boolean);
      const lastFn = parseSelector(tokens[tokens.length - 1]);
      const ancFns = tokens.slice(0, -1).map((t) => parseSelector(t));
      return (node) => {
        if (!lastFn(node)) return false;
        let cur = node.parentNode;
        for (let i = ancFns.length - 1; i >= 0; i -= 1) {
          let matched = false;
          while (cur) {
            if (ancFns[i](cur)) {
              matched = true;
              cur = cur.parentNode;
              break;
            }
            cur = cur.parentNode;
          }
          if (!matched) return false;
        }
        return true;
      };
    }

    let rest = raw;
    let tagName = '';
    const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9_-]*/);
    if (tagMatch) {
      tagName = tagMatch[0].toUpperCase();
      rest = rest.slice(tagMatch[0].length);
    }
    let idReq = '';
    const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      idReq = idMatch[1];
      rest = rest.replace(idMatch[0], '');
    }
    const classes = [];
    rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, (_, cls) => {
      classes.push(cls);
      return '';
    });
    const attrs = [];
    rest = rest.replace(/\[([^\]]+)\]/g, (_, inner) => {
      const m = inner.match(/^([^=^~|*$]+)(?:(\^=|=)["']?([^"']*)["']?)?$/);
      if (m) {
        attrs.push({ name: m[1].trim(), op: m[2] || '', val: m[3] !== undefined ? m[3] : null });
      }
      return '';
    });

    return (node) => {
      if (!node || node.nodeType !== 1) return false;
      if (tagName && node.tagName !== tagName) return false;
      if (idReq && node.id !== idReq) return false;
      for (const c of classes) {
        if (!node.classList.contains(c)) return false;
      }
      for (const a of attrs) {
        const cur = node.getAttribute(a.name);
        if (a.op === '=') {
          if (cur !== a.val) return false;
        } else if (a.op === '^=') {
          if (cur == null || !String(cur).startsWith(a.val)) return false;
        } else if (cur === null) {
          return false;
        }
      }
      return true;
    };
  }

  class NodeEl {
    constructor(tagName, ownerDocument, ns = null) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.namespaceURI = ns;
      this.nodeType = 1;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.style = {};
      this.listeners = new Map();
      this.hidden = false;
      this.value = '';
      this.title = '';
      this.placeholder = '';
      this.type = '';
      this.scrollTop = 0;
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this._textContent = '';
      this.className = '';
      this.classList = {
        add: (...cls) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) if (c) set.add(c);
          this.className = Array.from(set).join(' ');
        },
        remove: (...cls) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) set.delete(c);
          this.className = Array.from(set).join(' ');
        },
        toggle: (c, force) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          const has = set.has(c);
          const next = force !== undefined ? Boolean(force) : !has;
          if (next) set.add(c);
          else set.delete(c);
          this.className = Array.from(set).join(' ');
          return next;
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
    }

    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) {
          return true;
        }
        cur = cur.parentNode;
      }
      return false;
    }

    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.children.length ? this.parentNode.children[idx + 1] : null;
    }

    get previousElementSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx > 0 ? this.parentNode.children[idx - 1] : null;
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }

    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children = [];
    }

    get id() {
      return this.attributes.get('id') || '';
    }

    set id(v) {
      this.attributes.set('id', String(v || ''));
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'class') this.className = val;
    }

    getAttribute(k) {
      const key = String(k);
      if (key === 'class') return this.className;
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    removeAttribute(k) {
      const key = String(k);
      this.attributes.delete(key);
      if (key === 'class') this.className = '';
    }

    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        const items = child.children.slice();
        child.children = [];
        for (const it of items) this.appendChild(it);
        return child;
      }
      if (child.parentNode && child.parentNode !== this) {
        child.remove();
      }
      child.parentNode = this;
      if (!this.children.includes(child)) {
        this.children.push(child);
      }
      return child;
    }

    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.remove();
      const idx = this.children.indexOf(refNode);
      newNode.parentNode = this;
      if (idx === -1) this.children.push(newNode);
      else this.children.splice(idx, 0, newNode);
      return newNode;
    }

    after(node) {
      if (!this.parentNode || !node) return;
      if (node.parentNode) node.remove();
      const idx = this.parentNode.children.indexOf(this);
      node.parentNode = this.parentNode;
      this.parentNode.children.splice(idx + 1, 0, node);
    }

    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      if (this.ownerDocument.activeElement && this.contains(this.ownerDocument.activeElement)) {
        this.ownerDocument.activeElement = null;
      }
      this.parentNode = null;
    }

    replaceChildren(...nodes) {
      for (const ch of this.children) {
        if (this.ownerDocument.activeElement && ch.contains(this.ownerDocument.activeElement)) {
          this.ownerDocument.activeElement = null;
        }
        ch.parentNode = null;
      }
      this.children = [];
      this._textContent = '';
      for (const n of nodes) this.appendChild(n);
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    matches(sel) {
      return parseSelector(sel)(this);
    }

    closest(sel) {
      const fn = parseSelector(sel);
      let cur = this;
      while (cur) {
        if (fn(cur)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    querySelectorAll(sel) {
      const fn = parseSelector(sel);
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (fn(ch)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }

    addEventListener(type, fn, capture = false) {
      const key = String(type);
      if (!this.listeners.has(key)) this.listeners.set(key, []);
      this.listeners.get(key).push({ fn, capture: Boolean(capture) });
    }

    removeEventListener(type, fn, capture = false) {
      const list = this.listeners.get(String(type));
      if (!list) return;
      this.listeners.set(
        String(type),
        list.filter((entry) => !(entry.fn === fn && entry.capture === Boolean(capture)))
      );
    }

    dispatchEvent(ev) {
      const eventObj = {
        type: ev.type,
        target: this,
        currentTarget: this,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...ev
      };
      const pathNodes = [];
      let cur = this;
      while (cur) {
        pathNodes.push(cur);
        cur = cur.parentNode;
      }
      for (let i = pathNodes.length - 1; i >= 0; i -= 1) {
        if (eventObj.propagationStopped) break;
        const node = pathNodes[i];
        eventObj.currentTarget = node;
        const list = (node.listeners.get(eventObj.type) || []).filter((e) => e.capture);
        for (const e of list) {
          if (eventObj.propagationStopped) break;
          e.fn(eventObj);
        }
      }
      for (let i = 0; i < pathNodes.length; i += 1) {
        if (eventObj.propagationStopped) break;
        const node = pathNodes[i];
        eventObj.currentTarget = node;
        const list = (node.listeners.get(eventObj.type) || []).filter((e) => !e.capture);
        for (const e of list) {
          if (eventObj.propagationStopped) break;
          e.fn(eventObj);
        }
      }
      return !eventObj.defaultPrevented;
    }

    click() {
      this.dispatchEvent({ type: 'click' });
    }

    focus() {
      const prev = this.ownerDocument.activeElement;
      if (prev && prev !== this) {
        this.ownerDocument.activeElement = this;
        prev.dispatchEvent({ type: 'blur' });
      } else {
        this.ownerDocument.activeElement = this;
      }
    }

    blur() {
      if (this.ownerDocument.activeElement === this) {
        this.ownerDocument.activeElement = null;
      }
      this.dispatchEvent({ type: 'blur' });
    }

    setSelectionRange(start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    }

    getRootNode() {
      return this.ownerDocument;
    }
  }

  const doc = {
    visibilityState: 'visible',
    hidden: false,
    activeElement: null,
    createElement(tag) {
      return new NodeEl(tag, doc);
    },
    createElementNS(ns, tag) {
      return new NodeEl(tag, doc, ns);
    },
    createDocumentFragment() {
      const f = new NodeEl('#fragment', doc);
      f.nodeType = 11;
      return f;
    },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      docListeners.set(type, list.filter((f) => f !== fn));
    }
  };
  doc.documentElement = new NodeEl('html', doc);
  doc.head = new NodeEl('head', doc);
  doc.body = new NodeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  const win = {
    document: doc,
    localStorage: { getItem: () => null, setItem: () => { } },
    setTimeout,
    clearTimeout
  };
  doc.defaultView = win;
  return { doc, win };
}

function loadCollabHubSandbox(doc, win) {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'agent-collab-hub.js'), 'utf8');
  const elMap = new Map();
  const sandbox = {
    window: win,
    document: doc,
    globalThis: win,
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Boolean,
    currentPanelLanguage: 'zh-CN',
    state: { collabSelectedAgent: null, collabSelectedReceiptId: null },
    el: (id) => elMap.get(id) || doc.getElementById(id),
    t: (k) => k,
    short: (n) => `${n}`
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'agent-collab-hub.js' });
  return { sandbox, elMap };
}

function makeCollabPayload(overrides = {}) {
  return {
    sessionTitle: 'Squad Alpha',
    latest: { actual: 40000, budget: 200000, modelLabel: 'Gemini' },
    agentCollabHub: {
      mainAgent: {
        title: 'Coordinator',
        status: 'running',
        modelLabel: 'Gemini',
        totalTokens: 25000,
        inputTokens: 10000,
        cacheWriteTokens: overrides.mainCacheWrite ?? 4000,
        cacheReadTokens: 8000,
        outputTokens: 3000,
        turnCount: 3,
        callCount: 5
      },
      subagents: [
        {
          id: 'sub-1',
          childCid: 'cid-worker-1',
          role: 'researcher',
          title: 'Researcher',
          status: 'completed',
          modelLabel: 'Flash',
          totalTokens: 12000,
          inputTokens: 3000,
          cacheWriteTokens: overrides.subCacheWrite ?? 2500,
          cacheReadTokens: 4500,
          outputTokens: 2000,
          turnCount: 2,
          callCount: 3
        }
      ],
      delegatedTasks: [
        { id: 't1', role: 'researcher', type: 'research', status: 'in_progress', summary: 'Inspect cache metrics' }
      ],
      collaborationTimeline: overrides.crossEvents || [
        { stepIndex: 1, kind: 'delegate', role: 'researcher', agentId: 'sub-1', detail: '分析中文分词索引', totalTokens: 1200 },
        { stepIndex: 2, kind: 'report', role: 'researcher', agentId: 'sub-1', detail: 'Verify cache write ratio', totalTokens: 800 }
      ],
      interactionReceipts: overrides.receipts || [
        { id: 'r1', stepIndex: 1, kind: 'delegate', fromAgent: 'main', toAgent: 'researcher', summary: '派发检索任务', detail: '检索缓存写入指标' },
        { id: 'r2', stepIndex: 2, kind: 'report', fromAgent: 'researcher', toAgent: 'main', summary: 'Status report', detail: 'All metrics green' }
      ]
    }
  };
}

test('R19-09: agent-collab-hub preserves active search input during IME composition across background polls and resets composing on blur/unmount', () => {
  const { doc, win } = createInteractiveDom();
  const { sandbox } = loadCollabHubSandbox(doc, win);
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const ctrl = sandbox.renderAgentCollabInto(host, makeCollabPayload(), { lang: 'zh-CN', active: true });
  const boardTab = host.querySelector('[data-om-collab-subtab="board"]');
  assert.ok(boardTab);
  boardTab.click();

  const crossInputBefore = host.querySelector('[data-om-collab-search="cross"]');
  assert.ok(crossInputBefore);
  crossInputBefore.focus();
  crossInputBefore.dispatchEvent({ type: 'compositionstart' });
  crossInputBefore.value = 'zhongwen';
  crossInputBefore.dispatchEvent({ type: 'input', isComposing: true, inputType: 'insertCompositionText' });
  assert.equal(ctrl.getState().crossComposing, true);

  const polledPayload = makeCollabPayload({
    crossEvents: [
      { stepIndex: 1, kind: 'delegate', role: 'researcher', agentId: 'sub-1', detail: '分析中文分词索引', totalTokens: 1200 },
      { stepIndex: 2, kind: 'report', role: 'researcher', agentId: 'sub-1', detail: 'Verify cache write ratio', totalTokens: 800 },
      { stepIndex: 3, kind: 'report', role: 'researcher', agentId: 'sub-1', detail: '中文实时增量推送', totalTokens: 900 }
    ]
  });
  ctrl.update(polledPayload);

  const crossInputAfterPoll = host.querySelector('[data-om-collab-search="cross"]');
  assert.strictEqual(crossInputAfterPoll, crossInputBefore);
  assert.equal(ctrl.getState().crossComposing, true);
  assert.equal(crossInputAfterPoll.value, 'zhongwen');
  const crossBodyText = host.querySelector('[data-om-collab-cross-body="true"]').textContent;
  assert.ok(crossBodyText.includes('中文实时增量推送'));

  const escImeEv = { type: 'keydown', key: 'Escape', keyCode: 229, isComposing: false };
  crossInputAfterPoll.dispatchEvent(escImeEv);
  assert.equal(crossInputAfterPoll.value, 'zhongwen');

  crossInputAfterPoll.value = '增量推送';
  crossInputAfterPoll.dispatchEvent({ type: 'compositionend' });
  assert.equal(ctrl.getState().crossComposing, false);
  assert.equal(ctrl.getState().crossQuery, '增量推送');
  assert.strictEqual(host.querySelector('[data-om-collab-search="cross"]'), crossInputBefore);
  const filteredRows = host.querySelectorAll('[data-om-collab-cross-body="true"] .om-collab-row');
  assert.equal(filteredRows.length, 1);
  assert.ok(filteredRows[0].textContent.includes('中文实时增量推送'));

  const escNormalEv = { type: 'keydown', key: 'Escape', keyCode: 27, isComposing: false };
  crossInputAfterPoll.dispatchEvent(escNormalEv);
  assert.equal(ctrl.getState().crossQuery, '');
  assert.equal(crossInputAfterPoll.value, '');
  assert.strictEqual(host.querySelector('[data-om-collab-search="cross"]'), crossInputBefore);

  const eventInputBefore = host.querySelector('[data-om-collab-search="event"]');
  assert.ok(eventInputBefore);
  eventInputBefore.focus();
  eventInputBefore.dispatchEvent({ type: 'compositionstart' });
  eventInputBefore.value = 'paifa';
  assert.equal(ctrl.getState().eventComposing, true);

  ctrl.update(makeCollabPayload({
    receipts: [
      { id: 'r1', stepIndex: 1, kind: 'delegate', fromAgent: 'main', toAgent: 'researcher', summary: '派发检索任务', detail: '检索缓存写入指标' },
      { id: 'r3', stepIndex: 3, kind: 'message', fromAgent: 'main', toAgent: 'researcher', summary: '派发增量校验', detail: '确认事件列表更新' }
    ]
  }));
  assert.strictEqual(host.querySelector('[data-om-collab-search="event"]'), eventInputBefore);
  assert.equal(ctrl.getState().eventComposing, true);
  assert.ok(host.querySelector('[data-om-collab-event-body="true"]').textContent.includes('派发增量校验'));

  eventInputBefore.value = '增量校验';
  eventInputBefore.blur();
  assert.equal(ctrl.getState().eventComposing, false);
  assert.equal(ctrl.getState().eventQuery, '增量校验');
  const filteredEventRows = host.querySelectorAll('[data-om-collab-event-row]');
  assert.equal(filteredEventRows.length, 1);

  const eventInputForCleanup = host.querySelector('[data-om-collab-search="event"]');
  eventInputForCleanup.focus();
  eventInputForCleanup.dispatchEvent({ type: 'compositionstart' });
  assert.equal(ctrl.getState().eventComposing, true);
  ctrl.cleanup();
  assert.equal(ctrl.getState().crossComposing, false);
  assert.equal(ctrl.getState().eventComposing, false);
});

test('R19-09: agent-collab-hub includes cacheWriteTokens in normalization, signature and all three mini token bars', () => {
  const { doc, win } = createInteractiveDom();
  const { sandbox, elMap } = loadCollabHubSandbox(doc, win);
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const basePayload = makeCollabPayload({ mainCacheWrite: 4000, subCacheWrite: 2500 });
  const ctrl = sandbox.renderAgentCollabInto(host, basePayload, { lang: 'zh-CN', active: true });
  host.querySelector('[data-om-collab-subtab="members"]').click();
  host.querySelector('[data-om-collab-node="main"]').click();

  const nodeCardBar = host.querySelector('[data-om-collab-node="main"] .om-collab-mini-bar');
  const nodeCwSeg = nodeCardBar?.querySelector('[data-om-collab-bar-seg="cache-write"]');
  assert.ok(nodeCwSeg);
  assert.equal(nodeCwSeg.style.background, 'var(--ag-viz-cache-write-mid, #C9973F)');

  const inspBar = host.querySelector('[data-om-collab-insp-bar="true"]');
  const inspCwSeg = inspBar?.querySelector('[data-om-collab-bar-seg="cache-write"]');
  assert.ok(inspCwSeg);
  assert.equal(inspCwSeg.style.background, 'var(--ag-viz-cache-write-mid, #C9973F)');

  const renderCountBefore = ctrl.getState().renderCount;
  ctrl.update(makeCollabPayload({ mainCacheWrite: 4000, subCacheWrite: 2500 }));
  assert.equal(ctrl.getState().renderCount, renderCountBefore);

  ctrl.update(makeCollabPayload({ mainCacheWrite: 15000, subCacheWrite: 2500 }));
  assert.equal(ctrl.getState().renderCount, renderCountBefore + 1);

  for (const id of [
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
    const node = doc.createElement('div');
    node.id = id;
    doc.body.appendChild(node);
    elMap.set(id, node);
  }
  sandbox.renderAgentCollabHubWidget(basePayload);
  const widgetCwSegs = elMap.get('ctx-collab-topology-list').querySelectorAll('[data-om-collab-bar-seg="cache-write"]');
  assert.equal(widgetCwSegs.length, 2);

  const legacyBar = sandbox.buildCollabMiniBar(100, 200, 50);
  assert.equal(legacyBar.querySelector('[data-om-collab-bar-seg="cache-write"]'), null);
  const fullBar = sandbox.buildCollabMiniBar(100, 200, 50, 150);
  assert.ok(fullBar.querySelector('[data-om-collab-bar-seg="cache-write"]'));

  ctrl.cleanup();
});

test('R19-09: swarm-native-bridge counts >32MB board.jsonl via chunked scan and handles tail lower-bound + IPv6/HTTPS loopback URLs', async (t) => {
  const tmp = makeTmpDir('rsi-w19-pro5-swarm-');
  t.after(() => {
    swarmBridge.clearSwarmDiskCacheForTest();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const convId = 'conv-w19-large-board';
  const swarmDir = path.join(tmp, 'brain', convId, '.system_generated', 'swarm');
  fs.mkdirSync(swarmDir, { recursive: true });
  fs.writeFileSync(path.join(swarmDir, 'swarm.json'), JSON.stringify({ title: 'Huge Board Squad' }), 'utf8');
  fs.writeFileSync(path.join(swarmDir, 'members.json'), JSON.stringify({
    members: [{ name: 'worker-1', conversation_id: 'conv-w19-worker-1', status: 'active' }]
  }), 'utf8');

  const boardFile = path.join(swarmDir, 'board.jsonl');
  const payloadPad = 'x'.repeat(3900);
  const singleLine = Buffer.from(`${JSON.stringify({ sender: 'worker-1', text: payloadPad })}\n`, 'utf8');
  const repeatLinesPerChunk = 128;
  const chunkBuf = Buffer.concat(Array.from({ length: repeatLinesPerChunk }, () => singleLine));
  const targetSize = 33 * 1024 * 1024;
  let totalBytes = 0;
  let expectedLines = 0;
  const fd = fs.openSync(boardFile, 'w');
  try {
    while (totalBytes < targetSize) {
      fs.writeSync(fd, chunkBuf);
      totalBytes += chunkBuf.length;
      expectedLines += repeatLinesPerChunk;
    }
  } finally {
    fs.closeSync(fd);
  }
  assert.ok(fs.statSync(boardFile).size > 32 * 1024 * 1024);

  const exactCount = swarmBridge.countJsonlLines(boardFile);
  assert.equal(exactCount, expectedLines);

  swarmBridge.clearSwarmDiskCacheForTest();
  const diskState = swarmBridge.inspectConversationSwarmDiskState({
    conversationId: convId,
    appDataDir: tmp,
    force: true
  });
  assert.equal(diskState.hasSwarm, true);
  assert.equal(diskState.boardSummary.messageCount, expectedLines);

  const lowerBoundCount = swarmBridge.countJsonlLines(boardFile, {
    exactMaxBytes: 1024 * 1024,
    tailMaxBytes: 512 * 1024,
    chunkBytes: 16 * 1024
  });
  assert.ok(lowerBoundCount > 0);
  assert.ok(lowerBoundCount <= expectedLines);

  assert.equal(swarmBridge.normalizeLoopbackSidecarBaseUrl('http://[::1]:43210/board'), 'http://[::1]:43210/');
  assert.equal(swarmBridge.normalizeLoopbackSidecarBaseUrl('https://[::1]:43210/board?token=abc'), 'https://[::1]:43210/');
  assert.equal(swarmBridge.normalizeLoopbackSidecarBaseUrl('https://127.0.0.1:43210/app'), 'https://127.0.0.1:43210/');
  assert.equal(swarmBridge.normalizeLoopbackSidecarBaseUrl('https://localhost:43210'), 'https://localhost:43210/');
  assert.equal(swarmBridge.normalizeLoopbackSidecarBaseUrl('https://example.com:43210'), null);
  assert.equal(swarmBridge.normalizeLoopbackSidecarBaseUrl('http://[::2]:43210'), null);
  assert.equal(swarmBridge.normalizeLoopbackSidecarBaseUrl('ftp://127.0.0.1:43210'), null);

  const registered = new Map();
  const sidecarRes = await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
    senderUrl: 'https://[::1]:55123/index.html',
    lsCsrfToken: 'tok-w19',
    customSchemeModule: { extensionAuthorities: registered },
    fetchFn: async () => ({
      json: async () => ({
        sidecars: [
          {
            sidecarId: 'swarm/swarm_board',
            webPort: 44111,
            baseUrl: 'https://[::1]:44111/board?auth=secret&theme=dark'
          }
        ]
      })
    })
  });
  assert.equal(sidecarRes.sidecarFound, true);
  assert.equal(sidecarRes.baseUrl, 'https://[::1]:44111/?auth=secret');
  assert.equal(sidecarRes.pluginUrl, 'plugin://swarm--swarm_board-44111/?auth=secret');
  assert.equal(registered.get('swarm--swarm_board-44111'), 'https://[::1]:44111/');
});

test('R19-10: aux-quick-switch keeps panel active on Classic + dropdown trigger, scopes occlusion restore to current split pane, and syncs + menu labels on lang switch', () => {
  const { doc, win } = createInteractiveDom();

  const splitRoot = doc.createElement('div');
  splitRoot.setAttribute('data-testid', 'aux-pane-split');

  const paneA = doc.createElement('div');
  paneA.setAttribute('data-side-panel-focus-scope', 'true');
  const stripA = doc.createElement('div');
  stripA.setAttribute('data-side-panel-strip', 'true');
  stripA.setAttribute('data-active-tab-id', 'browser-a');
  const browserTabA = doc.createElement('button');
  browserTabA.setAttribute('data-tab-id', 'browser-a');
  browserTabA.textContent = 'Browser';
  const plusTriggerA = doc.createElement('button');
  plusTriggerA.setAttribute('data-testid', 'aux-panel-plus-dropdown-trigger');
  plusTriggerA.textContent = '+';
  stripA.appendChild(browserTabA);
  stripA.appendChild(plusTriggerA);
  const bodyA = doc.createElement('div');
  bodyA.setAttribute('data-side-panel-body', 'true');
  const nativeViewA = doc.createElement('div');
  nativeViewA.setAttribute('data-testid', 'browser-pane-a');
  bodyA.appendChild(nativeViewA);
  paneA.appendChild(stripA);
  paneA.appendChild(bodyA);

  const paneB = doc.createElement('div');
  paneB.setAttribute('data-side-panel-focus-scope', 'true');
  const bodyB = doc.createElement('div');
  bodyB.setAttribute('data-side-panel-body', 'true');
  const siblingOccludedNode = doc.createElement('div');
  siblingOccludedNode.setAttribute('data-testid', 'sibling-pane-b');
  siblingOccludedNode.setAttribute('data-ag-aux-native-occluded', 'true');
  bodyB.appendChild(siblingOccludedNode);
  paneB.appendChild(bodyB);

  splitRoot.appendChild(paneA);
  splitRoot.appendChild(paneB);
  doc.body.appendChild(splitRoot);

  const pluginHostA = doc.createElement('div');
  pluginHostA.id = 'ag-context-meter';

  const events = [];
  const ctrl = auxQuickSwitch.createNativeAuxTabCoexistenceController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    initialActive: true,
    getPluginHost: () => pluginHostA,
    onActiveChange: (isActive, meta) => events.push({ isActive, reason: meta.reason })
  });

  ctrl.sync(paneA, pluginHostA);
  assert.equal(ctrl.getState().active, true);
  assert.equal(pluginHostA.hidden, false);
  assert.equal(nativeViewA.getAttribute('data-ag-aux-native-occluded'), 'true');
  assert.equal(siblingOccludedNode.getAttribute('data-ag-aux-native-occluded'), 'true');

  const classicDropdown = doc.createElement('div');
  classicDropdown.setAttribute('role', 'menu');
  const openFileItem = doc.createElement('button');
  openFileItem.setAttribute('role', 'menuitem');
  openFileItem.setAttribute('data-testid', 'side-panel-plus-open-file');
  openFileItem.textContent = 'Open File';
  classicDropdown.appendChild(openFileItem);
  doc.body.appendChild(classicDropdown);

  plusTriggerA.click();
  assert.equal(ctrl.getState().active, true);
  assert.equal(pluginHostA.hidden, false);
  assert.equal(events.filter((e) => e.isActive === false).length, 0);

  const mountedMenuItem = classicDropdown.querySelector('[data-testid="side-panel-plus-context-meter"]');
  assert.ok(mountedMenuItem);
  assert.equal(mountedMenuItem.title, auxQuickSwitch.getAuxQuickSwitchCopy('zh-CN').contextMeterTabTitle);

  ctrl.sync(paneA, pluginHostA, { lang: 'en' });
  assert.equal(mountedMenuItem.title, auxQuickSwitch.getAuxQuickSwitchCopy('en').contextMeterTabTitle);
  assert.equal(mountedMenuItem.getAttribute('aria-label'), auxQuickSwitch.getAuxQuickSwitchCopy('en').newTabLauncherTitle);

  ctrl.sync(paneA, pluginHostA, { lang: 'zh-TW' });
  assert.equal(mountedMenuItem.title, auxQuickSwitch.getAuxQuickSwitchCopy('zh-TW').contextMeterTabTitle);

  openFileItem.click();
  assert.equal(ctrl.getState().active, false);
  assert.equal(pluginHostA.hidden, true);
  assert.equal(events[events.length - 1].reason, 'plus-dropdown-host-item');
  assert.equal(nativeViewA.getAttribute('data-ag-aux-native-occluded'), null);
  assert.equal(siblingOccludedNode.getAttribute('data-ag-aux-native-occluded'), 'true');

  mountedMenuItem.click();
  assert.equal(ctrl.getState().active, true);
  assert.equal(nativeViewA.getAttribute('data-ag-aux-native-occluded'), 'true');

  ctrl.unmount();
  assert.equal(nativeViewA.getAttribute('data-ag-aux-native-occluded'), null);
  assert.equal(siblingOccludedNode.getAttribute('data-ag-aux-native-occluded'), 'true');
  ctrl.destroy();
});

test('R19-10: host-settings-nav-align includes usage-billing nav id and generates full aligned CSS rules', () => {
  assert.ok(hostSettingsNavAlign.HOST_SETTINGS_NAV_IDS.includes('ag-cm-host-settings-usage-billing-nav'));
  const css = hostSettingsNavAlign.buildAlignedHostSettingsNavCss();
  assert.ok(css.includes('#ag-cm-host-settings-usage-billing-nav'));
  assert.ok(css.includes('#ag-cm-host-settings-usage-billing-nav > .ag-hs-nav-icon'));
  assert.ok(css.includes('#ag-cm-host-settings-usage-billing-nav > .ag-hs-nav-label'));
  assert.ok(css.includes('#ag-cm-host-settings-usage-billing-nav[data-active="true"]'));
  assert.equal(hostSettingsNavAlign.hasForbiddenNavBoldOverride(css), false);
});
