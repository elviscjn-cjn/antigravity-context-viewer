'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const settingsUi = require('../src/renderer/context-settings-ui.js');

function loadI18nDict() {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const ctx = {};
  vm.runInNewContext(`${src}\nthis.__PANEL_I18N = PANEL_I18N;`, ctx);
  return ctx.__PANEL_I18N;
}

const PANEL_I18N = loadI18nDict();

function createTranslator(langRef) {
  return (key, vars) => {
    const entry = PANEL_I18N[key];
    if (!entry) return key;
    let text = entry[langRef.lang] || entry['zh-CN'] || key;
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v ?? ''));
      }
    }
    return text;
  };
}

/**
 * 轻量高仿真宿主 DOM（贴合 Antigravity 2.38.0 settings-sidebar + settings-search-input/results 结构）
 */
function createFakeHostEnv() {
  class FakeClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    add(...names) { for (const n of names) if (n) this._set.add(n); }
    remove(...names) { for (const n of names) this._set.delete(n); }
    contains(name) { return this._set.has(name); }
    toggle(name, force) {
      if (force === undefined) {
        if (this._set.has(name)) { this._set.delete(name); return false; }
        this._set.add(name); return true;
      }
      if (force) { this._set.add(name); return true; }
      this._set.delete(name); return false;
    }
    toString() { return Array.from(this._set).join(' '); }
  }

  class FakeElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDocument;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.dataset = {};
      this.classList = new FakeClassList(this);
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); this[k] = String(v); },
        getPropertyValue(k) { return this._props.get(k) || this[k] || ''; },
        removeProperty(k) { this._props.delete(k); delete this[k]; }
      };
      this.hidden = false;
      this.disabled = false;
      this.open = false;
      this.value = '';
      this.scrollTop = 0;
      this.scrollHeight = 1200;
      this.clientHeight = 600;
      this._text = '';
      this._listeners = new Map();
      this.shadowRoot = null;
      this.scrolledIntoViewCount = 0;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', String(v || '')); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._syncFromString(v); this.attrs.set('class', this.classList.toString()); }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    get innerHTML() { return this._rawHtml || ''; }
    set innerHTML(html) {
      this._rawHtml = String(html || '');
      this._text = '';
      this.children = [];
      parseHtmlInto(this, this._rawHtml, this.ownerDocument);
    }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    setAttribute(k, v) {
      const sv = String(v);
      this.attrs.set(k, sv);
      if (k === 'class') this.classList._syncFromString(sv);
      if (k === 'hidden') this.hidden = true;
      if (k === 'open') this.open = true;
      if (k === 'value') this.value = sv;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = sv;
      }
    }
    getAttribute(k) {
      if (k === 'class') return this.classList.toString();
      if (k === 'hidden') return this.hidden ? '' : null;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) {
      if (k === 'hidden') return Boolean(this.hidden);
      return this.attrs.has(k);
    }
    removeAttribute(k) {
      this.attrs.delete(k);
      if (k === 'hidden') this.hidden = false;
      if (k === 'open') this.open = false;
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      const idx = ref ? this.children.indexOf(ref) : -1;
      child.parentElement = this;
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    after(...nodes) {
      if (!this.parentElement) return;
      let idx = this.parentElement.children.indexOf(this);
      for (const n of nodes) {
        if (!n) continue;
        if (n.parentElement) {
          const oldIdx = n.parentElement.children.indexOf(n);
          n.remove();
          if (n.parentElement === this.parentElement && oldIdx <= idx) idx -= 1;
        }
        n.parentElement = this.parentElement;
        idx += 1;
        this.parentElement.children.splice(idx, 0, n);
      }
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx !== -1) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    attachShadow() {
      const sr = new FakeElement('#shadow-root', this.ownerDocument);
      this.shadowRoot = sr;
      return sr;
    }
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      if (!this._listeners.has(key)) this._listeners.set(key, []);
      this._listeners.get(key).push(fn);
    }
    dispatchEvent(ev) {
      const event = ev || { type: '' };
      event.target = event.target || this;
      let stoppedImmediate = false;
      let stopped = false;
      event.preventDefault = event.preventDefault || (() => { event.defaultPrevented = true; });
      event.stopPropagation = event.stopPropagation || (() => { stopped = true; });
      event.stopImmediatePropagation = event.stopImmediatePropagation || (() => { stoppedImmediate = true; stopped = true; });
      // capture path
      const chain = [];
      let cur = this;
      while (cur) { chain.unshift(cur); cur = cur.parentElement; }
      for (const node of chain) {
        const list = node._listeners.get(`${event.type}:true`) || [];
        for (const fn of list.slice()) {
          event.currentTarget = node;
          fn(event);
          if (stoppedImmediate) return !event.defaultPrevented;
        }
        if (stopped) return !event.defaultPrevented;
      }
      // bubble path
      for (let i = chain.length - 1; i >= 0; i--) {
        const node = chain[i];
        const list = node._listeners.get(`${event.type}:false`) || [];
        for (const fn of list.slice()) {
          event.currentTarget = node;
          fn(event);
          if (stoppedImmediate) return !event.defaultPrevented;
        }
        if (stopped || !event.bubbles) break;
      }
      return !event.defaultPrevented;
    }
    click() {
      this.dispatchEvent({ type: 'click', bubbles: true });
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    scrollIntoView() {
      this.scrolledIntoViewCount += 1;
    }
    getBoundingClientRect() {
      return { top: 240, bottom: 290, left: 20, right: 620, width: 600, height: 50 };
    }
    matches(selector) {
      return matchesSelector(this, selector);
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    getElementById(id) {
      if (!id) return null;
      const queue = [...this.children];
      while (queue.length) {
        const n = queue.shift();
        if (n.id === id) return n;
        if (n.children.length) queue.push(...n.children);
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const queue = [...this.children];
      while (queue.length) {
        const n = queue.shift();
        if (matchesSelector(n, selector)) out.push(n);
        if (n.children.length) queue.push(...n.children);
      }
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  function matchesSingle(el, rawSel) {
    let sel = String(rawSel || '').trim();
    if (!sel) return false;
    // 处理 :not(...)
    const notMatches = [];
    sel = sel.replace(/:not\(([^)]+)\)/g, (_, inner) => {
      notMatches.push(inner.trim());
      return '';
    });
    for (const neg of notMatches) {
      if (matchesSingle(el, neg)) return false;
    }
    const tokens = [];
    let rest = sel;
    const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
    if (tagMatch) {
      tokens.push(tagMatch[0]);
      rest = rest.slice(tagMatch[0].length);
    }
    const extraMatches = rest.match(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\]/g) || [];
    for (const em of extraMatches) tokens.push(em);
    if (!tokens.length) return false;
    for (const tok of tokens) {
      if (tok.startsWith('#')) {
        if (el.id !== tok.slice(1)) return false;
      } else if (tok.startsWith('.')) {
        if (!el.classList.contains(tok.slice(1))) return false;
      } else if (tok.startsWith('[')) {
        const m = tok.match(/^\[([^=\]^$*]+)(?:([*^$]?=)["']?([^"'\]]*)["']?)?\]$/);
        if (!m) return false;
        const [, attr, op, val] = m;
        const actual = el.getAttribute(attr);
        if (!op) {
          if (actual === null) return false;
        } else if (op === '=') {
          if (actual !== val) return false;
        } else if (op === '^=') {
          if (!String(actual || '').startsWith(val)) return false;
        } else if (op === '*=') {
          if (!String(actual || '').includes(val)) return false;
        } else if (op === '$=') {
          if (!String(actual || '').endsWith(val)) return false;
        }
      } else {
        if (el.tagName !== tok.toUpperCase()) return false;
      }
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const tokens = part.split(/\s+/).filter(Boolean);
      if (tokens.length === 1) {
        if (matchesSingle(el, tokens[0])) return true;
      } else if (tokens.length >= 2) {
        if (!matchesSingle(el, tokens[tokens.length - 1])) continue;
        let cur = el.parentElement;
        let ti = tokens.length - 2;
        while (cur && ti >= 0) {
          if (matchesSingle(cur, tokens[ti])) ti -= 1;
          cur = cur.parentElement;
        }
        if (ti < 0) return true;
      }
    }
    return false;
  }

  function parseHtmlInto(parent, html, doc) {
    const clean = String(html || '').replace(/<!--[\s\S]*?-->/g, '');
    const stack = [parent];
    const voidTags = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK', 'PATH', 'CIRCLE']);
    const tokenRe = /<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(clean)) !== null) {
      if (m[1]) {
        const closeTag = m[1].toUpperCase();
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tagName === closeTag) {
            stack.length = i;
            break;
          }
        }
      } else if (m[2]) {
        const tag = m[2].toUpperCase();
        const attrStr = m[3] || '';
        const selfClose = Boolean(m[4]) || voidTags.has(tag);
        const el = new FakeElement(tag, doc);
        const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
        let am;
        while ((am = attrRe.exec(attrStr)) !== null) {
          const k = am[1];
          const v = am[2] ?? am[3] ?? am[4] ?? '';
          el.setAttribute(k, v);
        }
        stack[stack.length - 1].appendChild(el);
        if (!selfClose) stack.push(el);
      } else if (m[5]) {
        const txt = m[5];
        if (txt.trim()) {
          stack[stack.length - 1]._text += txt;
        }
      }
    }
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    createElement(tag) { return new FakeElement(tag, doc); },
    createElementNS(_ns, tag) { return new FakeElement(tag, doc); },
    getElementById(id) { return doc.body.getElementById(id) || doc.head.getElementById(id); },
    querySelector(sel) { return doc.body.querySelector(sel) || doc.head.querySelector(sel); },
    querySelectorAll(sel) { return [...doc.head.querySelectorAll(sel), ...doc.body.querySelectorAll(sel)]; }
  };
  doc.documentElement = new FakeElement('html', doc);
  doc.head = new FakeElement('head', doc);
  doc.body = new FakeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  // 构建宿主 2.38.0 原生设置弹窗（含搜索输入框、原生结果列表、空提示、侧栏分类、右栏）
  const modal = doc.createElement('div');
  modal.className = 'settings-modal-container';
  modal.setAttribute('role', 'dialog');

  const splitRow = doc.createElement('div');
  splitRow.className = 'relative flex w-full h-full';

  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'settings-sidebar');

  const scrollCol = doc.createElement('div');
  scrollCol.className = 'flex-1 flex flex-col gap-1 pb-3 overflow-y-auto';

  const searchWrap = doc.createElement('div');
  const searchBox = doc.createElement('div');
  const searchInput = doc.createElement('input');
  searchInput.setAttribute('type', 'text');
  searchInput.setAttribute('role', 'combobox');
  searchInput.setAttribute('data-settings-search', 'true');
  searchInput.setAttribute('data-testid', 'settings-search-input');
  searchInput.setAttribute('placeholder', 'Search settings');
  const clearBtn = doc.createElement('button');
  clearBtn.setAttribute('type', 'button');
  clearBtn.setAttribute('aria-label', 'Clear search');
  clearBtn.hidden = true;
  searchBox.appendChild(searchInput);
  searchBox.appendChild(clearBtn);
  searchWrap.appendChild(searchBox);

  const emptyHint = doc.createElement('p');
  emptyHint.setAttribute('data-testid', 'settings-search-empty');
  emptyHint.hidden = true;
  searchWrap.appendChild(emptyHint);

  const searchResults = doc.createElement('ul');
  searchResults.id = 'native-search-listbox';
  searchResults.setAttribute('role', 'listbox');
  searchResults.setAttribute('data-testid', 'settings-search-results');
  searchResults.hidden = true;
  searchWrap.appendChild(searchResults);

  const navGroup = doc.createElement('div');
  navGroup.className = 'flex flex-col gap-0.5';
  const generalRow = doc.createElement('div');
  generalRow.className = 'relative group/nav-item mx-2';
  const generalBtn = doc.createElement('button');
  generalBtn.id = 'settings-nav-item-General';
  generalBtn.setAttribute('data-testid', 'settings-nav-item-General');
  generalBtn.textContent = 'General';
  generalRow.appendChild(generalBtn);
  const browserRow = doc.createElement('div');
  browserRow.className = 'relative group/nav-item mx-2';
  const browserBtn = doc.createElement('button');
  browserBtn.id = 'settings-nav-item-Browser';
  browserBtn.setAttribute('data-testid', 'settings-nav-item-Browser');
  browserBtn.textContent = 'Browser';
  browserRow.appendChild(browserBtn);
  navGroup.appendChild(generalRow);
  navGroup.appendChild(browserRow);

  scrollCol.appendChild(searchWrap);
  scrollCol.appendChild(navGroup);
  sidebar.appendChild(scrollCol);

  const rightPane = doc.createElement('div');
  rightPane.setAttribute('data-settings-content-pane', 'true');
  const nativeBody = doc.createElement('div');
  nativeBody.id = 'native-settings-body';
  nativeBody.textContent = 'Native General Settings';
  rightPane.appendChild(nativeBody);

  splitRow.appendChild(sidebar);
  splitRow.appendChild(rightPane);
  modal.appendChild(splitRow);
  doc.body.appendChild(modal);

  // 模拟宿主原生 React 搜索行为（输入非空时卸载 navGroup，匹配原生项 "Screen reader mode" / "Theme"）
  const nativeCatalog = [
    { id: 'screenReaderMode', label: '屏幕阅读器支持', path: 'Appearance', keywords: ['screen reader', 'accessibility'] },
    { id: 'theme', label: '主题', path: 'Appearance', keywords: ['theme', 'dark', 'light', '外观'] }
  ];
  const clickedNativeItems = [];
  let hostQuery = '';

  function simulateHostSearch(rawQ) {
    hostQuery = String(rawQ || '');
    searchInput.value = hostQuery;
    const trimmed = hostQuery.trim().toLowerCase();
    clearBtn.hidden = !trimmed;
    // 清除旧原生 li（保留外部节点检查）
    for (const ch of searchResults.children.slice()) {
      if (ch.getAttribute('data-ag-search-result') !== 'true') ch.remove();
    }
    if (trimmed) {
      if (navGroup.parentElement) navGroup.remove();
      const hits = nativeCatalog.filter((n) => (
        n.label.toLowerCase().includes(trimmed) || n.keywords.some((k) => k.toLowerCase().includes(trimmed))
      ));
      if (hits.length > 0) {
        searchResults.hidden = false;
        emptyHint.hidden = true;
        hits.forEach((h, idx) => {
          const li = doc.createElement('li');
          li.id = `native-search-listbox-${idx}`;
          li.setAttribute('role', 'option');
          li.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
          li.textContent = h.label;
          li.addEventListener('click', () => {
            clickedNativeItems.push(h.id);
            simulateHostSearch('');
          });
          // 插入在插件结果前面（模拟 React 维护自身节点）
          const firstPlugin = searchResults.children.find((c) => c.getAttribute('data-ag-search-result') === 'true') || null;
          searchResults.insertBefore(li, firstPlugin);
        });
      } else {
        searchResults.hidden = true;
        emptyHint.hidden = false;
        emptyHint.textContent = `No settings match “${hostQuery.trim()}”`;
      }
    } else {
      searchResults.hidden = true;
      emptyHint.hidden = true;
      if (!navGroup.parentElement) scrollCol.appendChild(navGroup);
    }
    searchInput.dispatchEvent({ type: 'input', bubbles: true });
  }

  clearBtn.addEventListener('click', () => simulateHostSearch(''));

  return {
    doc,
    modal,
    sidebar,
    scrollCol,
    navGroup,
    rightPane,
    nativeBody,
    searchInput,
    searchResults,
    emptyHint,
    clearBtn,
    simulateHostSearch,
    clickedNativeItems
  };
}

