'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const collector = require('../lib/meter-collector.js');

const ROOT_DIR = path.resolve(__dirname, '..');

function createCountingFs(baseFs = fs) {
  let openCalls = 0;
  let readCalls = 0;
  let readFileCalls = 0;
  let statCalls = 0;
  return {
    get counts() {
      return { openCalls, readCalls, readFileCalls, statCalls };
    },
    reset() {
      openCalls = 0;
      readCalls = 0;
      readFileCalls = 0;
      statCalls = 0;
    },
    statSync(...args) {
      statCalls += 1;
      return baseFs.statSync(...args);
    },
    existsSync(...args) {
      return baseFs.existsSync(...args);
    },
    readdirSync(...args) {
      return baseFs.readdirSync(...args);
    },
    openSync(...args) {
      openCalls += 1;
      return baseFs.openSync(...args);
    },
    readSync(...args) {
      readCalls += 1;
      return baseFs.readSync(...args);
    },
    closeSync(...args) {
      return baseFs.closeSync(...args);
    },
    readFileSync(...args) {
      readFileCalls += 1;
      return baseFs.readFileSync(...args);
    }
  };
}

function makeUserPromptLine(text, extra = {}) {
  return JSON.stringify({
    step_index: 0,
    type: 'USER_INPUT',
    source: 'USER',
    created_at: '2026-12-20T10:00:00.000Z',
    content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>`,
    ...extra
  }) + '\n';
}

test('W11-B 1: 未变更历史会话标题二次解析命中缓存且零重复读盘，规范化等价路径共享同一槽位', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w11b-hit-'));
  t.after(() => {
    collector.clearCollectorTitleCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  collector.clearCollectorTitleCacheForTest();
  const countingFs = createCountingFs();
  const subDir = path.join(tmpDir, 'brain', 'sess-alpha');
  fs.mkdirSync(subDir, { recursive: true });
  const txPath = path.join(subDir, 'transcript.jsonl');
  fs.writeFileSync(txPath, makeUserPromptLine('排查历史会话标题缓存与排行渲染性能'), 'utf8');

  const first = collector.readFirstUserTitleFromTranscriptCached(txPath, countingFs);
  assert.equal(first, '排查历史会话标题缓存与排行渲染性能');
  assert.equal(countingFs.counts.openCalls, 1, '首次解析应仅开盘 1 次');
  assert.equal(countingFs.counts.readCalls, 1, '首次解析应仅读取前 64KB 一次');

  const stats1 = collector.getCollectorTitleCacheStats();
  assert.equal(stats1.size, 1);
  assert.equal(stats1.maxSize, 512);
  assert.equal(stats1.hits, 0);
  assert.equal(stats1.misses, 1);
  assert.equal(stats1.diskReads, 1);

  // 同路径连续解析 5 次 + 含 ".." 的非规范化路径（及 Windows 大小写路径）解析，全部必须零重复读盘
  const denormPath = path.join(subDir, '.', '..', 'sess-alpha', 'transcript.jsonl');
  for (let i = 0; i < 5; i++) {
    assert.equal(collector.readFirstUserTitleFromTranscriptCached(txPath, countingFs), first);
  }
  assert.equal(collector.readFirstUserTitleFromTranscriptCached(denormPath, countingFs), first);
  if (process.platform === 'win32') {
    assert.equal(collector.readFirstUserTitleFromTranscriptCached(txPath.toUpperCase(), countingFs), first);
  }

  assert.equal(countingFs.counts.openCalls, 1, '未变更文件二次及规范化等价路径解析严禁重复开盘');
  assert.equal(countingFs.counts.readCalls, 1, '未变更文件重复解析严禁再次 readSync');
  assert.equal(countingFs.counts.readFileCalls, 0);

  const stats2 = collector.getCollectorTitleCacheStats();
  assert.equal(stats2.size, 1, '规范化等价路径必须归并到同一缓存槽位');
  assert.equal(stats2.hits, process.platform === 'win32' ? 7 : 6);
  assert.equal(stats2.misses, 1);
  assert.equal(stats2.diskReads, 1);
});

test('W11-B 2: 会话文件增长、同尺寸改 mtimeMs 或首轮刚生成标题时立即失效并实时识别新标题', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w11b-inval-'));
  t.after(() => {
    collector.clearCollectorTitleCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  collector.clearCollectorTitleCacheForTest();
  const countingFs = createCountingFs();
  const txPath = path.join(tmpDir, 'evolving-session.jsonl');

  // 阶段 A：首轮刚开始只有系统事件，尚无有效标题 -> 不得将空标题缓存污染
  fs.writeFileSync(
    txPath,
    JSON.stringify({ type: 'SYSTEM_INIT', source: 'SYSTEM_SDK', content: 'Workspace: D:/repo' }) + '\n',
    'utf8'
  );
  const emptyTitle = collector.readFirstUserTitleFromTranscriptCached(txPath, countingFs);
  assert.equal(emptyTitle, '');
  assert.equal(collector.getCollectorTitleCacheStats().size, 0, '空标题不得占槽或污染有效缓存');

  // 阶段 B：首轮用户输入落盘（文件增长）-> 实时识别新标题并入缓存
  fs.appendFileSync(txPath, makeUserPromptLine('首轮生成的新会话标题 A01'), 'utf8');
  const title1 = collector.readFirstUserTitleFromTranscriptCached(txPath, countingFs);
  assert.equal(title1, '首轮生成的新会话标题 A01');
  assert.equal(collector.getCollectorTitleCacheStats().size, 1);

  // 立即二次读取应命中缓存
  assert.equal(collector.readFirstUserTitleFromTranscriptCached(txPath, countingFs), title1);
  const readsAfterHit = countingFs.counts.openCalls;

  // 阶段 C：同字节长度覆盖并推进 mtimeMs（模拟首行标题原地修订）-> 必须立即失效重读
  const revisedLine = makeUserPromptLine('首轮生成的新会话标题 B02');
  const prevLen = fs.statSync(txPath).size;
  const padSize = Math.max(0, prevLen - Buffer.byteLength(revisedLine, 'utf8'));
  fs.writeFileSync(txPath, revisedLine + ' '.repeat(padSize), 'utf8');
  const bumpedSec = Math.floor(Date.now() / 1000) + 12;
  fs.utimesSync(txPath, bumpedSec, bumpedSec);

  const title2 = collector.readFirstUserTitleFromTranscriptCached(txPath, countingFs);
  assert.equal(title2, '首轮生成的新会话标题 B02');
  assert.equal(countingFs.counts.openCalls, readsAfterHit + 1, 'mtimeMs 变化必须立即触发失效重读');
  assert.ok(collector.getCollectorTitleCacheStats().invalidations >= 1);

  // 阶段 D：文件被删除 -> 清理缓存条目并返回空字符串
  fs.unlinkSync(txPath);
  const afterDelete = collector.readFirstUserTitleFromTranscriptCached(txPath, countingFs);
  assert.equal(afterDelete, '');
  assert.equal(collector.getCollectorTitleCacheStats().size, 0, '文件删除后必须清理失效缓存条目');
});

test('W11-B 3: 容量 512 有界 LRU 淘汰验证——热点会话访问晋升不被淘汰，最久未用冷会话精确淘汰', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w11b-lru-'));
  t.after(() => {
    collector.clearCollectorTitleCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  collector.clearCollectorTitleCacheForTest();
  const countingFs = createCountingFs();
  const totalFiles = 520;
  const filePaths = [];

  for (let i = 0; i < totalFiles; i++) {
    const fp = path.join(tmpDir, `sess-${String(i).padStart(4, '0')}.jsonl`);
    fs.writeFileSync(fp, makeUserPromptLine(`历史会话编号 #${i}`), 'utf8');
    filePaths.push(fp);
  }

  // 先装满恰好 512 条（0..511）
  for (let i = 0; i < 512; i++) {
    assert.equal(collector.readFirstUserTitleFromTranscriptCached(filePaths[i], countingFs), `历史会话编号 #${i}`);
  }
  const fullStats = collector.getCollectorTitleCacheStats();
  assert.equal(fullStats.size, 512);
  assert.equal(fullStats.maxSize, 512);
  assert.equal(fullStats.evictions, 0);

  // 访问最早写入的 0 号会话使其晋升为最新热点（此时 1..8 号为最旧冷会话）
  const openBeforePromote = countingFs.counts.openCalls;
  assert.equal(collector.readFirstUserTitleFromTranscriptCached(filePaths[0], countingFs), '历史会话编号 #0');
  assert.equal(countingFs.counts.openCalls, openBeforePromote, '0 号热点会话此时仍在缓存中');

  // 再写入 8 条新会话（512..519），应触发 8 次 LRU 淘汰，淘汰对象为 1..8 号，0 号热点必须保留
  for (let i = 512; i < totalFiles; i++) {
    assert.equal(collector.readFirstUserTitleFromTranscriptCached(filePaths[i], countingFs), `历史会话编号 #${i}`);
  }

  const afterEvictStats = collector.getCollectorTitleCacheStats();
  assert.equal(afterEvictStats.size, 512, '缓存容量必须严格封顶 512');
  assert.equal(afterEvictStats.evictions, 8, '超出 512 上限的 8 条写入必须精确触发 8 次淘汰');

  // 验证 0 号热点仍在缓存中（零读盘命中）
  const openCheckHot = countingFs.counts.openCalls;
  assert.equal(collector.readFirstUserTitleFromTranscriptCached(filePaths[0], countingFs), '历史会话编号 #0');
  assert.equal(countingFs.counts.openCalls, openCheckHot, '经 LRU 晋升的 0 号热点会话不得被淘汰');

  // 验证 1 号最旧冷会话已被淘汰（重新读取需再次开盘）
  const openCheckCold = countingFs.counts.openCalls;
  assert.equal(collector.readFirstUserTitleFromTranscriptCached(filePaths[1], countingFs), '历史会话编号 #1');
  assert.equal(countingFs.counts.openCalls, openCheckCold + 1, '最久未访问的 1 号冷会话应已被淘汰并触发重读');

  // 同步验证运行时边界统计对外暴露一致上限
  const bounds = collector.getRuntimeCacheBoundsStatsForTest();
  assert.equal(bounds.limits.collectorTitleCache, 512);
  assert.equal(bounds.sizes.collectorTitleCache, 512);
});

