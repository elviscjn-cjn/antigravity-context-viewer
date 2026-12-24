'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const rehydrate = require('../lib/meter-rehydrate');
const unlock = require('../lib/meter-context-unlock');
const modularInstaller = require('../lib/modular-installer');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createMockGoPe64Binary(options = {}) {
  const jccType = options.jccType || 'rel32';
  const peTimeDateStamp = options.peTimeDateStamp ?? 0x67102233;
  const peSizeOfImage = options.peSizeOfImage ?? 0x10000;

  const buf = Buffer.alloc(1024 * 64, 0);
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  buf.writeUInt32LE(0x80, 0x3c);

  const pe = 0x80;
  buf.write('PE\0\0', pe, 'ascii');
  buf.writeUInt16LE(0x8664, pe + 4);
  buf.writeUInt16LE(1, pe + 6);
  buf.writeUInt32LE(peTimeDateStamp >>> 0, pe + 8);
  buf.writeUInt16LE(0xf0, pe + 20);

  const opt = pe + 24;
  buf.writeBigUInt64LE(0x140000000n, opt + 24);
  buf.writeUInt32LE(peSizeOfImage >>> 0, opt + 56);

  const sect = opt + 0xf0;
  buf.write('.text\0\0\0', sect, 'ascii');
  buf.writeUInt32LE(0x1000, sect + 8);
  buf.writeUInt32LE(0x1000, sect + 12);
  buf.writeUInt32LE(0xe000, sect + 16);
  buf.writeUInt32LE(0x200, sect + 20);

  const textOff = 0x200;
  const clampOrig = Buffer.from('81fa00e80300be00e803000f42f2', 'hex');
  const defOrig = Buffer.from('c7400c00e80300', 'hex');

  const fn3aOff = textOff + 0x100;
  buf.set(clampOrig, fn3aOff + 0x20);
  buf.set(defOrig, fn3aOff + 0x60);

  const fn3bOff = textOff + 0x300;
  const callDisp = 0x500 - (0x300 + 0x10 + 5);
  buf[fn3bOff + 0x10] = 0xe8;
  buf.writeInt32LE(callDisp, fn3bOff + 0x11);
  buf[fn3bOff + 0x15] = 0x84;
  buf[fn3bOff + 0x16] = 0xc0;
  if (jccType === 'rel32') {
    buf.set(Buffer.from('0f8512000000', 'hex'), fn3bOff + 0x17);
  } else {
    buf[fn3bOff + 0x17] = 0x75;
    buf[fn3bOff + 0x18] = 0x08;
  }

  const pclnBase = 0x1000;
  buf.set(Buffer.from([0xf1, 0xff, 0xff, 0xff, 0x00, 0x00]), pclnBase);
  buf[pclnBase + 6] = 1;
  buf[pclnBase + 7] = 8;
  buf.writeBigUInt64LE(1005n, pclnBase + 8);
  buf.writeBigUInt64LE(0x80n, pclnBase + 32);
  buf.writeBigUInt64LE(0x400n, pclnBase + 64);

  const fnstart = pclnBase + 0x80;
  const name1 = 'cortex/utils.GetCheckpointConfig\0';
  const name2 = 'cortex/config.applyFeatureProviderCheckpointOverrideConfig\0';
  const name3 = 'cortex/config.selectCheckpointExperimentKey\0';

  const off1 = 0;
  buf.write(name1, fnstart + off1, 'ascii');
  const off2 = off1 + name1.length;
  buf.write(name2, fnstart + off2, 'ascii');
  const off3 = off2 + name2.length;
  buf.write(name3, fnstart + off3, 'ascii');

  const pclnArray = pclnBase + 0x400;
  const recBase = pclnBase + 0x800;

  buf.writeUInt32LE(0x100, pclnArray + 0);
  buf.writeUInt32LE(0x800 - 0x400, pclnArray + 4);
  buf.writeUInt32LE(0x300, pclnArray + 8);
  buf.writeInt32LE(0, recBase + 0);
  buf.writeInt32LE(off1, recBase + 4);

  buf.writeUInt32LE(0x300, pclnArray + 8);
  buf.writeUInt32LE(0x820 - 0x400, pclnArray + 12);
  buf.writeUInt32LE(0x500, pclnArray + 16);
  buf.writeInt32LE(0, recBase + 0x20);
  buf.writeInt32LE(off2, recBase + 0x24);

  buf.writeUInt32LE(0x500, pclnArray + 16);
  buf.writeUInt32LE(0x840 - 0x400, pclnArray + 20);
  buf.writeUInt32LE(0x700, pclnArray + 24);
  buf.writeInt32LE(0, recBase + 0x40);
  buf.writeInt32LE(off3, recBase + 0x44);

  return buf;
}

