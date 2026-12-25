'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT_DIR = path.resolve(__dirname, '..');
const insightsMod = require(path.join(ROOT_DIR, 'src/renderer/insights-and-views.js'));
const compactMod = require(path.join(ROOT_DIR, 'src/renderer/compact-right-pane.js'));
const auxFileTabsMod = require(path.join(ROOT_DIR, 'src/renderer/aux-file-tabs.js'));

function createRichMockDom() {
  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = [];
  let rafSeq = 1;

  function mkEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const capListeners = new Map();
    const styleMap = new Map();
    let _text = '';
    let _html = '';

    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      hidden: false,
      disabled: false,
      readOnly: false,
      tabIndex: -1,
      title: '',
      value: '',
      placeholder: '',
      type: '',
      src: '',
      alt: '',
      referrerPolicy: '',
      checked: false,
      dataset: {},
      ownerDocument: null,
      _scrollTop: 0,
      _scrollLeft: 0,
      _scrollHeight: 0,
      _clientHeight: 0,
      _scrollWidth: 0,
      _clientWidth: 0,
      selectionStart: 0,
      selectionEnd: 0,
      selectionDirection: 'none',
      _focusCalls: [],
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === htmlEl || cur === head || cur === body || cur.nodeType === 11) return true;
          cur = cur.parentElement || cur.host || null;
        }
        return false;
      },
      get scrollTop() { return el._scrollTop; },
      set scrollTop(v) { el._scrollTop = Math.max(0, Number(v) || 0); },
      get scrollLeft() { return el._scrollLeft; },
      set scrollLeft(v) { el._scrollLeft = Math.max(0, Number(v) || 0); },
      get scrollHeight() { return el._scrollHeight; },
      set scrollHeight(v) { el._scrollHeight = Math.max(0, Number(v) || 0); },
      get clientHeight() { return el._clientHeight; },
      set clientHeight(v) { el._clientHeight = Math.max(0, Number(v) || 0); },
      get scrollWidth() { return el._scrollWidth; },
      set scrollWidth(v) { el._scrollWidth = Math.max(0, Number(v) || 0); },
      get clientWidth() { return el._clientWidth; },
      set clientWidth(v) { el._clientWidth = Math.max(0, Number(v) || 0); },
      get offsetWidth() { return el._clientWidth || 100; },
      get offsetHeight() { return el._clientHeight || 32; },
      get offsetLeft() { return 0; },
      get childElementCount() { return el.children.length; },
      get firstChild() { return el.children[0] || null; },
      get firstElementChild() { return el.children[0] || null; },
      get lastElementChild() { return el.children[el.children.length - 1] || null; },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get nextElementSibling() { return el.nextSibling; },
      style: new Proxy({}, {
        set(t, k, v) { t[k] = String(v); styleMap.set(k, String(v)); return true; },
        get(t, k) {
          if (k === 'setProperty') return (p, v) => { t[p] = String(v); const c = p.replace(/-([a-z])/g, (_, x) => x.toUpperCase()); t[c] = String(v); styleMap.set(p, String(v)); };
          if (k === 'removeProperty') return (p) => { delete t[p]; styleMap.delete(p); };
          if (k === 'getPropertyValue') return (p) => styleMap.get(p) || t[p] || '';
          return t[k] || '';
        }
      }),
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      get textContent() {
        if (el.children.length > 0) return el.children.map((c) => c.textContent).join('');
        return _text;
      },
      set textContent(v) { el.children = []; _text = String(v ?? ''); },
      get innerHTML() { return _html; },
      set innerHTML(v) {
        _html = String(v ?? '');
        for (const c of el.children) c.parentElement = null;
        el.children = [];
      },
      getRootNode() {
        let cur = el;
        while (cur.parentElement) cur = cur.parentElement;
        return cur.shadowRootOwner || doc;
      },
      attachShadow() {
        const sr = mkEl('shadow-root');
        sr.nodeType = 11;
        sr.host = el;
        sr.ownerDocument = el.ownerDocument;
        sr.shadowRootOwner = sr;
        sr.activeElement = null;
        el.shadowRoot = sr;
        return sr;
      },
      classList: {
        add(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => c && s.add(c)); el.className = [...s].join(' '); },
        remove(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); el.className = [...s].join(' '); },
        toggle(c, f) { const on = f === undefined ? !this.contains(c) : Boolean(f); if (on) this.add(c); else this.remove(c); return on; },
        contains(c) { return el.className.split(/\s+/).includes(c); }
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      toggleAttribute(k, f) {
        const on = f === undefined ? !attrs.has(String(k)) : Boolean(f);
        if (on) attrs.set(String(k), '');
        else attrs.delete(String(k));
        return on;
      },
      getBoundingClientRect() { return { left: 260, top: 0, right: 1280, bottom: 800, width: 1020, height: 800 }; },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.nodeType === 11) {
          const items = [...ch.children];
          for (const item of items) el.appendChild(item);
          return ch;
        }
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        if (el.shadowRootOwner) ch.shadowRootOwner = el.shadowRootOwner;
        el.children.push(ch);
        return ch;
      },
      append(...nodes) {
        for (const n of nodes) if (n) el.appendChild(n);
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        if (el.shadowRootOwner) ch.shadowRootOwner = el.shadowRootOwner;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, ch);
        else el.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const idx = el.children.indexOf(ch);
        if (idx >= 0) {
          el.children.splice(idx, 1);
          ch.parentElement = null;
        }
        return ch;
      },
      replaceChildren(...nodes) {
        for (const old of el.children) old.parentElement = null;
        el.children = [];
        for (const n of nodes) if (n) el.appendChild(n);
      },
      remove() { if (el.parentElement) el.parentElement.removeChild(el); },
      contains(node) { return node === el || el.children.some((c) => c.contains(node)); },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          if (part === '*') return true;
          let r = part;
          const attrRe = /\[([^\]=*^]+)(?:(\^?=|\*=)"([^"]+)")?\]/g;
          let m;
          while ((m = attrRe.exec(part)) !== null) {
            const [, k, op, val] = m;
            const actual = el.getAttribute(k);
            if (actual === null) return false;
            if (op === '=' && actual !== val) return false;
            if (op === '^=' && !actual.startsWith(val)) return false;
            if (op === '*=' && !actual.includes(val)) return false;
            r = r.replace(m[0], '');
          }
          const idM = r.match(/#([\w-]+)/);
          if (idM) { if (el.id !== idM[1]) return false; r = r.replace(idM[0], ''); }
          for (const cm of [...r.matchAll(/\.([\w-]+)/g)]) {
            if (!el.classList.contains(cm[1])) return false;
            r = r.replace(cm[0], '');
          }
          const tagPart = r.trim();
          if (tagPart && el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
          return true;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) { if (cur.matches(sel)) return cur; cur = cur.parentElement; }
        return null;
      },
      querySelectorAll(sel) {
        const parts = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
        const result = [];
        const seen = new Set();
        const collectSingle = (rootNode, simpleSel) => {
          const list = [];
          const walk = (n) => {
            for (const c of n.children) { if (c.matches(simpleSel)) list.push(c); walk(c); }
          };
          walk(rootNode);
          return list;
        };
        for (const p of parts) {
          const chain = p.split(/\s+/).filter(Boolean);
          let curSet = [el];
          for (const step of chain) {
            const next = [];
            for (const node of curSet) next.push(...collectSingle(node, step));
            curSet = next;
          }
          for (const hit of curSet) {
            if (!seen.has(hit)) { seen.add(hit); result.push(hit); }
          }
        }
        return result;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getElementById(id) { return el.querySelector(`#${id}`); },
      setSelectionRange(start, end, dir = 'none') {
        el.selectionStart = Number(start);
        el.selectionEnd = Number(end);
        el.selectionDirection = String(dir || 'none');
      },
      focus(opts) {
        el._focusCalls.push(opts || null);
        const rn = el.getRootNode();
        if (rn && 'activeElement' in rn) rn.activeElement = el;
      },
      blur() {
        const rn = el.getRootNode();
        if (rn && rn.activeElement === el) rn.activeElement = null;
      },
      addEventListener(type, fn, capture) {
        const map = capture ? capListeners : listeners;
        if (!map.has(type)) map.set(type, new Set());
        map.get(type).add(fn);
      },
      removeEventListener(type, fn, capture) {
        (capture ? capListeners : listeners).get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const eventObj = {
          type: ev?.type || '',
          target: el,
          key: ev?.key || '',
          ctrlKey: Boolean(ev?.ctrlKey),
          metaKey: Boolean(ev?.metaKey),
          altKey: Boolean(ev?.altKey),
          shiftKey: Boolean(ev?.shiftKey),
          repeat: Boolean(ev?.repeat),
          button: ev?.button ?? 0,
          defaultPrevented: false,
          stopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.stopped = true; },
          stopImmediatePropagation() { this.stopped = true; }
        };
        for (const fn of (capListeners.get(eventObj.type) || [])) {
          fn(eventObj);
          if (eventObj.stopped) return !eventObj.defaultPrevented;
        }
        for (const fn of (listeners.get(eventObj.type) || [])) {
          fn(eventObj);
          if (eventObj.stopped) return !eventObj.defaultPrevented;
        }
        return !eventObj.defaultPrevented;
      },
      click() {
        if (el.disabled) return;
        const chain = [];
        let cur = el;
        while (cur) { chain.unshift(cur); cur = cur.parentElement || cur.host; }
        const ev = { type: 'click', target: el, detail: 1, composedPath: () => [...chain].reverse(), stopped: false, preventDefault() {}, stopPropagation() { this.stopped = true; } };
        for (const fn of (docListeners.get('click:capture') || [])) fn(ev);
        for (const node of chain) {
          for (const fn of (node._capListeners?.get('click') || [])) fn(ev);
          if (ev.stopped) return;
        }
        for (let i = chain.length - 1; i >= 0; i--) {
          for (const fn of (chain[i]._listeners?.get('click') || [])) fn(ev);
          if (ev.stopped) return;
        }
      },
      _listeners: listeners,
      _capListeners: capListeners
    };
    return el;
  }

  const htmlEl = mkEl('html');
  const head = mkEl('head');
  const body = mkEl('body');
  htmlEl.appendChild(head);
  htmlEl.appendChild(body);

  const doc = {
    documentElement: htmlEl,
    head,
    body,
    activeElement: null,
    visibilityState: 'visible',
    hidden: false,
    createElement: (tag) => { const n = mkEl(tag); n.ownerDocument = doc; return n; },
    createElementNS: (_ns, tag) => { const n = mkEl(tag); n.ownerDocument = doc; return n; },
    createDocumentFragment: () => {
      const f = mkEl('#fragment');
      f.nodeType = 11;
      f.ownerDocument = doc;
      return f;
    },
    getElementById: (id) => head.getElementById(id) || body.getElementById(id),
    querySelector: (sel) => body.querySelector(sel) || head.querySelector(sel),
    querySelectorAll: (sel) => [...head.querySelectorAll(sel), ...body.querySelectorAll(sel)],
    addEventListener(type, fn, capture) {
      const k = capture ? `${type}:capture` : type;
      if (!docListeners.has(k)) docListeners.set(k, new Set());
      docListeners.get(k).add(fn);
    },
    removeEventListener(type, fn, capture) {
      docListeners.get(capture ? `${type}:capture` : type)?.delete(fn);
    },
    dispatchDocEvent(type, ev = {}, capture = true) {
      const k = capture ? `${type}:capture` : type;
      const eventObj = {
        type,
        key: ev.key || '',
        ctrlKey: Boolean(ev.ctrlKey),
        metaKey: Boolean(ev.metaKey),
        altKey: Boolean(ev.altKey),
        shiftKey: Boolean(ev.shiftKey),
        repeat: Boolean(ev.repeat),
        target: ev.target || body,
        preventDefault() {},
        stopPropagation() {}
      };
      for (const fn of (docListeners.get(k) || [])) fn(eventObj);
    }
  };
  htmlEl.ownerDocument = doc;
  head.ownerDocument = doc;
  body.ownerDocument = doc;

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    getComputedStyle(node) {
      return {
        position: 'relative',
        backgroundColor: 'rgb(21, 21, 24)',
        color: 'rgb(236, 236, 239)',
        fontSize: '13px',
        fontWeight: '400',
        fontFamily: 'system-ui',
        getPropertyValue(prop) {
          return node?.style?.getPropertyValue?.(prop) || htmlEl.style.getPropertyValue(prop) || '';
        }
      };
    },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrame(id) {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    flushRaf() {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) item.cb(Date.now());
    },
    setTimeout,
    clearTimeout,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of (winListeners.get(ev?.type) || [])) fn(ev);
      return true;
    }
  };
  doc.defaultView = win;

  return { doc, win, htmlEl, head, body };
}

