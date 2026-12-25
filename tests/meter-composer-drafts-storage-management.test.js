'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = fs.promises;
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const collector = require('../lib/meter-collector.js');
const storageStats = require('../lib/meter-session-storage-stats.js');
const storageUi = require('../src/renderer/session-storage-ui.js');
const AGComposerDrafts = require('../src/renderer/composer-drafts.js');
const { registerMeterIpcHandlers } = require('../lib/meter-main.js');
const { createLiveRequestHandler } = require('../lib/live-host.js');

async function createIsolatedTempRoot(t, prefix = 'acv-draft-storage-test-') {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    try { await fsp.rm(dir, { recursive: true, force: true }); } catch { }
  });
  return dir;
}

async function writeAgedFile(filePath, content, mtimeMs) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, content);
  const dt = new Date(mtimeMs);
  await fsp.utimes(filePath, dt, dt);
}

function enableDraftAttachmentsInHome(homeDir, policyPatch = {}) {
  const planPath = path.join(homeDir, 'custom_plan_v1.json');
  fs.mkdirSync(homeDir, { recursive: true });
  fs.writeFileSync(planPath, JSON.stringify({
    uiPreferences: {
      composerDraftPersistenceEnabled: true,
      composerDraftPolicy: {
        autoSaveSeconds: 15,
        maxAgeDays: 7,
        maxEntries: 40,
        maxMiB: 256,
        includeAttachments: true,
        ...policyPatch
      }
    }
  }, null, 2), 'utf8');
}

function createFakeStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); }
  };
}

function createMiniDom() {
  const listenersByWin = new Map();

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDocument;
      this.parentNode = null;
      this.parentElement = null;
      this.children = [];
      this.attributes = new Map();
      this.listeners = new Map();
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.type = '';
      this._textContent = '';
      this._innerHTML = '';
      this.isConnected = false;
      this.classList = {
        _set: new Set(),
        add: (...names) => {
          for (const n of names) if (n) this.classList._set.add(n);
          this.attributes.set('class', Array.from(this.classList._set).join(' '));
        },
        remove: (...names) => {
          for (const n of names) this.classList._set.delete(n);
          this.attributes.set('class', Array.from(this.classList._set).join(' '));
        },
        contains: (n) => this.classList._set.has(n)
      };
    }

    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }

    get className() { return this.attributes.get('class') || ''; }
    set className(v) {
      this.classList._set = new Set(String(v || '').split(/\s+/).filter(Boolean));
      this.attributes.set('class', String(v || ''));
    }

    get firstChild() { return this.children[0] || null; }
    get childNodes() { return this.children; }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      this.children = [];
      this._textContent = String(val ?? '');
    }

    get innerHTML() { return this._innerHTML; }
    set innerHTML(html) {
      this._innerHTML = String(html || '');
      this.children = [];
      this._textContent = '';
      if (/<span(?:\s+class="([^"]*)")?\s*><\/span>/i.test(this._innerHTML)) {
        const m = this._innerHTML.match(/<span(?:\s+class="([^"]*)")?\s*><\/span>/i);
        const sp = this.ownerDocument.createElement('span');
        if (m && m[1]) sp.className = m[1];
        this.appendChild(sp);
      }
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'class') this.className = val;
    }
    getAttribute(k) {
      const key = String(k);
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }
    removeAttribute(k) { this.attributes.delete(String(k)); }

    _setConnected(flag) {
      this.isConnected = flag;
      for (const ch of this.children) ch._setConnected(flag);
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      child.parentElement = this;
      this.children.push(child);
      child._setConnected(this.isConnected);
      return child;
    }

    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === 'object') this.appendChild(n);
      }
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
        child.parentElement = null;
        child._setConnected(false);
      }
      return child;
    }

    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }

    contains(node) {
      if (node === this) return true;
      for (const ch of this.children) {
        if (ch.contains(node)) return true;
      }
      return false;
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur._matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    matches(selector) {
      return this._matches(selector);
    }

    _matches(selector) {
      const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
      for (const part of parts) {
        if (part.includes(' ')) continue;
        let rest = part;
        let ok = true;
        const tagMatch = rest.match(/^([a-z0-9-]+)/i);
        if (tagMatch) {
          if (this.tagName !== tagMatch[1].toUpperCase()) { ok = false; }
          rest = rest.slice(tagMatch[0].length);
        }
        while (ok && rest.length > 0) {
          if (rest.startsWith('#')) {
            const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
            if (!m || this.id !== m[1]) { ok = false; break; }
            rest = rest.slice(m[0].length);
          } else if (rest.startsWith('.')) {
            const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
            if (!m || !this.classList.contains(m[1])) { ok = false; break; }
            rest = rest.slice(m[0].length);
          } else if (rest.startsWith('[')) {
            const m = rest.match(/^\[([^=\]]+)(?:="([^"]*)")?\]/);
            if (!m) { ok = false; break; }
            const actual = this.getAttribute(m[1]);
            if (m[2] !== undefined ? actual !== m[2] : actual === null) { ok = false; break; }
            rest = rest.slice(m[0].length);
          } else {
            ok = false;
            break;
          }
        }
        if (ok && rest.length === 0) return true;
      }
      return false;
    }

    querySelector(selector) {
      const all = this.querySelectorAll(selector);
      return all[0] || null;
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch._matches(selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const type = ev?.type || '';
      const fns = Array.from(this.listeners.get(type) || []);
      for (const fn of fns) fn(ev);
      return true;
    }
    click() {
      if (this.disabled) return;
      const ev = {
        type: 'click',
        target: this,
        currentTarget: this,
        defaultPrevented: false,
        stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; }
      };
      this.dispatchEvent(ev);
    }
    focus() { this.ownerDocument.activeElement = this; }
    getBoundingClientRect() {
      return { left: 100, top: 10, right: 320, bottom: 42, width: 220, height: 32 };
    }
  }

  const docListeners = new Map();
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) { return new MiniElement(tag, doc); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const fns = Array.from(docListeners.get(ev?.type || '') || []);
      for (const fn of fns) fn(ev);
      return true;
    }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.documentElement.isConnected = true;
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    location: { pathname: '/', search: '', hash: '' },
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    addEventListener(type, fn) {
      if (!listenersByWin.has(type)) listenersByWin.set(type, new Set());
      listenersByWin.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listenersByWin.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const fns = Array.from(listenersByWin.get(ev?.type || '') || []);
      for (const fn of fns) fn(ev);
      return true;
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    setTimeout,
    clearTimeout
  };

  return { doc, win };
}

async function waitUntil(predicate, timeoutMs = 2500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 15));
  }
  return Boolean(predicate());
}

test('backend draft storage inspection: counts index + .data/ bodies & attachments, maps active sessions, detects orphans, preserves 4-category totalBytes', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-inspect-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);

  const cidA = 'A1B2C3D4-1111-2222-3333-444455556666';
  const cidB = 'sess-active-b';
  const cidOrphan = 'sess-deleted-orphan';
  const newChatScope = 'draft:new:proj-alpha';

  await writeAgedFile(
    path.join(appDataDir, 'brain', cidA, '.system_generated', 'logs', 'transcript.jsonl'),
    '{"role":"user","text":"hello A"}\n'.repeat(15),
    nowMs
  );
  await writeAgedFile(
    path.join(appDataDir, 'brain', cidB, '.system_generated', 'logs', 'transcript.jsonl'),
    '{"role":"user","text":"hello B"}\n'.repeat(10),
    nowMs
  );

  // Save drafts for active A (text + 2 binary attachments), active B (text), orphan (text + attachment), and new chat scope
  const saveA = collector.handleComposerDraftsAction({
    action: 'save',
    scopeKey: cidA,
    text: '会话 A 的未发送草稿正文，包含设计方案与背景上下文',
    updatedAt: nowMs - 2000
  }, { agDir: appDataDir, nowMs });
  assert.equal(saveA.ok, true);

  const img1 = Buffer.alloc(12 * 1024, 0x41);
  const img2 = Buffer.alloc(24 * 1024, 0x42);
  const att1 = collector.handleComposerDraftFile({
    action: 'attach',
    scopeKey: cidA,
    name: 'mockup-1.png',
    data: img1,
    text: '会话 A 的未发送草稿正文，包含设计方案与背景上下文',
    updatedAt: nowMs - 1500
  }, { agDir: appDataDir });
  assert.equal(att1.ok, true);
  const att2 = collector.handleComposerDraftFile({
    action: 'attach',
    scopeKey: cidA,
    name: 'diagram-2.png',
    data: img2,
    text: '会话 A 的未发送草稿正文，包含设计方案与背景上下文',
    updatedAt: nowMs - 1200
  }, { agDir: appDataDir });
  assert.equal(att2.ok, true);

  const saveB = collector.handleComposerDraftsAction({
    action: 'save',
    scopeKey: cidB,
    text: '会话 B 的草稿内容',
    updatedAt: nowMs - 1000
  }, { agDir: appDataDir, nowMs });
  assert.equal(saveB.ok, true);

  const saveOrphan = collector.handleComposerDraftsAction({
    action: 'save',
    scopeKey: cidOrphan,
    text: '已删除会话的孤儿草稿',
    updatedAt: nowMs - 5000
  }, { agDir: appDataDir, nowMs });
  assert.equal(saveOrphan.ok, true);
  const orphanAtt = collector.handleComposerDraftFile({
    action: 'attach',
    scopeKey: cidOrphan,
    name: 'stale-shot.png',
    data: Buffer.alloc(8 * 1024, 0x55),
    text: '已删除会话的孤儿草稿',
    updatedAt: nowMs - 4500
  }, { agDir: appDataDir });
  assert.equal(orphanAtt.ok, true);

  const saveNewChat = collector.handleComposerDraftsAction({
    action: 'save',
    scopeKey: newChatScope,
    text: '新建空白对话里尚未发出的草稿',
    updatedAt: nowMs - 800
  }, { agDir: appDataDir, nowMs });
  assert.equal(saveNewChat.ok, true);

  // Drop an unreferenced stale file in .data/ to verify fragment accounting
  const dataDir = path.join(appDataDir, 'composer_drafts_v1.json.data');
  await writeAgedFile(path.join(dataDir, 'stale-orphan-folder', 'draft-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json'), 'x'.repeat(2048), nowMs - 9000);

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const scanRes = await scanner.scanAllSessionsStorage({ nowMs });
  assert.equal(scanRes.ok, true);

  // Verify 4-category totalBytes identity is strictly preserved
  for (const sess of scanRes.sessions) {
    assert.equal(
      sess.totalBytes,
      sess.transcriptBytes + sess.mediaBytes + sess.tempSystemBytes + sess.artifactOtherBytes,
      `4-category totalBytes must remain unaffected for ${sess.conversationId}`
    );
  }

  const dr = scanRes.pluginStorage.drafts;
  assert.ok(dr);
  assert.equal(dr.exists, true);
  assert.equal(dr.unavailable, false);
  assert.equal(dr.isCustom, false);
  assert.equal(dr.totalCount, 4);
  assert.equal(dr.bytes, dr.indexBytes + dr.dataDirBytes);
  assert.ok(dr.dataDirBytes >= (12 + 24 + 8) * 1024 + 2048, 'dataDirBytes must include real .data/ attachments and fragments');
  assert.equal(dr.attachmentCount, 3);
  assert.equal(dr.attachmentBytes, (12 + 24 + 8) * 1024);

  // Active session mapping (including uppercase UUID normalization)
  const sessA = scanRes.sessionById[cidA];
  assert.equal(sessA.draftCount, 1);
  assert.equal(sessA.draftAttachmentCount, 2);
  assert.equal(sessA.draftAttachmentBytes, (12 + 24) * 1024);
  assert.ok(sessA.draftBytes > sessA.draftAttachmentBytes);
  assert.deepEqual(sessA.draftScopeKeys, [cidA.toLowerCase()]);

  const sessB = scanRes.sessionById[cidB];
  assert.equal(sessB.draftCount, 1);
  assert.equal(sessB.draftAttachmentCount, 0);
  assert.ok(sessB.draftBytes > 0);

  // Orphan vs new-chat separation
  assert.equal(dr.orphanCount, 1);
  assert.deepEqual(dr.orphanScopeKeys, [cidOrphan]);
  assert.equal(dr.orphanAttachmentCount, 1);
  assert.ok(dr.orphanBytes >= 8 * 1024);
  assert.equal(dr.newChatCount, 1);
  assert.deepEqual(dr.newChatScopeKeys, [newChatScope]);
  assert.ok(dr.unreferencedBytes >= 2048);
  assert.equal(dr.reclaimableBytes, dr.orphanBytes + dr.unreferencedBytes);
  assert.equal(scanRes.pluginStorage.reclaimableBytes, dr.reclaimableBytes);

  // Single-session scan also attaches draft metadata
  const singleRes = await scanner.scanSessionStorage(cidA, { nowMs });
  assert.equal(singleRes.ok, true);
  assert.equal(singleRes.session.draftCount, 1);
  assert.equal(singleRes.session.draftAttachmentCount, 2);
  assert.equal(singleRes.session.draftAttachmentBytes, (12 + 24) * 1024);
});

test('reclaimComposerDrafts: confirmation guard, current-session early release, orphan prune, SHA-256 vault restore without overwriting newer drafts & large-attachment vault skip', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-reclaim-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);

  const cidA = 'sess-cur-a';
  const cidB = 'sess-keep-b';
  const cidOrphan = 'sess-gone-orphan';
  const newScope = 'draft:new:workspace-1';

  await writeAgedFile(path.join(appDataDir, 'brain', cidA, 'transcript.jsonl'), '{"msg":"a"}\n', nowMs);
  await writeAgedFile(path.join(appDataDir, 'brain', cidB, 'transcript.jsonl'), '{"msg":"b"}\n', nowMs);

  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '当前会话待释放的草稿内容', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });
  const attBytesA = Buffer.alloc(16 * 1024, 0x33);
  collector.handleComposerDraftFile({ action: 'attach', scopeKey: cidA, name: 'report.png', data: attBytesA, text: '当前会话待释放的草稿内容', updatedAt: nowMs - 1500 }, { agDir: appDataDir });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidB, text: '其他会话 B 的草稿', updatedAt: nowMs - 1800 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidOrphan, text: '失效孤儿会话草稿', updatedAt: nowMs - 3000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: newScope, text: '新建对话的草稿', updatedAt: nowMs - 1200 }, { agDir: appDataDir, nowMs });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });

  // 1. Confirmation gate
  const blocked = await scanner.dispatchStorageCleanupAction({
    action: 'reclaimComposerDrafts',
    mode: 'sessions',
    conversationIds: [cidA]
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.errorCode, 'CONFIRMATION_REQUIRED');

  // 2. Targeted early release of current session A (with vault backup enabled)
  const reclaimA = await scanner.dispatchStorageCleanupAction({
    action: 'reclaimComposerDrafts',
    mode: 'sessions',
    conversationIds: [cidA],
    confirmed: true
  });
  assert.equal(reclaimA.ok, true);
  assert.equal(reclaimA.draftsChanged, true);
  assert.equal(reclaimA.removedCount, 1);
  assert.equal(reclaimA.removedAttachmentCount, 1);
  assert.deepEqual(reclaimA.removedScopeKeys, [cidA]);
  assert.ok(reclaimA.reclaimedBytes >= 16 * 1024, 'must genuinely free attachment disk space immediately');
  assert.equal(reclaimA.vaultBackedUp, true);
  assert.ok(storageStats.isValidTxId(reclaimA.txId));

  // Verify A is deleted from disk and .data/ while B, orphan, and newScope remain intact
  const afterA = collector.loadComposerDraftsStore(appDataDir, nowMs);
  assert.equal(afterA.entries[cidA], undefined);
  assert.equal(afterA.entries[cidB]?.text, '其他会话 B 的草稿');
  assert.equal(afterA.entries[cidOrphan]?.text, '失效孤儿会话草稿');
  assert.equal(afterA.entries[newScope]?.text, '新建对话的草稿');
  assert.equal(fs.existsSync(path.join(appDataDir, 'composer_drafts_v1.json.data', cidA)), false, 'deleted scope folder should be swept from disk');

  // Verify listReclaimTransactions surfaces draft backup metadata
  const txs = await scanner.listReclaimTransactions();
  assert.ok(txs.some((x) => x.txId === reclaimA.txId && x.hasDraftBackup === true && x.draftMode === 'sessions'));

  // 3. Edit session B AFTER reclaim A, then undo/restore reclaim A -> must restore A + its attachment WITHOUT overwriting B's newer text!
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidB, text: '会话 B 刚刚新编辑的内容', updatedAt: nowMs - 100 }, { agDir: appDataDir, nowMs });

  const restoreA = await scanner.restoreReclaimedStorage(reclaimA.txId);
  assert.equal(restoreA.ok, true);
  assert.equal(restoreA.draftsChanged, true);
  assert.equal(restoreA.restoredDraftCount, 1);
  assert.equal(restoreA.restoredDraftAttachmentCount, 1);
  assert.deepEqual(restoreA.restoredDraftScopeKeys, [cidA]);

  const afterRestoreA = collector.loadComposerDraftsStore(appDataDir, nowMs);
  assert.equal(afterRestoreA.entries[cidA]?.text, '当前会话待释放的草稿内容');
  assert.equal(afterRestoreA.entries[cidA]?.files?.length, 1);
  const restoredAttId = afterRestoreA.entries[cidA].files[0].id;
  const readBackAtt = collector.handleComposerDraftFile({ action: 'readAttachment', scopeKey: cidA, id: restoredAttId }, { agDir: appDataDir });
  assert.equal(readBackAtt.ok, true);
  assert.ok(Buffer.from(readBackAtt.data).equals(attBytesA), 'restored binary attachment must match byte-for-byte');
  assert.equal(afterRestoreA.entries[cidB]?.text, '会话 B 刚刚新编辑的内容', 'restore must never overwrite newer drafts in other sessions');

  // Double restore blocked
  const restoreAgain = await scanner.restoreReclaimedStorage(reclaimA.txId);
  assert.equal(restoreAgain.ok, false);
  assert.equal(restoreAgain.errorCode, 'TX_ALREADY_RESTORED');

  // 4. Prune orphans only -> deletes orphan, keeps active A, B, and newScope
  const pruneOrphans = await scanner.dispatchStorageCleanupAction({
    action: 'reclaimComposerDrafts',
    mode: 'orphans',
    confirmed: true
  });
  assert.equal(pruneOrphans.ok, true);
  assert.equal(pruneOrphans.removedCount, 1);
  assert.deepEqual(pruneOrphans.removedScopeKeys, [cidOrphan]);
  const afterOrphan = collector.loadComposerDraftsStore(appDataDir, nowMs);
  assert.equal(afterOrphan.entries[cidOrphan], undefined);
  assert.ok(afterOrphan.entries[cidA]);
  assert.ok(afterOrphan.entries[cidB]);
  assert.ok(afterOrphan.entries[newScope], 'new-chat draft must not be treated as orphan');

  // 5. Large attachment exceeding vaultBackupMaxBytes -> skips vault and frees disk space directly without copying into vault
  const directReclaimA = await scanner.dispatchStorageCleanupAction({
    action: 'reclaimComposerDrafts',
    mode: 'sessions',
    conversationIds: [cidA],
    vaultBackupMaxBytes: 4096,
    confirmed: true
  });
  assert.equal(directReclaimA.ok, true);
  assert.equal(directReclaimA.removedCount, 1);
  assert.equal(directReclaimA.vaultBackedUp, false);
  assert.equal(directReclaimA.txId, null);
  assert.equal(directReclaimA.vaultSkippedReason, 'EXCEEDS_VAULT_LIMIT');
  assert.ok(directReclaimA.reclaimedBytes >= 16 * 1024);

  // 6. Clear all remaining drafts (B + newScope)
  const clearAll = await scanner.dispatchStorageCleanupAction({
    action: 'reclaimComposerDrafts',
    mode: 'all',
    confirmed: true
  });
  assert.equal(clearAll.ok, true);
  assert.equal(clearAll.removedCount, 2);
  assert.equal(clearAll.remainingCount, 0);
  assert.equal(clearAll.pluginStorage.drafts.totalCount, 0);
});

