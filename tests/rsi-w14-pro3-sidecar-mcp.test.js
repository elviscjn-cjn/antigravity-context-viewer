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

function fetchLocalJson(port, reqPath, { method = 'GET', body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: {
        ...(payload !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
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
    if (payload !== null) req.end(payload);
    else req.end();
  });
}

function createMockSidecarDom(fetchHandler) {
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
    get value() {
      return this._value;
    }
    set value(v) {
      this._value = String(v ?? '');
    }
    get id() {
      return this.attributes.get('id') || '';
    }
    set id(v) {
      this.setAttribute('id', String(v || ''));
    }
    get className() {
      return this.classList._toString();
    }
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
    get firstChild() {
      return this.children[0] || null;
    }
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
      if (this.parentElement) {
        this.parentElement.removeChild(this);
      }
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
    querySelectorAll(selector) {
      return querySelectorAllFrom(this, selector);
    }
    querySelector(selector) {
      return querySelectorAllFrom(this, selector)[0] || null;
    }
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
      const comb = tok.combinator;
      if (comb === '>') {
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
      if (groups.some((g) => matchesCompoundChain(root, el, g))) {
        out.push(el);
      }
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
    querySelectorAll(sel) {
      return querySelectorAllFrom(this.documentElement, sel);
    },
    querySelector(sel) {
      return querySelectorAllFrom(this.documentElement, sel)[0] || null;
    },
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
    intervals,
    timeouts,
    triggerPollTick() {
      for (const h of intervals) {
        if (!h.cleared) h.fn();
      }
    },
    cleanup() {
      for (const h of intervals) h.cleared = true;
      for (const h of timeouts) {
        h.cleared = true;
        if (h._real) clearTimeout(h._real);
      }
    }
  };
}

test('R14-05.1: readRemoteControlSettingsFlags 按 AG_DIR -> ~/.gemini/antigravity -> stateDir 优先级读取配置', async (t) => {
  const mcpEntry = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);
  const sandbox = makeTmpDir('ag-r14-mcp-flags-');
  t.after(() => {
    mcpEntry.clearRemoteControlSettingsCache();
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  const agDir = path.join(sandbox, 'custom-ag-dir');
  const fakeHome = path.join(sandbox, 'fake-home');
  const homeAgDir = path.join(fakeHome, '.gemini', 'antigravity');
  const stateDir = path.join(sandbox, 'state-dir');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(homeAgDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  fs.writeFileSync(path.join(stateDir, 'custom_plan_v1.json'), JSON.stringify({
    remoteControlMcpEnabled: false,
    remoteControlAllowSwitch: false
  }), 'utf8');
  fs.writeFileSync(path.join(homeAgDir, 'custom_plan_v1.json'), JSON.stringify({
    uiPreferences: {
      remoteControlMcpEnabled: true,
      remoteControlAllowSwitch: false
    }
  }), 'utf8');
  fs.writeFileSync(path.join(agDir, 'custom_plan_v1.json'), JSON.stringify({
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: true
  }), 'utf8');

  mcpEntry.clearRemoteControlSettingsCache();
  const fromAgDir = mcpEntry.readRemoteControlSettingsFlags(
    { AG_DIR: agDir, USERPROFILE: fakeHome, AG_METER_STATE_DIR: stateDir },
    {}
  );
  assert.equal(fromAgDir.remoteControlMcpEnabled, true);
  assert.equal(fromAgDir.remoteControlAllowSwitch, true);
  assert.equal(fromAgDir.source, 'custom_plan_v1.json');

  const fromHome = mcpEntry.readRemoteControlSettingsFlags(
    { USERPROFILE: fakeHome, AG_METER_STATE_DIR: stateDir },
    {}
  );
  assert.equal(fromHome.remoteControlMcpEnabled, true);
  assert.equal(fromHome.remoteControlAllowSwitch, false);
  assert.equal(mcpEntry.isRemoteControlMcpEnabled({ USERPROFILE: fakeHome, AG_METER_STATE_DIR: stateDir }, []), true);
  assert.equal(mcpEntry.isRemoteSwitchAllowed({ USERPROFILE: fakeHome, AG_METER_STATE_DIR: stateDir }, []), false);

  fs.unlinkSync(path.join(homeAgDir, 'custom_plan_v1.json'));
  fs.writeFileSync(path.join(stateDir, 'custom_plan_v1.json'), JSON.stringify({
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: true
  }), 'utf8');
  mcpEntry.clearRemoteControlSettingsCache();
  const fromStateFallback = mcpEntry.readRemoteControlSettingsFlags(
    { USERPROFILE: fakeHome, AG_METER_STATE_DIR: stateDir },
    {}
  );
  assert.equal(fromStateFallback.remoteControlMcpEnabled, true);
  assert.equal(fromStateFallback.remoteControlAllowSwitch, true);
  assert.equal(fromStateFallback.source, 'custom_plan_v1.json');

  fs.unlinkSync(path.join(stateDir, 'custom_plan_v1.json'));
  fs.writeFileSync(path.join(stateDir, 'settings.json'), JSON.stringify({
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: false
  }), 'utf8');
  mcpEntry.clearRemoteControlSettingsCache();
  const fromLegacySettings = mcpEntry.readRemoteControlSettingsFlags(
    { USERPROFILE: fakeHome, AG_METER_STATE_DIR: stateDir },
    {}
  );
  assert.equal(fromLegacySettings.remoteControlMcpEnabled, true);
  assert.equal(fromLegacySettings.remoteControlAllowSwitch, false);
  assert.equal(fromLegacySettings.source, 'settings.json');
});

test('R14-05.2: createMcpEntryTransport 精确丢弃超大 Content-Length 剩余分片并恢复后续合法帧且拦截非安全整数长度', async () => {
  const mcpEntry = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);
  const input = new PassThrough();
  const outChunks = [];
  const output = new Writable({
    write(chunk, _enc, cb) {
      outChunks.push(chunk.toString('utf8'));
      cb();
    }
  });

  const maxFrameBytes = 4096;
  const transport = mcpEntry.createMcpEntryTransport({
    input,
    output,
    maxFrameBytes,
    enableRemoteControl: false
  });

  try {
    const decoyFragment = '{"jsonrpc":"2.0","method":"decoy"}\nContent-Length: 10\r\n\r\n{"x":1}\n';
    const hugeBody = decoyFragment.repeat(Math.ceil((maxFrameBytes * 3) / decoyFragment.length));
    const hugeLen = Buffer.byteLength(hugeBody, 'utf8');
    assert.ok(hugeLen > maxFrameBytes * 2);

    const validReq = JSON.stringify({ jsonrpc: '2.0', id: 'after-oversized-1', method: 'ping' });
    const validFrame = `Content-Length: ${Buffer.byteLength(validReq, 'utf8')}\r\n\r\n${validReq}`;
    const bodyBuf = Buffer.from(hugeBody, 'utf8');
    const hdrBuf = Buffer.from(`Content-Length: ${hugeLen}\r\n\r\n`, 'ascii');

    input.write(Buffer.concat([hdrBuf, bodyBuf.subarray(0, 1200)]));
    input.write(bodyBuf.subarray(1200, 4800));
    input.write(bodyBuf.subarray(4800, 8200));
    input.write(Buffer.concat([bodyBuf.subarray(8200), Buffer.from(validFrame, 'utf8')]));
    await transport.flush();

    const frames1 = parseContentLengthFrames(outChunks.join(''));
    assert.equal(frames1.length, 2);
    assert.equal(frames1[0].error.code, -32600);
    assert.match(frames1[0].error.message, /Payload exceeds maximum frame size/i);
    assert.equal(frames1[1].id, 'after-oversized-1');
    assert.deepEqual(frames1[1].result, {});

    outChunks.length = 0;
    const secondReq = JSON.stringify({ jsonrpc: '2.0', id: 'after-single-chunk-oversized', method: 'ping' });
    const secondFrame = `Content-Length: ${Buffer.byteLength(secondReq, 'utf8')}\r\n\r\n${secondReq}`;
    input.write(Buffer.concat([hdrBuf, bodyBuf, Buffer.from(secondFrame, 'utf8')]));
    await transport.flush();

    const frames2 = parseContentLengthFrames(outChunks.join(''));
    assert.equal(frames2.length, 2);
    assert.equal(frames2[0].error.code, -32600);
    assert.match(frames2[0].error.message, /Payload exceeds maximum frame size/i);
    assert.equal(frames2[1].id, 'after-single-chunk-oversized');
    assert.deepEqual(frames2[1].result, {});

    outChunks.length = 0;
    input.write('Content-Length: 999999999999999999999999999\r\n\r\n{}');
    await transport.flush();
    const overflowFrames = parseContentLengthFrames(outChunks.join(''));
    assert.equal(overflowFrames.length, 1);
    assert.equal(overflowFrames[0].error.code, -32600);
    assert.match(overflowFrames[0].error.message, /Invalid Content-Length header/i);
  } finally {
    transport.destroy();
    input.end();
  }
});

test('R14-05.3: createMcpReadSingleFlightCache 默认有界 maxEntries=64 并按 LRU 淘汰最久未用条目', async () => {
  const mcpEntry = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);

  const defaultCache = mcpEntry.createMcpReadSingleFlightCache();
  assert.equal(defaultCache.getStats().maxEntries, 64);

  let fakeNow = 1000;
  const cache = mcpEntry.createMcpReadSingleFlightCache({
    windowMs: 5000,
    maxEntries: 3,
    now: () => fakeNow
  });

  let loads = 0;
  const loadKey = (k) => cache.run(k, async () => {
    loads += 1;
    return `${k}#${loads}`;
  });

  const v1 = await loadKey('k1');
  const v2 = await loadKey('k2');
  const v3 = await loadKey('k3');
  assert.equal(v1, 'k1#1');
  assert.equal(v2, 'k2#2');
  assert.equal(v3, 'k3#3');
  assert.equal(cache.getStats().cacheSize, 3);

  fakeNow = 1500;
  assert.equal(await loadKey('k1'), 'k1#1');
  assert.equal(cache.getStats().cacheHits, 1);

  const v4 = await loadKey('k4');
  assert.equal(v4, 'k4#4');
  assert.equal(cache.getStats().cacheSize, 3);
  assert.equal(cache.getStats().evictions, 1);

  assert.equal(await loadKey('k1'), 'k1#1');
  assert.equal(await loadKey('k3'), 'k3#3');
  assert.equal(await loadKey('k4'), 'k4#4');
  const reloadedK2 = await loadKey('k2');
  assert.equal(reloadedK2, 'k2#5');
  assert.equal(cache.getStats().evictions, 2);
});

test('R14-06.1 + Issue #551: Sidecar 完整补齐 8 条 community-auth 路由与 gemini-reset-status 只读清洗委托及测试态零外网请求', async () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  for (const route of [
    '/api/community-auth-start',
    '/community-auth-start',
    '/api/community-auth-poll',
    '/community-auth-poll',
    '/api/community-auth-cancel',
    '/community-auth-cancel',
    '/api/community-auth-disconnect',
    '/community-auth-disconnect',
    '/api/gemini-reset-status',
    '/gemini-reset-status'
  ]) {
    assert.ok(mainSrc.includes(`'${route}'`), `main.mjs 必须注册路由 ${route}`);
  }

  const mainMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  assert.equal(mainMod.ALLOWED_SIDECAR_INVOKE_ROUTES.has('/gemini-reset-status'), true);

  const prevTestMode = process.env.AG_METER_TEST_MODE;
  const origFetch = globalThis.fetch;
  let realFetchCalls = 0;
  globalThis.fetch = async () => {
    realFetchCalls += 1;
    throw new Error('unexpected_network_access_in_test_mode');
  };
  process.env.AG_METER_TEST_MODE = '1';

  const invokeCalls = [];
  const mockEmbeddedHost = {
    port: 49901,
    cdpBridgeMgr: { closeAll() {}, async syncPages() {} },
    setWindowCount() {},
    registerOrigin() {},
    getLiveInfo() { return { port: 49901 }; },
    async stop() {},
    async invokeLocal(route, body) {
      invokeCalls.push({ route, body });
      return { ok: true, route, echoed: body || {} };
    }
  };

  let rtOffline = null;
  let rtDelegate = null;
  try {
    mainMod.clearGeminiResetStatusFallbackCache();
    rtOffline = await mainMod.bootNativeSidecarRuntime({
      forceStandalone: true,
      standalonePort: 0,
      skipAutoLauncherSync: true,
      embeddedHost: mockEmbeddedHost
    });
    const authHeaders = { 'x-sidecar-token': rtOffline.standaloneToken };

    const authRoutes = [
      ['/api/community-auth-start', '/community-auth-start'],
      ['/community-auth-start', '/community-auth-start'],
      ['/api/community-auth-poll', '/community-auth-poll'],
      ['/community-auth-poll', '/community-auth-poll'],
      ['/api/community-auth-cancel', '/community-auth-cancel'],
      ['/community-auth-cancel', '/community-auth-cancel'],
      ['/api/community-auth-disconnect', '/community-auth-disconnect'],
      ['/community-auth-disconnect', '/community-auth-disconnect']
    ];
    for (const [reqPath, expectedTarget] of authRoutes) {
      const getDenied = await fetchLocalJson(rtOffline.webPort, reqPath, { method: 'GET', headers: authHeaders });
      assert.equal(getDenied.status, 405);
      const postRes = await fetchLocalJson(rtOffline.webPort, reqPath, {
        method: 'POST',
        body: { sessionId: 'sess-1' },
        headers: authHeaders
      });
      assert.equal(postRes.status, 200);
      assert.equal(postRes.json.ok, true);
      assert.equal(postRes.json.route, expectedTarget);
    }
    assert.equal(invokeCalls.length, 8);

    for (const resetPath of ['/api/gemini-reset-status', '/gemini-reset-status']) {
      const getRes = await fetchLocalJson(rtOffline.webPort, resetPath, { method: 'GET', headers: authHeaders });
      assert.equal(getRes.status, 200);
      assert.equal(getRes.json.ok, true);
      assert.equal(getRes.json.source, 'test_mode_offline');
      const postRes = await fetchLocalJson(rtOffline.webPort, resetPath, { method: 'POST', body: {}, headers: authHeaders });
      assert.equal(postRes.status, 200);
      assert.equal(postRes.json.ok, true);
    }
    const invokeResetRes = await fetchLocalJson(rtOffline.webPort, '/api/invoke', {
      method: 'POST',
      body: { route: '/gemini-reset-status', body: {} },
      headers: authHeaders
    });
    assert.equal(invokeResetRes.status, 200);
    assert.equal(invokeResetRes.json.ok, true);
    assert.equal(realFetchCalls, 0);

    let delegateCalls = 0;
    rtDelegate = await mainMod.bootNativeSidecarRuntime({
      forceStandalone: true,
      standalonePort: 0,
      skipAutoLauncherSync: true,
      embeddedHost: mockEmbeddedHost,
      readSingleFlightWindowMs: 500,
      fetchGeminiResetAnnouncementStatus: async ({ force }) => {
        delegateCalls += 1;
        return {
          ok: true,
          source: 'live_host_delegate',
          status: 'announced',
          active: true,
          title: '<b>Reset Window Notice</b>',
          summary: '<script>alert(1)</script>Weekly reset shifted',
          url: 'javascript:alert(1)',
          announcements: [
            {
              title: '<i>Update</i>',
              summary: 'Quota refreshes cleanly',
              url: 'https://discuss.ai.google.dev/t/example'
            }
          ],
          fetchedAt: force ? 2000 : 1000
        };
      }
    });
    const dHeaders = { 'x-sidecar-token': rtDelegate.standaloneToken };
    const [d1, d2] = await Promise.all([
      fetchLocalJson(rtDelegate.webPort, '/api/gemini-reset-status', { method: 'GET', headers: dHeaders }),
      fetchLocalJson(rtDelegate.webPort, '/gemini-reset-status', { method: 'GET', headers: dHeaders })
    ]);
    assert.equal(d1.status, 200);
    assert.equal(d2.status, 200);
    assert.equal(delegateCalls, 1);
    assert.equal(d1.json.title, 'Reset Window Notice');
    assert.equal(d1.json.summary.includes('<script>'), false);
    assert.equal(d1.json.url, 'https://discuss.ai.google.dev/t/example');

    const dForce = await fetchLocalJson(rtDelegate.webPort, '/api/gemini-reset-status', {
      method: 'POST',
      body: { force: true },
      headers: dHeaders
    });
    assert.equal(dForce.status, 200);
    assert.equal(delegateCalls, 2);
    assert.equal(dForce.json.fetchedAt, 2000);
    assert.equal(realFetchCalls, 0);
  } finally {
    if (rtOffline) await rtOffline.shutdown({ disposeWindows: false });
    if (rtDelegate) await rtDelegate.shutdown({ disposeWindows: false });
    globalThis.fetch = origFetch;
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  }
});

