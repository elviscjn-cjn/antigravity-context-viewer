'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const core = require(path.join(ROOT, 'lib', 'meter-core.js'));
const checkLocales = require(path.join(ROOT, 'scripts', 'check-locales.js'));
const { runStrictI18nAudit } = require(path.join(ROOT, 'scripts', 'check-i18n-strict.js'));
const { buildRenderer } = require(path.join(ROOT, 'scripts', 'build-renderer.js'));
const redesign = require(path.join(ROOT, 'src', 'renderer', 'plan-page-redesign.js'));

const AUTHORITATIVE_32_SPECS = [
  { code: 'zh-CN', label: '简体中文', dateLocale: 'zh-CN', rtl: false, flag: 'CN' },
  { code: 'zh-TW', label: '繁體中文', dateLocale: 'zh-TW', rtl: false, flag: 'HK' },
  { code: 'en', label: 'English', dateLocale: 'en-US', rtl: false, flag: 'US' },
  { code: 'ja', label: '日本語', dateLocale: 'ja-JP', rtl: false, flag: 'JP' },
  { code: 'ko', label: '한국어', dateLocale: 'ko-KR', rtl: false, flag: 'KR' },
  { code: 'es', label: 'Español', dateLocale: 'es-ES', rtl: false, flag: 'ES' },
  { code: 'fr', label: 'Français', dateLocale: 'fr-FR', rtl: false, flag: 'FR' },
  { code: 'de', label: 'Deutsch', dateLocale: 'de-DE', rtl: false, flag: 'DE' },
  { code: 'pt-BR', label: 'Português (Brasil)', dateLocale: 'pt-BR', rtl: false, flag: 'BR' },
  { code: 'it', label: 'Italiano', dateLocale: 'it-IT', rtl: false, flag: 'IT' },
  { code: 'ru', label: 'Русский', dateLocale: 'ru-RU', rtl: false, flag: 'RU' },
  { code: 'uk', label: 'Українська', dateLocale: 'uk-UA', rtl: false, flag: 'UA' },
  { code: 'ar', label: 'العربية', dateLocale: 'ar', rtl: true, flag: 'SA' },
  { code: 'hi', label: 'हिन्दी', dateLocale: 'hi-IN', rtl: false, flag: 'IN' },
  { code: 'id', label: 'Bahasa Indonesia', dateLocale: 'id-ID', rtl: false, flag: 'ID' },
  { code: 'vi', label: 'Tiếng Việt', dateLocale: 'vi-VN', rtl: false, flag: 'VN' },
  { code: 'th', label: 'ไทย', dateLocale: 'th-TH', rtl: false, flag: 'TH' },
  { code: 'tr', label: 'Türkçe', dateLocale: 'tr-TR', rtl: false, flag: 'TR' },
  { code: 'nl', label: 'Nederlands', dateLocale: 'nl-NL', rtl: false, flag: 'NL' },
  { code: 'pl', label: 'Polski', dateLocale: 'pl-PL', rtl: false, flag: 'PL' },
  { code: 'nb-NO', label: 'Norsk bokmål', dateLocale: 'nb-NO', rtl: false, flag: 'NO' },
  { code: 'es-419', label: 'Espa\u00f1ol latinoamericano', dateLocale: 'es-419', rtl: false, flag: 'MX' },
  { code: 'bn', label: '\u09ac\u09be\u0982\u09b2\u09be', dateLocale: 'bn-BD', rtl: false, flag: 'BD' },
  { code: 'cs', label: '\u010ce\u0161tina', dateLocale: 'cs-CZ', rtl: false, flag: 'CZ' },
  { code: 'fi', label: 'Suomi', dateLocale: 'fi-FI', rtl: false, flag: 'FI' },
  { code: 'fil', label: 'Filipino', dateLocale: 'fil-PH', rtl: false, flag: 'PH' },
  { code: 'kk', label: '\u049a\u0430\u0437\u0430\u049b \u0442\u0456\u043b\u0456', dateLocale: 'kk-KZ', rtl: false, flag: 'KZ' },
  { code: 'ms', label: 'Melayu', dateLocale: 'ms-MY', rtl: false, flag: 'MY' },
  { code: 'ro', label: 'Rom\u00e2n\u0103', dateLocale: 'ro-RO', rtl: false, flag: 'RO' },
  { code: 'si', label: '\u0dc3\u0dd2\u0d82\u0dc4\u0dbd', dateLocale: 'si-LK', rtl: false, flag: 'LK' },
  { code: 'sv', label: 'Svenska', dateLocale: 'sv-SE', rtl: false, flag: 'SE' },
  { code: 'uz', label: 'O\u2018zbek', dateLocale: 'uz-UZ', rtl: false, flag: 'UZ' }
];

function toPlain(val) {
  return JSON.parse(JSON.stringify(val));
}

