'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const batchEngine = require('../lib/meter-session-batch');
const batchUi = require('../src/renderer/session-batch-manager');

const {
  BATCH_META_FILENAME,
  SESSION_STATUS_STORE_FILENAME,
  issueBatchConfirmToken,
  scanDirectoryManifestSync,
  verifyDirectoryMatchesManifestSync,
  batchSetPinned,
  batchSetArchived,
  batchSetStatus,
  batchDeleteSessionsWithBackup,
  undoBatchTransaction,
  getSessionBatchState
} = batchEngine;

function createIsolatedBatchSandbox(t) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w12-pro1-batch-'));
  const stateDir = path.join(rootDir, 'plugin-state');
  const appDataDir = path.join(rootDir, 'mock-appdata');
  const statusStoreDir = path.join(rootDir, 'status-store');
  const statusStorePath = path.join(statusStoreDir, SESSION_STATUS_STORE_FILENAME);

  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(path.join(appDataDir, 'brain'), { recursive: true });
  fs.mkdirSync(statusStoreDir, { recursive: true });

  t.after(() => {
    try {
      fs.rmSync(rootDir, { recursive: true, force: true });
    } catch { }
  });

  return {
    rootDir,
    stateDir,
    appDataDir,
    statusStoreDir,
    statusStorePath,
    opts: {
      stateDir,
      appDataDir,
      statusStorePath,
      enforceSandbox: true
    }
  };
}

