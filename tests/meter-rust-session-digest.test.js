'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const nativeBin = require('../lib/native-bin');
const collector = require('../lib/meter-collector');

const NATIVE_KEY = nativeBin.getNativePlatformKey();
const NATIVE_EXE = nativeBin.getNativeExeName();
const BUILT_BIN_CANDIDATES = NATIVE_KEY ? [
  process.env.ACV_NATIVE_BIN,
  path.join(ROOT_DIR, 'native', 'bin', NATIVE_KEY, NATIVE_EXE),
  path.join(ROOT_DIR, 'dist', 'native', NATIVE_KEY, NATIVE_EXE)
].filter(Boolean) : [];
const NATIVE_BIN_PATH = BUILT_BIN_CANDIDATES.find(p => fs.existsSync(p)) || null;

function makeTmpDir(prefix = 'acv-session-digest-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDirSafe(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}

function sliceLinesByOffsets(filePath, tailOffsets) {
  const fd = fs.openSync(filePath, 'r');
  try {
    return tailOffsets.map(([start, end]) => {
      const len = end - start;
      if (len <= 0) return '';
      const buf = Buffer.allocUnsafe(len);
      let read = 0;
      while (read < len) {
        const n = fs.readSync(fd, buf, read, len - read, start + read);
        if (n <= 0) break;
        read += n;
      }
      return buf.toString('utf8', 0, read);
    });
  } finally {
    fs.closeSync(fd);
  }
}

function pickComparableFields(d) {
  return {
    fileBytes: d.fileBytes,
    totalLines: d.totalLines,
    nonEmptyLines: d.nonEmptyLines,
    compactionCount: d.compactionCount,
    toolCallCount: d.toolCallCount,
    subagentCount: d.subagentCount,
    tailOffsets: d.tailOffsets
  };
}

test('version --json 保持 protocol=1、原有能力与 parityPins，并声明 session-digest.v1', (t) => {
  if (!NATIVE_BIN_PATH) return t.skip('acv-native binary not built yet');
  const probe = nativeBin.probeNativeBinary(NATIVE_BIN_PATH, { noCache: true });
  assert.equal(probe.ok, true, `probe failed: ${probe.reason}`);
  assert.equal(probe.info.name, 'acv-native');
  assert.equal(probe.info.protocol, 1);
  assert.ok(probe.info.capabilities.includes(nativeBin.CAP_REHYDRATE));
  assert.ok(probe.info.capabilities.includes(nativeBin.CAP_NUDGE));
  assert.ok(probe.info.capabilities.includes(nativeBin.CAP_ATTACH));
  assert.ok(probe.info.capabilities.includes(nativeBin.CAP_SESSION_DIGEST));
  assert.equal(nativeBin.nativeSupports(nativeBin.CAP_SESSION_DIGEST, probe.info), true);
  assert.ok(probe.info.parityPins && typeof probe.info.parityPins['rehydrate_after_compact.py'] === 'string');
});

test('Rust session-digest 与纯 JS 回退在多轮对话、中文 UTF-8、压缩块、子代理、CRLF/LF 混排、跨 64KB 边界及空文件上逐字节一致', (t) => {
  if (!NATIVE_BIN_PATH) return t.skip('acv-native binary not built yet');
  const tmp = makeTmpDir('acv-digest-parity-');
  t.after(() => {
    nativeBin.clearNativeCaches();
    rmDirSafe(tmp);
  });

  // 1. 构造含多字节 UTF-8、压缩标记、工具与子代理调用、CRLF/LF 混排、空行、跨 64KB 块边界及无尾换行的综合用例
  const crossBoundaryPad = '汉'.repeat(21842); // 65526 bytes，让后续标记跨 65536 块边界
  const crossCrlfPad = 'A'.repeat(65535); // 让 \r 落在第 65535 字节，\n 落在下一块第 0 字节
  const rawLines = [
    JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '你好，请分析长会话上下文性能 🚀' }),
    JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '开始检查', toolCalls: [{ toolName: 'read_file', path: 'src/app.js' }] }),
    JSON.stringify({ step_index: 3, type: 'TOOL_CALL', toolName: 'invoke_subagent', role: '代码审计' }),
    JSON.stringify({ step_index: 4, type: 'SYSTEM_MESSAGE', content: `${crossBoundaryPad}<CONTEXT_SUMMARY>摘要内容：已完成三轮分析` }),
    JSON.stringify({ step_index: 5, type: 'context_compaction', status: 'compacted', note: '同一行命中两类压缩标记只计 1 次' }),
    JSON.stringify({ step_index: 6, type: 'PLANNER_RESPONSE', pad: crossBoundaryPad, invoke: 'invoke_subagent' }),
    JSON.stringify({ step_index: 7, type: 'BOUNDARY_CRLF', pad: crossCrlfPad }),
    JSON.stringify({ step_index: 8, type: 'PLANNER_RESPONSE', content: '末尾无换行符且含中文与表情 🎉✨' })
  ];
  const mixedPayload = [
    rawLines[0] + '\r\n',
    '   \t  \n',
    rawLines[1] + '\n',
    '\r\n',
    rawLines[2] + '\r\n',
    rawLines[3] + '\n',
    rawLines[4] + '\r\n',
    rawLines[5] + '\n',
    rawLines[6] + '\r\n',
    rawLines[7] // 无尾随换行
  ].join('');

  const cases = [
    { name: 'mixed-utf8-crlf-lf-cross64k', content: mixedPayload, tailLines: 32, expectedNonEmpty: rawLines },
    { name: 'mixed-tail-3', content: mixedPayload, tailLines: 3, expectedNonEmpty: rawLines.slice(-3) },
    { name: 'mixed-tail-0', content: mixedPayload, tailLines: 0, expectedNonEmpty: [] },
    { name: 'empty-file', content: '', tailLines: 32, expectedNonEmpty: [] },
    { name: 'whitespace-only-lines', content: '\n\r\n   \t  \r\n', tailLines: 16, expectedNonEmpty: [] }
  ];

  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    const fp = path.join(tmp, `case-${i}-${c.name}.jsonl`);
    fs.writeFileSync(fp, c.content, 'utf8');

    const rustRes = nativeBin.scanSessionTranscriptDigest(fp, {
      binPath: NATIVE_BIN_PATH,
      tailLines: c.tailLines,
      noCache: true
    });
    const jsRes = nativeBin.scanSessionTranscriptDigestJs(fp, {
      tailLines: c.tailLines
    });

    assert.equal(rustRes.ok, true, `rust failed on ${c.name}: ${rustRes.error}`);
    assert.equal(jsRes.ok, true, `js failed on ${c.name}: ${jsRes.error}`);
    assert.equal(rustRes.engine, 'rust-native');
    assert.equal(jsRes.engine, 'js-fallback');

    assert.deepEqual(
      pickComparableFields(rustRes),
      pickComparableFields(jsRes),
      `Rust vs JS digest mismatch on ${c.name}`
    );

    const rustSliced = sliceLinesByOffsets(fp, rustRes.tailOffsets);
    const jsSliced = sliceLinesByOffsets(fp, jsRes.tailOffsets);
    assert.deepEqual(rustSliced, jsSliced, `tailOffsets sliced text mismatch on ${c.name}`);
    assert.deepEqual(rustSliced, c.expectedNonEmpty, `sliced lines must match original lines on ${c.name}`);
  }

  // 2. 验证复杂样例计数语义
  const fp0 = path.join(tmp, 'case-0-mixed-utf8-crlf-lf-cross64k.jsonl');
  const d0 = nativeBin.scanSessionTranscriptDigest(fp0, { binPath: NATIVE_BIN_PATH, noCache: true });
  assert.equal(d0.totalLines, 10);
  assert.equal(d0.nonEmptyLines, 8);
  assert.equal(d0.compactionCount, 2);
  assert.equal(d0.toolCallCount, 3); // rawLines[1] (toolCalls+toolName), rawLines[2] (toolName+invoke_subagent), rawLines[5] (invoke_subagent)
  assert.equal(d0.subagentCount, 2); // rawLines[2], rawLines[5]
});