function loadHostSettingsController(env, opts = {}) {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'host-settings.js'), 'utf8');
  const langRef = opts.langRef || { lang: 'zh-CN' };
  const t = createTranslator(langRef);
  const sandbox = {
    document: env.doc,
    window: {
      AGHostSettingsNavAlign: null,
      getComputedStyle: () => ({ display: 'block', visibility: 'visible' })
    },
    setTimeout,
    clearTimeout,
    Promise,
    Symbol,
    WeakSet,
    console,
    ...settingsUi
  };
  vm.runInNewContext(`${src}\nthis.__create = createHostSettingsController;`, sandbox);
  const sideEffects = [];
  const ctrl = sandbox.__create({
    t,
    getSnapshot: () => ({
      lang: langRef.lang,
      ...(opts.questionNavCapsuleAvailable !== undefined ? { questionNavCapsuleAvailable: opts.questionNavCapsuleAvailable } : {})
    }),
    getNativeSettingsSnapshot: () => ({
      settings: opts.settingsState || {
        themeMode: 'auto',
        panelLanguage: langRef.lang,
        composerBarAlign: 'center',
        capsuleMetricFontSize: 10,
        proxyUrl: 'http://127.0.0.1:7897',
        hostInstallPath: 'D:\\SecretPrivatePath\\Antigravity'
      },
      colors: {},
      status: { version: '0.9.9' }
    }),
    getAccountsPageSnapshot: () => ({
      lang: langRef.lang,
      toolsAvailable: Boolean(opts.toolsAvailable),
      accounts: [{ email: 'private-secret-user@example.com', isActive: true, quotaSnapshot: { pools: [] } }],
      rules: { autoSwitchEnabled: false }
    }),
    getComposerGlowSnapshot: () => ({
      lang: langRef.lang,
      config: { enabled: true, style: 'comet', trigger: 'has-text', periodSec: 3.8, arcRatio: 0.74, lineWidth: 1.7, glowIntensity: 0.92, typingPulse: true, disableHalo: false, colorPreset: 'video', weights: { blue: 54, green: 18, yellow: 9, red: 19 } }
    }),
    onNativeSettingChange: (k, v) => { sideEffects.push({ type: 'settingChange', k, v }); },
    onComposerGlowChange: (p) => { sideEffects.push({ type: 'glowChange', p }); },
    onComposerGlowReset: () => { sideEffects.push({ type: 'glowReset' }); },
    onNativeAction: (act, payload) => { sideEffects.push({ type: 'nativeAction', act, payload }); },
    onAccountsPageAction: (act, payload) => { sideEffects.push({ type: 'accountsAction', act, payload }); },
    onCheckUpdate: () => { sideEffects.push({ type: 'checkUpdate' }); },
    onApplyUpdate: () => { sideEffects.push({ type: 'applyUpdate' }); },
    onRestartHost: () => { sideEffects.push({ type: 'restartHost' }); },
    isProfileHomeEnabled: () => (opts.profileHomeEnabled !== undefined ? Boolean(opts.profileHomeEnabled) : true),
    onOpenProfileBilling: (payload) => { sideEffects.push({ type: 'openProfileBilling', payload }); return true; },
    applyStaticTranslations: (root) => {
      if (!root?.querySelectorAll) return;
      for (const el of root.querySelectorAll('[data-i18n]')) {
        const key = el.getAttribute('data-i18n');
        const val = t(key);
        if (val && val !== key) el.textContent = val;
      }
      for (const el of root.querySelectorAll('[data-i18n-aria]')) {
        const key = el.getAttribute('data-i18n-aria');
        const val = t(key);
        if (val && val !== key) el.setAttribute('aria-label', val);
      }
    }
  });
  return { ctrl, sideEffects, langRef, t };
}

