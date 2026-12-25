'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { PassThrough, Writable } = require('node:stream');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function parseContentLengthFrames(rawText) {
  const frames = [];
  let buf = Buffer.from(String(rawText || ''), 'utf8');
  while (buf.length > 0) {
    let lead = 0;
    while (lead < buf.length && (buf[lead] === 0x0d || buf[lead] === 0x0a)) lead += 1;
    if (lead > 0) buf = buf.subarray(lead);
    if (buf.length === 0) break;
    const sep = buf.indexOf('\r\n\r\n');
    if (sep === -1) break;
    const header = buf.subarray(0, sep).toString('ascii');
    const m = header.match(/Content-Length\s*:\s*(\d+)/i);
    if (!m) break;
    const len = Number(m[1]);
    const bodyStart = sep + 4;
    if (buf.length < bodyStart + len) break;
    frames.push(JSON.parse(buf.subarray(bodyStart, bodyStart + len).toString('utf8')));
    buf = buf.subarray(bodyStart + len);
  }
  return frames;
}

function fetchLocalRaw(port, reqPath, { method = 'POST', rawBody = '', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const bodyBuf = Buffer.from(String(rawBody || ''), 'utf8');
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': bodyBuf.length,
        ...headers
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    req.end(bodyBuf);
  });
}