test('custom composer drafts folder: accurately inspects and reclaims without breaking storeId, and handles missing custom folder gracefully', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-custom-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const customParent = path.join(root, 'custom_drive');
  await fsp.mkdir(customParent, { recursive: true });
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);
  const cid = 'sess-custom-1';
  await writeAgedFile(path.join(appDataDir, 'brain', cid, 'transcript.jsonl'), '{"msg":"custom"}\n', nowMs);

  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cid, text: '自定义目录里的草稿', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftFile({ action: 'attach', scopeKey: cid, name: 'photo.png', data: Buffer.alloc(10 * 1024, 0x77), text: '自定义目录里的草稿', updatedAt: nowMs - 1000 }, { agDir: appDataDir });

  const moved = collector.moveComposerDrafts(customParent, { agDir: appDataDir });
  assert.equal(moved.ok, true);
  assert.equal(moved.custom, true);

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const scanRes = await scanner.scanAllSessionsStorage({ nowMs });
  assert.equal(scanRes.pluginStorage.drafts.isCustom, true);
  assert.equal(scanRes.pluginStorage.drafts.unavailable, false);
  assert.equal(scanRes.pluginStorage.drafts.totalCount, 1);
  assert.equal(scanRes.pluginStorage.drafts.attachmentCount, 1);
  assert.ok(scanRes.pluginStorage.drafts.dataDirBytes >= 10 * 1024);
  assert.equal(scanRes.sessionById[cid].draftCount, 1);
  assert.equal(scanRes.sessionById[cid].draftAttachmentCount, 1);

  // Reclaim session draft in custom folder -> frees attachment AND preserves storeId pointer validity
  const reclaimed = await scanner.reclaimComposerDrafts({ mode: 'sessions', conversationIds: [cid], confirmed: true });
  assert.equal(reclaimed.ok, true);
  assert.equal(reclaimed.removedCount, 1);
  assert.ok(reclaimed.reclaimedBytes >= 10 * 1024);
  assert.equal(reclaimed.pluginStorage.drafts.isCustom, true);
  assert.equal(reclaimed.pluginStorage.drafts.unavailable, false, 'storeId in custom folder index must stay intact');

  // Undo restores back into custom folder
  const restored = await scanner.restoreReclaimedStorage(reclaimed.txId);
  assert.equal(restored.ok, true);
  assert.equal(restored.restoredDraftCount, 1);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cid]?.text, '自定义目录里的草稿');

  // Remove custom folder to simulate unplugged drive -> scan must not throw and reports unavailable
  await fsp.rm(customParent, { recursive: true, force: true });
  const missingScan = await scanner.scanAllSessionsStorage({ nowMs });
  assert.equal(missingScan.ok, true);
  assert.equal(missingScan.pluginStorage.drafts.unavailable, true);
  assert.equal(missingScan.pluginStorage.drafts.missingDir, true);

  // Clear all safely resets pointer back to default folder
  const resetRes = await scanner.reclaimComposerDrafts({ mode: 'all', confirmed: true });
  assert.equal(resetRes.ok, true);
  assert.equal(resetRes.resetToDefault, true);
  assert.equal(resetRes.pluginStorage.drafts.isCustom, false);
  assert.equal(resetRes.pluginStorage.drafts.unavailable, false);
});

test('UI integration: topbar popover quick-clear, Cleanup Center drafts bar, per-row clear, 2-step clear all, undo & live composer-drafts controller sync', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-ui-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);

  const cidActive = 'sess-ui-draft-1';
  const cidOther = 'sess-ui-draft-2';
  const cidOrphan = 'sess-ui-draft-orphan';
  await writeAgedFile(path.join(appDataDir, 'brain', cidActive, 'transcript.jsonl'), '{"msg":"1"}\n'.repeat(8), nowMs);
  await writeAgedFile(path.join(appDataDir, 'brain', cidOther, 'transcript.jsonl'), '{"msg":"2"}\n'.repeat(8), nowMs);

  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidActive, text: '当前会话草稿正文', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftFile({ action: 'attach', scopeKey: cidActive, name: 'spec.png', data: Buffer.alloc(6 * 1024, 0x61), text: '当前会话草稿正文', updatedAt: nowMs - 1500 }, { agDir: appDataDir });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidOther, text: '另一个会话的草稿', updatedAt: nowMs - 1800 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidOrphan, text: '孤儿草稿', updatedAt: nowMs - 4000 }, { agDir: appDataDir, nowMs });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const { doc, win } = createMiniDom();

  const headerHost = doc.createElement('header');
  headerHost.setAttribute('data-testid', 'conversation-header');
  doc.body.appendChild(headerHost);

  // Prepare fake composer-drafts local cache & controller on same window to verify live event sync
  const fakeStorage = createFakeStorage();
  fakeStorage.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
    [cidActive]: { text: '当前会话草稿正文', updatedAt: nowMs - 1500 },
    [cidOther]: { text: '另一个会话的草稿', updatedAt: nowMs - 1800 }
  }));

  let remoteDeleteCalls = 0;
  const draftCtrl = AGComposerDrafts.createComposerDraftsController({
    document: doc,
    window: win,
    storage: fakeStorage,
    enabled: true,
    enableScopePoll: false,
    getScopeKey: () => cidActive,
    getDraftRemote: async (scopeKey) => collector.handleComposerDraftsAction({ action: 'get', scopeKey }, { agDir: appDataDir, nowMs }),
    saveDraftRemote: async (scopeKey, text, updatedAt) => collector.handleComposerDraftsAction({ action: 'save', scopeKey, text, updatedAt }, { agDir: appDataDir, nowMs }),
    deleteDraftRemote: async (scopeKey) => {
      remoteDeleteCalls += 1;
      return collector.handleComposerDraftsAction({ action: 'delete', scopeKey }, { agDir: appDataDir, nowMs });
    },
    clearDraftsRemote: async () => collector.handleComposerDraftsAction({ action: 'clear' }, { agDir: appDataDir, nowMs })
  });
  draftCtrl.start();

  const toasts = [];
  const draftEvents = [];
  win.addEventListener('ag:composer-drafts-changed', (ev) => draftEvents.push(ev.detail));

  const storageCtrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    showTopbarPill: true,
    showSidebarBadges: false,
    getHeaderElement: () => headerHost,
    getActiveConversationId: () => cidActive,
    getActiveDraftScopeKey: () => draftCtrl.getStatus().activeScopeKey,
    onToast: (msg, tone) => toasts.push({ msg, tone }),
    fetchStorageStats: () => scanner.scanAllSessionsStorage({ nowMs }),
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.dispatchStorageCleanupAction({ action: 'restore', txId })
  });
  storageCtrl.start();
  await storageCtrl.refreshStatsFromProvider({ force: true });

  // 1. Topbar popover shows current session draft row + inline quick clear button
  storageCtrl.openTopbarPopover();
  const popDraftRow = doc.querySelector('[data-testid="ag-topbar-storage-draft-row"]');
  assert.ok(popDraftRow, 'topbar popover must render current session composer draft row');
  assert.match(popDraftRow.textContent, /1 附件/);

  const popClearBtn = doc.querySelector('[data-testid="ag-topbar-clear-current-draft-btn"]');
  assert.ok(popClearBtn);
  assert.equal(popClearBtn.disabled, false);
  popClearBtn.click();

  await waitUntil(() => !doc.querySelector('[data-testid="ag-topbar-storage-draft-row"]'));
  assert.equal(Boolean(doc.querySelector('[data-testid="ag-topbar-storage-draft-row"]')), false, 'draft row must disappear after quick clear');
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].tone, 'ok');
  assert.equal(draftEvents.length, 1);
  assert.deepEqual(draftEvents[0].scopeKeys, [cidActive]);
  assert.equal(remoteDeleteCalls, 0, 'composer-drafts listener must clear local cache without duplicate remote delete RPC');
  const cacheAfterTopbarClear = JSON.parse(fakeStorage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}');
  assert.equal(cacheAfterTopbarClear[cidActive], undefined, 'localStorage cache for current session must be purged live');
  assert.ok(cacheAfterTopbarClear[cidOther], 'other session cache must remain untouched');

  // Re-add draft to active session so we can also test Cleanup Center buttons & undo
  const postTopbarClearNow = Math.max(nowMs + 1, Date.now() + 1);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidActive, text: '再次写入的当前会话草稿', updatedAt: postTopbarClearNow }, { agDir: appDataDir, nowMs: postTopbarClearNow });
  await storageCtrl.refreshStatsFromProvider({ force: true });

  // 2. Open Cleanup Center and verify drafts bar + per-row draft pill & button
  storageCtrl.openCleanupCenter({ refreshOnOpen: false });
  const draftsBar = doc.getElementById('ag-scc-plugin-drafts-bar');
  assert.ok(draftsBar, 'Cleanup Center must render #ag-scc-plugin-drafts-bar');
  const draftsSummary = doc.getElementById('ag-scc-plugin-drafts-summary');
  assert.match(draftsSummary.textContent, /3 条/);
  assert.match(draftsSummary.textContent, /失效孤儿 1 条/);

  const clearCurBtn = doc.getElementById('ag-scc-clear-current-draft-btn');
  const pruneOrphanBtn = doc.getElementById('ag-scc-prune-orphan-drafts-btn');
  const clearAllBtn = doc.getElementById('ag-scc-clear-all-drafts-btn');
  assert.equal(clearCurBtn.disabled, false);
  assert.equal(pruneOrphanBtn.disabled, false);
  assert.equal(clearAllBtn.disabled, false);

  // Per-row clear draft button for cidOther
  const rowDraftBtn = doc.querySelector(`[data-ag-clear-session-draft-id="${cidOther}"]`);
  assert.ok(rowDraftBtn, 'session row with draft should render inline Clear Draft button');
  rowDraftBtn.click();
  await waitUntil(() => !doc.querySelector(`[data-ag-clear-session-draft-id="${cidOther}"]`) && Boolean(doc.getElementById('ag-scc-undo-restore-btn')));
  const cacheAfterRowClear = JSON.parse(fakeStorage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}');
  assert.equal(cacheAfterRowClear[cidOther], undefined);

  // Click Undo to restore cidOther draft
  const undoBtn = doc.getElementById('ag-scc-undo-restore-btn');
  assert.ok(undoBtn);
  undoBtn.click();
  await waitUntil(() => Boolean(doc.querySelector(`[data-ag-clear-session-draft-id="${cidOther}"]`)));
  assert.ok(draftEvents.some((e) => e.restored === true && Array.isArray(e.scopeKeys) && e.scopeKeys.includes(cidOther)));

  // Click Clear Current Draft button in Cleanup Center
  clearCurBtn.click();
  await waitUntil(() => clearCurBtn.disabled === true && pruneOrphanBtn.disabled === false && Boolean(doc.getElementById('ag-scc-undo-restore-btn')));
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidActive], undefined);

  // Click Prune Orphan Drafts button
  pruneOrphanBtn.click();
  await waitUntil(() => pruneOrphanBtn.disabled === true && clearAllBtn.disabled === false);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidOrphan], undefined);

  // 2-step Clear All Drafts confirmation guard
  clearAllBtn.click();
  assert.equal(clearAllBtn.getAttribute('data-armed'), 'true');
  assert.ok(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidOther], '1st click must only arm confirmation');
  clearAllBtn.click();
  await waitUntil(() => Object.keys(collector.loadComposerDraftsStore(appDataDir, nowMs).entries).length === 0 && clearAllBtn.disabled === true && Boolean(doc.getElementById('ag-scc-undo-restore-btn')) && doc.getElementById('ag-scc-undo-restore-btn').disabled === false);
  assert.equal(Object.keys(collector.loadComposerDraftsStore(appDataDir, nowMs).entries).length, 0);

  // Also verify new-chat blank scope early cleanup via getActiveDraftScopeKey
  const blankScope = 'draft:new:proj-blank';
  const postClearAllNow = Math.max(nowMs + 1, Date.now() + 1);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: blankScope, text: '新建空白对话的草稿', updatedAt: postClearAllNow }, { agDir: appDataDir, nowMs: postClearAllNow });
  const blankCtrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    showTopbarPill: false,
    showSidebarBadges: false,
    getActiveConversationId: () => '',
    getActiveDraftScopeKey: () => blankScope,
    fetchStorageStats: () => scanner.scanAllSessionsStorage({ nowMs }),
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.dispatchStorageCleanupAction({ action: 'restore', txId })
  });
  blankCtrl.start();
  await blankCtrl.refreshStatsFromProvider({ force: true });
  const blankClearRes = await blankCtrl.clearCurrentSessionDraft();
  assert.equal(blankClearRes.ok, true);
  assert.equal(blankClearRes.removedCount, 1);
  assert.deepEqual(blankClearRes.removedScopeKeys, [blankScope]);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[blankScope], undefined);
  blankCtrl.dispose();

  storageCtrl.dispose();
  draftCtrl.dispose();
});

test('IPC and Live HTTP /session-storage-reclaim dispatch reclaimComposerDrafts and restore end-to-end', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-ipc-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();
  const cid = 'sess-ipc-1';
  await writeAgedFile(path.join(appDataDir, 'brain', cid, 'transcript.jsonl'), '{"msg":"ipc"}\n', nowMs);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cid, text: 'IPC 草稿', updatedAt: nowMs - 1000 }, { agDir: appDataDir, nowMs });

  const prevAgDir = process.env.AG_DIR;
  process.env.AG_DIR = appDataDir;
  t.after(() => {
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
  });

  // IPC route check
  const ipcHandlers = new Map();
  registerMeterIpcHandlers({ handle: (ch, fn) => ipcHandlers.set(ch, fn) });
  const reclaimIpc = ipcHandlers.get('context-meter:session-storage-reclaim');
  assert.equal(typeof reclaimIpc, 'function');
  const fakeEvent = { senderFrame: { url: 'http://127.0.0.1:41234/' }, sender: { getURL: () => 'http://127.0.0.1:41234/' } };
  const ipcOut = await reclaimIpc(fakeEvent, {
    action: 'reclaimComposerDrafts',
    mode: 'sessions',
    conversationIds: [cid],
    appDataDir,
    stateDir,
    confirmed: true
  });
  assert.equal(ipcOut.ok, true);
  assert.equal(ipcOut.removedCount, 1);
  assert.equal(ipcOut.draftsChanged, true);
  assert.ok(ipcOut.txId);

  // Live HTTP route restores that transaction
  const secret = 'test-draft-storage-secret';
  const allowedOrigin = 'http://127.0.0.1:3';
  const srv = http.createServer(createLiveRequestHandler({
    secret,
    api: { origin: allowedOrigin, origins: [allowedOrigin] },
    backendSource: 'live-http'
  }));
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => srv.close());
  const { port } = srv.address();

  const restoreRes = await new Promise((resolve, reject) => {
    const body = JSON.stringify({ action: 'restore', txId: ipcOut.txId, appDataDir, stateDir });
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/session-storage-reclaim',
      method: 'POST',
      headers: {
        Origin: allowedOrigin,
        'X-AG-Context-Token': secret,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });

  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.draftsChanged, true);
  assert.equal(restoreRes.restoredDraftCount, 1);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cid]?.text, 'IPC 草稿');
});

