'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const AGComposerDrafts = require('../src/renderer/composer-drafts.js');
const AGSessionExport = require('../src/renderer/session-export.js');

function createDraftMiniDom() {
  const docListeners = new Map();
  const winListeners = new Map();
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
      attachShadow() {
        const sr = makeEl('shadow-root');
        sr.parentElement = this;
        this.shadowRoot = sr;
        return sr;
      },
      focus() {},
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const a = listeners.get(type);
        if (a) {
          const i = a.indexOf(fn);
          if (i >= 0) a.splice(i, 1);
        }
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
    activeElement: body,
    hidden: false,
    createElement: (t) => makeEl(t),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const a = docListeners.get(type);
      if (a) {
        const i = a.indexOf(fn);
        if (i >= 0) a.splice(i, 1);
      }
    },
    fire(type, ev = {}) {
      for (const fn of [...(docListeners.get(type) || [])]) {
        fn({ type, preventDefault() {}, stopPropagation() {}, ...ev });
      }
    }
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    location: { pathname: '/', search: '' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const a = winListeners.get(type);
      if (a) {
        const i = a.indexOf(fn);
        if (i >= 0) a.splice(i, 1);
      }
    },
    fire(type, ev = {}) {
      for (const fn of [...(winListeners.get(type) || [])]) {
        fn({ type, ...ev });
      }
    }
  };
  return { doc, win, makeEl };
}

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k)
  };
}

