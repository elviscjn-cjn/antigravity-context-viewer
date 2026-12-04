'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = __dirname;
const {
  PANEL_LANGUAGES,
  validateAllLocales
} = require('./scripts/check-locales');
const { getPluginSettings, savePluginSettings } = require('./meter-collector');

const EXPECTED_20_LANGUAGES = [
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
  ['pl', 'Polski']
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

test('1. 20 种面板语言注册表与设置页选择器严格匹配产品要求（自称与顺序完全一致）', () => {
  assert.equal(PANEL_LANGUAGES.length, 20);
  const actualPairs = PANEL_LANGUAGES.map((l) => [l.code, l.label]);
  assert.deepEqual(actualPairs, EXPECTED_20_LANGUAGES);

  const settingsUiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const selMatch = settingsUiSrc.match(/<select id="ag-ns-sel-panelLanguage"[\s\S]*?<\/select>/);
  assert.ok(selMatch, '设置页必须提供 #ag-ns-sel-panelLanguage 选择器');
  const optMatches = [...selMatch[0].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(optMatches, EXPECTED_20_LANGUAGES, '选择器 20 项值与自称必须与产品规格严格一致');

  const tplSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
  assert.equal(tplSrc.includes('panel-lang-top-segmented'), false, '面板标题栏必须移除旧三语言分段切换器');
  assert.equal(tplSrc.includes('btn-top-lang-'), false, '面板标题栏不得残留 btn-top-lang-* 按钮');
});

test('2. 20 种语言全量词典覆盖、非空校验、占位符一致性与真实译文率检查', () => {
  const report = validateAllLocales();
  const failedLangs = Object.values(report.languages).filter((x) => !x.ok);
  assert.equal(
    report.ok,
    true,
    `存在未通过完整性校验的语言包: ${JSON.stringify(failedLangs, null, 2)}`
  );
  assert.equal(report.totalLanguages, 20);
  assert.ok(report.totalKeys >= 3500, `全量键数应覆盖主词典与子模块，当前 ${report.totalKeys}`);
});

test('3. 旧版 3 种语言保存值及常见规范化变体升级迁移正确保留，后端读写支持全部 20 种语言', () => {
  const os = require('node:os');
  const api = loadBuiltI18nRuntime();

  // 旧版三种语言原样兼容
  assert.equal(api.normalizePanelLanguage('zh-CN'), 'zh-CN');
  assert.equal(api.normalizePanelLanguage('zh-TW'), 'zh-TW');
  assert.equal(api.normalizePanelLanguage('en'), 'en');
  // 常见变体规范化
  assert.equal(api.normalizePanelLanguage('zh-Hans'), 'zh-CN');
  assert.equal(api.normalizePanelLanguage('zh-HK'), 'zh-TW');
  assert.equal(api.normalizePanelLanguage('en-US'), 'en');
  assert.equal(api.normalizePanelLanguage('pt_br'), 'pt-BR');
  assert.equal(api.normalizePanelLanguage('ar-SA'), 'ar');

  // 阿拉伯语 RTL 判定精确，其余 19 种为 LTR
  for (const [code] of EXPECTED_20_LANGUAGES) {
    assert.equal(api.isRtlPanelLanguage(code), code === 'ar', `RTL 判定异常: ${code}`);
    assert.ok(api.getPanelDateLocale(code), `日期 locale 不得为空: ${code}`);
  }

  // 后端持久化读写全部 20 种语言（含旧版 3 语迁移与 settingsPath 隔离防污染真实配置）
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-20lang-settings-'));
  try {
    const settingsPath = path.join(tmpDir, 'custom_plan_v1.json');
    for (const [code] of EXPECTED_20_LANGUAGES) {
      savePluginSettings({ panelLanguage: code, uiPreferences: { panelLanguage: code } }, { settingsPath });
      const loaded = getPluginSettings({ settingsPath });
      assert.equal(loaded.panelLanguage, code, `后端持久化重启读取必须保留语言 ${code}`);
      assert.equal(loaded.panelLanguageExplicit, true);
    }
    assert.equal(fs.existsSync(settingsPath), true, 'settingsPath 必须实际落盘到临时隔离目录，禁止写入用户真实配置');
    const savedJson = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(savedJson.uiPreferences?.panelLanguage, 'pl');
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

  for (const [code] of EXPECTED_20_LANGUAGES) {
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

  // 冷启动若磁盘权威配置 (__AGContextMeterSettings) 与旧端口 localStorage 不一致，优先使用磁盘保存语言
  const built = fs.readFileSync(path.join(ROOT, 'meter-renderer.js'), 'utf8');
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
