'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const storageStats = require('../lib/meter-session-storage-stats');
const cmdkMod = require('../src/renderer/command-palette-and-nav');
const { buildRenderer } = require('../scripts/build-renderer');
const { runStrictI18nAudit } = require('../scripts/check-i18n-strict');

const ROOT = path.resolve(__dirname, '..');

function sha256Hex(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

async function createTempDir(t, prefix) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => { });
  });
  return dir;
}

async function writeAgedFile(absPath, content, mtimeMs) {
  await fsp.mkdir(path.dirname(absPath), { recursive: true });
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  await fsp.writeFile(absPath, buf);
  const dt = new Date(mtimeMs);
  await fsp.utimes(absPath, dt, dt);
  return { size: buf.length, sha256: sha256Hex(buf), mtimeMs };
}

function loadFreshMediaPreviewWithBuiltinMock(getBuiltinModuleImpl) {
  const targetId = require.resolve('../lib/meter-media-preview');
  const prevCached = require.cache[targetId];
  const prevGetBuiltin = process.getBuiltinModule;
  delete require.cache[targetId];
  process.getBuiltinModule = getBuiltinModuleImpl;
  try {
    const mod = require('../lib/meter-media-preview');
    return {
      mod,
      restore() {
        process.getBuiltinModule = prevGetBuiltin;
        if (prevCached) require.cache[targetId] = prevCached;
        else delete require.cache[targetId];
      }
    };
  } catch (err) {
    process.getBuiltinModule = prevGetBuiltin;
    if (prevCached) require.cache[targetId] = prevCached;
    throw err;
  }
}

function createNavSplitterEnv() {
  const storageMap = new Map();
  const localStorage = {
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); }
  };

  class ClassList {
    constructor(el) { this.el = el; }
    _set() { return new Set(String(this.el.className || '').split(/\s+/).filter(Boolean)); }
    contains(tok) { return this._set().has(tok); }
  }

  class El {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = doc;
      this.id = '';
      this.className = '';
      this.classList = new ClassList(this);
      this.hidden = false;
      this.textContent = '';
      this._innerHTML = '';
      this.style = {};
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.listeners = new Map();
      this._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      this._rectCalls = 0;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument?.body || cur === this.ownerDocument?.documentElement) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v || '');
      this.textContent = this._innerHTML.replace(/<[^>]+>/g, '');
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      this.ownerDocument?._notifyAttrMutation?.(this, key);
    }
    getAttribute(k) { return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null; }
    hasAttribute(k) { return this.attributes.has(String(k)); }
    removeAttribute(k) {
      const key = String(k);
      this.attributes.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
      this.ownerDocument?._notifyAttrMutation?.(this, key);
    }
    appendChild(ch) {
      if (!ch) return ch;
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    removeChild(ch) {
      const idx = this.children.indexOf(ch);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        ch.parentElement = null;
        ch.parentNode = null;
      }
      return ch;
    }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (!e.target) e.target = this;
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e.stopped = true; };
      let cur = this;
      while (cur && !e.stopped) {
        const set = cur.listeners?.get?.(e.type);
        if (set) { for (const fn of Array.from(set)) fn(e); }
        cur = cur.parentElement || cur.parentNode;
      }
      if (!e.stopped) {
        const docSet = this.ownerDocument?.listeners?.get?.(e.type);
        if (docSet) { for (const fn of Array.from(docSet)) fn(e); }
      }
      return !e.defaultPrevented;
    }
    getBoundingClientRect() {
      this._rectCalls += 1;
      return this._rect;
    }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
        const simpleTokens = part.match(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[a-zA-Z0-9_-]+(?:="[^"]*")?\]|^[a-zA-Z0-9_-]+/g);
        if (!simpleTokens || simpleTokens.join('') !== part) return false;
        for (const tok of simpleTokens) {
          if (tok.startsWith('#')) {
            if (this.id !== tok.slice(1)) return false;
          } else if (tok.startsWith('.')) {
            if (!String(this.className || '').split(/\s+/).includes(tok.slice(1))) return false;
          } else if (tok.startsWith('[')) {
            const attrM = tok.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
            if (!attrM) return false;
            const val = this.getAttribute(attrM[1]);
            if (attrM[2] !== undefined ? val !== attrM[2] : val === null) return false;
          } else if (this.tagName !== tok.toUpperCase()) {
            return false;
          }
        }
        return true;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.matches) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (c.matches?.(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const mutationObservers = [];
  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.entries = [];
      mutationObservers.push(this);
    }
    observe(target, opts) {
      this.entries.push({ target, opts: opts || {} });
    }
    disconnect() {
      this.entries = [];
    }
  }

  const rafQueue = [];
  let rafId = 1;
  const requestAnimationFrameFn = (cb) => {
    const id = rafId++;
    rafQueue.push({ id, cb });
    return id;
  };
  const cancelAnimationFrameFn = (id) => {
    const idx = rafQueue.findIndex((item) => item.id === id);
    if (idx >= 0) rafQueue.splice(idx, 1);
  };
  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const item of batch) item.cb(Date.now());
    return batch.length;
  };

  let pointHits = [];
  const doc = {
    defaultView: null,
    head: null,
    body: null,
    documentElement: null,
    listeners: new Map(),
    createElement(tag) { return new El(tag, doc); },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = this.listeners.get(ev.type);
      if (set) { for (const fn of Array.from(set)) fn(ev); }
    },
    elementsFromPoint() { return pointHits; },
    _notifyAttrMutation(target, attrName) {
      for (const obs of mutationObservers) {
        for (const entry of obs.entries) {
          if (entry.target !== target || !entry.opts.attributes) continue;
          const filter = entry.opts.attributeFilter;
          if (!filter || filter.includes(attrName)) {
            obs.cb([{ type: 'attributes', target, attributeName: attrName }]);
          }
        }
      }
    },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const c of n.children || []) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this.documentElement);
    },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return this.documentElement.querySelector(sel); }
  };
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const winListeners = new Map();
  const win = {
    innerWidth: 1365,
    innerHeight: 912,
    document: doc,
    localStorage,
    MutationObserver: FakeMutationObserver,
    location: { pathname: '/c/sess-w36-splitter', hash: '' },
    matchMedia() { return { matches: false }; },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) { for (const fn of Array.from(set)) fn(ev); }
    }
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    localStorage,
    mutationObservers,
    rafQueue,
    requestAnimationFrameFn,
    cancelAnimationFrameFn,
    flushRaf,
    setPointHits(hits) { pointHits = hits; }
  };
}