test('R4-05.1: scanTranscriptJsonlBounded 尾部扫描对齐完整行首时不丢弃首条 compact_summary，切在半行时丢弃残片', (t) => {
  const tmpDir = makeTempDir('acv-r405-align-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  rehydrate.clearRehydrateCacheForTest();

  const filePath = path.join(tmpDir, 'transcript.jsonl');
  const prefixLine = JSON.stringify({ role: 'user', content: 'prefix-' + 'A'.repeat(200) }) + '\n';
  const summaryLine = JSON.stringify({
    conversationId: 'conv-align-01',
    role: 'compact_summary',
    summary: '关键压缩摘要必须完整保留'
  }) + '\n';
  const tailUserLine = JSON.stringify({
    conversationId: 'conv-align-01',
    role: 'user',
    content: '继续下一步校验'
  }) + '\n';

  const fullBuf = Buffer.from(prefixLine + summaryLine + tailUserLine, 'utf8');
  fs.writeFileSync(filePath, fullBuf);

  const exactTailBytes = Buffer.byteLength(summaryLine + tailUserLine, 'utf8');
  const alignedScan = rehydrate.scanTranscriptJsonlBounded(filePath, {
    mode: 'tail',
    maxBytes: exactTailBytes,
    chunkBytes: 64
  });

  assert.equal(alignedScan.ok, true);
  assert.equal(alignedScan.truncated, true);
  assert.equal(alignedScan.startOffset, Buffer.byteLength(prefixLine, 'utf8'));
  assert.equal(alignedScan.stats.droppedPartialHead, false);
  assert.equal(alignedScan.records.length, 2);
  assert.equal(alignedScan.records[0].role, 'compact_summary');
  assert.equal(alignedScan.records[0].summary, '关键压缩摘要必须完整保留');
  assert.equal(alignedScan.records[1].content, '继续下一步校验');

  const alignedCtx = rehydrate.extractRehydrateContextFromJsonl(filePath, {
    mode: 'tail',
    maxBytes: exactTailBytes,
    chunkBytes: 64
  });
  assert.equal(alignedCtx.ok, true);
  assert.equal(alignedCtx.conversationId, 'conv-align-01');
  assert.deepEqual(alignedCtx.recentCheckpoints, ['关键压缩摘要必须完整保留']);
  assert.deepEqual(alignedCtx.recentUserPrompts, ['继续下一步校验']);

  const midCutScan = rehydrate.scanTranscriptJsonlBounded(filePath, {
    mode: 'tail',
    maxBytes: exactTailBytes - 5,
    chunkBytes: 64
  });
  assert.equal(midCutScan.ok, true);
  assert.equal(midCutScan.truncated, true);
  assert.equal(midCutScan.stats.droppedPartialHead, true);
  assert.equal(midCutScan.records.length, 1);
  assert.equal(midCutScan.records[0].content, '继续下一步校验');
});

test('R4-05.2: scanTranscriptJsonlBounded 统一使用 Buffer.byteLength 判断多字节 UTF-8 单行上限', (t) => {
  const tmpDir = makeTempDir('acv-r405-bytes-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const filePath = path.join(tmpDir, 'multibyte.jsonl');
  const fitLine = JSON.stringify({ role: 'user', content: '短中文' });
  const oversizedMidLine = JSON.stringify({ role: 'user', content: '汉'.repeat(80) });
  const oversizedFinalLine = JSON.stringify({ role: 'user', content: '字'.repeat(80) });

  assert.ok(oversizedMidLine.length < 180);
  assert.ok(Buffer.byteLength(oversizedMidLine, 'utf8') > 240);
  assert.ok(Buffer.byteLength(fitLine, 'utf8') < 180);

  fs.writeFileSync(filePath, `${fitLine}\n${oversizedMidLine}\n${oversizedFinalLine}`, 'utf8');

  const scanWhole = rehydrate.scanTranscriptJsonlBounded(filePath, {
    mode: 'head',
    maxBytes: 4096,
    chunkBytes: 64,
    maxLineBytes: 180
  });

  assert.equal(scanWhole.ok, true);
  assert.equal(scanWhole.records.length, 1);
  assert.equal(scanWhole.records[0].content, '短中文');
  assert.equal(scanWhole.stats.skippedOversizedLines, 2);

  const scanSingleChunk = rehydrate.scanTranscriptJsonlBounded(filePath, {
    mode: 'head',
    maxBytes: 4096,
    chunkBytes: 4096,
    maxLineBytes: 180
  });
  assert.equal(scanSingleChunk.ok, true);
  assert.equal(scanSingleChunk.records.length, 1);
  assert.equal(scanSingleChunk.stats.skippedOversizedLines, 2);
});

test('R4-05.3: extractRehydrateContextFromJsonl 完整支持数组 content blocks、parts 与嵌套 message.content 且严格有界', (t) => {
  const tmpDir = makeTempDir('acv-r405-structured-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  rehydrate.clearRehydrateCacheForTest();

  const filePath = path.join(tmpDir, 'structured.jsonl');
  const deepNested = { type: 'text', content: { content: { content: { content: { content: { content: { content: { text: '超深层不应越界' } } } } } } } };
  const hugeBlocks = Array.from({ length: 200 }, (_, idx) => ({
    type: 'text',
    text: `块${idx}-` + 'X'.repeat(20)
  }));

  const lines = [
    JSON.stringify({
      conversationId: 'conv-struct-01',
      role: 'user',
      content: [
        { type: 'text', text: '第一段数组文本' },
        { type: 'image', data: 'iVBORw0KGgoAAAANSUhEUg==' },
        { type: 'thinking', text: '内部思维不应进入用户提示' },
        { type: 'input_text', text: '第二段输入文本' }
      ]
    }),
    JSON.stringify({
      role: 'user',
      parts: [
        { text: 'Gemini 片段一' },
        { text: 'Gemini 片段二' }
      ]
    }),
    JSON.stringify({
      type: 'message',
      message: {
        role: 'user',
        content: [
          { type: 'text', text: { value: '嵌套消息数组值' } }
        ]
      }
    }),
    JSON.stringify({
      role: 'compact_summary',
      message: {
        content: [
          { type: 'text', text: '嵌套摘要第一句' },
          { type: 'summary_text', text: '嵌套摘要第二句' }
        ]
      }
    }),
    JSON.stringify({
      role: 'user',
      content: [deepNested]
    }),
    JSON.stringify({
      role: 'user',
      content: hugeBlocks
    })
  ];

  fs.writeFileSync(filePath, lines.join('\n') + '\n', 'utf8');

  const ctx = rehydrate.extractRehydrateContextFromJsonl(filePath, {
    mode: 'tail',
    maxBytes: 64 * 1024
  });

  assert.equal(ctx.ok, true);
  assert.equal(ctx.conversationId, 'conv-struct-01');
  assert.equal(ctx.recentUserPrompts[0], '第一段数组文本\n第二段输入文本');
  assert.equal(ctx.recentUserPrompts[1], 'Gemini 片段一\nGemini 片段二');
  assert.equal(ctx.recentUserPrompts[2], '嵌套消息数组值');
  assert.equal(ctx.recentCheckpoints[0], '嵌套摘要第一句\n嵌套摘要第二句');
  assert.equal(ctx.recentUserPrompts.some((p) => p.includes('内部思维不应进入用户提示')), false);
  assert.equal(ctx.recentUserPrompts.some((p) => p.includes('超深层不应越界')), false);

  const boundedPrompt = ctx.recentUserPrompts[ctx.recentUserPrompts.length - 1];
  assert.ok(boundedPrompt.startsWith('块0-'));
  assert.ok(boundedPrompt.length <= 600);
});

test('R4-06.1: saveManifest 与 saveGate3BSidecar 使用同目录 pid + randomBytes 临时文件原子写入并支持瞬态重试与失败清理', (t) => {
  const tmpDir = makeTempDir('acv-r406-atomic-json-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const manifestTmpNames = [];
  let manifestAttempts = 0;
  unlock.saveManifest({ targetPath: 'C:\\demo\\ls.exe', configuredMode: 'fixed' }, tmpDir, {
    sleepSync: () => {},
    renameSync: (from, to) => {
      manifestAttempts += 1;
      manifestTmpNames.push(path.basename(from));
      assert.equal(path.dirname(from), path.dirname(to));
      assert.match(path.basename(from), new RegExp(`^\\.manifest\\.json\\.${process.pid}\\.[0-9a-f]{12}\\.tmp$`));
      if (manifestAttempts <= 2) {
        const err = new Error('transient lock');
        err.code = manifestAttempts === 1 ? 'EBUSY' : 'EPERM';
        throw err;
      }
      fs.renameSync(from, to);
    }
  });

  assert.equal(manifestAttempts, 3);
  assert.deepEqual(unlock.loadManifest(tmpDir), { targetPath: 'C:\\demo\\ls.exe', configuredMode: 'fixed' });
  assert.equal(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.tmp')).length, 0);

  if (process.platform !== 'win32') {
    const mode = fs.statSync(path.join(tmpDir, 'manifest.json')).mode & 0o777;
    assert.equal(mode, 0o600);
  }

  let sidecarAttempts = 0;
  unlock.saveGate3BSidecar({ origHex: '0f8512000000', offset: 123 }, tmpDir, {
    sleepSync: () => {},
    renameSync: (from, to) => {
      sidecarAttempts += 1;
      assert.equal(path.dirname(from), path.dirname(to));
      assert.match(path.basename(from), new RegExp(`^\\.gate3b\\.json\\.${process.pid}\\.[0-9a-f]{12}\\.tmp$`));
      if (sidecarAttempts === 1) {
        const err = new Error('transient access');
        err.code = 'EACCES';
        throw err;
      }
      fs.renameSync(from, to);
    }
  });

  assert.equal(sidecarAttempts, 2);
  assert.deepEqual(unlock.loadGate3BSidecar(tmpDir), { origHex: '0f8512000000', offset: 123 });
  assert.equal(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.tmp')).length, 0);

  assert.throws(() => {
    unlock.saveManifest({ targetPath: 'C:\\demo\\broken.exe', configuredMode: 'dynamic' }, tmpDir, {
      sleepSync: () => {},
      maxRetries: 2,
      renameSync: () => {
        const err = new Error('persistent busy');
        err.code = 'EBUSY';
        throw err;
      }
    });
  }, /persistent busy/);

  assert.deepEqual(unlock.loadManifest(tmpDir), { targetPath: 'C:\\demo\\ls.exe', configuredMode: 'fixed' });
  assert.equal(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.tmp')).length, 0);
});

test('R4-06.2: atomicWriteBinaryAsync 并发写入具备随机熵不撞车，且 cleanupOldReplacedFiles 兼容新旧后缀', async (t) => {
  const tmpDir = makeTempDir('acv-r406-bin-atomic-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const targets = Array.from({ length: 6 }, (_, i) => path.join(tmpDir, `bin-${i}.exe`));
  for (const tp of targets) {
    fs.writeFileSync(tp, Buffer.from('init'));
  }

  const writes = targets.map((tp, i) => unlock.atomicWriteBinaryAsync(tp, Buffer.from(`payload-${i}`), 'new'));
  const results = await Promise.all(writes);
  for (let i = 0; i < targets.length; i += 1) {
    assert.equal(results[i].ok, true);
    assert.equal(fs.readFileSync(targets[i], 'utf8'), `payload-${i}`);
  }
  const leftovers = fs.readdirSync(tmpDir).filter((name) => name.includes('.new_'));
  assert.equal(leftovers.length, 0);

  const legacyOld = path.join(tmpDir, 'ls.exe.old_1700000000000');
  const entropyOld = path.join(tmpDir, `ls.exe.old_1700000000001_${process.pid}_a1b2c3d4e5f6`);
  const keepOld = path.join(tmpDir, `ls.exe.old_1700000000002_${process.pid}_112233445566`);
  fs.writeFileSync(legacyOld, '1');
  fs.writeFileSync(entropyOld, '2');
  fs.writeFileSync(keepOld, '3');

  const cleanup = unlock.cleanupOldReplacedFiles(tmpDir, 'ls.exe', keepOld);
  assert.equal(cleanup.cleaned.length, 2);
  assert.equal(fs.existsSync(legacyOld), false);
  assert.equal(fs.existsSync(entropyOld), false);
  assert.equal(fs.existsSync(keepOld), true);
});

test('R4-06.3: sidecar 字节逆向还原成功后同步归位存量 manifest 状态（同步与异步双路径）', async (t) => {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    t.skip('仅支持 win32 与 darwin 平台');
    return;
  }

  const runCase = async (useAsync) => {
    const tmpDir = makeTempDir(`acv-r406-sidecar-sync-${useAsync ? 'async' : 'sync'}-`);
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const binPath = path.join(tmpDir, 'language_server.exe');
    const backupDir = path.join(tmpDir, 'backup');
    const origBuf = createMockGoPe64Binary({ jccType: 'rel32' });
    fs.writeFileSync(binPath, origBuf);

    const applyRes = useAsync
      ? await unlock.applyUnlockAsync({ targetPath: binPath, backupDir, mode: 'fixed', limitTokens: 512000, skipProcessCheck: true, useWorker: false })
      : unlock.applyUnlock({ targetPath: binPath, backupDir, mode: 'fixed', limitTokens: 512000 });
    assert.equal(applyRes.ok, true);

    const mfBefore = unlock.loadManifest(backupDir);
    assert.ok(mfBefore);
    assert.equal(mfBefore.configuredMode, 'fixed');
    assert.equal(mfBefore.configuredLimitTokens, 512000);
    if (mfBefore.backupPath && fs.existsSync(mfBefore.backupPath)) {
      fs.unlinkSync(mfBefore.backupPath);
    }
    mfBefore.active = true;
    mfBefore.isActive = true;
    mfBefore.patched = true;
    unlock.saveManifest(mfBefore, backupDir);

    const restoreRes = useAsync
      ? await unlock.restoreUnlockAsync({ targetPath: binPath, backupDir, skipProcessCheck: true, useWorker: false })
      : unlock.restoreUnlock({ targetPath: binPath, backupDir });
    assert.equal(restoreRes.ok, true);
    assert.equal(Buffer.compare(fs.readFileSync(binPath), origBuf), 0);

    const mfAfter = unlock.loadManifest(backupDir);
    assert.ok(mfAfter);
    assert.equal(mfAfter.configuredMode, 'default');
    assert.equal(mfAfter.configuredLimitTokens, unlock.DEFAULT_CHECKPOINT_TOKENS);
    assert.equal(mfAfter.patchedSha256, null);
    assert.equal(mfAfter.patchedAt, null);
    assert.equal(mfAfter.restoredVia, 'sidecar');
    assert.equal(mfAfter.active, undefined);
    assert.equal(mfAfter.isActive, undefined);
    assert.equal(mfAfter.patched, undefined);

    const statusAfter = unlock.analyzeBinary(binPath, { backupDir, skipProcessCheck: true });
    assert.equal(statusAfter.status, 'not_patched');
    assert.equal(statusAfter.configuredMode, 'default');
    assert.equal(statusAfter.backupInfo.configuredMode, 'default');
    assert.equal(statusAfter.backupInfo.patchedAt, null);
    assert.equal(statusAfter.runtimeEvidence.patchedAt, null);
  };

  await runCase(false);
  await runCase(true);
});

test('R4-06.4: injectCustomModelsLsHook 词法边界隔离绝不跨函数误注入，并精确配对嵌套数组与字符串干扰', () => {
  const crossFuncSource = [
    '"use strict";',
    'async function startLanguageServer(endpointUrl) {',
    '  const note = "const args = [1];";',
    '  const block = { nested: { ok: true } };',
    '  return { note, block };',
    '}',
    'function anotherHelper() {',
    '  const args = [',
    '    "--cloud_code_endpoint", "https://example.com"',
    '  ];',
    '  let spawnCmd = "other-bin";',
    '  return { spawnCmd, args };',
    '}'
  ].join('\n');

  const crossRes = modularInstaller.injectCustomModelsLsHook(crossFuncSource);
  assert.equal(crossRes.injected, false);
  assert.equal(crossRes.source, crossFuncSource);

  const nestedArgsSource = [
    '"use strict";',
    'async function startLanguageServer(endpointUrl, opts = getDefaults()) {',
    '  const fake = "]; }";',
    '  const rx = /\\];\\}/;',
    '  const tpl = `prefix ${ { inner: [1, 2] }.inner[0] } suffix`;',
    '  const args = [',
    '    "--workspace_id", "demo",',
    '    ...[',
    '      "--nested_a",',
    '      ["--nested_b", "];"]',
    '    ].flat(),',
    '    "--cloud_code_endpoint", endpointUrl',
    '  ];',
    '  let spawnCmd = "ls-bin";',
    '  return { spawnCmd, args, fake, rx, tpl };',
    '}',
    'function trailingFn() {',
    '  const args = ["--must-not-touch"];',
    '  return args;',
    '}'
  ].join('\n');

  const nestedRes = modularInstaller.injectCustomModelsLsHook(nestedArgsSource);
  assert.equal(nestedRes.injected, true);
  assert.equal(modularInstaller.validateSyntax(nestedRes.source, 'dist/languageServer.js'), true);

  const lsTagIdx = nestedRes.source.indexOf(modularInstaller.TAGS.CUSTOM_MODELS_LS_START);
  const flatIdx = nestedRes.source.indexOf('].flat(),');
  const spawnIdx = nestedRes.source.indexOf('let spawnCmd = "ls-bin";');
  const trailingFnIdx = nestedRes.source.indexOf('function trailingFn()');
  assert.ok(lsTagIdx > flatIdx);
  assert.ok(lsTagIdx < spawnIdx);
  assert.ok(lsTagIdx < trailingFnIdx);

  const nestedAgain = modularInstaller.injectCustomModelsLsHook(nestedRes.source);
  assert.equal(nestedAgain.injected, true);
  assert.equal(nestedAgain.source, nestedRes.source);

  const restored = modularInstaller.cleanLanguageServerSource(nestedRes.source);
  assert.equal(restored, nestedArgsSource);
});

test('R4-06.5: generateMainWorldDecoratorScript 使用 WeakMap 缓存 target->proxy 与绑定方法引用避免重复包装', () => {
  const script = modularInstaller.generateMainWorldDecoratorScript();
  let prevCalls = 0;
  const sharedTarget = {
    label: 'alpha',
    getUserStatus() {
      return `status:${this.label}`;
    },
    sendUserCascadeMessage(req) {
      return { sent: req, owner: this.label };
    }
  };
  const secondTarget = {
    label: 'beta',
    getUserStatus() {
      return `status:${this.label}`;
    },
    sendUserCascadeMessage(req) {
      return { sent: req, owner: this.label };
    }
  };

  const sandbox = {
    globalThis: {},
    Proxy,
    Reflect,
    WeakMap,
    WeakSet,
    Promise,
    Object,
    Array,
    String,
    Boolean,
    console
  };
  sandbox.globalThis = sandbox;
  sandbox.__JETSKI_LS_CLIENT_DECORATOR__ = (input) => {
    prevCalls += 1;
    return input && input._alias ? sharedTarget : input;
  };

  vm.runInNewContext(script, sandbox);

  const dec = sandbox.__JETSKI_LS_CLIENT_DECORATOR__;
  const proxy1 = dec(sharedTarget);
  const proxy2 = dec(sharedTarget);
  const proxy3 = dec(proxy1);
  const aliasProxy = dec({ _alias: true });

  assert.equal(proxy1, proxy2);
  assert.equal(proxy1, proxy3);
  assert.equal(proxy1, aliasProxy);
  assert.equal(prevCalls, 2);

  const boundStatus1 = proxy1.getUserStatus;
  const boundStatus2 = proxy1.getUserStatus;
  assert.equal(boundStatus1, boundStatus2);
  assert.equal(boundStatus1(), 'status:alpha');

  sharedTarget.getUserStatus = function () {
    return `rebound:${this.label}`;
  };
  const boundStatus3 = proxy1.getUserStatus;
  const boundStatus4 = proxy1.getUserStatus;
  assert.notEqual(boundStatus3, boundStatus1);
  assert.equal(boundStatus3, boundStatus4);
  assert.equal(boundStatus3(), 'rebound:alpha');

  const proxyBeta = dec(secondTarget);
  assert.notEqual(proxyBeta, proxy1);
  assert.equal(proxyBeta.getUserStatus(), 'status:beta');
});