function createMockExportDom() {
  const docListeners = new Map();
  let docActiveEl = null;

  function makeStyle() {
    const props = new Map();
    return new Proxy({
      cssText: '',
      setProperty(k, v) { props.set(String(k), String(v ?? '')); },
      getPropertyValue(k) { return props.get(String(k)) || ''; },
      removeProperty(k) { props.delete(String(k)); }
    }, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return props.get(String(prop)) || '';
      },
      set(target, prop, val) {
        if (prop === 'cssText') {
          target.cssText = String(val ?? '');
          return true;
        }
        props.set(String(prop), String(val ?? ''));
        return true;
      }
    });
  }

  function makeNode(tag, initialAttrs = {}, ownerShadow = null) {
    const attrs = new Map(Object.entries(initialAttrs).map(([k, v]) => [k, String(v)]));
    const listeners = new Map();
    const classes = new Set(String(initialAttrs.class || '').split(/\s+/).filter(Boolean));
    const el = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      id: attrs.get('id') || '',
      children: [],
      parentElement: null,
      isConnected: true,
      hidden: Boolean(initialAttrs.hidden),
      disabled: Boolean(initialAttrs.disabled),
      checked: Boolean(initialAttrs.checked),
      value: String(initialAttrs.value || ''),
      _text: '',
      _innerHTML: '',
      style: makeStyle(),
      shadowRoot: null,
      _ownerShadow: ownerShadow,
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, force) => {
          if (force === undefined ? !classes.has(c) : force) classes.add(c);
          else classes.delete(c);
        },
        contains: (c) => classes.has(c)
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      get textContent() { return el._text; },
      set textContent(v) { el._text = String(v ?? ''); },
      get innerHTML() { return el._innerHTML; },
      set innerHTML(v) {
        el._innerHTML = String(v ?? '');
        if (el.classList.contains('ag-se-card')) {
          el.children = [];
          const ids = [
            ['button', 'ag-se-close'],
            ['div', 'ag-se-sname'],
            ['div', 'ag-se-smeta'],
            ['button', 'ag-se-fmt-pdf'],
            ['button', 'ag-se-fmt-md'],
            ['button', 'ag-se-fmt-html'],
            ['input', 'ag-se-max-turn'],
            ['input', 'ag-se-chk-user'],
            ['input', 'ag-se-chk-asst'],
            ['input', 'ag-se-chk-think'],
            ['input', 'ag-se-chk-tools'],
            ['div', 'ag-se-layout-box'],
            ['input', 'ag-se-user-label'],
            ['input', 'ag-se-asst-label'],
            ['input', 'ag-se-font-size'],
            ['span', 'ag-se-font-size-val'],
            ['input', 'ag-se-chk-branding'],
            ['div', 'ag-se-status-wrap'],
            ['span', 'ag-se-status'],
            ['button', 'ag-se-open'],
            ['button', 'ag-se-reveal'],
            ['button', 'ag-se-copy-md'],
            ['button', 'ag-se-cancel'],
            ['button', 'ag-se-submit']
          ];
          for (const [t, id] of ids) {
            const ch = makeNode(t, { id }, el._ownerShadow);
            if (id === 'ag-se-max-turn' && el._innerHTML.includes('id="ag-se-max-turn"') && el._innerHTML.includes('disabled>')) {
              ch.disabled = true;
            }
            if (id === 'ag-se-status-wrap' || id === 'ag-se-open' || id === 'ag-se-reveal') {
              ch.hidden = true;
            }
            el.appendChild(ch);
          }
        }
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'id') el.id = String(v);
      },
      getAttribute(k) {
        if (k === 'id') return el.id || null;
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        ch.parentElement = el;
        ch.isConnected = el.isConnected;
        if (el._ownerShadow) {
          const markShadow = (node) => {
            node._ownerShadow = el._ownerShadow;
            for (const sub of node.children || []) markShadow(sub);
          };
          markShadow(ch);
        }
        el.children.push(ch);
        return ch;
      },
      remove() {
        if (el.parentElement) {
          el.parentElement.children = el.parentElement.children.filter((x) => x !== el);
          el.parentElement = null;
        }
        el.isConnected = false;
      },
      attachShadow() {
        const sr = makeNode('shadow-root');
        sr.activeElement = null;
        sr._ownerShadow = sr;
        el.shadowRoot = sr;
        return sr;
      },
      focus() {
        el._focusCalls = (el._focusCalls || 0) + 1;
        if (el._ownerShadow) {
          el._ownerShadow.activeElement = el;
          docActiveEl = el;
        } else {
          docActiveEl = el;
        }
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (sel === '[hidden]' && cur.hidden) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (listeners.has(type)) listeners.set(type, listeners.get(type).filter((x) => x !== fn));
      },
      click() {
        for (const fn of [...(listeners.get('click') || [])]) {
          fn({ target: el, preventDefault() {}, stopPropagation() {} });
        }
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            let hit = false;
            if (sel.startsWith('#')) {
              hit = ch.id === sel.slice(1);
            } else if (sel.includes('button:not([disabled])')) {
              hit = (ch.tagName === 'BUTTON' || ch.tagName === 'INPUT') && !ch.disabled;
            } else if (sel.includes('ag-se-range')) {
              hit = false;
            } else if (sel.startsWith('.')) {
              hit = ch.classList.contains(sel.slice(1));
            }
            if (hit) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      }
    };
    return el;
  }

  const head = makeNode('head');
  const body = makeNode('body');
  docActiveEl = body;
  const doc = {
    head,
    body,
    documentElement: body,
    get activeElement() { return docActiveEl; },
    set activeElement(v) { docActiveEl = v; },
    createElement: (tag) => makeNode(tag),
    getElementById(id) {
      const find = (n) => {
        if (n.id === id) return n;
        for (const ch of n.children || []) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(head) || find(body);
    },
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (docListeners.has(type)) docListeners.set(type, docListeners.get(type).filter((x) => x !== fn));
    },
    fireKeydown(evInit) {
      const ev = {
        type: 'keydown',
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        ...evInit
      };
      for (const fn of [...(docListeners.get('keydown') || [])]) fn(ev);
      return ev;
    }
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', getPropertyValue: () => '' }),
    addEventListener() {},
    removeEventListener() {}
  };

  return { doc, win, makeNode };
}

