'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const accountsMod = require(path.join(ROOT_DIR, 'lib', 'meter-accounts.js'));
const nativeInstaller = require(path.join(ROOT_DIR, 'lib', 'native-plugin-installer.js'));
const hostGuard = require(path.join(ROOT_DIR, 'lib', 'host-guard.js'));

function makeIsolatedTempDir(prefix) {
  const baseTmp = os.tmpdir();
  fs.mkdirSync(baseTmp, { recursive: true });
  return fs.mkdtempSync(path.join(baseTmp, prefix));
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

test('W47-2 (1): probeSystemNodeCandidate 三条执行路径显式携带 windowsHide: true 且阻断外部 probeOpts 覆写', () => {
  assert.equal(typeof accountsMod.probeSystemNodeCandidate, 'function');

  let receivedSpawnOpts = null;
  const spawnOk = accountsMod.probeSystemNodeCandidate('mock-node', {
    probeOpts: { timeout: 1800, windowsHide: false },
    spawnSync: (_bin, _args, opts) => {
      receivedSpawnOpts = opts;
      return { status: 0, stdout: 'ok\n' };
    }
  });
  assert.equal(spawnOk, true);
  assert.ok(receivedSpawnOpts);
  assert.equal(receivedSpawnOpts.windowsHide, true);
  assert.equal(receivedSpawnOpts.timeout, 1800);

  let receivedExecOpts = null;
  const execOk = accountsMod.probeSystemNodeCandidate('mock-node', {
    probeOpts: { timeout: 2200, windowsHide: false },
    execFileSync: (_bin, _args, opts) => {
      receivedExecOpts = opts;
      return 'ok\n';
    }
  });
  assert.equal(execOk, true);
  assert.ok(receivedExecOpts);
  assert.equal(receivedExecOpts.windowsHide, true);
  assert.equal(receivedExecOpts.timeout, 2200);

  const builtinOk = accountsMod.probeSystemNodeCandidate(process.execPath, {
    probeOpts: { windowsHide: false }
  });
  assert.equal(builtinOk, true);

  for (const rel of ['lib/meter-accounts.js', 'lib/native-plugin-installer.js', 'lib/host-guard.js']) {
    const lines = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8').split(/\r?\n/);
    const callRe = /\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync)\s*\(\s*([^,\n)]+)/;
    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx];
      if (/\.exec\s*\(/.test(line)) continue;
      if (!callRe.test(line)) continue;
      if (/\bfunction\s+(?:spawn|exec)/.test(line) || /\.includes\s*\(/.test(line)) continue;
      const snippet = lines.slice(idx, Math.min(lines.length, idx + 12)).join('\n');
      assert.equal(
        /windowsHide\s*:\s*true/.test(snippet),
        true,
        `${rel}:${idx + 1} missing windowsHide: true -> ${line.trim()}`
      );
    }
  }
});

