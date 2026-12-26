'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');

process.env.AG_METER_TEST_MODE = '1';

const bookmarksMod = require('../lib/meter-session-bookmarks.js');
const storageStats = require('../lib/meter-session-storage-stats.js');
const sessionBatch = require('../lib/meter-session-batch.js');
const configSync = require('../lib/meter-config-sync.js');
const navMod = require('../src/renderer/command-palette-and-nav.js');
const storageUi = require('../src/renderer/session-storage-ui.js');

async function waitUntil(predicate, timeoutMs = 2000, stepMs = 15) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return Boolean(predicate());
}

async function createIsolatedTempRoot(t, prefix = 'acv-bookmarks-persist-gc-') {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function writeAgedFile(absPath, content, mtimeMs) {
  await fsp.mkdir(path.dirname(absPath), { recursive: true });
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  await fsp.writeFile(absPath, buf);
  if (Number.isFinite(mtimeMs)) {
    const dt = new Date(mtimeMs);
    await fsp.utimes(absPath, dt, dt);
  }
}

function createFakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(String(k), String(v));
    },
    removeItem(k) {
      map.delete(String(k));
    },
    clear() {
      map.clear();
    },
    dump() {
      return Object.fromEntries(map.entries());
    }
  };
}

function createMiniDom() {
  class MiniClassList {
    constructor(owner) {
      this._owner = owner;
    }
    _tokens() {
      return String(this._owner.className || '').split(/\s+/).filter(Boolean);
    }
    contains(cls) {
      return this._tokens().includes(cls);
    }
    add(...items) {
      const set = new Set(this._tokens());
      for (const it of items) if (it) set.add(it);
      this._owner.className = Array.from(set).join(' ');
    }
    remove(...items) {
      const set = new Set(this._tokens());
      for (const it of items) set.delete(it);
      this._owner.className = Array.from(set).join(' ');
    }
    toggle(cls, force) {
      const next = force !== undefined ? Boolean(force) : !this.contains(cls);
      if (next) this.add(cls);
      else this.remove(cls);
      return next;
    }
  }

  class MiniElement {
    constructor(tagName, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.parentElement = null;
      this.children = [];
      this.attributes = new Map();
      this.listeners = new Map();
      this.style = {};
      this.dataset = {};
      this.classList = new MiniClassList(this);
      this._text = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.type = '';
      this.placeholder = '';
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    }

    get firstChild() {
      return this.children[0] || null;
    }

    get parentNode() {
      return this.parentElement;
    }

    get id() {
      return this.attributes.get('id') || '';
    }
    set id(val) {
      if (val) this.attributes.set('id', String(val));
      else this.attributes.delete('id');
    }

    get className() {
      return this.attributes.get('class') || '';
    }
    set className(val) {
      if (val) this.attributes.set('class', String(val));
      else this.attributes.delete('class');
    }

    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      this.children = [];
      this._text = String(val == null ? '' : val);
    }

    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(val) {
      this._innerHTML = String(val == null ? '' : val);
      this.children = [];
      this._text = '';
      if (this._innerHTML.includes('<span></span>')) {
        const sp = this.ownerDocument.createElement('span');
        this.appendChild(sp);
      }
    }

    setAttribute(name, val) {
      const k = String(name);
      this.attributes.set(k, String(val));
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = String(val);
      }
    }
    getAttribute(name) {
      const k = String(name);
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    hasAttribute(name) {
      return this.attributes.has(String(name));
    }
    removeAttribute(name) {
      const k = String(name);
      this.attributes.delete(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      const idx = this.children.indexOf(ref);
      child.parentElement = this;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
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
    contains(node) {
      if (node === this) return true;
      for (const c of this.children) {
        if (c.contains(node)) return true;
      }
      return false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const eventObj = ev || { type: '' };
      eventObj.target = eventObj.target || this;
      let stopped = false;
      const origStop = eventObj.stopPropagation;
      eventObj.preventDefault = eventObj.preventDefault || (() => {});
      eventObj.stopPropagation = () => {
        stopped = true;
        if (typeof origStop === 'function') origStop.call(eventObj);
      };
      let cur = this;
      while (cur && !stopped) {
        eventObj.currentTarget = cur;
        const list = Array.from(cur.listeners?.get?.(eventObj.type) || []);
        for (const fn of list) {
          fn(eventObj);
          if (stopped) break;
        }
        cur = cur.parentElement || null;
      }
      return true;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    getBoundingClientRect() {
      return { left: 100, top: 10, right: 200, bottom: 34, width: 100, height: 24 };
    }
    matches(selector) {
      const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
      for (const sel of parts) {
        if (sel.startsWith('#')) {
          if (this.id === sel.slice(1)) return true;
          continue;
        }
        const attrMatch = sel.match(/^([a-z0-9_-]*)\[([^=\]]+)(?:="([^"]*)")?\]$/i);
        if (attrMatch) {
          const [, tag, attr, val] = attrMatch;
          if (tag && this.tagName !== tag.toUpperCase()) continue;
          if (val !== undefined) {
            if (this.getAttribute(attr) === val) return true;
          } else if (this.hasAttribute(attr)) {
            return true;
          }
          continue;
        }
        if (sel.startsWith('.')) {
          const cls = sel.slice(1);
          if (this.classList.contains(cls)) return true;
          continue;
        }
        if (/^[a-z0-9_-]+$/i.test(sel) && this.tagName === sel.toUpperCase()) return true;
      }
      return false;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (c.matches(selector)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  const doc = {
    nodeType: 9,
    activeElement: null,
    listeners: new Map(),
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
      if (!doc.listeners.has(type)) doc.listeners.set(type, new Set());
      doc.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      doc.listeners.get(type)?.delete(fn);
    }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const winListeners = new Map();
  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    CustomEvent: class FakeCustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const list = Array.from(winListeners.get(ev.type) || []);
      for (const fn of list) fn(ev);
      return true;
    },
    setTimeout,
    clearTimeout
  };

  return { doc, win, MiniElement };
}

test('backend meter-session-bookmarks: atomic CRUD, unchanged skip, tombstone anti-resurrection, orphan pruning & config-sync count', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-backend-');
  const stateDir = path.join(root, 'state');

  const longPreview = '长标题预览'.repeat(120);
  const add1 = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: {
      cascadeId: 'sess-alpha',
      stepIndex: 2,
      turnIndex: 0,
      role: 'user',
      preview: longPreview,
      createdAt: 1000
    }
  }, { stateDir, nowMs: 1000 });

  assert.equal(add1.ok, true);
  assert.equal(add1.added, true);
  assert.equal(add1.written, true);
  assert.equal(add1.totalCount, 1);
  assert.equal(add1.bookmarks[0].preview.length, bookmarksMod.MAX_PREVIEW_CHARS);

  const bmFilePath = bookmarksMod.resolveBookmarksFilePath({ stateDir });
  assert.equal(fs.existsSync(bmFilePath), true);

  const addDup = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: {
      cascadeId: 'sess-alpha',
      stepIndex: 2,
      turnIndex: 0,
      role: 'user',
      preview: 'ignored duplicate',
      createdAt: 1050
    }
  }, { stateDir, nowMs: 1050 });
  assert.equal(addDup.added, false);
  assert.equal(addDup.written, false);
  assert.equal(addDup.totalCount, 1);

  const add2 = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: {
      cascadeId: 'sess-beta',
      stepIndex: 5,
      turnIndex: 1,
      role: 'assistant',
      preview: 'Second session note',
      createdAt: 1100
    }
  }, { stateDir, nowMs: 1100 });
  assert.equal(add2.totalCount, 2);

  const backupOut = configSync.exportConfigBundle({ stateDir, appDataDir: path.join(root, 'app') });
  assert.equal(backupOut.ok, true);
  assert.ok(backupOut.meta.sections.includes('userMetadata'));
  const preview = configSync.previewConfigBundle(backupOut.bundle);
  assert.equal(preview.ok, true);
  assert.equal(preview.sectionsSummary.userMetadata.sessionBookmarksCount, 2);

  const rem1 = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'remove',
    id: 'sess-alpha::step:2'
  }, { stateDir, nowMs: 2000 });
  assert.equal(rem1.removed, true);
  assert.equal(rem1.totalCount, 1);

  const staleSync = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'sync',
    bookmarks: [
      { id: 'sess-alpha::step:2', cascadeId: 'sess-alpha', stepIndex: 2, turnIndex: 0, role: 'user', preview: 'stale', createdAt: 1000 }
    ]
  }, { stateDir, nowMs: 2100 });
  assert.equal(staleSync.mergedAdded, 0);
  assert.equal(staleSync.written, false);
  assert.equal(staleSync.totalCount, 1);
  assert.equal(staleSync.bookmarks[0].cascadeId, 'sess-beta');

  const freshReadd = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'sync',
    bookmarks: [
      { id: 'sess-alpha::step:2', cascadeId: 'sess-alpha', stepIndex: 2, turnIndex: 0, role: 'user', preview: 're-added', createdAt: 3000 }
    ]
  }, { stateDir, nowMs: 3000 });
  assert.equal(freshReadd.mergedAdded, 1);
  assert.equal(freshReadd.totalCount, 2);

  const pruned = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'pruneOrphans',
    activeSessionIds: ['sess-alpha']
  }, { stateDir, nowMs: 4000 });
  assert.equal(pruned.removedCount, 1);
  assert.equal(pruned.totalCount, 1);
  assert.equal(pruned.bookmarks[0].cascadeId, 'sess-alpha');

  const cleared = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'clearAll'
  }, { stateDir, nowMs: 5000 });
  assert.equal(cleared.removedCount, 1);
  assert.equal(cleared.fileBytes, 0);
  assert.equal(fs.existsSync(bmFilePath), false);
});

test('frontend dual-track persistence survives random localhost port rotation & blocks race overwrite', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-cross-port-');
  const stateDir = path.join(root, 'state');

  const backendCall = async (payload) => bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir });

  const storagePortA = createFakeStorage();
  const domA = createMiniDom();
  const ctrlA = navMod.createCommandPaletteAndNavController({
    document: domA.doc,
    window: domA.win,
    storage: storagePortA,
    bookmarksBackend: backendCall,
    getActiveSession: () => ({ cascadeId: 'conv-restart-1', title: 'Restart Demo' })
  });
  ctrlA.start();
  await ctrlA.syncBookmarksFromBackend();

  ctrlA.toggleBookmarkAt({ cascadeId: 'conv-restart-1', stepIndex: 1, turnIndex: 0, preview: 'Important design decision' });
  ctrlA.toggleBookmarkAt({ cascadeId: 'conv-restart-1', stepIndex: 4, turnIndex: 1, preview: 'Follow-up checklist' });
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(ctrlA.getBookmarks('conv-restart-1').length, 2);
  ctrlA.dispose();

  const storagePortB = createFakeStorage();
  assert.equal(storagePortB.getItem(navMod.BOOKMARKS_STORAGE_KEY), null);
  const domB = createMiniDom();
  const ctrlB = navMod.createCommandPaletteAndNavController({
    document: domB.doc,
    window: domB.win,
    storage: storagePortB,
    bookmarksBackend: backendCall,
    getActiveSession: () => ({ cascadeId: 'conv-restart-1', title: 'Restart Demo' })
  });
  ctrlB.start();
  await ctrlB.syncBookmarksFromBackend();

  const restoredOnPortB = ctrlB.getBookmarks('conv-restart-1');
  assert.equal(restoredOnPortB.length, 2, 'bookmarks must survive restart on blank new-port localStorage');
  assert.equal(restoredOnPortB[0].preview, 'Important design decision');
  assert.equal(restoredOnPortB[1].preview, 'Follow-up checklist');

  ctrlB.removeBookmark(restoredOnPortB[0].id);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ctrlB.getBookmarks('conv-restart-1').length, 1);
  ctrlB.dispose();

  const domA2 = createMiniDom();
  const ctrlA2 = navMod.createCommandPaletteAndNavController({
    document: domA2.doc,
    window: domA2.win,
    storage: storagePortA,
    bookmarksBackend: backendCall,
    getActiveSession: () => ({ cascadeId: 'conv-restart-1', title: 'Restart Demo' })
  });
  ctrlA2.start();
  await ctrlA2.syncBookmarksFromBackend();
  assert.equal(ctrlA2.getBookmarks('conv-restart-1').length, 1, 'tombstone must prevent stale port localStorage from resurrecting deleted bookmark');
  ctrlA2.dispose();

  let releaseSync;
  const syncGate = new Promise((resolve) => { releaseSync = resolve; });
  const racingBackend = async (payload) => {
    if (payload.action === 'sync') {
      await syncGate;
    }
    return bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir });
  };
  const domC = createMiniDom();
  const ctrlC = navMod.createCommandPaletteAndNavController({
    document: domC.doc,
    window: domC.win,
    storage: createFakeStorage(),
    bookmarksBackend: racingBackend,
    getActiveSession: () => ({ cascadeId: 'conv-other-2', title: 'Other Session' })
  });
  ctrlC.start();
  ctrlC.toggleBookmarkAt({ cascadeId: 'conv-other-2', stepIndex: 0, turnIndex: 0, preview: 'Fast click bookmark' });
  await new Promise((r) => setTimeout(r, 25));
  releaseSync();
  await new Promise((r) => setTimeout(r, 30));

  const diskFinal = bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks;
  assert.equal(diskFinal.length, 2, 'concurrent add during initial sync must preserve existing disk bookmarks');
  assert.ok(diskFinal.some((b) => b.cascadeId === 'conv-restart-1'));
  assert.ok(diskFinal.some((b) => b.cascadeId === 'conv-other-2'));
  ctrlC.dispose();
});

test('storage stats & vault GC: tracks pluginStorage/orphans without altering 4-category totalBytes, reclaims & SHA-256 restores', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-storage-gc-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();
  const oldMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  await writeAgedFile(path.join(appDataDir, 'brain', 'sess-live-1', '.system_generated', 'logs', 'transcript.jsonl'), '{"role":"user","text":"hello"}\n'.repeat(20), nowMs);
  await writeAgedFile(path.join(appDataDir, 'brain', 'sess-live-1', 'scratch', 'old_draft.txt'), 'x'.repeat(4096), oldMtime);
  await writeAgedFile(path.join(appDataDir, 'brain', 'sess-live-2', '.system_generated', 'logs', 'transcript.jsonl'), '{"role":"user","text":"world"}\n'.repeat(15), nowMs);

  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-live-1', stepIndex: 1, turnIndex: 0, preview: 'Live 1 bookmark A', createdAt: nowMs - 3000 }
  }, { stateDir });
  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-live-1', stepIndex: 3, turnIndex: 1, preview: 'Live 1 bookmark B', createdAt: nowMs - 2000 }
  }, { stateDir });
  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-deleted-orphan', stepIndex: 7, turnIndex: 2, preview: 'Orphan from deleted session', createdAt: nowMs - 1000 }
  }, { stateDir });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const scanRes = await scanner.scanAllSessionsStorage({ nowMs });

  assert.equal(scanRes.ok, true);
  assert.equal(
    scanRes.totals.totalBytes,
    scanRes.totals.transcriptBytes + scanRes.totals.mediaBytes + scanRes.totals.tempSystemBytes + scanRes.totals.artifactOtherBytes
  );
  assert.equal(scanRes.sessionById['sess-live-1'].bookmarkCount, 2);
  assert.ok(scanRes.sessionById['sess-live-1'].bookmarkBytes > 0);
  assert.equal(scanRes.sessionById['sess-live-2'].bookmarkCount, 0);

  assert.ok(scanRes.pluginStorage);
  assert.equal(scanRes.pluginStorage.bookmarks.totalCount, 3);
  assert.equal(scanRes.pluginStorage.bookmarks.orphanCount, 1);
  assert.deepEqual(scanRes.pluginStorage.bookmarks.orphanSessionIds, ['sess-deleted-orphan']);
  assert.ok(scanRes.pluginStorage.bookmarks.orphanBytes > 0);
  assert.ok(scanRes.pluginStorage.totalBytes >= scanRes.pluginStorage.bookmarks.bytes);

  const bmFilePath = bookmarksMod.resolveBookmarksFilePath({ stateDir });
  const originalRawBuf = fs.readFileSync(bmFilePath);
  const originalSha256 = crypto.createHash('sha256').update(originalRawBuf).digest('hex');

  const blocked = await scanner.dispatchStorageCleanupAction({ action: 'reclaimBookmarks', mode: 'orphans', confirmed: false });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.errorCode, 'CONFIRMATION_REQUIRED');

  const pruneRes = await scanner.dispatchStorageCleanupAction({ action: 'reclaimBookmarks', mode: 'orphans', confirmed: true });
  assert.equal(pruneRes.ok, true);
  assert.equal(pruneRes.removedCount, 1);
  assert.equal(pruneRes.bookmarksChanged, true);
  assert.equal(pruneRes.bookmarks.length, 2);
  assert.ok(pruneRes.txId);
  assert.equal(pruneRes.pluginStorage.bookmarks.orphanCount, 0);

  const restoreOrphanRes = await scanner.dispatchStorageCleanupAction({ action: 'restore', txId: pruneRes.txId });
  assert.equal(restoreOrphanRes.ok, true);
  assert.equal(restoreOrphanRes.bookmarksChanged, true);
  assert.equal(restoreOrphanRes.restoredBookmarkCount, 3);
  assert.equal(restoreOrphanRes.restoredBookmarks.length, 3);
  const restoredBuf = fs.readFileSync(bmFilePath);
  assert.equal(crypto.createHash('sha256').update(restoredBuf).digest('hex'), originalSha256);

  const clearAllRes = await scanner.dispatchStorageCleanupAction({ action: 'reclaimBookmarks', mode: 'all', confirmed: true });
  assert.equal(clearAllRes.ok, true);
  assert.equal(clearAllRes.removedCount, 3);
  assert.equal(clearAllRes.deletedFileCount, 1);
  assert.equal(fs.existsSync(bmFilePath), false);
  assert.equal(clearAllRes.pluginStorage.bookmarks.totalCount, 0);

  const restoreAllRes = await scanner.dispatchStorageCleanupAction({ action: 'restore', txId: clearAllRes.txId });
  assert.equal(restoreAllRes.ok, true);
  assert.equal(restoreAllRes.restoredBookmarkCount, 3);
  assert.equal(fs.existsSync(bmFilePath), true);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(bmFilePath)).digest('hex'), originalSha256);

  const combinedRes = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    includeOrphanBookmarks: true,
    nowMs
  });
  assert.equal(combinedRes.ok, true);
  assert.equal(combinedRes.deletedFileCount, 1);
  assert.equal(combinedRes.removedBookmarkCount, 1);
  assert.equal(fs.existsSync(path.join(appDataDir, 'brain', 'sess-live-1', 'scratch', 'old_draft.txt')), false);
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks.length, 2);

  const combinedRestore = await scanner.restoreReclaimedStorage(combinedRes.txId);
  assert.equal(combinedRestore.ok, true);
  assert.equal(fs.existsSync(path.join(appDataDir, 'brain', 'sess-live-1', 'scratch', 'old_draft.txt')), true);
  assert.equal(combinedRestore.restoredBookmarkCount, 3);
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks.length, 3);
});

