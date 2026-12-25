'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const mainPath = path.join(rootDir, 'src', 'renderer', 'main.js');
const mainSrc = fs.readFileSync(mainPath, 'utf8');
const core = require(path.join(rootDir, 'lib', 'meter-core.js'));

function extractFunctionSource(source, funcName) {
  const sig = `function ${funcName}(`;
  const start = source.indexOf(sig);
  assert.notEqual(start, -1, `Expected ${sig} in main.js`);
  const paramOpen = source.indexOf('(', start);
  let paramDepth = 0;
  let paramClose = -1;
  for (let i = paramOpen; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') paramDepth += 1;
    else if (ch === ')') {
      paramDepth -= 1;
      if (paramDepth === 0) {
        paramClose = i;
        break;
      }
    }
  }
  assert.notEqual(paramClose, -1, `Expected closing param paren for ${funcName}`);
  const bodyStart = source.indexOf('{', paramClose);
  assert.notEqual(bodyStart, -1, `Expected body brace for ${funcName}`);
  let depth = 0;
  let inStr = null;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = bodyStart; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (inStr) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed function body for ${funcName}`);
}

function createMockElement(tagName) {
  const attrs = new Map();
  const listeners = new Map();
  const node = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    className: '',
    textContent: '',
    type: '',
    hidden: false,
    children: [],
    parentElement: null,
    style: {},
    setAttribute(k, v) {
      attrs.set(String(k), String(v));
    },
    getAttribute(k) {
      return attrs.has(String(k)) ? attrs.get(String(k)) : null;
    },
    hasAttribute(k) {
      return attrs.has(String(k));
    },
    removeAttribute(k) {
      attrs.delete(String(k));
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    appendChild(child) {
      if (child) {
        child.parentElement = node;
        node.children.push(child);
      }
      return child;
    },
    querySelectorAll(selector) {
      const out = [];
      const attrMatch = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      const classMatch = selector.match(/^\.([a-zA-Z0-9_-]+)$/);
      const walk = (cur) => {
        for (const ch of cur.children) {
          let matched = false;
          if (attrMatch) {
            const [, attrName, expectedVal] = attrMatch;
            matched = expectedVal === undefined
              ? ch.hasAttribute(attrName)
              : ch.getAttribute(attrName) === expectedVal;
          } else if (classMatch) {
            matched = String(ch.className || '').split(/\s+/).includes(classMatch[1]);
          }
          if (matched) out.push(ch);
          walk(ch);
        }
      };
      walk(node);
      return out;
    },
    querySelector(selector) {
      return node.querySelectorAll(selector)[0] || null;
    }
  };
  return node;
}

test('R9-07: computeSessionCacheHitSummarySafe、resolveSessionCacheHitDisplay 与 formatReqCacheHit 统一分母并忽略错误 cacheReadPct', () => {
  const fnCompute = extractFunctionSource(mainSrc, 'computeSessionCacheHitSummarySafe');
  const fnResolveDisplay = extractFunctionSource(mainSrc, 'resolveSessionCacheHitDisplay');
  const fnFormatReq = extractFunctionSource(mainSrc, 'formatReqCacheHit');
  const fnResolveActive = extractFunctionSource(mainSrc, 'resolveActivePaneSessionCalls');

  const runSuite = (withCoreFn) => {
    const sandbox = {
      core: withCoreFn ? core : null,
      computeCacheHitSummary: withCoreFn ? core.computeCacheHitSummary : undefined,
      state: {
        route: 'sess-active',
        sessionCalls: [
          { inputTokens: 200, cacheCreationInputTokens: 300, cacheReadTokens: 500, outputTokens: 100 }
        ]
      },
      discoverVisibleSessionPanes: () => [{ sessionId: 'sess-pane-2', isFocused: true }],
      resolveSessionDataForPane: (sid) => ({
        sessionCalls: sid === 'sess-pane-2'
          ? [{ inputTokens: 100, cacheCreationInputTokens: 100, cacheReadTokens: 800, outputTokens: 50 }]
          : []
      }),
      Math,
      Number,
      Array,
      String
    };
    vm.createContext(sandbox);
    vm.runInContext(`${fnResolveActive}\n${fnCompute}\n${fnResolveDisplay}\n${fnFormatReq}`, sandbox);

    const summary = sandbox.computeSessionCacheHitSummarySafe([
      { inputTokens: 200, cacheCreationInputTokens: 300, cacheReadTokens: 500, outputTokens: 100 }
    ]);
    assert.equal(summary.totalInput, 1000);
    assert.equal(summary.cacheRead, 500);
    assert.equal(summary.cacheHitPct, 50);
    assert.equal(summary.hitRatio, 0.5);

    assert.equal(sandbox.resolveSessionCacheHitDisplay(), '80.0%');
    assert.equal(
      sandbox.resolveSessionCacheHitDisplay([
        { inputTokens: 200, cacheCreationInputTokens: 300, cacheReadTokens: 500 }
      ]),
      '50.0%'
    );

    assert.equal(
      sandbox.formatReqCacheHit({
        inputTokens: 200,
        cacheCreationInputTokens: 300,
        cacheReadTokens: 500,
        cacheReadPct: 99
      }),
      '50%'
    );
    assert.equal(
      sandbox.formatReqCacheHit({
        inputTokens: 100,
        cacheCreationInputTokens: 0,
        cacheReadTokens: 300,
        cacheReadPct: 12
      }),
      '75%'
    );
    assert.equal(
      sandbox.formatReqCacheHit({
        inputTokens: 0,
        cacheCreationInputTokens: 400,
        cacheReadTokens: 0
      }),
      '0%'
    );
    assert.equal(
      sandbox.formatReqCacheHit({
        inputTokens: 0,
        cacheCreationInputTokens: 0,
        cacheReadTokens: 0
      }),
      '—'
    );
  };

  runSuite(true);
  runSuite(false);
});

test('R9-07: 顶栏 sharedSnapshot、溢出菜单、底栏、turnFooter 与 Bento 校验全部统一走 computeSessionCacheHitSummarySafe', () => {
  assert.doesNotMatch(mainSrc, /cacheHitPct:\s*state\.latest\?\.cacheHitPct\s*\?\?\s*null/);
  assert.match(mainSrc, /const topbarCacheSummary = computeSessionCacheHitSummarySafe\(resolveActivePaneSessionCalls\(\)\);[\s\S]{0,1200}cacheHitPct:\s*topbarCacheSummary\?\.cacheHitPct\s*\?\?\s*null/);
  assert.match(mainSrc, /oCacheInline\.textContent = resolveSessionCacheHitDisplay\(primaryData\.sessionCalls\);/);
  assert.match(mainSrc, /oCache\.textContent = resolveSessionCacheHitDisplay\(resolveActivePaneSessionCalls\(\)\);/);
  assert.match(mainSrc, /const bentoCacheSummary = activeCall \? computeSessionCacheHitSummarySafe\(\[activeCall\]\) : null;\s*const cacheTotalCheck = bentoCacheSummary \? bentoCacheSummary\.totalInput : 0;/);
  assert.match(mainSrc, /const activeCalls = isTurnAggregate \? turnCalls : \[lastCall\];\s*const cs = computeSessionCacheHitSummarySafe\(activeCalls\);/);
});

test('R9-07: 分屏后台同步在 totalInput > 0 时直接使用 totalInput，不重复叠加 cacheReadTokens', () => {
  assert.doesNotMatch(
    mainSrc,
    /const used = Number\(lastC\?\.totalInput \?\? lastC\?\.inputTokens \?\? 0\) \+ Number\(lastC\?\.cacheReadTokens/
  );
  const bgSyncMatch = mainSrc.match(
    /const rawTotalInput = Number\(lastC\?\.totalInput\);\s*const used = Number\.isFinite\(rawTotalInput\) && rawTotalInput > 0[\s\S]*?;/
  );
  assert.ok(bgSyncMatch, 'Expected fixed used calculation in syncBackgroundSplitPaneSessions');

  const calcUsed = new Function('lastC', `${bgSyncMatch[0]} return used;`);
  assert.equal(
    calcUsed({ totalInput: 12000, inputTokens: 2000, cacheCreationInputTokens: 1000, cacheReadTokens: 9000 }),
    12000
  );
  assert.equal(
    calcUsed({ totalInput: 0, inputTokens: 1500, cacheCreationInputTokens: 500, cacheReadTokens: 3000 }),
    5000
  );
  assert.equal(
    calcUsed({ inputTokens: 1000, cacheReadTokens: 4000 }),
    5000
  );
});

test('R9-07: createPaneCloneStatusBar 补齐 tokens 与 quota 胶囊及分隔符 DOM 结构', () => {
  const fnClone = extractFunctionSource(mainSrc, 'createPaneCloneStatusBar');
  const sandbox = {
    document: {
      createElement: (tag) => createMockElement(tag),
      createElementNS: (_ns, tag) => createMockElement(tag)
    },
    t: (k) => k,
    markPluginOwnedNode: () => {},
    selectConversationScopeView: () => {},
    toggleCsbDailyCardForAnchor: () => {},
    closeAllCsbMiniCards: () => {},
    toggleQuotaFloatingWindow: () => {},
    openRequestsLivePanel: () => {},
    switchContextTab: () => {},
    showPanel: () => {},
    openContextSessionPanel: () => {},
    requestCsbMiniCardHoverOpen: () => {},
    handleCsbMiniCardHoverLeave: () => {},
    previewCsbDailyCardForAnchor: () => {},
    leaveCsbDailyCardPreview: () => {},
    state: { radialMenuOpen: false, radialClosing: false },
    Object
  };
  vm.createContext(sandbox);
  vm.runInContext(fnClone, sandbox);

  const bar = sandbox.createPaneCloneStatusBar('pane-2', 'sess-2');
  const groups = bar.querySelectorAll('[data-csb-group]').map((n) => n.getAttribute('data-csb-group'));
  assert.deepEqual(groups, ['status', 'speed', 'tokens', 'context', 'quota', 'daily']);

  const tokensGroup = bar.querySelector('[data-csb-group="tokens"]');
  const tokensText = bar.querySelector('[data-csb-role="tokens-text"]');
  const quotaGroup = bar.querySelector('[data-csb-group="quota"]');
  const quotaText = bar.querySelector('[data-csb-role="quota-text"]');
  const quotaSep = bar.querySelector('[data-csb-role="quota-sep"]');
  const seps = bar.querySelectorAll('.csb-sep');

  assert.ok(tokensGroup);
  assert.ok(tokensText);
  assert.ok(quotaGroup);
  assert.equal(quotaGroup.hidden, true);
  assert.ok(quotaText);
  assert.ok(quotaSep);
  assert.equal(quotaSep.hidden, true);
  assert.equal(seps.length, 4);
});

test('R9-08: 顶层 dispose() 清理 compactFullOverlay 与样式，紧凑模式切换入口清理 pageDock 内联样式', () => {
  const disposeIdx = mainSrc.indexOf('    dispose() {');
  assert.notEqual(disposeIdx, -1, 'Expected top-level dispose()');
  const disposeSlice = mainSrc.slice(disposeIdx, disposeIdx + 4500);
  assert.match(disposeSlice, /closeCompactFullPanelOverlay\(\)/);
  assert.match(disposeSlice, /compactFullOverlayCloseBar\?\.remove\?\.\(\)/);
  assert.match(disposeSlice, /document\.getElementById\(COMPACT_FULL_OVERLAY_STYLE_ID\)\?\.remove\?\.\(\)/);

  const switchFn = extractFunctionSource(mainSrc, 'switchToCompactModeAndReveal');
  assert.match(switchFn, /cleanupPageDockHostInlineStyles\(\)/);

  const setModeFn = extractFunctionSource(mainSrc, 'setDisplayMode');
  const compactBranchIdx = setModeFn.indexOf("if (next === 'compact')");
  assert.notEqual(compactBranchIdx, -1);
  const compactEntry = setModeFn.slice(compactBranchIdx, compactBranchIdx + 360);
  assert.match(compactEntry, /cleanupPageDockHostInlineStyles\(\)/);
});

test('R9-08: ensureHostWorkspaceStyles 补齐宿主最大化浮动输入框防线，且 sidePanelMaxMutated 与 dockMode 切换联动 syncNavCapsuleGeometry', () => {
  const wsStyleFn = extractFunctionSource(mainSrc, 'ensureHostWorkspaceStyles');
  const visibility = extractFunctionSource(mainSrc, 'syncRadialOrbVisibility');
  const cleanup = extractFunctionSource(mainSrc, 'cleanupHostWorkspaceArtifacts');
  assert.ok(cleanup.includes("removeAttribute?.('data-ag-cm-page-dock')"));
  assert.ok(visibility.includes("setAttrIfChanged(document?.documentElement, 'data-ag-cm-page-dock', pageDockFullVisible ? 'true' : 'false')"));
  assert.match(wsStyleFn, /html\[data-ag-cm-page-dock="true"\]\s*\[data-testid="aux-pane-floating-composer-host"\]/);
  assert.match(wsStyleFn, /html\[data-ag-cm-page-dock="true"\]\s*\.agy-floating-composer-host/);
  assert.match(wsStyleFn, /html\[data-ag-cm-page-dock="true"\]\s*\[data-testid="aux-pane-floating-composer"\]/);
  assert.match(wsStyleFn, /html\[data-ag-cm-aux-tab-active="true"\]\s*\[data-testid="aux-pane-floating-composer-host"\]/);
  assert.match(wsStyleFn, /html\[data-ag-cm-aux-tab-active="true"\]\s*\.agy-floating-composer-host/);
  assert.match(wsStyleFn, /html\[data-ag-cm-aux-tab-active="true"\]\s*\[data-testid="aux-pane-floating-composer"\]/);

  const maxIdx = mainSrc.indexOf('if (sidePanelMaxMutated)');
  assert.notEqual(maxIdx, -1);
  const maxBlock = mainSrc.slice(maxIdx, maxIdx + 650);
  assert.match(maxBlock, /cmdPaletteNavUiCtrl\?\.syncNavCapsuleGeometry\?\.\(\)/);

  for (const fnName of ['setPanelDockMode', 'setTopbarMode', 'setDisplayMode', 'closeCompactFullPanelOverlay', 'toggleCompactFullPanelOverlay']) {
    const fnBody = extractFunctionSource(mainSrc, fnName);
    assert.match(fnBody, /cmdPaletteNavUiCtrl\?\.syncNavCapsuleGeometry\?\.\(\)/, `Expected ${fnName} to sync nav capsule geometry`);
  }
});

test('R9-08: 渲染 #pane-ctx-settings 时安全调用 globalThis.AGContextSettingsUI?.syncSettingVersionBadges', () => {
  const helperSrc = extractFunctionSource(mainSrc, 'syncEmbeddedSettingsVersionBadges');
  const applyVisSrc = extractFunctionSource(mainSrc, 'applyContextViewVisibility');
  const openSettingsSrc = extractFunctionSource(mainSrc, 'openContextSettings');
  assert.match(applyVisSrc, /syncEmbeddedSettingsVersionBadges\(\)/);
  assert.match(openSettingsSrc, /syncEmbeddedSettingsVersionBadges\(\)/);

  const calls = [];
  const paneNode = createMockElement('div');
  const sandbox = {
    paneSettings: paneNode,
    currentPanelLanguage: 'en',
    globalThis: {
      AGContextSettingsUI: {
        syncSettingVersionBadges(root, lang) {
          calls.push({ root, lang });
        }
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(helperSrc, sandbox);
  sandbox.syncEmbeddedSettingsVersionBadges();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].root, paneNode);
  assert.equal(calls[0].lang, 'en');

  sandbox.globalThis.AGContextSettingsUI = undefined;
  assert.doesNotThrow(() => sandbox.syncEmbeddedSettingsVersionBadges());
});

test('R9-08: mountRsiProductivitySuite 独立清理闭包安全回收 4 个 document 监听器与全部定时器', () => {
  const rsiIdx = mainSrc.indexOf('let disposeRsiNavSuiteResources = null;');
  assert.notEqual(rsiIdx, -1, 'Expected standalone disposeRsiNavSuiteResources closure holder');
  const rsiSlice = mainSrc.slice(rsiIdx, rsiIdx + 24000);
  assert.match(rsiSlice, /const disposeRsiProductivitySuite = \(\) => \{\s*try \{ disposeRsiNavSuiteResources\?\.\(\); \} catch \{ \}\s*disposeRsiNavSuiteResources = null;/);
  assert.match(rsiSlice, /const cleanupNavSuiteResources = \(\) => \{/);
  assert.match(rsiSlice, /document\.removeEventListener\('wheel', clearNavAnchorOnManualInput\)/);
  assert.match(rsiSlice, /document\.removeEventListener\('touchmove', clearNavAnchorOnManualInput\)/);
  assert.match(rsiSlice, /document\.removeEventListener\('pointerdown', clearNavAnchorOnManualInput\)/);
  assert.match(rsiSlice, /document\.removeEventListener\('keydown', clearNavAnchorOnManualInput\)/);
  assert.match(rsiSlice, /if \(navFlashTimer\) \{ clearTimeout\(navFlashTimer\); navFlashTimer = null; \}/);
  assert.match(rsiSlice, /if \(navLoadOlderTimer\) \{ clearTimeout\(navLoadOlderTimer\); navLoadOlderTimer = null; \}/);
  assert.match(rsiSlice, /if \(navCrossSessionScrollTimer\) \{ clearTimeout\(navCrossSessionScrollTimer\); navCrossSessionScrollTimer = null; \}/);
  assert.match(rsiSlice, /disposeRsiNavSuiteResources = cleanupNavSuiteResources;/);
});

test('R9-08: applyPanelLanguage 按 nextLang:: 前缀清理 PANEL_LOCALIZED_DICT_CACHE 全部复合键', () => {
  const applyLangSrc = extractFunctionSource(mainSrc, 'applyPanelLanguage');
  assert.doesNotMatch(applyLangSrc, /PANEL_LOCALIZED_DICT_CACHE\.delete\(nextLang\);/);
  const prefixCleanMatch = applyLangSrc.match(
    /const nextLangCachePrefix = `\$\{nextLang\}::`;\s*for \(const dictCacheKey of Array\.from\(PANEL_LOCALIZED_DICT_CACHE\.keys\(\)\)\) \{\s*if \([\s\S]*?\)\s*\{\s*PANEL_LOCALIZED_DICT_CACHE\.delete\(dictCacheKey\);\s*\}\s*\}/
  );
  assert.ok(prefixCleanMatch, 'Expected prefix-based PANEL_LOCALIZED_DICT_CACHE eviction loop');

  const cache = new Map([
    ['ja::hostSettings', { a: 1 }],
    ['ja::panel', { b: 2 }],
    ['ja', { c: 3 }],
    ['ko::hostSettings', { d: 4 }],
    ['ja-JP::panel', { e: 5 }]
  ]);
  const runEvict = new Function('PANEL_LOCALIZED_DICT_CACHE', 'nextLang', prefixCleanMatch[0]);
  runEvict(cache, 'ja');

  assert.equal(cache.has('ja::hostSettings'), false);
  assert.equal(cache.has('ja::panel'), false);
  assert.equal(cache.has('ja'), false);
  assert.equal(cache.has('ko::hostSettings'), true);
  assert.equal(cache.has('ja-JP::panel'), true);
});
