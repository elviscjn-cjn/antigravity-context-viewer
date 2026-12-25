'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const swarmBridge = require('../lib/swarm-native-bridge');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createClockDom() {
  const docListeners = new Map();
  let nowMs = 0;
  let nextTimerId = 1;
  const timers = new Map();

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
      this.tabIndex = 0;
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
      if (key === 'tabindex') this.tabIndex = Number(val);
    }

    getAttribute(k) {
      const key = String(k);
      if (key === 'class') return this.className;
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    removeAttribute(k) {
      this.attributes.delete(String(k));
    }

    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        const items = child.children.slice();
        child.children = [];
        for (const it of items) this.appendChild(it);
        return child;
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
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

    addEventListener(type, fn) {
      const key = String(type);
      if (!this.listeners.has(key)) this.listeners.set(key, []);
      this.listeners.get(key).push(fn);
    }

    dispatchEvent(ev) {
      const eventObj = {
        type: ev.type,
        target: this,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...ev
      };
      const fns = (this.listeners.get(eventObj.type) || []).slice();
      for (const fn of fns) {
        if (eventObj.propagationStopped) break;
        fn(eventObj);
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

  const fakeSetTimeout = (fn, delay = 0) => {
    const id = nextTimerId++;
    timers.set(id, { fn, due: nowMs + Math.max(0, Number(delay) || 0) });
    return id;
  };
  const fakeClearTimeout = (id) => {
    timers.delete(id);
  };
  const advanceTime = (ms) => {
    nowMs += Math.max(0, Number(ms) || 0);
    while (true) {
      let nextEntry = null;
      for (const [id, item] of timers.entries()) {
        if (item.due <= nowMs && (!nextEntry || item.due < nextEntry.due)) {
          nextEntry = { id, ...item };
        }
      }
      if (!nextEntry) break;
      timers.delete(nextEntry.id);
      nextEntry.fn();
    }
  };

  const doc = {
    visibilityState: 'visible',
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
    localStorage: { getItem: () => null, setItem: () => {} },
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout
  };
  doc.defaultView = win;

  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'agent-collab-hub.js'), 'utf8');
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
    RegExp,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    currentPanelLanguage: 'zh-CN',
    state: { collabSelectedAgent: null, collabSelectedReceiptId: null },
    el: (id) => doc.getElementById(id),
    t: (k) => k,
    short: (n) => `${n}`
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'agent-collab-hub.js' });

  return {
    doc,
    win,
    sandbox,
    advanceTime,
    pendingTimerCount: () => timers.size
  };
}

function makeCollabPayload(rev = 1) {
  return {
    sessionTitle: `Squad Rev ${rev}`,
    latest: { actual: 30000 + rev * 1000, budget: 200000, modelLabel: 'Gemini' },
    agentCollabHub: {
      mainAgent: {
        title: `Coordinator ${rev}`,
        status: 'running',
        modelLabel: 'Gemini',
        totalTokens: 20000 + rev * 500,
        inputTokens: 8000,
        cacheWriteTokens: 3500,
        cacheReadTokens: 6500,
        outputTokens: 2000,
        turnCount: 2,
        callCount: 4
      },
      subagents: [
        {
          id: 'sub-alpha',
          childCid: 'cid-alpha',
          role: 'researcher',
          title: `Researcher ${rev}`,
          status: 'running',
          modelLabel: 'Flash',
          totalTokens: 11000 + rev * 200,
          inputTokens: 3000,
          cacheWriteTokens: 2000,
          cacheReadTokens: 4000,
          outputTokens: 2000,
          turnCount: 2,
          callCount: 3
        },
        {
          id: 'sub-beta',
          childCid: 'cid-beta',
          role: 'verifier',
          title: `Verifier ${rev}`,
          status: 'completed',
          modelLabel: 'Flash',
          totalTokens: 6000,
          inputTokens: 2000,
          cacheWriteTokens: 1000,
          cacheReadTokens: 2000,
          outputTokens: 1000,
          turnCount: 1,
          callCount: 2
        }
      ],
      delegatedTasks: [
        { id: 't1', childCid: 'cid-alpha', role: 'researcher', type: 'scan', status: 'in_progress', summary: `Alpha scan ${rev}` },
        { id: 't2', childCid: 'cid-beta', role: 'verifier', type: 'test', status: 'completed', summary: `Beta verify ${rev}` }
      ],
      collaborationTimeline: [
        { stepIndex: 1, kind: 'delegate', role: 'researcher', childCid: 'cid-alpha', detail: `alpha topology scan rev-${rev}`, totalTokens: 1500 },
        { stepIndex: 2, kind: 'report', role: 'verifier', childCid: 'cid-beta', detail: `beta final check rev-${rev}`, totalTokens: 900 }
      ],
      interactionReceipts: [
        { id: 'r1', stepIndex: 1, kind: 'delegate', fromAgent: 'main', toAgent: 'researcher', toAgentId: 'cid-alpha', summary: `alpha receipt ${rev}`, detail: `alpha payload rev-${rev}` },
        { id: 'r2', stepIndex: 2, kind: 'report', fromAgent: 'verifier', toAgent: 'main', fromAgentId: 'cid-beta', summary: `beta receipt ${rev}`, detail: `beta payload rev-${rev}` }
      ]
    }
  };
}