/* =========================================================================
   1. 冷启动原生搜索、标题路径、键盘导航、自动展开折叠区与零副作用
   ========================================================================= */
test('冷启动未访问插件页即可原生搜索：标题/路径、键盘选择、自动展开折叠区且零副作用', async () => {
  const env = createFakeHostEnv();
  const { ctrl, sideEffects } = loadHostSettingsController(env);
  ctrl.start({ watchDom: false });

  // 尚未点开任何插件页：确认改名为 Context Viewer
  const navBtn = env.doc.getElementById('ag-cm-host-settings-nav');
  assert.ok(navBtn, '应挂载主入口');
  assert.equal(navBtn.textContent.trim(), 'Context Viewer');
  assert.equal(ctrl.getStateForTest().selected, false, '冷启动尚未访问插件页');

  // 1) 直接搜索「五槽位胶囊读数字号」
  env.simulateHostSearch('五槽位胶囊读数字号');
  await new Promise((r) => setTimeout(r, 10));
  const opts1 = env.searchResults.querySelectorAll('li[data-ag-search-result="true"]');
  assert.ok(opts1.length >= 1, '冷启动必须立即命中五槽位胶囊读数字号');
  assert.equal(opts1[0].children[0].textContent, '五槽位胶囊读数字号');
  assert.equal(opts1[0].children[1].textContent, 'Context Viewer › 顶栏与胶囊');
  assert.equal(env.searchResults.getAttribute('data-ag-has-plugin-results'), 'true');
  assert.equal(env.sidebar.getAttribute('data-ag-hs-search-active'), 'true');

  // 键盘 Enter 命中并打开正确子页
  env.searchInput.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
  await new Promise((r) => setTimeout(r, 15));
  const navState1 = ctrl.getSettingsNavigationStateForTest();
  assert.equal(navState1.activeCustomPage, 'settings');
  assert.equal(navState1.view, 'flat');
  assert.equal(navState1.subpage, 'panel');
  assert.equal(env.searchInput.value, '', '命中后应清空搜索框');
  assert.equal(sideEffects.length, 0, '搜索回车只导航，绝不触发任何业务副作用');

  // 2) 搜索折叠区设置：输入框流光「灯丝线宽」
  env.simulateHostSearch('灯丝线宽');
  await new Promise((r) => setTimeout(r, 10));
  const glowOpts = env.searchResults.querySelectorAll('li[data-ag-search-result="true"]');
  assert.ok(glowOpts.length >= 1, '应命中灯丝线宽');
  assert.equal(glowOpts[0].children[1].textContent, 'Context Viewer › 输入框流光');
  glowOpts[0].click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(ctrl.getActiveCustomPage(), 'composer-glow');
  const advBody = ctrl.getComposerGlowPageRoot().getElementById('ag-cg-advanced-body');
  assert.equal(advBody.hidden, false, '命中高级光学细项时必须自动展开折叠区');
  assert.equal(sideEffects.length, 0, '进入流光页细项不触发任何改动');

  // 3) 搜索账号页折叠区设置：「监控额度」和敏感操作「清理本地统计缓存」
  env.simulateHostSearch('监控额度');
  await new Promise((r) => setTimeout(r, 10));
  env.searchInput.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(ctrl.getActiveCustomPage(), 'accounts');
  assert.equal(ctrl.getAccountsPageRoot().getElementById('ag-ns-sec-accounts').open, true, '命中阈值规则细项必须自动展开 <details>');

  env.simulateHostSearch('清理本地统计缓存');
  await new Promise((r) => setTimeout(r, 10));
  env.searchInput.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(['about', 'updates'].includes(ctrl.getSettingsNavigationStateForTest().subpage));
  assert.equal(sideEffects.length, 0, '命中清理缓存只导航，绝不触发清理动作');

  // 4) 搜索同排不同目标：「账单地区」与「显示货币」分别命中
  env.simulateHostSearch('账单地区');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.searchResults.querySelectorAll('li[data-ag-search-result="true"]')[0].children[0].textContent, '账单地区');
  env.simulateHostSearch('显示货币');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.searchResults.querySelectorAll('li[data-ag-search-result="true"]')[0].children[0].textContent, '显示货币');
});