function evaluateI18nInSandbox(envOverrides = {}) {
  const i18nCode = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const ctx = {
    Object,
    Array,
    Map,
    Set,
    RegExp,
    String,
    Number,
    Boolean,
    Symbol,
    Math,
    Date,
    JSON,
    Intl,
    URL,
    URLSearchParams,
    console
  };
  for (const [k, v] of Object.entries(envOverrides)) {
    ctx[k] = v;
  }
  if (!Object.prototype.hasOwnProperty.call(envOverrides, 'globalThis')) {
    ctx.globalThis = ctx;
  }
  vm.createContext(ctx);
  vm.runInContext(
    `${i18nCode}\nthis.__i18nExports = { PANEL_LANGUAGES, VALID_PANEL_LANGUAGES, RTL_PANEL_LANGUAGES, PANEL_DATE_LOCALES, normalizePanelLanguage, normalizePanelLanguageExact, resolveExplicitPanelLanguagePref, resolveHostClientLanguageSignal, resolveInitialPanelLanguage, getPanelLanguage, getPanelDateLocale, isRtlPanelLanguage };`,
    ctx
  );
  return { ctx, exports: ctx.__i18nExports };
}

function createFullRendererAutofollowHarness(bundledSource, opts = {}) {
  const elements = new Map();
  const docElements = new Map();
  const storageMap = new Map(Object.entries(opts.initialLocalStorage || {}));
  const observerRecords = [];

  function makeElement(tag = 'div') {
    const attrs = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      style: {
        display: '',
        cssText: '',
        setProperty(k, v) { this[k] = v; },
        removeProperty(k) { delete this[k]; },
        getPropertyValue(k) { return this[k] || ''; }
      },
      dataset: {},
      children,
      childNodes: children,
      hidden: false,
      disabled: false,
      checked: false,
      value: '',
      textContent: '',
      innerHTML: '',
      isConnected: true,
      classList: {
        _set: new Set(),
        add(...cls) { cls.forEach((c) => c && this._set.add(c)); },
        remove(...cls) { cls.forEach((c) => this._set.delete(c)); },
        contains(c) { return this._set.has(c); },
        toggle(c, force) {
          const next = force === undefined ? !this._set.has(c) : Boolean(force);
          if (next) this._set.add(c);
          else this._set.delete(c);
          return next;
        }
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        attrs.set('id', String(v));
        if (v) docElements.set(String(v), el);
      },
      setAttribute(k, v) {
        const sv = String(v);
        attrs.set(k, sv);
        if (k === 'id' && sv) docElements.set(sv, el);
        if (k === 'lang') this.lang = sv;
      },
      getAttribute(k) {
        if (k === 'lang' && !attrs.has('lang') && this.lang) return this.lang;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'lang') this.lang = '';
      },
      appendChild(child) {
        if (child && typeof child === 'object') {
          children.push(child);
          child.parentElement = el;
          child.parentNode = el;
        }
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) children.splice(idx, 1);
        return child;
      },
      replaceChildren(...nodes) {
        children.length = 0;
        nodes.forEach((n) => this.appendChild(n));
      },
      remove() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return true; },
      querySelector(sel) {
        if (typeof sel === 'string' && sel.startsWith('#')) {
          return elements.get(sel.slice(1)) || null;
        }
        return null;
      },
      querySelectorAll() { return []; },
      closest() { return null; },
      matches() { return false; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 120, bottom: 36, width: 120, height: 36 }; }
    };
    return el;
  }

  const shadow = {
    innerHTML: '',
    getElementById(id) {
      if (!elements.has(id)) {
        const created = makeElement('div');
        created.id = id;
        elements.set(id, created);
      }
      return elements.get(id);
    },
    querySelector(sel) {
      if (typeof sel === 'string' && sel.startsWith('#')) return this.getElementById(sel.slice(1));
      return null;
    },
    querySelectorAll() { return []; },
    appendChild(ch) { return ch; },
    addEventListener() {},
    removeEventListener() {}
  };

  const host = makeElement('div');
  host.attachShadow = () => shadow;

  const docEl = makeElement('html');
  if (opts.docLang) {
    docEl.setAttribute('lang', opts.docLang);
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      this.target = null;
      this.options = null;
      observerRecords.push(this);
    }
    observe(target, options) {
      this.target = target;
      this.options = options;
      this.disconnected = false;
    }
    disconnect() {
      this.disconnected = true;
    }
  }

  const localStorage = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
    removeItem(k) { storageMap.delete(k); }
  };

  const savedPayloads = [];
  let createdFirstDiv = true;
  const locObj = {
    protocol: 'https:',
    hostname: '127.0.0.1',
    pathname: '/c/11111111-1111-1111-1111-111111111111',
    search: opts.locationSearch || '',
    href: `https://127.0.0.1/c/11111111-1111-1111-1111-111111111111${opts.locationSearch || ''}`
  };

  const winObj = {
    __APP_CONFIG__: { csrfToken: 'test-csrf' },
    ...(opts.chromeUiLang ? { chrome: { i18n: { getUILanguage: () => opts.chromeUiLang } } } : {}),
    ...(opts.i18nConfig !== undefined ? { __AGY_I18N_CONFIG__: opts.i18nConfig } : {}),
    ...(opts.chineseConfig !== undefined ? { __AGY_CHINESE_CONFIG__: opts.chineseConfig } : {}),
    ...(opts.settingsBoot !== undefined ? { __AGContextMeterSettings: opts.settingsBoot } : {}),
    location: locObj,
    localStorage,
    MutationObserver: MockMutationObserver,
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    contextMeterAPI: {
      scan: () => new Promise(() => {}),
      getSettings: async () => (typeof opts.getSettings === 'function'
        ? opts.getSettings()
        : (opts.settingsRes || { ok: true, panelLanguage: 'zh-CN', panelLanguageExplicit: false, uiPreferences: {} })),
      saveSettings: async (payload) => {
        savedPayloads.push(payload);
        return { ok: true, ...payload };
      },
      modules: async () => (opts.modulesRes || {
        ok: true,
        data: { modules: { meter: { enabled: true }, chinese: { enabled: false, language: 'en' }, proxy: { enabled: false } } },
        disk: { meter: true, meterReady: true, chinese: true, chineseReady: true, proxy: true, proxyReady: true },
        runtime: { chineseActive: Boolean(opts.i18nConfig?.enabled || opts.chineseConfig?.enabled) }
      })
    }
  };

  const docObj = {
    nodeType: 9,
    documentElement: docEl,
    body: makeElement('body'),
    head: makeElement('head'),
    hidden: false,
    defaultView: winObj,
    createElement(tag) {
      if (createdFirstDiv && String(tag).toLowerCase() === 'div') {
        createdFirstDiv = false;
        return host;
      }
      return makeElement(tag);
    },
    createElementNS(_ns, tag) { return makeElement(tag); },
    getElementById(id) { return docElements.get(id) || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; }
  };
  winObj.document = docObj;

  const sandbox = {
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakSet,
    RegExp,
    String,
    Number,
    Boolean,
    Symbol,
    Math,
    Date,
    JSON,
    Intl,
    URL,
    URLSearchParams,
    Promise,
    Error,
    TypeError,
    AbortController,
    MutationObserver: MockMutationObserver,
    console,
    location: locObj,
    localStorage,
    document: docObj,
    window: winObj,
    ...(opts.navigator !== undefined ? { navigator: opts.navigator } : {}),
    __AGContextMeterCore: core,
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    fetch: () => new Promise(() => {})
  };
  if (opts.navigator !== undefined) winObj.navigator = opts.navigator;
  if (opts.chromeUiLang) sandbox.chrome = winObj.chrome;
  if (opts.i18nConfig !== undefined) sandbox.__AGY_I18N_CONFIG__ = opts.i18nConfig;
  if (opts.chineseConfig !== undefined) sandbox.__AGY_CHINESE_CONFIG__ = opts.chineseConfig;
  if (opts.settingsBoot !== undefined) sandbox.__AGContextMeterSettings = opts.settingsBoot;
  sandbox.globalThis = sandbox;
  winObj.window = winObj;

  vm.createContext(sandbox);
  vm.runInContext(bundledSource, sandbox);

  const setHostDocLangAndTriggerObserver = (nextLangAttr) => {
    if (nextLangAttr === null || nextLangAttr === undefined || nextLangAttr === '') {
      docEl.removeAttribute('lang');
    } else {
      docEl.setAttribute('lang', nextLangAttr);
    }
    for (const obs of observerRecords) {
      const af = obs.options && obs.options.attributeFilter;
      if (!obs.disconnected && obs.target === docEl && (!af || ( typeof af.includes === 'function' && af.includes('lang')))) {
        obs.cb([{ type: 'attributes', attributeName: 'lang', target: docEl }], obs);
      }
    }
  };

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  return {
    sandbox,
    api: sandbox.__AGContextMeter,
    storageMap,
    savedPayloads,
    observerRecords,
    docEl,
    setHostDocLangAndTriggerObserver,
    flush
  };
}

