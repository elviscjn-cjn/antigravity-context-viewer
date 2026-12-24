'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const quickPinMod = require('../src/renderer/sidebar-quick-pin.js');
const sidebarStatusMod = require('../src/renderer/sidebar-status.js');
const statusPillMod = require('../src/renderer/status-pill.js');

function createHarness() {
  let nowMs = 1000;
  let nextTimerId = 1;
  const timerQueue = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const dispatchedWinEvents = [];
  const stats = {
    querySelectorAllCalls: 0,
    getComputedStyleCalls: 0,
    timersScheduled: 0,
    timersCleared: 0
  };

  function makeEl(tag, ownerDoc) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      ownerDocument: ownerDoc,
      parentElement: null,
      parentNode: null,
      children,
      style: {
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; },
        removeProperty(k) { delete this[k]; }
      },
      dataset: {},
      hidden: false,
      disabled: false,
      tabIndex: -1,
      type: '',
      title: '',
      scrollLeft: 0,
      scrollWidth: 300,
      clientWidth: 180,
      shadowRoot: null,
      _innerHTML: '',
      _textContent: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const prev = attrs.get('id');
        if (prev && ownerDoc._byId.get(prev) === el) ownerDoc._byId.delete(prev);
        attrs.set('id', String(v || ''));
        if (v) ownerDoc._byId.set(String(v), el);
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); }
      },
      get innerHTML() { return el._innerHTML; },
      set innerHTML(v) {
        el._innerHTML = String(v ?? '');
        children.length = 0;
        el._textContent = '';
      },
      get textContent() {
        if (children.length === 0) return el._textContent;
        return el._textContent + children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el._textContent = String(v ?? '');
        children.length = 0;
      },
      get firstChild() { return children[0] || null; },
      get firstElementChild() { return children[0] || null; },
      get childElementCount() { return children.length; },
      get nextElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === ownerDoc.body || cur === ownerDoc.head || cur === ownerDoc.documentElement) return true;
          if (cur.host) cur = cur.host;
          else cur = cur.parentElement;
        }
        return false;
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id' && val) ownerDoc._byId.set(val, el);
        if (key === 'class') el.className = val;
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      attachShadow() {
        const sr = makeEl('#shadow-root', ownerDoc);
        sr.host = el;
        sr.activeElement = null;
        el.shadowRoot = sr;
        return sr;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      replaceChildren(...nodes) {
        for (const ch of children.slice()) ch.remove();
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentElement) {
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
        }
        el.parentElement = null;
        el.parentNode = null;
      },
      contains(node) {
        if (!node) return false;
        if (node === el) return true;
        return children.some((c) => c.contains?.(node));
      },
      matches(sel) {
        return String(sel || '').split(',').some((raw) => {
          const s = raw.trim();
          if (!s) return false;
          if (s.startsWith('#')) return el.id === s.slice(1);
          if (s.startsWith('.')) return classes.has(s.slice(1));
          const notRe = /:not\(\[([^=\]]+)(?:="([^"]*)")?\]\)/g;
          let clean = s;
          const negChecks = [];
          let nm;
          while ((nm = notRe.exec(s)) !== null) {
            negChecks.push([nm[1], nm[2]]);
          }
          clean = clean.replace(notRe, '');
          for (const [nk, nv] of negChecks) {
            const matchedNeg = nv === undefined ? attrs.has(nk) : attrs.get(nk) === nv;
            if (matchedNeg) return false;
          }
          const tagAndRest = clean.match(/^([a-zA-Z0-9_-]+)?((?:\[[^\]]+\])+)$/);
          if (tagAndRest) {
            if (tagAndRest[1] && el.tagName !== tagAndRest[1].toUpperCase()) return false;
            const attrParts = tagAndRest[2].match(/\[[^\]]+\]/g) || [];
            return attrParts.every((part) => {
              const inner = part.slice(1, -1);
              const eq = inner.indexOf('=');
              if (eq === -1) return attrs.has(inner);
              const k = inner.slice(0, eq).trim();
              const v = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
              return attrs.get(k) === v;
            });
          }
          return el.tagName === clean.toUpperCase();
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (cur.matches?.(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (ch.matches?.(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const eventObj = ev || {};
        if (!eventObj.target) eventObj.target = el;
        let stopped = false;
        const origStop = eventObj.stopPropagation;
        eventObj.stopPropagation = () => {
          stopped = true;
          if (typeof origStop === 'function') origStop();
        };
        eventObj.stopImmediatePropagation = () => {
          stopped = true;
        };
        if (typeof eventObj.preventDefault !== 'function') {
          eventObj.preventDefault = () => { eventObj.defaultPrevented = true; };
        }
        let cur = el;
        while (cur) {
          const set = cur._listeners?.get(eventObj.type);
          if (set) {
            for (const fn of Array.from(set)) fn(eventObj);
          }
          if (stopped) break;
          cur = cur.parentElement;
        }
        return true;
      },
      click() {
        el.dispatchEvent({ type: 'click', target: el });
      },
      focus() {
        let rootCur = el;
        let shadowOwner = null;
        while (rootCur) {
          if (rootCur.tagName === '#SHADOW-ROOT') {
            shadowOwner = rootCur;
            break;
          }
          rootCur = rootCur.parentElement;
        }
        if (shadowOwner) {
          shadowOwner.activeElement = el;
          ownerDoc.activeElement = shadowOwner.host || el;
        } else {
          ownerDoc.activeElement = el;
        }
      },
      scrollIntoView() {},
      getBoundingClientRect() {
        return { left: 160, top: 48, bottom: 72, right: 260, width: 100, height: 24 };
      },
      _listeners: listeners
    };
    return el;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    _byId: new Map(),
    createElement(tag) { return makeEl(tag, doc); },
    getElementById(id) { return doc._byId.get(id) || null; },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) {
      stats.querySelectorAllCalls += 1;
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
      const eventObj = ev || {};
      if (typeof eventObj.preventDefault !== 'function') {
        eventObj.preventDefault = () => { eventObj.defaultPrevented = true; };
      }
      if (typeof eventObj.stopPropagation !== 'function') {
        eventObj.stopPropagation = () => { eventObj.propagationStopped = true; };
      }
      const set = docListeners.get(eventObj.type);
      if (set) {
        for (const fn of Array.from(set)) fn(eventObj);
      }
      return true;
    }
  };

  doc.documentElement = makeEl('html', doc);
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class MockMutationObserver {
    constructor(cb) { this._cb = cb; this.disconnected = false; }
    observe() {}
    disconnect() { this.disconnected = true; }
  }

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    screenX: 0,
    screenY: 0,
    location: { pathname: '/c/sess-1' },
    MutationObserver: MockMutationObserver,
    matchMedia: () => ({ matches: false }),
    getComputedStyle(el) {
      stats.getComputedStyleCalls += 1;
      return {
        display: el?.style?.display || 'inline-flex',
        visibility: el?.style?.visibility || 'visible',
        opacity: el?.style?.opacity || '1'
      };
    },
    setTimeout(cb, ms) {
      stats.timersScheduled += 1;
      const id = nextTimerId++;
      timerQueue.set(id, { cb, at: nowMs + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) {
      if (timerQueue.delete(id)) stats.timersCleared += 1;
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const eventObj = ev || {};
      dispatchedWinEvents.push(eventObj);
      const set = winListeners.get(eventObj.type);
      if (set) {
        for (const fn of Array.from(set)) fn(eventObj);
      }
      return true;
    }
  };
  doc.defaultView = win;

  function stepTimers(deltaMs) {
    const target = nowMs + deltaMs;
    while (true) {
      let nextId = null;
      let nextAt = Infinity;
      for (const [id, entry] of timerQueue.entries()) {
        if (entry.at <= target && entry.at < nextAt) {
          nextAt = entry.at;
          nextId = id;
        }
      }
      if (nextId === null) break;
      nowMs = nextAt;
      const item = timerQueue.get(nextId);
      timerQueue.delete(nextId);
      item.cb();
    }
    nowMs = target;
  }

  return {
    doc,
    win,
    timerQueue,
    winListeners,
    docListeners,
    dispatchedWinEvents,
    stats,
    stepTimers
  };
}

function buildRow(doc, id, title, pinned = false) {
  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', id);
  row.setAttribute('data-pinned', pinned ? 'true' : 'false');

  const titleWrap = doc.createElement('div');
  titleWrap.className = 'min-w-0 flex items-center';
  const titleSpan = doc.createElement('span');
  titleSpan.setAttribute('data-testid', 'conversation-title');
  titleSpan.className = 'truncate';
  titleSpan.textContent = title;
  titleWrap.appendChild(titleSpan);
  row.appendChild(titleWrap);

  const actions = doc.createElement('div');
  actions.className = 'agy-row-actions';
  const kebab = doc.createElement('button');
  kebab.setAttribute('data-testid', 'conversation-kebab');
  actions.appendChild(kebab);
  row.appendChild(actions);

  return { row, actions, kebab };
}

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); }
  };
}

