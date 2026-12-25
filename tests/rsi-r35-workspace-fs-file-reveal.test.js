'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');

const wsFs = require('../lib/meter-workspace-fs');
const fileReveal = require('../lib/meter-file-reveal');

function createIsolatedDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  });
  return dir;
}

function encodeUtf16BeWithBom(text) {
  const leBuf = Buffer.from(text, 'utf16le');
  const bePayload = Buffer.allocUnsafe(leBuf.length);
  for (let i = 0; i + 1 < leBuf.length; i += 2) {
    bePayload[i] = leBuf[i + 1];
    bePayload[i + 1] = leBuf[i];
  }
  return Buffer.concat([Buffer.from([0xfe, 0xff]), bePayload]);
}

function encodeUtf16LeWithBom(text) {
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
}

function waitForCondition(predicate, timeoutMs = 1500, intervalMs = 15) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const check = () => {
      try {
        if (predicate()) {
          resolve();
          return;
        }
      } catch (err) {
        reject(err);
        return;
      }
      if (Date.now() >= deadline) {
        reject(new Error('Timed out waiting for condition'));
        return;
      }
      setTimeout(check, intervalMs);
    };
    check();
  });
}

function checkPortClosed(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(true);
    });
  });
}

test('R35-03.1: loopback HTML preview server closes cleanly after last in-flight stream finishes when all tickets expired or idle timer elapsed mid-stream', async (t) => {
  const base = createIsolatedDir(t, 'acv-r35-preview-leak-');
  t.after(() => wsFs.closeHtmlPreviewServer());

  const htmlPath = path.join(base, 'player.html');
  const mediaPath = path.join(base, 'video.mp4');
  const mediaPayload = Buffer.alloc(16 * 1024 * 1024, 0x5a);
  fs.writeFileSync(htmlPath, '<!doctype html><html><body><video src="video.mp4"></video></body></html>', 'utf8');
  fs.writeFileSync(mediaPath, mediaPayload);

  const ticket = await wsFs.createHtmlPreviewTicket(htmlPath, {
    allowLocalReadOnly: true,
    useCollectorRoots: false,
    ticketTtlMs: 80
  });
  assert.equal(ticket.ok, true);
  const parsedOrigin = new URL(ticket.origin);
  const previewPort = Number(parsedOrigin.port);
  assert.ok(previewPort > 0);

  const mediaUrl = `${ticket.origin}/preview/${ticket.token}/video.mp4`;
  const mediaParsed = new URL(mediaUrl);

  const pausedStreamResult = await new Promise((resolve, reject) => {
    const req = http.get({
      host: '127.0.0.1',
      port: previewPort,
      path: mediaParsed.pathname,
      headers: {
        Host: `127.0.0.1:${previewPort}`,
        Connection: 'close'
      }
    }, (res) => {
      res.pause();
      res.socket?.pause();
      setTimeout(() => {
        const expiredCount = wsFs.getHtmlPreviewTicketCount();
        const stillRunningMidStream = wsFs.isHtmlPreviewServerRunning();
        let receivedBytes = 0;
        res.on('data', (c) => { receivedBytes += c.length; });
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            expiredCount,
            stillRunningMidStream,
            receivedBytes
          });
        });
        res.socket?.resume();
        res.resume();
      }, 220);
    });
    req.on('error', reject);
  });

  assert.equal(pausedStreamResult.statusCode, 200);
  assert.equal(pausedStreamResult.expiredCount, 0);
  assert.equal(pausedStreamResult.stillRunningMidStream, true);
  assert.equal(pausedStreamResult.receivedBytes, mediaPayload.length);

  await waitForCondition(() => wsFs.isHtmlPreviewServerRunning() === false, 1200);
  assert.equal(wsFs.isHtmlPreviewServerRunning(), false);
  assert.equal(await checkPortClosed(previewPort), true);

  const ticket2 = await wsFs.createHtmlPreviewTicket(htmlPath, {
    allowLocalReadOnly: true,
    useCollectorRoots: false,
    ticketTtlMs: 30000
  });
  assert.equal(ticket2.ok, true);
  const port2 = Number(new URL(ticket2.origin).port);
  const mediaParsed2 = new URL(`${ticket2.origin}/preview/${ticket2.token}/video.mp4`);

  const releaseMidFlight = await new Promise((resolve, reject) => {
    const req = http.get({
      host: '127.0.0.1',
      port: port2,
      path: mediaParsed2.pathname,
      headers: {
        Host: `127.0.0.1:${port2}`,
        Connection: 'close'
      }
    }, (res) => {
      res.pause();
      res.socket?.pause();
      wsFs.releaseHtmlPreviewTicket(ticket2.token);
      setTimeout(() => {
        const runningAfterIdleTimerFired = wsFs.isHtmlPreviewServerRunning();
        let receivedBytes = 0;
        res.on('data', (c) => { receivedBytes += c.length; });
        res.on('end', () => resolve({ runningAfterIdleTimerFired, receivedBytes }));
        res.socket?.resume();
        res.resume();
      }, 1700);
    });
    req.on('error', reject);
  });

  assert.equal(releaseMidFlight.runningAfterIdleTimerFired, true);
  assert.equal(releaseMidFlight.receivedBytes, mediaPayload.length);
  await waitForCondition(() => wsFs.isHtmlPreviewServerRunning() === false, 1200);
  assert.equal(wsFs.isHtmlPreviewServerRunning(), false);
  assert.equal(await checkPortClosed(port2), true);
});