function makeSampleTokenData() {
  const today = '2026-12-24';
  return {
    revision: 'rev-r3',
    summary: {
      totalTokens: 150000,
      grandTotalTokens: 150000,
      inputTokens: 50000,
      cacheReadTokens: 80000,
      outputTokens: 20000,
      apiCostUSD: 1.2,
      sessionCount: 3,
      totalCalls: 12
    },
    dailyMap: {
      [today]: {
        total: 150000,
        tokens: 150000,
        input: 50000,
        cacheRead: 80000,
        output: 20000,
        costUSD: 1.2,
        sessions: 3,
        calls: 12
      }
    },
    crossSessionInsights: {
      sessionArchives: [
        {
          sessionId: 'sess-1',
          title: 'R3-11 Session',
          project: 'acv',
          date: today,
          updatedAt: Date.now(),
          totalTokens: 50000,
          inputTokens: 15000,
          cacheReadTokens: 25000,
          outputTokens: 10000,
          costUSD: 0.4,
          toolCount: 2,
          callCount: 4,
          durationMs: 10000,
          archived: false
        }
      ],
      topProjects: [{ name: 'acv', count: 3, tokens: 150000 }],
      topTools: [],
      topSkills: [],
      topCommands: []
    },
    recentRequestLogs: []
  };
}

