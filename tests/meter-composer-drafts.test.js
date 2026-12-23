'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isolateTestProfile, isolatedIdeOptions } = require('./isolated-profile');
const bridgeProfile = isolateTestProfile();

const collector = require('../lib/meter-collector');
const AGComposerDrafts = require('../src/renderer/composer-drafts.js');

function createMiniDom() {
  const docListeners = new Map();
  function makeEl(tag, initialAttrs = {}) {
    const attrs = { ...initialAttrs };
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: attrs.id || '',
      className: attrs.class || '',
      style: {},
      textContent: '',
      value: '',
      hidden: false,
      disabled: false,
      readOnly: false,
      parentElement: null,
      children,
      isConnected: true,
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
      },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      removeAttribute(k) { delete attrs[k]; },
      appendChild(c) {
        c.parentElement = this;
        const markConnected = (node, state) => {
          node.isConnected = state;
          for (const ch of (node.children || [])) markConnected(ch, state);
        };
        if (this.isConnected !== undefined) markConnected(c, this.isConnected);
        children.push(c);
        return c;
      },
      remove() {
        if (this.parentElement) {
          const i = this.parentElement.children.indexOf(this);
          if (i >= 0) this.parentElement.children.splice(i, 1);
        }
        this.parentElement = null;
        const markDisconnected = (node) => {
          node.isConnected = false;
          for (const ch of (node.children || [])) markDisconnected(ch);
        };
        markDisconnected(this);
      },
      attachShadow() { const sr = makeEl('shadow-root'); sr.parentElement = this; this.shadowRoot = sr; return sr; },
      focus() {},
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      removeEventListener(type, fn) { const a = listeners.get(type); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
      dispatchEvent(ev) {
        const event = { target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...ev };
        for (const fn of (listeners.get(event.type) || [])) fn(event);
        for (const fn of (docListeners.get(event.type) || [])) fn(event);
        return !event.defaultPrevented;
      },
      click() {
        const ev = { type: 'click', target: this, button: 0, preventDefault() {}, stopPropagation() {} };
        for (const fn of (docListeners.get('click') || [])) fn(ev);
        for (const fn of (listeners.get('click') || [])) fn(ev);
      },
      closest(sel) {
        const parts = sel.split(',').map((s) => s.trim());
        let cur = this;
        while (cur) {
          for (const p of parts) {
            if (p.startsWith('#') && cur.id === p.slice(1)) return cur;
            if (p.startsWith('.') && String(cur.className || '').split(/\s+/).includes(p.slice(1))) return cur;
            const mSub = p.match(/^(?:([a-z]+))?\[([^=\]]+)\*="([^"]+)"\]$/);
            if (mSub && (!mSub[1] || cur.tagName.toLowerCase() === mSub[1]) && String(cur.getAttribute(mSub[2]) || '').includes(mSub[3])) return cur;
            const mEq = p.match(/^(?:([a-z]+))?\[([^=\]]+)="([^"]+)"\]$/);
            if (mEq && (!mEq[1] || cur.tagName.toLowerCase() === mEq[1]) && cur.getAttribute(mEq[2]) === mEq[3]) return cur;
            const mHas = p.match(/^(?:([a-z]+))?\[([^=\]]+)\]$/);
            if (mHas && (!mHas[1] || cur.tagName.toLowerCase() === mHas[1]) && cur.getAttribute(mHas[2]) != null) return cur;
            const mMulti = p.match(/^(?:([a-z]+))?\[([^=\]]+)="([^"]+)"\]\[([^=\]]+)="([^"]+)"\]$/);
            if (mMulti && (!mMulti[1] || cur.tagName.toLowerCase() === mMulti[1]) && cur.getAttribute(mMulti[2]) === mMulti[3] && cur.getAttribute(mMulti[4]) === mMulti[5]) return cur;
            if (p === cur.tagName.toLowerCase()) return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of (n.children || [])) {
            if (ch.closest && ch.closest(sel) === ch) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  }
  const head = makeEl('head');
  const body = makeEl('body');
  const doc = {
    head,
    body,
    documentElement: body,
    hidden: false,
    createElement: (t) => makeEl(t),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, []); docListeners.get(type).push(fn); },
    removeEventListener(type, fn) { const a = docListeners.get(type); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
    fire(type, ev = {}) {
      for (const fn of (docListeners.get(type) || [])) fn({ type, preventDefault() {}, stopPropagation() {}, ...ev });
    }
  };
  const winListeners = new Map();
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    location: { pathname: '/' },
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, []); winListeners.get(type).push(fn); },
    removeEventListener(type, fn) { const a = winListeners.get(type); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
    fire(type, ev = {}) {
      for (const fn of (winListeners.get(type) || [])) fn({ type, ...ev });
    }
  };
  function listenerCounts() {
    const entries = [...docListeners, ...winListeners];
    return {
      ...Object.fromEntries(['input', 'pagehide', 'beforeunload', 'drop'].map(k =>
        [k, (docListeners.get(k) || winListeners.get(k) || []).length])),
      total: entries.reduce((count, [, listeners]) => count + listeners.length, 0)
    };
  }
  return { doc, win, makeEl, listenerCounts };
}

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k)
  };
}

test('1. 后端草稿存储引擎：CRUD、100 KB UTF-8 安全截断、40 条 LRU 淘汰、7 天 TTL 过期与路径安全校验', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-composer-drafts-store-'));
  try {
    const baseNow = 1797000000000;

    // 1) 非法 scopeKey 拒绝（路径穿越、反斜杠、空串）
    assert.equal(collector.handleComposerDraftsAction({ action: 'save', scopeKey: '../evil', text: 'hi' }, { agDir: tmpDir, nowMs: baseNow }).ok, false);
    assert.equal(collector.handleComposerDraftsAction({ action: 'save', scopeKey: 'a\\b', text: 'hi' }, { agDir: tmpDir, nowMs: baseNow }).ok, false);
    assert.equal(collector.handleComposerDraftsAction({ action: 'save', scopeKey: '   ', text: 'hi' }, { agDir: tmpDir, nowMs: baseNow }).ok, false);

    // 2) 保存、UUID 大小写归一化与读取
    const save1 = collector.handleComposerDraftsAction({
      action: 'save',
      scopeKey: 'AAAA1111-1111-4111-8111-111111111111',
      text: '第一段未发送的长提示词内容\r\n第二行'
    }, { agDir: tmpDir, nowMs: baseNow });
    assert.equal(save1.ok, true);
    assert.equal(save1.saved, true);
    assert.equal(save1.scopeKey, 'aaaa1111-1111-4111-8111-111111111111');
    assert.equal(save1.draft.text, '第一段未发送的长提示词内容\n第二行');

    const get1 = collector.handleComposerDraftsAction({
      action: 'get',
      scopeKey: 'aaaa1111-1111-4111-8111-111111111111'
    }, { agDir: tmpDir, nowMs: baseNow + 1000 });
    assert.equal(get1.ok, true);
    assert.equal(get1.draft.text, '第一段未发送的长提示词内容\n第二行');

    // 3) 100 KB 上限与 UTF-16 代理对（emoji / 多字节中文）安全截断不产生乱码
    const hugeEmojiText = '🚀中文'.repeat(25000); // > 250 KB
    const saveBig = collector.handleComposerDraftsAction({
      action: 'save',
      scopeKey: 'draft:new:proj-emoji',
      text: hugeEmojiText
    }, { agDir: tmpDir, nowMs: baseNow + 2000 });
    assert.equal(saveBig.ok, true);
    assert.equal(saveBig.truncated, true);
    assert.ok(Buffer.byteLength(saveBig.draft.text, 'utf8') <= collector.COMPOSER_DRAFT_MAX_BYTES);
    const lastCode = saveBig.draft.text.charCodeAt(saveBig.draft.text.length - 1);
    assert.equal(lastCode >= 0xd800 && lastCode <= 0xdbff, false, '截断末尾不得残留孤立高代理码元');

    // 4) 写入纯空白自动删除对应条目
    const saveBlank = collector.handleComposerDraftsAction({
      action: 'save',
      scopeKey: 'draft:new:proj-emoji',
      text: '   \n\t  '
    }, { agDir: tmpDir, nowMs: baseNow + 3000 });
    assert.equal(saveBlank.ok, true);
    assert.equal(saveBlank.deleted, true);
    assert.equal(saveBlank.draft, null);

    // 5) 超过 40 条时按 updatedAt 淘汰最旧条目
    for (let i = 0; i < 45; i++) {
      collector.handleComposerDraftsAction({
        action: 'save',
        scopeKey: `conv-lru-${i}`,
        text: `draft content ${i}`,
        updatedAt: baseNow + 10000 + i * 1000
      }, { agDir: tmpDir, nowMs: baseNow + 100000 });
    }
    const allAfterLru = collector.handleComposerDraftsAction({ action: 'get' }, { agDir: tmpDir, nowMs: baseNow + 100000 });
    assert.equal(allAfterLru.count, collector.COMPOSER_DRAFT_MAX_ENTRIES);
    assert.equal(allAfterLru.drafts['conv-lru-0'], undefined, '最旧草稿须被淘汰');
    assert.ok(allAfterLru.drafts['conv-lru-44'], '最新草稿须完整保留');

    // 6) 7 天 TTL 自动过期清理
    const after8Days = collector.handleComposerDraftsAction({ action: 'get' }, {
      agDir: tmpDir,
      nowMs: baseNow + 8 * 24 * 60 * 60 * 1000
    });
    assert.equal(after8Days.count, 0, '超过 7 天草稿须自动清理');

    // 7) 删除单条与一键清空
    const delNow = baseNow + 200000;
    collector.handleComposerDraftsAction({ action: 'save', scopeKey: 'conv-del-1', text: 'a' }, { agDir: tmpDir, nowMs: delNow });
    collector.handleComposerDraftsAction({ action: 'save', scopeKey: 'conv-del-2', text: 'b' }, { agDir: tmpDir, nowMs: delNow + 100 });
    const del1 = collector.handleComposerDraftsAction({ action: 'delete', scopeKey: 'conv-del-1' }, { agDir: tmpDir, nowMs: delNow + 200 });
    assert.equal(del1.deleted, true);
    const clr = collector.handleComposerDraftsAction({ action: 'clear' }, { agDir: tmpDir, nowMs: delNow + 300 });
    assert.equal(clr.ok, true);
    assert.equal(clr.count, 0);

    // 8) 设置开关持久化且草稿文件独立于 custom_plan_v1.json
    assert.equal(collector.getPluginSettings({ agDir: tmpDir }).composerDraftPersistenceEnabled, false);
    assert.equal(collector.savePluginSettings({ uiPreferences: { composerDraftPersistenceEnabled: 'true' } }, { agDir: tmpDir }).ok, true);
    assert.equal(collector.getPluginSettings({ agDir: tmpDir }).composerDraftPersistenceEnabled, false);
    assert.equal(collector.savePluginSettings({ composerDraftPersistenceEnabled: true }, { agDir: tmpDir }).ok, true);
    assert.equal(collector.getPluginSettings({ agDir: tmpDir }).composerDraftPersistenceEnabled, true);
    assert.equal(collector.savePluginSettings({ composerDraftPersistenceEnabled: false }, { agDir: tmpDir }).ok, true);
    assert.equal(collector.getPluginSettings({ agDir: tmpDir }).composerDraftPersistenceEnabled, false);
    assert.equal(fs.existsSync(collector.getComposerDraftsStorePath(tmpDir)), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. 输入框识别隔离：仅捕获主对话输入框，严格排除设置弹窗、搜索框、插件浮层与对话内多选卡片', () => {
  const { doc, makeEl } = createMiniDom();

  const composer = makeEl('div', { class: 'surface-composer' });
  const lexicalEd = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  composer.appendChild(lexicalEd);

  const dialog = makeEl('div', { role: 'dialog' });
  const dialogEd = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  dialog.appendChild(dialogEd);

  const searchWrap = makeEl('div', { role: 'search' });
  const searchEd = makeEl('div', { contenteditable: 'true', role: 'searchbox' });
  searchWrap.appendChild(searchEd);

  const pluginHost = makeEl('div', { 'data-ag-ws-owned': 'true' });
  const pluginTa = makeEl('textarea');
  pluginHost.appendChild(pluginTa);

  const qaCard = makeEl('div', { 'data-testid': 'agent-response' });
  const qaRadio1 = makeEl('input', { type: 'radio' });
  const qaRadio2 = makeEl('input', { type: 'radio' });
  const qaCustomEd = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  qaCard.appendChild(qaRadio1);
  qaCard.appendChild(qaRadio2);
  qaCard.appendChild(qaCustomEd);

  doc.body.appendChild(composer);
  doc.body.appendChild(dialog);
  doc.body.appendChild(searchWrap);
  doc.body.appendChild(pluginHost);
  doc.body.appendChild(qaCard);

  assert.equal(AGComposerDrafts.isManagedComposerEditor(lexicalEd), true);
  assert.equal(AGComposerDrafts.isManagedComposerEditor(dialogEd), false, '不得捕获设置/模态弹窗中的输入框');
  assert.equal(AGComposerDrafts.isManagedComposerEditor(searchEd), false, '不得捕获搜索框');
  assert.equal(AGComposerDrafts.isManagedComposerEditor(pluginTa), false, '不得捕获插件自身输入框');
  assert.equal(AGComposerDrafts.isManagedComposerEditor(qaCustomEd), false, '不得捕获对话内工具卡片/多选自定义输入框');
  assert.equal(AGComposerDrafts.findMainComposerEditor(doc), lexicalEd);
});

test('3. 中文 IME 组词不截断、防抖与卸载刷盘、发送自动清理、会话切换不串稿、崩溃重启安全回填', async () => {
  const { doc, win, makeEl } = createMiniDom();
  const storage = createMemoryStorage();

  const composer = makeEl('div', { class: 'surface-composer' });
  const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  const sendBtn = makeEl('button', { type: 'submit', 'aria-label': 'Send' });
  composer.appendChild(editor);
  composer.appendChild(sendBtn);
  doc.body.appendChild(composer);

  // 模拟真实 Lexical 原子插入回调
  let lexicalInsertCalls = 0;
  editor.__lexicalEditor = {
    update(fn) { fn(); },
    __agInsertText(text) {
      lexicalInsertCalls += 1;
      editor.textContent = text;
      return true;
    }
  };

  let currentScope = 'conv-alpha';
  let currentMsgCount = 2;
  const diskStore = new Map();
  const toasts = [];

  const ctrl1 = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 60,
    enableScopePoll: false,
    getScopeKey: () => currentScope,
    getProjectId: () => 'proj-x',
    getMessageCount: () => currentMsgCount,
    getDraftRemote: async (k) => ({ ok: true, draft: diskStore.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => {
      diskStore.set(k, { text, updatedAt });
      return { ok: true };
    },
    deleteDraftRemote: async (k) => {
      diskStore.delete(k);
      return { ok: true };
    },
    clearDraftsRemote: async () => {
      diskStore.clear();
      return { ok: true };
    },
    onToast: (msg) => toasts.push(msg)
  });

  try {
    ctrl1.start();

    // A) 中文 IME 组词期不误存未确认拼音，compositionend 后 60ms 防抖落盘
    editor.textContent = 'nihao';
    doc.fire('compositionstart', { target: editor });
    doc.fire('input', { target: editor, isComposing: true });
    await new Promise((r) => setTimeout(r, 90));
    assert.equal(diskStore.has('conv-alpha'), false, 'IME 组词未结束时不得提前落盘');

    editor.textContent = '你好，帮我分析一下内存泄漏根因';
    doc.fire('compositionend', { target: editor });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(diskStore.get('conv-alpha')?.text, '你好，帮我分析一下内存泄漏根因');

    // B) 切换会话立即刷盘且绝不串稿到 conv-beta
    editor.textContent = '追加的新一段分析要求';
    doc.fire('input', { target: editor });
    currentScope = 'conv-beta';
    editor.textContent = '';
    ctrl1.syncScope();
    assert.equal(diskStore.get('conv-alpha')?.text, '追加的新一段分析要求', '切会话前须立即刷盘上一会话草稿');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(ctrl1.getStatus().bannerVisible, false, '无草稿的 conv-beta 不得误弹出 conv-alpha 的草稿');

    // C) 在 conv-beta 输入并验证 Shift+Enter 不清除、Enter 发送后自动清除
    editor.textContent = '第一行\n第二行待发送';
    doc.fire('input', { target: editor });
    win.fire('pagehide'); // 页面隐藏立即刷盘
    assert.equal(diskStore.get('conv-beta')?.text, '第一行\n第二行待发送');

    doc.fire('keydown', { key: 'Enter', shiftKey: true, target: editor });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(diskStore.has('conv-beta'), 'Shift+Enter 换行不得清除草稿');

    // 真实 Enter 发送并清空输入框 -> 自动清除草稿
    doc.fire('keydown', { key: 'Enter', shiftKey: false, target: editor });
    editor.textContent = '';
    doc.fire('input', { target: editor });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(diskStore.has('conv-beta'), false, '发送清空输入框后必须自动删除对应草稿');

    // D) 模拟新建未发会话使用 draft:new:<projectId>，点击发送按钮清空也自动删除
    currentScope = '';
    ctrl1.syncScope();
    assert.equal(ctrl1.getStatus().activeScopeKey, 'draft:new:proj-x');
    editor.textContent = '新会话草稿 <script>alert(1)</script>';
    doc.fire('input', { target: editor });
    doc.hidden = true;
    doc.fire('visibilitychange');
    doc.hidden = false;
    assert.equal(diskStore.get('draft:new:proj-x')?.text, '新会话草稿 <script>alert(1)</script>');

    // 模拟崩溃重启：清空 localStorage 热缓存，销毁旧实例，启动全新实例回到 conv-alpha（空输入框）
    ctrl1.dispose();
  } finally {
    ctrl1.dispose();
  }

  const freshStorage = createMemoryStorage();
  currentScope = 'conv-alpha';
  editor.textContent = '';
  const ctrl2 = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage: freshStorage,
    debounceMs: 60,
    enableScopePoll: false,
    getScopeKey: () => currentScope,
    getProjectId: () => 'proj-x',
    getMessageCount: () => currentMsgCount,
    getDraftRemote: async (k) => ({ ok: true, draft: diskStore.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { diskStore.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async (k) => { diskStore.delete(k); return { ok: true }; },
    clearDraftsRemote: async () => { diskStore.clear(); return { ok: true }; },
    onToast: (msg) => toasts.push(msg)
  });
  try {
    ctrl2.start();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(ctrl2.getStatus().bannerVisible, true, '冷重启回到空输入框时须从磁盘恢复并展示轻量恢复胶囊');

    const sr = ctrl2.getBannerHost().shadowRoot;
    const previewBtn = sr.querySelector('[data-testid="ag-composer-draft-preview"]');
    const previewBox = sr.querySelector('[data-testid="ag-composer-draft-preview-box"]');
    assert.equal(previewBox.hidden, true);
    previewBtn.click();
    assert.equal(previewBox.hidden, false);
    assert.equal(previewBox.textContent, '追加的新一段分析要求');

    // 点击「恢复」使用 Lexical 兼容原子回填
    sr.querySelector('[data-testid="ag-composer-draft-restore"]').click();
    assert.equal(lexicalInsertCalls, 1);
    assert.equal(editor.textContent, '追加的新一段分析要求');
    assert.equal(ctrl2.getStatus().bannerVisible, false);

    // 绝不覆盖用户已经开始输入的新文字
    currentScope = 'draft:new:proj-x';
    editor.textContent = '';
    ctrl2.syncScope();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(ctrl2.getStatus().bannerVisible, true);
    editor.textContent = '用户新输入的内容';
    const refused = AGComposerDrafts.restoreDraftIntoEditor(editor, '旧草稿', { document: doc, window: win });
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, 'editor_not_empty');
    assert.equal(editor.textContent, '用户新输入的内容');

    // 点击「丢弃」从磁盘和缓存双端删除
    const sr2 = ctrl2.getBannerHost().shadowRoot;
    sr2.querySelector('[data-testid="ag-composer-draft-discard"]').click();
    assert.equal(diskStore.has('draft:new:proj-x'), false);
    assert.equal(ctrl2.getStatus().bannerVisible, false);

    // 消息数增加且输入框清空 -> 自动删除残留草稿
    currentScope = 'conv-alpha';
    editor.textContent = '';
    currentMsgCount = 2;
    ctrl2.syncScope();
    currentMsgCount = 3;
    ctrl2.syncScope();
    assert.equal(diskStore.has('conv-alpha'), false, '消息数增长且输入框为空时须自动清理草稿');

    // 一键清空全部草稿 + 幂等 dispose/start
    diskStore.set('conv-z', { text: '残余', updatedAt: Date.now() });
    await ctrl2.clearAllDrafts();
    assert.equal(diskStore.size, 0);
    ctrl2.dispose();
    ctrl2.dispose();
    assert.equal(ctrl2.getStatus().started, false);
  } finally {
    ctrl2.dispose();
  }
});

test('4. 三端桥接契约、IDE 精简包排除、设置页开关接线与三语无括号约束核验', () => {
  const { generateMeterPreloadCode } = require('../lib/modular-installer');
  const preload = generateMeterPreloadCode();
  assert.ok(preload.includes('composerDrafts:'), 'Preload 须暴露 composerDrafts');
  assert.ok(preload.includes('context-meter:composer-drafts'));

  const meterMainSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  assert.match(meterMainSrc, /ipcMain\.handle\('context-meter:composer-drafts'/);

  const liveHostSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');
  assert.ok(liveHostSrc.includes("'/composer-drafts'"));

  const buildRendererSrc = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'build-renderer.js'), 'utf8');
  assert.ok(buildRendererSrc.includes("'composer-drafts.js'"), 'composer-drafts.js 须加入 IDE_EXCLUDED_RENDERER_MODULES');

  const settingsUiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.ok(settingsUiSrc.includes('data-ag-ns-switch="composerDraftPersistenceEnabled"'));
  assert.ok(settingsUiSrc.includes('data-ag-ns-action="clearComposerDrafts"'));

  const rendererMainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.equal(rendererMainSrc.includes('callLiveHttpRoute'), false, '渲染层严禁出现 callLiveHttpRoute');

  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    for (const [k, v] of Object.entries(AGComposerDrafts.COMPOSER_DRAFTS_I18N[lang])) {
      assert.equal(/[()（）]/.test(v), false, `composer-drafts ${lang}.${k} 不得包含括号: ${v}`);
    }
  }
});

test('5. 真实 Chromium CDP：Lexical 受控输入框合成 paste 恢复、预览防 XSS 与丢弃清理', async (t) => {
  const http = require('node:http');
  const { spawn } = require('node:child_process');
  const { findBrowserExecutable, CdpClient } = require('./host-settings-browser-fixture.js');

  const browser = findBrowserExecutable();
  if (!browser.path) {
    t.skip(`未找到可用 Chromium/Edge 浏览器，跳过真实渲染验证 (checked: ${browser.checked.join(', ')})`);
    return;
  }

  const rootDir = path.resolve(__dirname, '..');
  const draftsJs = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'composer-drafts.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Composer Drafts Recovery Verification</title>
<style>
  body { margin: 0; padding: 24px; background: #18191e; color: #f4f4f6; font-family: system-ui, sans-serif; }
  .surface-composer { margin-top: 260px; padding: 12px; border: 1px solid #3f3f46; border-radius: 10px; background: #22242c; width: 520px; }
  [data-lexical-editor="true"] { min-height: 44px; outline: none; white-space: pre-wrap; }
</style>
</head>
<body>
<div class="surface-composer">
  <div id="lex-editor" data-lexical-editor="true" contenteditable="true" role="textbox"></div>
</div>
<script src="/composer-drafts.js"></script>
<script>
  const editor = document.getElementById('lex-editor');
  window.__pastePayloads = [];
  // 模拟真实 Lexical PASTE_COMMAND 监听器：同步 preventDefault 并写入编辑器
  editor.addEventListener('paste', (ev) => {
    const txt = ev.clipboardData ? ev.clipboardData.getData('text/plain') : '';
    window.__pastePayloads.push(txt);
    ev.preventDefault();
    editor.textContent = txt;
  });
  window.__diskDrafts = {
    'conv-crash-1': {
      text: '崩溃前未发送的长提示词 <img src=x onerror=window.__xssHit=true>',
      updatedAt: Date.now() - 120000
    }
  };
  window.__draftCtrl = window.AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document,
    window,
    storage: localStorage,
    enableScopePoll: false,
    getScopeKey: () => 'conv-crash-1',
    getDraftRemote: async (k) => ({ ok: true, draft: window.__diskDrafts[k] || null }),
    saveDraftRemote: async (k, text, updatedAt) => { window.__diskDrafts[k] = { text, updatedAt }; return { ok: true }; },
    deleteDraftRemote: async (k) => { delete window.__diskDrafts[k]; return { ok: true }; },
    clearDraftsRemote: async () => { window.__diskDrafts = {}; return { ok: true }; }
  });
  window.__draftCtrl.start();
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/composer-drafts.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(draftsJs);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const cdpPort = 22222 + Math.floor(Math.random() * 4000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-drafts-e2e-'));
  const chromeProc = spawn(browser.path, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=900,600',
    `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    let targetWs = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      try {
        const resp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        const list = await resp.json();
        const page = list.find((x) => x.type === 'page' && String(x.url || '').startsWith(`http://127.0.0.1:${port}`));
        if (page?.webSocketDebuggerUrl) { targetWs = page.webSocketDebuggerUrl; break; }
      } catch { }
      await new Promise((r) => setTimeout(r, 120));
    }
    assert.ok(targetWs, '必须连上 Chromium CDP');

    cdp = new CdpClient(targetWs);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    const waitEnd = Date.now() + 5000;
    while (Date.now() < waitEnd) {
      const ok = await cdp.evaluate(`Boolean(document.getElementById('ag-composer-drafts-host')?.shadowRoot?.querySelector('[data-testid="ag-composer-draft-banner"]'))`);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    const previewRes = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-composer-drafts-host').shadowRoot;
      sr.querySelector('[data-testid="ag-composer-draft-preview"]').click();
      const box = sr.querySelector('[data-testid="ag-composer-draft-preview-box"]');
      return {
        hidden: box.hidden,
        text: box.textContent,
        xssHit: Boolean(window.__xssHit)
      };
    })()`);
    assert.equal(previewRes.hidden, false);
    assert.ok(previewRes.text.includes('<img src=x onerror=window.__xssHit=true>'));
    assert.equal(previewRes.xssHit, false, '草稿预览必须以纯文本渲染，杜绝 XSS');

    const restoreRes = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-composer-drafts-host').shadowRoot;
      sr.querySelector('[data-testid="ag-composer-draft-restore"]').click();
      return {
        editorText: document.getElementById('lex-editor').textContent,
        pastePayloads: window.__pastePayloads,
        bannerVisible: window.__draftCtrl.getStatus().bannerVisible
      };
    })()`);
    assert.equal(restoreRes.editorText, '崩溃前未发送的长提示词 <img src=x onerror=window.__xssHit=true>');
    assert.equal(restoreRes.pastePayloads.length, 1, 'Lexical 编辑器须优先走单次 synthetic ClipboardEvent paste 通道');
    assert.equal(restoreRes.bannerVisible, false);
  } finally {
    try { cdp?.close(); } catch { }
    try { chromeProc.kill(); } catch { }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});

