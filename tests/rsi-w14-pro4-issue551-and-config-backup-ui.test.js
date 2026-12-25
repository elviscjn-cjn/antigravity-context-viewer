'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const modulesConfig = require('../lib/modules-config.js');
const settingsUi = require('../src/renderer/context-settings-ui.js');
const cbsUi = require('../src/renderer/config-backup-sync-ui.js');
const { buildRenderer } = require('../scripts/build-renderer.js');
const { PANEL_LANGUAGES, extractPlaceholders } = require('../scripts/check-locales.js');
const { runStrictI18nAudit } = require('../scripts/check-i18n-strict.js');

const NEW_I18N_KEYS = [
  'ns.geminiReset.title',
  'ns.geminiReset.desc',
  'ns.geminiReset.cardTitle',
  'ns.geminiReset.scopeAll',
  'ns.geminiReset.daysAgo',
  'ns.geminiReset.today',
  'ns.geminiReset.loading',
  'ns.geminiReset.empty',
  'ns.geminiReset.error',
  'ns.geminiReset.viewPost',
  'ns.geminiReset.refresh',
  'ns.geminiReset.sourcePrefix',
  'cfgSync.previewPassphraseRequired',
  'cfgSync.section.modulesConfig',
  'cfgSync.section.userMetadata'
];

const COLOR_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function loadI18nRuntime() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const ctx = vm.createContext({
    console, Intl, URL, Date, Math, JSON, Object, Array, Map, Set, RegExp, String, Number, Boolean
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(
    i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles))
      + '\nglobalThis.__tForLang = tForLang;\nglobalThis.__PANEL_I18N = PANEL_I18N;',
    ctx
  );
  return {
    tForLang: (lang, key, vars) => ctx.__tForLang(lang, key, vars),
    makeT: (lang) => (key, vars) => ctx.__tForLang(lang, key, vars),
    panelI18n: ctx.__PANEL_I18N,
    bundles
  };
}