test('R3-11: insights-and-views preserves native focus, textarea selectionStart/selectionEnd, and host conversation scrollTop across single and cross-fullpage switches', () => {
  const { doc, win, body } = createRichMockDom();

  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const pluginsBtn = doc.createElement('button');
  pluginsBtn.setAttribute('data-testid', 'plugins-button');
  pluginsBtn.textContent = 'Customizations';
  sidebar.appendChild(pluginsBtn);
  body.appendChild(sidebar);

  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.scrollHeight = 2400;
  convView.clientHeight = 760;
  convView.scrollTop = 540;
  const composer = doc.createElement('textarea');
  composer.id = 'native-composer';
  composer.value = 'Hello Antigravity context viewer';
  composer.setSelectionRange(6, 17, 'forward');
  convView.appendChild(composer);
  body.appendChild(convView);
  composer.focus();

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    tokenData: makeSampleTokenData()
  });
  ctrl.syncMount('zh-CN');

  ctrl.openContextDetails();
  const contextPage = doc.getElementById('ag-context-insights-page');
  assert.ok(contextPage && !contextPage.hidden);

  const innerBtn = doc.createElement('button');
  contextPage.appendChild(innerBtn);
  innerBtn.focus();
  assert.equal(doc.activeElement, innerBtn);
  convView.scrollTop = 0;

  ctrl.openProfileHome({ source: 'context-details' });
  const profilePage = doc.getElementById('ag-profile-home-page');
  assert.ok(profilePage && !profilePage.hidden);
  assert.equal(contextPage.hidden, true);

  const profileBtn = doc.createElement('button');
  profilePage.appendChild(profileBtn);
  profileBtn.focus();
  assert.equal(doc.activeElement, profileBtn);

  ctrl.openContextDetails();
  assert.equal(profilePage.hidden, true);
  assert.equal(contextPage.hidden, false);
  innerBtn.focus();

  ctrl.openProfileHome();
  assert.equal(contextPage.hidden, true);
  assert.equal(profilePage.hidden, false);
  profileBtn.focus();

  convView.scrollTop = 0;
  ctrl.closeProfileHome({ viaNativeNav: false });

  assert.equal(profilePage.hidden, true);
  assert.equal(contextPage.hidden, true);
  assert.equal(convView.scrollTop, 540);
  assert.equal(doc.activeElement, composer);
  assert.equal(composer.selectionStart, 6);
  assert.equal(composer.selectionEnd, 17);
  assert.deepEqual(composer._focusCalls[composer._focusCalls.length - 1], { preventScroll: true });

  convView.scrollTop = 0;
  win.flushRaf();
  assert.equal(convView.scrollTop, 540);

  convView.scrollTop = 810;
  composer.setSelectionRange(0, 5, 'none');
  composer.focus();
  ctrl.openProfileHome();
  const profileFocusEl = doc.createElement('button');
  profilePage.appendChild(profileFocusEl);
  profileFocusEl.focus();
  ctrl.openContextDetails();
  convView.scrollTop = 0;
  ctrl.closeContextDetails({ viaNativeNav: false });

  assert.equal(convView.scrollTop, 810);
  assert.equal(doc.activeElement, composer);
  assert.equal(composer.selectionStart, 0);
  assert.equal(composer.selectionEnd, 5);

  convView.scrollTop = 300;
  composer.setSelectionRange(1, 3);
  composer.focus();
  ctrl.openContextDetails();
  const otherBtn = doc.createElement('button');
  body.appendChild(otherBtn);
  otherBtn.focus();
  convView.scrollTop = 12;
  ctrl.closeContextDetails({ viaNativeNav: true });
  assert.equal(doc.activeElement, otherBtn);
  assert.equal(convView.scrollTop, 12);

  ctrl.destroy();
});

