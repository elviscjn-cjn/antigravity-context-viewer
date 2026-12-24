'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const storageStats = require('../lib/meter-session-storage-stats.js');
const storageUi = require('../src/renderer/session-storage-ui.js');

async function createIsolatedTempRoot(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ag-w12-pro2-storage-'));
  t.after(async () => {
    try {
      await fsp.rm(dir, { recursive: true, force: true });
    } catch { }
  });
  return dir;
}

async function writeAgedFile(filePath, sizeBytes, mtimeMs, fillByte = 0x61) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const buf = Buffer.alloc(sizeBytes, fillByte);
  await fsp.writeFile(filePath, buf);
  const dt = new Date(mtimeMs);
  await fsp.utimes(filePath, dt, dt);
  return buf;
}

function recomputeManifestHash(manifest) {
  const core = {
    version: Number(manifest.version) || 1,
    txId: String(manifest.txId || ''),
    createdAt: Number(manifest.createdAt) || 0,
    totalReclaimedBytes: Number(manifest.totalReclaimedBytes) || 0,
    fileCount: Number(manifest.fileCount) || 0,
    policy: manifest.policy || null,
    entries: Array.isArray(manifest.entries) ? manifest.entries : []
  };
  return crypto.createHash('sha256').update(Buffer.from(JSON.stringify(core), 'utf8')).digest('hex');
}

