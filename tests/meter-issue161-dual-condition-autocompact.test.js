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
const collector = require('../lib/meter-collector');
const settingsUiMod = require('../src/renderer/context-settings-ui');
const { buildRenderer } = require('../scripts/build-renderer');
const { validateAllLocales } = require('../scripts/check-locales');
const { runStrictI18nAudit } = require('../scripts/check-i18n-strict');

let cachedBuiltRendererScript = null;

function getLatestBuiltRendererScript() {
  if (cachedBuiltRendererScript !== null) return cachedBuiltRendererScript;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue161-bundle-'));
  const outPath = path.join(tmpDir, 'meter-renderer.js');
  const prevOut = process.env.AG_RENDERER_OUT;
  process.env.AG_RENDERER_OUT = outPath;
  try {
    buildRenderer({ targetFile: outPath });
    const src = fs.readFileSync(outPath, 'utf8');
    cachedBuiltRendererScript = new vm.Script(src, { filename: 'meter-renderer.issue161.js' });
    return cachedBuiltRendererScript;
  } finally {
    if (prevOut === undefined) delete process.env.AG_RENDERER_OUT;
    else process.env.AG_RENDERER_OUT = prevOut;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function createIssue161Harness(options = {}) {
  const compiledScript = getLatestBuiltRendererScript();
  const routeId = options.routeId || '16116116-1161-4161-8161-161161161161';
  const elements = new Map();
  const docElements = new Map();
  const docListeners = new Map();
  const headChildren = [];
  const bodyChildren = [];
  const savedPayloads = [];
  let activeElementRef = null;
  let currentNowMs = options.initialNowMs || 1766650000000;
  let cascadeStatus = options.initialCascadeStatus || 'CASCADE_RUN_STATUS_IDLE';
  let scanPayload = options.initialScanData || {
    conversation: routeId,
    scannedAt: currentNowMs,
    generatorCount: 4,
    latestCallId: 'call-1',
    latest: {
      actual: 84000,
      budget: 100000,
      percent: 84,
      model: 'Claude Sonnet'
    },
    session: {
      steps: 8,
      lastCheckpointIndex: -1
    }
  };
  let saveSettingsHandler = options.saveSettingsHandler || (async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { ok: true };
  });

  function singleSelectorMatches(node, rawPart) {
    const p = String(rawPart || '').trim();
    if (!p || !node || node.nodeType !== 1) return false;
    if (p === '.surface-composer [data-lexical-editor="true"][contenteditable="true"]') {
      return node.getAttribute?.('data-lexical-editor') === 'true'
        && node.getAttribute?.('contenteditable') === 'true'
        && Boolean(node.closest?.('.surface-composer'));
    }
    if (p === '.surface-composer button[data-testid="stop-button"]') {
      return node.tagName === 'BUTTON'
        && node.getAttribute?.('data-testid') === 'stop-button'
        && Boolean(node.closest?.('.surface-composer'));
    }
    if (p.startsWith('.surface-composer button[aria-label^="')) {
      const m = p.match(/aria-label\^="([^"]+)"/);
      return node.tagName === 'BUTTON'
        && Boolean(m && String(node.getAttribute?.('aria-label') || '').startsWith(m[1]))
        && Boolean(node.closest?.('.surface-composer'));
    }
    if (p === 'button[data-testid="send-button"]') {
      return node.tagName === 'BUTTON' && node.getAttribute?.('data-testid') === 'send-button';
    }
    if (p === '[data-testid*="attachment" i]') {
      return /attachment/i.test(String(node.getAttribute?.('data-testid') || ''));
    }
    if (p === 'button[id^="settings-nav-item-"]') {
      return node.tagName === 'BUTTON' && String(node.id || '').startsWith('settings-nav-item-');
    }
    if (p.startsWith('[id^="') && p.endsWith('"]')) {
      const prefix = p.slice(6, -2);
      return String(node.id || '').startsWith(prefix);
    }
    if (p.startsWith('#')) return node.id === p.slice(1);
    if (p.startsWith('.')) return Boolean(node.classList?.contains?.(p.slice(1)));
    const attrOnly = p.match(/^\[([a-z0-9_-]+)\]$/i);
    if (attrOnly) return Boolean(node.hasAttribute?.(attrOnly[1]));
    const attrEq = p.match(/^\[([a-z0-9_-]+)="([^"]*)"\]$/i);
    if (attrEq) return node.getAttribute?.(attrEq[1]) === attrEq[2];
    if (/^[a-z0-9]+$/i.test(p)) return node.tagName === p.toUpperCase();
    return false;
  }

  function matchesSelector(node, sel) {
    const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
    return parts.some((p) => singleSelectorMatches(node, p));
  }

  function createMockNode(tagName = 'div') {
    const attrs = new Map();
    const listeners = new Map();
    const styleProps = new Map();
    let _innerHtml = '';
    let _textContent = '';

    const node = {
      nodeType: 1,
      tagName: String(tagName || 'div').toUpperCase(),
      children: [],
      parentElement: null,
      hidden: false,
      disabled: false,
      checked: false,
      value: '',
      title: '',
      tabIndex: 0,
      isConnected: true,
      isContentEditable: false,
      ownerDocument: null,
      style: {
        display: '',
        visibility: '',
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
      get textContent() {
        if (this.children.length === 0) return _textContent;
        return _textContent + this.children.map((c) => c.textContent || '').join('');
      },
      set textContent(v) {
        _textContent = String(v ?? '');
        if (_textContent === '') {
          this.children = [];
        }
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
        const val = String(v);
        attrs.set(k, val);
        if (k === 'id' && val) docElements.set(val, node);
        if (k === 'value') node.value = val;
        if (k === 'contenteditable') node.isContentEditable = val.toLowerCase() === 'true';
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
        if (k === 'contenteditable') node.isContentEditable = false;
      },
      hasAttribute(k) {
        return attrs.has(k);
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
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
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
        const evt = typeof ev === 'string' ? { type: ev } : ev;
        if (!evt.target) evt.target = this;
        if (!evt.preventDefault) evt.preventDefault = () => {};
        if (!evt.stopPropagation) evt.stopPropagation = () => {};
        const fns = listeners.get(evt.type) || [];
        for (const fn of [...fns]) fn(evt);
        if (this.parentElement && evt.type === 'click') {
          const parentListeners = this.parentElement._listenersMap?.get(evt.type) || [];
          for (const fn of [...parentListeners]) fn(evt);
        }
        const docSet = docListeners.get(evt.type);
        if (docSet) {
          for (const fn of [...docSet]) fn(evt);
        }
        return true;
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
      getClientRects() {
        if (!this.isConnected || this.hidden || this.style.display === 'none' || this.style.visibility === 'hidden') {
          return [];
        }
        return [{ left: 20, top: 20, width: 120, height: 28 }];
      },
      getBoundingClientRect() {
        if (!this.isConnected || this.hidden || this.style.display === 'none' || this.style.visibility === 'hidden') {
          return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
        }
        return { left: 20, top: 20, width: 120, height: 28, right: 140, bottom: 48 };
      },
      get innerHTML() {
        return _innerHtml;
      },
      set innerHTML(val) {
        _innerHtml = String(val || '');
        if (_innerHtml && (this.id === 'ag-cm-host-settings-page' || this.id === 'ag-cm-host-settings-nav')) {
          this.children = [];
          const stack = [this];
          const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'path', 'circle', 'rect']);
          const tagRe = /<(\/?)(section|button|input|select|span|h1|h2|p|div|header|label|svg|path|circle|rect)\b([^>]*)>/gi;
          for (const m of _innerHtml.matchAll(tagRe)) {
            const isClosing = m[1] === '/';
            const tag = m[2].toLowerCase();
            const rawAttrs = m[3] || '';
            const selfClose = /\/\s*$/.test(rawAttrs) || voidTags.has(tag);
            if (isClosing) {
              for (let k = stack.length - 1; k > 0; k--) {
                if (stack[k].tagName.toLowerCase() === tag) {
                  stack.length = k;
                  break;
                }
              }
              continue;
            }
            const sub = createMockNode(tag);
            sub.ownerDocument = sandbox.document;
            const idMatch = rawAttrs.match(/\bid="([^"]+)"/i);
            if (idMatch) sub.id = idMatch[1];
            const classMatch = rawAttrs.match(/\bclass="([^"]*)"/i);
            if (classMatch) sub.className = classMatch[1];
            for (const am of rawAttrs.matchAll(/\b(data-[a-z0-9-]+|role|type|value|min|max|aria-[a-z-]+)="([^"]*)"/gi)) {
              sub.setAttribute(am[1], am[2]);
            }
            stack[stack.length - 1].appendChild(sub);
            if (!selfClose) stack.push(sub);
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
  activeElementRef = bodyNode;

  const composer = createMockNode('div');
  composer.className = 'surface-composer';
  const editor = createMockNode('div');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  const modelSelector = createMockNode('button');
  modelSelector.setAttribute('data-testid', 'model-selector-trigger');
  modelSelector.textContent = 'Claude Sonnet';
  const sendButton = createMockNode('button');
  sendButton.setAttribute('data-testid', 'send-button');

  const sentCompacts = [];
  editor.addEventListener('paste', (ev) => {
    const payload = ev?.clipboardData?.getData?.('text/plain') || '';
    if (/slashCommand;compact/i.test(payload)) {
      editor.textContent = '';
      const pill = createMockNode('span');
      pill.setAttribute('data-lexical-decorator', 'true');
      pill.setAttribute('data-slash-command', 'compact');
      pill.textContent = '/compact';
      editor.appendChild(pill);
    }
  });
  sendButton.addEventListener('click', () => {
    sentCompacts.push({ at: currentNowMs, content: editor.textContent });
    editor.textContent = '';
  });

  composer.appendChild(editor);
  composer.appendChild(modelSelector);
  composer.appendChild(sendButton);
  bodyNode.appendChild(composer);

  const lStoreMap = new Map();
  const lStore = {
    getItem: (k) => (lStoreMap.has(k) ? lStoreMap.get(k) : null),
    setItem: (k, v) => lStoreMap.set(k, String(v)),
    removeItem: (k) => lStoreMap.delete(k),
    clear: () => lStoreMap.clear()
  };

  function MockDate(...args) {
    if (!(this instanceof MockDate)) {
      return new Date(currentNowMs).toString();
    }
    if (args.length === 0) return new Date(currentNowMs);
    return new Date(...args);
  }
  MockDate.now = () => currentNowMs;
  MockDate.parse = Date.parse;
  MockDate.UTC = Date.UTC;

  let firstCreate = true;
  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: `/c/${routeId}` },
    document: {
      hidden: false,
      visibilityState: 'visible',
      head: headNode,
      body: bodyNode,
      documentElement: docRoot,
      get activeElement() {
        return activeElementRef || bodyNode;
      },
      set activeElement(v) {
        activeElementRef = v;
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
        return docRoot.querySelectorAll(sel);
      },
      querySelector(sel) {
        return docRoot.querySelector(sel);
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
      screenX: 100,
      screenY: 100,
      __APP_CONFIG__: { csrfToken: 'test-token' },
      contextMeterAPI: {
        scan: async () => ({
          ok: true,
          data: typeof scanPayload === 'function' ? scanPayload() : scanPayload
        }),
        getTurnState: async (id) => ({
          ok: true,
          data: {
            conversation: id,
            cascadeStatus
          }
        }),
        getSettings: async () => ({
          ok: true,
          uiPreferences: {
            panelLanguage: 'zh-CN',
            autoCompactEnabled: false,
            autoCompactThreshold: 85,
            autoCompactIdleMinutes: 5,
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
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.1.64' }),
        getQuota: async () => ({ ok: true, collectorVersion: '1.1.64', pools: [] })
      }
    },
    localStorage: lStore,
    __AGContextMeterCore: core,
    AbortController,
    Date: MockDate,
    CustomEvent: function CustomEvent(type, init = {}) {
      this.type = type;
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
      this.detail = init.detail;
    },
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    fetch: options.fetchHandler || (async () => ({ ok: true, json: async () => ({}) }))
  };
  sandbox.document.defaultView = sandbox.window;
  sandbox.window.document = sandbox.document;
  bodyNode.ownerDocument = sandbox.document;
  headNode.ownerDocument = sandbox.document;
  docRoot.ownerDocument = sandbox.document;
  composer.ownerDocument = sandbox.document;
  editor.ownerDocument = sandbox.document;
  modelSelector.ownerDocument = sandbox.document;
  sendButton.ownerDocument = sandbox.document;

  vm.createContext(sandbox);
  compiledScript.runInContext(sandbox);

  const clearOnboardingDialogs = () => {
    for (const dlg of sandbox.document.querySelectorAll('[role="dialog"]')) {
      const tid = String(dlg.getAttribute?.('data-testid') || '');
      if (tid === 'ag-dual-mode-showcase' || tid === 'ag-mode-toggle-onboarding-guide') {
        dlg.remove();
      }
    }
  };
  clearOnboardingDialogs();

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
      modal,
      pageRoot: docElements.get('ag-cm-host-settings-page'),
      sw: docElements.get('ag-ns-sw-autoCompactEnabled'),
      thInp: docElements.get('ag-ns-inp-autoCompactThreshold'),
      idleRow: docElements.get('ag-ns-row-auto-compact-idle-minutes'),
      idleInp: docElements.get('ag-ns-inp-autoCompactIdleMinutes'),
      toast: docElements.get('ag-ns-toast')
    };
  }

  return {
    sandbox,
    api: sandbox.__AGContextMeter,
    elements,
    docElements,
    savedPayloads,
    sentCompacts,
    composer,
    editor,
    sendButton,
    createMockNode,
    getNow: () => currentNowMs,
    setNow: (ms) => { currentNowMs = ms; },
    advanceMs: (deltaMs) => { currentNowMs += deltaMs; return currentNowMs; },
    setCascadeStatus: (st) => { cascadeStatus = st; },
    setScanPayload: (next) => { scanPayload = next; },
    setSaveSettingsHandler: (fn) => { saveSettingsHandler = fn; },
    mountAndOpenNativeSettings,
    clearOnboardingDialogs,
    dispose: () => {
      try { sandbox.__AGContextMeter?.dispose?.(); } catch {}
    },
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  };
}

test('Issue #161 后端配置校验与归一化: autoCompactIdleMinutes 严格校验 0..180 整数且保留 0 不被吞为 5', () => {
  assert.equal(collector.normalizeAutoCompactIdleMinutes(undefined), 5);
  assert.equal(collector.normalizeAutoCompactIdleMinutes(null), 5);
  assert.equal(collector.normalizeAutoCompactIdleMinutes(''), 5);
  assert.equal(collector.normalizeAutoCompactIdleMinutes(false), 5);
  assert.equal(collector.normalizeAutoCompactIdleMinutes(true), 5);
  assert.equal(collector.normalizeAutoCompactIdleMinutes([]), 5);
  assert.equal(collector.normalizeAutoCompactIdleMinutes(-1), 5);
  assert.equal(collector.normalizeAutoCompactIdleMinutes(181), 5);
  assert.equal(collector.normalizeAutoCompactIdleMinutes(2.5), 5);
  assert.equal(collector.normalizeAutoCompactIdleMinutes(0), 0);
  assert.equal(collector.normalizeAutoCompactIdleMinutes(5), 5);
  assert.equal(collector.normalizeAutoCompactIdleMinutes(180), 180);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue161-collector-'));
  try {
    const initialRead = collector.getPluginSettings({ targetDir: tmpDir });
    assert.equal(initialRead.ok, true);
    assert.equal(initialRead.uiPreferences.autoCompactIdleMinutes, 5);

    for (const invalidVal of [-1, 181, 3.5, '5', null, true]) {
      const badRes = collector.savePluginSettings({ uiPreferences: { autoCompactIdleMinutes: invalidVal } }, { targetDir: tmpDir });
      assert.equal(badRes.ok, false);
      assert.equal(badRes.error, '自动压缩等待时长必须为 0 到 180 的整数分钟');
    }

    const saveZero = collector.savePluginSettings({ uiPreferences: { autoCompactIdleMinutes: 0 } }, { targetDir: tmpDir });
    assert.equal(saveZero.ok, true);
    const readZero = collector.getPluginSettings({ targetDir: tmpDir });
    assert.equal(readZero.uiPreferences.autoCompactIdleMinutes, 0);

    const saveMax = collector.savePluginSettings({ uiPreferences: { autoCompactIdleMinutes: 180 } }, { targetDir: tmpDir });
    assert.equal(saveMax.ok, true);
    const readMax = collector.getPluginSettings({ targetDir: tmpDir });
    assert.equal(readMax.uiPreferences.autoCompactIdleMinutes, 180);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #161 实测 1 & 2: 默认关闭不触发；开启 80% + 5 分钟时 30 秒热缓存期不触发、满 5 分钟空闲自动触发官方 /compact', async () => {
  const h = createIssue161Harness();
  try {
    await h.wait(40);
    h.clearOnboardingDialogs();
    await h.api.scanForTest();

    const rtDefault = h.api.getAutoCompactRuntimeStateForTest();
    assert.equal(rtDefault.enabled, false);
    assert.equal(rtDefault.idleMinutes, 5);

    h.advanceMs(10 * 60 * 1000);
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(h.sentCompacts.length, 0);

    const { modal, sw, thInp, idleInp, toast } = h.mountAndOpenNativeSettings();
    await h.wait(30);
    assert.ok(idleInp);
    assert.equal(idleInp.disabled, true);
    assert.equal(idleInp.value, '5');

    sw.click();
    await h.wait(30);
    assert.equal(idleInp.disabled, false);

    thInp.focus();
    thInp.value = '80';
    thInp.blur();
    await h.wait(30);

    modal.remove();
    h.clearOnboardingDialogs();
    h.sandbox.document.activeElement = h.sandbox.document.body;

    const t0 = h.getNow();
    h.setScanPayload({
      conversation: '16116116-1161-4161-8161-161161161161',
      scannedAt: t0,
      generatorCount: 5,
      latestCallId: 'call-2',
      latest: { actual: 84000, budget: 100000, percent: 84, model: 'Claude Sonnet' },
      session: { steps: 10, lastCheckpointIndex: -1 }
    });
    await h.api.scanForTest();

    h.advanceMs(30 * 1000);
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(h.sentCompacts.length, 0);

    h.advanceMs(90 * 1000);
    h.editor.trigger('keydown', { key: 'a' });
    assert.equal(h.api.getAutoCompactRuntimeStateForTest().lastComposerUserActivityAt, h.getNow());

    h.advanceMs(185 * 1000);
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(h.sentCompacts.length, 0);

    h.advanceMs(120 * 1000);
    const triggered = await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true });
    assert.equal(triggered, true);
    assert.equal(h.sentCompacts.length, 1);

    const progressSnap = h.api.buildCompactionProgressSnapshotForTest();
    assert.equal(progressSnap.phase, 'accepted');
    const cliToast = h.elements.get('cli-launch-toast');
    assert.ok(String(cliToast?.textContent || toast?.textContent || '').includes('84%'));
    assert.ok(String(cliToast?.textContent || toast?.textContent || '').includes('/compact'));
  } finally {
    h.dispose();
  }
});

test('Issue #161 实测 3: 焦点零打扰硬守卫（输入框聚焦、任意可编辑控件、打开弹窗、未发送草稿一律跳过不抢焦点）', async () => {
  const h = createIssue161Harness({
    initialUiPreferences: {
      autoCompactEnabled: true,
      autoCompactThreshold: 80,
      autoCompactIdleMinutes: 5
    }
  });
  try {
    await h.wait(40);
    h.clearOnboardingDialogs();
    await h.api.scanForTest();
    h.advanceMs(6 * 60 * 1000);

    h.editor.focus();
    assert.equal(h.sandbox.document.activeElement, h.editor);
    assert.equal(h.api.isUserEditingOrFocusedInInputForTest(), true);
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(await h.api.requestOfficialCompactForTest(true), false);
    assert.equal(h.sandbox.document.activeElement, h.editor);
    assert.equal(h.sentCompacts.length, 0);
    h.editor.blur();

    const extInput = h.createMockNode('input');
    h.sandbox.document.body.appendChild(extInput);
    extInput.focus();
    assert.equal(h.api.isUserEditingOrFocusedInInputForTest(), true);
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(h.sandbox.document.activeElement, extInput);
    assert.equal(h.sentCompacts.length, 0);
    extInput.blur();
    extInput.remove();

    const openDialog = h.createMockNode('div');
    openDialog.setAttribute('role', 'dialog');
    h.sandbox.document.body.appendChild(openDialog);
    assert.equal(h.api.isUserEditingOrFocusedInInputForTest(), true);
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(h.sentCompacts.length, 0);
    openDialog.remove();

    h.editor.textContent = '尚未发送的用户草稿内容';
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(h.editor.textContent, '尚未发送的用户草稿内容');
    assert.equal(h.sentCompacts.length, 0);

    h.editor.textContent = '';
    h.advanceMs(6 * 60 * 1000);
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), true);
    assert.equal(h.sentCompacts.length, 1);
  } finally {
    h.dispose();
  }
});

