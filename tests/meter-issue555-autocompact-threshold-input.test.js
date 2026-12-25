'use strict';

process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const { buildRenderer } = require('../scripts/build-renderer');

let cachedBuiltRendererSrc = null;

function getLatestBuiltRendererSrc() {
  if (cachedBuiltRendererSrc !== null) return cachedBuiltRendererSrc;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue555-bundle-'));
  const outPath = path.join(tmpDir, 'meter-renderer.js');
  const prevOut = process.env.AG_RENDERER_OUT;
  process.env.AG_RENDERER_OUT = outPath;
  try {
    buildRenderer({ targetFile: outPath });
    cachedBuiltRendererSrc = fs.readFileSync(outPath, 'utf8');
    return cachedBuiltRendererSrc;
  } finally {
    if (prevOut === undefined) delete process.env.AG_RENDERER_OUT;
    else process.env.AG_RENDERER_OUT = prevOut;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function createIssue555Harness(options = {}) {
  const source = getLatestBuiltRendererSrc();
  const elements = new Map();
  const docElements = new Map();
  const docListeners = new Map();
  const headChildren = [];
  const bodyChildren = [];
  const savedPayloads = [];
  let activeElementRef = null;
  let saveSettingsHandler = options.saveSettingsHandler || (async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { ok: true };
  });

  function matchesSelector(node, sel) {
    const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const p of parts) {
      if (p.startsWith('#') && node.id === p.slice(1)) return true;
      if (p.startsWith('.') && node.classList?.contains?.(p.slice(1))) return true;
      const attrOnly = p.match(/^\[([a-z0-9-]+)\]$/i);
      if (attrOnly && node.hasAttribute?.(attrOnly[1])) return true;
      const attrEq = p.match(/^\[([a-z0-9-]+)="([^"]*)"\]$/i);
      if (attrEq && node.getAttribute?.(attrEq[1]) === attrEq[2]) return true;
      if (p === 'button' && node.tagName === 'BUTTON') return true;
      if (p === 'button[id^="settings-nav-item-"]' && node.tagName === 'BUTTON' && String(node.id || '').startsWith('settings-nav-item-')) return true;
      if (p === '#settings-nav-item-Browser' && node.id === 'settings-nav-item-Browser') return true;
      if (p === '#ag-cm-host-settings-nav' && node.id === 'ag-cm-host-settings-nav') return true;
    }
    return false;
  }

  function createMockNode(tagName = 'div') {
    const attrs = new Map();
    const listeners = new Map();
    const styleProps = new Map();
    let _innerHtml = '';

    const node = {
      tagName: String(tagName || 'div').toUpperCase(),
      children: [],
      parentElement: null,
      hidden: false,
      disabled: false,
      checked: false,
      value: '',
      textContent: '',
      title: '',
      tabIndex: 0,
      isConnected: true,
      ownerDocument: null,
      style: {
        display: '',
        left: '',
        top: '',
        right: '',
        bottom: '',
        opacity: '',
        pointerEvents: '',
        setProperty(k, v) {
          styleProps.set(k, v);
          if (k === 'display') this.display = v;
        },
        removeProperty(k) {
          styleProps.delete(k);
          if (k === 'display') this.display = '';
        },
        getPropertyValue(k) {
          if (styleProps.has(k)) return styleProps.get(k);
          return k === 'display' ? this.display : '';
        }
      },
      get activeElement() {
        return activeElementRef;
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const prev = attrs.get('id');
        if (prev && docElements.get(prev) === node) docElements.delete(prev);
        attrs.set('id', String(v));
        if (v) docElements.set(String(v), node);
      },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      classList: {
        add(c) {
          const list = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          if (!list.includes(c)) list.push(c);
          attrs.set('class', list.join(' '));
        },
        remove(c) {
          const list = (attrs.get('class') || '').split(/\s+/).filter((x) => x && x !== c);
          attrs.set('class', list.join(' '));
        },
        toggle(c, force) {
          const shouldAdd = force === undefined ? !this.contains(c) : Boolean(force);
          if (shouldAdd) this.add(c);
          else this.remove(c);
          return shouldAdd;
        },
        contains(c) {
          return (attrs.get('class') || '').split(/\s+/).includes(c);
        }
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id' && v) docElements.set(String(v), node);
        if (k === 'value') node.value = String(v);
      },
      getAttribute(k) {
        return attrs.has(k) ? attrs.get(k) : null;
      },
      removeAttribute(k) {
        if (k === 'id') {
          const prev = attrs.get('id');
          if (prev && docElements.get(prev) === node) docElements.delete(prev);
        }
        attrs.delete(k);
      },
      hasAttribute(k) {
        return attrs.has(k);
      },
      get nextElementSibling() {
        if (!this.parentElement || !Array.isArray(this.parentElement.children)) return null;
        const idx = this.parentElement.children.indexOf(this);
        return idx >= 0 && idx + 1 < this.parentElement.children.length
          ? this.parentElement.children[idx + 1]
          : null;
      },
      get previousElementSibling() {
        if (!this.parentElement || !Array.isArray(this.parentElement.children)) return null;
        const idx = this.parentElement.children.indexOf(this);
        return idx > 0 ? this.parentElement.children[idx - 1] : null;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement && child.parentElement !== this && typeof child.remove === 'function') {
          child.remove();
        } else if (child.parentElement === this) {
          const curIdx = this.children.indexOf(child);
          if (curIdx >= 0) this.children.splice(curIdx, 1);
        }
        child.parentElement = this;
        child.isConnected = true;
        this.children.push(child);
        return child;
      },
      after(...nodes) {
        if (!this.parentElement || !Array.isArray(this.parentElement.children)) return;
        for (const n of nodes) {
          if (!n) continue;
          if (n.parentElement && typeof n.remove === 'function') n.remove();
          const curIdx = this.parentElement.children.indexOf(this);
          n.parentElement = this.parentElement;
          n.isConnected = true;
          this.parentElement.children.splice(curIdx + 1, 0, n);
        }
      },
      remove() {
        if (this.parentElement && Array.isArray(this.parentElement.children)) {
          const idx = this.parentElement.children.indexOf(this);
          if (idx >= 0) this.parentElement.children.splice(idx, 1);
        }
        this.parentElement = null;
        this.isConnected = false;
      },
      contains(target) {
        if (!target) return false;
        if (target === this) return true;
        for (const child of this.children) {
          if (child === target || child.contains?.(target)) return true;
        }
        return false;
      },
      closest(sel) {
        let cur = this;
        const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
        while (cur) {
          for (const p of parts) {
            if (p.startsWith('.') && cur.classList?.contains?.(p.slice(1))) return cur;
            if (p.startsWith('#') && cur.id === p.slice(1)) return cur;
            if (p === '[role="dialog"]' && cur.getAttribute?.('role') === 'dialog') return cur;
            if (p === 'button' && cur.tagName === 'BUTTON') return cur;
            if (p === '[role="tab"]' && cur.getAttribute?.('role') === 'tab') return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      },
      getElementById(id) {
        const stack = [...this.children];
        while (stack.length > 0) {
          const cur = stack.shift();
          if (cur.id === id) return cur;
          if (cur.children?.length) stack.push(...cur.children);
        }
        return docElements.get(id) || null;
      },
      querySelectorAll(sel) {
        const res = [];
        const walk = (n) => {
          for (const c of (n.children || [])) {
            if (matchesSelector(c, sel)) res.push(c);
            walk(c);
          }
        };
        walk(this);
        return res;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      replaceChildren(...items) {
        this.children = [];
        for (const it of items) this.appendChild(it);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev = {}) {
        const evt = typeof ev === 'string' ? { type: ev } : { ...ev };
        if (!evt.target) evt.target = this;
        if (!evt.preventDefault) evt.preventDefault = () => {};
        if (!evt.stopPropagation) evt.stopPropagation = () => {};
        const fns = listeners.get(evt.type) || [];
        for (const fn of [...fns]) fn(evt);
        if (this.parentElement && evt.type === 'click') {
          const parentListeners = this.parentElement._listenersMap?.get(evt.type) || [];
          for (const fn of [...parentListeners]) fn(evt);
        }
      },
      focus() {
        activeElementRef = this;
        this.dispatchEvent({ type: 'focus', target: this });
      },
      blur() {
        if (activeElementRef === this) activeElementRef = null;
        this.dispatchEvent({ type: 'blur', target: this });
      },
      click() {
        if (this.disabled) return;
        this.dispatchEvent({ type: 'click', target: this });
      },
      trigger(type, extra = {}) {
        this.dispatchEvent({ type, target: this, ...extra });
      },
      getBoundingClientRect() {
        return { left: 200, top: 200, width: 120, height: 26, right: 320, bottom: 226 };
      },
      get innerHTML() {
        return _innerHtml;
      },
      set innerHTML(val) {
        _innerHtml = String(val || '');
        if (_innerHtml && (this.id === 'ag-cm-host-settings-page' || this.id === 'ag-cm-host-settings-nav')) {
          this.children = [];
          let nsRoot = null;
          for (const m of _innerHtml.matchAll(/<(section|button|input|select|span|h1|h2|p|div|header|label)\b([^>]*)>/gi)) {
            const rawAttrs = m[2] || '';
            const idMatch = rawAttrs.match(/\bid="([^"]+)"/i);
            const hasNsAttr = /\bdata-ag-ns-(seg|switch|select|input|action|color)\b/i.test(rawAttrs);
            if (!idMatch && !hasNsAttr) continue;
            const sub = createMockNode(m[1]);
            sub.ownerDocument = sandbox.document;
            if (idMatch) sub.id = idMatch[1];
            const classMatch = rawAttrs.match(/\bclass="([^"]*)"/i);
            if (classMatch) sub.className = classMatch[1];
            for (const am of rawAttrs.matchAll(/\b(data-[a-z0-9-]+|role|type|value|min|max|aria-[a-z-]+)="([^"]*)"/gi)) {
              sub.setAttribute(am[1], am[2]);
            }
            if (sub.id === 'ag-ns-root') {
              nsRoot = sub;
              this.appendChild(sub);
            } else if (nsRoot) {
              nsRoot.appendChild(sub);
            } else {
              this.appendChild(sub);
            }
          }
        }
      },
      _listenersMap: listeners
    };
    return node;
  }

  const host = createMockNode('div');
  host.attachShadow = () => ({
    set innerHTML(_) {},
    getElementById(id) {
      if (!elements.has(id)) {
        const n = createMockNode('div');
        n._idShadow = id;
        elements.set(id, n);
      }
      return elements.get(id);
    },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    addEventListener() {},
    removeEventListener() {}
  });

  const bodyNode = createMockNode('body');
  bodyNode.children = bodyChildren;
  const headNode = createMockNode('head');
  headNode.children = headChildren;

  const docRoot = createMockNode('html');
  docRoot.appendChild(headNode);
  docRoot.appendChild(bodyNode);

  const lStoreMap = new Map();
  const lStore = {
    getItem: (k) => (lStoreMap.has(k) ? lStoreMap.get(k) : null),
    setItem: (k, v) => lStoreMap.set(k, String(v)),
    removeItem: (k) => lStoreMap.delete(k),
    clear: () => lStoreMap.clear()
  };

  let firstCreate = true;
  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/issue555-test-route' },
    document: {
      hidden: false,
      head: headNode,
      body: bodyNode,
      documentElement: docRoot,
      get activeElement() {
        return activeElementRef;
      },
      createElement(tag) {
        if (firstCreate) {
          firstCreate = false;
          host.ownerDocument = sandbox.document;
          return host;
        }
        const n = createMockNode(tag);
        n.ownerDocument = sandbox.document;
        return n;
      },
      getElementById(id) {
        return docElements.get(id) || null;
      },
      querySelectorAll(sel) {
        const res = [];
        const walk = (n) => {
          for (const c of (n.children || [])) {
            if (matchesSelector(c, sel)) res.push(c);
            walk(c);
          }
        };
        walk(docRoot);
        return res;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        docListeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev = {}) {
        const t = ev.type || ev;
        for (const fn of (docListeners.get(t) || [])) fn(ev);
      }
    },
    window: {
      innerWidth: 1280,
      innerHeight: 800,
      __APP_CONFIG__: { csrfToken: 'test-token' },
      contextMeterAPI: {
        scan: async () => ({ ok: true, data: { session: null, scannedAt: Date.now() } }),
        getSettings: async () => ({
          ok: true,
          uiPreferences: {
            panelLanguage: 'zh-CN',
            autoCompactEnabled: false,
            autoCompactThreshold: 85,
            ...(options.initialUiPreferences || {})
          }
        }),
        saveSettings: async (payload) => {
          savedPayloads.push(JSON.parse(JSON.stringify(payload)));
          return await saveSettingsHandler(payload);
        },
        rehydrateAction: async () => ({
          ok: true,
          data: {
            supported: true,
            status: 'enabled',
            hookRegistered: true,
            hookEnabled: true,
            pythonReady: true,
            pythonVersion: '3.12.2'
          }
        }),
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.1.51' }),
        getQuota: async () => ({ ok: true, collectorVersion: '1.1.51', pools: [] })
      }
    },
    localStorage: lStore,
    __AGContextMeterCore: core,
    AbortController,
    Date,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    fetch: async () => ({ ok: true, json: async () => ({}) })
  };
  sandbox.document.defaultView = sandbox.window;
  bodyNode.ownerDocument = sandbox.document;
  headNode.ownerDocument = sandbox.document;
  docRoot.ownerDocument = sandbox.document;

  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  function mountAndOpenNativeSettings() {
    const modal = createMockNode('div');
    modal.ownerDocument = sandbox.document;
    modal.className = 'settings-modal-container flex flex-row';
    modal.setAttribute('role', 'dialog');

    const navList = createMockNode('div');
    navList.className = 'settings-nav-list';
    const btnBrowser = createMockNode('button');
    btnBrowser.id = 'settings-nav-item-Browser';
    btnBrowser.className = 'flex items-center px-3 py-2 text-sm';
    btnBrowser.textContent = 'Browser';
    navList.appendChild(btnBrowser);

    const contentPane = createMockNode('div');
    contentPane.setAttribute('data-settings-content-pane', 'true');
    const nativePane = createMockNode('div');
    nativePane.id = 'native-pane-browser';
    contentPane.appendChild(nativePane);

    modal.appendChild(navList);
    modal.appendChild(contentPane);
    bodyNode.appendChild(modal);

    const api = sandbox.__AGContextMeter;
    assert.equal(api.syncHostSettingsForTest(), true);
    const navBtn = docElements.get('ag-cm-host-settings-nav');
    assert.ok(navBtn);
    navBtn.click();
    return {
      api,
      sw: docElements.get('ag-ns-sw-autoCompactEnabled'),
      inp: docElements.get('ag-ns-inp-autoCompactThreshold'),
      toast: docElements.get('ag-ns-toast')
    };
  }

  return {
    sandbox,
    docElements,
    savedPayloads,
    setSaveSettingsHandler(fn) {
      saveSettingsHandler = fn;
    },
    mountAndOpenNativeSettings,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  };
}

