'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough, Writable } = require('node:stream');
const { Worker } = require('node:worker_threads');

const mcp = require('../lib/meter-mcp');
const accountsMod = require('../lib/meter-accounts');
const unlock = require('../lib/meter-context-unlock');
const { getStateDir } = require('../lib/asar-engine');

const UNLOCK_MODULE_PATH = require.resolve('../lib/meter-context-unlock');

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function buildMockAccountsState() {
  return {
    activeEmail: 'active.user@example.com',
    accounts: [
      {
        email: 'active.user@example.com',
        name: 'Active User',
        planTier: 'PRO',
        isActive: true,
        disabled: false
      },
      {
        email: 'backup.worker@example.com',
        name: 'Backup Worker',
        planTier: 'ULTRA',
        isActive: false,
        disabled: false
      }
    ]
  };
}

function buildMinimalPe64Buffer(markerByte, textSize = 1024) {
  const peOffset = 0x80;
  const optHeaderSize = 0xF0;
  const sectTableOffset = peOffset + 24 + optHeaderSize;
  const rawTextOffset = 0x400;
  const buf = Buffer.alloc(rawTextOffset + textSize, 0x00);

  buf.write('MZ', 0, 'ascii');
  buf.writeUInt32LE(peOffset, 0x3C);

  buf.write('PE\0\0', peOffset, 'ascii');
  buf.writeUInt16LE(0x8664, peOffset + 4);
  buf.writeUInt16LE(1, peOffset + 6);
  buf.writeUInt32LE(0x67000001, peOffset + 8);
  buf.writeUInt16LE(optHeaderSize, peOffset + 20);
  buf.writeUInt16LE(0x0022, peOffset + 22);

  const optOffset = peOffset + 24;
  buf.writeUInt16LE(0x020B, optOffset);
  buf.writeBigUInt64LE(0x140000000n, optOffset + 24);
  buf.writeUInt32LE(0x2000, optOffset + 56);

  buf.write('.text\0\0\0', sectTableOffset, 'ascii');
  buf.writeUInt32LE(textSize, sectTableOffset + 8);
  buf.writeUInt32LE(0x1000, sectTableOffset + 12);
  buf.writeUInt32LE(textSize, sectTableOffset + 16);
  buf.writeUInt32LE(rawTextOffset, sectTableOffset + 20);

  buf.fill(markerByte, rawTextOffset, rawTextOffset + textSize);
  return buf;
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function parseContentLengthFrames(raw) {
  const frames = [];
  let cursor = 0;
  while (cursor < raw.length) {
    const sep = raw.indexOf('\r\n\r\n', cursor);
    if (sep === -1) break;
    const hdr = raw.slice(cursor, sep);
    const m = hdr.match(/Content-Length:\s*(\d+)/i);
    if (!m) break;
    const len = Number(m[1]);
    const bodyStart = sep + 4;
    const body = Buffer.from(raw.slice(bodyStart), 'utf8').subarray(0, len).toString('utf8');
    frames.push(JSON.parse(body));
    cursor = bodyStart + body.length;
  }
  return frames;
}

test('R8-01.1: createMcpStdioTransport 支持超过 64B 的任意标准 Header-Name 前置行直达 Content-Length 并拒绝超安全整数长度', async () => {
  const input = new PassThrough();
  const outChunks = [];
  const output = new Writable({
    write(chunk, _enc, cb) {
      outChunks.push(chunk.toString('utf8'));
      cb();
    }
  });

  const transport = mcp.createMcpStdioTransport({
    input,
    output,
    maxFrameBytes: 512,
    accountsState: { accounts: [] }
  });

  try {
    const req1 = JSON.stringify({ jsonrpc: '2.0', id: 'hdr-over-64', method: 'ping' });
    const longHeaderName = 'X-Very-Long-Custom-Correlation-Trace-Header-Name-Exceeding-Sixty-Four-Bytes';
    assert.ok(longHeaderName.length > 64);
    const frame1 =
      `${longHeaderName}: trace-val-001\r\n` +
      `X-Client-Meta: acv-test\r\n` +
      `Content-Type: application/vscode-jsonrpc; charset=utf-8\r\n` +
      `Content-Length: ${Buffer.byteLength(req1, 'utf8')}\r\n\r\n` +
      req1;

    input.write(frame1.slice(0, 40));
    input.write(frame1.slice(40, 110));
    input.write(frame1.slice(110));

    const req2 = JSON.stringify({ jsonrpc: '2.0', id: 'after-long-hdr', method: 'ping' });
    input.write(`X-Trace-Short: ok\nContent-Length: ${Buffer.byteLength(req2, 'utf8')}\n\n${req2}`);

    await transport.flush();
    const frames = parseContentLengthFrames(outChunks.join(''));
    assert.equal(frames.length, 2);
    assert.equal(frames[0].id, 'hdr-over-64');
    assert.deepEqual(frames[0].result, {});
    assert.equal(frames[1].id, 'after-long-hdr');
    assert.deepEqual(frames[1].result, {});

    outChunks.length = 0;
    input.write('X-Trace-Overflow: 1\r\nContent-Length: 999999999999999999999999999999\r\n\r\n{}');
    await transport.flush();
    const overflowFrames = parseContentLengthFrames(outChunks.join(''));
    assert.equal(overflowFrames.length, 1);
    assert.equal(overflowFrames[0].error.code, -32600);
    assert.match(overflowFrames[0].error.message, /Invalid Content-Length header/i);
  } finally {
    transport.destroy();
    input.end();
  }
});

test('R8-01.2: createMcpStdioTransport 包体超过 maxFrameBytes * 4 时精确维护 discardBodyBytes，后续分片绝不失步并精准恢复下一合法帧', async () => {
  const input = new PassThrough();
  const outChunks = [];
  const output = new Writable({
    write(chunk, _enc, cb) {
      outChunks.push(chunk.toString('utf8'));
      cb();
    }
  });

  const maxFrameBytes = 300;
  const transport = mcp.createMcpStdioTransport({
    input,
    output,
    maxFrameBytes,
    accountsState: { accounts: [] }
  });

  try {
    const decoyFragment = 'Content-Length: 16\r\n\r\n{"jsonrpc":"2.0"}\n';
    const repeatCount = Math.ceil((maxFrameBytes * 6) / decoyFragment.length);
    const hugeBody = decoyFragment.repeat(repeatCount);
    const hugeLen = Buffer.byteLength(hugeBody, 'utf8');
    assert.ok(hugeLen > maxFrameBytes * 4);

    const validReq = JSON.stringify({ jsonrpc: '2.0', id: 'recovered-after-huge', method: 'ping' });
    const validFrame = `Content-Length: ${Buffer.byteLength(validReq, 'utf8')}\r\n\r\n${validReq}`;

    const fullOversizedHeader = `X-Large-Test: yes\r\nContent-Length: ${hugeLen}\r\n\r\n`;
    const bodyBuf = Buffer.from(hugeBody, 'utf8');

    input.write(Buffer.concat([Buffer.from(fullOversizedHeader, 'ascii'), bodyBuf.subarray(0, 200)]));
    input.write(bodyBuf.subarray(200, 900));
    input.write(bodyBuf.subarray(900, 1500));
    input.write(Buffer.concat([bodyBuf.subarray(1500), Buffer.from(validFrame, 'utf8')]));

    await transport.flush();

    const frames = parseContentLengthFrames(outChunks.join(''));
    assert.equal(frames.length, 2);
    assert.equal(frames[0].error.code, -32600);
    assert.match(frames[0].error.message, /Payload exceeds maximum frame size/i);
    assert.equal(frames[1].id, 'recovered-after-huge');
    assert.deepEqual(frames[1].result, {});
  } finally {
    transport.destroy();
    input.end();
  }
});

test('R8-01.3: launchIsolatedRemoteControlProcess 等待异步 spawn/error 微窗口结算并校验有效 PID，异步 ENOENT 真实返回 CLI_SPAWN_FAILED 且不假成功', async (t) => {
  const sandbox = makeSandboxDir('ag-r8-spawn-');
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

  const fakeHome = path.join(sandbox, 'home');
  const fakeStateDir = path.join(sandbox, 'state');
  const fakeWorkspace = path.join(sandbox, 'workspace');
  const fakeCliBin = path.join(sandbox, process.platform === 'win32' ? 'agy.exe' : 'agy');
  fs.mkdirSync(fakeHome, { recursive: true });
  fs.mkdirSync(fakeStateDir, { recursive: true });
  fs.mkdirSync(fakeWorkspace, { recursive: true });
  fs.writeFileSync(fakeCliBin, 'mock-cli', 'utf8');

  const mgr = accountsMod.createAccountsManager({
    stateDir: fakeStateDir,
    pluginSettingsDir: fakeStateDir,
    agDir: fakeStateDir
  });
  mgr.addAccountWithCredential({
    email: 'spawn.worker@gmail.com',
    name: 'Spawn Worker',
    accessToken: 'ya29.mock_access_token_r8',
    refreshToken: '1//mock_refresh_token_r8'
  });

  const baseLaunchOpts = {
    cliPath: fakeCliBin,
    workspacePath: fakeWorkspace,
    stateDir: fakeStateDir,
    homeDir: fakeHome,
    env: { PATH: '' },
    spawnSettleMs: 120
  };

  const asyncEnoentRes = await mcp.launchIsolatedRemoteControlProcess('spawn.worker@gmail.com', {
    ...baseLaunchOpts,
    _spawn: () => {
      const child = new EventEmitter();
      child.pid = undefined;
      child.unref = () => { };
      setTimeout(() => {
        const err = new Error('spawn agy ENOENT');
        err.code = 'ENOENT';
        child.emit('error', err);
      }, 10);
      return child;
    }
  });
  assert.equal(asyncEnoentRes.ok, false);
  assert.equal(asyncEnoentRes.code, 'CLI_SPAWN_FAILED');
  assert.match(asyncEnoentRes.error, /ENOENT/i);

  const noPidRes = await mcp.launchIsolatedRemoteControlProcess('spawn.worker@gmail.com', {
    ...baseLaunchOpts,
    _spawn: () => {
      const child = new EventEmitter();
      child.pid = 0;
      child.unref = () => { };
      setImmediate(() => child.emit('spawn'));
      return child;
    }
  });
  assert.equal(noPidRes.ok, false);
  assert.equal(noPidRes.code, 'CLI_SPAWN_FAILED');

  const syncThrowRes = await mcp.launchIsolatedRemoteControlProcess('spawn.worker@gmail.com', {
    ...baseLaunchOpts,
    _spawn: () => {
      const err = new Error('EACCES');
      err.code = 'EACCES';
      throw err;
    }
  });
  assert.equal(syncThrowRes.ok, false);
  assert.equal(syncThrowRes.code, 'CLI_SPAWN_FAILED');

  let unrefCalled = false;
  const okSpawnRes = await mcp.launchIsolatedRemoteControlProcess('spawn.worker@gmail.com', {
    ...baseLaunchOpts,
    _spawn: () => {
      const child = new EventEmitter();
      child.pid = 74561;
      child.unref = () => { unrefCalled = true; };
      setImmediate(() => child.emit('spawn'));
      return child;
    }
  });
  assert.equal(okSpawnRes.ok, true);
  assert.equal(okSpawnRes.launched, true);
  assert.equal(okSpawnRes.pid, 74561);
  assert.equal(unrefCalled, true);

  const instancesFile = path.join(fakeStateDir, mcp.REMOTE_CONTROL_INSTANCES_FILENAME);
  assert.equal(fs.existsSync(instancesFile), false);
});

test('R8-01.4: executeStopAccountRemoteControl 保留测试态护栏与 killFn 兼容，并在 Windows 下通过 taskkill /PID <pid> /T /F 清理子进程树', async (t) => {
  const sandbox = makeSandboxDir('ag-r8-stop-');
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

  const accountsState = buildMockAccountsState();
  const alivePids = new Set([93101]);
  const baseOpts = {
    allowRemoteSwitch: true,
    accountsState,
    stateDir: sandbox,
    isPidAliveFn: (pid) => alivePids.has(pid)
  };

  const launch1 = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    {
      ...baseOpts,
      launchCliFn: async () => ({ ok: true, launched: true, pid: 93101 })
    }
  );
  assert.equal(launch1.ok, true);
  assert.equal(launch1.pid, 93101);

  const blockedRes = await mcp.executeStopAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    { ...baseOpts, platform: 'win32' }
  );
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.code, 'BLOCKED_IN_TEST_MODE');

  const execCalls = [];
  const winStopRes = await mcp.executeStopAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    {
      ...baseOpts,
      platform: 'win32',
      _execFile: (cmd, args, opts, cb) => {
        execCalls.push({ cmd, args, opts });
        alivePids.delete(93101);
        cb(null, 'SUCCESS', '');
      }
    }
  );
  assert.equal(winStopRes.ok, true);
  assert.equal(winStopRes.stopped, true);
  assert.equal(winStopRes.clearedRecord, true);
  assert.equal(execCalls.length, 1);
  assert.equal(execCalls[0].cmd, 'taskkill');
  assert.deepEqual(execCalls[0].args, ['/PID', '93101', '/T', '/F']);
  assert.equal(execCalls[0].opts.windowsHide, true);

  const stateFilePath = path.join(sandbox, mcp.REMOTE_CONTROL_INSTANCES_FILENAME);
  const tableAfterWinStop = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
  assert.deepEqual(tableAfterWinStop.instances, {});

  alivePids.add(93102);
  const launch2 = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    {
      ...baseOpts,
      launchCliFn: async () => ({ ok: true, launched: true, pid: 93102 })
    }
  );
  assert.equal(launch2.ok, true);

  const customKills = [];
  const killFnRes = await mcp.executeStopAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    {
      ...baseOpts,
      platform: 'win32',
      killFn: async (pid, sig) => {
        customKills.push({ pid, sig });
        alivePids.delete(pid);
        return { ok: true };
      }
    }
  );
  assert.equal(killFnRes.ok, true);
  assert.equal(killFnRes.stopped, true);
  assert.deepEqual(customKills, [{ pid: 93102, sig: 'SIGTERM' }]);
});