function createMockSidecarDomForChoices(fetchHandler) {
  const docListeners = new Map();
  const winListeners = new Map();
  const intervals = [];
  const timeouts = [];
  let activeElement = null;

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
    }
    _toString() {
      return Array.from(this._set).join(' ');
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
    }
    toggle(name, force) {
      if (force === undefined) {
        if (this._set.has(name)) { this._set.delete(name); return false; }
        this._set.add(name);
        return true;
      }
      if (force) { this._set.add(name); return true; }
      this._set.delete(name);
      return false;
    }
    contains(name) {
      return this._set.has(name);
    }
  }

  class MockElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.parentElement = null;
      this.children = [];
      this.attributes = new Map();
      this.dataset = {};
      this.style = {};
      this.classList = new MockClassList(this);
      this._listeners = new Map();
      this._textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.open = false;
      this.type = '';
      this.name = '';
      this._value = '';
      this.checked = false;
      this.readOnly = false;
      this.placeholder = '';
      this.tabIndex = 0;
      this.validity = { valid: true };
      this.onclick = null;
      this.oninput = null;
      this.onchange = null;
      this.ontoggle = null;
      this.offsetWidth = 100;
      this.offsetHeight = 24;
      this.offsetTop = 0;
      this.scrollTop = 0;
    }
    get value() { return this._value; }
    set value(v) { this._value = String(v ?? ''); }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.setAttribute('id', String(v || '')); }
    get className() { return this.classList._toString(); }
    set className(v) {
      this.classList._syncFromString(v);
      this.attributes.set('class', this.classList._toString());
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get firstChild() { return this.children[0] || null; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attributes.set(k, val);
      if (k === 'class') this.classList._syncFromString(val);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = val;
      }
    }
    getAttribute(k) {
      if (k === 'class') return this.classList._toString();
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (Object.prototype.hasOwnProperty.call(this.dataset, camel)) {
          return String(this.dataset[camel]);
        }
      }
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    removeAttribute(k) {
      this.attributes.delete(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
    }
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        if (n.parentElement) n.remove();
        n.parentElement = this;
        this.children.push(n);
      }
    }
    appendChild(n) {
      this.append(n);
      return n;
    }
    insertBefore(newNode, refNode) {
      if (newNode.parentElement) newNode.remove();
      const idx = refNode ? this.children.indexOf(refNode) : -1;
      newNode.parentElement = this;
      if (idx >= 0) this.children.splice(idx, 0, newNode);
      else this.children.push(newNode);
      return newNode;
    }
    removeChild(n) {
      const idx = this.children.indexOf(n);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        n.parentElement = null;
      }
      return n;
    }
    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }
    replaceChildren(...nodes) {
      for (const child of this.children) child.parentElement = null;
      this.children = [];
      this._textContent = '';
      this.append(...nodes);
    }
    focus() {
      activeElement = this;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const eventObj = {
        type: ev.type,
        key: ev.key,
        keyCode: ev.keyCode,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || this,
        currentTarget: this,
        isTrusted: Boolean(ev.isTrusted),
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      let cur = this;
      while (cur) {
        eventObj.currentTarget = cur;
        const propHandler = cur[`on${eventObj.type}`];
        if (typeof propHandler === 'function') propHandler.call(cur, eventObj);
        const set = cur._listeners.get(eventObj.type);
        if (set) {
          for (const fn of Array.from(set)) fn.call(cur, eventObj);
        }
        if (eventObj.propagationStopped) break;
        cur = cur.parentElement;
      }
      if (!eventObj.propagationStopped) {
        const docSet = docListeners.get(eventObj.type);
        if (docSet) {
          for (const fn of Array.from(docSet)) fn.call(doc, eventObj);
        }
      }
      return !eventObj.defaultPrevented;
    }
    click() {
      return this.dispatchEvent({ type: 'click', target: this, isTrusted: true });
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSimpleSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) { return querySelectorAllFrom(this, selector); }
    querySelector(selector) { return querySelectorAllFrom(this, selector)[0] || null; }
  }

  function matchesSimpleSelector(el, rawSel) {
    let sel = String(rawSel || '').trim();
    if (!sel) return false;
    if (sel.startsWith(':scope')) sel = sel.slice(6).trim();
    if (!sel) return false;
    const tagMatch = sel.match(/^[a-zA-Z0-9-]+/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      sel = sel.slice(tagMatch[0].length);
    }
    while (sel.length > 0) {
      if (sel.startsWith('#')) {
        const m = sel.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        sel = sel.slice(m[0].length);
      } else if (sel.startsWith('.')) {
        const m = sel.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m || !el.classList.contains(m[1])) return false;
        sel = sel.slice(m[0].length);
      } else if (sel.startsWith('[')) {
        const m = sel.match(/^\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/);
        if (!m) return false;
        const attrName = m[1];
        const expected = m[2] ?? m[3] ?? m[4];
        let actual = null;
        if (attrName === 'name') actual = el.name || el.getAttribute('name');
        else if (attrName === 'type') actual = el.type || el.getAttribute('type');
        else actual = el.getAttribute(attrName);
        if (expected === undefined) {
          if (actual === null || actual === undefined || actual === '') return false;
        } else if (String(actual ?? '') !== expected) {
          return false;
        }
        sel = sel.slice(m[0].length);
      } else if (sel.startsWith(':checked')) {
        if (!el.checked) return false;
        sel = sel.slice(':checked'.length);
      } else {
        return false;
      }
    }
    return true;
  }

  function matchesCompoundChain(root, el, chainStr) {
    const tokens = [];
    const raw = chainStr.trim().replace(/\s*>\s*/g, ' > ');
    const parts = raw.split(/\s+/).filter(Boolean);
    let idx = 0;
    while (idx < parts.length) {
      if (parts[idx] === '>') {
        tokens.push({ combinator: '>', sel: parts[idx + 1] });
        idx += 2;
      } else {
        tokens.push({ combinator: tokens.length === 0 ? '' : ' ', sel: parts[idx] });
        idx += 1;
      }
    }
    const matchFrom = (node, tokIdx) => {
      if (tokIdx < 0) return true;
      const tok = tokens[tokIdx];
      if (tok.sel === ':scope') return node === root && tokIdx === 0;
      if (!matchesSimpleSelector(node, tok.sel)) return false;
      if (tokIdx === 0) return true;
      if (tok.combinator === '>') {
        return Boolean(node.parentElement && matchFrom(node.parentElement, tokIdx - 1));
      }
      let anc = node.parentElement;
      while (anc) {
        if (matchFrom(anc, tokIdx - 1)) return true;
        if (anc === root) break;
        anc = anc.parentElement;
      }
      return false;
    };
    return matchFrom(el, tokens.length - 1);
  }

  function collectDescendants(root, out = []) {
    for (const child of root.children) {
      out.push(child);
      collectDescendants(child, out);
    }
    return out;
  }

  function querySelectorAllFrom(root, selector) {
    const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    const descendants = collectDescendants(root);
    const out = [];
    for (const el of descendants) {
      if (groups.some((g) => matchesCompoundChain(root, el, g))) out.push(el);
    }
    return out;
  }

  const doc = {
    hidden: false,
    documentElement: new MockElement('html'),
    get activeElement() { return activeElement; },
    createElement(tag) { return new MockElement(tag); },
    createElementNS(_ns, tag) { return new MockElement(tag); },
    getElementById(id) {
      return collectDescendants(this.documentElement).find((el) => el.id === id) || null;
    },
    querySelectorAll(sel) { return querySelectorAllFrom(this.documentElement, sel); },
    querySelector(sel) { return querySelectorAllFrom(this.documentElement, sel)[0] || null; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };

  const body = new MockElement('body');
  doc.documentElement.append(body);

  const ids = [
    ['ag-sc-subtitle', 'div'],
    ['ag-sc-mode-pill', 'span'],
    ['ag-sc-refresh-btn', 'button'],
    ['ag-sc-banner', 'div'],
    ['ag-sc-migration-banner', 'div'],
    ['ag-sc-ctx-model', 'span'],
    ['ag-sc-ctx-pct', 'span'],
    ['ag-sc-ctx-ratio', 'span'],
    ['ag-sc-ctx-bar', 'div'],
    ['ag-sc-ctx-legend', 'div'],
    ['ag-sc-ctx-rem', 'span'],
    ['ag-sc-ctx-headroom', 'span'],
    ['ag-sc-ctx-segs', 'span'],
    ['ag-sc-plan-tag', 'span'],
    ['ag-sc-quota-rows', 'div'],
    ['ag-sc-acc-count', 'span'],
    ['ag-sc-acc-list', 'div'],
    ['ag-sc-version-tag', 'span'],
    ['ag-sc-dual-desc', 'div'],
    ['ag-sc-toggle-dual', 'button'],
    ['ag-sc-proxy-desc', 'div'],
    ['ag-sc-toggle-proxy', 'button'],
    ['ag-sc-proxy-url', 'input'],
    ['ag-sc-save-proxy', 'button'],
    ['ag-sc-cc-desc', 'div'],
    ['ag-sc-toggle-cc', 'button'],
    ['ag-sc-toggle-cc-rebind', 'button'],
    ['ag-sc-cc-limit', 'input'],
    ['ag-sc-save-cc', 'button'],
    ['ag-sc-sync-shortcut', 'button'],
    ['ag-sc-relaunch-btn', 'button'],
    ['ag-sc-toast', 'div']
  ];
  for (const [id, tag] of ids) {
    const el = new MockElement(tag);
    el.id = id;
    body.append(el);
  }

  const modelPanel = new MockElement('details');
  modelPanel.id = 'cv-model-panel';
  const modelEnabled = new MockElement('input');
  modelEnabled.id = 'cv-model-enabled';
  modelEnabled.type = 'checkbox';
  const controls = new MockElement('fieldset');
  controls.id = 'cv-controls';
  const tabsBar = new MockElement('div');
  tabsBar.id = 'cv-provider-tabs';
  const providers = new MockElement('div');
  providers.id = 'cv-providers';
  const footerBar = new MockElement('div');
  footerBar.id = 'cv-footer-bar';
  const feedback = new MockElement('div');
  feedback.id = 'cv-feedback';
  const modelStatus = new MockElement('div');
  modelStatus.id = 'cv-model-status';
  modelPanel.append(modelEnabled, controls, tabsBar, providers, footerBar, feedback, modelStatus);
  body.append(modelPanel);

  const win = {
    document: doc,
    innerWidth: 960,
    innerHeight: 720,
    location: { search: '?token=test-sidecar-tok' },
    __ANTIGRAVITY_SIDECAR_CONFIG__: { token: 'test-sidecar-tok' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };

  const sandbox = {
    window: win,
    document: doc,
    URLSearchParams,
    crypto,
    fetch: fetchHandler,
    setTimeout: (fn, ms) => {
      const handle = { fn, ms, cleared: false };
      timeouts.push(handle);
      if (ms <= 500) {
        const real = setTimeout(() => {
          if (!handle.cleared) fn();
        }, Math.min(ms, 20));
        real.unref?.();
        handle._real = real;
      }
      return handle;
    },
    clearTimeout: (handle) => {
      if (!handle) return;
      handle.cleared = true;
      if (handle._real) clearTimeout(handle._real);
    },
    setInterval: (fn, ms) => {
      const handle = { fn, ms, cleared: false };
      intervals.push(handle);
      return handle;
    },
    clearInterval: (handle) => {
      if (handle) handle.cleared = true;
    },
    requestAnimationFrame: (fn) => fn(),
    console
  };
  sandbox.globalThis = sandbox;
  win.window = win;

  const uiCode = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-ui.js'), 'utf8');
  vm.runInNewContext(uiCode, sandbox, { filename: 'sidecar-ui.js' });

  return {
    doc,
    win,
    cleanup() {
      for (const h of intervals) h.cleared = true;
      for (const h of timeouts) {
        h.cleared = true;
        if (h._real) clearTimeout(h._real);
      }
    }
  };
}

test('R23-01.1: extractConversationIdFromTargetUrl 与 runDualModePollCycle 完整兼容 2.43.1 双栏路由及全 _new 清空陈旧会话', async () => {
  const mainMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  const oldId = '00000000-1111-2222-3333-444444444444';
  const leftId = '11111111-2222-3333-4444-555555555555';
  const rightId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/c/${leftId}+${rightId}`),
    leftId
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/c/${leftId}+${rightId}?focused=_new`),
    leftId
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/c/_new+${rightId}`),
    rightId
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/c/_new+${rightId}?focused=_new`),
    rightId
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/c/${leftId}%2B${rightId}`),
    leftId
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/c/${leftId}+${rightId}?focused=${rightId}`),
    rightId
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/c/${leftId}+${rightId}?focused=not-a-uuid`),
    ''
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl('http://127.0.0.1:41234/c/_new+_new'),
    ''
  );
  assert.equal(mainMod.isBlankConversationTargetUrl('http://127.0.0.1:41234/c/_new+_new'), true);
  assert.equal(mainMod.isBlankConversationTargetUrl('http://127.0.0.1:41234/c/_new+_new?focused=_new'), true);
  assert.equal(mainMod.isBlankConversationTargetUrl('http://127.0.0.1:41234/c/_new'), true);
  assert.equal(mainMod.isBlankConversationTargetUrl(`http://127.0.0.1:41234/c/_new+${rightId}`), false);
  assert.equal(mainMod.isBlankConversationTargetUrl('http://127.0.0.1:41234/settings'), false);

  const prevTestMode = process.env.AG_METER_TEST_MODE;
  const prevConvEnv = process.env.ANTIGRAVITY_CONVERSATION_ID;
  process.env.AG_METER_TEST_MODE = '1';
  delete process.env.ANTIGRAVITY_CONVERSATION_ID;

  let currentPageUrl = `http://127.0.0.1:41234/c/${oldId}`;
  const mockEmbeddedHost = {
    port: 49921,
    cdpBridgeMgr: { closeAll() {}, async syncPages() {} },
    setWindowCount() {},
    registerOrigin() {},
    getLiveInfo() { return { port: 49921 }; },
    async stop() {},
    async invokeLocal(route, body) {
      if (route === '/scan') return { ok: true, data: { conversation: body?.id || '' } };
      return { ok: true, data: {} };
    }
  };
  let rt = null;
  try {
    rt = await mainMod.bootNativeSidecarRuntime({
      forceStandalone: true,
      standalonePort: 0,
      lsAddress: '',
      skipAutoLauncherSync: true,
      embeddedHost: mockEmbeddedHost,
      _inspectLiveCdpState: async () => ({
        port: 9222,
        cdpPortAlive: true,
        pages: [
          {
            id: 'page-split-2431',
            type: 'page',
            url: currentPageUrl,
            webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1'
          }
        ],
        allTargets: []
      }),
      _reinjectMissingCdpPages: async () => ({ reinjected: false, report: { injectedCount: 1, failedCount: 0 } })
    });

    await rt.runDualModePollCycle();
    assert.equal(rt.getNativeBridgeState().lastConversationId, oldId);

    currentPageUrl = `http://127.0.0.1:41234/c/${leftId}+${rightId}`;
    await rt.runDualModePollCycle();
    assert.equal(rt.getNativeBridgeState().lastConversationId, leftId);

    currentPageUrl = `http://127.0.0.1:41234/c/${leftId}+${rightId}?focused=${rightId}`;
    await rt.runDualModePollCycle();
    assert.equal(rt.getNativeBridgeState().lastConversationId, rightId);

    currentPageUrl = `http://127.0.0.1:41234/c/_new+${leftId}?focused=_new`;
    await rt.runDualModePollCycle();
    assert.equal(rt.getNativeBridgeState().lastConversationId, leftId);

    currentPageUrl = 'http://127.0.0.1:41234/c/_new+_new?focused=_new';
    await rt.runDualModePollCycle();
    assert.equal(rt.getNativeBridgeState().lastConversationId, '');
    const snapAfterBlank = await rt.dispatchPanelApi('/api/snapshot', { bypassCache: true });
    assert.equal(snapAfterBlank.conversationId, '');
    assert.equal(snapAfterBlank.scan.waitingForConversation, true);
  } finally {
    if (rt) await rt.shutdown({ disposeWindows: false });
    if (prevConvEnv === undefined) delete process.env.ANTIGRAVITY_CONVERSATION_ID;
    else process.env.ANTIGRAVITY_CONVERSATION_ID = prevConvEnv;
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  }
});