/* =========================================================================
   2. 无关词隔离、混合查询（原生 + 插件 + 键盘切换）、清空恢复与旧名别名
   ========================================================================= */
test('无关词不残留插件导航、混合查询原生与插件共存、键盘切换原生/插件并清空恢复', async () => {
  const env = createFakeHostEnv();
  const { ctrl } = loadHostSettingsController(env);
  ctrl.start({ watchDom: false });

  // 无关词搜索
  env.simulateHostSearch('zzzzzz_unrelated_xyz');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.sidebar.getAttribute('data-ag-hs-search-active'), 'true', '搜索态必须标记隐藏插件一级侧栏导航');
  assert.equal(env.sidebar.getAttribute('data-ag-hs-has-plugin-results'), null, '无关词无插件结果，保留原生空提示');
  assert.equal(env.searchResults.querySelectorAll('li[data-ag-search-result="true"]').length, 0);
  // 再次 syncModalMount 也不得把插件导航插进搜索区
  ctrl.syncModalMount();
  assert.equal(env.scrollCol.querySelector('#ag-cm-host-settings-nav'), null, '搜索态不得残留插件一级导航');

  // 混合查询「主题」：同时命中宿主原生「主题」和插件「插件与客户端主题」
  env.simulateHostSearch('主题');
  await new Promise((r) => setTimeout(r, 10));
  const allMix = env.searchResults.querySelectorAll('li[role="option"]');
  const nativeMix = allMix.filter((li) => li.getAttribute('data-ag-search-result') !== 'true');
  const pluginMix = allMix.filter((li) => li.getAttribute('data-ag-search-result') === 'true');
  assert.ok(nativeMix.length >= 1, '混合查询应包含宿主原生结果');
  assert.ok(pluginMix.length >= 1, '混合查询应包含插件结果');

  // ArrowDown 从第 0 项（原生）移动到第 1 项（插件）再回车
  env.searchInput.dispatchEvent({ type: 'keydown', key: 'ArrowDown', bubbles: true });
  assert.equal(allMix[1].getAttribute('aria-selected'), 'true');
  env.searchInput.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(['about', 'visual', 'appearance'].includes(ctrl.getSettingsNavigationStateForTest().subpage));

  // 再次混合查询「主题」，这次直接 Enter 选第 0 项原生项：必须退出插件页并触发原生项点击
  env.simulateHostSearch('主题');
  await new Promise((r) => setTimeout(r, 10));
  env.searchInput.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(env.clickedNativeItems.includes('theme'), true, '选中原生项必须触发原生点击');
  assert.equal(ctrl.isHostPageSelected(), false, '命中原生设置后必须退出插件页');

  // 纯原生结果下（无插件结果）在插件页内按 Enter，必须立即退出插件页还原原生右栏
  ctrl.activateHostPage({ page: 'settings', subpage: 'topbar' });
  assert.equal(ctrl.isHostPageSelected(), true);
  env.simulateHostSearch('screen reader');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.searchResults.querySelectorAll('li[data-ag-search-result="true"]').length, 0);
  env.searchInput.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(ctrl.isHostPageSelected(), false, '纯原生搜索结果按 Enter 时必须退出插件页');

  // 清空搜索后恢复 4 个插件一级导航
  env.simulateHostSearch('');
  await new Promise((r) => setTimeout(r, 40));
  ctrl.syncModalMount();
  assert.equal(env.sidebar.getAttribute('data-ag-hs-search-active'), null);
  assert.equal(ctrl.getStateForTest().mounted, true);

  // 旧名别名「Context Meter」与常用别名「TTFT」「TUN」可命中
  assert.ok(ctrl.searchSettingsForTest('Context Meter').length > 0, '旧名 Context Meter 应作为搜索别名命中');
  assert.ok(ctrl.searchSettingsForTest('TTFT').some((e) => e.id === 'topbar.capsuleMetricFontSize'), 'TTFT 别名应命中五槽位胶囊读数字号');
  assert.ok(ctrl.searchSettingsForTest('TUN').some((e) => e.id === 'network.proxyEnabled'), 'TUN 别名应命中免 TUN 代理');
});

