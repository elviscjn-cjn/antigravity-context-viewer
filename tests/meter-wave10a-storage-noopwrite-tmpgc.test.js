'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  safeWriteJsonSync,
  safeWriteJsonIfChangedSync,
  safeReadJsonSync,
  pruneStaleJsonTempFilesSync,
  resetJsonReadCacheForTest
} = require('../lib/meter-storage');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `acv-wave10a-${prefix}-`));
}

function setFileAgeMs(filePath, ageMs, nowMs = Date.now()) {
  const sec = (nowMs - ageMs) / 1000;
  fs.utimesSync(filePath, sec, sec);
}

test('W10-A-1: safeWriteJsonIfChangedSync 首次落盘，二次相同数据命中 skippedUnchanged 且零 .tmp 写入与零 renameSync', () => {
  const dir = makeTempDir('noop-write');
  try {
    resetJsonReadCacheForTest();
    const targetPath = path.join(dir, 'settings.json');
    const payload = { version: 1, enabled: true, tags: ['alpha', 'beta'], nested: { count: 42 } };

    let tmpWrites = 0;
    let renames = 0;
    const trackedFs = {
      ...fs,
      writeFileSync(p, ...rest) {
        if (String(p).endsWith('.tmp')) tmpWrites += 1;
        return fs.writeFileSync(p, ...rest);
      },
      renameSync(src, dst) {
        renames += 1;
        return fs.renameSync(src, dst);
      }
    };

    // 首次写入必须真实落盘
    const r1 = safeWriteJsonIfChangedSync(targetPath, payload, { fs: trackedFs });
    assert.equal(r1.ok, true);
    assert.equal(r1.skippedUnchanged, undefined);
    assert.equal(tmpWrites, 1);
    assert.equal(renames, 1);

    const expectedBytes = fs.statSync(targetPath).size;
    // 固定 mtime 验证免重写不会触碰文件元数据
    const fixedSec = (Date.now() - 120_000) / 1000;
    fs.utimesSync(targetPath, fixedSec, fixedSec);
    const mtimeBefore = fs.statSync(targetPath).mtimeMs;

    // 二次写入完全相同数据：跳过 .tmp 与 renameSync
    const r2 = safeWriteJsonIfChangedSync(targetPath, payload, { fs: trackedFs });
    assert.deepEqual(r2, {
      ok: true,
      path: path.resolve(targetPath),
      bytes: expectedBytes,
      skippedUnchanged: true
    });
    assert.equal(tmpWrites, 1, '相同数据不应再创建 .tmp 写入');
    assert.equal(renames, 1, '相同数据不应再触发 renameSync');
    assert.equal(fs.statSync(targetPath).mtimeMs, mtimeBefore, '跳过写入后文件 mtimeMs 应保持不变');

    // 真实 fs 路径下同样命中免重写并保持 mtimeMs 不变
    const r3 = safeWriteJsonIfChangedSync(targetPath, { ...payload, nested: { count: 42 } });
    assert.equal(r3.ok, true);
    assert.equal(r3.skippedUnchanged, true);
    assert.equal(r3.bytes, expectedBytes);
    assert.equal(fs.statSync(targetPath).mtimeMs, mtimeBefore);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('W10-A-2: 字段变化或字节长度相同但相差 1 个字符时必须执行完整原子写入并更新磁盘与读缓存', () => {
  const dir = makeTempDir('diff-write');
  try {
    resetJsonReadCacheForTest();
    const targetPath = path.join(dir, 'state.json');

    const initial = { label: 'status-A', count: 100, note: '甲' };
    const r1 = safeWriteJsonIfChangedSync(targetPath, initial);
    assert.equal(r1.ok, true);
    assert.equal(r1.skippedUnchanged, undefined);

    // 预热读取缓存
    const read1 = safeReadJsonSync(targetPath);
    assert.equal(read1.ok, true);
    assert.deepEqual(read1.data, initial);

    // 1. 字节长度完全相同，但单字符不同（status-A -> status-B）
    const sameLenDiffChar = { label: 'status-B', count: 100, note: '甲' };
    assert.equal(
      Buffer.byteLength(JSON.stringify(initial, null, 2) + '\n', 'utf8'),
      Buffer.byteLength(JSON.stringify(sameLenDiffChar, null, 2) + '\n', 'utf8')
    );

    const r2 = safeWriteJsonIfChangedSync(targetPath, sameLenDiffChar);
    assert.equal(r2.ok, true);
    assert.equal(r2.skippedUnchanged, undefined, '同长度单字符差异绝不能误跳过');

    const read2 = safeReadJsonSync(targetPath);
    assert.equal(read2.ok, true);
    assert.deepEqual(read2.data, sameLenDiffChar);
    assert.deepEqual(JSON.parse(fs.readFileSync(targetPath, 'utf8')), sameLenDiffChar);

    // 2. 多字节 UTF-8 同字节长度不同汉字（甲 -> 乙）
    const sameLenUtf8Diff = { label: 'status-B', count: 100, note: '乙' };
    const r3 = safeWriteJsonIfChangedSync(targetPath, sameLenUtf8Diff);
    assert.equal(r3.ok, true);
    assert.equal(r3.skippedUnchanged, undefined);

    const read3 = safeReadJsonSync(targetPath);
    assert.equal(read3.ok, true);
    assert.deepEqual(read3.data, sameLenUtf8Diff);

    // 3. 任意字段增删/数值变化
    const fieldChanged = { label: 'status-B', count: 101, note: '乙', extra: true };
    const r4 = safeWriteJsonIfChangedSync(targetPath, fieldChanged);
    assert.equal(r4.ok, true);
    assert.equal(r4.skippedUnchanged, undefined);
    assert.deepEqual(safeReadJsonSync(targetPath).data, fieldChanged);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('W10-A-3: 默认 safeWriteJsonSync 不传 skipIfUnchanged 时保持原有完整原子写盘与 renameSync 行为', () => {
  const dir = makeTempDir('default-write');
  try {
    resetJsonReadCacheForTest();
    const targetPath = path.join(dir, 'classic.json');
    const data = { mode: 'classic', seq: 7 };

    let tmpWrites = 0;
    let renames = 0;
    const trackedFs = {
      ...fs,
      writeFileSync(p, ...rest) {
        if (String(p).endsWith('.tmp')) tmpWrites += 1;
        return fs.writeFileSync(p, ...rest);
      },
      renameSync(src, dst) {
        renames += 1;
        return fs.renameSync(src, dst);
      }
    };

    const r1 = safeWriteJsonSync(targetPath, data, { fs: trackedFs });
    const r2 = safeWriteJsonSync(targetPath, data, { fs: trackedFs });
    const r3 = safeWriteJsonSync(targetPath, data, { fs: trackedFs, skipIfUnchanged: false });

    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r3.ok, true);
    assert.equal(r2.skippedUnchanged, undefined);
    assert.equal(r3.skippedUnchanged, undefined);
    assert.equal(tmpWrites, 3, '默认 safeWriteJsonSync 每次调用都应执行临时文件写入');
    assert.equal(renames, 3, '默认 safeWriteJsonSync 每次调用都应执行 renameSync');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('W10-A-4: skipIfUnchanged 配合 validate 校验，同内容合法则跳过、不合法则阻断且不写临时文件', () => {
  const dir = makeTempDir('validate-skip');
  try {
    resetJsonReadCacheForTest();
    const targetPath = path.join(dir, 'validated.json');
    const data = { schema: 2, score: 50 };

    const r1 = safeWriteJsonIfChangedSync(targetPath, data, {
      validate: (obj) => obj && obj.score >= 10
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.skippedUnchanged, undefined);

    let validateCalls = 0;
    const r2 = safeWriteJsonIfChangedSync(targetPath, data, {
      validate: (obj) => {
        validateCalls += 1;
        return obj && obj.score >= 10;
      }
    });
    assert.equal(r2.ok, true);
    assert.equal(r2.skippedUnchanged, true);
    assert.equal(validateCalls, 1, '命中免重写快速路径仍必须执行 validate 校验');

    let tmpWrites = 0;
    const trackedFs = {
      ...fs,
      writeFileSync(p, ...rest) {
        if (String(p).endsWith('.tmp')) tmpWrites += 1;
        return fs.writeFileSync(p, ...rest);
      }
    };
    const r3 = safeWriteJsonIfChangedSync(targetPath, data, {
      fs: trackedFs,
      validate: (obj) => obj && obj.score >= 100
    });
    assert.equal(r3.ok, false);
    assert.equal(r3.phase, 'pre_verify');
    assert.equal(tmpWrites, 0, 'validate 未通过时应直接失败且不产生临时文件');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('W10-A-5: 超过 2 MiB 阈值的大 JSON 即使启用 skipIfUnchanged 也走完整写盘而不走免重写快速路径', () => {
  const dir = makeTempDir('large-threshold');
  try {
    resetJsonReadCacheForTest();
    const targetPath = path.join(dir, 'over_2mb.json');
    // 构造略大于 2 MiB 的 JSON 对象
    const largeData = { blob: 'x'.repeat(2 * 1024 * 1024 + 1024) };

    const r1 = safeWriteJsonIfChangedSync(targetPath, largeData);
    assert.equal(r1.ok, true);
    assert.equal(r1.skippedUnchanged, undefined);

    const r2 = safeWriteJsonIfChangedSync(targetPath, largeData);
    assert.equal(r2.ok, true);
    assert.equal(r2.skippedUnchanged, undefined, '超过 2 MiB 时不得启用免重写快速路径');
    assert.ok(r2.bytesWritten > 2 * 1024 * 1024);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('W10-A-6: 内存读缓存命中与清空后磁盘字节比对回退均可准确触发 skippedUnchanged', () => {
  const dir = makeTempDir('cache-and-fallback');
  try {
    resetJsonReadCacheForTest();
    const targetPath = path.join(dir, 'cached.json');
    const data = { k: 'v', arr: [1, 2, 3, 4] };

    // 外部直接按标准格式写盘，无缓存
    const raw = JSON.stringify(data, null, 2) + '\n';
    fs.writeFileSync(targetPath, raw, 'utf8');

    // 先 safeReadJsonSync 预热 jsonReadCacheByPath（含 rawBuffer）
    const readRes = safeReadJsonSync(targetPath);
    assert.equal(readRes.ok, true);

    // 紧接着 safeWriteJsonIfChangedSync 命中缓存，返回 skippedUnchanged
    const w1 = safeWriteJsonIfChangedSync(targetPath, data);
    assert.equal(w1.ok, true);
    assert.equal(w1.skippedUnchanged, true);
    assert.equal(w1.bytes, Buffer.byteLength(raw, 'utf8'));

    // 清空读缓存后，仍通过直接读取原文件字节做 Buffer.equals 命中 skippedUnchanged
    resetJsonReadCacheForTest();
    const w2 = safeWriteJsonSync(targetPath, data, { skipIfUnchanged: true });
    assert.equal(w2.ok, true);
    assert.equal(w2.skippedUnchanged, true);
    assert.equal(w2.bytes, Buffer.byteLength(raw, 'utf8'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('W10-A-7: pruneStaleJsonTempFilesSync 精确清理超龄死进程 .tmp，严格保留新近、存活进程及非匹配文件与子目录', () => {
  const dir = makeTempDir('tmp-gc-main');
  try {
    const nowMs = Date.now();
    const deadPid = 999999;
    const alivePid = process.pid;

    const files = {
      // 1. 应删除：匹配格式 + 20 分钟前 + 死进程
      staleDead1: path.join(dir, `.custom_plan_v1.json.${deadPid}.1760000000000.deadbeef.tmp`),
      staleDead2: path.join(dir, `.pricing_ledger_v1.json.${deadPid}.1760000000123.0123abcd.tmp`),
      // 2. 应保留：匹配格式 + 仅 5 分钟前（未满 15 分钟）+ 死进程
      recentDead: path.join(dir, `.custom_plan_v1.json.${deadPid}.1760000000456.aabbccdd.tmp`),
      // 3. 应保留：匹配格式 + 25 分钟前 + 当前存活进程（未满 60 分钟）
      staleAlive: path.join(dir, `.session_status_v1.json.${alivePid}.1760000000789.11223344.tmp`),
      // 4. 应忽略（不触碰）：非本模块格式的用户 .tmp / .json 文件
      userTmp: path.join(dir, 'user-draft.tmp'),
      shortHexTmp: path.join(dir, `.custom_plan_v1.json.${deadPid}.1760000000000.abcd.tmp`),
      noLeadingDotTmp: path.join(dir, `custom_plan_v1.json.${deadPid}.1760000000000.deadbeef.tmp`),
      badHexTmp: path.join(dir, `.custom_plan_v1.json.${deadPid}.1760000000000.zzzzzzzz.tmp`),
      normalJson: path.join(dir, 'custom_plan_v1.json')
    };

    for (const filePath of Object.values(files)) {
      fs.writeFileSync(filePath, '{"ok":true}\n', 'utf8');
    }

    // 5. 应忽略/跳过：即使子目录名凑巧匹配正则也绝不可删除
    const fakeTmpDir = path.join(dir, `.nested.json.${deadPid}.1760000000999.cafebabe.tmp`);
    fs.mkdirSync(fakeTmpDir);
    fs.writeFileSync(path.join(fakeTmpDir, 'inside.txt'), 'keep', 'utf8');

    setFileAgeMs(files.staleDead1, 20 * 60 * 1000, nowMs);
    setFileAgeMs(files.staleDead2, 15 * 60 * 1000 + 500, nowMs);
    setFileAgeMs(files.recentDead, 5 * 60 * 1000, nowMs);
    setFileAgeMs(files.staleAlive, 25 * 60 * 1000, nowMs);
    setFileAgeMs(files.userTmp, 90 * 60 * 1000, nowMs);
    setFileAgeMs(files.shortHexTmp, 90 * 60 * 1000, nowMs);
    setFileAgeMs(files.noLeadingDotTmp, 90 * 60 * 1000, nowMs);
    setFileAgeMs(files.badHexTmp, 90 * 60 * 1000, nowMs);
    setFileAgeMs(files.normalJson, 90 * 60 * 1000, nowMs);
    setFileAgeMs(fakeTmpDir, 90 * 60 * 1000, nowMs);

    const res = pruneStaleJsonTempFilesSync(dir, {
      nowMs,
      isProcessAlive: (pid) => pid === alivePid
    });

    assert.deepEqual(res, { scanned: 5, removed: 2, skipped: 3 });

    // 两个超龄死进程 .tmp 已被清理
    assert.equal(fs.existsSync(files.staleDead1), false);
    assert.equal(fs.existsSync(files.staleDead2), false);

    // 其余全部完好保留
    assert.equal(fs.existsSync(files.recentDead), true);
    assert.equal(fs.existsSync(files.staleAlive), true);
    assert.equal(fs.existsSync(files.userTmp), true);
    assert.equal(fs.existsSync(files.shortHexTmp), true);
    assert.equal(fs.existsSync(files.noLeadingDotTmp), true);
    assert.equal(fs.existsSync(files.badHexTmp), true);
    assert.equal(fs.existsSync(files.normalJson), true);
    assert.equal(fs.existsSync(fakeTmpDir), true);
    assert.equal(fs.existsSync(path.join(fakeTmpDir, 'inside.txt')), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('W10-A-8: pruneStaleJsonTempFilesSync 超过 60 分钟强制回收且防御无效 maxAgeMs 参数', () => {
  const dir = makeTempDir('tmp-gc-force-age');
  try {
    const nowMs = Date.now();
    const alivePid = process.pid;
    const veryOldAlive = path.join(dir, `.quota_cache.json.${alivePid}.1760000000001.12345678.tmp`);
    const freshDead = path.join(dir, `.quota_cache.json.999999.1760000000002.87654321.tmp`);

    fs.writeFileSync(veryOldAlive, '{}', 'utf8');
    fs.writeFileSync(freshDead, '{}', 'utf8');

    setFileAgeMs(veryOldAlive, 61 * 60 * 1000, nowMs);
    setFileAgeMs(freshDead, 60 * 1000, nowMs);

    // 传入 null / '' / false / true 等脏 maxAgeMs 时，必须回退默认 15 分钟，不误删 1 分钟前的 freshDead
    for (const badAge of [null, '', '   ', false, true]) {
      const checkRes = pruneStaleJsonTempFilesSync(dir, {
        nowMs,
        maxAgeMs: badAge,
        isProcessAlive: () => true
      });
      assert.equal(fs.existsSync(freshDead), true, `maxAgeMs=${String(badAge)} 不应误删新近临时文件`);
      assert.equal(checkRes.scanned >= 1, true);
    }

    // 超过 60 分钟的 veryOldAlive 已被安全回收，freshDead 仍保留
    assert.equal(fs.existsSync(veryOldAlive), false, '年龄超过 60 分钟的匹配临时文件即使 PID 存活也应回收');
    assert.equal(fs.existsSync(freshDead), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('W10-A-9: pruneStaleJsonTempFilesSync 忽略瞬态 unlink 错误并容错不存在目录', () => {
  const dir = makeTempDir('tmp-gc-transient');
  try {
    const nowMs = Date.now();
    const lockedTmp = path.join(dir, '.locked.json.888888.1760000000001.abcdef01.tmp');
    const removableTmp = path.join(dir, '.removable.json.888888.1760000000002.abcdef02.tmp');
    fs.writeFileSync(lockedTmp, '{}', 'utf8');
    fs.writeFileSync(removableTmp, '{}', 'utf8');
    setFileAgeMs(lockedTmp, 30 * 60 * 1000, nowMs);
    setFileAgeMs(removableTmp, 30 * 60 * 1000, nowMs);

    const flakyFs = {
      ...fs,
      unlinkSync(p) {
        if (path.resolve(String(p)) === path.resolve(lockedTmp)) {
          const err = new Error('EBUSY: resource busy');
          err.code = 'EBUSY';
          throw err;
        }
        return fs.unlinkSync(p);
      }
    };

    const res = pruneStaleJsonTempFilesSync(dir, {
      fs: flakyFs,
      nowMs,
      isProcessAlive: () => false
    });
    assert.deepEqual(res, { scanned: 2, removed: 1, skipped: 1 });
    assert.equal(fs.existsSync(lockedTmp), true);
    assert.equal(fs.existsSync(removableTmp), false);

    // 不存在的目录与非法参数应静默返回全 0
    assert.deepEqual(pruneStaleJsonTempFilesSync(path.join(dir, 'does-not-exist')), {
      scanned: 0,
      removed: 0,
      skipped: 0
    });
    assert.deepEqual(pruneStaleJsonTempFilesSync(''), { scanned: 0, removed: 0, skipped: 0 });
    assert.deepEqual(pruneStaleJsonTempFilesSync(null), { scanned: 0, removed: 0, skipped: 0 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
