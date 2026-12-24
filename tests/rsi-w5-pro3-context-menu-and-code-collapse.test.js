'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const AGContextMenuHub = require('../src/renderer/context-menu-hub');
const AGCodeBlockCollapse = require('../src/renderer/code-block-collapse');

const ROOT = path.join(__dirname, '..');

function createInteractiveMockDom(winOverrides = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let docActiveElement = null;

  function matchesSimpleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s.includes(',')) {
      return s.split(',').some((part) => matchesSimpleSelector(el, part));
    }
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) {
      const cls = String(el.className || '').split(/\s+/);
      return cls.includes(s.slice(1));
    }
    const attrOnly = s.match(/^\[([^=\]^$*]+)(?:([*^$]?=)"([^"]*)")?\]$/);
    if (attrOnly) {
      const val = el.getAttribute(attrOnly[1]);
      if (attrOnly[2] === undefined) return val !== null;
      if (val === null) return false;
      if (attrOnly[2] === '=') return val === attrOnly[3];
      if (attrOnly[2] === '^=') return val.startsWith(attrOnly[3]);
      if (attrOnly[2] === '*=') return val.includes(attrOnly[3]);
      if (attrOnly[2] === '$=') return val.endsWith(attrOnly[3]);
      return false;
    }
    const tagAttr = s.match(/^([a-zA-Z0-9_-]+)\[([^=\]^$*]+)(?:([*^$]?=)"([^"]*)")?\]$/);
    if (tagAttr) {
      if (el.tagName !== tagAttr[1].toUpperCase()) return false;
      const val = el.getAttribute(tagAttr[2]);
      if (tagAttr[3] === undefined) return val !== null;
      if (val === null) return false;
      if (tagAttr[3] === '=') return val === tagAttr[4];
      if (tagAttr[3] === '^=') return val.startsWith(tagAttr[4]);
      if (tagAttr[3] === '*=') return val.includes(tagAttr[4]);
      if (tagAttr[3] === '$=') return val.endsWith(tagAttr[4]);
      return false;
    }
    if (/^[a-zA-Z0-9_-]+$/.test(s)) {
      return el.tagName === s.toUpperCase();
    }
    return false;
  }

  function makeEl(tag, initialAttrs = {}) {
    const attrs = {};
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      style: {
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; }
      },
      textContent: '',
      value: '',
      disabled: false,
      hidden: false,
      parentNode: null,
      get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; },
      children,
      childNodes: children,
      get childElementCount() { return children.length; },
      get nextSibling() {
        if (!this.parentNode) return null;
        const sibs = this.parentNode.children;
        const idx = sibs.indexOf(this);
        return idx >= 0 && idx + 1 < sibs.length ? sibs[idx + 1] : null;
      },
      get nextElementSibling() { return this.nextSibling; },
      focusCount: 0,
      selectCount: 0,
      shadowRoot: null,
      host: null,
      activeElement: null,
      _rect: { left: 0, right: 200, top: 0, bottom: 32, width: 200, height: 32 },
      get isConnected() {
        let cur = this;
        let guard = 0;
        while (cur && guard < 64) {
          if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
          cur = cur.parentNode || cur.host || null;
          guard += 1;
        }
        return false;
      },
      getRootNode() {
        let cur = this;
        while (cur.parentNode) cur = cur.parentNode;
        return cur;
      },
      contains(target) {
        let cur = target;
        let guard = 0;
        while (cur && guard < 64) {
          if (cur === this) return true;
          cur = cur.parentNode || cur.host || null;
          guard += 1;
        }
        return false;
      },
      focus() {
        this.focusCount += 1;
        const root = this.getRootNode();
        if (root && root.host) {
          root.activeElement = this;
          docActiveElement = root.host;
        } else {
          docActiveElement = this;
        }
      },
      select() {
        this.selectCount += 1;
      },
      set innerHTML(val) {
        this._innerHTML = String(val || '');
        children.length = 0;
        if (this._innerHTML.includes('ag-cm-item-label')) {
          const lbl = makeEl('span');
          lbl.className = 'ag-cm-item-label';
          lbl.parentNode = this;
          children.push(lbl);
        }
      },
      get innerHTML() { return this._innerHTML || ''; },
      setAttribute(k, v) {
        attrs[String(k)] = String(v);
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
      },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, String(k)) ? attrs[String(k)] : null;
      },
      hasAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, String(k));
      },
      removeAttribute(k) {
        delete attrs[String(k)];
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode.children) {
          const prevIdx = child.parentNode.children.indexOf(child);
          if (prevIdx >= 0) child.parentNode.children.splice(prevIdx, 1);
        }
        child.parentNode = this;
        children.push(child);
        return child;
      },
      insertBefore(newNode, refNode) {
        if (!refNode) return this.appendChild(newNode);
        const idx = children.indexOf(refNode);
        newNode.parentNode = this;
        if (idx < 0) children.push(newNode);
        else children.splice(idx, 0, newNode);
        return newNode;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      remove() {
        if (this.parentNode && this.parentNode.children) {
          const idx = this.parentNode.children.indexOf(this);
          if (idx >= 0) this.parentNode.children.splice(idx, 1);
        }
        if (docActiveElement === this || this.contains(docActiveElement)) {
          docActiveElement = doc.body;
        }
        this.parentNode = null;
      },
      attachShadow() {
        const sr = makeEl('shadow-root');
        sr.nodeType = 11;
        sr.host = this;
        sr.parentNode = null;
        this.shadowRoot = sr;
        return sr;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(type, ev = {}) {
        const payload = {
          target: ev.target || this,
          key: ev.key,
          shiftKey: Boolean(ev.shiftKey),
          isComposing: Boolean(ev.isComposing),
          keyCode: ev.keyCode || 0,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.propagationStopped = true; },
          composedPath() {
            const pathArr = [];
            let cur = payload.target;
            let guard = 0;
            while (cur && guard < 64) {
              pathArr.push(cur);
              cur = cur.parentNode || cur.host || null;
              guard += 1;
            }
            return pathArr;
          },
          ...ev
        };
        for (const fn of [...(listeners.get(type) || [])]) {
          fn(payload);
        }
        return payload;
      },
      click() {
        return this.dispatchEvent('click', { target: this });
      },
      getBoundingClientRect() {
        return { ...this._rect };
      },
      matches(sel) {
        return matchesSimpleSelector(this, sel);
      },
      closest(sel) {
        let cur = this;
        let guard = 0;
        while (cur && guard < 64) {
          if (matchesSimpleSelector(cur, sel)) return cur;
          cur = cur.parentElement;
          guard += 1;
        }
        return null;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of (node.children || [])) {
            if (matchesSimpleSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    for (const [k, v] of Object.entries(initialAttrs)) {
      el.setAttribute(k, v);
    }
    return el;
  }

  const documentElement = makeEl('html');
  const head = makeEl('head');
  const body = makeEl('body');
  documentElement.appendChild(head);
  documentElement.appendChild(body);
  docActiveElement = body;

  const doc = {
    documentElement,
    head,
    body,
    hidden: false,
    visibilityState: 'visible',
    get activeElement() { return docActiveElement; },
    set activeElement(v) { docActiveElement = v; },
    createElement(tag) { return makeEl(tag); },
    getElementById(id) {
      const walk = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of (node.children || [])) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(documentElement);
    },
    querySelector(sel) { return documentElement.querySelector(sel); },
    querySelectorAll(sel) { return documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(type, ev = {}) {
      const payload = {
        target: ev.target || docActiveElement || body,
        key: ev.key,
        shiftKey: Boolean(ev.shiftKey),
        isComposing: Boolean(ev.isComposing),
        keyCode: ev.keyCode || 0,
        button: ev.button || 0,
        clientX: ev.clientX || 0,
        clientY: ev.clientY || 0,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        composedPath() {
          const pathArr = [];
          let cur = payload.target;
          let guard = 0;
          while (cur && guard < 64) {
            pathArr.push(cur);
            cur = cur.parentNode || cur.host || null;
            guard += 1;
          }
          return pathArr;
        },
        ...ev
      };
      for (const fn of [...(docListeners.get(type) || [])]) {
        fn(payload);
      }
      return payload;
    }
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    location: { href: 'http://localhost/chat/1' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    ...winOverrides
  };

  return { doc, win, makeEl };
}

function makeNativePre(doc, parent, lineCount, prefix = 'line') {
  const pre = doc.createElement('pre');
  const surface = doc.createElement('div');
  surface.className = 'md-code-surface';
  const block = doc.createElement('div');
  block.className = 'code-block';
  for (let i = 1; i <= lineCount; i += 1) {
    const line = doc.createElement('div');
    line.className = 'code-line';
    const content = doc.createElement('span');
    content.className = 'line-content';
    content.textContent = `${prefix} ${i}`;
    line.appendChild(content);
    block.appendChild(line);
  }
  surface.appendChild(block);
  pre.appendChild(surface);
  if (parent) parent.appendChild(pre);
  return { pre, surface, block };
}

function findBrowser() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].filter(Boolean);
  return candidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || null;
}