test('6. 回归加固与 Live HTTP 回环：延迟挂载恢复、新会话首条发送转 UUID 清理、发送按钮/Ctrl+Enter、防乱序覆盖、零空闲写盘与真实 HTTP 路由', async () => {
  const http = require('node:http');
  const { createLiveRequestHandler } = require('../lib/live-host');

  // 1) 后端零空闲写盘 + 防乱序旧时间戳覆盖新草稿
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-drafts-hardened-'));
  const storePath = collector.getComposerDraftsStorePath(tmpDir);
  try {
    const delEmpty = collector.handleComposerDraftsAction({ action: 'delete', scopeKey: 'conv-nonexist' }, { agDir: tmpDir, nowMs: 1797000000000 });
    assert.equal(delEmpty.ok, true);
    assert.equal(delEmpty.deleted, false);
    assert.equal(fs.existsSync(storePath), false, '不存在草稿时 delete 不得在磁盘创建空文件');

    const clrEmpty = collector.handleComposerDraftsAction({ action: 'clear' }, { agDir: tmpDir, nowMs: 1797000000000 });
    assert.equal(clrEmpty.ok, true);
    assert.equal(fs.existsSync(storePath), false, '不存在草稿文件时 clear 不得触发写盘');

    const newer = collector.handleComposerDraftsAction({
      action: 'save',
      scopeKey: 'conv-order',
      text: '最新草稿版本',
      updatedAt: 1797000005000
    }, { agDir: tmpDir, nowMs: 1797000005000 });
    assert.equal(newer.saved, true);

    const stale = collector.handleComposerDraftsAction({
      action: 'save',
      scopeKey: 'conv-order',
      text: '延迟到达的旧草稿',
      updatedAt: 1797000002000
    }, { agDir: tmpDir, nowMs: 1797000006000 });
    assert.equal(stale.ok, true);
    assert.equal(stale.saved, false);
    assert.equal(stale.stale, true);
    assert.equal(stale.draft.text, '最新草稿版本', '乱序到达的旧 save 不得覆盖更新的草稿');

    // 2) 冷启动时 React 尚未挂载编辑器 -> 后挂载后 syncScope 自动补检并展示恢复胶囊 + resize 重定位
    const { doc, win, makeEl } = createMiniDom();
    const storage = createMemoryStorage();
    const disk = new Map([['conv-lazy', { text: '崩溃前待恢复的长草稿', updatedAt: Date.now() - 30000 }]]);
    let scope = 'conv-lazy';
    const ctrl = AGComposerDrafts.createComposerDraftsController({
      enabled: true,
      document: doc,
      window: win,
      storage,
      debounceMs: 80,
      enableScopePoll: false,
      getScopeKey: () => scope,
      getProjectId: () => 'proj-lazy',
      getDraftRemote: async (k) => ({ ok: true, draft: disk.get(k) || null }),
      saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
      deleteDraftRemote: async (k) => { disk.delete(k); return { ok: true }; },
      clearDraftsRemote: async () => { disk.clear(); return { ok: true }; }
    });
    try {
      // start() 时 DOM 尚无输入框
      ctrl.start();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(ctrl.getStatus().bannerVisible, false);

      // 模拟 React 稍后挂载主输入框与发送按钮
      const composer = makeEl('div', { class: 'surface-composer' });
      composer.getBoundingClientRect = () => ({ left: 120, top: 640, width: 500, height: 80 });
      const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
      const sendBtn = makeEl('button', { 'aria-label': '发送' });
      composer.appendChild(editor);
      composer.appendChild(sendBtn);
      doc.body.appendChild(composer);

      // syncScope 在同会话下自动补检并弹出恢复胶囊
      ctrl.syncScope();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(ctrl.getStatus().bannerVisible, true, '输入框延迟挂载后 syncScope 必须自动补做恢复检查');

      // 窗口 resize 重定位胶囊并夹紧预览最大高度
      win.innerWidth = 900;
      win.innerHeight = 500;
      composer.getBoundingClientRect = () => ({ left: 80, top: 380, width: 420, height: 70 });
      win.fire('resize');
      const wrapEl = ctrl.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-banner"]');
      assert.equal(wrapEl.style.left, '80px');
      assert.equal(wrapEl.style.width, '420px');

      // 3) 新建会话（draft:new:proj-lazy）在防抖窗口内按 Ctrl+Enter 发送并直接跳转 /c/<uuid>：
      //    必须删除 draft:new:proj-lazy 而不得把刚发出的文本刷盘残留
      scope = '';
      ctrl.syncScope();
      assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-lazy');
      editor.textContent = '新会话首条发送内容';
      doc.fire('input', { target: editor });
      assert.equal(ctrl.getStatus().hasPendingDebounce, true);
      doc.fire('keydown', { key: 'Enter', ctrlKey: true, shiftKey: false, target: editor });
      // 模拟宿主立即清空并切到新会话 UUID（在 80ms 防抖结束之前）
      editor.textContent = '';
      scope = '11112222-3333-4444-8555-666677778888';
      ctrl.syncScope();
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(disk.has('draft:new:proj-lazy'), false, '新会话首条发送转 UUID 后不得残留 draft:new:* 草稿');
      assert.equal(JSON.parse(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}')['draft:new:proj-lazy'], undefined);

      // 4) 真实点击发送按钮并清空编辑器 -> 自动删除草稿
      editor.textContent = '点击发送按钮测试';
      doc.fire('input', { target: editor });
      ctrl.flushPendingDraft();
      assert.equal(disk.get('11112222-3333-4444-8555-666677778888')?.text, '点击发送按钮测试');
      sendBtn.click();
      editor.textContent = '';
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(disk.has('11112222-3333-4444-8555-666677778888'), false, '点击发送按钮清空输入框后须自动删除草稿');
    } finally {
      ctrl.dispose();
    }

    // 5) 真实 Live HTTP 本地回环 /composer-drafts 往返测试（严格隔离 AG_DIR / AG_METER_STATE_DIR）
    const prevAgDir = process.env.AG_DIR;
    const prevStateDir = process.env.AG_METER_STATE_DIR;
    process.env.AG_DIR = tmpDir;
    process.env.AG_METER_STATE_DIR = tmpDir;
    const secret = 'test-live-secret-pr2';
    const allowedOrigin = 'http://127.0.0.1:2';
    const handler = createLiveRequestHandler({
      secret,
      api: { origin: allowedOrigin, origins: [allowedOrigin] },
      backendSource: 'live-http'
    });
    const srv = http.createServer(handler);
    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const { port } = srv.address();
    try {
      const postDrafts = async (bodyObj, token = secret, origin = allowedOrigin) => {
        const res = await fetch(`http://127.0.0.1:${port}/composer-drafts`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: origin,
            'x-ag-context-token': token
          },
          body: JSON.stringify(bodyObj)
        });
        const text = await res.text();
        return { status: res.status, data: text ? JSON.parse(text) : null };
      };

      assert.equal((await postDrafts({ action: 'get' }, 'bad-token')).status, 403);
      assert.equal((await postDrafts({ action: 'get' }, secret, 'https://evil.example.com')).status, 403);

      const saved = await postDrafts({ action: 'save', scopeKey: 'conv-http-1', text: 'Live HTTP 草稿内容' });
      assert.equal(saved.status, 200);
      assert.equal(saved.data.ok, true);
      assert.equal(saved.data.saved, true);
      assert.equal(saved.data.backendSource, 'live-http');

      const got = await postDrafts({ action: 'get', scopeKey: 'conv-http-1' });
      assert.equal(got.status, 200);
      assert.equal(got.data.draft?.text, 'Live HTTP 草稿内容');

      const del = await postDrafts({ action: 'delete', scopeKey: 'conv-http-1' });
      assert.equal(del.status, 200);
      assert.equal(del.data.deleted, true);

      const cleared = await postDrafts({ action: 'clear' });
      assert.equal(cleared.status, 200);
      assert.equal(cleared.data.count, 0);
    } finally {
      await new Promise((resolve) => srv.close(() => resolve()));
      if (prevAgDir === undefined) delete process.env.AG_DIR;
      else process.env.AG_DIR = prevAgDir;
      if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
      else process.env.AG_METER_STATE_DIR = prevStateDir;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('7. 安全与边界加固：拒绝原型污染及 Object.prototype 键、空原型映射隔离与三端桥接宿主路径注入拦截', async () => {
  const http = require('node:http');
  const { createLiveRequestHandler } = require('../lib/live-host');
  const { createIdeBridge } = require('../lib/ide-bridge');
  const { registerMeterIpcHandlers } = require('../lib/meter-main');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-drafts-sec-safe-'));
  const evilDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-drafts-sec-evil-'));
  const baseNow = 1797000000000;
  const forbiddenKeys = [
    '__proto__',
    '__PROTO__',
    'constructor',
    'Constructor',
    'prototype',
    'toString',
    'valueOf',
    'hasOwnProperty',
    'isPrototypeOf',
    'propertyIsEnumerable',
    'toLocaleString',
    '__defineGetter__'
  ];

  try {
    // 1) 后端拒绝所有原型污染 / Object.prototype 键以及非字符串 scopeKey
    for (const badKey of forbiddenKeys) {
      assert.equal(collector.normalizeComposerDraftScopeKey(badKey), '', `后端必须拒绝非法键: ${badKey}`);

      const getRes = collector.handleComposerDraftsAction(
        { action: 'get', scopeKey: badKey },
        { agDir: tmpDir, nowMs: baseNow }
      );
      assert.equal(getRes.ok, false, `get 必须拒绝 ${badKey}`);
      assert.equal(getRes.error, 'invalid_scope_key');
      assert.equal(getRes.draft, null, `get(${badKey}) 不得泄露 Object.prototype 属性`);

      const saveRes = collector.handleComposerDraftsAction(
        { action: 'save', scopeKey: badKey, text: 'malicious draft' },
        { agDir: tmpDir, nowMs: baseNow }
      );
      assert.equal(saveRes.ok, false, `save 必须拒绝 ${badKey}`);
      assert.equal(saveRes.error, 'invalid_scope_key');

      const delRes = collector.handleComposerDraftsAction(
        { action: 'delete', scopeKey: badKey },
        { agDir: tmpDir, nowMs: baseNow }
      );
      assert.equal(delRes.ok, false, `delete 必须拒绝 ${badKey}`);
      assert.equal(delRes.error, 'invalid_scope_key');
    }

    assert.equal(fs.existsSync(collector.getComposerDraftsStorePath(tmpDir)), false, '非法键 save 不得创建磁盘文件');
    assert.equal(({}).text, undefined, 'Object.prototype 不得被污染');

    for (const nonStringKey of [{ toString: () => 'conv-obj' }, ['conv-arr'], 12345, 0]) {
      const r = collector.handleComposerDraftsAction(
        { action: 'get', scopeKey: nonStringKey },
        { agDir: tmpDir, nowMs: baseNow }
      );
      assert.equal(r.ok, false);
      assert.equal(r.error, 'invalid_scope_key');
      assert.equal(r.draft, null);
    }

    // 2) 磁盘 JSON 被手动注入原型键时，加载与清洗自动剔除并返回 null-prototype 映射
    const storePath = collector.getComposerDraftsStorePath(tmpDir);
    fs.writeFileSync(storePath, JSON.stringify({
      version: '1.0.0',
      entries: JSON.parse(
        `{"__proto__":{"text":"pwn","updatedAt":${baseNow}},"constructor":{"text":"pwn2","updatedAt":${baseNow}},"prototype":{"text":"pwn3","updatedAt":${baseNow}},"toString":{"text":"pwn4","updatedAt":${baseNow}},"conv-clean":{"text":"正常草稿","updatedAt":${baseNow}}}`
      )
    }), 'utf8');

    const loaded = collector.loadComposerDraftsStore(tmpDir, baseNow + 1000);
    assert.equal(Object.getPrototypeOf(loaded.entries), null, '后端 entries 必须为 null-prototype 映射');
    assert.deepEqual(Object.keys(loaded.entries), ['conv-clean']);
    assert.equal(loaded.entries.toString, undefined);
    assert.equal(loaded.entries.constructor, undefined);
    assert.equal(loaded.prunedCount, 4);

    const allGet = collector.handleComposerDraftsAction({ action: 'get' }, { agDir: tmpDir, nowMs: baseNow + 1000 });
    assert.equal(allGet.ok, true);
    assert.equal(Object.getPrototypeOf(allGet.drafts), null);
    assert.equal(allGet.drafts.toString, undefined);
    assert.equal(allGet.drafts['conv-clean']?.text, '正常草稿');

    // 3) 渲染层 scopeKey 归一化、localStorage 缓存清洗与控制器查找隔离
    for (const badKey of forbiddenKeys) {
      assert.equal(AGComposerDrafts.isForbiddenScopeKey(badKey), true);
      assert.equal(AGComposerDrafts.normalizeStrictScopeKey(badKey), '');
      assert.equal(
        AGComposerDrafts.normalizeScopeKey(badKey, 'proj-sec'),
        'draft:new:proj-sec',
        `前端 normalizeScopeKey 必须拒绝 ${badKey} 并回退到安全新会话作用域`
      );
    }
    assert.equal(AGComposerDrafts.normalizeScopeKey('', '__proto__'), 'draft:new:default');
    assert.equal(AGComposerDrafts.normalizeScopeKey('', 'constructor'), 'draft:new:default');

    const pollutedCache = JSON.parse(
      `{"__proto__":{"text":"bad1","updatedAt":${baseNow}},"constructor":{"text":"bad2","updatedAt":${baseNow}},"prototype":{"text":"bad3","updatedAt":${baseNow}},"toString":{"text":"bad4","updatedAt":${baseNow}},"conv-ok":{"text":"ok","updatedAt":${baseNow}}}`
    );
    const sanitizedCache = AGComposerDrafts.sanitizeLocalCache(pollutedCache, baseNow + 1000);
    assert.equal(Object.getPrototypeOf(sanitizedCache), null, '前端热缓存清洗结果必须为 null-prototype 映射');
    assert.deepEqual(Object.keys(sanitizedCache), ['conv-ok']);
    assert.equal(sanitizedCache.toString, undefined);

    const { doc, win, makeEl } = createMiniDom();
    const composer = makeEl('div', { class: 'surface-composer' });
    const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
    composer.appendChild(editor);
    doc.body.appendChild(composer);
    const storage = createMemoryStorage();
    storage.setItem(
      AGComposerDrafts.LOCAL_CACHE_KEY,
      `{"__proto__":{"text":"evil","updatedAt":${baseNow}},"toString":{"text":"evil2","updatedAt":${baseNow}},"constructor":{"text":"evil3","updatedAt":${baseNow}}}`
    );
    const remoteDeleteCalls = [];
    const ctrl = AGComposerDrafts.createComposerDraftsController({
      enabled: true,
      document: doc,
      window: win,
      storage,
      now: () => baseNow + 1000,
      enableScopePoll: false,
      getScopeKey: () => 'toString',
      getProjectId: () => 'proj-sec',
      deleteDraftRemote: async (k) => { remoteDeleteCalls.push(k); return { ok: true }; }
    });
    try {
      ctrl.start();
      assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-sec');
      assert.equal(ctrl.getStatus().bannerVisible, false);
      assert.equal(ctrl.getStatus().cachedCount, 0);
      ctrl.deleteDraftForScope('__proto__', { forceRemote: true });
      ctrl.deleteDraftForScope('constructor', { forceRemote: true });
      ctrl.deleteDraftForScope('toString', { forceRemote: true });
      assert.deepEqual(remoteDeleteCalls, [], '非法原型键不得触发远端删除请求');
    } finally {
      ctrl.dispose();
    }

    // 4) 宿主路径注入拦截：直接调用 + meter-main IPC + live-host HTTP + ide-bridge 均不得信任渲染层传入的 overridePathOrDir / agDir / settingsPath
    const injectedPayload = {
      action: 'save',
      scopeKey: 'conv-host-guard',
      text: '仅允许写入受控状态目录',
      overridePathOrDir: evilDir,
      agDir: evilDir,
      settingsPath: path.join(evilDir, 'hijack.json'),
      options: { overridePathOrDir: evilDir, agDir: evilDir, settingsPath: path.join(evilDir, 'hijack.json') }
    };

    // 4a) collector.handleComposerDraftsAction 直接调用忽略 payload 中的路径覆盖字段
    const directRes = collector.handleComposerDraftsAction(injectedPayload, { agDir: tmpDir, nowMs: baseNow + 2000 });
    assert.equal(directRes.ok, true);
    assert.equal(directRes.saved, true);
    assert.deepEqual(fs.readdirSync(evilDir), [], 'payload 中的路径覆盖字段绝不得在 evilDir 写盘');

    // 4b) ide-bridge 路由剥离宿主路径字段且不透传到 options
    let capturedBridgeReq = null;
    let capturedBridgeOpts = null;
    const spyBridge = createIdeBridge({
      ...isolatedIdeOptions(bridgeProfile.homeDir),
      handleComposerDraftsAction: (req, opts) => {
        capturedBridgeReq = req;
        capturedBridgeOpts = opts;
        return { ok: true, echoed: req };
      }
    });
    const spyRes = await spyBridge.dispatch('/composer-drafts', injectedPayload);
    assert.equal(spyRes.ok, true);
    assert.equal(Object.prototype.hasOwnProperty.call(capturedBridgeReq, 'overridePathOrDir'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(capturedBridgeReq, 'agDir'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(capturedBridgeReq, 'settingsPath'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(capturedBridgeReq, 'options'), false);
    assert.deepEqual(capturedBridgeOpts, {});

    // 4c) 隔离 AG_DIR / AG_METER_STATE_DIR 后实测 meter-main IPC、live-host HTTP 与默认 ide-bridge
    const prevAgDir = process.env.AG_DIR;
    const prevStateDir = process.env.AG_METER_STATE_DIR;
    process.env.AG_DIR = tmpDir;
    process.env.AG_METER_STATE_DIR = tmpDir;
    const secret = 'test-live-secret-pr2-sec';
    const allowedOrigin = 'http://127.0.0.1:2';
    const srv = http.createServer(createLiveRequestHandler({
      secret,
      api: { origin: allowedOrigin, origins: [allowedOrigin] },
      backendSource: 'live-http'
    }));
    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const { port } = srv.address();
    try {
      // meter-main IPC
      const ipcHandlers = new Map();
      registerMeterIpcHandlers({ handle: (ch, fn) => ipcHandlers.set(ch, fn) });
      const draftsIpc = ipcHandlers.get('context-meter:composer-drafts');
      assert.equal(typeof draftsIpc, 'function');
      const localFrame = { url: 'https://127.0.0.1:5173/' };
      const localEv = { senderFrame: localFrame, sender: { mainFrame: localFrame } };

      const ipcSave = await draftsIpc(localEv, { ...injectedPayload, scopeKey: 'conv-ipc-guard' });
      assert.equal(ipcSave.ok, true);
      assert.equal(ipcSave.saved, true);
      const ipcBad = await draftsIpc(localEv, { action: 'get', scopeKey: 'toString' });
      assert.equal(ipcBad.ok, false);
      assert.equal(ipcBad.error, 'invalid_scope_key');
      assert.equal(ipcBad.draft, null);

      const ipcBadConvId = await draftsIpc(localEv, { action: 'get', conversationId: 'hasOwnProperty' });
      assert.equal(ipcBadConvId.ok, false);
      assert.equal(ipcBadConvId.error, 'invalid_scope_key');
      assert.equal(ipcBadConvId.draft, null);

      const remoteFrame = { url: 'https://evil.example.com/' };
      await assert.rejects(
        () => draftsIpc({ senderFrame: remoteFrame, sender: { mainFrame: remoteFrame } }, { action: 'get' }),
        /仅允许本机主聊天窗口/
      );

      // live-host HTTP
      const postSec = async (bodyObj) => {
        const res = await fetch(`http://127.0.0.1:${port}/composer-drafts`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: allowedOrigin,
            'x-ag-context-token': secret
          },
          body: JSON.stringify(bodyObj)
        });
        return { status: res.status, data: await res.json() };
      };
      const httpSave = await postSec({ ...injectedPayload, scopeKey: 'conv-http-guard' });
      assert.equal(httpSave.status, 200);
      assert.equal(httpSave.data.ok, true);
      assert.equal(httpSave.data.saved, true);

      const httpBadProto = await postSec({ action: 'save', scopeKey: '__proto__', text: 'evil' });
      assert.equal(httpBadProto.status, 200);
      assert.equal(httpBadProto.data.ok, false);
      assert.equal(httpBadProto.data.error, 'invalid_scope_key');

      const httpBadToString = await postSec({ action: 'get', scopeKey: 'toString' });
      assert.equal(httpBadToString.status, 200);
      assert.equal(httpBadToString.data.ok, false);
      assert.equal(httpBadToString.data.error, 'invalid_scope_key');
      assert.equal(httpBadToString.data.draft, null);

      // 默认 ide-bridge（走真实 collector）
      const realBridge = createIdeBridge(isolatedIdeOptions(bridgeProfile.homeDir));
      const realBridgeSave = await realBridge.dispatch('/composer-drafts', { ...injectedPayload, scopeKey: 'conv-bridge-guard' });
      assert.equal(realBridgeSave.ok, true);
      assert.equal(realBridgeSave.saved, true);
      const realBridgeBad = await realBridge.dispatch('/composer-drafts', { action: 'get', scopeKey: 'constructor' });
      assert.equal(realBridgeBad.ok, false);
      assert.equal(realBridgeBad.error, 'invalid_scope_key');
      assert.equal(realBridgeBad.draft, null);

      assert.deepEqual(fs.readdirSync(evilDir), [], '三端桥接均不得向攻击者注入的 evilDir 写入任何文件');
    } finally {
      await new Promise((resolve) => srv.close(() => resolve()));
      if (prevAgDir === undefined) delete process.env.AG_DIR;
      else process.env.AG_DIR = prevAgDir;
      if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
      else process.env.AG_METER_STATE_DIR = prevStateDir;
    }

    // 5) 畸形字段防御：null-prototype action、损坏信封 entries:null 不伪造幽灵草稿、save 缺失/非字符串 text 不误删、空 scopeKey+conversationId 三操作一致、未来时间戳夹紧防 TTL 绕过
    const edgeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-drafts-sec-edge-'));
    try {
      const nullProto = Object.create(null);
      assert.deepEqual(collector.handleComposerDraftsAction({ action: nullProto }, { agDir: edgeDir, nowMs: baseNow }), { ok: false, error: 'unsupported_action' });
      assert.deepEqual(collector.handleComposerDraftsAction({ action: ['get'] }, { agDir: edgeDir, nowMs: baseNow }), { ok: false, error: 'unsupported_action' });
      assert.deepEqual(collector.handleComposerDraftsAction({ action: 123 }, { agDir: edgeDir, nowMs: baseNow }), { ok: false, error: 'unsupported_action' });
      assert.equal(AGComposerDrafts.normalizeScopeKey('', nullProto), 'draft:new:default');
      assert.equal(typeof AGComposerDrafts.getDraftsCopy(nullProto), 'object');

      // 损坏信封 entries: null 或 entries: [] 不得把 version / updatedAt 元数据当成草稿读取
      const edgeStorePath = collector.getComposerDraftsStorePath(edgeDir);
      fs.writeFileSync(edgeStorePath, JSON.stringify({ version: '1.0.0', updatedAt: '2026-12-20T00:00:00.000Z', entries: null }), 'utf8');
      const loadedNullEntries = collector.loadComposerDraftsStore(edgeDir, baseNow);
      assert.deepEqual(Object.keys(loadedNullEntries.entries), [], 'entries:null 损坏信封绝不得伪造 version/updatedAt 幽灵草稿');
      fs.writeFileSync(edgeStorePath, JSON.stringify({ version: '1.0.0', updatedAt: '2026-12-20T00:00:00.000Z', entries: [] }), 'utf8');
      const loadedArrEntries = collector.loadComposerDraftsStore(edgeDir, baseNow);
      assert.deepEqual(Object.keys(loadedArrEntries.entries), [], 'entries:[] 损坏信封绝不得伪造幽灵草稿');
      fs.unlinkSync(edgeStorePath);

      // scopeKey: '' + conversationId: 'conv-compat' 在 save/get/delete 三端保持一致
      const sCompat = collector.handleComposerDraftsAction({ action: 'save', scopeKey: '', conversationId: 'conv-compat', text: '重要草稿' }, { agDir: edgeDir, nowMs: baseNow });
      assert.equal(sCompat.ok, true);
      assert.equal(sCompat.scopeKey, 'conv-compat');
      const gCompat = collector.handleComposerDraftsAction({ action: 'get', scopeKey: '', conversationId: 'conv-compat' }, { agDir: edgeDir, nowMs: baseNow + 100 });
      assert.equal(gCompat.ok, true);
      assert.equal(gCompat.draft?.text, '重要草稿');

      // save 缺失或非字符串 text 必须返回 invalid_text 且绝不误删已有草稿
      for (const badTextPayload of [
        { action: 'save', scopeKey: 'conv-compat' },
        { action: 'save', scopeKey: 'conv-compat', text: null },
        { action: 'save', scopeKey: 'conv-compat', text: 12345 },
        { action: 'save', scopeKey: 'conv-compat', text: { toString: () => '' } }
      ]) {
        const badSave = collector.handleComposerDraftsAction(badTextPayload, { agDir: edgeDir, nowMs: baseNow + 200 });
        assert.equal(badSave.ok, false);
        assert.equal(badSave.error, 'invalid_text');
      }
      assert.equal(
        collector.handleComposerDraftsAction({ action: 'get', scopeKey: 'conv-compat' }, { agDir: edgeDir, nowMs: baseNow + 300 }).draft?.text,
        '重要草稿',
        '非法非字符串 text 的 save 不得误删已有草稿'
      );

      const dCompat = collector.handleComposerDraftsAction({ action: 'delete', scopeKey: '', conversationId: 'conv-compat' }, { agDir: edgeDir, nowMs: baseNow + 400 });
      assert.equal(dCompat.ok, true);
      assert.equal(dCompat.deleted, true);

      // 未来时间戳投毒（9e15 / Infinity）必须被夹紧至 nowMs + 5min，不能绕过 7 天 TTL，也不能永久锁死后续保存
      const futureSave = collector.handleComposerDraftsAction({
        action: 'save',
        scopeKey: 'conv-future',
        text: 'future poisoned',
        updatedAt: 9e15
      }, { agDir: edgeDir, nowMs: baseNow });
      assert.equal(futureSave.ok, true);
      assert.ok(futureSave.draft.updatedAt <= baseNow + 5 * 60 * 1000, '未来 updatedAt 必须夹紧至合理时钟偏差上限');

      const after8d = collector.handleComposerDraftsAction({ action: 'get', scopeKey: 'conv-future' }, {
        agDir: edgeDir,
        nowMs: baseNow + 8 * 24 * 60 * 60 * 1000
      });
      assert.equal(after8d.draft, null, '夹紧后的未来时间戳超过 7 天 TTL 必须正常过期');

      const normalAfterSkew = collector.handleComposerDraftsAction({
        action: 'save',
        scopeKey: 'conv-future',
        text: 'legit user draft'
      }, { agDir: edgeDir, nowMs: baseNow + 6 * 60 * 1000 });
      assert.equal(normalAfterSkew.ok, true);
      assert.equal(normalAfterSkew.saved, true);
      assert.equal(normalAfterSkew.draft?.text, 'legit user draft');

      // 前端热缓存与远端恢复均拒绝 Infinity updatedAt 并夹紧未来时间戳
      const sanitizedFuture = AGComposerDrafts.sanitizeLocalCache({
        'conv-inf': { text: 'inf', updatedAt: Infinity },
        'conv-far': { text: 'far', updatedAt: 9e15 }
      }, baseNow);
      assert.equal(sanitizedFuture['conv-inf'], undefined, 'Infinity updatedAt 必须被前端缓存丢弃');
      assert.equal(sanitizedFuture['conv-far'], undefined, '读取缓存不得为异常未来时间续期');
    } finally {
      fs.rmSync(edgeDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(evilDir, { recursive: true, force: true });
  }
});

test('8. 现有系统集成：复用 AGTypingPredictor 原子写入与语音守卫、onBeforeRestore 抑制预测、避让 turn-footer/np-bar 与 #350 宿主主题色板', async () => {
  // 1) 复用 AGTypingPredictor.readEditorText 与 insertTextAtomically，并在恢复前按序调用 onBeforeRestore
  const prevTP = globalThis.AGTypingPredictor;
  const prevMark = globalThis.__AG_MARK_PLUGIN_NODE__;
  const events = [];
  const atomicCalls = [];
  const readCalls = [];
  const voicePressCalls = [];
  let voiceActiveFlag = false;
  const syncedHosts = [];
  const markedHosts = [];

  globalThis.__AG_MARK_PLUGIN_NODE__ = (node) => {
    markedHosts.push(node);
    node.setAttribute?.('data-ag-plugin-i18n', 'true');
    node.classList?.add?.('ag-i18n-skip-editor-instance');
    return node;
  };
  globalThis.AGTypingPredictor = {
    readEditorText: (el) => {
      readCalls.push(el);
      return String(el?.textContent || '').replace(/\u200B/g, '');
    },
    insertTextAtomically: (el, text) => {
      events.push('insertTextAtomically');
      atomicCalls.push({ el, text });
      el.textContent = text;
      return { ok: true, channel: 'clipboard-paste' };
    },
    createVoiceGuard: () => ({
      press(target) {
        const btn = target?.closest?.('button, [role="button"]');
        if (btn && /voice|语音/i.test(String(btn.getAttribute?.('aria-label') || ''))) {
          voicePressCalls.push(btn);
          voiceActiveFlag = true;
          return btn.closest?.('.surface-composer') || btn;
        }
        return null;
      },
      resume() {
        voiceActiveFlag = false;
      },
      active() {
        return voiceActiveFlag;
      },
      observe() {}
    })
  };

  try {
    const { doc, win, makeEl } = createMiniDom();
    const winListenerMap = new Map();
    const origWinAdd = win.addEventListener.bind(win);
    const origWinRemove = win.removeEventListener.bind(win);
    win.addEventListener = (t, fn) => {
      if (!winListenerMap.has(t)) winListenerMap.set(t, new Set());
      winListenerMap.get(t).add(fn);
      origWinAdd(t, fn);
    };
    win.removeEventListener = (t, fn) => {
      winListenerMap.get(t)?.delete(fn);
      origWinRemove(t, fn);
    };

    const composer = makeEl('div', { class: 'surface-composer' });
    composer.getBoundingClientRect = () => ({ left: 120, top: 640, right: 620, bottom: 720, width: 500, height: 80 });
    const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
    const micBtn = makeEl('button', { 'aria-label': '语音输入' });
    composer.appendChild(editor);
    composer.appendChild(micBtn);

    // 多个重叠与非重叠干扰条：
    // - 旧轮次远处的 .ag-cm-turn-footer（y=100..124，不应影响定位）
    // - 紧贴输入框上方的 .ag-cm-turn-footer（y=606..634）与堆叠的 [data-ag-np-bar]（y=572..600）
    // - 隐藏的 #ag-cm-turn-footer（应忽略）
    // - 右侧相邻分栏的 .ag-cm-turn-footer（横向无交集，应忽略）
    // - 位于输入框下方的 #ag-composer-status-bar（y=726..754，应忽略）
    const oldFooter = makeEl('div', { class: 'ag-cm-turn-footer' });
    oldFooter.getBoundingClientRect = () => ({ left: 120, top: 100, right: 620, bottom: 124, width: 500, height: 24 });
    const topFooter = makeEl('div', { class: 'ag-cm-turn-footer' });
    topFooter.getBoundingClientRect = () => ({ left: 120, top: 606, right: 620, bottom: 634, width: 500, height: 28 });
    const npBar = makeEl('div', { 'data-ag-np-bar': 'true' });
    npBar.getBoundingClientRect = () => ({ left: 120, top: 572, right: 620, bottom: 600, width: 500, height: 28 });
    const hiddenFooter = makeEl('div', { id: 'ag-cm-turn-footer' });
    hiddenFooter.hidden = true;
    hiddenFooter.getBoundingClientRect = () => ({ left: 120, top: 500, right: 620, bottom: 560, width: 500, height: 60 });
    const otherPaneFooter = makeEl('div', { class: 'ag-cm-turn-footer' });
    otherPaneFooter.getBoundingClientRect = () => ({ left: 820, top: 580, right: 1200, bottom: 630, width: 380, height: 50 });
    const bottomStatusBar = makeEl('div', { id: 'ag-composer-status-bar' });
    bottomStatusBar.getBoundingClientRect = () => ({ left: 120, top: 726, right: 620, bottom: 754, width: 500, height: 28 });

    doc.body.appendChild(oldFooter);
    doc.body.appendChild(topFooter);
    doc.body.appendChild(npBar);
    doc.body.appendChild(hiddenFooter);
    doc.body.appendChild(otherPaneFooter);
    doc.body.appendChild(bottomStatusBar);
    doc.body.appendChild(composer);

    const storage = createMemoryStorage();
    storage.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
      'conv-int-1': { text: '一段很长的崩溃前未发送草稿', updatedAt: Date.now() - 10000 }
    }));

    let activeTone = 'dark';
    const ctrl = AGComposerDrafts.createComposerDraftsController({
      enabled: true,
      document: doc,
      window: win,
      storage,
      enableScopePoll: false,
      getScopeKey: () => 'conv-int-1',
      getTheme: () => activeTone,
      syncThemeTarget: (node) => {
        syncedHosts.push(node);
        node.setAttribute?.('data-panel-tone', activeTone);
      },
      onBeforeRestore: (ed, txt) => {
        events.push(`onBeforeRestore:${txt.length}:${ed === editor}`);
      }
    });

    try {
      ctrl.start();
      assert.equal(ctrl.getStatus().bannerVisible, true);
      assert.ok(readCalls.length > 0, 'readEditorText 须优先复用 AGTypingPredictor.readEditorText');

      const host = ctrl.getBannerHost();
      assert.ok(host);
      assert.equal(host.getAttribute('data-ag-plugin-i18n'), 'true');
      assert.ok(markedHosts.includes(host), 'bannerHost 须经由 markPluginOwnedNode 标记');
      assert.equal(host.getAttribute('data-panel-tone'), 'dark');
      assert.ok(syncedHosts.includes(host));

      // 校验避让计算：vh=800，清空 topFooter(606) 与 npBar(572) -> bottom = 800 - 572 + 8 = 236px
      const wrap = host.shadowRoot.querySelector('[data-testid="ag-composer-draft-banner"]');
      assert.equal(wrap.style.bottom, '236px', '恢复胶囊须自动避让输入框上方的 .ag-cm-turn-footer 与 [data-ag-np-bar] 且不受历史轮次影响');

      // 校验 #350 宿主主题色板 CSS 令牌与 ag-host-theme-palette-change 实时响应
      const styleText = host.shadowRoot.children[0]?.textContent || '';
      for (const token of [
        'var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg,',
        'var(--ag-host-fg,',
        'var(--ag-host-border,',
        'var(--ag-host-accent,',
        'var(--ag-host-accent-text,',
        '[data-panel-tone="light"]',
        '[data-panel-tone="dark"]'
      ]) {
        assert.ok(styleText.includes(token), `草稿恢复横幅 CSS 须消费 ${token}`);
      }
      activeTone = 'light';
      win.fire('ag-host-theme-palette-change');
      assert.equal(host.getAttribute('data-panel-tone'), 'light');
      assert.equal(wrap.getAttribute('data-theme'), 'light');

      // 语音输入协同：按下麦克风按钮立刻隐藏恢复胶囊且语音激活期间不再弹出
      doc.fire('pointerdown', { target: micBtn });
      assert.equal(voicePressCalls.length, 1);
      assert.equal(ctrl.getStatus().bannerVisible, false, '点击语音输入按钮须立即隐藏恢复胶囊');
      await ctrl.checkRecovery();
      assert.equal(ctrl.getStatus().bannerVisible, false, '语音录音激活期间不得重复弹出恢复胶囊');

      // 键盘输入恢复非语音态后，可正常重新弹出恢复胶囊并点击恢复
      doc.fire('keydown', { target: editor, key: 'ArrowRight' });
      await ctrl.checkRecovery();
      assert.equal(ctrl.getStatus().bannerVisible, true);

      const restoreBtn = ctrl.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-restore"]');
      restoreBtn.click();
      assert.deepEqual(events, ['onBeforeRestore:13:true', 'insertTextAtomically'], 'onBeforeRestore 必须在原子写入之前执行');
      assert.equal(atomicCalls.length, 1, '恢复草稿须复用 AGTypingPredictor.insertTextAtomically');
      assert.equal(editor.textContent, '一段很长的崩溃前未发送草稿');
      assert.equal(ctrl.getStatus().bannerVisible, false);
    } finally {
      ctrl.dispose();
    }

    assert.equal(winListenerMap.get('ag-host-theme-palette-change')?.size || 0, 0, 'dispose 后须移除 ag-host-theme-palette-change 监听');
    assert.equal(winListenerMap.get('ag-host-theme-config-updated')?.size || 0, 0, 'dispose 后须移除 ag-host-theme-config-updated 监听');
  } finally {
    if (prevTP === undefined) delete globalThis.AGTypingPredictor;
    else globalThis.AGTypingPredictor = prevTP;
    if (prevMark === undefined) delete globalThis.__AG_MARK_PLUGIN_NODE__;
    else globalThis.__AG_MARK_PLUGIN_NODE__ = prevMark;
  }

  // 2) 静态检查 main.js 接线：syncHostSettingsThemeAttrs / onBeforeRestore + onAfterRestore (dismissNextPromptSuggestion + typingPredictorCtrl)
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('composerDraftsCtrl?.getBannerHost?.()'), 'main.js syncHostSettingsThemeAttrs 须同步 composerDraftsCtrl bannerHost');
  assert.match(mainSrc, /onBeforeRestore:\s*\(\)\s*=>\s*\{[\s\S]{0,420}dismissNextPromptSuggestion\(true\)[\s\S]{0,420}typingPredictorCtrl\.dismiss\('draft_restore'\)/);
  assert.match(mainSrc, /onAfterRestore:\s*\([^)]*\)\s*=>\s*\{[\s\S]{0,480}clearDraftRestorePredictSuppression/);
});

test('9. 真实 Chromium 联动：composer-drafts + typing-predictor + next-prompt + 语音守卫零冲突、恢复草稿零误触发预测与 turn-footer 零重叠', async (t) => {
  const { execFileSync } = require('node:child_process');
  const { pathToFileURL } = require('node:url');
  const browser = [
    process.env.AG_CM_TEST_BROWSER, process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
  ].find((file) => file && fs.existsSync(file));
  if (!browser) {
    t.skip('未找到可用 Chromium/Edge 浏览器，跳过真实联动验证');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-drafts-compat-'));
  try {
    const file = path.join(tmp, 'compat.html');
    const scripts = ['next-prompt', 'typing-prediction-fx', 'typing-predictor', 'composer-drafts']
      .map((name) => pathToFileURL(path.resolve(__dirname, '../src/renderer', name + '.js')).href)
      .map((url) => `<script src="${url}"></script>`)
      .join('\n');
    fs.writeFileSync(file, `<!doctype html><meta charset="utf-8">
      <style>
        body { margin: 0; padding: 0; background: #18181b; color: #f4f4f6; font-family: system-ui, sans-serif; }
        .wrap { position: fixed; left: 80px; bottom: 20px; width: 540px; }
        .ag-cm-turn-footer { height: 28px; margin-bottom: 6px; background: #27272a; }
        .surface-composer { padding: 12px; border: 1px solid #3f3f46; border-radius: 10px; background: #22242c; }
        [data-lexical-editor] { min-height: 36px; outline: none; }
      </style>
      <div class="wrap">
        <div class="ag-cm-turn-footer" id="tf-above">Turn stats footer</div>
        <div class="surface-composer" data-cascade-id="compat-case">
          <div><div contenteditable="true" data-lexical-editor="true" role="combobox"><p><br></p></div></div>
          <button aria-label="语音输入" id="mic-btn"><span>mic</span></button>
          <button data-testid="send-button">send</button>
        </div>
      </div>
      <script>const activeDisposers = new Set();</script>
      ${scripts}
      <script>
        (async () => {
          const check = (ok, msg) => { if (!ok) throw new Error(msg); };
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const observers = new Set();
          window.MutationObserver = class extends MutationObserver {
            observe(...args) { super.observe(...args); observers.add(this); }
            disconnect() { super.disconnect(); observers.delete(this); }
          };

          const editor = document.querySelector('[data-lexical-editor]');
          const composer = editor.closest('.surface-composer');
          const mic = document.getElementById('mic-btn');
          const footer = document.getElementById('tf-above');

          let pasteCount = 0;
          editor.addEventListener('paste', (e) => {
            e.preventDefault();
            pasteCount += 1;
            editor.textContent = e.clipboardData.getData('text/plain');
          });

          const fx = AGTypingPredictionFx.createTypingPredictionFxController({
            document, window, initialConfig: { enabled: false, predictEnabled: true }
          });
          fx.start();
          let predictCalls = 0;
          const predictor = AGTypingPredictor.createTypingPredictorController({
            window, document, debounceMs: 40,
            getRouteId: () => 'compat-case',
            getRecentTurns: () => [{ role: 'assistant', text: '上次回复内容' }],
            getFxController: () => fx,
            requestPrediction: async () => {
              predictCalls += 1;
              return { ok: true, suggestion: '不应该触发的预测建议' };
            }
          });
          predictor.start();

          localStorage.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
            'compat-case': { text: '这是一段很长的待恢复草稿内容，恢复后不应误触发预测请求', updatedAt: Date.now() - 5000 }
          }));

          let suppressTimer = null;
          const drafts = AGComposerDrafts.createComposerDraftsController({
            enabled: true,
            document, window, storage: localStorage, enableScopePoll: false,
            getScopeKey: () => 'compat-case',
            onBeforeRestore: () => {
              dismissNextPromptSuggestion(true);
              predictor.dismiss('draft_restore');
              if (predictor.isEnabled()) {
                predictor.setEnabled(false);
                clearTimeout(suppressTimer);
                suppressTimer = setTimeout(() => predictor.setEnabled(true), 220);
              }
            }
          });
          drafts.start();

          // 1) 胶囊不能与上方 .ag-cm-turn-footer 重叠
          const banner = drafts.getBannerHost()?.shadowRoot?.querySelector('[data-testid="ag-composer-draft-banner"]');
          check(Boolean(banner), '恢复胶囊必须显示');
          const br = banner.getBoundingClientRect();
          const fr = footer.getBoundingClientRect();
          check(br.bottom <= fr.top + 1, '恢复胶囊底部必须位于 .ag-cm-turn-footer 顶部之上，零重叠: ' + br.bottom + ' vs ' + fr.top);

          // 2) 快捷键进入录音态（无 click）-> 观察器在同微任务隐藏恢复胶囊
          mic.dataset.state = 'listening';
          await Promise.resolve();
          check(!drafts.getStatus().bannerVisible, '语音录音态激活时恢复胶囊须即时隐藏');
          mic.dataset.state = '';

          // 3) 恢复显示胶囊，模拟同时存在旧版 Next-Prompt 幽灵层，点击恢复
          await drafts.checkRecovery();
          check(drafts.getStatus().bannerVisible, '退出录音态后恢复胶囊应可重新展示');
          renderNextPromptGhost(composer, '旧版追问建议');
          check(nextPromptState.suggestion === '旧版追问建议', '旧版追问应已渲染');

          const beforeCalls = predictCalls;
          drafts.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-restore"]').click();
          await wait(260);
          check(pasteCount === 1, '应通过 AGTypingPredictor.insertTextAtomically 单次 paste 恢复草稿');
          check(editor.textContent.includes('这是一段很长的待恢复草稿内容'), '编辑器内容须已回填');
          check(!nextPromptState.suggestion && nextPromptState.ghostEl.hidden, '恢复草稿须清除旧版 Next-Prompt 幽灵层');
          check(predictCalls === beforeCalls, '恢复长草稿不得误触发 LLM 预测请求 (calls=' + (predictCalls - beforeCalls) + ')');

          clearTimeout(suppressTimer);
          drafts.dispose();
          disposeNextPrompt();
          predictor.dispose();
          fx.dispose();
          check(observers.size === 0, '全部模块销毁后不得残留 MutationObserver (remaining=' + observers.size + ')');
          document.body.textContent = 'PASS';
        })().catch((err) => { document.body.textContent = err.stack || String(err); });
      </script>`);
    const dom = execFileSync(browser, [
      '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
      '--user-data-dir=' + path.join(tmp, 'profile'), '--virtual-time-budget=2000',
      '--dump-dom', pathToFileURL(file).href
    ], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    assert.equal(dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim().slice(0, 500), 'PASS');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 8 });
  }
});

test('10. 真实 Chromium 深度边界：首帧挂载同步 #350 主题、跨明暗 panelBg 高对比度、动态挂入 turn-footer 实时避让、多输入框语音隔离与 260ms 重复恢复', async (t) => {
  const { execFileSync } = require('node:child_process');
  const { pathToFileURL } = require('node:url');
  const browser = [
    process.env.AG_CM_TEST_BROWSER, process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
  ].find((file) => file && fs.existsSync(file));
  if (!browser) {
    t.skip('未找到可用 Chromium/Edge 浏览器，跳过真实渲染边界验证');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-drafts-edge-'));
  try {
    const file = path.join(tmp, 'edge.html');
    const tpUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/typing-predictor.js')).href;
    const cdUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/composer-drafts.js')).href;
    fs.writeFileSync(file, `<!doctype html><meta charset="utf-8">
      <style>
        body { margin: 0; }
        #main-comp { position: fixed; left: 40px; top: 480px; width: 520px; height: 90px; }
        #other-comp { position: fixed; left: 640px; top: 480px; width: 320px; height: 90px; }
        .ag-cm-turn-footer { position: fixed; left: 40px; top: 444px; width: 520px; height: 32px; }
      </style>
      <div id="main-comp" class="surface-composer" data-cascade-id="edge-1">
        <div id="ed1" contenteditable="true" data-lexical-editor="true" role="combobox" style="height:40px"></div>
        <button id="mic1" aria-label="Voice">mic1</button>
      </div>
      <div id="other-comp" class="surface-composer" data-cascade-id="edge-2">
        <div id="ed2" contenteditable="true" data-lexical-editor="true" role="combobox" style="height:40px"></div>
        <button id="mic2" aria-label="Dictate">mic2</button>
      </div>
      <script src="${tpUrl}"></script>
      <script src="${cdUrl}"></script>
      <script>
        (async () => {
          const check = (ok, msg) => { if (!ok) throw new Error(msg); };
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const observers = new Set();
          window.MutationObserver = class extends MutationObserver {
            observe(...args) { super.observe(...args); observers.add(this); }
            disconnect() { super.disconnect(); observers.delete(this); }
          };
          const parseRgb = (s) => { const m = String(s).match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/); return m ? [+m[1], +m[2], +m[3]] : null; };
          const lum = (rgb) => {
            const [r, g, b] = rgb.map((v) => { const n = v / 255; return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4); });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

          const store = {
            [AGComposerDrafts.LOCAL_CACHE_KEY]: JSON.stringify({
              'edge-1': { text: 'Edge draft text for verification', updatedAt: Date.now() - 4000 }
            })
          };
          const memStorage = {
            getItem: (k) => store[k] || null,
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; }
          };

          let themeMode = 'dark_host_light_panel';
          let syncCalls = 0;
          const draftCtrl = AGComposerDrafts.createComposerDraftsController({
            enabled: true,
            document, window, storage: memStorage, enableScopePoll: false, lang: 'en', theme: 'dark',
            getScopeKey: () => 'edge-1',
            syncThemeTarget: (node) => {
              syncCalls += 1;
              check(node.isConnected === true, 'syncThemeTarget 调用时 bannerHost 须已连接 DOM');
              if (themeMode === 'dark_host_light_panel') {
                node.setAttribute('data-theme', 'dark');
                node.setAttribute('data-panel-tone', 'light');
                node.style.setProperty('--ag-custom-panel-bg', '#ffffff');
                node.style.setProperty('--ag-host-fg', '#ececef');
                node.style.setProperty('--ag-host-border', '#3a3a40');
                node.style.setProperty('--ag-host-accent', '#60a5fa');
                node.style.setProperty('--ag-host-accent-text', '#93c5fd');
              } else {
                node.setAttribute('data-theme', 'light');
                node.setAttribute('data-panel-tone', 'dark');
                node.style.setProperty('--ag-custom-panel-bg', '#18181b');
                node.style.setProperty('--ag-host-fg', '#18181b');
                node.style.setProperty('--ag-host-border', '#d4d4d8');
                node.style.setProperty('--ag-host-accent', '#2563eb');
                node.style.setProperty('--ag-host-accent-text', '#1d4ed8');
              }
            }
          });
          draftCtrl.start();

          // 1) 首帧挂载即同步 #350 主题且跨明暗对比度 >= 7:1
          check(syncCalls >= 1, '首次渲染恢复胶囊必须同步调用 syncThemeTarget (actual=' + syncCalls + ')');
          const bHost = draftCtrl.getBannerHost();
          const pill = bHost.shadowRoot.querySelector('.ag-cd-pill');
          const previewBtn = bHost.shadowRoot.querySelector('[data-testid="ag-composer-draft-preview"]');
          const previewEl = bHost.shadowRoot.querySelector('.ag-cd-preview');
          previewBtn.click();
          const checkContrast = (label, el) => {
            const cs = getComputedStyle(el);
            const r = ratio(parseRgb(cs.backgroundColor), parseRgb(cs.color));
            check(r >= 7, label + ' contrast too low: ' + r.toFixed(2) + ' (' + cs.color + ' on ' + cs.backgroundColor + ')');
          };
          checkContrast('dark+light pill', pill);
          checkContrast('dark+light preview', previewEl);
          themeMode = 'light_host_dark_panel';
          window.dispatchEvent(new Event('ag-host-theme-palette-change'));
          checkContrast('light+dark pill', pill);
          checkContrast('light+dark preview', previewEl);
          previewBtn.click();

          // 2) 横幅已显示后动态插入 .ag-cm-turn-footer -> 实时重排零重叠
          const tf = document.createElement('div');
          tf.className = 'ag-cm-turn-footer';
          tf.textContent = 'Dynamic turn footer';
          document.body.appendChild(tf);
          await wait(60);
          const wrapRect = bHost.shadowRoot.querySelector('.ag-cd-wrap').getBoundingClientRect();
          const tfRect = tf.getBoundingClientRect();
          check(wrapRect.bottom <= tfRect.top + 1, '动态挂载 turn-footer 后恢复胶囊须实时上移零重叠: ' + wrapRect.bottom + ' vs ' + tfRect.top);

          // 3) 点击另一输入框 (#other-comp) 的语音按钮不得误关主输入框恢复胶囊；点击主输入框语音按钮则立即隐藏
          document.getElementById('mic2').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          document.getElementById('mic2').click();
          check(draftCtrl.getStatus().bannerVisible === true, '其他输入框的语音按钮不得误关当前恢复胶囊');
          document.getElementById('mic1').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          check(draftCtrl.getStatus().bannerVisible === false, '当前输入框的语音按钮须立即隐藏恢复胶囊');
          check(observers.size === 0, '隐藏恢复胶囊后不得残留观察器 (remaining=' + observers.size + ')');

          draftCtrl.dispose();
          check(observers.size === 0, 'dispose 后不得残留观察器 (remaining=' + observers.size + ')');

          // 4) 260ms 内清空编辑器后二次恢复相同草稿，不得被 AGTypingPredictor dedup-guarded 静默跳过留空
          const ed1 = document.getElementById('ed1');
          ed1.textContent = '';
          const r1 = AGComposerDrafts.restoreDraftIntoEditor(ed1, 'Exact draft text', { document, window });
          check(r1.ok && AGComposerDrafts.readEditorText(ed1).includes('Exact draft text'), '首次恢复须成功写入');
          ed1.textContent = '';
          const r2 = AGComposerDrafts.restoreDraftIntoEditor(ed1, 'Exact draft text', { document, window });
          check(r2.ok && AGComposerDrafts.readEditorText(ed1).includes('Exact draft text'), '260ms 内清空后二次恢复必须真正写入而非空返回');

          document.body.textContent = 'PASS';
        })().catch((e) => { document.body.textContent = e.stack || String(e); });
      </script>`);
    const dom = execFileSync(browser, [
      '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
      '--user-data-dir=' + path.join(tmp, 'prof'), '--virtual-time-budget=2000',
      '--dump-dom', pathToFileURL(file).href
    ], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    assert.equal(dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim().slice(0, 500), 'PASS');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 8 });
  }
});

test('11. 全插件功能一致性：/compact 程序化提交零破坏草稿、分屏多输入框跟随焦点与状态栏、设置页清空草稿原子同步与双语搜索索引', async (t) => {
  const { execFileSync } = require('node:child_process');
  const { pathToFileURL } = require('node:url');

  const repoRoot = path.resolve(__dirname, '..');
  const mainSrc = fs.readFileSync(path.join(repoRoot, 'src', 'renderer', 'main.js'), 'utf8');
  const settingsUiSrc = fs.readFileSync(path.join(repoRoot, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');

  // 1) 源码接线检查：main.js 传入 compactSubmitInFlight 守卫、设置页清空草稿兜底清理 localStorage、双语搜索词条齐全
  assert.match(mainSrc, /isProgrammaticSubmitActive:\s*\(\)\s*=>\s*Boolean\(compactSubmitInFlight\)/,
    'main.js 必须向 createComposerDraftsController 传入 isProgrammaticSubmitActive: () => Boolean(compactSubmitInFlight)');
  assert.match(mainSrc, /actionName === 'clearComposerDrafts'[\s\S]{0,420}clearAllDrafts[\s\S]{0,260}clearAllLocal/,
    'main.js clearComposerDrafts 动作必须原子清理磁盘、localStorage 与内存恢复胶囊');
  const idxMatch = settingsUiSrc.match(/targetId:\s*'ag-ns-row-composer-draft-persistence'[\s\S]{0,240}keywords:\s*\[([^\]]+)\]/);
  assert.ok(idxMatch, 'buildPluginSettingsSearchIndex 必须收录 ag-ns-row-composer-draft-persistence');
  for (const kw of ['draft', '草稿', '恢复', '防丢', 'composer']) {
    assert.ok(idxMatch[1].includes(`'${kw}'`), `设置搜索索引必须包含双语关键词 ${kw}`);
  }

  // 2) 真实临时磁盘 + 真实 Chromium 行为验证：(a) /compact 保护、(b) 分屏多输入框定位、(c) 原子清空三端一致
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pr2-r4-consistency-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 8 }));
  const draftScope = '11111111-2222-3333-4444-555555555555';
  const origDraft = 'Important unsent architecture notes before auto-compact';
  const saveDiskRes = collector.handleComposerDraftsAction(
    { action: 'save', scopeKey: draftScope, text: origDraft, updatedAt: Date.now() - 2000 },
    { agDir: tmpDir }
  );
  assert.equal(saveDiskRes.ok, true);
  assert.equal(fs.existsSync(path.join(tmpDir, 'composer_drafts_v1.json')), true);

  let remoteResolve = null;
  let diskCleared = false;
  const memStore = {
    [AGComposerDrafts.LOCAL_CACHE_KEY]: JSON.stringify({
      [draftScope]: { text: origDraft, updatedAt: Date.now() - 2000, charCount: origDraft.length, truncated: false }
    })
  };
  const storage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null),
    setItem: (k, v) => { memStore[k] = String(v); },
    removeItem: (k) => { delete memStore[k]; }
  };

  // 使用真实 Chromium 验证 DOM 交互：分屏多 .surface-composer、/compact 合成 paste/input/keydown/click、原子清空
  const browser = [
    process.env.AG_CD_TEST_BROWSER, process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
  ].find((file) => file && fs.existsSync(file));
  assert.ok(browser, '需要系统 Chromium/Edge 执行真实浏览器验证');

  const draftsUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/composer-drafts.js')).href;
  const htmlFile = path.join(tmpDir, 'r4-pr2.html');
  fs.writeFileSync(htmlFile, `<!doctype html><meta charset="utf-8"><style>
    .surface-composer { width: 320px; min-height: 44px; padding: 6px; border: 1px solid #444; margin: 12px; }
    [data-lexical-editor="true"] { min-height: 24px; }
  </style>
  <div id="pane-left">
    <div class="surface-composer" id="comp-left">
      <div id="ed-left" data-lexical-editor="true" contenteditable="true"></div>
      <button id="send-left" data-testid="send-button" type="button">Send</button>
    </div>
  </div>
  <div id="pane-right">
    <div class="surface-composer" id="comp-right">
      <div id="ed-right" data-lexical-editor="true" contenteditable="true"></div>
      <button id="send-right" data-testid="send-button" type="button">Send</button>
    </div>
    <div id="composer-status-bar">status</div>
  </div>
  <script src="${draftsUrl}"></script>
  <script>
    (async () => {
      const check = (ok, msg) => { if (!ok) throw new Error('FAIL: ' + msg); };
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const edLeft = document.getElementById('ed-left');
      const edRight = document.getElementById('ed-right');
      const sendRight = document.getElementById('send-right');

      // (b) 多窗格 .surface-composer 定位一致性
      // b1: 无焦点时优先跟随紧邻 #composer-status-bar 的右窗格，而非盲取首个 DOM 节点
      document.body.focus?.();
      check(AGComposerDrafts.findMainComposerEditor(document) === edRight,
        '无焦点时须优先命中紧邻 #composer-status-bar 的输入框而非首个 DOM 节点');

      // b2: 左窗格编辑器获焦时立即跟随焦点窗格
      edLeft.focus();
      check(AGComposerDrafts.findMainComposerEditor(document) === edLeft,
        'document.activeElement 位于左窗格时须返回左窗格编辑器');

      // b3: 右窗格内按钮获焦时同样归属右窗格编辑器
      sendRight.focus();
      check(AGComposerDrafts.findMainComposerEditor(document) === edRight,
        '焦点位于右窗格工具按钮时须返回右窗格编辑器');

      // b4: 当 #composer-status-bar 所在窗格隐藏而另一窗格可见时（即使隐藏窗格曾持焦点），须跳过隐藏窗格并命中可见窗格
      const paneRight = document.getElementById('pane-right');
      paneRight.style.display = 'none';
      check(AGComposerDrafts.findMainComposerEditor(document) === edLeft,
        '隐藏分屏紧邻 #composer-status-bar 时须跳过隐藏窗格并命中可见窗格');
      sendRight.blur();
      check(AGComposerDrafts.findMainComposerEditor(document) === edLeft,
        '失焦后隐藏分屏紧邻 #composer-status-bar 时同样须命中可见窗格');
      paneRight.style.display = '';

      // (a) 程序化 /compact 提交保护：真实异步等待期 MutationObserver 不得误关恢复胶囊，提交完成后延迟到来的消息数增长也不得误删已有草稿
      const scope = '11111111-2222-3333-4444-555555555555';
      const origText = 'Important unsent architecture notes before auto-compact';
      const ls = {
        [AGComposerDrafts.LOCAL_CACHE_KEY]: JSON.stringify({
          [scope]: { text: origText, updatedAt: Date.now() - 3000, charCount: origText.length, truncated: false }
        })
      };
      const memStorage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(ls, k) ? ls[k] : null),
        setItem: (k, v) => { ls[k] = String(v); },
        removeItem: (k) => { delete ls[k]; }
      };
      const remoteSaves = [];
      const remoteDeletes = [];
      let remoteCleared = 0;
      let programmatic = false;
      let msgCount = 3;

      const ctrl = AGComposerDrafts.createComposerDraftsController({
        enabled: true,
        document, window, storage: memStorage, enableScopePoll: false, debounceMs: 40,
        getScopeKey: () => scope,
        getMessageCount: () => msgCount,
        isProgrammaticSubmitActive: () => programmatic,
        getDraftRemote: async () => ({ ok: true, draft: { text: origText, updatedAt: Date.now() - 3000 } }),
        saveDraftRemote: async (k, txt) => { remoteSaves.push({ k, txt }); return { ok: true }; },
        deleteDraftRemote: async (k) => { remoteDeletes.push(k); return { ok: true }; },
        clearDraftsRemote: async () => { remoteCleared += 1; return { ok: true, count: 1 }; }
      });
      ctrl.start();
      await wait(30);
      check(ctrl.getStatus().bannerVisible === true, '启动时存在未恢复草稿，须显示恢复胶囊');

      // 模拟 main.js requestOfficialCompact 真实异步时序：paste 写入后经历 45ms 等待轮询（冲刷 MutationObserver），再发送清空、退出 compactSubmitInFlight
      programmatic = true;
      edRight.focus();
      edRight.dispatchEvent(new Event('focusin', { bubbles: true }));
      edRight.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }));
      edRight.textContent = '[/compact](slashCommand;compact)';
      edRight.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(50);
      check(ctrl.getStatus().bannerVisible === true, '/compact 粘贴后异步等待期间 MutationObserver 绝不得关闭未恢复胶囊');
      edRight.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      sendRight.click();
      edRight.textContent = '';
      edRight.dispatchEvent(new Event('input', { bubbles: true }));
      programmatic = false;

      // 模拟 /compact 结束 60ms 后后端扫描延迟上报 turns.length + 1 -> syncScope 不得误删用户未恢复草稿
      await wait(60);
      msgCount = 4;
      ctrl.syncScope();

      await wait(160);
      const cachedAfterCompact = JSON.parse(memStorage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}');
      check(cachedAfterCompact[scope]?.text === origText,
        '/compact 及延迟消息数增长期间不得覆盖或删除本地草稿 (actual=' + JSON.stringify(cachedAfterCompact[scope]) + ')');
      check(remoteSaves.length === 0, '/compact 不得触发任何远端草稿写入 (actual=' + remoteSaves.length + ')');
      check(remoteDeletes.length === 0, '/compact 延迟消息数增长不得删除已持久化的用户草稿 (actual=' + remoteDeletes.length + ')');
      check(ctrl.getStatus().bannerVisible === true, '/compact 及延迟扫描后仍须保留未恢复的草稿恢复胶囊');

      // (c) 设置页原子清空：clearAllDrafts 须同步清理远端、localStorage 并立即隐藏活动恢复胶囊
      await ctrl.clearAllDrafts();
      check(remoteCleared === 1, 'clearAllDrafts 须调用远端清理接口');
      check(memStorage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) === null, 'clearAllDrafts 须清空 localStorage');
      check(ctrl.getStatus().bannerVisible === false, 'clearAllDrafts 须立即隐藏活动恢复胶囊');
      check(ctrl.getBannerHost() === null, 'clearAllDrafts 后 bannerHost 须已移除');

      // 验证 clearAllLocal() 单独调用也能立即隐藏恢复胶囊并清空 localStorage
      memStorage.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
        [scope]: { text: origText, updatedAt: Date.now() - 1000 }
      }));
      await ctrl.checkRecovery();
      check(ctrl.getStatus().bannerVisible === true, '重新恢复检查后胶囊应显示');
      ctrl.clearAllLocal();
      check(memStorage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) === null, 'clearAllLocal 须清空 localStorage');
      check(ctrl.getStatus().bannerVisible === false, 'clearAllLocal 须立即隐藏恢复胶囊');

      ctrl.dispose();
      document.body.textContent = 'PASS';
    })().catch((e) => { document.body.textContent = e.stack || String(e); });
  </script>`);

  const dom = execFileSync(browser, [
    '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
    '--user-data-dir=' + path.join(tmpDir, 'prof'), '--virtual-time-budget=2000',
    '--dump-dom', pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  assert.equal(dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim().slice(0, 500), 'PASS');

  // 2b) 验证控制器 clearAllDrafts 绑定真实磁盘 handler 后彻底清空 composer_drafts_v1.json（含延迟远端竞态与并发 syncScope 复活拦截）
  const mkNode = () => ({
    style: {}, hidden: false, textContent: '',
    setAttribute() {}, getAttribute: () => null, removeAttribute() {},
    addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {},
    attachShadow() { const sr = mkNode(); this.shadowRoot = sr; return sr; },
    querySelector: () => null, querySelectorAll: () => []
  });
  const fakeEdDisk = {
    nodeType: 1, isConnected: true, tagName: 'DIV', textContent: '',
    getAttribute: (k) => (k === 'contenteditable' ? 'true' : (k === 'data-lexical-editor' ? 'true' : null)),
    closest: selector => selector.startsWith('.surface-composer') ? fakeEdDisk : null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 200, width: 300, height: 40 })
  };
  let releaseSlowClear = null;
  let diskGetCalls = 0;
  const ctrlDisk = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: {
      addEventListener() {}, removeEventListener() {},
      querySelectorAll: (sel) => (String(sel || '').includes('lexical') ? [fakeEdDisk] : []),
      createElement: mkNode,
      body: mkNode()
    },
    window: { addEventListener() {}, removeEventListener() {} },
    storage,
    enableScopePoll: false,
    getScopeKey: () => draftScope,
    getDraftRemote: () => {
      diskGetCalls += 1;
      if (diskGetCalls === 1) {
        return new Promise((resolve) => { remoteResolve = resolve; });
      }
      return Promise.resolve(collector.handleComposerDraftsAction({ action: 'get', scopeKey: draftScope }, { agDir: tmpDir }));
    },
    clearDraftsRemote: () => new Promise((resolve) => {
      releaseSlowClear = () => {
        diskCleared = true;
        resolve(collector.handleComposerDraftsAction({ action: 'clear' }, { agDir: tmpDir }));
      };
    })
  });
  ctrlDisk.start();
  const clearPromise = ctrlDisk.clearAllDrafts();
  // 在 clearDraftsRemote 落盘前并发触发 syncScope()，绝不得从尚未清空的磁盘复活草稿
  ctrlDisk.syncScope();
  await new Promise((r) => setTimeout(r, 15));
  releaseSlowClear();
  const clearOut = await clearPromise;
  assert.equal(clearOut.ok, true);
  assert.equal(diskCleared, true);
  assert.equal(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY), null, 'clearAllDrafts 期间并发 syncScope 不得把旧草稿重新写回 localStorage');
  assert.equal(ctrlDisk.getStatus().bannerVisible, false, 'clearAllDrafts 期间并发 syncScope 不得复活恢复胶囊');
  const diskAfter = collector.handleComposerDraftsAction({ action: 'get' }, { agDir: tmpDir });
  assert.equal(diskAfter.ok, true);
  assert.equal(diskAfter.count, 0, '磁盘 composer_drafts_v1.json 必须被原子清空');
  if (typeof remoteResolve === 'function') {
    remoteResolve({ ok: true, draft: { text: 'STALE_INFLIGHT', updatedAt: Date.now() } });
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY), null, '清空前在途远端拉取晚到时不得重新写回 localStorage');
  assert.equal(ctrlDisk.getStatus().bannerVisible, false);
  ctrlDisk.dispose();
});