function seedMockSessionDir(sandbox, sessionId, payloadSeed) {
  const sessionDir = path.join(sandbox.appDataDir, 'brain', sessionId);
  const logsDir = path.join(sessionDir, '.system_generated', 'logs');
  const assetsDir = path.join(sessionDir, '.assets');
  const emptyDir = path.join(sessionDir, 'scratch', 'empty-slot');

  fs.mkdirSync(logsDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(emptyDir, { recursive: true });

  fs.writeFileSync(
    path.join(logsDir, 'transcript.jsonl'),
    `${JSON.stringify({ type: 'USER_INPUT', content: `seed:${sessionId}:${payloadSeed}` })}\n`,
    'utf8'
  );
  const binBuf = crypto.createHash('sha512').update(`${sessionId}|${payloadSeed}`, 'utf8').digest();
  fs.writeFileSync(path.join(assetsDir, 'blob.bin'), Buffer.concat([binBuf, Buffer.alloc(1024, 0x2a)]));

  const manifest = scanDirectoryManifestSync(sessionDir, fs);
  return { sessionDir, manifest };
}

function createPerfMockDomEnv(options = {}) {
  let rectCalls = 0;
  let rafIdSeq = 1;
  const rafQueue = new Map();
  let timerIdSeq = 1;
  const timerQueue = new Map();
  const winListeners = new Map();
  const docListeners = new Map();

  function parseSelector(selector) {
    return String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
  }

  function matchesSimple(el, part) {
    if (!el || el.nodeType !== 1) return false;
    if (part.startsWith('#')) {
      return el.id === part.slice(1);
    }
    if (part.startsWith('.')) {
      return el.className.split(/\s+/).includes(part.slice(1));
    }
    const attrExact = part.match(/^\[([^=\]]+)="([^"]*)"\]$/);
    if (attrExact) {
      return el.getAttribute(attrExact[1]) === attrExact[2];
    }
    const attrContains = part.match(/^\[([^=\]*~]+)\*="([^"]*)"(?:\s+i)?\]$/);
    if (attrContains) {
      const val = String(el.getAttribute(attrContains[1]) || '').toLowerCase();
      return val.includes(attrContains[2].toLowerCase());
    }
    const attrExists = part.match(/^\[([^=\]]+)\]$/);
    if (attrExists) {
      return el.getAttribute(attrExists[1]) !== null;
    }
    return el.tagName.toLowerCase() === part.toLowerCase();
  }

  function matches(el, selector) {
    const groups = parseSelector(selector);
    for (const grp of groups) {
      if (matchesSimple(el, grp)) {
        return true;
      }
      if (grp.includes(' ')) {
        const tokens = grp.split(/\s+/).filter(Boolean);
        const leaf = tokens[tokens.length - 1];
        if (!matchesSimple(el, leaf)) continue;
        let ancestor = el.parentNode;
        let idx = tokens.length - 2;
        while (ancestor && idx >= 0) {
          if (matchesSimple(ancestor, tokens[idx])) idx -= 1;
          ancestor = ancestor.parentNode;
        }
        if (idx < 0) return true;
      }
    }
    return false;
  }

  class MockElement {
    constructor(tagName, rect = null) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.id = '';
      this.className = '';
      this.textContent = '';
      this.innerHTML = '';
      this.value = '';
      this.hidden = false;
      this.disabled = false;
      this.style = {};
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
      this._rect = rect || { left: 0, top: 0, right: 300, bottom: 40, width: 300, height: 40 };
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get firstChild() {
      return this.children[0] || null;
    }

    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === 'id') this.id = val;
      if (k === 'class') this.className = val;
    }

    getAttribute(k) {
      if (k === 'id' && this.id) return this.id;
      if (k === 'class' && this.className) return this.className;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }

    removeAttribute(k) {
      this.attrs.delete(k);
      if (k === 'id') this.id = '';
      if (k === 'class') this.className = '';
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }

    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }

    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matches(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matches(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    dispatchEvent(ev) {
      const event = { target: this, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.propagationStopped = true; }, stopImmediatePropagation() { this.immediateStopped = true; }, ...ev };
      for (const fn of Array.from(this.listeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    }

    getBoundingClientRect() {
      rectCalls += 1;
      return { ...this._rect };
    }

    focus() {
      doc.activeElement = this;
    }

    click() {
      return this.dispatchEvent({ type: 'click' });
    }
  }

  let hitElement = null;

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) {
      return new MockElement(tag);
    },
    getElementById(id) {
      return this.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return this.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return this.documentElement.querySelectorAll(sel);
    },
    elementFromPoint() {
      return hitElement;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const event = {
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.immediateStopped = true; },
        ...ev
      };
      for (const fn of Array.from(docListeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    }
  };

  doc.documentElement = new MockElement('html');
  doc.head = new MockElement('head');
  doc.body = new MockElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.documentElement.clientWidth = options.innerWidth || 1280;
  doc.documentElement.clientHeight = options.innerHeight || 800;

  const win = {
    innerWidth: options.innerWidth || 1280,
    innerHeight: options.innerHeight || 800,
    document: doc,
    requestAnimationFrame(cb) {
      const id = rafIdSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, ms) {
      const id = timerIdSeq++;
      timerQueue.set(id, { cb, ms });
      return id;
    },
    clearTimeout(id) {
      timerQueue.delete(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const event = { ...ev };
      for (const fn of Array.from(winListeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    }
  };

  const sidebarList = new MockElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  doc.body.appendChild(sidebarList);

  const recentSection = new MockElement('div');
  recentSection.setAttribute('data-testid', 'ag-sidebar-recent-section');
  doc.body.appendChild(recentSection);

  const convView = new MockElement('div', { left: 260, top: 0, right: 1240, bottom: 800, width: 980, height: 800 });
  convView.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(convView);

  const composer = new MockElement('div', { left: 320, top: 650, right: 1180, bottom: 770, width: 860, height: 120 });
  composer.setAttribute('data-testid', 'chat-composer');
  doc.body.appendChild(composer);

  function addSidebarRow(sessionId, title = sessionId) {
    const row = new MockElement('div', { left: 10, top: 40, right: 240, bottom: 72, width: 230, height: 32 });
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', sessionId);
    row.textContent = title;
    sidebarList.appendChild(row);
    return row;
  }

  function addRecentRow(sessionId, title = sessionId) {
    const row = new MockElement('div', { left: 10, top: 40, right: 240, bottom: 72, width: 230, height: 32 });
    row.setAttribute('data-ag-recent-row', 'true');
    row.setAttribute('data-cascade-id', sessionId);
    row.textContent = title;
    recentSection.appendChild(row);
    return row;
  }

  return {
    doc,
    win,
    sidebarList,
    recentSection,
    convView,
    composer,
    addSidebarRow,
    addRecentRow,
    setHitElement(el) { hitElement = el; },
    getRectCallCount() { return rectCalls; },
    resetRectCallCount() { rectCalls = 0; },
    getPendingRafCount() { return rafQueue.size; },
    getPendingTimerCount() { return timerQueue.size; },
    getWinListenerCount(type) { return winListeners.get(type)?.size || 0; },
    flushOneRafFrame() {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) {
        cb(Date.now());
      }
      return entries.length;
    },
    flushAllTimers() {
      const entries = Array.from(timerQueue.entries());
      timerQueue.clear();
      for (const [, item] of entries) {
        item.cb();
      }
      return entries.length;
    }
  };
}

test('R12-01: 120Hz Ctrl 划选批量写 DOM 期间合并进单帧 rAF 定位，零同步 getBoundingClientRect 回流', () => {
  const env = createPerfMockDomEnv({ innerWidth: 1280, innerHeight: 800 });
  const rows = [];
  for (let i = 1; i <= 12; i += 1) {
    rows.push(env.addSidebarRow(`11111111-1111-4111-8111-${String(i).padStart(12, '0')}`, `Session ${i}`));
  }

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async () => ({ ok: true, transactions: [] })
  });
  ctrl.start();
  env.resetRectCallCount();

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });
  env.setHitElement(rows[0]);
  env.doc.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 50, clientY: 50, target: rows[0] });

  for (let i = 1; i < rows.length; i += 1) {
    env.setHitElement(rows[i]);
    env.doc.dispatchEvent({
      type: 'pointermove',
      ctrlKey: true,
      buttons: 0,
      clientX: 50,
      clientY: 50 + i * 24,
      target: rows[i]
    });
  }

  assert.equal(ctrl.getSelectedIds().length, 12);
  assert.equal(env.getRectCallCount(), 0);
  assert.equal(env.getPendingRafCount(), 1);
  assert.equal(ctrl.getStats().hasPendingDockPosition, true);

  const ran = env.flushOneRafFrame();
  assert.equal(ran, 1);
  assert.ok(env.getRectCallCount() > 0);
  assert.equal(env.getPendingRafCount(), 0);

  const dockEl = env.doc.querySelector('[data-testid="ag-batch-action-dock"]');
  assert.ok(dockEl);
  assert.equal(dockEl.style.left, '750px');
  assert.equal(dockEl.style.bottom, '164px');

  ctrl.dispose();
});