async function runInChromium(html, routes = {}) {
  const browserPath = findBrowser();
  if (!browserPath) return { skipped: true };

  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    if (reqPath === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(routes, reqPath)) {
      const entry = routes[reqPath];
      res.writeHead(200, { 'Content-Type': entry.contentType || 'application/javascript; charset=utf-8' });
      res.end(entry.body);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-rsi-w5-pro3-'));
  let cdpProc = null;
  try {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--window-size=1280,900',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=0',
      `http://127.0.0.1:${port}/`
    ];
    cdpProc = spawn(browserPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let wsUrl = '';
    const deadline = Date.now() + 15000;
    await new Promise((resolve, reject) => {
      let stderrBuf = '';
      const onData = (chunk) => {
        stderrBuf += chunk.toString('utf8');
        const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          wsUrl = m[1];
          cleanup();
          resolve();
        }
      };
      const onExit = (code) => {
        cleanup();
        reject(new Error(`Browser exited early (${code}): ${stderrBuf.slice(0, 400)}`));
      };
      const timer = setInterval(() => {
        if (Date.now() > deadline) {
          cleanup();
          reject(new Error(`Timed out waiting for DevTools URL: ${stderrBuf.slice(0, 400)}`));
        }
      }, 100);
      const cleanup = () => {
        clearInterval(timer);
        cdpProc.stderr?.off('data', onData);
        cdpProc.off('exit', onExit);
      };
      cdpProc.stderr?.on('data', onData);
      cdpProc.on('exit', onExit);
    });

    const dbgPort = new URL(wsUrl).port;
    let pageTarget = null;
    for (let i = 0; i < 40; i += 1) {
      const list = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dbgPort}/json`, (r) => {
          let buf = '';
          r.on('data', (d) => { buf += d.toString('utf8'); });
          r.on('end', () => { try { resolve(JSON.parse(buf)); } catch (e) { reject(e); } });
        }).on('error', reject);
      });
      pageTarget = (Array.isArray(list) ? list : []).find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`));
      if (pageTarget?.webSocketDebuggerUrl) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'Expected Chromium page target');

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    let rpcId = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || '{}'));
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
        else p.resolve(msg.result);
      }
    });
    const cdpCall = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++rpcId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evalVal = async (expression) => {
      const r = await cdpCall('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r?.exceptionDetails) throw new Error(r.exceptionDetails.text || 'JS eval error');
      return r?.result?.value;
    };
    try {
      await cdpCall('Runtime.enable');
      for (let i = 0; i < 120; i += 1) {
        const state = await evalVal('({ done: Boolean(window.__TEST_DONE__), err: window.__TEST_ERROR__ || null })');
        if (state?.err) throw new Error(`Page error: ${state.err}`);
        if (state?.done) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      const result = await evalVal('window.__TEST_RESULT__');
      return { skipped: false, result };
    } finally {
      try { ws.close(); } catch { }
    }
  } finally {
    if (cdpProc) {
      try { cdpProc.kill('SIGKILL'); } catch { }
    }
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
}

test('R5-05.1: computeSubmenuPlacement aligns trigger row vertically and offsets vertically below/above trigger row on ultra-narrow viewports', () => {
  const narrowWin = { innerWidth: 320, innerHeight: 700 };
  const narrowBelow = AGContextMenuHub.computeSubmenuPlacement(
    { left: 60, right: 260, top: 100, bottom: 132 },
    196,
    280,
    narrowWin,
    8
  );
  assert.equal(narrowBelow.narrowFallback, true);
  assert.equal(narrowBelow.flippedY, false);
  assert.ok(narrowBelow.top >= 136, `Expected submenu below trigger row (bottom=132), got top=${narrowBelow.top}`);
  assert.ok(narrowBelow.left >= 8 && narrowBelow.left + 196 <= 320 - 8);
  assert.ok(narrowBelow.top + 280 <= 700 - 8);

  const narrowAbove = AGContextMenuHub.computeSubmenuPlacement(
    { left: 60, right: 260, top: 550, bottom: 582 },
    196,
    280,
    narrowWin,
    8
  );
  assert.equal(narrowAbove.narrowFallback, true);
  assert.equal(narrowAbove.flippedY, true);
  assert.ok(narrowAbove.top + 280 <= 546, `Expected submenu above trigger row (top=550), got bottom=${narrowAbove.top + 280}`);
  assert.ok(narrowAbove.top >= 8);

  const { doc, win } = createInteractiveMockDom({ innerWidth: 1280, innerHeight: 800 });
  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', 'conv-r505');
  const titleEl = doc.createElement('span');
  titleEl.setAttribute('data-testid', 'conversation-title');
  titleEl.textContent = 'Session R505';
  row.appendChild(titleEl);
  doc.body.appendChild(row);

  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    sidebarContextMenuMode: 'enhanced',
    getSessionStatus: () => 'in_progress'
  });
  hub.start();

  doc.dispatchEvent('contextmenu', { target: titleEl, clientX: 100, clientY: 120 });
  const host = hub.getMenuHost();
  assert.ok(host && host.shadowRoot);
  const menuEl = host.shadowRoot.querySelector('.ag-cm-menu');
  const triggerEl = host.shadowRoot.querySelector('[data-testid="ag-cm-set-status-trigger"]');
  menuEl._rect = { left: 100, right: 310, top: 120, bottom: 260, width: 210, height: 140 };
  triggerEl._rect = { left: 106, right: 304, top: 188, bottom: 218, width: 198, height: 30 };

  triggerEl.dispatchEvent('mouseenter', { target: triggerEl });
  const submenuEl = host.shadowRoot.querySelector('.ag-cm-submenu');
  assert.ok(submenuEl);
  assert.equal(submenuEl.style.left, '314px');
  assert.equal(submenuEl.style.top, '188px');

  hub.closeMenu();
  win.innerWidth = 320;
  win.innerHeight = 700;
  doc.dispatchEvent('contextmenu', { target: titleEl, clientX: 60, clientY: 100 });
  const narrowHost = hub.getMenuHost();
  const narrowMenu = narrowHost.shadowRoot.querySelector('.ag-cm-menu');
  const narrowTrigger = narrowHost.shadowRoot.querySelector('[data-testid="ag-cm-set-status-trigger"]');
  narrowMenu._rect = { left: 60, right: 260, top: 100, bottom: 220, width: 200, height: 120 };
  narrowTrigger._rect = { left: 66, right: 254, top: 106, bottom: 136, width: 188, height: 30 };
  narrowTrigger.dispatchEvent('mouseenter', { target: narrowTrigger });
  const narrowSub = narrowHost.shadowRoot.querySelector('.ag-cm-submenu');
  assert.ok(narrowSub);
  const narrowSubTop = Number.parseInt(narrowSub.style.top, 10);
  assert.ok(narrowSubTop >= 140, `Expected submenu to offset below narrow trigger row (bottom=136), got ${narrowSubTop}`);

  hub.dispose();
});