test('anti-bleed: switching A -> B (empty B, stale Popover, stale Cleanup Center, split-pane locked on A, blank _new) NEVER deletes session A', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-antibleed-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);

  const cidA = '11111111-2222-4333-8444-aaaaaaaaaaaa';
  const cidB = '55555555-6666-4777-8888-bbbbbbbbbbbb';
  const cidC = '99999999-aaaa-4bbb-8ccc-cccccccccccc';

  await writeAgedFile(path.join(appDataDir, 'brain', cidA, 'transcript.jsonl'), '{"msg":"A"}\n'.repeat(10), nowMs);
  await writeAgedFile(path.join(appDataDir, 'brain', cidB, 'transcript.jsonl'), '{"msg":"B"}\n'.repeat(10), nowMs);
  await writeAgedFile(path.join(appDataDir, 'brain', cidC, 'transcript.jsonl'), '{"msg":"C"}\n'.repeat(10), nowMs);

  // Session A has draft + attachment; Session B has NO draft; Session C has its own draft
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '会话 A 的重要未发送草稿', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftFile({ action: 'attach', scopeKey: cidA, name: 'important-a.png', data: Buffer.alloc(4096, 0x11), text: '会话 A 的重要未发送草稿', updatedAt: nowMs - 1500 }, { agDir: appDataDir });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidC, text: '会话 C 的独立草稿', updatedAt: nowMs - 1200 }, { agDir: appDataDir, nowMs });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const { doc, win } = createMiniDom();
  const headerHost = doc.createElement('header');
  headerHost.setAttribute('data-testid', 'conversation-header');
  doc.body.appendChild(headerHost);

  const toasts = [];
  // Simulate a lagged/locked callback that stubbornly still reports session A even after route switched!
  let staleCallbackSession = cidA;
  let staleDraftScope = cidA;
  win.location.pathname = `/c/${cidB}`;

  const ctrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    showTopbarPill: true,
    showSidebarBadges: false,
    getHeaderElement: () => headerHost,
    getActiveConversationId: () => staleCallbackSession,
    getActiveDraftScopeKey: () => staleDraftScope,
    onToast: (msg, tone) => toasts.push({ msg, tone }),
    fetchStorageStats: () => scanner.scanAllSessionsStorage({ nowMs }),
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.dispatchStorageCleanupAction({ action: 'restore', txId })
  });
  ctrl.start();
  await ctrl.refreshStatsFromProvider({ force: true });

  // Case 1: Now on B (no draft), stale getActiveDraftScopeKey still returns A -> must NOT fall through to delete A!
  ctrl.openCleanupCenter({ refreshOnOpen: false });
  const clearCurBtn = doc.getElementById('ag-scc-clear-current-draft-btn');
  assert.equal(clearCurBtn.disabled, true, 'when current session B has no draft, must not fall through to stale scope A');
  const directClearB = await ctrl.clearCurrentSessionDraft();
  assert.equal(directClearB.removedCount, 0);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '会话 A 的重要未发送草稿', 'Session A must stay intact');

  // Case 2: Switch to A, open Topbar Popover (renders A's Clear Draft btn), then switch route to C before clicking stale button
  ctrl.closeCleanupCenter({ restoreFocus: false });
  win.location.pathname = `/c/${cidA}`;
  ctrl.syncTopbarPill();
  ctrl.openTopbarPopover();
  const stalePopBtn = doc.querySelector('[data-testid="ag-topbar-clear-current-draft-btn"]');
  assert.ok(stalePopBtn);
  assert.equal(stalePopBtn.getAttribute('data-ag-expected-session-id'), cidA);

  // Route abruptly switches A -> C BEFORE user clicks the already-rendered A button!
  win.location.pathname = `/c/${cidC}`;
  stalePopBtn.click();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '会话 A 的重要未发送草稿', 'Stale Popover click after A->C switch MUST NOT delete A');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidC]?.text, '会话 C 的独立草稿', 'Stale Popover click MUST NOT blindly delete C either');
  assert.ok(toasts.some((item) => item.tone === 'warn'), 'Must warn user that active session switched');

  // Case 3: Open Cleanup Center on A, then switch route to C before clicking Clear Current Draft button
  win.location.pathname = `/c/${cidA}`;
  ctrl.syncTopbarPill();
  ctrl.openCleanupCenter({ refreshOnOpen: false });
  const curBtnInModal = doc.getElementById('ag-scc-clear-current-draft-btn');
  assert.equal(curBtnInModal.disabled, false);
  assert.equal(curBtnInModal.getAttribute('data-ag-target-scope-sig'), cidA.toLowerCase());

  // Switch route to C while modal still displayed A's button
  win.location.pathname = `/c/${cidC}`;
  curBtnInModal.click();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '会话 A 的重要未发送草稿', 'Modal switch guard MUST abort deleting A');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidC]?.text, '会话 C 的独立草稿', 'First click after switch must only refresh to C, not delete blindly');
  // Now the button has refreshed to C; clicking again deletes ONLY C while preserving A!
  assert.equal(curBtnInModal.getAttribute('data-ag-target-scope-sig'), cidC.toLowerCase());
  curBtnInModal.click();
  await waitUntil(() => !collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidC]);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidC], undefined);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '会话 A 的重要未发送草稿', 'Session A must STILL be untouched');

  // Case 4: Split-pane A+C with focused=C while locked/stale callback still reports A
  const postModalClearNow = Math.max(nowMs + 1, Date.now() + 1);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidC, text: '分屏 C 草稿', updatedAt: postModalClearNow }, { agDir: appDataDir, nowMs: postModalClearNow });
  await ctrl.refreshStatsFromProvider({ force: true });
  win.location.pathname = `/c/${cidA}+${cidC}`;
  win.location.search = `?focused=${cidC}`;
  staleCallbackSession = cidA; // locked monitor panel still stuck on A
  staleDraftScope = cidA;
  const splitRes = await ctrl.clearCurrentSessionDraft();
  assert.equal(splitRes.ok, true);
  assert.deepEqual(splitRes.removedScopeKeys, [cidC], 'Split-pane cleanup must strictly target focused pane C');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '会话 A 的重要未发送草稿', 'Unfocused/locked pane A must remain intact');

  // Case 5: Switch to blank new-chat /c/_new while staleDraftScope still returns session A UUID -> MUST reject deleting A!
  win.location.pathname = '/c/_new';
  win.location.search = '';
  staleCallbackSession = '';
  staleDraftScope = cidA;
  const blankRes = await ctrl.clearCurrentSessionDraft();
  assert.equal(blankRes.removedCount, 0);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '会话 A 的重要未发送草稿', 'Blank new-chat route must NEVER delete a non-draft:new: session UUID');

  ctrl.dispose();
});

test('backend guardrails: scope/conversation mismatch blocked, fail-closed orphans, protectedScopeKeys, Backup-First fingerprint conflict, restore hardening & active upload exclusion', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-guardrails-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);

  const cidA = 'sess-guard-a';
  const cidB = 'sess-guard-b';
  const cidOrphan = 'sess-guard-orphan';
  await writeAgedFile(path.join(appDataDir, 'brain', cidA, 'transcript.jsonl'), '{"msg":"a"}\n', nowMs);
  await writeAgedFile(path.join(appDataDir, 'brain', cidB, 'transcript.jsonl'), '{"msg":"b"}\n', nowMs);

  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '草稿 A', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidB, text: '草稿 B', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidOrphan, text: '未落盘的活跃会话草稿', updatedAt: nowMs - 1500 }, { agDir: appDataDir, nowMs });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });

  // 1. Cross-session scopeKeys vs conversationIds mismatch MUST be rejected (never union-deleted!)
  const mismatch = await scanner.reclaimComposerDrafts({
    mode: 'sessions',
    conversationIds: [cidB],
    scopeKeys: [cidA],
    confirmed: true
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.errorCode, 'SCOPE_CONVERSATION_MISMATCH');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '草稿 A');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidB]?.text, '草稿 B');

  // 2. Invalid mode rejected
  const badMode = await scanner.reclaimComposerDrafts({ mode: 'nuke_everything', confirmed: true });
  assert.equal(badMode.ok, false);
  assert.equal(badMode.errorCode, 'INVALID_RECLAIM_MODE');

  // 3. Direct collector delete with mode='orphans' without activeSessionIds fails closed
  const noActiveSet = collector.deleteComposerDraftScopesLocked({
    overridePathOrDir: appDataDir,
    mode: 'orphans'
  });
  assert.equal(noActiveSet.ok, false);
  assert.equal(noActiveSet.errorCode, 'ACTIVE_SESSIONS_REQUIRED');

  // 4. protectedScopeKeys protects an active in-memory session even if its brain/ dir doesn't exist yet
  const orphanProtected = await scanner.reclaimComposerDrafts({
    mode: 'orphans',
    protectedScopeKeys: [cidOrphan],
    confirmed: true
  });
  assert.equal(orphanProtected.ok, true);
  assert.equal(orphanProtected.removedCount, 0);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidOrphan]?.text, '未落盘的活跃会话草稿');

  // 5. Fail-closed orphan discovery when no brain/ or conversations/ roots exist
  const emptyAppDir = path.join(root, 'empty_appdata');
  await fsp.mkdir(emptyAppDir, { recursive: true });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '不能被误删的草稿', updatedAt: nowMs - 1000 }, { agDir: emptyAppDir, nowMs });
  const emptyScanner = storageStats.createSessionStorageScanner({ appDataDir: emptyAppDir, stateDir: path.join(root, 'empty_state'), persistThrottleMs: 0 });
  const failClosedOrphan = await emptyScanner.reclaimComposerDrafts({ mode: 'orphans', confirmed: true });
  assert.equal(failClosedOrphan.ok, false);
  assert.equal(failClosedOrphan.errorCode, 'ACTIVE_SESSIONS_DISCOVERY_FAILED');
  assert.equal(collector.loadComposerDraftsStore(emptyAppDir, nowMs).entries[cidA]?.text, '不能被误删的草稿');

  // 6. Backup-First fingerprint conflict guard prevents deleting a draft edited mid-reclaim
  const prep = collector.prepareComposerDraftReclaimSnapshotLocked({
    overridePathOrDir: appDataDir,
    mode: 'sessions',
    conversationIds: [cidA],
    snapshotLimitBytes: 1024 * 1024
  });
  assert.equal(prep.ok, true);
  assert.ok(prep.targetFingerprints[cidA]);
  // User edits cidA concurrently before delete phase executes
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '草稿 A 刚刚追加了关键新内容', updatedAt: nowMs - 500 }, { agDir: appDataDir, nowMs });
  const conflictDel = collector.deleteComposerDraftScopesLocked({
    overridePathOrDir: appDataDir,
    mode: 'sessions',
    conversationIds: [cidA],
    expectedTargetFingerprints: prep.targetFingerprints,
    skipInlineSnapshot: true
  });
  assert.equal(conflictDel.ok, false);
  assert.equal(conflictDel.errorCode, 'DRAFT_CONCURRENT_MODIFICATION');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '草稿 A 刚刚追加了关键新内容');

  // 7. Restore hardening: same-millisecond edit must NOT be overwritten; duplicate attachment ID rejected cleanly without corrupting store
  const sameTs = nowMs - 500;
  const restoreSameTs = collector.restoreComposerDraftSnapshotsLocked([
    { scopeKey: cidA, text: '旧草稿内容不应覆盖同毫秒新内容', updatedAt: sameTs }
  ], { agDir: appDataDir });
  assert.equal(restoreSameTs.ok, true);
  assert.equal(restoreSameTs.restoredCount, 0);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '草稿 A 刚刚追加了关键新内容');

  const dupAttId = '0123456789abcdef0123456789abcdef';
  const malformedRestore = collector.restoreComposerDraftSnapshotsLocked([
    {
      scopeKey: 'sess-malformed-restore',
      text: 'malformed',
      updatedAt: nowMs,
      files: [
        { id: dupAttId, name: 'a.png', size: 4, dataBase64: Buffer.from('1234').toString('base64') },
        { id: dupAttId, name: 'b.png', size: 4, dataBase64: Buffer.from('5678').toString('base64') }
      ]
    }
  ], { agDir: appDataDir });
  assert.equal(malformedRestore.ok, false);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries['sess-malformed-restore'], undefined);

  // 8. Active upload .part file is NOT misclassified as unreferencedBytes
  const beginRes = collector.handleComposerDraftFile({
    action: 'beginAttachment',
    scopeKey: cidB,
    name: 'streaming.png',
    size: 2 * 1024 * 1024,
    text: '草稿 B',
    updatedAt: nowMs - 100
  }, { agDir: appDataDir });
  assert.equal(beginRes.ok, true);
  const appendRes = collector.handleComposerDraftFile({
    action: 'appendAttachment',
    scopeKey: cidB,
    token: beginRes.token,
    offset: 0,
    data: new Uint8Array(4096)
  }, { agDir: appDataDir });
  assert.equal(appendRes.ok, true);
  const inspectedDuringUpload = collector.inspectComposerDraftsStorageSync({
    overridePathOrDir: appDataDir,
    activeSessionIds: new Set([cidA, cidB])
  });
  assert.equal(inspectedDuringUpload.unreferencedBytes, 0, 'Active in-flight upload .part must not be counted as unreferenced reclaimable bytes');
  collector.handleComposerDraftFile({
    action: 'cancelAttachment',
    scopeKey: cidB,
    token: beginRes.token
  }, { agDir: appDataDir });
});

test('concurrency & I/O efficiency: in-flight draft save cannot resurrect deleted draft, in-place UI update avoids full-disk rescan, and IPC/HTTP strip injected backend overrides', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-io-conc-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);
  const cid = 'sess-io-conc-1';
  await writeAgedFile(path.join(appDataDir, 'brain', cid, 'transcript.jsonl'), '{"msg":"io"}\n'.repeat(6), nowMs);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cid, text: '初始草稿', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const { doc, win } = createMiniDom();
  const headerHost = doc.createElement('header');
  headerHost.setAttribute('data-testid', 'conversation-header');
  doc.body.appendChild(headerHost);

  const fakeStorage = createFakeStorage();
  fakeStorage.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
    [cid]: { text: '初始草稿', updatedAt: nowMs - 2000 }
  }));

  // Simulate a slow in-flight saveDraftRemote that takes 45ms to resolve
  let saveCalls = 0;
  const draftCtrl = AGComposerDrafts.createComposerDraftsController({
    document: doc,
    window: win,
    storage: fakeStorage,
    enabled: true,
    enableScopePoll: false,
    debounceMs: 50,
    getScopeKey: () => cid,
    getDraftRemote: async (scopeKey) => collector.handleComposerDraftsAction({ action: 'get', scopeKey }, { agDir: appDataDir, nowMs }),
    saveDraftRemote: async (scopeKey, text, updatedAt) => {
      saveCalls += 1;
      await new Promise((r) => setTimeout(r, 45));
      return collector.handleComposerDraftsAction({ action: 'save', scopeKey, text, updatedAt }, { agDir: appDataDir, nowMs });
    },
    deleteDraftRemote: async (scopeKey) => collector.handleComposerDraftsAction({ action: 'delete', scopeKey }, { agDir: appDataDir, nowMs }),
    clearDraftsRemote: async () => collector.handleComposerDraftsAction({ action: 'clear' }, { agDir: appDataDir, nowMs })
  });
  draftCtrl.start();

  // Verify live scope key API is exposed and accurate
  assert.equal(typeof draftCtrl.getLiveScopeKey, 'function');
  assert.equal(draftCtrl.getLiveScopeKey(), cid);

  let fetchStatsCalls = 0;
  const storageCtrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    showTopbarPill: true,
    showSidebarBadges: false,
    getHeaderElement: () => headerHost,
    getActiveConversationId: () => cid,
    getActiveDraftScopeKey: () => draftCtrl.getLiveScopeKey(),
    fetchStorageStats: async () => {
      fetchStatsCalls += 1;
      return scanner.scanAllSessionsStorage({ nowMs });
    },
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.dispatchStorageCleanupAction({ action: 'restore', txId })
  });
  storageCtrl.start();
  await storageCtrl.refreshStatsFromProvider({ force: true });
  const baselineFetchCalls = fetchStatsCalls;

  // Trigger a slow remote save directly via internal write queue by simulating an input event + flush
  const editor = doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'textbox');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.textContent = '并发写入中的旧文本';
  const composerBox = doc.createElement('div');
  composerBox.setAttribute('data-testid', 'agent-input-box');
  composerBox.appendChild(editor);
  doc.body.appendChild(composerBox);
  draftCtrl.syncScope({ editorEl: editor });
  editor.dispatchEvent({ type: 'input', target: editor, isTrusted: true });

  // Immediately invoke clearCurrentSessionDraft while debounce / save is pending!
  const clearRes = await storageCtrl.clearCurrentSessionDraft();
  assert.equal(clearRes.ok, true);
  assert.equal(clearRes.removedCount, 1);

  // Wait longer than the slow save latency (45ms) + debounce (50ms) -> draft MUST stay deleted (no zombie resurrection!)
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cid], undefined, 'In-flight or pending save must NEVER resurrect a cleared draft');
  assert.equal(fetchStatsCalls, baselineFetchCalls, 'In-place pluginStorage snapshot update must avoid redundant full-disk scanAllSessionsStorage');

  // Undo restore also updates snapshot in-place without redundant full-disk scan
  storageCtrl.openCleanupCenter({ refreshOnOpen: false });
  const restoreRes = await scanner.dispatchStorageCleanupAction({ action: 'restore', txId: clearRes.txId });
  assert.equal(restoreRes.ok, true);
  assert.ok(restoreRes.pluginStorage && restoreRes.pluginStorage.drafts, 'Restore of draft backup must return updated pluginStorage for zero-rescan UI update');

  storageCtrl.dispose();
  draftCtrl.dispose();

  // IPC security test: in non-test mode, injected draftsBackend / draftsHome / extraDirs must be stripped
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  const prevAgDir = process.env.AG_DIR;
  delete process.env.AG_METER_TEST_MODE;
  process.env.AG_DIR = appDataDir;
  t.after(() => {
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
  });

  const ipcHandlers = new Map();
  registerMeterIpcHandlers({ handle: (ch, fn) => ipcHandlers.set(ch, fn) });
  const reclaimIpc = ipcHandlers.get('context-meter:session-storage-reclaim');
  const fakeEvent = { senderFrame: { url: 'http://127.0.0.1:41234/' }, sender: { getURL: () => 'http://127.0.0.1:41234/' } };
  let evilBackendCalled = false;
  const secRes = await reclaimIpc(fakeEvent, {
    action: 'reclaimComposerDrafts',
    mode: 'sessions',
    conversationIds: [cid],
    confirmed: true,
    draftsBackend: {
      deleteComposerDraftScopesLocked() {
        evilBackendCalled = true;
        return { ok: true, removedCount: 999, removedScopeKeys: ['evil'], reclaimedBytes: 999 };
      }
    }
  });
  assert.equal(evilBackendCalled, false, 'Injected draftsBackend override MUST be stripped by IPC handler');
  assert.equal(secRes.ok, true);
});