test('fsguard 安全边界拒绝不存在文件、目录、设备保留名与缺失参数，且不崩溃', (t) => {
  if (!NATIVE_BIN_PATH) return t.skip('acv-native binary not built yet');
  const tmp = makeTmpDir('acv-digest-guard-');
  t.after(() => rmDirSafe(tmp));

  const missingFile = path.join(tmp, 'does-not-exist.jsonl');
  const cliCases = [
    { name: 'missing --file', args: ['session-digest'] },
    { name: 'not found', args: ['session-digest', '--file', missingFile] },
    { name: 'directory', args: ['session-digest', '--file', tmp] },
    { name: 'relative path', args: ['session-digest', '--file', 'relative/transcript.jsonl'] },
    { name: 'reserved device NUL', args: ['session-digest', '--file', 'C:\\temp\\NUL'] }
  ];

  for (const c of cliCases) {
    const res = spawnSync(NATIVE_BIN_PATH, c.args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000
    });
    assert.notEqual(res.status, 0, `${c.name} should exit non-zero`);
    const parsed = JSON.parse(String(res.stdout || '').trim());
    assert.equal(parsed.ok, false, `${c.name} should return ok:false`);
    assert.equal(typeof parsed.error, 'string');
    assert.ok(parsed.error.length > 0);
  }

  // Node 封装同样干净返回 ok:false
  assert.equal(nativeBin.scanSessionTranscriptDigest(missingFile, { binPath: NATIVE_BIN_PATH }).ok, false);
  assert.equal(nativeBin.scanSessionTranscriptDigest(tmp, { binPath: NATIVE_BIN_PATH }).ok, false);
  assert.equal(nativeBin.scanSessionTranscriptDigest('C:\\temp\\CON\\a.jsonl', { binPath: NATIVE_BIN_PATH }).ok, false);
});