test('R8-02.1: Worker 线程串行 Promise 队列隔离并发任务的 process.env，防止互相覆写与污染', async (t) => {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    t.skip('restoreUnlockAsync requires win32 or darwin');
    return;
  }

  const sandbox = makeSandboxDir('ag-r8-worker-serial-');
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

  const cases = [];
  for (let i = 0; i < 4; i += 1) {
    const caseDir = path.join(sandbox, `case-${i}`);
    const localAppData = path.join(caseDir, 'localappdata');
    const homeDir = path.join(caseDir, 'home');
    fs.mkdirSync(localAppData, { recursive: true });
    fs.mkdirSync(homeDir, { recursive: true });

    const origBuf = buildMinimalPe64Buffer(0x10 + i, 2048);
    const patchedBuf = buildMinimalPe64Buffer(0x90 + i, 2048);
    const targetPath = path.join(caseDir, `server-${i}.exe`);
    fs.writeFileSync(targetPath, patchedBuf);

    const prevLocalAppData = process.env.LOCALAPPDATA;
    const prevHome = process.env.HOME;
    const prevUserProfile = process.env.USERPROFILE;
    const prevXdg = process.env.XDG_STATE_HOME;
    let stateDir;
    try {
      process.env.LOCALAPPDATA = localAppData;
      process.env.HOME = homeDir;
      process.env.USERPROFILE = homeDir;
      process.env.XDG_STATE_HOME = localAppData;
      stateDir = getStateDir();
    } finally {
      if (prevLocalAppData === undefined) delete process.env.LOCALAPPDATA;
      else process.env.LOCALAPPDATA = prevLocalAppData;
      if (prevHome === undefined) delete process.env.HOME;
      else process.env.HOME = prevHome;
      if (prevUserProfile === undefined) delete process.env.USERPROFILE;
      else process.env.USERPROFILE = prevUserProfile;
      if (prevXdg === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = prevXdg;
    }

    const backupDir = path.join(stateDir, 'backups', 'context-unlock');
    fs.mkdirSync(backupDir, { recursive: true });
    const backupPath = path.join(backupDir, `orig-${i}.bak`);
    fs.writeFileSync(backupPath, origBuf);
    const manifest = {
      targetPath,
      backupPath,
      origSha256: sha256Hex(origBuf),
      peTimeDateStamp: 0x67000001,
      peSizeOfImage: 0x2000
    };
    fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest), 'utf8');

    cases.push({
      id: i + 1,
      targetPath,
      origSha256: sha256Hex(origBuf),
      env: {
        LOCALAPPDATA: localAppData,
        APPDATA: localAppData,
        HOME: homeDir,
        USERPROFILE: homeDir,
        XDG_STATE_HOME: localAppData,
        AG_METER_TEST_MODE: '1'
      }
    });
  }

  const worker = new Worker(UNLOCK_MODULE_PATH, {
    workerData: { agUnlockWorker: true }
  });
  t.after(async () => {
    try { await worker.terminate(); } catch { }
  });

  const receivedOrder = [];
  const replies = new Map();
  const allDone = new Promise((resolve, reject) => {
    worker.on('error', reject);
    worker.on('message', (msg) => {
      receivedOrder.push(msg.id);
      replies.set(msg.id, msg);
      if (replies.size === cases.length) resolve();
    });
  });

  for (const c of cases) {
    worker.postMessage({
      id: c.id,
      cmd: 'restore',
      payload: { options: { targetPath: c.targetPath } },
      env: c.env
    });
  }

  await allDone;

  assert.deepEqual(receivedOrder, [1, 2, 3, 4]);
  for (const c of cases) {
    const reply = replies.get(c.id);
    assert.equal(reply.ok, true);
    assert.equal(reply.result?.ok, true);
    const restoredSha = sha256Hex(fs.readFileSync(c.targetPath));
    assert.equal(restoredSha, c.origSha256);
  }
});