test('batch delete clears deleted session bookmarks and undo restores them atomically', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-batch-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'batch_state');

  await writeAgedFile(path.join(appDataDir, 'brain', 'sess-del-1', 'transcript.jsonl'), '{"msg":"one"}\n');
  await writeAgedFile(path.join(appDataDir, 'brain', 'sess-keep-2', 'transcript.jsonl'), '{"msg":"two"}\n');

  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-del-1', stepIndex: 0, turnIndex: 0, preview: 'Will be deleted with session', createdAt: 1000 }
  }, { stateDir });
  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-keep-2', stepIndex: 1, turnIndex: 0, preview: 'Must survive deletion', createdAt: 1100 }
  }, { stateDir });

  const token = sessionBatch.issueBatchConfirmToken({ action: 'delete', sessionIds: ['sess-del-1'] });
  const delRes = sessionBatch.batchDeleteSessionsWithBackup(
    { sessionIds: ['sess-del-1'], confirmed: true, confirmToken: token },
    { stateDir, appDataDir }
  );
  assert.equal(delRes.ok, true);
  assert.equal(delRes.removedBookmarkCount, 1);
  assert.equal(delRes.bookmarks.length, 1);
  assert.equal(delRes.bookmarks[0].cascadeId, 'sess-keep-2');

  const diskAfterDel = bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks;
  assert.equal(diskAfterDel.length, 1);
  assert.equal(diskAfterDel[0].cascadeId, 'sess-keep-2');

  const undoRes = sessionBatch.undoBatchTransaction(delRes.txId, { stateDir, appDataDir });
  assert.equal(undoRes.ok, true);
  assert.equal(undoRes.restoredBookmarkCount, 1);
  assert.equal(undoRes.restoredBookmarks.length, 2);
  assert.equal(fs.existsSync(path.join(appDataDir, 'brain', 'sess-del-1', 'transcript.jsonl')), true);

  const diskAfterUndo = bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks;
  assert.equal(diskAfterUndo.length, 2);
  assert.ok(diskAfterUndo.some((b) => b.cascadeId === 'sess-del-1' && b.preview === 'Will be deleted with session'));
});

test('Cleanup Center UI: plugin storage bar, orphan prune, 2-step clear all, undo restore & live bookmark event sync', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-ui-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  await writeAgedFile(path.join(appDataDir, 'brain', 'sess-ui-1', '.system_generated', 'logs', 'transcript.jsonl'), '{"msg":"ui"}\n'.repeat(10), nowMs);
  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-ui-1', stepIndex: 0, turnIndex: 0, preview: 'Active UI bookmark', createdAt: nowMs - 2000 }
  }, { stateDir });
  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-ui-orphan', stepIndex: 1, turnIndex: 0, preview: 'Orphan UI bookmark', createdAt: nowMs - 1000 }
  }, { stateDir });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const { doc, win } = createMiniDom();

  const headerHost = doc.createElement('header');
  headerHost.setAttribute('data-testid', 'conversation-header');
  doc.body.appendChild(headerHost);

  const navCtrl = navMod.createCommandPaletteAndNavController({
    document: doc,
    window: win,
    storage: createFakeStorage(),
    bookmarksBackend: async (payload) => bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir }),
    getActiveSession: () => ({ cascadeId: 'sess-ui-1', title: 'UI Session' })
  });
  navCtrl.start();
  await navCtrl.syncBookmarksFromBackend();
  assert.equal(navCtrl.getBookmarks().length, 2);

  const storageCtrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    showTopbarPill: true,
    showSidebarBadges: false,
    getHeaderElement: () => headerHost,
    getActiveConversationId: () => 'sess-ui-1',
    fetchStorageStats: () => scanner.scanAllSessionsStorage({ nowMs }),
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.dispatchStorageCleanupAction({ action: 'restore', txId })
  });
  storageCtrl.start();
  await storageCtrl.refreshStatsFromProvider({ force: true });

  storageCtrl.openTopbarPopover();
  const popBmRow = doc.querySelector('[data-testid="ag-topbar-storage-bookmark-row"]');
  assert.ok(popBmRow, 'topbar popover should show persisted bookmark count for current session');
  assert.match(popBmRow.textContent, /1 条/);

  storageCtrl.openCleanupCenter({ refreshOnOpen: false });
  const pluginBar = doc.getElementById('ag-scc-plugin-storage-bar');
  assert.ok(pluginBar, 'Cleanup Center must render #ag-scc-plugin-storage-bar');
  const summaryEl = doc.getElementById('ag-scc-plugin-storage-summary');
  assert.match(summaryEl.textContent, /书签 2 条/);
  assert.match(summaryEl.textContent, /1 条失效孤儿书签/);

  const pruneBtn = doc.getElementById('ag-scc-prune-orphan-bookmarks-btn');
  assert.equal(pruneBtn.disabled, false);
  pruneBtn.click();
  await waitUntil(() => {
    const u = doc.getElementById('ag-scc-undo-restore-btn');
    return navCtrl.getBookmarks().length === 1 && pruneBtn.disabled === true && Boolean(u) && u.disabled === false;
  });

  assert.equal(navCtrl.getBookmarks().length, 1, 'nav controller must receive live ag:session-bookmarks-changed after orphan prune');
  assert.equal(navCtrl.getBookmarks()[0].cascadeId, 'sess-ui-1');
  assert.equal(pruneBtn.disabled, true);

  const undoBtn = doc.getElementById('ag-scc-undo-restore-btn');
  const clearBtn = doc.getElementById('ag-scc-clear-all-bookmarks-btn');
  assert.ok(undoBtn, 'undo button should be shown after orphan bookmark reclaim');
  undoBtn.click();
  await waitUntil(() => navCtrl.getBookmarks().length === 2 && clearBtn.disabled === false);

  assert.equal(navCtrl.getBookmarks().length, 2, 'nav controller must restore bookmarks immediately on undo');

  assert.equal(clearBtn.disabled, false);
  clearBtn.click();
  assert.equal(clearBtn.getAttribute('data-armed'), 'true');
  assert.equal(navCtrl.getBookmarks().length, 2, 'first click on Clear All must only arm confirmation');

  clearBtn.click();
  await waitUntil(() => navCtrl.getBookmarks().length === 0 && clearBtn.disabled === true && Boolean(doc.getElementById('ag-scc-undo-restore-btn')));
  assert.equal(navCtrl.getBookmarks().length, 0, 'second click must clear all persisted bookmarks and notify nav controller');
  assert.equal(clearBtn.disabled, true);

  const undoClearBtn = doc.getElementById('ag-scc-undo-restore-btn');
  assert.ok(undoClearBtn);
  undoClearBtn.click();
  await waitUntil(() => navCtrl.getBookmarks().length === 2 && clearBtn.disabled === false);
  assert.equal(navCtrl.getBookmarks().length, 2, 'undo after clearAll must restore all bookmarks');

  storageCtrl.dispose();
  navCtrl.dispose();
});

test('packaging manifests and IPC/HTTP bridges wire meter-session-bookmarks consistently', () => {
  const repoRoot = path.resolve(__dirname, '..');
  for (const rel of [
    'lib/install.js',
    'lib/meter-collector.js',
    'lib/native-plugin-installer.js',
    'lib/restore.js'
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.ok(src.includes('meter-session-bookmarks.js'), `${rel} must include meter-session-bookmarks.js in module whitelist`);
  }
  const mainSrc = fs.readFileSync(path.join(repoRoot, 'lib/meter-main.js'), 'utf8');
  assert.ok(mainSrc.includes("'context-meter:session-bookmarks-action'"));
  const preloadSrc = fs.readFileSync(path.join(repoRoot, 'lib/modular-installer.js'), 'utf8');
  assert.ok(preloadSrc.includes('sessionBookmarksAction'));
  const liveSrc = fs.readFileSync(path.join(repoRoot, 'lib/live-host.js'), 'utf8');
  assert.ok(liveSrc.includes("'/session-bookmarks-action'"));
});

test('anti-bleeding: rejects pseudo session IDs, normalizes UUID case, and isolates empty/_new drawer', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-anti-bleed-id-');
  const stateDir = path.join(root, 'state');

  for (const badCid of ['', 'default', '_new', 'new', 'home', 'pane-0', 'main-pane', 'split-pane-1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa+bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb']) {
    const res = bookmarksMod.dispatchSessionBookmarksAction({
      action: 'add',
      bookmark: { cascadeId: badCid, stepIndex: 3, preview: 'Should be rejected' }
    }, { stateDir });
    assert.equal(res.ok, false, `backend must reject pseudo cascadeId "${badCid}"`);
  }

  const uuidUpperA = 'AAAAAAAA-1111-2222-3333-444444444444';
  const uuidLowerA = uuidUpperA.toLowerCase();
  const uuidB = 'bbbbbbbb-1111-2222-3333-444444444444';

  const addA = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: uuidUpperA, stepIndex: 3, preview: 'Session A node 3 decision', createdAt: 1000 }
  }, { stateDir });
  assert.equal(addA.ok, true);
  assert.equal(addA.bookmark.cascadeId, uuidLowerA);
  assert.equal(addA.bookmark.id, `${uuidLowerA}:s3`);

  const addB = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: uuidB, stepIndex: 7, preview: 'Session B node 7 note', createdAt: 1100 }
  }, { stateDir });
  assert.equal(addB.ok, true);
  assert.equal(addB.bookmark.id, `${uuidB}:s7`);

  let currentSession = '_new';
  const { doc, win } = createMiniDom();
  win.location = { pathname: '/c/_new', search: '', hash: '' };
  const ctrl = navMod.createCommandPaletteAndNavController({
    document: doc,
    window: win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: async (payload) => bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir }),
    getCurrentSessionId: () => currentSession
  });
  ctrl.start();
  await ctrl.syncBookmarksFromBackend();

  ctrl.openBookmarksPanel();
  const drawerEl = doc.querySelector('[data-ag-bookmarks-panel]');
  assert.ok(drawerEl);
  assert.equal(drawerEl.innerHTML.includes('Session A node 3'), false, 'blank _new drawer must NOT leak Session A bookmarks');
  assert.equal(drawerEl.innerHTML.includes('Session B node 7'), false, 'blank _new drawer must NOT leak Session B bookmarks');
  assert.equal(drawerEl.innerHTML.includes('disabled'), true, 'add bookmark button must be disabled on blank _new session');
  assert.equal(ctrl.toggleBookmarkAt({ stepIndex: 3, preview: 'attempt on blank' }).ok, false);

  currentSession = uuidUpperA;
  win.location = { pathname: `/c/${uuidUpperA}`, search: '', hash: '' };
  ctrl.syncSessionScope();
  assert.equal(drawerEl.innerHTML.includes('Session A node 3'), true, 'Session A drawer must show Session A bookmark');
  assert.equal(drawerEl.innerHTML.includes('Session B node 7'), false, 'Session A drawer must NOT show Session B bookmark');

  currentSession = uuidB;
  win.location = { pathname: `/c/${uuidB}`, search: '', hash: '' };
  ctrl.syncSessionScope();
  assert.equal(drawerEl.innerHTML.includes('Session B node 7'), true);
  assert.equal(drawerEl.innerHTML.includes('Session A node 3'), false);

  ctrl.dispose();
});

test('anti-bleeding: A->B switch, React DOM reuse, split panes, restart exact rebinding & auto-step preview guard', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-anti-bleed-dom-');
  const stateDir = path.join(root, 'state');
  const uuidA = '11111111-aaaa-4bbb-8ccc-111111111111';
  const uuidB = '22222222-aaaa-4bbb-8ccc-222222222222';
  const backendCall = async (payload) => bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir });

  let activeCid = uuidA;
  const dom1 = createMiniDom();
  dom1.win.location = { pathname: `/c/${uuidA}`, search: '', hash: '' };

  const convView = dom1.doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-focused', 'true');
  const msgNode = dom1.doc.createElement('div');
  msgNode.setAttribute('data-testid', 'user-message');
  msgNode.setAttribute('data-step-index', '3');
  msgNode.textContent = 'Session A unique question at step 3';
  convView.appendChild(msgNode);
  dom1.doc.body.appendChild(convView);

  const ctrl1 = navMod.createCommandPaletteAndNavController({
    document: dom1.doc,
    window: dom1.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: backendCall,
    getCurrentSessionId: () => activeCid
  });
  ctrl1.start();
  await ctrl1.syncBookmarksFromBackend();
  ctrl1.enhanceMessageStars();

  const starBtn = msgNode.querySelector('.ag-msg-star');
  assert.ok(starBtn, 'star button should mount on message node');
  assert.equal(starBtn.getAttribute('aria-pressed'), 'false');

  starBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(starBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(ctrl1.getBookmarks(uuidA).length, 1);

  activeCid = uuidB;
  dom1.win.location = { pathname: `/c/${uuidB}`, search: '', hash: '' };
  msgNode.textContent = 'Session B completely different question at step 3';
  ctrl1.syncSessionScope();

  assert.equal(starBtn.getAttribute('aria-pressed'), 'false', 'Session B node #3 MUST NOT inherit Session A star highlight');
  assert.equal(starBtn.classList.contains('is-active'), false);
  assert.equal(ctrl1.getBookmarks(uuidB).length, 0);

  starBtn.setAttribute('data-ag-cascade-id', uuidA);
  starBtn.setAttribute('data-ag-explicit-cascade-id', 'true');
  convView.setAttribute('data-cascade-id', uuidB);
  ctrl1.refreshStarStates({ scanDom: true });
  assert.equal(starBtn.getAttribute('aria-pressed'), 'false', 'live conversation-view cascadeId must override stale button attribute');

  starBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ctrl1.getBookmarks(uuidB).length, 1);
  assert.equal(ctrl1.getBookmarks(uuidA).length, 1, 'Session A bookmark must stay intact');
  assert.equal(ctrl1.getBookmarks(uuidB)[0].preview.includes('Session B'), true);
  ctrl1.dispose();

  const uuidC = '33333333-aaaa-4bbb-8ccc-333333333333';
  const domSplit = createMiniDom();
  domSplit.win.location = { pathname: `/c/${uuidA}+${uuidC}`, search: `?focused=${uuidA}`, hash: '' };

  const paneLeft = domSplit.doc.createElement('div');
  paneLeft.setAttribute('data-testid', 'conversation-view');
  paneLeft.setAttribute('data-focused', 'true');
  const leftMsg3 = domSplit.doc.createElement('div');
  leftMsg3.setAttribute('data-testid', 'user-message');
  leftMsg3.setAttribute('data-step-index', '3');
  leftMsg3.textContent = 'Session A unique question at step 3';
  paneLeft.appendChild(leftMsg3);

  const paneRight = domSplit.doc.createElement('div');
  paneRight.setAttribute('data-testid', 'conversation-view');
  const rightMsg3 = domSplit.doc.createElement('div');
  rightMsg3.setAttribute('data-testid', 'user-message');
  rightMsg3.setAttribute('data-step-index', '3');
  rightMsg3.textContent = 'Session C unbookmarked question at step 3';
  paneRight.appendChild(rightMsg3);

  domSplit.doc.body.appendChild(paneLeft);
  domSplit.doc.body.appendChild(paneRight);

  const ctrlSplit = navMod.createCommandPaletteAndNavController({
    document: domSplit.doc,
    window: domSplit.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: backendCall,
    getCurrentSessionId: () => uuidA
  });
  ctrlSplit.start();
  await ctrlSplit.syncBookmarksFromBackend();
  ctrlSplit.enhanceMessageStars();

  const leftStar = leftMsg3.querySelector('.ag-msg-star');
  const rightStar = rightMsg3.querySelector('.ag-msg-star');
  assert.equal(leftStar.getAttribute('aria-pressed'), 'true', 'Left split pane (Session A) node #3 must restore bookmarked after restart');
  assert.equal(rightStar.getAttribute('aria-pressed'), 'false', 'Right split pane (Session C) node #3 MUST NOT bleed highlight from focused Session A');
  ctrlSplit.dispose();

  const domLazy = createMiniDom();
  domLazy.win.location = { pathname: `/c/${uuidA}`, search: '', hash: '' };
  const lazyConv = domLazy.doc.createElement('div');
  lazyConv.setAttribute('data-testid', 'conversation-view');
  lazyConv.setAttribute('data-cascade-id', uuidA);
  for (let i = 0; i < 4; i += 1) {
    const m = domLazy.doc.createElement('div');
    m.setAttribute('data-testid', 'user-message');
    m.textContent = i === 3
      ? 'Completely unrelated late message #53 loaded from bottom viewport'
      : `Late message #${50 + i} from bottom viewport`;
    lazyConv.appendChild(m);
  }
  domLazy.doc.body.appendChild(lazyConv);

  const ctrlLazy = navMod.createCommandPaletteAndNavController({
    document: domLazy.doc,
    window: domLazy.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: backendCall,
    getCurrentSessionId: () => uuidA
  });
  ctrlLazy.start();
  await ctrlLazy.syncBookmarksFromBackend();
  ctrlLazy.enhanceMessageStars();

  const lazyStars = domLazy.doc.querySelectorAll('.ag-msg-star');
  assert.equal(lazyStars.length, 4);
  assert.equal(
    lazyStars[3].getAttribute('aria-pressed'),
    'false',
    'auto-step fallback node #3 with unrelated text must NOT falsely light up bookmark saved for original step #3'
  );
  ctrlLazy.dispose();
});

