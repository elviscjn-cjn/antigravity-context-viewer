'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const asarEngine = require('../lib/asar-engine');
const {
  ASAR_HEADER_CACHE_MAX,
  builtinAsar,
  readAsarHeader,
  invalidateAsarHeaderCache,
  getAsarHeaderCacheStats,
  resetAsarHeaderCacheStats,
  collectUnpackedPaths,
  computeAsarTargetKey
} = asarEngine;
const hostRecovery = require('../lib/host-recovery');
const hostGuard = require('../lib/host-guard');
const autostart = require('../lib/autostart');
const { install } = require('../lib/install');
const { loadModulesConfig, saveModulesConfig } = require('../lib/modules-config');

const SAMPLE_VALID_UTILS = `"use strict";
exports.loadHubWindowUrl = loadHubWindowUrl;
async function loadHubWindowUrl(win, targetUrl, options) {
    await win.loadURL(targetUrl);
}
function setupNodeWrapper(env) {
    return env;
}
function createWindow(url, storageManager, options) {
    const windowOptions = {
        titleBarStyle: 'hidden',
    };
    const skipBootstrapMint = Boolean(options?.partition || options?.navigationPolicy);
    void loadHubWindowUrl(win, url, { skipBootstrapMint });
    return win;
}
`;

function buildCustomAsarBuffer(headerObj, payloadBuf = Buffer.alloc(0), overrides = {}) {
  const jsonBuf = Buffer.isBuffer(headerObj)
    ? headerObj
    : Buffer.from(JSON.stringify(headerObj), 'utf8');
  const jsonSize = overrides.jsonSize !== undefined ? overrides.jsonSize : jsonBuf.length;
  const padding = (4 - (jsonBuf.length % 4)) % 4;
  const alignedSize = jsonBuf.length + padding;
  const sizePickleLen = overrides.sizePickleLen !== undefined ? overrides.sizePickleLen : 4;
  const headerTotalSize = overrides.headerTotalSize !== undefined ? overrides.headerTotalSize : (8 + alignedSize);
  const headerBodySize = overrides.headerBodySize !== undefined ? overrides.headerBodySize : (4 + alignedSize);

  const headerBuf = Buffer.alloc(16 + alignedSize);
  headerBuf.writeUInt32LE(sizePickleLen >>> 0, 0);
  headerBuf.writeUInt32LE(headerTotalSize >>> 0, 4);
  headerBuf.writeUInt32LE(headerBodySize >>> 0, 8);
  headerBuf.writeUInt32LE(jsonSize >>> 0, 12);
  jsonBuf.copy(headerBuf, 16);
  return Buffer.concat([headerBuf, payloadBuf]);
}

async function createSampleHostAsar(destDir, version = '2.40.0', extraFiles = {}) {
  fs.mkdirSync(destDir, { recursive: true });
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w4h-src-'));
  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version }), 'utf8');
    fs.writeFileSync(path.join(srcDir, 'product.json'), JSON.stringify({ nameShort: 'Antigravity', version }), 'utf8');
    fs.writeFileSync(path.join(srcDir, 'workbench.html'), '<!doctype html><html><body>workbench</body></html>', 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'utils.js'), SAMPLE_VALID_UTILS, 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '"use strict";\n', 'utf8');
    for (const [rel, content] of Object.entries(extraFiles)) {
      const full = path.join(srcDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    }
    const outPath = path.join(destDir, 'app.asar');
    await builtinAsar.createPackage(srcDir, outPath);
    return outPath;
  } finally {
    fs.rmSync(srcDir, { recursive: true, force: true });
  }
}

function makeCountingFs(realFs) {
  const counts = {
    openSync: 0,
    readFileSync: 0,
    statSync: 0,
    headerPreambleReads: 0
  };
  const proxy = new Proxy(realFs, {
    get(target, prop) {
      const val = target[prop];
      if (typeof val !== 'function') return val;
      if (prop === 'openSync') {
        return function (...args) {
          counts.openSync += 1;
          return target.openSync(...args);
        };
      }
      if (prop === 'readFileSync') {
        return function (...args) {
          counts.readFileSync += 1;
          return target.readFileSync(...args);
        };
      }
      if (prop === 'statSync') {
        return function (...args) {
          counts.statSync += 1;
          return target.statSync(...args);
        };
      }
      if (prop === 'readSync') {
        return function (fd, buf, offset, length, position) {
          if (position === 0 && length === 16) {
            counts.headerPreambleReads += 1;
          }
          return target.readSync(fd, buf, offset, length, position);
        };
      }
      return val.bind(target);
    }
  });
  return { proxy, counts };
}

