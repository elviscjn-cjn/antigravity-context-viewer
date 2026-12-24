'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const crypto = require('crypto');

const { builtinAsar } = require('../lib/asar-engine');
const { restore, writeFileAtomic } = require('../lib/restore');
const { TAGS } = require('../lib/modular-installer');
const {
  request,
  fetchJsonList,
  connectCdpWebSocket,
  DEFAULT_MAX_HTTP_RESPONSE_BYTES,
  MAX_CDP_WS_HANDSHAKE_BYTES,
  MAX_CDP_WS_FRAME_BYTES
} = require('../lib/local-api');

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function buildWsAccept(key) {
  return crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');
}

function encodeServerWsFrame(opcode, payloadBuf, fin = true) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = (fin ? 0x80 : 0x00) | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = (fin ? 0x80 : 0x00) | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = (fin ? 0x80 : 0x00) | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function startRawTcpServer(t, onConnection) {
  return new Promise((resolve, reject) => {
    const server = net.createServer(onConnection);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      t.after(() => new Promise(done => server.close(() => done())));
      resolve({ server, port: addr.port });
    });
  });
}

function startHttpServer(t, handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      t.after(() => new Promise(done => server.close(() => done())));
      resolve({ server, port: addr.port });
    });
  });
}

function performRawWsHandshake(socket, rawChunk, onUpgraded) {
  const text = rawChunk.toString('utf8');
  const match = text.match(/Sec-WebSocket-Key:\s*([^\r\n]+)/i);
  if (!match) return false;
  const accept = buildWsAccept(match[1].trim());
  const resp = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '\r\n'
  ].join('\r\n');
  socket.write(resp);
  if (typeof onUpgraded === 'function') onUpgraded();
  return true;
}

test('R6-01: extractFile 与 extractAll 缺 unpacked 默认抛错拒绝伪造零字节，支持 allowMissingUnpacked 回退与 fallbackAsarPath 透传', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r601-unpacked-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const srcDir = path.join(root, 'src');
  fs.mkdirSync(path.join(srcDir, 'native'), { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'package.json'), '{"name":"r601","version":"1.0.0"}', 'utf8');
  const nativePayload = Buffer.from('REAL_UNPACKED_BINARY_CONTENT_123456', 'utf8');
  fs.writeFileSync(path.join(srcDir, 'native', 'addon.node'), nativePayload);

  const asarPath = path.join(root, 'host', 'app.asar');
  await builtinAsar.createPackageWithOptions(srcDir, asarPath, {
    unpackedPaths: new Set(['native/addon.node'])
  });

  const backupAsar = path.join(root, 'isolated-backup', 'backup.asar');
  fs.mkdirSync(path.dirname(backupAsar), { recursive: true });
  fs.copyFileSync(asarPath, backupAsar);

  const viaFallbackFile = builtinAsar.extractFile(backupAsar, 'native/addon.node', { fallbackAsarPath: asarPath });
  assert.deepEqual(viaFallbackFile, nativePayload);

  const fallbackExtractDir = path.join(root, 'extract-fallback');
  builtinAsar.extractAll(backupAsar, fallbackExtractDir, { fallbackAsarPath: asarPath });
  assert.deepEqual(fs.readFileSync(path.join(fallbackExtractDir, 'native', 'addon.node')), nativePayload);

  fs.rmSync(asarPath + '.unpacked', { recursive: true, force: true });

  assert.throws(
    () => builtinAsar.extractFile(asarPath, 'native/addon.node'),
    err => /Missing unpacked ASAR entry source/i.test(err.message) && err.code === 'ENOENT'
  );

  const strictExtractDir = path.join(root, 'extract-strict');
  assert.throws(
    () => builtinAsar.extractAll(asarPath, strictExtractDir),
    err => /Missing unpacked ASAR entry source/i.test(err.message) && err.code === 'ENOENT'
  );
  assert.equal(fs.existsSync(path.join(strictExtractDir, 'native', 'addon.node')), false);

  const diagBuf = builtinAsar.extractFile(asarPath, 'native/addon.node', { allowMissingUnpacked: true });
  assert.equal(diagBuf.length, nativePayload.length);
  assert.deepEqual(diagBuf, Buffer.alloc(nativePayload.length));

  const diagExtractDir = path.join(root, 'extract-diag');
  builtinAsar.extractAll(asarPath, diagExtractDir, { allowMissingUnpacked: true });
  const diagExtracted = fs.readFileSync(path.join(diagExtractDir, 'native', 'addon.node'));
  assert.equal(diagExtracted.length, 0);
});