test('R23-01.2: shouldKeepCloudCodeProxyBound 动态读取实时代理与磁盘模型状态，关闭后停止幽灵重绑', async (t) => {
  const mainMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  const sandbox = makeTmpDir('ag-r23-proxy-live-');
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';

  const modelFile = path.join(sandbox, 'custom-models.json');
  const enabledModelCfg = {
    enabled: true,
    providers: [
      {
        id: 'p1',
        name: 'Test Provider',
        protocol: 'openai',
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-test-1234567890',
        enabled: true,
        models: [
          {
            id: 'test-model-1',
            label: 'Test Model',
            slot: 1610,
            context: 128000,
            output: 8192,
            enabled: true
          }
        ]
      }
    ]
  };
  const disabledModelCfg = {
    ...enabledModelCfg,
    enabled: false
  };
  fs.writeFileSync(modelFile, JSON.stringify(enabledModelCfg, null, 2), 'utf8');

  let proxyStatus = { enabled: false, customModelsEnabled: true, running: true, overrides: {} };
  let ensureBindCalls = 0;
  const mockProxy = {
    getStatus: () => ({ ...proxyStatus }),
    updateCustomModels: (cfg) => {
      proxyStatus.customModelsEnabled = Boolean(cfg?.enabled);
      return [];
    },
    applyConfig: async (opts) => {
      if (typeof opts?.enabled === 'boolean') proxyStatus.enabled = opts.enabled;
      return { ok: true };
    },
    ensureLanguageServerBound: async () => {
      ensureBindCalls += 1;
      return { ok: true };
    },
    cancelBootRestore: () => {},
    stop: async () => {}
  };
  const mockEmbeddedHost = {
    port: 49922,
    cdpBridgeMgr: { closeAll() {}, async syncPages() {} },
    setWindowCount() {},
    registerOrigin() {},
    getLiveInfo() { return { port: 49922 }; },
    async stop() {},
    async invokeLocal() { return { ok: true, data: {} }; }
  };

  let rtDisk = null;
  let rtStatusOnly = null;
  try {
    rtDisk = await mainMod.bootNativeSidecarRuntime({
      forceStandalone: true,
      standalonePort: 0,
      lsAddress: '',
      skipAutoLauncherSync: true,
      enableCloudCodeEnsureForTest: true,
      modelSettingsFile: modelFile,
      cloudCodeProxy: mockProxy,
      embeddedHost: mockEmbeddedHost,
      _inspectLiveCdpState: async () => ({ port: 9222, cdpPortAlive: true, pages: [], allTargets: [] }),
      _reinjectMissingCdpPages: async () => ({ reinjected: false, report: { injectedCount: 0, failedCount: 0 } })
    });

    await rtDisk.runDualModePollCycle();
    assert.equal(ensureBindCalls, 1);

    const futureMtime = new Date(Date.now() + 5000);
    fs.writeFileSync(modelFile, JSON.stringify(disabledModelCfg, null, 2), 'utf8');
    fs.utimesSync(modelFile, futureMtime, futureMtime);
    proxyStatus = { enabled: false, customModelsEnabled: false, running: false, overrides: {} };

    await rtDisk.runDualModePollCycle();
    assert.equal(ensureBindCalls, 1);

    proxyStatus = { enabled: true, customModelsEnabled: false, running: true, overrides: {} };
    await rtDisk.runDualModePollCycle();
    assert.equal(ensureBindCalls, 2);

    let liveStatusCalls = 0;
    let statusOnlyState = { enabled: false, customModelsEnabled: true, running: true };
    rtStatusOnly = await mainMod.bootNativeSidecarRuntime({
      forceStandalone: true,
      standalonePort: 0,
      lsAddress: '',
      skipAutoLauncherSync: true,
      enableCloudCodeEnsureForTest: true,
      cloudCodeProxy: {
        getStatus: () => ({ ...statusOnlyState }),
        ensureLanguageServerBound: async () => {
          liveStatusCalls += 1;
          return { ok: true };
        },
        cancelBootRestore: () => {},
        stop: async () => {}
      },
      embeddedHost: mockEmbeddedHost,
      _inspectLiveCdpState: async () => ({ port: 9222, cdpPortAlive: true, pages: [], allTargets: [] }),
      _reinjectMissingCdpPages: async () => ({ reinjected: false, report: { injectedCount: 0, failedCount: 0 } })
    });

    await rtStatusOnly.runDualModePollCycle();
    assert.equal(liveStatusCalls, 1);

    statusOnlyState = { enabled: false, customModelsEnabled: false, running: false };
    await rtStatusOnly.runDualModePollCycle();
    assert.equal(liveStatusCalls, 1);
  } finally {
    if (rtDisk) await rtDisk.shutdown({ disposeWindows: false });
    if (rtStatusOnly) await rtStatusOnly.shutdown({ disposeWindows: false });
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  }
});