test('R35-03.2: preview static media serving emits Accept-Ranges: bytes and handles single-range HTTP 206 Partial Content and 416 Range Not Satisfiable', async (t) => {
  const base = createIsolatedDir(t, 'acv-r35-media-range-');
  t.after(() => wsFs.closeHtmlPreviewServer());

  const htmlPath = path.join(base, 'index.html');
  const mp4Path = path.join(base, 'demo.mp4');
  const mp3Path = path.join(base, 'empty.mp3');
  const sampleBytes = Buffer.from(Array.from({ length: 200 }, (_, i) => i & 0xff));
  fs.writeFileSync(htmlPath, '<!doctype html><html><body><video src="demo.mp4"></video></body></html>', 'utf8');
  fs.writeFileSync(mp4Path, sampleBytes);
  fs.writeFileSync(mp3Path, Buffer.alloc(0));

  const ticket = await wsFs.createHtmlPreviewTicket(htmlPath, {
    allowLocalReadOnly: true,
    useCollectorRoots: false
  });
  assert.equal(ticket.ok, true);

  const mp4Url = `${ticket.origin}/preview/${ticket.token}/demo.mp4`;
  const emptyMp3Url = `${ticket.origin}/preview/${ticket.token}/empty.mp3`;

  const fullRes = await fetch(mp4Url);
  assert.equal(fullRes.status, 200);
  assert.equal(fullRes.headers.get('accept-ranges'), 'bytes');
  assert.equal(fullRes.headers.get('content-type'), 'video/mp4');
  assert.equal(fullRes.headers.get('content-length'), '200');
  assert.deepEqual(Buffer.from(await fullRes.arrayBuffer()), sampleBytes);

  const midRangeRes = await fetch(mp4Url, { headers: { Range: 'bytes=10-29' } });
  assert.equal(midRangeRes.status, 206);
  assert.equal(midRangeRes.headers.get('accept-ranges'), 'bytes');
  assert.equal(midRangeRes.headers.get('content-range'), 'bytes 10-29/200');
  assert.equal(midRangeRes.headers.get('content-length'), '20');
  assert.deepEqual(Buffer.from(await midRangeRes.arrayBuffer()), sampleBytes.subarray(10, 30));

  const headRangeRes = await fetch(mp4Url, { method: 'HEAD', headers: { Range: 'bytes=5-14' } });
  assert.equal(headRangeRes.status, 206);
  assert.equal(headRangeRes.headers.get('content-range'), 'bytes 5-14/200');
  assert.equal(headRangeRes.headers.get('content-length'), '10');
  assert.equal((await headRangeRes.arrayBuffer()).byteLength, 0);

  const openEndRes = await fetch(mp4Url, { headers: { Range: 'bytes=150-' } });
  assert.equal(openEndRes.status, 206);
  assert.equal(openEndRes.headers.get('content-range'), 'bytes 150-199/200');
  assert.equal(openEndRes.headers.get('content-length'), '50');
  assert.deepEqual(Buffer.from(await openEndRes.arrayBuffer()), sampleBytes.subarray(150));

  const clampedEndRes = await fetch(mp4Url, { headers: { Range: 'bytes=180-999999' } });
  assert.equal(clampedEndRes.status, 206);
  assert.equal(clampedEndRes.headers.get('content-range'), 'bytes 180-199/200');
  assert.equal(clampedEndRes.headers.get('content-length'), '20');
  assert.deepEqual(Buffer.from(await clampedEndRes.arrayBuffer()), sampleBytes.subarray(180));

  const suffixRes = await fetch(mp4Url, { headers: { Range: 'bytes=-16' } });
  assert.equal(suffixRes.status, 206);
  assert.equal(suffixRes.headers.get('content-range'), 'bytes 184-199/200');
  assert.equal(suffixRes.headers.get('content-length'), '16');
  assert.deepEqual(Buffer.from(await suffixRes.arrayBuffer()), sampleBytes.subarray(184));

  for (const invalidRange of ['bytes=200-250', 'bytes=500-', 'bytes=50-20', 'bytes=-0', 'bytes=abc-def', 'bytes=']) {
    const errRes = await fetch(mp4Url, { headers: { Range: invalidRange } });
    assert.equal(errRes.status, 416, `expected 416 for ${invalidRange}`);
    assert.equal(errRes.headers.get('content-range'), 'bytes */200');
    assert.equal(errRes.headers.get('accept-ranges'), 'bytes');
    assert.equal(errRes.headers.get('origin-agent-cluster'), '?1');
    assert.equal((await errRes.arrayBuffer()).byteLength, 0);
  }

  const emptyRangeRes = await fetch(emptyMp3Url, { headers: { Range: 'bytes=0-0' } });
  assert.equal(emptyRangeRes.status, 416);
  assert.equal(emptyRangeRes.headers.get('content-range'), 'bytes */0');
  assert.equal(emptyRangeRes.headers.get('accept-ranges'), 'bytes');

  wsFs.releaseHtmlPreviewTicket(ticket.token);
});

