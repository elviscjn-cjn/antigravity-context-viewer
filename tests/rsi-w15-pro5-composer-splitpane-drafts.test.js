'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const AGComposerDrafts = require('../src/renderer/composer-drafts.js');

function createSplitPaneMiniDom() {
  const docListeners = new Map();
  const winListeners = new Map();
  let focusedEl = null;

  function makeEl(tag, initialAttrs = {}) {
    const attrs = { ...initialAttrs };
    const listeners = new Map();
    const children = [];
    let rect = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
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
      focusCalls: 0,
      get childElementCount() { return children.length; },
      get firstElementChild() { return children[0] || null; },
      get previousElementSibling() {
        if (!this.parentElement) return null;
        const idx = this.parentElement.children.indexOf(this);
        return idx > 0 ? this.parentElement.children[idx - 1] : null;
      },
      setRect(nextRect) {
        rect = {
          left: nextRect.left,
          top: nextRect.top,
          width: nextRect.width,
          height: nextRect.height,
          right: nextRect.right ?? (nextRect.left + nextRect.width),
          bottom: nextRect.bottom ?? (nextRect.top + nextRect.height)
        };
      },
      getBoundingClientRect() {
        return { ...rect };
      },
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
      },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
      removeAttribute(k) {
        delete attrs[k];
        if (k === 'id') this.id = '';
        if (k === 'class') this.className = '';
      },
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
      append(...nodes) {
        for (const n of nodes) {
          if (n && typeof n === 'object') this.appendChild(n);
        }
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
      focus() {
        this.focusCalls += 1;
        focusedEl = this;
        doc.activeElement = this;
      },
      classList: {
        add(...names) {
          const cur = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          for (const name of names) cur.add(name);
          el.className = Array.from(cur).join(' ');
          attrs.class = el.className;
        },
        remove(...names) {
          const cur = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          for (const name of names) cur.delete(name);
          el.className = Array.from(cur).join(' ');
          attrs.class = el.className;
        },
        contains(name) {
          return String(el.className || '').split(/\s+/).includes(name);
        }
      },
      addEventListener(type, fn, opts) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push({ fn, once: Boolean(opts && opts.once) });
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.findIndex((item) => item.fn === fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const event = {
          target: this,
          currentTarget: this,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() {},
          ...ev
        };
        const list = [...(listeners.get(event.type) || [])];
        for (const item of list) {
          if (item.once) this.removeEventListener(event.type, item.fn);
          item.fn(event);
        }
        if (event.bubbles !== false) {
          for (const fn of [...(docListeners.get(event.type) || [])]) fn(event);
        }
        return !event.defaultPrevented;
      },
      click() {
        const ev = {
          type: 'click',
          target: this,
          currentTarget: this,
          button: 0,
          isTrusted: true,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() {}
        };
        for (const item of [...(listeners.get('click') || [])]) {
          if (item.once) this.removeEventListener('click', item.fn);
          item.fn(ev);
        }
        for (const fn of [...(docListeners.get('click') || [])]) fn(ev);
      },
      matches(sel) {
        return this.closest(sel) === this;
      },
      closest(sel) {
        const matchSimple = (node, expr) => {
          let p = expr.trim();
          const notMatches = [];
          p = p.replace(/:not\(([^)]+)\)/g, (_, inner) => {
            notMatches.push(inner.trim());
            return '';
          }).trim();
          for (const neg of notMatches) {
            if (matchSimple(node, neg)) return false;
          }
          if (!p) return notMatches.length > 0;
          if (p.startsWith('#')) return node.id === p.slice(1);
          if (p.startsWith('.')) return String(node.className || '').split(/\s+/).includes(p.slice(1));
          const mSub = p.match(/^(?:([a-z]+))?\[([^=\]]+)\*="([^"]+)"\]$/);
          if (mSub) return (!mSub[1] || node.tagName.toLowerCase() === mSub[1]) && String(node.getAttribute(mSub[2]) || '').includes(mSub[3]);
          const mEq = p.match(/^(?:([a-z]+))?\[([^=\]]+)="([^"]+)"\]$/);
          if (mEq) return (!mEq[1] || node.tagName.toLowerCase() === mEq[1]) && node.getAttribute(mEq[2]) === mEq[3];
          const mHas = p.match(/^(?:([a-z]+))?\[([^=\]]+)\]$/);
          if (mHas) return (!mHas[1] || node.tagName.toLowerCase() === mHas[1]) && node.getAttribute(mHas[2]) != null;
          const mMulti = p.match(/^(?:([a-z]+))?\[([^=\]]+)="([^"]+)"\]\[([^=\]]+)="([^"]+)"\]$/);
          if (mMulti) return (!mMulti[1] || node.tagName.toLowerCase() === mMulti[1]) && node.getAttribute(mMulti[2]) === mMulti[3] && node.getAttribute(mMulti[4]) === mMulti[5];
          return p === node.tagName.toLowerCase();
        };
        const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
        let cur = this;
        while (cur) {
          for (const p of parts) {
            if (matchSimple(cur, p)) return cur;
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
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      }
    };
    if (String(tag || '').toLowerCase() === 'dialog') {
      el.open = false;
      el.showModal = () => {
        el.open = true;
        el.setAttribute('open', '');
      };
      el.close = () => {
        if (!el.open) return;
        el.open = false;
        el.removeAttribute('open');
        el.dispatchEvent({ type: 'close', bubbles: false });
      };
    }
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
    defaultView: null,
    createElement: (t) => makeEl(t),
    getElementById: (id) => body.querySelector(`#${id}`),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const a = docListeners.get(type);
      if (!a) return;
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    fire(type, ev = {}) {
      for (const fn of [...(docListeners.get(type) || [])]) {
        fn({ type, preventDefault() {}, stopPropagation() {}, ...ev });
      }
    }
  };

  const win = {
    innerWidth: 1600,
    innerHeight: 900,
    location: { pathname: '/', search: '' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const a = winListeners.get(type);
      if (!a) return;
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    fire(type, ev = {}) {
      for (const fn of [...(winListeners.get(type) || [])]) {
        fn({ type, ...ev });
      }
    }
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    makeEl,
    getFocusedEl: () => focusedEl
  };
}

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
}