test('R8-02.2: 主线程 Worker 连续超时递增连续失败计数并触发熔断回退到主线程', async (t) => {
  const sandbox = makeSandboxDir('ag-r8-worker-cb-');
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

  const hangWorker = path.join(sandbox, 'hang-worker.cjs');
  fs.writeFileSync(
    hangWorker,
    "const { parentPort } = require('worker_threads'); parentPort.on('message', () => {});\n",
    'utf8'
  );
  const okWorker = path.join(sandbox, 'ok-worker.cjs');
  fs.writeFileSync(
    okWorker,
    "const { parentPort } = require('worker_threads'); parentPort.on('message', (m) => parentPort.postMessage({ id: m.id, ok: true, result: { ok: true, id: m.id } }));\n",
    'utf8'
  );

  const cachedModule = require.cache[UNLOCK_MODULE_PATH];
  delete require.cache[UNLOCK_MODULE_PATH];
  const isolatedUnlock = require('../lib/meter-context-unlock');
  t.after(() => {
    if (cachedModule) require.cache[UNLOCK_MODULE_PATH] = cachedModule;
  });

  const firstTimeout = await isolatedUnlock.runUnlockWorkerTask('analyze', {}, {
    _unlockWorkerScript: hangWorker,
    workerTimeoutMs: 80
  });
  assert.equal(firstTimeout, null);

  const recoveredOnce = await isolatedUnlock.runUnlockWorkerTask('analyze', {}, {
    _unlockWorkerScript: okWorker,
    workerTimeoutMs: 1000
  });
  assert.equal(recoveredOnce?._workerHandled, true);

  for (let i = 0; i < 3; i += 1) {
    const res = await isolatedUnlock.runUnlockWorkerTask('analyze', {}, {
      _unlockWorkerScript: hangWorker,
      workerTimeoutMs: 80
    });
    assert.equal(res, null);
  }

  const afterCircuitOpen = await isolatedUnlock.runUnlockWorkerTask('analyze', {}, {
    _unlockWorkerScript: okWorker,
    workerTimeoutMs: 1000
  });
  assert.equal(afterCircuitOpen, null);

  const dummyBin = path.join(sandbox, 'dummy.bin');
  fs.writeFileSync(dummyBin, Buffer.alloc(128, 0x41));
  const fallbackAnalysis = await isolatedUnlock.analyzeBinaryAsync(dummyBin, {
    forceRefresh: true,
    skipProcessCheck: true
  });
  assert.equal(fallbackAnalysis.status, 'unsupported');
  assert.equal(fallbackAnalysis.targetPath, dummyBin);
});