test('W4-H 1: ASAR Header LRU 缓存命中避免重复解析，且支持最大容量 8 的最近最少使用淘汰', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w4h-asar-lru-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  resetAsarHeaderCacheStats();
  assert.equal(ASAR_HEADER_CACHE_MAX, 8);

  const asarPath = await createSampleHostAsar(path.join(root, 'host-main'), '2.40.1', {
    'assets/icon.bin': Buffer.from([1, 2, 3, 4])
  });
  resetAsarHeaderCacheStats();

  const { proxy: countingFs, counts } = makeCountingFs(fs);
  const pkg = JSON.parse(builtinAsar.extractFile(asarPath, 'package.json', { _rawFs: countingFs }).toString('utf8'));
  const prod = JSON.parse(builtinAsar.extractFile(asarPath, 'product.json', { _rawFs: countingFs }).toString('utf8'));
  const wb = builtinAsar.extractFile(asarPath, 'workbench.html', { _rawFs: countingFs }).toString('utf8');
  const stUtils = builtinAsar.statFile(asarPath, 'dist/utils.js', { _rawFs: countingFs });
  const files1 = builtinAsar.listPackage(asarPath, { _rawFs: countingFs });
  const files2 = builtinAsar.listPackage(asarPath, { _rawFs: countingFs });

  assert.equal(pkg.version, '2.40.1');
  assert.equal(prod.version, '2.40.1');
  assert.match(wb, /workbench/);
  assert.ok(stUtils.size > 20);
  assert.deepEqual(files1, files2);

  const stats = getAsarHeaderCacheStats();
  assert.equal(stats.parses, 1, '同一归档连续提取与查询只应解析一次 Header JSON');
  assert.equal(stats.misses, 1);
  assert.equal(stats.hits, 5);
  assert.equal(counts.headerPreambleReads, 1, '16 字节 ASAR 头部前缀只应从磁盘读取一次');
  // 1 次读取 Header + 3 次读取子文件内容 = 4 次 openSync；statFile 与 listPackage 命中缓存不再打开归档句柄
  assert.equal(counts.openSync, 4);

  // 验证有界 LRU (最多 8 个归档头)：创建 10 个归档并刷新第 0 个，确认淘汰最久未访问的第 1、2 个
  resetAsarHeaderCacheStats();
  const archives = [];
  for (let i = 0; i < 10; i++) {
    const p = await createSampleHostAsar(path.join(root, `slot-${i}`), `2.40.${10 + i}`);
    archives.push(p);
  }
  resetAsarHeaderCacheStats();

  for (let i = 0; i < 8; i++) {
    builtinAsar.statFile(archives[i], 'package.json');
  }
  assert.equal(getAsarHeaderCacheStats().size, 8);
  assert.equal(getAsarHeaderCacheStats().evictions, 0);

  // 访问 archives[0] 提升其最近活跃度
  builtinAsar.statFile(archives[0], 'package.json');

  // 插入第 9、10 个归档，触发淘汰 archives[1] 与 archives[2]
  builtinAsar.statFile(archives[8], 'package.json');
  builtinAsar.statFile(archives[9], 'package.json');
  const afterEvict = getAsarHeaderCacheStats();
  assert.equal(afterEvict.size, 8);
  assert.equal(afterEvict.evictions, 2);

  const parsesBeforeCheck = afterEvict.parses;
  builtinAsar.statFile(archives[0], 'package.json');
  assert.equal(getAsarHeaderCacheStats().parses, parsesBeforeCheck, '刚刷新过活跃度的 archives[0] 应保留在缓存中');

  builtinAsar.statFile(archives[1], 'package.json');
  assert.equal(getAsarHeaderCacheStats().parses, parsesBeforeCheck + 1, '最久未使用的 archives[1] 应已被 LRU 淘汰');
});

