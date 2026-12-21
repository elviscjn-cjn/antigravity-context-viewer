'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const cliUi = require('../lib/meter-cli-ui');
const cliLauncher = require('../lib/meter-cli-launcher');
const nativeBin = require('../lib/native-bin');
const macUtils = require('../lib/macos-binary-utils');
const contextUnlock = require('../lib/meter-context-unlock');
const enhance = require('../lib/meter-enhance');
const pluginInstaller = require('../lib/native-plugin-installer');

function makeTempDir(prefix = 'acv-w5h-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createMockGoBinary(options = {}) {
  const isPatched = options.isPatched === true;
  const peTimeDateStamp = options.peTimeDateStamp ?? 0x67101122;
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
  const clampPatch = Buffer.concat([Buffer.from('89d6', 'hex'), Buffer.alloc(12, 0x90)]);
  const defOrig = Buffer.from('c7400c00e80300', 'hex');

  const fn3aOff = textOff + 0x100;
  buf.set(isPatched ? clampPatch : clampOrig, fn3aOff + 0x20);
  buf.set(defOrig, fn3aOff + 0x60);

  const fn3bOff = textOff + 0x300;
  const callDisp = 0x500 - (0x300 + 0x10 + 5);
  buf[fn3bOff + 0x10] = 0xe8;
  buf.writeInt32LE(callDisp, fn3bOff + 0x11);
  buf[fn3bOff + 0x15] = 0x84;
  buf[fn3bOff + 0x16] = 0xc0;
  if (isPatched) {
    buf.fill(0x90, fn3bOff + 0x17, fn3bOff + 0x19);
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
  buf.write(name1, fnstart, 'ascii');
  buf.write(name2, fnstart + name1.length, 'ascii');
  buf.write(name3, fnstart + name1.length + name2.length, 'ascii');

  const pclnArray = pclnBase + 0x400;
  const recBase = pclnBase + 0x800;

  buf.writeUInt32LE(0x100, pclnArray + 0);
  buf.writeUInt32LE(0x800 - 0x400, pclnArray + 4);
  buf.writeUInt32LE(0x300, pclnArray + 8);
  buf.writeInt32LE(0, recBase + 0);
  buf.writeInt32LE(0, recBase + 4);

  buf.writeUInt32LE(0x300, pclnArray + 8);
  buf.writeUInt32LE(0x820 - 0x400, pclnArray + 12);
  buf.writeUInt32LE(0x500, pclnArray + 16);
  buf.writeInt32LE(0, recBase + 0x20);
  buf.writeInt32LE(name1.length, recBase + 0x24);

  buf.writeUInt32LE(0x500, pclnArray + 16);
  buf.writeUInt32LE(0x840 - 0x400, pclnArray + 20);
  buf.writeUInt32LE(0x700, pclnArray + 24);
  buf.writeInt32LE(0, recBase + 0x40);
  buf.writeInt32LE(name1.length + name2.length, recBase + 0x44);

  return buf;
}

function createTrackingFs({ failOnSyncReadChunk = 0, failOnAsyncReadChunk = 0 } = {}) {
  let openSyncCount = 0;
  let closeSyncCount = 0;
  let readSyncBytes = 0;
  let syncReadCalls = 0;

  let openAsyncCount = 0;
  let closeAsyncCount = 0;
  let readAsyncBytes = 0;
  let asyncReadCalls = 0;

  const activeSyncFds = new Set();
  const activeAsyncFds = new Set();

  return {
    getStats: () => ({
      openSyncCount,
      closeSyncCount,
      readSyncBytes,
      activeSyncFds: activeSyncFds.size,
      openAsyncCount,
      closeAsyncCount,
      readAsyncBytes,
      activeAsyncFds: activeAsyncFds.size
    }),
    existsSync: (p) => fs.existsSync(p),
    statSync: (p) => fs.statSync(p),
    openSync: (p, flags) => {
      const fd = fs.openSync(p, flags);
      openSyncCount++;
      activeSyncFds.add(fd);
      return fd;
    },
    readSync: (fd, buf, offset, length, position) => {
      syncReadCalls++;
      if (failOnSyncReadChunk > 0 && syncReadCalls >= failOnSyncReadChunk) {
        const err = new Error('simulated EIO sync read error');
        err.code = 'EIO';
        throw err;
      }
      const n = fs.readSync(fd, buf, offset, length, position);
      readSyncBytes += Math.max(0, n);
      return n;
    },
    closeSync: (fd) => {
      closeSyncCount++;
      activeSyncFds.delete(fd);
      return fs.closeSync(fd);
    },
    promises: {
      stat: (p) => fs.promises.stat(p),
      open: async (p, flags) => {
        const fh = await fs.promises.open(p, flags);
        const token = fh.fd;
        openAsyncCount++;
        activeAsyncFds.add(token);
        return {
          fd: token,
          read: async (buf, offset, length, position) => {
            asyncReadCalls++;
            if (failOnAsyncReadChunk > 0 && asyncReadCalls >= failOnAsyncReadChunk) {
              const err = new Error('simulated EIO async read error');
              err.code = 'EIO';
              throw err;
            }
            const res = await fh.read(buf, offset, length, position);
            readAsyncBytes += Math.max(0, res.bytesRead || 0);
            return res;
          },
          close: async () => {
            closeAsyncCount++;
            activeAsyncFds.delete(token);
            return fh.close();
          }
        };
      }
    }
  };
}

test('W5-H 1: meter-cli-ui 极窄终端 cols=10/0/负值无 RangeError 崩溃、CJK 双宽字符对齐与宽度缓存快速路径', async (t) => {
  cliUi.clearTerminalWidthCache();

  // 1. safeRepeat 边界防护
  assert.equal(cliUi.safeRepeat('█', 0), '');
  assert.equal(cliUi.safeRepeat('█', -15), '');
  assert.equal(cliUi.safeRepeat('█', NaN), '');
  assert.equal(cliUi.safeRepeat('█', Infinity), '');
  assert.equal(cliUi.safeRepeat('█', 3.9), '███');

  // 2. 纯可见 ASCII 快速路径与 CJK 双宽缓存命中
  assert.equal(cliUi.getTerminalDisplayWidth('gemini-4-carbon-high'), 20);
  const afterAscii = cliUi.getTerminalWidthCacheStats();
  assert.equal(afterAscii.asciiFastHits, 1);
  assert.equal(afterAscii.size, 0, '纯可见 ASCII 走 O(n) 字符码快速路径，不占用宽字符缓存表');

  const cjkSample = '\x1b[36m中文会话看板\x1b[0m · 128K';
  const w1 = cliUi.getTerminalDisplayWidth(cjkSample);
  assert.equal(w1, 6 * 2 + 7);
  const afterMiss = cliUi.getTerminalWidthCacheStats();
  assert.equal(afterMiss.misses, 1);
  assert.equal(afterMiss.hits, 0);

  const w2 = cliUi.getTerminalDisplayWidth(cjkSample);
  assert.equal(w2, w1);
  const afterHit = cliUi.getTerminalWidthCacheStats();
  assert.equal(afterHit.hits, 1);
  assert.equal(afterHit.misses, 1);

  // 3. 极窄终端 cols = -10, 0, 1, 5, 10, 20, 39 进度条、单元格填充、表格与完整终端面板渲染
  const mockSessions = [
    {
      sessionId: '11111111-2222-4333-8444-555555555555',
      shortId: '11111111',
      cwd: '/workspace/前端重构项目',
      modelLabel: 'Gemini 4 Carbon',
      contextPercent: 83.6,
      status: 'active'
    },
    {
      sessionId: '66666666-7777-4888-8999-000000000000',
      shortId: '66666666',
      cwd: '/workspace/backend-core',
      modelLabel: 'Gemini 3.8 Flash',
      contextPercent: 12.1,
      status: 'idle'
    }
  ];

  for (const cols of [-10, 0, 1, 3, 5, 10, 18, 24, 35, 39, 80, 120]) {
    for (const ansi of [false, true]) {
      const bar = cliUi.renderTerminalProgressBar(83.6, { columns: cols, ansi });
      const table = cliUi.formatTerminalTable(
        [
          ['中文工作区名称很长测试', 'Gemini 4 Carbon', '84%', '运行中'],
          ['core-engine', 'Flash', '12%', '空闲']
        ],
        { columns: cols, headers: ['工作区', '模型', '占用', '状态'] }
      );
      const board = cliUi.renderCliTerminalDashboard(mockSessions, { columns: cols, ansi });

      if (cols <= 0) {
        assert.equal(bar, '');
        assert.equal(table, '');
        assert.equal(board, '');
      } else {
        assert.ok(cliUi.getTerminalDisplayWidth(bar) <= cols, `bar width exceeded cols=${cols}`);
        for (const line of table.split('\n')) {
          assert.ok(cliUi.getTerminalDisplayWidth(line) <= cols, `table line exceeded cols=${cols}: "${line}"`);
        }
        for (const line of board.split('\n')) {
          assert.ok(cliUi.getTerminalDisplayWidth(line) <= cols, `dashboard line exceeded cols=${cols}: "${line}"`);
        }
      }
    }
  }

  // 4. 截断含 ANSI 颜色的 CJK 文本自动补齐 reset 且不撕裂双宽字符
  const truncatedAnsi = cliUi.truncateTerminalText('\x1b[32m上下文窗口监控面板\x1b[0m', 7);
  assert.ok(cliUi.getTerminalDisplayWidth(truncatedAnsi) <= 7);
  assert.ok(truncatedAnsi.endsWith('\x1b[0m'));

  // 5. HTTP /api/terminal 路由对 cols=10 与 cols=0 正常返回 HTTP 200
  const tmpDir = makeTempDir('acv-w5h-ui-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const srv = await cliUi.startCliUiServer({
    port: 0,
    noOpen: true,
    stateDir: path.join(tmpDir, 'state'),
    agCliDir: path.join(tmpDir, 'cli'),
    agDir: path.join(tmpDir, 'ag')
  });
  t.after(() => srv.close());

  const fetchText = (qs) => new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${srv.port}/api/terminal?${qs}`, { agent: false }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });

  const r10 = await fetchText('cols=10&ansi=1');
  assert.equal(r10.status, 200);
  assert.ok(cliUi.getTerminalDisplayWidth(r10.body) <= 10);

  const r0 = await fetchText('cols=0');
  assert.equal(r0.status, 200);
  assert.equal(r0.body, '');
});

test('W5-H 2: native-bin 二进制探测按 (binaryPath, mtimeMs, size) 缓存复用与文件变更即时失效', (t) => {
  const tmpDir = makeTempDir('acv-w5h-nativebin-');
  t.after(() => {
    nativeBin.clearNativeCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  nativeBin.clearNativeCaches();
  const key = nativeBin.getNativePlatformKey();
  assert.ok(key, 'current test platform should map to a supported native platform key');

  const exeName = nativeBin.getNativeExeName();
  const pkgBinDir = path.join(tmpDir, 'pkg', 'native', 'bin', key);
  fs.mkdirSync(pkgBinDir, { recursive: true });
  const fakeBinPath = path.join(pkgBinDir, exeName);
  const v1Bytes = Buffer.from('mock-acv-native-binary-v1');
  fs.writeFileSync(fakeBinPath, v1Bytes);

  let probeSpawnCount = 0;
  let currentEngineVer = '1.0.0';
  const mockProbeExec = (_file, args, opts) => {
    probeSpawnCount++;
    assert.deepEqual(args, ['version', '--json']);
    assert.equal(opts.windowsHide, true);
    return JSON.stringify({
      name: 'acv-native',
      engineVersion: currentEngineVer,
      productVersion: '1.0.77',
      protocol: nativeBin.NATIVE_PROTOCOL,
      capabilities: [nativeBin.CAP_REHYDRATE, nativeBin.CAP_ATTACH],
      parityPins: {}
    }) + '\n';
  };

  // 首次探测触发 1 次子进程，后续相同 (mtimeMs, size) 命中进程级缓存
  const p1 = nativeBin.probeNativeBinary(fakeBinPath, { _execFileSync: mockProbeExec });
  const p2 = nativeBin.probeNativeBinary(fakeBinPath, { _execFileSync: mockProbeExec });
  const p3 = nativeBin.probeNativeBinary(fakeBinPath, { _execFileSync: mockProbeExec });
  assert.equal(p1.ok, true);
  assert.equal(p2.ok, true);
  assert.equal(p3.info.engineVersion, '1.0.0');
  assert.equal(probeSpawnCount, 1);

  // 修改二进制内容与大小，缓存立即失效并重新探测新版本
  currentEngineVer = '1.1.0';
  fs.writeFileSync(fakeBinPath, Buffer.from('mock-acv-native-binary-v2-updated-payload'));
  const p4 = nativeBin.probeNativeBinary(fakeBinPath, { _execFileSync: mockProbeExec });
  const p5 = nativeBin.probeNativeBinary(fakeBinPath, { _execFileSync: mockProbeExec });
  assert.equal(p4.ok, true);
  assert.equal(p4.info.engineVersion, '1.1.0');
  assert.equal(p5.info.engineVersion, '1.1.0');
  assert.equal(probeSpawnCount, 2);

  // 仅更新 mtimeMs 也立即触发重新探测
  currentEngineVer = '1.2.0';
  const futureDate = new Date(Date.now() + 10_000);
  fs.utimesSync(fakeBinPath, futureDate, futureDate);
  const p6 = nativeBin.probeNativeBinary(fakeBinPath, { _execFileSync: mockProbeExec });
  assert.equal(p6.info.engineVersion, '1.2.0');
  assert.equal(probeSpawnCount, 3);

  // resolvePackagedNativeBinary 与 getInstalledNative 元数据缓存复用与篡改检测
  const pkgRoot = path.join(tmpDir, 'pkg');
  const r1 = nativeBin.resolvePackagedNativeBinary(pkgRoot);
  const r2 = nativeBin.resolvePackagedNativeBinary(pkgRoot);
  assert.ok(r1 && r2);
  assert.equal(r1.sha256, r2.sha256);

  const stateDir = path.join(tmpDir, 'state');
  const binOutDir = path.join(stateDir, 'bin');
  fs.mkdirSync(binOutDir, { recursive: true });
  const ext = process.platform === 'win32' ? '.exe' : '';
  const installedFile = `acv-native-${r1.sha256.slice(0, 12)}${ext}`;
  const installedPath = path.join(binOutDir, installedFile);
  fs.copyFileSync(fakeBinPath, installedPath);
  fs.writeFileSync(path.join(binOutDir, 'native-manifest.json'), JSON.stringify({
    schema: 1,
    key,
    file: installedFile,
    sha256: r1.sha256,
    engineVersion: '1.2.0',
    protocol: nativeBin.NATIVE_PROTOCOL,
    capabilities: [nativeBin.CAP_ATTACH],
    parityPins: {},
    probeOk: true
  }, null, 2), 'utf8');

  const prevTestMode = process.env.AG_METER_TEST_MODE;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevTestBin = process.env.AG_METER_NATIVE_TEST_BIN;
  const prevNodeTestCtx = process.env.NODE_TEST_CONTEXT;
  try {
    process.env.AG_METER_NATIVE_TEST_BIN = '';
    delete process.env.AG_METER_TEST_MODE;
    delete process.env.NODE_ENV;
    delete process.env.NODE_TEST_CONTEXT;

    const inst1 = nativeBin.getInstalledNative({ stateDir });
    const inst2 = nativeBin.getInstalledNative({ stateDir });
    assert.equal(inst1.ok, true);
    assert.equal(inst2.ok, true);
    assert.equal(inst1.sha256, r1.sha256);
    assert.equal(nativeBin.getNativeCacheStats().installedEntries, 1);

    fs.writeFileSync(installedPath, Buffer.from('tampered-bytes'));
    const instTampered = nativeBin.getInstalledNative({ stateDir });
    assert.equal(instTampered.ok, false);
    assert.equal(instTampered.reason, 'sha_mismatch');
  } finally {
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevTestBin === undefined) delete process.env.AG_METER_NATIVE_TEST_BIN;
    else process.env.AG_METER_NATIVE_TEST_BIN = prevTestBin;
    if (prevNodeTestCtx === undefined) delete process.env.NODE_TEST_CONTEXT;
    else process.env.NODE_TEST_CONTEXT = prevNodeTestCtx;
  }
});

test('W5-H 3: meter-context-unlock 元数据快照缓存复用及异常/提前命中分支 100% fd 确定性回收', async (t) => {
  const tmpDir = makeTempDir('acv-w5h-unlock-');
  t.after(() => {
    contextUnlock.invalidateUnlockCache();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  contextUnlock.invalidateUnlockCache();
  const binPath = path.join(tmpDir, 'language_server.exe');
  const backupDir = path.join(tmpDir, 'backups');
  fs.writeFileSync(binPath, createMockGoBinary({ isPatched: false }));

  // 1. 异步与同步分析共享 (mtimeMs, size) 元数据缓存快照
  const a1 = await contextUnlock.analyzeBinaryAsync(binPath, { backupDir, skipProcessCheck: true });
  assert.equal(a1.status, 'not_patched');
  assert.equal(contextUnlock.getUnlockCacheStats().staticEntries >= 1, true);

  // 同步调用复用已缓存的静态快照（无需重新扫描 pclntab）
  const s1 = contextUnlock.analyzeBinary(binPath, { backupDir, skipProcessCheck: true });
  assert.equal(s1.status, 'not_patched');
  assert.equal(s1.sha256, a1.sha256);

  // 写入补丁后文件变更自动失效旧快照并识别新上限
  const patched = contextUnlock.applyUnlock({
    targetPath: binPath,
    backupDir,
    mode: 'fixed',
    limitTokens: 512000,
    skipProcessCheck: true
  });
  assert.equal(patched.ok, true);
  const s2 = contextUnlock.analyzeBinary(binPath, { backupDir, skipProcessCheck: true });
  assert.equal(s2.configuredMode, 'fixed');
  assert.equal(s2.configuredLimitTokens, 512000);

  // 2. 大体积非可执行文件（提前命中魔数拦截分支）：仅预读 64KB 头部且 fd 100% 关闭
  const nonExePath = path.join(tmpDir, 'large_archive.bin');
  const twoMbPayload = Buffer.alloc(2 * 1024 * 1024, 0x61);
  fs.writeFileSync(nonExePath, twoMbPayload);

  const earlyTracker = createTrackingFs();
  const earlySync = contextUnlock.analyzeBinary(nonExePath, {
    _fs: earlyTracker,
    skipSha256: true,
    skipProcessCheck: true
  });
  assert.equal(earlySync.status, 'unsupported');
  const earlySyncStats = earlyTracker.getStats();
  assert.equal(earlySyncStats.openSyncCount, 1);
  assert.equal(earlySyncStats.closeSyncCount, 1);
  assert.equal(earlySyncStats.activeSyncFds, 0);
  assert.equal(earlySyncStats.readSyncBytes, 65536, '提前命中非法头部时只读取 64KB 预检块而非整包 2MB');

  const earlyAsync = await contextUnlock.analyzeBinaryAsync(nonExePath, {
    _fs: earlyTracker,
    skipSha256: true,
    skipProcessCheck: true
  });
  assert.equal(earlyAsync.status, 'unsupported');
  const earlyAsyncStats = earlyTracker.getStats();
  assert.equal(earlyAsyncStats.openAsyncCount, 1);
  assert.equal(earlyAsyncStats.closeAsyncCount, 1);
  assert.equal(earlyAsyncStats.activeAsyncFds, 0);
  assert.equal(earlyAsyncStats.readAsyncBytes, 65536);

  // 3. 分块读取中途抛出 I/O 异常分支：fd / FileHandle 仍在 finally 中 100% 释放
  const largePePath = path.join(tmpDir, 'large_pe.exe');
  const largePeBuf = Buffer.alloc(256 * 1024, 0);
  createMockGoBinary({ isPatched: false }).copy(largePeBuf, 0);
  fs.writeFileSync(largePePath, largePeBuf);

  const errSyncTracker = createTrackingFs({ failOnSyncReadChunk: 2 });
  const errSyncRes = contextUnlock.analyzeBinary(largePePath, {
    _fs: errSyncTracker,
    skipProcessCheck: true
  });
  assert.equal(errSyncRes.status, 'failed');
  assert.equal(errSyncTracker.getStats().openSyncCount, errSyncTracker.getStats().closeSyncCount);
  assert.equal(errSyncTracker.getStats().activeSyncFds, 0);

  const errAsyncTracker = createTrackingFs({ failOnAsyncReadChunk: 2 });
  const errAsyncRes = await contextUnlock.analyzeBinaryAsync(largePePath, {
    _fs: errAsyncTracker,
    skipProcessCheck: true
  });
  assert.equal(errAsyncRes.status, 'failed');
  assert.equal(errAsyncTracker.getStats().openAsyncCount, errAsyncTracker.getStats().closeAsyncCount);
  assert.equal(errAsyncTracker.getStats().activeAsyncFds, 0);

  // 4. checkFileWriteLock 句柄成对开关校验
  let lockOpened = 0;
  let lockClosed = 0;
  const locked = contextUnlock.checkFileWriteLock(binPath, {
    platform: 'win32',
    _existsSync: () => true,
    _openSync: () => { lockOpened++; return 42; },
    _closeSync: (fd) => { assert.equal(fd, 42); lockClosed++; }
  });
  assert.equal(locked, false);
  assert.equal(lockOpened, 1);
  assert.equal(lockClosed, 1);
});

test('W5-H 4: native-plugin-installer 相同摘要跳过重写与异常中途回滚无残留', async (t) => {
  const tmpDir = makeTempDir('acv-w5h-plugin-');
  t.after(() => {
    pluginInstaller.clearPluginInstallerCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const fakeHome = path.join(tmpDir, 'home');
  const fakeState = path.join(tmpDir, 'state');
  const pluginDir = path.join(tmpDir, 'isolated-plugins', 'context-viewer');
  fs.mkdirSync(fakeHome, { recursive: true });
  fs.mkdirSync(fakeState, { recursive: true });

  // 1. 首次安装写入全部可用插件文件，二次重复安装跳过全部内容未变文件
  const firstInstall = await pluginInstaller.installNativePlugin({
    sourceDir: ROOT_DIR,
    pluginDir,
    homeDir: fakeHome,
    stateDir: fakeState,
    configureLauncher: false,
    disableLegacyAutostart: false,
    allowNonIsolatedInTest: true
  });
  assert.equal(firstInstall.ok, true);
  assert.ok(firstInstall.copiedCount >= 80);
  assert.equal(firstInstall.writtenCount, firstInstall.copiedCount);
  assert.equal(firstInstall.unchangedCount, 0);

  const cliDestPath = path.join(pluginDir, 'cli.js');
  const fixedPast = new Date(Date.now() - 60_000);
  fs.utimesSync(cliDestPath, fixedPast, fixedPast);
  const mtimeBeforeRepeat = fs.statSync(cliDestPath).mtimeMs;

  const secondInstall = await pluginInstaller.installNativePlugin({
    sourceDir: ROOT_DIR,
    pluginDir,
    homeDir: fakeHome,
    stateDir: fakeState,
    configureLauncher: false,
    disableLegacyAutostart: false,
    allowNonIsolatedInTest: true
  });
  assert.equal(secondInstall.ok, true);
  assert.equal(secondInstall.writtenCount, 0, '源文件与目标内容摘要一致时应跳过不必要重写');
  assert.equal(secondInstall.unchangedCount, secondInstall.copiedCount);
  assert.equal(fs.statSync(cliDestPath).mtimeMs, mtimeBeforeRepeat);

  // 2. 全新目录安装中途 I/O 失败（不含旧目录迁移）时自动清理解压半成品目录
  const freshFailDir = path.join(tmpDir, 'isolated-plugins', 'fresh-fail-viewer');
  let copyCallsFresh = 0;
  await assert.rejects(
    () => pluginInstaller.installNativePlugin({
      sourceDir: ROOT_DIR,
      pluginDir: freshFailDir,
      homeDir: fakeHome,
      stateDir: fakeState,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true,
      _fsOps: {
        copyFileSync: (src, dst) => {
          copyCallsFresh++;
          if (copyCallsFresh === 8) {
            const err = new Error('simulated disk full');
            err.code = 'ENOSPC';
            throw err;
          }
          fs.copyFileSync(src, dst);
        }
      }
    }),
    /simulated disk full/
  );
  assert.equal(fs.existsSync(freshFailDir), false, '全新安装中途异常后不得残留半成品插件目录');

  // 3. 已存在插件目录原地升级中途失败时精确回滚被改写文件并清理 .tmp 临时文件
  const customSentinel = '// sentinel-existing-version\n';
  fs.writeFileSync(path.join(pluginDir, 'LICENSE'), customSentinel, 'utf8');
  fs.writeFileSync(path.join(pluginDir, 'cli.js'), customSentinel, 'utf8');

  let upgradeWrites = 0;
  await assert.rejects(
    () => pluginInstaller.installNativePlugin({
      sourceDir: ROOT_DIR,
      pluginDir,
      homeDir: fakeHome,
      stateDir: fakeState,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true,
      _fsOps: {
        copyFileSync: (src, dst) => {
          upgradeWrites++;
          if (upgradeWrites === 2) {
            const err = new Error('simulated upgrade write failure');
            err.code = 'EIO';
            throw err;
          }
          fs.copyFileSync(src, dst);
        }
      }
    }),
    /simulated upgrade write failure/
  );
  assert.equal(fs.readFileSync(path.join(pluginDir, 'LICENSE'), 'utf8'), customSentinel);
  assert.equal(fs.readFileSync(path.join(pluginDir, 'cli.js'), 'utf8'), customSentinel);
  const leftoverTmps = fs.readdirSync(pluginDir).filter((n) => n.startsWith('.ag-plug-'));
  assert.deepEqual(leftoverTmps, []);
});

test('W5-H 5: macos-binary-utils 完整性探针元数据缓存一致性与全战区 Windows windowsHide 审计', async (t) => {
  const tmpDir = makeTempDir('acv-w5h-mac-winhide-');
  t.after(() => {
    macUtils.clearMacBinaryCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  macUtils.clearMacBinaryCaches();

  // 1. inspectMacAsarIntegrity 相同文件元数据复用与 Info.plist 改动即时失效
  const appDir = path.join(tmpDir, 'Antigravity.app');
  const resDir = path.join(appDir, 'Contents', 'Resources');
  fs.mkdirSync(resDir, { recursive: true });
  const plistPath = path.join(appDir, 'Contents', 'Info.plist');
  const asarPath = path.join(resDir, 'app.asar');
  fs.writeFileSync(plistPath, `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>Antigravity</string>
  <key>ElectronAsarIntegrity</key>
  <dict><key>Resources/app.asar</key><dict><key>algorithm</key><string>SHA256</string><key>hash</key><string>deadbeef</string></dict></dict>
</dict></plist>`, 'utf8');
  fs.writeFileSync(asarPath, 'mock-asar-v1', 'utf8');

  let codesignProbeCalls = 0;
  const sharedCodesignProbe = (_bin, _args, opts) => {
    codesignProbeCalls++;
    assert.equal(opts.windowsHide, true);
    return 'Signature=signed\nTeamIdentifier=EQHXZ8M8AV\nflags=0x10000(runtime)';
  };

  const m1 = macUtils.inspectMacAsarIntegrity(asarPath, {
    _platform: 'darwin',
    _execFileSync: sharedCodesignProbe
  });
  const m2 = macUtils.inspectMacAsarIntegrity(asarPath, {
    _platform: 'darwin',
    _execFileSync: sharedCodesignProbe
  });
  assert.equal(m1.patchRisk, 'blocked_integrity');
  assert.deepEqual(m2, m1);
  assert.equal(codesignProbeCalls, 1, '未变更的 Info.plist 与 app.asar 应直接复用缓存，不重复拉起 codesign');

  // 修改 Info.plist 移除 ElectronAsarIntegrity 后缓存自动失效
  fs.writeFileSync(plistPath, `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>Antigravity</string>
</dict></plist>`, 'utf8');
  const m3 = macUtils.inspectMacAsarIntegrity(asarPath, {
    _platform: 'darwin',
    _execFileSync: sharedCodesignProbe
  });
  assert.equal(m3.hasAsarIntegrity, false);
  assert.equal(m3.patchRisk, 'blocked_signature');
  assert.equal(codesignProbeCalls, 2);

  // 2. parseMachO64 相同头部摘要快速复用与原地头部损坏即时检出
  const machoBuf = Buffer.alloc(0x2000, 0);
  machoBuf.writeUInt32LE(macUtils.MH_MAGIC_64, 0);
  machoBuf.writeUInt32LE(macUtils.CPU_TYPE_ARM64, 4);
  machoBuf.writeUInt32LE(2, 12);
  machoBuf.writeUInt32LE(1, 16);
  machoBuf.writeUInt32LE(72 + 80, 20);
  machoBuf.writeUInt32LE(macUtils.LC_SEGMENT_64, 32);
  machoBuf.writeUInt32LE(72 + 80, 36);
  machoBuf.write('__TEXT', 40, 'ascii');
  machoBuf.writeBigUInt64LE(0x2000n, 64);
  machoBuf.writeBigUInt64LE(0x2000n, 72);
  machoBuf.writeUInt32LE(1, 96);
  machoBuf.write('__text', 104, 'ascii');
  machoBuf.write('__TEXT', 120, 'ascii');
  machoBuf.writeBigUInt64LE(0x1000n, 144);
  machoBuf.writeUInt32LE(0x1000, 152);

  const parsedA = macUtils.parseMachO64(machoBuf);
  const parsedB = macUtils.parseMachO64(machoBuf);
  assert.ok(parsedA);
  assert.equal(parsedA, parsedB, '未变动的 Mach-O Buffer 应复用解析结构');

  // 原地破坏段偏移越界后，头部摘要改变并立即拒绝返回 null
  machoBuf.writeUInt32LE(0x9000, 152);
  assert.equal(macUtils.parseMachO64(machoBuf), null);

  // 3. Windows CLI 启动器：后台定位辅助进程 cli-window-helper.exe 必须携带 windowsHide: true，前台降级 cmd.exe 保持可见
  const fakeCli = path.join(tmpDir, 'agy.exe');
  const fakeHelper = path.join(tmpDir, 'cli-window-helper.exe');
  const fakeCwd = path.join(tmpDir, 'ws');
  fs.mkdirSync(fakeCwd, { recursive: true });
  fs.writeFileSync(fakeCli, 'MZ-mock-cli');
  fs.writeFileSync(fakeHelper, 'MZ-mock-helper');

  let capturedHelperOpts = null;
  let capturedFallbackSpawnOpts = null;
  const launchRes = await cliLauncher.launchCliSession({
    platform: 'win32',
    cliPath: fakeCli,
    helperPath: fakeHelper,
    cwd: fakeCwd,
    stateDir: path.join(tmpDir, 'launcher-state'),
    _checkNetFx: () => ({ available: true, release: 528040, reason: 'ok' }),
    _execFile: (_exe, _args, opts, cb) => {
      capturedHelperOpts = opts;
      cb(new Error('helper simulated failure'), '', '');
    },
    _spawn: (_cmd, _args, opts) => {
      capturedFallbackSpawnOpts = opts;
      return { pid: 12345, unref() {} };
    }
  });
  assert.equal(launchRes.ok, true);
  assert.equal(launchRes.fallback, true);
  assert.equal(capturedHelperOpts?.windowsHide, true, '后台辅助探测定位程序 cli-window-helper.exe 必须隐藏自身控制台窗口');
  assert.equal(capturedFallbackSpawnOpts?.windowsHide, false, '用户显式打开的降级交互终端 cmd.exe 必须保持可见');

  // 4. 战区 7 个源码模块静态审计：所有后台子进程调用（含通过局部函数别名 execFileFn/runSync/runAsync/execSyncFn 发起）均带 windowsHide: true
  const targetFiles = [
    'lib/native-plugin-installer.js',
    'lib/meter-cli-launcher.js',
    'lib/meter-cli-ui.js',
    'lib/meter-context-unlock.js',
    'lib/meter-enhance.js',
    'lib/macos-binary-utils.js',
    'lib/native-bin.js'
  ];
  const subprocRe = /\b(?:spawn|spawnSync|execFile|execFileSync|execSyncFn|execFileFn|runSync|runAsync|spawner|spawnFn)\s*\(/;
  const allowedVisiblePatterns = [
    /spawnFn\('cmd\.exe',\s*\['\/d',\s*'\/k'/,
    /spawn\(foundTerm\.full,\s*termArgs/
  ];

  for (const rel of targetFiles) {
    const lines = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*(?:\/\/|\*)/.test(line)) continue;
      if (!subprocRe.test(line)) continue;
      const windowSlice = lines.slice(i, Math.min(lines.length, i + 10)).join('\n');
      if (allowedVisiblePatterns.some((re) => re.test(windowSlice))) continue;
      const hasExecOpts = /\bexecOpts\b|\bplutilOpts\b|\bspawnOptions\b/.test(windowSlice);
      assert.ok(
        /windowsHide\s*:\s*true/.test(windowSlice) || hasExecOpts,
        `${rel}:${i + 1} 后台子进程缺少 windowsHide: true -> ${line.trim()}`
      );
    }
  }

  // 确认 enhance 模块导出正常可用
  assert.equal(typeof enhance.getEnhanceStatus, 'function');
});