function createTraceDomShim() {
  const createEl = (doc, tag) => ({
    tagName: String(tag || '').toUpperCase(),
    ownerDocument: doc,
    nodeType: 1,
    children: [],
    get childNodes() { return this.children; },
    get firstChild() { return this.children[0] || null; },
    style: { setProperty() { }, removeProperty() { }, getPropertyValue() { return ''; } },
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      toggle(c, force) {
        if (force === undefined) return this._s.has(c) ? (this._s.delete(c), false) : (this._s.add(c), true);
        if (force) this._s.add(c); else this._s.delete(c);
        return Boolean(force);
      },
      contains(c) { return this._s.has(c); }
    },
    _attrs: new Map(),
    _listeners: new Map(),
    textContent: '',
    title: '',
    type: '',
    className: '',
    hidden: false,
    disabled: false,
    isConnected: true,
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 240,
    clientWidth: 640,
    setAttribute(k, v) { this._attrs.set(k, String(v)); },
    getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; },
    removeAttribute(k) { this._attrs.delete(k); },
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const kid of child.children) this.appendChild(kid);
        child.children = [];
        return child;
      }
      this.children.push(child);
      child.parentNode = this;
      return child;
    },
    append(...kids) { for (const k of kids) this.appendChild(k); },
    replaceChildren(...kids) { this.children = []; for (const k of kids) this.appendChild(k); },
    remove() { },
    addEventListener(type, cb) {
      const arr = this._listeners.get(type) || [];
      arr.push(cb);
      this._listeners.set(type, arr);
    },
    removeEventListener() { },
    dispatch(type, ev = {}) {
      for (const cb of (this._listeners.get(type) || [])) {
        cb({ target: this, preventDefault() { }, stopPropagation() { }, ...ev });
      }
    },
    getBoundingClientRect() { return { left: 0, top: 0, right: 640, bottom: 240, width: 640, height: 240 }; },
    getContext() {
      return {
        scale() { },
        clearRect() { },
        fillRect() { },
        strokeRect() { },
        beginPath() { },
        moveTo() { },
        lineTo() { },
        stroke() { },
        fill() { },
        arc() { },
        rect() { },
        clip() { },
        save() { },
        restore() { },
        setLineDash() { },
        fillText() { },
        measureText(txt) { return { width: String(txt || '').length * 6 }; },
        roundRect() { },
        createLinearGradient() { return { addColorStop() { } }; }
      };
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getRootNode() { return doc; },
    cloneNode(deep) {
      const copy = createEl(doc, this.tagName);
      copy.className = this.className;
      copy.textContent = this.textContent;
      copy.title = this.title;
      for (const [k, v] of this._attrs) copy._attrs.set(k, v);
      for (const c of this.classList._s) copy.classList.add(c);
      if (deep) for (const kid of this.children) copy.appendChild(kid && kid.cloneNode ? kid.cloneNode(true) : kid);
      return copy;
    }
  });
  const doc = { nodeType: 9 };
  doc.createElement = (tag) => createEl(doc, tag);
  doc.createElementNS = (_ns, tag) => createEl(doc, tag);
  doc.createDocumentFragment = () => {
    const f = createEl(doc, 'fragment');
    f.nodeType = 11;
    return f;
  };
  doc.getElementById = () => null;
  doc.querySelector = () => null;
  doc.createTextNode = (text) => ({ nodeType: 3, textContent: String(text) });
  doc.head = createEl(doc, 'head');
  doc.body = createEl(doc, 'body');
  doc.documentElement = createEl(doc, 'html');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