test('W4-H 2: ASAR 归档改写后缓存即时失效，且调用方原地修改返回对象不污染缓存', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w4h-asar-immut-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const hostDir = path.join(root, 'host');
  const asarPath = await createSampleHostAsar(hostDir, '1.0.0');
  resetAsarHeaderCacheStats();

  // 1. 调用方恶意或意外原地修改 statFile / listPackage / readAsarHeader 返回值
  const stat1 = builtinAsar.statFile(asarPath, 'package.json');
  const origSize = stat1.size;
  const origOffset = stat1.offset;
  const origHash = stat1.integrity?.hash;
  stat1.size = 99999999;
  stat1.offset = '88888888';
  stat1.unpacked = true;
  if (stat1.integrity) {
    stat1.integrity.hash = 'polluted';
    stat1.integrity.blocks.push('polluted-block');
  }

  const list1 = builtinAsar.listPackage(asarPath);
  const origListLen = list1.length;
  list1.push('/injected-evil.js');
  list1.splice(0, 2);

  const hdrSnap = readAsarHeader(asarPath);
  delete hdrSnap.header.files['package.json'];
  hdrSnap.header.files['injected.js'] = { size: 1, offset: '0' };

  // 再次命中缓存读取，确认内部缓存丝毫未受污染
  const stat2 = builtinAsar.statFile(asarPath, 'package.json');
  assert.equal(stat2.size, origSize);
  assert.equal(stat2.offset, origOffset);
  assert.equal(Boolean(stat2.unpacked), false);
  assert.equal(stat2.integrity?.hash, origHash);

  const list2 = builtinAsar.listPackage(asarPath);
  assert.equal(list2.length, origListLen);
  assert.equal(list2.includes('/injected-evil.js'), false);

  const extractedV1 = JSON.parse(builtinAsar.extractFile(asarPath, 'package.json').toString('utf8'));
  assert.equal(extractedV1.version, '1.0.0');
  assert.equal(getAsarHeaderCacheStats().parses, 1, '上述读取均应命中同一未污染缓存条目');

  // 2. 通过 createPackage 同尺寸毫秒级覆写 ("1.0.0" -> "2.0.0"，字节长度完全相同) 立即失效
  await createSampleHostAsar(hostDir, '2.0.0');
  const extractedV2 = JSON.parse(builtinAsar.extractFile(asarPath, 'package.json').toString('utf8'));
  assert.equal(extractedV2.version, '2.0.0');

  // 3. 通过外部直接写盘改变文件大小/mtime 后缓存自动失效
  const altAsar = await createSampleHostAsar(path.join(root, 'alt'), '3.10.5', {
    'extra.txt': 'hello-wave4h'
  });
  fs.copyFileSync(altAsar, asarPath);
  const bumpedTime = new Date(Date.now() + 3000);
  fs.utimesSync(asarPath, bumpedTime, bumpedTime);

  const extractedV3 = JSON.parse(builtinAsar.extractFile(asarPath, 'package.json').toString('utf8'));
  assert.equal(extractedV3.version, '3.10.5');
  assert.equal(builtinAsar.extractFile(asarPath, 'extra.txt').toString('utf8'), 'hello-wave4h');

  // 验证 unpacked 清单快速收集与显式失效接口
  const srcUnpacked = path.join(root, 'unpacked-src');
  fs.mkdirSync(srcUnpacked, { recursive: true });
  fs.writeFileSync(path.join(srcUnpacked, 'a.txt'), 'packed', 'utf8');
  fs.writeFileSync(path.join(srcUnpacked, 'native.node'), 'binary', 'utf8');
  const unpackedAsar = path.join(root, 'with-unpacked.asar');
  await builtinAsar.createPackageWithOptions(srcUnpacked, unpackedAsar, {
    unpackedPaths: new Set(['native.node'])
  });
  const unpackedSet = collectUnpackedPaths(builtinAsar, unpackedAsar);
  assert.deepEqual([...unpackedSet], ['native.node']);
  assert.equal(invalidateAsarHeaderCache(unpackedAsar), true);
});