test('main.js resolveCmdPaletteSessionId is isolated from monitor lock/pin and pane-id fallbacks', () => {
  const repoRoot = path.resolve(__dirname, '..');
  const mainSrc = fs.readFileSync(path.join(repoRoot, 'src/renderer/main.js'), 'utf8');
  const startIdx = mainSrc.indexOf('const resolveCmdPaletteSessionId = () => {');
  assert.ok(startIdx > 0, 'resolveCmdPaletteSessionId must exist in src/renderer/main.js');
  const endIdx = mainSrc.indexOf('const collectNativeDomUserMessages = () => {', startIdx);
  assert.ok(endIdx > startIdx);
  const fnBody = mainSrc.slice(startIdx, endIdx);

  assert.equal(fnBody.includes('resolveActiveConversationIdForStatusPill'), false, 'must NOT delegate to status-pill resolver that falls back to lockedSessionId/data-pane-id');
  const codeOnly = fnBody.replace(/\/\/[^\n]*/g, '');
  assert.equal(codeOnly.includes('data-pane-id'), false, 'must NOT fall back to data-pane-id');
  assert.ok(codeOnly.includes('liveLayout.focusedIsBlankPane === true'), 'must return empty string on blank _new pane');
  assert.ok(codeOnly.includes('!state.lockedSessionId && !state.pinnedViewRoute'), 'must not let locked/pinned monitor route pollute bookmark session resolution');
});

test('security hardening: blocks untrusted payload filePath/stateDir injection, symlink hijack, fail-closed IO/corrupt errors & missing activeSessionIds', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-security-');
  const stateDir = path.join(root, 'state');
  const victimPath = path.join(root, 'victim-sensitive.json');
  fs.writeFileSync(victimPath, JSON.stringify({ secret: 'must-never-be-touched' }), 'utf8');

  const injectClear = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'clearAll',
    filePath: victimPath,
    stateDir: root
  }, { stateDir });
  assert.equal(fs.existsSync(victimPath), true, 'untrusted payload.filePath must NEVER delete arbitrary files');
  assert.equal(JSON.parse(fs.readFileSync(victimPath, 'utf8')).secret, 'must-never-be-touched');
  assert.equal(injectClear.filePath, bookmarksMod.resolveBookmarksFilePath({ stateDir }));

  const injectAdd = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    filePath: victimPath,
    bookmark: { cascadeId: 'sess-sec-1', stepIndex: 1, preview: 'Normal bookmark', createdAt: 1000 }
  }, { stateDir });
  assert.equal(injectAdd.ok, true);
  assert.equal(JSON.parse(fs.readFileSync(victimPath, 'utf8')).secret, 'must-never-be-touched', 'untrusted payload.filePath must NEVER overwrite arbitrary files');

  const negStep = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-sec-1', stepIndex: -3, preview: 'Invalid negative' }
  }, { stateDir });
  assert.equal(negStep.ok, false);
  assert.equal(negStep.error, 'INVALID_BOOKMARK');

  const missingActive = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'pruneOrphans'
  }, { stateDir });
  assert.equal(missingActive.ok, false);
  assert.equal(missingActive.error, 'ACTIVE_SESSION_IDS_REQUIRED');
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks.length, 1);

  const bmFilePath = bookmarksMod.resolveBookmarksFilePath({ stateDir });
  const originalContent = fs.readFileSync(bmFilePath, 'utf8');
  const busyFs = {
    ...fs,
    readFileSync: () => {
      const err = new Error('EBUSY: resource busy');
      err.code = 'EBUSY';
      throw err;
    }
  };
  const failWrite = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-sec-2', stepIndex: 2, preview: 'Should not clobber' }
  }, { stateDir, fs: busyFs });
  assert.equal(failWrite.ok, false);
  assert.equal(failWrite.error, 'BOOKMARKS_STORE_READ_FAILED');
  assert.equal(fs.readFileSync(bmFilePath, 'utf8'), originalContent, 'transient read failure must preserve original file bytes');

  const corruptDir = path.join(root, 'corrupt_state');
  fs.mkdirSync(corruptDir, { recursive: true });
  const corruptFile = bookmarksMod.resolveBookmarksFilePath({ stateDir: corruptDir });
  fs.writeFileSync(corruptFile, '{"bookmarks": [CORRUPTED_BROKEN_JSON', 'utf8');

  const unquarantinedWrite = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-corrupt-1', stepIndex: 0, preview: 'Blocked when unquarantined' }
  }, { stateDir: corruptDir, quarantineCorrupt: false });
  assert.equal(unquarantinedWrite.ok, false);
  assert.equal(unquarantinedWrite.error, 'BOOKMARKS_STORE_CORRUPTED_UNQUARANTINED');
  assert.equal(fs.readFileSync(corruptFile, 'utf8'), '{"bookmarks": [CORRUPTED_BROKEN_JSON');

  const recoveredWrite = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-corrupt-1', stepIndex: 0, preview: 'Recovered after quarantine', createdAt: 2000 }
  }, { stateDir: corruptDir });
  assert.equal(recoveredWrite.ok, true);
  assert.equal(recoveredWrite.recoveredFromCorrupt, true);
  assert.ok(recoveredWrite.quarantinePath && fs.existsSync(recoveredWrite.quarantinePath), 'corrupted bytes must be preserved in quarantine copy');

  const symDir = path.join(root, 'symlink_state');
  fs.mkdirSync(symDir, { recursive: true });
  const symPath = bookmarksMod.resolveBookmarksFilePath({ stateDir: symDir });
  let symlinkCreated = false;
  try {
    fs.symlinkSync(victimPath, symPath, 'file');
    symlinkCreated = true;
  } catch { }
  if (symlinkCreated) {
    const symRead = bookmarksMod.dispatchSessionBookmarksAction({ action: 'list' }, { stateDir: symDir });
    assert.equal(symRead.ok, false);
    assert.equal(symRead.error, 'SYMLINK_PATH_BLOCKED');
    const symClear = bookmarksMod.dispatchSessionBookmarksAction({ action: 'clearAll' }, { stateDir: symDir });
    assert.equal(symClear.ok, false);
    assert.equal(symClear.error, 'SYMLINK_PATH_BLOCKED');
    assert.equal(fs.existsSync(victimPath), true, 'symlink target file must never be deleted');
  }

  const http = require('node:http');
  const { registerMeterIpcHandlers } = require('../lib/meter-main.js');
  const { createLiveRequestHandler } = require('../lib/live-host.js');
  const ipcHandlers = new Map();
  registerMeterIpcHandlers({ handle: (ch, fn) => ipcHandlers.set(ch, fn) });
  const bmIpc = ipcHandlers.get('context-meter:session-bookmarks-action');
  const fakeEvent = { senderFrame: { url: 'http://127.0.0.1:41234/' }, sender: { getURL: () => 'http://127.0.0.1:41234/' } };
  const ipcOut = await bmIpc(fakeEvent, {
    action: 'clearAll',
    filePath: victimPath,
    stateDir
  });
  assert.equal(ipcOut.ok, true);
  assert.equal(fs.existsSync(victimPath), true, 'IPC gateway must strip filePath override');
  assert.equal(ipcOut.filePath, undefined, 'IPC gateway must strip host filePath from response');
  assert.equal(fs.existsSync(bmFilePath), false, 'IPC gateway clearAll must target managed bookmarks store');

  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-sec-http', stepIndex: 1, preview: 'HTTP test seed', createdAt: 1200 }
  }, { stateDir });

  const secret = 'bm-sec-secret';
  const origin = 'http://127.0.0.1:41234';
  const srv = http.createServer(createLiveRequestHandler({
    secret,
    api: { origin, origins: [origin] },
    backendSource: 'live-http'
  }));
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => srv.close());
  const { port } = srv.address();
  const httpOut = await new Promise((resolve, reject) => {
    const body = JSON.stringify({ action: 'clearAll', filePath: victimPath, stateDir });
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/session-bookmarks-action',
      method: 'POST',
      headers: {
        Origin: origin,
        'X-AG-Context-Token': secret,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(JSON.parse(data)));
    });
    req.on('error', reject);
    req.end(body);
  });
  assert.equal(httpOut.ok, true);
  assert.equal(fs.existsSync(victimPath), true, 'Live HTTP gateway must strip filePath override');
});

test('IO efficiency: compact JSON format, normalized read cache hit, zero-write empty sync, deduped localStorage & serial FIFO mutations', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-io-perf-');
  const stateDir = path.join(root, 'state');

  const addRes = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-io-1', stepIndex: 1, turnIndex: 0, preview: 'Compact JSON test '.repeat(10), createdAt: 1000 }
  }, { stateDir, nowMs: 1000 });
  assert.equal(addRes.ok, true);
  assert.equal(addRes.written, true);

  const rawDiskText = fs.readFileSync(addRes.filePath, 'utf8').trim();
  assert.equal(rawDiskText.includes('\n'), false, 'bookmarks file must use compact single-line JSON (indent: 0)');

  const read1 = bookmarksMod.readSessionBookmarksStoreSync({ stateDir, nowMs: 1005 });
  assert.equal(read1.readOk, true);
  assert.equal(read1.fromCache, true, 'consecutive read after write must hit normalized in-memory cache');

  const emptySync = bookmarksMod.dispatchSessionBookmarksAction({ action: 'sync', bookmarks: [] }, { stateDir, nowMs: 1010 });
  assert.equal(emptySync.ok, true);
  assert.equal(emptySync.written, false);
  assert.equal(fs.existsSync(`${addRes.filePath}.lock`), false);

  let storageSetCalls = 0;
  const baseStorage = createFakeStorage();
  const countingStorage = {
    getItem: (k) => baseStorage.getItem(k),
    setItem: (k, v) => { storageSetCalls += 1; baseStorage.setItem(k, v); },
    removeItem: (k) => baseStorage.removeItem(k)
  };
  const store = navMod.createBookmarkStore({ storage: countingStorage });
  store.add({ cascadeId: 'sess-io-1', stepIndex: 1, turnIndex: 0, preview: 'Item A', createdAt: 1000 });
  assert.equal(storageSetCalls, 1);
  const diffRes = store.replaceAllWithDiff([{ cascadeId: 'sess-io-1', stepIndex: 1, turnIndex: 0, preview: 'Item A', createdAt: 1000 }]);
  assert.equal(diffRes.changed, false);
  assert.equal(storageSetCalls, 1, 'identical replaceAll must NOT redundantly write localStorage');

  const executionOrder = [];
  let inFlight = 0;
  let maxConcurrent = 0;
  const serialCheckBackend = async (payload) => {
    if (payload.action === 'add' || payload.action === 'remove') {
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      executionOrder.push(`${payload.action}:${payload.bookmark?.stepIndex ?? payload.id}`);
      await new Promise((r) => setTimeout(r, 15));
      inFlight -= 1;
    }
    return bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir });
  };

  const { doc, win } = createMiniDom();
  win.location = { pathname: '/c/sess-io-1', search: '', hash: '' };
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', 'sess-io-1');
  const m1 = doc.createElement('div');
  m1.setAttribute('data-testid', 'user-message');
  m1.setAttribute('data-step-index', '2');
  m1.textContent = 'Rapid click message 2';
  conv.appendChild(m1);
  doc.body.appendChild(conv);

  const ctrl = navMod.createCommandPaletteAndNavController({
    document: doc,
    window: win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: serialCheckBackend,
    getCurrentSessionId: () => 'sess-io-1'
  });
  ctrl.start();
  await ctrl.syncBookmarksFromBackend();
  ctrl.enhanceMessageStars();

  const starBtn = m1.querySelector('.ag-msg-star');
  let innerHtmlWrites = 0;
  let currentHtml = starBtn._innerHTML;
  Object.defineProperty(starBtn, 'innerHTML', {
    get: () => currentHtml,
    set: (v) => { innerHtmlWrites += 1; currentHtml = String(v); },
    configurable: true
  });
  ctrl.refreshStarStates({ scanDom: true });
  ctrl.refreshStarStates({ scanDom: true });
  assert.equal(innerHtmlWrites, 0, 'unchanged star button must NOT rewrite innerHTML on repeated refreshStarStates');

  ctrl.toggleBookmarkAt({ cascadeId: 'sess-io-1', stepIndex: 2, turnIndex: 1, preview: 'Rapid 2', createdAt: 2000 });
  ctrl.toggleBookmarkAt({ cascadeId: 'sess-io-1', stepIndex: 3, turnIndex: 2, preview: 'Rapid 3', createdAt: 2001 });
  ctrl.toggleBookmarkAt({ cascadeId: 'sess-io-1', stepIndex: 4, turnIndex: 3, preview: 'Rapid 4', createdAt: 2002 });

  await waitUntil(() => bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks.length === 4, 2000);
  assert.equal(maxConcurrent, 1, 'frontend bookmark mutations MUST execute serially (maxConcurrent === 1)');
  assert.deepEqual(executionOrder, ['add:2', 'add:3', 'add:4']);
  ctrl.dispose();
});