function walkNodes(root, visit) {
  for (const child of root.children || []) {
    if (!child || child.nodeType === 3) continue;
    visit(child);
    walkNodes(child, visit);
  }
}

test('W36-PR559-1: meter-media-preview filters Windows HIDDEN/SYSTEM/REPARSE_POINT via optional node:ffi and falls back gracefully without it', async (t) => {
  const dir = await createTempDir(t, 'acv-w36-media-ffi-');
  const normal = path.join(dir, '01-normal.png');
  const hidden = path.join(dir, '02-hidden.png');
  const system = path.join(dir, '03-system.jpg');
  const reparse = path.join(dir, '04-reparse.webp');
  const invalid = path.join(dir, '05-invalid.gif');
  for (const file of [normal, hidden, system, reparse, invalid]) {
    await fsp.writeFile(file, 'mock');
  }

  const seenPaths = [];
  let dlopenTarget = '';
  let dlopenSpec = null;
  const ffiHarness = loadFreshMediaPreviewWithBuiltinMock((id) => {
    if (id !== 'node:ffi') return undefined;
    return {
      dlopen(libName, spec) {
        dlopenTarget = libName;
        dlopenSpec = spec;
        return {
          functions: {
            GetFileAttributesW(buf) {
              assert.ok(Buffer.isBuffer(buf));
              assert.equal(buf.subarray(buf.length - 2).toString('utf16le'), '\0');
              const decoded = buf.toString('utf16le').replace(/\0+$/, '');
              seenPaths.push(decoded);
              const base = path.basename(decoded).toLowerCase();
              if (base === '02-hidden.png') return 0x2;
              if (base === '03-system.jpg') return 0x4;
              if (base === '04-reparse.webp') return 0x400;
              if (base === '05-invalid.gif') return 0xffffffff;
              return 0x20;
            }
          }
        };
      }
    };
  });
  try {
    const res = await ffiHarness.mod.listSiblingMedia(normal);
    assert.equal(res.ok, true);
    if (process.platform === 'win32' && (process.arch === 'x64' || process.arch === 'arm64')) {
      assert.equal(dlopenTarget, 'kernel32.dll');
      assert.deepEqual(dlopenSpec, {
        GetFileAttributesW: { arguments: ['buffer'], return: 'uint32' }
      });
      assert.ok(seenPaths.length >= 5);
      assert.deepEqual(res.items.map((x) => x.name), ['01-normal.png']);
    } else {
      assert.equal(res.items.length, 5);
    }
  } finally {
    ffiHarness.restore();
  }

  const fallbackHarness = loadFreshMediaPreviewWithBuiltinMock(() => {
    throw new Error('ffi_disabled_by_policy');
  });
  try {
    const fallbackRes = await fallbackHarness.mod.listSiblingMedia(normal);
    assert.equal(fallbackRes.ok, true);
    assert.deepEqual(
      fallbackRes.items.map((x) => x.name),
      ['01-normal.png', '02-hidden.png', '03-system.jpg', '04-reparse.webp', '05-invalid.gif']
    );
  } finally {
    fallbackHarness.restore();
  }
});