test('12. 清空旧损坏副本、读写失败脱敏、过期数据不续期、过时的空白保存不删除新草稿', async t => {
  const agDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cd-storage-'));
  t.after(() => fs.rmSync(agDir, { recursive: true, force: true }));
  const nowMs = 1797000000000;
  const run = payload => collector.handleComposerDraftsAction(payload, { agDir, nowMs });
  const storePath = collector.getComposerDraftsStorePath(agDir);
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  fs.writeFileSync(storePath, JSON.stringify({ entries: {
    missing: { text: 'missing' }, far: { text: 'far', updatedAt: nowMs + 12 * 86400000 },
    current: { text: 'current', updatedAt: nowMs }
  } }));
  const data = run({ action: 'get' });
  assert.deepEqual(Object.keys(data.drafts), ['current']);
  assert.equal(Object.hasOwn(data, 'path'), false);
  assert.equal(Object.hasOwn(run({ action: 'get', scopeKey: 'current' }), 'path'), false);
  assert.equal(run({ action: 'save', scopeKey: 'current', text: '  ', updatedAt: nowMs - 1 }).stale, true);
  assert.equal(run({ action: 'get', scopeKey: 'current' }).draft.text, 'current');
  fs.writeFileSync(storePath, '{"unfinished":"test-only draft');
  run({ action: 'get' });
  const folder = path.dirname(storePath);
  assert.equal(fs.readdirSync(folder).some(name => name.startsWith('composer_drafts_v1.corrupt.')), false);
  const historical = path.join(folder, 'composer_drafts_v1.corrupt.2026-10-12T12-23-34-456Z.json');
  const unrelated = path.join(folder, 'composer_drafts_v1.corrupt.manual.json');
  fs.writeFileSync(historical, 'test-only draft');
  fs.writeFileSync(unrelated, 'unrelated');
  assert.equal(run({ action: 'clear' }).ok, true);
  for (const f of [historical, storePath]) {
    if (fs.existsSync(f)) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /test-only draft/);
  }
  assert.equal(fs.readFileSync(unrelated, 'utf8'), 'unrelated');
  const { createIdeBridge } = require('../lib/ide-bridge');
  for (const throws of [false, true]) {
    const ide = createIdeBridge({ ...isolatedIdeOptions(bridgeProfile.homeDir), handleComposerDraftsAction: () => {
      if (throws) throw new Error(agDir);
      return { ok: false, error: agDir, path: agDir, message: agDir };
    } });
    const result = await ide.dispatch('/composer-drafts', { action: 'clear' });
    assert.equal(result.ok, false);
    assert.equal(JSON.stringify(result).includes(path.basename(agDir)), false);
  }
});

function draftFixture(t, options = {}) {
  const { doc, makeEl, win } = createMiniDom();
  const storage = createMemoryStorage();
  function pane(id) {
    const box = makeEl('div', { class: 'surface-composer' });
    const ed = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true', 'data-cascade-id': id });
    doc.body.appendChild(box);
    box.appendChild(ed);
    return ed;
  }
  const editor = pane('a');
  doc.activeElement = editor;
  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc, window: win, storage, enableScopePoll: false,
    getScopeKey: ed => ed?.getAttribute('data-cascade-id') || 'a', ...options
  });
  const read = () => JSON.parse(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}');
  const type = (text, ed = editor) => { ed.textContent = text; doc.fire('input', { target: ed }); };
  const seed = () => storage.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
    a: { text: 'unsent', updatedAt: Date.now() - 1000 }
  }));
  const button = action => ctrl.getBannerHost()?.shadowRoot.querySelector('[data-testid="ag-composer-draft-' + action + '"]');
  t.after(() => ctrl.dispose());
  return { doc, win, makeEl, storage, editor, ctrl, pane, read, type, seed, button };
}

test('13. 只识别可见的宿主输入框，跟随产生输入的分屏，拒绝向新窗格恢复旧稿', t => {
  const { doc, makeEl, pane, editor, seed, ctrl, button, read, type } = draftFixture(t);
  const nested = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  const choice = makeEl('div', { 'data-testid': 'user-input-step' });
  const view = makeEl('div', { 'data-testid': 'conversation-view' });
  const nestedComposer = makeEl('div', { class: 'surface-composer' });
  doc.body.appendChild(choice);
  choice.appendChild(view);
  view.appendChild(nestedComposer);
  nestedComposer.appendChild(nested);
  assert.equal(AGComposerDrafts.isManagedComposerEditor(nested), false);
  const hidden = pane('hidden');
  hidden.getClientRects = () => [];
  editor.getClientRects = () => [];
  assert.equal(AGComposerDrafts.findMainComposerEditor(doc), null);
  editor.getClientRects = () => [{}];
  const other = makeEl('div', { contenteditable: 'true', 'data-lexical-editor': 'true' });
  doc.body.appendChild(other);
  assert.equal(AGComposerDrafts.isManagedComposerEditor(other), false);
  for (const attrs of [{ 'aria-label': '搜索' }, { 'aria-modal': 'true' }, { 'aria-hidden': 'true' }, { 'data-testid': 'chat-search' }]) {
    const invalid = makeEl('div', { ...attrs, 'data-lexical-editor': 'true', contenteditable: 'true' });
    editor.parentElement.appendChild(invalid);
    assert.equal(AGComposerDrafts.isManagedComposerEditor(invalid), false);
  }
  seed();
  ctrl.start();
  const restore = button('restore');
  assert.ok(restore);
  const b = pane('b');
  doc.activeElement = b;
  editor.remove();
  restore.click();
  assert.equal(b.textContent, '');
  type('second pane', b);
  ctrl.flushPendingDraft();
  assert.equal(read().a.text, 'unsent');
  assert.equal(read().b.text, 'second pane');
  type('ignored', other);
  ctrl.flushPendingDraft();
  assert.equal(read().b.text, 'second pane');
});

test('14. 取消的 Enter、断开的输入框和会话切换不构成发送确认；真实 Lexical Enter 提交正确清理', async t => {
  const deleted = [];
  const { doc, editor, ctrl, pane, read, type } = draftFixture(t, {
    deleteDraftRemote: key => { deleted.push(key); return { ok: true }; }
  });
  ctrl.start();
  type('keep a');
  ctrl.flushPendingDraft();
  // Capture-phase already defaultPrevented -> ignored synchronously
  doc.fire('keydown', { key: 'Enter', target: editor, defaultPrevented: true });
  editor.remove();
  const b = pane('b');
  doc.activeElement = b;
  ctrl.syncScope();
  await Promise.resolve();
  assert.equal(read().a?.text, 'keep a');
  assert.deepEqual(deleted, []);

  // Target-phase Enter cancelled (preventDefault called, text stays in editor) -> draft preserved
  type('keep b', b);
  ctrl.flushPendingDraft();
  const cancelledEv = { key: 'Enter', target: b, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  doc.fire('keydown', cancelledEv);
  cancelledEv.preventDefault();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(read().b?.text, 'keep b');
  assert.deepEqual(deleted, []);

  // Non-new-chat pane removal & switch to another non-UUID pane does not count as send
  b.remove();
  const c = pane('c');
  doc.activeElement = c;
  ctrl.syncScope();
  await Promise.resolve();
  assert.equal(read().b?.text, 'keep b');
  assert.deepEqual(deleted, []);

  // Real Lexical Enter submit: capture runs with defaultPrevented=false, target calls preventDefault() and clears editor
  type('send via lexical enter', c);
  ctrl.flushPendingDraft();
  assert.equal(read().c?.text, 'send via lexical enter');
  const lexicalEv = { key: 'Enter', target: c, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  doc.fire('keydown', lexicalEv);
  lexicalEv.preventDefault();
  c.textContent = '';
  doc.fire('input', { target: c });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(read().c, undefined);
  assert.deepEqual(deleted, ['c']);
});

test('15. 丢弃使在途读取失效，程序化发送结束后的空输入不能清除未恢复草稿', async t => {
  let reply;
  let compacting = false;
  const { ctrl, editor, seed, button, read, type } = draftFixture(t, {
    getDraftRemote: () => new Promise(resolve => { reply = resolve; }),
    isProgrammaticSubmitActive: () => compacting
  });
  seed();
  ctrl.start();
  compacting = true;
  type('/compact');
  compacting = false;
  type('[/compact](slashCommand;compact)');
  type('');
  ctrl.flushPendingDraft();
  assert.equal(read().a?.text, 'unsent');
  assert.equal(ctrl.getStatus().bannerVisible, true);
  button('discard').click();
  reply({ ok: true, draft: { text: 'old response', updatedAt: Date.now() } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(read().a, undefined);
  assert.equal(ctrl.getStatus().bannerVisible, false);
  assert.equal(editor.textContent, '');
});

test('16. 清空按写入顺序等待、合并并发请求并保留清空后新输入，失败可见', async t => {
  const log = [];
  let releaseSave, releaseClear;
  const { ctrl, type, read } = draftFixture(t, {
    saveDraftRemote: (k, value) => {
      log.push(value);
      if (value === 'before') return new Promise(resolve => { releaseSave = resolve; });
      return { ok: true };
    },
    clearDraftsRemote: () => {
      log.push('clearing');
      return new Promise(resolve => { releaseClear = resolve; });
    }
  });
  ctrl.start();
  type('before');
  ctrl.flushPendingDraft();
  const one = ctrl.clearAllDrafts();
  const two = ctrl.clearAllDrafts();
  assert.deepEqual(log, ['before']);
  assert.equal(read().a, undefined);
  type('after');
  ctrl.flushPendingDraft();
  releaseSave({ ok: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(log, ['before', 'clearing']);
  releaseClear({ ok: true });
  assert.ok((await one).ok && (await two).ok);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(log, ['before', 'clearing', 'after']);
  assert.equal(read().a?.text, 'after');
  const errors = [];
  const second = draftFixture(t, {
    clearDraftsRemote: async () => { throw new Error('private/path'); },
    onToast: (msg, tone) => errors.push({ msg, tone })
  });
  second.ctrl.start();
  const failure = await second.ctrl.clearAllDrafts();
  assert.equal(failure.ok, false);
  assert.equal(errors[0]?.tone, 'err');
  assert.doesNotMatch(JSON.stringify({ failure, errors }), /private/);
});

test('disabled recovery ignores message growth and re-enables in the current pane without removing old drafts', async t => {
  let count = 1;
  const deleted = [];
  const { doc, editor, ctrl, pane, read, seed } = draftFixture(t, {
    getMessageCount: () => count,
    deleteDraftRemote: key => { deleted.push(key); return { ok: true }; }
  });
  seed();
  ctrl.start();
  ctrl.setConfig({ enabled: false });
  count++;
  ctrl.syncScope({ editorEl: editor });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(read().a?.text, 'unsent');
  assert.deepEqual(deleted, []);
  doc.activeElement = pane('b');
  ctrl.setConfig({ enabled: true });
  assert.equal(ctrl.getStatus().activeScopeKey, 'b');
  assert.equal(ctrl.getBannerHost(), null);
  assert.equal(read().a?.text, 'unsent');
});

test('an explicit home pane scope wins over a conversation route in another pane', t => {
  const { win, ctrl, type, read } = draftFixture(t, {
    getScopeKey: () => '', getProjectId: () => 'new-project'
  });
  win.location.pathname = '/c/old-chat';
  ctrl.start();
  type('new conversation');
  ctrl.flushPendingDraft();
  assert.equal(read()['draft:new:new-project']?.text, 'new conversation');
  assert.equal(read()['old-chat'], undefined);
  const fallback = draftFixture(t, { getScopeKey: undefined });
  fallback.win.location.pathname = '/c/route-only';
  fallback.ctrl.start();
  assert.equal(fallback.ctrl.getStatus().activeScopeKey, 'route-only');
});

test('controlled editors can handle paste or beforeinput without a subsequent input event', async t => {
  const { doc, editor, ctrl, read } = draftFixture(t);
  ctrl.start();
  for (const [event, text] of [['paste', 'pasted'], ['beforeinput', 'pasted and edited']]) {
    doc.fire(event, { target: editor, inputType: 'insertText', defaultPrevented: true });
    await Promise.resolve();
    editor.textContent = text;
    await new Promise(resolve => setTimeout(resolve, 35));
    ctrl.flushPendingDraft();
    assert.equal(read().a?.text, text);
  }
  doc.fire('paste', { target: editor });
  editor.textContent = 'do not persist after disabling';
  ctrl.setConfig({ enabled: false });
  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(read().a?.text, 'pasted and edited');
});

test('new panes use distinct identifiers for non-ASCII names and long workspace paths without persisting paths', t => {
  const key = project => AGComposerDrafts.normalizeScopeKey('', project);
  const prefix = '/work/' + 'project/'.repeat(15);
  assert.notEqual(key('项目甲'), key('项目乙'));
  assert.notEqual(key(prefix + 'one'), key(prefix + 'two'));
  assert.equal(key('project-id'), 'draft:new:project-id');
  assert.equal(key('项目甲'), key('项目甲'));
  for (const attr of ['data-project-path', 'data-workspace-path', 'data-workspace-uri', 'data-project-id', 'data-workspace-id']) {
    const { ctrl, editor } = draftFixture(t, { getScopeKey: () => '', getProjectId: () => 'fallback' });
    const local = '/workspace/项目甲';
    const closest = editor.closest.bind(editor);
    editor.closest = selector => selector.includes('[' + attr + ']')
      ? { getAttribute: name => name === attr ? local : null } : closest(selector);
    ctrl.start();
    assert.equal(ctrl.getStatus().activeScopeKey, key(local));
    assert.doesNotMatch(ctrl.getStatus().activeScopeKey, /workspace|项目/);
  }
});

test('a missing or non-boolean draft preference never reads, writes or deletes a draft', async t => {
  for (const enabled of [undefined, null, 'true', 1, false]) {
    const calls = [];
    const { doc, win, editor, storage } = draftFixture(t);
    const ctrl = AGComposerDrafts.createComposerDraftsController({
      document: doc, window: win, storage, enabled, enableScopePoll: false,
      getScopeKey: () => 'example',
      getDraftRemote: () => { calls.push('get'); return { ok: true }; },
      saveDraftRemote: () => { calls.push('save'); return { ok: true }; },
      deleteDraftRemote: () => { calls.push('delete'); return { ok: true }; }
    });
    t.after(() => ctrl.dispose());
    ctrl.start();
    assert.equal(ctrl.getStatus().enabled, false);
    editor.textContent = 'not opted in';
    doc.fire('input', { target: editor });
    ctrl.flushPendingDraft();
    await ctrl.checkRecovery();
    assert.deepEqual(calls, []);
    assert.ok(!storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY));
  }
});

test('built renderer: pending, missing and rejected draft preferences cannot start capture', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, bridgeProfile.homeDir, function setup() {
    localStorage.setItem('ag_composer_draft_persistence_enabled', 'true');
    const api = window.contextMeterAPI;
    const get = api.getSettings;
    const save = api.saveSettings;
    window.draftOps = [];
    window.DraftGate = { allow: false };
    api.composerDrafts = async p => {
      draftOps.push([p.action, p.text]);
      return { ok: true, draft: null };
    };
    api.getSettings = async () => {
      const s = await get();
      delete s.uiPreferences.composerDraftPersistenceEnabled;
      return s;
    };
    api.saveSettings = p => {
      if (p.composerDraftPersistenceEnabled !== true) return save(p);
      return new Promise(resolve => {
        DraftGate.finish = () => {
          DraftGate.finish = null;
          resolve(DraftGate.allow ? save(p) : { ok: false, error: 'not saved' });
        };
      });
    };
    const composer = document.createElement('div');
    composer.className = 'surface-composer';
    composer.innerHTML = '<div data-lexical-editor="true" contenteditable="true" role="textbox" style="min-height:44px"></div>';
    document.body.append(composer);
    window.field = composer.firstElementChild;
    window.writeExample = text => {
      field.textContent = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      window.dispatchEvent(new Event('pagehide'));
    };
  });
  if (!page) return;
  const { evaluate, click, waitFor } = page;
  await waitFor('document.getElementById("ag-cm-host-settings-nav")');
  await evaluate('document.getElementById("ag-cm-host-settings-nav").click()');
  await waitFor('document.getElementById("ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-flat-tab-sidebar")');
  await evaluate('window.ns=document.getElementById("ag-cm-host-settings-page").shadowRoot;'
    + 'window.sw=ns.getElementById("ag-ns-sw-composerDraftPersistenceEnabled");ns.getElementById("ag-ns-flat-tab-sidebar").click()');
  await waitFor('sw.offsetWidth');
  assert.equal(await evaluate('sw.getAttribute("aria-checked")'), 'false');
  await evaluate('writeExample("before consent")');
  await click('sw');
  await waitFor('DraftGate.finish');
  await evaluate('writeExample("pending");DraftGate.finish()');
  await waitFor('sw.getAttribute("aria-checked")==="false"');
  assert.deepEqual(await evaluate('draftOps'), []);
  assert.equal(await evaluate('localStorage.getItem("ag_composer_drafts_cache_v1")'), null);
  await evaluate('DraftGate.allow=true');
  await click('sw');
  await waitFor('DraftGate.finish');
  await evaluate('DraftGate.finish()');
  await waitFor('__testSavedPayloads.some(p=>p.composerDraftPersistenceEnabled===true)');
  await evaluate('writeExample("keep only this")');
  await waitFor('draftOps.some(p=>p[0]==="save")');
  await click('sw');
  await waitFor('sw.getAttribute("aria-checked")==="false"');
  await evaluate('writeExample("after pause")');
  assert.deepEqual(await evaluate('draftOps.filter(p=>p[0]==="save")'), [['save', 'keep only this']]);
});

for (const scenario of ['confirmed', 'unavailable']) {
  test('built renderer: draft preference starts closed until the host read is ' + scenario, { timeout: 40000 }, async t => {
    const { openTestBrowser } = require('./isolated-browser');
    const page = await openTestBrowser(t, bridgeProfile.homeDir, function setup() {
      const api = window.contextMeterAPI;
      const get = api.getSettings;
      window.readGate = new Promise(resolve => { window.reply = resolve; });
      api.getSettings = async () => {
        if (!await readGate) return { ok: false, error: 'settings unavailable' };
        const data = await get();
        data.uiPreferences.composerDraftPersistenceEnabled = true;
        return data;
      };
      window.calls = [];
      api.composerDrafts = async ({ action }) => {
        calls.push(action);
        return { ok: true, draft: { text: 'recover this', updatedAt: Date.now() - 1000 } };
      };
      const c = document.createElement('div');
      c.className = 'surface-composer';
      c.innerHTML = '<div data-lexical-editor="true" contenteditable="true" role="textbox" style="min-height:40px"></div>';
      document.body.append(c);
      window.field = c.firstElementChild;
      localStorage.setItem('ag_composer_draft_persistence_enabled', 'true');
    });
    if (!page) return;
    const { evaluate, waitFor } = page;
    assert.deepEqual(await evaluate('calls'), []);
    await evaluate('reply(' + (scenario === 'confirmed') + ')');
    await waitFor('document.getElementById("ag-cm-host-settings-nav")');
    if (scenario === 'confirmed') {
      await waitFor('document.getElementById("ag-composer-drafts-host")?.shadowRoot?.querySelector("[data-testid=ag-composer-draft-restore]")');
      assert.ok(await evaluate('calls.includes("get") && !calls.includes("save")'));
      assert.equal(await evaluate('field.textContent'), '');
    } else {
      await evaluate('field.textContent="private";field.dispatchEvent(new Event("input",{bubbles:true}));window.dispatchEvent(new Event("pagehide"))');
      assert.deepEqual(await evaluate('calls'), []);
      assert.equal(await evaluate('localStorage.getItem("ag_composer_drafts_cache_v1")'), null);
    }
  });
}

test('pausing prevents queued saves from resuming after a new opt-in', async t => {
  const writes = [];
  let finish;
  const { ctrl, type } = draftFixture(t, { saveDraftRemote: (key, value) => {
    writes.push(value);
    if (writes.length === 1) return new Promise(resolve => { finish = resolve; });
    return { ok: true };
  } });
  ctrl.start();
  type('started');
  ctrl.flushPendingDraft();
  type('queued');
  ctrl.flushPendingDraft();
  ctrl.setConfig({ enabled: false });
  ctrl.setConfig({ enabled: true });
  finish({ ok: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, ['started']);
});

test('draft I/O stays bounded across pauses, sustained editing and repeated identical events', async t => {
  const agDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cd-io-'));
  t.after(() => fs.rmSync(agDir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1800000000000 });
  const operate = payload => collector.handleComposerDraftsAction(payload, { agDir, nowMs: Date.now() });
  for (let i = 1; i < 40; i++) {
    assert.equal(operate({ action: 'save', scopeKey: 'other-' + i, text: 'x'.repeat(24 * 1024) }).ok, true);
  }
  const local = createMemoryStorage();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true });
  t.after(() => original ? Object.defineProperty(globalThis, 'localStorage', original) : Reflect.deleteProperty(globalThis, 'localStorage'));
  const localWrites = t.mock.method(local, 'setItem');
  const write = fs.writeFileSync;
  let bytes = 0;
  let files = 0;
  let saves = 0;
  t.mock.method(fs, 'writeFileSync', function (file, data, ...args) {
    if (typeof file === 'string' && file.startsWith(agDir + path.sep)) {
      bytes += Buffer.byteLength(data);
      files++;
    }
    return write.call(this, file, data, ...args);
  });
  const { ctrl, type } = draftFixture(t, {
    storage: undefined,
    saveDraftRemote: (scopeKey, text, updatedAt) => {
      saves++;
      return operate({ action: 'save', scopeKey, text, updatedAt });
    }
  });
  const tick = async ms => { t.mock.timers.tick(ms); await new Promise(resolve => setImmediate(resolve)); };
  ctrl.start();
  for (let i = 1; i <= 60; i++) {
    type('a'.repeat(i));
    await tick(1000);
  }
  ctrl.flushPendingDraft();
  await tick(1);
  const paused = { saves, files, bytes, browserWrites: localWrites.mock.callCount() };
  const before = saves;
  for (let i = 0; i < 80; i++) { type('a'.repeat(60)); await tick(1000); }
  const duplicates = saves - before;
  const beforeBurst = saves;
  for (let i = 1; i <= 600; i++) { type('b'.repeat(i)); await tick(100); }
  const sustained = saves - beforeBurst;
  ctrl.flushPendingDraft();
  await tick(1);
  console.log('ACVCHECK draft I/O ' + JSON.stringify({ paused, duplicates, sustained }));
  assert.ok(paused.saves > 0 && paused.saves <= 5);
  assert.equal(paused.browserWrites, 0);
  assert.ok(paused.bytes < 100 * 1024, 'unrelated drafts must not be rewritten');
  assert.equal(duplicates, 0);
  assert.ok(sustained >= 1 && sustained <= 4);
  assert.equal(operate({ action: 'get', scopeKey: 'a' }).draft?.text, 'b'.repeat(600));
  assert.equal(operate({ action: 'get', scopeKey: 'other-1' }).draft?.text, 'x'.repeat(24 * 1024));
});

function isolatedDraftStore(t) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cd-location-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const folder = name => {
    const dir = path.join(parent, name);
    fs.mkdirSync(dir);
    return dir;
  };
  const agDir = folder('original');
  const run = (payload, nowMs = Date.now()) => collector.handleComposerDraftsAction(payload, { agDir, nowMs });
  const move = dir => collector.moveComposerDrafts(dir, { agDir });
  return { agDir, folder, run, move };
}

test('five conversations, repeated restarts, restore then send and host-owned queue handoff', async t => {
  const { run } = isolatedDraftStore(t);
  const settled = () => new Promise(resolve => setImmediate(resolve));
  async function boot(scope = 'a') {
    const fixture = draftFixture(t, {
      storage: undefined,
      getDraftRemote: scopeKey => run({ action: 'get', scopeKey }),
      saveDraftRemote: (scopeKey, text, updatedAt) => run({ action: 'save', scopeKey, text, updatedAt }),
      deleteDraftRemote: scopeKey => run({ action: 'delete', scopeKey }),
      clearDraftsRemote: () => run({ action: 'clear' })
    });
    fixture.editor.setAttribute('data-cascade-id', scope);
    fixture.editor.__lexicalEditor = {
      update(fn) { fn(); },
      __agInsertText(text) { fixture.editor.textContent = text; return true; }
    };
    fixture.ctrl.start();
    await settled();
    return fixture;
  }
  const initial = await boot();
  for (const id of ['a', 'b', 'c', 'd', 'e']) {
    initial.editor.setAttribute('data-cascade-id', id);
    initial.type('plan-' + id);
  }
  initial.win.fire('pagehide');
  initial.ctrl.dispose();
  await settled();
  assert.equal(run({ action: 'get' }).count, 5);
  const first = await boot();
  assert.equal(first.editor.textContent, '');
  first.button('restore').click();
  assert.equal(first.editor.textContent, 'plan-a');
  assert.equal(run({ action: 'get' }).count, 5, 'restore alone is not a send');
  first.type('plan-a completed');
  first.ctrl.dispose();
  await settled();
  const second = await boot();
  second.button('restore').click();
  assert.equal(second.editor.textContent, 'plan-a completed');
  second.doc.fire('keydown', { key: 'Enter', target: second.editor });
  second.type('');
  second.ctrl.dispose();
  await settled();
  const third = await boot();
  assert.equal(third.ctrl.getStatus().bannerVisible, false);
  assert.equal(run({ action: 'get' }).count, 4);
  for (const id of ['b', 'c', 'd', 'e']) {
    third.editor.setAttribute('data-cascade-id', id);
    third.ctrl.syncScope();
    await settled();
    assert.equal(third.editor.textContent, '');
    assert.ok(third.button('restore'));
    assert.equal(run({ action: 'get', scopeKey: id }).draft.text, 'plan-' + id);
  }
  third.button('restore').click();
  assert.equal(third.editor.textContent, 'plan-e');
  // A host that accepts a queued message and clears the editor gives us no
  // receipt of execution. The plugin must not replay that message.
  third.doc.fire('keydown', { key: 'Enter', target: third.editor });
  third.editor.textContent = '';
  third.ctrl.syncScope();
  await settled();
  third.ctrl.dispose();
  const afterQueue = await boot('e');
  assert.equal(afterQueue.ctrl.getStatus().bannerVisible, false);
  assert.deepEqual(Object.keys(run({ action: 'get' }).drafts).sort(), ['b', 'c', 'd']);
});

test('moving an existing store verifies five drafts, switches writers, prunes on read and clears all bodies', async t => {
  const { agDir, folder, run, move } = isolatedDraftStore(t);
  const dest = folder('用户选中的目录');
  const original = collector.getComposerDraftsStorePath(agDir);
  const now = Date.now();
  for (const id of ['a', 'b', 'c', 'd', 'e']) {
    assert.equal(run({ action: 'save', scopeKey: id, text: 'private-' + id, updatedAt: now - 5000 }).ok, true);
  }
  const before = run({ action: 'get' }).drafts;
  const moved = move(dest);
  assert.equal(moved.ok, true);
  assert.equal(moved.count, 5);
  const next = collector.getComposerDraftsStorePath(agDir);
  assert.ok(next.startsWith(dest + path.sep));
  assert.deepEqual(run({ action: 'get' }).drafts, before);
  assert.equal(JSON.stringify(moved).includes(dest), false);
  assert.doesNotMatch(fs.readFileSync(original, 'utf8'), /private-/);
  assert.equal(fs.readdirSync(original + '.data').length, 0);
  assert.equal(fs.readdirSync(next + '.data').length, 5);
  assert.equal(move(dest).unchanged, true);
  const start = fs.statSync(original).mtimeMs;
  assert.equal(run({ action: 'save', scopeKey: 'b', text: 'updated' }).ok, true);
  assert.equal(fs.statSync(original).mtimeMs, start);
  assert.equal(fs.readdirSync(next + '.data').length, 5);
  assert.equal(run({ action: 'delete', scopeKey: 'c' }).ok, true);
  assert.equal(fs.readdirSync(next + '.data').length, 4);
  assert.equal(run({ action: 'get' }, now + 7 * 86400000 - 1000).count, 1);
  assert.equal(fs.readdirSync(next + '.data').length, 1);
  assert.equal(run({ action: 'clear' }).ok, true);
  assert.equal(fs.readdirSync(next + '.data').length, 0);
  assert.equal(move(agDir).ok, true);
  assert.equal(collector.getComposerDraftsStorePath(agDir), original);
});

test('a failed destination write or existing store never displaces the source or leaks paths', async t => {
  const { agDir, folder, run, move } = isolatedDraftStore(t);
  const old = collector.getComposerDraftsStorePath(agDir);
  const dest = folder('new');
  assert.equal(run({ action: 'save', text: 'original', scopeKey: 'a' }).ok, true);
  const write = fs.writeFileSync;
  const fail = t.mock.method(fs, 'writeFileSync', function (name, ...args) {
    if (typeof name === 'string' && name.startsWith(dest + path.sep) && name.endsWith('.tmp')) throw new Error(dest);
    return write.call(this, name, ...args);
  });
  const result = move(dest);
  assert.equal(result.ok, false);
  assert.equal(JSON.stringify(result).includes(dest), false);
  fail.mock.restore();
  assert.equal(collector.getComposerDraftsStorePath(agDir), old);
  assert.equal(run({ action: 'get', scopeKey: 'a' }).draft.text, 'original');
  assert.equal(move(dest).ok, true);
  const other = folder('second-profile');
  assert.equal(collector.moveComposerDrafts(dest, { agDir: other }).ok, false);
  assert.equal(run({ action: 'get', scopeKey: 'a' }).draft.text, 'original');
  assert.equal(run({ action: 'move', directory: other, path: other }).ok, false);
  assert.equal(run({ action: 'chooseFolder', directory: other }).ok, false);
  assert.equal((await collector.dispatchComposerDrafts({ action: 'chooseFolder', directory: other })).ok, false);
});

test('the native folder picker uses its own selection, handles cancel and rejects non-main senders', async t => {
  const { agDir, folder, run } = isolatedDraftStore(t);
  const destination = folder('native');
  const ignored = folder('payload');
  const saved = process.env.AG_DIR;
  process.env.AG_DIR = agDir;
  t.after(() => { if (saved === undefined) delete process.env.AG_DIR; else process.env.AG_DIR = saved; });
  const { registerMeterIpcHandlers } = require('../lib/meter-main');
  const handlers = new Map();
  registerMeterIpcHandlers({ handle: (name, fn) => handlers.set(name, fn) });
  const ipc = handlers.get('context-meter:composer-drafts');
  const mainFrame = { url: 'https://127.0.0.1:5173/' };
  const ev = { senderFrame: mainFrame, sender: { mainFrame } };
  const request = { action: 'chooseFolder', path: ignored, folder: ignored, directory: ignored };
  const Module = require('node:module');
  const load = Module._load;
  const window = { isDestroyed: () => false };
  let finish;
  let last;
  let calls = 0;
  const electron = {
    BrowserWindow: { fromWebContents: () => window },
    dialog: { showOpenDialog: async (owner, opts) => {
      calls++;
      last = { owner, opts };
      return new Promise(resolve => { finish = resolve; });
    } }
  };
  t.mock.method(Module, '_load', function (name, ...args) {
    return name === 'electron' ? electron : load.call(this, name, ...args);
  });
  assert.equal(run({ action: 'save', scopeKey: 'demo', text: 'before picker' }).ok, true);
  await assert.rejects(ipc({ ...ev, senderFrame: { ...mainFrame } }, request));
  assert.equal(calls, 0);
  const first = ipc(ev, request);
  assert.equal(calls, 1);
  assert.equal(last.owner, window);
  assert.deepEqual(last.opts.properties, ['openDirectory', 'createDirectory']);
  assert.equal((await ipc(ev, request)).ok, false);
  finish({ canceled: true, filePaths: [] });
  assert.equal((await first).cancelled, true);
  assert.ok(collector.getComposerDraftsStorePath(agDir).startsWith(agDir));
  const second = ipc(ev, request);
  assert.equal(run({ action: 'save', scopeKey: 'demo', text: 'during picker' }).ok, true);
  finish({ canceled: false, filePaths: [destination] });
  const response = await second;
  assert.equal(response.ok, true);
  assert.equal(response.count, 1);
  assert.ok(!JSON.stringify(response).includes('native'));
  assert.equal(fs.readdirSync(ignored).length, 0);
  assert.ok(collector.getComposerDraftsStorePath(agDir).startsWith(destination));
  assert.equal(run({ action: 'get', scopeKey: 'demo' }).draft.text, 'during picker');
});

test('built settings show draft migration progress, completion, cancellation, and errors while capture stays off', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, bridgeProfile.homeDir, function setup() {
    window.requests = [];
    window.contextMeterAPI.composerDrafts = async req => {
      requests.push(req);
      return new Promise(resolve => { window.finish = resolve; });
    };
  });
  if (!page) return;
  const { evaluate, click, waitFor } = page;
  await waitFor('document.getElementById("ag-cm-host-settings-nav")');
  await evaluate('document.getElementById("ag-cm-host-settings-nav").click()');
  await waitFor('document.getElementById("ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-flat-tab-sidebar")');
  await evaluate(`window.ns=document.getElementById('ag-cm-host-settings-page').shadowRoot;
    ns.getElementById('ag-ns-flat-tab-sidebar').click();
    window.moveBtn=ns.getElementById('ag-ns-btn-move-composer-drafts');
    window.note=ns.getElementById('ag-ns-draft-folder-status');
    window.clearBtn=ns.getElementById('ag-ns-btn-clear-composer-drafts');
    window.sw=ns.getElementById('ag-ns-sw-composerDraftPersistenceEnabled');`);
  await waitFor('ns.getElementById("ag-ns-draft-manage")?.offsetWidth');
  await click('ns.getElementById("ag-ns-draft-manage")');
  await waitFor('moveBtn?.offsetWidth');
  assert.equal(await evaluate('ns.getElementById("ag-ns-draft-options").matches("dialog[open]")'), true);
  assert.equal(await evaluate('sw.getAttribute("aria-checked")'), 'false');
  for (const [result, kind] of [
    [{ ok: true, count: 5, folder: 'D:' }, 'moved'],
    [{ ok: true, cancelled: true }, 'cancelled'],
    [{ ok: false, error: 'migration_failed' }, 'failed'],
    [{ ok: false, error: 'cleanup_pending' }, 'pending']
  ]) {
    await click('moveBtn');
    await waitFor('moveBtn.disabled && clearBtn.disabled && typeof finish==="function"');
    assert.equal(await evaluate('moveBtn.getAttribute("aria-busy")'), 'true');
    assert.equal(await evaluate('note.getAttribute("role")'), 'status');
    assert.equal(await evaluate('note.dataset.state'), 'moving');
    assert.ok(await evaluate('getComputedStyle(moveBtn,"::before").animationName!=="none" || matchMedia("(prefers-reduced-motion: reduce)").matches'));
    await evaluate('finish(' + JSON.stringify(result) + ');window.finish=null');
    await waitFor('!moveBtn.disabled && !clearBtn.disabled && note.dataset.state===' + JSON.stringify(kind));
    if (kind === 'moved') assert.match(await evaluate('note.textContent'), /5/);
    assert.equal(await evaluate('sw.getAttribute("aria-checked")'), 'false');
  }
  assert.deepEqual(await evaluate('requests.map(r=>r.action)'), Array(4).fill('chooseFolder'));
  await evaluate('window.pref=k=>ns.getElementById("ag-ns-draft-"+k); true');
  assert.match(await evaluate('ns.getElementById("ag-ns-desc-composerDraftPersistenceEnabled").textContent'), /已关闭/);
  await click('pref("days-less")');
  assert.equal(await evaluate('pref("warning").hidden'), false);
  await click('pref("files")');
  await click('pref("cancel")');
  await click('pref("manage")');
  assert.deepEqual(await evaluate('[pref("days").value,pref("files").getAttribute("aria-checked"),pref("warning").hidden]'), ['7', 'false', true]);
  await click('clearBtn');
  await waitFor('pref("erase").open');
  assert.equal(await evaluate('ns.activeElement===pref("keep")'), true);
  await evaluate('pref("erase-yes").click()');
  assert.equal(await evaluate('pref("erase").open && requests.length===4'), true);
  await click('pref("keep")');
  assert.equal(await evaluate('!pref("erase").open && requests.length===4'), true);
  await click('clearBtn');
  await click('pref("erase-yes")');
  await waitFor('!pref("erase").open && requests.length===5');
  assert.equal(await evaluate('requests.at(-1).action'), 'clear');
  await evaluate('finish({ok:true,cleared:true});window.finish=null');
});