test('1. 32 种权威语种顺序、元数据、国旗代码、设置下拉与版本标签词典在 5 大模块间 100% 一致', () => {
  const { ctx, exports: i18nExp } = evaluateI18nInSandbox();
  const expectedCodes = AUTHORITATIVE_32_SPECS.map((s) => s.code);

  assert.equal(i18nExp.PANEL_LANGUAGES.length, 32);
  assert.deepEqual(
    toPlain(i18nExp.PANEL_LANGUAGES.map((l) => ({ code: l.code, label: l.label, dateLocale: l.dateLocale, rtl: l.rtl }))),
    AUTHORITATIVE_32_SPECS.map((s) => ({ code: s.code, label: s.label, dateLocale: s.dateLocale, rtl: s.rtl }))
  );
  assert.deepEqual(toPlain(Array.from(i18nExp.RTL_PANEL_LANGUAGES)), ['ar']);
  assert.equal(typeof ctx.__AG_NORMALIZE_PANEL_LANG__, 'function');
  assert.equal(typeof ctx.__AG_NORMALIZE_PANEL_LANG_EXACT__, 'function');
  assert.equal(typeof ctx.__AG_RESOLVE_HOST_CLIENT_LANG__, 'function');

  assert.equal(checkLocales.PANEL_LANGUAGES.length, 32);
  assert.equal(checkLocales.EXTRA_LANGUAGES.length, 29);
  assert.deepEqual(checkLocales.PANEL_LANGUAGES.map((l) => l.code), expectedCodes);
  assert.deepEqual(
    checkLocales.PANEL_LANGUAGES.map((l) => l.label),
    AUTHORITATIVE_32_SPECS.map((s) => s.label)
  );
  const bnCheck = checkLocales.PANEL_LANGUAGES.find((l) => l.code === 'bn');
  const kkCheck = checkLocales.PANEL_LANGUAGES.find((l) => l.code === 'kk');
  const siCheck = checkLocales.PANEL_LANGUAGES.find((l) => l.code === 'si');
  assert.ok(bnCheck.nonLatinRe instanceof RegExp && bnCheck.nonLatinRe.test('\u09ac\u09be\u0982\u09b2\u09be'));
  assert.ok(kkCheck.nonLatinRe instanceof RegExp && kkCheck.nonLatinRe.test('\u049a\u0430\u0437\u0430\u049b'));
  assert.ok(siCheck.nonLatinRe instanceof RegExp && siCheck.nonLatinRe.test('\u0dc3\u0dd2\u0d82\u0dc4\u0dbd'));

  assert.deepEqual(Object.keys(redesign.LANGUAGE_FLAG_CODE_MAP), expectedCodes);
  assert.deepEqual(redesign.LANGUAGE_WHEEL_META.map((m) => m.code), expectedCodes);
  for (const spec of AUTHORITATIVE_32_SPECS) {
    assert.equal(redesign.LANGUAGE_FLAG_CODE_MAP[spec.code], spec.flag);
    const wheelMeta = redesign.LANGUAGE_WHEEL_META.find((m) => m.code === spec.code);
    assert.equal(wheelMeta.flag, spec.flag);
    assert.equal(wheelMeta.nativeLabel, spec.label);
  }
  const wheelCatalog = redesign.getLanguageWheelCatalog(i18nExp.PANEL_LANGUAGES, 'en');
  assert.equal(wheelCatalog.length, 32);
  assert.deepEqual(toPlain(wheelCatalog.map((item) => item.code)), expectedCodes);

  const saSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'), 'utf8');
  const saStart = saSrc.indexOf('const SA_LANG_FLAG_MAP =');
  const saEnd = saSrc.indexOf('function resolveSaLanguageCatalog(');
  const saSb = { Map, Object, String, Number, globalThis: {} };
  saSb.globalThis = saSb;
  vm.runInNewContext(`${saSrc.slice(saStart, saEnd)}\nthis.__sa = { SA_LANG_FLAG_MAP, SA_LANG_WHEEL_META, renderSaLanguageFlagSvg };`, saSb);
  assert.deepEqual(toPlain(Object.keys(saSb.__sa.SA_LANG_FLAG_MAP)), expectedCodes);
  assert.deepEqual(toPlain(saSb.__sa.SA_LANG_WHEEL_META.map((m) => m.code)), expectedCodes);

  const csSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const selectBlockMatch = csSrc.match(/<select id="ag-ns-sel-panelLanguage"[\s\S]*?<\/select>/);
  assert.ok(selectBlockMatch, 'context-settings-ui.js 必须存在 #ag-ns-sel-panelLanguage 下拉组件');
  const evaluatedSelectHtml = vm.runInNewContext('`' + selectBlockMatch[0] + '`');
  const optionMatches = Array.from(evaluatedSelectHtml.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g));
  assert.equal(optionMatches.length, 32);
  assert.deepEqual(
    optionMatches.map((m) => ({ code: m[1], label: m[2] })),
    AUTHORITATIVE_32_SPECS.map((s) => ({ code: s.code, label: s.label }))
  );

  const verTagStart = csSrc.indexOf('const SETTING_VERSION_TAG_I18N =');
  const verTagEnd = csSrc.indexOf('function readShowSettingVersionTagsPref(');
  assert.ok(verTagStart > 0 && verTagEnd > verTagStart);
  const verSb = { Object, String, globalThis: {} };
  verSb.globalThis = verSb;
  vm.runInNewContext(
    `${csSrc.slice(verTagStart, verTagEnd)}\nthis.__ver = { SETTING_VERSION_TAG_I18N, SETTING_VERSION_TAG_LANG_ALIASES, resolveSettingVersionTagCopy };`,
    verSb
  );
  assert.deepEqual(toPlain(Object.keys(verSb.__ver.SETTING_VERSION_TAG_I18N)), expectedCodes);
  for (const code of expectedCodes) {
    const entry = verSb.__ver.resolveSettingVersionTagCopy(code);
    assert.ok(entry && typeof entry.title === 'string' && entry.title.trim().length > 4, `${code} 须提供非空本地化版本标签 title`);
    assert.ok(entry && typeof entry.desc === 'string' && entry.desc.trim().length > 8, `${code} 须提供非空本地化版本标签 desc`);
  }
  assert.equal(verSb.__ver.resolveSettingVersionTagCopy('tl'), verSb.__ver.SETTING_VERSION_TAG_I18N.fil);
  assert.equal(verSb.__ver.resolveSettingVersionTagCopy('tl-PH'), verSb.__ver.SETTING_VERSION_TAG_I18N.fil);
  assert.equal(verSb.__ver.resolveSettingVersionTagCopy('es-MX'), verSb.__ver.SETTING_VERSION_TAG_I18N['es-419']);
  assert.equal(verSb.__ver.resolveSettingVersionTagCopy('es-AR'), verSb.__ver.SETTING_VERSION_TAG_I18N['es-419']);
  assert.equal(verSb.__ver.resolveSettingVersionTagCopy('es-ES'), verSb.__ver.SETTING_VERSION_TAG_I18N.es);
  assert.equal(verSb.__ver.resolveSettingVersionTagCopy('cz'), verSb.__ver.SETTING_VERSION_TAG_I18N.cs);
});