test('W36-PR559-2: rollbackUnpublishedReclaim atomically restores unlinked files on committed/partial manifest write failure and guards against overwrite, hardlink ENOTSUP and tampered backup', async (t) => {
  const tmpRoot = await createTempDir(t, 'acv-w36-rollback-');
  const nowMs = Date.UTC(2026, 11, 25, 12, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  {
    const appDataDir = path.join(tmpRoot, 'case-committed-fail', 'appdata');
    const stateDir = path.join(tmpRoot, 'case-committed-fail', 'state');
    const cid = 'conv-rollback-committed-01';
    const fileA = path.join(appDataDir, 'brain', cid, 'scratch', 'nested', 'a.log');
    const fileB = path.join(appDataDir, 'brain', cid, 'scratch', 'nested', 'b.log');
    const metaA = await writeAgedFile(fileA, 'alpha-payload-must-rollback-intact', expiredMtime);
    const metaB = await writeAgedFile(fileB, 'beta-payload-must-rollback-intact', expiredMtime);

    let manifestRenameCount = 0;
    const failCommittedFs = {
      existsSync: fs.existsSync,
      promises: {
        ...fs.promises,
        rename: async (src, dst) => {
          if (path.basename(String(dst)) === 'manifest.json') {
            manifestRenameCount += 1;
            if (manifestRenameCount === 2) {
              const err = new Error('ENOSPC: committed manifest write failed');
              err.code = 'ENOSPC';
              throw err;
            }
          }
          return fs.promises.rename(src, dst);
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: failCommittedFs,
      persistThrottleMs: 0
    });

    let caught = null;
    try {
      await scanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [cid] });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.code === 'ENOSPC');
    assert.deepEqual(caught.rollbackErrors, []);
    assert.equal(fs.existsSync(fileA), true);
    assert.equal(fs.existsSync(fileB), true);
    assert.equal(sha256Hex(await fsp.readFile(fileA)), metaA.sha256);
    assert.equal(sha256Hex(await fsp.readFile(fileB)), metaB.sha256);
    const statA = await fsp.stat(fileA);
    assert.ok(Math.abs(statA.mtimeMs - expiredMtime) < 2000);
    const leftovers = (await fsp.readdir(path.dirname(fileA))).filter((n) => n.startsWith('.rollback-'));
    assert.deepEqual(leftovers, []);
  }

  {
    const appDataDir = path.join(tmpRoot, 'case-partial-fail', 'appdata');
    const stateDir = path.join(tmpRoot, 'case-partial-fail', 'state');
    const cid = 'conv-rollback-partial-02';
    const file1 = path.join(appDataDir, 'brain', cid, 'scratch', '01-gone.log');
    const file2 = path.join(appDataDir, 'brain', cid, 'scratch', '02-eio.log');
    const meta1 = await writeAgedFile(file1, 'first-unlinked-before-eio', expiredMtime);
    const meta2 = await writeAgedFile(file2, 'second-triggers-eio', expiredMtime);
    const file2Norm = path.resolve(file2).toLowerCase();

    let manifestRenameCount = 0;
    const partialManifestFailFs = {
      existsSync: fs.existsSync,
      promises: {
        ...fs.promises,
        unlink: async (p) => {
          if (path.resolve(String(p)).toLowerCase() === file2Norm) {
            const err = new Error('EIO: disk failure');
            err.code = 'EIO';
            throw err;
          }
          return fs.promises.unlink(p);
        },
        rename: async (src, dst) => {
          if (path.basename(String(dst)) === 'manifest.json') {
            manifestRenameCount += 1;
            if (manifestRenameCount > 1) {
              const err = new Error('ENOSPC: partial manifest write failed');
              err.code = 'ENOSPC';
              throw err;
            }
          }
          return fs.promises.rename(src, dst);
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: partialManifestFailFs,
      persistThrottleMs: 0
    });

    let caught = null;
    try {
      await scanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [cid] });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.code === 'EIO');
    assert.ok(caught.manifestError && caught.manifestError.code === 'ENOSPC');
    assert.equal(fs.existsSync(file1), false);
    assert.equal(sha256Hex(await fsp.readFile(file2)), meta2.sha256);
    const recoveryScanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      persistThrottleMs: 0
    });
    const stagingTxs = await recoveryScanner.listReclaimTransactions();
    assert.equal(stagingTxs.length, 1);
    assert.equal(stagingTxs[0].state, 'staging');
    const stagingRestore = await recoveryScanner.restoreReclaimedStorage(stagingTxs[0].txId);
    assert.equal(stagingRestore.ok, true);
    assert.equal(sha256Hex(await fsp.readFile(file1)), meta1.sha256);
    assert.equal(sha256Hex(await fsp.readFile(file2)), meta2.sha256);
  }

  {
    const appDataDir = path.join(tmpRoot, 'case-no-overwrite', 'appdata');
    const stateDir = path.join(tmpRoot, 'case-no-overwrite', 'state');
    const cid = 'conv-rollback-no-clobber-03';
    const file1 = path.join(appDataDir, 'brain', cid, 'scratch', 'reused.log');
    await writeAgedFile(file1, 'old-deleted-content', expiredMtime);
    const newerContent = 'brand-new-replacement-file-must-survive';

    let manifestRenameCount = 0;
    const clobberGuardFs = {
      existsSync: fs.existsSync,
      promises: {
        ...fs.promises,
        rename: async (src, dst) => {
          if (path.basename(String(dst)) === 'manifest.json') {
            manifestRenameCount += 1;
            if (manifestRenameCount === 2) {
              await fs.promises.writeFile(file1, newerContent, 'utf8');
              const err = new Error('ENOSPC: fail after replacement appeared');
              err.code = 'ENOSPC';
              throw err;
            }
          }
          return fs.promises.rename(src, dst);
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: clobberGuardFs,
      persistThrottleMs: 0
    });

    let caught = null;
    try {
      await scanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [cid] });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.code === 'ENOSPC');
    assert.equal(caught.rollbackErrors.length, 1);
    assert.equal(caught.rollbackErrors[0].code, 'EEXIST');
    assert.equal(await fsp.readFile(file1, 'utf8'), newerContent);
  }

  {
    const appDataDir = path.join(tmpRoot, 'case-copyfile-fallback', 'appdata');
    const stateDir = path.join(tmpRoot, 'case-copyfile-fallback', 'state');
    const cid = 'conv-rollback-copyfile-04';
    const file1 = path.join(appDataDir, 'brain', cid, 'scratch', 'fat32-fallback.log');
    const meta1 = await writeAgedFile(file1, 'restore-via-copyfile-excl', expiredMtime);

    let manifestRenameCount = 0;
    let copyFileFlags = null;
    const noHardlinkFs = {
      existsSync: fs.existsSync,
      promises: {
        ...fs.promises,
        link: async () => {
          const err = new Error('ENOTSUP: hardlink unsupported');
          err.code = 'ENOTSUP';
          throw err;
        },
        copyFile: async (src, dst, flags) => {
          copyFileFlags = flags;
          return fs.promises.copyFile(src, dst, flags);
        },
        rename: async (src, dst) => {
          if (path.basename(String(dst)) === 'manifest.json') {
            manifestRenameCount += 1;
            if (manifestRenameCount === 2) {
              const err = new Error('ENOSPC: trigger copyFile rollback');
              err.code = 'ENOSPC';
              throw err;
            }
          }
          return fs.promises.rename(src, dst);
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: noHardlinkFs,
      persistThrottleMs: 0
    });

    let caught = null;
    try {
      await scanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [cid] });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.code === 'ENOSPC');
    assert.deepEqual(caught.rollbackErrors, []);
    assert.equal(copyFileFlags, fs.constants.COPYFILE_EXCL);
    assert.equal(sha256Hex(await fsp.readFile(file1)), meta1.sha256);
  }

  {
    const appDataDir = path.join(tmpRoot, 'case-tampered-blob', 'appdata');
    const stateDir = path.join(tmpRoot, 'case-tampered-blob', 'state');
    const cid = 'conv-rollback-tampered-05';
    const file1 = path.join(appDataDir, 'brain', cid, 'scratch', 'tamper.log');
    await writeAgedFile(file1, 'authentic-before-tamper', expiredMtime);
    const vaultRoot = storageStats.resolveVaultRootDir({ stateDir }, appDataDir);
    const zlib = require('node:zlib');

    let manifestRenameCount = 0;
    const tamperBlobFs = {
      existsSync: fs.existsSync,
      promises: {
        ...fs.promises,
        rename: async (src, dst) => {
          if (path.basename(String(dst)) === 'manifest.json') {
            manifestRenameCount += 1;
            if (manifestRenameCount === 2) {
              const txDirs = (await fs.promises.readdir(vaultRoot)).filter((d) => d.startsWith('tx_'));
              const blobsDir = path.join(vaultRoot, txDirs[0], 'blobs');
              const blobs = await fs.promises.readdir(blobsDir);
              await fs.promises.writeFile(
                path.join(blobsDir, blobs[0]),
                zlib.gzipSync(Buffer.from('tampered-before-authent', 'utf8'))
              );
              const err = new Error('ENOSPC: trigger tamper check');
              err.code = 'ENOSPC';
              throw err;
            }
          }
          return fs.promises.rename(src, dst);
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: tamperBlobFs,
      persistThrottleMs: 0
    });

    let caught = null;
    try {
      await scanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [cid] });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.code === 'ENOSPC');
    assert.equal(caught.rollbackErrors.length, 1);
    assert.match(caught.rollbackErrors[0].message, /checksum mismatch/i);
    assert.equal(fs.existsSync(file1), false);
  }

  {
    const appDataDir = path.join(tmpRoot, 'case-gzip-bomb', 'appdata');
    const stateDir = path.join(tmpRoot, 'case-gzip-bomb', 'state');
    const cid = 'conv-rollback-bomb-06';
    const file1 = path.join(appDataDir, 'brain', cid, 'scratch', 'small.log');
    await writeAgedFile(file1, 'tiny-20-byte-content', expiredMtime);
    const vaultRoot = storageStats.resolveVaultRootDir({ stateDir }, appDataDir);
    const zlib = require('node:zlib');

    let manifestRenameCount = 0;
    const bombBlobFs = {
      existsSync: fs.existsSync,
      promises: {
        ...fs.promises,
        rename: async (src, dst) => {
          if (path.basename(String(dst)) === 'manifest.json') {
            manifestRenameCount += 1;
            if (manifestRenameCount === 2) {
              const txDirs = (await fs.promises.readdir(vaultRoot)).filter((d) => d.startsWith('tx_'));
              const blobsDir = path.join(vaultRoot, txDirs[0], 'blobs');
              const blobs = await fs.promises.readdir(blobsDir);
              await fs.promises.writeFile(
                path.join(blobsDir, blobs[0]),
                zlib.gzipSync(Buffer.alloc(1024, 0x78))
              );
              const err = new Error('ENOSPC: trigger gunzip limit check');
              err.code = 'ENOSPC';
              throw err;
            }
          }
          return fs.promises.rename(src, dst);
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: bombBlobFs,
      persistThrottleMs: 0
    });

    let caught = null;
    try {
      await scanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [cid] });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.code === 'ENOSPC');
    assert.equal(caught.rollbackErrors.length, 1);
    assert.equal(fs.existsSync(file1), false);
  }
});