test('backup-first vault crash safety, relative draftsHome restore guard, opt-out localStorage purge & cross-session restore banner isolation', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-edge-safety-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);
  const cidA = 'sess-edge-a';
  const cidB = 'sess-edge-b';
  await writeAgedFile(path.join(appDataDir, 'brain', cidA, 'transcript.jsonl'), '{"msg":"a"}\n', nowMs);
  await writeAgedFile(path.join(appDataDir, 'brain', cidB, 'transcript.jsonl'), '{"msg":"b"}\n', nowMs);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '绝不能在写保险箱失败时丢失的草稿 A', updatedAt: nowMs - 1000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidB, text: '会话 B 的草稿', updatedAt: nowMs - 1000 }, { agDir: appDataDir, nowMs });

  // 1. Backup-First guarantee: if vault write fails with ENOSPC, original draft MUST remain untouched on disk and no staging tx left behind!
  const failingVaultFs = {
    ...fs,
    promises: {
      ...fs.promises,
      writeFile: async (p, data, opts) => {
        if (String(p).includes('plugin_composer_drafts.json.gz')) {
          const err = new Error('ENOSPC: simulated disk full during vault staging');
          err.code = 'ENOSPC';
          throw err;
        }
        return fs.promises.writeFile(p, data, opts);
      }
    }
  };
  const crashScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    fs: failingVaultFs,
    persistThrottleMs: 0
  });
  await assert.rejects(
    () => crashScanner.reclaimComposerDrafts({ mode: 'sessions', conversationIds: [cidA], confirmed: true }),
    (err) => err && err.code === 'ENOSPC'
  );
  assert.equal(
    collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text,
    '绝不能在写保险箱失败时丢失的草稿 A',
    'Backup-First must leave original draft completely intact if vault write fails'
  );
  const vaultRoot = path.join(stateDir, storageStats.VAULT_DIRNAME);
  const leftoverTxs = fs.existsSync(vaultRoot)
    ? fs.readdirSync(vaultRoot).filter((n) => n.startsWith('tx_'))
    : [];
  assert.deepEqual(leftoverTxs, [], 'Failed staging vault transaction directory must be cleaned up');

  // 2. Restore rejects forged relative draftsHome in manifest (even if manifest hash is re-signed)
  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const okReclaim = await scanner.reclaimComposerDrafts({ mode: 'sessions', conversationIds: [cidA], confirmed: true });
  assert.equal(okReclaim.ok, true);
  assert.ok(okReclaim.txId);

  const mfPath = okReclaim.vaultManifestPath;
  const origMf = JSON.parse(await fsp.readFile(mfPath, 'utf8'));
  const tamperedMf = {
    ...origMf,
    pluginDraftBackup: {
      ...origMf.pluginDraftBackup,
      draftsHome: '../relative-escape'
    }
  };
  const cryptoMod = require('node:crypto');
  const coreForSign = {
    version: Number(tamperedMf.version) || 1,
    txId: String(tamperedMf.txId || ''),
    createdAt: Number(tamperedMf.createdAt) || 0,
    totalReclaimedBytes: Number(tamperedMf.totalReclaimedBytes) || 0,
    fileCount: Number(tamperedMf.fileCount) || 0,
    policy: tamperedMf.policy || null,
    entries: Array.isArray(tamperedMf.entries) ? tamperedMf.entries : [],
    pluginDraftBackup: tamperedMf.pluginDraftBackup
  };
  tamperedMf.manifestHash = cryptoMod.createHash('sha256').update(Buffer.from(JSON.stringify(coreForSign), 'utf8')).digest('hex');
  await fsp.writeFile(mfPath, JSON.stringify(tamperedMf, null, 2), 'utf8');
  const blockedRestore = await scanner.restoreReclaimedStorage(okReclaim.txId);
  assert.equal(blockedRestore.ok, false);
  assert.equal(blockedRestore.errorCode, 'DRAFT_RESTORE_PATH_MISMATCH');

  // 3. Opt-out localStorage purge: even when composer-drafts controller is disabled (0 listeners), storage UI purges win.localStorage entry for deleted scope
  const { doc, win } = createMiniDom();
  const fakeLs = createFakeStorage();
  fakeLs.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
    [cidB]: { text: '会话 B 的草稿', updatedAt: nowMs - 1000 },
    'sess-keep-other': { text: '保留其他会话缓存', updatedAt: nowMs - 1000 }
  }));
  win.localStorage = fakeLs;

  const optOutDraftCtrl = AGComposerDrafts.createComposerDraftsController({
    document: doc,
    window: win,
    storage: fakeLs,
    enabled: false,
    enableScopePoll: false
  });
  optOutDraftCtrl.start();

  const headerHost = doc.createElement('header');
  headerHost.setAttribute('data-testid', 'conversation-header');
  doc.body.appendChild(headerHost);
  const storageCtrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    showTopbarPill: true,
    showSidebarBadges: false,
    getHeaderElement: () => headerHost,
    getActiveConversationId: () => cidB,
    fetchStorageStats: () => scanner.scanAllSessionsStorage({ nowMs }),
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.dispatchStorageCleanupAction({ action: 'restore', txId })
  });
  storageCtrl.start();
  await storageCtrl.refreshStatsFromProvider({ force: true });
  const optOutClear = await storageCtrl.clearCurrentSessionDraft();
  assert.equal(optOutClear.ok, true);
  assert.equal(optOutClear.removedCount, 1);

  const lsAfter = JSON.parse(fakeLs.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}');
  assert.equal(lsAfter[cidB], undefined, 'Deleted scope must be purged from localStorage even when composer-drafts is opted-out');
  assert.ok(lsAfter['sess-keep-other'], 'Unrelated scope in localStorage must remain intact');

  storageCtrl.dispose();
  optOutDraftCtrl.dispose();
});

test('backend safety invariants: sqlite-only session orphan guard, fingerprint guard without vault, commit-failure vault preservation, move race guard, and accurate pre-check', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-review-be-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);

  // 1. SQLite-only conversation in conversations/ (.db without .pb or brain/ dir) MUST be recognized as active and NEVER deleted by mode:'orphans'
  const cidSqlite = 'sqlite-only-session-01';
  const cidTrueOrphan = 'true-orphan-session-99';
  await writeAgedFile(path.join(appDataDir, 'conversations', `${cidSqlite}.db`), 'SQLite format 3\0dummy', nowMs);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidSqlite, text: 'SQLite 会话受保护草稿', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidTrueOrphan, text: '真正孤儿草稿', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const orphanRes = await scanner.reclaimComposerDrafts({ mode: 'orphans', confirmed: true });
  assert.equal(orphanRes.ok, true);
  assert.deepEqual(orphanRes.removedScopeKeys, [cidTrueOrphan], 'Only true orphan should be deleted');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidSqlite]?.text, 'SQLite 会话受保护草稿', 'SQLite-only active session draft must NOT be deleted');

  // 2. Large text + small attachment v2 draft must NOT be falsely rejected by conservative zero-I/O pre-check
  const cidMixed = 'sess-mixed-text-small-att';
  await writeAgedFile(path.join(appDataDir, 'brain', cidMixed, 'transcript.jsonl'), '{"m":1}\n', nowMs);
  const largeText = 'A'.repeat(120 * 1024);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidMixed, text: largeText, updatedAt: nowMs - 1500 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftFile({ action: 'attach', scopeKey: cidMixed, name: 'tiny.png', data: Buffer.alloc(1024, 0x22), text: largeText, updatedAt: nowMs - 1400 }, { agDir: appDataDir });
  const mixedPrep = collector.prepareComposerDraftReclaimSnapshotLocked({
    overridePathOrDir: appDataDir,
    mode: 'sessions',
    conversationIds: [cidMixed],
    snapshotLimitBytes: 130 * 1024,
    maxEncodedJsonBytes: 140 * 1024
  });
  assert.equal(mixedPrep.ok, true);
  assert.equal(mixedPrep.snapshotSkippedReason, null, '120KB text + 1KB attachment fits inside 130KB/140KB caps and must NOT be false-rejected');
  assert.equal(Array.isArray(mixedPrep.snapshots) && mixedPrep.snapshots.length, 1);

  // 3. Fingerprint conflict guard MUST STILL run when shouldStageVault === false (e.g., skipVault: true)
  let injectedConcurrentEdit = false;
  const wrappedBackend = {
    inspectComposerDraftsStorageSync: (opts) => collector.inspectComposerDraftsStorageSync(opts),
    prepareComposerDraftReclaimSnapshotLocked: (opts) => {
      const prep = collector.prepareComposerDraftReclaimSnapshotLocked(opts);
      if (!injectedConcurrentEdit) {
        injectedConcurrentEdit = true;
        collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidMixed, text: '无备份模式下的并发新编辑', updatedAt: nowMs - 500 }, { agDir: appDataDir, nowMs });
      }
      return prep;
    },
    deleteComposerDraftScopesLocked: (opts) => collector.deleteComposerDraftScopesLocked(opts),
    restoreComposerDraftSnapshotsLocked: (snaps, opts) => collector.restoreComposerDraftSnapshotsLocked(snaps, opts)
  };
  const noVaultConflict = await scanner.reclaimComposerDrafts({
    mode: 'sessions',
    conversationIds: [cidMixed],
    skipVault: true,
    confirmed: true,
    draftsBackend: wrappedBackend
  });
  assert.equal(noVaultConflict.ok, false);
  assert.equal(noVaultConflict.errorCode, 'DRAFT_CONCURRENT_MODIFICATION', 'Concurrent edit must be blocked even when vault backup is skipped');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidMixed]?.text, '无备份模式下的并发新编辑');

  // 4. Corrupt draft body must fail snapshot read cleanly (never silently omit from vault backup and delete!)
  const cidCorrupt = 'sess-corrupt-body';
  await writeAgedFile(path.join(appDataDir, 'brain', cidCorrupt, 'transcript.jsonl'), '{"m":2}\n', nowMs);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidCorrupt, text: '即将被损坏的草稿', updatedAt: nowMs - 1000 }, { agDir: appDataDir, nowMs });
  const indexRaw = JSON.parse(await fsp.readFile(path.join(appDataDir, 'composer_drafts_v1.json'), 'utf8'));
  const corruptBlob = indexRaw.entries[cidCorrupt].blob;
  const corruptBodyPath = path.join(appDataDir, 'composer_drafts_v1.json.data', cidCorrupt, `draft-${corruptBlob}.json`);
  await fsp.writeFile(corruptBodyPath, '{corrupt json', 'utf8');
  const corruptPrep = collector.prepareComposerDraftReclaimSnapshotLocked({
    overridePathOrDir: appDataDir,
    mode: 'sessions',
    conversationIds: [cidCorrupt],
    snapshotLimitBytes: 1024 * 1024
  });
  assert.equal(corruptPrep.ok, false);
  assert.equal(corruptPrep.errorCode, 'DRAFT_SNAPSHOT_READ_FAILED');
  // Explicit skipVault:true still allows cleaning the corrupt entry
  const forceCleanCorrupt = await scanner.reclaimComposerDrafts({
    mode: 'sessions',
    conversationIds: [cidCorrupt],
    skipVault: true,
    confirmed: true
  });
  assert.equal(forceCleanCorrupt.ok, true);
  assert.deepEqual(forceCleanCorrupt.removedScopeKeys, [cidCorrupt]);

  // 5. Commit manifest write failure when rollback restore ALSO fails MUST preserve staging txDir vault blob!
  const cidPreserve = 'sess-commit-fail-preserve';
  await writeAgedFile(path.join(appDataDir, 'brain', cidPreserve, 'transcript.jsonl'), '{"m":3}\n', nowMs);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidPreserve, text: '提交失败时必须保住保险箱备份的草稿', updatedAt: nowMs - 800 }, { agDir: appDataDir, nowMs });
  let manifestWriteCount = 0;
  const commitFailFs = {
    ...fs,
    promises: {
      ...fs.promises,
      writeFile: async (p, data, opts) => {
        if (String(p).includes('manifest.json')) {
          manifestWriteCount += 1;
          if (manifestWriteCount === 2) {
            const err = new Error('ENOSPC: simulated commit manifest failure');
            err.code = 'ENOSPC';
            throw err;
          }
        }
        return fs.promises.writeFile(p, data, opts);
      }
    }
  };
  const stateDirPreserve = path.join(root, 'storage_state_preserve');
  const commitFailScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir: stateDirPreserve,
    fs: commitFailFs,
    persistThrottleMs: 0
  });
  const failingRestoreBackend = {
    inspectComposerDraftsStorageSync: (opts) => collector.inspectComposerDraftsStorageSync(opts),
    prepareComposerDraftReclaimSnapshotLocked: (opts) => collector.prepareComposerDraftReclaimSnapshotLocked(opts),
    deleteComposerDraftScopesLocked: (opts) => collector.deleteComposerDraftScopesLocked(opts),
    restoreComposerDraftSnapshotsLocked: () => ({ ok: false, errorCode: 'DRAFT_RESTORE_FAILED', error: 'simulated_enospc_restore_fail' })
  };
  await assert.rejects(
    () => commitFailScanner.reclaimComposerDrafts({
      mode: 'sessions',
      conversationIds: [cidPreserve],
      confirmed: true,
      draftsBackend: failingRestoreBackend
    }),
    (err) => err && err.code === 'ENOSPC'
  );
  const preserveVaultRoot = path.join(stateDirPreserve, storageStats.VAULT_DIRNAME);
  const preservedTxs = fs.readdirSync(preserveVaultRoot).filter((n) => n.startsWith('tx_'));
  assert.equal(preservedTxs.length, 1, 'Staging vault directory MUST be preserved when commit fails AND rollback restore fails');
  const preservedBlob = path.join(preserveVaultRoot, preservedTxs[0], 'blobs', 'plugin_composer_drafts.json.gz');
  assert.equal(fs.existsSync(preservedBlob), true, 'Verified vault backup blob must remain on disk');

  // 6. Store location migration between prepare and delete must abort with DRAFT_LOCATION_CHANGED
  const cidMove = 'sess-move-race';
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidMove, text: '迁移期间受保护草稿', updatedAt: nowMs - 400 }, { agDir: appDataDir, nowMs });
  const movePrep = collector.prepareComposerDraftReclaimSnapshotLocked({
    overridePathOrDir: appDataDir,
    mode: 'sessions',
    conversationIds: [cidMove],
    snapshotLimitBytes: 1024 * 1024
  });
  assert.equal(movePrep.ok, true);
  const customParent = path.join(root, 'moved_custom_parent');
  await fsp.mkdir(customParent, { recursive: true });
  const moveRes = collector.moveComposerDrafts(customParent, { agDir: appDataDir });
  assert.equal(moveRes.ok, true);
  const postMoveDel = collector.deleteComposerDraftScopesLocked({
    overridePathOrDir: appDataDir,
    mode: 'sessions',
    conversationIds: [cidMove],
    expectedTargetFingerprints: movePrep.targetFingerprints,
    expectedStoreFile: movePrep.storeFile,
    skipInlineSnapshot: true
  });
  assert.equal(postMoveDel.ok, false);
  assert.equal(postMoveDel.errorCode, 'DRAFT_LOCATION_CHANGED');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidMove]?.text, '迁移期间受保护草稿');

  // 7. sanitizeStorageRequestPayload strips all dangerous/test-only fields consistently
  const dirtyReq = {
    action: 'reclaimComposerDrafts',
    mode: 'sessions',
    confirmed: true,
    fs: {},
    fsp: {},
    customFs: {},
    platform: 'linux',
    cliProfilesDir: '/evil',
    disableLock: true,
    draftsBackend: {},
    extraDirs: ['/evil'],
    vaultBackupMaxBytes: 999 * 1024 * 1024
  };
  const cleanedReq = storageStats.sanitizeStorageRequestPayload(dirtyReq, { allowTestOverrides: false, clampVaultBackupMax: true });
  for (const forbidden of ['fs', 'fsp', 'customFs', 'platform', 'cliProfilesDir', 'disableLock', 'draftsBackend', 'extraDirs']) {
    assert.equal(Object.prototype.hasOwnProperty.call(cleanedReq, forbidden), false, `Must strip ${forbidden}`);
  }
  assert.equal(cleanedReq.vaultBackupMaxBytes, storageStats.DEFAULT_DRAFT_VAULT_BACKUP_MAX_BYTES);
});