test('R12-01: 操作坞显示期间挂载防抖 window resize 监听，退出多选或 dispose 时彻底解绑', () => {
  const env = createPerfMockDomEnv({ innerWidth: 1280, innerHeight: 800 });
  const rowA = env.addSidebarRow('22222222-2222-4222-8222-000000000001', 'Alpha');

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async () => ({ ok: true, transactions: [] })
  });
  ctrl.start();
  assert.equal(env.getWinListenerCount('resize'), 0);

  ctrl.enterSelectionMode();
  ctrl.selectSession(rowA.getAttribute('data-cascade-id'));
  assert.equal(env.getWinListenerCount('resize'), 1);
  assert.equal(ctrl.getStats().dockResizeListening, true);

  env.flushOneRafFrame();
  env.resetRectCallCount();

  env.win.innerWidth = 960;
  env.convView._rect = { left: 200, top: 0, right: 920, bottom: 800, width: 720, height: 800 };
  for (let i = 0; i < 5; i += 1) {
    env.win.dispatchEvent({ type: 'resize' });
  }
  assert.equal(env.getRectCallCount(), 0);
  assert.equal(env.getPendingTimerCount(), 1);

  env.flushAllTimers();
  assert.equal(env.getRectCallCount(), 0);
  assert.equal(env.getPendingRafCount(), 1);

  env.flushOneRafFrame();
  assert.ok(env.getRectCallCount() > 0);
  const dockEl = env.doc.querySelector('[data-testid="ag-batch-action-dock"]');
  assert.equal(dockEl.style.left, '560px');

  ctrl.exitSelectionMode();
  assert.equal(env.getWinListenerCount('resize'), 0);
  assert.equal(ctrl.getStats().dockResizeListening, false);

  ctrl.selectSession(rowA.getAttribute('data-cascade-id'));
  assert.equal(env.getWinListenerCount('resize'), 1);
  env.win.dispatchEvent({ type: 'resize' });
  ctrl.dispose();
  assert.equal(env.getWinListenerCount('resize'), 0);
  assert.equal(env.getPendingTimerCount(), 0);
  assert.equal(env.getPendingRafCount(), 0);
});