test('Node LRU 热缓存按 (mtimeMs, size) 命中复用、变更即失效，且禁用/异常时无缝回退 JS', (t) => {
  if (!NATIVE_BIN_PATH) return t.skip('acv-native binary not built yet');
  const tmp = makeTmpDir('acv-digest-cache-');
  t.after(() => {
    nativeBin.clearNativeCaches();
    rmDirSafe(tmp);
  });

  nativeBin.clearNativeCaches();
  const fp = path.join(tmp, 'transcript.jsonl');
  fs.writeFileSync(
    fp,
    [
      JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '第一轮问题' }),
      JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', toolCalls: [{ toolName: 'read_file' }] })
    ].join('\n') + '\n',
    'utf8'
  );

  // 1. 首次调用走 Rust，二次调用命中内存 LRU 缓存不再执行子进程
  let probeExecCalls = 0;
  let digestExecCalls = 0;
  const countingExec = (bin, args, opts) => {
    if (args[0] === 'version') probeExecCalls += 1;
    else if (args[0] === 'session-digest') digestExecCalls += 1;
    assert.equal(opts.windowsHide, true);
    const out = spawnSync(bin, args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: opts.timeout
    });
    assert.equal(out.status, 0);
    return out.stdout;
  };

  const first = nativeBin.scanSessionTranscriptDigest(fp, {
    binPath: NATIVE_BIN_PATH,
    _execFileSync: countingExec
  });
  const second = nativeBin.scanSessionTranscriptDigest(fp, {
    binPath: NATIVE_BIN_PATH,
    _execFileSync: countingExec
  });

  assert.equal(first.ok, true);
  assert.equal(first.engine, 'rust-native');
  assert.equal(first.cached, false);
  assert.equal(second.ok, true);
  assert.equal(second.engine, 'rust-native');
  assert.equal(second.cached, true);
  assert.equal(probeExecCalls, 1, 'version probe should be cached after first call');
  assert.equal(digestExecCalls, 1, 'second call with unchanged (mtimeMs, size) must hit LRU cache');
  assert.equal(nativeBin.getNativeCacheStats().sessionDigestEntries >= 1, true);

  // 修改返回数组的副本不应污染缓存
  second.tailOffsets.push([999, 1000]);
  const third = nativeBin.scanSessionTranscriptDigest(fp, {
    binPath: NATIVE_BIN_PATH,
    _execFileSync: countingExec
  });
  assert.equal(third.tailOffsets.length, 2);
  assert.equal(digestExecCalls, 1);

  // 2. 文件追加写入后 size/mtimeMs 变化 -> 缓存立即失效并重新扫描
  fs.appendFileSync(
    fp,
    JSON.stringify({ step_index: 3, type: 'TOOL_CALL', toolName: 'invoke_subagent', content: '<CONTEXT_SUMMARY>' }) + '\n',
    'utf8'
  );
  const updated = nativeBin.scanSessionTranscriptDigest(fp, {
    binPath: NATIVE_BIN_PATH,
    _execFileSync: countingExec
  });
  assert.equal(updated.cached, false);
  assert.equal(updated.nonEmptyLines, 3);
  assert.equal(updated.compactionCount, 1);
  assert.equal(updated.subagentCount, 1);
  assert.equal(digestExecCalls, 2);

  // 3. 显式禁用 native 或原生进程报错时无缝回退 JS 同口径实现
  const forcedJs = nativeBin.scanSessionTranscriptDigest(fp, {
    binPath: NATIVE_BIN_PATH,
    native: false,
    noCache: true
  });
  assert.equal(forcedJs.ok, true);
  assert.equal(forcedJs.engine, 'js-fallback');
  assert.deepEqual(pickComparableFields(forcedJs), pickComparableFields(updated));

  const errFallback = nativeBin.scanSessionTranscriptDigest(fp, {
    binPath: NATIVE_BIN_PATH,
    noCache: true,
    _execFileSync: () => { throw new Error('simulated timeout'); }
  });
  assert.equal(errFallback.ok, true);
  assert.equal(errFallback.engine, 'js-fallback');
  assert.deepEqual(pickComparableFields(errFallback), pickComparableFields(updated));
});

