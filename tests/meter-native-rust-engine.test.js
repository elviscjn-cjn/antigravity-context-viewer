'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const nativeBin = require('../lib/native-bin');
const rehydrate = require('../lib/meter-rehydrate');
const { createReleaseZip } = require('../scripts/package-release');

const NATIVE_KEY = nativeBin.getNativePlatformKey();
const NATIVE_EXE = nativeBin.getNativeExeName();
const BUILT_BIN_CANDIDATES = NATIVE_KEY ? [
  process.env.ACV_NATIVE_BIN,
  path.join(ROOT_DIR, 'native', 'bin', NATIVE_KEY, NATIVE_EXE),
  path.join(ROOT_DIR, 'dist', 'native', NATIVE_KEY, NATIVE_EXE)
].filter(Boolean) : [];
const NATIVE_BIN_PATH = BUILT_BIN_CANDIDATES.find(p => fs.existsSync(p)) || null;
const PY_INFO = rehydrate.resolvePython310();
const PYTHON_EXE = PY_INFO && PY_INFO.ok ? (PY_INFO.executable || PY_INFO.command) : null;

const REHYDRATE_PY = path.join(ROOT_DIR, 'rehydrate', 'rehydrate_after_compact.py');
const NUDGE_PY = path.join(ROOT_DIR, 'rehydrate', 'silent_turn_nudge.py');
const ATTACH_PY = path.join(ROOT_DIR, 'lib', 'attachment_scan.py');

function makeTmpDir(prefix = 'acv-native-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDirSafe(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeNativeProbe(binPath = NATIVE_BIN_PATH) {
  const probe = nativeBin.probeNativeBinary(binPath, { noCache: true });
  assert.equal(probe.ok, true, `native binary probe failed: ${probe.reason}`);
  const digest = sha256(fs.readFileSync(binPath));
  return () => ({ ok: true, path: binPath, sha256: digest, info: probe.info });
}

function runPyHook(scriptPath, inputStr, envExtra = {}) {
  const res = spawnSync(PYTHON_EXE, ['-X', 'utf8', scriptPath], {
    input: inputStr,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
    env: { ...process.env, ...envExtra }
  });
  assert.equal(res.status, 0, `python hook failed: ${res.stderr}`);
  return res.stdout;
}

function runNativeHook(sub, inputStr, envExtra = {}) {
  const res = spawnSync(NATIVE_BIN_PATH, ['hook', sub, '--script', 'dummy.py'], {
    input: inputStr,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
    env: { ...process.env, ...envExtra }
  });
  assert.equal(res.status, 0, `native hook failed: ${res.stderr}`);
  return res.stdout;
}

