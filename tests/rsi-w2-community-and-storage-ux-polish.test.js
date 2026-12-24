'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const storageUi = require(path.join(ROOT, 'src/renderer/session-storage-ui.js'));
const batchUi = require(path.join(ROOT, 'src/renderer/session-batch-manager.js'));
const communityUi = require(path.join(ROOT, 'src/renderer/community-lounge.js'));

function createMockDomEnv({ innerWidth = 1280, innerHeight = 800 } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let activeElement = null;
  let rafSeq = 0;
  const activeRafCallbacks = new Map();
  let rafRequestCount = 0;
  let rafCancelCount = 0;

  function matchesSimpleSelector(el, selector) {
    if (!el || el.nodeType !== 1) return false;
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const raw of parts) {
      const token = raw.split(/\s+/).pop();
      if (!token) continue;
      if (token.startsWith('#')) {
        if (el.id === token.slice(1)) return true;
      } else if (token.startsWith('.')) {
        const clsList = String(el.className || '').split(/\s+/).filter(Boolean);
        if (clsList.includes(token.slice(1))) return true;
      } else if (token.startsWith('[')) {
        const m = token.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) {
          const val = el.getAttribute(m[1]);
          if (m[2] !== undefined ? val === m[2] : val !== null) return true;
        }
      } else {
        const attrMatch = token.match(/^([a-z0-9_-]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/i);
        if (attrMatch) {
          const tagOk = !attrMatch[1] || el.tagName.toLowerCase() === attrMatch[1].toLowerCase();
          const val = el.getAttribute(attrMatch[2]);
          const attrOk = attrMatch[3] !== undefined ? val === attrMatch[3] : val !== null;
          if (tagOk && attrOk) return true;
        } else if (el.tagName.toLowerCase() === token.toLowerCase()) {
          return true;
        }
      }
    }
    return false;
  }

  class MockElement {
    constructor(tagName) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.id = '';
      this.className = '';
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.checked = false;
      this.type = '';
      this.placeholder = '';
      this._textContent = '';
      this._innerHTML = '';
      this.listeners = new Map();
      this._animations = [];
      this.scrollTop = 0;
      this.scrollHeight = 400;
      this.clientHeight = 200;
      const styleBacking = {};
      this.style = new Proxy(styleBacking, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => { target[k] = String(v); };
          if (prop === 'removeProperty') return (k) => { delete target[k]; };
          if (prop === 'getPropertyValue') return (k) => String(target[k] ?? '');
          return target[prop] ?? '';
        },
        set(target, prop, val) {
          target[prop] = val;
          return true;
        }
      });
      this.classList = {
        add: (...names) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          names.forEach((n) => set.add(n));
          this.className = Array.from(set).join(' ');
        },
        remove: (...names) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          names.forEach((n) => set.delete(n));
          this.className = Array.from(set).join(' ');
        },
        toggle: (name, force) => {
          const has = this.classList.contains(name);
          const next = force === undefined ? !has : Boolean(force);
          if (next) this.classList.add(name);
          else this.classList.remove(name);
          return next;
        },
        contains: (name) => String(this.className || '').split(/\s+/).includes(name)
      };
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    get firstChild() {
      return this.children[0] || null;
    }

    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }

    get nextElementSibling() {
      return this.nextSibling;
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }

    set textContent(val) {
      this._textContent = String(val ?? '');
      this.children = [];
    }

    get innerHTML() {
      return this._innerHTML;
    }

    set innerHTML(val) {
      this._innerHTML = String(val ?? '');
      this.children = [];
      if (this._innerHTML.includes('<span>')) {
        const sp = doc.createElement('span');
        const m = this._innerHTML.match(/<span[^>]*data-role="label"[^>]*>([^<]*)<\/span>/);
        if (m) {
          sp.setAttribute('data-role', 'label');
          sp._textContent = m[1];
        }
        this.appendChild(sp);
      }
      if (this._innerHTML.includes('ag-topbar-storage-text')) {
        const sp = doc.createElement('span');
        sp.className = 'ag-topbar-storage-text';
        this.appendChild(sp);
      }
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      this.attributes.set(key, val);
    }

    getAttribute(k) {
      const key = String(k);
      if (key === 'id') return this.id || null;
      if (key === 'class') return this.className || null;
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    removeAttribute(k) {
      const key = String(k);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
      this.attributes.delete(key);
    }

    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const sub of child.children.slice()) this.appendChild(sub);
        return child;
      }
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }

    insertBefore(child, refNode) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const sub of child.children.slice()) this.insertBefore(sub, refNode);
        return child;
      }
      if (child.parentElement) child.remove();
      child.parentElement = this;
      const idx = refNode ? this.children.indexOf(refNode) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }

    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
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
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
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
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSimpleSelector(ch, selector)) out.push(ch);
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
      const evt = ev || {};
      evt.target = evt.target || this;
      evt.preventDefault = evt.preventDefault || (() => { evt.defaultPrevented = true; });
      evt.stopPropagation = evt.stopPropagation || (() => { evt.propagationStopped = true; });
      evt.stopImmediatePropagation = evt.stopImmediatePropagation || (() => { evt.propagationStopped = true; });
      const list = Array.from(this.listeners.get(evt.type) || []);
      for (const fn of list) fn(evt);
      return !evt.defaultPrevented;
    }

    click() {
      this.dispatchEvent({ type: 'click', target: this });
    }

    focus() {
      activeElement = this;
    }

    getBoundingClientRect() {
      return { left: 100, top: 40, right: 320, bottom: 72, width: 220, height: 32 };
    }

    getAnimations() {
      return this._animations;
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    get activeElement() {
      return activeElement || doc.body;
    },
    set activeElement(el) {
      activeElement = el;
    },
    createElement(tag) {
      return new MockElement(tag);
    },
    createElementNS(_ns, tag) {
      return new MockElement(tag);
    },
    createDocumentFragment() {
      const frag = new MockElement('#fragment');
      frag.nodeType = 11;
      return frag;
    },
    createTextNode(text) {
      const node = new MockElement('#text');
      node.nodeType = 3;
      node._textContent = String(text ?? '');
      return node;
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
    addEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      docListeners.get(key)?.delete(fn);
    },
    dispatchEvent(ev) {
      const evt = {
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.propagationStopped = true; },
        ...ev
      };
      for (const phase of [true, false]) {
        const key = `${evt.type}:${phase}`;
        const fns = Array.from(docListeners.get(key) || []);
        for (const fn of fns) {
          fn(evt);
          if (evt.propagationStopped) return evt;
        }
      }
      return evt;
    }
  };

  doc.documentElement = new MockElement('html');
  doc.head = new MockElement('head');
  doc.body = new MockElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.documentElement.clientWidth = innerWidth;
  doc.documentElement.clientHeight = innerHeight;

  const win = {
    innerWidth,
    innerHeight,
    screenX: 0,
    screenY: 0,
    document: doc,
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', clipboard: { writeText: async () => {} } },
    addEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      if (!winListeners.has(key)) winListeners.set(key, new Set());
      winListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      winListeners.get(key)?.delete(fn);
    },
    requestAnimationFrame(cb) {
      rafRequestCount += 1;
      const id = ++rafSeq;
      activeRafCallbacks.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (activeRafCallbacks.delete(id)) rafCancelCount += 1;
    },
    getComputedStyle() {
      return {
        backgroundColor: 'rgb(24, 24, 24)',
        color: 'rgb(244, 244, 245)',
        fontSize: '13px',
        paddingLeft: '8px',
        paddingRight: '8px',
        height: '32px',
        getPropertyValue: () => ''
      };
    },
    setInterval,
    clearInterval
  };

  const countListeners = (map) => {
    let total = 0;
    for (const set of map.values()) total += set.size;
    return total;
  };

  return {
    doc,
    win,
    getDocListenerCount: () => countListeners(docListeners),
    getWinListenerCount: () => countListeners(winListeners),
    getRafStats: () => ({
      requested: rafRequestCount,
      cancelled: rafCancelCount,
      pending: activeRafCallbacks.size
    }),
    resetRafCounters: () => {
      rafRequestCount = 0;
      rafCancelCount = 0;
    },
    flushRafs: () => {
      const entries = Array.from(activeRafCallbacks.entries());
      activeRafCallbacks.clear();
      for (const [, cb] of entries) cb();
    }
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('静态审计：三模块零紫色、零彩色 Emoji、补齐按压反馈/焦点环/reduced-motion 与窄屏 min-width:0', () => {
  const files = [
    'src/renderer/community-lounge.js',
    'src/renderer/session-storage-ui.js',
    'src/renderer/session-batch-manager.js'
  ];
  const purpleRe = /#(?:6366f1|8b5cf6|7c3aed|a855f7|a78bfa|c4b5fd|6d4ad8|5b37c6|9d86e8)\b/i;
  const colorEmojiRe = /[\u{1F300}-\u{1FAFF}]/u;

  for (const rel of files) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(purpleRe.test(src), false, `${rel} 不得包含紫色色值`);
    assert.equal(colorEmojiRe.test(src), false, `${rel} 不得包含彩色 Emoji`);
    assert.match(src, /:focus-visible/, `${rel} 必须包含 :focus-visible 键盘焦点环`);
    assert.match(src, /:active[\s\S]{0,120}scale\(0\.97\)/, `${rel} 必须包含 :active scale(0.97) 按压反馈`);
    assert.match(src, /prefers-reduced-motion:\s*reduce/, `${rel} 必须尊重 prefers-reduced-motion: reduce`);
    assert.match(src, /min-width:\s*0/, `${rel} 必须包含 min-width: 0 窄屏挤压防护`);
  }

  const batchCss = batchUi.buildSessionBatchCss();
  for (const m of batchCss.matchAll(/transition\s*:\s*([^;]+);/gi)) {
    const raw = m[1].trim().replace(/cubic-bezier\([^)]*\)/gi, 'ease');
    if (/^none\b/i.test(raw)) continue;
    for (const seg of raw.split(',')) {
      const prop = seg.trim().split(/\s+/)[0].toLowerCase();
      assert.ok(prop === 'transform' || prop === 'opacity', `session-batch-manager 仅允许 GPU transition，发现 ${prop}`);
    }
  }
});