test('Issue #161 实测 4: 单会话 10 分钟冷却 + pct < threshold - 5 回落解锁，彻底阻断死循环重复压缩', async () => {
  const routeId = '16116116-1161-4161-8161-161161161161';
  const h = createIssue161Harness({
    routeId,
    initialUiPreferences: {
      autoCompactEnabled: true,
      autoCompactThreshold: 80,
      autoCompactIdleMinutes: 5
    }
  });
  const secondHarness = createIssue161Harness({
    routeId,
    initialUiPreferences: {
      autoCompactEnabled: true,
      autoCompactThreshold: 80,
      autoCompactIdleMinutes: 1
    }
  });
  try {
    await h.wait(40);
    h.clearOnboardingDialogs();
    await h.api.scanForTest();
    h.advanceMs(6 * 60 * 1000);

    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), true);
    assert.equal(h.sentCompacts.length, 1);
    assert.equal(h.api.getAutoCompactRuntimeStateForTest().cooldown?.lockedAbovePct, true);

    h.api.clearCompactingTransitionForTest('completed');
    h.advanceMs(12 * 60 * 1000);
    h.setScanPayload({
      conversation: routeId,
      scannedAt: h.getNow() - 6 * 60 * 1000,
      generatorCount: 6,
      latestCallId: 'call-still-high',
      latest: { actual: 82000, budget: 100000, percent: 82, model: 'Claude Sonnet' },
      session: { steps: 12, lastCheckpointIndex: 1, lastModelStepAt: 12 }
    });
    await h.api.scanForTest();
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(h.sentCompacts.length, 1);
    assert.equal(h.api.getAutoCompactRuntimeStateForTest().cooldown?.lockedAbovePct, true);

    await secondHarness.wait(40);
    secondHarness.clearOnboardingDialogs();
    await secondHarness.api.scanForTest();
    secondHarness.advanceMs(2 * 60 * 1000);
    assert.equal(await secondHarness.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), true);
    assert.equal(secondHarness.sentCompacts.length, 1);
    secondHarness.api.clearCompactingTransitionForTest('completed');

    secondHarness.advanceMs(2 * 60 * 1000);
    secondHarness.setScanPayload({
      conversation: routeId,
      scannedAt: secondHarness.getNow(),
      generatorCount: 7,
      latestCallId: 'call-dropped',
      latest: { actual: 40000, budget: 100000, percent: 40, model: 'Claude Sonnet' },
      session: { steps: 14, lastCheckpointIndex: 1, lastModelStepAt: 14 }
    });
    await secondHarness.api.scanForTest();
    assert.equal(await secondHarness.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(secondHarness.api.getAutoCompactRuntimeStateForTest().cooldown?.lockedAbovePct, false);

    secondHarness.advanceMs(1 * 60 * 1000);
    secondHarness.setScanPayload({
      conversation: routeId,
      scannedAt: secondHarness.getNow(),
      generatorCount: 8,
      latestCallId: 'call-spiked-again',
      latest: { actual: 86000, budget: 100000, percent: 86, model: 'Claude Sonnet' },
      session: { steps: 16, lastCheckpointIndex: 1, lastModelStepAt: 16 }
    });
    await secondHarness.api.scanForTest();
    secondHarness.advanceMs(2 * 60 * 1000);
    assert.equal(await secondHarness.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(secondHarness.sentCompacts.length, 1);

    secondHarness.advanceMs(6 * 60 * 1000);
    assert.equal(await secondHarness.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), true);
    assert.equal(secondHarness.sentCompacts.length, 2);
  } finally {
    h.dispose();
    secondHarness.dispose();
  }
});