test('limits, attachment opt-in and conversation directory names are enforced by the desktop store', async t => {
  const { agDir, folder, run, move } = isolatedDraftStore(t);
  const opts = { agDir };
  const policy = { autoSaveSeconds: 30, maxAgeDays: 30, maxEntries: 3, maxMiB: 1, includeAttachments: true };
  const saved = () => collector.getPluginSettings(opts).composerDraftPolicy;
  const enable = p => collector.savePluginSettings({ composerDraftPersistenceEnabled: true, uiPreferences: { composerDraftPolicy: p } }, opts);
  assert.deepEqual(saved(), { autoSaveSeconds: 15, maxAgeDays: 7, maxEntries: 40, maxMiB: 256, includeAttachments: false });
  assert.equal(enable({ ...policy, autoSaveSeconds: 0, maxMiB: -1, maxAgeDays: 9999, includeAttachments: 'true' }).ok, true);
  assert.equal(saved().includeAttachments, false);
  assert.equal(saved().autoSaveSeconds, 15);
  assert.equal(saved().maxMiB, 256);
  const scope = '07f2a8b0-23c1-4146-a611-aa607373ed70';
  const data = Buffer.alloc(375000, 0x33);
  const upload = (scopeKey, name = 'notes.pdf', bytes = data) => collector.handleComposerDraftFile({
    action: 'attach', scopeKey, name, data: bytes, text: 'plan ' + scopeKey
  }, opts);
  assert.equal(upload(scope).ok, false);
  assert.equal(enable(policy).ok, true);
  assert.deepEqual(saved(), policy);
  const blocked = await collector.dispatchComposerDrafts({ action: 'attach', scopeKey: scope, data });
  assert.equal(blocked.ok, false);
  assert.equal((await collector.dispatchComposerDrafts({ action: 'get' })).ok, false);
  for (const name of ['../other.txt', 'C:\\work\\image.png', 'doc.exe', 'page.html', '.env', 'CON.txt', 'safe.png\u202E.exe']) {
    assert.equal(upload(scope, name).ok, false, name);
  }
  assert.equal(upload(scope, 'too-big.mp4', Buffer.alloc(1024 * 1024)).ok, false);
  assert.equal(upload('one').ok, true);
  assert.equal(upload('two', 'audio.wav').ok, true);
  assert.equal(upload(scope, 'sample.mp4').ok, true);
  assert.equal(run({ action: 'get' }).count, 2);
  assert.equal(run({ action: 'get', scopeKey: 'one' }).draft, null);
  const dir = () => collector.getComposerDraftsStorePath(agDir) + '.data';
  const contents = file => fs.readdirSync(file);
  const old = dir();
  assert.deepEqual(contents(old).sort(), [scope, 'two']);
  const files = contents(path.join(old, scope));
  assert.ok(files.some(a => a.endsWith('.json')) && files.some(a => a.endsWith('.bin')));
  const get = () => run({ action: 'get', scopeKey: scope }).draft;
  assert.equal(get().files[0].name, 'sample.mp4');
  assert.equal(upload(scope, 'sample.mp4').duplicate, true);
  const attachment = get().files[0];
  const read = scopeKey => collector.handleComposerDraftFile({ action: 'readAttachment', scopeKey, id: attachment.id }, opts);
  assert.equal(read('two').ok, false);
  assert.equal(Buffer.compare(Buffer.from(read(scope).data), data), 0);
  const bodyName = files.find(a => a.endsWith('.bin'));
  const stamp = fs.statSync(path.join(old, scope, bodyName)).mtimeMs;
  assert.equal(run({ action: 'save', scopeKey: scope, text: 'edited text' }).ok, true);
  assert.equal(fs.statSync(path.join(old, scope, bodyName)).mtimeMs, stamp, 'editing the prompt cannot rewrite a video');
  assert.equal(move(folder('new volume')).ok, true);
  assert.deepEqual(contents(old), []);
  assert.equal(get().text, 'edited text');
  assert.equal(Buffer.compare(Buffer.from(read(scope).data), data), 0);
  const after = Date.now() + 8 * 86400000;
  assert.equal(run({ action: 'get', scopeKey: scope }, after).draft.text, 'edited text');
  assert.equal(enable({ ...policy, maxEntries: 1 }).ok, true);
  assert.equal(run({ action: 'prune' }).count, 1);
  assert.equal(contents(dir()).length, 1);
  assert.equal(enable({ ...policy, maxAgeDays: 2 }).ok, true);
  assert.equal(run({ action: 'get' }, after).count, 0);
  assert.deepEqual(contents(dir()), []);
  assert.equal(upload('draft:new:项目').ok, false);
  assert.equal(upload('draft:new:project-123', 'screen.png').ok, true);
  assert.match(contents(dir())[0], /^_scope_[a-f0-9]+$/);
  assert.equal(run({ action: 'clear' }).ok, true);
  assert.deepEqual(contents(dir()), []);
});

test('a media-only draft can be restored, removed or deleted without affecting its original', async t => {
  const { agDir, run } = isolatedDraftStore(t);
  const opts = { agDir };
  const save = includeAttachments => collector.savePluginSettings({
    composerDraftPersistenceEnabled: true, uiPreferences: { composerDraftPolicy: { includeAttachments } }
  }, opts);
  save(true);
  const scopeKey = 'audio';
  const input = { action: 'attach', scopeKey, name: 'voice.ogg', data: new Uint8Array([1, 2, 3]), text: '' };
  const add = () => collector.handleComposerDraftFile(input, opts);
  assert.equal(add().ok, true);
  const draft = run({ action: 'get', scopeKey }).draft;
  assert.equal(draft.text, '');
  assert.equal(draft.files.length, 1);
  assert.equal(run({ action: 'save', scopeKey, text: 'before' }).saved, true);
  assert.equal(run({ action: 'save', scopeKey, text: '', keepAttachments: true }).draft.files.length, 1);
  const req = { action: 'readAttachment', scopeKey, id: draft.files[0].id };
  assert.equal(collector.handleComposerDraftFile(req, opts).ok, true);
  save(false);
  assert.equal(collector.handleComposerDraftFile(req, opts).ok, false);
  assert.equal(add().ok, false);
  save(true);
  assert.equal(collector.handleComposerDraftFile({ ...req, action: 'forgetAttachments' }, opts).ok, true);
  assert.equal(run({ action: 'get', scopeKey }).draft, null);
  assert.equal(add().ok, true);
  assert.equal(run({ action: 'delete', scopeKey }).ok, true);
  assert.deepEqual([...input.data], [1, 2, 3]);
  assert.equal(collector.handleComposerDraftFile(req, opts).ok, false);
});

test('interrupted cleanup is retried, unplugged custom storage never falls back to the default folder', t => {
  const { agDir, folder, run, move } = isolatedDraftStore(t);
  const old = collector.getComposerDraftsStorePath(agDir);
  run({ action: 'save', scopeKey: 'a', text: 'retain me' });
  const remove = fs.unlinkSync;
  const denied = t.mock.method(fs, 'unlinkSync', function (file) {
    if (String(file).startsWith(old + '.data')) throw new Error('disk busy');
    return remove.call(this, file);
  });
  const destination = folder('volume');
  assert.equal(move(destination).error, 'cleanup_pending');
  denied.mock.restore();
  assert.equal(run({ action: 'get', scopeKey: 'a' }).draft.text, 'retain me');
  assert.deepEqual(fs.readdirSync(old + '.data'), []);
  const stat = fs.lstatSync;
  const disconnected = t.mock.method(fs, 'lstatSync', function (file, ...args) {
    if (String(file).startsWith(destination + path.sep)) return undefined;
    return stat.call(this, file, ...args);
  });
  assert.equal(run({ action: 'save', scopeKey: 'b', text: 'offline edit' }).ok, false);
  assert.deepEqual(fs.readdirSync(old + '.data'), []);
  disconnected.mock.restore();
  assert.equal(run({ action: 'get' }).count, 1);
});

test('autosave follows a selected 5, 30 or 120 second interval and always flushes on a scope change', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1800000000000 });
  const saved = [];
  const { ctrl, type, pane, doc } = draftFixture(t, { storage: undefined,
    policy: { autoSaveSeconds: 30 }, saveDraftRemote: (key, text) => { saved.push(text); return { ok: true }; } });
  const tick = async ms => { t.mock.timers.tick(ms); await new Promise(resolve => setImmediate(resolve)); };
  ctrl.start();
  type('first');
  await tick(600);
  assert.deepEqual(saved, ['first']);
  for (const seconds of [30, 5, 120]) {
    ctrl.setConfig({ policy: { autoSaveSeconds: seconds } });
    type('after-' + seconds);
    await tick(seconds * 1000 - 1);
    assert.notEqual(saved.at(-1), 'after-' + seconds);
    await tick(1);
    assert.equal(saved.at(-1), 'after-' + seconds);
  }
  type('another change');
  doc.activeElement = pane('new');
  ctrl.syncScope();
  await tick(5);
  assert.equal(saved.at(-1), 'another change');
});

test('built draft policy validates custom limits and requires explicit attachment confirmation in a real composer', { timeout: 60000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const file = path.join(bridgeProfile.homeDir, 'report.pdf');
  fs.writeFileSync(file, Buffer.from('%PDF-demo'));
  const disabledFile = path.join(bridgeProfile.homeDir, 'disabled.pdf');
  fs.writeFileSync(disabledFile, Buffer.from('%PDF-before-opt-in'));
  const page = await openTestBrowser(t, bridgeProfile.homeDir, function setup() {
    const api = window.contextMeterAPI;
    const get = api.getSettings;
    api.getSettings = async () => {
      const result = await get();
      result.composerDraftPersistenceEnabled = true;
      return result;
    };
    window.ops = [];
    window.draft = null;
    window.media = new Uint8Array([37, 80, 68, 70, 45, 100, 101, 109, 111]);
    const item = { name: 'report.pdf', id: 'a'.repeat(32), size: 9, type: 'application/pdf' };
    api.composerDrafts = async p => {
      ops.push(p.action);
      if (p.action === 'attach') {
        window.capture = [p.name, ...p.data];
        window.draft = { updatedAt: Date.now(), text: p.text, files: [item] };
        return { ok: true, files: [item] };
      }
      if (p.action === 'readAttachment') return { ok: true, ...item, data: media };
      if (p.action === 'delete' || p.action === 'clear') window.draft = null;
      return { ok: true, draft: window.draft };
    };
    document.body.insertAdjacentHTML('beforeend', '<div id="composeDemo" class="surface-composer" data-cascade-id="aa118405-a595-44b2-a47a-0030d7d9f29d" style="position:fixed;bottom:80px;left:200px;width:640px;">'
      + '<div id="demoEditor" contenteditable="true" data-lexical-editor="true" role="textbox" style="min-height:42px"></div>'
      + '<input type="file" multiple hidden id="demoFile"></div><input type="file" id="otherFile">');
    demoFile.addEventListener('change', e => {
      for (const f of [...e.target.files]) {
        const chip = document.createElement('div');
        chip.setAttribute('data-testid', 'input-attachment');
        chip.textContent = f.name;
        composeDemo.appendChild(chip);
      }
      if (!e.isTrusted) window.restored = [...e.target.files].map(f => f.name);
    });
    demoEditor.addEventListener('paste', e => {
      const value = e.clipboardData?.getData('text/plain');
      if (value) { e.preventDefault(); demoEditor.textContent = value; }
    });
  });
  if (!page) return;
  const { evaluate, click, waitFor, cdp } = page;
  const assignFile = async (name, selected = file) => {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#' + name });
    await cdp.send('DOM.setFileInputFiles', { nodeId, files: [selected] });
  };
  await waitFor('document.getElementById("ag-cm-host-settings-nav") && ops.includes("get")');
  await assignFile('demoFile', disabledFile);
  await evaluate('demoFile.value=""');
  assert.equal(await evaluate('ops.includes("attach")'), false);
  await evaluate('document.getElementById("ag-cm-host-settings-nav").click()');
  await waitFor('document.getElementById("ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-flat-tab-sidebar")');
  await evaluate(`window.ns=document.getElementById("ag-cm-host-settings-page").shadowRoot;
    ns.getElementById("ag-ns-flat-tab-sidebar").click();
    window.pref=s=>ns.getElementById("ag-ns-draft-"+s);
    window.optionsBox=pref("options");
    window.commitPolicy=pref("save");
    window.include=pref("files");
    window.sw=ns.getElementById('ag-ns-sw-composerDraftPersistenceEnabled');`);
  assert.equal(await evaluate('optionsBox.tagName'), 'DIALOG');
  assert.equal(await evaluate('optionsBox.querySelectorAll("select,details").length'), 0);
  await click('pref("about")');
  await waitFor('pref("info").matches(":popover-open")');
  assert.equal(await evaluate('sw.getAttribute("aria-checked")'), 'true');
  await cdp.send('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await cdp.send('Input.dispatchKeyEvent', {type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await click('pref("manage")');
  await waitFor('commitPolicy.offsetWidth');
  assert.equal(await evaluate('include.getAttribute("role")'), 'switch');
  assert.equal(await evaluate('pref("interval").querySelectorAll("input[type=radio]").length'), 5);
  assert.equal(await evaluate('pref("recommended").textContent'), '恢复默认');
  await click('pref("days-more")');
  assert.equal(await evaluate('pref("days").value'), '8');
  await click('include');
  await click('pref("recommended")');
  assert.deepEqual(await evaluate('[pref("interval").querySelector("input:checked").value,pref("days").value,pref("count").value,pref("mib").value,include.getAttribute("aria-checked")]'),
    ['15', '7', '40', '256', 'false']);
  await evaluate('pref("mib").value="0"');
  await click('commitPolicy');
  await waitFor('pref("feedback").dataset.state==="invalid"');
  await evaluate('pref("interval").querySelectorAll("input")[2].click();pref("days").value="15";pref("count").value="16";pref("mib").value="64";include.click()');
  await click('commitPolicy');
  await waitFor('pref("feedback").dataset.state==="saved" && !optionsBox.open');
  assert.equal(await evaluate('ns.activeElement===pref("manage")'), true);
  assert.deepEqual(await evaluate('__testSavedPayloads.find(p=>p.uiPreferences?.composerDraftPolicy).uiPreferences.composerDraftPolicy'),
    { autoSaveSeconds: 30, maxAgeDays: 15, maxEntries: 16, maxMiB: 64, includeAttachments: true });
  await assignFile('otherFile');
  assert.equal(await evaluate('ops.includes("attach")'), false);
  await evaluate('demoEditor.textContent="preserve this"');
  await assignFile('demoFile');
  await waitFor('window.capture?.length');
  assert.deepEqual(await evaluate('capture'), ['report.pdf', 37, 80, 68, 70, 45, 100, 101, 109, 111]);
  await evaluate(`document.getElementById('ag-cm-host-settings-page').style.display='none';
    demoFile.value='';demoEditor.textContent='';
    composeDemo.querySelectorAll('[data-testid="input-attachment"]').forEach(n=>n.remove());
    window.switchDemo=(id)=>{composeDemo.setAttribute('data-cascade-id',id);demoEditor.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));};
    window.banner=()=>document.getElementById('ag-composer-drafts-host')?.shadowRoot;
    switchDemo('1cc3142b-994a-4cb0-b8f6-f7dc52503a3f');switchDemo('aa118405-a595-44b2-a47a-0030d7d9f29d');`);
  await waitFor('banner()?.querySelector("[data-testid=ag-composer-draft-restore]")');
  await click('banner().querySelector("[data-testid=ag-composer-draft-restore]")');
  await waitFor('banner()?.querySelector("dialog[open]")');
  assert.equal(await evaluate('ops.includes("readAttachment")'), false);
  await click('banner().querySelector("[data-testid=ag-cd-files-cancel]")');
  assert.equal(await evaluate('demoEditor.textContent'), '');
  assert.equal(await evaluate('ops.includes("readAttachment")'), false);
  await click('banner().querySelector("[data-testid=ag-composer-draft-restore]")');
  await click('banner().querySelector("[data-testid=ag-cd-files-confirm]")');
  await waitFor('window.restored?.length');
  assert.deepEqual(await evaluate('[demoEditor.textContent,restored,ops.filter(x=>x==="readAttachment").length]'), ['preserve this', ['report.pdf'], 1]);
  assert.equal(await evaluate('localStorage.getItem("ag_composer_drafts_cache_v1")'), null);
});

test('editing a draft touches one conversation and failed commits do not accumulate bodies', t => {
  const { agDir, run } = isolatedDraftStore(t);
  const save = (key, text) => run({ action: 'save', scopeKey: key, text });
  for (const key of ['one', 'two', 'three']) assert.equal(save(key, 'first').ok, true);
  const index = collector.getComposerDraftsStorePath(agDir);
  const data = index + '.data';
  const read = fs.readdirSync;
  const scans = [];
  t.mock.method(fs, 'readdirSync', function (dir, ...args) {
    if (String(dir).startsWith(data)) scans.push(path.relative(data, dir));
    return read.call(this, dir, ...args);
  });
  assert.equal(save('two', 'second').ok, true);
  const touched = [...scans];
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', function (file, ...args) {
    if (path.dirname(file) === path.dirname(index) && path.basename(file).includes(path.basename(index))) {
      throw Object.assign(new Error('simulated full disk'), { code: 'ENOSPC' });
    }
    return write.call(this, file, ...args);
  });
  for (let i = 0; i < 3; i++) assert.equal(save('two', 'failed-' + i).ok, false);
  assert.equal(run({ action: 'get', scopeKey: 'two' }).draft.text, 'second');
  assert.equal(read(path.join(data, 'two')).length, 1);
  assert.deepEqual(touched.filter(dir => dir !== 'two'), []);
});

test('the desktop transport keeps validated attachment-only drafts and omits arbitrary metadata', async t => {
  const { agDir, run } = isolatedDraftStore(t);
  const scopeKey = 'demo';
  const input = { action: 'get', scopeKey };
  const opts = { agDir };
  collector.savePluginSettings({ composerDraftPersistenceEnabled: true,
    uiPreferences: { composerDraftPolicy: { includeAttachments: true } } }, opts);
  const bytes = new Uint8Array([1, 2, 3]);
  assert.equal(collector.handleComposerDraftFile({ action: 'attach', scopeKey, data: bytes,
    name: 'audio.mp3', text: '' }, opts).ok, true);
  const withExtras = () => {
    const res = run(input);
    res.draft.files[0].path = 'ignored';
    res.draft.files[0].data = bytes;
    return res;
  };
  const desktop = await collector.dispatchComposerDrafts(input, withExtras, true);
  assert.equal(desktop.draft.text, '');
  assert.equal(desktop.draft.byteLength, 0);
  assert.deepEqual(Object.keys(desktop.draft.files[0]).sort(), ['id', 'name', 'size', 'type']);
  assert.equal((await collector.dispatchComposerDrafts(input, withExtras)).draft, null);
  assert.equal((await collector.dispatchComposerDrafts(input, () => ({ ok: true, scopeKey,
    draft: { ...withExtras().draft, text: 0 } }), true)).draft, null);
});

test('emptying text keeps visible attachments until the host clears them after sending', async t => {
  const calls = [];
  const { ctrl, editor, doc, makeEl, type } = draftFixture(t, {
    storage: undefined,
    policy: { includeAttachments: true },
    saveDraftRemote: (_, text, _time, _truncated, keepAttachments) => {
      calls.push([text, keepAttachments]); return { ok: true };
    },
    deleteDraftRemote: () => { calls.push('delete'); return { ok: true }; }
  });
  const chip = makeEl('div', { 'data-testid': 'input-attachment' });
  editor.parentElement.appendChild(chip);
  const idle = () => new Promise(resolve => setImmediate(resolve));
  ctrl.start();
  type('before');
  ctrl.flushPendingDraft();
  await idle();
  type('');
  ctrl.flushPendingDraft();
  await idle();
  assert.deepEqual(calls.at(-1), ['', true]);
  doc.fire('keydown', { target: editor, key: 'Enter' });
  await idle();
  assert.ok(!calls.includes('delete'));
  chip.remove();
  ctrl.syncScope({ editorEl: editor });
  await idle();
  assert.equal(calls.at(-1), 'delete');
});

