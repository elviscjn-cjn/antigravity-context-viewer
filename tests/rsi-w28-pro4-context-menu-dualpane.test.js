'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const AGContextMenuHub = require('../src/renderer/context-menu-hub');
const fileReveal = require('../lib/meter-file-reveal');

function makeTmpDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  });
  return dir;
}

function createDualPaneMockDom() {
  const docListeners = new Map();
  const winListeners = new Map();
  const observers = [];
  let docActiveElement = null;
  let previewHeaderQueryCount = 0;

  function matchesSimpleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s.includes(',')) return s.split(',').some((part) => matchesSimpleSelector(el, part));
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return String(el.className || '').split(/\s+/).includes(s.slice(1));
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
    if (/^[a-zA-Z0-9_-]+$/.test(s)) return el.tagName === s.toUpperCase();
    return false;
  }

  function makeEl(tag, initialAttrs = {}) {
    const attrs = {};
    const listeners = new Map();
    const children = [];
    let _innerHtml = '';
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      type: '',
      value: '',
      textContent: '',
      hidden: false,
      disabled: false,
      isConnected: true,
      parentElement: null,
      children,
      shadowRoot: null,
      closestCalls: 0,
      convClosestCalls: 0,
      style: {
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; },
        getPropertyValue(k) { return this[k] || ''; }
      },
      get childElementCount() { return children.length; },
      get innerHTML() { return _innerHtml; },
      set innerHTML(v) {
        _innerHtml = String(v || '');
        if (!_innerHtml) children.length = 0;
      },
      setAttribute(k, v) {
        const s = String(v);
        attrs[k] = s;
        if (k === 'id') el.id = s;
        if (k === 'class') el.className = s;
      },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
      removeAttribute(k) { delete attrs[k]; },
      appendChild(child) {
        child.parentElement = el;
        children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        child.parentElement = el;
        const idx = children.indexOf(ref);
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      remove() {
        el.isConnected = false;
        if (el.parentElement) {
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
          el.parentElement = null;
        }
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) {
        return matchesSimpleSelector(el, sel);
      },
      closest(sel) {
        el.closestCalls += 1;
        if (String(sel || '').includes('conversation-view') || String(sel || '').includes('autoscroll-viewport')) {
          el.convClosestCalls += 1;
        }
        let cur = el;
        while (cur) {
          if (matchesSimpleSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (root) => {
          for (const c of root.children) {
            if (matchesSimpleSelector(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      dispatchEvent(ev) {
        const eventObj = {
          target: el,
          defaultPrevented: false,
          propagationStopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.propagationStopped = true; },
          ...ev
        };
        for (const fn of [...(listeners.get(eventObj.type) || [])]) {
          fn(eventObj);
        }
        return eventObj;
      },
      focus() {
        docActiveElement = el;
        if (el._ownerShadow) el._ownerShadow.activeElement = el;
      },
      select() {},
      getBoundingClientRect() {
        return { left: 20, top: 20, right: 220, bottom: 52, width: 200, height: 32 };
      },
      attachShadow() {
        const sr = makeEl('#shadow');
        sr.activeElement = null;
        const origAppend = sr.appendChild;
        const tagShadow = (node) => {
          node._ownerShadow = sr;
          for (const c of node.children || []) tagShadow(c);
        };
        sr.appendChild = (child) => {
          tagShadow(child);
          return origAppend(child);
        };
        el.shadowRoot = sr;
        return sr;
      }
    };
    for (const [k, v] of Object.entries(initialAttrs)) {
      el.setAttribute(k, v);
    }
    return el;
  }

  const documentElement = makeEl('html');
  const body = makeEl('body');
  documentElement.appendChild(body);

  const doc = {
    documentElement,
    body,
    hidden: false,
    get activeElement() { return docActiveElement; },
    createElement: (tag) => makeEl(tag),
    getElementById(id) {
      return body.querySelector(`#${id}`) || documentElement.querySelector(`#${id}`);
    },
    querySelectorAll(sel) {
      if (String(sel || '').includes('file-preview-header')) previewHeaderQueryCount += 1;
      return body.querySelectorAll(sel);
    },
    querySelector(sel) {
      if (String(sel || '').includes('file-preview-header')) previewHeaderQueryCount += 1;
      return body.querySelector(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!docListeners.has(type)) return;
      docListeners.set(type, docListeners.get(type).filter((f) => f !== fn));
    },
    dispatchEvent(type, ev = {}) {
      const eventObj = {
        type,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...ev
      };
      for (const fn of [...(docListeners.get(type) || [])]) {
        fn(eventObj);
      }
      return eventObj;
    }
  };

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.disconnected = false;
      observers.push(this);
    }
    observe() {}
    disconnect() {
      this.disconnected = true;
    }
    trigger(records) {
      if (!this.disconnected) this._cb(records, this);
    }
  }

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    MutationObserver: MockMutationObserver,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!winListeners.has(type)) return;
      winListeners.set(type, winListeners.get(type).filter((f) => f !== fn));
    }
  };

  return {
    doc,
    win,
    makeEl,
    observers,
    getPreviewHeaderQueryCount: () => previewHeaderQueryCount,
    resetPreviewHeaderQueryCount: () => { previewHeaderQueryCount = 0; }
  };
}