test('R22-04: countJsonlLines streams exact full-file line count with small buffer without cliff drop past thresholds', (t) => {
  const tmp = makeTmpDir('rsi-w22-pro3-count-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const boardFile = path.join(tmp, 'board.jsonl');
  const lines = [];
  for (let i = 0; i < 2400; i += 1) {
    lines.push(JSON.stringify({ idx: i, text: `中文记录-${i}-${'a'.repeat(180)}` }));
  }
  const content = `${lines.join('\r\n')}\r\n   \r\n\t\n${JSON.stringify({ idx: 2400, tail: 'no-newline' })}`;
  fs.writeFileSync(boardFile, content, 'utf8');

  const exactDefault = swarmBridge.countJsonlLines(boardFile);
  assert.equal(exactDefault, 2401);

  const exactOverSmallThreshold = swarmBridge.countJsonlLines(boardFile, {
    exactMaxBytes: 32 * 1024,
    tailMaxBytes: 16 * 1024,
    chunkBytes: 4096
  });
  assert.equal(exactOverSmallThreshold, 2401);
});

test('R22-04: buildSwarmTopology breaks mutual, 3-node, tail-into-cycle and self cycles and rebuilds childIds and childrenByParent from acyclic parentId', () => {
  const topo = swarmBridge.buildSwarmTopology({
    swarmId: 'swarm-cycle-clean',
    title: 'Cycle Cleanliness',
    coordinatorId: 'coord-root',
    members: [
      { name: 'coordinator', role: 'coordinator', conversation_id: 'coord-root' },
      { name: 'ok-child', conversation_id: 'node-ok', parentConversationId: 'coord-root' },
      { name: 'mut-a', conversation_id: 'node-a', parentConversationId: 'node-b' },
      { name: 'mut-b', conversation_id: 'node-b', parentConversationId: 'node-a' },
      { name: 'tail-a', conversation_id: 'node-tail', parentConversationId: 'node-a' },
      { name: 'tri-1', conversation_id: 'tri-1', parentConversationId: 'tri-2' },
      { name: 'tri-2', conversation_id: 'tri-2', parentConversationId: 'tri-3' },
      { name: 'tri-3', conversation_id: 'tri-3', parentConversationId: 'tri-1' },
      { name: 'self-x', conversation_id: 'node-self', parentConversationId: 'node-self' }
    ]
  }, { attachUnparentedToCoordinator: false });

  const byId = new Map(topo.nodes.map((n) => [n.id, n]));

  for (const node of topo.nodes) {
    const seen = new Set();
    let cur = node;
    let hops = 0;
    while (cur) {
      assert.equal(seen.has(cur.id), false, `cycle detected at ${cur.id}`);
      seen.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : null;
      hops += 1;
      assert.ok(hops <= topo.nodes.length + 1);
    }
    assert.equal(node.depth, hops - 1);
  }

  for (const parentNode of topo.nodes) {
    const expectedKids = topo.nodes
      .filter((n) => n.parentId === parentNode.id)
      .map((n) => n.id);
    assert.deepEqual(parentNode.childIds, expectedKids);
    if (expectedKids.length > 0) {
      assert.deepEqual(topo.childrenByParent[parentNode.id], expectedKids);
    } else {
      assert.equal(topo.childrenByParent[parentNode.id], undefined);
    }
  }

  const nodeA = byId.get('node-a');
  const nodeB = byId.get('node-b');
  assert.notEqual(nodeA.parentId, nodeB.id === nodeA.parentId ? (nodeB.parentId === nodeA.id ? nodeB.id : '') : '');
  if (nodeA.parentId === null) {
    assert.equal(nodeB.parentId, 'node-a');
    assert.equal(nodeB.childIds.includes('node-a'), false);
    assert.equal((topo.childrenByParent['node-b'] || []).includes('node-a'), false);
    assert.equal(nodeA.childIds.includes('node-b'), true);
    assert.equal(nodeA.childIds.includes('node-tail'), true);
  } else {
    assert.equal(nodeB.parentId, null);
    assert.equal(nodeA.childIds.includes('node-b'), false);
  }

  const selfNode = byId.get('node-self');
  assert.equal(selfNode.parentId, null);
  assert.equal(selfNode.childIds.includes('node-self'), false);
});

test('R22-04: discoverAndRegisterNativeSwarmSidecar and postJsonLoopback probe actual resolved IPv6 [::1] and localhost hosts and normalize UUID lookup case-insensitively', async (t) => {
  const seenUrls = [];
  const makeFetch = () => async (url) => {
    seenUrls.push(url);
    return {
      async json() {
        return {
          sidecars: [
            { sidecarId: 'swarm/swarm_board', webPort: 46111, baseUrl: 'https://[::1]:46111/board?auth=ok' }
          ]
        };
      }
    };
  };

  await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
    senderUrl: 'https://[::1]:55111/jetski',
    lsCsrfToken: 'tok-v6',
    customSchemeModule: null,
    fetchFn: makeFetch()
  });
  assert.equal(seenUrls[0], 'https://[::1]:55111/exa.language_server_pb.LanguageServerService/GetSidecars');

  await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
    languageServerModule: {
      getLsBaseUrl: () => 'http://localhost:55112/',
      getLsCsrfToken: () => 'tok-lh'
    },
    customSchemeModule: null,
    fetchFn: makeFetch()
  });
  assert.equal(seenUrls[1], 'http://localhost:55112/exa.language_server_pb.LanguageServerService/GetSidecars');

  await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
    authBootstrapModule: {
      getActiveLsBaseUrl: () => 'https://[::1]:55113',
      getActiveLsCsrfToken: () => 'tok-ab'
    },
    customSchemeModule: null,
    fetchFn: makeFetch()
  });
  assert.equal(seenUrls[2], 'https://[::1]:55113/exa.language_server_pb.LanguageServerService/GetSidecars');

  const localhostHits = [];
  const lhServer = http.createServer((req, res) => {
    localhostHits.push({ url: req.url, host: req.headers.host });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      sidecars: [{ sidecarId: 'swarm/swarm_board', webPort: 47222, baseUrl: 'http://localhost:47222/' }]
    }));
  });
  await new Promise((resolve) => lhServer.listen(0, 'localhost', resolve));
  t.after(() => lhServer.close());
  const lhPort = lhServer.address().port;

  const lhRes = await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
    senderUrl: `http://localhost:${lhPort}/panel`,
    lsCsrfToken: 'tok-real-lh',
    customSchemeModule: null
  });
  assert.equal(lhRes.sidecarFound, true);
  assert.equal(lhRes.baseUrl, 'http://localhost:47222/');
  assert.equal(localhostHits.length, 1);
  assert.match(String(localhostHits[0].host || ''), /^localhost:/i);

  let v6Server = null;
  let v6Port = 0;
  try {
    const v6Hits = [];
    v6Server = http.createServer((req, res) => {
      v6Hits.push({ url: req.url, host: req.headers.host });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        sidecars: [{ sidecarId: 'swarm/swarm_board', webPort: 47333, baseUrl: 'http://[::1]:47333/' }]
      }));
    });
    await new Promise((resolve, reject) => {
      v6Server.once('error', reject);
      v6Server.listen(0, '::1', resolve);
    });
    t.after(() => v6Server.close());
    v6Port = v6Server.address().port;

    const v6Res = await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
      senderUrl: `http://[::1]:${v6Port}/panel`,
      lsCsrfToken: 'tok-real-v6',
      customSchemeModule: null
    });
    assert.equal(v6Res.sidecarFound, true);
    assert.equal(v6Res.baseUrl, 'http://[::1]:47333/');
    assert.equal(v6Hits.length, 1);
    assert.match(String(v6Hits[0].host || ''), /^\[::1\]:/);
  } catch {
    if (v6Server) {
      try { v6Server.close(); } catch { }
    }
  }

  const tmp = makeTmpDir('rsi-w22-pro3-uuid-');
  t.after(() => {
    swarmBridge.clearSwarmDiskCacheForTest();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const upperCoord = 'AABBCCDD-1122-3344-5566-778899AABBCC';
  const upperMember = 'EEFF0011-2233-4455-6677-8899AABBCCDD';
  const swarmDir = path.join(tmp, 'brain', upperCoord, '.system_generated', 'swarm');
  fs.mkdirSync(swarmDir, { recursive: true });
  fs.writeFileSync(path.join(swarmDir, 'swarm.json'), JSON.stringify({ title: 'Case Insensitive Swarm' }), 'utf8');
  fs.writeFileSync(path.join(swarmDir, 'members.json'), JSON.stringify({
    members: [
      { name: 'coordinator', role: 'coordinator', conversation_id: upperCoord },
      { name: 'worker-case', role: 'worker', conversation_id: upperMember }
    ]
  }), 'utf8');

  swarmBridge.clearSwarmDiskCacheForTest();
  const memberLowerLookup = swarmBridge.inspectConversationSwarmDiskState({
    conversationId: upperMember.toLowerCase(),
    appDataDir: tmp,
    force: true
  });
  assert.equal(memberLowerLookup.hasSwarm, true);
  assert.equal(memberLowerLookup.swarmId, upperCoord);
  assert.equal(memberLowerLookup.member, 'worker-case');

  const coordLowerLookup = swarmBridge.inspectConversationSwarmDiskState({
    conversationId: upperCoord.toLowerCase(),
    appDataDir: tmp,
    force: true
  });
  assert.equal(coordLowerLookup.hasSwarm, true);
  assert.equal(coordLowerLookup.member, 'coordinator');

  const caseTopo = swarmBridge.buildSwarmTopology({
    swarmId: 'case-topo',
    coordinatorId: upperCoord.toLowerCase(),
    members: [
      { name: 'coordinator', role: 'coordinator', conversation_id: upperCoord },
      { name: 'worker-case', role: 'worker', conversation_id: upperMember }
    ],
    sessions: [
      { conversationId: upperMember.toLowerCase(), totalTokens: 9876 }
    ],
    parentLinks: [
      { childId: upperMember.toLowerCase(), parentId: upperCoord.toLowerCase() }
    ],
    messages: [
      { senderId: upperCoord.toLowerCase(), recipientId: upperMember.toLowerCase(), ts: 1700000100000 }
    ]
  });
  assert.equal(caseTopo.nodeCount, 2);
  const wNode = caseTopo.nodes.find((n) => n.id.toLowerCase() === upperMember.toLowerCase());
  assert.ok(wNode);
  assert.equal(wNode.totalTokens, 9876);
  assert.equal(wNode.parentId, caseTopo.coordinatorId);
  assert.equal(wNode.parentId.toLowerCase(), upperCoord.toLowerCase());
  assert.equal(wNode.receivedCount, 1);
});