test('R4-09-1: 草稿绑定附件后继续打字与 IME 上屏完整继承 existing.files 并传递 keepAttachments', async () => {
  const { doc, win, makeEl } = createDraftMiniDom();
  const storage = createMemoryStorage();

  const composer = makeEl('div', { class: 'surface-composer' });
  const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  const chip = makeEl('div', { 'data-testid': 'input-attachment', 'data-filename': 'arch.png' });
  composer.appendChild(chip);
  composer.appendChild(editor);
  doc.body.appendChild(composer);

  const scope = '11111111-1111-4111-8111-111111111111';
  const existingFiles = [{ id: 'file-1', name: 'arch.png', size: 2048 }];
  storage.setItem(AGComposerDrafts.LOCAL_CACHE_KEY, JSON.stringify({
    [scope]: {
      text: '初稿',
      updatedAt: Date.now() - 1000,
      charCount: 2,
      files: existingFiles,
      truncated: false
    }
  }));

  const remoteSaves = [];
  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    policy: { includeAttachments: true, autoSaveSeconds: 5 },
    document: doc,
    window: win,
    storage,
    debounceMs: 50,
    enableScopePoll: false,
    getScopeKey: () => scope,
    saveDraftRemote: async (key, text, updatedAt, truncated, keepAttachments) => {
      remoteSaves.push({ key, text, updatedAt, truncated, keepAttachments });
      return { ok: true };
    },
    deleteDraftRemote: async () => ({ ok: true })
  });

  try {
    ctrl.start();
    editor.textContent = '初稿，再多敲一个字';
    doc.fire('input', { target: editor });
    ctrl.flushPendingDraft();

    assert.equal(remoteSaves.length, 1);
    assert.equal(remoteSaves[0].keepAttachments, true);
    assert.equal(remoteSaves[0].text, '初稿，再多敲一个字');

    const cachedAfterInput = JSON.parse(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY));
    assert.deepEqual(cachedAfterInput[scope].files, existingFiles);

    chip.remove();
    editor.textContent = '初稿，再多敲一个字继续组词';
    doc.fire('compositionstart', { target: editor });
    doc.fire('compositionend', { target: editor });
    ctrl.flushPendingDraft();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(remoteSaves.length, 2);
    assert.equal(remoteSaves[1].keepAttachments, true);
    const cachedAfterComp = JSON.parse(storage.getItem(AGComposerDrafts.LOCAL_CACHE_KEY));
    assert.deepEqual(cachedAfterComp[scope].files, existingFiles);
  } finally {
    ctrl.dispose();
  }
});

test('R4-09-2: 中文 IME 组合态直接切会话或重绑输入框强制复位 isComposing 且 onBeforeEdit 采样防写串会话', async () => {
  const { doc, win, makeEl } = createDraftMiniDom();
  const storage = createMemoryStorage();

  const composerA = makeEl('div', { class: 'surface-composer' });
  const editorA = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  composerA.appendChild(editorA);
  doc.body.appendChild(composerA);

  let currentScope = '22222222-2222-4222-8222-222222222222';
  const savedMap = new Map();
  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 50,
    enableScopePoll: false,
    getScopeKey: () => currentScope,
    saveDraftRemote: async (k, text) => {
      savedMap.set(k, text);
      return { ok: true };
    },
    deleteDraftRemote: async (k) => {
      savedMap.delete(k);
      return { ok: true };
    }
  });

  try {
    ctrl.start();

    editorA.textContent = 'zhongwen';
    doc.fire('compositionstart', { target: editorA });
    assert.equal(ctrl.getStatus().isComposing, true);

    currentScope = '33333333-3333-4333-8333-333333333333';
    editorA.textContent = '';
    ctrl.syncScope();
    assert.equal(ctrl.getStatus().isComposing, false);

    editorA.textContent = '新会话继续打字必须正常保存';
    doc.fire('input', { target: editorA });
    ctrl.flushPendingDraft();
    assert.equal(savedMap.get('33333333-3333-4333-8333-333333333333'), '新会话继续打字必须正常保存');

    editorA.textContent = '旧内容';
    doc.fire('beforeinput', { target: editorA, isTrusted: true });
    editorA.textContent = '切走前的异步变动内容';
    currentScope = '44444444-4444-4444-8444-444444444444';
    const composerB = makeEl('div', { class: 'surface-composer' });
    const editorB = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
    composerB.appendChild(editorB);
    doc.body.appendChild(composerB);
    ctrl.syncScope({ editorEl: editorB });

    await new Promise((r) => setTimeout(r, 30));
    ctrl.flushPendingDraft();
    assert.equal(savedMap.get('44444444-4444-4444-8444-444444444444'), undefined);
    assert.notEqual(savedMap.get('33333333-3333-4333-8333-333333333333'), '切走前的异步变动内容');
  } finally {
    ctrl.dispose();
  }
});