test('R28-07.1: previewObserver Set cache skips dual-pane 120Hz streaming mutations with zero preview rescans and prunes disconnected panes', async () => {
  const { doc, win, makeEl, observers, getPreviewHeaderQueryCount, resetPreviewHeaderQueryCount } = createDualPaneMockDom();

  const leftConv = makeEl('div', { 'data-testid': 'conversation-view' });
  const leftPara = makeEl('p');
  leftConv.appendChild(leftPara);
  doc.body.appendChild(leftConv);

  const rightViewport = makeEl('div', { 'data-testid': 'autoscroll-viewport' });
  const rightPara = makeEl('p');
  rightViewport.appendChild(rightPara);
  doc.body.appendChild(rightViewport);

  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    lang: 'en',
    fileLinkContextMenuEnabled: true,
    onOpenLocalFile: async () => ({ ok: true }),
    onRevealLocalFile: async () => ({ ok: true })
  });
  hub.start();

  assert.equal(observers.length, 1);
  resetPreviewHeaderQueryCount();
  leftPara.closestCalls = 0;
  rightPara.closestCalls = 0;
  leftPara.convClosestCalls = 0;
  rightPara.convClosestCalls = 0;

  for (let frame = 0; frame < 120; frame += 1) {
    const leftTok = makeEl('span');
    leftTok.textContent = `L${frame}`;
    leftPara.appendChild(leftTok);

    const rightTok = makeEl('span');
    rightTok.textContent = `R${frame}`;
    rightPara.appendChild(rightTok);

    observers[0].trigger([
      { target: leftPara, addedNodes: [leftTok], type: 'childList' },
      { target: rightPara, addedNodes: [rightTok], type: 'childList' }
    ]);
  }

  await new Promise((r) => setTimeout(r, 200));
  assert.equal(getPreviewHeaderQueryCount(), 0);
  assert.equal(leftPara.convClosestCalls, 0);
  assert.equal(rightPara.convClosestCalls, 0);

  const latePane = makeEl('div', { 'data-testid': 'autoscroll-viewport' });
  const latePara = makeEl('p');
  latePane.appendChild(latePara);
  doc.body.appendChild(latePane);

  for (let i = 0; i < 30; i += 1) {
    const tok = makeEl('span');
    latePara.appendChild(tok);
    observers[0].trigger([{ target: latePara, addedNodes: [tok], type: 'childList' }]);
  }
  await new Promise((r) => setTimeout(r, 180));
  assert.equal(getPreviewHeaderQueryCount(), 0);
  assert.equal(latePara.convClosestCalls, 1);

  rightViewport.remove();
  const replacementPane = makeEl('div', { 'data-testid': 'conversation-view' });
  const replacementPara = makeEl('p');
  replacementPane.appendChild(replacementPara);
  doc.body.appendChild(replacementPane);
  const repTok = makeEl('span');
  replacementPara.appendChild(repTok);
  observers[0].trigger([{ target: replacementPara, addedNodes: [repTok], type: 'childList' }]);
  await new Promise((r) => setTimeout(r, 180));
  assert.equal(getPreviewHeaderQueryCount(), 0);

  const externalHdr = makeEl('div', {
    'data-testid': 'file-preview-header',
    'data-file-path': 'D:\\ws\\sample.ts'
  });
  doc.body.appendChild(externalHdr);
  observers[0].trigger([{ target: doc.body, addedNodes: [externalHdr], type: 'childList' }]);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(getPreviewHeaderQueryCount() >= 1);
  assert.ok(externalHdr.querySelector('[data-ag-file-preview-actions="true"]'));

  hub.dispose();
});

