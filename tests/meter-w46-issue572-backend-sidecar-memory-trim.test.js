'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT_DIR = path.resolve(__dirname, '..');
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector.js'));
const meterMain = require(path.join(ROOT_DIR, 'lib', 'meter-main.js'));
const liveI18n = require(path.join(ROOT_DIR, 'lib', 'live-i18n.js'));
const meterStorage = require(path.join(ROOT_DIR, 'lib', 'meter-storage.js'));

function makeIsolatedTempDir(prefix) {
  const baseTmp = os.tmpdir();
  fs.mkdirSync(baseTmp, { recursive: true });
  return fs.mkdtempSync(path.join(baseTmp, prefix));
}

function writeTranscriptFixture(agDir, cid, stepCount = 12) {
  const logDir = path.join(agDir, 'brain', cid, '.system_generated', 'logs');
  const convDir = path.join(agDir, 'conversations');
  fs.mkdirSync(logDir, { recursive: true });
  fs.mkdirSync(convDir, { recursive: true });
  const trPath = path.join(logDir, 'transcript.jsonl');
  const pbPath = path.join(convDir, `${cid}.pb`);
  const baseMs = Date.UTC(2026, 11, 24, 10, 0, 0);
  const lines = [];
  for (let s = 0; s < stepCount; s += 1) {
    const tsIso = new Date(baseMs + s * 1000).toISOString();
    if (s % 2 === 0) {
      lines.push(JSON.stringify({
        step_index: s,
        type: 'USER_INPUT',
        source: 'USER_EXPLICIT',
        created_at: tsIso,
        content: `Prompt ${cid.slice(0, 8)} turn ${s}`
      }));
    } else {
      lines.push(JSON.stringify({
        step_index: s,
        callId: `${cid}-call-${s}`,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: tsIso,
        model: 'gemini-4-neon',
        input_tokens: 1800 + s * 10,
        cache_read_tokens: 12000 + s * 20,
        output_tokens: 240,
        content: `Reply step ${s}`
      }));
    }
  }
  fs.writeFileSync(trPath, `${lines.join('\n')}\n`, 'utf8');
  fs.writeFileSync(pbPath, Buffer.from(`PB-${cid}-${stepCount}`, 'utf8'));
  return { trPath, pbPath, convDir, baseMs };
}

function makeUuidForIndex(idx, groupPrefix = '46000000') {
  return `${groupPrefix}-aaaa-4aaa-8aaa-${String(idx).padStart(12, '0')}`;
}

function writeMinimalI18nAssets(rootDir, extraWord = 'Workspace') {
  const i18nDir = path.join(rootDir, 'i18n');
  fs.mkdirSync(i18nDir, { recursive: true });
  const dictPath = path.join(i18nDir, 'zh-CN.json');
  const runtimePath = path.join(i18nDir, 'i18n-runtime.js');
  const dictObj = {
    exact: {
      Settings: '设置',
      [extraWord]: '工作区',
      MemoryPayload: 'M'.repeat(4096)
    }
  };
  const runtimeCode = [
    '(function () {',
    '  var g = typeof window !== "undefined" ? window : globalThis;',
    '  g.__AGY_I18N_INITIALIZED__ = true;',
    '  g.__AGY_I18N_HOT_UPDATE__ = function (_d, cfg) { if (cfg) g.__AGY_I18N_CONFIG__ = cfg; };',
    '})();'
  ].join('\n');
  fs.writeFileSync(dictPath, JSON.stringify(dictObj), 'utf8');
  fs.writeFileSync(runtimePath, runtimeCode, 'utf8');
  const pastSec = (Date.now() - 5000) / 1000;
  fs.utimesSync(dictPath, pastSec, pastSec);
  fs.utimesSync(runtimePath, pastSec, pastSec);
  return { dictPath, runtimePath };
}