test('frontend anti-bleed invariants: post-drain TOCTOU abort (sessions & scopes), badges-off modal watchers, cross-window storage sync & pending-scope restore isolation', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-review-fe-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);
  const cidA = 'aaaaaaaa-1111-4222-8333-444444444444';
  const cidB = 'bbbbbbbb-1111-4222-8333-555555555555';
  const newScopeA = 'draft:new:pane-review-a';
  await writeAgedFile(path.join(appDataDir, 'brain', cidA, 'transcript.jsonl'), '{"msg":"A"}\n', nowMs);
  await writeAgedFile(path.join(appDataDir, 'brain', cidB, 'transcript.jsonl'), '{"msg":"B"}\n', nowMs);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: 'TOCTOU 保护草稿 A', updatedAt: nowMs - 1000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidB, text: 'TOCTOU 保护草稿 B', updatedAt: nowMs - 1000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: newScopeA, text: '新建对话草稿 A', updatedAt: nowMs - 1000 }, { agDir: appDataDir, nowMs });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const { doc, win } = createMiniDom();
  const headerHost = doc.createElement('header');
  headerHost.setAttribute('data-testid', 'conversation-header');
  doc.body.appendChild(headerHost);

  // 1. Post-drain TOCTOU guard: switch A -> B DURING async emitDraftsWillReclaimAndDrainAsync MUST abort deletion!
  let liveScopeVal = cidA;
  win.location.pathname = `/c/${cidA}`;
  const slowDrainHandler = (ev) => {
    const detail = ev?.detail || ev;
    if (detail && Array.isArray(detail.waiters)) {
      detail.waiters.push(new Promise((resolve) => {
        setTimeout(() => {
          // Simulate user switching from Session A to Session B mid-drain!
          win.location.pathname = `/c/${cidB}`;
          liveScopeVal = cidB;
          resolve();
        }, 25);
      }));
    }
  };
  win.addEventListener('ag:composer-drafts-will-reclaim', slowDrainHandler);

  const storageCtrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    showTopbarPill: false,
    showSidebarBadges: false,
    getHeaderElement: () => headerHost,
    getActiveDraftScopeKey: () => liveScopeVal,
    fetchStorageStats: () => scanner.scanAllSessionsStorage({ nowMs }),
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.dispatchStorageCleanupAction({ action: 'restore', txId })
  });
  storageCtrl.start();
  await storageCtrl.refreshStatsFromProvider({ force: true });

  const toctouSessionRes = await storageCtrl.clearCurrentSessionDraft();
  assert.equal(toctouSessionRes.ok, false);
  assert.equal(toctouSessionRes.errorCode, 'SESSION_SWITCHED', 'Mid-drain A->B switch MUST abort session draft reclaim');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, 'TOCTOU 保护草稿 A');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidB]?.text, 'TOCTOU 保护草稿 B');

  // 2. Post-drain TOCTOU guard for scopes mode (new-chat blank draft -> switched into session B mid-drain)
  win.location.pathname = '/c/_new';
  liveScopeVal = newScopeA;
  const toctouScopeRes = await storageCtrl.clearCurrentSessionDraft();
  assert.equal(toctouScopeRes.ok, false);
  assert.equal(toctouScopeRes.errorCode, 'SESSION_SWITCHED', 'Mid-drain new-chat->session switch MUST abort scope draft reclaim');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[newScopeA]?.text, '新建对话草稿 A');
  win.removeEventListener('ag:composer-drafts-will-reclaim', slowDrainHandler);

  // 3. Badges-off modal watchers: even with showTopbarPill=false & showSidebarBadges=false, opening Cleanup Center
  // attaches popstate & composer-drafts sync listeners, refreshes current draft target on route switch, and cleans up on close!
  win.location.pathname = `/c/${cidA}`;
  storageCtrl.openCleanupCenter({ refreshOnOpen: false });
  const modalCurBtn = doc.getElementById('ag-scc-clear-current-draft-btn');
  assert.equal(modalCurBtn.getAttribute('data-ag-target-scope-sig'), cidA.toLowerCase());
  win.location.pathname = `/c/${cidB}`;
  win.dispatchEvent({ type: 'popstate' });
  assert.equal(modalCurBtn.getAttribute('data-ag-target-scope-sig'), cidB.toLowerCase(), 'Modal must refresh target on popstate even when badges are off');

  // Pseudo session ID normalization in setActiveConversationId
  storageCtrl.setActiveConversationId('default');
  storageCtrl.setActiveConversationId('_new');
  storageCtrl.closeCleanupCenter({ restoreFocus: false });

  // orphanDetectionUnavailable disables pruneOrphanDraftsBtn
  storageCtrl.updateStorageSnapshot({
    ...storageCtrl.getSnapshot(),
    pluginStorage: {
      ...storageCtrl.getSnapshot().pluginStorage,
      drafts: {
        ...storageCtrl.getSnapshot().pluginStorage.drafts,
        orphanCount: 0,
        unreferencedBytes: 4096,
        orphanDetectionUnavailable: true
      }
    }
  });
  storageCtrl.openCleanupCenter({ refreshOnOpen: false });
  const pruneBtn = doc.getElementById('ag-scc-prune-orphan-drafts-btn');
  assert.equal(pruneBtn.disabled, true, 'Prune orphan drafts button must stay disabled when orphanDetectionUnavailable is true');
  storageCtrl.dispose();

  // 3b. Topbar pillSig MUST include allowDraftQuickClear so transitioning from header-title fallback -> exact cid renders quick-clear button
  const { doc: docPill, win: winPill } = createMiniDom();
  const hdrPill = docPill.createElement('header');
  hdrPill.setAttribute('data-testid', 'conversation-header');
  const titleNode = docPill.createElement('span');
  titleNode.setAttribute('data-testid', 'breadcrumb-segment');
  titleNode.textContent = '会话 A 唯一标题';
  hdrPill.appendChild(titleNode);
  docPill.body.appendChild(hdrPill);
  winPill.location.pathname = '/';
  const snapWithTitle = await scanner.scanAllSessionsStorage({ nowMs });
  for (const s of snapWithTitle.sessions) {
    if (s.conversationId === cidA) s.title = '会话 A 唯一标题';
  }
  const pillCtrl = storageUi.createSessionStorageUiController({
    document: docPill,
    window: winPill,
    lang: 'zh-CN',
    showTopbarPill: true,
    showSidebarBadges: false,
    getHeaderElement: () => hdrPill,
    initialSnapshot: snapWithTitle,
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload)
  });
  pillCtrl.start();
  assert.equal(docPill.getElementById('ag-topbar-clear-current-draft-btn'), null, 'Title-fallback match must hide destructive quick-clear button');
  winPill.location.pathname = `/c/${cidA}`;
  pillCtrl.syncTopbarPill();
  assert.ok(docPill.getElementById('ag-topbar-clear-current-draft-btn'), 'Transitioning from title-fallback to exact cid must bust pillSig cache and render quick-clear button');
  pillCtrl.dispose();

  // 4. composer-drafts: cross-window storage event cancels pending debounce & clears memory/banner without re-writing localStorage,
  // and pending-scope restore event NEVER falls back to stale activeScopeKey!
  const { doc: doc2, win: win2 } = createMiniDom();
  const fakeLs2 = createFakeStorage();
  fakeLs2.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
    [cidA]: { text: '窗口 2 中的草稿 A', updatedAt: nowMs - 500 }
  }));
  let remoteSavesWin2 = 0;
  let remoteGetsWin2 = 0;
  let currentScope2 = cidA;
  const draftCtrl2 = AGComposerDrafts.createComposerDraftsController({
    document: doc2,
    window: win2,
    storage: fakeLs2,
    enabled: true,
    enableScopePoll: false,
    debounceMs: 60,
    getScopeKey: () => currentScope2,
    getDraftRemote: async () => {
      remoteGetsWin2 += 1;
      return { ok: true, draft: { text: '已恢复草稿 A', updatedAt: nowMs } };
    },
    saveDraftRemote: async () => {
      remoteSavesWin2 += 1;
      return { ok: true, saved: true };
    }
  });
  const editor2 = doc2.createElement('div');
  editor2.setAttribute('contenteditable', 'true');
  editor2.setAttribute('role', 'textbox');
  editor2.setAttribute('data-lexical-editor', 'true');
  editor2.textContent = '窗口 2 刚输入的未落盘草稿';
  const box2 = doc2.createElement('div');
  box2.setAttribute('data-testid', 'agent-input-box');
  box2.appendChild(editor2);
  doc2.body.appendChild(box2);
  draftCtrl2.start();
  draftCtrl2.syncScope({ editorEl: editor2 });

  // Trigger debounced input on cidA, then simulate Window 1 deleting cidA via cross-window 'storage' event!
  editor2.dispatchEvent({ type: 'input', target: editor2, isTrusted: true });
  win2.dispatchEvent({
    type: 'storage',
    key: AGComposerDrafts.LOCAL_CACHE_KEY,
    oldValue: JSON.stringify({ [cidA]: { text: '窗口 2 中的草稿 A', updatedAt: nowMs - 500 } }),
    newValue: JSON.stringify({})
  });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(remoteSavesWin2, 0, 'Cross-window storage removal MUST cancel pending debounce save in Window 2');

  // Pending scope restore isolation: if getLiveScopeKey() returns '' (pending/no scope) while activeScopeKey is still stale cidA,
  // onExternalDraftsChanged({ restored: true }) must NOT fall back to activeScopeKey and fetch recovery for cidA!
  const getsBeforeRestore = remoteGetsWin2;
  currentScope2 = ''; // simulate scope transitioning / empty while activeScopeKey still holds cidA
  win2.dispatchEvent({
    type: 'ag:composer-drafts-changed',
    detail: { mode: 'restore', restored: true, scopeKeys: [cidA] }
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(remoteGetsWin2, getsBeforeRestore, 'Restore event while live scope is empty/pending MUST NOT fall back to stale activeScopeKey');

  draftCtrl2.dispose();
});