test('R28-07.2: IME composing Escape does not close workspace create/rename modal or HTML guard banner', async () => {
  const { doc, win, makeEl } = createDualPaneMockDom();

  const sidebar = makeEl('section', { 'data-testid': 'tab-file-tree-sidebar' });
  const fileRow = makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\ws\\app.ts' });
  const fileIcon = makeEl('span', { 'data-testid': 'file-tree-node-icon' });
  const fileLabel = makeEl('span');
  fileLabel.textContent = 'app.ts';
  fileRow.appendChild(fileIcon);
  fileRow.appendChild(fileLabel);
  sidebar.appendChild(fileRow);

  const htmlLink = makeEl('a', { href: 'file:///D:/ws/heavy.html' });
  htmlLink.textContent = 'heavy.html';
  const convView = makeEl('main', { 'data-testid': 'conversation-view' });
  convView.appendChild(htmlLink);
  doc.body.appendChild(sidebar);
  doc.body.appendChild(convView);

  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    platform: 'win32',
    lang: 'en',
    localHtmlGuardEnabled: true,
    workspaceFileTreeContextMenuEnabled: true,
    onProbeLocalHtml: async () => ({ ok: true, isHtml: true, risky: true, sizeBytes: 409600 }),
    onWorkspaceFs: async (payload) => {
      if (payload.action === 'verifyPath') {
        return { ok: true, realPath: 'D:\\ws\\app.ts', isDirectory: false, relativePath: 'app.ts', workspaceRoot: 'D:\\ws' };
      }
      return { ok: true };
    }
  });
  hub.start();

  doc.dispatchEvent('contextmenu', { target: fileLabel, clientX: 60, clientY: 60, composedPath: () => [fileLabel, fileRow, sidebar, doc.body] });
  await new Promise((r) => setTimeout(r, 20));
  const menuSr = hub.getMenuHost()?.shadowRoot;
  assert.ok(menuSr);
  const renameBtn = menuSr.querySelector('[data-testid="ag-cm-tree-rename"]');
  assert.ok(renameBtn);
  renameBtn.dispatchEvent({ type: 'click' });
  await new Promise((r) => setTimeout(r, 20));

  const modalHost = hub.getModalHost();
  assert.ok(modalHost);
  const modalSr = modalHost.shadowRoot;
  const inp = modalSr.querySelector('input');
  assert.ok(inp);

  const imeEscOnInput = inp.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(imeEscOnInput.defaultPrevented, false);
  assert.equal(hub.getModalHost(), modalHost);

  const ime229OnDoc = doc.dispatchEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 229, target: inp });
  assert.equal(ime229OnDoc.defaultPrevented, false);
  assert.equal(hub.getModalHost(), modalHost);

  const normalEscOnInput = inp.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(normalEscOnInput.defaultPrevented, true);
  assert.equal(hub.getModalHost(), null);

  doc.dispatchEvent('click', { target: htmlLink, button: 0, composedPath: () => [htmlLink, convView, doc.body] });
  await new Promise((r) => setTimeout(r, 20));
  const guardHost = hub.getHtmlGuardHost();
  assert.ok(guardHost);

  const guardIme1 = doc.dispatchEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(guardIme1.defaultPrevented, false);
  assert.equal(hub.getHtmlGuardHost(), guardHost);

  const guardIme2 = doc.dispatchEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(guardIme2.defaultPrevented, false);
  assert.equal(hub.getHtmlGuardHost(), guardHost);

  const guardEsc = doc.dispatchEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(guardEsc.defaultPrevented, true);
  assert.equal(hub.getHtmlGuardHost(), null);

  hub.dispose();
});