test('R23-01.3: 独立 HTTP JSON 请求体校验纯对象并剥离原型污染键，sidecar-ui choices Escape 补齐 IME 守卫', async () => {
  const mainMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  const { presets } = require('../lib/provider-catalog');

  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';

  const receivedBodies = [];
  const mockEmbeddedHost = {
    port: 49923,
    cdpBridgeMgr: { closeAll() {}, async syncPages() {} },
    setWindowCount() {},
    registerOrigin() {},
    getLiveInfo() { return { port: 49923 }; },
    async stop() {},
    async invokeLocal(route, body) {
      receivedBodies.push({ route, body });
      return { ok: true, route };
    }
  };

  let rt = null;
  try {
    rt = await mainMod.bootNativeSidecarRuntime({
      forceStandalone: true,
      standalonePort: 0,
      skipAutoLauncherSync: true,
      embeddedHost: mockEmbeddedHost
    });
    const headers = { 'x-sidecar-token': rt.standaloneToken };

    for (const invalidBody of ['[]', '[1,2,3]', '"plain-string"', '123', 'true', 'null']) {
      const res = await fetchLocalRaw(rt.webPort, '/api/invoke', {
        method: 'POST',
        rawBody: invalidBody,
        headers
      });
      assert.equal(res.status, 400);
      assert.equal(res.json.ok, false);
    }

    const pollutedJson = '{"route":"/scan","body":{"__proto__":{"polluted":true},"constructor":{"prototype":{"evil":1}},"prototype":{"bad":2},"nested":{"__proto__":{"deep":true},"safe":"ok"},"list":[{"__proto__":{"arrPolluted":true},"v":1}]},"__proto__":{"topPolluted":true}}';
    const cleanRes = await fetchLocalRaw(rt.webPort, '/api/invoke', {
      method: 'POST',
      rawBody: pollutedJson,
      headers
    });
    assert.equal(cleanRes.status, 200);
    assert.equal(cleanRes.json.ok, true);
    assert.equal(({}).polluted, undefined);
    assert.equal(({}).topPolluted, undefined);
    assert.equal(({}).evil, undefined);
    assert.equal(receivedBodies.length, 1);
    const bodyArg = receivedBodies[0].body;
    assert.equal(Object.prototype.hasOwnProperty.call(bodyArg, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(bodyArg, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(bodyArg, 'prototype'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(bodyArg.nested, '__proto__'), false);
    assert.equal(bodyArg.nested.safe, 'ok');
    assert.equal(Object.prototype.hasOwnProperty.call(bodyArg.list[0], '__proto__'), false);
    assert.equal(bodyArg.list[0].v, 1);
  } finally {
    if (rt) await rt.shutdown({ disposeWindows: false });
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  }

  const dom = createMockSidecarDomForChoices(async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    if (url === '/api/snapshot') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            ok: true,
            version: '1.1.48',
            panelLanguage: 'zh-CN',
            isRtl: false,
            i18n: {},
            nativeBridgeState: { mountMode: 'dual', cdpConnected: true, injectedWindowCount: 1 },
            scan: { latest: { used: 1000, budget: 10000, percent: 10, model: 'Gemini' } },
            quota: { snapshot: { planTierName: 'Ultra', pools: [] } },
            accounts: { activeAccountEmail: 'elvis@example.com', accounts: [] },
            modules: { data: { modules: { proxy: { enabled: false, proxyUrl: '' } } } },
            cloudCodeContext: { enabled: false, running: false, savedEnabled: false, customModels: [] }
          };
        }
      };
    }
    if (url === '/api/custom-models') {
      if (body.detect) {
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              ok: true,
              entries: [
                { model: { id: 'detected-model-1', label: 'Detected 1', context: 128000, output: 8192, tools: true } }
              ]
            };
          }
        };
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            ok: true,
            presets,
            prices: {},
            connected: true,
            modelsEnabled: true,
            config: {
              enabled: true,
              providers: [
                {
                  id: 'official_openai',
                  preset: 'openai',
                  name: 'OpenAI',
                  protocol: 'responses',
                  baseUrl: 'https://api.openai.com/v1',
                  enabled: true,
                  models: [
                    {
                      id: 'gpt-5.4',
                      label: 'GPT-5.4',
                      slot: 1610,
                      context: 272000,
                      output: 32768,
                      enabled: true,
                      tools: true
                    }
                  ]
                }
              ]
            }
          };
        }
      };
    }
    return { ok: true, status: 200, async json() { return { ok: true }; } };
  });

  try {
    await new Promise((r) => setTimeout(r, 60));
    const openaiPane = dom.doc.querySelector('.cv-tab-pane[data-tab-key="openai"]');
    assert.ok(openaiPane);
    const autoDetectBtn = openaiPane.querySelector('[data-i18n="sidecar.cm.autoDetect"]');
    assert.ok(autoDetectBtn);
    autoDetectBtn.click();
    await new Promise((r) => setTimeout(r, 40));

    const choicesList = openaiPane.querySelector('.cv-choice');
    assert.ok(choicesList);
    assert.equal(choicesList.isConnected, true);

    choicesList.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, keyCode: 27 });
    assert.equal(choicesList.isConnected, true);

    choicesList.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 229 });
    assert.equal(choicesList.isConnected, true);

    choicesList.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
    assert.equal(choicesList.isConnected, false);
    assert.equal(dom.doc.activeElement, autoDetectBtn);
  } finally {
    dom.cleanup();
  }
});