test('2. normalizePanelLanguageExact 精确覆盖 32 语种、拉美西语官方 X5e 地区集合与全量别名映射', () => {
  const { exports: i18nExp } = evaluateI18nInSandbox();
  const { normalizePanelLanguageExact, normalizePanelLanguage } = i18nExp;

  for (const spec of AUTHORITATIVE_32_SPECS) {
    assert.equal(normalizePanelLanguageExact(spec.code), spec.code);
    assert.equal(normalizePanelLanguageExact(`  ${spec.code}  `), spec.code);
  }

  const latamRegions = [
    '419', 'ar', 'bo', 'br', 'bz', 'cl', 'co', 'cr', 'cu', 'do', 'ec',
    'gt', 'hn', 'jp', 'mx', 'ni', 'pa', 'pe', 'pr', 'py', 'sv', 'us', 'uy', 've'
  ];
  for (const reg of latamRegions) {
    assert.equal(normalizePanelLanguageExact(`es-${reg}`), 'es-419', `es-${reg} 应识别为 es-419`);
    assert.equal(normalizePanelLanguageExact(`es_${reg.toUpperCase()}`), 'es-419', `es_${reg.toUpperCase()} 应识别为 es-419`);
  }
  assert.equal(normalizePanelLanguageExact('es'), 'es');
  assert.equal(normalizePanelLanguageExact('es-ES'), 'es');
  assert.equal(normalizePanelLanguageExact('es_ES'), 'es');
  assert.equal(normalizePanelLanguageExact('es-GQ'), 'es');

  const aliasCases = [
    ['bn', 'bn'],
    ['bn-BD', 'bn'],
    ['bn_IN', 'bn'],
    ['cs', 'cs'],
    ['cs-CZ', 'cs'],
    ['cz', 'cs'],
    ['fi', 'fi'],
    ['fi-FI', 'fi'],
    ['fil', 'fil'],
    ['fil-PH', 'fil'],
    ['tl', 'fil'],
    ['tl-PH', 'fil'],
    ['kk', 'kk'],
    ['kk-KZ', 'kk'],
    ['ms', 'ms'],
    ['ms-MY', 'ms'],
    ['ms_SG', 'ms'],
    ['ro', 'ro'],
    ['ro-RO', 'ro'],
    ['si', 'si'],
    ['si-LK', 'si'],
    ['sv', 'sv'],
    ['sv-SE', 'sv'],
    ['uz', 'uz'],
    ['uz-UZ', 'uz'],
    ['uz-Latn-UZ', 'uz'],
    ['nb', 'nb-NO'],
    ['no-NO', 'nb-NO'],
    ['pt-PT', 'pt-BR'],
    ['zh-HK', 'zh-TW'],
    ['zh-Hant-TW', 'zh-TW'],
    ['zh-Hans-CN', 'zh-CN'],
    ['in-ID', 'id']
  ];
  for (const [raw, expected] of aliasCases) {
    assert.equal(normalizePanelLanguageExact(raw), expected, `${raw} 应归一化为 ${expected}`);
  }

  assert.equal(normalizePanelLanguageExact('sw-KE'), null);
  assert.equal(normalizePanelLanguageExact('auto'), null);
  assert.equal(normalizePanelLanguageExact('default'), null);
  assert.equal(normalizePanelLanguageExact(''), null);
  assert.equal(normalizePanelLanguageExact(null), null);
  assert.equal(normalizePanelLanguage('sw-KE'), 'zh-CN');
});