test('R12-01: 最近会话行 data-ag-recent-row 支持划选且 ag-sidebar-recent-section 同步禁用文本选中', () => {
  const env = createPerfMockDomEnv();
  const r1 = env.addRecentRow('33333333-3333-4333-8333-000000000001', 'Recent 1');
  const r2 = env.addRecentRow('33333333-3333-4333-8333-000000000002', 'Recent 2');
  const directRecentNodeWithoutClosest = {
    nodeType: 1,
    hidden: false,
    style: {},
    getAttribute(k) {
      if (k === 'data-ag-recent-row') return 'true';
      if (k === 'data-cascade-id') return '33333333-3333-4333-8333-000000000003';
      return null;
    }
  };

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async () => ({ ok: true, transactions: [] })
  });
  ctrl.start();

  env.setHitElement(r1);
  env.doc.dispatchEvent({ type: 'pointerdown', button: 0, ctrlKey: true, target: r1 });
  assert.equal(env.recentSection.getAttribute('data-ag-batch-sweeping'), 'true');
  assert.deepEqual(ctrl.getSelectedIds(), ['33333333-3333-4333-8333-000000000001']);

  env.setHitElement(r2);
  env.doc.dispatchEvent({ type: 'pointermove', buttons: 1, ctrlKey: true, clientX: 40, clientY: 60, target: r2 });
  env.setHitElement(directRecentNodeWithoutClosest);
  env.doc.dispatchEvent({
    type: 'pointermove',
    buttons: 1,
    ctrlKey: true,
    clientX: 40,
    clientY: 90,
    target: directRecentNodeWithoutClosest
  });

  assert.deepEqual(ctrl.getSelectedIds(), [
    '33333333-3333-4333-8333-000000000001',
    '33333333-3333-4333-8333-000000000002',
    '33333333-3333-4333-8333-000000000003'
  ]);

  env.doc.dispatchEvent({ type: 'pointerup' });
  assert.equal(env.recentSection.getAttribute('data-ag-batch-sweeping'), null);

  ctrl.dispose();
});

test('R12-01: executeHandoffBriefBatch 剪贴板写入失败时不弹假成功，改为警告并引导手动复制', async () => {
  const env = createPerfMockDomEnv();
  const sid = '44444444-4444-4444-8444-000000000001';
  env.addSidebarRow(sid, 'Handoff Target');

  const feedbacks = [];
  let clipboardMode = 'false';

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    writeClipboard: async () => {
      if (clipboardMode === 'throw') throw new Error('clipboard permission denied');
      return clipboardMode === 'ok';
    },
    onFeedback: (fb) => feedbacks.push(fb),
    invokeBatchAction: async (payload) => {
      if (payload.action === 'handoff_brief') {
        return { ok: true, sessionCount: 1, markdown: '# Brief\n- item 1' };
      }
      return { ok: true };
    }
  });
  ctrl.start();
  ctrl.enterSelectionMode();
  ctrl.selectSession(sid);

  const resFalse = await ctrl.executeHandoffBriefBatch();
  assert.equal(resFalse.clipboardOk, false);
  assert.equal(resFalse.manualCopyRequired, true);
  assert.equal(ctrl.getLastHandoffBrief().markdown, '# Brief\n- item 1');
  assert.equal(feedbacks[0].tone, 'warn');
  assert.doesNotMatch(feedbacks[0].message, /已复制/);
  assert.match(feedbacks[0].message, /未写入剪贴板/);
  assert.match(feedbacks[0].message, /手动复制/);

  clipboardMode = 'throw';
  ctrl.setLang('en');
  const resThrow = await ctrl.executeHandoffBriefBatch();
  assert.equal(resThrow.clipboardOk, false);
  assert.equal(resThrow.manualCopyRequired, true);
  assert.equal(feedbacks[1].tone, 'warn');
  assert.doesNotMatch(feedbacks[1].message, /^Copied/i);
  assert.match(feedbacks[1].message, /clipboard write failed/i);
  assert.match(feedbacks[1].message, /copy manually/i);

  clipboardMode = 'ok';
  ctrl.setLang('zh-CN');
  const resOk = await ctrl.executeHandoffBriefBatch();
  assert.equal(resOk.clipboardOk, true);
  assert.equal(feedbacks[2].tone, 'ok');
  assert.match(feedbacks[2].message, /已复制/);

  ctrl.dispose();
});