test('R6-01: createPackageWithOptions 流式分块写盘、跨 4MB 完整性块校验、软链 link 元数据保留与失败原子回滚保护', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r601-pack-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const srcDir = path.join(root, 'src');
  fs.mkdirSync(path.join(srcDir, 'sub'), { recursive: true });
  const largeBuf = Buffer.alloc(4 * 1024 * 1024 + 512 * 1024 + 17);
  for (let i = 0; i < largeBuf.length; i += 4096) {
    largeBuf[i] = (i / 4096) & 0xff;
  }
  fs.writeFileSync(path.join(srcDir, 'large.bin'), largeBuf);
  fs.writeFileSync(path.join(srcDir, 'empty.bin'), Buffer.alloc(0));
  fs.writeFileSync(path.join(srcDir, 'sub', 'real.txt'), 'symlink-target-payload', 'utf8');

  let createdRealSymlink = false;
  const symlinkPath = path.join(srcDir, 'sub', 'alias.txt');
  try {
    fs.symlinkSync('real.txt', symlinkPath);
    createdRealSymlink = true;
  } catch {}

  const destAsar = path.join(root, 'out', 'app.asar');
  if (createdRealSymlink) {
    await builtinAsar.createPackageWithOptions(srcDir, destAsar, {});
  } else {
    const origReaddirSync = fs.readdirSync;
    const origReadlinkSync = fs.readlinkSync;
    fs.readdirSync = function patchedReaddir(dirPath, opts) {
      const list = origReaddirSync.call(fs, dirPath, opts);
      if (opts && opts.withFileTypes && path.resolve(String(dirPath)) === path.resolve(path.join(srcDir, 'sub'))) {
        list.push({
          name: 'alias.txt',
          isDirectory: () => false,
          isSymbolicLink: () => true,
          isFile: () => false
        });
      }
      return list;
    };
    fs.readlinkSync = function patchedReadlink(targetPath) {
      if (path.resolve(String(targetPath)) === path.resolve(symlinkPath)) {
        return 'real.txt';
      }
      return origReadlinkSync.call(fs, targetPath);
    };
    try {
      await builtinAsar.createPackageWithOptions(srcDir, destAsar, {});
    } finally {
      fs.readdirSync = origReaddirSync;
      fs.readlinkSync = origReadlinkSync;
    }
  }

  const largeStat = builtinAsar.statFile(destAsar, 'large.bin');
  assert.equal(largeStat.size, largeBuf.length);
  assert.equal(largeStat.integrity.hash, sha256Buffer(largeBuf));
  assert.equal(largeStat.integrity.blocks.length, 2);
  assert.equal(largeStat.integrity.blocks[0], sha256Buffer(largeBuf.subarray(0, 4 * 1024 * 1024)));
  assert.equal(largeStat.integrity.blocks[1], sha256Buffer(largeBuf.subarray(4 * 1024 * 1024)));
  assert.deepEqual(builtinAsar.extractFile(destAsar, 'large.bin'), largeBuf);

  const emptyStat = builtinAsar.statFile(destAsar, 'empty.bin');
  assert.equal(emptyStat.size, 0);
  assert.equal(emptyStat.integrity.blocks[0], sha256Buffer(Buffer.alloc(0)));

  const linkStat = builtinAsar.statFile(destAsar, 'sub/alias.txt');
  assert.equal(linkStat.link, 'sub/real.txt');

  const existingSha = sha256File(destAsar);
  let writeSyncCalls = 0;
  const failingWriteFs = new Proxy(fs, {
    get(target, prop) {
      if (prop === 'writeSync') {
        return function (...args) {
          writeSyncCalls += 1;
          if (writeSyncCalls >= 2) {
            const err = new Error('ENOSPC: no space left on device');
            err.code = 'ENOSPC';
            throw err;
          }
          return target.writeSync(...args);
        };
      }
      const val = target[prop];
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });

  await assert.rejects(
    () => builtinAsar.createPackageWithOptions(srcDir, destAsar, { _rawFs: failingWriteFs }),
    /ENOSPC/
  );
  assert.equal(sha256File(destAsar), existingSha);
  const leftovers = fs.readdirSync(path.dirname(destAsar)).filter(f => f.includes('.ag-pack-'));
  assert.equal(leftovers.length, 0);
});