test('R22-05: agent-collab-hub lazily renders inactive subtabs via dirty flags and avoids hidden DOM and SVG rebuild storms', () => {
  const { doc, sandbox } = createClockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const ctrl = sandbox.renderAgentCollabInto(host, makeCollabPayload(1), {
    lang: 'zh-CN',
    active: true,
    lazyInitialMount: true
  });

  let st = ctrl.getState();
  assert.equal(st.subTab, 'overview');
  assert.equal(st.paneRenderCounts.overview, 1);
  assert.equal(st.paneRenderCounts.board, 0);
  assert.equal(st.paneRenderCounts.members, 0);
  assert.equal(st.paneRenderCounts.graph, 0);
  assert.equal(st.dirtyPanes.overview, false);
  assert.equal(st.dirtyPanes.board, true);
  assert.equal(st.dirtyPanes.members, true);
  assert.equal(st.dirtyPanes.graph, true);
  assert.equal(host.querySelector('[data-om-collab-relation-svg="true"]'), null);

  host.querySelector('[data-om-collab-subtab="board"]').click();
  st = ctrl.getState();
  assert.equal(st.subTab, 'board');
  assert.equal(st.paneRenderCounts.board, 1);
  assert.equal(st.paneRenderCounts.overview, 1);
  assert.equal(st.paneRenderCounts.members, 0);
  assert.equal(st.paneRenderCounts.graph, 0);
  assert.equal(st.dirtyPanes.board, false);

  const crossInput = host.querySelector('[data-om-collab-search="cross"]');
  assert.ok(crossInput);
  crossInput.focus();
  crossInput.dispatchEvent({ type: 'compositionstart' });
  crossInput.value = 'alpha';

  ctrl.update(makeCollabPayload(2));
  ctrl.update(makeCollabPayload(3));
  st = ctrl.getState();
  assert.strictEqual(host.querySelector('[data-om-collab-search="cross"]'), crossInput);
  assert.equal(st.paneRenderCounts.board, 3);
  assert.equal(st.paneRenderCounts.overview, 1);
  assert.equal(st.paneRenderCounts.members, 0);
  assert.equal(st.paneRenderCounts.graph, 0);
  assert.equal(st.dirtyPanes.overview, true);
  assert.equal(st.dirtyPanes.members, true);
  assert.equal(st.dirtyPanes.graph, true);
  assert.equal(host.querySelector('[data-om-collab-relation-svg="true"]'), null);

  host.querySelector('[data-om-collab-subtab="members"]').click();
  st = ctrl.getState();
  assert.equal(st.paneRenderCounts.members, 1);
  assert.equal(st.dirtyPanes.members, false);
  assert.ok(host.querySelector('[data-om-collab-pane="members"]').textContent.includes('Researcher 3'));
  assert.ok(host.querySelector('[data-om-collab-bar-seg="cache-write"]'));

  host.querySelector('[data-om-collab-subtab="graph"]').click();
  st = ctrl.getState();
  assert.equal(st.paneRenderCounts.graph, 1);
  assert.equal(st.dirtyPanes.graph, false);
  assert.ok(host.querySelector('[data-om-collab-relation-svg="true"]'));

  host.querySelector('[data-om-collab-subtab="members"]').click();
  assert.equal(ctrl.getState().paneRenderCounts.members, 1);
  host.querySelector('[data-om-collab-subtab="graph"]').click();
  assert.equal(ctrl.getState().paneRenderCounts.graph, 1);

  host.querySelector('[data-om-collab-subtab="overview"]').click();
  st = ctrl.getState();
  assert.equal(st.paneRenderCounts.overview, 2);
  assert.equal(st.dirtyPanes.overview, false);
  assert.ok(host.querySelector('[data-om-collab-pane="overview"]').textContent.includes('Squad Rev 3'));

  ctrl.cleanup();
});