test('R5-03a: Kebab 回退保留单条托管轮询链，命中即停防退场菜单二次反转，重入与 dispose 立即清理定时器', () => {
  const h = createHarness();
  const r1 = buildRow(h.doc, 'conv-kebab-1', '异步菜单会话 1', false);
  const r2 = buildRow(h.doc, 'conv-kebab-2', '异步菜单会话 2', false);
  h.doc.body.appendChild(r1.row);
  h.doc.body.appendChild(r2.row);

  let menuClickCount = 0;
  let lingeringMenuItem = null;
  r1.kebab.addEventListener('click', () => {
    h.win.setTimeout(() => {
      lingeringMenuItem = h.doc.createElement('div');
      lingeringMenuItem.setAttribute('data-testid', 'conversation-pin-menu-item');
      lingeringMenuItem.addEventListener('click', () => {
        menuClickCount += 1;
        const nextPinned = r1.row.getAttribute('data-pinned') !== 'true';
        r1.row.setAttribute('data-pinned', nextPinned ? 'true' : 'false');
      });
      h.doc.body.appendChild(lingeringMenuItem);
    }, 15);
  });

  const ctrl = quickPinMod.createSidebarQuickPinController({
    document: h.doc,
    window: h.win,
    debounceMs: 0
  });
  ctrl.start();

  const pinBtn1 = r1.actions.querySelector('button[data-ag-quick-pin="true"]');
  assert.ok(pinBtn1);
  pinBtn1.click();

  assert.equal(h.timerQueue.size, 3);
  h.stepTimers(15);
  assert.ok(lingeringMenuItem && lingeringMenuItem.isConnected);
  assert.equal(menuClickCount, 0);

  h.stepTimers(15);
  assert.equal(menuClickCount, 1);
  assert.equal(r1.row.getAttribute('data-pinned'), 'true');

  h.stepTimers(500);
  assert.equal(menuClickCount, 1);
  assert.equal(r1.row.getAttribute('data-pinned'), 'true');
  assert.equal(h.timerQueue.size, 0);

  lingeringMenuItem.remove();

  let secondMenuClicks = 0;
  r2.kebab.addEventListener('click', () => {});
  const pinBtn2 = r2.actions.querySelector('button[data-ag-quick-pin="true"]');
  pinBtn2.click();
  assert.equal(h.timerQueue.size, 2);

  pinBtn2.click();
  assert.equal(h.timerQueue.size, 2);

  const lateMenuItem = h.doc.createElement('div');
  lateMenuItem.setAttribute('data-testid', 'conversation-pin-menu-item');
  lateMenuItem.addEventListener('click', () => { secondMenuClicks += 1; });
  h.doc.body.appendChild(lateMenuItem);

  ctrl.dispose();
  assert.equal(h.timerQueue.size, 0);
  h.stepTimers(300);
  assert.equal(secondMenuClicks, 0);
});