test('R5-05.2: Tab inside open context menu closes menu and restores focus to previous element', () => {
  const { doc, win } = createInteractiveMockDom();
  const triggerBtn = doc.createElement('button');
  doc.body.appendChild(triggerBtn);
  triggerBtn.focus();
  const beforeFocusCount = triggerBtn.focusCount;

  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', 'conv-tab');
  const titleEl = doc.createElement('span');
  titleEl.setAttribute('data-testid', 'conversation-title');
  titleEl.textContent = 'Tab Session';
  row.appendChild(titleEl);
  doc.body.appendChild(row);

  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    sidebarContextMenuMode: 'enhanced'
  });
  hub.start();

  doc.dispatchEvent('contextmenu', { target: titleEl, clientX: 120, clientY: 120 });
  assert.equal(hub.isMenuOpen(), true);

  const tabEv = doc.dispatchEvent('keydown', { key: 'Tab' });
  assert.equal(tabEv.defaultPrevented, true);
  assert.equal(hub.isMenuOpen(), false);
  assert.equal(doc.activeElement, triggerBtn);
  assert.equal(triggerBtn.focusCount, beforeFocusCount + 1);

  hub.dispose();
});

test('R5-05.3: showShadowDialog provides focus rings, traps Tab/Shift+Tab inside Shadow DOM, and restores focus on close', async () => {
  const { doc, win } = createInteractiveMockDom();
  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'tab-file-tree-sidebar');
  sidebar.setAttribute('data-workspace-root', 'D:/repo');
  const treeRow = doc.createElement('div');
  treeRow.setAttribute('role', 'treeitem');
  treeRow.setAttribute('data-file-path', 'D:/repo/app.js');
  treeRow.textContent = 'app.js';
  sidebar.appendChild(treeRow);
  doc.body.appendChild(sidebar);
  treeRow.focus();

  const fsOps = [];
  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    workspaceFileTreeContextMenuEnabled: true,
    onWorkspaceFs: async (payload) => {
      if (payload.action === 'verifyPath') {
        return { ok: true, realPath: payload.path, isDirectory: false, relativePath: 'app.js', workspaceRoot: 'D:/repo', protected: false };
      }
      fsOps.push(payload);
      return { ok: true };
    }
  });
  hub.start();

  doc.dispatchEvent('contextmenu', { target: treeRow, clientX: 120, clientY: 160 });
  await new Promise((r) => setTimeout(r, 20));
  const renameMenuItem = hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-tree-rename"]');
  assert.ok(renameMenuItem);
  renameMenuItem.click();

  const modalHost = hub.getModalHost();
  assert.ok(modalHost && modalHost.shadowRoot);
  const styleEl = modalHost.shadowRoot.querySelector('style');
  assert.ok(styleEl.textContent.includes('button:focus-visible'));
  assert.ok(styleEl.textContent.includes('button.danger:focus-visible'));
  assert.ok(styleEl.textContent.includes('input:focus, input:focus-visible { outline: none;'));

  const sr = modalHost.shadowRoot;
  const inp = sr.querySelector('[data-testid="ag-cm-dialog-input"]');
  const cancelBtn = sr.querySelector('[data-testid="ag-cm-dialog-cancel"]');
  const okBtn = sr.querySelector('[data-testid="ag-cm-dialog-ok"]');
  assert.equal(sr.activeElement, inp);

  const t1 = doc.dispatchEvent('keydown', { key: 'Tab', target: inp });
  assert.equal(t1.defaultPrevented, true);
  assert.equal(sr.activeElement, cancelBtn);

  doc.dispatchEvent('keydown', { key: 'Tab', target: cancelBtn });
  assert.equal(sr.activeElement, okBtn);

  doc.dispatchEvent('keydown', { key: 'Tab', target: okBtn });
  assert.equal(sr.activeElement, inp);

  doc.dispatchEvent('keydown', { key: 'Tab', shiftKey: true, target: inp });
  assert.equal(sr.activeElement, okBtn);

  doc.dispatchEvent('keydown', { key: 'Tab', shiftKey: true, target: okBtn });
  assert.equal(sr.activeElement, cancelBtn);

  const beforeRestoreCount = treeRow.focusCount;
  doc.dispatchEvent('keydown', { key: 'Escape', target: cancelBtn });
  assert.equal(hub.getModalHost(), null);
  assert.equal(doc.activeElement, treeRow);
  assert.equal(treeRow.focusCount, beforeRestoreCount + 1);

  doc.dispatchEvent('contextmenu', { target: treeRow, clientX: 120, clientY: 160 });
  await new Promise((r) => setTimeout(r, 20));
  const trashMenuItem = hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-tree-trash"]');
  assert.ok(trashMenuItem);
  trashMenuItem.click();

  const trashModal = hub.getModalHost();
  assert.ok(trashModal && trashModal.shadowRoot);
  const trashSr = trashModal.shadowRoot;
  const trashCancel = trashSr.querySelector('[data-testid="ag-cm-dialog-cancel"]');
  const trashOk = trashSr.querySelector('[data-testid="ag-cm-dialog-ok"]');
  assert.equal(trashSr.activeElement, trashCancel);

  doc.dispatchEvent('keydown', { key: 'Enter', target: trashCancel });
  assert.equal(hub.getModalHost(), null);
  assert.equal(fsOps.length, 0);
  assert.equal(doc.activeElement, treeRow);

  doc.dispatchEvent('contextmenu', { target: treeRow, clientX: 120, clientY: 160 });
  await new Promise((r) => setTimeout(r, 20));
  hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-tree-trash"]').click();
  const trashModal2 = hub.getModalHost();
  const trashSr2 = trashModal2.shadowRoot;
  const trashCancel2 = trashSr2.querySelector('[data-testid="ag-cm-dialog-cancel"]');
  const trashOk2 = trashSr2.querySelector('[data-testid="ag-cm-dialog-ok"]');
  doc.dispatchEvent('keydown', { key: 'Tab', target: trashCancel2 });
  assert.equal(trashSr2.activeElement, trashOk2);
  doc.dispatchEvent('keydown', { key: 'Enter', target: trashOk2 });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fsOps.length, 1);
  assert.equal(fsOps[0].action, 'trash');
  assert.equal(hub.getModalHost(), null);
  assert.equal(doc.activeElement, treeRow);

  hub.dispose();
});

