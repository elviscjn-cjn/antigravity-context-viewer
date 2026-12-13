'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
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

test('all 20 languages define modelsUsage.unattributed, modelsUsage.unknownRawId, and modelsUsage.unattributedNote without raw sentinel', () => {
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'i18n.js'), 'utf8');
  assert.match(i18nSrc, /'modelsUsage\.unattributed':\s*\{[^}]*'zh-CN':\s*'未标明模型'/);
  assert.match(i18nSrc, /'modelsUsage\.unknownRawId':\s*\{[^}]*'zh-CN':\s*'未知模型 \(\{id\}\)'/);
  assert.match(i18nSrc, /'modelsUsage\.unattributedNote':\s*\{[^}]*'zh-CN':\s*'[^']*本地记录里没有模型编号[^']*不能证明服务端实际调用了哪个模型/);

  const files = fs.readdirSync(LOCALES_DIR).filter(f => f.endsWith('.json'));
  assert.equal(files.length, 18, 'expected 18 external locale json files');
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, f), 'utf8'));
    assert.ok(typeof data['modelsUsage.unattributed'] === 'string' && data['modelsUsage.unattributed'].trim().length > 0, `${f} missing modelsUsage.unattributed`);
    assert.ok(typeof data['modelsUsage.unknownRawId'] === 'string' && data['modelsUsage.unknownRawId'].includes('{id}'), `${f} missing modelsUsage.unknownRawId with {id}`);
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