test('R4-09-3: resolveScopeState 支持分屏 URL focused 参数与 editorEl 所属 pane 的 data-cascade-id 优先定位', () => {
  const { doc, win, makeEl } = createDraftMiniDom();
  const storage = createMemoryStorage();

  const paneLeft = makeEl('div', { 'data-pane-id': 'left', 'data-cascade-id': 'aaaa1111-1111-4111-8111-111111111111' });
  const composerLeft = makeEl('div', { class: 'surface-composer' });
  const editorLeft = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  composerLeft.appendChild(editorLeft);
  paneLeft.appendChild(composerLeft);

  const paneRight = makeEl('div', { 'data-pane-id': 'right' });
  const composerRight = makeEl('div', { class: 'surface-composer' });
  const editorRight = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  composerRight.appendChild(editorRight);
  paneRight.appendChild(composerRight);

  doc.body.appendChild(paneLeft);
  doc.body.appendChild(paneRight);

  win.location.pathname = '/c/aaaa1111-1111-4111-8111-111111111111+bbbb2222-2222-4222-8222-222222222222';
  win.location.search = '?focused=bbbb2222-2222-4222-8222-222222222222';

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    enableScopePoll: false,
    getProjectId: () => 'proj-split'
  });

  try {
    ctrl.start();
    assert.equal(ctrl.syncScope({ editorEl: editorLeft }), 'aaaa1111-1111-4111-8111-111111111111');
    assert.equal(ctrl.syncScope({ editorEl: editorRight }), 'bbbb2222-2222-4222-8222-222222222222');

    win.location.search = '?focused=_new';
    assert.equal(ctrl.syncScope({ editorEl: editorRight }), 'draft:new:proj-split');
    assert.equal(ctrl.syncScope({ editorEl: editorLeft }), 'aaaa1111-1111-4111-8111-111111111111');
  } finally {
    ctrl.dispose();
  }
});

test('R4-10-1: session-export 弹窗模板转义、Tab/Shift+Tab 焦点陷阱、关闭归还焦点与 fetchExportMeta 代次防串改', async () => {
  assert.equal(
    AGSessionExport.escapeHtml('<img src="x" onerror=\'alert(1)\'>&'),
    '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt;&amp;'
  );

  const exportSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'session-export.js'), 'utf8');
  assert.match(exportSrc, /aria-label="\$\{escapeHtml\(copy\.closeAria\)\}"/);
  assert.match(exportSrc, /placeholder="\$\{escapeHtml\(copy\.userRolePlaceholder\)\}"/);
  assert.match(exportSrc, /placeholder="\$\{escapeHtml\(copy\.assistantRolePlaceholder\)\}"/);
  assert.match(exportSrc, /value="\$\{escapeHtml\(state\.maxTurn\)\}"/);

  const { doc, win, makeNode } = createMockExportDom();
  const triggerBtn = makeNode('button', { id: 'trigger-share-btn' });
  doc.body.appendChild(triggerBtn);
  triggerBtn.focus();

  const resolvers = new Map();
  const ctrl = AGSessionExport.createSessionExportController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    fetchExportMeta: (sid) => new Promise((resolve) => {
      resolvers.set(sid, resolve);
    })
  });

  try {
    ctrl.openExportModal({ sessionId: 'sess-slow-a' });
    const hostA = doc.getElementById('ag-session-export-modal-host');
    const srA = hostA.shadowRoot;
    const cardA = srA.querySelector('.ag-se-card');
    const focusablesA = cardA.querySelectorAll('button:not([disabled])').filter((el) => !el.hidden && !el.disabled);
    assert.ok(focusablesA.length >= 2);
    assert.equal(srA.activeElement, focusablesA[0]);

    const backEv = doc.fireKeydown({ key: 'Tab', shiftKey: true });
    assert.equal(backEv.defaultPrevented, true);
    assert.equal(srA.activeElement, focusablesA[focusablesA.length - 1]);

    const fwdEv = doc.fireKeydown({ key: 'Tab', shiftKey: false });
    assert.equal(fwdEv.defaultPrevented, true);
    assert.equal(srA.activeElement, focusablesA[0]);

    ctrl.openExportModal({ sessionId: 'sess-fast-b' });
    const hostB = doc.getElementById('ag-session-export-modal-host');
    const srB = hostB.shadowRoot;
    const sNameB = srB.querySelector('#ag-se-sname');
    const sMetaB = srB.querySelector('#ag-se-smeta');

    resolvers.get('sess-fast-b')({ ok: true, title: '会话 B 标题', totalTurns: 4 });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(sNameB.textContent, '会话 B 标题');
    assert.match(sMetaB.textContent, /4/);

    resolvers.get('sess-slow-a')({ ok: true, title: '过期的会话 A 标题', totalTurns: 99 });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(sNameB.textContent, '会话 B 标题');
    assert.equal(sMetaB.textContent.includes('99'), false);

    const escEv = doc.fireKeydown({ key: 'Escape' });
    assert.equal(escEv.defaultPrevented, true);
    assert.equal(ctrl.isOpen(), false);
    assert.equal(doc.activeElement, triggerBtn);
    assert.ok(triggerBtn._focusCalls >= 2);
  } finally {
    ctrl.dispose();
  }
});