/* =========================================================================
   3. 语言切换即时更新不重复 + 隐私红线检查 + 子页切换/返回/重开设置
   ========================================================================= */
test('语言切换结果刷新不重复、严禁收录敏感信息、子页切换与返回一致', async () => {
  const env = createFakeHostEnv();
  const langRef = { lang: 'zh-CN' };
  const { ctrl } = loadHostSettingsController(env, { langRef });
  ctrl.start({ watchDom: false });

  // 隐私红线：账号邮箱、代理 URL 值、本机路径、诊断正文不得出现在索引中
  const idxZh = ctrl.getSearchIndexForTest();
  const serialized = JSON.stringify(idxZh);
  assert.equal(serialized.includes('private-secret-user@example.com'), false, '索引严禁包含账号邮箱');
  assert.equal(serialized.includes('127.0.0.1:7897'), false, '索引严禁包含代理地址值');
  assert.equal(serialized.includes('SecretPrivatePath'), false, '索引严禁包含本机安装路径');

  // 切换语言到英文并搜索：结果更新为英文、零重复
  env.simulateHostSearch('capsule');
  await new Promise((r) => setTimeout(r, 10));
  langRef.lang = 'en';
  ctrl.renderPage();
  const enItems = env.searchResults.querySelectorAll('li[data-ag-search-result="true"]');
  assert.ok(enItems.length >= 2, '英文下搜索 capsule 应命中分类及具体设置');
  assert.ok(enItems.every((li) => {
    const p = li.children[1]?.textContent || '';
    return p === 'Context Viewer' || p.startsWith('Context Viewer › ');
  }), '英文结果面包屑应统一以 Context Viewer 开头');
  const enFontItem = enItems.find((li) => li.getAttribute('data-ag-search-id') === 'topbar.capsuleMetricFontSize');
  assert.ok(enFontItem, '英文下应命中 5-slot capsule metric font size');
  assert.equal(enFontItem.children[0].textContent, '5-slot capsule metric font size');
  assert.equal(enFontItem.children[1].textContent, 'Context Viewer › Top Bar & Capsule');
  // 重复渲染不得重复注入 li
  const countBefore = enItems.length;
  ctrl.renderPage();
  ctrl.syncHostSearchForTest();
  assert.equal(env.searchResults.querySelectorAll('li[data-ag-search-result="true"]').length, countBefore, '重复渲染与同步不得重复注册搜索结果');

  // 扁平标签直出切换校验（默认展开面板与顶栏 -> 切到压缩与内核 -> 切回面板与顶栏）
  env.simulateHostSearch('');
  await new Promise((r) => setTimeout(r, 40));
  ctrl.activateHostPage({ page: 'settings', subpage: 'panel' });
  const pgRoot = ctrl.getPageRoot();
  assert.equal(pgRoot.getElementById('ag-ns-hub').hidden, true);
  assert.equal(pgRoot.getElementById('ag-ns-sec-topbar').hidden, false, '面板与顶栏标签下应直接展开顶栏配置组');
  assert.equal(pgRoot.getElementById('ag-ns-sec-proxy').hidden, true, '其他扁平标签组应隐藏');

  pgRoot.getElementById('ag-ns-flat-tab-kernel').click();
  assert.equal(pgRoot.getElementById('ag-ns-sec-proxy').hidden, false, '切换到压缩与内核标签后应直接展示内核代理组');
  assert.equal(pgRoot.getElementById('ag-ns-sec-topbar').hidden, true, '原面板与顶栏组应隐藏');

  pgRoot.getElementById('ag-ns-flat-tab-panel').click();
  assert.equal(pgRoot.getElementById('ag-ns-sec-topbar').hidden, false, '切回面板与顶栏标签应立即恢复展示');
});