function createInteractiveMiniDom(winOverrides = {}) {
  const mutationObservers = [];

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
      mutationObservers.push(this);
    }

    observe() {
      this.connected = true;
    }

    disconnect() {
      this.connected = false;
    }

    trigger(records) {
      if (this.connected) {
        this.cb(records, this);
      }
    }
  }

  class MiniClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }

    syncFromString(str) {
      this.set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }

    add(...names) {
      for (const n of names) if (n) this.set.add(n);
      this.el._className = Array.from(this.set).join(' ');
    }

    remove(...names) {
      for (const n of names) this.set.delete(n);
      this.el._className = Array.from(this.set).join(' ');
    }

    contains(name) {
      return this.set.has(name);
    }
  }

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {};
      this.classList = new MiniClassList(this);
      this._className = '';
      this._textContent = '';
      this._innerHTML = '';
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.type = '';
      this._rect = { left: 600, top: 8, right: 680, bottom: 32, width: 80, height: 24 };
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    get firstChild() {
      return this.children[0] || null;
    }

    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }

    get id() {
      return this.attrs.get('id') || '';
    }

    set id(val) {
      this.setAttribute('id', String(val || ''));
    }

    get className() {
      return this._className;
    }

    set className(val) {
      this._className = String(val || '');
      this.classList.syncFromString(this._className);
      this.attrs.set('class', this._className);
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }

    set textContent(val) {
      this.children = [];
      this._textContent = String(val ?? '');
      this._innerHTML = this._textContent;
    }

    get innerHTML() {
      return this._innerHTML;
    }

    set innerHTML(val) {
      this._innerHTML = String(val || '');
      this.children = [];
      this._textContent = '';
      if (this._innerHTML.includes('<span class="ag-topbar-storage-text">')) {
        const sp = this.ownerDocument.createElement('span');
        sp.className = 'ag-topbar-storage-text';
        this.appendChild(sp);
      } else if (this._innerHTML.includes('<span></span>')) {
        const sp = this.ownerDocument.createElement('span');
        this.appendChild(sp);
      }
    }

    getBoundingClientRect() {
      return this._rect;
    }

    setAttribute(name, value) {
      const k = String(name);
      const v = String(value);
      this.attrs.set(k, v);
      if (k === 'class') {
        this._className = v;
        this.classList.syncFromString(v);
      }
    }

    getAttribute(name) {
      const k = String(name);
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }

    removeAttribute(name) {
      this.attrs.delete(String(name));
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this.children.push(child);
      return child;
    }

    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      if (newNode.parentElement) newNode.parentElement.removeChild(newNode);
      newNode.parentElement = this;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }

    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }

    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    closest(selector) {
      const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
      let cur = this;
      while (cur) {
        if (groups.some((g) => matchesCompound(cur, g))) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    dispatchEvent(event) {
      const ev = event || { type: '' };
      if (!ev.target) ev.target = this;
      let stopped = false;
      ev.stopPropagation = () => { stopped = true; };
      ev.preventDefault = () => { ev.defaultPrevented = true; };
      let cur = this;
      while (cur) {
        const set = cur.listeners.get(ev.type);
        if (set) {
          for (const fn of Array.from(set)) fn(ev);
        }
        if (stopped) break;
        cur = cur.parentElement;
      }
      return !ev.defaultPrevented;
    }

    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click' });
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    querySelectorAll(selector) {
      const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (groups.some((g) => matchesCompound(child, g))) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
  }

  function matchesSingle(el, token) {
    let rem = token.trim();
    if (!rem) return false;
    const tagMatch = rem.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[1].toUpperCase()) return false;
      rem = rem.slice(tagMatch[0].length);
    }
    while (rem.length > 0) {
      if (rem.startsWith('#')) {
        const m = rem.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        rem = rem.slice(m[0].length);
        continue;
      }
      if (rem.startsWith('.')) {
        const m = rem.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m || !el.classList.contains(m[1])) return false;
        rem = rem.slice(m[0].length);
        continue;
      }
      if (rem.startsWith('[')) {
        const closeIdx = rem.indexOf(']');
        if (closeIdx < 0) return false;
        const inner = rem.slice(1, closeIdx).trim();
        rem = rem.slice(closeIdx + 1);
        const am = inner.match(/^([a-zA-Z0-9_:-]+)(?:(\*=|=)"([^"]*)")?(?:\s+i)?$/);
        if (!am) return false;
        const [, attrName, op, expected] = am;
        const actual = el.getAttribute(attrName);
        if (actual === null) return false;
        if (op === '=' && actual !== expected) return false;
        if (op === '*=' && !actual.toLowerCase().includes(expected.toLowerCase())) return false;
        continue;
      }
      return false;
    }
    return true;
  }

  function matchesCompound(el, selector) {
    const parts = selector.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return false;
    if (!matchesSingle(el, parts[parts.length - 1])) return false;
    let anc = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      while (anc && !matchesSingle(anc, parts[i])) anc = anc.parentElement;
      if (!anc) return false;
      anc = anc.parentElement;
    }
    return true;
  }

  const docListeners = new Map();
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) {
      return new MiniElement(tag, doc);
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
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (!set) return true;
      for (const fn of Array.from(set)) fn(ev);
      return true;
    },
    getListenerCount(type) {
      return docListeners.get(type)?.size || 0;
    }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    innerWidth: 1280,
    MutationObserver: FakeMutationObserver,
    location: {
      pathname: '/',
      search: '',
      hash: ''
    },
    navigator: {
      clipboard: {
        writeText: async () => {}
      }
    },
    ...winOverrides
  };

  return { doc, win, mutationObservers };
}