test('R3-12A: compact-right-pane filters pure modifier keys and repeat keydowns, skips healthy-mounted burst, and clears queued remountBurstTimers on reentry', () => {
  const { doc, body } = createRichMockDom();

  const overviewPanel = doc.createElement('div');
  overviewPanel.setAttribute('data-testid', 'overview-panel');
  const scrollContainer = doc.createElement('div');
  scrollContainer.className = 'overflow-y-auto';
  const actionsRow = doc.createElement('div');
  const reviewRow = doc.createElement('button');
  reviewRow.setAttribute('data-testid', 'overview-panel-row-review');
  actionsRow.appendChild(reviewRow);
  scrollContainer.appendChild(actionsRow);
  overviewPanel.appendChild(scrollContainer);
  body.appendChild(overviewPanel);

  const topbarParent = doc.createElement('div');
  body.appendChild(topbarParent);

  const ctxModel = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    sessionId: 'sess-r3-12a',
    usedTokens: 12000,
    limitTokens: 200000
  });
  const qModel = compactMod.buildCompactQuotaModel({ lang: 'zh-CN', theme: 'dark', windows: [] });

  const ctrl = compactMod.createCompactRightPaneController({ document: doc });
  const topbarCtrl = compactMod.createCompactTopbarController({
    document: doc,
    isRightPaneMounted: () => ctrl.getState().mounted
  });

  const mountRes = ctrl.render(ctxModel, qModel, { force: true });
  assert.equal(mountRes.mounted, true);
  topbarCtrl.render({ parent: topbarParent }, ctxModel, qModel);
  assert.equal(ctrl.getListenerStats().timerCount, 0);

  for (const modKey of ['Control', 'Meta', 'Alt', 'Shift', 'AltGraph']) {
    doc.dispatchDocEvent('keydown', { key: modKey, ctrlKey: modKey === 'Control', metaKey: modKey === 'Meta', altKey: modKey === 'Alt', shiftKey: modKey === 'Shift', repeat: false }, true);
    doc.dispatchDocEvent('keydown', { key: modKey, ctrlKey: true, repeat: true }, true);
  }
  assert.equal(ctrl.getListenerStats().timerCount, 0);

  doc.dispatchDocEvent('keydown', { key: 'k', ctrlKey: true, repeat: false }, true);
  doc.dispatchDocEvent('keydown', { key: 's', ctrlKey: true, repeat: false }, true);
  doc.dispatchDocEvent('keydown', { key: 'p', metaKey: true, repeat: false }, true);
  assert.equal(ctrl.getListenerStats().timerCount, 0);

  const hostEl = ctrl.getHostElement();
  assert.ok(hostEl);
  hostEl.remove();
  assert.equal(ctrl.getState().mounted, false);

  doc.dispatchDocEvent('keydown', { key: 'Control', ctrlKey: true, repeat: false }, true);
  doc.dispatchDocEvent('keydown', { key: 'Control', ctrlKey: true, repeat: true }, true);
  doc.dispatchDocEvent('keydown', { key: 'k', ctrlKey: true, repeat: true }, true);
  assert.equal(ctrl.getListenerStats().timerCount, 0);

  doc.dispatchDocEvent('keydown', { key: 'k', ctrlKey: true, repeat: false }, true);
  const afterOneBurst = ctrl.getListenerStats().timerCount;
  assert.ok(afterOneBurst > 0 && afterOneBurst <= 7);

  for (let i = 0; i < 10; i++) {
    ctrl.nudgeRemount();
  }
  const afterTenReentries = ctrl.getListenerStats().timerCount;
  assert.equal(afterTenReentries, afterOneBurst);
  assert.ok(afterTenReentries <= 7);

  topbarCtrl.dispose();
  ctrl.dispose();
  assert.equal(ctrl.getListenerStats().timerCount, 0);
});

