'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const AGComposerDrafts = require('../src/renderer/composer-drafts.js');
const AGConfigBackupSyncUI = require('../src/renderer/config-backup-sync-ui.js');

function createMiniElement(tagName, attrs = {}, doc = null) {
  const attributes = new Map();
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v !== undefined && v !== null) attributes.set(k, String(v));
  }
  const listeners = new Map();
  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    id: attributes.get('id') || '',
    className: attributes.get('class') || '',
    parentElement: null,
    parentNode: null,
    children: [],
    style: {},
    hidden: false,
    disabled: false,
    textContent: '',
    value: '',
    ownerDocument: doc,
    isConnected: true,
    shadowRoot: null,
    get childElementCount() {
      return el.children.length;
    },
    get previousElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx > 0 ? el.parentElement.children[idx - 1] : null;
    },
    getAttribute(name) {
      if (name === 'id') return el.id || null;
      if (name === 'class') return el.className || null;
      return attributes.has(name) ? attributes.get(name) : null;
    },
    setAttribute(name, val) {
      const s = String(val);
      if (name === 'id') el.id = s;
      if (name === 'class') el.className = s;
      attributes.set(name, s);
    },
    removeAttribute(name) {
      if (name === 'id') el.id = '';
      if (name === 'class') el.className = '';
      attributes.delete(name);
    },
    hasAttribute(name) {
      return attributes.has(name);
    },
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) {
        const prevIdx = child.parentElement.children.indexOf(child);
        if (prevIdx >= 0) child.parentElement.children.splice(prevIdx, 1);
      }
      child.parentElement = el;
      child.parentNode = el;
      child.ownerDocument = el.ownerDocument;
      el.children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === 'object') el.appendChild(n);
      }
    },
    remove() {
      if (el.parentElement) {
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
      }
      el.parentElement = null;
      el.parentNode = null;
      el.isConnected = false;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement || cur.parentNode || null;
      }
      return false;
    },
    matches(selector) {
      return matchesSimpleSelector(el, selector);
    },
    closest(selector) {
      let cur = el;
      while (cur) {
        if (matchesSimpleSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children || []) {
          if (matchesSimpleSelector(child, selector)) out.push(child);
          walk(child);
        }
      };
      walk(el);
      return out;
    },
    querySelector(selector) {
      return el.querySelectorAll(selector)[0] || null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const evt = ev && typeof ev === 'object' ? ev : { type: String(ev || '') };
      if (!evt.target) evt.target = el;
      if (typeof evt.stopPropagation !== 'function') evt.stopPropagation = () => { evt._stopped = true; };
      if (typeof evt.preventDefault !== 'function') evt.preventDefault = () => { evt.defaultPrevented = true; };
      const set = listeners.get(evt.type);
      if (set) {
        for (const fn of Array.from(set)) fn(evt);
      }
      if (evt.bubbles !== false && !evt._stopped && el.parentElement) {
        el.parentElement.dispatchEvent(evt);
      }
      return !evt.defaultPrevented;
    },
    focus() {
      if (el.ownerDocument) el.ownerDocument.activeElement = el;
    },
    blur() {
      if (el.ownerDocument && el.ownerDocument.activeElement === el) {
        el.ownerDocument.activeElement = el.ownerDocument.body;
      }
    },
    getBoundingClientRect() {
      if (el.style.display === 'none' || el.hidden) {
        return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      }
      return el._rect || { left: 20, top: 20, right: 420, bottom: 120, width: 400, height: 100 };
    },
    getRootNode() {
      let cur = el;
      while (cur.parentElement || cur.parentNode) {
        cur = cur.parentElement || cur.parentNode;
      }
      return cur;
    },
    attachShadow() {
      const sr = createMiniElement('SHADOW-ROOT', {}, el.ownerDocument);
      sr.host = el;
      el.shadowRoot = sr;
      return sr;
    }
  };
  return el;
}