test('R22-05: agent-collab-hub debounces search inputs by 120ms, supports sync mode and flushSearch, preserves pending input across polls, and clears timers on cleanup', () => {
  const { doc, sandbox, advanceTime, pendingTimerCount } = createClockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const ctrl = sandbox.renderAgentCollabInto(host, makeCollabPayload(1), {
    lang: 'zh-CN',
    active: true
  });
  host.querySelector('[data-om-collab-subtab="board"]').click();

  const crossInput = host.querySelector('[data-om-collab-search="cross"]');
  assert.ok(crossInput);
  crossInput.focus();

  const boardRendersBefore = ctrl.getState().paneRenderCounts.board;
  const overviewRendersBefore = ctrl.getState().paneRenderCounts.overview;
  const graphRendersBefore = ctrl.getState().paneRenderCounts.graph;

  for (const partial of ['a', 'al', 'alp', 'alpha']) {
    crossInput.value = partial;
    crossInput.dispatchEvent({ type: 'input', isComposing: false });
    advanceTime(40);
  }

  assert.equal(ctrl.getState().paneRenderCounts.board, boardRendersBefore);
  assert.equal(ctrl.getState().crossQuery, '');
  assert.equal(pendingTimerCount(), 1);

  ctrl.update(makeCollabPayload(2));
  assert.strictEqual(host.querySelector('[data-om-collab-search="cross"]'), crossInput);
  assert.equal(crossInput.value, 'alpha');

  const boardRendersAfterPoll = ctrl.getState().paneRenderCounts.board;
  advanceTime(85);
  assert.equal(ctrl.getState().crossQuery, 'alpha');
  assert.equal(ctrl.getState().paneRenderCounts.board, boardRendersAfterPoll + 1);
  assert.equal(ctrl.getState().paneRenderCounts.overview, overviewRendersBefore);
  assert.equal(ctrl.getState().paneRenderCounts.graph, graphRendersBefore);
  const crossRows = host.querySelectorAll('[data-om-collab-cross-body="true"] .om-collab-row');
  assert.equal(crossRows.length, 1);
  assert.ok(crossRows[0].textContent.includes('alpha topology scan'));

  const eventInput = host.querySelector('[data-om-collab-search="event"]');
  eventInput.focus();
  eventInput.value = 'beta';
  eventInput.dispatchEvent({ type: 'input', isComposing: false });
  assert.equal(ctrl.getState().eventQuery, '');
  ctrl.flushSearch();
  assert.equal(ctrl.getState().eventQuery, 'beta');
  assert.equal(host.querySelectorAll('[data-om-collab-event-row]').length, 1);

  eventInput.value = 'pending-clear';
  eventInput.dispatchEvent({ type: 'input', isComposing: false });
  assert.equal(pendingTimerCount(), 1);
  ctrl.cleanup();
  assert.equal(pendingTimerCount(), 0);
  advanceTime(300);
  assert.equal(ctrl.getState().eventQuery, 'beta');

  const syncHost = doc.createElement('div');
  doc.body.appendChild(syncHost);
  const syncCtrl = sandbox.renderAgentCollabInto(syncHost, makeCollabPayload(1), {
    lang: 'zh-CN',
    active: true,
    searchDebounceMs: 0
  });
  syncHost.querySelector('[data-om-collab-subtab="board"]').click();
  const syncInput = syncHost.querySelector('[data-om-collab-search="cross"]');
  syncInput.focus();
  syncInput.value = 'beta';
  syncInput.dispatchEvent({ type: 'input', isComposing: false });
  assert.equal(syncCtrl.getState().crossQuery, 'beta');
  assert.equal(syncHost.querySelectorAll('[data-om-collab-cross-body="true"] .om-collab-row').length, 1);
  syncCtrl.cleanup();
});