test('removing a visible attachment can preserve the remaining backup without reattaching it', async t => {
  const actions = [];
  const files = ['one.pdf', 'two.pdf'].map((name, i) => ({ name, id: String(i).repeat(32), size: 20 }));
  const { ctrl, editor, doc, makeEl } = draftFixture(t, {
    storage: undefined, policy: { includeAttachments: true },
    getDraftRemote: () => ({ ok: true, draft: { text: '', files, updatedAt: Date.now() } }),
    fileAction: data => { actions.push(data); return { ok: true, files: [files[0]] }; }
  });
  const chip = makeEl('div', { 'data-testid': 'input-attachment' });
  chip.textContent = files[1].name;
  const btn = makeEl('button', { type: 'button', 'data-testid': 'input-attachment-remove' });
  chip.appendChild(btn);
  editor.parentElement.appendChild(chip);
  ctrl.start();
  doc.fire('click', { target: btn, isTrusted: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ctrl.getBannerHost(), null);
  assert.deepEqual(actions, [{ action: 'forgetAttachments', scopeKey: 'a', id: files[1].id }]);
});

test('a photo batch and large attachments share one budget and cross IPC in bounded chunks', async t => {
  const { agDir, run, move, folder } = isolatedDraftStore(t);
  const scopeKey = 'multi-file';
  const call = payload => collector.handleComposerDraftFile({ scopeKey, ...payload }, { agDir });
  const setLimit = maxMiB => collector.savePluginSettings({
    composerDraftPersistenceEnabled: true, uiPreferences: { composerDraftPolicy: { includeAttachments: true, maxMiB } }
  }, { agDir });
  setLimit(64);
  const MiB = 1024 * 1024;
  for (let i = 0; i < 20; i++) {
    const uploaded = call({ action: 'attach', text: 'same chat', data: new Uint8Array([i, 1]), name: 'photo-' + i + '.jpg' });
    assert.equal(uploaded.files?.length, i + 1);
  }
  const name = 'clip.mp4';
  const start = () => call({ action: 'beginAttachment', name, size: 33 * MiB + 5 });
  const a = start();
  assert.equal(a.ok, true);
  assert.equal(call({ action: 'appendAttachment', token: a.token, offset: 0, data: Buffer.alloc(MiB + 1) }).ok, false);
  call({ action: 'cancelAttachment', token: a.token });
  const { token } = start();
  assert.ok(token && token !== a.token);
  const part = (i, size) => ({ action: 'appendAttachment', token, offset: i * MiB, data: Buffer.alloc(size, i) });
  assert.equal(call({ ...part(0, MiB), scopeKey: 'wrong' }).ok, false);
  for (let i = 0; i <= 33; i++) {
    const chunk = part(i, i === 33 ? 5 : MiB);
    const result = call(chunk);
    assert.equal(result.ok, true);
    assert.equal(result.offset, chunk.offset + chunk.data.length);
  }
  const done = call({ action: 'finishAttachment', token });
  assert.equal(done.files.length, 21);
  assert.equal(call({ action: 'finishAttachment', token }).ok, false);
  const id = done.files.at(-1).id;
  const request = { action: 'readAttachment', id };
  assert.equal(call(request).data.byteLength, MiB);
  assert.equal(call({ ...request, offset: 33 * MiB + 5 }).ok, false);
  assert.equal(move(folder('new')).ok, true);
  for (let i = 0; i <= 33; i++) {
    const chunk = call({ ...request, offset: i * MiB });
    assert.ok(Buffer.from(chunk.data).equals(part(i, i === 33 ? 5 : MiB).data));
  }
  assert.equal(start().error, 'draft_limit');
  assert.equal(run({ action: 'get', scopeKey }).draft.text, 'same chat');
  assert.equal((await collector.dispatchComposerDrafts({ action: 'get', scopeKey }, () => run({ action: 'get', scopeKey }), true)).draft.files.length, 21);
  setLimit(16);
  assert.equal(run({ action: 'prune' }).count, 0);
  assert.equal(start().ok, false);
  setLimit(3000);
  assert.equal(call({ action: 'beginAttachment', name, size: 3100 * MiB }).ok, false);
  const pending = call({ action: 'beginAttachment', name, size: 550 * MiB });
  assert.equal(pending.ok, true);
  assert.equal(call({ ...part(0, MiB), token: pending.token }).ok, true);
  assert.equal(run({ action: 'clear' }).ok, true);
  assert.equal(call({ ...part(1, MiB), token: pending.token }).ok, false);
  assert.equal(fs.readdirSync(collector.getComposerDraftsStorePath(agDir) + '.data').length, 0);
});

test('Chromium backs up a batch without reading whole videos and restores only the selected files', {timeout: 60000}, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const paths = [];
  for (let i = 0; i < 20; i++) {
    const p = path.join(bridgeProfile.homeDir, 'photo-' + i + '.jpg');
    fs.writeFileSync(p, Buffer.from([i + 1, 2, 3]));
    paths.push(p);
  }
  const clip = path.join(bridgeProfile.homeDir, 'large.mp4');
  fs.writeFileSync(clip, Buffer.from([1]));
  fs.truncateSync(clip, 33 * 1024 * 1024 + 29);
  paths.push(clip);
  const page = await openTestBrowser(t, bridgeProfile.homeDir, function setup() {
    const api = contextMeterAPI;
    const get = api.getSettings;
    api.getSettings = async () => ({...await get(), composerDraftPersistenceEnabled: true,
      composerDraftPolicy: {includeAttachments: true, maxMiB: 256}});
    window.batch = { text: 'proposal', files: [], updatedAt: Date.now() };
    window.written = [];
    window.opened = [];
    let pending = null;
    api.composerDrafts = async p => {
      if (p.action === 'get') return {ok: true, draft: batch.files.length ? batch : null};
      if (p.action === 'beginAttachment') {
        pending = {name: p.name, size: p.size}; return {ok: true, token: 't'};
      }
      if (p.action === 'appendAttachment') {
        written.push(p.data.length);
        return {ok:p.token === 't', offset:p.offset + p.data.length};
      }
      if (p.action === 'attach' || p.action === 'finishAttachment') {
        const file = p.action === 'attach' ? {name: p.name, size: p.data.length} : pending;
        batch.files.push({...file, type: file.name.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg',
          id: batch.files.length.toString(16).padStart(32, '0')});
        return {ok:true, files:batch.files};
      }
      if (p.action === 'readAttachment') {
        const file = batch.files.find(f => f.id === p.id);
        opened.push(file.name);
        return {ok:true,...file,offset:p.offset,data:new Uint8Array(Math.min(1048576, file.size - p.offset))};
      }
      return {ok:true};
    };
    document.body.insertAdjacentHTML('beforeend','<div id="area" class="surface-composer" style="position:fixed;bottom:50px;left:60px;width:560px;" data-cascade-id="542d6642-ed7d-4622-a69d-9013fccbc57a">'
      + '<div role="textbox" id="writer" contenteditable="true" data-lexical-editor="true" style="min-height:40px"></div>'
      + '<input id="inputFiles" type="file" multiple hidden></div>');
    writer.addEventListener('paste', e => {
      const value=e.clipboardData?.getData('text/plain');
      if(value){e.preventDefault();writer.textContent=value;}
    });
    inputFiles.addEventListener('change', e => {
      for (const f of [...inputFiles.files]) {
        const chip = document.createElement('div');
        chip.setAttribute('data-testid', 'input-attachment');
        chip.textContent = f.name;
        area.appendChild(chip);
      }
      if(!e.isTrusted)window.received=[...inputFiles.files].map(f => [f.name, f.size]);
    });
    window.bar=()=>document.getElementById('ag-composer-drafts-host')?.shadowRoot;
  });
  if (!page) return;
  const {evaluate, cdp, waitFor, click} = page;
  await waitFor('typeof window.__AGContextMeter !== "undefined"');
  await evaluate('writer.focus();writer.textContent="proposal";true');
  const doc = await cdp.send('DOM.getDocument');
  const node = await cdp.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#inputFiles'});
  await cdp.send('DOM.setFileInputFiles',{nodeId:node.nodeId,files:paths});
  await waitFor('batch.files.length===21', 12000);
  assert.deepEqual(await evaluate('[written.length,Math.max(...written),written.at(-1)]'), [34,1048576,29]);
  await evaluate(`inputFiles.value='';writer.textContent='';
    area.querySelectorAll('[data-testid="input-attachment"]').forEach(n=>n.remove());
    const change=id=>{area.dataset.cascadeId=id;writer.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));};
    change('1cc3142b-994a-4cb0-b8f6-f7dc52503a3f');change('542d6642-ed7d-4622-a69d-9013fccbc57a');`);
  await waitFor('bar()?.querySelector("[data-testid=ag-composer-draft-restore]")');
  await click('bar().querySelector("[data-testid=ag-composer-draft-restore]")');
  await waitFor('bar()?.querySelector("dialog[open]")');
  assert.deepEqual(await evaluate('[bar().querySelectorAll("li input:checked").length,opened.length]'), [21,0]);
  await evaluate('window.everyFile=bar().querySelector("[data-testid=ag-cd-files-all]");true');
  assert.ok(await evaluate('everyFile?.checked'));
  await click('everyFile');
  assert.deepEqual(await evaluate('[bar().querySelectorAll("li input:checked").length,bar().querySelector("[data-testid=ag-cd-files-confirm]").disabled]'), [0,true]);
  await click('everyFile');
  assert.equal(await evaluate('bar().querySelectorAll("li input:checked").length'),21);
  await click('everyFile');
  await evaluate('const fields=bar().querySelectorAll("li input");[0,19,20].forEach(i=>fields[i].click());true');
  assert.deepEqual(await evaluate('[everyFile.indeterminate, opened.length]'),[true,0]);
  await click('bar().querySelector("[data-testid=ag-cd-files-confirm]")');
  await waitFor('window.received?.length===3', 12000);
  assert.deepEqual(await evaluate('received'), [['photo-0.jpg',3],['photo-19.jpg',3],['large.mp4',33*1048576+29]]);
  assert.deepEqual(await evaluate('[...new Set(opened)]'),['photo-0.jpg','photo-19.jpg','large.mp4']);
  assert.equal(await evaluate('writer.textContent'), 'proposal');
});

test('opt-out leaves no editor or unload listeners, including after live settings changes', t => {
  const { doc, win, listenerCounts } = createMiniDom();
  const ctrl = AGComposerDrafts.createComposerDraftsController({ document: doc, window: win, enabled: false });
  t.after(() => ctrl.dispose());
  ctrl.start();
  assert.equal(listenerCounts().total, 0);
  for (let pass = 0; pass < 2; pass++) {
    ctrl.setConfig({ enabled: true });
    ctrl.setConfig({ enabled: true });
    assert.equal(listenerCounts().input, 1);
    assert.equal(listenerCounts().pagehide, 1);
    assert.equal(listenerCounts().beforeunload, 0);
    assert.equal(listenerCounts().drop, 0);
    ctrl.setConfig({ policy: { includeAttachments: true } });
    ctrl.setConfig({ policy: { includeAttachments: true, maxMiB: 512 } });
    assert.equal(listenerCounts().drop, 1);
    ctrl.setConfig({ policy: { includeAttachments: false } });
    assert.equal(listenerCounts().drop, 0);
    ctrl.setConfig({ enabled: false });
    assert.equal(listenerCounts().total, 0);
  }
  ctrl.setConfig({ enabled: true });
  ctrl.dispose();
  assert.equal(listenerCounts().total, 0);
});

test('G4: resolveLocalPathSafe handles NTFS Junctions, blocks UNC/ADS/root-fence escapes, and PR2 self-heals cleanup:null & reports 8+ structured error codes', async t => {
  const revealMod = require('../lib/meter-file-reveal');
  const resolveLocalPathSafe = revealMod.resolveLocalPathSafe || collector.resolveLocalPathSafeForDrafts;
  const sameLocalPath = revealMod.sameLocalPath || collector.sameLocalPathForDrafts;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-g4-junction-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const realHome = path.join(base, 'real-appdata');
  fs.mkdirSync(realHome, { recursive: true });
  const junctionHome = path.join(base, 'junction-home');
  if (process.platform === 'win32') {
    fs.symlinkSync(realHome, junctionHome, 'junction');
  } else {
    fs.symlinkSync(realHome, junctionHome, 'dir');
  }

  // 1. resolveLocalPathSafe resolves local-drive Junction to native realpath & enforces rootFence
  const resolvedJ = resolveLocalPathSafe(junctionHome, { allowAncestorJunction: true, allowLeafSymlink: true, requireDirectory: true });
  assert.equal(resolvedJ.ok, true);
  assert.equal(resolvedJ.hasReparsePoint, true);
  assert.equal(sameLocalPath(resolvedJ.realPath, realHome), true);

  // Blocks UNC and NTFS ADS and leaf symlink when disallowed
  assert.equal(resolveLocalPathSafe('\\\\evil-server\\share\\file.txt').errorCode, 'unc_blocked');
  assert.equal(resolveLocalPathSafe(junctionHome, { allowLeafSymlink: false }).errorCode, 'symlink_unsafe');
  if (process.platform === 'win32') {
    assert.equal(resolveLocalPathSafe(path.join(realHome, 'draft.txt:evil.exe'), { mustExist: false }).ok, false);
  }
  const outside = path.join(base, 'outside-dir');
  fs.mkdirSync(outside, { recursive: true });
  assert.equal(resolveLocalPathSafe(outside, { rootFence: realHome }).errorCode, 'outside_workspace');

  // 2. Draft CRUD + migration works seamlessly through NTFS Junction agDir + Chinese/space folder
  const runJ = payload => collector.handleComposerDraftsAction(payload, { agDir: junctionHome });
  assert.equal(runJ({ action: 'save', scopeKey: 'conv-j1', text: 'saved via junction' }).ok, true);
  assert.equal(runJ({ action: 'get', scopeKey: 'conv-j1' }).draft.text, 'saved via junction');

  const cnDest = path.join(base, '草稿 备份 (测试)');
  fs.mkdirSync(cnDest, { recursive: true });
  const moved = collector.moveComposerDrafts(cnDest, { agDir: junctionHome });
  assert.equal(moved.ok, true);
  assert.equal(moved.count, 1);
  assert.equal(moved.custom, true);
  assert.equal(runJ({ action: 'get', scopeKey: 'conv-j1' }).draft.text, 'saved via junction');

  // same_folder
  const sameRes = collector.moveComposerDrafts(cnDest, { agDir: junctionHome });
  assert.equal(sameRes.ok, true);
  assert.equal(sameRes.unchanged, true);
  assert.equal(sameRes.error, 'same_folder');

  // resetComposerDraftsFolder returns to default realHome
  const metaBeforeReset = collector.getComposerDraftLocationMeta(junctionHome);
  assert.equal(metaBeforeReset.isCustom, true);
  assert.equal(metaBeforeReset.draftCount, 1);
  const resetRes = collector.resetComposerDraftsFolder({ agDir: junctionHome });
  assert.equal(resetRes.ok, true);
  assert.equal(resetRes.custom, false);
  assert.equal(collector.getComposerDraftLocationMeta(junctionHome).isCustom, false);

  // 3. Self-heal stale historical {"version":1,"active":null,"cleanup":null} deadlock
  const locPath = path.join(realHome, 'composer_drafts_location_v1.json');
  fs.writeFileSync(locPath, JSON.stringify({ version: 1, id: 'a'.repeat(32), active: null, cleanup: null }), 'utf8');
  assert.equal(collector.getComposerDraftFolderLabel(junctionHome), 'default');
  const destAfterHeal = path.join(base, 'after-heal');
  fs.mkdirSync(destAfterHeal, { recursive: true });
  const healMove = collector.moveComposerDrafts(destAfterHeal, { agDir: junctionHome });
  assert.equal(healMove.ok, true);
  const locAfter = JSON.parse(fs.readFileSync(locPath, 'utf8'));
  assert.equal(Object.hasOwn(locAfter, 'cleanup'), false);

  // 4. Structured error codes (never swallowed into generic migration_failed)
  assert.equal(collector.moveComposerDrafts('\\\\server\\share\\drafts', { agDir: junctionHome }).error, 'symlink_unsafe');
  assert.equal(collector.moveComposerDrafts('relative/path', { agDir: junctionHome }).error, 'invalid_folder');
  assert.equal(collector.moveComposerDrafts(path.join(base, 'does-not-exist-xyz'), { agDir: junctionHome }).error, 'path_not_found');
  // Nested subdirectory inside `.json.data` must also be rejected
  const nestedDataDir = path.join(base, 'composer_drafts_v1.json.data', 'scope_nested');
  fs.mkdirSync(nestedDataDir, { recursive: true });
  assert.equal(collector.moveComposerDrafts(nestedDataDir, { agDir: junctionHome }).error, 'invalid_folder');
  const occupiedParent = path.join(base, 'occupied-parent');
  fs.mkdirSync(path.join(occupiedParent, 'Antigravity Composer Drafts'), { recursive: true });
  fs.writeFileSync(path.join(occupiedParent, 'Antigravity Composer Drafts', 'foreign.txt'), 'x', 'utf8');
  assert.equal(collector.moveComposerDrafts(occupiedParent, { agDir: junctionHome }).error, 'folder_occupied');

  // Mock EACCES, EBUSY, ENOSPC to verify structured propagation
  for (const [sysCode, expectedErr] of [['EACCES', 'permission_denied'], ['EBUSY', 'file_locked'], ['ENOSPC', 'disk_full']]) {
    const targetDir = path.join(base, 'err-' + sysCode);
    fs.mkdirSync(targetDir, { recursive: true });
    const origMkdir = fs.mkdirSync;
    const mock = t.mock.method(fs, 'mkdirSync', function (p, ...rest) {
      if (String(p).includes('err-' + sysCode)) {
        const e = new Error('simulated ' + sysCode);
        e.code = sysCode;
        throw e;
      }
      return origMkdir.call(this, p, ...rest);
    });
    const res = collector.moveComposerDrafts(targetDir, { agDir: junctionHome });
    mock.mock.restore();
    assert.equal(res.ok, false);
    assert.equal(res.error, expectedErr, `expected ${expectedErr} for ${sysCode}`);
  }
});

test('PR2 regression: deleted custom draft folder heals on clear/reset/move, picker walks up to existing parent, and Windows MAX_PATH fails cleanly', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-draft-deleted-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const agDir = path.join(base, 'home-ag');
  const customParentA = path.join(base, 'user-folder-a', 'nested');
  const customParentB = path.join(base, 'user-folder-b');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(customParentA, { recursive: true });
  fs.mkdirSync(customParentB, { recursive: true });

  // 1. Move to custom folder A and save a draft
  assert.equal(collector.moveComposerDrafts(customParentA, { agDir }).ok, true);
  assert.equal(collector.handleComposerDraftsAction({ action: 'save', scopeKey: 'conv-del-1', text: 'hello' }, { agDir }).ok, true);

  // 2. Simulate user manually deleting the custom draft folder AND its parent directory!
  fs.rmSync(path.join(base, 'user-folder-a'), { recursive: true, force: true });

  // Meta reports missingDir=true, isCustom=true (so Reset/Choose/Clear stay actionable), and picker walks up to existing ancestor `base`
  const metaMissing = collector.getComposerDraftLocationMeta(agDir);
  assert.equal(metaMissing.unavailable, true);
  assert.equal(metaMissing.missingDir, true);
  assert.equal(metaMissing.isCustom, true);
  assert.equal(fs.existsSync(collector.getComposerDraftPickerPath(agDir)), true);
  assert.equal(path.resolve(collector.getComposerDraftPickerPath(agDir)), path.resolve(base));

  // Silent auto-save MUST still fail rather than silently falling back to C:\
  assert.equal(collector.handleComposerDraftsAction({ action: 'save', scopeKey: 'conv-del-2', text: 'nope' }, { agDir }).ok, false);

  // Explicit user CLEAR must succeed and self-heal back to default instead of deadlocking!
  const clearRes = collector.handleComposerDraftsAction({ action: 'clear' }, { agDir });
  assert.equal(clearRes.ok, true);
  assert.equal(clearRes.cleared, true);
  assert.equal(clearRes.resetToDefault, true);
  const metaHealed = collector.getComposerDraftLocationMeta(agDir);
  assert.equal(metaHealed.unavailable, false);
  assert.equal(metaHealed.isCustom, false);

  // 3. Repeat deleted-folder state and test explicit MOVE to new folder B (must NOT report cleanup_pending!)
  fs.mkdirSync(customParentA, { recursive: true });
  assert.equal(collector.moveComposerDrafts(customParentA, { agDir }).ok, true);
  fs.rmSync(customParentA, { recursive: true, force: true });
  const moveAfterDel = collector.moveComposerDrafts(customParentB, { agDir });
  assert.equal(moveAfterDel.ok, true);
  assert.equal(moveAfterDel.recoveredFromMissing, true);
  assert.equal(moveAfterDel.custom, true);

  // 4. Repeat deleted-folder state and test explicit RESET to default
  fs.rmSync(customParentB, { recursive: true, force: true });
  const resetAfterDel = collector.resetComposerDraftsFolder({ agDir });
  assert.equal(resetAfterDel.ok, true);
  assert.equal(resetAfterDel.recoveredFromMissing, true);
  assert.equal(resetAfterDel.custom, false);

  // 5. Windows MAX_PATH guard returns structured path_too_long before creating an unusable deep folder
  if (process.platform === 'win32') {
    const deepSegments = Array.from({ length: 6 }, (_, i) => 'segment_' + i + '_' + 'a'.repeat(24));
    const deepDir = path.join(base, ...deepSegments);
    fs.mkdirSync(deepDir, { recursive: true });
    const tooLongRes = collector.moveComposerDrafts(deepDir, { agDir });
    assert.equal(tooLongRes.ok, false);
    assert.equal(tooLongRes.error, 'path_too_long');
  }
});

test('Wave 4 (#7a): removing an attachment with generic/missing chip label never fires fileSkipped or wipes remaining backups', async t => {
  const actions = [];
  const toasts = [];
  const files = [
    { name: 'shot-a.png', id: 'a'.repeat(32), size: 120 },
    { name: 'shot-b.png', id: 'b'.repeat(32), size: 140 }
  ];
  const { ctrl, editor, doc, makeEl } = draftFixture(t, {
    storage: undefined,
    policy: { includeAttachments: true },
    getDraftRemote: () => ({ ok: true, draft: { text: '', files, updatedAt: Date.now() } }),
    fileAction: data => { actions.push(data); return { ok: true, files: files.filter(f => f.id !== data.id) }; },
    onToast: (msg, tone) => toasts.push({ msg, tone })
  });

  // Case 1: two image-only chips with generic alt="attachment" — positional disambiguation removes only chip[1]
  const chip0 = makeEl('div', { 'data-testid': 'input-attachment' });
  const img0 = makeEl('img', { alt: 'attachment' });
  chip0.appendChild(img0);
  const chip1 = makeEl('div', { 'data-testid': 'input-attachment' });
  const img1 = makeEl('img', { alt: 'attachment' });
  const btn1 = makeEl('button', { type: 'button', 'data-testid': 'input-attachment-remove' });
  chip1.appendChild(img1);
  chip1.appendChild(btn1);
  editor.parentElement.appendChild(chip0);
  editor.parentElement.appendChild(chip1);
  ctrl.start();
  doc.fire('click', { target: btn1, isTrusted: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(actions, [{ action: 'forgetAttachments', scopeKey: 'a', id: files[1].id }]);
  assert.equal(toasts.length, 0, 'must never emit false fileSkipped toast on attachment removal');

  // Case 2: unidentifiable chip count mismatch — must NEVER send empty id that wipes remaining backups
  actions.length = 0;
  chip0.remove();
  doc.fire('click', { target: btn1, isTrusted: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(actions.length, 0, 'ambiguous removal must not wipe remaining backups with empty id');
  assert.equal(toasts.length, 0, 'ambiguous removal must not fire misleading fileSkipped error toast');
});

test('Wave 4 (#7c): restoring then manually clearing composer via Backspace/cut prevents re-prompt on switch-away and switch-back, and flushPendingDraft honors live empty text', async t => {
  const disk = new Map([['conv-a', { text: 'Restored draft body', updatedAt: Date.now() - 1000 }]]);
  let currentScope = 'conv-a';
  const { ctrl, editor, doc } = draftFixture(t, {
    storage: undefined,
    getScopeKey: () => currentScope,
    getDraftRemote: async key => ({ ok: true, draft: disk.get(key) || null }),
    saveDraftRemote: async (key, text, updatedAt) => { disk.set(key, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async key => { disk.delete(key); return { ok: true }; }
  });
  ctrl.start();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().bannerVisible, true);
  ctrl.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-restore"]').click();
  assert.equal(editor.textContent, 'Restored draft body');
  assert.equal(ctrl.getStatus().bannerVisible, false);

  // User clears editor via keydown Backspace without firing input (Lexical edge case)
  doc.fire('keydown', { target: editor, key: 'Backspace', isTrusted: true });
  editor.textContent = '';
  await new Promise(r => setTimeout(r, 25));
  assert.equal(disk.has('conv-a'), false, 'clearing after restore must delete persisted draft');

  // Switch away and back — must NOT re-prompt
  currentScope = 'conv-b';
  ctrl.syncScope({ editorEl: editor });
  await new Promise(r => setTimeout(r, 15));
  currentScope = 'conv-a';
  ctrl.syncScope({ editorEl: editor });
  await new Promise(r => setTimeout(r, 25));
  assert.equal(ctrl.getStatus().bannerVisible, false, 'switch away and back after manual clear must not re-prompt');

  // Live-text guard in flushPendingDraft: typing then clearing before debounce must not flush stale text
  editor.textContent = 'ephemeral text';
  doc.fire('input', { target: editor });
  assert.equal(ctrl.getStatus().hasPendingDebounce, true);
  editor.textContent = '';
  const flushed = ctrl.flushPendingDraft();
  assert.equal(flushed, false, 'flushPendingDraft must abort when live editor is already empty');
  await new Promise(r => setTimeout(r, 15));
  assert.equal(disk.has('conv-a'), false);
});

test('Review regression: slow chunked finishAttachment preserves newer text typed during upload, and MAIN_CAPABILITIES exposes composerDrafts', async t => {
  const { agDir } = isolatedDraftStore(t);
  const { MAIN_CAPABILITIES } = require('../lib/meter-main');
  assert.equal(MAIN_CAPABILITIES.composerDrafts, true);

  collector.savePluginSettings({
    composerDraftPersistenceEnabled: true,
    uiPreferences: { composerDraftPolicy: { includeAttachments: true, maxMiB: 64 } }
  }, { agDir });
  const scopeKey = 'conv-chunk-race';
  const t0 = Date.now() - 5000;
  const begin = collector.handleComposerDraftFile({
    action: 'beginAttachment',
    scopeKey,
    name: 'video.mp4',
    size: 16,
    text: 'initial text',
    updatedAt: t0
  }, { agDir });
  assert.equal(begin.ok, true, `beginAttachment failed: ${JSON.stringify(begin)}`);
  const part = collector.handleComposerDraftFile({
    action: 'appendAttachment',
    scopeKey,
    token: begin.token,
    offset: 0,
    data: Buffer.alloc(16, 0x41)
  }, { agDir });
  assert.equal(part.ok, true);

  // User continues typing while chunks are uploading -> auto-save advances updatedAt and text
  const saved = collector.handleComposerDraftsAction({
    action: 'save',
    scopeKey,
    text: 'newer text typed during upload',
    updatedAt: t0 + 3000
  }, { agDir });
  assert.equal(saved.ok, true);
  assert.equal(saved.saved, true);

  // Completing the chunked upload must succeed AND preserve the newer text instead of returning stale or reverting!
  const finished = collector.handleComposerDraftFile({
    action: 'finishAttachment',
    scopeKey,
    token: begin.token
  }, { agDir });
  assert.equal(finished.ok, true, `finishAttachment failed: ${JSON.stringify(finished)}`);
  assert.equal(finished.files.length, 1);
  const after = collector.handleComposerDraftsAction({ action: 'get', scopeKey }, { agDir });
  assert.equal(after.draft.text, 'newer text typed during upload');
  assert.equal(after.draft.files.length, 1);

  // getPluginSettings returns consistent composerDraftFolder and composerDraftMeta without error
  const settings = collector.getPluginSettings(agDir);
  assert.equal(settings.composerDraftFolder, settings.composerDraftMeta.folderLabel);
  assert.equal(settings.composerDraftMeta.draftCount, 1);

  // Same-millisecond concurrent save during chunked upload must preserve newer text & truncated flag
  const sameMsScope = 'conv-chunk-samems';
  const sameTs = Date.now() - 2000;
  const b2 = collector.handleComposerDraftFile({
    action: 'beginAttachment',
    scopeKey: sameMsScope,
    name: 'clip.mp4',
    size: 8,
    text: 'snapshot-v1',
    updatedAt: sameTs
  }, { agDir });
  assert.equal(b2.ok, true);
  assert.equal(collector.handleComposerDraftFile({
    action: 'appendAttachment', scopeKey: sameMsScope, token: b2.token, offset: 0, data: Buffer.alloc(8, 0x42)
  }, { agDir }).ok, true);
  assert.equal(collector.handleComposerDraftsAction({
    action: 'save', scopeKey: sameMsScope, text: 'same-ms-newer-text', updatedAt: sameTs, truncated: true
  }, { agDir }).ok, true);
  const f2 = collector.handleComposerDraftFile({ action: 'finishAttachment', scopeKey: sameMsScope, token: b2.token }, { agDir });
  assert.equal(f2.ok, true);
  const after2 = collector.handleComposerDraftsAction({ action: 'get', scopeKey: sameMsScope }, { agDir });
  assert.equal(after2.draft.text, 'same-ms-newer-text');
  assert.equal(after2.draft.truncated, true);

  // Externally removed cleanup directory must yield identical non-pending label in both folderLabel & locationMeta
  const locPath = path.join(agDir, 'composer_drafts_location_v1.json');
  const goneCleanupDir = path.join(agDir, 'removed-old-location', 'Antigravity Composer Drafts');
  fs.mkdirSync(goneCleanupDir, { recursive: true });
  fs.writeFileSync(locPath, JSON.stringify({
    version: 1,
    id: '0123456789abcdef0123456789abcdef',
    active: null,
    cleanup: { dir: goneCleanupDir, id: 'fedcba9876543210fedcba9876543210' }
  }), 'utf8');
  assert.equal(collector.getComposerDraftFolderLabel(agDir), 'pending');
  assert.equal(collector.getComposerDraftLocationMeta(agDir).folderLabel, 'pending');
  fs.rmSync(goneCleanupDir, { recursive: true, force: true });
  assert.equal(collector.getComposerDraftFolderLabel(agDir), 'default');
  assert.equal(collector.getComposerDraftLocationMeta(agDir).folderLabel, 'default');
  fs.unlinkSync(locPath);

  // Metadata mtime+size cache: repeated getComposerDraftLocationMeta calls skip re-reading draft JSON when unchanged,
  // and immediately invalidate after draft writes
  const meta1 = collector.getComposerDraftLocationMeta(agDir);
  assert.equal(meta1.draftCount, 2);
  let draftReads = 0;
  const origReadFileSync = fs.readFileSync;
  fs.readFileSync = function wrappedReadFileSync(p, ...rest) {
    if (typeof p === 'string' && p.endsWith('composer_drafts_v1.json')) draftReads += 1;
    return origReadFileSync.call(fs, p, ...rest);
  };
  try {
    const meta2 = collector.getComposerDraftLocationMeta(agDir);
    const meta3 = collector.getComposerDraftLocationMeta(agDir);
    assert.equal(meta2.draftCount, 2);
    assert.equal(meta3.draftCount, 2);
    assert.equal(draftReads, 0, 'unchanged repeated locationMeta polls must hit metadata cache without re-reading composer_drafts_v1.json');
  } finally {
    fs.readFileSync = origReadFileSync;
  }
  assert.equal(collector.handleComposerDraftsAction({ action: 'delete', scopeKey: sameMsScope }, { agDir }).ok, true);
  assert.equal(collector.getComposerDraftLocationMeta(agDir).draftCount, 1, 'draft write must immediately invalidate metadata cache');

  // Symlink/junction target mutation behind a cached path MUST invalidate draftMetaPathSig (not rely solely on lstatSync)
  const linkTarget = path.join(agDir, 'symlink-target-dir');
  const linkCleanupDir = path.join(agDir, 'symlink-parent', 'Antigravity Composer Drafts');
  fs.mkdirSync(linkTarget, { recursive: true });
  fs.mkdirSync(path.dirname(linkCleanupDir), { recursive: true });
  fs.symlinkSync(linkTarget, linkCleanupDir, process.platform === 'win32' ? 'junction' : 'dir');
  fs.writeFileSync(locPath, JSON.stringify({
    version: 1,
    id: '0123456789abcdef0123456789abcdef',
    active: null,
    cleanup: { dir: linkCleanupDir, id: 'fedcba9876543210fedcba9876543210' }
  }), 'utf8');
  assert.equal(collector.getComposerDraftLocationMeta(agDir).unavailable, true, 'symlink cleanup dir must fail draftFileStat safely');
  // Removing the target behind the junction turns it into a dangling link; cached signature must detect the change
  fs.rmSync(linkTarget, { recursive: true, force: true });
  fs.rmSync(linkCleanupDir, { recursive: true, force: true });
  fs.unlinkSync(locPath);
  assert.equal(collector.getComposerDraftLocationMeta(agDir).folderLabel, 'default');

  // Composer drafts banner reposition must defer while document.hidden === true and flush on visibilitychange
  const cdSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'composer-drafts.js'), 'utf8');
  assert.match(cdSrc, /bannerRepositionDeferredWhileHidden\s*=\s*true/);
  assert.match(cdSrc, /else if\s*\(\s*bannerRepositionDeferredWhileHidden\s*\)/);
});

test('Track 3 Bug A: New Chat Turn-1 Lexical Enter / Send button / form submit with text + image across .agy-home unmount -> null frame -> /c/<uuid> fresh editor B deletes draft:new:* and never resurrects on New Chat', async t => {
  const uuid1 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const uuid2 = '11111111-2222-4333-8444-555555555555';
  const disk = new Map();
  const deletes = [];
  const uploads = [];
  let routeScope = '';
  let fileIdCounter = 0;

  const { doc, win, makeEl } = createMiniDom();
  const storage = createMemoryStorage();

  function mountHomeEditor(label = 'Send prompt') {
    const home = makeEl('div', { class: 'agy-home' });
    const composer = makeEl('div', { class: 'surface-composer' });
    const form = makeEl('form');
    const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
    const fileInput = makeEl('input', { type: 'file', multiple: 'true' });
    fileInput.matches = sel => String(sel || '').includes('input[type="file"]');
    const sendBtn = makeEl('button', { type: 'button', 'aria-label': label });
    const stopBtn = makeEl('button', { type: 'button', 'aria-label': 'Stop generating' });
    const attachBtn = makeEl('button', { type: 'button', 'aria-label': 'Attach file' });
    const disabledSendBtn = makeEl('button', { type: 'button', 'aria-label': 'Send (Enter)', disabled: 'true' });
    disabledSendBtn.disabled = true;
    form.appendChild(editor);
    form.appendChild(fileInput);
    form.appendChild(sendBtn);
    form.appendChild(stopBtn);
    form.appendChild(attachBtn);
    composer.appendChild(form);
    home.appendChild(composer);
    doc.body.appendChild(home);
    doc.activeElement = editor;
    return { home, composer, form, editor, fileInput, sendBtn, stopBtn, attachBtn, disabledSendBtn };
  }

  function mountConversationEditor(uuid) {
    const view = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': uuid });
    const composer = makeEl('div', { class: 'surface-composer' });
    const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
    composer.appendChild(editor);
    view.appendChild(composer);
    doc.body.appendChild(view);
    doc.activeElement = editor;
    return { view, composer, editor };
  }

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 60,
    fileAcceptWaitMs: 60,
    fileAcceptSettleMs: 10,
    enableScopePoll: false,
    policy: { includeAttachments: true, maxMiB: 256 },
    getScopeKey: ed => ed?.closest?.('[data-cascade-id]')?.getAttribute?.('data-cascade-id') || routeScope,
    getProjectId: () => 'proj-alpha',
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => {
      const existing = disk.get(k);
      disk.set(k, { text, updatedAt, ...(existing?.files?.length ? { files: existing.files } : {}) });
      return { ok: true };
    },
    deleteDraftRemote: async k => { deletes.push(k); disk.delete(k); return { ok: true }; },
    fileAction: async req => {
      uploads.push(req.action);
      if (req.action === 'attach') {
        const id = (++fileIdCounter).toString(16).padStart(32, '0');
        const prev = disk.get(req.scopeKey) || { text: req.text || '', updatedAt: req.updatedAt, files: [] };
        const files = [...(prev.files || []), { id, name: req.name, size: req.size, type: 'image/png' }];
        disk.set(req.scopeKey, { text: req.text ?? prev.text, updatedAt: req.updatedAt, files });
        return { ok: true, files };
      }
      return { ok: true };
    }
  });
  t.after(() => ctrl.dispose());

  // Pass 1: Turn 1 with text + image, submitted via Lexical Enter (target calls ev.preventDefault())
  let home1 = mountHomeEditor('Send prompt');
  ctrl.start();
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-alpha');

  // Non-send buttons (stop / attach) must not trigger pendingSend
  home1.editor.textContent = 'Turn 1 prompt with screenshot';
  doc.fire('input', { target: home1.editor });
  ctrl.flushPendingDraft();
  assert.equal(disk.get('draft:new:proj-alpha')?.text, 'Turn 1 prompt with screenshot');

  // Attach a valid image chip
  const imgFile = { name: 'shot1.png', size: 128, type: 'image/png', arrayBuffer: async () => new Uint8Array(128).buffer };
  home1.fileInput.files = [imgFile];
  doc.fire('change', { target: home1.fileInput, isTrusted: true });
  const chip1 = makeEl('div', { 'data-testid': 'chat-composer-attachment' });
  chip1.textContent = 'shot1.png';
  home1.composer.appendChild(chip1);
  await new Promise(r => setTimeout(r, 40));
  assert.equal(disk.get('draft:new:proj-alpha')?.files?.length, 1);

  // Lexical Enter: capture phase sees defaultPrevented=false; target phase calls preventDefault()
  const enterEv = { key: 'Enter', target: home1.editor, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  doc.fire('keydown', enterEv);
  enterEv.preventDefault();

  // React unmounts .agy-home (transient ed === null frame before /c/<uuid> mounts)
  home1.home.remove();
  doc.activeElement = doc.body;
  routeScope = uuid1;
  ctrl.syncScope(); // transient ed === null frame: must preserve pendingSend and NOT flush draft:new:*
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-alpha');

  // /c/<uuid1> mounts brand-new empty editor B
  const conv1 = mountConversationEditor(uuid1);
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 30));

  assert.equal(ctrl.getStatus().activeScopeKey, uuid1);
  assert.equal(disk.has('draft:new:proj-alpha'), false, 'draft:new:proj-alpha must be deleted on .agy-home -> /c/<uuid> Lexical Enter send');
  assert.equal(JSON.parse(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}')['draft:new:proj-alpha'], undefined);
  assert.ok(deletes.includes('draft:new:proj-alpha'));

  // Multi-turn chat inside /c/<uuid1>, then user clicks "New Chat" -> 0 recovery banners!
  conv1.editor.textContent = 'Turn 2 follow up';
  doc.fire('input', { target: conv1.editor });
  ctrl.flushPendingDraft();
  const enterEv2 = { key: 'Enter', target: conv1.editor, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  doc.fire('keydown', enterEv2);
  enterEv2.preventDefault();
  conv1.editor.textContent = '';
  doc.fire('input', { target: conv1.editor });
  await new Promise(r => setTimeout(r, 25));
  assert.equal(disk.has(uuid1), false);

  conv1.view.remove();
  routeScope = '';
  const home2 = mountHomeEditor('Send (Enter)');
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-alpha');
  assert.equal(ctrl.getStatus().bannerVisible, false, 'Clicking New Chat after multi-turn chat must show 0 stale Turn-1 recovery banners');

  // Pass 2: Send button click ("Send (Enter)") + fresh editor B mount
  home2.editor.textContent = 'Second new chat via Send button';
  doc.fire('input', { target: home2.editor });
  // Still inside debounce window (pendingDraftPayload != null) when clicking Send!
  home2.sendBtn.click();
  home2.home.remove();
  doc.activeElement = doc.body;
  routeScope = uuid2;
  ctrl.syncScope(); // null frame
  const conv2 = mountConversationEditor(uuid2);
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 90)); // wait past debounceMs=60
  assert.equal(disk.has('draft:new:proj-alpha'), false, 'pendingDraftPayload must NEVER flush after route-confirmed Send button submit');
  conv2.view.remove();

  // Pass 3: Form submit event & disabled send button guard
  routeScope = '';
  const home3 = mountHomeEditor('发送消息');
  ctrl.syncScope();
  home3.editor.textContent = 'Form submit prompt';
  doc.fire('input', { target: home3.editor });
  ctrl.flushPendingDraft();
  doc.fire('submit', { target: home3.form });
  home3.home.remove();
  routeScope = uuid1;
  const conv3 = mountConversationEditor(uuid1);
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(disk.has('draft:new:proj-alpha'), false, 'capture-phase submit event must confirm new-chat send');
  conv3.view.remove();

  // Disabled Send button must NOT trigger pendingSend on Enter or click
  routeScope = '';
  const home4 = mountHomeEditor('Send prompt');
  home4.sendBtn.disabled = true;
  ctrl.syncScope();
  home4.editor.textContent = 'Blocked while disabled';
  doc.fire('input', { target: home4.editor });
  ctrl.flushPendingDraft();
  doc.fire('keydown', { key: 'Enter', target: home4.editor });
  home4.sendBtn.click();
  home4.home.remove();
  routeScope = uuid2;
  const conv4 = mountConversationEditor(uuid2);
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(disk.get('draft:new:proj-alpha')?.text, 'Blocked while disabled', 'disabled send button must not confirm send');
  conv4.view.remove();
});