test('session-storage-ui：Esc 双层退出与焦点归还、dispose 100% 释放监听、异步扫描防乱序与 disposed 早退', async () => {
  const env = createMockDomEnv({ innerWidth: 360, innerHeight: 700 });
  const header = env.doc.createElement('div');
  header.setAttribute('data-testid', 'conversation-header');
  env.doc.body.appendChild(header);

  const d1 = createDeferred();
  const d2 = createDeferred();
  let fetchCalls = 0;
  let reclaimCalls = 0;
  const reclaimDef = createDeferred();

  const initialSnap = {
    totals: {
      totalBytes: 60 * 1024 * 1024,
      transcriptBytes: 30 * 1024 * 1024,
      mediaBytes: 10 * 1024 * 1024,
      tempSystemBytes: 15 * 1024 * 1024,
      artifactOtherBytes: 5 * 1024 * 1024,
      reclaimableBytes: 15 * 1024 * 1024,
      reclaimableFileCount: 3,
      fileCount: 10,
      sessionCount: 1
    },
    sessions: [
      {
        conversationId: 'conv-1',
        title: 'Extremely Long Storage Session Title For Narrow Viewport Overflow Guard',
        totalBytes: 60 * 1024 * 1024,
        transcriptBytes: 30 * 1024 * 1024,
        mediaBytes: 10 * 1024 * 1024,
        tempSystemBytes: 15 * 1024 * 1024,
        artifactOtherBytes: 5 * 1024 * 1024,
        reclaimableBytes: 15 * 1024 * 1024,
        reclaimableFileCount: 3,
        fileCount: 10
      }
    ]
  };

  const ctrl = storageUi.createSessionStorageUiController({
    document: env.doc,
    window: env.win,
    activeConversationId: 'conv-1',
    initialSnapshot: initialSnap,
    observeMutations: false,
    fetchStorageStats: () => {
      fetchCalls += 1;
      return fetchCalls === 1 ? d1.promise : d2.promise;
    },
    onReclaimStorage: async () => {
      reclaimCalls += 1;
      return reclaimDef.promise;
    }
  });

  ctrl.start();
  const pill = env.doc.getElementById('ag-topbar-storage-pill');
  const popover = env.doc.getElementById('ag-topbar-storage-popover');
  assert.ok(pill && popover);

  const coords = ctrl.openTopbarPopover();
  assert.ok(coords && coords.width <= 336, '窄屏 360px 下 Popover 宽度应自适应收缩防裁切');
  assert.equal(popover.getAttribute('data-open'), 'true');

  pill.focus();
  ctrl.openCleanupCenter({ refreshOnOpen: false });
  assert.equal(ctrl.isCleanupCenterOpen(), true);

  const esc1 = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(esc1.propagationStopped, true, '关闭清理中心弹窗时必须 stopPropagation');
  assert.equal(ctrl.isCleanupCenterOpen(), false, '第一次 Esc 必须仅关闭最顶层清理中心弹窗');
  assert.equal(popover.getAttribute('data-open'), 'true', '底层 Popover 应仍保持开启');
  assert.equal(env.doc.activeElement, pill, '关闭弹窗后焦点必须归还触发按钮');

  const esc2 = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(esc2.propagationStopped, true, '关闭 Popover 时必须 stopPropagation');
  assert.equal(popover.getAttribute('data-open'), null, '第二次 Esc 必须关闭 Popover');
  assert.equal(env.doc.activeElement, pill, '关闭 Popover 后焦点归还顶栏胶囊');

  const pSlow = ctrl.refreshStatsFromProvider({ force: true });
  const pFast = ctrl.refreshStatsFromProvider({ force: true });
  d2.resolve({
    ...initialSnap,
    sessions: [{ ...initialSnap.sessions[0], totalBytes: 88 * 1024 * 1024 }]
  });
  await pFast;
  d1.resolve({
    ...initialSnap,
    sessions: [{ ...initialSnap.sessions[0], totalBytes: 12 * 1024 * 1024 }]
  });
  await pSlow;
  assert.equal(ctrl.getSnapshot().sessions[0].totalBytes, 88 * 1024 * 1024, '晚返回的过期扫描包不得反盖新快照');

  ctrl.openCleanupCenter({ refreshOnOpen: false });
  const reclaimBtn = env.doc.getElementById('ag-scc-reclaim-btn');
  reclaimBtn.click();
  reclaimBtn.click();
  assert.equal(reclaimCalls, 1, '清理执行期间连点两次按钮只允许发送 1 次请求');

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0, 'dispose() 必须 100% 释放全局监听器');
  reclaimDef.resolve({ ok: true, reclaimedBytes: 1024, deletedFileCount: 1, txId: 'tx-after-dispose' });
  await Promise.resolve();
  assert.equal(ctrl.isCleanupCenterOpen(), false, 'dispose() 后异步回包不得重建弹窗');
});