test('R23-02.1: resolveRemoteSettingsCandidatePaths 与 readRemoteControlSettingsFlags 优先显式 stateDir 且损坏或缺字段时向后回退合并', async (t) => {
  const mcpEntry = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);
  const sandbox = makeTmpDir('ag-r23-mcp-settings-');
  t.after(() => {
    mcpEntry.clearRemoteControlSettingsCache();
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  const mockGlobalHome = path.join(sandbox, 'global-home');
  const globalAgDir = path.join(mockGlobalHome, '.gemini', 'antigravity');
  const explicitStateDir = path.join(sandbox, 'explicit-state');
  fs.mkdirSync(globalAgDir, { recursive: true });
  fs.mkdirSync(explicitStateDir, { recursive: true });

  const candidatesOptState = mcpEntry.resolveRemoteSettingsCandidatePaths(
    {},
    { stateDir: explicitStateDir, homeDir: mockGlobalHome }
  );
  assert.equal(candidatesOptState[0].filePath, path.join(explicitStateDir, 'custom_plan_v1.json'));
  assert.equal(candidatesOptState[1].filePath, path.join(explicitStateDir, 'settings.json'));
  assert.equal(candidatesOptState[2].filePath, path.join(globalAgDir, 'custom_plan_v1.json'));

  const candidatesEnvState = mcpEntry.resolveRemoteSettingsCandidatePaths(
    { AG_METER_STATE_DIR: explicitStateDir },
    { homeDir: mockGlobalHome }
  );
  assert.equal(candidatesEnvState[0].filePath, path.join(explicitStateDir, 'custom_plan_v1.json'));
  assert.equal(candidatesEnvState[1].filePath, path.join(explicitStateDir, 'settings.json'));
  assert.equal(candidatesEnvState[2].filePath, path.join(globalAgDir, 'custom_plan_v1.json'));

  fs.writeFileSync(path.join(globalAgDir, 'custom_plan_v1.json'), JSON.stringify({
    remoteControlMcpEnabled: false,
    remoteControlAllowSwitch: false
  }), 'utf8');
  fs.writeFileSync(path.join(explicitStateDir, 'custom_plan_v1.json'), JSON.stringify({
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: true
  }), 'utf8');

  mcpEntry.clearRemoteControlSettingsCache();
  const fromOptState = mcpEntry.readRemoteControlSettingsFlags(
    {},
    { stateDir: explicitStateDir, homeDir: mockGlobalHome }
  );
  assert.equal(fromOptState.remoteControlMcpEnabled, true);
  assert.equal(fromOptState.remoteControlAllowSwitch, true);

  mcpEntry.clearRemoteControlSettingsCache();
  const fromEnvState = mcpEntry.readRemoteControlSettingsFlags(
    { AG_METER_STATE_DIR: explicitStateDir },
    { homeDir: mockGlobalHome }
  );
  assert.equal(fromEnvState.remoteControlMcpEnabled, true);
  assert.equal(fromEnvState.remoteControlAllowSwitch, true);

  fs.writeFileSync(path.join(explicitStateDir, 'custom_plan_v1.json'), '{broken json', 'utf8');
  fs.writeFileSync(path.join(explicitStateDir, 'settings.json'), JSON.stringify({
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: false
  }), 'utf8');
  fs.writeFileSync(path.join(globalAgDir, 'custom_plan_v1.json'), JSON.stringify({
    remoteControlMcpEnabled: false,
    remoteControlAllowSwitch: true
  }), 'utf8');
  mcpEntry.clearRemoteControlSettingsCache();
  const corruptFallback = mcpEntry.readRemoteControlSettingsFlags(
    {},
    { stateDir: explicitStateDir, homeDir: mockGlobalHome }
  );
  assert.equal(corruptFallback.remoteControlMcpEnabled, true);
  assert.equal(corruptFallback.remoteControlAllowSwitch, false);
  assert.equal(corruptFallback.source, 'settings.json');

  fs.writeFileSync(path.join(explicitStateDir, 'custom_plan_v1.json'), JSON.stringify({
    planTier: 'ultra'
  }), 'utf8');
  fs.writeFileSync(path.join(explicitStateDir, 'settings.json'), JSON.stringify({
    remoteControlMcpEnabled: true
  }), 'utf8');
  fs.writeFileSync(path.join(globalAgDir, 'custom_plan_v1.json'), JSON.stringify({
    remoteControlMcpEnabled: false,
    remoteControlAllowSwitch: true
  }), 'utf8');
  mcpEntry.clearRemoteControlSettingsCache();
  const mergedFallback = mcpEntry.readRemoteControlSettingsFlags(
    {},
    { stateDir: explicitStateDir, homeDir: mockGlobalHome }
  );
  assert.equal(mergedFallback.remoteControlMcpEnabled, true);
  assert.equal(mergedFallback.remoteControlAllowSwitch, true);
  assert.equal(mergedFallback.source, 'settings.json');

  fs.writeFileSync(path.join(explicitStateDir, 'custom_plan_v1.json'), JSON.stringify({
    remoteControlMcpEnabled: false
  }), 'utf8');
  fs.writeFileSync(path.join(explicitStateDir, 'settings.json'), JSON.stringify({
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: true
  }), 'utf8');
  mcpEntry.clearRemoteControlSettingsCache();
  const explicitFalsePreserved = mcpEntry.readRemoteControlSettingsFlags(
    {},
    { stateDir: explicitStateDir, homeDir: mockGlobalHome }
  );
  assert.equal(explicitFalsePreserved.remoteControlMcpEnabled, false);
  assert.equal(explicitFalsePreserved.remoteControlAllowSwitch, true);
  assert.equal(explicitFalsePreserved.source, 'custom_plan_v1.json');
});

test('R23-02.2: drainBuffer 拦截拆包短分片 Content- 前缀等待定帧且绝不误回退为 ndjson', async () => {
  const mcpEntry = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);
  const input = new PassThrough();
  const outChunks = [];
  const output = new Writable({
    write(chunk, _enc, cb) {
      outChunks.push(chunk.toString('utf8'));
      cb();
    }
  });

  const transport = mcpEntry.createMcpEntryTransport({
    input,
    output,
    enableRemoteControl: false
  });

  try {
    const req1 = JSON.stringify({ jsonrpc: '2.0', id: 'frag-1', method: 'ping' });
    const len1 = Buffer.byteLength(req1, 'utf8');
    input.write('Con');
    input.write('tent-');
    input.write('Length');
    input.write(`: ${len1}\r\n`);
    input.write(`\r\n${req1}`);
    await transport.flush();

    const rawOut1 = outChunks.join('');
    assert.ok(rawOut1.startsWith('Content-Length: '));
    const frames1 = parseContentLengthFrames(rawOut1);
    assert.equal(frames1.length, 1);
    assert.equal(frames1[0].id, 'frag-1');
    assert.deepEqual(frames1[0].result, {});

    outChunks.length = 0;
    const req2 = JSON.stringify({ jsonrpc: '2.0', id: 'frag-2', method: 'ping' });
    const len2 = Buffer.byteLength(req2, 'utf8');
    input.write('content-');
    input.write('type: application/vscode-jsonrpc; charset=utf-8\r\n');
    input.write(`Content-Length: ${len2}\r\n\r\n${req2}`);
    await transport.flush();

    const rawOut2 = outChunks.join('');
    assert.ok(rawOut2.startsWith('Content-Length: '));
    const frames2 = parseContentLengthFrames(rawOut2);
    assert.equal(frames2.length, 1);
    assert.equal(frames2[0].id, 'frag-2');
    assert.deepEqual(frames2[0].result, {});
  } finally {
    transport.destroy();
    input.end();
  }
});