test('Issue #161 实测 5: 设置页独立保存 autoCompactIdleMinutes（含 0 分钟立即触发、450ms 慢保存置灰、失败回滚与兼容 payload）', async () => {
  const h = createIssue161Harness({
    initialUiPreferences: {
      autoCompactEnabled: true,
      autoCompactThreshold: 80,
      autoCompactIdleMinutes: 5
    }
  });
  try {
    await h.wait(40);
    h.clearOnboardingDialogs();
    await h.api.scanForTest();

    const { modal, idleInp, thInp, toast } = h.mountAndOpenNativeSettings();
    await h.wait(30);
    assert.equal(idleInp.disabled, false);
    assert.equal(idleInp.value, '5');

    idleInp.focus();
    idleInp.value = '0';
    idleInp.trigger('input');
    assert.equal(h.savedPayloads.length, 0);

    idleInp.trigger('keydown', { key: 'Enter', isComposing: false, keyCode: 13 });
    await h.wait(40);
    assert.equal(h.savedPayloads.length, 1);
    assert.deepEqual(h.savedPayloads[0], { uiPreferences: { autoCompactIdleMinutes: 0 } });
    assert.equal(h.api.getAutoCompactRuntimeStateForTest().idleMinutes, 0);
    assert.ok(String(toast?.textContent || '').includes('0'));

    let resolveSlow = null;
    h.setSaveSettingsHandler(() => new Promise((resolve) => { resolveSlow = resolve; }));
    idleInp.focus();
    idleInp.value = '12';
    idleInp.blur();
    await h.wait(120);
    assert.equal(idleInp.disabled, false);
    await h.wait(380);
    assert.equal(idleInp.disabled, true);
    assert.equal(thInp.disabled, true);
    resolveSlow({ ok: false, error: 'disk_write_denied' });
    await h.wait(40);
    assert.equal(idleInp.disabled, false);
    assert.equal(idleInp.value, '0');
    assert.equal(h.api.getAutoCompactRuntimeStateForTest().idleMinutes, 0);

    modal.remove();
    h.clearOnboardingDialogs();
    h.sandbox.document.activeElement = h.sandbox.document.body;

    h.advanceMs(1000);
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), true);
    assert.equal(h.sentCompacts.length, 1);
  } finally {
    h.dispose();
  }
});