test('R12-03-1: restoreReclaimedStorage 强制校验合法会话 ID 与受管 brain 根目录归属', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t);
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const outsideDir = path.join(tmpRoot, 'outside-target');
  const nowMs = Date.UTC(2026, 11, 25, 4, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid = 'conv-vault-bound';
  const scratchFile = path.join(appDataDir, 'brain', cid, 'scratch', 'temp.bin');
  await writeAgedFile(scratchFile, 4096, expiredMtime, 0x42);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const rec = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cid]
  });
  assert.equal(rec.ok, true);
  assert.equal(fs.existsSync(scratchFile), false);

  const manifestPath = rec.vaultManifestPath;
  const origManifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));

  const badIdManifest = {
    ...origManifest,
    entries: origManifest.entries.map((e) => ({ ...e, conversationId: '../evil-id' }))
  };
  badIdManifest.manifestHash = recomputeManifestHash(badIdManifest);
  await fsp.writeFile(manifestPath, JSON.stringify(badIdManifest, null, 2), 'utf8');

  const badIdRes = await scanner.restoreReclaimedStorage(rec.txId);
  assert.equal(badIdRes.ok, false);
  assert.equal(badIdRes.errorCode, 'INVALID_CONVERSATION_ID');
  assert.equal(fs.existsSync(scratchFile), false);

  const outsideManifest = {
    ...origManifest,
    entries: origManifest.entries.map((e) => ({ ...e, sessionDir: path.join(outsideDir, cid) }))
  };
  outsideManifest.manifestHash = recomputeManifestHash(outsideManifest);
  await fsp.writeFile(manifestPath, JSON.stringify(outsideManifest, null, 2), 'utf8');

  const outsideRes = await scanner.restoreReclaimedStorage(rec.txId);
  assert.equal(outsideRes.ok, false);
  assert.equal(outsideRes.errorCode, 'SESSION_DIR_OUTSIDE_MANAGED_BRAIN');
  assert.equal(fs.existsSync(path.join(outsideDir, cid, 'scratch', 'temp.bin')), false);

  const crossSessionManifest = {
    ...origManifest,
    entries: origManifest.entries.map((e) => ({
      ...e,
      sessionDir: path.join(appDataDir, 'brain', 'other-session-id')
    }))
  };
  crossSessionManifest.manifestHash = recomputeManifestHash(crossSessionManifest);
  await fsp.writeFile(manifestPath, JSON.stringify(crossSessionManifest, null, 2), 'utf8');

  const crossRes = await scanner.restoreReclaimedStorage(rec.txId);
  assert.equal(crossRes.ok, false);
  assert.equal(crossRes.errorCode, 'SESSION_DIR_OUTSIDE_MANAGED_BRAIN');
  assert.equal(fs.existsSync(path.join(appDataDir, 'brain', 'other-session-id', 'scratch', 'temp.bin')), false);
});

test('R12-03-2: restoreReclaimedStorage 逐级 safeLstat 拒绝软链接/目录联接点父目录与目标文件', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t);
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const escapeDir = path.join(tmpRoot, 'escaped-destination');
  await fsp.mkdir(escapeDir, { recursive: true });

  const nowMs = Date.UTC(2026, 11, 25, 4, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid = 'conv-symlink-guard';
  const sessionDir = path.join(appDataDir, 'brain', cid);
  const scratchDir = path.join(sessionDir, 'scratch');
  const scratchFile = path.join(scratchDir, 'spill.bin');
  await writeAgedFile(scratchFile, 2048, expiredMtime, 0x55);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const rec = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cid]
  });
  assert.equal(rec.ok, true);
  assert.equal(fs.existsSync(scratchFile), false);

  await fsp.mkdir(sessionDir, { recursive: true });
  await fsp.rm(scratchDir, { recursive: true, force: true });
  await fsp.symlink(escapeDir, scratchDir, process.platform === 'win32' ? 'junction' : 'dir');

  const parentSymlinkRes = await scanner.restoreReclaimedStorage(rec.txId);
  assert.equal(parentSymlinkRes.ok, false);
  assert.equal(parentSymlinkRes.errorCode, 'SYMLINK_PATH_BLOCKED');
  assert.equal(fs.existsSync(path.join(escapeDir, 'spill.bin')), false);

  await fsp.unlink(scratchDir);

  const targetAbsNorm = path.resolve(scratchFile).toLowerCase();
  const mockFs = {
    existsSync: fs.existsSync,
    promises: {
      ...fs.promises,
      lstat: async (p) => {
        if (path.resolve(p).toLowerCase() === targetAbsNorm) {
          return {
            isSymbolicLink: () => true,
            isFile: () => false,
            isDirectory: () => false,
            size: 0,
            mtimeMs: nowMs
          };
        }
        return fs.promises.lstat(p);
      }
    }
  };
  const targetSymlinkScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    fs: mockFs,
    persistThrottleMs: 0
  });
  const targetSymlinkRes = await targetSymlinkScanner.restoreReclaimedStorage(rec.txId);
  assert.equal(targetSymlinkRes.ok, false);
  assert.equal(targetSymlinkRes.errorCode, 'SYMLINK_PATH_BLOCKED');
  assert.equal(fs.existsSync(scratchFile), false);
});