function setupSessionTree(rootDir, cid, transcriptLines, fullLines = null, workspaceFiles = {}) {
  const brainDir = path.join(rootDir, '.gemini', 'antigravity-cli', 'brain');
  const logsDir = path.join(brainDir, cid, '.system_generated', 'logs');
  const wsDir = path.join(rootDir, 'workspace');
  fs.mkdirSync(logsDir, { recursive: true });
  fs.mkdirSync(wsDir, { recursive: true });
  const tPath = path.join(logsDir, 'transcript.jsonl');
  fs.writeFileSync(tPath, transcriptLines.join('\n') + (transcriptLines.length ? '\n' : ''), 'utf8');
  if (fullLines !== null) {
    const fPath = path.join(logsDir, 'transcript_full.jsonl');
    fs.writeFileSync(fPath, fullLines.join('\n') + (fullLines.length ? '\n' : ''), 'utf8');
  }
  for (const [rel, content] of Object.entries(workspaceFiles)) {
    const full = path.join(wsDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return { brainDir, logsDir, wsDir, tPath };
}

function createSamplePng(width, height) {
  const buf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function createSampleGif(width, height) {
  const buf = Buffer.alloc(14);
  buf.write('GIF89a', 0, 'ascii');
  buf.writeUInt16LE(width, 6);
  buf.writeUInt16LE(height, 8);
  return buf;
}

function createSampleBmp(width, height, os2 = false) {
  if (os2) {
    const buf = Buffer.alloc(26);
    buf.write('BM', 0, 'ascii');
    buf.writeUInt32LE(12, 14);
    buf.writeUInt16LE(width, 18);
    buf.writeUInt16LE(height, 20);
    return buf;
  }
  const buf = Buffer.alloc(30);
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  return buf;
}

function createSampleJpeg(width, height, { sofMarker = 0xC0, appPaddingBytes = 0 } = {}) {
  const chunks = [Buffer.from([0xFF, 0xD8])];
  if (appPaddingBytes > 0) {
    // 插入多个 APP1 段 (> 64 KB)，覆盖 Python 无 Pillow 的 64 KB 限制
    let rem = appPaddingBytes;
    while (rem > 0) {
      const segPayload = Math.min(rem, 60000);
      const seg = Buffer.alloc(4 + segPayload);
      seg[0] = 0xFF;
      seg[1] = 0xE1;
      seg.writeUInt16BE(segPayload + 2, 2);
      chunks.push(seg);
      rem -= segPayload;
    }
  }
  // 加几个 0xFF 填充字节
  chunks.push(Buffer.from([0xFF, 0xFF, 0xFF, sofMarker]));
  const sof = Buffer.alloc(9);
  sof.writeUInt16BE(9, 0);
  sof[2] = 8;
  sof.writeUInt16BE(height, 3);
  sof.writeUInt16BE(width, 5);
  sof[7] = 3;
  chunks.push(sof);
  chunks.push(Buffer.from([0xFF, 0xD9]));
  return Buffer.concat(chunks);
}

function createSampleWebpVp8x(width, height) {
  const buf = Buffer.alloc(30);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(22, 4);
  buf.write('WEBPVP8X', 8, 'ascii');
  buf.writeUInt32LE(10, 16);
  buf.writeUIntLE(width - 1, 24, 3);
  buf.writeUIntLE(height - 1, 27, 3);
  return buf;
}

function createSampleTiff(width, height, bigEndian = false) {
  const buf = Buffer.alloc(8 + 2 + 24 + 4);
  buf.write(bigEndian ? 'MM' : 'II', 0, 'ascii');
  const w16 = (v, off) => (bigEndian ? buf.writeUInt16BE(v, off) : buf.writeUInt16LE(v, off));
  const w32 = (v, off) => (bigEndian ? buf.writeUInt32BE(v, off) : buf.writeUInt32LE(v, off));
  w16(42, 2);
  w32(8, 4);
  w16(2, 8);
  // tag 256 (Width) LONG(4)
  w16(256, 10); w16(4, 12); w32(1, 14); w32(width, 18);
  // tag 257 (Height) LONG(4)
  w16(257, 22); w16(4, 24); w32(1, 26); w32(height, 30);
  return buf;
}

function createClassicPdf(pageCount) {
  const parts = ['%PDF-1.4\n'];
  parts.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const kids = [];
  for (let i = 0; i < pageCount; i++) kids.push(`${3 + i} 0 R`);
  parts.push(`2 0 obj\n<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pageCount} >>\nendobj\n`);
  for (let i = 0; i < pageCount; i++) {
    parts.push(`${3 + i} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n`);
  }
  parts.push('trailer\n<< /Root 1 0 R >>\n%%EOF\n');
  return Buffer.from(parts.join(''), 'ascii');
}

function createObjStmPdf(pageCount) {
  // 将 Catalog、Pages 与 Page 对象全部压缩进 FlateDecode /Type /ObjStm
  const objs = [
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, `<< /Type /Pages /Kids [${Array.from({ length: pageCount }, (_, i) => `${3 + i} 0 R`).join(' ')}] /Count ${pageCount} >>`]
  ];
  for (let i = 0; i < pageCount; i++) {
    objs.push([3 + i, '<< /Type /Page /Parent 2 0 R >>']);
  }
  let body = '';
  const offsets = [];
  for (const [num, content] of objs) {
    offsets.push(`${num} ${body.length}`);
    body += content + '\n';
  }
  const header = offsets.join(' ') + '\n';
  const payload = Buffer.from(header + body, 'ascii');
  const compressed = zlib.deflateSync(payload);
  const head = Buffer.from(
    `%PDF-1.5\n10 0 obj\n<< /Type /ObjStm /N ${objs.length} /First ${header.length} /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
    'ascii'
  );
  const tail = Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'ascii');
  return Buffer.concat([head, compressed, tail]);
}

test('T14 & T25: parity pins, version --json, and static __dirname isolation audit', (t) => {
  if (!NATIVE_BIN_PATH) return t.skip('acv-native binary not built yet');

  // 静态审计：lib/native-bin.js 不得使用 __dirname 拼接二进制路径
  const nbSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'native-bin.js'), 'utf8');
  assert.equal(/__dirname/.test(nbSrc), false, 'lib/native-bin.js must not reference __dirname');

  // version --json 协议与 parityPins 一致性
  const t0 = Date.now();
  const probe = nativeBin.probeNativeBinary(NATIVE_BIN_PATH, { noCache: true });
  const elapsed = Date.now() - t0;
  assert.equal(probe.ok, true);
  assert.equal(probe.info.name, 'acv-native');
  assert.equal(probe.info.protocol, 1);
  assert.ok(elapsed < 2000, `version probe unexpectedly slow: ${elapsed}ms`);

  const pyFiles = [
    ['rehydrate_after_compact.py', REHYDRATE_PY],
    ['silent_turn_nudge.py', NUDGE_PY],
    ['attachment_scan.py', ATTACH_PY]
  ];
  for (const [name, fullPath] of pyFiles) {
    const lfSha = nativeBin.normalizedPySha256(fs.readFileSync(fullPath));
    assert.equal(probe.info.parityPins[name], lfSha, `parityPin mismatch for ${name}`);
  }

  // 人为篡改 parityPin 后，resolveHookRuntime 回退 Python
  const fakeProbe = () => ({
    ok: true,
    path: NATIVE_BIN_PATH,
    sha256: '0'.repeat(64),
    info: {
      ...probe.info,
      parityPins: { ...probe.info.parityPins, 'rehydrate_after_compact.py': 'f'.repeat(64) }
    }
  });
  const bundled = rehydrate.resolveBundledRehydrateScript();
  const rt = rehydrate.resolveHookRuntime(
    { _nativeProbe: fakeProbe },
    { ok: true, command: 'python', version: '3.12' },
    nativeBin.CAP_REHYDRATE,
    bundled
  );
  assert.equal(rt.kind, 'python');
  assert.equal(rt.nativeDisabledReason, 'pin_mismatch');
});

test('T7: silent-nudge byte-for-byte parity between Python 3.12 and acv-native', (t) => {
  if (!NATIVE_BIN_PATH || !PYTHON_EXE) return t.skip('requires both native binary and Python 3.10+');
  const tmp = makeTmpDir('acv-t7-');
  try {
    const mkSilent = (step, iso) => JSON.stringify({
      type: 'PLANNER_RESPONSE',
      step_index: step,
      created_at: iso,
      content: '',
      tool_calls: [{ id: `c${step}`, name: 'read_file', arguments: { Path: '/tmp/a' } }]
    });

    const cases = [
      {
        name: '4 silent turns -> no nudge',
        lines: [
          JSON.stringify({ type: 'USER_INPUT', step_index: 1, content: 'go' }),
          mkSilent(2, '2026-12-17T01:00:00Z'),
          mkSilent(3, '2026-12-17T01:00:05Z'),
          mkSilent(4, '2026-12-17T01:00:10Z'),
          mkSilent(5, '2026-12-17T01:00:15Z')
        ]
      },
      {
        name: '5 silent turns -> nudge once then cooldown',
        lines: [
          JSON.stringify({ type: 'USER_INPUT', step_index: 1, content: 'go' }),
          mkSilent(2, '2026-12-17T01:00:00Z'),
          mkSilent(3, '2026-12-17T01:00:05Z'),
          mkSilent(4, '2026-12-17T01:00:10Z'),
          mkSilent(5, '2026-12-17T01:00:15Z'),
          mkSilent(6, '2026-12-17T01:00:20Z')
        ],
        repeat: true
      },
      {
        name: 'already nudged system message -> no nudge',
        lines: [
          JSON.stringify({ type: 'USER_INPUT', step_index: 1, content: 'go' }),
          mkSilent(2, '2026-12-17T01:00:00Z'),
          mkSilent(3, '2026-12-17T01:00:05Z'),
          JSON.stringify({ type: 'SYSTEM_MESSAGE', step_index: 4, content: '[进度轻推] test' }),
          mkSilent(5, '2026-12-17T01:00:10Z'),
          mkSilent(6, '2026-12-17T01:00:15Z'),
          mkSilent(7, '2026-12-17T01:00:20Z')
        ]
      },
      {
        name: 'elapsed seconds threshold triggers with 2 turns',
        lines: [
          JSON.stringify({ type: 'USER_INPUT', step_index: 1, content: 'go' }),
          mkSilent(2, '2026-12-17T01:00:00.123456789Z'),
          mkSilent(3, '2026-12-17T01:03:00Z')
        ]
      }
    ];

    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      const dirPy = path.join(tmp, `py-${i}`);
      const dirRs = path.join(tmp, `rs-${i}`);
      const treePy = setupSessionTree(dirPy, 'sess-nudge', c.lines);
      const treeRs = setupSessionTree(dirRs, 'sess-nudge', c.lines);
      const envPy = { USERPROFILE: dirPy, HOME: dirPy, AG_NUDGE_TURN_THRESHOLD: '5', AG_NUDGE_SECONDS_THRESHOLD: '60' };
      const envRs = { USERPROFILE: dirRs, HOME: dirRs, AG_NUDGE_TURN_THRESHOLD: '5', AG_NUDGE_SECONDS_THRESHOLD: '60' };

      const outPy = runPyHook(NUDGE_PY, JSON.stringify({ transcriptPath: treePy.tPath }), envPy);
      const outRs = runNativeHook('silent-nudge', JSON.stringify({ transcriptPath: treeRs.tPath }), envRs);
      assert.equal(outRs, outPy, `mismatch in case "${c.name}"`);

      if (c.repeat) {
        const outPy2 = runPyHook(NUDGE_PY, JSON.stringify({ transcriptPath: treePy.tPath }), envPy);
        const outRs2 = runNativeHook('silent-nudge', JSON.stringify({ transcriptPath: treeRs.tPath }), envRs);
        assert.equal(outPy2, '{}\n');
        assert.equal(outRs2, '{}\n');
        const stPy = JSON.parse(fs.readFileSync(path.join(treePy.logsDir, 'anti_silence_nudge_state.json'), 'utf8'));
        const stRs = JSON.parse(fs.readFileSync(path.join(treeRs.logsDir, 'anti_silence_nudge_state.json'), 'utf8'));
        assert.equal(stRs.last_nudged_anchor, stPy.last_nudged_anchor);
        assert.equal(stRs.silent_turns, stPy.silent_turns);
      }
    }

    // 尾部 > 256 KB 截断后首行残片丢弃对拍
    const bigDirPy = path.join(tmp, 'big-py');
    const bigDirRs = path.join(tmp, 'big-rs');
    const filler = JSON.stringify({ type: 'USER_INPUT', step_index: 1, content: 'x'.repeat(10000) });
    const bigLines = Array.from({ length: 30 }, () => filler);
    bigLines.push(
      JSON.stringify({ type: 'USER_INPUT', step_index: 100, content: 'tail-start' }),
      mkSilent(101, '2026-12-17T01:00:00Z'),
      mkSilent(102, '2026-12-17T01:00:05Z'),
      mkSilent(103, '2026-12-17T01:00:10Z'),
      mkSilent(104, '2026-12-17T01:00:15Z'),
      mkSilent(105, '2026-12-17T01:00:20Z')
    );
    const btPy = setupSessionTree(bigDirPy, 'sess-big', bigLines);
    const btRs = setupSessionTree(bigDirRs, 'sess-big', bigLines);
    const oPy = runPyHook(NUDGE_PY, JSON.stringify({ transcriptPath: btPy.tPath }), { USERPROFILE: bigDirPy, HOME: bigDirPy });
    const oRs = runNativeHook('silent-nudge', JSON.stringify({ transcriptPath: btRs.tPath }), { USERPROFILE: bigDirRs, HOME: bigDirRs });
    assert.equal(oRs, oPy);
    assert.ok(oRs.includes('[进度轻推]'));
  } finally {
    rmDirSafe(tmp);
  }
});

test('T8, T9, T10, T11, T12, T13: rehydrate parity (basic, resume, fork, redaction, budgets, cross-runtime)', (t) => {
  if (!NATIVE_BIN_PATH || !PYTHON_EXE) return t.skip('requires both native binary and Python 3.10+');
  const tmp = makeTmpDir('acv-rehydrate-parity-');
  try {
    // 构造覆盖脱敏、工具调用、文件恢复、围栏闭合、多字节截断的富语料
    const redactCorpus = [
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sig123456',
      'openai=sk-proj-abcdefghijklmnopqrstuvwxyz123456',
      'github=ghp_1234567890abcdefghijklmnop',
      'aws=AKIA1234567890ABCDEF',
      'gcp=AIzaSyA1234567890abcdefghijk',
      'slack=xoxb-123456789012-abcdef',
      'password=hunter22',
      'const password = getPw()',
      'token: process.env.X',
      'api_key=$VAR',
      'fn(secret=value)',
      'export TOKEN=abcdef123',
      '"client_secret": "xyz123456"',
      '"api_key": "[REDACTED]"',
      '密钥sk-proj-abcdefghijklmnopqrstuvwxyz123456',
      'line1\r\npassword=supersecret99\r\n\x1c token=kept_after_fs_char',
      '````markdown\n# embedded 4-backtick fence\n````'
    ];
    // 追加 200 条伪随机拼接脱敏语料
    const keys = ['api_key', 'access_token', 'password', 'client_secret', 'token', 'secret', 'my_custom_key'];
    const vals = ['hunter22', 'abcdef123456', 'true', 'null', '$ENV_VAR', 'self.token', 'getSecret()', 'xyz_987654'];
    for (let i = 0; i < 200; i++) {
      const k = keys[i % keys.length];
      const v = vals[(i * 3 + 1) % vals.length];
      const sep = i % 2 === 0 ? '=' : ': ';
      const quote = i % 5 === 0 ? '"' : '';
      redactCorpus.push(`item_${i} ${k}${sep}${quote}${v}${quote}`);
    }

    const dirPy = path.join(tmp, 'py-main');
    const dirRs = path.join(tmp, 'rs-main');
    const cid = 'conv-main-01';

    const buildMainLines = (wsDir) => {
      const codeFile = path.join(wsDir, 'src', 'app.js');
      const specFile = path.join(wsDir, 'docs', 'SPEC.md');
      const secretFile = path.join(wsDir, '.env');
      const fullLines = [
        JSON.stringify({
          type: 'USER_INPUT',
          step_index: 1,
          content: '<ADDITIONAL_METADATA>meta</ADDITIONAL_METADATA><USER_REQUEST>请修复 password=hunter22 并检查代码</USER_REQUEST>'
        }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          step_index: 2,
          status: 'DONE',
          content: '收到，准备读取与编辑\n```js\nconst a = "你好世界";',
          tool_calls: [
            { id: 't1', name: 'edit_file', arguments: { Path: codeFile } },
            { id: 't2', name: 'read_file', arguments: { Path: specFile } },
            { id: 't3', name: 'read_file', arguments: { Path: secretFile } },
            { id: 't4', name: 'run_command', arguments: { toolSummary: 'Run tests', CommandLine: 'echo Bearer secretToken123' } }
          ]
        }),
        JSON.stringify({ type: 'TOOL_RESULT', step_index: 3, tool_call_id: 't1', status: 'DONE', error: 0, content: 'ok' }),
        JSON.stringify({ type: 'TOOL_RESULT', step_index: 4, tool_call_id: 't2', status: 'DONE', error: '', content: 'ok' }),
        JSON.stringify({ type: 'TOOL_RESULT', step_index: 5, tool_call_id: 't3', status: 'DONE', error: false, content: 'ok' }),
        JSON.stringify({ type: 'CHECKPOINT', step_index: 6, created_at: '2026-12-17T06:00:00Z' })
      ];
      const tLines = [
        JSON.stringify({ type: 'USER_INPUT', step_index: 1 }),
        JSON.stringify({ type: 'CHECKPOINT', step_index: 6, created_at: '2026-12-17T06:00:00Z' })
      ];
      return { tLines, fullLines };
    };

    const wsFiles = {
      'src/app.js': redactCorpus.join('\n'),
      'docs/SPEC.md': '# Spec\n```python\nprint("你好")\n',
      '.env': 'SECRET_KEY=should_never_be_restored'
    };

    const treePy = setupSessionTree(dirPy, cid, [], null, wsFiles);
    const treeRs = setupSessionTree(dirRs, cid, [], null, wsFiles);
    const dataPy = buildMainLines(treePy.wsDir);
    const dataRs = buildMainLines(treeRs.wsDir);
    fs.writeFileSync(treePy.tPath, dataPy.tLines.join('\n') + '\n', 'utf8');
    fs.writeFileSync(path.join(treePy.logsDir, 'transcript_full.jsonl'), dataPy.fullLines.join('\n') + '\n', 'utf8');
    fs.writeFileSync(treeRs.tPath, dataRs.tLines.join('\n') + '\n', 'utf8');
    fs.writeFileSync(path.join(treeRs.logsDir, 'transcript_full.jsonl'), dataRs.fullLines.join('\n') + '\n', 'utf8');

    const payloadPy = JSON.stringify({ transcriptPath: treePy.tPath, workspacePaths: [treePy.wsDir] });
    const payloadRs = JSON.stringify({ transcriptPath: treeRs.tPath, workspacePaths: [treeRs.wsDir] });

    // 同时测试小预算 (4096) 与大预算 (48000)
    const envBase = { AGY_REHYDRATE_INCLUDE_CMD: '1', AGY_REHYDRATE_MAX_BYTES: '4096' };
    const outPy = runPyHook(REHYDRATE_PY, payloadPy, { ...envBase, USERPROFILE: dirPy, HOME: dirPy });
    const outRs = runNativeHook('rehydrate', payloadRs, { ...envBase, USERPROFILE: dirRs, HOME: dirRs });

    // 将各自临时 workspace 前缀归一化后比对逐字节一致
    const normPy = outPy.split(treePy.wsDir.replace(/\\/g, '\\\\')).join('<WS>').split(treePy.wsDir).join('<WS>');
    const normRs = outRs.split(treeRs.wsDir.replace(/\\/g, '\\\\')).join('<WS>').split(treeRs.wsDir).join('<WS>');
    assert.equal(normRs, normPy, 'rehydrate output must match Python byte-for-byte');
    assert.ok(outRs.includes('[POST-COMPACT REHYDRATION v1 | checkpoint=6 | cp_uid='));
    assert.equal(outRs.includes('should_never_be_restored'), false, '.env must not be restored');
    assert.equal(outRs.includes('password=hunter22'), false, 'secret password must be redacted');
    assert.ok(outRs.includes('password=[REDACTED]'), 'redacted placeholder must appear');

    // 再次调用 -> 去重不重复注入
    assert.equal(runNativeHook('rehydrate', payloadRs, { USERPROFILE: dirRs, HOME: dirRs }), '{}\n');

    // T9 & T11 续扫 + 跨运行时交接：原生写完状态后追加新检查点，由 Python 续跑，反之亦然
    fs.appendFileSync(treeRs.tPath, JSON.stringify({ type: 'CHECKPOINT', step_index: 9, created_at: '2026-12-17T06:05:00Z' }) + '\n');
    fs.appendFileSync(
      path.join(treeRs.logsDir, 'transcript_full.jsonl'),
      JSON.stringify({ type: 'USER_INPUT', step_index: 8, content: '第二轮压缩前请求' }) + '\n' +
      JSON.stringify({ type: 'CHECKPOINT', step_index: 9, created_at: '2026-12-17T06:05:00Z' }) + '\n'
    );
    const outPyAfterRs = runPyHook(REHYDRATE_PY, payloadRs, { USERPROFILE: dirRs, HOME: dirRs });
    assert.ok(outPyAfterRs.includes('checkpoint=9'), 'Python should resume from native state seamlessly');
    assert.ok(outPyAfterRs.includes('第二轮压缩前请求'));

    // Python 写完状态后追加第 3 个检查点，由原生接棒
    fs.appendFileSync(treeRs.tPath, JSON.stringify({ type: 'CHECKPOINT', step_index: 12, created_at: '2026-12-17T06:10:00Z' }) + '\n');
    fs.appendFileSync(
      path.join(treeRs.logsDir, 'transcript_full.jsonl'),
      JSON.stringify({ type: 'USER_INPUT', step_index: 11, content: '第三轮由原生接棒' }) + '\n' +
      JSON.stringify({ type: 'CHECKPOINT', step_index: 12, created_at: '2026-12-17T06:10:00Z' }) + '\n'
    );
    const outRsAfterPy = runNativeHook('rehydrate', payloadRs, { USERPROFILE: dirRs, HOME: dirRs });
    assert.ok(outRsAfterPy.includes('checkpoint=12'), 'Native should resume from Python state seamlessly');
    assert.ok(outRsAfterPy.includes('第三轮由原生接棒'));

    // T10 /fork 父链溯源 + 冲突诊断对拍
    const forkPy = path.join(tmp, 'fork-py');
    const forkRs = path.join(tmp, 'fork-rs');
    const parentLines = [
      JSON.stringify({ type: 'USER_INPUT', step_index: 1, content: '父会话原始需求' }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 2, status: 'DONE', content: '父会话回复' })
    ];
    const childLines = [
      JSON.stringify({ type: 'USER_INPUT', step_index: 3, parentConversationId: 'parent-01', content: '子会话继续' }),
      JSON.stringify({ type: 'CHECKPOINT', step_index: 4, created_at: '2026-12-17T07:00:00Z' })
    ];
    setupSessionTree(forkPy, 'parent-01', parentLines, parentLines);
    const fChildPy = setupSessionTree(forkPy, 'child-01', childLines, childLines);
    setupSessionTree(forkRs, 'parent-01', parentLines, parentLines);
    const fChildRs = setupSessionTree(forkRs, 'child-01', childLines, childLines);

    const foPy = runPyHook(REHYDRATE_PY, JSON.stringify({ transcriptPath: fChildPy.tPath }), { USERPROFILE: forkPy, HOME: forkPy });
    const foRs = runNativeHook('rehydrate', JSON.stringify({ transcriptPath: fChildRs.tPath }), { USERPROFILE: forkRs, HOME: forkRs });
    assert.equal(foRs, foPy, '/fork ancestor chain output must match Python byte-for-byte');
    assert.ok(foRs.includes('--- [/fork parent-0 -> child-01 @ step 3] ---'));
    assert.ok(foRs.includes('父会话原始需求'));
  } finally {
    rmDirSafe(tmp);
  }
});