test('R28-07.3: workspaceFileTreeSingleClickNewTab opens regular files on single click with double-click dedupe while keeping PDF/MD passthrough and media lightbox intact', async () => {
  const { doc, win, makeEl } = createDualPaneMockDom();

  const sidebar = makeEl('section', { 'data-testid': 'tab-file-tree-sidebar', 'data-workspace-root': 'D:\\ws' });
  const makeRow = (filePath, name) => {
    const row = makeEl('div', { role: 'treeitem', 'data-file-path': filePath });
    const icon = makeEl('span', { 'data-testid': 'file-tree-node-icon' });
    const label = makeEl('span');
    label.textContent = name;
    row.appendChild(icon);
    row.appendChild(label);
    sidebar.appendChild(row);
    return { row, label };
  };

  const tsItem = makeRow('D:\\ws\\index.ts', 'index.ts');
  const jsItem = makeRow('D:\\ws\\util.js', 'util.js');
  const pdfItem = makeRow('D:\\ws\\manual.pdf', 'manual.pdf');
  const mdItem = makeRow('D:\\ws\\README.md', 'README.md');
  const pngItem = makeRow('D:\\ws\\preview.png', 'preview.png');
  doc.body.appendChild(sidebar);

  const openedAux = [];
  const openedLightbox = [];

  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    platform: 'win32',
    lang: 'en',
    workspaceFileTreeSingleClickNewTab: true,
    isLightboxEnabled: () => true,
    onOpenInAuxTab: async (uri, opts) => {
      openedAux.push({ uri, opts });
      return { ok: true };
    },
    onOpenLightbox: async (p) => {
      openedLightbox.push(p);
      return { ok: true };
    }
  });
  hub.start();

  const click1 = doc.dispatchEvent('click', {
    target: tsItem.label,
    button: 0,
    composedPath: () => [tsItem.label, tsItem.row, sidebar, doc.body]
  });
  assert.equal(click1.defaultPrevented, true);
  assert.equal(tsItem.row.getAttribute('data-ag-tree-selected'), 'true');
  assert.equal(openedAux.length, 1);
  assert.equal(openedAux[0].uri, 'D:\\ws\\index.ts');

  const click2 = doc.dispatchEvent('click', {
    target: tsItem.label,
    button: 0,
    composedPath: () => [tsItem.label, tsItem.row, sidebar, doc.body]
  });
  const dbl1 = doc.dispatchEvent('dblclick', {
    target: tsItem.label,
    button: 0,
    composedPath: () => [tsItem.label, tsItem.row, sidebar, doc.body]
  });
  assert.equal(click2.defaultPrevented, true);
  assert.equal(dbl1.defaultPrevented, true);
  assert.equal(openedAux.length, 1);

  const clickOther = doc.dispatchEvent('click', {
    target: jsItem.label,
    button: 0,
    composedPath: () => [jsItem.label, jsItem.row, sidebar, doc.body]
  });
  assert.equal(clickOther.defaultPrevented, true);
  assert.equal(openedAux.length, 2);
  assert.equal(openedAux[1].uri, 'D:\\ws\\util.js');

  for (const item of [pdfItem, mdItem]) {
    const cEv = doc.dispatchEvent('click', {
      target: item.label,
      button: 0,
      composedPath: () => [item.label, item.row, sidebar, doc.body]
    });
    const dEv = doc.dispatchEvent('dblclick', {
      target: item.label,
      button: 0,
      composedPath: () => [item.label, item.row, sidebar, doc.body]
    });
    assert.equal(cEv.defaultPrevented, false);
    assert.equal(dEv.defaultPrevented, false);
  }
  assert.equal(openedAux.length, 2);

  const pngClick = doc.dispatchEvent('click', {
    target: pngItem.label,
    button: 0,
    composedPath: () => [pngItem.label, pngItem.row, sidebar, doc.body]
  });
  assert.equal(pngClick.defaultPrevented, true);
  assert.equal(openedAux.length, 2);
  assert.equal(openedLightbox.length, 0);

  const pngDbl = doc.dispatchEvent('dblclick', {
    target: pngItem.label,
    button: 0,
    composedPath: () => [pngItem.label, pngItem.row, sidebar, doc.body]
  });
  assert.equal(pngDbl.defaultPrevented, true);
  assert.equal(openedLightbox.length, 1);
  assert.equal(openedAux.length, 2);

  hub.setConfig({ workspaceFileTreeSingleClickNewTab: false });
  const offClick = doc.dispatchEvent('click', {
    target: tsItem.label,
    button: 0,
    composedPath: () => [tsItem.label, tsItem.row, sidebar, doc.body]
  });
  assert.equal(offClick.defaultPrevented, false);
  assert.equal(openedAux.length, 2);

  hub.dispose();
});