function matchesSingleSelector(el, rawSel) {
  if (!el || el.nodeType !== 1) return false;
  const sel = String(rawSel || '').trim();
  if (!sel) return false;
  const parts = sel.split(/\s+/).filter(Boolean);
  if (parts.length > 1) {
    const leaf = parts[parts.length - 1];
    if (!matchesSingleSelector(el, leaf)) return false;
    let cur = el.parentElement;
    let idx = parts.length - 2;
    while (cur && idx >= 0) {
      if (matchesSingleSelector(cur, parts[idx])) idx -= 1;
      cur = cur.parentElement;
    }
    return idx < 0;
  }

  let rest = sel;
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9_-]*/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
  let m;
  while ((m = attrRe.exec(rest)) !== null) {
    const attrName = m[1].trim();
    const expected = m[2];
    const actual = el.getAttribute(attrName);
    if (expected === undefined) {
      if (actual === null) return false;
    } else if (actual !== expected) {
      return false;
    }
  }
  const withoutAttrs = rest.replace(attrRe, '');
  const idMatches = withoutAttrs.match(/#[a-zA-Z0-9_-]+/g) || [];
  for (const idTok of idMatches) {
    if (el.id !== idTok.slice(1)) return false;
  }
  const clsMatches = withoutAttrs.match(/\.[a-zA-Z0-9_-]+/g) || [];
  const clsSet = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
  for (const clsTok of clsMatches) {
    if (!clsSet.has(clsTok.slice(1))) return false;
  }
  return true;
}

function matchesSimpleSelector(el, selector) {
  const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const g of groups) {
    if (matchesSingleSelector(el, g)) return true;
  }
  return false;
}

function createMiniDocument(win) {
  const docListeners = new Map();
  let querySelectorAllCount = 0;
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    activeElement: null,
    documentElement: null,
    body: null,
    createElement(tag) {
      return createMiniElement(tag, {}, doc);
    },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelectorAll(sel) {
      querySelectorAllCount += 1;
      return doc.documentElement.querySelectorAll(sel);
    },
    querySelector(sel) {
      return doc.querySelectorAll(sel)[0] || null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const evt = ev && typeof ev === 'object' ? ev : { type: String(ev || '') };
      const set = docListeners.get(evt.type);
      if (set) {
        for (const fn of Array.from(set)) fn(evt);
      }
      return !evt.defaultPrevented;
    },
    getQuerySelectorAllCount() {
      return querySelectorAllCount;
    },
    resetQuerySelectorAllCount() {
      querySelectorAllCount = 0;
    }
  };
  doc.documentElement = createMiniElement('html', {}, doc);
  doc.body = createMiniElement('body', {}, doc);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  return doc;
}

function buildDualNewSplitDom(opts = {}) {
  const win = {
    location: {
      pathname: opts.pathname || '/c/_new+_new',
      search: opts.search !== undefined ? opts.search : '?focused=_new'
    },
    innerWidth: 1440,
    innerHeight: 900,
    screenX: 0,
    screenY: 0,
    addEventListener() { },
    removeEventListener() { },
    getComputedStyle(el) {
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        opacity: el?.style?.opacity || '1'
      };
    }
  };
  const doc = createMiniDocument(win);
  win.document = doc;

  const makePane = (slotKey, projectId, rectX) => {
    const wrapper = createMiniElement('div', { id: `wrap-${slotKey}` }, doc);
    const pane = createMiniElement('div', {
      id: `pane-${slotKey}`,
      class: 'agy-home',
      'data-pane-id': slotKey
    }, doc);
    pane._rect = { left: rectX, top: 0, right: rectX + 680, bottom: 900, width: 680, height: 900 };

    const trigger = createMiniElement('button', {
      id: `proj-trigger-${slotKey}`,
      'data-testid': 'project-selector-trigger',
      'data-project-selection': 'project',
      'data-project-id': projectId
    }, doc);
    trigger.textContent = projectId;
    trigger._rect = { left: rectX + 24, top: 24, right: rectX + 180, bottom: 56, width: 156, height: 32 };

    const composer = createMiniElement('div', {
      id: `composer-${slotKey}`,
      class: 'surface-composer'
    }, doc);
    composer._rect = { left: rectX + 24, top: 740, right: rectX + 640, bottom: 840, width: 616, height: 100 };

    const editor = createMiniElement('div', {
      id: `editor-${slotKey}`,
      'data-lexical-editor': 'true',
      contenteditable: 'true'
    }, doc);
    editor._rect = { left: rectX + 36, top: 752, right: rectX + 628, bottom: 828, width: 592, height: 76 };

    const extraBtn = createMiniElement('button', {
      id: `btn-${slotKey}`
    }, doc);

    composer.appendChild(editor);
    pane.appendChild(trigger);
    pane.appendChild(composer);
    pane.appendChild(extraBtn);
    wrapper.appendChild(pane);
    doc.body.appendChild(wrapper);
    return { wrapper, pane, trigger, composer, editor, extraBtn };
  };

  const left = makePane('slot0', opts.leftProject || 'proj-left', 0);
  const right = makePane('slot1', opts.rightProject || 'proj-right', 720);
  return { win, doc, left, right };
}