test('W11-B 4: clearCollectorTitleCacheForTest 彻底重置缓存容量与全部命中/淘汰/读盘统计', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w11b-reset-'));
  t.after(() => {
    collector.clearCollectorTitleCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  collector.clearCollectorTitleCacheForTest();
  const countingFs = createCountingFs();
  const fp = path.join(tmpDir, 'reset-target.jsonl');
  fs.writeFileSync(fp, makeUserPromptLine('待重置验证的历史会话标题'), 'utf8');

  assert.equal(collector.readFirstUserTitleFromTranscriptCached(fp, countingFs), '待重置验证的历史会话标题');
  assert.equal(collector.readFirstUserTitleFromTranscriptCached(fp, countingFs), '待重置验证的历史会话标题');

  const beforeReset = collector.getCollectorTitleCacheStats();
  assert.equal(beforeReset.size, 1);
  assert.equal(beforeReset.hits, 1);
  assert.equal(beforeReset.misses, 1);
  assert.equal(beforeReset.diskReads, 1);

  collector.clearCollectorTitleCacheForTest();
  const afterReset = collector.getCollectorTitleCacheStats();
  assert.deepEqual(afterReset, {
    size: 0,
    maxSize: 512,
    hits: 0,
    misses: 0,
    evictions: 0,
    invalidations: 0,
    diskReads: 0
  });

  // 重置后再次读取必须重新开盘解析并重新计数
  assert.equal(collector.readFirstUserTitleFromTranscriptCached(fp, countingFs), '待重置验证的历史会话标题');
  assert.equal(countingFs.counts.openCalls, 2);
  assert.equal(collector.getCollectorTitleCacheStats().misses, 1);
  assert.equal(collector.getCollectorTitleCacheStats().hits, 0);
});

test('W11-B 5: 大体积历史会话文件仅读取前 64KB 头部提取标题，且支持头部 JSON 元数据标题兜底', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w11b-chunk64k-'));
  t.after(() => {
    collector.clearCollectorTitleCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  collector.clearCollectorTitleCacheForTest();
  let lastReadLen = 0;
  const baseFs = fs;
  const spyFs = {
    statSync: (...a) => baseFs.statSync(...a),
    openSync: (...a) => baseFs.openSync(...a),
    readSync(fd, buf, offset, length, position) {
      lastReadLen = length;
      return baseFs.readSync(fd, buf, offset, length, position);
    },
    closeSync: (...a) => baseFs.closeSync(...a),
    readFileSync() {
      throw new Error('具备 openSync/readSync/closeSync 时严禁全量 readFileSync 大文件');
    }
  };

  // 1. 构造 > 200KB 的历史转录文件，验证仅按 64KB 窗口分片读取
  const bigPath = path.join(tmpDir, 'large-history.jsonl');
  const paddingPayload = JSON.stringify({ type: 'TOOL_RESULT', content: 'A'.repeat(200 * 1024) }) + '\n';
  fs.writeFileSync(bigPath, makeUserPromptLine('超大历史会话前 64KB 快速标题提取') + paddingPayload, 'utf8');

  const bigTitle = collector.readFirstUserTitleFromTranscriptCached(bigPath, spyFs);
  assert.equal(bigTitle, '超大历史会话前 64KB 快速标题提取');
  assert.equal(lastReadLen, 65536, '读取长度必须严格封顶 64KB (65536 字节)');

  // 2. 构造仅含元数据 title 字段（无 USER_INPUT）的历史会话文件，验证消除未命名兜底与缓存命中
  const metaPath = path.join(tmpDir, 'meta-only.jsonl');
  fs.writeFileSync(
    metaPath,
    JSON.stringify({ type: 'SESSION_META', title: '元数据兜底会话标题' }) + '\n',
    'utf8'
  );
  const metaTitle1 = collector.readFirstUserTitleFromTranscriptCached(metaPath, spyFs);
  assert.equal(metaTitle1, '元数据兜底会话标题');
  const hitsBefore = collector.getCollectorTitleCacheStats().hits;
  assert.equal(collector.readFirstUserTitleFromTranscriptCached(metaPath, spyFs), '元数据兜底会话标题');
  assert.equal(collector.getCollectorTitleCacheStats().hits, hitsBefore + 1);
});

test('W11-B 6: 端到端 collectTokenHistoryAsync 多次聚合历史排行零重复读盘，且账号隔离与标题刷新实时生效', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w11b-e2e-'));
  const agDir = path.join(root, '.gemini', 'antigravity');
  const cliDir = path.join(root, '.antigravity');
  const extraBrainRoot = path.join(root, 'extra-brain');
  fs.mkdirSync(path.join(agDir, 'conversations'), { recursive: true });
  fs.mkdirSync(path.join(agDir, 'brain'), { recursive: true });
  fs.mkdirSync(path.join(cliDir, 'conversations'), { recursive: true });
  fs.mkdirSync(extraBrainRoot, { recursive: true });

  t.after(() => {
    collector.clearIncrementalReadCachesForTest();
    collector.clearCollectorTitleCacheForTest();
    fs.rmSync(root, { recursive: true, force: true });
  });

  collector.clearIncrementalReadCachesForTest();
  collector.clearCollectorTitleCacheForTest();

  const cidA = 'aaaaaaaa-1111-4111-8111-000000000001';
  const cidB = 'bbbbbbbb-2222-4222-8222-000000000002';
  const dirA = path.join(extraBrainRoot, cidA, '.system_generated', 'logs');
  const dirB = path.join(extraBrainRoot, cidB, '.system_generated', 'logs');
  fs.mkdirSync(dirA, { recursive: true });
  fs.mkdirSync(dirB, { recursive: true });

  const txA = path.join(dirA, 'transcript.jsonl');
  const txB = path.join(dirB, 'transcript.jsonl');
  fs.writeFileSync(txA, makeUserPromptLine('账号 Alpha 历史架构分析会话'), 'utf8');
  fs.writeFileSync(txB, makeUserPromptLine('账号 Beta 历史性能回归会话'), 'utf8');

  const today = new Date();
  const d0 = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const scopeA = 'acct_1111111111111111';
  const scopeB = 'acct_2222222222222222';
  fs.writeFileSync(
    path.join(agDir, 'pricing_ledger_v1.json'),
    JSON.stringify({
      version: '1.0.0',
      updatedAt: today.toISOString(),
      calls: {
        'call-a': {
          callId: 'call-a',
          cascadeId: cidA,
          source: 'desktop',
          accountScopeKey: scopeA,
          model: 'gemini-3-pro',
          modelLabel: 'Gemini Pro',
          inputTokens: 10000,
          cacheTokens: 20000,
          outputTokens: 2000,
          totalTokens: 32000,
          date: d0,
          timestamp: today.getTime() - 60000,
          isPriced: true,
          costUSD: 0.05
        },
        'call-b': {
          callId: 'call-b',
          cascadeId: cidB,
          source: 'desktop',
          accountScopeKey: scopeB,
          model: 'gemini-3-pro',
          modelLabel: 'Gemini Pro',
          inputTokens: 8000,
          cacheTokens: 12000,
          outputTokens: 1500,
          totalTokens: 21500,
          date: d0,
          timestamp: today.getTime() - 30000,
          isPriced: true,
          costUSD: 0.03
        }
      }
    }, null, 2),
    'utf8'
  );

  // 第 1 次全量采集：从 extraBrainRoot 读取 2 个历史会话标题并缓存
  const hist1 = await collector.collectTokenHistoryAsync({
    agDir,
    agCliDir: cliDir,
    includeWsl: false,
    readOnly: true,
    force: true,
    disableSqlite: true,
    useWorker: false,
    brainDirs: [extraBrainRoot]
  });
  assert.equal(hist1.usageBilling.titles[cidA], '账号 Alpha 历史架构分析会话');
  assert.equal(hist1.usageBilling.titles[cidB], '账号 Beta 历史性能回归会话');
  assert.equal(hist1.usageByAccount[scopeA].totalTokens, 32000);
  assert.equal(hist1.usageByAccount[scopeB].totalTokens, 21500);

  const statsAfterRun1 = collector.getCollectorTitleCacheStats();
  assert.equal(statsAfterRun1.size, 2);
  assert.equal(statsAfterRun1.diskReads, 2);

  // 第 2 次强制重算采集：2 个未变更历史会话标题必须 100% 命中 LRU 缓存，diskReads 零增长
  const hist2 = await collector.collectTokenHistoryAsync({
    agDir,
    agCliDir: cliDir,
    includeWsl: false,
    readOnly: true,
    force: true,
    disableSqlite: true,
    useWorker: false,
    brainDirs: [extraBrainRoot]
  });
  assert.equal(hist2.usageBilling.titles[cidA], '账号 Alpha 历史架构分析会话');
  assert.equal(hist2.usageBilling.titles[cidB], '账号 Beta 历史性能回归会话');
  const statsAfterRun2 = collector.getCollectorTitleCacheStats();
  assert.equal(statsAfterRun2.diskReads, 2, '二次汇总未变更历史会话严禁重复读盘');
  assert.equal(statsAfterRun2.hits, statsAfterRun1.hits + 2);

  // 更新会话 B 标题并推进 mtimeMs，第 3 次采集应仅重读会话 B（+1 次读盘），会话 A 继续零读盘命中
  fs.writeFileSync(txB, makeUserPromptLine('账号 Beta 已刷新最新会话标题'), 'utf8');
  const futureSec = Math.floor(Date.now() / 1000) + 20;
  fs.utimesSync(txB, futureSec, futureSec);

  const hist3 = await collector.collectTokenHistoryAsync({
    agDir,
    agCliDir: cliDir,
    includeWsl: false,
    readOnly: true,
    force: true,
    disableSqlite: true,
    useWorker: false,
    brainDirs: [extraBrainRoot]
  });
  assert.equal(hist3.usageBilling.titles[cidA], '账号 Alpha 历史架构分析会话');
  assert.equal(hist3.usageBilling.titles[cidB], '账号 Beta 已刷新最新会话标题');
  const statsAfterRun3 = collector.getCollectorTitleCacheStats();
  assert.equal(statsAfterRun3.diskReads, 3, '仅变更的会话 B 触发重读，未变更会话 A 保持零读盘命中');
  assert.equal(statsAfterRun3.hits, statsAfterRun2.hits + 1);
  assert.equal(statsAfterRun3.invalidations, 1);
});

test('W11-B 7: 静态门禁——新建单测与 W11-B 标题缓存实现零永久禁用词', () => {
  const forbiddenWordRe = new RegExp(
    '(?:' + ['\u9a7e\u9a76\u8231', 'cock\x70it', '\u5723\u8bde'].join('|') + ')',
    'i'
  );

  // 检查本测试文件全文零永久禁用词
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  assert.doesNotMatch(selfSrc, forbiddenWordRe, '测试文件不得包含任何永久禁用词');

  // 检查 lib/meter-collector.js 中本次 W11-B 涉及的标题缓存与多源解析器源码段零永久禁用词
  const collectorSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-collector.js'), 'utf8');
  const cacheStart = collectorSrc.indexOf('const MAX_COLLECTOR_TITLE_CACHE_ENTRIES');
  const cacheEnd = collectorSrc.indexOf('function discoverProfileSubdirs', cacheStart);
  assert.ok(cacheStart > 0 && cacheEnd > cacheStart, '应定位到 W11-B 标题缓存源码区块');
  assert.doesNotMatch(
    collectorSrc.slice(cacheStart, cacheEnd),
    forbiddenWordRe,
    'W11-B 标题缓存源码区块不得包含任何永久禁用词'
  );

  const resolverStart = collectorSrc.indexOf('const knownBrainTranscriptByCid = new Map();');
  const resolverEnd = collectorSrc.indexOf('const sessionAssignedTotals = new Map();', resolverStart);
  assert.ok(resolverStart > 0 && resolverEnd > resolverStart, '应定位到多源会话标题解析器源码区块');
  assert.doesNotMatch(
    collectorSrc.slice(resolverStart, resolverEnd),
    forbiddenWordRe,
    '多源会话标题解析器源码区块不得包含任何永久禁用词'
  );
});