test('R23-02.3: processRawJson 异常分支兼容 JSON-RPC Batch 数组逐项返回 -32603 且脱敏不静默丢包', async () => {
  const mcpEntry = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);
  const input = new PassThrough();
  const outChunks = [];
  const output = new Writable({
    write(chunk, _enc, cb) {
      outChunks.push(chunk.toString('utf8'));
      cb();
    }
  });

  const transport = mcpEntry.createMcpEntryTransport({
    input,
    output,
    enableRemoteControl: true,
    remoteMcpModule: {
      async handleMcpJsonRpcMessage() {
        throw new Error('Upstream failed with sk-secret1234567890 for user@example.com');
      }
    }
  });

  try {
    const batchReq = JSON.stringify([
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_accounts_quota', arguments: {} } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 'batch-2', method: 'ping' },
      { jsonrpc: '2.0', id: 0, method: 'ping' },
      { jsonrpc: '2.0', id: null, method: 'ping' }
    ]);
    input.write(`Content-Length: ${Buffer.byteLength(batchReq, 'utf8')}\r\n\r\n${batchReq}`);
    await transport.flush();

    const frames = parseContentLengthFrames(outChunks.join(''));
    assert.equal(frames.length, 1);
    assert.equal(Array.isArray(frames[0]), true);
    assert.equal(frames[0].length, 3);
    assert.deepEqual(frames[0].map((item) => item.id), [1, 'batch-2', 0]);
    for (const item of frames[0]) {
      assert.equal(item.jsonrpc, '2.0');
      assert.equal(item.error.code, -32603);
      assert.equal(item.error.message.includes('sk-secret1234567890'), false);
      assert.equal(item.error.message.includes('user@example.com'), false);
      assert.match(item.error.message, /\[REDACTED\]/);
      assert.match(item.error.message, /\[REDACTED_EMAIL\]/);
    }

    outChunks.length = 0;
    const notifOnlyBatch = JSON.stringify([
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', method: 'notifications/cancelled' }
    ]);
    input.write(`Content-Length: ${Buffer.byteLength(notifOnlyBatch, 'utf8')}\r\n\r\n${notifOnlyBatch}`);
    await transport.flush();
    assert.equal(outChunks.join(''), '');
  } finally {
    transport.destroy();
    input.end();
  }
});