test('R35-03.3: readWorkspaceFile decodes UTF-16LE (FF FE) and UTF-16BE (FE FF) BOM text cleanly to UTF-8 while keeping real binary files blocked', (t) => {
  const base = createIsolatedDir(t, 'acv-r35-utf16-');
  const ws = path.join(base, 'workspace');
  fs.mkdirSync(ws, { recursive: true });
  const opts = { workspaceRoots: [ws], useCollectorRoots: false };

  const sampleText = 'Hello UTF-16 \u4e16\u754c \ud842\udfb7\nconst value = 42;\n';
  const leFile = path.join(ws, 'config-le.txt');
  const beFile = path.join(ws, 'config-be.txt');
  const emptyLeFile = path.join(ws, 'empty-le.txt');
  const emptyBeFile = path.join(ws, 'empty-be.txt');
  const utf16HtmlSpa = path.join(ws, 'spa-le.html');
  const utf32BinFile = path.join(ws, 'utf32le.bin');
  const nulInUtf16File = path.join(ws, 'embedded-nul.bin');
  const oddLenFakeUtf16 = path.join(ws, 'odd.bin');

  fs.writeFileSync(leFile, encodeUtf16LeWithBom(sampleText));
  fs.writeFileSync(beFile, encodeUtf16BeWithBom(sampleText));
  fs.writeFileSync(emptyLeFile, Buffer.from([0xff, 0xfe]));
  fs.writeFileSync(emptyBeFile, Buffer.from([0xfe, 0xff]));
  fs.writeFileSync(utf16HtmlSpa, encodeUtf16LeWithBom('<!doctype html><html><body><div id="root"></div><script type="module">console.log(1)</script></body></html>'));
  fs.writeFileSync(utf32BinFile, Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00]));
  fs.writeFileSync(nulInUtf16File, Buffer.from([0xff, 0xfe, 0x41, 0x00, 0x00, 0x00, 0x42, 0x00]));
  fs.writeFileSync(oddLenFakeUtf16, Buffer.from([0xff, 0xfe, 0x41]));

  const rLe = wsFs.readWorkspaceFile({ path: leFile }, opts);
  assert.equal(rLe.ok, true);
  assert.equal(rLe.isBinary, false);
  assert.equal(rLe.editable, true);
  assert.equal(rLe.content, sampleText);

  const rBe = wsFs.readWorkspaceFile({ path: beFile }, opts);
  assert.equal(rBe.ok, true);
  assert.equal(rBe.isBinary, false);
  assert.equal(rBe.editable, true);
  assert.equal(rBe.content, sampleText);

  const rEmptyLe = wsFs.readWorkspaceFile({ path: emptyLeFile }, opts);
  assert.equal(rEmptyLe.ok, true);
  assert.equal(rEmptyLe.isBinary, false);
  assert.equal(rEmptyLe.content, '');

  const rEmptyBe = wsFs.readWorkspaceFile({ path: emptyBeFile }, opts);
  assert.equal(rEmptyBe.ok, true);
  assert.equal(rEmptyBe.isBinary, false);
  assert.equal(rEmptyBe.content, '');

  const rSpa = wsFs.readWorkspaceFile({ path: utf16HtmlSpa }, opts);
  assert.equal(rSpa.ok, true);
  assert.equal(rSpa.isBinary, false);
  assert.equal(rSpa.htmlSpaDetected, true);

  for (const binCandidate of [utf32BinFile, nulInUtf16File, oddLenFakeUtf16]) {
    const rBin = wsFs.readWorkspaceFile({ path: binCandidate }, opts);
    assert.equal(rBin.ok, true);
    assert.equal(rBin.isBinary, true);
    assert.equal(rBin.editable, false);
    assert.equal(rBin.content, '');
  }

  const bigSurrogateSplit = path.join(ws, 'big-utf16le.txt');
  const fillerUnits = (wsFs.MAX_EDIT_FILE_BYTES - 4) / 2;
  const bigBuf = Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from('a'.repeat(fillerUnits), 'utf16le'),
    Buffer.from('\ud842\udfb7', 'utf16le')
  ]);
  fs.writeFileSync(bigSurrogateSplit, bigBuf);
  const rBig = wsFs.readWorkspaceFile({ path: bigSurrogateSplit }, opts);
  assert.equal(rBig.ok, true);
  assert.equal(rBig.isBinary, false);
  assert.equal(rBig.truncated, true);
  assert.equal(rBig.editable, false);
  assert.equal(rBig.content.includes('\uFFFD'), false);
  assert.equal(rBig.content.length, fillerUnits);
});