test('R3-12B (unit): aux-file-tabs persists scroll/selection across tabs, saves in-place without recreating textarea, isolates background save, and uses sibling button for close with keyboard support', async () => {
  const { doc, win, body } = createRichMockDom();

  const shell = doc.createElement('div');
  shell.setAttribute('data-side-panel-open', 'true');
  const scope = doc.createElement('div');
  scope.setAttribute('data-side-panel-focus-scope', 'true');
  const stripEl = doc.createElement('div');
  stripEl.setAttribute('data-side-panel-strip', 'true');
  const tabsScroll = doc.createElement('div');
  tabsScroll.className = 'tabs-scroll';
  const nativeWrap = doc.createElement('div');
  nativeWrap.className = 'agy-aux-tab';
  const nativeBtn = doc.createElement('button');
  nativeBtn.type = 'button';
  nativeBtn.setAttribute('data-tab-id', 'native-1');
  nativeWrap.appendChild(nativeBtn);
  tabsScroll.appendChild(nativeWrap);
  stripEl.appendChild(tabsScroll);
  const bodyEl = doc.createElement('div');
  bodyEl.setAttribute('data-side-panel-body', 'true');
  const nativeBody = doc.createElement('div');
  nativeBody.id = 'native-view';
  bodyEl.appendChild(nativeBody);
  scope.appendChild(stripEl);
  scope.appendChild(bodyEl);
  shell.appendChild(scope);
  body.appendChild(shell);

  const fileStore = {
    'D:/ws/alpha.js': {
      ok: true,
      realPath: 'D:/ws/alpha.js',
      name: 'alpha.js',
      ext: '.js',
      content: 'const a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;\n',
      mtimeMs: 1000,
      sizeBytes: 52,
      isBinary: false,
      editable: true
    },
    'D:/ws/beta.js': {
      ok: true,
      realPath: 'D:/ws/beta.js',
      name: 'beta.js',
      ext: '.js',
      content: 'export function beta() {\n  return 42;\n}\n',
      mtimeMs: 2000,
      sizeBytes: 40,
      isBinary: false,
      editable: true
    }
  };

  const pendingWrites = new Map();
  const ctrl = auxFileTabsMod.createAuxFileTabsController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    onReadFile: async ({ path: p }) => ({ ...fileStore[p] }),
    onWriteFile: ({ path: p, content }) => new Promise((resolve) => {
      pendingWrites.set(p, () => {
        fileStore[p].content = content;
        fileStore[p].mtimeMs += 1000;
        resolve({ ok: true, mtimeMs: fileStore[p].mtimeMs, sizeBytes: content.length });
      });
    })
  });

  const openA = await ctrl.openFile('D:/ws/alpha.js');
  assert.equal(openA.ok, true);
  const sr = ctrl.getBodyHost().shadowRoot;
  const taA1 = sr.querySelector('[data-testid="ag-aux-text-editor"]');
  assert.ok(taA1);
  taA1.focus();
  taA1.scrollTop = 180;
  taA1.scrollLeft = 24;
  taA1.setSelectionRange(6, 12, 'forward');
  taA1.dispatchEvent({ type: 'scroll' });
  taA1.dispatchEvent({ type: 'keyup' });

  taA1.value = `${taA1.value}const e = 5;\n`;
  taA1.setSelectionRange(10, 18, 'forward');
  taA1.scrollTop = 210;
  taA1.scrollLeft = 32;
  taA1.dispatchEvent({ type: 'input' });

  const saveBtnBefore = sr.querySelector('[data-testid="ag-aux-save-file"]');
  assert.equal(saveBtnBefore.disabled, false);
  const titleElA = stripEl.querySelector(`[data-ag-aux-tab-id="${openA.tabId}"] [data-ag-aux-file-title="true"]`);
  assert.equal(titleElA.textContent, '● alpha.js');

  taA1.dispatchEvent({ type: 'keydown', key: 's', ctrlKey: true });
  const taDuringSave = sr.querySelector('[data-testid="ag-aux-text-editor"]');
  assert.strictEqual(taDuringSave, taA1);
  assert.equal(sr.activeElement, taA1);
  assert.equal(saveBtnBefore.disabled, true);
  assert.equal(saveBtnBefore.textContent, '保存中…');

  pendingWrites.get('D:/ws/alpha.js')();
  pendingWrites.delete('D:/ws/alpha.js');
  await new Promise((r) => setImmediate(r));

  const taAfterSave = sr.querySelector('[data-testid="ag-aux-text-editor"]');
  assert.strictEqual(taAfterSave, taA1);
  assert.equal(sr.activeElement, taA1);
  assert.equal(taAfterSave.scrollTop, 210);
  assert.equal(taAfterSave.scrollLeft, 32);
  assert.equal(taAfterSave.selectionStart, 10);
  assert.equal(taAfterSave.selectionEnd, 18);
  assert.equal(saveBtnBefore.disabled, true);
  assert.equal(saveBtnBefore.textContent, '保存');
  assert.equal(titleElA.textContent, 'alpha.js');

  const openB = await ctrl.openFile('D:/ws/beta.js');
  assert.equal(openB.ok, true);
  const taB1 = sr.querySelector('[data-testid="ag-aux-text-editor"]');
  assert.ok(taB1);
  taB1.scrollTop = 95;
  taB1.scrollLeft = 12;
  taB1.setSelectionRange(7, 15, 'none');
  taB1.dispatchEvent({ type: 'scroll' });
  taB1.dispatchEvent({ type: 'mouseup' });

  ctrl.activateTab(openA.tabId);
  const taARestored = sr.querySelector('[data-testid="ag-aux-text-editor"]');
  assert.equal(taARestored.scrollTop, 210);
  assert.equal(taARestored.scrollLeft, 32);
  assert.equal(taARestored.selectionStart, 10);
  assert.equal(taARestored.selectionEnd, 18);

  taARestored.value = `${taARestored.value}const f = 6;\n`;
  taARestored.dispatchEvent({ type: 'input' });
  taARestored.dispatchEvent({ type: 'keydown', key: 's', ctrlKey: true });
  assert.equal(pendingWrites.has('D:/ws/alpha.js'), true);

  ctrl.activateTab(openB.tabId);
  const taBRestored = sr.querySelector('[data-testid="ag-aux-text-editor"]');
  assert.equal(taBRestored.scrollTop, 95);
  assert.equal(taBRestored.scrollLeft, 12);
  assert.equal(taBRestored.selectionStart, 7);
  assert.equal(taBRestored.selectionEnd, 15);
  taBRestored.focus();
  taBRestored.scrollTop = 140;
  taBRestored.setSelectionRange(3, 8);
  taBRestored.dispatchEvent({ type: 'scroll' });

  pendingWrites.get('D:/ws/alpha.js')();
  pendingWrites.delete('D:/ws/alpha.js');
  await new Promise((r) => setImmediate(r));

  const taBAfterBgSave = sr.querySelector('[data-testid="ag-aux-text-editor"]');
  assert.strictEqual(taBAfterBgSave, taBRestored);
  assert.equal(sr.activeElement, taBRestored);
  assert.equal(taBAfterBgSave.scrollTop, 140);
  assert.equal(taBAfterBgSave.selectionStart, 3);
  assert.equal(taBAfterBgSave.selectionEnd, 8);
  const titleElAAfterBg = stripEl.querySelector(`[data-ag-aux-tab-id="${openA.tabId}"] [data-ag-aux-file-title="true"]`);
  assert.equal(titleElAAfterBg.textContent, 'alpha.js');

  const wrapA = stripEl.querySelector(`[data-ag-aux-tab-id="${openA.tabId}"]`);
  const activateBtnA = wrapA.querySelector('[data-ag-aux-file-tab="true"]');
  const closeBtnA = wrapA.querySelector(`[data-ag-aux-file-close="${openA.tabId}"]`);
  assert.equal(activateBtnA.tagName, 'BUTTON');
  assert.equal(activateBtnA.type, 'button');
  assert.equal(activateBtnA.tabIndex, -1, 'inactive tab uses roving focus');
  const activateBtnB = stripEl.querySelector(`[data-ag-aux-tab-id="${openB.tabId}"] [data-ag-aux-file-tab="true"]`);
  assert.equal(activateBtnB.tabIndex, 0, 'active tab is the single tab stop');
  assert.equal(closeBtnA.tagName, 'BUTTON');
  assert.equal(closeBtnA.type, 'button');
  assert.equal(closeBtnA.tabIndex, 0);
  assert.equal(activateBtnA.contains(closeBtnA), false);
  assert.strictEqual(activateBtnA.parentElement, wrapA);
  assert.strictEqual(closeBtnA.parentElement, wrapA);

  const stripStyle = doc.getElementById('ag-aux-file-tabs-strip-style');
  assert.ok(stripStyle);
  assert.match(stripStyle.textContent, /\.ag-aux-file-tab-activate:focus-visible/);
  assert.match(stripStyle.textContent, /\.ag-aux-file-tab-activate:active/);
  assert.match(stripStyle.textContent, /\.ag-aux-file-tab-close:focus-visible/);
  assert.match(stripStyle.textContent, /\.ag-aux-file-tab-close:active/);

  activateBtnA.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(ctrl.getActiveTabId(), openA.tabId);

  const closeBtnB = stripEl.querySelector(`[data-ag-aux-file-close="${openB.tabId}"]`);
  closeBtnB.dispatchEvent({ type: 'keydown', key: ' ' });
  assert.equal(ctrl.getTabs().some((t) => t.id === openB.tabId), false);
  assert.equal(ctrl.getTabs().length, 1);

  ctrl.dispose();
});