function scanJsOrdinaryComments(rawCode) {
  let code = String(rawCode || '');
  let line = 1;
  if (code.startsWith('#!')) {
    const nlIdx = code.indexOf('\n');
    if (nlIdx === -1) return [];
    code = code.slice(nlIdx + 1);
    line = 2;
  }
  const hits = [];
  const len = code.length;
  const regexPrevKeywords = new Set([
    'return', 'case', 'throw', 'else', 'do', 'in', 'instanceof',
    'typeof', 'void', 'delete', 'new', 'of', 'await', 'yield'
  ]);
  let i = 0;
  let lastTokType = 'punct';
  let lastTokVal = '';
  const tplStack = [];

  const advanceLine = (ch, nextCh) => {
    if (ch === '\r') {
      line += 1;
      return nextCh === '\n' ? 2 : 1;
    }
    if (ch === '\n') {
      line += 1;
      return 1;
    }
    return 0;
  };

  while (i < len) {
    if (tplStack.length > 0 && tplStack[tplStack.length - 1] === 0) {
      while (i < len) {
        const c = code[i];
        if (c === '\\') {
          const step = advanceLine(code[i + 1], code[i + 2]);
          i += step > 0 ? (1 + step) : 2;
          continue;
        }
        if (c === '`') {
          tplStack.pop();
          i += 1;
          lastTokType = 'val';
          lastTokVal = '`';
          break;
        }
        if (c === '$' && code[i + 1] === '{') {
          tplStack[tplStack.length - 1] = 1;
          i += 2;
          lastTokType = 'punct';
          lastTokVal = '${';
          break;
        }
        const nl = advanceLine(c, code[i + 1]);
        if (nl > 0) {
          i += nl;
          continue;
        }
        i += 1;
      }
      continue;
    }

    const ch = code[i];
    const nl = advanceLine(ch, code[i + 1]);
    if (nl > 0) {
      i += nl;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v') {
      i += 1;
      continue;
    }

    if (ch === '\'' || ch === '"') {
      const q = ch;
      i += 1;
      while (i < len) {
        if (code[i] === '\\') {
          const step = advanceLine(code[i + 1], code[i + 2]);
          i += step > 0 ? (1 + step) : 2;
          continue;
        }
        if (code[i] === q) break;
        const step = advanceLine(code[i], code[i + 1]);
        if (step > 0) {
          i += step;
          continue;
        }
        i += 1;
      }
      i += 1;
      lastTokType = 'val';
      lastTokVal = q;
      continue;
    }

    if (ch === '`') {
      tplStack.push(0);
      i += 1;
      continue;
    }

    if (ch === '{' && tplStack.length > 0 && tplStack[tplStack.length - 1] > 0) {
      tplStack[tplStack.length - 1] += 1;
      i += 1;
      lastTokType = 'punct';
      lastTokVal = '{';
      continue;
    }

    if (ch === '}' && tplStack.length > 0 && tplStack[tplStack.length - 1] > 0) {
      tplStack[tplStack.length - 1] -= 1;
      i += 1;
      if (tplStack[tplStack.length - 1] > 0) {
        lastTokType = 'punct';
        lastTokVal = '}';
      }
      continue;
    }

    if (ch === '/' && code[i + 1] === '/') {
      const cLine = line;
      const start = i;
      i += 2;
      while (i < len && code[i] !== '\n' && code[i] !== '\r') i += 1;
      hits.push({ line: cLine, kind: 'line', preview: code.slice(start, i).trim().slice(0, 80) });
      continue;
    }

    if (ch === '/' && code[i + 1] === '*') {
      const cLine = line;
      const start = i;
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        const step = advanceLine(code[i], code[i + 1]);
        if (step > 0) {
          i += step;
          continue;
        }
        i += 1;
      }
      hits.push({ line: cLine, kind: 'block', preview: code.slice(start, Math.min(len, i + 2)).slice(0, 80) });
      i += 2;
      continue;
    }

    if (ch === '/') {
      const canRegex = lastTokType === 'punct'
        ? (lastTokVal !== ')' && lastTokVal !== ']' && lastTokVal !== '++' && lastTokVal !== '--')
        : (lastTokType === 'kw' && regexPrevKeywords.has(lastTokVal));
      if (canRegex) {
        let j = i + 1;
        let inCls = false;
        let valid = false;
        while (j < len && code[j] !== '\n' && code[j] !== '\r') {
          if (code[j] === '\\') { j += 2; continue; }
          if (code[j] === '[') { inCls = true; j += 1; continue; }
          if (code[j] === ']') { inCls = false; j += 1; continue; }
          if (code[j] === '/' && !inCls) {
            j += 1;
            while (j < len && /[a-z]/i.test(code[j])) j += 1;
            valid = true;
            break;
          }
          j += 1;
        }
        if (valid) {
          i = j;
          lastTokType = 'val';
          lastTokVal = 'regex';
          continue;
        }
      }
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/.test(code[i])) i += 1;
      const word = code.slice(start, i);
      lastTokType = regexPrevKeywords.has(word) ? 'kw' : 'val';
      lastTokVal = word;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      i += 1;
      while (i < len && /[0-9A-Za-z_.]/.test(code[i])) i += 1;
      lastTokType = 'val';
      lastTokVal = 'num';
      continue;
    }

    if ((ch === '+' && code[i + 1] === '+') || (ch === '-' && code[i + 1] === '-')) {
      lastTokType = 'punct';
      lastTokVal = code.slice(i, i + 2);
      i += 2;
      continue;
    }

    lastTokType = 'punct';
    lastTokVal = ch;
    i += 1;
  }

  return hits;
}