test('Issue #161 实测 6: v1.1.64 动态显示 New 标与 v1.1.64 版本签，升至 v1.1.65 后 New 标自动消失且保留 v1.1.64 + 21 语零报错', async () => {
  assert.equal(settingsUiMod.SETTING_ROW_SINCE_VERSIONS['ag-ns-row-auto-compact-idle-minutes'], '1.1.64');
  assert.equal(settingsUiMod.resolveSettingSinceVersion('ag-ns-row-auto-compact-idle-minutes'), '1.1.64');

  const h = createIssue161Harness();
  try {
    await h.wait(30);
    const { pageRoot, idleRow } = h.mountAndOpenNativeSettings();
    assert.ok(pageRoot);
    assert.ok(idleRow);

    settingsUiMod.syncSettingVersionBadges(pageRoot, {
      currentVersion: '1.1.64',
      showVersionTags: true
    });
    const verNodeAt164 = idleRow.querySelector('.ag-setting-ver-tag');
    const newNodeAt164 = idleRow.querySelector('.ag-setting-new-badge');
    assert.ok(verNodeAt164);
    assert.equal(verNodeAt164.textContent, 'v1.1.64');
    assert.equal(verNodeAt164.getAttribute('data-since-version'), '1.1.64');
    assert.ok(newNodeAt164);
    assert.equal(newNodeAt164.textContent, 'New');
    assert.equal(idleRow.getAttribute('data-ag-has-new-badge'), 'true');

    settingsUiMod.syncSettingVersionBadges(pageRoot, {
      currentVersion: '1.1.65',
      showVersionTags: true
    });
    const verNodeAt165 = idleRow.querySelector('.ag-setting-ver-tag');
    const newNodeAt165 = idleRow.querySelector('.ag-setting-new-badge');
    assert.ok(verNodeAt165);
    assert.equal(verNodeAt165.textContent, 'v1.1.64');
    assert.equal(newNodeAt165, null);
    assert.equal(idleRow.hasAttribute('data-ag-has-new-badge'), false);

    const localesReport = validateAllLocales();
    assert.equal(localesReport.ok, true);
    assert.equal(localesReport.totalLanguages, 21);

    const strictAudit = runStrictI18nAudit();
    assert.equal(strictAudit.ok, true);
    assert.equal(strictAudit.totalViolations, 0);

    const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'i18n.js'), 'utf8');
    const descMatch = i18nSrc.match(/'ns\.autoCompactIdle\.desc':\s*\{\s*'zh-CN':\s*'([^']+)'/);
    assert.ok(descMatch);
    assert.equal(descMatch[1].includes('。'), false);
    assert.equal(descMatch[1].endsWith('.'), true);
  } finally {
    h.dispose();
  }
});