test('W36-PR559-3: command-palette-and-nav skips geometry reads during pane resize, protects native splitter hitbox and preserves v1.1.66 collapse right clip-path', () => {
  const css = cmdkMod.buildCommandPaletteAndNavCss();
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsed\.is-hover-expanded:not\(\.is-on-splitter\)::after/);
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsed,\s*\n#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsing\s*\{\s*\n\s*clip-path:\s*inset\(-68px 0px -20px -24px\);/);
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsed\.is-hover-expanded:not\(\.is-collapsing\)\s*\{\s*\n\s*clip-path:\s*inset\(-68px -12px -20px -24px\);/);
  assert.doesNotMatch(css, /\binfinite\b/i);

  const env = createNavSplitterEnv();
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 900, bottom: 900, width: 644, height: 860 };
  env.doc.body.appendChild(conv);

  const splitter = env.doc.createElement('div');
  splitter.setAttribute('role', 'separator');
  env.doc.body.appendChild(splitter);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    requestAnimationFrame: env.requestAnimationFrameFn,
    cancelAnimationFrame: env.cancelAnimationFrameFn
  });
  ctrl.start();

  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(cap);
  assert.equal(cap.classList.contains('is-on-splitter'), false);

  ctrl.setNavCapsuleCollapsed(true);
  const nonSplitterRight = Number(String(cap.style.right || '0').replace('px', ''));
  const expectedBaseRight = Math.max(12, Math.round(1365 - 900 + 12));
  assert.equal(nonSplitterRight, expectedBaseRight - 12);

  env.setPointHits([splitter]);
  const splitterSync = ctrl.syncNavCapsuleGeometry();
  assert.equal(splitterSync.visible, true);
  assert.equal(cap.classList.contains('is-on-splitter'), true);
  assert.equal(Number(String(cap.style.right || '0').replace('px', '')), expectedBaseRight);

  env.doc.dispatchEvent({ type: 'pointermove', clientX: 895, clientY: 456 });
  assert.equal(cap.classList.contains('is-hover-expanded'), false);

  env.doc.dispatchEvent({ type: 'pointermove', clientX: 874, clientY: 456 });
  assert.equal(cap.classList.contains('is-hover-expanded'), true);

  env.doc.documentElement.setAttribute('data-pane-resizing', 'true');
  env.flushRaf();
  const rectCallsBeforeResize = conv._rectCalls;
  const skippedSync = ctrl.syncNavCapsuleGeometry();
  assert.equal(skippedSync.reason, 'pane-resizing');
  assert.equal(conv._rectCalls, rectCallsBeforeResize);

  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(env.rafQueue.length, 0);
  assert.equal(conv._rectCalls, rectCallsBeforeResize);

  conv._rect = { left: 256, top: 40, right: 820, bottom: 900, width: 564, height: 860 };
  env.doc.documentElement.removeAttribute('data-pane-resizing');
  assert.ok(env.rafQueue.length >= 1);
  env.flushRaf();
  assert.ok(conv._rectCalls > rectCallsBeforeResize);
  const resyncedRight = Number(String(cap.style.right || '0').replace('px', ''));
  assert.equal(resyncedRight, Math.max(12, Math.round(1365 - 820 + 12)));

  ctrl.dispose();
});