test('R5-05.4: showHtmlGuardBanner focuses primary action button initially and restores focus on close', async () => {
  const { doc, win } = createInteractiveMockDom();
  const msg = doc.createElement('div');
  msg.setAttribute('data-testid', 'agent-response');
  const htmlLink = doc.createElement('a');
  htmlLink.setAttribute('href', 'file:///D:/repo/huge.html');
  htmlLink.textContent = 'huge.html';
  msg.appendChild(htmlLink);
  doc.body.appendChild(msg);
  htmlLink.focus();

  const hubWithAux = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    localHtmlGuardEnabled: true,
    onProbeLocalHtml: async () => ({ ok: true, isHtml: true, risky: true, sizeBytes: 409600 }),
    onOpenInAuxTab: async () => ({ ok: true }),
    onOpenLocalFile: async () => ({ ok: true })
  });
  hubWithAux.start();

  doc.dispatchEvent('click', { target: htmlLink, button: 0 });
  await new Promise((r) => setTimeout(r, 20));

  const guardHost1 = hubWithAux.getHtmlGuardHost();
  assert.ok(guardHost1 && guardHost1.shadowRoot);
  const safeBtn = guardHost1.shadowRoot.querySelector('[data-testid="ag-html-guard-safe-render"]');
  assert.ok(safeBtn);
  assert.equal(guardHost1.shadowRoot.activeElement, safeBtn);

  const linkFocusBefore = htmlLink.focusCount;
  doc.dispatchEvent('keydown', { key: 'Escape' });
  assert.equal(hubWithAux.getHtmlGuardHost(), null);
  assert.equal(doc.activeElement, htmlLink);
  assert.equal(htmlLink.focusCount, linkFocusBefore + 1);
  hubWithAux.dispose();

  const hubNoAux = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    localHtmlGuardEnabled: true,
    onProbeLocalHtml: async () => ({ ok: true, isHtml: true, risky: true, sizeBytes: 409600 }),
    onOpenLocalFile: async () => ({ ok: true })
  });
  hubNoAux.start();
  htmlLink.focus();

  doc.dispatchEvent('click', { target: htmlLink, button: 0 });
  await new Promise((r) => setTimeout(r, 20));

  const guardHost2 = hubNoAux.getHtmlGuardHost();
  assert.ok(guardHost2 && guardHost2.shadowRoot);
  const browserBtn = guardHost2.shadowRoot.querySelector('[data-testid="ag-html-guard-open-browser"]');
  assert.ok(browserBtn);
  assert.equal(guardHost2.shadowRoot.activeElement, browserBtn);

  const dismissBtn = guardHost2.shadowRoot.querySelector('[data-testid="ag-html-guard-dismiss"]');
  const linkFocusBefore2 = htmlLink.focusCount;
  dismissBtn.click();
  assert.equal(hubNoAux.getHtmlGuardHost(), null);
  assert.equal(doc.activeElement, htmlLink);
  assert.equal(htmlLink.focusCount, linkFocusBefore2 + 1);
  hubNoAux.dispose();
});