test('R14-06.2: runDualModePollCycle 与 extractConversationIdFromTargetUrl 优先解析双栏 ?focused=<uuid> 再回退单 UUID', async () => {
  const mainMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  const leftId = '11111111-2222-3333-4444-555555555555';
  const rightId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const singleId = '99999999-8888-7777-6666-555555555555';

  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/c/${leftId}+${rightId}?focused=${rightId}`),
    rightId
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/c/${leftId}+${rightId}?focused=not-a-uuid`),
    ''
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/c/${singleId}?tab=main`),
    singleId
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/cascade/${singleId}`),
    singleId
  );
  assert.equal(
    mainMod.extractConversationIdFromTargetUrl(`http://127.0.0.1:41234/chat/${singleId}/details`),
    singleId
  );

  const prevTestMode = process.env.AG_METER_TEST_MODE;
  const prevConvEnv = process.env.ANTIGRAVITY_CONVERSATION_ID;
  process.env.AG_METER_TEST_MODE = '1';
  delete process.env.ANTIGRAVITY_CONVERSATION_ID;
  const mockEmbeddedHost = {
    port: 49902,
    cdpBridgeMgr: { closeAll() {}, async syncPages() {} },
    setWindowCount() {},
    registerOrigin() {},
    getLiveInfo() { return { port: 49902 }; },
    async stop() {},
    async invokeLocal(route) {
      if (route === '/scan') return { ok: true, data: { conversation: rightId } };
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
            id: 'page-split-1',
            type: 'page',
            url: `http://127.0.0.1:41234/c/${leftId}+${rightId}?focused=${rightId}`,
            webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1'
          }
        ],
        allTargets: []
      }),
      _reinjectMissingCdpPages: async () => ({ reinjected: false, report: { injectedCount: 1, failedCount: 0 } })
    });

    await rt.runDualModePollCycle();
    const snap = await rt.dispatchPanelApi('/api/snapshot', {});
    assert.equal(snap.conversationId, rightId);
  } finally {
    if (rt) await rt.shutdown({ disposeWindows: false });
    if (prevConvEnv === undefined) delete process.env.ANTIGRAVITY_CONVERSATION_ID;
    else process.env.ANTIGRAVITY_CONVERSATION_ID = prevConvEnv;
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  }
});

