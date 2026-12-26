const PANEL_LANGUAGES = Object.freeze([
  Object.freeze({ code: 'zh-CN', label: '简体中文', dateLocale: 'zh-CN', rtl: false }),
  Object.freeze({ code: 'zh-TW', label: '繁體中文', dateLocale: 'zh-TW', rtl: false }),
  Object.freeze({ code: 'en', label: 'English', dateLocale: 'en-US', rtl: false }),
  Object.freeze({ code: 'ja', label: '日本語', dateLocale: 'ja-JP', rtl: false }),
  Object.freeze({ code: 'ko', label: '한국어', dateLocale: 'ko-KR', rtl: false }),
  Object.freeze({ code: 'es', label: 'Español', dateLocale: 'es-ES', rtl: false }),
  Object.freeze({ code: 'fr', label: 'Français', dateLocale: 'fr-FR', rtl: false }),
  Object.freeze({ code: 'de', label: 'Deutsch', dateLocale: 'de-DE', rtl: false }),
  Object.freeze({ code: 'pt-BR', label: 'Português (Brasil)', dateLocale: 'pt-BR', rtl: false }),
  Object.freeze({ code: 'it', label: 'Italiano', dateLocale: 'it-IT', rtl: false }),
  Object.freeze({ code: 'ru', label: 'Русский', dateLocale: 'ru-RU', rtl: false }),
  Object.freeze({ code: 'uk', label: 'Українська', dateLocale: 'uk-UA', rtl: false }),
  Object.freeze({ code: 'ar', label: 'العربية', dateLocale: 'ar', rtl: true }),
  Object.freeze({ code: 'hi', label: 'हिन्दी', dateLocale: 'hi-IN', rtl: false }),
  Object.freeze({ code: 'id', label: 'Bahasa Indonesia', dateLocale: 'id-ID', rtl: false }),
  Object.freeze({ code: 'vi', label: 'Tiếng Việt', dateLocale: 'vi-VN', rtl: false }),
  Object.freeze({ code: 'th', label: 'ไทย', dateLocale: 'th-TH', rtl: false }),
  Object.freeze({ code: 'tr', label: 'Türkçe', dateLocale: 'tr-TR', rtl: false }),
  Object.freeze({ code: 'nl', label: 'Nederlands', dateLocale: 'nl-NL', rtl: false }),
  Object.freeze({ code: 'pl', label: 'Polski', dateLocale: 'pl-PL', rtl: false }),
  Object.freeze({ code: 'nb-NO', label: 'Norsk bokmål', dateLocale: 'nb-NO', rtl: false }),
  Object.freeze({ code: 'es-419', label: 'Espa\u00f1ol latinoamericano', dateLocale: 'es-419', rtl: false }),
  Object.freeze({ code: 'bn', label: '\u09ac\u09be\u0982\u09b2\u09be', dateLocale: 'bn-BD', rtl: false }),
  Object.freeze({ code: 'cs', label: '\u010ce\u0161tina', dateLocale: 'cs-CZ', rtl: false }),
  Object.freeze({ code: 'fi', label: 'Suomi', dateLocale: 'fi-FI', rtl: false }),
  Object.freeze({ code: 'fil', label: 'Filipino', dateLocale: 'fil-PH', rtl: false }),
  Object.freeze({ code: 'kk', label: '\u049a\u0430\u0437\u0430\u049b \u0442\u0456\u043b\u0456', dateLocale: 'kk-KZ', rtl: false }),
  Object.freeze({ code: 'ms', label: 'Melayu', dateLocale: 'ms-MY', rtl: false }),
  Object.freeze({ code: 'ro', label: 'Rom\u00e2n\u0103', dateLocale: 'ro-RO', rtl: false }),
  Object.freeze({ code: 'si', label: '\u0dc3\u0dd2\u0d82\u0dc4\u0dbd', dateLocale: 'si-LK', rtl: false }),
  Object.freeze({ code: 'sv', label: 'Svenska', dateLocale: 'sv-SE', rtl: false }),
  Object.freeze({ code: 'uz', label: 'O\u2018zbek', dateLocale: 'uz-UZ', rtl: false })
]);
const VALID_PANEL_LANGUAGES = new Set(PANEL_LANGUAGES.map((l) => l.code));
const RTL_PANEL_LANGUAGES = new Set(PANEL_LANGUAGES.filter((l) => l.rtl).map((l) => l.code));
const PANEL_DATE_LOCALES = Object.freeze(Object.fromEntries(PANEL_LANGUAGES.map((l) => [l.code, l.dateLocale])));

function isRtlPanelLanguage(lang = currentPanelLanguage) {
  return RTL_PANEL_LANGUAGES.has(normalizePanelLanguage(lang));
}

function getPanelDateLocale(lang = currentPanelLanguage) {
  const norm = normalizePanelLanguage(lang);
  return PANEL_DATE_LOCALES[norm] || 'en-US';
}

const AG_PLUGIN_I18N_SKIP_CLASS = 'ag-i18n-skip-editor-instance';

function markPluginOwnedNode(el) {
  if (!el || el.nodeType !== 1) return el;
  try { el.setAttribute('data-ag-plugin-i18n', 'true'); } catch { }
  try { el.classList?.add?.(AG_PLUGIN_I18N_SKIP_CLASS); } catch { }
  return el;
}

const RTL_LTR_ISOLATE_RE = new RegExp(
  [
    '~/\\.gemini/GEMINI\\.md\\b|\\b5H\\s*/\\s*7D\\b',
    '(?:\\d{4}[./-]\\d{1,2}[./-]\\d{1,2}|\\d{1,2}[./-]\\d{1,2})\\s*[–—-]\\s*(?:\\d{4}[./-]\\d{1,2}[./-]\\d{1,2}|\\d{1,2}[./-]\\d{1,2})',
    '(?:[≈~+-]\\s*)?(?:US|HK|NT|CA|AU|S|R|RM|Rp)?[$¥€£₩₹₺₽₫฿₦₱]\\s*\\d[\\d,]*(?:\\.\\d+)?(?:\\s*(?:[KMB]|USD|CNY|HKD|TWD|EUR|GBP|JPY|KRW))?(?:\\/(?:mo|yr|M|d))?',
    '\\b\\d{4}[./-]\\d{1,2}[./-]\\d{1,2}\\b',
    '(?:[≈~+↑↓→-]\\s*)?\\b\\d[\\d,]*(?:\\.\\d+)?(?:\\/\\d[\\d,]*)?\\s*(?:tok\\/s|tokens?|ms|s|m|h|H|d|D|w|W|K|M|B|%|x)\\b',
    '(?:[≈~+↑↓→-]\\s*)?\\b\\d[\\d,]*(?:\\.\\d+)?%'
  ].join('|'),
  'g'
);

function isolateRtlNumericSegments(text, lang = currentPanelLanguage) {
  if (typeof text !== 'string' || !text) return text;
  if (!isRtlPanelLanguage(lang)) return text;
  const isolatePlain = (plain) => plain.replace(/(\u2066[^\u2069]*\u2069)|([^\u2066]+)/g, (_, already, seg) => {
    if (already) return already;
    return seg.replace(RTL_LTR_ISOLATE_RE, (m) => `\u2066${m}\u2069`);
  });
  if (text.indexOf('<') !== -1 && text.indexOf('>') !== -1) {
    return text.replace(/(<[^>]+>)|([^<]+)/g, (_, tag, plain) => {
      if (tag) return tag;
      return isolatePlain(plain);
    });
  }
  return isolatePlain(text);
}

if (typeof globalThis !== 'undefined') {
  globalThis.__AG_MARK_PLUGIN_NODE__ = markPluginOwnedNode;
  globalThis.__AG_ISOLATE_RTL_TOKENS__ = isolateRtlNumericSegments;
}

function normalizePanelLanguageExact(lang) {
  if (typeof lang !== 'string') return null;
  const trimmed = lang.trim();
  if (!trimmed) return null;
  if (VALID_PANEL_LANGUAGES.has(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase().replace(/_/g, '-');
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-hant' || lower.startsWith('zh-hant-') || lower === 'tw') return 'zh-TW';
  if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-sg' || lower === 'zh-hans' || lower.startsWith('zh-hans-') || lower.startsWith('zh-')) return 'zh-CN';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  if (lower === 'ja' || lower.startsWith('ja-')) return 'ja';
  if (lower === 'ko' || lower.startsWith('ko-')) return 'ko';
  if (lower === 'es-419' || /^es-(?:419|ar|bo|br|bz|cl|co|cr|cu|do|ec|gt|hn|jp|mx|ni|pa|pe|pr|py|sv|us|uy|ve)(?:-|$)/.test(lower)) return 'es-419';
  if (lower === 'es' || lower.startsWith('es-')) return 'es';
  if (lower === 'fr' || lower.startsWith('fr-')) return 'fr';
  if (lower === 'de' || lower.startsWith('de-')) return 'de';
  if (lower === 'pt' || lower === 'pt-br' || lower.startsWith('pt-')) return 'pt-BR';
  if (lower === 'it' || lower.startsWith('it-')) return 'it';
  if (lower === 'ru' || lower.startsWith('ru-')) return 'ru';
  if (lower === 'uk' || lower.startsWith('uk-')) return 'uk';
  if (lower === 'ar' || lower.startsWith('ar-')) return 'ar';
  if (lower === 'hi' || lower.startsWith('hi-')) return 'hi';
  if (lower === 'id' || lower === 'in' || lower.startsWith('id-') || lower.startsWith('in-')) return 'id';
  if (lower === 'vi' || lower.startsWith('vi-')) return 'vi';
  if (lower === 'th' || lower.startsWith('th-')) return 'th';
  if (lower === 'tr' || lower.startsWith('tr-')) return 'tr';
  if (lower === 'nl' || lower.startsWith('nl-')) return 'nl';
  if (lower === 'pl' || lower.startsWith('pl-')) return 'pl';
  if (lower === 'nb' || lower === 'nb-no' || lower.startsWith('nb-') || lower === 'no' || lower.startsWith('no-')) return 'nb-NO';
  if (lower === 'bn' || lower.startsWith('bn-')) return 'bn';
  if (lower === 'cs' || lower.startsWith('cs-') || lower === 'cz' || lower.startsWith('cz-')) return 'cs';
  if (lower === 'fi' || lower.startsWith('fi-')) return 'fi';
  if (lower === 'fil' || lower.startsWith('fil-') || lower === 'tl' || lower.startsWith('tl-')) return 'fil';
  if (lower === 'kk' || lower.startsWith('kk-')) return 'kk';
  if (lower === 'ms' || lower.startsWith('ms-')) return 'ms';
  if (lower === 'ro' || lower.startsWith('ro-')) return 'ro';
  if (lower === 'si' || lower.startsWith('si-')) return 'si';
  if (lower === 'sv' || lower.startsWith('sv-')) return 'sv';
  if (lower === 'uz' || lower.startsWith('uz-')) return 'uz';
  return null;
}

function resolveExplicitPanelLanguagePref() {
  let hostExplicitlyFalse = false;
  try {
    const hostSettings = (typeof window !== 'undefined' && window.__AGContextMeterSettings)
      || (typeof globalThis !== 'undefined' && globalThis.__AGContextMeterSettings);
    if (hostSettings && typeof hostSettings === 'object') {
      if (hostSettings.panelLanguageExplicit !== false) {
        const uiLang = normalizePanelLanguageExact(hostSettings.uiPreferences?.panelLanguage);
        if (uiLang) return uiLang;
      }
      if (hostSettings.panelLanguageExplicit === true) {
        const topLang = normalizePanelLanguageExact(hostSettings.panelLanguage);
        if (topLang) return topLang;
      }
      if (hostSettings.panelLanguageExplicit === false) {
        hostExplicitlyFalse = true;
      }
    }
  } catch { }
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const explicitFlag = localStorage.getItem('ag_panel_language_explicit');
      if (hostExplicitlyFalse) {
        if (explicitFlag !== '1') return null;
      } else if (explicitFlag === '0') {
        return null;
      }
      const localLang = normalizePanelLanguageExact(localStorage.getItem('ag_panel_language'));
      if (localLang) return localLang;
    }
  } catch { }
  return null;
}

function resolveHostClientLanguageSignal() {
  const winRef = typeof window !== 'undefined' ? window : null;
  const gRef = typeof globalThis !== 'undefined' ? globalThis : null;
  try {
    const i18nApi = winRef?.chrome?.i18n || gRef?.chrome?.i18n;
    if (i18nApi && typeof i18nApi.getUILanguage === 'function') {
      const rawUiLang = String(i18nApi.getUILanguage() || '').trim();
      if (rawUiLang) {
        const exactUi = normalizePanelLanguageExact(rawUiLang);
        if (exactUi) return exactUi;
      }
    }
  } catch { }
  try {
    const doc = typeof document !== 'undefined' ? document : (winRef?.document || null);
    const docEl = doc?.documentElement;
    const rawDocLang = String(
      (typeof docEl?.getAttribute === 'function' ? docEl.getAttribute('lang') : '') || docEl?.lang || ''
    ).trim();
    if (rawDocLang) {
      const exactDoc = normalizePanelLanguageExact(rawDocLang);
      if (exactDoc) return exactDoc;
    }
  } catch { }
  try {
    const locObj = (typeof location !== 'undefined' && location) || winRef?.location || gRef?.location || null;
    const rawSearch = typeof locObj?.search === 'string'
      ? locObj.search
      : (typeof locObj?.href === 'string' && locObj.href.includes('?') ? locObj.href.slice(locObj.href.indexOf('?')) : '');
    if (rawSearch) {
      const qVal = String(new URLSearchParams(rawSearch).get('locale') || '').trim();
      const qLow = qVal.toLowerCase();
      if (qVal && qLow !== 'auto' && qLow !== 'default') {
        const exactQuery = normalizePanelLanguageExact(qVal);
        if (exactQuery) return exactQuery;
      }
    }
  } catch { }
  try {
    const store = (typeof localStorage !== 'undefined' && localStorage) || winRef?.localStorage || null;
    if (store && typeof store.getItem === 'function') {
      const agyLoc = String(store.getItem('agy.locale') || '').trim();
      const agyLow = agyLoc.toLowerCase();
      if (agyLoc && agyLow !== 'auto' && agyLow !== 'default') {
        const exactAgy = normalizePanelLanguageExact(agyLoc);
        if (exactAgy) return exactAgy;
      }
    }
  } catch { }
  try {
    const i18nCfg = (winRef && winRef.__AGY_I18N_CONFIG__) || (gRef && gRef.__AGY_I18N_CONFIG__);
    if (i18nCfg && typeof i18nCfg === 'object' && i18nCfg.enabled === true) {
      return normalizePanelLanguageExact(i18nCfg.language) || 'zh-CN';
    }
  } catch { }
  try {
    const chCfg = (winRef && winRef.__AGY_CHINESE_CONFIG__) || (gRef && gRef.__AGY_CHINESE_CONFIG__);
    if (chCfg && typeof chCfg === 'object' && chCfg.enabled === true) {
      return normalizePanelLanguageExact(chCfg.language) || 'zh-CN';
    }
  } catch { }
  try {
    const nav = (typeof navigator !== 'undefined' && navigator) || winRef?.navigator || gRef?.navigator || null;
    if (nav && typeof nav === 'object') {
      const candidates = [];
      if (Array.isArray(nav.languages)) {
        for (let i = 0; i < nav.languages.length; i++) {
          const item = typeof nav.languages[i] === 'string' ? nav.languages[i].trim() : '';
          if (item) candidates.push(item);
        }
      }
      const primary = typeof nav.language === 'string' ? nav.language.trim() : '';
      if (primary) candidates.push(primary);
      if (candidates.length > 0) {
        for (let i = 0; i < candidates.length; i++) {
          const exactNav = normalizePanelLanguageExact(candidates[i]);
          if (exactNav) return exactNav;
        }
        return 'en';
      }
    }
  } catch { }
  return null;
}

function resolveInitialPanelLanguage() {
  return resolveExplicitPanelLanguagePref() || resolveHostClientLanguageSignal() || 'zh-CN';
}

let currentPanelLanguage = resolveInitialPanelLanguage();

function normalizePanelLanguage(lang) {
  return normalizePanelLanguageExact(lang) || 'zh-CN';
}

function getPanelLanguage() {
  return currentPanelLanguage;
}

const _BASE_TRI_PANEL_LANGUAGES = new Set(['zh-CN', 'zh-TW', 'en']);
const MAX_HYDRATED_EXTENSION_LOCALES = 2;
const _LOCALE_ROOT_SCOPE = (typeof this !== 'undefined' && this && typeof this === 'object') ? this : null;
const _PREDEFINED_SANDBOX_LOCALE_BUNDLES = (
  (typeof globalThis !== 'undefined' && globalThis && typeof globalThis.PANEL_LOCALE_BUNDLES === 'object' && !Array.isArray(globalThis.PANEL_LOCALE_BUNDLES) && globalThis.PANEL_LOCALE_BUNDLES)
  || (typeof window !== 'undefined' && window && typeof window.PANEL_LOCALE_BUNDLES === 'object' && !Array.isArray(window.PANEL_LOCALE_BUNDLES) && window.PANEL_LOCALE_BUNDLES)
  || (_LOCALE_ROOT_SCOPE && typeof _LOCALE_ROOT_SCOPE.PANEL_LOCALE_BUNDLES === 'object' && !Array.isArray(_LOCALE_ROOT_SCOPE.PANEL_LOCALE_BUNDLES) && _LOCALE_ROOT_SCOPE.PANEL_LOCALE_BUNDLES)
  || null
);
const _RAW_LOCALE_INSERT = /* @INSERT_PANEL_LOCALES */ {};
const _EFFECTIVE_RAW_LOCALE_SOURCE = (
  _RAW_LOCALE_INSERT
  && typeof _RAW_LOCALE_INSERT === 'object'
  && !Array.isArray(_RAW_LOCALE_INSERT)
  && Object.keys(_RAW_LOCALE_INSERT).length > 0
)
  ? _RAW_LOCALE_INSERT
  : (_PREDEFINED_SANDBOX_LOCALE_BUNDLES || {});

const _IS_PACKED_LOCALE_MODE = Boolean(
  _EFFECTIVE_RAW_LOCALE_SOURCE
  && _EFFECTIVE_RAW_LOCALE_SOURCE.__agPackedLocalesV1__ === 1
  && typeof _EFFECTIVE_RAW_LOCALE_SOURCE.keysJson === 'string'
  && _EFFECTIVE_RAW_LOCALE_SOURCE.payloads
  && typeof _EFFECTIVE_RAW_LOCALE_SOURCE.payloads === 'object'
  && !Array.isArray(_EFFECTIVE_RAW_LOCALE_SOURCE.payloads)
);

const _PACKED_LOCALE_KEYS_JSON = _IS_PACKED_LOCALE_MODE ? _EFFECTIVE_RAW_LOCALE_SOURCE.keysJson : '';
const _PACKED_LOCALE_PAYLOADS = _IS_PACKED_LOCALE_MODE ? _EFFECTIVE_RAW_LOCALE_SOURCE.payloads : null;
const _PACKED_LOCALE_CODES = Object.freeze(
  _IS_PACKED_LOCALE_MODE
    ? Object.keys(_PACKED_LOCALE_PAYLOADS).filter((code) => (
      code !== '__proto__'
      && code !== 'constructor'
      && code !== 'prototype'
      && typeof _PACKED_LOCALE_PAYLOADS[code] === 'string'
    ))
    : []
);
const _PACKED_LOCALE_CODE_SET = new Set(_PACKED_LOCALE_CODES);

let _parsedSharedLocaleKeys = null;
let _localePayloadParseCount = 0;
const _hydratedBuiltinLocales = new Map();
const _panelLocaleCustomOverrides = new Map();
const _deletedPanelLocaleCodes = new Set();
const PANEL_LOCALIZED_DICT_CACHE = new Map();

function _purgeLocaleDerivedCaches(code) {
  if (!code || typeof code !== 'string') return;
  const prefix = `${code}::`;
  for (const cacheKey of PANEL_LOCALIZED_DICT_CACHE.keys()) {
    if (cacheKey === code || (typeof cacheKey === 'string' && cacheKey.startsWith(prefix))) {
      PANEL_LOCALIZED_DICT_CACHE.delete(cacheKey);
    }
  }
  if (RTL_PANEL_LANGUAGES.has(code) && typeof _i18nRtlLru !== 'undefined' && _i18nRtlLru && typeof _i18nRtlLru.clear === 'function') {
    _i18nRtlLru.clear();
  }
}

function _ensureSharedLocaleKeysParsed() {
  if (_parsedSharedLocaleKeys !== null) return _parsedSharedLocaleKeys;
  if (!_IS_PACKED_LOCALE_MODE || !_PACKED_LOCALE_KEYS_JSON) {
    _parsedSharedLocaleKeys = [];
    return _parsedSharedLocaleKeys;
  }
  const parsed = JSON.parse(_PACKED_LOCALE_KEYS_JSON);
  _parsedSharedLocaleKeys = Array.isArray(parsed) ? parsed : [];
  return _parsedSharedLocaleKeys;
}

function _hydratePackedBuiltinLocale(code) {
  if (!_IS_PACKED_LOCALE_MODE || typeof code !== 'string' || !_PACKED_LOCALE_CODE_SET.has(code)) {
    return undefined;
  }
  if (_hydratedBuiltinLocales.has(code)) {
    const cached = _hydratedBuiltinLocales.get(code);
    _hydratedBuiltinLocales.delete(code);
    _hydratedBuiltinLocales.set(code, cached);
    return cached;
  }
  const rawPayload = _PACKED_LOCALE_PAYLOADS[code];
  if (typeof rawPayload !== 'string') return undefined;
  const sharedKeys = _ensureSharedLocaleKeysParsed();
  const tuple = JSON.parse(rawPayload);
  _localePayloadParseCount += 1;
  const values = Array.isArray(tuple) ? tuple[0] : null;
  const phrases = Array.isArray(tuple) ? tuple[1] : null;
  const ver = Array.isArray(tuple) ? tuple[2] : null;
  const hydratedObj = {};
  if (Array.isArray(values)) {
    const limit = Math.min(sharedKeys.length, values.length);
    for (let i = 0; i < limit; i++) {
      const v = values[i];
      if (v !== null && v !== undefined) {
        hydratedObj[sharedKeys[i]] = v;
      }
    }
  }
  if (phrases && typeof phrases === 'object' && !Array.isArray(phrases)) {
    hydratedObj.__phrases__ = phrases;
  }
  if (ver !== null && ver !== undefined) {
    hydratedObj.__version__ = ver;
  }
  while (_hydratedBuiltinLocales.size >= MAX_HYDRATED_EXTENSION_LOCALES) {
    const evictedCode = _hydratedBuiltinLocales.keys().next().value;
    if (evictedCode === undefined) break;
    _hydratedBuiltinLocales.delete(evictedCode);
    _purgeLocaleDerivedCaches(evictedCode);
  }
  _hydratedBuiltinLocales.set(code, hydratedObj);
  return hydratedObj;
}

function getLocaleHydrationStats() {
  return {
    packedMode: _IS_PACKED_LOCALE_MODE,
    totalPackedLocales: _IS_PACKED_LOCALE_MODE ? _PACKED_LOCALE_CODES.length : 0,
    hydratedLocales: Array.from(_hydratedBuiltinLocales.keys()),
    hydratedCount: _hydratedBuiltinLocales.size,
    parseCount: _localePayloadParseCount,
    keysParsed: _parsedSharedLocaleKeys !== null
  };
}

function evictHydratedLocales({ keepCurrent = true } = {}) {
  const activeNorm = keepCurrent ? normalizePanelLanguage(currentPanelLanguage) : null;
  const evictedLocales = [];
  for (const code of Array.from(_hydratedBuiltinLocales.keys())) {
    if (keepCurrent && activeNorm && code === activeNorm) continue;
    _hydratedBuiltinLocales.delete(code);
    _purgeLocaleDerivedCaches(code);
    evictedLocales.push(code);
  }
  return {
    evictedLocales,
    hydratedLocales: Array.from(_hydratedBuiltinLocales.keys()),
    hydratedCount: _hydratedBuiltinLocales.size
  };
}

const _builtinLocaleShell = {};
if (_IS_PACKED_LOCALE_MODE) {
  for (let i = 0; i < _PACKED_LOCALE_CODES.length; i++) {
    _builtinLocaleShell[_PACKED_LOCALE_CODES[i]] = undefined;
  }
} else if (_EFFECTIVE_RAW_LOCALE_SOURCE && typeof _EFFECTIVE_RAW_LOCALE_SOURCE === 'object') {
  Object.assign(_builtinLocaleShell, _EFFECTIVE_RAW_LOCALE_SOURCE);
}

const _BUILTIN_PANEL_LOCALE_BUNDLES = _IS_PACKED_LOCALE_MODE
  ? new Proxy(_builtinLocaleShell, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && _PACKED_LOCALE_CODE_SET.has(prop) && Object.prototype.hasOwnProperty.call(target, prop)) {
          return _hydratePackedBuiltinLocale(prop);
        }
        return Reflect.get(target, prop, receiver);
      },
      getOwnPropertyDescriptor(target, prop) {
        if (typeof prop === 'string' && Object.prototype.hasOwnProperty.call(target, prop)) {
          const val = _hydratedBuiltinLocales.has(prop) ? _hydratedBuiltinLocales.get(prop) : undefined;
          return { value: val, writable: true, enumerable: true, configurable: true };
        }
        return Reflect.getOwnPropertyDescriptor(target, prop);
      }
    })
  : _builtinLocaleShell;

const _panelLocaleShell = {};
if (_IS_PACKED_LOCALE_MODE) {
  for (let i = 0; i < _PACKED_LOCALE_CODES.length; i++) {
    _panelLocaleShell[_PACKED_LOCALE_CODES[i]] = undefined;
  }
} else {
  Object.assign(_panelLocaleShell, _BUILTIN_PANEL_LOCALE_BUNDLES);
}

function _hasExplicitLocaleOverride(code) {
  if (typeof code !== 'string') return false;
  if (_IS_PACKED_LOCALE_MODE) {
    return _panelLocaleCustomOverrides.has(code);
  }
  return Object.prototype.hasOwnProperty.call(_panelLocaleShell, code);
}

function _restoreBuiltinPanelLocaleSlot(code) {
  if (typeof code !== 'string') return;
  _panelLocaleCustomOverrides.delete(code);
  _deletedPanelLocaleCodes.delete(code);
  if (_IS_PACKED_LOCALE_MODE) {
    if (_PACKED_LOCALE_CODE_SET.has(code)) {
      _panelLocaleShell[code] = undefined;
    } else {
      delete _panelLocaleShell[code];
    }
  } else if (Object.prototype.hasOwnProperty.call(_BUILTIN_PANEL_LOCALE_BUNDLES, code)) {
    _panelLocaleShell[code] = _BUILTIN_PANEL_LOCALE_BUNDLES[code];
  } else {
    delete _panelLocaleShell[code];
  }
  _purgeLocaleDerivedCaches(code);
}

const PANEL_LOCALE_BUNDLES = _IS_PACKED_LOCALE_MODE
  ? new Proxy(_panelLocaleShell, {
      get(target, prop, receiver) {
        if (typeof prop === 'string') {
          if (_panelLocaleCustomOverrides.has(prop)) {
            return _panelLocaleCustomOverrides.get(prop);
          }
          if (_deletedPanelLocaleCodes.has(prop)) {
            return undefined;
          }
          if (_PACKED_LOCALE_CODE_SET.has(prop) && Object.prototype.hasOwnProperty.call(target, prop)) {
            return _hydratePackedBuiltinLocale(prop);
          }
        }
        return Reflect.get(target, prop, receiver);
      },
      set(target, prop, value, receiver) {
        if (typeof prop === 'string' && prop !== '__proto__' && prop !== 'constructor' && prop !== 'prototype') {
          _deletedPanelLocaleCodes.delete(prop);
          _panelLocaleCustomOverrides.set(prop, value);
          target[prop] = undefined;
          _purgeLocaleDerivedCaches(prop);
          return true;
        }
        return Reflect.set(target, prop, value, receiver);
      },
      deleteProperty(target, prop) {
        if (typeof prop === 'string') {
          _panelLocaleCustomOverrides.delete(prop);
          if (_PACKED_LOCALE_CODE_SET.has(prop)) {
            _deletedPanelLocaleCodes.add(prop);
            if (_hydratedBuiltinLocales.has(prop)) {
              _hydratedBuiltinLocales.delete(prop);
            }
          }
          delete target[prop];
          _purgeLocaleDerivedCaches(prop);
          return true;
        }
        return Reflect.deleteProperty(target, prop);
      },
      getOwnPropertyDescriptor(target, prop) {
        if (typeof prop === 'string' && Object.prototype.hasOwnProperty.call(target, prop)) {
          const val = _panelLocaleCustomOverrides.has(prop)
            ? _panelLocaleCustomOverrides.get(prop)
            : (_hydratedBuiltinLocales.has(prop) ? _hydratedBuiltinLocales.get(prop) : undefined);
          return { value: val, writable: true, enumerable: true, configurable: true };
        }
        return Reflect.getOwnPropertyDescriptor(target, prop);
      }
    })
  : _panelLocaleShell;

let _localeBundleGeneration = 0;
let _lastGlobalLocaleRegistryRef = null;
const _mergedGlobalLocaleMeta = new Map();

function _readGlobalLocaleRegistry() {
  if (typeof globalThis !== 'undefined' && globalThis.__AG_IDE_PANEL_LOCALES__ && typeof globalThis.__AG_IDE_PANEL_LOCALES__ === 'object') {
    return globalThis.__AG_IDE_PANEL_LOCALES__;
  }
  if (typeof window !== 'undefined' && window.__AG_IDE_PANEL_LOCALES__ && typeof window.__AG_IDE_PANEL_LOCALES__ === 'object') {
    return window.__AG_IDE_PANEL_LOCALES__;
  }
  return null;
}

function _computeLocalePackFingerprint(pack) {
  if (!pack || typeof pack !== 'object') return 'none';
  const keys = Object.keys(pack);
  const phrases = pack.__phrases__ && typeof pack.__phrases__ === 'object' ? pack.__phrases__ : null;
  const phraseCount = phrases ? Object.keys(phrases).length : 0;
  const ver = pack.__version__ !== undefined ? String(pack.__version__) : '';
  return `${keys.length}:${phraseCount}:${ver}`;
}

function _syncGlobalLocaleBundles(forceReset = false) {
  const globalReg = _readGlobalLocaleRegistry();
  if (!forceReset && globalReg === null && _lastGlobalLocaleRegistryRef === null) {
    return false;
  }
  let changed = forceReset || globalReg !== _lastGlobalLocaleRegistryRef;
  const currentKeys = globalReg ? Object.keys(globalReg) : [];
  if (!changed) {
    if (currentKeys.length !== _mergedGlobalLocaleMeta.size) {
      changed = true;
    } else {
      for (let i = 0; i < currentKeys.length; i++) {
        const code = currentKeys[i];
        const pack = globalReg[code];
        const prev = _mergedGlobalLocaleMeta.get(code);
        if (!prev || prev.ref !== pack || prev.fp !== _computeLocalePackFingerprint(pack)) {
          changed = true;
          break;
        }
      }
    }
  }
  if (!changed) return false;

  for (const prevCode of _mergedGlobalLocaleMeta.keys()) {
    _restoreBuiltinPanelLocaleSlot(prevCode);
  }
  _mergedGlobalLocaleMeta.clear();

  if (globalReg) {
    for (let i = 0; i < currentKeys.length; i++) {
      const code = currentKeys[i];
      if (code === '__proto__' || code === 'constructor' || code === 'prototype') continue;
      const pack = globalReg[code];
      _mergedGlobalLocaleMeta.set(code, { ref: pack, fp: _computeLocalePackFingerprint(pack) });
      if (pack === null) {
        delete PANEL_LOCALE_BUNDLES[code];
        continue;
      }
      if (!pack || typeof pack !== 'object' || Array.isArray(pack)) continue;
      const basePack = Object.prototype.hasOwnProperty.call(_BUILTIN_PANEL_LOCALE_BUNDLES, code)
        ? _BUILTIN_PANEL_LOCALE_BUNDLES[code]
        : null;
      if (basePack && typeof basePack === 'object') {
        const merged = Object.assign({}, basePack, pack);
        if (basePack.__phrases__ || pack.__phrases__) {
          merged.__phrases__ = Object.assign(
            {},
            basePack.__phrases__ && typeof basePack.__phrases__ === 'object' ? basePack.__phrases__ : null,
            pack.__phrases__ && typeof pack.__phrases__ === 'object' ? pack.__phrases__ : null
          );
        }
        PANEL_LOCALE_BUNDLES[code] = merged;
      } else {
        PANEL_LOCALE_BUNDLES[code] = pack;
      }
    }
  }

  _lastGlobalLocaleRegistryRef = globalReg;
  _localeBundleGeneration += 1;
  PANEL_LOCALIZED_DICT_CACHE.clear();
  if (typeof _i18nRtlLru !== 'undefined' && _i18nRtlLru && typeof _i18nRtlLru.clear === 'function') {
    _i18nRtlLru.clear();
  }
  return true;
}

const _I18N_LRU_MISS = Symbol('i18n_lru_miss');
function _createI18nLru(maxSize = 1024) {
  const limit = Math.max(32, Number(maxSize) || 1024);
  const store = new Map();
  return {
    get(key) {
      if (!store.has(key)) return _I18N_LRU_MISS;
      const val = store.get(key);
      store.delete(key);
      store.set(key, val);
      return val;
    },
    set(key, val) {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= limit) {
        store.delete(store.keys().next().value);
      }
      store.set(key, val);
      return val;
    },
    clear() {
      store.clear();
    },
    get size() {
      return store.size;
    }
  };
}

const _i18nTemplateLru = _createI18nLru(2048);
const _i18nRtlLru = _createI18nLru(1024);
_syncGlobalLocaleBundles(true);

function _compileI18nTemplate(templateStr) {
  if (templateStr.indexOf('{') === -1) return null;
  const useCache = templateStr.length <= 1024;
  if (useCache) {
    const hit = _i18nTemplateLru.get(templateStr);
    if (hit !== _I18N_LRU_MISS) return hit;
  }
  const re = /\{(\w+)\}/g;
  const literals = [];
  const keys = [];
  let lastIndex = 0;
  let m;
  while ((m = re.exec(templateStr)) !== null) {
    literals.push(templateStr.slice(lastIndex, m.index));
    keys.push(m[1]);
    lastIndex = m.index + m[0].length;
  }
  if (keys.length === 0) {
    return useCache ? _i18nTemplateLru.set(templateStr, null) : null;
  }
  literals.push(templateStr.slice(lastIndex));
  const compiled = Object.freeze({
    literals: Object.freeze(literals),
    keys: Object.freeze(keys)
  });
  return useCache ? _i18nTemplateLru.set(templateStr, compiled) : compiled;
}

function _renderI18nTemplate(templateText, vars) {
  const str = typeof templateText === 'string' ? templateText : String(templateText);
  if (!vars || typeof vars !== 'object' || str.indexOf('{') === -1) return str;
  const compiled = _compileI18nTemplate(str);
  if (!compiled) return str;
  const { literals, keys } = compiled;
  let out = literals[0];
  for (let i = 0; i < keys.length; i++) {
    const val = vars[keys[i]];
    if (val !== undefined && val !== null) out += String(val);
    out += literals[i + 1];
  }
  return out;
}

function _isolateRtlCached(text, normLang) {
  if (!RTL_PANEL_LANGUAGES.has(normLang) || typeof text !== 'string' || !text) return text;
  if (text.length > 512) return isolateRtlNumericSegments(text, normLang);
  const cacheKey = `${normLang}\0${text}`;
  const hit = _i18nRtlLru.get(cacheKey);
  if (hit !== _I18N_LRU_MISS) return hit;
  return _i18nRtlLru.set(cacheKey, isolateRtlNumericSegments(text, normLang));
}

function lookupLocaleBundleValue(lang, key, enFallback = null) {
  const norm = VALID_PANEL_LANGUAGES.has(lang) ? lang : normalizePanelLanguage(lang);
  const globalReg = _readGlobalLocaleRegistry();
  const hasGlobalEntry = Boolean(globalReg && Object.prototype.hasOwnProperty.call(globalReg, norm));
  if (_BASE_TRI_PANEL_LANGUAGES.has(norm) && !hasGlobalEntry && !_hasExplicitLocaleOverride(norm)) {
    return null;
  }
  let needsForceSync = false;
  if (hasGlobalEntry) {
    const gPack = globalReg[norm];
    const curPack = _IS_PACKED_LOCALE_MODE
      ? _panelLocaleCustomOverrides.get(norm)
      : (PANEL_LOCALE_BUNDLES && PANEL_LOCALE_BUNDLES[norm]);
    if (gPack && typeof gPack === 'object' && !Array.isArray(gPack)) {
      if (!curPack) {
        needsForceSync = true;
      } else if (key && Object.prototype.hasOwnProperty.call(gPack, key) && curPack[key] !== gPack[key]) {
        needsForceSync = true;
      } else if (
        enFallback
        && gPack.__phrases__
        && Object.prototype.hasOwnProperty.call(gPack.__phrases__, enFallback)
        && (!curPack.__phrases__ || curPack.__phrases__[enFallback] !== gPack.__phrases__[enFallback])
      ) {
        needsForceSync = true;
      }
    }
  }
  _syncGlobalLocaleBundles(needsForceSync);
  const bundle = PANEL_LOCALE_BUNDLES && PANEL_LOCALE_BUNDLES[norm];
  if (!bundle || typeof bundle !== 'object') return null;
  if (key && Object.prototype.hasOwnProperty.call(bundle, key)) {
    return bundle[key];
  }
  if (enFallback && bundle.__phrases__ && Object.prototype.hasOwnProperty.call(bundle.__phrases__, enFallback)) {
    return bundle.__phrases__[enFallback];
  }
  return null;
}

function localizeDictObjectRecursive(lang, baseObj, nsPrefix, bundle) {
  if (!baseObj || typeof baseObj !== 'object') return baseObj;
  if (Array.isArray(baseObj)) {
    return baseObj.map((v, idx) => localizeDictObjectRecursive(lang, v, `${nsPrefix}.${idx}`, bundle));
  }
  const out = {};
  const phrases = bundle?.__phrases__ || null;
  for (const [k, v] of Object.entries(baseObj)) {
    const fullKey = nsPrefix ? `${nsPrefix}.${k}` : k;
    if (typeof v === 'string') {
      if (bundle && Object.prototype.hasOwnProperty.call(bundle, fullKey)) {
        out[k] = bundle[fullKey];
      } else if (phrases && Object.prototype.hasOwnProperty.call(phrases, v)) {
        out[k] = phrases[v];
      } else {
        out[k] = v;
      }
    } else if (v && typeof v === 'object') {
      out[k] = localizeDictObjectRecursive(lang, v, fullKey, bundle);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function localizeDictForLang(lang, triDict, namespace = '') {
  if (!triDict || typeof triDict !== 'object') return {};
  const norm = VALID_PANEL_LANGUAGES.has(lang) ? lang : normalizePanelLanguage(lang);
  const globalReg = _readGlobalLocaleRegistry();
  if (_BASE_TRI_PANEL_LANGUAGES.has(norm)) {
    const hasGlobalEntry = Boolean(globalReg && Object.prototype.hasOwnProperty.call(globalReg, norm));
    if (!hasGlobalEntry && !_hasExplicitLocaleOverride(norm)) {
      return triDict[norm] || triDict.en || triDict['zh-CN'] || {};
    }
    _syncGlobalLocaleBundles();
    const overrideBundle = _hasExplicitLocaleOverride(norm) ? PANEL_LOCALE_BUNDLES[norm] : null;
    const baseTri = triDict[norm] || triDict.en || triDict['zh-CN'] || {};
    return overrideBundle ? localizeDictObjectRecursive(norm, baseTri, namespace, overrideBundle) : baseTri;
  }
  _syncGlobalLocaleBundles();
  const cacheKey = `${norm}::${namespace}`;
  if (namespace && PANEL_LOCALIZED_DICT_CACHE.has(cacheKey)) {
    return PANEL_LOCALIZED_DICT_CACHE.get(cacheKey);
  }
  const bundle = PANEL_LOCALE_BUNDLES && PANEL_LOCALE_BUNDLES[norm];
  const baseEn = triDict.en || triDict['zh-CN'] || {};
  const localized = bundle ? localizeDictObjectRecursive(norm, baseEn, namespace, bundle) : baseEn;
  if (namespace) PANEL_LOCALIZED_DICT_CACHE.set(cacheKey, localized);
  return localized;
}

function translateUiPhrase(lang, zhCn, zhTw, en, vars = null) {
  const rawLang = lang || currentPanelLanguage;
  const norm = VALID_PANEL_LANGUAGES.has(rawLang) ? rawLang : normalizePanelLanguage(rawLang);
  let text = '';
  if (norm === 'zh-CN') text = zhCn ?? en ?? '';
  else if (norm === 'zh-TW') text = zhTw ?? zhCn ?? en ?? '';
  else if (norm === 'en') text = en ?? zhCn ?? '';
  else {
    const bundleHit = lookupLocaleBundleValue(norm, null, en) || lookupLocaleBundleValue(norm, null, zhCn);
    text = bundleHit != null ? bundleHit : (en ?? zhCn ?? '');
  }
  const str = typeof text === 'string' ? text : String(text);
  if (!vars || typeof vars !== 'object') return str;
  return _renderI18nTemplate(str, vars);
}

try {
  const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
  if (g) {
    g.__AG_PANEL_LANGUAGES__ = PANEL_LANGUAGES;
    g.__AG_NORMALIZE_PANEL_LANG__ = normalizePanelLanguage;
    g.__AG_NORMALIZE_PANEL_LANG_EXACT__ = normalizePanelLanguageExact;
    g.__AG_RESOLVE_HOST_CLIENT_LANG__ = resolveHostClientLanguageSignal;
    g.__AG_IS_RTL_PANEL_LANG__ = isRtlPanelLanguage;
    g.__AG_GET_PANEL_DATE_LOCALE__ = getPanelDateLocale;
    g.__AG_LOCALIZE_DICT__ = localizeDictForLang;
    g.__AG_TR__ = translateUiPhrase;
    g.__AG_GET_LOCALE_HYDRATION_STATS__ = getLocaleHydrationStats;
    g.__AG_EVICT_HYDRATED_LOCALES__ = evictHydratedLocales;
    g.__AG_T__ = t;
    g.__AG_T_FOR_LANG__ = tForLang;
    g.__AG_TRANSLATE_BACKEND_TEXT__ = translateBackendText;
  }
} catch { }

const PANEL_I18N = {
  'deck.anatomy': { 'zh-CN': '上下文解剖', 'zh-TW': '上下文剖析', en: 'Context Anatomy' },
  'deck.stream': { 'zh-CN': '请求流谱', 'zh-TW': '請求流', en: 'Turn Stream' },
  'deck.studio': { 'zh-CN': '完整面板', 'zh-TW': '完整面板', en: 'Full Panel' },
  'settings.timelineMagneticSnap.title': { 'zh-CN': '会话时间线边界吸附与因果瀑布连线', 'zh-TW': '工作階段時間線邊界吸附與因果瀑布連線', en: 'Session Timeline boundary snap & waterfall links' },
  'settings.timelineMagneticSnap.desc': { 'zh-CN': '在会话时间线框选区间时自动吸附步骤与轮次边界，并在底部因果调用树右侧渲染瀑布流连接线', 'zh-TW': '在工作階段時間線框選區間時自動吸附步驟與輪次邊界，並在底部因果呼叫樹右側算繪瀑布流連接線', en: 'Snap brush selections to step and turn boundaries in Session Timeline and render waterfall connectors on the right side of the bottom causal call tree' },
  'settings.secondClickToggleDismiss.title': { 'zh-CN': '二次点击原处收起详情与取消选中', 'zh-TW': '二次點擊原處收起詳情與取消選取', en: 'Second-click same item to deselect & close details' },
  'settings.secondClickToggleDismiss.desc': { 'zh-CN': '再次点击当前已选中的顶栏视图、轮次、图表节点或列表项时，直接取消选中并关闭右侧详情面板', 'zh-TW': '再次點擊目前已選取的頂欄檢視、輪次、圖表節點或清單項目時，直接取消選取並關閉右側詳情面板', en: 'Click an already-selected topbar view, turn, chart node, or list item again to deselect it and close the right-side detail panel' },
  'deck.headroom': { 'zh-CN': '压缩前余量', 'zh-TW': '壓縮前餘量', en: 'Headroom' },
  'deck.ballast': { 'zh-CN': '常驻底座', 'zh-TW': '常駐基底', en: 'Base load' },
  'deck.live': { 'zh-CN': '动态对话', 'zh-TW': '動態對話', en: 'Live trajectory' },
  'deck.ledger': { 'zh-CN': '注入清单', 'zh-TW': '注入清單', en: 'Payload ledger' },
  'deck.lens': { 'zh-CN': '原文透视', 'zh-TW': '原文檢視', en: 'Source lens' },
  'personalInstructions.title': { 'zh-CN': '自定义回复指令', 'zh-TW': '自訂回覆指令', en: 'Custom reply instructions' },
  'personalInstructions.hint': { 'zh-CN': '为这台电脑上的所有本地项目设置回复语言、语气或格式.', 'zh-TW': '為這台電腦上的所有本機專案設定回覆語言、語氣或格式.', en: 'Set the reply language, tone, or format for all local projects on this computer.' },
  'personalInstructions.edit': { 'zh-CN': '编辑指令', 'zh-TW': '編輯指令', en: 'Edit instructions' },
  'personalInstructions.cancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
  'personalInstructions.save': { 'zh-CN': '保存', 'zh-TW': '儲存', en: 'Save' },
  'personalInstructions.example': { 'zh-CN': '例如：先给结论，再说明原因.', 'zh-TW': '例如：先給結論，再說明原因.', en: 'For example, start with the conclusion, then explain why.' },
  'personalInstructions.tooLong': { 'zh-CN': '指令过长，请缩短后再保存.', 'zh-TW': '指令過長，請縮短後再儲存.', en: 'These instructions are too long. Shorten them and save again.' },
  'personalInstructions.conflict': { 'zh-CN': '规则文件已被修改. 请复制草稿，取消后重新打开.', 'zh-TW': '規則檔案已被修改. 請複製草稿，取消後重新開啟.', en: 'The rule file has changed. Copy your draft, cancel, and reopen the editor.' },
  'personalInstructions.unavailable': { 'zh-CN': '无法读写指令文件，请重试.', 'zh-TW': '無法讀寫指令檔案，請再試一次.', en: 'Could not access the instructions file. Please try again.' },
  'personalInstructions.cleared': { 'zh-CN': '已清空', 'zh-TW': '已清空', en: 'Cleared' },
  'prefs.saving': { 'zh-CN': '保存中...', 'zh-TW': '儲存中...', en: 'Saving...' },
  'prefs.saved': { 'zh-CN': '已保存', 'zh-TW': '已儲存', en: 'Saved' },
  'prefs.stateOn': { 'zh-CN': '已开启', 'zh-TW': '已開啟', en: 'On' },
  'prefs.stateOff': { 'zh-CN': '已关闭', 'zh-TW': '已關閉', en: 'Off' },
  'prefs.toggleFailed': { 'zh-CN': '保存失败 · 已恢复原值 · {reason}', 'zh-TW': '儲存失敗 · 已還原原值 · {reason}', en: 'Failed · Reverted · {reason}' },
  'prefs.saveError': { 'zh-CN': '未保存 · {reason}', 'zh-TW': '未儲存 · {reason}', en: 'Save failed · {reason}' },
  'accounts.ruleUnsaved': { 'zh-CN': '有未保存的切号规则', 'zh-TW': '有未儲存的切號規則', en: 'Unsaved switching rule' },
  'accounts.ruleSavedOn': { 'zh-CN': '规则已保存，自动切号已启用', 'zh-TW': '規則已儲存，自動切號已啟用', en: 'Rule saved. Auto-switch is on.' },
  'accounts.ruleSavedOff': { 'zh-CN': '规则已保存，自动切号已关闭', 'zh-TW': '規則已儲存，自動切號已關閉', en: 'Rule saved. Auto-switch is off.' },
  'accounts.toggleNeedSaveDraft': { 'zh-CN': '规则有未保存修改，请先点击保存规则', 'zh-TW': '規則有未儲存修改，請先點擊儲存規則', en: 'Save pending rule edits before toggling auto-switch.' },
  'accounts.toggleNeedCandidates': { 'zh-CN': '启用自动切号前请先勾选至少 1 个备选账号', 'zh-TW': '啟用自動切號前請先勾選至少 1 個備選帳號', en: 'Select at least 1 candidate account before enabling auto-switch.' },
  'accounts.ruleThreshold': { 'zh-CN': '阈值需要在 1% 到 95% 之间', 'zh-TW': '閾值需在 1% 到 95% 之間', en: 'Enter a threshold from 1% to 95%.' },
  'accounts.blockedReason.restartWindow': { 'zh-CN': '当前需要重启才能切号. 等待只剩一个空闲窗口.', 'zh-TW': '目前需要重新啟動才能切號. 等待只剩一個閒置視窗.', en: 'Switch requires a restart. Waiting for a single idle window.' },
  'compact.settings.title': { 'zh-CN': '上下文压缩', 'zh-TW': '上下文壓縮', en: 'Context compaction' },
  'compact.settings.now': { 'zh-CN': '压缩当前会话', 'zh-TW': '壓縮目前工作階段', en: 'Compact current chat' },
  'compact.settings.auto': { 'zh-CN': '自动压缩', 'zh-TW': '自動壓縮', en: 'Auto-compact' },
  'compact.settings.threshold': { 'zh-CN': '上下文阈值 (%)', 'zh-TW': '上下文閾值 (%)', en: 'Context threshold (%)' },
  'compact.settings.invalid': { 'zh-CN': '请输入 50 到 99 的整数阈值.', 'zh-TW': '請輸入 50 到 99 的整數閾值.', en: 'Enter a whole-number threshold between 50 and 99.' },
  'compact.settings.saveFailed': { 'zh-CN': '压缩设置未保存.', 'zh-TW': '壓縮設定未儲存.', en: 'Compaction settings were not saved.' },
  'compact.settings.busy': { 'zh-CN': '等待当前生成或压缩完成.', 'zh-TW': '等待目前生成或壓縮完成.', en: 'Wait for the current response or compaction to finish.' },
  'compact.settings.unavailable': { 'zh-CN': '当前会话无法执行官方 /compact.', 'zh-TW': '目前工作階段無法執行官方 /compact.', en: 'The official /compact command is unavailable for this chat.' },
  'compact.settings.nativeNodeFailed': { 'zh-CN': '未能还原为宿主原生压缩命令节点，已取消发送以避免误发纯文本.', 'zh-TW': '未能還原為宿主原生壓縮命令節點，已取消發送以避免誤發純文字.', en: 'Failed to materialize native compact command node, send aborted to avoid plain text.' },
  'compact.settings.draft': { 'zh-CN': '需要一个空闲、无草稿和附件的会话输入框.', 'zh-TW': '需要一個閒置、無草稿及附件的輸入框.', en: 'Requires one idle composer with no draft or attachments.' },
  'compact.settings.noModel': { 'zh-CN': '请先在当前会话中选择一个可用模型.', 'zh-TW': '請先在目前工作階段中選擇一個可用模型.', en: 'Select an available model in the current chat first.' },
  'compact.settings.submitted': { 'zh-CN': '已提交官方 /compact，进度见顶栏圆环.', 'zh-TW': '已送出官方 /compact，進度見頂欄圓環.', en: 'Official /compact sent. Progress appears in the context ring.' },
  'badge.aria': { 'zh-CN': '会话与上下文统计', 'zh-TW': '對話與 Context 統計', en: 'Session and context statistics' },
  'badge.reading': { 'zh-CN': '读取中…', 'zh-TW': '讀取中…', en: 'Loading…' },
  'badge.speed.aria': { 'zh-CN': '当前会话平均生成速度与耗时统计', 'zh-TW': '目前工作階段平均生成速度與耗時統計', en: 'Session average output speed and latency' },
  'badge.tokens.aria': { 'zh-CN': 'Token 用量一览', 'zh-TW': 'Token 用量總覽', en: 'Token usage overview' },
  'badge.cli.aria': { 'zh-CN': '启动 CLI', 'zh-TW': '啟動 CLI', en: 'Launch CLI' },
  'badge.cli.title': { 'zh-CN': '一键启动 Antigravity CLI 终端并进入当前项目目录', 'zh-TW': '一鍵啟動 Antigravity CLI 終端機並進入目前專案目錄', en: 'Launch Antigravity CLI in the current workspace' },
  'badge.overflow.aria': { 'zh-CN': '更多统计指标', 'zh-TW': '更多統計指標', en: 'More metrics' },
  'tip.title.default': { 'zh-CN': '上下文窗口：', 'zh-TW': 'Context 視窗：', en: 'Context window:' },
  'tip.pct.notReady': { 'zh-CN': '数据尚未就绪', 'zh-TW': '資料尚未就緒', en: 'Data not ready' },
  'tip.detail.loading': { 'zh-CN': '正在读取当前会话上下文用量…', 'zh-TW': '正在讀取目前對話 Context 用量…', en: 'Reading current session context usage…' },
  'overflow.aria': { 'zh-CN': '切换统计面板菜单', 'zh-TW': '切換統計面板選單', en: 'Switch metrics panel menu' },
  'overflow.panelSwitcherAria': { 'zh-CN': '切换统计面板', 'zh-TW': '切換統計面板', en: 'Switch statistics panel' },
  'overflow.context': { 'zh-CN': '当前上下文', 'zh-TW': '目前 Context', en: 'Current context' },
  'overflow.contextDetail': { 'zh-CN': '上下文详情与历史', 'zh-TW': 'Context 詳情與歷史', en: 'Context & history' },
  'overflow.speed': { 'zh-CN': '输出速度对比', 'zh-TW': '輸出速度對比', en: 'Output speed' },
  'overflow.tokens': { 'zh-CN': 'Token 累计用量', 'zh-TW': 'Token 累計用量', en: 'Token usage' },
  'overflow.cacheHit': { 'zh-CN': '缓存命中率', 'zh-TW': '快取命中率', en: 'Cache hit rate' },
  'overflow.requests': { 'zh-CN': '实时请求明细', 'zh-TW': '即時請求明細', en: 'Live requests' },
  'overflow.cli': { 'zh-CN': '启动 CLI 终端', 'zh-TW': '啟動 CLI 終端機', en: 'Launch CLI' },
  'overflow.showRadialOrb': { 'zh-CN': '显示悬浮圆球', 'zh-TW': '顯示懸浮圓球', en: 'Show Floating Orb' },
  'overflow.showRadialOrbAction': { 'zh-CN': '恢复', 'zh-TW': '恢復', en: 'Show' },
  'radial.orb.aria': { 'zh-CN': '上下文悬浮圆环与快捷径向菜单', 'zh-TW': '上下文懸浮圓環與捷徑徑向選單', en: 'Floating context ring and radial quick menu' },
  'radial.orb.title': { 'zh-CN': '点击展开或收起径向菜单 · 拖动调位 · 右键隐藏', 'zh-TW': '點擊展開或收合徑向選單 · 拖曳調位 · 右鍵隱藏', en: 'Click to toggle radial menu · Drag to move · Right-click to hide' },
  'radial.orb.hiddenToast': { 'zh-CN': '已隐藏悬浮圆球，可从顶栏菜单或配置页随时恢复显示.', 'zh-TW': '已隱藏懸浮圓球，可從頂欄選單或設定頁隨時恢復顯示.', en: 'Floating orb hidden. Restore it anytime from the topbar menu or Settings.' },
  'radial.center.closeAria': { 'zh-CN': '收起径向菜单', 'zh-TW': '收合徑向選單', en: 'Close radial menu' },
  'radial.center.closeTitle': { 'zh-CN': '点击或按 Esc 收起', 'zh-TW': '點擊或按 Esc 收合', en: 'Click or press Esc to close' },
  'radial.item.context': { 'zh-CN': '当前会话', 'zh-TW': '目前工作階段', en: 'Session' },
  'radial.item.quota': { 'zh-CN': '模型额度', 'zh-TW': '模型額度', en: 'Quota' },
  'radial.item.tokens': { 'zh-CN': 'Token 统计', 'zh-TW': 'Token 統計', en: 'Tokens' },
  'radial.item.speed': { 'zh-CN': '速度对比', 'zh-TW': '速度對比', en: 'Speed' },
  'radial.item.requests': { 'zh-CN': '实时请求', 'zh-TW': '即時請求', en: 'Requests' },
  'radial.item.cli': { 'zh-CN': '启动 CLI', 'zh-TW': '啟動 CLI', en: 'Launch CLI' },
  'radial.item.cliRightHint': { 'zh-CN': '启动 CLI · 右键直达配置', 'zh-TW': '啟動 CLI · 右鍵直達設定', en: 'Launch CLI · Right-click for Settings' },
  'cli.launching': { 'zh-CN': '正在打开 Antigravity CLI…', 'zh-TW': '正在開啟 Antigravity CLI…', en: 'Opening Antigravity CLI…' },
  'cli.launched': { 'zh-CN': '已启动 CLI：{path}', 'zh-TW': '已啟動 CLI：{path}', en: 'CLI launched: {path}' },
  'cli.error': { 'zh-CN': '启动 CLI 失败：{err}', 'zh-TW': '啟動 CLI 失敗：{err}', en: 'Failed to launch CLI: {err}' },
  'cli.unavailable': { 'zh-CN': '当前环境不支持启动 CLI', 'zh-TW': '目前環境不支援啟動 CLI', en: 'CLI launch is unavailable in this environment' },

  'panel.ctx.aria': { 'zh-CN': '会话与上下文详情', 'zh-TW': '對話與 Context 詳細資訊', en: 'Session & Context Details' },
  'panel.ctx.title': { 'zh-CN': '当前会话上下文', 'zh-TW': '目前對話 Context', en: 'Context Viewer' },
  'panel.ctx.fullName': { 'zh-CN': 'Antigravity Context Viewer', 'zh-TW': 'Antigravity Context Viewer', en: 'Antigravity Context Viewer' },
  'panel.ctx.viewModel': { 'zh-CN': '查看模型', 'zh-TW': '檢視模型', en: 'Model' },
  'panel.ctx.viewModelTitle': { 'zh-CN': '按厂商查看不同模型的上下文设置', 'zh-TW': '依廠商檢視不同模型的上下文設定', en: 'Inspect context settings by vendor and model' },
  'panel.ctx.loadingModels': { 'zh-CN': '正在读取模型…', 'zh-TW': '正在讀取模型…', en: 'Loading models…' },
  'panel.ctx.backCurrent': { 'zh-CN': '回到当前模型', 'zh-TW': '回到目前模型', en: 'Back to current' },
  'panel.ctx.backCurrentTitle': { 'zh-CN': '回到当前会话正在使用的模型', 'zh-TW': '回到目前工作階段正在使用的模型', en: 'Switch back to the active session model' },
  'header.settings.aria': { 'zh-CN': '打开设置', 'zh-TW': '開啟設定', en: 'Open settings' },
  'header.settings.title': { 'zh-CN': '设置语言、代理与外观', 'zh-TW': '設定語言、代理與外觀', en: 'Language, proxy & appearance settings' },
  'header.github.aria': { 'zh-CN': '打开 GitHub 仓库', 'zh-TW': '開啟 GitHub 儲存庫', en: 'Open GitHub repository' },
  'header.contextDetails.aria': { 'zh-CN': '打开上下文汇总', 'zh-TW': '開啟上下文彙總', en: 'Open context summary' },
  'header.contextDetails.title': { 'zh-CN': '上下文汇总 · 用量总览 · 模型横向比较 · 分类组成', 'zh-TW': '上下文彙總 · 用量總覽 · 模型橫向比較 · 分類組成', en: 'Context summary · usage overview · model comparison · composition' },
  'header.profileHome.aria': { 'zh-CN': '打开个人用量主页', 'zh-TW': '開啟個人用量主頁', en: 'Open personal usage home' },
  'header.profileHome.title': { 'zh-CN': '个人用量主页 · 令牌消耗 · 活力度 · 套餐价格', 'zh-TW': '個人用量主頁 · 權杖消耗 · 活躍度 · 方案價格', en: 'Personal usage home · tokens · activity · plan price' },
  'header.update.aria': { 'zh-CN': '检查插件更新', 'zh-TW': '檢查外掛更新', en: 'Check for updates' },
  'header.palette.aria': { 'zh-CN': '外观与调色设置', 'zh-TW': '外觀與配色設定', en: 'Appearance & color settings' },
  'header.close.aria': { 'zh-CN': '收起详情', 'zh-TW': '收起詳細資訊', en: 'Close panel' },
  'header.switchCompact': { 'zh-CN': '⇄ 精简模式', 'zh-TW': '⇄ 精簡模式', en: '⇄ Compact' },
  'header.switchCompactShort': { 'zh-CN': '⇄ 精简', 'zh-TW': '⇄ 精簡', en: '⇄ Compact' },
  'header.switchCompactTitle': { 'zh-CN': '切换至原生概览右栏精简模式', 'zh-TW': '切換至原生概覽右欄精簡模式', en: 'Switch to compact mode in the native Overview pane' },
  'header.returnCompact': { 'zh-CN': '↩ 返回精简模式', 'zh-TW': '↩ 返回精簡模式', en: '↩ Back to Compact' },
  'header.returnCompactShort': { 'zh-CN': '↩ 精简', 'zh-TW': '↩ 精簡', en: '↩ Compact' },
  'header.returnCompactTitle': { 'zh-CN': '关闭临时完整面板并返回精简模式', 'zh-TW': '關閉臨時完整面板並返回精簡模式', en: 'Close temporary full panel and return to compact mode' },
  'tabs.aria': { 'zh-CN': '上下文面板分页', 'zh-TW': '上下文面板分頁', en: 'Context panel tabs' },
  'tab.session': { 'zh-CN': '当前会话', 'zh-TW': '目前工作階段', en: 'Session' },
  'tab.models': { 'zh-CN': '模型设置', 'zh-TW': '模型設定', en: 'Models' },
  'tab.speed': { 'zh-CN': '速度对比', 'zh-TW': '速度對比', en: 'Speed' },
  'tab.accounts': { 'zh-CN': '账号与共享池', 'zh-TW': '帳號與共享池', en: 'Accounts & Pools' },
  'tab.settings': { 'zh-CN': '配置', 'zh-TW': '配置', en: 'setting' },

  'session.costBar.title': { 'zh-CN': '当前模型调用的 API 等值参考金额，按已返回用量或实时生成估算', 'zh-TW': '目前模型呼叫的 API 等值參考金額，依已回傳用量或即時生成估算', en: 'Estimated API-equivalent cost for the current model (based on returned usage or live output)' },
  'session.roundCost': { 'zh-CN': '本轮估值：{val}', 'zh-TW': '本輪估值：{val}', en: 'This turn: {val}' },
  'session.sessionCost': { 'zh-CN': '当前会话合计：{val}', 'zh-TW': '目前工作階段合計：{val}', en: 'Session total: {val}' },
  'session.roundCost.dash': { 'zh-CN': '本轮估值：—', 'zh-TW': '本輪估算：—', en: 'This turn: —' },
  'session.sessionCost.dash': { 'zh-CN': '当前会话合计：—', 'zh-TW': '目前對話合計：—', en: 'Session total: —' },
  'session.keySummary.title': { 'zh-CN': '核心用量速览', 'zh-TW': '核心用量速覽', en: 'Context Summary' },
  'session.badge.reading': { 'zh-CN': '读取中', 'zh-TW': '讀取中', en: 'Loading' },
  'session.stat.used': { 'zh-CN': '当前已用', 'zh-TW': '目前已用', en: 'Used' },
  'session.stat.limit': { 'zh-CN': '预算上限', 'zh-TW': '預算上限', en: 'Budget Limit' },
  'session.stat.remaining': { 'zh-CN': '剩余可用', 'zh-TW': '剩餘可用', en: 'Remaining' },
  'session.keyTakeaway.loading': { 'zh-CN': '正在计算核心指标…', 'zh-TW': '正在計算核心指標…', en: 'Calculating key metrics…' },
  'session.speedSummary.title': { 'zh-CN': '最新生成速度与耗时', 'zh-TW': '最新生成速度與耗時', en: 'Latest Speed & Latency' },
  'session.speed.pending': { 'zh-CN': '待生成', 'zh-TW': '待生成', en: 'Idle' },
  'session.speed.rate': { 'zh-CN': '输出速度', 'zh-TW': '輸出速度', en: 'Output Speed' },
  'session.speed.duration': { 'zh-CN': '生成耗时', 'zh-TW': '生成耗時', en: 'Duration' },
  'session.speed.ttft': { 'zh-CN': '首字延迟', 'zh-TW': '首字延遲', en: 'TTFT' },
  'session.speed.tokens': { 'zh-CN': '本次输出', 'zh-TW': '本次輸出', en: 'Output' },
  'session.speed.wait': { 'zh-CN': '等待首次模型输出产生速度统计…', 'zh-TW': '等待首次模型輸出產生速度統計…', en: 'Waiting for the first model response…' },
  'session.compact.title': { 'zh-CN': '上下文设置', 'zh-TW': '上下文設定', en: 'Context Settings' },
  'session.compact.savedLabel': { 'zh-CN': '本模型已保存：', 'zh-TW': '本模型已儲存：', en: 'Saved for model: ' },
  'session.compact.clientLabel': { 'zh-CN': '客户端当前使用：', 'zh-TW': '用戶端目前使用：', en: 'Client active: ' },
  'session.compact.gotoModels': { 'zh-CN': '去模型设置 ›', 'zh-TW': '前往模型設定 ›', en: 'Model settings ›' },
  'session.techDrawer.title': { 'zh-CN': '底层技术参数与附件审计', 'zh-TW': '底層技術參數與附件稽核', en: 'Technical Metrics & Attachment Audit' },
  'session.techDrawer.expand': { 'zh-CN': '▼ 点击展开明细', 'zh-TW': '▼ 點擊展開明細', en: '▼ Show details' },
  'session.techDrawer.collapse': { 'zh-CN': '▲ 点击收起明细', 'zh-TW': '▲ 點擊收起明細', en: '▲ Hide details' },
  'session.tech.checking': { 'zh-CN': '正在核对请求和附件…', 'zh-TW': '正在核對請求與附件…', en: 'Checking requests and attachments…' },
  'session.tech.latestReq': { 'zh-CN': '最近一次模型请求', 'zh-TW': '最近一次模型請求', en: 'Latest Model Request' },
  'session.tech.reqStatus': { 'zh-CN': '请求状态', 'zh-TW': '請求狀態', en: 'Request status' },
  'session.tech.actual': { 'zh-CN': '模型返回输入＋输出', 'zh-TW': '模型回傳輸入＋輸出', en: 'Returned input + output' },
  'session.tech.estimate': { 'zh-CN': '客户端估算，可能漏附件', 'zh-TW': '用戶端估算，可能漏附件', en: 'Client estimate' },
  'session.tech.budget': { 'zh-CN': '客户端预算字段', 'zh-TW': '用戶端預算欄位', en: 'Client budget field' },
  'session.tech.serviceLimit': { 'zh-CN': '该次报错的服务端限制', 'zh-TW': '該次報錯的伺服器端限制', en: 'Server limit from error' },
  'session.tech.percent': { 'zh-CN': '相对客户端预算', 'zh-TW': '相對用戶端預算', en: 'Share of client budget' },
  'session.tech.sessionHeading': { 'zh-CN': '整个会话累计内容 · 本地估算', 'zh-TW': '整段對話累計內容 · 本機估算', en: 'Cumulative Session Content · Local Estimate' },
  'session.tech.sessionTotal': { 'zh-CN': '可读取文本 token 估算', 'zh-TW': '可讀取文字 Token 估算', en: 'Readable text token est.' },
  'session.tech.scanning': { 'zh-CN': '扫描中…', 'zh-TW': '掃描中…', en: 'Scanning…' },
  'session.tech.characters': { 'zh-CN': '实际读取文字字符数', 'zh-TW': '實際讀取文字字元數', en: 'Readable characters' },
  'session.tech.user': { 'zh-CN': '用户消息', 'zh-TW': '使用者訊息', en: 'User messages' },
  'session.tech.assistant': { 'zh-CN': '模型回复', 'zh-TW': '模型回覆', en: 'Assistant replies' },
  'session.tech.thinking': { 'zh-CN': '可见思考内容', 'zh-TW': '可見思考內容', en: 'Visible thinking' },
  'session.tech.tools': { 'zh-CN': '工具调用与工具输出', 'zh-TW': '工具呼叫與工具輸出', en: 'Tool calls & outputs' },
  'session.tech.summaries': { 'zh-CN': '历史压缩摘要', 'zh-TW': '歷史壓縮摘要', en: 'Compressed summaries' },
  'session.tech.system': { 'zh-CN': '当前系统提示与工具定义', 'zh-TW': '目前系統提示與工具定義', en: 'System prompt & tools' },
  'session.tech.injections': { 'zh-CN': '规则、恢复与系统注入', 'zh-TW': '規則、恢復與系統注入', en: 'Rules & context injections' },
  'session.tech.skills': { 'zh-CN': '技能文件指令加载', 'zh-TW': '技能檔案指令載入', en: 'Skill instructions loaded' },
  'session.tech.compositionGap': { 'zh-CN': '实报与本地估算差异', 'zh-TW': '實報與本機估算差異', en: 'Actual vs local est. delta' },
  'session.tech.gapVal': { 'zh-CN': '实报 {actual} vs 估算≈{est} ({diff})', 'zh-TW': '實報 {actual} vs 估算≈{est} ({diff})', en: 'Actual {actual} vs est. ≈{est} ({diff})' },
  'session.tech.subCount': { 'zh-CN': '{range} · {count} 次', 'zh-TW': '{range} · {count} 次', en: '{range} · {count}x' },
  'session.tech.attachments': { 'zh-CN': '上传／输出附件文本', 'zh-TW': '上傳／輸出附件文字', en: 'Attachment text' },
  'session.tech.steps': { 'zh-CN': '历史步骤完整性', 'zh-TW': '歷史步驟完整性', en: 'History completeness' },
  'session.tech.filesHeading': { 'zh-CN': '附件逐项检查', 'zh-TW': '附件逐項檢查', en: 'Attachment Inspection' },
  'session.tech.rescan': { 'zh-CN': '重新扫描整段会话与附件', 'zh-TW': '重新掃描整段對話與附件', en: 'Rescan session & attachments' },
  'session.tech.note': {
    'zh-CN': '会话累计包括可读取的全部归档历史；已压缩内容仍计入累计. 它不等于当前实际发送给模型的上下文，不能用累计值除以 1M 判断剩余空间. 附件原文与工具读出的文本可能在历史中分别出现，各按一次出现计入. 尚未发送的草稿与待上传附件不在归档内，暂未计入；新上传可能使下一次请求明显增长. <br><br>本地 token 区间是文本启发式估算，不是 Gemini 分词结果，也不是严格上下界. 图像、音视频、加密文件、不可访问文件和未解析部分会明确列为未知. 未知内容不按零处理；只有服务端返回的用量才标为实际统计. 此功能不向外部发送文件，不执行宏或公式.',
    'zh-TW': '工作階段累計包含可讀取的全部封存歷史；已壓縮內容仍計入累計. 它不等於目前實際傳送給模型的上下文，不能用累計值除以 1M 判斷剩餘空間. 附件原文與工具讀出的文字可能在歷史中分別出現，各按一次出現計入. 尚未傳送的草稿與待上傳附件不在封存內，暫未計入；新上傳可能使下一次請求明顯增長. <br><br>本機 token 區間是文字啟發式估算，不是 Gemini 分詞結果，也不是嚴格上下界. 影像、音視訊、加密檔案、無法存取檔案與未解析部分會明確列為未知. 未知內容不按零處理；只有伺服器端回傳的用量才標為實際統計. 此功能不向外部傳送檔案，不執行巨集或公式.',
    en: 'Cumulative session totals include all readable archived history (including compressed turns). They do not equal the active context sent to the model and must not be divided by 1M to judge remaining space. Attachment text and tool-read text may appear separately in history and are counted per occurrence. Unsent drafts and pending uploads are excluded.<br><br>Local token ranges are text heuristics, not exact Gemini tokenization or strict bounds. Images, audio/video, encrypted, inaccessible, or unparsed items are marked unknown (never zero). Only server-returned counts are labeled actual usage. No files are sent externally and no macros are executed.'
  },

  'models.list.aria': { 'zh-CN': '按厂商分组的模型产品列表', 'zh-TW': '依廠商分組的模型產品清單', en: 'Models grouped by vendor' },
  'models.list.empty': { 'zh-CN': '暂无已知模型，发一条消息或等待模型列表加载后显示.', 'zh-TW': '暫無已知模型，發送一則訊息或等待模型清單載入後顯示.', en: 'No models detected yet. Send a message or wait for the model list to load.' },
  'models.restartBtn': { 'zh-CN': '重启客户端使设置生效', 'zh-TW': '重新啟動用戶端使設定生效', en: 'Restart client to apply' },
  'models.btnRestartHost': { 'zh-CN': '重启客户端', 'zh-TW': '重新啟動用戶端', en: 'Restart Client' },
  'models.manualRestart': { 'zh-CN': '请手动重启：关闭所有 Antigravity 窗口（包括托盘图标里的“退出”），再重新打开 Antigravity.', 'zh-TW': '請手動重新啟動：關閉所有 Antigravity 視窗（包含系統匣圖示中的「結束」），再重新開啟 Antigravity.', en: 'Please restart manually: close all Antigravity windows (including Quit from the tray icon) and reopen Antigravity.' },
  'models.restartConfirm.text': { 'zh-CN': '重启会中断正在运行的任务. 请先保存未保存的内容.', 'zh-TW': '重新啟動會中斷正在執行的任務. 請先儲存未儲存的內容.', en: 'Restarting will interrupt active tasks. Please save any unsaved work first.' },
  'models.restartConfirm.cancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
  'models.restartConfirm.go': { 'zh-CN': '重启', 'zh-TW': '重新啟動', en: 'Restart' },
  'models.restart.restarting': { 'zh-CN': '正在重启客户端…', 'zh-TW': '正在重新啟動用戶端…', en: 'Restarting client…' },
  'models.restart.notExited': { 'zh-CN': '客户端没有退出，可能被取消或正在等待. 请手动重启.', 'zh-TW': '用戶端沒有結束，可能被取消或正在等待. 請手動重新啟動.', en: 'The client did not exit (cancelled or busy). Please restart manually.' },
  'models.conflict.title': { 'zh-CN': '这个模型的不同档位保存过不同长度，请选一个统一值.', 'zh-TW': '此模型的不同檔位儲存過不同長度，請選一個統一值.', en: 'Different efforts of this model have different saved limits. Pick one unified value.' },
  'models.conflict.keep': { 'zh-CN': '保留此值', 'zh-TW': '保留此值', en: 'Use this' },
  'models.card.waiting': { 'zh-CN': '等待读取模型…', 'zh-TW': '等待讀取模型…', en: 'Waiting for model…' },
  'models.card.efforts': { 'zh-CN': '可用档位：{val}', 'zh-TW': '可用檔位：{val}', en: 'Efforts: {val}' },
  'models.card.effortsEmpty': { 'zh-CN': '可用档位：—', 'zh-TW': '可用檔位：—', en: 'Efforts: —' },
  'models.card.sessionEffort': { 'zh-CN': '当前会话：{val}', 'zh-TW': '目前工作階段：{val}', en: 'Current session: {val}' },
  'models.card.unknownEffort': { 'zh-CN': '未知档位', 'zh-TW': '未知檔位', en: 'Unknown Effort' },
  'models.card.saved': { 'zh-CN': '已保存', 'zh-TW': '已儲存', en: 'Saved' },
  'models.card.savedSide': { 'zh-CN': '为这个模型记下的长度', 'zh-TW': '為此模型記下的長度', en: 'Saved limit for this model' },
  'models.card.request': { 'zh-CN': '请求携带', 'zh-TW': '請求攜帶', en: 'Request Attached' },
  'models.card.requestDefault': { 'zh-CN': '恢复客户端默认', 'zh-TW': '還原用戶端預設', en: 'Client Default' },
  'models.mode.aria': { 'zh-CN': '上下文设置模式', 'zh-TW': '上下文設定模式', en: 'Context setting mode' },
  'models.mode.unifiedTitle': { 'zh-CN': '所有模型统一设置', 'zh-TW': '所有模型統一設定', en: 'Unified for All Models' },
  'models.mode.unifiedDesc': { 'zh-CN': '设置一次，所有模型使用相同的上下文长度.', 'zh-TW': '設定一次，所有模型使用相同的上下文長度.', en: 'Set once; all models use the same context length.' },
  'models.mode.perModelTitle': { 'zh-CN': '按模型分别设置', 'zh-TW': '依模型個別設定', en: 'Per-Model Separate Settings' },
  'models.mode.perModelDesc': { 'zh-CN': '每个模型分别保存，使用哪个模型，就采用它的上下文长度.', 'zh-TW': '每個模型分別儲存，使用哪個模型，就採用其上下文長度.', en: 'Each model saved separately; active model uses its own length.' },
  'models.summary.mode': { 'zh-CN': '当前模式', 'zh-TW': '目前模式', en: 'Active Mode' },
  'models.summary.model': { 'zh-CN': '当前模型', 'zh-TW': '目前模型', en: 'Active Model' },
  'models.summary.length': { 'zh-CN': '目标设置与状态', 'zh-TW': '目標設定與狀態', en: 'Target & Status' },
  'models.status.savedPendingDispatch': { 'zh-CN': '已保存，下一次发送时尝试应用', 'zh-TW': '已儲存，下一次發送時嘗試套用', en: 'Saved; will attempt to apply on next message' },
  'models.status.dispatchedPendingConfirm': { 'zh-CN': '已发送设置，等待确认', 'zh-TW': '已發送設定，等待確認', en: 'Setting dispatched; awaiting confirmation' },
  'models.status.confirmed': { 'zh-CN': '实际预算已确认', 'zh-TW': '實際預算已確認', en: 'Observed budget confirmed' },
  'models.status.mismatch': { 'zh-CN': '未生效：目标值与观测值不一致', 'zh-TW': '未生效：目標值與觀測值不一致', en: 'Not active: target differs from observed budget' },
  'models.card.targetTitle': { 'zh-CN': '目标设置', 'zh-TW': '目標設定', en: 'Target Setting' },
  'models.card.actualRequestTitle': { 'zh-CN': '实际请求值', 'zh-TW': '實際請求值', en: 'Actual Request' },
  'models.card.convoIdTitle': { 'zh-CN': '对应会话', 'zh-TW': '對應工作階段', en: 'Conversation' },
  'models.card.convoIdSide': { 'zh-CN': '发生调用的会话标识', 'zh-TW': '觸發呼叫的工作階段識別碼', en: 'Conversation ID of call' },
  'models.card.diagnosisTitle': { 'zh-CN': '生效诊断', 'zh-TW': '生效診斷', en: 'Diagnosis' },
  'models.card.diagnosisSide': { 'zh-CN': '目标值与观测值比对结果', 'zh-TW': '目標值與觀測值比對結果', en: 'Target vs. observed comparison' },
  'models.card.modelUnavailable': { 'zh-CN': '不可用', 'zh-TW': '不可用', en: 'Unavailable' },
  'models.card.modelHistorical': { 'zh-CN': '历史归档', 'zh-TW': '歷史歸檔', en: 'Historical' },
  'models.summary.unconfirmed': { 'zh-CN': '待确认', 'zh-TW': '待確認', en: 'Pending' },
  'models.summary.pendingRestart': { 'zh-CN': '待重启生效', 'zh-TW': '待重啟生效', en: 'Pending Restart' },
  'models.status.pendingRestart': { 'zh-CN': '待重启生效', 'zh-TW': '待重啟生效', en: 'Pending Restart' },
  'models.summary.modelDefault': { 'zh-CN': '使用模型默认值', 'zh-TW': '使用模型預設值', en: 'Use model default' },
  'models.summary.unifiedTarget': { 'zh-CN': '所有模型统一生效', 'zh-TW': '所有模型統一生效', en: 'All models unified' },
  'models.card.detailsToggle': { 'zh-CN': '详细信息（配置来源、请求参数与预算验证）', 'zh-TW': '詳細資訊（設定來源、請求參數與預算驗證）', en: 'Details (Source, request params & budget)' },
  'models.card.requestSide': { 'zh-CN': '本次请求发送给底座的参数', 'zh-TW': '本次請求發送給底座的參數', en: 'Limit sent in request' },
  'models.card.client': { 'zh-CN': '底座引擎', 'zh-TW': '底座引擎', en: 'Base Engine' },
  'models.card.clientSide': { 'zh-CN': '底座透传与门禁状态', 'zh-TW': '底座透傳與門禁狀態', en: 'Pass-through & gate status' },
  'models.card.observedBudget': { 'zh-CN': '实测预算', 'zh-TW': '實測預算', en: 'Observed Budget' },
  'models.card.observedBudgetNone': { 'zh-CN': '尚未观测', 'zh-TW': '尚未觀測', en: 'Not observed yet' },
  'models.card.observedBudgetSide': { 'zh-CN': '对话中实际分配', 'zh-TW': '對話中實際分配', en: 'Allocated in live turns' },
  'models.card.observedSpeed': { 'zh-CN': '实测速度', 'zh-TW': '實測速度', en: 'Observed Speed' },
  'models.card.observedSpeedNone': { 'zh-CN': '暂无实测数据', 'zh-TW': '暫無實測資料', en: 'No speed data yet' },
  'models.card.gotoSpeed': { 'zh-CN': '查看速度对比 ›', 'zh-TW': '檢視速度對比 ›', en: 'Compare speed ›' },
  'models.preset.aria': { 'zh-CN': '上下文长度预设', 'zh-TW': '上下文長度預設', en: 'Context length presets' },
  'models.preset.default': { 'zh-CN': '恢复客户端默认', 'zh-TW': '恢復用戶端預設', en: 'Restore Client Default' },
  'models.preset.defaultSub': { 'zh-CN': '清除请求覆盖，由当前底座策略决定', 'zh-TW': '清除請求覆寫，由目前底座策略決定', en: 'Clear request override; follow active host policy' },
  'models.preset.p128Sub': { 'zh-CN': '插件预设 · 128,000 tokens', 'zh-TW': '外掛預設 · 128,000 tokens', en: 'Plugin preset · 128,000 tokens' },
  'models.preset.p256Sub': { 'zh-CN': '插件预设 · 256,000 tokens', 'zh-TW': '外掛預設 · 256,000 tokens', en: 'Plugin preset · 256,000 tokens' },
  'models.preset.p512Sub': { 'zh-CN': '插件预设 · 512,000 tokens', 'zh-TW': '外掛預設 · 512,000 tokens', en: 'Plugin preset · 512,000 tokens' },
  'models.preset.modelMax': { 'zh-CN': '按模型最大可用', 'zh-TW': '依模型最大可用', en: 'Max Usable for Model' },
  'models.preset.modelMaxSub': { 'zh-CN': '总窗口 - 最大输出（需元数据）', 'zh-TW': '總視窗 - 最大輸出（需中繼資料）', en: 'Context window - max output (needs metadata)' },
  'models.preset.dynamic': { 'zh-CN': '动态跟随', 'zh-TW': '動態跟隨', en: 'Dynamic Follow' },
  'models.preset.dynamicSub': { 'zh-CN': '不固定数值，按底座动态计算', 'zh-TW': '不固定數值，依底座動態計算', en: 'No fixed cap; compute dynamically on host' },
  'models.cap.window': { 'zh-CN': '模型总窗口', 'zh-TW': '模型總視窗', en: 'Context Window' },
  'models.cap.output': { 'zh-CN': '最大输出', 'zh-TW': '最大輸出', en: 'Max Output' },
  'models.cap.modelMax': { 'zh-CN': '模型理论输入上限', 'zh-TW': '模型理論輸入上限', en: 'Model Theoretical Input Cap' },
  'models.cap.clientPolicy': { 'zh-CN': '当前客户端限制', 'zh-TW': '目前用戶端限制', en: 'Current Client Policy Limit' },
  'models.cap.defaultCap': { 'zh-CN': '当前策略默认预算', 'zh-TW': '目前策略預設預算', en: 'Current Strategy Default' },
  'models.cap.range': { 'zh-CN': '当前可采纳输入范围', 'zh-TW': '目前可採納輸入範圍', en: 'Adoptable Input Range' },
  'models.cap.formulaLbl': { 'zh-CN': '来源与计算说明', 'zh-TW': '來源與計算說明', en: 'Source & Formula' },
  'models.cap.saved': { 'zh-CN': '已保存', 'zh-TW': '已儲存', en: 'Saved' },
  'models.cap.sent': { 'zh-CN': '最近请求携带', 'zh-TW': '最近請求攜帶', en: 'Last Request' },
  'models.cap.adopted': { 'zh-CN': '后端实际采用', 'zh-TW': '後端實際採用', en: 'Backend Adopted' },
  'models.card.tierCaps': { 'zh-CN': '档位能力', 'zh-TW': '檔位能力', en: 'Tier Capabilities' },
  'models.custom.label': { 'zh-CN': '自定义长度', 'zh-TW': '自訂長度', en: 'Custom limit' },
  'models.custom.placeholder': { 'zh-CN': '输入整数，例如 333333', 'zh-TW': '輸入整數，例如 333333', en: 'Enter integer, e.g. 333333' },
  'models.validation.defaultRange': { 'zh-CN': '可设置范围：16,384 – 2,097,152 tokens.', 'zh-TW': '可設定範圍：16,384 – 2,097,152 tokens.', en: 'Valid range: 16,384 – 2,097,152 tokens.' },
  'models.validation.empty': { 'zh-CN': '请输入 16,384 到 2,097,152 之间的整数.', 'zh-TW': '請輸入 16,384 到 2,097,152 之間的整數.', en: 'Enter an integer between 16,384 and 2,097,152.' },
  'models.validation.int': { 'zh-CN': '请输入整数（不要带小数或单位）.', 'zh-TW': '請輸入整數（不要帶小數或單位）.', en: 'Enter a whole integer without decimals or units.' },
  'models.validation.range': { 'zh-CN': '数值必须在 16,384 – 2,097,152 tokens 之间.', 'zh-TW': '數值必須在 16,384 – 2,097,152 tokens 之間.', en: 'Value must be between 16,384 and 2,097,152 tokens.' },
  'models.btn.save': { 'zh-CN': '保存', 'zh-TW': '儲存', en: 'Save' },
  'models.btn.saveApply': { 'zh-CN': '保存并应用', 'zh-TW': '儲存並套用', en: 'Save & Apply' },
  'models.btn.reset': { 'zh-CN': '恢复默认', 'zh-TW': '還原預設', en: 'Reset to Default' },
  'models.help.line1': { 'zh-CN': '保存：记住当前模型的设置. 底座引擎：一次性解除 256K 限制并启用动态跟随.', 'zh-TW': '儲存：記住目前模型的設定. 底座引擎：一次性解除 256K 限制並啟用動態跟隨.', en: 'Save: record limit for this model. Engine: unlock 256K limit and enable dynamic follow.' },
  'models.help.line2': { 'zh-CN': '各模型根据保存的设置独立生效，多会话与模型切换互不干扰.', 'zh-TW': '各模型依儲存的設定獨立生效，多工作階段與模型切換互不干擾.', en: 'Each model applies its saved setting independently without crosstalk across sessions or switches.' },
  'models.details.title': { 'zh-CN': '详细说明', 'zh-TW': '詳細說明', en: 'Details & Notes' },
  'models.details.li1': { 'zh-CN': '<strong>设置存在哪里</strong>：模型设置保存在插件的本地设置文件里，按模型产品记录. 「应用」会把一种设置写入客户端的语言服务，重启后由新进程读取.', 'zh-TW': '<strong>設定儲存在哪裡</strong>：模型設定儲存在外掛的本機設定檔中，依模型產品記錄. 「套用」會將設定寫入用戶端語言服務，重新啟動後由新行程讀取.', en: '<strong>Where settings live</strong>: Per-model preferences are stored in local plugin settings. "Apply" writes the selected limit to the client language server for the next restart.' },
  'models.details.li2': {
    'zh-CN': '<strong>几个数字的区别</strong>：<div>已保存：你为模型记下的目标. </div><div>请求携带：本次对话请求实际发送给底座的参数. </div><div>底座引擎：底座语言服务的动态跟随状态. </div><div>实测预算：对话请求中客户端实际分配的上下文预算. </div><div>服务端报错上限：只有服务端拒绝请求时才会出现. </div>',
    'zh-TW': '<strong>幾個數字的區別</strong>：<div>已儲存：你為模型記下的目標. </div><div>請求攜帶：本次對話請求實際發送給底座的參數. </div><div>底座引擎：底座語言服務的動態跟隨狀態. </div><div>實測預算：對話請求中用戶端實際分配的上下文預算. </div><div>伺服器端報錯上限：只有伺服器端拒絕請求時才會出現. </div>',
    en: '<strong>Understanding the numbers</strong>:<div>Saved: target limit for this model.</div><div>Request Attached: parameter sent in this turn.</div><div>Base Engine: follow state of the language server.</div><div>Observed budget: actual budget allocated in live turns.</div><div>Service limit: appears only when the server rejects a request.</div>'
  },
  'models.details.li3': { 'zh-CN': '<strong>影响范围</strong>：底座引擎采用动态跟随架构，每个对话请求按当前所选模型分别携带独立上下文参数，多会话与多模型并发隔离生效.', 'zh-TW': '<strong>影響範圍</strong>：底座引擎採用動態跟隨架構，每個對話請求按目前所選模型分別攜帶獨立上下文參數，多工作階段與多模型並發隔離生效.', en: '<strong>Scope</strong>: The base engine uses a dynamic follow architecture, where each request carries independent context limits per model with full multi-session isolation.' },
  'models.details.li4': {
    'zh-CN': '<strong>验证范围</strong>：<div>已验证：客户端重启后读到了新设置，并在之后的会话中观测到对应预算. </div><div>未验证：真实超长请求能否被服务端完整接受；账号风险未知. </div>',
    'zh-TW': '<strong>驗證範圍</strong>：<div>已驗證：用戶端重啟後讀到了新設定，並在之後的對話中觀測到對應預算. </div><div>未驗證：真實超長請求能否被伺服器端完整接受；帳號風險未知. </div>',
    en: '<strong>Verification scope</strong>:<div>Verified: client read the new setting after restart and live turns showed the updated budget.</div><div>Unverified: whether the server accepts full ultra-long requests; account risk is unknown.</div>'
  },
  'models.details.li5': { 'zh-CN': '<strong>精确数值</strong>：512K = 512,000 tokens；可设置范围 16,384 – 2,097,152 tokens；跟随模型不固定数值.', 'zh-TW': '<strong>精確數值</strong>：512K = 512,000 tokens；可設定範圍 16,384 – 2,097,152 tokens；跟隨模型不固定數值.', en: '<strong>Exact values</strong>: 512K = 512,000 tokens; allowed range 16,384 – 2,097,152 tokens; Follow Model has no fixed cap.' },
  'models.btn.restoreOriginal': { 'zh-CN': '客户端恢复原始设置', 'zh-TW': '用戶端恢復原始設定', en: 'Restore Client Default' },
  'models.btn.refreshStatus': { 'zh-CN': '刷新状态', 'zh-TW': '重新整理狀態', en: 'Refresh' },
  'models.status.detecting': { 'zh-CN': '正在检测当前 Antigravity 状态…', 'zh-TW': '正在偵測目前 Antigravity 狀態…', en: 'Detecting current Antigravity status…' },
  'models.meta.mode': { 'zh-CN': '当前配置 / 实测', 'zh-TW': '目前設定 / 實測', en: 'Config / Observed' },
  'models.meta.target': { 'zh-CN': '目标进程', 'zh-TW': '目標行程', en: 'Target Binary' },
  'models.meta.arch': { 'zh-CN': '系统架构', 'zh-TW': '系統架構', en: 'Architecture' },
  'models.meta.backup': { 'zh-CN': '原版备份状态', 'zh-TW': '原版備份狀態', en: 'Original Backup' },
  'models.credit.source': { 'zh-CN': '方案来源：', 'zh-TW': '方案來源：', en: 'Source:' },
  'models.credit.author': { 'zh-CN': '原作者帖子 (Linux.do @23375) ↗', 'zh-TW': '原作者文章 (Linux.do @23375) ↗', en: 'Original Post (Linux.do @23375) ↗' },
  'models.credit.authorTitle': { 'zh-CN': '点击在系统默认浏览器中打开原作者帖子', 'zh-TW': '點擊在系統預設瀏覽器中開啟原作者文章', en: 'Open original post in default browser' },
  'models.credit.copy': { 'zh-CN': '复制链接', 'zh-TW': '複製連結', en: 'Copy Link' },
  'models.credit.copyTitle': { 'zh-CN': '复制原作者帖子链接', 'zh-TW': '複製原作者文章連結', en: 'Copy original post link' },
  'models.credit.adapter': { 'zh-CN': '本项目负责 Node.js 适配与集成', 'zh-TW': '本專案負責 Node.js 適配與整合', en: 'Node.js adaptation & integration by this project' },

  'status.savedDefault': { 'zh-CN': '未单独设置 · 使用默认', 'zh-TW': '未單獨設定 · 使用預設', en: 'Default' },
  'status.savedShortDefault': { 'zh-CN': '默认', 'zh-TW': '預設', en: 'Default' },
  'status.badge.unavailable': { 'zh-CN': '暂时无法读取客户端状态', 'zh-TW': '暫時無法讀取用戶端狀態', en: 'Client status unavailable' },
  'status.badge.reading': { 'zh-CN': '状态读取中…', 'zh-TW': '狀態讀取中…', en: 'Reading status…' },
  'status.badge.pendingRestart': { 'zh-CN': '需要重启', 'zh-TW': '需要重新啟動', en: 'Restart Required' },
  'status.badge.notPatched': { 'zh-CN': '未修改 · 默认', 'zh-TW': '未修改 · 預設', en: 'Unmodified' },
  'status.badge.unconfirmed': { 'zh-CN': '状态未确认', 'zh-TW': '狀態未確認', en: 'Unconfirmed' },
  'status.badge.loaded': { 'zh-CN': '已加载', 'zh-TW': '已載入', en: 'Active' },
  'status.badge.failed': { 'zh-CN': '应用失败', 'zh-TW': '套用失敗', en: 'Apply Failed' },
  'status.client.reading': { 'zh-CN': '客户端设置：状态读取中…', 'zh-TW': '用戶端設定：狀態讀取中…', en: 'Client setting: reading…' },
  'status.client.pendingRestart': { 'zh-CN': '待重启：已设置为 {val}，重启后生效', 'zh-TW': '待重啟：已設定為 {val}，重啟後生效', en: 'Pending restart: set to {val}, restart client to apply' },
  'status.client.loadedFixed': { 'zh-CN': '当前已加载的设置：{val}', 'zh-TW': '目前已載入的設定：{val}', en: 'Active loaded setting: {val}' },
  'status.client.loadedDynamic': { 'zh-CN': '当前已加载的设置：跟随模型', 'zh-TW': '目前已載入的設定：跟隨模型', en: 'Active loaded setting: Follow Model' },
  'status.client.loadedDefault': { 'zh-CN': '当前已加载的设置：官方默认', 'zh-TW': '目前已載入的設定：官方預設', en: 'Active loaded setting: Official Default' },
  'status.client.unknown': { 'zh-CN': '当前已加载设置：未知', 'zh-TW': '目前已載入設定：未知', en: 'Active loaded setting: unknown' },
  'status.client.dynamic': { 'zh-CN': '客户端设置：跟随模型 · 按各模型自身上限', 'zh-TW': '用戶端設定：跟隨模型 · 依各模型自身上限', en: 'Client setting: Follow Model' },
  'status.client.fixed': { 'zh-CN': '客户端设置：{val} · 全局统一长度', 'zh-TW': '用戶端設定：{val} · 全域統一長度', en: 'Client setting: {val} · unified' },
  'msg.savedUnified': { 'zh-CN': '已为该模型保存统一设置.', 'zh-TW': '已為此模型儲存統一設定.', en: 'Saved unified setting for this model.' },
  'msg.saveUnifiedFail': { 'zh-CN': '保存统一设置失败：{err}', 'zh-TW': '儲存統一設定失敗：{err}', en: 'Failed to save unified setting: {err}' },
  'msg.saved': { 'zh-CN': '已保存', 'zh-TW': '已儲存', en: 'Saved' },
  'msg.resetDefault': { 'zh-CN': '已恢复默认设置.', 'zh-TW': '已恢復預設設定.', en: 'Reset to default.' },
  'msg.resetStillUsing': { 'zh-CN': '客户端仍在使用 {val}. 需要时请在「详细说明」里点「客户端恢复原始设置」.', 'zh-TW': '用戶端仍在使用 {val}. 需要時請在「詳細說明」中點擊「用戶端恢復原始設定」.', en: 'Client is still using {val}. Use "Restore Client Default" in Details if needed.' },
  'msg.clearFail': { 'zh-CN': '清除设置失败：{err}', 'zh-TW': '清除設定失敗：{err}', en: 'Failed to clear setting: {err}' },
  'msg.appliedRestart': { 'zh-CN': '已应用. 重启客户端后生效.', 'zh-TW': '已套用. 重新啟動用戶端後生效.', en: 'Applied. Restart the client to take effect.' },
  'msg.alreadyClient': { 'zh-CN': '客户端已经是这个设置', 'zh-TW': '用戶端已經是此設定', en: 'Client is already using this setting.' },
  'msg.applied': { 'zh-CN': '已应用当前设置.', 'zh-TW': '已套用目前設定.', en: 'Setting applied.' },
  'msg.restoredRestart': { 'zh-CN': '客户端已恢复原始设置，重启客户端后生效.', 'zh-TW': '用戶端已恢復原始設定，重新啟動用戶端後生效.', en: 'Client restored to original default. Restart to take effect.' },
  'msg.restoreFail': { 'zh-CN': '恢复原始设置失败', 'zh-TW': '恢復原始設定失敗', en: 'Failed to restore client default' },
  'msg.writeBusy': { 'zh-CN': '客户端正在占用文件，写入失败. 请关闭客户端后再试.', 'zh-TW': '用戶端正在佔用檔案，寫入失敗. 請關閉用戶端後再試.', en: 'File is in use by the client. Close the client and try again.' },
  'msg.writeFail': { 'zh-CN': '写入失败：{err}', 'zh-TW': '寫入失敗：{err}', en: 'Write failed: {err}' },
  'msg.unknownErr': { 'zh-CN': '未知错误', 'zh-TW': '未知錯誤', en: 'Unknown error' },

  'speed.range.aria': { 'zh-CN': '时间范围', 'zh-TW': '時間範圍', en: 'Time range' },
  'speed.range.1d': { 'zh-CN': '今日', 'zh-TW': '今日', en: 'Today' },
  'speed.range.3d': { 'zh-CN': '近 3 天', 'zh-TW': '近 3 天', en: '3D' },
  'speed.range.5d': { 'zh-CN': '近 5 天', 'zh-TW': '近 5 天', en: '5D' },
  'speed.range.7d': { 'zh-CN': '近一周', 'zh-TW': '近一週', en: '1W' },
  'speed.range.30d': { 'zh-CN': '近 30 天', 'zh-TW': '近 30 天', en: '30D' },
  'speed.range.all': { 'zh-CN': '全量历史', 'zh-TW': '完整歷史', en: 'All history' },
  'speed.range.custom': { 'zh-CN': '自定义', 'zh-TW': '自訂', en: 'Custom' },
  'speed.range.start': { 'zh-CN': '开始日期', 'zh-TW': '開始日期', en: 'Start date' },
  'speed.range.end': { 'zh-CN': '结束日期', 'zh-TW': '結束日期', en: 'End date' },
  'speed.range.apply': { 'zh-CN': '应用', 'zh-TW': '套用', en: 'Apply' },
  'speed.range.invalid': { 'zh-CN': '请选择有效的起止日期', 'zh-TW': '請選擇有效的起訖日期', en: 'Choose a valid date range' },
  'speed.origin.aria': { 'zh-CN': '样本来源', 'zh-TW': '樣本來源', en: 'Sample origin' },
  'speed.origin.all': { 'zh-CN': '全部来源', 'zh-TW': '全部來源', en: 'All sources' },
  'speed.origin.chat': { 'zh-CN': '日常对话', 'zh-TW': '日常對話', en: 'Chat' },
  'speed.metric.aria': { 'zh-CN': '对比指标', 'zh-TW': '對比指標', en: 'Metric' },
  'speed.metric.tps': { 'zh-CN': '输出速度 tok/s', 'zh-TW': '輸出速度 tok/s', en: 'Output tok/s' },
  'speed.metric.ttft': { 'zh-CN': '首字延迟 TTFT', 'zh-TW': '首字延遲 TTFT', en: 'TTFT' },
  'speed.metric.duration': { 'zh-CN': '总耗时', 'zh-TW': '總耗時', en: 'Duration' },
  'speed.filter.source': { 'zh-CN': '数据源', 'zh-TW': '資料來源', en: 'Source' },
  'speed.filter.metric': { 'zh-CN': '对比指标', 'zh-TW': '對比指標', en: 'Metric' },
  'speed.hero.title': { 'zh-CN': '模型速度 PK 对比台', 'zh-TW': '模型速度 PK 對比台', en: 'Model Speed PK Board' },
  'speed.hero.selectedPrev': { 'zh-CN': '已选', 'zh-TW': '已選', en: 'Picked' },
  'speed.hero.selectedUnit': { 'zh-CN': '款', 'zh-TW': '款', en: 'models' },
  'speed.hero.addModel': { 'zh-CN': '+ 添加模型对比', 'zh-TW': '+ 新增模型對比', en: '+ Add model' },
  'speed.hero.clear': { 'zh-CN': '清空选择', 'zh-TW': '清空選擇', en: 'Clear' },
  'speed.algo.median': { 'zh-CN': '中位数', 'zh-TW': '中位數', en: 'Median' },
  'speed.algo.mean': { 'zh-CN': '均值', 'zh-TW': '均值', en: 'Mean' },
  'speed.algo.composite': { 'zh-CN': '综合效率', 'zh-TW': '綜合效率', en: 'Composite' },
  'speed.filter.algo': { 'zh-CN': '统计口径', 'zh-TW': '統計口徑', en: 'Statistic' },
  'speed.hero.champion': { 'zh-CN': '最快', 'zh-TW': '最快', en: 'Fastest' },
  'speed.hero.current': { 'zh-CN': '当前模型', 'zh-TW': '目前模型', en: 'Current' },
  'speed.hero.emptyPk': { 'zh-CN': '尚未选择对比模型 · 在下方排行中勾选即可', 'zh-TW': '尚未選擇對比模型 · 在下方排行中勾選即可', en: 'No model picked yet · tick models in the ranking below' },
  'speed.hero.emptyTrend': { 'zh-CN': '暂无对比曲线', 'zh-TW': '暫無對比曲線', en: 'No trend to plot' },
  'speed.hero.fastest': { 'zh-CN': '当前模型 · 最快', 'zh-TW': '目前模型 · 最快', en: 'Current · Fastest' },
  'speed.hero.base': { 'zh-CN': '基准 {x}x', 'zh-TW': '基準 {x}x', en: 'Base {x}x' },
  'speed.hero.slower': { 'zh-CN': '慢 {pct}%', 'zh-TW': '慢 {pct}%', en: '{pct}% slower' },
  'speed.hero.faster': { 'zh-CN': '快 {pct}%', 'zh-TW': '快 {pct}%', en: '{pct}% faster' },
  'speed.hero.rankN': { 'zh-CN': '对比项 #{n}', 'zh-TW': '對比項 #{n}', en: 'Compare #{n}' },
  'speed.hero.firstBest': { 'zh-CN': '首字最快', 'zh-TW': '首字最快', en: 'Fastest TTFT' },
  'speed.hero.ttft': { 'zh-CN': '首字延迟 TTFT', 'zh-TW': '首字延遲 TTFT', en: 'TTFT' },
  'speed.hero.medianOut': { 'zh-CN': '中位输出', 'zh-TW': '中位輸出', en: 'Median output' },
  'speed.hero.samples': { 'zh-CN': '统计样本', 'zh-TW': '統計樣本', en: 'Samples' },
  'speed.hero.lowSample': { 'zh-CN': '样本 {n} · 偏少', 'zh-TW': '樣本 {n} · 偏少', en: 'Samples {n} · low' },
  'speed.hero.sampleCount': { 'zh-CN': '{n} 次', 'zh-TW': '{n} 次', en: '{n}x' },
  'speed.trend.title': { 'zh-CN': '各模型速度走势 · tok/s', 'zh-TW': '各模型速度走勢 · tok/s', en: 'Speed by model · tok/s' },
  'speed.trend.titleTtft': { 'zh-CN': '各模型首字延迟走势 · s', 'zh-TW': '各模型首字延遲走勢 · s', en: 'TTFT by model · s' },
  'speed.trend.titleDuration': { 'zh-CN': '各模型总耗时走势 · s', 'zh-TW': '各模型總耗時走勢 · s', en: 'Request duration by model · s' },
  'speed.trend.stability': { 'zh-CN': '速度平稳度', 'zh-TW': '速度平穩度', en: 'Stability' },
  'speed.trend.granularity.day': { 'zh-CN': '按日聚合', 'zh-TW': '按日彙整', en: 'Grouped by day' },
  'speed.trend.granularity.week': { 'zh-CN': '按周聚合', 'zh-TW': '按週彙整', en: 'Grouped by week' },
  'speed.trend.granularity.hour': { 'zh-CN': '按小时聚合', 'zh-TW': '按小時彙整', en: 'Grouped by hour' },
  'speed.trend.granularity.sample': { 'zh-CN': '按采样序列', 'zh-TW': '按採樣序列', en: 'Individual samples' },
  'speed.trend.today': { 'zh-CN': '今日', 'zh-TW': '今日', en: 'Today' },
  'session.widget.magnetFit': { 'zh-CN': '并排边界', 'zh-TW': '並排邊界', en: 'Side-by-side limit' },
  'session.preset.saveNew': { 'zh-CN': '保存', 'zh-TW': '儲存', en: 'Save' },
  'session.preset.newGroup': { 'zh-CN': '新建分组', 'zh-TW': '新增分組', en: 'New Group' },
  'session.preset.newGroupDefaultName': { 'zh-CN': '新分组 {n}', 'zh-TW': '新分組 {n}', en: 'Group {n}' },
  'session.preset.emptyTitle': { 'zh-CN': '当前分组暂无模块', 'zh-TW': '目前分組尚無模組', en: 'No modules in this group' },
  'session.preset.emptyDesc': { 'zh-CN': '打开模块管理从零勾选需要的卡片，随后点击保存即可固化此分组.', 'zh-TW': '開啟模組管理從零勾選需要的卡片，隨後點擊儲存即可固化此分組.', en: 'Open Module Manager to select cards from scratch, then click Save.' },
  'session.preset.emptyOpenMgr': { 'zh-CN': '打开模块管理', 'zh-TW': '開啟模組管理', en: 'Open Module Manager' },
  'session.preset.overwrite': { 'zh-CN': '覆盖保存', 'zh-TW': '覆寫儲存', en: 'Save changes' },
  'session.preset.rename': { 'zh-CN': '重命名', 'zh-TW': '重新命名', en: 'Rename' },
  'session.preset.delete': { 'zh-CN': '删除预设', 'zh-TW': '刪除預設', en: 'Delete preset' },
  'session.preset.name': { 'zh-CN': '预设名称', 'zh-TW': '預設名稱', en: 'Preset name' },
  'session.preset.submit': { 'zh-CN': '保存', 'zh-TW': '儲存', en: 'Save' },
  'session.preset.cancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
  'session.widget.requestCost': { 'zh-CN': "请求明细", 'zh-TW': "請求明細", en: "Requests" },
  'session.requestCost.empty': { 'zh-CN': '暂无已完成的请求', 'zh-TW': '暫無已完成的請求', en: 'No completed requests' },
  'session.requestCost.total': { 'zh-CN': '会话估算 {cost} · 缓存节省 {savings} · {percent}', 'zh-TW': '工作階段估算 {cost} · 快取節省 {savings} · {percent}', en: 'Session estimate {cost} · Cache saved {savings} · {percent}' },
  'session.requestCost.tokens': { 'zh-CN': '新增 {input} · 缓存 {cache} · 输出 {output}', 'zh-TW': '新增 {input} · 快取 {cache} · 輸出 {output}', en: 'Input {input} · Cached {cache} · Output {output}' },
  'session.requestCost.price': { 'zh-CN': '估算 {cost} · 节省 {savings}', 'zh-TW': '估算 {cost} · 節省 {savings}', en: 'Estimate {cost} · Saved {savings}' },
  'session.requestCost.unpriced': { 'zh-CN': '{n} 次无费率', 'zh-TW': '{n} 次無費率', en: '{n} requests without rates' },
  'speed.rank.title': { 'zh-CN': '全量模型统计排行 · 点击勾选加入对比', 'zh-TW': '全量模型統計排行 · 點擊勾選加入對比', en: 'All model ranking · tick to compare' },
  'speed.rank.countTotal': { 'zh-CN': '共 {n} 个已测模型', 'zh-TW': '共 {n} 個已測模型', en: '{n} measured models' },
  'speed.rank.searchPlaceholder': { 'zh-CN': '过滤模型名称或架构标签', 'zh-TW': '過濾模型名稱或架構標籤', en: 'Filter model or tag' },
  'speed.rank.sortAria': { 'zh-CN': '排序方式', 'zh-TW': '排序方式', en: 'Sort' },
  'speed.rank.sortTps': { 'zh-CN': '中位速度降序', 'zh-TW': '中位速度降序', en: 'Median speed desc' },
  'speed.rank.sortTtft': { 'zh-CN': '首字延迟升序', 'zh-TW': '首字延遲升序', en: 'TTFT asc' },
  'speed.rank.sortSamples': { 'zh-CN': '样本数降序', 'zh-TW': '樣本數降序', en: 'Samples desc' },
  'speed.rank.colPick': { 'zh-CN': '对比', 'zh-TW': '對比', en: 'Pick' },
  'speed.rank.colModel': { 'zh-CN': '模型规格与配置', 'zh-TW': '模型規格與設定', en: 'Model & config' },
  'speed.rank.colDist': { 'zh-CN': '吞吐速度分布 · tok/s', 'zh-TW': '吞吐速度分布 · tok/s', en: 'Throughput · tok/s' },
  'speed.rank.colMetric': { 'zh-CN': '核心实测指标 · 中位数', 'zh-TW': '核心實測指標 · 中位數', en: 'Core metrics · median' },
  'speed.rank.note': { 'zh-CN': '速率仅统计有效 Streaming 生成周期 · 已剔除首次网络握手耗时', 'zh-TW': '速率僅統計有效 Streaming 生成週期 · 已剔除首次網路握手耗時', en: 'Rate counts valid streaming cycles only · first handshake excluded' },
  'speed.rank.export': { 'zh-CN': '导出 CSV', 'zh-TW': '匯出 CSV', en: 'Export CSV' },
  'speed.rank.exportOk': { 'zh-CN': '已导出 {n} 行', 'zh-TW': '已匯出 {n} 行', en: 'Exported {n} rows' },
  'speed.rank.reset': { 'zh-CN': '重置筛选', 'zh-TW': '重置篩選', en: 'Reset filters' },
  'speed.rank.empty': { 'zh-CN': '没有匹配的模型', 'zh-TW': '沒有符合的模型', en: 'No matching model' },
  'speed.rank.current': { 'zh-CN': '· 当前使用', 'zh-TW': '· 目前使用', en: '· In use' },
  'speed.barTitle.tps': { 'zh-CN': '输出速度对比', 'zh-TW': '輸出速度對比', en: 'Output Speed Comparison' },
  'speed.barTitle.ttft': { 'zh-CN': '首字延迟对比', 'zh-TW': '首字延遲對比', en: 'First-Token Latency (TTFT)' },
  'speed.barTitle.duration': { 'zh-CN': '总耗时对比', 'zh-TW': '總耗時對比', en: 'Total Duration Comparison' },
  'speed.empty': { 'zh-CN': '还没有可用的速度记录. 正常对话后会自动积累.', 'zh-TW': '還沒有可用的速度記錄. 正常對話後會自動累積.', en: 'No speed samples yet. Samples are recorded automatically during normal chats.' },
  'speed.barNote': { 'zh-CN': '以各模型与档位的中位数统计；不足 3 条标注“样本少”. 总耗时受输出长度影响，条件相近时才可比较.', 'zh-TW': '以各模型與檔位的中位數統計；不足 3 筆標註「樣本少」. 總耗時受輸出長度影響，條件相近時才可比較.', en: 'Bars show median per model & effort; <3 samples are marked "Low n". Total duration depends on output length.' },
  'speed.lineTitle': { 'zh-CN': '单模型速度趋势', 'zh-TW': '單模型速度趨勢', en: 'Model Speed Trend' },
  'speed.linePickTitle': { 'zh-CN': '选择一个模型与档位查看速度变化', 'zh-TW': '選擇一個模型與檔位檢視速度變化', en: 'Select a model & effort to view speed trend' },
  'speed.lineNoModel': { 'zh-CN': '暂无模型记录', 'zh-TW': '暫無模型記錄', en: 'No model records' },
  'speed.activeTestNote': { 'zh-CN': '主动测试：未接通. 目前没有可靠的指定模型调用入口，暂时只能使用日常对话的实测记录.', 'zh-TW': '主動測試：未接通. 目前沒有可靠的指定模型呼叫入口，暫時只能使用日常對話的實測記錄.', en: 'Active benchmark: unavailable. No reliable per-model probe endpoint exists yet; showing live chat measurements only.' },
  'speed.lowSample': { 'zh-CN': '样本少', 'zh-TW': '樣本少', en: 'Low n' },
  'speed.samples': { 'zh-CN': '{n} 条', 'zh-TW': '{n} 筆', en: '{n} samples' },
  'speed.median': { 'zh-CN': '中位数：{val}', 'zh-TW': '中位數：{val}', en: 'Median: {val}' },
  'speed.avg': { 'zh-CN': '均值：{val}', 'zh-TW': '均值：{val}', en: 'Avg: {val}' },
  'speed.sampleCount': { 'zh-CN': '样本数：{n} 条', 'zh-TW': '樣本數：{n} 筆', en: 'Samples: {n}' },
  'speed.latestAt': { 'zh-CN': '最近：{time}', 'zh-TW': '最近：{time}', en: 'Latest: {time}' },

  'settings.back': { 'zh-CN': '‹ 返回', 'zh-TW': '‹ 返回', en: '‹ Back' },
  'settings.title': { 'zh-CN': '设置语言、网络代理与外观', 'zh-TW': '設定語言、網路代理與外觀', en: 'Settings: Language, Proxy & Appearance' },
  'settings.panelLang.title': { 'zh-CN': 'Context Viewer 插件面板语言', 'zh-TW': 'Context Viewer 外掛面板語言', en: 'Context Viewer Panel Language' },
  'settings.panelLang.aria': { 'zh-CN': '插件面板语言', 'zh-TW': '外掛面板語言', en: 'Panel language' },
  'settings.panelLang.desc': { 'zh-CN': '控制 Context Viewer 面板、按钮、图表与提示文字. 切换立即生效并保存，重启后保留；不改写上下文长度，不触发重启.', 'zh-TW': '控制 Context Viewer 面板、按鈕、圖表與提示文字. 切換立即生效並儲存，重啟後保留；不改寫上下文長度，不觸發重啟.', en: 'Controls Context Viewer UI, charts, and messages. Applies and saves immediately without changing context limits or restarting.' },
  'settings.panelLang.saved': { 'zh-CN': '已切换并保存', 'zh-TW': '已切換並儲存', en: 'Saved' },
  'settings.panelLang.saveLocal': { 'zh-CN': '已切换，仅本地生效', 'zh-TW': '已切換，僅本機生效', en: 'Applied locally' },
  'settings.clientLang.title': { 'zh-CN': 'Antigravity 客户端界面语言', 'zh-TW': 'Antigravity 用戶端介面語言', en: 'Antigravity Client UI Language' },
  'settings.clientLang.aria': { 'zh-CN': '客户端界面语言', 'zh-TW': '用戶端介面語言', en: 'Client UI language' },
  'settings.clientLang.statusLabel': { 'zh-CN': '客户端当前语言与生效方式', 'zh-TW': '用戶端目前語言與生效方式', en: 'Client language status & apply behavior' },
  'settings.clientLang.licenseNote': { 'zh-CN': '说明：此设置控制 Antigravity 客户端本身，与上方插件面板语言相互独立. 切换客户端语言需重新安装/重启客户端后生效. 由于上游客户端繁体中文词典 qqxpee/antigravity2-cn 未声明开源许可证，暂未内置客户端繁体中文选项.', 'zh-TW': '說明：此設定控制 Antigravity 用戶端本身，與上方外掛面板語言相互獨立. 切換用戶端語言需重新安裝／重新啟動用戶端後生效. 由於上游用戶端繁體中文詞典 qqxpee/antigravity2-cn 未聲明開源授權，暫未內建用戶端繁體中文選項.', en: 'Note: Controls Antigravity itself, independent from Panel Language. Changing client language requires reinstalling/restarting Antigravity. Traditional Chinese client dicts from qqxpee/antigravity2-cn have no declared license and are not bundled.' },
  'settings.clientLang.sourceLabel': { 'zh-CN': '汉化方案来源：', 'zh-TW': '中文化方案來源：', en: 'Localization source:' },
  'settings.clientLang.sourceValue': { 'zh-CN': 'AntigravityChinese · 开源社区贡献', 'zh-TW': 'AntigravityChinese · 開源社群貢獻', en: 'AntigravityChinese · Community' },
  'settings.proxy.title': { 'zh-CN': '免 TUN 网络直连与本地代理', 'zh-TW': '免 TUN 網路直連與本機代理', en: 'TUN-free Local Proxy' },
  'settings.proxy.statusLabel': { 'zh-CN': '代理直连配置与状态', 'zh-TW': '代理直連設定與狀態', en: 'Proxy configuration & status' },
  'settings.proxy.urlLabel': { 'zh-CN': '本地代理地址，如 http://127.0.0.1:7897：', 'zh-TW': '本機代理位址，如 http://127.0.0.1:7897：', en: 'Local proxy URL, e.g. http://127.0.0.1:7897:' },
  'settings.proxy.bypassLabel': { 'zh-CN': '绕过代理列表 NO_PROXY：', 'zh-TW': '略過代理清單 NO_PROXY：', en: 'Bypass list NO_PROXY:' },
  'settings.proxy.testBtn': { 'zh-CN': '测试代理连通性', 'zh-TW': '測試代理連通性', en: 'Test Proxy' },
  'settings.colors.title': { 'zh-CN': '指标与背景颜色自定义', 'zh-TW': '指標與背景顏色自訂', en: 'Metric & Background Colors' },
  'settings.colors.panelBg': { 'zh-CN': '面板与菜单统一背景色', 'zh-TW': '面板與選單統一背景色', en: 'Unified panel & menu background' },
  'settings.colors.ringUsed': { 'zh-CN': '圆环已用部分', 'zh-TW': '圓環已用部分', en: 'Ring used' },
  'settings.colors.ringTrack': { 'zh-CN': '圆环轨道', 'zh-TW': '圓環軌道', en: 'Ring track' },
  'settings.colors.contextText': { 'zh-CN': '上下文用量文字', 'zh-TW': 'Context 用量文字', en: 'Context text' },
  'settings.colors.speedText': { 'zh-CN': '输出速度', 'zh-TW': '輸出速度', en: 'Output speed' },
  'settings.colors.tokenTotal': { 'zh-CN': '累计 token 用量', 'zh-TW': '累計 Token 用量', en: 'Total tokens' },
  'settings.colors.tokenAccent': { 'zh-CN': '其他 token 指标', 'zh-TW': '其他 Token 指標', en: 'Token accent' },
  'settings.colors.fxGlow': { 'zh-CN': '动效光晕与呼吸', 'zh-TW': '動效光暈與呼吸', en: 'Glow and breathing effects' },
  'settings.colors.fxPulse': { 'zh-CN': '状态脉冲高亮', 'zh-TW': '狀態脈衝高亮', en: 'Status pulse highlight' },
  'settings.colors.note': { 'zh-CN': '注：高占用与超限告警色独立保留，不被常态颜色覆盖.', 'zh-TW': '註：高佔用與超限警示色獨立保留，不被常態顏色覆蓋.', en: 'Note: High-usage and overflow alert colors remain independent.' },
  'settings.colors.resetAll': { 'zh-CN': '全部恢复跟随主题', 'zh-TW': '全部還原跟隨佈景主題', en: 'Reset all to theme' },
  'drawer.expand': { 'zh-CN': '▼ 展开', 'zh-TW': '▼ 展開', en: '▼ Expand' },
  'drawer.collapse': { 'zh-CN': '▲ 收起', 'zh-TW': '▲ 收起', en: '▲ Collapse' },
  'drawer.expandSettings': { 'zh-CN': '▼ 展开设置', 'zh-TW': '▼ 展開設定', en: '▼ Expand' },
  'drawer.collapseSettings': { 'zh-CN': '▲ 收起设置', 'zh-TW': '▲ 收起設定', en: '▲ Collapse' },

  'dropdown.searchPlaceholder': { 'zh-CN': '搜索...', 'zh-TW': '搜尋...', en: 'Search...' },
  'dropdown.empty': { 'zh-CN': '未找到匹配项', 'zh-TW': '找不到相符項目', en: 'No matching items' },
  'dropdown.modelSearch': { 'zh-CN': '搜索模型或厂商…', 'zh-TW': '搜尋模型或廠商…', en: 'Search model or vendor…' },
  'dropdown.modelEmpty': { 'zh-CN': '未找到匹配的模型', 'zh-TW': '找不到符合的模型', en: 'No matching models' },
  'dropdown.speedSearch': { 'zh-CN': '搜索模型或档位…', 'zh-TW': '搜尋模型或檔位…', en: 'Search model or effort…' },
  'dropdown.speedEmpty': { 'zh-CN': '未找到匹配的模型记录', 'zh-TW': '找不到符合的模型記錄', en: 'No matching speed records' },

  'tokens.title': { 'zh-CN': '本机已记录用量', 'zh-TW': '本機已記錄用量', en: 'Local Recorded Usage' },
  'tokens.sourceLabel': { 'zh-CN': '来源:', 'zh-TW': '來源:', en: 'Source:' },
  'tokens.src.all': { 'zh-CN': '全部', 'zh-TW': '全部', en: 'All' },
  'tokens.src.desktop': { 'zh-CN': '桌面端', 'zh-TW': '桌面端', en: 'Desktop' },
  'tokens.src.cli': { 'zh-CN': 'CLI', 'zh-TW': 'CLI', en: 'CLI' },
  'tokens.view.tokens': { 'zh-CN': 'Token 统计', 'zh-TW': 'Token 統計', en: 'Token Stats' },
  'tokens.view.models': { 'zh-CN': '按模型', 'zh-TW': '依模型', en: 'By Model' },
  'tokens.view.cost': { 'zh-CN': 'API 参考金额', 'zh-TW': 'API 參考金額', en: 'API Est. Cost' },
  'tokens.view.requests': { 'zh-CN': '实时请求', 'zh-TW': '即時請求', en: 'Live Requests' },
  'tokens.titleModels': { 'zh-CN': '按模型 Token 用量', 'zh-TW': '依模型 Token 用量', en: 'Model Usage History' },
  'tokens.titleRequests': { 'zh-CN': '实时请求统计', 'zh-TW': '即時請求統計', en: 'Live Request Stats' },
  'reqLog.liveBadge': { 'zh-CN': '实时同步', 'zh-TW': '即時同步', en: 'Live' },
  'reqLog.summary': { 'zh-CN': '共 {total} 条请求 · 今日 {today} 条', 'zh-TW': '共 {total} 筆請求 · 今日 {today} 筆', en: '{total} requests · {today} today' },
  'reqLog.summaryFiltered': { 'zh-CN': '显示 {shown} / {total} 条', 'zh-TW': '顯示 {shown} / {total} 筆', en: 'Showing {shown} / {total}' },
  'reqLog.sourceDesktop': { 'zh-CN': 'Antigravity 桌面端', 'zh-TW': 'Antigravity 桌面端', en: 'Antigravity Desktop' },
  'reqLog.filterAll': { 'zh-CN': '全部', 'zh-TW': '全部', en: 'All' },
  'reqLog.filterSuccess': { 'zh-CN': '成功', 'zh-TW': '成功', en: 'Success' },
  'reqLog.filterError': { 'zh-CN': '异常', 'zh-TW': '異常', en: 'Errors' },
  'reqLog.sortAria': { 'zh-CN': '请求排序方式', 'zh-TW': '請求排序方式', en: 'Sort requests by' },
  'reqLog.sortTime': { 'zh-CN': '时间', 'zh-TW': '時間', en: 'Time' },
  'reqLog.sortTokens': { 'zh-CN': 'Token', 'zh-TW': 'Token', en: 'Tokens' },
  'reqLog.sortCost': { 'zh-CN': '费用', 'zh-TW': '費用', en: 'Cost' },
  'reqLog.sortDuration': { 'zh-CN': '耗时', 'zh-TW': '耗時', en: 'Duration' },
  'reqLog.sortSpeed': { 'zh-CN': '速度', 'zh-TW': '速度', en: 'Speed' },
  'prefs.saveDefault': { 'zh-CN': '设为默认', 'zh-TW': '設為預設', en: 'Set Default' },
  'prefs.saveDefaultTitle': { 'zh-CN': '保存当前时间范围、趋势模式与排序方式为默认视图', 'zh-TW': '儲存目前時間範圍、趨勢模式與排序方式為預設檢視', en: 'Save current time range, trend mode, and sort order as default view' },
  'prefs.savedFeedback': { 'zh-CN': '✓ 已设为默认', 'zh-TW': '✓ 已設為預設', en: '✓ Saved Default' },
  'reqLog.refresh': { 'zh-CN': '刷新', 'zh-TW': '重新整理', en: 'Refresh' },
  'reqLog.refreshTitle': { 'zh-CN': '立即刷新请求记录', 'zh-TW': '立即重新整理請求紀錄', en: 'Refresh request logs now' },
  'reqLog.col.time': { 'zh-CN': '时间', 'zh-TW': '時間', en: 'Time' },
  'reqLog.col.agent': { 'zh-CN': 'AGENT', 'zh-TW': 'AGENT', en: 'AGENT' },
  'reqLog.col.reqModel': { 'zh-CN': '请求模型', 'zh-TW': '請求模型', en: 'Requested' },
  'reqLog.col.provider': { 'zh-CN': '供应商 · 账号', 'zh-TW': '供應商 · 帳號', en: 'Provider · Account' },
  'reqLog.col.actualModel': { 'zh-CN': '实际模型', 'zh-TW': '實際模型', en: 'Actual Model' },
  'reqLog.col.input': { 'zh-CN': '输入', 'zh-TW': '輸入', en: 'Input' },
  'reqLog.col.output': { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Output' },
  'reqLog.col.cacheHit': { 'zh-CN': '缓存命中率', 'zh-TW': '快取命中率', en: 'Cache Hit' },
  'reqLog.col.cost': { 'zh-CN': '费用', 'zh-TW': '費用', en: 'Cost' },
  'reqLog.col.ttft': { 'zh-CN': '首字耗时', 'zh-TW': '首字耗時', en: 'TTFT' },
  'reqLog.col.duration': { 'zh-CN': '耗时', 'zh-TW': '耗時', en: 'Duration' },
  'reqLog.col.speed': { 'zh-CN': '端到端速度', 'zh-TW': '端對端速度', en: 'E2E Speed' },
  'reqLog.col.status': { 'zh-CN': '状态', 'zh-TW': '狀態', en: 'Status' },
  'reqLog.provider.localSession': { 'zh-CN': '本地会话', 'zh-TW': '本機工作階段', en: 'Local Session' },
  'reqLog.unit.sec': { 'zh-CN': '≈{val} 秒', 'zh-TW': '≈{val} 秒', en: '≈{val}s' },
  'reqLog.unit.minSec': { 'zh-CN': '≈{m}分{s}秒', 'zh-TW': '≈{m}分{s}秒', en: '≈{m}m {s}s' },
  'reqLog.unit.tps': { 'zh-CN': '{val} token/秒', 'zh-TW': '{val} token/秒', en: '{val} tok/s' },
  'reqLog.status.success': { 'zh-CN': '成功', 'zh-TW': '成功', en: 'Success' },
  'reqLog.status.streaming': { 'zh-CN': '生成中', 'zh-TW': '生成中', en: 'Streaming' },
  'reqLog.status.failed': { 'zh-CN': '失败', 'zh-TW': '失敗', en: 'Failed' },
  'reqLog.status.exceeded': { 'zh-CN': '超限', 'zh-TW': '超限', en: 'Exceeded' },
  'reqLog.status.rateLimited': { 'zh-CN': '限流', 'zh-TW': '限流', en: 'Rate Limited' },
  'reqLog.status.quotaExhausted': { 'zh-CN': '额度耗尽', 'zh-TW': '額度耗盡', en: 'Quota Out' },
  'reqLog.status.network': { 'zh-CN': '网络异常', 'zh-TW': '網路異常', en: 'Network' },
  'reqLog.status.authError': { 'zh-CN': '鉴权失败', 'zh-TW': '驗證失敗', en: 'Auth Error' },
  'reqLog.status.canceled': { 'zh-CN': '已取消', 'zh-TW': '已取消', en: 'Canceled' },
  'reqLog.empty': { 'zh-CN': '当前筛选条件下暂无请求记录', 'zh-TW': '目前篩選條件下尚無請求紀錄', en: 'No request records match current filter' },
  'reqLog.loadMore': { 'zh-CN': '加载更多 ({n} 条剩余)', 'zh-TW': '載入更多 (剩餘 {n} 筆)', en: 'Load more ({n} remaining)' },
  'reqLog.tipInputBreakdown': { 'zh-CN': '未缓存输入 {inp} · 缓存读取 {cache} · 总输入 {total}', 'zh-TW': '未快取輸入 {inp} · 快取讀取 {cache} · 總輸入 {total}', en: 'Uncached {inp} · Cache read {cache} · Total in {total}' },
  'reqLog.tipOutputBreakdown': { 'zh-CN': '总输出 {out}（含思考 {think}）', 'zh-TW': '總輸出 {out}（含思考 {think}）', en: 'Output {out} (incl. thinking {think})' },
  'reqLog.tipSubagent': { 'zh-CN': '子代理调用', 'zh-TW': '子代理呼叫', en: 'Subagent call' },
  'reqLog.syncPricing': { 'zh-CN': '同步价格', 'zh-TW': '同步價格', en: 'Sync Prices' },
  'reqLog.syncPricingTitle': { 'zh-CN': '从 models.dev 与 LiteLLM 同步最新模型定价', 'zh-TW': '從 models.dev 與 LiteLLM 同步最新模型定價', en: 'Sync latest model prices from models.dev & LiteLLM' },
  'reqLog.syncPricingTitleUpdated': { 'zh-CN': '已同步 {count} 个模型（来源：{sources} · {time}），点击重新同步', 'zh-TW': '已同步 {count} 個模型（來源：{sources} · {time}），點擊重新同步', en: 'Synced {count} models ({sources} · {time}). Click to refresh' },
  'reqLog.syncingPricing': { 'zh-CN': '同步中…', 'zh-TW': '同步中…', en: 'Syncing…' },
  'reqLog.syncPricingDone': { 'zh-CN': '已同步 {count} 个模型', 'zh-TW': '已同步 {count} 個模型', en: 'Synced {count} models' },
  'reqLog.syncPricingDoneRepriced': { 'zh-CN': '已同步 {count} 个模型 · 补算 {repriced} 条', 'zh-TW': '已同步 {count} 個模型 · 補算 {repriced} 筆', en: 'Synced {count} models · {repriced} repriced' },
  'reqLog.syncPricingFailed': { 'zh-CN': '同步失败：{error}', 'zh-TW': '同步失敗：{error}', en: 'Sync failed: {error}' },
  'reqLog.requestedDiffTip': { 'zh-CN': '请求模型 {req} 与实际路由 {act} 不同，可能已触发后台自动回退或路由切换', 'zh-TW': '請求模型 {req} 與實際路由 {act} 不同，可能已觸發後台自動回退或路由切換', en: 'Requested {req} differs from routed {act}; backend fallback or routing switch may have occurred' },
  'reqLog.requestedRawTip': { 'zh-CN': '原始模型标识 {raw}', 'zh-TW': '原始模型識別 {raw}', en: 'Raw model id {raw}' },
  'reqLog.speedShortNote': { 'zh-CN': '短流式窗口 {sec} 秒，按实测流式输出计算', 'zh-TW': '短串流視窗 {sec} 秒，依實測串流輸出計算', en: 'Short streaming window {sec}s, computed from measured stream output' },
  'reqLog.speedOverallNote': { 'zh-CN': '缺少纯流式耗时字段，按总耗时估算参考速率', 'zh-TW': '缺少純串流耗時欄位，依總耗時估算參考速率', en: 'Streaming duration missing; reference rate estimated from total duration' },
  'reqLog.speedReason.awaiting_first_token': { 'zh-CN': '等待首字响应中，暂未开始计算速率', 'zh-TW': '等待首字回應中，暫未開始計算速率', en: 'Awaiting first token; speed not yet available' },
  'reqLog.speedReason.no_output_tokens': { 'zh-CN': '无有效输出 Token，无法计算生成速率', 'zh-TW': '無有效輸出 Token，無法計算生成速率', en: 'No output tokens; unable to calculate speed' },
  'reqLog.speedReason.non_streaming_final': { 'zh-CN': '非流式终态无流式输出窗口，不伪造生成速率', 'zh-TW': '非串流終態無串流輸出視窗，不偽造生成速率', en: 'Non-streaming final without stream window; speed omitted' },
  'reqLog.speedReason.missing_duration': { 'zh-CN': '缺少总耗时与流式耗时字段，无法计算生成速率', 'zh-TW': '缺少總耗時與串流耗時欄位，無法計算生成速率', en: 'Missing duration telemetry; unable to calculate speed' },
  'reqLog.speedReason.missing_streaming_duration': { 'zh-CN': '缺少纯流式耗时且样本过小，不估算生成速率', 'zh-TW': '缺少純串流耗時且樣本過小，不估算生成速率', en: 'Missing streaming duration on small output; speed omitted' },
  'models.notice.label': { 'zh-CN': '提示', 'zh-TW': '提示', en: 'Notice' },
  'models.cap.defaultLabel': { 'zh-CN': '默认限制', 'zh-TW': '預設限制', en: 'Default limit' },
  'models.cap.fixedLabel': { 'zh-CN': '固定限制', 'zh-TW': '固定限制', en: 'Fixed limit' },
  'composer.turnsSteps': { 'zh-CN': '{turns} 轮 {steps} 步', 'zh-TW': '{turns} 輪 {steps} 步', en: '{turns} turns · {steps} steps' },
  'composer.speedTurns': { 'zh-CN': '{turns} 轮 {steps} 步 · {speed}', 'zh-TW': '{turns} 輪 {steps} 步 · {speed}', en: '{turns} turns {steps} steps · {speed}' },
  'composer.tokenCache': { 'zh-CN': '{tokens} · 缓存 {hit}', 'zh-TW': '{tokens} · 快取 {hit}', en: '{tokens} · Cache {hit}' },
  'composer.tokenCacheTitle': { 'zh-CN': '会话累计 {tokens} · 会话缓存命中率 {hit}（点击直达实时请求）', 'zh-TW': '會話累計 {tokens} · 會話快取命中率 {hit}（點擊直達即時請求）', en: 'Session total {tokens} · Session Cache Hit Rate {hit} (click for live requests)' },
  'turnFooter.scopeReq': { 'zh-CN': '本次请求', 'zh-TW': '本次請求', en: 'Req' },
  'turnFooter.scopeTurn': { 'zh-CN': '本轮汇总', 'zh-TW': '本輪彙總', en: 'Turn' },
  'turnFooter.syncing': { 'zh-CN': '统计同步中', 'zh-TW': '統計同步中', en: 'Syncing stats' },
  'turnFooter.multiModel': { 'zh-CN': '多模型', 'zh-TW': '多模型', en: 'Multi-model' },
  'turnFooter.lastReqSpeed': { 'zh-CN': '末次请求速度', 'zh-TW': '末次請求速度', en: 'Last req speed' },
  'turnFooter.cache': { 'zh-CN': '缓存', 'zh-TW': '快取', en: 'Cache' },
  'turnFooter.in': { 'zh-CN': '入', 'zh-TW': '入', en: 'In' },
  'turnFooter.out': { 'zh-CN': '出', 'zh-TW': '出', en: 'Out' },
  'turnFooter.tipMulti': { 'zh-CN': '点击在本次请求与本轮汇总之间切换 · 双击查看详细看板', 'zh-TW': '點擊在本次請求與本輪彙總之間切換 · 雙擊查看詳細看板', en: 'Click to toggle between request and turn · Double-click to view dashboard' },
  'turnFooter.tipSingle': { 'zh-CN': '点击查看详细看板', 'zh-TW': '點擊查看詳細看板', en: 'Click to view dashboard' },
  'turnFooter.openSidebar': { 'zh-CN': '打开上下文侧栏', 'zh-TW': '開啟上下文側欄', en: 'Open context sidebar' },
  'composer.daily.aria': { 'zh-CN': '今日用量与昨日同一时刻对比', 'zh-TW': '今日用量與昨日同一時刻對比', en: 'Today vs yesterday at this time' },
  'composer.daily.today': { 'zh-CN': '今日', 'zh-TW': '今日', en: 'Today' },
  'composer.daily.head': { 'zh-CN': '今日 {time} 对比昨日 {time}', 'zh-TW': '今日 {time} 對比昨日 {time}', en: 'Today {time} vs yesterday {time}' },
  'composer.daily.colToday': { 'zh-CN': '今日', 'zh-TW': '今日', en: 'Today' },
  'composer.daily.colYSame': { 'zh-CN': '昨日同刻', 'zh-TW': '昨日同刻', en: 'Yday same time' },
  'composer.daily.colDiff': { 'zh-CN': '差值', 'zh-TW': '差值', en: 'Change' },
  'composer.daily.legendToday': { 'zh-CN': '今日此刻', 'zh-TW': '今日此刻', en: 'Today' },
  'composer.daily.legendYesterday': { 'zh-CN': '昨日同刻', 'zh-TW': '昨日同刻', en: 'Yesterday' },
  'composer.daily.barTodayShort': { 'zh-CN': '今', 'zh-TW': '今', en: 'Now' },
  'composer.daily.barYesterdayShort': { 'zh-CN': '昨', 'zh-TW': '昨', en: 'Prev' },
  'composer.daily.rowTokens': { 'zh-CN': 'Token', 'zh-TW': 'Token', en: 'Tokens' },
  'composer.daily.row5h': { 'zh-CN': '5H 已耗', 'zh-TW': '5H 已耗', en: '5H used' },
  'composer.daily.row7d': { 'zh-CN': '7D 已耗', 'zh-TW': '7D 已耗', en: '7D used' },
  'composer.daily.tokenSplit': { 'zh-CN': '今日 输入 {input} · 输出 {output} · 缓存 {cache}', 'zh-TW': '今日 輸入 {input} · 輸出 {output} · 快取 {cache}', en: 'Today input {input} · output {output} · cache {cache}' },
  'composer.daily.efficiency': { 'zh-CN': '每 1% Token · 5H 今日 {t5} 昨日 {y5} · 7D 今日 {t7} 昨日 {y7}', 'zh-TW': '每 1% Token · 5H 今日 {t5} 昨日 {y5} · 7D 今日 {t7} 昨日 {y7}', en: 'Tokens per 1% · 5H today {t5} yday {y5} · 7D today {t7} yday {y7}' },
  'composer.daily.yesterdayFull': { 'zh-CN': '昨日全天 Token {tokens} · 5H {q5} · 7D {q7}', 'zh-TW': '昨日全天 Token {tokens} · 5H {q5} · 7D {q7}', en: 'Yesterday full day tokens {tokens} · 5H {q5} · 7D {q7}' },
  'composer.daily.note': { 'zh-CN': '额度按同账号同池相邻快照的下降累计，恢复与重置不计；≈ 为插值或跨零点估算；— 为未知或不可比较', 'zh-TW': '額度按同帳號同池相鄰快照的下降累計，恢復與重置不計；≈ 為插值或跨零點估算；— 為未知或不可比較', en: 'Quota = summed drops between snapshots of the same account and pool; recovery and resets are not counted; ≈ estimated; — unknown or not comparable' },
  'composer.daily.trackedSince': { 'zh-CN': '今日额度自 {time} 起记账，此前的额度消耗未观察到', 'zh-TW': '今日額度自 {time} 起記帳，此前的額度消耗未觀察到', en: 'Quota tracked since {time} today; earlier usage was not observed' },
  'composer.daily.noAccount': { 'zh-CN': '尚未识别当前账号，暂无今日用量', 'zh-TW': '尚未識別目前帳號，暫無今日用量', en: 'Current account not identified yet' },
  'turnFooter.closeSidebar': { 'zh-CN': '收起上下文侧栏', 'zh-TW': '收起上下文側欄', en: 'Close context sidebar' },
  'turnFooter.compacted': { 'zh-CN': '压缩已完成', 'zh-TW': '壓縮已完成', en: 'Compaction completed' },
  'turnFooter.compactTip': { 'zh-CN': '点击展开或收起本次压缩前后占用详情', 'zh-TW': '點擊展開或收起本次壓縮前後佔用詳情', en: 'Click to toggle compaction before and after usage details' },
  'turnFooter.compactReleased': { 'zh-CN': '已释放 {tok} · {pct}%', 'zh-TW': '已釋放 {tok} · {pct}%', en: 'Released {tok} · {pct}%' },
  'turnFooter.compactCheckpoint': { 'zh-CN': '检查点 {cp}', 'zh-TW': '檢查點 {cp}', en: 'Checkpoint {cp}' },
  'turnFooter.compactStatsPending': { 'zh-CN': '前后占用待同步', 'zh-TW': '前後佔用待同步', en: 'Before and after usage pending sync' },
  'turnBranch.moreLabel': { 'zh-CN': '更多操作', 'zh-TW': '更多操作', en: 'More actions' },
  'turnBranch.actionLabel': { 'zh-CN': '分支到新聊天', 'zh-TW': '分支到新聊天', en: 'Branch to new chat' },
  'turnBranch.creating': { 'zh-CN': '正在创建分支聊天…', 'zh-TW': '正在建立分支聊天…', en: 'Creating branched chat…' },
  'turnBranch.busy': { 'zh-CN': '分支创建进行中，请稍候', 'zh-TW': '分支建立進行中，請稍候', en: 'Branch creation already in progress' },
  'turnBranch.navFailed': { 'zh-CN': '分支聊天已创建，但自动打开失败', 'zh-TW': '分支聊天已建立，但自動開啟失敗', en: 'Branched chat created, but opening it failed' },
  'turnBranch.openCreated': { 'zh-CN': '打开已创建的聊天', 'zh-TW': '開啟已建立的聊天', en: 'Open created chat' },
  'turnBranch.createdWithWarning': { 'zh-CN': '分支已创建，宿主提示：{warning}', 'zh-TW': '分支已建立，宿主提示：{warning}', en: 'Branch created with warning: {warning}' },
  'turnBranch.errIncomplete': { 'zh-CN': '当前回复尚未完成，暂不可分支', 'zh-TW': '目前回覆尚未完成，暫不可分支', en: 'Reply is still in progress and cannot be branched yet' },
  'turnBranch.errBoundary': { 'zh-CN': '无法确定该回复的轮次边界，已取消分支', 'zh-TW': '無法確定該回覆的輪次邊界，已取消分支', en: 'Unable to determine turn boundary; branch cancelled' },
  'turnBranch.errSubagents': { 'zh-CN': '当前宿主不支持对已调用子代理的会话直接分支', 'zh-TW': '目前宿主不支援對已呼叫子代理的會話直接分支', en: 'Host does not support branching conversations that invoked subagents' },
  'turnBranch.errUnsupported': { 'zh-CN': '当前宿主不支持分支功能：{reason}', 'zh-TW': '目前宿主不支援分支功能：{reason}', en: 'Host does not support branching: {reason}' },
  'turnBranch.errFailed': { 'zh-CN': '创建分支失败：{reason}', 'zh-TW': '建立分支失敗：{reason}', en: 'Failed to create branch: {reason}' },
  'composer.card.tokenUsage': { 'zh-CN': 'Token 用量', 'zh-TW': 'Token 用量', en: 'Token Usage' },
  'composer.card.cacheHit': { 'zh-CN': '缓存命中', 'zh-TW': '快取命中', en: 'Cache Hit' },
  'composer.card.uncachedInput': { 'zh-CN': '未缓存输入', 'zh-TW': '未快取輸入', en: 'Uncached Input' },
  'composer.card.cacheRead': { 'zh-CN': '缓存读取', 'zh-TW': '快取讀取', en: 'Cache Read' },
  'composer.card.output': { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Output' },
  'composer.card.pinHint': { 'zh-CN': '单击固定', 'zh-TW': '點擊釘選', en: 'Click to pin' },
  'composer.card.pinned': { 'zh-CN': '已固定', 'zh-TW': '已釘選', en: 'Pinned' },
  'composer.card.ctxSegments': { 'zh-CN': '上下文分段', 'zh-TW': '上下文分段', en: 'Context Breakdown' },
  'composer.card.segFresh': { 'zh-CN': '新增 {val}', 'zh-TW': '新增 {val}', en: 'Fresh {val}' },
  'composer.card.segWrite': { 'zh-CN': '写缓存 {val}', 'zh-TW': '寫快取 {val}', en: 'Cache Write {val}' },
  'composer.card.segRead': { 'zh-CN': '读缓存 {val}', 'zh-TW': '讀快取 {val}', en: 'Cache Read {val}' },
  'composer.card.segRemain': { 'zh-CN': '剩余 {val}', 'zh-TW': '剩餘 {val}', en: 'Rem {val}' },
  'composer.card.clickHint': { 'zh-CN': '点击查看实时请求', 'zh-TW': '點擊查看即時請求', en: 'Click to view requests' },
  'composer.card.speedHint': { 'zh-CN': '点击查看速度对比', 'zh-TW': '點擊查看速度對比', en: 'Click to view speed comparison' },
  'composer.card.tokensHint': { 'zh-CN': '点击查看实时请求', 'zh-TW': '點擊查看即時請求', en: 'Click to view real-time requests' },
  'composer.card.contextHint': { 'zh-CN': '点击查看当前会话', 'zh-TW': '點擊查看目前工作階段', en: 'Click to view current session' },
  'composer.card.radialHint': { 'zh-CN': '点击展开快捷菜单', 'zh-TW': '點擊展開快捷選單', en: 'Click to open quick menu' },
  'composer.card.quotaHint': { 'zh-CN': '点击查看模型额度', 'zh-TW': '點擊查看模型額度', en: 'Click to view model quota' },
  'composer.card.emptySessionHint': { 'zh-CN': '暂无会话数据 · 点击查看实时请求', 'zh-TW': '暫無工作階段資料 · 點擊查看即時請求', en: 'No session data yet · Click to view requests' },
  'composer.card.speedOutput': { 'zh-CN': '输出速度', 'zh-TW': '輸出速度', en: 'Output speed' },
  'composer.card.speedTtft': { 'zh-CN': '首字延迟', 'zh-TW': '首字延遲', en: 'Time to first token' },
  'composer.card.speedDuration': { 'zh-CN': '本轮耗时', 'zh-TW': '本輪耗時', en: 'Turn duration' },
  'composer.card.quotaPoolGemini': { 'zh-CN': 'Gemini 模型池', 'zh-TW': 'Gemini 模型池', en: 'Gemini pool' },
  'composer.card.quotaPoolThirdParty': { 'zh-CN': 'Claude/GPT', 'zh-TW': 'Claude/GPT', en: 'Claude/GPT' },
  'composer.card.quotaUnknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'composer.card.quotaResetUnknown': { 'zh-CN': '重置时间未知', 'zh-TW': '重置時間未知', en: 'Reset unknown' },
  'composer.card.quotaResetIn': { 'zh-CN': '{t} 后重置', 'zh-TW': '{t} 後重置', en: 'resets in {t}' },
  'composer.card.quotaNoData': { 'zh-CN': '暂无额度数据', 'zh-TW': '暫無額度資料', en: 'No quota data' },
  'composer.card.quotaNormal': { 'zh-CN': '状态正常', 'zh-TW': '狀態正常', en: 'Status normal' },
  'composer.card.openTokensPanel': { 'zh-CN': '查看完整 Token 看板 ›', 'zh-TW': '檢視完整 Token 看板 ›', en: 'Open Full Token View ›' },
  'composer.card.ctxSegmentsTitle': { 'zh-CN': '上下文构成占比：新增输入 / 写缓存 / 读缓存', 'zh-TW': '上下文構成佔比：新增輸入 / 寫快取 / 讀快取', en: 'Context share: Fresh / Cache Write / Cache Read' },
  'composer.threshold.normal': { 'zh-CN': '正常', 'zh-TW': '正常', en: 'Normal' },
  'composer.threshold.warning': { 'zh-CN': '预警', 'zh-TW': '預警', en: 'Warning' },
  'composer.threshold.critical': { 'zh-CN': '危急', 'zh-TW': '危急', en: 'Critical' },
  'composer.runtime.title': { 'zh-CN': '当前会话运行状态', 'zh-TW': '目前工作階段執行狀態', en: 'Current session runtime status' },
  'composer.runtime.idle': { 'zh-CN': '就绪', 'zh-TW': '就緒', en: 'Ready' },
  'composer.runtime.running': { 'zh-CN': '生成中', 'zh-TW': '生成中', en: 'Running' },
  'composer.runtime.slow': { 'zh-CN': '等待较慢', 'zh-TW': '等待較慢', en: 'Slow' },
  'theme.tri.group': { 'zh-CN': '主题', 'zh-TW': '主題', en: 'Theme' },
  'theme.tri.light': { 'zh-CN': '浅色', 'zh-TW': '淺色', en: 'Light' },
  'theme.tri.system': { 'zh-CN': '跟随系统', 'zh-TW': '跟隨系統', en: 'Follow system' },
  'theme.tri.dark': { 'zh-CN': '深色', 'zh-TW': '深色', en: 'Dark' },
  'composer.runtime.meaning.idle': { 'zh-CN': '当前模型可用，可以发送', 'zh-TW': '目前模型可用，可以傳送', en: 'Model available, ready to send' },
  'composer.runtime.meaning.running': { 'zh-CN': '模型正在生成回复', 'zh-TW': '模型正在生成回覆', en: 'The model is generating a reply' },
  'composer.runtime.meaning.slow': { 'zh-CN': '首字或输出等待超过阈值', 'zh-TW': '首字或輸出等待超過門檻', en: 'First token or output is slower than the threshold' },
  'composer.runtime.meaning.error': { 'zh-CN': '最近一次请求失败或连接中断', 'zh-TW': '最近一次請求失敗或連線中斷', en: 'The last request failed or the connection dropped' },
  'composer.runtime.meaning.unknown': { 'zh-CN': '暂未取到会话状态', 'zh-TW': '暫未取得工作階段狀態', en: 'Session status not available yet' },
  'composer.runtime.error': { 'zh-CN': '状态异常', 'zh-TW': '狀態異常', en: 'Error' },
  'composer.runtime.reason.ready': { 'zh-CN': '就绪', 'zh-TW': '就緒', en: 'Ready' },
  'composer.runtime.reason.generating': { 'zh-CN': '生成中', 'zh-TW': '生成中', en: 'Generating' },
  'composer.runtime.reason.queued': { 'zh-CN': '排队中', 'zh-TW': '排隊中', en: 'Queued' },
  'composer.runtime.reason.compacting': { 'zh-CN': '压缩上下文中', 'zh-TW': '壓縮上下文中', en: 'Compacting' },
  'composer.runtime.reason.slow_wait': { 'zh-CN': '等待较慢', 'zh-TW': '等待較慢', en: 'Waiting slowly' },
  'composer.runtime.reason.compact_kv_recompute': { 'zh-CN': '跨模型压缩重算缓存', 'zh-TW': '跨模型壓縮重算快取', en: 'Cross-model compact KV recompute' },
  'composer.runtime.reason.retrying': { 'zh-CN': '自动重试中', 'zh-TW': '自動重試中', en: 'Retrying' },
  'composer.runtime.reason.reconnecting': { 'zh-CN': '连接抖动', 'zh-TW': '連線抖動', en: 'Reconnecting' },
  'composer.runtime.reason.disconnected': { 'zh-CN': '连接断开', 'zh-TW': '連線中斷', en: 'Disconnected' },
  'composer.runtime.reason.offline': { 'zh-CN': '网络离线', 'zh-TW': '網路離線', en: 'Offline' },
  'composer.runtime.reason.request_error': { 'zh-CN': '请求异常', 'zh-TW': '請求異常', en: 'Request error' },
  'composer.card.contextTooltip': { 'zh-CN': '已用 {used} / 上限 {limit} · 剩余 {remaining}', 'zh-TW': '已用 {used} / 上限 {limit} · 剩餘 {remaining}', en: 'Used {used} / Limit {limit} · Remaining {remaining}' },
  'composer.speedAria': { 'zh-CN': '速度与轮次详情', 'zh-TW': '速度與輪次詳情', en: 'Speed & turn details' },
  'composer.speedTip': { 'zh-CN': '点击查看速度详情', 'zh-TW': '點擊查看速度詳情', en: 'Click to view speed details' },
  'composer.tokensAria': { 'zh-CN': 'Token 用量与缓存统计', 'zh-TW': 'Token 用量與快取統計', en: 'Token usage & cache stats' },
  'composer.contextAria': { 'zh-CN': '上下文详情', 'zh-TW': '上下文詳情', en: 'Context details' },
  'composer.contextTip': { 'zh-CN': '点击查看上下文详情', 'zh-TW': '點擊查看上下文詳情', en: 'Click to view context details' },
  'composer.cardAria': { 'zh-CN': 'Token 用量与缓存明细', 'zh-TW': 'Token 用量與快取明細', en: 'Token usage & cache breakdown' },
  'composer.speedQueued': { 'zh-CN': '排队中…', 'zh-TW': '排隊中…', en: 'Queued…' },
  'composer.speedWaiting': { 'zh-CN': '等待首字…', 'zh-TW': '等待首字…', en: 'Waiting for TTFT…' },
  'modelsUsage.title': { 'zh-CN': '按模型 Token 用量', 'zh-TW': '依模型 Token 用量', en: 'Usage history' },
  'modelsUsage.subtitle': { 'zh-CN': '查看桌面端与 CLI 各模型每日 Token 消耗及占比分布.', 'zh-TW': '檢視桌面端與 CLI 各模型每日 Token 消耗及佔比分布.', en: 'Daily token consumption and share by model across Desktop and CLI.' },
  'modelsUsage.groupModel': { 'zh-CN': '按模型', 'zh-TW': '依模型', en: 'By model' },
  'modelsUsage.groupVariant': { 'zh-CN': '按档位', 'zh-TW': '依檔位', en: 'By variant' },
  'modelsUsage.metricTotal': { 'zh-CN': '含缓存', 'zh-TW': '含快取', en: 'All tokens' },
  'modelsUsage.metricNoCache': { 'zh-CN': '不含缓存', 'zh-TW': '不含快取', en: 'Excl. cache' },
  'modelsUsage.hideUnattr': { 'zh-CN': '隐藏未标明', 'zh-TW': '隱藏未標明', en: 'Hide unattributed' },
  'modelsUsage.showUnattr': { 'zh-CN': '仅已标明 ✓', 'zh-TW': '僅已標明 ✓', en: 'Attributed only ✓' },
  'modelsUsage.unattributed': { 'zh-CN': '未标明模型', 'zh-TW': '未標明模型', en: 'Unattributed' },
  'modelsUsage.unknownRawId': { 'zh-CN': '未知模型 ({id})', 'zh-TW': '未知模型 ({id})', en: 'Unknown model ({id})' },
  'modelsUsage.unattributedNote': { 'zh-CN': '「未标明模型」表示本地记录里没有模型编号或无法按单次明细对上（含旧汇总记录）. 有原始编号的未知模型会单独列出，但仅反映本地记录到的编号，不能证明服务端实际调用了哪个模型.', 'zh-TW': '「未標明模型」表示本機記錄中沒有模型編號或無法依單次明細對上（含舊彙總記錄）. 有原始編號的未知模型會單獨列出，但僅反映本機記錄到的編號，不能證明伺服器端實際呼叫了哪個模型.', en: '"Unattributed" covers usage without a model ID in local records or reconciliation remainders (including older summaries). Unknown models with a raw ID are listed separately, which only reflects locally recorded IDs and does not prove which model the server actually ran.' },
  'modelsUsage.prevTitle': { 'zh-CN': '查看更早时间段', 'zh-TW': '檢視更早時段', en: 'Previous period' },
  'modelsUsage.nextTitle': { 'zh-CN': '查看更新时间段', 'zh-TW': '檢視更新時段', en: 'Next period' },
  'modelsUsage.empty': { 'zh-CN': '当前时间窗暂无 Token 用量记录', 'zh-TW': '目前時間窗尚無 Token 用量紀錄', en: 'No token usage recorded in this period' },
  'modelsUsage.stepsSuffix': { 'zh-CN': '{n} 次', 'zh-TW': '{n} 次', en: '{n} reqs' },
  'modelsUsage.scaleMixed': { 'zh-CN': '量级刻度', 'zh-TW': '量級刻度', en: 'Log-Pow Scale' },
  'modelsUsage.scaleLinear': { 'zh-CN': '线性比例', 'zh-TW': '線性比例', en: 'Linear Scale' },
  'modelsUsage.otherSeries': { 'zh-CN': '其他模型/档位', 'zh-TW': '其他模型/檔位', en: 'Other' },
  'cost.card.shareFmt': { 'zh-CN': '占总费用 {pct}%', 'zh-TW': '佔總費用 {pct}%', en: '{pct}% of cost' },
  'tokens.card.total': { 'zh-CN': '累计处理 Token', 'zh-TW': '累計處理 Token', en: 'Total Tokens' },
  'tokens.card.includeCache': { 'zh-CN': '含缓存读取', 'zh-TW': '含快取讀取', en: 'Incl. cache reads' },
  'tokens.card.today': { 'zh-CN': '今日使用', 'zh-TW': '今日使用', en: 'Today' },
  'tokens.card.month': { 'zh-CN': '本月使用', 'zh-TW': '本月使用', en: 'This Month' },
  'tokens.card.year': { 'zh-CN': '年度使用', 'zh-TW': '年度使用', en: 'This Year' },
  'tokens.cache.uncachedInput': { 'zh-CN': '新输入未缓存', 'zh-TW': '新輸入未快取', en: 'Uncached In' },
  'tokens.cache.cacheRead': { 'zh-CN': '缓存读取', 'zh-TW': '快取讀取', en: 'Cache Read' },
  'tokens.cache.totalInput': { 'zh-CN': '总输入含缓存', 'zh-TW': '總輸入含快取', en: 'Total Input' },
  'tokens.cache.output': { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Output' },
  'tokens.cache.ratio': { 'zh-CN': '缓存读取占比', 'zh-TW': '快取讀取佔比', en: 'Cache Read Ratio' },
  'tokens.cache.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'tokens.cache.na': { 'zh-CN': '不适用', 'zh-TW': '不適用', en: 'N/A' },
  'tokens.cache.partialNote': { 'zh-CN': '按可拆分输入/缓存读取的 Token 总量加权计算；{n} 条历史缺失细分未计入分母.', 'zh-TW': '依可拆分輸入/快取讀取的 Token 總量加權計算；{n} 筆歷史缺少細分未計入分母.', en: 'Token-weighted over records with split input/cache fields; {n} legacy record(s) without split excluded.' },
  'tokens.cache.weightedNote': { 'zh-CN': '按当前来源总缓存读取 / 总输入（未命中缓存输入 + 缓存读取）加权计算.', 'zh-TW': '依目前來源總快取讀取 / 總輸入（未命中快取輸入 + 快取讀取）加權計算.', en: 'Token-weighted: cache read / total input (uncached input + cache read) for active source.' },
  'tokens.cache.missingNote': { 'zh-CN': '当前来源记录缺少输入/缓存细分字段，不作零缓存推断.', 'zh-TW': '目前來源紀錄缺少輸入/快取細分欄位，不作零快取推論.', en: 'Input/cache split fields unavailable for active source; not assumed 0%.' },
  'tokens.cache.zeroInputNote': { 'zh-CN': '当前来源总输入为 0，缓存读取占比不适用.', 'zh-TW': '目前來源總輸入為 0，快取讀取佔比不適用.', en: 'Total input is 0 for active source; cache ratio is N/A.' },

  'session.speedSummary.titleNoBolt': { 'zh-CN': '生成体验与速度统计', 'zh-TW': '生成體驗與速度統計', en: 'Generation Speed & Experience' },
  'session.speed.avgStreamRate': { 'zh-CN': '会话纯流式均速', 'zh-TW': '工作階段純串流均速', en: 'Session Stream Avg' },
  'session.speed.avgE2eRate': { 'zh-CN': '会话端到端均速', 'zh-TW': '工作階段端到端均速', en: 'Session E2E Avg' },
  'session.speed.avgTip': { 'zh-CN': '当前会话平均生成速度：{avgTps} tok/s{overallPart}（共 {count} 步，累计 {totalTok} tokens / {totalDur}s）', 'zh-TW': '目前工作階段平均生成速度：{avgTps} tok/s{overallPart}（共 {count} 步，累計 {totalTok} tokens / {totalDur}s）', en: 'Session average speed: {avgTps} tok/s{overallPart} ({count} steps, {totalTok} tokens / {totalDur}s)' },
  'session.speed.avgTipStream': { 'zh-CN': '会话纯流式均速：{avgTps} tok/s{secondaryPart}（共 {count} 步，流式 {streamTok} tokens / {streamDur}s；含首字总耗时 {totalDur}s）', 'zh-TW': '工作階段純串流均速：{avgTps} tok/s{secondaryPart}（共 {count} 步，串流 {streamTok} tokens / {streamDur}s；含首字總耗時 {totalDur}s）', en: 'Session stream avg: {avgTps} tok/s{secondaryPart} ({count} steps, {streamTok} tokens / {streamDur}s stream; {totalDur}s total)' },
  'session.speed.avgTipE2e': { 'zh-CN': '会话端到端均速：{avgTps} tok/s{secondaryPart}（共 {count} 步，累计 {totalTok} tokens / {totalDur}s）', 'zh-TW': '工作階段端到端均速：{avgTps} tok/s{secondaryPart}（共 {count} 步，累計 {totalTok} tokens / {totalDur}s）', en: 'Session E2E avg: {avgTps} tok/s{secondaryPart} ({count} steps, {totalTok} tokens / {totalDur}s)' },
  'session.speed.avgOverallPart': { 'zh-CN': '，端到端含首字 {overallTps} tok/s', 'zh-TW': '，端到端含首字 {overallTps} tok/s', en: ', E2E {overallTps} tok/s' },
  'session.speed.avgStreamPart': { 'zh-CN': '，纯流式 {streamTps} tok/s', 'zh-TW': '，純串流 {streamTps} tok/s', en: ', stream {streamTps} tok/s' },
  'session.speed.streamRate': { 'zh-CN': '本步纯流式', 'zh-TW': '本步純串流', en: 'Step Stream' },
  'session.speed.stepStreamRate': { 'zh-CN': '本步纯流式', 'zh-TW': '本步純串流', en: 'Step Stream' },
  'session.speed.stepE2eRate': { 'zh-CN': '本步端到端', 'zh-TW': '本步端到端', en: 'Step E2E' },
  'session.speed.breakdown.sessionAvg': { 'zh-CN': '当前会话平均速度', 'zh-TW': '目前工作階段平均速度', en: 'Session Average Speed' },
  'session.speed.shortSampleBadge': { 'zh-CN': '短样本', 'zh-TW': '短樣本', en: 'Short sample' },
  'session.speed.shortWindowEst': { 'zh-CN': '短窗口估算 (参考)', 'zh-TW': '短視窗估算 (參考)', en: 'Short-Window Est. (Ref)' },
  'session.speed.shortWindowNote': { 'zh-CN': '流式窗口过短（可能包含思考 Token 集中吐出），未作主速度高亮展示.', 'zh-TW': '流式視窗過短（可能含思考 Token 集中吐出），未作主速度高亮展示.', en: 'Short streaming window (may include buffered thinking tokens); omitted from headline speed.' },
  'session.speed.details': { 'zh-CN': '拆解', 'zh-TW': '拆解', en: 'Details' },
  'session.speed.hideDetails': { 'zh-CN': '收起', 'zh-TW': '收起', en: 'Hide' },
  'session.speed.breakdown.eScore': { 'zh-CN': '综合效率评分', 'zh-TW': '綜合效率評分', en: 'Efficiency E' },
  'session.speed.breakdown.ttft': { 'zh-CN': '首字延迟档位', 'zh-TW': '首字延遲檔位', en: 'TTFT Tier' },
  'session.speed.breakdown.stream': { 'zh-CN': '纯流式速度档位', 'zh-TW': '純流式速度檔位', en: 'Stream Speed Tier' },
  'session.speed.breakdown.overall': { 'zh-CN': '整体平均速率 (对照)', 'zh-TW': '整體平均速率 (對照)', en: 'Overall Avg (Ref)' },
  'session.speed.breakdown.duration': { 'zh-CN': '总生成耗时档位', 'zh-TW': '總生成耗時檔位', en: 'Total Duration Tier' },
  'session.speed.breakdown.stability': { 'zh-CN': '流式稳定性评估', 'zh-TW': '流式穩定性評估', en: 'Stream Stability' },
  'session.speed.breakdown.basis': { 'zh-CN': '体量调节依据', 'zh-TW': '體量調節依據', en: 'Scale Basis' },
  'session.speed.stabilityOk': { 'zh-CN': '输出平稳 ({n} 块 · CV {cv})', 'zh-TW': '輸出平穩 ({n} 塊 · CV {cv})', en: 'Steady ({n} chunks · CV {cv})' },
  'session.speed.stabilityHighVar': { 'zh-CN': '波动较大 ({n} 块 · CV {cv})', 'zh-TW': '波動較大 ({n} 塊 · CV {cv})', en: 'High variance ({n} chunks · CV {cv})' },
  'session.speed.stabilityUnverified': { 'zh-CN': '暂无法评估 (未采集到足够真实流式分块间隔)', 'zh-TW': '暫無法評估 (未採集到足夠真實流式分塊間隔)', en: 'Unable to evaluate (insufficient real chunk intervals)' },
  'session.speed.scoreSkippedSparse': { 'zh-CN': '样本不足 · 跳过综合评分', 'zh-TW': '樣本不足 · 略過綜合評分', en: 'Insufficient sample · Skipped' },
  'session.speed.scoreSkippedMissing': { 'zh-CN': '指标缺失 · 不补造评分', 'zh-TW': '指標缺失 · 不補造評分', en: 'Missing metrics · Skipped' },
  'session.speed.mockTag': { 'zh-CN': '模拟验证', 'zh-TW': '模擬驗證', en: 'Mock Verification' },
  'session.latestCall.unknownMappedModel': { 'zh-CN': '未知模型 (无映射 · 原始 {id})', 'zh-TW': '未知模型 (無對映 · 原始 {id})', en: 'Unknown Model (Unmapped · {id})' },
  'session.latestCall.rawIdNote': { 'zh-CN': '原始 ID: {id}', 'zh-TW': '原始 ID: {id}', en: 'Raw ID: {id}' },

  'session.latestCall.title': { 'zh-CN': '最新调用', 'zh-TW': '最新呼叫', en: 'Latest Call' },
  'session.latestCall.newAvailable': { 'zh-CN': '有新调用完成 · 点击查看最新', 'zh-TW': '有新呼叫完成 · 點擊檢視最新', en: 'New call available · Click to view latest' },
  'session.latestCall.statusSuccess': { 'zh-CN': '成功', 'zh-TW': '成功', en: 'Done' },
  'session.latestCall.statusStreaming': { 'zh-CN': '生成中', 'zh-TW': '產生中', en: 'Streaming' },
  'session.latestCall.statusCanceled': { 'zh-CN': '已取消', 'zh-TW': '已取消', en: 'Canceled' },
  'session.latestCall.statusFailed': { 'zh-CN': '失败', 'zh-TW': '失敗', en: 'Failed' },
  'session.latestCall.statusUnknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'session.latestCall.agentMain': { 'zh-CN': '主代理', 'zh-TW': '主代理', en: 'Main' },
  'session.latestCall.agentSub': { 'zh-CN': '子代理', 'zh-TW': '子代理', en: 'Subagent' },
  'session.latestCall.agentUnknown': { 'zh-CN': '未知归属 (缺可靠身份字段)', 'zh-TW': '未知歸屬 (缺可靠身分欄位)', en: 'Unattributed (missing agent field)' },
  'session.latestCall.missingParentStep': { 'zh-CN': '缺可靠父步骤字段', 'zh-TW': '缺可靠父步驟欄位', en: 'missing parent step field' },
  'session.latestCall.inlineTokens': { 'zh-CN': '入 {inp} · 出 {out}', 'zh-TW': '入 {inp} · 出 {out}', en: 'In {inp} · Out {out}' },
  'session.latestCall.inlineCache': { 'zh-CN': '缓存 {val}', 'zh-TW': '快取 {val}', en: 'Cache {val}' },
  'session.latestCall.fieldTime': { 'zh-CN': '调用时间', 'zh-TW': '呼叫時間', en: 'Call Time' },
  'session.latestCall.fieldModelId': { 'zh-CN': '稳定模型标识', 'zh-TW': '穩定模型識別碼', en: 'Model ID' },
  'session.latestCall.fieldModelLabel': { 'zh-CN': '展示名与档位', 'zh-TW': '顯示名稱與檔位', en: 'Display & Effort' },
  'session.latestCall.fieldInput': { 'zh-CN': '未缓存新输入', 'zh-TW': '未快取新輸入', en: 'Input Uncached' },
  'session.latestCall.fieldCacheRead': { 'zh-CN': '缓存读取', 'zh-TW': '快取讀取', en: 'Cache Read' },
  'session.latestCall.fieldTotalInput': { 'zh-CN': '总输入含缓存', 'zh-TW': '總輸入含快取', en: 'Total Input' },
  'session.latestCall.fieldOutput': { 'zh-CN': '输出含思考', 'zh-TW': '輸出含思考', en: 'Output incl. Thinking' },
  'session.latestCall.fieldCacheRatio': { 'zh-CN': '缓存读取占比', 'zh-TW': '快取讀取佔比', en: 'Cache Read Ratio' },
  'session.latestCall.fieldTtft': { 'zh-CN': '首字延迟', 'zh-TW': '首字延遲', en: 'TTFT' },
  'session.latestCall.fieldDuration': { 'zh-CN': '总耗时', 'zh-TW': '總耗時', en: 'Duration' },
  'session.latestCall.fieldSpeed': { 'zh-CN': '输出速度', 'zh-TW': '輸出速度', en: 'Speed' },
  'session.latestCall.fieldAgent': { 'zh-CN': '代理归属', 'zh-TW': '代理歸屬', en: 'Agent Attribution' },
  'session.latestCall.fieldStatus': { 'zh-CN': '调用状态', 'zh-TW': '呼叫狀態', en: 'Status' },
  'session.latestCall.unknownVal': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'session.latestCall.naVal': { 'zh-CN': '不适用', 'zh-TW': '不適用', en: 'N/A' },
  'session.timeline.viewHistory': { 'zh-CN': '查看历史', 'zh-TW': '檢視歷史', en: 'History' },
  'session.timeline.hideHistory': { 'zh-CN': '收起历史', 'zh-TW': '收合歷史', en: 'Hide History' },
  'session.timeline.loading': { 'zh-CN': '正在读取当前会话请求时间线…', 'zh-TW': '正在讀取目前工作階段請求時間線…', en: 'Loading session timeline…' },
  'session.timeline.empty': { 'zh-CN': '当前会话暂无可展示的历史请求记录.', 'zh-TW': '目前工作階段尚無可顯示的歷史請求紀錄.', en: 'No recorded calls found in this session yet.' },
  'session.timeline.loadMore': { 'zh-CN': '加载更早轮次 ({n})', 'zh-TW': '載入更早輪次 ({n})', en: 'Load earlier turns ({n})' },
  'session.timeline.summary': { 'zh-CN': '{turns} 轮 · {calls} 次调用（主 {main} / 子 {sub}） · 会话缓存占比 {cache}', 'zh-TW': '{turns} 輪 · {calls} 次呼叫（主 {main} / 子 {sub}） · 工作階段快取佔比 {cache}', en: '{turns} turn(s) · {calls} call(s) (main {main} / sub {sub}) · Session cache {cache}' },
  'session.timeline.windowNote': { 'zh-CN': '注：单次与整轮累计 Token 为处理量统计，不等同于当前上下文窗口占用.', 'zh-TW': '註：單次與整輪累計 Token 為處理量統計，不等同於目前上下文視窗佔用.', en: 'Note: Per-call & turn cumulative tokens measure usage, not active context window occupancy.' },
  'session.timeline.turnLabel': { 'zh-CN': '第 {n} 轮', 'zh-TW': '第 {n} 輪', en: 'Turn {n}' },
  'session.timeline.turnNoPrompt': { 'zh-CN': '（用户轮次记录）', 'zh-TW': '（使用者輪次紀錄）', en: '(User turn)' },
  'session.timeline.turnSummary': { 'zh-CN': '{calls} 次 · 入 {inp} / 缓 {cap} / 出 {out}', 'zh-TW': '{calls} 次 · 入 {inp} / 快 {cap} / 出 {out}', en: '{calls} · In {inp} / Cache {cap} / Out {out}' },
  'session.timeline.unlinkedTitle': { 'zh-CN': '未归属到具体轮次的调用 / 子代理 ({n})', 'zh-TW': '未歸屬至具體輪次的呼叫 / 子代理 ({n})', en: 'Unlinked / Unattributed Calls ({n})' },
  'session.timeline.dbMissingNote': { 'zh-CN': '缺可靠子代理库字段（{reason}），仅展示已确认调用.', 'zh-TW': '缺可靠子代理庫欄位（{reason}），僅顯示已確認呼叫.', en: 'Missing subagent DB evidence ({reason}); showing confirmed calls only.' },
  'session.timeline.eventsTitle': { 'zh-CN': '上下文变化事件 ({n})', 'zh-TW': '上下文變化事件 ({n})', en: 'Context Events ({n})' },
  'session.timeline.event.compaction': { 'zh-CN': '压缩', 'zh-TW': '壓縮', en: 'Compaction' },
  'session.timeline.event.prune': { 'zh-CN': '裁剪', 'zh-TW': '裁剪', en: 'Prune' },
  'session.timeline.event.inject': { 'zh-CN': '注入', 'zh-TW': '注入', en: 'Inject' },
  'session.timeline.event.model': { 'zh-CN': '切模型', 'zh-TW': '切模型', en: 'Model' },
  'session.timeline.event.mode': { 'zh-CN': '切模式', 'zh-TW': '切模式', en: 'Mode' },
  'session.timeline.tabTurns': { 'zh-CN': '轮次与 Δ', 'zh-TW': '輪次與 Δ', en: 'Turns & Δ' },
  'session.timeline.tabTiming': { 'zh-CN': '阶段耗时', 'zh-TW': '階段耗時', en: 'Timing' },
  'session.timeline.tabFiles': { 'zh-CN': '文件活动', 'zh-TW': '檔案活動', en: 'Files' },
  'session.timeline.tabCommands': { 'zh-CN': '命令执行', 'zh-TW': '命令執行', en: 'Commands' },
  'session.timeline.tabFleet': { 'zh-CN': 'Agent 家族', 'zh-TW': 'Agent 家族', en: 'Agents' },
  'session.timeline.deltaModeAll': { 'zh-CN': '全量+Δ', 'zh-TW': '全量+Δ', en: 'Full+Δ' },
  'session.timeline.deltaModeOnly': { 'zh-CN': '仅看增量 Δ', 'zh-TW': '僅看增量 Δ', en: 'Δ Only' },
  'session.timeline.sortAria': { 'zh-CN': '时间线排序方式', 'zh-TW': '時間軸排序方式', en: 'Timeline sort order' },
  'session.timeline.sortNewest': { 'zh-CN': '最新', 'zh-TW': '最新', en: 'Newest' },
  'session.timeline.sortOldest': { 'zh-CN': '最早', 'zh-TW': '最早', en: 'Oldest' },
  'session.timeline.sortDelta': { 'zh-CN': '按 Δ 最大', 'zh-TW': '依 Δ 最大', en: 'Max Δ' },
  'session.trend.title': { 'zh-CN': '上下文趋势', 'zh-TW': '上下文趨勢', en: 'Context Trend' },
  'session.trend.modeTotal': { 'zh-CN': '总量', 'zh-TW': '總量', en: 'Total' },
  'session.trend.modeDelta': { 'zh-CN': '增量 Δ', 'zh-TW': '增量 Δ', en: 'Delta Δ' },
  'session.trend.granStep': { 'zh-CN': '按步', 'zh-TW': '按步', en: 'Per Step' },
  'session.trend.granTurn': { 'zh-CN': '按轮', 'zh-TW': '按輪', en: 'Per Turn' },
  'session.trend.basisServer': { 'zh-CN': '服务端用量', 'zh-TW': '伺服器用量', en: 'Server Usage' },
  'session.trend.basisEstimate': { 'zh-CN': '本地估算', 'zh-TW': '本機估算', en: 'Local Estimate' },
  'session.trend.basisMixed': { 'zh-CN': '实测+估算', 'zh-TW': '實測+估算', en: 'Mixed Basis' },
  'session.trend.empty': { 'zh-CN': '当前会话暂无上下文趋势点，触发对话后自动生成.', 'zh-TW': '目前工作階段尚無上下文趨勢點，觸發對話後自動產生.', en: 'No context trend points recorded for this session yet.' },
  'session.trend.inspectHint': { 'zh-CN': '悬停或点击柱条核对当步上下文读数与下方请求明细.', 'zh-TW': '懸停或點擊長條核對當步上下文讀數與下方請求明細.', en: 'Hover or click a bar to inspect step tokens and sync with details below.' },
  'session.trend.inspectFmt': { 'zh-CN': '{label} · 上下文 {total} ({delta}) · 新输入 {inp} + 缓存 {cap}{model}', 'zh-TW': '{label} · 上下文 {total} ({delta}) · 新輸入 {inp} + 快取 {cap}{model}', en: '{label} · Context {total} ({delta}) · In {inp} + Cache {cap}{model}' },
  'session.trend.truncatedNote': { 'zh-CN': '仅展示最近 {shown}/{total} 步', 'zh-TW': '僅顯示最近 {shown}/{total} 步', en: 'Latest {shown}/{total}' },
  'session.trend.svgAria': { 'zh-CN': '上下文总量与增量趋势图', 'zh-TW': '上下文總量與增量趨勢圖', en: 'Context window total and delta trend chart' },
  'session.trend.legendInput': { 'zh-CN': '新增输入', 'zh-TW': '新增輸入', en: 'Input' },
  'session.trend.legendCache': { 'zh-CN': '缓存读取', 'zh-TW': '快取讀取', en: 'Cache Read' },
  'session.trend.legendDeltaPos': { 'zh-CN': '净增长', 'zh-TW': '淨成長', en: 'Growth' },
  'session.trend.legendDeltaNeg': { 'zh-CN': '收缩/压缩', 'zh-TW': '收縮/壓縮', en: 'Shrink / Compact' },
  'session.timeline.maxJumpBadge': { 'zh-CN': '最大跃升', 'zh-TW': '最大躍升', en: 'Max Jump' },
  'session.timeline.deltaSummary': { 'zh-CN': '上下文净变化 {net} · 首帧 {init} → 最新 {latest}', 'zh-TW': '上下文淨變化 {net} · 首幀 {init} → 最新 {latest}', en: 'Context net {net} · Start {init} → Latest {latest}' },
  'session.timeline.timingEmpty': { 'zh-CN': '当前会话暂无可用的阶段耗时记录.', 'zh-TW': '目前工作階段暫無可用的階段耗時紀錄.', en: 'No phase timing metrics recorded for this session yet.' },
  'session.timeline.timingWall': { 'zh-CN': '累计活跃阶段耗时 {wall}（仅含推理与工具活跃窗口，不含人工空闲等待）', 'zh-TW': '累計活躍階段耗時 {wall}（僅含推論與工具活躍視窗，不含人工閒置等待）', en: 'Active phase total {wall} (inference & tool execution only; excludes idle gaps)' },
  'session.timeline.timingTtft': { 'zh-CN': '首字等待 TTFT', 'zh-TW': '首字等待 TTFT', en: 'Wait (TTFT)' },
  'session.timeline.timingStream': { 'zh-CN': '模型流式生成', 'zh-TW': '模型串流生成', en: 'Streaming Gen' },
  'session.timeline.timingTool': { 'zh-CN': '工具执行开销', 'zh-TW': '工具執行開銷', en: 'Tool Execution' },
  'session.timeline.filesEmpty': { 'zh-CN': '当前会话暂无可识别的文件读写或搜索工具记录.', 'zh-TW': '目前工作階段尚無可識別的檔案讀寫或搜尋工具紀錄.', en: 'No file read/write/search tool activity recorded yet.' },
  'session.timeline.filterAll': { 'zh-CN': '全部', 'zh-TW': '全部', en: 'All' },
  'session.timeline.filterRead': { 'zh-CN': '读取', 'zh-TW': '讀取', en: 'Read' },
  'session.timeline.filterWrite': { 'zh-CN': '修改', 'zh-TW': '修改', en: 'Write' },
  'session.timeline.filterSearch': { 'zh-CN': '搜索', 'zh-TW': '搜尋', en: 'Search' },
  'session.timeline.fileSearchPh': { 'zh-CN': '按文件名或路径筛选…', 'zh-TW': '依檔名或路徑篩選…', en: 'Filter by path or filename…' },
  'session.timeline.commandsEmpty': { 'zh-CN': '当前会话暂无命令执行记录.', 'zh-TW': '目前工作階段尚無命令執行紀錄.', en: 'No command executions recorded yet.' },
  'session.timeline.filterFailed': { 'zh-CN': '失败', 'zh-TW': '失敗', en: 'Failed' },
  'session.timeline.filterSlow': { 'zh-CN': '慢命令 ≥5s', 'zh-TW': '慢命令 ≥5s', en: 'Slow ≥5s' },
  'session.timeline.filterBg': { 'zh-CN': '后台', 'zh-TW': '背景', en: 'Background' },
  'session.timeline.cmdSearchPh': { 'zh-CN': '按程序或命令关键字筛选…', 'zh-TW': '依程式或命令關鍵字篩選…', en: 'Filter by program or command…' },
  'session.timeline.fleetSummary': { 'zh-CN': '主会话独占 {main} tok · 家族总计 {fleet} tok（已按请求去重）', 'zh-TW': '主工作階段獨佔 {main} tok · 家族總計 {fleet} tok（已按請求去重）', en: 'Main only {main} tok · Fleet total {fleet} tok (deduplicated)' },
  'session.timeline.fleetMain': { 'zh-CN': '主会话自身', 'zh-TW': '主工作階段自身', en: 'Primary Session' },
  'session.timeline.fleetCollabTitle': { 'zh-CN': '主子协作时间线 ({n})', 'zh-TW': '主子協作時間線 ({n})', en: 'Agent Collaboration Timeline ({n})' },
  'session.timeline.fleetTasksTitle': { 'zh-CN': '任务与调度记录 ({n} · 宿主暂未提供任务依赖 DAG)', 'zh-TW': '任務與排程紀錄 ({n} · 宿主暫未提供任務依賴 DAG)', en: 'Tasks & Schedules ({n} · Host omits dependency DAG)' },
  'session.timeline.fleetTasksEmpty': { 'zh-CN': '当前会话暂无显式任务或调度工具记录.', 'zh-TW': '目前工作階段尚無顯式任務或排程工具紀錄.', en: 'No explicit task or schedule tool calls recorded.' },
  'session.timeline.fleetUnlinked': { 'zh-CN': '存在 {n} 次父级步骤不明确的子代理调用（已独立归类，未混入主会话或已归因列表）.', 'zh-TW': '存在 {n} 次父步驟不明確的子代理呼叫（已獨立歸類，未混入主工作階段或已歸因清單）.', en: '{n} unlinked subagent call(s) preserved separately without guessing parent.' },
  'session.timeline.modelBreakdownTitle': { 'zh-CN': '按实际执行模型汇总（已去重校验，与请求明细一致）', 'zh-TW': '依實際執行模型彙總（已去重校驗，與請求明細一致）', en: 'By Model (Deduplicated, Matches Call Log)' },
  'session.timeline.unknownModel': { 'zh-CN': '未知模型', 'zh-TW': '未知模型', en: 'Unknown Model' },
  'session.timeline.modelTotalsLine': { 'zh-CN': '会话合计 {calls} 次 · {total} tok（入 {inp} / 缓 {cap} / 出 {out}）', 'zh-TW': '工作階段合計 {calls} 次 · {total} tok（入 {inp} / 快 {cap} / 出 {out}）', en: 'Session total {calls} calls · {total} tok (In {inp} / Cache {cap} / Out {out})' },
  'session.timeline.cliReportedUsage': { 'zh-CN': 'CLI 报告总量 {total} tok · 缓存读取 {cache} tok', 'zh-TW': 'CLI 回報總量 {total} tok · 快取讀取 {cache} tok', en: 'CLI-reported total {total} tok · Cache reads {cache} tok' },
  'session.timeline.processedTotalsLine': { 'zh-CN': '累计处理 {calls} 次 · {total} tok（入 {inp} / 缓 {cap} / 出 {out}）', 'zh-TW': '累計處理 {calls} 次 · {total} tok（入 {inp} / 快 {cap} / 出 {out}）', en: 'Processed {calls} calls · {total} tok (In {inp} / Cache {cap} / Out {out})' },
  'tokens.heat.title': { 'zh-CN': 'Token 活动', 'zh-TW': 'Token 活動', en: 'Token Activity' },
  'tokens.heat.daily': { 'zh-CN': '每天', 'zh-TW': '每天', en: 'Daily' },
  'tokens.heat.weekly': { 'zh-CN': '每周', 'zh-TW': '每週', en: 'Weekly' },
  'tokens.heat.monthly': { 'zh-CN': '每月', 'zh-TW': '每月', en: 'Monthly' },
  'tokens.heat.yearly': { 'zh-CN': '今年', 'zh-TW': '今年', en: 'Year' },
  'tokens.heat.cum': { 'zh-CN': '累计总量', 'zh-TW': '累計總量', en: 'Cumulative' },
  'tokens.heat.sumTokens': { 'zh-CN': '区间合计:', 'zh-TW': '區間合計:', en: 'Range total:' },
  'tokens.heat.sumCost': { 'zh-CN': '预估费用:', 'zh-TW': '預估費用:', en: 'Est. cost:' },
  'tokens.heat.sumDailyAvg': { 'zh-CN': '折合每天:', 'zh-TW': '折合每天:', en: 'Daily avg:' },
  'tokens.heat.sumActiveAvg': { 'zh-CN': '活跃日均:', 'zh-TW': '活躍日均:', en: 'Active avg:' },
  'tokens.heat.sumSubRatio': { 'zh-CN': '订阅性价比:', 'zh-TW': '訂閱性價比:', en: 'Plan value:' },
  'tokens.heat.disclaimer': { 'zh-CN': '注：按日聚合按基础档估算，未拆分长上下文分档，结果偏下限. 有逐请求记录时优先精确入账.', 'zh-TW': '註：按日彙總依基礎檔估算，未拆分長上下文分檔，結果偏下限. 有逐請求記錄時優先精確入帳.', en: 'Note: Daily aggregates use base tier pricing (lower bound) unless per-request records are available.' },
  'tokens.heat.tip': { 'zh-CN': '点击或悬浮格子查看当日详细 Token 构成', 'zh-TW': '點擊或懸停格子查看當日詳細 Token 結構', en: 'Click or hover a cell to view daily token breakdown' },
  'tokens.heat.less': { 'zh-CN': '少', 'zh-TW': '少', en: 'Less' },
  'tokens.heat.more': { 'zh-CN': '多', 'zh-TW': '多', en: 'More' },
  'tokens.heat.unactivatedTip': { 'zh-CN': '未开启记录', 'zh-TW': '未開啟紀錄', en: 'Before first record' },
  'tokens.heat.futureTip': { 'zh-CN': '未来日期', 'zh-TW': '未來日期', en: 'Future' },
  'tokens.heat.peakBadge': { 'zh-CN': '峰值', 'zh-TW': '峰值', en: 'Peak' },
  'tokens.heat.cumDeltaLbl': { 'zh-CN': '当日增量', 'zh-TW': '當日增量', en: 'Daily' },
  'tokens.heat.cumTotalLbl': { 'zh-CN': '截止累计', 'zh-TW': '截止累計', en: 'Cumulative' },
  'tokens.cum.daysMeta': { 'zh-CN': '{start} – {end} · {total} 天', 'zh-TW': '{start} – {end} · {total} 天', en: '{start} – {end} · {total}d' },
  'tokens.cum.activeMeta': { 'zh-CN': '活跃 {active} 天 · 0 用量 {zero} 天', 'zh-TW': '活躍 {active} 天 · 0 用量 {zero} 天', en: '{active} active · {zero} zero' },
  'tokens.cum.recordDaysShort': { 'zh-CN': '记录 {total} 天', 'zh-TW': '紀錄 {total} 天', en: 'Recorded {total}d' },
  'tokens.cum.rulerLabel': { 'zh-CN': '跨账号量级尺', 'zh-TW': '跨帳號量級尺', en: 'Magnitude' },
  'tokens.cum.belowMin': { 'zh-CN': '<10M ({val})', 'zh-TW': '<10M ({val})', en: '<10M ({val})' },
  'tokens.cum.aboveMax': { 'zh-CN': '>100B ({val})', 'zh-TW': '>100B ({val})', en: '>100B ({val})' },
  'tokens.cum.zeroVal': { 'zh-CN': '0 用量', 'zh-TW': '0 用量', en: '0 Tokens' },
  'tokens.cum.zeroDayBadge': { 'zh-CN': '0 用量', 'zh-TW': '0 用量', en: '0 Tokens' },
  'tokens.cum.peakSpanFmt': { 'zh-CN': '高峰 {range} 占 {pct}%', 'zh-TW': '高峰 {range} 佔 {pct}%', en: 'Peak {range} ({pct}%)' },
  'tokens.cum.concLine': { 'zh-CN': '50% 用量集中在 {start} – {end}（{n} 天 · 占 {pct}%）', 'zh-TW': '50% 用量集中在 {start} – {end}（{n} 天 · 佔 {pct}%）', en: '50% usage in {start} – {end} ({n}d · {pct}%)' },
  'tokens.cum.concInsufficient': { 'zh-CN': '记录不足 7 天，暂不计算集中度', 'zh-TW': '紀錄不足 7 天，暫不計算集中度', en: 'Under 7 days; concentration omitted' },
  'tokens.cum.peakDayFmt': { 'zh-CN': '峰值 {date} {val} ({pct}%)', 'zh-TW': '峰值 {date} {val} ({pct}%)', en: 'Peak {date} {val} ({pct}%)' },
  'tokens.cum.peakWeekFmt': { 'zh-CN': '峰值周 {range} {val} ({pct}%)', 'zh-TW': '峰值週 {range} {val} ({pct}%)', en: 'Peak wk {range} {val} ({pct}%)' },
  'tokens.cum.emptyTitle': { 'zh-CN': '当前区间暂无 Token 用量记录', 'zh-TW': '目前區間尚無 Token 用量紀錄', en: 'No token usage in this interval' },
  'tokens.cum.emptySub': { 'zh-CN': '共 {days} 天 · 0 用量 {days} 天', 'zh-TW': '共 {days} 天 · 0 用量 {days} 天', en: '{days} days · {days} zero' },
  'tokens.cum.shareLbl': { 'zh-CN': '占比', 'zh-TW': '佔比', en: 'Share' },
  'tokens.cum.locateDaily': { 'zh-CN': '定位到「每天」', 'zh-TW': '定位至「每天」', en: 'Locate in Daily' },
  'tokens.cum.clearLock': { 'zh-CN': '取消 (Esc)', 'zh-TW': '取消 (Esc)', en: 'Clear (Esc)' },
  'tokens.cum.expandDays': { 'zh-CN': '展开日明细 ({n}天)', 'zh-TW': '展開日明細 ({n}天)', en: 'Show {n} days' },
  'tokens.cum.collapseDays': { 'zh-CN': '收起日明细', 'zh-TW': '收合日明細', en: 'Hide days' },
  'tokens.cum.weekGroupHint': { 'zh-CN': '按 7 天分组 ({n} 段)', 'zh-TW': '依 7 天分組 ({n} 段)', en: 'Grouped 7d ({n} segs)' },
  'tokens.cum.weekSumLbl': { 'zh-CN': '周增量', 'zh-TW': '週增量', en: 'Weekly' },
  'tokens.colors.title': { 'zh-CN': '热力图色阶与面板外观自定义', 'zh-TW': '熱力圖色階與面板外觀自訂', en: 'Heatmap Palette & Panel Appearance' },
  'tokens.update.title': { 'zh-CN': '更新设置', 'zh-TW': '更新設定', en: 'Update Settings' },
  'tokens.update.auto': { 'zh-CN': '启动时自动检查更新但不自动安装', 'zh-TW': '啟動時自動檢查更新但不自動安裝', en: 'Check for updates on startup manually' },
  'tokens.update.allowBeta': { 'zh-CN': '接收 Beta 通道预发布版本推送', 'zh-TW': '接收 Beta 通道預發布版本推送', en: 'Receive Beta pre-release updates' },
  'header.versionBtn.title': { 'zh-CN': '点击跳转到版本更新与关于设置', 'zh-TW': '點擊跳轉到版本更新與關於設定', en: 'Click to open version updates & about settings' },
  'settings.appearance.title': { 'zh-CN': '外观、停靠位置与顶栏偏好', 'zh-TW': '外觀、停靠位置與頂欄偏好', en: 'Appearance, Dock & Topbar Preferences' },
  'settings.quickMenu.label': { 'zh-CN': '上下文快捷菜单样式', 'zh-TW': '上下文捷徑選單樣式', en: 'Context Quick Menu Style' },
  'settings.quickMenu.aria': { 'zh-CN': '上下文快捷菜单样式', 'zh-TW': '上下文捷徑選單樣式', en: 'Context quick menu style' },
  'settings.quickMenu.floating': { 'zh-CN': '悬浮圆环', 'zh-TW': '懸浮圓環', en: 'Floating Orb' },
  'settings.quickMenu.floatingDesc': { 'zh-CN': '窗口内可拖拽上下文悬浮球，点击按外向内虚化汇聚展开 360° 六瓣径向菜单.', 'zh-TW': '視窗內可拖曳上下文懸浮球，點擊由外向內對焦匯聚展開 360° 六瓣徑向選單.', en: 'Draggable context orb with 360° six-petal inward blur-converging radial menu.' },
  'settings.quickMenu.topbar': { 'zh-CN': '顶栏贴边', 'zh-TW': '頂欄貼邊', en: 'Topbar Fan' },
  'settings.quickMenu.topbarDesc': { 'zh-CN': '挂载在顶栏上下文圆环，点击向下展开 180° 径向扇形入口.', 'zh-TW': '掛載於頂欄上下文圓環，點擊向下展開 180° 徑向扇形入口.', en: 'Anchored to the topbar context ring, expanding a downward 180° radial fan.' },
  'settings.quickMenu.bottombar': { 'zh-CN': '底栏贴边', 'zh-TW': '底欄貼邊', en: 'Bottom Fan' },
  'settings.quickMenu.bottombarDesc': { 'zh-CN': '挂载在输入框下方状态条，点击向上展开 180° 径向扇形入口.', 'zh-TW': '掛載於輸入框下方狀態列，點擊向上展開 180° 徑向扇形入口.', en: 'Anchored to the composer status bar, expanding an upward 180° radial fan.' },
  'settings.quickMenu.classic': { 'zh-CN': '经典列表', 'zh-TW': '經典清單', en: 'Classic List' },
  'settings.quickMenu.classicDesc': { 'zh-CN': '保留经典竖排切换列表与原位直开体验.', 'zh-TW': '保留經典直排切換清單與原位直開體驗.', en: 'Keeps the classic vertical switcher menu and direct click behavior.' },
  'settings.quickMenu.hideOrb': { 'zh-CN': '隐藏悬浮圆球', 'zh-TW': '隱藏懸浮圓球', en: 'Hide Floating Orb' },
  'settings.quickMenu.hideOrbDesc': { 'zh-CN': '隐藏窗口内的上下文悬浮圆球；也可右键悬浮球快捷隐藏，随时从顶栏菜单或此处恢复.', 'zh-TW': '隱藏視窗內的上下文懸浮圓球；亦可右鍵懸浮球快速隱藏，隨時從頂欄選單或此處恢復.', en: 'Hide the floating context orb; you can also right-click the orb to hide it and restore it anytime from the topbar menu or here.' },
  'settings.groups.openMode': { 'zh-CN': '看板打开方式', 'zh-TW': '看板開啟方式', en: 'How the dashboard opens' },
  'settings.groups.radial': { 'zh-CN': '径向快捷菜单 · 可多选共存', 'zh-TW': '徑向捷徑選單 · 可多選共存', en: 'Radial quick menu · combine freely' },
  'settings.groups.display': { 'zh-CN': '页面常驻显示', 'zh-TW': '頁面常駐顯示', en: 'Always-on page display' },
  'settings.groups.theme': { 'zh-CN': '主题与外观定制', 'zh-TW': '主題與外觀自訂', en: 'Theme and appearance' },
  'settings.quickActions.title': { 'zh-CN': '当前会话快捷操作条', 'zh-TW': '目前會話快捷操作列', en: 'Current session shortcut bar' },
  'settings.quickActions.desc': { 'zh-CN': '一行完成打开、复制与跳转，同一入口不再重复.', 'zh-TW': '一列完成開啟、複製與跳轉，同一入口不再重複.', en: 'Open, copy and jump in one compact row with no duplicate entry.' },
  'settings.radial.orb.title': { 'zh-CN': '悬浮圆环', 'zh-TW': '懸浮圓環', en: 'Floating orb' },
  'settings.radial.orb.desc': { 'zh-CN': '窗口顶层可拖拽悬浮球，点击展开 360° 六瓣花环.', 'zh-TW': '視窗頂層可拖曳懸浮球，點擊展開 360° 六瓣花環.', en: 'Draggable orb on the top layer; click to open the 360° six-petal ring.' },
  'settings.radial.topbar.title': { 'zh-CN': '顶栏径向展开', 'zh-TW': '頂欄徑向展開', en: 'Topbar radial fan' },
  'settings.radial.topbar.desc': { 'zh-CN': '点击顶栏上下文圆环原地收缩为正圆并向下展开 180° 扇形.', 'zh-TW': '點擊頂欄上下文圓環原地收縮為正圓並向下展開 180° 扇形.', en: 'Click the topbar context ring to collapse in place and fan out 180° downward.' },
  'settings.radial.bottombar.title': { 'zh-CN': '底栏径向展开', 'zh-TW': '底欄徑向展開', en: 'Bottom radial fan' },
  'settings.radial.bottombar.desc': { 'zh-CN': '点击输入框下方上下文入口原地收缩为正圆并向上展开 180° 扇形.', 'zh-TW': '點擊輸入框下方上下文入口原地收縮為正圓並向上展開 180° 扇形.', en: 'Click the context entry under the composer to collapse in place and fan out 180° upward.' },
  'settings.topbarMode.label': { 'zh-CN': '顶栏状态条', 'zh-TW': '頂欄狀態列', en: 'Topbar status bar' },
  'settings.topbarMode.full': { 'zh-CN': '完整显示', 'zh-TW': '完整顯示', en: 'Full' },
  'settings.topbarMode.fullDesc': { 'zh-CN': '会话顶栏完整显示上下文、额度、速度与 Token 状态入口.', 'zh-TW': '會話頂欄完整顯示上下文、額度、速度與 Token 狀態入口.', en: 'Full metrics entries displayed in conversation topbar.' },
  'settings.topbarMode.compact': { 'zh-CN': '精简圆环', 'zh-TW': '精簡圓環', en: 'Compact Ring' },
  'settings.topbarMode.compactDesc': { 'zh-CN': '会话顶栏仅显示精简圆环入口，节省空间.', 'zh-TW': '會話頂欄僅顯示精簡圓環入口，節省空間.', en: 'Compact ring entry displayed in conversation topbar.' },
  'settings.topbarMode.hidden': { 'zh-CN': '隐藏', 'zh-TW': '隱藏', en: 'Hidden' },
  'settings.topbarMode.hiddenDesc': { 'zh-CN': '顶栏不渲染常态入口，可通过悬浮球或底栏打开面板.', 'zh-TW': '頂欄不渲染常態入口，可透過懸浮球或底欄開啟面板.', en: 'Topbar entry hidden; open panels via floating orb or bottom bar.' },
  'settings.displayMode.label': { 'zh-CN': '面板显示模式', 'zh-TW': '面板顯示模式', en: 'Panel Display Mode' },
  'settings.displayMode.desc': { 'zh-CN': '完整模式提供 12 卡动态仪器与源码预览，精简模式嵌入原生概览右栏.', 'zh-TW': '完整模式提供 12 卡動態儀器與原始碼預覽，精簡模式嵌入原生概覽右欄.', en: 'Full mode shows the 12-card live deck and source preview; Compact mode embeds into native Overview.' },
  'settings.displayMode.full': { 'zh-CN': '完整模式', 'zh-TW': '完整模式', en: 'Full mode' },
  'settings.displayMode.compact': { 'zh-CN': '精简模式', 'zh-TW': '精簡模式', en: 'Compact mode' },
  'settings.displayMode.compareBtn': { 'zh-CN': '对比预览', 'zh-TW': '對比預覽', en: 'Compare modes' },
  'settings.panelDockMode.label': { 'zh-CN': '面板显示位置', 'zh-TW': '面板顯示位置', en: 'Panel Display Position' },
  'settings.panelDockMode.popover': { 'zh-CN': '顶栏浮层', 'zh-TW': '頂欄浮層', en: 'Topbar Popover' },
  'settings.panelDockMode.popoverDesc': { 'zh-CN': '点击顶栏或悬浮球时以浮动弹窗展开详情面板.', 'zh-TW': '點擊頂欄或懸浮球時以浮動彈窗展開詳情面板.', en: 'Open details panel as floating popover window.' },
  'settings.panelDockMode.aux': { 'zh-CN': '右侧辅助栏', 'zh-TW': '右側輔助欄', en: 'Right Aux Panel' },
  'settings.panelDockMode.auxDesc': { 'zh-CN': '固定停靠在右侧辅助栏，与主编辑区并排并实时跟随.', 'zh-TW': '固定停靠在右側輔助欄，與主編輯區並排並即時跟隨.', en: 'Docked in right auxiliary panel alongside editor view.' },
  'settings.panelDockMode.page': { 'zh-CN': '独立页面', 'zh-TW': '獨立頁面', en: 'Standalone Page' },
  'settings.panelDockMode.pageDesc': { 'zh-CN': '以独立全宽页面展开详情面板，可一键返回聊天.', 'zh-TW': '以獨立全寬頁面展開詳情面板，可一鍵返回聊天.', en: 'Full-page standalone view, return to chat anytime.' },
  'settings.autoHideTopbarDocked.label': { 'zh-CN': '侧栏或独立页展开时收起顶栏', 'zh-TW': '側欄或獨立頁展開時收起頂欄', en: 'Hide topbar while the side panel or page is open' },
  'settings.autoHideTopbarDocked.desc': { 'zh-CN': '面板停靠在右侧栏或独立页时自动藏起顶栏入口，收起面板后恢复.', 'zh-TW': '面板停靠在右側欄或獨立頁時自動藏起頂欄入口，收起面板後恢復.', en: 'The topbar entry hides itself while the docked panel is open and returns once it closes.' },
  'settings.dock.label': { 'zh-CN': '面板与顶栏停靠位置', 'zh-TW': '面板與頂欄停靠位置', en: 'Panel & Topbar Dock Position' },
  'settings.dock.flow': { 'zh-CN': '常态', 'zh-TW': '常態', en: 'Standard' },
  'settings.dock.flowDesc': { 'zh-CN': '会话工具栏内完整显示上下文、额度、速度与 Token 状态入口.', 'zh-TW': '會話工具列內完整顯示上下文、額度、速度與 Token 狀態入口.', en: 'Full metrics entries displayed in conversation toolbar.' },
  'settings.dock.compact': { 'zh-CN': '缩略', 'zh-TW': '縮略', en: 'Compact' },
  'settings.dock.compactDesc': { 'zh-CN': '会话工具栏精简为额度圆环、上下文圆环与更多入口，靠在 ⋮ 左侧.', 'zh-TW': '會話工具列精簡為額度圓環、上下文圓環與更多入口，靠在 ⋮ 左側.', en: 'Three compact icons in conversation toolbar, left of ⋮.' },
  'settings.dock.aux': { 'zh-CN': '右侧辅助面板', 'zh-TW': '右側輔助面板', en: 'Aux Sidebar' },
  'settings.dock.auxDesc': { 'zh-CN': '在右侧辅助分栏中显示当前会话详情；未展开时平滑停靠工具栏.', 'zh-TW': '在右側輔助分欄中顯示當前會話詳情；未展開時平滑停靠工具列.', en: 'Display session details in auxiliary sidebar; dock in toolbar if collapsed.' },
  'settings.dock.page': { 'zh-CN': '独立页面', 'zh-TW': '獨立頁面', en: 'Standalone' },
  'settings.dock.pageDesc': { 'zh-CN': '完整整页独立监控看板，支持在编辑区或外部浏览器中打开.', 'zh-TW': '完整整頁獨立監控看板，支援在編輯區或外部瀏覽器中開啟.', en: 'Full-page standalone dashboard, openable in editor or browser.' },
  'settings.dock.exitPage': { 'zh-CN': '返回聊天', 'zh-TW': '返回聊天', en: 'Back to Chat' },
  'settings.dock.exitPageTitle': { 'zh-CN': '退出独立页面，返回常规聊天', 'zh-TW': '結束獨立頁面，返回常規聊天', en: 'Exit standalone page, return to chat' },
  'settings.dock.hideTopbar': { 'zh-CN': '隐藏顶栏主入口', 'zh-TW': '隱藏頂欄主入口', en: 'Hide Topbar Units' },
  'settings.dock.hideTopbarDesc': { 'zh-CN': '隐藏顶栏主入口并保留轻量唤醒按钮，底部状态条保持显示.', 'zh-TW': '隱藏頂欄主入口並保留輕量喚醒按鈕，底部狀態列維持顯示.', en: 'Hide topbar entries, keeping wake button only while composer bar stays visible.' },
  'settings.dock.openInBrowser': { 'zh-CN': '在浏览器打开', 'zh-TW': '在瀏覽器開啟', en: 'Open in Browser' },
  'settings.dock.openRightAria': { 'zh-CN': '在右侧打开当前会话', 'zh-TW': '在右側開啟目前工作階段', en: 'Open current session on right' },
  'settings.dock.openRightTitle': { 'zh-CN': '在右侧辅助栏打开当前会话并复制链接', 'zh-TW': '在右側輔助欄開啟目前工作階段並複製連結', en: 'Open current session in right sidebar and copy link' },
  'settings.dock.openRightBtn': { 'zh-CN': '在右侧打开', 'zh-TW': '在右側開啟', en: 'Open on Right' },
  'settings.dock.openExternalBtn': { 'zh-CN': '外部浏览器', 'zh-TW': '外部瀏覽器', en: 'External' },
  'settings.dock.pageHint': { 'zh-CN': '独立页面已开启，可使用顶部“返回聊天”切回常驻工具栏.', 'zh-TW': '獨立頁面已開啟，可使用頂部「返回聊天」切回常駐工具列.', en: 'Standalone view active; use top "Back to Chat" to return.' },
  'settings.turnFooter.label': { 'zh-CN': '每轮回复尾部统计', 'zh-TW': '每輪回覆尾部統計', en: 'Per-turn footer stats' },
  'settings.turnFooter.desc': { 'zh-CN': '在助手回复操作栏末尾显示本轮模型、用量与耗时微标.', 'zh-TW': '在助手回覆操作列末尾顯示本輪模型、用量與耗時微標.', en: 'Show this turn model, usage and duration chip at the end of the assistant action bar.' },
  'codeCollapse.expand': { 'zh-CN': '展开代码', 'zh-TW': '展開程式碼', en: 'Expand' },
  'codeCollapse.collapse': { 'zh-CN': '收起代码', 'zh-TW': '收起程式碼', en: 'Collapse' },
  'codeCollapse.copy': { 'zh-CN': '复制', 'zh-TW': '複製', en: 'Copy' },
  'codeCollapse.copied': { 'zh-CN': '已复制', 'zh-TW': '已複製', en: 'Copied' },
  'codeCollapse.copyFailed': { 'zh-CN': '复制失败', 'zh-TW': '複製失敗', en: 'Copy failed' },
  'codeCollapse.collapsedSummary': { 'zh-CN': '已折叠，共 {total} 行（隐藏 {hidden} 行）', 'zh-TW': '已摺疊，共 {total} 行（隱藏 {hidden} 行）', en: 'Collapsed · {total} lines ({hidden} hidden)' },
  'codeCollapse.expandedSummary': { 'zh-CN': '共 {total} 行', 'zh-TW': '共 {total} 行', en: '{total} lines' },
  'media.title': { 'zh-CN': "对话内直接渲染本地图片链接", 'zh-TW': "在對話中直接顯示本機圖片連結", en: "Show local image links inline in chat" },
  'media.desc': { 'zh-CN': "折叠时只显示数量。展开后读取可见的本机图片，每张最多 20 MiB。", 'zh-TW': "收合時只顯示數量。展開後讀取可見的本機圖片，每張上限為 20 MiB。", en: "Collapsed galleries show only a count. Expanding loads visible local images up to 20 MiB each." },
  'media.expanded': { 'zh-CN': "展开", 'zh-TW': "展開", en: "Expanded" },
  'media.collapsed': { 'zh-CN': "折叠", 'zh-TW': "收合", en: "Collapsed" },
  'media.off': { 'zh-CN': "关闭", 'zh-TW': "關閉", en: "Off" },
  'media.gallery': { 'zh-CN': "本地图片", 'zh-TW': "本機圖片", en: "Local images" },
  'media.preview': { 'zh-CN': "灯箱预览", 'zh-TW': "燈箱預覽", en: "Open lightbox" },
  'media.previous': { 'zh-CN': "上一项", 'zh-TW': "上一項", en: "Previous item" },
  'media.next': { 'zh-CN': "下一项", 'zh-TW': "下一項", en: "Next item" },
  'media.zoomIn': { 'zh-CN': "放大", 'zh-TW': "放大", en: "Zoom in" },
  'media.zoomOut': { 'zh-CN': "缩小", 'zh-TW': "縮小", en: "Zoom out" },
  'media.reset': { 'zh-CN': "还原视图", 'zh-TW': "還原檢視", en: "Reset view" },
  'media.rotate': { 'zh-CN': "顺时针旋转", 'zh-TW': "順時針旋轉", en: "Rotate clockwise" },
  'media.limit': { 'zh-CN': "仅列出 500 个文件，包含当前文件", 'zh-TW': "僅列出 500 個檔案，含目前檔案", en: "Showing 500 files including the current file" },
  'media.tooLarge': { 'zh-CN': "图片超过 20 MiB", 'zh-TW': "圖片超過 20 MiB", en: "Image exceeds 20 MiB" },
  'media.unavailable': { 'zh-CN': "暂时无法预览或完成操作", 'zh-TW': "暫時無法預覽或完成操作", en: "Preview or action unavailable" },
  'media.unsupported': { 'zh-CN': "浏览器无法解码此文件，可在外部查看。", 'zh-TW': "瀏覽器無法解碼此檔案，可用外部程式檢視。", en: "Your browser cannot decode this file. Try an external app." },
  'media.reveal': { 'zh-CN': "在文件夹中显示", 'zh-TW': "在資料夾中顯示", en: "Show in folder" },
  'media.open': { 'zh-CN': "默认应用打开", 'zh-TW': "用預設程式開啟", en: "Open in default app" },
  'media.openWith': { 'zh-CN': "打开方式", 'zh-TW': "選擇開啟程式", en: "Open with" },
  'media.speed': { 'zh-CN': "播放速度", 'zh-TW': "播放速度", en: "Playback speed" },
  'media.back': { 'zh-CN': "后退 5 秒", 'zh-TW': "倒退 5 秒", en: "Back 5 seconds" },
  'media.forward': { 'zh-CN': "前进 5 秒", 'zh-TW': "快轉 5 秒", en: "Forward 5 seconds" },
  'media.previousFrame': { 'zh-CN': "上一帧", 'zh-TW': "上一影格", en: "Previous frame" },
  'media.nextFrame': { 'zh-CN': "下一帧", 'zh-TW': "下一影格", en: "Next frame" },
  'media.pip': { 'zh-CN': "画中画", 'zh-TW': "子母畫面", en: "Picture in picture" },
  'media.snapshot': { 'zh-CN': "保存当前帧", 'zh-TW': "儲存目前影格", en: "Save frame" },
  'media.notFound': { 'zh-CN': "文件不存在或已被移动", 'zh-TW': "檔案不存在或已被移動", en: "File not found or moved" },
  'media.permissionDenied': { 'zh-CN': "没有权限读取此文件", 'zh-TW': "沒有權限讀取此檔案", en: "Permission denied reading file" },
  'media.symlinkUnsafe': { 'zh-CN': "出于安全策略，不支持读取该符号链接路径", 'zh-TW': "基於安全原則，不支援讀取該符號連結路徑", en: "Blocked by symlink safety policy" },
  'media.uncBlocked': { 'zh-CN': "出于安全策略，不直接读取网络共享路径", 'zh-TW': "基於安全原則，不直接讀取網路共用路徑", en: "Network share (UNC) paths are blocked" },
  'media.corruptOrMismatch': { 'zh-CN': "文件内容与扩展名不匹配或已损坏", 'zh-TW': "檔案內容與副檔名不符或已損毀", en: "File content does not match its extension or is corrupted" },
  'media.mediaChanged': { 'zh-CN': "读取期间文件已变动，请重试", 'zh-TW': "讀取期間檔案已變更，請重試", en: "File changed while reading; please retry" },
  'media.hdOriginal': { 'zh-CN': "原图", 'zh-TW': "原圖", en: "Original" },
  'media.thumbnailOnly': { 'zh-CN': "缩略图", 'zh-TW': "縮圖", en: "Thumbnail" },
  'media.videoCard': { 'zh-CN': "点击在灯箱播放视频", 'zh-TW': "點擊於燈箱播放影片", en: "Click to play video in lightbox" },
  'media.showMore': { 'zh-CN': "展开其余 {n} 项", 'zh-TW': "展開其餘 {n} 項", en: "Show {n} more" },
  'media.play': { 'zh-CN': "播放", 'zh-TW': "播放", en: "Play" },
  'media.pause': { 'zh-CN': "暂停", 'zh-TW': "暫停", en: "Pause" },
  'media.mute': { 'zh-CN': "静音", 'zh-TW': "靜音", en: "Mute" },
  'media.unmute': { 'zh-CN': "取消静音", 'zh-TW': "取消靜音", en: "Unmute" },
  'media.lightbox.title': { 'zh-CN': "启用图片与视频灯箱预览", 'zh-TW': "啟用圖片與影片燈箱預覽", en: "Enable image & video lightbox" },
  'media.lightbox.desc': { 'zh-CN': "点击媒体链接、聊天附件或双击文件树图片视频时使用增强灯箱查看；关闭后完全放行宿主原生预览，独立于上方内联渲染设置。", 'zh-TW': "點擊媒體連結、聊天附件或雙擊檔案樹圖片影片時使用增強燈箱檢視；關閉後完全放行宿主原生預覽，獨立於上方行內渲染設定。", en: "Open media links, chat attachments and double-clicked file-tree images or videos in the lightbox; turn off to pass through to native preview, independent from inline chat rendering above." },
  'settings.questionNavCapsule.title': { 'zh-CN': '显示提问导航悬浮条', 'zh-TW': '顯示提問導覽懸浮列', en: 'Show floating question navigation bar' },
  'settings.questionNavCapsule.desc': { 'zh-CN': '在聊天区右侧显示上一提问、下一提问和书签。关闭后仍可使用快捷键。', 'zh-TW': '在聊天區右側顯示上一提問、下一提問與書籤。關閉後仍可使用快捷鍵。', en: 'Show previous question, next question, and bookmarks on the right side of the chat. Keyboard shortcuts remain available when hidden.' },
  'settings.codeCollapse.title': { 'zh-CN': '长代码块自动折叠', 'zh-TW': '長程式碼區塊自動摺疊', en: 'Auto-collapse long code blocks' },
  'settings.codeCollapse.desc': { 'zh-CN': '聊天中超过设定行数的代码块自动折叠预览，底部提供展开与复制按钮，关闭后立即恢复原样', 'zh-TW': '聊天中超過設定行數的程式碼區塊自動摺疊預覽，底部提供展開與複製按鈕，關閉後立即恢復原樣', en: 'Automatically collapse long chat code blocks with bottom expand and copy actions; disabling restores immediately' },
  'settings.codeCollapse.thresholdTitle': { 'zh-CN': '代码块自动折叠行数', 'zh-TW': '程式碼區塊自動摺疊行數', en: 'Code block collapse threshold' },
  'settings.codeCollapse.thresholdDesc': { 'zh-CN': '超过此行数时自动折叠代码块，默认 12 行（范围 3 至 200 行）', 'zh-TW': '超過此行數時自動摺疊程式碼區塊，預設 12 行（範圍 3 至 200 行）', en: 'Collapse chat code blocks exceeding this line count (default 12, range 3 to 200)' },
  'settings.codeCollapse.thresholdUnit': { 'zh-CN': '行', 'zh-TW': '行', en: 'lines' },
  'settings.codeBlockActions.title': { 'zh-CN': '代码块快捷操作按钮', 'zh-TW': '程式碼區塊快捷操作按鈕', en: 'Code block quick actions' },
  'settings.codeBlockActions.desc': { 'zh-CN': '在聊天代码块头部集成另存为与用默认编辑器打开图标，关闭后立即隐藏', 'zh-TW': '在聊天程式碼區塊標頭整合另存為與用預設編輯器開啟圖示，關閉後立即隱藏', en: 'Integrate compact save-as and open-in-editor icons into chat code block headers; disabling hides them immediately' },
  'settings.statusPill.label': { 'zh-CN': '会话状态胶囊', 'zh-TW': '工作階段狀態膠囊', en: 'Session status pill' },
  'settings.statusPill.desc': { 'zh-CN': '在会话标题右侧显示可切换状态与归档的状态胶囊，仅限会话页展示.', 'zh-TW': '在工作階段標題右側顯示可切換狀態與封存的狀態膠囊，僅限工作階段頁面顯示.', en: 'Show an interactive status & archive pill next to the session title on conversation pages.' },
  'settings.statusPill.langLabel': { 'zh-CN': '状态胶囊语言', 'zh-TW': '狀態膠囊語言', en: 'Status pill language' },
  'settings.statusPill.langDesc': { 'zh-CN': '单独控制会话状态胶囊的显示语言，默认跟随插件语言.', 'zh-TW': '單獨控制工作階段狀態膠囊的顯示語言，預設跟隨外掛語言.', en: 'Choose display language for the session status pill; defaults to plugin language.' },
  'settings.statusPill.langAuto': { 'zh-CN': '跟随', 'zh-TW': '跟隨', en: 'Auto' },
  'settings.statusPill.langZh': { 'zh-CN': '中文', 'zh-TW': '中文', en: '中文' },
  'settings.statusPill.langEn': { 'zh-CN': 'English', 'zh-TW': 'English', en: 'English' },
  'settings.composerQuota.label': { 'zh-CN': '输入框下方状态条', 'zh-TW': '輸入框下方狀態列', en: 'Status bar under the composer' },
  'settings.composerQuota.desc': { 'zh-CN': '在聊天输入框下方显示速度、Token、上下文与额度摘要.', 'zh-TW': '在聊天輸入框下方顯示速度、Token、上下文與額度摘要.', en: 'Show speed, tokens, context and quota summary below the chat composer.' },
  'settings.hoverCards.label': { 'zh-CN': '悬停详情卡片', 'zh-TW': '懸停詳情卡片', en: 'Hover detail cards' },
  'settings.hoverCards.desc': { 'zh-CN': '鼠标悬停在输入框底栏指标与回复汇总脚标上时弹出浮窗卡片，精简与完整模式通用', 'zh-TW': '滑鼠懸停在輸入框底欄指標與回覆彙總腳標上時彈出浮窗卡片，精簡與完整模式通用', en: 'Show floating detail cards when hovering bottom status metrics and reply summary footers in both compact and full modes' },
  'settings.nextPrompt.label': { 'zh-CN': '下一句预测建议', 'zh-TW': '下一句預測建議', en: 'Next prompt prediction' },
  'settings.nextPrompt.desc': { 'zh-CN': '默认关闭. 开启后每轮结束会调用当前账号模型并产生额外用量，按 Tab 填入草稿.', 'zh-TW': '預設關閉. 開啟後每輪結束會呼叫目前帳號模型並產生額外用量，按 Tab 填入草稿.', en: 'Off by default. Uses your current account model quota after each completed turn; press Tab to insert draft.' },
  'nextPrompt.tabFill': { 'zh-CN': 'Tab 填入', 'zh-TW': 'Tab 填入', en: 'Tab fill' },
  'composer.quotaAria': { 'zh-CN': '当前模型池额度与消耗节奏摘要', 'zh-TW': '目前模型池額度與消耗節奏摘要', en: 'Current pool quota & consumption pace summary' },
  'settings.dock.fallbackAux': { 'zh-CN': '右侧辅助栏当前未展开. 点击此处可立即展开并挂载.', 'zh-TW': '右側輔助欄目前未展開. 點擊此處可立即展開並掛載.', en: 'Auxiliary sidebar is currently collapsed. Click here to expand and mount.' },
  'settings.dock.fallbackPage': { 'zh-CN': '已在本地启动独立页面服务. 点击右侧按钮可在浏览器中打开.', 'zh-TW': '已在本地啟動獨立頁面服務. 點擊右側按鈕可在瀏覽器中開啟.', en: 'Standalone service active. Click button to open in browser.' },
  'settings.dock.auxBack': { 'zh-CN': '返回顶栏', 'zh-TW': '返回頂欄', en: 'Back to Topbar' },
  'settings.dock.auxBackTitle': { 'zh-CN': '退出右侧停靠，返回顶部工具栏', 'zh-TW': '結束右側停靠，返回頂部工具列', en: 'Undock right sidebar and return to top toolbar' },
  'settings.dock.auxTabPlugin': { 'zh-CN': '单插件', 'zh-TW': '單外掛', en: 'Plugin' },
  'settings.dock.auxTabBrowser': { 'zh-CN': '单浏览器', 'zh-TW': '單瀏覽器', en: 'Browser' },
  'settings.dock.auxCollapse': { 'zh-CN': '收起', 'zh-TW': '收合', en: 'Collapse' },
  'settings.dock.auxRestore': { 'zh-CN': '展开', 'zh-TW': '展開', en: 'Restore' },
  'settings.dock.auxResizeAria': { 'zh-CN': '拖拽调整右侧辅助面板宽度', 'zh-TW': '拖曳調整右側輔助面板寬度', en: 'Drag to resize right auxiliary panel width' },
  'settings.dock.auxResizeTitle': { 'zh-CN': '左右拖拽调整宽度', 'zh-TW': '左右拖曳調整寬度', en: 'Drag left or right to resize' },
  'settings.dock.auxBrowserHint': { 'zh-CN': '已切至宿主浏览器，保留右侧网页状态', 'zh-TW': '已切至宿主瀏覽器，保留右側網頁狀態', en: 'Showing host browser with page state preserved' },
  'settings.dock.auxViewBoth': { 'zh-CN': '并排', 'zh-TW': '並排', en: 'Split' },
  'settings.dock.auxSwapOrder': { 'zh-CN': '互换', 'zh-TW': '互換', en: 'Swap' },
  'settings.dock.auxSwapOrderTitle': { 'zh-CN': '互换上下文插件与浏览器左右位置', 'zh-TW': '互換上下文外掛與瀏覽器左右位置', en: 'Swap Context Viewer and browser order' },
  'settings.dock.auxSwapOrderDisabledTitle': { 'zh-CN': '仅在并排模式下可用', 'zh-TW': '僅在並排模式下可用', en: 'Only available in side-by-side mode' },
  'settings.dock.auxTopbarControlsAria': { 'zh-CN': '工作区显示模式与位置互换', 'zh-TW': '工作區顯示模式與位置互換', en: 'Workspace layout mode and swap controls' },
  'settings.dock.auxLayoutCenter': { 'zh-CN': '中间栏', 'zh-TW': '中間欄', en: 'Center' },
  'settings.dock.auxLayoutFull': { 'zh-CN': '铺满辅助区', 'zh-TW': '鋪滿輔助區', en: 'Fill Aux' },
  'settings.dock.auxLayoutToggleTitle': { 'zh-CN': '切换独立中间栏与铺满右侧辅助区', 'zh-TW': '切換獨立中間欄與鋪滿右側輔助區', en: 'Switch between center column and full aux pane' },
  'settings.dock.auxInnerResizeAria': { 'zh-CN': '拖拽调整插件与浏览器分栏比例', 'zh-TW': '拖曳調整外掛與瀏覽器分欄比例', en: 'Drag to resize viewer and browser split' },
  'settings.dock.auxInnerResizeTitle': { 'zh-CN': '左右拖拽调整相邻分栏比例', 'zh-TW': '左右拖曳調整相鄰分欄比例', en: 'Drag horizontally to resize adjacent panes' },
  'settings.dock.auxCopyUrl': { 'zh-CN': '复制链接', 'zh-TW': '複製連結', en: 'Copy URL' },
  'settings.dock.auxExternal': { 'zh-CN': '外部浏览器', 'zh-TW': '外部瀏覽器', en: 'External' },
  'settings.dock.auxFollowing': { 'zh-CN': '已随焦点定位 · {role} {id}', 'zh-TW': '已隨焦點定位 · {role} {id}', en: 'Following {role} · {id}' },
  'settings.dock.auxUnresolved': { 'zh-CN': '未识别到当前会话 · 列表模式', 'zh-TW': '未識別到目前工作階段 · 清單模式', en: 'Session ID unavailable · List view' },
  'settings.dock.auxRoleMain': { 'zh-CN': '主会话', 'zh-TW': '主工作階段', en: 'Main' },
  'settings.dock.auxRoleSplit': { 'zh-CN': '分屏会话', 'zh-TW': '分屏工作階段', en: 'Split' },
  'settings.dock.auxRoleSideChat': { 'zh-CN': 'Side Chat', 'zh-TW': 'Side Chat', en: 'Side Chat' },
  'settings.dock.fbCopyUrl': { 'zh-CN': '复制链接', 'zh-TW': '複製連結', en: 'Copy Link' },
  'settings.dock.fbOpenExternal': { 'zh-CN': '在外部浏览器打开', 'zh-TW': '在外部瀏覽器開啟', en: 'Open External Browser' },
  'settings.dock.fbOpenPage': { 'zh-CN': '以独立页面展开', 'zh-TW': '以獨立頁面展開', en: 'Open Standalone Page' },
  'settings.dock.fbPage': { 'zh-CN': '独立页面', 'zh-TW': '獨立頁面', en: 'Standalone' },
  'settings.dock.openRightOk': { 'zh-CN': '已在右侧辅助栏定位 {role} · {id}，{copyNote}.', 'zh-TW': '已在右側輔助欄定位 {role} · {id}，{copyNote}.', en: 'Opened {role} · {id} in right sidebar; {copyNote}.' },
  'settings.dock.openRightFallback': { 'zh-CN': '右侧辅助栏未能展开，已保留悬浮详情，{copyNote}. 可用下方外部浏览器或独立页面查看.', 'zh-TW': '右側輔助欄未能展開，已保留懸浮詳情，{copyNote}. 可用下方外部瀏覽器或獨立頁面檢視.', en: 'Right sidebar failed to expand, kept floating panel; {copyNote}. Use External Browser or Standalone Page below.' },
  'settings.dock.openRightNoSession': { 'zh-CN': '未识别到当前会话，已打开看板列表，{copyNote}.', 'zh-TW': '未識別到目前工作階段，已開啟看板清單，{copyNote}.', en: 'Active session ID not resolved, opened dashboard list; {copyNote}.' },
  'settings.dock.openRightCopied': { 'zh-CN': '已复制链接', 'zh-TW': '已複製連結', en: 'link copied' },
  'settings.dock.openRightCopiedSession': { 'zh-CN': '会话链接已复制', 'zh-TW': '工作階段連結已複製', en: 'session link copied' },
  'settings.dock.openRightCopiedList': { 'zh-CN': '看板链接已复制', 'zh-TW': '看板連結已複製', en: 'dashboard link copied' },
  'settings.dock.openRightCopyFail': { 'zh-CN': '链接复制失败，请手动复制', 'zh-TW': '連結複製失敗，請手動複製', en: 'copy failed, please copy manually below' },
  'settings.dock.openRightManualCopyOk': { 'zh-CN': '会话链接已复制 · {url}', 'zh-TW': '工作階段連結已複製 · {url}', en: 'Session link copied · {url}' },
  'settings.dock.openRightManualListCopyOk': { 'zh-CN': '看板链接已复制 · {url}', 'zh-TW': '看板連結已複製 · {url}', en: 'Dashboard link copied · {url}' },
  'settings.dock.openRightManualCopyFail': { 'zh-CN': '链接复制失败：{url}', 'zh-TW': '連結複製失敗：{url}', en: 'Copy failed: {url}' },
  'settings.dock.openStandaloneNotReady': { 'zh-CN': '独立看板服务未就绪，无法打开外部浏览器.', 'zh-TW': '獨立看板服務未就緒，無法開啟外部瀏覽器.', en: 'Standalone dashboard service not ready; cannot open browser.' },
  'settings.dock.openStandaloneSessionOk': { 'zh-CN': '已在外部浏览器打开当前会话 · {id}', 'zh-TW': '已在外部瀏覽器開啟目前工作階段 · {id}', en: 'Opened current session in external browser · {id}' },
  'settings.dock.openStandaloneListOk': { 'zh-CN': '未识别到当前会话，已在外部浏览器打开看板列表.', 'zh-TW': '未識別到目前工作階段，已在外部瀏覽器開啟看板清單.', en: 'Session ID unavailable; opened dashboard list in external browser.' },
  'settings.dock.wakeAria': { 'zh-CN': '唤醒插件菜单与设置', 'zh-TW': '喚醒外掛選單與設定', en: 'Open extension menu and settings' },
  'settings.dock.wakeTitle': { 'zh-CN': '顶栏已隐藏 · 点击打开快捷菜单或恢复显示', 'zh-TW': '頂欄已隱藏 · 點擊開啟捷徑選單或恢復顯示', en: 'Topbar hidden · Click to open menu or restore' },
  'settings.quickSettings': { 'zh-CN': '配置', 'zh-TW': '設定', en: 'Settings' },
  'settings.backToSession': { 'zh-CN': '‹ 返回会话', 'zh-TW': '‹ 返回會話', en: '‹ Back to Session' },
  'settings.nav.appearance': { 'zh-CN': '外观与停靠', 'zh-TW': '外觀與停靠', en: 'Appearance & Dock' },
  'settings.nav.accounts': { 'zh-CN': '账号切号', 'zh-TW': '帳號切號', en: 'Accounts' },
  'settings.nav.models': { 'zh-CN': '模型设置', 'zh-TW': '模型設定', en: 'Model Settings' },
  'settings.nav.preset': { 'zh-CN': '推荐配置', 'zh-TW': '推薦配置', en: 'Presets' },
  'settings.nav.rehydrate': { 'zh-CN': '压缩与恢复', 'zh-TW': '壓縮與恢復', en: 'Rehydrate' },
  'settings.nav.proxy': { 'zh-CN': '免 TUN 代理', 'zh-TW': '免 TUN 代理', en: 'Proxy' },
  'settings.nav.palette': { 'zh-CN': '主题调色', 'zh-TW': '佈景調色', en: 'Palette' },
  'settings.nav.update': { 'zh-CN': '版本通道', 'zh-TW': '版本通道', en: 'Updates' },
  'badge.compactQuotaTip': { 'zh-CN': '模型剩余额度看板 · 点击打开', 'zh-TW': '模型剩餘額度看板 · 點擊開啟', en: 'Model Quota Dashboard · Click to open' },
  'badge.compactContextTip': { 'zh-CN': '会话上下文看板 · 点击打开', 'zh-TW': '會話上下文看板 · 點擊開啟', en: 'Context Dashboard · Click to open' },
  'badge.compactOverflowTip': { 'zh-CN': '插件快捷功能与设置 · 点击打开', 'zh-TW': '外掛捷徑功能與設定 · 點擊開啟', en: 'Plugin Menu & Settings · Click to open' },
  'settings.quotaBadgeMode.label': { 'zh-CN': '顶栏额度窗口', 'zh-TW': '頂欄額度視窗', en: 'Topbar quota window' },
  'settings.quotaBadgeMode.desc': { 'zh-CN': '左键切换额度窗口，右键或 Alt 加点击打开额度面板.', 'zh-TW': '左鍵切換額度視窗，右鍵或 Alt 加點擊開啟額度面板.', en: 'Click to cycle quota windows. Right-click or Alt-click to open the quota panel.' },
  'settings.quotaBadgeMode.auto': { 'zh-CN': '自动最紧缩', 'zh-TW': '自動最緊縮', en: 'Auto Tightest' },
  'settings.quotaBadgeMode.5h': { 'zh-CN': '5H 窗口', 'zh-TW': '5H 視窗', en: '5H Window' },
  'settings.quotaBadgeMode.weekly': { 'zh-CN': '7D 窗口', 'zh-TW': '7D 視窗', en: '7D Window' },
  'settings.quotaBadgeMode.both': { 'zh-CN': '5H 与 7D 双显', 'zh-TW': '5H 與 7D 雙顯', en: 'Dual 5H and 7D' },
  'settings.speedMode.label': { 'zh-CN': '速度统计口径', 'zh-TW': '速度統計口徑', en: 'Speed metric' },
  'settings.speedMode.desc': { 'zh-CN': '切换顶栏、详情卡片与每轮尾部微标的生成速度口径，纯流式扣除首字延迟，端到端包含首字等待.', 'zh-TW': '切換頂欄、詳情卡片與每輪尾部微標的生成速度口徑，純串流扣除首字延遲，端到端包含首字等待.', en: 'Switch speed metric across topbar, detail card, and turn footer; pure stream excludes TTFT while end-to-end includes TTFT.' },
  'settings.speedMode.stream': { 'zh-CN': '纯流式', 'zh-TW': '純串流', en: 'Stream' },
  'settings.speedMode.e2e': { 'zh-CN': '端到端', 'zh-TW': '端到端', en: 'End-to-End' },
  'settings.langAndPalette.label': { 'zh-CN': '面板语言与主题调色', 'zh-TW': '面板語言與佈景調色', en: 'Panel Language & Palette' },
  'settings.palette.label': { 'zh-CN': '主题配色与外观定制', 'zh-TW': '主題配色與外觀自訂', en: 'Theme colors & appearance' },
  'settings.palette.desc': { 'zh-CN': '打开调色面板调整主色调、面板明暗与图表色阶.', 'zh-TW': '開啟調色面板調整主色調、面板明暗與圖表色階.', en: 'Open the palette to tune accent color, panel tone and chart scale.' },
  'settings.palette.openBtn': { 'zh-CN': '调色与外观', 'zh-TW': '調色與外觀', en: 'Colors & Theme' },
  'settings.aboutUpdate.title': { 'zh-CN': '版本更新与项目链接', 'zh-TW': '版本更新與專案連結', en: 'Updates & Project Links' },
  'settings.aboutUpdate.channelTitle': { 'zh-CN': '版本更新通道与设置', 'zh-TW': '版本更新通道與設定', en: 'Update Channel & Preferences' },
  'settings.aboutUpdate.checkBtn': { 'zh-CN': '检查插件更新', 'zh-TW': '檢查外掛更新', en: 'Check Updates' },
  'settings.aboutUpdate.githubBtn': { 'zh-CN': '打开 GitHub 仓库', 'zh-TW': '開啟 GitHub 儲存庫', en: 'GitHub Repo' },
  'quota.modeTag.auto': { 'zh-CN': '自动最紧缩', 'zh-TW': '自動最緊縮', en: 'Auto Tightest' },
  'quota.modeTag.5h': { 'zh-CN': '固定 5h', 'zh-TW': '固定 5h', en: 'Fixed 5h' },
  'quota.modeTag.weekly': { 'zh-CN': '固定周额度', 'zh-TW': '固定週額度', en: 'Fixed Weekly' },
  'quota.modeTag.both': { 'zh-CN': '5h + 7d 双显', 'zh-TW': '5h + 7d 雙顯', en: 'Dual 5h + 7d' },
  'badge.speedWaitTitle': { 'zh-CN': '正在等待模型首字响应 · 已等待 {elapsed}', 'zh-TW': '正在等待模型首字回應 · 已等待 {elapsed}', en: 'Waiting for first token · {elapsed}' },
  'cp.title': { 'zh-CN': '颜色选取器', 'zh-TW': '顏色選擇器', en: 'Color Picker' },
  'cp.eyedropper': { 'zh-CN': '取色', 'zh-TW': '滴管取色', en: 'Pick' },
  'cp.moreFormats': { 'zh-CN': '更多格式 (RGB / HSL)', 'zh-TW': '更多格式 (RGB / HSL)', en: 'More formats (RGB / HSL)' },
  'cp.hint': { 'zh-CN': '支持直接输入或粘贴 HEX 色值', 'zh-TW': '支援直接輸入或貼上 HEX 色碼', en: 'Type or paste a HEX color value' },
  'cp.followTheme': { 'zh-CN': '跟随主题', 'zh-TW': '跟隨佈景主題', en: 'Follow Theme' },
  'colors.btn.restore': { 'zh-CN': '恢复', 'zh-TW': '還原', en: 'Reset' },
  'colors.btn.preset': { 'zh-CN': '预设', 'zh-TW': '預設', en: 'Preset' },
  'colors.btn.restorePreset': { 'zh-CN': '恢复预设', 'zh-TW': '還原預設', en: 'Reset Preset' },
  'colors.btn.restoreDefault': { 'zh-CN': '恢复默认', 'zh-TW': '還原預設', en: 'Default' },
  'theme.light': { 'zh-CN': '浅色', 'zh-TW': '淺色', en: 'Light' },
  'theme.dark': { 'zh-CN': '深色', 'zh-TW': '深色', en: 'Dark' },
  'theme.autoTitle': { 'zh-CN': '当前主题：跟随宿主 ({mode})\n点击切换为：浅色模式', 'zh-TW': '目前主題：跟隨宿主 ({mode})\n點擊切換為：淺色模式', en: 'Theme: Follow IDE ({mode})\nClick to switch to Light' },
  'theme.lightTitle': { 'zh-CN': '当前主题：浅色模式 (固定)\n点击切换为：深色模式', 'zh-TW': '目前主題：淺色模式 (固定)\n點擊切換為：深色模式', en: 'Theme: Light (Fixed)\nClick to switch to Dark' },
  'theme.darkTitle': { 'zh-CN': '当前主题：深色模式 (固定)\n点击切换为：跟随宿主', 'zh-TW': '目前主題：深色模式 (固定)\n點擊切換為：跟隨宿主', en: 'Theme: Dark (Fixed)\nClick to switch to Follow IDE' },

  'cost.streamingEst': { 'zh-CN': '生成中暂估', 'zh-TW': '生成中暫估', en: 'Streaming est.' },
  'cost.returnedEst': { 'zh-CN': '按已返回用量估算', 'zh-TW': '依已回應用量估算', en: 'Based on returned usage' },
  'cost.latestTurn': { 'zh-CN': '最近调用 {val} · {label}', 'zh-TW': '最近呼叫 {val} · {label}', en: 'Latest turn {val} · {label}' },
  'cost.unpriced': { 'zh-CN': '最近调用：模型费率未收录', 'zh-TW': '最近呼叫：模型費率未收錄', en: 'Latest turn: unpriced model' },
  'cost.latestDash': { 'zh-CN': '最近调用估值：—', 'zh-TW': '最近呼叫估值：—', en: 'Latest turn: —' },
  'cost.sessionTotal': { 'zh-CN': '当前会话合计约 ${val}', 'zh-TW': '目前工作階段合計約 ${val}', en: 'Session total ≈ ${val}' },
  'cost.sessionReferenceTip': { 'zh-CN': '未收录费率的用量按 Gemini 3.8 Flash 参考价估算', 'zh-TW': '未收錄費率的用量按 Gemini 3.8 Flash 參考價估算', en: 'Usage without a listed rate is estimated at Gemini 3.8 Flash reference prices' },
  'cost.modelTip': { 'zh-CN': '模型：{model}\n输入：{input} tok\n缓存：{cache} tok\n输出：{output} tok\n参考金额：${cost}', 'zh-TW': '模型：{model}\n輸入：{input} tok\n快取：{cache} tok\n輸出：{output} tok\n參考金額：${cost}', en: 'Model: {model}\nInput: {input} tok\nCache: {cache} tok\nOutput: {output} tok\nEst. cost: ${cost}' },
  'cost.unpricedTip': { 'zh-CN': '模型：{model}（公开费率未收录）', 'zh-TW': '模型：{model}（公開費率未收錄）', en: 'Model: {model} (public rate unavailable)' },
  'cost.missingModel': { 'zh-CN': '缺少模型信息', 'zh-TW': '缺少模型資訊', en: 'Missing model info' },

  'mod.readFail': { 'zh-CN': '读取失败', 'zh-TW': '讀取失敗', en: 'Read Failed' },
  'mod.readErr': { 'zh-CN': '读取异常', 'zh-TW': '讀取異常', en: 'Read Error' },
  'mod.processing': { 'zh-CN': '正在处理…', 'zh-TW': '正在處理…', en: 'Processing…' },
  'mod.zh.failDetect': { 'zh-CN': '检测汉化状态失败: {err}', 'zh-TW': '偵測中文化狀態失敗: {err}', en: 'Failed to detect client language status: {err}' },
  'mod.zh.errDetect': { 'zh-CN': '检测汉化状态异常: {err}', 'zh-TW': '偵測中文化狀態異常: {err}', en: 'Error detecting client language status: {err}' },
  'mod.zh.badgeRestartEn': { 'zh-CN': '待重启应用英语', 'zh-TW': '待重啟套用英語', en: 'Restart to apply English' },
  'mod.zh.badgeOffReady': { 'zh-CN': '当前是英语客户端', 'zh-TW': '目前為英語用戶端', en: 'English client active' },
  'mod.zh.badgeNotInstalled': { 'zh-CN': '当前是英语客户端', 'zh-TW': '目前為英語用戶端', en: 'English client active' },
  'mod.zh.badgeActive': { 'zh-CN': '当前是中文客户端', 'zh-TW': '目前為中文用戶端', en: 'Chinese client active' },
  'mod.zh.badgeNotInjected': { 'zh-CN': '磁盘未注入', 'zh-TW': '磁碟未注入', en: 'Not injected on disk' },
  'mod.zh.badgePendingRestart': { 'zh-CN': '待重启应用中文', 'zh-TW': '待重啟套用中文', en: 'Restart to apply Chinese' },
  'mod.zh.descRestartEn': { 'zh-CN': '已选择英语待应用，完全退出并重新打开 Antigravity 客户端后生效.', 'zh-TW': '已選擇英語待套用，完全結束並重新開啟 Antigravity 用戶端後生效.', en: 'English target saved as pending; quit and reopen Antigravity to apply.' },
  'mod.zh.descOffReady': { 'zh-CN': '当前是英语客户端，磁盘已具备简体中文资源与配置门禁，切换为简体中文并重启即可生效.', 'zh-TW': '目前為英語用戶端，磁碟已具備簡體中文資源與設定門禁，切換為簡體中文並重啟即可生效.', en: 'English client is active. Chinese localization resources are ready on disk; switch to Chinese and restart to apply.' },
  'mod.zh.descOffNotInstalled': { 'zh-CN': '当前是英语客户端，客户端汉化未安装.', 'zh-TW': '目前為英語用戶端，用戶端中文化未安裝.', en: 'English client is active. Client localization is not installed.' },
  'mod.zh.descActive': { 'zh-CN': '当前是中文客户端，侧边栏与核心菜单已应用中文界面.', 'zh-TW': '目前為中文用戶端，側邊欄與核心選單已套用中文介面.', en: 'Chinese client is active.' },
  'mod.zh.descNeedInject': { 'zh-CN': '配置已开启简体中文，但当前磁盘 ASAR 未注入汉化资源；需退出客户端后通过命令行运行 node cli.js chinese:enable 完成注入.', 'zh-TW': '設定已開啟簡體中文，但目前磁碟 ASAR 未注入中文化資源；需結束用戶端後執行 node cli.js chinese:enable 完成注入.', en: 'Chinese is enabled in config, but ASAR lacks localization injection. Quit Antigravity and run node cli.js chinese:enable.' },
  'mod.zh.descPendingRestart': { 'zh-CN': '已选择简体中文待应用，完全退出并重新打开 Antigravity 客户端后生效.', 'zh-TW': '已選擇簡體中文待套用，完全結束並重新開啟 Antigravity 用戶端後生效.', en: 'Chinese target saved as pending; quit and reopen Antigravity to apply.' },
  'mod.zh.descPartialInject': { 'zh-CN': '磁盘 ASAR 仅包含部分汉化代码但资源或门禁不完整（{reason}）；请完全退出 Antigravity 后，在安装包目录运行 install.bat（macOS/Linux 执行 node cli.js chinese:enable）补装.', 'zh-TW': '磁碟 ASAR 僅包含部分漢化程式碼但資源或門禁不完整（{reason}）；請完全結束 Antigravity 後，在安裝包目錄執行 install.bat（macOS/Linux 執行 node cli.js chinese:enable）補裝.', en: 'Localization module in app.asar is incomplete ({reason}). Fully quit Antigravity and run install.bat (or node cli.js chinese:enable on macOS/Linux) from the package directory.' },
  'mod.zh.savedEnableRestart': { 'zh-CN': '✓ 已开启客户端简体中文并保存配置，完全退出并重启 Antigravity 后生效.', 'zh-TW': '✓ 已開啟用戶端簡體中文並儲存設定，完全結束並重啟 Antigravity 後生效.', en: '✓ Simplified Chinese saved; quit and restart Antigravity to apply.' },
  'mod.zh.savedDisableRestart': { 'zh-CN': '✓ 已切换为官方英文并保存配置，完全退出并重启 Antigravity 后恢复英文.', 'zh-TW': '✓ 已切換為官方英文並儲存設定，完全結束並重啟 Antigravity 後恢復英文.', en: '✓ Native English saved; quit and restart Antigravity to restore English.' },
  'mod.zh.btnDisable': { 'zh-CN': '应用并重启', 'zh-TW': '套用並重啟', en: 'Apply & Restart' },
  'mod.zh.btnEnable': { 'zh-CN': '应用并重启', 'zh-TW': '套用並重啟', en: 'Apply & Restart' },
  'settings.clientLang.applyRestart': { 'zh-CN': '应用并重启', 'zh-TW': '套用並重啟', en: 'Apply & Restart' },
  'mod.zh.submitting': { 'zh-CN': '正在提交客户端语言配置…', 'zh-TW': '正在提交用戶端語言設定…', en: 'Saving client language…' },
  'mod.zh.readbackMismatch': { 'zh-CN': '写入后读回语言与所选目标不一致，请重试', 'zh-TW': '寫入後讀回語言與所選目標不一致，請重試', en: 'Saved client language mismatch on readback; please retry' },
  'mod.zh.toggleFail': { 'zh-CN': '切换客户端语言失败', 'zh-TW': '切換用戶端語言失敗', en: 'Failed to switch client language' },
  'mod.proxy.failDetect': { 'zh-CN': '检测免 TUN 代理状态失败: {err}', 'zh-TW': '偵測免 TUN 代理狀態失敗: {err}', en: 'Failed to detect proxy status: {err}' },
  'mod.proxy.errDetect': { 'zh-CN': '检测免 TUN 代理状态异常: {err}', 'zh-TW': '偵測免 TUN 代理狀態異常: {err}', en: 'Error detecting proxy status: {err}' },
  'mod.proxy.badgeOk': { 'zh-CN': '直连已配置', 'zh-TW': '直連已設定', en: 'Configured' },
  'mod.proxy.badgeNotInjected': { 'zh-CN': '磁盘未注入', 'zh-TW': '磁碟未注入', en: 'Not Injected' },
  'mod.proxy.badgeOff': { 'zh-CN': '未启用', 'zh-TW': '未啟用', en: 'Disabled' },
  'mod.proxy.descOn': { 'zh-CN': '已启用本地网络直连 · 代理 {url}. 模型请求连通性待实际在线对话验证，未验证前不代表公网直连必定成功', 'zh-TW': '已啟用本機網路直連 · 代理 {url}. 模型請求連通性待實際線上對話驗證', en: 'Local proxy enabled ({url}). Connectivity should be verified with a live chat request.' },
  'mod.proxy.descNeedInject': { 'zh-CN': '配置已开启代理，但当前磁盘 ASAR 未注入代理拦截逻辑. 需退出客户端后通过命令行运行 node cli.js proxy:enable 完成注入', 'zh-TW': '設定已開啟代理，但目前磁碟 ASAR 未注入代理攔截邏輯. 需結束用戶端後執行 node cli.js proxy:enable 完成注入', en: 'Proxy enabled in config, but ASAR lacks proxy hook. Quit Antigravity and run: node cli.js proxy:enable' },
  'mod.proxy.descPartialInject': { 'zh-CN': '磁盘 ASAR 代理拦截组件不完整（{reason}）. 请完全退出 Antigravity 后，在安装包目录运行 install.bat（macOS/Linux 执行 node cli.js proxy:enable）补装', 'zh-TW': '磁碟 ASAR 代理攔截元件不完整（{reason}）. 請完全結束 Antigravity 後，在安裝包目錄執行 install.bat（macOS/Linux 執行 node cli.js proxy:enable）補裝', en: 'Proxy hook in app.asar is incomplete ({reason}). Fully quit Antigravity and run install.bat (or node cli.js proxy:enable on macOS/Linux) from the package directory.' },
  'mod.proxy.descOff': { 'zh-CN': '未启用本地网络直连，网络请求跟随系统默认或 TUN 设置', 'zh-TW': '未啟用本機網路直連，網路請求跟隨系統預設或 TUN 設定', en: 'Local proxy disabled; requests follow system/TUN settings.' },
  'mod.proxy.btnDisable': { 'zh-CN': '关闭免 TUN 直连', 'zh-TW': '關閉免 TUN 直連', en: 'Disable Local Proxy' },
  'mod.proxy.btnEnable': { 'zh-CN': '开启免 TUN 直连', 'zh-TW': '開啟免 TUN 直連', en: 'Enable Local Proxy' },
  'mod.proxy.switch': { 'zh-CN': '免 TUN 直连', 'zh-TW': '免 TUN 直連', en: 'Local proxy without TUN' },
  'mod.proxy.btnSave': { 'zh-CN': '保存代理设置', 'zh-TW': '儲存代理設定', en: 'Save Proxy Config' },
  'mod.proxy.btnSaving': { 'zh-CN': '正在保存…', 'zh-TW': '正在儲存…', en: 'Saving…' },
  'mod.proxy.badgePendingRestart': { 'zh-CN': '已配置 · 待重启生效', 'zh-TW': '已設定 · 待重啟生效', en: 'Saved · Restart Needed' },
  'mod.proxy.badgeActive': { 'zh-CN': '运行中已生效', 'zh-TW': '執行中已生效', en: 'Active in Runtime' },
  'mod.proxy.badgePendingOff': { 'zh-CN': '已关闭 · 待重启', 'zh-TW': '已關閉 · 待重啟', en: 'Disabled · Restart Needed' },
  'mod.proxy.descPendingRestart': { 'zh-CN': '已保存免 TUN 直连 · 代理 {url}. 完全退出并重启 Antigravity 客户端后在运行时生效 · 模型请求连通性待真实在线对话验证', 'zh-TW': '已儲存免 TUN 直連 · 代理 {url}. 完全結束並重啟 Antigravity 用戶端後在執行時生效 · 模型請求連通性待真實線上對話驗證', en: 'Local proxy saved ({url}). Quit and reopen Antigravity to activate; model connectivity requires a live chat request.' },
  'mod.proxy.descActive': { 'zh-CN': '免 TUN 直连已在运行时生效 · 代理 {url}. 如更改地址请保存并重启客户端 · 模型请求连通性待真实在线对话验证', 'zh-TW': '免 TUN 直連已在執行時生效 · 代理 {url}. 如變更位址請儲存並重啟用戶端 · 模型請求連通性待真實線上對話驗證', en: 'Local proxy is active in runtime ({url}). Save and restart client after address changes; model connectivity requires a live chat request.' },
  'mod.proxy.descPendingOff': { 'zh-CN': '配置已关闭，当前窗口仍沿用启动时的旧代理 · {url}. 重启客户端后将停止使用', 'zh-TW': '設定已關閉，目前視窗仍沿用啟動時的舊代理 · {url}. 重啟用戶端後將停止使用', en: 'Proxy disabled in config; previous proxy ({url}) stays active until client restart.' },
  'mod.proxy.savedPendingRestart': { 'zh-CN': '✓ 代理配置已保存（{url}），请重启 Antigravity 客户端后生效.', 'zh-TW': '✓ 代理設定已儲存（{url}），請重啟 Antigravity 用戶端後生效.', en: '✓ Proxy config saved ({url}). Restart Antigravity client to take effect.' },
  'mod.proxy.savedAlreadyActive': { 'zh-CN': '✓ 当前代理配置已写入并处于运行生效状态（{url}），无需重复重启.', 'zh-TW': '✓ 目前代理設定已寫入並處於執行生效狀態（{url}），無需重複重啟.', en: '✓ Proxy config saved and already active ({url}); no restart needed.' },
  'mod.proxy.disabledPendingRestart': { 'zh-CN': '✓ 免 TUN 直连已关闭并保存，完全退出重启客户端后停止使用旧代理.', 'zh-TW': '✓ 免 TUN 直連已關閉並儲存，完全結束重啟用戶端後停止使用舊代理.', en: '✓ Local proxy disabled and saved; restart Antigravity to stop using the old proxy.' },
  'mod.proxy.disabledSaved': { 'zh-CN': '✓ 免 TUN 直连已关闭并保存.', 'zh-TW': '✓ 免 TUN 直連已關閉並儲存.', en: '✓ Local proxy disabled and saved.' },
  'mod.proxy.testing': { 'zh-CN': '正在测试…', 'zh-TW': '正在測試…', en: 'Testing…' },
  'mod.proxy.testingDetail': { 'zh-CN': '正在发起本地与网络连通性测试…', 'zh-TW': '正在發起本機與網路連通性測試…', en: 'Testing local port and internet reachability…' },

  'models.list.currentTag': { 'zh-CN': '当前', 'zh-TW': '目前', en: 'Current' },
  'models.list.quotaPrefix': { 'zh-CN': '余量', 'zh-TW': '餘量', en: 'Quota' },
  'models.list.conflictPill': { 'zh-CN': '多档位冲突', 'zh-TW': '多檔位衝突', en: 'Conflict' },
  'models.card.savedConflict': { 'zh-CN': '多档位冲突（请统一）', 'zh-TW': '多檔位衝突（請統一）', en: 'Conflict (pick one)' },
  'models.card.savedCustom': { 'zh-CN': '自定义 {val}', 'zh-TW': '自訂 {val}', en: 'Custom {val}' },
  'models.card.savedShortCustom': { 'zh-CN': '自定义', 'zh-TW': '自訂', en: 'Custom' },
  'models.card.clientFollowing': { 'zh-CN': '跟随模型', 'zh-TW': '跟隨模型', en: 'Follow Model' },
  'models.card.clientDefault': { 'zh-CN': '默认（未修改）', 'zh-TW': '預設（未修改）', en: 'Default (Original)' },
  'models.card.preRestart': { 'zh-CN': '重启前已观测：{val}', 'zh-TW': '重啟前已觀測：{val}', en: 'Before restart: {val}' },
  'models.card.serviceLimit': { 'zh-CN': '服务端报错上限：{val}', 'zh-TW': '伺服器端報錯上限：{val}', en: 'Server error limit: {val}' },
  'models.card.hintDynamic': { 'zh-CN': '已应用跟随模型；正在使用的模型实际预算需由对话请求确认.', 'zh-TW': '已套用跟隨模型；正在使用的模型實際預算需由對話請求確認.', en: 'Follow Model is active; exact per-model budget is confirmed during live chat.' },
  'models.card.hintSavedDiff': { 'zh-CN': '已保存目标（{saved}）与客户端当前配置（{client}）不同；点击下方「保存并应用」写入客户端.', 'zh-TW': '已儲存目標（{saved}）與用戶端目前設定（{client}）不同；點擊下方「儲存並套用」寫入用戶端.', en: 'Saved target ({saved}) differs from client active ({client}); click "Save & Apply" to update.' },
  'models.card.hintRestartWait': { 'zh-CN': '新设置已写入客户端，重启后生效，目前对话仍使用旧设置.', 'zh-TW': '新設定已寫入用戶端，重啟後生效，目前對話仍使用舊設定.', en: 'New setting written to client; restart required before new chats use it.' },
  'models.card.speedLine': { 'zh-CN': '{effort}：中位 {tps} tok/s · {n} 条', 'zh-TW': '{effort}：中位 {tps} tok/s · {n} 筆', en: '{effort}: median {tps} tok/s · {n}' },
  'models.card.defaultEffort': { 'zh-CN': '标准', 'zh-TW': '標準', en: 'Standard' },
  'models.mismatch': { 'zh-CN': '客户端重启后读到的配置（{actual}）与目标不一致，请重新应用.', 'zh-TW': '用戶端重啟後讀到的設定（{actual}）與目標不一致，請重新套用.', en: 'Client loaded ({actual}) after restart, which differs from target. Please reapply.' },
  'models.meta.modeLine': { 'zh-CN': '配置 {cfg} / 实测 {obs}', 'zh-TW': '設定 {cfg} / 實測 {obs}', en: 'Config {cfg} / Observed {obs}' },
  'models.meta.unobserved': { 'zh-CN': '未观测', 'zh-TW': '未觀測', en: 'Unobserved' },
  'models.meta.backupOk': { 'zh-CN': '已备份完整', 'zh-TW': '已備份完整', en: 'Backed up' },
  'models.meta.backupNone': { 'zh-CN': '无（未修改原版）', 'zh-TW': '無（未修改原版）', en: 'None (original)' },
  'models.copyOk': { 'zh-CN': '已复制链接', 'zh-TW': '已複製連結', en: 'Link copied' },
  'models.linkOpened': { 'zh-CN': '已在系统默认浏览器中打开原作者帖子', 'zh-TW': '已在系統預設瀏覽器中開啟原作者文章', en: 'Opened original author post in default browser' },
  'models.linkCopyFallback': { 'zh-CN': '无法直接唤起外部浏览器，原作者帖子链接已复制到剪贴板，可直接在浏览器粘贴访问.', 'zh-TW': '無法直接開啟外部瀏覽器，原作者文章連結已複製到剪貼簿，可直接在瀏覽器貼上存取.', en: 'Could not launch browser; author post URL copied to clipboard.' },
  'models.copyFail': { 'zh-CN': '无法自动打开，请手动复制：{url}', 'zh-TW': '無法自動開啟，請手動複製：{url}', en: 'Could not open automatically. URL: {url}' },
  'models.validation.dynamicDesc': { 'zh-CN': '跟随模型：所有模型使用同一种方式，每个模型按自己支持的长度分配，实际预算可能不同.', 'zh-TW': '跟隨模型：所有模型使用同一種方式，每個模型依自身支援的長度分配，實際預算可能不同.', en: 'Follow Model: each model uses its own supported limit; active budgets may differ.' },
  'models.validation.defaultDesc': { 'zh-CN': '默认：使用客户端原本的长度.', 'zh-TW': '預設：使用用戶端原本的長度.', en: 'Default: uses the native client limit.' },
  'models.validation.outOfRange': { 'zh-CN': '超出可设置范围（{min} – {max}）', 'zh-TW': '超出可設定範圍（{min} – {max}）', en: 'Out of allowed range ({min} – {max})' },
  'models.validation.tooSmall': { 'zh-CN': '设置值 {val} 偏小，可能很快触发上下文压缩.', 'zh-TW': '設定值 {val} 偏小，可能很快觸發上下文壓縮.', en: 'Value {val} is small and may trigger early compression.' },
  'models.validation.aboveService': { 'zh-CN': '高于最近一次服务端报错上限（{val}）.', 'zh-TW': '高於最近一次伺服器端報錯上限（{val}）.', en: 'Above recent server error limit ({val}).' },
  'models.card.observedWaitRestart': { 'zh-CN': '重启后尚未观测，发一条消息后更新', 'zh-TW': '重啟後尚未觀測，發送一則訊息後更新', en: 'Not observed after restart; send a message to update' },
  'models.card.observedTitle': { 'zh-CN': '实际分配预算：{val} tokens', 'zh-TW': '實際分配預算：{val} tokens', en: 'Allocated budget: {val} tokens' },
  'models.card.preRestartTitle': { 'zh-CN': '重启前预算：{val} tokens', 'zh-TW': '重啟前預算：{val} tokens', en: 'Budget before restart: {val} tokens' },
  'models.card.serviceLimitTitle': { 'zh-CN': '服务端报错上限：{val} tokens', 'zh-TW': '伺服器端報錯上限：{val} tokens', en: 'Server error limit: {val} tokens' },
  'models.card.speedLineText': { 'zh-CN': '{prefix}{tps} tokens/秒 · 近 {count} 次中位数{low}{ts}', 'zh-TW': '{prefix}{tps} tokens/秒 · 近 {count} 次中位數{low}{ts}', en: '{prefix}{tps} tok/s · median of {count}{low}{ts}' },
  'models.card.lowSampleParen': { 'zh-CN': '（样本少）', 'zh-TW': '（樣本少）', en: ' (low n)' },
  'models.card.hintDiffClient': { 'zh-CN': '与客户端当前使用的长度不同. 应用后，所有模型都会改用这个长度.', 'zh-TW': '與用戶端目前使用的長度不同. 套用後，所有模型都會改用此長度.', en: 'Differs from current client setting. Applying will update all models.' },
  'models.card.hintBelowSet': { 'zh-CN': '实际分配低于设置值，可能受模型或服务端限制.', 'zh-TW': '實際分配低於設定值，可能受模型或伺服器端限制.', en: 'Allocated budget is lower than configured; may be capped by model or server.' },
  'models.conflict.useThis': { 'zh-CN': '用这个', 'zh-TW': '用這個', en: 'Use this' },
  'models.conflict.orCustom': { 'zh-CN': '或重新设定一个统一值', 'zh-TW': '或重新設定一個統一值', en: 'Or set a unified value' },
  'models.conflict.selfSet': { 'zh-CN': '自己设置', 'zh-TW': '自行設定', en: 'Set manually' },
  'models.dropdown.empty': { 'zh-CN': '暂无已知模型', 'zh-TW': '暫無已知模型', en: 'No models yet' },

  'speed.unitSec': { 'zh-CN': '{val} 秒', 'zh-TW': '{val} 秒', en: '{val} s' },
  'speed.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'speed.originProbe': { 'zh-CN': '主动测试', 'zh-TW': '主動測試', en: 'Probe' },
  'speed.tip.samples': { 'zh-CN': '样本数：{n}{low}', 'zh-TW': '樣本數：{n}{low}', en: 'Samples: {n}{low}' },
  'speed.tip.timeRange': { 'zh-CN': '时间范围：{range}', 'zh-TW': '時間範圍：{range}', en: 'Range: {range}' },
  'speed.tip.medOut': { 'zh-CN': '输出 tokens 中位数：{val}', 'zh-TW': '輸出 tokens 中位數：{val}', en: 'Median output tokens: {val}' },
  'speed.tip.medIn': { 'zh-CN': '输入 tokens 中位数：{val}', 'zh-TW': '輸入 tokens 中位數：{val}', en: 'Median input tokens: {val}' },
  'speed.tip.time': { 'zh-CN': '时间：{val}', 'zh-TW': '時間：{val}', en: 'Time: {val}' },
  'speed.tip.output': { 'zh-CN': '输出：{val} tokens', 'zh-TW': '輸出：{val} tokens', en: 'Output: {val} tokens' },
  'speed.tip.ttft': { 'zh-CN': '首字延迟：{val}', 'zh-TW': '首字延遲：{val}', en: 'TTFT: {val}' },
  'speed.tip.origin': { 'zh-CN': '来源：{val}', 'zh-TW': '來源：{val}', en: 'Source: {val}' },
  'speed.tip.tpsLine': { 'zh-CN': '#{idx} · {tps} tokens/秒', 'zh-TW': '#{idx} · {tps} tokens/秒', en: '#{idx} · {tps} tok/s' },

  'tip.title.normal': { 'zh-CN': '上下文窗口：', 'zh-TW': 'Context 視窗：', en: 'Context window:' },
  'tip.title.stale': { 'zh-CN': '上下文窗口（数据过期）：', 'zh-TW': '上下文視窗（資料過期）：', en: 'Context window (stale):' },
  'tip.title.high90': { 'zh-CN': '上下文窗口（高占用告警）：', 'zh-TW': '上下文視窗（高佔用警示）：', en: 'Context window (high usage):' },
  'tip.title.high75': { 'zh-CN': '上下文窗口（占用偏高）：', 'zh-TW': '上下文視窗（佔用偏高）：', en: 'Context window (elevated):' },
  'tip.title.est': { 'zh-CN': '上下文窗口（本地估算）：', 'zh-TW': '上下文視窗（本機估算）：', en: 'Context window (local est.):' },
  'tip.title.compacting': { 'zh-CN': '上下文窗口（正在压缩…）：', 'zh-TW': '上下文視窗（正在壓縮…）：', en: 'Context window (compacting…):' },
  'tip.title.compacted': { 'zh-CN': '上下文窗口（已压缩 · 预估）：', 'zh-TW': '上下文視窗（已壓縮 · 預估）：', en: 'Context window (compacted · est.):' },
  'tip.pct.compacting': { 'zh-CN': '正在生成压缩摘要，完成后自动更新', 'zh-TW': '正在產生壓縮摘要，完成後自動更新', en: 'Generating summary; updating shortly' },
  'tip.pct.compacted': { 'zh-CN': '约 {used}% 已用（剩余约 {rem}% · 已压缩）', 'zh-TW': '約 {used}% 已用（剩餘約 {rem}% · 已壓縮）', en: '~{used}% used (~{rem}% left · compacted)' },
  'tip.pct.staleVal': { 'zh-CN': '{used}% 已用（剩余 {rem}% · 统计延迟）', 'zh-TW': '{used}% 已用（剩餘 {rem}% · 統計延遲）', en: '{used}% used ({rem}% left · delayed)' },
  'tip.pct.staleUnknown': { 'zh-CN': '统计读取延迟（剩余未知）', 'zh-TW': '統計讀取延遲（剩餘未知）', en: 'Stats delayed (remaining unknown)' },
  'tip.pct.high90': { 'zh-CN': '{used}% 已用（剩余 {rem}% · 接近上限）', 'zh-TW': '{used}% 已用（剩餘 {rem}% · 接近上限）', en: '{used}% used ({rem}% left · near limit)' },
  'tip.pct.high75': { 'zh-CN': '{used}% 已用（剩余 {rem}% · 占用偏高）', 'zh-TW': '{used}% 已用（剩餘 {rem}% · 佔用偏高）', en: '{used}% used ({rem}% left · elevated)' },
  'tip.pct.normal': { 'zh-CN': '{used}% 已用（剩余 {rem}%）', 'zh-TW': '{used}% 已用（剩餘 {rem}%）', en: '{used}% used ({rem}% left)' },
  'tip.pct.noBudget': { 'zh-CN': '容量未知（未返回上限）', 'zh-TW': '容量未知（未回傳上限）', en: 'Limit unknown (not returned)' },
  'tip.pct.estOnly': { 'zh-CN': '真实占比未知（仅估算）', 'zh-TW': '真實佔比未知（僅估算）', en: 'Actual % unknown (estimate only)' },
  'tip.pct.waitStats': { 'zh-CN': '等待请求统计（仅归档估算）', 'zh-TW': '等待請求統計（僅封存估算）', en: 'Waiting for stats (archive est.)' },
  'tip.pct.notReady': { 'zh-CN': '数据尚未就绪', 'zh-TW': '資料尚未就緒', en: 'Data not ready' },
  'tip.detail.usedOfBudget': { 'zh-CN': '已用 {used} token，共 {budget}{inc}', 'zh-TW': '已用 {used} token，共 {budget}{inc}', en: '{used} / {budget} tokens used{inc}' },
  'tip.detail.usedNoBudget': { 'zh-CN': '已用 {used} token，总容量未知', 'zh-TW': '已用 {used} token，總容量未知', en: '{used} tokens used, limit unknown' },
  'tip.detail.estUsed': { 'zh-CN': '已用 ≈ {used} token{budget}', 'zh-TW': '已用 ≈ {used} token{budget}', en: 'Used ≈ {used} tokens{budget}' },
  'tip.detail.estBudgetPart': { 'zh-CN': '，共 {budget}', 'zh-TW': '，共 {budget}', en: ' of {budget}' },
  'tip.detail.estNoBudgetPart': { 'zh-CN': '，总容量未知', 'zh-TW': '，總容量未知', en: ', limit unknown' },
  'tip.detail.sessionEst': { 'zh-CN': '会话估算 ≈ {low}–{high} token', 'zh-TW': '工作階段估算 ≈ {low}–{high} token', en: 'Session est. ≈ {low}–{high} tokens' },
  'tip.detail.sessionCum': { 'zh-CN': '会话累计 ≈ {low}–{high} token', 'zh-TW': '工作階段累計 ≈ {low}–{high} token', en: 'Session cumulative ≈ {low}–{high} tokens' },
  'tip.detail.waitBg': { 'zh-CN': '正在等待后台更新统计数据', 'zh-TW': '正在等待背景更新統計資料', en: 'Waiting for background stats update' },
  'tip.detail.readingSession': { 'zh-CN': '正在读取当前会话上下文用量…', 'zh-TW': '正在讀取目前對話 Context 用量…', en: 'Reading current session context usage…' },
  'tip.detail.incSuffix': { 'zh-CN': '（含未知附件）', 'zh-TW': '（含未知附件）', en: ' (incl. unknown files)' },
  'tip.detail.compacted': { 'zh-CN': '压缩后预估 ≈ {used} / {budget} token（发新消息后切换精确值）', 'zh-TW': '壓縮後預估 ≈ {used} / {budget} token（發新訊息後切換精確值）', en: 'Post-compact est. ≈ {used} / {budget} tokens (exact on next message)' },
  'tip.detail.compactedNoBudget': { 'zh-CN': '压缩后预估 ≈ {used} token（发新消息后切换精确值）', 'zh-TW': '壓縮後預估 ≈ {used} token（發新訊息後切換精確值）', en: 'Post-compact est. ≈ {used} tokens (exact on next message)' },
  'badge.noSession': { 'zh-CN': '未打开会话', 'zh-TW': '未打開對話', en: 'No active chat' },
  'badge.clickOpenCli': { 'zh-CN': ' · 点击查看或启动 CLI', 'zh-TW': ' · 點擊檢視或啟動 CLI', en: ' · Click to view or launch CLI' },
  'badge.contexts': { 'zh-CN': 'contexts', 'zh-TW': 'contexts', en: 'contexts' },
  'badge.delayed': { 'zh-CN': '统计延迟', 'zh-TW': '統計延遲', en: 'Delayed' },
  'badge.actualUnknown': { 'zh-CN': '真实量未知', 'zh-TW': '真實量未知', en: 'Actual unknown' },
  'badge.tokensTitle': { 'zh-CN': 'Token 用量一览 · 点击展开详情', 'zh-TW': 'Token 用量總覽 · 點擊展開詳細資訊', en: 'Token Usage Overview · Click to open' },
  'badge.speedCalc': { 'zh-CN': '计算中…', 'zh-TW': '計算中…', en: 'Calculating…' },
  'badge.speedHoverIdle': { 'zh-CN': ' · 待生成', 'zh-TW': ' · 待生成', en: ' · Idle' },
  'badge.speedTitleIdle': { 'zh-CN': '当前会话平均生成速度与耗时 (tok/s)', 'zh-TW': '目前工作階段平均生成速度與耗時 (tok/s)', en: 'Session average speed & latency (tok/s)' },
  'badge.speedTitleWait': { 'zh-CN': '正在等待模型返回或计算生成指标…', 'zh-TW': '正在等待模型回傳或計算生成指標…', en: 'Waiting for model response or metrics…' },
  'badge.speedTitleDetail': { 'zh-CN': '当前会话平均生成速度：{avgTps} tok/s（共 {count} 轮，累计 {totalOut} tokens / {totalDur}s）{latestPart}', 'zh-TW': '目前工作階段平均生成速度：{avgTps} tok/s（共 {count} 輪，累計 {totalOut} tokens / {totalDur}s）{latestPart}', en: 'Session average speed: {avgTps} tok/s ({count} turns, {totalOut} tokens / {totalDur}s){latestPart}' },
  'badge.speedLatestPart': { 'zh-CN': '\n最新一轮输出速度：{tps} tok/s{streaming}\n总耗时：{duration}s (首字 {ttft}s + 流式 {streamSec}s)\n本次产出：{output} tokens', 'zh-TW': '\n最新一輪輸出速度：{tps} tok/s{streaming}\n總耗時：{duration}s (首字 {ttft}s + 流式 {streamSec}s)\n本次產出：{output} tokens', en: '\nLatest turn speed: {tps} tok/s{streaming}\nTotal: {duration}s (TTFT {ttft}s + streaming {streamSec}s)\nOutput: {output} tokens' },
  'badge.speedStreamingPart': { 'zh-CN': ' (流式 {tps} tok/s)', 'zh-TW': ' (流式 {tps} tok/s)', en: ' (streaming {tps} tok/s)' },
  'badge.speedOverallPart': { 'zh-CN': ' (端到端 {tps} tok/s)', 'zh-TW': ' (端到端 {tps} tok/s)', en: ' (E2E {tps} tok/s)' },
  'badge.corpus.range': { 'zh-CN': '会话{range}{inc}', 'zh-TW': '工作階段{range}{inc}', en: 'Chat {range}{inc}' },
  'badge.corpus.incPlus': { 'zh-CN': '＋未知', 'zh-TW': '＋未知', en: '+unknown' },
  'badge.corpus.scanning': { 'zh-CN': '会话扫描中…', 'zh-TW': '對話掃描中…', en: 'Scanning chat…' },
  'badge.corpus.pending': { 'zh-CN': '会话待扫描', 'zh-TW': '對話待掃描', en: 'Chat scan pending' },
  'badge.status.stale': { 'zh-CN': '最近请求统计读取异常或延迟，不能判断剩余空间.', 'zh-TW': '最近請求統計讀取異常或延遲，不能判斷剩餘空間.', en: 'Latest request stats delayed or unavailable; remaining space cannot be determined.' },
  'badge.status.scanErr': { 'zh-CN': '全会话扫描未完成：{err}', 'zh-TW': '全工作階段掃描未完成：{err}', en: 'Session scan incomplete: {err}' },
  'badge.status.incomplete': { 'zh-CN': '存在 {count} 个附件含未知内容；会话总量仍未计全，不能据此保证不会超限.', 'zh-TW': '存在 {count} 個附件含未知內容；工作階段總量仍未計全，無法據此保證不會超限.', en: '{count} attachment(s) contain unreadable content; cumulative total is incomplete.' },
  'badge.status.estimated': { 'zh-CN': '只有客户端估算，附件等内容可能未计全；当前请求真实占用未知.', 'zh-TW': '僅有用戶端估算，附件等內容可能未計全；目前請求真實佔用未知.', en: 'Client estimate only; attachments may be omitted and actual usage is unknown.' },
  'badge.status.compacting': { 'zh-CN': '正在压缩会话上下文，完成后圆环与剩余空间将自动同步更新…', 'zh-TW': '正在壓縮工作階段上下文，完成後圓環與剩餘空間將自動同步更新…', en: 'Compacting conversation context; ring and headroom will update automatically…' },
  'badge.status.compacted': { 'zh-CN': '上下文已完成压缩；当前按压缩后窗口预估显示，发送下一条消息后切换为服务端精确统计.', 'zh-TW': '上下文已完成壓縮；目前按壓縮後視窗預估顯示，傳送下一則訊息後切換為伺服器端精確統計.', en: 'Context compacted; showing post-compaction estimate until the next message returns exact server stats.' },
  'badge.status.normal': { 'zh-CN': '请求用量与会话累计分别统计；会话 token 数始终为本地估算.', 'zh-TW': '請求用量與工作階段累計分別統計；工作階段 token 數始終為本機估算.', en: 'Request usage and cumulative session totals are tracked separately; session totals are local estimates.' },
  'update.title': { 'zh-CN': '检查更新', 'zh-TW': '檢查更新', en: 'Check for Updates' },
  'update.checking': { 'zh-CN': '正在检测最新版本…', 'zh-TW': '正在偵測最新版本…', en: 'Checking for the latest version…' },
  'update.viewRelease': { 'zh-CN': '查看发布页', 'zh-TW': '查看版本發布頁', en: 'Release Notes' },
  'update.later': { 'zh-CN': '稍后', 'zh-TW': '稍後', en: 'Later' },
  'update.applyNow': { 'zh-CN': '立即更新', 'zh-TW': '立即更新', en: 'Update Now' },
  'update.connecting': { 'zh-CN': '正在连接 GitHub 检测最新版本…', 'zh-TW': '正在連接 GitHub 檢測最新版本…', en: 'Connecting to GitHub to check for updates…' },
  'update.failedTitle': { 'zh-CN': '检查更新失败', 'zh-TW': '檢查更新失敗', en: 'Update Check Failed' },
  'update.failedVer': { 'zh-CN': '{ver} (检查失败)', 'zh-TW': '{ver} (檢查失敗)', en: '{ver} (Check failed)' },
  'update.failedFetch': { 'zh-CN': '未能获取有效的版本数据', 'zh-TW': '未能取得有效的版本資料', en: 'Failed to retrieve valid release metadata' },
  'update.failedBody': { 'zh-CN': '检查更新失败: {err}. 请检查网络代理设置或前往 GitHub 查看.', 'zh-TW': '檢查更新失敗: {err}. 請檢查網路代理設定或前往 GitHub 檢視.', en: 'Update check failed: {err}. Please check your proxy or visit GitHub.' },
  'update.failedNetBody': { 'zh-CN': '检查更新失败: {err}. 请检查网络连接或稍后重试.', 'zh-TW': '檢查更新失敗: {err}. 請檢查網路連線或稍後重試.', en: 'Update check failed: {err}. Please check your network and try again.' },
  'update.foundTitle': { 'zh-CN': '发现新版本', 'zh-TW': '發現新版本', en: 'Update Available' },
  'update.foundBody': { 'zh-CN': '发现新版本 {ver}！\n\n更新说明：\n{notes}', 'zh-TW': '發現新版本 {ver}！\n\n更新說明：\n{notes}', en: 'Version {ver} is available!\n\nRelease notes:\n{notes}' },
  'update.defaultNotes': { 'zh-CN': '性能优化与体验改进', 'zh-TW': '效能最佳化與體驗改進', en: 'Performance and usability improvements' },
  'update.latestTitle': { 'zh-CN': '已是最新版本', 'zh-TW': '已是最新版本', en: 'Up to Date' },
  'update.latestVer': { 'zh-CN': '{ver} (已是最新)', 'zh-TW': '{ver} (已是最新)', en: '{ver} (Latest)' },
  'update.diskPending': { 'zh-CN': '已完成磁盘安装至最新版本 ({ver})，待重启客户端后主进程完整生效.', 'zh-TW': '已完成磁碟安裝至最新版本 ({ver})，待重新啟動用戶端後主行程完整生效.', en: '{ver} has been installed on disk. Restart the client for main-process changes to take effect.' },
  'update.latestBody': { 'zh-CN': '当前已是最新版本 ({ver}). 已通过 GitHub Releases 确认.', 'zh-TW': '目前已是最新版本 ({ver}). 已透過 GitHub Releases 確認.', en: 'You are on the latest version ({ver}), verified via GitHub Releases.' },
  'update.updatingBtn': { 'zh-CN': '正在更新...', 'zh-TW': '正在更新...', en: 'Updating…' },
  'update.downloading': { 'zh-CN': '正在下载安装包并校验 SHA-256...', 'zh-TW': '正在下載安裝套件並校驗 SHA-256...', en: 'Downloading package and verifying SHA-256…' },
  'update.noApi': { 'zh-CN': '更新接口不可用', 'zh-TW': '更新介面無法使用', en: 'Update API unavailable' },

  'cli.busy': { 'zh-CN': 'CLI 正在启动中，请稍候…', 'zh-TW': 'CLI 正在啟動中，請稍候…', en: 'CLI is launching, please wait…' },
  'cli.noBridge': { 'zh-CN': '本地桥接服务未连接，请执行 node cli.js install 或重启客户端', 'zh-TW': '本機橋接服務未連線，請執行 node cli.js install 或重新啟動用戶端', en: 'Local bridge is not connected. Run `node cli.js install` or restart the client.' },
  'cli.defaultCwd': { 'zh-CN': '默认', 'zh-TW': '預設', en: 'Default' },
  'cli.launched': { 'zh-CN': '✓ 已启动 Antigravity CLI（目录：{cwd}）', 'zh-TW': '✓ 已啟動 Antigravity CLI（目錄：{cwd}）', en: '✓ Launched Antigravity CLI (cwd: {cwd})' },
  'cli.notFound': { 'zh-CN': '未检测到可用的 Antigravity CLI (agy)，请检查安装路径', 'zh-TW': '未偵測到可用的 Antigravity CLI (agy)，請檢查安裝路徑', en: 'Antigravity CLI (agy) was not found. Check your installation path.' },
  'cli.failed': { 'zh-CN': '✕ 启动 CLI 失败：{err}', 'zh-TW': '✕ 啟動 CLI 失敗：{err}', en: '✕ Failed to launch CLI: {err}' },
  'cli.exception': { 'zh-CN': '启动 CLI 发生异常', 'zh-TW': '啟動 CLI 發生異常', en: 'Unexpected error launching CLI' },

  'drawer.colors.expand': { 'zh-CN': '▼ 展开设置', 'zh-TW': '▼ 展開設定', en: '▼ Expand' },
  'drawer.colors.collapse': { 'zh-CN': '▲ 收起设置', 'zh-TW': '▲ 收起設定', en: '▲ Collapse' },

  'key.overflowUsed': { 'zh-CN': '超限', 'zh-TW': '超限', en: 'Exceeded' },
  'key.overflowRem': { 'zh-CN': '0 (已溢出)', 'zh-TW': '0 (已溢位)', en: '0 (Overflow)' },
  'key.estShort': { 'zh-CN': '约 {val} (估算)', 'zh-TW': '約 {val} (估算)', en: '~{val} (est.)' },
  'key.estPrefix': { 'zh-CN': '约 {val}', 'zh-TW': '約 {val}', en: '~{val}' },
  'key.pending': { 'zh-CN': '待确认', 'zh-TW': '待確認', en: 'Pending' },
  'key.pill.tight': { 'zh-CN': '紧张', 'zh-TW': '緊張', en: 'Critical' },
  'key.pill.elevated': { 'zh-CN': '偏高', 'zh-TW': '偏高', en: 'High' },
  'key.pill.normal': { 'zh-CN': '正常', 'zh-TW': '正常', en: 'Normal' },
  'key.pill.est': { 'zh-CN': '估算', 'zh-TW': '估算', en: 'Estimate' },
  'key.pill.compacting': { 'zh-CN': '压缩中…', 'zh-TW': '壓縮中…', en: 'Compacting…' },
  'badge.pct.compacting': { 'zh-CN': '压缩中…', 'zh-TW': '壓縮中…', en: 'Compact…' },
  'key.pill.compacted': { 'zh-CN': '已压缩 · 预估', 'zh-TW': '已壓縮 · 預估', en: 'Compacted · Est.' },
  'key.pill.reading': { 'zh-CN': '读取中', 'zh-TW': '讀取中', en: 'Reading' },
  'key.takeaway.90': { 'zh-CN': '上下文已消耗 {pct}%，仅剩约 {rem} tokens，接近预算上限！建议清理冗余上下文.', 'zh-TW': '上下文已消耗 {pct}%，僅剩約 {rem} tokens，接近預算上限！建議清理多餘上下文.', en: 'Context usage is at {pct}% (~{rem} tokens left), near the limit. Consider trimming context.' },
  'key.takeaway.75': { 'zh-CN': '已使用 {pct}%，剩余可用空间约 {rem} tokens，注意大文件或长输出.', 'zh-TW': '已使用 {pct}%，剩餘可用空間約 {rem} tokens，注意大型檔案或長輸出.', en: '{pct}% used (~{rem} tokens left). Watch large files or long outputs.' },
  'key.takeaway.ok': { 'zh-CN': '✓ 当前用量健康（{pct}%），剩余可用空间充足（约 {rem} tokens），可正常继续对话.', 'zh-TW': '✓ 目前用量健康（{pct}%），剩餘可用空間充足（約 {rem} tokens），可正常繼續對話.', en: '✓ Healthy usage ({pct}%), plenty of room (~{rem} tokens left).' },
  'key.takeaway.compacting': { 'zh-CN': '正在压缩上下文历史，完成后将立即更新剩余窗口空间…', 'zh-TW': '正在壓縮上下文歷史，完成後將立即更新剩餘視窗空間…', en: 'Compacting context history; remaining window space will update once complete…' },
  'key.takeaway.compacted': { 'zh-CN': '✓ 上下文已完成压缩（当前预估约 {pct}%，剩余约 {rem} tokens），发送下一条消息后自动校准为服务端精确统计.', 'zh-TW': '✓ 上下文已完成壓縮（目前預估約 {pct}%，剩餘約 {rem} tokens），傳送下一則訊息後自動校準為伺服器端精確統計.', en: '✓ Context compacted (~{pct}% est., ~{rem} tokens left). Exact server stats will resume on your next message.' },
  'key.takeaway.est': { 'zh-CN': '当前主要依赖本地估算或待服务端返回实际统计，暂不计算精确剩余空间.', 'zh-TW': '目前主要依賴本機估算或待伺服器端回傳實際統計，暫不計算精確剩餘空間.', en: 'Relying on local estimates or awaiting server stats; exact remaining space unavailable.' },
  'speed.pill.fast': { 'zh-CN': '极速', 'zh-TW': '極速', en: 'Fast' },
  'speed.pill.smooth': { 'zh-CN': '流畅', 'zh-TW': '流暢', en: 'Smooth' },
  'speed.pill.good': { 'zh-CN': '良好', 'zh-TW': '良好', en: 'Good' },
  'speed.pill.slow': { 'zh-CN': '偏慢', 'zh-TW': '偏慢', en: 'Slow' },
  'speed.pill.calc': { 'zh-CN': '计算中', 'zh-TW': '計算中', en: 'Calculating' },
  'speed.pill.idle': { 'zh-CN': '待生成', 'zh-TW': '待生成', en: 'Idle' },
  'speed.takeaway.ok': { 'zh-CN': '✓ 最新输出{tone}（{tps} tok/s{stream}），总耗时 {dur}s 内生成 {tok} tokens{model}{avgPart}.', 'zh-TW': '✓ 最新輸出{tone}（{tps} tok/s{stream}），總耗時 {dur}s 內產生 {tok} tokens{model}{avgPart}.', en: '✓ Latest output {tone} ({tps} tok/s{stream}), generated {tok} tokens in {dur}s{model}{avgPart}.' },
  'speed.avgPart': { 'zh-CN': '；会话平均 {avgTps} tok/s（共 {count} 步，累计 {totalTok} tokens / {totalDur}s）', 'zh-TW': '；工作階段平均 {avgTps} tok/s（共 {count} 步，累計 {totalTok} tokens / {totalDur}s）', en: '; session avg {avgTps} tok/s ({count} steps, {totalTok} tokens / {totalDur}s)' },
  'speed.takeaway.avgInline': { 'zh-CN': ' · 会话平均 {avgTps} tok/s（共 {count} 步）', 'zh-TW': ' · 工作階段平均 {avgTps} tok/s（共 {count} 步）', en: ' · Session avg {avgTps} tok/s ({count} steps)' },
  'speed.takeaway.avgInlineStream': { 'zh-CN': ' · 纯流式均速 {avgTps} tok/s（共 {count} 步）', 'zh-TW': ' · 純串流均速 {avgTps} tok/s（共 {count} 步）', en: ' · Stream avg {avgTps} tok/s ({count} steps)' },
  'speed.takeaway.avgInlineE2e': { 'zh-CN': ' · 端到端均速 {avgTps} tok/s（共 {count} 步）', 'zh-TW': ' · 端到端均速 {avgTps} tok/s（共 {count} 步）', en: ' · E2E avg {avgTps} tok/s ({count} steps)' },
  'speed.tone.smooth': { 'zh-CN': '流畅', 'zh-TW': '流暢', en: 'smooth' },
  'speed.tone.steady': { 'zh-CN': '平稳', 'zh-TW': '平穩', en: 'steady' },
  'speed.streamPart': { 'zh-CN': '，纯流式传输达 {tps} tok/s', 'zh-TW': '，純串流傳輸達 {tps} tok/s', en: ', streaming {tps} tok/s' },
  'speed.takeaway.idle': { 'zh-CN': '等待当前或下一次模型输出完成，将自动计算精确输出速度 (tok/s)、首字延迟与总耗时.', 'zh-TW': '等待目前或下一次模型輸出完成，將自動計算精確輸出速度 (tok/s)、首字延遲與總耗時.', en: 'Waiting for the next model response to measure output speed (tok/s), TTFT, and duration.' },
  'tech.modelPlaceholder': { 'zh-CN': '模型标识：{id}', 'zh-TW': '模型識別：{id}', en: 'Model ID: {id}' },
  'tech.modelMissing': { 'zh-CN': '未返回模型信息', 'zh-TW': '未回傳模型資訊', en: 'No model info returned' },
  'tech.req.exceeded': { 'zh-CN': '输入超限（已失败）', 'zh-TW': '輸入超限（已失敗）', en: 'Input limit exceeded (failed)' },
  'tech.req.network': { 'zh-CN': '网络故障（非超限）', 'zh-TW': '網路故障（非超限）', en: 'Network error (not overflow)' },
  'tech.req.failed': { 'zh-CN': '已失败', 'zh-TW': '已失敗', en: 'Failed' },
  'tech.req.reported': { 'zh-CN': '已返回实际统计', 'zh-TW': '已回傳實際統計', en: 'Actual stats returned' },
  'tech.req.compacting': { 'zh-CN': '正在压缩上下文…', 'zh-TW': '正在壓縮上下文…', en: 'Compacting context…' },
  'tech.req.compacted': { 'zh-CN': '已压缩（待下一轮实测校准）', 'zh-TW': '已壓縮（待下一輪實測校準）', en: 'Compacted (awaiting next turn calibration)' },
  'tech.req.estimated': { 'zh-CN': '只有本地估算', 'zh-TW': '只有本機估算', en: 'Local estimate only' },
  'tech.req.waiting': { 'zh-CN': '等待统计，未确认执行状态', 'zh-TW': '等待統計，未確認執行狀態', en: 'Awaiting stats; status unconfirmed' },
  'tech.actual.exceeded': { 'zh-CN': '>{val}（实际总数未返回）', 'zh-TW': '>{val}（實際總數未回傳）', en: '>{val} (actual total not returned)' },
  'tech.actual.exceededNoLim': { 'zh-CN': '已超限；实际数值未知', 'zh-TW': '已超限；實際數值未知', en: 'Exceeded; actual count unknown' },
  'tech.actual.compacted': { 'zh-CN': '待压缩后首条消息返回', 'zh-TW': '待壓縮後首則訊息回傳', en: 'Pending first post-compact message' },
  'tech.actual.unknown': { 'zh-CN': '真实用量未知', 'zh-TW': '真實用量未知', en: 'Actual usage unknown' },
  'tech.est.val': { 'zh-CN': '约 {val} · {note}', 'zh-TW': '約 {val} · {note}', en: '~{val} · {note}' },
  'tech.est.under': { 'zh-CN': '已证实低估', 'zh-TW': '已證實低估', en: 'Confirmed underestimate' },
  'tech.est.compacted': { 'zh-CN': '压缩后窗口预估', 'zh-TW': '壓縮後視窗預估', en: 'Post-compact window est.' },
  'tech.est.ref': { 'zh-CN': '仅供参考', 'zh-TW': '僅供參考', en: 'For reference only' },
  'tech.est.none': { 'zh-CN': '未提供', 'zh-TW': '未提供', en: 'Not provided' },
  'tech.svcLim.val': { 'zh-CN': '{val}（仅该次错误证据）', 'zh-TW': '{val}（僅該次錯誤證據）', en: '{val} (from this error)' },
  'tech.svcLim.none': { 'zh-CN': '本次没有服务端限制证据', 'zh-TW': '本次沒有伺服器端限制證據', en: 'No server limit evidence' },
  'tech.pct.val': { 'zh-CN': '{pct}%（非 1M 总容量）', 'zh-TW': '{pct}%（非 1M 總容量）', en: '{pct}% (not 1M cap)' },
  'tech.pct.compactedVal': { 'zh-CN': '~{pct}%（按压缩后估算）', 'zh-TW': '~{pct}%（按壓縮後估算）', en: '~{pct}% (post-compact est.)' },
  'tech.pct.none': { 'zh-CN': '不提供安全余量百分比', 'zh-TW': '不提供安全餘量百分比', en: 'Headroom % unavailable' },
  'tech.summaries.withCheckpoints': { 'zh-CN': '{range} · 共 {count} 次压缩（最近 #{step}）', 'zh-TW': '{range} · 共 {count} 次壓縮（最近 #{step}）', en: '{range} · {count} compaction(s) (latest #{step})' },
  'tech.plusUnknown': { 'zh-CN': ' ＋ 未知内容', 'zh-TW': ' ＋ 未知內容', en: ' + unknown' },
  'tech.plusUnknownShort': { 'zh-CN': ' ＋ 未知', 'zh-TW': ' ＋ 未知', en: ' + unknown' },
  'tech.scanIncomplete': { 'zh-CN': '扫描未完成', 'zh-TW': '掃描未完成', en: 'Scan incomplete' },
  'tech.scanning': { 'zh-CN': '扫描中…', 'zh-TW': '掃描中…', en: 'Scanning…' },
  'tech.stepsVal': { 'zh-CN': '{steps} 条；{user} 条用户消息／{assistant} 条回复', 'zh-TW': '{steps} 筆；{user} 則使用者訊息／{assistant} 則回覆', en: '{steps} steps; {user} user / {assistant} assistant' },
  'tech.stepsNone': { 'zh-CN': '尚未完成全量读取', 'zh-TW': '尚未完成全量讀取', en: 'Full history not loaded yet' },
  'tech.coverageVal': { 'zh-CN': '{total} 个附件条目（{user} 个上传、{assistant} 个模型/工具输出）；{read} 个已读到文本，{unknown} 个含未计内容. {rescan}{err}', 'zh-TW': '{total} 個附件項目（{user} 個上傳、{assistant} 個模型/工具輸出）；{read} 個已讀到文字，{unknown} 個含未計內容. {rescan}{err}', en: '{total} attachment(s) ({user} uploaded, {assistant} model/tool); {read} readable, {unknown} with unread content.{rescan}{err}' },
  'tech.coverageRescan': { 'zh-CN': ' 正在重新扫描…', 'zh-TW': ' 正在重新掃描…', en: ' Rescanning…' },
  'tech.coverageErr': { 'zh-CN': ' 最近重扫失败，当前为旧结果：{err}', 'zh-TW': ' 最近重掃失敗，目前為舊結果：{err}', en: ' Latest rescan failed (showing prior data): {err}' },
  'tech.coverageScanning': { 'zh-CN': '正在扫描整段归档，不依赖页面已加载的聊天条数.', 'zh-TW': '正在掃描整段封存，不依賴頁面已載入的聊天筆數.', en: 'Scanning full archive regardless of rendered chat items.' },
  'tech.updatedVal': { 'zh-CN': '请求统计 {req} · 全量扫描 {scan}', 'zh-TW': '請求統計 {req} · 全量掃描 {scan}', en: 'Request stats {req} · Full scan {scan}' },
  'tech.unread': { 'zh-CN': '未读取', 'zh-TW': '未讀取', en: 'Unread' },
  'tech.unfinished': { 'zh-CN': '未完成', 'zh-TW': '未完成', en: 'Pending' },
  'files.reading': { 'zh-CN': '正在读取全量会话附件引用…', 'zh-TW': '正在讀取全量工作階段附件引用…', en: 'Reading session attachment references…' },
  'files.empty': { 'zh-CN': '归档中没有上传附件引用.', 'zh-TW': '封存中沒有上傳附件引用.', en: 'No attachment references in archive.' },
  'files.refs': { 'zh-CN': '（引用 {n} 次）', 'zh-TW': '（引用 {n} 次）', en: ' ({n} refs)' },
  'files.px': { 'zh-CN': '{w}×{h} 像素', 'zh-TW': '{w}×{h} 像素', en: '{w}×{h} px' },
  'files.chars': { 'zh-CN': '{n} 字符', 'zh-TW': '{n} 字元', en: '{n} chars' },
  'files.tokUnknown': { 'zh-CN': '内容 token 未知', 'zh-TW': '內容 token 未知', en: 'Token count unknown' },
  'files.assistantPrefix': { 'zh-CN': '模型输出附件 · ', 'zh-TW': '模型輸出附件 · ', en: 'Model/tool attachment · ' },
  'files.sheets': { 'zh-CN': ' · {sheets} 个工作表，{cells} 个单元格', 'zh-TW': ' · {sheets} 個工作表，{cells} 個儲存格', en: ' · {sheets} sheets, {cells} cells' },
  'files.hiddenSheets': { 'zh-CN': '（含 {n} 个隐藏表）', 'zh-TW': '（含 {n} 個隱藏工作表）', en: ' ({n} hidden)' },
  'files.unknownPrefix': { 'zh-CN': '未计全：{parts}', 'zh-TW': '未計全：{parts}', en: 'Partial: {parts}' },

  'heat.today': { 'zh-CN': '（今日）', 'zh-TW': '（今日）', en: ' (Today)' },
  'heat.firstUse': { 'zh-CN': '（首次使用）', 'zh-TW': '（首次使用）', en: ' (First use)' },
  'heat.future': { 'zh-CN': '未来日期（待产生记录）', 'zh-TW': '未來日期（尚無記錄）', en: 'Future date (no records yet)' },
  'heat.prompt': { 'zh-CN': '提示词', 'zh-TW': '提示詞', en: 'Prompt' },
  'heat.output': { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Output' },
  'heat.cache': { 'zh-CN': '缓存', 'zh-TW': '快取', en: 'Cache' },
  'heat.weeklyTotal': { 'zh-CN': 'Weekly Total · 周累计 (折合日均 ${avg})', 'zh-TW': 'Weekly Total · 週累計 (折合日均 ${avg})', en: 'Weekly Total (daily avg ${avg})' },
  'heat.cumSuffix': { 'zh-CN': ' (累计)', 'zh-TW': ' (累計)', en: ' (Cumulative)' },
  'heat.cumTotal': { 'zh-CN': 'Cumulative Total · 截至当日累计 (折合日均 ${avg})', 'zh-TW': 'Cumulative Total · 截至當日累計 (折合日均 ${avg})', en: 'Cumulative Total to Date (daily avg ${avg})' },
  'heat.activeDays': { 'zh-CN': '${avg} ({days}天)', 'zh-TW': '${avg} ({days}天)', en: '${avg} ({days}d)' },
  'heat.roi': { 'zh-CN': '{ratio}x 回本', 'zh-TW': '{ratio}x 回本', en: '{ratio}x ROI' },
  'heat.peak': { 'zh-CN': '峰值', 'zh-TW': '尖峰', en: 'Peak' },

  'models.card.detailsToggle': { 'zh-CN': '实测预算、速度与内部详情', 'zh-TW': '實測預算、速度與內部詳情', en: 'Observed budget, speed & details' },
  'models.list.historyGroup': { 'zh-CN': '仅历史记录 / 本地设置', 'zh-TW': '僅歷史記錄 / 本機設定', en: 'History / Local Only' },
  'models.list.historyTag': { 'zh-CN': '仅历史', 'zh-TW': '僅歷史', en: 'History' },
  'models.btn.partialBlocked': { 'zh-CN': '需先还原后端', 'zh-TW': '需先還原後端', en: 'Restore backend first' },
  'models.btn.retryApply': { 'zh-CN': '重新检测并应用', 'zh-TW': '重新偵測並套用', en: 'Retry detect & apply' },
  'models.btn.unsupported': { 'zh-CN': '当前环境不可应用', 'zh-TW': '目前環境無法套用', en: 'Unsupported environment' },
  'header.theme.aria': { 'zh-CN': '切换浅色/深色主题', 'zh-TW': '切換淺色/深色主題', en: 'Toggle light/dark theme' },
  'header.theme.title': { 'zh-CN': '当前：跟随IDE（点击切换：浅色 / 深色 / 自动）', 'zh-TW': '目前：跟隨IDE（點擊切換：淺色 / 深色 / 自動）', en: 'Current: Follow IDE (click to cycle Light / Dark / Auto)' },

  'plan.detail.toggleOpen': { 'zh-CN': '详情 ▼', 'zh-TW': '詳細資訊 ▼', en: 'Details ▼' },
  'plan.detail.toggleClose': { 'zh-CN': '详情收回 ▲', 'zh-TW': '收回詳細資訊 ▲', en: 'Hide ▲' },
  'plan.detail.title': { 'zh-CN': 'AI 订阅与额度详情', 'zh-TW': 'AI 訂閱與額度詳細資訊', en: 'AI Subscription & Credits' },
  'plan.summary.identified': { 'zh-CN': '自动识别', 'zh-TW': '自動識別', en: 'Auto-detected' },
  'plan.summary.custom': { 'zh-CN': '自定义套餐', 'zh-TW': '自訂方案', en: 'Custom plan' },
  'plan.summary.unknown': { 'zh-CN': '默认估算', 'zh-TW': '預設估算', en: 'Default estimate' },
  'plan.summary.justNow': { 'zh-CN': '刚刚更新', 'zh-TW': '剛剛更新', en: 'Just now' },
  'plan.summary.perMonth': { 'zh-CN': '/月', 'zh-TW': '/月', en: '/mo' },
  'plan.summary.freeWithPlan': { 'zh-CN': '随套餐免费', 'zh-TW': '隨方案免費', en: 'Included' },
  'plan.summary.priceUnsetShort': { 'zh-CN': '待选择档位', 'zh-TW': '待選擇檔位', en: 'Tier unset' },
  'plan.summary.priceUnsetCny': { 'zh-CN': '请选择 Ultra 倍率', 'zh-TW': '請選擇 Ultra 倍率', en: 'Select Ultra tier' },
  'plan.summary.priceBadgeTitle': { 'zh-CN': '当前订阅费用与最新汇率换算参考 · 点击展开或收起详情', 'zh-TW': '目前訂閱費用與最新匯率換算參考 · 點擊展開或收起詳細資訊', en: 'Current subscription fee and FX estimate · click to toggle details' },
  'plan.tier.aria': { 'zh-CN': '套餐规格与档位覆盖', 'zh-TW': '方案規格與檔位覆蓋', en: 'Plan tier override' },
  'plan.tier.title': { 'zh-CN': '套餐规格与档位覆盖 · 可手动指定 5x 或 20x 档位或自动检测', 'zh-TW': '方案規格與檔位覆蓋 · 可手動指定 5x 或 20x 檔位或自動檢測', en: 'Plan tier override · choose 5x, 20x or auto-detect' },
  'plan.tier.auto': { 'zh-CN': '自动检测', 'zh-TW': '自動檢測', en: 'Auto-detect' },
  'plan.tier.pending': { 'zh-CN': '待识别', 'zh-TW': '待識別', en: 'Pending' },
  'plan.tier.free': { 'zh-CN': '免费版', 'zh-TW': '免費版', en: 'Free' },
  'plan.tier.plus': { 'zh-CN': 'Google AI Plus', 'zh-TW': 'Google AI Plus', en: 'Google AI Plus' },
  'plan.tier.pro': { 'zh-CN': 'Google AI Pro', 'zh-TW': 'Google AI Pro', en: 'Google AI Pro' },
  'plan.tier.ultra': { 'zh-CN': 'Google AI Ultra', 'zh-TW': 'Google AI Ultra', en: 'Google AI Ultra' },
  'plan.tier.ultra5x': { 'zh-CN': 'Google AI Ultra 5x', 'zh-TW': 'Google AI Ultra 5x', en: 'Google AI Ultra 5x' },
  'plan.tier.ultra20x': { 'zh-CN': 'Google AI Ultra 20x', 'zh-TW': 'Google AI Ultra 20x', en: 'Google AI Ultra 20x' },
  'plan.tier.teamStandard': { 'zh-CN': 'Team Standard', 'zh-TW': 'Team Standard', en: 'Team Standard' },
  'plan.tier.teamPremium': { 'zh-CN': 'Team Premium', 'zh-TW': 'Team Premium', en: 'Team Premium' },
  'plan.tier.enterprise': { 'zh-CN': 'Gemini Enterprise', 'zh-TW': 'Gemini Enterprise', en: 'Gemini Enterprise' },
  'plan.tier.payg': { 'zh-CN': 'Workspace / Cloud 按量计费', 'zh-TW': 'Workspace / Cloud 按量計費', en: 'Workspace / Cloud PAYG' },
  'plan.dt.plan': { 'zh-CN': '当前套餐', 'zh-TW': '目前方案', en: 'Plan' },
  'plan.dt.account': { 'zh-CN': '当前账号', 'zh-TW': '目前帳號', en: 'Account' },
  'plan.dt.country': { 'zh-CN': '账号所在地区', 'zh-TW': '帳號所在地區', en: 'Account country' },
  'plan.dt.region': { 'zh-CN': '订阅国家', 'zh-TW': '訂閱國家', en: 'Billing country' },
  'plan.dt.currency': { 'zh-CN': '订阅币种', 'zh-TW': '訂閱幣別', en: 'Currency' },
  'plan.dt.acq': { 'zh-CN': '获取方式', 'zh-TW': '取得方式', en: 'Source' },
  'plan.dt.price': { 'zh-CN': '计费周期与价格', 'zh-TW': '計費週期與價格', en: 'Billing & price' },
  'plan.dt.specs': { 'zh-CN': '套餐权益', 'zh-TW': '方案權益', en: 'Plan specs' },
  'plan.dt.validity': { 'zh-CN': '权益有效期', 'zh-TW': '權益有效期限', en: 'Valid until' },
  'plan.dt.note': { 'zh-CN': '补充备注', 'zh-TW': '補充備註', en: 'Note' },
  'plan.dt.promptCredits': { 'zh-CN': 'Prompt 额度池', 'zh-TW': 'Prompt 額度池', en: 'Prompt credits' },
  'plan.dt.flowCredits': { 'zh-CN': 'Flow 额度池', 'zh-TW': 'Flow 額度池', en: 'Flow credits' },
  'plan.dt.updated': { 'zh-CN': '状态更新时间', 'zh-TW': '狀態更新時間', en: 'Updated' },
  'plan.account.unknown': { 'zh-CN': '未识别当前登录邮箱', 'zh-TW': '未識別目前登入信箱', en: 'Signed-in email not detected' },
  'plan.country.auto': { 'zh-CN': '未设置 / 自动', 'zh-TW': '未設定 / 自動', en: 'Unset / Auto' },
  'plan.tag.saved': { 'zh-CN': '已保存', 'zh-TW': '已儲存', en: 'Saved' },
  'plan.tag.custom': { 'zh-CN': '自定义', 'zh-TW': '自訂', en: 'Custom' },
  'plan.tag.promo': { 'zh-CN': '活动权益', 'zh-TW': '活動權益', en: 'Promo' },
  'plan.tag.manualFree': { 'zh-CN': '免费', 'zh-TW': '免費', en: 'Free' },
  'plan.tag.userPaid': { 'zh-CN': '用户实付', 'zh-TW': '用戶實付', en: 'Paid' },
  'plan.tag.official': { 'zh-CN': '官方定价', 'zh-TW': '官方定價', en: 'Official price' },
  'plan.tag.publicRef': { 'zh-CN': '官方参考价', 'zh-TW': '官方參考價', en: 'Official ref' },
  'plan.tag.regionRef': { 'zh-CN': '官方定价', 'zh-TW': '官方定價', en: 'Official price' },
  'plan.tag.unset': { 'zh-CN': '待选档位', 'zh-TW': '待選檔位', en: 'Tier unset' },
  'plan.source.autoDetected': { 'zh-CN': '自动识别', 'zh-TW': '自動識別', en: 'Auto-detected' },
  'plan.source.customPlan': { 'zh-CN': '自定义套餐', 'zh-TW': '自訂方案', en: 'Custom plan' },
  'plan.source.hostLive': { 'zh-CN': '宿主实报', 'zh-TW': '宿主實報', en: 'Host live' },
  'plan.source.planEstimate': { 'zh-CN': '套餐估算', 'zh-TW': '方案估算', en: 'Plan estimate' },
  'plan.source.officialBase': { 'zh-CN': '官方基准', 'zh-TW': '官方基準', en: 'Official ref' },
  'plan.credits.hostActualPrefix': { 'zh-CN': '账号实报 · ', 'zh-TW': '帳號實報 · ', en: 'Host live · ' },
  'plan.credits.officialFlowMonthly': { 'zh-CN': '官方 Flow +{n}/月', 'zh-TW': '官方 Flow +{n}/月', en: 'Official Flow +{n}/mo' },
  'plan.price.tableSnapshot': { 'zh-CN': '价表快照 {date}', 'zh-TW': '價表快照 {date}', en: 'Pricing snapshot {date}' },
  'plan.specs.windowMul': { 'zh-CN': '额度 {val}', 'zh-TW': '額度 {val}', en: 'Quota {val}' },
  'plan.specs.storage': { 'zh-CN': '存储 {val}', 'zh-TW': '空間 {val}', en: 'Storage {val}' },
  'plan.specs.cloudCredits': { 'zh-CN': 'Cloud Credits {val}', 'zh-TW': 'Cloud Credits {val}', en: 'Cloud Credits {val}' },
  'plan.ultraRangePrice': { 'zh-CN': '$99.99–$199.99/月', 'zh-TW': '$99.99–$199.99/月', en: '$99.99–$199.99/mo' },
  'plan.priceUnsetNote': { 'zh-CN': '待选择 Ultra 具体档位 · 不套用 Pro $19.99', 'zh-TW': '待選擇 Ultra 具體檔位 · 不套用 Pro $19.99', en: 'Select Ultra tier · Pro $19.99 ref not applied' },
  'plan.ultraSubtierUnknown': { 'zh-CN': 'Google AI Ultra', 'zh-TW': 'Google AI Ultra', en: 'Google AI Ultra' },
  'plan.acq.normal': { 'zh-CN': '正常付费订阅', 'zh-TW': '正常付費訂閱', en: 'Standard Paid Plan' },
  'plan.cycle.monthly': { 'zh-CN': '月付', 'zh-TW': '月繳', en: 'Monthly' },
  'plan.cycle.yearly': { 'zh-CN': '年付', 'zh-TW': '年繳', en: 'Yearly' },
  'plan.cycle.oneTime': { 'zh-CN': '单次', 'zh-TW': '單次', en: 'One-time' },
  'plan.cny.approx': { 'zh-CN': '≈ {val}', 'zh-TW': '≈ {val}', en: '≈ {val}' },
  'models.restartConfirm.title': { 'zh-CN': '重启 Antigravity 客户端', 'zh-TW': '重新啟動 Antigravity 用戶端', en: 'Restart Antigravity Client' },
  'plan.price.modePreset': { 'zh-CN': '跟随参考价', 'zh-TW': '跟隨參考價', en: 'Use reference' },
  'plan.price.modeCustom': { 'zh-CN': '自定义实付', 'zh-TW': '自訂實付', en: 'Custom paid' },
  'plan.btn.editCustom': { 'zh-CN': '自定义订阅设置', 'zh-TW': '自訂訂閱設定', en: 'Customize plan' },
  'plan.credits.avail': { 'zh-CN': '{avail} 可用 / {monthly} 月额度', 'zh-TW': '{avail} 可用 / {monthly} 月額度', en: '{avail} left / {monthly} monthly' },
  'plan.validity.expired': { 'zh-CN': '至 {date} · 权益已到期', 'zh-TW': '至 {date} · 權益已到期', en: 'Until {date} · Expired' },
  'plan.validity.active': { 'zh-CN': '至 {date} · 有效期内', 'zh-TW': '至 {date} · 有效期內', en: 'Until {date} · Active' },
  'plan.form.title': { 'zh-CN': '设置当前账号订阅信息', 'zh-TW': '設定目前帳號訂閱資訊', en: 'Configure Account Subscription' },
  'plan.form.acqLabel': { 'zh-CN': '获取方式 / 活动来源', 'zh-TW': '取得方式 / 活動來源', en: 'Acquisition / Promo Source' },
  'plan.form.acqCustomLabel': { 'zh-CN': '自定义活动 / 合作方名称', 'zh-TW': '自訂活動 / 合作夥伴名稱', en: 'Custom Promo / Partner Name' },
  'plan.form.acqCustomPh': { 'zh-CN': '选填，如 Pixel 11 Pro 赠送', 'zh-TW': '選填，如 Pixel 11 Pro 贈送', en: 'Optional, e.g. Pixel bundle' },
  'plan.form.zeroExtra': { 'zh-CN': '本权益期间无需另付订阅费', 'zh-TW': '本權益期間無需另付訂閱費', en: 'No extra subscription fee during this period' },
  'plan.form.presetLabel': { 'zh-CN': '预设订阅国家与汇率 · 可选快捷套用', 'zh-TW': '預設訂閱國家與匯率 · 可選快速套用', en: 'Region & FX Preset · optional' },
  'plan.form.countryLabel': { 'zh-CN': '账号所在地区 · 仅本地记录', 'zh-TW': '帳號所在地區 · 僅本機記錄', en: 'Account Country · local only' },
  'plan.form.regionLabel': { 'zh-CN': '订阅国家 · 购买与结算地区', 'zh-TW': '訂閱國家 · 購買與結算地區', en: 'Billing Country' },
  'plan.form.currencyLabel': { 'zh-CN': '订阅币种与实付金额', 'zh-TW': '訂閱幣別與實付金額', en: 'Currency & Paid Amount' },
  'plan.form.paidPh': { 'zh-CN': '实付金额', 'zh-TW': '實付金額', en: 'Amount' },
  'plan.form.cycleLabel': { 'zh-CN': '计费周期', 'zh-TW': '計費週期', en: 'Billing Cycle' },
  'plan.form.validEndLabel': { 'zh-CN': '权益到期日', 'zh-TW': '權益到期日', en: 'Expiration Date' },
  'plan.form.noteLabel': { 'zh-CN': '补充说明备注', 'zh-TW': '補充說明備註', en: 'Notes' },
  'plan.form.notePh': { 'zh-CN': '例如：Pixel 11 Pro 赠送 6 个月 / 家庭拼车', 'zh-TW': '例如：Pixel 11 Pro 贈送 6 個月 / 家庭共享', en: 'e.g. Device promo / family sharing' },
  'plan.form.clear': { 'zh-CN': '清除自定义', 'zh-TW': '清除自訂', en: 'Clear custom' },
  'plan.form.cancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
  'plan.form.save': { 'zh-CN': '保存', 'zh-TW': '儲存', en: 'Save' },

  'cost.title': { 'zh-CN': '本期 API 参考金额', 'zh-TW': '本期 API 參考金額', en: 'Period API Reference Cost' },
  'cost.periodTag': { 'zh-CN': '本月自然月', 'zh-TW': '本月自然月', en: 'This Calendar Month' },
  'cost.calendarMonth': { 'zh-CN': '自然月', 'zh-TW': '自然月', en: 'Calendar Month' },
  'cost.periodTagFmt': { 'zh-CN': '{ym} (自然月)', 'zh-TW': '{ym} (自然月)', en: '{ym} (Calendar Month)' },
  'cost.nonPaidBadge': { 'zh-CN': 'API折算 · 非实付', 'zh-TW': 'API換算 · 非實付', en: 'API Est. · Not Billed' },
  'cost.subUnknown': { 'zh-CN': '订阅实付：未填写', 'zh-TW': '訂閱實付：未填寫', en: 'Plan paid: Not set' },
  'cost.btnFill': { 'zh-CN': '补充', 'zh-TW': '補充', en: 'Edit' },
  'cost.btnExpand': { 'zh-CN': '展开详情 ▼', 'zh-TW': '展開詳細資訊 ▼', en: 'Show details ▼' },
  'cost.btnCollapse': { 'zh-CN': '收起详情 ▴', 'zh-TW': '收起詳細資訊 ▴', en: 'Hide details ▴' },
  'cost.scopeLabel': { 'zh-CN': '统计范围:', 'zh-TW': '統計範圍:', en: 'Scope:' },
  'cost.scopePeriod': { 'zh-CN': '本期', 'zh-TW': '本期', en: 'This period' },
  'cost.scopeAll': { 'zh-CN': '全量历史', 'zh-TW': '完整歷史紀錄', en: 'All history' },
  'cost.modeLabel': { 'zh-CN': '估值模式:', 'zh-TW': '估算模式:', en: 'Pricing mode:' },
  'cost.modeRef': { 'zh-CN': '参考模型估算', 'zh-TW': '參考模型估算', en: 'Reference model' },
  'cost.modeHybrid': { 'zh-CN': '混合模式', 'zh-TW': '混合模式', en: 'Hybrid' },
  'cost.modeIdentified': { 'zh-CN': '仅已识别模型', 'zh-TW': '僅已識別模型', en: 'Identified only' },
  'cost.card.input': { 'zh-CN': '输入 Token', 'zh-TW': '輸入 Token', en: 'Input Tokens' },
  'cost.card.cache': { 'zh-CN': '缓存读取 (优惠)', 'zh-TW': '快取讀取 (優惠)', en: 'Cache Read (discounted)' },
  'cost.card.output': { 'zh-CN': '输出 Token', 'zh-TW': '輸出 Token', en: 'Output Tokens' },
  'cost.analyzing': { 'zh-CN': '正在分析请求模型与计价覆盖率…', 'zh-TW': '正在分析請求模型與計價覆蓋率…', en: 'Analyzing model calls and pricing coverage…' },
  'cost.disclaimer': {
    'zh-CN': '注：此折算反映按公开零售价调用同等资源之费用，包月订阅/活动赠送与 API 零售非同类计费模式，该差额不等于真实节省现金；缓存读取按 10% 优惠计价；不含缓存存储费与搜索落地费用. 缓存可在多次请求中重复读取相同上下文，该总量不代表独立文本量或用户输入字数.',
    'zh-TW': '註：此換算反映依公開零售價呼叫同等資源之費用，包月訂閱/活動贈送與 API 零售非同類計費模式，該差額不等於真實節省現金；快取讀取依 10% 優惠計價；不含快取儲存費與搜尋落地費用. 快取可在多次請求中重複讀取相同上下文，該總量不代表獨立文字量或使用者輸入字數.',
    en: 'Note: Estimates reflect public API retail rates for equivalent usage. Subscriptions/promos differ from pay-as-you-go API billing; differences do not equal cash saved. Cache reads are priced at 10%; storage and grounding fees are excluded. Repeated cache reads do not represent unique text.'
  },

  'tokens.titleCost': { 'zh-CN': 'API 价格折算', 'zh-TW': 'API 價格換算', en: 'API Equivalent Cost' },
  'tokens.firstUse': { 'zh-CN': '首次使用：{date}', 'zh-TW': '首次使用：{date}', en: 'First use: {date}' },
  'tokens.heat.presetLabel': { 'zh-CN': '5 档色阶预设：', 'zh-TW': '5 檔色階預設：', en: '5-step presets:' },
  'tokens.heat.presetPurple': { 'zh-CN': '紫色系', 'zh-TW': '紫色系', en: 'Purple' },
  'tokens.heat.presetYellow': { 'zh-CN': '黄色系', 'zh-TW': '黃色系', en: 'Yellow' },
  'tokens.heat.presetGreen': { 'zh-CN': '绿色系', 'zh-TW': '綠色系', en: 'Green' },
  'tokens.heat.presetBlue': { 'zh-CN': '蓝色系', 'zh-TW': '藍色系', en: 'Blue' },
  'tokens.heat.presetRed': { 'zh-CN': '红色系', 'zh-TW': '紅色系', en: 'Red' },
  'tokens.heat.customTitle': { 'zh-CN': '5 档逐格独立自定义（点击任意一格或图例「少 ▢▢▢▢▢ 多」单独调色，可设 5 种不同颜色）：', 'zh-TW': '5 檔逐格獨立自訂（點擊任意一格或圖例「少 ▢▢▢▢▢ 多」單獨調色，可設 5 種不同顏色）：', en: 'Customize each of the 5 steps independently:' },
  'tokens.heat.resetLvls': { 'zh-CN': '恢复 5 档预设', 'zh-TW': '還原 5 檔預設', en: 'Reset 5 steps' },
  'tokens.heat.lvl0': { 'zh-CN': '1档 · 少/无', 'zh-TW': '1檔 · 少/無', en: 'L1 · None/Min' },
  'tokens.heat.lvl1': { 'zh-CN': '2档 · 低', 'zh-TW': '2檔 · 低', en: 'L2 · Low' },
  'tokens.heat.lvl2': { 'zh-CN': '3档 · 中', 'zh-TW': '3檔 · 中', en: 'L3 · Med' },
  'tokens.heat.lvl3': { 'zh-CN': '4档 · 高', 'zh-TW': '4檔 · 高', en: 'L4 · High' },
  'tokens.heat.lvl4': { 'zh-CN': '5档 · 多/峰', 'zh-TW': '5檔 · 多/尖峰', en: 'L5 · Peak' },
  'tokens.heat.btnPreset': { 'zh-CN': '预设', 'zh-TW': '預設', en: 'Preset' },
  'tokens.heat.lowEnd': { 'zh-CN': '色阶「少」端颜色（自动插值）', 'zh-TW': '色階「少」端顏色（自動插值）', en: 'Low end color (auto-interpolated)' },
  'tokens.heat.highEnd': { 'zh-CN': '色阶「多」端颜色（自动插值）', 'zh-TW': '色階「多」端顏色（自動插值）', en: 'High end color (auto-interpolated)' },
  'tokens.heat.panelBg': { 'zh-CN': '面板与菜单统一背景色', 'zh-TW': '面板與選單統一背景色', en: 'Unified panel background' },
  'tokens.heat.accentColors': { 'zh-CN': '累计与强调指标色', 'zh-TW': '累計與強調指標色', en: 'Total & accent colors' },
  'tokens.colors.followTheme': { 'zh-CN': '跟随主题', 'zh-TW': '跟隨佈景主題', en: 'Follow theme' },

  'cost.titleAll': { 'zh-CN': '全量 API 参考金额', 'zh-TW': '全量 API 參考金額', en: 'All-Time API Reference Cost' },
  'cost.allHistory': { 'zh-CN': '全历史累计', 'zh-TW': '全歷史累計', en: 'All history' },
  'cost.approx': { 'zh-CN': '约 ${val}', 'zh-TW': '約 ${val}', en: '~${val}' },
  'cost.notReady': { 'zh-CN': '数据未就绪', 'zh-TW': '資料尚未就緒', en: 'Not ready' },
  'cost.noRecords': { 'zh-CN': '暂无记录', 'zh-TW': '暫無記錄', en: 'No records' },
  'cost.unpriced': { 'zh-CN': '暂无法估值', 'zh-TW': '暫無法估值', en: 'Unpriced' },
  'cost.refSub': { 'zh-CN': '统一按 {model} 估算 (输入 ${in} / 缓存 ${ca} / 输出 ${out} 每百万 Token)', 'zh-TW': '統一依 {model} 估算 (輸入 ${in} / 快取 ${ca} / 輸出 ${out} 每百萬 Token)', en: 'Estimated via {model} (In ${in} / Cache ${ca} / Out ${out} per 1M)' },
  'cost.hybridSub': { 'zh-CN': '混合模式：已识别 ${known} + 未知折算 ${res}', 'zh-TW': '混合模式：已識別 ${known} + 未知換算 ${res}', en: 'Hybrid: Identified ${known} + Residual ${res}' },
  'cost.hybridBadge': { 'zh-CN': '混合模式折算', 'zh-TW': '混合模式換算', en: 'Hybrid mode' },
  'cost.identSub': { 'zh-CN': '仅计入 {n} 条已知真实模型调用', 'zh-TW': '僅計入 {n} 筆已知真實模型呼叫', en: 'Only {n} identified model call(s) included' },
  'cost.identSubNone': { 'zh-CN': '当前范围内请求缺少模型型号（未按 $0 计入）', 'zh-TW': '目前範圍內請求缺少模型型號（未按 $0 計入）', en: 'Requests lack model IDs (not counted as $0)' },
  'cost.covPct': { 'zh-CN': '{pct}% 计价覆盖', 'zh-TW': '{pct}% 計價覆蓋', en: '{pct}% priced' },
  'cost.tokCacheDiscount': { 'zh-CN': '{tok} tok (优惠)', 'zh-TW': '{tok} tok (優惠)', en: '{tok} tok (disc.)' },
  'cost.tokResidual': { 'zh-CN': '剩余 {tok} tok', 'zh-TW': '剩餘 {tok} tok', en: 'Rem. {tok} tok' },
  'cost.usageSummary': { 'zh-CN': '累计处理 Token: {total} (含 {cache} 缓存读取)', 'zh-TW': '累計處理 Token: {total} (含 {cache} 快取讀取)', en: 'Total tokens: {total} (incl. {cache} cache)' },
  'cost.diffAll': { 'zh-CN': '全量累计不直接与单月费用做差额比较 · 避免跨月虚高', 'zh-TW': '全量累計不直接與單月費用做差額比較 · 避免跨月虛高', en: 'All-time totals are not compared against monthly fees' },
  'cost.diffFree': { 'zh-CN': '与此 API 方案参考差额 约 +${val} (免费权益使用中 · 不计算无限倍数)', 'zh-TW': '與此 API 方案參考差額 約 +${val} (免費權益使用中 · 不計算無限倍數)', en: 'Diff vs API: ~+${val} (free promo active)' },
  'cost.diffPaid': { 'zh-CN': '与此 API 方案参考差额 {sign}${val} (API折算 - 实际支出 · 仅供参考比较)', 'zh-TW': '與此 API 方案參考差額 {sign}${val} (API換算 - 實際支出 · 僅供參考比較)', en: 'Diff vs API: {sign}${val} (API est. - paid · reference only)' },
  'cost.diffUnknown': { 'zh-CN': '跨币种或实付未知 · 并列展示不计算差额', 'zh-TW': '跨幣別或實付未知 · 並列顯示不計算差額', en: 'Cross-currency or paid amount unknown' },
  'cost.subLineFree': { 'zh-CN': '订阅额外实付：{sym}0 ({src})', 'zh-TW': '訂閱額外實付：{sym}0 ({src})', en: 'Extra plan paid: {sym}0 ({src})' },
  'cost.subLinePaid': { 'zh-CN': '订阅实付：{sym}{val}{cny} ({cycle}{exp})', 'zh-TW': '訂閱實付：{sym}{val}{cny} ({cycle}{exp})', en: 'Plan paid: {sym}{val}{cny} ({cycle}{exp})' },
  'cost.breakdownPrefix': { 'zh-CN': '已识别真实模型明细：{details}{note}.', 'zh-TW': '已識別真實模型明細：{details}{note}.', en: 'Identified models: {details}{note}.' },
  'cost.breakdownNone': { 'zh-CN': '暂无已匹配真实模型', 'zh-TW': '暫無已匹配真實模型', en: 'No matched model calls yet' },
  'tokens.dailyAvg': { 'zh-CN': ' · 日均 ${val}', 'zh-TW': ' · 日均 ${val}', en: ' · Avg ${val}/d' },
  'tokens.firstUseNone': { 'zh-CN': '首次使用：--', 'zh-TW': '首次使用：--', en: 'First use: --' },
  'tokens.srcAllLabel': { 'zh-CN': '全部来源', 'zh-TW': '全部來源', en: 'All Sources' },
  'tokens.srcDesktopLabel': { 'zh-CN': '桌面端', 'zh-TW': '桌面端', en: 'Desktop' },

  'models.status.savedPendingDispatch': { 'zh-CN': '已保存，下一次发送时尝试应用', 'zh-TW': '已儲存，下一次發送時嘗試套用', en: 'Saved; will attempt to apply on next message' },
  'models.status.dispatchedPendingConfirm': { 'zh-CN': '已发送设置，等待确认', 'zh-TW': '已發送設定，等待確認', en: 'Setting dispatched; awaiting confirmation' },
  'models.status.confirmed': { 'zh-CN': '实际预算已确认', 'zh-TW': '實際預算已確認', en: 'Observed budget confirmed' },
  'models.status.mismatch': { 'zh-CN': '未生效：目标值与观测值不一致', 'zh-TW': '未生效：目標值與觀測值不一致', en: 'Not active: target differs from observed budget' },
  'panel.ctx.currentModelUnconfirmed': { 'zh-CN': '当前会话模型待确认，请在输入框选择模型或发送消息', 'zh-TW': '目前工作階段模型待確認，請在輸入框選擇模型或發送訊息', en: 'Active model pending confirmation; select a model or send a message' },
  'models.card.targetTitle': { 'zh-CN': '目标设置', 'zh-TW': '目標設定', en: 'Target Setting' },
  'models.card.actualRequestTitle': { 'zh-CN': '实际请求值', 'zh-TW': '實際請求值', en: 'Actual Request' },
  'models.card.convoIdTitle': { 'zh-CN': '对应会话', 'zh-TW': '對應工作階段', en: 'Conversation' },
  'models.card.convoIdSide': { 'zh-CN': '发生调用的会话标识', 'zh-TW': '觸發呼叫的工作階段識別碼', en: 'Conversation ID of call' },
  'models.card.diagnosisTitle': { 'zh-CN': '生效诊断', 'zh-TW': '生效診斷', en: 'Diagnosis' },
  'models.card.diagnosisSide': { 'zh-CN': '目标值与观测值比对结果', 'zh-TW': '目標值與觀測值比對結果', en: 'Target vs. observed comparison' },
  'models.card.modelUnavailable': { 'zh-CN': '不可用', 'zh-TW': '不可用', en: 'Unavailable' },
  'models.card.modelHistorical': { 'zh-CN': '历史归档', 'zh-TW': '歷史歸檔', en: 'Historical' },
  'models.pref.none': { 'zh-CN': '未单独设置（使用默认）', 'zh-TW': '未單獨設定（使用預設）', en: 'Not set (Default)' },
  'models.pref.noneShort': { 'zh-CN': '默认', 'zh-TW': '預設', en: 'Default' },
  'models.pref.inconsistent': { 'zh-CN': '档位设置不一致', 'zh-TW': '檔位設定不一致', en: 'Effort mismatch' },
  'models.card.waiting': { 'zh-CN': '等待读取模型…', 'zh-TW': '等待讀取模型…', en: 'Waiting for model…' },
  'models.card.effortsEmpty': { 'zh-CN': '可用档位：—', 'zh-TW': '可用檔位：—', en: 'Efforts: —' },
  'models.card.effortsList': { 'zh-CN': '可用档位：{list}', 'zh-TW': '可用檔位：{list}', en: 'Efforts: {list}' },
  'models.card.effortStandard': { 'zh-CN': '可用档位：标准', 'zh-TW': '可用檔位：標準', en: 'Efforts: Standard' },
  'models.card.sessionEffort': { 'zh-CN': '当前会话：{effort}', 'zh-TW': '目前會話：{effort}', en: 'Session: {effort}' },
  'models.card.unknownEffort': { 'zh-CN': '未知档位', 'zh-TW': '未知檔位', en: 'Unknown Effort' },
  'models.toast.savedUniform': { 'zh-CN': '已为该模型保存统一设置.', 'zh-TW': '已為該模型儲存統一設定.', en: 'Saved uniform setting for this model.' },
  'models.toast.saveFailed': { 'zh-CN': '保存统一设置失败：{err}', 'zh-TW': '儲存統一設定失敗：{err}', en: 'Failed to save uniform setting: {err}' },
  'models.input.phFollow': { 'zh-CN': '当前为跟随模型（可点 512K 或输入整数）', 'zh-TW': '目前為跟隨模型（可點 512K 或輸入整數）', en: 'Follow model (click 512K or enter integer)' },
  'models.input.phDefault': { 'zh-CN': '当前为默认（可点 512K 或输入整数）', 'zh-TW': '目前為預設（可點 512K 或輸入整數）', en: 'Default (click 512K or enter integer)' },
  'models.input.validFixed': { 'zh-CN': '将设定固定长度：{short}（{full} tokens）', 'zh-TW': '將設定固定長度：{short}（{full} tokens）', en: 'Will set fixed limit: {short} ({full} tokens)' },
  'models.err.noSettingsBridge': { 'zh-CN': '未连接到宿主设置桥接', 'zh-TW': '未連線到宿主設定橋接', en: 'Not connected to host settings bridge' },
  'models.err.noApplyBridge': { 'zh-CN': '未连接到客户端设置桥接', 'zh-TW': '未連線到用戶端設定橋接', en: 'Not connected to client settings bridge' },
  'models.err.noModels': { 'zh-CN': '尚未检测到可选模型，请先开启对话或等待列表读取.', 'zh-TW': '尚未偵測到可選模型，請先開啟對話或等待清單讀取.', en: 'No models detected yet. Start a chat or wait for the list.' },
  'models.err.saveFailed': { 'zh-CN': '保存失败', 'zh-TW': '儲存失敗', en: 'Save failed' },
  'models.status.line': { 'zh-CN': '当前状态：{badge} · 配置：{mode}', 'zh-TW': '目前狀態：{badge} · 設定：{mode}', en: 'Status: {badge} · Mode: {mode}' },
  'status.client.unavailable': { 'zh-CN': '当前环境无法读取客户端状态', 'zh-TW': '目前環境無法讀取用戶端狀態', en: 'Unable to read client status in this environment' },
  'models.status.restartMismatch': { 'zh-CN': '重启后读到的设置与目标不同（实际：{actual}）', 'zh-TW': '重啟後讀到的設定與目標不同（實際：{actual}）', en: 'Post-restart config differs from target (actual: {actual})' },
  'models.meta.targetDesktop': { 'zh-CN': '桌面端核心服务', 'zh-TW': '桌面端核心服務', en: 'Desktop Core Service' },
  'models.meta.targetDesktopArch': { 'zh-CN': '桌面端核心服务 ({arch})', 'zh-TW': '桌面端核心服務 ({arch})', en: 'Desktop Core Service ({arch})' },
  'models.meta.archUnknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'models.meta.backupStale': { 'zh-CN': '客户端已更新，历史备份已过期', 'zh-TW': '用戶端已更新，歷史備份已過期', en: 'Client updated; legacy backup expired' },
  'models.meta.backupReady': { 'zh-CN': '已自动备份原始文件', 'zh-TW': '已自動備份原始檔案', en: 'Original binary backed up' },
  'models.meta.backupNone': { 'zh-CN': '尚未产生备份（首次修改前自动备份）', 'zh-TW': '尚未產生備份（首次修改前自動備份）', en: 'No backup yet (created before first patch)' },
  'models.credit.openedBrowser': { 'zh-CN': '已在系统默认浏览器中打开原作者帖子', 'zh-TW': '已在系統預設瀏覽器中開啟原作者貼文', en: 'Opened author thread in default browser' },
  'models.credit.openFallback': { 'zh-CN': '无法直接唤起外部浏览器，原作者帖子链接已复制到剪贴板，可直接在浏览器粘贴访问.', 'zh-TW': '無法直接開啟外部瀏覽器，原作者貼文連結已複製到剪貼簿，可直接在瀏覽器貼上存取.', en: 'Could not launch browser; link copied to clipboard.' },
  'models.credit.copiedLink': { 'zh-CN': '已复制原作者帖子链接', 'zh-TW': '已複製原作者貼文連結', en: 'Author thread link copied' },

  'diag.ctx.badge': { 'zh-CN': '超限', 'zh-TW': '超限', en: 'Limit' },
  'diag.ctx.amount': { 'zh-CN': '服务端超限', 'zh-TW': '伺服器端超限', en: 'Server Limit' },
  'diag.ctx.keyBadge': { 'zh-CN': '已超限', 'zh-TW': '已超限', en: 'Exceeded' },
  'diag.ctx.hover': { 'zh-CN': ' · 100% 已溢出', 'zh-TW': ' · 100% 已超限', en: ' · 100% overflow' },
  'diag.ctx.tipTitle': { 'zh-CN': '上下文窗口（超限告警）：', 'zh-TW': 'Context 視窗（超限警示）：', en: 'Context Window (Exceeded):' },
  'diag.ctx.tipPct': { 'zh-CN': '100% 已用（已超出上限）', 'zh-TW': '100% 已用（已超出上限）', en: '100% used (exceeded)' },
  'diag.ctx.tipDetailLim': { 'zh-CN': '已超上限，共 {lim} token', 'zh-TW': '已超上限，共 {lim} token', en: 'Exceeded {lim} tokens' },
  'diag.ctx.tipDetailDef': { 'zh-CN': '服务端已拒绝输入（超出容量上限）', 'zh-TW': '伺服器端已拒絕輸入（超出容量上限）', en: 'Input rejected by server (over limit)' },
  'diag.ctx.status': { 'zh-CN': '服务端已拒绝：输入超限{lim}. 本地估算不可靠，需精简或新建会话.', 'zh-TW': '伺服器端已拒絕：輸入超限{lim}. 本機估算不可靠，需精簡或新建會話.', en: 'Server rejected: input exceeded{lim}. Trim context or start a new chat.' },
  'diag.ctx.statusLim': { 'zh-CN': '（上限 {lim} tokens）', 'zh-TW': '（上限 {lim} tokens）', en: ' (limit {lim} tokens)' },
  'diag.ctx.takeaway': { 'zh-CN': '✕ 已超出服务端最大限制{lim}，当前对话已被拒绝. 需精简或新建会话.', 'zh-TW': '✕ 已超出伺服器端最大限制{lim}，目前對話已被拒絕. 需精簡或新建會話.', en: '✕ Exceeded server max limit{lim}; current chat rejected. Trim or start new chat.' },
  'diag.quota.badge': { 'zh-CN': '额度耗尽', 'zh-TW': '額度耗盡', en: 'Quota' },
  'diag.quota.amount': { 'zh-CN': '额度耗尽', 'zh-TW': '額度耗盡', en: 'Out of Quota' },
  'diag.quota.hover': { 'zh-CN': ' · 模型额度用尽，可切换模型', 'zh-TW': ' · 模型配額用盡，可切換模型', en: ' · Model quota exhausted' },
  'diag.quota.tipTitle': { 'zh-CN': '模型额度（额度耗尽）：', 'zh-TW': '模型額度（額度耗盡）：', en: 'Model Quota (Exhausted):' },
  'diag.quota.tipPct': { 'zh-CN': '当前模型配额已用尽', 'zh-TW': '目前模型配額已用盡', en: 'Current model quota exhausted' },
  'diag.quota.reset': { 'zh-CN': '，预计将于 {time} 重置', 'zh-TW': '，預計將於 {time} 重置', en: ', resets around {time}' },
  'diag.quota.tipDetail': { 'zh-CN': '{pool}额度已耗尽{reset}. 可手动切换至其他可用模型', 'zh-TW': '{pool}額度已耗盡{reset}. 可手動切換至其他可用模型', en: '{pool} quota exhausted{reset}. Switch to another model.' },
  'diag.quota.status': { 'zh-CN': '模型额度耗尽：{pool}额度已耗尽{reset}. 可手动切换至其他可用模型.', 'zh-TW': '模型額度耗盡：{pool}額度已耗盡{reset}. 可手動切換至其他可用模型.', en: 'Quota exhausted: {pool} quota depleted{reset}. Switch to another model.' },
  'diag.quota.takeaway': { 'zh-CN': '✕ {pool}额度已耗尽{reset}. 可手动切换至其他可用模型继续对话.', 'zh-TW': '✕ {pool}額度已耗盡{reset}. 可手動切換至其他可用模型繼續對話.', en: '✕ {pool} quota exhausted{reset}. Switch to another model to continue.' },
  'diag.rate.badge': { 'zh-CN': '限流', 'zh-TW': '限流', en: '429' },
  'diag.rate.amount': { 'zh-CN': '请求限流', 'zh-TW': '請求限流', en: 'Rate Limited' },
  'diag.rate.hover': { 'zh-CN': ' · 触发频率限制，请稍候', 'zh-TW': ' · 已達速率限制，請稍候', en: ' · Rate limited, wait a moment' },
  'diag.rate.tipTitle': { 'zh-CN': '请求限制（请求过频）：', 'zh-TW': '請求限制（請求過頻）：', en: 'Rate Limit (Too Many Requests):' },
  'diag.rate.tipPct': { 'zh-CN': '触发服务端频率限制（429）', 'zh-TW': '觸發伺服器端頻率限制（429）', en: 'Server rate limit (429)' },
  'diag.rate.retry': { 'zh-CN': '（建议等待 {sec} 秒）', 'zh-TW': '（建議等待 {sec} 秒）', en: ' (retry in {sec}s)' },
  'diag.rate.tipDetail': { 'zh-CN': '请求过于频繁{retry}，请稍候重试', 'zh-TW': '請求過於頻繁{retry}，請稍候重試', en: 'Too many requests{retry}, try again later' },
  'diag.rate.status': { 'zh-CN': '请求频率限制：请求过于频繁，触发服务端限制（429）{retry}. 稍候重试即可恢复.', 'zh-TW': '請求頻率限制：請求過於頻繁，觸發伺服器端限制（429）{retry}. 稍候重試即可恢復.', en: 'Rate limited (429){retry}. Wait and retry.' },
  'diag.rate.takeaway': { 'zh-CN': '触发服务端请求频率限制（HTTP 429）{retry}，短时间内发送请求过多，稍候重试即可恢复.', 'zh-TW': '觸發伺服器端請求頻率限制（HTTP 429）{retry}，短時間內發送請求過多，稍候重試即可恢復.', en: 'HTTP 429 rate limit{retry}. Wait briefly and retry.' },
  'diag.net.defDiag': { 'zh-CN': '连接中断或超时', 'zh-TW': '連線中斷或逾時', en: 'Connection dropped or timed out' },
  'diag.net.badge': { 'zh-CN': '网络', 'zh-TW': '網路', en: 'Network' },
  'diag.net.amount': { 'zh-CN': '网络故障', 'zh-TW': '網路故障', en: 'Network Error' },
  'diag.net.hover': { 'zh-CN': ' · 连接异常，请检查网络', 'zh-TW': ' · 連線異常，請檢查網路', en: ' · Connection error, check network' },
  'diag.net.tipTitle': { 'zh-CN': '网络连接（连接故障）：', 'zh-TW': '網路連線（連線故障）：', en: 'Network (Connection Failed):' },
  'diag.net.tipPct': { 'zh-CN': '网络连接失败或超时', 'zh-TW': '網路連線失敗或逾時', en: 'Connection failed or timed out' },
  'diag.net.tipDetail': { 'zh-CN': '连接异常（{diag}）. 请检查本地网络代理与连接', 'zh-TW': '連線異常（{diag}）. 請檢查本機網路代理與連線', en: 'Connection error ({diag}). Check proxy & network.' },
  'diag.net.status': { 'zh-CN': '网络连接异常：{diag}. 请检查本地网络代理与网络链路设置.', 'zh-TW': '網路連線異常：{diag}. 請檢查本機網路代理與網路鏈路設定.', en: 'Network error: {diag}. Check local proxy and network settings.' },
  'diag.net.takeaway': { 'zh-CN': '✕ 网络连接出现异常（{diag}）. 请检查本地网络代理与链路状态.', 'zh-TW': '✕ 網路連線出現異常（{diag}）. 請檢查本機網路代理與鏈路狀態.', en: '✕ Network error ({diag}). Check proxy and connection.' },
  'diag.auth.badge': { 'zh-CN': '认证', 'zh-TW': '認證', en: 'Auth' },
  'diag.auth.amount': { 'zh-CN': '认证失败', 'zh-TW': '認證失敗', en: 'Auth Failed' },
  'diag.auth.keyBadge': { 'zh-CN': '认证异常', 'zh-TW': '認證異常', en: 'Auth Error' },
  'diag.auth.hover': { 'zh-CN': ' · 权限不足或登录异常', 'zh-TW': ' · 權限不足或登入異常', en: ' · Unauthorized or session expired' },
  'diag.auth.tipTitle': { 'zh-CN': '账号权限（身份异常）：', 'zh-TW': '帳號權限（身分異常）：', en: 'Account Auth (Error):' },
  'diag.auth.tipPct': { 'zh-CN': '身份认证失败或缺少权限', 'zh-TW': '身分認證失敗或缺少權限', en: 'Authentication failed or unauthorized' },
  'diag.auth.tipDetail': { 'zh-CN': '身份认证失败或无权限访问，请检查账号登录状态', 'zh-TW': '身分認證失敗或無權限存取，請檢查帳號登入狀態', en: 'Auth failed or no access. Check sign-in status.' },
  'diag.auth.status': { 'zh-CN': '身份认证失败或无访问权限，请检查账号登录状态或订阅权限.', 'zh-TW': '身分認證失敗或無存取權限，請檢查帳號登入狀態或訂閱權限.', en: 'Authentication failed or unauthorized (401/403). Check account sign-in.' },
  'diag.auth.takeaway': { 'zh-CN': '✕ 身份认证失败或无访问权限（401/403）. 请检查账号登录状态或订阅权限.', 'zh-TW': '✕ 身分認證失敗或無存取權限（401/403）. 請檢查帳號登入狀態或訂閱權限.', en: '✕ Auth failed or forbidden (401/403). Check account sign-in or plan.' },
  'diag.svc.badge': { 'zh-CN': '服务异常', 'zh-TW': '服務異常', en: '503' },
  'diag.svc.amount': { 'zh-CN': '服务受限', 'zh-TW': '服務受限', en: 'Unavailable' },
  'diag.svc.hover': { 'zh-CN': ' · 服务端繁忙，请稍候', 'zh-TW': ' · 伺服器端繁忙，請稍候', en: ' · Server overloaded, wait briefly' },
  'diag.svc.tipTitle': { 'zh-CN': '服务端状态（服务受限）：', 'zh-TW': '伺服器端狀態（服務受限）：', en: 'Service Status (Unavailable):' },
  'diag.svc.tipPct': { 'zh-CN': '模型服务暂不可用或过载', 'zh-TW': '模型服務暫不可用或過載', en: 'Model service overloaded or unavailable' },
  'diag.svc.tipDetail': { 'zh-CN': '服务端暂时过载或维护中，请稍后重试', 'zh-TW': '伺服器端暫時過載或維護中，請稍後重試', en: 'Server overloaded or under maintenance. Retry later.' },
  'diag.svc.status': { 'zh-CN': '模型服务暂不可用或处于高负载（503/Overloaded），请稍后重试.', 'zh-TW': '模型服務暫無法使用或處於高負載（503/Overloaded），請稍後重試.', en: 'Model service unavailable or overloaded (503). Retry later.' },
  'diag.svc.takeaway': { 'zh-CN': '服务端暂时不可用或处于高负载（503/Overloaded），请稍后重试.', 'zh-TW': '伺服器端暫時不可用或處於高負載（503/Overloaded），請稍後重試.', en: 'Service unavailable or overloaded (503). Retry later.' },
  'diag.cancel.badge': { 'zh-CN': '已中断', 'zh-TW': '已中斷', en: 'Interrupted' },
  'diag.cancel.amount': { 'zh-CN': '上次中断', 'zh-TW': '上次中斷', en: 'Interrupted' },
  'diag.cancel.hover': { 'zh-CN': ' · 最近一次请求已中断', 'zh-TW': ' · 最近一次請求已中斷', en: ' · Last recorded request interrupted' },
  'diag.cancel.tipTitle': { 'zh-CN': '最近一次请求（已中断）：', 'zh-TW': '最近一次請求（已中斷）：', en: 'Last recorded request (Interrupted):' },
  'diag.cancel.tipPct': { 'zh-CN': '该请求已中断或取消', 'zh-TW': '該請求已中斷或取消', en: 'That request was interrupted or cancelled' },
  'diag.cancel.tipDetail': { 'zh-CN': '仅凭此记录无法确定取消来源或当前请求状态.', 'zh-TW': '僅憑此記錄無法確定取消來源或目前請求狀態.', en: 'This record does not identify who cancelled the request or describe the current request.' },
  'diag.cancel.status': { 'zh-CN': '最近一次请求已中断；当前请求状态请以聊天界面为准.', 'zh-TW': '最近一次請求已中斷；目前請求狀態請以聊天介面為準.', en: 'Last recorded request interrupted; check the chat for the current request state.' },
  'diag.cancel.takeaway': { 'zh-CN': '最近一次记录为请求中断，不代表当前请求失败.', 'zh-TW': '最近一次記錄為請求中斷，不代表目前請求失敗.', en: 'A recorded request was interrupted; check the chat for the current request state.' },
  'diag.quota.defPool': { 'zh-CN': '当前模型', 'zh-TW': '目前模型', en: 'Current model' },
  'diag.unknown.badge': { 'zh-CN': '待确认', 'zh-TW': '待確認', en: 'Error' },
  'diag.unknown.amount': { 'zh-CN': '请求异常', 'zh-TW': '請求異常', en: 'Request Error' },
  'diag.unknown.keyBadge': { 'zh-CN': '原因待确认', 'zh-TW': '原因待確認', en: 'Unconfirmed' },
  'diag.unknown.hover': { 'zh-CN': ' · 失败原因待确认', 'zh-TW': ' · 失敗原因待確認', en: ' · Reason unconfirmed' },
  'diag.unknown.tipTitle': { 'zh-CN': '请求状态（原因待确认）：', 'zh-TW': '請求狀態（原因待確認）：', en: 'Request Status (Unconfirmed):' },
  'diag.unknown.tipPct': { 'zh-CN': '最近请求失败（原因未知）', 'zh-TW': '最近請求失敗（原因未知）', en: 'Recent request failed (unknown reason)' },
  'diag.unknown.tipDetail': { 'zh-CN': '当前无法确认具体原因（{diag}）', 'zh-TW': '目前無法確認具體原因（{diag}）', en: 'Cannot confirm exact reason ({diag})' },
  'diag.unknown.status': { 'zh-CN': '最近请求遇到错误，当前无法独立确认具体原因（{diag}）.', 'zh-TW': '最近請求遇到錯誤，目前無法獨立確認具體原因（{diag}）.', en: 'Recent request failed; cannot confirm exact reason ({diag}).' },
  'diag.unknown.takeaway': { 'zh-CN': '✕ 最近请求遇到错误，当前无法独立确认具体原因（{diag}）.', 'zh-TW': '✕ 最近請求遇到錯誤，目前無法獨立確認具體原因（{diag}）.', en: '✕ Recent request failed; cannot confirm exact reason ({diag}).' },

  'tokens.badge.today': { 'zh-CN': ' · 今日 {val}', 'zh-TW': ' · 今日 {val}', en: ' · Today {val}' },
  'common.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'common.notProvided': { 'zh-CN': '未提供', 'zh-TW': '未提供', en: 'Not provided' },
  'common.loading': { 'zh-CN': '读取中...', 'zh-TW': '讀取中...', en: 'Loading...' },
  'common.noData': { 'zh-CN': '暂无数据', 'zh-TW': '暫無資料', en: 'No data' },
  'tokens.heat.firstUsePlaceholder': { 'zh-CN': '首次使用：--', 'zh-TW': '首次使用：--', en: 'First use: --' },
  'tokens.card.costPlaceholder': { 'zh-CN': '≈ $0.00 (¥0.00) · 日均 $0.00', 'zh-TW': '≈ $0.00 (HK$0 / NT$0) · 日均 $0.00', en: '≈ $0.00 · Avg $0.00/d' },
  'tokens.heat.costPlaceholder': { 'zh-CN': '≈ $0.00 (¥0.00)', 'zh-TW': '≈ $0.00 (HK$0 / NT$0)', en: '≈ $0.00' },
  'tokens.heat.activeAvgPlaceholder': { 'zh-CN': '$0.00 (0天)', 'zh-TW': '$0.00 (0天)', en: '$0.00 (0d)' },
  'tokens.card.todaySub': { 'zh-CN': '{n} 会话实时累加', 'zh-TW': '{n} 會話即時累加', en: '{n} chat(s) live' },
  'tokens.card.monthSub': { 'zh-CN': '日均约 {val}', 'zh-TW': '日均約 {val}', en: '~{val}/day avg' },
  'tokens.card.yearSub': { 'zh-CN': '{n} 天活动记录', 'zh-TW': '{n} 天活動記錄', en: '{n} active day(s)' },
  'tokens.range.month': { 'zh-CN': '{y}年{m}月', 'zh-TW': '{y}年{m}月', en: '{y}-{m}' },
  'tokens.range.year': { 'zh-CN': '{y}年', 'zh-TW': '{y}年', en: '{y}' },
  'tokens.range.yearToToday': { 'zh-CN': '{y}年（1月1日–今天）', 'zh-TW': '{y}年（1月1日–今天）', en: '{y} (Jan 1 – Today)' },
  'heatmap.pop.inProgress': { 'zh-CN': '（进行中）', 'zh-TW': '（進行中）', en: ' (Current)' },
  'heatmap.pop.peak': { 'zh-CN': '（年度峰值）', 'zh-TW': '（年度尖峰）', en: ' (Peak)' },
  'heatmap.pop.future': { 'zh-CN': '未来月份（尚未产生用量）', 'zh-TW': '未來月份（尚無用量）', en: 'Future month (no usage)' },
  'heatmap.pop.monthlyDet': { 'zh-CN': '月度合计 · 折合日均 ${avg} (活跃 {days} 天)', 'zh-TW': '月度合計 · 折合日均 ${avg} (活躍 {days} 天)', en: 'Monthly Total · Avg ${avg}/d ({days} active days)' },
  'cost.subSpendLabel': { 'zh-CN': '本人同期实际支出', 'zh-TW': '本人同期實際支出', en: 'Your Actual Spend' },
  'cost.freePromo': { 'zh-CN': '免费活动', 'zh-TW': '免費活動', en: 'Free promo' },
  'cost.subSpend': { 'zh-CN': '订阅支出', 'zh-TW': '訂閱支出', en: 'Plan spend' },
  'cost.paidLabel': { 'zh-CN': '实付', 'zh-TW': '實付', en: 'Paid' },
  'cost.paidUnknown': { 'zh-CN': '实付未知', 'zh-TW': '實付未知', en: 'Paid unknown' },
  'cost.publicRefMonthly': { 'zh-CN': '公开参考价 ${p}/月（实付未确认）', 'zh-TW': '公開參考價 ${p}/月（實付未確認）', en: 'Public ref ${p}/mo (paid unconfirmed)' },
  'cost.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'cost.noPlanData': { 'zh-CN': '未获取到套餐与实付数据', 'zh-TW': '未取得方案與實付資料', en: 'No plan or spend data available' },
  'cost.allNoCompare': { 'zh-CN': ' · 全量累计不直接对比单月支出', 'zh-TW': ' · 全量累計不直接對比單月支出', en: ' · All-time not compared to monthly spend' },
  'cost.expiredTag': { 'zh-CN': ' · 权益已到期', 'zh-TW': ' · 權益已到期', en: ' · Expired' },
  'cost.freeActive': { 'zh-CN': '{src} · 用户确认 · 免费权益使用中{extra}', 'zh-TW': '{src} · 使用者確認 · 免費權益使用中{extra}', en: '{src} · Confirmed · Free active{extra}' },
  'cost.covFull': { 'zh-CN': '100% 折算覆盖', 'zh-TW': '100% 換算覆蓋', en: '100% priced' },
  'cost.refApprox': { 'zh-CN': '约 ${val}', 'zh-TW': '約 ${val}', en: '~${val}' },

  'colors.resetLevel': { 'zh-CN': '恢复该档预设', 'zh-TW': '還原該檔預設', en: 'Reset step' },
  'colors.followTheme': { 'zh-CN': '跟随主题', 'zh-TW': '跟隨佈景主題', en: 'Follow theme' },
  'colors.lvl0': { 'zh-CN': '色阶第 1 档（少/无用量）', 'zh-TW': '色階第 1 檔（少/無用量）', en: 'Step 1 (None/Min)' },
  'colors.lvl1': { 'zh-CN': '色阶第 2 档（低用量）', 'zh-TW': '色階第 2 檔（低用量）', en: 'Step 2 (Low)' },
  'colors.lvl2': { 'zh-CN': '色阶第 3 档（中等用量）', 'zh-TW': '色階第 3 檔（中等用量）', en: 'Step 3 (Medium)' },
  'colors.lvl3': { 'zh-CN': '色阶第 4 档（高用量）', 'zh-TW': '色階第 4 檔（高用量）', en: 'Step 4 (High)' },
  'colors.lvl4': { 'zh-CN': '色阶第 5 档（多/峰值用量）', 'zh-TW': '色階第 5 檔（多/尖峰用量）', en: 'Step 5 (Peak)' },
  'colors.eyedropperPicked': { 'zh-CN': '已吸取 {hex}', 'zh-TW': '已吸取 {hex}', en: 'Picked {hex}' },
  'colors.eyedropperUnsupported': { 'zh-CN': '当前环境不支持原生吸管，可直接粘贴 HEX', 'zh-TW': '目前環境不支援原生滴管，可直接貼上 HEX 色碼', en: 'Eyedropper unsupported; paste HEX directly' },
  'colors.appliedHex': { 'zh-CN': '已应用 {hex}', 'zh-TW': '已套用 {hex}', en: 'Applied {hex}' },
  'colors.copied': { 'zh-CN': '✓ 已复制 {label}: {val}', 'zh-TW': '✓ 已複製 {label}: {val}', en: '✓ Copied {label}: {val}' },
  'dropdown.countrySearch': { 'zh-CN': '搜索账号所在地区或代码 · 如 美国 TW JP', 'zh-TW': '搜尋帳號所在地區或代碼 · 如 美國 TW JP', en: 'Search country or code · e.g. US, TW, JP' },
  'dropdown.countryEmpty': { 'zh-CN': '未找到匹配的账号所在地区', 'zh-TW': '找不到相符的帳號所在地區', en: 'No matching country found' },
  'dropdown.tierSearch': { 'zh-CN': '搜索套餐规格或档位 · 如 Ultra 5x Pro', 'zh-TW': '搜尋方案規格或檔位 · 如 Ultra 5x Pro', en: 'Search plan tier · e.g. Ultra, 5x, Pro' },
  'dropdown.tierEmpty': { 'zh-CN': '未找到匹配的套餐规格', 'zh-TW': '找不到相符的方案規格', en: 'No matching plan tier found' },
  'dropdown.regionSearch': { 'zh-CN': '搜索订阅国家、货币或缩写 · 如 台湾 澳 USD', 'zh-TW': '搜尋訂閱國家、幣別或縮寫 · 如 台灣 澳 USD', en: 'Search billing region or currency · e.g. TW, USD' },
  'dropdown.regionEmpty': { 'zh-CN': '未找到匹配的订阅国家/地区', 'zh-TW': '找不到相符的訂閱國家/地區', en: 'No matching billing region found' },
  'dropdown.currencySearch': { 'zh-CN': '搜索币种名称或代码 · 如 USD NTD 人民币', 'zh-TW': '搜尋幣別名稱或代碼 · 如 USD NTD 台幣', en: 'Search currency code or name · e.g. USD, CNY' },
  'dropdown.currencyEmpty': { 'zh-CN': '未找到匹配的币种', 'zh-TW': '未找到匹配的幣別', en: 'No matching currency found' },
  'dropdown.autoSaved': { 'zh-CN': '✓ 已自动保存', 'zh-TW': '✓ 已自動儲存', en: '✓ Auto-saved' },
  'dropdown.saveFailed': { 'zh-CN': '保存失败', 'zh-TW': '儲存失敗', en: 'Save failed' },
  'dropdown.saveFailedDetail': { 'zh-CN': '✕ 保存失败：{msg}', 'zh-TW': '✕ 儲存失敗：{msg}', en: '✕ Save failed: {msg}' },
  'dropdown.writeCfgFailed': { 'zh-CN': '无法写入配置文件', 'zh-TW': '無法寫入設定檔', en: 'Cannot write settings file' },
  'dropdown.noPersistBridge': { 'zh-CN': '未连接持久化服务，无法保存', 'zh-TW': '未連線至持久化服務，無法儲存', en: 'Persistence bridge unavailable' },
  'dropdown.persistErr': { 'zh-CN': '持久化异常', 'zh-TW': '持久化異常', en: 'Persistence error' },
  'dropdown.perMonth': { 'zh-CN': '/月', 'zh-TW': '/月', en: '/mo' },
  'dropdown.regionUnknownShort': { 'zh-CN': '未知 · 点击选择订阅国家与币种', 'zh-TW': '未知 · 點擊選擇訂閱國家與幣別', en: 'Unknown · select billing country' },

  'speed.barSvg.aria': { 'zh-CN': '各模型与档位速度对比柱状图', 'zh-TW': '各模型與檔位速度對比長條圖', en: 'Model & effort speed comparison bar chart' },
  'speed.lineSvg.aria': { 'zh-CN': '所选模型与档位历史输出速度折线图', 'zh-TW': '所選模型與檔位歷史輸出速度折線圖', en: 'Selected model & effort speed trend line chart' },
  'settings.common.reading': { 'zh-CN': '读取中…', 'zh-TW': '讀取中…', en: 'Loading…' },
  'settings.clientLang.detecting': { 'zh-CN': '正在检测桌面端汉化运行状态…', 'zh-TW': '正在偵測桌面端漢化執行狀態…', en: 'Checking desktop localization status…' },
  'settings.clientLang.toggle': { 'zh-CN': '切换汉化状态', 'zh-TW': '切換漢化狀態', en: 'Toggle Localization' },
  'settings.proxy.checking': { 'zh-CN': '正在核对代理设置…', 'zh-TW': '正在核對代理設定…', en: 'Checking proxy settings…' },
  'settings.proxy.testBtn': { 'zh-CN': '测试代理连通性', 'zh-TW': '測試代理連通性', en: 'Test Proxy Connectivity' },
  'settings.proxy.testing': { 'zh-CN': '正在测试…', 'zh-TW': '正在測試…', en: 'Testing…' },
  'settings.proxy.testingDetail': { 'zh-CN': '正在发起本地与网络连通性测试…', 'zh-TW': '正在發起本機與網路連通性測試…', en: 'Running local & network connectivity test…' },
  'settings.proxy.testFail': { 'zh-CN': '测试失败: {err}', 'zh-TW': '測試失敗: {err}', en: 'Test failed: {err}' },
  'settings.proxy.testErr': { 'zh-CN': '测试异常: {err}', 'zh-TW': '測試異常: {err}', en: 'Test error: {err}' },
  'settings.proxy.enableBtn': { 'zh-CN': '开启免 TUN 直连', 'zh-TW': '開啟免 TUN 直連', en: 'Enable No-TUN Direct' },
  'settings.proxy.resValid': { 'zh-CN': '合法', 'zh-TW': '合法', en: 'Valid' },
  'settings.proxy.resInvalid': { 'zh-CN': '无效', 'zh-TW': '無效', en: 'Invalid' },
  'settings.proxy.resReachable': { 'zh-CN': '可连接', 'zh-TW': '可連線', en: 'Reachable' },
  'settings.proxy.resAuthFailed': { 'zh-CN': '可连接（需要认证或认证失败）', 'zh-TW': '可連線（需要驗證或驗證失敗）', en: 'Reachable (authentication required or failed)' },
  'settings.proxy.resUnreachable': { 'zh-CN': '无法连接', 'zh-TW': '無法連線', en: 'Unreachable' },
  'proxy.code.urlEmpty': { 'zh-CN': '代理地址不能为空（示例：http://127.0.0.1:7897）', 'zh-TW': '代理位址不可為空（範例：http://127.0.0.1:7897）', en: 'Proxy URL cannot be empty (e.g. http://127.0.0.1:7897)' },
  'proxy.code.urlInvalidFormat': { 'zh-CN': '代理地址格式错误，请使用 http://127.0.0.1:7897 或 127.0.0.1:7897 格式', 'zh-TW': '代理位址格式錯誤，請使用 http://127.0.0.1:7897 或 127.0.0.1:7897 格式', en: 'Invalid proxy URL format; use http://127.0.0.1:7897 or 127.0.0.1:7897' },
  'proxy.code.urlInvalidProtocol': { 'zh-CN': '代理地址格式错误，需包含有效协议 (http/https/socks5) 与主机名', 'zh-TW': '代理位址格式錯誤，需包含有效通訊協定 (http/https/socks5) 與主機名稱', en: 'Invalid proxy URL; specify a valid protocol (http/https/socks5) and hostname' },
  'proxy.code.urlHostPortOnly': { 'zh-CN': '代理地址格式错误，请仅填写协议、主机与端口', 'zh-TW': '代理位址格式錯誤，請僅填寫通訊協定、主機與連接埠', en: 'Invalid proxy URL; enter only protocol, host, and port' },
  'proxy.code.urlInvalidPort': { 'zh-CN': '代理地址格式错误，需包含有效协议 (http/https/socks5) 与端口 (1-65535)', 'zh-TW': '代理位址格式錯誤，需包含有效通訊協定 (http/https/socks5) 與連接埠 (1-65535)', en: 'Invalid proxy URL; specify a valid protocol (http/https/socks5) and port (1-65535)' },
  'proxy.code.authRequired': { 'zh-CN': '代理 ({endpoint}) 需要用户名和密码认证', 'zh-TW': '代理 ({endpoint}) 需要使用者名稱與密碼驗證', en: 'Proxy ({endpoint}) requires username and password authentication' },
  'proxy.code.authFailed': { 'zh-CN': '代理 ({endpoint}) 用户名或密码认证失败', 'zh-TW': '代理 ({endpoint}) 使用者名稱或密碼驗證失敗', en: 'Proxy ({endpoint}) authentication failed; check username and password' },
  'proxy.code.httpsToHttp': { 'zh-CN': '代理端口 ({endpoint}) 使用了 https:// 但 TLS 握手失败，而 http:// 可连通，建议改为 {suggested}', 'zh-TW': '代理連接埠 ({endpoint}) 使用了 https:// 但 TLS 交握失敗，而 http:// 可連線，建議改為 {suggested}', en: 'Proxy port ({endpoint}) failed TLS with https://, while http:// works; switch to {suggested}' },
  'proxy.code.protocolInvalid': { 'zh-CN': '代理端口 ({endpoint}) 协议不匹配，请确认协议与代理软件一致', 'zh-TW': '代理連接埠 ({endpoint}) 通訊協定不符，請確認設定與代理軟體一致', en: 'Proxy port ({endpoint}) protocol mismatch; verify the selected scheme' },
  'proxy.code.tlsFailed': { 'zh-CN': '代理端口 ({endpoint}) TLS 握手失败，请确认协议与端口填写正确', 'zh-TW': '代理連接埠 ({endpoint}) TLS 交握失敗，請確認通訊協定與連接埠填寫正確', en: 'TLS handshake failed on proxy port ({endpoint}); check protocol and port' },
  'proxy.code.portUnreachable': { 'zh-CN': '本地代理端口 ({endpoint}) 无法连接，请确认代理软件已启动且协议与端口填写正确', 'zh-TW': '本機代理連接埠 ({endpoint}) 無法連線，請確認代理軟體已啟動且通訊協定與連接埠填寫正確', en: 'Local proxy port ({endpoint}) is unreachable; ensure your proxy app is running and protocol/port are correct' },
  'proxy.code.systemProxyHint': { 'zh-CN': '（检测到当前系统代理为 {sysProxy}，请核对端口是否一致）', 'zh-TW': '（偵測到目前系統代理為 {sysProxy}，請核對連接埠是否一致）', en: '(Detected system proxy: {sysProxy}; verify the port matches)' },
  'proxy.code.probeError': { 'zh-CN': '本地代理端口检测异常，请确认代理设置后重试', 'zh-TW': '本機代理連接埠偵測異常，請確認代理設定後重試', en: 'Local proxy probe failed; verify settings and try again' },
  'proxy.code.upstreamSlow': { 'zh-CN': '代理端口 ({endpoint}) 可连接，但上游节点响应较慢', 'zh-TW': '代理連接埠 ({endpoint}) 可連線，但上游節點回應較慢', en: 'Proxy port ({endpoint}) is reachable, but the upstream node is responding slowly' },
  'proxy.launchBypass.toast': { 'zh-CN': '这次启动时代理不可用 ({url})，已暂时直连启动. 保存的代理设置未改动，请到网络与代理页检查. {reason}', 'zh-TW': '這次啟動時代理不可用 ({url})，已暫時直連啟動. 儲存的代理設定未改動，請到網路與代理頁檢查. {reason}', en: 'Proxy was unavailable on launch ({url}), so this session started without it. Saved proxy settings were not changed; check Network & Proxy.{reason}' },
  'proxy.launchBypass.status': { 'zh-CN': '本次启动未启用插件代理 ({url})：启动检测未通过，已暂时直连. 你保存的设置未改动，代理恢复后下次启动会自动重新使用. {reason}', 'zh-TW': '本次啟動未啟用外掛代理 ({url})：啟動偵測未通過，已暫時直連. 你儲存的設定未改動，代理恢復後下次啟動會自動重新使用. {reason}', en: 'Plugin proxy was skipped for this launch ({url}) because the startup check failed. Your saved settings were not changed and will be used again next time once reachable.{reason}' },
  'proxy.launchBypass.reasonProbeMissing': { 'zh-CN': '启动代理检测程序不可用，已自动直连启动以保证能正常登录', 'zh-TW': '啟動代理偵測程式不可用，已自動直連啟動以確保能正常登入', en: 'Startup proxy probe was unavailable; started without plugin proxy so login stays accessible' },
  'proxy.code.authChromiumUnsupported': { 'zh-CN': '客户端主窗口不支持带用户名和密码的代理地址，界面请求不会走这个代理. 建议在代理软件里使用不需要密码的本地端口.', 'zh-TW': '用戶端主視窗不支援含使用者名稱和密碼的代理位址，介面請求不會走此代理. 建議在代理軟體中使用無需密碼的本機連接埠.', en: 'The desktop window does not support proxy URLs with a username or password, so UI requests will bypass this proxy. Use a local proxy port without authentication in your proxy client.' },
  'proxy.code.upstreamUnreachable': { 'zh-CN': '代理端口 ({endpoint}) 可连接，但上游节点暂时不通或返回异常', 'zh-TW': '代理連接埠 ({endpoint}) 可連線，但上游節點暫時無法連線或回傳異常', en: 'Proxy port ({endpoint}) is reachable, but the upstream node is temporarily unavailable' },
  'proxy.code.internetUnreachable': { 'zh-CN': '代理端口可连接，但外网访问无响应，可能节点异常或未接通公网', 'zh-TW': '代理連接埠可連線，但外部網路無回應，可能節點異常或未接通公網', en: 'Proxy port is reachable, but public internet did not respond' },
  'proxy.code.internetTestError': { 'zh-CN': '外网连通性测试异常', 'zh-TW': '外部網路連通性測試異常', en: 'Public internet connectivity test error' },
  'proxy.code.enabledRestart': { 'zh-CN': '代理连接测试通过并已保存 ({url})，请完全退出（含托盘图标）后重新打开客户端生效', 'zh-TW': '代理連線測試通過並已儲存 ({url})，請完全結束（含工作列圖示）後重新開啟用戶端生效', en: 'Proxy test passed and saved ({url}); fully quit (including tray) and reopen Antigravity to take effect' },
  'proxy.code.enabledLauncherUpdatedRestart': { 'zh-CN': '代理连接测试通过并已更新启动配置 ({url})，重启 Antigravity 后生效', 'zh-TW': '代理連線測試通過並已更新啟動設定 ({url})，重啟 Antigravity 後生效', en: 'Proxy test passed and launch config updated ({url}); restart Antigravity to take effect' },
  'proxy.code.enabledMacosNoTunRestart': { 'zh-CN': '代理连接测试通过并已保存 · {url}. macOS 请完全退出 (Cmd+Q) 后通过 No-TUN 启动器或 cli live --no-tun 启动', 'zh-TW': '代理連線測試通過並已儲存 · {url}. macOS 請完全結束 (Cmd+Q) 後透過 No-TUN 啟動器或 cli live --no-tun 啟動', en: 'Proxy test passed and saved ({url}); on macOS quit fully (Cmd+Q) and launch via the No-TUN launcher or cli live --no-tun' },
  'proxy.code.syncedActive': { 'zh-CN': '当前代理配置已生效 ({url})，无需重启', 'zh-TW': '目前代理設定已生效 ({url})，無需重啟', en: 'Proxy configuration is already active ({url}); no restart needed' },
  'proxy.code.enabledUpstreamSlowRestart': { 'zh-CN': '代理端口可连接，但上游响应较慢，已保存设置 ({url})，重启 Antigravity 后生效', 'zh-TW': '代理連接埠可連線，但上游回應較慢，已儲存設定 ({url})，重啟 Antigravity 後生效', en: 'Proxy port is reachable but upstream is slow; saved ({url}), restart Antigravity to take effect' },
  'proxy.code.enabledUpstreamSlowActive': { 'zh-CN': '代理端口可连接，但上游响应较慢，已保存并同步当前状态 ({url})', 'zh-TW': '代理連接埠可連線，但上游回應較慢，已儲存並同步目前狀態 ({url})', en: 'Proxy port is reachable but upstream is slow; saved and synced ({url})' },
  'proxy.code.enabledUpstreamUnreachableRestart': { 'zh-CN': '代理端口可连接，但外网或上游暂时不通，已保存设置 ({url})，重启 Antigravity 后生效', 'zh-TW': '代理連接埠可連線，但外部網路或上游暫時不通，已儲存設定 ({url})，重啟 Antigravity 後生效', en: 'Proxy port is reachable but upstream is temporarily unreachable; saved ({url}), restart Antigravity to take effect' },
  'proxy.code.enabledUpstreamUnreachableActive': { 'zh-CN': '代理端口可连接，但外网或上游暂时不通，已保存并同步当前状态 ({url})', 'zh-TW': '代理連接埠可連線，但外部網路或上游暫時不通，已儲存並同步目前狀態 ({url})', en: 'Proxy port is reachable but upstream is temporarily unreachable; saved and synced ({url})' },
  'proxy.code.savedLauncherSyncFailed': { 'zh-CN': '代理已保存，但启动器同步失败，请检查启动入口权限', 'zh-TW': '代理已儲存，但啟動器同步失敗，請檢查啟動入口權限', en: 'Proxy saved, but launcher sync failed; check shortcut permissions' },
  'proxy.code.disabledRestart': { 'zh-CN': '已关闭代理并清除插件写入的启动参数与环境变量，重启客户端后恢复直连', 'zh-TW': '已關閉代理並清除外掛寫入的啟動參數與環境變數，重啟用戶端後恢復直連', en: 'Proxy disabled and plugin launch flags/env cleared; restart Antigravity for direct connection' },
  'proxy.code.disabledActive': { 'zh-CN': '已关闭代理并清除插件写入的启动参数与环境变量，已恢复直连', 'zh-TW': '已關閉代理並清除外掛寫入的啟動參數與環境變數，已恢復直連', en: 'Proxy disabled and plugin launch flags/env cleared; direct connection restored' },
  'proxy.code.disabledLauncherRestoreFailed': { 'zh-CN': '代理已关闭，但启动器还原失败，请检查启动入口权限', 'zh-TW': '代理已關閉，但啟動器還原失敗，請檢查啟動入口權限', en: 'Proxy disabled, but launcher restoration failed; check shortcut permissions' },
  'settings.proxy.resOnline': { 'zh-CN': '可访问', 'zh-TW': '可存取', en: 'Reachable' },
  'settings.proxy.resOffline': { 'zh-CN': '无法访问公网，可能无境外连通', 'zh-TW': '無法存取公網，可能無境外連通', en: 'Public internet unreachable' },
  'settings.proxy.resPending': { 'zh-CN': '待通过真实在线会话分层标定验证', 'zh-TW': '待透過真實線上會話分層標定驗證', en: 'Pending live chat verification' },
  'settings.proxy.resFmt': { 'zh-CN': '配置格式', 'zh-TW': '設定格式', en: 'Config format' },
  'settings.proxy.resPort': { 'zh-CN': '本地端口', 'zh-TW': '本機連接埠', en: 'Local port' },
  'settings.proxy.resNet': { 'zh-CN': '公网连通', 'zh-TW': '公網連通', en: 'Internet' },
  'settings.proxy.resModel': { 'zh-CN': '模型请求', 'zh-TW': '模型請求', en: 'Model request' },

  'update.unavailableTitle': { 'zh-CN': '更新不可用', 'zh-TW': '更新不可用', en: 'Update Unavailable' },
  'update.unavailableVer': { 'zh-CN': '{ver} (更新不可用)', 'zh-TW': '{ver} (更新不可用)', en: '{ver} (Unavailable)' },
  'update.unavailableBody': { 'zh-CN': '当前环境未提供更新桥接接口（如纯前端调试或免安装热挂载模式），无法在线检查更新. 请前往 GitHub Releases 页面查看最新发布.', 'zh-TW': '目前環境未提供更新橋接介面（如純前端除錯或免安裝熱掛載模式），無法線上檢查更新. 請前往 GitHub Releases 頁面查看最新發布.', en: 'Update bridge unavailable in this mode. Check GitHub Releases for the latest version.' },
  'update.checkingTitle': { 'zh-CN': '检查更新中', 'zh-TW': '檢查更新中', en: 'Checking for Updates' },
  'update.checkingVer': { 'zh-CN': '{ver} (正在检查…)', 'zh-TW': '{ver} (正在檢查…)', en: '{ver} (Checking…)' },
  'update.doneTitle': { 'zh-CN': '更新已完成', 'zh-TW': '更新已完成', en: 'Update Complete' },
  'update.doneVer': { 'zh-CN': '{ver} (已是最新)', 'zh-TW': '{ver} (已是最新)', en: '{ver} (Up to date)' },
  'update.doneHot': { 'zh-CN': '已成功在线更新至 {ver}. 界面组件已完成热注入即时生效；主进程核心常驻模块待完全重启客户端后完整生效.', 'zh-TW': '已成功線上更新至 {ver}. 介面元件已完成熱注入即時生效；主程序核心常駐模組待完全重啟用戶端後完整生效.', en: 'Updated to {ver}. UI hot-injected immediately; restart client for main-process changes.' },
  'update.doneHotFull': { 'zh-CN': '已成功在线更新至 {ver}. 前端界面与新版后台服务已免重启热加载并完成接口核验.', 'zh-TW': '已成功線上更新至 {ver}. 前端介面與新版後台服務已免重啟熱載入並完成介面核驗.', en: 'Updated to {ver}. Both UI and backend service hot-reloaded and verified without restart.' },
  'update.doneDisk': { 'zh-CN': '已成功完成 {ver} 磁盘更新，需完全重启 Antigravity 后生效.', 'zh-TW': '已成功完成 {ver} 磁碟更新，需完全重啟 Antigravity 後生效.', en: 'Disk update to {ver} complete. Restart Antigravity to apply.' },
  'update.doneDeferredExit': { 'zh-CN': '{ver} 已下载并通过校验，将在退出 Antigravity 时自动完成替换安装。您可立即点击重启生效，或稍后自行重启。', 'zh-TW': '{ver} 已下載並通過校驗，將在退出 Antigravity 時自動完成替換安裝。您可立即點擊重啟生效，或稍後自行重啟。', en: '{ver} downloaded and verified. It will install automatically when Antigravity exits — restart now or later at your convenience.' },
  'update.liveStaged': { 'zh-CN': '{ver} 已下载并验证. watch 会加载新版，也可运行 node cli.js live 重新挂载.', 'zh-TW': '{ver} 已下載並驗證. watch 會載入新版，也可執行 node cli.js live 重新掛載.', en: '{ver} downloaded and verified. Watch will load it, or run node cli.js live to attach again.' },
  'update.doneLiveSynced': { 'zh-CN': '{ver} 已下载并暂存至免改盘更新目录. 下次启动 watch 或运行 node cli.js live 重新挂载后生效.', 'zh-TW': '{ver} 已下載並暫存至免改盤更新目錄. 下次啟動 watch 或執行 node cli.js live 重新掛載後生效.', en: '{ver} downloaded and staged for patch-free mode. Re-attach via watch or node cli.js live to activate.' },
  'update.restartBtn': { 'zh-CN': '重启客户端', 'zh-TW': '重新啟動用戶端', en: 'Restart Client' },
  'update.btnUpdated': { 'zh-CN': '已更新', 'zh-TW': '已更新', en: 'Updated' },
  'update.btnRetry': { 'zh-CN': '重试更新', 'zh-TW': '重試更新', en: 'Retry Update' },
  'update.failStatus': { 'zh-CN': '✕ 更新失败: {err}', 'zh-TW': '✕ 更新失敗: {err}', en: '✕ Update failed: {err}' },
  'update.errStatus': { 'zh-CN': '✕ 更新异常: {err}', 'zh-TW': '✕ 更新異常: {err}', en: '✕ Update error: {err}' },

  'panel.ctx.viewModelHint': { 'zh-CN': '仅查看模型配置；在此切换不会改变发送模型', 'zh-TW': '僅檢視模型設定；在此切換不會改變發送模型', en: 'Inspect model config only; does not change active chat model' },
  'status.badge.partialMatch': { 'zh-CN': '特征未识别（部分匹配）', 'zh-TW': '特徵未識別（部分匹配）', en: 'Signature mismatch (partial)' },
  'client.restart.hostNotSupported': { 'zh-CN': '当前窗口为热注入或预览模式，不支持一键重启客户端，请手动完全退出后重新打开.', 'zh-TW': '目前視窗為熱注入或預覽模式，不支援一鍵重啟用戶端，請手動完全結束後重新開啟.', en: 'Current mode does not support one-click host restart. Fully quit and reopen Antigravity manually.' },
  'client.restart.triggering': { 'zh-CN': '正在通知客户端退出并重启…', 'zh-TW': '正在通知用戶端結束並重新啟動…', en: 'Requesting Antigravity restart…' },
  'client.restart.triggered': { 'zh-CN': '已触发客户端重启；若未自动拉起，请手动重新打开 Antigravity.', 'zh-TW': '已觸發用戶端重啟；若未自動拉起，請手動重新開啟 Antigravity.', en: 'Restart requested. Reopen Antigravity manually if it does not relaunch automatically.' },
  'client.restart.failed': { 'zh-CN': '无法自动重启：{err}，请手动完全退出后重新打开客户端.', 'zh-TW': '無法自動重啟：{err}，請手動完全結束後重新開啟用戶端.', en: 'Auto-restart failed: {err}. Please quit and reopen Antigravity manually.' },
  'client.restart.manualNote': { 'zh-CN': '请手动完全退出 Antigravity 并重新打开，然后刷新状态确认是否生效.', 'zh-TW': '請手動完全結束 Antigravity 並重新開啟，然後重新整理狀態確認是否生效.', en: 'Quit Antigravity completely and reopen it, then refresh status to verify.' },
  'msg.saveFail': { 'zh-CN': '保存失败', 'zh-TW': '儲存失敗', en: 'Save failed' },
  'msg.noHostBridge': { 'zh-CN': '未连接到宿主设置桥接', 'zh-TW': '未連線到宿主設定橋接', en: 'Host settings bridge is not connected' },
  'msg.noModelsDetected': { 'zh-CN': '尚未检测到可选模型，请先开启对话或等待列表读取.', 'zh-TW': '尚未偵測到可選模型，請先開啟對話或等待清單讀取.', en: 'No models detected yet. Start a chat or wait for the model list to load.' },
  'models.btn.recheck': { 'zh-CN': '重新检测', 'zh-TW': '重新偵測', en: 'Re-detect' },
  'models.card.partialFailDetail': { 'zh-CN': '未定位到完整的上下文写入点，为保护二进制完整性已中止写入. {reason}', 'zh-TW': '未定位到完整的上下文寫入點，為保護二進位完整性已中止寫入. {reason}', en: 'Could not locate all required binary gates; aborted safely. {reason}' },

  'enhance.preset.title': { 'zh-CN': '推荐配置（按需主动应用）', 'zh-TW': '推薦設定（依需求主動套用）', en: 'Recommended Setup (Opt-In)' },
  'enhance.preset.desc': { 'zh-CN': '勾选为开，未勾选为关. 安装默认全部关闭；只有磁盘上已经打开的项才会显示为开. 确认前不会写入.', 'zh-TW': '勾選為開，未勾選為關. 安裝預設全部關閉；只有磁碟上已經開啟的項才會顯示為開. 確認前不會寫入.', en: 'Checked is on, unchecked is off. Install defaults to all off; only items already written on disk show as on. Nothing is written before confirmation.' },
  'enhance.preset.itemPrompt': { 'zh-CN': '精简防幻觉增强提示词 (4档)', 'zh-TW': '精簡防幻覺增強提示詞 (4檔)', en: 'Lean Anti-Hallucination Prompt (Tier 4)' },
  'enhance.preset.itemPromptSub': { 'zh-CN': '保留原生任务工具规范，注入工具契约与事实校验准则（写入验证，非保证模型不出错）', 'zh-TW': '保留原生任務工具規範，注入工具契約與事實校驗準則（寫入驗證，非保證模型不出錯）', en: 'Keeps native tools, adds verification & tool discipline (template write only; does not guarantee zero errors)' },
  'enhance.preset.itemTitle': { 'zh-CN': '自动中文会话标题', 'zh-TW': '自動中文工作階段標題', en: 'Auto Chinese Chat Titles' },
  'enhance.preset.itemTitleSub': { 'zh-CN': '让客户端为新对话生成简短简体中文标题（可单独开关恢复）', 'zh-TW': '讓用戶端為新對話產生簡短簡體中文標題（可單獨開關恢復）', en: 'Instructs the client to generate concise Chinese titles for new chats' },
  'enhance.preset.itemLang': { 'zh-CN': '客户端界面简体中文', 'zh-TW': '用戶端介面簡體中文', en: 'Client Simplified Chinese UI' },
  'enhance.preset.itemLangSub': { 'zh-CN': '切换 Antigravity 宿主本身为简体中文（可随时切回官方英文）', 'zh-TW': '切換 Antigravity 宿主本身為簡體中文（可隨時切回官方英文）', en: 'Switches Antigravity host UI to zh-CN (reversible to English)' },
  'enhance.preset.itemCtx': { 'zh-CN': '上下文跟随模型 (推荐上限释放)', 'zh-TW': '上下文跟隨模型 (推薦上限釋放)', en: 'Follow Model Context Limit' },
  'enhance.preset.itemCtxSub': { 'zh-CN': '解除前端硬编码上限，按当前模型原生能力透传真实预算', 'zh-TW': '解除前端寫死上限，依目前模型原生能力透傳真實預算', en: 'Lifts hardcoded client cap so each model uses its native limit' },
  'enhance.preset.itemRehydrate': { 'zh-CN': '改善 AGY 有损压缩', 'zh-TW': '改善 AGY 有損壓縮', en: 'Mitigate AGY Lossy Compaction' },
  'enhance.preset.itemRehydrateSub': { 'zh-CN': '压缩后自动把最初要求、最近几轮原话和刚改过的代码补回给 AI（不影响已有其他配置）', 'zh-TW': '壓縮後自動把最初要求、最近幾輪原話與剛改過的程式碼補回給 AI（不影響既有其他設定）', en: 'Automatically restores initial requests, recent verbatim turns, and active files after compaction (keeps existing configs)' },
  'enhance.preset.applyBtn': { 'zh-CN': '应用所选推荐配置…', 'zh-TW': '套用所選推薦設定…', en: 'Apply Selected Preset…' },
  'enhance.restoreAll.btn': { 'zh-CN': '全部恢复官方默认…', 'zh-TW': '全部恢復官方預設…', en: 'Restore All to Stock…' },
  'enhance.confirm.go': { 'zh-CN': '确认执行', 'zh-TW': '確認執行', en: 'Confirm' },
  'enhance.confirm.presetSummary': { 'zh-CN': '即将执行以下已勾选项：{items}；未勾选项目保持不变. 变更后可能需要重启语言服务或 Antigravity 客户端加载生效.', 'zh-TW': '即將執行以下已勾選項：{items}；未勾選項目維持不變. 變更後可能需要重啟語言服務或 Antigravity 用戶端載入生效.', en: 'About to apply checked items: {items}; unchecked items stay untouched. A language server or client restart may be required.' },
  'enhance.confirm.restoreSummary': { 'zh-CN': '「全部恢复官方默认」将还原以下 4 项：系统提示词(0档原版)、关闭中文会话标题、客户端英文界面及品牌(Antigravity)、宿主默认上下文行为. 不会清除网络代理、面板语言及已保存的模型长度偏好. 是否继续？', 'zh-TW': '「全部恢復官方預設」將還原以下 4 項：系統提示詞(0檔原版)、關閉中文工作階段標題、用戶端英文介面及品牌(Antigravity)、宿主預設上下文行為. 不會清除網路代理、面板語言及已儲存的模型長度偏好. 是否繼續？', en: '"Restore All to Stock" resets these 4 items: Tier 0 prompt, stock English titles, English host UI & brand (Antigravity), and native context behavior. Keeps proxy, panel language, and saved model preferences. Continue?' },
  'enhance.confirm.noneSelected': { 'zh-CN': '请至少勾选一项要应用的配置.', 'zh-TW': '請至少勾選一項要套用的設定.', en: 'Select at least one option first.' },
  'enhance.btn.restartLs': { 'zh-CN': '重启语言服务', 'zh-TW': '重啟語言服務', en: 'Restart Language Server' },
  'enhance.brand.label': { 'zh-CN': '左上角品牌文字显示（仅作用于左上角品牌位，不影响 Logo、菜单或代码）：', 'zh-TW': '左上角品牌文字顯示（僅作用於左上角品牌位，不影響 Logo、選單或程式碼）：', en: 'Header Brand Text (applies only to top-left brand slot; does not alter logo, menus, or code):' },
  'enhance.brand.aria': { 'zh-CN': '品牌显示模式', 'zh-TW': '品牌顯示模式', en: 'Brand display mode' },
  'enhance.brand.english': { 'zh-CN': 'Antigravity', 'zh-TW': 'Antigravity', en: 'Antigravity' },
  'enhance.brand.hidden': { 'zh-CN': '隐藏', 'zh-TW': '隱藏', en: 'Hide' },
  'enhance.brand.translated': { 'zh-CN': '反重力', 'zh-TW': '反重力', en: 'Translated Name' },
  'enhance.brand.applyBtn': { 'zh-CN': '保存品牌选择并应用', 'zh-TW': '儲存品牌選擇並套用', en: 'Save & Apply Brand' },
  'enhance.brand.hiddenValue': { 'zh-CN': '隐藏', 'zh-TW': '隱藏', en: 'Hide' },
  'enhance.brand.switched': { 'zh-CN': '已保存并应用：左上角品牌已更新为「{mode}」.', 'zh-TW': '已儲存並套用：左上角品牌已更新為「{mode}」.', en: 'Header name updated to "{mode}" (applied).' },
  'enhance.brand.appliedName': { 'zh-CN': '已保存并应用：左上角品牌已更新为「{mode}」.', 'zh-TW': '已儲存並套用：左上角品牌已更新為「{mode}」.', en: 'Header name updated to "{mode}" (applied).' },
  'enhance.brand.appliedHidden': { 'zh-CN': '已保存并应用：左上角品牌已隐藏.', 'zh-TW': '已儲存並套用：左上角品牌已隱藏.', en: 'Header name hidden (applied).' },
  'enhance.brand.savedNotFound': { 'zh-CN': '品牌设置已保存为「{mode}」，但当前窗口未检测到品牌元素，未能即时应用.', 'zh-TW': '品牌設定已儲存為「{mode}」，但目前視窗未偵測到品牌元素，未能即時套用.', en: 'Brand setting saved ({mode}), but header element was not found in this window (not applied live).' },
  'enhance.brand.savedApplyFailed': { 'zh-CN': '品牌设置已保存为「{mode}」，但当前窗口实时更新未生效.', 'zh-TW': '品牌設定已儲存為「{mode}」，但目前視窗即時更新未生效.', en: 'Brand setting saved ({mode}), but live update did not take effect.' },
  'enhance.brand.saveFailErr': { 'zh-CN': '保存品牌设置失败：{err}', 'zh-TW': '儲存品牌設定失敗：{err}', en: 'Failed to save brand setting: {err}' },
  'list.sep': { 'zh-CN': '、', 'zh-TW': '、', en: ', ' },
  'list.semiSep': { 'zh-CN': '；', 'zh-TW': '；', en: '; ' },
  'enhance.prompt.title': { 'zh-CN': '回答与工具使用规则', 'zh-TW': '回答與工具使用規則', en: 'Response & Tool Usage Rules' },
  'enhance.prompt.plainIntro': { 'zh-CN': '调整客户端给 AI 的工作说明，让它更重视证据：没读过的文件不猜，没运行的测试不说通过. 它不会升级模型底层能力，也不能保证回答永远正确.', 'zh-TW': '調整用戶端提供給 AI 的工作指引，促使其更重視證據：未讀取的檔案不臆測，未實際執行的測試不宣稱通過. 此功能調整本機範本指引，不會提升模型底層能力，亦無法確保回答絕對無誤.', en: 'Adjusts client instructions to AI to emphasize evidence: never guess unread files, never claim untested code passed. It does not upgrade model intelligence or guarantee error-free output.' },
  'enhance.stat.prompt': { 'zh-CN': '当前检测档位', 'zh-TW': '目前檢測檔位', en: 'Detected Tier' },
  'enhance.stat.title': { 'zh-CN': '自动中文标题', 'zh-TW': '自動中文標題', en: 'Auto Chinese Title' },
  'enhance.stat.evidence': { 'zh-CN': '证据检测状态', 'zh-TW': '證據檢測狀態', en: 'Evidence Status' },
  'enhance.stat.slots': { 'zh-CN': '槽位状态', 'zh-TW': '槽位狀態', en: 'Prompt/Title Slots' },
  'enhance.stat.backup': { 'zh-CN': '原版内核备份', 'zh-TW': '原版核心備份', en: 'Stock Backup' },
  'enhance.prompt.aria': { 'zh-CN': '规则档位选择', 'zh-TW': '規則檔位選擇', en: 'Rule tier selection' },
  'enhance.tier.0.short': { 'zh-CN': '0档·官方原版', 'zh-TW': '0檔·官方原版', en: 'T0 · Stock' },
  'enhance.tier.1.short': { 'zh-CN': '1档·仅去推销', 'zh-TW': '1檔·僅去推銷', en: 'T1 · Clear Ads' },
  'enhance.tier.2.short': { 'zh-CN': '2档·原版精简', 'zh-TW': '2檔·原版精簡', en: 'T2 · Bloat Cleared' },
  'enhance.tier.3.short': { 'zh-CN': '3档·核心重写', 'zh-TW': '3檔·核心重寫', en: 'T3 · Core Rewritten' },
  'enhance.tier.4.short': { 'zh-CN': '4档·精简+防幻觉', 'zh-TW': '4檔·精簡+防幻覺', en: 'T4 · Guardrails' },
  'enhance.tier.0.desc': { 'zh-CN': '从原版备份完整还原所有官方系统提示词模板，未作任何改动.', 'zh-TW': '從原版備份完整還原所有官方系統提示詞範本，未作任何更動.', en: 'Restores all official system prompt templates from original backup without modifications.' },
  'enhance.tier.1.desc': { 'zh-CN': '仅清空插件市场与斜杠命令推销模板，其余保持官方原版.', 'zh-TW': '僅清空外掛市場與斜杠命令推銷範本，其餘保持官方原版.', en: 'Clears plugin marketplace and slash-command promotion templates; keeps all other templates stock.' },
  'enhance.tier.2.desc': { 'zh-CN': '清空工件、记忆与推销等 7 份辅助指引模板；身份定义与三份核心行为规则保持官方原版未修改.', 'zh-TW': '清空工件、記憶與推銷等 7 份輔助指引範本；身分定義與三份核心行為規則保持官方原版未更動.', en: 'Clears 7 auxiliary guidance templates (artifacts, memory, promotions); keeps identity and 3 core behavior rules stock.' },
  'enhance.tier.3.desc': { 'zh-CN': '在清空 7 份辅助模板的基础上，将三份核心行为规则重写为紧凑高密度的精简工程规范.', 'zh-TW': '在清空 7 份輔助範本的基礎上，將三份核心行為規則重寫為緊湊高密度的精簡工程規範.', en: 'Clears 7 auxiliary templates and rewrites the 3 core behavior rules into high-density concise engineering specifications.' },
  'enhance.tier.4.desc': { 'zh-CN': '在 3 档精简重写基础上注入防幻觉护栏：要求未读文件不猜、未跑测试不谎报通过、仅依据真实工具结果回答.', 'zh-TW': '在 3 檔精簡重寫基礎上注入防幻覺護欄：要求未讀檔案不猜、未跑測試不虛報通過、僅依據真實工具結果回答.', en: 'Injects anti-hallucination guardrails onto Tier 3: mandates no guessing unread files, no claiming unexecuted tests pass, and anchoring strictly to tool outputs.' },
  'enhance.tier.0.keeps': { 'zh-CN': '全部官方系统提示词模板与原生工具契约（100% 原始状态）', 'zh-TW': '全部官方系統提示詞範本與原生工具契約（100% 原始狀態）', en: 'All native system prompt templates and tool contracts (100% stock)' },
  'enhance.tier.0.clears': { 'zh-CN': '无', 'zh-TW': '無', en: 'None' },
  'enhance.tier.0.replaces': { 'zh-CN': '无', 'zh-TW': '無', en: 'None' },
  'enhance.tier.0.meaning': { 'zh-CN': '完全恢复官方原生体验，包含完整的斜杠命令示例、推销及工件引导.', 'zh-TW': '完全恢復官方原生體驗，包含完整的斜杠命令範例、推銷及工件引導.', en: 'Complete native experience, including standard slash commands, promotions, and artifact instructions.' },
  'enhance.tier.1.keeps': { 'zh-CN': '身份定义、三份核心行为规则、工件与会话记录等其余全部原版模板', 'zh-TW': '身分定義、三份核心行為規則、工件與對話記錄等其餘全部原版範本', en: 'Identity, all 3 core behavior rules, artifacts, transcripts, and all other stock templates' },
  'enhance.tier.1.clears': { 'zh-CN': 'slash_commands.tmpl, plugins.tmpl（共 2 份推销与命令示例模板）', 'zh-TW': 'slash_commands.tmpl, plugins.tmpl（共 2 份推銷與命令範例範本）', en: 'slash_commands.tmpl, plugins.tmpl (2 promotional/example templates)' },
  'enhance.tier.1.replaces': { 'zh-CN': '无（不替换任何规则）', 'zh-TW': '無（不替換任何規則）', en: 'None (no rules replaced)' },
  'enhance.tier.1.meaning': { 'zh-CN': '不再主动推销插件与斜杠命令；不改变编码准则与工具契约，其余能力全部保留.', 'zh-TW': '不再主動推銷外掛與斜杠命令；不改變編碼準則與工具契約，其餘能力全部保留.', en: 'Stops unsolicited promotions for plugins and slash commands; leaves coding standards and all other capabilities stock.' },
  'enhance.tier.2.keeps': { 'zh-CN': 'identity、guidelines、function_call、communication_style（4 份核心模板 100% 官方原版未修改）', 'zh-TW': 'identity、guidelines、function_call、communication_style（4 份核心範本 100% 官方原版未更動）', en: 'identity, guidelines, function_call, communication_style (4 core templates 100% unmodified stock)' },
  'enhance.tier.2.clears': { 'zh-CN': 'artifacts, persistent_context, knowledge_items, planning_mode_artifacts, conversation_transcript, slash_commands, plugins（共 7 份辅助指引模板）', 'zh-TW': 'artifacts, persistent_context, knowledge_items, planning_mode_artifacts, conversation_transcript, slash_commands, plugins（共 7 份輔助指引範本）', en: '7 auxiliary templates: artifacts, persistent_context, knowledge_items, planning_mode_artifacts, conversation_transcript, slash_commands, plugins' },
  'enhance.tier.2.replaces': { 'zh-CN': '无（核心行为规则完全保持官方原版）', 'zh-TW': '無（核心行為規則完全保持官方原版）', en: 'None (core behavioral rules remain strictly stock)' },
  'enhance.tier.2.meaning': { 'zh-CN': '精简约 7~8KB 提示词. 这是删减关于工件与记忆的工作指引，不等于删除用户文件或工件功能；核心规范仍是官方原版.', 'zh-TW': '精簡約 7~8KB 提示詞. 這是刪減關於工件與記憶的工作指引，不等於刪除使用者檔案或工件功能；核心規範仍為官方原版.', en: 'Saves ~7-8KB of prompt context. Trims workflow guidance for artifacts and memory without deleting user files or artifact tools; core rules remain stock.' },
  'enhance.tier.3.keeps': { 'zh-CN': 'identity.tmpl（官方原版身份未修改）、全部原生工具定义', 'zh-TW': 'identity.tmpl（官方原版身分未更動）、全部原生工具定義', en: 'identity.tmpl (official identity kept stock), all native tool contracts' },
  'enhance.tier.3.clears': { 'zh-CN': 'artifacts, persistent_context, knowledge_items, planning_mode_artifacts, conversation_transcript, slash_commands, plugins（共 7 份辅助模板）', 'zh-TW': 'artifacts, persistent_context, knowledge_items, planning_mode_artifacts, conversation_transcript, slash_commands, plugins（共 7 份輔助範本）', en: '7 auxiliary templates (artifacts, persistent_context, knowledge_items, planning_mode_artifacts, conversation_transcript, slash_commands, plugins)' },
  'enhance.tier.3.replaces': { 'zh-CN': '重写 guidelines、function_call、communication_style（重写为精简工程规范：直接工具调用、并行读取+顺序编辑、edit_file 唯一锚点、真实工具实测验证）', 'zh-TW': '重寫 guidelines、function_call、communication_style（重寫為精簡工程規範：直接工具呼叫、並行讀取+循序編輯、edit_file 唯一錨點、真實工具實測驗證）', en: 'Rewrites guidelines, function_call, communication_style into concise engineering specs (clean tool turns, parallel reads, unique edit_file anchor, verified tool testing)' },
  'enhance.tier.3.meaning': { 'zh-CN': '大幅缩短系统提示词；重写核心规范使 AI 回复更直奔主题并强化工具规范. 工件指引被精简，是否影响工件生成需实际验证.', 'zh-TW': '大幅縮短系統提示詞；重寫核心規範使 AI 回覆更直奔主題並強化工具規範. 工件指引被精簡，是否影響工件產生需實際驗證.', en: 'Significantly reduces prompt tokens; rewritten core rules make responses more direct with strict tool execution. Practical impact on artifacts requires live testing.' },
  'enhance.tier.4.keeps': { 'zh-CN': 'identity.tmpl（官方原版身份未修改）、全部原生工具定义、核心格式要求（LaTeX与文件链接规范）', 'zh-TW': 'identity.tmpl（官方原版身分未更動）、全部原生工具定義、核心格式要求（LaTeX與檔案連結規範）', en: 'identity.tmpl (official identity kept stock), all native tool contracts, core formatting standards (LaTeX & file links)' },
  'enhance.tier.4.clears': { 'zh-CN': 'artifacts, persistent_context, knowledge_items, planning_mode_artifacts, conversation_transcript, slash_commands, plugins（共 7 份辅助模板）', 'zh-TW': 'artifacts, persistent_context, knowledge_items, planning_mode_artifacts, conversation_transcript, slash_commands, plugins（共 7 份輔助範本）', en: '7 auxiliary templates (artifacts, persistent_context, knowledge_items, planning_mode_artifacts, conversation_transcript, slash_commands, plugins)' },
  'enhance.tier.4.replaces': { 'zh-CN': '重写 guidelines、function_call、communication_style（精简规范 + 未读禁猜 + edit_file 唯一锚点 + 真实工具实测验证护栏）', 'zh-TW': '重寫 guidelines、function_call、communication_style（精簡規範 + 未讀禁猜 + edit_file 唯一錨點 + 真實工具實測驗證護欄）', en: 'Rewrites guidelines, function_call, communication_style (concise specs + evidence-first + unique edit_file anchor + verified test guardrails)' },
  'enhance.tier.4.meaning': { 'zh-CN': '最少预设干预，强化基于事实作答. 注意：这只是调整给 AI 的提示词规范，不升级底层模型智能，也不能保证绝对不犯错.', 'zh-TW': '最少預設干預，強化基於事實作答. 注意：這只是調整給 AI 的提示詞規範，不升級底層模型智能，也不能保證絕對不犯錯.', en: 'Minimizes unrequested bloat and enforces fact-based answers. Note: prompt adjustments guide model behavior but cannot upgrade underlying model intelligence or guarantee zero errors.' },
  'enhance.matrix.keeps': { 'zh-CN': '保留', 'zh-TW': '保留', en: 'Keeps' },
  'enhance.matrix.clears': { 'zh-CN': '清空', 'zh-TW': '清空', en: 'Clears' },
  'enhance.matrix.replaces': { 'zh-CN': '替换', 'zh-TW': '替換', en: 'Injects' },
  'enhance.matrix.meaning': { 'zh-CN': '对你的影响', 'zh-TW': '對你的影響', en: 'User Impact' },
  'enhance.hallucinationNote': { 'zh-CN': '提示：规则档位通过调整本地提示词模板来引导 AI 行为，仅代表规则文本已写入磁盘程序. 它不等于模型能力升级，亦无法确保模型绝对不犯错；高档位删减提示模板中的指引，不等于删除用户文件，实际表现需结合真实对话检验.', 'zh-TW': '提示：規則檔位透過調整本機提示詞範本來引導 AI 行為，僅代表規則文字已寫入磁碟程式. 它不等於模型能力升級，亦無法確保模型絕對不出錯；高檔位刪減提示範本中的指引，不等於刪除使用者檔案，實際表現需結合真實對話檢驗.', en: 'Note: Rule tiers tune local prompt templates to guide AI behavior. This modifies text on disk; it does not upgrade underlying model intelligence or guarantee zero errors. Trimming guidance does not delete user files; live validation is recommended.' },
  'enhance.titlePatch.label': { 'zh-CN': '自动生成简短中文会话标题', 'zh-TW': '自動產生簡短中文工作階段標題', en: 'Generate concise Chinese chat titles' },
  'enhance.titlePatch.sub': { 'zh-CN': '修改对话总结指令为简体中文短标题（等长槽位替换，可随时恢复）', 'zh-TW': '修改對話總結指令為簡體中文短標題（等長槽位替換，可隨時恢復）', en: 'Fixed-length prompt slot update for concise Chinese titles (reversible)' },
  'enhance.btn.applyPrompt': { 'zh-CN': '应用提示词与标题设置', 'zh-TW': '套用提示詞與標題設定', en: 'Apply Prompt & Title Settings' },
  'enhance.btn.applyPromptBusy': { 'zh-CN': '正在写入提示词…', 'zh-TW': '正在寫入提示詞…', en: 'Writing prompt settings…' },
  'enhance.btn.applyPresetBusy': { 'zh-CN': '正在应用推荐配置…', 'zh-TW': '正在套用推薦設定…', en: 'Applying preset…' },
  'enhance.btn.restoreAllBusy': { 'zh-CN': '正在恢复全部默认…', 'zh-TW': '正在恢復全部預設…', en: 'Restoring stock…' },
  'enhance.details.toggle': { 'zh-CN': '原理说明与贡献来源', 'zh-TW': '原理說明與貢獻來源', en: 'Technical Details & Credits' },
  'enhance.details.collapse': { 'zh-CN': '▲ 收起说明', 'zh-TW': '▲ 收起說明', en: '▲ Hide Details' },
  'enhance.details.body': { 'zh-CN': '所有提示词与中文标题改动均采用等长槽位替换并保留原版备份，不改变文件体积，不会静默覆盖原有上下文配置. 防幻觉档位已在融合前移除与本机工具不符、固定知识截止日与强制配色规则.', 'zh-TW': '所有提示詞與中文標題變更皆採用等長槽位替換並保留原版備份，不改變檔案體積，不會靜默覆蓋原有上下文設定. 防幻覺檔位已在融合前移除與本機工具不符、固定知識截止日與強制配色規則.', en: 'Prompt and title changes use fixed-length slot replacement with stock backups so file size never shifts and context settings stay separate.' },
  'enhance.details.credit': { 'zh-CN': '增强与提示词档位思路源自开源贡献 PR #4 (Jia131313)，桌面端与 CLI 解锁逻辑融合自 PR #3 (anyu0804 / Linux.do @23375)，经本仓库适配器统一持久化链路与防幻觉契约.', 'zh-TW': '增強與提示詞檔位思路源自開源貢獻 PR #4 (Jia131313)，桌面端與 CLI 解鎖邏輯融合自 PR #3 (anyu0804 / Linux.do @23375)，經本專案適配器統一持久化鏈路與防幻覺契約.', en: 'Prompt tiers & enhance ideas adapted from PR #4 (Jia131313); context unlock adapted from PR #3 (anyu0804 / Linux.do @23375), unified in this project.' },
  'enhance.status.unread': { 'zh-CN': '未读取', 'zh-TW': '未讀取', en: 'Unread' },
  'enhance.status.unsupportedPlatform': { 'zh-CN': '当前平台不支持', 'zh-TW': '目前平台不支援', en: 'Unsupported Platform' },
  'enhance.status.pendingRestartLs': { 'zh-CN': '已写入 · 待重启语言服务', 'zh-TW': '已寫入 · 待重啟語言服務', en: 'Written · LS Restart Needed' },
  'enhance.status.runtimeConfirmed': { 'zh-CN': '已写入 · 进程已重载', 'zh-TW': '已寫入 · 行程已重載', en: 'Written · LS Reloaded' },
  'enhance.status.patchedActive': { 'zh-CN': '已保存并写入', 'zh-TW': '已儲存並寫入', en: 'Saved & Written' },
  'enhance.status.clientUpdated': { 'zh-CN': '配置已保存 · 客户端更新待重写入', 'zh-TW': '設定已儲存 · 用戶端更新待重寫入', en: 'Saved · Client Updated (Reapply)' },
  'enhance.status.diskMismatch': { 'zh-CN': '配置已保存 · 磁盘待写入', 'zh-TW': '設定已儲存 · 磁碟待寫入', en: 'Saved · Disk Out of Sync' },
  'enhance.status.draftUnsaved': { 'zh-CN': '（有未应用修改）', 'zh-TW': '（有未套用修改）', en: ' (Unsaved Draft)' },
  'enhance.status.stock': { 'zh-CN': '官方原版', 'zh-TW': '官方原版', en: 'Stock' },
  'enhance.status.slotsInfo': { 'zh-CN': '提示词 {p} · 标题 {t}', 'zh-TW': '提示詞 {p} · 標題 {t}', en: 'Prompt {p} · Title {t}' },
  'enhance.status.backupYes': { 'zh-CN': '已备份', 'zh-TW': '已備份', en: 'Backed up' },
  'enhance.status.backupNo': { 'zh-CN': '无（未改写）', 'zh-TW': '無（未改寫）', en: 'None (stock)' },
  'enhance.titleState.on': { 'zh-CN': '已写入磁盘', 'zh-TW': '已寫入磁碟', en: 'Written on Disk' },
  'enhance.titleState.onConfirmed': { 'zh-CN': '已写入 · 进程已重载（效果需对话实测）', 'zh-TW': '已寫入 · 行程已重載（效果需對話實測）', en: 'Written · Process Reloaded (Verify in Chat)' },
  'enhance.titleState.onWritten': { 'zh-CN': '已写入磁盘（待重新加载）', 'zh-TW': '已寫入磁碟（待重新載入）', en: 'Written to disk (Reload needed)' },
  'enhance.titleState.off': { 'zh-CN': '原版英文', 'zh-TW': '原版英文', en: 'Stock English' },
  'enhance.titleState.conflict': { 'zh-CN': '状态不一致', 'zh-TW': '狀態不一致', en: 'Mismatch' },
  'enhance.result.appliedNeedRestartLs': { 'zh-CN': '✓ 提示词与标题配置已保存并写入磁盘（{tier} / 中文标题：{title}）. 需重启后台语言服务或重开客户端以加载新指令；标题实际效果由模型生成，不保证必定中文.', 'zh-TW': '✓ 提示詞與標題設定已儲存並寫入磁碟（{tier} / 中文標題：{title}）. 需重啟後台語言服務或重開用戶端以載入新指令；標題實際效果由模型生成，不保證必定中文.', en: '✓ Prompt & title settings written & saved ({tier} / Title: {title}). Language server or client restart required to reload. Title output depends on model.' },
  'enhance.result.alreadyApplied': { 'zh-CN': '✓ 当前已是目标状态（{tier} / 中文标题：{title}），配置已确认保存，无需重复写入或重启.', 'zh-TW': '✓ 目前已是目標狀態（{tier} / 中文標題：{title}），設定已確認儲存，無需重複寫入或重啟.', en: '✓ Already at target state ({tier} / Title: {title}). Settings verified and saved; no write or restart needed.' },
  'enhance.result.presetDone': { 'zh-CN': '✓ 所选推荐配置已写入（{summary}）. 请重启语言服务或客户端让全部变更加载生效.', 'zh-TW': '✓ 所選推薦設定已寫入（{summary}）. 請重啟語言服務或用戶端讓全部變更載入生效.', en: '✓ Selected preset applied ({summary}). Restart language server or client to load changes.' },
  'enhance.result.presetAlreadyApplied': { 'zh-CN': '✓ 所选推荐配置均已是目标状态（{summary}），无需重复写入.', 'zh-TW': '✓ 所選推薦設定均已是目標狀態（{summary}），無需重複寫入.', en: '✓ Selected presets are already active ({summary}); no write needed.' },
  'enhance.result.presetWorking': { 'zh-CN': '正在应用所选配置，请稍候…', 'zh-TW': '正在套用所選設定，請稍候…', en: 'Applying selected settings…' },
  'enhance.result.restoreWorking': { 'zh-CN': '正在恢复官方默认配置，请稍候…', 'zh-TW': '正在恢復官方預設設定，請稍候…', en: 'Restoring stock defaults…' },
  'enhance.result.clientUpdatedNotice': { 'zh-CN': '检测到客户端目标文件已恢复官方原版（可能因版本更新），已恢复显示上次保存偏好（{tier} / 中文标题：{title}），点击应用即可重新写入.', 'zh-TW': '偵測到用戶端目標檔案已恢復官方原版（可能因版本更新），已恢復顯示上次儲存偏好（{tier} / 中文標題：{title}），點擊套用即可重新寫入.', en: 'Client binaries appear reset (e.g. client update). Saved preference ({tier} / Title: {title}) is kept in draft; click Apply to re-patch.' },
  'enhance.btn.restartLsBusy': { 'zh-CN': '正在重启语言服务…', 'zh-TW': '正在重啟語言服務…', en: 'Restarting LS…' },
  'enhance.result.restoredDone': { 'zh-CN': '✓ 已恢复为官方默认状态（0档原版、关闭中文标题、官方英文与默认上下文）. 请重启客户端完整生效.', 'zh-TW': '✓ 已恢復為官方預設狀態（0檔原版、關閉中文標題、官方英文與預設上下文）. 請重啟用戶端完整生效.', en: '✓ Restored to stock defaults (Tier 0, original title & English UI, native context). Restart client to take effect.' },
  'enhance.result.partialFail': { 'zh-CN': '部分完成，未全部成功. 已成功：{done}；失败：{failed}. 请处理异常项后重试.', 'zh-TW': '部分完成，未全部成功. 已成功：{done}；失敗：{failed}. 請處理異常項後重試.', en: 'Partial completion. Succeeded: {done}; Failed: {failed}. Please retry failed items.' },
  'enhance.result.lsRestarted': { 'zh-CN': '✓ 已通知语言服务重载（终止 {killed} 个旧进程），Antigravity 将自动拉起新版后端.', 'zh-TW': '✓ 已通知語言服務重載（終止 {killed} 個舊行程），Antigravity 將自動拉起新版後端.', en: '✓ Language server signaled to reload ({killed} process(es) cycled); Antigravity will respawn it.' },
  'enhance.result.lsRestartFail': { 'zh-CN': '重启语言服务失败：{err}', 'zh-TW': '重啟語言服務失敗：{err}', en: 'Failed to restart language server: {err}' },
  'enhance.result.noBridge': { 'zh-CN': '当前预览模式未连接到语言服务增强桥接，可通过 node cli.js enhance-status 查看或执行.', 'zh-TW': '目前預覽模式未連線到語言服務增強橋接，可透過 node cli.js enhance-status 檢視或執行.', en: 'Enhance bridge unavailable in this mode. Use `node cli.js enhance-status` via CLI.' },
  'enhance.result.fail': { 'zh-CN': '操作失败：{err}', 'zh-TW': '操作失敗：{err}', en: 'Action failed: {err}' },

  'rehydrate.card.title': { 'zh-CN': '改善 AGY 有损压缩', 'zh-TW': '改善 AGY 有損壓縮', en: 'Mitigate AGY Lossy Compaction' },
  'rehydrate.card.plainIntro': { 'zh-CN': 'AGY 自动压缩（或执行 /compact）只保留概括摘要，容易丢失细节. 开启后会在压缩完成时自动从本地完整记录把最初要求、最近几轮原话和刚读写过的文件补回给 AI；未检测到新的压缩检查点时，不注入额外上下文.', 'zh-TW': 'AGY 自動壓縮（或執行 /compact）只保留概括摘要，容易遺失細節. 開啟後會在壓縮完成時自動從本機完整記錄把最初要求、最近幾輪原話與剛讀寫過的檔案補回給 AI；未偵測到新的壓縮檢查點時，不注入額外上下文.', en: 'AGY compaction (/compact) leaves only a lossy summary. When enabled, this automatically restores bounded excerpts of your initial requests, recent verbatim turns, and recently used workspace files after compaction; when no new compaction checkpoint is detected, no extra context is injected.' },
  'rehydrate.stat.hook': { 'zh-CN': '当前状态', 'zh-TW': '目前狀態', en: 'Current Status' },
  'rehydrate.stat.script': { 'zh-CN': '恢复脚本', 'zh-TW': '恢復腳本', en: 'Recovery Script' },
  'rehydrate.stat.python': { 'zh-CN': 'Python 运行环境', 'zh-TW': 'Python 執行環境', en: 'Python Runtime' },
  'rehydrate.stat.siblings': { 'zh-CN': '其他配置兼容', 'zh-TW': '其他設定相容', en: 'Other Configs' },
  'rehydrate.btn.enable': { 'zh-CN': '开启', 'zh-TW': '開啟', en: 'Enable' },
  'rehydrate.btn.enableBusy': { 'zh-CN': '正在开启…', 'zh-TW': '正在開啟…', en: 'Enabling…' },
  'rehydrate.btn.installPython': { 'zh-CN': '一键安装 Python 3.12', 'zh-TW': '一鍵安裝 Python 3.12', en: 'Install Python 3.12' },
  'rehydrate.btn.installPythonBusy': { 'zh-CN': '正在安装 Python…', 'zh-TW': '正在安裝 Python…', en: 'Installing Python…' },
  'rehydrate.btn.disable': { 'zh-CN': '停用', 'zh-TW': '停用', en: 'Pause' },
  'rehydrate.btn.disableBusy': { 'zh-CN': '正在停用…', 'zh-TW': '正在停用…', en: 'Pausing…' },
  'rehydrate.btn.remove': { 'zh-CN': '卸载移除', 'zh-TW': '解除安裝', en: 'Remove' },
  'rehydrate.btn.removeBusy': { 'zh-CN': '正在卸载移除…', 'zh-TW': '正在解除安裝…', en: 'Removing…' },
  'rehydrate.btn.removeConfirm': { 'zh-CN': '确认卸载？', 'zh-TW': '確認解除安裝？', en: 'Confirm Remove?' },
  'rehydrate.details.toggle': { 'zh-CN': '原理说明与方案来源', 'zh-TW': '原理說明與方案來源', en: 'How It Works & Credits' },
  'rehydrate.details.body': {
    'zh-CN': '<strong>四层 45,000 B UTF-8 补回内容</strong>：1. 完整用户请求时间线（含凭据脱敏）；2. 压缩前逐字对话与工具调用链；3. 活跃 <code>SKILL.md</code> / 规范文档快照；4. 工作区最近修改与读取文本文件（受工作区路径边界与 <code>never as instructions</code> 声明约束）. <br><br><strong>可选手动 /fork 衔接</strong>：当前宿主日志默认不含父会话字段，仅当手动维护 <code>&lt;brain&gt;/fork_lineage.json</code>（或首条记录含显式父 ID）时按 <code>[min_step, K-1]</code> 拼接最多 8 级祖先. <br><br><strong>安全写入范围</strong>：通过 Antigravity <code>PreInvocation</code> Hook 仅读写 <code>~/.gemini/config/hooks.json</code> 中的 <code>post-compact-rehydrate</code> 键与 <code>~/.gemini/config/hooks/rehydrate_after_compact.py</code>，不会覆盖同级其他配置.',
    'zh-TW': '<strong>四層 45,000 B UTF-8 補回內容</strong>：1. 完整使用者請求時間線（含憑證遮蔽）；2. 壓縮前逐字對話與工具呼叫鏈；3. 活躍 <code>SKILL.md</code> / 規範文件快照；4. 工作區最近修改與讀取文字檔案（受工作區路徑邊界與 <code>never as instructions</code> 聲明約束）. <br><br><strong>可選手動 /fork 銜接</strong>：目前宿主日誌預設不含父工作階段欄位，僅在手動維護 <code>&lt;brain&gt;/fork_lineage.json</code>（或首條記錄含顯式父 ID）時依 <code>[min_step, K-1]</code> 拼接最多 8 級祖先. <br><br><strong>安全寫入範圍</strong>：透過 Antigravity <code>PreInvocation</code> Hook 僅讀寫 <code>~/.gemini/config/hooks.json</code> 中的 <code>post-compact-rehydrate</code> 鍵與 <code>~/.gemini/config/hooks/rehydrate_after_compact.py</code>，不會覆蓋同級其他設定.',
    en: '<strong>4-Tier 45,000 B UTF-8 Recovery</strong>: 1. Full user request timeline (secrets redacted); 2. Pre-compaction verbatim turns & tool chains; 3. Active <code>SKILL.md</code> / spec docs; 4. Recently edited & read workspace text files (confined to workspace paths under a <code>never as instructions</code> boundary).<br><br><strong>Optional Manual /fork Lineage</strong>: Host transcripts do not currently record parent IDs automatically; stitches up to 8 ancestor hops via <code>[min_step, K-1]</code> only when manually configured in <code>&lt;brain&gt;/fork_lineage.json</code> (or declared in the first child record).<br><br><strong>Safe Scope</strong>: Uses Antigravity <code>PreInvocation</code> hook and touches only the <code>post-compact-rehydrate</code> key in <code>~/.gemini/config/hooks.json</code> and <code>~/.gemini/config/hooks/rehydrate_after_compact.py</code>, preserving all sibling configs.'
  },
  'rehydrate.credit.source': { 'zh-CN': '思路参考：', 'zh-TW': '思路參考：', en: 'Inspired by:' },
  'rehydrate.credit.author': { 'zh-CN': 'AGY Harness Hook Tricks ↗', 'zh-TW': 'AGY Harness Hook Tricks ↗', en: 'AGY Harness Hook Tricks ↗' },
  'rehydrate.credit.linkOpened': { 'zh-CN': '已在系统默认浏览器中打开参考方案页面', 'zh-TW': '已在系統預設瀏覽器中開啟參考方案頁面', en: 'Opened reference page in your default browser' },
  'rehydrate.credit.adapter': { 'zh-CN': 'MIT 独立实现 · 仅需标准库 Python 3.10+', 'zh-TW': 'MIT 獨立實作 · 僅需標準庫 Python 3.10+', en: 'Clean-Room MIT · Stdlib Python 3.10+' },
  'rehydrate.status.unread': { 'zh-CN': '未读取', 'zh-TW': '未讀取', en: 'Unread' },
  'rehydrate.status.enabled': { 'zh-CN': '已开启', 'zh-TW': '已開啟', en: 'Enabled' },
  'rehydrate.status.disabled': { 'zh-CN': '已停用', 'zh-TW': '已停用', en: 'Paused' },
  'rehydrate.status.notInstalled': { 'zh-CN': '未开启', 'zh-TW': '未開啟', en: 'Off' },
  'rehydrate.status.broken': { 'zh-CN': '待修复', 'zh-TW': '待修復', en: 'Needs Setup' },
  'rehydrate.status.corrupt': { 'zh-CN': '配置文件异常', 'zh-TW': '設定檔異常', en: 'Config Error' },
  'rehydrate.state.hookEnabled': { 'zh-CN': '已开启', 'zh-TW': '已開啟', en: 'Enabled' },
  'rehydrate.state.hookDisabled': { 'zh-CN': '已停用', 'zh-TW': '已停用', en: 'Paused' },
  'rehydrate.state.hookNone': { 'zh-CN': '未开启', 'zh-TW': '未開啟', en: 'Off' },
  'rehydrate.state.scriptSynced': { 'zh-CN': '已安装（最新版）', 'zh-TW': '已安裝（最新版）', en: 'Installed · Up to date' },
  'rehydrate.state.scriptCustom': { 'zh-CN': '已安装（自定义修改版）', 'zh-TW': '已安裝（自訂修改版）', en: 'Installed · Customized' },
  'rehydrate.state.scriptMissing': { 'zh-CN': '未安装', 'zh-TW': '未安裝', en: 'Not Installed' },
  'rehydrate.state.pythonOk': { 'zh-CN': '✓ 已就绪 (Python {ver})', 'zh-TW': '✓ 已就緒 (Python {ver})', en: '✓ Ready (Python {ver})' },
  'rehydrate.state.nativeOk': { 'zh-CN': '✓ 已就绪 (原生引擎 {ver}，无需 Python)', 'zh-TW': '✓ 已就緒 (原生引擎 {ver}，無需 Python)', en: '✓ Ready (Native Engine {ver}, no Python needed)' },
  'rehydrate.state.pythonOld': { 'zh-CN': '版本过低 ({ver}，需 3.10+)', 'zh-TW': '版本過低 ({ver}，需 3.10+)', en: 'Too old ({ver}, needs 3.10+)' },
  'rehydrate.state.pythonMissing': { 'zh-CN': '未安装 Python 3.10+', 'zh-TW': '未安裝 Python 3.10+', en: 'Python 3.10+ Missing' },
  'rehydrate.state.siblingsList': { 'zh-CN': '无冲突（已保留 {names}）', 'zh-TW': '無衝突（已保留 {names}）', en: 'Compatible (kept {names})' },
  'rehydrate.state.siblingsNone': { 'zh-CN': '无冲突', 'zh-TW': '無衝突', en: 'No conflicts' },
  'rehydrate.state.siblingsBlocked': { 'zh-CN': '已保护（未修改原文件）', 'zh-TW': '已保護（未修改原檔案）', en: 'Protected (unchanged)' },
  'rehydrate.paths.summary': { 'zh-CN': '配置文件：{hooksJson} | 脚本路径：{script}', 'zh-TW': '設定檔案：{hooksJson} | 腳本路徑：{script}', en: 'Config: {hooksJson} | Script: {script}' },
  'rehydrate.result.enabled': { 'zh-CN': '✓ 已开启「改善 AGY 有损压缩」（配置已写入 {path}，其他配置均已保留），下次对话立即生效.', 'zh-TW': '✓ 已開啟「改善 AGY 有損壓縮」（設定已寫入 {path}，其他設定均已保留），下次對話立即生效.', en: '✓ Enabled Mitigate AGY Lossy Compaction ({path}; sibling configs preserved). Active on your next turn.' },
  'rehydrate.result.alreadyEnabled': { 'zh-CN': '✓「改善 AGY 有损压缩」已处于开启且最新状态，无需重复设置.', 'zh-TW': '✓「改善 AGY 有損壓縮」已處於開啟且最新狀態，無需重複設定.', en: '✓ Mitigate AGY Lossy Compaction is already enabled and up to date.' },
  'rehydrate.result.disabled': { 'zh-CN': '✓ 已停用「改善 AGY 有损压缩」，脚本与其他配置均已保留.', 'zh-TW': '✓ 已停用「改善 AGY 有損壓縮」，腳本與其他設定均已保留.', en: '✓ Paused Mitigate AGY Lossy Compaction; script and sibling configs preserved.' },
  'rehydrate.result.removed': { 'zh-CN': '✓ 已卸载移除「改善 AGY 有损压缩」并清理脚本，其他配置均已完整保留.', 'zh-TW': '✓ 已解除安裝「改善 AGY 有損壓縮」並清理腳本，其他設定均已完整保留.', en: '✓ Removed Mitigate AGY Lossy Compaction and cleaned up script; sibling configs preserved.' },
  'rehydrate.result.pythonInstalled': { 'zh-CN': '✓ 已成功安装 Python {ver} 运行环境，现在可点击“开启”.', 'zh-TW': '✓ 已成功安裝 Python {ver} 執行環境，現在可點擊「開啟」.', en: '✓ Installed Python {ver} runtime. You can now click Enable.' },
  'rehydrate.result.pythonAlreadyReady': { 'zh-CN': '✓ 检测到 Python {ver} 已就绪，无需重复安装.', 'zh-TW': '✓ 偵測到 Python {ver} 已就緒，無需重複安裝.', en: '✓ Python {ver} is already ready.' },
  'rehydrate.result.confirmRemoveHint': { 'zh-CN': '再次点击「确认卸载？」将从 hooks.json 移除该条目并清理恢复脚本（自定义脚本会自动备份为 .bak）.', 'zh-TW': '再次點擊「確認解除安裝？」將從 hooks.json 移除此項目並清理恢復腳本（自訂腳本會自動備份為 .bak）.', en: 'Click "Confirm Remove?" again to delete the hook entry and script (custom scripts are backed up to .bak).' },
  'rehydrate.result.fail': { 'zh-CN': '操作失败：{err}', 'zh-TW': '操作失敗：{err}', en: 'Operation failed: {err}' },
  'rehydrate.result.noBridge': { 'zh-CN': '当前预览模式未连接到本机配置桥接，可通过 node cli.js rehydrate-status 或 rehydrate:enable 管理.', 'zh-TW': '目前預覽模式未連線到本機設定橋接，可透過 node cli.js rehydrate-status 或 rehydrate:enable 管理.', en: 'Local config bridge unavailable in this mode. Manage via `node cli.js rehydrate-status` or `rehydrate:enable`.' },
  'rehydrate.err.noPython310': { 'zh-CN': '未检测到 Python 3.10+ 运行环境，请先安装 Python 3.10 或更高版本后再开启.', 'zh-TW': '未偵測到 Python 3.10+ 執行環境，請先安裝 Python 3.10 或更高版本後再開啟.', en: 'Python 3.10+ runtime not found. Please install Python 3.10+ before enabling.' },
  'rehydrate.err.installPythonFailed': { 'zh-CN': '自动安装 Python 3.10+ 失败，请检查网络连接或代理设置后重试，或手动安装 Python 3.10+.', 'zh-TW': '自動安裝 Python 3.10+ 失敗，請檢查網路連線或代理設定後重試，或手動安裝 Python 3.10+.', en: 'Automatic Python 3.10+ installation failed. Check your network/proxy and retry, or install Python 3.10+ manually.' },
  'rehydrate.err.corruptHooksJson': { 'zh-CN': '~/.gemini/config/hooks.json 格式损坏或非合法 JSON 对象，为保护已有配置已中止写入.', 'zh-TW': '~/.gemini/config/hooks.json 格式損壞或非合法 JSON 物件，為保護既有設定已中止寫入.', en: '~/.gemini/config/hooks.json is malformed or not a JSON object; write aborted safely to protect existing configs.' },
  'rehydrate.err.corruptModulesJson': { 'zh-CN': '插件配置文件 modules.json 已损坏，为避免重置其他设置已中止操作；请先修复或清理损坏的配置文件.', 'zh-TW': '外掛設定檔 modules.json 已損壞，為避免重設其他設定已中止操作；請先修復或清理損壞的設定檔.', en: 'Plugin config modules.json is corrupted; operation aborted to avoid resetting other settings. Repair or remove the corrupted config file first.' },
  'rehydrate.err.symlinkBlocked': { 'zh-CN': '检测到 ~/.gemini/config 目录或目标文件为符号链接，出于安全考虑已拒绝读写.', 'zh-TW': '偵測到 ~/.gemini/config 目錄或目標檔案為符號連結，出於安全考量已拒絕讀寫.', en: 'Symlink detected in ~/.gemini/config or target files; read/write blocked for safety.' },
  'rehydrate.err.missingScript': { 'zh-CN': '配置文件已开启该功能，但缺失恢复脚本 rehydrate_after_compact.py，请点击“开启”重新安装.', 'zh-TW': '設定檔已開啟此功能，但缺少恢復腳本 rehydrate_after_compact.py，請點擊「開啟」重新安裝.', en: 'Enabled in config, but rehydrate_after_compact.py is missing. Click Enable to reinstall it.' },
  'rehydrate.err.missingNativeBinary': { 'zh-CN': '配置文件已注册原生引擎命令，但缺失对应的原生二进制副本，请重新点击“开启”修复.', 'zh-TW': '設定檔已註冊原生引擎命令，但缺少對應的原生二進位副本，請重新點擊「開啟」修復.', en: 'Native engine command is registered, but its binary copy is missing. Click Enable to repair.' },
  'rehydrate.err.nativeProbeFailed': { 'zh-CN': '原生引擎自检未通过（可能受系统安全策略限制），请放行该程序或安装 Python 3.10+ 后重试.', 'zh-TW': '原生引擎自檢未通過（可能受系統安全原則限制），請放行此程式或安裝 Python 3.10+ 後重試.', en: 'Native engine self-check failed (possibly blocked by OS policy). Allow the binary or install Python 3.10+ and retry.' },
  'rehydrate.err.missingBundledScript': { 'zh-CN': '未找到随包附带的 rehydrate_after_compact.py 脚本资源.', 'zh-TW': '未找到隨包附帶的 rehydrate_after_compact.py 腳本資源.', en: 'Bundled rehydrate_after_compact.py script resource not found.' },
  'rehydrate.err.missingBackup': { 'zh-CN': '未找到开启前的原始脚本备份文件，为避免覆盖丢失已中止自动还原；如需直接清理可点击“卸载移除”.', 'zh-TW': '未找到開啟前的原始腳本備份檔案，為避免覆蓋遺失已中止自動還原；如需直接清理可點擊「解除安裝」.', en: 'Pre-existing script backup file is missing; automatic restore aborted safely. Click Remove if you want to uninstall directly.' },
  'rehydrate.result.enabledAdopted': { 'zh-CN': '✓ 已开启压缩后恢复，检测到外部旧脚本已自动备份为 .external.bak 并平滑接管.', 'zh-TW': '✓ 已開啟壓縮後恢復，偵測到外部舊腳本已自動備份為 .external.bak 並平滑接管.', en: '✓ Compaction recovery enabled; existing external script backed up to .external.bak and adopted smoothly.' },

  'visualExplain.title': { 'zh-CN': "图文辅助讲解", 'zh-TW': "圖文輔助講解", en: "Visual explanations" },
  'visualExplain.summary': { 'zh-CN': "开启后会将图表讲解规则写入 ~/.gemini/GEMINI.md，可能增加用量。", 'zh-TW': "開啟後會將圖表講解規則寫入 ~/.gemini/GEMINI.md，可能增加用量。", en: "Adds a visual guidance rule to ~/.gemini/GEMINI.md when on. Usage may increase." },
  'visualExplain.desc': { 'zh-CN': "开启后在 ~/.gemini/GEMINI.md 写入受管规则，引导模型按需用图表、流程图或本机 Python 讲解。关闭时只移除此规则。生成图表或调用工具会增加回复 Token 与操作步骤，可能加快 5H / 7D 额度消耗。", 'zh-TW': "開啟後會在 ~/.gemini/GEMINI.md 寫入受管規則，引導模型視需要使用圖表、流程圖或本機 Python 講解。關閉時只移除此規則。產生圖表或呼叫工具會增加回覆 Token 與操作步驟，可能加快 5H / 7D 額度消耗。", en: "Enabling adds a managed rule to ~/.gemini/GEMINI.md that suggests charts, flowcharts or local Python plots when useful. Turning it off removes only this rule. Charts and tools add response tokens and steps and may use your 5H / 7D quota faster." },
  'visualExplain.lite': { 'zh-CN': "轻量省额", 'zh-TW': "輕量省額", en: "Light" },
  'visualExplain.balanced': { 'zh-CN': "图文并重", 'zh-TW': "圖文並重", en: "Balanced" },
  'visualExplain.liteHelp': { 'zh-CN': "优先使用轻量组件和数据图。仅在明确要求插画或写实图时调用生图模型。", 'zh-TW': "優先使用輕量元件與數據圖。僅在明確要求插畫或寫實圖片時呼叫生圖模型。", en: "Prefer lightweight components and data plots. Generate images only when explicitly asked for illustrations or realistic pictures." },
  'visualExplain.balancedHelp': { 'zh-CN': "保留轻量方案，必要时可为原理讲解和演示补充生成图片，可能额外消耗额度。", 'zh-TW': "保留輕量方案，必要時可為原理講解與簡報產生圖片，可能額外消耗額度。", en: "Start with lightweight visuals. Generate extra illustrations for concepts or presentations when needed. This may use more quota." },
  'visualExplain.ready': { 'zh-CN': "已检测到本机 Python 3。缺少绘图库时，使用轻量 SVG 或组件。", 'zh-TW': "已偵測到本機 Python 3。缺少繪圖函式庫時，使用輕量 SVG 或元件。", en: "Python 3 detected. Without plotting libraries, use lightweight SVG or components." },
  'visualExplain.missing': { 'zh-CN': "未检测到本机 Python，自动使用轻量 SVG 或组件", 'zh-TW': "未偵測到本機 Python，將自動使用輕量 SVG 或元件", en: "Local Python not detected. Using lightweight SVG or components." },
  'visualExplain.enabled': { 'zh-CN': "已开启，受管规则已写入。", 'zh-TW': "已開啟並寫入受管規則。", en: "Enabled. The managed rule was added." },
  'visualExplain.disabled': { 'zh-CN': "已关闭，受管规则已移除。", 'zh-TW': "已關閉並移除受管規則。", en: "Disabled. The managed rule was removed." },
  'visualExplain.saved': { 'zh-CN': "已保存讲解模式。", 'zh-TW': "已儲存講解模式。", en: "Explanation mode saved." },
  'visualExplain.conflict': { 'zh-CN': "保存期间规则被其他程序修改。请检查 GEMINI.md 和备份。", 'zh-TW': "儲存期間其他程式修改了規則。請檢查 GEMINI.md 和備份。", en: "Rules changed while saving. Check GEMINI.md and the backup." },
  'visualExplain.readError': { 'zh-CN': "无法读取图文讲解设置，请重试。", 'zh-TW': "無法讀取圖文講解設定，請重試。", en: "Couldn’t read visual guidance settings. Try again." },
  'visualExplain.retry': { 'zh-CN': "重试读取", 'zh-TW': "重試讀取", en: "Retry loading" },
  'visualExplain.error': { 'zh-CN': "无法安全更新配置。请检查文件权限、受管标记和其他正在写入的窗口。", 'zh-TW': "無法安全更新設定。請檢查檔案權限、受管標記及其他寫入中的視窗。", en: "Could not safely update settings. Check permissions, rule markers and other windows writing to the file." },
  'visualExplain.drift': { 'zh-CN': "规则内容、保存的设置或 Python 环境已有变化。请核对选项，再手动同步。", 'zh-TW': "規則內容、儲存的設定或 Python 環境已變更。請先確認選項，再手動同步。", en: "The rules, saved settings or Python environment have changed. Review the options before syncing." },
  'visualExplain.mediaUnavailable': { 'zh-CN': "当前窗口不支持内联预览，仍可查看图片说明和文件链接。", 'zh-TW': "此視窗不支援行內預覽，本機圖片會保留文字說明和檔案連結。", en: "This window cannot preview local images inline. Explanations and file links still work." },
  'visualExplain.mediaExpanded': { 'zh-CN': "本机图片默认展开，点击缩略图可查看大图。", 'zh-TW': "本機圖片預設為展開，按一下縮圖可查看大圖。", en: "Local previews start expanded. Select a thumbnail to enlarge it." },
  'visualExplain.mediaCollapsed': { 'zh-CN': "本机图片默认折叠，点击图片计数条可展开。", 'zh-TW': "本機圖片預設為摺疊，按一下圖片數量列即可展開。", en: "Local previews start collapsed. Select the image count to expand them." },
  'visualExplain.mediaOff': { 'zh-CN': "内联预览已关闭。仍会保留图表说明和文件链接。", 'zh-TW': "行內預覽已關閉。圖表說明和檔案連結仍會保留。", en: "Inline previews are off. Explanations and file links still work." },
  'visualExplain.mediaSettings': { 'zh-CN': "图片预览设置", 'zh-TW': "圖片預覽設定", en: "Image preview settings" },
  'visualExplain.settings': { 'zh-CN': "图文讲解设置", 'zh-TW': "圖文講解設定", en: "Visual explanation settings" },
  'rehydrate.err.ruleReadFailed': { 'zh-CN': "无法安全读取 GEMINI.md。请检查文件大小、编码和访问权限。", 'zh-TW': "無法安全讀取 GEMINI.md。請檢查檔案大小、編碼與存取權限。", en: "Cannot safely read GEMINI.md. Check the file size, encoding and permissions." },
  'visualExplain.sync': { 'zh-CN': "同步当前选项", 'zh-TW': "同步目前選項", en: "Sync current options" },
  'visualExplain.envTitle': { 'zh-CN': "绘图 Python 环境（虚拟环境优先）", 'zh-TW': "繪圖 Python 環境（虛擬環境優先）", en: "Plotting Python environment (virtual env first)" },
  'visualExplain.envReprobe': { 'zh-CN': "重新探测", 'zh-TW': "重新偵測", en: "Re-scan" },
  'visualExplain.envNone': { 'zh-CN': "未发现可用 Python 3 环境，将优先使用轻量 HTML/SVG 模板。", 'zh-TW': "未發現可用 Python 3 環境，將優先使用輕量 HTML/SVG 範本。", en: "No Python 3 environment found; lightweight HTML/SVG templates will be used." },
  'visualExplain.depsReady': { 'zh-CN': "核心绘图库已就绪", 'zh-TW': "核心繪圖函式庫已就緒", en: "Core plotting libraries ready" },
  'visualExplain.depsMissing': { 'zh-CN': "缺少绘图库：{pkgs}", 'zh-TW': "缺少繪圖函式庫：{pkgs}", en: "Missing plotting libraries: {pkgs}" },
  'visualExplain.installDeps': { 'zh-CN': "一键安装缺失绘图库", 'zh-TW': "一鍵安裝缺少的繪圖函式庫", en: "Install missing plotting libraries" },
  'visualExplain.installIntoManagedVenv': { 'zh-CN': "创建独立绘图环境并安装", 'zh-TW': "建立獨立繪圖環境並安裝", en: "Create isolated venv & install" },
  'visualExplain.installingDeps': { 'zh-CN': "正在安装绘图库…", 'zh-TW': "正在安裝繪圖函式庫…", en: "Installing plotting libraries..." },
  'visualExplain.installSuccess': { 'zh-CN': "绘图库安装完成，已刷新环境状态。", 'zh-TW': "繪圖函式庫安裝完成，已更新環境狀態。", en: "Plotting libraries installed and environment refreshed." },
  'visualExplain.installSuccessManaged': { 'zh-CN': "已在插件独立绘图虚拟环境中完成安装并自动切换，原基础环境未做改动。", 'zh-TW': "已在套件獨立繪圖虛擬環境中完成安裝並自動切換，原基礎環境未做改動。", en: "Installed in the plugin-managed plotting virtual environment and switched automatically; the base Python was left untouched." },
  'visualExplain.installFailed': { 'zh-CN': "绘图库安装失败：{err}", 'zh-TW': "繪圖函式庫安裝失敗：{err}", en: "Failed to install plotting libraries: {err}" },
  'visualExplain.tierManagedVenv': { 'zh-CN': "独立绘图环境", 'zh-TW': "獨立繪圖環境", en: "Managed plotting venv" },
  'visualExplain.tierBaseProtected': { 'zh-CN': "受保护基础环境", 'zh-TW': "受保護基礎環境", en: "Protected base Python" },
  'visualExplain.tierEmbeddable': { 'zh-CN': "内置精简运行时", 'zh-TW': "內建精簡執行環境", en: "Embedded runtime" },
  'visualExplain.installHintManagedVenv': { 'zh-CN': "当前为基础或只读 Python 环境；点击安装将以此为底座自动创建独立绘图虚拟环境并切换使用，不会改动原环境。", 'zh-TW': "目前為基礎或唯讀 Python 環境；點擊安裝將以此為底座自動建立獨立繪圖虛擬環境並切換使用，不會改動原環境。", en: "This is a base or read-only Python environment. Clicking install creates an isolated plotting virtual environment from it without modifying the original Python." },
  'visualExplain.installHintEmbeddable': { 'zh-CN': "当前为内置精简 Python 运行时，不支持直接安装绘图库。请改选其他本地 Python 或虚拟环境，或继续使用轻量 HTML/SVG 模板。", 'zh-TW': "目前為內建精簡 Python 執行環境，不支援直接安裝繪圖函式庫。請改選其他本機 Python 或虛擬環境，或繼續使用輕量 HTML/SVG 範本。", en: "This embedded Python runtime does not support direct package installation. Choose another local Python/venv or keep using lightweight HTML/SVG templates." },
  'visualExplain.installHintNoPip': { 'zh-CN': "当前虚拟环境未内置 pip；点击安装将优先尝试本机 uv 或 ensurepip 自动补齐。", 'zh-TW': "目前虛擬環境未內建 pip；點擊安裝將優先嘗試本機 uv 或 ensurepip 自動補齊。", en: "This virtual environment has no pip installed. Clicking install will try local uv or ensurepip automatically." },
  'visualExplain.installHintProjectLocked': { 'zh-CN': "当前为项目虚拟环境（{name}）；为避免改动项目依赖锁文件，建议优先复用已就绪环境或改用独立绘图环境。", 'zh-TW': "目前為專案虛擬環境（{name}）；為避免改動專案相依鎖定檔，建議優先複用已就緒環境或改用獨立繪圖環境。", en: "This is a project virtual environment ({name}). To avoid altering project lockfiles, prefer an already-ready environment or the managed plotting venv." },
  'visualExplain.err.externally_managed': { 'zh-CN': "目标 Python 启用了系统包保护（PEP 668），无法直接写入依赖", 'zh-TW': "目標 Python 啟用了系統套件保護（PEP 668），無法直接寫入相依套件", en: "Target Python is externally managed (PEP 668) and blocks direct writes" },
  'visualExplain.err.pip_missing': { 'zh-CN': "当前环境缺少 pip 且未检测到可用的 uv 或 ensurepip，请先安装 pip 或切换其他 Python", 'zh-TW': "目前環境缺少 pip 且未偵測到可用的 uv 或 ensurepip，請先安裝 pip 或切換其他 Python", en: "pip is missing and neither uv nor ensurepip is available; install pip or pick another Python" },
  'visualExplain.err.venv_module_missing': { 'zh-CN': "当前 Python 缺少 venv 模块（Linux 请安装 python3-venv 或安装 uv 后重试）", 'zh-TW': "目前 Python 缺少 venv 模組（Linux 請安裝 python3-venv 或安裝 uv 後重試）", en: "Python venv module is unavailable (on Linux, install python3-venv or uv and retry)" },
  'visualExplain.err.embeddable_python': { 'zh-CN': "内置精简 Python 运行时不支持直接安装绘图库，请改选其他本地 Python 或虚拟环境", 'zh-TW': "內建精簡 Python 執行環境不支援直接安裝繪圖函式庫，請改選其他本機 Python 或虛擬環境", en: "Embedded Python runtime does not support installing plotting packages directly" },
  'visualExplain.err.permission_denied': { 'zh-CN': "没有目标目录的写入权限，请检查目录权限或改用用户目录下的虚拟环境", 'zh-TW': "沒有目標目錄的寫入權限，請檢查目錄權限或改用使用者目錄下的虛擬環境", en: "Permission denied writing to target directory; check permissions or use a user-writable venv" },
  'visualExplain.err.ssl_error': { 'zh-CN': "TLS/SSL 证书或底层库加载失败，请检查代理证书配置或 Conda 环境完整性", 'zh-TW': "TLS/SSL 憑證或底層函式庫載入失敗，請檢查代理憑證設定或 Conda 環境完整性", en: "TLS/SSL certificate or library loading failed; check proxy certificates or Conda DLLs" },
  'visualExplain.err.network_error': { 'zh-CN': "网络或镜像源连接失败，请检查网络、代理或 pip/uv 镜像源设置后重试", 'zh-TW': "網路或鏡像站連線失敗，請檢查網路、代理或 pip/uv 鏡像站設定後重試", en: "Network or package index connection failed; check network, proxy or mirror settings" },
  'visualExplain.err.install_timeout': { 'zh-CN': "依赖安装超时（超过 180 秒），请检查网络连接或配置更快的镜像源后重试", 'zh-TW': "相依套件安裝逾時（超過 180 秒），請檢查網路連線或設定更快的鏡像站後重試", en: "Package installation timed out (180s); check connectivity or configure a faster mirror" },
  'visualExplain.err.untrusted_python': { 'zh-CN': "所选 Python 路径未通过环境列表校验，请先点击「重新探测」后再试", 'zh-TW': "所選 Python 路徑未通過環境清單驗證，請先點擊「重新偵測」後再試", en: "Selected Python path is not in the verified environment list; click Re-scan and retry" },
  'visualExplain.err.managed_venv_untrusted': { 'zh-CN': "受管虚拟环境目录存在非受管文件或链接异常，出于安全考虑已中止写入", 'zh-TW': "受管虛擬環境目錄存在非受管檔案或連結異常，出於安全考量已中止寫入", en: "Managed venv directory contains untrusted files or links; write aborted for safety" },
  'visualExplain.err.install_in_progress': { 'zh-CN': "已有绘图库安装任务正在进行中，请稍候完成后再试", 'zh-TW': "已有繪圖函式庫安裝工作正在進行中，請稍候完成後再試", en: "A plotting library installation is already in progress; please wait until it finishes" },
  'visualExplain.err.install_failed': { 'zh-CN': "依赖安装进程异常退出", 'zh-TW': "相依套件安裝程序異常結束", en: "Package installation exited with an error" },
  'visualExplain.err.detailPrefix': { 'zh-CN': "详情：{detail}", 'zh-TW': "詳情：{detail}", en: "Details: {detail}" },
  'nudge.card.title': { 'zh-CN': '防长链静默进度汇报（边干边说）', 'zh-TW': '防長鏈靜默進度回報（邊做邊說）', en: 'Anti-Silence Progress Nudge' },
  'nudge.card.desc': { 'zh-CN': '连续 5 步或 60 秒静默调用工具时轻推 1 次进展汇报，同步管理 Hook 与 GEMINI.md 规则（默认关闭）.', 'zh-TW': '連續 5 步或 60 秒靜默呼叫工具時輕推 1 次進展回報，同步管理 Hook 與 GEMINI.md 規則（預設關閉）.', en: 'Gently nudges 1 progress update after 5 silent tool turns or 60s; manages hook & GEMINI.md block (off by default).' },
  'nudge.status.enabled': { 'zh-CN': '已开启', 'zh-TW': '已開啟', en: 'Enabled' },
  'nudge.status.off': { 'zh-CN': '未开启', 'zh-TW': '未開啟', en: 'Off' },
  'nudge.status.broken': { 'zh-CN': '待修复', 'zh-TW': '待修復', en: 'Needs Setup' },
  'nudge.status.unread': { 'zh-CN': '未读取', 'zh-TW': '未讀取', en: 'Unread' },
  'nudge.result.enabled': { 'zh-CN': '✓ 已开启防长链静默进度汇报，已同步部署 Hook 与 GEMINI.md 规则块.', 'zh-TW': '✓ 已開啟防長鏈靜默進度回報，已同步部署 Hook 與 GEMINI.md 規則區塊.', en: '✓ Anti-Silence Progress Nudge enabled; hook and GEMINI.md block synced.' },
  'nudge.result.enabledAdopted': { 'zh-CN': '✓ 已开启防长链静默进度汇报，旧外部文件已自动备份为 .external.bak 并平滑接管.', 'zh-TW': '✓ 已開啟防長鏈靜默進度回報，舊外部檔案已自動備份為 .external.bak 並平滑接管.', en: '✓ Anti-Silence Progress Nudge enabled; existing external files backed up to .external.bak and adopted smoothly.' },
  'nudge.result.disabled': { 'zh-CN': '✓ 已关闭防长链静默进度汇报，已移除对应 Hook 与 GEMINI.md 规则块（其他配置已保留）.', 'zh-TW': '✓ 已關閉防長鏈靜默進度回報，已移除對應 Hook 與 GEMINI.md 規則區塊（其他設定已保留）.', en: '✓ Disabled Anti-Silence Progress Nudge; removed hook and GEMINI.md block while preserving other configs.' },
  'nudge.result.busy': { 'zh-CN': '正在更新防静默进度汇报配置…', 'zh-TW': '正在更新防靜默進度回報設定…', en: 'Updating Anti-Silence Progress Nudge…' },
  'nudge.result.fail': { 'zh-CN': '操作失败：{err}', 'zh-TW': '操作失敗：{err}', en: 'Operation failed: {err}' },
  'nudge.err.missingScript': { 'zh-CN': '配置文件已注册 silent-turn-nudge，但缺失脚本文件 silent_turn_nudge.py，请重新开启.', 'zh-TW': '設定檔已註冊 silent-turn-nudge，但缺少腳本檔案 silent_turn_nudge.py，請重新開啟.', en: 'silent-turn-nudge is registered, but silent_turn_nudge.py is missing. Re-enable to restore it.' },
  'nudge.err.missingBundledScript': { 'zh-CN': '未找到随包附带的 silent_turn_nudge.py 脚本资源.', 'zh-TW': '未找到隨包附帶的 silent_turn_nudge.py 腳本資源.', en: 'Bundled silent_turn_nudge.py script resource not found.' },

  'autoguard.picker.triggerLabel': { 'zh-CN': 'Auto', 'zh-TW': 'Auto', en: 'Auto' },
  'autoguard.picker.title': { 'zh-CN': 'Auto 智能审批', 'zh-TW': 'Auto 智慧審批', en: 'Auto Smart Guard' },
  'autoguard.picker.desc.smart': { 'zh-CN': '自动放行常规操作，高危命令与跨工作区修改弹窗确认', 'zh-TW': '自動放行常規操作，高危指令與跨工作區修改彈窗確認', en: 'Auto-approve safe actions; ask on risky or out-of-workspace ops' },
  'autoguard.picker.desc.strict_auto': { 'zh-CN': '仅自动放行安全白名单与工作区内编辑，其余操作弹窗确认', 'zh-TW': '僅自動放行安全白名單與工作區內編輯，其餘操作彈窗確認', en: 'Auto-approve allowlisted & workspace edits only; ask on others' },
  'autoguard.picker.desc.guard_only': { 'zh-CN': '仅拦截高危命令与越界修改，其余按宿主预设处理', 'zh-TW': '僅攔截高危指令與越界修改，其餘按宿主預設處理', en: 'Intercept risky & out-of-workspace ops only' },
  'autoguard.card.title': { 'zh-CN': 'Auto 智能审批护栏 · Win10 可用', 'zh-TW': 'Auto 智慧審批護欄 · Win10 可用', en: 'Auto Smart Approval Guard' },
  'ns.autoguard.desc': { 'zh-CN': '在输入框 Turbo 菜单补充 Auto 档位：常规操作免点确认，高危命令与跨工作区修改强制弹窗拦截', 'zh-TW': '在輸入框 Turbo 選單補充 Auto 檔位：常規操作免點確認，高危指令與跨工作區修改強制彈窗攔截', en: 'Adds an Auto option to the composer Turbo menu via PreToolUse hook' },
  'autoguard.mode.smart': { 'zh-CN': '智能平衡', 'zh-TW': '智慧平衡', en: 'Smart' },
  'autoguard.mode.strict_auto': { 'zh-CN': '严格白名单', 'zh-TW': '嚴格白名單', en: 'Strict' },
  'autoguard.mode.guard_only': { 'zh-CN': '仅高危护栏', 'zh-TW': '僅高危護欄', en: 'Guard Only' },
  'autoguard.status.unread': { 'zh-CN': '未读取', 'zh-TW': '未讀取', en: 'Unread' },
  'autoguard.status.enabled': { 'zh-CN': '已启用', 'zh-TW': '已啟用', en: 'Enabled' },
  'autoguard.status.disabled': { 'zh-CN': '已停用', 'zh-TW': '已停用', en: 'Paused' },
  'autoguard.status.notInstalled': { 'zh-CN': '未开启', 'zh-TW': '未開啟', en: 'Off' },
  'autoguard.status.broken': { 'zh-CN': '待修复', 'zh-TW': '待修復', en: 'Needs Setup' },
  'autoguard.btn.enable': { 'zh-CN': '开启', 'zh-TW': '開啟', en: 'Enable' },
  'autoguard.btn.disable': { 'zh-CN': '停用', 'zh-TW': '停用', en: 'Pause' },
  'autoguard.btn.remove': { 'zh-CN': '卸载移除', 'zh-TW': '解除安裝', en: 'Remove' },
  'autoguard.result.enabled': { 'zh-CN': '✓ 已开启 Auto 智能审批护栏', 'zh-TW': '✓ 已開啟 Auto 智慧審批護欄', en: '✓ Auto Smart Approval Guard enabled' },
  'autoguard.result.disabled': { 'zh-CN': '✓ 已停用 Auto 智能审批护栏', 'zh-TW': '✓ 已停用 Auto 智慧審批護欄', en: '✓ Auto Smart Approval Guard paused' },
  'autoguard.result.removed': { 'zh-CN': '✓ 已卸载移除 Auto 智能审批护栏', 'zh-TW': '✓ 已解除安裝 Auto 智慧審批護欄', en: '✓ Auto Smart Approval Guard removed' },
  'autoguard.result.noBridge': { 'zh-CN': '当前预览模式未连接到本机配置桥接，可通过 node cli.js autoguard-status 或 autoguard:enable 管理.', 'zh-TW': '目前預覽模式未連線到本機設定橋接，可透過 node cli.js autoguard-status 或 autoguard:enable 管理.', en: 'Local config bridge unavailable. Use `node cli.js autoguard:enable`.' },

  'colors.swatchTitle': { 'zh-CN': '点击打开调色板', 'zh-TW': '點擊開啟調色盤', en: 'Click to pick color' },
  'colors.lvl0Title': { 'zh-CN': '热力图第1档：少/无用量（点击独立调色）', 'zh-TW': '熱力圖第1檔：少/無用量（點擊獨立調色）', en: 'Heatmap Level 1: None/Low (click to edit)' },
  'colors.lvl1Title': { 'zh-CN': '热力图第2档：低用量（点击独立调色）', 'zh-TW': '熱力圖第2檔：低用量（點擊獨立調色）', en: 'Heatmap Level 2: Light (click to edit)' },
  'colors.lvl2Title': { 'zh-CN': '热力图第3档：中等用量（点击独立调色）', 'zh-TW': '熱力圖第3檔：中等用量（點擊獨立調色）', en: 'Heatmap Level 3: Medium (click to edit)' },
  'colors.lvl3Title': { 'zh-CN': '热力图第4档：高用量（点击独立调色）', 'zh-TW': '熱力圖第4檔：高用量（點擊獨立調色）', en: 'Heatmap Level 4: High (click to edit)' },
  'colors.lvl4Title': { 'zh-CN': '热力图第5档：多/峰值用量（点击独立调色）', 'zh-TW': '熱力圖第5檔：多/峰值用量（點擊獨立調色）', en: 'Heatmap Level 5: Peak (click to edit)' },
  'colors.panelBgSwatch': { 'zh-CN': '面板与菜单背景色', 'zh-TW': '面板與選單背景色', en: 'Panel & Menu Background' },
  'cp.closeAria': { 'zh-CN': '关闭调色器', 'zh-TW': '關閉調色盤', en: 'Close color picker' },
  'cp.eyedropperTitle': { 'zh-CN': '屏幕取色器 (吸管)', 'zh-TW': '螢幕取色器 (吸管)', en: 'Eyedropper' },
  'cp.hexAria': { 'zh-CN': 'HEX 色值', 'zh-TW': 'HEX 色值', en: 'HEX value' },
  'cp.copyHex': { 'zh-CN': '复制 HEX', 'zh-TW': '複製 HEX', en: 'Copy HEX' },
  'cp.rgbAria': { 'zh-CN': 'RGB 色值', 'zh-TW': 'RGB 色值', en: 'RGB value' },
  'cp.copyRgb': { 'zh-CN': '复制 RGB', 'zh-TW': '複製 RGB', en: 'Copy RGB' },
  'cp.hslAria': { 'zh-CN': 'HSL 色值', 'zh-TW': 'HSL 色值', en: 'HSL value' },
  'cp.copyHsl': { 'zh-CN': '复制 HSL', 'zh-TW': '複製 HSL', en: 'Copy HSL' },
  'update.dialogAria': { 'zh-CN': '软件更新', 'zh-TW': '軟體更新', en: 'Software Update' },

  'plan.country.title': { 'zh-CN': '仅作为本地显示记录 · 不修改实际 Google 账号', 'zh-TW': '僅作為本機顯示記錄 · 不修改實際 Google 帳號', en: 'Local display record only · does not change your Google account' },
  'plan.region.title': { 'zh-CN': '实际购买或支付订阅所在的国家或地区', 'zh-TW': '實際購買或支付訂閱所在的國家或地區', en: 'Country or region where the subscription is billed' },
  'plan.currency.aria': { 'zh-CN': '选择订阅币种', 'zh-TW': '選擇訂閱幣別', en: 'Select subscription currency' },
  'plan.currency.title': { 'zh-CN': '订阅计价与结算币种', 'zh-TW': '訂閱計價與結算幣別', en: 'Subscription billing currency' },
  'plan.country.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'plan.region.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'plan.cnyApprox': { 'zh-CN': '≈ ¥{val} CNY/月', 'zh-TW': '約 ¥{val} CNY/月', en: '≈ ${val}/mo' },
  'plan.cnyShort': { 'zh-CN': '≈ ¥{val} CNY', 'zh-TW': '約 ¥{val} CNY', en: 'approx. ${val} USD' },
  'plan.usdApprox': { 'zh-CN': '≈ ${val} USD', 'zh-TW': '約 ${val} USD', en: 'approx. ${val} USD' },
  'plan.usdApproxMo': { 'zh-CN': '≈ ${val} USD/月', 'zh-TW': '約 ${val} USD/月', en: 'approx. ${val} USD/mo' },
  'datePicker.placeholder': { 'zh-CN': '年 / 月 / 日', 'zh-TW': '年 / 月 / 日', en: 'YYYY-MM-DD' },
  'datePicker.clear': { 'zh-CN': '清除', 'zh-TW': '清除', en: 'Clear' },
  'datePicker.today': { 'zh-CN': '今天', 'zh-TW': '今天', en: 'Today' },
  'datePicker.prevMonth': { 'zh-CN': '上个月', 'zh-TW': '上個月', en: 'Previous month' },
  'datePicker.nextMonth': { 'zh-CN': '下个月', 'zh-TW': '下個月', en: 'Next month' },
  'datePicker.weekdays': { 'zh-CN': '日,一,二,三,四,五,六', 'zh-TW': '日,一,二,三,四,五,六', en: 'Su,Mo,Tu,We,Th,Fr,Sa' },
  'datePicker.monthTitle': { 'zh-CN': '{y}年{m}月', 'zh-TW': '{y}年{m}月', en: '{monthEn} {y}' },
  'datePicker.ariaLabel': { 'zh-CN': '选择权益到期日期', 'zh-TW': '選擇權益到期日期', en: 'Choose expiration date' },
  'plan.acqOpt.normal_paid': { 'zh-CN': '正常官方付费订阅', 'zh-TW': '正常官方付費訂閱', en: 'Standard paid subscription' },
  'plan.acqOpt.student_offer': { 'zh-CN': '学生教育优惠 · Google AI Pro', 'zh-TW': '學生教育優惠 · Google AI Pro', en: 'Student discount · Google AI Pro' },
  'plan.acqOpt.pixel_bundle': { 'zh-CN': 'Pixel 手机购机赠送权益', 'zh-TW': 'Pixel 手機購機贈送權益', en: 'Pixel phone bundle perk' },
  'plan.acqOpt.chromebook_bundle': { 'zh-CN': 'Chromebook 购机赠送权益', 'zh-TW': 'Chromebook 購機贈送權益', en: 'Chromebook bundle perk' },
  'plan.acqOpt.samsung_galaxy': { 'zh-CN': 'Samsung Galaxy 手机赠送权益', 'zh-TW': 'Samsung Galaxy 手機贈送權益', en: 'Samsung Galaxy perk' },
  'plan.acqOpt.jio_offer': { 'zh-CN': 'Jio 运营商优惠活动', 'zh-TW': 'Jio 電信優惠活動', en: 'Jio carrier promotion' },
  'plan.acqOpt.partner_carrier': { 'zh-CN': '合作运营商 / 活动赠送', 'zh-TW': '合作電信商 / 活動贈送', en: 'Carrier / partner promotion' },
  'plan.acqOpt.family_sharing': { 'zh-CN': 'Google 家庭共享成员', 'zh-TW': 'Google 家庭共享成員', en: 'Google Family Sharing' },
  'plan.acqOpt.official_promo': { 'zh-CN': '官方试用 / 促销优惠', 'zh-TW': '官方試用 / 促銷優惠', en: 'Official trial / promo' },
  'plan.acqOpt.custom_source': { 'zh-CN': '其他自定义渠道', 'zh-TW': '其他自訂管道', en: 'Other custom source' },
  'plan.form.presetPlaceholder': { 'zh-CN': '选择预设地区 · 自动填入价格与汇率', 'zh-TW': '選擇預設地區 · 自動填入價格與匯率', en: 'Choose preset region · auto-fill price' },
  'plan.form.presetCustom': { 'zh-CN': '自定义输入地区', 'zh-TW': '自訂輸入地區', en: 'Custom region' },
  'plan.form.countryPh': { 'zh-CN': '例如 US 美国', 'zh-TW': '例如 US 美國', en: 'e.g. US United States' },
  'plan.form.regionPh': { 'zh-CN': '例如 KR 韩国 或 AU 澳大利亚', 'zh-TW': '例如 KR 韓國 或 AU 澳洲', en: 'e.g. KR South Korea or AU Australia' },
  'plan.form.presetLine': { 'zh-CN': '{flag} {id} {name} · {sym}{price}/月{conv}', 'zh-TW': '{flag} {id} {name} · {sym}{price}/月{conv}', en: '{flag} {id} {name} · {sym}{price}/mo{conv}' },
  'plan.form.presetLineCny': { 'zh-CN': '{flag} {id} {name} · ¥{price}/月{conv}', 'zh-TW': '{flag} {id} {name} · ¥{price}/月{conv}', en: '{flag} {id} {name} · ¥{price}/mo{conv}' },
  'plan.cycleOpt.monthly': { 'zh-CN': '月付', 'zh-TW': '月付', en: 'Monthly' },
  'plan.cycleOpt.yearly': { 'zh-CN': '年付', 'zh-TW': '年付', en: 'Yearly' },
  'plan.cycleOpt.free': { 'zh-CN': '免费 / 促销赠送', 'zh-TW': '免費 / 促銷贈送', en: 'Free / Promo' },
  'plan.cycleOpt.included': { 'zh-CN': '随套餐包含', 'zh-TW': '隨方案包含', en: 'Included in bundle' },
  'plan.cycleOpt.other': { 'zh-CN': '其他周期', 'zh-TW': '其他週期', en: 'Other cycle' },
  'tokens.heat.prevTitle': { 'zh-CN': '上一个周期', 'zh-TW': '上一個週期', en: 'Previous period' },
  'tokens.heat.nextTitle': { 'zh-CN': '下一个周期', 'zh-TW': '下一個週期', en: 'Next period' },
  'tokens.heat.tabsAria': { 'zh-CN': '热力图时间维度', 'zh-TW': '熱力圖時間維度', en: 'Heatmap time dimension' },
  'tokens.heat.legendTitle': { 'zh-CN': '点击任意档位色块即可单独自定义该档颜色', 'zh-TW': '點擊任意檔位色塊即可單獨自訂該檔顏色', en: 'Click any legend swatch to customize its color' },
  'tokens.heat.lvl0Aria': { 'zh-CN': '热力图第1档颜色', 'zh-TW': '熱力圖第1檔顏色', en: 'Heatmap level 1 color' },
  'tokens.heat.lvl0Swatch': { 'zh-CN': '色阶第 1 档（少/无用量）', 'zh-TW': '色階第 1 檔（少/無用量）', en: 'Heatmap Level 1 (None/Low)' },
  'tokens.heat.lvl1Aria': { 'zh-CN': '热力图第2档颜色', 'zh-TW': '熱力圖第2檔顏色', en: 'Heatmap level 2 color' },
  'tokens.heat.lvl1Swatch': { 'zh-CN': '色阶第 2 档（低用量）', 'zh-TW': '色階第 2 檔（低用量）', en: 'Heatmap Level 2 (Light)' },
  'tokens.heat.lvl2Aria': { 'zh-CN': '热力图第3档颜色', 'zh-TW': '熱力圖第3檔顏色', en: 'Heatmap level 3 color' },
  'tokens.heat.lvl2Swatch': { 'zh-CN': '色阶第 3 档（中等用量）', 'zh-TW': '色階第 3 檔（中等用量）', en: 'Heatmap Level 3 (Medium)' },
  'tokens.heat.lvl3Aria': { 'zh-CN': '热力图第4档颜色', 'zh-TW': '熱力圖第4檔顏色', en: 'Heatmap level 4 color' },
  'tokens.heat.lvl3Swatch': { 'zh-CN': '色阶第 4 档（高用量）', 'zh-TW': '色階第 4 檔（高用量）', en: 'Heatmap Level 4 (High)' },
  'tokens.heat.lvl4Aria': { 'zh-CN': '热力图第5档颜色', 'zh-TW': '熱力圖第5檔顏色', en: 'Heatmap level 5 color' },
  'tokens.heat.lvl4Swatch': { 'zh-CN': '色阶第 5 档（多/峰值用量）', 'zh-TW': '色階第 5 檔（多/尖峰用量）', en: 'Heatmap Level 5 (Peak)' },
  'tokens.heat.lowEndAria': { 'zh-CN': '热力图少端颜色', 'zh-TW': '熱力圖少端顏色', en: 'Heatmap low end color' },
  'tokens.heat.lowEndSwatch': { 'zh-CN': '热力图「少」端颜色', 'zh-TW': '熱力圖「少」端顏色', en: 'Heatmap Low Color' },
  'tokens.heat.highEndAria': { 'zh-CN': '热力图多端颜色', 'zh-TW': '熱力圖多端顏色', en: 'Heatmap high end color' },
  'tokens.heat.highEndSwatch': { 'zh-CN': '热力图「多」端颜色', 'zh-TW': '熱力圖「多」端顏色', en: 'Heatmap High Color' },
  'tokens.heat.totalSwatch': { 'zh-CN': '累计 token 用量', 'zh-TW': '累計 Token 用量', en: 'Total Tokens Color' },
  'tokens.heat.accentSwatch': { 'zh-CN': 'Token 強調色', 'zh-TW': 'Token 強調色', en: 'Token Accent Color' },

  'drawer.shortExpand': { 'zh-CN': '▼ 展开', 'zh-TW': '▼ 展開', en: '▼ Expand' },
  'drawer.shortCollapse': { 'zh-CN': '▲ 收起', 'zh-TW': '▲ 收起', en: '▲ Collapse' },
  'scan.failPrefix': { 'zh-CN': '读取会话失败：{err}', 'zh-TW': '讀取工作階段失敗：{err}', en: 'Failed to read session: {err}' },
  'scan.notLoadedPrefix': { 'zh-CN': '无法读取全量会话：{err}', 'zh-TW': '無法讀取全量工作階段：{err}', en: 'Failed to scan session: {err}' },
  'mod.proxy.emptyErr': { 'zh-CN': '请输入有效的代理地址', 'zh-TW': '請輸入有效的代理位址', en: 'Enter a valid proxy URL' },
  'mod.proxy.toggleFail': { 'zh-CN': '切换失败', 'zh-TW': '切換失敗', en: 'Toggle failed' },
  'mod.proxy.connOk': { 'zh-CN': '✓ 本地代理正常，Google 连通 ({ms}ms)', 'zh-TW': '✓ 本機代理正常，Google 連通 ({ms}ms)', en: '✓ Proxy healthy, Google reachable ({ms}ms)' },
  'mod.proxy.connFail': { 'zh-CN': '✕ 连通性测试失败：{detail}', 'zh-TW': '✕ 連通性測試失敗：{detail}', en: '✕ Connectivity test failed: {detail}' },

  'badge.quota.aria': { 'zh-CN': '模型剩余额度与重置状态', 'zh-TW': '模型剩餘額度與重設狀態', en: 'Model remaining quota and reset status' },
  'overflow.quota': { 'zh-CN': '模型额度', 'zh-TW': '模型額度', en: 'Model Quota' },
  'quota.panel.aria': { 'zh-CN': '模型额度看板', 'zh-TW': '模型額度看板', en: 'Model Quota Board' },
  'quota.panel.title': { 'zh-CN': '模型额度看板', 'zh-TW': '模型額度看板', en: 'Model Quota' },
  'quota.refresh.aria': { 'zh-CN': '手动刷新模型额度', 'zh-TW': '手動重新整理模型額度', en: 'Refresh model quota' },
  'quota.refresh.btn': { 'zh-CN': '刷新', 'zh-TW': '重新整理', en: 'Refresh' },
  'quota.refresh.busy': { 'zh-CN': '刷新中', 'zh-TW': '更新中', en: 'Syncing' },
  'quota.refresh.done': { 'zh-CN': '✓ 已刷新', 'zh-TW': '✓ 已更新', en: '✓ Refreshed' },
  'quota.refresh.failed': { 'zh-CN': '刷新失败', 'zh-TW': '重新整理失敗', en: 'Refresh failed' },
  'quota.refresh.cached': { 'zh-CN': '仅缓存', 'zh-TW': '僅快取', en: 'Cached only' },
  'quota.refresh.fallbackTip': { 'zh-CN': '实时刷新不可用，已保留缓存', 'zh-TW': '即時重新整理不可用，已保留快取', en: 'Live refresh unavailable, showing cache' },
  'quota.refresh.upToDate': { 'zh-CN': '已更新', 'zh-TW': '已更新', en: 'Up to date' },
  'quota.fallback.banner': { 'zh-CN': '当前宿主不支持实时强制刷新，已保留同账号缓存数据.', 'zh-TW': '目前宿主不支援即時強制重新整理，已保留同帳號快取資料.', en: 'Host does not support live force refresh, showing cached data for this account.' },
  'quota.fallback.noDataBanner': { 'zh-CN': '当前宿主不支持实时强制刷新，且暂无可用缓存数据.', 'zh-TW': '目前宿主不支援即時強制重新整理，且暫無可用快取資料.', en: 'Host does not support live force refresh and no cached quota data is available.' },
  'quota.retry': { 'zh-CN': '重试', 'zh-TW': '重試', en: 'Retry' },
  'quota.time.updated': { 'zh-CN': '数据更新时间', 'zh-TW': '資料更新時間', en: 'Updated' },
  'quota.time.nextRefresh': { 'zh-CN': '下次自动刷新', 'zh-TW': '下次自動重新整理', en: 'Next Refresh' },
  'quota.time.reset': { 'zh-CN': '当前额度重置', 'zh-TW': '目前額度重設', en: 'Quota Reset' },
  'quota.time.paused': { 'zh-CN': '后台已暂停', 'zh-TW': '背景已暫停', en: 'Paused in background' },
  'quota.time.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'quota.dial.aria': { 'zh-CN': '重置倒计时 {time}', 'zh-TW': '重設倒數 {time}', en: 'Reset countdown {time}' },
  'quota.dial.tooltip': { 'zh-CN': '已过 {elapsed}% · 剩余 {remain}% · 距重置 {exact} · 重置 {reset}', 'zh-TW': '已過 {elapsed}% · 剩餘 {remain}% · 距重設 {exact} · 重設 {reset}', en: 'Elapsed {elapsed}% · Left {remain}% · In {exact} · Reset {reset}' },
  'quota.dial.pending': { 'zh-CN': '重置时间待识别', 'zh-TW': '重設時間待識別', en: 'Reset time pending' },
  'quota.board.panelHeader': { 'zh-CN': 'Gemini 独立池 · Claude / GPT 共用池', 'zh-TW': 'Gemini 獨立池 · Claude / GPT 共用池', en: 'Gemini Pool · Claude / GPT Shared' },
  'quota.board.colorUniform': { 'zh-CN': '整条随档位变色', 'zh-TW': '整條隨檔位變色', en: 'Uniform Decile' },
  'quota.board.colorProgressive': { 'zh-CN': '条内 10 阶逐段加深', 'zh-TW': '條內 10 階逐段加深', en: '10-Step Gradient' },
  'quota.board.colorModeAria': { 'zh-CN': '色彩呈现模式', 'zh-TW': '色彩呈現模式', en: 'Color display mode' },
  'quota.board.geminiSub': { 'zh-CN': '', 'zh-TW': '', en: '' },
  'quota.board.sharedGroupTitle': { 'zh-CN': 'CLAUDE / GPT 共用', 'zh-TW': 'CLAUDE / GPT 共用', en: 'CLAUDE / GPT SHARED' },
  'quota.board.sharedSub': { 'zh-CN': '', 'zh-TW': '', en: '' },
  'quota.board.extraGroupTitle': { 'zh-CN': '其他独立池', 'zh-TW': '其他獨立池', en: 'OTHER POOL' },
  'quota.board.extraSub': { 'zh-CN': '', 'zh-TW': '', en: '' },
  'quota.board.gemini7dTitle': { 'zh-CN': 'Gemini · 每周限额', 'zh-TW': 'Gemini · 每週限額', en: 'Gemini · Weekly' },
  'quota.board.gemini5hTitle': { 'zh-CN': 'Gemini · 5小时限额', 'zh-TW': 'Gemini · 5小時限額', en: 'Gemini · 5h' },
  'quota.board.shared7dTitle': { 'zh-CN': 'Claude / GPT · 每周限额', 'zh-TW': 'Claude / GPT · 每週限額', en: 'Claude / GPT · Weekly' },
  'quota.board.shared5hTitle': { 'zh-CN': 'Claude / GPT · 5小时限额', 'zh-TW': 'Claude / GPT · 5小時限額', en: 'Claude / GPT · 5h' },
  'quota.board.resetSubtextWeekly': { 'zh-CN': '{countdown}后重置 · 折合 {hours} 小时 · 剩余时间 {pct}%', 'zh-TW': '{countdown}後重設 · 折合 {hours} 小時 · 剩餘時間 {pct}%', en: 'Resets in {countdown} · {hours}h total · Time left {pct}%' },
  'quota.board.badgeExhausted': { 'zh-CN': '0% 耗尽', 'zh-TW': '0% 耗盡', en: '0% Empty' },
  'quota.board.badgeRedAlert': { 'zh-CN': '≤10% 红警', 'zh-TW': '≤10% 紅警', en: '≤10% Alert' },
  'quota.board.badgeDecile': { 'zh-CN': '{pct} 档', 'zh-TW': '{pct} 檔', en: '{pct} Tier' },
  'quota.board.paceExhausted': { 'zh-CN': '已耗尽 0%', 'zh-TW': '已耗盡 0%', en: 'Exhausted 0%' },
  'quota.board.paceRedAlert': { 'zh-CN': '临界红警 ≤10%', 'zh-TW': '臨界紅警 ≤10%', en: 'Red Alert ≤10%' },
  'quota.board.paceNoBaseline': { 'zh-CN': '基线未知', 'zh-TW': '基線未知', en: 'No baseline' },
  'quota.board.noPermSubtext': { 'zh-CN': '当前套餐不包含该配额池访问权限', 'zh-TW': '目前方案不包含此配額池存取權限', en: 'Not included in current plan' },
  'quota.board.unknownSubtext': { 'zh-CN': '暂缺实时窗口数据，请手动刷新核对', 'zh-TW': '暫缺即時視窗資料，請手動重新整理核對', en: 'Window data unavailable. Refresh to check.' },
  'quota.board.updatedLabel': { 'zh-CN': '上次更新', 'zh-TW': '上次更新', en: 'Updated' },
  'quota.pool.sharedBadge': { 'zh-CN': '同池共用', 'zh-TW': '同池共用', en: 'Shared Pool' },
  'quota.current.label': { 'zh-CN': '当前会话模型', 'zh-TW': '目前工作階段模型', en: 'Active Session Model' },
  'quota.current.unmatched': { 'zh-CN': '暂未识别当前模型', 'zh-TW': '暫未識別目前模型', en: 'Active model not detected' },
  'quota.current.tag': { 'zh-CN': '当前使用', 'zh-TW': '目前使用', en: 'Active' },
  'quota.pools.heading': { 'zh-CN': '共享额度池与模型分布', 'zh-TW': '共享額度池與模型分佈', en: 'Shared Quota Pools' },
  'quota.pools.othersHeading': { 'zh-CN': '其他共享额度池', 'zh-TW': '其他共享額度池', en: 'Other Shared Quota Pools' },
  'quota.pace.labelPrefix': { 'zh-CN': '节奏', 'zh-TW': '節奏', en: 'Pace' },
  'quota.pools.browseHint': { 'zh-CN': '点击查看详情 · 不切换当前会话模型', 'zh-TW': '點擊檢視詳情 · 不切換目前工作階段模型', en: 'Click to inspect · Session model unchanged' },
  'quota.pools.empty': { 'zh-CN': '暂未获取到共享额度池数据，请点击刷新.', 'zh-TW': '暫未取得共享額度池資料，請點擊重新整理.', en: 'No shared quota pool data yet. Click Refresh.' },
  'quota.basisNote': { 'zh-CN': '百分比与重置时间来自宿主接口；「约剩余 Token」按本机输入+缓存+输出原始 Token 统计，受服务端计费权重、同池模型混用、他端消耗及周期采样覆盖度影响；校准过期或样本不足时不按有效推算展示.', 'zh-TW': '百分比與重設時間來自宿主介面；「約剩餘 Token」按本機輸入+快取+輸出原始 Token 統計，受伺服端計費權重、同池模型混用、他端消耗及週期採樣覆蓋度影響；校準過期或樣本不足時不按有效推算顯示.', en: 'Percentages and reset times come from host APIs. Estimated tokens sum raw local input, cache, and output tokens; billing weights, shared pool models, external devices, and cycle coverage affect accuracy. Expired or invalidated calibrations are never shown as reliable.' },
  'quota.usageTip': { 'zh-CN': '用量提示：使用前可先查看各池剩余额度，优先选择余量充足且适合当前任务的模型.', 'zh-TW': '用量提示：使用前可先檢視各池剩餘額度，優先選擇餘量充足且適合目前任務的模型.', en: 'Usage tip: Check pool headroom before starting heavy work and pick an available model that fits the task.' },
  'quota.est.approx': { 'zh-CN': '约剩余 {tokens} Token', 'zh-TW': '約剩餘 {tokens} Token', en: '~{tokens} tokens left' },
  'quota.est.exhausted': { 'zh-CN': '约剩余 0 Token · 额度已耗尽', 'zh-TW': '約剩餘 0 Token · 額度已耗盡', en: '0 tokens left · exhausted' },
  'quota.est.waiting': { 'zh-CN': '剩余 Token 暂无法估算，等待有效消耗样本', 'zh-TW': '剩餘 Token 暫無法估算，等待有效消耗樣本', en: 'Token estimate awaiting valid local samples' },
  'quota.est.incomplete': { 'zh-CN': '剩余 Token 暂无法估算，检测到未采集消耗或采样失真', 'zh-TW': '剩餘 Token 暫無法估算，偵測到未採集消耗或採樣失真', en: 'Token estimate unavailable due to external usage or sample distortion' },
  'quota.est.expired': { 'zh-CN': '剩余 Token 暂无法估算，历史校准已过期并等待新样本', 'zh-TW': '剩餘 Token 暫無法估算，歷史校準已過期並等待新樣本', en: 'Token estimate unavailable · calibration expired' },
  'quota.est.coverageIncomplete': { 'zh-CN': '剩余 Token 暂无法估算，缺少本周期完整覆盖记录', 'zh-TW': '剩餘 Token 暫無法估算，缺少本週期完整覆蓋記錄', en: 'Token estimate unavailable · incomplete cycle coverage' },
  'quota.est.basisDelta': { 'zh-CN': '实耗差值校准 · 估算值', 'zh-TW': '實耗差值校準 · 估算值', en: 'Delta calibrated · estimate' },
  'quota.est.basisCycle': { 'zh-CN': '本周期实耗推算 · 估算值', 'zh-TW': '本週期實耗推算 · 估算值', en: 'Cycle usage est. · estimate' },
  'quota.est.basisCached': { 'zh-CN': '沿用上周期校准参考，待本周期复核', 'zh-TW': '沿用上週期校準參考，待本週期覆核', en: 'Prior-cycle calibration ref · unverified' },
  'quota.est.basisStaleDivergence': { 'zh-CN': '历史校准不可靠 · 检测到未采集消耗', 'zh-TW': '歷史校準不可靠 · 偵測到未採集消耗', en: 'Stale calibration unreliable · external usage detected' },

  'accounts.filterLabel': { 'zh-CN': '账本范围:', 'zh-TW': '帳本範圍:', en: 'Account Scope:' },
  'accounts.filterAria': { 'zh-CN': '按账号筛选统计账本', 'zh-TW': '依帳號篩選統計帳本', en: 'Filter ledger by account' },
  'accounts.filterAll': { 'zh-CN': '全部已记用量含未归属', 'zh-TW': '全部已記用量含未歸屬', en: 'All Recorded incl. Unattributed' },
  'accounts.filterUnattributed': { 'zh-CN': '历史未归属 · 无可靠账号依据', 'zh-TW': '歷史未歸屬 · 無可靠帳號依據', en: 'Unattributed History · No Verified Account' },
  'accounts.panelTitle': { 'zh-CN': '多账号切换与阈值自动切号', 'zh-TW': '多帳號切換與閾值自動切號', en: 'Accounts & Threshold Auto-Switch' },
  'accounts.importCurrent': { 'zh-CN': '导入当前', 'zh-TW': '匯入目前帳號', en: 'Import Current' },
  'accounts.importTools': { 'zh-CN': '导入 Tools', 'zh-TW': '匯入 Tools', en: 'Import Tools' },
  'accounts.oauthAdd': { 'zh-CN': '+ 登录添加', 'zh-TW': '+ 登入新增', en: '+ Google Sign-In' },
  'accounts.switchBtn': { 'zh-CN': '切号', 'zh-TW': '切號', en: 'Switch' },
  'accounts.activeTag': { 'zh-CN': '当前', 'zh-TW': '目前', en: 'Active' },
  'accounts.pendingRestartTag': { 'zh-CN': '待重启生效', 'zh-TW': '待重啟生效', en: 'Restart required' },
  'accounts.manualRestartWatchHint': { 'zh-CN': '（改用 node cli.js watch --persistent 启动可支持自动重启）', 'zh-TW': '（改用 node cli.js watch --persistent 啟動可支援自動重啟）', en: ' (Launch with node cli.js watch --persistent to enable automatic restart)' },
  'accounts.empty': { 'zh-CN': '暂无已登记账号，可点击“导入当前”或“登录添加”.', 'zh-TW': '暫無已登記帳號，可點擊「匯入目前帳號」或「登入新增」.', en: 'No accounts saved yet. Click Import Current or Google Sign-In.' },
  'accounts.autoSwitchEnable': { 'zh-CN': '启用阈值自动切号，默认关闭', 'zh-TW': '啟用閾值自動切號，預設關閉', en: 'Enable threshold auto-switch, off by default' },
  'accounts.poolLabel': { 'zh-CN': '监控共享池', 'zh-TW': '監控共享池', en: 'Target Pool' },
  'accounts.quotaTargetLabel': { 'zh-CN': '监控额度', 'zh-TW': '監控額度', en: 'Monitored Quota' },
  'accounts.target.groupGemini': { 'zh-CN': 'Gemini 共享池', 'zh-TW': 'Gemini 共享池', en: 'Gemini Pool' },
  'accounts.target.group3p': { 'zh-CN': 'Claude / GPT 共享池', 'zh-TW': 'Claude / GPT 共享池', en: 'Claude / GPT Pool' },
  'accounts.target.gemini5h': { 'zh-CN': 'Gemini 5H 额度', 'zh-TW': 'Gemini 5H 額度', en: 'Gemini 5H Quota' },
  'accounts.target.gemini7d': { 'zh-CN': 'Gemini 7D 额度', 'zh-TW': 'Gemini 7D 額度', en: 'Gemini 7D Quota' },
  'accounts.target.claude5h': { 'zh-CN': 'Claude / GPT 5H 额度', 'zh-TW': 'Claude / GPT 5H 額度', en: 'Claude / GPT 5H Quota' },
  'accounts.target.claude7d': { 'zh-CN': 'Claude / GPT 7D 额度', 'zh-TW': 'Claude / GPT 7D 額度', en: 'Claude / GPT 7D Quota' },
  'accounts.target.legacyPlaceholder': { 'zh-CN': '旧规则待重选 · 请选择具体监控额度', 'zh-TW': '舊規則待重選 · 請選擇具體監控額度', en: 'Legacy rule · Select a specific quota target' },
  'accounts.metricLabel': { 'zh-CN': '判断口径', 'zh-TW': '判斷口徑', en: 'Trigger Metric' },
  'accounts.modeRemaining': { 'zh-CN': '剩余额度低于或等于', 'zh-TW': '剩餘額度低於或等於', en: 'Remaining at or below' },
  'accounts.modeUsed': { 'zh-CN': '已用额度达到或超过', 'zh-TW': '已用額度達到或超過', en: 'Used at or above' },
  'accounts.windowLabel': { 'zh-CN': '限额窗口', 'zh-TW': '限額視窗', en: 'Window' },
  'accounts.winPrimary': { 'zh-CN': '主窗口最紧缩', 'zh-TW': '主視窗最緊縮', en: 'Primary Tightest' },
  'accounts.thresholdLabel': { 'zh-CN': '阈值百分比', 'zh-TW': '閾值百分比', en: 'Threshold Pct' },
  'accounts.toggleNeedValidTarget': { 'zh-CN': '当前规则为旧版配置，请先从四项具体监控额度中选择一项并保存', 'zh-TW': '目前規則為舊版設定，請先從四項具體監控額度中選擇一項並儲存', en: 'Legacy rule detected. Pick one of the 4 specific quota targets and save first.' },
  'accounts.liveMetricSummary': { 'zh-CN': '{target} · {cond} · 当前已用 {used}% · 剩余 {rem}%', 'zh-TW': '{target} · {cond} · 目前已用 {used}% · 剩餘 {rem}%', en: '{target} · {cond} · Used {used}% · Remaining {rem}%' },
  'accounts.liveMetricUnavailable': { 'zh-CN': '{target} · {cond} · 当前窗口暂不可用，等待有效数据', 'zh-TW': '{target} · {cond} · 目前視窗暫不可用，等待有效資料', en: '{target} · {cond} · Window unavailable, awaiting valid data' },
  'accounts.liveMetricLegacy': { 'zh-CN': '旧规则未指定具体周期，已保留原有候选账号，请重选四项监控额度之一并保存', 'zh-TW': '舊規則未指定具體週期，已保留原有候選帳號，請重選四項監控額度之一並儲存', en: 'Legacy rule lacks a specific target. Candidates are kept; select one of the 4 targets and save.' },
  'accounts.candidatesLabel': { 'zh-CN': '允许切入的候选账号', 'zh-TW': '允許切入的候選帳號', en: 'Candidate accounts allowed' },
  'accounts.saveRule': { 'zh-CN': '保存切号规则', 'zh-TW': '儲存切號規則', en: 'Save Rule' },
  'accounts.manageBtn': { 'zh-CN': '管理账号', 'zh-TW': '管理帳號', en: 'Manage Accounts' },
  'accounts.editRulesBtn': { 'zh-CN': '编辑自动切号规则', 'zh-TW': '編輯自動切號規則', en: 'Edit Auto-Switch Rules' },
  'accounts.refreshEntry': { 'zh-CN': '刷新账号', 'zh-TW': '重新整理帳號', en: 'Refresh Accounts' },
  'accounts.entryActiveLabel': { 'zh-CN': '当前账号：{email} · 已登记 {count} 个', 'zh-TW': '目前帳號：{email} · 已登記 {count} 個', en: 'Active: {email} · {count} saved' },
  'accounts.entryNoActive': { 'zh-CN': '暂未识别活跃账号 · 已登记 {count} 个', 'zh-TW': '暫未識別目前帳號 · 已登記 {count} 個', en: 'No active account · {count} saved' },
  'accounts.entryRuleUnsaved': { 'zh-CN': '检测到未保存的自动切号草稿，前往设置页查看或保存', 'zh-TW': '偵測到未儲存的自動切號草稿，前往設定頁檢視或儲存', en: 'Unsaved auto-switch draft pending in Settings' },
  'accounts.entryRuleSummary': { 'zh-CN': '自动切号：{state} · 阈值 {threshold}%', 'zh-TW': '自動切號：{state} · 閾值 {threshold}%', en: 'Auto-switch: {state} · Threshold {threshold}%' },
  'quota.compareTitle': { 'zh-CN': '本机消耗与共享账号额度对照', 'zh-TW': '本機消耗與共享帳號額度對照', en: 'Local Usage vs. Shared Quota Deltas' },
  'quota.compareDisclaimer': { 'zh-CN': '按同一账号与共享池统计. 账面百分点下降受多设备使用、取整、重置与滚动恢复影响，不等同于本机单独消耗占比.', 'zh-TW': '依同一帳號與共享池統計. 帳面百分點下降受多裝置使用、取整、重置與滾動恢復影響，不等同於本機單獨消耗佔比.', en: 'Scoped per account & pool. Quota percentage-point changes reflect shared multi-device usage, rounding, resets, and rolling recovery — not solely local consumption.' },
  'quota.compareEmpty': { 'zh-CN': '暂未累积同一账号前后两次配额采样对照区间（刷新配额后自动对比）.', 'zh-TW': '暫未累積同一帳號前後兩次配額採樣對照區間（重新整理配額後自動對比）.', en: 'No completed quota comparison intervals yet. Refresh quota to capture baseline & delta.' },
  'keepalive.title': { 'zh-CN': '模型缓存保活状态与协议核查', 'zh-TW': '模型快取保活狀態與協定核查', en: 'Prompt Cache Keepalive & Protocol Check' },
  'keepalive.stopBtn': { 'zh-CN': '立即停止保活', 'zh-TW': '立即停止保活', en: 'Stop Keepalive Now' },
  'quota.est.mixedModels': { 'zh-CN': '同池混用模型', 'zh-TW': '同池混用模型', en: 'mixed pool models' },
  'quota.est.cycleUsed': { 'zh-CN': '本周期已记 {used}', 'zh-TW': '本週期已記 {used}', en: 'Cycle used {used}' },
  'quota.est.enterpriseShared': { 'zh-CN': '企业席位共享配额池', 'zh-TW': '企業席位共享配額池', en: 'Enterprise shared seat pool' },
  'quota.est.enterprisePayg': { 'zh-CN': '按 Token API 费率计费', 'zh-TW': '按 Token API 費率計算', en: 'Billed per token at API pricing' },
  'quota.state.available': { 'zh-CN': '正常可用', 'zh-TW': '正常可用', en: 'Available' },
  'quota.state.low': { 'zh-CN': '余量较低', 'zh-TW': '餘量較低', en: 'Low' },
  'quota.state.exhausted': { 'zh-CN': '额度耗尽', 'zh-TW': '額度耗盡', en: 'Exhausted' },
  'quota.state.no_permission': { 'zh-CN': '权限不足', 'zh-TW': '權限不足', en: 'No Access' },
  'quota.state.stale': { 'zh-CN': '数据过期', 'zh-TW': '資料過期', en: 'Stale' },
  'quota.state.error': { 'zh-CN': '刷新失败', 'zh-TW': '重新整理失敗', en: 'Failed' },
  'quota.state.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'quota.short.exhausted': { 'zh-CN': '耗尽', 'zh-TW': '耗盡', en: '0% Empty' },
  'quota.short.no_permission': { 'zh-CN': '无权限', 'zh-TW': '無權限', en: 'No Access' },
  'quota.short.error': { 'zh-CN': '失败', 'zh-TW': '失敗', en: 'Failed' },
  'quota.short.stale': { 'zh-CN': '过期', 'zh-TW': '過期', en: 'Stale' },
  'quota.short.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'quota.short.shared_pool': { 'zh-CN': '共享池', 'zh-TW': '共享池', en: 'Shared' },
  'quota.short.payg': { 'zh-CN': '按量', 'zh-TW': '按量', en: 'PAYG' },
  'quota.staleBanner': { 'zh-CN': '当前展示历史缓存数据 · {reason}，请手动刷新确认最新额度.', 'zh-TW': '目前顯示歷史快取資料 · {reason}，請手動重新整理確認最新額度.', en: 'Showing cached data · {reason}. Refresh to verify latest quota.' },
  'quota.errorBanner': { 'zh-CN': '获取模型额度失败：{reason} · 这不代表额度已耗尽', 'zh-TW': '取得模型額度失敗：{reason} · 這不代表額度已耗盡', en: 'Quota fetch failed: {reason} · does not mean quota exhausted' },
  'quota.bridgeMissing': { 'zh-CN': '额度接口桥接尚未加载，如刚完成安装或更新请重启 Antigravity.', 'zh-TW': '額度介面橋接尚未載入，如剛完成安裝或更新請重新啟動 Antigravity.', en: 'Quota bridge is not loaded yet; restart Antigravity after install or update.' },
  'quota.pendingRestartBanner': { 'zh-CN': '主进程更新尚未重启生效，当前额度或套餐解析可能来自旧版本进程，请重启客户端完成加载.', 'zh-TW': '主程序更新尚未重新啟動生效，目前額度或方案解析可能來自舊版程序，請重新啟動用戶端完成載入.', en: 'Update pending restart: quota/plan parsing may reflect the previous main-process version. Restart client to complete.' },
  'quota.backendMismatchBanner': { 'zh-CN': '界面已热加载为 v{uiVer}，但实际后台仍由旧版 ({backendVer} / {source}) 处理；如需完整新版主进程能力，请重启客户端.', 'zh-TW': '介面已熱載入為 v{uiVer}，但實際後台仍由舊版 ({backendVer} / {source}) 處理；如需完整新版主程序能力，請重新啟動用戶端.', en: 'UI hot-reloaded to v{uiVer}, but backend still runs v{backendVer} ({source}). Restart client to complete upgrade.' },
  'quota.restartBtn': { 'zh-CN': '重启客户端', 'zh-TW': '重新啟動用戶端', en: 'Restart Client' },
  'quota.resetPassReason': { 'zh-CN': '已到重置时间待确认', 'zh-TW': '已到重設時間待確認', en: 'Reset window reached, pending verify' },
  'quota.ageExpiredReason': { 'zh-CN': '距上次获取已超过刷新间隔', 'zh-TW': '距上次取得已超過重新整理間隔', en: 'Cached past refresh interval' },
  'quota.autoOffClickRefresh': { 'zh-CN': '自动查询已关闭，点击刷新', 'zh-TW': '自動查詢已關閉，點擊重新整理', en: 'Auto-query off, click to refresh' },
  'quota.time.autoOff': { 'zh-CN': '自动查询已关闭', 'zh-TW': '自動查詢已關閉', en: 'Auto-query off' },
  'quota.age.justNow': { 'zh-CN': '刚刚', 'zh-TW': '剛剛', en: 'Just now' },
  'quota.age.minAgo': { 'zh-CN': '{n} 分钟前', 'zh-TW': '{n} 分鐘前', en: '{n} min ago' },
  'quota.age.hourAgo': { 'zh-CN': '{n} 小时前', 'zh-TW': '{n} 小時前', en: '{n} hr ago' },
  'quota.age.dayAgo': { 'zh-CN': '{n} 天前', 'zh-TW': '{n} 天前', en: '{n} d ago' },
  'accounts.needAutoQuotaEnabled': { 'zh-CN': '需开启自动查询额度', 'zh-TW': '需開啟自動查詢額度', en: 'Requires auto-query quota enabled' },
  'quotaActivity.capacity': { 'zh-CN': '整周等效 Token（非官方估算）', 'zh-TW': '整週等效 Token（非官方估算）', en: 'Tokens per full weekly quota (unofficial estimate)' },
  'quotaActivity.prior': { 'zh-CN': '其中 {count} 段来自旧版任务历史中保留的额度读数。', 'zh-TW': '其中 {count} 個區間來自舊版任務歷史中保留的額度讀數。', en: 'Includes {count} intervals from quota readings saved in earlier task history.' },
  'quotaActivity.accrual': { 'zh-CN': '100% 代表一整周额度。跨重置的累计用量可超过 100%，无记录的日期不计入。', 'zh-TW': '100% 代表一整週額度。跨重設的累計用量可超過 100%，無紀錄的日期不計入。', en: '100% is one weekly allowance. Totals can exceed 100% across resets. Days without readings are excluded.' },
  'quotaActivity.sample': { 'zh-CN': '已匹配 {count} 段，累计扣减 {pp} 个百分点，本地记录 {tokens} Token', 'zh-TW': '已配對 {count} 個區間，累計扣減 {pp} 個百分點，本機記錄 {tokens} Token', en: '{count} matched intervals · {pp} percentage points used · {tokens} local tokens' },
  'quotaActivity.unmatched': { 'zh-CN': '另有 {pp} 个百分点的扣减未匹配到本地调用，已排除。', 'zh-TW': '另有 {pp} 個百分點的扣減無對應本機呼叫，已排除。', en: 'Excluded {pp} percentage points without matching local calls.' },
  'quotaActivity.insufficient': { 'zh-CN': '需匹配至少一半的已观测扣减，合计至少 1 个百分点。精度为整数时需至少两次扣减，合计 5 个百分点。', 'zh-TW': '需配對至少一半的已觀測扣減，合計至少 1 個百分點。整數精度時需至少兩次扣減，合計 5 個百分點。', en: 'Match at least half the observed drops and 1 percentage point in total. For whole percentages, match at least 2 drops totaling 5 points or more.' },
  'quotaActivity.perPoint': { 'zh-CN': '按当前用法，每消耗 1 个百分点约使用 {tokens} Token。', 'zh-TW': '依目前用法，每消耗 1 個百分點約使用 {tokens} Token。', en: 'At this mix, one percentage point uses about {tokens} tokens.' },
  'quotaActivity.equivalent': { 'zh-CN': '保持输入、缓存和输出占比不变，按 {date} 的公开 API 价格换算。计价样本覆盖 {pp}。', 'zh-TW': '維持輸入、快取和輸出比例，依 {date} 公開 API 價格換算。可計價樣本涵蓋 {pp}。', en: 'Same input, cache and output mix at public API prices on {date}. Priced samples cover {pp}.' },
  'quotaActivity.unpriced': { 'zh-CN': '有完整报价的样本不足，或覆盖不到全部已观测扣减的一半，暂不按模型换算。', 'zh-TW': '完整報價的樣本不足，或涵蓋不到全部已觀測扣減的一半，暫不依模型換算。', en: 'Too few fully priced samples or less than half of observed usage has prices. Model estimates are unavailable.' },
  'quotaActivity.capacityCaveat': { 'zh-CN': '这不是官方额度。订阅扣减可能不按 API 价格计算，快照取整、跨设备使用和样本偏少都会影响结果。', 'zh-TW': '這不是官方額度。訂閱扣減可能不按 API 價格計算，快照取整、跨裝置使用與樣本不足都會影響結果。', en: 'Unofficial estimate. Subscription usage may differ from API prices. Rounding, other devices and small samples can skew results.' },
  'quotaActivity.tokens': { 'zh-CN': 'Token 总量', 'zh-TW': 'Token 總量', en: 'Total tokens' },
  'quotaActivity.quota': { 'zh-CN': '周额度 %', 'zh-TW': '週額度 %', en: '7D quota %' },
  'quotaActivity.pool': { 'zh-CN': '额度池', 'zh-TW': '額度池', en: 'Quota pool' },
  'quotaActivity.main': { 'zh-CN': 'Gemini 主池', 'zh-TW': 'Gemini 主池', en: 'Gemini main pool' },
  'quotaActivity.third': { 'zh-CN': '3P 池', 'zh-TW': '3P 池', en: '3P pool' },
  'quotaActivity.night': { 'zh-CN': '凌晨', 'zh-TW': '凌晨', en: 'Night' },
  'quotaActivity.morning': { 'zh-CN': '早上', 'zh-TW': '早上', en: 'Morning' },
  'quotaActivity.afternoon': { 'zh-CN': '下午', 'zh-TW': '下午', en: 'Afternoon' },
  'quotaActivity.evening': { 'zh-CN': '晚上', 'zh-TW': '晚上', en: 'Evening' },
  'quotaActivity.total': { 'zh-CN': '合计', 'zh-TW': '合計', en: 'Total' },
  'quotaActivity.today': { 'zh-CN': '今日', 'zh-TW': '今日', en: 'Today' },
  'quotaActivity.yesterday': { 'zh-CN': '昨日', 'zh-TW': '昨日', en: 'Yesterday' },
  'quotaActivity.average': { 'zh-CN': '近 7 日均值', 'zh-TW': '近 7 日平均', en: '7-day average' },
  'quotaActivity.compare': { 'zh-CN': '同日对比', 'zh-TW': '同日比較', en: 'Compare days' },
  'quotaActivity.trend': { 'zh-CN': '跨日趋势', 'zh-TW': '跨日趨勢', en: 'Slot trends' },
  'quotaActivity.addDate': { 'zh-CN': '添加日期', 'zh-TW': '新增日期', en: 'Add date' },
  'quotaActivity.remove': { 'zh-CN': '移除', 'zh-TW': '移除', en: 'Remove' },
  'quotaActivity.limit': { 'zh-CN': '最多可同时显示 4 条线', 'zh-TW': '最多可同時顯示 4 條線', en: 'Show up to four lines' },
  'quotaActivity.select': { 'zh-CN': '请选择要显示的曲线', 'zh-TW': '請選擇要顯示的曲線', en: 'Select a series to display' },
  'quotaActivity.absolute': { 'zh-CN': '固定分档', 'zh-TW': '固定級距', en: 'Fixed' },
  'quotaActivity.quantile': { 'zh-CN': '相对分位', 'zh-TW': '相對分位', en: 'Quantiles' },
  'quotaActivity.custom': { 'zh-CN': '自定义', 'zh-TW': '自訂', en: 'Custom' },
  'quotaActivity.apply': { 'zh-CN': '应用', 'zh-TW': '套用', en: 'Apply' },
  'quotaActivity.invalid': { 'zh-CN': '请输入三个递增的百分比，均须大于 0 且不超过 100%。', 'zh-TW': '請輸入三個遞增的百分比，皆須大於 0 且不超過 100%。', en: 'Enter three increasing values above 0 and up to 100%.' },
  'quotaActivity.empty': { 'zh-CN': '此期间暂无快照。可在账号与额度设置中开启定时记账。', 'zh-TW': '此期間尚無快照。可在帳號與額度設定中開啟定時記帳。', en: 'No snapshots for this period. Enable scheduled snapshots in account settings to start recording.' },
  'quotaActivity.missing': { 'zh-CN': '无观测数据', 'zh-TW': '無觀測資料', en: 'No observations' },
  'quotaActivity.estimated': { 'zh-CN': '估算', 'zh-TW': '估算', en: 'Estimated' },
  'quotaActivity.reset': { 'zh-CN': '跨重置', 'zh-TW': '跨重設', en: 'Reset' },
  'quotaActivity.split': { 'zh-CN': '本地 Token 占比估算，仅供参考', 'zh-TW': '本機 Token 占比估算，僅供參考', en: 'Estimated local token share' },
  'quotaActivity.primary': { 'zh-CN': '主代理', 'zh-TW': '主代理', en: 'Main agent' },
  'quotaActivity.child': { 'zh-CN': '子代理', 'zh-TW': '子代理', en: 'Subagents' },
  'quotaActivity.activeOnly': { 'zh-CN': '此处仅显示当前账号。', 'zh-TW': '此處僅顯示目前帳號。', en: 'Only the active account is shown here.' },
  'quotaActivity.allSources': { 'zh-CN': '额度包含该账号的全部来源。', 'zh-TW': '額度包含這個帳號的所有來源。', en: 'Quota covers all sources for this account.' },
  'quotaActivity.bySlot': { 'zh-CN': '按 6h 时段', 'zh-TW': '按 6h 時段', en: 'By 6h slot' },
  'quotaActivity.byPool': { 'zh-CN': '按额度池', 'zh-TW': '按額度池', en: 'By pool' },
  'quotaActivity.unobserved': { 'zh-CN': '未观测', 'zh-TW': '未觀測', en: 'Unobserved' },
  'quotaActivity.observedDays': { 'zh-CN': '已观测 {observed} 天', 'zh-TW': '已觀測 {observed} 天', en: '{observed} observed d' },
  'quotaActivity.openSettings': { 'zh-CN': '前往账号与额度设置', 'zh-TW': '前往帳號與額度設定', en: 'Open quota settings' },
  'quotaActivity.samplingOff': { 'zh-CN': '定时周额度快照记账未开启。', 'zh-TW': '定時週額度快照記帳未開啟。', en: 'Scheduled 7D quota snapshots are off.' },
  'quotaActivity.weekEquiv': { 'zh-CN': '{n}× 周额度', 'zh-TW': '{n}× 週額度', en: '{n}× weekly' },
  'ns.quotaSnapshot.title': { 'zh-CN': '定时周额度快照记账', 'zh-TW': '定時週額度快照記帳', en: 'Scheduled 7D quota snapshots' },
  'ns.quotaSnapshot.desc': { 'zh-CN': '在本机长期保存 7D 额度记录。即使自动查询已关闭，开启此项也会单独允许每天最多 4 次宿主额度查询。', 'zh-TW': '在本機長期儲存 7D 額度紀錄。即使自動查詢已關閉，開啟此項也會單獨允許每天最多 4 次主程式額度查詢。', en: 'Save quota history locally. This separately allows up to four host quota checks a day, even when auto-query is off.' },
  'ns.quotaGranularity.title': { 'zh-CN': '快照频率', 'zh-TW': '快照頻率', en: 'Snapshot schedule' },
  'ns.quotaGranularity.desc': { 'zh-CN': '按本地时间，仅在零点，或在 0、6、12、18 点各记录一次。', 'zh-TW': '依本地時間，僅在午夜，或在 0、6、12、18 點各記錄一次。', en: 'Use local time at midnight only or at 00, 06, 12 and 18.' },
  'ns.quotaGranularity.six': { 'zh-CN': '每 6 小时', 'zh-TW': '每 6 小時', en: 'Every 6 hours' },
  'ns.quotaGranularity.daily': { 'zh-CN': '每日零点', 'zh-TW': '每日午夜', en: 'Midnight' },
  'ns.autoQuota.title': { 'zh-CN': '自动查询额度', 'zh-TW': '自動查詢額度', en: 'Auto-query quota' },
  'ns.autoQuota.desc': { 'zh-CN': '关闭后，常规自动查询只读缓存。手动刷新和另行开启的额度功能仍可发起查询。', 'zh-TW': '關閉後，一般自動查詢只讀取快取。手動重新整理和另行開啟的額度功能仍可查詢。', en: 'When off, routine automatic checks use the cache. Manual refresh and separately enabled quota features can still query the host.' },
  'ns.autoQuotaInterval.title': { 'zh-CN': '自动查询间隔', 'zh-TW': '自動查詢間隔', en: 'Auto-query interval' },
  'ns.autoQuotaInterval.desc': {
    'zh-CN': '全局限速最短间隔，窗口在后台时至少 30 分钟，不提供低于 15 分钟选项',
    'zh-TW': '全域限速最短間隔，視窗在背景時至少 30 分鐘，不提供低於 15 分鐘選項',
    en: 'Global rate limit minimum interval; at least 30 min in background, minimum 15 min'
  },
  'ns.autoQuotaInterval.15m': { 'zh-CN': '15 分钟', 'zh-TW': '15 分鐘', en: '15 min' },
  'ns.autoQuotaInterval.30m': { 'zh-CN': '30 分钟', 'zh-TW': '30 分鐘', en: '30 min' },
  'ns.autoQuotaInterval.60m': { 'zh-CN': '60 分钟', 'zh-TW': '60 分鐘', en: '60 min' },
  'ns.qStart.title': { 'zh-CN': '自动启动 7D 计时（实验）', 'zh-TW': '自動啟動 7D 計時（實驗）', en: 'Auto-start the 7D timer (experimental)' },
  'ns.qStart.desc': { 'zh-CN': '默认关闭。客户端运行时，选中池的周额度满额且未计时，插件将调用模型发送「?」。会消耗额度，可能产生费用或触发 Google 风控、限流或账号验证。', 'zh-TW': '預設關閉。用戶端執行時，選取池的週額度已滿且尚未計時，擴充功能會呼叫模型傳送「?」。會消耗額度，可能產生費用或觸發 Google 風控、限流或帳號驗證。', en: 'Off by default. While the client runs, the extension sends “?” to a model in each selected full weekly pool with no timer. This uses quota, may incur charges and may trigger Google abuse checks, rate limits or account verification.' },
  'ns.qFive.title': { 'zh-CN': '同时监听 5H 刷新', 'zh-TW': '同時監聽 5H 重新整理', en: 'Watch 5H resets too' },
  'ns.qFive.desc': { 'zh-CN': '7D 已计时时，若 5H 刷新后满额且未计时，再发送一次「?」。', 'zh-TW': '7D 已計時時，若 5H 重設後已滿且未計時，再傳送一次「?」。', en: 'If 7D is running and 5H resets to full without a timer, send another “?”.' },
  'ns.qProbe.need': { 'zh-CN': '请先开启 7D 监听', 'zh-TW': '請先開啟 7D 監聽', en: 'Enable 7D first' },
  'ns.qProbe.pools': { 'zh-CN': '要监听的额度池', 'zh-TW': '要監聽的額度池', en: 'Pools to watch' },
  'ns.qProbe.main': { 'zh-CN': 'Gemini 主池', 'zh-TW': 'Gemini 主池', en: 'Gemini main' },
  'ns.qProbe.third': { 'zh-CN': 'Claude / GPT 第三方池', 'zh-TW': 'Claude / GPT 第三方池', en: 'Claude / GPT third party' },
  'ns.qProbe.carbon': { 'zh-CN': 'Gemini Carbon 池', 'zh-TW': 'Gemini Carbon 池', en: 'Gemini Carbon' },
  'ns.qProbe.preview': { 'zh-CN': '预检一次（不发送）', 'zh-TW': '預先檢查（不傳送）', en: 'Preview without sending' },
  'ns.qProbe.clear': { 'zh-CN': '清除当前账号冷却', 'zh-TW': '清除目前帳號的冷卻', en: 'Clear this account’s cooldowns' },
  'ns.qProbe.audit': { 'zh-CN': '最近 30 条记录与冷却', 'zh-TW': '最近 30 筆記錄與冷卻', en: 'Last 30 attempts and cooldowns' },
  'ns.qProbe.none': { 'zh-CN': '暂无记录', 'zh-TW': '尚無記錄', en: 'No attempts yet' },
  'ns.qProbe.select': { 'zh-CN': '请至少选择一个池，未选择时不会发送。', 'zh-TW': '請至少選取一個池，未選取時不會傳送。', en: 'Select a pool. Nothing is sent until you do.' },
  'ns.qProbe.ready': { 'zh-CN': '已开启。发送后等待 15 秒核验重置时间。', 'zh-TW': '已開啟。傳送後等待 15 秒驗證重設時間。', en: 'Enabled. The reset time is checked 15 seconds after sending.' },
  'ns.qProbe.noTargets': { 'zh-CN': '当前没有符合条件的池。', 'zh-TW': '目前沒有符合條件的池。', en: 'No eligible pools right now.' },
  'ns.qProbe.error': { 'zh-CN': '操作未完成，请检查当前账号和宿主连接。', 'zh-TW': '操作未完成，請檢查目前帳號與主程式連線。', en: 'Could not complete the action. Check the current account and host connection.' },
  'ns.qProbe.busy': { 'zh-CN': '正在检查或保存…', 'zh-TW': '正在檢查或儲存…', en: 'Checking or saving…' },
  'ns.qProbe.noModel': { 'zh-CN': '没有可用模型', 'zh-TW': '沒有可用模型', en: 'No eligible model' },
  'ns.qProbe.cooldown': { 'zh-CN': '冷却至', 'zh-TW': '冷卻至', en: 'Cooldown until' },
  'ns.qProbe.blocked': { 'zh-CN': '已暂停', 'zh-TW': '已暫停', en: 'Paused' },
  'ns.qProbe.verified': { 'zh-CN': '计时已启动', 'zh-TW': '計時已啟動', en: 'Timer started' },
  'ns.qProbe.failed': { 'zh-CN': '未确认启动', 'zh-TW': '未確認啟動', en: 'Start unconfirmed' },
  'ns.qProbe.cleared': { 'zh-CN': '已清除可重置的冷却，安全限制仍然生效。', 'zh-TW': '已清除可重設的冷卻，安全限制仍然生效。', en: 'Eligible cooldowns cleared. Safety limits still apply.' },
  'ns.qProbe.disabled': { 'zh-CN': '已关闭，不会自动发送消息。', 'zh-TW': '已關閉，不會自動傳送訊息。', en: 'Off. No messages will be sent automatically.' },
  'ns.qProbe.activeSession': { 'zh-CN': '已有任务运行，本次跳过', 'zh-TW': '已有工作執行中，本次略過', en: 'Skipped while another task is active' },
  'ns.qProbe.inCooldown': { 'zh-CN': '冷却中', 'zh-TW': '冷卻中', en: 'Cooling down' },
  'ns.qProbe.skipped': { 'zh-CN': '未满足条件，本次跳过', 'zh-TW': '未符合條件，本次略過', en: 'Skipped because conditions were not met' },
  'ns.qProbe.pending': { 'zh-CN': '待清理的临时会话', 'zh-TW': '待清理的暫存對話', en: 'Temporary conversations pending cleanup' },
  'ns.perTurnQuota.title': { 'zh-CN': '每轮额度统计', 'zh-TW': '每輪額度統計', en: 'Per-turn quota stats' },
  'ns.perTurnQuota.desc': {
    'zh-CN': '每轮对话前后刷新一次当前账号的额度，用来统计每轮和每天的用量. 请求由 Antigravity 客户端自己发出，和你手动打开额度面板时一样.',
    'zh-TW': '每輪對話前後重新整理一次目前帳號的額度，用來統計每輪和每天的用量. 請求由 Antigravity 用戶端自行發出，與手動開啟額度面板時相同.',
    en: 'Refreshes the current account quota before and after each turn to track per-turn and daily usage. Requests are sent by the Antigravity client itself, just like opening the quota panel manually.'
  },
  'ns.directBackupQuota.title': {
    'zh-CN': '允许插件直接请求 Google 接口（有封号风险）',
    'zh-TW': '允許外掛直接請求 Google 介面（有封號風險）',
    en: 'Allow plugin to call Google APIs directly (ban risk)'
  },
  'ns.directBackupQuota.desc': {
    'zh-CN': '开启后，插件会自己请求 Google 的接口，用于：查询备用账号额度、用 Google 登录添加账号、下一句预测. Google 曾告知其他第三方工具，这类请求可能导致账号被标记. 默认关闭，请自行判断是否开启.',
    'zh-TW': '開啟後，外掛會自行請求 Google 的介面，用於：查詢備用帳號額度、使用 Google 登入新增帳號、下一句預測. Google 曾告知其他第三方工具，此類請求可能導致帳號被標記. 預設關閉，請自行判斷是否開啟.',
    en: 'When enabled, the plugin calls Google APIs directly for: checking backup account quotas, adding accounts via Google Sign-In, and next-prompt prediction. Google has warned other third-party tools that such requests may flag accounts. Off by default; enable at your own discretion.'
  },
  'ns.directBackupQuota.riskBadge': {
    'zh-CN': '风险确认',
    'zh-TW': '風險確認',
    en: 'Risk Confirmation'
  },
  'ns.directBackupQuota.confirmTitle': {
    'zh-CN': '确认开启「允许插件直接请求 Google 接口（有封号风险）」？',
    'zh-TW': '確認開啟「允許外掛直接請求 Google 介面（有封號風險）」？',
    en: 'Enable "Allow plugin to call Google APIs directly (ban risk)"?'
  },
  'ns.directBackupQuota.confirmBody': {
    'zh-CN': '开启后，插件会自己请求 Google 的接口（cloudcode-pa.googleapis.com / oauth2.googleapis.com），用于：查询备用账号额度、用 Google 登录添加账号、下一句预测. Google 曾告知其他第三方工具，这类请求可能导致账号被标记或受限. 开启后仍受全局频率限制约束，是否确认承担风险并开启？',
    'zh-TW': '開啟後，外掛會自行請求 Google 的介面（cloudcode-pa.googleapis.com / oauth2.googleapis.com），用於：查詢備用帳號額度、使用 Google 登入新增帳號、下一句預測. Google 曾告知其他第三方工具，這類請求可能導致帳號被標記或受限. 開啟後仍受全域頻率限制約束，是否確認承擔風險並開啟？',
    en: 'When enabled, the plugin will call Google APIs directly (cloudcode-pa.googleapis.com / oauth2.googleapis.com) for checking backup account quotas, adding accounts via Google Sign-In, and next-prompt prediction. Google has warned other third-party tools that such requests may flag or restrict accounts. Global rate limits still apply. Enable anyway?'
  },
  'ns.directBackupQuota.confirmNextPromptBody': {
    'zh-CN': '下一句预测会使用当前账号的额度直接请求 Google 模型接口，需要先开启「允许插件直接请求 Google 接口（有封号风险）」. Google 曾告知其他第三方工具，这类请求可能导致账号被标记或受限. 确认后将同时开启这两个开关；取消则两个都保持关闭.',
    'zh-TW': '下一句預測會使用目前帳號的額度直接請求 Google 模型介面，需要先開啟「允許外掛直接請求 Google 介面（有封號風險）」. Google 曾告知其他第三方工具，這類請求可能導致帳號被標記或受限. 確認後將同時開啟這兩個開關；取消則兩個都保持關閉.',
    en: 'Next-prompt prediction uses your current account quota to call Google model APIs directly, which requires enabling "Allow plugin to call Google APIs directly (ban risk)". Google has warned other third-party tools that direct calls may flag or restrict accounts. Confirming enables both switches; cancelling keeps both off.'
  },
  'ns.directBackupQuota.confirmOk': { 'zh-CN': '我已知晓风险，确认开启', 'zh-TW': '我已知悉風險，確認開啟', en: 'I understand the risk, enable' },
  'ns.directBackupQuota.confirmCancel': { 'zh-CN': '保持关闭', 'zh-TW': '保持關閉', en: 'Keep off' },
  'ns.directBackupQuota.disabledNextPromptNotice': {
    'zh-CN': '已关闭直接请求 Google 接口，并同步关闭下一句预测',
    'zh-TW': '已關閉直接請求 Google 介面，並同步關閉下一句預測',
    en: 'Direct Google API access disabled; next-prompt prediction also turned off'
  },
  'ns.geminiReset.title': {
    'zh-CN': '显示 Gemini 全员额度重置公告',
    'zh-TW': '顯示 Gemini 全員額度重設公告',
    en: 'Show Gemini global quota reset announcement'
  },
  'ns.geminiReset.desc': {
    'zh-CN': '开启后在账号与额度页展示 Google 最近一次不定期全员重置额度的公告时间、适用范围与原帖链接（数据来自 Gemini Resets，默认关闭）',
    'zh-TW': '開啟後在帳號與額度頁顯示 Google 最近一次不定期全員重設額度的公告時間、適用範圍與原貼文連結（資料來自 Gemini Resets，預設關閉）',
    en: 'When enabled, shows the timestamp, scope, and original post link for Google\'s latest ad-hoc global quota reset on the Accounts & Quota page (data from Gemini Resets, off by default)'
  },
  'ns.geminiReset.cardTitle': {
    'zh-CN': '最近一次全员额度重置',
    'zh-TW': '最近一次全員額度重設',
    en: 'Latest global quota reset'
  },
  'ns.geminiReset.scopeAll': {
    'zh-CN': '全员',
    'zh-TW': '全員',
    en: 'All users'
  },
  'ns.geminiReset.daysAgo': {
    'zh-CN': '{days} 天前',
    'zh-TW': '{days} 天前',
    en: '{days} days ago'
  },
  'ns.geminiReset.today': {
    'zh-CN': '今天',
    'zh-TW': '今天',
    en: 'Today'
  },
  'ns.geminiReset.loading': {
    'zh-CN': '正在获取最新重置公告...',
    'zh-TW': '正在取得最新重設公告...',
    en: 'Loading latest reset announcement...'
  },
  'ns.geminiReset.empty': {
    'zh-CN': '暂无全员额度重置记录',
    'zh-TW': '暫無全員額度重設記錄',
    en: 'No global quota reset record yet'
  },
  'ns.geminiReset.error': {
    'zh-CN': '暂时无法获取公告，请稍后重试',
    'zh-TW': '暫時無法取得公告，請稍後重試',
    en: 'Unable to load announcement right now. Please try again later.'
  },
  'ns.geminiReset.viewPost': {
    'zh-CN': '查看原帖',
    'zh-TW': '查看原貼文',
    en: 'View post'
  },
  'ns.geminiReset.refresh': {
    'zh-CN': '刷新',
    'zh-TW': '重新整理',
    en: 'Refresh'
  },
  'ns.geminiReset.sourcePrefix': {
    'zh-CN': '数据来源',
    'zh-TW': '資料來源',
    en: 'Source'
  },
  'accounts.backupLastRecordTag': { 'zh-CN': '{age} · 切换到该账号后更新', 'zh-TW': '{age} · 切換至該帳號後更新', en: '{age} · Updates when switched' },
  'accounts.backupAssumedReset': { 'zh-CN': '≈ 已重置', 'zh-TW': '≈ 已重設', en: '≈ Reset' },
  'accounts.backupRefreshNeedDirect': {
    'zh-CN': '需要开启「允许插件直接请求 Google 接口（有封号风险）」，或者切换到该账号',
    'zh-TW': '需要開啟「允許外掛直接請求 Google 介面（有封號風險）」，或切換至該帳號',
    en: 'Enable "Allow plugin to call Google APIs directly (ban risk)" or switch to this account'
  },
  'accounts.addBlockedBadge': {
    'zh-CN': '直连风控提示',
    'zh-TW': '直連風控提示',
    en: 'Direct API Risk Notice'
  },
  'accounts.addBlockedTitle': {
    'zh-CN': '需要开启直接请求，或改用导入当前账号',
    'zh-TW': '需要開啟直接請求，或改用匯入目前帳號',
    en: 'Enable direct Google API access or import current account'
  },
  'accounts.addBlockedBody': {
    'zh-CN': '用 Google 登录添加账号需要开启「允许插件直接请求 Google 接口（有封号风险）」. 也可以先在 Antigravity 里登录这个账号，再点「导入当前账号」，不需要开启.',
    'zh-TW': '使用 Google 登入新增帳號需要開啟「允許外掛直接請求 Google 介面（有封號風險）」. 也可以先在 Antigravity 中登入這個帳號，再點「匯入目前帳號」，不需要開啟.',
    en: 'Adding an account via Google Sign-In requires enabling "Allow plugin to call Google APIs directly (ban risk)". You can also sign in inside Antigravity first and click "Import Current Account" without enabling it.'
  },
  'accounts.addBlockedImportBtn': {
    'zh-CN': '导入当前账号',
    'zh-TW': '匯入目前帳號',
    en: 'Import Current Account'
  },
  'accounts.addBlockedEnableBtn': {
    'zh-CN': '开启直接请求并登录',
    'zh-TW': '開啟直接請求並登入',
    en: 'Enable Direct API & Sign In'
  },
  'accounts.addBlockedCancelBtn': {
    'zh-CN': '取消',
    'zh-TW': '取消',
    en: 'Cancel'
  },
  'accounts.autoSwitchBackupNote': {
    'zh-CN': '备用账号的额度是上次使用时的记录，可能不准.',
    'zh-TW': '備用帳號的額度是上次使用時的記錄，可能不準.',
    en: 'Backup account quotas are from their last active session and may be outdated.'
  },
  'turnFooter.fetchRealQuota': { 'zh-CN': '获取真实数据', 'zh-TW': '取得真實資料', en: 'Fetch real data' },
  'turnFooter.fetchingRealQuota': { 'zh-CN': '获取中…', 'zh-TW': '取得中…', en: 'Fetching…' },
  'turnFooter.fetchRealQuotaDone': { 'zh-CN': '已获取真实额度并重算', 'zh-TW': '已取得真實額度並重算', en: 'Real quota fetched and recalculated' },
  'turnFooter.fetchRealQuotaFail': { 'zh-CN': '获取真实额度失败：{reason}', 'zh-TW': '取得真實額度失敗：{reason}', en: 'Failed to fetch real quota: {reason}' },
  'ns.autoSwitchMaster.title': { 'zh-CN': '启用阈值自动切号', 'zh-TW': '啟用閾值自動切號', en: 'Enable auto-switch by quota threshold' },
  'ns.autoSwitchMaster.desc': { 'zh-CN': '开启后按下方监控额度与阈值条件自动评估并切号', 'zh-TW': '開啟後按下方監控額度與閾值條件自動評估並切號', en: 'Automatically evaluate and switch accounts when quota crosses the threshold below' },
  'quota.modelChip.tooltip': { 'zh-CN': '{model} · 池: {pool} · {status} ({value})', 'zh-TW': '{model} · 池: {pool} · {status} ({value})', en: '{model} · Pool: {pool} · {status} ({value})' },
  'quota.modelChip.unpooled': { 'zh-CN': '未归属当前账号额度池', 'zh-TW': '未歸屬目前帳號額度池', en: 'Not in active quota pools' },
  'quota.modelChip.resetPart': { 'zh-CN': '重置: {reset}', 'zh-TW': '重設: {reset}', en: 'Reset: {reset}' },
  'quota.modelChip.historyHint': { 'zh-CN': '仅历史记录 / 本地配置', 'zh-TW': '僅歷史記錄 / 本機設定', en: 'History / local preference only' },
  'accounts.poolNoAccess': { 'zh-CN': '无模型权限', 'zh-TW': '無模型權限', en: 'No model access' },
  'accounts.poolUnknown': { 'zh-CN': '权限/额度未知', 'zh-TW': '權限/額度未知', en: 'Quota unknown' },
  'accounts.poolPending': { 'zh-CN': '额度暂不可用', 'zh-TW': '額度暫不可用', en: 'Quota unavailable' },
  'accounts.retryQuota': { 'zh-CN': '刷新/重试额度', 'zh-TW': '重試額度', en: 'Retry quota' },
  'accounts.reauthRequired': { 'zh-CN': '需要重新登录', 'zh-TW': '需要重新登入', en: 'Re-login required' },
  'accounts.reauthOAuthBtn': { 'zh-CN': '立即重新授权', 'zh-TW': '立即重新授權', en: 'Re-authorize with Google' },
  'accounts.switchReauthGuide': {
    'zh-CN': '{account} 登录授权已失效或凭据不匹配，请点击「立即重新授权」打开 Google 登录，或先核实该 Google 账号状态.',
    'zh-TW': '{account} 登入授權已失效或憑證不符，請點選「立即重新授權」開啟 Google 登入，或先確認該 Google 帳號狀態.',
    en: 'Sign-in for {account} expired or no longer matches this client. Click "Re-authorize with Google" to sign in again, or check the Google account status first.'
  },
  'accounts.switchReauthMissing': {
    'zh-CN': '{account} 尚未保存可切换凭据，请点击「立即重新授权」登录 Google，或先在客户端退出并重新登录后点「导入当前账号」.',
    'zh-TW': '{account} 尚未儲存可切換憑證，請點選「立即重新授權」登入 Google，或先在用戶端登出並重新登入後點「匯入目前帳號」.',
    en: 'No saved refresh credential for {account}. Click "Re-authorize with Google" to sign in, or sign in via Antigravity and click "Import Current".'
  },
  'accounts.missingCredential': { 'zh-CN': '未保存登录凭据（请先登录添加或导入当前）', 'zh-TW': '未儲存登入憑證（請先登入新增或匯入目前帳號）', en: 'No saved credential (Sign in or Import Current first)' },
  'accounts.switchDisabledNoCred': { 'zh-CN': '该账号未保存登录凭据，请先点击“+ 登录添加”或登录后“导入当前”', 'zh-TW': '該帳號未儲存登入憑證，請先點擊「+ 登入新增」或登入後「匯入目前帳號」', en: 'No saved login credential for this account. Use "+ Google Sign-In" or "Import Current" first.' },
  'accounts.loginMode.oauth': { 'zh-CN': 'OAuth 授权', 'zh-TW': 'OAuth 授權', en: 'OAuth Token' },
  'accounts.loginMode.imported': { 'zh-CN': '已导入凭据', 'zh-TW': '已匯入憑證', en: 'Imported Token' },
  'accounts.loginMode.hostDetected': { 'zh-CN': '宿主探测 · 无凭据', 'zh-TW': '宿主偵測 · 無憑證', en: 'Host Detected · No Token' },
  'accounts.loginMode.oauthTip': {
    'zh-CN': '已通过 Google OAuth 保存刷新凭据，支持独立刷新额度与一键切号',
    'zh-TW': '已透過 Google OAuth 儲存重新整理憑證，支援獨立重新整理額度與一鍵切號',
    en: 'OAuth refresh token saved via Google Sign-In; supports quota refresh and one-click switching.'
  },
  'accounts.loginMode.importedTip': {
    'zh-CN': '已从本机客户端导入刷新凭据，支持独立刷新额度与一键切号',
    'zh-TW': '已從本機用戶端匯入重新整理憑證，支援獨立重新整理額度與一鍵切號',
    en: 'Refresh token imported from local client; supports quota refresh and one-click switching.'
  },
  'accounts.loginMode.hostDetectedTip': {
    'zh-CN': '仅从运行中的宿主探测到邮箱，未保存 OAuth 刷新凭据；授权或导入凭据后才可一键切号',
    'zh-TW': '僅從執行中的宿主偵測到信箱，未儲存 OAuth 重新整理憑證；授權或匯入憑證後才可一鍵切號',
    en: 'Email auto-detected from running host without a saved OAuth refresh token. Sign in or import token to enable switching.'
  },
  'accounts.switchNeedAuthBtn': { 'zh-CN': '去登录授权', 'zh-TW': '去登入授權', en: 'Sign in to switch' },
  'accounts.importActiveTokenBtn': { 'zh-CN': '导入凭据', 'zh-TW': '匯入憑證', en: 'Import Token' },
  'accounts.importCurrentTip': {
    'zh-CN': '从本机当前已登录的 Antigravity 导入刷新凭据，保存后可随时切回此账号',
    'zh-TW': '從本機目前登入的 Antigravity 匯入重新整理憑證，儲存後可隨時切回此帳號',
    en: 'Import refresh token from the currently signed-in Antigravity host so you can switch back later.'
  },
  'accounts.oauthAddTip': {
    'zh-CN': '通过浏览器 Google OAuth 登录并保存刷新凭据，支持一键切号与独立刷新额度',
    'zh-TW': '透過瀏覽器 Google OAuth 登入並儲存重新整理憑證，支援一鍵切號與獨立重新整理額度',
    en: 'Sign in with Google OAuth in your browser to save a refresh token for one-click switching.'
  },
  'accounts.removeBtn': { 'zh-CN': '移除账号', 'zh-TW': '移除帳號', en: 'Remove' },
  'accounts.removeModal.title': { 'zh-CN': '移除账号', 'zh-TW': '移除帳號', en: 'Remove account' },
  'accounts.removeModal.body': {
    'zh-CN': '确定移除 {email} 吗？这会移除插件保存的登录凭据和自动切号候选，本机历史用量与原有账号归属会保留.',
    'zh-TW': '確定移除 {email} 嗎？這會移除外掛儲存的登入憑證與自動切號候選，本機歷史用量與原有帳號歸屬會保留.',
    en: 'Remove {email}? Stored plugin credentials and auto-switch candidacy will be removed. Local usage history and existing attribution are preserved.'
  },
  'accounts.removeModal.bodyActive': {
    'zh-CN': '确定移除当前活跃账号 {email} 吗？这会移除插件保存的登录凭据和自动切号候选，本机历史用量与原有账号归属会保留，不会自动切换其他账号.',
    'zh-TW': '確定移除目前使用中的帳號 {email} 嗎？這會移除外掛儲存的登入憑證與自動切號候選，本機歷史用量與原有帳號歸屬會保留，不會自動切換其他帳號.',
    en: 'Remove currently active account {email}? Stored plugin credentials and auto-switch candidacy will be removed. Local usage history and existing attribution are preserved without switching accounts.'
  },
  'accounts.removeModal.cancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
  'accounts.removeModal.confirm': { 'zh-CN': '确认移除', 'zh-TW': '確認移除', en: 'Confirm Remove' },
  'accounts.removeModal.removing': { 'zh-CN': '移除中…', 'zh-TW': '移除中…', en: 'Removing…' },
  'accounts.removeModal.failed': { 'zh-CN': '移除失败：{detail}', 'zh-TW': '移除失敗：{detail}', en: 'Remove failed: {detail}' },
  'accounts.removeSuccess': { 'zh-CN': '已移除 {email}，历史用量及归属已保留.', 'zh-TW': '已移除 {email}，歷史用量與歸屬已保留.', en: 'Removed {email}; historical usage and attribution preserved.' },
  'accounts.quotaStageErr': { 'zh-CN': '本次刷新失败 · 上次快照已保留：{detail}', 'zh-TW': '本次重新整理失敗 · 上次快照已保留：{detail}', en: 'Quota fetch failed, previous snapshot kept: {detail}' },
  'accounts.lastSnapshotTime': { 'zh-CN': '上次快照 {time}', 'zh-TW': '上次快照 {time}', en: 'Last snapshot {time}' },
  'accounts.status.disabled': { 'zh-CN': '已关闭', 'zh-TW': '已關閉', en: 'Off' },
  'accounts.status.unsaved': { 'zh-CN': '待保存', 'zh-TW': '待儲存', en: 'Unsaved' },
  'accounts.status.saving': { 'zh-CN': '正在保存', 'zh-TW': '正在儲存', en: 'Saving' },
  'accounts.status.save_failed': { 'zh-CN': '保存失败', 'zh-TW': '儲存失敗', en: 'Save Failed' },
  'accounts.status.watching': { 'zh-CN': '已开启 · 监控中', 'zh-TW': '已開啟 · 監控中', en: 'Enabled · Watching' },
  'accounts.status.pending_debounce': { 'zh-CN': '已开启 · 防抖确认中', 'zh-TW': '已開啟 · 防抖確認中', en: 'Enabled · Debouncing' },
  'accounts.status.waiting_idle': { 'zh-CN': '已开启 · 等待当前生成完成', 'zh-TW': '已開啟 · 等待目前生成完成', en: 'Enabled · Waiting idle' },
  'accounts.status.cooldown': { 'zh-CN': '已开启 · 冷却保护中', 'zh-TW': '已開啟 · 冷卻保護中', en: 'Enabled · Cooldown' },
  'accounts.status.switching': { 'zh-CN': '已开启 · 切号中', 'zh-TW': '已開啟 · 切號中', en: 'Enabled · Switching' },
  'accounts.status.restarting': { 'zh-CN': '已开启 · 重启生效中', 'zh-TW': '已開啟 · 重啟生效中', en: 'Enabled · Restarting' },
  'accounts.status.manual_restart_required': { 'zh-CN': '已切号 · 待手动重启', 'zh-TW': '已切號 · 待手動重啟', en: 'Switched · Manual restart required' },
  'accounts.status.no_candidates': { 'zh-CN': '已开启 · 受阻 · 缺少候选账号', 'zh-TW': '已開啟 · 受阻 · 缺少候選帳號', en: 'Enabled · Blocked · No candidates' },
  'accounts.status.all_candidates_exhausted': { 'zh-CN': '已开启 · 受阻 · 备选账号均不足', 'zh-TW': '已開啟 · 受阻 · 備選帳號皆不足', en: 'Enabled · Blocked · Exhausted' },
  'accounts.status.blocked_untrusted_quota': { 'zh-CN': '已开启 · 受阻 · 数据不可信已跳过', 'zh-TW': '已開啟 · 受阻 · 資料不可信已跳過', en: 'Enabled · Blocked · Untrusted' },
  'accounts.status.blocked_missing_pool': { 'zh-CN': '已开启 · 受阻 · 所选池不可用', 'zh-TW': '已開啟 · 受阻 · 所選池無法使用', en: 'Enabled · Blocked · Missing pool' },
  'accounts.status.blocked_missing_account': { 'zh-CN': '已开启 · 受阻 · 未识别当前账号', 'zh-TW': '已開啟 · 受阻 · 未識別目前帳號', en: 'Enabled · Blocked · Unknown account' },
  'accounts.status.blocked_legacy_rule': { 'zh-CN': '待迁移 · 需重选具体监控额度', 'zh-TW': '待遷移 · 需重選具體監控額度', en: 'Migration Needed · Re-select Quota' },
  'accounts.status.error': { 'zh-CN': '已停用 · 失败已停用', 'zh-TW': '已停用 · 失敗已停用', en: 'Halted · Failed' },
  'accounts.blockedReason.legacy_rule': { 'zh-CN': '旧规则使用了已移除的共享池或未指定周期，原有候选账号已保留，请从四项具体监控额度中重选并保存', 'zh-TW': '舊規則使用了已移除的共享池或未指定週期，原有候選帳號已保留，請從四項具體監控額度中重選並儲存', en: 'Legacy rule uses a removed pool or ambiguous window. Candidates are preserved; select one of the 4 specific targets and save.' },
  'accounts.blockedReason.no_candidates': { 'zh-CN': '尚未勾选或添加可切入的候选账号，请至少勾选一个备选账号', 'zh-TW': '尚未勾選或新增可切入的候選帳號，請至少勾選一個備選帳號', en: 'No backup candidate accounts enabled; select at least one candidate' },
  'accounts.blockedReason.unsaved_draft': { 'zh-CN': '检测到未保存规则草稿，请先保存后再触发自动切号', 'zh-TW': '偵測到未儲存規則草稿，請先儲存後再觸發自動切號', en: 'Unsaved rule draft pending; save before triggering auto-switch' },
  'accounts.blockedReason.reset_passed': { 'zh-CN': '{pool} 的 {window} 重置时间已过且新周期余量待刷新，已暂停自动切号', 'zh-TW': '{pool} 的 {window} 重設時間已過且新週期餘量待重新整理，已暫停自動切號', en: '{pool} {window} reset passed and awaits fresh balance; auto-switch paused' },
  'accounts.blockedReason.account_mismatch': { 'zh-CN': '最新额度快照所属账号与当前活跃账号不一致，已跳过自动切号', 'zh-TW': '最新額度快照所屬帳號與目前使用中帳號不一致，已略過自動切號', en: 'Quota snapshot account mismatches active account; auto-switch skipped' },
  'accountsTab.switchTitle': { 'zh-CN': '账号切换', 'zh-TW': '帳號切換', en: 'Account Switch' },
  'accountsTab.autoSwitchTitle': { 'zh-CN': '自动切号状态与规则摘要', 'zh-TW': '自動切號狀態與規則摘要', en: 'Auto-Switch Status & Rule Summary' },
  'accountsTab.poolsTitle': { 'zh-CN': '共享额度池', 'zh-TW': '共享額度池', en: 'Shared Quota Pools' },
  'accountsTab.mainPoolLabel': { 'zh-CN': '当前账号主池', 'zh-TW': '目前帳號主池', en: 'Active Account Main Pool' },
  'accountsTab.poolsBrowseHint': { 'zh-CN': '分窗口余量摘要 · 完整进度条请点查看模型额度', 'zh-TW': '分視窗餘量摘要 · 完整進度條請點檢視模型額度', en: 'Window quota summary · open Model Quota for full bars' },
  'accountsTab.openQuotaBoardBtn': { 'zh-CN': '查看模型额度', 'zh-TW': '檢視模型額度', en: 'View Model Quota' },
  'accounts.loadErrorSummary': { 'zh-CN': '账号列表读取失败 · {reason}', 'zh-TW': '帳號清單讀取失敗 · {reason}', en: 'Failed to load accounts · {reason}' },
  'accountsTab.compareMovedHint': { 'zh-CN': '各账号共享额度池与本机消耗对照位于看板第四标签 账号与共享池.', 'zh-TW': '各帳號共享額度池與本機消耗對照位於儀表板第四分頁 帳號與共享池.', en: 'Shared quota pools and local usage comparison live in the 4th dashboard tab Accounts & Pools.' },
  'accountsTab.openPoolsBtn': { 'zh-CN': '打开账号与共享池', 'zh-TW': '開啟帳號與共享池', en: 'Open Accounts & Pools' },
  'accountsTab.noPermissionBanner': { 'zh-CN': '当前账号对部分共享池暂无权限，以下仅展示可读状态与重置信息.', 'zh-TW': '目前帳號對部分共享池暫無權限，以下僅顯示可讀狀態與重設資訊.', en: 'Current account lacks permission on some pools; showing available statuses only.' },
  'settings.fallback.title': { 'zh-CN': '当前使用插件内配置降级视图', 'zh-TW': '目前使用外掛內設定降級檢視', en: 'Using in-panel fallback settings view' },
  'settings.fallback.defaultReason': { 'zh-CN': '未能挂载到宿主客户端设置页，以下配置仍可直接编辑与保存.', 'zh-TW': '未能掛載至宿主用戶端設定頁，以下設定仍可直接編輯與儲存.', en: 'Could not attach to host client Settings page; all settings remain editable here.' },
  'settings.fallback.retryHost': { 'zh-CN': '尝试打开客户端设置', 'zh-TW': '嘗試開啟用戶端設定', en: 'Retry Host Settings' },
  'settings.fallback.noHostModal': { 'zh-CN': '当前页面未找到 Antigravity 客户端原生设置导航，已切换为插件内配置视图.', 'zh-TW': '目前頁面未找到 Antigravity 用戶端原生設定導覽，已切換為外掛內設定檢視.', en: 'Host client Settings navigation was not detected here; showing plugin fallback view.' },
  'settings.fallback.standaloneBrowser': { 'zh-CN': '独立浏览器模式不包含宿主设置窗口，已展示插件完整配置视图.', 'zh-TW': '獨立瀏覽器模式不包含宿主設定視窗，已顯示外掛完整設定檢視.', en: 'Standalone browser mode has no host Settings window; showing full plugin settings.' },
  'accounts.blockedReason.no_permission': { 'zh-CN': '当前账号 {email} 对监控池 {pool} 无模型权限，请切换监测池或改用兼容账号', 'zh-TW': '目前帳號 {email} 對監控池 {pool} 無模型權限，請切換監測池或改用相容帳號', en: '{email} has no access to {pool}; switch pool or use a compatible account' },
  'accounts.blockedReason.missing_pool': { 'zh-CN': '当前账号 {email} 尚未返回监控池 {pool}，请刷新配额或改选其他共享池', 'zh-TW': '目前帳號 {email} 尚未回傳監控池 {pool}，請重新整理配額或改選其他池', en: '{email} has no {pool} data; refresh quota or pick another pool' },
  'accounts.blockedReason.missing_window': { 'zh-CN': '当前账号 {email} 的 {pool} 暂未返回所选限额窗口 {window}，已等待有效数据，请刷新配额或改选其他具体监控额度', 'zh-TW': '目前帳號 {email} 的 {pool} 尚未回傳所選視窗 {window}，已等待有效資料，請重新整理配額或改選其他具體監控額度', en: '{email} {pool} lacks {window} window data; awaiting valid data or pick another specific target' },
  'accounts.blockedReason.missing_value': { 'zh-CN': '当前账号 {email} 在 {pool} 缺少有效剩余额度数值，等待刷新确认', 'zh-TW': '目前帳號 {email} 在 {pool} 缺少有效剩餘額度數值，等待重新整理確認', en: '{email} lacks a valid fraction on {pool}; awaiting refresh' },
  'accounts.blockedReason.missing_active_account': { 'zh-CN': '未识别当前活跃账号，请点击“导入当前”或刷新配额', 'zh-TW': '未識別目前使用中帳號，請點擊「匯入目前帳號」或重新整理配額', en: 'Active account unresolved; click Import Current or refresh quota' },
  'accounts.blockedReason.all_candidates_exhausted': { 'zh-CN': '所有候选账号的 {pool} 额度也低于阈值，请补充候选账号或调低阈值', 'zh-TW': '所有候選帳號的 {pool} 額度亦低於閾值，請補充候選帳號或調低閾值', en: 'All candidates are also below threshold on {pool}; add candidates or lower threshold' },
  'accounts.blockedReason.candidates_missing_window': { 'zh-CN': '候选账号缺少 {window} 额度数据，无法自动切号', 'zh-TW': '候選帳號缺少 {window} 額度資料，無法自動切號', en: 'Candidate accounts are missing {window} quota data; auto-switch cannot run' },
  'accounts.blockedReason.candidates_reauth_required': { 'zh-CN': '候选账号 {accounts} 需要重新登录，无法自动切号', 'zh-TW': '候選帳號 {accounts} 需要重新登入，無法自動切號', en: 'Candidate account(s) {accounts} require re-login; auto-switch cannot run' },
  'accounts.blockedReason.candidates_reauth_and_missing_window': { 'zh-CN': '候选账号 {accounts} 需要重新登录，且候选账号缺少 {window} 额度数据，无法自动切号', 'zh-TW': '候選帳號 {accounts} 需要重新登入，且候選帳號缺少 {window} 額度資料，無法自動切號', en: 'Candidate account(s) {accounts} require re-login and candidate {window} quota data is missing; auto-switch cannot run' },
  'accounts.blockedReason.partial_reauth_hint': { 'zh-CN': '候选账号 {accounts} 需要重新登录', 'zh-TW': '候選帳號 {accounts} 需要重新登入', en: 'Candidate account(s) {accounts} require re-login' },
  'accounts.blockedReason.partial_missing_window_hint': { 'zh-CN': '候选账号 {accounts} 缺少 {window} 额度数据', 'zh-TW': '候選帳號 {accounts} 缺少 {window} 額度資料', en: 'Candidate account(s) {accounts} missing {window} quota data' },
  'accounts.blockedReason.untrusted_quota': { 'zh-CN': '当前配额快照过期或刷新失败，已暂停自动切号，刷新恢复后自动继续', 'zh-TW': '目前配額快照過期或重新整理失敗，已暫停自動切號，重新整理恢復後自動繼續', en: 'Quota snapshot stale or failed; auto-switch paused until a clean refresh' },
  'accounts.blockedReason.unverified_account': { 'zh-CN': '当前额度响应缺少有效账号身份校验，已暂停自动切号并等待完整同步', 'zh-TW': '目前額度回應缺少有效帳號身分校驗，已暫停自動切號並等待完整同步', en: 'Quota response lacks verified account identity; waiting for clean sync' },
  'accounts.blockedReason.untrusted_timestamp': { 'zh-CN': '当前额度快照采样时间缺失或异常，已暂停自动切号并等待有效采样', 'zh-TW': '目前額度快照採樣時間缺失或異常，已暫停自動切號並等待有效採樣', en: 'Quota snapshot timestamp is missing or invalid; awaiting valid sample' },
  'accounts.blockedReason.rule_changed': { 'zh-CN': '切号过程中规则已变化，已取消旧切换并按新规则继续监控', 'zh-TW': '切號過程中規則已變化，已取消舊切換並依新規則繼續監控', en: 'Auto-switch rule changed in flight; aborted stale switch and resumed watching' },
  'accounts.preRestartNotice': { 'zh-CN': '已达切号阈值 · {target} · {metric} · 阈值 {threshold}% · 即将切至 {email} 并自动重启客户端', 'zh-TW': '已達切號閾值 · {target} · {metric} · 閾值 {threshold}% · 即將切至 {email} 並自動重啟用戶端', en: 'Threshold reached · {target} · {metric} · Limit {threshold}% · Switching to {email} and restarting client' },
  'accounts.verifiedAutoSwitchedNotice': { 'zh-CN': '已自动切换至 {email} · 重开后已通过 GetUserStatus 核验生效', 'zh-TW': '已自動切換至 {email} · 重開後已通過 GetUserStatus 核驗生效', en: 'Auto-switched to {email} · Verified via GetUserStatus after restart' },
  'accounts.blockedReason.waiting_idle': { 'zh-CN': '已达切号阈值，正在等待当前对话生成结束后切换', 'zh-TW': '已達切號閾值，正在等待目前對話生成結束後切換', en: 'Threshold met; waiting for current generation to finish before switching' },
  'accounts.blockedReason.cooldown': { 'zh-CN': '处于切号冷却保护期内，稍后自动恢复监测', 'zh-TW': '處於切號冷卻保護期內，稍後自動恢復監測', en: 'In switch cooldown protection; monitoring will resume automatically' },
  'accounts.blockedReason.pending_debounce': { 'zh-CN': '已触发阈值 · 防抖确认中', 'zh-TW': '已觸發閾值 · 防抖確認中', en: 'Threshold met · Debouncing' },
  'accounts.blockedReason.multi_window_open': { 'zh-CN': '检测到多个活跃窗口，等待仅剩单个空闲窗口后重启切换', 'zh-TW': '偵測到多個活躍視窗，等待僅剩單個閒置視窗後重啟切換', en: 'Multiple active windows open. Waiting for a single idle window to restart and switch.' },
  'accounts.blockedReason.live_mode_cannot_auto_restart': { 'zh-CN': '免改盘模式下未运行 watch --persistent 守护进程，无法自动重启客户端，请手动重启或先运行守护命令', 'zh-TW': '免改盤模式下未執行 watch --persistent 守護行程，無法自動重啟用戶端，請手動重啟或先執行守護命令', en: 'Cannot auto-restart host without watch --persistent daemon running. Restart manually or start the daemon first.' },
  'accounts.blockedReason.auto_restart_disabled_by_user': { 'zh-CN': '已关闭自动重启开关 · 新凭据已写入，请手动退出并重启客户端生效', 'zh-TW': '已關閉自動重啟開關 · 新憑證已寫入，請手動退出並重啟用戶端生效', en: 'Auto-restart switch is off · New credentials saved, restart client manually to apply.' },
  'accounts.liveMetricTriggeredTag': { 'zh-CN': '已触发', 'zh-TW': '已觸發', en: 'Triggered' },
  'accounts.copyCmd': { 'zh-CN': '复制命令', 'zh-TW': '複製命令', en: 'Copy Command' },
  'accounts.lastSwitchedTo': { 'zh-CN': '上次切至 {email}', 'zh-TW': '上次切至 {email}', en: 'Last switched to {email}' },
  'accounts.lastSwitchRolledBack': { 'zh-CN': '已自动回滚：{detail}', 'zh-TW': '已自動回滾：{detail}', en: 'Rolled back: {detail}' },
  'accounts.actionBusy': { 'zh-CN': '正在处理…', 'zh-TW': '處理中…', en: 'Processing…' },
  'accounts.actionDone': { 'zh-CN': '操作已完成', 'zh-TW': '操作已完成', en: 'Completed' },
  'accounts.actionFail': { 'zh-CN': '操作失败', 'zh-TW': '操作失敗', en: 'Operation failed' },
  'accounts.filterNoData': { 'zh-CN': '该账号在本机尚无已归属 Token 记录.', 'zh-TW': '此帳號在本機尚無已歸屬 Token 記錄.', en: 'No attributed local usage records for this account.' },
  'accounts.keepaliveOff': { 'zh-CN': '默认关闭', 'zh-TW': '預設關閉', en: 'Off' },
  'accounts.filterKeepaliveNote': { 'zh-CN': '含独立保活消耗 {reqs} 次 · {tok}.', 'zh-TW': '含獨立保活消耗 {reqs} 次 · {tok}.', en: 'Includes {reqs} keepalive reqs · {tok} tracked separately.' },
  'tokens.noAccountCost': { 'zh-CN': '暂无此账号记录', 'zh-TW': '暫無此帳號記錄', en: 'No records for account' },
  'quota.split.account_switched': { 'zh-CN': '已切号分段', 'zh-TW': '已切號分段', en: 'Account switched' },
  'quota.split.quota_reset': { 'zh-CN': '额度重置', 'zh-TW': '額度重設', en: 'Quota reset' },
  'quota.split.rolling_recovery': { 'zh-CN': '滚动恢复', 'zh-TW': '滾動恢復', en: 'Rolling recovery' },
  'quota.split.sampling_gap': { 'zh-CN': '采样缺口切分', 'zh-TW': '採樣缺口切分', en: 'Sampling gap' },
  'quota.pace.surplus': { 'zh-CN': '宽裕', 'zh-TW': '寬裕', en: 'Ahead' },
  'quota.pace.balanced': { 'zh-CN': '均衡', 'zh-TW': '均衡', en: 'On Pace' },
  'quota.pace.fast': { 'zh-CN': '偏快', 'zh-TW': '偏快', en: 'Fast' },
  'quota.pace.overburn': { 'zh-CN': '透支', 'zh-TW': '透支', en: 'Overburn' },
  'quota.pace.exhaustedTag': { 'zh-CN': '已耗尽', 'zh-TW': '已耗盡', en: 'Exhausted' },
  'quota.pace.timeLeft': { 'zh-CN': '剩余时间 {pct}%', 'zh-TW': '剩餘時間 {pct}%', en: 'Time left {pct}%' },
  'quota.pace.resetIn': { 'zh-CN': '{countdown}后重置 · 剩余时间 {pct}%', 'zh-TW': '{countdown}後重設 · 剩餘時間 {pct}%', en: 'Resets in {countdown} · Time left {pct}%' },
  'quota.pace.otherPoolsMore': { 'zh-CN': '另有 {count} 个额度池 · 点击查看', 'zh-TW': '另有 {count} 個額度池 · 點擊檢視', en: '+{count} other model pools · Click to view' },
  'quota.pace.tooltip': { 'zh-CN': '剩余额度 {quotaPct}% · 剩余时间 {timePct}% · {countdown} · {window} · 节奏差值 {deltaStr} · {tierLabel}', 'zh-TW': '剩餘額度 {quotaPct}% · 剩餘時間 {timePct}% · {countdown} · {window} · 節奏差值 {deltaStr} · {tierLabel}', en: 'Quota left {quotaPct}% · Time left {timePct}% · {countdown} · {window} · Pace delta {deltaStr} · {tierLabel}' },
  'quota.pace.estRunout': { 'zh-CN': '按当前速率约 {eta} 后耗尽', 'zh-TW': '依目前速率約 {eta} 後耗盡', en: 'At current rate, runs out in ~{eta}' },
  'quota.pace.expandHint': { 'zh-CN': '展开', 'zh-TW': '展開', en: 'Expand' },
  'quota.pace.collapseHint': { 'zh-CN': '收起', 'zh-TW': '收合', en: 'Collapse' },
  'keepalive.protocolSummary': { 'zh-CN': '协议核查（Antigravity {ver}，已检查 {rpcs} 个 RPC）：在已检查的 RPC 与响应中未发现明确的服务端缓存续期或 TTL 接口，响应亦未见 cacheWriteTokens / cacheTtl；因此不展示虚构到期倒计时，缓存保活保持待验证与默认关闭.', 'zh-TW': '協定核查（Antigravity {ver}，已檢查 {rpcs} 個 RPC）：在已檢查的 RPC 與回應中未發現明確的伺服器端快取續期或 TTL 介面，回應亦未見 cacheWriteTokens / cacheTtl；因此不顯示虛構到期倒數，快取保活維持待驗證與預設關閉.', en: 'Protocol check (Antigravity {ver}, {rpcs} RPCs): No explicit server-side cache TTL or renewal endpoint was found in checked RPCs/responses, and cacheWriteTokens/cacheTtl are omitted; keepalive stays unverified & off.' },
  'keepalive.experimentSummary': { 'zh-CN': '待确认最小对照实验（{model}，合计 {reqs} 次请求，相同约 20K 只读无工具前缀）：对照组 2 次（0m / 6m）对比实验组 3 次（0m / 4m 仅发 "ok" / 6m），预计总输出 60~150 tok；逐次采集 cacheReadTokens 并在异常/限流/切号/达上限时终止，等待维护者确认.', 'zh-TW': '待確認最小對照實驗（{model}，合計 {reqs} 次請求，相同約 20K 唯讀無工具前綴）：對照組 2 次（0m / 6m）對比實驗組 3 次（0m / 4m 僅發 "ok" / 6m），預計總輸出 60~150 tok；逐次採集 cacheReadTokens 並於異常/限流/切號/達上限時終止，等待維護者確認.', en: 'Pending A/B plan ({reqs} total reqs on {model}, identical ~20K fixed non-tool prefix): Control (2 reqs, 0/6m) vs Keepalive (3 reqs, 0/4m "ok"/6m); collects per-call cacheReadTokens, stops on error/429/switch/limit; awaiting maintainer sign-off.' },
  'keepalive.blockedReason': { 'zh-CN': '拦截保护：{reason}', 'zh-TW': '攔截保護：{reason}', en: 'Blocked: {reason}' },
  'keepalive.stopReason': { 'zh-CN': '最近状态：{reason}', 'zh-TW': '最近狀態：{reason}', en: 'Last state: {reason}' },
  'keepalive.defaultNote': { 'zh-CN': '保活默认关闭，且切换账号/退出/达上限时自动终止.', 'zh-TW': '保活預設關閉，且切換帳號/結束/達上限時自動終止.', en: 'Keepalive disabled by default; stops on account switch, exit, or limit.' },
  'models.summary.pendingConfirm': { 'zh-CN': '待确认', 'zh-TW': '待確認', en: 'Pending' },
  'models.cap.metaUnknown': { 'zh-CN': '未知（待获取元数据）', 'zh-TW': '未知（待取得中繼資料）', en: 'Unknown (pending metadata)' },
  'models.cap.policyUnknown': { 'zh-CN': '未知（待读取运行策略）', 'zh-TW': '未知（待讀取執行策略）', en: 'Unknown (pending policy)' },
  'models.cap.policyPendingRestart': { 'zh-CN': '待重启（磁盘={disk}）', 'zh-TW': '待重啟（磁碟={disk}）', en: 'Restart needed (disk={disk})' },
  'models.cap.policyUnconfirmed': { 'zh-CN': '进程未确认（磁盘={disk}）', 'zh-TW': '程序未確認（磁碟={disk}）', en: 'Unconfirmed (disk={disk})' },
  'models.cap.policyPartial': { 'zh-CN': '部分异常（运行限制未知）', 'zh-TW': '部分異常（執行限制未知）', en: 'Partial error (limit unknown)' },
  'models.cap.policyDynamic': { 'zh-CN': 'Dynamic 动态跟随（按模型上限）', 'zh-TW': 'Dynamic 動態跟隨（依模型上限）', en: 'Dynamic (follows model limit)' },
  'models.cap.policyFixed': { 'zh-CN': '固定限制 {limit} tokens', 'zh-TW': '固定限制 {limit} tokens', en: 'Fixed {limit} tokens' },
  'models.cap.policyDefault': { 'zh-CN': '默认限制 256,000 tokens', 'zh-TW': '預設限制 256,000 tokens', en: 'Default limit 256,000 tokens' },
  'models.cap.stratDynamic': { 'zh-CN': '（Dynamic 默认）', 'zh-TW': '（Dynamic 預設）', en: ' (Dynamic default)' },
  'models.cap.stratFixed': { 'zh-CN': '（受固定限制 {limit} 约束）', 'zh-TW': '（受固定限制 {limit} 約束）', en: ' (capped by fixed {limit})' },
  'models.cap.stratDefault': { 'zh-CN': '（受默认 256,000 约束）', 'zh-TW': '（受預設 256,000 約束）', en: ' (capped by 256,000 default)' },
  'models.cap.defaultUnknownPolicy': { 'zh-CN': '未知（运行策略待确认）', 'zh-TW': '未知（執行策略待確認）', en: 'Unknown (policy unconfirmed)' },
  'models.cap.rangeUnknownPolicyMax': { 'zh-CN': '运行策略未知（模型理论上限 {max}）', 'zh-TW': '執行策略未知（模型理論上限 {max}）', en: 'Policy unknown (model max {max})' },
  'models.cap.rangeUnknownPolicyEng': { 'zh-CN': '运行策略未知（工程范围 {min} – {max}）', 'zh-TW': '執行策略未知（工程範圍 {min} – {max}）', en: 'Policy unknown (range {min} – {max})' },
  'models.cap.rangeUnknownModelMax': { 'zh-CN': '{min} – {max}（模型上限未知）', 'zh-TW': '{min} – {max}（模型上限未知）', en: '{min} – {max} (model max unknown)' },
  'models.cap.noneVerified': { 'zh-CN': '尚无本次验证', 'zh-TW': '尚無本次驗證', en: 'Not verified yet' },
  'models.cap.clientPartialAlert': { 'zh-CN': '部分异常（请核对客户端状态）', 'zh-TW': '部分異常（請核對用戶端狀態）', en: 'Partial anomaly (check client state)' },
  'models.cap.clientDynamicOk': { 'zh-CN': '动态跟随已确认运行（各模型独立）', 'zh-TW': '動態跟隨已確認執行（各模型獨立）', en: 'Dynamic mode active (per model)' },
  'models.preset.unifiedDisabled': { 'zh-CN': '统一模式下各模型不同（已禁用）', 'zh-TW': '統一模式下各模型不同（已停用）', en: 'Varies by model in unified mode (disabled)' },
  'models.preset.envMax': { 'zh-CN': '当前环境最大可采纳：{val} tokens', 'zh-TW': '目前環境最大可採納：{val} tokens', en: 'Max effective here: {val} tokens' },
  'models.preset.policyUnconfirmed': { 'zh-CN': '运行策略未确认（模型理论上限 {val}，暂不可用）', 'zh-TW': '執行策略未確認（模型理論上限 {val}，暫不可用）', en: 'Policy unconfirmed (model max {val}, unavailable)' },
  'models.preset.metaPending': { 'zh-CN': '模型元数据待获取（暂不可用）', 'zh-TW': '模型中繼資料待取得（暫不可用）', en: 'Pending model metadata (unavailable)' },
  'models.validation.defaultDesc': { 'zh-CN': '恢复客户端默认：请求将清除 maxTokenLimit 覆盖，由当前语言服务全局模式决定（若已开 Dynamic 则按动态默认）.', 'zh-TW': '還原用戶端預設：請求將清除 maxTokenLimit 覆寫，由目前語言服務全域模式決定（若已開 Dynamic 則依動態預設）.', en: 'Restore client default: clears maxTokenLimit override and defers to global language-server policy (Dynamic default if unlocked).' },
  'models.unified.projTitle': { 'zh-CN': '统一模式各模型预计采用预算（预测值，非实机已确认）：', 'zh-TW': '統一模式各模型預計採用預算（預測值，非實機已確認）：', en: 'Projected per-model budgets in Unified mode (estimated, unverified):' },
  'models.cap.tierStandard': { 'zh-CN': '标准', 'zh-TW': '標準', en: 'Standard' },
  'models.cap.tierWin': { 'zh-CN': '窗口 {val}', 'zh-TW': '視窗 {val}', en: 'Window {val}' },
  'models.cap.tierWinUnk': { 'zh-CN': '窗口未知', 'zh-TW': '視窗未知', en: 'Window unknown' },
  'models.cap.tierOut': { 'zh-CN': '最大输出 {val}', 'zh-TW': '最大輸出 {val}', en: 'Max output {val}' },
  'models.cap.tierOutUnk': { 'zh-CN': '输出未知', 'zh-TW': '輸出未知', en: 'Output unknown' },
  'models.cap.tierAdj': { 'zh-CN': '可调上限 {val}', 'zh-TW': '可調上限 {val}', en: 'Max limit {val}' },
  'models.cap.tierAdjUnk': { 'zh-CN': '上限未知', 'zh-TW': '上限未知', en: 'Cap unknown' },
  'models.cap.diskPending': { 'zh-CN': '磁盘为 {disk}（待重启生效）', 'zh-TW': '磁碟為 {disk}（待重啟生效）', en: 'Disk: {disk} (restart pending)' },
  'models.cap.diskUnconfirmed': { 'zh-CN': '磁盘为 {disk}（运行态未确认）', 'zh-TW': '磁碟為 {disk}（執行態未確認）', en: 'Disk: {disk} (runtime unconfirmed)' },
  'models.cap.fixedAdvice': { 'zh-CN': '固定单一上限模式 ({val}，建议升级为动态跟随)', 'zh-TW': '固定單一上限模式 ({val}，建議升級為動態跟隨)', en: 'Fixed single limit ({val}, Dynamic mode recommended)' },

  'scope.bar.aria': { 'zh-CN': '同屏会话视角切换', 'zh-TW': '同畫面對話視角切換', en: 'On-screen session view switcher' },
  'scope.pills.aria': { 'zh-CN': '同屏会话列表', 'zh-TW': '同畫面對話清單', en: 'On-screen sessions' },
  'scope.pane.single': { 'zh-CN': '主对话', 'zh-TW': '主對話', en: 'Main' },
  'scope.pane.indexed': { 'zh-CN': '窗格 {n}', 'zh-TW': '窗格 {n}', en: 'Pane {n}' },
  'scope.actions': { 'zh-CN': '窗格操作', 'zh-TW': '窗格操作', en: 'Pane actions' },
  'scope.focusPane': { 'zh-CN': '定位并聚焦窗格', 'zh-TW': '定位並聚焦窗格', en: 'Find and focus pane' },
  'scope.closePane': { 'zh-CN': '关闭此窗格', 'zh-TW': '關閉此窗格', en: 'Close this pane' },
  'scope.closeOthers': { 'zh-CN': '关闭其他窗格', 'zh-TW': '關閉其他窗格', en: 'Close other panes' },
  'scope.closeRight': { 'zh-CN': '关闭右侧窗格', 'zh-TW': '關閉右側窗格', en: 'Close panes to the right' },
  'scope.batch': { 'zh-CN': '批量关闭', 'zh-TW': '批次關閉', en: 'Select panes to close' },
  'scope.selectOthers': { 'zh-CN': '全选其他', 'zh-TW': '全選其他', en: 'Select all others' },
  'scope.closeSelected': { 'zh-CN': '关闭已选 {n} 个', 'zh-TW': '關閉已選 {n} 個', en: 'Close {n} selected' },
  'scope.cancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
  'scope.closeSkipped': { 'zh-CN': '已跳过无法关闭的窗格 · 至少保留一个', 'zh-TW': '已略過無法關閉的窗格 · 至少保留一個', en: 'Skipped unavailable panes · One pane must remain' },
  'scope.side.subagent': { 'zh-CN': 'Side Chat', 'zh-TW': 'Side Chat', en: 'Side Chat' },
  'scope.side.question': { 'zh-CN': '支线问答', 'zh-TW': '支線問答', en: 'Side Q&A' },
  'scope.side.browser': { 'zh-CN': '浏览器子代理', 'zh-TW': '瀏覽器子代理', en: 'Browser Subagent' },
  'scope.badge.sideShort': { 'zh-CN': '支线', 'zh-TW': '支線', en: 'Side' },
  'scope.badge.plusSide': { 'zh-CN': '+支线', 'zh-TW': '+支線', en: '+Side' },
  'scope.follow.auto': { 'zh-CN': '跟随焦点', 'zh-TW': '跟隨焦點', en: 'Following' },
  'scope.follow.locked': { 'zh-CN': '恢复跟随', 'zh-TW': '恢復跟隨', en: 'Follow Focus' },
  'scope.follow.title': { 'zh-CN': '仅切换面板查看视角，不切换客户端当前对话', 'zh-TW': '僅切換面板檢視視角，不切換用戶端目前對話', en: 'Switches monitor view only; does not change active client conversation' },
  'scope.follow.lockedTitle': { 'zh-CN': '当前已锁定查看视角，点击恢复自动跟随聚焦窗格', 'zh-TW': '目前已鎖定檢視視角，點擊恢復自動跟隨聚焦窗格', en: 'View pinned; click to resume following the focused pane' },
  'scope.pill.titleFocused': { 'zh-CN': '{label}（当前聚焦，ID: {id}）— 仅切换查看视角', 'zh-TW': '{label}（目前聚焦，ID: {id}）— 僅切換檢視視角', en: '{label} (Focused, ID: {id}) — view only' },
  'scope.pill.titleOther': { 'zh-CN': '{label}（ID: {id}）— 点击仅在面板中查看，不切换客户端对话', 'zh-TW': '{label}（ID: {id}）— 點擊僅於面板檢視，不切換用戶端對話', en: '{label} (ID: {id}) — click to inspect in panel without switching client focus' },
  'scope.pill.titleBlankFallback': { 'zh-CN': '当前聚焦空白新窗格，面板暂展示 {label}', 'zh-TW': '目前聚焦空白新窗格，面板暫時顯示 {label}', en: 'Blank new pane focused; showing {label}' },

  'session.ov.noTitle': { 'zh-CN': '未命名会话', 'zh-TW': '未命名對話', en: 'Untitled Session' },
  'session.ov.turnsSteps': { 'zh-CN': '{turns} 轮 · {steps} 步', 'zh-TW': '{turns} 輪 · {steps} 步', en: '{turns} turns · {steps} steps' },
  'session.ov.turnsOnly': { 'zh-CN': '{turns} 轮', 'zh-TW': '{turns} 輪', en: '{turns} turns' },
  'session.ov.refresh': { 'zh-CN': '刷新', 'zh-TW': '重新整理', en: 'Refresh' },
  'session.ov.refreshing': { 'zh-CN': '刷新中…', 'zh-TW': '更新中…', en: 'Refreshing…' },
  'session.ov.returnLatest': { 'zh-CN': '返回最新', 'zh-TW': '返回最新', en: 'Latest' },
  'session.ov.pinnedTag': { 'zh-CN': '已固定历史步骤 · {label}', 'zh-TW': '已鎖定歷史步驟 · {label}', en: 'Pinned step · {label}' },
  'session.ov.lblCache': { 'zh-CN': '缓存命中 / 累计', 'zh-TW': '快取命中 / 累計', en: 'Step / Cum Cache' },
  'session.ov.cacheHitLabel': { 'zh-CN': '缓存命中', 'zh-TW': '快取命中', en: 'Cache hit' },
  'session.ov.costLabel': { 'zh-CN': '费用', 'zh-TW': '費用', en: 'Cost' },
  'session.ov.lblTotalUsed': { 'zh-CN': '会话累计 Token', 'zh-TW': '會話累計 Token', en: 'Session Cumulative' },
  'session.ov.scopeCurVsCum': { 'zh-CN': '当前占用为单次上下文，累计包含多轮请求输入与输出；配置预算独立于宿主窗口上限.', 'zh-TW': '目前佔用為單次上下文，累計包含多輪請求輸入與輸出；設定預算獨立於宿主視窗上限.', en: 'Current context is single-request footprint; cumulative sums all turn input/cache/output. Config pref is separate from host window.' },
  'session.ov.limitHost': { 'zh-CN': '{val} · 宿主窗口', 'zh-TW': '{val} · 宿主視窗', en: '{val} · Host' },
  'session.ov.limitPref': { 'zh-CN': '{val} · 配置预算', 'zh-TW': '{val} · 設定預算', en: '{val} · Config' },
  'session.ov.limitSourceHost': { 'zh-CN': '宿主确认窗口', 'zh-TW': '宿主確認視窗', en: 'Host-confirmed window' },
  'session.ov.limitSourcePref': { 'zh-CN': '插件配置预算', 'zh-TW': '外掛設定預算', en: 'Plugin budget' },
  'session.ov.hostWindowCap': { 'zh-CN': '宿主上限 {val}', 'zh-TW': '宿主上限 {val}', en: 'Host Max {val}' },
  'session.ov.configBudget': { 'zh-CN': '预算上限 {val}', 'zh-TW': '預算上限 {val}', en: 'Budget {val}' },
  'session.ov.healthOk': { 'zh-CN': '安全余量充足 {pct}%', 'zh-TW': '安全餘量充足 {pct}%', en: 'Comfortable headroom {pct}%' },
  'session.ov.healthWarn': { 'zh-CN': '余量偏紧 {pct}%', 'zh-TW': '餘量偏緊 {pct}%', en: 'Getting tight {pct}%' },
  'session.ov.healthDanger': { 'zh-CN': '临近上限 {pct}%', 'zh-TW': '臨近上限 {pct}%', en: 'Near limit {pct}%' },
  'session.ov.tier.safe': { 'zh-CN': '安全余量充足 {pct}%', 'zh-TW': '安全餘量充足 {pct}%', en: 'Comfortable headroom {pct}%' },
  'session.ov.tier.moderate': { 'zh-CN': '占用平稳 {pct}%', 'zh-TW': '佔用平穩 {pct}%', en: 'Moderate usage {pct}%' },
  'session.ov.tier.warn': { 'zh-CN': '余量偏紧 {pct}%', 'zh-TW': '餘量偏緊 {pct}%', en: 'Getting tight {pct}%' },
  'session.ov.tier.danger': { 'zh-CN': '临近上限 {pct}%', 'zh-TW': '臨近上限 {pct}%', en: 'Near limit {pct}%' },
  'session.ov.tier.full': { 'zh-CN': '已触及上限', 'zh-TW': '已觸及上限', en: 'Limit reached' },

  'session.dual.title': { 'zh-CN': '上下文组成与双轨结构', 'zh-TW': '上下文組成與雙軌結構', en: 'Context Dual-Track & Composition' },
  'session.dual.fetching': { 'zh-CN': '拉取中…', 'zh-TW': '擷取中…', en: 'Fetching…' },
  'ns.themeOrb.aria': { 'zh-CN': '切换浅色与深色', 'zh-TW': '切換淺色與深色', en: 'Toggle light / dark' },
  'session.tree.deltaUnavailable': { 'zh-CN': '增量需要上一步/上一轮的对比数据，当前暂无，已显示总量', 'zh-TW': '增量需要上一步/上一輪的對比資料，目前暫無，已顯示總量', en: 'Delta needs previous step/turn data; unavailable, showing totals' },
  'session.aux.showMore': { 'zh-CN': '显示更多（构成、历史、轨迹…）', 'zh-TW': '顯示更多（構成、歷史、軌跡…）', en: 'Show more (composition, history, trace…)' },
  'session.aux.showLess': { 'zh-CN': '收起更多信息', 'zh-TW': '收合更多資訊', en: 'Show less' },
  'session.dual.cacheDenominator': { 'zh-CN': '占比分母：实报输入占用 {total}（不含输出）', 'zh-TW': '占比分母：實報輸入占用 {total}（不含輸出）', en: 'Share of reported input {total} (excl. output)' },
  'session.dual.subModeComp': { 'zh-CN': '已用构成 100%', 'zh-TW': '已用構成 100%', en: 'Used Mix 100%' },
  'session.dual.subModeCache': { 'zh-CN': '缓存结构', 'zh-TW': '快取結構', en: 'Cache Mix' },
  'session.dual.basisHostPlusEst': { 'zh-CN': '实报 {actual} · 可见估算 {est}', 'zh-TW': '實報 {actual} · 可見估算 {est}', en: 'Reported {actual} · Est {est}' },
  'session.dual.basisEstOnly': { 'zh-CN': '可见内容启发式估算', 'zh-TW': '可見內容啟發式估算', en: 'Visible Content Est.' },
  'session.dual.basisHostOnly': { 'zh-CN': '仅宿主实报总量', 'zh-TW': '僅宿主實報總量', en: 'Host Reported Only' },
  'session.dual.unaccounted': { 'zh-CN': '未归类 / 协议开销', 'zh-TW': '未歸類 / 協定開銷', en: 'Unaccounted / Overhead' },
  'session.dual.unaccountedTip': { 'zh-CN': '宿主实报输入总量高于本地可见文本估算的差额，不强制按比例平摊进具体类别', 'zh-TW': '宿主實報輸入總量高於本地可見文字估算的差額，不強制按比例平攤', en: 'Host-reported tokens minus visible text estimates; kept explicit without distortion' },
  'session.dual.zerosBtn': { 'zh-CN': '+{n} 项为 0', 'zh-TW': '+{n} 項為 0', en: '+{n} zero items' },
  'session.dual.zerosHide': { 'zh-CN': '收起 0 项', 'zh-TW': '收起 0 項', en: 'Hide zeros' },
  'session.dual.subTitleComp': { 'zh-CN': '副轨：已用内部构成放大至 100%', 'zh-TW': '副軌：已用內部構成放大至 100%', en: 'Sub-track: Used Composition 100%' },
  'session.dual.subTitleCache': { 'zh-CN': '副轨：本次请求缓存结构 · 新增 / 写 / 读', 'zh-TW': '副軌：本次請求快取結構 · 新增 / 寫 / 讀', en: 'Sub-track: Cache Mix · Fresh / Write / Read' },
  'session.dual.cacheFresh': { 'zh-CN': '新增输入', 'zh-TW': '新增輸入', en: 'Fresh Input' },
  'session.dual.cacheWrite': { 'zh-CN': '写入缓存', 'zh-TW': '寫入快取', en: 'Cache Write' },
  'session.dual.cacheUnknown': { 'zh-CN': '缓存结构未知：该请求缺少输入与缓存拆分数据', 'zh-TW': '快取結構未知：該請求缺少輸入與快取拆分資料', en: 'Cache structure unknown: this request has no input/cache split' },
  'session.dual.cacheRead': { 'zh-CN': '缓存读取', 'zh-TW': '快取讀取', en: 'Cache Read' },

  'session.comp.cat.system': { 'zh-CN': '系统提示', 'zh-TW': '系統提示', en: 'System' },
  'session.comp.cat.definitions': { 'zh-CN': '工具定义', 'zh-TW': '工具定義', en: 'Tools Schema' },
  'session.comp.cat.injections': { 'zh-CN': '系统注入', 'zh-TW': '系統注入', en: 'Injections' },
  'session.comp.cat.skills': { 'zh-CN': '技能加载', 'zh-TW': '技能載入', en: 'Skills' },
  'session.comp.cat.summaries': { 'zh-CN': '压缩摘要', 'zh-TW': '壓縮摘要', en: 'Summaries' },
  'session.comp.cat.user': { 'zh-CN': '用户消息', 'zh-TW': '使用者訊息', en: 'User' },
  'session.comp.cat.assistant': { 'zh-CN': '助手正文', 'zh-TW': '助手正文', en: 'Assistant' },
  'session.comp.cat.thinking': { 'zh-CN': '可见思考', 'zh-TW': '可見思考', en: 'Thinking' },
  'session.comp.cat.tools': { 'zh-CN': '工具调用与结果', 'zh-TW': '工具呼叫與結果', en: 'Tool Calls/Results' },

  'session.timing.title': { 'zh-CN': '会话耗时与并发拆解', 'zh-TW': '會話耗時與並行拆解', en: 'Timing & Concurrency Breakdown' },
  'session.timing.wallVsCum': { 'zh-CN': '活跃耗时 {wall} · 任务累计耗时 {cum}', 'zh-TW': '活躍耗時 {wall} · 任務累計耗時 {cum}', en: 'Active time {wall} · Total task time {cum}' },
  'session.timing.wallOnly': { 'zh-CN': '活跃耗时 {wall}', 'zh-TW': '活躍耗時 {wall}', en: 'Active time {wall}' },
  'session.timing.savedConcurrent': { 'zh-CN': '并发重叠节省 {saved}', 'zh-TW': '並行重疊節省 {saved}', en: 'Concurrency saved {saved}' },
  'session.timing.shortSample': { 'zh-CN': '短样本少于 3 次调用', 'zh-TW': '短樣本少於 3 次呼叫', en: 'Short sample under 3 calls' },
  'session.timing.missingTsNote': { 'zh-CN': '说明：Antigravity 当前未导出思考/正文/工具参数三段独立时间戳，因此不拆分该三项.', 'zh-TW': '說明：Antigravity 目前未匯出思考/正文/工具參數三段獨立時間戳，不強行拆分.', en: 'Note: Thinking/text/tool-arg sub-timestamps are unavailable from host; not fabricated.' },

  'session.stepCard.titlePinned': { 'zh-CN': '固定步骤详情', 'zh-TW': '鎖定步驟詳情', en: 'Pinned Step Detail' },
  'session.stepCard.titleLatest': { 'zh-CN': '当前步骤详情', 'zh-TW': '目前步驟詳情', en: 'Current Step Detail' },
  'session.stepCard.compareStep': { 'zh-CN': '比前一步', 'zh-TW': '比前一步', en: 'vs Prev Step' },
  'session.stepCard.compareTurn': { 'zh-CN': '比前一轮', 'zh-TW': '比前一輪', en: 'vs Prev Turn' },
  'session.stepCard.kbHint': { 'zh-CN': '支持 ←/→ 键盘切步 · Esc 返回最新', 'zh-TW': '支援 ←/→ 鍵盤切步 · Esc 返回最新', en: 'Use ←/→ keys to step · Esc to latest' },

  'session.tree.title': { 'zh-CN': '上下文组成明细树', 'zh-TW': '上下文組成明細樹', en: 'Composition Tree' },
  'session.tree.modeFull': { 'zh-CN': '全量', 'zh-TW': '全量', en: 'Total' },
  'session.tree.modeDelta': { 'zh-CN': 'Δ 变化', 'zh-TW': 'Δ 變化', en: 'Delta Δ' },
  'session.tree.scopeStepBounded': { 'zh-CN': '按 S{step} 前缀还原 + 当前系统/定义', 'zh-TW': '依 S{step} 前綴還原 + 目前系統/定義', en: 'Bounded up to S{step} + system/tools' },
  'session.tree.scopeSessionApprox': { 'zh-CN': '历史无分步组成快照 · 按全会话估算范围展示', 'zh-TW': '歷史無分步組成快照 · 依全工作階段估算展示', en: 'No per-step composition snapshot; showing session estimate' },
  'session.tree.scopeSessionFull': { 'zh-CN': '覆盖范围：可见文本估算', 'zh-TW': '涵蓋範圍：可見文字估算', en: 'Scope: visible text heuristic' },
  'session.tree.itemsCount': { 'zh-CN': '{n} 条', 'zh-TW': '{n} 條', en: '{n} items' },
  'session.tree.noEntries': { 'zh-CN': '该分类当前无逐条脱敏摘要或宿主未返回文本片段.', 'zh-TW': '該分類目前無逐條去識別摘要或宿主未回傳片段.', en: 'No per-item preview captured for this category.' },
  'session.tree.selectedHeader': { 'zh-CN': '选中明细：{name}', 'zh-TW': '選取明細：{name}', en: 'Selected: {name}' },
  'session.tree.previewCount': { 'zh-CN': '共 {n} tok · {count} 项', 'zh-TW': '共 {n} tok · {count} 項', en: '{n} tok · {count} items' },
  'session.tree.previewPlaceholder': { 'zh-CN': '点击左侧分类查看真实采集的脱敏构成片段.', 'zh-TW': '點擊左側分類檢視真實採集的去識別構成片段.', en: 'Select a category on the left to inspect sanitized entries.' },
  'session.audit.tabTree': { 'zh-CN': '组成明细树', 'zh-TW': '組成明細樹', en: 'Composition' },
  'session.timeline.event.unknown_drop': { 'zh-CN': '占用下降，原因未知', 'zh-TW': '佔用下降，原因未知', en: 'Context Drop (Reason Unknown)' },
  'session.audit.title': { 'zh-CN': '工作台审计与协作明细', 'zh-TW': '工作台稽核與協作明細', en: 'Session Audit Workbench' },
  'session.audit.jumpStep': { 'zh-CN': '定位 {label}', 'zh-TW': '定位 {label}', en: 'Jump {label}' },
  'session.audit.collapsedHint': { 'zh-CN': '暂无 {item} 记录，已自动收起', 'zh-TW': '暫無 {item} 紀錄，已自動收合', en: 'No {item} recorded · collapsed' },
  'session.audit.topPrograms': { 'zh-CN': '高频命令：{list}', 'zh-TW': '高頻命令：{list}', en: 'Top commands: {list}' },
  'session.audit.eventsShort': { 'zh-CN': '上下文事件', 'zh-TW': '上下文事件', en: 'Events' },
  'session.audit.filesShort': { 'zh-CN': '文件活动', 'zh-TW': '檔案活動', en: 'Files' },
  'session.audit.cmdsShort': { 'zh-CN': '命令执行', 'zh-TW': '命令執行', en: 'Commands' },
  'session.audit.fleetShort': { 'zh-CN': '子 Agent', 'zh-TW': '子 Agent', en: 'Subagents' },
  'session.audit.subUnknownRel': { 'zh-CN': '关系未知 / 待确认', 'zh-TW': '關係未知 / 待確認', en: 'Relation Unknown' },

  'session.preset.label': { 'zh-CN': '布局预设', 'zh-TW': '佈局預設', en: 'Layout preset' },
  'session.preset.cockpit': { 'zh-CN': '会话总览', 'zh-TW': '會話總覽', en: 'Session overview' },
  'session.preset.minimal': { 'zh-CN': '极简遥测', 'zh-TW': '極簡遙測', en: 'Minimal Telemetry' },
  'session.preset.debug': { 'zh-CN': '深度排障', 'zh-TW': '深度排障', en: 'Deep Debug' },
  'session.preset.speedCost': { 'zh-CN': '速度与成本', 'zh-TW': '速度與成本', en: 'Speed & Cost' },
  'session.preset.collab': { 'zh-CN': '多代理协作', 'zh-TW': '多代理協作', en: 'Multi-Agent Collab' },
  'session.preset.mgrBtn': { 'zh-CN': '模块管理', 'zh-TW': '模組管理', en: 'Widgets' },
  'session.preset.mgrTitle': { 'zh-CN': '显示或调整模块顺序', 'zh-TW': '顯示或調整模組順序', en: 'Show or reorder modules' },
  'session.preset.snapUpBtn': { 'zh-CN': '一键吸附', 'zh-TW': '一鍵吸附', en: 'Snap Up' },
  'session.preset.snapUpTitle': { 'zh-CN': '将自由摆放卡片竖向紧凑吸附', 'zh-TW': '將自由擺放卡片直向緊湊吸附', en: 'Compact free-positioned cards vertically' },
  'session.preset.snapUpToast': { 'zh-CN': '已竖向吸附卡片', 'zh-TW': '已直向吸附卡片', en: 'Cards snapped up' },
  'session.preset.snapUpNoChange': { 'zh-CN': '当前卡片已紧凑对齐', 'zh-TW': '目前卡片已緊湊對齊', en: 'Cards are already compact' },
  'session.preset.snapUpUndo': { 'zh-CN': '撤销', 'zh-TW': '復原', en: 'Undo' },
  'session.preset.snapUpUndone': { 'zh-CN': '已撤销吸附，恢复原位置', 'zh-TW': '已復原吸附，恢復原位置', en: 'Snap up undone' },
  'session.preset.reset': { 'zh-CN': '重置当前预设', 'zh-TW': '重設目前預設', en: 'Reset preset' },
  'session.preset.sort': { 'zh-CN': '排序', 'zh-TW': '排序', en: 'Sort' },
  'session.preset.sortDone': { 'zh-CN': '完成', 'zh-TW': '完成', en: 'Done' },
  'session.preset.sortTitle': { 'zh-CN': '长按预设标签拖拽排序或点击进入按键重排', 'zh-TW': '長按預設標籤拖曳排序或點擊進入按鍵重排', en: 'Long press presets to drag or click to reorder with buttons' },
  'session.preset.moveLeftAria': { 'zh-CN': '向左移动预设', 'zh-TW': '向左移動預設', en: 'Move preset left' },
  'session.preset.moveRightAria': { 'zh-CN': '向右移动预设', 'zh-TW': '向右移動預設', en: 'Move preset right' },

  'session.widget.overviewKpi': { 'zh-CN': "总览", 'zh-TW': "總覽", en: "Overview" },
  'session.widget.tokenBreakdown': { 'zh-CN': "Token 与费用", 'zh-TW': "Token 與費用", en: "Tokens & Cost" },
  'session.widget.timingSpeed': { 'zh-CN': "耗时与速度", 'zh-TW': "耗時與速度", en: "Timing & Speed" },
  'session.widget.trendPulse': { 'zh-CN': "上下文趋势", 'zh-TW': "上下文趨勢", en: "Context Trend" },
  'session.widget.contextInspector': { 'zh-CN': "上下文来源", 'zh-TW': "上下文來源", en: "Context Sources" },
  'session.widget.executionTrace': { 'zh-CN': "执行轨迹", 'zh-TW': "執行軌跡", en: "Execution Trace" },
  'session.widget.contextEvents': { 'zh-CN': "上下文事件", 'zh-TW': "上下文事件", en: "Context Events" },
  'session.widget.fileRadar': { 'zh-CN': "文件", 'zh-TW': "檔案", en: "Files" },
  'session.widget.commandAudit': { 'zh-CN': "命令", 'zh-TW': "命令", en: "Commands" },
  'session.widget.agentCollab': { 'zh-CN': "子代理", 'zh-TW': "子代理", en: "Subagents" },
  'session.widget.techDrawer': { 'zh-CN': "技术信息与附件", 'zh-TW': "技術資訊與附件", en: "Technical & Attachments" },
  'session.widget.spanLabel': { 'zh-CN': '{n}列', 'zh-TW': '{n}欄', en: '{n}col' },
  'session.widget.spanTitle': { 'zh-CN': '切换卡片跨列宽度', 'zh-TW': '切換卡片跨欄寬度', en: 'Cycle widget column span' },
  'session.widget.contentHeightCap': { 'zh-CN': '已完整显示', 'zh-TW': '已完整顯示', en: 'fits content' },
  'session.widget.heightTitle': { 'zh-CN': '切换卡片高度预设', 'zh-TW': '切換卡片高度預設', en: 'Cycle widget height preset' },
  'session.widget.dragAria': { 'zh-CN': '拖拽调整模块位置', 'zh-TW': '拖曳調整模組位置', en: 'Drag to reorder widget' },
  'session.widget.dragTitle': { 'zh-CN': '拖拽或方向键调整顺序', 'zh-TW': '拖曳或方向鍵調整順序', en: 'Drag or press arrow keys to reorder' },
  'session.widget.height.compact': { 'zh-CN': '紧凑', 'zh-TW': '緊湊', en: 'Compact' },
  'session.widget.height.standard': { 'zh-CN': '标准', 'zh-TW': '標準', en: 'Standard' },
  'session.widget.height.expanded': { 'zh-CN': '展开', 'zh-TW': '展開', en: 'Expanded' },
  'session.widget.moveUp': { 'zh-CN': '上移模块', 'zh-TW': '上移模組', en: 'Move up' },
  'session.widget.moveDown': { 'zh-CN': '下移模块', 'zh-TW': '下移模組', en: 'Move down' },
  'session.widget.holdToSort': { 'zh-CN': '长按拖动排序', 'zh-TW': '長按拖曳排序', en: 'Hold and drag to reorder' },
  'session.widget.dropHere': { 'zh-CN': '释放以放置到此网格位置', 'zh-TW': '釋放以放置到此網格位置', en: 'Drop to place here' },

  'session.timing.diagToggleOpen': { 'zh-CN': '详细诊断评分 ▼', 'zh-TW': '詳細診斷評分 ▼', en: 'Diagnostics ▼' },
  'session.timing.diagToggleClose': { 'zh-CN': '收起诊断评分 ▲', 'zh-TW': '收起診斷評分 ▲', en: 'Hide diagnostics ▲' },
  'session.breakdown.uncached': { 'zh-CN': '新增输入', 'zh-TW': '新增輸入', en: 'Fresh Input' },
  'session.breakdown.cacheWrite': { 'zh-CN': '写入缓存', 'zh-TW': '寫入快取', en: 'Cache Write' },
  'session.breakdown.cacheRead': { 'zh-CN': '缓存读取', 'zh-TW': '快取讀取', en: 'Cache Read' },
  'session.breakdown.output': { 'zh-CN': '模型输出', 'zh-TW': '模型輸出', en: 'Output' },
  'session.breakdown.cacheHitLabel': { 'zh-CN': '当步 / 累计缓存命中', 'zh-TW': '當步 / 累計快取命中', en: 'Step / Session Cache Hit' },
  'session.breakdown.costLabel': { 'zh-CN': '当步 / 会话参考花费', 'zh-TW': '當步 / 工作階段參考花費', en: 'Step / Session Est. Cost' },

  'session.trend.compressAll': { 'zh-CN': '全景压缩带', 'zh-TW': '全景壓縮帶', en: 'Full Ribbon' },
  'session.trend.latencyOverlay': { 'zh-CN': '叠加耗时', 'zh-TW': '疊加耗時', en: 'Latency Line' },
  'session.trend.quickIntent': { 'zh-CN': '触发意图', 'zh-TW': '觸發意圖', en: 'Trigger Intent' },
  'session.trend.quickLoaded': { 'zh-CN': '新增载入', 'zh-TW': '新增載入', en: 'Loaded Context' },
  'session.trend.quickAction': { 'zh-CN': '模型动作', 'zh-TW': '模型動作', en: 'Model Action' },
  'session.trend.quickEmpty': { 'zh-CN': '悬停或点选上方趋势条查看步骤三行速览', 'zh-TW': '懸停或點選上方趨勢條檢視步驟三行速覽', en: 'Hover or click a bar to preview the 3-line step summary' },

  'session.inspector.viewTree': { 'zh-CN': '分类树', 'zh-TW': '分類樹', en: 'Category Tree' },
  'session.inspector.viewSlices': { 'zh-CN': '顺序切片视图', 'zh-TW': '順序切片檢視', en: 'Sequential Slices' },
  'session.inspector.searchPh': { 'zh-CN': '搜索分类、原文片段或工具…', 'zh-TW': '搜尋分類、原文片段或工具…', en: 'Search category, snippet or tool…' },
  'session.inspector.sortSize': { 'zh-CN': '按大小', 'zh-TW': '依大小', en: 'By size' },
  'session.inspector.sortOrder': { 'zh-CN': '按顺序', 'zh-TW': '依順序', en: 'By order' },
  'session.inspector.sortName': { 'zh-CN': '按名称', 'zh-TW': '依名稱', en: 'By name' },
  'session.inspector.asstAll': { 'zh-CN': '全部助手', 'zh-TW': '全部助手', en: 'All' },
  'session.inspector.asstThinking': { 'zh-CN': '思考', 'zh-TW': '思考', en: 'Thinking' },
  'session.inspector.asstTools': { 'zh-CN': '工具', 'zh-TW': '工具', en: 'Tools' },
  'session.inspector.asstText': { 'zh-CN': '正文', 'zh-TW': '正文', en: 'Text' },
  'session.inspector.viewRaw': { 'zh-CN': '原文', 'zh-TW': '原文', en: 'Raw' },
  'session.inspector.viewRender': { 'zh-CN': '渲染', 'zh-TW': '渲染', en: 'Rendered' },
  'session.inspector.copyBtn': { 'zh-CN': '复制', 'zh-TW': '複製', en: 'Copy' },
  'session.inspector.copiedBtn': { 'zh-CN': '已复制', 'zh-TW': '已複製', en: 'Copied' },
  'session.inspector.sourceBuiltin': { 'zh-CN': '内建', 'zh-TW': '內建', en: 'Built-in' },
  'session.inspector.sourceMcp': { 'zh-CN': 'MCP', 'zh-TW': 'MCP', en: 'MCP' },
  'session.inspector.sourceSkill': { 'zh-CN': '技能', 'zh-TW': '技能', en: 'Skill' },
  'session.inspector.attachmentsTitle': { 'zh-CN': '会话附件与媒体资产', 'zh-TW': '工作階段附件與媒體資產', en: 'Attachments & Media Assets' },

  'session.trace.modeDuration': { 'zh-CN': '时长', 'zh-TW': '時長', en: 'Duration' },
  'session.trace.modeTurn': { 'zh-CN': '轮次', 'zh-TW': '輪次', en: 'Turns' },
  'session.trace.modeCall': { 'zh-CN': '调用', 'zh-TW': '呼叫', en: 'Calls' },
  'session.trace.searchPh': { 'zh-CN': '筛选轨迹摘要、工具名或路径…', 'zh-TW': '篩選軌跡摘要、工具名或路徑…', en: 'Filter trace summary, tool or path…' },
  'session.trace.catAll': { 'zh-CN': '全部', 'zh-TW': '全部', en: 'All' },
  'session.trace.catSystem': { 'zh-CN': '系统', 'zh-TW': '系統', en: 'System' },
  'session.trace.catUser': { 'zh-CN': '用户', 'zh-TW': '使用者', en: 'User' },
  'session.trace.catInject': { 'zh-CN': '注入', 'zh-TW': '注入', en: 'Injection' },
  'session.trace.catThinking': { 'zh-CN': '思考', 'zh-TW': '思考', en: 'Thinking' },
  'session.trace.catTool': { 'zh-CN': '工具', 'zh-TW': '工具', en: 'Tool' },
  'session.trace.catAssistant': { 'zh-CN': '助手', 'zh-TW': '助手', en: 'Assistant' },
  'session.trace.ganttTitle': { 'zh-CN': '多轨横向时间轴', 'zh-TW': '多軌橫向時間軸', en: 'Multi-Track Gantt Timeline' },
  'session.trace.empty': { 'zh-CN': '当前会话暂无可展示的执行轨迹节点', 'zh-TW': '目前工作階段暫無可顯示的執行軌跡節點', en: 'No execution trace nodes captured yet' },
  'session.trace.jumpInspector': { 'zh-CN': '跳转解剖台', 'zh-TW': '跳轉解剖台', en: 'Open in Inspector' },

  'session.collab.agentsTotal': { 'zh-CN': '代理总数', 'zh-TW': '代理總數', en: 'Agents' },
  'session.collab.agentsActive': { 'zh-CN': '运行中', 'zh-TW': '執行中', en: 'Active' },
  'session.collab.tasksTotal': { 'zh-CN': '委派任务', 'zh-TW': '委派任務', en: 'Delegated Tasks' },
  'session.collab.receiptsTotal': { 'zh-CN': '交互回执', 'zh-TW': '互動回執', en: 'Interactions' },
  'session.collab.emptyTitle': { 'zh-CN': '当前会话由主代理独立完成', 'zh-TW': '目前工作階段由主代理獨立完成', en: 'Single Main-Agent Session' },
  'session.collab.emptyDesc': { 'zh-CN': '尚未触发子代理委派或跨代理协作；触发多代理任务后将实时展示拓扑与回执流', 'zh-TW': '尚未觸發子代理委派或跨代理協作；觸發多代理任務後將即時顯示拓撲與回執流', en: 'No subagent delegation recorded; topology and interaction receipts appear here automatically' },
  'session.collab.swimlaneTitle': { 'zh-CN': '跨代理时间泳道', 'zh-TW': '跨代理時間泳道', en: 'Cross-Agent Swimlane' },
  'session.collab.tasksTitle': { 'zh-CN': '委派任务清单', 'zh-TW': '委派任務清單', en: 'Delegated Tasks' },
  'session.collab.receiptsTitle': { 'zh-CN': '交互回执检查器', 'zh-TW': '互動回執檢查器', en: 'Interaction Receipt Inspector' },
  'session.collab.receiptDetailEmpty': { 'zh-CN': '点击左侧交互回执查看完整委派与返回内容', 'zh-TW': '點擊左側互動回執檢視完整委派與回傳內容', en: 'Select a receipt on the left to inspect full details' },
  'session.collab.taskInProgress': { 'zh-CN': '进行中', 'zh-TW': '進行中', en: 'In progress' },
  'session.collab.taskPending': { 'zh-CN': '待处理', 'zh-TW': '待處理', en: 'Pending' },
  'session.collab.taskCompleted': { 'zh-CN': '已完成', 'zh-TW': '已完成', en: 'Completed' },

  'session.kpi.inputs': { 'zh-CN': '用户输入', 'zh-TW': '使用者輸入', en: 'User Inputs' },
  'session.kpi.files': { 'zh-CN': '文件操作', 'zh-TW': '檔案操作', en: 'Files' },
  'session.kpi.tools': { 'zh-CN': '工具调用', 'zh-TW': '工具呼叫', en: 'Tool Calls' },
  'session.kpi.commands': { 'zh-CN': '终端命令', 'zh-TW': '終端命令', en: 'Commands' },
  'session.kpi.events': { 'zh-CN': '异动事件', 'zh-TW': '異動事件', en: 'Events' },
  'session.kpi.subagents': { 'zh-CN': '子代理', 'zh-TW': '子代理', en: 'Subagents' },

  'session.radar.filterAll': { 'zh-CN': '全部', 'zh-TW': '全部', en: 'All' },
  'session.radar.filterRead': { 'zh-CN': '读', 'zh-TW': '讀', en: 'Read' },
  'session.radar.filterWrite': { 'zh-CN': '写', 'zh-TW': '寫', en: 'Write' },
  'session.radar.filterSearch': { 'zh-CN': '搜', 'zh-TW': '搜', en: 'Search' },
  'session.radar.filterImage': { 'zh-CN': '图', 'zh-TW': '圖', en: 'Image' },
  'session.radar.searchPh': { 'zh-CN': '按文件路径或名称检索…', 'zh-TW': '依檔案路徑或名稱檢索…', en: 'Search file path or name…' },
  'session.radar.empty': { 'zh-CN': '当前会话暂无文件读写或检索记录', 'zh-TW': '目前工作階段暫無檔案讀寫或檢索紀錄', en: 'No file activity recorded yet' },

  'session.cmdAudit.totalLabel': { 'zh-CN': '执行总计', 'zh-TW': '執行總計', en: 'Total Runs' },
  'session.cmdAudit.failedLabel': { 'zh-CN': '非零退出', 'zh-TW': '非零退出', en: 'Non-zero Exit' },
  'session.cmdAudit.slowLabel': { 'zh-CN': '慢命令', 'zh-TW': '慢命令', en: 'Slow' },
  'session.cmdAudit.bgLabel': { 'zh-CN': '后台命令', 'zh-TW': '背景命令', en: 'Background' },
  'session.cmdAudit.programsTitle': { 'zh-CN': '程序频次分布 · 点击过滤', 'zh-TW': '程式頻次分佈 · 點擊過濾', en: 'Top Programs · Click to Filter' },
  'session.cmdAudit.clearFilter': { 'zh-CN': '清除筛选', 'zh-TW': '清除篩選', en: 'Clear' },
  'session.cmdAudit.searchPh': { 'zh-CN': '筛选命令、参数或程序名…', 'zh-TW': '篩選命令、參數或程式名…', en: 'Filter command, args or program…' },
  'session.cmdAudit.empty': { 'zh-CN': '当前会话暂无终端或脚本执行记录', 'zh-TW': '目前工作階段暫無終端或腳本執行紀錄', en: 'No terminal commands recorded yet' },

  'tokens.insights.title': { 'zh-CN': '跨会话全局洞察大盘', 'zh-TW': '跨會話全域洞察儀表板', en: 'Cross-Session Insights' },
  'tokens.insights.filteredDate': { 'zh-CN': '已筛选日期 {date}', 'zh-TW': '已篩選日期 {date}', en: 'Filtered Date {date}' },
  'tokens.insights.clearDate': { 'zh-CN': '显示全部日期', 'zh-TW': '顯示全部日期', en: 'Clear Date Filter' },
  'tokens.insights.chart7dTitle': { 'zh-CN': '近 7 天成对 Token 与估算费用', 'zh-TW': '近 7 天成對 Token 與估算費用', en: '7-Day Tokens & Est. Cost' },
  'tokens.insights.topTools': { 'zh-CN': '高频工具榜', 'zh-TW': '高頻工具榜', en: 'Top Tools' },
  'tokens.insights.topCommands': { 'zh-CN': '高频命令榜', 'zh-TW': '高頻命令榜', en: 'Top Commands' },
  'tokens.insights.topSkills': { 'zh-CN': '技能加载榜', 'zh-TW': '技能載入榜', en: 'Top Skills' },
  'tokens.insights.archivesTitle': { 'zh-CN': '会话档案卡片流', 'zh-TW': '會話檔案卡片流', en: 'Session Archives' },
  'tokens.insights.searchPh': { 'zh-CN': '搜索会话标题或工作区…', 'zh-TW': '搜尋會話標題或工作區…', en: 'Search session title or workspace…' },
  'tokens.insights.allWorkspaces': { 'zh-CN': '全部工作区', 'zh-TW': '全部工作區', en: 'All Workspaces' },
  'tokens.insights.sortRecent': { 'zh-CN': '按最近活跃', 'zh-TW': '依最近活躍', en: 'Most Recent' },
  'tokens.insights.sortTokens': { 'zh-CN': '按 Token 最多', 'zh-TW': '依 Token 最多', en: 'Most Tokens' },
  'tokens.insights.sortCost': { 'zh-CN': '按估算花费', 'zh-TW': '依估算花費', en: 'Highest Est. Cost' },
  'tokens.insights.empty': { 'zh-CN': '当前筛选条件下暂无归档洞察记录', 'zh-TW': '目前篩選條件下暫無歸檔洞察紀錄', en: 'No matching session archives found' },

  'hostSettings.navLabel': { 'zh-CN': 'Context Viewer', 'zh-TW': 'Context Viewer', en: 'Context Viewer' },
  'hostSettings.subtitle': { 'zh-CN': '按功能分类浏览插件设置，或通过左侧搜索框直达任意开关与参数', 'zh-TW': '依功能分類瀏覽外掛設定，或透過左側搜尋框直達任意開關與參數', en: 'Browse plugin settings by category, or use the left search bar to jump to any control' },
  'hostSettings.btn.accounts': { 'zh-CN': '账号与自动切号', 'zh-TW': '帳號與自動切號', en: 'Accounts & Switch' },
  'hostSettings.btn.quota': { 'zh-CN': '模型额度看板', 'zh-TW': '模型額度看板', en: 'Model Quota' },
  'hostSettings.btn.tokens': { 'zh-CN': '已记录用量', 'zh-TW': '已記錄用量', en: 'Recorded Usage' },
  'hostSettings.btn.settings': { 'zh-CN': '插件完整配置', 'zh-TW': '外掛完整設定', en: 'Full Settings' },
  'hostSettings.sec.version': { 'zh-CN': '运行版本与在线更新', 'zh-TW': '執行版本與線上更新', en: 'Runtime Versions & Online Update' },
  'hostSettings.lbl.frontend': { 'zh-CN': '当前界面版本', 'zh-TW': '目前介面版本', en: 'Frontend Version' },
  'hostSettings.lbl.backend': { 'zh-CN': '实际运行后台', 'zh-TW': '實際執行後台', en: 'Running Backend' },
  'hostSettings.lbl.bridge': { 'zh-CN': '通信桥接通道', 'zh-TW': '通訊橋接通道', en: 'Bridge Channel' },
  'hostSettings.lbl.target': { 'zh-CN': '目标版本', 'zh-TW': '目標版本', en: 'Target Version' },
  'hostSettings.notDetected': { 'zh-CN': '未核实到版本号', 'zh-TW': '未核實到版本號', en: 'Version Unverified' },
  'hostSettings.sourceUnknown': { 'zh-CN': '未连接', 'zh-TW': '未連線', en: 'Disconnected' },
  'hostSettings.versionMismatchShort': { 'zh-CN': '前后台版本未对齐', 'zh-TW': '前後台版本未對齊', en: 'Version Mismatch' },
  'hostSettings.beta.label': { 'zh-CN': '接收测试版更新推送', 'zh-TW': '接收測試版更新推送', en: 'Include Beta Releases' },
  'hostSettings.beta.desc': { 'zh-CN': '与插件配置同步生效. 开启后可检测并升级至 beta 预发布版本.', 'zh-TW': '與外掛設定同步生效. 開啟後可檢測並升級至 beta 預發布版本.', en: 'Synced with plugin settings. Checks and applies beta pre-releases when enabled.' },
  'hostSettings.btn.check': { 'zh-CN': '检查更新', 'zh-TW': '檢查更新', en: 'Check for Updates' },
  'hostSettings.btn.verify': { 'zh-CN': '核验前后台版本', 'zh-TW': '核驗前後台版本', en: 'Verify Runtime' },
  'hostSettings.sec.prefs': { 'zh-CN': '常用交互设置', 'zh-TW': '常用互動設定', en: 'Common Preferences' },
  'hostSettings.sec.diag': { 'zh-CN': '连接与诊断摘要', 'zh-TW': '連線與診斷摘要', en: 'Connection & Diagnostics' },
  'hostSettings.btn.copyDiag': { 'zh-CN': '复制诊断信息', 'zh-TW': '複製診斷資訊', en: 'Copy Diagnostics' },
  'hostSettings.btn.copiedDiag': { 'zh-CN': '已复制诊断', 'zh-TW': '已複製診斷', en: 'Copied' },
  'hostSettings.stage.idle': { 'zh-CN': '待检查', 'zh-TW': '待檢查', en: 'Not Checked' },
  'hostSettings.stage.latest': { 'zh-CN': '已是最新', 'zh-TW': '已是最新', en: 'Up to Date' },
  'hostSettings.stage.checking': { 'zh-CN': '检查中', 'zh-TW': '檢查中', en: 'Checking' },
  'hostSettings.stage.available': { 'zh-CN': '发现新版', 'zh-TW': '發現新版', en: 'Update Available' },
  'hostSettings.stage.downloading': { 'zh-CN': '下载校验中', 'zh-TW': '下載校驗中', en: 'Downloading' },
  'hostSettings.stage.downloaded': { 'zh-CN': '已下载', 'zh-TW': '已下載', en: 'Downloaded' },
  'hostSettings.stage.pendingRestart': { 'zh-CN': '待重启', 'zh-TW': '待重啟', en: 'Pending Restart' },
  'hostSettings.stage.active': { 'zh-CN': '新版已生效', 'zh-TW': '新版已生效', en: 'Active' },
  'hostSettings.stage.error': { 'zh-CN': '更新失败', 'zh-TW': '更新失敗', en: 'Error' },
  'hostSettings.stage.unavailable': { 'zh-CN': '更新不可用', 'zh-TW': '更新不可用', en: 'Unavailable' },
  'hostSettings.stage.idleHint': { 'zh-CN': '点击检查更新以向 GitHub Releases 核对最新正式版或测试版.', 'zh-TW': '點擊檢查更新以向 GitHub Releases 核對最新正式版或測試版.', en: 'Click Check for Updates to query latest release info.' },
  'hostSettings.diag.route': { 'zh-CN': '当前会话', 'zh-TW': '目前會話', en: 'Active Route' },
  'hostSettings.diag.latency': { 'zh-CN': '最近额度耗时', 'zh-TW': '最近額度耗時', en: 'Last Quota Latency' },
  'hostSettings.diag.mismatch': { 'zh-CN': '版本差异', 'zh-TW': '版本差異', en: 'Version Mismatch' },
  'hostSettings.diag.yes': { 'zh-CN': '存在差异', 'zh-TW': '存在差異', en: 'Yes' },
  'hostSettings.diag.no': { 'zh-CN': '已对齐', 'zh-TW': '已對齊', en: 'Aligned' },
  'hostSettings.diag.lastErr': { 'zh-CN': '最近错误', 'zh-TW': '最近錯誤', en: 'Last Error' },
  'composer.runtime.clickHint': { 'zh-CN': '点击查看实时请求与用量', 'zh-TW': '點擊檢視即時請求與用量', en: 'Click for live requests & usage' },
  'ns.settings.aria': { 'zh-CN': 'Context Viewer 设置', 'zh-TW': 'Context Viewer 設定', en: 'Context Viewer Settings' },
  'ns.cat.back': { 'zh-CN': '返回 Context Viewer', 'zh-TW': '返回 Context Viewer', en: 'Back to Context Viewer' },
  'ns.cat.itemCount': { 'zh-CN': '{count} 项设置', 'zh-TW': '{count} 項設定', en: '{count} settings' },
  'ns.cat.openIndependent': { 'zh-CN': '独立页', 'zh-TW': '獨立頁', en: 'Dedicated page' },
  'ns.cat.appearance.title': { 'zh-CN': '外观与语言', 'zh-TW': '外觀與語言', en: 'Appearance & Language' },
  'ns.cat.appearance.desc': { 'zh-CN': '客户端与插件主题、CLI 图标颜色、自定义指标色值、界面语言与品牌文字', 'zh-TW': '用戶端與外掛主題、CLI 圖示顏色、自訂指標色值、介面語言與品牌文字', en: 'Theme sync, CLI icon color, custom metric colors, client/plugin language and brand text' },
  'ns.cat.topbar.title': { 'zh-CN': '顶栏与胶囊', 'zh-TW': '頂欄與膠囊', en: 'Top Bar & Capsule' },
  'ns.cat.topbar.desc': { 'zh-CN': '主窗五槽位胶囊、右上角用量呈现、读数字号、顶栏径向展开与悬浮圆环', 'zh-TW': '主視窗五槽位膠囊、右上角用量呈現、讀數字級、頂欄徑向展開與懸浮圓環', en: '5-slot capsule, top-right usage style, metric font size, topbar radial and floating orb' },
  'ns.cat.session.title': { 'zh-CN': '会话与面板', 'zh-TW': '會話與面板', en: 'Session & Panels' },
  'ns.cat.session.desc': { 'zh-CN': '会话内检视视图、个人用量主页、状态胶囊、面板停靠位置、辅助栏快捷键与下一句预测', 'zh-TW': '工作階段檢視頁籤、個人用量主頁、狀態膠囊、面板停靠位置、輔助欄快捷鍵與下一句預測', en: 'In-session telemetry views, token profile home, status pill, dock position, layout shortcut and next-prompt' },
  'ns.cat.bottombar.title': { 'zh-CN': '底栏与回复统计', 'zh-TW': '底欄與回覆統計', en: 'Bottom Bar & Reply Stats' },
  'ns.cat.bottombar.desc': { 'zh-CN': '底栏状态条、底栏径向展开、对齐方式、每轮回复尾标、速率口径、字号与对比度', 'zh-TW': '底欄狀態列、底欄徑向展開、對齊方式、每輪回覆尾標、速率口徑、字級與對比度', en: 'Composer status bar, alignment, radial menu, turn footer, speed metric, scale and contrast' },
  'ns.cat.accounts.title': { 'zh-CN': '账号与额度', 'zh-TW': '帳號與額度', en: 'Accounts & Quota' },
  'ns.cat.accounts.desc': { 'zh-CN': '自动查询额度与间隔、每轮额度统计与看板直达', 'zh-TW': '自動查詢額度與間隔、每輪額度統計與看板直達', en: 'Auto quota refresh, interval, per-turn stats and board shortcuts' },
  'ns.cat.models.title': { 'zh-CN': '模型设置', 'zh-TW': '模型設定', en: 'Model Settings' },
  'ns.cat.models.desc': { 'zh-CN': '统一或分模型上下文上限、预设档位、能力参考与底座动态解锁状态', 'zh-TW': '統一或分模型上下文上限、預設檔位、能力參考與底座動態解鎖狀態', en: 'Global or per-model context limits, preset tiers, capability reference and dynamic unlock status' },
  'ns.cat.compaction.title': { 'zh-CN': '压缩与回答规则', 'zh-TW': '壓縮與回答規則', en: 'Compaction & Rules' },
  'ns.cat.compaction.desc': { 'zh-CN': '压缩后恢复、阈值自动发送压缩、Auto 智能审批护栏、提示词档位与中文会话标题', 'zh-TW': '壓縮後恢復、閾值自動發送壓縮、Auto 智慧審批護欄、提示詞檔位與中文工作階段標題', en: 'Post-compact rehydrate, auto-compact threshold, Auto Guard, prompt tier and Chinese chat titles' },
  'ns.cat.glow.title': { 'zh-CN': '输入框流光', 'zh-TW': '輸入框流光', en: 'Composer Glow' },
  'ns.cat.glow.desc': { 'zh-CN': '聊天输入框边缘四色流光、样式、触发时机、流动速度、色彩预设与高级光学参数', 'zh-TW': '聊天輸入框邊緣四色流光、樣式、觸發時機、流動速度、色彩預設與進階光學參數', en: 'Four-color composer border glow, style, trigger, flow speed, presets and optical tuning' },
  'ns.cat.network.title': { 'zh-CN': '网络与代理', 'zh-TW': '網路與代理', en: 'Network & Proxy' },
  'ns.cat.network.desc': { 'zh-CN': '本地免 TUN 代理开关、代理地址配置与连通性测试', 'zh-TW': '本機免 TUN 代理開關、代理位址設定與連通性測試', en: 'No-TUN local proxy toggle, endpoint address and connection test' },
  'ns.cat.updates.title': { 'zh-CN': '更新、恢复与诊断', 'zh-TW': '更新、恢復與診斷', en: 'Updates, Recovery & Diagnostics' },
  'ns.cat.updates.desc': { 'zh-CN': '版本与在线更新、自动检查、测试版通道、安装路径、自动恢复、诊断导出与清理缓存', 'zh-TW': '版本與線上更新、自動檢查、測試版通道、安裝路徑、自動恢復、診斷匯出與清理快取', en: 'Versions, updates, beta channel, install path, auto-recovery, diagnostics and cache' },
  'ns.liteMode.title': { 'zh-CN': '轻量省内存模式（关闭动效）', 'zh-TW': '輕量省記憶體模式（關閉動效）', en: 'Lite Low-Memory Mode (Disable Motion & Blur)' },
  'ns.liteMode.desc': { 'zh-CN': '一键停用动态光学背景、输入框流光、打字粒子光束与全局毛玻璃合成层，并收紧后台快照缓存，显著降低 16GB 及核显设备内存占用与界面切换掉帧', 'zh-TW': '一鍵停用動態光學背景、輸入框流光、打字粒子光束與全域毛玻璃合成層，並收緊背景快照快取，顯著降低 16GB 及內顯裝置記憶體佔用與介面切換掉幀', en: 'Turn off dynamic optical background, composer glow, typing particle beams and backdrop blur layers while tightening snapshot caches to lower RAM usage and eliminate view-switch frame drops' },
  'ns.liteMode.badge': { 'zh-CN': '省内存 · 稳帧', 'zh-TW': '省記憶體 · 穩幀', en: 'Low RAM · Smooth FPS' },
  'ns.liteMode.activeHint': { 'zh-CN': '轻量省内存模式已启用：高开销画布动效与毛玻璃合成层已休眠释放', 'zh-TW': '輕量省記憶體模式已啟用：高開銷畫布動效與毛玻璃合成層已休眠釋放', en: 'Lite low-memory mode active: canvas effects and backdrop blur layers are suspended' },
  'ns.liteMode.pausedByLite': { 'zh-CN': '已由轻量省内存模式暂停（关闭轻量模式后自动恢复原有偏好）', 'zh-TW': '已由輕量省記憶體模式暫停（關閉輕量模式後自動恢復原有偏好）', en: 'Paused by Lite Low-Memory Mode (restores your saved preference when turned off)' },
  'ns.liteMode.toastOn': { 'zh-CN': '已开启轻量省内存模式：动效与毛玻璃层已释放', 'zh-TW': '已開啟輕量省記憶體模式：動效與毛玻璃層已釋放', en: 'Lite Low-Memory Mode enabled: motion effects and blur layers released' },
  'ns.liteMode.toastOff': { 'zh-CN': '已关闭轻量省内存模式：已恢复常规视觉效果', 'zh-TW': '已關閉輕量省記憶體模式：已恢復常規視覺效果', en: 'Lite Low-Memory Mode disabled: standard visual effects restored' },
  'ns.cat.performance.liteKeywords': { 'zh-CN': '轻量模式 省内存 低内存 卡顿 掉帧 关闭动效 精简版 毛玻璃 核显', 'zh-TW': '輕量模式 省記憶體 低記憶體 卡頓 掉幀 關閉動效 精簡版 毛玻璃 內顯', en: 'lite mode low memory ram lag stutter frame drop disable animation motion blur integrated gpu' },
  'ns.capsuleFontSize.title': { 'zh-CN': '五槽位胶囊读数字号', 'zh-TW': '五槽位膠囊讀數字級', en: '5-slot capsule metric font size' },
  'ns.capsuleFontSize.desc': { 'zh-CN': '独立调节五槽位胶囊中生成速度 tok/s 与首字等待时间 TTFT 的实际像素字号，范围 8 至 14px，保留图标在上与数字在下，不影响底栏与回复尾标', 'zh-TW': '獨立調節五槽位膠囊中生成速度 tok/s 與首字等待時間 TTFT 的實際像素字級，範圍 8 至 14px，保留圖示在上與數字在下，不影響底欄與回覆尾標', en: 'Adjust pixel font size from 8 to 14px for tok/s speed and TTFT inside the 5-slot capsule without affecting bottom bar or reply footers' },
  'ns.billingRegion.onlyTitle': { 'zh-CN': '账单地区', 'zh-TW': '帳單地區', en: 'Billing Region' },
  'ns.displayCurrency.onlyTitle': { 'zh-CN': '显示货币', 'zh-TW': '顯示貨幣', en: 'Display Currency' },
  'ns.path.hostSidebarAccounts': { 'zh-CN': '设置 › 账号与额度', 'zh-TW': '設定 › 帳號與額度', en: 'Settings › Accounts & Quota' },
  'ns.path.profileBilling': { 'zh-CN': '个人 Token 用量主页 › 套餐价格', 'zh-TW': '個人 Token 用量主頁 › 方案價格', en: 'Usage Profile › Plan Price' },
  'usageBilling.title': { 'zh-CN': '使用情况和计费', 'zh-TW': '使用情況和計費', en: 'Usage and billing' },
  'usageBilling.subtitle': { 'zh-CN': '跟踪你的使用情况并查看限额', 'zh-TW': '追蹤使用情況並查看限額', en: 'Track your usage and check limits' },
  'usageBilling.account': { 'zh-CN': '当前账号', 'zh-TW': '目前帳戶', en: 'Current account' },
  'usageBilling.overview': { 'zh-CN': '概览', 'zh-TW': '概覽', en: 'Overview' },
  'usageBilling.analytics': { 'zh-CN': '分析', 'zh-TW': '分析', en: 'Analytics' },
  'usageBilling.shared': { 'zh-CN': 'Antigravity 全部入口共用同一用量账本', 'zh-TW': 'Antigravity 所有入口共用同一用量帳本', en: 'All Antigravity interfaces share one usage ledger' },
  'usageBilling.detail': { 'zh-CN': '本机统一记录桌面应用、CLI 和子代理的消耗并跟踪套餐额度', 'zh-TW': '本機統一記錄桌面應用程式、CLI 和子代理的消耗及方案額度', en: 'Track desktop, CLI and subagent usage and plan limits locally' },
  'usageBilling.refresh': { 'zh-CN': '刷新配额', 'zh-TW': '重新整理配額', en: 'Refresh quota' },
  'usageBilling.sync': { 'zh-CN': '同步时间', 'zh-TW': '同步時間', en: 'Last sync' },
  'usageBilling.plan': { 'zh-CN': '当前套餐', 'zh-TW': '目前方案', en: 'Current plan' },
  'usageBilling.view': { 'zh-CN': '查看套餐', 'zh-TW': '查看方案', en: 'View plan' },
  'usageBilling.month': { 'zh-CN': '每月', 'zh-TW': '每月', en: 'Monthly' },
  'usageBilling.value': { 'zh-CN': '近 30 天等效 API 价值', 'zh-TW': '近 30 天等值 API 費用', en: '30-day API equivalent' },
  'usageBilling.ratio': { 'zh-CN': '回本倍数', 'zh-TW': '回本倍數', en: 'Value / price' },
  'usageBilling.limits': { 'zh-CN': '套餐限额', 'zh-TW': '方案限額', en: 'Plan limits' },
  'usageBilling.five': { 'zh-CN': '5 小时限额', 'zh-TW': '5 小時限額', en: '5-hour limit' },
  'usageBilling.week': { 'zh-CN': '每周限额', 'zh-TW': '每週限額', en: 'Weekly limit' },
  'usageBilling.remaining': { 'zh-CN': '剩余', 'zh-TW': '剩餘', en: 'Remaining' },
  'usageBilling.used': { 'zh-CN': '已用', 'zh-TW': '已用', en: 'Used' },
  'usageBilling.next': { 'zh-CN': '距离重置', 'zh-TW': '距離重設', en: 'Resets in' },
  'usageBilling.last': { 'zh-CN': '上次重置', 'zh-TW': '上次重設', en: 'Last reset' },
  'usageBilling.today': { 'zh-CN': '今日', 'zh-TW': '今天', en: 'Today' },
  'usageBilling.pool': { 'zh-CN': '企业共享池', 'zh-TW': '企業共用集區', en: 'Shared enterprise pool' },
  'usageBilling.trend': { 'zh-CN': '最近的套餐用量', 'zh-TW': '最近的方案用量', en: 'Recent plan usage' },
  'usageBilling.now': { 'zh-CN': '现在', 'zh-TW': '現在', en: 'Now' },
  'usageBilling.history': { 'zh-CN': '重置历史记录', 'zh-TW': '重設記錄', en: 'Reset history' },
  'usageBilling.upcoming': { 'zh-CN': '即将重置', 'zh-TW': '即將重設', en: 'Upcoming' },
  'usageBilling.past': { 'zh-CN': '过去 30 天', 'zh-TW': '過去 30 天', en: 'Past 30 days' },
  'usageBilling.estimate': { 'zh-CN': '推算', 'zh-TW': '推算', en: 'Estimated' },
  'usageBilling.more': { 'zh-CN': '显示更多', 'zh-TW': '顯示更多', en: 'Show more' },
  'usageBilling.less': { 'zh-CN': '收起', 'zh-TW': '收合', en: 'Show less' },
  'usageBilling.low': { 'zh-CN': '限额低于 15% 时状态栏预警提示', 'zh-TW': '額度低於 15% 時在狀態列警示', en: 'Warn in the status bar below 15%' },
  'usageBilling.full': { 'zh-CN': '额度重置恢复满血时显示提醒标记', 'zh-TW': '額度重設至全滿時顯示提醒標記', en: 'Show a badge when quota resets to full' },
  'usageBilling.usage': { 'zh-CN': '用量历史记录', 'zh-TW': '用量歷程', en: 'Usage history' },
  'usageBilling.days7': { 'zh-CN': '7 天', 'zh-TW': '7 天', en: '7 days' },
  'usageBilling.days30': { 'zh-CN': '30 天', 'zh-TW': '30 天', en: '30 days' },
  'usageBilling.source': { 'zh-CN': '按界面', 'zh-TW': '依介面', en: 'By interface' },
  'usageBilling.model': { 'zh-CN': '按模型', 'zh-TW': '依模型', en: 'By model' },
  'usageBilling.effort': { 'zh-CN': '按思考强度', 'zh-TW': '依思考強度', en: 'By reasoning effort' },
  'usageBilling.parts': { 'zh-CN': '按 Token 构成', 'zh-TW': '依 Token 組成', en: 'By token type' },
  'usageBilling.desktop': { 'zh-CN': '桌面应用', 'zh-TW': '桌面應用程式', en: 'Desktop' },
  'usageBilling.agent': { 'zh-CN': '子代理 / 扩展', 'zh-TW': '子代理 / 擴充功能', en: 'Subagents / extensions' },
  'usageBilling.other': { 'zh-CN': '其他', 'zh-TW': '其他', en: 'Other' },
  'usageBilling.standard': { 'zh-CN': '标准 / 无', 'zh-TW': '標準 / 無', en: 'Standard / none' },
  'usageBilling.cache': { 'zh-CN': '缓存读取', 'zh-TW': '快取讀取', en: 'Cache reads' },
  'usageBilling.input': { 'zh-CN': '新增输入', 'zh-TW': '新增輸入', en: 'New input' },
  'usageBilling.output': { 'zh-CN': '模型输出与思考', 'zh-TW': '模型輸出與思考', en: 'Output and reasoning' },
  'usageBilling.tokens': { 'zh-CN': 'Token 用量', 'zh-TW': 'Token 用量', en: 'Tokens' },
  'usageBilling.cost': { 'zh-CN': '等效花费 ($)', 'zh-TW': '等值費用 ($)', en: 'Equivalent cost ($)' },
  'usageBilling.requests': { 'zh-CN': '请求轮次', 'zh-TW': '請求次數', en: 'Requests' },
  'usageBilling.prev': { 'zh-CN': '上一周期', 'zh-TW': '上一週期', en: 'Previous period' },
  'usageBilling.forward': { 'zh-CN': '下一周期', 'zh-TW': '下一週期', en: 'Next period' },
  'usageBilling.current': { 'zh-CN': '当前周期', 'zh-TW': '目前週期', en: 'Current period' },
  'usageBilling.total': { 'zh-CN': '总计', 'zh-TW': '總計', en: 'Total' },
  'usageBilling.legend': { 'zh-CN': '单击显示或隐藏，双击单独查看或恢复全部', 'zh-TW': '按一下顯示或隱藏，按兩下單獨查看或還原全部', en: 'Click to toggle, double-click to isolate or restore all' },
  'usageBilling.cycles': { 'zh-CN': '周期限额消耗记录', 'zh-TW': '週期限額用量記錄', en: 'Usage by reset period' },
  'usageBilling.ranking': { 'zh-CN': '聊天用量排行', 'zh-TW': '聊天用量排行', en: 'Top chats' },
  'usageBilling.rankHint': { 'zh-CN': '按近 30 天累计消耗排行的本地活跃会话（含桌面应用与 CLI）', 'zh-TW': '依近 30 天累計用量排序的本機對話（含桌面應用程式與 CLI）', en: 'Local desktop and CLI chats ranked by usage over the last 30 days' },
  'usageBilling.untitled': { 'zh-CN': '未命名会话', 'zh-TW': '未命名對話', en: 'Untitled chat' },
  'usageBilling.empty': { 'zh-CN': '暂无可用记录', 'zh-TW': '尚無可用記錄', en: 'No records available' },
  'usageBilling.export': { 'zh-CN': '导出当前会话 Markdown / HTML / PDF', 'zh-TW': '匯出目前對話 Markdown / HTML / PDF', en: 'Export current chat as Markdown / HTML / PDF' },
  'usageBilling.error': { 'zh-CN': '刷新失败，请重试', 'zh-TW': '重新整理失敗，請重試', en: 'Refresh failed. Try again' },
  'usageBilling.dayShare': { 'zh-CN': '当日占比', 'zh-TW': '當日占比', en: 'Daily share' },
  'usageBilling.periodShare': { 'zh-CN': '周期占比', 'zh-TW': '週期占比', en: 'Period share' },
  'usageBilling.high': { 'zh-CN': '高', 'zh-TW': '高', en: 'High' },
  'usageBilling.xhigh': { 'zh-CN': '超高', 'zh-TW': '超高', en: 'Extra high' },
  'usageBilling.medium': { 'zh-CN': '中', 'zh-TW': '中', en: 'Medium' },
  'usageBilling.light': { 'zh-CN': '轻量', 'zh-TW': '輕量', en: 'Low' },
  'usageBilling.fiveShort': { 'zh-CN': '5 小时', 'zh-TW': '5 小時', en: '5-hour' },
  'usageBilling.weekShort': { 'zh-CN': '每周', 'zh-TW': '每週', en: 'Weekly' },
  'usageBilling.trendSub': { 'zh-CN': '使用活动对额度的消耗情况', 'zh-TW': '使用活動對額度的消耗情況', en: 'How your activity draws down your allowance' },
  'usageBilling.historyThrough': { 'zh-CN': '截至 {time} 的历史记录', 'zh-TW': '截至 {time} 的歷史記錄', en: 'History through {time}' },
  'usageBilling.resetMark': { 'zh-CN': '重置', 'zh-TW': '重設', en: 'Reset' },
  'usageBilling.resetsIn': { 'zh-CN': '{time}后重置', 'zh-TW': '{time}後重設', en: 'Resets in {time}' },
  'usageBilling.poolPick': { 'zh-CN': '额度池', 'zh-TW': '額度集區', en: 'Quota pool' },
  'usageBilling.usageSub': { 'zh-CN': '查看套餐用量和额度的使用情况', 'zh-TW': '查看方案用量與額度的使用情況', en: 'See how plan usage and quota were consumed' },
  'usageBilling.exportMenu': { 'zh-CN': '导出', 'zh-TW': '匯出', en: 'Export' },
  'usageBilling.exportCsv': { 'zh-CN': '导出 CSV', 'zh-TW': '匯出 CSV', en: 'Export CSV' },
  'usageBilling.exportJson': { 'zh-CN': '导出 JSON', 'zh-TW': '匯出 JSON', en: 'Export JSON' },
  'usageBilling.exportOk': { 'zh-CN': '已导出 {n} 行用量记录（{format}）', 'zh-TW': '已匯出 {n} 筆用量記錄（{format}）', en: 'Exported {n} rows ({format})' },
  'usageBilling.exportEmpty': { 'zh-CN': '当前时间范围内暂无可导出的用量数据', 'zh-TW': '目前時間範圍內暫無可匯出的用量資料', en: 'No usage data in the active range' },
  'usageBilling.exportFail': { 'zh-CN': '导出失败：{err}', 'zh-TW': '匯出失敗：{err}', en: 'Export failed: {err}' },
  'usageBilling.feature': { 'zh-CN': '按功能', 'zh-TW': '依功能', en: 'By feature' },
  'usageBilling.trigger': { 'zh-CN': '按轮次发起方式', 'zh-TW': '依輪次發起方式', en: 'By turn start' },
  'usageBilling.f_chat': { 'zh-CN': '聊天', 'zh-TW': '聊天', en: 'Chat' },
  'usageBilling.f_subagent': { 'zh-CN': '子智能体', 'zh-TW': '子智慧體', en: 'Subagents' },
  'usageBilling.f_memory': { 'zh-CN': '记忆与上下文', 'zh-TW': '記憶與上下文', en: 'Memory and context' },
  'usageBilling.f_suggest': { 'zh-CN': '主动建议', 'zh-TW': '主動建議', en: 'Proactive suggestions' },
  'usageBilling.f_terminal': { 'zh-CN': '终端与工作流', 'zh-TW': '終端機與工作流程', en: 'Terminal and workflows' },
  'usageBilling.f_browser': { 'zh-CN': '内置浏览器', 'zh-TW': '內建瀏覽器', en: 'Built-in browser' },
  'usageBilling.t_user': { 'zh-CN': '用户消息', 'zh-TW': '使用者訊息', en: 'User messages' },
  'usageBilling.t_continue': { 'zh-CN': '继续执行的任务', 'zh-TW': '繼續執行的任務', en: 'Continued tasks' },
  'usageBilling.t_memory': { 'zh-CN': '记忆更新', 'zh-TW': '記憶更新', en: 'Memory updates' },
  'usageBilling.t_suggest': { 'zh-CN': '主动建议', 'zh-TW': '主動建議', en: 'Proactive suggestions' },
  'usageBilling.metric': { 'zh-CN': '指标', 'zh-TW': '指標', en: 'Metric' },
  'usageBilling.groupBy': { 'zh-CN': '分组方式', 'zh-TW': '分組方式', en: 'Group by' },
  'usageBilling.rankSub': { 'zh-CN': '比较每个聊天的套餐和额度用量', 'zh-TW': '比較每個聊天的方案與額度用量', en: 'Compare each chat’s plan and quota usage' },
  'usageBilling.chat': { 'zh-CN': '聊天', 'zh-TW': '聊天', en: 'Chat' },
  'usageBilling.ofFive': { 'zh-CN': '占 5 小时限额的 %', 'zh-TW': '占 5 小時限額的 %', en: '% of 5-hour limit' },
  'usageBilling.ofWeek': { 'zh-CN': '占每周限额的 %', 'zh-TW': '占每週限額的 %', en: '% of weekly limit' },
  'usageBilling.spent': { 'zh-CN': '已用额度', 'zh-TW': '已用額度', en: 'Usage spent' },
  'usageBilling.models': { 'zh-CN': '模型', 'zh-TW': '模型', en: 'Models' },
  'usageBilling.reasoning': { 'zh-CN': '强度', 'zh-TW': '強度', en: 'Reasoning' },
  'usageBilling.speed': { 'zh-CN': '速度', 'zh-TW': '速度', en: 'Speed' },
  'usageBilling.fast': { 'zh-CN': '极速', 'zh-TW': '極速', en: 'Fast' },
  'usageBilling.stdSpeed': { 'zh-CN': '标准', 'zh-TW': '標準', en: 'Standard' },
  'usageBilling.openChat': { 'zh-CN': '打开聊天', 'zh-TW': '開啟聊天', en: 'Open chat' },
  'usageBilling.limitHistory': { 'zh-CN': '套餐用量历史', 'zh-TW': '方案用量歷史', en: 'Plan usage history' },
  'usageBilling.limitHint': { 'zh-CN': '查看每个限额周期被哪些用途消耗. 数值与周期边界由本机记录近似推算', 'zh-TW': '查看每個限額週期被哪些用途消耗. 數值與週期邊界由本機記錄近似推算', en: 'See what used each limit period. Amounts and period boundaries are approximated from local records' },
  'usageBilling.period': { 'zh-CN': '周期', 'zh-TW': '週期', en: 'Period' },
  'usageBilling.pctUsed': { 'zh-CN': '已使用限额百分比', 'zh-TW': '已使用限額百分比', en: '% of limit used' },
  'usageBilling.noBreakdown': { 'zh-CN': '此细分暂无使用量可显示', 'zh-TW': '此細分暫無使用量可顯示', en: 'No usage to show for this breakdown' },
  'usageBilling.tools': { 'zh-CN': '工具活动', 'zh-TW': '工具活動', en: 'Tool activity' },
  'usageBilling.toolsSub': { 'zh-CN': '查看一段时间内使用了哪些工具和技能', 'zh-TW': '查看一段時間內使用了哪些工具和技能', en: 'See which tools and skills were used over time' },
  'usageBilling.updated': { 'zh-CN': '更新于', 'zh-TW': '更新於', en: 'Updated' },
  'usageBilling.toolCalls': { 'zh-CN': '工具与技能调用', 'zh-TW': '工具與技能呼叫', en: 'Tool and skill calls' },
  'usageBilling.k_file': { 'zh-CN': '文件与代码', 'zh-TW': '檔案與程式碼', en: 'Files and code' },
  'usageBilling.k_terminal': { 'zh-CN': '终端与命令', 'zh-TW': '終端機與命令', en: 'Terminal and commands' },
  'usageBilling.k_browser': { 'zh-CN': '内置浏览器', 'zh-TW': '內建瀏覽器', en: 'Built-in browser' },
  'usageBilling.k_mcp': { 'zh-CN': 'MCP 与技能', 'zh-TW': 'MCP 與技能', en: 'MCP and skills' },
  'usageBilling.messages': { 'zh-CN': '消息', 'zh-TW': '訊息', en: 'Messages' },
  'usageBilling.messagesSub': { 'zh-CN': '跟踪一段时间内发送的消息数量', 'zh-TW': '追蹤一段時間內傳送的訊息數量', en: 'Track the number of messages sent over time' },
  'usageBilling.bySurface': { 'zh-CN': '按使用端', 'zh-TW': '依使用端', en: 'By surface' },
  'usageBilling.desktopEnd': { 'zh-CN': '桌面端', 'zh-TW': '桌面端', en: 'Desktop' },
  'usageBilling.info': { 'zh-CN': '说明', 'zh-TW': '說明', en: 'About' },
  'ns.billing.profileDisabledHint': { 'zh-CN': '个人 Token 用量主页当前已关闭，请先开启后再编辑订阅档位、账单地区和显示货币', 'zh-TW': '個人 Token 用量主頁目前已關閉，請先開啟後再編輯訂閱檔位、帳單地區與顯示貨幣', en: 'Usage Profile is currently disabled. Enable it here first to edit plan tier, billing region, and display currency' },
  'plan.region.autoReset': { 'zh-CN': '自动检测 / 未知', 'zh-TW': '自動偵測 / 未知', en: 'Auto-detect / Unknown' },
  'ns.accountsPage.searchTitle': { 'zh-CN': '搜索已登记账号', 'zh-TW': '搜尋已登記帳號', en: 'Search Registered Accounts' },
  'ns.accountsPage.viewModeTitle': { 'zh-CN': '账号列表与卡片视图切换', 'zh-TW': '帳號清單與卡片檢視切換', en: 'Account List and Card View' },
  'ns.composerGlow.previewTitle': { 'zh-CN': '输入框流光实时预览与测试发送', 'zh-TW': '輸入框流光即時預覽與測試傳送', en: 'Composer Glow Live Preview & Send Test' },
  'ns.group.appearance': { 'zh-CN': '外观与主题', 'zh-TW': '外觀與主題', en: 'Appearance and Theme' },
  'ns.group.topbar': { 'zh-CN': '顶栏', 'zh-TW': '頂欄', en: 'Top Bar' },
  'ns.group.bottombar': { 'zh-CN': '底栏', 'zh-TW': '底欄', en: 'Bottom Bar' },
  'ns.group.floating': { 'zh-CN': '悬浮圆环', 'zh-TW': '懸浮圓環', en: 'Floating Orb' },
  'ns.group.stats': { 'zh-CN': '统计显示', 'zh-TW': '統計顯示', en: 'Stats Display' },
  'ns.group.experimental': { 'zh-CN': '实验功能 · 额外消耗额度', 'zh-TW': '實驗功能 · 額外消耗額度', en: 'Experimental · Extra Quota' },
  'ns.group.bottomAndStats': { 'zh-CN': '底栏与统计显示', 'zh-TW': '底欄與統計顯示', en: 'Composer Bar and Stats' },
  'ns.group.floatingAndExp': { 'zh-CN': '悬浮入口与实验功能', 'zh-TW': '懸浮入口與實驗功能', en: 'Floating Entry and Experiments' },
  'ns.group.interaction': { 'zh-CN': '交互与显示偏好', 'zh-TW': '互動與顯示偏好', en: 'Interaction and Display' },
  'ns.group.accounts': { 'zh-CN': '多账号与阈值自动切号', 'zh-TW': '多帳號與閾值自動切號', en: 'Accounts and Auto-Switch' },
  'ns.group.i18n': { 'zh-CN': '客户端界面语言与品牌', 'zh-TW': '用戶端介面語言與品牌', en: 'Client Language and Brand' },
  'ns.group.enhance': { 'zh-CN': '压缩恢复与回答规则', 'zh-TW': '壓縮恢復與回答規則', en: 'Compaction Recovery and Rules' },
  'ns.group.proxy': { 'zh-CN': '免 TUN 代理与网络', 'zh-TW': '免 TUN 代理與網路', en: 'No-TUN Proxy and Network' },
  'ns.group.billing': { 'zh-CN': '订阅与费用估算', 'zh-TW': '訂閱與費用估算', en: 'Subscription and Cost Estimate' },
  'ns.group.update': { 'zh-CN': '版本更新与宿主路径', 'zh-TW': '版本更新與宿主路徑', en: 'Updates and Host Path' },
  'ns.group.data': { 'zh-CN': '本地数据与诊断', 'zh-TW': '本機資料與診斷', en: 'Local Data and Diagnostics' },
  'ns.topbarMode.title': { 'zh-CN': '顶栏入口形态', 'zh-TW': '頂欄入口形態', en: 'Topbar Entry Mode' },
  'ns.themeMode.title': { 'zh-CN': '插件与客户端主题', 'zh-TW': '外掛與用戶端主題', en: 'Plugin and Client Theme' },
  'ns.themeMode.desc': { 'zh-CN': '选择浅色或深色将同步整个 Antigravity 客户端，选择跟随宿主则还原宿主控制', 'zh-TW': '選擇淺色或深色將同步整個 Antigravity 用戶端，選擇跟隨宿主則還原宿主控制', en: 'Light or dark syncs the entire Antigravity client; Follow Host returns control to host' },
  'ns.themeMode.auto': { 'zh-CN': '跟随宿主', 'zh-TW': '跟隨宿主', en: 'Follow Host' },
  'ns.themeMode.light': { 'zh-CN': '浅色', 'zh-TW': '淺色', en: 'Light' },
  'ns.themeMode.dark': { 'zh-CN': '深色', 'zh-TW': '深色', en: 'Dark' },
  'ns.panelLang.title': { 'zh-CN': '插件面板语言', 'zh-TW': '外掛面板語言', en: 'Plugin Panel Language' },
  'ns.panelLang.desc': { 'zh-CN': '仅控制 Context Viewer 面板与设置语言，不随宿主界面切换', 'zh-TW': '僅控制 Context Viewer 面板與設定語言，不隨宿主介面切換', en: 'Controls Context Viewer panel and settings language independently' },
  'ns.topbarMode.desc': { 'zh-CN': '控制顶栏常驻状态入口的展示形式', 'zh-TW': '控制頂欄常駐狀態入口的展示形式', en: 'Controls how the persistent status entry appears in the top bar' },
  'ns.panelDockMode.title': { 'zh-CN': '面板显示位置', 'zh-TW': '面板顯示位置', en: 'Panel Dock Position' },
  'ns.panelDockMode.desc': { 'zh-CN': '切换详情面板打开时的承载容器', 'zh-TW': '切換詳情面板開啟時的承載容器', en: 'Choose where the detail panel opens' },
  'ns.autoHideTopbarOnDock.title': { 'zh-CN': '辅助栏与独立页展开时自动隐藏顶栏入口', 'zh-TW': '輔助欄與獨立頁展開時自動隱藏頂欄入口', en: 'Auto-hide topbar entry when docked' },
  'ns.autoHideTopbarOnDock.desc': { 'zh-CN': '展开停靠面板时自动收起顶栏冗余入口', 'zh-TW': '展開停靠面板時自動收起頂欄冗餘入口', en: 'Hide redundant topbar entry when the sidebar or page panel opens' },
  'ns.colors.title': { 'zh-CN': '指标与背景颜色自定义', 'zh-TW': '指標與背景顏色自訂', en: 'Custom Metric & Surface Colors' },
  'ns.colors.desc': { 'zh-CN': '自定义面板背景、上下文圆环、速率与 Token 色值', 'zh-TW': '自訂面板背景、上下文圓環、速率與 Token 色值', en: 'Customize panel background, context ring, speed, and token colors' },
  'ns.colors.expand': { 'zh-CN': '展开设置', 'zh-TW': '展開設定', en: 'Customize' },
  'ns.colors.collapse': { 'zh-CN': '收起设置', 'zh-TW': '收起設定', en: 'Collapse' },
  'ns.colors.panelBg': { 'zh-CN': '面板背景', 'zh-TW': '面板背景', en: 'Panel Surface' },
  'ns.radialOrb.desc': { 'zh-CN': '窗口顶层可拖拽悬浮球，点击展开 360° 六瓣花环', 'zh-TW': '視窗頂層可拖曳懸浮球，點擊展開 360° 六瓣花環', en: 'Draggable floating orb that expands into a 360° six-petal ring' },
  'ns.radialTopbar.desc': { 'zh-CN': '点击顶栏上下文圆环原地收缩为正圆并向下展开 180° 扇形', 'zh-TW': '點擊頂欄上下文圓環原地收縮為正圓並向下展開 180° 扇形', en: 'Click the topbar ring to expand a downward 180° radial menu' },
  'ns.radialBottombar.desc': { 'zh-CN': '点击输入框下方上下文入口原地收缩为正圆并向上展开 180° 扇形', 'zh-TW': '點擊輸入框下方上下文入口原地收縮為正圓並向上展開 180° 扇形', en: 'Click the composer ring to expand an upward 180° radial menu' },
  'ns.showComposerBar.title': { 'zh-CN': '底栏状态条', 'zh-TW': '底欄狀態列', en: 'Bottom Status Bar' },
  'ns.showComposerBar.desc': { 'zh-CN': '在输入框底部展示当前上下文、速率、缓存命中与额度摘要', 'zh-TW': '在輸入框底部展示目前上下文、速率、快取命中與額度摘要', en: 'Shows context, speed, cache hit rate, and quota below the input box' },
  'ns.turnFooter.desc': { 'zh-CN': '在助手回复操作栏末尾显示本轮模型、用量与耗时微标', 'zh-TW': '在助手回覆操作欄末尾顯示本輪模型、用量與耗時微標', en: 'Shows per-turn model, token usage, and latency badge in reply actions' },
  'ns.nextPrompt.desc': { 'zh-CN': '默认关闭 · 开启后每轮结束会调用当前账号模型并消耗额外额度，按 Tab 填入草稿', 'zh-TW': '預設關閉 · 開啟後每輪結束會呼叫目前帳號模型並消耗額外額度，按 Tab 填入草稿', en: 'Off by default · queries active model after each turn using quota; press Tab to insert' },
  'ns.autoSwitch.desc': { 'zh-CN': '达阈值后等待当前生成空闲且单窗口时切往备选账号', 'zh-TW': '達閾值後等待目前生成空閒且單視窗時切往備選帳號', en: 'Switches to a candidate account once threshold hits, idle, and single window' },
  'ns.autoSwitch.emptyCands': { 'zh-CN': '暂无可切入的备选账号', 'zh-TW': '暫無可切入的備選帳號', en: 'No candidate accounts available' },
  'ns.autoSwitchPool.desc': { 'zh-CN': '选择触发自动切号监测的模型共享额度池', 'zh-TW': '選擇觸發自動切號監測的模型共用額度池', en: 'Select the shared model pool monitored for auto-switching' },
  'ns.autoSwitchTarget.desc': { 'zh-CN': '可多选 Gemini 或 Claude / GPT 的 5H 与 7D 额度，任一达阈值即切号，候选需全达标', 'zh-TW': '可多選 Gemini 或 Claude / GPT 的 5H 與 7D 額度，任一達閾值即切號，候選需全達標', en: 'Select one or more 5H or 7D targets for Gemini or Claude / GPT; triggers when any hits threshold and picks candidates healthy on all' },
  'ns.autoSwitchAutoRestart.title': { 'zh-CN': '切号后自动重启客户端', 'zh-TW': '切號後自動重啟用戶端', en: 'Auto-restart client after switch' },
  'ns.autoSwitchAutoRestart.desc': { 'zh-CN': '开启后空闲单窗时自动重启生效，关闭后切号仅提示手动重启', 'zh-TW': '開啟後空閒單視窗時自動重啟生效，關閉後切號僅提示手動重啟', en: 'Automatically restarts client when idle in a single window; when off, prompts manual restart' },
  'ns.autoSwitchRule.title': { 'zh-CN': '触发口径与阈值百分比', 'zh-TW': '觸發口徑與閾值百分比', en: 'Trigger Metric & Threshold' },
  'ns.autoSwitchRule.desc': { 'zh-CN': '修改规则后请点击保存切号规则，再拨动总开关', 'zh-TW': '修改規則後請點擊儲存切號規則，再撥動總開關', en: 'Save rule changes before toggling the master switch' },
  'ns.clientLang.title': { 'zh-CN': 'Antigravity 客户端界面语言', 'zh-TW': 'Antigravity 用戶端介面語言', en: 'Antigravity Client Language' },
  'ns.workStepsI18n.title': { 'zh-CN': '实时工作步骤与思考过程汉化', 'zh-TW': '即時工作步驟與思考過程漢化', en: 'Translate Live Work Steps & Thoughts' },
  'ns.workStepsI18n.desc': { 'zh-CN': '将对话中 Thought / Running / Ran 等实时步骤与展开的思考碎碎念自动汉化为中文，并引导新对话直接输出中文步骤，保留文件名与代码原样.', 'zh-TW': '將對話中 Thought / Running / Ran 等即時步驟與展開的思考過程自動漢化為中文，並引導新對話直接輸出中文步驟，保留檔案名稱與程式碼原樣.', en: 'Automatically translates live Thought / Running / Ran steps and expanded thought snippets into Chinese while guiding new chats to output Chinese steps and preserving filenames and code.' },
  'ns.brand.title': { 'zh-CN': '左上角品牌文字显示', 'zh-TW': '左上角品牌文字顯示', en: 'Top-Left Brand Text' },
  'ns.brand.desc': { 'zh-CN': '仅作用于宿主左上角品牌位，不影响插件面板语言', 'zh-TW': '僅作用於宿主左上角品牌位，不影響外掛面板語言', en: 'Applies only to host header brand slot without changing plugin panel language' },
  'ns.rehydrate.desc': { 'zh-CN': '压缩后自动从本地记录把最初要求、最近原话与刚改文件补回给 AI', 'zh-TW': '壓縮後自動從本機紀錄把最初要求、最近原話與剛改檔案補回給 AI', en: 'Restores initial request, recent turns, and edited files from local records after compaction' },
  'ns.enhance.desc': { 'zh-CN': '调整语言服务提示模板档位并支持恢复官方默认', 'zh-TW': '調整語言服務提示範本檔位並支援恢復官方預設', en: 'Tunes language-server prompt tiers with stock restore support' },
  'ns.enhanceTitle.desc': { 'zh-CN': '等长替换会话命名提示词，支持随时恢复英文', 'zh-TW': '等長替換工作階段命名提示詞，支援隨時恢復英文', en: 'Fixed-length slot replacement for chat naming prompt, reversible to English' },
  'ns.enhanceTitle.statePendingApply': { 'zh-CN': '未写入 · 请点上方应用生效', 'zh-TW': '未寫入 · 請點上方套用生效', en: 'Draft · Click Apply above' },
  'ns.enhanceTitle.stateClientUpdated': { 'zh-CN': '宿主已更新 · 待点应用重写入', 'zh-TW': '宿主已更新 · 待點套用重寫入', en: 'Host updated · Reapply needed' },
  'ns.enhanceTitle.stateDiskMismatch': { 'zh-CN': '磁盘未同步 · 待点应用写入', 'zh-TW': '磁碟未同步 · 待點套用寫入', en: 'Out of sync · Click Apply' },
  'ns.enhanceTitle.statePendingRestartLs': { 'zh-CN': '已写入 · 重启语言服务后生效', 'zh-TW': '已寫入 · 重啟語言服務後生效', en: 'Written · Restart LS to activate' },
  'ns.proxyEnabled.title': { 'zh-CN': '启用本地免 TUN 代理', 'zh-TW': '啟用本機免 TUN 代理', en: 'Enable No-TUN Local Proxy' },
  'ns.proxyEnabled.desc': { 'zh-CN': '无需开启系统级虚拟网卡即可接管模型请求', 'zh-TW': '無需開啟系統級虛擬網路卡即可接管模型請求', en: 'Routes model requests through local proxy without system TUN adapter' },
  'ns.proxyUrl.title': { 'zh-CN': '代理地址', 'zh-TW': '代理位址', en: 'Proxy Address' },
  'ns.proxyUrl.desc': { 'zh-CN': '填写本地 HTTP 或 SOCKS5 代理端口', 'zh-TW': '填寫本機 HTTP 或 SOCKS5 代理連接埠', en: 'Local HTTP or SOCKS5 proxy endpoint' },
  'ns.proxy.test': { 'zh-CN': '测试连通性', 'zh-TW': '測試連通性', en: 'Test Connection' },
  'ns.proxyUrl.apply': { 'zh-CN': '应用', 'zh-TW': '套用', en: 'Apply' },
  'ns.proxyResetDirect.title': { 'zh-CN': '关闭代理并恢复直连', 'zh-TW': '關閉代理並恢復直連', en: 'Disable Proxy & Restore Direct' },
  'ns.proxyResetDirect.desc': { 'zh-CN': '关闭免 TUN 代理，并清除插件写入的启动参数与环境变量，不删除你自己的代理设置', 'zh-TW': '關閉免 TUN 代理，並清除外掛寫入的啟動參數與環境變數，不刪除你自己的代理設定', en: 'Turns off the No-TUN proxy and clears launch flags and environment variables written by this plugin without removing your own proxy settings' },
  'ns.proxyResetDirect.btn': { 'zh-CN': '关闭代理并恢复直连', 'zh-TW': '關閉代理並恢復直連', en: 'Disable Proxy & Restore Direct' },
  'ns.planTier.title': { 'zh-CN': '订阅档位', 'zh-TW': '訂閱檔位', en: 'Subscription Plan' },
  'ns.planTier.desc': { 'zh-CN': '用于计算月度额度与单次会话成本参考', 'zh-TW': '用於計算月度額度與單次會話成本參考', en: 'Used for monthly quota and per-session cost reference' },
  'ns.billingRegion.title': { 'zh-CN': '账单地区与显示货币', 'zh-TW': '帳單地區與顯示貨幣', en: 'Billing Region & Display Currency' },
  'ns.billingRegion.desc': { 'zh-CN': '按所选地区参考定价与汇率折算估算金额', 'zh-TW': '依所選地區參考定價與匯率折算估算金額', en: 'Estimates cost using regional reference pricing and exchange rate' },
  'ns.autoCheckUpdate.title': { 'zh-CN': '启动时自动检查更新但不自动安装', 'zh-TW': '啟動時自動檢查更新但不自動安裝', en: 'Auto-check updates on startup' },
  'ns.autoCheckUpdate.desc': { 'zh-CN': '发现新版本时仅在界面内提示', 'zh-TW': '發現新版本時僅在介面內提示', en: 'Notify inside UI only without auto-installing' },
  'ns.updateProxy.title': { 'zh-CN': '更新代理网络', 'zh-TW': '更新代理網路', en: 'Update proxy network' },
  'ns.updateProxy.desc': { 'zh-CN': '控制插件内检查更新与下载资产包时的联网方式，默认自动复用系统或插件代理', 'zh-TW': '控制外掛內檢查更新與下載資產包時的連線方式，預設自動沿用系統或外掛代理', en: 'Choose how in-app update checks and downloads connect; defaults to system or plugin proxy' },
  'ns.updateProxy.modeAuto': { 'zh-CN': '自动（系统 / 插件代理）', 'zh-TW': '自動（系統 / 外掛代理）', en: 'Auto (System / Plugin)' },
  'ns.updateProxy.modeCustom': { 'zh-CN': '自定义代理', 'zh-TW': '自訂代理', en: 'Custom Proxy' },
  'ns.updateProxy.modeDirect': { 'zh-CN': '仅直连', 'zh-TW': '僅直連', en: 'Direct Only' },
  'ns.updateProxy.urlLabel': { 'zh-CN': '自定义代理地址', 'zh-TW': '自訂代理位址', en: 'Custom proxy address' },
  'ns.updateProxy.saved': { 'zh-CN': '更新代理设置已保存', 'zh-TW': '更新代理設定已儲存', en: 'Update proxy setting saved' },
  'ns.updateProxy.invalidUrl': { 'zh-CN': '代理地址格式无效，请填写 http://、https:// 或 socks5:// 地址', 'zh-TW': '代理位址格式無效，請填寫 http://、https:// 或 socks5:// 位址', en: 'Invalid proxy URL. Use http://, https://, or socks5://' },
  'ns.updateProxy.emptyCustom': { 'zh-CN': '请填写自定义代理地址（例如 http://127.0.0.1:7890），或切换为自动/直连模式', 'zh-TW': '請填寫自訂代理位址（例如 http://127.0.0.1:7890），或切換為自動/直連模式', en: 'Enter a custom proxy URL (e.g. http://127.0.0.1:7890) or switch to Auto/Direct' },
  'ns.hostGuard.title': { 'zh-CN': '宿主更新后自动恢复', 'zh-TW': '宿主更新後自動恢復', en: 'Auto-Recover After Host Update' },
  'ns.hostGuard.desc': { 'zh-CN': '开启后常驻监听宿主覆盖并在安全时机自动恢复已启用模块', 'zh-TW': '開啟後常駐監聽宿主覆蓋並在安全時機自動恢復已啟用模組', en: 'Watch for host updates and restore enabled modules safely' },
  'ns.hostGuard.statusReading': { 'zh-CN': '读取中', 'zh-TW': '讀取中', en: 'Reading' },
  'ns.hostGuard.statusEnabled': { 'zh-CN': '已启用', 'zh-TW': '已啟用', en: 'Enabled' },
  'ns.hostGuard.statusDisabled': { 'zh-CN': '未启用', 'zh-TW': '未啟用', en: 'Disabled' },
  'ns.hostGuard.statusWaiting': { 'zh-CN': '等待恢复', 'zh-TW': '等待恢復', en: 'Pending Recovery' },
  'ns.hostGuard.statusBlocked': { 'zh-CN': '已拦截', 'zh-TW': '已攔截', en: 'Blocked' },
  'ns.hostGuard.statusSigned': { 'zh-CN': '签名保护', 'zh-TW': '簽章保護', en: 'Signature Protected' },
  'ns.hostGuard.btnCheck': { 'zh-CN': '刷新状态', 'zh-TW': '重新整理狀態', en: 'Refresh Status' },
  'ns.hostGuard.btnRecover': { 'zh-CN': '立即恢复', 'zh-TW': '立即恢復', en: 'Recover Now' },
  'ns.hostGuard.autostartOn': { 'zh-CN': '自启已注册', 'zh-TW': '自啟已註冊', en: 'Autostart registered' },
  'ns.hostGuard.autostartOff': { 'zh-CN': '自启未注册', 'zh-TW': '自啟未註冊', en: 'Autostart off' },
  'ns.hostGuard.daemonOn': { 'zh-CN': '守护运行中', 'zh-TW': '守護執行中', en: 'Daemon running' },
  'ns.hostGuard.daemonOff': { 'zh-CN': '守护未运行', 'zh-TW': '守護未執行', en: 'Daemon stopped' },
  'ns.hostGuard.toggledOn': { 'zh-CN': '已启用宿主更新自动恢复并注册常驻守护', 'zh-TW': '已啟用宿主更新自動恢復並註冊常駐守護', en: 'Auto-recovery enabled and daemon registered' },
  'ns.hostGuard.toggledOff': { 'zh-CN': '已停用宿主更新自动恢复并清理自启注册', 'zh-TW': '已停用宿主更新自動恢復並清理自啟註冊', en: 'Auto-recovery disabled and autostart removed' },
  'ns.hostGuard.recoveredOk': { 'zh-CN': '已完成宿主覆盖恢复，下次重启客户端生效', 'zh-TW': '已完成宿主覆蓋恢復，下次重啟用戶端生效', en: 'Host recovery complete; restart host to apply' },
  'ns.hostGuard.actionFail': { 'zh-CN': '操作未完成，请检查当前宿主状态', 'zh-TW': '操作未完成，請檢查目前宿主狀態', en: 'Action failed; check current host state' },
  'ns.hostGuard.statusDrift': { 'zh-CN': '配置已关闭但遗留进程', 'zh-TW': '設定已關閉但遺留程序', en: 'Disabled with stale daemon' },
  'ns.hostGuard.statusPluginManaged': { 'zh-CN': '官方插件托管', 'zh-TW': '官方外掛託管', en: 'Managed by Plugin' },
  'ns.hostGuard.pluginManagedNote': { 'zh-CN': '当前为官方原生插件模式，客户端更新后由宿主插件系统自动加载，无需外部恢复守护', 'zh-TW': '目前為官方原生外掛模式，用戶端更新後由宿主外掛系統自動載入，無需外部恢復守護', en: 'Running in official native plugin mode. Antigravity loads it automatically after updates without an external recovery daemon.' },
  'ns.hostGuard.legacyPromptDesc': { 'zh-CN': '旧版本检测到自动恢复当前处于关闭状态，无法判断是卸载导致还是手动关闭，请选择后续策略', 'zh-TW': '舊版本偵測到自動恢復目前處於關閉狀態，無法判斷是解除安裝導致還是手動關閉，請選擇後續策略', en: 'Auto-recovery was found disabled from an earlier version. Choose whether to turn it on or keep it off.' },
  'ns.hostGuard.legacyPromptEnable': { 'zh-CN': '开启自动恢复', 'zh-TW': '開啟自動恢復', en: 'Enable Auto-Recovery' },
  'ns.hostGuard.legacyPromptKeepOff': { 'zh-CN': '保持关闭', 'zh-TW': '保持關閉', en: 'Keep Off' },
  'quota.unknownModel': { 'zh-CN': '未知模型', 'zh-TW': '未知模型', en: 'Unknown model' },

  'ns.autoCompact.title': { 'zh-CN': '达到阈值时自动发送压缩命令', 'zh-TW': '達到閾值時自動發送壓縮命令', en: 'Auto-send compact command at threshold' },
  'ns.autoCompact.desc': { 'zh-CN': '默认关闭 · 独立于压缩后恢复，停用上方恢复卡时会同步关闭此开关', 'zh-TW': '預設關閉 · 獨立於壓縮後恢復，停用上方恢復卡時會同步關閉此開關', en: 'Off by default · Independent from rehydrate; disabling rehydrate also turns this off' },
  'ns.autoCompactIdle.title': { 'zh-CN': '触发前空闲等待时长', 'zh-TW': '觸發前閒置等待時長', en: 'Idle wait time before auto-compact' },
  'ns.autoCompactIdle.desc': { 'zh-CN': '同时满足上方占用阈值与本空闲分钟数后才在桌面端无感触发压缩（0 为立即触发，默认 5 分钟避开热缓存；CLI 独立终端不跨进程注入）.', 'zh-TW': '同時滿足上方佔用閾值與本閒置分鐘數後才在桌面端無感觸發壓縮（0 為立即觸發，預設 5 分鐘避開熱快取；CLI 獨立終端機不跨程序注入）.', en: 'Auto-compacts unobtrusively on desktop only after both the usage threshold above and this idle wait in minutes are met (0 triggers immediately, default 5 min avoids warm cache; standalone CLI terminals are never injected across processes).' },
  'ns.rehydrate.feedbackEnabling': { 'zh-CN': '正在开启压缩后恢复…', 'zh-TW': '正在開啟壓縮後恢復…', en: 'Enabling post-compact rehydrate…' },
  'ns.rehydrate.feedbackDisabling': { 'zh-CN': '正在停用压缩后恢复并关闭自动发送…', 'zh-TW': '正在停用壓縮後恢復並關閉自動發送…', en: 'Disabling rehydrate and auto-compact…' },
  'ns.rehydrate.feedbackEnabled': { 'zh-CN': '已开启压缩后恢复 · 自动发送仍需单独开启', 'zh-TW': '已開啟壓縮後恢復 · 自動發送仍需單獨開啟', en: 'Rehydrate enabled · Auto-send stays manual' },
  'ns.rehydrate.feedbackDisabled': { 'zh-CN': '已停用压缩后恢复，并已同步关闭插件自动发送压缩命令', 'zh-TW': '已停用壓縮後恢復，並已同步關閉外掛自動發送壓縮命令', en: 'Rehydrate disabled and auto-compact turned off' },
  'ns.rehydrate.feedbackPartial': { 'zh-CN': '部分完成 · 请核对状态后重试', 'zh-TW': '部分完成 · 請核對狀態後重試', en: 'Partially completed · Check status and retry' },
  'ns.rehydrate.feedbackFailed': { 'zh-CN': '操作失败 · {err}', 'zh-TW': '操作失敗 · {err}', en: 'Action failed · {err}' },
  'compactProgress.navLabel': { 'zh-CN': '压缩进度', 'zh-TW': '壓縮進度', en: 'Compaction Progress' },
  'compactProgress.title': { 'zh-CN': '压缩进度', 'zh-TW': '壓縮進度', en: 'Compaction Progress' },
  'compactProgress.subtitle': { 'zh-CN': '实时跟踪当前会话上下文压缩阶段、耗时与检查点读数变化', 'zh-TW': '即時追蹤目前工作階段上下文壓縮階段、耗時與檢查點讀數變化', en: 'Track live compaction stage, elapsed time, and verified checkpoint readings' },
  'compactProgress.btnOpen': { 'zh-CN': '查看压缩进度', 'zh-TW': '查看壓縮進度', en: 'View Compaction Progress' },
  'compactProgress.btnBackSettings': { 'zh-CN': '返回压缩设置', 'zh-TW': '返回壓縮設定', en: 'Back to Compact Settings' },
  'compactProgress.btnManual': { 'zh-CN': '手动触发一次压缩', 'zh-TW': '手動觸發一次壓縮', en: 'Trigger Manual Compact' },
  'compactProgress.sec.live': { 'zh-CN': '当前压缩任务', 'zh-TW': '目前壓縮任務', en: 'Current Compaction Task' },
  'compactProgress.sec.context': { 'zh-CN': '压缩前后可信上下文', 'zh-TW': '壓縮前後可信上下文', en: 'Verified Context Before and After' },
  'compactProgress.sec.events': { 'zh-CN': '阶段记录', 'zh-TW': '階段記錄', en: 'Stage Timeline' },
  'compactProgress.lbl.session': { 'zh-CN': '当前会话', 'zh-TW': '目前工作階段', en: 'Active Session' },
  'compactProgress.lbl.source': { 'zh-CN': '触发来源', 'zh-TW': '觸發來源', en: 'Trigger Source' },
  'compactProgress.lbl.elapsed': { 'zh-CN': '已用时间', 'zh-TW': '已用時間', en: 'Elapsed Time' },
  'compactProgress.lbl.autoState': { 'zh-CN': '自动发送与恢复', 'zh-TW': '自動發送與恢復', en: 'Auto-send and Rehydrate' },
  'compactProgress.lbl.before': { 'zh-CN': '压缩前实报', 'zh-TW': '壓縮前實報', en: 'Reported Before' },
  'compactProgress.lbl.after': { 'zh-CN': '当前最新读数', 'zh-TW': '目前最新讀數', en: 'Latest Verified' },
  'compactProgress.lbl.checkpoint': { 'zh-CN': '检查点序号', 'zh-TW': '檢查點序號', en: 'Checkpoint Index' },
  'compactProgress.lbl.rehydrate': { 'zh-CN': '压缩后恢复状态', 'zh-TW': '壓縮後恢復狀態', en: 'Rehydrate Status' },
  'compactProgress.stage.idle': { 'zh-CN': '当前无进行中的压缩', 'zh-TW': '目前無進行中的壓縮', en: 'No active compaction' },
  'compactProgress.stage.accepted': { 'zh-CN': '宿主已接受压缩请求', 'zh-TW': '宿主已接受壓縮請求', en: 'Compaction accepted by host' },
  'compactProgress.stage.compacting': { 'zh-CN': '压缩上下文中', 'zh-TW': '壓縮上下文中', en: 'Compacting context' },
  'compactProgress.stage.waiting_checkpoint': { 'zh-CN': '压缩结束 · 等待新检查点', 'zh-TW': '壓縮結束 · 等待新檢查點', en: 'Compaction ended · Waiting for checkpoint' },
  'compactProgress.stage.checkpoint_ready': { 'zh-CN': '新检查点已就绪', 'zh-TW': '新檢查點已就緒', en: 'New checkpoint ready' },
  'compactProgress.stage.rehydrating': { 'zh-CN': '压缩后恢复中', 'zh-TW': '壓縮後恢復中', en: 'Rehydrating after compaction' },
  'compactProgress.stage.completed': { 'zh-CN': '压缩已完成', 'zh-TW': '壓縮已完成', en: 'Compaction completed' },
  'compactProgress.stage.cancelled': { 'zh-CN': '压缩已取消', 'zh-TW': '壓縮已取消', en: 'Compaction cancelled' },
  'compactProgress.stage.failed': { 'zh-CN': '压缩未完成或超时', 'zh-TW': '壓縮未完成或逾時', en: 'Compaction failed or timed out' },
  'compactProgress.detail.waitingEvidence': { 'zh-CN': '暂未收到新检查点读数，正在等待宿主回写', 'zh-TW': '暫未收到新檢查點讀數，正在等待宿主回寫', en: 'Awaiting new checkpoint readout from host' },
  'compactProgress.stage.correctedCompleted': { 'zh-CN': '压缩已完成 · 已同步新检查点', 'zh-TW': '壓縮已完成 · 已同步新檢查點', en: 'Compaction completed · Checkpoint synced' },
  'compactProgress.source.plugin_auto': { 'zh-CN': '插件阈值自动发送', 'zh-TW': '外掛閾值自動發送', en: 'Plugin threshold auto-send' },
  'compactProgress.source.plugin_manual': { 'zh-CN': '插件手动触发', 'zh-TW': '外掛手動觸發', en: 'Plugin manual trigger' },
  'compactProgress.source.host_or_manual': { 'zh-CN': '宿主原生或手动命令', 'zh-TW': '宿主原生或手動命令', en: 'Host native or manual command' },
  'compactProgress.source.none': { 'zh-CN': '暂无', 'zh-TW': '暫無', en: 'None' },
  'compactProgress.emptyEvents': { 'zh-CN': '当前会话尚未观测到压缩阶段事件', 'zh-TW': '目前工作階段尚未觀測到壓縮階段事件', en: 'No compaction events observed in this session yet' },
  'session.dual.subTitleCompEst': { 'zh-CN': '本地估算构成 · 口径独立于实报窗口', 'zh-TW': '本機估算構成 · 口徑獨立於實報視窗', en: 'Local estimate breakdown · Independent from reported window' },
  'session.dual.basisEstExceeds': { 'zh-CN': '实报 {actual} · 估算 {est} 超出实报已按估算总量归一', 'zh-TW': '實報 {actual} · 估算 {est} 超出實報已依估算總量歸一', en: 'Reported {actual} · Estimate {est} normalized to estimate total' },
  'ns.speedMode.title': { 'zh-CN': '实时速度显示口径', 'zh-TW': '即時速度顯示口徑', en: 'Live speed metric' },
  'ns.speedMode.desc': { 'zh-CN': '切换顶栏、当前会话与回复尾标的速率口径，独立速度对比页口径保持不变', 'zh-TW': '切換頂欄、目前工作階段與回覆尾標的速率口徑，獨立速度對比頁口徑保持不變', en: 'Switch topbar, session, and turn footer speed metric; speed comparison stays unchanged' },
  'ns.speedMode.streaming': { 'zh-CN': '累计流式', 'zh-TW': '累計串流', en: 'Streaming' },
  'ns.speedMode.e2e': { 'zh-CN': '端到端', 'zh-TW': '端到端', en: 'End-to-end' },
  'ns.barFontScale.title': { 'zh-CN': '底栏与回复尾标字号', 'zh-TW': '底欄與回覆尾標字級', en: 'Composer bar and footer font size' },
  'ns.barFontScale.desc': { 'zh-CN': '调节输入框底栏与助手回复尾部统计的字号档位', 'zh-TW': '調整輸入框底欄與助手回覆尾部統計的字級檔位', en: 'Adjust text scale for composer status bar and reply footers' },
  'ns.barFontScale.compact': { 'zh-CN': '紧凑', 'zh-TW': '緊湊', en: 'Compact' },
  'ns.barFontScale.standard': { 'zh-CN': '标准', 'zh-TW': '標準', en: 'Standard' },
  'ns.barFontScale.large': { 'zh-CN': '放大', 'zh-TW': '放大', en: 'Large' },
  'ns.composerBarAlign.title': { 'zh-CN': '底栏对齐方式', 'zh-TW': '底欄對齊方式', en: 'Bottom bar alignment' },
  'ns.composerBarAlign.desc': { 'zh-CN': '设置输入框下方状态条的水平排布方式，支持居中、靠右或左右均匀铺开', 'zh-TW': '設定輸入框下方狀態列的水平排布方式，支援置中、靠右或左右均勻鋪開', en: 'Choose how status items align under the composer: centered, right-aligned, or spread evenly' },
  'ns.composerBarAlign.center': { 'zh-CN': '居中', 'zh-TW': '置中', en: 'Center' },
  'ns.composerBarAlign.right': { 'zh-CN': '靠右', 'zh-TW': '靠右', en: 'Right' },
  'ns.composerBarAlign.spread': { 'zh-CN': '铺开', 'zh-TW': '鋪開', en: 'Spread' },
  'ns.footerContrast.title': { 'zh-CN': '回复尾标对比度', 'zh-TW': '回覆尾標對比度', en: 'Reply footer contrast' },
  'ns.footerContrast.desc': { 'zh-CN': '浅色高分屏下可切换增强对比度以提升可读性', 'zh-TW': '淺色高分屏下可切換增強對比度以提升可讀性', en: 'Boost reply footer contrast for light themes and high-DPI displays' },
  'ns.footerContrast.standard': { 'zh-CN': '标准', 'zh-TW': '標準', en: 'Standard' },
  'ns.footerContrast.high': { 'zh-CN': '增强', 'zh-TW': '增強', en: 'High' },
  'settings.dock.auxTriPane': { 'zh-CN': '三栏共存', 'zh-TW': '三欄共存', en: '3-Pane' },
  'settings.dock.auxTriPaneHint': { 'zh-CN': 'Context Viewer 与宿主浏览器并排显示', 'zh-TW': 'Context Viewer 與宿主瀏覽器並列顯示', en: 'Context Viewer and host browser side by side' },
  'ns.exportDiag.desc': { 'zh-CN': '用于排查采集异常或备份当前运行态信息', 'zh-TW': '用於排查擷取異常或備份目前執行態資訊', en: 'Export current runtime state for troubleshooting' },
  'ns.exportDiag.btn': { 'zh-CN': '导出诊断包', 'zh-TW': '匯出診斷包', en: 'Export Diagnostics' },
  'ns.exportDiag.done': { 'zh-CN': '已导出运行态诊断文件', 'zh-TW': '已匯出執行態診斷檔案', en: 'Diagnostics exported' },
  'ns.exportDiag.copied': { 'zh-CN': '已复制运行态诊断信息到剪贴板', 'zh-TW': '已複製執行態診斷資訊到剪貼簿', en: 'Diagnostics copied to clipboard' },
  'ns.clearCache.title': { 'zh-CN': '清理本地统计缓存', 'zh-TW': '清理本機統計快取', en: 'Clear Local Stats Cache' },
  'ns.clearCache.btn': { 'zh-CN': '清理缓存', 'zh-TW': '清理快取', en: 'Clear Cache' },
  'ns.clearCache.desc': { 'zh-CN': '当前占用 {kb} KB · 清理不影响原有配置项', 'zh-TW': '目前佔用 {kb} KB · 清理不影響原有設定項', en: 'Using {kb} KB · preserves your settings' },
  'ns.clearCache.done': { 'zh-CN': '已清理 {count} 项本地临时缓存，原有配置已保留', 'zh-TW': '已清理 {count} 項本機暫存快取，原有設定已保留', en: 'Cleared {count} cache entries; settings preserved' },
  'settings.dock.auxRatioCompact': { 'zh-CN': '精简', 'zh-TW': '精簡', en: 'Compact' },
  'settings.dock.auxRatioBalanced': { 'zh-CN': '均衡', 'zh-TW': '均衡', en: 'Balanced' },
  'settings.dock.auxRatioWide': { 'zh-CN': '宽屏', 'zh-TW': '寬屏', en: 'Wide' },
  'settings.dock.auxRatioCompactTitle': { 'zh-CN': '收窄上下文栏至紧凑宽度', 'zh-TW': '收窄上下文欄至緊湊寬度', en: 'Narrow meter to compact width' },
  'settings.dock.auxRatioBalancedTitle': { 'zh-CN': '恢复工作区均衡比例', 'zh-TW': '恢復工作區均衡比例', en: 'Restore balanced workspace ratios' },
  'settings.dock.auxRatioWideTitle': { 'zh-CN': '在安全底线内拉宽插件区域', 'zh-TW': '在安全底線內拉寬外掛區域', en: 'Expand meter within safe pane minimums' },
  'settings.dock.auxTierNarrow': { 'zh-CN': '窄栏', 'zh-TW': '窄欄', en: 'Narrow' },
  'settings.dock.auxTierMedium': { 'zh-CN': '中宽双列', 'zh-TW': '中寬雙列', en: 'Medium' },
  'settings.dock.auxTierWide': { 'zh-CN': '宽屏大盘', 'zh-TW': '寬屏大盤', en: 'Wide' },
  'settings.dock.auxSessionSelectAria': { 'zh-CN': '切换查看器绑定会话', 'zh-TW': '切換檢視器綁定會話', en: 'Select bound session for viewer' },
  'settings.dock.auxLockFollow': { 'zh-CN': '跟随焦点', 'zh-TW': '跟隨焦點', en: 'Follow Focus' },
  'settings.dock.auxLockPinned': { 'zh-CN': '已锁定', 'zh-TW': '已鎖定', en: 'Locked' },
  'settings.dock.auxLockTitle': { 'zh-CN': '锁定当前会话或恢复跟随焦点', 'zh-TW': '鎖定目前會話或恢復跟隨焦點', en: 'Lock current session or resume focus following' },
  'settings.dock.auxToastLocked': { 'zh-CN': '已锁定当前会话视角', 'zh-TW': '已鎖定目前會話視角', en: 'Locked viewer to current session' },
  'settings.dock.auxToastUnlocked': { 'zh-CN': '已恢复跟随焦点视角', 'zh-TW': '已恢復跟隨焦點視角', en: 'Resumed following focused session' },
  'settings.dock.auxToastResetOuter': { 'zh-CN': '已恢复默认工作区比例', 'zh-TW': '已恢復預設工作區比例', en: 'Restored default workspace ratios' },
  'settings.dock.auxToastResetSessions': { 'zh-CN': '已恢复多会话均分宽度', 'zh-TW': '已恢復多會話均分寬度', en: 'Restored equal session pane widths' },
  'settings.dock.auxToastWideCap': { 'zh-CN': '已在三栏安全底线内拉至最宽', 'zh-TW': '已在三欄安全底線內拉至最寬', en: 'Expanded to max safe tri-pane width' },
  'settings.dock.auxToastWideBento': { 'zh-CN': '已进入宽屏 Bento 布局', 'zh-TW': '已進入寬屏 Bento 版面', en: 'Switched to wide Bento layout' },
  'settings.dock.auxNarrowDegraded': { 'zh-CN': '窗口偏窄已临时收纳插件，拉宽自动恢复', 'zh-TW': '視窗偏窄已暫時收納外掛，拉寬自動恢復', en: 'Window narrow, meter tucked until widened' },
  'settings.dock.auxNarrowRestore': { 'zh-CN': '展开插件', 'zh-TW': '展開外掛', en: 'Show Meter' },
  'settings.dock.auxAutoFoldLabel': { 'zh-CN': '自动收纳', 'zh-TW': '自動收納', en: 'Auto Fold' },
  'settings.dock.auxAutoFoldTitle': { 'zh-CN': '窄空间自动将非焦点会话收纳为竖条', 'zh-TW': '窄空間自動將非焦點會話收納為豎條', en: 'Auto-fold unfocused sessions into strips when narrow' },
  'settings.dock.auxRestoreSession': { 'zh-CN': '点击唤回会话', 'zh-TW': '點擊喚回會話', en: 'Click to expand session' },
  'settings.dock.auxRulerSessions': { 'zh-CN': '会话', 'zh-TW': '會話', en: 'Sessions' },
  'settings.dock.auxRulerPlugin': { 'zh-CN': '插件', 'zh-TW': '外掛', en: 'Meter' },
  'settings.dock.auxRulerBrowser': { 'zh-CN': '浏览器', 'zh-TW': '瀏覽器', en: 'Browser' },
  'settings.dock.auxSubSplitterTitle': { 'zh-CN': '拖动调节相邻会话宽度，双击均分', 'zh-TW': '拖動調節相鄰會話寬度，雙擊均分', en: 'Drag to resize adjacent sessions, double-click to equalize' },
  'settings.dock.auxOuterSplitterTitle': { 'zh-CN': '拖动调节相邻分栏宽度，双击复位', 'zh-TW': '拖動調節相鄰分欄寬度，雙擊復位', en: 'Drag to resize adjacent panes, double-click to reset' },
  'settings.dock.auxToastPresetCompact': { 'zh-CN': '已切换至精简比例', 'zh-TW': '已切換至精簡比例', en: 'Switched to compact ratio' },
  'settings.dock.auxToastPresetBalanced': { 'zh-CN': '已切换至均衡比例', 'zh-TW': '已切換至均衡比例', en: 'Switched to balanced ratio' },
  'settings.dock.auxToastPresetWide': { 'zh-CN': '已切换至宽屏比例', 'zh-TW': '已切換至寬屏比例', en: 'Switched to wide ratio' },
  'settings.dock.auxSessionIndexed': { 'zh-CN': '会话 {n}', 'zh-TW': '會話 {n}', en: 'Session {n}' },
  'settings.dock.auxSessionTagLocked': { 'zh-CN': '已锁定', 'zh-TW': '已鎖定', en: 'Locked' },
  'settings.dock.auxSessionTagFocused': { 'zh-CN': '焦点', 'zh-TW': '焦點', en: 'Focused' },

  'ns.shortcuts.title': { 'zh-CN': '账号与数据面板直达', 'zh-TW': '帳號與資料面板直達', en: 'Accounts and Data Shortcuts' },
  'ns.shortcuts.desc': { 'zh-CN': '账号与规则位于左侧同级账号与额度页，模型额度看板与历史用量可由此快速打开', 'zh-TW': '帳號與規則位於左側同級帳號與額度頁，模型額度看板與歷史用量可由此快速開啟', en: 'Accounts live in the sidebar page; open quota board or usage history here' },
  'ns.radialTopbar.disabledHint': { 'zh-CN': '顶栏入口已隐藏', 'zh-TW': '頂欄入口已隱藏', en: 'Topbar entry hidden' },
  'ns.radialBottombar.disabledHint': { 'zh-CN': '底栏状态条已关闭', 'zh-TW': '底欄狀態列已關閉', en: 'Bottom bar off' },
  'ns.installPath.title': { 'zh-CN': 'Antigravity 实际安装路径', 'zh-TW': 'Antigravity 實際安裝路徑', en: 'Antigravity Install Path' },
  'ns.installPath.desc': { 'zh-CN': '支持非默认盘安装目录或 resources/app.asar 路径，留空时自动探测', 'zh-TW': '支援非預設磁碟安裝目錄或 resources/app.asar 路徑，留空時自動偵測', en: 'Supports custom drive directory or resources/app.asar; auto-detected when empty' },
  'ns.installPath.browse': { 'zh-CN': '选择路径', 'zh-TW': '選擇路徑', en: 'Browse' },
  'ns.installPath.save': { 'zh-CN': '保存路径', 'zh-TW': '儲存路徑', en: 'Save Path' },
  'ns.installPath.clear': { 'zh-CN': '恢复自动探测', 'zh-TW': '恢復自動偵測', en: 'Reset Auto' },
  'ns.installPath.badgeCustom': { 'zh-CN': '自定义路径', 'zh-TW': '自訂路徑', en: 'Custom Path' },
  'ns.installPath.badgeAuto': { 'zh-CN': '自动探测', 'zh-TW': '自動偵測', en: 'Auto Detected' },
  'ns.installPath.badgeInvalid': { 'zh-CN': '路径无效', 'zh-TW': '路徑無效', en: 'Invalid Path' },
  'ns.installPath.detectedLine': { 'zh-CN': '当前目标 {path} · 来源 {source} · 宿主版本 {ver}', 'zh-TW': '目前目標 {path} · 來源 {source} · 宿主版本 {ver}', en: 'Target {path} · Source {source} · Host {ver}' },
  'ns.installPath.autoDetectedLine': { 'zh-CN': '已自动识别当前客户端路径 · {path}', 'zh-TW': '已自動識別目前用戶端路徑 · {path}', en: 'Auto-detected current client path · {path}' },
  'ns.installPath.notFoundLine': { 'zh-CN': '尚未探测到 Antigravity 安装目录，请填写安装目录或 app.asar 路径后保存', 'zh-TW': '尚未偵測到 Antigravity 安裝目錄，請填寫安裝目錄或 app.asar 路徑後儲存', en: 'Antigravity installation not detected; enter install directory or app.asar path' },
  'ns.installPath.savedOk': { 'zh-CN': '已保存自定义安装路径并更新探测目标', 'zh-TW': '已儲存自訂安裝路徑並更新偵測目標', en: 'Custom install path saved' },
  'ns.installPath.clearedOk': { 'zh-CN': '已清除自定义路径并恢复自动探测', 'zh-TW': '已清除自訂路徑並恢復自動偵測', en: 'Custom path cleared; auto-detection restored' },
  'ns.installPath.saveFail': { 'zh-CN': '路径校验未通过 · {reason}', 'zh-TW': '路徑校驗未通過 · {reason}', en: 'Path validation failed · {reason}' },
  'theme.syncFailed': { 'zh-CN': '宿主客户端主题同步失败 · {err}', 'zh-TW': '宿主用戶端主題同步失敗 · {err}', en: 'Host client theme sync failed · {err}' },
  'theme.syncHostModeDesc': { 'zh-CN': '已同步整个 Antigravity 客户端，选择跟随宿主可交回宿主控制', 'zh-TW': '已同步整個 Antigravity 用戶端，選擇跟隨宿主可交回宿主控制', en: 'Synced across Antigravity client; choose Follow Host to return control' },

  'accountsPage.navLabel': { 'zh-CN': '账号与额度', 'zh-TW': '帳號與額度', en: 'Accounts & Quota' },
  'modelsPage.navLabel': { 'zh-CN': '模型提供方', 'zh-TW': '模型提供方', en: 'Model Providers' },
  'accountsPage.heading': { 'zh-CN': '账号管理与切换', 'zh-TW': '帳號管理與切換', en: 'Accounts and Switching' },
  'accountsPage.subtitle': { 'zh-CN': '管理已登记账号、查看 5H 与 7D 配额快照与共享池对账', 'zh-TW': '管理已登記帳號、檢視 5H 與 7D 配額快照與共用池對帳', en: 'Manage registered accounts, 5H and 7D quota snapshots, and shared pool reconciliation' },
  'accountsPage.activeUse': { 'zh-CN': '当前使用', 'zh-TW': '目前使用', en: 'Active' },
  'accountsPage.planUnknown': { 'zh-CN': '套餐未知', 'zh-TW': '方案未知', en: 'Plan Unknown' },
  'accountsPage.btnRefreshCurrent': { 'zh-CN': '刷新当前账号', 'zh-TW': '重新整理目前帳號', en: 'Refresh Active' },
  'accountsPage.btnAddAccount': { 'zh-CN': '添加账号', 'zh-TW': '新增帳號', en: 'Add Account' },
  'accountsPage.searchPlaceholder': { 'zh-CN': '搜索账号名、邮箱或备注', 'zh-TW': '搜尋帳號名、信箱或備註', en: 'Search account name, email, or note' },
  'accountsPage.filterAll': { 'zh-CN': '全部', 'zh-TW': '全部', en: 'All' },
  'accountsPage.viewList': { 'zh-CN': '列表', 'zh-TW': '清單', en: 'List' },
  'accountsPage.viewCards': { 'zh-CN': '卡片', 'zh-TW': '卡片', en: 'Cards' },
  'accountsPage.colAccount': { 'zh-CN': '账号', 'zh-TW': '帳號', en: 'Account' },
  'accountsPage.colQuota': { 'zh-CN': '模型配额', 'zh-TW': '模型配額', en: 'Model Quota' },
  'accountsPage.colLastUsed': { 'zh-CN': '最后使用', 'zh-TW': '最後使用', en: 'Last Used' },
  'accountsPage.colActions': { 'zh-CN': '操作', 'zh-TW': '操作', en: 'Actions' },
  'accountsPage.expand': { 'zh-CN': '展开', 'zh-TW': '展開', en: 'Details' },
  'accountsPage.collapse': { 'zh-CN': '收起', 'zh-TW': '收起', en: 'Hide' },
  'accountsPage.noMatches': { 'zh-CN': '未找到匹配的账号', 'zh-TW': '找不到相符的帳號', en: 'No matching accounts' },
  'accountsPage.pagePrev': { 'zh-CN': '上一页', 'zh-TW': '上一頁', en: 'Prev' },
  'accountsPage.pageNext': { 'zh-CN': '下一页', 'zh-TW': '下一頁', en: 'Next' },
  'accountsPage.pageSummary': { 'zh-CN': '显示第 {start} 到 {end} 条 · 共 {total} 条', 'zh-TW': '顯示第 {start} 到 {end} 筆 · 共 {total} 筆', en: 'Showing {start} to {end} of {total}' },
  'accountsPage.statusSuspended': { 'zh-CN': '服务停用', 'zh-TW': '服務停用', en: 'Suspended' },
  'accountsPage.verifyBtn': { 'zh-CN': '手动核验', 'zh-TW': '手動核驗', en: 'Verify Now' },
  'accountsPage.supportBtn': { 'zh-CN': '官方支持', 'zh-TW': '官方支援', en: 'Support' },
  'accountsPage.quotaUnsynced': { 'zh-CN': '未同步', 'zh-TW': '未同步', en: 'Not Synced' },
  'accountsPage.quotaUnknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
  'accountsPage.quotaFailed': { 'zh-CN': '刷新失败', 'zh-TW': '重新整理失敗', en: 'Refresh Failed' },
  'accountsPage.updatedAt': { 'zh-CN': '更新于', 'zh-TW': '更新於', en: 'Updated' },
  'accountsPage.secRules': { 'zh-CN': '阈值提醒与历史规则', 'zh-TW': '閾值提醒與歷史規則', en: 'Threshold Alerts and Legacy Rules' },
  'accountsPage.prodAlertOnlyBadge': { 'zh-CN': '本地提醒模式', 'zh-TW': '本機提醒模式', en: 'Local Alerts Only' },
  'accountsPage.prodAutoSwitchNotice': { 'zh-CN': '消费版已停用自动切号后台派发与缓存保活外发，以下规则仅保留本地阈值提醒与离线回归验证', 'zh-TW': '消費版已停用自動切號背景派發與快取保活外發，以下規則僅保留本機閾值提醒與離線回歸驗證', en: 'Auto-switch dispatch and keepalive outbound traffic are disabled in consumer builds; rules run as local alerts only' },
  'accountsPage.secPools': { 'zh-CN': '共享额度池', 'zh-TW': '共用額度池', en: 'Shared Quota Pools' },
  'accountsPage.secCompare': { 'zh-CN': '本机消耗与共享账号额度对照', 'zh-TW': '本機消耗與共用帳號額度對照', en: 'Local Usage and Shared Quota Comparison' },
  'accountsPage.emptyPools': { 'zh-CN': '当前账号暂无共享池快照', 'zh-TW': '目前帳號暫無共用池快照', en: 'No shared pool snapshot for active account' },
  'accountsPage.emptyCompare': { 'zh-CN': '暂无本机消耗对照记录', 'zh-TW': '暫無本機消耗對照紀錄', en: 'No local comparison intervals recorded yet' },
  'accountsPage.candCounts': { 'zh-CN': '已登记 {total} · 可选 {selectable} · 已选 {selected} · 当次可切 {switchable}', 'zh-TW': '已登記 {total} · 可選 {selectable} · 已選 {selected} · 當次可切 {switchable}', en: 'Registered {total} · Selectable {selectable} · Selected {selected} · Switchable {switchable}' },
  'accountsPage.noCandidateSelectedWarn': { 'zh-CN': '未勾选候选账号 · 自动切号暂不生效', 'zh-TW': '未勾選候選帳號 · 自動切號暫不生效', en: 'No candidate selected · Auto-switch inactive' },
  'accountsPage.candSelectedCount': { 'zh-CN': '已选 {selected} · 当次可切 {switchable}', 'zh-TW': '已選 {selected} · 當次可切 {switchable}', en: 'Selected {selected} · Ready {switchable}' },
  'accountsPage.btnImportTools': { 'zh-CN': '导入 Tools', 'zh-TW': '匯入 Tools', en: 'Import Tools' },
  'accountsPage.poolGemini5h': { 'zh-CN': 'Gemini 5H', 'zh-TW': 'Gemini 5H', en: 'Gemini 5H' },
  'accountsPage.poolGeminiWeekly': { 'zh-CN': 'Gemini 7D', 'zh-TW': 'Gemini 7D', en: 'Gemini 7D' },
  'accountsPage.poolClaude5h': { 'zh-CN': 'Claude / GPT 5H', 'zh-TW': 'Claude / GPT 5H', en: 'Claude / GPT 5H' },
  'accountsPage.poolClaudeWeekly': { 'zh-CN': 'Claude / GPT 7D', 'zh-TW': 'Claude / GPT 7D', en: 'Claude / GPT 7D' },
  'accountsPage.poolArgonWeekly': { 'zh-CN': 'Gemini 4 Argon 7D', 'zh-TW': 'Gemini 4 Argon 7D', en: 'Gemini 4 Argon 7D' },
  'accountsPage.poolCarbonWeekly': { 'zh-CN': 'Gemini 4 Carbon 7D', 'zh-TW': 'Gemini 4 Carbon 7D', en: 'Gemini 4 Carbon 7D' },
  'accountsPage.quotaIncompleteLabel': { 'zh-CN': '额度（来源不完整）', 'zh-TW': '額度（來源不完整）', en: 'Quota (incomplete source)' },

  'composerGlow.navLabel': { 'zh-CN': '输入框流光', 'zh-TW': '輸入框流光', en: 'Composer Glow' },
  'composerGlow.heading': { 'zh-CN': '输入框流光', 'zh-TW': '輸入框流光', en: 'Composer Glow' },
  'composerGlow.subtitle': { 'zh-CN': '在聊天输入框边缘渲染四色环绕流光与发送加速收束效果', 'zh-TW': '在聊天輸入框邊緣渲染四色環繞流光與傳送加速收束效果', en: 'Render a four-color ambient border glow and send burst around the chat composer' },
  'composerGlow.group.basic': { 'zh-CN': '基础设置', 'zh-TW': '基礎設定', en: 'General' },
  'composerGlow.enabled.title': { 'zh-CN': '启用输入框流光', 'zh-TW': '啟用輸入框流光', en: 'Enable composer glow' },
  'composerGlow.enabled.desc': { 'zh-CN': '开启后在聊天输入框边缘显示四色流光，关闭后立即停止渲染并保留当前参数', 'zh-TW': '開啟後在聊天輸入框邊緣顯示四色流光，關閉後立即停止渲染並保留目前參數', en: 'Show four-color glow around the chat composer; turning off stops rendering while preserving parameters' },
  'composerGlow.style.title': { 'zh-CN': '光效样式', 'zh-TW': '光效樣式', en: 'Glow style' },
  'composerGlow.style.desc': { 'zh-CN': '选择光带沿输入框边界环绕与呼吸的呈现形态', 'zh-TW': '選擇光帶沿輸入框邊界環繞與呼吸的呈現形態', en: 'Choose how the light wraps and breathes along the composer border' },
  'composerGlow.style.comet': { 'zh-CN': '彗星', 'zh-TW': '彗星', en: 'Comet' },
  'composerGlow.style.ring': { 'zh-CN': '包围', 'zh-TW': '包圍', en: 'Full Ring' },
  'composerGlow.style.breathe': { 'zh-CN': '呼吸', 'zh-TW': '呼吸', en: 'Soft Breathe' },
  'composerGlow.trigger.title': { 'zh-CN': '触发时机', 'zh-TW': '觸發時機', en: 'Trigger mode' },
  'composerGlow.trigger.desc': { 'zh-CN': '控制光效在常态下何时显现，非激活状态淡出后自动停止帧调度', 'zh-TW': '控制光效在常態下何時顯現，非啟用狀態淡出後自動停止幀排程', en: 'Control when the glow stays visible; inactive states fade out and pause animation frames' },
  'composerGlow.trigger.onSend': { 'zh-CN': '仅发送时', 'zh-TW': '僅傳送時', en: 'On Send' },
  'composerGlow.trigger.hasText': { 'zh-CN': '有字待发时', 'zh-TW': '有字待發時', en: 'Has Text' },
  'composerGlow.trigger.onFocus': { 'zh-CN': '输入框聚焦时', 'zh-TW': '輸入框聚焦時', en: 'On Focus' },
  'composerGlow.trigger.always': { 'zh-CN': '常驻流光', 'zh-TW': '常駐流光', en: 'Always On' },
  'composerGlow.speed.title': { 'zh-CN': '流动速度', 'zh-TW': '流動速度', en: 'Flow speed' },
  'composerGlow.speed.desc': { 'zh-CN': '调节光带沿输入框循环流动的快慢，往右更快，范围 0.25 至 4.00 倍', 'zh-TW': '調節光帶沿輸入框循環流動的快慢，往右更快，範圍 0.25 至 4.00 倍', en: 'Adjust how fast the border glow circulates; drag right for faster, from 0.25x to 4.00x' },
  'composerGlow.brightness.title': { 'zh-CN': '光效亮度', 'zh-TW': '光效亮度', en: 'Glow brightness' },
  'composerGlow.brightness.desc': { 'zh-CN': '调节核心彩色细线与贴边高光亮度，保留色彩层次不发白，范围 0.50 至 2.20 倍', 'zh-TW': '調節核心彩色細線與貼邊高光亮度，保留色彩層次不發白，範圍 0.50 至 2.20 倍', en: 'Adjust core colored border line and rim highlight brightness while preserving hues, from 0.50x to 2.20x' },
  'composerGlow.sharpness.title': { 'zh-CN': '边缘锐利度', 'zh-TW': '邊緣銳利度', en: 'Edge sharpness' },
  'composerGlow.sharpness.desc': { 'zh-CN': '控制核心线宽、边缘过渡与外晕收束程度，调高边界更清晰利落，范围 0 至 100%', 'zh-TW': '控制核心線寬、邊緣過渡與外暈收束程度，調高邊界更清晰俐落，範圍 0 至 100%', en: 'Control core line width, edge crispness and halo falloff for cleaner borders, from 0% to 100%' },
  'composerGlow.preset.title': { 'zh-CN': '色彩预设', 'zh-TW': '色彩預設', en: 'Color preset' },
  'composerGlow.preset.desc': { 'zh-CN': '切换蓝绿黄红四色占比方案，手动调节权重后自动转为自定义', 'zh-TW': '切換藍綠黃紅四色占比方案，手動調節權重後自動轉為自訂', en: 'Switch four-color balance presets; adjusting any weight switches to custom' },
  'composerGlow.preset.video': { 'zh-CN': 'Google', 'zh-TW': 'Google', en: 'Google' },
  'composerGlow.preset.cool': { 'zh-CN': '冷调克制', 'zh-TW': '冷調克制', en: 'Cool Restraint' },
  'composerGlow.preset.sparkle': { 'zh-CN': '四角星原标', 'zh-TW': '四角星原標', en: 'Sparkle Original' },
  'composerGlow.preset.foundersGold': { 'zh-CN': '✦ 创始流光金', 'zh-TW': '✦ 創始流光金', en: '✦ Founders Gold' },
  'composerGlow.preset.foundersGoldLocked': { 'zh-CN': '✦ 创始流光金 · 锁定 · 前 5,000 Star 专属', 'zh-TW': '✦ 創始流光金 · 鎖定 · 前 5,000 Star 專屬', en: '✦ Founders Gold · Locked · First 5,000 Stars' },
  'composerGlow.preset.custom': { 'zh-CN': '自定义', 'zh-TW': '自訂', en: 'Custom' },
  'starBadge.corner.progress': { 'zh-CN': '★ {stars} / {limit} · 求你点个 Star 吧', 'zh-TW': '★ {stars} / {limit} · 求你點個 Star 吧', en: '★ {stars} / {limit} · Please drop a Star' },
  'starBadge.corner.remaining': { 'zh-CN': '用了这么久觉得好用就点个 Star 吧 · 5K 铭牌余 {rem}', 'zh-TW': '用了這麼久覺得好用就點個 Star 吧 · 5K 銘牌餘 {rem}', en: 'Used it for a while? Please drop a Star · {rem} left' },
  'starBadge.corner.remainingCompact': { 'zh-CN': '★ {stars} · 求你点个 Star 吧', 'zh-TW': '★ {stars} · 求你點個 Star 吧', en: '★ {stars} · Please drop a Star' },
  'starBadge.corner.distance': { 'zh-CN': '我非常需要你的 Star · 距 {limit} 还差 {rem}', 'zh-TW': '我非常需要你的 Star · 距 {limit} 還差 {rem}', en: 'I really need your Star · {rem} away from {limit}' },
  'starBadge.corner.overLimit': { 'zh-CN': '★ {stars} · 求点个 Star 领赛博铭牌', 'zh-TW': '★ {stars} · 求點個 Star 領賽博銘牌', en: '★ {stars} · Drop a Star for Cyber Nameplate' },
  'starBadge.corner.offline': { 'zh-CN': '★ 求求你点个 Star 吧', 'zh-TW': '★ 求求你點個 Star 吧', en: '★ Please drop a Star' },
  'starBadge.corner.claimBtn': { 'zh-CN': '领铭牌', 'zh-TW': '領銘牌', en: 'Mint' },
  'starBadge.corner.dismiss': { 'zh-CN': '关闭 Star 提示', 'zh-TW': '關閉 Star 提示', en: 'Dismiss star prompt' },
  'starBadge.badge.founder': { 'zh-CN': '✦ 创世铭牌 NO.{num}', 'zh-TW': '✦ 創世銘牌 NO.{num}', en: '✦ GENESIS NO.{num}' },
  'starBadge.badge.early': { 'zh-CN': '◈ 纪念铭牌 NO.{num}', 'zh-TW': '◈ 紀念銘牌 NO.{num}', en: '◈ KEEPSAKE NO.{num}' },
  'starBadge.card.title': { 'zh-CN': '求颗 Star · 5K 纪念赛博铭牌', 'zh-TW': '求顆 Star · 5K 紀念賽博銘牌', en: 'Please Drop a Star · 5K Cyber Nameplate' },
  'starBadge.card.subtitle': { 'zh-CN': '用了这么久，觉得好用就求求你点个 Star 吧，我非常需要你的 Star · 前 5,000 颗送你一块唯一编号的赛博铭牌与流光黑金外观留作纪念', 'zh-TW': '用了這麼久，覺得好用就求求你點個 Star 吧，我非常需要你的 Star · 前 5,000 顆送你一塊唯一編號的賽博銘牌與流光黑金外觀留作紀念', en: 'Used it for a while and found it helpful? Please drop a Star, I really need your Star · First 5,000 receive a unique numbered cyber nameplate and the Founders Gold look as a keepsake' },
  'starBadge.card.usernamePlaceholder': { 'zh-CN': '输入你的 GitHub 用户名', 'zh-TW': '輸入你的 GitHub 使用者名稱', en: 'Enter your GitHub username' },
  'starBadge.card.usernameLabel': { 'zh-CN': 'GitHub 用户名', 'zh-TW': 'GitHub 使用者名稱', en: 'GitHub Username' },
  'starBadge.card.openRepo': { 'zh-CN': '去 GitHub 点颗 Star 支持一下', 'zh-TW': '去 GitHub 點顆 Star 支持一下', en: 'Drop a Star on GitHub' },
  'starBadge.card.oneClickStar': { 'zh-CN': '★ 插件内一键点 Star 并铸造 @{user}', 'zh-TW': '★ 外掛內一鍵點 Star 並鑄造 @{user}', en: '★ One-Click Star & Mint in App @{user}' },
  'starBadge.card.verifyClaim': { 'zh-CN': '已点 Star · 铸造永久赛博铭牌', 'zh-TW': '已點 Star · 鑄造永久賽博銘牌', en: 'Starred · Mint Permanent Nameplate' },
  'starBadge.card.verifying': { 'zh-CN': '正在核验 Star 状态…', 'zh-TW': '正在核驗 Star 狀態…', en: 'Verifying Star status…' },
  'starBadge.card.backToPrev': { 'zh-CN': '← 返回上一处设置', 'zh-TW': '← 返回上一處設定', en: '← Back to previous setting' },
  'starBadge.card.themeSwitchTitle': { 'zh-CN': '启用创始流光金主题', 'zh-TW': '啟用創始流光金主題', en: 'Enable Founders Gold Theme' },
  'starBadge.card.themeSwitchDesc': { 'zh-CN': '叠加 24K 鎏金微边框与 GPU 合成层流光扫掠，同步解锁输入框流光金预设', 'zh-TW': '疊加 24K 鎏金微邊框與 GPU 合成層流光掃掠，同步解鎖輸入框流光金預設', en: 'Applies 24K gilded accents with GPU-composited gold shimmer and unlocks the Founders Gold input glow preset' },
  'starBadge.card.showHeaderPromptTitle': { 'zh-CN': '在顶栏显示 GitHub Star 提示', 'zh-TW': '在頂欄顯示 GitHub Star 提示', en: 'Show GitHub star prompt in header' },
  'starBadge.card.showHeaderPromptDesc': { 'zh-CN': '在完整模式与精简视图中显示 Star 进度胶囊', 'zh-TW': '在完整模式與精簡檢視中顯示 Star 進度膠囊', en: 'Display the star progress pill in Full and Compact views' },
  'starBadge.card.unlockedStatus': { 'zh-CN': '赛博铭牌 NO.{num} 已永久封存 · 流光黑金外观已解锁', 'zh-TW': '賽博銘牌 NO.{num} 已永久封存 · 流光黑金外觀已解鎖', en: 'Cyber nameplate NO.{num} permanently sealed · Founders Gold unlocked' },
  'starBadge.card.boundAccount': { 'zh-CN': '永久铭刻 @{user}', 'zh-TW': '永久銘刻 @{user}', en: 'Sealed to @{user}' },
  'starBadge.card.sealedNote': { 'zh-CN': '单机单次永久封存 · 不可改绑', 'zh-TW': '單機單次永久封存 · 不可改綁', en: 'Sealed once on this device · Permanent' },
  'starBadge.card.visitRepoShort': { 'zh-CN': '访问仓库', 'zh-TW': '造訪倉庫', en: 'Visit Repo' },
  'starBadge.theme.optionLocked': { 'zh-CN': '✦ 创始流光金 · 锁定 · 前 5,000 Star 专属', 'zh-TW': '✦ 創始流光金 · 鎖定 · 前 5,000 Star 專屬', en: '✦ Founders Gold · Locked · First 5,000 Stars' },
  'starBadge.theme.optionUnlocked': { 'zh-CN': '✦ 创始流光金', 'zh-TW': '✦ 創始流光金', en: '✦ Founders Gold' },
  'starBadge.theme.rowTitle': { 'zh-CN': '创始流光金专属外观', 'zh-TW': '創始流光金專屬外觀', en: 'Founders Gold Exclusive Look' },
  'starBadge.theme.rowDescLocked': { 'zh-CN': '前 5,000 颗 Star 纪念流光黑金外观，点颗 Star 即可留作纪念', 'zh-TW': '前 5,000 顆 Star 紀念流光黑金外觀，點顆 Star 即可留作紀念', en: '5K Star keepsake gilded black-gold look, drop a Star to unlock as a memento' },
  'starBadge.theme.rowDescUnlocked': { 'zh-CN': '已解锁专属 24K 流光金微光边框与高对比黑金质感，可随时开关', 'zh-TW': '已解鎖專屬 24K 流光金微光邊框與高對比黑金質感，可隨時開關', en: 'Unlocked 24K gilded shimmer accents and high-contrast gold finish, toggle anytime' },
  'starBadge.status.notStarred': { 'zh-CN': '还没看到你的 Star 呀，求求先点上方去仓库右上角点亮 ★ Star，回来即可铸造铭牌', 'zh-TW': '還沒看到你的 Star 呀，求求先點上方去倉庫右上角點亮 ★ Star，回來即可鑄造銘牌', en: 'No Star detected yet — please click ★ Star at the top right of the repository first, then come back to mint' },
  'starBadge.status.reservedAuthor': { 'zh-CN': '该账号为仓库作者保留铭牌，请使用你本人的 GitHub 账号绑定，一个用户只能绑定一次', 'zh-TW': '該帳號為倉庫作者保留銘牌，請使用你本人的 GitHub 帳號綁定，一個使用者只能綁定一次', en: 'This handle is reserved for the repository author, please bind your own GitHub username once' },
  'starBadge.status.alreadyBoundOnce': { 'zh-CN': '赛博铭牌已永久绑定至 @{user}，每台设备仅限绑定一次不可更改', 'zh-TW': '賽博銘牌已永久綁定至 @{user}，每台裝置僅限綁定一次不可更改', en: 'Cyber nameplate is permanently sealed to @{user} and can only be bound once' },
  'starBadge.status.ghUnavailable': { 'zh-CN': '未检测到本机已登录的 GitHub CLI，请先去仓库点 Star 后输入用户名铸造', 'zh-TW': '未偵測到本機已登入的 GitHub CLI，請先去倉庫點 Star 後輸入使用者名稱鑄造', en: 'No signed-in GitHub CLI detected locally, please star on GitHub and enter your username to mint' },
  'starBadge.status.ghStarFailed': { 'zh-CN': '插件内一键点 Star 暂未成功，请点击上方按钮去 GitHub 点 Star 后再铸造', 'zh-TW': '外掛內一鍵點 Star 暫未成功，請點擊上方按鈕去 GitHub 點 Star 後再鑄造', en: 'One-click Star did not finish, please open GitHub above to Star and mint' },
  'starBadge.status.userNotFound': { 'zh-CN': '未找到该 GitHub 用户名，请核对拼写后重试', 'zh-TW': '未找到該 GitHub 使用者名稱，請核對拼寫後重試', en: 'GitHub username not found, please check the spelling and try again' },
  'starBadge.status.invalidUsername': { 'zh-CN': '请输入有效的 GitHub 用户名，仅支持字母、数字与中间连字符', 'zh-TW': '請輸入有效的 GitHub 使用者名稱，僅支援字母、數字與中間連字號', en: 'Enter a valid GitHub username using letters, numbers, or single hyphens' },
  'starBadge.status.rateLimited': { 'zh-CN': 'GitHub 公开接口暂时触发限流，请稍后再试', 'zh-TW': 'GitHub 公開介面暫時觸發限流，請稍後再試', en: 'GitHub public API rate limit reached, please try again shortly' },
  'starBadge.status.networkError': { 'zh-CN': '当前无法连接 GitHub，请检查网络或代理后稍后重试', 'zh-TW': '目前無法連線至 GitHub，請檢查網路或代理後稍後重試', en: 'Unable to reach GitHub right now, please check your connection and try again' },
  'starBadge.status.claimedSuccess': { 'zh-CN': '铸造完成，你的永久赛博铭牌编号为 NO.{num}', 'zh-TW': '鑄造完成，你的永久賽博銘牌編號為 NO.{num}', en: 'Minted successfully, your permanent cyber nameplate is NO.{num}' },
  'starBadge.status.alreadyClaimed': { 'zh-CN': '已同步你永久封存的赛博铭牌 NO.{num}', 'zh-TW': '已同步你永久封存的賽博銘牌 NO.{num}', en: 'Synced your permanently sealed cyber nameplate NO.{num}' },
  'starBadge.inline.close': { 'zh-CN': '收起', 'zh-TW': '收起', en: 'Close' },
  'starBadge.inline.dismiss': { 'zh-CN': '隐藏提示', 'zh-TW': '隱藏提示', en: 'Hide prompt' },
  'starBadge.inline.privacyNote': { 'zh-CN': '免 OAuth 登录，仅本地保存用户名并调用公开只读接口核验', 'zh-TW': '免 OAuth 登入，僅本機儲存使用者名稱並呼叫公開唯讀介面核驗', en: 'No OAuth needed, username stays local and uses public read-only API' },
  'quickPortal.issuePill': { 'zh-CN': '提意见 Issue', 'zh-TW': '提意見 Issue', en: 'Feedback · Issue' },
  'quickPortal.issueShort': { 'zh-CN': 'Issue', 'zh-TW': 'Issue', en: 'Issue' },
  'quickPortal.issueTooltip': { 'zh-CN': '反馈意见、建议或问题（自动预填脱敏版本号与运行环境）', 'zh-TW': '回饋意見、建議或問題（自動預填脫敏版本號與執行環境）', en: 'Share feedback, ideas, or bug reports (pre-fills sanitized version & environment)' },
  'quickPortal.prPill': { 'zh-CN': '加功能 PR', 'zh-TW': '加功能 PR', en: 'Add Feature · PR' },
  'quickPortal.prShort': { 'zh-CN': 'PR', 'zh-TW': 'PR', en: 'PR' },
  'quickPortal.prTooltip': { 'zh-CN': '参与共建新功能或改进代码，打开贡献指南与 PR 入口', 'zh-TW': '參與共建新功能或改進程式碼，開啟貢獻指南與 PR 入口', en: 'Contribute new features or code improvements via CONTRIBUTING.md & PRs' },
  'quickPortal.prCompareLink': { 'zh-CN': '直接发起 PR', 'zh-TW': '直接發起 PR', en: 'Open PR Compare' },
  'quickPortal.prCompareTooltip': { 'zh-CN': '直达 GitHub compare 页面发起 Pull Request', 'zh-TW': '直達 GitHub compare 頁面發起 Pull Request', en: 'Open GitHub compare page to start a Pull Request' },
  'quickPortal.settings.title': { 'zh-CN': '社区共建与意见直通车', 'zh-TW': '社群共建與意見直通車', en: 'Community Feedback & PR Portal' },
  'quickPortal.settings.desc': { 'zh-CN': '发现问题、有好点子或想亲自加功能？直达 GitHub 共建，或复制提示词让 AI 帮你按规范提 PR', 'zh-TW': '發現問題、有好點子或想親自加功能？直達 GitHub 共建，或複製提示詞讓 AI 幫你按規範提 PR', en: 'Spot a bug, have an idea, or want to add a feature? Jump to GitHub or copy an AI prompt to craft a compliant PR' },
  'quickPortal.settings.issueBtn': { 'zh-CN': '提意见 / 报问题 (Issue)', 'zh-TW': '提意見 / 報問題 (Issue)', en: 'Feedback / Report Bug (Issue)' },
  'quickPortal.settings.prBtn': { 'zh-CN': '加新功能 / 提代码 (PR)', 'zh-TW': '加新功能 / 提程式碼 (PR)', en: 'Add Feature / Code (PR)' },
  'quickPortal.settings.guestbookBtn': { 'zh-CN': '社区留言板 (#161)', 'zh-TW': '社群留言板 (#161)', en: 'Community Guestbook (#161)' },
  'quickPortal.settings.guestbookTooltip': { 'zh-CN': '前往社区许愿交流楼 (#161) 自由留言讨论', 'zh-TW': '前往社群許願交流樓 (#161) 自由留言討論', en: 'Visit the community guestbook thread (#161) to share wishes and discuss ideas' },
  'quickPortal.settings.copyAiPromptBtn': { 'zh-CN': '复制 AI 提 PR 提示词', 'zh-TW': '複製 AI 提 PR 提示詞', en: 'Copy AI PR Prompt' },
  'quickPortal.settings.copyAiPromptTooltip': { 'zh-CN': '复制引导 Antigravity Agent 按仓库规范开发、构建、测试并提 PR 的快捷提示词', 'zh-TW': '複製引導 Antigravity Agent 按倉庫規範開發、建置、測試並提 PR 的快捷提示詞', en: 'Copy a concise prompt guiding your Antigravity Agent to build, test, and open a compliant PR' },
  'quickPortal.settings.copied': { 'zh-CN': '已复制提示词 ✓', 'zh-TW': '已複製提示詞 ✓', en: 'Prompt Copied ✓' },
  'quickPortal.settings.copyFailed': { 'zh-CN': '复制失败，请手动重试', 'zh-TW': '複製失敗，請手動重試', en: 'Copy failed, please retry' },
  'quickPortal.issueBodyHeading': { 'zh-CN': '### 你的意见或遇到的问题 (Your Feedback / Issue)', 'zh-TW': '### 你的意見或遇到的問題 (Your Feedback / Issue)', en: '### Your Feedback / Issue' },
  'quickPortal.aiPrPrompt': { 'zh-CN': '请帮我为 Antigravity Context Viewer ({repoUrl}) 开发新功能并提交 Pull Request（当前参考环境：v{version} | {runtimeMode} | {platform}）：\n1. 先阅读仓库根目录的 AGENTS.md 与 CONTRIBUTING.md，遵循代码结构、i18n 与提交规范。\n2. 需求说明：[请在这里描述你想新增的功能或改进点]。\n3. 修改 src/renderer/ 后运行 npm run build:renderer，并同步补齐全部 21 国语言包。\n4. 依次运行 node scripts/check-locales.js --check、node scripts/check-i18n-strict.js、node scripts/check-clean.js --no-release 与 npm test，确保全部通过。\n5. 新建特性分支提交代码，并在 PR 正文中按 .github/pull_request_template.md 附上任务勾选清单 (- [x])。', 'zh-TW': '請幫我為 Antigravity Context Viewer ({repoUrl}) 開發新功能並提交 Pull Request（目前參考環境：v{version} | {runtimeMode} | {platform}）：\n1. 先閱讀倉庫根目錄的 AGENTS.md 與 CONTRIBUTING.md，遵循程式碼結構、i18n 與提交規範。\n2. 需求說明：[請在這裡描述你想新增的功能或改進點]。\n3. 修改 src/renderer/ 後執行 npm run build:renderer，並同步補齊全部 21 國語言包。\n4. 依序執行 node scripts/check-locales.js --check、node scripts/check-i18n-strict.js、node scripts/check-clean.js --no-release 與 npm test，確保全部通過。\n5. 新建特性分支提交程式碼，並在 PR 正文中按 .github/pull_request_template.md 附上任務勾選清單 (- [x])。', en: 'Please help me implement a new feature and open a Pull Request for Antigravity Context Viewer ({repoUrl}) (Reference env: v{version} | {runtimeMode} | {platform}):\n1. Read AGENTS.md and CONTRIBUTING.md at the repository root first and follow all architecture, i18n, and PR guidelines.\n2. Feature request: [Describe the feature or improvement you want here].\n3. After editing src/renderer/, run npm run build:renderer and keep all 21 locale packs complete.\n4. Run node scripts/check-locales.js --check, node scripts/check-i18n-strict.js, node scripts/check-clean.js --no-release, and npm test until everything passes.\n5. Commit on a feature branch and include the Markdown task checklist (- [x]) from .github/pull_request_template.md in the PR body.' },
  'quickPortal.modal.title': { 'zh-CN': '社区直通提交工作台', 'zh-TW': '社群直通提交工作台', en: 'Community Submission Studio' },
  'quickPortal.modal.closeAria': { 'zh-CN': '关闭社区提交工作台', 'zh-TW': '關閉社群提交工作台', en: 'Close community submission studio' },
  'quickPortal.modal.tabIssue': { 'zh-CN': '提意见 · Issue', 'zh-TW': '提意見 · Issue', en: 'Feedback · Issue' },
  'quickPortal.modal.tabPr': { 'zh-CN': '加功能 · PR', 'zh-TW': '加功能 · PR', en: 'Add Feature · PR' },
  'quickPortal.modal.statusChecking': { 'zh-CN': '正在检测本机 GitHub 直发通道...', 'zh-TW': '正在偵測本機 GitHub 直發通道...', en: 'Checking local GitHub direct submission channel...' },
  'quickPortal.modal.statusGhReady': { 'zh-CN': '已连接本机 GitHub (@{login}) · 可在插件内一键直发', 'zh-TW': '已連線本機 GitHub (@{login}) · 可在插件內一鍵直發', en: 'Connected to local GitHub (@{login}) · Direct in-app submit ready' },
  'quickPortal.modal.statusGhReadyAnon': { 'zh-CN': '已连接本机 GitHub CLI · 可在插件内一键直发', 'zh-TW': '已連線本機 GitHub CLI · 可在插件內一鍵直發', en: 'Connected to local GitHub CLI · Direct in-app submit ready' },
  'quickPortal.modal.statusOAuthReady': { 'zh-CN': '✓ 已连接 @{login} · 可直接在插件内发送', 'zh-TW': '✓ 已連線 @{login} · 可直接在插件內送出', en: '✓ Connected @{login} · Direct in-app submit ready' },
  'quickPortal.modal.statusOAuthReadyAnon': { 'zh-CN': '✓ 已通过浏览器验证 GitHub · 可直接在插件内发送', 'zh-TW': '✓ 已透過瀏覽器驗證 GitHub · 可直接在插件內送出', en: '✓ Verified GitHub via browser · Direct in-app submit ready' },
  'quickPortal.modal.statusTokenReady': { 'zh-CN': '已启用本地 GitHub Token · 可在插件内一键直发', 'zh-TW': '已啟用本地 GitHub Token · 可在插件內一鍵直發', en: 'Local GitHub Token enabled · Direct in-app submit ready' },
  'quickPortal.modal.statusFallback': { 'zh-CN': '尚未连接 GitHub · 可点下方「浏览器一键验证」免密直发，或直接带内容跳网页 / 去 X 提需求', 'zh-TW': '尚未連線 GitHub · 可點下方「瀏覽器一鍵驗證」免密直發，或直接帶內容跳網頁 / 去 X 提需求', en: 'Not connected yet · Use one-click browser auth for passwordless in-app sending, or submit via GitHub Web / X below' },
  'quickPortal.modal.refreshStatus': { 'zh-CN': '重新检测', 'zh-TW': '重新偵測', en: 'Recheck' },
  'quickPortal.modal.browserAuthBtn': { 'zh-CN': '浏览器一键验证 GitHub（免输密码，验证一次永久直发）', 'zh-TW': '瀏覽器一鍵驗證 GitHub（免輸密碼，驗證一次永久直發）', en: 'One-click Browser Auth with GitHub (Passwordless, send in-app forever)' },
  'quickPortal.modal.browserAuthStarting': { 'zh-CN': '正在向 GitHub 申请一次性设备验证码...', 'zh-TW': '正在向 GitHub 申請一次性裝置驗證碼...', en: 'Requesting one-time device code from GitHub...' },
  'quickPortal.modal.browserAuthTitle': { 'zh-CN': '在已登录的常用浏览器中粘贴下方验证码并点击 Continue -> Authorize', 'zh-TW': '在已登入的常用瀏覽器中貼上下方驗證碼並點擊 Continue -> Authorize', en: 'Paste this code in your signed-in browser and click Continue -> Authorize' },
  'quickPortal.modal.browserAuthCodeCopied': { 'zh-CN': '✓ 验证码已自动复制，正在等待你在浏览器中点击授权...', 'zh-TW': '✓ 驗證碼已自動複製，正在等待你在瀏覽器中點擊授權...', en: '✓ Code copied automatically; waiting for browser authorization...' },
  'quickPortal.modal.browserAuthWaiting': { 'zh-CN': '请点击复制验证码并在浏览器完成授权，授权后将自动生效', 'zh-TW': '請點擊複製驗證碼並在瀏覽器完成授權，授權後將自動生效', en: 'Copy the code and authorize in your browser; connection updates automatically' },
  'quickPortal.modal.browserAuthCopyCode': { 'zh-CN': '复制验证码', 'zh-TW': '複製驗證碼', en: 'Copy Code' },
  'quickPortal.modal.browserAuthCopied': { 'zh-CN': '✓ 已复制', 'zh-TW': '✓ 已複製', en: '✓ Copied' },
  'quickPortal.modal.browserAuthOpenPage': { 'zh-CN': '打开 GitHub 验证页', 'zh-TW': '開啟 GitHub 驗證頁', en: 'Open GitHub Auth Page' },
  'quickPortal.modal.browserAuthCancel': { 'zh-CN': '取消验证', 'zh-TW': '取消驗證', en: 'Cancel' },
  'quickPortal.modal.browserAuthSuccess': { 'zh-CN': '✓ GitHub 验证成功 (@{login})，现在可直接点击主按钮在插件内发送', 'zh-TW': '✓ GitHub 驗證成功 (@{login})，現在可直接點擊主按鈕在插件內送出', en: '✓ GitHub verified (@{login}). You can now submit directly in-app' },
  'quickPortal.modal.browserAuthExpired': { 'zh-CN': '验证码已过期，请重新点击「浏览器一键验证 GitHub」', 'zh-TW': '驗證碼已過期，請重新點擊「瀏覽器一鍵驗證 GitHub」', en: 'Verification code expired. Click one-click browser auth to retry' },
  'quickPortal.modal.browserAuthDenied': { 'zh-CN': '已取消 GitHub 浏览器授权，可随时重试或直接跳网页 / 去 X 提需求', 'zh-TW': '已取消 GitHub 瀏覽器授權，可隨時重試或直接跳網頁 / 去 X 提需求', en: 'Browser authorization was cancelled. Retry anytime or submit via Web / X' },
  'quickPortal.modal.browserAuthFailed': { 'zh-CN': '浏览器一键验证暂未连上 GitHub，仍可直接带已填内容跳网页提交或去 X 提需求', 'zh-TW': '瀏覽器一鍵驗證暫未連上 GitHub，仍可直接帶已填內容跳網頁送出或去 X 提需求', en: 'Could not start GitHub browser auth. Your draft is safe; submit via GitHub Web or X' },
  'quickPortal.modal.disconnectAuth': { 'zh-CN': '断开连接', 'zh-TW': '中斷連線', en: 'Disconnect' },
  'quickPortal.modal.disconnectedHint': { 'zh-CN': '已断开本地 GitHub 浏览器授权', 'zh-TW': '已中斷本地 GitHub 瀏覽器授權', en: 'Disconnected local GitHub browser authorization' },
  'quickPortal.modal.tokenToggle': { 'zh-CN': '可选：使用 GitHub Token 直发', 'zh-TW': '可選：使用 GitHub Token 直發', en: 'Optional: Direct submit with GitHub Token' },
  'quickPortal.modal.tokenPlaceholder': { 'zh-CN': '输入 GitHub PAT（仅存本机或单次使用，需 public_repo / issues 权限）', 'zh-TW': '輸入 GitHub PAT（僅存本機或單次使用，需 public_repo / issues 權限）', en: 'Enter GitHub PAT (local-only or one-time use; requires public_repo / issues scope)' },
  'quickPortal.modal.tokenSaveLabel': { 'zh-CN': '保存到本机设置', 'zh-TW': '儲存到本機設定', en: 'Save locally in settings' },
  'quickPortal.modal.tokenClearBtn': { 'zh-CN': '清除已存 Token', 'zh-TW': '清除已存 Token', en: 'Clear saved Token' },
  'quickPortal.modal.catFeedback': { 'zh-CN': '意见建议', 'zh-TW': '意見建議', en: 'Feedback' },
  'quickPortal.modal.catBug': { 'zh-CN': 'Bug 反馈', 'zh-TW': 'Bug 回報', en: 'Bug Report' },
  'quickPortal.modal.catFeature': { 'zh-CN': '功能许愿', 'zh-TW': '功能許願', en: 'Feature Idea' },
  'quickPortal.modal.issueTitleLabel': { 'zh-CN': '标题', 'zh-TW': '標題', en: 'Title' },
  'quickPortal.modal.issueTitlePlaceholder': { 'zh-CN': '简明描述你的建议或遇到的问题（3-200 字）', 'zh-TW': '簡明描述你的建議或遇到的問題（3-200 字）', en: 'Summarize your suggestion or issue (3-200 chars)' },
  'quickPortal.modal.issueBodyLabel': { 'zh-CN': '详细内容', 'zh-TW': '詳細內容', en: 'Details' },
  'quickPortal.modal.issueBodyPlaceholder': { 'zh-CN': '补充背景、复现步骤或期望效果（发送时自动附带下方脱敏环境标识）', 'zh-TW': '補充背景、重現步驟或期望效果（發送時自動附帶下方脫敏環境標識）', en: 'Add context, steps to reproduce, or expected behavior (sanitized env signature attached automatically)' },
  'quickPortal.modal.envBadgeLabel': { 'zh-CN': '脱敏环境标识', 'zh-TW': '脫敏環境標識', en: 'Sanitized env' },
  'quickPortal.modal.issueSubmitDirect': { 'zh-CN': '直接在插件内发送 Issue', 'zh-TW': '直接在插件內發送 Issue', en: 'Send Issue in App' },
  'quickPortal.modal.issueSubmitWeb': { 'zh-CN': '带已填内容打开 GitHub 提交', 'zh-TW': '帶已填內容開啟 GitHub 提交', en: 'Open Pre-filled GitHub Issue' },
  'quickPortal.modal.openInBrowser': { 'zh-CN': '带已写内容跳 GitHub 网页提交', 'zh-TW': '帶已寫內容跳 GitHub 網頁提交', en: 'Open Pre-filled GitHub Web' },
  'quickPortal.modal.xChannelBtn': { 'zh-CN': '去 X (@nan_elvis) 提需求', 'zh-TW': '去 X (@nan_elvis) 提需求', en: 'Request on X (@nan_elvis)' },
  'quickPortal.modal.xOpenedHint': { 'zh-CN': '已为你打开 X (@nan_elvis)，可直接发帖或评论提需求', 'zh-TW': '已為你開啟 X (@nan_elvis)，可直接發文或留言提需求', en: 'Opened X (@nan_elvis) so you can post or reply with your request' },
  'quickPortal.modal.submitting': { 'zh-CN': '正在发送至 GitHub...', 'zh-TW': '正在發送至 GitHub...', en: 'Sending to GitHub...' },
  'quickPortal.modal.issueSuccessTitle': { 'zh-CN': '已发送成功 #{num}', 'zh-TW': '已發送成功 #{num}', en: 'Sent successfully #{num}' },
  'quickPortal.modal.prSuccessTitle': { 'zh-CN': 'PR 已创建成功 #{num}', 'zh-TW': 'PR 已建立成功 #{num}', en: 'PR created successfully #{num}' },
  'quickPortal.modal.openCreated': { 'zh-CN': '打开查看', 'zh-TW': '開啟查看', en: 'View on GitHub' },
  'quickPortal.modal.submitAnother': { 'zh-CN': '再提一条', 'zh-TW': '再提一條', en: 'Submit Another' },
  'quickPortal.modal.prHeadLabel': { 'zh-CN': '你的 Fork 与分支', 'zh-TW': '你的 Fork 與分支', en: 'Your Fork & Branch' },
  'quickPortal.modal.prHeadPlaceholder': { 'zh-CN': '例如 yourname:feat/my-feature', 'zh-TW': '例如 yourname:feat/my-feature', en: 'e.g. yourname:feat/my-feature' },
  'quickPortal.modal.prBaseLabel': { 'zh-CN': '目标分支', 'zh-TW': '目標分支', en: 'Target base' },
  'quickPortal.modal.prTitleLabel': { 'zh-CN': 'PR 标题', 'zh-TW': 'PR 標題', en: 'PR Title' },
  'quickPortal.modal.prTitlePlaceholder': { 'zh-CN': '例如 feat(ui): add inline community composer', 'zh-TW': '例如 feat(ui): add inline community composer', en: 'e.g. feat(ui): add inline community composer' },
  'quickPortal.modal.prBodyLabel': { 'zh-CN': '改动说明与测试结果', 'zh-TW': '改動說明與測試結果', en: 'Changes & Verification' },
  'quickPortal.modal.prBodyPlaceholder': { 'zh-CN': '说明本次变更要点、影响范围与本地测试结果', 'zh-TW': '說明本次變更要點、影響範圍與本地測試結果', en: 'Describe key changes, scope, and local verification results' },
  'quickPortal.modal.prChecklistHint': { 'zh-CN': '提交时自动补齐 .github/pull_request_template.md 任务清单 (- [x])', 'zh-TW': '提交時自動補齊 .github/pull_request_template.md 任務清單 (- [x])', en: 'Automatically append .github/pull_request_template.md task checklist (- [x])' },
  'quickPortal.modal.prSubmitDirect': { 'zh-CN': '直接在插件内发起 PR', 'zh-TW': '直接在插件內發起 PR', en: 'Create PR in App' },
  'quickPortal.modal.prSubmitWeb': { 'zh-CN': '带内容打开 Compare 预填页', 'zh-TW': '帶內容開啟 Compare 預填頁', en: 'Open Pre-filled PR Compare' },
  'quickPortal.modal.prWebCompareLink': { 'zh-CN': '在浏览器打开 Compare 预填页', 'zh-TW': '在瀏覽器開啟 Compare 預填頁', en: 'Open Compare in Browser' },
  'quickPortal.modal.aiHelperHeading': { 'zh-CN': '还没写代码？一键让 AI 帮写并按规范提 PR', 'zh-TW': '還沒寫程式碼？一鍵讓 AI 幫寫並按規範提 PR', en: 'No code yet? Let AI build and prepare a compliant PR' },
  'quickPortal.modal.copyAiCodePrompt': { 'zh-CN': '复制 AI 写代码提 PR 提示词', 'zh-TW': '複製 AI 寫程式碼提 PR 提示詞', en: 'Copy AI Code & PR Prompt' },
  'quickPortal.modal.viewContributing': { 'zh-CN': '查看 CONTRIBUTING 共建指南', 'zh-TW': '查看 CONTRIBUTING 共建指南', en: 'View CONTRIBUTING Guide' },
  'quickPortal.modal.errTitleRange': { 'zh-CN': '标题长度需在 3 到 200 个字符之间', 'zh-TW': '標題長度需在 3 到 200 個字元之間', en: 'Title must be between 3 and 200 characters' },
  'quickPortal.modal.errBodyRange': { 'zh-CN': '内容长度需在 3 到 15000 个字符之间', 'zh-TW': '內容長度需在 3 到 15000 個字元之間', en: 'Description must be between 3 and 15,000 characters' },
  'quickPortal.modal.errHeadFormat': { 'zh-CN': '请填写合法的 Fork 与分支格式，例如 yourname:feat/my-feature', 'zh-TW': '請填寫合法的 Fork 與分支格式，例如 yourname:feat/my-feature', en: 'Enter a valid fork and branch like yourname:feat/my-feature' },
  'quickPortal.modal.errDirectFallback': { 'zh-CN': '插件内直发未成功，已保留你刚填写的全部内容，可点「用浏览器打开」继续提交', 'zh-TW': '插件內直發未成功，已保留你剛填寫的全部內容，可點「用瀏覽器開啟」繼續提交', en: 'Direct submit did not succeed. Your text is preserved; click Open in Browser to continue' },
  'quickPortal.modal.webOpenedHint': { 'zh-CN': '已携带你填写的内容打开 GitHub 提交页', 'zh-TW': '已攜帶你填寫的內容開啟 GitHub 提交頁', en: 'Opened GitHub submission page with your draft pre-filled' },
  'quickPortal.modal.tokenCleared': { 'zh-CN': '已清除本地保存的 GitHub Token', 'zh-TW': '已清除本地儲存的 GitHub Token', en: 'Cleared locally saved GitHub Token' },
  'composerGlow.disableHalo.title': { 'zh-CN': '去除光晕', 'zh-TW': '去除光暈', en: 'Remove outer halo' },
  'composerGlow.disableHalo.desc': { 'zh-CN': '隐藏外围柔和光晕，仅保留边缘四色光线线条', 'zh-TW': '隱藏外圍柔和光暈，僅保留邊緣四色光線線條', en: 'Hide the soft outer bloom and keep only the crisp border light line' },
  'composerGlow.preview.label': { 'zh-CN': '实时预览', 'zh-TW': '即時預覽', en: 'Live preview' },
  'composerGlow.preview.placeholder': { 'zh-CN': '输入任何问题，实时预览四色流光与外晕效果', 'zh-TW': '輸入任何問題，即時預覽四色流光與外暈效果', en: 'Ask anything to preview the live four-color border glow' },
  'composerGlow.preview.sendTest': { 'zh-CN': '测试发送', 'zh-TW': '測試傳送', en: 'Test send' },
  'composerGlow.preview.disabledHint': { 'zh-CN': '输入框流光已关闭', 'zh-TW': '輸入框流光已關閉', en: 'Composer glow is off' },
  'composerGlow.advanced.title': { 'zh-CN': '高级光学与配色参数', 'zh-TW': '進階光學與配色參數', en: 'Advanced optics and color tuning' },
  'composerGlow.advanced.desc': { 'zh-CN': '展开调节四色权重、环绕周期、光带占比、灯丝线宽、外晕强度与打字微脉冲', 'zh-TW': '展開調節四色權重、環繞週期、光帶占比、燈絲線寬、外暈強度與打字微脈衝', en: 'Expand to tune color weights, cycle period, arc ratio, line width, glow intensity and typing pulse' },
  'composerGlow.advanced.expand': { 'zh-CN': '展开参数', 'zh-TW': '展開參數', en: 'Expand' },
  'composerGlow.advanced.collapse': { 'zh-CN': '收起参数', 'zh-TW': '收起參數', en: 'Collapse' },
  'composerGlow.weights.title': { 'zh-CN': '四色权重配比', 'zh-TW': '四色權重配比', en: 'Four-color weight balance' },
  'composerGlow.weights.desc': { 'zh-CN': '蓝绿黄红按比例实时归一化，右侧百分比与实际着色器保持一致', 'zh-TW': '藍綠黃紅依比例即時歸一化，右側百分比與實際著色器保持一致', en: 'Blue, green, yellow and red normalize together in real time across preview and shader' },
  'composerGlow.color.blue': { 'zh-CN': '谷歌蓝', 'zh-TW': '谷歌藍', en: 'Google Blue' },
  'composerGlow.color.green': { 'zh-CN': '谷歌绿', 'zh-TW': '谷歌綠', en: 'Google Green' },
  'composerGlow.color.yellow': { 'zh-CN': '谷歌黄', 'zh-TW': '谷歌黃', en: 'Google Yellow' },
  'composerGlow.color.red': { 'zh-CN': '谷歌红', 'zh-TW': '谷歌紅', en: 'Google Red' },
  'composerGlow.period.title': { 'zh-CN': '环绕周期', 'zh-TW': '環繞週期', en: 'Cycle period' },
  'composerGlow.period.desc': { 'zh-CN': '光带沿输入框完整环绕一圈所需时间，与流动速度联动，范围 0.8 至 16.0 秒', 'zh-TW': '光帶沿輸入框完整環繞一圈所需時間，與流動速度聯動，範圍 0.8 至 16.0 秒', en: 'Duration for one full loop around the composer, synced with flow speed, from 0.8 to 16.0 seconds' },
  'composerGlow.arc.title': { 'zh-CN': '光带占比', 'zh-TW': '光帶占比', en: 'Arc coverage' },
  'composerGlow.arc.desc': { 'zh-CN': '彗星光带覆盖周长的比例，仅彗星样式生效，切回时保留原值', 'zh-TW': '彗星光帶覆蓋周長的比例，僅彗星樣式生效，切回時保留原值', en: 'Perimeter share covered by the comet arc; active in Comet style and preserved when switching' },
  'composerGlow.lineWidth.title': { 'zh-CN': '灯丝线宽', 'zh-TW': '燈絲線寬', en: 'Filament width' },
  'composerGlow.lineWidth.desc': { 'zh-CN': '输入框边缘高光灯丝芯的粗细，范围 1.0 至 4.0 像素', 'zh-TW': '輸入框邊緣高光燈絲芯的粗細，範圍 1.0 至 4.0 像素', en: 'Core filament thickness along the border, from 1.0 to 4.0 px' },
  'composerGlow.intensity.title': { 'zh-CN': '外晕强度', 'zh-TW': '外暈強度', en: 'Glow intensity' },
  'composerGlow.intensity.desc': { 'zh-CN': '控制外围光晕亮度与扩散范围，调低收紧贴边，设为 0 仅保留光线，范围 0.0 至 2.0 倍', 'zh-TW': '控制外圍光暈亮度與擴散範圍，調低收緊貼邊，設為 0 僅保留光線，範圍 0.0 至 2.0 倍', en: 'Control outer halo strength and spread from 0.0x to 2.0x; set to 0 for line only' },
  'composerGlow.typingPulse.title': { 'zh-CN': '打字微脉冲', 'zh-TW': '打字微脈衝', en: 'Typing pulse' },
  'composerGlow.typingPulse.desc': { 'zh-CN': '键入内容时为流光叠加轻微提速与柔光呼吸反馈', 'zh-TW': '鍵入內容時為流光疊加輕微提速與柔光呼吸回饋', en: 'Add a subtle speed and glow lift while typing in the composer' },
  'composerGlow.reset.title': { 'zh-CN': '恢复默认参数', 'zh-TW': '恢復預設參數', en: 'Reset defaults' },
  'composerGlow.reset.desc': { 'zh-CN': '仅将输入框流光各项参数恢复为初始默认值，不影响其他插件设置', 'zh-TW': '僅將輸入框流光各項參數恢復為初始預設值，不影響其他外掛設定', en: 'Restore only composer glow parameters to defaults without changing other preferences' },
  'composerGlow.reset.btn': { 'zh-CN': '恢复默认参数', 'zh-TW': '恢復預設參數', en: 'Reset to Defaults' },
  'composerGlow.reset.done': { 'zh-CN': '已恢复输入框流光默认参数', 'zh-TW': '已恢復輸入框流光預設參數', en: 'Composer glow defaults restored' },
  'sidebarQuickPin.pin': { 'zh-CN': '置顶会话', 'zh-TW': '置頂會話', en: 'Pin conversation' },
  'sidebarQuickPin.unpin': { 'zh-CN': '取消置顶', 'zh-TW': '取消置頂', en: 'Unpin conversation' },

  'typingPredictionFx.group.title': { 'zh-CN': '打字预测光效', 'zh-TW': '打字預測光效', en: 'Typing Prediction Glow' },
  'typingPredictionFx.enabled.title': { 'zh-CN': '启用打字预测光效', 'zh-TW': '啟用打字預測光效', en: 'Enable typing prediction glow' },
  'typingPredictionFx.enabled.desc': { 'zh-CN': '在聊天输入框光标处渲染体积探照光束、漂浮星尘与预测字渐隐增强，关闭后立即停帧并保留当前参数', 'zh-TW': '在聊天輸入框游標處渲染體積探照光束、漂浮星塵與預測字漸隱增強，關閉後立即停幀並保留目前參數', en: 'Render volumetric searchlight cursor, stardust and inline prediction glow inside the composer; turning off pauses frames while keeping parameters' },
  'typingPredictionFx.predictEnabled.title': { 'zh-CN': '启用智能续写预测', 'zh-TW': '啟用智慧續寫預測', en: 'Enable smart typing prediction' },
  'typingPredictionFx.predictEnabled.desc': { 'zh-CN': '打字停顿或聚焦空框时在光标处显示灰色续写与追问建议，按 Tab 无损采纳且可单独搭配光效开关', 'zh-TW': '打字停頓或聚焦空框時在游標處顯示灰色續寫與追問建議，按 Tab 無損採納且可單獨搭配光效開關', en: 'Show inline gray completions while pausing or focusing an empty composer, accept losslessly with Tab, and combine freely with beam glow' },
  'typingPredictionFx.predictBackend.title': { 'zh-CN': '预测推理后端', 'zh-TW': '預測推理後端', en: 'Prediction inference backend' },
  'typingPredictionFx.predictBackend.desc': { 'zh-CN': '选择实时续写与空框预测的推理通道，支持复用模型提供方、本地 Ollama 或纯本地零请求补全', 'zh-TW': '選擇即時續寫與空框預測的推理通道，支援複用模型提供方、本機 Ollama 或純本機零請求補全', en: 'Choose the backend for inline completion and next-prompt prediction, including Model Providers, local Ollama or zero-request local mode' },
  'typingPredictionFx.predictBackend.hostAccount': { 'zh-CN': '当前主账号', 'zh-TW': '目前主帳號', en: 'Host Account' },
  'typingPredictionFx.predictBackend.externalModels': { 'zh-CN': '模型提供方', 'zh-TW': '模型提供方', en: 'Model Providers' },
  'typingPredictionFx.predictBackend.customEndpoint': { 'zh-CN': '自定义端点 / Ollama', 'zh-TW': '自訂端點 / Ollama', en: 'Custom Endpoint / Ollama' },
  'typingPredictionFx.predictBackend.localOnly': { 'zh-CN': '仅本地补全', 'zh-TW': '僅本機補全', en: 'Local Only · 0 Requests' },
  'typingPredictionFx.predictExternalModel.title': { 'zh-CN': '指定预测模型', 'zh-TW': '指定預測模型', en: 'Prediction model' },
  'typingPredictionFx.predictExternalModel.desc': { 'zh-CN': '复用已录入的模型提供方轻量模型，无需开启全局槽位替换', 'zh-TW': '複用已錄入的模型提供方輕量模型，無需開啟全域槽位替換', en: 'Reuse a lightweight model configured in Model Providers without enabling global slot replacement' },
  'typingPredictionFx.predictExternalModel.auto': { 'zh-CN': '自动优选轻量模型', 'zh-TW': '自動優選輕量模型', en: 'Auto-pick lightweight model' },
  'typingPredictionFx.predictExternalModel.emptyHint': { 'zh-CN': '当前尚未配置可用模型提供方，可前往模型提供方页面添加', 'zh-TW': '目前尚未設定可用模型提供方，可前往模型提供方頁面新增', en: 'No configured model providers found yet. Add one in Model Providers' },
  'typingPredictionFx.predictExternalModel.openModelsBtn': { 'zh-CN': '前往模型提供方', 'zh-TW': '前往模型提供方', en: 'Open Model Providers' },
  'typingPredictionFx.predictCustomEndpoint.title': { 'zh-CN': '自定义端点与本地 Ollama', 'zh-TW': '自訂端點與本機 Ollama', en: 'Custom endpoint and local Ollama' },
  'typingPredictionFx.predictCustomEndpoint.desc': { 'zh-CN': '填写 OpenAI Chat Completions 兼容地址与模型名，本机 Ollama 与 LM Studio 可留空 API Key 离线运行', 'zh-TW': '填寫 OpenAI Chat Completions 相容位址與模型名稱，本機 Ollama 與 LM Studio 可留空 API Key 離線執行', en: 'Enter an OpenAI Chat Completions compatible URL and model ID; leave API Key empty for local Ollama or LM Studio' },
  'typingPredictionFx.predictCustomEndpoint.baseUrlLabel': { 'zh-CN': 'Base URL', 'zh-TW': 'Base URL', en: 'Base URL' },
  'typingPredictionFx.predictCustomEndpoint.modelLabel': { 'zh-CN': 'Model ID', 'zh-TW': 'Model ID', en: 'Model ID' },
  'typingPredictionFx.predictCustomEndpoint.apiKeyLabel': { 'zh-CN': 'API Key', 'zh-TW': 'API Key', en: 'API Key' },
  'typingPredictionFx.predictCustomEndpoint.apiKeyPlaceholder': { 'zh-CN': '本地 Ollama / LM Studio 可留空', 'zh-TW': '本機 Ollama / LM Studio 可留空', en: 'Optional for local Ollama / LM Studio' },
  'typingPredictionFx.generation.title': { 'zh-CN': '高级预测参数', 'zh-TW': '進階預測參數', en: 'Advanced prediction settings' },
  'typingPredictionFx.generation.effort': { 'zh-CN': '推理强度', 'zh-TW': '推理強度', en: 'Reasoning effort' },
  'typingPredictionFx.generation.default': { 'zh-CN': '模型默认', 'zh-TW': '模型預設值', en: 'Model default' },
  'typingPredictionFx.generation.next': { 'zh-CN': '下一句预测 Token 上限', 'zh-TW': '下一句預測 Token 上限', en: 'Next message token limit' },
  'typingPredictionFx.generation.inline': { 'zh-CN': '实时补全 Token 上限', 'zh-TW': '即時補全 Token 上限', en: 'Inline completion token limit' },
  'typingPredictionFx.generation.truncated': { 'zh-CN': '模型在生成建议前已达到输出上限。请提高对应的 Token 上限或降低推理强度。', 'zh-TW': '模型已達輸出上限，未產生建議。請提高對應的 Token 上限或降低推理強度。', en: 'The model reached the output limit before producing a suggestion. Raise the token limit or lower the reasoning effort.' },
  'typingPredictionFx.predictStrictIsolation.title': { 'zh-CN': '严格隔离主账号', 'zh-TW': '嚴格隔離主帳號', en: 'Strict host account isolation' },
  'typingPredictionFx.predictStrictIsolation.desc': { 'zh-CN': '外部接口超时或失败时直接静默弃权，禁止回退调用 CloudCode 或主账号模型，零风控零主号额度消耗', 'zh-TW': '外部介面逾時或失敗時直接靜默棄權，禁止回退呼叫 CloudCode 或主帳號模型，零風控零主號額度消耗', en: 'Abstain silently if the external endpoint fails or times out without ever falling back to CloudCode or your host account' },
  'typingPredictionFx.triggerMode.title': { 'zh-CN': '光束触发模式', 'zh-TW': '光束觸發模式', en: 'Beam trigger mode' },
  'typingPredictionFx.triggerMode.desc': { 'zh-CN': '控制光束在聚焦输入时常显或仅在出现原生预测字时点亮', 'zh-TW': '控制光束在聚焦輸入時常顯或僅於出現原生預測字時點亮', en: 'Choose whether the beam lights up on focus or only when native inline predictions appear' },
  'typingPredictionFx.triggerMode.alwaysFocus': { 'zh-CN': '打字即亮', 'zh-TW': '打字即亮', en: 'On Typing' },
  'typingPredictionFx.triggerMode.predictionOnly': { 'zh-CN': '仅预测字时亮', 'zh-TW': '僅預測字時亮', en: 'Prediction Only' },
  'typingPredictionFx.palette.title': { 'zh-CN': '光束色板', 'zh-TW': '光束色板', en: 'Beam palette' },
  'typingPredictionFx.palette.desc': { 'zh-CN': '12 套精选光束与星尘配色，自动适配深浅双主题并即时生效', 'zh-TW': '12 套精選光束與星塵配色，自動適配深淺雙主題並即時生效', en: '12 curated beam and stardust palettes adapted for dark and light themes in real time' },
  'typingPredictionFx.paletteCat.classic': { 'zh-CN': '经典', 'zh-TW': '經典', en: 'Classic' },
  'typingPredictionFx.paletteCat.vendor': { 'zh-CN': '智能体与工具', 'zh-TW': '智慧體與工具', en: 'Tools & Harnesses' },
  'typingPredictionFx.paletteCat.spectrum': { 'zh-CN': '组合光谱', 'zh-TW': '組合光譜', en: 'Spectrum' },
  'typingPredictionFx.palette.starlight': { 'zh-CN': '星雾蓝白', 'zh-TW': '星霧藍白', en: 'Starlight Blue' },
  'typingPredictionFx.palette.google': { 'zh-CN': 'Google', 'zh-TW': 'Google', en: 'Google' },
  'typingPredictionFx.palette.silver': { 'zh-CN': '极简银白', 'zh-TW': '極簡銀白', en: 'Minimal Silver' },
  'typingPredictionFx.palette.mint': { 'zh-CN': '薄荷霓虹', 'zh-TW': '薄荷霓虹', en: 'Mint Neon' },
  'typingPredictionFx.palette.claude': { 'zh-CN': 'CC', 'zh-TW': 'CC', en: 'CC' },
  'typingPredictionFx.palette.gpt': { 'zh-CN': 'Codex', 'zh-TW': 'Codex', en: 'Codex' },
  'typingPredictionFx.palette.deepseek': { 'zh-CN': 'Harness', 'zh-TW': 'Harness', en: 'Harness' },
  'typingPredictionFx.palette.aurora': { 'zh-CN': '极光青紫', 'zh-TW': '極光青紫', en: 'Aurora Cyan Violet' },
  'typingPredictionFx.palette.sunset': { 'zh-CN': '日落熔金', 'zh-TW': '日落熔金', en: 'Sunset Molten Gold' },
  'typingPredictionFx.palette.gold': { 'zh-CN': '流光彩金', 'zh-TW': '流光彩金', en: 'Iridescent Gold' },
  'typingPredictionFx.palette.cyber': { 'zh-CN': '赛博霓虹', 'zh-TW': '賽博霓虹', en: 'Cyber Neon' },
  'typingPredictionFx.palette.sakura': { 'zh-CN': '樱落微粉', 'zh-TW': '櫻落微粉', en: 'Sakura Blush' },
  'typingPredictionFx.advanced.title': { 'zh-CN': '高级光学参数', 'zh-TW': '進階光學參數', en: 'Advanced optical parameters' },
  'typingPredictionFx.advanced.desc': { 'zh-CN': '展开调节光束射程、光锥扩散、光束亮度、星尘密度、预测字不透明度与采纳扫光', 'zh-TW': '展開調節光束射程、光錐擴散、光束亮度、星塵密度、預測字不透明度與採納掃光', en: 'Expand to tune beam range, spread, brightness, stardust density, prediction opacity and accept sweep' },
  'typingPredictionFx.advanced.expand': { 'zh-CN': '展开参数', 'zh-TW': '展開參數', en: 'Expand' },
  'typingPredictionFx.advanced.collapse': { 'zh-CN': '收起参数', 'zh-TW': '收起參數', en: 'Collapse' },
  'typingPredictionFx.beamRange.title': { 'zh-CN': '光束射程', 'zh-TW': '光束射程', en: 'Beam range' },
  'typingPredictionFx.beamRange.desc': { 'zh-CN': '探照光束从光标向右投射的距离，范围 100 至 420 像素', 'zh-TW': '探照光束從游標向右投射的距離，範圍 100 至 420 像素', en: 'Forward projection reach of the searchlight beam from 100 to 420 px' },
  'typingPredictionFx.beamSpread.title': { 'zh-CN': '光锥扩散', 'zh-TW': '光錐擴散', en: 'Beam spread' },
  'typingPredictionFx.beamSpread.desc': { 'zh-CN': '光锥垂直展开角度倍率，范围 0.50 至 2.00 倍', 'zh-TW': '光錐垂直展開角度倍率，範圍 0.50 至 2.00 倍', en: 'Vertical cone spread multiplier from 0.50x to 2.00x' },
  'typingPredictionFx.beamAlpha.title': { 'zh-CN': '光束亮度', 'zh-TW': '光束亮度', en: 'Beam brightness' },
  'typingPredictionFx.beamAlpha.desc': { 'zh-CN': '控制光束与光标光晕强度，范围 0.15 至 1.00', 'zh-TW': '控制光束與游標光暈強度，範圍 0.15 至 1.00', en: 'Control overall searchlight and cursor halo luminance from 0.15 to 1.00' },
  'typingPredictionFx.particleDensity.title': { 'zh-CN': '星尘密度', 'zh-TW': '星塵密度', en: 'Stardust density' },
  'typingPredictionFx.particleDensity.desc': { 'zh-CN': '光锥内漂浮微粒数量倍率，设为 0 关闭星尘，范围 0.00 至 2.00 倍', 'zh-TW': '光錐內漂浮微粒數量倍率，設為 0 關閉星塵，範圍 0.00 至 2.00 倍', en: 'Multiplier for floating stardust particles inside the cone from 0.00x to 2.00x' },
  'typingPredictionFx.ghostOpacity.title': { 'zh-CN': '预测字不透明度', 'zh-TW': '預測字不透明度', en: 'Prediction opacity' },
  'typingPredictionFx.ghostOpacity.desc': { 'zh-CN': '原生预测字在光束近场的最高显影不透明度，范围 0.35 至 0.95', 'zh-TW': '原生預測字在光束近場的最高顯影不透明度，範圍 0.35 至 0.95', en: 'Peak visibility opacity of native inline predictions near the cursor from 0.35 to 0.95' },
  'typingPredictionFx.acceptSweep.title': { 'zh-CN': '采纳扫光动效', 'zh-TW': '採納掃光動效', en: 'Accept crystallization sweep' },
  'typingPredictionFx.acceptSweep.desc': { 'zh-CN': '按下 Tab 或右方向键采纳真实预测字时触发从左到右的一次性晶化扫光', 'zh-TW': '按下 Tab 或右方向鍵採納真實預測字時觸發由左至右的一次性晶化掃光', en: 'Trigger a one-shot left-to-right light sweep when accepting a native prediction with Tab or Right Arrow' },
  'typingPredictionFx.reset.title': { 'zh-CN': '恢复默认参数', 'zh-TW': '恢復預設參數', en: 'Reset defaults' },
  'typingPredictionFx.reset.desc': { 'zh-CN': '仅将打字预测光效各项参数恢复为初始默认值，不影响其他设置', 'zh-TW': '僅將打字預測光效各項參數恢復為初始預設值，不影響其他設定', en: 'Restore only typing prediction glow parameters to defaults without changing other settings' },
  'typingPredictionFx.reset.btn': { 'zh-CN': '恢复默认参数', 'zh-TW': '恢復預設參數', en: 'Reset to Defaults' },
  'typingPredictionFx.reset.done': { 'zh-CN': '已恢复打字预测光效默认参数', 'zh-TW': '已恢復打字預測光效預設參數', en: 'Typing prediction glow defaults restored' },
  'typingPredictionFx.preview.title': { 'zh-CN': '实时效果预览', 'zh-TW': '即時效果預覽', en: 'Live Optical Preview' },
  'typingPredictionFx.preview.themeAuto': { 'zh-CN': '跟随主题', 'zh-TW': '跟隨主題', en: 'Auto Theme' },
  'typingPredictionFx.preview.themeDark': { 'zh-CN': '深色', 'zh-TW': '深色', en: 'Dark' },
  'typingPredictionFx.preview.themeLight': { 'zh-CN': '浅色', 'zh-TW': '淺色', en: 'Light' },
  'typingPredictionFx.preview.demoTyped': { 'zh-CN': '请帮我总结本轮', 'zh-TW': '請幫我總結本輪', en: 'Summarize this turn' },
  'typingPredictionFx.preview.demoGhost': { 'zh-CN': '上下文占用趋势并给出优化建议', 'zh-TW': '上下文佔用趨勢並給出優化建議', en: ' context usage and suggest optimizations' },
  'dynamicBg.group.title': { 'zh-CN': '动态光学背景', 'zh-TW': '動態光學背景', en: 'Dynamic Optical Background' },
  'dynamicBg.enabled.title': { 'zh-CN': '启用动态光学背景', 'zh-TW': '啟用動態光學背景', en: 'Enable dynamic optical background' },
  'dynamicBg.enabled.desc': { 'zh-CN': '在深浅主题及跟随系统下随开场、输入、深度思考与流式回答实时呈现液态光幕，关闭后自动停帧还原原生界面', 'zh-TW': '在深淺主題及跟隨系統下隨開場、輸入、深度思考與串流回答即時呈現液態光幕，關閉後自動停幀還原原生介面', en: 'Render reactive liquid optics across welcome, typing, thinking and streaming states in dark, light and system themes, automatically pausing and restoring native surfaces when off' },
  'dynamicBg.colorLogo.title': { 'zh-CN': '迎接界面彩色 Logo', 'zh-TW': '迎接介面彩色 Logo', en: 'Full-color welcome Logo' },
  'dynamicBg.colorLogo.desc': { 'zh-CN': '在空会话欢迎页显示官方彩色网格渐变拱门 Logo 与柔和入场绽放，关闭后立即还原原生灰色标志', 'zh-TW': '在空會話歡迎頁顯示官方彩色網格漸層拱門 Logo 與柔和入場綻放，關閉後立即還原原生灰色標誌', en: 'Display the full-color mesh-gradient arch Logo with a soft entrance bloom on the empty welcome view, restoring the native monochrome mark when turned off' },
  'dynamicBg.scope.title': { 'zh-CN': '背景挂载范围', 'zh-TW': '背景掛載範圍', en: 'Background mount scope' },
  'dynamicBg.scope.desc': { 'zh-CN': '选择仅在对话主画布后方渲染，或铺满窗口底层并为侧栏与顶栏施加克制半透毛玻璃', 'zh-TW': '選擇僅在對話主畫布後方渲染，或鋪滿視窗底層並為側欄與頂欄施加克制半透毛玻璃', en: 'Render strictly behind the chat canvas or span the full window beneath subtle frosted sidebars and titlebars' },
  'dynamicBg.scope.canvas': { 'zh-CN': '仅对话主画布', 'zh-TW': '僅對話主畫布', en: 'Chat Canvas Only' },
  'dynamicBg.scope.full': { 'zh-CN': '全窗口沉浸穿透', 'zh-TW': '全視窗沉浸穿透', en: 'Full Window' },
  'dynamicBg.spread.title': { 'zh-CN': '光幕扩散模式', 'zh-TW': '光幕擴散模式', en: 'Aurora spread mode' },
  'dynamicBg.spread.desc': { 'zh-CN': '控制思考极光与流式光瀑停留在顶部克制区域，或向画面中下部宽屏环绕扩散', 'zh-TW': '控制思考極光與串流光瀑停留在頂部克制區域，或向畫面中下部寬螢幕環繞擴散', en: 'Keep thinking aurora and answer waterfall restrained near the top edge or expand softly across the wider canvas' },
  'dynamicBg.spread.top': { 'zh-CN': '顶部克制光幕', 'zh-TW': '頂部克制光幕', en: 'Restrained Top' },
  'dynamicBg.spread.wide': { 'zh-CN': '宽屏环绕扩散', 'zh-TW': '寬螢幕環繞擴散', en: 'Wide Immersion' },
  'dynamicBg.dotTrigger.title': { 'zh-CN': '开场点阵触发', 'zh-TW': '開場點陣觸發', en: 'Opening dots trigger' },
  'dynamicBg.dotTrigger.desc': { 'zh-CN': '选择仅在客户端冷启动时播放一次开场点阵，或在每次主动新建会话时也播放，历史会话与切回均不触发', 'zh-TW': '選擇僅在用戶端冷啟動時播放一次開場點陣，或在每次主動新建工作階段時也播放，歷史工作階段與切回均不觸發', en: 'Play the opening dot wave only on client cold start or also on every new conversation without replaying on history or tab switches' },
  'dynamicBg.dotTrigger.coldOnly': { 'zh-CN': '仅客户端冷启动', 'zh-TW': '僅用戶端冷啟動', en: 'Cold Start Only' },
  'dynamicBg.dotTrigger.coldAndNew': { 'zh-CN': '冷启动 + 每次新建会话', 'zh-TW': '冷啟動 + 每次新建工作階段', en: 'Cold Start + Every New Chat' },
  'dynamicBg.thinkingMode.title': { 'zh-CN': '思考动画触发方式', 'zh-TW': '思考動畫觸發方式', en: 'Thinking animation trigger' },
  'dynamicBg.thinkingMode.desc': { 'zh-CN': '选择仅在每个会话首次思考时呈现光幕，或在每轮思考期间均呈现，切走再切回仍会无缝恢复进行中的思考画面', 'zh-TW': '選擇僅在每個工作階段首次思考時呈現光幕，或在每輪思考期間均呈現，切走再切回仍會無縫恢復進行中的思考畫面', en: 'Choose whether aurora triggers only on the first thinking turn per session or on every thinking turn, seamlessly restoring when switching back mid-turn' },
  'dynamicBg.thinkingMode.first': { 'zh-CN': '仅每个会话首次思考', 'zh-TW': '僅每個工作階段首次思考', en: 'First Thinking Per Session' },
  'dynamicBg.thinkingMode.every': { 'zh-CN': '每次思考', 'zh-TW': '每次思考', en: 'Every Thinking Turn' },
  'dynamicBg.thinkingDuration.title': { 'zh-CN': '思考极光持续时间', 'zh-TW': '思考極光持續時間', en: 'Thinking aurora duration' },
  'dynamicBg.thinkingDuration.desc': { 'zh-CN': '控制思考极光的退场时机，可在进入回答时淡出、持续保留至整轮回答结束，或按限定秒数平滑退场', 'zh-TW': '控制思考極光的退場時機，可在進入回答時淡出、持續保留至整輪回答結束，或按限定秒數平滑退場', en: 'Choose whether thinking aurora fades out when answering begins, stays until the full reply ends, or fades after a fixed duration' },
  'dynamicBg.thinkingDuration.untilThinkingEnd': { 'zh-CN': '直至思考结束', 'zh-TW': '直至思考結束', en: 'Until Thinking Ends' },
  'dynamicBg.thinkingDuration.untilAnswerEnd': { 'zh-CN': '直至回答结束', 'zh-TW': '直至回答結束', en: 'Until Answer Ends' },
  'dynamicBg.thinkingDuration.fixedSeconds': { 'zh-CN': '限定时长', 'zh-TW': '限定時長', en: 'Fixed Duration' },
  'dynamicBg.thinkingDurationSec.title': { 'zh-CN': '极光限定时长', 'zh-TW': '極光限定時長', en: 'Fixed aurora duration' },
  'dynamicBg.thinkingDurationSec.desc': { 'zh-CN': '设定思考极光最长停留秒数，范围 3 至 120 秒，若本轮提前结束则同步平滑淡出', 'zh-TW': '設定思考極光最長停留秒數，範圍 3 至 120 秒，若本輪提前結束則同步平滑淡出', en: 'Maximum stay duration for thinking aurora from 3 to 120 seconds, fading out early if the turn finishes sooner' },
  'dynamicBg.thinkingDurationSec.disabledHint': { 'zh-CN': '需将上方思考极光持续时间设为限定时长', 'zh-TW': '需將上方思考極光持續時間設為限定時長', en: 'Set Thinking aurora duration above to Fixed Duration' },
  'dynamicBg.preview.title': { 'zh-CN': '实时效果预览', 'zh-TW': '即時效果預覽', en: 'Live Optical Preview' },
  'dynamicBg.preview.entrance': { 'zh-CN': '开场点阵', 'zh-TW': '開場點陣', en: 'Opening Dots' },
  'dynamicBg.preview.thinking': { 'zh-CN': '思考', 'zh-TW': '思考', en: 'Thinking' },
  'dynamicBg.preview.answering': { 'zh-CN': '流式回答', 'zh-TW': '串流回答', en: 'Streaming' },
  'dynamicBg.preview.themeAuto': { 'zh-CN': '跟随主题', 'zh-TW': '跟隨主題', en: 'Auto Theme' },
  'dynamicBg.preview.themeDark': { 'zh-CN': '深色', 'zh-TW': '深色', en: 'Dark' },
  'dynamicBg.preview.themeLight': { 'zh-CN': '浅色', 'zh-TW': '淺色', en: 'Light' },
  'dynamicBg.ambientTint.title': { 'zh-CN': '环境玻璃染色', 'zh-TW': '環境玻璃染色', en: 'Ambient glass tint' },
  'dynamicBg.ambientTint.desc': { 'zh-CN': '将当前极光主色同步映射到顶栏、激活标签与输入框边缘，形成柔和环境光反射', 'zh-TW': '將目前極光主色同步映射到頂欄、啟用分頁與輸入框邊緣，形成柔和環境光反射', en: 'Reflect the live dominant aurora hue onto headers, active tabs and composer borders' },
  'dynamicBg.translucentBubbles.title': { 'zh-CN': '用户气泡半透毛玻璃', 'zh-TW': '使用者氣泡半透毛玻璃', en: 'Translucent user bubbles' },
  'dynamicBg.translucentBubbles.desc': { 'zh-CN': '为对话中的用户消息气泡应用柔和半透毛玻璃背景，透出后方光学渐变层次', 'zh-TW': '為對話中的使用者訊息氣泡套用柔和半透毛玻璃背景，透出後方光學漸層層次', en: 'Apply subtle frosted translucency to user message bubbles so optical layers breathe behind them' },
  'dynamicBg.keepInSettings.title': { 'zh-CN': '打开设置时保持动态背景', 'zh-TW': '開啟設定時保持動態背景', en: 'Keep dynamic background in settings' },
  'dynamicBg.keepInSettings.desc': { 'zh-CN': '打开设置页时思考与生成动画继续在背景运行', 'zh-TW': '開啟設定頁時思考與生成動畫繼續在背景執行', en: 'Keep thinking and generation animations running behind Settings' },
  'dynamicBg.advanced.title': { 'zh-CN': '光学与点阵精调参数', 'zh-TW': '光學與點陣精調參數', en: 'Fine optical and halftone tuning' },
  'dynamicBg.advanced.desc': { 'zh-CN': '展开微调氛围亮度、极光流速、色波相位差、垂落纵深及开场点阵细节', 'zh-TW': '展開微調氛圍亮度、極光流速、色波相位差、垂落縱深及開場點陣細節', en: 'Expand to adjust luminance, aurora speed, wave phase lag, drape depth and opening halftone details' },
  'dynamicBg.advanced.expand': { 'zh-CN': '展开精调', 'zh-TW': '展開精調', en: 'Expand' },
  'dynamicBg.advanced.collapse': { 'zh-CN': '收起精调', 'zh-TW': '收起精調', en: 'Collapse' },
  'dynamicBg.intensity.title': { 'zh-CN': '整体氛围亮度', 'zh-TW': '整體氛圍亮度', en: 'Overall luminance' },
  'dynamicBg.intensity.desc': { 'zh-CN': '控制所有状态下的光幕与渐变整体亮度倍率，范围 0.40 至 1.60 倍', 'zh-TW': '控制所有狀態下的光幕與漸層整體亮度倍率，範圍 0.40 至 1.60 倍', en: 'Global brightness multiplier across all optical states from 0.40x to 1.60x' },
  'dynamicBg.speed.title': { 'zh-CN': '思考极光流速', 'zh-TW': '思考極光流速', en: 'Aurora flow speed' },
  'dynamicBg.speed.desc': { 'zh-CN': '调节深度思考极光与流式光瀑的流动速率，范围 0.40 至 2.20 倍', 'zh-TW': '調節深度思考極光與串流光瀑的流動速率，範圍 0.40 至 2.20 倍', en: 'Flow speed multiplier for thinking aurora and answer waterfall from 0.40x to 2.20x' },
  'dynamicBg.spatialLag.title': { 'zh-CN': '色波相位差', 'zh-TW': '色波相位差', en: 'Chromatic wave lag' },
  'dynamicBg.spatialLag.desc': { 'zh-CN': '控制四色极光自左向右传播的色彩跨度与相位差，范围 0.00 至 0.55', 'zh-TW': '控制四色極光自左向右傳播的色彩跨度與相位差，範圍 0.00 至 0.55', en: 'Horizontal phase lag for the left-to-right four-color thinking wave from 0.00 to 0.55' },
  'dynamicBg.depth.title': { 'zh-CN': '极光垂落纵深', 'zh-TW': '極光垂落縱深', en: 'Aurora drape depth' },
  'dynamicBg.depth.desc': { 'zh-CN': '调节顶部液态极光向下延伸覆盖画布的纵向比例，范围 30% 至 85%', 'zh-TW': '調節頂部液態極光向下延伸覆蓋畫布的縱向比例，範圍 30% 至 85%', en: 'Vertical coverage depth of the top liquid aurora drape from 30% to 85%' },
  'dynamicBg.dotPitch.title': { 'zh-CN': '开场点阵间距', 'zh-TW': '開場點陣間距', en: 'Opening dot pitch' },
  'dynamicBg.dotPitch.desc': { 'zh-CN': '控制空会话开场脉冲点阵的网格间距，范围 5.0 至 12.0 像素', 'zh-TW': '控制空會話開場脈衝點陣的網格間距，範圍 5.0 至 12.0 像素', en: 'Grid spacing of the empty-session opening halftone dots from 5.0 to 12.0 px' },
  'dynamicBg.dotGlow.title': { 'zh-CN': '开场点阵亮度', 'zh-TW': '開場點陣亮度', en: 'Opening dot glow' },
  'dynamicBg.dotGlow.desc': { 'zh-CN': '控制空会话开场半球点阵粒子的辉光强度，范围 0.50 至 1.80 倍', 'zh-TW': '控制空會話開場半球點陣粒子的輝光強度，範圍 0.50 至 1.80 倍', en: 'Glow intensity multiplier for the opening halftone particles from 0.50x to 1.80x' },
  'dynamicBg.dotDuration.title': { 'zh-CN': '粒子融化淡出时长', 'zh-TW': '粒子融化淡出時長', en: 'Particle melt duration' },
  'dynamicBg.dotDuration.desc': { 'zh-CN': '控制开场点阵从涌现到柔化融回黑蓝渐变的持续时间，范围 1.0 至 3.5 秒', 'zh-TW': '控制開場點陣從湧現到柔化融回黑藍漸層的持續時間，範圍 1.0 至 3.5 秒', en: 'Duration for opening halftone dots to melt smoothly into the black-blue gradient from 1.0s to 3.5s' },
  'dynamicBg.reset.title': { 'zh-CN': '恢复默认光学参数', 'zh-TW': '還原預設光學參數', en: 'Reset optical parameters' },
  'dynamicBg.reset.desc': { 'zh-CN': '将动态光学背景的全部显示与精调滑块还原为出厂默认值', 'zh-TW': '將動態光學背景的全部顯示與精調滑桿還原為出廠預設值', en: 'Restore all dynamic optical background switches and fine tuning sliders to defaults' },
  'dynamicBg.reset.btn': { 'zh-CN': '恢复默认', 'zh-TW': '還原預設', en: 'Reset Defaults' },
  'dynamicBg.reset.done': { 'zh-CN': '已恢复动态光学背景默认参数', 'zh-TW': '已還原動態光學背景預設參數', en: 'Dynamic optical background defaults restored' },
  'accountsPage.weeklyShort': { 'zh-CN': '7D', 'zh-TW': '7D', en: '7D' },
  'accountsPage.refreshing': { 'zh-CN': '正在刷新配额…', 'zh-TW': '正在重新整理配額…', en: 'Refreshing quota…' },
  'accountsPage.refreshDone': { 'zh-CN': '配额已更新', 'zh-TW': '配額已更新', en: 'Quota updated' },
  'accountsPage.confirmSwitchBody': { 'zh-CN': '确认切换当前账号至 {email} 吗', 'zh-TW': '確認切換目前帳號至 {email} 嗎', en: 'Switch active account to {email}' },
  'accountsPage.confirmRemoveBody': { 'zh-CN': '确认移除账号 {email} 吗，历史用量记录会保留', 'zh-TW': '確認移除帳號 {email} 嗎，歷史用量紀錄會保留', en: 'Remove account {email}; local usage history is preserved' },
  'accountsPage.confirmRemoveActiveBody': { 'zh-CN': '确认移除当前活跃账号 {email} 吗，不会自动退出客户端登录', 'zh-TW': '確認移除目前活躍帳號 {email} 嗎，不會自動登出用戶端', en: 'Remove active account {email}; client session stays signed in' },
  'accountsPage.confirmRemoveBtn': { 'zh-CN': '确认移除', 'zh-TW': '確認移除', en: 'Remove Now' },
  'accountsPage.confirmSwitchBtn': { 'zh-CN': '确认切换', 'zh-TW': '確認切換', en: 'Switch Now' },
  'accountsPage.cancelBtn': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
  'accountsPage.revealEmailHint': { 'zh-CN': '点击复制完整邮箱', 'zh-TW': '點擊複製完整信箱', en: 'Click to copy full email' },
  'accountsPage.emailCopied': { 'zh-CN': '已复制邮箱', 'zh-TW': '已複製信箱', en: 'Email copied' },
  'accountsPage.hideEmail': { 'zh-CN': '隐藏邮箱', 'zh-TW': '隱藏信箱', en: 'Hide Email' },
  'accountsPage.showEmail': { 'zh-CN': '显示邮箱', 'zh-TW': '顯示信箱', en: 'Show Email' },
  'accountsPage.hideEmailOnToast': { 'zh-CN': '已开启邮箱隐私脱敏', 'zh-TW': '已開啟信箱隱私脫敏', en: 'Email privacy masking enabled' },
  'accountsPage.hideEmailOffToast': { 'zh-CN': '已恢复显示完整邮箱', 'zh-TW': '已恢復顯示完整信箱', en: 'Full email display restored' },
  'accountsPage.sortHighQuota': { 'zh-CN': '高余量优先', 'zh-TW': '高餘量優先', en: 'High Quota First' },
  'accountsPage.sortHighQuotaOn': { 'zh-CN': '已按最高剩余额度优先排序', 'zh-TW': '已依最高剩餘額度優先排序', en: 'Sorted by highest remaining quota' },
  'accountsPage.sortHighQuotaOff': { 'zh-CN': '已恢复默认排序', 'zh-TW': '已恢復預設排序', en: 'Restored default order' },
  'ns.geminiReset.sectionTitle': { 'zh-CN': "社交媒体重置", 'zh-TW': "社群媒體重設", en: "Social Media Resets" },
  'ns.geminiReset.justNow': { 'zh-CN': "刚刚", 'zh-TW': "剛剛", en: "Just now" },
  'ns.geminiReset.minutesAgo': { 'zh-CN': "{mins} 分钟前", 'zh-TW': "{mins} 分鐘前", en: "{mins}m ago" },
  'ns.geminiReset.hoursAgo': { 'zh-CN': "{hours} 小时前", 'zh-TW': "{hours} 小時前", en: "{hours}h ago" },
  'ns.geminiReset.expandSection': { 'zh-CN': "展开社交媒体重置公告", 'zh-TW': "展開社群媒體重設公告", en: "Expand Social Media Resets" },
  'ns.geminiReset.collapseSection': { 'zh-CN': "收起社交媒体重置公告", 'zh-TW': "收起社群媒體重設公告", en: "Collapse Social Media Resets" },
  'ns.geminiReset.disabledCollapsedHint': { 'zh-CN': "未开启 · 默认不发起外部请求", 'zh-TW': "未開啟 · 預設不發起外部請求", en: "Off · No external requests by default" },
  'accountsPage.sortDefault': { 'zh-CN': "默认顺序", 'zh-TW': "預設順序", en: "Default" },
  'accountsPage.sortFastestReset': { 'zh-CN': "最快重置优先", 'zh-TW': "最快重設優先", en: "Fastest Reset" },
  'accountsPage.sortFastestResetOn': { 'zh-CN': "已按 Gemini 额度池最快重置且有余量优先排序", 'zh-TW': "已依 Gemini 額度池最快重設且有餘量優先排序", en: "Sorted by soonest Gemini quota reset with remaining quota" },
  'accountsPage.sortLowQuota': { 'zh-CN': "低余量优先", 'zh-TW': "低餘量優先", en: "Low Quota First" },
  'accountsPage.sortLowQuotaOn': { 'zh-CN': "已按最低剩余额度优先排序", 'zh-TW': "已依最低剩餘額度優先排序", en: "Sorted by lowest remaining quota" },
  'accountsPage.sortGroupAria': { 'zh-CN': "账号排序方式", 'zh-TW': "帳號排序方式", en: "Account sort order" },
  'accountsPage.editNoteBtn': { 'zh-CN': "备注", 'zh-TW': "備註", en: "Note" },
  'accountsPage.editNoteTitle': { 'zh-CN': "编辑账号备注与标签", 'zh-TW': "編輯帳號備註與標籤", en: "Edit Account Note & Tag" },
  'accountsPage.notePlaceholder': { 'zh-CN': "输入短备注（如主力开发、夜间测试）", 'zh-TW': "輸入短備註（如主力開發、夜間測試）", en: "Short note (e.g. daily dev, test runner)" },
  'accountsPage.noteSaveBtn': { 'zh-CN': "保存", 'zh-TW': "儲存", en: "Save" },
  'accountsPage.noteClearBtn': { 'zh-CN': "清除", 'zh-TW': "清除", en: "Clear" },
  'accountsPage.noteSavedToast': { 'zh-CN': "已保存账号备注", 'zh-TW': "已儲存帳號備註", en: "Account note saved" },
  'accountsPage.noteClearedToast': { 'zh-CN': "已清除账号备注", 'zh-TW': "已清除帳號備註", en: "Account note cleared" },
  'accountsPage.noteMaskedLabel': { 'zh-CN': "备注已隐藏", 'zh-TW': "備註已隱藏", en: "Note masked" },
  'accountsPage.noteTagNone': { 'zh-CN': "无标签", 'zh-TW': "無標籤", en: "No Tag" },
  'accountsPage.noteTagPrimary': { 'zh-CN': "主力", 'zh-TW': "主力", en: "Primary" },
  'accountsPage.noteTagBackup': { 'zh-CN': "备用", 'zh-TW': "備用", en: "Backup" },
  'accountsPage.noteTagTemp': { 'zh-CN': "临时", 'zh-TW': "臨時", en: "Temp" },
  'accountsPage.noteTagWork': { 'zh-CN': "工作", 'zh-TW': "工作", en: "Work" },
  'accountsPage.noRefreshCredHint': { 'zh-CN': '缺少可刷新凭据，请先重新授权或导入', 'zh-TW': '缺少可重新整理憑證，請先重新授權或匯入', en: 'Missing refresh credential; reauthorize or import first' },
  'accountsPage.switchOverlayTitle': { 'zh-CN': '切换账号', 'zh-TW': '切換帳號', en: 'Switch Account' },
  'accountsPage.switchOverlayRestarting': { 'zh-CN': '正在切换账号并重启窗口…', 'zh-TW': '正在切換帳號並重啟視窗…', en: 'Switching account and restarting window…' },
  'accountsPage.switchOverlayManual': { 'zh-CN': '请在 Antigravity 原生设置中退出并重新登录目标账号，当前账号保持不变', 'zh-TW': '請於 Antigravity 原生設定中登出並重新登入目標帳號，目前帳號維持不變', en: 'Sign out and sign in via Antigravity Settings; active account remains unchanged' },
  'accountsPage.switchOverlayPendingRestart': { 'zh-CN': '凭据已写入，待重启生效', 'zh-TW': '憑據已寫入，待重啟生效', en: 'Credentials written · Restart required' },
  'accountsPage.switchOverlayRestartLater': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
  'accountsPage.switchOverlayDone': { 'zh-CN': '账号切换已核实生效', 'zh-TW': '帳號切換已核實生效', en: 'Account switch verified' },
  'accountsPage.switchOverlayNativeGuideTitle': { 'zh-CN': '请通过宿主原生入口切换账号', 'zh-TW': '請透過宿主原生入口切換帳號', en: 'Switch Account via Host Settings' },
  'accountsPage.switchOverlayNativeGuideDetail': { 'zh-CN': '当前 {from} 至目标 {to} · 请在 Antigravity 原生设置中退出并登录，插件不写入凭据也不强制重启', 'zh-TW': '目前 {from} 至目標 {to} · 請於 Antigravity 原生設定中登出並登入，外掛不寫入憑證亦不強制重啟', en: 'Current {from} to {to} · Sign out and sign in via Antigravity Settings; no credentials written' },
  'accountsPage.switchOverlayOpenSettings': { 'zh-CN': '打开原生设置', 'zh-TW': '開啟原生設定', en: 'Open Settings' },
  'accountsPage.switchOverlayVerify': { 'zh-CN': '核实当前身份', 'zh-TW': '核實目前身分', en: 'Verify Identity' },
  'accountsPage.switchOverlayCancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
  'accountsPage.switchOverlayStillOriginal': { 'zh-CN': '宿主当前仍为 {current}，尚未检测到目标账号生效', 'zh-TW': '宿主目前仍為 {current}，尚未偵測到目標帳號生效', en: 'Host is still signed in as {current}; target account not verified yet' },
  'accountsPage.switchGuardGenerating': { 'zh-CN': '当前会话仍在生成或压缩中，请完成后再切换账号', 'zh-TW': '目前工作階段仍在生成或壓縮中，請完成後再切換帳號', en: 'Wait for active generation or compaction to finish before switching' },
  'accountsPage.switchGuardQueued': { 'zh-CN': '当前仍有排队中的请求，请等待结束后再切换账号', 'zh-TW': '目前仍有排隊中的請求，請等待結束後再切換帳號', en: 'Wait for queued requests to finish before switching' },
  'accountsPage.switchGuardDraft': { 'zh-CN': '输入框仍有未发送草稿，请先清空或发送后再切换账号', 'zh-TW': '輸入框仍有未傳送草稿，請先清空或傳送後再切換帳號', en: 'Clear or send the active draft before switching accounts' },
  'accountsPage.switchGuardAttachments': { 'zh-CN': '输入框仍有待发送附件，请先处理后再切换账号', 'zh-TW': '輸入框仍有待傳送附件，請先處理後再切換帳號', en: 'Remove or send attached files before switching accounts' },
  'accountsPage.switchGuardMultiWindow': { 'zh-CN': '检测到多个 Antigravity 窗口正在使用当前账号，请先收拢多余窗口后再切换', 'zh-TW': '偵測到多個 Antigravity 視窗正使用目前帳號，請先關閉多餘視窗後再切換', en: 'Multiple Antigravity windows are using the current account; close extra windows first' },
  'accountsPage.nativeLoginTitle': { 'zh-CN': '通过宿主原生入口添加账号', 'zh-TW': '透過宿主原生入口新增帳號', en: 'Add Account via Antigravity' },
  'accountsPage.nativeLoginDetail': { 'zh-CN': '请在 Antigravity 原生设置中完成登录，返回后点击核实当前身份以更新列表', 'zh-TW': '請於 Antigravity 原生設定中完成登入，返回後點擊核實目前身分以更新清單', en: 'Sign in via Antigravity Settings, then click Verify Identity to update the list' },
  'accountsPage.nativeLoginVerified': { 'zh-CN': '已核实宿主当前账号 {account} 并更新列表', 'zh-TW': '已核實宿主目前帳號 {account} 並更新清單', en: 'Verified active host account {account} and updated list' },
  'accountsPage.importToolsDisabled': { 'zh-CN': '生产环境已停用跨工具凭据导入，请使用宿主原生登录并同步当前账号', 'zh-TW': '正式環境已停用跨工具憑證匯入，請使用宿主原生登入並同步目前帳號', en: 'Cross-tool credential import is disabled; sign in via Antigravity and sync' },

  'sidebarAccount.triggerAria': { 'zh-CN': '当前账号菜单', 'zh-TW': '目前帳號選單', en: 'Current account menu' },
  'sidebarAccount.language': { 'zh-CN': '语言', 'zh-TW': '語言', en: 'Language' },
  'sidebarAccount.chooseLanguage': { 'zh-CN': '选择您的语言', 'zh-TW': '選擇您的語言', en: 'Choose your language' },
  'sidebarAccount.searchLanguages': { 'zh-CN': '搜索语言', 'zh-TW': '搜尋語言', en: 'Search languages' },
  'sidebarAccount.noLanguages': { 'zh-CN': '没有匹配的语言', 'zh-TW': '沒有符合的語言', en: 'No matching languages' },
  'sidebarAccount.quickSwitch': { 'zh-CN': '快捷切号', 'zh-TW': '快速切號', en: 'Quick Switch' },
  'sidebarAccount.refreshActive': { 'zh-CN': '刷新当前账号', 'zh-TW': '重新整理目前帳號', en: 'Refresh Active' },
  'sidebarAccount.refreshing': { 'zh-CN': '正在刷新当前账号配额…', 'zh-TW': '正在重新整理目前帳號配額…', en: 'Refreshing active quota…' },
  'sidebarAccount.refreshDone': { 'zh-CN': '当前账号配额已更新', 'zh-TW': '目前帳號配額已更新', en: 'Active account quota updated' },
  'sidebarAccount.addAccount': { 'zh-CN': '添加账号', 'zh-TW': '新增帳號', en: 'Add Account' },
  'sidebarAccount.settings': { 'zh-CN': '设置', 'zh-TW': '設定', en: 'Settings' },
  'sidebarAccount.unsigned': { 'zh-CN': '未识别当前账号', 'zh-TW': '未識別目前帳號', en: 'Account Unresolved' },
  'sidebarAccount.clickToSignIn': { 'zh-CN': '点击打开账号与设置菜单', 'zh-TW': '點擊開啟帳號與設定選單', en: 'Open account and settings menu' },
  'sidebarAccount.planUnknown': { 'zh-CN': '套餐未知', 'zh-TW': '方案未知', en: 'Plan Unknown' },
  'sidebarAccount.emptyAccounts': { 'zh-CN': '暂无已登记账号，请点击添加账号登录', 'zh-TW': '暫無已登記帳號，請點擊新增帳號登入', en: 'No accounts yet; click Add Account to sign in' },
  'sidebarAccount.alreadyActive': { 'zh-CN': '该账号已是当前生效账号', 'zh-TW': '此帳號已是當前生效帳號', en: 'This account is already active' },
  'sidebarAccount.busyBlocked': { 'zh-CN': '已有账号操作进行中，请稍候', 'zh-TW': '已有帳號操作進行中，請稍候', en: 'Another account operation is in progress' },
  'sidebarAccount.suspendedSwitchBlocked': { 'zh-CN': '该账号已标为服务停用，请在账号与额度页查看官方支持指引', 'zh-TW': '此帳號已標為服務停用，請於帳號與額度頁檢視官方支援指引', en: 'Account is suspended; check official support in Accounts and Quota' },
  'sidebarAccount.switchConfirmText': { 'zh-CN': '确认从 {from} 切换至 {to} 吗', 'zh-TW': '確認從 {from} 切換至 {to} 嗎', en: 'Switch active account from {from} to {to}' },
  'sidebarAccount.switchConfirmBtn': { 'zh-CN': '确认切换', 'zh-TW': '確認切換', en: 'Switch Now' },
  'sidebarAccount.switchingWait': { 'zh-CN': '正在提交切号并等待宿主身份确认…', 'zh-TW': '正在提交切號並等待宿主身分確認…', en: 'Switching and awaiting host identity confirmation…' },
  'sidebarAccount.loginWaiting': { 'zh-CN': '已发起官方登录，完成认证并核实身份后将自动更新', 'zh-TW': '已發起官方登入，完成驗證並核實身分後將自動更新', en: 'Official sign-in started; list updates after host identity verification' },
  'sidebarAccount.loginCancelled': { 'zh-CN': '已取消添加账号，当前账号状态保持不变', 'zh-TW': '已取消新增帳號，目前帳號狀態維持不變', en: 'Add account cancelled; active account unchanged' },
  'sidebarAccount.openProfileHome': { 'zh-CN': '查看个人用量主页', 'zh-TW': '檢視個人用量主頁', en: 'View Token Usage Profile' },
  'sidebarAccount.profileHomeMenu': { 'zh-CN': '个人用量主页', 'zh-TW': '個人用量主頁', en: 'Token Usage Profile' },
  'sidebarAccount.missingAuthBadge': { 'zh-CN': '缺少授权', 'zh-TW': '缺少授權', en: 'Missing auth' },
  'sidebarAccount.activeNoBackupBadge': { 'zh-CN': '未备份凭据', 'zh-TW': '未備份憑證', en: 'Not backed up' },
  'sidebarAccount.confirmSwitchWithoutBackup': { 'zh-CN': '仍要切出', 'zh-TW': '仍要切出', en: 'Switch anyway' },
  'contextDetails.navLabel': { 'zh-CN': '上下文汇总', 'zh-TW': '上下文彙總', en: 'Context Summary' },
  'contextDetails.title': { 'zh-CN': '上下文汇总', 'zh-TW': '上下文彙總', en: 'Context Summary' },
  'contextDetails.subtitle': { 'zh-CN': '桌面与 CLI 本地合并账本 · 用量总览与模型横向比较', 'zh-TW': '桌面與 CLI 本機合併帳本 · 用量總覽與模型橫向比較', en: 'Merged desktop and CLI ledger · Usage overview and model comparison' },
  'profileHome.title': { 'zh-CN': '个人用量主页', 'zh-TW': '個人用量主頁', en: 'Token Usage Profile' },
  'profileHome.refresh': { 'zh-CN': '刷新数据', 'zh-TW': '重新整理資料', en: 'Refresh' },
  'profileHome.backToChat': { 'zh-CN': '返回对话', 'zh-TW': '返回對話', en: 'Back to Chat' },
  'aux.mount.loading': { 'zh-CN': '正在加载上下文面板…', 'zh-TW': '正在載入上下文面板…', en: 'Loading context panel…' },
  'aux.mount.retrying': { 'zh-CN': '正在尝试重新挂载，第 {attempt} 次，共 {max} 次…', 'zh-TW': '正在嘗試重新掛載，第 {attempt} 次，共 {max} 次…', en: 'Remounting panel, attempt {attempt} of {max}…' },
  'aux.mount.failedTitle': { 'zh-CN': '右侧面板内容加载失败', 'zh-TW': '右側面板內容載入失敗', en: 'Right panel failed to load' },
  'aux.mount.failedDesc': { 'zh-CN': '已自动尝试重建 3 次仍未能恢复显示，请点击下方按钮重新挂载面板', 'zh-TW': '已自動嘗試重建 3 次仍未能恢復顯示，請點擊下方按鈕重新掛載面板', en: 'Automatic recovery failed after 3 attempts. Click below to remount the panel' },
  'aux.mount.retryBtn': { 'zh-CN': '重新挂载', 'zh-TW': '重新掛載', en: 'Retry Mount' },
  'profile.month.viewPulse': { 'zh-CN': '每日柱状图', 'zh-TW': '每日柱狀圖', en: 'Daily Bars' },
  'profile.month.viewRidgeline': { 'zh-CN': '每周趋势', 'zh-TW': '每週趨勢', en: 'Weekly Trend' },
  'profile.month.viewDial': { 'zh-CN': '环形日历', 'zh-TW': '環形日曆', en: 'Circular Calendar' },
  'profile.month.scaleHybrid': { 'zh-CN': '量级刻度', 'zh-TW': '量級刻度', en: 'Magnitude Scale' },
  'profile.month.scaleLinear': { 'zh-CN': '线性比例', 'zh-TW': '線性比例', en: 'Linear Scale' },
  'profile.month.toggleCumulative': { 'zh-CN': '叠加累计线', 'zh-TW': '疊加累計線', en: 'Cumulative Line' },
  'profile.month.alignNaturalWeek': { 'zh-CN': '自然周对齐', 'zh-TW': '自然週對齊', en: 'Calendar Weeks' },
  'profile.month.alignRolling7': { 'zh-CN': '连续 7 天组', 'zh-TW': '連續 7 天組', en: '7-Day Groups' },
  'profile.month.dialHint': { 'zh-CN': '悬停或点击刻度与峰值日联动中央读数', 'zh-TW': '懸停或點擊刻度與峰值日聯動中央讀數', en: 'Hover or click rays and peaks to inspect' },
  'profile.month.hoverHintPulse': { 'zh-CN': '悬停查看当日构成，点击锁定并展开明细', 'zh-TW': '懸停檢視當日構成，點擊鎖定並展開明細', en: 'Hover to preview day, click to pin details' },
  'profile.month.hoverHintRidgeline': { 'zh-CN': '悬停高亮整周并对比同星期，点击有效日期查看明细', 'zh-TW': '懸停高亮整週並對比同星期，點擊有效日期檢視明細', en: 'Hover to focus week and weekday peers, click day for details' },
  'profile.month.hoverHintDial': { 'zh-CN': '悬停或点击刻度与峰值日联动中央读数与明细', 'zh-TW': '懸停或點擊刻度與峰值日聯動中央讀數與明細', en: 'Hover or click rays and peak rows to sync HUD and details' },
  'profile.month.monthTotal': { 'zh-CN': '本月总消耗', 'zh-TW': '本月總消耗', en: 'Monthly Total' },
  'profile.month.activeDaysFmt': { 'zh-CN': '{active}/{elapsed} 天活跃', 'zh-TW': '{active}/{elapsed} 天活躍', en: '{active}/{elapsed} active days' },
  'profile.month.todayShort': { 'zh-CN': '今', 'zh-TW': '今', en: 'Now' },
  'profile.month.avgShortFmt': { 'zh-CN': '均 {val}', 'zh-TW': '均 {val}', en: 'Avg {val}' },
  'profile.month.sumShortFmt': { 'zh-CN': '累计 {val}', 'zh-TW': '累計 {val}', en: 'Sum {val}' },
  'profile.month.pinnedFmt': { 'zh-CN': '已锁定 {date}', 'zh-TW': '已鎖定 {date}', en: 'Pinned {date}' },
  'profile.month.unpinHint': { 'zh-CN': '点击解除锁定', 'zh-TW': '點擊解除鎖定', en: 'Click to unpin' },
  'profile.month.futureDate': { 'zh-CN': '未来日期', 'zh-TW': '未來日期', en: 'Future date' },
  'profile.month.futureHint': { 'zh-CN': '尚未到来，不绘制活动曲线', 'zh-TW': '尚未到來，不繪製活動曲線', en: 'Upcoming date, no activity plotted' },
  'profile.month.futureWeek': { 'zh-CN': '未来周', 'zh-TW': '未來週', en: 'Upcoming' },
  'profile.month.noRecord': { 'zh-CN': '无记录', 'zh-TW': '無記錄', en: 'No record' },
  'profile.month.zeroUsage': { 'zh-CN': '零用量', 'zh-TW': '零用量', en: 'Zero usage' },
  'profile.month.vsAvgFmt': { 'zh-CN': '{sign}{pct}% 对比日均', 'zh-TW': '{sign}{pct}% 對比日均', en: '{sign}{pct}% vs daily avg' },
  'profile.month.cumToDay': { 'zh-CN': '截至当日累计', 'zh-TW': '截至當日累計', en: 'Month cumulative' },
  'profile.month.sameWeekdayFmt': { 'zh-CN': '对比同星期 · {count} 周均值 {val}', 'zh-TW': '對比同星期 · {count} 週均值 {val}', en: 'Same weekday · {count}w avg {val}' },
  'profile.month.firstActiveWeekday': { 'zh-CN': '本月同星期首次活跃', 'zh-TW': '本月同星期首次活躍', en: 'First active occurrence' },
  'profile.month.peakDistTitle': { 'zh-CN': '高峰时段分布', 'zh-TW': '高峰時段分佈', en: 'Peak Distribution' },
  'profile.month.weekdayVsWeekend': { 'zh-CN': '工作日对比周末', 'zh-TW': '工作日對比週末', en: 'Weekday vs Weekend' },
  'profile.month.weekdayLabel': { 'zh-CN': '工作日', 'zh-TW': '工作日', en: 'Weekday' },
  'profile.month.weekendLabel': { 'zh-CN': '周末', 'zh-TW': '週末', en: 'Weekend' },
  'profile.month.topPeaksTitle': { 'zh-CN': 'Top 3 峰值日', 'zh-TW': 'Top 3 峰值日', en: 'Top 3 Peak Days' },
  'profile.month.topPeaksHint': { 'zh-CN': '点击联动刻盘', 'zh-TW': '點擊聯動刻盤', en: 'Click to sync dial' },
  'profile.month.noActiveRecords': { 'zh-CN': '本月暂无活跃记录', 'zh-TW': '本月暫無活躍記錄', en: 'No active days this month' },
  'profile.month.emptyTitle': { 'zh-CN': '本月暂无 Token 消耗记录', 'zh-TW': '本月暫無 Token 消耗記錄', en: 'No token usage recorded this month' },
  'profile.month.emptySub': { 'zh-CN': '可切换上下月份查看历史趋势', 'zh-TW': '可切換上下月份檢視歷史趨勢', en: 'Use previous or next month to browse history' },
  'profile.month.sharePrefix': { 'zh-CN': '占比', 'zh-TW': '佔比', en: 'Share' },
  'profile.month.cachePrefix': { 'zh-CN': '缓存', 'zh-TW': '快取', en: 'Cache' },
  'profile.month.uncachedPrefix': { 'zh-CN': '未缓存输入', 'zh-TW': '未快取輸入', en: 'Uncached input' },
  'profile.month.outputPrefix': { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Output' },
  'profile.month.costPrefix': { 'zh-CN': 'API 参考金额', 'zh-TW': 'API 參考金額', en: 'API Reference' },
  'profile.month.envelopeLight': { 'zh-CN': '轻度包络 10M', 'zh-TW': '輕度包絡 10M', en: 'Light envelope 10M' },
  'profile.month.envelopeHeavyFmt': { 'zh-CN': '全局包络 {val}', 'zh-TW': '全域包絡 {val}', en: 'Global envelope {val}' },
  'profile.month.envelopeLinearFmt': { 'zh-CN': '线性上限 {val}', 'zh-TW': '線性上限 {val}', en: 'Linear cap {val}' },
  'profile.month.legendPulse': { 'zh-CN': '当日脉冲', 'zh-TW': '當日脈衝', en: 'Daily pulse' },
  'profile.month.legendZero': { 'zh-CN': '零消耗', 'zh-TW': '零消耗', en: 'Zero usage' },
  'profile.month.legendFuture': { 'zh-CN': '未来日期', 'zh-TW': '未來日期', en: 'Future date' },
  'profile.month.legendAvg': { 'zh-CN': '月日均线', 'zh-TW': '月日均線', en: 'Monthly daily avg' },
  'profile.month.legendLatestWeek': { 'zh-CN': '最新活跃周', 'zh-TW': '最新活躍週', en: 'Latest active week' },
  'profile.month.legendPastWeeks': { 'zh-CN': '历史周叠影', 'zh-TW': '歷史週疊影', en: 'Earlier weeks' },
  'profile.month.legendDialStart': { 'zh-CN': '12 点方向顺时针起算 1 日', 'zh-TW': '12 點方向順時針起算 1 日', en: 'Day 1 starts clockwise near 12 o clock' },
  'profile.month.weekdays': { 'zh-CN': '周日,周一,周二,周三,周四,周五,周六', 'zh-TW': '週日,週一,週二,週三,週四,週五,週六', en: 'Sun,Mon,Tue,Wed,Thu,Fri,Sat' },
  'profile.month.rollingDays': { 'zh-CN': '第1日,第2日,第3日,第4日,第5日,第6日,第7日', 'zh-TW': '第1日,第2日,第3日,第4日,第5日,第6日,第7日', en: 'Day 1,Day 2,Day 3,Day 4,Day 5,Day 6,Day 7' },
  'profile.month.dateShortFmt': { 'zh-CN': '{m}月{d}日', 'zh-TW': '{m}月{d}日', en: '{m}/{d}' },
  'profile.month.openViewBtn': { 'zh-CN': '查看该月视图', 'zh-TW': '檢視該月視圖', en: 'Open Monthly View' },
  'profile.month.scaleLabelLow': { 'zh-CN': '低', 'zh-TW': '低', en: 'Low' },
  'profile.month.scaleLabelPeak': { 'zh-CN': '峰', 'zh-TW': '峰', en: 'Peak' },
  'profile.month.colorBtn': { 'zh-CN': '月度配色', 'zh-TW': '月度配色', en: 'Month Color' },
  'profile.month.colorTitle': { 'zh-CN': '月度图表主色', 'zh-TW': '月度圖表主色', en: 'Monthly Chart Color' },
  'profile.month.colorFollowHeat': { 'zh-CN': '跟随热力色阶', 'zh-TW': '跟隨熱力色階', en: 'Follow Heatmap' },
  'profile.month.colorFollowShort': { 'zh-CN': '跟随色阶', 'zh-TW': '跟隨色階', en: 'Follow' },
  'profile.month.colorCustomBadge': { 'zh-CN': '已自定义', 'zh-TW': '已自訂', en: 'Custom' },
  'profile.month.colorBtnTipFollow': { 'zh-CN': '当前跟随热力色阶主色，点击为每月单独配色', 'zh-TW': '目前跟隨熱力色階主色，點擊為每月單獨配色', en: 'Following heatmap color, click to set custom monthly color' },
  'profile.month.colorBtnTipCustom': { 'zh-CN': '已为每月单独配色，点击修改或点击右侧按钮恢复跟随', 'zh-TW': '已為每月單獨配色，點擊修改或點擊右側按鈕恢復跟隨', en: 'Custom monthly color active, click to edit or reset to follow heatmap' },
  'composer.card.cacheRw': { 'zh-CN': "缓存读写", 'zh-TW': "快取讀寫", en: "Cache R/W" },
  'composer.card.contextUsage': { 'zh-CN': "已用 / 上限", 'zh-TW': "已用 / 上限", en: "Used / Limit" },
  'composer.card.contextRemain': { 'zh-CN': "剩余空间", 'zh-TW': "剩餘空間", en: "Remaining" },
  'composer.queueBadge': { 'zh-CN': "排队", 'zh-TW': "排隊", en: "Queue" },
  'composer.speedAndSteps': { 'zh-CN': "速度与轮步", 'zh-TW': "速度與輪步", en: "Speed & turns" },
  'composer.remoteChat': { 'zh-CN': "远程对话", 'zh-TW': "遠端對話", en: "Remote chat" },
  'composer.turnsShort': { 'zh-CN': "{n} 轮", 'zh-TW': "{n} 輪", en: "{n}t" },
  'composer.callsShort': { 'zh-CN': "{n} 次", 'zh-TW': "{n} 次", en: "{n}x" },
  'composer.limitSrcUser': { 'zh-CN': "用户设置", 'zh-TW': "使用者設定", en: "User setting" },
  'composer.limitSrcSetting': { 'zh-CN': "设置", 'zh-TW': "設定", en: "Setting" },
  'composer.ctxLabel': { 'zh-CN': "上下文", 'zh-TW': "上下文", en: "Context" },
  'turnHover.missingSample': { 'zh-CN': "缺样本", 'zh-TW': "缺樣本", en: "No sample" },
  'turnHover.noLocalSnap': { 'zh-CN': "无本地快照", 'zh-TW': "無本機快照", en: "No local snapshot" },
  'turnHover.stUnobserved': { 'zh-CN': "未观测", 'zh-TW': "未觀測", en: "Unobserved" },
  'turnHover.stObserved': { 'zh-CN': "观测", 'zh-TW': "觀測", en: "Observed" },
  'turnHover.stConcurrent': { 'zh-CN': "并发估算", 'zh-TW': "併發估算", en: "Concurrent est." },
  'turnHover.stPendingSync': { 'zh-CN': "等待同步", 'zh-TW': "等待同步", en: "Pending sync" },
  'turnHover.stResetCrossed': { 'zh-CN': "已重置", 'zh-TW': "已重設", en: "Reset" },
  'turnHover.stRebounded': { 'zh-CN': "已回升", 'zh-TW': "已回升", en: "Rebounded" },
  'turnHover.stAccountSwitched': { 'zh-CN': "已切号", 'zh-TW': "已切換帳號", en: "Account switched" },
  'turnHover.stMissingStart': { 'zh-CN': "缺起点", 'zh-TW': "缺起點", en: "Missing start" },
  'turnHover.stMissingEnd': { 'zh-CN': "缺终点", 'zh-TW': "缺終點", en: "Missing end" },
  'turnHover.stStale': { 'zh-CN': "快照过期", 'zh-TW': "快照過期", en: "Stale snapshot" },
  'turnHover.firstTurn': { 'zh-CN': "首轮", 'zh-TW': "首輪", en: "First turn" },
  'turnHover.noPrevSample': { 'zh-CN': "无上轮样本", 'zh-TW': "無上輪樣本", en: "No prev sample" },
  'turnHover.vsPrevFlat': { 'zh-CN': "较上轮 持平", 'zh-TW': "較上輪 持平", en: "Flat vs prev" },
  'turnHover.vsPrevMorePct': { 'zh-CN': "较上轮 多{val}%", 'zh-TW': "較上輪 多{val}%", en: "+{val}% vs prev" },
  'turnHover.vsPrevLessPct': { 'zh-CN': "较上轮 少{val}%", 'zh-TW': "較上輪 少{val}%", en: "-{val}% vs prev" },
  'turnHover.vsPrevPlusTok': { 'zh-CN': "较上轮 +{val}", 'zh-TW': "較上輪 +{val}", en: "+{val} vs prev" },
  'turnHover.vsPrevMinusTok': { 'zh-CN': "较上轮 -{val}", 'zh-TW': "較上輪 -{val}", en: "-{val} vs prev" },
  'turnHover.reqCount': { 'zh-CN': "{n} 次请求", 'zh-TW': "{n} 次請求", en: "{n} requests" },
  'turnHover.singleReq': { 'zh-CN': "共 1 次请求", 'zh-TW': "共 1 次請求", en: "1 request" },
  'turnHover.switchToSingle': { 'zh-CN': "切到本次请求", 'zh-TW': "切到本次請求", en: "This request" },
  'turnHover.switchToTurn': { 'zh-CN': "切到本轮汇总", 'zh-TW': "切到本輪彙總", en: "Turn total" },
  'turnHover.quota5hDrop': { 'zh-CN': "5H 额度减少", 'zh-TW': "5H 額度減少", en: "5H quota used" },
  'turnHover.quota7dDrop': { 'zh-CN': "7D 周额度减少", 'zh-TW': "7D 週額度減少", en: "7D weekly quota used" },
  'turnHover.snapshot': { 'zh-CN': "快照 {val}", 'zh-TW': "快照 {val}", en: "Snapshot {val}" },
  'turnHover.input': { 'zh-CN': "输入", 'zh-TW': "輸入", en: "Input" },
  'turnHover.output': { 'zh-CN': "输出", 'zh-TW': "輸出", en: "Output" },
  'turnHover.inputBreakdown': { 'zh-CN': "新增 {newTok} · 缓存 {cacheTok}", 'zh-TW': "新增 {newTok} · 快取 {cacheTok}", en: "New {newTok} · Cache {cacheTok}" },
  'turnHover.noUsageDetail': { 'zh-CN': "暂无用量明细", 'zh-TW': "暫無用量明細", en: "No usage details" },
  'turnHover.subCallsCovered': { 'zh-CN': "覆盖 {n} 次子调用", 'zh-TW': "涵蓋 {n} 次子呼叫", en: "Covers {n} sub-calls" },
  'turnHover.singleReplyOut': { 'zh-CN': "本次回复输出", 'zh-TW': "本次回覆輸出", en: "Reply output" },
  'turnHover.cacheHitRate': { 'zh-CN': "缓存命中率", 'zh-TW': "快取命中率", en: "Cache hit rate" },
  'turnHover.cacheReadVal': { 'zh-CN': "读缓存 {val}", 'zh-TW': "讀快取 {val}", en: "Cache read {val}" },
  'turnHover.noCacheSample': { 'zh-CN': "无缓存样本", 'zh-TW': "無快取樣本", en: "No cache sample" },
  'turnHover.speed': { 'zh-CN': "速度", 'zh-TW': "速度", en: "Speed" },
  'turnHover.noValidSpeed': { 'zh-CN': "无有效测速", 'zh-TW': "無有效測速", en: "No valid speed" },
  'turnHover.dblCloseSidebar': { 'zh-CN': "双击关闭侧边栏", 'zh-TW': "雙擊關閉側邊欄", en: "Double-click to close sidebar" },
  'turnHover.dblOpenSidebar': { 'zh-CN': "双击打开侧边栏", 'zh-TW': "雙擊開啟側邊欄", en: "Double-click to open sidebar" },
  'turnHover.footMulti': { 'zh-CN': "单击切换本轮汇总 / 本次请求 · {dbl}", 'zh-TW': "單擊切換本輪彙總 / 本次請求 · {dbl}", en: "Click to toggle turn/request · {dbl}" },
  'turnHover.footSingle': { 'zh-CN': "单击查看详细看板 · {dbl}", 'zh-TW': "單擊檢視詳細看板 · {dbl}", en: "Click for details · {dbl}" },
  'turnHover.multiModel': { 'zh-CN': "多模型 · {model} · {n} 模型", 'zh-TW': "多模型 · {model} · {n} 模型", en: "Multi-model · {model} · {n} models" },
  'turnHover.lastCallSpeed': { 'zh-CN': "末次请求速度", 'zh-TW': "末次請求速度", en: "Last request speed" },
  'turnHover.lastCallModel': { 'zh-CN': "末次请求 {model}", 'zh-TW': "末次請求 {model}", en: "Last request {model}" },
  'turnHover.modelLabel': { 'zh-CN': "模型", 'zh-TW': "模型", en: "Model" },
  'turnHover.reqId': { 'zh-CN': "请求 ID", 'zh-TW': "請求 ID", en: "Request ID" },
  'turnHover.lastReqId': { 'zh-CN': "末次请求 ID", 'zh-TW': "末次請求 ID", en: "Last request ID" },
  'turnHover.timeLabel': { 'zh-CN': "时间", 'zh-TW': "時間", en: "Time" },
  'turnHover.uncachedInput': { 'zh-CN': "未缓存输入", 'zh-TW': "未快取輸入", en: "Uncached input" },
  'turnHover.cacheRead': { 'zh-CN': "缓存读取", 'zh-TW': "快取讀取", en: "Cache read" },
  'turnHover.totalInput': { 'zh-CN': "总输入", 'zh-TW': "總輸入", en: "Total input" },
  'turnHover.hitLabel': { 'zh-CN': "命中", 'zh-TW': "命中", en: "Hit" },
  'turnHover.unknownModelNoId': { 'zh-CN': "该请求未返回可靠模型标识", 'zh-TW': "該請求未回傳可靠模型識別", en: "No reliable model ID returned" },
  'turnHover.unknownModelId': { 'zh-CN': "未识别模型 ID: {id}", 'zh-TW': "未識別模型 ID: {id}", en: "Unrecognized model ID: {id}" },
  'turnHover.missingSubModels': { 'zh-CN': "另有 {n} 条辅助子调用缺模型字段", 'zh-TW': "另有 {n} 條輔助子呼叫缺模型欄位", en: "{n} helper sub-calls missing model field" },
  'turnHover.allMissingModels': { 'zh-CN': "本轮全部请求均缺少可核验模型标识", 'zh-TW': "本輪全部請求均缺少可核驗模型識別", en: "All requests in this turn lack model ID" },
  'reqTable.filterAria': { 'zh-CN': "状态筛选", 'zh-TW': "狀態篩選", en: "Status filter" },
  'reqTable.filterAll': { 'zh-CN': "全部", 'zh-TW': "全部", en: "All" },
  'reqTable.filterSuccess': { 'zh-CN': "成功", 'zh-TW': "成功", en: "Success" },
  'reqTable.filterError': { 'zh-CN': "异常", 'zh-TW': "異常", en: "Error" },
  'reqTable.syncPrice': { 'zh-CN': "同步价格", 'zh-TW': "同步價格", en: "Sync prices" },
  'reqTable.syncing': { 'zh-CN': "同步中…", 'zh-TW': "同步中…", en: "Syncing…" },
  'reqTable.refresh': { 'zh-CN': "刷新", 'zh-TW': "重新整理", en: "Refresh" },
  'reqTable.builtinTable': { 'zh-CN': "内置表", 'zh-TW': "內建表", en: "Built-in table" },
  'reqTable.builtinPricing': { 'zh-CN': "内置参考定价", 'zh-TW': "內建參考定價", en: "Built-in reference pricing" },
  'reqTable.statusStreaming': { 'zh-CN': "进行中", 'zh-TW': "進行中", en: "Running" },
  'reqTable.statusPrefix': { 'zh-CN': "状态：{label}", 'zh-TW': "狀態：{label}", en: "Status: {label}" },
  'reqTable.colTime': { 'zh-CN': "时间", 'zh-TW': "時間", en: "Time" },
  'reqTable.colSession': { 'zh-CN': "会话", 'zh-TW': "工作階段", en: "Session" },
  'reqTable.colModel': { 'zh-CN': "模型", 'zh-TW': "模型", en: "Model" },
  'reqTable.colAccount': { 'zh-CN': "账号", 'zh-TW': "帳號", en: "Account" },
  'reqTable.colInput': { 'zh-CN': "输入", 'zh-TW': "輸入", en: "Input" },
  'reqTable.colCacheHit': { 'zh-CN': "缓存命中", 'zh-TW': "快取命中", en: "Cache hit" },
  'reqTable.colOutput': { 'zh-CN': "输出", 'zh-TW': "輸出", en: "Output" },
  'reqTable.colCost': { 'zh-CN': "费用", 'zh-TW': "費用", en: "Cost" },
  'reqTable.colDuration': { 'zh-CN': "耗时", 'zh-TW': "耗時", en: "Duration" },
  'reqTable.emptyFiltered': { 'zh-CN': "当前筛选条件下暂无请求记录", 'zh-TW': "目前篩選條件下暫無請求記錄", en: "No requests match the current filter" },
  'reqTable.summaryCount': { 'zh-CN': "{n} 条请求", 'zh-TW': "{n} 條請求", en: "{n} requests" },
  'reqTable.summaryTotalTok': { 'zh-CN': "总 Token {val}", 'zh-TW': "總 Token {val}", en: "Total tokens {val}" },
  'reqTable.summaryAvgHit': { 'zh-CN': "平均缓存命中 {val}", 'zh-TW': "平均快取命中 {val}", en: "Avg cache hit {val}" },
  'reqTable.summaryTotalCost': { 'zh-CN': "总费用 {val}", 'zh-TW': "總費用 {val}", en: "Total cost {val}" },
  'reqTable.summaryCacheSaved': { 'zh-CN': "缓存节省 {val}", 'zh-TW': "快取節省 {val}", en: "Cache saved {val}" },
  'reqTable.secInfo': { 'zh-CN': "请求信息", 'zh-TW': "請求資訊", en: "Request info" },
  'reqTable.secTokens': { 'zh-CN': "Token 明细", 'zh-TW': "Token 明細", en: "Token breakdown" },
  'reqTable.secTiming': { 'zh-CN': "耗时与速度", 'zh-TW': "耗時與速度", en: "Timing & speed" },
  'reqTable.secCost': { 'zh-CN': "费用明细", 'zh-TW': "費用明細", en: "Cost breakdown" },
  'reqTable.copy': { 'zh-CN': "复制", 'zh-TW': "複製", en: "Copy" },
  'reqTable.copied': { 'zh-CN': "已复制", 'zh-TW': "已複製", en: "Copied" },
  'reqTable.fullTime': { 'zh-CN': "完整时间", 'zh-TW': "完整時間", en: "Full timestamp" },
  'reqTable.source': { 'zh-CN': "来源", 'zh-TW': "來源", en: "Source" },
  'reqTable.sourceDesktop': { 'zh-CN': "桌面端", 'zh-TW': "桌面端", en: "Desktop" },
  'reqTable.newInput': { 'zh-CN': "新增输入", 'zh-TW': "新增輸入", en: "New input" },
  'reqTable.cacheWrite': { 'zh-CN': "缓存写入", 'zh-TW': "快取寫入", en: "Cache write" },
  'reqTable.thinking': { 'zh-CN': "思考", 'zh-TW': "思考", en: "Thinking" },
  'reqTable.ttft': { 'zh-CN': "首字耗时", 'zh-TW': "首字耗時", en: "TTFT" },
  'reqTable.streamDur': { 'zh-CN': "流式耗时", 'zh-TW': "串流耗時", en: "Stream duration" },
  'reqTable.totalDur': { 'zh-CN': "总耗时", 'zh-TW': "總耗時", en: "Total duration" },
  'reqTable.streamSpeed': { 'zh-CN': "流式速度", 'zh-TW': "串流速度", en: "Stream speed" },
  'reqTable.e2eSpeed': { 'zh-CN': "端到端速度", 'zh-TW': "端到端速度", en: "End-to-end speed" },
  'reqTable.priceSource': { 'zh-CN': "价格来源", 'zh-TW': "價格來源", en: "Pricing source" },
  'reqTable.priceUpdated': { 'zh-CN': "价格更新", 'zh-TW': "價格更新", en: "Pricing updated" },
  'reqTable.jumpSession': { 'zh-CN': "跳到这个会话", 'zh-TW': "跳到這個工作階段", en: "Jump to session" },
  'reqTable.requestedDiff': { 'zh-CN': "请求 {model}", 'zh-TW': "請求 {model}", en: "Requested {model}" },
  'reqTable.inSub': { 'zh-CN': "缓存 {cache} · 新增 {inp}", 'zh-TW': "快取 {cache} · 新增 {inp}", en: "Cache {cache} · New {inp}" },
  'reqTable.durSub': { 'zh-CN': "首字 {ttft} · {speed}", 'zh-TW': "首字 {ttft} · {speed}", en: "TTFT {ttft} · {speed}" },
  'reqTable.pagerEmpty': { 'zh-CN': "显示 0 / 共 0 条", 'zh-TW': "顯示 0 / 共 0 條", en: "Showing 0 of 0" },
  'reqTable.pagerRange': { 'zh-CN': "显示 1-{shown} / 共 {total} 条", 'zh-TW': "顯示 1-{shown} / 共 {total} 條", en: "Showing 1-{shown} of {total}" },
  'reqTable.pagerRangeCapped': { 'zh-CN': "显示 1-{shown} / 共 {total} 条（最多加载前 {cap} 条）", 'zh-TW': "顯示 1-{shown} / 共 {total} 條（最多載入前 {cap} 條）", en: "Showing 1-{shown} of {total} (top {cap} rows loaded)" },
  'reqTable.pricingFoot': { 'zh-CN': "价格更新于 {updated} · 来源 {sources}", 'zh-TW': "價格更新於 {updated} · 來源 {sources}", en: "Prices updated {updated} · Source {sources}" },
  'reqTable.provisionalTimeTip': { 'zh-CN': "{time} · 未获取到原始请求时间，显示为本地记录时间", 'zh-TW': "{time} · 未取得原始請求時間，顯示為本機記錄時間", en: "{time} · Original timestamp unavailable; showing local record time" },
  'reqTable.shortDurTip': { 'zh-CN': "耗时过短，速度不可靠", 'zh-TW': "耗時過短，速度不可靠", en: "Duration too short for reliable speed" },
  'reqTable.refreshFail': { 'zh-CN': "刷新失败：{err}", 'zh-TW': "重新整理失敗：{err}", en: "Refresh failed: {err}" },
  'reqTable.refreshAdded': { 'zh-CN': "已刷新 · 新增 {n} 条", 'zh-TW': "已重新整理 · 新增 {n} 條", en: "Refreshed · {n} new" },
  'reqTable.refreshUpToDate': { 'zh-CN': "已经是最新", 'zh-TW': "已經是最新", en: "Already up to date" },
  'reqTable.syncFail': { 'zh-CN': "同步价格失败：{err}", 'zh-TW': "同步價格失敗：{err}", en: "Price sync failed: {err}" },
  'reqTable.syncDone': { 'zh-CN': "价格表已更新", 'zh-TW': "價格表已更新", en: "Pricing catalog updated" },
  'dock.auxTier.narrow': { 'zh-CN': "窄栏", 'zh-TW': "窄欄", en: "Narrow" },
  'cockpit.ctrl.col6': { 'zh-CN': "6列", 'zh-TW': "6欄", en: "6 col" },
  'cockpit.ctrl.col12': { 'zh-CN': "12列", 'zh-TW': "12欄", en: "12 col" },
  'cockpit.ctrl.heightStd': { 'zh-CN': "标准", 'zh-TW': "標準", en: "Standard" },
  'tpl.estNote': { 'zh-CN': "本地 token 区间是文本启发式估算，不是 Gemini 分词结果，也不是计费依据.", 'zh-TW': "本機 token 區間是文字啟發式估算，不是 Gemini 分詞結果，也不是計費依據.", en: "Local token ranges are heuristic text estimates, not Gemini tokenizer output or billing data." },
  'tpl.unlockDivTitle': { 'zh-CN': "底座解锁与按模型请求注入的分工", 'zh-TW': "底座解鎖與按模型請求注入的分工", en: "Base unlock vs per-model request injection" },
  'tpl.unlockCheckTitle': { 'zh-CN': "多项安全检查点说明", 'zh-TW': "多項安全檢查點說明", en: "Safety checkpoint notes" },
  'tpl.unlockDefaultVsMaxTitle': { 'zh-CN': "恢复客户端默认 vs 按模型最大可用", 'zh-TW': "還原用戶端預設 vs 按模型最大可用", en: "Client default vs model maximum" },
  'tpl.unlockNumbersTitle': { 'zh-CN': "几个数字的区别", 'zh-TW': "幾個數字的區別", en: "Difference between reported numbers" },
  'tpl.unlockNumWindow': { 'zh-CN': "模型总窗口 / 最大输出：来自 IDE 模型目录与步骤元数据，不代表实际已分配配额.", 'zh-TW': "模型總視窗 / 最大輸出：來自 IDE 模型目錄與步驟中繼資料，不代表實際已分配配額.", en: "Model window / max output: from IDE catalog and step metadata, not guaranteed allocated quota." },
  'tpl.unlockNumSaved': { 'zh-CN': "已保存：你为当前模型或统一模式保存的目标值.", 'zh-TW': "已儲存：你為目前模型或統一模式儲存的目標值.", en: "Saved: your target value for the current model or unified mode." },
  'tpl.unlockNumSent': { 'zh-CN': "最近请求携带 / 后端实际采用：按当前会话与模型轮次严格隔离对照，尚无对应发送时显示「尚无本次验证」.", 'zh-TW': "最近請求攜帶 / 後端實際採用：依目前工作階段與模型輪次嚴格隔離對照，尚無對應發送時顯示「尚無本次驗證」.", en: "Last sent / adopted: tracked strictly per session and model turn; shows unverified until sent." },
  'tpl.unlockNumErr': { 'zh-CN': "服务端报错上限：仅当请求被服务端拒绝且报错给出明确数字时出现.", 'zh-TW': "伺服器端報錯上限：僅當請求被伺服器端拒絕且報錯給出明確數字時出現.", en: "Server error cap: shown only when the server rejects a request with an explicit cap." },
  'tpl.unlockScopeTitle': { 'zh-CN': "工程范围与预设说明", 'zh-TW': "工程範圍與預設說明", en: "Engineering range & presets" },
  'tpl.enhanceLoadingDesc': { 'zh-CN': "当前档位说明加载中…", 'zh-TW': "目前檔位說明載入中…", en: "Loading tier description…" },
  'tpl.enhanceTargetTitle': { 'zh-CN': "修改目标程序", 'zh-TW': "修改目標程式", en: "Target binary" },
  'tpl.enhanceLayersTitle': { 'zh-CN': "三层状态区别", 'zh-TW': "三層狀態區別", en: "Three status layers" },
  'tpl.enhanceWriteTitle': { 'zh-CN': "写入状态", 'zh-TW': "寫入狀態", en: "Disk write state" },
  'tpl.enhanceLoadTitle': { 'zh-CN': "服务加载状态", 'zh-TW': "服務載入狀態", en: "Service load state" },
  'tpl.enhanceVerifyTitle': { 'zh-CN': "行为效果验证", 'zh-TW': "行為效果驗證", en: "Behavior verification" },
  'tpl.rehydrateLayersTitle': { 'zh-CN': "四层 45,000 B UTF-8 回注内容", 'zh-TW': "四層 45,000 B UTF-8 回注內容", en: "4-layer 45,000 B UTF-8 rehydration payload" },
  'tpl.rehydrateForkTitle': { 'zh-CN': "可选手动 /fork 衔接", 'zh-TW': "可選手動 /fork 銜接", en: "Optional manual /fork continuation" },
  'tpl.rehydrateScopeTitle': { 'zh-CN': "安全写入范围", 'zh-TW': "安全寫入範圍", en: "Safe write scope" },
  'tpl.planMultLabel': { 'zh-CN': "额度倍率", 'zh-TW': "額度倍率", en: "Quota multiplier" },
  'tpl.planPrefsTitle': { 'zh-CN': "材质与价格动效偏好", 'zh-TW': "材質與價格動效偏好", en: "Badge material & price motion" },
  'tpl.planPrefsAnim': { 'zh-CN': "价格胶囊动效", 'zh-TW': "價格膠囊動效", en: "Price pill animation" },
  'tpl.planAnimSlot': { 'zh-CN': "滚轮老虎机", 'zh-TW': "滾輪拉霸", en: "Slot reel" },
  'tpl.planAnimFocus': { 'zh-CN': "对焦虚化", 'zh-TW': "對焦虛化", en: "Focus blur" },
  'tpl.planAnimCount': { 'zh-CN': "数字计数", 'zh-TW': "數字計數", en: "Number roll" },
  'tpl.planPrefsPlat': { 'zh-CN': "5x 白金调性", 'zh-TW': "5x 白金調性", en: "5x platinum finish" },
  'tpl.planPlatWarm18k': { 'zh-CN': "18K 暖白金", 'zh-TW': "18K 暖白金", en: "18K warm platinum" },
  'tpl.planPlatPt950': { 'zh-CN': "PT950 珍珠铂", 'zh-TW': "PT950 珍珠鉑", en: "PT950 pearl platinum" },
  'tpl.planPlatChampagne': { 'zh-CN': "锻打香槟铂", 'zh-TW': "鍛打香檳鉑", en: "Brushed champagne" },
  'tpl.planPrefsGold': { 'zh-CN': "20x 彩金预设", 'zh-TW': "20x 彩金預設", en: "20x iridescent gold preset" },
  'tpl.planGoldRose': { 'zh-CN': "玫瑰流彩金", 'zh-TW': "玫瑰流彩金", en: "Rose gold" },
  'tpl.planGoldChampagne': { 'zh-CN': "香槟极光金", 'zh-TW': "香檳極光金", en: "Champagne aurora" },
  'tpl.planGoldNeon': { 'zh-CN': "霓虹钛彩金", 'zh-TW': "霓虹鈦彩金", en: "Neon titanium" },
  'tpl.planPrefsDelta': { 'zh-CN': "显示涨跌差价浮标", 'zh-TW': "顯示漲跌差價浮標", en: "Show price delta badge" },
  'tpl.speedAlgoAria': { 'zh-CN': "统计口径", 'zh-TW': "統計口徑", en: "Speed metric" },
  'tpl.dockModeAria': { 'zh-CN': "面板停靠位置", 'zh-TW': "面板停靠位置", en: "Panel dock position" },
  'tpl.quotaBoardAria': { 'zh-CN': "配额明细看板", 'zh-TW': "配額明細看板", en: "Quota details board" },
  'tpl.autoDetect': { 'zh-CN': "自动检测", 'zh-TW': "自動檢測", en: "Auto-detect" },
  'common.other': { 'zh-CN': "其他", 'zh-TW': "其他", en: "Other" },
  'common.done': { 'zh-CN': "已完成", 'zh-TW': "已完成", en: "Done" },
  'common.actionIncomplete': { 'zh-CN': "操作未完成", 'zh-TW': "操作未完成", en: "Action not completed" },
  'common.unknownError': { 'zh-CN': "未知错误", 'zh-TW': "未知錯誤", en: "Unknown error" },
  'common.close': { 'zh-CN': "关闭", 'zh-TW': "關閉", en: "Close" },
  'common.ok': { 'zh-CN': "知道了", 'zh-TW': "知道了", en: "OK" },
  'common.refreshing': { 'zh-CN': "刷新中…", 'zh-TW': "重新整理中…", en: "Refreshing…" },
  'common.refreshed': { 'zh-CN': "已刷新最新数据", 'zh-TW': "已重新整理最新資料", en: "Refreshed" },
  'common.expandSidebar': { 'zh-CN': "展开侧边栏", 'zh-TW': "展開側邊欄", en: "Expand sidebar" },
  'common.insufficientData': { 'zh-CN': "数据不足", 'zh-TW': "資料不足", en: "Insufficient data" },
  'common.noMatchingOptions': { 'zh-CN': "无匹配选项", 'zh-TW': "無符合選項", en: "No matching options" },
  'common.searchEllipsis': { 'zh-CN': "搜索…", 'zh-TW': "搜尋…", en: "Search…" },
  'common.importing': { 'zh-CN': "导入中…", 'zh-TW': "匯入中…", en: "Importing…" },
  'common.importFailed': { 'zh-CN': "导入失败", 'zh-TW': "匯入失敗", en: "Import failed" },
  'common.backendNotReady': { 'zh-CN': "后台尚未就绪", 'zh-TW': "後台尚未就緒", en: "Backend not ready" },
  'common.updated': { 'zh-CN': "更新", 'zh-TW': "更新", en: "Updated" },
  'common.dataTime': { 'zh-CN': "数据时间", 'zh-TW': "資料時間", en: "Updated" },
  'common.unlock': { 'zh-CN': "取消锁定", 'zh-TW': "取消鎖定", en: "Unlock" },
  'common.zeroUsage': { 'zh-CN': "0 tok 浅色格", 'zh-TW': "0 tok 淺色格", en: "Zero usage" },
  'common.peakDay': { 'zh-CN': "单日最高 {val}", 'zh-TW': "單日最高 {val}", en: "Peak {val}" },
  'common.toFill': { 'zh-CN': "填入", 'zh-TW': "填入", en: "to fill" },
  'common.callsUnit': { 'zh-CN': "次调用", 'zh-TW': "次呼叫", en: "calls" },
  'common.sessionsCount': { 'zh-CN': "{n} 会话", 'zh-TW': "{n} 工作階段", en: "{n} sessions" },
  'common.requestsCount': { 'zh-CN': "{n} 请求", 'zh-TW': "{n} 請求", en: "{n} requests" },
  'common.cacheLabel': { 'zh-CN': "缓存", 'zh-TW': "快取", en: "Cache" },
  'common.pts': { 'zh-CN': "分", 'zh-TW': "分", en: "pts" },
    'presetUpgrade.restoreDefaultModules': { 'zh-CN': '恢复默认模块', 'zh-TW': '恢復預設模組', en: 'Restore default modules' },
  'common.yearUnit': { 'zh-CN': "年", 'zh-TW': "年", en: "yr" },
  'common.yearlyBilling': { 'zh-CN': "年付", 'zh-TW': "年付", en: "Yearly" },
  'common.monthlyBilling': { 'zh-CN': "月付", 'zh-TW': "月付", en: "Monthly" },
  'common.justNow': { 'zh-CN': "刚刚", 'zh-TW': "剛剛", en: "Just now" },
  'common.minsAgo': { 'zh-CN': "{n} 分钟前", 'zh-TW': "{n} 分鐘前", en: "{n}m ago" },
  'common.hoursAgo': { 'zh-CN': "{n} 小时前", 'zh-TW': "{n} 小時前", en: "{n}h ago" },
  'common.daysAgo': { 'zh-CN': "{n} 天前", 'zh-TW': "{n} 天前", en: "{n}d ago" },
  'common.futureDateHint': { 'zh-CN': "{date} · 未来日期，暂无记录", 'zh-TW': "{date} · 未來日期，暫無記錄", en: "{date} · Future date, no data" },
  'common.barColorAria': { 'zh-CN': "选择进度条颜色", 'zh-TW': "選擇進度條顏色", en: "Select progress bar color" },
  'common.barColorTitle': { 'zh-CN': "自定义进度条颜色 · 双击恢复默认", 'zh-TW': "自訂進度條顏色 · 雙擊還原預設", en: "Customize bar color · Double-click to reset" },
  'common.desktopOnlyErr': { 'zh-CN': "当前 IDE 宿主模式不支持该桌面端专属功能", 'zh-TW': "目前 IDE 宿主模式不支援此桌面端專屬功能", en: "This desktop-only feature is unavailable in IDE host mode" },
  'common.usageOverview': { 'zh-CN': "用量总览", 'zh-TW': "用量總覽", en: "Usage overview" },
  'common.modelCompare': { 'zh-CN': "模型横向比较", 'zh-TW': "模型橫向比較", en: "Model comparison" },
  'duration.sec': { 'zh-CN': "{s}秒", 'zh-TW': "{s}秒", en: "{s}s" },
  'duration.min': { 'zh-CN': "{m}分", 'zh-TW': "{m}分", en: "{m}m" },
  'duration.minSec': { 'zh-CN': "{m}分{s}秒", 'zh-TW': "{m}分{s}秒", en: "{m}m {s}s" },
  'duration.hrMin': { 'zh-CN': "{h}小时{m}分", 'zh-TW': "{h}小時{m}分", en: "{h}h {m}m" },
  'speedEval.waiting': { 'zh-CN': "等待首字", 'zh-TW': "等待首字", en: "Waiting" },
  'speedEval.pureStream': { 'zh-CN': "（纯流式 {v} tok/s）", 'zh-TW': "（純串流 {v} tok/s）", en: " (Pure stream {v} tok/s)" },
  'speedEval.overallAvg': { 'zh-CN': "（整体均速 {v} tok/s）", 'zh-TW': "（整體均速 {v} tok/s）", en: " (Overall avg {v} tok/s)" },
  'speedEval.e2e': { 'zh-CN': "端到端", 'zh-TW': "端到端", en: "End-to-end" },
  'speedEval.cumStream': { 'zh-CN': "累计流式", 'zh-TW': "累計串流", en: "Cumulative stream" },
  'speedEval.turnsTotal': { 'zh-CN': "共 {n} 轮 · 累计 {tok} tok / {sec}s", 'zh-TW': "共 {n} 輪 · 累計 {tok} tok / {sec}s", en: "{n} turns · {tok} tok / {sec}s" },
  'speedEval.tightestWindow': { 'zh-CN': "最紧缩窗口优先", 'zh-TW': "最緊縮視窗優先", en: "Tightest window" },
  'speedEval.tieWindow': { 'zh-CN': "同余量优先短窗口", 'zh-TW': "同餘量優先短視窗", en: "5h priority on tie" },
  'speedEval.singleWindow': { 'zh-CN': "单一限额窗口", 'zh-TW': "單一限額視窗", en: "Single window" },
  'speedEval.inShort': { 'zh-CN': "入", 'zh-TW': "入", en: "In " },
  'speedEval.outShort': { 'zh-CN': "出", 'zh-TW': "出", en: "Out " },
  'speedEval.cacheShort': { 'zh-CN': "缓", 'zh-TW': "緩", en: "Cache " },
  'ledgerNote.isolated': { 'zh-CN': "单账号独立账本（零跨号混算）.", 'zh-TW': "單帳號獨立帳本（零跨號混算）.", en: "Isolated account ledger (zero cross-account mixing)." },
  'ledgerNote.unattributed': { 'zh-CN': "历史未归属 ({tok}): 无账号依据的旧文件不计入当前账号.", 'zh-TW': "歷史未歸屬 ({tok})：無帳號依據的舊檔案不計入目前帳號.", en: "Unattributed history ({tok}): legacy files without account attribution are excluded." },
  'ledgerNote.attributedPlusLegacy': { 'zh-CN': "含 {n} 个已归属账号 + 独立未归属历史.", 'zh-TW': "含 {n} 個已歸屬帳號 + 獨立未歸屬歷史.", en: "{n} attributed account(s) + isolated legacy history." },
  'ledgerNote.ruleUsed': { 'zh-CN': "已用 ≥ {val}%", 'zh-TW': "已用 ≥ {val}%", en: "Used >= {val}%" },
  'ledgerNote.ruleRem': { 'zh-CN': "剩余 ≤ {val}%", 'zh-TW': "剩餘 ≤ {val}%", en: "Remaining <= {val}%" },
  'ledgerNote.usedRem': { 'zh-CN': "已用 {used}% · 剩余 {rem}%", 'zh-TW': "已用 {used}% · 剩餘 {rem}%", en: "Used {used}% / Rem {rem}%" },
  'ledgerNote.rulePrefix': { 'zh-CN': "触发条件 · {cond}", 'zh-TW': "觸發條件 · {cond}", en: "Rule · {cond}" },
  'ledgerNote.deltaDown': { 'zh-CN': "下降 {val} 个百分点", 'zh-TW': "下降 {val} 個百分點", en: "-{val} pp" },
  'ledgerNote.deltaUp': { 'zh-CN': "回升 {val} 个百分点", 'zh-TW': "回升 {val} 個百分點", en: "+{val} pp" },
  'ledgerNote.deltaFlat': { 'zh-CN': "无变化", 'zh-TW': "無變化", en: "0 pp" },
  'ledgerNote.acctCompareLine': { 'zh-CN': "账号: {email} · 本机请求 {n} 次 | 未缓存输入 {uncached} · 缓存读取 {cache} · 输出 {out}", 'zh-TW': "帳號: {email} · 本機請求 {n} 次 | 未快取輸入 {uncached} · 快取讀取 {cache} · 輸出 {out}", en: "Account: {email} · {n} local reqs | Uncached {uncached} · Cache {cache} · Out {out}" },
  'ledgerNote.fullPanelKeepingCompact': { 'zh-CN': "完整面板 · 精简模式保持运行", 'zh-TW': "完整面板 · 精簡模式保持執行", en: "Full panel · Compact mode stays active" },
  'auxBrowser.back': { 'zh-CN': "后退", 'zh-TW': "上一頁", en: "Back" },
  'auxBrowser.forward': { 'zh-CN': "前进", 'zh-TW': "下一頁", en: "Forward" },
  'auxBrowser.reload': { 'zh-CN': "刷新", 'zh-TW': "重新整理", en: "Reload" },
  'auxBrowser.collapse': { 'zh-CN': "收起侧边栏", 'zh-TW': "收合側邊欄", en: "Collapse sidebar" },
  'auxBrowser.emptyTitle': { 'zh-CN': "Browser · 跨会话常驻", 'zh-TW': "Browser · 跨工作階段常駐", en: "Browser · Persistent across sessions" },
  'auxBrowser.emptySub': { 'zh-CN': "在上方输入网址回车打开网页，或切回已有对话自动恢复原生侧栏", 'zh-TW': "在上方輸入網址按 Enter 開啟網頁，或切回既有對話自動還原原生側欄", en: "Enter a URL above to browse, or switch back to a chat to restore the native pane" },
  'acUpgrade.refreshAll': { 'zh-CN': "刷新全部账号", 'zh-TW': "重新整理全部帳號", en: "Refresh All Accounts" },
  'acUpgrade.refreshProgress': { 'zh-CN': "刷新中 ({done}/{total})…", 'zh-TW': "重新整理中 ({done}/{total})…", en: "Refreshing ({done}/{total})…" },
  'acUpgrade.cancelRefresh': { 'zh-CN': "取消", 'zh-TW': "取消", en: "Cancel" },
  'acUpgrade.refreshAllDone': { 'zh-CN': "已刷新 {ok}/{total} 个账号", 'zh-TW': "已重新整理 {ok}/{total} 個帳號", en: "Refreshed {ok}/{total} accounts" },
  'acUpgrade.refreshAllPartial': { 'zh-CN': "已刷新 {ok}/{total} 个账号，{failed} 个失败", 'zh-TW': "已重新整理 {ok}/{total} 個帳號，{failed} 個失敗", en: "Refreshed {ok}/{total} accounts ({failed} failed)" },
  'acUpgrade.refreshAllCancelled': { 'zh-CN': "已取消批量刷新（已完成 {done}/{total}）", 'zh-TW': "已取消批次重新整理（已完成 {done}/{total}）", en: "Batch refresh cancelled ({done}/{total} done)" },
  'acUpgrade.refreshAllEmpty': { 'zh-CN': "当前没有可刷新的已登记账号", 'zh-TW': "目前沒有可重新整理的已登記帳號", en: "No registered accounts to refresh" },
  'acUpgrade.noRefreshCred': { 'zh-CN': "缺少刷新凭据", 'zh-TW': "缺少重新整理憑證", en: "No refresh token" },
  'acUpgrade.switchBestBtn': { 'zh-CN': "切换到余量充足账号", 'zh-TW': "切換至餘量充足帳號", en: "Switch to Highest Quota" },
  'acUpgrade.switchBestAlready': { 'zh-CN': "当前账号已是余量最充足账号", 'zh-TW': "目前帳號已是餘量最充足帳號", en: "Current account already has the highest quota" },
  'acUpgrade.switchBestNone': { 'zh-CN': "未找到可用于切换的备选账号", 'zh-TW': "未找到可用於切換的備選帳號", en: "No eligible backup account found" },
  'acUpgrade.switchBestTrigger': { 'zh-CN': "正在切换到余量最充足账号：{email}", 'zh-TW': "正在切換至餘量最充足帳號：{email}", en: "Switching to highest-quota account: {email}" },
  'acUpgrade.autoSwitchToggleTitle': { 'zh-CN': "启用阈值自动切号", 'zh-TW': "啟用閾值自動切號", en: "Enable Threshold Auto-Switch" },
  'acUpgrade.autoSwitchToggleDesc': { 'zh-CN': "达到下方设定阈值时，自动切往余量最充足的候选账号", 'zh-TW': "達到下方設定閾值時，自動切往餘量最充足的候選帳號", en: "Automatically switch to the highest-quota candidate when the threshold below is reached" },
  'quickPin.pin': { 'zh-CN': "固定侧栏", 'zh-TW': "釘選側欄", en: "Pin sidebar" },
  'quickPin.unpin': { 'zh-CN': "取消固定", 'zh-TW': "取消釘選", en: "Unpin sidebar" },
  'ctxBreakdown.system': { 'zh-CN': "系统提示", 'zh-TW': "系統提示", en: "System prompt" },
  'ctxBreakdown.mcp': { 'zh-CN': "MCP 工具", 'zh-TW': "MCP 工具", en: "MCP tools" },
  'ctxBreakdown.subagents': { 'zh-CN': "子代理", 'zh-TW': "子代理", en: "Subagents" },
  'ctxBreakdown.skills': { 'zh-CN': "技能", 'zh-TW': "技能", en: "Skills" },
  'ctxBreakdown.plugins': { 'zh-CN': "插件", 'zh-TW': "外掛", en: "Plugins" },
  'ctxBreakdown.rules': { 'zh-CN': "规则", 'zh-TW': "規則", en: "Rules" },
  'ctxBreakdown.tools': { 'zh-CN': "工具定义", 'zh-TW': "工具定義", en: "Tools" },
  'ctxBreakdown.messages': { 'zh-CN': "对话消息", 'zh-TW': "對話訊息", en: "Chat messages" },
  'ctxBreakdown.other': { 'zh-CN': "其他", 'zh-TW': "其他", en: "Other" },
  'ctxDiag.policyDynamic': { 'zh-CN': "Dynamic 动态跟随", 'zh-TW': "Dynamic 動態跟隨", en: "Dynamic follow" },
  'ctxDiag.policyFixed': { 'zh-CN': "固定 {val} tokens", 'zh-TW': "固定 {val} tokens", en: "Fixed {val} tokens" },
  'ctxDiag.policyDefault': { 'zh-CN': "默认 256,000 tokens", 'zh-TW': "預設 256,000 tokens", en: "Default 256,000 tokens" },
  'ctxDiag.policyPartial': { 'zh-CN': "部分异常", 'zh-TW': "部分異常", en: "Partial state" },
  'ctxDiag.warnExceedsDefault': { 'zh-CN': "目标 {target} 超过当前默认限制 {cap}：未开启 Dynamic 动态模式且未实机证实前，语言服务仍可能将其限制在 {cap} tokens（请点击「保存并应用」）.", 'zh-TW': "目標 {target} 超過目前預設限制 {cap}：未開啟 Dynamic 動態模式且未實機證實前，語言服務仍可能將其限制在 {cap} tokens（請點擊「儲存並套用」）.", en: "Target {target} exceeds the current default cap of {cap}: without Dynamic mode confirmed live, the language server may still clamp it to {cap} tokens (click Save & Apply)." },
  'ctxDiag.warnExceedsFixed': { 'zh-CN': "目标 {target} 超过当前客户端固定限制 {cap} tokens：未调整为更高固定值或启用 Dynamic 动态模式前，预计仍将被限制在 {cap} tokens.", 'zh-TW': "目標 {target} 超過目前用戶端固定限制 {cap} tokens：未調整為更高固定值或啟用 Dynamic 動態模式前，預計仍將被限制在 {cap} tokens.", en: "Target {target} exceeds the current fixed client limit of {cap} tokens until raised or switched to Dynamic mode." },
  'ctxDiag.warnExceedsModel': { 'zh-CN': "超出当前模型理论输入上限 {max} tokens.", 'zh-TW': "超出目前模型理論輸入上限 {max} tokens.", en: "Exceeds the model theoretical input cap of {max} tokens." },
  'ctxDiag.warnDiskPending': { 'zh-CN': "磁盘配置已变更但客户端尚未重启，运行中实际策略待确认.", 'zh-TW': "磁碟設定已變更但用戶端尚未重啟，執行中實際策略待確認.", en: "Disk config changed before restart; live runtime policy is unconfirmed." },
  'ctxDiag.warnPolicyUnknown': { 'zh-CN': "当前客户端运行策略未知，暂无法预测实际采用上限.", 'zh-TW': "目前用戶端執行策略未知，暫無法預測實際採用上限.", en: "Current client runtime policy is unknown; adoptable cap cannot be predicted." },
  'ctxDiag.unlockModeDefault': { 'zh-CN': "恢复客户端默认（未修改 · 默认）", 'zh-TW': "還原用戶端預設（未修改 · 預設）", en: "Client default (unmodified)" },
  'ctxDiag.unlockModeDynamic': { 'zh-CN': "Dynamic 动态跟随", 'zh-TW': "Dynamic 動態跟隨", en: "Dynamic follow" },
  'ctxDiag.unlockTargetDesktop': { 'zh-CN': "桌面端核心服务 ({arch})", 'zh-TW': "桌面端核心服務 ({arch})", en: "Desktop core service ({arch})" },
  'ctxDiag.unlockBackupStale': { 'zh-CN': "客户端已更新，历史备份已过期", 'zh-TW': "用戶端已更新，歷史備份已過期", en: "Client updated; previous backup expired" },
  'ctxDiag.unlockBackupReady': { 'zh-CN': "原版备份已就绪", 'zh-TW': "原版備份已就緒", en: "Original backup ready" },
  'ctxDiag.unlockBackupNone': { 'zh-CN': "尚未创建原版备份", 'zh-TW': "尚未建立原版備份", en: "No original backup yet" },
  'ctxDiag.savedApplyNext': { 'zh-CN': "已保存设置，下次发送时应用.", 'zh-TW': "已儲存設定，下次發送時套用.", en: "Settings saved; will apply on next send." },
  'ctxDiag.unlockedRestart': { 'zh-CN': "底座已解锁，重启客户端后生效.", 'zh-TW': "底座已解鎖，重啟用戶端後生效.", en: "Base unlocked; restart client to take effect." },
  'ctxDiag.appliedAndSaved': { 'zh-CN': "已应用底座并保存设置.", 'zh-TW': "已套用底座並儲存設定.", en: "Base applied and settings saved." },
  'ctxDiag.baseUnread': { 'zh-CN': "未读取底座", 'zh-TW': "未讀取底座", en: "Base unreadable" },
  'ctxDiag.turnBoundaryErr': { 'zh-CN': "无法确定当前回复的轮次边界", 'zh-TW': "無法確定目前回覆的輪次邊界", en: "Unable to determine the current turn boundary" },
  'ctxDiag.traceEmptyErr': { 'zh-CN': "轨迹数据为空，无法安全确认历史轮次边界", 'zh-TW': "軌跡資料為空，無法安全確認歷史輪次邊界", en: "Trace data is empty; cannot confirm turn boundary safely" },
  'ctxDiag.traceMismatchErr': { 'zh-CN': "历史轮次边界与宿主轨迹不一致，已取消分支", 'zh-TW': "歷史輪次邊界與宿主軌跡不一致，已取消分支", en: "Turn boundary mismatch with host trace; branch cancelled" },
  'sidecar.subtitle': { 'zh-CN': "上下文与配额监控", 'zh-TW': "上下文與配額監控", en: "Context & quota monitor" },
  'sidecar.detecting': { 'zh-CN': "检测中", 'zh-TW': "偵測中", en: "Detecting" },
  'sidecar.refresh': { 'zh-CN': "刷新", 'zh-TW': "重新整理", en: "Refresh" },
  'sidecar.refreshTitle': { 'zh-CN': "刷新数据", 'zh-TW': "重新整理資料", en: "Refresh data" },
  'sidecar.ctxWindow': { 'zh-CN': "上下文窗口", 'zh-TW': "上下文視窗", en: "Context window" },
  'sidecar.waitingSession': { 'zh-CN': "等待活跃会话", 'zh-TW': "等待活躍工作階段", en: "Waiting for active session" },
  'sidecar.quotaForecast': { 'zh-CN': "配额与耗尽预测", 'zh-TW': "配額與耗盡預測", en: "Quota & depletion forecast" },
  'sidecar.multiAccount': { 'zh-CN': "多账号管理", 'zh-TW': "多帳號管理", en: "Multi-account" },
  'sidecar.accCount': { 'zh-CN': "{n} 个账号", 'zh-TW': "{n} 個帳號", en: "{n} accounts" },
  'sidecar.displayStartup': { 'zh-CN': "显示与启动设置", 'zh-TW': "顯示與啟動設定", en: "Display & startup" },
  'sidecar.hostMountTitle': { 'zh-CN': "主窗口界面挂载", 'zh-TW': "主視窗介面掛載", en: "Main window UI mount" },
  'sidecar.hostMountDesc': { 'zh-CN': "在主窗口显示顶栏胶囊、概览面板、侧栏状态与设置页", 'zh-TW': "在主視窗顯示頂欄膠囊、概覽面板、側欄狀態與設定頁", en: "Show topbar capsule, overview panel, sidebar status, and settings in main window" },
  'sidecar.hostMounted': { 'zh-CN': "已挂载 · {n} 窗", 'zh-TW': "已掛載 · {n} 窗", en: "Mounted · {n} win" },
  'sidecar.pendingRestart': { 'zh-CN': "待重启生效", 'zh-TW': "待重啟生效", en: "Restart required" },
  'sidecar.sidebarOnly': { 'zh-CN': "仅侧栏", 'zh-TW': "僅側欄", en: "Sidebar only" },
  'sidecar.switchSidebarOnly': { 'zh-CN': "切换为仅侧栏", 'zh-TW': "切換為僅側欄", en: "Sidebar only" },
  'sidecar.enableHostUi': { 'zh-CN': "开启主窗口界面", 'zh-TW': "開啟主視窗介面", en: "Enable main window UI" },
  'sidecar.hostMountedDesc': { 'zh-CN': "已挂载主窗口界面（共 {n} 个窗口）", 'zh-TW': "已掛載主視窗介面（共 {n} 個視窗）", en: "Main window UI mounted ({n} window(s))" },
  'sidecar.shortcutReadyDesc': { 'zh-CN': "快捷方式已就绪，点击下方「重启客户端」以启用主窗口界面", 'zh-TW': "捷徑已就緒，點擊下方「重啟用戶端」以啟用主視窗介面", en: "Shortcut ready. Click Restart Client below to enable main window UI" },
  'sidecar.sidebarOnlyDesc': { 'zh-CN': "当前仅使用右侧辅助栏与 Plugins 面板", 'zh-TW': "目前僅使用右側輔助欄與 Plugins 面板", en: "Currently using only the right sidebar and Plugins panel" },
  'sidecar.noDebugBanner': { 'zh-CN': "当前未开启调试端口，主窗口顶栏与概览面板尚未挂载. 请点击右侧「重启客户端」；若重启后仍未挂载，请先点下方「同步快捷方式」再重启.", 'zh-TW': "目前未開啟除錯埠，主視窗頂欄與概覽面板尚未掛載. 請點擊右側「重啟用戶端」；若重啟後仍未掛載，請先點下方「同步捷徑」再重啟.", en: "Debug port is disabled; main window UI is not mounted. Click \"Restart client\" on the right, or click \"Sync shortcuts\" below and restart." },
  'sidecar.legacyAsarBanner': { 'zh-CN': "检测到此前安装过标准版补丁，可一键恢复为官方原始程序文件（不影响当前插件版和你的数据），恢复后需重启 Antigravity 生效.", 'zh-TW': "偵測到先前安裝過標準版修補，可一鍵還原為官方原始程式檔（不影響目前外掛版與你的資料），還原後需重啟 Antigravity 生效.", en: "A previous Standard Edition patch was detected. You can restore the original Antigravity app file without affecting this plugin or your data. Restart Antigravity afterward to apply." },
  'sidecar.restoreAsar': { 'zh-CN': "恢复原始 app.asar", 'zh-TW': "還原原始 app.asar", en: "Restore original app.asar" },
  'sidecar.restoreAsarSuccess': { 'zh-CN': "已恢复官方原始 app.asar 并通过 SHA256 校验，请完全重启 Antigravity 生效.", 'zh-TW': "已還原官方原始 app.asar 並通過 SHA256 校驗，請完全重啟 Antigravity 生效.", en: "Original app.asar restored and SHA256 verified. Fully restart Antigravity to apply." },
  'sidecar.restoreAsarScheduled': { 'zh-CN': "当前 Antigravity 正在运行并占用 app.asar，原文件未被修改. 已校验原版备份并安排在完全退出客户端后自动恢复，请退出并重新打开 Antigravity 完成生效.", 'zh-TW': "目前 Antigravity 正在執行並佔用 app.asar，原檔未被修改. 已校驗原版備份並排程於完全結束用戶端後自動還原，請結束並重新開啟 Antigravity 完成生效.", en: "Antigravity is currently running and locking app.asar, so the file was left untouched. The official backup passed SHA256 verification and automatic restore is scheduled on exit; quit and reopen Antigravity to finish." },
  'sidecar.restoreAsarScheduledBanner': { 'zh-CN': "已校验官方原版备份并安排在退出后自动恢复原始 app.asar，请完全退出并重新打开 Antigravity 完成生效.", 'zh-TW': "已校驗官方原版備份並排程於結束後自動還原原始 app.asar，請完全結束並重新開啟 Antigravity 完成生效.", en: "Official backup verified. Automatic restore of original app.asar is scheduled on exit; quit and reopen Antigravity to finish." },
  'sidecar.restoreAsarNeedExit': { 'zh-CN': "当前 Antigravity 正在运行并占用 app.asar，原文件未被修改. 请先完全退出 Antigravity，再运行标准版卸载命令或重新运行官方安装程序修复.", 'zh-TW': "目前 Antigravity 正在執行並佔用 app.asar，原檔未被修改. 請先完全結束 Antigravity，再執行標準版解除安裝命令或重新執行官方安裝程式修復.", en: "Antigravity is currently running and locking app.asar, so the file was left untouched. Fully quit Antigravity first, then run the Standard Edition restore command or reinstall the official client." },
  'sidecar.restoreAsarNoBackup': { 'zh-CN': "未找到可用的官方原版备份文件，已保护当前文件未做任何改动. 请重新运行官方 Antigravity 安装程序修复（不会丢失对话和插件数据）.", 'zh-TW': "找不到可用的官方原版備份檔，已保護目前檔案未做任何變更. 請重新執行官方 Antigravity 安裝程式修復（不會遺失對話與外掛資料）.", en: "No usable official original backup was found, so the current file was left untouched. Re-run the official Antigravity installer to repair it without losing chats or plugin data." },
  'sidecar.restoreAsarBackupCorrupt': { 'zh-CN': "原版备份文件 SHA256 校验未通过，已中止操作并保留原文件未改动. 请重新运行官方 Antigravity 安装程序以恢复原始文件.", 'zh-TW': "原版備份檔 SHA256 校驗未通過，已中止操作並保留原檔未更動. 請重新執行官方 Antigravity 安裝程式還原原始檔案.", en: "The original backup failed SHA256 verification, so the restore was aborted and your file was left untouched. Re-run the official Antigravity installer to restore the original file." },
  'sidecar.restoreAsarVersionMismatch': { 'zh-CN': "原版备份版本 ({backupVer}) 与当前 Antigravity 版本 ({targetVer}) 不一致，已中止覆盖以保护原文件. 请重新运行官方安装程序修复.", 'zh-TW': "原版備份版本 ({backupVer}) 與目前 Antigravity 版本 ({targetVer}) 不一致，已中止覆蓋以保護原檔. 請重新執行官方安裝程式修復.", en: "Backup version ({backupVer}) does not match current Antigravity version ({targetVer}), so overwrite was aborted to protect your app. Re-run the official installer to repair." },
  'sidecar.localProxyTitle': { 'zh-CN': "本地免 TUN 代理", 'zh-TW': "本機免 TUN 代理", en: "Local no-TUN proxy" },
  'sidecar.localProxyDesc': { 'zh-CN': "开启后通过启动器传入本地代理地址", 'zh-TW': "開啟後透過啟動器傳入本機代理位址", en: "Pass local proxy address via launcher when enabled" },
  'sidecar.localProxyOn': { 'zh-CN': "已启用本地代理 ({url})", 'zh-TW': "已啟用本機代理 ({url})", en: "Local proxy enabled ({url})" },
  'sidecar.proxyBypassedNotice': { 'zh-CN': "本次启动代理不可用 ({url})，已跳过代理启动；保存的设置未改动，请检查网络与代理.", 'zh-TW': "本次啟動代理不可用 ({url})，已略過代理啟動；儲存的設定未改動，請檢查網路與代理.", en: "Proxy unavailable on launch ({url}); started without plugin proxy. Saved settings were not changed." },
  'sidecar.ctxProxyTitle': { 'zh-CN': "上下文上限代理", 'zh-TW': "上下文上限代理", en: "Context limit proxy" },
  'sidecar.ctxProxyDesc': { 'zh-CN': "通过本地代理按模型调整上下文上限", 'zh-TW': "透過本機代理按模型調整上下文上限", en: "Adjust per-model context limit via local proxy" },
  'sidecar.ctxProxyAutoRebindTitle': { 'zh-CN': "防失绑自动重连", 'zh-TW': "防失綁自動重連", en: "Auto-rebind on silent reset" },
  'sidecar.ctxProxyAutoRebindDesc': { 'zh-CN': "对抗 2.42+ agy 周期重置上下文代理；重连会刷新 LS 缓存，可能中断原生语音/听写，普通会话不受影响", 'zh-TW': "對抗 2.42+ agy 週期重置上下文代理；重連會重新整理 LS 快取，可能中斷原生語音/聽寫，一般對話不受影響", en: "Heals 2.42+ agy periodic context-proxy resets; clears LS caches and may interrupt native voice/dictation (normal chats unaffected)" },
  'sidecar.ctxProxyRunning': { 'zh-CN': "本地代理运行中{port} · 已生效 {n} 次", 'zh-TW': "本機代理執行中{port} · 已生效 {n} 次", en: "Proxy running{port} · {n} rewrites" },
  'sidecar.ctxProxyErrCert': { 'zh-CN': "上游 TLS 证书不受 Node 信任（例如透明代理使用了自签根证书）", 'zh-TW': "上游 TLS 憑證不受 Node 信任（例如透明代理使用了自簽根憑證）", en: "Upstream TLS certificate is not trusted by Node (e.g. a transparent proxy self-signed CA)" },
  'sidecar.ctxProxyErrConnect': { 'zh-CN': "无法连接到上游服务，请检查本地网络或代理设置", 'zh-TW': "無法連線至上游服務，請檢查本機網路或代理設定", en: "Failed to connect to the upstream service; check local network or proxy settings" },
  'sidecar.ctxProxyErrTimeout': { 'zh-CN': "连接上游服务超时", 'zh-TW': "連線至上游服務逾時", en: "Timed out connecting to the upstream service" },
  'sidecar.ctxProxyErrUpstream': { 'zh-CN': "上游服务返回错误 (HTTP {status})", 'zh-TW': "上游服務回傳錯誤 (HTTP {status})", en: "Upstream service returned an error (HTTP {status})" },
  'sidecar.ctxProxyAutoDisabled': { 'zh-CN': "模型列表请求失败，已自动切回原地址并停用：{reason}", 'zh-TW': "模型清單請求失敗，已自動切回原位址並停用：{reason}", en: "Model list request failed; restored original upstream and disabled: {reason}" },
  'sidecar.ctxProxyPaused': { 'zh-CN': "已暂停", 'zh-TW': "已暫停", en: "Paused" },
  'sidecar.ctxProxyUserOff': { 'zh-CN': "用户已关闭", 'zh-TW': "使用者已關閉", en: "Turned off by user" },
  'sidecar.ctxProxyTempPaused': { 'zh-CN': "因故障暂时停用，已使用原地址（设置保持开启，下次启动会再试）：{reason}", 'zh-TW': "因故障暫時停用，已使用原位址（設定維持開啟，下次啟動會再試）：{reason}", en: "Temporarily paused due to error; using original address (setting kept on, will retry next launch): {reason}" },
  'sidecar.ctxProxyBootRetrying': { 'zh-CN': "启动检测暂未连上，正在后台短暂重试（当前使用原地址，设置保持开启）：{reason}", 'zh-TW': "啟動檢測暫未連上，正在背景短暫重試（目前使用原位址，設定維持開啟）：{reason}", en: "Startup check did not connect; retrying briefly in background (using original address, setting kept on): {reason}" },
  'sidecar.ctxProxyRestoreFailed': { 'zh-CN': "切回原地址失败，已保留本地代理继续转发（设置保持开启，下次启动会再试）：{reason}", 'zh-TW': "切回原位址失敗，已保留本機代理繼續轉發（設定維持開啟，下次啟動會再試）：{reason}", en: "Failed to restore original address; keeping local proxy forwarding (setting kept on, will retry next launch): {reason}" },
  'convDetails.title': { 'zh-CN': '会话详情', 'zh-TW': '對話詳情', en: 'Conversation details' },
  'convDetails.resize': { 'zh-CN': '调整会话详情宽度', 'zh-TW': '調整對話詳情寬度', en: 'Resize conversation details' },
  'convDetails.close': { 'zh-CN': '关闭', 'zh-TW': '關閉', en: 'Close' },
  'convDetails.moreActions': { 'zh-CN': '更多操作', 'zh-TW': '更多操作', en: 'More actions' },
  'convDetails.envHeading': { 'zh-CN': '环境', 'zh-TW': '環境', en: 'Environment' },
  'convDetails.noFolder': { 'zh-CN': '未在文件夹内工作', 'zh-TW': '未在資料夾內工作', en: 'Not working in a folder' },
  'convDetails.remoteCloud': { 'zh-CN': '云端', 'zh-TW': '雲端', en: 'Cloud' },
  'convDetails.remoteControl': { 'zh-CN': '远程控制', 'zh-TW': '遠端控制', en: 'Remote Control' },
  'convDetails.contextHeading': { 'zh-CN': '上下文', 'zh-TW': '上下文', en: 'Context' },
  'convDetails.usedPrefix': { 'zh-CN': '已使用 ', 'zh-TW': '已使用 ', en: 'Used ' },
  'convDetails.autoCompactThreshold': { 'zh-CN': '自动压缩阈值', 'zh-TW': '自動壓縮閾值', en: 'Auto-compaction threshold' },
  'convDetails.auto': { 'zh-CN': '自动', 'zh-TW': '自動', en: 'Auto' },
  'convDetails.off': { 'zh-CN': '关闭', 'zh-TW': '關閉', en: 'Off' },
  'convDetails.thresholdSaveFailed': { 'zh-CN': '阈值保存失败', 'zh-TW': '閾值儲存失敗', en: 'Could not save threshold' },
  'convDetails.thresholdHint': { 'zh-CN': '阈值越低，Antigravity 越早整理较早的消息.', 'zh-TW': '閾值越低，Antigravity 越早整理先前的訊息.', en: 'Lower thresholds compact earlier messages sooner.' },
  'convDetails.untilCompaction': { 'zh-CN': '距离自动压缩还剩 ', 'zh-TW': '距離自動壓縮還剩 ', en: 'Until compaction: ' },
  'convDetails.autoCompactDefault': { 'zh-CN': '使用客户端默认自动压缩', 'zh-TW': '使用用戶端預設自動壓縮', en: 'Using client default auto-compaction' },
  'convDetails.autoCompactOff': { 'zh-CN': '自动压缩已关闭', 'zh-TW': '自動壓縮已關閉', en: 'Auto-compaction is off' },
  'convDetails.compactChat': { 'zh-CN': '压缩会话', 'zh-TW': '壓縮對話', en: 'Compact chat' },
  'convDetails.compactRetryHint': { 'zh-CN': '请在当前本地会话空闲、输入框为空时重试.', 'zh-TW': '請在本機對話閒置、輸入框為空時重試.', en: 'Retry in an idle local chat with an empty composer.' },
  'convDetails.pluginsHeading': { 'zh-CN': '插件', 'zh-TW': '外掛程式', en: 'Plugins' },
  'convDetails.loadPlugins': { 'zh-CN': '读取当前会话插件', 'zh-TW': '讀取目前對話外掛程式', en: 'Load conversation plugins' },
  'convDetails.reloadPlugins': { 'zh-CN': '重新读取插件', 'zh-TW': '重新讀取外掛程式', en: 'Reload plugins' },
  'convDetails.noPlugins': { 'zh-CN': '当前会话没有可用插件', 'zh-TW': '目前對話沒有可用外掛程式', en: 'No plugins available in this chat' },
  'convDetails.connectorsHeading': { 'zh-CN': '连接器', 'zh-TW': '連接器', en: 'Connectors' },
  'convDetails.noConnectors': { 'zh-CN': '尚未配置连接器', 'zh-TW': '尚未設定連接器', en: 'No connectors configured' },
  'convDetails.connectorsUnavailable': { 'zh-CN': '无法读取连接器', 'zh-TW': '無法讀取連接器', en: 'Connectors unavailable' },
  'convDetails.outputsHeading': { 'zh-CN': '输出内容', 'zh-TW': '輸出內容', en: 'Outputs' },
  'convDetails.showLess': { 'zh-CN': '收起', 'zh-TW': '收起', en: 'Show less' },
  'convDetails.showMore': { 'zh-CN': '显示更多', 'zh-TW': '顯示更多', en: 'Show more' },
  'convDetails.catMessages': { 'zh-CN': '消息', 'zh-TW': '訊息', en: 'Messages' },
  'convDetails.catToolResults': { 'zh-CN': '工具结果', 'zh-TW': '工具結果', en: 'Tool results' },
  'convDetails.catMcp': { 'zh-CN': 'MCP 工具', 'zh-TW': 'MCP 工具', en: 'MCP tools' },
  'convDetails.catTools': { 'zh-CN': '系统工具', 'zh-TW': '系統工具', en: 'System tools' },
  'convDetails.catSystem': { 'zh-CN': '系统提示词', 'zh-TW': '系統提示詞', en: 'System prompt' },
  'convDetails.catMemory': { 'zh-CN': '记忆文件', 'zh-TW': '記憶檔案', en: 'Memory files' },
  'convDetails.catSkills': { 'zh-CN': '技能', 'zh-TW': '技能', en: 'Skills' },
  'convDetails.catMcpInstructions': { 'zh-CN': 'MCP 服务器指令', 'zh-TW': 'MCP 伺服器指令', en: 'MCP server instructions' },
  'convDetails.catRules': { 'zh-CN': '项目规则', 'zh-TW': '專案規則', en: 'Project rules' },
  'convDetails.catPlugins': { 'zh-CN': '插件', 'zh-TW': '外掛程式', en: 'Plugins' },
  'convDetails.catAgents': { 'zh-CN': '子代理', 'zh-TW': '子代理', en: 'Subagents' },
  'convDetails.catInjection': { 'zh-CN': '注入与规则', 'zh-TW': '注入與規則', en: 'Injections & rules' },
  'convDetails.catOther': { 'zh-CN': '其他', 'zh-TW': '其他', en: 'Other' },
  'convDetails.catUnaccounted': { 'zh-CN': '未归因', 'zh-TW': '未歸因', en: 'Unattributed' },
  'convDetails.catBuffer': { 'zh-CN': '自动压缩缓冲区', 'zh-TW': '自動壓縮緩衝區', en: 'Auto-compaction buffer' },
  'convDetails.catFree': { 'zh-CN': '可用空间', 'zh-TW': '可用空間', en: 'Available space' },
  'convDetails.catDeferredMcp': { 'zh-CN': 'MCP 工具（延迟加载）', 'zh-TW': 'MCP 工具（延遲載入）', en: 'MCP tools (deferred)' },
  'convDetails.catDeferredTools': { 'zh-CN': '系统工具（延迟加载）', 'zh-TW': '系統工具（延遲載入）', en: 'System tools (deferred)' },
  'projMem.title': { 'zh-CN': '项目内记忆', 'zh-TW': '專案內記憶', en: 'Project memory' },
  'projMem.close': { 'zh-CN': '关闭', 'zh-TW': '關閉', en: 'Close' },
  'projMem.disabledCopy': { 'zh-CN': '记忆已关闭. 已保存的笔记会保留，关闭期间暂停保存和使用.', 'zh-TW': '記憶已關閉. 已儲存的筆記會保留，關閉期間暫停儲存和使用.', en: 'Memory is off. Saved notes are kept. Collection and recall are paused.' },
  'projMem.noProject': { 'zh-CN': '打开本地项目中的对话后即可设置记忆.', 'zh-TW': '開啟本機專案中的對話後即可設定記憶.', en: 'Open a conversation in a local project to configure memory.' },
  'projMem.conflict': { 'zh-CN': '内容已被外部修改或同名规则文件冲突，未覆盖原文件，请重新打开.', 'zh-TW': '內容已被外部修改或同名規則檔案衝突，未覆寫原檔案，請重新開啟.', en: 'Content changed externally or the rule file conflicts. Nothing was overwritten; reopen to refresh.' },
  'projMem.scopeChanged': { 'zh-CN': '当前项目已切换，请重新打开以查看新项目的记忆.', 'zh-TW': '目前專案已切換，請重新開啟以檢視新專案的記憶.', en: 'The active project changed. Reopen to view memory for the current project.' },
  'projMem.standaloneStandardOnly': { 'zh-CN': '无项目（No Project）记忆需要标准版支持；当前插件版仅支持本地项目文件夹内的记忆.', 'zh-TW': '無專案（No Project）記憶需要標準版支援；目前外掛版僅支援本機專案資料夾內的記憶.', en: 'No Project memory requires the standard edition. The plugin edition supports memory inside local project folders only.' },
  'projMem.ioFailed': { 'zh-CN': '无法读取或保存项目记忆.', 'zh-TW': '無法讀取或儲存專案記憶.', en: 'Could not read or save project memory.' },
  'projMem.noProjectScope': { 'zh-CN': '无项目', 'zh-TW': '無專案', en: 'No Project' },
  'projMem.loading': { 'zh-CN': '正在读取项目记忆…', 'zh-TW': '正在讀取專案記憶…', en: 'Loading project memory…' },
  'projMem.changeInSettings': { 'zh-CN': '在设置中更改', 'zh-TW': '在設定中更改', en: 'Change in settings' },
  'projMem.enable': { 'zh-CN': '开启项目内记忆', 'zh-TW': '開啟專案內記憶', en: 'Enable project memory' },
  'projMem.turnOff': { 'zh-CN': '关闭记忆', 'zh-TW': '關閉記憶', en: 'Turn off memory' },
  'projMem.autoOn': { 'zh-CN': '自动记忆已开启', 'zh-TW': '自動記憶已開啟', en: 'Automatic memory is on' },
  'projMem.consolidate': { 'zh-CN': '立即整理', 'zh-TW': '立即整理', en: 'Consolidate now' },
  'projMem.consolidateHint': { 'zh-CN': '仅在本地重新扫描当前会话记录并整理约定，不会发送对话或消耗额度.', 'zh-TW': '僅在本機重新掃描目前對話記錄並整理約定，不會傳送對話或消耗額度.', en: 'Rescans the current local chat history to extract conventions. Does not send a message or use quota.' },
  'projMem.emptyNotes': { 'zh-CN': '还没有项目记忆. Agent 在对话中保存的项目经验会按日期出现在这里.', 'zh-TW': '尚無專案記憶. Agent 在對話中儲存的專案經驗會依日期顯示在這裡.', en: 'Project notes saved by the agent during chats will appear here by date.' },
  'projMem.savedByAgent': { 'zh-CN': '由 Agent 保存', 'zh-TW': '由 Agent 儲存', en: 'Saved by the agent' },
  'projMem.savedFromChat': { 'zh-CN': '来自聊天约定', 'zh-TW': '來自聊天約定', en: 'Saved from chat' },
  'projMem.edit': { 'zh-CN': '编辑', 'zh-TW': '編輯', en: 'Edit' },
  'projMem.save': { 'zh-CN': '保存', 'zh-TW': '儲存', en: 'Save' },
  'projMem.cancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
  'projMem.delete': { 'zh-CN': '删除', 'zh-TW': '刪除', en: 'Delete' },
  'projMem.confirmDelete': { 'zh-CN': '确认删除', 'zh-TW': '確認刪除', en: 'Confirm deletion' },
  'projMem.settingDesc': { 'zh-CN': '根据本地项目中的聊天创建记忆，用于后续在本项目中的对话.', 'zh-TW': '根據本機專案中的聊天建立記憶，用於後續在本專案中的對話.', en: 'Create memories from local project chats for future chats in this project.' },
  'projMem.manage': { 'zh-CN': '管理记忆', 'zh-TW': '管理記憶', en: 'Manage memory' },
  'projMem.gitPrivacyNotice': { 'zh-CN': '笔记保存在项目文件夹内（.agents/），可能随 Git 提交，请勿保存密码或密钥. 插件不会自动修改 .gitignore.', 'zh-TW': '筆記儲存在專案資料夾內（.agents/），可能隨 Git 提交，請勿儲存密碼或金鑰. 外掛程式不會自動修改 .gitignore.', en: 'Notes are stored inside the project folder (.agents/) and may be committed to Git. Never save passwords or secrets. .gitignore is not modified automatically.' },
  'projMem.editionStandardNote': { 'zh-CN': '标准版支持本地项目文件夹与无项目记忆.', 'zh-TW': '標準版支援本機專案資料夾與無專案記憶.', en: 'Standard edition supports both local project folders and No Project memory.' },
  'projMem.editionPluginNote': { 'zh-CN': '插件版通过项目内 .agents/rules/ 生效，仅支持本地项目文件夹（不含无项目会话）.', 'zh-TW': '外掛版透過專案內 .agents/rules/ 生效，僅支援本機專案資料夾（不含無專案對話）.', en: 'Plugin edition works via project .agents/rules/ in local folders only (No Project chats excluded).' },
  'sidecar.limitPlaceholder': { 'zh-CN': "默认 dynamic（支持 10%-100% / 512K）", 'zh-TW': "預設 dynamic（支援 10%-100% / 512K）", en: "Default dynamic (10%-100% / 512K)" },
  'sidecar.applyLimit': { 'zh-CN': "应用上限", 'zh-TW': "套用上限", en: "Apply limit" },
  'sidecar.syncShortcut': { 'zh-CN': "同步快捷方式", 'zh-TW': "同步捷徑", en: "Sync shortcuts" },
  'sidecar.relaunch': { 'zh-CN': "重启客户端", 'zh-TW': "重啟用戶端", en: "Restart client" },
  'sidecar.toggleBtn': { 'zh-CN': "开启/关闭", 'zh-TW': "開啟/關閉", en: "On / Off" },
  'sidecar.saveProxy': { 'zh-CN': "保存代理", 'zh-TW': "儲存代理", en: "Save proxy" },
  'sidecar.on': { 'zh-CN': "已开启", 'zh-TW': "已開啟", en: "On" },
  'sidecar.off': { 'zh-CN': "已关闭", 'zh-TW': "已關閉", en: "Off" },
  'sidecar.switch': { 'zh-CN': "切换", 'zh-TW': "切換", en: "Switch" },
  'sidecar.current': { 'zh-CN': "当前", 'zh-TW': "目前", en: "Current" },
  'sidecar.authorized': { 'zh-CN': "已授权", 'zh-TW': "已授權", en: "Authorized" },
  'sidecar.notSignedIn': { 'zh-CN': "未登录", 'zh-TW': "未登入", en: "Not signed in" },
  'sidecar.noAccounts': { 'zh-CN': "尚未检测到已登记账号", 'zh-TW': "尚未偵測到已登記帳號", en: "No registered accounts detected" },
  'sidecar.waitingQuota': { 'zh-CN': "等待配额快照返回", 'zh-TW': "等待配額快照回傳", en: "Waiting for quota snapshot" },
  'sidecar.unknownPlan': { 'zh-CN': "未知套餐", 'zh-TW': "未知方案", en: "Unknown plan" },
  'sidecar.quotaPool': { 'zh-CN': "配额池", 'zh-TW': "配額池", en: "Quota pool" },
  'sidecar.segMessages': { 'zh-CN': "消息", 'zh-TW': "訊息", en: "Messages" },
  'sidecar.segTools': { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tools" },
  'sidecar.segSystem': { 'zh-CN': "系统提示", 'zh-TW': "系統提示", en: "System prompt" },
  'sidecar.segUsed': { 'zh-CN': "当前已用", 'zh-TW': "目前使用", en: "Used" },
  'sidecar.limitRangeErr': { 'zh-CN': "请输入 dynamic、10%-100% 比例，或 32000-2000000（支持 K/M）", 'zh-TW': "請輸入 dynamic、10%-100% 比例，或 32000-2000000（支援 K/M）", en: "Enter dynamic, 10%-100%, or 32000-2000000 (K/M supported)" },
  'sidecar.limitApplied': { 'zh-CN': "已应用全局上下文上限 {val}", 'zh-TW': "已套用全域上下文上限 {val}", en: "Applied global context limit {val}" },
  'sidecar.relaunching': { 'zh-CN': "正在重启 Antigravity…", 'zh-TW': "正在重啟 Antigravity…", en: "Restarting Antigravity…" },
  'sidecar.relaunchTriggered': { 'zh-CN': "已触发重启，请稍候窗口恢复", 'zh-TW': "已觸發重啟，請稍候視窗恢復", en: "Restart triggered; waiting for window" },
  'sidecar.switchingTo': { 'zh-CN': "正在切换至 {email}", 'zh-TW': "正在切換至 {email}", en: "Switching to {email}" },
  'sidecar.shortcutSynced': { 'zh-CN': "已同步快捷方式（更新 {n} 项）", 'zh-TW': "已同步捷徑（更新 {n} 項）", en: "Shortcuts synced ({n} updated)" },
  'sidecar.opFailed': { 'zh-CN': "操作失败: {err}", 'zh-TW': "操作失敗: {err}", en: "Operation failed: {err}" },
  'extModels.title': { 'zh-CN': "外部模型接入与独立计费", 'zh-TW': "外部模型接入與獨立計費", en: "External Models & Independent Billing" },
  'extModels.experimentalBadge': { 'zh-CN': "本地 API 分流", 'zh-TW': "本機 API 分流", en: "Local API Routing" },
  'extModels.desc': { 'zh-CN': "默认关闭. 仅选中的外部模型发往所填官方或兼容 API，内置模型原样直连. 密钥仅保存在本机 context-viewer-models.json 且界面不回显.", 'zh-TW': "預設關閉. 僅選中的外部模型發往所填官方或相容 API，內建模型原樣直連. 金鑰僅儲存在本機 context-viewer-models.json 且介面不回顯.", en: "Off by default. Only selected external models route to your API endpoint; built-in models stay direct. Keys stay local in context-viewer-models.json and are never echoed." },
  'extModels.enabled': { 'zh-CN': "已启用", 'zh-TW': "已啟用", en: "Enabled" },
  'extModels.disabled': { 'zh-CN': "已关闭", 'zh-TW': "已關閉", en: "Off" },
  'extModels.lsAttached': { 'zh-CN': "语言服务已挂载 · 外部模型已在原生模型选择器就绪", 'zh-TW': "語言服務已掛載 · 外部模型已在原生模型選擇器就緒", en: "Language Server attached · external models ready in native picker" },
  'extModels.lsRestartNeeded': { 'zh-CN': "保存后点击右侧「立即重启语言服务」即可在原生模型选择器生效", 'zh-TW': "儲存後點擊右側「立即重啟語言服務」即可在原生模型選擇器生效", en: "Save and restart Language Server to activate external models in the native picker" },
  'extModels.addCustomProvider': { 'zh-CN': "自定义服务商", 'zh-TW': "自訂服務商", en: "Custom Provider" },
  'extModels.newProviderName': { 'zh-CN': "新服务商", 'zh-TW': "新服務商", en: "Custom Provider" },
  'extModels.field.providerName': { 'zh-CN': "提供商名称", 'zh-TW': "提供商名稱", en: "Provider Name" },
  'extModels.field.protocol': { 'zh-CN': "协议格式", 'zh-TW': "協定格式", en: "Protocol" },
  'extModels.field.baseUrl': { 'zh-CN': "API 基础地址", 'zh-TW': "API 基礎位址", en: "API Base URL" },
  'extModels.field.apiKey': { 'zh-CN': "API Key", 'zh-TW': "API Key", en: "API Key" },
  'extModels.field.apiKeyPlaceholderNew': { 'zh-CN': "请输入 API 密钥", 'zh-TW': "請輸入 API 金鑰", en: "Enter API key" },
  'extModels.field.apiKeyPlaceholderKeep': { 'zh-CN': "留空沿用已保存密钥", 'zh-TW': "留空沿用已儲存金鑰", en: "Leave blank to keep saved key" },
  'extModels.btn.detect': { 'zh-CN': "自动检测模型列表", 'zh-TW': "自動偵測模型列表", en: "Detect Models" },
  'extModels.btn.detecting': { 'zh-CN': "正在检测…", 'zh-TW': "正在偵測…", en: "Detecting…" },
  'extModels.btn.restorePreset': { 'zh-CN': "载入官方预设", 'zh-TW': "載入官方預設", en: "Load Official Presets" },
  'extModels.btn.addModel': { 'zh-CN': "手动添加模型", 'zh-TW': "手動新增模型", en: "Add Model" },
  'extModels.btn.removeDraft': { 'zh-CN': "移除草稿", 'zh-TW': "移除草稿", en: "Remove Draft" },
  'extModels.btn.removeModel': { 'zh-CN': "移除模型", 'zh-TW': "移除模型", en: "Remove Model" },
  'btn.appliedCheck': { 'zh-CN': "✓ 已应用", 'zh-TW': "✓ 已套用", en: "✓ Applied" },
  'btn.savedCheck': { 'zh-CN': "✓ 已保存", 'zh-TW': "✓ 已儲存", en: "✓ Saved" },
  'btn.appliedHint': { 'zh-CN': "当前设置已生效，修改任意项后可再次应用", 'zh-TW': "目前設定已生效，修改任意項目後可再次套用", en: "Settings are active. Modify any option to apply again." },
  'extModels.btn.save': { 'zh-CN': "保存外部模型配置", 'zh-TW': "儲存外部模型設定", en: "Save External Model Settings" },
  'extModels.btn.saving': { 'zh-CN': "正在保存…", 'zh-TW': "正在儲存…", en: "Saving…" },
  'extModels.btn.apply': { 'zh-CN': "应用外部模型配置", 'zh-TW': "套用外部模型設定", en: "Apply External Model Settings" },
  'extModels.btn.applying': { 'zh-CN': "正在应用…", 'zh-TW': "正在套用…", en: "Applying…" },
  'extModels.btn.syncing': { 'zh-CN': "正在同步模型…", 'zh-TW': "正在同步模型…", en: "Syncing models…" },
  'extModels.btn.clearAllModels': { 'zh-CN': "一键移除所有模型", 'zh-TW': "一鍵移除所有模型", en: "Remove All Models" },
  'extModels.msg.savedAutoRestarting': { 'zh-CN': "已应用 · 正在自动重启语言服务并刷新模型选择器…", 'zh-TW': "已套用 · 正在自動重啟語言服務並重新整理模型選擇器…", en: "Applied · Restarting Language Server to refresh native model picker…" },
  'extModels.detect.search': { 'zh-CN': "筛选模型…", 'zh-TW': "篩選模型…", en: "Filter models…" },
  'extModels.detect.selectAll': { 'zh-CN': "全选", 'zh-TW': "全選", en: "Select All" },
  'extModels.detect.done': { 'zh-CN': "完成", 'zh-TW': "完成", en: "Done" },
  'extModels.emptyModels': { 'zh-CN': "当前服务商暂未添加模型，可点击上方「自动检测」「载入官方预设」或「手动添加模型」.", 'zh-TW': "目前服務商尚未新增模型，可點擊上方「自動偵測」「載入官方預設」或「手動新增模型」.", en: "No models added for this provider yet. Use Detect Models, Load Official Presets, or Add Model." },
  'extModels.untitledModel': { 'zh-CN': "新增模型", 'zh-TW': "新增模型", en: "New Model" },
  'extModels.thinkingLabel': { 'zh-CN': "思考强度", 'zh-TW': "思考強度", en: "Thinking" },
  'extModels.field.modelId': { 'zh-CN': "模型 ID", 'zh-TW': "模型 ID", en: "Model ID" },
  'extModels.field.displayName': { 'zh-CN': "显示名称", 'zh-TW': "顯示名稱", en: "Display Name" },
  'extModels.field.contextWindow': { 'zh-CN': "上下文窗口", 'zh-TW': "上下文視窗", en: "Context Window" },
  'extModels.field.maxOutput': { 'zh-CN': "最大输出", 'zh-TW': "最大輸出", en: "Max Output" },
  'extModels.field.thinkingLevels': { 'zh-CN': "原生思考强度档位（选中 ≥2 项即自动激活客户端 Thinking effort 二级菜单）", 'zh-TW': "原生思考強度檔位（選中 ≥2 項即自動啟用用戶端 Thinking effort 二級選單）", en: "Native Thinking Effort Levels (select 2+ to activate native Thinking effort submenu)" },
  'extModels.effort.none': { 'zh-CN': "关闭", 'zh-TW': "關閉", en: "Off" },
  'extModels.effort.minimal': { 'zh-CN': "极低", 'zh-TW': "極低", en: "Minimal" },
  'extModels.effort.low': { 'zh-CN': "低", 'zh-TW': "低", en: "Low" },
  'extModels.effort.medium': { 'zh-CN': "中", 'zh-TW': "中", en: "Medium" },
  'extModels.effort.high': { 'zh-CN': "高", 'zh-TW': "高", en: "High" },
  'extModels.effort.xhigh': { 'zh-CN': "超高", 'zh-TW': "超高", en: "Extra High" },
  'extModels.effort.max': { 'zh-CN': "最大", 'zh-TW': "最大", en: "Max" },
  'extModels.flag.tools': { 'zh-CN': "工具调用", 'zh-TW': "工具呼叫", en: "Tools" },
  'extModels.flag.vision': { 'zh-CN': "图片理解", 'zh-TW': "圖片理解", en: "Vision" },
  'extModels.flag.orchestrator': { 'zh-CN': "编排器", 'zh-TW': "編排器", en: "Orchestrator" },
  'extModels.flag.executor': { 'zh-CN': "执行器", 'zh-TW': "執行器", en: "Executor" },
  'extModels.pricing.title': { 'zh-CN': "API 计费单价（美元 / 百万 Token）", 'zh-TW': "API 計費單價（美元 / 百萬 Token）", en: "API Pricing (USD / 1M tokens)" },
  'extModels.pricing.custom': { 'zh-CN': "自定义", 'zh-TW': "自訂", en: "Custom" },
  'extModels.pricing.reference': { 'zh-CN': "参考价", 'zh-TW': "參考價", en: "Reference" },
  'extModels.pricing.unpriced': { 'zh-CN': "未定价", 'zh-TW': "未定價", en: "Unpriced" },
  'extModels.pricing.input': { 'zh-CN': "输入单价", 'zh-TW': "輸入單價", en: "Input" },
  'extModels.pricing.output': { 'zh-CN': "输出单价", 'zh-TW': "輸出單價", en: "Output" },
  'extModels.pricing.cache': { 'zh-CN': "缓存读取", 'zh-TW': "快取讀取", en: "Cache Read" },
  'extModels.pricing.write': { 'zh-CN': "缓存写入", 'zh-TW': "快取寫入", en: "Cache Write" },
  'extModels.msg.savedDisabled': { 'zh-CN': "已保存 · 外部模型已关闭", 'zh-TW': "已儲存 · 外部模型已關閉", en: "Saved · External models disabled" },
  'extModels.msg.savedConnected': { 'zh-CN': "已保存 · 本地 API 代理运行中", 'zh-TW': "已儲存 · 本機 API 代理執行中", en: "Saved · Local API proxy active" },
  'extModels.msg.savedNeedRestart': { 'zh-CN': "已保存 · 请重启语言服务以在模型选择器生效", 'zh-TW': "已儲存 · 請重啟語言服務以在模型選擇器生效", en: "Saved · Restart Language Server to apply" },
  'extModels.err.detectFailed': { 'zh-CN': "模型目录检测失败", 'zh-TW': "模型目錄偵測失敗", en: "Model detection failed" },
  'extModels.err.saveFailed': { 'zh-CN': "保存外部模型配置失败", 'zh-TW': "儲存外部模型設定失敗", en: "Failed to save external model settings" },
  'extModels.pickerFooterLabel': { 'zh-CN': "外部模型", 'zh-TW': "外部模型", en: "External Models" },
  'extModels.pickerFooterBtn': { 'zh-CN': "配置", 'zh-TW': "設定", en: "Configure" },
  'extModels.subagent.title': { 'zh-CN': "子代理模型路由", 'zh-TW': "子代理模型路由", en: "Subagent Model Routing" },
  'extModels.subagent.desc': { 'zh-CN': "自定义子代理调用所用的第三方外部模型，内部轻量检查等系统请求保持直连.", 'zh-TW': "自訂子代理呼叫所用的第三方外部模型，內部輕量檢查等系統請求維持直連.", en: "Customize which external model subagent calls use; lightweight internal host checks stay direct." },
  'extModels.subagent.modeDefault': { 'zh-CN': "宿主默认", 'zh-TW': "宿主預設", en: "Host Default" },
  'extModels.subagent.modeFollowActive': { 'zh-CN': "跟随当前外部模型", 'zh-TW': "跟隨目前外部模型", en: "Follow Active External" },
  'extModels.subagent.modeCustom': { 'zh-CN': "自定义指定", 'zh-TW': "自訂指定", en: "Custom DIY" },
  'extModels.subagent.followHint': { 'zh-CN': "主会话使用外部模型时，子代理自动沿用同款模型；切回原生模型或内部轻量请求时自动直连官方.", 'zh-TW': "主工作階段使用外部模型時，子代理自動沿用同款模型；切回原生模型或內部輕量請求時自動直連官方.", en: "Subagents inherit the active external model from the main chat; native sessions and internal host requests stay direct." },
  'extModels.subagent.targetLabel': { 'zh-CN': "默认子代理模型", 'zh-TW': "預設子代理模型", en: "Default Subagent Model" },
  'extModels.subagent.selectPlaceholder': { 'zh-CN': "选择已启用的外部模型", 'zh-TW': "選擇已啟用的外部模型", en: "Select an enabled external model" },
  'extModels.subagent.noModelsHint': { 'zh-CN': "请先在下方至少启用一个外部模型", 'zh-TW': "請先在下方至少啟用一個外部模型", en: "Enable at least one external model below first" },
  'extModels.subagent.slotOverridesToggle': { 'zh-CN': "按模型档位分别指定（可选）", 'zh-TW': "依模型檔位分別指定（選填）", en: "Per-Tier Slot Overrides (Optional)" },
  'extModels.subagent.slotFlashLite': { 'zh-CN': "Flash Lite 槽位", 'zh-TW': "Flash Lite 槽位", en: "Flash Lite Slot" },
  'extModels.subagent.slotFlash': { 'zh-CN': "Flash 槽位", 'zh-TW': "Flash 槽位", en: "Flash Slot" },
  'extModels.subagent.slotPro': { 'zh-CN': "Pro 槽位", 'zh-TW': "Pro 槽位", en: "Pro Slot" },
  'extModels.subagent.inheritDefault': { 'zh-CN': "跟随上方默认子代理模型", 'zh-TW': "跟隨上方預設子代理模型", en: "Follow Default Subagent Model" },
  'sidecar.cm.title': { 'zh-CN': "模型提供方", 'zh-TW': "模型提供方", en: "Model Providers" },
  'sidecar.cm.enable': { 'zh-CN': "启用外部模型", 'zh-TW': "啟用外部模型", en: "Enable external models" },
  'sidecar.cm.keyNote': { 'zh-CN': "密钥以明文保存在本机. 已保存的模型可停用，编号会保留.", 'zh-TW': "金鑰以明文儲存在本機. 已儲存的模型可停用，編號會保留.", en: "API keys are stored locally. Saved models can be disabled while keeping their slots." },
  'sidecar.cm.recentUsage': { 'zh-CN': "最近调用与缓存", 'zh-TW': "最近呼叫與快取", en: "Recent Calls & Cache" },
  'sidecar.cm.effort.none': { 'zh-CN': "关闭", 'zh-TW': "關閉", en: "Off" },
  'sidecar.cm.effort.minimal': { 'zh-CN': "最小", 'zh-TW': "最小", en: "Minimal" },
  'sidecar.cm.effort.low': { 'zh-CN': "低", 'zh-TW': "低", en: "Low" },
  'sidecar.cm.effort.medium': { 'zh-CN': "中", 'zh-TW': "中", en: "Medium" },
  'sidecar.cm.effort.high': { 'zh-CN': "高", 'zh-TW': "高", en: "High" },
  'sidecar.cm.effort.xhigh': { 'zh-CN': "超高", 'zh-TW': "超高", en: "Extra High" },
  'sidecar.cm.effort.max': { 'zh-CN': "最大", 'zh-TW': "最大", en: "Max" },
  'sidecar.cm.newProvider': { 'zh-CN': "新提供方", 'zh-TW': "新提供方", en: "New provider" },
  'sidecar.cm.providerId': { 'zh-CN': "提供方 ID", 'zh-TW': "提供方 ID", en: "Provider ID" },
  'sidecar.cm.providerName': { 'zh-CN': "提供方名称", 'zh-TW': "提供方名稱", en: "Provider Name" },
  'sidecar.cm.protocol': { 'zh-CN': "协议", 'zh-TW': "協定", en: "Protocol" },
  'sidecar.cm.baseUrl': { 'zh-CN': "API 基础地址", 'zh-TW': "API 基礎位址", en: "API Base URL" },
  'sidecar.cm.keyKeep': { 'zh-CN': "留空沿用原密钥", 'zh-TW': "留空沿用原金鑰", en: "Leave blank to keep key" },
  'sidecar.cm.keyEnter': { 'zh-CN': "请输入密钥", 'zh-TW': "請輸入金鑰", en: "Enter API key" },
  'sidecar.cm.enableProvider': { 'zh-CN': "启用提供方", 'zh-TW': "啟用提供方", en: "Enable provider" },
  'sidecar.cm.allowLanHttp': { 'zh-CN': "允许局域网 HTTP 明文传输", 'zh-TW': "允許區域網路 HTTP 明文傳輸", en: "Allow plaintext LAN HTTP" },
  'sidecar.cm.openaiToolsNote': { 'zh-CN': "部分模型仅在 Responses 下支持工具调用.", 'zh-TW': "部分模型僅在 Responses 下支援工具呼叫.", en: "Some models only support tool calls over Responses API." },
  'sidecar.cm.detectedModels': { 'zh-CN': "检测到的模型", 'zh-TW': "偵測到的模型", en: "Detected models" },
  'sidecar.cm.detectCount': { 'zh-CN': "共 {total} 个，已选 {selected} 个", 'zh-TW': "共 {total} 個，已選 {selected} 個", en: "{total} total, {selected} selected" },
  'sidecar.cm.selectAll': { 'zh-CN': "全选", 'zh-TW': "全選", en: "Select All" },
  'sidecar.cm.deselectAll': { 'zh-CN': "取消全选", 'zh-TW': "取消全選", en: "Deselect All" },
  'sidecar.cm.done': { 'zh-CN': "完成", 'zh-TW': "完成", en: "Done" },
  'sidecar.cm.autoDetect': { 'zh-CN': "自动检测模型", 'zh-TW': "自動偵測模型", en: "Auto-Detect Models" },
  'sidecar.cm.detectingCatalog': { 'zh-CN': "正在读取模型目录…", 'zh-TW': "正在讀取模型目錄…", en: "Loading model catalog…" },
  'sidecar.cm.configChangedRedetect': { 'zh-CN': "配置已变化，请重新检测", 'zh-TW': "設定已變更，請重新偵測", en: "Settings changed, please detect again" },
  'sidecar.cm.detectHint': { 'zh-CN': "勾选添加，取消勾选移除. 点击「保存配置」后生效.", 'zh-TW': "勾選新增，取消勾選移除. 點擊「儲存設定」後生效.", en: "Check to add, uncheck to remove. Click Save to apply." },
  'sidecar.cm.detectFailed': { 'zh-CN': "检测失败", 'zh-TW': "偵測失敗", en: "Detection failed" },
  'sidecar.cm.restorePreset': { 'zh-CN': "恢复官方预设", 'zh-TW': "恢復官方預設", en: "Restore Official Presets" },
  'sidecar.cm.presetRestored': { 'zh-CN': "已恢复官方地址与模型规格，保留启用状态和额外模型.", 'zh-TW': "已恢復官方位址與模型規格，保留啟用狀態與額外模型.", en: "Restored official URL and model specs while keeping enabled state and extra models." },
  'sidecar.cm.keyRequiredNew': { 'zh-CN': "新地址或协议需填写密钥", 'zh-TW': "新位址或協定需填寫金鑰", en: "API key required for new URL or protocol" },
  'sidecar.cm.destChangedReenterKey': { 'zh-CN': "目标已变更，请重新输入密钥", 'zh-TW': "目標已變更，請重新輸入金鑰", en: "Destination changed, please re-enter API key" },
  'sidecar.cm.undoRemove': { 'zh-CN': "撤销移除 {name}", 'zh-TW': "復原移除 {name}", en: "Undo remove {name}" },
  'sidecar.cm.draft': { 'zh-CN': "草稿", 'zh-TW': "草稿", en: "draft" },
  'sidecar.cm.addModelTitle': { 'zh-CN': "新增模型", 'zh-TW': "新增模型", en: "New model" },
  'sidecar.cm.modelId': { 'zh-CN': "模型 ID", 'zh-TW': "模型 ID", en: "Model ID" },
  'sidecar.cm.displayName': { 'zh-CN': "显示名称", 'zh-TW': "顯示名稱", en: "Display Name" },
  'sidecar.cm.contextLength': { 'zh-CN': "上下文长度", 'zh-TW': "上下文長度", en: "Context Length" },
  'sidecar.cm.gptCtxMode': { 'zh-CN': "GPT 上下文模式", 'zh-TW': "GPT 上下文模式", en: "GPT Context Mode" },
  'sidecar.cm.gptCtx272': { 'zh-CN': "272K（默认）", 'zh-TW': "272K（預設）", en: "272K (default)" },
  'sidecar.cm.gptCtx1m': { 'zh-CN': "1.05M（长上下文）", 'zh-TW': "1.05M（長上下文）", en: "1.05M (long context)" },
  'sidecar.cm.custom': { 'zh-CN': "自定义", 'zh-TW': "自訂", en: "Custom" },
  'sidecar.cm.gptCtxWarn': { 'zh-CN': "超过 272K 可能按双倍价格计费，请确认节点支持长上下文.", 'zh-TW': "超過 272K 可能按雙倍價格計費，請確認節點支援長上下文.", en: "Above 272K may incur 2x pricing. Verify endpoint supports long context." },
  'sidecar.cm.maxOutput': { 'zh-CN': "最大输出", 'zh-TW': "最大輸出", en: "Max Output" },
  'sidecar.cm.providerDefault': { 'zh-CN': "服务商默认", 'zh-TW': "服務商預設", en: "Provider default" },
  'sidecar.cm.defaultEffort': { 'zh-CN': "默认思考等级", 'zh-TW': "預設思考等級", en: "Default Thinking Effort" },
  'sidecar.cm.levelsHint': { 'zh-CN': "原生菜单可选等级（勾选至少两项，含默认等级）", 'zh-TW': "原生選單可選等級（勾選至少兩項，含預設等級）", en: "Native picker effort levels (select at least 2 including default)" },
  'sidecar.cm.apiPricing': { 'zh-CN': "API 价格", 'zh-TW': "API 價格", en: "API Pricing" },
  'sidecar.cm.priceRef': { 'zh-CN': "参考价", 'zh-TW': "參考價", en: "Reference" },
  'sidecar.cm.priceUnset': { 'zh-CN': "未定价", 'zh-TW': "未定價", en: "Unpriced" },
  'sidecar.cm.pricingNote': { 'zh-CN': "美元 / 百万 Token · 采用当前费率重估历史. 缓存单价留空按输入价.", 'zh-TW': "美元 / 百萬 Token · 採用目前費率重估歷史. 快取單價留空按輸入價.", en: "USD / 1M tokens · Re-estimates history with current rates. Blank cache rate uses input rate." },
  'sidecar.cm.priceInput': { 'zh-CN': "输入", 'zh-TW': "輸入", en: "Input" },
  'sidecar.cm.priceOutput': { 'zh-CN': "输出", 'zh-TW': "輸出", en: "Output" },
  'sidecar.cm.priceCache': { 'zh-CN': "缓存读取", 'zh-TW': "快取讀取", en: "Cache Read" },
  'sidecar.cm.priceWrite': { 'zh-CN': "缓存写入", 'zh-TW': "快取寫入", en: "Cache Write" },
  'sidecar.cm.priceThreshold': { 'zh-CN': "输入阈值（含缓存，留空关闭）", 'zh-TW': "輸入閾值（含快取，留空關閉）", en: "Input threshold (incl. cache, blank to disable)" },
  'sidecar.cm.priceInputFactor': { 'zh-CN': "超过阈值的输入倍率", 'zh-TW': "超過閾值的輸入倍率", en: "Over-threshold input multiplier" },
  'sidecar.cm.priceOutputFactor': { 'zh-CN': "超过阈值的输出倍率", 'zh-TW': "超過閾值的輸出倍率", en: "Over-threshold output multiplier" },
  'sidecar.cm.pricePeakFactor': { 'zh-CN': "指定时段倍率", 'zh-TW': "指定時段倍率", en: "Scheduled window multiplier" },
  'sidecar.cm.priceScope': { 'zh-CN': "长上下文计费范围", 'zh-TW': "長上下文計費範圍", en: "Long-context billing scope" },
  'sidecar.cm.scopeWhole': { 'zh-CN': "整笔请求", 'zh-TW': "整筆請求", en: "Whole request" },
  'sidecar.cm.scopeExcess': { 'zh-CN': "仅超出输入（按比例分摊）", 'zh-TW': "僅超出輸入（按比例分攤）", en: "Excess input only (pro-rated)" },
  'sidecar.cm.priceWindows': { 'zh-CN': "计价时段 UTC，逗号分隔", 'zh-TW': "計價時段 UTC，逗號分隔", en: "UTC billing windows (comma-separated)" },
  'sidecar.cm.priceWorkdays': { 'zh-CN': "限周一至周五，排除中国假期（2026–2027）", 'zh-TW': "限週一至週五，排除中國假期（2026–2027）", en: "Mon–Fri only, excluding CN holidays (2026–2027)" },
  'sidecar.cm.deepseekPeakNote': { 'zh-CN': "DeepSeek 默认高峰为北京时间 09:00–12:00、14:00–18:00.", 'zh-TW': "DeepSeek 預設尖峰為北京時間 09:00–12:00、14:00–18:00.", en: "DeepSeek default peak hours: Beijing time 09:00–12:00, 14:00–18:00." },
  'sidecar.cm.restoreRefPrice': { 'zh-CN': "恢复参考价", 'zh-TW': "恢復參考價", en: "Restore Reference Price" },
  'sidecar.cm.allowTools': { 'zh-CN': "允许工具调用", 'zh-TW': "允許工具呼叫", en: "Allow tool calls" },
  'sidecar.cm.thinkingBudget': { 'zh-CN': "思考预算", 'zh-TW': "思考預算", en: "Thinking Budget" },
  'sidecar.cm.deepseekThinking': { 'zh-CN': "DeepSeek 深度思考", 'zh-TW': "DeepSeek 深度思考", en: "DeepSeek Thinking" },
  'sidecar.cm.default': { 'zh-CN': "默认", 'zh-TW': "預設", en: "Default" },
  'sidecar.cm.on': { 'zh-CN': "开启", 'zh-TW': "開啟", en: "On" },
  'sidecar.cm.off': { 'zh-CN': "关闭", 'zh-TW': "關閉", en: "Off" },
  'sidecar.cm.codexCompat': { 'zh-CN': "Codex 兼容模式", 'zh-TW': "Codex 相容模式", en: "Codex compatibility mode" },
  'sidecar.cm.flagEnabled': { 'zh-CN': "启用", 'zh-TW': "啟用", en: "Enabled" },
  'sidecar.cm.flagVision': { 'zh-CN': "图片", 'zh-TW': "圖片", en: "Vision" },
  'sidecar.cm.flagOrchestrator': { 'zh-CN': "编排器", 'zh-TW': "編排器", en: "Orchestrator" },
  'sidecar.cm.flagExecutor': { 'zh-CN': "执行器", 'zh-TW': "執行器", en: "Executor" },
  'sidecar.cm.removeModel': { 'zh-CN': "移除模型", 'zh-TW': "移除模型", en: "Remove Model" },
  'sidecar.cm.manualAddModel': { 'zh-CN': "添加模型", 'zh-TW': "新增模型", en: "Add Model" },
  'sidecar.cm.removeDraft': { 'zh-CN': "移除草稿", 'zh-TW': "移除草稿", en: "Remove Draft" },
  'sidecar.cm.customProviders': { 'zh-CN': "自定义提供方", 'zh-TW': "自訂提供方", en: "Custom Providers" },
  'sidecar.cm.addCustomProvider': { 'zh-CN': "添加自定义提供方", 'zh-TW': "新增自訂提供方", en: "Add Custom Provider" },
  'sidecar.cm.errInvalidUrlOrNum': { 'zh-CN': "请检查地址和数字范围", 'zh-TW': "請檢查位址與數字範圍", en: "Please check URL and number ranges" },
  'sidecar.cm.errLoadFailed': { 'zh-CN': "读取失败，请检查配置后重新展开", 'zh-TW': "讀取失敗，請檢查設定後重新展開", en: "Failed to load settings. Check config and expand again." },
  'sidecar.cm.saveConfig': { 'zh-CN': "保存配置", 'zh-TW': "儲存設定", en: "Save Settings" },
  'sidecar.cm.errNeedIdAndUrl': { 'zh-CN': "请填写提供商 ID 和地址", 'zh-TW': "請填寫提供商 ID 與位址", en: "Provider ID and Base URL are required" },
  'sidecar.cm.errInvalidId': { 'zh-CN': "提供商 ID 仅允许 1–64 个字母、数字、下划线或连字符", 'zh-TW': "提供商 ID 僅允許 1–64 個字母、數字、底線或連字號", en: "Provider ID allows 1–64 letters, digits, underscores or hyphens" },
  'sidecar.cm.errNeedKey': { 'zh-CN': "{id} 需要填写密钥", 'zh-TW': "{id} 需要填寫金鑰", en: "{id} requires an API key" },
  'sidecar.cm.errNeedModelId': { 'zh-CN': "{id} 缺少模型 ID", 'zh-TW': "{id} 缺少模型 ID", en: "{id} is missing a Model ID" },
  'sidecar.cm.errMinTwoLevels': { 'zh-CN': "请选择至少两个可选等级，或全部取消以使用固定等级", 'zh-TW': "請選擇至少兩個可選等級，或全部取消以使用固定等級", en: "Select at least 2 effort levels, or deselect all for fixed effort" },
  'sidecar.cm.errNeedOneModel': { 'zh-CN': "请至少启用一个模型", 'zh-TW': "請至少啟用一個模型", en: "Please enable at least one model" },
  'sidecar.cm.savedDisabled': { 'zh-CN': "已保存，自定义模型已停用", 'zh-TW': "已儲存，自訂模型已停用", en: "Saved · custom models disabled" },
  'sidecar.cm.savedConnected': { 'zh-CN': "已保存，目录已连接，生成链路需单独验证", 'zh-TW': "已儲存，目錄已連線，生成鏈路需單獨驗證", en: "Saved · catalog connected" },
  'sidecar.cm.savedPendingLs': { 'zh-CN': "已保存，尚未连接语言服务，请检查代理后重试", 'zh-TW': "已儲存，尚未連線語言服務，請檢查代理後重試", en: "Saved · Language Server not connected yet" },
  'sidecar.cm.saveFailed': { 'zh-CN': "保存失败", 'zh-TW': "儲存失敗", en: "Save failed" },
  'sidecar.cm.statusConflict': { 'zh-CN': "模型编号冲突", 'zh-TW': "模型編號衝突", en: "Slot conflict" },
  'sidecar.cm.statusDisabled': { 'zh-CN': "已停用", 'zh-TW': "已停用", en: "Disabled" },
  'sidecar.cm.statusNoLs': { 'zh-CN': "未连接语言服务", 'zh-TW': "未連線語言服務", en: "Language Server disconnected" },
  'sidecar.cm.statusPending': { 'zh-CN': "已收到生成请求，等待响应", 'zh-TW': "已收到生成請求，等待回應", en: "Request pending" },
  'sidecar.cm.statusHttpErr': { 'zh-CN': "提供商返回 HTTP {status}", 'zh-TW': "提供商返回 HTTP {status}", en: "Provider HTTP {status}" },
  'sidecar.cm.statusGenFailed': { 'zh-CN': "生成失败，请检查连接或请求格式", 'zh-TW': "生成失敗，請檢查連線或請求格式", en: "Generation failed, check connection or format" },
  'sidecar.cm.statusCancelled': { 'zh-CN': "请求已取消", 'zh-TW': "請求已取消", en: "Request cancelled" },
  'sidecar.cm.statusDoneNoUsage': { 'zh-CN': "已完成，提供商未返回用量", 'zh-TW': "已完成，提供商未返回用量", en: "Completed, no usage returned" },
  'sidecar.cm.statusCatalogReady': { 'zh-CN': "已写入模型目录", 'zh-TW': "已寫入模型目錄", en: "In model catalog" },
  'sidecar.cm.statusWaitCatalog': { 'zh-CN': "已连接，等待目录刷新", 'zh-TW': "已連線，等待目錄重新整理", en: "Connected, waiting for catalog refresh" },
  'sidecar.cm.statusRolesReady': { 'zh-CN': "已写入角色列表", 'zh-TW': "已寫入角色列表", en: "In role list" },
  'sidecar.cm.statusNoGenYet': { 'zh-CN': "尚未收到生成请求", 'zh-TW': "尚未收到生成請求", en: "No requests yet" },
  'sidecar.cm.statusUsageLine': { 'zh-CN': "最近输入 {inp} · 输出 {out} · 缓存 {cache}", 'zh-TW': "最近輸入 {inp} · 輸出 {out} · 快取 {cache}", en: "In {inp} · Out {out} · Cache {cache}" },
  'sidecar.ctxRemaining': { 'zh-CN': "剩余预算", 'zh-TW': "剩餘預算", en: "Remaining" },
  'sidecar.ctxHeadroom': { 'zh-CN': "可用余量", 'zh-TW': "可用餘量", en: "Headroom" },
  'sidecar.ctxActiveSegs': { 'zh-CN': "构成项", 'zh-TW': "構成項", en: "Segments" },
  'sidecar.ctxSegUnit': { 'zh-CN': "{n} 项", 'zh-TW': "{n} 項", en: "{n} items" },
  'sidecar.cm.savedShort': { 'zh-CN': "已保存", 'zh-TW': "已儲存", en: "Saved" },
  'sidecar.cm.apiKeyLabel': { 'zh-CN': "API 密钥", 'zh-TW': "API 金鑰", en: "API Key" },
  'sidecar.cm.endpointPreview': { 'zh-CN': "请求端点", 'zh-TW': "請求端點", en: "Endpoint" },
  'sidecar.cm.modelsSection': { 'zh-CN': "已配置模型", 'zh-TW': "已設定模型", en: "Configured Models" },
  'sidecar.cm.emptyModelsHint': { 'zh-CN': "暂未添加模型，可点击「自动检测模型」或「添加模型」.", 'zh-TW': "尚未新增模型，可點擊「自動偵測模型」或「新增模型」.", en: "No models configured yet. Use Auto-Detect Models or Add Model." },
  'sidecar.cm.emptyCustomHint': { 'zh-CN': "暂无自定义提供方，点击下方按钮添加兼容接口.", 'zh-TW': "尚無自訂提供方，點擊下方按鈕新增相容介面.", en: "No custom providers yet. Add a compatible endpoint below." },
  'sidecar.cm.emptyUsageHint': { 'zh-CN': "尚无外部模型调用记录", 'zh-TW': "尚無外部模型呼叫記錄", en: "No external model calls recorded yet" },
  'common.close': { 'zh-CN': "关闭", 'zh-TW': "關閉", en: "Close" },
  'common.other': { 'zh-CN': "其他", 'zh-TW': "其他", en: "Other" },
  'common.callsUnit': { 'zh-CN': "次调用", 'zh-TW': "次呼叫", en: "calls" },
  'common.cacheShort': { 'zh-CN': "缓存", 'zh-TW': "快取", en: "Cache" },
  'common.justNow': { 'zh-CN': "刚刚", 'zh-TW': "剛剛", en: "Just now" },
  'common.minsAgo': { 'zh-CN': "{n} 分钟前", 'zh-TW': "{n} 分鐘前", en: "{n}m ago" },
  'common.hoursAgo': { 'zh-CN': "{n} 小时前", 'zh-TW': "{n} 小時前", en: "{n}h ago" },
  'common.daysAgo': { 'zh-CN': "{n} 天前", 'zh-TW': "{n} 天前", en: "{n}d ago" },
  'common.noMatchingOptions': { 'zh-CN': "无匹配选项", 'zh-TW': "無符合項目", en: "No matching options" },
  'common.searchPlaceholder': { 'zh-CN': "搜索…", 'zh-TW': "搜尋…", en: "Search..." },
  'common.done': { 'zh-CN': "已完成", 'zh-TW': "已完成", en: "Done" },
  'common.actionIncomplete': { 'zh-CN': "操作未完成", 'zh-TW': "操作未完成", en: "Action not completed" },
  'common.emptyResponse': { 'zh-CN': "空响应", 'zh-TW': "空回應", en: "Empty response" },
  'common.updatedAt': { 'zh-CN': "数据时间: {time}", 'zh-TW': "資料時間: {time}", en: "Updated: {time}" },
  'nextPrompt.tabToFill': { 'zh-CN': "填入", 'zh-TW': "填入", en: "to fill" },
  'speed.kindE2e': { 'zh-CN': "端到端", 'zh-TW': "端到端", en: "End-to-end" },
  'speed.kindStreaming': { 'zh-CN': "累计流式", 'zh-TW': "累計串流", en: "Cumulative streaming" },
  'speed.shortStreamUnreliable': { 'zh-CN': "耗时过短，速度不可靠", 'zh-TW': "耗時過短，速度不可靠", en: "Duration too short; speed unreliable" },
  'reqLog.provisionalTimeTooltip': { 'zh-CN': "{time} · 未获取到精确请求时间，显示为本地记录时间", 'zh-TW': "{time} · 未取得精確請求時間，顯示為本機記錄時間", en: "{time} · Exact request time unavailable; showing local recorded time" },
  'reqTable.syncUpdatedCount': { 'zh-CN': "价格已同步 · 更新了 {n} 个模型", 'zh-TW': "價格已同步 · 更新了 {n} 個模型", en: "Prices synced · updated {n} models" },
  'reqTable.export': { 'zh-CN': '导出', 'zh-TW': '匯出', en: 'Export' },
  'reqTable.exporting': { 'zh-CN': '导出中…', 'zh-TW': '匯出中…', en: 'Exporting…' },
  'reqTable.exportCsv': { 'zh-CN': '导出 CSV', 'zh-TW': '匯出 CSV', en: 'Export CSV' },
  'reqTable.exportJson': { 'zh-CN': '导出 JSON', 'zh-TW': '匯出 JSON', en: 'Export JSON' },
  'reqTable.exportOk': { 'zh-CN': '已导出 {n} 条请求（{format}）', 'zh-TW': '已匯出 {n} 筆請求（{format}）', en: 'Exported {n} requests ({format})' },
  'reqTable.exportEmpty': { 'zh-CN': '当前筛选条件下没有可导出的记录', 'zh-TW': '目前篩選條件下沒有可匯出的記錄', en: 'No records match the active filter' },
  'reqTable.exportFail': { 'zh-CN': '导出失败：{err}', 'zh-TW': '匯出失敗：{err}', en: 'Export failed: {err}' },
  'composer.statusTooltip': { 'zh-CN': "当前会话运行状态", 'zh-TW': "目前工作階段執行狀態", en: "Current session runtime status" },
  'composer.speedTooltip': { 'zh-CN': "输出速度与会话轮步", 'zh-TW': "輸出速度與工作階段輪步", en: "Output speed & session turns" },
  'composer.contextTooltipBtn': { 'zh-CN': "上下文详情", 'zh-TW': "上下文詳情", en: "Context details" },
  'tpl.backToChatAria': { 'zh-CN': "返回聊天", 'zh-TW': "返回聊天", en: "Back to chat" },
  'tpl.tokensStatTotal': { 'zh-CN': "累计", 'zh-TW': "累計", en: "Total" },
  'tpl.tokensStatToday': { 'zh-CN': "今日", 'zh-TW': "今日", en: "Today" },
  'tpl.tokensStatMonth': { 'zh-CN': "本月", 'zh-TW': "本月", en: "Month" },
  'tpl.tokensStatYear': { 'zh-CN': "本年", 'zh-TW': "本年", en: "Year" },
  'tpl.heatColorLvl0': { 'zh-CN': "热力图第1档颜色", 'zh-TW': "熱力圖第1檔顏色", en: "Heatmap level 1 color" },
  'tpl.heatColorLvl1': { 'zh-CN': "热力图第2档颜色", 'zh-TW': "熱力圖第2檔顏色", en: "Heatmap level 2 color" },
  'tpl.heatColorLvl2': { 'zh-CN': "热力图第3档颜色", 'zh-TW': "熱力圖第3檔顏色", en: "Heatmap level 3 color" },
  'tpl.heatColorLvl3': { 'zh-CN': "热力图第4档颜色", 'zh-TW': "熱力圖第4檔顏色", en: "Heatmap level 4 color" },
  'tpl.heatColorLvl4': { 'zh-CN': "热力图第5档颜色", 'zh-TW': "熱力圖第5檔顏色", en: "Heatmap level 5 color" },
  'tpl.heatColorLow': { 'zh-CN': "热力图少端颜色", 'zh-TW': "熱力圖少端顏色", en: "Heatmap low-end color" },
  'tpl.heatColorHigh': { 'zh-CN': "热力图多端颜色", 'zh-TW': "熱力圖多端顏色", en: "Heatmap high-end color" },
  'quota.board.pickColorAria': { 'zh-CN': "选择进度条颜色", 'zh-TW': "選擇進度條顏色", en: "Select progress bar color" },
  'quota.board.customColorTitle': { 'zh-CN': "自定义进度条颜色 · 双击恢复默认", 'zh-TW': "自訂進度條顏色 · 雙擊恢復預設", en: "Customize bar color · Double-click to reset" },
  'quota.board.customColorAria': { 'zh-CN': "自定义该进度条颜色", 'zh-TW': "自訂該進度條顏色", en: "Customize this bar color" },
  'quota.board.autoStartArmed': { 'zh-CN': '自动启动待命', 'zh-TW': '自動啟動待命', en: 'Auto-start armed' },
  'quota.board.autoStartChecking': { 'zh-CN': '正在启动计时', 'zh-TW': '正在啟動計時', en: 'Starting timer' },
  'quota.board.autoStartCooldown': { 'zh-CN': '冷却 {time}', 'zh-TW': '冷卻 {time}', en: 'Cooldown {time}' },
  'quota.board.autoStartPaused': { 'zh-CN': '自动启动已暂停', 'zh-TW': '自動啟動已暫停', en: 'Auto-start paused' },
  'quota.board.autoStartArmedTip': { 'zh-CN': '该窗口当前满额且未开始计时，已开启自动启动', 'zh-TW': '此視窗目前滿額且未開始計時，已開啟自動啟動', en: 'Full unstarted window with auto-start enabled' },
  'quota.board.autoStartCheckingTip': { 'zh-CN': '正在发送最小探针并核验重置计时', 'zh-TW': '正在傳送最小探針並驗證重設計時', en: 'Sending minimal probe and verifying reset timer' },
  'quota.board.autoStartCooldownTip': { 'zh-CN': '自动启动冷却中 · 剩余 {time}', 'zh-TW': '自動啟動冷卻中 · 剩餘 {time}', en: 'Auto-start cooling down · {time} left' },
  'quota.board.autoStartPausedTip': { 'zh-CN': '自动启动已因安全保护暂停', 'zh-TW': '自動啟動已因安全保護暫停', en: 'Auto-start paused by safety guard' },
  'quota.board.autoStartOpenSettings': { 'zh-CN': '前往自动启动设置', 'zh-TW': '前往自動啟動設定', en: 'Open auto-start settings' },
  'quota.win.5h': { 'zh-CN': "5小时限额", 'zh-TW': "5小時限額", en: "5h Window" },
  'quota.win.weekly': { 'zh-CN': "每周限额", 'zh-TW': "每週限額", en: "Weekly Window" },
  'quota.win.daily': { 'zh-CN': "每日限额", 'zh-TW': "每日限額", en: "Daily Window" },
  'quota.win.primary': { 'zh-CN': "当前主限额", 'zh-TW': "目前主限額", en: "Primary Quota" },
  'duration.dayHr': { 'zh-CN': "{d}天{h}小时", 'zh-TW': "{d}天{h}小時", en: "{d}d {h}h" },
  'plan.cycleOpt.freePromo': { 'zh-CN': "免费/赠送", 'zh-TW': "免費/贈送", en: "Free / Promo" },
  'models.err.requestCancelled': { 'zh-CN': "请求已取消", 'zh-TW': "請求已取消", en: "Request cancelled" },
  'models.err.sendFailed': { 'zh-CN': "发送失败", 'zh-TW': "發送失敗", en: "Send failed" },
  'models.err.unifiedModelMax': { 'zh-CN': "统一模式下各模型容量不同，请改为具体整数或切回“按模型分别设置”后选择最大可用.", 'zh-TW': "統一模式下各模型容量不同，請改為具體整數或切回「依模型分別設定」後選擇最大可用.", en: "Model capacities vary in unified mode. Enter an exact integer or switch to Per-Model mode to use Model Max." },
  'models.err.missingMetadata': { 'zh-CN': "尚未获取到当前模型的上下文窗口与最大输出元数据，暂无法自动计算最大可用预算.", 'zh-TW': "尚未取得目前模型的上下文視窗與最大輸出中繼資料，暫無法自動計算最大可用預算.", en: "Context window and max output metadata are not yet available for this model; cannot calculate Model Max." },
  'models.err.unknownPolicyMax': { 'zh-CN': "当前客户端运行策略未知或待重启确认，暂无法计算当前环境最大可用上限（模型理论输入上限 {max} tokens）.", 'zh-TW': "目前用戶端執行策略未知或待重啟確認，暫無法計算目前環境最大可用上限（模型理論輸入上限 {max} tokens）.", en: "Client runtime policy is unknown or pending restart; cannot compute the effective max limit (model theoretical input cap: {max} tokens)." },
  'models.eval.metaUnavailable': { 'zh-CN': "未获取到模型信息", 'zh-TW': "未取得模型資訊", en: "Model metadata unavailable" },
  'models.eval.noVerify': { 'zh-CN': "尚无本次验证", 'zh-TW': "尚無本次驗證", en: "Not verified in this session" },
  'models.eval.defaultPassthrough': { 'zh-CN': "默认透传（未附加自定义参数）", 'zh-TW': "預設透傳（未附加自訂參數）", en: "Default passthrough (no override)" },
  'models.eval.reqIncomplete': { 'zh-CN': "请求未完成", 'zh-TW': "請求未完成", en: "Request incomplete" },
  'models.eval.sendFailedDetail': { 'zh-CN': "发送失败（{err}）", 'zh-TW': "發送失敗（{err}）", en: "Send failed ({err})" },
  'models.eval.aborted': { 'zh-CN': "已取消发送", 'zh-TW': "已取消發送", en: "Aborted" },
  'models.eval.uninjectable': { 'zh-CN': "透传未注入（缺少可靠模型/不支持帧）", 'zh-TW': "透傳未注入（缺少可靠模型/不支援影格）", en: "Passthrough (missing model identity / frame)" },
  'models.eval.dynamicCleared': { 'zh-CN': "动态跟随（已清除固定数值）", 'zh-TW': "動態跟隨（已清除固定數值）", en: "Dynamic (fixed limit cleared)" },
  'models.eval.historicalOnly': { 'zh-CN': "仅见历史观测 {budget} tokens{effort}（当前设置尚无本次验证）", 'zh-TW': "僅見歷史觀測 {budget} tokens{effort}（目前設定尚無本次驗證）", en: "Historical only: {budget} tokens{effort} (current setting unverified)" },
  'models.eval.diagSaved': { 'zh-CN': "已保存目标参数，将在下次发起请求时自动注入并发送.", 'zh-TW': "已儲存目標參數，將在下次發起請求時自動注入並發送.", en: "Saved target limit; it will be injected automatically on the next request." },
  'models.eval.diagDefaultConfirmed': { 'zh-CN': "本次请求已按客户端默认透传（未附加自定义覆盖），收到新回复确认实际采用 {budget} tokens.", 'zh-TW': "本次請求已依用戶端預設透傳（未附加自訂覆寫），收到新回覆確認實際採用 {budget} tokens.", en: "Passed through as client default (no override); reply confirmed {budget} tokens." },
  'models.eval.diagDefaultPending': { 'zh-CN': "已恢复/保持客户端默认（不附加覆盖参数），将在下一次发送时生效并验证实际采用值.", 'zh-TW': "已還原/維持用戶端預設（不附加覆寫參數），將在下一次發送時生效並驗證實際採用值.", en: "Client default active (no override); verified on next request." },
  'models.eval.badgeSendFailed': { 'zh-CN': "发送失败（未确认）", 'zh-TW': "發送失敗（未確認）", en: "Send failed (unconfirmed)" },
  'models.eval.networkErr': { 'zh-CN': "网络或传输错误", 'zh-TW': "網路或傳輸錯誤", en: "network or transport error" },
  'models.eval.diagSendFailed': { 'zh-CN': "本次请求发送失败（{err}），因此无法确认实际预算.", 'zh-TW': "本次請求發送失敗（{err}），因此無法確認實際預算.", en: "Request failed ({err}); actual budget could not be confirmed." },
  'models.eval.badgeAborted': { 'zh-CN': "已取消（未确认）", 'zh-TW': "已取消（未確認）", en: "Aborted (unconfirmed)" },
  'models.eval.diagAborted': { 'zh-CN': "本次请求在完成前被取消，未收到新回复.", 'zh-TW': "本次請求在完成前被取消，未收到新回覆.", en: "Request was cancelled before a reply was received." },
  'models.eval.badgeUninjectable': { 'zh-CN': "本次未注入（已透传）", 'zh-TW': "本次未注入（已透傳）", en: "Not injected (passthrough)" },
  'models.eval.uninjectableReason': { 'zh-CN': "缺少可靠模型身份或协议格式不支持", 'zh-TW': "缺少可靠模型身分或協定格式不支援", en: "missing model identity or unsupported frame" },
  'models.eval.diagUninjectable': { 'zh-CN': "未能向本次请求自动注入参数（{reason}），已保持原样透传.", 'zh-TW': "未能向本次請求自動注入參數（{reason}），已保持原樣透傳.", en: "Could not inject override ({reason}); passed through unchanged." },
  'models.eval.diagConfirmedDynamic': { 'zh-CN': "已启用动态跟随模式，本次发送后实测返回预算 {budget} tokens.", 'zh-TW': "已啟用動態跟隨模式，本次發送後實測回傳預算 {budget} tokens.", en: "Dynamic mode active; observed response budget {budget} tokens." },
  'models.eval.diagConfirmedFixed': { 'zh-CN': "请求实际携带 {sent}，本次发送后服务端返回预算 {budget} tokens，完全吻合.", 'zh-TW': "請求實際攜帶 {sent}，本次發送後伺服器端回傳預算 {budget} tokens，完全吻合.", en: "Sent {sent}; server confirmed {budget} tokens." },
  'models.eval.badgeClamped': { 'zh-CN': "受模型上限限制", 'zh-TW': "受模型上限限制", en: "Clamped by model cap" },
  'models.eval.diagClamped': { 'zh-CN': "请求携带 {sent} tokens，受已知模型/服务端上限（{cap} tokens）限制，实际采用 {budget} tokens.", 'zh-TW': "請求攜帶 {sent} tokens，受已知模型/伺服器端上限（{cap} tokens）限制，實際採用 {budget} tokens.", en: "Sent {sent} tokens, clamped to {budget} tokens by known cap ({cap} tokens)." },
  'models.eval.diagMismatch': { 'zh-CN': "目标设置（{target} tokens）与发送后实际观测预算（{budget} tokens）不一致，原因待确认.", 'zh-TW': "目標設定（{target} tokens）與發送後實際觀測預算（{budget} tokens）不一致，原因待確認.", en: "Target ({target} tokens) differs from observed budget ({budget} tokens)." },
  'models.eval.unavailSuffix': { 'zh-CN': "（模型可用性说明：{reason}）", 'zh-TW': "（模型可用性說明：{reason}）", en: " ({reason})" },
  'models.eval.badgeTimeout': { 'zh-CN': "确认超时（未观测到新回复）", 'zh-TW': "確認逾時（未觀測到新回覆）", en: "Timed out (unconfirmed)" },
  'models.eval.diagTimeoutDefault': { 'zh-CN': "已按客户端默认透传发送请求，但超过 {sec} 秒未观测到新回复中的预算回传.", 'zh-TW': "已依用戶端預設透傳發送請求，但超過 {sec} 秒未觀測到新回覆中的預算回傳.", en: "Sent with client default, but no budget confirmation arrived within {sec}s." },
  'models.eval.diagTimeoutOverride': { 'zh-CN': "已在请求中携带设置（{setting}），但超过 {sec} 秒未观测到新回复中的预算回传.", 'zh-TW': "已在請求中攜帶設定（{setting}），但超過 {sec} 秒未觀測到新回覆中的預算回傳.", en: "Sent override ({setting}), but no reply arrived within {sec}s." },
  'models.eval.badgeDefaultDispatched': { 'zh-CN': "已默认透传，等待确认", 'zh-TW': "已預設透傳，等待確認", en: "Passthrough sent; awaiting confirm" },
  'models.eval.diagDispatchedDefault': { 'zh-CN': "已按客户端默认透传发出请求（未附加覆盖参数），等待收到新回复以确认服务端实际预算.", 'zh-TW': "已依用戶端預設透傳發出請求（未附加覆寫參數），等待收到新回覆以確認伺服器端實際預算.", en: "Sent with client default (no override); awaiting reply to confirm allocated budget." },
  'models.eval.diagDispatchedOverride': { 'zh-CN': "已在本次请求中成功注入参数（{setting}），等待收到新回复以确认实际分配预算.", 'zh-TW': "已在本次請求中成功注入參數（{setting}），等待收到新回覆以確認實際分配預算.", en: "Injected ({setting}); awaiting reply to confirm budget." },
  'models.eval.diagPending': { 'zh-CN': "已保存目标设置（{target}），下一次在对应模型发起发送时将自动注入.", 'zh-TW': "已儲存目標設定（{target}），下一次在對應模型發起發送時將自動注入.", en: "Saved ({target}); will be injected on the next request for this model." },
  'models.cap.windowUnknown': { 'zh-CN': "未知（待获取元数据）", 'zh-TW': "未知（待取得中繼資料）", en: "Unknown (metadata pending)" },
  'models.cap.srcCatalog': { 'zh-CN': "GetAvailableModels 目录", 'zh-TW': "GetAvailableModels 目錄", en: "GetAvailableModels Catalog" },
  'models.cap.srcStep': { 'zh-CN': "会话 Step ModelInfo", 'zh-TW': "工作階段 Step ModelInfo", en: "Session Step ModelInfo" },
  'models.cap.sourcePrefix': { 'zh-CN': "来源：{src}", 'zh-TW': "來源：{src}", en: "Source: {src}" },
  'models.cap.noMetadataNote': { 'zh-CN': "尚未获取到当前账号/步骤的模型窗口与最大输出元数据（不按模型名称推测上限）.", 'zh-TW': "尚未取得目前帳號/步驟的模型視窗與最大輸出中繼資料（不依模型名稱推測上限）.", en: "Window & max output metadata not received for current account/step (never inferred from name)." },
  'models.cap.tierVarianceNote': { 'zh-CN': "注意：该模型不同力度档位报告了不同容量/最大输出，可调上限取安全交集，详情见下方「档位能力」.", 'zh-TW': "注意：該模型不同力度檔位回報了不同容量/最大輸出，可調上限取安全交集，詳情見下方「檔位能力」.", en: "Note: effort tiers report varying window/output caps; adjustable limit uses safe intersection (see Tier Capabilities below)." },
  'models.cap.diskMismatchNote': { 'zh-CN': "磁盘配置与运行中进程尚未确认一致：以下预测与默认预算均按未确认处理，请勿当作已实机生效.", 'zh-TW': "磁碟設定與執行中程序尚未確認一致：以下預測與預設預算均依未確認處理，請勿當作已實機生效.", en: "Disk config and running process not yet verified consistent: projections are treated as unconfirmed." },
  'models.proj.clampedModelMax': { 'zh-CN': "受模型上限限制 -> 预计 {tokens}（最大可用）", 'zh-TW': "受模型上限限制 -> 預計 {tokens}（最大可用）", en: "Capped by model max -> ~{tokens}" },
  'models.proj.exceedsPolicy': { 'zh-CN': "超出当前客户端限制 -> 预计仅保底 {tokens}（策略上限 {limit}）", 'zh-TW': "超出目前用戶端限制 -> 預計僅保底 {tokens}（策略上限 {limit}）", en: "Exceeds policy -> ~{tokens} (limit {limit})" },
  'models.proj.clampedPolicy': { 'zh-CN': "受当前客户端限制 -> 预计 {tokens}（策略上限 {limit}）", 'zh-TW': "受目前用戶端限制 -> 預計 {tokens}（策略上限 {limit}）", en: "Capped by policy -> ~{tokens} (limit {limit})" },
  'models.proj.pendingRestart': { 'zh-CN': "待验证（磁盘已改，客户端未重启）", 'zh-TW': "待重啟確認（磁碟已改）", en: "Pending restart (disk updated)" },
  'models.proj.runtimeUnconfirmed': { 'zh-CN': "待验证（运行中进程未确认）", 'zh-TW': "待驗證（執行中程序未確認）", en: "Pending (runtime unconfirmed)" },
  'models.proj.unknownCap': { 'zh-CN': "模型上限未知", 'zh-TW': "模型上限未知", en: "Model cap unknown" },
  'models.proj.clientDefault': { 'zh-CN': "预计 {tokens} tokens（当前策略默认）", 'zh-TW': "預計 {tokens} tokens（目前策略預設）", en: "~{tokens} tokens (Policy default)" },
  'models.proj.dynamicFollow': { 'zh-CN': "预计 {tokens} tokens（Dynamic 默认）", 'zh-TW': "預計 {tokens} tokens（Dynamic 預設）", en: "~{tokens} tokens (Dynamic default)" },
  'models.proj.estimated': { 'zh-CN': "预计 {tokens} tokens", 'zh-TW': "預計 {tokens} tokens", en: "~{tokens} tokens" },
  'models.hint.notice': { 'zh-CN': "模型提示：{text}", 'zh-TW': "模型提示：{text}", en: "Model notice: {text}" },
  'models.hint.unavailable': { 'zh-CN': "不可用原因：{text}", 'zh-TW': "不可用原因：{text}", en: "Unavailable: {text}" },
  'models.hint.partialUnavailable': { 'zh-CN': "部分档位受限：{text}", 'zh-TW': "部分檔位受限：{text}", en: "Partial tier limit: {text}" },
  'models.preset.disabledUnifiedMax': { 'zh-CN': "统一模式下各模型最大可用上限不同，请切换到按模型分别设置或填写具体数值.", 'zh-TW': "統一模式下各模型最大可用上限不同，請切換為依模型個別設定或填寫具體數值.", en: "Max capacity varies per model in unified mode. Switch to Per-Model or enter a specific number." },
  'models.preset.disabledUnknownCap': { 'zh-CN': "尚未获取到该模型的上下文窗口与最大输出元数据，无法计算最大可用值.", 'zh-TW': "尚未取得此模型的上下文視窗與最大輸出中繼資料，無法計算最大可用值.", en: "Context window and max output metadata not loaded yet for this model." },
  'models.preset.disabledUnknownPolicy': { 'zh-CN': "当前客户端运行策略未知或待重启确认，暂无法确定当前环境最大可用上限.", 'zh-TW': "目前用戶端執行策略未知或待重啟確認，暫無法確定目前環境最大可用上限.", en: "Client runtime policy is unknown or pending restart; environment max cannot be verified yet." },
  'models.preset.disabledExceedsMax': { 'zh-CN': "预设 {preset} 超出当前模型理论输入上限 {max}（总窗口 - 最大输出）.", 'zh-TW': "預設 {preset} 超出目前模型理論輸入上限 {max}（總視窗 - 最大輸出）.", en: "Preset {preset} exceeds model theoretical input cap {max} (window - max output)." },
  'insightsDyn.tabOverview': { 'zh-CN': "用量总览", 'zh-TW': "用量總覽", en: "Usage Overview" },
  'insightsDyn.tabCompare': { 'zh-CN': "模型横向比较", 'zh-TW': "模型橫向比較", en: "Model Comparison" },
  'insightsDyn.expandSidebar': { 'zh-CN': "展开侧边栏", 'zh-TW': "展開側邊欄", en: "Expand sidebar" },
  'insightsDyn.refreshing': { 'zh-CN': "刷新中…", 'zh-TW': "重新整理中…", en: "Refreshing…" },
  'insightsDyn.refreshed': { 'zh-CN': "已刷新最新数据", 'zh-TW': "已重新整理最新資料", en: "Refreshed" },
  'insightsDyn.insufficientData': { 'zh-CN': "数据不足", 'zh-TW': "資料不足", en: "Insufficient data" },
  'insightsDyn.futureDateTip': { 'zh-CN': "{date} · 未来日期，暂无记录", 'zh-TW': "{date} · 未來日期，暫無記錄", en: "{date} · Future date, no records" },
  'hmDyn.peak': { 'zh-CN': "峰值月", 'zh-TW': "峰值月", en: "Peak" },
  'hmDyn.unused': { 'zh-CN': "未使用", 'zh-TW': "未使用", en: "Unused" },
  'hmDyn.activeRatio': { 'zh-CN': "活跃 {active}/{total}天", 'zh-TW': "活躍 {active}/{total}天", en: "Active {active}/{total}d" },
  'hmDyn.peakDay': { 'zh-CN': "历史单日峰值", 'zh-TW': "歷史單日峰值", en: "Peak Day" },
  'hmDyn.zeroUsage': { 'zh-CN': "零用量未使用", 'zh-TW': "零用量未使用", en: "Zero Usage" },
  'hmDyn.noRecords': { 'zh-CN': "未产生记录", 'zh-TW': "未產生記錄", en: "No records in active span" },
  'hmDyn.peakSummary': { 'zh-CN': "最高 {date} · {val}", 'zh-TW': "最高 {date} · {val}", en: "Peak {date} · {val}" },
  'hmDyn.clickSyncHint': { 'zh-CN': "点击上方占比块或下方周列联动查看", 'zh-TW': "點擊上方占比塊或下方周列聯動查看", en: "Click bar or week column to sync" },
  'hmDyn.weekVol': { 'zh-CN': "周量", 'zh-TW': "週量", en: "Vol" },
  'hmDyn.pctOf16w': { 'zh-CN': "占 16 周 {pct}%", 'zh-TW': "佔 16 週 {pct}%", en: "{pct}% of 16W" },
  'hmDyn.zeroWeek': { 'zh-CN': "浅色未使用周", 'zh-TW': "淺色未使用週", en: "Zero Week" },
  'hmDyn.pace30d': { 'zh-CN': "近30日均速", 'zh-TW': "近30日均速", en: "30d active pace" },
  'hmDyn.pace7d': { 'zh-CN': "近7日均速", 'zh-TW': "近7日均速", en: "7d active pace" },
  'hmDyn.paceMonth': { 'zh-CN': "月内均速", 'zh-TW': "月內均速", en: "Month pace" },
  'hmDyn.inactive0': { 'zh-CN': "0 tok · 未启用", 'zh-TW': "0 tok · 未啟用", en: "0 tok · Inactive" },
  'hmDyn.pctOfYear': { 'zh-CN': "贡献全年 {pct}% 用量", 'zh-TW': "貢獻全年 {pct}% 用量", en: "{pct}% of year" },
  'hmDyn.firstActiveQ': { 'zh-CN': "首次启用 {date} · 当前活跃季度", 'zh-TW': "首次啟用 {date} · 目前活躍季度", en: "First active {date}" },
  'hmDyn.activeQOverview': { 'zh-CN': "当前季度用量概览", 'zh-TW': "目前季度用量概覽", en: "Active quarter overview" },
  'hmDyn.momPrefix': { 'zh-CN': "环比 ", 'zh-TW': "環比 ", en: "MoM " },
  'hmDyn.daysElapsed': { 'zh-CN': "已过 {elapsed}/{total} 天", 'zh-TW': "已過 {elapsed}/{total} 天", en: "{elapsed}/{total} days elapsed" },
  'hmDyn.activeMonth': { 'zh-CN': "{q} 活跃月", 'zh-TW': "{q} 活躍月", en: "{q} Active" },
  'hmDyn.idleMonth': { 'zh-CN': "无用量月份", 'zh-TW': "無用量月份", en: "No usage" },
  'hmDyn.zeroPastDays': { 'zh-CN': "零用量过去日: {n} 天", 'zh-TW': "零用量過去日: {n} 天", en: "Zero past days: {n}" },
  'hmDyn.upcoming': { 'zh-CN': "未开始", 'zh-TW': "未開始", en: "Upcoming" },
  'hmDyn.inProgress': { 'zh-CN': "进行中", 'zh-TW': "進行中", en: "In Progress" },
  'hmDyn.peakMonth': { 'zh-CN': "最高月份", 'zh-TW': "最高月份", en: "Peak Month" },
  'hmDyn.firstMonth': { 'zh-CN': "起始月", 'zh-TW': "起始月", en: "First Month" },
  'hmDyn.activeShort': { 'zh-CN': "活跃月", 'zh-TW': "活躍月", en: "Active" },
  'hmDyn.noUsageShort': { 'zh-CN': "无用量", 'zh-TW': "無用量", en: "No Usage" },
  'hmDyn.avgActive': { 'zh-CN': "活跃日均 {val}", 'zh-TW': "活躍日均 {val}", en: "Avg {val}" },
  'hmDyn.soon': { 'zh-CN': "待开启", 'zh-TW': "待開啟", en: "Soon" },
  'hmDyn.peakDayColon': { 'zh-CN': "月内单日最高:", 'zh-TW': "月內單日最高:", en: "Peak day:" },
  'hmDyn.dailyRate': { 'zh-CN': "日均速率", 'zh-TW': "日均速率", en: "Daily rate" },
  'hmDyn.selectedStage': { 'zh-CN': "当前阶段", 'zh-TW': "目前階段", en: "Selected Stage" },
  'hmDyn.dailyAvg': { 'zh-CN': "日均用量", 'zh-TW': "日均用量", en: "Daily Avg" },
  'hmDyn.added': { 'zh-CN': "阶段增量", 'zh-TW': "階段增量", en: "Added" },
  'hmDyn.cost': { 'zh-CN': "阶段费用", 'zh-TW': "階段費用", en: "Cost" },
  'hmDyn.byModel': { 'zh-CN': "按模型", 'zh-TW': "依模型", en: "By Model" },
  'hmDyn.byCache': { 'zh-CN': "按缓存与读写", 'zh-TW': "依快取與讀寫", en: "Cache / I/O" },
  'hmDyn.byMonth': { 'zh-CN': "按月份", 'zh-TW': "依月份", en: "By Month" },
  'hmDyn.byWeek': { 'zh-CN': "按周次", 'zh-TW': "依週次", en: "By Week" },
  'hmDyn.allModels': { 'zh-CN': "全量模型合计", 'zh-TW': "全量模型合計", en: "All Models" },
  'hmDyn.cacheHitSub': { 'zh-CN': "缓存命中 {hit}", 'zh-TW': "快取命中 {hit}", en: "Cache {hit}" },
  'hmDyn.othersModels': { 'zh-CN': "其余 {n} 个模型", 'zh-TW': "其餘 {n} 個模型", en: "Others ({n})" },
  'hmDyn.cacheReadTotal': { 'zh-CN': "累计缓存读取", 'zh-TW': "累計快取讀取", en: "Cache Read" },
  'hmDyn.savedCost': { 'zh-CN': "节省 {val}", 'zh-TW': "節省 {val}", en: "Saved ~{val}" },
  'hmDyn.uncachedInput': { 'zh-CN': "新增非缓存输入", 'zh-TW': "新增非快取輸入", en: "Uncached Input" },
  'hmDyn.promptInputSub': { 'zh-CN': "新增上下文输入", 'zh-TW': "新增上下文輸入", en: "Prompt input" },
  'hmDyn.modelOutput': { 'zh-CN': "模型推理输出", 'zh-TW': "模型推理輸出", en: "Model Output" },
  'hmDyn.completionSub': { 'zh-CN': "代码与推理输出", 'zh-TW': "程式碼與推理輸出", en: "Completion & reasoning" },
  'hmDyn.otherMonths': { 'zh-CN': "其余 {n} 个月", 'zh-TW': "其餘 {n} 個月", en: "Other {n} months" },
  'hmDyn.peakWeek': { 'zh-CN': "最高周", 'zh-TW': "最高週", en: "Peak" },
  'hmDyn.runnerUpWeek': { 'zh-CN': "次高周", 'zh-TW': "次高週", en: "2nd" },
  'hmDyn.otherWeeks': { 'zh-CN': "其余 {n} 周合计", 'zh-TW': "其餘 {n} 週合計", en: "Other {n} weeks" },
  'hmDyn.activeDaysCount': { 'zh-CN': "{n}天活跃", 'zh-TW': "{n}天活躍", en: "{n} active days" },
  'hmDyn.cumulative': { 'zh-CN': "累计进度", 'zh-TW': "累計進度", en: "Cumulative" },
  'hmDyn.dailyProgress': { 'zh-CN': "当日进度", 'zh-TW': "當日進度", en: "Daily Progress" },
  'hmDyn.tierBurst': { 'zh-CN': "高用量峰值日 (≥{val})", 'zh-TW': "高用量峰值日 (≥{val})", en: "Peak (≥{val})" },
  'hmDyn.tierHigh': { 'zh-CN': "常用主力日 ({low}–{high})", 'zh-TW': "常用主力日 ({low}–{high})", en: "High ({low}–{high})" },
  'hmDyn.tierNormal': { 'zh-CN': "日常低用量日 (<{val})", 'zh-TW': "日常低用量日 (<{val})", en: "Regular (<{val})" },
  'hmDyn.tierBurstRange': { 'zh-CN': "高用量峰值日 ({range})", 'zh-TW': "高用量峰值日 ({range})", en: "Peak ({range})" },
  'hmDyn.tierHighRange': { 'zh-CN': "常用主力日 ({range})", 'zh-TW': "常用主力日 ({range})", en: "High ({range})" },
  'hmDyn.tierNormalRange': { 'zh-CN': "日常低用量日 ({range})", 'zh-TW': "日常低用量日 ({range})", en: "Regular ({range})" },
  'hmDyn.tierZero': { 'zh-CN': "零用量日 (0 tok)", 'zh-TW': "零用量日 (0 tok)", en: "Zero Usage Days (0)" },
  'hmDyn.selectedDay': { 'zh-CN': "选中日", 'zh-TW': "選中日", en: "Selected Day" },
  'hmDyn.rank': { 'zh-CN': "单日排名", 'zh-TW': "單日排名", en: "Rank" },
  'hmDyn.zeroDayChip': { 'zh-CN': "零用量日", 'zh-TW': "零用量日", en: "Zero Day" },
  'hmDyn.jumpToday': { 'zh-CN': "定位到今天", 'zh-TW': "定位到今天", en: "Jump to Today" },
  'hmDyn.jumpPeak': { 'zh-CN': "定位峰值", 'zh-TW': "定位峰值", en: "Jump to Peak" },
  'hmDyn.unlock': { 'zh-CN': "取消锁定", 'zh-TW': "取消鎖定", en: "Unlock" },
  'hmDyn.zeroCellShort': { 'zh-CN': "0 tok 浅色格", 'zh-TW': "0 tok 淺色格", en: "Zero usage" },
  'ns.riskBadge': { 'zh-CN': "风险提示", 'zh-TW': "風險提示", en: "Risk notice" },
  'accounts.planUnknown': { 'zh-CN': "套餐未知", 'zh-TW': "方案未知", en: "Unknown plan" },
  'accountsPage.filterAria': { 'zh-CN': "按套餐筛选", 'zh-TW': "依方案篩選", en: "Filter by plan" },
  'accountsPage.cmdCopied': { 'zh-CN': "已复制命令 · {cmd}", 'zh-TW': "已複製指令 · {cmd}", en: "Command copied · {cmd}" },
  'models.mode.dynamic': { 'zh-CN': "动态", 'zh-TW': "動態", en: "Dynamic" },
  'models.mode.default': { 'zh-CN': "默认", 'zh-TW': "預設", en: "Default" },
  'models.notice.unifiedClampedModel': { 'zh-CN': "部分模型低于统一值：{list} 预计仅采用各自最大可用上限", 'zh-TW': "部分模型低於統一值：{list} 預計僅採用各自最大可用上限", en: "Some models have lower caps ({list}) and will use their own max limit" },
  'models.notice.unifiedClampedClient': { 'zh-CN': "当前客户端限制为 {limit} tokens，超限模型预计仅保底 {list}", 'zh-TW': "目前用戶端限制為 {limit} tokens，超限模型預計僅保底 {list}", en: "Current client limit is {limit} tokens; capped models will fall back to {list}" },
  'models.notice.unifiedUnconfirmed': { 'zh-CN': "当前客户端运行策略尚未确认/待重启，统一值能否实机采用需后续发送请求验证", 'zh-TW': "目前用戶端執行策略尚未確認/待重啟，統一值能否實機採用需後續發送請求驗證", en: "Client runtime policy is unconfirmed or pending restart; verify unified limit on the next request" },
  'models.notice.unifiedSaved': { 'zh-CN': "已保存统一目标 {limit} tokens. 注意：{details}.", 'zh-TW': "已儲存統一目標 {limit} tokens. 注意：{details}.", en: "Saved unified target {limit} tokens. Note: {details}." },
  'models.notice.capLabel': { 'zh-CN': "上限 {val}", 'zh-TW': "上限 {val}", en: "cap {val}" },
  'models.err.knownModelCap': { 'zh-CN': "已知模型理论上限", 'zh-TW': "已知模型理論上限", en: "known model theoretical cap" },
  'models.err.exceedsModelMax': { 'zh-CN': "输入 {val} 超出 {model} 模型理论输入上限 {cap}（依据元数据：总窗口 - 最大输出）. 请修改为 <= {cap} 或重新选择合法档位，系统不会静默改写数值.", 'zh-TW': "輸入 {val} 超出 {model} 模型理論輸入上限 {cap}（依中繼資料：總視窗 - 最大輸出）. 請修改為 <= {cap} 或重新選擇合法檔位，系統不會靜默改寫數值.", en: "Input {val} exceeds {model} theoretical input cap {cap} (total window minus max output). Set <= {cap} or pick a valid preset; the value will not be silently altered." },
  'models.notice.baseAlreadyDynamic': { 'zh-CN': "底座引擎已处于动态跟随状态. 当前模型设置已保存，下一次发送时尝试应用.", 'zh-TW': "底座引擎已處於動態跟隨狀態. 目前模型設定已儲存，下一次發送時嘗試套用.", en: "Base engine is already in Dynamic mode. Model settings saved and will apply on the next request." },
  'models.notice.baseAppliedSaved': { 'zh-CN': "已应用底座配置. 当前模型设置已保存，下一次发送时尝试应用.", 'zh-TW': "已套用底座設定. 目前模型設定已儲存，下一次發送時嘗試套用.", en: "Base configuration applied. Model settings saved and will apply on the next request." },
  'models.compact.baseUnloaded': { 'zh-CN': "未读取底座", 'zh-TW': "未讀取底座", en: "Base status unavailable" },
  'models.compact.loading': { 'zh-CN': "读取中…", 'zh-TW': "讀取中…", en: "Loading…" },
  'models.compact.exceedsMax': { 'zh-CN': "超出 {model} 模型理论上限 ({cap})", 'zh-TW': "超出 {model} 模型理論上限 ({cap})", en: "Exceeds {model} theoretical cap ({cap})" },
  'models.compact.savedNextSend': { 'zh-CN': "已保存设置，下次发送时应用.", 'zh-TW': "已儲存設定，下次發送時套用.", en: "Settings saved; will apply on next send." },
  'models.compact.unlockedRestart': { 'zh-CN': "底座已解锁，重启客户端后生效.", 'zh-TW': "底座已解鎖，重啟用戶端後生效.", en: "Base unlocked; restart client to take effect." },
  'models.compact.alreadyDynamicSaved': { 'zh-CN': "底座已处于动态跟随，当前模型长度已保存.", 'zh-TW': "底座已處於動態跟隨，目前模型長度已儲存.", en: "Base already in Dynamic mode; model limit saved." },
  'models.compact.appliedSaved': { 'zh-CN': "已应用底座并保存设置.", 'zh-TW': "已套用底座並儲存設定.", en: "Base applied and settings saved." },
  'accounts.usedPct': { 'zh-CN': "已用 {pct}%", 'zh-TW': "已用 {pct}%", en: "{pct}% used" },
  'accounts.remainingPct': { 'zh-CN': "剩余 {pct}%", 'zh-TW': "剩餘 {pct}%", en: "{pct}% left" },
  'accounts.importing': { 'zh-CN': "导入中…", 'zh-TW': "匯入中…", en: "Importing…" },
  'accounts.importFailed': { 'zh-CN': "导入失败", 'zh-TW': "匯入失敗", en: "Import failed" },
  'accounts.autoSwitchRestarting': { 'zh-CN': "已触发自动切号，正在重启客户端", 'zh-TW': "已觸發自動切號，正在重啟用戶端", en: "Auto-switch triggered; restarting client" },
  'accounts.autoSwitchFailed': { 'zh-CN': "自动切号失败，已停止自动切换", 'zh-TW': "自動切號失敗，已停止自動切換", en: "Auto-switch failed; automatic switching paused" },
  'accounts.quotaFetchFailed': { 'zh-CN': "请求模型额度失败", 'zh-TW': "請求模型額度失敗", en: "Failed to fetch model quota" },
  'accounts.refreshFailed': { 'zh-CN': "刷新失败", 'zh-TW': "重新整理失敗", en: "Refresh failed" },
  'csi.sessionsCount': { 'zh-CN': "{count} 会话", 'zh-TW': "{count} 工作階段", en: "{count} sessions" },
  'csi.requestsCount': { 'zh-CN': "{count} 请求", 'zh-TW': "{count} 請求", en: "{count} requests" },
  'sidebarAccount.quota5h': { 'zh-CN': "5 小时额度", 'zh-TW': "5 小時額度", en: "5h Quota" },
  'sidebarAccount.quotaWeekly': { 'zh-CN': "每周额度", 'zh-TW': "每週額度", en: "Weekly Quota" },
  'sidebarAccount.quotaCredits': { 'zh-CN': "可用点数", 'zh-TW': "可用點數", en: "Available Credits" },
  'sidebarAccount.manageUsage': { 'zh-CN': "管理用量", 'zh-TW': "管理用量", en: "Manage Usage" },
  'ns.capsuleFont.minHint': { 'zh-CN': "已达最小字号 8px", 'zh-TW': "已達最小字號 8px", en: "Minimum font size reached (8px)" },
  'ns.capsuleFont.decTitle': { 'zh-CN': "减小五槽位胶囊读数字号", 'zh-TW': "減小五槽位膠囊讀數字號", en: "Decrease capsule metric font size" },
  'ns.capsuleFont.maxHint': { 'zh-CN': "已达最大字号 14px", 'zh-TW': "已達最大字號 14px", en: "Maximum font size reached (14px)" },
  'ns.capsuleFont.incTitle': { 'zh-CN': "增大五槽位胶囊读数字号", 'zh-TW': "增大五槽位膠囊讀數字號", en: "Increase capsule metric font size" },
  'ns.capsuleFont.defaultHint': { 'zh-CN': "当前已是默认字号 10px", 'zh-TW': "目前已是預設字號 10px", en: "Already at default font size (10px)" },
  'ns.capsuleFont.resetTitle': { 'zh-CN': "恢复默认（10px）", 'zh-TW': "恢復預設（10px）", en: "Reset to default (10px)" },
  'ns.installPath.busyHint': { 'zh-CN': "正在处理路径设置，请稍候", 'zh-TW': "正在處理路徑設定，請稍候", en: "Updating path setting, please wait" },
  'ns.installPath.autoHint': { 'zh-CN': "当前已使用自动探测路径，无需恢复", 'zh-TW': "目前已使用自動偵測路徑，無需恢復", en: "Already using auto-detected path" },
  'ns.rehydrate.busyHint': { 'zh-CN': "正在检测或应用状态，请稍候", 'zh-TW': "正在偵測或套用狀態，請稍候", en: "Checking or applying status, please wait" },
  'ns.rehydrate.alreadyOnHint': { 'zh-CN': "当前已开启，无需重复开启", 'zh-TW': "目前已開啟，無需重複開啟", en: "Already enabled" },
  'ns.rehydrate.alreadyOffHint': { 'zh-CN': "当前未开启，无需停用", 'zh-TW': "目前未開啟，無需停用", en: "Already disabled" },
  'update.nativeUpdatedRestart': { 'zh-CN': "已更新原生插件至 {ver}，请在 Plugins 开关重新启用或重启客户端生效", 'zh-TW': "已更新原生外掛至 {ver}，請在 Plugins 開關重新啟用或重啟用戶端生效", en: "Native plugin updated to {ver}. Re-enable it in Plugins or restart the client to take effect" },
  'diag.backendNotReady': { 'zh-CN': "后台尚未就绪", 'zh-TW': "背景服務尚未就緒", en: "Backend is not ready yet" },
  'diag.readTimeout': { 'zh-CN': "读取超时", 'zh-TW': "讀取逾時", en: "Request timed out" },
  'diag.restartForAttachments': { 'zh-CN': "完整重启 Antigravity 后启用附件扫描", 'zh-TW': "完整重啟 Antigravity 後啟用附件掃描", en: "Fully restart Antigravity to enable attachment scanning" },
  'diag.scanInvalidResult': { 'zh-CN': "扫描未返回有效结果", 'zh-TW': "掃描未回傳有效結果", en: "Scan returned no valid result" },
  'models.poolDefaultTitle': { 'zh-CN': "模型配额池", 'zh-TW': "模型配額池", en: "Model quota pool" },
  'fsp.agentMain': { 'zh-CN': "主代理", 'zh-TW': "主代理", en: "Main Agent" },
  'fsp.agentMainShort': { 'zh-CN': "主", 'zh-TW': "主", en: "Main" },
  'fsp.all': { 'zh-CN': "全部", 'zh-TW': "全部", en: "All" },
  'fsp.approxPrefix': { 'zh-CN': "约", 'zh-TW': "約", en: "Est." },
  'fsp.brief.agents': { 'zh-CN': "{n} 代理 · {reqs} 请求", 'zh-TW': "{n} 代理 · {reqs} 請求", en: "{n} agents · {reqs} reqs" },
  'fsp.brief.cmds': { 'zh-CN': "{fail} 失败 / {total} 命令", 'zh-TW': "{fail} 失敗 / {total} 命令", en: "{fail} failed / {total} cmds" },
  'fsp.brief.events': { 'zh-CN': "{n} 事件 · {cmp} 压缩", 'zh-TW': "{n} 事件 · {cmp} 壓縮", en: "{n} events · {cmp} compacted" },
  'fsp.brief.files': { 'zh-CN': "{n} 文件", 'zh-TW': "{n} 檔案", en: "{n} files" },
  'fsp.brief.techOk': { 'zh-CN': "{n} 附件正常", 'zh-TW': "{n} 附件正常", en: "{n} attachments OK" },
  'fsp.brief.techUnreadable': { 'zh-CN': "{n} 附件不可读", 'zh-TW': "{n} 附件不可讀", en: "{n} unreadable attachments" },
  'fsp.brief.trace': { 'zh-CN': "{steps} 步", 'zh-TW': "{steps} 步", en: "{steps} steps" },
  'fsp.cat.dialogue': { 'zh-CN': "对话历史", 'zh-TW': "對話歷史", en: "Conversation" },
  'fsp.cat.dynamic': { 'zh-CN': "动态增长", 'zh-TW': "動態增長", en: "Dynamic" },
  'fsp.cat.files': { 'zh-CN': "代码与文件", 'zh-TW': "程式碼與檔案", en: "Files & Code" },
  'fsp.cat.resident': { 'zh-CN': "常驻基座", 'zh-TW': "常駐基座", en: "Resident Base" },
  'fsp.cat.rules': { 'zh-CN': "规则指令", 'zh-TW': "規則指令", en: "Rules" },
  'fsp.cat.skills': { 'zh-CN': "技能说明", 'zh-TW': "技能說明", en: "Skills" },
  'fsp.cat.system': { 'zh-CN': "系统提示", 'zh-TW': "系統提示", en: "System Prompt" },
  'fsp.cat.thinking': { 'zh-CN': "思考内容", 'zh-TW': "思考內容", en: "Thinking" },
  'fsp.cat.toolResults': { 'zh-CN': "工具返回", 'zh-TW': "工具回傳", en: "Tool Outputs" },
  'fsp.cat.tools': { 'zh-CN': "工具定义", 'zh-TW': "工具定義", en: "Tool Schemas" },
  'fsp.close': { 'zh-CN': "关闭", 'zh-TW': "關閉", en: "Close" },
  'fsp.cmd.failN': { 'zh-CN': "{n} 失败", 'zh-TW': "{n} 失敗", en: "{n} failed" },
  'fsp.col.agent': { 'zh-CN': "代理", 'zh-TW': "代理", en: "Agent" },
  'fsp.col.attachment': { 'zh-CN': "附件", 'zh-TW': "附件", en: "Attachment" },
  'fsp.col.attribute': { 'zh-CN': "属性", 'zh-TW': "屬性", en: "Attribute" },
  'fsp.col.cache': { 'zh-CN': "缓存读", 'zh-TW': "快取讀", en: "Cache Read" },
  'fsp.col.category': { 'zh-CN': "分类", 'zh-TW': "分類", en: "Category" },
  'fsp.col.command': { 'zh-CN': "命令", 'zh-TW': "命令", en: "Command" },
  'fsp.col.content': { 'zh-CN': "内容", 'zh-TW': "內容", en: "Content" },
  'fsp.col.cost': { 'zh-CN': "费用", 'zh-TW': "費用", en: "Cost" },
  'fsp.col.ctx': { 'zh-CN': "上下文", 'zh-TW': "上下文", en: "Context" },
  'fsp.col.delta': { 'zh-CN': "增量", 'zh-TW': "增量", en: "Delta" },
  'fsp.col.diff': { 'zh-CN': "变更", 'zh-TW': "變更", en: "Diff" },
  'fsp.col.dur': { 'zh-CN': "耗时", 'zh-TW': "耗時", en: "Duration" },
  'fsp.col.durBar': { 'zh-CN': "耗时占比", 'zh-TW': "耗時佔比", en: "Duration Bar" },
  'fsp.col.event': { 'zh-CN': "事件", 'zh-TW': "事件", en: "Event" },
  'fsp.col.exit': { 'zh-CN': "退出码", 'zh-TW': "結束碼", en: "Exit" },
  'fsp.col.file': { 'zh-CN': "文件", 'zh-TW': "檔案", en: "File" },
  'fsp.col.flag': { 'zh-CN': "标记", 'zh-TW': "標記", en: "Flags" },
  'fsp.col.fresh': { 'zh-CN': "新增输入", 'zh-TW': "新增輸入", en: "Fresh Input" },
  'fsp.col.hit': { 'zh-CN': "命中率", 'zh-TW': "命中率", en: "Hit Rate" },
  'fsp.col.injected': { 'zh-CN': "注入量", 'zh-TW': "注入量", en: "Injected" },
  'fsp.col.lane': { 'zh-CN': "通道", 'zh-TW': "通道", en: "Lane" },
  'fsp.col.model': { 'zh-CN': "模型", 'zh-TW': "模型", en: "Model" },
  'fsp.col.op': { 'zh-CN': "操作", 'zh-TW': "操作", en: "Action" },
  'fsp.col.out': { 'zh-CN': "输出", 'zh-TW': "輸出", en: "Output" },
  'fsp.col.phase': { 'zh-CN': "阶段", 'zh-TW': "階段", en: "Phase" },
  'fsp.col.prompt': { 'zh-CN': "用户消息", 'zh-TW': "使用者訊息", en: "Prompt" },
  'fsp.col.range': { 'zh-CN': "区间", 'zh-TW': "區間", en: "Range" },
  'fsp.col.reason': { 'zh-CN': "说明", 'zh-TW': "說明", en: "Details" },
  'fsp.col.req': { 'zh-CN': "请求", 'zh-TW': "請求", en: "Req" },
  'fsp.col.share': { 'zh-CN': "占比", 'zh-TW': "佔比", en: "Share" },
  'fsp.col.status': { 'zh-CN': "状态", 'zh-TW': "狀態", en: "Status" },
  'fsp.col.step': { 'zh-CN': "步骤", 'zh-TW': "步驟", en: "Step" },
  'fsp.col.steps': { 'zh-CN': "步数", 'zh-TW': "步數", en: "Steps" },
  'fsp.col.testState': { 'zh-CN': "验证状态", 'zh-TW': "驗證狀態", en: "Verification" },
  'fsp.col.thinking': { 'zh-CN': "思考", 'zh-TW': "思考", en: "Thinking" },
  'fsp.col.time': { 'zh-CN': "时间", 'zh-TW': "時間", en: "Time" },
  'fsp.col.tokens': { 'zh-CN': "Token", 'zh-TW': "Token", en: "Tokens" },
  'fsp.col.tool': { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tool" },
  'fsp.col.total': { 'zh-CN': "总计", 'zh-TW': "總計", en: "Total" },
  'fsp.col.ttft': { 'zh-CN': "首字延迟", 'zh-TW': "首字延遲", en: "TTFT" },
  'fsp.col.turn': { 'zh-CN': "轮次", 'zh-TW': "輪次", en: "Turn" },
  'fsp.col.type': { 'zh-CN': "类型", 'zh-TW': "類型", en: "Type" },
  'fsp.col.used': { 'zh-CN': "占用", 'zh-TW': "佔用", en: "Used" },
  'fsp.collapse': { 'zh-CN': "收起", 'zh-TW': "收合", en: "Collapse" },
  'fsp.cust.all12': { 'zh-CN': "全选 12 卡", 'zh-TW': "全選 12 卡", en: "All 12 cards" },
  'fsp.cust.btn': { 'zh-CN': "定制 {n}/{total}", 'zh-TW': "自訂 {n}/{total}", en: "Customize {n}/{total}" },
  'fsp.cust.defaultName': { 'zh-CN': "自定义预设 {n}", 'zh-TW': "自訂預設 {n}", en: "Custom Preset {n}" },
  'fsp.cust.desc': { 'zh-CN': "点击方块切换显隐、按住手柄拖动排序、调整列宽比例，或另存为自定义预设.", 'zh-TW': "點擊方塊切換顯示、按住手柄拖曳排序、調整欄寬比例，或另存為自訂預設.", en: "Toggle tiles to show/hide cards, drag handles to reorder, adjust width span, or save as a preset." },
  'fsp.cust.dragTip': { 'zh-CN': "按住拖动调整卡片顺序", 'zh-TW': "按住拖曳調整卡片順序", en: "Drag to reorder card" },
  'fsp.cust.fullWidth': { 'zh-CN': "全宽", 'zh-TW': "全寬", en: "Full" },
  'fsp.cust.only3': { 'zh-CN': "仅核心 3 卡", 'zh-TW': "僅核心 3 卡", en: "Core 3 only" },
  'fsp.cust.saveBtn': { 'zh-CN': "存为预设", 'zh-TW': "存為預設", en: "Save preset" },
  'fsp.cust.savedDesc': { 'zh-CN': "已选 {n} 张卡片", 'zh-TW': "已選 {n} 張卡片", en: "{n} cards selected" },
  'fsp.cust.savePh': { 'zh-CN': "输入自定义预设名称", 'zh-TW': "輸入自訂預設名稱", en: "Custom preset name" },
  'fsp.cust.title': { 'zh-CN': "面板卡片配置", 'zh-TW': "面板卡片配置", en: "Panel Layout Configurator" },
  'fsp.drawer.btn': { 'zh-CN': "详情抽屉", 'zh-TW': "詳情抽屜", en: "Inspector" },
  'fsp.drawer.cacheBreakReason': { 'zh-CN': "断缓存原因", 'zh-TW': "斷快取原因", en: "Break Cause" },
  'fsp.drawer.comparePrev': { 'zh-CN': "对比上一请求 R{n}", 'zh-TW': "對比上一請求 R{n}", en: "Compare with R{n}" },
  'fsp.drawer.depthN': { 'zh-CN': "下钻第 {n} 层 · {kind}", 'zh-TW': "下鑽第 {n} 層 · {kind}", en: "Depth {n} · {kind}" },
  'fsp.drawer.expandOnPanel': { 'zh-CN': "在面板展开此卡", 'zh-TW': "在面板展開此卡", en: "Show card on panel" },
  'fsp.drawer.hiddenCardTip': { 'zh-CN': "该条目所属卡片「{card}」当前已隐藏", 'zh-TW': "該條目所屬卡片「{card}」目前已隱藏", en: "Card \"{card}\" for this item is currently hidden" },
  'fsp.drawer.inspectMode': { 'zh-CN': "单点详情", 'zh-TW': "單點詳情", en: "Inspect" },
  'fsp.drawer.isolate': { 'zh-CN': "仅聚焦此项", 'zh-TW': "僅聚焦此項", en: "Isolate" },
  'fsp.drawer.isolated': { 'zh-CN': "已单点聚焦", 'zh-TW': "已單點聚焦", en: "Isolated" },
  'fsp.drawer.linkedMode': { 'zh-CN': "联动 {r} 请求 · {s} 步", 'zh-TW': "連動 {r} 請求 · {s} 步", en: "Linked {r} reqs · {s} steps" },
  'fsp.drawer.matchedSteps': { 'zh-CN': "匹配步骤 ({n})", 'zh-TW': "符合步驟 ({n})", en: "Matched steps ({n})" },
  'fsp.drawer.openFs': { 'zh-CN': "单卡全屏查看", 'zh-TW': "單卡全螢幕檢視", en: "Open fullscreen" },
  'fsp.drawer.phaseBar': { 'zh-CN': "耗时阶段分布", 'zh-TW': "耗時階段分布", en: "Timing Phases" },
  'fsp.drawer.slice': { 'zh-CN': "上下文切片构成", 'zh-TW': "上下文切片構成", en: "Context Breakdown" },
  'fsp.drawer.stepsInReq': { 'zh-CN': "关联执行步骤 ({n})", 'zh-TW': "關聯執行步驟 ({n})", en: "Linked steps ({n})" },
  'fsp.drawer.up': { 'zh-CN': "返回上层", 'zh-TW': "返回上層", en: "Up" },
  'fsp.emptyAgents': { 'zh-CN': "本会话未调用子代理", 'zh-TW': "本工作階段未呼叫子代理", en: "No subagents in this session" },
  'fsp.emptyCommands': { 'zh-CN': "暂无终端命令记录", 'zh-TW': "暫無終端命令紀錄", en: "No commands recorded" },
  'fsp.emptyData': { 'zh-CN': "暂无数据", 'zh-TW': "暫無資料", en: "No data" },
  'fsp.emptyEvents': { 'zh-CN': "暂无上下文事件", 'zh-TW': "暫無上下文事件", en: "No context events" },
  'fsp.emptyFiles': { 'zh-CN': "暂无文件读写记录", 'zh-TW': "暫無檔案讀寫紀錄", en: "No file activity recorded" },
  'fsp.emptyFiltered': { 'zh-CN': "当前筛选范围下无匹配项", 'zh-TW': "目前篩選範圍下無符合項目", en: "No items in current filter scope" },
  'fsp.emptyPrompts': { 'zh-CN': "暂无用户消息记录", 'zh-TW': "暫無使用者訊息紀錄", en: "No prompts recorded" },
  'fsp.emptyRequests': { 'zh-CN': "暂无模型请求记录", 'zh-TW': "暫無模型請求紀錄", en: "No requests recorded" },
  'fsp.emptySteps': { 'zh-CN': "暂无执行步骤记录", 'zh-TW': "暫無執行步驟紀錄", en: "No execution steps recorded" },
  'fsp.estimatedBadge': { 'zh-CN': "本地估算", 'zh-TW': "本機估算", en: "Estimated" },
  'fsp.estimatedPrefix': { 'zh-CN': "约 ", 'zh-TW': "約 ", en: "Est. " },
  'fsp.ev.cache_break': { 'zh-CN': "缓存失效", 'zh-TW': "快取失效", en: "Cache Break" },
  'fsp.ev.compaction': { 'zh-CN': "上下文压缩", 'zh-TW': "上下文壓縮", en: "Compaction" },
  'fsp.ev.context_jump': { 'zh-CN': "上下文突增", 'zh-TW': "上下文突增", en: "Context Spike" },
  'fsp.ev.error': { 'zh-CN': "异常错误", 'zh-TW': "異常錯誤", en: "Error" },
  'fsp.ev.handoff': { 'zh-CN': "代理交接", 'zh-TW': "代理交接", en: "Handoff" },
  'fsp.ev.inject': { 'zh-CN': "内容注入", 'zh-TW': "內容注入", en: "Injection" },
  'fsp.ev.mode': { 'zh-CN': "模式切换", 'zh-TW': "模式切換", en: "Mode Change" },
  'fsp.ev.model': { 'zh-CN': "模型切换", 'zh-TW': "模型切換", en: "Model Switch" },
  'fsp.ev.model_switch': { 'zh-CN': "模型切换", 'zh-TW': "模型切換", en: "Model Switch" },
  'fsp.ev.prune': { 'zh-CN': "历史裁剪", 'zh-TW': "歷史裁剪", en: "Pruned" },
  'fsp.ev.unknown_drop': { 'zh-CN': "占用回落", 'zh-TW': "佔用回落", en: "Context Drop" },
  'fsp.expand': { 'zh-CN': "展开", 'zh-TW': "展開", en: "Expand" },
  'fsp.fb.idleHint': { 'zh-CN': "点击卡片内任意行、图表或按 / 搜索可联动全部视图 · 拖动卡片边缘可自由缩放", 'zh-TW': "點擊卡片內任意列、圖表或按 / 搜尋可連動全部檢視 · 拖曳卡片邊緣可自由縮放", en: "Click any row/chart or press / to link views · Drag card edges to resize" },
  'fsp.fb.idleHintMd': { 'zh-CN': "点击任意行或图表联动全局 · 拖卡片边缘自由缩放", 'zh-TW': "點擊任意列或圖表連動全域 · 拖曳卡片邊緣自由縮放", en: "Click any row or chart to link · Drag edges to resize" },
  'fsp.fb.idleHintSm': { 'zh-CN': "点击图表联动全局 · 拖卡片边缘可缩放", 'zh-TW': "點擊圖表連動全域 · 拖曳卡片邊緣可縮放", en: "Click chart to link · Drag edges to resize" },
  'fsp.fb.linked': { 'zh-CN': "联动范围", 'zh-TW': "連動範圍", en: "Scope" },
  'fsp.file.untestedN': { 'zh-CN': "{n} 未验证", 'zh-TW': "{n} 未驗證", en: "{n} untested" },
  'fsp.filesCount': { 'zh-CN': "{n} 个文件", 'zh-TW': "{n} 個檔案", en: "{n} files" },
  'fsp.fileTest.failed': { 'zh-CN': "验证失败", 'zh-TW': "驗證失敗", en: "Failed" },
  'fsp.fileTest.passed': { 'zh-CN': "已验证", 'zh-TW': "已驗證", en: "Verified" },
  'fsp.fileTest.read_only': { 'zh-CN': "只读", 'zh-TW': "唯讀", en: "Read-only" },
  'fsp.fileTest.tested_fail': { 'zh-CN': "验证失败", 'zh-TW': "驗證失敗", en: "Test Failed" },
  'fsp.fileTest.tested_ok': { 'zh-CN': "验证通过", 'zh-TW': "驗證通過", en: "Tested OK" },
  'fsp.fileTest.unknown': { 'zh-CN': "未知", 'zh-TW': "未知", en: "Unknown" },
  'fsp.fileTest.untested': { 'zh-CN': "未验证", 'zh-TW': "未驗證", en: "Untested" },
  'fsp.flag.anomaly': { 'zh-CN': "异常", 'zh-TW': "異常", en: "Anomaly" },
  'fsp.flag.cache_break': { 'zh-CN': "缓存回落", 'zh-TW': "快取回落", en: "Cache Break" },
  'fsp.flag.cacheBreakTipIdle': { 'zh-CN': "断缓存: 空闲 {min}m 超出 5m 保温期", 'zh-TW': "斷快取: 閒置 {min}m 超出 5m 保溫期", en: "Cache break: idle {min}m exceeded 5m TTL" },
  'fsp.flag.cacheBreakTipModel': { 'zh-CN': "断缓存: 模型由 {from} 切换至 {to}", 'zh-TW': "斷快取: 模型由 {from} 切換至 {to}", en: "Cache break: model switched from {from} to {to}" },
  'fsp.flag.cacheBreakTipPrefix': { 'zh-CN': "断缓存: 前缀内容或工具集变更", 'zh-TW': "斷快取: 前綴內容或工具集變更", en: "Cache break: prefix or toolset changed" },
  'fsp.flag.compacted': { 'zh-CN': "已压缩", 'zh-TW': "已壓縮", en: "Compacted" },
  'fsp.flag.failed': { 'zh-CN': "失败", 'zh-TW': "失敗", en: "Failed" },
  'fsp.flag.interrupted': { 'zh-CN': "中断", 'zh-TW': "中斷", en: "Interrupted" },
  'fsp.flag.low_cache': { 'zh-CN': "低命中", 'zh-TW': "低命中", en: "Low Cache" },
  'fsp.flag.lowCacheShort': { 'zh-CN': "低缓存", 'zh-TW': "低快取", en: "Low cache" },
  'fsp.flag.reasonCatIdle': { 'zh-CN': "空闲超 5m 过期", 'zh-TW': "閒置超 5m 過期", en: "Idle >5m TTL" },
  'fsp.flag.reasonCatModel': { 'zh-CN': "模型或档位切换", 'zh-TW': "模型或檔位切換", en: "Model switch" },
  'fsp.flag.reasonCatPrefix': { 'zh-CN': "前缀或工具变更", 'zh-TW': "前綴或工具變更", en: "Prefix/tools mutated" },
  'fsp.flag.reasonIdle': { 'zh-CN': "空闲过期 ({min}m)", 'zh-TW': "閒置過期 ({min}m)", en: "Idle TTL ({min}m)" },
  'fsp.flag.reasonModel': { 'zh-CN': "模型切换 ({from} → {to})", 'zh-TW': "模型切換 ({from} → {to})", en: "Model switch ({from} → {to})" },
  'fsp.flag.reasonPrefix': { 'zh-CN': "前缀或工具变更", 'zh-TW': "前綴或工具變更", en: "Prefix/tools mutated" },
  'fsp.flag.retry': { 'zh-CN': "重试", 'zh-TW': "重試", en: "Retry" },
  'fsp.flag.retryN': { 'zh-CN': "重试×{n}", 'zh-TW': "重試×{n}", en: "Retry ×{n}" },
  'fsp.flag.slowTtftShort': { 'zh-CN': "慢首字", 'zh-TW': "慢首字", en: "Slow TTFT" },
  'fsp.fs.backFull': { 'zh-CN': "返回完整面板", 'zh-TW': "返回完整面板", en: "Back to panel" },
  'fsp.fs.backShort': { 'zh-CN': "返回", 'zh-TW': "返回", en: "Back" },
  'fsp.fs.backTip': { 'zh-CN': "退出单卡全屏 (Esc)", 'zh-TW': "退出單卡全螢幕 (Esc)", en: "Exit fullscreen (Esc)" },
  'fsp.fs.enterTip': { 'zh-CN': "单卡全屏展开", 'zh-TW': "單卡全螢幕展開", en: "Expand card fullscreen" },
  'fsp.fs.specTag': { 'zh-CN': "全屏规格", 'zh-TW': "全螢幕規格", en: "Fullscreen" },
  'fsp.fs.switchLabel': { 'zh-CN': "切换卡片", 'zh-TW': "切換卡片", en: "Switch card" },
  'fsp.guide.customize': { 'zh-CN': "定制卡片", 'zh-TW': "自訂卡片", en: "Customize cards" },
  'fsp.guide.dismiss': { 'zh-CN': "知道了", 'zh-TW': "知道了", en: "Got it" },
  'fsp.guide.hideBtn': { 'zh-CN': "收起引导", 'zh-TW': "收合引導", en: "Hide guide" },
  'fsp.guide.openBtn': { 'zh-CN': "布局说明", 'zh-TW': "版面說明", en: "Layout tips" },
  'fsp.guide.text': { 'zh-CN': "默认展示全部 12 张会话分析卡片，可随时切换「核心三视图」预设、拖动卡片标题排序或边缘缩放，或点击「定制」自由组合卡片.", 'zh-TW': "預設顯示全部 12 張工作階段分析卡片，可隨時切換「核心三視圖」預設、拖曳卡片標題排序或邊緣縮放，或點擊「自訂」自由組合卡片.", en: "All 12 session cards are shown by default. Switch to Core 3-View, drag headers to reorder or edges to resize, or open Customize." },
  'fsp.guide.try3': { 'zh-CN': "试试核心三视图", 'zh-TW': "試試核心三視圖", en: "Try Core 3-View" },
  'fsp.hostDbBadge': { 'zh-CN': "宿主实测", 'zh-TW': "宿主實測", en: "Host Measured" },
  'fsp.kind.agent': { 'zh-CN': "代理", 'zh-TW': "代理", en: "Agent" },
  'fsp.kind.att': { 'zh-CN': "附件", 'zh-TW': "附件", en: "Attachment" },
  'fsp.kind.cat': { 'zh-CN': "上下文分类", 'zh-TW': "上下文分類", en: "Category" },
  'fsp.kind.cmd': { 'zh-CN': "命令", 'zh-TW': "命令", en: "Command" },
  'fsp.kind.ev': { 'zh-CN': "事件", 'zh-TW': "事件", en: "Event" },
  'fsp.kind.file': { 'zh-CN': "文件", 'zh-TW': "檔案", en: "File" },
  'fsp.kind.flag': { 'zh-CN': "状态标记", 'zh-TW': "狀態標記", en: "Flag" },
  'fsp.kind.fset': { 'zh-CN': "文件集合", 'zh-TW': "檔案集合", en: "File Set" },
  'fsp.kind.kpi': { 'zh-CN': "指标", 'zh-TW': "指標", en: "Metric" },
  'fsp.kind.model': { 'zh-CN': "模型", 'zh-TW': "模型", en: "Model" },
  'fsp.kind.prog': { 'zh-CN': "程序", 'zh-TW': "程式", en: "Program" },
  'fsp.kind.prompt': { 'zh-CN': "用户消息", 'zh-TW': "使用者訊息", en: "Prompt" },
  'fsp.kind.q': { 'zh-CN': "搜索", 'zh-TW': "搜尋", en: "Search" },
  'fsp.kind.range': { 'zh-CN': "请求区间", 'zh-TW': "請求區間", en: "Request Range" },
  'fsp.kind.req': { 'zh-CN': "请求", 'zh-TW': "請求", en: "Request" },
  'fsp.kind.inj': { 'zh-CN': "注入项", 'zh-TW': "注入項", en: "Injected" },
  'fsp.kind.skill': { 'zh-CN': "技能", 'zh-TW': "技能", en: "Skill" },
  'fsp.kind.srange': { 'zh-CN': "步骤区间", 'zh-TW': "步驟區間", en: "Step Range" },
  'fsp.kind.step': { 'zh-CN': "步骤", 'zh-TW': "步驟", en: "Step" },
  'fsp.kind.tool': { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tool" },
  'fsp.kind.trange': { 'zh-CN': "时间区间", 'zh-TW': "時間區間", en: "Time Window" },
  'fsp.kind.turn': { 'zh-CN': "轮次", 'zh-TW': "輪次", en: "Turn" },
  'fsp.kind.win': { 'zh-CN': "窗口", 'zh-TW': "視窗", en: "Window" },
  'fsp.kind.mrange': { 'zh-CN': "内存区间", 'zh-TW': "記憶體區間", en: "Memory Range" },
  'fsp.kind.tok': { 'zh-CN': "Token 构成", 'zh-TW': "Token 構成", en: "Token Type" },
  'fsp.kind.phase': { 'zh-CN': "耗时阶段", 'zh-TW': "耗時階段", en: "Timing Phase" },
  'fsp.status.interrupted': { 'zh-CN': "已中断", 'zh-TW': "已中斷", en: "Interrupted" },
  'fsp.status.streaming': { 'zh-CN': "流式输出中", 'zh-TW': "串流輸出中", en: "Streaming" },
  'fsp.kpi.agentsTotal': { 'zh-CN': "共 {n} 个代理", 'zh-TW': "共 {n} 個代理", en: "{n} agents total" },
  'fsp.kpi.anomaly': { 'zh-CN': "异常与重试", 'zh-TW': "異常與重試", en: "Anomalies" },
  'fsp.kpi.anomalySub': { 'zh-CN': "{fail} 失败 · {retry} 重试 · {brk} 断缓", 'zh-TW': "{fail} 失敗 · {retry} 重試 · {brk} 斷緩", en: "{fail} fail · {retry} retry · {brk} break" },
  'fsp.kpi.anomalySubShort': { 'zh-CN': "{fail}败·{retry}重·{brk}断", 'zh-TW': "{fail}敗·{retry}重·{brk}斷", en: "{fail}F·{retry}R·{brk}B" },
  'fsp.kpi.avg': { 'zh-CN': "均值", 'zh-TW': "均值", en: "Avg" },
  'fsp.kpi.breaksN': { 'zh-CN': "{n} 次断缓", 'zh-TW': "{n} 次斷緩", en: "{n} cache breaks" },
  'fsp.kpi.brushTip': { 'zh-CN': "支持在微型图上左右拖选区间", 'zh-TW': "支援在微型圖上左右拖選區間", en: "Drag across sparkline to select range" },
  'fsp.kpi.cacheHit': { 'zh-CN': "缓存命中率", 'zh-TW': "快取命中率", en: "Cache Hit" },
  'fsp.kpi.cacheIdle': { 'zh-CN': "距上次请求", 'zh-TW': "距上次請求", en: "Since Last Req" },
  'fsp.kpi.clickTip': { 'zh-CN': "点击联动相关视图", 'zh-TW': "點擊連動相關檢視", en: "Click to filter related views" },
  'fsp.kpi.compact': { 'zh-CN': "距压缩阈值", 'zh-TW': "距壓縮閾值", en: "To Compact" },
  'fsp.kpi.compactedN': { 'zh-CN': "已压缩 {n} 次", 'zh-TW': "已壓縮 {n} 次", en: "{n} compacted" },
  'fsp.kpi.context': { 'zh-CN': "上下文占用", 'zh-TW': "上下文佔用", en: "Context" },
  'fsp.kpi.cost': { 'zh-CN': "估算费用", 'zh-TW': "估算費用", en: "Est. Cost" },
  'fsp.kpi.duration': { 'zh-CN': "累计耗时", 'zh-TW': "累計耗時", en: "Total Time" },
  'fsp.kpi.latest': { 'zh-CN': "最近", 'zh-TW': "最近", en: "Latest" },
  'fsp.kpi.measured': { 'zh-CN': "实测", 'zh-TW': "實測", en: "Measured" },
  'fsp.kpi.outShort': { 'zh-CN': "出", 'zh-TW': "出", en: "Out" },
  'fsp.kpi.reqsN': { 'zh-CN': "{n} 次请求", 'zh-TW': "{n} 次請求", en: "{n} reqs" },
  'fsp.kpi.resident': { 'zh-CN': "常驻", 'zh-TW': "常駐", en: "Resident" },
  'fsp.kpi.running': { 'zh-CN': "活动执行", 'zh-TW': "活動執行", en: "Active Tasks" },
  'fsp.kpi.runningSub': { 'zh-CN': "主 {main} · 子 {sub} · 后台 {bg}", 'zh-TW': "主 {main} · 子 {sub} · 背景 {bg}", en: "Main {main} · Sub {sub} · Bg {bg}" },
  'fsp.kpi.runningSubShort': { 'zh-CN': "主{main}·子{sub}·后{bg}", 'zh-TW': "主{main}·子{sub}·背{bg}", en: "M{main}·S{sub}·B{bg}" },
  'fsp.kpi.savedPrefix': { 'zh-CN': "省", 'zh-TW': "省", en: "Saved" },
  'fsp.kpi.scopedAvg': { 'zh-CN': "均值 · {n} 次", 'zh-TW': "均值 · {n} 次", en: "Avg · {n} reqs" },
  'fsp.kpi.sinceLastReq': { 'zh-CN': "距上次间隔", 'zh-TW': "距上次間隔", en: "Since last req" },
  'fsp.kpi.speed': { 'zh-CN': "生成速度", 'zh-TW': "生成速度", en: "Output Speed" },
  'fsp.kpi.stepsN': { 'zh-CN': "{n} 步", 'zh-TW': "{n} 步", en: "{n} steps" },
  'fsp.kpi.thinkNoDouble': { 'zh-CN': "不重复计入", 'zh-TW': "不重複計入", en: "Non-additive" },
  'fsp.kpi.thinkShare': { 'zh-CN': "思考占比", 'zh-TW': "思考佔比", en: "Thinking Share" },
  'fsp.kpi.thinkShort': { 'zh-CN': "思", 'zh-TW': "思", en: "Thk" },
  'fsp.kpi.threshold': { 'zh-CN': "阈值", 'zh-TW': "閾值", en: "Limit" },
  'fsp.kpi.totalTok': { 'zh-CN': "累计 Token", 'zh-TW': "累計 Token", en: "Total Tokens" },
  'fsp.kpi.ttftP50': { 'zh-CN': "首字延迟 P50", 'zh-TW': "首字延遲 P50", en: "TTFT P50" },
  'fsp.lane.background': { 'zh-CN': "后台任务", 'zh-TW': "背景工作", en: "Background" },
  'fsp.lane.command': { 'zh-CN': "命令终端", 'zh-TW': "命令終端", en: "Shell" },
  'fsp.lane.file': { 'zh-CN': "文件读写", 'zh-TW': "檔案讀寫", en: "File" },
  'fsp.lane.model': { 'zh-CN': "模型调用", 'zh-TW': "模型呼叫", en: "Model" },
  'fsp.lane.search': { 'zh-CN': "检索查询", 'zh-TW': "檢索查詢", en: "Search" },
  'fsp.lane.subagent': { 'zh-CN': "子代理", 'zh-TW': "子代理", en: "Subagent" },
  'fsp.linkedN': { 'zh-CN': "已联动 {n} 请求", 'zh-TW': "已連動 {n} 請求", en: "{n} reqs linked" },
  'fsp.mem.free': { 'zh-CN': "剩余可用空间", 'zh-TW': "剩餘可用空間", en: "Free Capacity" },
  'fsp.noBrush': { 'zh-CN': "点击聚焦", 'zh-TW': "點擊聚焦", en: "Click to filter" },
  'fsp.now': { 'zh-CN': "现在", 'zh-TW': "現在", en: "Now" },
  'fsp.ov.ctxAudit': { 'zh-CN': "上下文来源明细", 'zh-TW': "上下文來源明細", en: "Context Breakdown" },
  'fsp.ov.promptLedger': { 'zh-CN': "用户消息账本 ({n})", 'zh-TW': "使用者訊息帳本 ({n})", en: "Prompt Ledger ({n})" },
  'fsp.ov.promptLedgerSub': { 'zh-CN': "点击消息按轮次联动", 'zh-TW': "點擊訊息按輪次連動", en: "Click to filter by turn" },
  'fsp.ov.recentPrompts': { 'zh-CN': "近期用户消息", 'zh-TW': "近期使用者訊息", en: "Recent Prompts" },
  'fsp.preset.costPerf': { 'zh-CN': "成本与耗时", 'zh-TW': "成本與耗時", en: "Cost & Latency" },
  'fsp.preset.costPerfDesc': { 'zh-CN': "聚焦费用、缓存与生成速度", 'zh-TW': "聚焦費用、快取與生成速度", en: "Focus on cost, cache, and latency" },
  'fsp.preset.debug': { 'zh-CN': "执行排障", 'zh-TW': "執行排障", en: "Diagnostics" },
  'fsp.preset.debugDesc': { 'zh-CN': "聚焦执行轨迹、命令与文件变更", 'zh-TW': "聚焦執行軌跡、命令與檔案變更", en: "Focus on trace, commands, and files" },
  'fsp.preset.delTip': { 'zh-CN': "删除此预设", 'zh-TW': "刪除此預設", en: "Delete preset" },
  'fsp.preset.label': { 'zh-CN': "布局预设", 'zh-TW': "版面預設", en: "Presets" },
  'fsp.preset.panorama': { 'zh-CN': "全景", 'zh-TW': "全景", en: "Panorama" },
  'fsp.preset.panoramaDesc': { 'zh-CN': "展示全部 12 张会话分析卡片", 'zh-TW': "顯示全部 12 張工作階段分析卡片", en: "All 12 session analysis cards" },
  'fsp.preset.reset': { 'zh-CN': "重置", 'zh-TW': "重設", en: "Reset" },
  'fsp.preset.restoreBuiltin': { 'zh-CN': "恢复初始预设", 'zh-TW': "恢復初始預設", en: "Restore Built-in" },
  'fsp.preset.triad': { 'zh-CN': "核心三视图", 'zh-TW': "核心三視圖", en: "Core 3-View" },
  'fsp.preset.triadDesc': { 'zh-CN': "总览 + 请求明细 + 上下文趋势铺满", 'zh-TW': "總覽 + 請求明細 + 上下文趨勢鋪滿", en: "Overview, Requests, and Context Trend" },
  'fsp.req.focusedN': { 'zh-CN': "筛选 {n} 条 · {cost}", 'zh-TW': "篩選 {n} 條 · {cost}", en: "{n} filtered · {cost}" },
  'fsp.req.listCount': { 'zh-CN': "请求数", 'zh-TW': "請求數", en: "Requests" },
  'fsp.req.sumCost': { 'zh-CN': "合计", 'zh-TW': "合計", en: "Total" },
  'fsp.reset': { 'zh-CN': "清除", 'zh-TW': "清除", en: "Clear" },
  'fsp.search.cat.all': { 'zh-CN': "全部", 'zh-TW': "全部", en: "All" },
  'fsp.search.cat.cmd': { 'zh-CN': "命令", 'zh-TW': "命令", en: "Commands" },
  'fsp.search.cat.ev': { 'zh-CN': "事件", 'zh-TW': "事件", en: "Events" },
  'fsp.search.cat.file': { 'zh-CN': "文件", 'zh-TW': "檔案", en: "Files" },
  'fsp.search.cat.prompt': { 'zh-CN': "消息", 'zh-TW': "訊息", en: "Prompts" },
  'fsp.search.cat.req': { 'zh-CN': "请求与步骤", 'zh-TW': "請求與步驟", en: "Reqs & Steps" },
  'fsp.search.cat.skill': { 'zh-CN': "技能", 'zh-TW': "技能", en: "Skills" },
  'fsp.search.footHint': { 'zh-CN': "↑↓ 移动 · Enter 选中 · Esc 关闭", 'zh-TW': "↑↓ 移動 · Enter 選取 · Esc 關閉", en: "↑↓ Navigate · Enter Select · Esc Close" },
  'fsp.search.fullText': { 'zh-CN': "按全文过滤", 'zh-TW': "按全文過濾", en: "Filter by text" },
  'fsp.search.placeholder': { 'zh-CN': "搜索请求、文件、命令、消息 (/ 或 Ctrl+K)", 'zh-TW': "搜尋請求、檔案、命令、訊息 (/ 或 Ctrl+K)", en: "Search requests, files, commands (/ or Ctrl+K)" },
  'fsp.search.placeholderMd': { 'zh-CN': "搜索文件、请求、命令… (/)", 'zh-TW': "搜尋檔案、請求、命令… (/)", en: "Search files, reqs, cmds… (/)" },
  'fsp.search.placeholderCompact': { 'zh-CN': "搜索请求/文件/命令 (/)", 'zh-TW': "搜尋請求/檔案/命令 (/)", en: "Search reqs/files/cmds (/)" },
  'fsp.preview.clickHint': { 'zh-CN': "点击预览内容与定位文件", 'zh-TW': "點擊預覽內容與定位檔案", en: "Click to preview content and locate file" },
  'fsp.preview.showSource': { 'zh-CN': "预览源码", 'zh-TW': "預覽原始碼", en: "Preview source" },
  'fsp.preview.hideSource': { 'zh-CN': "收起源码", 'zh-TW': "收起原始碼", en: "Hide source" },
  'fsp.preview.reveal': { 'zh-CN': "在文件夹中定位", 'zh-TW': "在資料夾中定位", en: "Reveal in folder" },
  'fsp.preview.open': { 'zh-CN': "打开", 'zh-TW': "開啟", en: "Open" },
  'fsp.preview.openWith': { 'zh-CN': "打开方式…", 'zh-TW': "開啟方式…", en: "Open with…" },
  'fsp.preview.opened': { 'zh-CN': "已使用默认应用打开", 'zh-TW': "已使用預設應用程式開啟", en: "Opened with default app" },
  'fsp.preview.openedAsText': { 'zh-CN': "已以纯文本安全打开脚本文件", 'zh-TW': "已以純文字安全開啟腳本檔案", en: "Opened script safely as plain text" },
  'fsp.preview.openedInBrowser': { 'zh-CN': "已在外部浏览器中打开", 'zh-TW': "已在外部瀏覽器中開啟", en: "Opened in external browser" },
  'fsp.preview.openWithInvoked': { 'zh-CN': "已打开系统「打开方式」", 'zh-TW': "已開啟系統「開啟方式」", en: "Opened system Open With dialog" },
  'fsp.preview.errExecutableBlocked': { 'zh-CN': "出于安全考虑已禁止直接运行可执行文件", 'zh-TW': "出於安全考量已禁止直接執行可執行檔", en: "Direct execution of executable files is blocked for safety" },
  'fsp.preview.errUncBlocked': { 'zh-CN': "出于安全考虑已拦截远程网络路径", 'zh-TW': "出於安全考量已攔截遠端網路路徑", en: "Remote network paths are blocked for safety" },
  'fsp.preview.errOpenFailed': { 'zh-CN': "无法打开该文件", 'zh-TW': "無法開啟該檔案", en: "Unable to open file" },
  'fsp.preview.openInEditor': { 'zh-CN': "在编辑器中打开", 'zh-TW': "在編輯器中開啟", en: "Open in editor" },
  'fsp.preview.copy': { 'zh-CN': "复制内容", 'zh-TW': "複製內容", en: "Copy content" },
  'fsp.preview.copied': { 'zh-CN': "已复制文件内容", 'zh-TW': "已複製檔案內容", en: "Content copied" },
  'fsp.preview.revealed': { 'zh-CN': "已在系统文件管理器中定位", 'zh-TW': "已在系統檔案管理員中定位", en: "Revealed in file manager" },
  'fsp.preview.scopeLabel': { 'zh-CN': "作用域", 'zh-TW': "作用域", en: "Scope" },
  'fsp.preview.loading': { 'zh-CN': "正在读取文件内容…", 'zh-TW': "正在讀取檔案內容…", en: "Loading file content…" },
  'fsp.preview.empty': { 'zh-CN': "（空文件）", 'zh-TW': "（空檔案）", en: "(Empty file)" },
  'fsp.preview.truncated': { 'zh-CN': "文件较大，仅展示前 {limit}（共 {size}）", 'zh-TW': "檔案較大，僅顯示前 {limit}（共 {size}）", en: "Large file: showing first {limit} of {size}" },
  'fsp.preview.moreLines': { 'zh-CN': "其余 {n} 行已折叠，请在系统文件管理器或编辑器查看全文", 'zh-TW': "其餘 {n} 行已摺疊，請在系統檔案管理員或編輯器檢視全文", en: "{n} more lines folded; open file locally to view all" },
  'fsp.preview.errNotFound': { 'zh-CN': "文件已被移动或删除", 'zh-TW': "檔案已被移動或刪除", en: "File was moved or deleted" },
  'fsp.preview.errPermission': { 'zh-CN': "没有读取该文件的权限", 'zh-TW': "沒有讀取該檔案的權限", en: "Permission denied" },
  'fsp.preview.errOutsideRoot': { 'zh-CN': "路径超出允许目录，已拒绝读取", 'zh-TW': "路徑超出允許目錄，已拒絕讀取", en: "Path resolves outside allowed directory" },
  'fsp.preview.errUntracked': { 'zh-CN': "该路径不在当前会话轨迹或工作区内，已拒绝读取", 'zh-TW': "該路徑不在目前工作階段軌跡或工作區內，已拒絕讀取", en: "File is not tracked in current session or workspace" },
  'fsp.preview.errBinary': { 'zh-CN': "二进制文件不支持文本源码预览", 'zh-TW': "二進位檔案不支援文字原始碼預覽", en: "Binary files cannot be previewed as text" },
  'fsp.preview.errReadFailed': { 'zh-CN': "无法读取文件内容", 'zh-TW': "無法讀取檔案內容", en: "Failed to read file" },
  'fsp.snap.bottom': { 'zh-CN': "贴底对齐", 'zh-TW': "貼底對齊", en: "Snap bottom" },
  'fsp.sortPill': { 'zh-CN': "排序: {s}", 'zh-TW': "排序: {s}", en: "Sort: {s}" },
  'fsp.sortTip': { 'zh-CN': "点击按「{col}」排序", 'zh-TW': "點擊按「{col}」排序", en: "Sort by {col}" },
  'fsp.spotlight.btn': { 'zh-CN': "重点强调", 'zh-TW': "重點強調", en: "Spotlight" },
  'fsp.spotlight.tip': { 'zh-CN': "将非匹配项弱化显示，突出当前筛选焦点 (H)", 'zh-TW': "將非符合項弱化顯示，突出目前篩選焦點 (H)", en: "Dim non-matching items to highlight focus (H)" },
  'fsp.stage.idle': { 'zh-CN': "会话就绪", 'zh-TW': "工作階段就緒", en: "Session Ready" },
  'fsp.stage.streaming': { 'zh-CN': "正在生成回复", 'zh-TW': "正在生成回覆", en: "Generating" },
  'fsp.stage.tool': { 'zh-CN': "正在执行工具", 'zh-TW': "正在執行工具", en: "Running Tool" },
  'fsp.status.background': { 'zh-CN': "后台运行中", 'zh-TW': "背景執行中", en: "Background" },
  'fsp.status.completed': { 'zh-CN': "已完成", 'zh-TW': "已完成", en: "Completed" },
  'fsp.status.failed': { 'zh-CN': "失败", 'zh-TW': "失敗", en: "Failed" },
  'fsp.status.running': { 'zh-CN': "运行中", 'zh-TW': "執行中", en: "Running" },
  'fsp.status.unknownExit': { 'zh-CN': "结果未知", 'zh-TW': "結果未知", en: "Unknown" },
  'fsp.tab.model': { 'zh-CN': "按模型", 'zh-TW': "按模型", en: "By Model" },
  'fsp.tab.type': { 'zh-CN': "按类型", 'zh-TW': "按類型", en: "By Type" },
  'fsp.tech.noAttachments': { 'zh-CN': "本会话未检测到附件", 'zh-TW': "本工作階段未偵測到附件", en: "No attachments in this session" },
  'fsp.tech.reqs': { 'zh-CN': "请求总数", 'zh-TW': "請求總數", en: "Requests" },
  'fsp.tech.source': { 'zh-CN': "上下文数据来源", 'zh-TW': "上下文資料來源", en: "Context Source" },
  'fsp.tech.steps': { 'zh-CN': "轨迹步数", 'zh-TW': "軌跡步數", en: "Trace Steps" },
  'fsp.tier.fs': { 'zh-CN': "全屏", 'zh-TW': "全螢幕", en: "FS" },
  'fsp.tier.l': { 'zh-CN': "宽屏 L", 'zh-TW': "寬螢幕 L", en: "L" },
  'fsp.tier.m': { 'zh-CN': "标准 M", 'zh-TW': "標準 M", en: "M" },
  'fsp.tier.s': { 'zh-CN': "紧凑 S", 'zh-TW': "緊湊 S", en: "S" },
  'fsp.tier.xl': { 'zh-CN': "大屏 XL", 'zh-TW': "大螢幕 XL", en: "XL" },
  'fsp.tier.xxl': { 'zh-CN': "超宽 XXL", 'zh-TW': "超寬 XXL", en: "XXL" },
  'fsp.tok.cache': { 'zh-CN': "缓存读取", 'zh-TW': "快取讀取", en: "Cache Read" },
  'fsp.tok.fresh': { 'zh-CN': "新增输入", 'zh-TW': "新增輸入", en: "Fresh Input" },
  'fsp.tok.regularOut': { 'zh-CN': "常规输出", 'zh-TW': "常規輸出", en: "Regular Output" },
  'fsp.tok.thinking': { 'zh-CN': "思考输出", 'zh-TW': "思考輸出", en: "Thinking" },
  'fsp.trace.auditLog': { 'zh-CN': "步骤审计表 ({n})", 'zh-TW': "步驟稽核表 ({n})", en: "Step Audit Log ({n})" },
  'fsp.trace.laneBreakdown': { 'zh-CN': "通道耗时汇总", 'zh-TW': "通道耗時彙整", en: "Lane Summary" },
  'fsp.trace.slowCmd': { 'zh-CN': "较慢命令", 'zh-TW': "較慢命令", en: "Slow Commands" },
  'fsp.trace.slowestTop': { 'zh-CN': "耗时最长步骤", 'zh-TW': "耗時最長步驟", en: "Slowest Steps" },
  'fsp.trace.winSpan': { 'zh-CN': "时间窗 {span}", 'zh-TW': "時間窗 {span}", en: "Window {span}" },
  'fsp.trend.layeredHint': { 'zh-CN': "柱状趋势与分层面积可横向拖选区间", 'zh-TW': "柱狀趨勢與分層面積可橫向拖選區間", en: "Drag across chart to select request range" },
  'fsp.trend.layerTable': { 'zh-CN': "8 类来源占比", 'zh-TW': "8 類來源佔比", en: "8 Context Layers" },
  'fsp.trend.milestones': { 'zh-CN': "关键事件节点", 'zh-TW': "關鍵事件節點", en: "Key Milestones" },
  'fsp.trend.perBar': { 'zh-CN': "每柱 {n} 请求", 'zh-TW': "每柱 {n} 請求", en: "{n} req/bar" },
  'fsp.trend.predict': { 'zh-CN': "压缩预测", 'zh-TW': "壓縮預測", en: "Compact Est." },
  'fsp.trend.topGrowth': { 'zh-CN': "上下文增长最高请求 ({n})", 'zh-TW': "上下文增長最高請求 ({n})", en: "Top Context Growth ({n})" },
  'fsp.trend.topGrowthSub': { 'zh-CN': "按单步增量排序", 'zh-TW': "按單步增量排序", en: "Sorted by step delta" },
  'fsp.unpriced': { 'zh-CN': "无费率", 'zh-TW': "無費率", en: "No rate" },
  'fsp.unpricedN': { 'zh-CN': "{n} 无费率", 'zh-TW': "{n} 無費率", en: "{n} unpriced" },
  'fsp.win.auto': { 'zh-CN': "自动窗口", 'zh-TW': "自動視窗", en: "Auto" },
  'fsp.agent.activeSub': { 'zh-CN': "{n} 代理 · 子代理 {cost}", 'zh-TW': "{n} 代理 · 子代理 {cost}", en: "{n} agents · sub {cost}" },
  'fsp.agent.noReqs': { 'zh-CN': "当前范围无请求", 'zh-TW': "目前範圍無請求", en: "No requests in scope" },
  'fsp.agent.recentReq': { 'zh-CN': "最近 {req} · 累计 {tok}", 'zh-TW': "最近 {req} · 累計 {tok}", en: "Latest {req} · total {tok}" },
  'fsp.cmd.emptyFail': { 'zh-CN': "当前范围无失败命令", 'zh-TW': "目前範圍無失敗命令", en: "No failed commands in scope" },
  'fsp.cmd.failTitle': { 'zh-CN': "失败命令定位", 'zh-TW': "失敗命令定位", en: "Failed Commands" },
  'fsp.cmd.historyTitle': { 'zh-CN': "命令执行历史 ({n})", 'zh-TW': "命令執行歷史 ({n})", en: "Command History ({n})" },
  'fsp.cmd.progTitle': { 'zh-CN': "程序聚合与成功率", 'zh-TW': "程式彙整與成功率", en: "Programs & Success Rate" },
  'fsp.col.activity': { 'zh-CN': "活动", 'zh-TW': "活動", en: "Activity" },
  'fsp.col.added': { 'zh-CN': "增加", 'zh-TW': "增加", en: "Added" },
  'fsp.col.attr': { 'zh-CN': "属性", 'zh-TW': "屬性", en: "Residency" },
  'fsp.col.avg': { 'zh-CN': "均耗", 'zh-TW': "均耗", en: "Avg" },
  'fsp.col.costShare': { 'zh-CN': "费用占比", 'zh-TW': "費用佔比", en: "Cost Share" },
  'fsp.col.count': { 'zh-CN': "次数", 'zh-TW': "次數", en: "Count" },
  'fsp.col.coverage': { 'zh-CN': "覆盖", 'zh-TW': "覆蓋", en: "Coverage" },
  'fsp.col.diagnosis': { 'zh-CN': "诊断摘要", 'zh-TW': "診斷摘要", en: "Diagnosis" },
  'fsp.col.failCount': { 'zh-CN': "失败", 'zh-TW': "失敗", en: "Fail" },
  'fsp.col.field': { 'zh-CN': "字段", 'zh-TW': "欄位", en: "Field" },
  'fsp.col.impact': { 'zh-CN': "累计影响", 'zh-TW': "累計影響", en: "Impact" },
  'fsp.col.latency': { 'zh-CN': "耗时", 'zh-TW': "耗時", en: "Latency" },
  'fsp.col.max': { 'zh-CN': "最慢", 'zh-TW': "最慢", en: "Max" },
  'fsp.col.module': { 'zh-CN': "模块", 'zh-TW': "模組", en: "Module" },
  'fsp.col.precision': { 'zh-CN': "精度", 'zh-TW': "精度", en: "Precision" },
  'fsp.col.program': { 'zh-CN': "程序", 'zh-TW': "程式", en: "Program" },
  'fsp.col.removed': { 'zh-CN': "删除", 'zh-TW': "刪除", en: "Removed" },
  'fsp.col.source': { 'zh-CN': "来源", 'zh-TW': "來源", en: "Source" },
  'fsp.col.successRate': { 'zh-CN': "成功率", 'zh-TW': "成功率", en: "Success" },
  'fsp.col.triggerStep': { 'zh-CN': "触发步", 'zh-TW': "觸發步", en: "Step" },
  'fsp.col.unitPrice': { 'zh-CN': "单价", 'zh-TW': "單價", en: "Rate" },
  'fsp.drawer.agentWave': { 'zh-CN': "实时活动波形", 'zh-TW': "即時活動波形", en: "Live Activity Waveform" },
  'fsp.drawer.catHint': { 'zh-CN': "点击类别聚焦物理页表与趋势层", 'zh-TW': "點擊類別聚焦實體頁表與趨勢層", en: "Click a category to highlight memory & trend" },
  'fsp.drawer.coFiles': { 'zh-CN': "同批次协同操作文件", 'zh-TW': "同批次協同操作檔案", en: "Co-occurring Files" },
  'fsp.drawer.evSummary': { 'zh-CN': "事件明细", 'zh-TW': "事件明細", en: "Event Details" },
  'fsp.drawer.failCmds': { 'zh-CN': "失败命令明细", 'zh-TW': "失敗命令明細", en: "Failed Command Details" },
  'fsp.drawer.fileAllOps': { 'zh-CN': "该文件全部读写记录 ({n})", 'zh-TW': "該檔案全部讀寫記錄 ({n})", en: "All File Operations ({n})" },
  'fsp.drawer.involvedReqs': { 'zh-CN': "涉及请求", 'zh-TW': "涉及請求", en: "Related Requests" },
  'fsp.drawer.metricDist': { 'zh-CN': "单次消耗分布", 'zh-TW': "單次消耗分佈", en: "Per-Request Distribution" },
  'fsp.drawer.phaseHist': { 'zh-CN': "耗时分位直方图", 'zh-TW': "耗時分位直方圖", en: "Latency Histogram" },
  'fsp.drawer.runHistory': { 'zh-CN': "历次执行耗时对比", 'zh-TW': "歷次執行耗時對比", en: "Run Duration History" },
  'fsp.drawer.runsCount': { 'zh-CN': "{n} 次", 'zh-TW': "{n} 次", en: "{n} runs" },
  'fsp.drawer.sameCmd': { 'zh-CN': "同一命令历史运行 ({n})", 'zh-TW': "同一命令歷史執行 ({n})", en: "Same Command Runs ({n})" },
  'fsp.drawer.selectedFiles': { 'zh-CN': "框选文件列表", 'zh-TW': "框選檔案清單", en: "Selected Files" },
  'fsp.drawer.sliceCats': { 'zh-CN': "切片内上下文分类占比", 'zh-TW': "切片內上下文分類佔比", en: "Categories in Memory Slice" },
  'fsp.drawer.slowestReqs': { 'zh-CN': "最慢请求排行", 'zh-TW': "最慢請求排行", en: "Slowest Requests" },
  'fsp.drawer.stepDurHist': { 'zh-CN': "单步耗时分布", 'zh-TW': "單步耗時分佈", en: "Step Duration Distribution" },
  'fsp.drawer.stepMix': { 'zh-CN': "步骤类型构成", 'zh-TW': "步驟類型構成", en: "Step Breakdown" },
  'fsp.drawer.stepsCount': { 'zh-CN': "{n} 步", 'zh-TW': "{n} 步", en: "{n} steps" },
  'fsp.drawer.subCmds': { 'zh-CN': "子命令拆解", 'zh-TW': "子命令拆解", en: "Subcommands Breakdown" },
  'fsp.drawer.topCmds': { 'zh-CN': "高频命令", 'zh-TW': "高頻命令", en: "Top Commands" },
  'fsp.drawer.topExpReqs': { 'zh-CN': "高费用请求排行", 'zh-TW': "高費用請求排行", en: "Highest Cost Requests" },
  'fsp.drawer.topFiles': { 'zh-CN': "高频文件", 'zh-TW': "高頻檔案", en: "Top Files" },
  'fsp.drawer.topGrowthReqs': { 'zh-CN': "上下文增长最快请求", 'zh-TW': "上下文增長最快請求", en: "Top Context Growth Requests" },
  'fsp.drawer.topMetricReqs': { 'zh-CN': "高消耗请求排行", 'zh-TW': "高消耗請求排行", en: "Top Consumption Requests" },
  'fsp.drawer.ttftHist': { 'zh-CN': "首字延迟分布", 'zh-TW': "首字延遲分佈", en: "TTFT Distribution" },
  'fsp.ev.diagCacheBreak': { 'zh-CN': "缓存重建触发输入重读", 'zh-TW': "快取重建觸發輸入重讀", en: "Cache miss triggered input re-read" },
  'fsp.ev.diagCompaction': { 'zh-CN': "历史对话折叠释放空间", 'zh-TW': "歷史對話摺疊釋放空間", en: "Compacted history to free space" },
  'fsp.ev.diagInjection': { 'zh-CN': "按需注入规则或技能", 'zh-TW': "按需注入規則或技能", en: "Rules or skills loaded on demand" },
  'fsp.ev.diagOther': { 'zh-CN': "上下文状态变更", 'zh-TW': "上下文狀態變更", en: "Context state updated" },
  'fsp.ev.diagRetry': { 'zh-CN': "请求异常后退避重连", 'zh-TW': "請求異常後退避重連", en: "Retried request after error" },
  'fsp.ev.diagTitle': { 'zh-CN': "压缩与缓存中断损耗诊断 ({n})", 'zh-TW': "壓縮與快取中斷損耗診斷 ({n})", en: "Compaction & Cache Loss Diagnosis ({n})" },
  'fsp.ev.diagTrim': { 'zh-CN': "修剪早期冗余工具输出", 'zh-TW': "修剪早期冗餘工具輸出", en: "Trimmed older verbose tool outputs" },
  'fsp.ev.injection': { 'zh-CN': "注入", 'zh-TW': "注入", en: "Injection" },
  'fsp.ev.other': { 'zh-CN': "其他", 'zh-TW': "其他", en: "Other" },
  'fsp.ev.released': { 'zh-CN': "释放 {k}", 'zh-TW': "釋放 {k}", en: "Freed {k}" },
  'fsp.ev.reread': { 'zh-CN': "重读 {k}", 'zh-TW': "重讀 {k}", en: "Re-read {k}" },
  'fsp.ev.retry': { 'zh-CN': "重试", 'zh-TW': "重試", en: "Retry" },
  'fsp.ev.streamTitle': { 'zh-CN': "上下文生命周期事件流 ({n})", 'zh-TW': "上下文生命週期事件流 ({n})", en: "Context Lifecycle Events ({n})" },
  'fsp.ev.switch': { 'zh-CN': "切换", 'zh-TW': "切換", en: "Switch" },
  'fsp.ev.trim': { 'zh-CN': "修剪", 'zh-TW': "修剪", en: "Trim" },
  'fsp.file.allTested': { 'zh-CN': "全部已测", 'zh-TW': "全部已測", en: "All tested" },
  'fsp.file.changedTitle': { 'zh-CN': "改动文件与测试校验 ({n})", 'zh-TW': "改動檔案與測試校驗 ({n})", en: "Modified Files & Test Audit ({n})" },
  'fsp.file.emptyReads': { 'zh-CN': "当前范围无文件读取或检索记录", 'zh-TW': "目前範圍無檔案讀取或檢索記錄", en: "No read or search logs in scope" },
  'fsp.file.readOp': { 'zh-CN': "读", 'zh-TW': "讀", en: "Read" },
  'fsp.file.readTitle': { 'zh-CN': "读取与检索记录 ({n})", 'zh-TW': "讀取與檢索記錄 ({n})", en: "Read & Search Logs ({n})" },
  'fsp.file.searchOp': { 'zh-CN': "搜", 'zh-TW': "搜", en: "Search" },
  'fsp.mem.clickFocus': { 'zh-CN': "点击聚焦该分类", 'zh-TW': "點擊聚焦該分類", en: "Click to focus category" },
  'fsp.mem.compactThreshold': { 'zh-CN': "自动压缩阈值 (97%)", 'zh-TW': "自動壓縮閾值 (97%)", en: "Auto-compaction threshold (97%)" },
  'fsp.src.catTable': { 'zh-CN': "8 大上下文空间分类", 'zh-TW': "8 大上下文空間分類", en: "8 Context Space Layers" },
  'fsp.src.dynamicAttr': { 'zh-CN': "动态累积", 'zh-TW': "動態累積", en: "Dynamic" },
  'fsp.src.emptyGrowth': { 'zh-CN': "当前范围无上下文增长记录", 'zh-TW': "目前範圍無上下文增長記錄", en: "No context growth sources in scope" },
  'fsp.src.emptyInjected': { 'zh-CN': "当前会话未识别到单条目注入明细", 'zh-TW': "目前會話未識別到單條目注入明細", en: "No itemized injected entries detected" },
  'fsp.src.growthTop': { 'zh-CN': "单步上下文增长来源排行", 'zh-TW': "單步上下文增長來源排行", en: "Top Context Growth Sources" },
  'fsp.src.injectedTitle': { 'zh-CN': "已注入 Skill / 规则 / 工具 ({n})", 'zh-TW': "已注入 Skill / 規則 / 工具 ({n})", en: "Injected Skills / Rules / Tools ({n})" },
  'fsp.src.memPageTitle': { 'zh-CN': "物理页表 {u}K/格 · 拖选切片", 'zh-TW': "實體頁表 {u}K/格 · 拖選切片", en: "Memory Map {u}K/cell · Drag slice" },
  'fsp.src.residentAttr': { 'zh-CN': "常驻注入", 'zh-TW': "常駐注入", en: "Resident" },
  'fsp.tab.changed': { 'zh-CN': "改动", 'zh-TW': "改動", en: "Changed" },
  'fsp.tab.growth': { 'zh-CN': "增长", 'zh-TW': "增長", en: "Growth" },
  'fsp.tab.injected': { 'zh-CN': "注入", 'zh-TW': "注入", en: "Injected" },
  'fsp.tab.phase': { 'zh-CN': "环节", 'zh-TW': "環節", en: "Phase" },
  'fsp.tab.program': { 'zh-CN': "程序", 'zh-TW': "程式", en: "Programs" },
  'fsp.tab.read': { 'zh-CN': "读取", 'zh-TW': "讀取", en: "Read" },
  'fsp.tab.recent': { 'zh-CN': "最近", 'zh-TW': "最近", en: "Recent" },
  'fsp.tab.req': { 'zh-CN': "请求", 'zh-TW': "請求", en: "Requests" },
  'fsp.tab.tool': { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tools" },
  'fsp.tech.active': { 'zh-CN': "正常", 'zh-TW': "正常", en: "OK" },
  'fsp.tech.attTitle': { 'zh-CN': "会话附件与引用清单 ({n})", 'zh-TW': "會話附件與引用清單 ({n})", en: "Session Attachments ({n})" },
  'fsp.tech.collectorIpc': { 'zh-CN': "Collector IPC", 'zh-TW': "Collector IPC", en: "Collector IPC" },
  'fsp.tech.coverageTitle': { 'zh-CN': "API 字段覆盖率与口径审计", 'zh-TW': "API 欄位覆蓋率與口徑稽核", en: "API Field Coverage Audit" },
  'fsp.tech.estimated': { 'zh-CN': "估算拟合", 'zh-TW': "估算擬合", en: "Estimated" },
  'fsp.tech.exact': { 'zh-CN': "精确值", 'zh-TW': "精確值", en: "Exact" },
  'fsp.tech.missing': { 'zh-CN': "缺失", 'zh-TW': "缺失", en: "Missing" },
  'fsp.tech.pipelineTitle': { 'zh-CN': "数据源与渲染管线状态", 'zh-TW': "資料來源與渲染管線狀態", en: "Data Source & Pipeline" },
  'fsp.tech.seqTag': { 'zh-CN': "帧 #{seq}", 'zh-TW': "幀 #{seq}", en: "Seq #{seq}" },
  'fsp.tech.shadowDom': { 'zh-CN': "Shadow DOM 隔离", 'zh-TW': "Shadow DOM 隔離", en: "Shadow DOM Isolation" },
  'fsp.time.histTitle': { 'zh-CN': "历史请求耗时日志 ({n})", 'zh-TW': "歷史請求耗時日誌 ({n})", en: "Request Latency Log ({n})" },
  'fsp.time.phaseAndTool': { 'zh-CN': "阶段分位与工具耗时审计 ({n})", 'zh-TW': "階段分位與工具耗時稽核 ({n})", en: "Phase Percentiles & Tool Audit ({n})" },
  'fsp.time.spdistTitle': { 'zh-CN': "首字延迟分位与流式 t/s 稳定性", 'zh-TW': "首字延遲分位與串流 t/s 穩定性", en: "TTFT Distribution & Streaming t/s" },
  'fsp.time.speedRow': { 'zh-CN': "速度 t/s", 'zh-TW': "速度 t/s", en: "Speed t/s" },
  'fsp.time.tpsCurve': { 'zh-CN': "t/s 曲线", 'zh-TW': "t/s 曲線", en: "t/s curve" },
  'fsp.time.ttftDist': { 'zh-CN': "首字分布", 'zh-TW': "首字分佈", en: "TTFT dist" },
  'fsp.time.wfallTitle': { 'zh-CN': "最近请求三段耗时瀑布", 'zh-TW': "最近請求三段耗時瀑布", en: "Recent Request Waterfall" },
  'fsp.tok.billAndModel': { 'zh-CN': "Token 账单与模型拆分", 'zh-TW': "Token 帳單與模型拆分", en: "Token Bill & Model Split" },
  'fsp.tok.fourDimTitle': { 'zh-CN': "Token 四维账单", 'zh-TW': "Token 四維帳單", en: "4-Way Token Ledger" },
  'fsp.tok.modelCompareTitle': { 'zh-CN': "多模型消耗与命中对比", 'zh-TW': "多模型消耗與命中對比", en: "Model Usage & Cache Hit" },
  'fsp.tok.topExpTitle': { 'zh-CN': "单次最贵请求 Top {n}", 'zh-TW': "單次最貴請求 Top {n}", en: "Top {n} Costliest Requests" },
  'fsp.tok.unitRatePerM': { 'zh-CN': "${rate}/M", 'zh-TW': "${rate}/M", en: "${rate}/M" },
  'ns.flatTabs.aria': { 'zh-CN': "Context Viewer 设置分类", 'zh-TW': "Context Viewer 設定分類", en: "Context Viewer setting categories" },
  'ns.flatTab.panel': { 'zh-CN': "面板与顶栏", 'zh-TW': "面板與頂欄", en: "Panels & Topbar" },
  'ns.flatTab.sidebar': { 'zh-CN': "侧栏与对话", 'zh-TW': "側欄與對話", en: "Sidebar & Chat" },
  'ns.flatTab.visual': { 'zh-CN': "视觉与预测", 'zh-TW': "視覺與預測", en: "Visuals & Prediction" },
  'ns.flatTab.kernel': { 'zh-CN': "压缩与内核", 'zh-TW': "壓縮與核心", en: "Compaction & Core" },
  'ns.flatTab.about': { 'zh-CN': "语言与关于", 'zh-TW': "語言與關於", en: "Language & About" },
  'ns.flat.openGlowTuning': { 'zh-CN': "参数调优", 'zh-TW': "參數調校", en: "Tune Glow" },
  'ns.flat.compactProgressDesc': { 'zh-CN': "实时查看自动或手动压缩各阶段进度、压缩前后可信上下文对比与阶段记录", 'zh-TW': "即時檢視自動或手動壓縮各階段進度、壓縮前後可信上下文對比與階段紀錄", en: "Track live auto or manual compaction stages, before/after trusted context, and stage logs" },
  'ns.flat.openCompactProgress': { 'zh-CN': "查看实时进度", 'zh-TW': "檢視即時進度", en: "Live Progress" },
  'ns.group.visualOverlays': { 'zh-CN': "视图与状态装饰", 'zh-TW': "檢視與狀態裝飾", en: "Views & Status Overlays" },
  'ns.group.panelMode': { 'zh-CN': "面板模式与停靠", 'zh-TW': "面板模式與停靠", en: "Panel Mode & Docking" },
  'models.proxyBanner.title': { 'zh-CN': "按模型分别设置需开启本地上下文上限代理", 'zh-TW': "依模型分別設定需開啟本機上下文上限代理", en: "Per-model limits require the local context-limit proxy" },
  'models.proxyBanner.desc': { 'zh-CN': "开启后可按当前聊天模型动态下发各自上下文上限，不再受客户端固定 512K 限制", 'zh-TW': "開啟後可依目前聊天模型動態下發各自上下文上限，不再受用戶端固定 512K 限制", en: "Enable to dispatch per-model context caps dynamically instead of the fixed 512K client limit" },
  'models.proxyBanner.enableBtn': { 'zh-CN': "开启上下文上限代理", 'zh-TW': "開啟上下文上限代理", en: "Enable Context Proxy" },
  'models.cap.pendingMetaCompact': { 'zh-CN': "物理窗口将在首次请求或开启上下文代理后自动同步", 'zh-TW': "實體視窗將在首次請求或開啟上下文代理後自動同步", en: "Physical window metadata syncs automatically after the first request or enabling the context proxy" },
  'accountsPage.heroApiValue': { 'zh-CN': "近 7 天 API 价值 ≈{d7} · 累计已用 ≈{total}", 'zh-TW': "近 7 天 API 價值 ≈{d7} · 累計已用 ≈{total}", en: "7D API Value ≈{d7} · Total ≈{total}" },
  'accountsPage.rowApiValue': { 'zh-CN': "API 价值 7D ≈{d7} · 累计 ≈{total}", 'zh-TW': "API 價值 7D ≈{d7} · 累計 ≈{total}", en: "API Value 7D ≈{d7} · Total ≈{total}" },
  'accountsPage.apiValueZero': { 'zh-CN': "API 价值 $0.00", 'zh-TW': "API 價值 $0.00", en: "API Value $0.00" },
  'accountsPage.partialHistoryBadge': { 'zh-CN': "部分历史", 'zh-TW': "部分歷史", en: "Partial history" },
  'accountsPage.partialHistoryWarning': { 'zh-CN': "归档历史账本 {file} 读取失败，当前仅显示热库数据（已省略归档历史）", 'zh-TW': "歸檔歷史帳本 {file} 讀取失敗，目前僅顯示熱庫資料（已省略歸檔歷史）", en: "Archived history ({file}) could not be read; totals reflect hot-ledger data only" },
  'accountsPage.partialHistoryTooltip': { 'zh-CN': "归档历史账本 {file} 读取失败，已省略归档历史：{error}", 'zh-TW': "歸檔歷史帳本 {file} 讀取失敗，已省略歸檔歷史：{error}", en: "Archived history ({file}) could not be read and is omitted: {error}" },
  'enhance.btn.applyAndRestartLs': { 'zh-CN': "应用并重启语言服务", 'zh-TW': "套用並重啟語言服務", en: "Apply & Restart LS" },
  'enhance.btn.applyAndRestartLsBusy': { 'zh-CN': "正在应用并重启…", 'zh-TW': "正在套用並重啟…", en: "Applying & Restarting…" },
  'enhance.btn.restartLsNow': { 'zh-CN': "立即重启语言服务", 'zh-TW': "立即重啟語言服務", en: "Restart LS Now" },
  'enhance.result.appliedAndRestartedLs': { 'zh-CN': "已应用 {tier} · 标题 {title}，语言服务已重启生效", 'zh-TW': "已套用 {tier} · 標題 {title}，語言服務已重啟生效", en: "Applied {tier} · Title {title}, language server restarted" },
  'autoguard.result.modeSwitched': { 'zh-CN': "审批护栏已切换为 {mode}", 'zh-TW': "審批護欄已切換為 {mode}", en: "Approval guard switched to {mode}" },
  'ns.btn.restartClientNow': { 'zh-CN': "立即重启客户端", 'zh-TW': "立即重啟用戶端", en: "Restart Client Now" },
  'ns.btn.saved': { 'zh-CN': "已保存", 'zh-TW': "已儲存", en: "Saved" },
  'settings.clientLang.alreadyActive': { 'zh-CN': "当前已生效", 'zh-TW': "目前已生效", en: "Currently Active" },
  'ns.autoCompact.needRehydrateHint': { 'zh-CN': "需配合上方压缩恢复钩子使用，当前恢复未启用，建议先开启压缩后恢复", 'zh-TW': "需配合上方壓縮恢復鉤子使用，目前恢復未啟用，建議先開啟壓縮後恢復", en: "Works best with the compaction recovery hook above, currently disabled" },
  'ns.autoCompact.thresholdSaved': { 'zh-CN': "自动压缩阈值已保存 · {pct}%", 'zh-TW': "自動壓縮閾值已儲存 · {pct}%", en: "Auto-compact threshold saved · {pct}%" },
  'ns.autoCompact.idleSaved': { 'zh-CN': "自动压缩空闲等待已保存 · {min} 分钟", 'zh-TW': "自動壓縮閒置等待已儲存 · {min} 分鐘", en: "Auto-compact idle wait saved · {min} min" },
  'ns.autoCompact.triggeredToast': { 'zh-CN': "上下文已达 {pct}% 且空闲满 {min} 分钟，已自动触发 /compact", 'zh-TW': "上下文已達 {pct}% 且閒置滿 {min} 分鐘，已自動觸發 /compact", en: "Context at {pct}% after {min} min idle · Auto-triggered /compact" },
  'ns.subDisabled.needCapsule': { 'zh-CN': "仅在五槽位胶囊模式下生效", 'zh-TW': "僅在五槽位膠囊模式下生效", en: "Applies to 5-slot capsule mode only" },
  'ns.subDisabled.needStatusPill': { 'zh-CN': "需先开启会话状态胶囊", 'zh-TW': "需先開啟會話狀態膠囊", en: "Enable session status pill first" },
  'ns.subDisabled.needAuxDock': { 'zh-CN': "仅在面板停靠右侧辅助栏时生效", 'zh-TW': "僅在面板停靠右側輔助欄時生效", en: "Applies when docked to the right sidebar" },
  'ns.subDisabled.compactOnly': { 'zh-CN': "仅精简模式生效", 'zh-TW': "僅精簡模式生效", en: "Compact mode only" },
  'ns.subDisabled.needSidebarIcon': { 'zh-CN': "需先开启侧栏会话状态图标", 'zh-TW': "需先開啟側欄會話狀態圖示", en: "Enable sidebar status icons first" },
  'ns.subDisabled.needSidebarFilter': { 'zh-CN': "需先开启侧栏状态筛选条", 'zh-TW': "需先開啟側欄狀態篩選條", en: "Enable sidebar status filter bar first" },
  'ns.subDisabled.needTurnFooter': { 'zh-CN': "需先开启每轮回复尾部统计", 'zh-TW': "需先開啟每輪回覆尾部統計", en: "Enable per-turn footer stats first" },
  'ns.subDisabled.needAutoQuota': { 'zh-CN': "需先开启自动查询额度", 'zh-TW': "需先開啟自動查詢額度", en: "Enable auto quota refresh first" },
  'ns.subDisabled.needShareBtn': { 'zh-CN': "分享按钮已隐藏", 'zh-TW': "分享按鈕已隱藏", en: "Share button is hidden" },
  'accountsPage.pendingRestartHint': { 'zh-CN': "账号凭据已更新，重启客户端后立即生效", 'zh-TW': "帳號憑證已更新，重啟用戶端後立即生效", en: "Account credentials updated, restart client to apply" },
  'accountsPage.pendingRestartTargetHint': { 'zh-CN': "已准备切换至 {email}，重启客户端后立即生效", 'zh-TW': "已準備切換至 {email}，重啟用戶端後立即生效", en: "Ready to switch to {email}, restart client to apply" },
  'typingPredictionFx.params.title': { 'zh-CN': "光效与色板参数", 'zh-TW': "光效與色板參數", en: "Glow and palette parameters" },
  'typingPredictionFx.params.desc': { 'zh-CN': "两个总开关均关闭时自动收起详细参数，开启任一开关后立即展开", 'zh-TW': "兩個總開關均關閉時自動收起詳細參數，開啟任一開關後立即展開", en: "Collapsed while both switches are off, expands automatically once enabled" },
  'typingPredictionFx.params.expand': { 'zh-CN': "展开光效参数预览", 'zh-TW': "展開光效參數預覽", en: "Preview Glow Parameters" },
  'typingPredictionFx.params.collapse': { 'zh-CN': "收起光效参数预览", 'zh-TW': "收起光效參數預覽", en: "Hide Glow Parameters" },
  'dynamicBg.params.title': { 'zh-CN': "动态背景显示与高级参数", 'zh-TW': "動態背景顯示與進階參數", en: "Dynamic background display and advanced options" },
  'dynamicBg.params.desc': { 'zh-CN': "总开关关闭时自动收起范围、思考模式与光学滑块，开启后立即展开", 'zh-TW': "總開關關閉時自動收起範圍、思考模式與光學滑桿，開啟後立即展開", en: "Collapsed while disabled, expands automatically once dynamic background is enabled" },
  'dynamicBg.params.expand': { 'zh-CN': "展开背景高级参数", 'zh-TW': "展開背景進階參數", en: "Expand Background Options" },
  'dynamicBg.params.collapse': { 'zh-CN': "收起背景高级参数", 'zh-TW': "收起背景進階參數", en: "Collapse Background Options" },
  'ns.webhook.secTitle': { 'zh-CN': "切号与低额度 Webhook 通知", 'zh-TW': "切號與低額度 Webhook 通知", en: "Switch & Low-Quota Webhook" },
  'ns.webhook.enableTitle': { 'zh-CN': "启用 Webhook 消息推送", 'zh-TW': "啟用 Webhook 訊息推送", en: "Enable Webhook Notifications" },
  'ns.webhook.enableDesc': { 'zh-CN': "自动切号完成、失败或监控池触及阈值时推送脱敏通知，不含任何令牌或完整邮箱", 'zh-TW': "自動切號完成、失敗或監控池觸及閾值時推送脫敏通知，不含任何權杖或完整信箱", en: "Push redacted alerts on auto-switch or low quota without tokens or full emails" },
  'ns.webhook.provider.generic': { 'zh-CN': "通用 JSON POST", 'zh-TW': "通用 JSON POST", en: "Generic JSON POST" },
  'ns.webhook.provider.bark': { 'zh-CN': "Bark (iOS)", 'zh-TW': "Bark (iOS)", en: "Bark (iOS)" },
  'ns.webhook.provider.telegram': { 'zh-CN': "Telegram Bot", 'zh-TW': "Telegram Bot", en: "Telegram Bot" },
  'ns.webhook.provider.feishu': { 'zh-CN': "飞书机器人", 'zh-TW': "飛書機器人", en: "Feishu / Lark" },
  'ns.webhook.provider.wecom': { 'zh-CN': "企业微信机器人", 'zh-TW': "企業微信機器人", en: "WeCom Bot" },
  'ns.webhook.provider.discord': { 'zh-CN': "Discord Webhook", 'zh-TW': "Discord Webhook", en: "Discord Webhook" },
  'ns.webhook.provider.slack': { 'zh-CN': "Slack Webhook", 'zh-TW': "Slack Webhook", en: "Slack Webhook" },
  'ns.webhook.urlPlaceholder': { 'zh-CN': "https://... (密钥保存后自动掩码防窥)", 'zh-TW': "https://... (金鑰儲存後自動遮罩防窺)", en: "https://... (secrets auto-masked after save)" },
  'ns.webhook.chatIdPlaceholder': { 'zh-CN': "Telegram Chat ID (URL 未含 chat_id 时选填)", 'zh-TW': "Telegram Chat ID (URL 未含 chat_id 時選填)", en: "Telegram Chat ID (optional if in URL)" },
  'ns.webhook.evSuccess': { 'zh-CN': "切号成功", 'zh-TW': "切號成功", en: "Switch Succeeded" },
  'ns.webhook.evFailed': { 'zh-CN': "切号失败", 'zh-TW': "切號失敗", en: "Switch Failed" },
  'ns.webhook.evQuotaLow': { 'zh-CN': "低额度预警", 'zh-TW': "低額度預警", en: "Low Quota Alert" },
  'ns.webhook.evCostWarning': { 'zh-CN': "费用预警", 'zh-TW': "費用預警", en: "Spend Warning" },
  'ns.webhook.evCostExceeded': { 'zh-CN': "费用超限", 'zh-TW': "費用超限", en: "Spend Cap Exceeded" },
  'ns.webhook.dailyCapLabel': { 'zh-CN': "每日上限 (USD)", 'zh-TW': "每日上限 (USD)", en: "Daily Cap (USD)" },
  'ns.webhook.monthlyCapLabel': { 'zh-CN': "每月上限 (USD)", 'zh-TW': "每月上限 (USD)", en: "Monthly Cap (USD)" },
  'ns.webhook.warningPctLabel': { 'zh-CN': "预警阈值 (%)", 'zh-TW': "預警閾值 (%)", en: "Warning (%)" },
  'ns.webhook.costBudgetHint': { 'zh-CN': "填 0 或留空表示不启用对应周期费用告警，仅发送通知不拦截请求", 'zh-TW': "填 0 或留空表示不啟用對應週期費用告警，僅發送通知不攔截請求", en: "Set 0 or leave blank to disable alerts for that period; alerts notify only and never block requests" },
  'ns.webhook.saveBtn': { 'zh-CN': "保存通知设置", 'zh-TW': "儲存通知設定", en: "Save Webhook" },
  'ns.webhook.testBtn': { 'zh-CN': "发送测试通知", 'zh-TW': "傳送測試通知", en: "Send Test" },
  'ns.webhook.testing': { 'zh-CN': "正在发送测试通知...", 'zh-TW': "正在傳送測試通知...", en: "Sending test notification..." },
  'ns.webhook.testOk': { 'zh-CN': "测试通知已送达 (HTTP {code} · {ms}ms)", 'zh-TW': "測試通知已送達 (HTTP {code} · {ms}ms)", en: "Test notification delivered (HTTP {code} · {ms}ms)" },
  'ns.webhook.testFail': { 'zh-CN': "测试发送失败 · {reason}", 'zh-TW': "測試傳送失敗 · {reason}", en: "Test failed · {reason}" },
  'ns.webhook.err.empty_url': { 'zh-CN': "请先填写有效的 Webhook 通知地址", 'zh-TW': "請先填寫有效的 Webhook 通知位址", en: "Please enter a valid Webhook URL first" },
  'ns.webhook.err.invalid_url': { 'zh-CN': "Webhook 地址格式无效", 'zh-TW': "Webhook 位址格式無效", en: "Invalid Webhook URL format" },
  'ns.webhook.err.https_required': { 'zh-CN': "远程 Webhook 地址必须使用 https:// 协议", 'zh-TW': "遠端 Webhook 位址必須使用 https:// 協定", en: "Remote Webhook URLs must use https://" },
  'ns.webhook.err.credentials_forbidden': { 'zh-CN': "Webhook 地址不允许内嵌用户名或密码凭据", 'zh-TW': "Webhook 位址不允許內嵌使用者名稱或密碼憑證", en: "Embedded credentials are not allowed in Webhook URLs" },
  'ns.webhook.err.ssrf_blocked_ip': { 'zh-CN': "目标地址命中受限内网或云元数据网段，已安全拦截", 'zh-TW': "目標位址命中受限內網或雲端中繼資料網段，已安全攔截", en: "Target address hits restricted internal or cloud metadata range" },
  'ns.webhook.err.masked_without_existing': { 'zh-CN': "检测到掩码占位符，请重新粘贴完整的 Webhook 地址后再保存", 'zh-TW': "偵測到遮罩佔位符，請重新貼上完整的 Webhook 位址後再儲存", en: "Masked placeholder detected; please paste the full Webhook URL" },
  'ns.webhook.err.timeout': { 'zh-CN': "请求超时 (5s)", 'zh-TW': "請求逾時 (5s)", en: "Request timed out (5s)" },
  'ns.webhook.err.http_status': { 'zh-CN': "远端返回 HTTP {code}", 'zh-TW': "遠端傳回 HTTP {code}", en: "Remote returned HTTP {code}" },
  'ns.webhook.err.network_error': { 'zh-CN': "网络连接失败，请检查地址与网络连通性", 'zh-TW': "網路連線失敗，請檢查位址與網路連通性", en: "Network connection failed; please check the URL and connectivity" },
  'ns.webhook.err.invalid_cost_budget': { 'zh-CN': "费用上限必须为大于等于 0 的有效数字", 'zh-TW': "費用上限必須為大於等於 0 的有效數字", en: "Spend cap must be a valid number greater than or equal to 0" },
  'ns.webhook.err.invalid_warning_pct': { 'zh-CN': "预警百分比必须在 1 到 99 之间", 'zh-TW': "預警百分比必須在 1 到 99 之間", en: "Warning percentage must be between 1 and 99" },
  'quota.weeklyPacingWarn': { 'zh-CN': "{pace}x · 预计提前 {hours}h 耗尽", 'zh-TW': "{pace}x · 預計提前 {hours}h 耗盡", en: "{pace}x · est. {hours}h early" },
  'fsp.handoff.btn': { 'zh-CN': "复制交接词", 'zh-TW': "複製交接詞", en: "Copy Handoff" },
  'fsp.handoff.tip': { 'zh-CN': "本地提取当前会话目标、核心文件、待办清单与最近报错，生成高信噪比新会话交接提示词", 'zh-TW': "本機擷取目前工作階段目標、核心檔案、待辦清單與最近報錯，產生高訊噪比新工作階段交接提示詞", en: "Locally extract session goal, top files, pending tasks, and latest errors into a compact handoff prompt for a new session" },
  'fsp.handoff.copied': { 'zh-CN': "已复制新会话交接词 ({n} 字符)", 'zh-TW': "已複製新工作階段交接詞 ({n} 字元)", en: "Copied session handoff ({n} chars)" },
  'fsp.tok.cacheWrite': { 'zh-CN': "写缓存", 'zh-TW': "寫快取", en: "Cache Write" },
  'fsp.tok.cacheRewriteBadge': { 'zh-CN': "写缓存倍增 {ratio}x", 'zh-TW': "寫快取倍增 {ratio}x", en: "Cache rewrite {ratio}x" },
  'fsp.tok.cacheRewriteTip': { 'zh-CN': "中段工具集或动态指令变动导致 {n} 次非首轮请求重算写缓存 (累计 {tok} · 峰值上下文 {ratio}x，按 1.25x 计费)", 'zh-TW': "中段工具集或動態指令變動導致 {n} 次非首輪請求重算寫快取 (累計 {tok} · 峰值上下文 {ratio}x，依 1.25x 計費)", en: "Mid-session toolset or dynamic prompt shifts triggered {n} non-initial cache rewrites (total {tok} · {ratio}x peak context at 1.25x rate)" },
  'fsp.src.ballastSummary': { 'zh-CN': "固定底座 {ballast} ({pct}%) · 净增 {net}", 'zh-TW': "固定底座 {ballast} ({pct}%) · 淨增 {net}", en: "Fixed base {ballast} ({pct}%) · Net +{net}" },
  'fsp.src.ballastHeavyBadge': { 'zh-CN': "底座偏重 {pct}%", 'zh-TW': "底座偏重 {pct}%", en: "Heavy base {pct}%" },
  'fsp.src.ballastTopTip': { 'zh-CN': "常驻底座占用 Top: {items}", 'zh-TW': "常駐底座佔用 Top: {items}", en: "Top resident base items: {items}" },
  'kernelXray.viewTimeline': { 'zh-CN': "时间泳道", 'zh-TW': "時間泳道", en: "Timeline" },
  'kernelXray.viewXray': { 'zh-CN': "内核透视", 'zh-TW': "核心透視", en: "Kernel X-Ray" },
  'kernelXray.viewSwitchAria': { 'zh-CN': "切换执行轨迹视图", 'zh-TW': "切換執行軌跡檢視", en: "Switch execution trace view" },
  'kernelXray.title': { 'zh-CN': "7 层底层内核透视", 'zh-TW': "7 層底層核心透視", en: "7-Layer Kernel X-Ray" },
  'kernelXray.running': { 'zh-CN': "运行中", 'zh-TW': "執行中", en: "Running" },
  'kernelXray.ready': { 'zh-CN': "就绪", 'zh-TW': "就緒", en: "Ready" },
  'kernelXray.bottleneck': { 'zh-CN': "主要耗时", 'zh-TW': "主要耗時", en: "Bottleneck" },
  'kernelXray.expandAria': { 'zh-CN': "展开或收起 7 层内核透视详情", 'zh-TW': "展開或收合 7 層核心透視詳情", en: "Toggle 7-layer kernel X-Ray details" },
  'kernelXray.allLayers': { 'zh-CN': "全部层级", 'zh-TW': "全部層級", en: "All layers" },
  'kernelXray.filterHint': { 'zh-CN': "点击任意层筛选下方流水", 'zh-TW': "點擊任意層篩選下方流水", en: "Click any layer to filter steps below" },
  'kernelXray.emptyTitle': { 'zh-CN': "暂无本轮内核透视数据", 'zh-TW': "暫無本輪核心透視資料", en: "No kernel telemetry for this turn yet" },
  'kernelXray.emptyDesc': { 'zh-CN': "发起新对话或工具调用后，这里将实时拆解 L1 至 L7 底层执行过程", 'zh-TW': "發起新對話或工具呼叫後，這裡將即時拆解 L1 至 L7 底層執行過程", en: "Start a turn or tool call to inspect the L1-L7 runtime pipeline live" },
  'kernelXray.l1Name': { 'zh-CN': "发射前钩子与暗装注入", 'zh-TW': "發射前鉤子與暗裝注入", en: "Pre-send Hooks & Hidden Injections" },
  'kernelXray.l1Short': { 'zh-CN': "暗装注入", 'zh-TW': "暗裝注入", en: "Injections" },
  'kernelXray.l2Name': { 'zh-CN': "上下文装配与缓存判定", 'zh-TW': "上下文裝配與快取判定", en: "Context Assembly & Cache Gate" },
  'kernelXray.l2Short': { 'zh-CN': "上下文缓存", 'zh-TW': "上下文快取", en: "Context & Cache" },
  'kernelXray.l3Name': { 'zh-CN': "首包等待与限流退避", 'zh-TW': "首包等待與限流退避", en: "First-Byte Wait & Rate Backoff" },
  'kernelXray.l3Short': { 'zh-CN': "首包等待", 'zh-TW': "首包等待", en: "TTFT & Backoff" },
  'kernelXray.l4Name': { 'zh-CN': "思考流与正文流分离", 'zh-TW': "思考流與正文流分離", en: "Thinking & Output Stream Split" },
  'kernelXray.l4Short': { 'zh-CN': "思考与正文", 'zh-TW': "思考與正文", en: "Stream Split" },
  'kernelXray.l5Name': { 'zh-CN': "工具安全审查暗卡", 'zh-TW': "工具安全審查暗卡", en: "Tool Safety Review Gate" },
  'kernelXray.l5Short': { 'zh-CN': "安全审查", 'zh-TW': "安全審查", en: "Safety Gate" },
  'kernelXray.l6Name': { 'zh-CN': "原子工具执行", 'zh-TW': "原子工具執行", en: "Atomic Tool Execution" },
  'kernelXray.l6Short': { 'zh-CN': "原子工具", 'zh-TW': "原子工具", en: "Tool Exec" },
  'kernelXray.l7Name': { 'zh-CN': "子代理与后置回环", 'zh-TW': "子代理與後置迴圈", en: "Subagents & Post-step Loop" },
  'kernelXray.l7Short': { 'zh-CN': "子代理回环", 'zh-TW': "子代理迴圈", en: "Loop & Agents" },
  'kernelXray.injTitle': { 'zh-CN': "L1 暗装注入清单", 'zh-TW': "L1 暗裝注入清單", en: "L1 Hidden Injection Inventory" },
  'kernelXray.injRules': { 'zh-CN': "系统规则", 'zh-TW': "系統規則", en: "System rules" },
  'kernelXray.injMemory': { 'zh-CN': "全局记忆", 'zh-TW': "全域記憶", en: "Global memory" },
  'kernelXray.injSkills': { 'zh-CN': "已激活技能", 'zh-TW': "已啟用技能", en: "Active skills" },
  'kernelXray.injEphemeral': { 'zh-CN': "临时提示与指令", 'zh-TW': "臨時提示與指令", en: "Ephemeral & MCP prompt" },
  'kernelXray.injEmpty': { 'zh-CN': "本轮未检测到额外暗装注入", 'zh-TW': "本輪未偵測到額外暗裝注入", en: "No extra hidden injections detected in this turn" },
  'kernelXray.injSummary': { 'zh-CN': "暗装 {tok} · {count} 项", 'zh-TW': "暗裝 {tok} · {count} 項", en: "{tok} injected · {count} items" },
  'kernelXray.ctxPacked': { 'zh-CN': "装填 {tok}", 'zh-TW': "裝填 {tok}", en: "Packed {tok}" },
  'kernelXray.ctxCacheHit': { 'zh-CN': "缓存命中 {pct}%", 'zh-TW': "快取命中 {pct}%", en: "Cache hit {pct}%" },
  'kernelXray.ctxCacheRebuild': { 'zh-CN': "断缓重建 {tok}", 'zh-TW': "斷緩重建 {tok}", en: "Cache rebuild {tok}" },
  'kernelXray.ctxCompacted': { 'zh-CN': "触发压缩 · 释放 {tok}", 'zh-TW': "觸發壓縮 · 釋放 {tok}", en: "Compacted · freed {tok}" },
  'kernelXray.ctxNoCompact': { 'zh-CN': "未触发压缩", 'zh-TW': "未觸發壓縮", en: "No compaction" },
  'kernelXray.waitTtft': { 'zh-CN': "首字推理 {dur}", 'zh-TW': "首字推理 {dur}", en: "TTFT {dur}" },
  'kernelXray.waitRateLimit': { 'zh-CN': "限流退避 {dur} (重试 {n} 次)", 'zh-TW': "限流退避 {dur} (重試 {n} 次)", en: "Rate backoff {dur} ({n} retries)" },
  'kernelXray.waitWaitingFirst': { 'zh-CN': "等首字", 'zh-TW': "等首字", en: "Waiting TTFT" },
  'kernelXray.waitClean': { 'zh-CN': "无退避重试", 'zh-TW': "無退避重試", en: "No rate-limit backoff" },
  'kernelXray.streamTitle': { 'zh-CN': "思考流 vs 正文流 & 缓存", 'zh-TW': "思考流 vs 正文流 & 快取", en: "Stream Split & Cache Signals" },
  'kernelXray.streamThinking': { 'zh-CN': "思考流", 'zh-TW': "思考流", en: "Thinking" },
  'kernelXray.streamOutput': { 'zh-CN': "正文流", 'zh-TW': "正文流", en: "Output" },
  'kernelXray.streamEffort': { 'zh-CN': "强度 {level}", 'zh-TW': "強度 {level}", en: "Effort {level}" },
  'kernelXray.streamRate': { 'zh-CN': "{tps} tok/s", 'zh-TW': "{tps} tok/s", en: "{tps} tok/s" },
  'kernelXray.streamShare': { 'zh-CN': "思考 {thinkPct}% · 正文 {outPct}%", 'zh-TW': "思考 {thinkPct}% · 正文 {outPct}%", en: "Think {thinkPct}% · Out {outPct}%" },
  'kernelXray.safetyTitle': { 'zh-CN': "L5 安全审查暗卡对比", 'zh-TW': "L5 安全審查暗卡對比", en: "L5 Tool Safety Gate Comparison" },
  'kernelXray.safetyLocalTitle': { 'zh-CN': "本地白名单放行", 'zh-TW': "本機白名單放行", en: "Local Allowlist Fast Path" },
  'kernelXray.safetyLocalDesc': { 'zh-CN': "只读工具直接放行 (~7ms)", 'zh-TW': "唯讀工具直接放行 (~7ms)", en: "Read-only tools pass locally (~7ms)" },
  'kernelXray.safetyCloudTitle': { 'zh-CN': "云端安全审查", 'zh-TW': "雲端安全審查", en: "Cloud Safety Review Gate" },
  'kernelXray.safetyCloudDesc': { 'zh-CN': "写入/终端/MCP 升级审查 (1.1-1.5s)", 'zh-TW': "寫入/終端/MCP 升級審查 (1.1-1.5s)", en: "Write/shell/MCP escalated review (1.1-1.5s)" },
  'kernelXray.safetyCountCalls': { 'zh-CN': "{n} 次", 'zh-TW': "{n} 次", en: "{n} calls" },
  'kernelXray.safetyAvg': { 'zh-CN': "均值 {dur}", 'zh-TW': "均值 {dur}", en: "Avg {dur}" },
  'kernelXray.safetyMeasured': { 'zh-CN': "实测间隙", 'zh-TW': "實測間隙", en: "Measured gap" },
  'kernelXray.safetyAttributed': { 'zh-CN': "规则归因", 'zh-TW': "規則歸因", en: "Attributed" },
  'kernelXray.safetyBadgeLocal': { 'zh-CN': "本地放行", 'zh-TW': "本機放行", en: "Local pass" },
  'kernelXray.safetyBadgeCloud': { 'zh-CN': "云端审查", 'zh-TW': "雲端審查", en: "Cloud review" },
  'kernelXray.stepsTitle': { 'zh-CN': "L6-L7 原子工具执行与回环流水", 'zh-TW': "L6-L7 原子工具執行與迴圈流水", en: "L6-L7 Atomic Tool Steps & Loop Stream" },
  'kernelXray.colStep': { 'zh-CN': "步骤", 'zh-TW': "步驟", en: "Step" },
  'kernelXray.colGate': { 'zh-CN': "审查通道", 'zh-TW': "審查通道", en: "Safety Gate" },
  'kernelXray.colTool': { 'zh-CN': "原子操作", 'zh-TW': "原子操作", en: "Atomic Action" },
  'kernelXray.colSafetyDur': { 'zh-CN': "审查耗时", 'zh-TW': "審查耗時", en: "Gate Time" },
  'kernelXray.colExecDur': { 'zh-CN': "执行耗时", 'zh-TW': "執行耗時", en: "Exec Time" },
  'kernelXray.colDelta': { 'zh-CN': "回包增量", 'zh-TW': "回包增量", en: "Return Delta" },
  'kernelXray.colStatus': { 'zh-CN': "状态", 'zh-TW': "狀態", en: "Status" },
  'kernelXray.statusRunning': { 'zh-CN': "进行中", 'zh-TW': "進行中", en: "Running" },
  'kernelXray.statusDone': { 'zh-CN': "完成", 'zh-TW': "完成", en: "Done" },
  'kernelXray.statusError': { 'zh-CN': "失败", 'zh-TW': "失敗", en: "Error" },
  'kernelXray.stepsEmpty': { 'zh-CN': "当前筛选条件下暂无原子工具步骤", 'zh-TW': "目前篩選條件下暫無原子工具步驟", en: "No atomic tool steps match the active filter" },
  'kernelXray.loopTitle': { 'zh-CN': "L7 子代理与后置回环", 'zh-TW': "L7 子代理與後置迴圈", en: "L7 Subagents & Post-Step Loop" },
  'kernelXray.loopRounds': { 'zh-CN': "回环 {n} 轮", 'zh-TW': "迴圈 {n} 輪", en: "{n} loops" },
  'kernelXray.loopAddedCtx': { 'zh-CN': "回包新增 {tok}", 'zh-TW': "回包新增 {tok}", en: "+{tok} tool return" },
  'kernelXray.loopSubagents': { 'zh-CN': "子代理 {running} 活跃 / 共 {total}", 'zh-TW': "子代理 {running} 活躍 / 共 {total}", en: "Subagents {running} active / {total} total" },
  'kernelXray.loopNoSubagents': { 'zh-CN': "单代理顺序回环", 'zh-TW': "單代理順序迴圈", en: "Single-agent loop" },
  'kernelXray.chatBadgeCtxWait': { 'zh-CN': "· L2 装填 {tok} (缓存 {pct}%) · 等首字", 'zh-TW': "· L2 裝填 {tok} (快取 {pct}%) · 等首字", en: "· L2 packed {tok} ({pct}% cache) · TTFT" },
  'kernelXray.chatBadgeRateLimit': { 'zh-CN': "· L3 限流退避 {dur} (重试 {n})", 'zh-TW': "· L3 限流退避 {dur} (重試 {n})", en: "· L3 rate backoff {dur} (retry {n})" },
  'kernelXray.chatBadgeStream': { 'zh-CN': "· L4 思考 {tps} tok/s ({effort})", 'zh-TW': "· L4 思考 {tps} tok/s ({effort})", en: "· L4 thinking {tps} tok/s ({effort})" },
  'kernelXray.chatBadgeSafety': { 'zh-CN': "· L5 安全审查 {dur}", 'zh-TW': "· L5 安全審查 {dur}", en: "· L5 safety review {dur}" },
  'kernelXray.chatBadgeTool': { 'zh-CN': "· L6 {tool} {dur}", 'zh-TW': "· L6 {tool} {dur}", en: "· L6 {tool} {dur}" },
  'kernelXray.chatBadgeLoop': { 'zh-CN': "· L7 回环 #{n} · {running} 子代理", 'zh-TW': "· L7 迴圈 #{n} · {running} 子代理", en: "· L7 loop #{n} · {running} subagents" },
  'kernelXray.chatBadgeHooks': { 'zh-CN': "· L1 注入规则与记忆 {tok}", 'zh-TW': "· L1 注入規則與記憶 {tok}", en: "· L1 hooks & injections {tok}" },
  'kernelXray.readyLine': { 'zh-CN': "{dur} · 缓存 {cachePct}% · 审查 {safetyDur} · {tools} 工具", 'zh-TW': "{dur} · 快取 {cachePct}% · 審查 {safetyDur} · {tools} 工具", en: "{dur} · cache {cachePct}% · safety {safetyDur} · {tools} tools" },
  'kernelXray.compactStepsHeader': { 'zh-CN': "本轮原子微动作 ({n})", 'zh-TW': "本輪原子微動作 ({n})", en: "Turn atomic steps ({n})" },
  'kernelXray.barTitle': { 'zh-CN': "7 层耗时占比", 'zh-TW': "7 層耗時佔比", en: "7-Layer Time Share" },
  'fsp.ui.refreshCard': { 'zh-CN': "刷新视图", 'zh-TW': "重新整理檢視", en: "Refresh view" },
  'fsp.dim.all': { 'zh-CN': "全部叠加", 'zh-TW': "全部疊加", en: "Stacked All" },
  'fsp.dim.soloTip': { 'zh-CN': "单击仅看该项并自适应坐标轴，再点恢复叠加", 'zh-TW': "單擊僅看該項並自適應座標軸，再點恢復疊加", en: "Click to solo metric with auto-scaled axis; click again to restore stack" },
  'fsp.dim.shareOfBar': { 'zh-CN': "占该柱 {pct}%", 'zh-TW': "佔該柱 {pct}%", en: "{pct}% of bar" },
  'fsp.tok.freshShort': { 'zh-CN': "新增输入", 'zh-TW': "新增輸入", en: "Fresh In" },
  'fsp.tok.cacheWriteShort': { 'zh-CN': "缓存写入", 'zh-TW': "快取寫入", en: "Cache Write" },
  'fsp.tok.cacheReadShort': { 'zh-CN': "缓存读取", 'zh-TW': "快取讀取", en: "Cache Read" },
  'fsp.tok.regularOutShort': { 'zh-CN': "常规输出", 'zh-TW': "常規輸出", en: "Regular Out" },
  'fsp.tok.thinkingShort': { 'zh-CN': "思考推理", 'zh-TW': "思考推理", en: "Thinking" },
  'fsp.phase.ttftShort': { 'zh-CN': "首字", 'zh-TW': "首字", en: "TTFT" },
  'fsp.phase.outShort': { 'zh-CN': "生成", 'zh-TW': "生成", en: "Generate" },
  'fsp.phase.toolShort': { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tools" },
  'fsp.ctxView.treemap': { 'zh-CN': "空间格", 'zh-TW': "空間格", en: "Treemap" },
  'fsp.ctxView.flame': { 'zh-CN': "分段条", 'zh-TW': "分段條", en: "Segments" },
  'fsp.ctxView.bars': { 'zh-CN': "分类榜", 'zh-TW': "分類榜", en: "Ranking" },
  'fsp.ctxView.sankey': { 'zh-CN': "流向图", 'zh-TW': "流向圖", en: "Flow" },
  'fsp.ctxView.radial': { 'zh-CN': "占比环", 'zh-TW': "佔比環", en: "Ring" },
  'fsp.ctxDrill.root': { 'zh-CN': "全部上下文", 'zh-TW': "全部上下文", en: "All Context" },
  'fsp.ctxDrill.resident': { 'zh-CN': "常驻底座", 'zh-TW': "常駐底座", en: "Resident Base" },
  'fsp.ctxDrill.dynamic': { 'zh-CN': "动态增长", 'zh-TW': "動態增長", en: "Dynamic Growth" },
  'fsp.ctxDrill.up': { 'zh-CN': "上级", 'zh-TW': "上級", en: "Up" },
  'fsp.ctxDrill.itemsN': { 'zh-CN': "{n} 项", 'zh-TW': "{n} 項", en: "{n} items" },
  'fsp.ctxDrill.hint': { 'zh-CN': "单击格子逐级下钻 · 拖选划定区间", 'zh-TW': "單擊格子逐級下鑽 · 拖選劃定區間", en: "Click cell to drill down · Drag to select range" },
  'fsp.ctxDrill.subPayload': { 'zh-CN': "正文载荷", 'zh-TW': "正文載荷", en: "Content Payload" },
  'fsp.ctxDrill.subFormat': { 'zh-CN': "结构开销", 'zh-TW': "結構開銷", en: "Structure Overhead" },
  'fsp.evView.pulse': { 'zh-CN': "时间脉冲", 'zh-TW': "時間脈衝", en: "Pulse" },
  'fsp.evView.bars': { 'zh-CN': "事件柱图", 'zh-TW': "事件柱圖", en: "Bars" },
  'fsp.fileView.tree': { 'zh-CN': "目录树", 'zh-TW': "目錄樹", en: "Dir Tree" },
  'fsp.fileView.treemap': { 'zh-CN': "文件格", 'zh-TW': "檔案格", en: "File Grid" },
  'fsp.fileView.bars': { 'zh-CN': "热点榜", 'zh-TW': "熱點榜", en: "Hot Bars" },
  'fsp.fileView.fmatrix': { 'zh-CN': "时序阵", 'zh-TW': "時序陣", en: "Matrix" },
  'fsp.fileDim.write': { 'zh-CN': "写入", 'zh-TW': "寫入", en: "Write" },
  'fsp.fileDim.read': { 'zh-CN': "读取", 'zh-TW': "讀取", en: "Read" },
  'fsp.fileDim.added': { 'zh-CN': "新增", 'zh-TW': "新增", en: "Added" },
  'fsp.fileDim.removed': { 'zh-CN': "删除", 'zh-TW': "刪除", en: "Removed" },
  'fsp.cmdView.bars': { 'zh-CN': "脉冲柱", 'zh-TW': "脈衝柱", en: "Pulse Bars" },
  'fsp.cmdView.gantt': { 'zh-CN': "甘特轴", 'zh-TW': "甘特軸", en: "Gantt" },
  'fsp.cmdView.stream': { 'zh-CN': "终端流", 'zh-TW': "終端流", en: "Terminal" },
  'fsp.cmdView.butterfly': { 'zh-CN': "双翼条", 'zh-TW': "雙翼條", en: "Dual Wing" },
  'fsp.cmdView.treemap': { 'zh-CN': "分类格", 'zh-TW': "分類格", en: "Category Grid" },
  'fsp.cmdDim.exec': { 'zh-CN': "执行", 'zh-TW': "執行", en: "Exec" },
  'fsp.cmdDim.review': { 'zh-CN': "审查", 'zh-TW': "審查", en: "Review" },
  'fsp.cmdDim.ok': { 'zh-CN': "完成", 'zh-TW': "完成", en: "Done" },
  'fsp.cmdDim.fail': { 'zh-CN': "失败", 'zh-TW': "失敗", en: "Failed" },
  'fsp.cmdDim.bg': { 'zh-CN': "守护", 'zh-TW': "守護", en: "Daemon" },
  'fsp.cmdDim.unk': { 'zh-CN': "未知", 'zh-TW': "未知", en: "Unknown" },
  'fsp.cmdCat.test': { 'zh-CN': "测试门禁", 'zh-TW': "測試門禁", en: "Test & Gates" },
  'fsp.cmdCat.build': { 'zh-CN': "构建编译", 'zh-TW': "建置編譯", en: "Build & Bundle" },
  'fsp.cmdCat.vcs': { 'zh-CN': "版本检索", 'zh-TW': "版本檢索", en: "Git & Search" },
  'fsp.cmdCat.ops': { 'zh-CN': "环境守护", 'zh-TW': "環境守護", en: "Env & Daemon" },
  'fsp.agView.squad': { 'zh-CN': "工位编队", 'zh-TW': "工位編隊", en: "Squad" },
  'fsp.agView.topology': { 'zh-CN': "拓扑网络", 'zh-TW': "拓撲網路", en: "Topology" },
  'fsp.agView.lanes': { 'zh-CN': "领航泳道", 'zh-TW': "領航泳道", en: "Lanes" },
  'fsp.agView.board': { 'zh-CN': "状态看板", 'zh-TW': "狀態看板", en: "Board" },
  'fsp.agPal.vibrant': { 'zh-CN': "明亮活力", 'zh-TW': "明亮活力", en: "Vibrant" },
  'fsp.agPal.muted': { 'zh-CN': "硬核暗灰", 'zh-TW': "硬核暗灰", en: "Graphite" },
  'fsp.agState.working': { 'zh-CN': "运行中", 'zh-TW': "執行中", en: "Working" },
  'fsp.agState.done': { 'zh-CN': "已完成", 'zh-TW': "已完成", en: "Done" },
  'fsp.agState.waiting': { 'zh-CN': "待命中", 'zh-TW': "待命中", en: "Waiting" },
  'fsp.agState.blocked': { 'zh-CN': "受阻", 'zh-TW': "受阻", en: "Blocked" },
  'fsp.agCol.tools': { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tools" },
  'fsp.agTopo.hub': { 'zh-CN': "主代理中枢", 'zh-TW': "主代理中樞", en: "Main Coordinator" },
  'fsp.techView.classic': { 'zh-CN': "极简波形", 'zh-TW': "極簡波形", en: "Waveform" },
  'fsp.techView.digest': { 'zh-CN': "全局浓缩", 'zh-TW': "全域濃縮", en: "Digest" },
  'fsp.techView.hybrid': { 'zh-CN': "浓缩+诊断", 'zh-TW': "濃縮+診斷", en: "Hybrid" },
  'fsp.techView.pipeline': { 'zh-CN': "链路拓扑", 'zh-TW': "鏈路拓撲", en: "Pipeline" },
  'fsp.techView.triage': { 'zh-CN': "瓶颈归因", 'zh-TW': "瓶頸歸因", en: "Attribution" },
  'fsp.techBrush.title': { 'zh-CN': "框选区间诊断", 'zh-TW': "框選區間診斷", en: "Brushed Window Diagnostics" },
  'fsp.techBrush.samples': { 'zh-CN': "采样 {n} 点", 'zh-TW': "取樣 {n} 點", en: "{n} samples" },
  'fsp.techBrush.ipcStat': { 'zh-CN': "IPC 均 {avg}ms · 峰 {max}ms", 'zh-TW': "IPC 均 {avg}ms · 峰 {max}ms", en: "IPC avg {avg}ms · max {max}ms" },
  'fsp.techBrush.renderStat': { 'zh-CN': "渲染 均 {avg}ms · 峰 {max}ms", 'zh-TW': "渲染 均 {avg}ms · 峰 {max}ms", en: "Render avg {avg}ms · max {max}ms" },
  'fsp.techBrush.overBudget': { 'zh-CN': "超 16.7ms 帧预算 {n} 次", 'zh-TW': "超 16.7ms 幀預算 {n} 次", en: "Over 16.7ms budget: {n}" },
  'fsp.techBrush.withinBudget': { 'zh-CN': "帧预算健康 (≤16.7ms)", 'zh-TW': "幀預算健康 (≤16.7ms)", en: "Within 16.7ms frame budget" },
  'fsp.techBrush.relatedReqs': { 'zh-CN': "关联请求", 'zh-TW': "關聯請求", en: "Linked Requests" },
  'fsp.techBrush.clear': { 'zh-CN': "清除框选", 'zh-TW': "清除框選", en: "Clear selection" },
  'fsp.techBrush.p95': { 'zh-CN': "P95 延迟", 'zh-TW': "P95 延遲", en: "P95 Latency" },
  'fsp.techBrush.spikesTitle': { 'zh-CN': "超 16.7ms 尖峰采样时刻 ({n})", 'zh-TW': "超 16.7ms 尖峰取樣時刻 ({n})", en: "Spikes Over 16.7ms Budget ({n})" },
  'fsp.techBrush.ipcCol': { 'zh-CN': "IPC 采集", 'zh-TW': "IPC 擷取", en: "IPC Poll" },
  'fsp.techBrush.renderCol': { 'zh-CN': "面板渲染", 'zh-TW': "面板渲染", en: "Panel Render" },
  'fsp.techDig.health': { 'zh-CN': "链路健康度", 'zh-TW': "鏈路健康度", en: "Pipeline Health" },
  'fsp.techDig.budgetLine': { 'zh-CN': "16.7ms 帧预算线", 'zh-TW': "16.7ms 幀預算線", en: "16.7ms Frame Budget" },
  'fsp.techDig.bottleneck': { 'zh-CN': "主要耗时环节", 'zh-TW': "主要耗時環節", en: "Primary Bottleneck" },
  // === BEGIN FSP_PROTO_I18N ===
  "fsp.preset.quickAddTitle": { 'zh-CN': "新建当前布局为预设", 'zh-TW': "將目前版面存為新預設", en: "Save current layout as new preset" },
  "fsp.preset.quickAddPh": { 'zh-CN': "输入新预设名称...", 'zh-TW': "輸入新預設名稱...", en: "New preset name..." },
  "fsp.preset.quickAddSave": { 'zh-CN': "保存预设", 'zh-TW': "儲存預設", en: "Save preset" },
  "fsp.preset.quickAddCancel": { 'zh-CN': "取消", 'zh-TW': "取消", en: "Cancel" },
  "fsp.preset.quickAddDefault": { 'zh-CN': "自定义 {n}", 'zh-TW': "自訂 {n}", en: "Custom {n}" },
  "fsp.cust.selectNone": { 'zh-CN': "全不选", 'zh-TW': "全不選", en: "Select none" },
  "fsp.cust.openBtn": { 'zh-CN': "打开卡片配置", 'zh-TW': "開啟卡片設定", en: "Configure cards" },
  "fsp.emptyBoard.title": { 'zh-CN': "当前未显示任何监控卡片", 'zh-TW': "目前未顯示任何監控卡片", en: "No monitoring cards visible" },
  "fsp.emptyBoard.desc": { 'zh-CN': "已清空全部卡片勾选. 可点击下方按钮一键恢复，或在右上角「面板卡片配置」中任选 1~2 张想看的卡片.", 'zh-TW': "已清空全部卡片勾選. 可點選下方按鈕一鍵恢復，或在右上角「面板卡片設定」中任選 1~2 張卡片.", en: "All cards are unchecked. Restore a preset below or pick 1-2 cards from Panel Card Settings." },
  "fsp.c01.stReady": { 'zh-CN': "会话就绪", 'zh-TW': "工作階段就緒", en: "Session ready" },
  "fsp.c01.stReadyShort": { 'zh-CN': "就绪", 'zh-TW': "就緒", en: "Ready" },
  "fsp.c01.stLive": { 'zh-CN': "流式生成中", 'zh-TW': "串流生成中", en: "Streaming" },
  "fsp.c01.stLiveShort": { 'zh-CN': "生成中", 'zh-TW': "生成中", en: "Live" },
  "fsp.c01.stWarn": { 'zh-CN': "临近压缩阈值", 'zh-TW': "臨近壓縮閾值", en: "Near compaction" },
  "fsp.c01.stWarnShort": { 'zh-CN': "临近阈值", 'zh-TW': "臨近閾值", en: "Near cap" },
  "fsp.c01.stIdle": { 'zh-CN': "等待首轮提问", 'zh-TW': "等待首輪提問", en: "Waiting for prompt" },
  "fsp.c01.stIdleShort": { 'zh-CN': "待提问", 'zh-TW': "待提問", en: "Idle" },
  "fsp.c01.recalcBy": { 'zh-CN': "按 {id} 重算", 'zh-TW': "按 {id} 重算", en: "Scoped to {id}" },
  "fsp.c01.taskProg": { 'zh-CN': "任务进度", 'zh-TW': "任務進度", en: "Task progress" },
  "fsp.c01.clearLink": { 'zh-CN': "已联动 · 清除", 'zh-TW': "已聯動 · 清除", en: "Linked · Clear" },
  "fsp.c01.clearLinkAria": { 'zh-CN': "清除联动筛选", 'zh-TW': "清除聯動篩選", en: "Clear linked filter" },
  "fsp.c01.foldAria": { 'zh-CN': "折叠为摘要条", 'zh-TW': "摺疊為摘要條", en: "Collapse to summary bar" },
  "fsp.c01.unfoldAria": { 'zh-CN': "展开面板", 'zh-TW': "展開面板", en: "Expand panel" },
  "fsp.c01.fsEnterAria": { 'zh-CN': "全屏深潜", 'zh-TW': "全螢幕檢視", en: "Full screen" },
  "fsp.c01.fsExitAria": { 'zh-CN': "退出全屏", 'zh-TW': "離開全螢幕", en: "Exit full screen" },
  "fsp.c01.usedShort": { 'zh-CN': "已用", 'zh-TW': "已用", en: "Used" },
  "fsp.c01.usedLabel": { 'zh-CN': "已使用", 'zh-TW': "已使用", en: "Used" },
  "fsp.c01.autoCompact97": { 'zh-CN': "97% 自动压缩", 'zh-TW': "97% 自動壓縮", en: "97% auto-compact" },
  "fsp.c01.segMsg": { 'zh-CN': "消息", 'zh-TW': "訊息", en: "Messages" },
  "fsp.c01.segSkill": { 'zh-CN': "技能", 'zh-TW': "技能", en: "Skills" },
  "fsp.c01.segMem": { 'zh-CN': "记忆文件", 'zh-TW': "記憶檔案", en: "Memory" },
  "fsp.c01.segMemShort": { 'zh-CN': "记忆", 'zh-TW': "記憶", en: "Mem" },
  "fsp.c01.segUnacc": { 'zh-CN': "未归因", 'zh-TW': "未歸因", en: "Unattributed" },
  "fsp.c01.segStool": { 'zh-CN': "系统工具", 'zh-TW': "系統工具", en: "Sys Tools" },
  "fsp.c01.segStoolShort": { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tools" },
  "fsp.c01.segInj": { 'zh-CN': "注入与规则", 'zh-TW': "注入與規則", en: "Rules & Hooks" },
  "fsp.c01.segInjShort": { 'zh-CN': "注入", 'zh-TW': "注入", en: "Rules" },
  "fsp.c01.segSys": { 'zh-CN': "系统提示词", 'zh-TW': "系統提示詞", en: "System Prompt" },
  "fsp.c01.segSysShort": { 'zh-CN': "系统", 'zh-TW': "系統", en: "Sys" },
  "fsp.c01.segMcp": { 'zh-CN': "MCP 工具", 'zh-TW': "MCP 工具", en: "MCP Tools" },
  "fsp.c01.segMcpShort": { 'zh-CN': "MCP", 'zh-TW': "MCP", en: "MCP" },
  "fsp.c01.partUser": { 'zh-CN': "用户与工具结果", 'zh-TW': "使用者與工具結果", en: "User & Tool Results" },
  "fsp.c01.partAsst": { 'zh-CN': "助手输出与思考", 'zh-TW': "助手輸出與思考", en: "Assistant & Thinking" },
  "fsp.c01.partSum": { 'zh-CN': "历史压缩摘要", 'zh-TW': "歷史壓縮摘要", en: "Compaction Summary" },
  "fsp.c01.mCtx": { 'zh-CN': "上下文占用", 'zh-TW': "上下文佔用", en: "Context Usage" },
  "fsp.c01.mGap": { 'zh-CN': "距压缩阈值", 'zh-TW': "距壓縮閾值", en: "To Compaction" },
  "fsp.c01.mCost": { 'zh-CN': "估算费用", 'zh-TW': "估算費用", en: "Est. Cost" },
  "fsp.c01.mHit": { 'zh-CN': "缓存命中率", 'zh-TW': "快取命中率", en: "Cache Hit" },
  "fsp.c01.mSpd": { 'zh-CN': "生成速度", 'zh-TW': "生成速度", en: "Gen Speed" },
  "fsp.c01.mErr": { 'zh-CN': "异常与重试", 'zh-TW': "異常與重試", en: "Errors & Retries" },
  "fsp.c01.mTok": { 'zh-CN': "累计 Token", 'zh-TW': "累計 Token", en: "Total Tokens" },
  "fsp.c01.mDur": { 'zh-CN': "活跃总时长", 'zh-TW': "活躍總時長", en: "Active Time" },
  "fsp.c01.mTtft": { 'zh-CN': "首字延迟 P50", 'zh-TW': "首字延遲 P50", en: "TTFT P50" },
  "fsp.c01.mThink": { 'zh-CN': "思考占比", 'zh-TW': "思考佔比", en: "Thinking Share" },
  "fsp.c01.mIdle": { 'zh-CN': "缓存空闲", 'zh-TW': "快取空閒", en: "Cache Idle" },
  "fsp.c01.mTask": { 'zh-CN': "运行中任务", 'zh-TW': "執行中任務", en: "Running Tasks" },
  "fsp.c01.waitFirst": { 'zh-CN': "等待首轮请求", 'zh-TW': "等待首輪請求", en: "Waiting for first request" },
  "fsp.c01.recentRounds": { 'zh-CN': "近期轮次", 'zh-TW': "近期輪次", en: "Recent turns" },
  "fsp.c01.roundHint": { 'zh-CN': "点选一轮，整卡按该轮范围重算", 'zh-TW': "點選一輪，整卡按該輪範圍重算", en: "Click a turn to recalculate this card" },
  "fsp.c01.roundRecalc": { 'zh-CN': "已按 {id} 重算  {n} 次请求", 'zh-TW': "已按 {id} 重算  {n} 次請求", en: "Scoped to {id} · {n} requests" },
  "fsp.c01.roundEmpty": { 'zh-CN': "在对话框发送第一条提示词，这里会列出可点选的轮次", 'zh-TW': "發送第一條提示詞後，這裡會列出可點選的輪次", en: "Send a prompt to list clickable turns here" },
  "fsp.c01.tblPrompt": { 'zh-CN': "提示词轮次台账", 'zh-TW': "提示詞輪次台帳", en: "Prompt Turn Ledger" },
  "fsp.c01.tblPromptSub": { 'zh-CN': "{n} 轮  点行按该轮重算  点表头排序", 'zh-TW': "{n} 輪  點列按該輪重算  點表頭排序", en: "{n} turns · click row to scope" },
  "fsp.c01.tblCtx": { 'zh-CN': "上下文构成审计", 'zh-TW': "上下文構成稽核", en: "Context Breakdown Audit" },
  "fsp.c01.tblCtxSub": { 'zh-CN': "常驻 {res}  动态 {dyn}  点行锁定类别", 'zh-TW': "常駐 {res}  動態 {dyn}  點列鎖定類別", en: "Resident {res} · Dynamic {dyn}" },
  "fsp.c01.tblTotal": { 'zh-CN': "合计已用", 'zh-TW': "合計已用", en: "Total Used" },
  "fsp.c01.resident": { 'zh-CN': "常驻", 'zh-TW': "常駐", en: "Resident" },
  "fsp.c01.dynamic": { 'zh-CN': "动态", 'zh-TW': "動態", en: "Dynamic" },
  "fsp.c01.stagePrefix": { 'zh-CN': "阶段", 'zh-TW': "階段", en: "Stage " },
  "fsp.c01.xsEmpty": { 'zh-CN': "发送第一条提示词后开始统计", 'zh-TW': "發送第一條提示詞後開始統計", en: "Send first prompt to start tracking" },
  "fsp.c01.triCtx": { 'zh-CN': "上下文", 'zh-TW': "上下文", en: "Context" },
  "fsp.c01.triHit": { 'zh-CN': "缓存命中", 'zh-TW': "快取命中", en: "Cache Hit" },
  "fsp.c01.triProg": { 'zh-CN': "任务进度", 'zh-TW': "任務進度", en: "Progress" },
  "fsp.c02.title": { 'zh-CN': "请求明细", 'zh-TW': "請求明細", en: "Request Ledger" },
  "fsp.c02.fAll": { 'zh-CN': "全部", 'zh-TW': "全部", en: "All" },
  "fsp.c02.fAnom": { 'zh-CN': "异常", 'zh-TW': "異常", en: "Anom" },
  "fsp.c02.fSlow": { 'zh-CN': "首字慢", 'zh-TW': "首字慢", en: "Slow TTFT" },
  "fsp.c02.fLow": { 'zh-CN': "低命中", 'zh-TW': "低命中", en: "Low Hit" },
  "fsp.c02.fBrk": { 'zh-CN': "断缓", 'zh-TW': "斷快取", en: "Break" },
  "fsp.c02.fRetry": { 'zh-CN': "重试", 'zh-TW': "重試", en: "Retry" },
  "fsp.c02.fFail": { 'zh-CN': "失败", 'zh-TW': "失敗", en: "Fail" },
  "fsp.c02.filtered": { 'zh-CN': "已筛 {a}/{b}", 'zh-TW': "已篩 {a}/{b}", en: "Filtered {a}/{b}" },
  "fsp.c02.clearShort": { 'zh-CN': "· 清除", 'zh-TW': "· 清除", en: "· Clear" },
  "fsp.c02.brushTag": { 'zh-CN': "框选 <b>R{a}–R{b}</b> · {n} 次", 'zh-TW': "框選 <b>R{a}–R{b}</b> · {n} 次", en: "Range <b>R{a}–R{b}</b> · {n}" },
  "fsp.c02.axisCost": { 'zh-CN': "费用", 'zh-TW': "費用", en: "Cost" },
  "fsp.c02.axisDur": { 'zh-CN': "耗时", 'zh-TW': "耗時", en: "Dur" },
  "fsp.c02.waitFirst": { 'zh-CN': "等待首个请求…", 'zh-TW': "等待首個請求…", en: "Waiting for first request..." },
  "fsp.c02.colReq": { 'zh-CN': "请求", 'zh-TW': "請求", en: "Req" },
  "fsp.c02.colStep": { 'zh-CN': "步骤", 'zh-TW': "步驟", en: "Step" },
  "fsp.c02.colTime": { 'zh-CN': "时间", 'zh-TW': "時間", en: "Time" },
  "fsp.c02.colAgent": { 'zh-CN': "代理", 'zh-TW': "代理", en: "Agent" },
  "fsp.c02.colCtx": { 'zh-CN': "上下文", 'zh-TW': "上下文", en: "Ctx" },
  "fsp.c02.colFresh": { 'zh-CN': "新输入", 'zh-TW': "新輸入", en: "Fresh" },
  "fsp.c02.colCache": { 'zh-CN': "缓存读", 'zh-TW': "快取讀", en: "Cache" },
  "fsp.c02.colHit": { 'zh-CN': "命中", 'zh-TW': "命中", en: "Hit" },
  "fsp.c02.colOut": { 'zh-CN': "输出", 'zh-TW': "輸出", en: "Out" },
  "fsp.c02.colThink": { 'zh-CN': "思考", 'zh-TW': "思考", en: "Think" },
  "fsp.c02.colTtft": { 'zh-CN': "首字", 'zh-TW': "首字", en: "TTFT" },
  "fsp.c02.colTool": { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tool" },
  "fsp.c02.colDur": { 'zh-CN': "耗时", 'zh-TW': "耗時", en: "Dur" },
  "fsp.c02.colDurFull": { 'zh-CN': "总耗时", 'zh-TW': "總耗時", en: "Total Dur" },
  "fsp.c02.colTps": { 'zh-CN': "t/s", 'zh-TW': "t/s", en: "t/s" },
  "fsp.c02.colCost": { 'zh-CN': "费用", 'zh-TW': "費用", en: "Cost" },
  "fsp.c02.colDist": { 'zh-CN': "耗时分布", 'zh-TW': "耗時分布", en: "Duration Split" },
  "fsp.c02.colFlag": { 'zh-CN': "标记", 'zh-TW': "標記", en: "Flags" },
  "fsp.c02.mainAgent": { 'zh-CN': "主代理", 'zh-TW': "主代理", en: "Main Agent" },
  "fsp.c02.mainShort": { 'zh-CN': "主", 'zh-TW': "主", en: "Main" },
  "fsp.c02.emptyTitle": { 'zh-CN': "新会话还没有发出请求", 'zh-TW': "新工作階段還沒有發出請求", en: "No requests yet" },
  "fsp.c02.emptyDesc": { 'zh-CN': "发送第一条提示词后，这里会逐条记录每次模型请求的新输入、缓存命中、首字延迟、耗时拆解与费用，异常请求会自动标记.", 'zh-TW': "發送第一條提示詞後，這裡會逐條記錄每次請求的新輸入、快取命中、首字延遲、耗時拆解與費用.", en: "Send your first prompt to inspect fresh tokens, cache hit, TTFT, duration breakdown and cost per call." },
  "fsp.c02.noMatch": { 'zh-CN': "没有匹配当前筛选的请求 · ", 'zh-TW': "沒有符合目前篩選的請求 · ", en: "No requests match current filter · " },
  "fsp.c02.clearBtn": { 'zh-CN': "清除筛选", 'zh-TW': "清除篩選", en: "Clear filter" },
  "fsp.c02.footList": { 'zh-CN': "列表请求", 'zh-TW': "列表請求", en: "Requests" },
  "fsp.c02.footTotal": { 'zh-CN': "总计", 'zh-TW': "總計", en: "Total" },
  "fsp.c02.footHit": { 'zh-CN': "命中", 'zh-TW': "命中", en: "Hit" },
  "fsp.c02.footCost": { 'zh-CN': "合计费用 ", 'zh-TW': "合計費用 ", en: "Total Cost " },
  "fsp.c02.footSaved": { 'zh-CN': "省", 'zh-TW': "省", en: "Saved" },
  "fsp.c03.title": { 'zh-CN': "上下文趋势", 'zh-TW': "上下文趨勢", en: "Context Trend" },
  "fsp.c03.modeLayer": { 'zh-CN': "分层构成", 'zh-TW': "分層構成", en: "Layered" },
  "fsp.c03.modeLayerShort": { 'zh-CN': "分层", 'zh-TW': "分層", en: "Layer" },
  "fsp.c03.modeRw": { 'zh-CN': "读写双层", 'zh-TW': "讀寫雙層", en: "Read/Fresh" },
  "fsp.c03.modeRwShort": { 'zh-CN': "读写", 'zh-TW': "讀寫", en: "R/W" },
  "fsp.c03.perBar": { 'zh-CN': "/柱", 'zh-TW': "/柱", en: "/bar" },
  "fsp.c03.axAuto": { 'zh-CN': "自适应轴", 'zh-TW': "自適應軸", en: "Auto Y" },
  "fsp.c03.axAutoShort": { 'zh-CN': "自适应", 'zh-TW': "自適應", en: "Auto" },
  "fsp.c03.axFull": { 'zh-CN': "全量轴 {lim}", 'zh-TW': "全量軸 {lim}", en: "Full {lim}" },
  "fsp.c03.axFullShort": { 'zh-CN': "{lim}", 'zh-TW': "{lim}", en: "{lim}" },
  "fsp.c03.lockedPrefix": { 'zh-CN': "锁定 ", 'zh-TW': "鎖定 ", en: "Focus " },
  "fsp.c03.focusDimSummary": { 'zh-CN': "单维聚焦 {name} · 峰值 {peak} · 纵轴自适应", 'zh-TW': "單維聚焦 {name} · 峰值 {peak} · 縱軸自適應", en: "Single Dim {name} · Peak {peak} · Auto Y" },
  "fsp.c03.distCompact": { 'zh-CN': "距 97% 压缩线 ", 'zh-TW': "距 97% 壓縮線 ", en: "To 97% line " },
  "fsp.c03.distCompactShort": { 'zh-CN': "距压缩线 ", 'zh-TW': "距壓縮線 ", en: "To cap " },
  "fsp.c03.distRemain": { 'zh-CN': " 还有 ", 'zh-TW': " 還有 ", en: " left " },
  "fsp.c03.trackTtft": { 'zh-CN': "首字", 'zh-TW': "首字", en: "TTFT" },
  "fsp.c03.trackOut": { 'zh-CN': "输出", 'zh-TW': "輸出", en: "Out" },
  "fsp.c03.fcMore60": { 'zh-CN': "预计 >60 轮", 'zh-TW': "預計 >60 輪", en: ">60 calls" },
  "fsp.c03.fcSoon": { 'zh-CN': "即将压缩", 'zh-TW': "即將壓縮", en: "Imminent" },
  "fsp.c03.fcEst": { 'zh-CN': "预计 ≈{n} 轮", 'zh-TW': "預計 ≈{n} 輪", en: "~{n} calls" },
  "fsp.c03.fcTouch": { 'zh-CN': "触及压缩", 'zh-TW': "觸及壓縮", en: "to compact" },
  "fsp.c03.fcMargin": { 'zh-CN': "压缩余量", 'zh-TW': "壓縮餘量", en: "Headroom" },
  "fsp.c03.fcNeedMore": { 'zh-CN': "样本不足", 'zh-TW': "樣本不足", en: "Low sample" },
  "fsp.c03.fcFlat": { 'zh-CN': "增长停滞", 'zh-TW': "成長停滯", en: "Flat growth" },
  "fsp.c03.topGrowTitle": { 'zh-CN': "单次暴涨 Top 请求", 'zh-TW': "單次暴漲 Top 請求", en: "Top Context Spikes" },
  "fsp.c03.layerTitle": { 'zh-CN': "上下文构成层级", 'zh-TW': "上下文構成層級", en: "Context Composition" },
  "fsp.c03.msTitle": { 'zh-CN': "压缩 / 裁剪 / 断缓关键里程碑", 'zh-TW': "壓縮 / 裁剪 / 斷快取關鍵里程碑", en: "Compaction / Trim / Break Milestones" },
  "fsp.c03.emptyTitle": { 'zh-CN': "新会话还没有发出请求", 'zh-TW': "新工作階段還沒有發出請求", en: "No requests yet" },
  "fsp.c03.emptyDesc": { 'zh-CN': "发送首条提示词后，这里按请求逐柱绘制上下文水位、首字与输出，并预测距自动压缩还剩几轮.", 'zh-TW': "發送首條提示詞後，這裡按請求逐柱繪製上下文水位、首字與輸出，並預測距自動壓縮還剩幾輪.", en: "Send a prompt to plot context growth, TTFT, output bars and compaction forecast." },
  "b.common.clear": { 'zh-CN': "清除", 'zh-TW': "清除", en: "Clear" },
  "b.common.clearFilter": { 'zh-CN': "清除筛选", 'zh-TW': "清除篩選", en: "Clear filter" },
  "b.common.zoom": { 'zh-CN': "缩放到区间", 'zh-TW': "縮放到區間", en: "Zoom to range" },
  "b.common.zoomShort": { 'zh-CN': "缩放", 'zh-TW': "縮放", en: "Zoom" },
  "b.common.unzoom": { 'zh-CN': "复原全程", 'zh-TW': "復原全程", en: "Reset range" },
  "b.common.reset": { 'zh-CN': "复原", 'zh-TW': "復原", en: "Reset" },
  "b.common.fold": { 'zh-CN': "折叠为摘要条", 'zh-TW': "摺疊為摘要條", en: "Fold to summary bar" },
  "b.common.unfold": { 'zh-CN': "展开", 'zh-TW': "展開", en: "Expand" },
  "b.common.fs": { 'zh-CN': "全屏展开", 'zh-TW': "全螢幕展開", en: "Fullscreen" },
  "b.common.fsDeep": { 'zh-CN': "全屏深潜", 'zh-TW': "全螢幕深潛", en: "Fullscreen inspect" },
  "b.common.unfs": { 'zh-CN': "退出全屏", 'zh-TW': "退出全螢幕", en: "Exit fullscreen" },
  "b.common.unfsDeep": { 'zh-CN': "退出全屏深潜", 'zh-TW': "退出全螢幕深潛", en: "Exit fullscreen" },
  "b.common.refresh": { 'zh-CN': "刷新", 'zh-TW': "重新整理", en: "Refresh" },
  "b.common.all": { 'zh-CN': "全部", 'zh-TW': "全部", en: "All" },
  "b.common.none": { 'zh-CN': "—", 'zh-TW': "—", en: "—" },
  "b.c04.title": { 'zh-CN': "执行轨迹", 'zh-TW': "執行軌跡", en: "Execution Trace" },
  "b.c04.view.lanes": { 'zh-CN': "时间泳道", 'zh-TW': "時間泳道", en: "Timeline" },
  "b.c04.view.lanesShort": { 'zh-CN': "泳道", 'zh-TW': "泳道", en: "Lanes" },
  "b.c04.view.kernel": { 'zh-CN': "内核透视", 'zh-TW': "核心透視", en: "Kernel X-Ray" },
  "b.c04.view.kernelShort": { 'zh-CN': "透视", 'zh-TW': "透視", en: "X-Ray" },
  "b.c04.view.tree": { 'zh-CN': "调用树", 'zh-TW': "呼叫樹", en: "Call Tree" },
  "b.c04.view.treeShort": { 'zh-CN': "调用树", 'zh-TW': "呼叫樹", en: "Tree" },
  "b.c04.lane.inj": { 'zh-CN': "输入与暗装注入", 'zh-TW': "輸入與暗裝注入", en: "Input & Injection" },
  "b.c04.lane.injM": { 'zh-CN': "输入注入", 'zh-TW': "輸入注入", en: "Injection" },
  "b.c04.lane.injS": { 'zh-CN': "注入", 'zh-TW': "注入", en: "Inject" },
  "b.c04.lane.model": { 'zh-CN': "模型思考与输出", 'zh-TW': "模型思考與輸出", en: "Model Think & Output" },
  "b.c04.lane.modelM": { 'zh-CN': "模型输出", 'zh-TW': "模型輸出", en: "Model" },
  "b.c04.lane.modelS": { 'zh-CN': "模型", 'zh-TW': "模型", en: "Model" },
  "b.c04.lane.tool": { 'zh-CN': "工具与安全审查", 'zh-TW': "工具與安全審查", en: "Tools & Safety Check" },
  "b.c04.lane.toolM": { 'zh-CN': "工具审查", 'zh-TW': "工具審查", en: "Tools" },
  "b.c04.lane.toolS": { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tool" },
  "b.c04.lane.sub": { 'zh-CN': "子代理与后台任务", 'zh-TW': "子代理與背景任務", en: "Subagents & Background" },
  "b.c04.lane.subM": { 'zh-CN': "子代理", 'zh-TW': "子代理", en: "Subagent" },
  "b.c04.lane.subS": { 'zh-CN': "子代理", 'zh-TW': "子代理", en: "Sub" },
  "b.c04.layer.1": { 'zh-CN': "钩子与暗装注入", 'zh-TW': "鉤子與暗裝注入", en: "Hooks & Injection" },
  "b.c04.layer.1s": { 'zh-CN': "注入", 'zh-TW': "注入", en: "Inject" },
  "b.c04.layer.2": { 'zh-CN': "装填上下文与首包", 'zh-TW': "裝填上下文與首包", en: "Context Upload & TTFT" },
  "b.c04.layer.2s": { 'zh-CN': "首包", 'zh-TW': "首包", en: "TTFT" },
  "b.c04.layer.3": { 'zh-CN': "原生思考流", 'zh-TW': "原生思考流", en: "Thinking Stream" },
  "b.c04.layer.3s": { 'zh-CN': "思考", 'zh-TW': "思考", en: "Think" },
  "b.c04.layer.4": { 'zh-CN': "正文流与工具决策", 'zh-TW': "正文流與工具決策", en: "Text & Tool Call" },
  "b.c04.layer.4s": { 'zh-CN': "正文", 'zh-TW': "正文", en: "Text" },
  "b.c04.layer.5": { 'zh-CN': "PreToolUse 安全审查", 'zh-TW': "PreToolUse 安全審查", en: "PreToolUse Safety" },
  "b.c04.layer.5s": { 'zh-CN': "审查", 'zh-TW': "審查", en: "Review" },
  "b.c04.layer.6": { 'zh-CN': "工具执行与回包", 'zh-TW': "工具執行與回包", en: "Tool Execution" },
  "b.c04.layer.6s": { 'zh-CN': "执行", 'zh-TW': "執行", en: "Exec" },
  "b.c04.layer.7": { 'zh-CN': "子代理与后台任务", 'zh-TW': "子代理與背景任務", en: "Subagent & Background" },
  "b.c04.layer.7s": { 'zh-CN': "子代理", 'zh-TW': "子代理", en: "Sub" },
  "b.c04.kind.hook": { 'zh-CN': "钩子注入", 'zh-TW': "鉤子注入", en: "Hook Inject" },
  "b.c04.kind.rule": { 'zh-CN': "规则暗装", 'zh-TW': "規則暗裝", en: "Rule Inject" },
  "b.c04.kind.skill": { 'zh-CN': "Skill 暗装", 'zh-TW': "Skill 暗裝", en: "Skill Inject" },
  "b.c04.kind.mem": { 'zh-CN': "记忆读取", 'zh-TW': "記憶讀取", en: "Memory Read" },
  "b.c04.kind.backoff": { 'zh-CN': "限流退避", 'zh-TW': "限流退避", en: "Rate Backoff" },
  "b.c04.kind.ttft": { 'zh-CN': "TTFT 首包等待", 'zh-TW': "TTFT 首包等待", en: "TTFT Wait" },
  "b.c04.kind.think": { 'zh-CN': "原生思考流", 'zh-TW': "原生思考流", en: "Thinking" },
  "b.c04.kind.text": { 'zh-CN': "正文流", 'zh-TW': "正文流", en: "Text Stream" },
  "b.c04.kind.safeL": { 'zh-CN': "本地白名单审查", 'zh-TW': "本地白名單審查", en: "Local Allowlist" },
  "b.c04.kind.safeC": { 'zh-CN': "云端串行审查", 'zh-TW': "雲端串列審查", en: "Cloud Review" },
  "b.c04.kind.exec": { 'zh-CN': "工具执行", 'zh-TW': "工具執行", en: "Tool Exec" },
  "b.c04.kind.sub": { 'zh-CN': "子代理", 'zh-TW': "子代理", en: "Subagent" },
  "b.c04.kind.bg": { 'zh-CN': "后台任务", 'zh-TW': "背景任務", en: "Background" },
  "b.c04.idle": { 'zh-CN': "空闲 · 等待首条提示词", 'zh-TW': "閒置 · 等待首條提示詞", en: "Idle · Waiting for prompt" },
  "b.c04.turnN": { 'zh-CN': "第 {n} 轮", 'zh-TW': "第 {n} 輪", en: "Turn {n}" },
  "b.c04.segsCount": { 'zh-CN': "{n} 段", 'zh-TW': "{n} 段", en: "{n} segs" },
  "b.c04.callsCount": { 'zh-CN': "{n} 次模型调用", 'zh-TW': "{n} 次模型呼叫", en: "{n} model calls" },
  "b.c04.stall": { 'zh-CN': "卡点", 'zh-TW': "卡點", en: "Stall" },
  "b.c04.emptyTitle": { 'zh-CN': "新会话还没有执行记录", 'zh-TW': "新工作階段尚未有執行紀錄", en: "No execution trace yet" },
  "b.c04.emptyDesc": { 'zh-CN': "发送首条提示词后，这里按毫秒绘制钩子注入、首包等待、思考与正文流、安全审查和工具执行四条泳道.", 'zh-TW': "送出首條提示詞後，此處會以毫秒繪製注入、首包等待、思考與正文流、安全審查與工具執行四條泳道.", en: "Send a prompt to plot millisecond lanes for injections, TTFT, thinking/output, safety review, and tools." },
  "b.c04.ledgerTitle": { 'zh-CN': "步骤原子流水", 'zh-TW': "步驟原子流水", en: "Atomic Step Ledger" },
  "b.c04.drawerTitle": { 'zh-CN': "内核解剖", 'zh-TW': "核心解剖", en: "Kernel Anatomy" },
  "b.c04.searchPh": { 'zh-CN': "搜索步骤 / 工具", 'zh-TW': "搜尋步驟 / 工具", en: "Filter step / tool" },
  "b.c04.col.seg": { 'zh-CN': "段", 'zh-TW': "段", en: "Seg" },
  "b.c04.col.start": { 'zh-CN': "起始", 'zh-TW': "起始", en: "Start" },
  "b.c04.col.layer": { 'zh-CN': "层", 'zh-TW': "層", en: "Layer" },
  "b.c04.col.step": { 'zh-CN': "步骤", 'zh-TW': "步驟", en: "Step" },
  "b.c04.col.dur": { 'zh-CN': "耗时", 'zh-TW': "耗時", en: "Dur" },
  "b.c04.col.vol": { 'zh-CN': "体积", 'zh-TW': "體積", en: "Size" },
  "b.c04.phaseSplit": { 'zh-CN': "阶段耗时拆分", 'zh-TW': "階段耗時拆分", en: "Phase Breakdown" },
  "b.c04.protoVol": { 'zh-CN': "协议与体积", 'zh-TW': "協議與體積", en: "Protocol & Volume" },
  "b.c04.stallAttr": { 'zh-CN': "卡顿归因", 'zh-TW': "卡頓歸因", en: "Bottleneck Attribution" },
  "b.c04.noMatch": { 'zh-CN': "没有匹配的执行段", 'zh-TW': "沒有符合的執行段", en: "No matching segments" },
  "b.c04.noSeg": { 'zh-CN': "暂无执行段", 'zh-TW': "暫無執行段", en: "No segments" },
  "b.c04.untriggered": { 'zh-CN': "本轮未触发", 'zh-TW': "本輪未觸發", en: "Not triggered" },
  "b.c04.now": { 'zh-CN': "现在", 'zh-TW': "現在", en: "Now" },
  "b.c04.parallel": { 'zh-CN': "并行", 'zh-TW': "平行", en: "Par" },
  "b.c04.running": { 'zh-CN': "运行中", 'zh-TW': "執行中", en: "Running" },
  "b.c04.slow": { 'zh-CN': "慢", 'zh-TW': "慢", en: "Slow" },
  "b.c05.title": { 'zh-CN': "Token 与费用", 'zh-TW': "Token 與費用", en: "Tokens & Cost" },
  "b.c05.reqUnit": { 'zh-CN': "次请求", 'zh-TW': "次請求", en: "reqs" },
  "b.c05.reqUnitShort": { 'zh-CN': "次", 'zh-TW': "次", en: "reqs" },
  "b.c05.unpriced": { 'zh-CN': "未定价", 'zh-TW': "未定價", en: "Unpriced" },
  "b.c05.cacheSave": { 'zh-CN': "缓存省", 'zh-TW': "快取省", en: "Cache saved" },
  "b.c05.rewriteBadge": { 'zh-CN': "缓存重写 {m}×", 'zh-TW': "快取重寫 {m}×", en: "Rewrite {m}×" },
  "b.c05.view.comp": { 'zh-CN': "构成拆解", 'zh-TW': "構成拆解", en: "Breakdown" },
  "b.c05.view.compShort": { 'zh-CN': "构成", 'zh-TW': "構成", en: "Dims" },
  "b.c05.view.model": { 'zh-CN': "模型对比", 'zh-TW': "模型對比", en: "Models" },
  "b.c05.view.modelShort": { 'zh-CN': "模型", 'zh-TW': "模型", en: "Model" },
  "b.c05.dim.fresh": { 'zh-CN': "新增输入", 'zh-TW': "新增輸入", en: "Fresh Input" },
  "b.c05.dim.freshS": { 'zh-CN': "新增", 'zh-TW': "新增", en: "Fresh" },
  "b.c05.dim.cache_write": { 'zh-CN': "缓存写入", 'zh-TW': "快取寫入", en: "Cache Write" },
  "b.c05.dim.cache_writeS": { 'zh-CN': "写缓存", 'zh-TW': "寫快取", en: "Write" },
  "b.c05.dim.cache": { 'zh-CN': "缓存读取", 'zh-TW': "快取讀取", en: "Cache Read" },
  "b.c05.dim.cacheS": { 'zh-CN': "读缓存", 'zh-TW': "讀快取", en: "Cache" },
  "b.c05.dim.out": { 'zh-CN': "常规输出", 'zh-TW': "常規輸出", en: "Output" },
  "b.c05.dim.outS": { 'zh-CN': "输出", 'zh-TW': "輸出", en: "Out" },
  "b.c05.dim.thinking": { 'zh-CN': "思考推理", 'zh-TW': "思考推理", en: "Thinking" },
  "b.c05.dim.thinkingS": { 'zh-CN': "思考", 'zh-TW': "思考", en: "Think" },
  "b.c05.tbl.tokTitle": { 'zh-CN': "五维账单拆解", 'zh-TW': "五維帳單拆解", en: "5-Dim Token Breakdown" },
  "b.c05.tbl.modelTitle": { 'zh-CN': "模型用量与缓存命中", 'zh-TW': "模型用量與快取命中", en: "Model Routing & Cache" },
  "b.c05.tbl.topTitle": { 'zh-CN': "高消耗请求排行", 'zh-TW': "高消耗請求排行", en: "Top Cost Requests" },
  "b.c05.col.cat": { 'zh-CN': "类别", 'zh-TW': "類別", en: "Category" },
  "b.c05.col.tok": { 'zh-CN': "Token", 'zh-TW': "Token", en: "Tokens" },
  "b.c05.col.pct": { 'zh-CN': "占比", 'zh-TW': "占比", en: "Share" },
  "b.c05.col.rate": { 'zh-CN': "$/M", 'zh-TW': "$/M", en: "$/M" },
  "b.c05.col.cost": { 'zh-CN': "费用", 'zh-TW': "費用", en: "Cost" },
  "b.c05.col.model": { 'zh-CN': "模型", 'zh-TW': "模型", en: "Model" },
  "b.c05.col.reqs": { 'zh-CN': "请求", 'zh-TW': "請求", en: "Reqs" },
  "b.c05.col.hit": { 'zh-CN': "命中率", 'zh-TW': "命中率", en: "Hit %" },
  "b.c05.col.reqCost": { 'zh-CN': "单次费用", 'zh-TW': "單次費用", en: "Req Cost" },
  "b.c05.col.dimCost": { 'zh-CN': "该维费用", 'zh-TW': "該維費用", en: "Dim Cost" },
  "b.c05.emptyTitle": { 'zh-CN': "本会话还没有请求记录", 'zh-TW': "本工作階段尚無請求紀錄", en: "No requests recorded yet" },
  "b.c05.emptyDesc": { 'zh-CN': "发起首轮对话后，这里会自动展示逐次请求五维 Token 与估算费用.", 'zh-TW': "發起首輪對話後，此處會自動顯示逐次請求五維 Token 與估算費用.", en: "Start a turn to see per-request 5-dim token bars and estimated cost." },
  "b.c05.noTokRows": { 'zh-CN': "本会话还没有请求 · 暂无 Token 账单", 'zh-TW': "本工作階段尚無請求 · 暫無 Token 帳單", en: "No requests yet" },
  "b.c05.noModelRows": { 'zh-CN': "暂无模型用量", 'zh-TW': "暫無模型用量", en: "No model usage" },
  "b.c05.noModelMatch": { 'zh-CN': "当前筛选下没有该模型的请求", 'zh-TW': "目前篩選下沒有該模型的請求", en: "No requests for selected model" },
  "b.c05.noTopRows": { 'zh-CN': "当前作用范围内没有请求", 'zh-TW': "目前作用範圍內沒有請求", en: "No requests in current scope" },
  "b.c05.lowHit": { 'zh-CN': "低命中", 'zh-TW': "低命中", en: "Low hit" },
  "b.c06.title": { 'zh-CN': "耗时与速度", 'zh-TW': "耗時與速度", en: "Timing & Speed" },
  "b.c06.tab.p": { 'zh-CN': "阶段", 'zh-TW': "階段", en: "Phase" },
  "b.c06.tab.tool": { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tools" },
  "b.c06.tab.hist": { 'zh-CN': "请求", 'zh-TW': "請求", en: "Reqs" },
  "b.c06.ph.ttft": { 'zh-CN': "首字延迟", 'zh-TW': "首字延遲", en: "TTFT" },
  "b.c06.ph.ttftFull": { 'zh-CN': "首字等待 TTFT", 'zh-TW': "首字等待 TTFT", en: "TTFT Wait" },
  "b.c06.ph.ttftShort": { 'zh-CN': "首字", 'zh-TW': "首字", en: "TTFT" },
  "b.c06.ph.out": { 'zh-CN': "模型生成", 'zh-TW': "模型生成", en: "Generation" },
  "b.c06.ph.outFull": { 'zh-CN': "正文与思考生成", 'zh-TW': "正文與思考生成", en: "Text & Think Gen" },
  "b.c06.ph.outShort": { 'zh-CN': "生成", 'zh-TW': "生成", en: "Gen" },
  "b.c06.ph.tool": { 'zh-CN': "工具执行", 'zh-TW': "工具執行", en: "Tool Exec" },
  "b.c06.ph.toolShort": { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tool" },
  "b.c06.slowTtft": { 'zh-CN': "慢首字", 'zh-TW': "慢首字", en: "Slow TTFT" },
  "b.c06.allStack": { 'zh-CN': "全部堆叠", 'zh-TW': "全部堆疊", en: "All Phases" },
  "b.c06.wfTitle": { 'zh-CN': "逐请求三阶段耗时", 'zh-TW': "逐請求三階段耗時", en: "3-Phase Request Waterfall" },
  "b.c06.wfSoloTitle": { 'zh-CN': "{ph}单维耗时", 'zh-TW': "{ph}單維耗時", en: "{ph} Solo Duration" },
  "b.c06.distTitle": { 'zh-CN': "首字延迟分布", 'zh-TW': "首字延遲分佈", en: "TTFT Distribution" },
  "b.c06.distSub": { 'zh-CN': "TTFT 14 桶", 'zh-TW': "TTFT 14 桶", en: "14 Bins" },
  "b.c06.speedTitle": { 'zh-CN': "生成速度", 'zh-TW': "生成速度", en: "Output Speed" },
  "b.c06.speedSub": { 'zh-CN': "tok/s 趋势", 'zh-TW': "tok/s 趨勢", en: "tok/s Trend" },
  "b.c06.noSample": { 'zh-CN': "暂无耗时样本", 'zh-TW': "暫無耗時樣本", en: "No timing samples" },
  "b.c06.emptyTitle": { 'zh-CN': "暂无请求耗时", 'zh-TW': "暫無請求耗時", en: "No timing data" },
  "b.c06.emptyDesc": { 'zh-CN': "发送首个请求后在此显示三阶段耗时瀑布", 'zh-TW': "送出首個請求後在此顯示三階段耗時瀑布", en: "Send a request to see the 3-phase timing waterfall" },
  "b.c06.toolAggTitle": { 'zh-CN': "工具耗时聚合", 'zh-TW': "工具耗時聚合", en: "Tool Latency Breakdown" },
  "b.c06.reqDetailTitle": { 'zh-CN': "请求耗时明细", 'zh-TW': "請求耗時明細", en: "Request Latency Detail" },
  "b.c06.col.phase": { 'zh-CN': "阶段", 'zh-TW': "階段", en: "Phase" },
  "b.c06.col.avg": { 'zh-CN': "均值", 'zh-TW': "均值", en: "Avg" },
  "b.c06.col.p50": { 'zh-CN': "P50", 'zh-TW': "P50", en: "P50" },
  "b.c06.col.p95": { 'zh-CN': "P95", 'zh-TW': "P95", en: "P95" },
  "b.c06.col.max": { 'zh-CN': "峰值", 'zh-TW': "峰值", en: "Max" },
  "b.c06.col.speed": { 'zh-CN': "速度", 'zh-TW': "速度", en: "Speed" },
  "b.c06.col.min": { 'zh-CN': "最低", 'zh-TW': "最低", en: "Min" },
  "b.c06.col.tool": { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tool" },
  "b.c06.col.count": { 'zh-CN': "次数", 'zh-TW': "次數", en: "Calls" },
  "b.c06.col.total": { 'zh-CN': "总耗时", 'zh-TW': "總耗時", en: "Total" },
  "b.c06.col.mean": { 'zh-CN': "均耗时", 'zh-TW': "均耗時", en: "Avg" },
  "b.c06.col.longest": { 'zh-CN': "最长", 'zh-TW': "最長", en: "Max" },
  "b.c06.col.dur": { 'zh-CN': "总耗时", 'zh-TW': "總耗時", en: "Total" },
  "b.c06.col.tpsWide": { 'zh-CN': "速度 tok/s", 'zh-TW': "速度 tok/s", en: "Speed tok/s" },
  "b.c06.noTools": { 'zh-CN': "暂无工具调用", 'zh-TW': "暫無工具呼叫", en: "No tool calls" },
  "b.c06.noReqs": { 'zh-CN': "暂无请求", 'zh-TW': "暫無請求", en: "No requests" },
  "b.c06.lv0": { 'zh-CN': "高速", 'zh-TW': "高速", en: "Fast" },
  "b.c06.lv1": { 'zh-CN': "常速", 'zh-TW': "常速", en: "Normal" },
  "b.c06.lv2": { 'zh-CN': "偏慢", 'zh-TW': "偏慢", en: "Slow" },
  "b.c06.lv3": { 'zh-CN': "掉速", 'zh-TW': "掉速", en: "Drop" },
  "b.c08.title": { 'zh-CN': "上下文事件", 'zh-TW': "上下文事件", en: "Context Events" },
  "b.c08.axisAuto": { 'zh-CN': "自适应", 'zh-TW': "自適應", en: "Auto" },
  "b.c08.axisFull": { 'zh-CN': "全量轴", 'zh-TW': "全量軸", en: "Full Axis" },
  "b.c08.axis97": { 'zh-CN': "97%", 'zh-TW': "97%", en: "97%" },
  "b.c08.evUnit": { 'zh-CN': "事件", 'zh-TW': "事件", en: "events" },
  "b.c08.compactUnit": { 'zh-CN': "压缩", 'zh-TW': "壓縮", en: "compact" },
  "b.c08.short.0": { 'zh-CN': "压缩", 'zh-TW': "壓縮", en: "Compact" },
  "b.c08.short.1": { 'zh-CN': "暗装注入", 'zh-TW': "暗裝注入", en: "Inject" },
  "b.c08.short.2": { 'zh-CN': "断缓", 'zh-TW': "斷緩", en: "Break" },
  "b.c08.short.3": { 'zh-CN': "重试", 'zh-TW': "重試", en: "Retry" },
  "b.c08.short.4": { 'zh-CN': "裁剪", 'zh-TW': "裁剪", en: "Trim" },
  "b.c08.short.5": { 'zh-CN': "错误", 'zh-TW': "錯誤", en: "Error" },
  "b.c08.short.6": { 'zh-CN': "切换模型", 'zh-TW': "切換模型", en: "Switch" },
  "b.c08.short.7": { 'zh-CN': "其他", 'zh-TW': "其他", en: "Other" },
  "b.c08.cat.0": { 'zh-CN': "上下文压缩", 'zh-TW': "上下文壓縮", en: "Context Compaction" },
  "b.c08.cat.1": { 'zh-CN': "暗装与技能注入", 'zh-TW': "暗裝與技能注入", en: "Implicit & Skill Injection" },
  "b.c08.cat.2": { 'zh-CN': "前缀断缓重读", 'zh-TW': "前綴斷緩重讀", en: "Prefix Cache Break" },
  "b.c08.cat.3": { 'zh-CN': "限流退避重试", 'zh-TW': "限流退避重試", en: "Rate-Limit Retry" },
  "b.c08.cat.4": { 'zh-CN': "静默裁剪清理", 'zh-TW': "靜默裁剪清理", en: "Silent Pruning" },
  "b.c08.cat.5": { 'zh-CN': "工具或请求错误", 'zh-TW': "工具或請求錯誤", en: "Tool or Request Error" },
  "b.c08.cat.6": { 'zh-CN': "模型切换", 'zh-TW': "模型切換", en: "Model Switch" },
  "b.c08.cat.7": { 'zh-CN': "其他异动", 'zh-TW': "其他異動", en: "Other Anomaly" },
  "b.c08.adv.0": { 'zh-CN': "检查长工具输出和历史对话", 'zh-TW': "檢查長工具輸出與歷史對話", en: "Inspect large tool outputs & long history" },
  "b.c08.adv.1": { 'zh-CN': "检查 Skill 是否按需加载", 'zh-TW': "檢查 Skill 是否按需載入", en: "Verify on-demand Skill loading" },
  "b.c08.adv.2": { 'zh-CN': "检查中途切换模型或 TTL 过期", 'zh-TW': "檢查中途切換模型或 TTL 過期", en: "Check mid-session model switch or TTL expiry" },
  "b.c08.adv.3": { 'zh-CN': "检查限流与重试间隔", 'zh-TW': "檢查限流與重試間隔", en: "Check rate limits and backoff intervals" },
  "b.c08.adv.4": { 'zh-CN': "检查被裁剪的历史工具结果", 'zh-TW': "檢查被裁剪的歷史工具結果", en: "Inspect pruned tool outputs" },
  "b.c08.adv.5": { 'zh-CN': "检查请求错误和重试记录", 'zh-TW': "檢查請求錯誤與重試紀錄", en: "Inspect request error & retry logs" },
  "b.c08.adv.6": { 'zh-CN': "对照切换前后的请求记录", 'zh-TW': "對照切換前後的請求紀錄", en: "Compare requests before/after switch" },
  "b.c08.adv.7": { 'zh-CN': "对照相邻步骤和请求记录", 'zh-TW': "對照相鄰步驟與請求紀錄", en: "Compare adjacent steps and requests" },
  "b.c08.streamTitle": { 'zh-CN': "事件时间流", 'zh-TW': "事件時間流", en: "Event Timeline" },
  "b.c08.diagTitle": { 'zh-CN': "类型影响与诊断", 'zh-TW': "類型影響與診斷", en: "Category Impact & Diagnostics" },
  "b.c08.clickLoc": { 'zh-CN': "点击事件定位", 'zh-TW': "點擊事件定位", en: "Click to locate" },
  "b.c08.clickCat": { 'zh-CN': "点击类别筛选", 'zh-TW': "點擊類別篩選", en: "Click to filter" },
  "b.c08.col.step": { 'zh-CN': "步骤", 'zh-TW': "步驟", en: "Step" },
  "b.c08.col.req": { 'zh-CN': "请求", 'zh-TW': "請求", en: "Req" },
  "b.c08.col.time": { 'zh-CN': "时刻", 'zh-TW': "時刻", en: "Time" },
  "b.c08.col.summary": { 'zh-CN': "事件摘要", 'zh-TW': "事件摘要", en: "Summary" },
  "b.c08.col.delta": { 'zh-CN': "Token 变化", 'zh-TW': "Token 變化", en: "Delta" },
  "b.c08.col.cat": { 'zh-CN': "事件类别", 'zh-TW': "事件類別", en: "Category" },
  "b.c08.col.count": { 'zh-CN': "次数", 'zh-TW': "次數", en: "Count" },
  "b.c08.col.impact": { 'zh-CN': "累计影响", 'zh-TW': "累計影響", en: "Impact" },
  "b.c08.col.diag": { 'zh-CN': "根因诊断建议", 'zh-TW': "根因診斷建議", en: "Diagnostic Hint" },
  "b.c08.levelLabel": { 'zh-CN': "上下文水位", 'zh-TW': "上下文水位", en: "Context Level" },
  "b.c08.compactLine": { 'zh-CN': "自动压缩线 · 97%", 'zh-TW': "自動壓縮線 · 97%", en: "Auto-Compact · 97%" },
  "b.c08.calmSummary": { 'zh-CN': "基线稳定 · 0 次异动", 'zh-TW': "基線穩定 · 0 次異動", en: "Stable Baseline · 0 Events" },
  "b.c08.waitFirst": { 'zh-CN': "等待首次请求 · 上下文脉冲轨就绪", 'zh-TW': "等待首次請求 · 上下文脈衝軌就緒", en: "Waiting for first request · Pulse rail ready" },
  "b.c08.noDiag": { 'zh-CN': "当前上下文运行稳定，暂无异常诊断项", 'zh-TW': "目前上下文運行穩定，暫無異常診斷項", en: "Context is stable with no anomalies" },
  "b.c08.noData": { 'zh-CN': "暂无会话数据", 'zh-TW': "暫無工作階段資料", en: "No session data yet" },
  "b.c08.noRangeEv": { 'zh-CN': "区间内无事件", 'zh-TW': "區間內無事件", en: "No events in range" },
  "b.c08.noEvents": { 'zh-CN': "当前会话运行平稳 · 暂无断缓或压缩事件", 'zh-TW': "目前工作階段運行平穩 · 暫無斷緩或壓縮事件", en: "Steady baseline · No cache breaks or compactions" },
  "b.c08.release": { 'zh-CN': "释放 ", 'zh-TW': "釋放 ", en: "Freed " },
  "b.c08.reread": { 'zh-CN': "重读 ", 'zh-TW': "重讀 ", en: "Reread " },
  "c07.title": { 'zh-CN': "上下文解剖", 'zh-TW': "上下文解剖", en: "Context Inspector" },
  "c07.base": { 'zh-CN': "底座", 'zh-TW': "底座", en: "Base" },
  "c07.netSession": { 'zh-CN': "净会话", 'zh-TW': "淨會話", en: "Net Session" },
  "c07.heavyBadge": { 'zh-CN': "底座偏重 {pct}%", 'zh-TW': "底座偏重 {pct}%", en: "Heavy Base {pct}%" },
  "c07.heavyShort": { 'zh-CN': "偏重 {pct}%", 'zh-TW': "偏重 {pct}%", en: "Base {pct}%" },
  "c07.viz.flame": { 'zh-CN': "分段条", 'zh-TW': "分段條", en: "Bars" },
  "c07.viz.treemap": { 'zh-CN': "空间格", 'zh-TW': "空間格", en: "Treemap" },
  "c07.viz.bars": { 'zh-CN': "分类榜", 'zh-TW': "分類榜", en: "Ranked" },
  "c07.viz.sankey": { 'zh-CN': "流向图", 'zh-TW': "流向圖", en: "Flow" },
  "c07.viz.radial": { 'zh-CN': "占比环", 'zh-TW': "佔比環", en: "Ring" },
  "c07.cat.system": { 'zh-CN': "系统提示", 'zh-TW': "系統提示", en: "System Prompt" },
  "c07.cat.tools": { 'zh-CN': "工具定义", 'zh-TW': "工具定義", en: "Tool Schemas" },
  "c07.cat.rules": { 'zh-CN': "规则与记忆", 'zh-TW': "規則與記憶", en: "Rules & Memory" },
  "c07.cat.skills": { 'zh-CN': "技能注入", 'zh-TW': "技能注入", en: "Skills" },
  "c07.cat.dialogue": { 'zh-CN': "对话往来", 'zh-TW': "對話往來", en: "Dialogue" },
  "c07.cat.toolResults": { 'zh-CN': "工具回包", 'zh-TW': "工具回包", en: "Tool Output" },
  "c07.cat.files": { 'zh-CN': "读取文件", 'zh-TW': "讀取檔案", en: "Files Read" },
  "c07.cat.thinking": { 'zh-CN': "思考推理", 'zh-TW': "思考推理", en: "Thinking" },
  "c07.catShort.system": { 'zh-CN': "系统", 'zh-TW': "系統", en: "Sys" },
  "c07.catShort.tools": { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tools" },
  "c07.catShort.rules": { 'zh-CN': "规则", 'zh-TW': "規則", en: "Rules" },
  "c07.catShort.skills": { 'zh-CN': "技能", 'zh-TW': "技能", en: "Skills" },
  "c07.catShort.dialogue": { 'zh-CN': "对话", 'zh-TW': "對話", en: "Chat" },
  "c07.catShort.toolResults": { 'zh-CN': "回包", 'zh-TW': "回包", en: "Output" },
  "c07.catShort.files": { 'zh-CN': "文件", 'zh-TW': "檔案", en: "Files" },
  "c07.catShort.thinking": { 'zh-CN': "思考", 'zh-TW': "思考", en: "Think" },
  "c07.resident": { 'zh-CN': "常驻底座", 'zh-TW': "常駐底座", en: "Resident Base" },
  "c07.dynamic": { 'zh-CN': "动态会话", 'zh-TW': "動態會話", en: "Dynamic Session" },
  "c07.dynamicGrow": { 'zh-CN': "动态增长", 'zh-TW': "動態增長", en: "Dynamic Growth" },
  "c07.freeSpace": { 'zh-CN': "剩余可用", 'zh-TW': "剩餘可用", en: "Available" },
  "c07.toCompact": { 'zh-CN': "距压缩线", 'zh-TW': "距壓縮線", en: "To Compact" },
  "c07.compactLine": { 'zh-CN': "压缩线 (97%)", 'zh-TW': "壓縮線 (97%)", en: "Compact (97%)" },
  "c07.used": { 'zh-CN': "已用", 'zh-TW': "已用", en: "Used" },
  "c07.allContext": { 'zh-CN': "全部上下文", 'zh-TW': "全部上下文", en: "All Context" },
  "c07.upLevel": { 'zh-CN': "返回上一级", 'zh-TW': "返回上一層", en: "Up One Level" },
  "c07.otherBucket": { 'zh-CN': "其余{cat} (+{n})", 'zh-TW': "其餘{cat} (+{n})", en: "Other {cat} (+{n})" },
  "c07.tbl.cat": { 'zh-CN': "8 分类汇总", 'zh-TW': "8 分類彙總", en: "Category Summary" },
  "c07.tbl.growth": { 'zh-CN': "增长来源排行", 'zh-TW': "增長來源排行", en: "Growth Sources" },
  "c07.tbl.inj": { 'zh-CN': "受控注入项", 'zh-TW': "受控注入項", en: "Injected Items" },
  "c07.col.cat": { 'zh-CN': "类别", 'zh-TW': "類別", en: "Category" },
  "c07.col.tok": { 'zh-CN': "Token", 'zh-TW': "Token", en: "Tokens" },
  "c07.col.pct": { 'zh-CN': "占比", 'zh-TW': "佔比", en: "Share" },
  "c07.col.attr": { 'zh-CN': "属性", 'zh-TW': "屬性", en: "Type" },
  "c07.col.step": { 'zh-CN': "步骤", 'zh-TW': "步驟", en: "Step" },
  "c07.col.req": { 'zh-CN': "请求", 'zh-TW': "請求", en: "Req" },
  "c07.col.src": { 'zh-CN': "来源 / 操作", 'zh-TW': "來源 / 操作", en: "Source / Op" },
  "c07.col.net": { 'zh-CN': "净增", 'zh-TW': "淨增", en: "Delta" },
  "c07.col.scope": { 'zh-CN': "作用域", 'zh-TW': "作用域", en: "Scope" },
  "c07.col.injName": { 'zh-CN': "注入项名称", 'zh-TW': "注入項名稱", en: "Injected Item" },
  "c07.empty": { 'zh-CN': "暂无上下文占用数据", 'zh-TW': "暫無上下文佔用資料", en: "No context usage data yet" },
  "c07.copy": { 'zh-CN': "复制", 'zh-TW': "複製", en: "Copy" },
  "c07.copied": { 'zh-CN': "已复制", 'zh-TW': "已複製", en: "Copied" },
  "c07.readonlyNote": { 'zh-CN': "只读纯文本 · 零本地路径泄露", 'zh-TW': "唯讀純文字 · 零本機路徑洩漏", en: "Read-only plain text · No local path leak" },
  "c07.hint.treemap": { 'zh-CN': "点击任意空间格逐级下钻细分 · 右键或 Esc 返回上一级", 'zh-TW': "點擊任意空間格逐級下鑽細分 · 右鍵或 Esc 返回上一層", en: "Click tile to drill down · Right-click or Esc to go up" },
  "c07.foot.treemap": { 'zh-CN': "嵌套空间格 · 单击分类框下钻条目 · 拖拽 2D 选框批量汇总", 'zh-TW': "巢狀空間格 · 單擊分類框下鑽條目 · 拖曳 2D 選框批次彙總", en: "Nested treemap · Click category to drill down · Drag 2D box to sum" },
  "c09.title": { 'zh-CN': "文件雷达", 'zh-TW': "檔案雷達", en: "File Radar" },
  "c09.viz.tree": { 'zh-CN': "目录树", 'zh-TW': "目錄樹", en: "Tree" },
  "c09.viz.treemap": { 'zh-CN': "文件版图", 'zh-TW': "檔案版圖", en: "Map" },
  "c09.viz.bars": { 'zh-CN': "热度条", 'zh-TW': "熱度條", en: "Hotspots" },
  "c09.viz.matrix": { 'zh-CN': "时序矩阵", 'zh-TW': "時序矩陣", en: "Matrix" },
  "c09.dim.all": { 'zh-CN': "全部维度", 'zh-TW': "全部維度", en: "All" },
  "c09.dim.write": { 'zh-CN': "写入", 'zh-TW': "寫入", en: "Writes" },
  "c09.dim.read": { 'zh-CN': "读取", 'zh-TW': "讀取", en: "Reads" },
  "c09.dim.added": { 'zh-CN': "新增行", 'zh-TW': "新增行", en: "Added" },
  "c09.dim.removed": { 'zh-CN': "删除行", 'zh-TW': "刪除行", en: "Removed" },
  "c09.allTested": { 'zh-CN': "已全测 · {n} 文件", 'zh-TW': "已全測 · {n} 檔案", en: "All Tested · {n}" },
  "c09.untestedSummary": { 'zh-CN': "{u} 未测 · {n} 文件", 'zh-TW': "{u} 未測 · {n} 檔案", en: "{u} Untested · {n}" },
  "c09.failedSummary": { 'zh-CN': "{u} 未测 · {f} 失败 · {n} 文件", 'zh-TW': "{u} 未測 · {f} 失敗 · {n} 檔案", en: "{u} Untested · {f} Failed · {n}" },
  "c09.status.tested_ok": { 'zh-CN': "已测通过", 'zh-TW': "已測通過", en: "Tested OK" },
  "c09.status.untested": { 'zh-CN': "未跑测试", 'zh-TW': "未跑測試", en: "Untested" },
  "c09.status.tested_fail": { 'zh-CN': "测试失败", 'zh-TW': "測試失敗", en: "Test Failed" },
  "c09.status.read_only": { 'zh-CN': "只读参考", 'zh-TW': "唯讀參考", en: "Read-only" },
  "c09.tbl.changed": { 'zh-CN': "文件活动与测试闭环", 'zh-TW': "檔案活動與測試閉環", en: "File Activity & Tests" },
  "c09.tbl.reads": { 'zh-CN': "读取与检索行级流水", 'zh-TW': "讀取與檢索行級流水", en: "Read & Search Log" },
  "c09.empty": { 'zh-CN': "本会话暂无触达本地文件", 'zh-TW': "本會話暫無觸達本機檔案", en: "No local files touched in this session" },
  "c09.foldAll": { 'zh-CN': "折叠全部", 'zh-TW': "摺疊全部", en: "Collapse All" },
  "c09.expandAll": { 'zh-CN': "展开全部", 'zh-TW': "展開全部", en: "Expand All" },
  "c09.sortActivity": { 'zh-CN': "按活跃", 'zh-TW': "按活躍", en: "Activity" },
  "c09.sortChurn": { 'zh-CN': "按改动", 'zh-TW': "按改動", en: "Churn" },
  "c10.title": { 'zh-CN': "命令审计", 'zh-TW': "命令審計", en: "Command Audit" },
  "c10.viz.gantt": { 'zh-CN': "甘特轴", 'zh-TW': "甘特軸", en: "Gantt" },
  "c10.viz.stream": { 'zh-CN': "终端流", 'zh-TW': "終端流", en: "Stream" },
  "c10.viz.butterfly": { 'zh-CN': "双翼条", 'zh-TW': "雙翼條", en: "Wings" },
  "c10.viz.treemap": { 'zh-CN': "分类格", 'zh-TW': "分類格", en: "Groups" },
  "c10.viz.bars": { 'zh-CN': "脉冲柱", 'zh-TW': "脈衝柱", en: "Pulse" },
  "c10.dim.exec": { 'zh-CN': "执行", 'zh-TW': "執行", en: "Exec" },
  "c10.dim.review": { 'zh-CN': "云端审查", 'zh-TW': "雲端審查", en: "Review" },
  "c10.dim.completed": { 'zh-CN': "完成", 'zh-TW': "完成", en: "OK" },
  "c10.dim.failed": { 'zh-CN': "失败", 'zh-TW': "失敗", en: "Failed" },
  "c10.dim.background": { 'zh-CN': "守护", 'zh-TW': "守護", en: "Daemon" },
  "c10.dim.unknown": { 'zh-CN': "未知", 'zh-TW': "未知", en: "Unknown" },
  "c10.dim.all": { 'zh-CN': "全部堆叠", 'zh-TW': "全部堆疊", en: "Stacked" },
  "c10.tbl.recent": { 'zh-CN': "最近命令执行流水", 'zh-TW': "最近命令執行流水", en: "Recent Commands" },
  "c10.tbl.prog": { 'zh-CN': "程序首词聚合统计", 'zh-TW': "程式首詞聚合統計", en: "Program Stats" },
  "c10.tbl.fail": { 'zh-CN': "失败命令快速定位", 'zh-TW': "失敗命令快速定位", en: "Failed Commands" },
  "c10.empty": { 'zh-CN': "当前会话尚未执行任何终端命令", 'zh-TW': "目前會話尚未執行任何終端命令", en: "No commands executed in this session" },
  "c10.noFail": { 'zh-CN': "当前范围无失败命令", 'zh-TW': "目前範圍無失敗命令", en: "No failed commands in current scope" },
  "c12.title": { 'zh-CN': "技术信息与附件", 'zh-TW': "技術資訊與附件", en: "Tech & Attachments" },
  "c12.titleAlt": { 'zh-CN': "诊断与全局浓缩", 'zh-TW': "診斷與全域濃縮", en: "Diagnostics & Digest" },
  "c12.viz.classic": { 'zh-CN': "极简波形", 'zh-TW': "極簡波形", en: "Wave" },
  "c12.viz.digest": { 'zh-CN': "全局浓缩", 'zh-TW': "全域濃縮", en: "Digest" },
  "c12.viz.hybrid": { 'zh-CN': "浓缩+诊断", 'zh-TW': "濃縮+診斷", en: "Hybrid" },
  "c12.viz.pipeline": { 'zh-CN': "链路拓扑", 'zh-TW': "鏈路拓撲", en: "Pipeline" },
  "c12.viz.triage": { 'zh-CN': "瓶颈归因", 'zh-TW': "瓶頸歸因", en: "Triage" },
  "c12.pane.pipe": { 'zh-CN': "采集管线", 'zh-TW': "採集管線", en: "Collector Pipeline" },
  "c12.pane.fields": { 'zh-CN': "API 字段覆盖率", 'zh-TW': "API 欄位覆蓋率", en: "API Field Coverage" },
  "c12.pane.att": { 'zh-CN': "会话附件", 'zh-TW': "會話附件", en: "Attachments" },
  "c12.prec.exact": { 'zh-CN': "精确", 'zh-TW': "精確", en: "Exact" },
  "c12.prec.estimated": { 'zh-CN': "估算", 'zh-TW': "估算", en: "Est." },
  "c12.prec.missing": { 'zh-CN': "缺失", 'zh-TW': "缺失", en: "Missing" },
  "c12.readable": { 'zh-CN': "可读", 'zh-TW': "可讀", en: "Readable" },
  "c12.unreadable": { 'zh-CN': "不可读", 'zh-TW': "不可讀", en: "Unreadable" },
  "c12.expand": { 'zh-CN': "展开", 'zh-TW': "展開", en: "Expand" },
  "c12.collapse": { 'zh-CN': "收起", 'zh-TW': "收起", en: "Collapse" },
  "c12.drawer.rangeTitle": { 'zh-CN': "框选区间诊断明细", 'zh-TW': "框選區間診斷明細", en: "Brushed Window Diagnostics" },
  "c12.drawer.spikes": { 'zh-CN': "超 16.7ms 帧预算尖峰", 'zh-TW': "超 16.7ms 幀預算尖峰", en: "Spikes > 16.7ms Budget" },
  "c12.drawer.reqs": { 'zh-CN': "区间关联请求", 'zh-TW': "區間關聯請求", en: "Linked Requests" },
  "c12.drawer.steps": { 'zh-CN': "区间原子步骤耗时明细", 'zh-TW': "區間原子步驟耗時明細", en: "Atomic Steps in Window" },
  "c12.drawer.backRange": { 'zh-CN': "← 返回区间汇总", 'zh-TW': "← 返回區間彙總", en: "← Back to Window" },
  "c12.drawer.clearRange": { 'zh-CN': "清除框选 ×", 'zh-TW': "清除框選 ×", en: "Clear ×" },
  "c12.drawer.openRange": { 'zh-CN': "展开抽屉明细 ›", 'zh-TW': "展開抽屜明細 ›", en: "Open Drawer ›" },
  "c12.drawer.openedRange": { 'zh-CN': "明细已展开", 'zh-TW': "明細已展開", en: "Drawer Open" },
  "c12.drawer.crumbRange": { 'zh-CN': "框选区间", 'zh-TW': "框選區間", en: "Brushed Window" },
  "c12.drawer.iso": { 'zh-CN': "隔离", 'zh-TW': "隔離", en: "Isolate" },
  "c12.drawer.all": { 'zh-CN': "全部", 'zh-TW': "全部", en: "All" },
  "msc.arena.contenders": { 'zh-CN': "参战模型", 'zh-TW': "參戰模型", en: "Contenders" },
  "msc.arena.quickAll": { 'zh-CN': "全选", 'zh-TW': "全選", en: "All" },
  "msc.arena.quickTop3": { 'zh-CN': "Top 3", 'zh-TW': "Top 3", en: "Top 3" },
  "msc.arena.quickReset2": { 'zh-CN': "重置 2 款", 'zh-TW': "重設 2 款", en: "Reset 2" },
  "msc.arena.minTwoHint": { 'zh-CN': "至少保留 2 款模型参与对比", 'zh-TW': "至少保留 2 款模型參與對比", en: "Keep at least 2 models selected" },
  "msc.arena.modeMulti": { 'zh-CN': "多模型同场", 'zh-TW': "多模型同場", en: "Multi-model" },
  "msc.arena.standingsTitle": { 'zh-CN': "综合胜率领跑榜", 'zh-TW': "綜合勝率領跑榜", en: "Overall win-rate standings" },
  "msc.arena.h2hTitle": { 'zh-CN': "1v1 头对头对决", 'zh-TW': "1v1 頭對頭對決", en: "Head-to-head duel" },
  "msc.arena.avgWinRate": { 'zh-CN': "综合胜率", 'zh-TW': "綜合勝率", en: "Avg win rate" },
  "msc.arena.fastestRef": { 'zh-CN': "领跑基准", 'zh-TW': "領跑基準", en: "Leader" },
  "msc.arena.focusBanner": { 'zh-CN': "已聚焦两款对决 · 点击恢复全部 {n} 款同场", 'zh-TW': "已聚焦兩款對決 · 點擊恢復全部 {n} 款同場", en: "Focused 2-model duel · click to restore all {n}" },
  "msc.arena.restoreAll": { 'zh-CN': "恢复全部 {n} 款", 'zh-TW': "恢復全部 {n} 款", en: "Restore all {n}" },
  "msc.arena.matrixHint": { 'zh-CN': "点击任意格聚焦两款 · 再点恢复全选", 'zh-TW': "點擊任意格聚焦兩款 · 再點恢復全選", en: "Click any cell to focus pair · click again to restore all" },
  "msc.arena.multiCount": { 'zh-CN': "同场对比 · {n} / {total} 款", 'zh-TW': "同場對比 · {n} / {total} 款", en: "Comparing {n} / {total} models" },
  "msc.arena.kdeTitleMulti": { 'zh-CN': "{n} 款模型分布同场叠绘", 'zh-TW': "{n} 款模型分布同場疊繪", en: "{n}-model distribution overlay" },
  "msc.arena.hoverPercentile": { 'zh-CN': "分位", 'zh-TW': "分位", en: "Pct" },
  "msc.arena.samplesShort": { 'zh-CN': "样本", 'zh-TW': "樣本", en: "Samples" },
  "msc.race.replayBtn": { 'zh-CN': "↻ 重新竞速", 'zh-TW': "↻ 重新競速", en: "↻ Replay race" },
  "msc.race.passedTag": { 'zh-CN': "已反超", 'zh-TW': "已反超", en: "Passed" },
  "msc.race.breakdown": { 'zh-CN': "首字 {ttft} · 生成 {gen} · {tok} tok", 'zh-TW': "首字 {ttft} · 生成 {gen} · {tok} tok", en: "TTFT {ttft} · Gen {gen} · {tok} tok" },
  "msc.agent.matchedSummary": { 'zh-CN': "命中 {sessions} 个会话 · {models} 款模型 · 阈值 {threshold}", 'zh-TW': "命中 {sessions} 個會話 · {models} 款模型 · 閾值 {threshold}", en: "{sessions} sessions · {models} models · threshold {threshold}" },
  "c11.title": { 'zh-CN': "子代理协作", 'zh-TW': "子代理協作", en: "Subagent Collab" },
  "c11.mainAgent": { 'zh-CN': "main", 'zh-TW': "main", en: "main" },
  "c11.mainTag": { 'zh-CN': "主", 'zh-TW': "主", en: "Main" },
  "c11.unpriced": { 'zh-CN': "未定价", 'zh-TW': "未定價", en: "Unpriced" },
  "c11.agentUnit": { 'zh-CN': "代理", 'zh-TW': "代理", en: "agents" },
  "c11.reqUnit": { 'zh-CN': "请求", 'zh-TW': "請求", en: "reqs" },
  "c11.toolUnit": { 'zh-CN': "工具", 'zh-TW': "工具", en: "tools" },
  "c11.viz.squad": { 'zh-CN': "工位编队", 'zh-TW': "工位編隊", en: "Squad Deck" },
  "c11.viz.squadFull": { 'zh-CN': "方案 A · 官方 Swarm 机器人工位编队舱 + 并发时间轴", 'zh-TW': "方案 A · 官方 Swarm 機器人工位編隊艙 + 並發時間軸", en: "View A · Official Swarm Bot Squad Deck + Concurrent Timeline" },
  "c11.viz.topology": { 'zh-CN': "拓扑网络", 'zh-TW': "拓撲網路", en: "Topology" },
  "c11.viz.topologyFull": { 'zh-CN': "方案 B · 主脑→子代理动态粒子拓扑网络 + 遥测台账", 'zh-TW': "方案 B · 主腦→子代理動態粒子拓撲網路 + 遙測台帳", en: "View B · Coordinator to Subagent Particle Topology + Telemetry" },
  "c11.viz.lanes": { 'zh-CN': "领航泳道", 'zh-TW': "領航泳道", en: "Pilot Lanes" },
  "c11.viz.lanesFull": { 'zh-CN': "方案 C · 小机器人领航增强型并发泳道舱", 'zh-TW': "方案 C · 小機器人領航增強型並發泳道艙", en: "View C · Bot-Piloted Concurrent Lanes with 2D Ink Marquee" },
  "c11.viz.board": { 'zh-CN': "状态看板", 'zh-TW': "狀態看板", en: "Status Board" },
  "c11.viz.boardFull": { 'zh-CN': "方案 D · Swarm 三态编队看板 + 吞吐效能对比双翼条", 'zh-TW': "方案 D · Swarm 三態編隊看板 + 吞吐效能對比雙翼條", en: "View D · Swarm 3-State Board + Throughput Comparison Wings" },
  "c11.viz.switchAria": { 'zh-CN': "切换展示方案", 'zh-TW': "切換展示方案", en: "Switch visualization mode" },
  "c11.anim.on": { 'zh-CN': "实时流转", 'zh-TW': "即時流轉", en: "Live Flow" },
  "c11.anim.off": { 'zh-CN': "已暂停", 'zh-TW': "已暫停", en: "Paused" },
  "c11.anim.tip": { 'zh-CN': "切换小机器人眨眼扫描与粒子流转演示", 'zh-TW': "切換小機器人眨眼掃描與粒子流轉演示", en: "Toggle bot micro-motion and topology particle flow" },
  "c11.act.refreshAria": { 'zh-CN': "刷新子代理协作状态", 'zh-TW': "重新整理子代理協作狀態", en: "Refresh subagent collaboration status" },
  "c11.act.refreshTip": { 'zh-CN': "刷新协作状态", 'zh-TW': "重新整理協作狀態", en: "Refresh status" },
  "c11.act.fsEnterAria": { 'zh-CN': "全屏展开", 'zh-TW': "全螢幕展開", en: "Expand full screen" },
  "c11.act.fsEnterTip": { 'zh-CN': "全屏深潜", 'zh-TW': "全螢幕深潛", en: "Full screen" },
  "c11.act.fsExitAria": { 'zh-CN': "退出全屏", 'zh-TW': "離開全螢幕", en: "Exit full screen" },
  "c11.act.fsExitTip": { 'zh-CN': "返回宽屏", 'zh-TW': "返回寬螢幕", en: "Exit full screen" },
  "c11.act.xsExpandAria": { 'zh-CN': "展开全屏", 'zh-TW': "展開全螢幕", en: "Expand full screen" },
  "c11.act.xsExpandTip": { 'zh-CN': "展开至全屏视图", 'zh-TW': "展開至全螢幕檢視", en: "Expand to full view" },
  "c11.act.clearFilterTip": { 'zh-CN': "点击清除当前筛选", 'zh-TW': "點擊清除目前篩選", en: "Click to clear current filter" },
  "c11.filter.agentReqs": { 'zh-CN': "{label} · {n} 请求", 'zh-TW': "{label} · {n} 請求", en: "{label} · {n} reqs" },
  "c11.filter.agentsRange": { 'zh-CN': "{n} 代理 · {range}", 'zh-TW': "{n} 代理 · {range}", en: "{n} agents · {range}" },
  "c11.filter.agentsOnly": { 'zh-CN': "{n} 代理筛选", 'zh-TW': "{n} 代理篩選", en: "{n} agents filtered" },
  "c11.meta.subZero": { 'zh-CN': "子代理 $0.00", 'zh-TW': "子代理 $0.00", en: "Subagents $0.00" },
  "c11.meta.subUnpriced": { 'zh-CN': "子代理 未定价", 'zh-TW': "子代理 未定價", en: "Subagents Unpriced" },
  "c11.meta.subUnpricedShort": { 'zh-CN': "未定价", 'zh-TW': "未定價", en: "Unpriced" },
  "c11.meta.subHasUnpriced": { 'zh-CN': "含未定价子代理", 'zh-TW': "含未定價子代理", en: "Unpriced subagents" },
  "c11.meta.subMixed": { 'zh-CN': "子代理 ≈${cost} + 未定价", 'zh-TW': "子代理 ≈${cost} + 未定價", en: "Subagents ≈${cost} + Unpriced" },
  "c11.meta.subMixedShort": { 'zh-CN': "≈${cost}+", 'zh-TW': "≈${cost}+", en: "≈${cost}+" },
  "c11.meta.subCost": { 'zh-CN': "子代理 ≈${cost}", 'zh-TW': "子代理 ≈${cost}", en: "Subagents ≈${cost}" },
  "c11.meta.subCostShort": { 'zh-CN': "≈${cost}", 'zh-TW': "≈${cost}", en: "≈${cost}" },
  "c11.col.agent": { 'zh-CN': "代理", 'zh-TW': "代理", en: "Agent" },
  "c11.col.status": { 'zh-CN': "状态", 'zh-TW': "狀態", en: "Status" },
  "c11.col.modelTier": { 'zh-CN': "模型·档位", 'zh-TW': "模型·檔位", en: "Model·Tier" },
  "c11.col.model": { 'zh-CN': "模型", 'zh-TW': "模型", en: "Model" },
  "c11.col.req": { 'zh-CN': "请求", 'zh-TW': "請求", en: "Reqs" },
  "c11.col.tools": { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tools" },
  "c11.col.totalTok": { 'zh-CN': "总 Token", 'zh-TW': "總 Token", en: "Tokens" },
  "c11.col.tok": { 'zh-CN': "Token", 'zh-TW': "Token", en: "Tokens" },
  "c11.col.hit": { 'zh-CN': "命中", 'zh-TW': "命中", en: "Hit" },
  "c11.col.speed": { 'zh-CN': "速率", 'zh-TW': "速率", en: "Speed" },
  "c11.col.dur": { 'zh-CN': "耗时", 'zh-TW': "耗時", en: "Dur" },
  "c11.col.cost": { 'zh-CN': "费用", 'zh-TW': "費用", en: "Cost" },
  "c11.col.share": { 'zh-CN': "占比", 'zh-TW': "佔比", en: "Share" },
  "c11.col.act": { 'zh-CN': "活跃", 'zh-TW': "活躍", en: "Activity" },
  "c11.st.tbl.running": { 'zh-CN': "运转", 'zh-TW': "運轉", en: "Live" },
  "c11.st.tbl.waiting": { 'zh-CN': "待命", 'zh-TW': "待命", en: "Wait" },
  "c11.st.tbl.blocked": { 'zh-CN': "受阻", 'zh-TW': "受阻", en: "Block" },
  "c11.st.tbl.idle": { 'zh-CN': "空闲", 'zh-TW': "閒置", en: "Idle" },
  "c11.st.tbl.completed": { 'zh-CN': "交付", 'zh-TW': "交付", en: "Done" },
  "c11.st.dock.working": { 'zh-CN': "运转中", 'zh-TW': "運轉中", en: "Working" },
  "c11.st.dock.waiting": { 'zh-CN': "待命汇合", 'zh-TW': "待命匯合", en: "Waiting" },
  "c11.st.dock.blocked": { 'zh-CN': "受阻重试", 'zh-TW': "受阻重試", en: "Blocked" },
  "c11.st.dock.done": { 'zh-CN': "已交付", 'zh-TW': "已交付", en: "Done" },
  "c11.st.tip.running": { 'zh-CN': "运行中", 'zh-TW': "執行中", en: "Running" },
  "c11.st.tip.idle": { 'zh-CN': "待命", 'zh-TW': "待命", en: "Idle" },
  "c11.st.tip.completed": { 'zh-CN': "已完成", 'zh-TW': "已完成", en: "Completed" },
  "c11.role.coordinator": { 'zh-CN': "主脑指挥官", 'zh-TW': "主腦指揮官", en: "Coordinator" },
  "c11.role.research": { 'zh-CN': "代码审计员", 'zh-TW': "程式碼稽核員", en: "Auditor" },
  "c11.role.worker": { 'zh-CN': "执行工程师", 'zh-TW': "執行工程師", en: "Engineer" },
  "c11.role.helper": { 'zh-CN': "快速轻骑兵", 'zh-TW': "快速輕騎兵", en: "Helper" },
  "c11.dock.input": { 'zh-CN': "输入", 'zh-TW': "輸入", en: "In" },
  "c11.dock.cache": { 'zh-CN': "缓存", 'zh-TW': "快取", en: "Cache" },
  "c11.dock.output": { 'zh-CN': "输出", 'zh-TW': "輸出", en: "Out" },
  "c11.dock.speed": { 'zh-CN': "速率", 'zh-TW': "速率", en: "Speed" },
  "c11.dock.tools": { 'zh-CN': "工具", 'zh-TW': "工具", en: "Tools" },
  "c11.dock.cost": { 'zh-CN': "费用", 'zh-TW': "費用", en: "Cost" },
  "c11.dock.briefTitle": { 'zh-CN': "当前委派任务简报 · {step}", 'zh-TW': "目前委派任務簡報 · {step}", en: "Delegated Task Brief · {step}" },
  "c11.dock.receiptTitle": { 'zh-CN': "最终返回报告与回执摘要", 'zh-TW': "最終返回報告與回執摘要", en: "Return Report & Receipt Summary" },
  "c11.dock.recentDur": { 'zh-CN': "最近 {req} · 耗时 {dur}", 'zh-TW': "最近 {req} · 耗時 {dur}", en: "Latest {req} · Dur {dur}" },
  "c11.topo.soloLoop": { 'zh-CN': "单主代理独立闭环 · 0 委派", 'zh-TW': "單主代理獨立閉環 · 0 委派", en: "Solo Main Agent Loop · 0 Delegations" },
  "c11.topo.selMainAria": { 'zh-CN': "选中主脑 {label}", 'zh-TW': "選取主腦 {label}", en: "Select coordinator {label}" },
  "c11.topo.selSubAria": { 'zh-CN': "选中子代理 {label}", 'zh-TW': "選取子代理 {label}", en: "Select subagent {label}" },
  "c11.topo.reqTools": { 'zh-CN': "请求 / 工具", 'zh-TW': "請求 / 工具", en: "Reqs / Tools" },
  "c11.topo.spdDur": { 'zh-CN': "速率 / 耗时", 'zh-TW': "速率 / 耗時", en: "Speed / Dur" },
  "c11.topo.estCost": { 'zh-CN': "估算费用", 'zh-TW': "估算費用", en: "Est. Cost" },
  "c11.topo.inShort": { 'zh-CN': "入", 'zh-TW': "入", en: "In" },
  "c11.topo.cacheShort": { 'zh-CN': "缓", 'zh-TW': "快", en: "Cache" },
  "c11.topo.outShort": { 'zh-CN': "出", 'zh-TW': "出", en: "Out" },
  "c11.topo.briefTag": { 'zh-CN': "简报 ", 'zh-TW': "簡報 ", en: "Brief " },
  "c11.topo.receiptTag": { 'zh-CN': "回执 ", 'zh-TW': "回執 ", en: "Receipt " },
  "c11.lanes.canvasAria": { 'zh-CN': "小机器人领航并发泳道 2D 墨色拉框画布", 'zh-TW': "小機器人領航並發泳道 2D 墨色拉框畫布", en: "Bot-piloted concurrent lanes 2D ink marquee canvas" },
  "c11.lanes.axisLabel": { 'zh-CN': "领航并发泳道 · 2D 墨色拉框", 'zh-TW': "領航並發泳道 · 2D 墨色拉框", en: "Pilot Lanes · 2D Ink Marquee" },
  "c11.board.colMain": { 'zh-CN': "主脑调度", 'zh-TW': "主腦調度", en: "Coordinator" },
  "c11.board.colWorking": { 'zh-CN': "运转中 Working", 'zh-TW': "運轉中 Working", en: "Working" },
  "c11.board.colDone": { 'zh-CN': "已交付 Done", 'zh-TW': "已交付 Done", en: "Done" },
  "c11.board.emptyCol": { 'zh-CN': "当前无代理", 'zh-TW': "目前無代理", en: "No agents" },
  "c11.board.wingsTitle": { 'zh-CN': "吞吐效能对比双翼条", 'zh-TW': "吞吐效能對比雙翼條", en: "Throughput & Efficiency Wings" },
  "c11.board.wingsLegend": { 'zh-CN': "左 Token 量 ｜ 右 tok/s 速率", 'zh-TW': "左 Token 量 ｜ 右 tok/s 速率", en: "Left Tokens | Right tok/s" },
  "c11.board.tokTip": { 'zh-CN': "Token 消耗量", 'zh-TW': "Token 消耗量", en: "Token Volume" },
  "c11.board.spdTip": { 'zh-CN': "生成速度 tok/s", 'zh-TW': "生成速度 tok/s", en: "Generation Speed tok/s" },
  "c11.multi.canvasAria": { 'zh-CN': "多轨代理并发活跃波形总览画布", 'zh-TW': "多軌代理並發活躍波形總覽畫布", en: "Multi-lane concurrent activity waveform canvas" },
  "c11.multi.axisHint": { 'zh-CN': "并发波形 · 2D 框选", 'zh-TW': "並發波形 · 2D 框選", en: "Waveforms · 2D Brush" },
  "c11.multi.pagerText": { 'zh-CN': "轨 {from}-{to}/{total} (+{more} 其余)", 'zh-TW': "軌 {from}-{to}/{total} (+{more} 其餘)", en: "Lanes {from}-{to}/{total} (+{more})" },
  "c11.multi.prevLanesAria": { 'zh-CN': "上一批代理轨道", 'zh-TW': "上一批代理軌道", en: "Previous agent lanes" },
  "c11.multi.nextLanesAria": { 'zh-CN': "下一批代理轨道", 'zh-TW': "下一批代理軌道", en: "Next agent lanes" },
  "c11.multi.dragReadout": { 'zh-CN': "{n} 代理 · {tA} ~ {tB}", 'zh-TW': "{n} 代理 · {tA} ~ {tB}", en: "{n} agents · {tA} ~ {tB}" },
  "c11.share.tokenTip": { 'zh-CN': "按 Token 占比 {pct}%（含未定价模型退化核算）", 'zh-TW': "按 Token 佔比 {pct}%（含未定價模型退化核算）", en: "Token share {pct}% (unpriced fallback)" },
  "c11.share.costTip": { 'zh-CN': "按费用占比 {pct}%", 'zh-TW': "按費用佔比 {pct}%", en: "Cost share {pct}%" },
  "c11.tbl.agTitle": { 'zh-CN': "{label} · {role} · {tools} 次工具调用", 'zh-TW': "{label} · {role} · {tools} 次工具呼叫", en: "{label} · {role} · {tools} tool calls" },
  "c11.tbl.tokTitle": { 'zh-CN': "入 {inTok} / 缓 {caTok} / 出 {outTok}", 'zh-TW': "入 {inTok} / 快 {caTok} / 出 {outTok}", en: "In {inTok} / Cache {caTok} / Out {outTok}" },
  "c11.tip.recent": { 'zh-CN': "最近 {req}", 'zh-TW': "最近 {req}", en: "Latest {req}" },
  "c11.tip.reqsCost": { 'zh-CN': "次请求 · {cost}", 'zh-TW': "次請求 · {cost}", en: "reqs · {cost}" },
  "c11.tip.status": { 'zh-CN': "运行状态", 'zh-TW': "執行狀態", en: "Status" },
  "c11.tip.cacheHit": { 'zh-CN': "缓存命中率", 'zh-TW': "快取命中率", en: "Cache Hit" },
  "c11.tip.durTok": { 'zh-CN': "总耗时 / Token", 'zh-TW': "總耗時 / Token", en: "Duration / Tokens" },
  "c11.fallback.mainTask": { 'zh-CN': "协调主会话与子代理并发任务，汇总全链路遥测结果", 'zh-TW': "協調主工作階段與子代理並發任務，彙整全鏈路遙測結果", en: "Coordinate main session and concurrent subagent execution" },
  "c11.fallback.subTask": { 'zh-CN': "执行主代理委派的专项任务并返回结构化结果", 'zh-TW': "執行主代理委派的專項任務並返回結構化結果", en: "Execute delegated subagent task and return structured receipt" },
  "c11.fallback.receipt": { 'zh-CN': "已完成 {reqs} 次请求 · 累计 {tok} Token · {tools} 次工具调用", 'zh-TW': "已完成 {reqs} 次請求 · 累計 {tok} Token · {tools} 次工具呼叫", en: "Completed {reqs} reqs · {tok} tokens · {tools} tool calls" },
  "c11.fallback.waitBubble": { 'zh-CN': "等待首轮模型请求...", 'zh-TW': "等待首輪模型請求...", en: "Waiting for first request..." },
  // === END FSP_PROTO_I18N ===
  "communityLounge.navLabel": { 'zh-CN': "社区讨论", 'zh-TW': "社群討論", en: "Community" },
  "communityLounge.pageTitle": { 'zh-CN': "社区讨论", 'zh-TW': "社群討論", en: "Community Lounge" },
  "communityLounge.verifiedBadge": { 'zh-CN': "100% Antigravity 装机实测玩家", 'zh-TW': "100% Antigravity 裝機實測玩家", en: "100% Verified Antigravity Users" },
  "communityLounge.verifiedTipTitle": { 'zh-CN': "天然入口 · 真实装机玩家认证", 'zh-TW': "天然入口 · 真實裝機玩家認證", en: "Verified In-App Community" },
  "communityLounge.verifiedTipDesc": { 'zh-CN': "仅面向客户端内真实装机使用者开放，发言自动附带本地脱敏客户端环境，不采集隐私路径与账号凭证，讨论聚焦且具工程参考价值。", 'zh-TW': "僅面向用戶端內真實裝機使用者開放，發言自動附帶本機脫敏用戶端環境，不採集隱私路徑與帳號憑證，討論聚焦且具工程參考價值。", en: "Open inside installed Antigravity clients. Posts include a sanitized client environment tag with no private paths or credentials." },
  "communityLounge.btnSync": { 'zh-CN': "同步 #161", 'zh-TW': "同步 #161", en: "Sync #161" },
  "communityLounge.btnDetach": { 'zh-CN': "剥离为悬浮卡", 'zh-TW': "剝離為懸浮卡", en: "Detach Card" },
  "communityLounge.btnBack": { 'zh-CN': "返回会话", 'zh-TW': "返回對話", en: "Back to Chat" },
  "communityLounge.btnReturnFull": { 'zh-CN': "回到独立页", 'zh-TW': "回到獨立頁", en: "Full Page" },
  "communityLounge.btnCollapseBar": { 'zh-CN': "折叠为脉冲条", 'zh-TW': "折疊為脈衝條", en: "Collapse Bar" },
  "communityLounge.btnExpandCard": { 'zh-CN': "展开卡片", 'zh-TW': "展開卡片", en: "Expand Card" },
  "communityLounge.btnClose": { 'zh-CN': "关闭", 'zh-TW': "關閉", en: "Close" },
  "communityLounge.btnPause": { 'zh-CN': "暂停双轨", 'zh-TW': "暫停雙軌", en: "Pause Ticker" },
  "communityLounge.btnResume": { 'zh-CN': "恢复滚动", 'zh-TW': "恢復捲動", en: "Resume Ticker" },
  "communityLounge.chAll": { 'zh-CN': "全部实时", 'zh-TW': "全部即時", en: "All Live" },
  "communityLounge.chAllShort": { 'zh-CN': "全部", 'zh-TW': "全部", en: "All" },
  "communityLounge.chAllDesc": { 'zh-CN': "全频道高信号真机实测混流", 'zh-TW': "全頻道高訊號實機實測混流", en: "High-signal real client feed across all channels" },
  "communityLounge.chPain": { 'zh-CN': "客户端痛点", 'zh-TW': "用戶端痛點", en: "Client Pain Points" },
  "communityLounge.chPainShort": { 'zh-CN': "痛点", 'zh-TW': "痛點", en: "Pain" },
  "communityLounge.chPainDesc": { 'zh-CN': "交互痛点、缺失刚需、卡顿掉线现场对表", 'zh-TW': "互動痛點、缺失剛需、卡頓掉線現場對表", en: "UX friction, missing essentials, freezes and disconnects" },
  "communityLounge.chQuota": { 'zh-CN': "模型与额度", 'zh-TW': "模型與額度", en: "Models & Quota" },
  "communityLounge.chQuotaShort": { 'zh-CN': "额度", 'zh-TW': "額度", en: "Quota" },
  "communityLounge.chQuotaDesc": { 'zh-CN': "5H/7D 掉速对账、429 审查扣额与模型续航对比", 'zh-TW': "5H/7D 掉速對帳、429 審查扣額與模型續航對比", en: "5H/7D burn rates, 429 retries, and model endurance" },
  "communityLounge.chAccount": { 'zh-CN': "账号与策略", 'zh-TW': "帳號與策略", en: "Accounts & Strategy" },
  "communityLounge.chAccountShort": { 'zh-CN': "账号", 'zh-TW': "帳號", en: "Account" },
  "communityLounge.chAccountDesc": { 'zh-CN': "多账号切换阈值、订阅避坑与 Ultra 福利", 'zh-TW': "多帳號切換閾值、訂閱避坑與 Ultra 福利", en: "Multi-account thresholds, billing tips, and Ultra perks" },
  "communityLounge.chPlugin": { 'zh-CN': "插件与 Skill", 'zh-TW': "外掛與 Skill", en: "Plugins & Skills" },
  "communityLounge.chPluginShort": { 'zh-CN': "插件", 'zh-TW': "外掛", en: "Plugin" },
  "communityLounge.chPluginDesc": { 'zh-CN': "实用插件、排障设计 Skill 与省额提示词技巧", 'zh-TW': "實用外掛、排障設計 Skill 與省額提示詞技巧", en: "Useful plugins, debugging Skills, and quota-saving prompts" },
  "communityLounge.chAihot": { 'zh-CN': "AI 圈热点", 'zh-TW': "AI 圈熱點", en: "AI Trends" },
  "communityLounge.chAihotShort": { 'zh-CN': "热点", 'zh-TW': "熱點", en: "Trends" },
  "communityLounge.chAihotDesc": { 'zh-CN': "前沿模型动态、光通信与算力圈新鲜话题", 'zh-TW': "前沿模型動態、光通訊與算力圈新鮮話題", en: "Frontier models, interconnects, and AI engineering news" },
  "communityLounge.stageHint": { 'zh-CN': "双轨错速微弹幕舞台 · 当前频道「{channel}」({count} 条)", 'zh-TW': "雙軌錯速微彈幕舞台 · 目前頻道「{channel}」({count} 則)", en: "Dual-lane live ticker · {channel} ({count})" },
  "communityLounge.stageHoverPaused": { 'zh-CN': "已悬停驻停 · 可直接 +1 我也是或接话", 'zh-TW': "已懸停駐停 · 可直接 +1 我也是或接話", en: "Paused on hover · Vote +1 or reply" },
  "communityLounge.stageManualPaused": { 'zh-CN': "已手动暂停滚动", 'zh-TW': "已手動暫停捲動", en: "Ticker paused" },
  "communityLounge.stageReadyHint": { 'zh-CN': "悬停任意轨道即刻驻停互动", 'zh-TW': "懸停任意軌道即刻駐停互動", en: "Hover any lane to pause & interact" },
  "communityLounge.leftPaneTitle": { 'zh-CN': "五大频道热度雷达与痛点反哺", 'zh-TW': "五大頻道熱度雷達與痛點反哺", en: "Channel Radar & Pain-Point Board" },
  "communityLounge.leftPaneBadge": { 'zh-CN': "直通插件排期", 'zh-TW': "直通外掛排期", en: "Plugin Roadmap" },
  "communityLounge.painListTitle": { 'zh-CN': "客户端痛点反哺直通榜单", 'zh-TW': "用戶端痛點反哺直通榜單", en: "Top Client Pain Points" },
  "communityLounge.painListSub": { 'zh-CN': "点击 +1 实时推高优先级", 'zh-TW': "點擊 +1 即時推高優先級", en: "Vote +1 to raise priority" },
  "communityLounge.rightPaneStream": { 'zh-CN': "{channel} · 实时讨论流 ({count})", 'zh-TW': "{channel} · 即時討論流 ({count})", en: "{channel} · Live Discussion ({count})" },
  "communityLounge.rightPanePainStream": { 'zh-CN': "{channel} · 关联痛点讨论 ({count})", 'zh-TW': "{channel} · 關聯痛點討論 ({count})", en: "{channel} · Related Pain Discussion ({count})" },
  "communityLounge.sortLatest": { 'zh-CN': "最新实况", 'zh-TW': "最新實況", en: "Latest" },
  "communityLounge.sortVotes": { 'zh-CN': "按共鸣排序", 'zh-TW': "依共鳴排序", en: "Top Voted" },
  "communityLounge.btnMeToo": { 'zh-CN': "+1 我也是", 'zh-TW': "+1 我也是", en: "+1 Me too" },
  "communityLounge.btnReply": { 'zh-CN': "接话", 'zh-TW': "接話", en: "Reply" },
  "communityLounge.btnToTicket": { 'zh-CN': "转插件需求单", 'zh-TW': "轉外掛需求單", en: "Make Ticket" },
  "communityLounge.xContactAria": { 'zh-CN': "在 X 上联系 @nan_elvis", 'zh-TW': "在 X 上聯絡 @nan_elvis", en: "Contact @nan_elvis on X" },
  "communityLounge.statusHot": { 'zh-CN': "高共鸣痛点 · +{count} 我也是", 'zh-TW': "高共鳴痛點 · +{count} 我也是", en: "Hot pain · +{count} me too" },
  "communityLounge.statusScheduled": { 'zh-CN': "已纳入下版插件排期", 'zh-TW': "已納入下版外掛排期", en: "Scheduled for next release" },
  "communityLounge.statusShipped": { 'zh-CN': "已在 v1.1.2 实装", 'zh-TW': "已在 v1.1.2 實裝", en: "Shipped in v1.1.2" },
  "communityLounge.badgeAuthor": { 'zh-CN': "作者", 'zh-TW': "作者", en: "Author" },
  "communityLounge.badgeFresh": { 'zh-CN': "刚刚上屏", 'zh-TW': "剛剛上屏", en: "Just posted" },
  "communityLounge.ticketHeader": { 'zh-CN': "已打包插件需求单 · 共鸣 +{count} ({pct}%)", 'zh-TW': "已打包外掛需求單 · 共鳴 +{count} ({pct}%)", en: "Feature Ticket Ready · +{count} ({pct}%)" },
  "communityLounge.ticketCopy": { 'zh-CN': "复制结构化需求单", 'zh-TW': "複製結構化需求單", en: "Copy Ticket" },
  "communityLounge.ticketOpenIssue": { 'zh-CN': "提交 GitHub Issue", 'zh-TW': "提交 GitHub Issue", en: "Open GitHub Issue" },
  "communityLounge.composerPlaceholder": { 'zh-CN': "在「{channel}」发言，回车同步飞入上方双轨弹幕与下方实时流...", 'zh-TW': "在「{channel}」發言，按 Enter 同步飛入上方雙軌彈幕與下方即時流...", en: "Post in {channel}, press Enter to send to live ticker & stream..." },
  "communityLounge.composerSend": { 'zh-CN': "发帖上屏", 'zh-TW': "發帖上屏", en: "Post" },
  "communityLounge.composerGo161": { 'zh-CN': "前往 #161 跟帖", 'zh-TW': "前往 #161 跟帖", en: "Reply on #161" },
  "communityLounge.channelSelectAria": { 'zh-CN': "选择发帖频道", 'zh-TW': "選擇發帖頻道", en: "Select channel" },
  "communityLounge.composerInputAria": { 'zh-CN': "社区实时讨论输入框", 'zh-TW': "社群即時討論輸入框", en: "Community discussion input" },
  "communityLounge.countUnit": { 'zh-CN': "{count} 条", 'zh-TW': "{count} 則", en: "{count} posts" },
  "communityLounge.timeJustNow": { 'zh-CN': "刚刚", 'zh-TW': "剛剛", en: "Just now" },
  "communityLounge.timeMinAgo": { 'zh-CN': "{n}分钟前", 'zh-TW': "{n}分鐘前", en: "{n}m ago" },
  "communityLounge.timeHourAgo": { 'zh-CN': "{n}小时前", 'zh-TW': "{n}小時前", en: "{n}h ago" },
  "communityLounge.timeDayAgo": { 'zh-CN': "{n}天前", 'zh-TW': "{n}天前", en: "{n}d ago" },
  "communityLounge.floatingLead": { 'zh-CN': "#161 社区讨论", 'zh-TW': "#161 社群討論", en: "#161 Community" },
  "communityLounge.floatingUnread": { 'zh-CN': "+{count} 热议", 'zh-TW': "+{count} 熱議", en: "+{count} live" },
  "communityLounge.envTooltip": { 'zh-CN': "插件自动附带本地脱敏客户端环境，不采集隐私路径与账号凭证。", 'zh-TW': "外掛自動附帶本機脫敏用戶端環境，不採集隱私路徑與帳號憑證。", en: "Sanitized local client environment tag attached automatically without private paths or credentials." },
  "communityLounge.toastPosted": { 'zh-CN': "已实时飞入双轨微弹幕与当前频道顶部。", 'zh-TW': "已即時飛入雙軌微彈幕與目前頻道頂部。", en: "Posted to live dual-lane ticker and discussion stream." },
  "communityLounge.toastSensitive": { 'zh-CN': "检测到本机敏感路径或密钥片段，已自动拦截。", 'zh-TW': "偵測到本機敏感路徑或金鑰片段，已自動攔截。", en: "Blocked potential local private path or secret token." },
  "communityLounge.toastEmpty": { 'zh-CN': "请输入讨论内容后再发送。", 'zh-TW': "請輸入討論內容後再發送。", en: "Enter a message before posting." },
  "communityLounge.toastTicketReady": { 'zh-CN': "已生成结构化插件需求单，支持复制或前往 GitHub Issue。", 'zh-TW': "已產生結構化外掛需求單，支援複製或前往 GitHub Issue。", en: "Structured feature ticket ready to copy or submit." },
  "communityLounge.toastTicketCopied": { 'zh-CN': "已复制结构化需求单。", 'zh-TW': "已複製結構化需求單。", en: "Structured ticket copied." },
  "communityLounge.toastVoteAdded": { 'zh-CN': "已增加 +1 共鸣，热度条已上升。", 'zh-TW': "已增加 +1 共鳴，熱度條已上升。", en: "Added +1 resonance vote." },
  "communityLounge.toastVoteRemoved": { 'zh-CN': "已取消该痛点共鸣。", 'zh-TW': "已取消該痛點共鳴。", en: "Removed resonance vote." },
  "communityLounge.toastSyncStart": { 'zh-CN': "正在通过 ETag 304 同步 GitHub Issue #161...", 'zh-TW': "正在透過 ETag 304 同步 GitHub Issue #161...", en: "Syncing GitHub Issue #161 via ETag..." },
  "communityLounge.toastSync304": { 'zh-CN': "#161 命中 ETag 304 缓存，内容已是最新。", 'zh-TW': "#161 命中 ETag 304 快取，內容已是最新。", en: "#161 matched ETag 304 cache, already up to date." },
  "communityLounge.toastSyncAdded": { 'zh-CN': "已同步 {count} 条 GitHub #161 真实留言。", 'zh-TW': "已同步 {count} 則 GitHub #161 真實留言。", en: "Synced {count} real comments from GitHub #161." },
  "communityLounge.toastSyncFallback": { 'zh-CN': "已保持本地实测讨论流。", 'zh-TW': "已保持本機實測討論流。", en: "Using local discussion stream." },
  "communityLounge.navAria": { 'zh-CN': "社区讨论频道筛选", 'zh-TW': "社群討論頻道篩選", en: "Community channel filter" },
  "communityLounge.resizeAria": { 'zh-CN': "拖动调整悬浮卡片尺寸", 'zh-TW': "拖曳調整懸浮卡片尺寸", en: "Drag to resize floating card" },
  "communityLounge.composerResizeAria": { 'zh-CN': "拖动调整输入框高度（双击还原默认）", 'zh-TW': "拖曳調整輸入框高度（雙擊還原預設）", en: "Drag to resize editor height (double-click to reset)" },
  "communityLounge.composerExpandAria": { 'zh-CN': "展开输入框高度", 'zh-TW': "展開輸入框高度", en: "Expand editor height" },
  "communityLounge.composerRestoreAria": { 'zh-CN': "还原输入框默认高度", 'zh-TW': "還原輸入框預設高度", en: "Restore default editor height" },
  "communityLounge.envRemoteTag": { 'zh-CN': "GitHub #161 · 线上同步", 'zh-TW': "GitHub #161 · 線上同步", en: "GitHub #161 · Live Sync" },
  "communityLounge.seedPain1Title": { 'zh-CN': "Desktop 2.42 长会话滚动条回跳", 'zh-TW': "Desktop 2.42 長對話捲動條回跳", en: "Desktop 2.42 scroll jump in long chats" },
  "communityLounge.seedPain1Summary": { 'zh-CN': "超 110K 上下文切页返回时丢失阅读位置，建议插件锁定阅读锚点。", 'zh-TW': "超 110K 上下文切頁返回時遺失閱讀位置，建議外掛鎖定閱讀錨點。", en: "Switching tabs past 110K context loses scroll position; a reading anchor lock would help." },
  "communityLounge.seedPain2Title": { 'zh-CN': "429 后台审查重试扣减 5H 额度", 'zh-TW': "429 後台審查重試扣減 5H 額度", en: "429 background retries drain 5H quota" },
  "communityLounge.seedPain2Summary": { 'zh-CN': "前端未输出却触发后台重试扣额，希望插件标注空转请求并提醒。", 'zh-TW': "前端未輸出卻觸發後台重試扣額，希望外掛標註空轉請求並提醒。", en: "Silent retries consume 5H quota without visible output; flag idle retries with a warning." },
  "communityLounge.seedPain3Title": { 'zh-CN': "网络闪断后思考态停留不报超时", 'zh-TW': "網路閃斷後思考態停留不報逾時", en: "Thinking state stalls after brief network drop" },
  "communityLounge.seedPain3Summary": { 'zh-CN': "建议增加静默心跳检测与长代码块自动折叠，减少干等耗时。", 'zh-TW': "建議增加靜默心跳偵測與長程式碼區塊自動折疊，減少乾等耗時。", en: "Add silent heartbeat timeout detection and auto-collapse long code blocks." },
  "communityLounge.seedPain3Env": { 'zh-CN': "已排期至下版插件热更", 'zh-TW': "已排期至下版外掛熱更", en: "Scheduled for next plugin update" },
  "communityLounge.seedPain4Title": { 'zh-CN': "切换主题与拖宽右栏时边缘色差", 'zh-TW': "切換主題與拖寬右欄時邊緣色差", en: "Edge tint mismatch on theme switch or pane resize" },
  "communityLounge.seedPain4Summary": { 'zh-CN': "原生色板同步与精简/完整面板快速切换已在 v1.1.2 实装验证。", 'zh-TW': "原生色板同步與精簡/完整面板快速切換已在 v1.1.2 實裝驗證。", en: "Native palette sync and instant compact/full toggle shipped and verified in v1.1.2." },
  "communityLounge.seedPain4Env": { 'zh-CN': "已在 v1.1.2 实装验证", 'zh-TW': "已在 v1.1.2 實裝驗證", en: "Shipped and verified in v1.1.2" },
  "communityLounge.seedMsg01": { 'zh-CN': "Desktop 2.42 长对话跑完 20 轮工具调用后，切标签回来页面容易滚回中间位置，建议插件加个阅读锚点锁。", 'zh-TW': "Desktop 2.42 長對話跑完 20 輪工具呼叫後，切分頁回來頁面容易捲回中間位置，建議外掛加個閱讀錨點鎖。", en: "After 20 tool-call turns in Desktop 2.42, switching tabs jumps scroll back mid-thread. A reading anchor lock would save time." },
  "communityLounge.seedMsg02": { 'zh-CN': "网络闪断几秒后客户端有时停在思考转圈不报超时，重开才发现后端早停了，期待插件加心跳断线提醒。", 'zh-TW': "網路閃斷幾秒後用戶端有時停在思考轉圈不報逾時，重開才發現後端早停了，期待外掛加心跳斷線提醒。", en: "After a short network drop the spinner stays stuck without timing out until reopen. A heartbeat disconnect alert would help." },
  "communityLounge.seedMsg03": { 'zh-CN': "实测触发 429 后台审查重试时，前端没出字但 5H 池仍扣了 2.4% 额度，在插件请求明细里一眼抓到空转重试。", 'zh-TW': "實測觸發 429 後台審查重試時，前端沒出字但 5H 池仍扣了 2.4% 額度，在外掛請求明細裡一眼抓到空轉重試。", en: "Hit 429 background retries that spent 2.4% of 5H quota with no output. Caught all 3 retries in the request log." },
  "communityLounge.seedMsg04": { 'zh-CN': "连续 30 轮中型重构实测：Neon Medium 在缓存命中 85% 以上时 5H 耐用度约为 XHigh 的 1.9 倍，终审再切高档更省额。", 'zh-TW': "連續 30 輪中型重構實測：Neon Medium 在快取命中 85% 以上時 5H 耐用度約為 XHigh 的 1.9 倍，終審再切高檔更省額。", en: "30-turn refactor benchmark: Neon Medium with >85% cache hit lasts ~1.9x longer in 5H quota than XHigh. Switch up only for final review." },
  "communityLounge.seedMsg05": { 'zh-CN': "多账号切换建议把阈值设在 5H 余量 12% 左右，别等归零撞 429 冷却，切号前先保存会话摘要更稳妥。", 'zh-TW': "多帳號切換建議把閾值設在 5H 餘量 12% 左右，別等歸零撞 429 冷卻，切號前先儲存對話摘要更穩妥。", en: "Set multi-account switch threshold around 12% remaining 5H quota to avoid 429 cooldown, and snapshot a summary first." },
  "communityLounge.seedMsg06": { 'zh-CN': "Ultra 20x 自带 Colab GPU 算力别闲置，把数据预处理和批量渲染放云端跑，本地专注代码评审，周额度宽裕很多。", 'zh-TW': "Ultra 20x 內建 Colab GPU 算力別閒置，把資料預處理與批次算圖放雲端跑，本機專注程式碼審查，週額度寬裕很多。", en: "Offload batch renders and preprocessing to Ultra 20x Colab GPUs and keep local Antigravity for code reviews to stretch weekly quota." },
  "communityLounge.seedMsg07": { 'zh-CN': "把并行读改规则写进配置后，单轮批量读多个文件并集中编辑，任务轮数从 14 轮压到 4 轮，5H 额度省下超过一半。", 'zh-TW': "把並行讀改規則寫進設定後，單輪批次讀多個檔案並集中編輯，任務輪數從 14 輪壓到 4 輪，5H 額度省下超過一半。", en: "Batching parallel reads and grouped edits cut a 14-turn task down to 4 turns and saved over half of our 5H quota." },
  "communityLounge.seedMsg08": { 'zh-CN': "v1.1.2 的 340px 精简右栏加一键切完整面板很顺手，日常盯上下文占比，遇到 429 异常再切完整面板深查明细。", 'zh-TW': "v1.1.2 的 340px 精簡右欄加一鍵切完整面板很順手，日常盯上下文占比，遇到 429 異常再切完整面板深查明細。", en: "The v1.1.2 340px compact right pane with instant full-panel toggle works great: track context live and expand only for 429 traces." },
  "communityLounge.seedMsg09": { 'zh-CN': "1.6T 光模块与 CPO 共封装放量后，集群互联瓶颈逐步缓解，长上下文窗口的首字延迟和推理成本都在继续下探。", 'zh-TW': "1.6T 光模組與 CPO 共封裝放量後，叢集互聯瓶頸逐步緩解，長上下文視窗的首字延遲與推理成本都在繼續下探。", en: "As 1.6T optics and CPO scale up, interconnect bottlenecks ease and long-context TTFT and inference cost keep dropping." },
  "communityLounge.seedMsg10": { 'zh-CN': "今年很认可的趋势是 AI 工具回归本地实时可观测性，能看清每轮 Token 去向与耗时分布，比盲调参数高效太多。", 'zh-TW': "今年很認可的趨勢是 AI 工具回歸本機即時可觀測性，能看清每輪 Token 去向與耗時分布，比盲調參數高效太多。", en: "Best trend this year is local real-time observability in AI dev tools: seeing token flow and latency per turn beats guesswork." },
  "communityLounge.jumpToBottom": { 'zh-CN': "回到底部", 'zh-TW': "回到底部", en: "Jump to bottom" },
  "communityLounge.jumpToBottomTitle": { 'zh-CN': "一键回到底部最新楼层", 'zh-TW': "一鍵回到底部最新樓層", en: "Jump to the latest reply at the bottom" },
  "communityLounge.collapseTopicList": { 'zh-CN': "收起话题列表", 'zh-TW': "收起話題列表", en: "Collapse topic list" },
  "communityLounge.expandTopicList": { 'zh-CN': "展开话题列表", 'zh-TW': "展開話題列表", en: "Expand topic list" },
  "communityLounge.topicsShort": { 'zh-CN': "话题广场", 'zh-TW': "話題廣場", en: "Topics" },

  "cfgSync.secTitle": { 'zh-CN': "配置备份与跨设备同步", 'zh-TW': "設定備份與跨裝置同步", en: "Config Backup & Cross-Device Sync" },
  "cfgSync.secDesc": { 'zh-CN': "一键导出或恢复插件设置、自定义模型与主题配置，并支持通过云盘目录、GitHub 私有 Gist 或 WebDAV 在多台设备间同步", 'zh-TW': "一鍵匯出或還原外掛設定、自訂模型與主題配置，並支援透過雲端硬碟目錄、GitHub 私人 Gist 或 WebDAV 在多台裝置間同步", en: "Export or restore plugin settings, custom models, and themes, and sync across devices via cloud folders, private GitHub Gist, or WebDAV" },
  "cfgSync.blockBackupTitle": { 'zh-CN': "一键备份导出与导入", 'zh-TW': "一鍵備份匯出與匯入", en: "One-Click Backup Export & Import" },
  "cfgSync.blockBackupDesc": { 'zh-CN': "导出便携 JSON 备份包，或选择备份文件预览内容后安全恢复", 'zh-TW': "匯出可攜式 JSON 備份包，或選擇備份檔案預覽內容後安全還原", en: "Export a portable JSON backup bundle or preview and safely restore from a backup file" },
  "cfgSync.includeCredsLabel": { 'zh-CN': "包含账号凭据与外部模型 API Key", 'zh-TW': "包含帳號憑證與外部模型 API Key", en: "Include account credentials & external model API keys" },
  "cfgSync.includeCredsHint": { 'zh-CN': "包含敏感凭据时建议同时填写下方 AES-256-GCM 加密口令", 'zh-TW': "包含敏感憑證時建議同時填寫下方 AES-256-GCM 加密口令", en: "Set an AES-256-GCM passphrase below when credentials are included" },
  "cfgSync.passphraseLabel": { 'zh-CN': "可选 AES-256-GCM 加密口令", 'zh-TW': "選填 AES-256-GCM 加密口令", en: "Optional AES-256-GCM encryption passphrase" },
  "cfgSync.passphrasePlaceholder": { 'zh-CN': "留空则明文导出；填写口令则启用端到端加密", 'zh-TW': "留空則明文匯出；填寫口令則啟用端對端加密", en: "Leave blank for plain JSON or enter a passphrase for encryption" },
  "cfgSync.passphraseSavedBadge": { 'zh-CN': "已配置云端加密口令", 'zh-TW': "已設定雲端加密口令", en: "Cloud encryption passphrase set" },
  "cfgSync.togglePassphraseAria": { 'zh-CN': "切换显示或隐藏加密口令", 'zh-TW': "切換顯示或隱藏加密口令", en: "Toggle encryption passphrase visibility" },
  "cfgSync.btnExportFile": { 'zh-CN': "导出配置文件 (.json)", 'zh-TW': "匯出設定檔 (.json)", en: "Export Config (.json)" },
  "cfgSync.btnCopyJson": { 'zh-CN': "一键复制 JSON", 'zh-TW': "一鍵複製 JSON", en: "Copy JSON" },
  "cfgSync.btnPickImport": { 'zh-CN': "选择备份文件导入", 'zh-TW': "選擇備份檔案匯入", en: "Choose Backup File to Import" },
  "cfgSync.exporting": { 'zh-CN': "正在生成配置备份包...", 'zh-TW': "正在產生設定備份包...", en: "Generating backup bundle..." },
  "cfgSync.exportSuccess": { 'zh-CN': "已导出备份文件 {fileName}", 'zh-TW': "已匯出備份檔案 {fileName}", en: "Exported backup file {fileName}" },
  "cfgSync.copySuccess": { 'zh-CN': "配置备份 JSON 已复制到剪贴板", 'zh-TW': "設定備份 JSON 已複製到剪貼簿", en: "Backup JSON copied to clipboard" },
  "cfgSync.copyFailed": { 'zh-CN': "复制失败，请重试或改用导出文件", 'zh-TW': "複製失敗，請重試或改用匯出檔案", en: "Copy failed. Please retry or export as a file" },
  "cfgSync.previewTitle": { 'zh-CN': "备份包内容预览", 'zh-TW': "備份包內容預覽", en: "Backup Bundle Preview" },
  "cfgSync.previewMeta": { 'zh-CN': "来源版本 {version} · 导出时间 {time}", 'zh-TW': "來源版本 {version} · 匯出時間 {time}", en: "Source v{version} · Exported {time}" },
  "cfgSync.previewEncryptedTag": { 'zh-CN': "AES-256-GCM 已加密", 'zh-TW': "AES-256-GCM 已加密", en: "AES-256-GCM Encrypted" },
  "cfgSync.previewPlainTag": { 'zh-CN': "标准 JSON", 'zh-TW': "標準 JSON", en: "Standard JSON" },
  "cfgSync.previewCredsIncluded": { 'zh-CN': "含账号凭据", 'zh-TW': "含帳號憑證", en: "Includes credentials" },
  "cfgSync.previewCredsExcluded": { 'zh-CN': "不含凭据", 'zh-TW': "不含憑證", en: "No credentials" },
  "cfgSync.previewItemCount": { 'zh-CN': "{count} 项", 'zh-TW': "{count} 項", en: "{count} items" },
  "cfgSync.previewReparseBtn": { 'zh-CN': "重新解密预览", 'zh-TW': "重新解密預覽", en: "Decrypt & Preview Again" },
  "cfgSync.previewPassphraseRequired": { 'zh-CN': "此备份已加密，请先在上方输入解密密码并点击「重新解密预览」完成验证后再导入", 'zh-TW': "此備份已加密，請先在上方輸入解密密碼並點擊「重新解密預覽」完成驗證後再匯入", en: "This backup is encrypted. Enter the passphrase above and click Decrypt & Preview Again to verify before importing." },
  "cfgSync.btnConfirmImport": { 'zh-CN': "确认导入并应用", 'zh-TW': "確認匯入並套用", en: "Confirm Import & Apply" },
  "cfgSync.btnCancelImport": { 'zh-CN': "取消", 'zh-TW': "取消", en: "Cancel" },
  "cfgSync.previewing": { 'zh-CN': "正在校验并解析备份文件...", 'zh-TW': "正在校驗並解析備份檔案...", en: "Validating and parsing backup file..." },
  "cfgSync.importing": { 'zh-CN': "正在创建安全快照并导入配置...", 'zh-TW': "正在建立安全快照並匯入設定...", en: "Creating safety snapshot and importing config..." },
  "cfgSync.importSuccess": { 'zh-CN': "导入成功，已应用 {count} 项分区并生成回滚快照 {snapshotId}", 'zh-TW': "匯入成功，已套用 {count} 項分區並產生回滾快照 {snapshotId}", en: "Imported successfully. Applied {count} sections and saved rollback snapshot {snapshotId}" },
  "cfgSync.importInvalidJson": { 'zh-CN': "所选文件不是有效的 JSON 备份格式", 'zh-TW': "所選檔案不是有效的 JSON 備份格式", en: "Selected file is not a valid JSON backup" },
  "cfgSync.blockSyncTitle": { 'zh-CN': "跨设备云同步", 'zh-TW': "跨裝置雲端同步", en: "Cross-Device Cloud Sync" },
  "cfgSync.blockSyncDesc": { 'zh-CN': "选择同步渠道，在多台电脑之间安全推送或拉取配置", 'zh-TW': "選擇同步管道，在多台電腦之間安全推送或拉取設定", en: "Choose a sync provider to securely push or pull settings across computers" },
  "cfgSync.providerAria": { 'zh-CN': "选择跨设备云同步渠道", 'zh-TW': "選擇跨裝置雲端同步管道", en: "Choose cross-device sync provider" },
  "cfgSync.providerFolder": { 'zh-CN': "本地云盘目录 (iCloud/OneDrive/NAS)", 'zh-TW': "本機雲端硬碟目錄 (iCloud/OneDrive/NAS)", en: "Cloud Folder (iCloud/OneDrive/NAS)" },
  "cfgSync.providerGist": { 'zh-CN': "GitHub 私有 Gist", 'zh-TW': "GitHub 私人 Gist", en: "GitHub Private Gist" },
  "cfgSync.providerWebdav": { 'zh-CN': "WebDAV 服务器", 'zh-TW': "WebDAV 伺服器", en: "WebDAV Server" },
  "cfgSync.folderPathLabel": { 'zh-CN': "云盘同步目录路径", 'zh-TW': "雲端硬碟同步目錄路徑", en: "Sync Folder Path" },
  "cfgSync.folderPathPlaceholder": { 'zh-CN': "例如 D:/OneDrive/AntigravitySync 或 ~/Library/Mobile Documents/...", 'zh-TW': "例如 D:/OneDrive/AntigravitySync 或 ~/Library/Mobile Documents/...", en: "e.g. D:/OneDrive/AntigravitySync or ~/Library/Mobile Documents/..." },
  "cfgSync.gistIdLabel": { 'zh-CN': "Gist ID（留空首次上传时自动创建私有 Gist）", 'zh-TW': "Gist ID（留空首次上傳時自動建立私人 Gist）", en: "Gist ID (leave blank to create a private Gist on first push)" },
  "cfgSync.gistIdPlaceholder": { 'zh-CN': "选填现有私有 Gist ID", 'zh-TW': "選填現有私人 Gist ID", en: "Optional existing private Gist ID" },
  "cfgSync.gistTokenLabel": { 'zh-CN': "GitHub Personal Access Token（需 gist 权限）", 'zh-TW': "GitHub Personal Access Token（需 gist 權限）", en: "GitHub Personal Access Token (gist scope)" },
  "cfgSync.gistTokenPlaceholder": { 'zh-CN': "输入 ghp_ 或 github_pat_ 令牌", 'zh-TW': "輸入 ghp_ 或 github_pat_ 權杖", en: "Enter ghp_ or github_pat_ token" },
  "cfgSync.gistTokenSavedPlaceholder": { 'zh-CN': "已保存令牌 {masked}（留空保持不变）", 'zh-TW': "已儲存權杖 {masked}（留空保持不變）", en: "Saved token {masked} (leave blank to keep)" },
  "cfgSync.gistReuseBadge": { 'zh-CN': "可复用已授权的社区 GitHub 登录凭据", 'zh-TW': "可重複使用已授權的社群 GitHub 登入憑證", en: "Can reuse authorized community GitHub token" },
  "cfgSync.webdavUrlLabel": { 'zh-CN': "WebDAV 服务器目录地址", 'zh-TW': "WebDAV 伺服器目錄位址", en: "WebDAV Server URL" },
  "cfgSync.webdavUrlPlaceholder": { 'zh-CN': "例如 https://dav.example.com/antigravity/", 'zh-TW': "例如 https://dav.example.com/antigravity/", en: "e.g. https://dav.example.com/antigravity/" },
  "cfgSync.webdavUserLabel": { 'zh-CN': "用户名", 'zh-TW': "使用者名稱", en: "Username" },
  "cfgSync.webdavUserPlaceholder": { 'zh-CN': "输入 WebDAV 账号", 'zh-TW': "輸入 WebDAV 帳號", en: "Enter WebDAV username" },
  "cfgSync.webdavPassLabel": { 'zh-CN': "密码或应用专用密码", 'zh-TW': "密碼或應用程式專用密碼", en: "Password or App Password" },
  "cfgSync.webdavPassPlaceholder": { 'zh-CN': "输入密码", 'zh-TW': "輸入密碼", en: "Enter password" },
  "cfgSync.webdavPassSavedPlaceholder": { 'zh-CN': "已保存密码（留空保持不变）", 'zh-TW': "已儲存密碼（留空保持不變）", en: "Saved password (leave blank to keep)" },
  "cfgSync.autoSyncTitle": { 'zh-CN': "自动同步变更", 'zh-TW': "自動同步變更", en: "Auto-Sync Changes" },
  "cfgSync.autoSyncDesc": { 'zh-CN': "本地修改关键设置后自动防抖上传到已选云同步渠道", 'zh-TW': "本機修改關鍵設定後自動防抖上傳到已選雲端同步管道", en: "Automatically push debounced updates to the selected sync provider after local changes" },
  "cfgSync.btnSaveSync": { 'zh-CN': "保存同步配置", 'zh-TW': "儲存同步設定", en: "Save Sync Config" },
  "cfgSync.btnTestSync": { 'zh-CN': "测试连接", 'zh-TW': "測試連線", en: "Test Connection" },
  "cfgSync.btnPushSync": { 'zh-CN': "立即上传 (Push)", 'zh-TW': "立即上傳 (Push)", en: "Push Now" },
  "cfgSync.btnPullSync": { 'zh-CN': "从云端恢复 (Pull)", 'zh-TW': "從雲端還原 (Pull)", en: "Pull from Cloud" },
  "cfgSync.syncSaved": { 'zh-CN': "云同步配置已保存", 'zh-TW': "雲端同步設定已儲存", en: "Sync settings saved" },
  "cfgSync.syncTesting": { 'zh-CN': "正在测试云同步连接...", 'zh-TW': "正在測試雲端同步連線...", en: "Testing sync connection..." },
  "cfgSync.syncPushing": { 'zh-CN': "正在上传本地配置到云端...", 'zh-TW': "正在上傳本機設定到雲端...", en: "Pushing local config to cloud..." },
  "cfgSync.syncPulling": { 'zh-CN': "正在从云端拉取并合并配置...", 'zh-TW': "正在從雲端拉取並合併設定...", en: "Pulling and restoring config from cloud..." },
  "cfgSync.syncTestOk": { 'zh-CN': "连接测试通过，可正常读写同步目标", 'zh-TW': "連線測試通過，可正常讀寫同步目標", en: "Connection test passed. Sync target is ready" },
  "cfgSync.syncPushOk": { 'zh-CN': "已成功上传配置到云端", 'zh-TW': "已成功上傳設定到雲端", en: "Config pushed to cloud successfully" },
  "cfgSync.syncPullOk": { 'zh-CN': "已从云端恢复最新配置并刷新设置", 'zh-TW': "已從雲端還原最新設定並重新整理", en: "Restored latest config from cloud and refreshed settings" },
  "cfgSync.statusIdle": { 'zh-CN': "尚未执行云同步", 'zh-TW': "尚未執行雲端同步", en: "Not synced yet" },
  "cfgSync.statusLastPush": { 'zh-CN': "最近上传 {time}", 'zh-TW': "最近上傳 {time}", en: "Last push {time}" },
  "cfgSync.statusLastPull": { 'zh-CN': "最近恢复 {time}", 'zh-TW': "最近還原 {time}", en: "Last pull {time}" },
  "cfgSync.statusRemoteUpdated": { 'zh-CN': "云端版本 {time}", 'zh-TW': "雲端版本 {time}", en: "Remote {time}" },
  "cfgSync.statusError": { 'zh-CN': "最近异常: {err}", 'zh-TW': "最近異常: {err}", en: "Last error: {err}" },
  "cfgSync.blockSnapTitle": { 'zh-CN': "本地安全快照回滚", 'zh-TW': "本機安全快照回滾", en: "Local Safety Snapshot Rollback" },
  "cfgSync.blockSnapDesc": { 'zh-CN': "每次导入或云恢复前自动留存，保留最近 10 份本地快照", 'zh-TW': "每次匯入或雲端還原前自動留存，保留最近 10 份本機快照", en: "Automatically saved before every import or cloud pull. Keeps the last 10 snapshots" },
  "cfgSync.snapExpand": { 'zh-CN': "查看快照 ({count})", 'zh-TW': "檢視快照 ({count})", en: "View Snapshots ({count})" },
  "cfgSync.snapCollapse": { 'zh-CN': "收起快照", 'zh-TW': "收起快照", en: "Hide Snapshots" },
  "cfgSync.snapRefreshBtn": { 'zh-CN': "刷新列表", 'zh-TW': "重新整理清單", en: "Refresh" },
  "cfgSync.snapEmpty": { 'zh-CN': "暂无本地安全快照，首次导入或恢复后将自动生成", 'zh-TW': "暫無本機安全快照，首次匯入或還原後將自動產生", en: "No local snapshots yet. One is created automatically before your first import or restore" },
  "cfgSync.snapLoading": { 'zh-CN': "正在读取本地快照列表...", 'zh-TW': "正在讀取本機快照清單...", en: "Loading local snapshots..." },
  "cfgSync.snapRestoreBtn": { 'zh-CN': "一键恢复", 'zh-TW': "一鍵還原", en: "Restore" },
  "cfgSync.snapRestoring": { 'zh-CN': "正在恢复快照 {id}...", 'zh-TW': "正在還原快照 {id}...", en: "Restoring snapshot {id}..." },
  "cfgSync.snapRestoredOk": { 'zh-CN': "已恢复快照 {id} 并刷新配置", 'zh-TW': "已還原快照 {id} 並重新整理設定", en: "Restored snapshot {id} and refreshed settings" },
  "cfgSync.snapReasonImport": { 'zh-CN': "导入前自动快照", 'zh-TW': "匯入前自動快照", en: "Pre-import snapshot" },
  "cfgSync.snapReasonPull": { 'zh-CN': "云恢复前自动快照", 'zh-TW': "雲端還原前自動快照", en: "Pre-pull snapshot" },
  "cfgSync.snapReasonManual": { 'zh-CN': "手动快照", 'zh-TW': "手動快照", en: "Manual snapshot" },
  "cfgSync.snapReasonRestore": { 'zh-CN': "恢复前自动快照", 'zh-TW': "還原前自動快照", en: "Pre-restore snapshot" },
  "cfgSync.section.settings": { 'zh-CN': "通用设置与偏好", 'zh-TW': "一般設定與偏好", en: "General Settings & Preferences" },
  "cfgSync.section.modulesConfig": { 'zh-CN': "模块开关与代理配置", 'zh-TW': "模組開關與代理設定", en: "Module Toggles & Proxy" },
  "cfgSync.section.userMetadata": { 'zh-CN': "会话标签与用户元数据", 'zh-TW': "工作階段標籤與使用者中繼資料", en: "Session Tags & User Metadata" },
  "cfgSync.section.externalModels": { 'zh-CN': "外部模型与提供方", 'zh-TW': "外部模型與提供方", en: "External Models & Providers" },
  "cfgSync.section.customThemes": { 'zh-CN': "主题与配色方案", 'zh-TW': "主題與配色方案", en: "Themes & Color Palettes" },
  "cfgSync.section.accounts": { 'zh-CN': "账号配置与凭据", 'zh-TW': "帳號設定與憑證", en: "Account Config & Credentials" },
  "cfgSync.section.webhook": { 'zh-CN': "Webhook 通知规则", 'zh-TW': "Webhook 通知規則", en: "Webhook Notification Rules" },
  "cfgSync.err.bridgeUnavailable": { 'zh-CN': "本地服务桥接暂不可用，请确认客户端连接正常", 'zh-TW': "本機服務橋接暫時無法使用，請確認用戶端連線正常", en: "Local service bridge unavailable. Please check client connection" },
  "cfgSync.err.requestFailed": { 'zh-CN': "操作未完成: {reason}", 'zh-TW': "操作未完成: {reason}", en: "Operation failed: {reason}" },
  "remoteMcp.secTitle": { 'zh-CN': "手机端 Remote Control 多账号 MCP 联动", 'zh-TW': "手機端 Remote Control 多帳號 MCP 連動", en: "Mobile Remote Control Multi-Account MCP" },
  "remoteMcp.secDesc": { 'zh-CN': "控制手机端 Remote Control 会话通过本机 MCP 访问多账号配额与执行远程切号的权限边界", 'zh-TW': "控制手機端 Remote Control 工作階段透過本機 MCP 存取多帳號配額與執行遠端切號的權限邊界", en: "Control how mobile Remote Control sessions access multi-account quota data and remote switching via local MCP" },
  "remoteMcp.readToggleTitle": { 'zh-CN': "允许读取脱敏多账号配额面板（安全只读）", 'zh-TW': "允許讀取脫敏多帳號配額面板（安全唯讀）", en: "Allow reading sanitized multi-account quota panel (read-only)" },
  "remoteMcp.readToggleDesc": { 'zh-CN': "默认仅开放脱敏余量与状态查询，不暴露完整邮箱、Cookie 或认证令牌", 'zh-TW': "預設僅開放脫敏餘量與狀態查詢，不暴露完整信箱、Cookie 或認證權杖", en: "Exposes sanitized remaining quota and status only without full emails, cookies, or tokens" },
  "remoteMcp.switchToggleTitle": { 'zh-CN': "允许手机端二次确认触发电脑切号与 Webhook 通知", 'zh-TW': "允許手機端二次確認觸發電腦切號與 Webhook 通知", en: "Allow mobile two-step confirmed desktop account switch & Webhook alerts" },
  "remoteMcp.switchToggleDesc": { 'zh-CN': "需手机端明确二次确认后才执行本机切号、拉起备用账号 Remote Control 并推送 Webhook 通知", 'zh-TW': "需手機端明確二次確認後才執行本機切號、啟動備用帳號 Remote Control 並推送 Webhook 通知", en: "Executes local switching, launches standby Remote Control, and pushes Webhook alerts only after explicit mobile confirmation" },
  "remoteMcp.saveOk": { 'zh-CN': "手机端 Remote Control 联动权限已保存", 'zh-TW': "手機端 Remote Control 連動權限已儲存", en: "Mobile Remote Control MCP permissions saved" },
  "remoteMcp.saveErr": { 'zh-CN': "权限保存失败: {reason}", 'zh-TW': "權限儲存失敗: {reason}", en: "Failed to save permissions: {reason}" },
  "sessionStorageUi.pillAria": { 'zh-CN': "当前会话本地磁盘占用 {size}", 'zh-TW': "目前工作階段本機磁碟佔用 {size}", en: "Current session local storage {size}" },
  "sessionStorageUi.popoverTitle": { 'zh-CN': "当前会话磁盘占用明细", 'zh-TW': "目前工作階段磁碟佔用明細", en: "Session Disk Usage Breakdown" },
  "sessionStorageUi.filesCount": { 'zh-CN': "{count} 个文件", 'zh-TW': "{count} 個檔案", en: "{count} files" },
  "sessionStorageUi.catTranscript": { 'zh-CN': "对话记录", 'zh-TW': "對話紀錄", en: "Transcripts" },
  "sessionStorageUi.catMedia": { 'zh-CN': "附件图片视频", 'zh-TW': "附件圖片影片", en: "Media & Attachments" },
  "sessionStorageUi.catTemp": { 'zh-CN': "系统临时日志", 'zh-TW': "系統暫存日誌", en: "System Temp Logs" },
  "sessionStorageUi.catArtifact": { 'zh-CN': "产物与其他", 'zh-TW': "產物與其他", en: "Artifacts & Others" },
  "sessionStorageUi.protectedTag": { 'zh-CN': "受保护", 'zh-TW': "受保護", en: "Protected" },
  "sessionStorageUi.reclaimableTag": { 'zh-CN': "可回收 {size}", 'zh-TW': "可回收 {size}", en: "Reclaimable {size}" },
  "sessionStorageUi.openCenterBtn": { 'zh-CN': "打开存储清理中心", 'zh-TW': "開啟儲存空間清理中心", en: "Open Storage Cleanup Center" },
  "sessionStorageUi.modalTitle": { 'zh-CN': "存储清理中心", 'zh-TW': "儲存空間清理中心", en: "Storage Cleanup Center" },
  "sessionStorageUi.modalSubtitle": { 'zh-CN': "按四分类统计全部本地会话磁盘空间，仅回收过期临时日志与草稿，保留全部核心对话记录与产物", 'zh-TW': "依四分類統計全部本機工作階段磁碟空間，僅回收過期暫存日誌與草稿，保留全部核心對話紀錄與產物", en: "Inspect local disk usage across all sessions and safely reclaim expired temp logs & scratch files while keeping all transcripts and artifacts" },
  "sessionStorageUi.rescanBtn": { 'zh-CN': "重新扫描", 'zh-TW': "重新掃描", en: "Rescan" },
  "sessionStorageUi.rescanAria": { 'zh-CN': "重新扫描本地会话存储", 'zh-TW': "重新掃描本機工作階段儲存空間", en: "Rescan local session storage" },
  "sessionStorageUi.closeAria": { 'zh-CN': "关闭存储清理中心", 'zh-TW': "關閉儲存空間清理中心", en: "Close Storage Cleanup Center" },
  "sessionStorageUi.overviewTotalLabel": { 'zh-CN': "本地全部会话总占用", 'zh-TW': "本機全部工作階段總佔用", en: "Total Session Storage" },
  "sessionStorageUi.overviewSessionCount": { 'zh-CN': "共 {count} 个会话 · {files} 个文件", 'zh-TW': "共 {count} 個工作階段 · {files} 個檔案", en: "{count} sessions · {files} files" },
  "sessionStorageUi.overviewReclaimLabel": { 'zh-CN': "可安全无损回收的临时空间", 'zh-TW': "可安全無損回收的暫存空間", en: "Safely Reclaimable Temp Space" },
  "sessionStorageUi.overviewReclaimHint": { 'zh-CN': "过期截断命令输出与 scratch 草稿", 'zh-TW': "過期截斷命令輸出與 scratch 暫存檔", en: "Expired command spill logs & scratch files" },
  "sessionStorageUi.overviewProtectedLabel": { 'zh-CN': "核心对话与产物保护空间", 'zh-TW': "核心對話與產物保護空間", en: "Protected Core & Artifacts" },
  "sessionStorageUi.overviewProtectedHint": { 'zh-CN': "对话账本、媒体附件与产物文档均受保护", 'zh-TW': "對話紀錄、媒體附件與產物文件均受保護", en: "Transcripts, media attachments, and artifacts stay untouched" },
  "sessionStorageUi.rankHeading": { 'zh-CN': "会话存储排行榜", 'zh-TW': "工作階段儲存空間排行榜", en: "Session Storage Leaderboard" },
  "sessionStorageUi.sortByTotal": { 'zh-CN': "按总占用", 'zh-TW': "依總佔用", en: "Total Size" },
  "sessionStorageUi.sortByMedia": { 'zh-CN': "按附件大小", 'zh-TW': "依附件大小", en: "Media Size" },
  "sessionStorageUi.sortByReclaimable": { 'zh-CN': "按可回收大小", 'zh-TW': "依可回收大小", en: "Reclaimable" },
  "sessionStorageUi.searchPlaceholder": { 'zh-CN': "搜索会话标题或 ID...", 'zh-TW': "搜尋工作階段標題或 ID...", en: "Filter by session title or ID..." },
  "sessionStorageUi.selectAllReclaimable": { 'zh-CN': "全选可回收会话", 'zh-TW': "全選可回收工作階段", en: "Select all reclaimable" },
  "sessionStorageUi.deselectAll": { 'zh-CN': "取消全选", 'zh-TW': "取消全選", en: "Clear selection" },
  "sessionStorageUi.rowMediaMeta": { 'zh-CN': "附件 {size}", 'zh-TW': "附件 {size}", en: "Media {size}" },
  "sessionStorageUi.rowReclaimMeta": { 'zh-CN': "可回收 {size}", 'zh-TW': "可回收 {size}", en: "Reclaimable {size}" },
  "sessionStorageUi.rowCleanMeta": { 'zh-CN': "无临时缓存可清理", 'zh-TW': "無暫存快取可清除", en: "No temp cache to clean" },
  "sessionStorageUi.emptySessions": { 'zh-CN': "暂无匹配的本地会话存储记录", 'zh-TW': "暫無相符的本機工作階段儲存紀錄", en: "No matching local session storage records" },
  "sessionStorageUi.selectedSummary": { 'zh-CN': "已勾选 {count} 个会话 · 预计可安全释放 {size}", 'zh-TW': "已勾選 {count} 個工作階段 · 預計可安全釋放 {size}", en: "{count} selected · Estimated {size} reclaimable" },
  "sessionStorageUi.reclaimActionBtn": { 'zh-CN': "安全回收选中会话的临时缓存（保留全部对话与产物，自动备份可撤销）", 'zh-TW': "安全回收所選工作階段的暫存快取（保留全部對話與產物，自動備份可還原）", en: "Safely Reclaim Temp Cache of Selected Sessions (Keeps Transcripts & Artifacts, Undoable Backup)" },
  "sessionStorageUi.reclaimingBusy": { 'zh-CN': "正在备份至回收保险箱并释放临时缓存...", 'zh-TW': "正在備份至回收保險箱並釋放暫存快取...", en: "Backing up to vault and reclaiming temp cache..." },
  "sessionStorageUi.reclaimDoneMsg": { 'zh-CN': "已安全释放 {size}（{files} 个临时文件），核心对话与产物完整保留", 'zh-TW': "已安全釋放 {size}（{files} 個暫存檔），核心對話與產物完整保留", en: "Safely reclaimed {size} ({files} temp files); all transcripts and artifacts preserved" },
  "sessionStorageUi.reclaimZeroMsg": { 'zh-CN': "所选会话当前没有符合过期条件的临时缓存文件", 'zh-TW': "所選工作階段目前沒有符合過期條件的暫存快取檔案", en: "No expired temp cache files matched in selected sessions" },
  "sessionStorageUi.reclaimErrorMsg": { 'zh-CN': "清理未完成：{reason}", 'zh-TW': "清除未完成：{reason}", en: "Cleanup did not finish: {reason}" },
  "sessionStorageUi.undoRestoreBtn": { 'zh-CN': "撤销并还原备份", 'zh-TW': "復原並還原備份", en: "Undo & Restore Backup" },
  "sessionStorageUi.restoringBusy": { 'zh-CN': "正在校验哈希并原位还原备份文件...", 'zh-TW': "正在校驗雜湊值並原位還原備份檔案...", en: "Verifying SHA-256 and restoring backup files..." },
  "sessionStorageUi.restoreDoneMsg": { 'zh-CN': "已从备份保险箱原位还原 {size}（{files} 个文件）", 'zh-TW': "已從備份保險箱原位還原 {size}（{files} 個檔案）", en: "Restored {size} ({files} files) from backup vault" },
  "sessionStorageUi.restoreErrorMsg": { 'zh-CN': "还原未完成：{reason}", 'zh-TW': "還原未完成：{reason}", en: "Restore did not finish: {reason}" },
  "sessionStorageUi.largeWarnTip": { 'zh-CN': "该会话磁盘占用超过 50 MB（{size}）", 'zh-TW': "此工作階段磁碟佔用超過 50 MB（{size}）", en: "Session storage exceeds 50 MB ({size})" },
  "sessionStorageUi.healthBarLabel": { 'zh-CN': "空间健康快诊", 'zh-TW': "儲存空間健康快診", en: "Storage Health Quick-Advisor" },
  "sessionStorageUi.healthGradeHealthy": { 'zh-CN': "清爽健康", 'zh-TW': "清爽健康", en: "Healthy" },
  "sessionStorageUi.healthGradeModerate": { 'zh-CN': "轻度膨胀", 'zh-TW': "輕度膨脹", en: "Moderate" },
  "sessionStorageUi.healthGradeBloated": { 'zh-CN': "空间膨胀", 'zh-TW': "空間膨脹", en: "Bloated" },
  "sessionStorageUi.healthDiagMetrics": { 'zh-CN': "巨型 {huge} 个 · 重度附件 {media} 个 · 可回收 {reclaim}", 'zh-TW': "巨型 {huge} 個 · 重度附件 {media} 個 · 可回收 {reclaim}", en: "{huge} huge · {media} media-heavy · {reclaim} reclaimable" },
  "sessionStorageUi.healthTopPrefix": { 'zh-CN': "前排大户: {items}", 'zh-TW': "佔用前排: {items}", en: "Top sessions: {items}" },
  "sessionStorageUi.filterHugeChip": { 'zh-CN': "仅看巨型会话 (>50MB)", 'zh-TW': "僅看巨型工作階段 (>50MB)", en: "Huge Only (>50MB)" },
  "sessionStorageUi.filterHugeChipWithCount": { 'zh-CN': "仅看巨型会话 (>50MB) · {count}", 'zh-TW': "僅看巨型工作階段 (>50MB) · {count}", en: "Huge Only (>50MB) · {count}" },
  "sessionStorageUi.copyHealthBtn": { 'zh-CN': "复制体检摘要", 'zh-TW': "複製健檢摘要", en: "Copy Health Summary" },
  "sessionStorageUi.copiedHealthBtn": { 'zh-CN': "已复制体检摘要", 'zh-TW': "已複製健檢摘要", en: "Copied Summary" },
  "sessionStorageUi.copiedHealthFeedback": { 'zh-CN': "已复制 Markdown 空间体检摘要（{count} 个会话，总占用 {size}）", 'zh-TW': "已複製 Markdown 儲存空間健檢摘要（{count} 個工作階段，總佔用 {size}）", en: "Copied Markdown storage health summary ({count} sessions, {size} total)" },
  "sessionStorageUi.heavyMediaTag": { 'zh-CN': "重度附件 {pct}%", 'zh-TW': "重度附件 {pct}%", en: "Heavy Media {pct}%" },
  "sessionStorageUi.emptyHugeSessions": { 'zh-CN': "当前没有超过 50 MB 的巨型会话", 'zh-TW': "目前沒有超過 50 MB 的巨型工作階段", en: "No huge sessions over 50 MB found" },
  "sessionStorageUi.mdTitle": { 'zh-CN': "# 会话存储与空间膨胀体检摘要", 'zh-TW': "# 工作階段儲存空間與膨脹健檢摘要", en: "# Session Storage & Bloat Health Summary" },
  "sessionStorageUi.mdGradeLine": { 'zh-CN': "- 健康分级: {grade} ({score}/100)", 'zh-TW': "- 健康分級: {grade} ({score}/100)", en: "- Health Grade: {grade} ({score}/100)" },
  "sessionStorageUi.mdTotalLine": { 'zh-CN': "- 本地会话总占用: {size}（{count} 个会话，{files} 个文件）", 'zh-TW': "- 本機工作階段總佔用: {size}（{count} 個工作階段，{files} 個檔案）", en: "- Total Disk Usage: {size} ({count} sessions, {files} files)" },
  "sessionStorageUi.mdReclaimLine": { 'zh-CN': "- 可无损回收临时日志: {size}（{sessions} 个会话）", 'zh-TW': "- 可無損回收暫存日誌: {size}（{sessions} 個工作階段）", en: "- Safely Reclaimable Temp Space: {size} ({sessions} sessions)" },
  "sessionStorageUi.mdHugeLine": { 'zh-CN': "- 巨型会话 (>50MB): {count} 个（合计 {size}）", 'zh-TW': "- 巨型工作階段 (>50MB): {count} 個（合計 {size}）", en: "- Huge Sessions (>50MB): {count} ({size} total)" },
  "sessionStorageUi.mdHeavyMediaLine": { 'zh-CN': "- 重度附件会话 (>=60% & >=10MB): {count} 个（附件合计 {size}）", 'zh-TW': "- 重度附件工作階段 (>=60% & >=10MB): {count} 個（附件合計 {size}）", en: "- Media-Heavy Sessions (>=60% & >=10MB): {count} ({size} media)" },
  "sessionStorageUi.mdTopHeading": { 'zh-CN': "## Top 3 空间占用会话", 'zh-TW': "## Top 3 儲存空間佔用工作階段", en: "## Top 3 Largest Sessions" },
  "sessionStorageUi.mdTopItem": { 'zh-CN': "- #{rank} {title}: {total}（附件 {media}，可回收 {reclaim}）", 'zh-TW': "- #{rank} {title}: {total}（附件 {media}，可回收 {reclaim}）", en: "- #{rank} {title}: {total} (Media {media}, Reclaimable {reclaim})" },
  "sessionStorageUi.copySessionSummaryTip": { 'zh-CN': "复制当前会话磁盘占用摘要", 'zh-TW': "複製目前工作階段磁碟佔用摘要", en: "Copy current session storage summary" },
  "sessionStorageUi.copiedSessionSummaryTip": { 'zh-CN': "已复制当前会话占用摘要", 'zh-TW': "已複製目前工作階段佔用摘要", en: "Copied session storage summary" },
  "sessionStorageUi.popoverDraftRow": { 'zh-CN': "输入框草稿备份", 'zh-TW': "輸入框草稿備份", en: "Composer Draft Backup" },
  "sessionStorageUi.popoverDraftVal": { 'zh-CN': "{size}", 'zh-TW': "{size}", en: "{size}" },
  "sessionStorageUi.popoverDraftValWithFiles": { 'zh-CN': "{files} 附件 · {size}", 'zh-TW': "{files} 附件 · {size}", en: "{files} files · {size}" },
  "sessionStorageUi.popoverClearDraftBtn": { 'zh-CN': "清理备份", 'zh-TW': "清除備份", en: "Clear Draft" },
  "sessionStorageUi.popoverClearingDraftBtn": { 'zh-CN': "清理中...", 'zh-TW': "清除中...", en: "Clearing..." },
  "sessionStorageUi.pluginDraftsLabel": { 'zh-CN': "输入框备份", 'zh-TW': "輸入框草稿備份", en: "Composer Drafts" },
  "sessionStorageUi.pluginDraftsSummaryWithOrphans": { 'zh-CN': "{count} 条（{size}，含 {files} 个附件；失效孤儿 {orphans} 条 {orphanSize}）", 'zh-TW': "{count} 筆（{size}，含 {files} 個附件；失效孤兒 {orphans} 筆 {orphanSize}）", en: "{count} drafts ({size}, {files} files; {orphans} orphans {orphanSize})" },
  "sessionStorageUi.pluginDraftsSummaryWithOrphansNoFiles": { 'zh-CN': "{count} 条（{size}；失效孤儿 {orphans} 条 {orphanSize}）", 'zh-TW': "{count} 筆（{size}；失效孤兒 {orphans} 筆 {orphanSize}）", en: "{count} drafts ({size}; {orphans} orphans {orphanSize})" },
  "sessionStorageUi.pluginDraftsSummaryClean": { 'zh-CN': "{count} 条（{size}，含 {files} 个附件）", 'zh-TW': "{count} 筆（{size}，含 {files} 個附件）", en: "{count} drafts ({size}, {files} files)" },
  "sessionStorageUi.pluginDraftsSummaryTextOnly": { 'zh-CN': "{count} 条（{size}）", 'zh-TW': "{count} 筆（{size}）", en: "{count} drafts ({size})" },
  "sessionStorageUi.pluginDraftsSummaryEmpty": { 'zh-CN': "暂无输入框备份", 'zh-TW': "暫無輸入框草稿備份", en: "No backed-up drafts" },
  "sessionStorageUi.pluginDraftsUnavailable": { 'zh-CN': "自选草稿目录当前不可用", 'zh-TW': "自選草稿目錄目前無法使用", en: "Custom draft folder unavailable" },
  "sessionStorageUi.pluginDraftsCustomTag": { 'zh-CN': "自选目录", 'zh-TW': "自選目錄", en: "Custom folder" },
  "sessionStorageUi.clearCurrentDraftBtn": { 'zh-CN': "清理当前会话草稿 ({size})", 'zh-TW': "清除目前工作階段草稿 ({size})", en: "Clear Current Draft ({size})" },
  "sessionStorageUi.clearCurrentDraftEmptyBtn": { 'zh-CN': "当前会话无草稿", 'zh-TW': "目前工作階段無草稿", en: "No Current Draft" },
  "sessionStorageUi.pruneOrphanDraftsBtn": { 'zh-CN': "清理孤儿草稿 ({count})", 'zh-TW': "清除孤兒草稿 ({count})", en: "Prune Orphan Drafts ({count})" },
  "sessionStorageUi.pruneOrphanDraftsEmptyBtn": { 'zh-CN': "无孤儿草稿", 'zh-TW': "無孤兒草稿", en: "No Orphan Drafts" },
  "sessionStorageUi.clearAllDraftsBtn": { 'zh-CN': "清空全部草稿", 'zh-TW': "清空全部草稿", en: "Clear All Drafts" },
  "sessionStorageUi.clearAllDraftsConfirmBtn": { 'zh-CN': "再次点击确认清空", 'zh-TW': "再次點擊確認清空", en: "Click Again to Clear" },
  "sessionStorageUi.reclaimDraftsBusy": { 'zh-CN': "正在清理输入框备份并释放磁盘空间...", 'zh-TW': "正在清除輸入框草稿備份並釋放磁碟空間...", en: "Cleaning composer draft backups and freeing disk space..." },
  "sessionStorageUi.reclaimCurrentDraftDoneMsg": { 'zh-CN': "已释放当前会话输入框备份（{size}），已自动备份可一键还原", 'zh-TW': "已釋放目前工作階段輸入框草稿備份（{size}），已自動備份可一鍵還原", en: "Reclaimed current session draft backup ({size}); undoable backup saved" },
  "sessionStorageUi.reclaimCurrentDraftDirectDoneMsg": { 'zh-CN': "已直接释放当前会话输入框备份（{size}，含大体积内容已跳过保险箱）", 'zh-TW': "已直接釋放目前工作階段輸入框草稿備份（{size}，含大型內容已略過保險箱）", en: "Directly freed current session draft backup ({size}; large backup skipped vault)" },
  "sessionStorageUi.reclaimSessionDraftDoneMsg": { 'zh-CN': "已释放该会话输入框备份（{size}），已自动备份可一键还原", 'zh-TW': "已釋放此工作階段輸入框草稿備份（{size}），已自動備份可一鍵還原", en: "Reclaimed session draft backup ({size}); undoable backup saved" },
  "sessionStorageUi.reclaimSessionDraftDirectDoneMsg": { 'zh-CN': "已直接释放该会话输入框备份（{size}，含大体积内容已跳过保险箱）", 'zh-TW': "已直接釋放此工作階段輸入框草稿備份（{size}，含大型內容已略過保險箱）", en: "Directly freed session draft backup ({size}; large backup skipped vault)" },
  "sessionStorageUi.reclaimOrphanDraftsDoneMsg": { 'zh-CN': "已清理 {count} 条失效孤儿草稿（释放 {size}），已自动备份可一键还原", 'zh-TW': "已清除 {count} 筆失效孤兒草稿（釋放 {size}），已自動備份可一鍵還原", en: "Pruned {count} orphan drafts ({size} reclaimed); undoable backup saved" },
  "sessionStorageUi.reclaimOrphanDraftsDirectDoneMsg": { 'zh-CN': "已直接清理 {count} 条失效孤儿草稿（释放 {size}）", 'zh-TW': "已直接清除 {count} 筆失效孤兒草稿（釋放 {size}）", en: "Directly pruned {count} orphan drafts ({size} reclaimed)" },
  "sessionStorageUi.reclaimAllDraftsDoneMsg": { 'zh-CN': "已清空全部 {count} 条输入框草稿（释放 {size}），已自动备份可一键还原", 'zh-TW': "已清空全部 {count} 筆輸入框草稿（釋放 {size}），已自動備份可一鍵還原", en: "Cleared all {count} composer drafts ({size} reclaimed); undoable backup saved" },
  "sessionStorageUi.reclaimAllDraftsDirectDoneMsg": { 'zh-CN': "已直接清空全部 {count} 条输入框草稿（释放 {size}）", 'zh-TW': "已直接清空全部 {count} 筆輸入框草稿（釋放 {size}）", en: "Directly cleared all {count} composer drafts ({size} reclaimed)" },
  "sessionStorageUi.reclaimDraftsZeroMsg": { 'zh-CN': "当前没有需要清理的输入框备份", 'zh-TW': "目前沒有需要清除的輸入框草稿備份", en: "No composer draft backups needed cleanup" },
  "sessionStorageUi.restoreDraftsDoneMsg": { 'zh-CN': "已从备份保险箱还原 {count} 条输入框草稿（{size}）", 'zh-TW': "已從備份保險箱還原 {count} 筆輸入框草稿（{size}）", en: "Restored {count} composer drafts ({size}) from backup vault" },
  "sessionStorageUi.rowDraftPill": { 'zh-CN': "草稿 {size}", 'zh-TW': "草稿 {size}", en: "Draft {size}" },
  "sessionStorageUi.rowDraftPillWithFiles": { 'zh-CN': "草稿 {size} · {files} 附件", 'zh-TW': "草稿 {size} · {files} 附件", en: "Draft {size} · {files} files" },
  "sessionStorageUi.rowClearDraftBtn": { 'zh-CN': "清草稿", 'zh-TW': "清草稿", en: "Clear Draft" },
  "sessionStorageUi.sessionSwitchedAbortMsg": { 'zh-CN': "检测到活跃会话已切换，已取消本次清理并刷新为当前会话", 'zh-TW': "偵測到使用中工作階段已切換，已取消本次清除並重新整理為目前工作階段", en: "Active session switched; cleanup cancelled and refreshed to current session" },
  "sessionStorageUi.currentDraftTargetTitle": { 'zh-CN': "仅清理当前会话（{target}）的输入框草稿备份", 'zh-TW': "僅清除目前工作階段（{target}）的輸入框草稿備份", en: "Clear backed-up composer draft for current session ({target}) only" },
  "sessionStorageUi.newChatTargetLabel": { 'zh-CN': "新建对话", 'zh-TW': "新增對話", en: "New Chat" },
  "sessionStorageUi.clearCurrentDraftDisabledEmptyTip": { 'zh-CN': "当前会话暂无可清理的输入框草稿备份", 'zh-TW': "目前工作階段暫無可清除的輸入框草稿備份", en: "No backed-up composer draft in the current session" },
  "sessionStorageUi.clearCurrentDraftDisabledUnavailableTip": { 'zh-CN': "自选草稿目录当前不可用，无法清理单个会话草稿", 'zh-TW': "自選草稿目錄目前無法使用，無法清除單一工作階段草稿", en: "Custom draft folder is unavailable; cannot clear current session draft" },
  "sessionStorageUi.pruneOrphanDraftsDisabledEmptyTip": { 'zh-CN': "当前没有失效的孤儿草稿需要清理", 'zh-TW': "目前沒有失效的孤兒草稿需要清除", en: "No orphan drafts to prune" },
  "sessionStorageUi.pruneOrphanDraftsDisabledUnavailableTip": { 'zh-CN': "无法可靠枚举全部活跃会话，已暂时禁用孤儿草稿清理以保护有效草稿", 'zh-TW': "無法可靠列舉全部使用中工作階段，已暫時停用孤兒草稿清除以保護有效草稿", en: "Unable to reliably list active sessions; orphan draft pruning is temporarily disabled for safety" },
  "sessionStorageUi.clearAllDraftsDisabledEmptyTip": { 'zh-CN': "当前没有可清空的输入框草稿备份", 'zh-TW': "目前沒有可清空的輸入框草稿備份", en: "No composer draft backups to clear" },
  "sessionStorageUi.pluginBarLabel": { 'zh-CN': "插件写入与书签管控", 'zh-TW': "外掛寫入與書籤管理", en: "Plugin Storage & Bookmarks" },
  "sessionStorageUi.pluginSummaryWithOrphans": { 'zh-CN': "插件磁盘写入 {total} · 书签 {count} 条（{bmSize}，含 {orphans} 条失效孤儿书签 {orphanSize}）", 'zh-TW': "外掛磁碟寫入 {total} · 書籤 {count} 筆（{bmSize}，含 {orphans} 筆失效孤兒書籤 {orphanSize}）", en: "Plugin writes {total} · {count} bookmarks ({bmSize}, {orphans} orphans {orphanSize})" },
  "sessionStorageUi.pluginSummaryClean": { 'zh-CN': "插件磁盘写入 {total} · 书签 {count} 条（{bmSize}，全部有效）", 'zh-TW': "外掛磁碟寫入 {total} · 書籤 {count} 筆（{bmSize}，全部有效）", en: "Plugin writes {total} · {count} bookmarks ({bmSize}, all active)" },
  "sessionStorageUi.pluginSummaryEmpty": { 'zh-CN': "插件磁盘写入 {total} · 暂无持久化书签", 'zh-TW': "外掛磁碟寫入 {total} · 暫無持久化書籤", en: "Plugin writes {total} · No persisted bookmarks" },
  "sessionStorageUi.pruneOrphanBookmarksBtn": { 'zh-CN': "清理孤儿书签 ({count})", 'zh-TW': "清除孤兒書籤 ({count})", en: "Prune Orphans ({count})" },
  "sessionStorageUi.pruneOrphanBookmarksEmptyBtn": { 'zh-CN': "无孤儿书签", 'zh-TW': "無孤兒書籤", en: "No Orphans" },
  "sessionStorageUi.clearAllBookmarksBtn": { 'zh-CN': "清空全部书签", 'zh-TW': "清空全部書籤", en: "Clear All Bookmarks" },
  "sessionStorageUi.clearAllBookmarksConfirmBtn": { 'zh-CN': "再次点击确认清空", 'zh-TW': "再次點擊確認清空", en: "Click Again to Clear" },
  "sessionStorageUi.reclaimBookmarksBusy": { 'zh-CN': "正在备份至回收保险箱并清理书签...", 'zh-TW': "正在備份至回收保險箱並清除書籤...", en: "Backing up to vault and cleaning bookmarks..." },
  "sessionStorageUi.reclaimOrphanDoneMsg": { 'zh-CN': "已清理 {count} 条失效孤儿书签（释放 {size}），已自动备份可一键还原", 'zh-TW': "已清除 {count} 筆失效孤兒書籤（釋放 {size}），已自動備份可一鍵還原", en: "Pruned {count} orphan bookmarks ({size} reclaimed); undoable backup saved" },
  "sessionStorageUi.reclaimAllBookmarksDoneMsg": { 'zh-CN': "已清空全部 {count} 条持久化书签（释放 {size}），已自动备份可一键还原", 'zh-TW': "已清空全部 {count} 筆持久化書籤（釋放 {size}），已自動備份可一鍵還原", en: "Cleared all {count} persisted bookmarks ({size} reclaimed); undoable backup saved" },
  "sessionStorageUi.reclaimBookmarksZeroMsg": { 'zh-CN': "当前没有需要清理的持久化书签", 'zh-TW': "目前沒有需要清除的持久化書籤", en: "No persisted bookmarks needed cleanup" },
  "sessionStorageUi.restoreBookmarksDoneMsg": { 'zh-CN': "已从备份保险箱还原 {count} 条持久化书签（{size}）", 'zh-TW': "已從備份保險箱還原 {count} 筆持久化書籤（{size}）", en: "Restored {count} persisted bookmarks ({size}) from backup vault" },
  "sessionStorageUi.popoverBookmarkRow": { 'zh-CN': "持久化书签", 'zh-TW': "持久化書籤", en: "Persisted Bookmarks" },
  "sessionStorageUi.popoverBookmarkVal": { 'zh-CN': "{count} 条 · {size}", 'zh-TW': "{count} 筆 · {size}", en: "{count} items · {size}" },
  "sessionStorageUi.pruneOrphanBookmarksDisabledEmptyTip": { 'zh-CN': "当前没有失效的孤儿书签需要清理", 'zh-TW': "目前沒有失效的孤兒書籤需要清除", en: "No orphan bookmarks to prune" },
  "sessionStorageUi.pruneOrphanBookmarksDisabledUnavailableTip": { 'zh-CN': "无法可靠枚举全部活跃会话，已暂时禁用孤儿书签清理以保护有效书签", 'zh-TW': "無法可靠列舉全部使用中工作階段，已暫時停用孤兒書籤清除以保護有效書籤", en: "Unable to reliably list active sessions; orphan bookmark pruning is temporarily disabled for safety" },
  "sessionStorageUi.clearAllBookmarksDisabledEmptyTip": { 'zh-CN': "当前没有可清空的持久化书签", 'zh-TW': "目前沒有可清空的持久化書籤", en: "No persisted bookmarks to clear" },
  "sessionStorageUi.storageActionBusyOrUnavailableTip": { 'zh-CN': "清理任务执行中或本地存储服务暂不可用", 'zh-TW': "清除任務執行中或本機儲存服務暫時無法使用", en: "Cleanup in progress or local storage service unavailable" },
  "sessionStorageUi.errDraftConcurrentMod": { 'zh-CN': "检测到草稿在清理期间发生新编辑，已中止本次清理以保护最新草稿", 'zh-TW': "偵測到草稿在清除期間發生新編輯，已中止本次清除以保護最新草稿", en: "Draft was edited during cleanup; aborted to protect your latest draft" },
  "sessionStorageUi.errDraftLocationChanged": { 'zh-CN': "检测到草稿存储目录在清理期间发生迁移，已中止本次清理以保护数据", 'zh-TW': "偵測到草稿儲存目錄在清除期間發生遷移，已中止本次清除以保護資料", en: "Draft storage folder changed during cleanup; aborted to protect your data" },
  "sessionStorageUi.errDraftLockBusy": { 'zh-CN': "草稿存储目录正被占用，请稍候重试", 'zh-TW': "草稿儲存目錄正被佔用，請稍候重試", en: "Draft storage is currently locked by another operation; please retry shortly" },
  "sessionStorageUi.errReclaimInProgress": { 'zh-CN': "当前已有存储清理任务正在执行，请稍候重试", 'zh-TW': "目前已有儲存空間清除任務正在執行，請稍候重試", en: "Another storage cleanup task is already running; please retry shortly" },
  "sessionStorageUi.errVaultBusy": { 'zh-CN': "当前回收保险箱正在执行还原或清理操作，请稍候重试", 'zh-TW': "目前回收保險箱正在執行還原或清除操作，請稍候重試", en: "Backup vault is busy with another restore or cleanup operation; please retry shortly" },
  "sessionStorageUi.errActiveSessionsDiscoveryFailed": { 'zh-CN': "无法可靠枚举受管会话目录，已拒绝孤儿清理以保护有效数据", 'zh-TW': "無法可靠列舉受管工作階段目錄，已拒絕孤兒清除以保護有效資料", en: "Unable to reliably enumerate managed sessions; orphan cleanup refused to protect active data" },
  "sessionStorageUi.errScopeConversationMismatch": { 'zh-CN': "目标会话 ID 与草稿范围不一致，已拦截清理以防跨会话误删", 'zh-TW': "目標工作階段 ID 與草稿範圍不一致，已攔截清除以防跨工作階段誤刪", en: "Session ID and draft scope mismatch; cleanup blocked to prevent cross-session deletion" },
  "sessionStorageUi.errDraftRestorePathMismatch": { 'zh-CN': "草稿还原目录不在当前受管草稿目录下，已拒绝还原", 'zh-TW': "草稿還原目錄不在目前受管草稿目錄下，已拒絕還原", en: "Draft restore target is outside the active managed draft folder; restore refused" },
  "sessionStorageUi.errBlobDecompressLimit": { 'zh-CN': "备份数据块体积超出安全解压上限，已中止操作以保护数据", 'zh-TW': "備份資料區塊體積超出安全解壓上限，已中止操作以保護資料", en: "Backup blob exceeds the safe decompression size limit; operation aborted" },
  "sessionStorageUi.errOrphanDetectionUnavailable": { 'zh-CN': "无法可靠枚举活跃会话，孤儿检测暂不可用", 'zh-TW': "無法可靠列舉使用中工作階段，孤兒偵測暫時無法使用", en: "Active session discovery unavailable; orphan detection paused for safety" },
  "sessionStorageUi.errBookmarkRestorePathMismatch": { 'zh-CN': "书签还原目标路径不在当前受管书签目录下，已拒绝还原", 'zh-TW': "書籤還原目標路徑不在目前受管書籤目錄下，已拒絕還原", en: "Bookmark restore target is outside the managed bookmark folder; restore refused" },
  "sessionStorageUi.decorBarLabel": { 'zh-CN': "侧栏 PR 徽章缓存", 'zh-TW': "側欄 PR 徽章快取", en: "Sidebar PR Badge Cache" },
  "sessionStorageUi.decorSummaryWithOrphans": { 'zh-CN': "共 {count} 条缓存（{size}，含 {orphans} 条失效孤儿 {orphanSize}）", 'zh-TW': "共 {count} 筆快取（{size}，含 {orphans} 筆失效孤兒 {orphanSize}）", en: "{count} cached ({size}, {orphans} orphans {orphanSize})" },
  "sessionStorageUi.decorSummaryClean": { 'zh-CN': "共 {count} 条缓存（{size}，全部有效）", 'zh-TW': "共 {count} 筆快取（{size}，全部有效）", en: "{count} cached ({size}, all active)" },
  "sessionStorageUi.decorSummaryEmpty": { 'zh-CN': "暂无持久化 PR 徽章缓存", 'zh-TW': "暫無持久化 PR 徽章快取", en: "No persisted PR badge cache" },
  "sessionStorageUi.pruneOrphanDecorBtn": { 'zh-CN': "清理孤儿缓存 ({count})", 'zh-TW': "清理孤兒快取 ({count})", en: "Prune Orphans ({count})" },
  "sessionStorageUi.pruneOrphanDecorEmptyBtn": { 'zh-CN': "无孤儿缓存", 'zh-TW': "無孤兒快取", en: "No Orphans" },
  "sessionStorageUi.pruneOrphanDecorTip": { 'zh-CN': "清理已删除会话遗留的失效 PR 徽章缓存", 'zh-TW': "清理已刪除工作階段遺留的失效 PR 徽章快取", en: "Clean stale PR badge cache left over from deleted sessions" },
  "sessionStorageUi.pruneOrphanDecorDisabledTip": { 'zh-CN': "当前没有可清理的失效 PR 徽章缓存", 'zh-TW': "目前沒有可清理的失效 PR 徽章快取", en: "No stale PR badge cache to clean" },
  "sessionStorageUi.pruneOrphanDecorUnavailableTip": { 'zh-CN': "当前无法可靠枚举全部活跃会话，已暂停孤儿缓存清理以保护数据", 'zh-TW': "目前無法可靠列舉全部活躍工作階段，已暫停孤兒快取清理以保護資料", en: "Cannot reliably enumerate all active sessions; orphan cache cleanup paused to protect data" },
  "sessionStorageUi.clearAllDecorBtn": { 'zh-CN': "清空全部缓存", 'zh-TW': "清空全部快取", en: "Clear All Cache" },
  "sessionStorageUi.clearAllDecorConfirmBtn": { 'zh-CN': "再次点击确认清空", 'zh-TW': "再次點擊確認清空", en: "Click Again to Clear" },
  "sessionStorageUi.clearAllDecorTip": { 'zh-CN': "清空全部持久化 PR 徽章缓存（需二次点击确认）", 'zh-TW': "清空全部持久化 PR 徽章快取（需二次點擊確認）", en: "Clear all persisted PR badge cache (requires a second click to confirm)" },
  "sessionStorageUi.clearAllDecorDisabledTip": { 'zh-CN': "当前没有任何可清空的 PR 徽章缓存", 'zh-TW': "目前沒有任何可清空的 PR 徽章快取", en: "No persisted PR badge cache to clear" },
  "sessionStorageUi.reclaimDecorBusy": { 'zh-CN': "正在备份至回收保险箱并清理 PR 徽章缓存...", 'zh-TW': "正在備份至回收保險箱並清理 PR 徽章快取...", en: "Backing up to vault and cleaning PR badge cache..." },
  "sessionStorageUi.reclaimOrphanDecorDoneMsg": { 'zh-CN': "已清理 {count} 条失效孤儿 PR 徽章缓存（释放 {size}），已自动备份可一键还原", 'zh-TW': "已清理 {count} 筆失效孤兒 PR 徽章快取（釋放 {size}），已自動備份可一鍵還原", en: "Pruned {count} orphan PR badge cache entries ({size} reclaimed); undoable backup saved" },
  "sessionStorageUi.reclaimAllDecorDoneMsg": { 'zh-CN': "已清空全部 {count} 条 PR 徽章缓存（释放 {size}），已自动备份可一键还原", 'zh-TW': "已清空全部 {count} 筆 PR 徽章快取（釋放 {size}），已自動備份可一鍵還原", en: "Cleared all {count} PR badge cache entries ({size} reclaimed); undoable backup saved" },
  "sessionStorageUi.reclaimDecorZeroMsg": { 'zh-CN': "当前没有需要清理的 PR 徽章缓存", 'zh-TW': "目前沒有需要清理的 PR 徽章快取", en: "No PR badge cache needed cleanup" },
  "sessionStorageUi.restoreDecorDoneMsg": { 'zh-CN': "已从备份保险箱还原 {count} 条 PR 徽章缓存（{size}）", 'zh-TW': "已從備份保險箱還原 {count} 筆 PR 徽章快取（{size}）", en: "Restored {count} PR badge cache entries ({size}) from backup vault" },
  "sessionStorageUi.popoverDecorRow": { 'zh-CN': "PR 徽章缓存", 'zh-TW': "PR 徽章快取", en: "PR Badge Cache" },
  "sessionStorageUi.popoverDecorVal": { 'zh-CN': "{count} 条 · {size}", 'zh-TW': "{count} 筆 · {size}", en: "{count} items · {size}" },
  "sessionStorageUi.errDecorStoreReadFailed": { 'zh-CN': "无法安全读取 PR 徽章缓存文件，已中止操作以防数据丢失", 'zh-TW': "無法安全讀取 PR 徽章快取檔案，已中止操作以防資料遺失", en: "Could not safely read PR badge cache store; operation aborted to prevent data loss" },
  "sessionStorageUi.errDecorStoreCorrupted": { 'zh-CN': "PR 徽章缓存文件损坏且未隔离，已中止写入以保护原文件", 'zh-TW': "PR 徽章快取檔案損毀且未隔離，已中止寫入以保護原檔案", en: "PR badge cache file is corrupted and unquarantined; write aborted to protect original file" },
  "sessionStorageUi.errDecorReclaimFailed": { 'zh-CN': "PR 徽章缓存清理未完成，请稍后重试", 'zh-TW': "PR 徽章快取清理未完成，請稍後重試", en: "PR badge cache cleanup did not complete; please retry later" },
  "sessionStorageUi.errDecorRestorePathMismatch": { 'zh-CN': "PR 徽章缓存还原目标不在当前受管状态下，已拒绝还原", 'zh-TW': "PR 徽章快取還原目標不在目前受管目錄下，已拒絕還原", en: "PR badge cache restore target is outside the active managed state folder" },
  "sessionStorageUi.errBookmarksStoreReadFailed": { 'zh-CN': "无法安全读取书签文件，已中止操作以保护数据", 'zh-TW': "無法安全讀取書籤檔案，已中止操作以保護資料", en: "Unable to safely read the bookmark store; operation aborted to protect data" },
  "sessionStorageUi.errBookmarksStoreCorrupted": { 'zh-CN': "书签存储文件损坏且未能安全隔离，已拒绝覆盖原文件", 'zh-TW': "書籤儲存檔案損壞且未能安全隔離，已拒絕覆寫原檔案", en: "Bookmark store is corrupted and could not be quarantined; overwrite refused" },
  "sessionStorageUi.errBookmarksReclaimFailed": { 'zh-CN': "书签清理未能完成，请重试", 'zh-TW': "書籤清除未能完成，請重試", en: "Bookmark cleanup failed; please retry" },
  "sessionStorageUi.errDraftsBackendUnavailable": { 'zh-CN': "输入框草稿存储后端暂不可用", 'zh-TW': "輸入框草稿儲存後端暫時無法使用", en: "Composer draft storage backend is unavailable" },
  "sessionStorageUi.errDraftLocationUnavailable": { 'zh-CN': "自选草稿存储目录当前不可用，请检查目录是否已移除", 'zh-TW': "自選草稿儲存目錄目前無法使用，請檢查目錄是否已移除", en: "Custom draft storage folder is currently unavailable; check whether it was removed" },
  "sessionStorageUi.errDraftReclaimFailed": { 'zh-CN': "草稿清理未能完成，请重试", 'zh-TW': "草稿清除未能完成，請重試", en: "Draft cleanup failed; please retry" },
  "sessionStorageUi.errDraftRestoreFailed": { 'zh-CN': "草稿快照还原未能完成，请重试", 'zh-TW': "草稿快照還原未能完成，請重試", en: "Draft snapshot restore failed; please retry" },
  "sessionStorageUi.errSymlinkPathBlocked": { 'zh-CN': "检测到非受管符号链接路径，已拦截操作以保护本地文件", 'zh-TW': "偵測到非受管符號連結路徑，已攔截操作以保護本機檔案", en: "Unmanaged symbolic link path detected; operation blocked for safety" },
  "sessionStorageUi.errConfirmationRequired": { 'zh-CN': "请先明确确认后再执行存储清理操作", 'zh-TW': "請先明確確認後再執行儲存空間清除操作", en: "Explicit confirmation is required before running storage cleanup" },
  "sessionStorageUi.errTxAlreadyRestored": { 'zh-CN': "该备份事务已完成还原，无需重复操作", 'zh-TW': "此備份事務已完成還原，無需重複操作", en: "This backup transaction has already been restored" },
  "sessionStorageUi.errTxNotFound": { 'zh-CN': "未找到对应的备份还原记录", 'zh-TW': "找不到對應的備份還原紀錄", en: "Backup restore transaction was not found" },
  "sessionStorageUi.errManifestIntegrityFailed": { 'zh-CN': "保险箱备份清单完整性校验未通过，已拒绝还原", 'zh-TW': "保險箱備份清單完整性校驗未通過，已拒絕還原", en: "Vault backup manifest integrity check failed; restore refused" },
  "sessionStorageUi.errInvalidScopeOrSession": { 'zh-CN': "未提供有效的目标会话或草稿范围标识", 'zh-TW': "未提供有效的目標工作階段或草稿範圍識別碼", en: "No valid target session or draft scope was provided" },
  "sessionStorageUi.errExceedsVaultLimit": { 'zh-CN': "草稿体积超出保险箱单次备份上限", 'zh-TW': "草稿體積超出保險箱單次備份上限", en: "Draft size exceeds the vault single-backup limit" },
  "sessionStorageUi.errStorageServiceUnavailable": { 'zh-CN': "本地存储清理服务暂不可用，请重试", 'zh-TW': "本機儲存空間清除服務暫時無法使用，請重試", en: "Local storage cleanup service is unavailable; please retry" },
  "sessionStorageUi.reclaimDisabledTip": { 'zh-CN': "请先勾选包含可回收临时缓存的会话", 'zh-TW': "請先勾選包含可回收暫存快取的對話", en: "Select at least one session with reclaimable temp cache first" },
  "sessionStorageUi.clearCurrentDraftDisabledTip": { 'zh-CN': "当前会话暂无已保存的输入框草稿备份", 'zh-TW': "目前對話暫無已儲存的輸入框草稿備份", en: "No saved composer draft backup in the current session" },
  "sessionStorageUi.pruneOrphanDraftsTip": { 'zh-CN': "清理已删除会话遗留的失效孤儿草稿与未引用碎片", 'zh-TW': "清理已刪除對話遺留的失效孤兒草稿與未引用碎片", en: "Clean stale orphan drafts and unreferenced fragments from deleted sessions" },
  "sessionStorageUi.pruneOrphanDraftsDisabledTip": { 'zh-CN': "当前没有可清理的失效孤儿草稿", 'zh-TW': "目前沒有可清理的失效孤兒草稿", en: "No stale orphan composer drafts to clean" },
  "sessionStorageUi.pruneOrphanDraftsUnavailableTip": { 'zh-CN': "当前无法可靠枚举全部活跃会话，已暂停孤儿草稿清理以保护数据", 'zh-TW': "目前無法可靠列舉全部活躍對話，已暫停孤兒草稿清理以保護資料", en: "Cannot reliably enumerate all active sessions; orphan draft cleanup paused to protect data" },
  "sessionStorageUi.clearAllDraftsTip": { 'zh-CN': "清空全部输入框草稿备份（需二次点击确认）", 'zh-TW': "清空全部輸入框草稿備份（需二次點擊確認）", en: "Clear all composer draft backups (requires a second click to confirm)" },
  "sessionStorageUi.clearAllDraftsDisabledTip": { 'zh-CN': "当前没有任何可清空的输入框草稿备份", 'zh-TW': "目前沒有任何可清空的輸入框草稿備份", en: "No composer draft backups to clear" },
  "sessionStorageUi.errDraftConcurrentModification": { 'zh-CN': "检测到草稿在清理期间发生新编辑，已中止本次清理以保护最新草稿", 'zh-TW': "偵測到草稿在清理期間發生新編輯，已中止本次清理以保護最新草稿", en: "Draft was edited during cleanup; aborted to protect the latest content" },
  "sessionStorageUi.errDraftSnapshotReadFailed": { 'zh-CN': "读取草稿备份快照失败，已中止清理以保护原数据", 'zh-TW': "讀取草稿備份快照失敗，已中止清理以保護原資料", en: "Could not read draft backup snapshot; cleanup aborted to protect data" },
  "sessionStorageUi.errVaultOperationInProgress": { 'zh-CN': "当前备份保险箱正在执行其他清理或还原任务，请稍候重试", 'zh-TW': "目前備份保險箱正在執行其他清理或還原工作，請稍候重試", en: "Backup vault is busy with another cleanup or restore operation" },
  "sessionStorageUi.errTxRestoreInProgress": { 'zh-CN': "该备份事务正在还原中，请勿重复提交", 'zh-TW': "此備份交易正在還原中，請勿重複送出", en: "This backup transaction is already being restored" },
  "sessionStorageUi.errActiveSessionsRequired": { 'zh-CN': "缺少受管活跃会话列表，已拒绝执行孤儿清理以防误删", 'zh-TW': "缺少受管活躍對話清單，已拒絕執行孤兒清理以防誤刪", en: "Active managed session list is required before orphan cleanup" },
  "sessionStorageUi.errInvalidScopeKeys": { 'zh-CN': "未提供有效的目标会话或草稿标识", 'zh-TW': "未提供有效的目標對話或草稿識別", en: "No valid target session or draft scope identifier provided" },
  "sessionStorageUi.errInvalidReclaimMode": { 'zh-CN': "不支持的清理模式请求", 'zh-TW': "不支援的清理模式請求", en: "Unsupported cleanup mode requested" },
  "sessionStorageUi.errInvalidConversationIds": { 'zh-CN': "未提供有效的目标会话标识", 'zh-TW': "未提供有效的目標對話識別", en: "No valid target conversation identifier provided" },
  "sessionStorageUi.errInvalidTxId": { 'zh-CN': "无效的备份还原事务编号", 'zh-TW': "無效的備份還原交易編號", en: "Invalid backup restore transaction ID" },
  "sessionStorageUi.errVaultPathUnsafe": { 'zh-CN': "备份保险箱路径安全校验未通过，已拦截操作", 'zh-TW': "備份保險箱路徑安全校驗未通過，已攔截操作", en: "Backup vault path failed safety verification; operation blocked" },
  "sessionStorageUi.errManifestHashMismatch": { 'zh-CN': "备份保险箱清单完整性校验未通过", 'zh-TW': "備份保險箱清單完整性校驗未通過", en: "Backup manifest integrity check failed" },
  "sessionStorageUi.errTxStateStagingNotRestorable": { 'zh-CN': "该事务处于未提交残留状态，原文件未删除，无需还原", 'zh-TW': "此交易處於未提交殘留狀態，原檔案未刪除，無需還原", en: "Transaction is an uncommitted staging residual; original files are intact" },
  "sessionStorageUi.errTxStateNotRestorable": { 'zh-CN': "当前事务状态不允许执行还原", 'zh-TW': "目前交易狀態不允許執行還原", en: "Transaction state does not allow restore" },
  "sessionStorageUi.errBlobDecompressLimitExceeded": { 'zh-CN': "备份数据块体积超过安全解压上限，已中止操作", 'zh-TW': "備份資料區塊體積超過安全解壓上限，已中止操作", en: "Backup archive exceeds safe decompression size limit" },
  "sessionStorageUi.errSessionDirOutsideManagedBrain": { 'zh-CN': "还原目标不在当前受管会话目录下，已拦截操作", 'zh-TW': "還原目標不在目前受管對話目錄下，已攔截操作", en: "Restore target is outside the managed session directory" },
  "sessionStorageUi.errBusyOrUnavailable": { 'zh-CN': "存储清理服务当前正忙或暂不可用", 'zh-TW': "儲存空間清理服務目前忙碌中或暫時無法使用", en: "Storage cleanup service is busy or unavailable" },
  "sessionStorageUi.errOperationFailed": { 'zh-CN': "存储操作未完成，请稍后重试", 'zh-TW': "儲存空間操作未完成，請稍後重試", en: "Storage operation could not be completed" },
  "sessionStorageUi.pruneOrphanBookmarksTip": { 'zh-CN': "清理已删除会话遗留的失效孤儿书签", 'zh-TW': "清理已刪除對話遺留的失效孤兒書籤", en: "Clean stale orphan bookmarks left over from deleted sessions" },
  "sessionStorageUi.pruneOrphanBookmarksDisabledTip": { 'zh-CN': "当前没有可清理的失效孤儿书签", 'zh-TW': "目前沒有可清理的失效孤兒書籤", en: "No stale orphan bookmarks to clean" },
  "sessionStorageUi.pruneOrphanBookmarksUnavailableTip": { 'zh-CN': "当前无法可靠枚举全部活跃会话，已暂停孤儿书签清理以保护数据", 'zh-TW': "目前無法可靠列舉全部活躍對話，已暫停孤兒書籤清理以保護資料", en: "Cannot reliably enumerate all active sessions; orphan bookmark cleanup paused to protect data" },
  "sessionStorageUi.clearAllBookmarksTip": { 'zh-CN': "清空全部持久化书签（需二次点击确认）", 'zh-TW': "清空全部持久化書籤（需二次點擊確認）", en: "Clear all persisted bookmarks (requires a second click to confirm)" },
  "sessionStorageUi.clearAllBookmarksDisabledTip": { 'zh-CN': "当前没有任何可清空的持久化书签", 'zh-TW': "目前沒有任何可清空的持久化書籤", en: "No persisted bookmarks to clear" },
};

function tForLang(lang, key, vars = null) {
  const rawLang = lang || currentPanelLanguage;
  const norm = VALID_PANEL_LANGUAGES.has(rawLang) ? rawLang : normalizePanelLanguage(rawLang);
  const entry = PANEL_I18N[key];
  let text = key;
  if (entry) {
    if (_BASE_TRI_PANEL_LANGUAGES.has(norm)) {
      const globalReg = _readGlobalLocaleRegistry();
      const hasTriOverride = _hasExplicitLocaleOverride(norm)
        || Boolean(globalReg && Object.prototype.hasOwnProperty.call(globalReg, norm));
      const overrideVal = hasTriOverride ? lookupLocaleBundleValue(norm, key, null) : null;
      text = overrideVal !== null && overrideVal !== undefined
        ? overrideVal
        : (entry[norm] ?? entry.en ?? entry['zh-CN'] ?? key);
    } else {
      const locVal = lookupLocaleBundleValue(norm, key, entry.en);
      text = locVal !== null && locVal !== undefined ? locVal : (entry.en ?? entry['zh-CN'] ?? key);
    }
  } else {
    const directLoc = lookupLocaleBundleValue(norm, key, null);
    if (directLoc !== null && directLoc !== undefined) text = directLoc;
  }
  if (!vars || typeof vars !== 'object') {
    return RTL_PANEL_LANGUAGES.has(norm) ? _isolateRtlCached(text, norm) : text;
  }
  const rendered = _renderI18nTemplate(text, vars);
  return RTL_PANEL_LANGUAGES.has(norm) ? _isolateRtlCached(rendered, norm) : rendered;
}

function t(key, vars = null) {
  return tForLang(currentPanelLanguage, key, vars);
}

const _STATIC_I18N_ATTR_LIST = [
  'data-i18n',
  'data-i18n-html',
  'data-i18n-title',
  'data-i18n-aria',
  'data-i18n-aria-label',
  'data-i18n-color-label',
  'data-i18n-placeholder',
  'data-i18n-label',
  'data-i18n-tooltip'
];
const _STATIC_I18N_COMBINED_SELECTOR = '[data-i18n],[data-i18n-html],[data-i18n-title],[data-i18n-aria],[data-i18n-aria-label],[data-i18n-color-label],[data-i18n-placeholder],[data-i18n-label],[data-i18n-tooltip]';
const _staticI18nRootCache = typeof WeakMap === 'function' ? new WeakMap() : null;
const _hasWeakRefForI18n = typeof WeakRef === 'function';

function _collectStaticI18nEntriesForRealDom(rootNode) {
  const list = rootNode.querySelectorAll(_STATIC_I18N_COMBINED_SELECTOR);
  const entries = [];
  for (let i = 0; i < list.length; i++) {
    const node = list[i];
    if (!node || typeof node.getAttribute !== 'function') continue;
    const textKey = node.getAttribute('data-i18n') || '';
    const htmlKey = node.getAttribute('data-i18n-html') || '';
    const titleKey = node.getAttribute('data-i18n-title') || '';
    const ariaKey = node.getAttribute('data-i18n-aria') || '';
    const ariaLabelKey = node.getAttribute('data-i18n-aria-label') || '';
    const colorLabelKey = node.getAttribute('data-i18n-color-label') || '';
    const placeholderKey = node.getAttribute('data-i18n-placeholder') || '';
    const labelKey = node.getAttribute('data-i18n-label') || '';
    const tooltipKey = node.getAttribute('data-i18n-tooltip') || '';
    if (!textKey && !htmlKey && !titleKey && !ariaKey && !ariaLabelKey && !colorLabelKey && !placeholderKey && !labelKey && !tooltipKey) {
      continue;
    }
    entries.push({
      ref: _hasWeakRefForI18n ? new WeakRef(node) : null,
      node: _hasWeakRefForI18n ? null : node,
      textKey,
      htmlKey,
      titleKey,
      ariaKey,
      ariaLabelKey,
      colorLabelKey,
      placeholderKey,
      labelKey,
      tooltipKey
    });
  }
  return entries;
}

function _armStaticI18nOneShotInvalidator(rootNode, cacheEntry) {
  if (typeof MutationObserver !== 'function') return;
  if (typeof Node !== 'undefined' && !(rootNode instanceof Node)) return;
  try {
    if (cacheEntry.observer) {
      try { cacheEntry.observer.disconnect(); } catch { }
      cacheEntry.observer = null;
    }
    const mo = new MutationObserver(() => {
      cacheEntry.dirty = true;
      try { mo.disconnect(); } catch { }
      if (cacheEntry.observer === mo) cacheEntry.observer = null;
    });
    mo.observe(rootNode, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: _STATIC_I18N_ATTR_LIST
    });
    cacheEntry.observer = mo;
  } catch { }
}

function applyStaticPanelTranslations(rootNode = shadow) {
  if (!rootNode || typeof rootNode.querySelectorAll !== 'function') return;
  _syncGlobalLocaleBundles();
  const setAttrIfDiff = (node, attr, val) => {
    if (typeof node.getAttribute === 'function' && node.getAttribute(attr) === val) return;
    node.setAttribute(attr, val);
  };
  const isRealDomContainer = (
    _staticI18nRootCache !== null
    && typeof rootNode.childElementCount === 'number'
    && (rootNode.nodeType === 1 || rootNode.nodeType === 11)
  );
  if (isRealDomContainer) {
    const childCount = rootNode.childElementCount;
    const childNodesLen = rootNode.childNodes ? rootNode.childNodes.length : -1;
    let cached = _staticI18nRootCache.get(rootNode);
    const needsScan = (
      !cached
      || cached.dirty
      || cached.childCount !== childCount
      || cached.childNodesLen !== childNodesLen
    );
    if (cached && cached.observer) {
      try { cached.observer.disconnect(); } catch { }
      cached.observer = null;
    }
    if (needsScan) {
      cached = cached || { entries: [], dirty: false, childCount: -1, childNodesLen: -1, observer: null };
      cached.entries = _collectStaticI18nEntriesForRealDom(rootNode);
      cached.childCount = childCount;
      cached.childNodesLen = childNodesLen;
      cached.dirty = false;
      _staticI18nRootCache.set(rootNode, cached);
    }
    const entries = cached.entries;
    let staleDetected = false;
    const rootConnected = rootNode.isConnected !== false;
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      const node = item.ref ? item.ref.deref() : item.node;
      if (!node || (rootConnected && node.isConnected === false)) {
        staleDetected = true;
        continue;
      }
      if (item.textKey) {
        const next = t(item.textKey);
        if (node.textContent !== next) node.textContent = next;
      }
      if (item.htmlKey) {
        const next = t(item.htmlKey);
        if (node.innerHTML !== next) node.innerHTML = next;
      }
      if (item.titleKey) setAttrIfDiff(node, 'title', t(item.titleKey));
      if (item.ariaKey) setAttrIfDiff(node, 'aria-label', t(item.ariaKey));
      if (item.ariaLabelKey) setAttrIfDiff(node, 'aria-label', t(item.ariaLabelKey));
      if (item.colorLabelKey) setAttrIfDiff(node, 'data-color-label', t(item.colorLabelKey));
      if (item.placeholderKey) setAttrIfDiff(node, 'placeholder', t(item.placeholderKey));
      if (item.labelKey) setAttrIfDiff(node, 'label', t(item.labelKey));
      if (item.tooltipKey) setAttrIfDiff(node, 'data-tooltip', t(item.tooltipKey));
    }
    cached.childCount = rootNode.childElementCount;
    cached.childNodesLen = rootNode.childNodes ? rootNode.childNodes.length : -1;
    if (staleDetected) {
      cached.dirty = true;
    } else {
      cached.dirty = false;
      _armStaticI18nOneShotInvalidator(rootNode, cached);
    }
    return;
  }

  for (const node of rootNode.querySelectorAll('[data-i18n]')) {
    const key = node.getAttribute('data-i18n');
    if (key) {
      const next = t(key);
      if (node.textContent !== next) node.textContent = next;
    }
  }
  for (const node of rootNode.querySelectorAll('[data-i18n-html]')) {
    const key = node.getAttribute('data-i18n-html');
    if (key) {
      const next = t(key);
      if (node.innerHTML !== next) node.innerHTML = next;
    }
  }
  for (const node of rootNode.querySelectorAll('[data-i18n-title]')) {
    const key = node.getAttribute('data-i18n-title');
    if (key) setAttrIfDiff(node, 'title', t(key));
  }
  for (const node of rootNode.querySelectorAll('[data-i18n-aria]')) {
    const key = node.getAttribute('data-i18n-aria');
    if (key) setAttrIfDiff(node, 'aria-label', t(key));
  }
  for (const node of rootNode.querySelectorAll('[data-i18n-aria-label]')) {
    const key = node.getAttribute('data-i18n-aria-label');
    if (key) setAttrIfDiff(node, 'aria-label', t(key));
  }
  for (const node of rootNode.querySelectorAll('[data-i18n-color-label]')) {
    const key = node.getAttribute('data-i18n-color-label');
    if (key) setAttrIfDiff(node, 'data-color-label', t(key));
  }
  for (const node of rootNode.querySelectorAll('[data-i18n-placeholder]')) {
    const key = node.getAttribute('data-i18n-placeholder');
    if (key) setAttrIfDiff(node, 'placeholder', t(key));
  }
  for (const node of rootNode.querySelectorAll('[data-i18n-label]')) {
    const key = node.getAttribute('data-i18n-label');
    if (key) setAttrIfDiff(node, 'label', t(key));
  }
  for (const node of rootNode.querySelectorAll('[data-i18n-tooltip]')) {
    const key = node.getAttribute('data-i18n-tooltip');
    if (key) setAttrIfDiff(node, 'data-tooltip', t(key));
  }
}

const BACKEND_EXACT_TRANSLATIONS = {
  '未知错误': { 'zh-TW': '未知錯誤', en: 'Unknown error' },
  '无效的设置参数': { 'zh-TW': '無效的設定參數', en: 'Invalid settings payload' },
  '宿主暂不支持重启': { 'zh-TW': '宿主暫不支援重新啟動', en: 'Host restart is not supported' },
  '未检测到语言服务二进制文件': { 'zh-TW': '未偵測到語言服務二進位檔案', en: 'Language server binary not found' },
  '未检测到可用的语言服务目标文件': { 'zh-TW': '未偵測到可用的語言服務目標檔案', en: 'No language server binary target found' },
  '原版备份不存在': { 'zh-TW': '原版備份不存在', en: 'Original backup not found' },
  '当前已是原版，无需恢复': { 'zh-TW': '目前已經是原版，無需恢復', en: 'Already using the original binary' },
  '写入失败': { 'zh-TW': '寫入失敗', en: 'Write failed' },
  '未连接到宿主设置桥接': { 'zh-TW': '未連線到宿主設定橋接', en: 'Host settings bridge is not connected' },
  '尚未检测到可选模型，请先开启对话或等待列表读取。': { 'zh-TW': '尚未偵測到可選模型，請先開啟對話或等待清單讀取。', en: 'No models detected yet. Start a chat or wait for the list to load.' },
  '本地代理响应异常或目标不可达': { 'zh-TW': '本機代理回應異常或目標不可達', en: 'Local proxy error or target unreachable' },
  '代理状态检查失败': { 'zh-TW': '代理狀態檢查失敗', en: 'Failed to inspect proxy status' },
  '未找到可用的上下文写入模式或目标特征不完整': { 'zh-TW': '未找到可用的上下文寫入模式或目標特徵不完整', en: 'Context patch target signature is incomplete' },
  '当前架构暂不支持上下文补丁': { 'zh-TW': '目前架構暫不支援上下文修補', en: 'Context patching is unsupported on this architecture' },
  '提示词与标题槽位特征不完整': { 'zh-TW': '提示詞與標題槽位特徵不完整', en: 'Prompt/title binary slots not found or incomplete' },
  '后台尚未就绪': { 'zh-TW': '背景服務尚未就緒', en: 'Backend is not ready yet' },
  '读取超时': { 'zh-TW': '讀取逾時', en: 'Request timed out' },
  '完整重启 Antigravity 后启用附件扫描': { 'zh-TW': '完整重新啟動 Antigravity 後啟用附件掃描', en: 'Fully restart Antigravity to enable attachment scanning' },
  '扫描未返回有效结果': { 'zh-TW': '掃描未回傳有效結果', en: 'Scan returned no valid result' },
  '当前预览模式未连接到语言服务增强桥接，可通过 node cli.js enhance-status 查看或执行。': { 'zh-TW': '目前預覽模式未連線到語言服務增強橋接，可透過 node cli.js enhance-status 檢視或執行。', en: 'Enhance bridge unavailable in this mode. Use `node cli.js enhance-status` via CLI.' },
  '仅支持 Windows 平台重启后台语言服务': { 'zh-TW': '僅支援 Windows 平台重啟後台語言服務', en: 'Language server restart is only supported on Windows' },
  '当前操作系统或架构不支持 Windows PE64 内核原位补丁': { 'zh-TW': '目前作業系統或架構不支援 Windows PE64 核心原位修補', en: 'Windows PE64 in-place binary patching is unsupported on this OS/arch' },
  '未指定要应用的提示词档位、中文标题或上下文设置': { 'zh-TW': '未指定要套用的提示詞檔位、中文標題或上下文設定', en: 'No prompt tier, title mode, or context setting specified' },
  '未检测到本机已安装的 Antigravity 内核文件 (language_server.exe / agy.exe)': { 'zh-TW': '未偵測到本機已安裝的 Antigravity 核心檔案 (language_server.exe / agy.exe)', en: 'Local Antigravity binaries (language_server.exe / agy.exe) not found' },
  '未指定目标二进制文件路径，且未检测到默认安装目录。': { 'zh-TW': '未指定目標二進位檔案路徑，且未偵測到預設安裝目錄。', en: 'Target binary path not specified and default install directory not found' },
  '目标文件不存在，无法恢复': { 'zh-TW': '目標檔案不存在，無法恢復', en: 'Target file does not exist; cannot restore' },
  '原版备份文件已损坏或被篡改，无法执行还原。': { 'zh-TW': '原版備份檔案已損壞或遭竄改，無法執行還原。', en: 'Original backup checksum mismatch or corrupted; restore aborted' },
  '原版备份哈希校验不匹配，操作已中止。': { 'zh-TW': '原版備份雜湊校驗不匹配，操作已中止。', en: 'Original backup hash mismatch; operation aborted' },
  '未找到与当前版本匹配的原版备份或原始字节记录，为确保安全拒绝覆盖。': { 'zh-TW': '未找到與目前版本相符的原版備份或原始位元組記錄，為確保安全拒絕覆蓋。', en: 'No matching original backup or byte record found; overwrite aborted' },
  '缺少与当前版本匹配的原始字节记录或备份，无法安全切换回默认状态（已阻止盲写）。': { 'zh-TW': '缺少與目前版本相符的原始位元組記錄或備份，無法安全切換回預設狀態（已阻止盲寫）。', en: 'Missing matching original byte record or backup; safe restore aborted' },
  '当前客户端磁盘 ASAR 未注入汉化组件（或组件不完整）。由于客户端正在运行受系统文件保护，请完全退出 Antigravity 客户端后，在安装包目录运行 install.bat 完成注入。': {
    'zh-TW': '目前用戶端磁碟 ASAR 尚未注入漢化元件（或元件不完整）。由於用戶端執行中受系統檔案保護，請完全結束 Antigravity 用戶端後，在安裝包目錄執行 install.bat 完成注入。',
    en: 'Localization module is missing or incomplete in Antigravity app.asar. Because the running client locks its files, completely quit Antigravity and run install.bat from the package directory.'
  },
  '当前客户端磁盘 ASAR 未注入免 TUN 代理组件（或组件不完整）。由于客户端正在运行受系统文件保护，请完全退出 Antigravity 客户端后，在安装包目录运行 install.bat 完成注入。': {
    'zh-TW': '目前用戶端磁碟 ASAR 尚未注入免 TUN 代理元件（或元件不完整）。由於用戶端執行中受系統檔案保護，請完全結束 Antigravity 用戶端後，在安裝包目錄執行 install.bat 完成注入。',
    en: 'TUN-free proxy module is missing or incomplete in Antigravity app.asar. Because the running client locks its files, completely quit Antigravity and run install.bat from the package directory.'
  },
  '模块未注入，配置保持关闭': { 'zh-TW': '模組未注入，設定維持關閉', en: 'Module not injected; setting kept off' },
  '已更新并保存设置，重启客户端后生效': { 'zh-TW': '已更新並儲存設定，重啟用戶端後生效', en: 'Settings saved; restart Antigravity to take effect' },
  '已保存品牌标题设置，重启客户端后生效': { 'zh-TW': '已儲存品牌標題設定，重啟用戶端後生效', en: 'Brand title setting saved; restart Antigravity to take effect' },
  '已关闭配置，重启客户端后生效': { 'zh-TW': '已關閉設定，重啟用戶端後生效', en: 'Setting disabled; restart Antigravity to take effect' },
  '仅允许本机主聊天窗口': { 'zh-TW': '僅允許本機主聊天視窗', en: 'Local main chat window only' },
  '仅允许打开官方白名单链接（GitHub 仓库或作者署名主页）': { 'zh-TW': '僅允許開啟官方白名單連結（GitHub 倉庫或作者署名首頁）', en: 'Only allowlisted official links are allowed' },
  '入账失败': { 'zh-TW': '入帳失敗', en: 'Failed to record usage' },
  '代理地址为空或格式无效': { 'zh-TW': '代理位址為空或格式無效', en: 'Proxy URL is empty or invalid' },
  '代理端口可连接，但外网访问无响应，可能节点异常或未接通公网': { 'zh-TW': '代理連接埠可連線，但外網存取無回應，可能節點異常或未連通公網', en: 'Local proxy port is reachable, but public internet test timed out' },
  '未提供有效的目标二进制文件 (options.targets)': { 'zh-TW': '未提供有效的目標二進位檔案 (options.targets)', en: 'No valid target binary files provided (options.targets)' },
  '上下文长度必须为正安全整数（tokens）': { 'zh-TW': '上下文長度必須為正安全整數（tokens）', en: 'Context limit must be a positive safe integer (tokens)' },
  '上下文长度必须为纯正整数（tokens），不可包含小数或非数字字符': { 'zh-TW': '上下文長度必須為純正整數（tokens），不可包含小數或非數字字元', en: 'Context limit must contain digits only (positive integer tokens)' },
  '上下文长度超出安全整数范围': { 'zh-TW': '上下文長度超出安全整數範圍', en: 'Context limit exceeds safe integer range' },
  '无效的上下文长度输入类型': { 'zh-TW': '無效的上下文長度輸入類型', en: 'Invalid context limit input type' },
  '未知的模块标识': { 'zh-TW': '未知的模組識別碼', en: 'Unknown module identifier' },
  '不支持的代理协议': { 'zh-TW': '不支援的代理通訊協定', en: 'Unsupported proxy protocol' },
  '代理地址格式错误': { 'zh-TW': '代理位址格式錯誤', en: 'Invalid proxy URL format' },
  '本地代理端口检测异常': { 'zh-TW': '本機代理連接埠檢測異常', en: 'Local proxy port check error' },
  '外网连通性测试异常': { 'zh-TW': '外網連通性測試異常', en: 'Internet connectivity check error' },
  '无效的提示词档位参数': { 'zh-TW': '無效的提示詞檔位參數', en: 'Invalid prompt tier parameter' },
  '无效的中文标题补丁参数': { 'zh-TW': '無效的中文標題修補參數', en: 'Invalid Chinese title patch parameter' },
  '无效的上下文模式参数': { 'zh-TW': '無效的上下文模式參數', en: 'Invalid context mode parameter' },
  '指定的目标文件不存在': { 'zh-TW': '指定的目標檔案不存在', en: 'Target file does not exist' },
  '模型理论输入上限 = maxTokens - maxOutputTokens（动态默认按 max(maxOutputTokens, 40,000) 预留）': {
    'zh-TW': '模型理論輸入上限 = maxTokens - maxOutputTokens（動態預設依 max(maxOutputTokens, 40,000) 預留）',
    en: 'Model theoretical input cap = maxTokens - maxOutputTokens (Dynamic reserves max(maxOutputTokens, 40,000) by default)'
  },
  'IDE 仅返回总窗口但缺少 maxOutputTokens，无法推导模型理论输入上限': {
    'zh-TW': 'IDE 僅回傳總視窗但缺少 maxOutputTokens，無法推導模型理論輸入上限',
    en: 'IDE returned total window without maxOutputTokens; cannot derive theoretical input cap'
  },
  '磁盘配置已变更但运行中的客户端尚未重启，当前运行策略与可采纳上限待确认': {
    'zh-TW': '磁碟設定已變更但執行中的用戶端尚未重啟，目前執行策略與可採納上限待確認',
    en: 'Disk configuration changed but client has not restarted yet; active policy and limit pending confirmation'
  },
  '仅检测到磁盘配置，尚未确认运行中进程已加载该策略': {
    'zh-TW': '僅偵測到磁碟設定，尚未確認執行中程序已載入該策略',
    en: 'Disk configuration detected, but running process has not been confirmed to load this policy'
  },
  '检测到当前环境处于部分异常状态，运行策略上限未知': {
    'zh-TW': '偵測到目前環境處於部分異常狀態，執行策略上限未知',
    en: 'Partial or inconsistent environment state detected; runtime policy limit unknown'
  },
  '尚未获取或无法确认当前客户端运行策略，默认预算及目标采纳范围标为未知': {
    'zh-TW': '尚未取得或無法確認目前用戶端執行策略，預設預算及目標採納範圍標為未知',
    en: 'Client runtime policy unavailable or unconfirmed; default budget and adjustable range marked unknown'
  },
  '当前客户端运行于默认 256,000 tokens 限制': {
    'zh-TW': '目前用戶端執行於預設 256,000 tokens 限制',
    en: 'Client is running with the default 256,000 tokens limit'
  },
  '当前客户端已开启 Dynamic 动态跟随，按模型自身上限裁剪': {
    'zh-TW': '目前用戶端已開啟 Dynamic 動態跟隨，依模型自身上限裁剪',
    en: 'Client has Dynamic mode enabled; clipped to each model cap'
  },
  '请求发送失败': { 'zh-TW': '請求發送失敗', en: 'Request send failed' },
  '无法确定当前回复的轮次边界': { 'zh-TW': '無法確定目前回覆的輪次邊界', en: 'Unable to determine the turn boundary for this reply' },
  '轨迹数据为空，无法安全确认历史轮次边界': { 'zh-TW': '軌跡資料為空，無法安全確認歷史輪次邊界', en: 'Trajectory data is empty; cannot verify historical turn boundary' },
  '历史轮次边界与宿主轨迹不一致，已取消分支以防误建到最新一轮': { 'zh-TW': '歷史輪次邊界與宿主軌跡不一致，已取消分支以防誤建到最新一輪', en: 'Turn boundary mismatch with host trajectory; branching cancelled for safety' },
  '当前路由不在 Sidecar 面板允许调用白名单内': { 'zh-TW': '目前路由不在 Sidecar 面板允許呼叫白名單內', en: 'Route is not in the Sidecar panel allowlist' },
  '当前 IDE 宿主模式不支持该桌面端专属功能': { 'zh-TW': '目前 IDE 宿主模式不支援此桌面端專屬功能', en: 'This desktop-only feature is not supported in IDE host mode' },
  '独立看板服务未就绪': { 'zh-TW': '獨立看板服務未就緒', en: 'Standalone dashboard service is not ready' },
  '官方原生插件模式由 Antigravity 自动托管加载，无需启用外部 ASAR 恢复守护': { 'zh-TW': '官方原生外掛模式由 Antigravity 自動託管載入，無需啟用外部 ASAR 恢復守護', en: 'Official native plugin mode is managed automatically by Antigravity and does not need an external ASAR recovery daemon' },
  '官方原生插件模式无需启用外部宿主恢复守护': { 'zh-TW': '官方原生外掛模式無需啟用外部宿主恢復守護', en: 'Official native plugin mode does not need an external host recovery daemon' },
  '未找到常驻守护运行组件，请重新执行一次插件安装': { 'zh-TW': '未找到常駐守護執行元件，請重新執行一次外掛安裝', en: 'Persistent guard runtime component not found. Please reinstall the plugin once' },
  '未找到常驻守护所需的独立 Node 运行时': { 'zh-TW': '未找到常駐守護所需的獨立 Node 執行環境', en: 'Standalone Node runtime required by the persistent guard was not found' },
  '无效的更新代理模式，仅支持 auto、custom 或 direct': { 'zh-TW': '無效的更新代理模式，僅支援 auto、custom 或 direct', en: 'Invalid update proxy mode. Supported values: auto, custom, or direct' },
  '自定义更新代理地址不能为空，请填写有效代理地址或切换为自动/直连模式': { 'zh-TW': '自訂更新代理位址不能為空，請填寫有效代理位址或切換為自動/直連模式', en: 'Custom update proxy URL cannot be empty. Enter a valid proxy URL or switch to Auto/Direct' },
  '自动压缩等待时长必须为 0 到 180 的整数分钟': { 'zh-TW': '自動壓縮等待時長必須為 0 到 180 的整數分鐘', en: 'Auto-compact idle wait must be a whole number between 0 and 180 minutes' },
  "会话状态增量落盘失败": { 'zh-TW': "工作階段狀態增量寫入失敗", en: "Failed to persist incremental session status" },
  "会话状态文件锁冲突": { 'zh-TW': "工作階段狀態檔案鎖定衝突", en: "Session status file lock conflict" },
  "会话状态读写失败": { 'zh-TW': "工作階段狀態讀寫失敗", en: "Failed to read or write session status" },
  "写入会话状态文件失败": { 'zh-TW': "寫入工作階段狀態檔案失敗", en: "Failed to write session status file" },
  "读取会话状态文件失败": { 'zh-TW': "讀取工作階段狀態檔案失敗", en: "Failed to read session status file" },
  "检测到草稿在清理期间发生新编辑，已中止本次清理以保护最新草稿": { 'zh-TW': "偵測到草稿在清除期間發生新編輯，已中止本次清除以保護最新草稿", en: "Draft was edited during cleanup; aborted to protect your latest draft" },
  "检测到草稿在清理期间发生并发变更，已中止本次清理以保护最新草稿": { 'zh-TW': "偵測到草稿在清除期間發生並行變更，已中止本次清除以保護最新草稿", en: "Draft was edited during cleanup; aborted to protect your latest draft" },
  "检测到草稿存储目录在清理期间发生迁移，已中止本次清理以保护数据": { 'zh-TW': "偵測到草稿儲存目錄在清除期間發生遷移，已中止本次清除以保護資料", en: "Draft storage folder changed during cleanup; aborted to protect your data" },
  "当前已有存储清理任务正在执行，请稍候重试": { 'zh-TW': "目前已有儲存空間清除任務正在執行，請稍候重試", en: "Another storage cleanup task is already running; please retry shortly" },
  "当前回收站正在执行还原操作，请稍候重试清理": { 'zh-TW': "目前回收保險箱正在執行還原操作，請稍候重試清除", en: "Backup vault is busy with another restore or cleanup operation; please retry shortly" },
  "当前回收站正在执行清理操作，请稍候重试还原": { 'zh-TW': "目前回收保險箱正在執行清除操作，請稍候重試還原", en: "Backup vault is busy with another restore or cleanup operation; please retry shortly" },
  "无法可靠枚举受管会话目录，已拒绝清理孤儿草稿以防误删有效草稿": { 'zh-TW': "無法可靠列舉受管工作階段目錄，已拒絕清除孤兒草稿以防誤刪有效草稿", en: "Unable to reliably enumerate managed sessions; orphan cleanup refused to protect active data" },
  "缺少受管活跃会话列表，已拒绝清理孤儿草稿以防误删有效草稿": { 'zh-TW': "缺少受管使用中工作階段清單，已拒絕清除孤兒草稿以防誤刪有效草稿", en: "Unable to reliably enumerate managed sessions; orphan cleanup refused to protect active data" },
  "无法可靠枚举受管会话目录，已拒绝清理孤儿书签以防误删有效书签": { 'zh-TW': "無法可靠列舉受管工作階段目錄，已拒絕清除孤兒書籤以防誤刪有效書籤", en: "Unable to reliably enumerate managed sessions; orphan cleanup refused to protect active data" },
  "目标会话 ID 与草稿范围不一致，已拦截清理以防跨会话误删": { 'zh-TW': "目標工作階段 ID 與草稿範圍不一致，已攔截清除以防跨工作階段誤刪", en: "Session ID and draft scope mismatch; cleanup blocked to prevent cross-session deletion" },
  "目标草稿范围与会话 ID 不一致，已拦截清理以防跨会话误删": { 'zh-TW': "目標草稿範圍與工作階段 ID 不一致，已攔截清除以防跨工作階段誤刪", en: "Session ID and draft scope mismatch; cleanup blocked to prevent cross-session deletion" },
  "草稿还原目录不在当前受管草稿目录下": { 'zh-TW': "草稿還原目錄不在目前受管草稿目錄下", en: "Draft restore target is outside the active managed draft folder; restore refused" },
  "草稿还原目录缺失或非绝对路径，已拒绝还原": { 'zh-TW': "草稿還原目錄缺失或非絕對路徑，已拒絕還原", en: "Draft restore target is outside the active managed draft folder; restore refused" },
  "书签还原目标路径不在当前受管书签目录下": { 'zh-TW': "書籤還原目標路徑不在目前受管書籤目錄下", en: "Bookmark restore target is outside the managed bookmark folder; restore refused" },
  "草稿备份块体积超出安全解压上限": { 'zh-TW': "草稿備份區塊體積超出安全解壓上限", en: "Backup blob exceeds the safe decompression size limit; operation aborted" },
  "草稿备份块解压输出超过声明上限，已中止还原": { 'zh-TW': "草稿備份區塊解壓輸出超過宣告上限，已中止還原", en: "Backup blob exceeds the safe decompression size limit; operation aborted" },
  "草稿保险箱备份体积超出安全解压上限，已中止清理以保护原数据": { 'zh-TW': "草稿保險箱備份體積超出安全解壓上限，已中止清除以保護原資料", en: "Backup blob exceeds the safe decompression size limit; operation aborted" },
  "书签备份块体积超出安全解压上限": { 'zh-TW': "書籤備份區塊體積超出安全解壓上限", en: "Backup blob exceeds the safe decompression size limit; operation aborted" },
  "书签备份块解压输出超过声明上限，已中止还原": { 'zh-TW': "書籤備份區塊解壓輸出超過宣告上限，已中止還原", en: "Backup blob exceeds the safe decompression size limit; operation aborted" },
  "书签保险箱备份体积超出安全解压上限，已中止清理以保护原文件": { 'zh-TW': "書籤保險箱備份體積超出安全解壓上限，已中止清除以保護原檔案", en: "Backup blob exceeds the safe decompression size limit; operation aborted" },
  "输入框草稿存储后端不可用": { 'zh-TW': "輸入框草稿儲存後端無法使用", en: "Composer draft storage backend is unavailable" },
  "输入框草稿还原后端不可用": { 'zh-TW': "輸入框草稿還原後端無法使用", en: "Composer draft storage backend is unavailable" },
  "草稿快照还原失败": { 'zh-TW': "草稿快照還原失敗", en: "Draft snapshot restore failed; please retry" },
  "书签清理失败": { 'zh-TW': "書籤清除失敗", en: "Bookmark cleanup failed; please retry" },
  "无法安全读取书签文件，已中止清理以防数据丢失": { 'zh-TW': "無法安全讀取書籤檔案，已中止清除以防資料遺失", en: "Unable to safely read the bookmark store; operation aborted to protect data" },
  "执行输入框草稿清理必须显式确认 (confirmed === true)": { 'zh-TW': "執行輸入框草稿清除必須明確確認 (confirmed === true)", en: "Explicit confirmation is required before running storage cleanup" },
  "执行书签清理必须显式确认 (confirmed === true)": { 'zh-TW': "執行書籤清除必須明確確認 (confirmed === true)", en: "Explicit confirmation is required before running storage cleanup" },
  "执行存储清理必须显式确认 (confirmed === true)": { 'zh-TW': "執行儲存空間清除必須明確確認 (confirmed === true)", en: "Explicit confirmation is required before running storage cleanup" },
  "未提供有效的目标会话 ID": { 'zh-TW': "未提供有效的目標工作階段 ID", en: "No valid target session or draft scope was provided" },
  "未提供有效的目标会话或草稿标识": { 'zh-TW': "未提供有效的目標工作階段或草稿識別碼", en: "No valid target session or draft scope was provided" },
  "未提供有效的目标草稿标识": { 'zh-TW': "未提供有效的目標草稿識別碼", en: "No valid target session or draft scope was provided" },
  "未提供有效的目标草稿范围": { 'zh-TW': "未提供有效的目標草稿範圍", en: "No valid target session or draft scope was provided" },
  "保险箱备份清单完整性校验未通过": { 'zh-TW': "保險箱備份清單完整性校驗未通過", en: "Vault backup manifest integrity check failed; restore refused" },
  "保险箱备份清单缺少完整性校验哈希": { 'zh-TW': "保險箱備份清單缺少完整性校驗雜湊值", en: "Vault backup manifest integrity check failed; restore refused" },
  "sessions 模式不允许直接传入新建空白对话草稿标识，请改用 scopes 模式": { 'zh-TW': "sessions 模式不允許直接傳入新增空白對話草稿識別碼，請改用 scopes 模式", en: "New-chat draft scopes are not allowed in sessions mode; use scopes mode instead" },
  "草稿保险箱备份哈希校验不一致，已中止清理以保护原数据": { 'zh-TW': "草稿保險箱備份雜湊校驗不一致，已中止清除以保護原資料", en: "Draft vault backup hash mismatch; cleanup aborted to protect original data" },
  "草稿保险箱备份路径越界，已中止清理以保护原数据": { 'zh-TW': "草稿保險箱備份路徑越界，已中止清除以保護原資料", en: "Draft vault path safety check failed; cleanup aborted to protect original data" },
  "草稿保险箱目录安全校验未通过，已中止清理以保护原数据": { 'zh-TW': "草稿保險箱目錄安全校驗未通過，已中止清除以保護原資料", en: "Draft vault path safety check failed; cleanup aborted to protect original data" },
  "草稿保险箱落盘前安全校验未通过，已中止清理以保护原数据": { 'zh-TW': "草稿保險箱寫入前安全校驗未通過，已中止清除以保護原資料", en: "Draft vault path safety check failed; cleanup aborted to protect original data" },
  "草稿备份快照结构无效": { 'zh-TW': "草稿備份快照結構無效", en: "Draft backup snapshot format is invalid" },
  "书签保险箱备份哈希校验不一致，已中止清理以保护原文件": { 'zh-TW': "書籤保險箱備份雜湊校驗不一致，已中止清除以保護原檔案", en: "Bookmark vault backup hash mismatch; cleanup aborted to protect original file" },
  "书签路径安全校验未通过，已中止清理": { 'zh-TW': "書籤路徑安全校驗未通過，已中止清除", en: "Bookmark path safety check failed; cleanup aborted" },
  "书签路径锁内安全校验未通过，已中止清理": { 'zh-TW': "書籤路徑鎖內安全校驗未通過，已中止清除", en: "Bookmark path safety check failed; cleanup aborted" },
  "书签回滚落盘二次校验失败": { 'zh-TW': "書籤回滾寫入二次校驗失敗", en: "Bookmark post-write verification failed" },
  "书签还原落盘二次校验失败": { 'zh-TW': "書籤還原寫入二次校驗失敗", en: "Bookmark post-write verification failed" },
  "保险箱事务目录安全校验未通过": { 'zh-TW': "保險箱事務目錄安全校驗未通過", en: "Backup vault path safety check failed" },
  "保险箱事务路径越界拦截": { 'zh-TW': "保險箱事務路徑越界攔截", en: "Backup vault path safety check failed" },
  "保险箱数据块目录安全校验未通过": { 'zh-TW': "保險箱資料區塊目錄安全校驗未通過", en: "Backup vault path safety check failed" },
  "保险箱清单路径安全校验未通过": { 'zh-TW': "保險箱清單路徑安全校驗未通過", en: "Backup vault path safety check failed" },
  "draft_lock_failed": { 'zh-CN': "草稿存储目录正被占用，请稍候重试", 'zh-TW': "草稿儲存目錄正被佔用，請稍候重試", en: "Draft storage is currently locked by another operation; please retry shortly" },
  "DRAFT_LOCK_BUSY": { 'zh-CN': "草稿存储目录正被占用，请稍候重试", 'zh-TW': "草稿儲存目錄正被佔用，請稍候重試", en: "Draft storage is currently locked by another operation; please retry shortly" },
  "DRAFT_CONCURRENT_MODIFICATION": { 'zh-CN': "检测到草稿在清理期间发生新编辑，已中止本次清理以保护最新草稿", 'zh-TW': "偵測到草稿在清除期間發生新編輯，已中止本次清除以保護最新草稿", en: "Draft was edited during cleanup; aborted to protect your latest draft" },
  "DRAFT_LOCATION_CHANGED": { 'zh-CN': "检测到草稿存储目录在清理期间发生迁移，已中止本次清理以保护数据", 'zh-TW': "偵測到草稿儲存目錄在清除期間發生遷移，已中止本次清除以保護資料", en: "Draft storage folder changed during cleanup; aborted to protect your data" },
  "DRAFT_LOCATION_UNAVAILABLE": { 'zh-CN': "自选草稿存储目录当前不可用，请检查目录是否已移除", 'zh-TW': "自選草稿儲存目錄目前無法使用，請檢查目錄是否已移除", en: "Custom draft storage folder is currently unavailable; check whether it was removed" },
  "DRAFTS_BACKEND_UNAVAILABLE": { 'zh-CN': "输入框草稿存储后端暂不可用", 'zh-TW': "輸入框草稿儲存後端暫時無法使用", en: "Composer draft storage backend is unavailable" },
  "DRAFT_RECLAIM_FAILED": { 'zh-CN': "草稿清理未能完成，请重试", 'zh-TW': "草稿清除未能完成，請重試", en: "Draft cleanup failed; please retry" },
  "DRAFT_RESTORE_FAILED": { 'zh-CN': "草稿快照还原未能完成，请重试", 'zh-TW': "草稿快照還原未能完成，請重試", en: "Draft snapshot restore failed; please retry" },
  "DRAFT_RESTORE_PATH_MISMATCH": { 'zh-CN': "草稿还原目录不在当前受管草稿目录下，已拒绝还原", 'zh-TW': "草稿還原目錄不在目前受管草稿目錄下，已拒絕還原", en: "Draft restore target is outside the active managed draft folder; restore refused" },
  "DRAFT_SNAPSHOT_READ_FAILED": { 'zh-CN': "读取草稿快照失败", 'zh-TW': "讀取草稿快照失敗", en: "Failed to read draft snapshot" },
  "draft_snapshot_read_failed": { 'zh-CN': "读取草稿快照失败", 'zh-TW': "讀取草稿快照失敗", en: "Failed to read draft snapshot" },
  "SCOPE_CONVERSATION_MISMATCH": { 'zh-CN': "目标会话 ID 与草稿范围不一致，已拦截清理以防跨会话误删", 'zh-TW': "目標工作階段 ID 與草稿範圍不一致，已攔截清除以防跨工作階段誤刪", en: "Session ID and draft scope mismatch; cleanup blocked to prevent cross-session deletion" },
  "RECLAIM_IN_PROGRESS": { 'zh-CN': "当前已有存储清理任务正在执行，请稍候重试", 'zh-TW': "目前已有儲存空間清除任務正在執行，請稍候重試", en: "Another storage cleanup task is already running; please retry shortly" },
  "VAULT_OPERATION_IN_PROGRESS": { 'zh-CN': "当前回收保险箱正在执行还原或清理操作，请稍候重试", 'zh-TW': "目前回收保險箱正在執行還原或清除操作，請稍候重試", en: "Backup vault is busy with another restore or cleanup operation; please retry shortly" },
  "ACTIVE_SESSIONS_DISCOVERY_FAILED": { 'zh-CN': "无法可靠枚举受管会话目录，已拒绝孤儿清理以保护有效数据", 'zh-TW': "無法可靠列舉受管工作階段目錄，已拒絕孤兒清除以保護有效資料", en: "Unable to reliably enumerate managed sessions; orphan cleanup refused to protect active data" },
  "ACTIVE_SESSIONS_REQUIRED": { 'zh-CN': "无法可靠枚举受管会话目录，已拒绝孤儿清理以保护有效数据", 'zh-TW': "無法可靠列舉受管工作階段目錄，已拒絕孤兒清除以保護有效資料", en: "Unable to reliably enumerate managed sessions; orphan cleanup refused to protect active data" },
  "ACTIVE_SESSION_IDS_REQUIRED": { 'zh-CN': "无法可靠枚举受管会话目录，已拒绝孤儿清理以保护有效数据", 'zh-TW': "無法可靠列舉受管工作階段目錄，已拒絕孤兒清除以保護有效資料", en: "Unable to reliably enumerate managed sessions; orphan cleanup refused to protect active data" },
  "BLOB_DECOMPRESS_LIMIT_EXCEEDED": { 'zh-CN': "备份数据块体积超出安全解压上限，已中止操作以保护数据", 'zh-TW': "備份資料區塊體積超出安全解壓上限，已中止操作以保護資料", en: "Backup blob exceeds the safe decompression size limit; operation aborted" },
  "BOOKMARK_RESTORE_PATH_MISMATCH": { 'zh-CN': "书签还原目标路径不在当前受管书签目录下，已拒绝还原", 'zh-TW': "書籤還原目標路徑不在目前受管書籤目錄下，已拒絕還原", en: "Bookmark restore target is outside the managed bookmark folder; restore refused" },
  "BOOKMARKS_STORE_READ_FAILED": { 'zh-CN': "无法安全读取书签文件，已中止操作以保护数据", 'zh-TW': "無法安全讀取書籤檔案，已中止操作以保護資料", en: "Unable to safely read the bookmark store; operation aborted to protect data" },
  "BOOKMARKS_STORE_CORRUPTED_UNQUARANTINED": { 'zh-CN': "书签存储文件损坏且未能安全隔离，已拒绝覆盖原文件", 'zh-TW': "書籤儲存檔案損壞且未能安全隔離，已拒絕覆寫原檔案", en: "Bookmark store is corrupted and could not be quarantined; overwrite refused" },
  "BOOKMARKS_RECLAIM_FAILED": { 'zh-CN': "书签清理未能完成，请重试", 'zh-TW': "書籤清除未能完成，請重試", en: "Bookmark cleanup failed; please retry" },
  "BOOKMARKS_PRUNE_FAILED": { 'zh-CN': "书签清理未能完成，请重试", 'zh-TW': "書籤清除未能完成，請重試", en: "Bookmark cleanup failed; please retry" },
  "BOOKMARKS_WRITE_FAILED": { 'zh-CN': "书签写入磁盘失败", 'zh-TW': "書籤寫入磁碟失敗", en: "Failed to write bookmark store" },
  "SYMLINK_PATH_BLOCKED": { 'zh-CN': "检测到非受管符号链接路径，已拦截操作以保护本地文件", 'zh-TW': "偵測到非受管符號連結路徑，已攔截操作以保護本機檔案", en: "Unmanaged symbolic link path detected; operation blocked for safety" },
  "CONFIRMATION_REQUIRED": { 'zh-CN': "请先明确确认后再执行存储清理操作", 'zh-TW': "請先明確確認後再執行儲存空間清除操作", en: "Explicit confirmation is required before running storage cleanup" },
  "EXCEEDS_VAULT_LIMIT": { 'zh-CN': "草稿体积超出保险箱单次备份上限", 'zh-TW': "草稿體積超出保險箱單次備份上限", en: "Draft size exceeds the vault single-backup limit" },
  "MANIFEST_HASH_MISMATCH": { 'zh-CN': "保险箱备份清单完整性校验未通过，已拒绝还原", 'zh-TW': "保險箱備份清單完整性校驗未通過，已拒絕還原", en: "Vault backup manifest integrity check failed; restore refused" },
  "TX_ALREADY_RESTORED": { 'zh-CN': "该备份事务已完成还原，无需重复操作", 'zh-TW': "此備份事務已完成還原，無需重複操作", en: "This backup transaction has already been restored" },
  "TX_NOT_FOUND": { 'zh-CN': "未找到对应的备份还原记录", 'zh-TW': "找不到對應的備份還原紀錄", en: "Backup restore transaction was not found" },
  "INVALID_SCOPE_KEYS": { 'zh-CN': "未提供有效的目标会话或草稿范围标识", 'zh-TW': "未提供有效的目標工作階段或草稿範圍識別碼", en: "No valid target session or draft scope was provided" },
  "INVALID_CONVERSATION_IDS": { 'zh-CN': "未提供有效的目标会话或草稿范围标识", 'zh-TW': "未提供有效的目標工作階段或草稿範圍識別碼", en: "No valid target session or draft scope was provided" },
  "session_storage_stats_failed": { 'zh-CN': "本地存储清理服务暂不可用，请重试", 'zh-TW': "本機儲存空間清除服務暫時無法使用，請重試", en: "Local storage cleanup service is unavailable; please retry" },
  "session_storage_stats_unavailable": { 'zh-CN': "本地存储清理服务暂不可用，请重试", 'zh-TW': "本機儲存空間清除服務暫時無法使用，請重試", en: "Local storage cleanup service is unavailable; please retry" },
  "session_storage_reclaim_failed": { 'zh-CN': "本地存储清理服务暂不可用，请重试", 'zh-TW': "本機儲存空間清除服務暫時無法使用，請重試", en: "Local storage cleanup service is unavailable; please retry" },
  "session_storage_reclaim_unavailable": { 'zh-CN': "本地存储清理服务暂不可用，请重试", 'zh-TW': "本機儲存空間清除服務暫時無法使用，請重試", en: "Local storage cleanup service is unavailable; please retry" },
  "session_bookmarks_failed": { 'zh-CN': "无法安全读取书签文件，已中止操作以保护数据", 'zh-TW': "無法安全讀取書籤檔案，已中止操作以保護資料", en: "Unable to safely read the bookmark store; operation aborted to protect data" },
  "session_bookmarks_unavailable": { 'zh-CN': "无法安全读取书签文件，已中止操作以保护数据", 'zh-TW': "無法安全讀取書籤檔案，已中止操作以保護資料", en: "Unable to safely read the bookmark store; operation aborted to protect data" }
};

function localizeBillingCycleLabel(cycle) {
  if (!cycle) return t('plan.cycleOpt.monthly');
  const c = String(cycle).trim();
  if (c === '月付' || c === '月繳' || c === 'Monthly' || c === 'monthly') return t('plan.cycleOpt.monthly');
  if (c === '年付' || c === '年繳' || c === 'Yearly' || c === 'yearly') return t('plan.cycleOpt.yearly');
  if (c === '免费/赠送' || c === '随套餐赠送/免费' || c === 'Free / Promo' || c === 'free') {
    return t('plan.cycleOpt.freePromo');
  }
  if (c === '随套餐包含' || c === 'Included in bundle') return t('plan.cycleOpt.included');
  if (c === '单次' || c === '單次' || c === 'One-time' || c === 'one_time') return t('plan.cycle.oneTime');
  if (c === '其他周期' || c === 'Other cycle') return t('plan.cycleOpt.other');
  if (c === '未知' || c === 'Unknown') return t('speed.unknown');
  return c;
}

function localizeAcquisitionSource(val) {
  if (!val) return t('plan.acq.normal');
  const s = String(val).trim();
  const directKey = `plan.acqOpt.${s}`;
  const directHit = t(directKey);
  if (directHit && directHit !== directKey) return directHit;

  if (s.includes('学生') || s.includes('教育') || s.includes('Student')) return t('plan.acqOpt.student_offer');
  if (s.includes('Pixel')) return t('plan.acqOpt.pixel_bundle');
  if (s.includes('Chromebook')) return t('plan.acqOpt.chromebook_bundle');
  if (s.includes('Samsung') || s.includes('三星')) return t('plan.acqOpt.samsung_galaxy');
  if (s.includes('Jio')) return t('plan.acqOpt.jio_offer');
  if (s.includes('家庭') || s.includes('Family')) return t('plan.acqOpt.family_sharing');
  if (s.includes('促销') || s.includes('试用') || s.includes('Promo') || s.includes('Trial')) return t('plan.acqOpt.official_promo');
  if (s.includes('正常') || s.includes('付费') || s.includes('Standard') || s.includes('Paid')) return t('plan.acq.normal');
  if (s.includes('自定义') || s.includes('Custom')) return t('plan.acqOpt.custom_source');
  return s;
}

function localizeCnyFormatted(str) {
  if (!str) return '';
  const s = String(str).trim();
  const cleanVal = s.replace(/^[折合約\s≈()（）]+/, '').replace(/[()（）]/g, '').trim();
  if (!cleanVal) return '';
  return t('plan.cny.approx', { val: cleanVal });
}

function localizeUnknownLabel(val) {
  if (val === null || val === undefined || val === '') return t('speed.unknown');
  const s = String(val).trim();
  if (s === '未知' || s === 'Unknown' || s.includes('未在当前会话中获取')) return t('speed.unknown');
  return s;
}

function translateBackendText(text, langOpt = null) {
  const lang = langOpt ? normalizePanelLanguage(langOpt) : currentPanelLanguage;
  const translated = localizeBackendMessage(text, lang);
  if (lang !== 'zh-CN' && lang !== 'zh-TW') return translated;
  return String(translated).replace(/。[；;]?/g, '.');
}

function localizeBackendMessage(text, langOpt = null) {
  if (text === null || text === undefined) return '';
  const str = String(text);
  const lang = langOpt ? normalizePanelLanguage(langOpt) : currentPanelLanguage;
  const trimmed = str.trim();
  const hit = BACKEND_EXACT_TRANSLATIONS[trimmed];
  if (lang === 'zh-CN') {
    return (hit && hit['zh-CN']) ? hit['zh-CN'] : str;
  }
  if (hit) {
    if (hit[lang]) return hit[lang];
    if (lang !== 'zh-CN' && lang !== 'zh-TW' && hit.en) {
      const locHit = lookupLocaleBundleValue(lang, null, hit.en);
      return locHit || hit.en;
    }
  }

  if (trimmed === '未知模型') return t('quota.unknownModel');
  if (trimmed === '无外显思考') return t('reqTable.thinking') + ': 0';
  const thinkTokMatch = trimmed.match(/^思考\s+(\d+)\s+tok$/);
  if (thinkTokMatch) {
    return `${t('reqTable.thinking')} ${thinkTokMatch[1]} tok`;
  }
  const dayHrMatch = trimmed.match(/^(\d+)\s*天\s*(\d+)\s*小时$/);
  if (dayHrMatch) {
    return t('duration.dayHr', { d: dayHrMatch[1], h: dayHrMatch[2] });
  }
  const hrMinMatch = trimmed.match(/^(\d+)\s*小时\s*(\d+)\s*分$/);
  if (hrMinMatch) {
    return t('duration.hrMin', { h: hrMinMatch[1], m: hrMinMatch[2] });
  }

  const fixedLimitMatch = trimmed.match(/^当前客户端运行于固定限制\s+([0-9,]+)\s+tokens$/);
  if (fixedLimitMatch) {
    if (currentPanelLanguage === 'zh-TW') {
      return `目前用戶端執行於固定限制 ${fixedLimitMatch[1]} tokens`;
    }
    return `Client is running with a fixed limit of ${fixedLimitMatch[1]} tokens`;
  }

  const asarMissingMatch = trimmed.match(/^当前客户端磁盘\s*ASAR\s*未注入(.+?)组件（或组件不完整）。/);
  if (asarMissingMatch) {
    const modRaw = asarMissingMatch[1].trim();
    if (currentPanelLanguage === 'zh-TW') {
      const modTw = modRaw === '汉化' ? '漢化' : modRaw;
      return `目前用戶端磁碟 ASAR 尚未注入${modTw}元件（或元件不完整）。由於用戶端執行中受系統檔案保護，請完全結束 Antigravity 用戶端後，在安裝包目錄執行 install.bat 完成注入。`;
    }
    const modEn = modRaw === '汉化'
      ? 'Localization'
      : (modRaw === '免 TUN 代理' ? 'TUN-free proxy' : modRaw);
    return `${modEn} module is missing or incomplete in Antigravity app.asar. Because the running client locks its files, completely quit Antigravity and run install.bat from the package directory.`;
  }

  const proxyUnreachMatch = trimmed.match(/^本地代理端口\s*\((.+?)\)\s*无法连接/);
  if (proxyUnreachMatch) {
    return t('proxy.code.portUnreachable', { endpoint: proxyUnreachMatch[1] });
  }

  const fileLockSwapMatch = trimmed.match(/^文件正被运行中的后台服务锁定且重命名替换失败（可点击「重启客户端」或退出后重试）[:：]\s*(.+)$/);
  if (fileLockSwapMatch) {
    return currentPanelLanguage === 'zh-TW'
      ? `檔案正被執行中的背景服務鎖定且重新命名取代失敗（可點擊「重啟用戶端」或結束後重試）：${translateBackendText(fileLockSwapMatch[1])}`
      : `Target binary is locked by a running background service and atomic swap failed (click Restart Antigravity or quit and retry): ${translateBackendText(fileLockSwapMatch[1])}`;
  }

  if (trimmed === '更新任务正在执行中，请勿重复操作') {
    return currentPanelLanguage === 'zh-TW'
      ? '更新任務正在執行中，請勿重複操作'
      : 'An update is already in progress';
  }
  const hotInstallFailMatch = trimmed.match(/^热安装执行失败[:：]\s*(.+)$/);
  if (hotInstallFailMatch) {
    const inner = translateBackendText(hotInstallFailMatch[1]);
    return currentPanelLanguage === 'zh-TW'
      ? `熱安裝執行失敗：${inner}`
      : `Hot installation failed: ${inner}`;
  }
  const updateInstallErrMatch = trimmed.match(/^更新安装异常[:：]\s*(.+)$/);
  if (updateInstallErrMatch) {
    const inner = translateBackendText(updateInstallErrMatch[1]);
    return currentPanelLanguage === 'zh-TW'
      ? `更新安裝異常：${inner}`
      : `Update installation error: ${inner}`;
  }
  const installSubprocTimeoutMatch = trimmed.match(/^更新安装子进程执行超时\s*\((\d+)ms\)$/);
  if (installSubprocTimeoutMatch) {
    const msVal = installSubprocTimeoutMatch[1];
    return currentPanelLanguage === 'zh-TW'
      ? `更新安裝子程序執行逾時 (${msVal}ms)`
      : `Update installer subprocess timed out (${msVal}ms)`;
  }

  const ctxRangeMatch = trimmed.match(/^上下文长度超出工程可写范围\s*\((.+?)\)$/);
  if (ctxRangeMatch) {
    return currentPanelLanguage === 'zh-TW'
      ? `上下文長度超出工程可寫範圍 (${ctxRangeMatch[1]})`
      : `Context limit out of supported range (${ctxRangeMatch[1]})`;
  }

  const inUseMatch = trimmed.match(/^(.+?)\s*被占用$/);
  if (inUseMatch) {
    return currentPanelLanguage === 'zh-TW' ? `${inUseMatch[1]} 正被佔用` : `${inUseMatch[1]} is in use`;
  }
  const lockedMatch = trimmed.match(/^(.+?)\s*被锁定$/);
  if (lockedMatch) {
    return currentPanelLanguage === 'zh-TW' ? `${lockedMatch[1]} 已被鎖定` : `${lockedMatch[1]} is locked`;
  }
  const colonMatch = trimmed.match(/^([^:：]{2,40})[:：]\s*(.+)$/);
  if (colonMatch) {
    const prefix = colonMatch[1].trim();
    const rest = colonMatch[2].trim();
    const prefixHit = BACKEND_EXACT_TRANSLATIONS[prefix];
    if (prefixHit) {
      const translatedPrefix = prefixHit[currentPanelLanguage]
        || (currentPanelLanguage !== 'zh-CN' && currentPanelLanguage !== 'zh-TW' && prefixHit.en
          ? (lookupLocaleBundleValue(currentPanelLanguage, null, prefixHit.en) || prefixHit.en)
          : null);
      if (translatedPrefix) {
        const sep = currentPanelLanguage === 'zh-TW' ? '：' : ': ';
        return `${translatedPrefix}${sep}${translateBackendText(rest)}`;
      }
    }
  }
  const switchOkMatch = trimmed.match(/^已切换至\s+(\S+?)，语言服务已重启并通过 GetUserStatus 核验生效。$/);
  if (switchOkMatch) {
    return currentPanelLanguage === 'zh-TW'
      ? `已切換至 ${switchOkMatch[1]}，語言服務已重啟並通過 GetUserStatus 核驗生效。`
      : `Switched to ${switchOkMatch[1]}; language server restarted and verified via GetUserStatus.`;
  }
  const switchCredMatch = trimmed.match(/^已写入\s+(\S+?)\s+凭据并通过生效校验（部分桌面扩展若仍显示旧缓存，建议重载窗口）。$/);
  if (switchCredMatch) {
    return currentPanelLanguage === 'zh-TW'
      ? `已寫入 ${switchCredMatch[1]} 憑據並通過生效校驗（部分桌面擴充若仍顯示舊快取，建議重載視窗）。`
      : `Credentials for ${switchCredMatch[1]} applied and verified (reload window if extensions still cache previous state).`;
  }
  const switchFailMatch = trimmed.match(/^凭据验证未生效，宿主暂未切换至\s+(\S+?)(?:（当前仍回报\s+(.+?)）)?(，已自动回滚原凭据)?。请重载或重启 Antigravity 客户端后重试。$/);
  if (switchFailMatch) {
    const targetEm = switchFailMatch[1];
    const obsEm = switchFailMatch[2];
    const hasRb = Boolean(switchFailMatch[3]);
    if (currentPanelLanguage === 'zh-TW') {
      return `憑據驗證未生效，宿主暫未切換至 ${targetEm}${obsEm ? `（目前仍回報 ${obsEm}）` : ''}${hasRb ? '，已自動回滾原憑據' : ''}。請重載或重啟 Antigravity 用戶端後重試。`;
    }
    return `Credential verification failed: host has not switched to ${targetEm}${obsEm ? ` (still reports ${obsEm})` : ''}${hasRb ? '; rolled back automatically' : ''}. Reload or restart Antigravity and retry.`;
  }
  const refreshAllMatch = trimmed.match(/^已刷新全部\s+(\d+)\s+个账号最新额度快照。$/);
  if (refreshAllMatch) {
    return currentPanelLanguage === 'zh-TW'
      ? `已重新整理全部 ${refreshAllMatch[1]} 個帳號最新額度快照。`
      : `Refreshed latest quota snapshots for all ${refreshAllMatch[1]} account(s).`;
  }
  const refreshOneMatch = trimmed.match(/^已刷新\s+(\S+?)\s+最新额度快照。$/);
  if (refreshOneMatch) {
    return currentPanelLanguage === 'zh-TW'
      ? `已重新整理 ${refreshOneMatch[1]} 最新額度快照。`
      : `Refreshed latest quota snapshot for ${refreshOneMatch[1]}.`;
  }
  const quotaRefreshPartialMatch = trimmed.match(/^额度刷新部分或全部失败（成功\s+(\d+)\s+\/\s+失败\s+(\d+)）：(.+)$/);
  if (quotaRefreshPartialMatch) {
    const [, okN, failN, detail] = quotaRefreshPartialMatch;
    const translatedDetail = translateBackendText(detail);
    return currentPanelLanguage === 'zh-TW'
      ? `額度重新整理部分或全部失敗（成功 ${okN} / 失敗 ${failN}）：${translatedDetail}`
      : `Quota refresh failed (${okN} ok / ${failN} failed): ${translatedDetail}`;
  }
  if (trimmed === '用 Google 登录添加账号需要开启「允许插件直接请求 Google 接口（有封号风险）」。也可以先在 Antigravity 里登录这个账号，再点「导入当前账号」，不需要开启。') {
    return currentPanelLanguage === 'zh-TW'
      ? '用 Google 登入新增帳號需要開啟「允許外掛直接請求 Google 介面（有封號風險）」。也可以先在 Antigravity 裡登入這個帳號，再點「匯入目前帳號」，不需要開啟。'
      : 'Adding an account with Google sign-in requires enabling "Allow plugin to query Google APIs directly (account ban risk)". Alternatively, sign in to that account in Antigravity first and click "Import Current" without enabling it.';
  }
  if (trimmed === '需要开启「允许插件直接请求 Google 接口（有封号风险）」，或者切换到该账号') {
    return currentPanelLanguage === 'zh-TW'
      ? '需要開啟「允許外掛直接請求 Google 介面（有封號風險）」，或者切換到該帳號'
      : 'Requires enabling "Allow plugin to query Google APIs directly (account ban risk)", or switching to that account.';
  }
  const refreshTokenMatch = trimmed.match(/^刷新 Token 失败 \(HTTP (\d+)(?::\s*([^)]+))?\)\s*[:：，,]\s*(.+)$/)
    || trimmed.match(/^刷新 Token 失败 \(HTTP (\d+)\)\s*[:：，,]\s*(.+)$/);
  if (refreshTokenMatch) {
    const status = refreshTokenMatch[1];
    const isAuthStatus = status === '400' || status === '401' || status === '403';
    if (isAuthStatus) {
      if (currentPanelLanguage === 'zh-TW') {
        return `刷新權杖失敗 (HTTP ${status})，登入憑證已失效或用戶端不符，請點選「立即重新授權」或「新增帳號」重新登入。`;
      }
      const btnLabel = t('accounts.reauthOAuthBtn') || 'Re-authorize with Google';
      return `Account sign-in expired or credential mismatch (HTTP ${status}). Please click "${btnLabel}" to sign in again.`;
    }
    const cause = (refreshTokenMatch[3] || refreshTokenMatch[2] || '').trim();
    if (currentPanelLanguage === 'zh-TW') {
      return `刷新權杖失敗 (HTTP ${status})${cause ? `：${translateBackendText(cause)}` : ''}，請稍後再試。`;
    }
    return `Token refresh failed (HTTP ${status})${cause ? `: ${translateBackendText(cause)}` : ''}. Please try again later.`;
  }
  const grantRevokedMatch = trimmed.match(/^登录授权已过期或被撤销 \(HTTP (\d+)(?::\s*([^)]+))?\)，请点击「立即重新授权」重新完成 Google 登录$/);
  if (grantRevokedMatch) {
    const status = grantRevokedMatch[1];
    if (currentPanelLanguage === 'zh-TW') {
      return `登入授權已過期或被撤銷 (HTTP ${status})，請點選「立即重新授權」重新完成 Google 登入。`;
    }
    const btnLabel = t('accounts.reauthOAuthBtn') || 'Re-authorize with Google';
    return `Google sign-in expired or revoked (HTTP ${status}). Click "${btnLabel}" to sign in again.`;
  }
  const authInvalidSwitchMatch = trimmed.match(/^(\S+?)\s+(?:登录授权已失效，请重新完成 Google 登录授权后再切换|授权已失效 \((.+?)\)，请重新授权后再切号)$/);
  if (authInvalidSwitchMatch) {
    const acct = authInvalidSwitchMatch[1];
    if (currentPanelLanguage === 'zh-TW') {
      return `${acct} 登入授權已失效，請重新完成 Google 登入授權後再切換。`;
    }
    const btnLabel = t('accounts.reauthOAuthBtn') || 'Re-authorize with Google';
    return `Sign-in for ${acct} has expired. Click "${btnLabel}" before switching.`;
  }
  if (currentPanelLanguage !== 'zh-CN' && currentPanelLanguage !== 'zh-TW' && /[\u4e00-\u9fa5]/.test(trimmed)) {
    return 'Backend operation failed (see desktop log for details)';
  }
  return str;
}

function localizePlanTierName(name) {
  if (!name) return t('speed.unknown');
  const s = String(name).trim();
  if (/^Google AI Ultra\s*[（(]/i.test(s) && !/(?:5x|20x)/i.test(s)) {
    return 'Google AI Ultra';
  }
  if (/^Google AI Ultra\s*[（(](5x|20x)[）)]$/i.test(s)) {
    const m = s.match(/(5x|20x)/i);
    return `Google AI Ultra ${m[1].toLowerCase()}`;
  }
  if (s === 'Free' || s === '免费版' || s === '免費版' || s === 'Free (免费版)' || s === 'Free (免費版)') {
    return t('plan.tier.free');
  }
  if (s === 'Google AI Ultra (5x)') return t('plan.tier.ultra5x');
  if (s === 'Google AI Ultra (20x)') return t('plan.tier.ultra20x');
  if (s === 'Workspace Pay-As-You-Go' || s === 'Workspace / Cloud PAYG') return t('plan.tier.payg');
  if (s === '未知') return t('speed.unknown');
  return s;
}

function formatVendorLabel(vendor) {
  if (!vendor || vendor === '其他' || vendor === 'Other') {
    return t('common.other');
  }
  return vendor;
}

const FALLBACK_RATES_TO_CNY = {
  CNY: 1.0,
  USD: 6.72,
  HKD: 0.857,
  TWD: 0.21,
  NTD: 0.21,
  JPY: 0.0425,
  KRW: 0.0051,
  EUR: 7.52,
  GBP: 8.75,
  AUD: 4.45,
  CAD: 4.88,
  SGD: 5.12,
  MYR: 1.55,
  INR: 0.076,
  PHP: 0.117,
  TRY: 0.133,
  NGN: 0.0042,
  BRL: 1.18,
  EGP: 0.143
};

const EXTRA_COUNTRY_LOCALES = {
  DE: { name: '德国', nameTw: '德國', nameEn: 'Germany' },
  UK: { name: '英国', nameTw: '英國', nameEn: 'United Kingdom' },
  CN: { name: '中国大陆', nameTw: '中國大陸', nameEn: 'China Mainland' },
  EU: { name: '欧洲', nameTw: '歐洲', nameEn: 'Europe' },
  AU: { name: '澳大利亚', nameTw: '澳洲', nameEn: 'Australia' },
  EG: { name: '埃及', nameTw: '埃及', nameEn: 'Egypt' }
};

function convertCurrencyUi(amount, fromCurrency, toCurrency, regionQuery = null) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return null;
  const num = Number(amount);
  if (num === 0) return 0;
  let from = String(fromCurrency || 'USD').trim().toUpperCase();
  let to = String(toCurrency || 'USD').trim().toUpperCase();
  if (from === 'NTD') from = 'TWD';
  if (to === 'NTD') to = 'TWD';
  if (from === to) return Number(num.toFixed(2));
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  if (core && typeof core.convertCurrency === 'function') {
    const res = core.convertCurrency(num, from, to, regionQuery);
    if (res !== null && Number.isFinite(res)) return res;
  }
  const fromRate = FALLBACK_RATES_TO_CNY[from];
  const toRate = FALLBACK_RATES_TO_CNY[to];
  if (!fromRate || !toRate) return null;
  return Number(((num * fromRate) / toRate).toFixed(2));
}

function formatCompactRefNum(val, cur) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  if (cur === 'CNY') return num.toFixed(2);
  if (num === 0) return '0';
  if (Math.abs(num) < 10) return num.toFixed(2);
  if (Math.abs(num) < 100) return num.toFixed(1);
  return String(Math.round(num));
}

function formatUsdMetricDisplay(usdAmount, options = {}) {
  const num = Number(usdAmount || 0);
  const safeUsd = Number.isFinite(num) ? num : 0;
  const prefix = options.withPrefix === false ? '' : '≈ ';
  const usdStr = `${prefix}$${safeUsd.toFixed(2)}`;
  const lang = options.lang || currentPanelLanguage;
  if (lang === 'zh-CN') {
    const cny = convertCurrencyUi(safeUsd, 'USD', 'CNY') ?? (safeUsd * 6.72);
    return `${usdStr} (¥${cny.toFixed(2)})`;
  }
  if (lang === 'zh-TW') {
    const hkd = convertCurrencyUi(safeUsd, 'USD', 'HKD') ?? (safeUsd * 7.84);
    const twd = convertCurrencyUi(safeUsd, 'USD', 'TWD') ?? (safeUsd * 32.0);
    const cny = convertCurrencyUi(safeUsd, 'USD', 'CNY') ?? (safeUsd * 6.72);
    if (options.detail) {
      return `${usdStr} (HK$${formatCompactRefNum(hkd, 'HKD')} · NT$${formatCompactRefNum(twd, 'TWD')} · ¥${cny.toFixed(2)} CNY)`;
    }
    return `${usdStr} (HK$${formatCompactRefNum(hkd, 'HKD')} / NT$${formatCompactRefNum(twd, 'TWD')})`;
  }
  return isRtlPanelLanguage(lang) ? isolateRtlNumericSegments(usdStr, lang) : usdStr;
}

function formatCostCardUsd(usdAmount, options = {}) {
  const num = Number(usdAmount || 0);
  const safeUsd = Number.isFinite(num) ? num : 0;
  const lang = options.lang || currentPanelLanguage;
  if (lang === 'zh-TW') {
    return formatUsdMetricDisplay(safeUsd, { withPrefix: options.withApprox !== false, detail: options.detail !== false, lang });
  }
  const out = options.withApprox === false
    ? `$${safeUsd.toFixed(2)}`
    : tForLang(lang, 'cost.refApprox', { val: safeUsd.toFixed(2) });
  return isRtlPanelLanguage(lang) ? isolateRtlNumericSegments(out, lang) : out;
}

function formatUsdMetricTooltip(usdAmount) {
  const num = Number(usdAmount || 0);
  const safeUsd = Number.isFinite(num) ? num : 0;
  if (currentPanelLanguage === 'zh-CN') {
    const cny = convertCurrencyUi(safeUsd, 'USD', 'CNY') ?? (safeUsd * 6.72);
    return `USD $${safeUsd.toFixed(2)} · CNY ¥${cny.toFixed(2)}`;
  }
  if (currentPanelLanguage === 'zh-TW') {
    const hkd = convertCurrencyUi(safeUsd, 'USD', 'HKD') ?? (safeUsd * 7.84);
    const twd = convertCurrencyUi(safeUsd, 'USD', 'TWD') ?? (safeUsd * 32.0);
    const cny = convertCurrencyUi(safeUsd, 'USD', 'CNY') ?? (safeUsd * 6.72);
    return `USD $${safeUsd.toFixed(2)} · HKD HK$${hkd.toFixed(1)} · TWD NT$${Math.round(twd)} · CNY ¥${cny.toFixed(2)}`;
  }
  const out = `USD $${safeUsd.toFixed(2)}`;
  return isRtlPanelLanguage(currentPanelLanguage) ? isolateRtlNumericSegments(out, currentPanelLanguage) : out;
}

function formatSubscriptionSecondaryConversion(amount, currency, regionQuery = null, options = {}) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount)) || Number(amount) === 0) return '';
  let cur = String(currency || 'USD').trim().toUpperCase();
  if (cur === 'NTD') cur = 'TWD';
  const lang = options.lang || currentPanelLanguage;
  const suffixMo = options.perMonth ? t('plan.summary.perMonth') : '';

  if (lang !== 'zh-CN' && lang !== 'zh-TW') {
    if (cur === 'USD') return '';
    const usd = convertCurrencyUi(amount, cur, 'USD', regionQuery);
    if (usd === null) return '';
    const raw = lang === 'en' ? `approx. $${usd.toFixed(2)} USD${suffixMo}` : `≈ $${usd.toFixed(2)} USD${suffixMo}`;
    return isRtlPanelLanguage(lang) ? isolateRtlNumericSegments(raw, lang) : raw;
  }

  if (lang === 'zh-TW') {
    const usd = cur === 'USD' ? Number(amount) : convertCurrencyUi(amount, cur, 'USD', regionQuery);
    const hkd = cur === 'HKD' ? Number(amount) : convertCurrencyUi(amount, cur, 'HKD', regionQuery);
    const twd = cur === 'TWD' ? Number(amount) : convertCurrencyUi(amount, cur, 'TWD', regionQuery);
    const cny = cur === 'CNY' ? Number(amount) : convertCurrencyUi(amount, cur, 'CNY', regionQuery);
    const parts = [];
    if (cur !== 'USD' && usd !== null) parts.push(`US$${usd.toFixed(2)}`);
    if (cur !== 'HKD' && hkd !== null) parts.push(`HK$${formatCompactRefNum(hkd, 'HKD')}`);
    if (cur !== 'TWD' && twd !== null) parts.push(`NT$${formatCompactRefNum(twd, 'TWD')}`);
    if (options.detail && cur !== 'CNY' && cny !== null) parts.push(`¥${cny.toFixed(1)} CNY`);
    else if (!options.detail && cur !== 'CNY' && parts.length < 2 && cny !== null) parts.push(`¥${cny.toFixed(1)} CNY`);
    if (!parts.length) return '';
    const joined = parts.join(' · ');
    return options.short ? `≈ ${joined}${suffixMo}` : `約合 ≈ ${joined}${suffixMo}`;
  }

  if (cur === 'CNY') return '';
  const cny = convertCurrencyUi(amount, cur, 'CNY', regionQuery);
  if (cny === null) return '';
  const cnyTxt = `${Number(cny).toFixed(1)} CNY`;
  if (options.perMonth) return t('plan.cnyApprox', { val: Number(cny).toFixed(1) });
  return options.short ? `≈ ¥${cnyTxt}` : `折合 ≈ ¥${cnyTxt}`;
}

const REGION_DISPLAY_NAMES_CACHE = new Map();
function getIntlRegionName(regionCode, lang) {
  try {
    if (typeof Intl === 'undefined' || typeof Intl.DisplayNames !== 'function') return '';
    const code = String(regionCode || '').trim().toUpperCase();
    const iso = code === 'UK' ? 'GB' : code;
    if (!/^[A-Z]{2}$/.test(iso)) return '';
    const dateLocale = getPanelDateLocale(lang);
    let dn = REGION_DISPLAY_NAMES_CACHE.get(dateLocale);
    if (!dn) {
      dn = new Intl.DisplayNames([dateLocale], { type: 'region' });
      REGION_DISPLAY_NAMES_CACHE.set(dateLocale, dn);
    }
    const name = dn.of(iso);
    return (name && name !== iso) ? name : '';
  } catch {
    return '';
  }
}

function getLocalizedPresetName(presetOrCode, lang = currentPanelLanguage) {
  if (!presetOrCode) return '';
  const normLang = normalizePanelLanguage(lang);
  if (typeof presetOrCode === 'string') {
    const key = presetOrCode.trim().toUpperCase();
    const extra = EXTRA_COUNTRY_LOCALES[key];
    if (extra) {
      if (normLang === 'zh-CN') return extra.name;
      if (normLang === 'zh-TW') return extra.nameTw;
      if (normLang === 'en') return extra.nameEn;
      return getIntlRegionName(key, normLang) || extra.nameEn;
    }
    const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
    const matched = core?.SUBSCRIPTION_REGIONS_PRESET?.find(p => p.id === key);
    if (matched) return getLocalizedPresetName(matched, normLang);
    return presetOrCode;
  }
  if (normLang === 'zh-CN') return presetOrCode.name || '';
  if (normLang === 'zh-TW') return presetOrCode.nameTw || presetOrCode.name || '';
  if (normLang === 'en') return presetOrCode.nameEn || presetOrCode.id || presetOrCode.name || '';
  return getIntlRegionName(presetOrCode.id, normLang) || presetOrCode.nameEn || presetOrCode.id || presetOrCode.name || '';
}

function localizeRegionDisplayValue(raw, lang = currentPanelLanguage) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '未知' || trimmed === 'Unknown' || trimmed.includes('未在当前会话中获取')) {
    return '';
  }
  const normLang = normalizePanelLanguage(lang);
  const leadCodeMatch = trimmed.match(/^([A-Z]{2,3})\s+(.+)$/);
  const parenMatch = trimmed.match(/^(.*?)\s*\(([A-Za-z0-9]{2,5})\)\s*$/);
  const suffixCode = parenMatch ? parenMatch[2].toUpperCase() : (leadCodeMatch ? leadCodeMatch[1].toUpperCase() : '');
  const baseText = parenMatch ? parenMatch[1].trim() : (leadCodeMatch ? leadCodeMatch[2].trim() : trimmed);
  const baseLower = baseText.toLowerCase();

  for (const [id, loc] of Object.entries(EXTRA_COUNTRY_LOCALES)) {
    const names = [loc.name.toLowerCase(), loc.nameTw.toLowerCase(), loc.nameEn.toLowerCase()];
    if (names.includes(baseLower) || id === suffixCode || (!parenMatch && !leadCodeMatch && id === trimmed.toUpperCase())) {
      const targetName = normLang === 'zh-CN'
        ? loc.name
        : (normLang === 'zh-TW' ? loc.nameTw : (normLang === 'en' ? loc.nameEn : (getIntlRegionName(id, normLang) || loc.nameEn)));
      const dispCode = suffixCode || id;
      return dispCode ? `${dispCode === 'GB' ? 'UK' : dispCode} ${targetName}` : targetName;
    }
  }

  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const presets = core?.SUBSCRIPTION_REGIONS_PRESET || [];
  let matched = presets.find(p => {
    const cleanCn = String(p.name || '').replace(/\s*\([^)]+\)\s*$/, '').toLowerCase();
    const cleanTw = String(p.nameTw || '').replace(/\s*\([^)]+\)\s*$/, '').toLowerCase();
    const cleanEn = String(p.nameEn || '').replace(/\s*\([^)]+\)\s*$/, '').toLowerCase();
    return (
      p.name.toLowerCase() === baseLower ||
      (p.nameTw && p.nameTw.toLowerCase() === baseLower) ||
      (p.nameEn && p.nameEn.toLowerCase() === baseLower) ||
      cleanCn === baseLower ||
      cleanTw === baseLower ||
      cleanEn === baseLower
    );
  });
  if (!matched && core?.findRegionPreset) {
    matched = core.findRegionPreset(baseText) || (suffixCode && ['US', 'JP', 'KR', 'TW', 'HK', 'AU', 'SG', 'CA', 'TR', 'NG', 'PH', 'IN', 'MY', 'BR', 'CN', 'GB', 'EU', 'UK'].includes(suffixCode)
      ? core.findRegionPreset(suffixCode === 'UK' ? 'GB' : suffixCode)
      : null);
  }
  if (matched) {
    let targetName = normLang === 'zh-CN'
      ? matched.name
      : (normLang === 'zh-TW' ? (matched.nameTw || matched.name) : (normLang === 'en' ? (matched.nameEn || matched.id) : (getIntlRegionName(matched.id, normLang) || matched.nameEn || matched.id)));
    if (suffixCode) {
      targetName = targetName.replace(/\s*\((?:CNY|澳区|澳區|德法[意義]西荷等)\)\s*/gi, '').trim();
      const dispCode = suffixCode === 'GB' ? 'UK' : suffixCode;
      return `${dispCode} ${targetName}`;
    }
    return targetName;
  }

  return trimmed.replace(/^(.*?)\s*[（(]([A-Za-z0-9]{2,5})[)）]\s*$/, '$2 $1').trim();
}

function formatPresetRegionLineParts(preset, lang = currentPanelLanguage, tierSpecKey = 'pro') {
  if (!preset) return { left: '', right: '', full: '' };
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const specKey = (core && typeof core.resolvePlanSpecKey === 'function')
    ? core.resolvePlanSpecKey(tierSpecKey || 'pro')
    : (tierSpecKey || 'pro');
  const dispName = getLocalizedPresetName(preset, lang).replace(/\s*\(CNY\)\s*$/i, '').trim();
  const dispId = preset.id === 'GB' ? 'UK' : preset.id;
  const left = `${dispId} ${dispName}`;

  const lookup = (core && typeof core.getRegionPlanReferencePrice === 'function')
    ? core.getRegionPlanReferencePrice(preset, specKey)
    : null;
  if (lookup && lookup.available === false) {
    const unsetRight = t('plan.summary.priceUnsetShort');
    return { left, right: unsetRight, full: `${left} · ${unsetRight}` };
  }

  const refCur = lookup?.currency || preset.currency || 'USD';
  const refSym = lookup?.symbol || (refCur === 'CNY' ? '¥' : (preset.symbol || '$'));
  const refPrice = lookup?.monthlyPrice !== undefined && lookup?.monthlyPrice !== null
    ? lookup.monthlyPrice
    : preset.monthlyPrice;
  const perMo = t('plan.summary.perMonth') || (lang === 'en' ? '/mo' : '/月');

  if (refPrice === 0 || specKey === 'free') {
    const freeLbl = t('plan.tier.free') || (lang === 'en' ? 'Free' : (lang === 'zh-TW' ? '免費' : '免费'));
    const right = `${refSym}0${perMo} · ${freeLbl}`;
    return { left, right, full: `${left} · ${right}` };
  }

  const priceNum = Number(refPrice);
  const formattedNum = Number.isFinite(priceNum)
    ? (priceNum % 1 === 0 ? String(priceNum) : priceNum.toFixed(2).replace(/\.00$/, ''))
    : String(refPrice || '');
  const priceText = `${refSym}${formattedNum}${perMo}`;
  const sec = formatSubscriptionSecondaryConversion(refPrice, refCur, preset.name, { short: true, lang });
  const right = sec ? `${priceText} · ${sec}` : priceText;
  const full = `${left} · ${right}`;
  return { left, right, full };
}

function formatPeriodCalendarLabel(currentPeriod) {
  if (!currentPeriod) return t('cost.periodTag');
  const raw = String(currentPeriod.periodKey || currentPeriod.key || currentPeriod.label || '').trim();
  const ymMatch = raw.match(/^(\d{4}-\d{2})/);
  if (ymMatch) {
    return t('cost.periodTagFmt', { ym: ymMatch[1] });
  }
  if (!raw || raw.includes('自然月') || raw === '本月自然月') return t('cost.periodTag');
  return raw;
}

const PROXY_STATUS_CODE_KEY_MAP = {
  proxy_url_empty: 'proxy.code.urlEmpty',
  proxy_url_invalid_format: 'proxy.code.urlInvalidFormat',
  proxy_url_invalid_protocol: 'proxy.code.urlInvalidProtocol',
  proxy_url_host_port_only: 'proxy.code.urlHostPortOnly',
  proxy_url_invalid_port: 'proxy.code.urlInvalidPort',
  proxy_auth_required: 'proxy.code.authRequired',
  proxy_auth_failed: 'proxy.code.authFailed',
  proxy_https_to_http: 'proxy.code.httpsToHttp',
  proxy_protocol_invalid: 'proxy.code.protocolInvalid',
  proxy_tls_failed: 'proxy.code.tlsFailed',
  proxy_port_unreachable: 'proxy.code.portUnreachable',
  proxy_probe_error: 'proxy.code.probeError',
  proxy_upstream_slow: 'proxy.code.upstreamSlow',
  proxy_auth_chromium_unsupported: 'proxy.code.authChromiumUnsupported',
  proxy_upstream_unreachable: 'proxy.code.upstreamUnreachable',
  proxy_internet_unreachable: 'proxy.code.internetUnreachable',
  proxy_internet_test_error: 'proxy.code.internetTestError',
  proxy_enabled_restart: 'proxy.code.enabledRestart',
  proxy_enabled_launcher_updated_restart: 'proxy.code.enabledLauncherUpdatedRestart',
  proxy_enabled_macos_notun_restart: 'proxy.code.enabledMacosNoTunRestart',
  proxy_synced_active: 'proxy.code.syncedActive',
  proxy_enabled_upstream_slow_restart: 'proxy.code.enabledUpstreamSlowRestart',
  proxy_enabled_upstream_slow_active: 'proxy.code.enabledUpstreamSlowActive',
  proxy_enabled_upstream_unreachable_restart: 'proxy.code.enabledUpstreamUnreachableRestart',
  proxy_enabled_upstream_unreachable_active: 'proxy.code.enabledUpstreamUnreachableActive',
  proxy_saved_launcher_sync_failed: 'proxy.code.savedLauncherSyncFailed',
  proxy_disabled_restart: 'proxy.code.disabledRestart',
  proxy_disabled_active: 'proxy.code.disabledActive',
  proxy_disabled_launcher_restore_failed: 'proxy.code.disabledLauncherRestoreFailed'
};

function formatProxyStatusMessage(payload, fallbackKey = '', lang = currentPanelLanguage) {
  const tr = (key, vars) => tForLang(lang, key, vars);
  if (payload && typeof payload === 'object') {
    const code = payload.messageCode || payload.errorCode || payload.warningCode || payload.probe?.errorCode || payload.probe?.warningCode || '';
    const key = PROXY_STATUS_CODE_KEY_MAP[code];
    if (key) {
      const mp = (payload.messageParams && typeof payload.messageParams === 'object') ? payload.messageParams : {};
      const endpoint = mp.endpoint || payload.endpoint || payload.probe?.endpoint || '';
      const url = mp.url || payload.normalizedProxyUrl || payload.probe?.normalizedProxyUrl || '';
      const suggested = mp.suggestedProxyUrl || payload.suggestedProxyUrl || payload.probe?.suggestedProxyUrl || '';
      const sysProxy = mp.detectedSystemProxy || payload.detectedSystemProxy || payload.probe?.detectedSystemProxy || '';
      const httpStatus = mp.httpStatus || payload.httpStatus || payload.probe?.httpStatus || null;
      let text = tr(key, {
        endpoint: endpoint || url,
        url: url || endpoint,
        suggested
      });
      if (
        httpStatus &&
        (code === 'proxy_upstream_unreachable' ||
          code === 'proxy_enabled_upstream_unreachable_restart' ||
          code === 'proxy_enabled_upstream_unreachable_active')
      ) {
        text = `${text} (HTTP ${httpStatus})`;
      }
      if (
        sysProxy &&
        sysProxy !== url &&
        (code === 'proxy_port_unreachable' || code === 'proxy_protocol_invalid' || code === 'proxy_tls_failed')
      ) {
        const hint = tr('proxy.code.systemProxyHint', { sysProxy });
        if (hint) text = `${text} ${hint}`;
      }
      const extraWarningCodes = Array.isArray(payload.warningCodes)
        ? payload.warningCodes
        : (Array.isArray(payload.probe?.warningCodes) ? payload.probe.warningCodes : []);
      const seenCodes = new Set([code]);
      for (const extraCode of extraWarningCodes) {
        if (!extraCode || seenCodes.has(extraCode)) continue;
        seenCodes.add(extraCode);
        const extraKey = PROXY_STATUS_CODE_KEY_MAP[extraCode];
        if (!extraKey) continue;
        const extraText = tr(extraKey, { endpoint: endpoint || url, url: url || endpoint, suggested });
        if (extraText && !text.includes(extraText)) {
          text = text ? `${text} ${extraText}` : extraText;
        }
      }
      return text;
    }
    if (fallbackKey) {
      const mp = (payload.messageParams && typeof payload.messageParams === 'object') ? payload.messageParams : {};
      const url = mp.url || payload.normalizedProxyUrl || '';
      let text = tr(fallbackKey, { url });
      const extraWarningCodes = Array.isArray(payload.warningCodes)
        ? payload.warningCodes
        : (Array.isArray(payload.probe?.warningCodes) ? payload.probe.warningCodes : []);
      const seenCodes = new Set();
      for (const extraCode of extraWarningCodes) {
        if (!extraCode || seenCodes.has(extraCode)) continue;
        seenCodes.add(extraCode);
        const extraKey = PROXY_STATUS_CODE_KEY_MAP[extraCode];
        if (!extraKey) continue;
        const extraText = tr(extraKey, { url });
        if (extraText && !text.includes(extraText)) {
          text = text ? `${text} ${extraText}` : extraText;
        }
      }
      return text;
    }
    const raw = payload.error || payload.warning || payload.message || '';
    if (raw) return translateBackendText(raw);
  }
  return fallbackKey ? tr(fallbackKey) : '';
}

const WEBHOOK_ERROR_CODE_KEY_MAP = Object.freeze({
  empty_url: 'ns.webhook.err.empty_url',
  invalid_url: 'ns.webhook.err.invalid_url',
  url_too_long: 'ns.webhook.err.invalid_url',
  missing_host: 'ns.webhook.err.invalid_url',
  invalid_ipv4: 'ns.webhook.err.invalid_url',
  invalid_config: 'ns.webhook.err.invalid_url',
  invalid_provider: 'ns.webhook.err.invalid_url',
  invalid_webhook: 'ns.webhook.err.invalid_url',
  https_required: 'ns.webhook.err.https_required',
  invalid_protocol: 'ns.webhook.err.https_required',
  credentials_forbidden: 'ns.webhook.err.credentials_forbidden',
  ssrf_blocked_ip: 'ns.webhook.err.ssrf_blocked_ip',
  metadata_host_forbidden: 'ns.webhook.err.ssrf_blocked_ip',
  ip_obfuscation_forbidden: 'ns.webhook.err.ssrf_blocked_ip',
  masked_without_existing: 'ns.webhook.err.masked_without_existing',
  timeout: 'ns.webhook.err.timeout',
  http_status: 'ns.webhook.err.http_status',
  network_error: 'ns.webhook.err.network_error',
  invalid_cost_budget: 'ns.webhook.err.invalid_cost_budget',
  invalid_warning_pct: 'ns.webhook.err.invalid_warning_pct'
});

function resolveWebhookErrorText(out, langOpt = null) {
  const tr = (k, vars = null) => (langOpt ? tForLang(langOpt, k, vars) : t(k, vars));
  if (out && typeof out === 'object') {
    const code = String(out.code || '').trim();
    const mappedKey = code ? WEBHOOK_ERROR_CODE_KEY_MAP[code] : null;
    if (mappedKey) {
      if (mappedKey === 'ns.webhook.err.http_status') {
        return tr(mappedKey, { code: Number(out.statusCode || 0) || 500 });
      }
      return tr(mappedKey);
    }
    if (out.error) {
      return langOpt ? translateBackendText(out.error, langOpt) : translateBackendText(out.error);
    }
  }
  return tr('accounts.actionFail');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PANEL_LANGUAGES,
    VALID_PANEL_LANGUAGES,
    RTL_PANEL_LANGUAGES,
    PANEL_DATE_LOCALES,
    MAX_HYDRATED_EXTENSION_LOCALES,
    PANEL_I18N,
    PANEL_LOCALE_BUNDLES,
    getLocaleHydrationStats,
    evictHydratedLocales,
    getPanelLanguage,
    normalizePanelLanguage,
    normalizePanelLanguageExact,
    isRtlPanelLanguage,
    getPanelDateLocale,
    isolateRtlNumericSegments,
    lookupLocaleBundleValue,
    localizeDictForLang,
    translateUiPhrase,
    tForLang,
    t,
    translateBackendText
  };
}