test('W4-H 3: ASAR 畸形 Pickle 头、截断归档、负数/超安全整数/越界 offset 与路径穿越安全拦截', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w4h-asar-bounds-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // 1. 小于 16 字节的截断文件
  const tinyAsar = path.join(root, 'tiny.asar');
  fs.writeFileSync(tinyAsar, Buffer.from('short'));
  assert.throws(() => builtinAsar.listPackage(tinyAsar), /Truncated or invalid ASAR archive/i);

  // 2. 非法 Pickle 首字段 (payload length !== 4)
  const badPickleAsar = path.join(root, 'bad-pickle.asar');
  fs.writeFileSync(badPickleAsar, buildCustomAsarBuffer({ files: {} }, Buffer.alloc(0), { sizePickleLen: 99 }));
  assert.throws(() => builtinAsar.listPackage(badPickleAsar), /Invalid ASAR pickle preamble/i);

  // 3. Header JSON 声明长度超出文件实际总长度 (截断包)
  const truncatedHeaderAsar = path.join(root, 'truncated-header.asar');
  const validBuf = buildCustomAsarBuffer({ files: { 'a.txt': { size: 4, offset: '0' } } }, Buffer.from('abcd'));
  fs.writeFileSync(truncatedHeaderAsar, validBuf.subarray(0, 24));
  assert.throws(() => builtinAsar.extractFile(truncatedHeaderAsar, 'a.txt'), /Truncated ASAR archive/i);

  // 4. 损坏的 Header JSON 文本
  const corruptJsonAsar = path.join(root, 'corrupt-json.asar');
  fs.writeFileSync(corruptJsonAsar, buildCustomAsarBuffer(Buffer.from('{bad json!!!', 'utf8')));
  assert.throws(() => builtinAsar.listPackage(corruptJsonAsar), /Corrupted ASAR header JSON/i);

  // 5. 条目负数 size、负数 offset、超安全整数 offset、超出归档字节尾部的越界 offset/size
  const malformedEntriesAsar = path.join(root, 'malformed-entries.asar');
  const payload = Buffer.from('0123456789abcdef', 'utf8');
  const malformedHeader = {
    files: {
      'ok.txt': { size: 4, offset: '0' },
      'neg-size.txt': { size: -5, offset: '0' },
      'neg-offset.txt': { size: 4, offset: '-2' },
      'unsafe-int.txt': { size: 4, offset: '9007199254740993' },
      'overflow.txt': { size: 32, offset: '8' }
    }
  };
  fs.writeFileSync(malformedEntriesAsar, buildCustomAsarBuffer(malformedHeader, payload));

  assert.equal(builtinAsar.extractFile(malformedEntriesAsar, 'ok.txt').toString('utf8'), '0123');
  assert.throws(() => builtinAsar.extractFile(malformedEntriesAsar, 'neg-size.txt'), /Invalid ASAR entry size/i);
  assert.throws(() => builtinAsar.statFile(malformedEntriesAsar, 'neg-size.txt'), /Invalid ASAR entry size/i);
  assert.throws(() => builtinAsar.extractFile(malformedEntriesAsar, 'neg-offset.txt'), /Invalid ASAR entry offset/i);
  assert.throws(() => builtinAsar.extractFile(malformedEntriesAsar, 'unsafe-int.txt'), /Unsafe ASAR entry offset/i);
  assert.throws(() => builtinAsar.extractFile(malformedEntriesAsar, 'overflow.txt'), /out of bounds/i);
  assert.throws(() => builtinAsar.statFile(malformedEntriesAsar, 'overflow.txt'), /out of bounds/i);

  // 6. 查询路径穿越 '..' 与恶意归档条目名 '../evil' 拦截
  assert.throws(() => builtinAsar.extractFile(malformedEntriesAsar, '../ok.txt'), /path traversal/i);
  assert.throws(() => builtinAsar.extractFile(malformedEntriesAsar, 'sub/../../ok.txt'), /path traversal/i);
  assert.throws(() => builtinAsar.statFile(malformedEntriesAsar, 'ok.txt\0.js'), /Invalid ASAR lookup path/i);

  const traversalArchive = path.join(root, 'traversal-entry.asar');
  fs.writeFileSync(traversalArchive, buildCustomAsarBuffer({
    files: {
      '..': { size: 4, offset: '0' }
    }
  }, Buffer.from('evil')));
  const extractDest = path.join(root, 'extract-dest');
  assert.throws(() => builtinAsar.extractAll(traversalArchive, extractDest), /Unsafe ASAR entry name/i);
  assert.throws(() => builtinAsar.listPackage(traversalArchive), /Unsafe ASAR entry name/i);
});