test('R5-03b: sidebar-quick-pin 与 sidebar-status 移除全局 pointermove 扫描，改由修饰键 keyup 及 window blur/focus 单次自愈', () => {
  const h = createHarness();
  const badge = h.doc.createElement('span');
  badge.setAttribute('data-testid', 'sidebar-row-shortcut-badge');
  badge.className = 'agy-row-shortcut-badge';
  badge.textContent = 'Ctrl+1';
  h.doc.body.appendChild(badge);

  const quickPinCtrl = quickPinMod.createSidebarQuickPinController({
    document: h.doc,
    window: h.win
  });
  quickPinCtrl.start();

  assert.equal(h.winListeners.get('pointermove')?.size || 0, 0);
  assert.equal(h.winListeners.get('mousedown')?.size || 0, 0);
  assert.equal(h.winListeners.get('keyup')?.size || 0, 1);
  assert.equal(h.winListeners.get('blur')?.size || 0, 1);
  assert.equal(h.winListeners.get('focus')?.size || 0, 1);

  const qsaBeforeMove = h.stats.querySelectorAllCalls;
  const gcsBeforeMove = h.stats.getComputedStyleCalls;
  for (let i = 0; i < 50; i += 1) {
    h.win.dispatchEvent({ type: 'pointermove', ctrlKey: false, metaKey: false });
  }
  assert.equal(h.stats.querySelectorAllCalls, qsaBeforeMove);
  assert.equal(h.stats.getComputedStyleCalls, gcsBeforeMove);
  assert.equal(h.dispatchedWinEvents.filter((e) => e.type === 'keyup').length, 0);

  h.win.dispatchEvent({ type: 'keyup', key: 'a', code: 'KeyA', ctrlKey: false, metaKey: false });
  assert.equal(h.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length, 0);

  h.win.dispatchEvent({ type: 'keyup', key: 'Control', code: 'ControlRight', ctrlKey: false, metaKey: false });
  assert.equal(h.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length, 1);

  h.win.dispatchEvent({ type: 'blur' });
  assert.equal(h.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length, 2);

  h.win.dispatchEvent({ type: 'focus' });
  assert.equal(h.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length, 3);

  badge.hidden = true;
  h.win.dispatchEvent({ type: 'blur' });
  h.win.dispatchEvent({ type: 'focus' });
  assert.equal(h.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length, 3);

  quickPinCtrl.dispose();
  assert.equal(h.winListeners.get('keyup')?.size || 0, 0);
  assert.equal(h.winListeners.get('blur')?.size || 0, 0);
  assert.equal(h.winListeners.get('focus')?.size || 0, 0);

  const h2 = createHarness();
  const badge2 = h2.doc.createElement('span');
  badge2.setAttribute('data-testid', 'sidebar-row-shortcut-badge');
  h2.doc.body.appendChild(badge2);
  const statusCtrl = sidebarStatusMod.createSidebarStatusController({
    document: h2.doc,
    window: h2.win,
    storage: createMemoryStorage()
  });
  statusCtrl.start();

  assert.equal(h2.winListeners.get('pointermove')?.size || 0, 0);
  assert.equal(h2.winListeners.get('mousedown')?.size || 0, 0);
  assert.equal(h2.winListeners.get('keyup')?.size || 0, 1);
  assert.equal(h2.winListeners.get('blur')?.size || 0, 1);
  assert.equal(h2.winListeners.get('focus')?.size || 0, 1);

  const qsaBeforeStatusMove = h2.stats.querySelectorAllCalls;
  for (let i = 0; i < 30; i += 1) {
    h2.win.dispatchEvent({ type: 'pointermove', ctrlKey: false, metaKey: false });
  }
  assert.equal(h2.stats.querySelectorAllCalls, qsaBeforeStatusMove);

  h2.win.dispatchEvent({ type: 'keyup', key: 'Meta', code: 'MetaLeft', ctrlKey: false, metaKey: false });
  assert.equal(h2.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length, 1);

  h2.win.dispatchEvent({ type: 'blur' });
  assert.equal(h2.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length, 2);

  h2.win.dispatchEvent({ type: 'focus' });
  assert.equal(h2.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length, 3);

  statusCtrl.dispose();
  assert.equal(h2.winListeners.get('keyup')?.size || 0, 0);
  assert.equal(h2.winListeners.get('blur')?.size || 0, 0);
  assert.equal(h2.winListeners.get('focus')?.size || 0, 0);

  const qpSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-quick-pin.js'), 'utf8');
  const ssSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-status.js'), 'utf8');
  assert.equal(qpSrc.includes('pointermove'), false);
  assert.equal(ssSrc.includes('pointermove'), false);
});