test('Issue #161 实测 7: 无活动锚点的历史高占用会话按 firstHighUsageSeenAtByRoute 静置满 Y 分钟触发，且 Windows -30000 最小化与 document.hidden 严格跳过', async () => {
  const routeId = '16116116-1161-4161-8161-161161161161';
  const h = createIssue161Harness({
    routeId,
    initialUiPreferences: {
      autoCompactEnabled: true,
      autoCompactThreshold: 80,
      autoCompactIdleMinutes: 5
    },
    initialScanData: {
      conversation: routeId,
      generatorCount: 3,
      latestCallId: 'call-history',
      latest: { actual: 88000, budget: 100000, percent: 88, model: 'Claude Sonnet' },
      session: { steps: 6, lastCheckpointIndex: -1 }
    },
    fetchHandler: async () => {
      throw new Error('no_live_http');
    }
  });
  try {
    await h.wait(40);
    h.clearOnboardingDialogs();
    await h.api.scanForTest();

    assert.equal(h.api.getAutoCompactRuntimeStateForTest().requestAt, 0);
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    const seenAt = h.api.getAutoCompactRuntimeStateForTest().firstHighUsageSeenAt;
    assert.equal(seenAt, h.getNow());
    assert.equal(h.sentCompacts.length, 0);

    h.advanceMs(2 * 60 * 1000);
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(h.sentCompacts.length, 0);

    h.advanceMs(4 * 60 * 1000);
    h.sandbox.window.screenX = -32000;
    h.sandbox.window.screenY = -32000;
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(h.sentCompacts.length, 0);

    h.sandbox.window.screenX = 100;
    h.sandbox.window.screenY = 100;
    h.sandbox.document.hidden = true;
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), false);
    assert.equal(h.sentCompacts.length, 0);

    h.sandbox.document.hidden = false;
    assert.equal(await h.api.maybeAutoCompactForTest({ bypassCheckThrottle: true }), true);
    assert.equal(h.sentCompacts.length, 1);
  } finally {
    h.dispose();
  }
});