test('R12-03-3: restoreReclaimedStorage 写入 restoredAt 并实现幂等与并发防重入保护', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t);
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 4, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid = 'conv-idempotent-restore';
  const scratchFile = path.join(appDataDir, 'brain', cid, 'scratch', 'item.log');
  await writeAgedFile(scratchFile, 3072, expiredMtime, 0x33);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const rec = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cid]
  });
  assert.equal(rec.ok, true);

  const [first, concurrent] = await Promise.all([
    scanner.restoreReclaimedStorage(rec.txId),
    scanner.restoreReclaimedStorage(rec.txId)
  ]);

  const outcomes = [first, concurrent];
  const okOutcomes = outcomes.filter((r) => r.ok === true);
  const blockedOutcomes = outcomes.filter((r) => r.ok === false);
  assert.equal(okOutcomes.length, 1);
  assert.equal(blockedOutcomes.length, 1);
  assert.ok(['TX_RESTORE_IN_PROGRESS', 'TX_ALREADY_RESTORED'].includes(blockedOutcomes[0].errorCode));
  assert.ok(Number(okOutcomes[0].restoredAt) > 0);

  const manifestAfter = JSON.parse(await fsp.readFile(rec.vaultManifestPath, 'utf8'));
  assert.ok(Number(manifestAfter.restoredAt) > 0);

  await fsp.writeFile(scratchFile, Buffer.from('user-edited-after-restore', 'utf8'));
  const secondRestore = await scanner.restoreReclaimedStorage(rec.txId);
  assert.equal(secondRestore.ok, false);
  assert.equal(secondRestore.alreadyRestored, true);
  assert.equal(secondRestore.errorCode, 'TX_ALREADY_RESTORED');
  assert.equal(await fsp.readFile(scratchFile, 'utf8'), 'user-edited-after-restore');
});

test('R12-03-4: ensureCacheLoaded 监听 mtimeMs 热重载，全量扫描裁剪磁盘已不存在会话残留键', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t);
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 4, 0, 0);

  const keepCid = 'conv-cache-keep';
  const staleCid = 'conv-cache-stale';
  await writeAgedFile(path.join(appDataDir, 'brain', keepCid, 'notes.md'), 1024, nowMs - 10000);
  await writeAgedFile(path.join(appDataDir, 'brain', staleCid, 'notes.md'), 2048, nowMs - 10000);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const initialScan = await scanner.scanAllSessionsStorage({ nowMs, persistNow: true });
  assert.equal(initialScan.ok, true);
  assert.equal(initialScan.sessions.length, 2);

  const cachePath = initialScan.cachePath;
  const rawCache = JSON.parse(await fsp.readFile(cachePath, 'utf8'));
  const keepKey = Object.keys(rawCache.sessions).find((k) => k.endsWith(`::${keepCid}`));
  const staleKey = Object.keys(rawCache.sessions).find((k) => k.endsWith(`::${staleCid}`));
  assert.ok(keepKey && staleKey);

  rawCache.sessions[keepKey].title = '外部热重载标题-V2';
  await fsp.writeFile(cachePath, JSON.stringify(rawCache, null, 2), 'utf8');
  const bumpedTime = new Date(Date.now() + 5000);
  await fsp.utimes(cachePath, bumpedTime, bumpedTime);

  const reloadedSingle = await scanner.scanSessionStorage(keepCid, { nowMs });
  assert.equal(reloadedSingle.ok, true);
  assert.equal(reloadedSingle.session.title, '外部热重载标题-V2');

  await fsp.rm(path.join(appDataDir, 'brain', staleCid), { recursive: true, force: true });

  const partialScan = await scanner.scanAllSessionsStorage({ nowMs, conversationIds: [keepCid], persistNow: true });
  assert.equal(partialScan.sessions.length, 1);

  const fullScan = await scanner.scanAllSessionsStorage({ nowMs, persistNow: true });
  assert.equal(fullScan.ok, true);
  assert.deepEqual(fullScan.sessions.map((s) => s.conversationId), [keepCid]);

  const prunedCache = JSON.parse(await fsp.readFile(cachePath, 'utf8'));
  assert.equal(Boolean(prunedCache.sessions[staleKey]), false);
  assert.equal(Boolean(prunedCache.sessions[keepKey]), true);
});