test('T15 & T16: attachment-scan images, text encodings, Chinese paths, and PDF page estimation', (t) => {
  if (!NATIVE_BIN_PATH) return t.skip('acv-native binary not built yet');
  const tmp = makeTmpDir('acv-attach-');
  try {
    const pngPath = path.join(tmp, '图1.png');
    const gifPath = path.join(tmp, 'anim.gif');
    const bmpOs2Path = path.join(tmp, 'os2.bmp');
    const bmpNegPath = path.join(tmp, 'neg.bmp');
    const jpgProgPath = path.join(tmp, 'prog-large-exif.jpg');
    const webpPath = path.join(tmp, 'vp8x.webp');
    const tiffLePath = path.join(tmp, 'le.tif');
    const tiffBePath = path.join(tmp, 'be.tiff');
    const emptyImgPath = path.join(tmp, 'empty.png');
    const utf8Path = path.join(tmp, '中文说明.txt');
    const utf16LePath = path.join(tmp, 'u16le.txt');
    const utf16BePath = path.join(tmp, 'u16be.txt');
    const pdfClassicPath = path.join(tmp, 'classic.pdf');
    const pdfObjStmPath = path.join(tmp, 'objstm.pdf');
    const pdfEncPath = path.join(tmp, 'enc.pdf');
    const pdfBadPath = path.join(tmp, 'bad.pdf');
    const officePath = path.join(tmp, 'sheet.xlsx');

    fs.writeFileSync(pngPath, createSamplePng(1920, 1080));
    fs.writeFileSync(gifPath, createSampleGif(320, 240));
    fs.writeFileSync(bmpOs2Path, createSampleBmp(400, 300, true));
    fs.writeFileSync(bmpNegPath, createSampleBmp(800, -600, false));
    fs.writeFileSync(jpgProgPath, createSampleJpeg(1024, 768, { sofMarker: 0xC2, appPaddingBytes: 80000 }));
    fs.writeFileSync(webpPath, createSampleWebpVp8x(1280, 720));
    fs.writeFileSync(tiffLePath, createSampleTiff(640, 480, false));
    fs.writeFileSync(tiffBePath, createSampleTiff(512, 512, true));
    fs.writeFileSync(emptyImgPath, Buffer.alloc(0));
    fs.writeFileSync(utf8Path, '\uFEFFHello 世界 12345', 'utf8');
    fs.writeFileSync(utf16LePath, Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from('ABC测试', 'utf16le')]));
    const bePairs = Buffer.from('HI', 'utf16le');
    for (let i = 0; i < bePairs.length; i += 2) { const tmpB = bePairs[i]; bePairs[i] = bePairs[i + 1]; bePairs[i + 1] = tmpB; }
    fs.writeFileSync(utf16BePath, Buffer.concat([Buffer.from([0xFE, 0xFF]), bePairs]));
    fs.writeFileSync(pdfClassicPath, createClassicPdf(3));
    fs.writeFileSync(pdfObjStmPath, createObjStmPdf(5));
    fs.writeFileSync(pdfEncPath, Buffer.from('%PDF-1.4\n1 0 obj << /Encrypt 2 0 R >> endobj\n%%EOF\n', 'ascii'));
    fs.writeFileSync(pdfBadPath, Buffer.from('not a pdf at all', 'ascii'));
    fs.writeFileSync(officePath, Buffer.from('fake xlsx', 'ascii'));

    const items = [
      { key: 'png', path: pngPath },
      { key: 'gif', path: gifPath },
      { key: 'bmpOs2', path: bmpOs2Path },
      { key: 'bmpNeg', path: bmpNegPath },
      { key: 'jpgProg', path: jpgProgPath },
      { key: 'webp', path: webpPath },
      { key: 'tiffLe', path: tiffLePath },
      { key: 'tiffBe', path: tiffBePath },
      { key: 'emptyImg', path: emptyImgPath },
      { key: 'utf8', path: utf8Path },
      { key: 'u16le', path: utf16LePath },
      { key: 'u16be', path: utf16BePath },
      { key: 'pdfClassic', path: pdfClassicPath },
      { key: 'pdfObjStm', path: pdfObjStmPath },
      { key: 'pdfEnc', path: pdfEncPath },
      { key: 'pdfBad', path: pdfBadPath },
      { key: 'office', path: officePath },
      { key: 'missingPath' }
    ];

    const resLines = spawnSync(NATIVE_BIN_PATH, ['attachment-scan', '--json-lines'], {
      input: JSON.stringify(items),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000
    });
    assert.equal(resLines.status, 0);
    const byKey = new Map(
      resLines.stdout.trim().split(/\r?\n/).map(l => {
        const obj = JSON.parse(l);
        return [obj.key, obj];
      })
    );

    assert.equal(byKey.get('png').dimensions, '1920×1080');
    assert.equal(byKey.get('png').low, 1548);
    assert.equal(byKey.get('gif').dimensions, '320×240');
    assert.equal(byKey.get('gif').low, 258);
    assert.equal(byKey.get('gif').high, 258);
    assert.equal(byKey.get('bmpOs2').dimensions, '400×300');
    assert.equal(byKey.get('bmpNeg').dimensions, '800×600');
    assert.equal(byKey.get('jpgProg').dimensions, '1024×768');
    assert.equal(byKey.get('webp').dimensions, '1280×720');
    assert.equal(byKey.get('tiffLe').dimensions, '640×480');
    assert.equal(byKey.get('tiffBe').dimensions, '512×512');
    assert.equal(byKey.get('emptyImg').dimensions, '图像');
    assert.equal(byKey.get('emptyImg').low, 258);
    assert.equal(byKey.get('utf8').status, 'parsed');
    assert.equal(byKey.get('utf8').chars, 14);
    assert.equal(byKey.get('u16le').chars, 5);
    assert.equal(byKey.get('u16be').chars, 2);
    assert.equal(byKey.get('pdfClassic').status, 'partial');
    assert.equal(byKey.get('pdfClassic').pages, 3);
    assert.equal(byKey.get('pdfClassic').low, 3 * 258);
    assert.equal(byKey.get('pdfClassic').high, 3 * 1120);
    assert.equal(byKey.get('pdfObjStm').status, 'partial');
    assert.equal(byKey.get('pdfObjStm').pages, 5);
    assert.equal(byKey.get('pdfEnc').status, 'unknown');
    assert.equal(byKey.get('pdfBad').status, 'unknown');
    assert.equal(byKey.get('office').status, 'unknown');
    assert.equal(byKey.get('missingPath').status, 'unknown');

    // 数组输出模式校验
    const resArr = spawnSync(NATIVE_BIN_PATH, ['attachment-scan'], {
      input: JSON.stringify([{ key: 'k1', path: gifPath }]),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000
    });
    assert.equal(resArr.status, 0);
    const parsedArr = JSON.parse(resArr.stdout);
    assert.equal(Array.isArray(parsedArr), true);
    assert.equal(parsedArr[0].dimensions, '320×240');

    // 与 Python 对拍文本统计结果
    if (PYTHON_EXE) {
      const pyRes = spawnSync(PYTHON_EXE, ['-X', 'utf8', ATTACH_PY, '--json-lines'], {
        input: JSON.stringify([{ key: 'u16le', path: utf16LePath }, { key: 'gif', path: gifPath }]),
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15000
      });
      assert.equal(pyRes.status, 0);
      const pyMap = new Map(pyRes.stdout.trim().split(/\r?\n/).map(l => {
        const o = JSON.parse(l);
        return [o.key, o];
      }));
      assert.deepEqual(byKey.get('u16le'), pyMap.get('u16le'));
      assert.deepEqual(byKey.get('gif'), pyMap.get('gif'));
    }
  } finally {
    rmDirSafe(tmp);
  }
});