test('W36-PR559-4: colors activeDisposers guard, execution-trace button rows/titles/palette, audit canvas crosshair and media-lightbox O(1) preindex hoisting', () => {
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const guardMatches = colorsSrc.match(/typeof activeDisposers !== 'undefined' && typeof activeDisposers\?\.add === 'function'/g) || [];
  assert.equal(guardMatches.length, 2);
  assert.doesNotMatch(colorsSrc, /(?<!typeof activeDisposers !== 'undefined' && )typeof activeDisposers\?\.add === 'function'/);

  const isolatedSandbox = vm.createContext({});
  assert.doesNotThrow(() => {
    vm.runInContext(
      `let ok = false; if (typeof activeDisposers !== 'undefined' && typeof activeDisposers?.add === 'function') { ok = true; } ok;`,
      isolatedSandbox
    );
  });

  const traceSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'execution-trace.js'), 'utf8');
  assert.doesNotMatch(traceSrc, /#34D399/i);
  assert.match(traceSrc, /#49B49B/);
  assert.match(traceSrc, /\.om-tl-main-canvas:hover,\s*\n\s*\.om-tl-wf-canvas:hover/);
  assert.match(traceSrc, /\.om-tl-wf-row:active/);

  const traceDoc = createTraceDomShim();
  const traceSandbox = {
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: clearTimeout,
    document: traceDoc
  };
  traceSandbox.window = traceSandbox;
  traceSandbox.globalThis = traceSandbox;
  vm.createContext(traceSandbox);
  vm.runInContext(traceSrc, traceSandbox);

  const traceHost = traceDoc.createElement('div');
  traceDoc.body.appendChild(traceHost);
  const handle = traceSandbox.renderExecutionTraceInto(traceHost, {
    executionTrace: {
      totalSpanSec: 10,
      nodes: [
        { id: 'u1', lane: 'input', category: 'user', label: 'user', startMs: 1700000000000, endMs: 1700000001000, durationSec: 1, turnIndex: 1, stepIndex: 1, agentRole: 'main' },
        { id: 'f1', lane: 'tool', category: 'file_read', label: 'read_file', startMs: 1700000002000, endMs: 1700000004000, durationSec: 2, turnIndex: 1, stepIndex: 2, agentRole: 'main' }
      ]
    }
  }, { lang: 'zh-CN', active: true });
  assert.ok(handle);

  const wfButtons = [];
  const allButtons = [];
  walkNodes(traceHost, (n) => {
    if (n.tagName === 'BUTTON') allButtons.push(n);
    if (String(n.className || '').split(/\s+/).includes('om-tl-wf-row')) wfButtons.push(n);
  });
  assert.ok(wfButtons.length >= 2);
  for (const row of wfButtons) {
    assert.equal(row.tagName, 'BUTTON');
    assert.equal(row.type, 'button');
    const leftChild = row.children.find((c) => String(c.className || '').split(/\s+/).includes('om-tl-wf-row-left'));
    assert.ok(leftChild);
    assert.equal(leftChild.tagName, 'SPAN');
  }
  const turnBtn = wfButtons.find((r) => r.getAttribute('data-om-tl-wf-turn') != null);
  assert.ok(turnBtn);
  assert.equal(turnBtn.getAttribute('aria-expanded'), 'true');
  turnBtn.dispatch('click');
  const turnBtnAfter = [];
  walkNodes(traceHost, (n) => {
    if (n.getAttribute && n.getAttribute('data-om-tl-wf-turn') != null) turnBtnAfter.push(n);
  });
  assert.equal(turnBtnAfter[0].getAttribute('aria-expanded'), 'false');

  const disabledZoomBtns = allButtons.filter((b) => b.disabled && b.title && b.title.length > 0);
  assert.ok(disabledZoomBtns.length >= 2);

  const auditSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'audit-ui-interactions.mjs'), 'utf8');
  assert.match(auditSrc, /api\.getGeminiResetStatus\s*=\s*async\s*\(\)\s*=>\s*\(\{\s*ok:\s*true,\s*latestReset:\s*null\s*\}\);/);
  assert.match(auditSrc, /\(tag === 'canvas' && cursor === 'crosshair'\)/);

  const lightboxSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'media-lightbox.js'), 'utf8');
  assert.match(lightboxSrc, /const inComposer = Boolean\(target\.closest\?\.\(syncPreindexScope\)\);/);
  assert.match(lightboxSrc, /const isAttachmentRoot = added\.getAttribute\?\.\('data-queued-msg-id'\) != null/);
  assert.match(lightboxSrc, /if \(inComposer \|\| isAttachmentRoot\)/);

  const observers = [];
  const createObsNode = (tag, opts = {}) => {
    const attrs = new Map(Object.entries(opts.attrs || {}));
    const classes = new Set(opts.classes || []);
    const node = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      id: attrs.get('id') || '',
      children: [],
      parentNode: null,
      parentElement: null,
      isConnected: true,
      style: {},
      classList: { contains: (c) => classes.has(c), add: (c) => classes.add(c), remove: (c) => classes.delete(c) },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      hasAttribute: (k) => attrs.has(k),
      matches: (sel) => Boolean(opts.matchesFn ? opts.matchesFn(sel) : false),
      closest: (sel) => {
        if (opts.onClosest) opts.onClosest(sel);
        return opts.closestResult || null;
      },
      querySelectorAll: () => opts.subImgs || [],
      querySelector: () => null,
      appendChild(child) {
        if (child) {
          this.children.push(child);
          child.parentNode = this;
          child.parentElement = this;
        }
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        if (child) { child.parentNode = null; child.parentElement = null; }
        return child;
      },
      remove() {
        if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
          this.parentNode.removeChild(this);
        }
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode || cur.parentElement;
        }
        return false;
      },
      addEventListener() { },
      removeEventListener() { }
    };
    return node;
  };
  const lbDoc = {
    nodeType: 9,
    hidden: false,
    documentElement: createObsNode('html'),
    head: createObsNode('head'),
    body: createObsNode('body'),
    createElement: (tag) => createObsNode(tag),
    addEventListener() { },
    removeEventListener() { },
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null
  };
  const lbWin = {
    document: lbDoc,
    location: { href: 'https://antigravity.local/c/w36-lb', pathname: '/c/w36-lb', search: '' },
    addEventListener() { },
    removeEventListener() { },
    getComputedStyle: () => ({ getPropertyValue: () => '' })
  };
  class CaptureObserver {
    constructor(cb) { this.cb = cb; observers.push(this); }
    observe() { }
    disconnect() { }
  }
  const lbSandbox = {
    console,
    Math,
    Date,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    WeakSet,
    JSON,
    RegExp,
    Error,
    TypeError,
    Promise,
    URL,
    URLSearchParams,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    performance,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => { },
    MutationObserver: CaptureObserver,
    window: lbWin,
    document: lbDoc,
    location: lbWin.location,
    getComputedStyle: lbWin.getComputedStyle
  };
  lbSandbox.globalThis = lbSandbox;
  lbSandbox.self = lbSandbox;
  vm.createContext(lbSandbox);
  vm.runInContext(lightboxSrc, lbSandbox, { filename: 'media-lightbox.js' });
  const viewer = lbSandbox.AGMediaLightbox.createMediaLightbox({
    t: (k) => k,
    readMedia: async () => ({ ok: false })
  });
  viewer.start();

  const bodyObserver = observers[0];
  assert.ok(bodyObserver);
  let targetClosestCount = 0;
  let siblingClosestCount = 0;
  const plainContainer = createObsNode('div', {
    onClosest(sel) {
      if (String(sel).includes('surface-composer')) targetClosestCount += 1;
    }
  });
  const batchNodes = Array.from({ length: 500 }, () => createObsNode('div', {
    onClosest(sel) {
      if (String(sel).includes('surface-composer')) siblingClosestCount += 1;
    }
  }));
  bodyObserver.cb([{ type: 'childList', target: plainContainer, addedNodes: batchNodes, removedNodes: [] }]);
  assert.equal(targetClosestCount, 1);
  assert.equal(siblingClosestCount, 0);

  let attachmentRootQueries = 0;
  const queuedRoot = createObsNode('div', {
    attrs: { 'data-queued-msg-id': 'q-1' }
  });
  queuedRoot.querySelectorAll = () => {
    attachmentRootQueries += 1;
    return [];
  };
  bodyObserver.cb([{ type: 'childList', target: plainContainer, addedNodes: [queuedRoot], removedNodes: [] }]);
  assert.equal(attachmentRootQueries, 1);
  viewer.dispose?.();
});

