'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const RENDERER_DIR = path.join(ROOT, 'src', 'renderer');
const LOCALES_DIR = path.join(RENDERER_DIR, 'locales');

const PANEL_LANGUAGES = [
  { code: 'zh-CN', label: '简体中文', rtl: false, nonLatinRe: /[\u4e00-\u9fff]/ },
  { code: 'zh-TW', label: '繁體中文', rtl: false, nonLatinRe: /[\u4e00-\u9fff]/ },
  { code: 'en', label: 'English', rtl: false, nonLatinRe: null },
  { code: 'ja', label: '日本語', rtl: false, nonLatinRe: /[\u3040-\u30ff\u4e00-\u9fff]/ },
  { code: 'ko', label: '한국어', rtl: false, nonLatinRe: /[\uac00-\ud7af\u1100-\u11ff]/ },
  { code: 'es', label: 'Español', rtl: false, nonLatinRe: null },
  { code: 'fr', label: 'Français', rtl: false, nonLatinRe: null },
  { code: 'de', label: 'Deutsch', rtl: false, nonLatinRe: null },
  { code: 'pt-BR', label: 'Português (Brasil)', rtl: false, nonLatinRe: null },
  { code: 'it', label: 'Italiano', rtl: false, nonLatinRe: null },
  { code: 'ru', label: 'Русский', rtl: false, nonLatinRe: /[\u0400-\u04ff]/ },
  { code: 'uk', label: 'Українська', rtl: false, nonLatinRe: /[\u0400-\u04ff]/ },
  { code: 'ar', label: 'العربية', rtl: true, nonLatinRe: /[\u0600-\u06ff]/ },
  { code: 'hi', label: 'हिन्दी', rtl: false, nonLatinRe: /[\u0900-\u097f]/ },
  { code: 'id', label: 'Bahasa Indonesia', rtl: false, nonLatinRe: null },
  { code: 'vi', label: 'Tiếng Việt', rtl: false, nonLatinRe: null },
  { code: 'th', label: 'ไทย', rtl: false, nonLatinRe: /[\u0e00-\u0e7f]/ },
  { code: 'tr', label: 'Türkçe', rtl: false, nonLatinRe: null },
  { code: 'nl', label: 'Nederlands', rtl: false, nonLatinRe: null },
  { code: 'pl', label: 'Polski', rtl: false, nonLatinRe: null },
  { code: 'nb-NO', label: 'Norsk bokmål', rtl: false, nonLatinRe: null },
  { code: 'es-419', label: 'Espa\u00f1ol latinoamericano', rtl: false, nonLatinRe: null },
  { code: 'bn', label: '\u09ac\u09be\u0982\u09b2\u09be', rtl: false, nonLatinRe: /[\u0980-\u09ff]/ },
  { code: 'cs', label: '\u010ce\u0161tina', rtl: false, nonLatinRe: null },
  { code: 'fi', label: 'Suomi', rtl: false, nonLatinRe: null },
  { code: 'fil', label: 'Filipino', rtl: false, nonLatinRe: null },
  { code: 'kk', label: '\u049a\u0430\u0437\u0430\u049b \u0442\u0456\u043b\u0456', rtl: false, nonLatinRe: /[\u0400-\u04ff]/ },
  { code: 'ms', label: 'Melayu', rtl: false, nonLatinRe: null },
  { code: 'ro', label: 'Rom\u00e2n\u0103', rtl: false, nonLatinRe: null },
  { code: 'si', label: '\u0dc3\u0dd2\u0d82\u0dc4\u0dbd', rtl: false, nonLatinRe: /[\u0d80-\u0dff]/ },
  { code: 'sv', label: 'Svenska', rtl: false, nonLatinRe: null },
  { code: 'uz', label: 'O\u2018zbek', rtl: false, nonLatinRe: null }
];

const EXTRA_LANGUAGES = PANEL_LANGUAGES.filter((l) => !['zh-CN', 'zh-TW', 'en'].includes(l.code));

