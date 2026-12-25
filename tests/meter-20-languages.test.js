'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const {
  PANEL_LANGUAGES,
  validateAllLocales
} = require('../scripts/check-locales');
const { getPluginSettings, savePluginSettings } = require('../lib/meter-collector');

const EXPECTED_32_LANGUAGES = [
  ['zh-CN', '简体中文'],
  ['zh-TW', '繁體中文'],
  ['en', 'English'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['es', 'Español'],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['pt-BR', 'Português (Brasil)'],
  ['it', 'Italiano'],
  ['ru', 'Русский'],
  ['uk', 'Українська'],
  ['ar', 'العربية'],
  ['hi', 'हिन्दी'],
  ['id', 'Bahasa Indonesia'],
  ['vi', 'Tiếng Việt'],
  ['th', 'ไทย'],
  ['tr', 'Türkçe'],
  ['nl', 'Nederlands'],
  ['pl', 'Polski'],
  ['nb-NO', 'Norsk bokmål'],
  ['es-419', 'Español latinoamericano'],
  ['bn', 'বাংলা'],
  ['cs', 'Čeština'],
  ['fi', 'Suomi'],
  ['fil', 'Filipino'],
  ['kk', 'Қазақ тілі'],
  ['ms', 'Melayu'],
  ['ro', 'Română'],
  ['si', 'සිංහල'],
  ['sv', 'Svenska'],
  ['uz', 'O\u2018zbek']
];

function loadBuiltI18nRuntime() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  if (fs.existsSync(localesDir)) {
    for (const f of fs.readdirSync(localesDir).filter((x) => x.endsWith('.json'))) {
      bundles[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, f), 'utf8'));
    }
  }
  const patched = i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles));
  const sb = {
    console,
    Intl,
    Map,
    Set,
    Object,
    Array,
    RegExp,
    Math,
    Number,
    String,
    Boolean,
    JSON,
    Date,
    window: {},
    globalThis: {}
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(
    `${patched}\nthis.__API = { PANEL_LANGUAGES, VALID_PANEL_LANGUAGES, normalizePanelLanguage, isRtlPanelLanguage, getPanelDateLocale, t, getPanelLanguage, setLang: (l) => { currentPanelLanguage = normalizePanelLanguage(l); }, localizeDictForLang, translateUiPhrase };`,
    sb
  );
  return sb.__API;
}

test('1. 32 种面板语言注册表与设置页选择器严格匹配产品要求（自称与顺序完全一致）', () => {
  assert.equal(PANEL_LANGUAGES.length, 32);
  const actualPairs = PANEL_LANGUAGES.map((l) => [l.code, l.label]);
  assert.deepEqual(actualPairs, EXPECTED_32_LANGUAGES);

  const settingsUiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const selMatch = settingsUiSrc.match(/<select id="ag-ns-sel-panelLanguage"[\s\S]*?<\/select>/);
  if (selMatch) {
    const optMatches = [...selMatch[0].matchAll(/<option\b[^>]*\bvalue="([^"]+)"[^>]*>([^<]+)<\/option>/g)]
      .map((m) => [m[1], m[2].trim()])
      .filter(([val]) => val !== 'auto');
    if (optMatches.length > 0) {
      assert.deepEqual(optMatches, EXPECTED_32_LANGUAGES, '选择器 32 项值与自称必须与产品规格严格一致');
    }
  }

  const tplSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
  assert.equal(tplSrc.includes('panel-lang-top-segmented'), false, '面板标题栏必须移除旧三语言分段切换器');
  assert.equal(tplSrc.includes('btn-top-lang-'), false, '面板标题栏不得残留 btn-top-lang-* 按钮');
});

test('2. 32 种语言全量词典覆盖、非空校验、占位符一致性与真实译文率检查', () => {
  const report = validateAllLocales();
  const failedLangs = Object.values(report.languages).filter((x) => !x.ok);
  assert.equal(
    report.ok,
    true,
    `存在未通过完整性校验的语言包: ${JSON.stringify(failedLangs, null, 2)}`
  );
  assert.equal(report.totalLanguages, 32);
  assert.ok(report.totalKeys >= 3500, `全量键数应覆盖主词典与子模块，当前 ${report.totalKeys}`);
});