test('Issue #572 (1): litePerformanceMode 持久化闭环及 sessionTimelineResultCache 12/64 槽位动态切换', async (t) => {
  collector.clearIncrementalReadCachesForTest();
  collector.clearSessionSummaryCacheForTest();

  const root = makeIsolatedTempDir('ag-w46-572-lite-settings-');
  const agDir = path.join(root, 'ag');
  const agCliDir = path.join(root, 'ag-cli');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(agCliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  t.after(() => {
    try { collector.savePluginSettings({ litePerformanceMode: false }, { stateDir }); } catch { }
    collector.clearIncrementalReadCachesForTest();
    collector.clearSessionSummaryCacheForTest();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const initial = collector.getPluginSettings({ stateDir });
  assert.equal(initial.ok, true);
  assert.equal(initial.litePerformanceMode, false);
  assert.equal(initial.uiPreferences.litePerformanceMode, false);
  assert.equal(collector.isCollectorLiteModeActive(), false);
  assert.equal(collector.getSessionSummaryHotCacheStats().timelineCapacity, 64);

  const savedTopOn = collector.savePluginSettings({ litePerformanceMode: true }, { stateDir });
  assert.equal(savedTopOn.ok, true);
  assert.equal(savedTopOn.litePerformanceMode, true);
  assert.equal(savedTopOn.uiPreferences.litePerformanceMode, true);
  assert.equal(collector.isCollectorLiteModeActive(), true);

  const loadedTopOn = collector.getPluginSettings({ stateDir });
  assert.equal(loadedTopOn.litePerformanceMode, true);
  assert.equal(loadedTopOn.uiPreferences.litePerformanceMode, true);
  assert.equal(collector.getSessionSummaryHotCacheStats().timelineCapacity, 12);

  const sessionIds = [];
  for (let i = 1; i <= 20; i += 1) {
    const cid = makeUuidForIndex(i, '46111111');
    sessionIds.push(cid);
    writeTranscriptFixture(agDir, cid, 8);
  }

  const tlOpts = { agDir, agCliDir, stateDir, skipWsl: true, useWorker: false };
  for (const cid of sessionIds) {
    const tl = await collector.collectSessionTimelineAsync(cid, tlOpts);
    assert.equal(tl.cascadeId, cid);
  }
  assert.equal(collector.getRuntimeCacheBoundsStatsForTest().sizes.sessionTimelineResultCache, 12);

  const savedUiOff = collector.savePluginSettings({
    uiPreferences: { litePerformanceMode: false }
  }, { stateDir });
  assert.equal(savedUiOff.ok, true);
  assert.equal(savedUiOff.litePerformanceMode, false);
  assert.equal(savedUiOff.uiPreferences.litePerformanceMode, false);
  assert.equal(collector.isCollectorLiteModeActive(), false);

  const loadedUiOff = collector.getPluginSettings({ stateDir });
  assert.equal(loadedUiOff.litePerformanceMode, false);
  assert.equal(loadedUiOff.uiPreferences.litePerformanceMode, false);
  assert.equal(collector.getSessionSummaryHotCacheStats().timelineCapacity, 64);

  collector.clearSessionSummaryCacheForTest();
  for (const cid of sessionIds) {
    await collector.collectSessionTimelineAsync(cid, tlOpts);
  }
  assert.equal(collector.getRuntimeCacheBoundsStatsForTest().sizes.sessionTimelineResultCache, 20);

  const asyncUiOn = await collector.savePluginSettingsAsync({
    uiPreferences: { litePerformanceMode: true }
  }, { stateDir });
  assert.equal(asyncUiOn.ok, true);
  assert.equal(asyncUiOn.litePerformanceMode, true);
  assert.equal(collector.isCollectorLiteModeActive(), true);
  assert.equal(collector.getRuntimeCacheBoundsStatsForTest().sizes.sessionTimelineResultCache, 12);

  const asyncTopOff = await collector.savePluginSettingsAsync({
    litePerformanceMode: false
  }, { stateDir });
  assert.equal(asyncTopOff.ok, true);
  assert.equal(asyncTopOff.litePerformanceMode, false);
  assert.equal(collector.isCollectorLiteModeActive(), false);
  assert.equal(collector.getSessionSummaryHotCacheStats().timelineCapacity, 64);
});

test('Issue #572 (2): meter-main 对 >256KB 大源码文件短周期瞬态复用并在 trimMeterSourceCache 或超 TTL 后释放回小文件基线', async (t) => {
  meterMain.clearMeterSourceCacheForTest();
  const root = makeIsolatedTempDir('ag-w46-572-meter-source-');
  t.after(() => {
    meterMain.clearMeterSourceCacheForTest();
    fs.rmSync(root, { recursive: true, force: true });
  });

  assert.equal(meterMain.LARGE_METER_SOURCE_CACHE_THRESHOLD_BYTES, 256 * 1024);
  assert.equal(meterMain.LARGE_METER_SOURCE_CACHE_TTL_MS, 12000);

  const smallBaselinePath = path.join(ROOT_DIR, 'lib', 'local-api.js');
  const smallBaselineCode = meterMain.readCachedSourceFile(smallBaselinePath);
  assert.ok(smallBaselineCode.length > 0 && smallBaselineCode.length <= 256 * 1024);
  const preBootSmallStats = meterMain.getMeterSourceCacheStatsForTest();
  assert.equal(preBootSmallStats.entryCount, 1);
  assert.equal(preBootSmallStats.largeEntryCount, 0);
  assert.ok(preBootSmallStats.cachedBytes > 0);

  const src = meterMain.getMeterSource();
  assert.ok(src.length > 256 * 1024);
  const statsAfterBoot = meterMain.getMeterSourceCacheStatsForTest();
  assert.ok(statsAfterBoot.entryCount >= 3);
  assert.ok(statsAfterBoot.largeEntryCount >= 2);
  assert.ok(statsAfterBoot.largeCachedBytes > 256 * 1024);
  assert.equal(statsAfterBoot.hasTrimTimer, true);

  const smallBaselineExpected = preBootSmallStats.cachedBytes;
  assert.equal(statsAfterBoot.cachedBytes - statsAfterBoot.largeCachedBytes, smallBaselineExpected);

  const trimLargeOnly = meterMain.trimMeterSourceCache();
  assert.ok(trimLargeOnly.trimmedEntries >= 2);
  assert.ok(trimLargeOnly.trimmedBytes > 256 * 1024);
  const statsAfterLargeTrim = meterMain.getMeterSourceCacheStatsForTest();
  assert.equal(statsAfterLargeTrim.largeEntryCount, 0);
  assert.equal(statsAfterLargeTrim.largeCachedBytes, 0);
  assert.equal(statsAfterLargeTrim.hasTrimTimer, false);
  assert.equal(statsAfterLargeTrim.cachedBytes, smallBaselineExpected);

  const trimAll = meterMain.trimMeterSourceCache({ includeAll: true });
  assert.ok(trimAll.trimmedEntries >= 1);
  assert.equal(meterMain.getMeterSourceCacheStatsForTest().entryCount, 0);
  assert.equal(meterMain.getMeterSourceCacheStatsForTest().cachedBytes, 0);

  const smallFile = path.join(root, 'small-helper.js');
  const largeFile = path.join(root, 'huge-bundle.js');
  const smallText = 'const smallValue = 42;\n'.repeat(120);
  const largeText = `const hugePayload = "${'X'.repeat(300 * 1024)}";\n`;
  fs.writeFileSync(smallFile, smallText, 'utf8');
  fs.writeFileSync(largeFile, largeText, 'utf8');

  const s1 = meterMain.readCachedSourceFile(smallFile, { ttlMs: 45 });
  assert.equal(s1, smallText);
  const baselineSmallStats = meterMain.getMeterSourceCacheStatsForTest();
  assert.equal(baselineSmallStats.entryCount, 1);
  assert.equal(baselineSmallStats.largeEntryCount, 0);
  assert.equal(baselineSmallStats.hasTrimTimer, false);

  let fsReadsOnLarge = 0;
  const origReadFileSync = fs.readFileSync;
  fs.readFileSync = function patchedRead(targetPath, ...rest) {
    if (path.resolve(String(targetPath)) === path.resolve(largeFile)) {
      fsReadsOnLarge += 1;
    }
    return origReadFileSync.call(this, targetPath, ...rest);
  };
  try {
    const l1 = meterMain.readCachedSourceFile(largeFile, { ttlMs: 45 });
    const l2 = meterMain.readCachedSourceFile(largeFile, { ttlMs: 45 });
    assert.equal(l1, largeText);
    assert.equal(l2, largeText);
    assert.equal(fsReadsOnLarge, 1);

    const midStats = meterMain.getMeterSourceCacheStatsForTest();
    assert.equal(midStats.entryCount, 2);
    assert.equal(midStats.largeEntryCount, 1);
    assert.ok(midStats.cachedBytes > baselineSmallStats.cachedBytes + 256 * 1024);

    await new Promise((resolve) => setTimeout(resolve, 110));

    const expiredStats = meterMain.getMeterSourceCacheStatsForTest();
    assert.equal(expiredStats.largeEntryCount, 0);
    assert.equal(expiredStats.largeCachedBytes, 0);
    assert.equal(expiredStats.hasTrimTimer, false);
    assert.equal(expiredStats.entryCount, 1);
    assert.equal(expiredStats.cachedBytes, baselineSmallStats.cachedBytes);

    const l3 = meterMain.readCachedSourceFile(largeFile, { ttlMs: 45 });
    assert.equal(l3, largeText);
    assert.equal(fsReadsOnLarge, 2);
  } finally {
    fs.readFileSync = origReadFileSync;
  }
});

test('Issue #572 (3): live-i18n 的 trimRuntimeI18nCaches 与空闲定时器自动清空大字符串且后续无缝按需重读磁盘', async (t) => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const root = makeIsolatedTempDir('ag-w46-572-live-i18n-');
  t.after(() => {
    liveI18n.clearRuntimeI18nCacheForTest();
    fs.rmSync(root, { recursive: true, force: true });
  });

  assert.equal(liveI18n.RUNTIME_I18N_IDLE_RELEASE_MS, 30000);
  writeMinimalI18nAssets(root, 'Terminal');
  const chineseConfig = { enabled: true, language: 'zh-CN', brandTitle: 'chinese', shouldInject: true };

  const b1 = liveI18n.buildRuntimeI18nBundle({ rootDir: root, chineseConfig });
  assert.ok(b1 && typeof b1.code === 'string' && b1.code.length > 4096);
  const st1 = liveI18n.getRuntimeI18nCacheStats();
  assert.equal(st1.assetCacheSize, 1);
  assert.equal(st1.bundleCacheSize, 1);
  assert.equal(st1.assetReads, 1);
  assert.equal(st1.bundleMisses, 1);
  assert.equal(st1.bundleHits, 0);
  assert.equal(st1.hasIdleReleaseTimer, true);

  const b2 = liveI18n.buildRuntimeI18nBundle({ rootDir: root, chineseConfig });
  assert.equal(b2, b1);
  const st2 = liveI18n.getRuntimeI18nCacheStats();
  assert.equal(st2.bundleHits, 1);
  assert.equal(st2.assetStatHits, 1);

  const released = liveI18n.trimRuntimeI18nCaches();
  assert.equal(released, 2);
  const stAfterManualTrim = liveI18n.getRuntimeI18nCacheStats();
  assert.equal(stAfterManualTrim.assetCacheSize, 0);
  assert.equal(stAfterManualTrim.bundleCacheSize, 0);
  assert.equal(stAfterManualTrim.hasIdleReleaseTimer, false);
  assert.equal(stAfterManualTrim.assetReads, 1);
  assert.equal(stAfterManualTrim.bundleHits, 1);
  assert.equal(stAfterManualTrim.bundleMisses, 1);

  const b3 = liveI18n.buildRuntimeI18nBundle({
    rootDir: root,
    chineseConfig,
    idleReleaseMs: 45
  });
  assert.equal(b3.buildHash, b1.buildHash);
  assert.equal(b3.code, b1.code);
  const st3 = liveI18n.getRuntimeI18nCacheStats();
  assert.equal(st3.assetCacheSize, 1);
  assert.equal(st3.bundleCacheSize, 1);
  assert.equal(st3.assetReads, 2);
  assert.equal(st3.bundleMisses, 2);
  assert.equal(st3.bundleHits, 1);

  await new Promise((resolve) => setTimeout(resolve, 110));

  const stAfterIdle = liveI18n.getRuntimeI18nCacheStats();
  assert.equal(stAfterIdle.assetCacheSize, 0);
  assert.equal(stAfterIdle.bundleCacheSize, 0);
  assert.equal(stAfterIdle.hasIdleReleaseTimer, false);
  assert.equal(stAfterIdle.assetReads, 2);
  assert.equal(stAfterIdle.bundleMisses, 2);

  const b4 = liveI18n.buildRuntimeI18nBundle({ rootDir: root, chineseConfig });
  assert.equal(b4.buildHash, b1.buildHash);
  const st4 = liveI18n.getRuntimeI18nCacheStats();
  assert.equal(st4.assetCacheSize, 1);
  assert.equal(st4.bundleCacheSize, 1);
  assert.equal(st4.assetReads, 3);
  assert.equal(st4.bundleMisses, 3);
});

test('Issue #572 (4): 收紧重型缓存上限且 trimCollectorIdleMemory 在常规/轻量/激进模式下驱逐陈旧缓存并保护 activeCascadeId', async (t) => {
  collector.clearIncrementalReadCachesForTest();
  collector.clearSessionSummaryCacheForTest();
  collector.transcriptFileCache.clear();

  const root = makeIsolatedTempDir('ag-w46-572-collector-trim-');
  const agDir = path.join(root, 'ag');
  const agCliDir = path.join(root, 'ag-cli');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(agCliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  t.after(() => {
    try { collector.savePluginSettings({ litePerformanceMode: false }, { stateDir }); } catch { }
    collector.clearIncrementalReadCachesForTest();
    collector.clearSessionSummaryCacheForTest();
    collector.transcriptFileCache.clear();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const bounds = collector.getRuntimeCacheBoundsStatsForTest();
  assert.equal(bounds.limits.transcriptFileCache, 96);
  assert.equal(bounds.limits.subagentDbFileMetaCache, 1024);

  const activeCid = makeUuidForIndex(1, '46222222');
  const allCids = [activeCid];
  for (let i = 2; i <= 30; i += 1) {
    allCids.push(makeUuidForIndex(i, '46222222'));
  }

  const fixtures = new Map();
  for (const cid of allCids) {
    fixtures.set(cid, writeTranscriptFixture(agDir, cid, 8));
  }

  const refNow = new Date(Date.UTC(2026, 11, 24, 12, 0, 0));
  const refNowMs = refNow.getTime();
  const coldCallTsMs = refNowMs - 45 * 86400 * 1000;
  const ledgerPath = collector.getPricingLedgerPath(agDir);
  const writeLedgerRes = meterStorage.writeSqliteLedgerAllSync(ledgerPath, {
    version: '1.0.0',
    updatedAt: refNow.toISOString(),
    calls: {
      cold_archive_call_1: {
        callId: 'cold_archive_call_1',
        cascadeId: activeCid,
        source: 'desktop',
        model: 'gemini-4-neon',
        inputTokens: 2000,
        outputTokens: 300,
        totalTokens: 2300,
        date: '2026-11-05',
        timestampMs: coldCallTsMs
      },
      hot_active_call_1: {
        callId: 'hot_active_call_1',
        cascadeId: activeCid,
        source: 'desktop',
        model: 'gemini-4-neon',
        inputTokens: 1200,
        outputTokens: 200,
        totalTokens: 1400,
        date: '2026-12-24',
        timestampMs: refNowMs - 1000
      }
    }
  });
  assert.equal(writeLedgerRes.ok, true);
  const archRes = collector.archiveColdPricingLedger(agDir, { retentionDays: 30, nowMs: refNowMs });
  assert.equal(archRes.ok, true);
  assert.equal(archRes.archivedCount, 1);

  await collector.collectTokenHistoryAsync({
    agDir,
    agCliDir,
    stateDir,
    homeDir: root,
    now: refNow,
    force: true,
    useWorker: false,
    skipWslDiscovery: true
  });
  collector.transcriptFileCache.clear();

  const tlOpts = { agDir, agCliDir, stateDir, skipWsl: true, useWorker: false };
  for (const cid of allCids) {
    const fix = fixtures.get(cid);
    const st = fs.statSync(fix.trPath);
    collector.loadIncrementalTranscriptRecords(fix.trPath, st, collector.transcriptFileCache);
    await collector.collectSessionTimelineAsync(cid, tlOpts);
  }

  const preStats = collector.getRuntimeCacheBoundsStatsForTest();
  assert.equal(preStats.sizes.transcriptFileCache, 30);
  assert.equal(preStats.sizes.sessionTimelineResultCache, 30);
  assert.equal(preStats.sizes.coldArchiveCacheByPath, 1);

  const expiredNowMs = Date.now() + 240000;
  const normalTrim = collector.trimCollectorIdleMemory({
    activeCascadeId: activeCid,
    maxIdleMs: 180000,
    liteMode: false,
    aggressive: false,
    nowMs: expiredNowMs
  });
  assert.equal(normalTrim.beforeSizes.transcriptFileCache, 30);
  assert.equal(normalTrim.beforeSizes.sessionTimelineResultCache, 30);
  assert.equal(normalTrim.beforeSizes.coldArchiveCacheByPath, 1);
  assert.equal(normalTrim.afterSizes.transcriptFileCache, 1);
  assert.equal(normalTrim.afterSizes.transcriptTimelineIncrementalCache, 1);
  assert.equal(normalTrim.afterSizes.coldArchiveCacheByPath, 0);
  assert.equal(normalTrim.afterSizes.sessionTimelineResultCache, 24);
  assert.ok(normalTrim.trimmedEntries >= 29 + 6 + 1);

  const hotStatsBeforeCheck1 = collector.getSessionSummaryHotCacheStats();
  const activeHit1 = await collector.collectSessionTimelineAsync(activeCid, tlOpts);
  assert.equal(activeHit1.cascadeId, activeCid);
  assert.equal(
    collector.getSessionSummaryHotCacheStats().timelineMainThreadCacheHits,
    hotStatsBeforeCheck1.timelineMainThreadCacheHits + 1
  );

  const liteTrim = collector.trimCollectorIdleMemory({
    activeCascadeId: activeCid,
    maxIdleMs: 180000,
    liteMode: true,
    aggressive: false,
    nowMs: expiredNowMs + 1000
  });
  assert.equal(liteTrim.beforeSizes.sessionTimelineResultCache, 24);
  assert.equal(liteTrim.afterSizes.sessionTimelineResultCache, 12);

  await collector.collectTokenHistoryAsync({
    agDir,
    agCliDir,
    stateDir,
    homeDir: root,
    now: refNow,
    force: true,
    useWorker: false,
    skipWslDiscovery: true
  });
  for (let i = 2; i <= 10; i += 1) {
    const cid = allCids[i - 1];
    const fix = fixtures.get(cid);
    collector.loadIncrementalTranscriptRecords(fix.trPath, fs.statSync(fix.trPath), collector.transcriptFileCache);
  }
  assert.ok(collector.transcriptFileCache.size >= 10);
  assert.equal(collector.getRuntimeCacheBoundsStatsForTest().sizes.coldArchiveCacheByPath, 1);

  const freshNowMs = Date.now() + 500;
  const aggressiveTrim = collector.trimCollectorIdleMemory({
    activeCascadeId: activeCid,
    maxIdleMs: 180000,
    aggressive: true,
    nowMs: freshNowMs
  });
  assert.equal(aggressiveTrim.afterSizes.transcriptFileCache, 1);
  assert.equal(aggressiveTrim.afterSizes.transcriptTimelineIncrementalCache, 1);
  assert.equal(aggressiveTrim.afterSizes.coldArchiveCacheByPath, 0);
  assert.equal(aggressiveTrim.afterSizes.sessionTimelineResultCache, 4);

  const hotStatsBeforeCheck2 = collector.getSessionSummaryHotCacheStats();
  const activeHit2 = await collector.collectSessionTimelineAsync(activeCid, tlOpts);
  assert.equal(activeHit2.cascadeId, activeCid);
  assert.equal(
    collector.getSessionSummaryHotCacheStats().timelineMainThreadCacheHits,
    hotStatsBeforeCheck2.timelineMainThreadCacheHits + 1
  );
});

test('Issue #572 (5): sidecars/panel/main.mjs 空闲周期主动清理过期 singleFlightReadCache 并联动释放三大模块缓存', async (t) => {
  const sidecarUrl = pathToFileURL(path.join(ROOT_DIR, 'sidecars', 'panel', 'main.mjs')).href;
  const sidecarMod = await import(sidecarUrl);

  let clockNow = 50000;
  const sf = sidecarMod.createSingleFlightReadCache({
    defaultWindowMs: 350,
    maxEntries: 64,
    now: () => clockNow
  });
  await sf.run('read:/scan:{"id":"conv-1"}', async () => ({ ok: true, huge: 'S'.repeat(16384) }), { ttlMs: 350 });
  await sf.run('read:/token-history:{}', async () => ({ ok: true, huge: 'H'.repeat(16384) }), { ttlMs: 350 });
  await sf.run('read:/session-storage-stats:{}', async () => ({ ok: true, huge: 'D'.repeat(16384) }), { ttlMs: 350 });
  await sf.run('part:quota', async () => ({ ok: true, quota: 99 }), { ttlMs: 60000 });

  const statsLoaded = sf.getStats();
  assert.equal(statsLoaded.cacheSize, 4);
  assert.equal(statsLoaded.executions, 4);

  clockNow += 1000;
  const prunedCount = sf.pruneExpired();
  assert.equal(prunedCount, 3);
  const statsAfterPrune = sf.getStats();
  assert.equal(statsAfterPrune.cacheSize, 1);
  assert.equal(statsAfterPrune.executions, 4);
  assert.equal(statsAfterPrune.prunedExpired, 3);

  let quotaLoaderRuns = 0;
  const quotaHit = await sf.run('part:quota', async () => {
    quotaLoaderRuns += 1;
    return { ok: true, quota: 50 };
  }, { ttlMs: 60000 });
  assert.equal(quotaHit.quota, 99);
  assert.equal(quotaLoaderRuns, 0);

  const root = makeIsolatedTempDir('ag-w46-572-sidecar-maint-');
  const agDir = path.join(root, 'ag');
  const agCliDir = path.join(root, 'ag-cli');
  const stateDir = path.join(root, 'state');
  const i18nRoot = path.join(root, 'i18n-assets');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(agCliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  writeMinimalI18nAssets(i18nRoot, 'Explorer');

  let rt = null;
  t.after(async () => {
    try { if (rt) await rt.shutdown({ disposeWindows: false }); } catch { }
    try { collector.savePluginSettings({ litePerformanceMode: false }, { stateDir }); } catch { }
    meterMain.clearMeterSourceCacheForTest();
    liveI18n.clearRuntimeI18nCacheForTest();
    collector.clearIncrementalReadCachesForTest();
    collector.clearSessionSummaryCacheForTest();
    collector.transcriptFileCache.clear();
    fs.rmSync(root, { recursive: true, force: true });
  });

  collector.savePluginSettings({ litePerformanceMode: true }, { stateDir });

  const activeCid = makeUuidForIndex(1, '46333333');
  const staleCid = makeUuidForIndex(2, '46333333');
  const fixActive = writeTranscriptFixture(agDir, activeCid, 6);
  const fixStale = writeTranscriptFixture(agDir, staleCid, 6);
  const tlOpts = { agDir, agCliDir, stateDir, skipWsl: true, useWorker: false };
  collector.loadIncrementalTranscriptRecords(fixActive.trPath, fs.statSync(fixActive.trPath), collector.transcriptFileCache);
  collector.loadIncrementalTranscriptRecords(fixStale.trPath, fs.statSync(fixStale.trPath), collector.transcriptFileCache);
  await collector.collectSessionTimelineAsync(activeCid, tlOpts);
  await collector.collectSessionTimelineAsync(staleCid, tlOpts);

  liveI18n.buildRuntimeI18nBundle({
    rootDir: i18nRoot,
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'chinese', shouldInject: true }
  });
  meterMain.getMeterSource();

  assert.ok(liveI18n.getRuntimeI18nCacheStats().bundleCacheSize >= 1);
  assert.ok(meterMain.getMeterSourceCacheStatsForTest().largeEntryCount >= 1);

  const mockEmbeddedHost = {
    port: 49888,
    setWindowCount() {},
    registerOrigin() {},
    getLiveInfo: () => ({ port: 49888 }),
    cdpBridgeMgr: { syncPages: async () => {}, closeAll() {} },
    stop: async () => {},
    invokeLocal: async (route, body = {}) => ({
      ok: true,
      route,
      body,
      payloadBlob: 'P'.repeat(8192)
    })
  };

  rt = await sidecarMod.bootNativeSidecarRuntime({
    testMode: true,
    forceStandalone: true,
    standalonePort: 0,
    stateDir,
    readSingleFlightWindowMs: 40,
    embeddedHost: mockEmbeddedHost
  });

  await rt.dispatchPanelApi('/api/invoke', { route: '/scan', body: { id: activeCid } });
  await rt.dispatchPanelApi('/api/invoke', { route: '/token-history', body: {} });
  await rt.dispatchPanelApi('/api/invoke', { route: '/session-storage-stats', body: {} });
  assert.equal(rt.getReadCacheStats().cacheSize, 3);

  const futureNow = Date.now() + 240000;
  const maintRes = rt.runIdleMemoryMaintenance({
    force: true,
    nowMs: futureNow,
    activeCascadeId: activeCid
  });

  assert.equal(maintRes.ok, true);
  assert.equal(maintRes.prunedOnly, false);
  assert.equal(maintRes.liteMode, true);
  assert.equal(maintRes.prunedReadCacheEntries, 3);
  assert.equal(rt.getReadCacheStats().cacheSize, 0);
  assert.equal(liveI18n.getRuntimeI18nCacheStats().bundleCacheSize, 0);
  assert.equal(liveI18n.getRuntimeI18nCacheStats().assetCacheSize, 0);
  assert.equal(meterMain.getMeterSourceCacheStatsForTest().largeEntryCount, 0);
  assert.ok(maintRes.collectorTrim && maintRes.collectorTrim.afterSizes.transcriptFileCache === 1);
});

test('Issue #572 (6): 词法级 0 普通注释硬门禁覆盖本测试整文件与四个改动模块', () => {
  const sampleLine = ['const x = 1; ', '/', '/ trailing'].join('');
  const sampleBlock = ['const y = ', '/', '* block *', '/ 2;'].join('');
  const sampleSafe = 'const u = "http://127.0.0.1:8080/a/*b*/"; const r = /foo\\/bar/g;';
  assert.equal(scanJsOrdinaryComments(sampleLine).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleBlock).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleSafe).length, 0);

  const targetFiles = [
    'lib/meter-main.js',
    'lib/live-i18n.js',
    'lib/meter-collector.js',
    'sidecars/panel/main.mjs',
    'tests/meter-w46-issue572-backend-sidecar-memory-trim.test.js'
  ];

  for (const rel of targetFiles) {
    const abs = path.join(ROOT_DIR, rel);
    const content = fs.readFileSync(abs, 'utf8');
    const comments = scanJsOrdinaryComments(content);
    assert.deepEqual(comments, [], `${rel} must contain 0 ordinary JS comments`);
  }
});