test('3. resolveHostClientLanguageSignal 六级权威优先级、汉化未启用不截胡原生语言与裸沙盒零回归', () => {
  const p1 = evaluateI18nInSandbox({
    window: {
      chrome: { i18n: { getUILanguage: () => 'es-MX' } },
      __AGY_I18N_CONFIG__: { enabled: true, language: 'zh-CN' }
    },
    document: { documentElement: { lang: 'de', getAttribute: () => 'de' } },
    location: { search: '?locale=fr' },
    localStorage: { getItem: (k) => (k === 'agy.locale' ? 'ko' : null) },
    navigator: { languages: ['ja-JP'], language: 'ja-JP' }
  });
  assert.equal(p1.exports.resolveHostClientLanguageSignal(), 'es-419', 'chrome.i18n.getUILanguage 须为第一最高优先级');
  assert.equal(p1.exports.getPanelLanguage(), 'es-419');

  const p2 = evaluateI18nInSandbox({
    window: { chrome: { i18n: { getUILanguage: () => '' } } },
    document: { documentElement: { lang: 'tl-PH', getAttribute: () => 'tl-PH' } },
    location: { search: '?locale=fr' },
    localStorage: { getItem: (k) => (k === 'agy.locale' ? 'ko' : null) },
    navigator: { languages: ['ja-JP'], language: 'ja-JP' }
  });
  assert.equal(p2.exports.resolveHostClientLanguageSignal(), 'fil', '宿主 <html lang> 须为第二优先级');

  const p3Url = evaluateI18nInSandbox({
    document: { documentElement: { lang: '', getAttribute: () => '' } },
    location: { search: '?locale=kk-KZ' },
    localStorage: { getItem: (k) => (k === 'agy.locale' ? 'ko' : null) },
    navigator: { languages: ['de-DE'], language: 'de-DE' }
  });
  assert.equal(p3Url.exports.resolveHostClientLanguageSignal(), 'kk', 'URL ?locale= 须优先于 agy.locale 与 navigator');

  const p3StorageSkipAuto = evaluateI18nInSandbox({
    document: { documentElement: { lang: '', getAttribute: () => '' } },
    location: { search: '?locale=auto' },
    localStorage: { getItem: (k) => (k === 'agy.locale' ? 'si-LK' : null) },
    navigator: { languages: ['de-DE'], language: 'de-DE' }
  });
  assert.equal(p3StorageSkipAuto.exports.resolveHostClientLanguageSignal(), 'si', '?locale=auto 应跳过并命中 agy.locale');

  const p4Enabled = evaluateI18nInSandbox({
    window: { __AGY_I18N_CONFIG__: { enabled: true, language: 'zh-CN' } },
    localStorage: { getItem: (k) => (k === 'agy.locale' ? 'default' : null) },
    navigator: { languages: ['en-US'], language: 'en-US' }
  });
  assert.equal(p4Enabled.exports.resolveHostClientLanguageSignal(), 'zh-CN', '汉化补丁 enabled===true 时应命中补丁配置语言');

  const p4DisabledNoHijack = evaluateI18nInSandbox({
    window: {
      __AGY_I18N_CONFIG__: { enabled: false, language: 'en' },
      __AGY_CHINESE_CONFIG__: { enabled: false, language: 'en' }
    },
    navigator: { languages: ['ja-JP', 'en-US'], language: 'ja-JP' }
  });
  assert.equal(
    p4DisabledNoHijack.exports.resolveHostClientLanguageSignal(),
    'ja',
    '汉化补丁 enabled===false 时严禁硬返 en 截胡原生客户端/系统日语'
  );

  const p5NavigatorOrder = evaluateI18nInSandbox({
    navigator: { languages: ['sw-KE', 'fi-FI', 'de-DE'], language: 'sw-KE' }
  });
  assert.equal(p5NavigatorOrder.exports.resolveHostClientLanguageSignal(), 'fi', 'navigator.languages 应按顺序返回首个支持语种');

  const p5NavigatorUnsupportedFallbackEn = evaluateI18nInSandbox({
    navigator: { languages: ['sw-KE', 'am-ET'], language: 'sw-KE' }
  });
  assert.equal(
    p5NavigatorUnsupportedFallbackEn.exports.resolveHostClientLanguageSignal(),
    'en',
    '系统语言存在但不属于 32 种支持语言时须回退 en'
  );

  const p6BareNodeVm = evaluateI18nInSandbox({});
  assert.equal(p6BareNodeVm.exports.resolveHostClientLanguageSignal(), null, '纯离线裸 VM 无信号时应返回 null');
  assert.equal(p6BareNodeVm.exports.resolveInitialPanelLanguage(), 'zh-CN', '纯离线裸 VM 回退默认 zh-CN 零回归');

  const p6PlatformOnlyNav = evaluateI18nInSandbox({ navigator: { platform: 'Win32' } });
  assert.equal(p6PlatformOnlyNav.exports.resolveHostClientLanguageSignal(), null, '仅含 platform 的 mock navigator 不得误触发 en 回退');
  assert.equal(p6PlatformOnlyNav.exports.resolveInitialPanelLanguage(), 'zh-CN');
});