test('Issue #555: fast toggle save unlocks autoCompactThreshold input and ignores intermediate keystrokes until commit', async () => {
  const h = createIssue555Harness();
  await h.wait(40);
  const { sw, inp, toast } = h.mountAndOpenNativeSettings();
  await h.wait(40);

  assert.ok(sw);
  assert.ok(inp);
  assert.equal(sw.getAttribute('aria-checked'), 'false');
  assert.equal(inp.disabled, true);
  assert.equal(inp.value, '85');

  const compactSaves = () => h.savedPayloads.filter((p) => p?.uiPreferences && ('autoCompactEnabled' in p.uiPreferences || 'autoCompactThreshold' in p.uiPreferences));
  assert.equal(compactSaves().length, 0);

  sw.click();
  assert.equal(sw.getAttribute('aria-checked'), 'true');
  assert.equal(inp.disabled, false);

  await h.wait(40);
  assert.equal(inp.disabled, false);
  assert.equal(compactSaves().length, 1);
  assert.deepEqual(compactSaves()[0].uiPreferences, { autoCompactEnabled: true, autoCompactThreshold: 85 });

  inp.focus();
  inp.value = '9';
  inp.trigger('input');
  assert.equal(compactSaves().length, 1);
  assert.equal(inp.disabled, false);

  inp.value = '90';
  inp.trigger('input');
  assert.equal(compactSaves().length, 1);
  assert.equal(inp.disabled, false);

  inp.trigger('keydown', { key: 'Enter', isComposing: false, keyCode: 13 });
  await h.wait(40);
  assert.equal(compactSaves().length, 2);
  assert.deepEqual(compactSaves()[1].uiPreferences, { autoCompactEnabled: true, autoCompactThreshold: 90 });
  assert.equal(inp.disabled, false);
  assert.equal(inp.value, '90');

  inp.focus();
  inp.blur();
  await h.wait(30);
  assert.equal(compactSaves().length, 2);
  assert.equal(inp.disabled, false);

  inp.focus();
  inp.value = '78';
  inp.trigger('input');
  assert.equal(compactSaves().length, 2);
  assert.equal(inp.disabled, false);

  inp.blur();
  await h.wait(40);
  assert.equal(compactSaves().length, 3);
  assert.deepEqual(compactSaves()[2].uiPreferences, { autoCompactEnabled: true, autoCompactThreshold: 78 });
  assert.equal(inp.disabled, false);
  assert.equal(inp.value, '78');

  h.setSaveSettingsHandler(async () => {
    await h.wait(10);
    return { ok: false, error: 'disk_write_denied' };
  });
  if (toast) toast.textContent = '';
  inp.focus();
  inp.value = '72';
  inp.blur();
  await h.wait(40);
  assert.equal(compactSaves().length, 4);
  assert.equal(inp.disabled, false);
  assert.equal(inp.value, '78');
  if (toast) {
    assert.equal(String(toast.textContent || '').includes('72%'), false);
  }
});

test('Issue #555: slow save over 450ms enters autoCompactBusy disabled protection and restores enabled after completion', async () => {
  let resolveSlowSave = null;
  const h = createIssue555Harness({
    saveSettingsHandler: () => new Promise((resolve) => {
      resolveSlowSave = resolve;
    })
  });
  await h.wait(40);
  const { sw, inp } = h.mountAndOpenNativeSettings();
  await h.wait(40);

  assert.equal(inp.disabled, true);

  sw.click();
  assert.equal(inp.disabled, false);

  await h.wait(200);
  assert.equal(inp.disabled, false);

  await h.wait(320);
  assert.equal(inp.disabled, true);

  assert.equal(typeof resolveSlowSave, 'function');
  resolveSlowSave({ ok: true });
  await h.wait(40);
  assert.equal(inp.disabled, false);
});