test('R35-04.1: .ts/.mts/.cts/.tsx/.jsx protected in SCRIPT_AS_TEXT_EXTENSIONS, openCodeSnippetSafe forces plain-text editor when no IDE is available, and test-mode guards never spawn external processes', async (t) => {
  const base = createIsolatedDir(t, 'acv-r35-ts-guard-');
  const snippetDir = path.join(base, 'snippets');

  for (const ext of ['.ts', '.mts', '.cts', '.tsx', '.jsx']) {
    assert.equal(fileReveal.SCRIPT_AS_TEXT_EXTENSIONS.has(ext), true, `${ext} must be in SCRIPT_AS_TEXT_EXTENSIONS`);
    const clean = ext.slice(1);
    const sanitized = fileReveal.sanitizeCodeSnippetExtension(clean);
    assert.equal(sanitized.ext, clean);
    assert.equal(sanitized.isScript, true);
    assert.equal(sanitized.reason, 'script_as_text');
    assert.equal(sanitized.downgraded, false);

    const localTs = path.join(base, `module${ext}`);
    fs.writeFileSync(localTs, 'export const count: number = 1;\n', 'utf8');

    let shellOpenCount = 0;
    const fakeShell = {
      openPath: async () => { shellOpenCount += 1; return ''; },
      openExternal: async () => { shellOpenCount += 1; }
    };

    const blockedTestEnvRes = await fileReveal.openLocalFileSafe(localTs, {
      mode: 'default',
      platform: 'win32',
      env: { AG_METER_TEST_MODE: '1', NODE_TEST_CONTEXT: '' },
      electronShell: fakeShell
    });
    assert.equal(blockedTestEnvRes.ok, false);
    assert.equal(blockedTestEnvRes.blockedInTestMode, true);
    assert.equal(shellOpenCount, 0);

    const winSpawns = [];
    const winRes = await fileReveal.openLocalFileSafe(localTs, {
      mode: 'default',
      platform: 'win32',
      env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
      electronShell: fakeShell,
      spawnProcess: (cmd, args) => { winSpawns.push({ cmd, args }); return { unref() {} }; }
    });
    assert.equal(winRes.ok, true);
    assert.equal(winRes.status, 'opened_as_text');
    assert.equal(shellOpenCount, 0);
    assert.equal(winSpawns.length, 1);
    assert.equal(winSpawns[0].cmd, 'notepad.exe');

    const macSpawns = [];
    const macRes = await fileReveal.openLocalFileSafe(localTs, {
      mode: 'default',
      platform: 'darwin',
      fs: {
        lstatSync: () => ({ isSymbolicLink: () => false }),
        realpathSync: () => `/Users/dev/module${ext}`,
        statSync: () => ({ isDirectory: () => false, isFile: () => true, size: 32, mode: 0o644 })
      },
      env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
      electronShell: fakeShell,
      spawnProcess: (cmd, args) => { macSpawns.push({ cmd, args }); return { unref() {} }; }
    });
    assert.equal(macRes.ok, true);
    assert.equal(macRes.status, 'opened_as_text');
    assert.equal(shellOpenCount, 0);
    assert.equal(macSpawns.length, 1);
    assert.equal(macSpawns[0].cmd, 'open');
    assert.equal(macSpawns[0].args[0], '-t');
  }

  let leakedShellCalls = 0;
  const trapShell = {
    openPath: async () => { leakedShellCalls += 1; return ''; },
    openExternal: async () => { leakedShellCalls += 1; }
  };

  const blockedByAgTestMode = await fileReveal.openCodeSnippetSafe(
    { content: 'export type Id = string;', ext: 'ts' },
    {
      snippetDir,
      env: { AG_METER_TEST_MODE: '1', NODE_TEST_CONTEXT: '' },
      electronShell: trapShell,
      ideCommand: 'code'
    }
  );
  assert.equal(blockedByAgTestMode.ok, false);
  assert.equal(blockedByAgTestMode.blockedInTestMode, true);
  assert.equal(blockedByAgTestMode.status, 'blocked_in_test_mode');
  assert.equal(leakedShellCalls, 0);

  const blockedByNodeTestCtx = await fileReveal.openCodeSnippetSafe(
    { content: 'fn main() {}', ext: 'rs' },
    {
      snippetDir,
      env: { AG_METER_TEST_MODE: '0', NODE_TEST_CONTEXT: 'child-runner' },
      electronShell: trapShell
    }
  );
  assert.equal(blockedByNodeTestCtx.ok, false);
  assert.equal(blockedByNodeTestCtx.blockedInTestMode, true);
  assert.equal(blockedByNodeTestCtx.status, 'blocked_in_test_mode');
  assert.equal(leakedShellCalls, 0);

  for (const snippetExt of ['ts', 'mts', 'cts', 'tsx', 'jsx', 'rs', 'go', 'json', 'toml', 'vue']) {
    const winCalls = [];
    const winSnippet = await fileReveal.openCodeSnippetSafe(
      { content: 'const sample = 1;', ext: snippetExt },
      {
        snippetDir,
        platform: 'win32',
        env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
        electronShell: trapShell,
        ideCommand: path.join(base, 'nonexistent-ide-bin.exe'),
        spawnProcess: (cmd, args) => { winCalls.push({ cmd, args }); return { unref() {} }; }
      }
    );
    assert.equal(winSnippet.ok, true);
    assert.equal(winSnippet.openedAsText, true);
    assert.equal(winSnippet.status, 'opened_as_text');
    assert.equal(leakedShellCalls, 0);
    assert.equal(winCalls.length, 1);
    assert.equal(winCalls[0].cmd, 'notepad.exe');
    assert.equal(winCalls[0].args.some((a) => String(a).includes('FileProtocolHandler')), false);

    const macCalls = [];
    const macSnippet = await fileReveal.openCodeSnippetSafe(
      { content: 'const sample = 1;', ext: snippetExt },
      {
        snippetDir,
        platform: 'darwin',
        env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
        electronShell: trapShell,
        openInIde: async () => false,
        spawnProcess: (cmd, args) => { macCalls.push({ cmd, args }); return { unref() {} }; }
      }
    );
    assert.equal(macSnippet.ok, true);
    assert.equal(macSnippet.openedAsText, true);
    assert.equal(leakedShellCalls, 0);
    assert.equal(macCalls.length, 1);
    assert.equal(macCalls[0].cmd, 'open');
    assert.equal(macCalls[0].args[0], '-t');
  }
});

