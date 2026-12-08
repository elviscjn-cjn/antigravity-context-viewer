'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const LOCALES_DIR = path.join(ROOT_DIR, 'src', 'renderer', 'locales');

function loadI18nCatalog() {
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'i18n.js'), 'utf8');
  const sandbox = { window: {}, globalThis: {}, console };
  vm.createContext(sandbox);
  vm.runInContext(i18nSrc, sandbox);
  // Load 17 external locale JSONs via globalThis registration or direct read
  const locales = {};
  for (const f of fs.readdirSync(LOCALES_DIR)) {
    if (!f.endsWith('.json')) continue;
    const code = f.replace(/\.json$/, '');
    locales[code] = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, f), 'utf8'));
  }
  return { sandbox, locales };
}

test('all 20 languages define modelsUsage.unattributed and modelsUsage.unattributedNote without raw sentinel', () => {
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'i18n.js'), 'utf8');
  assert.match(i18nSrc, /'modelsUsage\.unattributed':\s*\{[^}]*'zh-CN':\s*'未标明模型'/);
  assert.match(i18nSrc, /'modelsUsage\.unattributedNote':\s*\{[^}]*'zh-CN':\s*'[^']*本地记录里没有模型信息[^']*不能证明请求被转到了其他模型/);

  const files = fs.readdirSync(LOCALES_DIR).filter(f => f.endsWith('.json'));
  assert.equal(files.length, 17, 'expected 17 external locale json files');
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, f), 'utf8'));
    assert.ok(typeof data['modelsUsage.unattributed'] === 'string' && data['modelsUsage.unattributed'].trim().length > 0, `${f} missing modelsUsage.unattributed`);
    assert.ok(typeof data['modelsUsage.unattributedNote'] === 'string' && data['modelsUsage.unattributedNote'].trim().length > 0, `${f} missing modelsUsage.unattributedNote`);
    assert.equal(data['modelsUsage.unattributed'].includes('__unattributed__'), false, `${f} must not leak raw sentinel`);
    assert.equal(data['modelsUsage.unattributedNote'].includes('__unattributed__'), false, `${f} note must not leak raw sentinel`);
  }
});

test('insights-and-views translates __unattributed__ across languages and marks isUnattributed', () => {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'insights-and-views.js'), 'utf8');
  const { locales } = loadI18nCatalog();
  const dictByLang = {
    'zh-CN': { 'modelsUsage.unattributed': '未标明模型', 'modelsUsage.unattributedNote': '「未标明模型」表示本地记录里没有模型信息，不能证明请求被转到了其他模型。' },
    'zh-TW': { 'modelsUsage.unattributed': '未標明模型', 'modelsUsage.unattributedNote': '「未標明模型」表示本機記錄中沒有模型資訊，不能證明請求被轉到了其他模型。' },
    en: { 'modelsUsage.unattributed': 'Unattributed', 'modelsUsage.unattributedNote': '"Unattributed" means local records contain no model metadata and does not prove requests were routed to another model.' }
  };
  for (const [code, data] of Object.entries(locales)) {
    dictByLang[code] = data;
  }

  const sandbox = {
    window: {},
    globalThis: {},
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  sandbox.__AG_NORMALIZE_PANEL_LANG__ = (l) => String(l || 'zh-CN');
  sandbox.__AG_T_FOR_LANG__ = (lang, key) => dictByLang[lang]?.[key] || key;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);

  const api = sandbox.AGInsightsAndViews;
  assert.ok(api && typeof api.computeProfileHomeMetrics === 'function');

  const ledger = {
    todayStr: '2026-12-08',
    allDailyMap: { '2026-12-08': { total: 50000, input: 40000, cache: 8000, output: 2000 } },
    dailyModelMap: {
      '2026-12-08': {
        __unattributed__: { total: 40000, input: 32000, cache: 6000, output: 2000 },
        'gemini-4-neon': { total: 10000, input: 8000, cache: 2000, output: 0 }
      }
    },
    modelMetaByKey: {
      'gemini-4-neon': { displayName: 'Gemini 4 Neon' }
    },
    summary: { totalTokens: 50000, sessionCount: 1, toolCalls: 0 },
    sessions: []
  };

  for (const lang of ['zh-CN', 'en', 'ja', 'ko', 'de', 'fr', 'ar']) {
    const metrics = api.computeProfileHomeMetrics(ledger, { lang });
    const expectedLabel = dictByLang[lang]['modelsUsage.unattributed'];
    assert.equal(metrics.topModel.name, expectedLabel, `topModel should use translated label for ${lang}`);
    assert.equal(metrics.topModel.name.includes('__unattributed__'), false);
    const unattrRow = metrics.cacheOverview.byModel.find(m => m.isUnattributed);
    assert.ok(unattrRow, `expected isUnattributed row for ${lang}`);
    assert.equal(unattrRow.model, expectedLabel, `byModel row should use translated label for ${lang}`);
  }
});