test('storage GC safety: fail-closed when session dirs unreadable, blocks tampered bookmark restore path & handles uppercase UUID sessions', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-gc-safety-');
  const missingAppDir = path.join(root, 'unmounted_appdata');
  const stateDir = path.join(root, 'state');

  const upperUuid = 'ABCDEF01-2345-4678-9ABC-DEF012345678';
  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: upperUuid, stepIndex: 1, preview: 'Valuable bookmark', createdAt: 1000 }
  }, { stateDir });

  const unmountedScanner = storageStats.createSessionStorageScanner({ appDataDir: missingAppDir, stateDir, persistThrottleMs: 0 });
  const scanMissing = await unmountedScanner.scanAllSessionsStorage();
  assert.equal(scanMissing.ok, true);
  assert.equal(scanMissing.pluginStorage.bookmarks.orphanCount, 0, 'unreliable discovery must NOT mark active bookmarks as orphans');
  assert.equal(scanMissing.pluginStorage.bookmarks.orphanDetectionUnavailable, true);

  const blockedOrphanPrune = await unmountedScanner.dispatchStorageCleanupAction({
    action: 'reclaimBookmarks',
    mode: 'orphans',
    confirmed: true
  });
  assert.equal(blockedOrphanPrune.ok, false);
  assert.equal(blockedOrphanPrune.errorCode, 'ACTIVE_SESSIONS_DISCOVERY_FAILED');
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks.length, 1);

  const appDataDir = path.join(root, 'appdata');
  await writeAgedFile(path.join(appDataDir, 'brain', upperUuid, 'transcript.jsonl'), '{"msg":"hi"}\n');
  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const scanUpper = await scanner.scanAllSessionsStorage();
  assert.equal(scanUpper.sessionById[upperUuid].bookmarkCount, 1, 'uppercase UUID session directory must match lowercase normalized bookmark');
  assert.equal(scanUpper.pluginStorage.bookmarks.orphanCount, 0);

  const batchStateDir = path.join(root, 'batch_state');
  const delToken = sessionBatch.issueBatchConfirmToken({ action: 'delete', sessionIds: [upperUuid] });
  const delRes = sessionBatch.batchDeleteSessionsWithBackup(
    { sessionIds: [upperUuid], confirmed: true, confirmToken: delToken },
    { stateDir: batchStateDir, bookmarksStateDir: stateDir, appDataDir }
  );
  assert.equal(delRes.ok, true);
  assert.equal(delRes.removedBookmarkCount, 1, 'batch delete must clear bookmarks for uppercase UUID session');
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks.length, 0);

  const undoRes = sessionBatch.undoBatchTransaction(delRes.txId, { stateDir: batchStateDir, bookmarksStateDir: stateDir, appDataDir });
  assert.equal(undoRes.ok, true);
  assert.equal(undoRes.restoredBookmarkCount, 1);
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks.length, 1);

  const reclaimRes = await scanner.dispatchStorageCleanupAction({
    action: 'reclaimBookmarks',
    mode: 'sessions',
    conversationIds: [upperUuid],
    confirmed: true
  });
  assert.equal(reclaimRes.ok, true);
  assert.equal(reclaimRes.removedCount, 1);
  assert.ok(reclaimRes.txId);

  const otherManagedDir = path.join(root, 'other_state');
  const otherScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    bookmarksStateDir: otherManagedDir,
    persistThrottleMs: 0
  });
  const blockedRestore = await otherScanner.restoreReclaimedStorage(reclaimRes.txId);
  assert.equal(blockedRestore.ok, false);
  assert.equal(blockedRestore.errorCode, 'BOOKMARK_RESTORE_PATH_MISMATCH');

  const validRestore = await scanner.restoreReclaimedStorage(reclaimRes.txId);
  assert.equal(validRestore.ok, true);
  assert.equal(validRestore.restoredBookmarkCount, 1);
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir }).store.bookmarks.length, 1);
});

test('anti-bleeding deep edge cases: container overrides stale node data-ag-cascade-id, per-pane auto-step isolation, short-text guard & main.js timeline/jump guards', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-deep-bleed-');
  const stateDir = path.join(root, 'state');
  const uuidA = 'aaaaaaaa-1111-4222-8333-aaaaaaaaaaaa';
  const uuidB = 'bbbbbbbb-1111-4222-8333-bbbbbbbbbbbb';
  const backendCall = async (payload) => bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir });

  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: uuidA, stepIndex: 0, turnIndex: 0, preview: '继续', createdAt: 1000 }
  }, { stateDir });
  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: uuidB, stepIndex: 0, turnIndex: 0, preview: '好的', createdAt: 1100 }
  }, { stateDir });

  const dom1 = createMiniDom();
  dom1.win.location = { pathname: `/c/${uuidB}`, search: '', hash: '' };
  const convB = dom1.doc.createElement('div');
  convB.setAttribute('data-testid', 'conversation-view');
  convB.setAttribute('data-cascade-id', uuidB);
  const reusedMsg = dom1.doc.createElement('div');
  reusedMsg.setAttribute('data-testid', 'user-message');
  reusedMsg.setAttribute('data-step-index', '0');
  reusedMsg.setAttribute('data-ag-cascade-id', uuidA);
  reusedMsg.textContent = '不同的短文本';
  convB.appendChild(reusedMsg);
  dom1.doc.body.appendChild(convB);

  const ctrl1 = navMod.createCommandPaletteAndNavController({
    document: dom1.doc,
    window: dom1.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: backendCall,
    getCurrentSessionId: () => uuidB
  });
  ctrl1.start();
  await ctrl1.syncBookmarksFromBackend();
  ctrl1.enhanceMessageStars();

  const reusedStar = reusedMsg.querySelector('.ag-msg-star');
  assert.ok(reusedStar);
  reusedStar.click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ctrl1.getBookmarks(uuidA).length, 1, 'Session A bookmark must NOT be mutated by click inside Session B container');
  assert.equal(ctrl1.getBookmarks(uuidB).length, 0, 'Click inside Session B container must toggle Session B bookmark');
  ctrl1.dispose();

  const domSplit = createMiniDom();
  domSplit.win.location = { pathname: `/c/${uuidA}+${uuidB}`, search: `?focused=${uuidA}`, hash: '' };
  const paneA = domSplit.doc.createElement('div');
  paneA.setAttribute('data-testid', 'conversation-view');
  paneA.setAttribute('data-focused', 'true');
  for (const txt of ['继续', '问题二', '问题三']) {
    const n = domSplit.doc.createElement('div');
    n.setAttribute('data-testid', 'user-message');
    n.textContent = txt;
    paneA.appendChild(n);
  }
  const paneB = domSplit.doc.createElement('div');
  paneB.setAttribute('data-testid', 'conversation-view');
  const bMsg0 = domSplit.doc.createElement('div');
  bMsg0.setAttribute('data-testid', 'user-message');
  bMsg0.textContent = '完全不同';
  paneB.appendChild(bMsg0);
  const bMsg1 = domSplit.doc.createElement('div');
  bMsg1.setAttribute('data-testid', 'user-message');
  bMsg1.textContent = '第二条提问';
  paneB.appendChild(bMsg1);
  domSplit.doc.body.appendChild(paneA);
  domSplit.doc.body.appendChild(paneB);

  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: uuidB, stepIndex: 0, turnIndex: 0, preview: '好的', createdAt: 1200 }
  }, { stateDir });

  const ctrlSplit = navMod.createCommandPaletteAndNavController({
    document: domSplit.doc,
    window: domSplit.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: backendCall,
    getCurrentSessionId: () => uuidA
  });
  ctrlSplit.start();
  await ctrlSplit.syncBookmarksFromBackend();
  ctrlSplit.enhanceMessageStars();

  assert.equal(bMsg0.getAttribute('data-ag-step-index'), '0', 'Right split pane auto-step must start at 0 independently');
  assert.equal(bMsg1.getAttribute('data-ag-step-index'), '1', 'Right split pane second message auto-step must be 1');
  assert.equal(paneA.children[0].querySelector('.ag-msg-star').getAttribute('aria-pressed'), 'true');
  assert.equal(bMsg0.querySelector('.ag-msg-star').getAttribute('aria-pressed'), 'false', 'short-text (<6 chars) auto-step mismatch must NOT falsely highlight');
  ctrlSplit.dispose();

  const repoRoot = path.resolve(__dirname, '..');
  const mainSrc = fs.readFileSync(path.join(repoRoot, 'src/renderer/main.js'), 'utf8');
  assert.ok(mainSrc.includes('const getScopedSessionTimelineTurns = (targetCid) => {'), 'main.js must scope sessionTimeline by active cascadeId');
  assert.ok(mainSrc.includes('sameRouteId(lastNavSessionId, activeCid)'), 'main.js must bind lastNavTurnIdx to lastNavSessionId');
  assert.ok(mainSrc.includes("error: 'SESSION_SWITCH_LINK_NOT_FOUND'"), 'main.js cross-session jump must abort instead of scrolling wrong session');
  assert.ok(mainSrc.includes("const prefix = `/c/${lowerCid}`;"), 'main.js sidebar link lookup must check URL token boundary');
});

test('deep audit round 2: tombstone missing-createdAt guard, symlink-before-lock block, clearAll no-resurrection, sort-aligned persistence, batch undo path guard & multi-process lock', async (t) => {
  const { spawn } = require('node:child_process');
  const root = await createIsolatedTempRoot(t, 'acv-bm-audit-r2-');

  const st1 = path.join(root, 'st1');
  const cid1 = '11111111-1111-4111-8111-111111111111';
  bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'add', bookmark: { cascadeId: cid1, stepIndex: 3, preview: 'Original', createdAt: 1000 } },
    { stateDir: st1, nowMs: 1000 }
  );
  bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'remove', id: `${cid1}:s3` },
    { stateDir: st1, nowMs: 2000 }
  );
  const syncNoTs = bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'sync', bookmarks: [{ cascadeId: cid1, stepIndex: 3, preview: 'Original' }] },
    { stateDir: st1, nowMs: 9000 }
  );
  assert.equal(syncNoTs.ok, true);
  assert.equal(syncNoTs.mergedAdded, 0, 'legacy incoming bookmark without createdAt must not bypass tombstone');
  assert.equal(syncNoTs.bookmarks.length, 0);

  const st2 = path.join(root, 'st2');
  fs.mkdirSync(st2, { recursive: true });
  fs.writeFileSync(path.join(st2, bookmarksMod.BOOKMARKS_FILENAME), JSON.stringify({
    version: 1,
    updatedAt: 1000,
    bookmarks: [],
    tombstones: {
      [`${cid1}:s-5`]: 1000,
      [`${cid1}::step:-9`]: 1000,
      [`${cid1}:s999999999999`]: 1000
    }
  }));
  const read2 = bookmarksMod.readSessionBookmarksStoreSync({ stateDir: st2, nowMs: 1500, cache: false });
  assert.deepEqual(Object.keys(read2.store.tombstones), [], 'invalid negative or huge indices must be stripped from tombstones');

  const realDir = path.join(root, 'real-dir');
  fs.mkdirSync(realDir, { recursive: true });
  fs.writeFileSync(path.join(realDir, bookmarksMod.BOOKMARKS_FILENAME), JSON.stringify({
    version: 1,
    updatedAt: 1000,
    bookmarks: [{ id: `${cid1}:s1`, cascadeId: cid1, stepIndex: 1, turnIndex: 1, role: 'user', preview: 'secret', createdAt: 1000 }]
  }));
  const linkDir = path.join(root, 'link-dir');
  let junctionCreated = false;
  try {
    fs.symlinkSync(realDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir');
    junctionCreated = true;
  } catch { }
  if (junctionCreated) {
    const symRead = bookmarksMod.readSessionBookmarksStoreSync({ stateDir: linkDir, cache: false });
    assert.equal(symRead.readOk, false);
    assert.equal(symRead.symlinkBlocked, true);
    assert.equal(symRead.store.bookmarks.length, 0, 'read must never traverse symlink parent dir');

    let lockAttempted = false;
    const origOpen = fs.openSync;
    fs.openSync = function (p, ...args) {
      if (String(p).endsWith('.lock')) lockAttempted = true;
      return origOpen.call(this, p, ...args);
    };
    let symAdd;
    try {
      symAdd = bookmarksMod.dispatchSessionBookmarksAction(
        { action: 'add', bookmark: { cascadeId: cid1, stepIndex: 2, preview: 'x' } },
        { stateDir: linkDir }
      );
    } finally {
      fs.openSync = origOpen;
    }
    assert.equal(symAdd.ok, false);
    assert.equal(symAdd.error, 'SYMLINK_PATH_BLOCKED');
    assert.equal(lockAttempted, false, 'write lock MUST NOT touch symlink parent dir before symlink guard');

    const symEmptyClear = bookmarksMod.dispatchSessionBookmarksAction({ action: 'clearSession', sessionIds: [] }, { stateDir: linkDir });
    const symEmptyRestore = bookmarksMod.dispatchSessionBookmarksAction({ action: 'restoreBookmarks', bookmarks: [] }, { stateDir: linkDir });
    assert.equal(symEmptyClear.ok, false);
    assert.equal(symEmptyRestore.ok, false);
  }

  let setCalls = 0;
  const sortMem = new Map();
  const alignedStore = navMod.createBookmarkStore({
    storage: {
      getItem: (k) => (sortMem.has(k) ? sortMem.get(k) : null),
      setItem: (k, v) => { setCalls += 1; sortMem.set(k, v); }
    }
  });
  const cidA = 'aaaaaaaa-1111-4111-8111-111111111111';
  const cidB = 'bbbbbbbb-2222-4222-8222-222222222222';
  alignedStore.add({ cascadeId: cidB, stepIndex: 3, preview: 'B3', createdAt: 100 });
  alignedStore.add({ cascadeId: cidA, stepIndex: 3, preview: 'A3', createdAt: 200 });
  const beforeDiffWrites = setCalls;
  const diffRes = alignedStore.replaceAllWithDiff([
    { cascadeId: cidA, stepIndex: 3, preview: 'A3', createdAt: 200 },
    { cascadeId: cidB, stepIndex: 3, preview: 'B3', createdAt: 100 }
  ]);
  assert.equal(diffRes.changed, false, 'matching multi-session bookmarks with identical stepIndex must diff as unchanged');
  assert.equal(setCalls, beforeDiffWrites, 'unchanged replaceAllWithDiff must execute zero localStorage writes');

  const stClear = path.join(root, 'st-clear');
  const winStorage = createFakeStorage();
  const clearBackend = (p) => bookmarksMod.dispatchSessionBookmarksAction(p, { stateDir: stClear });
  const dom1 = createMiniDom();
  const ctrl1 = navMod.createCommandPaletteAndNavController({
    document: dom1.doc,
    window: dom1.win,
    storage: winStorage,
    observeChatDom: false,
    bookmarksBackend: clearBackend,
    getCurrentSession: () => ({ cascadeId: cidA })
  });
  ctrl1.start();
  await ctrl1.syncBookmarksFromBackend();
  ctrl1.toggleBookmarkAt({ cascadeId: cidA, stepIndex: 3, preview: 'Saved once', createdAt: 1000 });
  await new Promise((r) => setTimeout(r, 25));
  ctrl1.dispose();

  clearBackend({ action: 'clearAll' });
  assert.equal(clearBackend({ action: 'list' }).bookmarks.length, 0);

  const dom2 = createMiniDom();
  const ctrl2 = navMod.createCommandPaletteAndNavController({
    document: dom2.doc,
    window: dom2.win,
    storage: winStorage,
    observeChatDom: false,
    bookmarksBackend: clearBackend,
    getCurrentSession: () => ({ cascadeId: cidA })
  });
  ctrl2.start();
  await ctrl2.syncBookmarksFromBackend();
  assert.equal(clearBackend({ action: 'list' }).bookmarks.length, 0, 'disk must stay empty after clearAll and migrated window restart');
  assert.equal(ctrl2.getBookmarks().length, 0, 'local cache must converge to authoritative empty disk state');
  ctrl2.dispose();

  const appSingle = path.join(root, 'app-single');
  const stSingle = path.join(root, 'st-single');
  const vaultSingle = path.join(stSingle, 'reclaim_vault');
  fs.mkdirSync(path.join(appSingle, 'brain', cidA), { recursive: true });
  fs.writeFileSync(path.join(appSingle, 'brain', cidA, 'note.md'), 'hello');
  fs.mkdirSync(path.join(vaultSingle, 'tx_dummy', 'blobs'), { recursive: true });
  fs.writeFileSync(path.join(vaultSingle, 'tx_dummy', 'blobs', 'x.gz'), '1234');
  let vaultReaddirs = 0;
  const origReaddirSync = fs.readdirSync;
  fs.readdirSync = function (p, ...args) {
    if (String(p).includes('reclaim_vault')) vaultReaddirs += 1;
    return origReaddirSync.call(this, p, ...args);
  };
  try {
    const scanner = storageStats.createSessionStorageScanner({ appDataDir: appSingle, stateDir: stSingle, vaultDir: vaultSingle });
    const sRes = await scanner.scanSessionStorage(cidA, { force: true });
    assert.equal(sRes.ok, true);
  } finally {
    fs.readdirSync = origReaddirSync;
  }
  assert.equal(vaultReaddirs, 0, 'single-session scanSessionStorage must skip reclaim_vault traversal by default');

  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  try {
    const bState = path.join(root, 'batch-state');
    const bApp = path.join(root, 'batch-app');
    fs.mkdirSync(path.join(bApp, 'brain', cidA), { recursive: true });
    fs.writeFileSync(path.join(bApp, 'brain', cidA, 'note.md'), 'x');
    bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: cidA, stepIndex: 1, preview: 'bm1' } },
      { stateDir: bState }
    );
    const victimSettings = path.join(bState, 'settings.json');
    fs.writeFileSync(victimSettings, JSON.stringify({ secret: 'keep-me' }));
    const tok = sessionBatch.issueBatchConfirmToken({ action: 'delete', sessionIds: [cidA] });
    const delRes = sessionBatch.batchDeleteSessionsWithBackup(
      { sessionIds: [cidA], confirmToken: tok, confirmed: true },
      { stateDir: bState, appDataDir: bApp, testMode: true }
    );
    assert.equal(delRes.ok, true);
    const mf = JSON.parse(fs.readFileSync(delRes.manifestPath, 'utf8'));
    mf.prevMetaSnapshot.bookmarksStorePath = victimSettings;
    fs.writeFileSync(delRes.manifestPath, JSON.stringify(mf, null, 2));
    const undoRes = sessionBatch.undoBatchTransaction(delRes.txId, { stateDir: bState, appDataDir: bApp, testMode: true });
    assert.equal(undoRes.ok, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(victimSettings, 'utf8')), { secret: 'keep-me' }, 'tampered bookmarksStorePath must never overwrite settings.json');
    assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir: bState, cache: false }).store.bookmarks.length, 1);
  } finally {
    if (prevTestMode !== undefined) process.env.AG_METER_TEST_MODE = prevTestMode;
    else delete process.env.AG_METER_TEST_MODE;
  }

  const mpDir = path.join(root, 'mp-lock');
  fs.mkdirSync(mpDir, { recursive: true });
  const workerScript = `
    const bm = require(${JSON.stringify(path.resolve(__dirname, '../lib/meter-session-bookmarks.js'))});
    const stDir = process.argv[1];
    const cid = process.argv[2];
    for (let i = 0; i < 20; i++) {
      const r = bm.dispatchSessionBookmarksAction(
        { action: 'add', bookmark: { cascadeId: cid, stepIndex: i, preview: 'mp_' + i } },
        { stateDir: stDir }
      );
      if (!r || !r.ok) process.exit(2);
    }
  `;
  const runProc = (cid) => new Promise((resolve) => {
    const cp = spawn(process.execPath, ['-e', workerScript, mpDir, cid], { stdio: 'ignore' });
    cp.on('close', (code) => resolve(code));
  });
  const [ec1, ec2] = await Promise.all([runProc(cidA), runProc(cidB)]);
  assert.equal(ec1, 0);
  assert.equal(ec2, 0);
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir: mpDir, cache: false }).store.bookmarks.length, 40);
});