test('Track 3 Bug A negative guard: clicking sidebar conversation link preserves unsent draft:new:* and flushes via outgoing prevEditor', async t => {
  const existingUuid = '22222222-3333-4444-8555-666666666666';
  const disk = new Map();
  const { doc, win, makeEl } = createMiniDom();
  const storage = createMemoryStorage();

  const sidebarLink = makeEl('a', { class: 'left-nav-item', 'data-session-id': existingUuid });
  doc.body.appendChild(sidebarLink);

  const home = makeEl('div', { class: 'agy-home' });
  const homeComposer = makeEl('div', { class: 'surface-composer' });
  const homeEditor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  homeComposer.appendChild(homeEditor);
  home.appendChild(homeComposer);
  doc.body.appendChild(home);
  doc.activeElement = homeEditor;

  let routeScope = '';
  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 500,
    enableScopePoll: false,
    getScopeKey: ed => ed?.closest?.('[data-cascade-id]')?.getAttribute?.('data-cascade-id') || routeScope,
    getProjectId: () => 'proj-beta',
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async k => { disk.delete(k); return { ok: true }; }
  });
  t.after(() => ctrl.dispose());
  ctrl.start();

  // Type unsent draft inside debounce window (not flushed yet)
  homeEditor.textContent = 'Unsent new chat draft before switching sidebar';
  doc.fire('input', { target: homeEditor });
  assert.equal(ctrl.getStatus().hasPendingDebounce, true);

  // Even if Enter was previously pressed (e.g. blocked without submitting), clicking sidebar outside composer cancels pendingSend!
  doc.fire('keydown', { key: 'Enter', target: homeEditor });
  doc.fire('pointerdown', { target: sidebarLink });
  sidebarLink.click();

  // Host mounts existing conversation editor B (empty) and switches route to existingUuid
  const convView = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': existingUuid });
  const convComposer = makeEl('div', { class: 'surface-composer' });
  const convEditor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  convComposer.appendChild(convEditor);
  convView.appendChild(convComposer);
  doc.body.appendChild(convView);
  home.remove();
  doc.activeElement = convEditor;
  routeScope = existingUuid;

  // syncScope must flush pendingDraftPayload using outgoing prevEditor (NOT new empty convEditor!)
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 25));

  assert.equal(disk.get('draft:new:proj-beta')?.text, 'Unsent new chat draft before switching sidebar',
    'switching chats via sidebar link must preserve draft:new:* and flush outgoing prevEditor text');
  assert.equal(JSON.parse(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}')['draft:new:proj-beta']?.text,
    'Unsent new chat draft before switching sidebar');

  // Returning to New Chat offers the preserved draft
  convView.remove();
  const homeBack = makeEl('div', { class: 'agy-home' });
  const backComposer = makeEl('div', { class: 'surface-composer' });
  const backEditor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  backComposer.appendChild(backEditor);
  homeBack.appendChild(backComposer);
  doc.body.appendChild(homeBack);
  doc.activeElement = backEditor;
  routeScope = '';
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(ctrl.getStatus().bannerVisible, true, 'returning to New Chat must offer preserved unsent draft');
});

test('Track 3 Bug B: rejected >20MB video mounts 0 chips -> 0 IPC uploads, 0 toasts, 0 phantom drafts, 0 recovery banners; partial batch backs up ONLY host-accepted files', async t => {
  const ipcCalls = [];
  const toasts = [];
  const disk = new Map();
  let fileSeq = 0;

  const { doc, win, makeEl, editor, ctrl, type } = draftFixture(t, {
    storage: undefined,
    policy: { includeAttachments: true, maxMiB: 256 },
    fileAcceptWaitMs: 70,
    fileAcceptSettleMs: 15,
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => {
      const prev = disk.get(k);
      disk.set(k, { text, updatedAt, ...(prev?.files?.length ? { files: prev.files } : {}) });
      return { ok: true };
    },
    deleteDraftRemote: async k => { disk.delete(k); return { ok: true }; },
    fileAction: async req => {
      ipcCalls.push(req);
      if (req.action === 'attach') {
        const id = (++fileSeq).toString(16).padStart(32, '0');
        const prev = disk.get(req.scopeKey) || { text: req.text || '', updatedAt: req.updatedAt, files: [] };
        const files = [...(prev.files || []), { id, name: req.name, size: req.size, type: 'image/png' }];
        disk.set(req.scopeKey, { text: req.text ?? prev.text, updatedAt: req.updatedAt, files });
        return { ok: true, files };
      }
      if (req.action === 'forgetAttachments') {
        const prev = disk.get(req.scopeKey);
        const remaining = (prev?.files || []).filter(f => f.id !== req.id);
        if (prev?.text?.trim() || remaining.length) disk.set(req.scopeKey, { ...prev, files: remaining });
        else disk.delete(req.scopeKey);
        return { ok: true, files: remaining };
      }
      return { ok: true };
    },
    onToast: (msg, tone) => toasts.push({ msg, tone })
  });

  const composer = editor.parentElement;
  const fileInput = makeEl('input', { type: 'file', multiple: 'true' });
  fileInput.matches = sel => String(sel || '').includes('input[type="file"]');
  composer.appendChild(fileInput);
  ctrl.start();

  // Case 1: Empty composer + rejected 25 MiB video (host mounts 0 chips)
  const bigVideo = {
    name: 'recording-25mb.mp4',
    size: 25 * 1024 * 1024,
    type: 'video/mp4',
    arrayBuffer: async () => { throw new Error('must never read rejected video'); },
    slice: () => { throw new Error('must never slice rejected video'); }
  };
  fileInput.files = [bigVideo];
  doc.fire('change', { target: fileInput, isTrusted: true });
  await new Promise(r => setTimeout(r, 110));

  assert.equal(ipcCalls.length, 0, 'rejected >20MB video must trigger 0 IPC uploads');
  assert.equal(toasts.length, 0, 'rejected >20MB video must trigger 0 fileSkipped toasts');
  assert.equal(disk.has('a'), false, 'rejected >20MB video must leave 0 disk drafts');

  // Focus / syncScope / revisit must show 0 recovery banners
  doc.fire('focusin', { target: editor });
  ctrl.syncScope({ editorEl: editor });
  await ctrl.checkRecovery();
  assert.equal(ctrl.getStatus().bannerVisible, false, 'rejected >20MB video must never trigger a recovery banner');

  // Case 2: Composer with existing text + rejected 25 MiB video drop (host mounts 0 new chips)
  type('keep existing note');
  ctrl.flushPendingDraft();
  doc.fire('drop', { target: editor, isTrusted: true, dataTransfer: { files: [bigVideo] } });
  await new Promise(r => setTimeout(r, 110));
  assert.equal(ipcCalls.length, 0, 'rejected drop in non-empty composer must trigger 0 IPC uploads');
  assert.equal(toasts.length, 0, 'rejected drop must trigger 0 error toasts');
  assert.equal(disk.get('a')?.text, 'keep existing note');
  assert.equal(disk.get('a')?.files, undefined);

  // Case 3: Partial batch (1 MiB shot.png + 25 MiB big.mp4) -> host accepts ONLY shot.png (1 chip mounted with filename)
  const validImg = {
    name: 'shot.png',
    size: 1024 * 1024,
    type: 'image/png',
    arrayBuffer: async () => new Uint8Array(1024 * 1024).buffer
  };
  doc.fire('drop', { target: editor, isTrusted: true, dataTransfer: { files: [validImg, bigVideo] } });
  const acceptedChip = makeEl('div', { 'data-testid': 'input-attachment' });
  acceptedChip.textContent = 'shot.png';
  composer.appendChild(acceptedChip);
  await new Promise(r => setTimeout(r, 60));

  assert.deepEqual(ipcCalls.map(c => [c.action, c.name]), [['attach', 'shot.png']],
    'partial batch must upload ONLY host-accepted shot.png and never big.mp4');
  assert.equal(toasts.length, 0, 'partial batch must not emit fileSkipped toast for host-rejected video');

  // Case 4: Partial batch where chip has only an <img> thumbnail and NO filename text -> still excludes >20 MiB video!
  ipcCalls.length = 0;
  const secondImg = {
    name: 'thumb.jpg',
    size: 512,
    type: 'image/jpeg',
    arrayBuffer: async () => new Uint8Array(512).buffer
  };
  doc.fire('drop', { target: editor, isTrusted: true, dataTransfer: { files: [bigVideo, secondImg] } });
  const unnamedChip = makeEl('div', { class: 'composer-attachment' });
  unnamedChip.appendChild(makeEl('img', { alt: 'preview' }));
  composer.appendChild(unnamedChip);
  await new Promise(r => setTimeout(r, 60));
  assert.deepEqual(ipcCalls.map(c => [c.action, c.name]), [['attach', 'thumb.jpg']],
    'unlabeled image chip in partial batch must match valid image and exclude >20 MiB video');
});

test('Track 3 Bug B post-upload rollback, same-conversation image-only Enter send & reattachFiles chip verification', async t => {
  const actions = [];
  const toasts = [];
  const disk = new Map();
  let releaseUpload = null;
  let observerCallbacks = [];

  // Mini MutationObserver so we can exercise activeDraftObserver on composer container
  class MockMutationObserver {
    constructor(cb) { this.cb = cb; this.target = null; }
    observe(target) { this.target = target; observerCallbacks.push(this); }
    disconnect() { observerCallbacks = observerCallbacks.filter(x => x !== this); }
  }
  const triggerObservers = (target) => {
    for (const obs of [...observerCallbacks]) {
      if (obs.target === target) obs.cb([]);
    }
  };

  const { doc, win, makeEl, editor, ctrl } = draftFixture(t, {
    storage: undefined,
    policy: { includeAttachments: true, maxMiB: 256 },
    fileAcceptWaitMs: 60,
    fileAcceptSettleMs: 10,
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => {
      disk.set(k, { text, updatedAt, ...(disk.get(k)?.files ? { files: disk.get(k).files } : {}) });
      return { ok: true };
    },
    deleteDraftRemote: async k => { actions.push(['delete', k]); disk.delete(k); return { ok: true }; },
    fileAction: async req => {
      actions.push([req.action, req.name || req.id || '']);
      if (req.action === 'attach') {
        if (releaseUpload === 'defer') {
          await new Promise(resolve => { releaseUpload = resolve; });
        }
        const id = (req.name === 'transient.png' ? '1' : '2').repeat(32);
        const files = [{ id, name: req.name, size: req.size, type: 'image/png' }];
        disk.set(req.scopeKey, { text: req.text || '', updatedAt: req.updatedAt, files });
        return { ok: true, files };
      }
      if (req.action === 'forgetAttachments') {
        const prev = disk.get(req.scopeKey);
        const remaining = (prev?.files || []).filter(f => f.id !== req.id);
        if (prev?.text?.trim() || remaining.length) disk.set(req.scopeKey, { ...prev, files: remaining });
        else disk.delete(req.scopeKey);
        return { ok: true, files: remaining };
      }
      if (req.action === 'readAttachment') {
        return { ok: true, id: req.id, name: 'photo.png', size: 4, offset: 0, data: new Uint8Array([1, 2, 3, 4]) };
      }
      return { ok: true };
    },
    onToast: (msg, tone) => toasts.push({ msg, tone })
  });
  win.MutationObserver = MockMutationObserver;
  const composer = editor.parentElement;
  ctrl.start();

  // 1) Post-upload rollback when chip is removed while upload is in flight
  releaseUpload = 'defer';
  const f1 = { name: 'transient.png', size: 16, type: 'image/png', arrayBuffer: async () => new Uint8Array(16).buffer };
  doc.fire('drop', { target: editor, isTrusted: true, dataTransfer: { files: [f1] } });
  const chip1 = makeEl('div', { 'data-testid': 'input-attachment' });
  chip1.textContent = 'transient.png';
  composer.appendChild(chip1);
  triggerObservers(composer);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(typeof releaseUpload, 'function', 'upload should be in flight');

  // Remove chip while upload is still in flight
  chip1.remove();
  releaseUpload();
  releaseUpload = null;
  await new Promise(r => setTimeout(r, 30));
  assert.ok(actions.some(([a, id]) => a === 'forgetAttachments' && id === '1'.repeat(32)),
    'removing chip during in-flight upload must automatically rollback via forgetAttachments');
  assert.equal(disk.has('a'), false, 'rolled back attachment-only draft must leave no disk entry');

  // 2) Same-conversation image-only Enter send: activeDraftObserver watches composerFor(editor) and deletes on chip removal
  actions.length = 0;
  const f2 = { name: 'image-only.png', size: 16, type: 'image/png', arrayBuffer: async () => new Uint8Array(16).buffer };
  doc.fire('drop', { target: editor, isTrusted: true, dataTransfer: { files: [f2] } });
  const chip2 = makeEl('div', { 'data-testid': 'chat-composer-attachment' });
  chip2.textContent = 'image-only.png';
  composer.appendChild(chip2);
  triggerObservers(composer);
  await new Promise(r => setTimeout(r, 40));
  assert.equal(disk.get('a')?.files?.length, 1);

  // Press Enter (Lexical preventDefault) with empty editor text and only the image chip
  const enterEv = { key: 'Enter', target: editor, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  doc.fire('keydown', enterEv);
  enterEv.preventDefault();
  // Host removes the chip upon send; composer MutationObserver fires!
  chip2.remove();
  triggerObservers(composer);
  await new Promise(r => setTimeout(r, 25));
  assert.equal(disk.has('a'), false, 'same-conversation image-only Enter send must delete draft when chip disappears');
  assert.ok(actions.some(([a, k]) => a === 'delete' && k === 'a'));

  // 3) reattachFiles fails cleanly with fileFailed when host ignores synthetic change (0 chips mounted)
  actions.length = 0;
  toasts.length = 0;
  const fileInput = makeEl('input', { type: 'file', multiple: 'true' });
  fileInput.multiple = true;
  fileInput.files = [];
  fileInput.matches = sel => String(sel || '').includes('input[type="file"]');
  composer.appendChild(fileInput);
  win.DataTransfer = class {
    constructor() { this._files = []; this.items = { add: f => this._files.push(f) }; }
    get files() { return this._files; }
  };
  win.Blob = class { constructor(parts) { this.parts = parts; } };
  win.File = class { constructor(parts, name, opts) { this.parts = parts; this.name = name; this.type = opts?.type || ''; } };
  win.Event = class { constructor(type, opts) { this.type = type; this.bubbles = Boolean(opts?.bubbles); } };

  disk.set('a', { text: '', updatedAt: Date.now() - 1000, files: [{ id: 'f'.repeat(32), name: 'photo.png', size: 4, type: 'image/png' }] });
  await ctrl.checkRecovery();
  assert.equal(ctrl.getStatus().bannerVisible, true);

  // Patch createElement('dialog') to support showModal/close/classList in mini DOM
  const origCreateEl = doc.createElement;
  doc.createElement = tag => {
    const el = origCreateEl(tag);
    el.classList = { add() {}, remove() {} };
    el.append = (...nodes) => { for (const n of nodes) if (typeof n === 'object') el.appendChild(n); };
    if (String(tag).toLowerCase() === 'dialog') {
      el.open = false;
      el.showModal = () => { el.open = true; };
      el.close = () => { el.open = false; el.dispatchEvent({ type: 'close' }); };
    }
    return el;
  };

  const restoreBtn = ctrl.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-restore"]');
  restoreBtn.click();
  const dialog = ctrl.getBannerHost().shadowRoot.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  const confirmBtn = dialog.querySelector('[data-testid="ag-cd-files-confirm"]');
  // Simulate trusted click; host does NOT mount any chip on synthetic change
  confirmBtn.dispatchEvent({ type: 'click', isTrusted: true });
  await new Promise(r => setTimeout(r, 110));
  assert.ok(toasts.some(x => x.tone === 'err'), 'reattachFiles must emit fileFailed error toast when host mounts 0 chips');
  assert.ok(!toasts.some(x => x.tone === 'info' && /核对|Check/i.test(x.msg)), 'must not emit fileCheck success toast when 0 chips mounted');
});

test('Track 3 backend: single-chunk attach concurrent with typing preserves newer text & truncated flag without stale error', t => {
  const { agDir } = isolatedDraftStore(t);
  collector.savePluginSettings({
    composerDraftPersistenceEnabled: true,
    uiPreferences: { composerDraftPolicy: { includeAttachments: true, maxMiB: 64 } }
  }, { agDir });
  const scopeKey = 'conv-single-attach-race';
  const t0 = Date.now() - 4000;

  // User types initial text at t0, then continues typing before single-chunk <=1MB attach reaches backend
  assert.equal(collector.handleComposerDraftsAction({
    action: 'save',
    scopeKey,
    text: 'initial prompt',
    updatedAt: t0
  }, { agDir }).ok, true);

  assert.equal(collector.handleComposerDraftsAction({
    action: 'save',
    scopeKey,
    text: 'newer concurrent text typed while reading image',
    updatedAt: t0 + 500,
    truncated: true
  }, { agDir }).ok, true);

  const attached = collector.handleComposerDraftFile({
    action: 'attach',
    scopeKey,
    name: 'screen.png',
    text: 'initial prompt',
    updatedAt: t0,
    truncated: false,
    data: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  }, { agDir });

  assert.equal(attached.ok, true, `single-chunk attach must not fail with stale: ${JSON.stringify(attached)}`);
  assert.equal(attached.files.length, 1);
  const after = collector.handleComposerDraftsAction({ action: 'get', scopeKey }, { agDir });
  assert.equal(after.draft.text, 'newer concurrent text typed while reading image');
  assert.equal(after.draft.truncated, true);
  assert.equal(after.draft.files.length, 1);
});

test('Track 3 split-pane & projectId stability: focus-on-body guard prevents activeEditor churn and main.js keeps stable projectId + isolates split _new pane', async t => {
  // 1) Controller split-pane focus-on-body guard (clicking '+' / closing OS file dialog)
  const getCalls = [];
  const { doc, editor: paneA, pane, ctrl } = draftFixture(t, {
    storage: undefined,
    getDraftRemote: async k => { getCalls.push(k); return { ok: true, draft: null }; }
  });
  const paneB = pane('b');
  doc.activeElement = paneB;
  ctrl.start();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(ctrl.getStatus().activeScopeKey, 'b');
  const callsBefore = getCalls.length;

  // OS file dialog drops focus back to document.body -> syncScope must keep paneB and NOT churn to paneA or re-fetch recovery
  doc.activeElement = doc.body;
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(ctrl.getStatus().activeScopeKey, 'b', 'syncScope must not churn activeEditor to paneA when focus drops to doc.body');
  assert.equal(getCalls.length, callsBefore, 'syncScope must not reset recoverySettledScope and trigger duplicate remote fetch');

  // Explicitly focusing paneA still switches cleanly
  doc.activeElement = paneA;
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(ctrl.getStatus().activeScopeKey, 'a');

  // 2) Verify main.js wiring: sticky lastKnownComposerDraftProjectId & non-existent scan fields removed,
  //    authoritative resolveHomeProjectScope + getFirstUserMessage + split _new isolation + immediate route syncScope()
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.equal(mainSrc.includes('lastKnownComposerDraftProjectId'), false, 'sticky lastKnownComposerDraftProjectId must be removed');
  assert.equal(mainSrc.includes('state?.scan?.session?.workspaceId'), false, 'non-existent state.scan.session.workspaceId fallback must be removed');
  assert.equal(mainSrc.includes('state?.scan?.session?.projectId'), false, 'non-existent state.scan.session.projectId fallback must be removed');
  assert.equal(mainSrc.includes('state?.scan?.workspacePath'), false, 'non-existent state.scan.workspacePath fallback must be removed');
  assert.equal(mainSrc.includes('state?.scan?.projectPath'), false, 'non-existent state.scan.projectPath fallback must be removed');
  assert.match(mainSrc, /resolveHomeProjectScope/);
  assert.match(mainSrc, /getFirstUserMessage/);
  assert.match(mainSrc, /reconcileFromHostScan/);
  assert.match(mainSrc, /liveLayout\?\.focusedIsBlankPane/);
  assert.match(mainSrc, /liveLayout\?\.hasBlankSplitPane/);
  assert.match(mainSrc, /codeBlockCollapseCtrl\?\.notifyRouteChange\?\.\(\);\s*\}\s*catch\s*\{\s*\}\s*\r?\n\s*try\s*\{\s*composerDraftsCtrl\?\.syncScope\?\.\(\);/);
});

test('Track 3 built renderer Chromium E2E: Lexical Enter home->/c/<uuid> immediate delete, rejected >20MB video zero-upload, stable projectId & split _new isolation', { timeout: 60000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const bigVideoPath = path.join(bridgeProfile.homeDir, 'rejected-25mb.mp4');
  fs.writeFileSync(bigVideoPath, Buffer.from([0, 0, 0, 24]));
  fs.truncateSync(bigVideoPath, 25 * 1024 * 1024);

  const page = await openTestBrowser(t, bridgeProfile.homeDir, function setup() {
    history.replaceState(null, '', '/?project=ws-stable');
    const api = window.contextMeterAPI;
    const get = api.getSettings;
    api.getSettings = async () => ({
      ...await get(),
      composerDraftPersistenceEnabled: true,
      composerDraftPolicy: { includeAttachments: true, maxMiB: 256, autoSaveSeconds: 5 }
    });
    window.__t3Drafts = {};
    window.__t3Ops = [];
    api.composerDrafts = async p => {
      window.__t3Ops.push({ action: p.action, scopeKey: p.scopeKey, name: p.name || '' });
      if (p.action === 'get') return { ok: true, draft: window.__t3Drafts[p.scopeKey] || null };
      if (p.action === 'save') {
        window.__t3Drafts[p.scopeKey] = { text: p.text, updatedAt: p.updatedAt || Date.now() };
        return { ok: true, saved: true };
      }
      if (p.action === 'delete') {
        delete window.__t3Drafts[p.scopeKey];
        return { ok: true, deleted: true };
      }
      return { ok: true };
    };
    // Mount initial .agy-home composer
    document.body.insertAdjacentHTML('beforeend',
      '<div id="t3Home" class="agy-home"><div class="surface-composer" style="position:fixed;bottom:40px;left:40px;width:520px;">'
      + '<div id="t3HomeEd" contenteditable="true" data-lexical-editor="true" role="textbox" style="min-height:40px"></div>'
      + '<input id="t3FileInput" type="file" multiple hidden></div></div>');
    // Simulate Lexical target-phase Enter submit: calls preventDefault()!
    t3HomeEd.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) e.preventDefault();
    });
    // Simulate Antigravity host rejecting >20MB files (mounts 0 chips)
    t3FileInput.addEventListener('change', () => { /* rejected: 0 chips mounted */ });
  });
  if (!page) return;
  const { evaluate, waitFor, cdp } = page;
  await waitFor('typeof window.__AGContextMeter !== "undefined" && window.__t3Ops.some(o => o.action === "get")');

  // 1) Rejected >20MB video on empty .agy-home composer -> 0 attach/beginAttachment IPCs and 0 recovery banners
  const docNode = await cdp.send('DOM.getDocument', { depth: 0 });
  const inputNode = await cdp.send('DOM.querySelector', { nodeId: docNode.root.nodeId, selector: '#t3FileInput' });
  await cdp.send('DOM.setFileInputFiles', { nodeId: inputNode.nodeId, files: [bigVideoPath] });
  await new Promise(r => setTimeout(r, 520));
  const uploadOpsAfterReject = await evaluate('window.__t3Ops.filter(o => o.action === "attach" || o.action === "beginAttachment").length');
  assert.equal(uploadOpsAfterReject, 0, 'built renderer must make 0 upload IPC calls for host-rejected >20MB video');
  assert.equal(await evaluate('Boolean(document.getElementById("ag-composer-drafts-host"))'), false);

  // 2) Type Turn 1 text in .agy-home, wait for save under draft:new:ws-stable, then submit via Lexical Enter
  await evaluate(`
    t3HomeEd.focus();
    t3HomeEd.textContent = 'Turn 1 message on home';
    t3HomeEd.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'Turn 1 message on home' }));
    true
  `);
  await waitFor('window.__t3Drafts["draft:new:ws-stable"]?.text === "Turn 1 message on home"');

  const uuid = '99999999-8888-4777-8666-555555555555';
  await evaluate(`
    t3HomeEd.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    document.getElementById('t3Home').remove();
    history.pushState(null, '', '/c/${uuid}');
    document.body.insertAdjacentHTML('beforeend',
      '<div id="t3Conv" data-testid="conversation-view" data-cascade-id="${uuid}"><div class="surface-composer" style="position:fixed;bottom:40px;left:40px;width:520px;">'
      + '<div id="t3ConvEd" contenteditable="true" data-lexical-editor="true" role="textbox" style="min-height:40px"></div></div></div>');
    true
  `);
  // Should delete immediately on pushState route transition (well under 2500ms)
  await waitFor('!window.__t3Drafts["draft:new:ws-stable"] && window.__t3Ops.some(o => o.action === "delete" && o.scopeKey === "draft:new:ws-stable")');

  // 3) Split-pane _new isolation without sticky cross-project cache pollution
  await evaluate(`
    history.pushState(null, '', '/c/${uuid}+_new?focused=_new');
    document.body.insertAdjacentHTML('beforeend',
      '<div id="t3BlankPane" data-pane-id="pane-new">'
      + '<button data-testid="project-selector-trigger" data-project-selection="standalone">No Project</button>'
      + '<div class="surface-composer" style="position:fixed;bottom:40px;right:40px;width:480px;">'
      + '<div id="t3BlankEd" contenteditable="true" data-lexical-editor="true" role="textbox" style="min-height:40px"></div></div></div>');
    t3BlankEd.focus();
    t3BlankEd.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    t3BlankEd.textContent = 'Draft in blank split pane';
    t3BlankEd.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'Draft in blank split pane' }));
    true
  `);
  await waitFor('window.__t3Drafts["draft:new:outside-of-project"]?.text === "Draft in blank split pane"');
  assert.equal(await evaluate(`Boolean(window.__t3Drafts["${uuid}"])`), false,
    'blank split pane _new must never leak draft into the sibling conversation UUID');
  assert.equal(await evaluate('Boolean(window.__t3Drafts["draft:new:ws-stable"])'), false,
    'blank split pane with standalone selection must never inherit stale ws-stable project');
});

test('Review hardening: multi-attachment rollback targets newest id, React chip re-render never false-rollbacks, and post-Enter continued typing cancels pendingSend', async t => {
  const actions = [];
  const disk = new Map();
  let releaseSecondUpload = null;
  let observerCallbacks = [];

  class MockMutationObserver {
    constructor(cb) { this.cb = cb; this.target = null; }
    observe(target) { this.target = target; observerCallbacks.push(this); }
    disconnect() { observerCallbacks = observerCallbacks.filter(x => x !== this); }
  }
  const triggerObservers = (target) => {
    for (const obs of [...observerCallbacks]) {
      if (obs.target === target) obs.cb([]);
    }
  };

  const oldId = 'a'.repeat(32);
  const newId = 'b'.repeat(32);
  const rerenderId = 'c'.repeat(32);
  disk.set('a', {
    text: 'with existing file',
    updatedAt: Date.now() - 2000,
    files: [{ id: oldId, name: 'existing.png', size: 12, type: 'image/png' }]
  });

  const { doc, win, makeEl, editor, ctrl } = draftFixture(t, {
    storage: undefined,
    policy: { includeAttachments: true, maxMiB: 256 },
    fileAcceptWaitMs: 60,
    fileAcceptSettleMs: 10,
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => {
      disk.set(k, { text, updatedAt, ...(disk.get(k)?.files ? { files: disk.get(k).files } : {}) });
      return { ok: true };
    },
    deleteDraftRemote: async k => { actions.push(['delete', k]); disk.delete(k); return { ok: true }; },
    fileAction: async req => {
      actions.push([req.action, req.name || req.id || '']);
      if (req.action === 'attach') {
        if (releaseSecondUpload === 'defer') {
          await new Promise(resolve => { releaseSecondUpload = resolve; });
        }
        const id = req.name === 'second.png' ? newId : rerenderId;
        const prev = disk.get(req.scopeKey) || { text: req.text || '', updatedAt: req.updatedAt, files: [] };
        const files = [...(prev.files || []), { id, name: req.name, size: req.size, type: 'image/png' }];
        disk.set(req.scopeKey, { text: req.text ?? prev.text, updatedAt: req.updatedAt, files });
        return { ok: true, files };
      }
      if (req.action === 'forgetAttachments') {
        const prev = disk.get(req.scopeKey);
        const remaining = (prev?.files || []).filter(f => f.id !== req.id);
        if (prev?.text?.trim() || remaining.length) disk.set(req.scopeKey, { ...prev, files: remaining });
        else disk.delete(req.scopeKey);
        return { ok: true, files: remaining };
      }
      return { ok: true };
    }
  });
  win.MutationObserver = MockMutationObserver;
  const composer = editor.parentElement;
  editor.textContent = 'with existing file';
  const existingChip = makeEl('div', { 'data-testid': 'input-attachment' });
  existingChip.textContent = 'existing.png';
  composer.appendChild(existingChip);
  ctrl.start();

  // 1) Existing file is NOT in knownScopeFiles yet (cold session). Adding second.png then removing its chip
  //    in flight must rollback newId (NOT oldId)!
  releaseSecondUpload = 'defer';
  const fSecond = { name: 'second.png', size: 24, type: 'image/png', arrayBuffer: async () => new Uint8Array(24).buffer };
  doc.fire('drop', { target: editor, isTrusted: true, dataTransfer: { files: [fSecond] } });
  const secondChip = makeEl('div', { 'data-testid': 'input-attachment' });
  secondChip.textContent = 'second.png';
  composer.appendChild(secondChip);
  triggerObservers(composer);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(typeof releaseSecondUpload, 'function');

  secondChip.remove();
  releaseSecondUpload();
  releaseSecondUpload = null;
  await new Promise(r => setTimeout(r, 35));
  assert.ok(actions.some(([a, id]) => a === 'forgetAttachments' && id === newId),
    'in-flight rollback must target newest uploaded attachment id');
  assert.ok(!actions.some(([a, id]) => a === 'forgetAttachments' && id === oldId),
    'in-flight rollback must NEVER delete pre-existing attachment id');
  assert.deepEqual(disk.get('a')?.files?.map(f => f.id), [oldId]);

  // 2) React re-renders/replaces chip DOM node while attachment stays accepted -> must NOT false-rollback!
  actions.length = 0;
  const fRerender = { name: 'rerender.png', size: 32, type: 'image/png', arrayBuffer: async () => new Uint8Array(32).buffer };
  doc.fire('drop', { target: editor, isTrusted: true, dataTransfer: { files: [fRerender] } });
  const placeholderChip = makeEl('div', { 'data-testid': 'input-attachment' });
  placeholderChip.textContent = 'rerender.png';
  composer.appendChild(placeholderChip);
  triggerObservers(composer);
  await new Promise(r => setTimeout(r, 35));
  assert.deepEqual(disk.get('a')?.files?.map(f => f.id), [oldId, rerenderId]);

  // Simulate React replacing placeholderChip with a fresh rendered chip node before 60ms/220ms timers fire
  placeholderChip.remove();
  const renderedChip = makeEl('div', { 'data-testid': 'input-attachment' });
  renderedChip.textContent = 'rerender.png';
  composer.appendChild(renderedChip);
  await new Promise(r => setTimeout(r, 260));
  assert.ok(!actions.some(([a]) => a === 'forgetAttachments'),
    'React replacing a chip DOM node while chip count matches must not trigger false rollback');
  assert.deepEqual(disk.get('a')?.files?.map(f => f.id), [oldId, rerenderId]);
  assert.equal(renderedChip.getAttribute('data-ag-draft-file-id'), rerenderId,
    'replacement chip node should be rebound to the uploaded file id');

  // 3) Pressing Enter that inserts a newline / continued typing cancels pendingSend before keyboard route switch
  const uuidTarget = '33333333-4444-4555-8666-777777777777';
  const navDisk = new Map();
  const { doc: doc2, win: win2, makeEl: makeEl2 } = createMiniDom();
  const home = makeEl2('div', { class: 'agy-home' });
  const homeComp = makeEl2('div', { class: 'surface-composer' });
  const homeEd = makeEl2('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  homeComp.appendChild(homeEd);
  home.appendChild(homeComp);
  doc2.body.appendChild(home);
  doc2.activeElement = homeEd;
  let route2 = '';
  const ctrl2 = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc2,
    window: win2,
    debounceMs: 500,
    enableScopePoll: false,
    getScopeKey: ed => ed?.closest?.('[data-cascade-id]')?.getAttribute?.('data-cascade-id') || route2,
    getProjectId: () => 'proj-kb',
    getDraftRemote: async k => ({ ok: true, draft: navDisk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { navDisk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async k => { navDisk.delete(k); return { ok: true }; }
  });
  t.after(() => ctrl2.dispose());
  ctrl2.start();

  homeEd.textContent = 'Line 1';
  doc2.fire('input', { target: homeEd });
  // Enter did not submit; instead inserted newline and user typed Line 2
  doc2.fire('keydown', { key: 'Enter', target: homeEd });
  homeEd.textContent = 'Line 1\nLine 2 still editing';
  doc2.fire('input', { target: homeEd });

  // Keyboard shortcut switches directly to an existing conversation (no pointerdown outside composer)
  home.remove();
  const convView = makeEl2('div', { 'data-testid': 'conversation-view', 'data-cascade-id': uuidTarget });
  const convComp = makeEl2('div', { class: 'surface-composer' });
  const convEd = makeEl2('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  convComp.appendChild(convEd);
  convView.appendChild(convComp);
  doc2.body.appendChild(convView);
  doc2.activeElement = convEd;
  route2 = uuidTarget;
  ctrl2.syncScope();
  await new Promise(r => setTimeout(r, 25));

  assert.equal(navDisk.get('draft:new:proj-kb')?.text, 'Line 1\nLine 2 still editing',
    'continued non-empty typing after unsubmitted Enter must cancel pendingSend and preserve draft on keyboard route switch');
});

test('L1 authoritative project scope resolution: DOM priority, TanStack Router pendingBuiltLocation/section/JSON unwrap, memory history, transition gate & selector MutationObserver', async t => {
  const { doc, win, makeEl } = createMiniDom();
  const home = makeEl('div', { class: 'agy-home' });
  const trigger = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'standalone' });
  const composer = makeEl('div', { class: 'surface-composer' });
  const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  composer.appendChild(editor);
  home.appendChild(trigger);
  home.appendChild(composer);
  doc.body.appendChild(home);

  // 1) DOM data-project-selection priority over stale URL
  win.location = { pathname: '/', search: '?project=%22proj-stale%22' };
  assert.deepEqual(
    AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor }),
    { projectId: 'outside-of-project', pending: false, source: 'dom:standalone' }
  );

  trigger.setAttribute('data-project-selection', 'magicWorkspace');
  assert.equal(AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor }).projectId, 'magic-workspace');

  trigger.setAttribute('data-project-selection', 'none');
  assert.equal(AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor }).projectId, 'none');

  trigger.setAttribute('data-project-selection', 'pseudoProject');
  trigger.textContent = 'Scratch Workspace';
  win.location = { pathname: '/', search: '' };
  const pseudoRes = AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor });
  assert.equal(pseudoRes.pending, false);
  assert.equal(pseudoRes.source, 'dom:pseudoProject');
  assert.ok(pseudoRes.projectId.startsWith('pseudo'), `expected normalized pseudo key, got ${pseudoRes.projectId}`);

  // 2) Cross-frame transition gate: DOM says "project" while URL/Router still holds outside-of-project
  trigger.setAttribute('data-project-selection', 'project');
  win.location = { pathname: '/', search: '?project=outside-of-project' };
  const pendingRes = AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor });
  assert.equal(pendingRes.pending, true, 'must defer when DOM says project while URL transiently holds outside-of-project');
  assert.equal(pendingRes.projectId, '');

  // 3) TanStack Router pendingBuiltLocation + JSON unwrapping + section alias beats stale URL
  win.__TSR_ROUTER__ = {
    state: {
      location: { pathname: '/', search: { project: '"outside-of-project"' } },
      pendingBuiltLocation: { pathname: '/', search: { section: '"proj-from-pending"' } }
    }
  };
  const routerRes = AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor });
  assert.equal(routerRes.pending, false);
  assert.equal(routerRes.projectId, 'proj-from-pending');

  // 4) Sending home->/c/<uuid>: pendingBuiltLocation at /c/<uuid> must NOT wipe home location's project
  win.__TSR_ROUTER__.state = {
    location: { pathname: '/', search: { project: '"proj-alpha"' } },
    pendingBuiltLocation: { pathname: '/c/11111111-2222-4333-8444-555555555555', search: {} }
  };
  assert.equal(
    AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor }).projectId,
    'proj-alpha'
  );

  // 5) Standard URL search fallback with section alias and OLe/PLe JSON string unwrapping
  delete win.__TSR_ROUTER__;
  win.location = { pathname: '/', search: '?section=%22proj-url-json%22' };
  assert.equal(
    AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor }).projectId,
    'proj-url-json'
  );

  // 6) Memory history mode (window.location stays '/' with empty search) + MutationObserver on data-project-selection
  const disk = new Map([
    ['draft:new:outside-of-project', { text: 'Stale standalone note', updatedAt: Date.now() - 5000 }],
    ['draft:new:proj-mem', { text: 'Memory project note', updatedAt: Date.now() - 3000 }]
  ]);
  const observers = [];
  class MockMO {
    constructor(cb) { this.cb = cb; this.target = null; }
    observe(target) { this.target = target; observers.push(this); }
    disconnect() { const i = observers.indexOf(this); if (i >= 0) observers.splice(i, 1); }
  }
  win.MutationObserver = MockMO;
  win.location = { pathname: '/', search: '' };
  win.__TSR_ROUTER__ = {
    state: {
      location: { pathname: '/', search: { project: 'outside-of-project' } }
    }
  };
  trigger.setAttribute('data-project-selection', 'project'); // cross-frame mismatch at startup!
  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    debounceMs: 40,
    enableScopePoll: false,
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async k => { disk.delete(k); return { ok: true }; }
  });
  t.after(() => ctrl.dispose());
  ctrl.start();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().scopePending, true, 'controller must hold transition gate while mismatched');
  assert.equal(ctrl.getStatus().bannerVisible, false, 'must NOT pop up outside-of-project draft while data-project-selection="project"');

  // Memory router settles to proj-mem -> aligns immediately and recovers ONLY proj-mem
  win.__TSR_ROUTER__.state.location = { pathname: '/', search: { project: '"proj-mem"' } };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(ctrl.getStatus().scopePending, false);
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-mem');
  assert.equal(ctrl.getStatus().bannerVisible, true);
  assert.ok(ctrl.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-preview-box"]').textContent.includes('Memory project note'));

  // Memory router switches to /c/<uuid> without touching window.location
  const memUuid = '44444444-5555-4666-8777-888888888888';
  win.__TSR_ROUTER__.state.location = { pathname: `/c/${memUuid}`, search: {} };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().activeScopeKey, memUuid, 'memory history mode must resolve /c/<uuid> from __TSR_ROUTER__');

  // Return home in proj-mem, then mutate trigger data-project-selection="standalone" -> MutationObserver triggers immediate syncScope()
  win.__TSR_ROUTER__.state.location = { pathname: '/', search: { project: 'proj-mem' } };
  ctrl.syncScope();
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-mem');
  trigger.setAttribute('data-project-selection', 'standalone');
  for (const obs of [...observers]) {
    obs.cb([{ type: 'attributes', target: trigger, attributeName: 'data-project-selection' }]);
  }
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:outside-of-project', 'project-selector-trigger MutationObserver must immediately resync scope');
});