test('R12-02: batchDeleteSessionsWithBackup 中途遇 EBUSY/EPERM 自动从备份无损还原已删目录', (t) => {
  for (const errCode of ['EBUSY', 'EPERM']) {
    const sandbox = createIsolatedBatchSandbox(t);
    const sid1 = '55555555-5555-4555-8555-000000000001';
    const sid2 = '55555555-5555-4555-8555-000000000002';
    const sid3 = '55555555-5555-4555-8555-000000000003';
    const s1 = seedMockSessionDir(sandbox, sid1, `s1-${errCode}`);
    const s2 = seedMockSessionDir(sandbox, sid2, `s2-${errCode}`);
    const s3 = seedMockSessionDir(sandbox, sid3, `s3-${errCode}`);

    batchSetPinned({ sessionIds: [sid1, sid2], pinned: true }, sandbox.opts);

    const token = issueBatchConfirmToken({ action: 'delete', sessionIds: [sid1, sid2, sid3] });
    const failingFs = Object.create(fs);
    failingFs.rmSync = (targetPath, rmOpts) => {
      if (path.resolve(targetPath) === path.resolve(s2.sessionDir)) {
        const err = new Error(`${errCode}: resource busy or locked, rmdir '${targetPath}'`);
        err.code = errCode;
        throw err;
      }
      return fs.rmSync(targetPath, rmOpts);
    };

    const res = batchDeleteSessionsWithBackup(
      { sessionIds: [sid1, sid2, sid3], confirmed: true, confirmToken: token },
      { ...sandbox.opts, fs: failingFs }
    );

    assert.equal(res.ok, false);
    assert.equal(res.code, errCode);
    assert.equal(res.rolledBack, true);
    assert.equal(res.failedSessionId, sid2);
    assert.deepEqual(res.rolledBackSessionIds, [sid1]);
    assert.equal(res.rescueTransactionSaved, false);

    verifyDirectoryMatchesManifestSync(s1.sessionDir, s1.manifest, fs);
    verifyDirectoryMatchesManifestSync(s2.sessionDir, s2.manifest, fs);
    verifyDirectoryMatchesManifestSync(s3.sessionDir, s3.manifest, fs);

    const stateAfter = getSessionBatchState(sandbox.opts);
    assert.equal(stateAfter.sessions[sid1]?.pinned, true);
    assert.equal(stateAfter.sessions[sid2]?.pinned, true);
  }
});

test('R12-02: batchSetArchived(cleanup:true) 中途遇 EBUSY 自动无损还原已删目录', (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const sid1 = '66666666-6666-4666-8666-000000000001';
  const sid2 = '66666666-6666-4666-8666-000000000002';
  const s1 = seedMockSessionDir(sandbox, sid1, 'arch-1');
  const s2 = seedMockSessionDir(sandbox, sid2, 'arch-2');

  const token = issueBatchConfirmToken({ action: 'archive_cleanup', sessionIds: [sid1, sid2] });
  const failingFs = Object.create(fs);
  failingFs.rmSync = (targetPath, rmOpts) => {
    if (path.resolve(targetPath) === path.resolve(s2.sessionDir)) {
      const err = new Error(`EBUSY: handle locked '${targetPath}'`);
      err.code = 'EBUSY';
      throw err;
    }
    return fs.rmSync(targetPath, rmOpts);
  };

  const res = batchSetArchived(
    { sessionIds: [sid1, sid2], archived: true, cleanup: true, confirmed: true, confirmToken: token },
    { ...sandbox.opts, fs: failingFs }
  );

  assert.equal(res.ok, false);
  assert.equal(res.code, 'EBUSY');
  assert.equal(res.rolledBack, true);
  assert.deepEqual(res.rolledBackSessionIds, [sid1]);

  verifyDirectoryMatchesManifestSync(s1.sessionDir, s1.manifest, fs);
  verifyDirectoryMatchesManifestSync(s2.sessionDir, s2.manifest, fs);

  const stateAfter = getSessionBatchState(sandbox.opts);
  assert.equal(Boolean(stateAfter.sessions[sid1]?.archived), false);
  assert.equal(Boolean(stateAfter.sessions[sid2]?.archived), false);
});