test('R27-07 parseSplitPaneRoute: 双 _new 分栏不再盲返 indexOf 下标 0，同时保留单 _new 与双 UUID 精准索引', () => {
  const dualNew = AGComposerDrafts.parseSplitPaneRoute({
    location: { pathname: '/c/_new+_new', search: '?focused=_new' }
  });
  assert.equal(dualNew.isSplit, true);
  assert.deepEqual(dualNew.slots, ['_new', '_new']);
  assert.equal(dualNew.focusedSlot, '_new');
  assert.equal(dualNew.focusedSlotAmbiguous, true);
  assert.equal(dualNew.hasDuplicateSlots, true);
  assert.equal(dualNew.targetSlotIndex, -1);

  const dualNewMemoryRouter = AGComposerDrafts.parseSplitPaneRoute({
    location: { pathname: '/', search: '' },
    __TSR_ROUTER__: {
      state: {
        location: { pathname: '/c/_new+_new', search: { focused: '_new' } }
      }
    }
  });
  assert.equal(dualNewMemoryRouter.focusedSlotAmbiguous, true);
  assert.equal(dualNewMemoryRouter.targetSlotIndex, -1);

  const uuidA = '11111111-1111-4111-8111-111111111111';
  const uuidB = '22222222-2222-4222-8222-222222222222';
  const mixedSplit = AGComposerDrafts.parseSplitPaneRoute({
    location: { pathname: `/c/${uuidA}+_new`, search: '?focused=_new' }
  });
  assert.equal(mixedSplit.focusedSlotAmbiguous, false);
  assert.equal(mixedSplit.targetSlotIndex, 1);

  const dualUuid = AGComposerDrafts.parseSplitPaneRoute({
    location: { pathname: `/c/${uuidA}+${uuidB}`, search: `?focused=${uuidB}` }
  });
  assert.equal(dualUuid.focusedSlotAmbiguous, false);
  assert.equal(dualUuid.targetSlotIndex, 1);
});