test('R5-06.1: streaming direct insertion of nested <pre> detaches collapsed ancestor <pre> without double-bar clipping', async () => {
  let mutationCb = null;
  class FakeMutationObserver {
    constructor(cb) { mutationCb = cb; }
    observe() {}
    disconnect() {}
  }

  const { doc, win } = createInteractiveMockDom({ MutationObserver: FakeMutationObserver });
  const chat = doc.createElement('main');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);

  const outerPre = doc.createElement('pre');
  const outerCode = doc.createElement('code');
  outerCode.textContent = Array.from({ length: 20 }, (_, i) => `outer line ${i + 1}`).join('\n');
  outerPre.appendChild(outerCode);
  chat.appendChild(outerPre);

  const ctrl = AGCodeBlockCollapse.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
  });
  ctrl.start();

  assert.equal(outerPre.getAttribute(AGCodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(outerPre.nextElementSibling?.getAttribute?.(AGCodeBlockCollapse.CODE_COLLAPSE_BAR_ATTR), 'true');
  assert.equal(ctrl.getStats().barMapSize, 1);

  const innerWrap = doc.createElement('div');
  outerPre.appendChild(innerWrap);
  const { pre: innerPre } = makeNativePre(doc, innerWrap, 22, 'inner');
  mutationCb([{ target: innerWrap, type: 'childList', addedNodes: [innerPre], removedNodes: [] }]);

  await new Promise((r) => setTimeout(r, 260));

  assert.equal(outerPre.getAttribute(AGCodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), null);
  assert.equal(outerPre.getAttribute('data-ag-code-collapse-enhanced'), null);
  assert.notEqual(outerPre.nextElementSibling?.getAttribute?.(AGCodeBlockCollapse.CODE_COLLAPSE_BAR_ATTR), 'true');
  assert.equal(innerPre.getAttribute(AGCodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(innerPre.nextElementSibling?.getAttribute?.(AGCodeBlockCollapse.CODE_COLLAPSE_BAR_ATTR), 'true');
  assert.equal(ctrl.getStats().barMapSize, 1);

  const { pre: deepestPre } = makeNativePre(doc, innerPre, 18, 'deepest');
  mutationCb([{ target: innerPre, type: 'childList', addedNodes: [deepestPre], removedNodes: [] }]);

  await new Promise((r) => setTimeout(r, 260));

  assert.equal(outerPre.getAttribute(AGCodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), null);
  assert.equal(innerPre.getAttribute(AGCodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), null);
  assert.notEqual(innerPre.nextElementSibling?.getAttribute?.(AGCodeBlockCollapse.CODE_COLLAPSE_BAR_ATTR), 'true');
  assert.equal(deepestPre.getAttribute(AGCodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(deepestPre.nextElementSibling?.getAttribute?.(AGCodeBlockCollapse.CODE_COLLAPSE_BAR_ATTR), 'true');
  assert.equal(ctrl.getStats().barMapSize, 1);

  ctrl.dispose();
});

test('R5-06.2: copy feedback uses managed timer Map to prevent rapid-click race, stale async writes, and leaks on detachBar/dispose', async () => {
  const realSetTimeout = global.setTimeout;
  const realClearTimeout = global.clearTimeout;
  const scheduled = [];
  const clearedIds = [];
  let nextFakeId = 9000;

  global.setTimeout = (fn, delay, ...args) => {
    if (delay === 1500) {
      const id = ++nextFakeId;
      const entry = { id, fn: () => fn(...args), delay, cleared: false, fired: false };
      scheduled.push(entry);
      return id;
    }
    return realSetTimeout(fn, delay, ...args);
  };
  global.clearTimeout = (id) => {
    const hit = scheduled.find((item) => item.id === id);
    if (hit) {
      hit.cleared = true;
      clearedIds.push(id);
      return;
    }
    return realClearTimeout(id);
  };

  try {
    const { doc, win } = createInteractiveMockDom();
    const chat = doc.createElement('main');
    chat.setAttribute('data-testid', 'conversation-view');
    doc.body.appendChild(chat);
    const { pre } = makeNativePre(doc, chat, 20, 'copytest');

    const pendingResolvers = [];
    const ctrl = AGCodeBlockCollapse.createCodeBlockCollapseController({
      document: doc,
      window: win,
      lang: 'zh-CN',
      prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
      copyText: () => new Promise((resolve) => { pendingResolvers.push(resolve); })
    });
    ctrl.start();

    const bar = pre.nextElementSibling;
    const copyBtn = bar.querySelector('button[data-ag-cc-action="copy"]');
    assert.ok(copyBtn);

    copyBtn.click();
    pendingResolvers.shift()(true);
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(copyBtn.textContent, '已复制');
    assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), 'true');
    assert.equal(ctrl.getStats().copyFeedbackTimerCount, 1);
    const firstTimer = scheduled[0];
    assert.ok(firstTimer);

    copyBtn.click();
    assert.equal(firstTimer.cleared, true);
    assert.equal(ctrl.getStats().copyFeedbackTimerCount, 0);

    copyBtn.click();
    const slowFirst = pendingResolvers.shift();
    const fastSecond = pendingResolvers.shift();
    fastSecond(true);
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(ctrl.getStats().copyFeedbackTimerCount, 1);
    const secondTimer = scheduled[1];
    assert.ok(secondTimer && secondTimer.cleared === false);

    slowFirst(false);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(copyBtn.textContent, '已复制');
    assert.equal(scheduled.length, 2);

    firstTimer.fn();
    assert.equal(copyBtn.textContent, '已复制');

    secondTimer.fn();
    assert.equal(copyBtn.textContent, '复制');
    assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), null);
    assert.equal(ctrl.getStats().copyFeedbackTimerCount, 0);

    copyBtn.click();
    pendingResolvers.shift()(true);
    await Promise.resolve();
    await Promise.resolve();
    const thirdTimer = scheduled[2];
    assert.equal(ctrl.getStats().copyFeedbackTimerCount, 1);

    const nestedPre = doc.createElement('pre');
    pre.appendChild(nestedPre);
    ctrl.scanOnce({ force: true });
    assert.equal(thirdTimer.cleared, true);
    assert.equal(ctrl.getStats().copyFeedbackTimerCount, 0);
    copyBtn.textContent = 'sentinel';
    thirdTimer.fn();
    assert.equal(copyBtn.textContent, 'sentinel');

    const { pre: pre2 } = makeNativePre(doc, chat, 20, 'dispose-check');
    ctrl.scanOnce({ force: true });
    const bar2 = pre2.nextElementSibling;
    const copyBtn2 = bar2.querySelector('button[data-ag-cc-action="copy"]');
    copyBtn2.click();
    pendingResolvers.shift()(true);
    await Promise.resolve();
    await Promise.resolve();
    const fourthTimer = scheduled[3];
    assert.equal(ctrl.getStats().copyFeedbackTimerCount, 1);

    ctrl.dispose();
    assert.equal(fourthTimer.cleared, true);
    assert.equal(ctrl.getStats().copyFeedbackTimerCount, 0);
  } finally {
    global.setTimeout = realSetTimeout;
    global.clearTimeout = realClearTimeout;
  }
});