test('anti-bleeding round 2: host-native attr beats stale plugin attr, single-view no-attr reused node, resolveMessageDomOwnerInfo, 6-char/empty preview guard & uppercase UUID filter', async () => {
  const cidA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const cidB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const upperB = cidB.toUpperCase();

  const dom1 = createMiniDom();
  dom1.win.location = { pathname: `/c/${cidB}`, search: '', hash: '' };
  const view1 = dom1.doc.createElement('div');
  view1.setAttribute('data-testid', 'conversation-view');
  view1.setAttribute('data-ag-cascade-id', cidA);
  view1.setAttribute('data-cascade-id', cidB);
  const msg1 = dom1.doc.createElement('div');
  msg1.setAttribute('data-testid', 'user-message');
  msg1.setAttribute('data-step-index', '3');
  msg1.setAttribute('data-ag-cascade-id', cidA);
  msg1.textContent = 'Session B message 3';
  view1.appendChild(msg1);
  dom1.doc.body.appendChild(view1);

  const ctrl1 = navMod.createCommandPaletteAndNavController({
    document: dom1.doc,
    window: dom1.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    getCurrentSession: () => ({ cascadeId: upperB }),
    getCurrentSessionMessages: () => [{ cascadeId: upperB, role: 'user', stepIndex: 3, turnIndex: 1, text: 'Session B message 3', _domEl: msg1 }]
  });
  ctrl1.start();
  ctrl1.toggleBookmarkAt({ cascadeId: cidA, stepIndex: 3, preview: 'Session A message 3' });
  ctrl1.syncSessionScope(cidB);
  const star1 = msg1.querySelector('.ag-msg-star');
  assert.equal(star1.getAttribute('aria-pressed'), 'false', 'host native data-cascade-id on view must beat stale data-ag-cascade-id');
  assert.equal(msg1.getAttribute('data-ag-cascade-id'), null, 'conflicting stale data-ag-cascade-id on reused node must be purged');
  const toggleB = ctrl1.toggleBookmarkAt({ cascadeId: upperB, stepIndex: 3 });
  assert.equal(toggleB.bookmark.preview, 'Session B message 3', 'resolveMessageDomOwnerInfo & uppercase UUID filter must keep Session B message');
  ctrl1.dispose();

  let activeCid = cidA;
  const dom2 = createMiniDom();
  dom2.win.location = { pathname: '/', search: '', hash: '' };
  const view2 = dom2.doc.createElement('div');
  view2.setAttribute('data-testid', 'conversation-view');
  const msg2 = dom2.doc.createElement('div');
  msg2.setAttribute('data-testid', 'user-message');
  msg2.setAttribute('data-step-index', '3');
  msg2.setAttribute('data-ag-cascade-id', cidA);
  msg2.textContent = 'Message 3';
  view2.appendChild(msg2);
  dom2.doc.body.appendChild(view2);

  const ctrl2 = navMod.createCommandPaletteAndNavController({
    document: dom2.doc,
    window: dom2.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    getCurrentSession: () => ({ cascadeId: activeCid })
  });
  ctrl2.start();
  ctrl2.toggleBookmarkAt({ cascadeId: cidA, stepIndex: 3, preview: 'Session A msg 3' });
  activeCid = cidB;
  msg2.textContent = 'Session B msg 3';
  ctrl2.syncSessionScope(cidB);
  assert.equal(msg2.querySelector('.ag-msg-star').getAttribute('aria-pressed'), 'false', 'activeSession must beat stale node data-ag-cascade-id in single view');
  ctrl2.dispose();

  const dom3 = createMiniDom();
  dom3.win.location = { pathname: `/c/${cidB}`, search: '', hash: '' };
  const view3 = dom3.doc.createElement('div');
  view3.setAttribute('data-testid', 'conversation-view');
  view3.setAttribute('data-cascade-id', cidB);
  const mSubstr = dom3.doc.createElement('div');
  mSubstr.setAttribute('data-testid', 'user-message');
  mSubstr.textContent = 'please fix import error in auth.js';
  const mEmpty = dom3.doc.createElement('div');
  mEmpty.setAttribute('data-testid', 'user-message');
  mEmpty.textContent = '';
  view3.appendChild(mSubstr);
  view3.appendChild(mEmpty);
  dom3.doc.body.appendChild(view3);

  const ctrl3 = navMod.createCommandPaletteAndNavController({
    document: dom3.doc,
    window: dom3.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    getCurrentSession: () => ({ cascadeId: cidB })
  });
  ctrl3.start();
  ctrl3.toggleBookmarkAt({ cascadeId: cidB, stepIndex: 0, preview: 'import' });
  ctrl3.toggleBookmarkAt({ cascadeId: cidB, stepIndex: 1, preview: 'real question text' });
  ctrl3.syncSessionScope(cidB);
  assert.equal(mSubstr.querySelector('.ag-msg-star').getAttribute('aria-pressed'), 'false', '6-char bookmark must not match unrelated message via mid-string includes');
  assert.equal(mEmpty.querySelector('.ag-msg-star').getAttribute('aria-pressed'), 'false', 'text bookmark must not match empty/image-only auto-step node');
  ctrl3.dispose();
});

test('deep audit round 3: blocks nested ancestor symlink/junction bypass on reads, writes, locks, reclaim & restore', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-nested-symlink-');
  const cid = '11111111-2222-4333-8444-555555555555';

  const realDir = path.join(root, 'real-dir');
  const realSub = path.join(realDir, 'sub');
  const realDeepSub = path.join(realSub, 'a', 'b', 'c', 'd', 'e');
  fs.mkdirSync(realDeepSub, { recursive: true });

  const seedPayload = JSON.stringify({
    version: 1,
    updatedAt: 1000,
    bookmarks: [{ id: `${cid}:s1`, cascadeId: cid, stepIndex: 1, turnIndex: 0, role: 'user', preview: 'keep-me-safe', createdAt: 1000 }]
  });
  const realSubFile = path.join(realSub, bookmarksMod.BOOKMARKS_FILENAME);
  const realDeepFile = path.join(realDeepSub, bookmarksMod.BOOKMARKS_FILENAME);
  fs.writeFileSync(realSubFile, seedPayload, 'utf8');
  fs.writeFileSync(realDeepFile, seedPayload, 'utf8');

  assert.equal(bookmarksMod.checkBookmarkPathSymlinkSync(realSubFile).ok, true);
  assert.equal((await bookmarksMod.checkBookmarkPathSymlinkAsync(realSubFile)).ok, true);
  const normalRead = bookmarksMod.readSessionBookmarksStoreSync({ stateDir: realSub, cache: false });
  assert.equal(normalRead.readOk, true);
  assert.equal(normalRead.store.bookmarks.length, 1);

  const linkDir = path.join(root, 'link-dir');
  let junctionCreated = false;
  try {
    fs.symlinkSync(realDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir');
    junctionCreated = true;
  } catch { }
  assert.equal(junctionCreated, true, 'junction/symlink fixture must be creatable in temp dir');

  const nestedLinkSub = path.join(linkDir, 'sub');
  const nestedLinkFile = path.join(nestedLinkSub, bookmarksMod.BOOKMARKS_FILENAME);
  const deepLinkSub = path.join(linkDir, 'sub', 'a', 'b', 'c', 'd', 'e');
  const deepLinkFile = path.join(deepLinkSub, bookmarksMod.BOOKMARKS_FILENAME);
  const nonExistentLinkSub = path.join(linkDir, 'not-created-yet', 'inner');
  const nonExistentLinkFile = path.join(nonExistentLinkSub, bookmarksMod.BOOKMARKS_FILENAME);

  for (const target of [nestedLinkFile, deepLinkFile, nonExistentLinkFile]) {
    const syncCheck = bookmarksMod.checkBookmarkPathSymlinkSync(target);
    assert.equal(syncCheck.ok, false, `sync check must block ${target}`);
    assert.equal(syncCheck.symlinkBlocked, true);
    assert.equal(syncCheck.code, 'SYMLINK_PATH_BLOCKED');
    assert.equal(path.resolve(syncCheck.failedPath).toLowerCase(), path.resolve(linkDir).toLowerCase());

    const asyncCheck = await bookmarksMod.checkBookmarkPathSymlinkAsync(target);
    assert.equal(asyncCheck.ok, false, `async check must block ${target}`);
    assert.equal(asyncCheck.symlinkBlocked, true);
    assert.equal(asyncCheck.code, 'SYMLINK_PATH_BLOCKED');
    assert.equal(path.resolve(asyncCheck.failedPath).toLowerCase(), path.resolve(linkDir).toLowerCase());
  }

  const nestedRead = bookmarksMod.readSessionBookmarksStoreSync({ stateDir: nestedLinkSub, cache: false });
  assert.equal(nestedRead.readOk, false);
  assert.equal(nestedRead.symlinkBlocked, true);
  assert.equal(nestedRead.store.bookmarks.length, 0);

  const deepRead = bookmarksMod.readSessionBookmarksStoreSync({ stateDir: deepLinkSub, cache: false });
  assert.equal(deepRead.readOk, false);
  assert.equal(deepRead.symlinkBlocked, true);

  let lockAttempted = false;
  const origOpenSync = fs.openSync;
  fs.openSync = function (p, ...args) {
    if (String(p).endsWith('.lock')) lockAttempted = true;
    return origOpenSync.call(this, p, ...args);
  };
  let writeViaNested;
  let clearViaNested;
  let writeViaNonExistent;
  try {
    writeViaNested = bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: cid, stepIndex: 2, preview: 'must-not-write' } },
      { stateDir: nestedLinkSub }
    );
    clearViaNested = bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'clearAll' },
      { stateDir: deepLinkSub }
    );
    writeViaNonExistent = bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: cid, stepIndex: 3, preview: 'must-not-mkdir' } },
      { stateDir: nonExistentLinkSub }
    );
  } finally {
    fs.openSync = origOpenSync;
  }

  assert.equal(writeViaNested.ok, false);
  assert.equal(writeViaNested.error, 'SYMLINK_PATH_BLOCKED');
  assert.equal(clearViaNested.ok, false);
  assert.equal(clearViaNested.error, 'SYMLINK_PATH_BLOCKED');
  assert.equal(writeViaNonExistent.ok, false);
  assert.equal(writeViaNonExistent.error, 'SYMLINK_PATH_BLOCKED');
  assert.equal(lockAttempted, false, 'write lock MUST NOT touch nested junction target');
  assert.equal(fs.existsSync(`${realSubFile}.lock`), false);
  assert.equal(fs.existsSync(`${realDeepFile}.lock`), false);
  assert.equal(fs.existsSync(path.join(realDir, 'not-created-yet')), false);
  assert.equal(fs.readFileSync(realSubFile, 'utf8'), seedPayload);
  assert.equal(fs.readFileSync(realDeepFile, 'utf8'), seedPayload);

  const appDataDir = path.join(root, 'appdata');
  const scannerVaultState = path.join(root, 'vault-state');
  fs.mkdirSync(path.join(appDataDir, 'brain', 'sess-other-live'), { recursive: true });
  fs.writeFileSync(path.join(appDataDir, 'brain', 'sess-other-live', 'transcript.jsonl'), '{"msg":"ok"}\n');

  const nestedScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir: scannerVaultState,
    bookmarksStateDir: nestedLinkSub,
    persistThrottleMs: 0
  });
  const blockedReclaimBm = await nestedScanner.reclaimPluginBookmarks({ mode: 'all', confirmed: true });
  assert.equal(blockedReclaimBm.ok, false);
  assert.equal(blockedReclaimBm.errorCode, 'SYMLINK_PATH_BLOCKED');
  assert.equal(fs.readFileSync(realSubFile, 'utf8'), seedPayload);
  assert.equal(fs.existsSync(`${realSubFile}.lock`), false);

  const blockedTempOrphan = await nestedScanner.reclaimSessionTempStorage({
    confirmed: true,
    includeOrphanBookmarks: true
  });
  assert.equal(blockedTempOrphan.ok, true);
  assert.equal(blockedTempOrphan.txId, null);
  assert.ok(blockedTempOrphan.blockedProtectedCount >= 1, 'nested junction bookmark path must be counted as blocked');
  assert.equal(fs.readFileSync(realSubFile, 'utf8'), seedPayload);
  assert.equal(fs.existsSync(`${realSubFile}.lock`), false);

  const swapParent = path.join(root, 'swap-parent');
  const swapSub = path.join(swapParent, 'sub');
  fs.mkdirSync(swapSub, { recursive: true });
  const swapBmFile = path.join(swapSub, bookmarksMod.BOOKMARKS_FILENAME);
  fs.writeFileSync(swapBmFile, seedPayload, 'utf8');

  const swapScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir: path.join(root, 'swap-vault-state'),
    bookmarksStateDir: swapSub,
    persistThrottleMs: 0
  });
  const legitReclaim = await swapScanner.reclaimPluginBookmarks({ mode: 'all', confirmed: true });
  assert.equal(legitReclaim.ok, true);
  assert.ok(legitReclaim.txId);

  const victimDir = path.join(root, 'victim-dir');
  fs.mkdirSync(path.join(victimDir, 'sub'), { recursive: true });
  fs.rmSync(swapParent, { recursive: true, force: true });
  fs.symlinkSync(victimDir, swapParent, process.platform === 'win32' ? 'junction' : 'dir');

  const blockedRestore = await swapScanner.restoreReclaimedStorage(legitReclaim.txId);
  assert.equal(blockedRestore.ok, false);
  assert.equal(blockedRestore.errorCode, 'SYMLINK_PATH_BLOCKED');
  assert.equal(fs.existsSync(path.join(victimDir, 'sub', bookmarksMod.BOOKMARKS_FILENAME)), false);
  assert.equal(fs.existsSync(path.join(victimDir, 'sub', `${bookmarksMod.BOOKMARKS_FILENAME}.lock`)), false);

  const regularFileAsDir = path.join(root, 'not-a-dir.txt');
  fs.writeFileSync(regularFileAsDir, 'plain file', 'utf8');
  const invalidParentTarget = path.join(regularFileAsDir, 'sub', bookmarksMod.BOOKMARKS_FILENAME);
  assert.equal(bookmarksMod.checkBookmarkPathSymlinkSync(invalidParentTarget).ok, false);
  assert.equal((await bookmarksMod.checkBookmarkPathSymlinkAsync(invalidParentTarget)).ok, false);
});