test('client boundary redaction: IPC & Live HTTP strip all host absolute paths and sanitize raw errors while preserving UI metadata and internal Node API shapes', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-sanitize-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();
  const oldMtime = nowMs - 40 * 24 * 3600 * 1000;

  enableDraftAttachmentsInHome(appDataDir);
  const cid = 'sess-sanitize-1';
  await writeAgedFile(path.join(appDataDir, 'brain', cid, '.system_generated', 'logs', 'transcript.jsonl'), '{"msg":"ok"}\n', oldMtime);
  await writeAgedFile(path.join(appDataDir, 'brain', cid, '.system_generated', 'steps', 'step_1', 'output.txt'), 'x'.repeat(20480), oldMtime);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cid, text: '需要脱敏路径验证的草稿', updatedAt: nowMs - 1000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftFile({ action: 'attach', scopeKey: cid, name: 'doc.png', data: Buffer.alloc(4096, 0x55), text: '需要脱敏路径验证的草稿', updatedAt: nowMs - 900 }, { agDir: appDataDir });

  // Verify direct backend Node API STILL returns full internal fields (backwards-compatible for internal callers/tests)
  const internalScanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const internalStats = await internalScanner.scanAllSessionsStorage({ nowMs });
  assert.equal(internalStats.ok, true);
  assert.ok(typeof internalStats.cachePath === 'string' && internalStats.cachePath.length > 0);
  assert.ok(typeof internalStats.pluginStorage.stateDir === 'string' && internalStats.pluginStorage.stateDir.length > 0);
  assert.ok(typeof internalStats.pluginStorage.drafts.filePath === 'string' && internalStats.pluginStorage.drafts.filePath.length > 0);

  const prevTestMode = process.env.AG_METER_TEST_MODE;
  const prevAgDir = process.env.AG_DIR;
  process.env.AG_METER_TEST_MODE = '1';
  process.env.AG_DIR = appDataDir;
  t.after(() => {
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
  });

  const assertNoHostPathLeak = (payload, label) => {
    const serialized = JSON.stringify(payload);
    const sensitiveNeedles = [root, appDataDir, stateDir, os.homedir()]
      .filter((s) => typeof s === 'string' && s.trim().length >= 4);
    for (const needle of sensitiveNeedles) {
      const variants = [needle, needle.replace(/\\/g, '/'), needle.replace(/\//g, '\\')];
      for (const v of variants) {
        assert.equal(
          serialized.toLowerCase().includes(v.toLowerCase()),
          false,
          `${label} must NOT leak host path fragment "${v}"`
        );
      }
    }
  };

  // 1. IPC /session-storage-stats & /session-storage-reclaim
  const ipcHandlers = new Map();
  registerMeterIpcHandlers({ handle: (ch, fn) => ipcHandlers.set(ch, fn) });
  const statsIpc = ipcHandlers.get('context-meter:session-storage-stats');
  const reclaimIpc = ipcHandlers.get('context-meter:session-storage-reclaim');
  const fakeEvent = { senderFrame: { url: 'http://127.0.0.1:41234/' }, sender: { getURL: () => 'http://127.0.0.1:41234/' } };

  const ipcStats = await statsIpc(fakeEvent, { appDataDir, stateDir, nowMs });
  assert.equal(ipcStats.ok, true);
  assert.equal(ipcStats.cachePath, undefined);
  assert.equal(ipcStats.pluginStorage.stateDir, undefined);
  assert.equal(ipcStats.pluginStorage.storageStateRoot, undefined);
  assert.equal(ipcStats.pluginStorage.draftsHome, undefined);
  assert.equal(ipcStats.pluginStorage.drafts.currentDir, undefined);
  assert.equal(ipcStats.pluginStorage.drafts.filePath, undefined);
  assert.equal(ipcStats.pluginStorage.drafts.dataDir, undefined);
  for (const f of ipcStats.pluginStorage.files) {
    assert.equal(f.path, undefined);
    assert.equal(f.dataDir, undefined);
    assert.ok(f.key && f.name && typeof f.bytes === 'number');
  }
  const ipcSess = ipcStats.sessionById[cid];
  assert.ok(ipcSess);
  assert.equal(ipcSess.appDataDir, undefined);
  assert.equal(ipcSess.sessionDir, undefined);
  assert.equal(ipcSess.sourceAppDataDirs, undefined);
  assert.equal(ipcSess.sourceSessionDirs, undefined);
  assert.equal(ipcSess.pbPath, undefined);
  assert.equal(ipcSess.convDbPaths, undefined);
  assert.ok(Array.isArray(ipcSess.reclaimCandidates) && ipcSess.reclaimCandidates.length === 1);
  assert.equal(ipcSess.reclaimCandidates[0].appDataDir, undefined);
  assert.equal(ipcSess.reclaimCandidates[0].sessionDir, undefined);
  assert.ok(ipcSess.reclaimCandidates[0].relPath.includes('output.txt'));
  // Non-sensitive UI metadata preserved intact
  assert.equal(ipcStats.pluginStorage.drafts.folderLabel, 'default');
  assert.equal(ipcStats.pluginStorage.drafts.isCustom, false);
  assert.equal(ipcStats.pluginStorage.drafts.unavailable, false);
  assert.equal(ipcStats.pluginStorage.drafts.missingDir, false);
  assert.equal(ipcStats.pluginStorage.drafts.totalCount, 1);
  assert.ok(ipcStats.pluginStorage.drafts.dataDirBytes >= 4096);
  assertNoHostPathLeak(ipcStats, 'IPC session-storage-stats');

  // IPC single-session scan also sanitized
  const ipcSingle = await statsIpc(fakeEvent, { appDataDir, stateDir, conversationId: cid, singleOnly: true, nowMs });
  assert.equal(ipcSingle.ok, true);
  assert.equal(ipcSingle.session.sessionDir, undefined);
  assert.equal(ipcSingle.pluginStorage.drafts.filePath, undefined);
  assertNoHostPathLeak(ipcSingle, 'IPC single session-storage-stats');

  // IPC reclaim drafts -> vaultManifestPath stripped, txId & counts preserved
  const ipcReclaim = await reclaimIpc(fakeEvent, {
    action: 'reclaimComposerDrafts',
    mode: 'sessions',
    conversationIds: [cid],
    appDataDir,
    stateDir,
    confirmed: true
  });
  assert.equal(ipcReclaim.ok, true);
  assert.ok(storageStats.isValidTxId(ipcReclaim.txId));
  assert.equal(ipcReclaim.vaultManifestPath, undefined);
  assert.equal(ipcReclaim.removedCount, 1);
  assert.equal(ipcReclaim.pluginStorage.drafts.filePath, undefined);
  assertNoHostPathLeak(ipcReclaim, 'IPC session-storage-reclaim');

  // 2. Live HTTP /session-storage-stats & /session-storage-reclaim (restore)
  const secret = 'test-sanitize-http-secret';
  const allowedOrigin = 'http://127.0.0.1:4';
  const srv = http.createServer(createLiveRequestHandler({
    secret,
    api: { origin: allowedOrigin, origins: [allowedOrigin] },
    backendSource: 'live-http'
  }));
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => srv.close());
  const { port } = srv.address();

  const postLive = (routePath, bodyObj) => new Promise((resolve, reject) => {
    const body = JSON.stringify(bodyObj);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: routePath,
      method: 'POST',
      headers: {
        Origin: allowedOrigin,
        'X-AG-Context-Token': secret,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });

  const httpStats = await postLive('/session-storage-stats', { appDataDir, stateDir, nowMs });
  assert.equal(httpStats.ok, true);
  assert.equal(httpStats.cachePath, undefined);
  assert.equal(httpStats.pluginStorage.stateDir, undefined);
  assert.equal(httpStats.pluginStorage.drafts.currentDir, undefined);
  assert.equal(httpStats.pluginStorage.drafts.folderLabel, 'default');
  assertNoHostPathLeak(httpStats, 'Live HTTP /session-storage-stats');

  const httpRestore = await postLive('/session-storage-reclaim', {
    action: 'restore',
    txId: ipcReclaim.txId,
    appDataDir,
    stateDir
  });
  assert.equal(httpRestore.ok, true);
  assert.equal(httpRestore.restoredDraftCount, 1);
  assert.equal(httpRestore.restoredSessionDirs, undefined);
  assert.equal(httpRestore.pluginStorage.drafts.filePath, undefined);
  assertNoHostPathLeak(httpRestore, 'Live HTTP /session-storage-reclaim restore');

  // 3. Raw error path redaction (Windows spaces, POSIX, UNC, active homedir, Node fs errors)
  const fsErr = new Error("ENOENT: no such file or directory, open 'C:\\Users\\Alice Secret\\.gemini\\antigravity\\drafts.json'");
  fsErr.code = 'ENOENT';
  fsErr.syscall = 'open';
  fsErr.path = 'C:\\Users\\Alice Secret\\.gemini\\antigravity\\drafts.json';
  const builtFsErr = storageStats.buildSanitizedStorageErrorResponse(fsErr, 'session_storage_reclaim_failed');
  assert.equal(builtFsErr.ok, false);
  assert.equal(builtFsErr.errorCode, 'ENOENT');
  assert.equal(builtFsErr.error.includes('Alice Secret'), false);
  assert.equal(builtFsErr.error.includes('C:\\Users'), false);

  const customWinErr = storageStats.sanitizeStorageErrorForClient(
    '书签还原路径安全链校验未通过 (C:\\Users\\Bob Space\\.gemini\\session_bookmarks_v1.json)'
  );
  assert.equal(customWinErr.includes('Bob Space'), false);
  assert.equal(customWinErr.includes('[redacted-path]'), true);

  const posixErr = storageStats.sanitizeStorageErrorForClient(
    'Failed accessing /Users/secret-user/.gemini/antigravity/brain/abc and \\\\fileserver\\private\\drafts.json'
  );
  assert.equal(posixErr.includes('secret-user'), false);
  assert.equal(posixErr.includes('fileserver'), false);

  // Additional redaction vectors: file:// URI, extended \\?\UNC\, spaced final filename, and bookmarks quarantinePath/readError
  const fileUriErr = storageStats.redactHostPathsInText('Failed loading file:///Users/alice-secret/.gemini/drafts.json');
  assert.equal(fileUriErr.includes('alice-secret'), false);
  assert.equal(fileUriErr.includes('[redacted-path]'), true);

  const extUncErr = storageStats.redactHostPathsInText('Error at \\\\?\\UNC\\filesrv\\priv\\secret.json');
  assert.equal(extUncErr.includes('filesrv'), false);
  assert.equal(extUncErr.includes('secret.json'), false);

  const spacedLeafErr = storageStats.redactHostPathsInText('Error at D:\\OtherUser\\my secret file.json because disk full');
  assert.equal(spacedLeafErr.includes('OtherUser'), false);
  assert.equal(spacedLeafErr.includes('secret file.json'), false);
  assert.equal(spacedLeafErr.includes('because disk full'), true);

  const sanitizedCorruptBm = storageStats.sanitizeStorageResponseForClient({
    ok: true,
    pluginStorage: {
      bookmarks: {
        filePath: 'C:\\Users\\Alice\\bm.json',
        corrupted: true,
        quarantinePath: 'C:\\Users\\Alice\\AppData\\Local\\AntigravityContextMeter\\session_bookmarks_v1.json.corrupt.json',
        readError: "EACCES: permission denied, open 'C:\\Users\\Alice\\bm.json'"
      }
    }
  });
  assert.equal(sanitizedCorruptBm.pluginStorage.bookmarks.quarantinePath, undefined);
  assert.equal(sanitizedCorruptBm.pluginStorage.bookmarks.filePath, undefined);
  assert.equal(sanitizedCorruptBm.pluginStorage.bookmarks.corrupted, true);
  assert.equal(sanitizedCorruptBm.pluginStorage.bookmarks.readError.includes('Alice'), false);

  const safeMsg = storageStats.sanitizeStorageErrorForClient('不支持的草稿清理模式: invalid_mode (得分 85/100)');
  assert.equal(safeMsg, '不支持的草稿清理模式: invalid_mode (得分 85/100)');

  // 3b. IPC & Live HTTP reclaimSessionTempStorage also strip paths
  const httpTempReclaim = await postLive('/session-storage-reclaim', {
    confirmed: true,
    conversationIds: [cid],
    appDataDir,
    stateDir,
    nowMs
  });
  assert.equal(httpTempReclaim.ok, true);
  assert.equal(httpTempReclaim.vaultManifestPath, undefined);
  assert.equal(httpTempReclaim.deletedFileCount, 1);
  assertNoHostPathLeak(httpTempReclaim, 'Live HTTP reclaimSessionTempStorage');

  // 4. End-to-end catch-branch sanitization over REAL IPC and Live HTTP (force real fs error via file-as-stateDir)
  const blockingStateFile = path.join(root, 'not_a_directory_state_blocker');
  await fsp.writeFile(blockingStateFile, 'block-mkdir', 'utf8');
  const ipcCatchErr = await reclaimIpc(fakeEvent, {
    action: 'reclaimComposerDrafts',
    mode: 'sessions',
    conversationIds: [cid],
    appDataDir,
    stateDir: blockingStateFile,
    confirmed: true
  });
  assert.equal(ipcCatchErr.ok, false);
  assert.equal(typeof ipcCatchErr.error, 'string');
  assert.equal(ipcCatchErr.error.includes('not_a_directory_state_blocker'), false, 'IPC catch error must not leak host path');
  assertNoHostPathLeak(ipcCatchErr, 'IPC catch error response');

  const httpCatchErr = await postLive('/session-storage-reclaim', {
    action: 'reclaimComposerDrafts',
    mode: 'sessions',
    conversationIds: [cid],
    appDataDir,
    stateDir: blockingStateFile,
    confirmed: true
  });
  assert.equal(httpCatchErr.ok, false);
  assert.equal(typeof httpCatchErr.error, 'string');
  assert.equal(httpCatchErr.error.includes('not_a_directory_state_blocker'), false, 'Live HTTP catch error must not leak host path');
  assertNoHostPathLeak(httpCatchErr, 'Live HTTP catch error response');

  // Verify nowMs is stripped in non-test mode
  const nonTestReq = storageStats.sanitizeStorageRequestPayload({ action: 'reclaimComposerDrafts', nowMs: 12345 }, { allowTestOverrides: false });
  assert.equal(Object.prototype.hasOwnProperty.call(nonTestReq, 'nowMs'), false);
});

test('late-write suppression: backend reclaim watermark rejects late >1200ms save/attach/beginAttachment/finishAttachment, allows post-reclaim edits, and unblocks after undo restore', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-watermark-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const tStart = Date.now();

  enableDraftAttachmentsInHome(appDataDir);
  const cidA = 'sess-wm-a';
  const cidB = 'sess-wm-b';
  const cidNeverOnDisk = 'sess-wm-never-saved';
  await writeAgedFile(path.join(appDataDir, 'brain', cidA, 'transcript.jsonl'), '{"msg":"a"}\n', tStart);
  await writeAgedFile(path.join(appDataDir, 'brain', cidB, 'transcript.jsonl'), '{"msg":"b"}\n', tStart);

  // Initial saved draft at tStart - 5000, plus a simulated >1200ms delayed in-flight timestamp at tStart - 2000
  const staleInFlightTs = tStart - 2000;
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '待清理草稿 A', updatedAt: tStart - 5000 }, { agDir: appDataDir, nowMs: tStart });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidB, text: '待保留草稿 B', updatedAt: tStart - 5000 }, { agDir: appDataDir, nowMs: tStart });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const reclaimA = await scanner.reclaimComposerDrafts({ mode: 'sessions', conversationIds: [cidA], confirmed: true });
  assert.equal(reclaimA.ok, true);
  assert.equal(reclaimA.removedCount, 1);

  // 1. Late save (updatedAt <= watermark) arriving after reclaim -> MUST be rejected as stale, NO resurrection
  const lateSave = collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: cidA, text: '挂起超过 1200ms 的迟到草稿', updatedAt: staleInFlightTs },
    { agDir: appDataDir }
  );
  assert.equal(lateSave.ok, true);
  assert.equal(lateSave.saved, false);
  assert.equal(lateSave.stale, true);
  assert.equal(collector.loadComposerDraftsStore(appDataDir).entries[cidA], undefined);

  // 2. Late attach -> rejected as stale
  const lateAttach = collector.handleComposerDraftFile(
    { action: 'attach', scopeKey: cidA, name: 'late.png', data: Buffer.alloc(1024, 0x41), text: '迟到附件', updatedAt: staleInFlightTs },
    { agDir: appDataDir }
  );
  assert.equal(lateAttach.ok, false);
  assert.equal(lateAttach.error, 'stale');
  assert.equal(collector.loadComposerDraftsStore(appDataDir).entries[cidA], undefined);

  // 3. Late beginAttachment -> rejected as stale, no .part file created
  const lateBegin = collector.handleComposerDraftFile(
    { action: 'beginAttachment', scopeKey: cidA, name: 'late-big.png', size: 2 * 1024 * 1024, text: '迟到大附件', updatedAt: staleInFlightTs },
    { agDir: appDataDir }
  );
  assert.equal(lateBegin.ok, false);
  assert.equal(lateBegin.error, 'stale');
  const scopeFolderA = path.join(appDataDir, 'composer_drafts_v1.json.data', cidA);
  assert.equal(fs.existsSync(scopeFolderA), false, 'Rejected beginAttachment must not create scope folder or .part file');

  // 4. finishAttachment with stale updatedAt -> rejected as stale & cleans up temp .part
  const freshNow = Date.now() + 50;
  const freshBegin = collector.handleComposerDraftFile(
    { action: 'beginAttachment', scopeKey: cidA, name: 'stale-finish.png', size: 128, text: '测试', updatedAt: freshNow },
    { agDir: appDataDir }
  );
  assert.equal(freshBegin.ok, true);
  const appended = collector.handleComposerDraftFile(
    { action: 'appendAttachment', scopeKey: cidA, token: freshBegin.token, offset: 0, data: new Uint8Array(128).fill(7) },
    { agDir: appDataDir }
  );
  assert.equal(appended.ok, true);
  const staleFinish = collector.handleComposerDraftFile(
    { action: 'finishAttachment', scopeKey: cidA, token: freshBegin.token, updatedAt: staleInFlightTs },
    { agDir: appDataDir }
  );
  assert.equal(staleFinish.ok, false);
  assert.equal(staleFinish.error, 'stale');
  assert.equal(collector.loadComposerDraftsStore(appDataDir).entries[cidA], undefined);
  assert.equal(fs.existsSync(scopeFolderA), false, 'Rejected finishAttachment must discard temp .part and remove empty folder');

  // 5. Genuine post-reclaim user edit (updatedAt > watermark) succeeds, while pre-reclaim late attach STILL rejected!
  const postEditTs = Date.now() + 100;
  const postEdit = collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: cidA, text: '清理后的全新用户输入', updatedAt: postEditTs },
    { agDir: appDataDir, nowMs: postEditTs }
  );
  assert.equal(postEdit.ok, true);
  assert.equal(postEdit.saved, true);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, postEditTs).entries[cidA]?.text, '清理后的全新用户输入');

  const zombieAttachAfterNewEdit = collector.handleComposerDraftFile(
    { action: 'attach', scopeKey: cidA, name: 'zombie-old.png', data: Buffer.alloc(512, 0x99), text: '旧文本', updatedAt: staleInFlightTs },
    { agDir: appDataDir }
  );
  assert.equal(zombieAttachAfterNewEdit.ok, false);
  assert.equal(zombieAttachAfterNewEdit.error, 'stale', 'Pre-reclaim attach must NEVER attach onto a newer post-reclaim draft');
  assert.equal(collector.loadComposerDraftsStore(appDataDir, postEditTs).entries[cidA]?.files, undefined);

  // 6. Clear-all watermark blocks even never-persisted scope with pre-clear updatedAt, and undo restore clears watermark!
  const clearAllRes = await scanner.reclaimComposerDrafts({ mode: 'all', confirmed: true });
  assert.equal(clearAllRes.ok, true);
  assert.ok(clearAllRes.txId);

  const lateNeverSaved = collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: cidNeverOnDisk, text: '清空前尚未落盘的迟到草稿', updatedAt: staleInFlightTs },
    { agDir: appDataDir }
  );
  assert.equal(lateNeverSaved.ok, true);
  assert.equal(lateNeverSaved.saved, false);
  assert.equal(lateNeverSaved.stale, true);
  assert.equal(collector.loadComposerDraftsStore(appDataDir).entries[cidNeverOnDisk], undefined);

  const restoredAll = await scanner.restoreReclaimedStorage(clearAllRes.txId);
  assert.equal(restoredAll.ok, true);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, postEditTs + 10).entries[cidB]?.text, '待保留草稿 B');

  // After undo restore clears watermark, a post-restore edit on cidB with timestamp newer than restored entry saves normally
  const postRestoreEditTs = tStart - 1000; // newer than cidB's restored updatedAt (tStart - 5000), earlier than clearAll time
  const editAfterUndo = collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: cidB, text: '撤销还原后的继续编辑', updatedAt: postRestoreEditTs },
    { agDir: appDataDir }
  );
  assert.equal(editAfterUndo.ok, true);
  assert.equal(editAfterUndo.saved, true);
  assert.equal(collector.loadComposerDraftsStore(appDataDir).entries[cidB]?.text, '撤销还原后的继续编辑');

  // 7. Regression: empty-disk target & partial-hit sessions reclaim MUST NOT crash on protectedLowerSet and MUST preserve vault backup + set watermark
  const emptyDel = collector.deleteComposerDraftScopesLocked({
    overridePathOrDir: appDataDir,
    mode: 'sessions',
    conversationIds: ['sess-empty-only-target']
  });
  assert.equal(emptyDel.ok, true, 'Empty-disk target delete must succeed without TypeError');
  assert.equal(emptyDel.removedCount, 0);
  const lateEmptyTargetSave = collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: 'sess-empty-only-target', text: '空目标迟到首次保存', updatedAt: staleInFlightTs },
    { agDir: appDataDir }
  );
  assert.equal(lateEmptyTargetSave.saved, false);
  assert.equal(lateEmptyTargetSave.stale, true);

  const cidPartialHit = 'sess-partial-hit-exists';
  const cidPartialMiss = 'sess-partial-hit-missing';
  await writeAgedFile(path.join(appDataDir, 'brain', cidPartialHit, 'transcript.jsonl'), '{"msg":"p"}\n', tStart);
  const partialTs = Date.now() + 200;
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidPartialHit, text: '部分命中受保险箱保护草稿', updatedAt: partialTs }, { agDir: appDataDir, nowMs: partialTs });
  const partialRes = await scanner.reclaimComposerDrafts({
    mode: 'sessions',
    conversationIds: [cidPartialHit, cidPartialMiss],
    confirmed: true
  });
  assert.equal(partialRes.ok, true, 'Partial-hit sessions reclaim must succeed without throwing or destroying vault');
  assert.equal(partialRes.removedCount, 1);
  assert.ok(partialRes.txId && partialRes.vaultBackedUp === true);
  const latePartialMissSave = collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: cidPartialMiss, text: '部分命中未落盘目标迟到保存', updatedAt: staleInFlightTs },
    { agDir: appDataDir }
  );
  assert.equal(latePartialMissSave.saved, false);
  assert.equal(latePartialMissSave.stale, true);
  const restoredPartial = await scanner.restoreReclaimedStorage(partialRes.txId);
  assert.equal(restoredPartial.ok, true);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, partialTs + 10).entries[cidPartialHit]?.text, '部分命中受保险箱保护草稿');

  // 8. Regression: reclaimComposerDrafts early-return on empty-disk target STILL records watermark against >1200ms first-save
  const cidEarlyEmpty = 'sess-reclaim-early-empty';
  const earlyEmptyRes = await scanner.reclaimComposerDrafts({
    mode: 'sessions',
    conversationIds: [cidEarlyEmpty],
    confirmed: true
  });
  assert.equal(earlyEmptyRes.ok, true);
  assert.equal(earlyEmptyRes.removedCount, 0);
  const lateEarlyEmpty = collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: cidEarlyEmpty, text: '提前返回后迟到的首次保存', updatedAt: staleInFlightTs },
    { agDir: appDataDir }
  );
  assert.equal(lateEarlyEmpty.saved, false);
  assert.equal(lateEarlyEmpty.stale, true);

  // 9. Regression: single-session restore after clearAll MUST NOT blow away clearAll watermark for OTHER deleted scopes!
  const cidIso1 = 'sess-wm-iso-1';
  const cidIso2 = 'sess-wm-iso-2';
  await writeAgedFile(path.join(appDataDir, 'brain', cidIso1, 'transcript.jsonl'), '{"msg":"1"}\n', tStart);
  await writeAgedFile(path.join(appDataDir, 'brain', cidIso2, 'transcript.jsonl'), '{"msg":"2"}\n', tStart);
  const isoTs = Date.now() + 300;
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidIso1, text: '隔离草稿 1', updatedAt: isoTs }, { agDir: appDataDir, nowMs: isoTs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidIso2, text: '隔离草稿 2', updatedAt: isoTs }, { agDir: appDataDir, nowMs: isoTs });
  const recIso1 = await scanner.reclaimComposerDrafts({ mode: 'sessions', conversationIds: [cidIso1], confirmed: true });
  assert.equal(recIso1.ok, true);
  const recIsoAll = await scanner.reclaimComposerDrafts({ mode: 'all', confirmed: true });
  assert.equal(recIsoAll.ok, true);
  // Restore ONLY recIso1 (mode: 'sessions'), NOT recIsoAll!
  const restoreIso1Only = await scanner.restoreReclaimedStorage(recIso1.txId);
  assert.equal(restoreIso1Only.ok, true);
  // Late zombie save for cidIso2 (deleted by clearAll) MUST STILL be rejected!
  const zombieIso2 = collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: cidIso2, text: '绝不能因还原其他会话而复活的草稿 2', updatedAt: staleInFlightTs },
    { agDir: appDataDir }
  );
  assert.equal(zombieIso2.saved, false);
  assert.equal(zombieIso2.stale, true);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, isoTs + 50).entries[cidIso2], undefined);

  // 10. Regression: future-skewed draft (+3min) cleared via mode:'all' MUST NOT poison clearAll watermark for normal post-clear edits!
  const skewAppDir = path.join(root, 'appdata_skew');
  const skewStateDir = path.join(root, 'state_skew');
  enableDraftAttachmentsInHome(skewAppDir);
  await writeAgedFile(path.join(skewAppDir, 'brain', 'sess-skew', 'transcript.jsonl'), '{"msg":"s"}\n', tStart);
  const skewNow = Date.now();
  collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: 'sess-skew', text: '时钟超前 3 分钟的旧草稿', updatedAt: skewNow + 3 * 60 * 1000 },
    { agDir: skewAppDir, nowMs: skewNow }
  );
  const skewScanner = storageStats.createSessionStorageScanner({ appDataDir: skewAppDir, stateDir: skewStateDir, persistThrottleMs: 0 });
  const skewClear = await skewScanner.reclaimComposerDrafts({ mode: 'all', confirmed: true });
  assert.equal(skewClear.ok, true);
  const postSkewNormalTs = Date.now() + 50;
  const postSkewNormal = collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: 'sess-normal-after-skew', text: '清空后正常会话新编辑必须成功', updatedAt: postSkewNormalTs },
    { agDir: skewAppDir, nowMs: postSkewNormalTs }
  );
  assert.equal(postSkewNormal.ok, true);
  assert.equal(postSkewNormal.saved, true);

  // 11. Regression: finishAttachment with forged newer request.updatedAt on a pre-reclaim upload & appendAttachment against stale watermark
  const preUploadTs = Date.now() + 100;
  const begStaleFinish = collector.handleComposerDraftFile(
    { action: 'beginAttachment', scopeKey: 'sess-skew-att', name: 'up.png', size: 64, text: 't', updatedAt: preUploadTs },
    { agDir: skewAppDir }
  );
  assert.equal(begStaleFinish.ok, true);
  // Append chunk before watermark
  const app1 = collector.handleComposerDraftFile(
    { action: 'appendAttachment', scopeKey: 'sess-skew-att', token: begStaleFinish.token, offset: 0, data: new Uint8Array(64).fill(1) },
    { agDir: skewAppDir }
  );
  assert.equal(app1.ok, true);
  // Record watermark newer than preUploadTs without cancelling (simulates race across different key/case or intent)
  collector.recordComposerDraftReclaimIntentWatermark({
    overridePathOrDir: skewAppDir,
    mode: 'sessions',
    conversationIds: ['sess-other-for-wm'],
    nowMs: preUploadTs + 500
  });
  const finOk = collector.handleComposerDraftFile(
    { action: 'finishAttachment', scopeKey: 'sess-skew-att', token: begStaleFinish.token, updatedAt: preUploadTs + 999 },
    { agDir: skewAppDir }
  );
  assert.equal(finOk.ok, true, 'Unrelated scope watermark must not block sess-skew-att finish');

  // 12. Regression: case-insensitive cancelDraftUploads & stale watermark across mixed-case custom scope keys
  const mixedScope = 'draft:new:MixedCaseProj';
  const mixedTs = Date.now() + 200;
  const begMixed = collector.handleComposerDraftFile(
    { action: 'beginAttachment', scopeKey: mixedScope, name: 'case-up.png', size: 128, text: 'mixed', updatedAt: mixedTs },
    { agDir: skewAppDir }
  );
  assert.equal(begMixed.ok, true);
  // Reclaim using lowercase variant -> MUST cancel the active upload & reject late append/finish!
  const recMixed = await skewScanner.reclaimComposerDrafts({
    mode: 'scopes',
    scopeKeys: [mixedScope.toLowerCase()],
    confirmed: true,
    nowMs: mixedTs + 500
  });
  assert.equal(recMixed.ok, true);
  const lateAppendMixed = collector.handleComposerDraftFile(
    { action: 'appendAttachment', scopeKey: mixedScope, token: begMixed.token, offset: 0, data: new Uint8Array(64).fill(2) },
    { agDir: skewAppDir }
  );
  assert.equal(lateAppendMixed.ok, false, 'Active upload must be cancelled even when reclaim scopeKey differs in casing');
  const lateReBeginMixed = collector.handleComposerDraftFile(
    { action: 'beginAttachment', scopeKey: mixedScope, name: 'case-up.png', size: 128, text: 'mixed', updatedAt: mixedTs },
    { agDir: skewAppDir }
  );
  assert.equal(lateReBeginMixed.ok, false);
  assert.equal(lateReBeginMixed.error, 'stale');
});