test('session-batch-manager：确认弹窗 Esc 层级退出与焦点归还、防双击重入、预览乱序丢弃与 dispose 零残留', async () => {
  const env = createMockDomEnv({ innerWidth: 390, innerHeight: 740 });
  const list = env.doc.createElement('div');
  list.setAttribute('data-testid', 'conversation-list-sidebar');
  const row1 = env.doc.createElement('div');
  row1.setAttribute('data-testid', 'conversation-row-sidebar');
  row1.setAttribute('data-cascade-id', 'sess-a');
  const row2 = env.doc.createElement('div');
  row2.setAttribute('data-testid', 'conversation-row-sidebar');
  row2.setAttribute('data-cascade-id', 'sess-b');
  list.appendChild(row1);
  list.appendChild(row2);
  env.doc.body.appendChild(list);

  const previewSlow = createDeferred();
  const previewFast = createDeferred();
  let previewCalls = 0;
  let pinCalls = 0;
  const pinDef = createDeferred();
  let submitCalls = 0;
  const submitDef = createDeferred();

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async (payload) => {
      if (payload.action === 'preview') {
        previewCalls += 1;
        if (previewCalls === 1) return previewSlow.promise;
        return previewFast.promise;
      }
      if (payload.action === 'set_pinned') {
        pinCalls += 1;
        return pinDef.promise;
      }
      if (payload.action === 'migrate_project') {
        submitCalls += 1;
        return submitDef.promise;
      }
      if (payload.action === 'transactions') {
        return { ok: true, transactions: [] };
      }
      return { ok: true };
    }
  });

  ctrl.start();
  ctrl.enterSelectionMode();
  ctrl.selectSession('sess-a');

  const pos = ctrl.syncDockSafePosition();
  assert.ok(pos && pos.bottomPx >= 122, '窄屏 390px 动作坞安全定位正常');

  const p1 = ctrl.executeQuickPinBatch();
  const p2 = ctrl.executeQuickPinBatch();
  assert.equal(pinCalls, 1, '批量置顶防双击重入锁生效');
  pinDef.resolve({ ok: true, txId: 'tx-pin-1', backupDir: '/tmp/bak' });
  await Promise.all([p1, p2]);

  const migrateBtn = env.doc.querySelector('[data-testid="ag-batch-act-migrate"]');
  migrateBtn.focus();
  const openPromise = ctrl.openConfirmDialog('migrate', 'D:/ProjectOld');
  const targetInput = env.doc.querySelector('[data-testid="ag-batch-migrate-target-input"]');
  targetInput.value = 'D:/ProjectNew';
  const fastChangePromise = targetInput.dispatchEvent({ type: 'change' });
  previewFast.resolve({ ok: true, sessionCount: 1, totalFiles: 2, humanSize: '2 MB', confirmToken: 'tok-NEW', backupPathPromise: '/bak/new' });
  await Promise.resolve();
  previewSlow.resolve({ ok: true, sessionCount: 1, totalFiles: 2, humanSize: '1 MB', confirmToken: 'tok-OLD', backupPathPromise: '/bak/old' });
  await openPromise;
  await Promise.resolve(fastChangePromise);

  const modal = env.doc.querySelector('[data-testid="ag-batch-confirm-dialog"]');
  assert.equal(modal.hidden, false);

  const escConfirm = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(escConfirm.propagationStopped, true, '关闭确认弹窗必须 stopPropagation');
  assert.equal(modal.hidden, true, '按 Esc 必须精准关闭最顶层确认弹窗');
  assert.equal(ctrl.isSelectionMode(), true, '关闭确认弹窗时不得误退出多选模式');
  assert.equal(env.doc.activeElement, migrateBtn, '关闭确认弹窗后必须归还焦点给触发按钮');

  const tagsBtn = env.doc.querySelector('[data-testid="ag-batch-act-tags"]');
  tagsBtn.click();
  const escSub = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(escSub.propagationStopped, true);
  assert.equal(env.doc.querySelector('[data-testid="ag-batch-tags-panel"]').hidden, true, 'Esc 精准关闭二级子面板');
  assert.equal(env.doc.activeElement, tagsBtn, '关闭子面板后归还焦点给标签按钮');

  const escExit = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(escExit.propagationStopped, true);
  assert.equal(ctrl.isSelectionMode(), false, '再按 Esc 退出多选模式');

  ctrl.enterSelectionMode();
  ctrl.selectSession('sess-a');
  const confirmOpen2 = ctrl.openConfirmDialog('migrate', 'D:/ProjectNew');
  previewFast.resolve({ ok: true, sessionCount: 1, totalFiles: 2, humanSize: '2 MB', confirmToken: 'tok-NEW-2', backupPathPromise: '/bak/new2' });
  await confirmOpen2;
  const s1 = ctrl.submitConfirmedAction();
  const s2 = ctrl.submitConfirmedAction();
  assert.equal(submitCalls, 1, '确认迁移执行期间防双击重入生效');

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0, 'dispose() 必须 100% 释放全局监听器');
  submitDef.resolve({ ok: true, count: 1, txId: 'tx-mig-after-dispose', targetProject: { projectName: 'ProjectNew' } });
  await Promise.all([s1, s2]);
  assert.equal(ctrl.getStats().disposed, true);
});