test('deep audit round 3: reclaimSessionTempStorage(includeOrphanBookmarks) executes backup & prune atomically under lock with zero TOCTOU loss and full rollback on commit failure', async (t) => {
  const { withFileLockAsync } = require('../lib/meter-storage.js');
  const root = await createIsolatedTempRoot(t, 'acv-bm-temp-atomic-');
  const nowMs = Date.now();
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  {
    const appDataDir = path.join(root, 'case1-app');
    const stateDir = path.join(root, 'case1-state');
    const liveCid = 'sess-live-atomic-1';
    const orphanCid = 'sess-orphan-atomic-1';
    const tempFile = path.join(appDataDir, 'brain', liveCid, 'scratch', 'stale.tmp');
    await writeAgedFile(path.join(appDataDir, 'brain', liveCid, 'transcript.jsonl'), '{"msg":"live"}\n', nowMs);
    await writeAgedFile(tempFile, 'stale-temp-payload-1', expiredMtime);

    bookmarksMod.dispatchSessionBookmarksAction({
      action: 'add',
      bookmark: { cascadeId: liveCid, stepIndex: 1, turnIndex: 0, preview: 'Initial live bookmark', createdAt: nowMs - 5000 }
    }, { stateDir, nowMs: nowMs - 5000 });
    bookmarksMod.dispatchSessionBookmarksAction({
      action: 'add',
      bookmark: { cascadeId: orphanCid, stepIndex: 2, turnIndex: 0, preview: 'Orphan bookmark to prune', createdAt: nowMs - 4000 }
    }, { stateDir, nowMs: nowMs - 4000 });

    const tempFileNorm = path.resolve(tempFile).toLowerCase();
    let concurrentAdded = false;
    const raceFs = {
      ...fs,
      promises: {
        ...fs.promises,
        unlink: async (p) => {
          const ret = await fs.promises.unlink(p);
          if (!concurrentAdded && path.resolve(String(p)).toLowerCase() === tempFileNorm) {
            concurrentAdded = true;
            const addRes = bookmarksMod.dispatchSessionBookmarksAction({
              action: 'add',
              bookmark: { cascadeId: liveCid, stepIndex: 9, turnIndex: 4, preview: 'Added concurrently mid-reclaim', createdAt: nowMs - 100 }
            }, { stateDir, nowMs: nowMs - 100 });
            assert.equal(addRes.ok, true);
          }
          return ret;
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: raceFs,
      persistThrottleMs: 0
    });
    const res = await scanner.reclaimSessionTempStorage({
      confirmed: true,
      includeOrphanBookmarks: true,
      nowMs
    });
    assert.equal(res.ok, true);
    assert.equal(concurrentAdded, true);
    assert.equal(res.deletedFileCount, 1);
    assert.equal(res.removedBookmarkCount, 1);
    assert.equal(res.bookmarksChanged, true);
    assert.equal(fs.existsSync(tempFile), false);

    const afterPrune = bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks;
    assert.equal(afterPrune.length, 2);
    assert.ok(afterPrune.some((b) => b.cascadeId === liveCid && b.stepIndex === 1));
    assert.ok(afterPrune.some((b) => b.cascadeId === liveCid && b.stepIndex === 9));

    const restoreRes = await scanner.restoreReclaimedStorage(res.txId);
    assert.equal(restoreRes.ok, true);
    assert.equal(fs.existsSync(tempFile), true);
    const afterRestore = bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks;
    assert.equal(afterRestore.length, 3, 'restoring vault backup MUST NOT destroy bookmark added concurrently before prune');
    assert.ok(afterRestore.some((b) => b.cascadeId === liveCid && b.stepIndex === 9), 'concurrently-added active bookmark must survive restore');
    assert.ok(afterRestore.some((b) => b.cascadeId === orphanCid && b.stepIndex === 2), 'pruned orphan bookmark must be restored');
  }

  {
    const appDataDir = path.join(root, 'case2-app');
    const stateDir = path.join(root, 'case2-state');
    const liveCid = 'sess-live-lock-2';
    const orphanCid = 'sess-orphan-lock-2';
    const tempFile = path.join(appDataDir, 'brain', liveCid, 'scratch', 'old-lock.tmp');
    await writeAgedFile(path.join(appDataDir, 'brain', liveCid, 'transcript.jsonl'), '{"msg":"live2"}\n', nowMs);
    await writeAgedFile(tempFile, 'stale-temp-payload-2', expiredMtime);

    bookmarksMod.dispatchSessionBookmarksAction({
      action: 'add',
      bookmark: { cascadeId: liveCid, stepIndex: 1, preview: 'Live 2', createdAt: nowMs - 5000 }
    }, { stateDir, nowMs: nowMs - 5000 });
    bookmarksMod.dispatchSessionBookmarksAction({
      action: 'add',
      bookmark: { cascadeId: orphanCid, stepIndex: 1, preview: 'Orphan 2', createdAt: nowMs - 4000 }
    }, { stateDir, nowMs: nowMs - 4000 });

    const bmFilePath = bookmarksMod.resolveBookmarksFilePath({ stateDir });
    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      persistThrottleMs: 0
    });

    let lockHolderFinishedAt = 0;
    let reclaimPromise = null;
    await withFileLockAsync(bmFilePath, async () => {
      reclaimPromise = scanner.reclaimSessionTempStorage({
        confirmed: true,
        includeOrphanBookmarks: true,
        nowMs
      });
      await new Promise((r) => setTimeout(r, 120));
      const addedUnderLock = bookmarksMod.dispatchSessionBookmarksAction({
        action: 'add',
        bookmark: { cascadeId: liveCid, stepIndex: 7, preview: 'Written while holding lock', createdAt: nowMs - 50 }
      }, { stateDir, disableLock: true, nowMs: nowMs - 50 });
      assert.equal(addedUnderLock.ok, true);
      lockHolderFinishedAt = Date.now();
    }, { timeoutMs: 5000, staleMs: 30000, pollMs: 10 });

    const reclaimRes = await reclaimPromise;
    const reclaimFinishedAt = Date.now();
    assert.equal(reclaimRes.ok, true);
    assert.ok(reclaimFinishedAt >= lockHolderFinishedAt, 'reclaim must wait for bookmark lock holder before completing');
    assert.equal(reclaimRes.removedBookmarkCount, 1);

    const postReclaim = bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks;
    assert.equal(postReclaim.length, 2);
    assert.ok(postReclaim.some((b) => b.cascadeId === liveCid && b.stepIndex === 7));

    const restoreRes = await scanner.restoreReclaimedStorage(reclaimRes.txId);
    assert.equal(restoreRes.ok, true);
    const postRestore = bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks;
    assert.equal(postRestore.length, 3);
    assert.ok(postRestore.some((b) => b.cascadeId === liveCid && b.stepIndex === 7), 'locked concurrent write must be captured in backup and survive restore');
  }

  {
    const appDataDir = path.join(root, 'case3-app');
    const stateDir = path.join(root, 'case3-state');
    const liveCid = 'sess-live-only-3';
    const orphanCid = 'sess-orphan-only-3';
    await writeAgedFile(path.join(appDataDir, 'brain', liveCid, 'transcript.jsonl'), '{"msg":"live3"}\n', nowMs);

    bookmarksMod.dispatchSessionBookmarksAction({
      action: 'add',
      bookmark: { cascadeId: liveCid, stepIndex: 0, preview: 'Keep 3', createdAt: nowMs - 2000 }
    }, { stateDir, nowMs: nowMs - 2000 });
    bookmarksMod.dispatchSessionBookmarksAction({
      action: 'add',
      bookmark: { cascadeId: orphanCid, stepIndex: 0, preview: 'Orphan 3', createdAt: nowMs - 1000 }
    }, { stateDir, nowMs: nowMs - 1000 });

    const bmFilePath = bookmarksMod.resolveBookmarksFilePath({ stateDir });
    const origSha = crypto.createHash('sha256').update(fs.readFileSync(bmFilePath)).digest('hex');

    const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
    const res = await scanner.reclaimSessionTempStorage({
      confirmed: true,
      includeOrphanBookmarks: true,
      nowMs
    });
    assert.equal(res.ok, true);
    assert.ok(res.txId);
    assert.equal(res.deletedFileCount, 0);
    assert.equal(res.removedBookmarkCount, 1);
    assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks.length, 1);

    const restored = await scanner.restoreReclaimedStorage(res.txId);
    assert.equal(restored.ok, true);
    assert.equal(restored.restoredBookmarkCount, 2);
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(bmFilePath)).digest('hex'), origSha);
  }

  {
    const appDataDir = path.join(root, 'case4-app');
    const stateDir = path.join(root, 'case4-state');
    const liveCid = 'sess-live-rollback-4';
    const orphanCid = 'sess-orphan-rollback-4';
    const tempFile = path.join(appDataDir, 'brain', liveCid, 'scratch', 'rollback.tmp');
    await writeAgedFile(path.join(appDataDir, 'brain', liveCid, 'transcript.jsonl'), '{"msg":"live4"}\n', nowMs);
    await writeAgedFile(tempFile, 'must-rollback-temp-bytes', expiredMtime);

    bookmarksMod.dispatchSessionBookmarksAction({
      action: 'add',
      bookmark: { cascadeId: liveCid, stepIndex: 1, preview: 'Live 4', createdAt: nowMs - 3000 }
    }, { stateDir, nowMs: nowMs - 3000 });
    bookmarksMod.dispatchSessionBookmarksAction({
      action: 'add',
      bookmark: { cascadeId: orphanCid, stepIndex: 2, preview: 'Orphan 4', createdAt: nowMs - 2000 }
    }, { stateDir, nowMs: nowMs - 2000 });

    const bmFilePath = bookmarksMod.resolveBookmarksFilePath({ stateDir });
    const origTempSha = crypto.createHash('sha256').update(fs.readFileSync(tempFile)).digest('hex');
    const origBmSha = crypto.createHash('sha256').update(fs.readFileSync(bmFilePath)).digest('hex');

    let injectedCommitFailure = false;
    const failCommitFs = {
      ...fs,
      promises: {
        ...fs.promises,
        rename: async (src, dst) => {
          if (path.basename(String(dst)) === 'manifest.json') {
            try {
              const parsed = JSON.parse(await fs.promises.readFile(src, 'utf8'));
              if (parsed && parsed.state === 'committed') {
                injectedCommitFailure = true;
                const err = new Error('ENOSPC: simulated committed manifest publish failure');
                err.code = 'ENOSPC';
                throw err;
              }
            } catch (readOrInjectErr) {
              if (readOrInjectErr && readOrInjectErr.code === 'ENOSPC') throw readOrInjectErr;
            }
          }
          return fs.promises.rename(src, dst);
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: failCommitFs,
      persistThrottleMs: 0
    });

    await assert.rejects(
      () => scanner.reclaimSessionTempStorage({
        confirmed: true,
        includeOrphanBookmarks: true,
        nowMs
      }),
      (err) => err && err.code === 'ENOSPC' && Array.isArray(err.rollbackErrors) && err.rollbackErrors.length === 0
    );

    assert.equal(injectedCommitFailure, true);
    assert.equal(fs.existsSync(tempFile), true, 'temp file must be rolled back on committed manifest failure');
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(tempFile)).digest('hex'), origTempSha);
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(bmFilePath)).digest('hex'), origBmSha, 'bookmarks must be rolled back byte-for-byte on committed manifest failure');
    assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks.length, 2);

    const txList = await scanner.listReclaimTransactions();
    assert.equal(txList.length, 0, 'fully rolled-back unpublished transaction must not leave a stale staging tx behind');
  }
});