test('R5-05 & R5-06 Chromium E2E: submenu vertical trigger alignment, Shadow dialog Tab trap + focus restore, HTML guard focus, and streaming nested pre detach', async (t) => {
  const cmSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-menu-hub.js'), 'utf8');
  const ccSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>RSI W5 Pro3 E2E</title>
<style>
  html, body { margin: 0; padding: 16px; background: #1e222a; color: #e5e7eb; font-family: system-ui, sans-serif; }
  .code-block { line-height: 22px; font-size: 14px; }
  .code-line { height: 22px; white-space: pre; }
</style>
</head>
<body>
  <button id="outer-focus-btn" type="button">Outer Focus Anchor</button>
  <div data-testid="tab-file-tree-sidebar" data-workspace-root="D:/repo">
    <div id="tree-row" role="treeitem" tabindex="0" data-file-path="D:/repo/demo.ts">demo.ts</div>
  </div>
  <div data-testid="agent-response">
    <a id="risky-html-link" href="file:///D:/repo/big.html" tabindex="0">big.html</a>
  </div>
  <main data-testid="conversation-view">
    <pre id="stream-outer-pre"></pre>
  </main>
  <script src="/context-menu-hub.js"></script>
  <script src="/code-block-collapse.js"></script>
  <script>
    (async function () {
      try {
        const treeRow = document.getElementById('tree-row');
        const htmlLink = document.getElementById('risky-html-link');
        const hub = window.AGContextMenuHub.createContextMenuHub({
          document,
          window,
          lang: 'zh-CN',
          theme: 'dark',
          workspaceFileTreeContextMenuEnabled: true,
          localHtmlGuardEnabled: true,
          onWorkspaceFs: async () => ({ ok: true }),
          onProbeLocalHtml: async () => ({ ok: true, isHtml: true, risky: true, sizeBytes: 512000 }),
          onOpenInAuxTab: async () => ({ ok: true }),
          onOpenLocalFile: async () => ({ ok: true })
        });
        hub.start();

        treeRow.focus();
        treeRow.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 }));
        await new Promise((r) => setTimeout(r, 40));
        const menuOpenBeforeTab = hub.isMenuOpen();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
        const menuOpenAfterTab = hub.isMenuOpen();
        const focusRestoredAfterMenuTab = document.activeElement === treeRow;

        treeRow.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 }));
        await new Promise((r) => setTimeout(r, 40));
        hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-tree-rename"]').click();
        await new Promise((r) => setTimeout(r, 30));
        const modalSr = hub.getModalHost().shadowRoot;
        const inp = modalSr.querySelector('[data-testid="ag-cm-dialog-input"]');
        const cancelBtn = modalSr.querySelector('[data-testid="ag-cm-dialog-cancel"]');
        const okBtn = modalSr.querySelector('[data-testid="ag-cm-dialog-ok"]');
        const dialogInitFocusedInput = modalSr.activeElement === inp;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
        const tab1Focus = modalSr.activeElement === cancelBtn;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
        const tab2Focus = modalSr.activeElement === okBtn;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
        const tabWrapFocus = modalSr.activeElement === inp;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
        const shiftTabWrapFocus = modalSr.activeElement === okBtn;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        const dialogClosedOnEsc = hub.getModalHost() === null;
        const focusRestoredAfterDialog = document.activeElement === treeRow;

        htmlLink.focus();
        htmlLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        await new Promise((r) => setTimeout(r, 40));
        const guardSr = hub.getHtmlGuardHost().shadowRoot;
        const guardSafeBtn = guardSr.querySelector('[data-testid="ag-html-guard-safe-render"]');
        const guardPrimaryFocused = guardSr.activeElement === guardSafeBtn;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        const guardClosedOnEsc = hub.getHtmlGuardHost() === null;
        const focusRestoredAfterGuard = document.activeElement === htmlLink;
        hub.dispose();

        const outerPre = document.getElementById('stream-outer-pre');
        const outerCode = document.createElement('code');
        outerCode.textContent = Array.from({ length: 20 }, (_, i) => 'outer ' + (i + 1)).join('\\n');
        outerPre.appendChild(outerCode);
        const ccCtrl = window.AGCodeBlockCollapse.createCodeBlockCollapseController({
          document,
          window,
          lang: 'zh-CN',
          prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
          copyText: () => true
        });
        ccCtrl.start();
        await new Promise((r) => setTimeout(r, 60));
        const outerCollapsedBefore = outerPre.getAttribute('data-ag-code-collapsed') === 'true';

        const innerPre = document.createElement('pre');
        const surface = document.createElement('div');
        surface.className = 'md-code-surface';
        const cb = document.createElement('div');
        cb.className = 'code-block';
        for (let i = 1; i <= 24; i += 1) {
          const line = document.createElement('div');
          line.className = 'code-line';
          line.textContent = 'inner line ' + i;
          cb.appendChild(line);
        }
        surface.appendChild(cb);
        innerPre.appendChild(surface);
        outerPre.appendChild(innerPre);
        await new Promise((r) => setTimeout(r, 420));

        const outerCollapsedAfter = outerPre.getAttribute('data-ag-code-collapsed');
        const outerHasBarAfter = outerPre.nextElementSibling?.getAttribute?.('data-ag-code-collapse-bar') === 'true';
        const innerCollapsedAfter = innerPre.getAttribute('data-ag-code-collapsed') === 'true';
        const innerBar = innerPre.nextElementSibling;
        innerBar?.querySelector?.('button[data-ag-cc-action="toggle"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const innerExpandedHeight = cb.getBoundingClientRect().height;
        ccCtrl.dispose();

        window.__TEST_RESULT__ = {
          menuOpenBeforeTab,
          menuOpenAfterTab,
          focusRestoredAfterMenuTab,
          dialogInitFocusedInput,
          tab1Focus,
          tab2Focus,
          tabWrapFocus,
          shiftTabWrapFocus,
          dialogClosedOnEsc,
          focusRestoredAfterDialog,
          guardPrimaryFocused,
          guardClosedOnEsc,
          focusRestoredAfterGuard,
          outerCollapsedBefore,
          outerCollapsedAfter,
          outerHasBarAfter,
          innerCollapsedAfter,
          innerExpandedHeight
        };
        window.__TEST_DONE__ = true;
      } catch (err) {
        window.__TEST_ERROR__ = String(err && err.stack || err);
        window.__TEST_DONE__ = true;
      }
    })();
  </script>