test('R5-04a: status-pill 规范菜单 ARIA 角色、打开聚焦当前激活项、全键盘循环导航、Tab/Escape 收起及切会话自动关菜单', () => {
  const h = createHarness();
  const ctrl = statusPillMod.createSessionStatusPillController({
    document: h.doc,
    window: h.win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN'
  });
  h.doc.body.appendChild(ctrl.host);
  ctrl.sync({ sessionId: 'sess-alpha', status: 'in_review', theme: 'dark', langPref: 'zh', pluginLang: 'zh-CN' });

  const caretBtn = ctrl.host.shadowRoot.querySelector('#ag-status-pill-caret-btn');
  ctrl.openMenu({ triggerEl: caretBtn });
  assert.equal(ctrl.getState().menuOpen, true);

  const menuSr = ctrl.getMenuHost().shadowRoot;
  const menuCard = menuSr.querySelector('.ag-sp-menu');
  const listEl = menuSr.querySelector('.ag-sp-list');
  const statusItems = menuSr.querySelectorAll('.ag-sp-item');
  const sepEl = menuSr.querySelector('.ag-sp-sep');
  const autoBtn = menuSr.querySelector('#ag-sp-auto-btn');
  const clearBtn = menuSr.querySelector('#ag-sp-clear-btn');
  const archBtn = menuSr.querySelector('#ag-sp-archive-btn');

  assert.equal(menuCard.getAttribute('role'), 'menu');
  assert.equal(listEl.getAttribute('role'), 'group');
  assert.equal(sepEl.getAttribute('role'), 'separator');
  assert.equal(statusItems.length, 9);
  for (const item of statusItems) {
    assert.equal(item.getAttribute('role'), 'menuitemradio');
    const expectedChecked = item.getAttribute('data-status') === 'in_review' ? 'true' : 'false';
    assert.equal(item.getAttribute('aria-checked'), expectedChecked);
  }
  assert.equal(autoBtn.getAttribute('role'), 'menuitemcheckbox');
  assert.equal(clearBtn.getAttribute('role'), 'menuitem');
  assert.equal(archBtn.getAttribute('role'), 'menuitem');

  assert.equal(menuSr.activeElement, statusItems[3]);

  h.doc.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(menuSr.activeElement, statusItems[4]);

  h.doc.dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  assert.equal(menuSr.activeElement, statusItems[3]);

  h.doc.dispatchEvent({ type: 'keydown', key: 'End' });
  assert.equal(menuSr.activeElement, archBtn);

  h.doc.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(menuSr.activeElement, statusItems[0]);

  h.doc.dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  assert.equal(menuSr.activeElement, archBtn);

  h.doc.dispatchEvent({ type: 'keydown', key: 'Home' });
  assert.equal(menuSr.activeElement, statusItems[0]);

  const tabEv = { type: 'keydown', key: 'Tab' };
  h.doc.dispatchEvent(tabEv);
  assert.equal(tabEv.defaultPrevented, true);
  assert.equal(ctrl.getState().menuOpen, false);
  assert.equal(ctrl.host.shadowRoot.activeElement, caretBtn);

  ctrl.sync({ sessionId: 'sess-alpha', status: 'none' });
  ctrl.openMenu({ triggerEl: caretBtn });
  assert.equal(menuSr.activeElement, statusItems[0]);
  assert.equal(clearBtn.disabled, true);
  assert.equal(clearBtn.getAttribute('aria-disabled'), 'true');

  h.doc.dispatchEvent({ type: 'keydown', key: 'End' });
  assert.equal(menuSr.activeElement, archBtn);
  h.doc.dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  assert.equal(menuSr.activeElement, autoBtn);
  h.doc.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(menuSr.activeElement, archBtn);

  ctrl.sync({ sessionId: 'sess-alpha', status: 'todo' });
  assert.equal(ctrl.getState().menuOpen, true);

  ctrl.sync({ sessionId: 'sess-beta', status: 'completed' });
  assert.equal(ctrl.getState().menuOpen, false);
  assert.equal(ctrl.getState().sessionId, 'sess-beta');
  assert.equal(ctrl.getState().status, 'completed');

  ctrl.openMenu({ triggerEl: caretBtn });
  assert.equal(ctrl.getState().menuOpen, true);
  h.doc.hidden = true;
  h.doc.visibilityState = 'hidden';
  ctrl.sync({ sessionId: 'sess-gamma', status: 'paused' });
  assert.equal(ctrl.getState().menuOpen, false);

  ctrl.destroy();
});