test('deep audit round 4: closes lock-file symlink bypass, commit-vs-rollback lock gap, in-lock active-session recheck, prune error propagation & partial recovery fallback', async (t) => {
  const { withFileLockAsync } = require('../lib/meter-storage.js');
  const root = await createIsolatedTempRoot(t, 'acv-bm-audit-r4-');
  const nowMs = Date.now();
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  {
    const stateDir = path.join(root, 'lock-sym-state');
    const victimDir = path.join(root, 'lock-sym-victim');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(victimDir, { recursive: true });
    const bmPath = bookmarksMod.resolveBookmarksFilePath({ stateDir });
    const lockPath = `${bmPath}.lock`;
    fs.symlinkSync(victimDir, lockPath, process.platform === 'win32' ? 'junction' : 'dir');

    let lockReadAttempted = false;
    const origReadFileSync = fs.readFileSync;
    fs.readFileSync = function (p, ...args) {
      if (String(p).endsWith('.lock')) lockReadAttempted = true;
      return origReadFileSync.call(this, p, ...args);
    };
    let addRes;
    try {
      addRes = bookmarksMod.dispatchSessionBookmarksAction(
        { action: 'add', bookmark: { cascadeId: 'sess-lock-sym', stepIndex: 1, preview: 'blocked' } },
        { stateDir, lockOptions: { timeoutMs: 250 } }
      );
    } finally {
      fs.readFileSync = origReadFileSync;
    }
    assert.equal(addRes.ok, false);
    assert.equal(addRes.error, 'SYMLINK_PATH_BLOCKED');
    assert.equal(lockReadAttempted, false, 'symlink .lock must be rejected before lock code reads it');

    fs.writeFileSync(bmPath, JSON.stringify({
      version: 1,
      updatedAt: nowMs,
      bookmarks: [{ id: 'sess-lock-sym:s1', cascadeId: 'sess-lock-sym', stepIndex: 1, turnIndex: 0, role: 'user', preview: 'keep', createdAt: nowMs }]
    }), 'utf8');
    const appDataDir = path.join(root, 'lock-sym-app');
    fs.mkdirSync(path.join(appDataDir, 'brain', 'sess-other-live'), { recursive: true });
    const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
    const blockedReclaim = await scanner.reclaimPluginBookmarks({ mode: 'all', confirmed: true });
    assert.equal(blockedReclaim.ok, false);
    assert.equal(blockedReclaim.errorCode, 'SYMLINK_PATH_BLOCKED');
  }

  {
    const stateDir = path.join(root, 'dir-target-state');
    const dirTarget = path.join(stateDir, bookmarksMod.BOOKMARKS_FILENAME);
    fs.mkdirSync(dirTarget, { recursive: true });

    const syncCheck = bookmarksMod.checkBookmarkPathSymlinkSync(dirTarget, fs, { expectFile: true });
    assert.equal(syncCheck.ok, false);
    assert.equal(syncCheck.code, 'TARGET_NOT_FILE');

    let lockOpened = false;
    const origOpenSync = fs.openSync;
    fs.openSync = function (p, ...args) {
      if (String(p).endsWith('.lock')) lockOpened = true;
      return origOpenSync.call(this, p, ...args);
    };
    let addRes;
    try {
      addRes = bookmarksMod.dispatchSessionBookmarksAction(
        { action: 'add', bookmark: { cascadeId: 'sess-dir-target', stepIndex: 1, preview: 'x' } },
        { stateDir }
      );
    } finally {
      fs.openSync = origOpenSync;
    }
    assert.equal(addRes.ok, false);
    assert.equal(addRes.code, 'TARGET_NOT_FILE');
    assert.equal(lockOpened, false, 'directory target must be rejected before creating .lock');
    assert.equal(fs.existsSync(`${dirTarget}.lock`), false);

    const nulCheck = bookmarksMod.checkBookmarkPathSymlinkSync(path.join(stateDir, 'bad\0path', bookmarksMod.BOOKMARKS_FILENAME));
    assert.equal(nulCheck.ok, false);
    assert.equal(nulCheck.code, 'EINVAL');
  }

  {
    const realTmpTarget = path.join(root, 'relocated-tmp-real');
    const junctionTmp = path.join(root, 'relocated-tmp-junction');
    fs.mkdirSync(path.join(realTmpTarget, 'normal-sub'), { recursive: true });
    fs.symlinkSync(realTmpTarget, junctionTmp, process.platform === 'win32' ? 'junction' : 'dir');

    const outsideTarget = path.join(root, 'outside-target-dir');
    fs.mkdirSync(path.join(outsideTarget, 'deep'), { recursive: true });
    const nestedEvilLink = path.join(junctionTmp, 'evil-link');
    fs.symlinkSync(outsideTarget, nestedEvilLink, process.platform === 'win32' ? 'junction' : 'dir');

    const origTmpdir = os.tmpdir;
    os.tmpdir = () => junctionTmp;
    try {
      const safePath = path.join(junctionTmp, 'normal-sub', bookmarksMod.BOOKMARKS_FILENAME);
      const evilPath = path.join(nestedEvilLink, 'deep', bookmarksMod.BOOKMARKS_FILENAME);
      assert.equal(bookmarksMod.checkBookmarkPathSymlinkSync(safePath).ok, true, 'normal path under junction os.tmpdir() must pass');
      assert.equal((await bookmarksMod.checkBookmarkPathSymlinkAsync(safePath)).ok, true);

      const evilSync = bookmarksMod.checkBookmarkPathSymlinkSync(evilPath);
      assert.equal(evilSync.ok, false);
      assert.equal(evilSync.code, 'SYMLINK_PATH_BLOCKED');
      const evilAsync = await bookmarksMod.checkBookmarkPathSymlinkAsync(evilPath);
      assert.equal(evilAsync.ok, false);
      assert.equal(evilAsync.code, 'SYMLINK_PATH_BLOCKED');
    } finally {
      os.tmpdir = origTmpdir;
    }
  }

  {
    const appDataDir = path.join(root, 'restore-toctou-app');
    const stateDir = path.join(root, 'restore-toctou-vault');
    const bmParent = path.join(root, 'restore-toctou-bm-parent');
    const bmSub = path.join(bmParent, 'sub');
    const victimDir = path.join(root, 'restore-toctou-victim');
    fs.mkdirSync(path.join(appDataDir, 'brain', 'sess-r4-swap'), { recursive: true });
    fs.mkdirSync(bmSub, { recursive: true });
    fs.mkdirSync(path.join(victimDir, 'sub'), { recursive: true });
    bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: 'sess-r4-swap', stepIndex: 1, preview: 'swap-safe' } },
      { stateDir: bmSub }
    );
    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      bookmarksStateDir: bmSub,
      persistThrottleMs: 0
    });
    const rec = await scanner.reclaimPluginBookmarks({ mode: 'all', confirmed: true });
    assert.equal(rec.ok, true);

    let swapped = false;
    const swapMidRestoreFs = {
      ...fs,
      promises: {
        ...fs.promises,
        mkdir: async (p, opts) => {
          const ret = await fs.promises.mkdir(p, opts);
          if (!swapped && path.resolve(String(p)).toLowerCase() === path.resolve(bmSub).toLowerCase()) {
            swapped = true;
            fs.rmSync(bmParent, { recursive: true, force: true });
            fs.symlinkSync(victimDir, bmParent, process.platform === 'win32' ? 'junction' : 'dir');
          }
          return ret;
        }
      }
    };
    const swapScanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      bookmarksStateDir: bmSub,
      fs: swapMidRestoreFs,
      persistThrottleMs: 0
    });
    const restoreRes = await swapScanner.restoreReclaimedStorage(rec.txId);
    assert.equal(swapped, true);
    assert.equal(restoreRes.ok, false);
    assert.equal(restoreRes.errorCode, 'SYMLINK_PATH_BLOCKED');
    assert.equal(fs.existsSync(path.join(victimDir, 'sub', bookmarksMod.BOOKMARKS_FILENAME)), false);
  }

  for (const modeName of ['temp-combined', 'bookmarks-only']) {
    const appDataDir = path.join(root, `commit-lock-${modeName}-app`);
    const stateDir = path.join(root, `commit-lock-${modeName}-state`);
    const liveCid = `sess-live-${modeName}`;
    const orphanCid = `sess-orphan-${modeName}`;
    fs.mkdirSync(path.join(appDataDir, 'brain', liveCid, 'scratch'), { recursive: true });
    fs.writeFileSync(path.join(appDataDir, 'brain', liveCid, 'transcript.jsonl'), '{}\n');
    const tempFile = path.join(appDataDir, 'brain', liveCid, 'scratch', 'stale.tmp');
    if (modeName === 'temp-combined') {
      await writeAgedFile(tempFile, 'stale-temp-lock-check', expiredMtime);
    }

    bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: liveCid, stepIndex: 1, preview: 'L1', createdAt: nowMs - 5000 } },
      { stateDir, nowMs: nowMs - 5000 }
    );
    bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: orphanCid, stepIndex: 2, preview: 'O2', createdAt: nowMs - 4000 } },
      { stateDir, nowMs: nowMs - 4000 }
    );

    const bmFilePath = bookmarksMod.resolveBookmarksFilePath({ stateDir });
    const origRename = fs.promises.rename;
    let lockHeldDuringCommit = false;
    let concurrentBlockedDuringCommit = false;
    fs.promises.rename = async function (src, dst) {
      if (path.basename(String(dst)) === 'manifest.json' && path.resolve(String(dst)).toLowerCase().startsWith(path.resolve(stateDir).toLowerCase())) {
        const parsed = JSON.parse(await fs.promises.readFile(src, 'utf8'));
        if (parsed && parsed.state === 'committed') {
          lockHeldDuringCommit = fs.existsSync(`${bmFilePath}.lock`);
          try {
            bookmarksMod.dispatchSessionBookmarksAction(
              { action: 'add', bookmark: { cascadeId: liveCid, stepIndex: 88, preview: 'Concurrent blocked', createdAt: nowMs } },
              { stateDir, nowMs, lockOptions: { timeoutMs: 80, pollMs: 10 } }
            );
          } catch {
            concurrentBlockedDuringCommit = true;
          }
          const err = new Error('ENOSPC: commit failed under lock');
          err.code = 'ENOSPC';
          throw err;
        }
      }
      return origRename.call(this, src, dst);
    };

    const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
    try {
      await assert.rejects(
        () => (modeName === 'temp-combined'
          ? scanner.reclaimSessionTempStorage({ confirmed: true, includeOrphanBookmarks: true, nowMs })
          : scanner.reclaimPluginBookmarks({ mode: 'orphans', confirmed: true, nowMs })),
        (err) => err && err.code === 'ENOSPC' && Array.isArray(err.rollbackErrors) && err.rollbackErrors.length === 0
      );
    } finally {
      fs.promises.rename = origRename;
    }

    assert.equal(lockHeldDuringCommit, true, `${modeName}: bmFileLock MUST stay held during committed manifest publish`);
    assert.equal(concurrentBlockedDuringCommit, true, `${modeName}: concurrent bookmark write MUST NOT slip between prune and commit/rollback`);
    assert.equal(fs.existsSync(`${bmFilePath}.lock`), false, `${modeName}: bmFileLock MUST be released after rollback`);
    if (modeName === 'temp-combined') {
      assert.equal(fs.existsSync(tempFile), true);
    }
    const afterRb = bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks;
    assert.equal(afterRb.length, 2);
    const postAdd = bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: liveCid, stepIndex: 88, preview: 'Post rollback add', createdAt: nowMs } },
      { stateDir, nowMs }
    );
    assert.equal(postAdd.ok, true);
    assert.equal(postAdd.bookmarks.length, 3);
  }

  for (const modeName of ['temp-combined', 'bookmarks-only']) {
    const appDataDir = path.join(root, `new-sess-recheck-${modeName}-app`);
    const stateDir = path.join(root, `new-sess-recheck-${modeName}-state`);
    const liveCid = `sess-old-live-${modeName}`;
    const brandNewCid = `sess-brand-new-${modeName}`;
    const orphanCid = `sess-true-orphan-${modeName}`;
    fs.mkdirSync(path.join(appDataDir, 'brain', liveCid), { recursive: true });
    fs.writeFileSync(path.join(appDataDir, 'brain', liveCid, 'transcript.jsonl'), '{}\n');

    bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: liveCid, stepIndex: 1, preview: 'Old live', createdAt: nowMs - 5000 } },
      { stateDir }
    );
    bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: orphanCid, stepIndex: 1, preview: 'True orphan', createdAt: nowMs - 4000 } },
      { stateDir }
    );

    const bmFilePath = bookmarksMod.resolveBookmarksFilePath({ stateDir });
    const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
    let pendingPromise = null;
    await withFileLockAsync(bmFilePath, async () => {
      pendingPromise = modeName === 'temp-combined'
        ? scanner.reclaimSessionTempStorage({ confirmed: true, includeOrphanBookmarks: true, nowMs })
        : scanner.reclaimPluginBookmarks({ mode: 'orphans', confirmed: true, nowMs });
      await new Promise((r) => setTimeout(r, 80));
      fs.mkdirSync(path.join(appDataDir, 'brain', brandNewCid), { recursive: true });
      fs.writeFileSync(path.join(appDataDir, 'brain', brandNewCid, 'transcript.jsonl'), '{}\n');
      const addNew = bookmarksMod.dispatchSessionBookmarksAction(
        { action: 'add', bookmark: { cascadeId: brandNewCid, stepIndex: 0, preview: 'Brand new active session', createdAt: nowMs } },
        { stateDir, disableLock: true }
      );
      assert.equal(addNew.ok, true);
    }, { timeoutMs: 5000, staleMs: 30000, pollMs: 10 });

    const res = await pendingPromise;
    assert.equal(res.ok, true);
    const removedCount = modeName === 'temp-combined' ? res.removedBookmarkCount : res.removedCount;
    assert.equal(removedCount, 1, `${modeName}: only the true orphan may be pruned`);
    const remaining = bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks;
    assert.equal(remaining.length, 2);
    assert.ok(remaining.some((b) => b.cascadeId === brandNewCid), `${modeName}: newly created active session bookmark MUST survive`);
    assert.ok(!remaining.some((b) => b.cascadeId === orphanCid), `${modeName}: true orphan MUST be pruned`);
  }

  {
    const appDataDir = path.join(root, 'prune-fail-app');
    const stateDir = path.join(root, 'prune-fail-state');
    const liveCid = 'sess-live-prune-fail';
    const orphanCid = 'sess-orphan-prune-fail';
    const tempFile = path.join(appDataDir, 'brain', liveCid, 'scratch', 'restore-on-prune-fail.tmp');
    await writeAgedFile(path.join(appDataDir, 'brain', liveCid, 'transcript.jsonl'), '{}\n', nowMs);
    await writeAgedFile(tempFile, 'temp-bytes-must-rollback', expiredMtime);

    bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: liveCid, stepIndex: 1, preview: 'Keep' } },
      { stateDir }
    );
    bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: orphanCid, stepIndex: 2, preview: 'Orphan' } },
      { stateDir }
    );

    const failBmWriteFs = {
      ...fs,
      writeFileSync: (p, ...args) => {
        if (String(p).includes(bookmarksMod.BOOKMARKS_FILENAME)) {
          const err = new Error('EACCES: bookmark disk write failed');
          err.code = 'EACCES';
          throw err;
        }
        return fs.writeFileSync(p, ...args);
      },
      promises: fs.promises
    };
    const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, fs: failBmWriteFs, persistThrottleMs: 0 });
    await assert.rejects(
      () => scanner.reclaimSessionTempStorage({ confirmed: true, includeOrphanBookmarks: true, nowMs }),
      (err) => err && err.code === 'EACCES' && Array.isArray(err.rollbackErrors) && err.rollbackErrors.length === 0
    );
    assert.equal(fs.existsSync(tempFile), true, 'unlinked temp file MUST be rolled back when pruneOrphans write fails');
    assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks.length, 2);
  }

  for (const allowPartialWrite of [true, false]) {
    const tag = allowPartialWrite ? 'partial-ok' : 'all-enospc';
    const appDataDir = path.join(root, `rb-fail-${tag}-app`);
    const stateDir = path.join(root, `rb-fail-${tag}-state`);
    const liveCid = `sess-live-rbf-${tag}`;
    const orphanCid = `sess-orphan-rbf-${tag}`;
    fs.mkdirSync(path.join(appDataDir, 'brain', liveCid), { recursive: true });
    fs.writeFileSync(path.join(appDataDir, 'brain', liveCid, 'transcript.jsonl'), '{}\n');
    bookmarksMod.dispatchSessionBookmarksAction(
      { action: 'add', bookmark: { cascadeId: orphanCid, stepIndex: 1, preview: 'Must recover' } },
      { stateDir }
    );

    const bmFilePath = bookmarksMod.resolveBookmarksFilePath({ stateDir });
    const origSha = crypto.createHash('sha256').update(fs.readFileSync(bmFilePath)).digest('hex');

    const failDoubleFs = {
      ...fs,
      promises: {
        ...fs.promises,
        rename: async (src, dst) => {
          if (path.basename(String(dst)) === 'manifest.json') {
            const parsed = JSON.parse(await fs.promises.readFile(src, 'utf8'));
            if (parsed && (parsed.state === 'committed' || (!allowPartialWrite && parsed.state === 'partial'))) {
              const err = new Error('ENOSPC: manifest write failed');
              err.code = 'ENOSPC';
              throw err;
            }
          }
          if (path.resolve(String(dst)).toLowerCase() === path.resolve(bmFilePath).toLowerCase()) {
            const err = new Error('EACCES: bookmark rollback rename failed');
            err.code = 'EACCES';
            throw err;
          }
          return fs.promises.rename(src, dst);
        }
      }
    };
    const failScanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, fs: failDoubleFs, persistThrottleMs: 0 });
    await assert.rejects(
      () => failScanner.reclaimPluginBookmarks({ mode: 'all', confirmed: true }),
      (err) => err && err.code === 'ENOSPC' && Array.isArray(err.rollbackErrors) && err.rollbackErrors.length === 1
    );

    const cleanScanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
    if (allowPartialWrite) {
      const list = await cleanScanner.listReclaimTransactions();
      assert.equal(list.length, 1);
      assert.equal(list[0].state, 'partial');
      const restored = await cleanScanner.restoreReclaimedStorage(list[0].txId);
      assert.equal(restored.ok, true);
      assert.equal(crypto.createHash('sha256').update(fs.readFileSync(bmFilePath)).digest('hex'), origSha);
    } else {
      const allTxs = await cleanScanner.listReclaimTransactions({ includeStaging: true });
      assert.equal(allTxs.length, 1, 'txDir MUST be preserved when both rollback and partial manifest write fail');
      assert.equal(allTxs[0].state, 'staging');
      const vaultRoot = storageStats.resolveVaultRootDir({ stateDir }, appDataDir);
      assert.equal(fs.existsSync(path.join(vaultRoot, allTxs[0].txId, 'blobs', 'plugin_bookmarks.json.gz')), true);
    }
  }
});

test('audit F-01: Sidecar allowlist includes /session-bookmarks-action outside read-only cache and executes add/list roundtrip', async (t) => {
  const { pathToFileURL } = require('node:url');
  const root = await createIsolatedTempRoot(t, 'acv-bm-sidecar-');
  const stateDir = path.join(root, 'sc-state');
  fs.mkdirSync(stateDir, { recursive: true });

  const sidecarPath = path.resolve(__dirname, '../sidecars/panel/main.mjs');
  const sidecarMod = await import(pathToFileURL(sidecarPath).href);

  assert.equal(sidecarMod.ALLOWED_SIDECAR_INVOKE_ROUTES.has('/session-bookmarks-action'), true);
  assert.equal(sidecarMod.SIDECAR_READ_ONLY_INVOKE_ROUTES.has('/session-bookmarks-action'), false);

  let sidecarRt = null;
  try {
    sidecarRt = await sidecarMod.bootNativeSidecarRuntime({
      testMode: true,
      stateDir,
      forceStandalone: true,
      standalonePort: 0,
      skipAutoLauncherSync: true,
      _inspectLiveCdpState: async () => ({ ok: true, cdpPorts: [], pages: [] }),
      _reinjectMissingCdpPages: async () => ({ ok: true, injectedCount: 0 })
    });

    const cid = '12345678-1234-4123-8123-123456789abc';
    const addOut = await sidecarRt.dispatchPanelApi('/api/invoke', {
      route: '/session-bookmarks-action',
      body: {
        action: 'add',
        stateDir,
        bookmark: { cascadeId: cid, stepIndex: 5, turnIndex: 2, preview: 'Sidecar persisted note', createdAt: 2500 }
      }
    });
    assert.equal(addOut.ok, true);
    assert.equal(addOut.added, true);
    assert.equal(addOut.filePath, undefined);
    assert.equal(addOut.bookmarks.length, 1);

    const listOut = await sidecarRt.dispatchPanelApi('/api/invoke', {
      route: '/session-bookmarks-action',
      body: { action: 'list', stateDir }
    });
    assert.equal(listOut.ok, true);
    assert.equal(listOut.totalCount, 1);
    assert.equal(listOut.bookmarks[0].preview, 'Sidecar persisted note');
    assert.equal(listOut.filePath, undefined);
  } finally {
    if (sidecarRt) {
      await sidecarRt.shutdown({ disposeWindows: false });
    }
  }
});

test('audit F-02/F-03/F-06: WSL2 & multi-root offline GC protection, extended session ID alignment & zero-active circuit breaker', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-wsl-gc-');
  const winAppDir = path.join(root, 'win-app');
  const wslDistroRoot = path.join(root, 'wsl-ubuntu');
  const wslAppDir = path.join(wslDistroRoot, 'home', 'alice', '.gemini', 'antigravity');
  const stateDir = path.join(root, 'state');

  fs.mkdirSync(path.join(winAppDir, 'brain'), { recursive: true });
  const wslCid = 'wsl-sess-active-01';
  const extCid = 'ext.session.v1@workspace';
  const orphanCid = 'deleted-orphan-99';

  await writeAgedFile(path.join(wslAppDir, 'brain', wslCid, 'transcript.jsonl'), '{"msg":"wsl"}\n');
  await writeAgedFile(path.join(winAppDir, 'conversations', `${extCid}.pb`), 'proto');

  for (const [cid, idx] of [[wslCid, 1], [extCid, 2], [orphanCid, 3]]) {
    const r = bookmarksMod.dispatchSessionBookmarksAction({
      action: 'add',
      bookmark: { cascadeId: cid, stepIndex: idx, preview: `Bookmark ${cid}`, createdAt: 1000 + idx }
    }, { stateDir });
    assert.equal(r.ok, true);
  }

  const wslScanner = storageStats.createSessionStorageScanner({
    appDataDir: winAppDir,
    wslRoots: [wslDistroRoot],
    stateDir,
    persistThrottleMs: 0
  });
  const pruneRes = await wslScanner.reclaimPluginBookmarks({ mode: 'orphans', confirmed: true });
  assert.equal(pruneRes.ok, true);
  assert.equal(pruneRes.removedCount, 1);
  const keptIds = bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks.map((b) => b.cascadeId).sort();
  assert.deepEqual(keptIds, [extCid, wslCid].sort());

  const offlineRoot = path.join(root, 'offline-wsl-distro');
  const offlineScanner = storageStats.createSessionStorageScanner({
    appDataDir: winAppDir,
    wslRoots: [offlineRoot],
    stateDir,
    persistThrottleMs: 0
  });
  const blockedOffline = await offlineScanner.reclaimPluginBookmarks({ mode: 'orphans', confirmed: true });
  assert.equal(blockedOffline.ok, false);
  assert.equal(blockedOffline.errorCode, 'ACTIVE_SESSIONS_DISCOVERY_FAILED');
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks.length, 2);

  const emptyWinDir = path.join(root, 'empty-win-app');
  fs.mkdirSync(path.join(emptyWinDir, 'brain'), { recursive: true });
  const zeroActiveScanner = storageStats.createSessionStorageScanner({
    appDataDir: emptyWinDir,
    stateDir,
    persistThrottleMs: 0
  });
  const blockedZeroActive = await zeroActiveScanner.reclaimPluginBookmarks({ mode: 'orphans', confirmed: true });
  assert.equal(blockedZeroActive.ok, false);
  assert.equal(blockedZeroActive.errorCode, 'ACTIVE_SESSIONS_DISCOVERY_FAILED');
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir, cache: false }).store.bookmarks.length, 2);
});

