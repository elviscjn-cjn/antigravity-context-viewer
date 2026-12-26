'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');

const ROOT_DIR = path.resolve(__dirname, '..');
const { listSiblingMedia } = require('../lib/meter-media-preview');

const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

function makeTempDir(prefix) {
  const base = os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, prefix));
}

function rmDirSafe(dir) {
  try {
    const target = process.platform === 'win32' && !dir.startsWith('\\\\?\\')
      ? '\\\\?\\' + path.win32.resolve(dir)
      : dir;
    fs.rmSync(target, { recursive: true, force: true });
  } catch {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  }
}

function loadFreshMediaPreviewWithBuiltinMock(getBuiltinModuleImpl) {
  const targetId = require.resolve('../lib/meter-media-preview');
  const prevCached = require.cache[targetId];
  const prevGetBuiltin = process.getBuiltinModule;
  delete require.cache[targetId];
  process.getBuiltinModule = getBuiltinModuleImpl;
  try {
    const mod = require('../lib/meter-media-preview');
    return {
      mod,
      restore() {
        process.getBuiltinModule = prevGetBuiltin;
        if (prevCached) require.cache[targetId] = prevCached;
        else delete require.cache[targetId];
      }
    };
  } catch (err) {
    process.getBuiltinModule = prevGetBuiltin;
    if (prevCached) require.cache[targetId] = prevCached;
    throw err;
  }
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

  const isAllowedLicenseHeader = (txt, isBlock, startLine) => {
    return isBlock && startLine <= 3 && /Licensed under the MIT License/i.test(txt);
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
      const raw = code.slice(start, Math.min(len, i + 2));
      if (!isAllowedLicenseHeader(raw, true, cLine)) {
        hits.push({ line: cLine, kind: 'block', preview: raw.slice(0, 80) });
      }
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

test('W49-1 (1): Windows without node:ffi filters +H/+S siblings, preserves opened hidden/system target without cache pollution, and handles literal shell metacharacters', {
  skip: process.platform !== 'win32'
}, async (t) => {
  const root = makeTempDir('ag-w49-win-attr-');
  t.after(() => rmDirSafe(root));
  const attribExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'attrib.exe');

  const metaDir = path.join(root, 'Space 你好 %PATH% & (test) ^ !ok');
  fs.mkdirSync(metaDir, { recursive: true });
  const p1 = path.join(metaDir, 'pic_1.png');
  const p2Hidden = path.join(metaDir, 'pic_2.png');
  const p3System = path.join(metaDir, 'pic_3.png');
  const p4 = path.join(metaDir, 'pic_4 & (literal).png');
  for (const fp of [p1, p2Hidden, p3System, p4]) {
    fs.writeFileSync(fp, VALID_PNG);
  }
  fs.mkdirSync(path.join(metaDir, 'dir_as_image.png'));
  childProcess.execFileSync(attribExe, ['+H', p2Hidden], { windowsHide: true });
  childProcess.execFileSync(attribExe, ['+S', p3System], { windowsHide: true });

  const spawnRecords = [];
  const origSpawn = childProcess.spawn;
  childProcess.spawn = function recordSpawn(bin, args, opts) {
    spawnRecords.push({ bin, args: Array.isArray(args) ? args.slice() : args, opts });
    return origSpawn.apply(this, arguments);
  };
  try {
    const resHidden = await listSiblingMedia(p2Hidden);
    assert.equal(resHidden.ok, true);
    assert.deepEqual(resHidden.items.map((x) => x.name), ['pic_1.png', 'pic_2.png', 'pic_4 & (literal).png']);
    assert.equal(resHidden.index, 1);

    const resSystem = await listSiblingMedia(p3System);
    assert.equal(resSystem.ok, true);
    assert.deepEqual(resSystem.items.map((x) => x.name), ['pic_1.png', 'pic_3.png', 'pic_4 & (literal).png']);
    assert.equal(resSystem.index, 1);

    const resNormal = await listSiblingMedia(p1);
    assert.equal(resNormal.ok, true);
    assert.deepEqual(resNormal.items.map((x) => x.name), ['pic_1.png', 'pic_4 & (literal).png']);
    assert.equal(resNormal.index, 0);

    assert.equal(spawnRecords.length, 1);
    assert.equal(spawnRecords[0].opts.windowsHide, true);
    assert.equal(spawnRecords[0].opts.cwd, metaDir);
    assert.deepEqual(spawnRecords[0].args, ['/d', '/u', '/c', 'dir', '/b', '/a:-d-h-s-l']);
    assert.equal(Object.prototype.hasOwnProperty.call(spawnRecords[0].opts.env, 'DIRCMD'), false);
  } finally {
    childProcess.spawn = origSpawn;
  }

  const soleDir = path.join(root, 'sole-hidden');
  fs.mkdirSync(soleDir);
  const soleFile = path.join(soleDir, 'OnlyHidden.png');
  fs.writeFileSync(soleFile, VALID_PNG);
  childProcess.execFileSync(attribExe, ['+H', soleFile], { windowsHide: true });
  const soleRes = await listSiblingMedia(soleFile);
  assert.equal(soleRes.ok, true);
  assert.equal(soleRes.index, 0);
  assert.deepEqual(soleRes.items.map((x) => x.name), ['OnlyHidden.png']);
});

test('W49-1 (2): oversized directory (>4000 files) streams single-pass centered window and excludes hidden/system neighbors in default runtime', async (t) => {
  const bigDir = makeTempDir('ag-w49-bigdir-');
  t.after(() => rmDirSafe(bigDir));
  for (let i = 0; i < 4020; i += 1) {
    fs.writeFileSync(path.join(bigDir, `shot_${String(i).padStart(4, '0')}.png`), '');
  }
  const hiddenExtra = path.join(bigDir, 'shot_2099a.png');
  const systemExtra = path.join(bigDir, 'shot_2099b.png');
  fs.writeFileSync(hiddenExtra, '');
  fs.writeFileSync(systemExtra, '');
  if (process.platform === 'win32') {
    const attribExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'attrib.exe');
    childProcess.execFileSync(attribExe, ['+H', hiddenExtra], { windowsHide: true });
    childProcess.execFileSync(attribExe, ['+S', systemExtra], { windowsHide: true });
  }

  const target = path.join(bigDir, 'shot_2099.png');
  const spawnCalls = [];
  const origSpawn = childProcess.spawn;
  childProcess.spawn = function countSpawn(bin, args, opts) {
    spawnCalls.push({ bin, args, opts });
    return origSpawn.apply(this, arguments);
  };
  try {
    const res = await listSiblingMedia(target, { maxItems: 500 });
    assert.equal(res.ok, true);
    assert.equal(res.truncated, true);
    assert.equal(res.items.length, 500);
    assert.equal(res.index, 249);
    assert.equal(res.items[0].name, 'shot_1850.png');
    assert.equal(res.items[248].name, 'shot_2098.png');
    assert.equal(res.items[249].name, 'shot_2099.png');
    assert.equal(res.items[250].name, 'shot_2100.png');
    assert.equal(res.items[499].name, 'shot_2349.png');
    if (process.platform === 'win32') {
      assert.equal(spawnCalls.length, 1);
      assert.equal(spawnCalls[0].opts.windowsHide, true);
      assert.equal(res.items.some((x) => x.name === 'shot_2099a.png' || x.name === 'shot_2099b.png'), false);

      const hiddenRes = await listSiblingMedia(hiddenExtra, { maxItems: 500 });
      assert.equal(hiddenRes.ok, true);
      assert.equal(hiddenRes.truncated, true);
      assert.equal(hiddenRes.items.length, 500);
      assert.equal(hiddenRes.items[hiddenRes.index].name, 'shot_2099a.png');
      assert.equal(hiddenRes.items.some((x) => x.name === 'shot_2099b.png'), false);
    }
  } finally {
    childProcess.spawn = origSpawn;
  }
});