function createMiniDom(htmlText) {
  const winListeners = new Map();
  const dispatchedEvents = [];
  const storageMap = new Map();
  let focusedEl = null;

  const win = {
    localStorage: {
      getItem: (k) => (storageMap.has(String(k)) ? storageMap.get(String(k)) : null),
      setItem: (k, v) => { storageMap.set(String(k), String(v)); },
      removeItem: (k) => { storageMap.delete(String(k)); }
    },
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev) {
      dispatchedEvents.push(ev);
      const list = (winListeners.get(ev.type) || []).slice();
      for (const fn of list) fn(ev);
      return true;
    }
  };

  const doc = {
    nodeType: 9,
    defaultView: win,
    elementsById: new Map(),
    body: null,
    documentElement: null,
    get activeElement() { return focusedEl; },
    createElement(tag) {
      return createElementImpl(tag);
    },
    createElementNS(_ns, tag) {
      return createElementImpl(tag);
    },
    getElementById(id) {
      return doc.elementsById.get(String(id)) || null;
    }
  };

  function matchesSingleSelector(node, sel) {
    const s = String(sel || '').trim();
    if (!s || node.nodeType !== 1) return false;
    if (s.startsWith('#')) return node.id === s.slice(1);
    if (s.startsWith('.')) return node.classList.contains(s.slice(1));
    const attrPrefix = s.match(/^\[([a-zA-Z0-9_-]+)\^="([^"]*)"\]$/);
    if (attrPrefix) {
      const val = node.getAttribute(attrPrefix[1]);
      return typeof val === 'string' && val.startsWith(attrPrefix[2]);
    }
    const attrEq = s.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
    if (attrEq) return node.getAttribute(attrEq[1]) === attrEq[2];
    const attrOnly = s.match(/^\[([a-zA-Z0-9_-]+)\]$/);
    if (attrOnly) return node.hasAttribute(attrOnly[1]);
    const tagAttr = s.match(/^([a-zA-Z0-9-]+)\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
    if (tagAttr) {
      if (node.tagName !== tagAttr[1].toUpperCase()) return false;
      if (tagAttr[3] !== undefined) return node.getAttribute(tagAttr[2]) === tagAttr[3];
      return node.hasAttribute(tagAttr[2]);
    }
    return node.tagName === s.toUpperCase();
  }

  function matchesSelectorList(node, selector) {
    const parts = String(selector || '').split(',').map((p) => p.trim()).filter(Boolean);
    return parts.some((part) => matchesSingleSelector(node, part));
  }

  function createElementImpl(tag) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const datasetObj = {};
    const el = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      ownerDocument: doc,
      parentElement: null,
      parentNode: null,
      children: [],
      hidden: false,
      disabled: false,
      checked: false,
      value: '',
      placeholder: '',
      title: '',
      type: '',
      tabIndex: 0,
      files: [],
      style: {
        setProperty(k, v) { this[String(k)] = String(v ?? ''); },
        removeProperty(k) { delete this[String(k)]; }
      },
      dataset: datasetObj,
      isConnected: true,
      _textContent: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const prev = attrs.get('id');
        if (prev && doc.elementsById.get(prev) === el) doc.elementsById.delete(prev);
        attrs.set('id', String(v || ''));
        if (v) doc.elementsById.set(String(v), el);
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          if (force === undefined) {
            if (classes.has(c)) { classes.delete(c); return false; }
            classes.add(c); return true;
          }
          if (force) classes.add(c); else classes.delete(c);
          return Boolean(force);
        }
      },
      get textContent() {
        if (!el.children.length) return el._textContent;
        return el._textContent + el.children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el._textContent = String(v ?? '');
        el.children = [];
      },
      set innerHTML(v) {
        el.children = [];
        el._textContent = String(v || '').replace(/<[^>]+>/g, '');
      },
      get innerHTML() {
        return el._textContent;
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id' && val) doc.elementsById.set(val, el);
        if (key === 'class') el.className = val;
        if (key === 'hidden') el.hidden = true;
        if (key === 'type') el.type = val;
        if (key === 'placeholder') el.placeholder = val;
        if (key === 'title') el.title = val;
        if (key === 'value') el.value = val;
        if (key === 'tabindex') el.tabIndex = Number(val);
        if (key.startsWith('data-')) {
          const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          datasetObj[camel] = val;
        }
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key === 'hidden') el.hidden = false;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      insertBefore(newNode, refNode) {
        if (!newNode) return newNode;
        if (newNode.parentElement) newNode.remove();
        newNode.parentElement = el;
        newNode.parentNode = el;
        if (!refNode) {
          el.children.push(newNode);
          return newNode;
        }
        const idx = el.children.indexOf(refNode);
        if (idx < 0) el.children.push(newNode);
        else el.children.splice(idx, 0, newNode);
        return newNode;
      },
      replaceChildren(...nodes) {
        for (const c of el.children) {
          c.parentElement = null;
          c.parentNode = null;
        }
        el.children = [];
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (!el.parentElement) return;
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
        el.parentNode = null;
      },
      focus() {
        focusedEl = el;
      },
      closest(selector) {
        let cur = el;
        while (cur) {
          if (matchesSelectorList(cur, selector)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatchEvent(ev) {
        const event = ev || { type: '' };
        if (!event.target) event.target = el;
        if (!event.stopPropagation) event.stopPropagation = () => {};
        if (!event.preventDefault) event.preventDefault = () => {};
        const list = listeners.get(event.type) || [];
        for (const fn of list) fn(event);
        return true;
      },
      click() {
        if (el.disabled) return;
        el.dispatchEvent({ type: 'click', target: el, stopPropagation() {}, preventDefault() {} });
      },
      querySelectorAll(selector) {
        const out = [];
        const walk = (node) => {
          for (const c of node.children) {
            if (matchesSelectorList(c, selector)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(selector) {
        return el.querySelectorAll(selector)[0] || null;
      },
      getElementById(id) {
        const hit = doc.elementsById.get(String(id));
        if (!hit) return null;
        return el.contains(hit) ? hit : null;
      }
    };
    return el;
  }

  function decodeEntities(s) {
    return String(s || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.body);
  const root = doc.createElement('div');
  doc.body.appendChild(root);

  const VOID_TAGS = new Set(['input', 'br', 'hr', 'img', 'meta', 'link', 'line', 'polyline', 'rect', 'path', 'circle']);
  const noComments = String(htmlText || '').replace(/<!--[\s\S]*?-->/g, '');
  const stack = [root];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(noComments)) !== null) {
    const parent = stack[stack.length - 1];
    if (m[5] !== undefined) {
      const txt = decodeEntities(m[5]).replace(/\s+/g, ' ');
      if (txt.trim()) parent._textContent += txt.trim();
      continue;
    }
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();
    const rawAttrs = m[3] || '';
    const selfClose = m[4] === '/' || VOID_TAGS.has(tag);
    if (isClose) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === tag.toUpperCase()) {
          stack.splice(i);
          break;
        }
      }
      continue;
    }
    const el = doc.createElement(tag);
    const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*"([^"]*)"|\s*=\s*'([^']*)')?/g;
    let am;
    while ((am = attrRe.exec(rawAttrs)) !== null) {
      const aName = am[1];
      const aVal = am[2] !== undefined ? decodeEntities(am[2]) : (am[3] !== undefined ? decodeEntities(am[3]) : '');
      el.setAttribute(aName, aVal);
    }
    parent.appendChild(el);
    if (!selfClose) stack.push(el);
  }

  return { doc, root, win, dispatchedEvents, getFocused: () => focusedEl };
}