test('R14-06.3: sidecar-ui 飞行写防护、草稿删除清理 removed、恢复原始 Model ID 清空 upstreamId 与 Tab 键盘导航', async () => {
  const { presets } = require('../lib/provider-catalog');

  let resolveSlowSave = null;
  let snapshotCallCount = 0;
  let lastSavedModelsPayload = null;
  let currentMountMode = 'dual';

  const makeSnap = (mode) => ({
    ok: true,
    version: '1.1.40',
    panelLanguage: 'zh-CN',
    isRtl: false,
    i18n: {
      'sidecar.sidebarOnly': '仅侧边栏',
      'sidecar.enableHostUi': '开启主界面',
      'sidecar.switchSidebarOnly': '切回仅侧边栏',
      'sidecar.hostMounted': '已挂载 · {n}'
    },
    nativeBridgeState: { mountMode: mode, cdpConnected: true, injectedWindowCount: 1 },
    scan: { latest: { used: 1000, budget: 10000, percent: 10, model: 'Gemini' } },
    quota: { snapshot: { planTierName: 'Ultra', pools: [] } },
    accounts: { activeAccountEmail: 'elvis@example.com', accounts: [] },
    modules: { data: { modules: { proxy: { enabled: false, proxyUrl: '' } } } },
    cloudCodeContext: { enabled: false, running: false, savedEnabled: false, customModels: [] }
  });

  const initialCustomModels = {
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
              upstreamId: 'gpt-5.4-alias-old',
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

  const dom = createMockSidecarDom(async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    if (url === '/api/snapshot') {
      snapshotCallCount += 1;
      return {
        ok: true,
        status: 200,
        async json() { return makeSnap(currentMountMode); }
      };
    }
    if (url === '/api/mount-mode') {
      return await new Promise((resolve) => {
        resolveSlowSave = () => {
          currentMountMode = body.mode;
          resolve({
            ok: true,
            status: 200,
            async json() { return { ok: true, mode: body.mode, mountMode: body.mode }; }
          });
        };
      });
    }
    if (url === '/api/custom-models') {
      if (body.save) {
        lastSavedModelsPayload = body.save;
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              ...initialCustomModels,
              config: { enabled: body.save.enabled, providers: body.save.providers }
            };
          }
        };
      }
      return {
        ok: true,
        status: 200,
        async json() { return initialCustomModels; }
      };
    }
    return { ok: true, status: 200, async json() { return { ok: true }; } };
  });

  try {
    await new Promise((r) => setTimeout(r, 60));

    const testApi = dom.win.__AG_SIDECAR_UI_TEST__;
    assert.ok(testApi);
    const snapBefore = snapshotCallCount;
    const epochBefore = testApi.getSyncState().mutationEpoch;

    const toggleDualBtn = dom.doc.getElementById('ag-sc-toggle-dual');
    toggleDualBtn.click();
    await new Promise((r) => setTimeout(r, 15));

    const stateDuringSave = testApi.getSyncState();
    assert.equal(stateDuringSave.activeMutations, 1);
    assert.equal(stateDuringSave.mutationEpoch, epochBefore + 1);

    dom.triggerPollTick();
    const skippedRes = await testApi.refreshSnapshot({ bypassCache: false, manualQuota: false });
    assert.equal(skippedRes, false);
    assert.equal(snapshotCallCount, snapBefore);

    assert.equal(typeof resolveSlowSave, 'function');
    resolveSlowSave();
    await new Promise((r) => setTimeout(r, 40));

    const stateAfterSave = testApi.getSyncState();
    assert.equal(stateAfterSave.activeMutations, 0);
    assert.equal(stateAfterSave.mutationEpoch, epochBefore + 2);
    assert.equal(dom.doc.getElementById('ag-sc-mode-pill').textContent, '仅侧边栏');

    const tabs = dom.doc.querySelectorAll('#cv-provider-tabs .cv-tab-pill');
    assert.ok(tabs.length >= 2);
    const activeTabsInit = tabs.filter((t) => t.tabIndex === 0);
    assert.equal(activeTabsInit.length, 1);
    const firstActiveIdx = tabs.indexOf(activeTabsInit[0]);
    const expectedNextIdx = (firstActiveIdx + 1) % tabs.length;

    tabs[firstActiveIdx].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
    assert.equal(tabs[expectedNextIdx].tabIndex, 0);
    assert.equal(tabs[expectedNextIdx].getAttribute('aria-selected'), 'true');
    assert.equal(tabs[firstActiveIdx].tabIndex, -1);
    assert.equal(dom.doc.activeElement, tabs[expectedNextIdx]);

    tabs[expectedNextIdx].dispatchEvent({ type: 'keydown', key: 'ArrowLeft' });
    assert.equal(tabs[firstActiveIdx].tabIndex, 0);
    assert.equal(tabs[firstActiveIdx].getAttribute('aria-selected'), 'true');
    assert.equal(dom.doc.activeElement, tabs[firstActiveIdx]);

    const customTab = tabs.find((t) => t.dataset.tabTarget === 'custom');
    assert.ok(customTab);
    customTab.click();
    const addCustomBtn = dom.doc.querySelectorAll('[data-i18n="sidecar.cm.addCustomProvider"]')[0];
    assert.ok(addCustomBtn);
    addCustomBtn.click();

    const customPane = dom.doc.querySelector('.cv-tab-pane[data-tab-key="custom"]');
    const draftCard = customPane.querySelector('[data-destination]');
    assert.ok(draftCard);
    const addModelBtn = draftCard.querySelector('[data-i18n="sidecar.cm.manualAddModel"]');
    assert.ok(addModelBtn);
    addModelBtn.click();
    const removeModelBtn = draftCard.querySelector('[data-i18n="sidecar.cm.removeModel"]');
    assert.ok(removeModelBtn);
    removeModelBtn.click();
    assert.equal(testApi.getSyncState().removedDraftCount, 1);

    const removeDraftBtn = draftCard.querySelector('[data-i18n="sidecar.cm.removeDraft"]');
    assert.ok(removeDraftBtn);
    removeDraftBtn.click();
    assert.equal(testApi.getSyncState().removedDraftCount, 0);

    const openaiPane = dom.doc.querySelector('.cv-tab-pane[data-tab-key="openai"]');
    const modelRow = openaiPane.querySelector('.cv-model-card');
    assert.ok(modelRow);
    assert.equal(modelRow.dataset.originalId, 'gpt-5.4');
    assert.equal(modelRow.dataset.upstreamId, 'gpt-5.4-alias-old');
    const modelIdInput = modelRow.querySelector('[name="id"]');
    assert.equal(modelIdInput.value, 'gpt-5.4-alias-old');

    modelIdInput.value = 'gpt-5.4';
    modelRow.dispatchEvent({ type: 'input', target: modelIdInput });
    assert.equal(modelRow.dataset.upstreamId, undefined);

    const saveBtn = dom.doc.getElementById('cv-save-btn');
    saveBtn.click();
    await new Promise((r) => setTimeout(r, 40));

    assert.ok(lastSavedModelsPayload);
    const savedOpenai = lastSavedModelsPayload.providers.find((p) => p.id === 'official_openai');
    assert.ok(savedOpenai);
    const savedModel = savedOpenai.models[0];
    assert.equal(savedModel.id, 'gpt-5.4');
    assert.equal(Object.prototype.hasOwnProperty.call(savedModel, 'upstreamId'), false);
  } finally {
    dom.cleanup();
  }
});