test('R6-01: restore 原位解包透传 fallbackAsarPath 与 installation.json 原子替换写入', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r601-restore-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const manifestFile = path.join(root, 'state', 'installation.json');
  const seenRenames = [];
  const origRenameSync = fs.renameSync;
  fs.renameSync = function trackedRename(fromPath, toPath) {
    seenRenames.push({ from: String(fromPath), to: String(toPath) });
    return origRenameSync.call(fs, fromPath, toPath);
  };
  try {
    writeFileAtomic(manifestFile, JSON.stringify({ version: '1.0.0', ok: true }, null, 2), 'utf8');
  } finally {
    fs.renameSync = origRenameSync;
  }
  assert.equal(seenRenames.length, 1);
  assert.equal(path.dirname(seenRenames[0].from), path.dirname(manifestFile));
  assert.match(path.basename(seenRenames[0].from), new RegExp(`^installation\\.json\\.${process.pid}-\\d+-[a-f0-9]+\\.tmp$`));
  assert.equal(path.resolve(seenRenames[0].to), path.resolve(manifestFile));
  assert.equal(JSON.parse(fs.readFileSync(manifestFile, 'utf8')).ok, true);

  const srcDir = path.join(root, 'host-src');
  fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(srcDir, 'native'), { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.40.0' }), 'utf8');
  const injectedUtils = [
    "'use strict';",
    'function setupNodeWrapper(env) { return env; }',
    'function createWindow(url) { void win.loadURL(url); }',
    TAGS.METER_UTILS_START,
    'function installContextMeter() {}',
    TAGS.METER_UTILS_END,
    'module.exports = { setupNodeWrapper, createWindow };'
  ].join('\n');
  fs.writeFileSync(path.join(srcDir, 'dist', 'utils.js'), injectedUtils, 'utf8');
  fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), "'use strict';\n", 'utf8');
  const nativeBytes = Buffer.from('EXTERNAL_FALLBACK_UNPACKED_NODE_MODULE', 'utf8');
  fs.writeFileSync(path.join(srcDir, 'native', 'mod.node'), nativeBytes);

  const targetAsar = path.join(root, 'target', 'app.asar');
  await builtinAsar.createPackageWithOptions(srcDir, targetAsar, {
    unpackedPaths: new Set(['native/mod.node'])
  });
  const fallbackAsar = path.join(root, 'fallback-host', 'app.asar');
  fs.mkdirSync(path.join(fallbackAsar + '.unpacked', 'native'), { recursive: true });
  fs.copyFileSync(path.join(targetAsar + '.unpacked', 'native', 'mod.node'), path.join(fallbackAsar + '.unpacked', 'native', 'mod.node'));
  fs.rmSync(targetAsar + '.unpacked', { recursive: true, force: true });

  const stateDir = path.join(root, 'restore-state');
  fs.mkdirSync(stateDir, { recursive: true });
  const targetShaBefore = sha256File(targetAsar);
  const restoreManifest = path.join(stateDir, 'installation.json');
  writeFileAtomic(restoreManifest, JSON.stringify({
    version: '2.40.0',
    installed: targetAsar,
    patchedSha256: targetShaBefore
  }, null, 2), 'utf8');

  await assert.rejects(
    () => restore({
      path: targetAsar,
      stateDir,
      homeDir: root,
      inPlace: true,
      skipPluginUnregistration: true,
      skipMacResign: true
    }),
    /Missing unpacked ASAR entry source/i
  );
  assert.equal(sha256File(targetAsar), targetShaBefore);

  const manifestRenames = [];
  fs.renameSync = function trackManifestRename(fromPath, toPath) {
    if (path.resolve(String(toPath)) === path.resolve(restoreManifest)) {
      manifestRenames.push(String(fromPath));
    }
    return origRenameSync.call(fs, fromPath, toPath);
  };
  let res;
  try {
    res = await restore({
      path: targetAsar,
      stateDir,
      homeDir: root,
      inPlace: true,
      fallbackAsarPath: fallbackAsar,
      skipPluginUnregistration: true,
      skipMacResign: true
    });
  } finally {
    fs.renameSync = origRenameSync;
  }

  assert.equal(res.inPlaceCleaned, true);
  assert.ok(manifestRenames.length >= 1);
  assert.match(path.basename(manifestRenames[0]), new RegExp(`^installation\\.json\\.${process.pid}-\\d+-[a-f0-9]+\\.tmp$`));
  const updatedManifest = JSON.parse(fs.readFileSync(restoreManifest, 'utf8'));
  assert.equal(updatedManifest.uninstalled, true);
  assert.equal(updatedManifest.inPlaceCleaned, true);
  const leftovers = fs.readdirSync(stateDir).filter(f => f.endsWith('.tmp'));
  assert.equal(leftovers.length, 0);
});