test('R4-10-2: printHtmlViaHiddenIframe 监听 afterprint 后销毁 iframe 并提供 60s 安全超时兜底', async () => {
  assert.equal(AGSessionExport.PRINT_IFRAME_CLEANUP_TIMEOUT_MS, 60000);

  const createPrintEnv = () => {
    const winListeners = new Map();
    const frameListeners = new Map();
    let frameRef = null;
    let printCalls = 0;
    const body = {
      children: [],
      appendChild(node) {
        this.children.push(node);
        node.isConnected = true;
        return node;
      }
    };
    const doc = {
      body,
      documentElement: body,
      createElement(tag) {
        assert.equal(tag, 'iframe');
        const fw = {
          focus() {},
          print() { printCalls += 1; },
          addEventListener(type, fn) {
            if (!frameListeners.has(type)) frameListeners.set(type, new Set());
            frameListeners.get(type).add(fn);
          },
          removeEventListener(type, fn) {
            frameListeners.get(type)?.delete(fn);
          },
          fire(type) {
            for (const fn of [...(frameListeners.get(type) || [])]) fn({ type });
          }
        };
        const iframe = {
          style: {},
          isConnected: false,
          contentWindow: fw,
          _srcdoc: '',
          get srcdoc() { return this._srcdoc; },
          set srcdoc(v) {
            this._srcdoc = String(v);
            setTimeout(() => { this.onload?.(); }, 5);
          },
          setAttribute() {},
          remove() {
            this.isConnected = false;
            body.children = body.children.filter((x) => x !== this);
          }
        };
        frameRef = iframe;
        return iframe;
      }
    };
    const win = {
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        winListeners.get(type)?.delete(fn);
      },
      fire(type) {
        for (const fn of [...(winListeners.get(type) || [])]) fn({ type });
      }
    };
    return {
      doc,
      win,
      getFrame: () => frameRef,
      getPrintCalls: () => printCalls,
      getWinAfterPrintCount: () => (winListeners.get('afterprint')?.size || 0),
      getFrameAfterPrintCount: () => (frameListeners.get('afterprint')?.size || 0)
    };
  };

  const env1 = createPrintEnv();
  const res1 = await AGSessionExport.printHtmlViaHiddenIframe(env1.win, env1.doc, '<html><body>Slow PDF</body></html>', {
    afterPrintTimeoutMs: 5000
  });
  assert.equal(res1.ok, true);
  assert.equal(env1.getPrintCalls(), 1);
  assert.equal(env1.getFrame().isConnected, true);

  await new Promise((r) => setTimeout(r, 80));
  assert.equal(env1.getFrame().isConnected, true);

  env1.getFrame().contentWindow.fire('afterprint');
  assert.equal(env1.getFrame().isConnected, false);
  assert.equal(env1.getWinAfterPrintCount(), 0);
  assert.equal(env1.getFrameAfterPrintCount(), 0);

  const env2 = createPrintEnv();
  const res2 = await AGSessionExport.printHtmlViaHiddenIframe(env2.win, env2.doc, '<html><body>Fallback Timeout</body></html>', {
    afterPrintTimeoutMs: 60
  });
  assert.equal(res2.ok, true);
  assert.equal(env2.getFrame().isConnected, true);
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(env2.getFrame().isConnected, false);
});