test('parseSplitPaneRoute decodes split pane paths, focused queries, %2B encoding, and router state', () => {
  const leftUuid = '11111111-1111-4111-8111-111111111111';
  const rightUuid = '22222222-2222-4222-8222-222222222222';

  const splitRight = AGComposerDrafts.parseSplitPaneRoute({
    location: { pathname: `/c/${leftUuid.toUpperCase()}+${rightUuid.toUpperCase()}`, search: `?focused=${rightUuid.toUpperCase()}` }
  });
  assert.equal(splitRight.isSplit, true);
  assert.deepEqual(splitRight.slots, [leftUuid, rightUuid]);
  assert.equal(splitRight.focusedSlot, rightUuid);
  assert.equal(splitRight.targetSlotIndex, 1);

  const encodedPlus = AGComposerDrafts.parseSplitPaneRoute({
    location: { pathname: `/c/${leftUuid}%2B${rightUuid}`, search: `?focused=${leftUuid}` }
  });
  assert.equal(encodedPlus.isSplit, true);
  assert.deepEqual(encodedPlus.slots, [leftUuid, rightUuid]);
  assert.equal(encodedPlus.targetSlotIndex, 0);

  const blankSplit = AGComposerDrafts.parseSplitPaneRoute({
    location: { pathname: `/c/${leftUuid}+_new`, search: '?focused=_new' }
  });
  assert.equal(blankSplit.isSplit, true);
  assert.deepEqual(blankSplit.slots, [leftUuid, '_new']);
  assert.equal(blankSplit.focusedSlot, '_new');
  assert.equal(blankSplit.targetSlotIndex, 1);

  const routerPreferred = AGComposerDrafts.parseSplitPaneRoute({
    location: { pathname: `/c/${leftUuid}`, search: '' },
    __TSR_ROUTER__: {
      pendingBuiltLocation: {
        pathname: `/c/${leftUuid}+${rightUuid}`,
        search: { focused: rightUuid }
      }
    }
  });
  assert.equal(routerPreferred.isSplit, true);
  assert.equal(routerPreferred.focusedSlot, rightUuid);
  assert.equal(routerPreferred.targetSlotIndex, 1);

  const single = AGComposerDrafts.parseSplitPaneRoute({
    location: { pathname: `/c/${leftUuid}`, search: '' }
  });
  assert.equal(single.isSplit, false);
  assert.deepEqual(single.slots, [leftUuid]);
  assert.equal(single.targetSlotIndex, 0);
});