test('R28-08.1: revealLocalFileInManager falls back to OS file manager on non-empty electronShell.openPath error while keeping test-mode guard intact', async (t) => {
  const dir = makeTmpDir(t, 'rsi-w28-reveal-dir-');
  const winFakeFs = {
    lstatSync: () => ({ isSymbolicLink: () => false }),
    realpathSync: (p) => p,
    statSync: () => ({ isDirectory: () => true, isFile: () => false })
  };

  const spawnedWin = [];
  const winAsyncRes = await fileReveal.revealLocalFileInManager('D:\\Work\\Folder', {
    platform: 'win32',
    fs: winFakeFs,
    electronShell: {
      openPath: async () => 'ShellExecuteEx failed',
      showItemInFolder: () => { throw new Error('should_not_hide_directory_fallback'); }
    },
    spawnProcess: (cmd, args, opts) => {
      spawnedWin.push({ cmd, args, opts });
      return { unref() {} };
    }
  });
  assert.equal(winAsyncRes.ok, true);
  assert.equal(winAsyncRes.method, 'spawn');
  assert.equal(winAsyncRes.command, 'explorer.exe');
  assert.deepEqual(winAsyncRes.args, ['D:\\Work\\Folder']);
  assert.equal(spawnedWin.length, 1);

  const spawnedLinux = [];
  const linuxSyncRes = await fileReveal.revealLocalFileInManager('/home/alice/docs', {
    platform: 'linux',
    fs: winFakeFs,
    electronShell: {
      openPath: () => 'xdg error'
    },
    spawnProcess: (cmd, args) => {
      spawnedLinux.push({ cmd, args });
      return { unref() {} };
    }
  });
  assert.equal(linuxSyncRes.ok, true);
  assert.equal(linuxSyncRes.method, 'spawn');
  assert.equal(linuxSyncRes.command, 'xdg-open');
  assert.deepEqual(linuxSyncRes.args, ['/home/alice/docs']);
  assert.equal(spawnedLinux.length, 1);

  const testBlockedRes = await fileReveal.revealLocalFileInManager(dir, {
    platform: process.platform === 'darwin' ? 'linux' : process.platform,
    fs: process.platform === 'darwin' ? winFakeFs : fs,
    env: { AG_METER_TEST_MODE: '1' },
    electronShell: {
      openPath: async () => 'Failed to open directory'
    }
  });
  assert.equal(testBlockedRes.ok, false);
  assert.equal(testBlockedRes.blockedInTestMode, true);
  assert.equal(testBlockedRes.status, 'blocked_in_test_mode');
});