test('community-lounge：requestSeq 乱序丢弃、发帖/弹幕/建话题重入锁、Esc 分层焦点归还与后台/折叠零 rAF 休眠', async () => {
  const env = createMockDomEnv({ innerWidth: 1200, innerHeight: 800 });
  const sidebar = env.doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const anchorBtn = env.doc.createElement('button');
  anchorBtn.id = 'ag-sidebar-insights-btn';
  sidebar.appendChild(anchorBtn);
  env.doc.body.appendChild(sidebar);

  const thread101Def = createDeferred();
  const thread102Def = createDeferred();
  let commentCalls = 0;
  let issueCalls = 0;
  const commentDef = createDeferred();
  const issueDef = createDeferred();

  const indexThreads = [
    { number: 161, kind: 'issue', state: 'open', title: 'General Hall', commentsCount: 1, updatedMs: Date.now() },
    { number: 101, kind: 'issue', state: 'open', title: 'Topic 101 Slow', commentsCount: 1, updatedMs: Date.now() - 1000 },
    { number: 102, kind: 'issue', state: 'open', title: 'Topic 102 Fast', commentsCount: 1, updatedMs: Date.now() - 2000 }
  ];

  const ctrl = communityUi.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    fetchLoungeFeed: async (payload) => {
      if (payload.mode === 'index') {
        return { ok: true, threads: indexThreads, recentComments: [], openIssuesCount: 3, openPrsCount: 0, syncedAt: Date.now() };
      }
      if (payload.mode === 'thread' && payload.number === 101) return thread101Def.promise;
      if (payload.mode === 'thread' && payload.number === 102) return thread102Def.promise;
      return { ok: true, thread: indexThreads[0], comments: [], totalComments: 0, syncedAt: Date.now() };
    },
    postLoungeComment: async () => {
      commentCalls += 1;
      return commentDef.promise;
    },
    createLoungeIssue: async () => {
      issueCalls += 1;
      return issueDef.promise;
    }
  });

  ctrl.syncMount('zh-CN');
  const sidebarBtn = ctrl.getSidebarBtnEl();
  sidebarBtn.focus();
  ctrl.openFullPage();
  await ctrl.syncHubIndex({ force: true });

  ctrl.selectThread(101);
  const seqAfter101 = ctrl.getState().requestSeq;
  ctrl.selectThread(102);
  const seqAfter102 = ctrl.getState().requestSeq;
  assert.ok(seqAfter102 > seqAfter101, '连续切换议题必须递增 requestSeq');

  thread102Def.resolve({
    ok: true,
    thread: indexThreads[2],
    comments: [{ commentId: 2002, body: 'FRESH_102_REPLY', author: 'alice', createdMs: Date.now() }],
    totalComments: 1,
    syncedAt: Date.now()
  });
  await Promise.resolve();
  await Promise.resolve();

  thread101Def.resolve({
    ok: true,
    thread: indexThreads[1],
    comments: [{ commentId: 1001, body: 'STALE_101_REPLY', author: 'bob', createdMs: Date.now() }],
    totalComments: 1,
    syncedAt: Date.now()
  });
  await Promise.resolve();
  await Promise.resolve();

  const fullPage = ctrl.getFullPageEl();
  assert.equal(ctrl.getState().activeThreadNumber, 102);
  assert.ok(fullPage.textContent.includes('FRESH_102_REPLY'), '新议题 #102 楼层必须正常呈现');
  assert.equal(fullPage.textContent.includes('STALE_101_REPLY'), false, '晚返回的过期议题 #101 楼层严禁反盖新议题');

  const postP1 = ctrl.postMessage({ number: 102, body: 'First reply body' }, fullPage);
  const postP2 = ctrl.postMessage({ number: 102, body: 'Duplicate reply body', fromDanmaku: true }, fullPage);
  const post2Res = await postP2;
  assert.equal(post2Res.ok, false);
  assert.equal(post2Res.reason, 'busy', '发帖/发弹幕并发重入必须立即拦截');
  assert.equal(commentCalls, 1);
  commentDef.resolve({ ok: true, comment: { commentId: 3001, body: 'First reply body', author: 'tester', createdMs: Date.now() } });
  await postP1;

  const issueP1 = ctrl.submitNewIssue({ title: 'New Topic Lock Test', body: '' }, fullPage);
  const issueP2 = ctrl.submitNewIssue({ title: 'Duplicate New Topic', body: '' }, fullPage);
  const issue2Res = await issueP2;
  assert.equal(issue2Res.reason, 'busy', '建话题并发重入必须立即拦截');
  assert.equal(issueCalls, 1);
  issueDef.resolve({ ok: true, number: 999, title: 'New Topic Lock Test', url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/999' });
  await issueP1;

  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(fullPage.getAttribute('data-cl-page-hidden'), 'true', 'document.hidden 时必须标记隐藏停帧属性');
  assert.equal(ctrl.getState().pendingTickerRafCount, 0, 'document.hidden 时必须清空全部待执行弹幕 rAF');

  env.doc.hidden = false;
  env.doc.visibilityState = 'visible';
  env.doc.dispatchEvent({ type: 'visibilitychange' });

  const newIssueBtn = fullPage.querySelector('[data-action="open-new-issue-drawer"]');
  newIssueBtn.focus();
  newIssueBtn.click();
  assert.equal(ctrl.getState().rightMode, 'new-issue');

  const escDrawer = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(escDrawer.propagationStopped, true, 'Esc 关闭新话题抽屉必须 stopPropagation');
  assert.equal(ctrl.getState().rightMode, 'thread');
  assert.equal(env.doc.activeElement, newIssueBtn, '关闭抽屉后焦点归还触发按钮');

  const escFull = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(escFull.propagationStopped, true, 'Esc 关闭社区全屏页必须 stopPropagation');
  assert.equal(ctrl.getState().fullPageOpen, false);
  assert.equal(env.doc.activeElement, sidebarBtn, '关闭全屏页后焦点归还侧栏入口按钮');

  sidebarBtn.focus();
  env.resetRafCounters();
  ctrl.detachToFloatingCard({ collapsed: true });
  const floatingCard = ctrl.getFloatingCardEl();
  assert.equal(floatingCard.getAttribute('data-collapsed'), 'true', '悬浮卡折叠态必须设置 data-collapsed="true" 停帧休眠');
  assert.equal(ctrl.getState().pendingTickerRafCount, 0, '悬浮卡折叠收起态严禁调度弹幕 rAF');

  const escFloat = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(escFloat.propagationStopped, true, 'Esc 关闭悬浮卡必须 stopPropagation');
  assert.equal(ctrl.getState().floatingOpen, false, '按 Esc 必须精准关闭悬浮卡');
  assert.equal(env.doc.activeElement, sidebarBtn, '关闭悬浮卡后焦点归还触发按钮');

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0, 'dispose() 必须 100% 释放 document 全局监听器');
  assert.equal(env.getWinListenerCount(), 0, 'dispose() 必须 100% 释放 window 全局监听器');
});