test('T18, T19, T20, T21, T22: native hooks without Python, spaces/& path cmd execution, upgrade GC & restore', (t) => {
  if (!NATIVE_BIN_PATH) return t.skip('acv-native binary not built yet');
  const tmp = makeTmpDir('ag space & (x86) test-');
  try {
    const configDir = path.join(tmp, 'gemini-config');
    const stateDir = path.join(tmp, 'state');
    const geminiMdPath = path.join(tmp, 'GEMINI.md');
    const nativeProbe = makeNativeProbe(NATIVE_BIN_PATH);
    const noPython = () => ({ ok: false, command: null, executable: null, version: null });

    // 先写入一个第三方 Hook，确保不会被破坏
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'hooks.json'),
      JSON.stringify({ herdr: { enabled: true, PreInvocation: [{ type: 'command', command: 'herdr-cli' }] } }, null, 2) + '\n'
    );

    const commonOpts = {
      configDir,
      stateDir,
      geminiMdPath,
      _pythonProbe: noPython,
      _nativeProbe: nativeProbe
    };

    // 无 Python 环境开启回水
    const applyRh = rehydrate.applyRehydrate(commonOpts);
    assert.equal(applyRh.ok, true, `applyRehydrate failed: ${applyRh.error}`);
    assert.equal(applyRh.status.status, 'enabled');
    assert.equal(applyRh.status.runtime, 'native');
    assert.equal(applyRh.status.runtimeReady, true);
    assert.equal(applyRh.status.nativeBinaryOk, true);
    assert.equal(rehydrate.isNativeHookCommand(applyRh.status.command), true);
    assert.equal(
      rehydrate.commandTargetsScript(applyRh.status.command, applyRh.status.deployedScriptPath, process.platform),
      true
    );

    // T19: 经真实 cmd.exe /d /s /c (Windows) 执行含空格和 & 的原生命令
    if (process.platform === 'win32') {
      const execRes = spawnSync('cmd.exe', ['/d', '/s', '/c', applyRh.status.command], {
        input: '{}',
        encoding: 'utf8',
        windowsHide: true,
        timeout: 10000
      });
      assert.equal(execRes.status, 0, `cmd.exe exec failed: ${execRes.stderr}`);
      assert.equal(execRes.stdout.trim(), '{}');
    }

    // 路径含 % 或 ; 时 buildNativeHookCommand 返回 null
    assert.equal(
      rehydrate.buildNativeHookCommand('C:\\bad%dir\\acv-rehydrate-0123456789ab.exe', 'rehydrate', 'C:\\bad%dir\\rehydrate_after_compact.py', 'win32'),
      null
    );
    assert.equal(
      rehydrate.buildNativeHookCommand('C:\\bad;dir\\acv-rehydrate-0123456789ab.exe', 'rehydrate', 'C:\\bad;dir\\rehydrate_after_compact.py', 'win32'),
      null
    );

    // 删除 hooks 目录下二进制副本 -> broken + rehydrate.err.missingNativeBinary -> 再次 apply 修复
    const deployedBinPath = applyRh.status.nativeBinaryPath;
    assert.ok(fs.existsSync(deployedBinPath));
    fs.unlinkSync(deployedBinPath);
    const brokenSt = rehydrate.getRehydrateStatus(commonOpts);
    assert.equal(brokenSt.status, 'broken');
    assert.equal(brokenSt.errorKey, 'rehydrate.err.missingNativeBinary');
    const repaired = rehydrate.applyRehydrate(commonOpts);
    assert.equal(repaired.ok, true);
    assert.equal(repaired.status.status, 'enabled');

    // T21: 升级换名回收（模拟旧文件 + 垃圾文件）
    const hooksDir = path.join(configDir, 'hooks');
    const oldBin = path.join(hooksDir, `acv-rehydrate-aaaaaaaaaaaa${process.platform === 'win32' ? '.exe' : ''}`);
    const oldTrash = path.join(hooksDir, '.acv-trash-deadbeef.old');
    fs.writeFileSync(oldBin, 'old');
    fs.writeFileSync(oldTrash, 'trash');
    const gcAfter = rehydrate.applyRehydrate(commonOpts);
    assert.equal(gcAfter.ok, true);
    assert.equal(fs.existsSync(oldBin), false, 'old version native binary should be removed');
    assert.equal(fs.existsSync(oldTrash), false, 'old trash file should be cleaned');

    // 无 Python 开启防静默 Hook
    const applyNd = rehydrate.applyAntiSilenceNudge(commonOpts);
    assert.equal(applyNd.ok, true, `applyAntiSilenceNudge failed: ${applyNd.error}`);
    assert.equal(applyNd.status.status, 'enabled');
    assert.equal(applyNd.status.runtime, 'native');
    assert.equal(applyNd.status.nativeBinaryOk, true);

    // T22: 还原与关闭应清理对应原生二进制，保留第三方 herdr Hook
    const disNd = rehydrate.disableAntiSilenceNudge(commonOpts);
    assert.equal(disNd.ok, true);
    const leftNudgeBins = fs.readdirSync(hooksDir).filter(f => f.startsWith('acv-nudge-'));
    assert.deepEqual(leftNudgeBins, []);

    const restRh = rehydrate.restoreRehydrate(commonOpts);
    assert.equal(restRh.ok, true);
    const leftRhBins = fs.readdirSync(hooksDir).filter(f => f.startsWith('acv-rehydrate-'));
    assert.deepEqual(leftRhBins, []);

    const hooksFinal = JSON.parse(fs.readFileSync(path.join(configDir, 'hooks.json'), 'utf8'));
    assert.ok(hooksFinal.herdr, 'sibling herdr hook must remain untouched');
  } finally {
    rmDirSafe(tmp);
  }
});