test('split pane unfocused ?focused=<rightUuid> pairs strictly to right editor and never leaks banner or draft to left editor', async (t) => {
  const leftUuid = 'aaaaaaaa-1111-4111-8111-111111111111';
  const rightUuid = 'bbbbbbbb-2222-4222-8222-222222222222';
  const { doc, win, makeEl } = createSplitPaneMiniDom();
  const storage = createMemoryStorage();

  const convLeft = makeEl('div', { 'data-testid': 'conversation-view', id: 'conv-left' });
  const compLeft = makeEl('div', { class: 'surface-composer', id: 'comp-left' });
  compLeft.setRect({ left: 60, top: 720, width: 520, height: 80 });
  const edLeft = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true', id: 'ed-left' });
  const statusBarOnLeft = makeEl('div', { id: 'composer-status-bar' });
  compLeft.appendChild(edLeft);
  convLeft.appendChild(compLeft);
  convLeft.appendChild(statusBarOnLeft);

  const convRight = makeEl('div', { 'data-testid': 'conversation-view', id: 'conv-right' });
  const compRight = makeEl('div', { class: 'surface-composer', id: 'comp-right' });
  compRight.setRect({ left: 860, top: 720, width: 520, height: 80 });
  const edRight = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true', id: 'ed-right' });
  compRight.appendChild(edRight);
  convRight.appendChild(compRight);

  const topChromeBtn = makeEl('button', { type: 'button', id: 'top-chrome-btn' });
  doc.body.appendChild(topChromeBtn);
  doc.body.appendChild(convLeft);
  doc.body.appendChild(convRight);

  win.location = {
    pathname: `/c/${leftUuid}+${rightUuid}`,
    search: `?focused=${rightUuid}`
  };
  doc.activeElement = topChromeBtn;

  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win }),
    edRight,
    'unfocused split pane with ?focused=<rightUuid> must resolve to right editor even when #composer-status-bar is on left pane'
  );

  const disk = new Map([
    [leftUuid, { text: 'Left pane private draft', updatedAt: Date.now() - 4000 }],
    [rightUuid, { text: 'Right pane private draft', updatedAt: Date.now() - 2000 }]
  ]);

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 25,
    enableScopePoll: false,
    getDraftRemote: async (k) => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async (k) => { disk.delete(k); return { ok: true }; }
  });
  t.after(() => ctrl.dispose());

  ctrl.start();
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(ctrl.getStatus().activeScopeKey, rightUuid);
  assert.equal(ctrl.getStatus().bannerVisible, true);

  const rightBannerWrap = ctrl.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-banner"]');
  assert.equal(rightBannerWrap.style.left, '860px', 'right draft banner must anchor above right pane composer');

  const restoreRightBtn = ctrl.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-restore"]');
  restoreRightBtn.click();
  assert.equal(edRight.textContent, 'Right pane private draft', 'restoring right draft must write into right editor');
  assert.equal(edLeft.textContent, '', 'restoring right draft must NEVER write into left editor');

  win.location = {
    pathname: `/c/${leftUuid}+${rightUuid}`,
    search: `?focused=${leftUuid}`
  };
  doc.activeElement = doc.body;
  ctrl.syncScope();
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(ctrl.getStatus().activeScopeKey, leftUuid);
  assert.equal(ctrl.getStatus().bannerVisible, true);
  const leftBannerWrap = ctrl.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-banner"]');
  assert.equal(leftBannerWrap.style.left, '60px', 'left draft banner must anchor above left pane composer');

  const restoreLeftBtn = ctrl.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-restore"]');
  restoreLeftBtn.click();
  assert.equal(edLeft.textContent, 'Left pane private draft');
  assert.equal(edRight.textContent, 'Right pane private draft');
});