test('R27-07 findMainComposerEditor: /c/_new+_new?focused=_new 按触发控件、焦点祖先、绑定恢复横幅与 data-focused 精确消歧右栏', () => {
  const { win, doc, left, right } = buildDualNewSplitDom();

  right.pane.setAttribute('data-focused', 'true');
  doc.activeElement = doc.body;
  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win }),
    right.editor
  );
  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win, targetScope: '_new' }),
    right.editor
  );

  right.pane.removeAttribute('data-focused');
  right.wrapper.setAttribute('data-focused', 'true');
  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win }),
    right.editor
  );
  right.wrapper.removeAttribute('data-focused');

  left.pane.setAttribute('data-focused', 'true');
  doc.activeElement = right.trigger;
  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win }),
    right.editor
  );
  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win, targetScope: '_new' }),
    right.editor
  );

  doc.activeElement = doc.body;
  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win, triggerEl: right.extraBtn, targetScope: '_new' }),
    right.editor
  );

  const mockBannerHost = doc.createElement('div');
  mockBannerHost.id = 'ag-composer-drafts-host';
  mockBannerHost.setAttribute('data-ag-draft-banner', 'true');
  mockBannerHost.__agBoundEditor = right.editor;
  const mockSr = mockBannerHost.attachShadow({ mode: 'open' });
  const mockRestoreBtn = doc.createElement('button');
  mockSr.appendChild(mockRestoreBtn);
  doc.body.appendChild(mockBannerHost);

  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win, triggerEl: mockRestoreBtn, targetScope: '_new' }),
    right.editor
  );
  doc.activeElement = mockBannerHost;
  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win }),
    right.editor
  );
  doc.activeElement = doc.body;
  mockBannerHost.remove();

  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win, targetScope: 'draft:new:proj-right' }),
    right.editor
  );
  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win, targetScope: 'draft:new:proj-left' }),
    left.editor
  );
});

test('R27-07 端到端控制器: /c/_new+_new 右栏点击恢复胶囊与切换项目选择器精准落右栏，绝不把草稿错灌左栏', async () => {
  const { win, doc, left, right } = buildDualNewSplitDom({
    leftProject: 'proj-alpha',
    rightProject: 'proj-beta'
  });
  const now = Date.now();
  const rightDraftText = 'Right slot draft must never pour into left slot';
  const memStore = {
    [AGComposerDrafts.LOCAL_CACHE_KEY]: JSON.stringify({
      'draft:new:proj-beta': {
        text: rightDraftText,
        updatedAt: now - 2000,
        charCount: rightDraftText.length,
        truncated: false
      }
    })
  };
  const storage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null),
    setItem: (k, v) => { memStore[k] = String(v); },
    removeItem: (k) => { delete memStore[k]; }
  };

  left.pane.setAttribute('data-focused', 'true');
  const ctrl = AGComposerDrafts.createComposerDraftsController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    enableScopePoll: false,
    debounceMs: 10
  });
  ctrl.start();
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-alpha');

  left.pane.removeAttribute('data-focused');
  right.pane.setAttribute('data-focused', 'true');
  doc.activeElement = doc.body;
  ctrl.syncScope();
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-beta');

  await ctrl.checkRecovery();
  const host = ctrl.getBannerHost();
  assert.ok(host, '右栏应渲染草稿恢复胶囊');
  assert.equal(host.__agBoundEditor, right.editor);

  doc.activeElement = host;
  ctrl.syncScope();
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-beta');

  const restoreBtn = host.shadowRoot.querySelector('[data-testid="ag-composer-draft-restore"]');
  assert.ok(restoreBtn, '应存在恢复按钮');
  restoreBtn.dispatchEvent({ type: 'click', bubbles: true });

  assert.equal(AGComposerDrafts.readEditorText(right.editor), rightDraftText);
  assert.equal(AGComposerDrafts.readEditorText(left.editor), '');

  right.trigger.focus();
  right.trigger.setAttribute('data-project-id', 'proj-beta-switched');
  doc.dispatchEvent({ type: 'click', target: right.trigger, bubbles: true });
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-beta-switched');
  assert.equal(AGComposerDrafts.readEditorText(left.editor), '');

  ctrl.dispose();
});