test('W47-2 (2): spawnDeferredAsarRestore 提前拦截缺失绝对 nodeBin 与 .asar 虚拟 nodeBin', (t) => {
  const root = makeIsolatedTempDir('ag-w47-deferred-node-guard-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const pendingPath = path.join(stateDir, '.pending-asar-restore.json');
  const payload = {
    targetAsar: path.join(root, 'app.asar'),
    backupPath: path.join(root, 'app.asar.bak'),
    expectedSha256: 'a'.repeat(64),
    stateDir
  };

  const missingAbsNode = path.join(root, 'missing-dir', 'node.exe');
  let spawnCalled = false;
  const resMissing = nativeInstaller.spawnDeferredAsarRestore(payload, {
    nodeBin: missingAbsNode,
    useWmi: false,
    _spawn: () => {
      spawnCalled = true;
      return { pid: 1001, on() {}, unref() {} };
    }
  });
  assert.equal(resMissing.ok, false);
  assert.equal(resMissing.pid, null);
  assert.equal(resMissing.errorCode, 'deferred_node_missing');
  assert.equal(spawnCalled, false);
  assert.equal(fs.existsSync(pendingPath), false);

  const resMissingNodePath = nativeInstaller.spawnDeferredAsarRestore(payload, {
    nodePath: missingAbsNode,
    useWmi: false
  });
  assert.equal(resMissingNodePath.ok, false);
  assert.equal(resMissingNodePath.pid, null);
  assert.equal(resMissingNodePath.errorCode, 'deferred_node_missing');
  assert.equal(fs.existsSync(pendingPath), false);

  const asarNode = 'D:\\fake\\resources\\app.asar\\bin\\node.exe';
  const resAsarNode = nativeInstaller.spawnDeferredAsarRestore(payload, {
    nodePath: asarNode,
    useWmi: false,
    _spawn: () => {
      spawnCalled = true;
      return { pid: 1002, on() {}, unref() {} };
    }
  });
  assert.equal(resAsarNode.ok, false);
  assert.equal(resAsarNode.pid, null);
  assert.equal(resAsarNode.errorCode, 'deferred_node_missing');
  assert.equal(spawnCalled, false);
  assert.equal(fs.existsSync(pendingPath), false);
});

test('W47-2 (3): spawnDeferredAsarRestore 在 .asar 虚拟脚本路径下优先回退 live-runtime 与插件目录真实脚本，缺失时安全拒绝', (t) => {
  const root = makeIsolatedTempDir('ag-w47-deferred-script-guard-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const pluginDir = path.join(root, 'plugin');
  const pendingPath = path.join(stateDir, '.pending-asar-restore.json');
  const asarScriptPath = 'D:\\fake\\resources\\app.asar\\lib\\native-plugin-installer.js';
  const payload = {
    targetAsar: path.join(root, 'app.asar'),
    backupPath: path.join(root, 'app.asar.bak'),
    expectedSha256: 'b'.repeat(64),
    stateDir
  };

  let spawnInvocations = [];
  const resNoExternal = nativeInstaller.spawnDeferredAsarRestore(payload, {
    nodeBin: process.execPath,
    scriptPath: asarScriptPath,
    pluginDir,
    useWmi: false,
    _spawn: (bin, args, opts) => {
      spawnInvocations.push({ bin, args, opts });
      return { pid: 2201, on() {}, unref() {} };
    }
  });
  assert.equal(resNoExternal.ok, false);
  assert.equal(resNoExternal.pid, null);
  assert.equal(resNoExternal.errorCode, 'deferred_script_in_asar');
  assert.equal(spawnInvocations.length, 0);
  assert.equal(fs.existsSync(pendingPath), false);

  const pluginCopy = path.join(pluginDir, 'native-plugin-installer.js');
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.writeFileSync(pluginCopy, 'module.exports = {};\n', 'utf8');

  const resFromPlugin = nativeInstaller.spawnDeferredAsarRestore(payload, {
    nodeBin: process.execPath,
    scriptPath: asarScriptPath,
    pluginDir,
    useWmi: false,
    _spawn: (bin, args, opts) => {
      spawnInvocations.push({ bin, args, opts });
      return { pid: 2202, on() {}, unref() {} };
    }
  });
  assert.equal(resFromPlugin.ok, true);
  assert.equal(resFromPlugin.pid, 2202);
  assert.equal(spawnInvocations.length, 1);
  assert.equal(path.resolve(spawnInvocations[0].args[0]), path.resolve(pluginCopy));
  assert.equal(spawnInvocations[0].opts.windowsHide, true);

  const liveRuntimeCopy = path.join(stateDir, 'live-runtime', 'native-plugin-installer.js');
  fs.mkdirSync(path.dirname(liveRuntimeCopy), { recursive: true });
  fs.writeFileSync(liveRuntimeCopy, 'module.exports = {};\n', 'utf8');

  spawnInvocations = [];
  const resFromLiveRuntime = nativeInstaller.spawnDeferredAsarRestore(payload, {
    nodeBin: process.execPath,
    scriptPath: asarScriptPath,
    pluginDir,
    useWmi: false,
    _spawn: (bin, args, opts) => {
      spawnInvocations.push({ bin, args, opts });
      return { pid: 2203, on() {}, unref() {} };
    }
  });
  assert.equal(resFromLiveRuntime.ok, true);
  assert.equal(resFromLiveRuntime.pid, 2203);
  assert.equal(spawnInvocations.length, 1);
  assert.equal(path.resolve(spawnInvocations[0].args[0]), path.resolve(liveRuntimeCopy));
  assert.equal(spawnInvocations[0].opts.windowsHide, true);
});

test('W47-2 (4): spawnDeferredAsarRestore 真实 spawn 分支与注入分支遭遇异步 ENOENT 均保持 0 uncaughtException', async (t) => {
  const root = makeIsolatedTempDir('ag-w47-deferred-enoent-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const uncaughtErrors = [];
  const onUncaught = (err) => { uncaughtErrors.push(err); };
  process.on('uncaughtException', onUncaught);
  t.after(() => process.removeListener('uncaughtException', onUncaught));

  const stateDir = path.join(root, 'state');
  const pendingPath = path.join(stateDir, '.pending-asar-restore.json');
  const payload = {
    targetAsar: path.join(root, 'app.asar'),
    backupPath: path.join(root, 'app.asar.bak'),
    expectedSha256: 'c'.repeat(64),
    stateDir
  };

  const resRealEnoent = nativeInstaller.spawnDeferredAsarRestore(payload, {
    nodeBin: 'ag-w47-nonexistent-deferred-node-bin',
    useWmi: false
  });
  assert.equal(resRealEnoent.ok, false);
  assert.equal(resRealEnoent.pid, null);
  assert.equal(resRealEnoent.errorCode, 'deferred_spawn_failed');
  assert.equal(fs.existsSync(pendingPath), false);

  let fakeChild = null;
  const resMockAsyncErr = nativeInstaller.spawnDeferredAsarRestore(payload, {
    nodeBin: process.execPath,
    useWmi: false,
    _spawn: () => {
      fakeChild = new EventEmitter();
      fakeChild.pid = null;
      fakeChild.unref = () => {};
      setImmediate(() => {
        const err = Object.assign(new Error('spawn mock ENOENT'), { code: 'ENOENT' });
        fakeChild.emit('error', err);
      });
      return fakeChild;
    }
  });
  assert.equal(resMockAsyncErr.ok, false);
  assert.equal(resMockAsyncErr.pid, null);
  assert.equal(resMockAsyncErr.errorCode, 'deferred_spawn_failed');
  assert.equal(fs.existsSync(pendingPath), false);

  await new Promise((resolve) => setTimeout(resolve, 90));
  assert.equal(uncaughtErrors.length, 0);
});

test('W47-2 (5): spawnPersistentGuardDaemon 在 .asar 虚拟路径、缺失绝对路径与未知 PATH 命令下均返回明确 errorCode 且 0 uncaughtException', async (t) => {
  const root = makeIsolatedTempDir('ag-w47-host-guard-enoent-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const uncaughtErrors = [];
  const onUncaught = (err) => { uncaughtErrors.push(err); };
  process.on('uncaughtException', onUncaught);
  t.after(() => process.removeListener('uncaughtException', onUncaught));

  const stateDirAsar = path.join(root, 'state-asar');
  fs.mkdirSync(stateDirAsar, { recursive: true });
  const resAsarCli = hostGuard.spawnPersistentGuardDaemon({
    stateDir: stateDirAsar,
    sourceDir: 'D:\\fake\\resources\\app.asar',
    useWmi: false
  });
  assert.equal(resAsarCli.ok, false);
  assert.equal(resAsarCli.pid, null);
  assert.equal(resAsarCli.errorCode, 'guard_runtime_cli_missing');

  const stateDirReady = path.join(root, 'state-ready');
  const liveCli = path.join(stateDirReady, 'live-runtime', 'cli.js');
  fs.mkdirSync(path.dirname(liveCli), { recursive: true });
  fs.writeFileSync(liveCli, 'module.exports = {};\n', 'utf8');

  const resMissingAbsNode = hostGuard.spawnPersistentGuardDaemon({
    stateDir: stateDirReady,
    nodePath: path.join(stateDirReady, 'runtime', 'node.exe'),
    skipRuntimeSync: true,
    useWmi: false
  });
  assert.equal(resMissingAbsNode.ok, false);
  assert.equal(resMissingAbsNode.pid, null);
  assert.equal(resMissingAbsNode.errorCode, 'guard_node_missing');

  const missingElectronAbs = path.join(root, 'missing-host', 'Antigravity.exe');
  const resMissingElectronAbs = hostGuard.spawnPersistentGuardDaemon({
    stateDir: stateDirReady,
    nodePath: missingElectronAbs,
    homeDir: path.join(root, 'empty-home'),
    env: {
      PATH: '',
      Path: '',
      ProgramFiles: path.join(root, 'empty-pf'),
      'ProgramFiles(x86)': path.join(root, 'empty-pf86'),
      LOCALAPPDATA: path.join(root, 'empty-localappdata')
    },
    _isElectron: true,
    _execPath: missingElectronAbs,
    skipRuntimeSync: true,
    useWmi: false
  });
  assert.equal(resMissingElectronAbs.ok, false);
  assert.equal(resMissingElectronAbs.pid, null);
  assert.equal(resMissingElectronAbs.errorCode, 'guard_node_missing');

  const resAsarNode = hostGuard.spawnPersistentGuardDaemon({
    stateDir: stateDirReady,
    nodePath: 'D:\\fake\\resources\\app.asar\\node.exe',
    skipRuntimeSync: true,
    useWmi: false
  });
  assert.equal(resAsarNode.ok, false);
  assert.equal(resAsarNode.pid, null);
  assert.equal(resAsarNode.errorCode, 'guard_node_missing');

  const resUnknownPathBin = hostGuard.spawnPersistentGuardDaemon({
    stateDir: stateDirReady,
    nodePath: 'ag-w47-nonexistent-guard-node-bin',
    skipRuntimeSync: true,
    useWmi: false
  });
  assert.equal(resUnknownPathBin.ok, false);
  assert.equal(resUnknownPathBin.pid, null);
  assert.equal(resUnknownPathBin.errorCode, 'guard_spawn_failed');
  assert.ok(typeof resUnknownPathBin.error === 'string' && resUnknownPathBin.error.length > 0);

  await new Promise((resolve) => setTimeout(resolve, 90));
  assert.equal(uncaughtErrors.length, 0);
});

test('W47-2 (6): 改动模块与本回归测试文件词法级普通注释计数为 0', () => {
  const sampleLine = ['const a = 1; ', '/', '/ note'].join('');
  const sampleBlock = ['const b = ', '/', '* block *', '/ 2;'].join('');
  const sampleClean = 'const url = "https://example.com/a/*b*/"; const re = /\\.asar(?:[\\\\/]|$)/i;';
  assert.equal(scanJsOrdinaryComments(sampleLine).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleBlock).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleClean).length, 0);

  const auditedFiles = [
    'lib/meter-accounts.js',
    'lib/native-plugin-installer.js',
    'lib/host-guard.js',
    'tests/meter-w47-windows-hide-and-spawn-enoent-guard.test.js'
  ];

  for (const rel of auditedFiles) {
    const abs = path.join(ROOT_DIR, rel);
    const src = fs.readFileSync(abs, 'utf8');
    const found = scanJsOrdinaryComments(src);
    assert.deepEqual(found, [], `${rel} contains ordinary JS comments: ${JSON.stringify(found)}`);
  }
});