test('split pane never borrows sibling left editor when right pane editor is missing and honors explicit DOM cascade ids', async (t) => {
  const leftUuid = 'cccccccc-1111-4111-8111-111111111111';
  const rightUuid = 'dddddddd-2222-4222-8222-222222222222';
  const { doc, win, makeEl } = createSplitPaneMiniDom();
  const storage = createMemoryStorage();

  const convLeft = makeEl('div', { 'data-testid': 'conversation-view', id: 'conv-left-only' });
  const compLeft = makeEl('div', { class: 'surface-composer' });
  compLeft.setRect({ left: 40, top: 700, width: 500, height: 80 });
  const edLeft = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compLeft.appendChild(edLeft);
  convLeft.appendChild(compLeft);

  const convRightLoading = makeEl('div', { 'data-testid': 'conversation-view', id: 'conv-right-loading' });
  doc.body.appendChild(convLeft);
  doc.body.appendChild(convRightLoading);

  win.location = {
    pathname: `/c/${leftUuid}+${rightUuid}`,
    search: `?focused=${rightUuid}`
  };
  doc.activeElement = doc.body;

  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc, { window: win }),
    null,
    'missing right pane editor must return null and never borrow left pane editor'
  );

  const disk = new Map([
    [rightUuid, { text: 'Pending right pane draft', updatedAt: Date.now() - 1000 }]
  ]);
  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    debounceMs: 25,
    enableScopePoll: false,
    getDraftRemote: async (k) => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async (k) => { disk.delete(k); return { ok: true }; }
  });
  t.after(() => ctrl.dispose());

  ctrl.start();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().bannerVisible, false, 'right draft banner must NOT mount on left editor while right pane is loading');

  const compRight = makeEl('div', { class: 'surface-composer' });
  compRight.setRect({ left: 840, top: 700, width: 500, height: 80 });
  const edRight = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compRight.appendChild(edRight);
  convRightLoading.appendChild(compRight);

  ctrl.syncScope();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().bannerVisible, true);
  assert.equal(ctrl.getBannerHost().shadowRoot.querySelector('[data-testid="ag-composer-draft-banner"]').style.left, '840px');

  const { doc: doc2, win: win2, makeEl: makeEl2 } = createSplitPaneMiniDom();
  const paneDomFirst = makeEl2('div', { 'data-testid': 'conversation-view', 'data-cascade-id': rightUuid });
  const compDomFirst = makeEl2('div', { class: 'surface-composer' });
  const edDomFirst = makeEl2('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compDomFirst.appendChild(edDomFirst);
  paneDomFirst.appendChild(compDomFirst);

  const paneDomSecond = makeEl2('div', { 'data-testid': 'conversation-view', 'data-cascade-id': leftUuid });
  const compDomSecond = makeEl2('div', { class: 'surface-composer' });
  const edDomSecond = makeEl2('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compDomSecond.appendChild(edDomSecond);
  paneDomSecond.appendChild(compDomSecond);

  doc2.body.appendChild(paneDomFirst);
  doc2.body.appendChild(paneDomSecond);
  win2.location = { pathname: `/c/${leftUuid}+${rightUuid}`, search: `?focused=${rightUuid}` };
  doc2.activeElement = doc2.body;

  assert.equal(
    AGComposerDrafts.findMainComposerEditor(doc2, { window: win2 }),
    edDomFirst,
    'explicit data-cascade-id on pane ancestor must win over DOM slot ordering'
  );
});