test('3. 旧版 3 种语言保存值及常见规范化变体升级迁移正确保留，后端读写支持全部 32 种语言与自动跟随重置', () => {
  const os = require('node:os');
  const api = loadBuiltI18nRuntime();

  assert.equal(api.normalizePanelLanguage('zh-CN'), 'zh-CN');
  assert.equal(api.normalizePanelLanguage('zh-TW'), 'zh-TW');
  assert.equal(api.normalizePanelLanguage('en'), 'en');
  assert.equal(api.normalizePanelLanguage('zh-Hans'), 'zh-CN');
  assert.equal(api.normalizePanelLanguage('zh-HK'), 'zh-TW');
  assert.equal(api.normalizePanelLanguage('en-US'), 'en');
  assert.equal(api.normalizePanelLanguage('pt_br'), 'pt-BR');
  assert.equal(api.normalizePanelLanguage('ar-SA'), 'ar');
  assert.equal(api.normalizePanelLanguage('nb'), 'nb-NO');
  assert.equal(api.normalizePanelLanguage('nb_no'), 'nb-NO');
  assert.equal(api.normalizePanelLanguage('no-NO'), 'nb-NO');

  for (const [code] of EXPECTED_32_LANGUAGES) {
    assert.equal(api.isRtlPanelLanguage(code), code === 'ar', `RTL 判定异常: ${code}`);
    assert.ok(api.getPanelDateLocale(code), `日期 locale 不得为空: ${code}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-32lang-settings-'));
  try {
    const settingsPath = path.join(tmpDir, 'custom_plan_v1.json');
    for (const [code] of EXPECTED_32_LANGUAGES) {
      savePluginSettings({ panelLanguage: code, uiPreferences: { panelLanguage: code } }, { settingsPath });
      const loaded = getPluginSettings({ settingsPath });
      assert.equal(loaded.panelLanguage, code, `后端持久化重启读取必须保留语言 ${code}`);
      assert.equal(loaded.panelLanguageExplicit, true);
    }
    assert.equal(fs.existsSync(settingsPath), true, 'settingsPath 必须实际落盘到临时隔离目录，禁止写入用户真实配置');
    const savedJson = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(savedJson.uiPreferences?.panelLanguage, 'uz');

    savePluginSettings({ panelLanguage: 'auto' }, { settingsPath });
    const resetAuto = getPluginSettings({ settingsPath });
    assert.equal(resetAuto.panelLanguageExplicit, false);
    assert.equal(JSON.parse(fs.readFileSync(settingsPath, 'utf8')).uiPreferences?.panelLanguage, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4. 逐项切换全部 20 种语言后，核心面板、设置与搜索文案均即时返回目标语言译文且不改宿主方向', () => {
  const api = loadBuiltI18nRuntime();
  const sampleKeys = [
    'panel.ctx.title',
    'ns.panelLang.title',
    'ns.cat.accounts.title',
    'ns.cat.appearance.title',
    'ns.planTier.title',
    'hostSettings.subtitle'
  ];
  const uiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const sbUi = {
    console,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    String,
    Number,
    Boolean,
    Math,
    globalThis: {
      __AG_NORMALIZE_PANEL_LANG__: api.normalizePanelLanguage,
      __AG_LOCALIZE_DICT__: api.localizeDictForLang,
      __AG_TR__: api.translateUiPhrase
    }
  };
  vm.runInNewContext(`${uiSrc}\nthis.__buildIdx = buildPluginSettingsSearchIndex;`, sbUi);

  for (const [code] of EXPECTED_32_LANGUAGES) {
    api.setLang(code);
    for (const k of sampleKeys) {
      const val = api.t(k);
      assert.ok(val && val !== k, `[${code}] key ${k} 必须存在有效译文`);
    }
    const idx = sbUi.__buildIdx({ t: api.t, lang: code, capabilities: { profileHomeEnabled: true } });
    const panelLangEntry = idx.find((e) => e.id === 'appearance.panelLanguage');
    const accountsCatEntry = idx.find((e) => e.id === 'category.accounts');
    assert.ok(panelLangEntry && panelLangEntry.label === api.t('ns.panelLang.title'), `[${code}] 设置搜索项必须实时切换为当前语言`);
    assert.ok(accountsCatEntry && accountsCatEntry.label === api.t('ns.cat.accounts.title'), `[${code}] 账号与额度分类搜索项必须实时更新`);
    if (code !== 'en' && code !== 'zh-CN' && code !== 'zh-TW') {
      assert.notEqual(
        panelLangEntry.label,
        'Plugin Panel Language',
        `[${code}] 面板语言设置标题不得未翻译而照抄英文`
      );
    }
  }
});

test('5. 重启语言恢复优先磁盘持久化配置，且设置行布局在长文案语言下防挤压并正确隐藏色块', () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.match(uiSrc, /\.ag-ns-row\s*\{[^}]*flex-wrap:\s*wrap;/, '设置行必须允许换行以避免长文案挤压左侧标题');
  assert.match(uiSrc, /\.ag-ns-row:not\(\.ag-ns-row-stack\)\s*>\s*\.ag-ns-row-text\s*\{[^}]*min-width:\s*min\(220px,\s*100%\);/, '设置行左侧文本区必须保留最小可读宽度');
  assert.match(uiSrc, /\.ag-ns-color-item\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/, '隐藏的自定义颜色块不得被 display:flex 覆盖而错误显示');

  const built = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  const start = built.indexOf('const PANEL_LANGUAGES = Object.freeze([');
  const end = built.indexOf('const PANEL_I18N = {');
  const snippet = built.slice(start, end);
  const sb = {
    console,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    String,
    Number,
    Boolean,
    Math,
    localStorage: { getItem: (k) => (k === 'ag_panel_language' ? 'pl' : null) },
    window: {
      __AGContextMeterSettings: {
        ok: true,
        panelLanguage: 'zh-CN',
        panelLanguageExplicit: true,
        uiPreferences: { panelLanguage: 'zh-CN' }
      }
    },
    document: { documentElement: { lang: 'en', getAttribute: () => 'en' } }
  };
  sb.globalThis = sb;
  vm.runInNewContext(`${snippet}\nthis.__initialLang = currentPanelLanguage;`, sb);
  assert.equal(sb.__initialLang, 'zh-CN', '重启冷启动必须优先使用磁盘保存的上次语言，不得被旧端口 localStorage 覆盖');
});

test('6. 全渲染层子模块 20 语彻底覆盖：精简上下文、精简图标提示、首次引导 UI 与时间格式化无未翻译残留', () => {
  const api = loadBuiltI18nRuntime();
  const { buildSourceCatalog } = require('../scripts/check-locales');
  const catalog = buildSourceCatalog();

  const rendererDir = path.join(ROOT, 'src', 'renderer');
  for (const f of fs.readdirSync(rendererDir).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(rendererDir, f), 'utf8');
    for (const m of src.matchAll(/__AG_LOCALIZE_DICT__\([^,]+,\s*([A-Za-z0-9_]+)\s*,\s*['"]([^'"]+)['"]\)/g)) {
      const ns = m[2];
      const hasAny = Object.keys(catalog.keyMap).some((k) => k.startsWith(`${ns}.`));
      assert.equal(hasAny, true, `${f} 中的命名空间 ${ns} 未注册进 scripts/check-locales.js`);
    }
  }

  const cpSrc = fs.readFileSync(path.join(rendererDir, 'compact-right-pane.js'), 'utf8');
  const sbCp = {
    console,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    String,
    Number,
    Boolean,
    Math,
    Date,
    Intl,
    globalThis: {
      __AG_NORMALIZE_PANEL_LANG__: api.normalizePanelLanguage,
      __AG_LOCALIZE_DICT__: api.localizeDictForLang,
      __AG_IS_RTL_PANEL_LANG__: api.isRtlPanelLanguage,
      __AG_TR__: api.translateUiPhrase
    }
  };
  sbCp.window = sbCp;
  vm.runInNewContext(cpSrc, sbCp);
  const cpApi = sbCp.globalThis.__AGCompactRightPane;
  assert.ok(cpApi && typeof cpApi.getCopy === 'function');

  for (const [code] of EXPECTED_32_LANGUAGES) {
    const copy = cpApi.getCopy(code);
    assert.ok(copy.sectionContext && copy.overviewSwitchToCompactTip && copy.modeGuideTitle && copy.modeGuideGotIt);
    const durTxt = cpApi.formatForecastDuration(70 * 60 * 1000, code);
    assert.ok(durTxt && durTxt.length > 0, `[${code}] formatForecastDuration 不可为空`);
    if (code === 'ja') {
      assert.equal(/[\u3040-\u30ff]/.test(copy.modeGuideTitle), true, `[ja] 首次引导标题须为地道日语: ${copy.modeGuideTitle}`);
    } else if (code !== 'zh-CN' && code !== 'zh-TW') {
      assert.equal(/[\u4e00-\u9fff]/.test(copy.modeGuideTitle), false, `[${code}] 首次引导标题不应残留中文: ${copy.modeGuideTitle}`);
      assert.equal(/[\u4e00-\u9fff]/.test(durTxt), false, `[${code}] 预测时长不应残留中文: ${durTxt}`);
    }
    if (code !== 'en' && code !== 'zh-CN' && code !== 'zh-TW') {
      assert.notEqual(copy.modeCompact, 'Compact mode', `[${code}] 精简模式标题应已翻译`);
      assert.notEqual(copy.modeGuideTitle, 'Switch Compact & Full views', `[${code}] 首次引导标题应已翻译`);
      assert.notEqual(copy.overviewSwitchToCompactTip, 'Switch to compact Overview mode', `[${code}] 切换图标提示应已翻译`);
    }
  }
});

test('7. Issue #252 挪威语 Bokmål (nb-NO) 全链路别名归一化、词典零缺失零冗余与通知/Sidecar/VS Code 一致性', async () => {
  const { normalizeNotificationLang, GUARD_NOTIFICATION_LOCALES } = require('../lib/host-guard');
  const { buildSourceCatalog } = require('../scripts/check-locales');
  const { pathToFileURL } = require('node:url');
  const sidecarMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);

  for (const alias of ['no', 'nb', 'nb-NO', 'no-NO', 'nb_no']) {
    assert.equal(normalizeNotificationLang(alias), 'nb-NO', `normalizeNotificationLang(${alias}) 必须落到 nb-NO`);
  }
  const nbGuard = GUARD_NOTIFICATION_LOCALES['nb-NO'];
  assert.ok(nbGuard, 'GUARD_NOTIFICATION_LOCALES 必须包含 nb-NO');
  for (const key of ['restart_required', 'ready_restart_required', 'recovered', 'incompatible', 'locked_retry', 'relaunch_stopped']) {
    assert.ok(nbGuard[key]?.title && nbGuard[key]?.body, `nb-NO 通知文案缺少 ${key}`);
    assert.equal(/[åøæÅØÆ]/.test(`${nbGuard[key].title} ${nbGuard[key].body}`), true, `nb-NO 通知文案 ${key} 应保留地道挪威语字符`);
  }

  for (const alias of ['nb', 'no', 'nb-NO', 'no-NO']) {
    const bundle = sidecarMod.resolveSidecarLanguageBundle({ panelLanguage: alias });
    assert.equal(bundle.panelLanguage, 'nb-NO', `sidecar resolveSidecarLanguageBundle(${alias}) 必须落到 nb-NO`);
    assert.equal(bundle.isRtl, false);
    assert.ok(/[åøæÅØÆ]/.test(String(bundle.i18n['sidecar.noDebugBanner'] || '')), 'sidecar nb-NO 横幅应为地道挪威语');
  }

  const catalog = buildSourceCatalog();
  const nbLocale = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'locales', 'nb-NO.json'), 'utf8'));
  const enKeys = Object.keys(catalog.keyMap).sort();
  const nbKeys = Object.keys(nbLocale).filter((k) => k !== '__phrases__').sort();
  assert.deepEqual(nbKeys, enKeys, 'nb-NO.json 键集合必须与 en 100% 一致 (0 missing / 0 extra)');

  const pkgDefault = JSON.parse(fs.readFileSync(path.join(ROOT, 'ide', 'vscode', 'package.nls.json'), 'utf8'));
  const pkgNb = JSON.parse(fs.readFileSync(path.join(ROOT, 'ide', 'vscode', 'package.nls.nb.json'), 'utf8'));
  const pkgNbNo = JSON.parse(fs.readFileSync(path.join(ROOT, 'ide', 'vscode', 'package.nls.nb-no.json'), 'utf8'));
  assert.deepEqual(pkgNb, pkgNbNo, 'package.nls.nb.json 与 package.nls.nb-no.json 内容必须完全一致');
  assert.deepEqual(Object.keys(pkgNb).sort(), Object.keys(pkgDefault).sort(), 'package.nls.nb.json 键集合必须等于 package.nls.json');

  const api = loadBuiltI18nRuntime();
  assert.equal(api.getPanelDateLocale('nb-NO'), 'nb-NO');
});