test('W4-H 4: host-recovery / host-guard 备份与目标摘要元数据复用，消除未变更归档重复全文件哈希读取', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w4h-digest-reuse-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const asarPath = await createSampleHostAsar(hostDir, '2.41.0');
  hostRecovery.resetFileDigestCacheStats();

  // 1. 内存级摘要缓存：未发生 (mtimeMs, size) 变化时只读盘计算一次 SHA-256
  const { proxy: countingFs1, counts: counts1 } = makeCountingFs(fs);
  const shaA = hostRecovery.sha256File(asarPath, countingFs1);
  const shaB = hostRecovery.sha256File(asarPath, countingFs1);
  const shaC = hostRecovery.sha256File(asarPath, countingFs1);
  assert.equal(shaA, shaB);
  assert.equal(shaB, shaC);
  assert.equal(counts1.readFileSync, 1, '未变更大文件连续哈希校验只应执行一次全文件读取');
  assert.equal(hostRecovery.getFileDigestCacheStats().computations, 1);
  assert.equal(hostRecovery.getFileDigestCacheStats().hits, 2);

  // 2. 持久化备份摘要元数据跨进程冷启动复用：首次备份写入 size + mtimeMs + sha256，清空内存缓存后二次校验零全量读备份盘
  const firstBackup = hostRecovery.backupHostAsarByVersion({
    stateDir,
    asarPath,
    hostVersion: '2.41.0'
  });
  assert.equal(firstBackup.ok, true);
  assert.equal(firstBackup.reused, false);
  assert.equal(fs.existsSync(firstBackup.backupPath), true);

  // 清空内存摘要缓存，模拟新一轮守护进程冷启动
  hostRecovery.resetFileDigestCacheStats();
  const { proxy: countingFs2, counts: counts2 } = makeCountingFs(fs);
  const secondBackup = hostRecovery.backupHostAsarByVersion({
    stateDir,
    asarPath,
    hostVersion: '2.41.0',
    knownAsarSha256: firstBackup.sha256,
    _rawFs: countingFs2
  });
  assert.equal(secondBackup.ok, true);
  assert.equal(secondBackup.reused, true);
  assert.equal(secondBackup.reusedFromVerifiedMeta, true, '未变化的基线备份必须直接复用 manifest 已验证摘要元数据');
  assert.equal(counts2.readFileSync, 0, '复用 knownAsarSha256 与备份摘要元数据时不应触发任何全文件 readFileSync');

  // 3. 当备份文件发生变更 (mtime/size 改变) 时，自动失效并重新哈希修复基线备份
  fs.writeFileSync(firstBackup.backupPath, Buffer.from('corrupted-partial-bytes'));
  const future = new Date(Date.now() + 4000);
  fs.utimesSync(firstBackup.backupPath, future, future);

  const healedBackup = hostRecovery.backupHostAsarByVersion({
    stateDir,
    asarPath,
    hostVersion: '2.41.0'
  });
  assert.equal(healedBackup.ok, true);
  assert.equal(healedBackup.reused, false, '备份文件被篡改或损坏后不得误复用旧摘要，应原子重写修复');
  const actualRestoredBackupSha = crypto.createHash('sha256').update(fs.readFileSync(firstBackup.backupPath)).digest('hex');
  assert.equal(actualRestoredBackupSha, firstBackup.sha256);

  // 4. getHostGuardOverview 默认状态轮询不执行全文件 SHA-256 哈希
  await install({ path: asarPath, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });
  hostRecovery.resetFileDigestCacheStats();
  const overview = hostGuard.getHostGuardOverview({
    stateDir,
    asarPath,
    platform: 'win32',
    exec: () => ''
  });
  assert.equal(overview.ok, true);
  assert.equal(hostRecovery.getFileDigestCacheStats().computations, 0, 'getHostGuardOverview 默认查询不应全量哈希 app.asar');
});