test('W49-1 (3): cmd.exe unavailable (invalid SystemRoot, sync throw, async ENOENT, stream error) smoothly falls back to opendir without uncaughtException', {
  skip: process.platform !== 'win32'
}, async (t) => {
  const uncaught = [];
  const onUncaught = (err) => { uncaught.push(err); };
  process.on('uncaughtException', onUncaught);
  t.after(() => process.removeListener('uncaughtException', onUncaught));

  const root = makeTempDir('ag-w49-fallback-');
  t.after(() => rmDirSafe(root));

  const makeCaseDir = (label) => {
    const d = path.join(root, label);
    fs.mkdirSync(d, { recursive: true });
    const a = path.join(d, 'alpha.png');
    const b = path.join(d, 'beta.png');
    fs.writeFileSync(a, VALID_PNG);
    fs.writeFileSync(b, VALID_PNG);
    return { d, a, b };
  };

  {
    const { a } = makeCaseDir('bad-sysroot');
    const prevSr = process.env.SystemRoot;
    const prevUpperSr = process.env.SYSTEMROOT;
    try {
      process.env.SystemRoot = 'Z:\\NonExistentW49Root';
      process.env.SYSTEMROOT = 'Z:\\NonExistentW49Root';
      const res = await listSiblingMedia(a);
      assert.equal(res.ok, true);
      assert.deepEqual(res.items.map((x) => x.name), ['alpha.png', 'beta.png']);
    } finally {
      if (prevSr === undefined) delete process.env.SystemRoot;
      else process.env.SystemRoot = prevSr;
      if (prevUpperSr === undefined) delete process.env.SYSTEMROOT;
      else process.env.SYSTEMROOT = prevUpperSr;
    }
  }

  {
    const { a } = makeCaseDir('unc-sysroot');
    const prevSr = process.env.SystemRoot;
    const prevUpperSr = process.env.SYSTEMROOT;
    const origSpawn = childProcess.spawn;
    let spawnCount = 0;
    childProcess.spawn = function guardSpawn() {
      spawnCount += 1;
      return origSpawn.apply(this, arguments);
    };
    try {
      process.env.SystemRoot = '\\\\evil-host\\share';
      process.env.SYSTEMROOT = '\\\\evil-host\\share';
      const res = await listSiblingMedia(a);
      assert.equal(res.ok, true);
      assert.equal(spawnCount, 0);
      assert.deepEqual(res.items.map((x) => x.name), ['alpha.png', 'beta.png']);
    } finally {
      childProcess.spawn = origSpawn;
      if (prevSr === undefined) delete process.env.SystemRoot;
      else process.env.SystemRoot = prevSr;
      if (prevUpperSr === undefined) delete process.env.SYSTEMROOT;
      else process.env.SYSTEMROOT = prevUpperSr;
    }
  }

  {
    const { a } = makeCaseDir('sync-throw');
    const origSpawn = childProcess.spawn;
    childProcess.spawn = function throwingSpawn() {
      const err = new Error('EPERM: spawn blocked');
      err.code = 'EPERM';
      throw err;
    };
    try {
      const res = await listSiblingMedia(a);
      assert.equal(res.ok, true);
      assert.deepEqual(res.items.map((x) => x.name), ['alpha.png', 'beta.png']);
    } finally {
      childProcess.spawn = origSpawn;
    }
  }

  {
    const { a } = makeCaseDir('async-enoent');
    const origSpawn = childProcess.spawn;
    childProcess.spawn = function asyncErrorSpawn() {
      const fake = new EventEmitter();
      fake.stdout = new PassThrough();
      fake.exitCode = null;
      fake.killed = false;
      fake.kill = () => { fake.killed = true; };
      setImmediate(() => {
        fake.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }));
        fake.stdout.end();
      });
      return fake;
    };
    try {
      const res = await listSiblingMedia(a);
      assert.equal(res.ok, true);
      assert.deepEqual(res.items.map((x) => x.name), ['alpha.png', 'beta.png']);
    } finally {
      childProcess.spawn = origSpawn;
    }
  }

  {
    let deepDir = root;
    for (let i = 0; i < 6; i += 1) {
      deepDir = path.join(deepDir, `long_seg_${i}_${'x'.repeat(42)}`);
    }
    fs.mkdirSync('\\\\?\\' + path.win32.resolve(deepDir), { recursive: true });
    const longA = path.join(deepDir, 'long_1.png');
    const longB = path.join(deepDir, 'long_2.png');
    fs.writeFileSync('\\\\?\\' + path.win32.resolve(longA), VALID_PNG);
    fs.writeFileSync('\\\\?\\' + path.win32.resolve(longB), VALID_PNG);
    assert.ok(longA.length > 260);

    const origSpawn = childProcess.spawn;
    let longSpawnCount = 0;
    childProcess.spawn = function guardLongSpawn() {
      longSpawnCount += 1;
      return origSpawn.apply(this, arguments);
    };
    try {
      const longRes = await listSiblingMedia(longA);
      assert.equal(longRes.ok, true);
      assert.equal(longSpawnCount, 0);
      assert.deepEqual(longRes.items.map((x) => x.name), ['long_1.png', 'long_2.png']);
    } finally {
      childProcess.spawn = origSpawn;
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(uncaught.length, 0);
});