test('R12-04-1: resolveActiveConversationIdNow 补齐 2.43.1 双窗格 focused 与路径解析，无匹配时不回退 sessions[0]', () => {
  const MB = 1024 * 1024;
  const { doc, win } = createInteractiveMiniDom();

  const header = doc.createElement('header');
  header.setAttribute('data-testid', 'conversation-header');
  doc.body.appendChild(header);

  const snapshot = {
    sessions: [
      {
        conversationId: 'sess-giant-first',
        title: '全盘第一大会话',
        totalBytes: 200 * MB,
        transcriptBytes: 100 * MB,
        mediaBytes: 80 * MB,
        tempSystemBytes: 15 * MB,
        artifactOtherBytes: 5 * MB,
        reclaimableBytes: 10 * MB,
        fileCount: 40
      },
      {
        conversationId: 'sess-pane-b',
        title: '双窗格右窗会话',
        totalBytes: 12 * MB,
        transcriptBytes: 6 * MB,
        mediaBytes: 2 * MB,
        tempSystemBytes: 3 * MB,
        artifactOtherBytes: 1 * MB,
        reclaimableBytes: 2 * MB,
        fileCount: 10
      },
      {
        conversationId: 'sess-route-c',
        title: '路径会话 C',
        totalBytes: 5 * MB,
        transcriptBytes: 3 * MB,
        mediaBytes: 1 * MB,
        tempSystemBytes: 0,
        artifactOtherBytes: 1 * MB,
        reclaimableBytes: 0,
        fileCount: 6
      }
    ]
  };

  win.location.pathname = '/c/sess-route-c';
  win.location.search = '?focused=%22sess-pane-b%22';

  const ctrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    observeMutations: false,
    initialSnapshot: snapshot
  });
  ctrl.start();

  const pillFocused = doc.getElementById('ag-topbar-storage-pill');
  assert.ok(pillFocused);
  assert.equal(doc.getElementById('ag-topbar-storage-wrap').getAttribute('data-session-id'), 'sess-pane-b');
  assert.ok(pillFocused.textContent.includes('12.0 MB'));

  win.location.search = '';
  ctrl.syncTopbarPill();
  assert.equal(doc.getElementById('ag-topbar-storage-wrap').getAttribute('data-session-id'), 'sess-route-c');

  win.location.search = '?focused=_new';
  ctrl.syncTopbarPill();
  assert.equal(doc.getElementById('ag-topbar-storage-pill'), null);

  win.location.pathname = '/';
  win.location.search = '';
  win.__TSR_ROUTER__ = {
    state: {
      location: {
        pathname: '/c/sess-route-c',
        search: { focused: 'sess-pane-b' }
      }
    }
  };
  ctrl.syncTopbarPill();
  assert.equal(doc.getElementById('ag-topbar-storage-wrap').getAttribute('data-session-id'), 'sess-pane-b');

  win.__TSR_ROUTER__ = {
    state: {
      location: {
        pathname: '/new',
        search: {}
      }
    }
  };
  ctrl.syncTopbarPill();
  assert.equal(doc.getElementById('ag-topbar-storage-pill'), null);

  win.__TSR_ROUTER__ = null;
  win.location.pathname = '/';
  win.location.search = '';
  ctrl.syncTopbarPill();
  assert.equal(doc.getElementById('ag-topbar-storage-pill'), null);

  ctrl.dispose();
});