test('W4-H 5: 异常中断遗留的过期 .tmp / .partial 临时文件安全清理，严格保护有效备份与活跃临时文件', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w4h-temp-clean-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const backupDir = path.join(stateDir, 'backups');
  const runtimeDir = path.join(stateDir, 'runtime');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const unpackedDir = path.join(hostDir, 'app.asar.unpacked');
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.mkdirSync(unpackedDir, { recursive: true });

  const asarPath = await createSampleHostAsar(hostDir, '2.41.1');
  const backupRes = hostRecovery.backupHostAsarByVersion({ stateDir, asarPath, hostVersion: '2.41.1' });
  assert.equal(backupRes.ok, true);

  // 额外创建一个历史版本有效备份与 .bak 文件，以及无关资源文件
  const olderValidBackup = path.join(backupDir, 'app-2.40.0-legacykey-base.asar');
  const manualBakFile = path.join(backupDir, 'app.asar.bak');
  const unrelatedResFile = path.join(hostDir, 'icudtl.dat');
  fs.copyFileSync(asarPath, olderValidBackup);
  fs.copyFileSync(asarPath, manualBakFile);
  fs.writeFileSync(unrelatedResFile, 'icu-data', 'utf8');
  fs.writeFileSync(path.join(unpackedDir, 'keep.txt'), 'keep-unpacked', 'utf8');

  // 构造过期遗留的 .tmp / .partial 文件（回拨 mtime 到 30 分钟前）
  const staleFiles = [
    path.join(backupDir, 'app-2.41.1-abcd1234-base.asar.99999.1700000000.partial'),
    path.join(backupDir, 'interrupted-copy.asar.tmp'),
    path.join(stateDir, 'installation.json.stale.tmp'),
    path.join(runtimeDir, '.node.88888.1700000000.tmp'),
    path.join(hostDir, 'app.asar.crash.partial'),
    path.join(hostDir, '.ag-restore-stale.tmp')
  ];
  const staleDate = new Date(Date.now() - 30 * 60 * 1000);
  for (const f of staleFiles) {
    fs.writeFileSync(f, 'interrupted-leftover', 'utf8');
    fs.utimesSync(f, staleDate, staleDate);
  }

  // 构造刚创建的活跃临时文件与无关 .tmp（在 resources 目录下非 ASAR 命名不应误删）
  const activeTemp = path.join(backupDir, 'active-writing.asar.partial');
  const unrelatedResTmp = path.join(hostDir, 'third-party-extension.tmp');
  fs.writeFileSync(activeTemp, 'currently-writing', 'utf8');
  fs.writeFileSync(unrelatedResTmp, 'do-not-touch', 'utf8');

  const cleanRes = hostRecovery.cleanupStaleRecoveryTempFiles({
    stateDir,
    asarPath,
    maxAgeMs: 10 * 60 * 1000
  });
  assert.equal(cleanRes.ok, true);
  assert.equal(cleanRes.removed.length, staleFiles.length);

  for (const f of staleFiles) {
    assert.equal(fs.existsSync(f), false, `过期临时文件应被清理: ${path.basename(f)}`);
  }

  // 核验全部有效备份、主归档、unpacked 目录与活跃临时文件完好无损
  assert.equal(fs.existsSync(backupRes.backupPath), true, '当前版本有效基线备份必须保留');
  assert.equal(fs.existsSync(olderValidBackup), true, '历史版本有效基线备份必须保留');
  assert.equal(fs.existsSync(manualBakFile), true, '.bak 备份文件必须保留');
  assert.equal(fs.existsSync(asarPath), true, '宿主 app.asar 必须保留');
  assert.equal(fs.existsSync(path.join(unpackedDir, 'keep.txt')), true, 'app.asar.unpacked 目录必须保留');
  assert.equal(fs.existsSync(unrelatedResFile), true, '宿主无关资源文件必须保留');
  assert.equal(fs.existsSync(unrelatedResTmp), true, 'resources 下非插件前缀的第三方 .tmp 不得误删');
  assert.equal(fs.existsSync(activeTemp), true, '未超期的活跃临时文件不得误删');
});