test('R35-04.2: openCodeSnippetSafe uses random suffix with atomic wx flag against shared temp pre-emption, and TRAILING_LINE_COL_RE strips single-number file.cs(42)', async (t) => {
  const base = createIsolatedDir(t, 'acv-r35-wx-linecol-');
  const snippetDir = path.join(base, 'shared-snippets');
  fs.mkdirSync(snippetDir, { recursive: true });

  const preExistingPath = path.join(snippetDir, 'demo.ts');
  fs.writeFileSync(preExistingPath, 'UNTAMPERED_EXISTING_FILE', 'utf8');

  const writeSpyCalls = [];
  const spyFs = Object.assign(Object.create(fs), {
    writeFileSync(targetPath, data, opts) {
      writeSpyCalls.push({ targetPath, opts });
      return fs.writeFileSync(targetPath, data, opts);
    }
  });

  const fixedNow = () => 1766655722000;
  const r1 = await fileReveal.openCodeSnippetSafe(
    { content: 'export const a = 1;', ext: 'ts' },
    { snippetDir, fileName: 'demo.ts', now: fixedNow, fs: spyFs, blockedInTestMode: true }
  );
  const r2 = await fileReveal.openCodeSnippetSafe(
    { content: 'export const b = 2;', ext: 'ts' },
    { snippetDir, fileName: 'demo.ts', now: fixedNow, fs: spyFs, blockedInTestMode: true }
  );
  const r3 = await fileReveal.openCodeSnippetSafe(
    { content: 'export const c = 3;', ext: 'ts' },
    { snippetDir, now: fixedNow, fs: spyFs, blockedInTestMode: true }
  );

  assert.match(r1.fileName, /^demo-[0-9a-f]{16}\.ts$/);
  assert.match(r2.fileName, /^demo-[0-9a-f]{16}\.ts$/);
  assert.match(r3.fileName, /^snippet-1766655722000-[0-9a-f]{16}\.ts$/);
  assert.notEqual(r1.filePath, r2.filePath);
  assert.equal(fs.readFileSync(preExistingPath, 'utf8'), 'UNTAMPERED_EXISTING_FILE');
  assert.equal(fs.readFileSync(r1.filePath, 'utf8'), 'export const a = 1;');
  assert.equal(fs.readFileSync(r2.filePath, 'utf8'), 'export const b = 2;');
  assert.equal(writeSpyCalls.length, 3);
  for (const call of writeSpyCalls) {
    assert.equal(call.opts?.flag, 'wx');
    assert.equal(call.opts?.mode, 0o600);
  }

  let eexistAttempts = 0;
  const raceRetryFs = Object.assign(Object.create(fs), {
    writeFileSync(targetPath, data, opts) {
      assert.equal(opts?.flag, 'wx');
      eexistAttempts += 1;
      if (eexistAttempts === 1) {
        const err = new Error('EEXIST: file already exists');
        err.code = 'EEXIST';
        throw err;
      }
      return fs.writeFileSync(targetPath, data, opts);
    }
  });
  const retriedRes = await fileReveal.openCodeSnippetSafe(
    { content: 'const recovered = true;', ext: 'ts' },
    { snippetDir, fs: raceRetryFs, blockedInTestMode: true }
  );
  assert.equal(eexistAttempts, 2);
  assert.equal(retriedRes.blockedInTestMode, true);
  assert.equal(fs.readFileSync(retriedRes.filePath, 'utf8'), 'const recovered = true;');

  const alwaysOccupiedFs = Object.assign(Object.create(fs), {
    writeFileSync(_targetPath, _data, opts) {
      assert.equal(opts?.flag, 'wx');
      const err = new Error('EEXIST: file already exists');
      err.code = 'EEXIST';
      throw err;
    }
  });
  const exhaustedRes = await fileReveal.openCodeSnippetSafe(
    { content: 'const blocked = true;', ext: 'ts' },
    { snippetDir, fs: alwaysOccupiedFs, blockedInTestMode: true }
  );
  assert.equal(exhaustedRes.ok, false);
  assert.equal(exhaustedRes.error, 'snippet_write_failed');

  const racedSymlinkFs = Object.assign(Object.create(fs), {
    lstatSync(p) {
      if (racedSymlinkFs._racedPath && path.resolve(p) === path.resolve(racedSymlinkFs._racedPath)) {
        return { isSymbolicLink: () => true, isFile: () => false, isDirectory: () => false };
      }
      return fs.lstatSync(p);
    },
    writeFileSync(targetPath, _data, opts) {
      assert.equal(opts?.flag, 'wx');
      racedSymlinkFs._racedPath = targetPath;
      const err = new Error('EEXIST');
      err.code = 'EEXIST';
      throw err;
    }
  });
  const racedSymlinkRes = await fileReveal.openCodeSnippetSafe(
    { content: 'const symlinkRace = 1;', ext: 'ts' },
    { snippetDir, fs: racedSymlinkFs, blockedInTestMode: true }
  );
  assert.equal(racedSymlinkRes.ok, false);
  assert.equal(racedSymlinkRes.error, 'symlink_blocked');

  const winSingleParen = fileReveal.parseLocalFileTarget('C:\\repo\\src\\Program.cs(42)', { platform: 'win32' });
  assert.equal(winSingleParen.ok, true);
  assert.equal(winSingleParen.localPath, 'C:\\repo\\src\\Program.cs');

  const posixSingleParen = fileReveal.parseLocalFileTarget('/workspace/app/Program.cs(42)', { platform: 'linux' });
  assert.equal(posixSingleParen.ok, true);
  assert.equal(posixSingleParen.localPath, '/workspace/app/Program.cs');

  const uriSingleParen = fileReveal.parseLocalFileTarget('file:///C:/repo/src/Program.cs%2842%29', { platform: 'win32' });
  assert.equal(uriSingleParen.ok, true);
  assert.equal(uriSingleParen.localPath, 'C:\\repo\\src\\Program.cs');

  const doubleParen = fileReveal.parseLocalFileTarget('C:\\repo\\src\\Program.cs(42, 8)', { platform: 'win32' });
  assert.equal(doubleParen.ok, true);
  assert.equal(doubleParen.localPath, 'C:\\repo\\src\\Program.cs');

  const quadParen = fileReveal.parseLocalFileTarget('C:\\repo\\src\\Program.cs(42,8,45,12)', { platform: 'win32' });
  assert.equal(quadParen.ok, true);
  assert.equal(quadParen.localPath, 'C:\\repo\\src\\Program.cs');

  const copyFolderWithSpace = fileReveal.parseLocalFileTarget('C:\\repo\\New folder (2)', { platform: 'win32' });
  assert.equal(copyFolderWithSpace.ok, true);
  assert.equal(copyFolderWithSpace.localPath, 'C:\\repo\\New folder (2)');

  const copyFileNoExtWithSpace = fileReveal.parseLocalFileTarget('/workspace/Makefile (1)', { platform: 'linux' });
  assert.equal(copyFileNoExtWithSpace.ok, true);
  assert.equal(copyFileNoExtWithSpace.localPath, '/workspace/Makefile (1)');
});