test('R5-04b: sidebar-status 顶部 role="toolbar" 筛选栏支持 ArrowLeft / ArrowRight / Home / End 焦点循环导航', () => {
  const h = createHarness();
  const listWrap = h.doc.createElement('div');
  const sidebarList = h.doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  listWrap.appendChild(sidebarList);
  h.doc.body.appendChild(listWrap);

  const r1 = buildRow(h.doc, 's-1', '会话 1');
  const r2 = buildRow(h.doc, 's-2', '会话 2');
  const r3 = buildRow(h.doc, 's-3', '会话 3');
  sidebarList.appendChild(r1.row);
  sidebarList.appendChild(r2.row);
  sidebarList.appendChild(r3.row);

  const storage = createMemoryStorage({
    ag_session_status_map_v1: JSON.stringify({
      's-1': { status: 'in_progress', updatedAt: 100, source: 'manual' },
      's-2': { status: 'in_review', updatedAt: 200, source: 'manual' },
      's-3': { status: 'blocked', updatedAt: 300, source: 'manual' }
    })
  });

  const ctrl = sidebarStatusMod.createSidebarStatusController({
    document: h.doc,
    window: h.win,
    storage,
    iconEnabled: true,
    filterBarEnabled: true,
    theme: 'dark',
    lang: 'zh-CN'
  });
  ctrl.start();

  const bar = ctrl.getFilterBarEl();
  assert.ok(bar);
  const strip = bar.querySelector('.ag-sb-filter-strip');
  assert.ok(strip);
  assert.equal(strip.getAttribute('role'), 'toolbar');

  const chips = strip.children.filter((el) => el.tagName === 'BUTTON');
  assert.equal(chips.length, 4);

  chips[0].focus();
  assert.equal(h.doc.activeElement, chips[0]);

  const rightEv = { type: 'keydown', key: 'ArrowRight' };
  chips[0].dispatchEvent(rightEv);
  assert.equal(rightEv.defaultPrevented, true);
  assert.equal(h.doc.activeElement, chips[1]);

  chips[1].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(h.doc.activeElement, chips[2]);

  chips[2].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(h.doc.activeElement, chips[3]);

  chips[3].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(h.doc.activeElement, chips[0]);

  const leftEv = { type: 'keydown', key: 'ArrowLeft' };
  chips[0].dispatchEvent(leftEv);
  assert.equal(leftEv.defaultPrevented, true);
  assert.equal(h.doc.activeElement, chips[3]);

  chips[3].dispatchEvent({ type: 'keydown', key: 'Home' });
  assert.equal(h.doc.activeElement, chips[0]);

  chips[0].dispatchEvent({ type: 'keydown', key: 'End' });
  assert.equal(h.doc.activeElement, chips[3]);

  assert.deepEqual(ctrl.getActiveFilterStatuses(), []);

  ctrl.dispose();
});