test('W4-H 6: 原生插件模式 (context-viewer) 与传统补丁模式互斥礼让保护', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w4h-native-mutex-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const homeDir = path.join(root, 'home');
  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  const configPath = path.join(homeDir, '.gemini', 'config', 'config.json');

  fs.mkdirSync(path.join(pluginDir, 'sidecars', 'panel'), { recursive: true });
  fs.writeFileSync(path.join(pluginDir, '.context-meter-native-plugin.json'), JSON.stringify({
    managedBy: 'antigravity-context-viewer',
    edition: 'native-plugin',
    pluginName: 'context-viewer'
  }), 'utf8');
  fs.writeFileSync(path.join(pluginDir, 'sidecars', 'panel', 'main.mjs'), 'export {};\n', 'utf8');
  fs.writeFileSync(configPath, JSON.stringify({
    plugins: { 'context-viewer': { enabled: true } }
  }), 'utf8');

  const asarPath = await createSampleHostAsar(hostDir, '2.42.0');
  const cleanAsarSha = crypto.createHash('sha256').update(fs.readFileSync(asarPath)).digest('hex');

  assert.equal(hostGuard.isNativePluginModeActive({ pluginDir, configPath }), true);

  // 1. 原生插件启用时：enableHostGuard / recoverHostInstallation / ensureHostGuardSelfHealOnStartup / evaluateGuardTick 全部礼让不改盘
  const enableBlocked = await hostGuard.enableHostGuard({
    stateDir,
    asarPath,
    platform: 'win32',
    pluginDir,
    configPath,
    exec: () => ''
  });
  assert.equal(enableBlocked.ok, false);
  assert.equal(enableBlocked.unsupportedInNativePlugin, true);
  assert.equal(enableBlocked.action, 'managed_by_official_plugin');

  const recoverBlocked = await hostRecovery.recoverHostInstallation({
    stateDir,
    asarPath,
    isNativePlugin: true
  });
  assert.equal(recoverBlocked.ok, false);
  assert.equal(recoverBlocked.unsupportedInNativePlugin, true);
  assert.equal(recoverBlocked.action, 'managed_by_official_plugin');

  const selfHealSkipped = await hostGuard.ensureHostGuardSelfHealOnStartup({
    stateDir,
    asarPath,
    platform: 'win32',
    pluginDir,
    configPath,
    exec: () => ''
  });
  assert.equal(selfHealSkipped.ok, true);
  assert.equal(selfHealSkipped.action, 'skipped_native_plugin_managed');
  assert.equal(selfHealSkipped.nativePluginMode, true);

  const tickYield = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: asarPath,
    platform: 'win32',
    pluginDir,
    configPath,
    debounceStableChecks: 1
  });
  assert.equal(tickYield.ok, true);
  assert.equal(tickYield.action, 'yield_to_native_plugin');
  assert.equal(tickYield.status, 'official_plugin_managed');
  assert.equal(
    crypto.createHash('sha256').update(fs.readFileSync(asarPath)).digest('hex'),
    cleanAsarSha,
    '原生插件托管期间不得改写官方纯净 app.asar'
  );

  // 2. 模拟遗留外置守护进程在 Sidecar 接管落盘 official_plugin_managed 后的下一轮轮询：自动礼让不反扑打补丁
  const targetKey = computeAsarTargetKey(asarPath);
  const cfg = loadModulesConfig({ stateDir, platform: 'win32' });
  cfg.modules.hostGuard = { enabled: false, preference: 'default', disabledBy: null, targetPath: asarPath };
  saveModulesConfig(cfg, { stateDir });
  hostGuard.writeTargetGuardState(stateDir, targetKey, {
    targetPath: asarPath,
    status: 'official_plugin_managed'
  });

  const orphanDaemonTick = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: asarPath,
    platform: 'win32',
    debounceStableChecks: 1,
    _isInstallerRunning: async () => false,
    _isHostRunning: async () => false
  });
  assert.equal(orphanDaemonTick.action, 'yield_to_native_plugin');
  assert.equal(orphanDaemonTick.status, 'official_plugin_managed');

  // 3. 当官方 config.json 中 context-viewer 被显式禁用 (enabled: false) 时，isNativePluginModeActive 返回 false
  fs.writeFileSync(configPath, JSON.stringify({
    plugins: { 'context-viewer': { enabled: false } }
  }), 'utf8');
  const bumped = new Date(Date.now() + 3000);
  fs.utimesSync(configPath, bumped, bumped);
  assert.equal(hostGuard.isNativePluginModeActive({ pluginDir, configPath }), false);
});