test('meter-collector 非侵入式接入 transcriptFastDigest 与按 tailOffsets 切读尾部行', async (t) => {
  const tmp = makeTmpDir('acv-digest-collector-');
  const cid = '44444444-5555-6666-7777-888888888888';
  t.after(() => {
    nativeBin.clearNativeCaches();
    collector.clearIncrementalReadCachesForTest();
    rmDirSafe(tmp);
  });

  const logsDir = path.join(tmp, 'brain', cid, '.system_generated', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const trPath = path.join(logsDir, 'transcript.jsonl');
  const lines = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', source: 'USER_EXPLICIT', created_at: '2026-12-22T01:00:00Z', content: '测试会话摘要接入' }),
    JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-22T01:00:03Z', model: 'gemini-4-neon', input_tokens: 1000, cache_read_tokens: 600, output_tokens: 200, toolCalls: [{ toolName: 'read_file' }], content: '回复完成' })
  ];
  fs.writeFileSync(trPath, lines.join('\n') + '\n', 'utf8');

  const tl = await collector.collectSessionTimelineCoreAsync(cid, {
    agDir: tmp,
    agCliDir: path.join(tmp, '_cli'),
    skipWsl: true
  });
  assert.equal(tl.turns.length, 1);
  assert.ok(tl.transcriptFastDigest, 'timelineResult should carry lightweight transcriptFastDigest');
  assert.equal(tl.transcriptFastDigest.nonEmptyLines, 2);
  assert.equal(tl.transcriptFastDigest.toolCallCount, 1);
  assert.equal(tl.transcriptFastDigest.tailOffsets.length, 2);

  const tailRead = collector.readTranscriptTailLinesByDigest(trPath, {
    tailLines: 2,
    ...(NATIVE_BIN_PATH ? { binPath: NATIVE_BIN_PATH } : {})
  });
  assert.equal(tailRead.ok, true);
  assert.deepEqual(tailRead.lines, lines);
});