test('modules-config: 回退版本与当前 package.json 一致且 geminiResetAnnouncementEnabled 默认严格关闭并做布尔校验', () => {
  const src = fs.readFileSync(path.join(ROOT, 'lib', 'modules-config.js'), 'utf8');
  const pkgVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const escapedVer = pkgVer.replace(/\./g, '\\.');
  assert.match(src, new RegExp(`const FALLBACK_PROJECT_VERSION = '${escapedVer}';`));
  assert.match(src, new RegExp(`const FALLBACK_DISPLAY_VERSION = '${escapedVer}';`));
  assert.equal(modulesConfig.DEFAULT_CONFIG.modules.meter.geminiResetAnnouncementEnabled, false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w14-pro4-mc-'));
  try {
    const cfgPath = path.join(tmpDir, 'modules.json');
    const loadedDefault = modulesConfig.loadModulesConfig({ configPath: cfgPath, persistDefaults: false, allowLegacyMigration: false });
    assert.equal(loadedDefault.modules.meter.geminiResetAnnouncementEnabled, false);

    assert.equal(modulesConfig.validateModulesSchema({
      modules: { meter: { enabled: true, geminiResetAnnouncementEnabled: 'yes' } }
    }).ok, false);
    assert.equal(modulesConfig.validateModulesSchema({
      modules: { meter: { enabled: true, geminiResetAnnouncementEnabled: true } }
    }).ok, true);

    fs.writeFileSync(cfgPath, JSON.stringify({
      schemaVersion: modulesConfig.SCHEMA_VERSION,
      modules: { meter: { enabled: true, geminiResetAnnouncementEnabled: true } }
    }), 'utf8');
    const loadedOn = modulesConfig.loadModulesConfig({ configPath: cfgPath, bypassCache: true, allowLegacyMigration: false });
    assert.equal(loadedOn.modules.meter.geminiResetAnnouncementEnabled, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #551: 默认关闭零网络请求，开启后桥接优先与只读回退渲染公告、防 XSS 与非 https 拦截', async () => {
  settingsUi.resetGeminiResetAnnouncementStateForTest();
  const i18n = loadI18nRuntime();
  const wrappedHtml = '<div id="ac-host">' + settingsUi.buildHostAccountsPageHtml() + '</div><div id="ns-host">' + settingsUi.buildNativeSettingsPageHtml() + '</div>';
  const { root, doc, win } = createMiniDom(wrappedHtml);
  const acRoot = root.getElementById('ac-host');
  const nsRoot = root.getElementById('ns-host');

  const bridgeCalls = [];
  const fetchCalls = [];
  const openedUrls = [];
  let changeCalls = [];

  const mockPayload = {
    ok: true,
    data: {
      days_since_last: 3,
      latest_reset: {
        announced_at: '2026-12-22T08:30:00.000Z',
        scope: 'all',
        text: 'Global quota reset applied <img src=x onerror=alert(1)> for everyone.',
        source_url: 'https://x.com/googleai/status/202612220001'
      }
    }
  };

  const mockHostTransport = {
    async invoke(route, body) {
      bridgeCalls.push({ route, body });
      return mockPayload;
    }
  };

  const mockFetch = async (url, init) => {
    fetchCalls.push({ url, init });
    return { ok: true, status: 200, json: async () => mockPayload };
  };

  settingsUi.initHostAccountsPage(acRoot, {
    t: i18n.makeT('zh-CN'),
    hostTransport: mockHostTransport,
    fetch: mockFetch,
    onOpenExternal: (u) => openedUrls.push(u),
    onChange: (key, val) => {
      changeCalls.push({ key, val });
      return { ok: true };
    }
  });
  settingsUi.initContextSettingsUI(nsRoot, {
    t: i18n.makeT('zh-CN'),
    hostTransport: mockHostTransport,
    fetch: mockFetch,
    onOpenExternal: (u) => openedUrls.push(u),
    onChange: (key, val) => {
      changeCalls.push({ key, val });
      return { ok: true };
    }
  });

  const quotaGroup = nsRoot.getElementById('ag-ns-sec-quota-prefs');
  quotaGroup.hidden = false;

  const fixedFirstNowMs = Date.parse('2026-12-25T10:00:00.000Z');
  settingsUi.renderHostAccountsPage(acRoot, {
    lang: 'zh-CN',
    nowMs: fixedFirstNowMs,
    rendererVersion: '1.1.40',
    accounts: [],
    geminiResetAnnouncementEnabled: false
  });
  settingsUi.renderContextSettingsUI(nsRoot, {
    lang: 'zh-CN',
    nowMs: fixedFirstNowMs,
    rendererVersion: '1.1.40',
    settings: { geminiResetAnnouncementEnabled: false }
  });

  assert.equal(acRoot.getElementById('ag-ac-sw-geminiResetAnnouncementEnabled').getAttribute('aria-checked'), 'false');
  assert.equal(nsRoot.getElementById('ag-ns-sw-geminiResetAnnouncementEnabled').getAttribute('aria-checked'), 'false');
  assert.equal(acRoot.getElementById('ag-ac-gemini-reset-card').hidden, true);
  assert.equal(nsRoot.getElementById('ag-ns-gemini-reset-card').hidden, true);
  assert.equal(bridgeCalls.length, 0);
  assert.equal(fetchCalls.length, 0);

  const skippedRes = await settingsUi.fetchGeminiResetStatus({ enabled: false, hostTransport: mockHostTransport, fetch: mockFetch });
  assert.equal(skippedRes.skipped, true);
  assert.equal(bridgeCalls.length, 0);
  assert.equal(fetchCalls.length, 0);

  acRoot.getElementById('ag-ac-sw-geminiResetAnnouncementEnabled').click();
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(bridgeCalls.length, 1);
  assert.equal(bridgeCalls[0].route, '/gemini-reset-status');
  assert.equal(fetchCalls.length, 0);
  assert.equal(acRoot.getElementById('ag-ac-sw-geminiResetAnnouncementEnabled').getAttribute('aria-checked'), 'true');
  assert.equal(nsRoot.getElementById('ag-ns-sw-geminiResetAnnouncementEnabled').getAttribute('aria-checked'), 'true');

  const acCard = acRoot.getElementById('ag-ac-gemini-reset-card');
  const nsCard = nsRoot.getElementById('ag-ns-gemini-reset-card');
  assert.equal(acCard.hidden, false);
  assert.equal(nsCard.hidden, false);
  assert.match(acCard.textContent, /最近一次全员额度重置/);
  assert.match(acCard.textContent, /全员/);
  assert.match(acCard.textContent, /3 天前/);
  assert.match(acCard.textContent, /<img src=x onerror=alert\(1\)>/);
  assert.equal(acCard.querySelectorAll('img').length, 0);

  const postBtn = acCard.querySelector('[data-gemini-reset-action="open-post"]');
  assert.ok(postBtn);
  postBtn.click();
  assert.equal(openedUrls[0], 'https://x.com/googleai/status/202612220001');

  const sourceBtnZh = acCard.querySelector('[data-gemini-reset-action="open-source"]');
  assert.ok(sourceBtnZh);
  sourceBtnZh.click();
  assert.equal(openedUrls[1], 'https://gemini-resets.com/zh-CN?ref=gh-agy-context-viewer');
  assert.equal(settingsUi.resolveGeminiResetSourceUrl('en'), 'https://gemini-resets.com/?ref=gh-agy-context-viewer');
  assert.equal(settingsUi.resolveGeminiResetSourceUrl('ja'), 'https://gemini-resets.com/?ref=gh-agy-context-viewer');
  assert.equal(settingsUi.resolveGeminiResetSourceUrl('zh-TW'), 'https://gemini-resets.com/zh-CN?ref=gh-agy-context-viewer');

  const refreshBtn = acCard.querySelector('[data-gemini-reset-action="refresh"]');
  assert.ok(refreshBtn);
  refreshBtn.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(bridgeCalls.length, 2);
  assert.equal(bridgeCalls[1].body.force, true);

  assert.equal(settingsUi.validateGeminiResetHttpsUrl('javascript:alert(1)'), '');
  assert.equal(settingsUi.validateGeminiResetHttpsUrl('http://gemini-resets.com/post'), '');
  assert.equal(settingsUi.validateGeminiResetHttpsUrl('data:text/html,<h1>x</h1>'), '');
  assert.equal(settingsUi.validateGeminiResetHttpsUrl('file:///C:/Windows/win.ini'), '');
  assert.equal(settingsUi.validateGeminiResetHttpsUrl('https://gemini-resets.com/post'), 'https://gemini-resets.com/post');

  settingsUi.resetGeminiResetAnnouncementStateForTest();
  const twoHoursAgoIso = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
  await settingsUi.syncGeminiResetAnnouncementCards(acRoot, {
    enabled: true,
    force: true,
    lang: 'en',
    t: i18n.makeT('en'),
    fetch: async (url, init) => {
      fetchCalls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          latest_reset: {
            announced_at: twoHoursAgoIso,
            scope: 'all',
            days_since_last: 0,
            text: 'Unsafe URL should be dropped',
            source_url: 'javascript:alert(1)'
          }
        })
      };
    },
    onOpenExternal: (u) => openedUrls.push(u)
  });

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, 'https://gemini-resets.com/api/v1/status?ref=gh-agy-context-viewer');
  assert.deepEqual(fetchCalls[0].init, { credentials: 'omit' });
  assert.equal(acCard.querySelector('[data-gemini-reset-action="open-post"]'), null);
  assert.match(acCard.textContent, /2h ago/);
  assert.doesNotMatch(acCard.textContent, /Loading latest reset announcement/);
  assert.equal(acCard.querySelector('[data-gemini-reset-action="open-source"]').getAttribute('data-href'), 'https://gemini-resets.com/?ref=gh-agy-context-viewer');

  const rollbackDom = createMiniDom(settingsUi.buildHostAccountsPageHtml());
  settingsUi.resetGeminiResetAnnouncementStateForTest();
  settingsUi.initHostAccountsPage(rollbackDom.root, {
    t: i18n.makeT('zh-CN'),
    hostTransport: mockHostTransport,
    onChange: async () => ({ ok: false, error: 'PERSIST_FAILED' })
  });
  settingsUi.renderHostAccountsPage(rollbackDom.root, {
    lang: 'zh-CN',
    rendererVersion: '1.1.40',
    accounts: [],
    geminiResetAnnouncementEnabled: false
  });
  rollbackDom.root.getElementById('ag-ac-sw-geminiResetAnnouncementEnabled').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(rollbackDom.root.getElementById('ag-ac-sw-geminiResetAnnouncementEnabled').getAttribute('aria-checked'), 'false');
  assert.equal(rollbackDom.root.getElementById('ag-ac-gemini-reset-card').hidden, true);
  assert.ok(win);
  assert.ok(doc);
  assert.ok(changeCalls.length >= 1);
});