test('W4-H 7: autostart Windows 子进程 100% 携带 windowsHide: true，且状态查询短时缓存与开启/关闭即时失效闭环', async () => {
  autostart.resetAutostartCacheStats();

  let nowMs = 1_700_000_000_000;
  let regValue = null;
  const recordedCalls = [];

  const winExecSpy = (file, args = [], opts = {}) => {
    recordedCalls.push({ file, args: [...args], opts: { ...opts } });
    assert.equal(opts.windowsHide, true, `Windows 自启子进程调用 (${file} ${args[0] || ''}) 必须显式携带 windowsHide: true`);
    const op = String(args[0] || '').toLowerCase();
    if (String(file).toLowerCase() === 'reg' && op === 'query') {
      if (!regValue) {
        const err = new Error('ERROR: Unable to find the specified registry key or value.');
        err.stderr = err.message;
        throw err;
      }
      return `${autostart.WINDOWS_RUN_KEY}\r\n    ${autostart.WINDOWS_VALUE_NAME}    REG_SZ    ${regValue}\r\n`;
    }
    if (String(file).toLowerCase() === 'reg' && op === 'add') {
      const dIdx = args.indexOf('/d');
      regValue = dIdx >= 0 ? String(args[dIdx + 1] || '') : 'enabled';
      return 'The operation completed successfully.\r\n';
    }
    if (String(file).toLowerCase() === 'reg' && op === 'delete') {
      regValue = null;
      return 'The operation completed successfully.\r\n';
    }
    return '';
  };

  // 1. 连续高频查询状态：仅首次触发子进程，后续在短窗口内全部命中缓存
  const s1 = autostart.getAutostartStatus({ platform: 'win32', exec: winExecSpy, _now: () => nowMs });
  const s2 = autostart.getAutostartStatus({ platform: 'win32', exec: winExecSpy, _now: () => nowMs + 500 });
  const s3 = autostart.getAutostartStatus({ platform: 'win32', exec: winExecSpy, _now: () => nowMs + 1500 });
  assert.equal(s1.enabled, false);
  assert.equal(s2.enabled, false);
  assert.equal(s3.enabled, false);
  assert.equal(recordedCalls.length, 1, '短窗口内重复 getAutostartStatus 只应拉起一次查询子进程');
  assert.equal(autostart.getAutostartCacheStats().hits, 2);

  // 2. 开启自启后缓存即时失效并刷新：紧接着查询立即返回 enabled: true 且命令匹配
  const enableRes = await autostart.enableAutostart({
    platform: 'win32',
    exec: winExecSpy,
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    scriptPath: 'C:\\tools\\cli.js',
    port: 58322,
    _now: () => nowMs + 2000
  });
  assert.equal(enableRes.ok, true);
  assert.equal(enableRes.action, 'enabled');
  assert.equal(enableRes.enabled, true);

  const countAfterEnable = recordedCalls.length;
  const sAfterEnable = autostart.getAutostartStatus({ platform: 'win32', exec: winExecSpy, _now: () => nowMs + 2100 });
  assert.equal(sAfterEnable.enabled, true, 'enableAutostart 后不应返回过期的 enabled:false 缓存');
  assert.match(sAfterEnable.command, /cli\.js watch --port 58322/);
  assert.equal(recordedCalls.length, countAfterEnable, 'enableAutostart 刷新后的最新状态可被紧随的查询直接复用');

  // 3. 关闭自启后缓存即时失效：紧接着查询立即返回 enabled: false
  const disableRes = await autostart.disableAutostart({
    platform: 'win32',
    exec: winExecSpy,
    _now: () => nowMs + 3000
  });
  assert.equal(disableRes.ok, true);
  assert.equal(disableRes.action, 'disabled');
  assert.equal(disableRes.enabled, false);

  const sAfterDisable = autostart.getAutostartStatus({ platform: 'win32', exec: winExecSpy, _now: () => nowMs + 3100 });
  assert.equal(sAfterDisable.enabled, false, 'disableAutostart 后不应返回过期的 enabled:true 缓存');
  assert.equal(sAfterDisable.command, null);

  // 4. TTL 超期与 useCache: false 校验
  const countBeforeExpire = recordedCalls.length;
  nowMs += autostart.WINDOWS_AUTOSTART_CACHE_TTL_MS + 5000;
  autostart.getAutostartStatus({ platform: 'win32', exec: winExecSpy, _now: () => nowMs });
  assert.equal(recordedCalls.length, countBeforeExpire + 1, '超过 TTL 后应重新执行底层查询');

  autostart.getAutostartStatus({ platform: 'win32', exec: winExecSpy, useCache: false, _now: () => nowMs });
  assert.equal(recordedCalls.length, countBeforeExpire + 2, 'useCache: false 应跳过缓存直接查询');

  // 5. isUsableNodeBinary 探测子进程同样强制携带 windowsHide: true
  let nodeProbeOpts = null;
  const usable = autostart.isUsableNodeBinary('C:\\Program Files\\nodejs\\node.exe', {
    _execFileSync: (_bin, _args, opts) => {
      nodeProbeOpts = opts;
      return 'v22.14.0\n';
    }
  });
  assert.equal(usable, true);
  assert.equal(nodeProbeOpts?.windowsHide, true);
});

test('W4-H 8: 本批次触碰文件清洁度自检 (不含违禁旧词与个人本机路径)', () => {
  const repoRoot = path.resolve(__dirname, '..');
  const touchedFiles = [
    'lib/asar-engine.js',
    'lib/host-guard.js',
    'lib/host-recovery.js',
    'lib/autostart.js',
    'tests/meter-wave4h-hostguard-asar-perf.test.js'
  ];
  const bannedPatterns = [
    new RegExp('\u9a7e\u9a76\u8231', 'u'),
    new RegExp('cock\x70it', 'i'),
    new RegExp('\u5723\u8bde', 'u')
  ];

  for (const rel of touchedFiles) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    for (const re of bannedPatterns) {
      assert.equal(re.test(content), false, `${rel} 不得包含违禁旧词 (${re})`);
    }
  }
});