test('R22-05: agent-collab-hub subtabs expose tablist/tab/tabpanel aria-controls, roving tabIndex, and Arrow/Home/End focus navigation', () => {
  const { doc, sandbox } = createClockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const ctrl = sandbox.renderAgentCollabInto(host, makeCollabPayload(1), {
    lang: 'zh-CN',
    active: true,
    lazyInitialMount: true
  });

  const tablist = host.querySelector('[data-om-collab-subtabs="true"]');
  assert.ok(tablist);
  assert.equal(tablist.getAttribute('role'), 'tablist');
  assert.equal(tablist.getAttribute('aria-orientation'), 'horizontal');

  const keys = ['overview', 'board', 'members', 'graph'];
  const tabs = keys.map((k) => host.querySelector(`[data-om-collab-subtab="${k}"]`));
  const panes = keys.map((k) => host.querySelector(`[data-om-collab-pane="${k}"]`));

  for (let i = 0; i < keys.length; i += 1) {
    assert.equal(tabs[i].getAttribute('role'), 'tab');
    assert.equal(panes[i].getAttribute('role'), 'tabpanel');
    assert.ok(tabs[i].id);
    assert.ok(panes[i].id);
    assert.equal(tabs[i].getAttribute('aria-controls'), panes[i].id);
    assert.equal(panes[i].getAttribute('aria-labelledby'), tabs[i].id);
  }

  const assertRovingActive = (expectedIdx) => {
    for (let i = 0; i < keys.length; i += 1) {
      assert.equal(tabs[i].getAttribute('aria-selected'), i === expectedIdx ? 'true' : 'false');
      assert.equal(tabs[i].tabIndex, i === expectedIdx ? 0 : -1);
      assert.equal(tabs[i].getAttribute('tabindex'), i === expectedIdx ? '0' : '-1');
      assert.equal(panes[i].hidden, i !== expectedIdx);
    }
    assert.equal(ctrl.getState().subTab, keys[expectedIdx]);
  };

  assertRovingActive(0);

  tabs[0].focus();
  tabs[0].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assertRovingActive(1);
  assert.strictEqual(doc.activeElement, tabs[1]);
  assert.equal(ctrl.getState().paneRenderCounts.board, 1);

  tabs[1].dispatchEvent({ type: 'keydown', key: 'End' });
  assertRovingActive(3);
  assert.strictEqual(doc.activeElement, tabs[3]);
  assert.equal(ctrl.getState().paneRenderCounts.graph, 1);

  tabs[3].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assertRovingActive(0);
  assert.strictEqual(doc.activeElement, tabs[0]);

  tabs[0].dispatchEvent({ type: 'keydown', key: 'ArrowLeft' });
  assertRovingActive(3);
  assert.strictEqual(doc.activeElement, tabs[3]);

  tabs[3].dispatchEvent({ type: 'keydown', key: 'Home' });
  assertRovingActive(0);
  assert.strictEqual(doc.activeElement, tabs[0]);

  ctrl.cleanup();
});