test('R4-10-3: media-lightbox 触控板双指捏合平滑缩放、光标锚点补偿、clampPan 精确限位与拖拽 grabbing 光标', async () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origOption = globalThis.Option;
  const origMO = globalThis.MutationObserver;

  function makeStyle() {
    const map = new Map();
    return new Proxy({
      setProperty(k, v) { map.set(String(k), String(v ?? '')); },
      getPropertyValue(k) { return map.get(String(k)) || ''; },
      removeProperty(k) { map.delete(String(k)); }
    }, {
      get(t, p) { return p in t ? t[p] : (map.get(String(p)) || ''); },
      set(t, p, v) {
        if (v === '' || v == null) map.delete(String(p));
        else map.set(String(p), String(v));
        return true;
      }
    });
  }

  let shadowRootRef = null;
  function makeEl(tag) {
    const listeners = new Map();
    const attrs = new Map();
    const datasetStore = {};
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      children: [],
      parentElement: null,
      isConnected: true,
      hidden: false,
      disabled: false,
      open: false,
      clientWidth: 0,
      clientHeight: 0,
      style: makeStyle(),
      classList: {
        add() {},
        remove() {},
        contains() { return false; }
      },
      dataset: new Proxy(datasetStore, {
        get(t, k) { return t[k]; },
        set(t, k, v) {
          t[k] = String(v ?? '');
          attrs.set('data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), t[k]);
          return true;
        },
        deleteProperty(t, k) {
          delete t[k];
          attrs.delete('data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()));
          return true;
        }
      }),
      textContent: '',
      innerHTML: '',
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      removeAttribute(k) { attrs.delete(String(k)); },
      append(...nodes) {
        for (const n of nodes) {
          if (n && typeof n === 'object') {
            n.parentElement = el;
            n.isConnected = true;
            el.children.push(n);
          }
        }
      },
      appendChild(n) { el.append(n); return n; },
      replaceChildren(...nodes) { el.children = []; el.append(...nodes); },
      remove() {
        el.isConnected = false;
        if (el.parentElement) {
          el.parentElement.children = el.parentElement.children.filter((x) => x !== el);
          el.parentElement = null;
        }
      },
      attachShadow() {
        shadowRootRef = makeEl('shadow-root');
        shadowRootRef.activeElement = null;
        return shadowRootRef;
      },
      showModal() { el.open = true; },
      close() { el.open = false; },
      focus() {},
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      closest() { return null; },
      matches() { return false; },
      setPointerCapture() {},
      getBoundingClientRect() {
        return el._rect || { left: 0, top: 0, width: el.clientWidth || 1000, height: el.clientHeight || 800 };
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (listeners.has(type)) listeners.set(type, listeners.get(type).filter((x) => x !== fn));
      },
      dispatch(type, evInit = {}) {
        const ev = {
          type,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() {},
          ...evInit
        };
        for (const fn of [...(listeners.get(type) || [])]) fn(ev);
        return ev;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (sel === '[data-stage]' && ch.getAttribute('data-stage') !== null) out.push(ch);
            else if (sel === 'button' && ch.tagName === 'BUTTON') out.push(ch);
            else if (sel === 'img' && ch.tagName === 'IMG') out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      }
    };
    return el;
  }

  const body = makeEl('body');
  globalThis.MutationObserver = class MockMutationObserver {
    observe() {}
    disconnect() {}
  };
  globalThis.Option = function Option(text, value) {
    const o = makeEl('option');
    o.textContent = text;
    o.value = value;
    return o;
  };
  globalThis.document = {
    body,
    head: makeEl('head'),
    documentElement: makeEl('html'),
    pictureInPictureEnabled: false,
    pictureInPictureElement: null,
    createElement: makeEl,
    createDocumentFragment: () => makeEl('fragment'),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {}
  };
  globalThis.window = {
    innerWidth: 1200,
    innerHeight: 900,
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' })
  };

  try {
    delete require.cache[require.resolve('../src/renderer/media-lightbox.js')];
    require('../src/renderer/media-lightbox.js');
    const lb = globalThis.AGMediaLightbox;

    const pinchIn = lb.computeWheelZoomFactor(-15, true, 0);
    const pinchOut = lb.computeWheelZoomFactor(15, true, 0);
    assert.ok(pinchIn > 1.1 && pinchIn < 1.25);
    assert.ok(Math.abs(pinchIn * pinchOut - 1) < 1e-9);
    assert.equal(lb.computeWheelZoomFactor(-100, false, 0), 1.12);
    assert.equal(lb.computeWheelZoomFactor(100, false, 0), 1 / 1.12);

    const anchored = lb.computeCursorAnchoredZoom({
      scale: 1,
      nextScale: 2,
      x: 0,
      y: 0,
      clientX: 600,
      clientY: 450,
      stageRect: { left: 0, top: 0, width: 1000, height: 800 }
    });
    assert.equal(anchored.scale, 2);
    assert.equal(anchored.x, -100);
    assert.equal(anchored.y, -50);

    const panWithinStage = lb.computeClampedPan(80, 60, 800, 600, 1000, 800, 1.2, 0);
    assert.deepEqual(panWithinStage, { x: 0, y: 0 });

    const panOverflow = lb.computeClampedPan(999, -999, 800, 600, 1000, 800, 2, 0);
    assert.deepEqual(panOverflow, { x: 300, y: -200 });

    const panRotated = lb.computeClampedPan(999, 999, 800, 600, 1000, 800, 2, 90);
    assert.deepEqual(panRotated, { x: 100, y: 400 });

    const ctrl = lb.createMediaLightbox({
      t: (k) => k,
      readMedia: async () => ({ ok: true, kind: 'image', mime: 'image/png', base64: 'iVBORw0KGgo=', bytes: 1024 }),
      revealFile: async () => ({ ok: true }),
      openFile: async () => ({ ok: true })
    });

    ctrl.start();
    ctrl.previewFile('C:/tmp/sample.png');
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(shadowRootRef);
    const stage = shadowRootRef.querySelector('[data-stage]');
    const img = stage.querySelector('img');
    assert.ok(stage && img);

    stage.clientWidth = 1000;
    stage.clientHeight = 800;
    stage._rect = { left: 0, top: 0, width: 1000, height: 800 };
    img.clientWidth = 800;
    img.clientHeight = 600;
    img._rect = { left: 100, top: 100, width: 800, height: 600 };

    const pinchEv = stage.dispatch('wheel', { ctrlKey: true, deltaY: -69.314718, deltaMode: 0, clientX: 600, clientY: 450 });
    assert.equal(pinchEv.defaultPrevented, true);
    const tfMatch = String(img.style.transform || '').match(/translate\(([-\d.]+)px,([-\d.]+)px\)\s*rotate\(([-\d.]+)deg\)\s*scale\(([-\d.]+)\)/);
    assert.ok(tfMatch, `transform 格式异常: ${img.style.transform}`);
    const tx = Number(tfMatch[1]);
    const ty = Number(tfMatch[2]);
    const sc = Number(tfMatch[4]);
    assert.ok(Math.abs(sc - 2) < 0.02);
    assert.ok(Math.abs(tx - (-100)) < 2);
    assert.ok(Math.abs(ty - (-50)) < 2);
    assert.equal(img.style.cursor, 'grab');

    stage.onpointerdown({ button: 0, target: img, clientX: 500, clientY: 400, pointerId: 1 });
    assert.equal(img.style.cursor, 'grabbing');
    assert.equal(stage.style.cursor, 'grabbing');

    stage.onpointermove({ clientX: 1500, clientY: 1400 });
    const clampedMatch = String(img.style.transform || '').match(/translate\(([-\d.]+)px,([-\d.]+)px\)/);
    assert.ok(clampedMatch);
    assert.ok(Number(clampedMatch[1]) <= 300.5);
    assert.ok(Number(clampedMatch[2]) <= 200.5);

    stage.dispatch('pointerup', { pointerId: 1 });
    assert.equal(img.style.cursor, 'grab');
    assert.equal(stage.style.cursor, '');

    ctrl.dispose();
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.Option = origOption;
    globalThis.MutationObserver = origMO;
  }
});