test('W49-1 (4): optional node:ffi takes zero-spawn fast path when available and falls back cleanly to cmd.exe when unavailable', async (t) => {
  const dir = makeTempDir('ag-w49-ffi-dual-');
  t.after(() => rmDirSafe(dir));
  const f1 = path.join(dir, '01-visible.png');
  const f2 = path.join(dir, '02-hidden.png');
  const f3 = path.join(dir, '03-system.jpg');
  for (const fp of [f1, f2, f3]) fs.writeFileSync(fp, VALID_PNG);

  const origSpawn = childProcess.spawn;
  let ffiSpawnCount = 0;
  childProcess.spawn = function spyFfiSpawn() {
    ffiSpawnCount += 1;
    return origSpawn.apply(this, arguments);
  };
  const ffiHarness = loadFreshMediaPreviewWithBuiltinMock((id) => {
    if (id !== 'node:ffi') return undefined;
    return {
      dlopen(libName, spec) {
        assert.equal(libName, 'kernel32.dll');
        assert.deepEqual(spec, { GetFileAttributesW: { arguments: ['buffer'], return: 'uint32' } });
        return {
          functions: {
            GetFileAttributesW(buf) {
              const decoded = buf.toString('utf16le').replace(/\0+$/, '');
              const base = path.basename(decoded).toLowerCase();
              if (base === '02-hidden.png') return 0x2;
              if (base === '03-system.jpg') return 0x4;
              return 0x20;
            }
          }
        };
      }
    };
  });
  try {
    const res = await ffiHarness.mod.listSiblingMedia(f1);
    assert.equal(res.ok, true);
    if (process.platform === 'win32' && (process.arch === 'x64' || process.arch === 'arm64')) {
      assert.equal(ffiSpawnCount, 0);
      assert.deepEqual(res.items.map((x) => x.name), ['01-visible.png']);
    }
  } finally {
    ffiHarness.restore();
    childProcess.spawn = origSpawn;
  }

  if (process.platform === 'win32') {
    const attribExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'attrib.exe');
    childProcess.execFileSync(attribExe, ['+H', f2], { windowsHide: true });
    childProcess.execFileSync(attribExe, ['+S', f3], { windowsHide: true });

    const noFfiHarness = loadFreshMediaPreviewWithBuiltinMock(() => {
      throw new Error('ffi_unavailable');
    });
    try {
      const res = await noFfiHarness.mod.listSiblingMedia(f1);
      assert.equal(res.ok, true);
      assert.deepEqual(res.items.map((x) => x.name), ['01-visible.png']);
    } finally {
      noFfiHarness.restore();
    }
  }
});

test('W49-1 (5): lexical ordinary comment count is strictly 0 across lib/meter-media-preview.js and this test file', () => {
  const sampleLine = ['const x = 1; ', '/', '/ note'].join('');
  const sampleBlock = ['const y = ', '/', '* block *', '/ 2;'].join('');
  const sampleClean = 'const re = /^\\\\\\?\\\\/; const u = "http://127.0.0.1/a/*b*/";';
  assert.equal(scanJsOrdinaryComments(sampleLine).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleBlock).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleClean).length, 0);

  const audited = [
    'lib/meter-media-preview.js',
    'tests/meter-w49-media-preview-win32-hidden-and-stream.test.js'
  ];
  for (const rel of audited) {
    const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    const found = scanJsOrdinaryComments(src);
    assert.deepEqual(found, [], `${rel} must contain 0 ordinary JS comments, found: ${JSON.stringify(found)}`);
  }
});