test('R28-08.2: openCodeSnippetSafe rejects symlink snippet directory and symlink target file via lstatSync before writing', async (t) => {
  const tmpRoot = makeTmpDir(t, 'rsi-w28-snippet-symlink-');
  const realTargetDir = path.join(tmpRoot, 'victim-dir');
  fs.mkdirSync(realTargetDir, { recursive: true });

  const dirSymlinkPath = path.join(tmpRoot, 'symlink-snippets');
  let mkdirCount = 0;
  let writeCount = 0;
  let chmodCount = 0;
  const mockDirSymlinkFs = {
    lstatSync: (p) => {
      if (path.resolve(p) === path.resolve(dirSymlinkPath)) {
        return { isSymbolicLink: () => true, isDirectory: () => false, isFile: () => false };
      }
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      throw err;
    },
    mkdirSync: () => { mkdirCount += 1; },
    writeFileSync: () => { writeCount += 1; },
    chmodSync: () => { chmodCount += 1; }
  };

  const dirBlocked = await fileReveal.openCodeSnippetSafe(
    { content: 'const safe = 1;', ext: 'js' },
    { snippetDir: dirSymlinkPath, fs: mockDirSymlinkFs }
  );
  assert.equal(dirBlocked.ok, false);
  assert.equal(dirBlocked.error, 'symlink_blocked');
  assert.equal(mkdirCount, 0);
  assert.equal(writeCount, 0);
  assert.equal(chmodCount, 0);

  const safeDir = path.join(tmpRoot, 'safe-snippets');
  fs.mkdirSync(safeDir, { recursive: true });
  const targetSnippetFile = path.join(safeDir, 'fixed.js');
  let fileWriteCount = 0;
  const mockFileSymlinkFs = Object.assign(Object.create(fs), {
    lstatSync: (p) => {
      if (path.resolve(p) === path.resolve(targetSnippetFile)) {
        return { isSymbolicLink: () => true, isDirectory: () => false, isFile: () => false };
      }
      return fs.lstatSync(p);
    },
    writeFileSync: (...args) => {
      fileWriteCount += 1;
      return fs.writeFileSync(...args);
    }
  });

  const fileBlocked = await fileReveal.openCodeSnippetSafe(
    { content: 'console.log(1);', ext: 'js' },
    { snippetDir: safeDir, fileName: 'fixed.js', fs: mockFileSymlinkFs }
  );
  assert.equal(fileBlocked.ok, false);
  assert.equal(fileBlocked.error, 'symlink_blocked');
  assert.equal(fileWriteCount, 0);

  let raceDirCalls = 0;
  let raceWriteCount = 0;
  const raceDir = path.join(tmpRoot, 'race-snippets');
  const mockRaceFs = {
    lstatSync: (p) => {
      if (path.resolve(p) === path.resolve(raceDir)) {
        raceDirCalls += 1;
        if (raceDirCalls === 1) {
          const err = new Error('ENOENT');
          err.code = 'ENOENT';
          throw err;
        }
        return { isSymbolicLink: () => true, isDirectory: () => false, isFile: () => false };
      }
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      throw err;
    },
    mkdirSync: () => {},
    writeFileSync: () => { raceWriteCount += 1; },
    chmodSync: () => {}
  };

  const raceBlocked = await fileReveal.openCodeSnippetSafe(
    { content: 'print(1)', ext: 'py' },
    { snippetDir: raceDir, fs: mockRaceFs }
  );
  assert.equal(raceBlocked.ok, false);
  assert.equal(raceBlocked.error, 'symlink_blocked');
  assert.equal(raceWriteCount, 0);

  const junctionDir = path.join(tmpRoot, 'real-junction-snippets');
  try {
    fs.symlinkSync(realTargetDir, junctionDir, process.platform === 'win32' ? 'junction' : 'dir');
    const realSymlinkRes = await fileReveal.openCodeSnippetSafe(
      { content: 'hello world', ext: 'txt' },
      { snippetDir: junctionDir, fileName: 'escaped.txt' }
    );
    assert.equal(realSymlinkRes.ok, false);
    assert.equal(realSymlinkRes.error, 'symlink_blocked');
    assert.equal(fs.existsSync(path.join(realTargetDir, 'escaped.txt')), false);
  } catch (err) {
    if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
      return;
    }
    throw err;
  }
});