test('L2 + L3 full 5-step real-device repro, Alt+Enter, whitelisted send buttons, outside pointerdown, async Lexical clear, rollback preservation & >6s first-turn reconcile', async t => {
  const uuidB = 'aaaa0001-1111-4222-8333-444444444444';
  const uuidC = 'bbbb0002-1111-4222-8333-444444444444';
  const uuidLate = 'cccc0003-1111-4222-8333-444444444444';
  const uuidHistory = 'dddd0004-1111-4222-8333-444444444444';
  const uuidRollback = 'eeee0005-1111-4222-8333-444444444444';

  const { doc, win, makeEl } = createMiniDom();
  const storage = createMemoryStorage();
  const disk = new Map();
  let fakeNow = 1798000000000;
  let hostScanFirstMsg = null;

  const makeHome = (selection, btnAttrs = { 'data-testid': 'send-button' }) => {
    const home = makeEl('div', { class: 'agy-home' });
    const trigger = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': selection });
    const composer = makeEl('div', { class: 'surface-composer' });
    const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
    const btn = makeEl('button', btnAttrs);
    composer.appendChild(editor);
    composer.appendChild(btn);
    home.appendChild(trigger);
    home.appendChild(composer);
    doc.body.appendChild(home);
    doc.activeElement = editor;
    return { home, trigger, composer, editor, btn };
  };

  const outsideBlank = makeEl('div', { class: 'chat-stage-blank' });
  doc.body.appendChild(outsideBlank);

  win.location = { pathname: '/', search: '?project=proj-A' };
  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 40,
    enableScopePoll: false,
    now: () => fakeNow,
    getFirstUserMessage: (uuid) => (hostScanFirstMsg && hostScanFirstMsg.uuid === uuid ? hostScanFirstMsg : null),
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async k => { disk.delete(k); return { ok: true }; }
  });
  t.after(() => ctrl.dispose());

  // === Full 5-step reproduction ===
  // Step 1-2: New Chat B associated with Project A
  const homeB = makeHome('project', { 'data-testid': 'chat-composer-stop-and-send', 'aria-label': 'Stop and send' });
  ctrl.start();
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-A');

  // Step 3: Switch B to No Project (standalone) -> 0 stale banners
  homeB.trigger.setAttribute('data-project-selection', 'standalone');
  win.location = { pathname: '/', search: '?project=outside-of-project' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:outside-of-project');
  assert.equal(ctrl.getStatus().bannerVisible, false);

  // Step 4: Type and send in B via chat-composer-stop-and-send (whitelisted ahead of SEND_BTN_EXCLUDE_RE)
  //         + outside pointerdown right after submit
  //         + sync pushState('/c/<uuidB>') BEFORE Lexical uz() async clearInput() empties DOM!
  homeB.editor.textContent = 'Prompt typed and sent in projectless B';
  doc.fire('input', { target: homeB.editor });
  // Keep debounce pending (unsaved yet) and click stop-and-send
  homeB.btn.click();
  // Casual outside pointerdown & click on blank stage must NOT kill draft:new:* pendingSend!
  doc.fire('pointerdown', { target: outsideBlank });
  outsideBlank.click();

  // Host synchronously pushes /c/<uuidB>, reusing or keeping editor STILL NON-EMPTY before uz() commits!
  win.location = { pathname: `/c/${uuidB}`, search: '' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 60)); // past debounceMs=40!

  // Crucial L2 assertion: MUST NOT reverse-flush the just-sent prompt back into draft:new:outside-of-project!
  assert.equal(disk.has('draft:new:outside-of-project'), false, 'sync pushState before Lexical clear must NEVER reverse-flush prompt back to draft:new:outside-of-project');
  assert.equal(ctrl.getStatus().inFlightNewChatSendActive, true);

  // Lexical uz() asynchronously commits empty DOM -> immediately confirms and deletes
  homeB.editor.textContent = '';
  doc.fire('input', { target: homeB.editor });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().inFlightNewChatSendActive, false);
  assert.equal(disk.has('draft:new:outside-of-project'), false);
  homeB.home.remove();

  // Step 5: Click "New Conversation in Project A" (C):
  //         WZ fires early focusin while DOM has data-project-selection="project",
  //         but ova() pushState is delayed so URL still transiently says ?project=outside-of-project!
  //         Even if a stale remote copy briefly existed on outside-of-project, C must show 0 recovery banners.
  disk.set('draft:new:outside-of-project', { text: 'Prompt typed and sent in projectless B', updatedAt: fakeNow });
  win.location = { pathname: '/', search: '?project=outside-of-project' };
  const homeC = makeHome('project', { 'data-testid': 'send-button' });
  doc.fire('focusin', { target: homeC.editor });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().scopePending, true, 'WZ early focusin with DOM=project & URL=outside-of-project must enter transition gate');
  assert.equal(ctrl.getStatus().bannerVisible, false, 'Bug 2 guard: New Chat C in Project A must NEVER pop up B prompt during cross-frame mismatch');

  // ova() microtask updates URL to ?project="proj-A"
  win.location = { pathname: '/', search: '?project=%22proj-A%22' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().scopePending, false);
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-A');
  assert.equal(ctrl.getStatus().bannerVisible, false);

  // Also verify L3 in-memory submitted fingerprint blocks stale B copy if visiting standalone again (and is never persisted)
  homeC.trigger.setAttribute('data-project-selection', 'standalone');
  win.location = { pathname: '/', search: '?project=outside-of-project' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(ctrl.getStatus().bannerVisible, false, 'recently submitted fingerprint must block stale resurrected prompt');
  assert.equal(disk.has('draft:new:outside-of-project'), false, 'blocked stale draft must be auto-deleted remotely');
  assert.equal(JSON.stringify(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}').includes('Prompt typed and sent in projectless B'), false);
  homeC.home.remove();

  // === Alt+Enter & .agy-send-button (plus pure Stop button exclusion) ===
  win.location = { pathname: '/', search: '?project=proj-alt' };
  const homeAlt = makeHome('project', { class: 'agy-send-button', 'aria-label': 'Stop' });
  ctrl.syncScope();
  homeAlt.editor.textContent = 'Sent via Alt+Enter';
  doc.fire('input', { target: homeAlt.editor });
  ctrl.flushPendingDraft();
  assert.equal(disk.get('draft:new:proj-alt')?.text, 'Sent via Alt+Enter');

  // Clicking stop-only .agy-send-button must NOT mark pendingSend
  homeAlt.btn.click();
  // Now press Alt+Enter -> MUST trigger send and clean up on /c/<uuidC>
  doc.fire('keydown', { key: 'Enter', altKey: true, shiftKey: false, target: homeAlt.editor });
  homeAlt.home.remove();
  win.location = { pathname: `/c/${uuidC}`, search: '' };
  const convC = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': uuidC });
  const convCompC = makeEl('div', { class: 'surface-composer' });
  const convEdC = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  convCompC.appendChild(convEdC);
  convC.appendChild(convCompC);
  doc.body.appendChild(convC);
  doc.activeElement = convEdC;
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(disk.has('draft:new:proj-alt'), false, 'Alt+Enter must confirm new-chat send and delete draft:new:proj-alt');
  convC.remove();

  // === Host rollback preservation ===
  win.location = { pathname: '/', search: '?project=proj-rollback' };
  const homeRb = makeHome('project', { 'data-testid': 'chat-composer-send' });
  ctrl.syncScope();
  homeRb.editor.textContent = 'Important prompt that fails and rolls back';
  doc.fire('input', { target: homeRb.editor });
  ctrl.flushPendingDraft();
  homeRb.btn.click();
  // Optimistic transition to /c/<uuidRollback> while editor STILL holds text (uz() not cleared)
  win.location = { pathname: `/c/${uuidRollback}`, search: '' };
  ctrl.syncScope();
  assert.equal(ctrl.getStatus().inFlightNewChatSendActive, true);
  // Host rolls back to /?project=proj-rollback and keeps the prompt text intact
  win.location = { pathname: '/', search: '?project=proj-rollback' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 60));
  assert.equal(ctrl.getStatus().inFlightNewChatSendActive, false);
  assert.equal(disk.get('draft:new:proj-rollback')?.text, 'Important prompt that fails and rolls back',
    'host rollback to / with restored text must preserve the draft');
  homeRb.home.remove();

  // === L3 >6s post-send reconciliation fallback (when pendingSend expired >6000ms before navigation) ===
  win.location = { pathname: '/', search: '?project=proj-late' };
  const homeLate = makeHome('project', { 'data-testid': 'send-button' });
  ctrl.syncScope();
  const longPrompt = 'This is a long prompt sent with delayed route creation beyond 6 seconds window so L3 reconciles it';
  homeLate.editor.textContent = longPrompt;
  doc.fire('input', { target: homeLate.editor });
  ctrl.flushPendingDraft();
  doc.fire('keydown', { key: 'Enter', target: homeLate.editor });
  // Advance clock by 7000ms (> SEND_PENDING_WINDOW_MS = 6000ms) so pendingSend expires!
  fakeNow += 7000;
  homeLate.home.remove();
  win.location = { pathname: `/c/${uuidLate}`, search: '' };
  const convLate = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': uuidLate });
  const convLateComp = makeEl('div', { class: 'surface-composer' });
  const convLateEd = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  convLateComp.appendChild(convLateEd);
  convLate.appendChild(convLateComp);
  doc.body.appendChild(convLate);
  doc.activeElement = convLateEd;
  ctrl.syncScope();
  assert.equal(disk.has('draft:new:proj-late'), true, 'expired pendingSend initially leaves draft until L3 reconciles');
  assert.ok(ctrl.getStatus().activeReconcileCount >= 1);

  // Host scan arrives with truncated first-turn preview within 15s -> L3 auto-deletes draft:new:proj-late
  fakeNow += 2000;
  hostScanFirstMsg = {
    uuid: uuidLate,
    text: 'This is a long prompt sent with delayed route creation...',
    isPreview: true
  };
  assert.equal(ctrl.reconcileFromHostScan(uuidLate), true);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(disk.has('draft:new:proj-late'), false, 'L3 host scan preview reconciliation must auto-delete draft:new:proj-late');
  convLate.remove();

  // === scheduleDraftSave cross-scope guard against flushing an active pendingSend ===
  fakeNow += 20000;
  win.location = { pathname: '/', search: '?project=proj-guard' };
  const homeGuard = makeHome('project', { 'data-testid': 'send-button' });
  ctrl.syncScope();
  homeGuard.editor.textContent = 'Prompt with active pendingSend inside debounce';
  doc.fire('input', { target: homeGuard.editor });
  assert.equal(ctrl.getStatus().hasPendingDebounce, true);
  // Trigger send while pendingDraftPayload is still buffered in debounce
  homeGuard.btn.click();
  // Another composer editor in a different project scope receives input before debounce flushes (e.g. split pane)
  const siblingPane = makeEl('div', { class: 'agy-home', 'data-project-id': 'proj-sibling' });
  const siblingComp = makeEl('div', { class: 'surface-composer' });
  const siblingEd = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  siblingComp.appendChild(siblingEd);
  siblingPane.appendChild(siblingComp);
  doc.body.appendChild(siblingPane);
  siblingEd.textContent = 'Typing in sibling pane';
  doc.fire('input', { target: siblingEd });
  await new Promise(r => setTimeout(r, 60));
  assert.equal(disk.has('draft:new:proj-guard'), false, 'cross-scope scheduleDraftSave must never flush a scope with active pendingSend');
  assert.equal(disk.get('draft:new:proj-sibling')?.text, 'Typing in sibling pane');
  siblingPane.remove();
  homeGuard.home.remove();

  // Negative L3 guard: switching to an existing history conversation with DIFFERENT first message preserves draft
  win.location = { pathname: '/', search: '?project=proj-keep' };
  const homeKeep = makeHome('project', { 'data-testid': 'send-button' });
  ctrl.syncScope();
  homeKeep.editor.textContent = 'Unsent draft meant to stay';
  doc.fire('input', { target: homeKeep.editor });
  ctrl.flushPendingDraft();
  homeKeep.home.remove();
  win.location = { pathname: `/c/${uuidHistory}`, search: '' };
  const convHist = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': uuidHistory });
  const histUserMsg = makeEl('div', { 'data-testid': 'user-message' });
  histUserMsg.textContent = 'Completely different historical prompt';
  const histComp = makeEl('div', { class: 'surface-composer' });
  const histEd = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  histComp.appendChild(histEd);
  convHist.appendChild(histUserMsg);
  convHist.appendChild(histComp);
  doc.body.appendChild(convHist);
  doc.activeElement = histEd;
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(disk.get('draft:new:proj-keep')?.text, 'Unsent draft meant to stay',
    'L3 must NEVER delete an unsent draft when navigating to a conversation whose first user message does not match');
  convHist.remove();
});

test('L4 same-home-editor project retarget migration: migrates non-empty draft to next project & removes ghost copy from previous bucket', async t => {
  const { doc, win, makeEl } = createMiniDom();
  const storage = createMemoryStorage();
  const disk = new Map();

  const home = makeEl('div', { class: 'agy-home' });
  const trigger = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
  const composer = makeEl('div', { class: 'surface-composer' });
  const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  composer.appendChild(editor);
  home.appendChild(trigger);
  home.appendChild(composer);
  doc.body.appendChild(home);
  doc.activeElement = editor;

  win.location = { pathname: '/', search: '?project=proj-A' };
  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 50,
    enableScopePoll: false,
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async k => { disk.delete(k); return { ok: true }; }
  });
  t.after(() => ctrl.dispose());
  ctrl.start();
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-A');

  // 1) Type mid-draft in proj-A, then switch same editor to No Project (standalone)
  editor.textContent = 'Draft written before realizing wrong project';
  doc.fire('input', { target: editor });
  ctrl.flushPendingDraft();
  assert.equal(disk.get('draft:new:proj-A')?.text, 'Draft written before realizing wrong project');

  trigger.setAttribute('data-project-selection', 'standalone');
  win.location = { pathname: '/', search: '?project=outside-of-project' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 25));

  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:outside-of-project');
  assert.equal(disk.get('draft:new:outside-of-project')?.text, 'Draft written before realizing wrong project',
    'mid-draft project retarget must migrate draft to new bucket');
  assert.equal(disk.has('draft:new:proj-A'), false,
    'mid-draft project retarget must delete ghost duplicate from old proj-A bucket');

  // 2) Switch same editor from standalone -> project B via cross-frame pending transition gate
  trigger.setAttribute('data-project-selection', 'project');
  // URL still outside-of-project -> pending frame must keep activeScopeKey intact
  ctrl.syncScope();
  assert.equal(ctrl.getStatus().scopePending, true);
  // URL settles to proj-B -> migrates cleanly from outside-of-project to proj-B
  win.location = { pathname: '/', search: '?project=proj-B' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-B');
  assert.equal(disk.get('draft:new:proj-B')?.text, 'Draft written before realizing wrong project');
  assert.equal(disk.has('draft:new:outside-of-project'), false, 'old outside-of-project bucket must be cleaned up after retarget to proj-B');

  // 3) Empty editor project switch must NOT delete saved draft in proj-B
  editor.textContent = '';
  // Simulate navigating away without deleting (e.g. fresh empty editor or restoring saved state)
  disk.set('draft:new:proj-B', { text: 'Saved proj-B draft', updatedAt: Date.now() });
  trigger.setAttribute('data-project-selection', 'standalone');
  win.location = { pathname: '/', search: '?project=outside-of-project' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(disk.get('draft:new:proj-B')?.text, 'Saved proj-B draft',
    'switching project with an empty editor must never delete the previous project saved draft');
});

test('L5 built renderer real Chromium E2E: full 5-step real-device repro (async Lexical clear + WZ early focusin + delayed ova pushState) + L4 retarget + memory history', { timeout: 60000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, bridgeProfile.homeDir, function setup() {
    history.replaceState(null, '', '/?project=proj-A');
    const api = window.contextMeterAPI;
    const get = api.getSettings;
    api.getSettings = async () => ({
      ...await get(),
      composerDraftPersistenceEnabled: true,
      composerDraftPolicy: { includeAttachments: false, autoSaveSeconds: 5 }
    });
    window.__l5Drafts = {};
    window.__l5Ops = [];
    api.composerDrafts = async p => {
      window.__l5Ops.push({ action: p.action, scopeKey: p.scopeKey, text: p.text || '' });
      if (p.action === 'get') return { ok: true, draft: window.__l5Drafts[p.scopeKey] || null };
      if (p.action === 'save') {
        window.__l5Drafts[p.scopeKey] = { text: p.text, updatedAt: p.updatedAt || Date.now() };
        return { ok: true, saved: true };
      }
      if (p.action === 'delete') {
        delete window.__l5Drafts[p.scopeKey];
        return { ok: true, deleted: true };
      }
      return { ok: true };
    };
    document.body.insertAdjacentHTML('beforeend',
      '<div id="l5Stage" style="position:fixed;inset:0;">'
      + '<div id="l5Home" class="agy-home">'
      + '<button id="l5ProjBtn" data-testid="project-selector-trigger" data-project-selection="project">Project A</button>'
      + '<div class="surface-composer" style="position:fixed;bottom:40px;left:40px;width:520px;">'
      + '<div id="l5Ed" contenteditable="true" data-lexical-editor="true" role="textbox" style="min-height:40px"></div>'
      + '<button id="l5SendBtn" data-testid="send-button" type="button">Send</button>'
      + '</div></div></div>');
  });
  if (!page) return;
  const { evaluate, waitFor } = page;
  await waitFor('typeof window.__AGContextMeter !== "undefined" && window.__l5Ops.some(o => o.action === "get")');

  // Step 3: Click "No Project" on home B -> MutationObserver updates scope immediately
  await evaluate(`
    l5ProjBtn.setAttribute('data-project-selection', 'standalone');
    l5ProjBtn.textContent = 'No Project';
    history.replaceState(null, '', '/?project=outside-of-project');
    true
  `);
  await waitFor('window.__l5Ops.some(o => o.action === "get" && o.scopeKey === "draft:new:outside-of-project")');
  assert.equal(await evaluate('Boolean(document.getElementById("ag-composer-drafts-host"))'), false);

  // Step 4: Type prompt in projectless B, wait save, send via Alt+Enter with async Lexical clear AFTER sync pushState('/c/<uuidB>')
  const uuidB = '12121212-3434-4565-8787-909090909090';
  await evaluate(`
    l5Ed.focus();
    l5Ed.textContent = 'Real chromium projectless prompt B';
    l5Ed.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'Real chromium projectless prompt B' }));
    true
  `);
  await waitFor('window.__l5Drafts["draft:new:outside-of-project"]?.text === "Real chromium projectless prompt B"');

  await evaluate(`
    l5Ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey: true, bubbles: true, cancelable: true }));
    // Casual outside pointerdown right after send
    l5Stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    // Sync pushState to /c/<uuidB> BEFORE Lexical clears l5Ed!
    history.pushState(null, '', '/c/${uuidB}');
    l5Home.className = '';
    l5Home.setAttribute('data-testid', 'conversation-view');
    l5Home.setAttribute('data-cascade-id', '${uuidB}');
    // Async Lexical uz() clearInput() commits 80ms later
    setTimeout(() => {
      l5Ed.textContent = '';
      l5Ed.dispatchEvent(new InputEvent('input', { bubbles: true, data: '' }));
    }, 80);
    true
  `);
  await waitFor('!window.__l5Drafts["draft:new:outside-of-project"] && window.__l5Ops.some(o => o.action === "delete" && o.scopeKey === "draft:new:outside-of-project")');

  // Step 5: Click "New Conversation in Project A" (C): WZ early focusin BEFORE ova() pushState
  await evaluate(`
    l5Home.remove();
    // Simulate URL transiently holding outside-of-project while DOM mounts project-selector-trigger="project"
    history.replaceState(null, '', '/?project=outside-of-project');
    document.body.insertAdjacentHTML('beforeend',
      '<div id="l5HomeC" class="agy-home">'
      + '<button id="l5ProjBtnC" data-testid="project-selector-trigger" data-project-selection="project">Project A</button>'
      + '<div class="surface-composer" style="position:fixed;bottom:40px;left:40px;width:520px;">'
      + '<div id="l5EdC" contenteditable="true" data-lexical-editor="true" role="textbox" style="min-height:40px"></div>'
      + '</div></div>');
    l5EdC.focus();
    l5EdC.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    true
  `);
  await new Promise(r => setTimeout(r, 40));
  assert.equal(await evaluate('Boolean(document.getElementById("ag-composer-drafts-host"))'), false,
    'C must show 0 recovery banners during cross-frame DOM=project / URL=outside-of-project mismatch');

  // ova() delayed pushState settles to ?project="proj-A"
  await evaluate(`history.pushState(null, '', '/?project=%22proj-A%22'); true`);
  await waitFor('window.__l5Ops.some(o => o.action === "get" && o.scopeKey === "draft:new:proj-A")');
  assert.equal(await evaluate('Boolean(document.getElementById("ag-composer-drafts-host"))'), false,
    'C in Project A must show 0 stale banners after ova() pushState completes');

  // L4 in real Chromium: type mid-draft in proj-A, switch same editor to standalone -> migrates & deletes proj-A
  await evaluate(`
    l5EdC.focus();
    l5EdC.textContent = 'Mid-draft retargeted in real Chromium';
    l5EdC.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'Mid-draft retargeted in real Chromium' }));
    true
  `);
  await waitFor('window.__l5Drafts["draft:new:proj-A"]?.text === "Mid-draft retargeted in real Chromium"');
  await evaluate(`
    l5ProjBtnC.setAttribute('data-project-selection', 'standalone');
    history.replaceState(null, '', '/?project=outside-of-project');
    true
  `);
  await waitFor('window.__l5Drafts["draft:new:outside-of-project"]?.text === "Mid-draft retargeted in real Chromium" && !window.__l5Drafts["draft:new:proj-A"]');

  // Memory history mode in real Chromium: window.location has no ?project= while __TSR_ROUTER__ holds live state
  await evaluate(`
    history.replaceState(null, '', '/');
    l5ProjBtnC.setAttribute('data-project-selection', 'project');
    window.__TSR_ROUTER__ = {
      state: {
        location: { pathname: '/', search: { project: '"proj-memory-e2e"' } }
      }
    };
    l5EdC.textContent = 'Memory history draft in real Chromium';
    l5EdC.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'Memory history draft in real Chromium' }));
    true
  `);
  await waitFor('window.__l5Drafts["draft:new:proj-memory-e2e"]?.text === "Memory history draft in real Chromium"');

  // Memory history split-pane _new with object search (no searchStr/href) must isolate blank pane from sibling UUID
  const memSplitUuid = '78787878-1212-4343-8565-909090909090';
  await evaluate(`
    l5HomeC.remove();
    history.replaceState(null, '', '/');
    window.__TSR_ROUTER__ = {
      state: {
        location: { pathname: '/c/${memSplitUuid}+_new', search: { focused: '_new', project: '"proj-mem-split"' } }
      }
    };
    document.body.insertAdjacentHTML('beforeend',
      '<div id="l5MemSplitBlank" data-pane-id="pane-mem-new">'
      + '<button data-testid="project-selector-trigger" data-project-selection="project">Mem Split Project</button>'
      + '<div class="surface-composer" style="position:fixed;bottom:40px;right:40px;width:480px;">'
      + '<div id="l5MemSplitEd" contenteditable="true" data-lexical-editor="true" role="textbox" style="min-height:40px"></div>'
      + '</div></div>');
    l5MemSplitEd.focus();
    l5MemSplitEd.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    l5MemSplitEd.textContent = 'Memory split blank pane draft';
    l5MemSplitEd.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'Memory split blank pane draft' }));
    true
  `);
  await waitFor('window.__l5Drafts["draft:new:proj-mem-split"]?.text === "Memory split blank pane draft"');
  assert.equal(await evaluate(`Boolean(window.__l5Drafts["${memSplitUuid}"])`), false,
    'memory history object search { focused: "_new" } must not leak blank split pane draft into sibling UUID');
});

test('Blind review regression: real state.scan fields in main.js, short-history non-truncation guard, memory search serialization, scopePending deadlock escape, IME compositionend guard, hidden outgoing editor, sidebar nav buttons & L4 attachment migration', async t => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');

  // 1) Real state.scan payload shape (from lib/meter-collector.js) works in main.js getFirstUserMessage
  const fnMatch = mainSrc.match(/getFirstUserMessage:\s*\(scopeKey\)\s*=>\s*\{[\s\S]*?\n      \},/);
  assert.ok(fnMatch, 'main.js must define getFirstUserMessage');
  const buildGetFirstUserMessage = new Function('state', 'return (' + fnMatch[0].replace(/^getFirstUserMessage:\s*/, '').replace(/,\s*$/, '') + ')');
  const uuidScan = '99990001-1111-4222-8333-444444444444';
  const longPrompt160 = 'A'.repeat(40) + ' ' + 'B'.repeat(40) + ' ' + 'C'.repeat(40) + ' ' + 'D'.repeat(40);
  const realScanState = {
    route: uuidScan,
    scan: {
      conversation: uuidScan,
      session: {
        firstUserMessage: longPrompt160.slice(0, 120),
        title: longPrompt160.slice(0, 56),
        userMessages: 1,
        stepCompositionItems: {
          user: [{ preview: longPrompt160.slice(0, 139) + '…', fullSnippet: longPrompt160 }]
        }
      }
    }
  };
  const extracted = buildGetFirstUserMessage(realScanState)(uuidScan);
  assert.ok(extracted && Array.isArray(extracted.candidates) && extracted.candidates.length >= 2,
    'main.js getFirstUserMessage must extract real scan.session.stepCompositionItems.user[0] and scan.session.firstUserMessage');
  assert.equal(extracted.candidates[0].text, longPrompt160);
  assert.equal(
    AGComposerDrafts.matchesFirstUserMessage(longPrompt160, realScanState.scan.session.firstUserMessage, { isPreview: true, maxLen: 120 }),
    true,
    '120-char un-ellipsized firstUserMessage at truncation cap must match longer draft'
  );
  // Short complete history message (16 chars < 120 cap, no ellipsis) must NOT false-match a longer unsent draft!
  assert.equal(
    AGComposerDrafts.matchesFirstUserMessage('Fix login button and add unit tests for auth', 'Fix login button', { isPreview: true, maxLen: 120 }),
    false,
    'short complete history message must NEVER false-delete a longer unsent draft'
  );
  assert.equal(
    AGComposerDrafts.matchesFirstUserMessage('Fix login button and add unit tests for auth', 'Fix login button', true),
    false,
    'short un-ellipsized preview must NEVER false-delete a longer unsent draft'
  );
  assert.equal(
    AGComposerDrafts.matchesFirstUserMessage('Fix login button', 'Fix login button', { isPreview: true, maxLen: 120 }),
    true,
    'exact short history message must still match'
  );

  // 2) getLiveRouterSearchString serializes object search & ignores stale fallback when router search is empty object
  assert.equal(
    AGComposerDrafts.getLiveRouterSearchString({ pathname: '/c/abc+_new', search: { focused: '_new', project: '"p1"' } }, '?stale=1'),
    '?focused=_new&project=%22p1%22'
  );
  assert.equal(
    AGComposerDrafts.getLiveRouterSearchString({ pathname: '/c/abc', search: {} }, '?focused=_new'),
    '',
    'empty routerLoc.search object must NOT inherit stale window.location.search'
  );

  // 3) scopePending anti-deadlock fallback + onCompositionEnd guard + hidden outgoing editor + sidebar nav button
  const { doc, win, makeEl } = createMiniDom();
  const storage = createMemoryStorage();
  const disk = new Map();
  let fakeNow = 1799000000000;

  const home = makeEl('div', { class: 'agy-home' });
  const trigger = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
  trigger.textContent = 'Project Alpha';
  const composer = makeEl('div', { class: 'surface-composer' });
  const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  composer.appendChild(editor);
  home.appendChild(trigger);
  home.appendChild(composer);
  doc.body.appendChild(home);
  doc.activeElement = editor;

  // Start on standalone, save nothing, then switch to project with NO URL/Router projectId (unsettled frame)
  win.location = { pathname: '/', search: '?project=outside-of-project' };
  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 30,
    enableScopePoll: false,
    now: () => fakeNow,
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async k => { disk.delete(k); return { ok: true }; }
  });
  t.after(() => ctrl.dispose());
  ctrl.start();
  assert.equal(ctrl.getStatus().scopePending, true);

  // During pending window (< 1600ms), Chinese IME compositionend MUST NOT pollute activeScopeKey / outside-of-project
  editor.textContent = '中文过渡帧输入';
  doc.fire('compositionstart', { target: editor });
  doc.fire('compositionend', { target: editor });
  await new Promise(r => setTimeout(r, 50));
  assert.equal(disk.size, 0, 'IME compositionend during scopePending must NOT save into stale or wrong scope');

  // After 1650ms with no URL/Router project ID (e.g. Electron production without window.__TSR_ROUTER__ & bare '/'),
  // controller unlocks into isolated project-label bucket instead of deadlocking forever (and never uses outside-of-project!)
  win.location = { pathname: '/', search: '' };
  fakeNow += 1700;
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 50));
  const fallbackScope = ctrl.getStatus().activeScopeKey;
  assert.equal(ctrl.getStatus().scopePending, false, 'must escape permanent scopePending deadlock after timeout');
  assert.ok(fallbackScope.startsWith('draft:new:project:'), `expected isolated project-label scope, got ${fallbackScope}`);
  assert.notEqual(fallbackScope, 'draft:new:outside-of-project');
  assert.equal(disk.get(fallbackScope)?.text, '中文过渡帧输入', 'buffered text must save once fallback scope settles');

  // When real URL project ID finally arrives, L4 migrates the draft seamlessly from fallbackScope to real proj-alpha!
  win.location = { pathname: '/', search: '?project=proj-alpha' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-alpha');
  assert.equal(disk.get('draft:new:proj-alpha')?.text, '中文过渡帧输入');
  assert.equal(disk.has(fallbackScope), false, 'fallback label bucket must be cleaned up once real projectId arrives');

  // Real Antigravity sidebar button inside [data-sidebar-section-drop-id] cancels unsubmitted Enter pendingSend
  const sidebarSection = makeEl('div', { 'data-sidebar-section-drop-id': 'proj-alpha' });
  const sidebarConvBtn = makeEl('button', { type: 'button' });
  sidebarConvBtn.textContent = 'Old Conversation Row';
  sidebarSection.appendChild(sidebarConvBtn);
  doc.body.appendChild(sidebarSection);
  editor.textContent = 'Unsent draft whose Enter was blocked by host';
  doc.fire('input', { target: editor });
  // Press Enter (host blocks it, no route change), then click real sidebar conversation <button>
  doc.fire('keydown', { key: 'Enter', target: editor });
  doc.fire('pointerdown', { target: sidebarConvBtn });
  sidebarConvBtn.click();
  // Route switches to existing conversation; because pendingSend was canceled, unsent draft MUST be preserved!
  const histUuid = '88880001-1111-4222-8333-444444444444';
  home.remove();
  win.location = { pathname: `/c/${histUuid}`, search: '' };
  const convHist = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': histUuid });
  const convHistComp = makeEl('div', { class: 'surface-composer' });
  const convHistEd = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  convHistComp.appendChild(convHistEd);
  convHist.appendChild(convHistComp);
  doc.body.appendChild(convHist);
  doc.activeElement = convHistEd;
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(disk.get('draft:new:proj-alpha')?.text, 'Unsent draft whose Enter was blocked by host',
    'clicking real Antigravity sidebar button inside [data-sidebar-section-drop-id] must cancel pendingSend and preserve unsent draft');
  convHist.remove();
  sidebarSection.remove();

  // Hidden/kept-alive outgoing home editor + distinct empty new conversation editor confirms inFlightNewChatSend immediately
  const homeKeepAlive = makeEl('div', { class: 'agy-home' });
  const kaTrig = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'standalone' });
  const kaComp = makeEl('div', { class: 'surface-composer' });
  const kaEd = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  kaComp.appendChild(kaEd);
  homeKeepAlive.appendChild(kaTrig);
  homeKeepAlive.appendChild(kaComp);
  doc.body.appendChild(homeKeepAlive);
  doc.activeElement = kaEd;
  win.location = { pathname: '/', search: '?project=outside-of-project' };
  ctrl.syncScope();
  kaEd.textContent = 'Sent with keep-alive hidden home editor';
  doc.fire('input', { target: kaEd });
  ctrl.flushPendingDraft();
  doc.fire('keydown', { key: 'Enter', target: kaEd });
  // Host hides homeKeepAlive (still connected & still has text!) and mounts distinct empty /c/<uuid> editor
  homeKeepAlive.hidden = true;
  const newUuid = '77770001-1111-4222-8333-444444444444';
  win.location = { pathname: `/c/${newUuid}`, search: '' };
  const convNew = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': newUuid });
  const convNewComp = makeEl('div', { class: 'surface-composer' });
  const convNewEd = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  convNewComp.appendChild(convNewEd);
  convNew.appendChild(convNewComp);
  doc.body.appendChild(convNew);
  doc.activeElement = convNewEd;
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(disk.has('draft:new:outside-of-project'), false,
    'hidden keep-alive outgoing editor + empty new conversation editor must immediately confirm send and delete prevScope');
  assert.equal(ctrl.getStatus().inFlightNewChatSendActive, false);
  convNew.remove();
  homeKeepAlive.remove();

  // 4) L4 same-home-editor project retarget WITH attachments preserves & migrates files to nextScope and deletes prevScope
  const attHomeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cd-l4-att-'));
  t.after(() => fs.rmSync(attHomeDir, { recursive: true, force: true }));
  const storeOpts = { agDir: attHomeDir };
  collector.savePluginSettings({
    composerDraftPersistenceEnabled: true,
    uiPreferences: { composerDraftPolicy: { includeAttachments: true, autoSaveSeconds: 15, maxAgeDays: 7, maxEntries: 40, maxMiB: 256 } }
  }, storeOpts);
  const { doc: aDoc, win: aWin, makeEl: aMake } = createMiniDom();
  const aHome = aMake('div', { class: 'agy-home' });
  const aTrig = aMake('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
  const aComp = aMake('div', { class: 'surface-composer' });
  const aEd = aMake('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  const aChip = aMake('div', { 'data-testid': 'input-attachment', title: 'diagram.png' });
  aChip.textContent = 'diagram.png';
  aComp.appendChild(aChip);
  aComp.appendChild(aEd);
  aHome.appendChild(aTrig);
  aHome.appendChild(aComp);
  aDoc.body.appendChild(aHome);
  aDoc.activeElement = aEd;
  aWin.location = { pathname: '/', search: '?project=proj-src' };

  const samplePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const seedRes = collector.handleComposerDraftFile({
    action: 'attach',
    scopeKey: 'draft:new:proj-src',
    name: 'diagram.png',
    size: samplePng.byteLength,
    updatedAt: Date.now(),
    text: 'Check attached diagram',
    data: samplePng
  }, storeOpts);
  assert.equal(seedRes.ok, true);

  const aCtrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    policy: { includeAttachments: true },
    document: aDoc,
    window: aWin,
    debounceMs: 30,
    enableScopePoll: false,
    getDraftRemote: async k => collector.handleComposerDraftsAction({ action: 'get', scopeKey: k }, storeOpts),
    saveDraftRemote: async (k, text, updatedAt, truncated, keepAttachments) =>
      collector.handleComposerDraftsAction({ action: 'save', scopeKey: k, text, updatedAt, truncated, keepAttachments }, storeOpts),
    deleteDraftRemote: async k => collector.handleComposerDraftsAction({ action: 'delete', scopeKey: k }, storeOpts),
    fileAction: async payload => collector.handleComposerDraftFile(payload, storeOpts)
  });
  t.after(() => aCtrl.dispose());
  aEd.textContent = 'Check attached diagram';
  aCtrl.start();
  assert.equal(aCtrl.getStatus().activeScopeKey, 'draft:new:proj-src');

  // Switch same editor to No Project -> must migrate BOTH text and diagram.png bytes to outside-of-project and clean proj-src
  aTrig.setAttribute('data-project-selection', 'standalone');
  aWin.location = { pathname: '/', search: '?project=outside-of-project' };
  aCtrl.syncScope();
  await new Promise(r => setTimeout(r, 120));

  const srcAfter = collector.handleComposerDraftsAction({ action: 'get', scopeKey: 'draft:new:proj-src' }, storeOpts);
  const dstAfter = collector.handleComposerDraftsAction({ action: 'get', scopeKey: 'draft:new:outside-of-project' }, storeOpts);
  assert.equal(srcAfter.draft, null, 'old proj-src bucket must be removed after L4 attachment migration');
  assert.equal(dstAfter.draft?.text, 'Check attached diagram');
  assert.equal(dstAfter.draft?.files?.length, 1, 'diagram.png must be migrated into draft:new:outside-of-project');
  assert.equal(dstAfter.draft?.files?.[0]?.name, 'diagram.png');
  const readMigrated = collector.handleComposerDraftFile({
    action: 'readAttachment',
    scopeKey: 'draft:new:outside-of-project',
    id: dstAfter.draft.files[0].id,
    offset: 0
  }, storeOpts);
  assert.equal(readMigrated.ok, true);
  assert.deepEqual(Array.from(readMigrated.data), Array.from(samplePng), 'migrated attachment bytes must match byte-for-byte');

  // Attachment-only (empty text) L4 retarget back to proj-dst must also migrate the file cleanly
  aEd.textContent = '';
  aTrig.setAttribute('data-project-selection', 'project');
  aWin.location = { pathname: '/', search: '?project=proj-dst' };
  aCtrl.syncScope();
  await new Promise(r => setTimeout(r, 120));
  const midAfter = collector.handleComposerDraftsAction({ action: 'get', scopeKey: 'draft:new:outside-of-project' }, storeOpts);
  const finalAfter = collector.handleComposerDraftsAction({ action: 'get', scopeKey: 'draft:new:proj-dst' }, storeOpts);
  assert.equal(midAfter.draft, null, 'attachment-only L4 retarget must remove old bucket');
  assert.equal(finalAfter.draft?.files?.length, 1, 'attachment-only L4 retarget must preserve diagram.png in proj-dst');
  assert.equal(finalAfter.draft?.files?.[0]?.name, 'diagram.png');
});