test('T23 & T24: installNativeBinary security guards, MOTW strip, and release ZIP binary integrity', (t) => {
  if (!NATIVE_BIN_PATH) return t.skip('acv-native binary not built yet');
  const tmp = makeTmpDir('acv-inst-');
  try {
    const fakeSource = path.join(tmp, 'src');
    const stateDir = path.join(tmp, 'state');
    const keyDir = path.join(fakeSource, 'native', 'bin', NATIVE_KEY);
    fs.mkdirSync(keyDir, { recursive: true });
    const srcBin = path.join(keyDir, NATIVE_EXE);
    fs.writeFileSync(srcBin, fs.readFileSync(NATIVE_BIN_PATH));
    const expectedSha = sha256(fs.readFileSync(srcBin));

    // .asar 路径拒绝
    assert.equal(nativeBin.resolvePackagedNativeBinary(path.join(tmp, 'app.asar', 'dist')), null);

    // 清单哈希不符拒绝
    const mfPath = path.join(fakeSource, 'native', 'native-manifest.json');
    fs.writeFileSync(mfPath, JSON.stringify({
      schema: 1,
      binaries: { [NATIVE_KEY]: { sha256: '0'.repeat(64) } }
    }));
    const badRes = nativeBin.installNativeBinary({ sourceRoot: fakeSource, stateDir });
    assert.equal(badRes.ok, false);
    assert.equal(badRes.reason, 'manifest_mismatch');

    // 修正清单后正常落盘
    fs.writeFileSync(mfPath, JSON.stringify({
      schema: 1,
      binaries: { [NATIVE_KEY]: { sha256: expectedSha } }
    }));
    const okRes = nativeBin.installNativeBinary({ sourceRoot: fakeSource, stateDir });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.probeOk, true);
    assert.equal(okRes.sha256, expectedSha);
    assert.ok(fs.existsSync(okRes.path));
    if (process.platform === 'win32') {
      assert.equal(fs.existsSync(`${okRes.path}:Zone.Identifier`), false);
    }

    // 来源缺失时不删除已安装有效副本
    const emptySrc = path.join(tmp, 'empty-src');
    fs.mkdirSync(emptySrc, { recursive: true });
    const skipRes = nativeBin.installNativeBinary({ sourceRoot: emptySrc, stateDir });
    assert.equal(skipRes.ok, true);
    assert.equal(skipRes.skipped, true);
    assert.ok(fs.existsSync(okRes.path), 'existing binary must be preserved when source lacks binary');

    // T24: ZIP 打包验证无扩展名 POSIX 二进制不被 CRLF 破坏且权限位为 0o100755
    const fakePosixBin = Buffer.from([0x7F, 0x45, 0x4C, 0x46, 0x0D, 0x0A, 0x00, 0xFF]);
    const zipBuf = createReleaseZip(['native/bin/linux-x64/acv-native', 'native/native-manifest.json'], null, {
      fileOverrides: {
        'native/bin/linux-x64/acv-native': fakePosixBin,
        'native/native-manifest.json': JSON.stringify({ schema: 1, binaries: {} }) + '\n'
      }
    });
    // 解析中央目录外部属性与解压内容
    const cdOffset = zipBuf.readUInt32LE(zipBuf.length - 6);
    const extAttr = zipBuf.readUInt32LE(cdOffset + 38);
    const unixMode = extAttr >>> 16;
    assert.equal(unixMode, 0o100755, `expected 0o100755, got 0o${unixMode.toString(8)}`);

    const compSize = zipBuf.readUInt32LE(cdOffset + 20);
    const localOff = zipBuf.readUInt32LE(cdOffset + 42);
    const localNameLen = zipBuf.readUInt16LE(localOff + 26);
    const localExtraLen = zipBuf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    const inflated = zlib.inflateRawSync(zipBuf.subarray(dataStart, dataStart + compSize));
    assert.equal(inflated.equals(fakePosixBin), true, 'Unix binary bytes must not be altered by CRLF normalization');
  } finally {
    rmDirSafe(tmp);
  }
});

test('T26 & T27: fail-open malformed stdin and path security guards', (t) => {
  if (!NATIVE_BIN_PATH) return t.skip('acv-native binary not built yet');
  const badInputs = [
    '',
    '\uFEFF   \n',
    'not-json-at-all',
    '[1, 2, 3]',
    JSON.stringify({ transcriptPath: '\\\\server\\share\\t.jsonl' }),
    JSON.stringify({ transcriptPath: '\\\\?\\C:\\temp\\t.jsonl' }),
    JSON.stringify({ transcriptPath: 'relative/path/t.jsonl' }),
    JSON.stringify({ transcriptPath: 'C:\\temp\\..\\evil\\t.jsonl' }),
    JSON.stringify({ transcriptPath: 'C:\\temp\\CON\\t.jsonl' }),
    JSON.stringify({ transcriptPath: 'C:\\temp\\nul.txt' }),
    JSON.stringify({ conversationId: 'bad/cid' }),
    JSON.stringify({ conversationId: ' space ' })
  ];
  for (const sub of ['rehydrate', 'silent-nudge']) {
    for (const payload of badInputs) {
      const out = runNativeHook(sub, payload);
      assert.equal(out, '{}\n', `expected fail-open {} for sub=${sub}`);
    }
  }
});