test('10,000 行大 JSONL (~9.5 MB) 基准压测：Rust 原生扫描 vs LRU 热缓存命中与全量一致性', (t) => {
  if (!NATIVE_BIN_PATH) return t.skip('acv-native binary not built yet');
  const tmp = makeTmpDir('acv-digest-bench10k-');
  t.after(() => {
    nativeBin.clearNativeCaches();
    rmDirSafe(tmp);
  });

  nativeBin.clearNativeCaches();
  const fp = path.join(tmp, 'large-10000-lines.jsonl');
  const totalRows = 10000;
  const textPad = '长会话上下文吞吐基准测试内容_AntigravityContextViewer_'.repeat(11);
  const chunks = new Array(totalRows);
  let expectedCompactions = 0;
  let expectedToolCalls = 0;
  let expectedSubagents = 0;

  for (let i = 0; i < totalRows; i++) {
    const isCompact = (i % 500 === 250);
    const isSubagent = (i % 200 === 75);
    const isTool = !isSubagent && (i % 5 === 1);
    if (isCompact) expectedCompactions += 1;
    if (isSubagent) {
      expectedSubagents += 1;
      expectedToolCalls += 1;
    } else if (isTool) {
      expectedToolCalls += 1;
    }

    const row = {
      step_index: i + 1,
      type: isCompact ? 'context_compaction' : (i % 2 === 0 ? 'USER_INPUT' : 'PLANNER_RESPONSE'),
      created_at: '2026-12-22T08:00:00Z',
      ...(isTool ? { toolCalls: [{ toolName: 'read_file', id: `tc_${i}` }] } : {}),
      ...(isSubagent ? { toolName: 'invoke_subagent', id: `sub_${i}` } : {}),
      content: `${isCompact ? '<CONTEXT_SUMMARY>' : ''}第${i + 1}步:${textPad}`
    };
    const eol = (i % 4 === 0) ? '\r\n' : '\n';
    chunks[i] = JSON.stringify(row) + eol;
  }
  fs.writeFileSync(fp, chunks.join(''), 'utf8');
  const stat = fs.statSync(fp);
  const sizeMb = stat.size / (1024 * 1024);
  assert.ok(sizeMb >= 8 && sizeMb <= 14, `expected 8~14 MB synthetic transcript, got ${sizeMb.toFixed(2)} MB`);

  // 先预热 probe 缓存，排除一次性 version --json 探测开销
  const probe = nativeBin.probeNativeBinary(NATIVE_BIN_PATH);
  assert.equal(probe.ok, true);

  // 1. Rust 冷扫描实测
  const tRust0 = process.hrtime.bigint();
  const rustRes = nativeBin.scanSessionTranscriptDigest(fp, {
    binPath: NATIVE_BIN_PATH,
    tailLines: 32
  });
  const rustWallMs = Number(process.hrtime.bigint() - tRust0) / 1e6;

  // 2. 二次 (mtimeMs, size) LRU 热缓存命中实测
  const tCache0 = process.hrtime.bigint();
  const cacheRes = nativeBin.scanSessionTranscriptDigest(fp, {
    binPath: NATIVE_BIN_PATH,
    tailLines: 32
  });
  const cacheHitMs = Number(process.hrtime.bigint() - tCache0) / 1e6;

  // 3. 纯 JS 流式回退实测与全量对拍
  const tJs0 = process.hrtime.bigint();
  const jsRes = nativeBin.scanSessionTranscriptDigestJs(fp, { tailLines: 32 });
  const jsWallMs = Number(process.hrtime.bigint() - tJs0) / 1e6;

  assert.equal(rustRes.ok, true);
  assert.equal(rustRes.engine, 'rust-native');
  assert.equal(rustRes.cached, false);
  assert.equal(cacheRes.ok, true);
  assert.equal(cacheRes.cached, true);
  assert.equal(jsRes.ok, true);
  assert.equal(jsRes.engine, 'js-fallback');

  assert.equal(rustRes.fileBytes, stat.size);
  assert.equal(rustRes.totalLines, totalRows);
  assert.equal(rustRes.nonEmptyLines, totalRows);
  assert.equal(rustRes.compactionCount, expectedCompactions);
  assert.equal(rustRes.toolCallCount, expectedToolCalls);
  assert.equal(rustRes.subagentCount, expectedSubagents);
  assert.equal(rustRes.tailOffsets.length, 32);

  assert.deepEqual(pickComparableFields(rustRes), pickComparableFields(jsRes));
  assert.deepEqual(pickComparableFields(cacheRes), pickComparableFields(rustRes));

  // 验证 32 条尾部偏移切片与真实最后 32 行完全一致
  const expectedLast32 = chunks.slice(-32).map(s => s.replace(/\r?\n$/, ''));
  assert.deepEqual(sliceLinesByOffsets(fp, rustRes.tailOffsets), expectedLast32);

  // 性能断言
  assert.ok(rustWallMs < 1500, `Rust 10k scan wall time too slow: ${rustWallMs.toFixed(2)}ms`);
  assert.ok(cacheHitMs < 5, `LRU cache hit too slow: ${cacheHitMs.toFixed(4)}ms`);

  console.log(
    `[BENCH 10,000 lines / ${sizeMb.toFixed(2)} MB] ` +
    `Rust wall=${rustWallMs.toFixed(2)}ms (kernel=${(rustRes.elapsedUs / 1000).toFixed(2)}ms) | ` +
    `LRU cache hit=${cacheHitMs.toFixed(4)}ms | ` +
    `JS fallback=${jsWallMs.toFixed(2)}ms`
  );
});