test('Issue #551: v1.1.40 动态 New 徽标在 1.1.40 显示并在 1.1.41 自动消失且保留 v1.1.40 标签，搜索索引可命中', () => {
  assert.equal(settingsUi.SETTING_SINCE_VERSIONS['ag-ac-row-geminiResetAnnouncementEnabled'], '1.1.40');
  assert.equal(settingsUi.SETTING_SINCE_VERSIONS['ag-ns-row-geminiResetAnnouncementEnabled'], '1.1.40');
  assert.equal(settingsUi.resolveSettingSinceVersion('geminiResetAnnouncementEnabled'), '1.1.40');
  assert.equal(settingsUi.isSettingNewInCurrentVersion('1.1.40', '1.1.40'), true);
  assert.equal(settingsUi.isSettingNewInCurrentVersion('1.1.40', '1.1.41'), false);

  const combinedHtml = settingsUi.buildHostAccountsPageHtml() + '\n' + settingsUi.buildNativeSettingsPageHtml();
  const { root } = createMiniDom(combinedHtml);

  settingsUi.syncSettingVersionBadges(root, { currentVersion: '1.1.40', showVersionTags: true });
  for (const rowId of ['ag-ac-row-geminiResetAnnouncementEnabled', 'ag-ns-row-geminiResetAnnouncementEnabled']) {
    const row = root.getElementById(rowId);
    const newBadge = row.querySelector('.ag-setting-new-badge');
    const verTag = row.querySelector('.ag-setting-ver-tag');
    assert.ok(newBadge, `${rowId} 在 1.1.40 应显示 New 徽标`);
    assert.equal(newBadge.textContent, 'New');
    assert.ok(verTag, `${rowId} 应显示极小号版本标签`);
    assert.equal(verTag.textContent, 'v1.1.40');
  }

  settingsUi.syncSettingVersionBadges(root, { currentVersion: '1.1.41', showVersionTags: true });
  for (const rowId of ['ag-ac-row-geminiResetAnnouncementEnabled', 'ag-ns-row-geminiResetAnnouncementEnabled']) {
    const row = root.getElementById(rowId);
    const newBadge = row.querySelector('.ag-setting-new-badge');
    const verTag = row.querySelector('.ag-setting-ver-tag');
    assert.equal(newBadge, null, `${rowId} 在 1.1.41 时 New 徽标应自动褪去`);
    assert.ok(verTag, `${rowId} 在 1.1.41 仍应保留 v1.1.40 标签`);
    assert.equal(verTag.textContent, 'v1.1.40');
  }

  const i18n = loadI18nRuntime();
  const idx = settingsUi.buildPluginSettingsSearchIndex({ t: i18n.makeT('zh-CN'), lang: 'zh-CN' });
  for (const q of ['gemini resets', '重置公告', '全员重置', 'quota reset announcement']) {
    const matches = settingsUi.matchPluginSettingsSearch(idx, q);
    assert.equal(
      matches.some((m) => m.id === 'accounts.geminiResetAnnouncementEnabled' && m.targetId === 'ag-ns-row-geminiResetAnnouncementEnabled'),
      true,
      `搜索词 "${q}" 应命中 Gemini 重置公告设置项`
    );
  }
});