test('R12-02: 删除中途失败且部分还原仍失败时强制落盘抢救事务记录，后续可一键撤销全量恢复', (t) => {
  for (const mode of ['delete', 'archive_cleanup']) {
    const sandbox = createIsolatedBatchSandbox(t);
    const sid1 = '77777777-7777-4777-8777-000000000001';
    const sid2 = '77777777-7777-4777-8777-000000000002';
    const s1 = seedMockSessionDir(sandbox, sid1, `rescue-1-${mode}`);
    const s2 = seedMockSessionDir(sandbox, sid2, `rescue-2-${mode}`);

    const token = issueBatchConfirmToken({ action: mode, sessionIds: [sid1, sid2] });
    const failingFs = Object.create(fs);
    failingFs.rmSync = (targetPath, rmOpts) => {
      if (path.resolve(targetPath) === path.resolve(s2.sessionDir)) {
        const err = new Error(`EPERM: operation not permitted '${targetPath}'`);
        err.code = 'EPERM';
        throw err;
      }
      return fs.rmSync(targetPath, rmOpts);
    };

    const faultHook = (ctx) => {
      if (ctx.phase === 'before_rollback_session' && ctx.sessionId === sid1) {
        const err = new Error('EBUSY: rollback rename blocked');
        err.code = 'EBUSY';
        throw err;
      }
    };

    const res = mode === 'delete'
      ? batchDeleteSessionsWithBackup(
        { sessionIds: [sid1, sid2], confirmed: true, confirmToken: token },
        { ...sandbox.opts, fs: failingFs, faultHook }
      )
      : batchSetArchived(
        { sessionIds: [sid1, sid2], archived: true, cleanup: true, confirmed: true, confirmToken: token },
        { ...sandbox.opts, fs: failingFs, faultHook }
      );

    assert.equal(res.ok, false);
    assert.equal(res.rolledBack, false);
    assert.equal(res.rescueTransactionSaved, true);
    assert.ok(Array.isArray(res.rollbackErrors) && res.rollbackErrors.length === 1);
    assert.equal(res.rollbackErrors[0].sessionId, sid1);
    assert.equal(fs.existsSync(s1.sessionDir), false);

    const metaPath = path.join(sandbox.stateDir, BATCH_META_FILENAME);
    const persistedMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const rescueTx = persistedMeta.transactions.find((item) => item.txId === res.txId);
    assert.ok(rescueTx);
    assert.equal(rescueTx.undoneAt, null);
    assert.equal(rescueTx.rescueTransaction, true);
    assert.equal(rescueTx.partialFailure, true);

    const undoRes = undoBatchTransaction(res.txId, sandbox.opts);
    assert.equal(undoRes.ok, true);
    verifyDirectoryMatchesManifestSync(s1.sessionDir, s1.manifest, fs);
    verifyDirectoryMatchesManifestSync(s2.sessionDir, s2.manifest, fs);

    const metaAfterUndo = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const updatedTx = metaAfterUndo.transactions.find((item) => item.txId === res.txId);
    assert.ok(updatedTx && typeof updatedTx.undoneAt === 'string');
  }
});