test('R12-04-2: 隐藏期间脏标记与 visibilitychange 唤醒补偿刷新，dispose 时彻底解绑', () => {
  const MB = 1024 * 1024;
  const { doc, win, mutationObservers } = createInteractiveMiniDom();

  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const row1 = doc.createElement('div');
  row1.setAttribute('data-testid', 'conversation-row-sidebar');
  row1.setAttribute('data-cascade-id', 'sess-1');
  sidebar.appendChild(row1);
  doc.body.appendChild(sidebar);

  const ctrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    showTopbarPill: false,
    showSidebarBadges: true,
    initialSnapshot: {
      sessions: [
        { conversationId: 'sess-1', totalBytes: 4 * MB, transcriptBytes: 4 * MB, mediaBytes: 0, tempSystemBytes: 0, artifactOtherBytes: 0, reclaimableBytes: 0, fileCount: 3 },
        { conversationId: 'sess-2', totalBytes: 8 * MB, transcriptBytes: 8 * MB, mediaBytes: 0, tempSystemBytes: 0, artifactOtherBytes: 0, reclaimableBytes: 0, fileCount: 5 }
      ]
    }
  });
  ctrl.start();

  assert.equal(doc.getListenerCount('visibilitychange'), 1);
  assert.equal(ctrl.getStats().visibilityListenerActive, true);
  assert.ok(row1.querySelector('span[data-ag-session-storage-badge="true"]'));

  doc.hidden = true;
  doc.visibilityState = 'hidden';

  const row2 = doc.createElement('div');
  row2.setAttribute('data-testid', 'conversation-row-sidebar');
  row2.setAttribute('data-cascade-id', 'sess-2');
  sidebar.appendChild(row2);

  assert.equal(mutationObservers.length, 1);
  mutationObservers[0].trigger([{ target: sidebar, addedNodes: [row2] }]);

  assert.equal(row2.querySelector('span[data-ag-session-storage-badge="true"]'), null);
  assert.equal(ctrl.getStats().dirtyWhileHidden, true);

  doc.hidden = false;
  doc.visibilityState = 'visible';
  doc.dispatchEvent({ type: 'visibilitychange' });

  assert.equal(ctrl.getStats().dirtyWhileHidden, false);
  const badge2 = row2.querySelector('span[data-ag-session-storage-badge="true"]');
  assert.ok(badge2);
  assert.equal(badge2.textContent, '8M');

  ctrl.dispose();
  assert.equal(doc.getListenerCount('visibilitychange'), 0);
  assert.equal(ctrl.getStats().visibilityListenerActive, false);
  doc.dispatchEvent({ type: 'visibilitychange' });
});

test('R12-04-3: 复制诊断按钮必须 await 剪贴板写入成功后才切已复制态，写入失败绝不伪造成功态', async () => {
  const MB = 1024 * 1024;
  let resolveClip = null;
  let rejectClip = null;
  let mode = 'pending';

  const { doc, win } = createInteractiveMiniDom({
    navigator: {
      clipboard: {
        writeText: () => {
          if (mode === 'pending') {
            return new Promise((resolve) => { resolveClip = resolve; });
          }
          if (mode === 'reject') {
            return new Promise((_, reject) => { rejectClip = reject; });
          }
          return Promise.resolve();
        }
      }
    }
  });

  const header = doc.createElement('header');
  header.setAttribute('data-testid', 'conversation-header');
  doc.body.appendChild(header);

  const ctrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    observeMutations: false,
    getActiveConversationId: () => 'sess-copy-1',
    initialSnapshot: {
      sessions: [
        {
          conversationId: 'sess-copy-1',
          title: '剪贴板异步态测试',
          totalBytes: 64 * MB,
          transcriptBytes: 10 * MB,
          mediaBytes: 4 * MB,
          tempSystemBytes: 48 * MB,
          artifactOtherBytes: 2 * MB,
          reclaimableBytes: 40 * MB,
          fileCount: 22
        }
      ]
    }
  });
  ctrl.start();

  ctrl.openTopbarPopover();
  const quickBtn = doc.getElementById('ag-topbar-copy-session-storage-btn');
  assert.ok(quickBtn);

  mode = 'reject';
  quickBtn.click();
  rejectClip(new Error('clipboard denied'));
  await new Promise((r) => setImmediate(r));
  assert.equal(quickBtn.getAttribute('data-copied'), null);
  assert.equal(ctrl.getLastCopiedSessionMarkdown(), '');

  mode = 'pending';
  quickBtn.click();
  assert.equal(quickBtn.getAttribute('data-copied'), null);
  resolveClip();
  await new Promise((r) => setImmediate(r));
  assert.equal(quickBtn.getAttribute('data-copied'), 'true');
  assert.ok(ctrl.getLastCopiedSessionMarkdown().includes('64.0 MB'));

  ctrl.openCleanupCenter({ refreshOnOpen: false });
  const healthBtn = doc.getElementById('ag-scc-copy-health-btn');
  assert.ok(healthBtn);

  mode = 'reject';
  healthBtn.click();
  rejectClip(new Error('clipboard blocked'));
  await new Promise((r) => setImmediate(r));
  assert.equal(doc.getElementById('ag-scc-copy-health-btn').getAttribute('data-copied'), null);
  assert.equal(ctrl.getLastCopiedHealthMarkdown(), '');

  mode = 'pending';
  healthBtn.click();
  assert.equal(doc.getElementById('ag-scc-copy-health-btn').getAttribute('data-copied'), null);
  resolveClip();
  await new Promise((r) => setImmediate(r));
  assert.equal(doc.getElementById('ag-scc-copy-health-btn').getAttribute('data-copied'), 'true');
  assert.ok(ctrl.getLastCopiedHealthMarkdown().includes('剪贴板异步态测试'));

  ctrl.dispose();
});