test('4. resolveExplicitPanelLanguagePref 防锁死 zh-CN + 渲染层自动跟随、手动覆盖、auto 重置与 MutationObserver 实时联动', async (t) => {
  const prefBlockedWhenHostFalse = evaluateI18nInSandbox({
    window: {
      __AGContextMeterSettings: {
        panelLanguage: 'zh-CN',
        panelLanguageExplicit: false,
        uiPreferences: {}
      }
    },
    localStorage: {
      getItem: (k) => (k === 'ag_panel_language' ? 'zh-CN' : null)
    },
    navigator: { languages: ['de-DE'], language: 'de-DE' }
  });
  assert.equal(
    prefBlockedWhenHostFalse.exports.resolveExplicitPanelLanguagePref(),
    null,
    'panelLanguageExplicit===false 且无 ag_panel_language_explicit=1 时严禁把残留 ag_panel_language 当手动覆盖'
  );
  assert.equal(prefBlockedWhenHostFalse.exports.getPanelLanguage(), 'de');

  const prefKeptWhenLocalExplicitOne = evaluateI18nInSandbox({
    window: {
      __AGContextMeterSettings: {
        panelLanguage: 'zh-CN',
        panelLanguageExplicit: false,
        uiPreferences: {}
      }
    },
    localStorage: {
      getItem: (k) => {
        if (k === 'ag_panel_language') return 'ro';
        if (k === 'ag_panel_language_explicit') return '1';
        return null;
      }
    },
    navigator: { languages: ['de-DE'], language: 'de-DE' }
  });
  assert.equal(prefKeptWhenLocalExplicitOne.exports.resolveExplicitPanelLanguagePref(), 'ro');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w35-req2a-bundle-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } });
  const tmpDesktopBundle = path.join(tmpDir, 'meter-renderer-test.js');
  buildRenderer({ target: 'desktop', targetFile: tmpDesktopBundle });
  const bundledCode = fs.readFileSync(tmpDesktopBundle, 'utf8');

  const h1 = createFullRendererAutofollowHarness(bundledCode, {
    docLang: 'ja-JP',
    i18nConfig: { enabled: false, language: 'en' },
    initialLocalStorage: { ag_panel_language: 'zh-CN' },
    settingsRes: {
      ok: true,
      panelLanguage: 'zh-CN',
      panelLanguageExplicit: false,
      uiPreferences: {}
    }
  });
  await h1.api.restoreSettingsForTest();
  await h1.flush();
  assert.equal(h1.api.getPanelLanguage(), 'ja', '旧版残留未标记 zh-CN 缓存必须在恢复时被清除并自动跟随客户端日语 ja');
  assert.equal(h1.storageMap.has('ag_panel_language'), false, '未打显式标记的 ag_panel_language 应被清除');
  assert.equal(h1.storageMap.has('ag_panel_language_explicit'), false, '自动跟随模式不得写入 ag_panel_language_explicit');

  const hUndefinedExplicit = createFullRendererAutofollowHarness(bundledCode, {
    docLang: 'es-MX',
    settingsRes: {
      ok: true,
      panelLanguage: 'zh-CN',
      uiPreferences: {}
    }
  });
  await hUndefinedExplicit.api.restoreSettingsForTest();
  await hUndefinedExplicit.flush();
  assert.equal(
    hUndefinedExplicit.api.getPanelLanguage(),
    'es-419',
    'panelLanguageExplicit 为 undefined 时严禁把默认 panelLanguage=zh-CN 误判为显式覆盖'
  );
  assert.equal(hUndefinedExplicit.storageMap.has('ag_panel_language'), false);
  hUndefinedExplicit.api.dispose();

  h1.setHostDocLangAndTriggerObserver('sv-SE');
  await h1.flush();
  assert.equal(h1.api.getPanelLanguage(), 'sv', '宿主 <html lang> 切换为 sv-SE 时插件应无感实时联动为 sv');
  assert.equal(h1.storageMap.has('ag_panel_language_explicit'), false);
  assert.equal(h1.savedPayloads.length, 0, '自动跟随宿主语言变化不得污染用户显式持久化设置');

  h1.setHostDocLangAndTriggerObserver('bn-BD');
  await h1.flush();
  assert.equal(h1.api.getPanelLanguage(), 'bn', '宿主 <html lang> 切换为 bn-BD 时插件应无感实时联动为 bn');

  await h1.api.setPanelLanguage('cs', { persist: true });
  await h1.flush();
  assert.equal(h1.api.getPanelLanguage(), 'cs', '手动切换语言后应立即生效为 cs');
  assert.equal(h1.storageMap.get('ag_panel_language'), 'cs');
  assert.equal(h1.storageMap.get('ag_panel_language_explicit'), '1');
  assert.deepEqual(toPlain(h1.savedPayloads.at(-1)), {
    panelLanguage: 'cs',
    uiPreferences: { panelLanguage: 'cs' }
  });

  h1.setHostDocLangAndTriggerObserver('fr-FR');
  await h1.flush();
  assert.equal(h1.api.getPanelLanguage(), 'cs', '用户手动覆盖插件语言后，宿主切语言不得覆盖用户显式选择');

  await h1.api.setPanelLanguage('auto');
  await h1.flush();
  assert.equal(h1.api.getPanelLanguage(), 'fr', 'applyPanelLanguage("auto") 应立即恢复跟随当前宿主语言 fr');
  assert.equal(h1.storageMap.has('ag_panel_language'), false, '重置 auto 后应清除 ag_panel_language');
  assert.equal(h1.storageMap.has('ag_panel_language_explicit'), false, '重置 auto 后应清除 ag_panel_language_explicit');
  assert.deepEqual(toPlain(h1.savedPayloads.at(-1)), {
    panelLanguage: 'auto',
    uiPreferences: { panelLanguage: null }
  });

  h1.setHostDocLangAndTriggerObserver('uz-UZ');
  await h1.flush();
  assert.equal(h1.api.getPanelLanguage(), 'uz', '重置回 auto 后宿主再次切语言应恢复实时联动为 uz');

  const langDocObservers = h1.observerRecords.filter((o) => {
    const plainOpts = toPlain(o.options || {});
    return o.target === h1.docEl && Array.isArray(plainOpts.attributeFilter) && plainOpts.attributeFilter.includes('lang');
  });
  assert.equal(langDocObservers.length, 1, '应在 document.documentElement 上注册唯一极轻量 lang MutationObserver');
  assert.deepEqual(toPlain(langDocObservers[0].options), { attributes: true, attributeFilter: ['lang'] });
  h1.api.dispose();
  assert.equal(langDocObservers.every((o) => o.disconnected), true, 'dispose() 后必须断开 MutationObserver 防止泄漏');
});