test('Round 2 Bug 1: top-level __TSR_ROUTER__.pendingBuiltLocation priority (Antigravity 2.43.0), missing state resilience, and /c/<uuid> fallback preservation', () => {
  const { doc, win, makeEl } = createMiniDom();
  const home = makeEl('div', { class: 'agy-home' });
  const trigger = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
  const composer = makeEl('div', { class: 'surface-composer' });
  const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  composer.appendChild(editor);
  home.appendChild(trigger);
  home.appendChild(composer);
  doc.body.appendChild(home);
  win.location = { pathname: '/', search: '?project=outside-of-project' };

  // 1) Top-level router.pendingBuiltLocation MUST beat state.pendingBuiltLocation and state.location
  win.__TSR_ROUTER__ = {
    pendingBuiltLocation: { pathname: '/', search: { project: '"proj-top-243"' } },
    state: {
      pendingBuiltLocation: { pathname: '/', search: { project: '"proj-nested-state"' } },
      location: { pathname: '/', search: { project: '"outside-of-project"' } }
    }
  };
  assert.equal(AGComposerDrafts.getLiveRouterLocation(win)?.search?.project, '"proj-top-243"',
    'getLiveRouterLocation must read router.pendingBuiltLocation before router.state.*');
  const topRes = AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor });
  assert.equal(topRes.pending, false);
  assert.equal(topRes.projectId, 'proj-top-243',
    'resolveHomeProjectScope must resolve project from top-level router.pendingBuiltLocation');

  // 2) Top-level router.pendingBuiltLocation still works even when router.state is undefined/null
  win.__TSR_ROUTER__ = {
    pendingBuiltLocation: { pathname: '/', search: { section: '"proj-no-state"' } }
  };
  assert.equal(AGComposerDrafts.getLiveRouterLocation(win)?.search?.section, '"proj-no-state"');
  assert.equal(
    AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor }).projectId,
    'proj-no-state'
  );

  // 3) Top-level router.pendingBuiltLocation pointing to /c/<uuid> updates getLiveRouterLocation immediately
  //    while readLiveRouterHomeProject skips the conversation pathname and preserves state.location home project
  const targetUuid = '24300001-1111-4222-8333-444444444444';
  win.__TSR_ROUTER__ = {
    pendingBuiltLocation: { pathname: `/c/${targetUuid}`, search: {} },
    state: {
      location: { pathname: '/', search: { project: '"proj-home-preserved"' } }
    }
  };
  assert.equal(AGComposerDrafts.getLiveRouterLocation(win)?.pathname, `/c/${targetUuid}`);
  assert.equal(
    AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor }).projectId,
    'proj-home-preserved',
    'top-level pendingBuiltLocation at /c/<uuid> must not erase home project from state.location'
  );
});

test('Round 2 Bug 2: scopePending isolates new editor from stale activeScopeKey across Backspace/Delete/Enter/submit/click/files while keeping same-editor L4 retarget', async t => {
  const uuidB = '22220001-1111-4222-8333-444444444444';
  const { doc, win, makeEl } = createMiniDom();
  const storage = createMemoryStorage();
  const disk = new Map();
  const fileUploads = [];
  const deletes = [];
  let fakeNow = 1799100000000;

  // Start in conversation /c/<uuidB> with a saved draft + an unflushed newer edit
  const convB = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': uuidB });
  const compB = makeEl('div', { class: 'surface-composer' });
  const edB = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compB.appendChild(edB);
  convB.appendChild(compB);
  doc.body.appendChild(convB);
  doc.activeElement = edB;
  win.location = { pathname: `/c/${uuidB}`, search: '' };

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    policy: { includeAttachments: true },
    document: doc,
    window: win,
    storage,
    debounceMs: 40,
    fileAcceptWaitMs: 60,
    fileAcceptSettleMs: 10,
    enableScopePoll: false,
    now: () => fakeNow,
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async k => { deletes.push(k); disk.delete(k); return { ok: true }; },
    fileAction: async payload => { fileUploads.push(payload); return { ok: true, files: [] }; }
  });
  t.after(() => ctrl.dispose());
  ctrl.start();
  assert.equal(ctrl.getStatus().activeScopeKey, uuidB);

  edB.textContent = 'Saved draft in B (unsaved latest edit)';
  doc.fire('input', { target: edB });
  // Intentionally do NOT flush yet; switch directly to a new .agy-home editor C in scopePending transition!
  convB.remove();
  win.location = { pathname: '/', search: '?project=outside-of-project' };
  const homeC = makeEl('div', { class: 'agy-home' });
  const trigC = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
  trigC.textContent = 'Project C';
  const formC = makeEl('form');
  const compC = makeEl('div', { class: 'surface-composer' });
  const edC = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  const sendBtnC = makeEl('button', { 'data-testid': 'send-button', type: 'button' });
  compC.appendChild(edC);
  compC.appendChild(sendBtnC);
  formC.appendChild(compC);
  homeC.appendChild(trigC);
  homeC.appendChild(formC);
  doc.body.appendChild(homeC);
  doc.activeElement = edC;

  ctrl.syncScope({ editorEl: edC });
  assert.equal(ctrl.getStatus().scopePending, true);
  assert.equal(ctrl.getStatus().activeScopeKey, '',
    'switching to a new editor during scopePending must clear stale activeScopeKey instead of leaking uuidB');
  assert.equal(disk.get(uuidB)?.text, 'Saved draft in B (unsaved latest edit)',
    'switching from uuidB to pending home editor C must safely flush outgoing uuidB draft');

  // 1) Backspace / Delete / empty input on C during scopePending must NEVER delete uuidB
  doc.fire('keydown', { key: 'Backspace', target: edC });
  doc.fire('keydown', { key: 'Delete', target: edC });
  edC.textContent = '';
  doc.fire('input', { target: edC });
  await new Promise(r => setTimeout(r, 30));
  assert.equal(deletes.includes(uuidB), false, 'Backspace/Delete/empty input during scopePending must NEVER delete previous uuidB');
  assert.equal(disk.get(uuidB)?.text, 'Saved draft in B (unsaved latest edit)');

  // 2) Typing + Enter / form submit / send button click on C during scopePending must NEVER mark pendingSend on uuidB
  edC.textContent = 'Draft typed while C is pending';
  doc.fire('input', { target: edC });
  doc.fire('keydown', { key: 'Enter', target: edC });
  doc.fire('submit', { target: formC });
  sendBtnC.click();

  // 3) Pasting a file into C during scopePending must NEVER upload against uuidB
  const fakeFile = {
    name: 'note.png',
    size: 4,
    arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
  };
  const chipC = makeEl('div', { 'data-testid': 'input-attachment', title: 'note.png' });
  chipC.textContent = 'note.png';
  doc.fire('paste', { isTrusted: true, target: edC, clipboardData: { files: [fakeFile] } });
  compC.appendChild(chipC);
  await new Promise(r => setTimeout(r, 90));
  assert.equal(fileUploads.length, 0, 'onComposerFiles during scopePending must NEVER attach files to stale activeScopeKey');
  assert.equal(deletes.includes(uuidB), false, 'Enter/submit/click during scopePending must NEVER delete uuidB');
  assert.equal(disk.get(uuidB)?.text, 'Saved draft in B (unsaved latest edit)');
  chipC.remove();

  // 4) Once URL settles to ?project=proj-C, buffered text in C saves cleanly to draft:new:proj-C
  win.location = { pathname: '/', search: '?project=proj-C' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 80));
  assert.equal(ctrl.getStatus().scopePending, false);
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-C');
  assert.equal(disk.get('draft:new:proj-C')?.text, 'Draft typed while C is pending');
  assert.equal(disk.get(uuidB)?.text, 'Saved draft in B (unsaved latest edit)');

  // 5) Same-editor pending transition (L4): switch standalone -> project while URL lags behind
  trigC.setAttribute('data-project-selection', 'standalone');
  win.location = { pathname: '/', search: '?project=outside-of-project' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:outside-of-project');
  assert.equal(disk.get('draft:new:outside-of-project')?.text, 'Draft typed while C is pending');

  // Trigger becomes project while URL is still outside-of-project -> same editor keeps activeScopeKey for L4,
  // yet Backspace/Enter/submit/click/files during scopePending MUST NOT mutate/delete outside-of-project!
  trigC.setAttribute('data-project-selection', 'project');
  ctrl.syncScope();
  assert.equal(ctrl.getStatus().scopePending, true);
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:outside-of-project',
    'same-editor pending transition must preserve activeScopeKey so L4 can migrate once settled');
  doc.fire('keydown', { key: 'Enter', target: edC });
  doc.fire('submit', { target: formC });
  sendBtnC.click();
  doc.fire('paste', { isTrusted: true, target: edC, clipboardData: { files: [fakeFile] } });
  await new Promise(r => setTimeout(r, 70));
  assert.equal(fileUploads.length, 0, 'same-editor scopePending must block file uploads');
  assert.equal(disk.get('draft:new:outside-of-project')?.text, 'Draft typed while C is pending');

  // Settle URL to proj-D -> L4 retarget succeeds seamlessly!
  win.location = { pathname: '/', search: '?project=proj-D' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(ctrl.getStatus().scopePending, false);
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-D');
  assert.equal(disk.get('draft:new:proj-D')?.text, 'Draft typed while C is pending');
  assert.equal(disk.has('draft:new:outside-of-project'), false);
  homeC.remove();
});

test('Round 2 Bug 3: applyScopePendingFallback always settles out of pending after 1600ms even when conflictWithNonProject is true and label is empty or generic', async t => {
  const { doc, win, makeEl } = createMiniDom();
  const storage = createMemoryStorage();
  const disk = new Map();
  let fakeNow = 1799200000000;

  // Case A: icon-only / empty trigger label + stale conflicting ?project=outside-of-project
  const home = makeEl('div', { class: 'agy-home' });
  const trigger = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
  trigger.textContent = '';
  const composer = makeEl('div', { class: 'surface-composer' });
  const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  composer.appendChild(editor);
  home.appendChild(trigger);
  home.appendChild(composer);
  doc.body.appendChild(home);
  doc.activeElement = editor;
  win.location = { pathname: '/', search: '?project=outside-of-project' };

  const rawResolved = AGComposerDrafts.resolveHomeProjectScope({ document: doc, window: win, editorEl: editor });
  assert.equal(rawResolved.pending, true);
  assert.equal(rawResolved.conflictWithNonProject, true);
  assert.equal(rawResolved.fallbackLabel, '');

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 30,
    enableScopePoll: false,
    now: () => fakeNow,
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async k => { disk.delete(k); return { ok: true }; }
  });
  t.after(() => ctrl.dispose());
  ctrl.start();
  assert.equal(ctrl.getStatus().scopePending, true);

  editor.textContent = 'Typed with icon-only trigger and conflicting URL';
  doc.fire('input', { target: editor });
  fakeNow += 1700;
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 80));

  assert.equal(ctrl.getStatus().scopePending, false,
    'icon-only trigger + conflictWithNonProject must escape scopePending after 1600ms');
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:project-unscoped',
    'must fall back to isolated draft:new:project-unscoped and NEVER draft:new:outside-of-project');
  assert.equal(disk.get('draft:new:project-unscoped')?.text, 'Typed with icon-only trigger and conflicting URL');
  assert.equal(disk.has('draft:new:outside-of-project'), false);

  // Subsequent real projectId migrates seamlessly from project-unscoped via L4
  win.location = { pathname: '/', search: '?project=proj-settled-real' };
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-settled-real');
  assert.equal(disk.get('draft:new:proj-settled-real')?.text, 'Typed with icon-only trigger and conflicting URL');
  assert.equal(disk.has('draft:new:project-unscoped'), false);

  // Case B: generic trigger label ("Default" / "Project", filtered by GENERIC_PROJECT_TRIGGER_LABEL_RE) + conflictWithNonProject
  home.remove();
  const home2 = makeEl('div', { class: 'agy-home' });
  const trigger2 = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
  trigger2.textContent = 'Default';
  const comp2 = makeEl('div', { class: 'surface-composer' });
  const ed2 = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  comp2.appendChild(ed2);
  home2.appendChild(trigger2);
  home2.appendChild(comp2);
  doc.body.appendChild(home2);
  doc.activeElement = ed2;
  win.location = { pathname: '/', search: '?project=outside-of-project' };

  ctrl.syncScope({ editorEl: ed2 });
  assert.equal(ctrl.getStatus().scopePending, true);
  ed2.textContent = 'Typed in project named Default';
  doc.fire('input', { target: ed2 });
  fakeNow += 1700;
  ctrl.syncScope();
  await new Promise(r => setTimeout(r, 80));

  assert.equal(ctrl.getStatus().scopePending, false,
    'generic trigger label ("Default") + conflictWithNonProject must escape scopePending after 1600ms');
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:project-unscoped');
  assert.equal(disk.get('draft:new:project-unscoped')?.text, 'Typed in project named Default');
  assert.equal(disk.has('draft:new:outside-of-project'), false);
  home2.remove();
});

test('Round 2 Bug 4: migrateRetargetedDraftWithFiles preserves concurrent typing, aborts cleanly on post-retarget submit, and isConversationNavTarget excludes sidebar utility/header/card/popover controls', async t => {
  const attHomeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cd-r2-bug4-'));
  t.after(() => fs.rmSync(attHomeDir, { recursive: true, force: true }));
  const storeOpts = { agDir: attHomeDir };
  collector.savePluginSettings({
    composerDraftPersistenceEnabled: true,
    uiPreferences: { composerDraftPolicy: { includeAttachments: true, autoSaveSeconds: 15, maxAgeDays: 7, maxEntries: 40, maxMiB: 256 } }
  }, storeOpts);

  // Build a multi-chunk (>1 MiB) PNG attachment so migration exercises beginAttachment -> appendAttachment x2 -> finishAttachment
  const chunkSize = 1024 * 1024;
  const bigPng = new Uint8Array(chunkSize + 64);
  bigPng.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  bigPng[chunkSize + 63] = 0x7f;

  const seedLarge = (scopeKey, text) => {
    const begin = collector.handleComposerDraftFile({
      action: 'beginAttachment',
      scopeKey,
      name: 'large-diagram.png',
      size: bigPng.byteLength,
      updatedAt: Date.now(),
      text
    }, storeOpts);
    assert.equal(begin.ok, true);
    const app1 = collector.handleComposerDraftFile({
      action: 'appendAttachment',
      scopeKey,
      token: begin.token,
      offset: 0,
      data: bigPng.subarray(0, chunkSize)
    }, storeOpts);
    assert.equal(app1.ok, true);
    const app2 = collector.handleComposerDraftFile({
      action: 'appendAttachment',
      scopeKey,
      token: begin.token,
      offset: chunkSize,
      data: bigPng.subarray(chunkSize)
    }, storeOpts);
    assert.equal(app2.ok, true);
    const fin = collector.handleComposerDraftFile({
      action: 'finishAttachment',
      scopeKey,
      token: begin.token
    }, storeOpts);
    assert.equal(fin.ok, true);
  };

  // === Part 4A-1: Concurrent typing during multi-chunk L4 attachment migration ===
  seedLarge('draft:new:proj-mc-src', 'Initial text before retarget');
  const { doc, win, makeEl } = createMiniDom();
  const storage = createMemoryStorage();
  let fakeNow = Date.now();
  const home = makeEl('div', { class: 'agy-home' });
  const trig = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
  const comp = makeEl('div', { class: 'surface-composer' });
  const ed = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  const chip = makeEl('div', { 'data-testid': 'input-attachment', title: 'large-diagram.png' });
  chip.textContent = 'large-diagram.png';
  comp.appendChild(chip);
  comp.appendChild(ed);
  home.appendChild(trig);
  home.appendChild(comp);
  doc.body.appendChild(home);
  doc.activeElement = ed;
  win.location = { pathname: '/', search: '?project=proj-mc-src' };

  let releaseSecondChunk;
  let secondChunkPausedResolve;
  const secondChunkPaused = new Promise(r => { secondChunkPausedResolve = r; });
  const secondChunkGate = new Promise(r => { releaseSecondChunk = r; });
  let appendCount = 0;

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    policy: { includeAttachments: true },
    document: doc,
    window: win,
    storage,
    debounceMs: 25,
    enableScopePoll: false,
    now: () => fakeNow,
    getDraftRemote: async k => collector.handleComposerDraftsAction({ action: 'get', scopeKey: k }, storeOpts),
    saveDraftRemote: async (k, text, updatedAt, truncated, keepAttachments) =>
      collector.handleComposerDraftsAction({ action: 'save', scopeKey: k, text, updatedAt, truncated, keepAttachments }, storeOpts),
    deleteDraftRemote: async k => collector.handleComposerDraftsAction({ action: 'delete', scopeKey: k }, storeOpts),
    fileAction: async payload => {
      if (payload.action === 'appendAttachment') {
        appendCount++;
        if (appendCount === 2) {
          secondChunkPausedResolve();
          await secondChunkGate;
        }
      }
      return collector.handleComposerDraftFile(payload, storeOpts);
    }
  });
  t.after(() => ctrl.dispose());
  ed.textContent = 'Initial text before retarget';
  ctrl.start();
  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-mc-src');

  // Switch proj-mc-src -> proj-mc-dst to launch async multi-chunk migration
  win.location = { pathname: '/', search: '?project=proj-mc-dst' };
  ctrl.syncScope();
  await secondChunkPaused;

  // User keeps typing in proj-mc-dst while chunk 2 is in flight -> debounce flushes newer updatedAt into cache[safeNext]
  fakeNow += 500;
  ed.textContent = 'Initial text before retarget + typed while copying chunks';
  doc.fire('input', { target: ed });
  await new Promise(r => setTimeout(r, 85));
  const cachedMidCopy = JSON.parse(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}')['draft:new:proj-mc-dst'];
  assert.equal(cachedMidCopy?.text, 'Initial text before retarget + typed while copying chunks');
  const newerCachedAt = cachedMidCopy.updatedAt;

  // Now release chunk 2 and let migration finish
  releaseSecondChunk();
  await new Promise(r => setTimeout(r, 120));

  const cacheAfterCopy = JSON.parse(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}');
  const dstDisk = collector.handleComposerDraftsAction({ action: 'get', scopeKey: 'draft:new:proj-mc-dst' }, storeOpts);
  const srcDisk = collector.handleComposerDraftsAction({ action: 'get', scopeKey: 'draft:new:proj-mc-src' }, storeOpts);
  assert.equal(cacheAfterCopy['draft:new:proj-mc-dst']?.text, 'Initial text before retarget + typed while copying chunks',
    'async multi-chunk migration must NEVER overwrite newer concurrently typed text in local cache');
  assert.ok(cacheAfterCopy['draft:new:proj-mc-dst'].updatedAt >= newerCachedAt,
    'async multi-chunk migration must NEVER regress cache[safeNext].updatedAt');
  assert.equal(dstDisk.draft?.text, 'Initial text before retarget + typed while copying chunks',
    'disk draft must preserve newer concurrently typed text alongside migrated attachment');
  assert.equal(dstDisk.draft?.files?.length, 1);
  assert.equal(srcDisk.draft, null, 'previous scope must be deleted after migration completes');

  // === Part 4A-2: User submits safeNext BEFORE async multi-chunk migration finishes -> must abort & discard cleanly ===
  seedLarge('draft:new:proj-sub-src', 'Prompt submitted mid-migration');
  let releaseSubChunk;
  let subChunkPausedResolve;
  const subChunkPaused = new Promise(r => { subChunkPausedResolve = r; });
  const subChunkGate = new Promise(r => { releaseSubChunk = r; });
  const subFileActions = [];

  const { doc: sDoc, win: sWin, makeEl: sMake } = createMiniDom();
  const sStorage = createMemoryStorage();
  const sHome = sMake('div', { class: 'agy-home' });
  const sTrig = sMake('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
  const sComp = sMake('div', { class: 'surface-composer' });
  const sEd = sMake('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  const sChip = sMake('div', { 'data-testid': 'input-attachment', title: 'large-diagram.png' });
  sChip.textContent = 'large-diagram.png';
  sComp.appendChild(sChip);
  sComp.appendChild(sEd);
  sHome.appendChild(sTrig);
  sHome.appendChild(sComp);
  sDoc.body.appendChild(sHome);
  sDoc.activeElement = sEd;
  sWin.location = { pathname: '/', search: '?project=proj-sub-src' };

  const sCtrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    policy: { includeAttachments: true },
    document: sDoc,
    window: sWin,
    storage: sStorage,
    debounceMs: 25,
    enableScopePoll: false,
    getDraftRemote: async k => collector.handleComposerDraftsAction({ action: 'get', scopeKey: k }, storeOpts),
    saveDraftRemote: async (k, text, updatedAt, truncated, keepAttachments) =>
      collector.handleComposerDraftsAction({ action: 'save', scopeKey: k, text, updatedAt, truncated, keepAttachments }, storeOpts),
    deleteDraftRemote: async k => collector.handleComposerDraftsAction({ action: 'delete', scopeKey: k }, storeOpts),
    fileAction: async payload => {
      subFileActions.push(payload.action);
      if (payload.action === 'appendAttachment' && payload.offset === 0) {
        subChunkPausedResolve();
        await subChunkGate;
      }
      return collector.handleComposerDraftFile(payload, storeOpts);
    }
  });
  t.after(() => sCtrl.dispose());
  sEd.textContent = 'Prompt submitted mid-migration';
  sCtrl.start();

  // Retarget proj-sub-src -> proj-sub-dst
  sWin.location = { pathname: '/', search: '?project=proj-sub-dst' };
  sCtrl.syncScope();
  await subChunkPaused;

  // User presses Enter and submits proj-sub-dst -> host navigates to /c/<uuid> with fresh empty editor!
  sDoc.fire('keydown', { key: 'Enter', target: sEd });
  sHome.remove();
  const subUuid = '44440001-1111-4222-8333-444444444444';
  sWin.location = { pathname: `/c/${subUuid}`, search: '' };
  const sConv = sMake('div', { 'data-testid': 'conversation-view', 'data-cascade-id': subUuid });
  const sConvComp = sMake('div', { class: 'surface-composer' });
  const sConvEd = sMake('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  sConvComp.appendChild(sConvEd);
  sConv.appendChild(sConvComp);
  sDoc.body.appendChild(sConv);
  sDoc.activeElement = sConvEd;
  sCtrl.syncScope();

  // Release migration chunk -> must abort, cancel temp upload, never write back to cache[safeNext] or disk!
  releaseSubChunk();
  await new Promise(r => setTimeout(r, 120));

  const subCache = JSON.parse(sStorage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY) || '{}');
  assert.equal(Object.prototype.hasOwnProperty.call(subCache, 'draft:new:proj-sub-dst'), false,
    'aborted post-submit migration must NEVER write stale draft back to cache[safeNext]');
  assert.equal(collector.handleComposerDraftsAction({ action: 'get', scopeKey: 'draft:new:proj-sub-dst' }, storeOpts).draft, null,
    'aborted post-submit migration must leave disk draft:new:proj-sub-dst empty');
  assert.equal(collector.handleComposerDraftsAction({ action: 'get', scopeKey: 'draft:new:proj-sub-src' }, storeOpts).draft, null,
    'aborted post-submit migration must also clean up old proj-sub-src bucket');
  assert.ok(subFileActions.includes('cancelAttachment'), 'aborted chunked upload must call cancelAttachment');
  assert.equal(subFileActions.includes('finishAttachment'), false, 'aborted chunked upload must never call finishAttachment');
  sConv.remove();

  // === Part 4B: isConversationNavTarget excludes sidebar utility/header/card/popover controls while keeping explicit nav ===
  const { doc: nDoc, win: nWin, makeEl: nMake } = createMiniDom();
  const nDisk = new Map();
  const sidebar = nMake('aside', { class: 'bg-sidebar' });
  const projHeaderBtn = nMake('button', { 'data-testid': 'project-header', type: 'button' });
  const projHeaderSpan = nMake('span');
  projHeaderSpan.textContent = 'Project Header';
  projHeaderBtn.appendChild(projHeaderSpan);
  const projCard = nMake('div', { 'data-project-card': 'true' });
  const projCardInnerBtn = nMake('button', { type: 'button' });
  const projCardNewChatBtn = nMake('button', { 'data-testid': 'new-conversation-button', type: 'button' });
  projCard.appendChild(projCardInnerBtn);
  projCard.appendChild(projCardNewChatBtn);
  const expandedBtn = nMake('button', { 'aria-expanded': 'true', type: 'button' });
  const popupMenuBtn = nMake('button', { 'aria-haspopup': 'menu', type: 'button' });
  const filterBtn = nMake('button', { 'aria-label': 'Filter conversations', type: 'button' });
  const searchBtn = nMake('button', { 'data-testid': 'sidebar-search-btn', type: 'button' });
  const explicitHrefExpanded = nMake('a', { href: '/c/99990002-1111-4222-8333-444444444444', 'aria-expanded': 'false' });
  sidebar.appendChild(projHeaderBtn);
  sidebar.appendChild(projCard);
  sidebar.appendChild(expandedBtn);
  sidebar.appendChild(popupMenuBtn);
  sidebar.appendChild(filterBtn);
  sidebar.appendChild(searchBtn);
  sidebar.appendChild(explicitHrefExpanded);
  nDoc.body.appendChild(sidebar);

  const nCtrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: nDoc,
    window: nWin,
    debounceMs: 25,
    enableScopePoll: false,
    getDraftRemote: async k => ({ ok: true, draft: nDisk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { nDisk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async k => { nDisk.delete(k); return { ok: true }; }
  });
  t.after(() => nCtrl.dispose());

  const makeNavHome = (projId) => {
    const h = nMake('div', { class: 'agy-home' });
    const tr = nMake('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
    const cp = nMake('div', { class: 'surface-composer' });
    const e = nMake('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
    cp.appendChild(e);
    h.appendChild(tr);
    h.appendChild(cp);
    nDoc.body.appendChild(h);
    nDoc.activeElement = e;
    nWin.location = { pathname: '/', search: `?project=${projId}` };
    return { h, e };
  };

  // Clicking non-nav sidebar controls right after Enter must NOT cancel draft:new:* pendingSend
  const navHome1 = makeNavHome('proj-non-nav');
  nCtrl.start();
  navHome1.e.textContent = 'Sent prompt followed by clicking sidebar utility controls';
  nDoc.fire('input', { target: navHome1.e });
  nCtrl.flushPendingDraft();
  nDoc.fire('keydown', { key: 'Enter', target: navHome1.e });
  for (const nonNavTarget of [projHeaderSpan, projHeaderBtn, projCardInnerBtn, expandedBtn, popupMenuBtn, filterBtn, searchBtn]) {
    nDoc.fire('pointerdown', { target: nonNavTarget });
    nonNavTarget.click();
  }
  const sentUuid = '55550001-1111-4222-8333-444444444444';
  navHome1.h.remove();
  nWin.location = { pathname: `/c/${sentUuid}`, search: '' };
  const nConv1 = nMake('div', { 'data-testid': 'conversation-view', 'data-cascade-id': sentUuid });
  const nConv1Comp = nMake('div', { class: 'surface-composer' });
  const nConv1Ed = nMake('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  nConv1Comp.appendChild(nConv1Ed);
  nConv1.appendChild(nConv1Comp);
  nDoc.body.appendChild(nConv1);
  nDoc.activeElement = nConv1Ed;
  nCtrl.syncScope();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(nDisk.has('draft:new:proj-non-nav'), false,
    'clicking sidebar project-header/project-card/aria-expanded/aria-haspopup/filter/search controls must NOT cancel pendingSend');
  nConv1.remove();

  // Explicit nav targets (new-conversation-button inside project-card, and a[href] even with aria-expanded) MUST cancel pendingSend
  for (const [idx, explicitTarget] of [[1, projCardNewChatBtn], [2, explicitHrefExpanded]]) {
    const pid = `proj-explicit-${idx}`;
    const nh = makeNavHome(pid);
    nCtrl.syncScope();
    nh.e.textContent = `Unsent prompt kept after explicit nav ${idx}`;
    nDoc.fire('input', { target: nh.e });
    nCtrl.flushPendingDraft();
    nDoc.fire('keydown', { key: 'Enter', target: nh.e });
    nDoc.fire('pointerdown', { target: explicitTarget });
    explicitTarget.click();
    const targetConvUuid = `5555000${idx + 1}-1111-4222-8333-444444444444`;
    nh.h.remove();
    nWin.location = { pathname: `/c/${targetConvUuid}`, search: '' };
    const cv = nMake('div', { 'data-testid': 'conversation-view', 'data-cascade-id': targetConvUuid });
    const cvc = nMake('div', { class: 'surface-composer' });
    const cve = nMake('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
    cvc.appendChild(cve);
    cv.appendChild(cvc);
    nDoc.body.appendChild(cv);
    nDoc.activeElement = cve;
    nCtrl.syncScope();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(nDisk.get(`draft:new:${pid}`)?.text, `Unsent prompt kept after explicit nav ${idx}`,
      `explicit nav target #${idx} must cancel pendingSend and preserve unsent draft`);
    cv.remove();
  }
});

test('Round 2 Bug 5: late host rollback after optimistic inFlightNewChatSend confirmation unmarks submitted fingerprint, reattaches observer, and re-saves restored prompt without DOM input', async t => {
  const { doc, win, makeEl } = createMiniDom();
  const storage = createMemoryStorage();
  const disk = new Map();
  let fakeNow = 1799300000000;

  const observedTargets = [];
  class TrackingMO {
    constructor(cb) { this.cb = cb; this.target = null; this.disconnected = false; }
    observe(target) { this.target = target; observedTargets.push(this); }
    disconnect() { this.disconnected = true; }
  }
  win.MutationObserver = TrackingMO;

  const mountHome = (projId) => {
    const h = makeEl('div', { class: 'agy-home' });
    const tr = makeEl('button', { 'data-testid': 'project-selector-trigger', 'data-project-selection': 'project' });
    const cp = makeEl('div', { class: 'surface-composer' });
    const ed = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
    const btn = makeEl('button', { 'data-testid': 'send-button', type: 'button' });
    cp.appendChild(ed);
    cp.appendChild(btn);
    h.appendChild(tr);
    h.appendChild(cp);
    doc.body.appendChild(h);
    doc.activeElement = ed;
    win.location = { pathname: '/', search: `?project=${projId}` };
    return { h, tr, cp, ed, btn };
  };

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 30,
    enableScopePoll: false,
    now: () => fakeNow,
    getDraftRemote: async k => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async k => { disk.delete(k); return { ok: true }; }
  });
  t.after(() => ctrl.dispose());

  // 1) Draft & submit from home -> Frame 1 optimistically confirms on new distinct empty /c/<uuid> editor
  const home1 = mountHome('proj-late-rb');
  ctrl.start();
  const promptText = 'Prompt that optimistically confirms then rolls back 800ms later on network error';
  home1.ed.textContent = promptText;
  doc.fire('input', { target: home1.ed });
  ctrl.flushPendingDraft();
  assert.equal(disk.get('draft:new:proj-late-rb')?.text, promptText);

  // Press Enter while home1 editor still holds text (simulate keep-alive non-empty outgoing + distinct empty new conv editor)
  doc.fire('keydown', { key: 'Enter', target: home1.ed });
  const convUuid = '66660001-1111-4222-8333-444444444444';
  win.location = { pathname: `/c/${convUuid}`, search: '' };
  const convView = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': convUuid });
  const convComp = makeEl('div', { class: 'surface-composer' });
  const convEd = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  convComp.appendChild(convEd);
  convView.appendChild(convComp);
  doc.body.appendChild(convView);
  doc.activeElement = convEd;

  // Frame 1: syncScope -> startInFlightNewChatSend -> newDistinctEditorEmpty IMMEDIATELY confirms optimistically!
  ctrl.syncScope({ editorEl: convEd });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().activeScopeKey, convUuid);
  assert.equal(ctrl.getStatus().inFlightNewChatSendActive, false,
    'optimistic confirmation on distinct empty /c/<uuid> editor clears inFlightNewChatSend on frame 1');
  assert.equal(disk.has('draft:new:proj-late-rb'), false,
    'optimistic confirmation deletes draft:new:proj-late-rb and records submitted fingerprint');
  home1.h.remove();

  // 2) 800ms later: network failure triggers host rollback() back to /?project=proj-late-rb
  //    and Lexical restoreInput() populates the home editor programmatically WITHOUT firing any DOM input event!
  fakeNow += 800;
  convView.remove();
  observedTargets.length = 0;
  const homeRb = mountHome('proj-late-rb');
  homeRb.ed.textContent = promptText; // programmatic Lexical restoreInput() -> NO input event!

  ctrl.syncScope({ editorEl: homeRb.ed });
  await new Promise(r => setTimeout(r, 85)); // allow debounceMs (min 50ms) to commit save

  assert.equal(ctrl.getStatus().activeScopeKey, 'draft:new:proj-late-rb');
  assert.ok(observedTargets.some(o => !o.disconnected && (o.target === homeRb.cp || o.target === homeRb.ed)),
    'late rollback must reattach activeDraftObserver to the restored home composer');
  assert.equal(disk.get('draft:new:proj-late-rb')?.text, promptText,
    'late rollback without any DOM input event must re-save the restored prompt so it survives a crash');

  // 3) Verify submitted fingerprint was unmarked: simulate crash/reopen with empty home editor -> recovery banner MUST appear!
  homeRb.h.remove();
  const homeAfterCrash = mountHome('proj-late-rb');
  ctrl.syncScope({ editorEl: homeAfterCrash.ed });
  await new Promise(r => setTimeout(r, 30));
  assert.equal(ctrl.getStatus().bannerVisible, true,
    'unmarking submitted fingerprint on late rollback must allow recovery banner after crash without auto-deleting the draft');
  assert.equal(disk.get('draft:new:proj-late-rb')?.text, promptText,
    'late-rolled-back draft must NOT be falsely deleted as recently submitted on next recovery check');

  // 4) Also verify delayed 1-frame Lexical restoreInput() (navigates to empty home first, populates 40ms later with no input event)
  homeAfterCrash.h.remove();
  const home2 = mountHome('proj-late-rb-async');
  const prompt2 = 'Prompt restored one frame after rollback navigation';
  ctrl.syncScope({ editorEl: home2.ed });
  home2.ed.textContent = prompt2;
  doc.fire('input', { target: home2.ed });
  ctrl.flushPendingDraft();
  doc.fire('keydown', { key: 'Enter', target: home2.ed });
  const convUuid2 = '66660002-1111-4222-8333-444444444444';
  home2.h.remove();
  win.location = { pathname: `/c/${convUuid2}`, search: '' };
  const conv2 = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': convUuid2 });
  const conv2Comp = makeEl('div', { class: 'surface-composer' });
  const conv2Ed = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  conv2Comp.appendChild(conv2Ed);
  conv2.appendChild(conv2Comp);
  doc.body.appendChild(conv2);
  doc.activeElement = conv2Ed;
  ctrl.syncScope({ editorEl: conv2Ed });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(disk.has('draft:new:proj-late-rb-async'), false);

  // Host navigates back to empty home first, then populates editor 40ms later with no input event
  fakeNow += 600;
  conv2.remove();
  const homeRb2 = mountHome('proj-late-rb-async');
  ctrl.syncScope({ editorEl: homeRb2.ed });
  fakeNow += 40;
  homeRb2.ed.textContent = prompt2;
  ctrl.syncScope({ editorEl: homeRb2.ed });
  await new Promise(r => setTimeout(r, 85));
  assert.equal(disk.get('draft:new:proj-late-rb-async')?.text, prompt2,
    'delayed programmatic restoreInput() shortly after UUID->home rollback must also be protected');
  homeRb2.h.remove();

  // 5) Cross-frame scopePending late rollback: UUID -> pending home (URL still outside-of-project) -> settles to proj-late-rb-pending
  const home3 = mountHome('proj-late-rb-pending');
  const prompt3 = 'Prompt rolled back through a scopePending transition frame';
  ctrl.syncScope({ editorEl: home3.ed });
  home3.ed.textContent = prompt3;
  doc.fire('input', { target: home3.ed });
  ctrl.flushPendingDraft();
  doc.fire('keydown', { key: 'Enter', target: home3.ed });
  const convUuid3 = '66660003-1111-4222-8333-444444444444';
  home3.h.remove();
  win.location = { pathname: `/c/${convUuid3}`, search: '' };
  const conv3 = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': convUuid3 });
  const conv3Comp = makeEl('div', { class: 'surface-composer' });
  const conv3Ed = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  conv3Comp.appendChild(conv3Ed);
  conv3.appendChild(conv3Comp);
  doc.body.appendChild(conv3);
  doc.activeElement = conv3Ed;
  ctrl.syncScope({ editorEl: conv3Ed });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(disk.has('draft:new:proj-late-rb-pending'), false);

  fakeNow += 700;
  conv3.remove();
  const homeRb3 = mountHome('outside-of-project');
  homeRb3.ed.textContent = prompt3; // programmatic restoreInput() while URL transiently conflicts
  ctrl.syncScope({ editorEl: homeRb3.ed });
  assert.equal(ctrl.getStatus().scopePending, true);
  win.location = { pathname: '/', search: '?project=proj-late-rb-pending' };
  ctrl.syncScope({ editorEl: homeRb3.ed });
  await new Promise(r => setTimeout(r, 85));
  assert.equal(ctrl.getStatus().scopePending, false);
  assert.equal(disk.get('draft:new:proj-late-rb-pending')?.text, prompt3,
    'late rollback crossing a scopePending frame must still unmark fingerprint and re-save prompt once settled');
  homeRb3.h.remove();
});