test('audit F-07 & clearAll watermark: HTTP/IPC /session-bookmarks-action redacts all host paths and blocks stale pre-clear sync resurrection', async (t) => {
  const http = require('node:http');
  const { createLiveRequestHandler } = require('../lib/live-host.js');
  const root = await createIsolatedTempRoot(t, 'acv-bm-redact-');
  const stateDir = path.join(root, 'secret_state_folder');
  fs.mkdirSync(stateDir, { recursive: true });

  const secret = 'bm-redact-token';
  const origin = 'http://127.0.0.1:42345';
  const srv = http.createServer(createLiveRequestHandler({
    secret,
    api: { origin, origins: [origin] },
    backendSource: 'live-http'
  }));
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => srv.close());
  const { port } = srv.address();

  const postBm = (payload) => new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/session-bookmarks-action',
      method: 'POST',
      headers: {
        Origin: origin,
        'X-AG-Context-Token': secret,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => resolve({ raw, json: JSON.parse(raw) }));
    });
    req.on('error', reject);
    req.end(body);
  });

  const assertNoHostPathLeak = (rawJson) => {
    const lower = rawJson.toLowerCase();
    assert.equal(lower.includes('secret_state_folder'), false);
    assert.equal(lower.includes(stateDir.toLowerCase()), false);
    assert.equal(lower.includes(stateDir.replace(/\\/g, '/').toLowerCase()), false);
  };

  const addRes = await postBm({
    action: 'add',
    stateDir,
    bookmark: { cascadeId: 'sess-redact-1', stepIndex: 1, preview: 'Safe item', createdAt: 1000 }
  });
  assert.equal(addRes.json.ok, true);
  assert.equal(addRes.json.filePath, undefined);
  assertNoHostPathLeak(addRes.raw);

  const listRes = await postBm({ action: 'list', stateDir });
  assert.equal(listRes.json.ok, true);
  assert.equal(listRes.json.filePath, undefined);
  assertNoHostPathLeak(listRes.raw);

  const bmFile = bookmarksMod.resolveBookmarksFilePath({ stateDir });
  fs.writeFileSync(bmFile, '{"bookmarks":[BROKEN', 'utf8');
  const recoverRes = await postBm({
    action: 'add',
    stateDir,
    bookmark: { cascadeId: 'sess-redact-1', stepIndex: 2, preview: 'Recovered', createdAt: 2000 }
  });
  assert.equal(recoverRes.json.ok, true);
  assert.equal(recoverRes.json.recoveredFromCorrupt, true);
  assert.equal(recoverRes.json.quarantinePath, undefined);
  assert.equal(recoverRes.json.filePath, undefined);
  assertNoHostPathLeak(recoverRes.raw);

  const dirState = path.join(root, 'secret_state_folder_dir');
  fs.mkdirSync(path.join(dirState, bookmarksMod.BOOKMARKS_FILENAME), { recursive: true });
  const failRes = await postBm({ action: 'list', stateDir: dirState });
  assert.equal(failRes.json.ok, false);
  assert.equal(failRes.json.filePath, undefined);
  assert.equal(failRes.raw.toLowerCase().includes('secret_state_folder_dir'), false);

  const wmState = path.join(root, 'wm-state');
  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-wm-1', stepIndex: 1, preview: 'Old item', createdAt: 1500 }
  }, { stateDir: wmState, nowMs: 1500 });
  const clr = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'clearAll',
    keepClearedWatermark: true
  }, { stateDir: wmState, nowMs: 5000 });
  assert.equal(clr.ok, true);
  assert.equal(clr.clearedAt, 5000);

  const staleSync = bookmarksMod.dispatchSessionBookmarksAction({
    action: 'sync',
    bookmarks: [
      { cascadeId: 'sess-wm-1', stepIndex: 1, preview: 'Old item', createdAt: 1500 },
      { cascadeId: 'sess-wm-1', stepIndex: 2, preview: 'Legacy item without ts' }
    ]
  }, { stateDir: wmState, nowMs: 6000 });
  assert.equal(staleSync.ok, true);
  assert.equal(staleSync.mergedAdded, 0);
  assert.equal(staleSync.bookmarks.length, 0);
});

test('audit F-09: star guide avoids premature flash before initial backend sync and persists dismissed guideSeen across blank ports', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-guide-');
  const stateDir = path.join(root, 'guide-state');
  const cid = '11111111-2222-4333-8444-666666666666';

  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: cid, stepIndex: 0, preview: 'Existing disk bookmark', createdAt: 1000 }
  }, { stateDir });

  let releaseInitialSync = null;
  const syncBarrier = new Promise((resolve) => { releaseInitialSync = resolve; });
  const delayedBackend = async (payload) => {
    if (payload.action === 'sync' || payload.action === 'list') {
      await syncBarrier;
    }
    return bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir });
  };

  const buildVisibleChatDom = () => {
    const dom = createMiniDom();
    dom.win.location = { pathname: `/c/${cid}`, search: '', hash: '' };
    const conv = dom.doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    conv.setAttribute('data-cascade-id', cid);
    conv.getBoundingClientRect = () => ({ left: 40, top: 40, right: 920, bottom: 720, width: 880, height: 680 });
    const msg = dom.doc.createElement('div');
    msg.setAttribute('data-testid', 'user-message');
    msg.setAttribute('data-step-index', '0');
    msg.textContent = 'Existing disk bookmark';
    msg.getBoundingClientRect = () => ({ left: 60, top: 80, right: 620, bottom: 130, width: 560, height: 50 });
    conv.appendChild(msg);
    dom.doc.body.appendChild(conv);
    return dom;
  };

  const domB = buildVisibleChatDom();
  const ctrlB = navMod.createCommandPaletteAndNavController({
    document: domB.doc,
    window: domB.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: delayedBackend,
    getCurrentSessionId: () => cid
  });
  ctrlB.start();
  ctrlB.enhanceMessageStars();
  assert.equal(Boolean(domB.doc.querySelector('.ag-star-guide-popover')), false, 'guide bubble must not flash before initial backend sync resolves');

  releaseInitialSync();
  await waitUntil(() => ctrlB.getBookmarks(cid).length === 1);
  assert.equal(Boolean(domB.doc.querySelector('.ag-star-guide-popover')), false, 'guide bubble must remain absent after disk bookmarks load');
  ctrlB.dispose();

  const emptyStateDir = path.join(root, 'guide-dismiss-state');
  const directBackend = async (payload) => bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir: emptyStateDir });

  const domNew1 = buildVisibleChatDom();
  const ctrlNew1 = navMod.createCommandPaletteAndNavController({
    document: domNew1.doc,
    window: domNew1.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: directBackend,
    getCurrentSessionId: () => cid
  });
  ctrlNew1.start();
  await ctrlNew1.syncBookmarksFromBackend();
  ctrlNew1.enhanceMessageStars();
  const guidePop = domNew1.doc.querySelector('.ag-star-guide-popover');
  assert.equal(Boolean(guidePop), true, 'brand-new user with 0 bookmarks should see star guide after initial sync settles');
  const closeGuideBtn = guidePop.querySelector('[data-ag-star-guide-dismiss="close"]');
  assert.equal(Boolean(closeGuideBtn), true);
  closeGuideBtn.click();
  await waitUntil(() => bookmarksMod.readSessionBookmarksStoreSync({ stateDir: emptyStateDir, cache: false }).store.guideSeen === true);
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir: emptyStateDir, cache: false }).store.guideSeen, true);
  assert.equal(Boolean(domNew1.doc.querySelector('.ag-star-guide-popover')), false);
  ctrlNew1.dispose();

  const domNew2 = buildVisibleChatDom();
  const ctrlNew2 = navMod.createCommandPaletteAndNavController({
    document: domNew2.doc,
    window: domNew2.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: directBackend,
    getCurrentSessionId: () => cid
  });
  ctrlNew2.start();
  await ctrlNew2.syncBookmarksFromBackend();
  ctrlNew2.enhanceMessageStars();
  assert.equal(Boolean(domNew2.doc.querySelector('.ag-star-guide-popover')), false, 'dismissed star guide must not re-appear on a new random port');
  ctrlNew2.dispose();
});

test('audit F-08: unmounted DOM transition during session switch does not bleed Session A message text into Session B', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-bm-transition-');
  const stateDir = path.join(root, 'state');
  const cidA = 'aaaaaaaa-2222-4333-8444-aaaaaaaaaaaa';
  const cidB = 'bbbbbbbb-2222-4333-8444-bbbbbbbbbbbb';

  let activeCid = cidA;
  const dom = createMiniDom();
  dom.win.location = { pathname: '/', search: '', hash: '' };
  const conv = dom.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  const staleMsgA = dom.doc.createElement('div');
  staleMsgA.setAttribute('data-testid', 'user-message');
  staleMsgA.setAttribute('data-step-index', '2');
  staleMsgA.textContent = 'Session A exclusive prompt still mounted in DOM';
  conv.appendChild(staleMsgA);
  dom.doc.body.appendChild(conv);

  const ctrl = navMod.createCommandPaletteAndNavController({
    document: dom.doc,
    window: dom.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    bookmarksBackend: async (payload) => bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir }),
    getCurrentSessionId: () => activeCid,
    getCurrentSessionMessages: () => [{
      cascadeId: activeCid,
      role: 'user',
      stepIndex: 2,
      turnIndex: 1,
      text: staleMsgA.textContent,
      _domEl: staleMsgA
    }]
  });
  ctrl.start();
  await ctrl.syncBookmarksFromBackend();
  ctrl.enhanceMessageStars();
  assert.equal(staleMsgA.getAttribute('data-ag-bound-cid'), cidA);

  activeCid = cidB;
  const attemptDuringTransition = ctrl.toggleBookmarkAt({});
  assert.equal(attemptDuringTransition.ok, false);
  assert.equal(ctrl.getBookmarks(cidB).length, 0, 'stale unmounted Session A DOM must not be written into Session B');

  staleMsgA.textContent = 'Session B freshly mounted prompt';
  ctrl.syncSessionScope(cidB);
  const attemptAfterMount = ctrl.toggleBookmarkAt({});
  assert.equal(attemptAfterMount.ok, true);
  assert.equal(ctrl.getBookmarks(cidB).length, 1);
  assert.equal(ctrl.getBookmarks(cidB)[0].preview, 'Session B freshly mounted prompt');
  ctrl.dispose();

  const mainSrc = fs.readFileSync(path.resolve(__dirname, '../src/renderer/main.js'), 'utf8');
  assert.ok(mainSrc.includes('isConvDomStaleUnmountedForTarget'));
  assert.ok(mainSrc.includes('stillShowingPreSwitchDom'));
});

test('audit F-04/F-10: drawer mutual exclusion, disabled _new button CSS, zh-TW Traditional Chinese copy & zero-rescan bookmark reclaim', async (t) => {
  const dom = createMiniDom();
  let currentCid = '11111111-3333-4444-8555-666666666666';
  dom.win.location = { pathname: `/c/${currentCid}`, search: '', hash: '' };

  const ctrl = navMod.createCommandPaletteAndNavController({
    document: dom.doc,
    window: dom.win,
    storage: createFakeStorage(),
    observeChatDom: false,
    getCurrentSessionId: () => currentCid,
    getCurrentSessionMessages: () => [{ role: 'assistant', stepIndex: 1, text: '```js\nconsole.log(1);\n```' }]
  });
  ctrl.start();

  ctrl.openArtifactsPanel();
  const artPanel = dom.doc.querySelector('[data-ag-artifacts-panel]');
  const bmPanel = dom.doc.querySelector('[data-ag-bookmarks-panel]');
  const navBmBtn = dom.doc.querySelector('[data-ag-nav-action="bookmarks"]');
  assert.equal(artPanel.hidden, false);

  ctrl.openBookmarksPanel();
  assert.equal(artPanel.hidden, true, 'opening bookmarks drawer must close artifacts drawer');
  assert.equal(bmPanel.hidden, false);
  assert.equal(navBmBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(navBmBtn.classList.contains('is-active'), true);

  ctrl.executeCommand('bookmarks.list');
  assert.equal(bmPanel.hidden, true, 'bookmarks.list command must toggle closed when already open');
  assert.equal(navBmBtn.getAttribute('aria-expanded'), 'false');

  currentCid = '_new';
  dom.win.location = { pathname: '/c/_new', search: '', hash: '' };
  ctrl.openBookmarksPanel();
  assert.ok(bmPanel.innerHTML.includes('disabled'));
  const navCss = navMod.buildCommandPaletteAndNavCss();
  assert.match(navCss, /\.ag-cp-bookmark-add:disabled\s*\{[^}]*cursor:\s*not-allowed/);
  assert.match(navCss, /\.ag-cp-bookmark-add:hover:not\(:disabled\)/);
  assert.match(navCss, /\.ag-cp-bookmark-add:active:not\(:disabled\)/);
  assert.match(navCss, /\.ag-cp-bookmark-jump\s*\{[^}]*text-align:\s*start/);
  assert.match(navCss, /\.ag-msg-star[\s\S]*?margin-inline-start:\s*6px/);
  ctrl.dispose();

  const root = await createIsolatedTempRoot(t, 'acv-bm-zhtw-');
  const appDataDir = path.join(root, 'app');
  const stateDir = path.join(root, 'st');
  const nowMs = Date.now();
  await writeAgedFile(path.join(appDataDir, 'brain', 'sess-tw-1', 'transcript.jsonl'), '{"msg":"tw"}\n', nowMs);
  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-tw-1', stepIndex: 0, preview: 'TW active', createdAt: nowMs - 2000 }
  }, { stateDir });
  bookmarksMod.dispatchSessionBookmarksAction({
    action: 'add',
    bookmark: { cascadeId: 'sess-tw-orphan', stepIndex: 1, preview: 'TW orphan', createdAt: nowMs - 1000 }
  }, { stateDir });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const uiDom = createMiniDom();
  const headerHost = uiDom.doc.createElement('header');
  headerHost.setAttribute('data-testid', 'conversation-header');
  uiDom.doc.body.appendChild(headerHost);

  let fetchCalls = 0;
  const storageCtrl = storageUi.createSessionStorageUiController({
    document: uiDom.doc,
    window: uiDom.win,
    lang: 'zh-TW',
    showTopbarPill: true,
    showSidebarBadges: false,
    getHeaderElement: () => headerHost,
    getActiveConversationId: () => 'sess-tw-1',
    fetchStorageStats: () => {
      fetchCalls += 1;
      return scanner.scanAllSessionsStorage({ nowMs });
    },
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.dispatchStorageCleanupAction({ action: 'restore', txId })
  });
  storageCtrl.start();
  await storageCtrl.refreshStatsFromProvider({ force: true });
  assert.equal(fetchCalls >= 1, true);

  storageCtrl.openTopbarPopover();
  const popBmRow = uiDom.doc.querySelector('[data-testid="ag-topbar-storage-bookmark-row"]');
  assert.equal(Boolean(popBmRow), true);
  assert.match(popBmRow.textContent, /持久化書籤/);

  storageCtrl.openCleanupCenter({ refreshOnOpen: false });
  const pluginBar = uiDom.doc.getElementById('ag-scc-plugin-storage-bar');
  const draftsBar = uiDom.doc.getElementById('ag-scc-plugin-drafts-bar');
  assert.equal(Boolean(pluginBar && draftsBar), true, 'Cleanup Center must render both drafts bar and bookmarks bar');
  assert.match(pluginBar.textContent, /外掛寫入與書籤管控/);
  assert.match(pluginBar.textContent, /清理孤兒書籤/);

  const beforeReclaimFetches = fetchCalls;
  const pruneBtn = uiDom.doc.getElementById('ag-scc-prune-orphan-bookmarks-btn');
  pruneBtn.click();
  await waitUntil(() => pruneBtn.disabled === true && Boolean(uiDom.doc.getElementById('ag-scc-undo-restore-btn')));
  assert.equal(fetchCalls, beforeReclaimFetches, 'reclaimBookmarks must apply pluginStorage in-place without full-disk rescan');

  const undoBtn = uiDom.doc.getElementById('ag-scc-undo-restore-btn');
  undoBtn.click();
  await waitUntil(() => pruneBtn.disabled === false);
  assert.equal(fetchCalls, beforeReclaimFetches, 'pure bookmark restore must apply pluginStorage in-place without full-disk rescan');
  storageCtrl.dispose();
});