test('R12-02: 批量元数据与会话状态存储提交接入磁盘级锁并合并最新非冲突键', (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const sidA = '88888888-8888-4888-8888-000000000001';
  const sidB = '88888888-8888-4888-8888-000000000002';

  const resA = batchSetStatus(
    { sessionIds: [sidA], status: 'in_progress' },
    {
      ...sandbox.opts,
      faultHook: (ctx) => {
        if (ctx.phase === 'before_commit_meta') {
          batchSetStatus({ sessionIds: [sidB], status: 'completed' }, sandbox.opts);
        }
      }
    }
  );
  assert.equal(resA.ok, true);

  const metaDoc = JSON.parse(fs.readFileSync(path.join(sandbox.stateDir, BATCH_META_FILENAME), 'utf8'));
  assert.equal(metaDoc.sessions[sidA]?.status, 'in_progress');
  assert.equal(metaDoc.sessions[sidB]?.status, 'completed');
  assert.ok(metaDoc.transactions.some((item) => item.txId === resA.txId));
  assert.equal(metaDoc.transactions.length, 2);

  const statusDoc = JSON.parse(fs.readFileSync(sandbox.statusStorePath, 'utf8'));
  assert.equal(statusDoc.entries[sidA]?.status, 'in_progress');
  assert.equal(statusDoc.entries[sidB]?.status, 'completed');

  const undoRes = undoBatchTransaction(resA.txId, sandbox.opts);
  assert.equal(undoRes.ok, true);

  const statusAfterUndo = JSON.parse(fs.readFileSync(sandbox.statusStorePath, 'utf8'));
  assert.equal(statusAfterUndo.entries[sidA], undefined);
  assert.equal(statusAfterUndo.entries[sidB]?.status, 'completed');
});

test('R12-02: 多子进程并发读写 session_batch_meta 与 session_status 零覆盖且无锁残留', async (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const workerCount = 6;
  const modulePath = path.resolve(__dirname, '..', 'lib', 'meter-session-batch.js');

  const workerScript = `
    const { batchSetPinned, batchSetStatus } = require(${JSON.stringify(modulePath)});
    const sid = process.env.W12_SID;
    const status = process.env.W12_STATUS;
    const opts = {
      stateDir: process.env.W12_STATE_DIR,
      appDataDir: process.env.W12_APPDATA_DIR,
      statusStorePath: process.env.W12_STATUS_PATH,
      enforceSandbox: true
    };
    const r1 = batchSetPinned({ sessionIds: [sid], pinned: true }, opts);
    if (!r1.ok) { console.error(r1); process.exit(2); }
    const r2 = batchSetStatus({ sessionIds: [sid], status }, opts);
    if (!r2.ok) { console.error(r2); process.exit(3); }
  `;

  const statuses = ['draft', 'todo', 'in_progress', 'in_review', 'completed', 'shipped'];
  const sids = [];
  const children = [];

  for (let i = 0; i < workerCount; i += 1) {
    const sid = `99999999-9999-4999-8999-${String(i + 1).padStart(12, '0')}`;
    sids.push(sid);
    children.push(new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['-e', workerScript], {
        env: {
          ...process.env,
          AG_METER_TEST_MODE: '1',
          W12_SID: sid,
          W12_STATUS: statuses[i],
          W12_STATE_DIR: sandbox.stateDir,
          W12_APPDATA_DIR: sandbox.appDataDir,
          W12_STATUS_PATH: sandbox.statusStorePath
        },
        stdio: ['ignore', 'pipe', 'pipe']
      });
      let stderr = '';
      child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stderr, sid }));
    }));
  }

  const results = await Promise.all(children);
  for (const r of results) {
    assert.equal(r.code, 0, `worker ${r.sid} failed: ${r.stderr}`);
  }

  const metaPath = path.join(sandbox.stateDir, BATCH_META_FILENAME);
  const metaDoc = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const statusDoc = JSON.parse(fs.readFileSync(sandbox.statusStorePath, 'utf8'));

  for (let i = 0; i < workerCount; i += 1) {
    const sid = sids[i];
    assert.equal(metaDoc.sessions[sid]?.pinned, true);
    assert.equal(metaDoc.sessions[sid]?.status, statuses[i]);
    assert.equal(statusDoc.entries[sid]?.status, statuses[i]);
  }
  assert.equal(metaDoc.transactions.length, workerCount * 2);
  assert.equal(fs.existsSync(`${metaPath}.lock`), false);
  assert.equal(fs.existsSync(`${sandbox.statusStorePath}.lock`), false);
});