test('cachedConvViews short-circuits deep streaming mutations from both primary and secondary split panes without banner reflow', async (t) => {
  const leftUuid = 'eeeeeeee-1111-4111-8111-111111111111';
  const rightUuid = 'ffffffff-2222-4222-8222-222222222222';
  const { doc, win, makeEl } = createSplitPaneMiniDom();
  const storage = createMemoryStorage();

  const observers = [];
  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.disconnected = false;
    }
    observe(target) {
      this.target = target;
      observers.push(this);
    }
    disconnect() {
      this.disconnected = true;
    }
  }
  win.MutationObserver = MockMutationObserver;

  let rafCount = 0;
  const rafQueue = [];
  win.requestAnimationFrame = (fn) => {
    rafCount += 1;
    rafQueue.push(fn);
    return rafCount;
  };
  win.cancelAnimationFrame = () => {};

  const convLeft = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': leftUuid });
  const compLeft = makeEl('div', { class: 'surface-composer' });
  compLeft.setRect({ left: 50, top: 720, width: 520, height: 72 });
  const edLeft = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compLeft.appendChild(edLeft);
  convLeft.appendChild(compLeft);

  const convRight = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': rightUuid });
  const compRight = makeEl('div', { class: 'surface-composer' });
  compRight.setRect({ left: 820, top: 720, width: 520, height: 72 });
  const edRight = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  compRight.appendChild(edRight);
  convRight.appendChild(compRight);

  let deepCursor = convRight;
  for (let i = 0; i < 22; i += 1) {
    const wrapper = makeEl('div', { class: `md-nest-${i}` });
    deepCursor.appendChild(wrapper);
    deepCursor = wrapper;
  }
  const streamTokenSpan = makeEl('span', { class: 'stream-token' });
  deepCursor.appendChild(streamTokenSpan);

  doc.body.appendChild(convLeft);
  doc.body.appendChild(convRight);

  win.location = {
    pathname: `/c/${leftUuid}+${rightUuid}`,
    search: `?focused=${leftUuid}`
  };
  doc.activeElement = doc.body;

  let fakeNow = 1800000000000;
  const disk = new Map([
    [leftUuid, { text: 'Left draft visible while right pane streams', updatedAt: fakeNow - 2000 }]
  ]);

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    document: doc,
    window: win,
    storage,
    now: () => fakeNow,
    debounceMs: 25,
    enableScopePoll: false,
    getDraftRemote: async (k) => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async () => ({ ok: true }),
    deleteDraftRemote: async () => ({ ok: true })
  });
  t.after(() => ctrl.dispose());

  ctrl.start();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().bannerVisible, true);

  const bodyObserver = observers.find((obs) => !obs.disconnected && obs.target === doc.body);
  assert.ok(bodyObserver, 'bannerLayoutObserver must observe document.body');

  const rafBeforeStreaming = rafCount;
  const addedChunk = makeEl('span', { class: 'token-delta' });
  streamTokenSpan.appendChild(addedChunk);
  const textNodeMock = { nodeType: 3, parentElement: streamTokenSpan, parentNode: streamTokenSpan };
  bodyObserver.cb([
    { type: 'childList', target: streamTokenSpan, addedNodes: [addedChunk], removedNodes: [] },
    { type: 'attributes', target: streamTokenSpan },
    { type: 'attributes', target: textNodeMock }
  ]);
  assert.equal(rafCount, rafBeforeStreaming, 'secondary pane deep streaming mutations must short-circuit without scheduling banner reflow');

  const turnFooterOverlay = makeEl('div', { id: 'ag-cm-turn-footer' });
  turnFooterOverlay.setRect({ left: 50, top: 684, width: 520, height: 28 });
  doc.body.appendChild(turnFooterOverlay);
  bodyObserver.cb([
    { type: 'childList', target: doc.body, addedNodes: [turnFooterOverlay], removedNodes: [] }
  ]);
  assert.equal(rafCount, rafBeforeStreaming + 1, 'real overlay mutation outside conversation-view must still schedule banner reposition');
  while (rafQueue.length) rafQueue.shift()();

  convRight.remove();
  const convRightReplacement = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': '99999999-2222-4222-8222-222222222222' });
  let repCursor = convRightReplacement;
  for (let i = 0; i < 22; i += 1) {
    const nextNode = makeEl('div', { class: `rep-nest-${i}` });
    repCursor.appendChild(nextNode);
    repCursor = nextNode;
  }
  const repSpan = makeEl('span', { class: 'rep-stream-token' });
  repCursor.appendChild(repSpan);
  doc.body.appendChild(convRightReplacement);

  fakeNow += 500;
  const rafBeforeReplacementStream = rafCount;
  bodyObserver.cb([
    { type: 'attributes', target: repSpan },
    { type: 'childList', target: repSpan, addedNodes: [makeEl('span')], removedNodes: [] }
  ]);
  assert.equal(rafCount, rafBeforeReplacementStream, 'newly mounted replacement secondary conversation-view must be cached and short-circuit streaming mutations');
});