/* =========================================================================
   4. 独立覆盖率审计：直接从 4 个页面真实 DOM 扫描功能，与已注册索引逐项对账 (N/N)
   ========================================================================= */
test('独立覆盖检查：从实际渲染 DOM 与展开折叠区独立清点功能，与搜索索引逐项比对达到 N/N', async () => {
  const env = createFakeHostEnv();
  const { ctrl } = loadHostSettingsController(env, { toolsAvailable: false });
  ctrl.start({ watchDom: false });
  // 确保 4 个页面 DOM 均已实际构建挂载
  ctrl.activateHostPage({ page: 'settings' });
  ctrl.activateHostPage({ page: 'compaction' });
  ctrl.activateHostPage({ page: 'accounts' });
  ctrl.activateHostPage({ page: 'composer-glow' });

  // 从实际渲染的 Shadow DOM 独立提取每一页应收录的用户可查找功能目标
  const nsRoot = ctrl.getPageRoot();
  const cpRoot = ctrl.getCompactPageRoot();
  const acRoot = ctrl.getAccountsPageRoot();
  const cgRoot = ctrl.getComposerGlowPageRoot();

  const expectedTargets = [];
  const addExp = (bucket, targetKey) => expectedTargets.push({ bucket, targetKey });

  // A. 独立扫描 Context Viewer 8 个子页 DOM（包含展开颜色折叠区后的全部色块和重置按钮）
  assert.equal(nsRoot.getElementById('ag-ns-sec-billing'), null, '设置页不得保留旧「订阅与费用估算」区块');
  for (const grp of nsRoot.querySelectorAll('[data-ag-ns-subpage]')) {
    const subpage = grp.getAttribute('data-ag-ns-subpage');
    for (const row of grp.querySelectorAll('.ag-ns-row')) {
      if (!row.id) continue;
      addExp(subpage, row.id);
      if (row.id === 'ag-ns-row-shortcuts') {
        addExp(subpage, 'ag-hs-btn-open-quota');
        addExp(subpage, 'ag-hs-btn-open-tokens');
      }
    }
  }
  // 展开颜色折叠区独立扫描
  for (const pick of nsRoot.querySelectorAll('[data-ag-ns-color-pick]')) {
    const ck = pick.getAttribute('data-ag-ns-color-pick');
    if (ck === 'cliIcon') continue; // 属于 CLI 图标颜色同一行内控件
    addExp('appearance', `[data-ag-ns-color-pick="${ck}"]`);
  }
  if (nsRoot.getElementById('ag-ns-reset-colors')) addExp('appearance', 'ag-ns-reset-colors');

  // B. 独立扫描压缩进度页
  addExp('compaction-page', 'ag-cp-root');
  for (const secId of ['ag-cp-sec-live', 'ag-cp-sec-context', 'ag-cp-sec-events']) {
    if (cpRoot.getElementById(secId)) addExp('compaction-page', secId);
  }
  if (cpRoot.getElementById('ag-cp-btn-manual-compact')) addExp('compaction-page', 'ag-cp-btn-manual-compact');

  // C. 独立扫描账号与额度页（含展开两个 <details> 折叠区；排除 toolsAvailable=false 隐藏条件项与每轮额度统计镜像行）
  addExp('accounts-page', 'ag-ac-root');
  for (const id of [
    'ag-ac-btn-refresh', 'ag-ac-btn-switch-best', 'ag-ac-btn-import-current',
    'ag-ac-btn-add', 'ag-ac-search', 'ag-ac-btn-hide-email', 'ag-ac-view-toggle',
    'ag-ac-row-directBackupAccountQuotaQueryEnabled',
    'ag-ns-sec-accounts', 'ag-ns-row-autoSwitchEnabled', 'ag-ac-row-autoSwitchTarget',
    'ag-ac-row-autoSwitchRule', 'ag-ac-row-autoSwitchCandidates', 'ag-ac-sec-compare'
  ]) {
    const node = acRoot.getElementById(id);
    assert.ok(node, `账号与额度页应存在真实 DOM 节点 #${id}`);
    addExp('accounts-page', id);
  }
  // 确认条件项 importTools 在 toolsAvailable=false 时确实 hidden 且未被收录
  assert.equal(acRoot.getElementById('ag-ac-btn-import-tools').hidden, true);

  // D. 独立扫描输入框流光页（含展开高级光学折叠区后的全部设置行）
  addExp('composer-glow', 'ag-cg-root');
  if (cgRoot.getElementById('ag-cg-preview-stage')) addExp('composer-glow', 'ag-cg-preview-stage');
  for (const row of cgRoot.querySelectorAll('.ag-ns-row')) {
    if (row.id) addExp('composer-glow', row.id);
  }

  // 与已注册搜索索引双向核验
  const registered = ctrl.getSearchIndexForTest();
  // 校验索引 ID 唯一无重复
  const seenIds = new Set();
  const duplicateIds = [];
  for (const item of registered) {
    if (seenIds.has(item.id)) duplicateIds.push(item.id);
    seenIds.add(item.id);
  }
  assert.deepEqual(duplicateIds, [], '搜索索引不得存在重复 ID');
  assert.equal(registered.some((e) => e.id === 'accountsPage.importTools'), false, 'toolsAvailable=false 时不得收录条件隐藏项 importTools');

  // 逐项核对覆盖与实际搜索 + 落点可达性
  const missing = [];
  const broken = [];
  for (const exp of expectedTargets) {
    const matchEntry = registered.find((e) => (e.targetSelector || e.targetId) === exp.targetKey);
    if (!matchEntry) {
      missing.push(exp);
      continue;
    }
    // 1. 能被自身标题搜到
    const searchHits = ctrl.searchSettingsForTest(matchEntry.label);
    if (!searchHits.some((h) => h.id === matchEntry.id)) {
      broken.push({ ...exp, reason: 'not_found_by_label', label: matchEntry.label });
      continue;
    }
    // 2. 导航后目标页/子页正确且目标节点存在
    const navOk = ctrl.navigateToSearchEntryForTest(matchEntry.id);
    if (!navOk) {
      broken.push({ ...exp, reason: 'navigate_failed' });
      continue;
    }
    const targetPage = matchEntry.page || 'settings';
    const root = targetPage === 'compaction'
      ? cpRoot
      : (targetPage === 'accounts' ? acRoot : (targetPage === 'composer-glow' ? cgRoot : nsRoot));
    const el = matchEntry.targetSelector
      ? root.querySelector(matchEntry.targetSelector)
      : root.getElementById(matchEntry.targetId);
    if (!el) {
      broken.push({ ...exp, reason: 'missing_dom_target' });
    }
  }

  assert.deepEqual(missing, [], `独立 DOM 覆盖检查发现遗漏项: ${JSON.stringify(missing)}`);
  assert.deepEqual(broken, [], `独立 DOM 覆盖检查发现失效落点: ${JSON.stringify(broken)}`);
  assert.ok(expectedTargets.length >= 85, `应收录功能总数应符合实盘规模，实得 ${expectedTargets.length}`);

  // 条件项开启时 (toolsAvailable=true) 应动态收录 importTools
  const env2 = createFakeHostEnv();
  const { ctrl: ctrl2 } = loadHostSettingsController(env2, { toolsAvailable: true });
  ctrl2.start({ watchDom: false });
  assert.equal(ctrl2.getSearchIndexForTest().some((e) => e.id === 'accountsPage.importTools'), true, 'toolsAvailable=true 时应收录导入 Tools');
});