test('W36-PR559-5: dual-target build via AG_RENDERER_OUT, strict i18n zero violations and banned wording/animation/star-founder guardrails', () => {
  const audit = runStrictI18nAudit({ rootDir: ROOT });
  assert.equal(audit.ok, true);
  assert.equal(audit.totalViolations, 0);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w36-pr559-build-'));
  const prevOut = process.env.AG_RENDERER_OUT;
  try {
    const desktopOut = path.join(tmpDir, 'meter-renderer.desktop.js');
    const ideOut = path.join(tmpDir, 'meter-renderer.ide.js');
    process.env.AG_RENDERER_OUT = desktopOut;
    const desktopRes = buildRenderer({ targetFile: desktopOut });
    assert.ok(desktopRes.bytes > 100000);
    process.env.AG_RENDERER_OUT = ideOut;
    const ideRes = buildRenderer({ target: 'ide', targetFile: ideOut });
    assert.ok(ideRes.bytes > 50000);

    const desktopCode = fs.readFileSync(desktopOut, 'utf8');
    assert.ok(desktopCode.includes('is-on-splitter'));
    assert.ok(desktopCode.includes('data-pane-resizing'));
    assert.ok(desktopCode.includes('clip-path: inset(-68px 0px -20px -24px)'));
    assert.ok(desktopCode.includes('const inComposer = Boolean(target.closest?.(syncPreindexScope))'));
  } finally {
    if (prevOut === undefined) delete process.env.AG_RENDERER_OUT;
    else process.env.AG_RENDERER_OUT = prevOut;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const touchedFiles = [
    'lib/meter-media-preview.js',
    'lib/meter-session-storage-stats.js',
    'scripts/audit-ui-interactions.mjs',
    'src/renderer/colors.js',
    'src/renderer/command-palette-and-nav.js',
    'src/renderer/execution-trace.js',
    'src/renderer/media-lightbox.js'
  ];
  for (const rel of touchedFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.doesNotMatch(src, /Pro\s+Max/i, `${rel} must not contain banned branding text`);
  }
});