test('R27-07 900ms routePollTimer 后台休眠: 文档隐藏、Windows 最小化与全屏二级页遮挡时严格零全树 DOM 查询', () => {
  const { win, doc } = buildDualNewSplitDom();
  const capturedIntervals = [];
  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;

  globalThis.setInterval = (fn, ms) => {
    const handle = { fn, ms, cleared: false, unref() { } };
    capturedIntervals.push(handle);
    return handle;
  };
  globalThis.clearInterval = (handle) => {
    if (handle) handle.cleared = true;
  };

  try {
    const ctrl = AGComposerDrafts.createComposerDraftsController({
      document: doc,
      window: win,
      enabled: true,
      enableScopePoll: true
    });
    ctrl.start();

    const pollHandle = capturedIntervals.find((item) => item.ms === 900);
    assert.ok(pollHandle, '应注册 900ms routePollTimer');

    doc.visibilityState = 'hidden';
    doc.hidden = false;
    assert.equal(AGComposerDrafts.isBackgroundPollSuspended(doc, win), true);
    doc.resetQuerySelectorAllCount();
    pollHandle.fn();
    pollHandle.fn();
    assert.equal(doc.getQuerySelectorAllCount(), 0);

    doc.visibilityState = 'visible';
    doc.hidden = false;
    win.screenX = -32000;
    win.screenY = -32000;
    assert.equal(AGComposerDrafts.isBackgroundPollSuspended(doc, win), true);
    doc.resetQuerySelectorAllCount();
    pollHandle.fn();
    assert.equal(doc.getQuerySelectorAllCount(), 0);

    win.screenX = 120;
    win.screenY = 80;
    const settingsPage = doc.createElement('div');
    settingsPage.id = 'ag-cm-host-settings-page';
    doc.body.appendChild(settingsPage);
    assert.equal(AGComposerDrafts.isBackgroundPollSuspended(doc, win), true);
    doc.resetQuerySelectorAllCount();
    pollHandle.fn();
    assert.equal(doc.getQuerySelectorAllCount(), 0);

    settingsPage.style.display = 'none';
    assert.equal(AGComposerDrafts.isBackgroundPollSuspended(doc, win), false);

    doc.documentElement.setAttribute('data-om-fullpage-active', 'true');
    assert.equal(AGComposerDrafts.isBackgroundPollSuspended(doc, win), true);
    doc.resetQuerySelectorAllCount();
    pollHandle.fn();
    assert.equal(doc.getQuerySelectorAllCount(), 0);

    doc.documentElement.removeAttribute('data-om-fullpage-active');
    const meterPage = doc.createElement('div');
    meterPage.id = 'ag-context-meter';
    meterPage.setAttribute('data-dock', 'page');
    doc.body.appendChild(meterPage);
    assert.equal(AGComposerDrafts.isBackgroundPollSuspended(doc, win), true);
    doc.resetQuerySelectorAllCount();
    pollHandle.fn();
    assert.equal(doc.getQuerySelectorAllCount(), 0);

    meterPage.remove();
    settingsPage.remove();
    assert.equal(AGComposerDrafts.isBackgroundPollSuspended(doc, win), false);
    doc.resetQuerySelectorAllCount();
    pollHandle.fn();
    assert.ok(doc.getQuerySelectorAllCount() > 0);

    ctrl.dispose();
    assert.equal(pollHandle.cleared, true);
  } finally {
    globalThis.setInterval = origSetInterval;
    globalThis.clearInterval = origClearInterval;
  }
});