test('R8-02.3: Windows 下 unlockFileShaCache 读写键与 invalidateUnlockCache 统一规范化大小写，异盘符大小写命中清除', async (t) => {
  const sandbox = makeSandboxDir('ag-r8-sha-case-');
  t.after(() => {
    unlock.invalidateUnlockCache();
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  unlock.invalidateUnlockCache();
  const targetFile = path.join(sandbox, 'SampleTarget.EXE');
  fs.writeFileSync(targetFile, Buffer.alloc(128, 0x5A));

  const resolved = path.resolve(targetFile);
  const upperPath = process.platform === 'win32'
    ? resolved[0].toUpperCase() + resolved.slice(1).toUpperCase()
    : resolved;
  const lowerPath = process.platform === 'win32'
    ? resolved[0].toLowerCase() + resolved.slice(1).toLowerCase()
    : resolved;

  const r1 = unlock.analyzeBinary(upperPath, { forceRefresh: false, skipProcessCheck: true });
  assert.equal(r1.status, 'unsupported');
  assert.ok(r1.sha256 && r1.sha256.length === 64);

  const statsAfterFirst = unlock.getUnlockCacheStats();
  assert.equal(statsAfterFirst.fileShaEntries, 1);

  const r2 = await unlock.analyzeBinaryAsync(lowerPath, { forceRefresh: true, skipProcessCheck: true, useMainThread: true });
  assert.equal(r2.sha256, r1.sha256);

  const statsAfterLowerRead = unlock.getUnlockCacheStats();
  assert.equal(statsAfterLowerRead.fileShaEntries, 1);

  unlock.invalidateUnlockCache(lowerPath);
  const statsAfterInvalidate = unlock.getUnlockCacheStats();
  assert.equal(statsAfterInvalidate.fileShaEntries, 0);
  assert.equal(statsAfterInvalidate.staticEntries, 0);
});