test('Issue 228: unknown raw placeholder IDs are listed individually while keeping totals, daily, and per-source sums invariant', () => {
  const core = require('../lib/meter-core');
  const collector = require('../lib/meter-collector');

  // 1) resolveModelUsageBucket splits raw placeholder IDs out of __unattributed__ without guessing
  const bRaw1 = core.resolveModelUsageBucket({ model: 'MODEL_PLACEHOLDER_M999' });
  assert.equal(bRaw1.isAttributed, true);
  assert.equal(bRaw1.isUnknownRawId, true);
  assert.equal(bRaw1.rawPlaceholderId, 'MODEL_PLACEHOLDER_M999');
  assert.equal(bRaw1.modelKey, 'raw_id__MODEL_PLACEHOLDER_M999');
  assert.equal(bRaw1.variantKey, 'raw_id__MODEL_PLACEHOLDER_M999');
  assert.equal(bRaw1.modelLabel, '未知模型 (MODEL_PLACEHOLDER_M999)');

  const bRaw2 = core.resolveModelUsageBucket({ model: 'unknown', rawPlaceholderId: 'MODEL_PLACEHOLDER_M888' });
  assert.equal(bRaw2.isAttributed, true);
  assert.equal(bRaw2.rawPlaceholderId, 'MODEL_PLACEHOLDER_M888');
  assert.equal(bRaw2.modelKey, 'raw_id__MODEL_PLACEHOLDER_M888');

  const bTrulyMissing = core.resolveModelUsageBucket({ model: '' });
  assert.equal(bTrulyMissing.isAttributed, false);
  assert.equal(bTrulyMissing.modelKey, core.UNATTRIBUTED_MODEL_KEY);
  assert.equal(bTrulyMissing.rawPlaceholderId, undefined);

  // 2) summarizeModelUsageWindow keeps distinct raw IDs separate under both groupBy='model' and 'variant'
  const dailyModelMap = {
    '2026-12-08': {
      'gemini-4-neon:high': { total: 10000, input: 7000, output: 1000, cache: 2000, steps: 2 },
      'raw_id__MODEL_PLACEHOLDER_M999': { total: 6000, input: 4000, output: 1000, cache: 1000, steps: 1 },
      'raw_id__MODEL_PLACEHOLDER_M888': { total: 4000, input: 2500, output: 500, cache: 1000, steps: 1 },
      [core.UNATTRIBUTED_MODEL_KEY]: { total: 2000, input: 1500, output: 500, cache: 0, steps: 1 }
    }
  };
  const metaMap = {
    'gemini-4-neon:high': { modelKey: 'gemini-4-neon', modelLabel: 'Gemini 4 Neon', variantKey: 'gemini-4-neon:high', variantLabel: 'Gemini 4 Neon (High)' },
    'raw_id__MODEL_PLACEHOLDER_M999': { modelKey: 'raw_id__MODEL_PLACEHOLDER_M999', modelLabel: '未知模型 (MODEL_PLACEHOLDER_M999)', variantKey: 'raw_id__MODEL_PLACEHOLDER_M999', variantLabel: '未知模型 (MODEL_PLACEHOLDER_M999)', rawPlaceholderId: 'MODEL_PLACEHOLDER_M999', isUnknownRawId: true },
    'raw_id__MODEL_PLACEHOLDER_M888': { modelKey: 'raw_id__MODEL_PLACEHOLDER_M888', modelLabel: '未知模型 (MODEL_PLACEHOLDER_M888)', variantKey: 'raw_id__MODEL_PLACEHOLDER_M888', variantLabel: '未知模型 (MODEL_PLACEHOLDER_M888)', rawPlaceholderId: 'MODEL_PLACEHOLDER_M888', isUnknownRawId: true }
  };

  for (const groupBy of ['model', 'variant']) {
    const sumZh = core.summarizeModelUsageWindow(dailyModelMap, {
      periodDays: 1,
      endDate: '2026-12-08',
      groupBy,
      modelMetaByKey: metaMap,
      unattributedLabel: '未标明模型',
      formatUnknownModelLabel: (id) => `未知模型 (${id})`
    });
    assert.equal(sumZh.windowTotalTokens, 22000, `window total invariant under ${groupBy}`);
    assert.equal(sumZh.unattributedTokens, 2000, `only truly missing model stays in unattributed under ${groupBy}`);
    const labels = sumZh.legend.map(x => x.label);
    assert.ok(labels.includes('未知模型 (MODEL_PLACEHOLDER_M999)'), `legend missing M999 under ${groupBy}: ${labels}`);
    assert.ok(labels.includes('未知模型 (MODEL_PLACEHOLDER_M888)'), `legend missing M888 under ${groupBy}: ${labels}`);
    assert.ok(labels.includes('未标明模型'));
    const targetDay = sumZh.days.find(d => d.date === '2026-12-08');
    assert.ok(targetDay, 'expected 2026-12-08 bucket in days');
    const daySum = targetDay.segments.reduce((a, s) => a + s.tokens, 0);
    assert.equal(daySum, 22000, `daily sum invariant under ${groupBy}`);
    assert.equal(targetDay.total, 22000, `daily total field invariant under ${groupBy}`);

    const sumEn = core.summarizeModelUsageWindow(dailyModelMap, {
      periodDays: 1,
      endDate: '2026-12-08',
      groupBy,
      modelMetaByKey: metaMap,
      unattributedLabel: 'Unattributed',
      formatUnknownModelLabel: (id) => `Unknown model (${id})`
    });
    assert.ok(sumEn.legend.some(x => x.label === 'Unknown model (MODEL_PLACEHOLDER_M999)'));
  }

  // 3) buildDailyModelBreakdown total, daily, and per-source (all/desktop/cli) invariance with reconciliation remainder
  const finalCallsEntries = [
    ['k1', { source: 'desktop', model: 'MODEL_PLACEHOLDER_M999', inputTokens: 3000, cacheTokens: 1000, outputTokens: 500, totalTokens: 4500 }],
    ['k2', { source: 'desktop', model: '', inputTokens: 1000, cacheTokens: 0, outputTokens: 500, totalTokens: 1500 }],
    ['k3', { source: 'cli', model: 'MODEL_PLACEHOLDER_M777', inputTokens: 2000, cacheTokens: 500, outputTokens: 500, totalTokens: 3000 }]
  ];
  const mergedDesktop = { '2026-12-08': { total: 7000, input: 4500, cache: 1000, output: 1500, steps: 3 } }; // 1000 remainder -> __unattributed__
  const mergedCli = { '2026-12-08': { total: 3000, input: 2000, cache: 500, output: 500, steps: 1 } };
  const breakdown = collector.buildDailyModelBreakdown({
    recentRequests: [],
    finalCallsEntries,
    matchedTranscriptReqs: new Set(),
    matchedLedgerKeys: new Set(['k1', 'k2', 'k3']),
    resolveLedgerCallDate: () => '2026-12-08',
    mergedDesktop,
    mergedCli,
    mergedLegacyUnallocated: {},
    archiveV2: null,
    compactModelConfigs: [],
    availableModelDetails: {}
  });

  const sumDay = (dayObj) => Object.values(dayObj || {}).reduce((acc, r) => acc + (Number(r.total) || 0), 0);
  const deskDay = breakdown.dailyModelMapBySource.desktop['2026-12-08'];
  const cliDay = breakdown.dailyModelMapBySource.cli['2026-12-08'];
  const allDay = breakdown.dailyModelMapBySource.all['2026-12-08'];

  assert.equal(deskDay['raw_id__MODEL_PLACEHOLDER_M999']?.total, 4500);
  assert.equal(deskDay[core.UNATTRIBUTED_MODEL_KEY]?.total, 2500, '1500 missing model + 1000 reconciliation remainder');
  assert.equal(cliDay['raw_id__MODEL_PLACEHOLDER_M777']?.total, 3000);
  assert.equal(sumDay(deskDay), 7000, 'desktop daily total invariant');
  assert.equal(sumDay(cliDay), 3000, 'cli daily total invariant');
  assert.equal(sumDay(allDay), 10000, 'all-source daily total invariant (no double counting)');
  assert.equal(breakdown.modelMetaByKey['raw_id__MODEL_PLACEHOLDER_M999']?.rawPlaceholderId, 'MODEL_PLACEHOLDER_M999');
});