test('R12-04-4: 停止覆写宿主原生会话行的 data-theme 属性，改为仅写插件自有徽标属性', () => {
  const MB = 1024 * 1024;
  const css = storageUi.buildSessionStorageCss();
  assert.equal(
    css.includes('[data-testid="conversation-row-sidebar"][data-ag-has-storage-badge="true"][data-theme="light"]'),
    false
  );
  assert.ok(css.includes('span[data-ag-session-storage-badge="true"][data-ag-storage-theme="light"]'));

  const { doc, win } = createInteractiveMiniDom();
  const sidebar = doc.createElement('aside');

  const rowWithHostTheme = doc.createElement('div');
  rowWithHostTheme.setAttribute('data-testid', 'conversation-row-sidebar');
  rowWithHostTheme.setAttribute('data-cascade-id', 'sess-a');
  rowWithHostTheme.setAttribute('data-theme', 'host-native-theme');

  const rowWithoutHostTheme = doc.createElement('div');
  rowWithoutHostTheme.setAttribute('data-testid', 'conversation-row-sidebar');
  rowWithoutHostTheme.setAttribute('data-cascade-id', 'sess-b');

  sidebar.appendChild(rowWithHostTheme);
  sidebar.appendChild(rowWithoutHostTheme);
  doc.body.appendChild(sidebar);

  const ctrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    observeMutations: false,
    showTopbarPill: false,
    initialSnapshot: {
      sessions: [
        { conversationId: 'sess-a', totalBytes: 2 * MB, transcriptBytes: 2 * MB, mediaBytes: 0, tempSystemBytes: 0, artifactOtherBytes: 0, reclaimableBytes: 0, fileCount: 2 },
        { conversationId: 'sess-b', totalBytes: 60 * MB, transcriptBytes: 60 * MB, mediaBytes: 0, tempSystemBytes: 0, artifactOtherBytes: 0, reclaimableBytes: 0, fileCount: 9 }
      ]
    }
  });
  ctrl.start();

  assert.equal(rowWithHostTheme.getAttribute('data-theme'), 'host-native-theme');
  assert.equal(rowWithoutHostTheme.getAttribute('data-theme'), null);

  const badgeA = rowWithHostTheme.querySelector('span[data-ag-session-storage-badge="true"]');
  const badgeB = rowWithoutHostTheme.querySelector('span[data-ag-session-storage-badge="true"]');
  assert.equal(badgeA.getAttribute('data-ag-storage-theme'), 'dark');
  assert.equal(badgeB.getAttribute('data-ag-storage-theme'), 'dark');

  ctrl.setTheme('light');
  assert.equal(rowWithHostTheme.getAttribute('data-theme'), 'host-native-theme');
  assert.equal(rowWithoutHostTheme.getAttribute('data-theme'), null);
  assert.equal(badgeA.getAttribute('data-ag-storage-theme'), 'light');
  assert.equal(badgeB.getAttribute('data-ag-storage-theme'), 'light');

  ctrl.dispose();
  assert.equal(rowWithHostTheme.getAttribute('data-theme'), 'host-native-theme');
  assert.equal(rowWithoutHostTheme.getAttribute('data-theme'), null);
});