test('attachment restore dialog blocks cancel/Escape during async reattachFiles and safely restores focus to trigger button on close', async (t) => {
  const scopeId = '12121212-3434-4567-8901-abcdefabcdef';
  const fileId = 'a'.repeat(32);
  const { doc, win, makeEl, getFocusedEl } = createSplitPaneMiniDom();
  const storage = createMemoryStorage();
  const toasts = [];

  const conv = makeEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': scopeId });
  const comp = makeEl('div', { class: 'surface-composer' });
  comp.setRect({ left: 100, top: 700, width: 500, height: 80 });
  const editor = makeEl('div', { 'data-lexical-editor': 'true', contenteditable: 'true' });
  const fileInput = makeEl('input', { type: 'file', multiple: 'true' });
  fileInput.multiple = true;
  fileInput.files = [];
  fileInput.matches = (sel) => String(sel || '').includes('input[type="file"]');
  comp.appendChild(editor);
  comp.appendChild(fileInput);
  conv.appendChild(comp);
  doc.body.appendChild(conv);

  win.location = { pathname: `/c/${scopeId}`, search: '' };
  win.DataTransfer = class {
    constructor() {
      this._files = [];
      this.items = { add: (f) => this._files.push(f) };
    }
    get files() { return this._files; }
  };
  win.Blob = class { constructor(parts) { this.parts = parts; } };
  win.File = class { constructor(parts, name, opts) { this.parts = parts; this.name = name; this.type = opts?.type || ''; } };
  win.Event = class { constructor(type, opts) { this.type = type; this.bubbles = Boolean(opts?.bubbles); } };

  let readMode = 'fail';
  let releaseRead = null;
  let readStartedResolve = null;
  let readStartedPromise = null;

  const resetReadGate = (mode) => {
    readMode = mode;
    releaseRead = null;
    readStartedPromise = new Promise((resolve) => { readStartedResolve = resolve; });
  };

  fileInput.addEventListener('change', () => {
    if (readMode === 'succeed') {
      const chip = makeEl('div', { 'data-testid': 'input-attachment', title: 'diagram.png' });
      chip.textContent = 'diagram.png';
      comp.appendChild(chip);
    }
  });

  const disk = new Map([
    [scopeId, {
      text: 'Draft with attachment',
      updatedAt: Date.now() - 3000,
      files: [{ id: fileId, name: 'diagram.png', size: 4, type: 'image/png' }]
    }]
  ]);

  const ctrl = AGComposerDrafts.createComposerDraftsController({
    enabled: true,
    policy: { includeAttachments: true, maxMiB: 256 },
    document: doc,
    window: win,
    storage,
    debounceMs: 25,
    fileAcceptWaitMs: 60,
    fileAcceptSettleMs: 10,
    enableScopePoll: false,
    getDraftRemote: async (k) => ({ ok: true, draft: disk.get(k) || null }),
    saveDraftRemote: async (k, text, updatedAt) => { disk.set(k, { text, updatedAt }); return { ok: true }; },
    deleteDraftRemote: async (k) => { disk.delete(k); return { ok: true }; },
    onToast: (msg, tone) => toasts.push({ msg, tone }),
    fileAction: async (req) => {
      if (req.action === 'readAttachment') {
        if (readStartedResolve) readStartedResolve();
        await new Promise((resolve) => { releaseRead = resolve; });
        if (readMode === 'fail') return { ok: false };
        return {
          ok: true,
          id: fileId,
          name: 'diagram.png',
          size: 4,
          offset: 0,
          data: new Uint8Array([1, 2, 3, 4])
        };
      }
      return { ok: true };
    }
  });
  t.after(() => ctrl.dispose());

  ctrl.start();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ctrl.getStatus().bannerVisible, true);

  const sr = ctrl.getBannerHost().shadowRoot;
  const restoreBtn = sr.querySelector('[data-testid="ag-composer-draft-restore"]');
  restoreBtn.click();

  const dialogIdle = sr.querySelector('dialog');
  assert.ok(dialogIdle && dialogIdle.open, 'clicking restore with attachments must open dialog');
  const cancelBtnIdle = dialogIdle.querySelector('[data-testid="ag-cd-files-cancel"]');
  assert.equal(getFocusedEl(), cancelBtnIdle, 'dialog open should focus cancel button initially');

  const idleCancelAllowed = dialogIdle.dispatchEvent({ type: 'cancel', bubbles: false });
  assert.equal(idleCancelAllowed, true, 'cancel event must NOT be prevented before reattachFiles starts');
  dialogIdle.close();
  assert.equal(dialogIdle.isConnected, false, 'dialog must be removed after close');
  assert.equal(getFocusedEl(), restoreBtn, 'closing dialog while banner stays open must return keyboard focus to restoreBtn');

  resetReadGate('fail');
  restoreBtn.click();
  const dialogBusy = sr.querySelector('dialog');
  assert.ok(dialogBusy && dialogBusy.open);
  const cancelBtnBusy = dialogBusy.querySelector('[data-testid="ag-cd-files-cancel"]');
  const textOnlyBtnBusy = dialogBusy.querySelector('[data-testid="ag-cd-files-text"]');
  const confirmBtnBusy = dialogBusy.querySelector('[data-testid="ag-cd-files-confirm"]');

  confirmBtnBusy.dispatchEvent({ type: 'click', isTrusted: true });
  await readStartedPromise;

  assert.equal(dialogBusy.getAttribute('aria-busy'), 'true', 'dialog must expose aria-busy during reattachFiles');
  assert.equal(cancelBtnBusy.disabled, true, 'cancel button must be disabled during async reattachFiles');
  assert.equal(textOnlyBtnBusy.disabled, true, 'text-only button must be disabled during async reattachFiles');

  const cancelWhileBusyAllowed = dialogBusy.dispatchEvent({ type: 'cancel', bubbles: false });
  assert.equal(cancelWhileBusyAllowed, false, 'cancel event (Escape) MUST be prevented while reattachFiles is executing');
  const escKeyAllowed = dialogBusy.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: false });
  assert.equal(escKeyAllowed, false, 'Escape keydown MUST be prevented while reattachFiles is executing');
  assert.equal(dialogBusy.open, true, 'dialog must stay open during async reattachFiles');

  releaseRead();
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(dialogBusy.open, false, 'dialog must close once reattachFiles finishes');
  assert.equal(dialogBusy.getAttribute('aria-busy'), null);
  assert.equal(getFocusedEl(), restoreBtn, 'after failed reattach with banner still open, focus must return safely to restoreBtn');
  assert.ok(toasts.some((item) => item.tone === 'err'));

  resetReadGate('succeed');
  restoreBtn.click();
  const dialogSuccess = sr.querySelector('dialog');
  assert.ok(dialogSuccess && dialogSuccess.open);
  const confirmBtnSuccess = dialogSuccess.querySelector('[data-testid="ag-cd-files-confirm"]');
  confirmBtnSuccess.dispatchEvent({ type: 'click', isTrusted: true });
  await readStartedPromise;

  assert.equal(dialogSuccess.dispatchEvent({ type: 'cancel', bubbles: false }), false);
  releaseRead();
  await new Promise((r) => setTimeout(r, 80));

  assert.equal(dialogSuccess.open, false);
  assert.equal(editor.textContent, 'Draft with attachment');
  assert.equal(ctrl.getStatus().bannerVisible, false);
  assert.equal(getFocusedEl(), editor, 'after successful restore, focus must stay on editor rather than jumping back to removed trigger button');
});