function extractConstBlock(fileName, constName) {
  const fullPath = path.join(RENDERER_DIR, fileName);
  const code = fs.readFileSync(fullPath, 'utf8');
  let idx = code.indexOf(`const ${constName} =`);
  if (idx === -1) idx = code.indexOf(`var ${constName} =`);
  if (idx === -1) throw new Error(`Constant ${constName} not found in ${fileName}`);
  const start = code.indexOf('{', idx);
  let i = start;
  let depth = 0;
  let inStr = false;
  let q = '';
  let esc = false;
  for (; i < code.length; i++) {
    const ch = code[i];
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\') {
        esc = true;
        continue;
      }
      if (ch === q) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = true;
      q = ch;
      continue;
    }
    if (ch === '/' && code[i + 1] === '/') {
      const nl = code.indexOf('\n', i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  const snippet = code.slice(start, i + 1);
  return vm.runInNewContext(`(${snippet})`, { Object });
}

function buildSourceCatalog() {
  const keyMap = {};
  const phraseSet = new Map();

  function addKey(k, en, zh, tw) {
    if (typeof en !== 'string' && typeof zh !== 'string') return;
    keyMap[k] = {
      en: String(en ?? zh ?? ''),
      zh: String(zh ?? en ?? ''),
      tw: String(tw ?? zh ?? en ?? '')
    };
  }

  function addPhrase(en, zh) {
    if (!en || typeof en !== 'string') return;
    if (!phraseSet.has(en)) phraseSet.set(en, String(zh ?? en));
  }

  function flattenTriDict(ns, triDict) {
    const enObj = triDict.en || {};
    const zhObj = triDict['zh-CN'] || {};
    const twObj = triDict['zh-TW'] || {};
    function walk(eNode, zNode, tNode, prefix) {
      if (!eNode || typeof eNode !== 'object') return;
      for (const [k, v] of Object.entries(eNode)) {
        const fk = prefix ? `${prefix}.${k}` : k;
        const zv = zNode && typeof zNode === 'object' ? zNode[k] : undefined;
        const tv = tNode && typeof tNode === 'object' ? tNode[k] : undefined;
        if (typeof v === 'string') {
          addKey(fk, v, typeof zv === 'string' ? zv : v, typeof tv === 'string' ? tv : v);
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
          walk(v, zv, tv, fk);
        } else if (Array.isArray(v)) {
          v.forEach((item, idx) => {
            if (typeof item === 'string') {
              addKey(
                `${fk}.${idx}`,
                item,
                Array.isArray(zv) ? zv[idx] : item,
                Array.isArray(tv) ? tv[idx] : item
              );
            }
          });
        }
      }
    }
    walk(enObj, zhObj, twObj, ns);
  }

  const panelI18n = extractConstBlock('i18n.js', 'PANEL_I18N');
  for (const [k, v] of Object.entries(panelI18n)) {
    addKey(k, v.en ?? '', v['zh-CN'] ?? '', v['zh-TW'] ?? '');
  }

  const backendTrans = extractConstBlock('i18n.js', 'BACKEND_EXACT_TRANSLATIONS');
  for (const [zh, v] of Object.entries(backendTrans)) {
    if (v && v.en) addPhrase(v.en, zh);
  }

  const submoduleSpecs = [
    ['context-settings-ui.js', 'LOCAL_EXTRA_I18N', 'settingsExtra'],
    ['context-settings-ui.js', 'SEARCH_EXTRA_COPY', 'searchExtra'],
    ['insights-and-views.js', 'INSIGHTS_I18N', 'insights'],
    ['heatmap.js', 'OM_PROFILE_HM_I18N', 'heatmap'],
    ['status-pill.js', 'UI_COPY', 'statusPillUi'],
    ['status-pill.js', 'STATUS_LABELS', 'statusPillLabels'],
    ['aux-quick-switch.js', 'AUX_QS_I18N', 'auxQs'],
    ['morph-indicator-toolbar.js', 'MTB_I18N', 'mtb'],
    ['agent-collab-hub.js', 'OM_COLLAB_I18N', 'collab'],
    ['context-inspector.js', 'OM_CTX_I18N', 'ctxInspector'],
    ['execution-trace.js', 'OM_TRACE_I18N', 'execTrace'],
    ['preset-board-upgrades.js', 'PRESET_UPGRADE_I18N', 'presetUpgrade'],
    ['req-sort-dropdown.js', 'REQ_SORT_I18N', 'reqSort'],
    ['next-prompt-alignment.js', 'NEXT_PROMPT_ALIGN_I18N', 'nextPromptAlign'],
    ['sidebar-account.js', 'SIDEBAR_QUOTA_I18N', 'sidebarQuota'],
    ['right-pane-session.js', 'RIGHT_PANE_SESSION_I18N', 'rightPaneSession'],
    ['session-export.js', 'SESSION_EXPORT_I18N', 'sessionExport'],
    ['context-menu-hub.js', 'CONTEXT_MENU_I18N', 'contextMenuHub'],
    ['aux-file-tabs.js', 'AUX_FILE_TABS_I18N', 'auxFileTabs'],
    ['composer-drafts.js', 'COMPOSER_DRAFTS_I18N', 'composerDrafts'],
    ['sidebar-status.js', 'SIDEBAR_STATUS_I18N', 'sidebarStatus'],
    ['sidebar-recent.js', 'SIDEBAR_RECENT_I18N', 'sidebarRecent'],
    ['compact-right-pane.js', 'COMPACT_I18N', 'compactRightPane'],
    ['main.js', 'SESSION_FOUR_VIEWS_I18N', 'sessionFourViews'],
    ['model-speed-compare.js', 'SPEED_COMPARE_I18N', 'speedCompare'],
    ['plan-page-redesign.js', 'PLAN_REDESIGN_I18N', 'planRedesign'],
    ['heatmap.js', 'OM_ACTIVITY_SUBVIEW_I18N', 'activitySubview'],
    ['session-batch-manager.js', 'SESSION_BATCH_I18N', 'sessionBatch'],
    ['command-palette-and-nav.js', 'CMD_PALETTE_I18N', 'cmdPalette']
  ];
  for (const [file, constName, ns] of submoduleSpecs) {
    const dict = extractConstBlock(file, constName);
    flattenTriDict(ns, dict);
  }

  const acUp = extractConstBlock('host-settings.js', 'AC_UPGRADE_I18N');
  for (const v of Object.values(acUp)) {
    if (v && v.en) addPhrase(v.en, v['zh-CN']);
  }

  for (const [en, zh] of [
    ['System prompt', '系统提示'],
    ['MCP tools', 'MCP 工具'],
    ['Subagents', '子代理'],
    ['Skills', '技能'],
    ['Plugins', '插件'],
    ['Rules', '规则'],
    ['Tools', '工具定义'],
    ['Chat messages', '对话消息'],
    ['Other', '其它'],
    [' · Reset {reset}', ' · 重置 {reset}'],
    ['Left {h}h {m}m {s}s · {d}d {rh}h · Elapsed {elapsed}% · Left {rem}%{tail}', '剩余 {h}小时{m}分{s}秒 · {d}天{rh}小时 · 已过 {elapsed}% · 剩余 {rem}%{tail}'],
    ['Left {h}h {m}m {s}s · Elapsed {elapsed}% · Left {rem}%{tail}', '剩余 {h}小时{m}分{s}秒 · 已过 {elapsed}% · 剩余 {rem}%{tail}'],
    ['Cache', '缓存'],
    ['calls', '次调用'],
    ['Est. 0 left', '约剩 0 Token'],
    ['Exhausted', '已耗尽'],
    ['Quota exhausted (0%)', '额度已耗尽 (0%)'],
    ['~{rem} left', '约剩 {rem}'],
    ['Estimated remaining ~{rem} tokens (est. pool {tot})', '预估剩余约 {rem} Token · 倒推满额约 {tot}'],
    ['Estimated remaining ~{rem} tokens', '预估剩余约 {rem} Token'],
    ['Estimated from local history ({n} samples): ~{rem} left / ~{tot} pool', '基于本号历史消耗倒推（{n} 组样本）：约剩 {rem} Token · 满额约 {tot}'],
    ['{tier} ref', '{tier} 参考'],
    ['Estimated from {tier} peer history ({n} acct): ~{rem} left / ~{tot} pool', '基于同级 {tier} 账号历史消耗倒推：约剩 {rem} Token · 满额约 {tot}'],
    ['Est. awaiting history', '待历史样本倒推'],
    ['Will extrapolate remaining tokens once local usage drops quota by >=2%', '本机产生有效额度消耗样本后自动倒推剩余 Token'],
    ['Weekly baseline refresh', '每周基础刷新'],
    ['Flow 50/day', 'Flow 50/天'],
    ['Enhanced tier window', '基础提升窗口'],
    ['Flow 50/day + 200/mo', 'Flow 50/天 + 200/月'],
    ['1x · 5h+7d window', '1x · 5h+7d 窗口'],
    ['Official +1,000/mo', '官方 +1,000/月'],
    ['$10/mo Cloud Credits', '$10/月 Cloud Credits'],
    ['5x Pro window', '5x Pro 窗口'],
    ['Official +10,000/mo', '官方 +10,000/月'],
    ['$40/mo Cloud Credits', '$40/月 Cloud Credits'],
    ['20x Pro window', '20x Pro 窗口'],
    ['Official +25,000/mo', '官方 +25,000/月'],
    ['$100/mo Cloud Credits', '$100/月 Cloud Credits']
  ]) {
    addPhrase(en, zh);
  }

  const uniqueList = [];
  const textToId = new Map();
  function registerText(en, zh) {
    if (!en && !zh) return null;
    const sig = `${en}\u0000${zh}`;
    if (textToId.has(sig)) return textToId.get(sig);
    const id = `s${String(uniqueList.length + 1).padStart(4, '0')}`;
    textToId.set(sig, id);
    uniqueList.push({ id, en, zh });
    return id;
  }

  const keyToId = {};
  for (const [k, v] of Object.entries(keyMap)) {
    keyToId[k] = registerText(v.en, v.zh);
  }
  const phraseToId = {};
  for (const [en, zh] of phraseSet.entries()) {
    phraseToId[en] = registerText(en, zh);
  }

  return { keyMap, keyToId, phraseToId, uniqueList };
}

function extractPlaceholders(str) {
  const matches = String(str || '').match(/\{(\w+)\}/g) || [];
  return Array.from(new Set(matches)).sort();
}

function isInvariantTechnicalToken(str) {
  const s = String(str || '').trim();
  if (!s) return true;
  if (/^[\d\s.,:%+\-–—/·•|<>()[\]{}$¥€£₩₹₺₽₫฿×⚡✨🌐🌏💎◔◎←→▲▼✎]+$/.test(s)) return true;
  if (/^(Antigravity|Context Viewer|Context Meter|Google AI (Plus|Pro|Ultra( 5x| 20x)?)|Gemini|Claude|GPT|OpenAI|GitHub|MCP|CLI|CDP|JSON|ASAR|CSS|WebGL|DOM|HTTP|SOCKS5|TUN|UTC|ISO|TTFT|tok\/s|Token|Tokens|5H|7D|USD|CNY|HKD|TWD|JPY|EUR|GBP|KRW|SGD|AUD|CAD|INR|TRY|BRL|Tab|Esc|Enter|Ctrl|Alt|Shift|Pro|Plus|Ultra|Beta|Stable|OK|AI|PID|URL|API|ID|MB|KB|GB|ms|s|m|h|d|w|y|\{\w+\})([\s·•/:+\-–—()]*(\{\w+\}|[\d.%x]+|Antigravity|Context Viewer|Token|Tokens|CLI|CDP|5H|7D|Pro|Ultra|Plus|Gemini|Claude|GPT|JSON|MCP|USD|CNY|tok\/s|TTFT|Auto))*$/i.test(s)) {
    return true;
  }
  return false;
}

function validateAllLocales() {
  const catalog = buildSourceCatalog();
  const requiredKeys = Object.keys(catalog.keyMap);
  const requiredPhrases = Object.keys(catalog.phraseToId);
  const report = {
    ok: true,
    totalLanguages: PANEL_LANGUAGES.length,
    totalKeys: requiredKeys.length,
    totalPhrases: requiredPhrases.length,
    languages: {}
  };

  for (const baseLang of ['zh-CN', 'zh-TW', 'en']) {
    let emptyCount = 0;
    let phMismatch = 0;
    for (const k of requiredKeys) {
      const src = catalog.keyMap[k];
      const field = baseLang === 'en' ? 'en' : (baseLang === 'zh-TW' ? 'tw' : 'zh');
      const val = src[field];
      const expectsNonEmpty = Boolean(src.en || src.zh);
      if (expectsNonEmpty && !String(val || '').trim()) emptyCount++;
      const expectedPh = extractPlaceholders(src.en || src.zh);
      const actualPh = extractPlaceholders(val);
      const isValidMonthTitleVariant = k === 'datePicker.monthTitle'
        && (actualPh.join(',') === '{m},{y}' || actualPh.join(',') === '{monthEn},{y}');
      if (!isValidMonthTitleVariant && expectedPh.join(',') !== actualPh.join(',')) phMismatch++;
    }
    report.languages[baseLang] = {
      code: baseLang,
      label: PANEL_LANGUAGES.find((l) => l.code === baseLang).label,
      keysTotal: requiredKeys.length,
      missingKeys: 0,
      emptyKeys: emptyCount,
      placeholderMismatches: phMismatch,
      missingPhrases: 0,
      translatedRatio: 1,
      ok: emptyCount === 0 && phMismatch === 0
    };
    if (!report.languages[baseLang].ok) report.ok = false;
  }

  for (const langSpec of EXTRA_LANGUAGES) {
    const code = langSpec.code;
    const filePath = path.join(LOCALES_DIR, `${code}.json`);
    if (!fs.existsSync(filePath)) {
      report.languages[code] = { code, label: langSpec.label, ok: false, error: 'MISSING_FILE' };
      report.ok = false;
      continue;
    }
    let bundle;
    try {
      bundle = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (err) {
      report.languages[code] = { code, label: langSpec.label, ok: false, error: `INVALID_JSON: ${err.message}` };
      report.ok = false;
      continue;
    }
    const missingKeys = [];
    const emptyKeys = [];
    const placeholderMismatches = [];
    const missingPhrases = [];
    let translatableCount = 0;
    let translatedCount = 0;
    let nonLatinHit = 0;

    for (const k of requiredKeys) {
      const src = catalog.keyMap[k];
      const expectsNonEmpty = Boolean(src.en || src.zh);
      if (!Object.prototype.hasOwnProperty.call(bundle, k)) {
        missingKeys.push(k);
        continue;
      }
      const val = bundle[k];
      if (expectsNonEmpty && (typeof val !== 'string' || !val.trim())) {
        emptyKeys.push(k);
        continue;
      }
      const expectedPh = extractPlaceholders(src.en || src.zh);
      const actualPh = extractPlaceholders(val);
      if (expectedPh.join(',') !== actualPh.join(',')) {
        placeholderMismatches.push({ key: k, expected: expectedPh, actual: actualPh, en: src.en, val });
      }
      if (expectsNonEmpty && !isInvariantTechnicalToken(src.en)) {
        translatableCount++;
        if (val.trim() !== src.en.trim() && val.trim() !== src.zh.trim()) {
          translatedCount++;
        }
        if (langSpec.nonLatinRe && langSpec.nonLatinRe.test(val)) {
          nonLatinHit++;
        }
      }
    }

    const phrasesObj = bundle.__phrases__ && typeof bundle.__phrases__ === 'object' ? bundle.__phrases__ : {};
    for (const enPhrase of requiredPhrases) {
      if (!Object.prototype.hasOwnProperty.call(phrasesObj, enPhrase) || !String(phrasesObj[enPhrase] || '').trim()) {
        missingPhrases.push(enPhrase);
      } else {
        const expectedPh = extractPlaceholders(enPhrase);
        const actualPh = extractPlaceholders(phrasesObj[enPhrase]);
        if (expectedPh.join(',') !== actualPh.join(',')) {
          placeholderMismatches.push({ key: `__phrases__.${enPhrase}`, expected: expectedPh, actual: actualPh, val: phrasesObj[enPhrase] });
        }
      }
    }

    const translatedRatio = translatableCount > 0 ? Number((translatedCount / translatableCount).toFixed(4)) : 1;
    const nonLatinRatio = (langSpec.nonLatinRe && translatableCount > 0) ? Number((nonLatinHit / translatableCount).toFixed(4)) : null;
    const minTransRatio = 0.85;
    const minNonLatin = langSpec.nonLatinRe ? 0.80 : 0;
    const ok = missingKeys.length === 0
      && emptyKeys.length === 0
      && placeholderMismatches.length === 0
      && missingPhrases.length === 0
      && translatedRatio >= minTransRatio
      && (nonLatinRatio === null || nonLatinRatio >= minNonLatin);

    report.languages[code] = {
      code,
      label: langSpec.label,
      keysTotal: requiredKeys.length,
      missingKeys: missingKeys.length,
      emptyKeys: emptyKeys.length,
      placeholderMismatches: placeholderMismatches.length,
      missingPhrases: missingPhrases.length,
      translatedRatio,
      nonLatinRatio,
      sampleMissingKeys: missingKeys.slice(0, 5),
      samplePlaceholderMismatches: placeholderMismatches.slice(0, 5),
      ok
    };
    if (!ok) report.ok = false;
  }

  return report;
}

function assembleLocalesFromWorkDir(workDir) {
  const catalog = buildSourceCatalog();
  fs.mkdirSync(LOCALES_DIR, { recursive: true });
  const results = [];
  for (const langSpec of EXTRA_LANGUAGES) {
    const code = langSpec.code;
    const transMapPath = path.join(workDir, `translated-${code}.json`);
    if (!fs.existsSync(transMapPath)) {
      results.push({ code, status: 'skipped_missing_input' });
      continue;
    }
    const transById = JSON.parse(fs.readFileSync(transMapPath, 'utf8'));
    const out = {};
    for (const [k, id] of Object.entries(catalog.keyToId)) {
      if (id === null) {
        out[k] = '';
      } else {
        out[k] = Object.prototype.hasOwnProperty.call(transById, id) ? transById[id] : catalog.keyMap[k].en;
      }
    }
    out.__phrases__ = {};
    for (const [enPhrase, id] of Object.entries(catalog.phraseToId)) {
      out.__phrases__[enPhrase] = Object.prototype.hasOwnProperty.call(transById, id) ? transById[id] : enPhrase;
    }
    const outPath = path.join(LOCALES_DIR, `${code}.json`);
    fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
    results.push({ code, status: 'written', keys: Object.keys(out).length - 1, phrases: Object.keys(out.__phrases__).length });
  }
  return results;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args[0] === '--extract') {
    const outDir = path.resolve(args[1] || path.join(ROOT, '.tmp-i18n'));
    fs.mkdirSync(outDir, { recursive: true });
    const catalog = buildSourceCatalog();
    fs.writeFileSync(path.join(outDir, 'catalog.json'), JSON.stringify(catalog, null, 2), 'utf8');
    const chunkSize = 300;
    const chunksDir = path.join(outDir, 'chunks');
    fs.mkdirSync(chunksDir, { recursive: true });
    let chunkIdx = 0;
    for (let i = 0; i < catalog.uniqueList.length; i += chunkSize) {
      chunkIdx++;
      const slice = catalog.uniqueList.slice(i, i + chunkSize);
      const compact = {};
      for (const item of slice) {
        compact[item.id] = item.en;
      }
      fs.writeFileSync(path.join(chunksDir, `chunk-${String(chunkIdx).padStart(2, '0')}.json`), JSON.stringify(compact, null, 2), 'utf8');
    }
    console.log(JSON.stringify({
      totalKeys: Object.keys(catalog.keyMap).length,
      totalPhrases: Object.keys(catalog.phraseToId).length,
      uniqueEntries: catalog.uniqueList.length,
      chunkCount: chunkIdx,
      outDir
    }, null, 2));
  } else if (args[0] === '--assemble') {
    const workDir = path.resolve(args[1]);
    const res = assembleLocalesFromWorkDir(workDir);
    console.log(JSON.stringify(res, null, 2));
  } else {
    const report = validateAllLocales();
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exit(1);
  }
}

module.exports = {
  PANEL_LANGUAGES,
  EXTRA_LANGUAGES,
  buildSourceCatalog,
  validateAllLocales,
  assembleLocalesFromWorkDir,
  extractPlaceholders
};