test('I/O efficiency cache: inspectComposerDraftsStorageSync caches disk walk with zero readFileSync/readdirSync on hits and immediately invalidates on mutations', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-cache-');
  const appDataDir = path.join(root, 'appdata');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);
  const cidA = 'sess-cache-a';
  const cidB = 'sess-cache-b';
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '缓存测试草稿 A', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftFile({ action: 'attach', scopeKey: cidA, name: 'pic.png', data: Buffer.alloc(4096, 0x22), text: '缓存测试草稿 A', updatedAt: nowMs - 1500 }, { agDir: appDataDir });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidB, text: '缓存测试草稿 B', updatedAt: nowMs - 1000 }, { agDir: appDataDir, nowMs });

  const origReadFileSync = fs.readFileSync;
  const origReaddirSync = fs.readdirSync;
  const normAppRoot = appDataDir.toLowerCase();
  let readFileCalls = 0;
  let readdirCalls = 0;

  fs.readFileSync = function wrappedReadFileSync(p, ...rest) {
    if (typeof p === 'string' && path.resolve(p).toLowerCase().startsWith(normAppRoot)) {
      readFileCalls += 1;
    }
    return origReadFileSync.call(this, p, ...rest);
  };
  fs.readdirSync = function wrappedReaddirSync(p, ...rest) {
    if (typeof p === 'string' && path.resolve(p).toLowerCase().startsWith(normAppRoot)) {
      readdirCalls += 1;
    }
    return origReaddirSync.call(this, p, ...rest);
  };
  t.after(() => {
    fs.readFileSync = origReadFileSync;
    fs.readdirSync = origReaddirSync;
  });

  // 1. Cold call performs disk read + traversal
  const first = collector.inspectComposerDraftsStorageSync({
    overridePathOrDir: appDataDir,
    activeSessionIds: new Set([cidA])
  });
  assert.ok(readFileCalls > 0, 'Cold inspect must read index/location from disk');
  assert.ok(readdirCalls > 0, 'Cold inspect must traverse .data/ directory');
  assert.equal(first.totalCount, 2);
  assert.equal(first.activeCount, 1);
  assert.equal(first.orphanCount, 1);
  assert.deepEqual(first.orphanScopeKeys, [cidB]);

  // 2. Warm call with same inputs hits cache with ZERO readFileSync & ZERO readdirSync
  readFileCalls = 0;
  readdirCalls = 0;
  const second = collector.inspectComposerDraftsStorageSync({
    overridePathOrDir: appDataDir,
    activeSessionIds: new Set([cidA])
  });
  assert.equal(readFileCalls, 0, 'Warm cache hit must perform 0 readFileSync calls');
  assert.equal(readdirCalls, 0, 'Warm cache hit must perform 0 readdirSync calls');
  assert.equal(second.bytes, first.bytes);
  assert.equal(second.dataDirBytes, first.dataDirBytes);
  assert.equal(second.orphanCount, 1);

  // 3. Warm call with DIFFERENT activeSessionIds still reuses disk snapshot (0 read/readdir) and recomputes classification dynamically!
  readFileCalls = 0;
  readdirCalls = 0;
  const third = collector.inspectComposerDraftsStorageSync({
    overridePathOrDir: appDataDir,
    activeSessionIds: new Set([cidA, cidB])
  });
  assert.equal(readFileCalls, 0, 'Different activeSessionIds must still reuse disk snapshot with 0 readFileSync');
  assert.equal(readdirCalls, 0, 'Different activeSessionIds must still reuse disk snapshot with 0 readdirSync');
  assert.equal(third.activeCount, 2);
  assert.equal(third.orphanCount, 0);
  // Mutating returned object must NOT corrupt internal cache
  third.orphanScopeKeys.push('mutated');
  const fourth = collector.inspectComposerDraftsStorageSync({
    overridePathOrDir: appDataDir,
    activeSessionIds: new Set([cidA, cidB])
  });
  assert.deepEqual(fourth.orphanScopeKeys, []);

  // 4. Write mutation immediately invalidates cache
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: 'sess-cache-c', text: '新增草稿 C', updatedAt: nowMs }, { agDir: appDataDir, nowMs });
  readFileCalls = 0;
  readdirCalls = 0;
  const afterWrite = collector.inspectComposerDraftsStorageSync({
    overridePathOrDir: appDataDir,
    activeSessionIds: new Set([cidA, cidB, 'sess-cache-c'])
  });
  assert.ok(readFileCalls > 0, 'Write must invalidate cache immediately');
  assert.equal(afterWrite.totalCount, 3);

  // 5. External out-of-band file creation in .data/ invalidates via directory stat signature
  const extOrphanDir = path.join(appDataDir, 'composer_drafts_v1.json.data', 'ext-orphan-scope');
  await writeAgedFile(path.join(extOrphanDir, 'draft-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.json'), 'z'.repeat(3072), nowMs + 2000);
  readFileCalls = 0;
  readdirCalls = 0;
  const afterExtWrite = collector.inspectComposerDraftsStorageSync({
    overridePathOrDir: appDataDir,
    activeSessionIds: new Set([cidA, cidB, 'sess-cache-c'])
  });
  assert.ok(readdirCalls > 0, 'Out-of-band .data/ directory mutation must invalidate cache via stat signature');
  assert.equal(afterExtWrite.unreferencedBytes, 3072);

  // 6. Delete mutation immediately invalidates cache
  const delRes = collector.deleteComposerDraftScopesLocked({
    overridePathOrDir: appDataDir,
    mode: 'sessions',
    conversationIds: [cidA],
    snapshotLimitBytes: 1024 * 1024
  });
  assert.equal(delRes.ok, true);
  readFileCalls = 0;
  readdirCalls = 0;
  const afterDel = collector.inspectComposerDraftsStorageSync({
    overridePathOrDir: appDataDir,
    activeSessionIds: new Set([cidA, cidB, 'sess-cache-c'])
  });
  assert.ok(readFileCalls > 0, 'Delete must invalidate cache immediately');
  assert.equal(afterDel.totalCount, 2);
  assert.equal(afterDel.attachmentCount, 0);

  // 7. Existing scope subfolder out-of-band file addition invalidates via subfolder stat signature
  const warmBeforeSub = collector.inspectComposerDraftsStorageSync({
    overridePathOrDir: appDataDir,
    activeSessionIds: new Set([cidA, cidB, 'sess-cache-c'])
  });
  assert.equal(warmBeforeSub.unreferencedBytes, 3072);
  await writeAgedFile(
    path.join(appDataDir, 'composer_drafts_v1.json.data', cidB, 'draft-cccccccccccccccccccccccccccccccc.json'),
    'q'.repeat(1024),
    nowMs + 4000
  );
  readFileCalls = 0;
  readdirCalls = 0;
  const afterSubMut = collector.inspectComposerDraftsStorageSync({
    overridePathOrDir: appDataDir,
    activeSessionIds: new Set([cidA, cidB, 'sess-cache-c'])
  });
  assert.ok(readdirCalls > 0, 'Out-of-band file inside existing scope subfolder must invalidate cache');
  assert.equal(afterSubMut.unreferencedBytes, 3072 + 1024);

  // 8. Custom drafts folder: cold inspect reads composer_drafts_v1.json only ONCE (no double read), and unmounting/deleting custom folder immediately invalidates warm cache!
  const customParent = path.join(root, 'custom_cache_parent');
  await fsp.mkdir(customParent, { recursive: true });
  const movedCustom = collector.moveComposerDrafts(customParent, { agDir: appDataDir });
  assert.equal(movedCustom.ok, true);

  let customIndexReads = 0;
  const prevWrappedRead = fs.readFileSync;
  fs.readFileSync = function countCustomIndexReads(p, ...rest) {
    if (typeof p === 'string' && path.basename(p) === 'composer_drafts_v1.json') {
      customIndexReads += 1;
    }
    return prevWrappedRead.call(this, p, ...rest);
  };
  try {
    const coldCustom = collector.inspectComposerDraftsStorageSync({
      overridePathOrDir: appDataDir,
      activeSessionIds: new Set([cidB, 'sess-cache-c'])
    });
    assert.equal(coldCustom.isCustom, true);
    assert.equal(coldCustom.unavailable, false);
    assert.equal(coldCustom.totalCount, 2);
    assert.equal(customIndexReads, 1, 'Custom folder cold inspect must read/parse composer_drafts_v1.json only once');

    // Warm hit on custom folder performs 0 index reads
    customIndexReads = 0;
    const warmCustom = collector.inspectComposerDraftsStorageSync({
      overridePathOrDir: appDataDir,
      activeSessionIds: new Set([cidB, 'sess-cache-c'])
    });
    assert.equal(customIndexReads, 0, 'Warm custom folder cache hit must perform 0 index reads');
    assert.equal(warmCustom.totalCount, 2);

    // Unmount/remove custom folder while cache is warm -> MUST immediately return unavailable: true, missingDir: true
    await fsp.rm(coldCustom.currentDir, { recursive: true, force: true });
    const afterUnmount = collector.inspectComposerDraftsStorageSync({
      overridePathOrDir: appDataDir,
      activeSessionIds: new Set([cidB, 'sess-cache-c'])
    });
    assert.equal(afterUnmount.unavailable, true);
    assert.equal(afterUnmount.missingDir, true);
    assert.equal(afterUnmount.isCustom, true);
  } finally {
    fs.readFileSync = prevWrappedRead;
  }
});

test('attachment capture concurrency: onComposerFiles / waitForComposerChips racing with external draft reclaim never resurrects or uploads after reclaim', async (t) => {
  const root = await createIsolatedTempRoot(t, 'acv-draft-file-race-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();

  enableDraftAttachmentsInHome(appDataDir);
  const cidA = 'sess-file-race-a';
  const cidB = 'sess-file-race-b';
  await writeAgedFile(path.join(appDataDir, 'brain', cidA, 'transcript.jsonl'), '{"msg":"a"}\n', nowMs);
  await writeAgedFile(path.join(appDataDir, 'brain', cidB, 'transcript.jsonl'), '{"msg":"b"}\n', nowMs);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '初始文本 A', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidB, text: '初始文本 B', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const { doc, win } = createMiniDom();
  const fakeLs = createFakeStorage();

  const composerBox = doc.createElement('div');
  composerBox.setAttribute('data-testid', 'agent-input-box');
  const editor = doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'textbox');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.textContent = '准备附带图片的草稿';
  composerBox.appendChild(editor);
  doc.body.appendChild(composerBox);

  const fileActions = [];
  let appendDelayMs = 0;
  let currentScope = cidA;

  const draftCtrl = AGComposerDrafts.createComposerDraftsController({
    document: doc,
    window: win,
    storage: fakeLs,
    enabled: true,
    enableScopePoll: false,
    policy: { includeAttachments: true, maxMiB: 20, maxAgeDays: 14, maxEntries: 50 },
    fileAcceptWaitMs: 120,
    fileAcceptSettleMs: 30,
    getScopeKey: () => currentScope,
    getDraftRemote: async (scopeKey) => collector.handleComposerDraftsAction({ action: 'get', scopeKey }, { agDir: appDataDir }),
    saveDraftRemote: async (scopeKey, text, updatedAt) => collector.handleComposerDraftsAction({ action: 'save', scopeKey, text, updatedAt }, { agDir: appDataDir }),
    deleteDraftRemote: async (scopeKey) => collector.handleComposerDraftsAction({ action: 'delete', scopeKey }, { agDir: appDataDir }),
    clearDraftsRemote: async () => collector.handleComposerDraftsAction({ action: 'clear' }, { agDir: appDataDir }),
    fileAction: async (req) => {
      fileActions.push({ action: req.action, scopeKey: req.scopeKey, name: req.name || '' });
      if (req.action === 'appendAttachment' && appendDelayMs > 0) {
        await new Promise((r) => setTimeout(r, appendDelayMs));
      }
      return collector.handleComposerDraftFile(req, { agDir: appDataDir });
    }
  });
  draftCtrl.start();
  draftCtrl.syncScope({ editorEl: editor });

  const makeMockFile = (name, size, fillByte = 0x31) => {
    const buf = new Uint8Array(size).fill(fillByte);
    return {
      name,
      size,
      type: 'image/png',
      webkitRelativePath: '',
      async arrayBuffer() { return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength); },
      slice(start, end) {
        const sub = buf.subarray(start, end);
        return {
          async arrayBuffer() { return sub.buffer.slice(sub.byteOffset, sub.byteOffset + sub.byteLength); }
        };
      }
    };
  };

  // Scenario 1: Drop file on cidA -> while waitForComposerChips is waiting, external reclaim fires for cidA -> chip renders late -> MUST NEVER upload!
  const fileSmall = makeMockFile('race-wait.png', 2048, 0x42);
  doc.dispatchEvent({
    type: 'drop',
    target: editor,
    isTrusted: true,
    dataTransfer: { files: [fileSmall] }
  });

  // External reclaim fires before chip settles
  const waiters1 = [];
  win.dispatchEvent({ type: 'ag:composer-drafts-will-reclaim', detail: { mode: 'sessions', scopeKeys: [cidA], waiters: waiters1 } });
  await Promise.all(waiters1);
  const rec1 = await scanner.reclaimComposerDrafts({ mode: 'sessions', conversationIds: [cidA], confirmed: true });
  assert.equal(rec1.ok, true);
  win.dispatchEvent({ type: 'ag:composer-drafts-changed', detail: { mode: 'sessions', scopeKeys: [cidA] } });

  // Host belatedly inserts the attachment chip after reclaim
  const lateChip = doc.createElement('div');
  lateChip.setAttribute('data-testid', 'input-attachment');
  lateChip.setAttribute('data-filename', 'race-wait.png');
  composerBox.appendChild(lateChip);

  await new Promise((r) => setTimeout(r, 170));
  assert.equal(fileActions.length, 0, 'Reclaim during waitForComposerChips MUST abort upload before any fileAction');
  assert.equal(collector.loadComposerDraftsStore(appDataDir).entries[cidA], undefined, 'Session A draft must stay deleted after chip wait race');
  lateChip.remove();

  // Scenario 2: Chunked >1MB upload in flight (beginAttachment -> slow appendAttachment) -> reclaim fires mid-upload -> aborts, cancels, NEVER finishes, no .part leftover!
  // First re-create draft on cidA post-reclaim
  const postRec1 = Date.now() + 50;
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '二次草稿 A', updatedAt: postRec1 }, { agDir: appDataDir, nowMs: postRec1 });
  appendDelayMs = 60;
  const fileLarge = makeMockFile('chunked-race.png', 1500 * 1024, 0x55);
  doc.dispatchEvent({
    type: 'drop',
    target: editor,
    isTrusted: true,
    dataTransfer: { files: [fileLarge] }
  });
  const chunkChip = doc.createElement('div');
  chunkChip.setAttribute('data-testid', 'input-attachment');
  chunkChip.setAttribute('data-filename', 'chunked-race.png');
  composerBox.appendChild(chunkChip);

  await waitUntil(() => fileActions.some((a) => a.action === 'beginAttachment' && a.scopeKey === cidA), 1000);
  const waiters2 = [];
  win.dispatchEvent({ type: 'ag:composer-drafts-will-reclaim', detail: { mode: 'sessions', scopeKeys: [cidA], waiters: waiters2 } });
  await Promise.all(waiters2);
  const rec2 = await scanner.reclaimComposerDrafts({ mode: 'sessions', conversationIds: [cidA], confirmed: true });
  assert.equal(rec2.ok, true);
  win.dispatchEvent({ type: 'ag:composer-drafts-changed', detail: { mode: 'sessions', scopeKeys: [cidA] } });

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(
    fileActions.some((a) => a.action === 'finishAttachment' && a.scopeKey === cidA),
    false,
    'In-flight chunked upload interrupted by reclaim MUST NEVER call finishAttachment'
  );
  assert.equal(collector.loadComposerDraftsStore(appDataDir).entries[cidA], undefined, 'Chunked upload race must NEVER resurrect cidA');
  assert.equal(fs.existsSync(path.join(appDataDir, 'composer_drafts_v1.json.data', cidA)), false, 'No residual .part folder may remain on disk');
  chunkChip.remove();

  // Scenario 3: Cross-session isolation — reclaiming cidB while cidA is waiting for chip MUST NOT abort cidA's legitimate upload!
  appendDelayMs = 0;
  fileActions.length = 0;
  const okFileA = makeMockFile('safe-a.png', 1024, 0x77);
  doc.dispatchEvent({
    type: 'drop',
    target: editor,
    isTrusted: true,
    dataTransfer: { files: [okFileA] }
  });
  // External reclaim targets ONLY cidB
  win.dispatchEvent({ type: 'ag:composer-drafts-will-reclaim', detail: { mode: 'sessions', scopeKeys: [cidB], waiters: [] } });
  const recB = await scanner.reclaimComposerDrafts({ mode: 'sessions', conversationIds: [cidB], confirmed: true });
  assert.equal(recB.ok, true);
  win.dispatchEvent({ type: 'ag:composer-drafts-changed', detail: { mode: 'sessions', scopeKeys: [cidB] } });

  const chipA = doc.createElement('div');
  chipA.setAttribute('data-testid', 'input-attachment');
  chipA.setAttribute('data-filename', 'safe-a.png');
  composerBox.appendChild(chipA);

  await waitUntil(() => fileActions.some((a) => a.action === 'attach' && a.scopeKey === cidA), 1000);
  await waitUntil(() => Boolean(collector.loadComposerDraftsStore(appDataDir).entries[cidA]?.files?.length === 1), 1000);
  assert.equal(collector.loadComposerDraftsStore(appDataDir).entries[cidB], undefined);

  draftCtrl.dispose();
});