test('8. 纯插件词（如「压缩」）在原生结果列表被卸载时自动挂载兜底结果列表，重复同步不重建节点且左键按下即稳定跳转', () => {
  const env = createFakeHostEnv();
  const { ctrl } = loadHostSettingsController(env);
  ctrl.start({ watchDom: false });

  // 模拟宿主原生无匹配时直接卸载原生 results，只保留空提示
  env.searchResults.remove();
  env.searchInput.value = '压缩';
  ctrl.syncHostSearchForTest();

  const fallbackList = env.sidebar.querySelector('ul[data-ag-search-fallback-list="true"]');
  assert.ok(fallbackList, '原生结果列表不存在时必须创建插件兜底结果列表，不能出现左侧全白');
  const firstPluginLi = fallbackList.querySelector('li[data-ag-search-result="true"]');
  assert.ok(firstPluginLi, '搜「压缩」必须展示插件压缩相关设置项');

  // 模拟高频同步刷新：同一查询不得销毁重建 <li>，防止点击在 mousedown→mouseup 间失效
  ctrl.syncHostSearchForTest();
  const firstPluginLiAfter = fallbackList.querySelector('li[data-ag-search-result="true"]');
  assert.equal(firstPluginLiAfter, firstPluginLi, '同一查询同步不得销毁重建已有搜索结果节点');

  // 模拟真实鼠标左键 mousedown 触发跳转
  firstPluginLiAfter.dispatchEvent({ type: 'mousedown', button: 0, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
  const navAfterClick = ctrl.getSettingsNavigationStateForTest();
  assert.ok(navAfterClick.activeCustomPage === 'settings' || navAfterClick.activeCustomPage === 'compaction', '点击「压缩」搜索结果后必须成功打开对应插件设置页');
  assert.equal(ctrl.getStateForTest().selected, true, '点击后插件页必须处于激活态');

  // 验证字体继承宿主客户端而非硬编码 Microsoft YaHei
  const uiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.match(uiSrc, /font-family:\s*var\(--ag-host-font-family,\s*inherit\);/, '设置页根宿主必须继承宿主客户端字体栈');
});

test('9. 订阅费用统一至个人用量主页：移除设置页旧费用卡、改名账号与额度并区分路径、搜索直达主页且关闭主页时不静默改开关', () => {
  const envOn = createFakeHostEnv();
  const { ctrl: ctrlOn, sideEffects: fxOn } = loadHostSettingsController(envOn, { profileHomeEnabled: true });
  ctrlOn.start({ watchDom: false });

  // 1) 「账号与额度」子页与侧栏独立页通过完整路径明确区分
  const accHits = ctrlOn.searchSettingsForTest('账号与额度');
  const subCatHit = accHits.find((e) => e.id === 'category.accounts');
  const sidebarPageHit = accHits.find((e) => e.id === 'accountsPage.page');
  assert.ok(subCatHit, '搜索「账号与额度」应命中 Context Viewer 子页');
  assert.ok(sidebarPageHit, '搜索「账号与额度」应命中侧栏独立页');
  assert.equal(subCatHit.path, 'Context Viewer › 账号与额度');
  assert.equal(sidebarPageHit.path, '设置 › 账号与额度');
  assert.notEqual(subCatHit.path, sidebarPageHit.path, '两个同名去向必须通过完整路径区分');

  // 2) 开启个人主页时，搜索「订阅档位」「账单地区」「显示货币」直达个人主页并定位对应字段
  for (const [kw, expectedId, expectedField] of [
    ['订阅档位', 'accounts.planTier', 'tier'],
    ['账单地区', 'accounts.billingRegion', 'region'],
    ['显示货币', 'accounts.displayCurrency', 'currency']
  ]) {
    const hits = ctrlOn.searchSettingsForTest(kw);
    const hit = hits.find((e) => e.id === expectedId);
    assert.ok(hit, `搜「${kw}」应命中 ${expectedId}`);
    assert.equal(hit.page, 'profile-billing');
    assert.equal(hit.path, '个人 Token 用量主页 › 套餐价格');
    const navOk = ctrlOn.navigateToSearchEntryForTest(hit.id);
    assert.equal(navOk, true);
    const lastFx = fxOn[fxOn.length - 1];
    assert.equal(lastFx.type, 'openProfileBilling');
    assert.equal(lastFx.payload.focusField, expectedField);
  }

  // 3) 关闭个人主页时，搜索费用项不得静默打开开关，而是定位到「个人 Token 用量主页」开关行并给出明确去向与提示
  const envOff = createFakeHostEnv();
  const { ctrl: ctrlOff, sideEffects: fxOff } = loadHostSettingsController(envOff, { profileHomeEnabled: false });
  ctrlOff.start({ watchDom: false });
  const offHits = ctrlOff.searchSettingsForTest('订阅档位');
  const offTier = offHits.find((e) => e.id === 'accounts.planTier');
  assert.ok(offTier, '关闭个人主页时仍可搜到订阅档位');
  assert.equal(offTier.page, 'settings');
  assert.equal(offTier.subpage, 'session');
  assert.equal(offTier.targetId, 'ag-ns-row-profile-home-enabled');
  assert.match(offTier.path, /会话与面板.*个人 Token 用量主页/);
  ctrlOff.navigateToSearchEntryForTest(offTier.id);
  const navState = ctrlOff.getSettingsNavigationStateForTest();
  assert.equal(navState.activeCustomPage, 'settings');
  assert.ok(['sidebar', 'session'].includes(navState.subpage));
  assert.equal(fxOff.some((e) => e.type === 'settingChange'), false, '关闭个人主页时严禁静默修改 profileHomeEnabled 开关');
  assert.equal(fxOff.some((e) => e.type === 'openProfileBilling'), false, '关闭个人主页时不得打开个人主页');
  assert.equal(fxOff.some((e) => e.type === 'nativeAction' && e.act === 'showToast'), true, '应给出开启个人主页的明确提示');
});

test('10. 提问导航悬浮条开关支持中英文搜索直达会话设置，且嵌入 IDE 不可用时自动隐藏索引项', () => {
  const env = createFakeHostEnv();
  const { ctrl } = loadHostSettingsController(env, { questionNavCapsuleAvailable: true });
  ctrl.start({ watchDom: false });

  for (const kw of ['提问导航', '悬浮条', '书签', 'question navigation', 'bookmarks']) {
    const hits = ctrl.searchSettingsForTest(kw);
    const hit = hits.find((e) => e.id === 'cvSession.questionNavCapsuleEnabled');
    assert.ok(hit, `搜索「${kw}」应命中 cvSession.questionNavCapsuleEnabled`);
    assert.equal(hit.subpage, 'session');
    assert.equal(hit.targetId, 'ag-ns-row-question-nav-capsule-enabled');
  }

  const envEmbedded = createFakeHostEnv();
  const { ctrl: ctrlEmbedded } = loadHostSettingsController(envEmbedded, { questionNavCapsuleAvailable: false });
  ctrlEmbedded.start({ watchDom: false });
  const embeddedHits = ctrlEmbedded.searchSettingsForTest('提问导航');
  assert.equal(
    embeddedHits.some((e) => e.id === 'cvSession.questionNavCapsuleEnabled'),
    false,
    '嵌入 IDE 不挂载悬浮条时，搜索索引不应暴露无效开关'
  );
});