test('R14-07 & R14-08: config-backup-sync-ui 凭据兼容、summary 规范化、密码门禁、Sidecar token、文件重选、草稿保护、键盘导航与防重入锁', async () => {
  const normalized = cbsUi.normalizeSectionsSummary({
    encrypted: true,
    requiresPassphrase: true,
    settings: { present: true, uiPreferencesCount: 12, accountPlansCount: 2 },
    modulesConfig: { present: true, modulesCount: 6 },
    userMetadata: { present: false, sessionTagsCount: 0, panelPresetsCount: 0 },
    credentials: { present: true, included: true, customModelProvidersCount: 2, oauthAccountsCount: 3 },
    zeroBucket: { uiPreferencesCount: 0 }
  });
  assert.deepEqual(normalized, [
    { key: 'settings', count: 14, included: true },
    { key: 'modulesConfig', count: 6, included: true },
    { key: 'credentials', count: 5, included: true }
  ]);

  const prevGlobalCfg = globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__;
  try {
    globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__ = { token: 'sidecar-global-cfg-tok-42' };
    const calls = [];
    const transport = cbsUi.createConfigBackupSyncTransport({
      window: {},
      fetch: async (url, init) => {
        calls.push({ url, init });
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
    });
    const res = await transport.request('/config-sync-status', {});
    assert.equal(res.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/api/invoke');
    assert.equal(calls[0].init.headers['x-sidecar-token'], 'sidecar-global-cfg-tok-42');
  } finally {
    if (prevGlobalCfg === undefined) delete globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__;
    else globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__ = prevGlobalCfg;
  }

  const i18n = loadI18nRuntime();
  const html = cbsUi.buildConfigBackupSyncCardHtml({ t: i18n.makeT('zh-CN') });
  const { root, doc, getFocused } = createMiniDom(html);

  let previewResponse = {
    ok: true,
    requiresPassphrase: true,
    meta: { appVersion: '1.1.40', exportedAt: '2026-12-25T01:00:00.000Z', encrypted: true, includesCredentials: true },
    sectionsSummary: { encrypted: true, requiresPassphrase: true }
  };
  let importCallCount = 0;
  let saveResolvers = [];

  const ctrl = cbsUi.initConfigBackupSyncSettings(root, {
    t: i18n.makeT('zh-CN'),
    lang: 'zh-CN',
    document: doc,
    autoLoad: false,
    saveSettings: (patch) => new Promise((resolve) => {
      saveResolvers.push({ patch, resolve });
    }),
    request: async (route) => {
      if (route === '/config-backup-preview') return previewResponse;
      if (route === '/config-backup-import') {
        importCallCount += 1;
        return { ok: true, snapshotId: 'snap-1', appliedSections: ['settings'] };
      }
      if (route === '/config-sync-status') {
        return {
          ok: true,
          config: {
            provider: 'folder',
            autoSync: false,
            includeCredentials: false,
            folderPath: 'D:/ServerOverwriteShouldBeBlocked',
            gistId: 'server-gist-id',
            hasGistToken: true,
            maskedGistToken: 'ghp_***1234'
          },
          state: { lastPushAt: '2026-12-25T02:00:00.000Z' }
        };
      }
      return { ok: true };
    }
  });

  const fileInp = root.getElementById('ag-cbs-import-file');
  fileInp.value = 'C:/fake/broken.json';
  await ctrl.handleImportFileSelected({ text: async () => '{invalid' });
  assert.equal(fileInp.value, '');

  fileInp.value = 'C:/fake/unreadable.json';
  await ctrl.handleImportFileSelected({ text: async () => { throw new Error('READ_FAIL'); } });
  assert.equal(fileInp.value, '');

  await ctrl.handleImportFileSelected({ text: async () => JSON.stringify({ encrypted: true }) });
  const tagsEl = root.getElementById('ag-cbs-preview-tags');
  const warnCredPill = tagsEl.querySelector('.is-warn');
  assert.ok(warnCredPill);
  assert.match(warnCredPill.textContent, /含账号凭据/);

  const confirmBtn = root.getElementById('ag-cbs-btn-confirm-import');
  assert.equal(confirmBtn.disabled, true);
  assert.equal(root.getElementById('ag-cbs-preview-sections').children.length, 0);
  const blockedImport = await ctrl.handleConfirmImport();
  assert.equal(blockedImport.ok, false);
  assert.equal(blockedImport.code, 'PASSPHRASE_REQUIRED');
  assert.equal(importCallCount, 0);

  previewResponse = {
    ok: true,
    requiresPassphrase: false,
    meta: { appVersion: '1.1.40', exportedAt: '2026-12-25T01:00:00.000Z', encrypted: true, includesCredentials: true },
    sectionsSummary: {
      settings: { present: true, uiPreferencesCount: 9 },
      modulesConfig: { present: true, modulesCount: 4 },
      userMetadata: { present: true, sessionTagsCount: 2 }
    }
  };
  await ctrl.handleImportFileSelected({ text: async () => JSON.stringify({ encrypted: true }) });
  assert.equal(confirmBtn.disabled, false);
  const secText = root.getElementById('ag-cbs-preview-sections').textContent;
  assert.match(secText, /模块开关与代理配置/);
  assert.match(secText, /会话标签与用户元数据/);

  const folderTab = root.getElementById('ag-cbs-tab-folder');
  const gistTab = root.getElementById('ag-cbs-tab-gist');
  const webdavTab = root.getElementById('ag-cbs-tab-webdav');
  assert.equal(folderTab.getAttribute('tabindex'), '0');
  assert.equal(gistTab.getAttribute('tabindex'), '-1');
  assert.equal(webdavTab.getAttribute('tabindex'), '-1');

  const tabsWrap = root.getElementById('ag-cbs-provider-tabs');
  tabsWrap.dispatchEvent({ type: 'keydown', key: 'ArrowRight', target: folderTab });
  assert.equal(gistTab.getAttribute('aria-selected'), 'true');
  assert.equal(gistTab.getAttribute('tabindex'), '0');
  assert.equal(folderTab.getAttribute('tabindex'), '-1');
  assert.equal(getFocused(), gistTab);

  tabsWrap.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', target: gistTab });
  assert.equal(folderTab.getAttribute('aria-selected'), 'true');
  assert.equal(folderTab.getAttribute('tabindex'), '0');
  assert.equal(getFocused(), folderTab);

  const folderInp = root.getElementById('ag-cbs-inp-folder-path');
  folderInp.value = 'D:/UserDraftPath';
  folderInp.dispatchEvent({ type: 'input', target: folderInp });
  assert.equal(ctrl.getState().syncDirty, true);
  await ctrl.loadSyncStatus();
  assert.equal(folderInp.value, 'D:/UserDraftPath');
  assert.equal(ctrl.getState().syncDirty, true);
  assert.equal(ctrl.getState().maskedGistToken, 'ghp_***1234');

  const p1 = ctrl.handleToggleRemoteMcp('remoteControlMcpEnabled');
  const p2 = ctrl.handleToggleRemoteMcp('remoteControlMcpEnabled');
  const p3 = ctrl.handleToggleRemoteMcp('remoteControlAllowSwitch');
  assert.equal(saveResolvers.length, 2);
  assert.equal(await p2, null);
  saveResolvers[0].resolve({ ok: true });
  saveResolvers[1].resolve({ ok: true });
  await Promise.all([p1, p3]);
  assert.equal(ctrl.getState().remoteControlMcpEnabled, true);
  assert.equal(ctrl.getState().remoteControlAllowSwitch, true);
});

test('21 国语言完整性与双端渲染构建体积门禁（IDE < 7.6 MiB 且剥离桌面专属公告控制器）', () => {
  const i18n = loadI18nRuntime();
  for (const key of NEW_I18N_KEYS) {
    const baseEntry = i18n.panelI18n[key];
    assert.ok(baseEntry, `PANEL_I18N 必须包含 ${key}`);
    const expectedPh = extractPlaceholders(baseEntry.en);
    for (const lang of PANEL_LANGUAGES) {
      const val = i18n.tForLang(lang.code, key);
      assert.ok(typeof val === 'string' && val.trim().length > 0 && val !== key, `${lang.code} 缺少有效译文: ${key}`);
      assert.deepEqual(extractPlaceholders(val), expectedPh, `${lang.code} 占位符不匹配: ${key}`);
      assert.equal(COLOR_EMOJI_RE.test(val), false, `${lang.code} 禁止包含彩色 Emoji: ${key}`);
      assert.equal(/pro\s+max/i.test(val), false, `${lang.code} 禁止包含禁用品牌词: ${key}`);
    }
  }

  const strictAudit = runStrictI18nAudit({ rootDir: ROOT });
  assert.equal(strictAudit.ok, true, `严格 i18n 审计失败: ${JSON.stringify(strictAudit)}`);
  assert.equal(strictAudit.totalViolations, 0);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w14-pro4-build-'));
  try {
    const desktopOut = path.join(tmpDir, 'desktop-renderer.js');
    const ideOut = path.join(tmpDir, 'ide-renderer.js');
    const desktopRes = buildRenderer({ rootDir: ROOT, targetFile: desktopOut });
    const ideRes = buildRenderer({ rootDir: ROOT, targetFile: ideOut, target: 'ide' });

    assert.ok(desktopRes.bytes > 0);
    assert.ok(ideRes.bytes > 0);
    assert.ok(ideRes.bytes < 7.6 * 1024 * 1024, `IDE 构建产物 (${ideRes.bytes} B) 必须严格小于 7.6 MiB`);

    const desktopCode = fs.readFileSync(desktopOut, 'utf8');
    const ideCode = fs.readFileSync(ideOut, 'utf8');
    assert.equal(desktopCode.includes('GEMINI_RESET_API_URL'), true);
    assert.equal(ideCode.includes('GEMINI_RESET_API_URL'), false);
    assert.doesNotThrow(() => new vm.Script(desktopCode, { filename: 'desktop-renderer.js' }));
    assert.doesNotThrow(() => new vm.Script(ideCode, { filename: 'ide-renderer.js' }));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