test('R3-12B (Chromium): real browser verifies sibling close button keyboard Tab/Enter/Space accessibility and Ctrl+S focus/scroll preservation', (t) => {
  const browser = [
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ].find((p) => p && fs.existsSync(p));
  if (!browser) {
    t.skip('No Chromium/Edge executable available');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r3-12b-dom-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const htmlFile = path.join(tmp, 'r3-12b.html');
  const modUrl = pathToFileURL(path.join(ROOT_DIR, 'src/renderer/aux-file-tabs.js')).href;

  fs.writeFileSync(htmlFile, `<!doctype html><meta charset="utf-8">
    <div data-side-panel-open="true">
      <div data-side-panel-focus-scope="true">
        <div data-side-panel-strip="true" id="strip" style="width:520px;height:40px;display:flex;align-items:center;">
          <div class="tabs-scroll" id="tabs-scroll" style="display:flex;gap:4px;">
            <div class="agy-aux-tab"><button type="button" data-tab-id="native-1">Native</button></div>
            <button type="button" data-testid="side-panel-new-tab-button">+</button>
          </div>
        </div>
        <div data-side-panel-body="true" id="body" style="position:relative;width:520px;height:260px;">
          <div id="native-body">Native</div>
        </div>
      </div>
    </div>
    <script src="${modUrl}"></script>
    <script>
      (async () => {
        const assert = (ok, m) => { if (!ok) throw new Error(m); };
        const longLines = Array.from({ length: 80 }, (_, i) => 'line-' + (i + 1) + ' ' + 'x'.repeat(60)).join('\\n');
        const files = {
          'D:/ws/one.js': { ok: true, realPath: 'D:/ws/one.js', name: 'one.js', ext: '.js', content: longLines, mtimeMs: 1000, sizeBytes: longLines.length, isBinary: false, editable: true },
          'D:/ws/two.js': { ok: true, realPath: 'D:/ws/two.js', name: 'two.js', ext: '.js', content: 'two\\n'.repeat(60), mtimeMs: 2000, sizeBytes: 240, isBinary: false, editable: true }
        };
        const ctrl = AGAuxFileTabs.createAuxFileTabsController({
          document, window, lang: 'en',
          onReadFile: async ({ path }) => ({ ...files[path] }),
          onWriteFile: async ({ path, content }) => {
            await new Promise((r) => setTimeout(r, 25));
            files[path].content = content;
            files[path].mtimeMs += 500;
            return { ok: true, mtimeMs: files[path].mtimeMs, sizeBytes: content.length };
          }
        });

        const r1 = await ctrl.openFile('D:/ws/one.js');
        const r2 = await ctrl.openFile('D:/ws/two.js');
        ctrl.activateTab(r1.tabId);

        const sr = ctrl.getBodyHost().shadowRoot;
        const ta1 = sr.querySelector('[data-testid="ag-aux-text-editor"]');
        ta1.focus();
        ta1.scrollTop = 260;
        ta1.setSelectionRange(25, 40);
        ta1.dispatchEvent(new Event('scroll'));
        ta1.value = ta1.value + '\\n// tail';
        ta1.setSelectionRange(30, 45);
        ta1.scrollTop = 260;
        ta1.dispatchEvent(new Event('input'));

        ta1.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 60));

        const ta1AfterSave = sr.querySelector('[data-testid="ag-aux-text-editor"]');
        assert(ta1AfterSave === ta1, 'Ctrl+S must not recreate textarea');
        assert(sr.activeElement === ta1, 'Ctrl+S must keep textarea focused');
        assert(Math.abs(ta1.scrollTop - 260) <= 2, 'Ctrl+S scrollTop drifted: ' + ta1.scrollTop);
        assert(ta1.selectionStart === 30 && ta1.selectionEnd === 45, 'Ctrl+S selection drifted');

        ctrl.activateTab(r2.tabId);
        ctrl.activateTab(r1.tabId);
        await new Promise((r) => setTimeout(r, 50));
        const ta1Back = sr.querySelector('[data-testid="ag-aux-text-editor"]');
        assert(Math.abs(ta1Back.scrollTop - 260) <= 2, 'Tab switch back scrollTop mismatch: ' + ta1Back.scrollTop);
        assert(ta1Back.selectionStart === 30 && ta1Back.selectionEnd === 45, 'Tab switch back selection mismatch');

        const wrap2 = document.querySelector('[data-ag-aux-tab-id="' + r2.tabId + '"]');
        const act2 = wrap2.querySelector('[data-ag-aux-file-tab="true"]');
        let close2 = wrap2.querySelector('[data-ag-aux-file-close="' + r2.tabId + '"]');
        assert(act2.tagName === 'BUTTON' && close2.tagName === 'BUTTON', 'both controls must be native buttons');
        assert(!act2.contains(close2) && act2.parentElement === close2.parentElement, 'close button must be sibling of activate button');
        const act1 = document.querySelector('[data-ag-aux-tab-id="' + r1.tabId + '"] [data-ag-aux-file-tab="true"]');
        assert(close2.tabIndex === 0 && act2.tabIndex === -1 && act1.tabIndex === 0, 'close buttons stay tabbable while activators use roving focus');
        act1.focus();
        act1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        const newAct2 = document.querySelector('[data-ag-aux-tab-id="' + r2.tabId + '"] [data-ag-aux-file-tab="true"]');
        assert(ctrl.getActiveTabId() === r2.tabId && newAct2.tabIndex === 0 && document.activeElement === newAct2, 'ArrowRight must activate and focus the next tab');
        close2 = document.querySelector('[data-ag-aux-file-close="' + r2.tabId + '"]');
        close2.focus();
        assert(document.activeElement === close2, 'close button must receive focus');
        close2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        assert(ctrl.getTabs().length === 1, 'Enter on close button must close tab');

        ctrl.dispose();
        document.body.textContent = 'PASS';
      })().catch((e) => { document.body.textContent = 'ERR:' + (e.stack || e); });
    </script>`, 'utf8');

  const dom = execFileSync(browser, [
    '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
    '--user-data-dir=' + path.join(tmp, 'prof'), '--virtual-time-budget=3000',
    '--dump-dom', pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const body = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.equal(body, 'PASS');
});
