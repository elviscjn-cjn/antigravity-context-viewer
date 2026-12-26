(function (rootScope) {
  'use strict';

  const CODE_COLLAPSE_STYLE_ID = 'ag-code-block-collapse-styles';
  const CODE_COLLAPSE_BAR_ATTR = 'data-ag-code-collapse-bar';
  const CODE_COLLAPSE_ENHANCED_ATTR = 'data-ag-code-collapse-enhanced';
  const CODE_COLLAPSE_STATE_ATTR = 'data-ag-code-collapsed';
  const CODE_COLLAPSE_TARGET_ATTR = 'data-ag-code-collapse-target';
  const CODE_COLLAPSE_PLAIN_ATTR = 'data-ag-code-plain';
  const CODE_COLLAPSE_USER_ATTR = 'data-ag-code-user-state';
  const CODE_COLLAPSE_LINES_ATTR = 'data-ag-code-lines';
  const CODE_COLLAPSE_IGNORE_ATTR = 'data-ag-code-collapse-ignore';
  const CODE_COLLAPSE_COPIED_ATTR = 'data-ag-cc-copied';
  const CODE_COLLAPSE_COPY_ERROR_ATTR = 'data-ag-cc-copy-error';
  const CODE_COLLAPSE_DRAGGING_ATTR = 'data-ag-code-dragging';
  const CODE_COLLAPSE_GLOBAL_DRAGGING_ATTR = 'data-ag-cc-global-dragging';
  const CODE_COLLAPSE_PARTIAL_ATTR = 'data-ag-code-partial';
  const CODE_COLLAPSE_MASKED_ATTR = 'data-ag-code-masked';
  const CODE_COLLAPSE_PROGRESS_ATTR = 'data-ag-code-progress';
  const CODE_COLLAPSE_LITE_ATTR = 'data-ag-lite-mode';
  const CODE_COLLAPSE_LOCAL_LITE_ATTR = 'data-ag-cc-lite';
  const LITE_MODE_EVENT_NAMES = Object.freeze(['ag:lite-mode-changed', 'ag-lite-mode-change']);
  const CODE_COLLAPSE_STORAGE_KEY = 'ag_code_collapse_prefs_v1';
  const COPY_FEEDBACK_HOLD_MS = 1500;
  const DRAG_START_THRESHOLD_PX = 5;
  const DRAG_SNAP_COLLAPSE_RATIO = 0.14;
  const DRAG_SNAP_EXPAND_RATIO = 0.86;
  const KEYBOARD_STEP_LINES = 3;
  const KEYBOARD_FAST_STEP_LINES = 8;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const DEFAULT_THRESHOLD_LINES = 12;
  const DEFAULT_PREVIEW_LINES = 6;
  const SCAN_DEBOUNCE_MS = 180;
  const STREAM_THROTTLE_MS = 550;
  const TYPING_BURST_DEFER_MS = 450;
  const SLICE_BUDGET_MS = 6;
  const MAX_BAR_MAP_ENTRIES = 600;
  const MAX_PENDING_ADDED_NODES = 1200;
  const MAX_PRES_PER_SLICE_BATCH = 24;
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;

  function isWindowMinimizedOffscreen(winObj) {
    if (!winObj) return false;
    try {
      const sx = winObj.screenX;
      if (sx !== undefined && sx !== null && sx !== '') {
        const n = Number(sx);
        if (Number.isFinite(n) && n <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
      const sy = winObj.screenY;
      if (sy !== undefined && sy !== null && sy !== '') {
        const n = Number(sy);
        if (Number.isFinite(n) && n <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
    } catch { }
    return false;
  }

  function readLiveRouterLocation(winObj) {
    if (!winObj || typeof winObj !== 'object') return null;
    try {
      const routers = [winObj.__TSR_ROUTER__, winObj.__TANSTACK_ROUTER__];
      for (let i = 0; i < routers.length; i += 1) {
        const router = routers[i];
        if (!router || typeof router !== 'object') continue;
        const st = (router.state && typeof router.state === 'object') ? router.state : null;
        const loc = st?.pendingBuiltLocation
          || router.pendingBuiltLocation
          || st?.pendingLocation
          || st?.location
          || st?.resolvedLocation
          || null;
        if (loc && typeof loc === 'object') return loc;
      }
      if (winObj.__agRouterLocation && typeof winObj.__agRouterLocation === 'object') {
        return winObj.__agRouterLocation;
      }
    } catch { }
    return null;
  }

  const CHAT_CONTAINER_SELECTORS = [
    '[data-testid="conversation-view"]',
    '[data-testid="chat-messages"]',
    '[data-testid="conversation-messages"]',
    'main'
  ];

  const EXCLUDED_CONTAINER_SELECTOR = [
    `[${CODE_COLLAPSE_IGNORE_ATTR}="true"]`,
    `[${CODE_COLLAPSE_BAR_ATTR}="true"]`,
    '[data-ag-cb-bar="true"]',
    '[data-ag-command-palette-ignore="true"]',
    '[data-ag-meter-ui="true"]',
    '[data-ag-plugin-i18n="true"]',
    '[data-ag-plugin-i18n]',
    '[data-ag-context-jump-viewer]',
    '[data-ag-composer-glow]',
    '[data-ag-typing-fx]',
    '[data-ag-dynbg]',
    '[class*="ag-cbc-"]',
    '#ag-context-meter',
    '#ag-meter-root',
    '#ag-cmdk-nav-root',
    '#ag-context-meter-panel',
    '#ag-community-lounge-page',
    '#ag-compact-right-pane-root',
    '#ag-profile-home-page',
    '#ag-sidebar-account-host',
    '#ag-sidebar-account-popover-host',
    '#ag-sidebar-quota-portal-host',
    '#ag-context-insights-page',
    '#ag-cm-host-settings-nav',
    '#ag-cm-host-settings-page',
    '#ag-cm-host-accounts-page',
    '[id^="ag-cm-host-"]',
    '[contenteditable="true"]',
    'textarea',
    'input',
    '.monaco-editor',
    '.textLayer',
    '.pdf-viewport',
    '.annotationLayer',
    '.page-container',
    '[data-testid="pdf-text-layer"]',
    '[data-testid="pdf-viewport"]',
    '[data-testid="page-container"]',
    '[data-testid="file-viewer"]',
    '[data-testid="overview-panel"]',
    '[data-testid="sidebar"]',
    'aside',
    '[role="dialog"]'
  ].join(', ');

  const FAST_PLUGIN_OWN_ROOT_IDS = new Set([
    'ag-context-meter',
    'ag-meter-root',
    'ag-cmdk-nav-root',
    'ag-context-meter-panel',
    'ag-community-lounge-page',
    'ag-compact-right-pane-root',
    'ag-profile-home-page',
    'ag-sidebar-account-host',
    'ag-sidebar-account-popover-host',
    'ag-sidebar-quota-portal-host',
    'ag-context-insights-page',
    'ag-context-meter-radial-host',
    'ag-context-meter-csb-float-host',
    'ag-context-meter-modal-host',
    'ag-ns-root'
  ]);

  const CODE_COLLAPSE_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      expand: '展开代码',
      collapse: '收起代码',
      copy: '复制',
      copied: '已复制',
      copyFailed: '复制失败',
      collapsedSummary: '已折叠，共 {total} 行（隐藏 {hidden} 行）',
      expandedSummary: '共 {total} 行'
    }),
    'zh-TW': Object.freeze({
      expand: '展開程式碼',
      collapse: '收起程式碼',
      copy: '複製',
      copied: '已複製',
      copyFailed: '複製失敗',
      collapsedSummary: '已摺疊，共 {total} 行（隱藏 {hidden} 行）',
      expandedSummary: '共 {total} 行'
    }),
    en: Object.freeze({
      expand: 'Expand',
      collapse: 'Collapse',
      copy: 'Copy',
      copied: 'Copied',
      copyFailed: 'Copy failed',
      collapsedSummary: 'Collapsed · {total} lines ({hidden} hidden)',
      expandedSummary: '{total} lines'
    }),
    ar: Object.freeze({
      expand: 'توسيع الكود',
      collapse: 'طي الكود',
      copy: 'نسخ',
      copied: 'تم النسخ',
      copyFailed: 'فشل النسخ',
      collapsedSummary: 'مطوي \u00b7 {total} سطر ({hidden} مخفي)',
      expandedSummary: '{total} سطر'
    }),
    bn: Object.freeze({
      expand: 'প্রসারিত করুন',
      collapse: 'সংকুচিত করুন',
      copy: 'কপি করুন',
      copied: 'কপি করা হয়েছে',
      copyFailed: 'কপি ব্যর্থ হয়েছে',
      collapsedSummary: 'সংকুচিত \u00b7 {total} লাইন ({hidden}টি লুকানো)',
      expandedSummary: '{total} লাইন'
    }),
    cs: Object.freeze({
      expand: 'Rozbalit',
      collapse: 'Sbalit',
      copy: 'Kopírovat',
      copied: 'Zkopírováno',
      copyFailed: 'Kopírování selhalo',
      collapsedSummary: 'Sbaleno \u00b7 {total} řádků ({hidden} skryto)',
      expandedSummary: '{total} řádků'
    }),
    de: Object.freeze({
      expand: 'Erweitern',
      collapse: 'Einklappen',
      copy: 'Kopieren',
      copied: 'Kopiert',
      copyFailed: 'Kopieren fehlgeschlagen',
      collapsedSummary: 'Eingeklappt \u00b7 {total} Zeilen ({hidden} ausgeblendet)',
      expandedSummary: '{total} Zeilen'
    }),
    es: Object.freeze({
      expand: 'Expandir',
      collapse: 'Contraer',
      copy: 'Copiar',
      copied: 'Copiado',
      copyFailed: 'Error al copiar',
      collapsedSummary: 'Contraído \u00b7 {total} líneas ({hidden} ocultas)',
      expandedSummary: '{total} líneas'
    }),
    'es-419': Object.freeze({
      expand: 'Expandir',
      collapse: 'Contraer',
      copy: 'Copiar',
      copied: 'Copiado',
      copyFailed: 'Error al copiar',
      collapsedSummary: 'Contraído \u00b7 {total} líneas ({hidden} ocultas)',
      expandedSummary: '{total} líneas'
    }),
    fi: Object.freeze({
      expand: 'Laajenna',
      collapse: 'Tiivistä',
      copy: 'Kopioi',
      copied: 'Kopioitu',
      copyFailed: 'Kopiointi epäonnistui',
      collapsedSummary: 'Tiivistetty \u00b7 {total} riviä ({hidden} piilotettu)',
      expandedSummary: '{total} riviä'
    }),
    fil: Object.freeze({
      expand: 'I-expand',
      collapse: 'Tiklupin',
      copy: 'Kopyahin',
      copied: 'Nakopya',
      copyFailed: 'Nabigo ang pagkopya',
      collapsedSummary: 'Nakatiklop \u00b7 {total} linya ({hidden} nakatago)',
      expandedSummary: '{total} linya'
    }),
    fr: Object.freeze({
      expand: 'Déplier',
      collapse: 'Replier',
      copy: 'Copier',
      copied: 'Copié',
      copyFailed: 'Échec de la copie',
      collapsedSummary: 'Replié \u00b7 {total} lignes ({hidden} masquées)',
      expandedSummary: '{total} lignes'
    }),
    hi: Object.freeze({
      expand: 'कोड फैलाएँ',
      collapse: 'कोड समेटें',
      copy: 'कॉपी करें',
      copied: 'कॉपी किया गया',
      copyFailed: 'कॉपी विफल',
      collapsedSummary: 'समेटा गया \u00b7 {total} पंक्तियाँ ({hidden} छिपी)',
      expandedSummary: '{total} पंक्तियाँ'
    }),
    id: Object.freeze({
      expand: 'Bentangkan',
      collapse: 'Ciutkan',
      copy: 'Salin',
      copied: 'Disalin',
      copyFailed: 'Gagal menyalin',
      collapsedSummary: 'Diciutkan \u00b7 {total} baris ({hidden} disembunyikan)',
      expandedSummary: '{total} baris'
    }),
    it: Object.freeze({
      expand: 'Espandi',
      collapse: 'Comprimi',
      copy: 'Copia',
      copied: 'Copiato',
      copyFailed: 'Copia non riuscita',
      collapsedSummary: 'Compresso \u00b7 {total} righe ({hidden} nascoste)',
      expandedSummary: '{total} righe'
    }),
    ja: Object.freeze({
      expand: '展開',
      collapse: '折りたたむ',
      copy: 'コピー',
      copied: 'コピー済み',
      copyFailed: 'コピー失敗',
      collapsedSummary: '折りたたみ中・全 {total} 行（{hidden} 行非表示）',
      expandedSummary: '全 {total} 行'
    }),
    kk: Object.freeze({
      expand: 'Жаю',
      collapse: 'Жию',
      copy: 'Көшіру',
      copied: 'Көшірілді',
      copyFailed: 'Көшіру сәтсіз аяқталды',
      collapsedSummary: 'Жиылған \u00b7 {total} жол ({hidden} жасырылған)',
      expandedSummary: '{total} жол'
    }),
    ko: Object.freeze({
      expand: '펼치기',
      collapse: '접기',
      copy: '복사',
      copied: '복사됨',
      copyFailed: '복사 실패',
      collapsedSummary: '접힘 \u00b7 총 {total}줄 ({hidden}줄 숨김)',
      expandedSummary: '총 {total}줄'
    }),
    ms: Object.freeze({
      expand: 'Kembangkan',
      collapse: 'Runtuhkan',
      copy: 'Salin',
      copied: 'Disalin',
      copyFailed: 'Salin gagal',
      collapsedSummary: 'Diruntuhkan \u00b7 {total} baris ({hidden} disembunyikan)',
      expandedSummary: '{total} baris'
    }),
    'nb-NO': Object.freeze({
      expand: 'Utvid',
      collapse: 'Fold sammen',
      copy: 'Kopier',
      copied: 'Kopiert',
      copyFailed: 'Kopiering mislyktes',
      collapsedSummary: 'Foldet sammen \u00b7 {total} linjer ({hidden} skjult)',
      expandedSummary: '{total} linjer'
    }),
    nl: Object.freeze({
      expand: 'Uitvouwen',
      collapse: 'Samenvouwen',
      copy: 'Kopiëren',
      copied: 'Gekopieerd',
      copyFailed: 'Kopiëren mislukt',
      collapsedSummary: 'Samengevouwen \u00b7 {total} regels ({hidden} verborgen)',
      expandedSummary: '{total} regels'
    }),
    pl: Object.freeze({
      expand: 'Rozwiń',
      collapse: 'Zwiń',
      copy: 'Kopiuj',
      copied: 'Skopiowano',
      copyFailed: 'Błąd kopiowania',
      collapsedSummary: 'Zwinięto \u00b7 {total} wierszy ({hidden} ukrytych)',
      expandedSummary: '{total} wierszy'
    }),
    'pt-BR': Object.freeze({
      expand: 'Expandir',
      collapse: 'Recolher',
      copy: 'Copiar',
      copied: 'Copiado',
      copyFailed: 'Falha ao copiar',
      collapsedSummary: 'Recolhido \u00b7 {total} linhas ({hidden} ocultas)',
      expandedSummary: '{total} linhas'
    }),
    ro: Object.freeze({
      expand: 'Extinde',
      collapse: 'Restrânge',
      copy: 'Copiază',
      copied: 'Copiat',
      copyFailed: 'Copiere eșuată',
      collapsedSummary: 'Restrâns \u00b7 {total} linii ({hidden} ascunse)',
      expandedSummary: '{total} linii'
    }),
    ru: Object.freeze({
      expand: 'Развернуть',
      collapse: 'Свернуть',
      copy: 'Копировать',
      copied: 'Скопировано',
      copyFailed: 'Ошибка копирования',
      collapsedSummary: 'Свёрнуто \u00b7 {total} строк ({hidden} скрыто)',
      expandedSummary: '{total} строк'
    }),
    si: Object.freeze({
      expand: 'දිගහරින්න',
      collapse: 'හකුළන්න',
      copy: 'පිටපත් කරන්න',
      copied: 'පිටපත් කරන ලදි',
      copyFailed: 'පිටපත් කිරීම අසමත් විය',
      collapsedSummary: 'හකුළා ඇත \u00b7 පේළි {total} ({hidden} සඟවා ඇත)',
      expandedSummary: 'පේළි {total}'
    }),
    sv: Object.freeze({
      expand: 'Utöka',
      collapse: 'Fäll ihop',
      copy: 'Kopiera',
      copied: 'Kopierat',
      copyFailed: 'Kopiering misslyckades',
      collapsedSummary: 'Ihopfälld \u00b7 {total} rader ({hidden} dolda)',
      expandedSummary: '{total} rader'
    }),
    th: Object.freeze({
      expand: 'ขยายโค้ด',
      collapse: 'ยุบโค้ด',
      copy: 'คัดลอก',
      copied: 'คัดลอกแล้ว',
      copyFailed: 'คัดลอกไม่สำเร็จ',
      collapsedSummary: 'ยุบอยู่ \u00b7 {total} บรรทัด (ซ่อน {hidden} บรรทัด)',
      expandedSummary: '{total} บรรทัด'
    }),
    tr: Object.freeze({
      expand: 'Genişlet',
      collapse: 'Daralt',
      copy: 'Kopyala',
      copied: 'Kopyalandı',
      copyFailed: 'Kopyalama başarısız',
      collapsedSummary: 'Daraltıldı \u00b7 {total} satır ({hidden} gizli)',
      expandedSummary: '{total} satır'
    }),
    uk: Object.freeze({
      expand: 'Розгорнути',
      collapse: 'Згорнути',
      copy: 'Копіювати',
      copied: 'Скопійовано',
      copyFailed: 'Помилка копіювання',
      collapsedSummary: 'Згорнуто \u00b7 {total} рядків ({hidden} приховано)',
      expandedSummary: '{total} рядків'
    }),
    uz: Object.freeze({
      expand: 'Yoyish',
      collapse: 'Yig\u2018ish',
      copy: 'Nusxalash',
      copied: 'Nusxalandi',
      copyFailed: 'Nusxalash muvaffaqiyatsiz',
      collapsedSummary: 'Yig\u2018ilgan \u00b7 {total} qator ({hidden} yashirin)',
      expandedSummary: '{total} qator'
    }),
    vi: Object.freeze({
      expand: 'Mở rộng',
      collapse: 'Thu gọn',
      copy: 'Sao chép',
      copied: 'Đã sao chép',
      copyFailed: 'Sao chép thất bại',
      collapsedSummary: 'Đã thu gọn \u00b7 {total} dòng (ẩn {hidden} dòng)',
      expandedSummary: '{total} dòng'
    })
  });

  const COLLAPSE_LANG_BASE_MAP = Object.freeze({
    zh: 'zh-CN',
    tw: 'zh-TW',
    en: 'en',
    ar: 'ar',
    bn: 'bn',
    cs: 'cs',
    cz: 'cs',
    de: 'de',
    es: 'es',
    fi: 'fi',
    fil: 'fil',
    tl: 'fil',
    fr: 'fr',
    hi: 'hi',
    id: 'id',
    in: 'id',
    it: 'it',
    ja: 'ja',
    kk: 'kk',
    ko: 'ko',
    ms: 'ms',
    nb: 'nb-NO',
    no: 'nb-NO',
    nn: 'nb-NO',
    nl: 'nl',
    pl: 'pl',
    pt: 'pt-BR',
    ro: 'ro',
    ru: 'ru',
    si: 'si',
    sv: 'sv',
    th: 'th',
    tr: 'tr',
    uk: 'uk',
    uz: 'uz',
    vi: 'vi'
  });

  function normalizeCollapseLang(lang) {
    const trimmed = String(lang || '').trim();
    if (!trimmed) return 'zh-CN';
    if (Object.prototype.hasOwnProperty.call(CODE_COLLAPSE_I18N, trimmed)) return trimmed;
    const lower = trimmed.toLowerCase().replace(/_/g, '-');
    if (/^zh-(?:tw|hk|mo|hant)(?:-|$)/.test(lower)) return 'zh-TW';
    if (/^es-(?:419|ar|bo|br|bz|cl|co|cr|cu|do|ec|gt|hn|jp|mx|ni|pa|pe|pr|py|sv|us|uy|ve)(?:-|$)/.test(lower)) return 'es-419';
    const base = lower.split('-')[0];
    return COLLAPSE_LANG_BASE_MAP[base] || 'en';
  }

  function formatTemplate(tpl, vars) {
    let out = String(tpl || '');
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        out = out.split(`{${k}}`).join(String(v ?? ''));
      }
    }
    return out;
  }

  function isRtlLang(lang) {
    const raw = String(lang || '').trim().toLowerCase();
    return raw === 'ar' || raw.startsWith('ar-') || raw === 'he' || raw.startsWith('he-') || raw === 'fa' || raw.startsWith('ur');
  }

  function resolveFallbackDict(lang) {
    const norm = normalizeCollapseLang(lang);
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, CODE_COLLAPSE_I18N, 'codeCollapse');
    }
    return CODE_COLLAPSE_I18N[norm] || CODE_COLLAPSE_I18N.en;
  }

  const DEFAULT_ENABLED = true;

  function normalizePrefs(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const enabled = typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_ENABLED;
    const rawThreshold = Number(src.thresholdLines);
    const thresholdLines = Number.isFinite(rawThreshold) && rawThreshold >= 3
      ? Math.min(200, Math.round(rawThreshold))
      : DEFAULT_THRESHOLD_LINES;
    const rawPreview = Number(src.previewLines);
    const previewLines = Number.isFinite(rawPreview) && rawPreview >= 2
      ? Math.min(thresholdLines - 1, Math.round(rawPreview))
      : Math.min(DEFAULT_PREVIEW_LINES, Math.max(2, thresholdLines - 1));
    return { enabled, thresholdLines, previewLines };
  }

  function readStoredPrefs(win) {
    try {
      const storage = win && win.localStorage;
      if (!storage) return normalizePrefs(null);
      const raw = storage.getItem(CODE_COLLAPSE_STORAGE_KEY);
      if (!raw) return normalizePrefs(null);
      return normalizePrefs(JSON.parse(raw));
    } catch {
      return normalizePrefs(null);
    }
  }

  function writeStoredPrefs(win, nextPrefs) {
    try {
      const storage = win && win.localStorage;
      if (!storage) return;
      storage.setItem(CODE_COLLAPSE_STORAGE_KEY, JSON.stringify(normalizePrefs(nextPrefs)));
    } catch { }
  }

  const lineCountCache = new WeakMap();

  function hasCodeLineClass(node) {
    if (!node) return false;
    if (node.classList && typeof node.classList.contains === 'function') {
      return node.classList.contains('code-line');
    }
    return /(?:^|\s)code-line(?:\s|$)/.test(String(node.className || ''));
  }

  function hasCodeBlockClass(node) {
    if (!node) return false;
    if (node.classList && typeof node.classList.contains === 'function') {
      return node.classList.contains('code-block');
    }
    return /(?:^|\s)code-block(?:\s|$)/.test(String(node.className || ''));
  }

  function isPreTag(node) {
    return Boolean(node && String(node.tagName || '').toUpperCase() === 'PRE');
  }

  const INLINE_HIGHLIGHT_TAGS = new Set([
    'SPAN', 'BR', 'WBR', 'B', 'I', 'EM', 'STRONG', 'MARK', 'SMALL', 'S', 'U', 'SUB', 'SUP'
  ]);

  function isInlineHighlightLeaf(node) {
    if (!node || !isElementLike(node)) return false;
    const tag = String(node.tagName || '').toUpperCase();
    if (!INLINE_HIGHLIGHT_TAGS.has(tag)) return false;
    if (hasCodeLineClass(node) || hasCodeBlockClass(node)) return false;
    return true;
  }

  function isFlatHighlightedCodeElement(codeEl) {
    if (!codeEl || hasCodeBlockClass(codeEl) || hasCodeLineClass(codeEl)) return false;
    const ch = codeEl.children;
    const len = ch ? ch.length : 0;
    if (len === 0) return true;
    if (len <= 8) {
      for (let i = 0; i < len; i += 1) {
        if (!isInlineHighlightLeaf(ch[i])) return false;
      }
      return true;
    }
    if (!isInlineHighlightLeaf(ch[0])) return false;
    if (!isInlineHighlightLeaf(ch[1])) return false;
    if (!isInlineHighlightLeaf(ch[len >> 2])) return false;
    if (!isInlineHighlightLeaf(ch[len >> 1])) return false;
    if (!isInlineHighlightLeaf(ch[(len * 3) >> 2])) return false;
    if (!isInlineHighlightLeaf(ch[len - 2])) return false;
    if (!isInlineHighlightLeaf(ch[len - 1])) return false;
    return true;
  }

  function inspectPreStructureOnce(preEl) {
    const result = {
      ownBlocks: [],
      lineNodes: [],
      codeEl: null,
      hasNestedPre: false,
      hasAnyNestedPre: false,
      allBlocksPure: false,
      pureBlockLineTotal: 0,
      codeElHasNoNestedPre: false
    };
    if (!preEl) return result;

    if (!hasCodeBlockClass(preEl) && !hasCodeLineClass(preEl)) {
      const topChildren = preEl.children;
      if (topChildren && topChildren.length > 8 && isFlatHighlightedCodeElement(preEl)) {
        return result;
      }
    }

    let hitDepthCap = false;
    let allBlocksPure = true;
    let pureBlockLineTotal = 0;

    const walk = (node, depth, insideCodeBlock) => {
      if (!node) return;
      if (depth > 24) {
        hitDepthCap = true;
        return;
      }
      const children = node.children || [];
      for (let i = 0; i < children.length; i += 1) {
        const ch = children[i];
        if (!ch || !isElementLike(ch)) continue;
        if (isPreTag(ch)) {
          result.hasAnyNestedPre = true;
          if (!isExcludedNode(ch)) {
            result.hasNestedPre = true;
          }
          continue;
        }
        if (!insideCodeBlock && hasCodeBlockClass(ch)) {
          if (depth <= 16) {
            result.ownBlocks.push(ch);
          }
          const cbChildren = ch.children;
          if (cbChildren && cbChildren.length > 0 && hasCodeLineClass(cbChildren[0]) && hasCodeLineClass(cbChildren[cbChildren.length - 1])) {
            pureBlockLineTotal += cbChildren.length;
            continue;
          }
          allBlocksPure = false;
          walk(ch, depth + 1, true);
          continue;
        }
        if (hasCodeLineClass(ch)) {
          if (depth <= 20) {
            result.lineNodes.push(ch);
          }
          continue;
        }
        const tag = String(ch.tagName || '').toUpperCase();
        if (!insideCodeBlock && tag === 'CODE') {
          if (!result.codeEl && depth <= 12) {
            result.codeEl = ch;
            if (depth <= 1 && isFlatHighlightedCodeElement(ch)) {
              result.codeElHasNoNestedPre = true;
              continue;
            }
          } else if (depth <= 1 && isFlatHighlightedCodeElement(ch)) {
            continue;
          }
        }
        walk(ch, depth + 1, insideCodeBlock);
      }
    };

    walk(preEl, 0, false);

    if (hitDepthCap && !result.hasNestedPre && typeof preEl.querySelectorAll === 'function') {
      try {
        const nestedPres = preEl.querySelectorAll('pre');
        for (let i = 0; i < nestedPres.length; i += 1) {
          const childPre = nestedPres[i];
          if (childPre && childPre !== preEl) {
            result.hasAnyNestedPre = true;
            if (!isExcludedNode(childPre)) {
              result.hasNestedPre = true;
              break;
            }
          }
        }
      } catch { }
    }

    if (result.ownBlocks.length > 0) {
      if (allBlocksPure && pureBlockLineTotal > 0) {
        result.allBlocksPure = true;
        result.pureBlockLineTotal = pureBlockLineTotal;
      } else if (pureBlockLineTotal > 0) {
        const merged = [];
        for (let b = 0; b < result.ownBlocks.length; b += 1) {
          const cb = result.ownBlocks[b];
          const ch = cb && cb.children;
          if (ch && ch.length > 0 && hasCodeLineClass(ch[0]) && hasCodeLineClass(ch[ch.length - 1])) {
            for (let j = 0; j < ch.length; j += 1) merged.push(ch[j]);
          } else if (cb && typeof cb.querySelectorAll === 'function') {
            const inner = cb.querySelectorAll('.code-line');
            for (let j = 0; j < inner.length; j += 1) merged.push(inner[j]);
          }
        }
        if (merged.length > 0) result.lineNodes = merged;
      }
    }

    if (result.codeEl && !result.hasAnyNestedPre) {
      result.codeElHasNoNestedPre = true;
    }

    return result;
  }

  function getOwnCodeBlocks(preEl) {
    return inspectPreStructureOnce(preEl).ownBlocks;
  }

  function findOwnCodeElement(preEl) {
    return inspectPreStructureOnce(preEl).codeEl;
  }

  function isPureCodeLineBlock(node) {
    if (!hasCodeBlockClass(node)) return false;
    const ch = node && node.children;
    return Boolean(ch && ch.length > 0 && hasCodeLineClass(ch[0]) && hasCodeLineClass(ch[ch.length - 1]));
  }

  function hasAnyNestedPreElement(preEl) {
    if (!preEl) return false;
    const chLen = typeof preEl.childElementCount === 'number'
      ? preEl.childElementCount
      : (preEl.children ? preEl.children.length : 0);
    if (chLen === 0) return false;
    if (typeof preEl.querySelector === 'function') {
      try {
        const hit = preEl.querySelector('pre');
        return Boolean(hit && hit !== preEl);
      } catch { }
    }
    let found = false;
    const walk = (node, depth) => {
      if (!node || found || depth > 24) return;
      const children = node.children || [];
      for (let i = 0; i < children.length; i += 1) {
        const ch = children[i];
        if (!ch || !isElementLike(ch)) continue;
        if (isPreTag(ch)) {
          found = true;
          return;
        }
        if (isPureCodeLineBlock(ch)) continue;
        walk(ch, depth + 1);
      }
    };
    walk(preEl, 0);
    return found;
  }

  function hasNestedPre(preEl) {
    return inspectPreStructureOnce(preEl).hasNestedPre;
  }

  function extractOwnPlainText(rootEl, knownHasNestedPre) {
    if (!rootEl) return '';
    if (knownHasNestedPre === false || (knownHasNestedPre !== true && !hasAnyNestedPreElement(rootEl))) {
      return String(rootEl.textContent || '');
    }
    let buf = '';
    const walk = (node, depth) => {
      if (!node || depth > 32) return;
      const list = node.childNodes || node.children || [];
      for (let i = 0; i < list.length; i += 1) {
        const ch = list[i];
        if (!ch) continue;
        if (ch.nodeType === 3) {
          buf += String(ch.nodeValue ?? ch.textContent ?? '');
          continue;
        }
        if (isElementLike(ch)) {
          if (isPreTag(ch)) continue;
          if (ch.childNodes && ch.childNodes.length > 0) {
            walk(ch, depth + 1);
          } else if (ch.children && ch.children.length > 0) {
            walk(ch, depth + 1);
          } else {
            buf += String(ch.textContent || '');
          }
        }
      }
    };
    walk(rootEl, 0);
    return buf;
  }

  function syncOwnCodeBlockTargets(preEl, targetState, knownBlocks) {
    const blocks = Array.isArray(knownBlocks) ? knownBlocks : getOwnCodeBlocks(preEl);
    for (let i = 0; i < blocks.length; i += 1) {
      const cb = blocks[i];
      if (!cb) continue;
      if (targetState === null || targetState === undefined) {
        if (typeof cb.removeAttribute === 'function') cb.removeAttribute(CODE_COLLAPSE_TARGET_ATTR);
      } else if (typeof cb.setAttribute === 'function') {
        cb.setAttribute(CODE_COLLAPSE_TARGET_ATTR, targetState);
      }
    }
    return blocks.length > 0;
  }

  function countNewlinesFast(text) {
    const str = String(text || '');
    let end = str.length;
    if (end === 0) return 0;
    if (str.charCodeAt(end - 1) === 10) {
      end -= 1;
      if (end > 0 && str.charCodeAt(end - 1) === 13) end -= 1;
    }
    if (end === 0) return 0;
    let lines = 1;
    let idx = str.indexOf('\n', 0);
    while (idx !== -1 && idx < end) {
      lines += 1;
      idx = str.indexOf('\n', idx + 1);
    }
    return lines;
  }

  function getCodeLineNodes(preEl, preInfo) {
    if (!preEl) return [];
    const info = preInfo || inspectPreStructureOnce(preEl);
    if (info.ownBlocks.length > 0 && info.allBlocksPure) {
      const out = [];
      for (let b = 0; b < info.ownBlocks.length; b += 1) {
        const ch = info.ownBlocks[b] && info.ownBlocks[b].children;
        if (ch && ch.length > 0) {
          for (let i = 0; i < ch.length; i += 1) out.push(ch[i]);
        }
      }
      if (out.length > 0) return out;
    }
    return info.lineNodes;
  }

  function countCodeLines(preEl, preInfo) {
    if (!preEl) return 0;
    const info = preInfo || inspectPreStructureOnce(preEl);
    if (info.allBlocksPure && info.pureBlockLineTotal > 0) {
      lineCountCache.set(preEl, { kind: 'nodes', ref: info.ownBlocks[0], len: info.pureBlockLineTotal, lines: info.pureBlockLineTotal });
      return info.pureBlockLineTotal;
    }
    if (info.lineNodes.length > 0) {
      const len = info.lineNodes.length;
      lineCountCache.set(preEl, { kind: 'qsa', len, lines: len });
      return len;
    }
    const text = info.codeEl
      ? (info.codeElHasNoNestedPre ? String(info.codeEl.textContent || '') : extractOwnPlainText(info.codeEl, info.hasAnyNestedPre))
      : (info.hasAnyNestedPre ? extractOwnPlainText(preEl, true) : String(preEl.textContent || ''));
    if (!text) return 0;
    const cached = lineCountCache.get(preEl);
    if (cached && cached.kind === 'text' && cached.textRef === text) {
      return cached.lines;
    }
    const lines = countNewlinesFast(text);
    lineCountCache.set(preEl, { kind: 'text', textRef: text, len: text.length, lines });
    return lines;
  }

  function extractLineNodeText(lineEl) {
    if (!lineEl) return '';
    if (typeof lineEl.querySelector === 'function') {
      const contentEl = lineEl.querySelector('.line-content');
      if (contentEl) return String(contentEl.textContent || '');
    }
    const children = lineEl.children || [];
    if (children.length > 0) {
      let buf = '';
      for (let i = 0; i < children.length; i += 1) {
        const ch = children[i];
        const cls = String(ch.className || '');
        if (/\b(?:line-number|gutter|linenumber)\b/i.test(cls)) continue;
        if (String(ch.tagName || '').toUpperCase() === 'BUTTON') continue;
        buf += String(ch.textContent || '');
      }
      if (buf) return buf;
    }
    return String(lineEl.textContent || '');
  }

  function extractCodeText(preEl) {
    if (!preEl) return '';
    const info = inspectPreStructureOnce(preEl);
    const lineNodes = getCodeLineNodes(preEl, info);
    if (lineNodes.length > 0) {
      return lineNodes.map(extractLineNodeText).join('\n');
    }
    if (info.codeEl) {
      return info.codeElHasNoNestedPre
        ? String(info.codeEl.textContent || '')
        : extractOwnPlainText(info.codeEl, info.hasAnyNestedPre);
    }
    return info.hasAnyNestedPre
      ? extractOwnPlainText(preEl, true)
      : String(preEl.textContent || '');
  }

  function isElementLike(node) {
    return Boolean(node && (node.nodeType === 1 || (node.nodeType == null && typeof node.tagName === 'string')));
  }

  function isFastPluginOwnNode(node) {
    if (!node) return false;
    let cur = isElementLike(node) ? node : node.parentNode;
    let guard = 0;
    while (cur && isElementLike(cur) && guard < 16) {
      const id = cur.id;
      if (id && (FAST_PLUGIN_OWN_ROOT_IDS.has(id) || id.startsWith('ag-cm-host-') || id.startsWith('ag-sidebar-account-'))) {
        return true;
      }
      if (typeof cur.getAttribute === 'function') {
        if (cur.getAttribute(CODE_COLLAPSE_BAR_ATTR) === 'true') return true;
        if (cur.getAttribute(CODE_COLLAPSE_IGNORE_ATTR) === 'true') return true;
        if (cur.getAttribute('data-ag-meter-ui') === 'true') return true;
        if (cur.getAttribute('data-ag-plugin-i18n') !== null) return true;
        if (cur.getAttribute('data-ag-composer-glow') !== null) return true;
        if (cur.getAttribute('data-ag-media-gallery') !== null) return true;
        if (cur.getAttribute('data-ag-media-lightbox') !== null) return true;
      }
      const cls = typeof cur.className === 'string' ? cur.className : '';
      if (cls && (cls.includes('ag-cbc-') || cls.includes('ag-cc-'))) {
        return true;
      }
      cur = cur.parentNode;
      guard += 1;
    }
    return false;
  }

  function isExcludedNode(node) {
    if (!node) return false;
    if (isFastPluginOwnNode(node)) return true;
    const el = isElementLike(node) ? node : node.parentNode;
    if (!isElementLike(el)) return false;
    if (typeof el.closest === 'function') {
      if (el.closest(EXCLUDED_CONTAINER_SELECTOR)) return true;
    }
    return false;
  }

  function shouldSkipPre(preEl, preInfo) {
    if (!preEl || !preEl.parentNode) return true;
    if (isExcludedNode(preEl)) return true;

    const info = preInfo || inspectPreStructureOnce(preEl);
    if (info.hasNestedPre) return true;
    return false;
  }

  function narrowToMessageContainerWithoutComposer(container) {
    if (!container || typeof container.querySelector !== 'function') return container;
    const composer = container.querySelector('[contenteditable="true"], textarea');
    if (!composer) return container;
    let cur = container;
    for (let depth = 0; depth < 6 && cur; depth += 1) {
      const children = cur.children || [];
      let nextWrapper = null;
      let msgCandidate = null;
      for (let i = 0; i < children.length; i += 1) {
        const ch = children[i];
        if (!isElementLike(ch) || isExcludedNode(ch)) continue;
        const cls = String(ch.className || '');
        if (/\bpointer-events-none\b/.test(cls)) continue;
        const hasComposer = typeof ch.contains === 'function' ? ch.contains(composer) : Boolean(ch.querySelector?.('[contenteditable="true"], textarea'));
        if (hasComposer) {
          nextWrapper = ch;
          continue;
        }
        const looksLikeMessages = Boolean(
          ch.querySelector?.('[data-testid="agent-response"], [data-turn-index], [data-bubble-side], pre, .md-code-surface')
          || /\b(?:overflow-y-(?:auto|scroll)|flex-grow)\b/.test(cls)
        );
        if (looksLikeMessages) {
          msgCandidate = ch;
          break;
        }
      }
      if (msgCandidate) return msgCandidate;
      if (nextWrapper) {
        cur = nextWrapper;
        continue;
      }
      break;
    }
    return container;
  }

  function isNodeInDocument(node, doc) {
    if (!node || !doc) return false;
    if (typeof node.isConnected === 'boolean') return node.isConnected;
    let cur = node;
    let guard = 0;
    while (cur && guard < 64) {
      if (cur === doc.body || cur === doc.documentElement) return true;
      cur = cur.parentNode;
      guard += 1;
    }
    return false;
  }

  function hasPreAncestorOrSelf(node) {
    let cur = isElementLike(node) ? node : (node && node.parentNode);
    let guard = 0;
    while (cur && guard < 64) {
      if (isElementLike(cur) && isPreTag(cur)) return true;
      cur = cur.parentNode;
      guard += 1;
    }
    return false;
  }

  function resolveChatObserveRoots(doc) {
    if (!doc) return [];
    for (let i = 0; i < CHAT_CONTAINER_SELECTORS.length; i += 1) {
      const sel = CHAT_CONTAINER_SELECTORS[i];
      let rawList = [];
      if (typeof doc.querySelectorAll === 'function') {
        try {
          rawList = Array.from(doc.querySelectorAll(sel) || []);
        } catch {
          rawList = [];
        }
      }
      if (rawList.length === 0 && typeof doc.querySelector === 'function') {
        try {
          const single = doc.querySelector(sel);
          if (single) rawList = [single];
        } catch { }
      }
      const narrowed = [];
      for (let j = 0; j < rawList.length; j += 1) {
        const candidate = rawList[j];
        if (!candidate || isExcludedNode(candidate)) continue;
        const root = narrowToMessageContainerWithoutComposer(candidate);
        if (!root || isExcludedNode(root)) continue;
        if (!narrowed.includes(root)) {
          narrowed.push(root);
        }
      }
      if (narrowed.length > 0) {
        return narrowed.filter((node) => !narrowed.some((other) => other !== node && typeof other.contains === 'function' && other.contains(node)));
      }
    }
    return [];
  }

  function resolveChatObserveRoot(doc) {
    const roots = resolveChatObserveRoots(doc);
    return roots.length > 0 ? roots[0] : null;
  }

  function collectPreElementsFromRoots(doc) {
    if (!doc) return [];
    const roots = resolveChatObserveRoots(doc);
    if (roots.length === 0) {
      const fallbackRoot = doc.body || doc;
      return typeof fallbackRoot.querySelectorAll === 'function'
        ? Array.from(fallbackRoot.querySelectorAll('pre') || [])
        : [];
    }
    if (roots.length === 1) {
      return typeof roots[0].querySelectorAll === 'function'
        ? Array.from(roots[0].querySelectorAll('pre') || [])
        : [];
    }
    const seen = new Set();
    const collected = [];
    for (let i = 0; i < roots.length; i += 1) {
      const root = roots[i];
      if (!root || typeof root.querySelectorAll !== 'function') continue;
      const pres = root.querySelectorAll('pre') || [];
      for (let j = 0; j < pres.length; j += 1) {
        const pre = pres[j];
        if (pre && !seen.has(pre)) {
          seen.add(pre);
          collected.push(pre);
        }
      }
    }
    return collected;
  }

  function ensureStyles(doc, previewLines) {
    if (!doc || !doc.head) return;
    const existing = doc.getElementById(CODE_COLLAPSE_STYLE_ID);
    const maxHeightRem = Math.max(4, Number(previewLines || DEFAULT_PREVIEW_LINES) * 1.45);
    const cssText = `
      pre[${CODE_COLLAPSE_STATE_ATTR}="true"]:not([${CODE_COLLAPSE_DRAGGING_ATTR}="true"]):not([${CODE_COLLAPSE_PARTIAL_ATTR}="true"]) .code-block[${CODE_COLLAPSE_TARGET_ATTR}="true"] {
        max-height: ${maxHeightRem.toFixed(2)}rem !important;
        overflow-y: hidden !important;
        position: relative !important;
        mask-image: linear-gradient(to bottom, #000 62%, transparent 100%);
        -webkit-mask-image: linear-gradient(to bottom, #000 62%, transparent 100%);
      }
      pre[${CODE_COLLAPSE_STATE_ATTR}="true"][${CODE_COLLAPSE_PLAIN_ATTR}="true"]:not([${CODE_COLLAPSE_DRAGGING_ATTR}="true"]):not([${CODE_COLLAPSE_PARTIAL_ATTR}="true"]) {
        max-height: ${maxHeightRem.toFixed(2)}rem !important;
        overflow-y: hidden !important;
        position: relative !important;
        mask-image: linear-gradient(to bottom, #000 62%, transparent 100%);
        -webkit-mask-image: linear-gradient(to bottom, #000 62%, transparent 100%);
      }
      pre[${CODE_COLLAPSE_DRAGGING_ATTR}="true"] .code-block[${CODE_COLLAPSE_TARGET_ATTR}],
      pre[${CODE_COLLAPSE_PARTIAL_ATTR}="true"] .code-block[${CODE_COLLAPSE_TARGET_ATTR}],
      pre[${CODE_COLLAPSE_DRAGGING_ATTR}="true"][${CODE_COLLAPSE_PLAIN_ATTR}="true"],
      pre[${CODE_COLLAPSE_PARTIAL_ATTR}="true"][${CODE_COLLAPSE_PLAIN_ATTR}="true"] {
        max-height: var(--ag-cc-dynamic-max-h, ${maxHeightRem.toFixed(2)}rem) !important;
        overflow-y: hidden !important;
        position: relative !important;
      }
      pre[${CODE_COLLAPSE_MASKED_ATTR}="true"] .code-block[${CODE_COLLAPSE_TARGET_ATTR}],
      pre[${CODE_COLLAPSE_MASKED_ATTR}="true"][${CODE_COLLAPSE_PLAIN_ATTR}="true"] {
        mask-image: linear-gradient(to bottom, #000 66%, transparent 100%);
        -webkit-mask-image: linear-gradient(to bottom, #000 66%, transparent 100%);
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto minmax(min-content, 1fr);
        align-items: center;
        column-gap: 8px;
        row-gap: 0;
        position: relative;
        z-index: 1;
        margin-top: -4px;
        margin-bottom: 10px;
        padding: 5px 12px;
        border-radius: 0 0 10px 10px;
        border: 1px solid rgba(128, 128, 128, 0.24);
        border-top: 1px solid rgba(128, 128, 128, 0.14);
        background: rgba(128, 128, 128, 0.08);
        font-size: 12px;
        line-height: 1.4;
        color: inherit;
        user-select: none;
        -webkit-user-select: none;
        box-sizing: border-box;
        --ag-cc-chevron-fg: #D5D9E2;
        --ag-cc-chevron-hover-fg: #FFFFFF;
        --ag-cc-chevron-hover-bg: rgba(255, 255, 255, 0.11);
        --ag-cc-chevron-drag-bg: rgba(255, 255, 255, 0.16);
        --ag-cc-chevron-focus-ring: rgba(127, 183, 102, 0.72);
        --ag-cc-copy-fg: #D2D2D7;
        --ag-cc-copy-ok-bg: #2E342B;
        --ag-cc-copy-ok-fg: #7FB766;
        --ag-cc-copy-err-bg: rgba(217, 138, 130, 0.12);
        --ag-cc-copy-err-fg: #D98A82;
        --ag-cc-copy-focus-ring: rgba(127, 183, 102, 0.55);
      }
      html[${CODE_COLLAPSE_GLOBAL_DRAGGING_ATTR}="true"],
      html[${CODE_COLLAPSE_GLOBAL_DRAGGING_ATTR}="true"] * {
        cursor: ns-resize !important;
        user-select: none !important;
        -webkit-user-select: none !important;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"][data-ag-cc-dragging="true"],
      [${CODE_COLLAPSE_BAR_ATTR}="true"].ag-cc-dragging {
        cursor: ns-resize;
      }
      html[data-theme="light"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      html[data-agy-theme="light"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      html[data-color-scheme="light"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      html[data-ag-page-theme="light"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      html.light [${CODE_COLLAPSE_BAR_ATTR}="true"],
      html.theme-light [${CODE_COLLAPSE_BAR_ATTR}="true"],
      html.light-theme [${CODE_COLLAPSE_BAR_ATTR}="true"],
      html.ag-dynbg-light [${CODE_COLLAPSE_BAR_ATTR}="true"],
      body[data-theme="light"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      body[data-agy-theme="light"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      body[data-color-scheme="light"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      body[data-ag-page-theme="light"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      body.light [${CODE_COLLAPSE_BAR_ATTR}="true"],
      body.theme-light [${CODE_COLLAPSE_BAR_ATTR}="true"],
      body.light-theme [${CODE_COLLAPSE_BAR_ATTR}="true"],
      body.vscode-light [${CODE_COLLAPSE_BAR_ATTR}="true"],
      [data-theme="light"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      [${CODE_COLLAPSE_BAR_ATTR}="true"][data-ag-theme="light"] {
        --ag-cc-chevron-fg: #384152;
        --ag-cc-chevron-hover-fg: #0F172A;
        --ag-cc-chevron-hover-bg: rgba(15, 23, 42, 0.09);
        --ag-cc-chevron-drag-bg: rgba(15, 23, 42, 0.14);
        --ag-cc-chevron-focus-ring: rgba(45, 110, 42, 0.62);
        --ag-cc-copy-fg: #4E5561;
        --ag-cc-copy-ok-bg: rgba(63, 125, 56, 0.13);
        --ag-cc-copy-ok-fg: #3B7A36;
        --ag-cc-copy-err-bg: rgba(180, 67, 57, 0.10);
        --ag-cc-copy-err-fg: #B44339;
        --ag-cc-copy-focus-ring: rgba(59, 122, 54, 0.45);
      }
      [data-theme="dark"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      [${CODE_COLLAPSE_BAR_ATTR}="true"][data-ag-theme="dark"] {
        --ag-cc-chevron-fg: #D5D9E2;
        --ag-cc-chevron-hover-fg: #FFFFFF;
        --ag-cc-chevron-hover-bg: rgba(255, 255, 255, 0.11);
        --ag-cc-chevron-drag-bg: rgba(255, 255, 255, 0.16);
        --ag-cc-chevron-focus-ring: rgba(127, 183, 102, 0.72);
        --ag-cc-copy-fg: #D2D2D7;
        --ag-cc-copy-ok-bg: #2E342B;
        --ag-cc-copy-ok-fg: #7FB766;
        --ag-cc-copy-err-bg: rgba(217, 138, 130, 0.12);
        --ag-cc-copy-err-fg: #D98A82;
        --ag-cc-copy-focus-ring: rgba(127, 183, 102, 0.55);
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"][dir="rtl"] {
        direction: rtl;
        text-align: right;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-meta {
        justify-self: start;
        min-width: 0;
        max-width: 100%;
        opacity: 0.78;
        font-size: 11.5px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-actions {
        justify-self: end;
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        flex-shrink: 0;
        min-width: 0;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        clip-path: inset(50%);
        white-space: nowrap;
        border: 0;
        pointer-events: none;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        height: 24px;
        padding: 0 9px;
        border-radius: 6px;
        border: 1px solid rgba(128, 128, 128, 0.28);
        background: rgba(128, 128, 128, 0.1);
        color: inherit;
        font-size: 11.5px;
        font-weight: 400;
        white-space: nowrap;
        cursor: pointer;
        transform: translateZ(0) scale(1);
        will-change: transform;
        transition: background-color 120ms ease, border-color 120ms ease, transform 110ms cubic-bezier(0.22, 1, 0.36, 1), opacity 110ms ease;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn:hover,
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn:focus-visible {
        background: rgba(128, 128, 128, 0.22);
        border-color: rgba(128, 128, 128, 0.45);
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn:active {
        transform: translateZ(0) scale(0.96);
        opacity: 0.9;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn {
        position: relative;
        justify-self: center;
        min-width: 40px;
        width: 40px;
        height: 24px;
        padding: 0;
        margin: 0;
        border: none;
        border-radius: 6px;
        background: transparent;
        box-shadow: none;
        outline: none;
        color: var(--ag-cc-chevron-fg);
        cursor: pointer;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
        -webkit-tap-highlight-color: transparent;
        transform: none;
        will-change: auto;
        transition: background-color 140ms ease, color 140ms ease;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn:hover,
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn:focus-visible {
        background: var(--ag-cc-chevron-hover-bg);
        border: none;
        border-color: transparent;
        color: var(--ag-cc-chevron-hover-fg);
        transform: none;
        opacity: 1;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn:focus-visible {
        outline: 1.5px solid var(--ag-cc-chevron-focus-ring);
        outline-offset: 1px;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn:active {
        transform: none;
        opacity: 1;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"][data-ag-cc-dragging="true"] button.ag-cc-btn.ag-cc-chevron-btn,
      [${CODE_COLLAPSE_BAR_ATTR}="true"].ag-cc-dragging button.ag-cc-btn.ag-cc-chevron-btn,
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn.ag-cc-dragging {
        background: var(--ag-cc-chevron-drag-bg);
        color: var(--ag-cc-chevron-hover-fg);
        cursor: ns-resize;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-chevron-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 16px;
        height: 16px;
        pointer-events: none;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-chevron-svg {
        width: 16px;
        height: 16px;
        display: block;
        transform: rotate(var(--ag-cc-chevron-rot, 0deg));
        transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"]:not([data-ag-cc-dragging="true"]):not(.ag-cc-dragging) button.ag-cc-btn.ag-cc-chevron-btn[aria-expanded="false"]:hover .ag-cc-chevron-svg {
        transform: translateY(1.2px) rotate(var(--ag-cc-chevron-rot, 0deg));
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"]:not([data-ag-cc-dragging="true"]):not(.ag-cc-dragging) button.ag-cc-btn.ag-cc-chevron-btn[aria-expanded="true"]:hover .ag-cc-chevron-svg {
        transform: translateY(-1.2px) rotate(var(--ag-cc-chevron-rot, 180deg));
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"][data-ag-cc-dragging="true"] .ag-cc-chevron-svg,
      [${CODE_COLLAPSE_BAR_ATTR}="true"].ag-cc-dragging .ag-cc-chevron-svg {
        transition: none !important;
        transform: rotate(var(--ag-cc-chevron-rot, 0deg)) !important;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn {
        justify-content: flex-end;
        min-width: var(--ag-cc-copy-slot-w, auto);
        height: 24px;
        padding: 0;
        margin: 0;
        border: none;
        border-radius: 6px;
        background: transparent;
        box-shadow: none;
        outline: none;
        color: var(--ag-cc-copy-fg);
        font-size: 12px;
        font-weight: 500;
        line-height: 1;
        flex-shrink: 0;
        white-space: nowrap;
        transform: none;
        will-change: auto;
        transition: none;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn:hover,
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn:active,
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn:focus,
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn:focus-visible {
        background: transparent;
        border: none;
        border-color: transparent;
        box-shadow: none;
        outline: none;
        transform: none;
        opacity: 1;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-copy-pill {
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        gap: 5px;
        height: 24px;
        padding: 0 8px;
        border-radius: 6px;
        border: none;
        background-color: transparent;
        box-shadow: none;
        color: var(--ag-cc-copy-fg);
        font-size: 12px;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        box-sizing: border-box;
        transition: background-color 200ms ease, color 200ms ease, opacity 200ms ease;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn:focus-visible .ag-cc-copy-pill {
        outline: 1.5px solid var(--ag-cc-copy-focus-ring);
        outline-offset: 1px;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn[${CODE_COLLAPSE_COPIED_ATTR}="true"] .ag-cc-copy-pill {
        background-color: var(--ag-cc-copy-ok-bg);
        color: var(--ag-cc-copy-ok-fg);
        border: none;
        box-shadow: none;
        transition: background-color 160ms ease-out, color 160ms ease-out, opacity 160ms ease-out;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn[${CODE_COLLAPSE_COPIED_ATTR}="true"][data-ag-cc-fade="in"] .ag-cc-copy-label {
        animation: ag-cc-copy-fade-in 160ms ease-out 1;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn[${CODE_COLLAPSE_COPY_ERROR_ATTR}="true"] .ag-cc-copy-pill {
        background-color: var(--ag-cc-copy-err-bg);
        color: var(--ag-cc-copy-err-fg);
        border: none;
        box-shadow: none;
        transition: background-color 160ms ease-out, color 160ms ease-out, opacity 160ms ease-out;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-copy-icon {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 13px;
        height: 13px;
        flex-shrink: 0;
        pointer-events: none;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-copy-icon .ag-cc-svg {
        position: absolute;
        inset: 0;
        width: 13px;
        height: 13px;
        display: block;
        transition: opacity 160ms ease-out;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-copy-icon .ag-cc-svg-copy {
        opacity: 1;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-copy-icon .ag-cc-svg-check {
        opacity: 0;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn[${CODE_COLLAPSE_COPIED_ATTR}="true"] .ag-cc-copy-icon .ag-cc-svg-copy {
        opacity: 0;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn[${CODE_COLLAPSE_COPIED_ATTR}="true"] .ag-cc-copy-icon .ag-cc-svg-check {
        opacity: 1;
      }
      [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-copy-label {
        display: inline-block;
        white-space: nowrap;
        line-height: 1;
      }
      @keyframes ag-cc-copy-fade-in {
        0% { opacity: 0.42; }
        100% { opacity: 1; }
      }
      :root[${CODE_COLLAPSE_LITE_ATTR}="true"] pre[${CODE_COLLAPSE_STATE_ATTR}="true"] .code-block[${CODE_COLLAPSE_TARGET_ATTR}],
      :root[${CODE_COLLAPSE_LITE_ATTR}="true"] pre[${CODE_COLLAPSE_STATE_ATTR}="true"][${CODE_COLLAPSE_PLAIN_ATTR}="true"],
      :root[${CODE_COLLAPSE_LITE_ATTR}="true"] pre[${CODE_COLLAPSE_MASKED_ATTR}="true"] .code-block[${CODE_COLLAPSE_TARGET_ATTR}],
      :root[${CODE_COLLAPSE_LITE_ATTR}="true"] pre[${CODE_COLLAPSE_MASKED_ATTR}="true"][${CODE_COLLAPSE_PLAIN_ATTR}="true"],
      [${CODE_COLLAPSE_LITE_ATTR}="true"] pre[${CODE_COLLAPSE_STATE_ATTR}="true"] .code-block[${CODE_COLLAPSE_TARGET_ATTR}],
      [${CODE_COLLAPSE_LITE_ATTR}="true"] pre[${CODE_COLLAPSE_STATE_ATTR}="true"][${CODE_COLLAPSE_PLAIN_ATTR}="true"],
      [${CODE_COLLAPSE_LITE_ATTR}="true"] pre[${CODE_COLLAPSE_MASKED_ATTR}="true"] .code-block[${CODE_COLLAPSE_TARGET_ATTR}],
      [${CODE_COLLAPSE_LITE_ATTR}="true"] pre[${CODE_COLLAPSE_MASKED_ATTR}="true"][${CODE_COLLAPSE_PLAIN_ATTR}="true"],
      pre[${CODE_COLLAPSE_LOCAL_LITE_ATTR}="true"] .code-block[${CODE_COLLAPSE_TARGET_ATTR}],
      pre[${CODE_COLLAPSE_LOCAL_LITE_ATTR}="true"][${CODE_COLLAPSE_PLAIN_ATTR}="true"] {
        mask-image: none !important;
        -webkit-mask-image: none !important;
      }
      :root[${CODE_COLLAPSE_LITE_ATTR}="true"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      [${CODE_COLLAPSE_LITE_ATTR}="true"] [${CODE_COLLAPSE_BAR_ATTR}="true"],
      [${CODE_COLLAPSE_BAR_ATTR}="true"][${CODE_COLLAPSE_LITE_ATTR}="true"],
      [${CODE_COLLAPSE_BAR_ATTR}="true"][${CODE_COLLAPSE_LOCAL_LITE_ATTR}="true"],
      :root[${CODE_COLLAPSE_LITE_ATTR}="true"] [${CODE_COLLAPSE_BAR_ATTR}="true"] *,
      [${CODE_COLLAPSE_LITE_ATTR}="true"] [${CODE_COLLAPSE_BAR_ATTR}="true"] *,
      [${CODE_COLLAPSE_BAR_ATTR}="true"][${CODE_COLLAPSE_LITE_ATTR}="true"] *,
      [${CODE_COLLAPSE_BAR_ATTR}="true"][${CODE_COLLAPSE_LOCAL_LITE_ATTR}="true"] * {
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        box-shadow: none !important;
        transition: none !important;
        transition-duration: 0s !important;
        animation: none !important;
        will-change: auto !important;
      }
      :root[${CODE_COLLAPSE_LITE_ATTR}="true"] [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn:active,
      [${CODE_COLLAPSE_LITE_ATTR}="true"] [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn:active,
      [${CODE_COLLAPSE_BAR_ATTR}="true"][${CODE_COLLAPSE_LITE_ATTR}="true"] button.ag-cc-btn:active,
      [${CODE_COLLAPSE_BAR_ATTR}="true"][${CODE_COLLAPSE_LOCAL_LITE_ATTR}="true"] button.ag-cc-btn:active {
        transform: none !important;
      }
      :root[${CODE_COLLAPSE_LITE_ATTR}="true"] [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn:hover .ag-cc-chevron-svg,
      [${CODE_COLLAPSE_LITE_ATTR}="true"] [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn:hover .ag-cc-chevron-svg,
      [${CODE_COLLAPSE_BAR_ATTR}="true"][${CODE_COLLAPSE_LITE_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn:hover .ag-cc-chevron-svg,
      [${CODE_COLLAPSE_BAR_ATTR}="true"][${CODE_COLLAPSE_LOCAL_LITE_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn:hover .ag-cc-chevron-svg {
        transform: rotate(var(--ag-cc-chevron-rot, 0deg)) !important;
      }
      @media (prefers-reduced-motion: reduce) {
        [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn,
        [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-chevron-btn,
        [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-chevron-svg,
        [${CODE_COLLAPSE_BAR_ATTR}="true"]:not([data-ag-cc-dragging="true"]) button.ag-cc-btn.ag-cc-chevron-btn[aria-expanded="false"]:hover .ag-cc-chevron-svg,
        [${CODE_COLLAPSE_BAR_ATTR}="true"]:not([data-ag-cc-dragging="true"]) button.ag-cc-btn.ag-cc-chevron-btn[aria-expanded="true"]:hover .ag-cc-chevron-svg,
        [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-copy-pill,
        [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn[${CODE_COLLAPSE_COPIED_ATTR}="true"] .ag-cc-copy-pill,
        [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn[${CODE_COLLAPSE_COPY_ERROR_ATTR}="true"] .ag-cc-copy-pill,
        [${CODE_COLLAPSE_BAR_ATTR}="true"] .ag-cc-copy-icon .ag-cc-svg {
          transition: none !important;
          animation: none !important;
          will-change: auto;
        }
        [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn.ag-cc-copy-btn[${CODE_COLLAPSE_COPIED_ATTR}="true"][data-ag-cc-fade="in"] .ag-cc-copy-label {
          animation: none !important;
        }
        [${CODE_COLLAPSE_BAR_ATTR}="true"] button.ag-cc-btn:active {
          transform: none !important;
        }
      }
    `;
    if (existing) {
      if (existing.textContent !== cssText) existing.textContent = cssText;
      return;
    }
    const style = doc.createElement('style');
    style.id = CODE_COLLAPSE_STYLE_ID;
    style.textContent = cssText;
    doc.head.appendChild(style);
  }

  function findScrollContainer(el, win, doc) {
    let cur = el && el.parentNode;
    let guard = 0;
    while (cur && guard < 32) {
      if (isElementLike(cur)) {
        const cls = String(cur.className || '');
        const styleOv = String((cur.style && (cur.style.overflowY || cur.style.overflow)) || '');
        let scrollableStyle = /(?:auto|scroll|overlay)/i.test(styleOv) || /\boverflow-y-(?:auto|scroll)\b/.test(cls);
        if (!scrollableStyle && !styleOv && win && typeof win.getComputedStyle === 'function') {
          try {
            const cs = win.getComputedStyle(cur);
            const computedOv = String((cs && (cs.overflowY || cs.overflow)) || '');
            scrollableStyle = /(?:auto|scroll|overlay)/i.test(computedOv);
          } catch { }
        }
        if (scrollableStyle) {
          const hasOverflow = Number(cur.scrollHeight) > Number(cur.clientHeight) + 2;
          if (hasOverflow || typeof cur.scrollTop === 'number') {
            return cur;
          }
        }
      }
      cur = cur.parentNode;
      guard += 1;
    }
    if (doc && doc.scrollingElement && typeof doc.scrollingElement.scrollTop === 'number') {
      return doc.scrollingElement;
    }
    return null;
  }

  function anchorViewportOnCollapse(preEl, barEl, applyCollapseFn, win, doc) {
    const canMeasure = Boolean(
      preEl && typeof preEl.getBoundingClientRect === 'function'
      && barEl && typeof barEl.getBoundingClientRect === 'function'
    );
    if (!canMeasure) {
      applyCollapseFn();
      return { adjusted: false, delta: 0 };
    }
    const scroller = findScrollContainer(preEl, win, doc);
    let containerTop = 0;
    let beforeScrollTop = 0;
    if (scroller) {
      beforeScrollTop = Number(scroller.scrollTop || 0);
      if (typeof scroller.getBoundingClientRect === 'function') {
        try { containerTop = Number(scroller.getBoundingClientRect().top || 0); } catch { }
      }
    } else if (win && typeof win.scrollY === 'number') {
      beforeScrollTop = Number(win.scrollY || 0);
    }

    let beforePreRect = null;
    let beforeBarRect = null;
    try {
      beforePreRect = preEl.getBoundingClientRect();
      beforeBarRect = barEl.getBoundingClientRect();
    } catch {
      applyCollapseFn();
      return { adjusted: false, delta: 0 };
    }

    applyCollapseFn();

    let afterPreRect = null;
    let afterBarRect = null;
    try {
      afterPreRect = preEl.getBoundingClientRect();
      afterBarRect = barEl.getBoundingClientRect();
    } catch {
      return { adjusted: false, delta: 0 };
    }

    const deltaBar = Number(afterBarRect.top) - Number(beforeBarRect.top);
    const preWasAboveFold = Number(beforePreRect.top) < containerTop - 4;
    if (!preWasAboveFold && deltaBar >= -24) {
      return { adjusted: false, delta: 0 };
    }

    let targetDelta = deltaBar;
    if (preWasAboveFold && Number(afterPreRect.top) - targetDelta < containerTop) {
      targetDelta = Number(afterPreRect.top) - (containerTop + 16);
    }
    if (!Number.isFinite(targetDelta) || Math.abs(targetDelta) < 1) {
      return { adjusted: false, delta: 0 };
    }

    if (scroller && typeof scroller.scrollTop === 'number') {
      const nextTop = Math.max(0, Math.round(beforeScrollTop + targetDelta));
      const applied = nextTop - beforeScrollTop;
      scroller.scrollTop = nextTop;
      return { adjusted: applied !== 0, delta: applied };
    }
    if (win && typeof win.scrollBy === 'function') {
      const applied = Math.round(targetDelta);
      try { win.scrollBy(0, applied); } catch { }
      return { adjusted: applied !== 0, delta: applied };
    }
    return { adjusted: false, delta: 0 };
  }

  function copyTextToClipboard(text, win, doc) {
    if (typeof text !== 'string' || text.length === 0) {
      return Promise.resolve(false);
    }
    try {
      if (win && win.navigator && win.navigator.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
        return Promise.resolve(win.navigator.clipboard.writeText(text)).then(() => true).catch(() => false);
      }
    } catch { }
    try {
      if (doc && doc.body && typeof doc.execCommand === 'function') {
        const ta = doc.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', 'readonly');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.pointerEvents = 'none';
        doc.body.appendChild(ta);
        ta.select();
        const ok = Boolean(doc.execCommand('copy'));
        doc.body.removeChild(ta);
        return Promise.resolve(ok);
      }
    } catch { }
    return Promise.resolve(false);
  }

  function isReducedMotionPreferred(winObj) {
    try {
      if (winObj && typeof winObj.matchMedia === 'function') {
        return Boolean(winObj.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
      }
    } catch { }
    return false;
  }

  function readDomLiteModeFlag(docObj) {
    if (!docObj) return null;
    try {
      const rootVal = typeof docObj.documentElement?.getAttribute === 'function'
        ? docObj.documentElement.getAttribute(CODE_COLLAPSE_LITE_ATTR)
        : null;
      const bodyVal = typeof docObj.body?.getAttribute === 'function'
        ? docObj.body.getAttribute(CODE_COLLAPSE_LITE_ATTR)
        : null;
      if (rootVal === 'true' || bodyVal === 'true') return true;
      if (rootVal === 'false' || bodyVal === 'false') return false;
    } catch { }
    return null;
  }

  function extractLiteModeEventFlag(ev) {
    if (!ev || typeof ev !== 'object') return null;
    const detail = ev.detail;
    if (typeof detail === 'boolean') return detail;
    if (detail && typeof detail === 'object') {
      const keys = ['enabled', 'active', 'liteMode', 'lite', 'litePerformanceMode'];
      for (let i = 0; i < keys.length; i += 1) {
        if (typeof detail[keys[i]] === 'boolean') return detail[keys[i]];
      }
    }
    return null;
  }

  function createSvgNode(doc, tag, attrs) {
    const el = (doc && typeof doc.createElementNS === 'function')
      ? doc.createElementNS(SVG_NS, tag)
      : doc.createElement(tag);
    if (attrs && el && typeof el.setAttribute === 'function') {
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
      }
    }
    return el;
  }

  function estimateTextPixelWidthFallback(str) {
    const s = String(str || '');
    let px = 0;
    for (const ch of s) {
      const code = ch.codePointAt(0) || 0;
      if (
        (code >= 0x2E80 && code <= 0x9FFF)
        || (code >= 0xAC00 && code <= 0xD7AF)
        || (code >= 0xF900 && code <= 0xFAFF)
        || (code >= 0xFF01 && code <= 0xFF60)
      ) {
        px += 12.2;
      } else if ('ilIjtfr1.,:;!|\'"` '.includes(ch)) {
        px += 3.9;
      } else if ('MW@#%&QGO0'.includes(ch) || (code >= 0x0410 && code <= 0x042F)) {
        px += 8.2;
      } else {
        px += 6.7;
      }
    }
    return px;
  }

  function normalizeRoutePathname(loc) {
    if (!loc) return '';
    let rawHref = '';
    let rawPath = '';
    try { rawHref = String(loc.href || '').trim(); } catch { rawHref = ''; }
    try { rawPath = String(loc.pathname || '').trim(); } catch { rawPath = ''; }
    let pathname = '';
    let hashRoute = '';
    if (rawHref) {
      try {
        const u = new URL(rawHref, 'http://localhost');
        pathname = u.pathname || '/';
        if (u.hash && u.hash.startsWith('#/')) {
          const hq = u.hash.indexOf('?');
          hashRoute = (hq >= 0 ? u.hash.slice(0, hq) : u.hash).replace(/\/+$/, '');
        }
      } catch {
        const noHash = rawHref.split('#')[0];
        const noQuery = noHash.split('?')[0];
        pathname = noQuery.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/]*/, '') || '/';
      }
    } else if (rawPath) {
      pathname = rawPath.split('#')[0].split('?')[0] || '/';
    }
    if (!pathname) return '';
    try { pathname = decodeURIComponent(pathname); } catch { }
    pathname = pathname.replace(/\/+$/, '') || '/';
    if (hashRoute) {
      try { hashRoute = decodeURIComponent(hashRoute); } catch { }
      return `${pathname}${hashRoute}`;
    }
    return pathname;
  }

  function getExpectedSplitSlotCount(winObj) {
    if (!winObj) return 1;
    const routerLoc = readLiveRouterLocation(winObj);
    const pathCandidates = [];
    if (routerLoc) {
      const rp = normalizeRoutePathname(routerLoc);
      if (rp) pathCandidates.push(rp);
    }
    if (winObj.location) {
      const lp = normalizeRoutePathname(winObj.location);
      if (lp && !pathCandidates.includes(lp)) pathCandidates.push(lp);
    }
    for (let i = 0; i < pathCandidates.length; i += 1) {
      const p = pathCandidates[i];
      const match = p.match(/\/c\/([^/?#]+)/i);
      if (!match || !match[1]) continue;
      let seg = match[1];
      try { seg = decodeURIComponent(seg); } catch { }
      if (!seg.includes('+')) return 1;
      const slots = seg.split('+').map((s) => String(s || '').trim()).filter(Boolean);
      return slots.length >= 2 ? slots.length : 1;
    }
    return 1;
  }

  function createCodeBlockCollapseController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const win = deps.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const externalT = typeof deps.t === 'function' ? deps.t : null;
    const externalIsHidden = typeof deps.isHidden === 'function' ? deps.isHidden : null;

    let currentLang = deps.lang || 'zh-CN';
    let prefs = deps.prefs ? normalizePrefs(deps.prefs) : readStoredPrefs(win);
    let observer = null;
    let observedTargets = [];
    let observingChatRoot = false;
    let splitMountObserver = null;
    let splitMountTarget = null;
    let lastObservedRootsCheckAt = 0;
    let scanTimer = null;
    let scanRafId = null;
    let sliceTimerId = null;
    let sliceRafId = null;
    let routeRecheckTimers = [];
    let started = false;
    let pendingWhileHidden = false;
    let ownDomMutationDepth = 0;
    let lastScanFinishedAt = 0;
    let visibilityListener = null;
    let windowFocusListener = null;
    let focusListenerTarget = null;
    let liteModeListener = null;
    let liteModeListenerTarget = null;
    let liteModeEventState = null;
    let routeEpoch = 0;
    let lastKnownRoutePath = '';

    const barMap = new Map();
    const copyFeedbackTimers = new Map();
    const copyActionSeqMap = new WeakMap();
    const copyBtnPartsMap = new WeakMap();
    const toggleBtnPartsMap = new WeakMap();
    const suppressToggleClickUntilMap = new WeakMap();
    const preFingerprintMap = new WeakMap();
    const copySlotWidthCache = new Map();
    let activeDragSession = null;
    let measureCanvasCtx = undefined;
    let cachedUiFontFamily = '';
    const dirtyPres = new Set();
    const pendingAddedNodes = new Set();
    const pendingCharTargets = new Set();
    const pendingPreQueue = [];
    const pendingPreQueuedSet = new Set();
    let copyActionSeq = 0;
    let needsFullScan = false;

    function getCopyMeasureCtx() {
      if (measureCanvasCtx !== undefined) return measureCanvasCtx;
      measureCanvasCtx = null;
      try {
        if (doc && typeof doc.createElement === 'function') {
          const cv = doc.createElement('canvas');
          if (cv && typeof cv.getContext === 'function') {
            measureCanvasCtx = cv.getContext('2d') || null;
          }
        }
      } catch {
        measureCanvasCtx = null;
      }
      return measureCanvasCtx;
    }

    function resolveUiFontFamily() {
      if (cachedUiFontFamily) return cachedUiFontFamily;
      try {
        if (win && typeof win.getComputedStyle === 'function') {
          const refEl = (doc && doc.body) || (doc && doc.documentElement) || null;
          if (refEl) {
            const fam = String(win.getComputedStyle(refEl)?.fontFamily || '').trim();
            if (fam) {
              cachedUiFontFamily = fam;
              return cachedUiFontFamily;
            }
          }
        }
      } catch { }
      cachedUiFontFamily = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      return cachedUiFontFamily;
    }

    function measureLabelWidthPx(text) {
      const ctx = getCopyMeasureCtx();
      if (ctx && typeof ctx.measureText === 'function') {
        try {
          ctx.font = `500 12px ${resolveUiFontFamily()}`;
          const m = ctx.measureText(String(text || ''));
          const w = Number(m && m.width);
          if (Number.isFinite(w) && w > 0) return w;
        } catch { }
      }
      return estimateTextPixelWidthFallback(text);
    }

    function resolveCopySlotMinWidthPx() {
      const copyLabel = translateKey('copy');
      const copiedLabel = translateKey('copied');
      const cacheKey = `${currentLang}::${copyLabel}::${copiedLabel}`;
      const hit = copySlotWidthCache.get(cacheKey);
      if (hit) return hit;
      const pillFixedOverhead = 16 + 13 + 5;
      const maxTextW = Math.max(measureLabelWidthPx(copyLabel), measureLabelWidthPx(copiedLabel));
      const slotPx = Math.max(48, Math.ceil(pillFixedOverhead + maxTextW + 4));
      if (copySlotWidthCache.size > 96) copySlotWidthCache.clear();
      copySlotWidthCache.set(cacheKey, slotPx);
      return slotPx;
    }

    function isLiteModeActive() {
      const domFlag = readDomLiteModeFlag(doc);
      if (domFlag !== null) return domFlag;
      return liteModeEventState === true;
    }

    function syncNodeLocalLiteAttr(preEl, barEl) {
      const useFallbackAttr = liteModeEventState === true && readDomLiteModeFlag(doc) === null;
      const targets = [preEl, barEl];
      for (let i = 0; i < targets.length; i += 1) {
        const el = targets[i];
        if (!el) continue;
        if (useFallbackAttr) {
          if (typeof el.setAttribute === 'function' && (typeof el.getAttribute !== 'function' || el.getAttribute(CODE_COLLAPSE_LOCAL_LITE_ATTR) !== 'true')) {
            el.setAttribute(CODE_COLLAPSE_LOCAL_LITE_ATTR, 'true');
          }
        } else if (typeof el.removeAttribute === 'function' && (typeof el.getAttribute !== 'function' || el.getAttribute(CODE_COLLAPSE_LOCAL_LITE_ATTR) !== null)) {
          el.removeAttribute(CODE_COLLAPSE_LOCAL_LITE_ATTR);
        }
      }
    }

    function syncAllBarsLocalLiteAttr() {
      ownDomMutationDepth += 1;
      try {
        for (const [preEl, barEl] of barMap.entries()) {
          syncNodeLocalLiteAttr(preEl, barEl);
        }
      } finally {
        ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
      }
    }

    function handleLiteModeEvent(ev) {
      const domFlag = readDomLiteModeFlag(doc);
      const evFlag = extractLiteModeEventFlag(ev);
      if (domFlag !== null) {
        liteModeEventState = null;
      } else if (evFlag !== null) {
        liteModeEventState = evFlag;
      } else {
        liteModeEventState = null;
      }
      syncAllBarsLocalLiteAttr();
    }

    function addClassToken(el, token) {
      if (!el || !token) return;
      if (el.classList && typeof el.classList.add === 'function') {
        el.classList.add(token);
        return;
      }
      const cur = String(el.className || '').trim();
      const parts = cur ? cur.split(/\s+/) : [];
      if (!parts.includes(token)) {
        parts.push(token);
        const next = parts.join(' ');
        if (typeof el.setAttribute === 'function') el.setAttribute('class', next);
        else el.className = next;
      }
    }

    function removeClassToken(el, token) {
      if (!el || !token) return;
      if (el.classList && typeof el.classList.remove === 'function') {
        el.classList.remove(token);
        return;
      }
      const cur = String(el.className || '').trim();
      if (!cur) return;
      const parts = cur.split(/\s+/).filter((p) => p && p !== token);
      if (parts.length === cur.split(/\s+/).length) return;
      const next = parts.join(' ');
      if (typeof el.setAttribute === 'function') el.setAttribute('class', next);
      else el.className = next;
    }

    function setGlobalDraggingCursorState(active) {
      if (!doc) return;
      const root = doc.documentElement;
      const body = doc.body;
      if (active) {
        if (root && typeof root.setAttribute === 'function') {
          root.setAttribute(CODE_COLLAPSE_GLOBAL_DRAGGING_ATTR, 'true');
        }
        if (body && body.style) {
          body.style.cursor = 'ns-resize';
        }
      } else {
        if (root && typeof root.removeAttribute === 'function' && typeof root.getAttribute === 'function' && root.getAttribute(CODE_COLLAPSE_GLOBAL_DRAGGING_ATTR) !== null) {
          root.removeAttribute(CODE_COLLAPSE_GLOBAL_DRAGGING_ATTR);
        }
        if (root && root.style && root.style.cursor === 'ns-resize') {
          if (typeof root.style.removeProperty === 'function') root.style.removeProperty('cursor');
          else root.style.cursor = '';
        }
        if (body && body.style && body.style.cursor === 'ns-resize') {
          if (typeof body.style.removeProperty === 'function') body.style.removeProperty('cursor');
          else body.style.cursor = '';
        }
      }
    }

    function applyCopySlotWidth(copyBtn) {
      if (!copyBtn || !copyBtn.style) return;
      const slotPx = `${resolveCopySlotMinWidthPx()}px`;
      if (copyBtn.style.minWidth !== slotPx) {
        copyBtn.style.minWidth = slotPx;
      }
      const curVar = typeof copyBtn.style.getPropertyValue === 'function'
        ? copyBtn.style.getPropertyValue('--ag-cc-copy-slot-w')
        : (copyBtn.style['--ag-cc-copy-slot-w'] || '');
      if (curVar !== slotPx) {
        if (typeof copyBtn.style.setProperty === 'function') {
          copyBtn.style.setProperty('--ag-cc-copy-slot-w', slotPx);
        } else {
          copyBtn.style['--ag-cc-copy-slot-w'] = slotPx;
        }
      }
    }

    function ensureCopyButtonParts(copyBtn) {
      let parts = copyBtnPartsMap.get(copyBtn);
      if (!parts) {
        const pillEl = doc.createElement('span');
        pillEl.className = 'ag-cc-copy-pill';

        const iconWrapEl = doc.createElement('span');
        iconWrapEl.className = 'ag-cc-copy-icon';
        iconWrapEl.setAttribute('aria-hidden', 'true');

        const copySvg = createSvgNode(doc, 'svg', {
          class: 'ag-cc-svg ag-cc-svg-copy',
          viewBox: '0 0 16 16',
          width: '13',
          height: '13',
          fill: 'none',
          'aria-hidden': 'true',
          focusable: 'false'
        });
        copySvg.appendChild(createSvgNode(doc, 'rect', {
          x: '5.25',
          y: '2.25',
          width: '8.25',
          height: '9.75',
          rx: '1.5',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.35'
        }));
        copySvg.appendChild(createSvgNode(doc, 'path', {
          d: 'M3.25 5.25V12.4C3.25 13.28 3.97 14 4.85 14H10.75',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.35',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        }));

        const checkSvg = createSvgNode(doc, 'svg', {
          class: 'ag-cc-svg ag-cc-svg-check',
          viewBox: '0 0 16 16',
          width: '13',
          height: '13',
          fill: 'none',
          'aria-hidden': 'true',
          focusable: 'false'
        });
        checkSvg.appendChild(createSvgNode(doc, 'path', {
          d: 'M3.1 8.4L6.45 11.75L13.1 4.75',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.65',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        }));

        iconWrapEl.appendChild(copySvg);
        iconWrapEl.appendChild(checkSvg);

        const labelEl = doc.createElement('span');
        labelEl.className = 'ag-cc-copy-label';

        pillEl.appendChild(iconWrapEl);
        pillEl.appendChild(labelEl);

        const ownTextDesc = Object.getOwnPropertyDescriptor(copyBtn, 'textContent');
        const isPlainValueTextMock = Boolean(ownTextDesc && Object.prototype.hasOwnProperty.call(ownTextDesc, 'value'));

        parts = { pillEl, iconWrapEl, copySvg, checkSvg, labelEl, isPlainValueTextMock };
        copyBtnPartsMap.set(copyBtn, parts);
      }
      if (parts.pillEl.parentNode !== copyBtn) {
        if (!parts.isPlainValueTextMock) {
          copyBtn.textContent = '';
        }
        copyBtn.appendChild(parts.pillEl);
      }
      return parts;
    }

    function setCopyButtonVisual(copyBtn, visualState, labelText, opts = {}) {
      if (!copyBtn) return;
      const parts = ensureCopyButtonParts(copyBtn);
      const nextText = String(labelText ?? '');
      if (parts.labelEl.textContent !== nextText) {
        parts.labelEl.textContent = nextText;
      }
      if (parts.isPlainValueTextMock && copyBtn.textContent !== nextText) {
        copyBtn.textContent = nextText;
      }
      if (copyBtn.getAttribute('aria-label') !== nextText) {
        copyBtn.setAttribute('aria-label', nextText);
      }
      if (visualState === 'copied') {
        if (copyBtn.getAttribute(CODE_COLLAPSE_COPY_ERROR_ATTR) !== null) {
          copyBtn.removeAttribute(CODE_COLLAPSE_COPY_ERROR_ATTR);
        }
        if (copyBtn.getAttribute(CODE_COLLAPSE_COPIED_ATTR) !== 'true') {
          copyBtn.setAttribute(CODE_COLLAPSE_COPIED_ATTR, 'true');
        }
        if (opts.animateFade && copyBtn.getAttribute('data-ag-cc-fade') !== 'in') {
          copyBtn.setAttribute('data-ag-cc-fade', 'in');
        }
      } else if (visualState === 'error') {
        if (copyBtn.getAttribute(CODE_COLLAPSE_COPIED_ATTR) !== null) {
          copyBtn.removeAttribute(CODE_COLLAPSE_COPIED_ATTR);
        }
        if (copyBtn.getAttribute('data-ag-cc-fade') !== null) {
          copyBtn.removeAttribute('data-ag-cc-fade');
        }
        if (copyBtn.getAttribute(CODE_COLLAPSE_COPY_ERROR_ATTR) !== 'true') {
          copyBtn.setAttribute(CODE_COLLAPSE_COPY_ERROR_ATTR, 'true');
        }
      } else {
        if (copyBtn.getAttribute(CODE_COLLAPSE_COPIED_ATTR) !== null) {
          copyBtn.removeAttribute(CODE_COLLAPSE_COPIED_ATTR);
        }
        if (copyBtn.getAttribute(CODE_COLLAPSE_COPY_ERROR_ATTR) !== null) {
          copyBtn.removeAttribute(CODE_COLLAPSE_COPY_ERROR_ATTR);
        }
        if (copyBtn.getAttribute('data-ag-cc-fade') !== null) {
          copyBtn.removeAttribute('data-ag-cc-fade');
        }
      }
      applyCopySlotWidth(copyBtn);
    }

    function ensureToggleButtonParts(toggleBtn) {
      let parts = toggleBtnPartsMap.get(toggleBtn);
      if (!parts) {
        const iconWrapEl = doc.createElement('span');
        iconWrapEl.className = 'ag-cc-chevron-icon';
        iconWrapEl.setAttribute('aria-hidden', 'true');

        const chevronSvg = createSvgNode(doc, 'svg', {
          class: 'ag-cc-chevron-svg',
          viewBox: '0 0 18 18',
          width: '16',
          height: '16',
          fill: 'none',
          'aria-hidden': 'true',
          focusable: 'false'
        });
        chevronSvg.appendChild(createSvgNode(doc, 'path', {
          d: 'M4.25 6.75L9 11.5L13.75 6.75',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        }));
        iconWrapEl.appendChild(chevronSvg);

        const srLabelEl = doc.createElement('span');
        srLabelEl.className = 'ag-cc-sr-only';

        const ownTextDesc = Object.getOwnPropertyDescriptor(toggleBtn, 'textContent');
        const isPlainValueTextMock = Boolean(ownTextDesc && Object.prototype.hasOwnProperty.call(ownTextDesc, 'value'));

        parts = { iconWrapEl, chevronSvg, srLabelEl, isPlainValueTextMock };
        toggleBtnPartsMap.set(toggleBtn, parts);
      }
      if (parts.iconWrapEl.parentNode !== toggleBtn) {
        if (!parts.isPlainValueTextMock) {
          toggleBtn.textContent = '';
        }
        toggleBtn.appendChild(parts.iconWrapEl);
        toggleBtn.appendChild(parts.srLabelEl);
      }
      return parts;
    }

    function setToggleButtonVisual(toggleBtn, isExpanded, labelText, customRotDeg) {
      if (!toggleBtn) return;
      const parts = ensureToggleButtonParts(toggleBtn);
      const nextText = String(labelText ?? '');
      if (parts.srLabelEl.textContent !== nextText) {
        parts.srLabelEl.textContent = nextText;
      }
      if (parts.isPlainValueTextMock && toggleBtn.textContent !== nextText) {
        toggleBtn.textContent = nextText;
      }
      if (toggleBtn.getAttribute('aria-label') !== nextText) {
        toggleBtn.setAttribute('aria-label', nextText);
      }
      const nextExpandedStr = isExpanded ? 'true' : 'false';
      if (toggleBtn.getAttribute('aria-expanded') !== nextExpandedStr) {
        toggleBtn.setAttribute('aria-expanded', nextExpandedStr);
      }
      const deg = Number.isFinite(customRotDeg) ? customRotDeg : (isExpanded ? 180 : 0);
      const nextRotStr = `${deg.toFixed(1)}deg`;
      if (toggleBtn.style) {
        const curRot = typeof toggleBtn.style.getPropertyValue === 'function'
          ? toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot')
          : (toggleBtn.style['--ag-cc-chevron-rot'] || '');
        if (curRot !== nextRotStr) {
          if (typeof toggleBtn.style.setProperty === 'function') {
            toggleBtn.style.setProperty('--ag-cc-chevron-rot', nextRotStr);
          } else {
            toggleBtn.style['--ag-cc-chevron-rot'] = nextRotStr;
          }
        }
      }
    }

    function setPreDynamicMaxHeightPx(preEl, heightPx) {
      if (!preEl || !preEl.style) return;
      const val = `${Math.max(24, Math.round(heightPx))}px`;
      const cur = typeof preEl.style.getPropertyValue === 'function'
        ? preEl.style.getPropertyValue('--ag-cc-dynamic-max-h')
        : (preEl.style['--ag-cc-dynamic-max-h'] || '');
      if (cur === val) return;
      if (typeof preEl.style.setProperty === 'function') {
        preEl.style.setProperty('--ag-cc-dynamic-max-h', val);
      } else {
        preEl.style['--ag-cc-dynamic-max-h'] = val;
      }
    }

    function readPreDynamicMaxHeightPx(preEl) {
      if (!preEl || !preEl.style) return 0;
      const raw = typeof preEl.style.getPropertyValue === 'function'
        ? preEl.style.getPropertyValue('--ag-cc-dynamic-max-h')
        : (preEl.style['--ag-cc-dynamic-max-h'] || '');
      const parsed = parseFloat(String(raw || ''));
      return Number.isFinite(parsed) && parsed > 16 ? parsed : 0;
    }

    function clearDraggingVisualFlags(preEl, barEl, toggleBtn) {
      if (preEl && typeof preEl.removeAttribute === 'function' && typeof preEl.getAttribute === 'function' && preEl.getAttribute(CODE_COLLAPSE_DRAGGING_ATTR) !== null) {
        preEl.removeAttribute(CODE_COLLAPSE_DRAGGING_ATTR);
      }
      if (barEl) {
        if (typeof barEl.removeAttribute === 'function' && typeof barEl.getAttribute === 'function' && barEl.getAttribute('data-ag-cc-dragging') !== null) {
          barEl.removeAttribute('data-ag-cc-dragging');
        }
        removeClassToken(barEl, 'ag-cc-dragging');
        const btn = toggleBtn || (typeof barEl.querySelector === 'function' ? barEl.querySelector('button[data-ag-cc-action="toggle"]') : null);
        if (btn) removeClassToken(btn, 'ag-cc-dragging');
      } else if (toggleBtn) {
        removeClassToken(toggleBtn, 'ag-cc-dragging');
      }
      setGlobalDraggingCursorState(false);
    }

    function clearPreDynamicDragStyles(preEl, barEl, toggleBtn) {
      clearDraggingVisualFlags(preEl, barEl, toggleBtn);
      if (preEl) {
        if (typeof preEl.removeAttribute === 'function') {
          preEl.removeAttribute(CODE_COLLAPSE_PARTIAL_ATTR);
          preEl.removeAttribute(CODE_COLLAPSE_MASKED_ATTR);
          preEl.removeAttribute(CODE_COLLAPSE_PROGRESS_ATTR);
        }
        if (preEl.style) {
          if (typeof preEl.style.removeProperty === 'function') {
            preEl.style.removeProperty('--ag-cc-dynamic-max-h');
          } else {
            delete preEl.style['--ag-cc-dynamic-max-h'];
          }
        }
      }
    }

    function cancelActiveDragSession(preFilter) {
      if (!activeDragSession) return;
      if (preFilter && activeDragSession.preEl !== preFilter) return;
      const sess = activeDragSession;
      activeDragSession = null;
      try { sess.cleanupListeners(); } catch { }
      ownDomMutationDepth += 1;
      try {
        clearDraggingVisualFlags(sess.preEl, sess.barEl, sess.toggleBtn);
      } finally {
        ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
      }
    }

    function settleActiveDragSession(reason) {
      if (!activeDragSession) return;
      const sess = activeDragSession;
      if (typeof sess.settle === 'function') {
        sess.settle(reason || 'interrupt');
      } else {
        cancelActiveDragSession();
      }
    }

    function resolvePrimaryCollapsibleBox(preEl) {
      if (!preEl) return null;
      if (preEl.getAttribute(CODE_COLLAPSE_PLAIN_ATTR) === 'true') return preEl;
      const blocks = getOwnCodeBlocks(preEl);
      if (blocks.length > 0 && blocks[0]) return blocks[0];
      return preEl;
    }

    function resolveRootFontSizePx() {
      try {
        if (win && typeof win.getComputedStyle === 'function' && doc && doc.documentElement) {
          const fsPx = parseFloat(win.getComputedStyle(doc.documentElement)?.fontSize || '');
          if (Number.isFinite(fsPx) && fsPx > 4) return fsPx;
        }
      } catch { }
      return 16;
    }

    function measureCodeUnitLineHeightPx(preEl, boxEl) {
      const lineNodes = getCodeLineNodes(preEl);
      if (lineNodes.length > 0 && lineNodes[0] && typeof lineNodes[0].getBoundingClientRect === 'function') {
        try {
          const lh = Number(lineNodes[0].getBoundingClientRect()?.height);
          if (Number.isFinite(lh) && lh >= 10 && lh <= 80) return lh;
        } catch { }
      }
      const target = boxEl || preEl;
      if (win && typeof win.getComputedStyle === 'function' && target) {
        try {
          const cs = win.getComputedStyle(target);
          const lhPx = parseFloat(String(cs?.lineHeight || ''));
          if (Number.isFinite(lhPx) && lhPx >= 10 && lhPx <= 80) return lhPx;
          const fsPx = parseFloat(String(cs?.fontSize || ''));
          if (Number.isFinite(fsPx) && fsPx >= 8 && fsPx <= 48) return fsPx * 1.45;
        } catch { }
      }
      return Math.max(16, Math.round(resolveRootFontSizePx() * 1.45));
    }

    function measureBoxVerticalChromePx(boxEl) {
      if (!boxEl || !win || typeof win.getComputedStyle !== 'function') return { padY: 0, borderY: 0, maxHeightOffsetY: 0 };
      try {
        const cs = win.getComputedStyle(boxEl);
        if (!cs) return { padY: 0, borderY: 0, maxHeightOffsetY: 0 };
        const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
        const borderY = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
        const isBorderBox = String(cs.boxSizing || '').toLowerCase() === 'border-box';
        return {
          padY,
          borderY,
          maxHeightOffsetY: isBorderBox ? 0 : (padY + borderY)
        };
      } catch {
        return { padY: 0, borderY: 0, maxHeightOffsetY: 0 };
      }
    }

    function measureCollapsibleDragBounds(preEl, startIsCollapsed, startIsPartial, knownTotalLines) {
      const boxEl = resolvePrimaryCollapsibleBox(preEl);
      const unitLinePx = measureCodeUnitLineHeightPx(preEl, boxEl);
      const chrome = measureBoxVerticalChromePx(boxEl);
      const idealMinPx = Math.max(48, Math.round(Math.max(4, Number(prefs.previewLines || DEFAULT_PREVIEW_LINES) * 1.45) * resolveRootFontSizePx()));
      const storedDynamicPx = readPreDynamicMaxHeightPx(preEl);
      let currentBoxHeightPx = idealMinPx + chrome.maxHeightOffsetY;
      let measuredLive = false;
      if (boxEl && typeof boxEl.getBoundingClientRect === 'function') {
        try {
          const rect = boxEl.getBoundingClientRect();
          const h = Number(rect && rect.height);
          if (Number.isFinite(h) && h > 16) {
            currentBoxHeightPx = h;
            measuredLive = true;
          }
        } catch { }
      }
      if (!measuredLive && boxEl && Number.isFinite(Number(boxEl.clientHeight)) && Number(boxEl.clientHeight) > 16) {
        currentBoxHeightPx = Number(boxEl.clientHeight) + chrome.borderY;
        measuredLive = true;
      }
      const currentMaxHEquivPx = Math.max(40, Math.round(currentBoxHeightPx - chrome.maxHeightOffsetY));
      const minPx = (startIsCollapsed && !startIsPartial)
        ? (measuredLive ? currentMaxHEquivPx : idealMinPx)
        : Math.min(idealMinPx, currentMaxHEquivPx);
      let rawScrollH = 0;
      if (boxEl) {
        rawScrollH = Math.max(Number(boxEl.scrollHeight || 0), Number(preEl.scrollHeight || 0));
      }
      const scrollMaxHEquivPx = rawScrollH > 0
        ? Math.max(40, Math.round(rawScrollH + chrome.borderY - chrome.maxHeightOffsetY))
        : 0;
      const lineTotal = Number.isFinite(knownTotalLines) && knownTotalLines > 0 ? knownTotalLines : countCodeLines(preEl);
      const virtualFullPx = (!measuredLive && scrollMaxHEquivPx <= minPx && lineTotal > 0)
        ? Math.round(lineTotal * unitLinePx)
        : 0;
      const fullPx = Math.max(scrollMaxHEquivPx, virtualFullPx, measuredLive ? currentMaxHEquivPx : 0, minPx + 64);
      let effectiveStart;
      if (startIsPartial && storedDynamicPx > 0) {
        effectiveStart = storedDynamicPx;
      } else if (measuredLive) {
        effectiveStart = currentMaxHEquivPx;
      } else if (startIsCollapsed) {
        if (startIsPartial) {
          const rawProg = Math.min(1, Math.max(0, Number(preEl.getAttribute(CODE_COLLAPSE_PROGRESS_ATTR) || 0.5)));
          effectiveStart = Math.round(minPx + (fullPx - minPx) * rawProg);
        } else {
          effectiveStart = minPx;
        }
      } else {
        effectiveStart = fullPx;
      }
      return {
        boxEl,
        unitLinePx,
        minPx,
        fullPx,
        startHeightPx: Math.min(fullPx, Math.max(minPx, effectiveStart))
      };
    }

    function isCopyTargetConnected(copyBtn, barEl, preEl) {
      if (!copyBtn || !barEl || !preEl) return false;
      if (copyBtn.isConnected === false || barEl.isConnected === false || preEl.isConnected === false) return false;
      if (!copyBtn.parentNode || !barEl.parentNode || !preEl.parentNode) return false;
      return true;
    }

    function clearCopyFeedbackTimer(preEl) {
      const entry = copyFeedbackTimers.get(preEl);
      if (!entry) return;
      if (entry.timerId !== null && entry.timerId !== undefined) {
        clearTimeout(entry.timerId);
      }
      copyFeedbackTimers.delete(preEl);
    }

    function clearAllCopyFeedbackTimers() {
      for (const entry of copyFeedbackTimers.values()) {
        if (entry && entry.timerId !== null && entry.timerId !== undefined) {
          clearTimeout(entry.timerId);
        }
      }
      copyFeedbackTimers.clear();
    }

    function isPreEnhancedOrMapped(preEl) {
      if (!preEl) return false;
      if (barMap.has(preEl)) return true;
      return typeof preEl.getAttribute === 'function' && preEl.getAttribute(CODE_COLLAPSE_ENHANCED_ATTR) === 'true';
    }

    function enqueueAncestorPresForNode(node, onlyEnhanced) {
      let anc = node && node.parentNode;
      let guard = 0;
      while (anc && guard < 64) {
        if (isElementLike(anc) && isPreTag(anc) && !isExcludedNode(anc)) {
          if (!onlyEnhanced || isPreEnhancedOrMapped(anc)) {
            enqueuePreForSlice(anc);
          }
        }
        anc = anc.parentNode;
        guard += 1;
      }
    }

    function nowPerfMs() {
      return (typeof performance !== 'undefined' && typeof performance.now === 'function')
        ? performance.now()
        : Date.now();
    }

    function readCurrentRoutePath() {
      try {
        const routerLoc = readLiveRouterLocation(win);
        if (routerLoc) {
          const rp = normalizeRoutePathname(routerLoc);
          if (rp) return rp;
        }
        return normalizeRoutePathname(win?.location);
      } catch {
        return '';
      }
    }

    lastKnownRoutePath = readCurrentRoutePath();

    function getRafFn() {
      if (win && typeof win.requestAnimationFrame === 'function') return win.requestAnimationFrame.bind(win);
      if (typeof requestAnimationFrame === 'function') return requestAnimationFrame;
      return null;
    }

    function getCancelRafFn() {
      if (win && typeof win.cancelAnimationFrame === 'function') return win.cancelAnimationFrame.bind(win);
      if (typeof cancelAnimationFrame === 'function') return cancelAnimationFrame;
      return null;
    }

    function cancelPendingScanRaf() {
      if (scanRafId !== null) {
        const cancelFn = getCancelRafFn();
        const id = scanRafId;
        scanRafId = null;
        if (cancelFn) {
          try { cancelFn(id); } catch { }
        }
      }
      if (sliceRafId !== null) {
        const cancelFn = getCancelRafFn();
        const id = sliceRafId;
        sliceRafId = null;
        if (cancelFn) {
          try { cancelFn(id); } catch { }
        }
      }
      if (sliceTimerId !== null) {
        clearTimeout(sliceTimerId);
        sliceTimerId = null;
      }
    }

    function enqueuePreForSlice(preEl) {
      if (!preEl || !isPreTag(preEl) || pendingPreQueuedSet.has(preEl)) return;
      pendingPreQueuedSet.add(preEl);
      pendingPreQueue.push(preEl);
    }

    function pruneDisconnectedQueuedWork() {
      for (const node of Array.from(pendingAddedNodes)) {
        if (!node || node.isConnected === false) pendingAddedNodes.delete(node);
      }
      for (const node of Array.from(pendingCharTargets)) {
        if (!node || node.isConnected === false) pendingCharTargets.delete(node);
      }
      for (const pre of Array.from(dirtyPres)) {
        if (!pre || pre.isConnected === false) dirtyPres.delete(pre);
      }
      if (pendingPreQueue.length > 0) {
        let writeIdx = 0;
        for (let i = 0; i < pendingPreQueue.length; i += 1) {
          const pre = pendingPreQueue[i];
          if (pre && pre.isConnected !== false) {
            pendingPreQueue[writeIdx++] = pre;
          } else {
            pendingPreQueuedSet.delete(pre);
          }
        }
        pendingPreQueue.length = writeIdx;
      }
      pruneDetachedBars();
    }

    function discardQueuesForRouteChange(nextRoutePath) {
      routeEpoch += 1;
      if (typeof nextRoutePath === 'string') lastKnownRoutePath = nextRoutePath;
      pendingAddedNodes.clear();
      pendingCharTargets.clear();
      dirtyPres.clear();
      pendingPreQueue.length = 0;
      pendingPreQueuedSet.clear();
      needsFullScan = false;
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      cancelPendingScanRaf();
      pruneDetachedBars();
    }

    function checkRouteChangedAndDiscard() {
      const curRoutePath = readCurrentRoutePath();
      if (curRoutePath && lastKnownRoutePath && curRoutePath !== lastKnownRoutePath) {
        discardQueuesForRouteChange(curRoutePath);
        return true;
      }
      if (curRoutePath) lastKnownRoutePath = curRoutePath;
      return false;
    }

    function isPageHidden() {
      try {
        if (externalIsHidden && externalIsHidden()) return true;
      } catch { }
      if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
      const targetWin = win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
      if (isWindowMinimizedOffscreen(targetWin)) return true;
      return false;
    }

    function translateKey(shortKey, vars) {
      const fullKey = `codeCollapse.${shortKey}`;
      if (externalT) {
        const res = externalT(fullKey, vars);
        if (typeof res === 'string' && res && res !== fullKey) return res;
      }
      if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function') {
        const res = globalThis.__AG_T_FOR_LANG__(currentLang, fullKey, vars);
        if (typeof res === 'string' && res && res !== fullKey) return res;
      }
      const dict = resolveFallbackDict(currentLang);
      return formatTemplate(dict[shortKey] || CODE_COLLAPSE_I18N.en[shortKey] || shortKey, vars);
    }

    function isWhitespaceText(node) {
      if (!node || node.nodeType !== 3) return false;
      const raw = node.nodeValue != null ? node.nodeValue : (node.textContent || '');
      return !String(raw).trim();
    }

    function findImmediateExternalCbBar(preEl) {
      let cur = preEl ? preEl.nextSibling : null;
      let guard = 0;
      while (cur && isWhitespaceText(cur) && guard < 16) {
        cur = cur.nextSibling;
        guard += 1;
      }
      if (isElementLike(cur) && typeof cur.getAttribute === 'function' && cur.getAttribute('data-ag-cb-bar') === 'true') {
        return cur;
      }
      return null;
    }

    function findExistingBar(preEl) {
      const mapped = barMap.get(preEl);
      if (mapped && mapped.parentNode) return mapped;
      let cur = preEl ? preEl.nextSibling : null;
      let guard = 0;
      while (cur && isWhitespaceText(cur) && guard < 16) {
        cur = cur.nextSibling;
        guard += 1;
      }
      if (isElementLike(cur) && typeof cur.getAttribute === 'function' && cur.getAttribute('data-ag-cb-bar') === 'true') {
        cur = cur.nextSibling;
        while (cur && isWhitespaceText(cur) && guard < 16) {
          cur = cur.nextSibling;
          guard += 1;
        }
      }
      if (isElementLike(cur) && typeof cur.getAttribute === 'function' && cur.getAttribute(CODE_COLLAPSE_BAR_ATTR) === 'true') {
        barMap.set(preEl, cur);
        return cur;
      }
      return null;
    }

    function updateBarView(preEl, barEl, totalLines) {
      const isCollapsed = preEl.getAttribute(CODE_COLLAPSE_STATE_ATTR) === 'true';
      const isPartial = isCollapsed && preEl.getAttribute(CODE_COLLAPSE_PARTIAL_ATTR) === 'true';
      const rawProgress = isPartial ? Number(preEl.getAttribute(CODE_COLLAPSE_PROGRESS_ATTR)) : (isCollapsed ? 0 : 1);
      const progress = Number.isFinite(rawProgress) ? Math.min(1, Math.max(0, rawProgress)) : (isCollapsed ? 0 : 1);
      const maxHiddenLines = Math.max(0, totalLines - prefs.previewLines);
      const hiddenLines = isPartial
        ? Math.max(1, Math.round(maxHiddenLines * (1 - progress)))
        : maxHiddenLines;
      const nextDir = isRtlLang(currentLang) ? 'rtl' : 'ltr';
      if (typeof barEl.setAttribute === 'function' && (typeof barEl.getAttribute !== 'function' || barEl.getAttribute('dir') !== nextDir)) {
        barEl.setAttribute('dir', nextDir);
      }
      const metaEl = barEl.querySelector('.ag-cc-meta');
      const toggleBtn = barEl.querySelector('button[data-ag-cc-action="toggle"]');
      const copyBtn = barEl.querySelector('button[data-ag-cc-action="copy"]');

      if (metaEl) {
        const nextMetaText = isCollapsed
          ? translateKey('collapsedSummary', { total: totalLines, hidden: hiddenLines })
          : translateKey('expandedSummary', { total: totalLines });
        if (metaEl.textContent !== nextMetaText) {
          metaEl.textContent = nextMetaText;
        }
      }
      if (toggleBtn) {
        const isExpandedForToggle = !isCollapsed;
        const rotDeg = isExpandedForToggle ? 180 : 0;
        setToggleButtonVisual(
          toggleBtn,
          isExpandedForToggle,
          isExpandedForToggle ? translateKey('collapse') : translateKey('expand'),
          rotDeg
        );
      }
      if (copyBtn) {
        if (copyBtn.getAttribute(CODE_COLLAPSE_COPIED_ATTR) === 'true') {
          setCopyButtonVisual(copyBtn, 'copied', translateKey('copied'), { animateFade: false });
        } else if (copyBtn.getAttribute(CODE_COLLAPSE_COPY_ERROR_ATTR) === 'true') {
          setCopyButtonVisual(copyBtn, 'error', translateKey('copyFailed'), { animateFade: false });
        } else {
          setCopyButtonVisual(copyBtn, 'idle', translateKey('copy'), { animateFade: false });
        }
      }
    }

    function syncFingerprintForPre(preEl, totalLines) {
      if (!preEl) return;
      preFingerprintMap.set(preEl, {
        lines: totalLines,
        threshold: prefs.thresholdLines,
        preview: prefs.previewLines,
        lang: currentLang
      });
    }

    function resolveSnapEdgeZonePx(bounds) {
      const span = Math.max(1, bounds.fullPx - bounds.minPx);
      const maxPhysicalSnapPx = Math.max(36, Math.round((bounds.unitLinePx || 22) * 2.25));
      return {
        span,
        collapseZonePx: Math.min(Math.round(span * DRAG_SNAP_COLLAPSE_RATIO), maxPhysicalSnapPx),
        expandZonePx: Math.min(Math.round(span * (1 - DRAG_SNAP_EXPAND_RATIO)), maxPhysicalSnapPx)
      };
    }

    function applyCollapsibleResizeCommit(preEl, barEl, toggleBtn, targetMode, opts = {}) {
      const curLines = Number.isFinite(opts.totalLines) ? opts.totalLines : countCodeLines(preEl);
      if (targetMode === 'expanded') {
        clearPreDynamicDragStyles(preEl, barEl, toggleBtn);
        preEl.setAttribute(CODE_COLLAPSE_STATE_ATTR, 'false');
        preEl.setAttribute(CODE_COLLAPSE_USER_ATTR, 'expanded');
        preEl.setAttribute(CODE_COLLAPSE_LINES_ATTR, String(curLines));
        syncOwnCodeBlockTargets(preEl, 'false');
        updateBarView(preEl, barEl, curLines);
        syncFingerprintForPre(preEl, curLines);
        return;
      }
      if (targetMode === 'collapsed') {
        const settleCollapse = () => {
          clearPreDynamicDragStyles(preEl, barEl, toggleBtn);
          preEl.setAttribute(CODE_COLLAPSE_STATE_ATTR, 'true');
          preEl.setAttribute(CODE_COLLAPSE_USER_ATTR, 'collapsed');
          preEl.setAttribute(CODE_COLLAPSE_LINES_ATTR, String(curLines));
          syncOwnCodeBlockTargets(preEl, 'true');
          updateBarView(preEl, barEl, curLines);
          syncFingerprintForPre(preEl, curLines);
        };
        if (opts.anchorViewport && !isPageHidden()) {
          anchorViewportOnCollapse(preEl, barEl, settleCollapse, win, doc);
        } else {
          settleCollapse();
        }
        return;
      }
      clearDraggingVisualFlags(preEl, barEl, toggleBtn);
      const clampedMaxH = Number(opts.clampedMaxH || 0);
      const progress = Math.min(0.9999, Math.max(0.0001, Number(opts.progress || 0.5)));
      preEl.setAttribute(CODE_COLLAPSE_STATE_ATTR, 'true');
      preEl.setAttribute(CODE_COLLAPSE_PARTIAL_ATTR, 'true');
      preEl.setAttribute(CODE_COLLAPSE_MASKED_ATTR, 'true');
      preEl.setAttribute(CODE_COLLAPSE_USER_ATTR, 'partial');
      preEl.setAttribute(CODE_COLLAPSE_PROGRESS_ATTR, progress.toFixed(4));
      preEl.setAttribute(CODE_COLLAPSE_LINES_ATTR, String(curLines));
      if (clampedMaxH > 0) {
        setPreDynamicMaxHeightPx(preEl, clampedMaxH);
      }
      syncOwnCodeBlockTargets(preEl, 'true');
      updateBarView(preEl, barEl, curLines);
      syncFingerprintForPre(preEl, curLines);
    }

    function detachBar(preEl, knownBar, knownOwnBlocks) {
      cancelActiveDragSession(preEl);
      clearCopyFeedbackTimer(preEl);
      try { copyActionSeqMap.delete(preEl); } catch { }
      const bar = knownBar !== undefined ? knownBar : findExistingBar(preEl);
      ownDomMutationDepth += 1;
      try {
        if (bar && bar.parentNode) {
          const absorbedCbBar = typeof bar.querySelector === 'function'
            ? bar.querySelector('[data-ag-cb-bar="true"]')
            : null;
          if (absorbedCbBar && preEl && preEl.parentNode && typeof preEl.parentNode.insertBefore === 'function') {
            absorbedCbBar.className = 'ag-cb-bar';
            if (typeof absorbedCbBar.setAttribute === 'function') {
              absorbedCbBar.setAttribute('data-ag-cb-placement', 'fallback-bar');
            }
            if (bar.parentNode === preEl.parentNode) {
              preEl.parentNode.insertBefore(absorbedCbBar, bar);
            } else if (preEl.nextSibling) {
              preEl.parentNode.insertBefore(absorbedCbBar, preEl.nextSibling);
            } else {
              preEl.parentNode.appendChild(absorbedCbBar);
            }
          }
          bar.parentNode.removeChild(bar);
        }
        barMap.delete(preEl);
        clearPreDynamicDragStyles(preEl, bar);
        if (preEl && typeof preEl.removeAttribute === 'function') {
          preEl.removeAttribute(CODE_COLLAPSE_ENHANCED_ATTR);
          preEl.removeAttribute(CODE_COLLAPSE_STATE_ATTR);
          preEl.removeAttribute(CODE_COLLAPSE_PLAIN_ATTR);
          preEl.removeAttribute(CODE_COLLAPSE_USER_ATTR);
          preEl.removeAttribute(CODE_COLLAPSE_LINES_ATTR);
          preEl.removeAttribute(CODE_COLLAPSE_LOCAL_LITE_ATTR);
        }
        syncOwnCodeBlockTargets(preEl, null, knownOwnBlocks);
        try { preFingerprintMap.delete(preEl); } catch { }
      } finally {
        ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
      }
    }

    function attachOrUpdateBar(preEl, totalLines, preRead) {
      if (!doc || !preEl.parentNode) return;
      ownDomMutationDepth += 1;
      try {
        let bar = preRead ? preRead.bar : findExistingBar(preEl);
        if (!bar) {
          bar = doc.createElement('div');
          bar.setAttribute(CODE_COLLAPSE_BAR_ATTR, 'true');
          bar.setAttribute(CODE_COLLAPSE_IGNORE_ATTR, 'true');
          bar.setAttribute('data-ag-meter-ui', 'true');
          bar.setAttribute('data-ag-plugin-i18n', 'true');

          const meta = doc.createElement('span');
          meta.className = 'ag-cc-meta';

          const actions = doc.createElement('span');
          actions.className = 'ag-cc-actions';

          const toggleBtn = doc.createElement('button');
          toggleBtn.type = 'button';
          toggleBtn.className = 'ag-cc-btn ag-cc-chevron-btn';
          toggleBtn.setAttribute('data-ag-cc-action', 'toggle');
          ensureToggleButtonParts(toggleBtn);

          const startToggleDrag = (downEv, eventKind) => {
            if (!downEv) return;
            if (downEv.button !== undefined && downEv.button !== 0) return;
            const startY = Number(downEv.clientY);
            if (!Number.isFinite(startY)) return;
            if (activeDragSession) {
              settleActiveDragSession('restart');
            }
            const eventTarget = (win && typeof win.addEventListener === 'function')
              ? win
              : ((doc && typeof doc.addEventListener === 'function') ? doc : null);
            if (!eventTarget) return;

            const startIsCollapsed = preEl.getAttribute(CODE_COLLAPSE_STATE_ATTR) === 'true';
            const startIsPartial = startIsCollapsed && preEl.getAttribute(CODE_COLLAPSE_PARTIAL_ATTR) === 'true';
            const pointerId = downEv.pointerId;
            let bounds = null;
            let isDragging = false;
            let isSettled = false;
            let lastProgress = startIsCollapsed ? (startIsPartial ? Number(preEl.getAttribute(CODE_COLLAPSE_PROGRESS_ATTR) || 0) : 0) : 1;
            let lastClampedH = 0;

            const moveEventName = eventKind === 'pointer' ? 'pointermove' : 'mousemove';
            const upEventName = eventKind === 'pointer' ? 'pointerup' : 'mouseup';

            const renderLiveDragProgress = (clampedH, knownTotalLines) => {
              const snapInfo = resolveSnapEdgeZonePx(bounds);
              const progress = Math.min(1, Math.max(0, (clampedH - bounds.minPx) / snapInfo.span));
              const nearExpanded = clampedH >= bounds.fullPx - snapInfo.expandZonePx;
              lastProgress = progress;
              lastClampedH = clampedH;

              ownDomMutationDepth += 1;
              try {
                setPreDynamicMaxHeightPx(preEl, clampedH);
                if (!nearExpanded && progress < 0.98) {
                  preEl.setAttribute(CODE_COLLAPSE_MASKED_ATTR, 'true');
                } else {
                  preEl.removeAttribute(CODE_COLLAPSE_MASKED_ATTR);
                }
                preEl.setAttribute(CODE_COLLAPSE_PROGRESS_ATTR, progress.toFixed(4));
                const curTotal = Number.isFinite(knownTotalLines) ? knownTotalLines : countCodeLines(preEl);
                const maxHidden = Math.max(0, curTotal - prefs.previewLines);
                const curHidden = Math.max(0, Math.round(maxHidden * (1 - progress)));
                const metaEl = bar.querySelector('.ag-cc-meta');
                if (metaEl) {
                  const nextSummary = (nearExpanded || curHidden <= 0)
                    ? translateKey('expandedSummary', { total: curTotal })
                    : translateKey('collapsedSummary', { total: curTotal, hidden: Math.max(1, curHidden) });
                  if (metaEl.textContent !== nextSummary) {
                    metaEl.textContent = nextSummary;
                  }
                }
                setToggleButtonVisual(
                  toggleBtn,
                  nearExpanded,
                  nearExpanded ? translateKey('collapse') : translateKey('expand'),
                  nearExpanded ? 180 : 0
                );
              } finally {
                ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
              }
            };

            const applyDragFrame = (clientY) => {
              const deltaY = clientY - startY;
              const clampedH = Math.min(bounds.fullPx, Math.max(bounds.minPx, Math.round(bounds.startHeightPx + deltaY)));
              renderLiveDragProgress(clampedH);
            };

            const onStreamingLinesUpdated = (newTotalLines) => {
              if (!isDragging || isSettled || !bounds) return;
              const boxEl = resolvePrimaryCollapsibleBox(preEl);
              const chrome = measureBoxVerticalChromePx(boxEl);
              let rawScrollH = 0;
              if (boxEl) {
                rawScrollH = Math.max(Number(boxEl.scrollHeight || 0), Number(preEl.scrollHeight || 0));
              }
              const scrollMaxHEquivPx = rawScrollH > 0
                ? Math.max(40, Math.round(rawScrollH + chrome.borderY - chrome.maxHeightOffsetY))
                : 0;
              const virtualFullPx = (scrollMaxHEquivPx <= bounds.minPx && newTotalLines > 0)
                ? Math.round(newTotalLines * bounds.unitLinePx)
                : 0;
              const grownFullPx = Math.max(bounds.fullPx, scrollMaxHEquivPx, virtualFullPx);
              bounds.fullPx = grownFullPx;
              const holdH = lastClampedH > 0 ? Math.min(bounds.fullPx, Math.max(bounds.minPx, lastClampedH)) : bounds.startHeightPx;
              renderLiveDragProgress(holdH, newTotalLines);
            };

            const onMove = (moveEv) => {
              if (!moveEv || isSettled) return;
              if (eventKind === 'pointer' && pointerId !== undefined && moveEv.pointerId !== undefined && moveEv.pointerId !== pointerId) {
                return;
              }
              const curY = Number(moveEv.clientY);
              if (!Number.isFinite(curY)) return;
              if (!isDragging) {
                if (Math.abs(curY - startY) < DRAG_START_THRESHOLD_PX) return;
                bounds = measureCollapsibleDragBounds(preEl, startIsCollapsed, startIsPartial);
                isDragging = true;
                lastClampedH = bounds.startHeightPx;
                ownDomMutationDepth += 1;
                try {
                  setPreDynamicMaxHeightPx(preEl, bounds.startHeightPx);
                  preEl.setAttribute(CODE_COLLAPSE_DRAGGING_ATTR, 'true');
                  bar.setAttribute('data-ag-cc-dragging', 'true');
                  addClassToken(bar, 'ag-cc-dragging');
                  addClassToken(toggleBtn, 'ag-cc-dragging');
                  setGlobalDraggingCursorState(true);
                  syncOwnCodeBlockTargets(preEl, 'true');
                } finally {
                  ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
                }
                if (eventKind === 'pointer' && pointerId !== undefined && typeof toggleBtn.setPointerCapture === 'function') {
                  try { toggleBtn.setPointerCapture(pointerId); } catch { }
                }
              }
              if (typeof moveEv.preventDefault === 'function') moveEv.preventDefault();
              applyDragFrame(curY);
            };

            const onPointerUp = (endEv) => {
              if (eventKind === 'pointer' && endEv && pointerId !== undefined && endEv.pointerId !== undefined && endEv.pointerId !== pointerId) {
                return;
              }
              settleDrag('up');
            };

            const onPointerCancel = (cancelEv) => {
              if (eventKind === 'pointer' && cancelEv && pointerId !== undefined && cancelEv.pointerId !== undefined && cancelEv.pointerId !== pointerId) {
                return;
              }
              settleDrag('pointercancel');
            };

            const onWindowBlur = () => {
              settleDrag('blur');
            };

            const onVisibilityAbort = () => {
              settleDrag('visibilitychange');
            };

            const cleanupListeners = () => {
              if (typeof eventTarget.removeEventListener === 'function') {
                eventTarget.removeEventListener(moveEventName, onMove);
                eventTarget.removeEventListener(upEventName, onPointerUp);
                if (eventKind === 'pointer') {
                  eventTarget.removeEventListener('pointercancel', onPointerCancel);
                }
              }
              if (eventKind === 'pointer' && typeof toggleBtn.removeEventListener === 'function') {
                toggleBtn.removeEventListener('pointercancel', onPointerCancel);
                toggleBtn.removeEventListener('lostpointercapture', onPointerCancel);
              }
              if (win && typeof win.removeEventListener === 'function') {
                win.removeEventListener('blur', onWindowBlur);
              }
              if (doc && typeof doc.removeEventListener === 'function') {
                doc.removeEventListener('visibilitychange', onVisibilityAbort);
              }
              if (eventKind === 'pointer' && pointerId !== undefined && typeof toggleBtn.releasePointerCapture === 'function') {
                try { toggleBtn.releasePointerCapture(pointerId); } catch { }
              }
            };

            const settleDrag = (reason) => {
              if (isSettled) return;
              isSettled = true;
              if (activeDragSession && activeDragSession.preEl === preEl) {
                activeDragSession = null;
              }
              cleanupListeners();
              if (!isDragging) {
                if (reason !== 'up') {
                  suppressToggleClickUntilMap.set(toggleBtn, nowPerfMs() + 360);
                }
                ownDomMutationDepth += 1;
                try {
                  clearDraggingVisualFlags(preEl, bar, toggleBtn);
                } finally {
                  ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
                }
                return;
              }

              suppressToggleClickUntilMap.set(toggleBtn, nowPerfMs() + 360);
              const snapInfo = bounds ? resolveSnapEdgeZonePx(bounds) : null;
              const shouldSnapExpand = snapInfo
                ? lastClampedH >= bounds.fullPx - snapInfo.expandZonePx
                : lastProgress >= DRAG_SNAP_EXPAND_RATIO;
              const shouldSnapCollapse = snapInfo
                ? lastClampedH <= bounds.minPx + snapInfo.collapseZonePx
                : lastProgress <= DRAG_SNAP_COLLAPSE_RATIO;
              ownDomMutationDepth += 1;
              try {
                if (shouldSnapExpand) {
                  applyCollapsibleResizeCommit(preEl, bar, toggleBtn, 'expanded');
                } else if (shouldSnapCollapse) {
                  applyCollapsibleResizeCommit(preEl, bar, toggleBtn, 'collapsed', {
                    anchorViewport: !startIsCollapsed && reason === 'up'
                  });
                } else {
                  applyCollapsibleResizeCommit(preEl, bar, toggleBtn, 'partial', {
                    clampedMaxH: lastClampedH,
                    progress: lastProgress
                  });
                }
              } finally {
                ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
              }
            };

            activeDragSession = {
              preEl,
              barEl: bar,
              toggleBtn,
              cleanupListeners,
              settle: settleDrag,
              isActiveDragging: () => isDragging && !isSettled,
              onStreamingLinesUpdated
            };
            eventTarget.addEventListener(moveEventName, onMove, { passive: false });
            eventTarget.addEventListener(upEventName, onPointerUp);
            if (eventKind === 'pointer') {
              eventTarget.addEventListener('pointercancel', onPointerCancel);
              if (toggleBtn !== eventTarget && typeof toggleBtn.addEventListener === 'function') {
                toggleBtn.addEventListener('pointercancel', onPointerCancel);
                toggleBtn.addEventListener('lostpointercapture', onPointerCancel);
              }
            }
            if (win && typeof win.addEventListener === 'function') {
              win.addEventListener('blur', onWindowBlur);
            }
            if (doc && typeof doc.addEventListener === 'function') {
              doc.addEventListener('visibilitychange', onVisibilityAbort);
            }
          };

          bar.addEventListener('selectstart', (ev) => {
            if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          });

          toggleBtn.addEventListener('selectstart', (ev) => {
            if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          });
          toggleBtn.addEventListener('pointerdown', (ev) => {
            startToggleDrag(ev, 'pointer');
          });
          toggleBtn.addEventListener('mousedown', (ev) => {
            if (ev && Number(ev.detail) >= 2 && typeof ev.preventDefault === 'function') {
              ev.preventDefault();
            }
            if (win && typeof win.PointerEvent === 'function') return;
            startToggleDrag(ev, 'mouse');
          });

          toggleBtn.addEventListener('keydown', (ev) => {
            if (!ev || ev.ctrlKey || ev.metaKey) return;
            const key = String(ev.key || '');
            if (key === 'Escape') {
              if (activeDragSession && activeDragSession.preEl === preEl) {
                if (typeof ev.preventDefault === 'function') ev.preventDefault();
                if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
                activeDragSession.settle('escape');
              }
              return;
            }
            const isDown = key === 'ArrowDown';
            const isUp = key === 'ArrowUp';
            const isHome = key === 'Home';
            const isEnd = key === 'End';
            if (!isDown && !isUp && !isHome && !isEnd) return;

            if (typeof ev.preventDefault === 'function') ev.preventDefault();
            if (typeof ev.stopPropagation === 'function') ev.stopPropagation();

            if (activeDragSession && activeDragSession.preEl === preEl) {
              activeDragSession.settle('keyboard');
            }

            const curCollapsed = preEl.getAttribute(CODE_COLLAPSE_STATE_ATTR) === 'true';
            const curPartial = curCollapsed && preEl.getAttribute(CODE_COLLAPSE_PARTIAL_ATTR) === 'true';

            if (isHome) {
              if (!curCollapsed || curPartial) {
                ownDomMutationDepth += 1;
                try {
                  applyCollapsibleResizeCommit(preEl, bar, toggleBtn, 'collapsed', { anchorViewport: !curCollapsed });
                } finally {
                  ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
                }
              }
              return;
            }

            if (isEnd) {
              if (curCollapsed) {
                ownDomMutationDepth += 1;
                try {
                  applyCollapsibleResizeCommit(preEl, bar, toggleBtn, 'expanded');
                } finally {
                  ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
                }
              }
              return;
            }

            if (isDown && !curCollapsed) return;
            if (isUp && curCollapsed && !curPartial) return;

            const curLines = countCodeLines(preEl);
            const bounds = measureCollapsibleDragBounds(preEl, curCollapsed, curPartial, curLines);
            const stepLines = ev.shiftKey ? KEYBOARD_FAST_STEP_LINES : KEYBOARD_STEP_LINES;
            const stepPx = Math.max(24, Math.round(bounds.unitLinePx * stepLines));
            const deltaPx = isDown ? stepPx : -stepPx;
            const nextMaxH = Math.min(bounds.fullPx, Math.max(bounds.minPx, Math.round(bounds.startHeightPx + deltaPx)));
            const snapInfo = resolveSnapEdgeZonePx(bounds);
            const nextProgress = Math.min(1, Math.max(0, (nextMaxH - bounds.minPx) / snapInfo.span));

            ownDomMutationDepth += 1;
            try {
              if (isDown && nextMaxH >= bounds.fullPx - snapInfo.expandZonePx) {
                applyCollapsibleResizeCommit(preEl, bar, toggleBtn, 'expanded', { totalLines: curLines });
              } else if (isUp && nextMaxH <= bounds.minPx + snapInfo.collapseZonePx) {
                applyCollapsibleResizeCommit(preEl, bar, toggleBtn, 'collapsed', {
                  anchorViewport: !curCollapsed,
                  totalLines: curLines
                });
              } else {
                applyCollapsibleResizeCommit(preEl, bar, toggleBtn, 'partial', {
                  clampedMaxH: nextMaxH,
                  progress: nextProgress,
                  totalLines: curLines
                });
              }
            } finally {
              ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
            }
          });

          toggleBtn.addEventListener('click', (ev) => {
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            const suppressUntil = suppressToggleClickUntilMap.get(toggleBtn) || 0;
            if (suppressUntil > nowPerfMs()) {
              suppressToggleClickUntilMap.delete(toggleBtn);
              if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
              return;
            }
            const curCollapsed = preEl.getAttribute(CODE_COLLAPSE_STATE_ATTR) === 'true';
            const nextCollapsed = !curCollapsed;
            ownDomMutationDepth += 1;
            try {
              applyCollapsibleResizeCommit(preEl, bar, toggleBtn, nextCollapsed ? 'collapsed' : 'expanded', {
                anchorViewport: nextCollapsed
              });
            } finally {
              ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
            }
          });

          const copyBtn = doc.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'ag-cc-btn ag-cc-copy-btn';
          copyBtn.setAttribute('data-ag-cc-action', 'copy');
          ensureCopyButtonParts(copyBtn);
          copyBtn.addEventListener('click', (ev) => {
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            clearCopyFeedbackTimer(preEl);
            const reqSeq = ++copyActionSeq;
            copyActionSeqMap.set(preEl, reqSeq);
            const text = extractCodeText(preEl);
            const hasContent = typeof text === 'string' && text.length > 0;
            let customCopy;
            if (!hasContent) {
              customCopy = Promise.resolve(false);
            } else if (typeof deps.copyText === 'function') {
              try {
                customCopy = Promise.resolve(deps.copyText(text));
              } catch {
                customCopy = Promise.resolve(false);
              }
            } else {
              customCopy = copyTextToClipboard(text, win, doc);
            }
            const handleCopyOutcome = (rawOk) => {
              const ok = Boolean(rawOk);
              if (copyActionSeqMap.get(preEl) !== reqSeq) return;
              if (barMap.get(preEl) !== bar || !isCopyTargetConnected(copyBtn, bar, preEl)) return;
              clearCopyFeedbackTimer(preEl);
              if (ok) {
                const wasAlreadyCopied = copyBtn.getAttribute(CODE_COLLAPSE_COPIED_ATTR) === 'true';
                const canAnimate = !wasAlreadyCopied && !isPageHidden() && !isReducedMotionPreferred(win) && !isLiteModeActive();
                setCopyButtonVisual(copyBtn, 'copied', translateKey('copied'), { animateFade: canAnimate });
              } else {
                setCopyButtonVisual(copyBtn, 'error', translateKey('copyFailed'), { animateFade: false });
              }
              const timerId = setTimeout(() => {
                const cur = copyFeedbackTimers.get(preEl);
                if (cur && cur.timerId === timerId) {
                  copyFeedbackTimers.delete(preEl);
                }
                if (copyActionSeqMap.get(preEl) !== reqSeq) return;
                if (barMap.get(preEl) !== bar || !isCopyTargetConnected(copyBtn, bar, preEl)) return;
                setCopyButtonVisual(copyBtn, 'idle', translateKey('copy'), { animateFade: false });
              }, COPY_FEEDBACK_HOLD_MS);
              timerId?.unref?.();
              copyFeedbackTimers.set(preEl, { timerId, copyBtn, seq: reqSeq });
            };
            customCopy.then(handleCopyOutcome, () => handleCopyOutcome(false));
          });

          actions.appendChild(copyBtn);
          bar.appendChild(meta);
          bar.appendChild(toggleBtn);
          bar.appendChild(actions);

          const existingExternalCbBar = findImmediateExternalCbBar(preEl);
          if (existingExternalCbBar && existingExternalCbBar.parentNode === preEl.parentNode) {
            existingExternalCbBar.className = 'ag-cb-bar is-inline';
            if (typeof existingExternalCbBar.setAttribute === 'function') {
              existingExternalCbBar.setAttribute('data-ag-cb-placement', 'collapse-bar');
            }
            if (typeof actions.insertBefore === 'function' && copyBtn.parentNode === actions) {
              actions.insertBefore(existingExternalCbBar, copyBtn);
            } else {
              actions.appendChild(existingExternalCbBar);
            }
          }

          if (preEl.nextSibling) {
            preEl.parentNode.insertBefore(bar, preEl.nextSibling);
          } else {
            preEl.parentNode.appendChild(bar);
          }
          barMap.set(preEl, bar);
        } else {
          const strayExternalCbBar = findImmediateExternalCbBar(preEl);
          if (strayExternalCbBar && strayExternalCbBar !== bar && strayExternalCbBar.parentNode === preEl.parentNode) {
            const actionsEl = typeof bar.querySelector === 'function' ? bar.querySelector('.ag-cc-actions') : null;
            const alreadyInBar = typeof bar.querySelector === 'function' && bar.querySelector('[data-ag-cb-bar="true"]');
            if (!alreadyInBar && actionsEl) {
              strayExternalCbBar.className = 'ag-cb-bar is-inline';
              if (typeof strayExternalCbBar.setAttribute === 'function') {
                strayExternalCbBar.setAttribute('data-ag-cb-placement', 'collapse-bar');
              }
              const firstAct = actionsEl.firstChild || (actionsEl.children && actionsEl.children[0]) || null;
              if (firstAct && typeof actionsEl.insertBefore === 'function') {
                actionsEl.insertBefore(strayExternalCbBar, firstAct);
              } else {
                actionsEl.appendChild(strayExternalCbBar);
              }
            }
          }
        }

        const isActivelyDragging = Boolean(
          (activeDragSession && activeDragSession.preEl === preEl && typeof activeDragSession.isActiveDragging === 'function' && activeDragSession.isActiveDragging())
          || preEl.getAttribute(CODE_COLLAPSE_DRAGGING_ATTR) === 'true'
        );
        if (isActivelyDragging) {
          const hasInnerWhileDragging = syncOwnCodeBlockTargets(preEl, 'true', preRead ? preRead.ownBlocks : undefined);
          if (hasInnerWhileDragging) {
            if (preEl.getAttribute(CODE_COLLAPSE_PLAIN_ATTR) !== null) preEl.removeAttribute(CODE_COLLAPSE_PLAIN_ATTR);
          } else if (preEl.getAttribute(CODE_COLLAPSE_PLAIN_ATTR) !== 'true') {
            preEl.setAttribute(CODE_COLLAPSE_PLAIN_ATTR, 'true');
          }
          if (preEl.getAttribute(CODE_COLLAPSE_ENHANCED_ATTR) !== 'true') {
            preEl.setAttribute(CODE_COLLAPSE_ENHANCED_ATTR, 'true');
          }
          preEl.setAttribute(CODE_COLLAPSE_LINES_ATTR, String(totalLines));
          if (activeDragSession && activeDragSession.preEl === preEl && typeof activeDragSession.onStreamingLinesUpdated === 'function') {
            activeDragSession.onStreamingLinesUpdated(totalLines);
          }
          return;
        }

        const userState = preRead ? preRead.userState : preEl.getAttribute(CODE_COLLAPSE_USER_ATTR);
        const isPartialStop = userState === 'partial' && preEl.getAttribute(CODE_COLLAPSE_PARTIAL_ATTR) === 'true';
        const collapsedStateStr = userState === 'expanded' ? 'false' : 'true';
        if (!isPartialStop) {
          clearPreDynamicDragStyles(preEl, bar);
        }
        preEl.setAttribute(CODE_COLLAPSE_STATE_ATTR, collapsedStateStr);
        const hasInnerCodeBlock = syncOwnCodeBlockTargets(preEl, collapsedStateStr, preRead ? preRead.ownBlocks : undefined);
        if (hasInnerCodeBlock) {
          if (preEl.getAttribute(CODE_COLLAPSE_PLAIN_ATTR) !== null) preEl.removeAttribute(CODE_COLLAPSE_PLAIN_ATTR);
        } else if (preEl.getAttribute(CODE_COLLAPSE_PLAIN_ATTR) !== 'true') {
          preEl.setAttribute(CODE_COLLAPSE_PLAIN_ATTR, 'true');
        }
        if (isPartialStop) {
          const lockedMaxH = readPreDynamicMaxHeightPx(preEl);
          if (lockedMaxH > 0) {
            const bounds = measureCollapsibleDragBounds(preEl, true, true, totalLines);
            const span = Math.max(1, bounds.fullPx - bounds.minPx);
            const nextProgress = Math.min(0.9999, Math.max(0.0001, (lockedMaxH - bounds.minPx) / span));
            preEl.setAttribute(CODE_COLLAPSE_PROGRESS_ATTR, nextProgress.toFixed(4));
            preEl.setAttribute(CODE_COLLAPSE_MASKED_ATTR, 'true');
          }
        }
        preEl.setAttribute(CODE_COLLAPSE_ENHANCED_ATTR, 'true');
        preEl.setAttribute(CODE_COLLAPSE_LINES_ATTR, String(totalLines));
        syncNodeLocalLiteAttr(preEl, bar);
        updateBarView(preEl, bar, totalLines);
      } finally {
        ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
      }
    }

    function measureSinglePreReadOnly(preEl, forceUpdate) {
      if (!preEl || !preEl.parentNode) {
        return { op: 'prune', preEl, enhanced: false };
      }
      if (isExcludedNode(preEl)) {
        const wasEnhanced = barMap.has(preEl) || preEl.getAttribute(CODE_COLLAPSE_ENHANCED_ATTR) === 'true';
        return wasEnhanced
          ? { op: 'detach', preEl, bar: findExistingBar(preEl), enhanced: false }
          : { op: 'noop', preEl, enhanced: false };
      }
      const info = inspectPreStructureOnce(preEl);
      if (info.hasNestedPre) {
        const wasEnhanced = barMap.has(preEl) || preEl.getAttribute(CODE_COLLAPSE_ENHANCED_ATTR) === 'true';
        return wasEnhanced
          ? { op: 'detach', preEl, bar: findExistingBar(preEl), ownBlocks: info.ownBlocks, enhanced: false }
          : { op: 'noop', preEl, enhanced: false };
      }
      const lines = countCodeLines(preEl, info);
      const prevFp = preFingerprintMap.get(preEl);
      const alreadyEnhanced = preEl.getAttribute(CODE_COLLAPSE_ENHANCED_ATTR) === 'true';
      const existingBar = findExistingBar(preEl);
      const shouldCollapse = lines > prefs.thresholdLines;
      const ownBlocks = shouldCollapse ? info.ownBlocks : [];
      const isCurrentlyDragging = preEl.getAttribute(CODE_COLLAPSE_DRAGGING_ATTR) === 'true';
      const expectedTargetState = (!isCurrentlyDragging && preEl.getAttribute(CODE_COLLAPSE_STATE_ATTR) === 'false') ? 'false' : 'true';
      const targetsSynced = !shouldCollapse || ownBlocks.length === 0 || ownBlocks.every(
        (cb) => cb && typeof cb.getAttribute === 'function' && cb.getAttribute(CODE_COLLAPSE_TARGET_ATTR) === expectedTargetState
      );
      const plainSynced = !shouldCollapse || (ownBlocks.length === 0) === (preEl.getAttribute(CODE_COLLAPSE_PLAIN_ATTR) === 'true');
      if (
        !forceUpdate
        && prevFp
        && prevFp.lines === lines
        && prevFp.threshold === prefs.thresholdLines
        && prevFp.preview === prefs.previewLines
        && prevFp.lang === currentLang
        && (shouldCollapse ? alreadyEnhanced && Boolean(existingBar) && targetsSynced && plainSynced : !alreadyEnhanced)
      ) {
        return { op: 'noop', preEl, enhanced: shouldCollapse };
      }
      const nextFp = {
        lines,
        threshold: prefs.thresholdLines,
        preview: prefs.previewLines,
        lang: currentLang
      };
      if (shouldCollapse) {
        return {
          op: 'attach',
          preEl,
          lines,
          nextFp,
          bar: existingBar,
          userState: preEl.getAttribute(CODE_COLLAPSE_USER_ATTR),
          ownBlocks,
          hasInnerCodeBlock: ownBlocks.length > 0,
          enhanced: true
        };
      }
      if (alreadyEnhanced || barMap.has(preEl)) {
        return { op: 'detach', preEl, nextFp, bar: existingBar, ownBlocks: info.ownBlocks, enhanced: false };
      }
      return { op: 'fp_only', preEl, nextFp, enhanced: false };
    }

    function pruneDetachedBars() {
      ownDomMutationDepth += 1;
      try {
        for (const [preEl, barEl] of Array.from(barMap.entries())) {
          if (!preEl || !preEl.parentNode || preEl.isConnected === false) {
            clearCopyFeedbackTimer(preEl);
            try { copyActionSeqMap.delete(preEl); } catch { }
            if (barEl && barEl.parentNode) {
              try { barEl.parentNode.removeChild(barEl); } catch { }
            }
            barMap.delete(preEl);
          }
        }
        while (barMap.size > MAX_BAR_MAP_ENTRIES) {
          const oldestEntry = barMap.entries().next().value;
          if (!oldestEntry) break;
          const [oldPre, oldBar] = oldestEntry;
          try {
            if (oldPre && oldPre.parentNode && oldPre.isConnected !== false) {
              detachBar(oldPre, oldBar);
            } else {
              clearCopyFeedbackTimer(oldPre);
              try { copyActionSeqMap.delete(oldPre); } catch { }
              if (oldBar && oldBar.parentNode) {
                try { oldBar.parentNode.removeChild(oldBar); } catch { }
              }
            }
          } finally {
            barMap.delete(oldPre);
          }
        }
      } finally {
        ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
      }
    }

    function scanOnce(opts = {}) {
      if (!doc || !prefs.enabled) return 0;
      if (!opts.ignoreHidden && isPageHidden()) {
        pendingWhileHidden = true;
        return 0;
      }

      const forceUpdate = opts.force === true;
      let targetPres;
      if (Array.isArray(opts.onlyPres) && opts.onlyPres.length > 0 && !forceUpdate) {
        targetPres = opts.onlyPres;
      } else {
        if (started) bindObserverToBestRoot();
        targetPres = collectPreElementsFromRoots(doc);
      }

      const writeOps = [];
      let enhancedCount = 0;
      for (let i = 0; i < targetPres.length; i += 1) {
        const plan = measureSinglePreReadOnly(targetPres[i], forceUpdate);
        if (plan.enhanced) enhancedCount += 1;
        if (plan.op !== 'noop') {
          writeOps.push(plan);
        }
      }

      ownDomMutationDepth += 1;
      try {
        ensureStyles(doc, prefs.previewLines);
      } finally {
        ownDomMutationDepth = Math.max(0, ownDomMutationDepth - 1);
      }
      pruneDetachedBars();

      for (let i = 0; i < writeOps.length; i += 1) {
        const plan = writeOps[i];
        if (plan.op === 'prune') {
          barMap.delete(plan.preEl);
        } else if (plan.op === 'fp_only') {
          preFingerprintMap.set(plan.preEl, plan.nextFp);
        } else if (plan.op === 'attach') {
          preFingerprintMap.set(plan.preEl, plan.nextFp);
          attachOrUpdateBar(plan.preEl, plan.lines, plan);
        } else if (plan.op === 'detach') {
          detachBar(plan.preEl, plan.bar, plan.ownBlocks);
          if (plan.nextFp) preFingerprintMap.set(plan.preEl, plan.nextFp);
        }
      }
      if (barMap.size > MAX_BAR_MAP_ENTRIES) {
        pruneDetachedBars();
      }
      lastScanFinishedAt = Date.now();
      return enhancedCount;
    }

    function scheduleNextSliceFrame() {
      if (!started || !prefs.enabled) return;
      if (isPageHidden()) {
        pendingWhileHidden = true;
        return;
      }
      if (sliceRafId !== null || sliceTimerId !== null) return;
      const rafFn = getRafFn();
      if (rafFn) {
        sliceRafId = rafFn(() => {
          sliceRafId = null;
          processQueuedTimeSlice();
        });
        return;
      }
      sliceTimerId = setTimeout(() => {
        sliceTimerId = null;
        processQueuedTimeSlice();
      }, 0);
      sliceTimerId?.unref?.();
    }

    function hasPendingSliceWork() {
      return needsFullScan
        || dirtyPres.size > 0
        || pendingCharTargets.size > 0
        || pendingAddedNodes.size > 0
        || pendingPreQueue.length > 0;
    }

    function processQueuedTimeSlice() {
      if (!started || !prefs.enabled) return;
      if (isPageHidden()) {
        pendingWhileHidden = true;
        return;
      }
      if (checkRouteChangedAndDiscard()) return;

      const sliceStart = nowPerfMs();
      const epochAtStart = routeEpoch;

      if (needsFullScan) {
        needsFullScan = false;
        pendingAddedNodes.clear();
        pendingCharTargets.clear();
        dirtyPres.clear();
        const allPres = collectPreElementsFromRoots(doc);
        for (let i = 0; i < allPres.length; i += 1) {
          enqueuePreForSlice(allPres[i]);
        }
      }

      if (dirtyPres.size > 0) {
        for (const preEl of dirtyPres) {
          dirtyPres.delete(preEl);
          enqueuePreForSlice(preEl);
          if ((nowPerfMs() - sliceStart) >= SLICE_BUDGET_MS) break;
        }
      }

      if (pendingCharTargets.size > 0 && (nowPerfMs() - sliceStart) < SLICE_BUDGET_MS) {
        for (const targetNode of pendingCharTargets) {
          pendingCharTargets.delete(targetNode);
          if (targetNode && targetNode.isConnected !== false && !isExcludedNode(targetNode)) {
            let cur = isElementLike(targetNode) ? targetNode : targetNode.parentNode;
            let guard = 0;
            while (cur && guard < 64) {
              if (isElementLike(cur) && isPreTag(cur) && !isExcludedNode(cur)) {
                enqueuePreForSlice(cur);
              }
              cur = cur.parentNode;
              guard += 1;
            }
          }
          if ((nowPerfMs() - sliceStart) >= SLICE_BUDGET_MS) break;
        }
      }

      if (pendingAddedNodes.size > 0 && (nowPerfMs() - sliceStart) < SLICE_BUDGET_MS) {
        for (const addedNode of pendingAddedNodes) {
          pendingAddedNodes.delete(addedNode);
          if (addedNode && addedNode.isConnected !== false && isElementLike(addedNode) && !isFastPluginOwnNode(addedNode) && !isExcludedNode(addedNode)) {
            if (isPreTag(addedNode)) {
              enqueueAncestorPresForNode(addedNode, true);
              enqueuePreForSlice(addedNode);
              if (hasNestedPre(addedNode) && typeof addedNode.querySelectorAll === 'function') {
                const nested = addedNode.querySelectorAll('pre');
                for (let k = 0; k < nested.length; k += 1) {
                  if (!isExcludedNode(nested[k])) enqueuePreForSlice(nested[k]);
                }
              }
            } else {
              enqueueAncestorPresForNode(addedNode, false);
              const hasChildren = (typeof addedNode.childElementCount === 'number'
                ? addedNode.childElementCount > 0
                : (addedNode.children && addedNode.children.length > 0));
              if (hasChildren && typeof addedNode.querySelectorAll === 'function') {
                const nested = addedNode.querySelectorAll('pre');
                for (let k = 0; k < nested.length; k += 1) {
                  if (!isExcludedNode(nested[k])) enqueuePreForSlice(nested[k]);
                }
              }
            }
          }
          if ((nowPerfMs() - sliceStart) >= SLICE_BUDGET_MS) break;
        }
      }

      if (routeEpoch !== epochAtStart || checkRouteChangedAndDiscard()) return;

      if (pendingPreQueue.length > 0 && (nowPerfMs() - sliceStart) < SLICE_BUDGET_MS) {
        const batchPres = [];
        const batchSet = new Set();
        while (pendingPreQueue.length > 0 && batchPres.length < MAX_PRES_PER_SLICE_BATCH) {
          const nextPre = pendingPreQueue.shift();
          pendingPreQueuedSet.delete(nextPre);
          if (nextPre && nextPre.parentNode && nextPre.isConnected !== false) {
            if (barMap.size > 0) {
              let anc = nextPre.parentNode;
              let guard = 0;
              while (anc && guard < 64) {
                if (isElementLike(anc) && isPreTag(anc) && isPreEnhancedOrMapped(anc) && !batchSet.has(anc)) {
                  batchSet.add(anc);
                  batchPres.push(anc);
                }
                anc = anc.parentNode;
                guard += 1;
              }
            }
            if (!batchSet.has(nextPre)) {
              batchSet.add(nextPre);
              batchPres.push(nextPre);
            }
          }
          if ((nowPerfMs() - sliceStart) >= SLICE_BUDGET_MS) break;
        }
        if (batchPres.length > 0) {
          try {
            scanOnce({ onlyPres: batchPres });
          } catch { }
        }
      }

      if (routeEpoch !== epochAtStart || checkRouteChangedAndDiscard()) return;
      if (hasPendingSliceWork()) {
        scheduleNextSliceFrame();
      }
    }

    function executeQueuedScanBatch() {
      if (!started || !prefs.enabled) return;
      if (isPageHidden()) {
        pendingWhileHidden = true;
        return;
      }
      processQueuedTimeSlice();
    }

    function flushScheduledScan() {
      scanTimer = null;
      if (!started || !prefs.enabled) return;
      if (isPageHidden()) {
        pendingWhileHidden = true;
        return;
      }
      if (checkRouteChangedAndDiscard()) return;
      const lastTypingAt = Number((typeof globalThis !== 'undefined' && globalThis.__AG_METER_LAST_TYPING_AT__) || 0);
      const nowPerf = nowPerfMs();
      if (lastTypingAt > 0 && nowPerf >= lastTypingAt && (nowPerf - lastTypingAt) < TYPING_BURST_DEFER_MS) {
        const waitMs = Math.max(80, TYPING_BURST_DEFER_MS - (nowPerf - lastTypingAt) + 40);
        scanTimer = setTimeout(flushScheduledScan, waitMs);
        scanTimer?.unref?.();
        return;
      }
      const rafFn = getRafFn();
      if (rafFn) {
        if (scanRafId !== null) return;
        scanRafId = rafFn(() => {
          scanRafId = null;
          if (started && prefs.enabled && (Date.now() - lastObservedRootsCheckAt >= 1000 || observedTargets.some((t) => !isNodeInDocument(t, doc)))) {
            if (bindObserverToBestRoot()) {
              needsFullScan = true;
            }
          }
          executeQueuedScanBatch();
        });
        return;
      }
      if (started && prefs.enabled && (Date.now() - lastObservedRootsCheckAt >= 1000 || observedTargets.some((t) => !isNodeInDocument(t, doc)))) {
        if (bindObserverToBestRoot()) {
          needsFullScan = true;
        }
      }
      executeQueuedScanBatch();
    }

    function scheduleScan(streamingHint) {
      if (!started || !prefs.enabled) return;
      if (isPageHidden()) {
        pendingWhileHidden = true;
        if (scanTimer) {
          clearTimeout(scanTimer);
          scanTimer = null;
        }
        cancelPendingScanRaf();
        return;
      }
      const sinceLast = Date.now() - lastScanFinishedAt;
      const delayMs = streamingHint && sinceLast < STREAM_THROTTLE_MS
        ? Math.max(SCAN_DEBOUNCE_MS, STREAM_THROTTLE_MS - sinceLast)
        : SCAN_DEBOUNCE_MS;
      if (scanTimer) {
        if (streamingHint) return;
        clearTimeout(scanTimer);
      }
      scanTimer = setTimeout(flushScheduledScan, delayMs);
      scanTimer?.unref?.();
    }

    function areTargetListsEqual(prevList, nextList) {
      if (prevList.length !== nextList.length) return false;
      for (let i = 0; i < prevList.length; i += 1) {
        if (prevList[i] !== nextList[i]) return false;
      }
      return true;
    }

    function disconnectSplitMountObserver() {
      if (splitMountObserver) {
        try { splitMountObserver.disconnect(); } catch { }
        splitMountObserver = null;
      }
      splitMountTarget = null;
    }

    function isNodeInsideObservedTargets(node) {
      if (!node || observedTargets.length === 0) return false;
      for (let i = 0; i < observedTargets.length; i += 1) {
        const target = observedTargets[i];
        if (!target) continue;
        if (node === target) return true;
        if (typeof target.contains === 'function') {
          try {
            if (target.contains(node)) return true;
          } catch { }
        } else {
          let cur = node.parentNode;
          let guard = 0;
          while (cur && guard < 32) {
            if (cur === target) return true;
            cur = cur.parentNode;
            guard += 1;
          }
        }
      }
      return false;
    }

    function resolveSplitMountContainer(chatRoots, expectedSlots) {
      if (!doc) return null;
      const firstRoot = chatRoots && chatRoots[0];
      if (firstRoot) {
        let cur = firstRoot.parentNode;
        let guard = 0;
        while (cur && cur !== doc && cur !== doc.documentElement && guard < 12) {
          if (cur === doc.body) return doc.body;
          if (isElementLike(cur)) {
            const tag = String(cur.tagName || '').toUpperCase();
            if (tag === 'MAIN') return cur;
            if (typeof cur.querySelector === 'function' && cur.querySelector('.agy-home')) {
              return cur;
            }
            if (typeof cur.querySelectorAll === 'function') {
              const toolbars = cur.querySelectorAll('[data-testid="pane-titlebar-toolbar"]') || [];
              if (toolbars.length >= expectedSlots) return cur;
              const headers = cur.querySelectorAll('header, [role="banner"]') || [];
              if (headers.length >= expectedSlots) return cur;
            }
          }
          cur = cur.parentNode;
          guard += 1;
        }
      }
      if (typeof doc.querySelector === 'function') {
        try {
          const mainEl = doc.querySelector('main');
          if (mainEl && (!firstRoot || (mainEl !== firstRoot && (typeof mainEl.contains !== 'function' || mainEl.contains(firstRoot))))) {
            return mainEl;
          }
        } catch { }
      }
      return doc.body || doc.documentElement || null;
    }

    function syncSplitMountObserver(MutationObserverCtor, chatRoots, hasChatRoots) {
      const expectedSlots = getExpectedSplitSlotCount(win);
      const needsWatch = Boolean(started && prefs.enabled && hasChatRoots && expectedSlots >= 2 && chatRoots.length < expectedSlots);
      if (!needsWatch) {
        disconnectSplitMountObserver();
        return;
      }
      const nextContainer = resolveSplitMountContainer(chatRoots, expectedSlots);
      if (!nextContainer) {
        disconnectSplitMountObserver();
        return;
      }
      if (splitMountObserver && splitMountTarget === nextContainer && isNodeInDocument(nextContainer, doc)) {
        return;
      }
      disconnectSplitMountObserver();
      splitMountTarget = nextContainer;
      splitMountObserver = new MutationObserverCtor((mutations) => {
        if (!started || !prefs.enabled || ownDomMutationDepth > 0) return;
        if (checkRouteChangedAndDiscard()) {
          bindObserverToBestRoot();
          needsFullScan = true;
          scheduleScan(false);
          return;
        }
        let hasExternalElementAdded = false;
        for (let i = 0; i < mutations.length; i += 1) {
          const m = mutations[i];
          if (!m || m.type !== 'childList') continue;
          const target = m.target;
          if (!target || isFastPluginOwnNode(target)) continue;
          if (isNodeInsideObservedTargets(target)) continue;
          const added = m.addedNodes || [];
          for (let j = 0; j < added.length; j += 1) {
            const an = added[j];
            if (!an || !isElementLike(an) || isFastPluginOwnNode(an)) continue;
            hasExternalElementAdded = true;
            break;
          }
          if (hasExternalElementAdded) break;
        }
        if (!hasExternalElementAdded) return;
        const nextRoots = resolveChatObserveRoots(doc);
        if (nextRoots.length > observedTargets.length || !areTargetListsEqual(observedTargets, nextRoots)) {
          if (bindObserverToBestRoot()) {
            needsFullScan = true;
            scheduleScan(false);
          }
        }
      });
      splitMountObserver.observe(nextContainer, { childList: true, subtree: true });
    }

    function bindObserverToBestRoot() {
      if (!doc || !started) return false;
      const MutationObserverCtor = (win && win.MutationObserver) || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      if (!MutationObserverCtor) return false;

      const chatRoots = resolveChatObserveRoots(doc);
      const nextTargets = chatRoots.length > 0 ? chatRoots : (doc.body ? [doc.body] : []);
      if (nextTargets.length === 0) {
        disconnectSplitMountObserver();
        return false;
      }
      const hasChatRoots = chatRoots.length > 0;
      lastObservedRootsCheckAt = Date.now();
      if (
        observer
        && observingChatRoot === hasChatRoots
        && areTargetListsEqual(observedTargets, nextTargets)
        && observedTargets.every((target) => isNodeInDocument(target, doc))
      ) {
        syncSplitMountObserver(MutationObserverCtor, chatRoots, hasChatRoots);
        return false;
      }

      if (observer) {
        try { observer.disconnect(); } catch { }
        observer = null;
      }

      observedTargets = nextTargets.slice();
      observingChatRoot = hasChatRoots;
      syncSplitMountObserver(MutationObserverCtor, chatRoots, hasChatRoots);

      observer = new MutationObserverCtor((mutations) => {
        if (!started || !prefs.enabled || ownDomMutationDepth > 0) return;
        if (checkRouteChangedAndDiscard()) {
          needsFullScan = true;
          scheduleScan(false);
          return;
        }
        if (!observingChatRoot) {
          const appearedChats = resolveChatObserveRoots(doc);
          if (appearedChats.length > 0) {
            bindObserverToBestRoot();
            needsFullScan = true;
            scheduleScan(false);
            return;
          }
        }

        let relevant = false;
        let hasStreamCharEdit = false;
        for (let i = 0; i < mutations.length; i += 1) {
          const m = mutations[i];
          const target = m && m.target;
          if (!target || isFastPluginOwnNode(target)) continue;

          if (m.type === 'characterData') {
            if (!hasPreAncestorOrSelf(target)) continue;
            if (pendingCharTargets.size < MAX_PENDING_ADDED_NODES) {
              pendingCharTargets.add(target);
            } else {
              needsFullScan = true;
            }
            relevant = true;
            hasStreamCharEdit = true;
            continue;
          }

          if (m.type === 'childList') {
            const added = m.addedNodes || [];
            const removed = m.removedNodes || [];
            let hasNonOwnAdded = false;
            for (let j = 0; j < added.length; j += 1) {
              const an = added[j];
              if (!an || isFastPluginOwnNode(an)) continue;
              hasNonOwnAdded = true;
              if (isElementLike(an)) {
                if (pendingAddedNodes.size < MAX_PENDING_ADDED_NODES) {
                  pendingAddedNodes.add(an);
                } else {
                  needsFullScan = true;
                }
              } else if (pendingCharTargets.size < MAX_PENDING_ADDED_NODES) {
                pendingCharTargets.add(target);
                hasStreamCharEdit = true;
              }
            }
            if (hasNonOwnAdded) {
              relevant = true;
              continue;
            }
            if (removed.length > 0) {
              let hasNonOwnRemoved = false;
              for (let j = 0; j < removed.length; j += 1) {
                if (!isFastPluginOwnNode(removed[j])) {
                  hasNonOwnRemoved = true;
                  break;
                }
              }
              if (hasNonOwnRemoved) {
                if (pendingCharTargets.size < MAX_PENDING_ADDED_NODES) {
                  pendingCharTargets.add(target);
                }
                relevant = true;
                hasStreamCharEdit = true;
              }
            }
          }
        }

        if (relevant) {
          scheduleScan(hasStreamCharEdit);
        }
      });

      for (let i = 0; i < observedTargets.length; i += 1) {
        observer.observe(observedTargets[i], { childList: true, subtree: true, characterData: true });
      }
      return true;
    }

    function start() {
      if (started || !doc) return;
      started = true;
      lastKnownRoutePath = readCurrentRoutePath();
      if (prefs.enabled && !isPageHidden()) {
        ensureStyles(doc, prefs.previewLines);
        const initialPres = collectPreElementsFromRoots(doc);
        if (initialPres.length <= MAX_PRES_PER_SLICE_BATCH) {
          scanOnce({ onlyPres: initialPres, force: true });
        } else {
          for (let i = 0; i < initialPres.length; i += 1) enqueuePreForSlice(initialPres[i]);
          processQueuedTimeSlice();
        }
      } else if (prefs.enabled && isPageHidden()) {
        pendingWhileHidden = true;
      }
      bindObserverToBestRoot();
      const handleVisibilityOrFocusWake = (ev) => {
        if (activeDragSession && (isPageHidden() || (ev && (ev.type === 'blur' || ev.type === 'visibilitychange')))) {
          settleActiveDragSession(ev && ev.type ? ev.type : 'visibilitychange');
        }
        if (!started || !prefs.enabled) return;
        if (isPageHidden()) {
          if (scanTimer !== null || scanRafId !== null || sliceRafId !== null || sliceTimerId !== null || hasPendingSliceWork()) {
            pendingWhileHidden = true;
          }
          if (scanTimer !== null) {
            clearTimeout(scanTimer);
            scanTimer = null;
          }
          cancelPendingScanRaf();
          return;
        }
        if (ev && ev.type === 'blur') return;
        const rootsChanged = bindObserverToBestRoot();
        if (rootsChanged || pendingWhileHidden || hasPendingSliceWork()) {
          pendingWhileHidden = false;
          needsFullScan = true;
          scheduleScan(false);
        }
      };
      if (typeof doc.addEventListener === 'function' && !visibilityListener) {
        visibilityListener = handleVisibilityOrFocusWake;
        doc.addEventListener('visibilitychange', visibilityListener);
      }
      const focusWin = win || doc?.defaultView || null;
      if (focusWin && typeof focusWin.addEventListener === 'function' && !windowFocusListener) {
        windowFocusListener = handleVisibilityOrFocusWake;
        focusListenerTarget = focusWin;
        focusWin.addEventListener('focus', windowFocusListener);
        focusWin.addEventListener('blur', windowFocusListener);
      }
      if (focusWin && typeof focusWin.addEventListener === 'function' && !liteModeListener) {
        liteModeListener = handleLiteModeEvent;
        liteModeListenerTarget = focusWin;
        for (let i = 0; i < LITE_MODE_EVENT_NAMES.length; i += 1) {
          focusWin.addEventListener(LITE_MODE_EVENT_NAMES[i], liteModeListener);
        }
      }
    }

    function clearRouteRecheckTimers() {
      for (let i = 0; i < routeRecheckTimers.length; i += 1) {
        clearTimeout(routeRecheckTimers[i]);
      }
      routeRecheckTimers = [];
    }

    function notifyRouteChange() {
      if (!started) return;
      const curRoutePath = readCurrentRoutePath();
      if (curRoutePath && lastKnownRoutePath && curRoutePath === lastKnownRoutePath) {
        pruneDisconnectedQueuedWork();
        const rebound = bindObserverToBestRoot();
        if (!prefs.enabled) return;
        if (rebound) {
          needsFullScan = true;
          scheduleScan(false);
        } else if (hasPendingSliceWork() && !scanTimer && scanRafId === null && sliceRafId === null && sliceTimerId === null) {
          scheduleScan(false);
        }
        const expectedSlots = getExpectedSplitSlotCount(win);
        if (expectedSlots >= 2 && (!observingChatRoot || observedTargets.length < expectedSlots)) {
          clearRouteRecheckTimers();
          const epochSnap = routeEpoch;
          const focusRecheckId = setTimeout(() => {
            routeRecheckTimers = routeRecheckTimers.filter((id) => id !== focusRecheckId);
            if (!started || !prefs.enabled || routeEpoch !== epochSnap) return;
            if (isPageHidden()) {
              pendingWhileHidden = true;
              return;
            }
            const prevTargets = observedTargets.slice();
            const lateRebound = bindObserverToBestRoot();
            if (lateRebound || !areTargetListsEqual(prevTargets, observedTargets) || prevTargets.some((t) => !isNodeInDocument(t, doc))) {
              needsFullScan = true;
              scheduleScan(false);
            }
          }, 420);
          focusRecheckId?.unref?.();
          routeRecheckTimers.push(focusRecheckId);
        }
        return;
      }
      clearRouteRecheckTimers();
      discardQueuesForRouteChange(curRoutePath);
      const epochNow = routeEpoch;
      bindObserverToBestRoot();
      if (!prefs.enabled) return;
      needsFullScan = true;
      scheduleScan(false);
      const timerId = setTimeout(() => {
        routeRecheckTimers = routeRecheckTimers.filter((id) => id !== timerId);
        if (!started || !prefs.enabled || routeEpoch !== epochNow) return;
        if (isPageHidden()) {
          pendingWhileHidden = true;
          return;
        }
        const prevTargets = observedTargets.slice();
        const rebound = bindObserverToBestRoot();
        if (rebound || !areTargetListsEqual(prevTargets, observedTargets) || prevTargets.some((t) => !isNodeInDocument(t, doc))) {
          needsFullScan = true;
          scheduleScan(false);
        }
      }, 420);
      timerId?.unref?.();
      routeRecheckTimers.push(timerId);
    }

    function setLang(nextLang) {
      currentLang = nextLang || 'zh-CN';
      for (const [preEl, barEl] of barMap.entries()) {
        if (!preEl || !barEl || !barEl.parentNode) continue;
        updateBarView(preEl, barEl, countCodeLines(preEl));
      }
    }

    function setPrefs(nextPrefs, opts = {}) {
      prefs = normalizePrefs(nextPrefs);
      if (opts.persist === true) {
        writeStoredPrefs(win, prefs);
      }
      if (!prefs.enabled) {
        if (scanTimer) {
          clearTimeout(scanTimer);
          scanTimer = null;
        }
        cancelPendingScanRaf();
        disconnectSplitMountObserver();
        dirtyPres.clear();
        pendingAddedNodes.clear();
        pendingCharTargets.clear();
        pendingPreQueue.length = 0;
        pendingPreQueuedSet.clear();
        needsFullScan = false;
        for (const preEl of Array.from(barMap.keys())) {
          detachBar(preEl);
        }
        return prefs;
      }
      ensureStyles(doc, prefs.previewLines);
      scanOnce({ force: true });
      return prefs;
    }

    function dispose() {
      started = false;
      pendingWhileHidden = false;
      routeEpoch += 1;
      dirtyPres.clear();
      pendingAddedNodes.clear();
      pendingCharTargets.clear();
      pendingPreQueue.length = 0;
      pendingPreQueuedSet.clear();
      needsFullScan = false;
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      cancelPendingScanRaf();
      clearRouteRecheckTimers();
      if (observer) {
        try { observer.disconnect(); } catch { }
        observer = null;
      }
      disconnectSplitMountObserver();
      observedTargets = [];
      observingChatRoot = false;
      if (doc && visibilityListener && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('visibilitychange', visibilityListener); } catch { }
      }
      visibilityListener = null;
      if (focusListenerTarget && windowFocusListener && typeof focusListenerTarget.removeEventListener === 'function') {
        try { focusListenerTarget.removeEventListener('focus', windowFocusListener); } catch { }
        try { focusListenerTarget.removeEventListener('blur', windowFocusListener); } catch { }
      }
      windowFocusListener = null;
      focusListenerTarget = null;
      if (liteModeListenerTarget && liteModeListener && typeof liteModeListenerTarget.removeEventListener === 'function') {
        for (let i = 0; i < LITE_MODE_EVENT_NAMES.length; i += 1) {
          try { liteModeListenerTarget.removeEventListener(LITE_MODE_EVENT_NAMES[i], liteModeListener); } catch { }
        }
      }
      liteModeListener = null;
      liteModeListenerTarget = null;
      liteModeEventState = null;
      cancelActiveDragSession();
      clearAllCopyFeedbackTimers();
      for (const preEl of Array.from(barMap.keys())) {
        detachBar(preEl);
      }
      barMap.clear();
      if (doc) {
        const style = doc.getElementById(CODE_COLLAPSE_STYLE_ID);
        if (style && style.parentNode) style.parentNode.removeChild(style);
      }
    }

    return {
      start,
      mount: start,
      scanOnce,
      notifyRouteChange,
      setLang,
      getLang: () => currentLang,
      setPrefs,
      getPrefs: () => ({ ...prefs }),
      getStats: () => ({
        started,
        observerActive: Boolean(observer),
        observedTargetCount: observedTargets.length,
        splitMountObserverActive: Boolean(splitMountObserver),
        barMapSize: barMap.size,
        copyFeedbackTimerCount: copyFeedbackTimers.size,
        pendingAddedCount: pendingAddedNodes.size,
        pendingPreQueueLength: pendingPreQueue.length,
        pendingHiddenSync: pendingWhileHidden,
        scanTimerActive: scanTimer !== null,
        scanRafActive: scanRafId !== null,
        sliceRafActive: sliceRafId !== null,
        sliceTimerActive: sliceTimerId !== null,
        liteModeActive: isLiteModeActive(),
        routeEpoch
      }),
      dispose
    };
  }

  const exported = {
    CODE_COLLAPSE_STYLE_ID,
    CODE_COLLAPSE_BAR_ATTR,
    CODE_COLLAPSE_ENHANCED_ATTR,
    CODE_COLLAPSE_STATE_ATTR,
    CODE_COLLAPSE_TARGET_ATTR,
    CODE_COLLAPSE_USER_ATTR,
    CODE_COLLAPSE_COPIED_ATTR,
    CODE_COLLAPSE_COPY_ERROR_ATTR,
    CODE_COLLAPSE_DRAGGING_ATTR,
    CODE_COLLAPSE_GLOBAL_DRAGGING_ATTR,
    CODE_COLLAPSE_PARTIAL_ATTR,
    CODE_COLLAPSE_MASKED_ATTR,
    CODE_COLLAPSE_PROGRESS_ATTR,
    CODE_COLLAPSE_LITE_ATTR,
    CODE_COLLAPSE_STORAGE_KEY,
    CODE_COLLAPSE_I18N,
    COPY_FEEDBACK_HOLD_MS,
    DRAG_START_THRESHOLD_PX,
    DRAG_SNAP_COLLAPSE_RATIO,
    DRAG_SNAP_EXPAND_RATIO,
    KEYBOARD_STEP_LINES,
    KEYBOARD_FAST_STEP_LINES,
    DEFAULT_THRESHOLD_LINES,
    DEFAULT_PREVIEW_LINES,
    MAX_BAR_MAP_ENTRIES,
    normalizeCollapseLang,
    normalizePrefs,
    readStoredPrefs,
    writeStoredPrefs,
    countNewlinesFast,
    inspectPreStructureOnce,
    isWindowMinimizedOffscreen,
    countCodeLines,
    extractCodeText,
    hasNestedPre,
    shouldSkipPre,
    resolveChatObserveRoots,
    getExpectedSplitSlotCount,
    normalizeRoutePathname,
    findScrollContainer,
    anchorViewportOnCollapse,
    createCodeBlockCollapseController
  };

  if (rootScope) {
    rootScope.AGCodeBlockCollapse = exported;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null));