test('R27-08 resolveHttpBase: 优先校验复用合法本地回环 origin/httpBase，并自动为 ::1 / [::1] 包裹 IPv6 方括号', async () => {
  assert.equal(AGConfigBackupSyncUI.formatLoopbackHostForUrl('::1'), '[::1]');
  assert.equal(AGConfigBackupSyncUI.formatLoopbackHostForUrl('[::1]'), '[::1]');
  assert.equal(AGConfigBackupSyncUI.formatLoopbackHostForUrl('0:0:0:0:0:0:0:1'), '[::1]');
  assert.equal(AGConfigBackupSyncUI.formatLoopbackHostForUrl('localhost'), 'localhost');
  assert.equal(AGConfigBackupSyncUI.formatLoopbackHostForUrl('127.0.0.1'), '127.0.0.1');
  assert.equal(AGConfigBackupSyncUI.formatLoopbackHostForUrl('evil.example.com'), '');
  assert.equal(AGConfigBackupSyncUI.formatLoopbackHostForUrl('192.168.1.5'), '');

  assert.equal(AGConfigBackupSyncUI.normalizeLoopbackHttpBase('http://[::1]:45123/'), 'http://[::1]:45123');
  assert.equal(AGConfigBackupSyncUI.normalizeLoopbackHttpBase('http://::1:45124'), 'http://[::1]:45124');
  assert.equal(AGConfigBackupSyncUI.normalizeLoopbackHttpBase('http://localhost:45125/'), 'http://localhost:45125');
  assert.equal(AGConfigBackupSyncUI.normalizeLoopbackHttpBase('http://127.0.0.1:45126/api'), 'http://127.0.0.1:45126');
  assert.equal(AGConfigBackupSyncUI.normalizeLoopbackHttpBase('http://[::1]', 45127), 'http://[::1]:45127');
  assert.equal(AGConfigBackupSyncUI.normalizeLoopbackHttpBase('https://evil.example.com:8443'), '');
  assert.equal(AGConfigBackupSyncUI.normalizeLoopbackHttpBase('http://user:pass@127.0.0.1:45128'), '');
  assert.equal(AGConfigBackupSyncUI.normalizeLoopbackHttpBase('file:///etc/passwd', 45129), '');

  const runLiveCase = async (liveObj, route, payload) => {
    const calls = [];
    const transport = AGConfigBackupSyncUI.createConfigBackupSyncTransport({
      window: { __AGContextMeterLive: liveObj },
      globalObj: {},
      sidecarMode: false,
      fetch: async (url, init) => {
        calls.push({ url, init });
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
    });
    const res = await transport.request(route, payload);
    assert.equal(res.ok, true);
    assert.equal(calls.length, 1);
    return calls[0];
  };

  const c1 = await runLiveCase(
    { origin: 'http://[::1]:46101/', token: 'tok-v6-origin' },
    '/config-backup-export',
    { includeCredentials: false }
  );
  assert.equal(c1.url, 'http://[::1]:46101/config-backup-export');
  assert.equal(c1.init.headers['X-AG-Context-Token'], 'tok-v6-origin');

  const c2 = await runLiveCase(
    { httpBase: 'http://localhost:46102/', token: 'tok-localhost' },
    '/config-backup-preview',
    { raw: '{}' }
  );
  assert.equal(c2.url, 'http://localhost:46102/config-backup-preview');
  assert.equal(c2.init.headers['X-AG-Context-Token'], 'tok-localhost');

  const c3 = await runLiveCase(
    { host: '::1', port: 46103, token: 'tok-bare-v6' },
    '/config-snapshot-restore',
    { snapshotId: 'snap-1' }
  );
  assert.equal(c3.url, 'http://[::1]:46103/config-snapshot-restore');
  assert.equal(c3.init.headers['X-AG-Context-Token'], 'tok-bare-v6');

  const c4 = await runLiveCase(
    { host: '[::1]', port: 46104, token: 'tok-bracket-v6' },
    '/config-backup-export',
    {}
  );
  assert.equal(c4.url, 'http://[::1]:46104/config-backup-export');

  const c5 = await runLiveCase(
    { origin: 'https://evil.example.com:9999', host: '::1', port: 46105, token: 'tok-fallback' },
    '/config-backup-preview',
    {}
  );
  assert.equal(c5.url, 'http://[::1]:46105/config-backup-preview');

  const c6 = await runLiveCase(
    { port: 46106, token: 'tok-v4-default' },
    '/config-sync-status',
    {}
  );
  assert.equal(c6.url, 'http://127.0.0.1:46106/config-sync-status');

  const rejectCalls = [];
  const rejectedTransport = AGConfigBackupSyncUI.createConfigBackupSyncTransport({
    window: { __AGContextMeterLive: { origin: 'https://evil.example.com:9999', token: 'secret' } },
    globalObj: {},
    sidecarMode: false,
    fetch: async (url) => {
      rejectCalls.push(url);
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
  });
  const rejRes = await rejectedTransport.request('/config-sync-status', {});
  assert.equal(rejRes.ok, false);
  assert.equal(rejRes.code, 'BRIDGE_UNAVAILABLE');
  assert.equal(rejectCalls.length, 0);
});