test('R6-02: request 与 fetchJsonList 跨 TCP 分片 UTF-8 中文零乱码及超限响应主动销毁', async (t) => {
  assert.equal(DEFAULT_MAX_HTTP_RESPONSE_BYTES, 32 * 1024 * 1024);

  const sampleText = JSON.stringify([
    { id: 'p1', type: 'page', title: '上下文监控看板中文分片测试🚀日本語한국어', url: 'http://127.0.0.1:9222/' }
  ]);
  const sampleBuf = Buffer.from(sampleText, 'utf8');

  const { port } = await startHttpServer(t, (req, res) => {
    if (req.url === '/utf8-split' || req.url === '/json/list') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      let idx = 0;
      const pushNext = () => {
        if (idx >= sampleBuf.length) {
          res.end();
          return;
        }
        res.write(sampleBuf.subarray(idx, idx + 1));
        idx += 1;
        setImmediate(pushNext);
      };
      pushNext();
      return;
    }
    if (req.url === '/too-large') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      const chunk = Buffer.alloc(1024, 0x61);
      let count = 0;
      const timer = setInterval(() => {
        if (res.destroyed || count >= 20) {
          clearInterval(timer);
          if (!res.destroyed) res.end();
          return;
        }
        res.write(chunk);
        count += 1;
      }, 2);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });

  const rawResp = await request(`http://127.0.0.1:${port}/utf8-split`, null, null, 5000);
  assert.equal(rawResp, sampleText);
  assert.equal(rawResp.includes('\uFFFD'), false);

  const pages = await fetchJsonList(port, 5000);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].title, '上下文监控看板中文分片测试🚀日本語한국어');
  assert.equal(pages[0].title.includes('\uFFFD'), false);

  await assert.rejects(
    () => request(`http://127.0.0.1:${port}/too-large`, null, null, 5000, { maxResponseBytes: 4096 }),
    err => err.code === 'ERR_HTTP_RESPONSE_TOO_LARGE' && /exceeded maximum size limit/i.test(err.message)
  );

  await assert.rejects(
    () => fetchJsonList(port, 5000, { maxResponseBytes: 16 }),
    err => err.code === 'ERR_HTTP_RESPONSE_TOO_LARGE' && /exceeded maximum size limit/i.test(err.message)
  );
});