test('5. AG_RENDERER_OUT 双端临时路径构建与 check-i18n-strict 严格审计 0 违规', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w35-req2a-dualbuild-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } });

  const desktopOut = path.join(tmpDir, 'desktop-renderer.js');
  const ideOut = path.join(tmpDir, 'ide-renderer.js');

  const prevEnv = process.env.AG_RENDERER_OUT;
  try {
    process.env.AG_RENDERER_OUT = desktopOut;
    const dRes = buildRenderer({ target: 'desktop' });
    assert.equal(path.resolve(dRes.targetFile), path.resolve(desktopOut));
    assert.ok(fs.existsSync(desktopOut) && dRes.bytes > 100000);

    process.env.AG_RENDERER_OUT = ideOut;
    const iRes = buildRenderer({ target: 'ide' });
    assert.equal(path.resolve(iRes.targetFile), path.resolve(ideOut));
    assert.ok(fs.existsSync(ideOut) && iRes.bytes > 50000);
  } finally {
    if (prevEnv === undefined) delete process.env.AG_RENDERER_OUT;
    else process.env.AG_RENDERER_OUT = prevEnv;
  }

  const desktopCode = fs.readFileSync(desktopOut, 'utf8');
  const ideCode = fs.readFileSync(ideOut, 'utf8');
  for (const spec of AUTHORITATIVE_32_SPECS) {
    assert.ok(desktopCode.includes(`'${spec.code}'`) || desktopCode.includes(`"${spec.code}"`), `Desktop 构建须包含语种 ${spec.code}`);
    assert.ok(ideCode.includes(`'${spec.code}'`) || ideCode.includes(`"${spec.code}"`), `IDE 构建须包含语种 ${spec.code}`);
  }

  const audit = runStrictI18nAudit();
  assert.equal(audit.ok, true, `check-i18n-strict 存在违规: ${JSON.stringify(audit, null, 2)}`);
  assert.equal(audit.totalViolations, 0);
});