</body>
</html>`;

  const res = await runInChromium(html, {
    '/context-menu-hub.js': { body: cmSrc, contentType: 'application/javascript; charset=utf-8' },
    '/code-block-collapse.js': { body: ccSrc, contentType: 'application/javascript; charset=utf-8' }
  });
  if (res.skipped) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const r = res.result;
  assert.ok(r);
  assert.equal(r.menuOpenBeforeTab, true);
  assert.equal(r.menuOpenAfterTab, false);
  assert.equal(r.focusRestoredAfterMenuTab, true);
  assert.equal(r.dialogInitFocusedInput, true);
  assert.equal(r.tab1Focus, true);
  assert.equal(r.tab2Focus, true);
  assert.equal(r.tabWrapFocus, true);
  assert.equal(r.shiftTabWrapFocus, true);
  assert.equal(r.dialogClosedOnEsc, true);
  assert.equal(r.focusRestoredAfterDialog, true);
  assert.equal(r.guardPrimaryFocused, true);
  assert.equal(r.guardClosedOnEsc, true);
  assert.equal(r.focusRestoredAfterGuard, true);
  assert.equal(r.outerCollapsedBefore, true);
  assert.equal(r.outerCollapsedAfter, null);
  assert.equal(r.outerHasBarAfter, false);
  assert.equal(r.innerCollapsedAfter, true);
  assert.ok(r.innerExpandedHeight >= 500, `Expected expanded inner block >= 500px, got ${r.innerExpandedHeight}`);
});