test('R6-02: connectCdpWebSocket 握手头 64KB 上限拦截、64 位帧长溢出与单帧/分片累积超限立即销毁关闭', async (t) => {
  assert.equal(MAX_CDP_WS_HANDSHAKE_BYTES, 64 * 1024);
  assert.equal(MAX_CDP_WS_FRAME_BYTES, 64 * 1024 * 1024);

  const oversizedHandshakeSrv = await startRawTcpServer(t, socket => {
    socket.once('data', () => {
      const junk = Buffer.alloc(70 * 1024, 0x41);
      socket.write(Buffer.concat([Buffer.from('HTTP/1.1 101 Switching Protocols\r\nX-Pad: '), junk]));
    });
  });

  await assert.rejects(
    () => connectCdpWebSocket(`ws://127.0.0.1:${oversizedHandshakeSrv.port}/devtools/page/1`, { timeoutMs: 3000 }),
    err => err.code === 'ERR_WS_HANDSHAKE_TOO_LARGE'
  );

  const invalid64LenSrv = await startRawTcpServer(t, socket => {
    socket.once('data', chunk => {
      performRawWsHandshake(socket, chunk, () => {
        setTimeout(() => {
          const badHeader = Buffer.alloc(10);
          badHeader[0] = 0x81;
          badHeader[1] = 127;
          badHeader.writeBigUInt64BE(0x8000000000000001n, 2);
          socket.write(badHeader);
        }, 15);
      });
    });
  });

  const wsInvalid64 = await connectCdpWebSocket(`ws://127.0.0.1:${invalid64LenSrv.port}/devtools/page/2`, { timeoutMs: 3000 });
  const invalid64Err = await new Promise((resolve, reject) => {
    let capturedErr = null;
    const guard = setTimeout(() => reject(new Error('timeout waiting for invalid 64-bit length close')), 3000);
    wsInvalid64.addEventListener('error', err => { capturedErr = err; });
    wsInvalid64.addEventListener('close', () => {
      clearTimeout(guard);
      resolve(capturedErr);
    });
  });
  assert.ok(invalid64Err);
  assert.equal(invalid64Err.code, 'ERR_WS_INVALID_FRAME_LENGTH');
  assert.equal(wsInvalid64.isClosed(), true);

  const over64MbSrv = await startRawTcpServer(t, socket => {
    socket.once('data', chunk => {
      performRawWsHandshake(socket, chunk, () => {
        setTimeout(() => {
          const overHeader = Buffer.alloc(10);
          overHeader[0] = 0x81;
          overHeader[1] = 127;
          overHeader.writeBigUInt64BE(BigInt(MAX_CDP_WS_FRAME_BYTES + 1), 2);
          socket.write(overHeader);
        }, 15);
      });
    });
  });

  const wsOver64Mb = await connectCdpWebSocket(`ws://127.0.0.1:${over64MbSrv.port}/devtools/page/3`, { timeoutMs: 3000 });
  const over64MbErr = await new Promise((resolve, reject) => {
    let capturedErr = null;
    const guard = setTimeout(() => reject(new Error('timeout waiting for oversized 64MB frame close')), 3000);
    wsOver64Mb.addEventListener('error', err => { capturedErr = err; });
    wsOver64Mb.addEventListener('close', () => {
      clearTimeout(guard);
      resolve(capturedErr);
    });
  });
  assert.ok(over64MbErr);
  assert.equal(over64MbErr.code, 'ERR_WS_FRAME_TOO_LARGE');
  assert.equal(wsOver64Mb.isClosed(), true);

  const fragOverflowSrv = await startRawTcpServer(t, socket => {
    socket.once('data', chunk => {
      performRawWsHandshake(socket, chunk, () => {
        setTimeout(() => {
          const partA = encodeServerWsFrame(0x1, Buffer.alloc(600, 0x61), false);
          const partB = encodeServerWsFrame(0x0, Buffer.alloc(600, 0x62), true);
          socket.write(Buffer.concat([partA, partB]));
        }, 15);
      });
    });
  });

  const wsFragOverflow = await connectCdpWebSocket(`ws://127.0.0.1:${fragOverflowSrv.port}/devtools/page/4`, {
    timeoutMs: 3000,
    maxFrameBytes: 1024
  });
  const fragErr = await new Promise((resolve, reject) => {
    let capturedErr = null;
    const guard = setTimeout(() => reject(new Error('timeout waiting for fragmented overflow close')), 3000);
    wsFragOverflow.addEventListener('error', err => { capturedErr = err; });
    wsFragOverflow.addEventListener('close', () => {
      clearTimeout(guard);
      resolve(capturedErr);
    });
  });
  assert.ok(fragErr);
  assert.equal(fragErr.code, 'ERR_WS_FRAME_TOO_LARGE');
  assert.equal(wsFragOverflow.isClosed(), true);

  const utf8FragPayload = Buffer.from('分片多字节中文消息验证🎯完整无损', 'utf8');
  const validFragSrv = await startRawTcpServer(t, socket => {
    socket.once('data', chunk => {
      performRawWsHandshake(socket, chunk, () => {
        setTimeout(() => {
          const f1 = encodeServerWsFrame(0x1, utf8FragPayload.subarray(0, 4), false);
          const f2 = encodeServerWsFrame(0x0, utf8FragPayload.subarray(4, 11), false);
          const f3 = encodeServerWsFrame(0x0, utf8FragPayload.subarray(11), true);
          socket.write(Buffer.concat([f1, f2, f3]));
        }, 15);
      });
    });
  });

  const wsValidFrag = await connectCdpWebSocket(`ws://127.0.0.1:${validFragSrv.port}/devtools/page/5`, { timeoutMs: 3000 });
  const receivedText = await new Promise((resolve, reject) => {
    const guard = setTimeout(() => reject(new Error('timeout waiting for valid fragmented message')), 3000);
    wsValidFrag.addEventListener('message', ev => {
      clearTimeout(guard);
      resolve(ev.data);
    });
  });
  assert.equal(receivedText, '分片多字节中文消息验证🎯完整无损');
  wsValidFrag.close();
});