test('split-pane & monitor-lock isolation: src/renderer/main.js live-session resolvers isolate locked monitor Session A from focused split-pane Session B and blank _new pane', async (t) => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');

  const extractFn = (source, signature) => {
    const start = source.indexOf(signature);
    assert.ok(start >= 0, `Could not find "${signature}" in src/renderer/main.js`);
    const braceStart = source.indexOf('{', source.indexOf(')', start));
    assert.ok(braceStart >= 0);
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let inLineComment = false;
    let inBlockComment = false;
    let escaped = false;
    for (let i = braceStart; i < source.length; i += 1) {
      const ch = source[i];
      const next = source[i + 1];
      if (inLineComment) {
        if (ch === '\n') inLineComment = false;
        continue;
      }
      if (inBlockComment) {
        if (ch === '*' && next === '/') { inBlockComment = false; i += 1; }
        continue;
      }
      if (escaped) { escaped = false; continue; }
      if (inSingle) { if (ch === '\\') escaped = true; else if (ch === "'") inSingle = false; continue; }
      if (inDouble) { if (ch === '\\') escaped = true; else if (ch === '"') inDouble = false; continue; }
      if (inTemplate) { if (ch === '\\') escaped = true; else if (ch === '`') inTemplate = false; continue; }
      if (ch === '/' && next === '/') { inLineComment = true; i += 1; continue; }
      if (ch === '/' && next === '*') { inBlockComment = true; i += 1; continue; }
      if (ch === "'") { inSingle = true; continue; }
      if (ch === '"') { inDouble = true; continue; }
      if (ch === '`') { inTemplate = true; continue; }
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) return source.slice(start, i + 1);
      }
    }
    throw new Error(`Unclosed function body for ${signature}`);
  };

  const fnNormSrc = extractFn(mainSrc, 'function normalizeStorageLiveSessionId(');
  const fnLiveSessSrc = extractFn(mainSrc, 'function resolveLiveStorageSessionId(');
  const fnLiveDraftSrc = extractFn(mainSrc, 'function resolveLiveStorageDraftScopeKey(');

  // Verify main.js actually wires these resolvers into createSessionStorageUiController
  assert.match(mainSrc, /getActiveConversationId:\s*resolveLiveStorageSessionId/);
  assert.match(mainSrc, /getCurrentSessionId:\s*resolveLiveStorageSessionId/);
  assert.match(mainSrc, /getActiveDraftScopeKey:\s*resolveLiveStorageDraftScopeKey/);

  const cidA = 'aaaaaaaa-0000-4000-8000-111111111111';
  const cidB = 'bbbbbbbb-0000-4000-8000-222222222222';
  const blankDraftScope = 'draft:new:pane-blank-main';

  const env = {
    state: { lockedSessionId: cidA, pinnedViewRoute: cidA, route: cidA },
    homeVisible: false,
    liveLayout: null,
    focusedConvEl: null,
    activeNavEl: null,
    draftsCtrl: null
  };

  const sandbox = {
    get state() { return env.state; },
    isHostHomePageVisible: () => env.homeVisible,
    parseConversationLayout: () => env.liveLayout,
    findVisibleFocusedConversationView: () => env.focusedConvEl,
    readExplicitDomSessionId: (el) => el?.getAttribute?.('data-session-id') || el?.getAttribute?.('data-ag-cascade-id') || '',
    document: {
      querySelector: (sel) => (sel.includes('.left-nav-item.active') ? env.activeNavEl : null)
    },
    get composerDraftsCtrl() { return env.draftsCtrl; }
  };

  const resolvers = vm.runInNewContext(
    `${fnNormSrc}\n${fnLiveSessSrc}\n${fnLiveDraftSrc}\n({ normalizeStorageLiveSessionId, resolveLiveStorageSessionId, resolveLiveStorageDraftScopeKey })`,
    sandbox
  );

  // 1. normalizeStorageLiveSessionId rejects pseudo/invalid IDs and accepts real session IDs
  for (const bad of ['', '   ', 'default', '_new', 'NEW', 'home', 'null', 'undefined', '.', '..', 'main-pane', 'pane-1', 'split-pane-2', `${cidA}+${cidB}`, '../escape', 'a/b', 'a?b', 'a b', 'x'.repeat(161)]) {
    assert.equal(resolvers.normalizeStorageLiveSessionId(bad), '', `Expected pseudo/invalid ID "${bad}" to normalize to empty string`);
  }
  assert.equal(resolvers.normalizeStorageLiveSessionId(cidB), cidB);

  // 2. Monitor locked on Session A + focused split-pane on Session B -> strictly resolves Session B
  const makeConvEl = (id) => ({ getAttribute: (k) => (k === 'data-session-id' ? id : null) });
  env.state = { lockedSessionId: cidA, pinnedViewRoute: cidA, route: cidA };
  env.homeVisible = false;
  env.liveLayout = { isMultiSession: true, focusedIsBlankPane: false, focusedPaneId: cidB, sideChat: { id: cidA } };
  env.focusedConvEl = makeConvEl(cidB);
  env.activeNavEl = makeConvEl(cidA);
  assert.equal(resolvers.resolveLiveStorageSessionId(), cidB, 'Focused split-pane B must override monitor lock on A');

  // Even when focusedConvEl is null, focusedPaneId B still overrides locked A (and ignores sidebar nav A in multi-session)
  env.focusedConvEl = null;
  assert.equal(resolvers.resolveLiveStorageSessionId(), cidB, 'liveLayout.focusedPaneId B must resolve even without focusedConvEl');

  // 3. Monitor locked on Session A + focused blank _new split pane -> strictly resolves '' (NEVER locked A!)
  env.liveLayout = { isMultiSession: true, focusedIsBlankPane: true, focusedPaneId: cidA, sideChat: { id: cidA } };
  env.focusedConvEl = makeConvEl(cidA);
  assert.equal(resolvers.resolveLiveStorageSessionId(), '', 'focusedIsBlankPane=true must return empty even when monitor is locked on A');

  env.liveLayout = { isMultiSession: true, focusedIsBlankPane: false, focusedPaneId: '', sideChat: { id: cidA } };
  env.focusedConvEl = makeConvEl('_new');
  assert.equal(resolvers.resolveLiveStorageSessionId(), '', 'Explicit _new conversation view must return empty');

  // No focused conv, no layout, monitor locked on A -> MUST NOT fall back to state.route (locked A)
  env.liveLayout = null;
  env.focusedConvEl = null;
  env.activeNavEl = null;
  assert.equal(resolvers.resolveLiveStorageSessionId(), '', 'Locked monitor state.route must NEVER bleed as live storage session');

  // Home page visible without focused conversation -> returns ''
  env.state = { lockedSessionId: '', pinnedViewRoute: '', route: cidA };
  env.homeVisible = true;
  assert.equal(resolvers.resolveLiveStorageSessionId(), '', 'Home page visible must return empty');
  env.homeVisible = false;

  // 4. resolveLiveStorageDraftScopeKey prefers getLiveScopeKey and guards scopePending
  env.draftsCtrl = { getLiveScopeKey: () => blankDraftScope, getStatus: () => ({ scopePending: false, activeScopeKey: cidA }) };
  assert.equal(resolvers.resolveLiveStorageDraftScopeKey(), blankDraftScope);
  env.draftsCtrl = { getStatus: () => ({ scopePending: true, activeScopeKey: cidA }) };
  assert.equal(resolvers.resolveLiveStorageDraftScopeKey(), '', 'Pending scope must return empty rather than stale activeScopeKey');
  env.draftsCtrl = { getStatus: () => ({ scopePending: false, activeScopeKey: cidB }) };
  assert.equal(resolvers.resolveLiveStorageDraftScopeKey(), cidB);

  // 5. End-to-end integration with real storageUi + real disk drafts: cleanup under monitor lock on A targets ONLY B or blank _new, NEVER A!
  const root = await createIsolatedTempRoot(t, 'acv-main-resolvers-e2e-');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'storage_state');
  const nowMs = Date.now();
  enableDraftAttachmentsInHome(appDataDir);
  await writeAgedFile(path.join(appDataDir, 'brain', cidA, 'transcript.jsonl'), '{"msg":"A"}\n', nowMs);
  await writeAgedFile(path.join(appDataDir, 'brain', cidB, 'transcript.jsonl'), '{"msg":"B"}\n', nowMs);
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidA, text: '被监控锁定的重要草稿 A', updatedAt: nowMs - 2000 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: cidB, text: '分屏聚焦会话 B 的草稿', updatedAt: nowMs - 1500 }, { agDir: appDataDir, nowMs });
  collector.handleComposerDraftsAction({ action: 'save', scopeKey: blankDraftScope, text: '空白新建窗格草稿', updatedAt: nowMs - 1000 }, { agDir: appDataDir, nowMs });

  const scanner = storageStats.createSessionStorageScanner({ appDataDir, stateDir, persistThrottleMs: 0 });
  const { doc, win } = createMiniDom();
  const headerHost = doc.createElement('header');
  headerHost.setAttribute('data-testid', 'conversation-header');
  doc.body.appendChild(headerHost);
  win.location.pathname = `/c/${cidA}+${cidB}`;
  win.location.search = `?focused=${cidB}`;

  env.state = { lockedSessionId: cidA, pinnedViewRoute: cidA, route: cidA };
  env.liveLayout = { isMultiSession: true, focusedIsBlankPane: false, focusedPaneId: cidB, sideChat: { id: cidA } };
  env.focusedConvEl = makeConvEl(cidB);
  env.draftsCtrl = { getLiveScopeKey: () => cidB };

  const storageCtrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    showTopbarPill: true,
    showSidebarBadges: false,
    getHeaderElement: () => headerHost,
    getActiveConversationId: resolvers.resolveLiveStorageSessionId,
    getCurrentSessionId: resolvers.resolveLiveStorageSessionId,
    getActiveDraftScopeKey: resolvers.resolveLiveStorageDraftScopeKey,
    fetchStorageStats: () => scanner.scanAllSessionsStorage({ nowMs }),
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.dispatchStorageCleanupAction({ action: 'restore', txId })
  });
  storageCtrl.start();
  await storageCtrl.refreshStatsFromProvider({ force: true });

  // Clean focused split-pane B -> deletes ONLY B, locked A stays intact
  const clearB = await storageCtrl.clearCurrentSessionDraft();
  assert.equal(clearB.ok, true);
  assert.deepEqual(clearB.removedScopeKeys, [cidB]);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidB], undefined);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '被监控锁定的重要草稿 A');

  // Switch focus to blank _new pane while monitor is STILL locked on A -> deletes ONLY blankDraftScope, locked A stays intact
  win.location.pathname = '/c/_new';
  win.location.search = '';
  env.liveLayout = { isMultiSession: true, focusedIsBlankPane: true, focusedPaneId: cidA, sideChat: { id: cidA } };
  env.focusedConvEl = makeConvEl('_new');
  env.draftsCtrl = { getLiveScopeKey: () => blankDraftScope };

  const clearBlank = await storageCtrl.clearCurrentSessionDraft();
  assert.equal(clearBlank.ok, true);
  assert.deepEqual(clearBlank.removedScopeKeys, [blankDraftScope]);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[blankDraftScope], undefined);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '被监控锁定的重要草稿 A');

  // Blank _new pane with no draft -> no-op, locked A stays intact!
  env.draftsCtrl = { getLiveScopeKey: () => '' };
  const clearEmptyBlank = await storageCtrl.clearCurrentSessionDraft();
  assert.equal(clearEmptyBlank.removedCount, 0);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '被监控锁定的重要草稿 A');

  // 6. Regression anti-bleed: Home "/" (non-/c/_new) when live resolver returns '' MUST NOT fall through to stale activeConversationId (cidA)!
  win.location.pathname = '/';
  win.location.search = '';
  env.homeVisible = true;
  env.liveLayout = null;
  env.focusedConvEl = null;
  env.draftsCtrl = { getLiveScopeKey: () => '' };
  storageCtrl.setActiveConversationId(cidA); // simulate stale cached activeConversationId from before switch
  const clearHomeNoBleed = await storageCtrl.clearCurrentSessionDraft();
  assert.equal(clearHomeNoBleed.removedCount, 0);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '被监控锁定的重要草稿 A', 'Home "/" must NEVER fall through to stale activeConversationId');
  env.homeVisible = false;

  // 7. Regression anti-bleed: split /c/A+_new without ?focused=, focused blank pane without session id attr -> MUST NOT fall through to slots[0] (cidA)!
  win.location.pathname = `/c/${cidA}+_new`;
  win.location.search = '';
  const blankSplitPaneEl = doc.createElement('div');
  blankSplitPaneEl.setAttribute('data-pane-id', 'pane-2');
  blankSplitPaneEl.setAttribute('data-focused', 'true');
  doc.body.appendChild(blankSplitPaneEl);
  const clearSplitBlankNoBleed = await storageCtrl.clearCurrentSessionDraft();
  assert.equal(clearSplitBlankNoBleed.removedCount, 0);
  assert.equal(collector.loadComposerDraftsStore(appDataDir, nowMs).entries[cidA]?.text, '被监控锁定的重要草稿 A', 'Split /c/A+_new focused blank pane must NEVER bleed into sibling Session A');
  blankSplitPaneEl.remove();

  // 8. Regression anti-bleed in main.js resolveLiveStorageSessionId:
  // (a) Host-native data-cascade-id="_new" or cidB MUST beat stale plugin data-ag-cascade-id=cidA on React DOM reuse
  const reusedDomElToNew = {
    getAttribute: (k) => (k === 'data-ag-cascade-id' ? cidA : (k === 'data-cascade-id' ? '_new' : null))
  };
  env.state = { lockedSessionId: cidA, pinnedViewRoute: cidA, route: cidA };
  env.liveLayout = { isMultiSession: false, focusedIsBlankPane: false, hasBlankSplitPane: true, panes: [], focusedPaneId: '', sideChat: { id: cidA } };
  env.focusedConvEl = reusedDomElToNew;
  assert.equal(resolvers.resolveLiveStorageSessionId(), '', 'Host-native _new attr must beat stale plugin data-ag-cascade-id A');

  // (b) Single-session live URL route (focusedPaneId = cidB) beats lagging old DOM attr (cidA) during transition
  env.liveLayout = { isMultiSession: false, focusedIsBlankPane: false, hasBlankSplitPane: false, panes: [cidB], focusedPaneId: cidB, sideChat: null };
  env.focusedConvEl = makeConvEl(cidA);
  assert.equal(resolvers.resolveLiveStorageSessionId(), cidB, 'Single-session live route B must beat lagging DOM attr A');

  // (c) Split layout with blank pane + focused empty view + sideChat A MUST NOT fall back to sideChat A
  env.liveLayout = { isMultiSession: true, focusedIsBlankPane: false, hasBlankSplitPane: true, panes: [cidA], focusedPaneId: cidA, sideChat: { id: cidA } };
  env.focusedConvEl = { getAttribute: () => null };
  assert.equal(resolvers.resolveLiveStorageSessionId(), '', 'Focused empty view inside split layout with blank pane must return empty, never sibling/sideChat A');

  storageCtrl.dispose();
});
